'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  LazyMotion,
  domAnimation,
  m,
  useReducedMotion,
} from 'motion/react';
import {
  AlertCircle,
  ArrowUp,
  Check,
  Copy,
  KeyRound,
  RefreshCw,
  RotateCcw,
  Settings,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { usePennywise } from '@/context/pennywise-context';
import { apiFetch } from '@/lib/api-client';
import { BYOK_GEMINI_HEADER_NAME } from '@/lib/ai-byok';
import {
  AI_CHAT_STARTER_PROMPTS,
  type AiChatMessage,
  MAX_USER_MESSAGE_CHARS,
  trimChatHistoryForModel,
} from '@/lib/ai-chat';
import { PwSpinner } from '@/components/ui/pw-icon';

function makeMessageId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Lightweight, XSS-safe inline Markdown renderer supporting **bold** and `code`.
 */
function renderInlineMarkdown(text: string): React.ReactNode[] {
  const tokens = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-[#191B19]">
          {token.slice(2, -2)}
        </strong>
      );
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded-md bg-[#F5F7F3] border border-[#E7EBE5] font-mono text-[11px] text-[#191B19]"
        >
          {token.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{token}</React.Fragment>;
  });
}

/**
 * Clean block-level Markdown renderer for AI financial advisor responses:
 * headings, bullet lists, numbered lists, and spaced paragraphs.
 */
function ChatMarkdownContent({ content }: { content: string }) {
  const blocks = useMemo(() => {
    const rawLines = content.replace(/\r\n/g, '\n').split('\n');
    const result: Array<
      | { type: 'heading'; text: string }
      | { type: 'ul'; items: string[] }
      | { type: 'ol'; items: string[] }
      | { type: 'p'; text: string }
    > = [];

    let idx = 0;
    while (idx < rawLines.length) {
      const line = rawLines[idx].trim();
      if (!line) {
        idx += 1;
        continue;
      }

      if (/^#{1,4}\s+/.test(line)) {
        result.push({
          type: 'heading',
          text: line.replace(/^#{1,4}\s+/, ''),
        });
        idx += 1;
        continue;
      }

      if (/^[-*•]\s+/.test(line)) {
        const items: string[] = [];
        while (idx < rawLines.length && /^[-*•]\s+/.test(rawLines[idx].trim())) {
          items.push(rawLines[idx].trim().replace(/^[-*•]\s+/, ''));
          idx += 1;
        }
        result.push({ type: 'ul', items });
        continue;
      }

      if (/^\d+[.)]\s+/.test(line)) {
        const items: string[] = [];
        while (idx < rawLines.length && /^\d+[.)]\s+/.test(rawLines[idx].trim())) {
          items.push(rawLines[idx].trim().replace(/^\d+[.)]\s+/, ''));
          idx += 1;
        }
        result.push({ type: 'ol', items });
        continue;
      }

      const paragraphLines: string[] = [line];
      idx += 1;
      while (
        idx < rawLines.length &&
        rawLines[idx].trim() &&
        !/^#{1,4}\s+/.test(rawLines[idx].trim()) &&
        !/^[-*•]\s+/.test(rawLines[idx].trim()) &&
        !/^\d+[.)]\s+/.test(rawLines[idx].trim())
      ) {
        paragraphLines.push(rawLines[idx].trim());
        idx += 1;
      }
      result.push({ type: 'p', text: paragraphLines.join(' ') });
    }

    return result;
  }, [content]);

  return (
    <div className="space-y-2.5 text-[13px] leading-relaxed text-[#262A26] break-words">
      {blocks.map((block, i) => {
        if (block.type === 'heading') {
          return (
            <h4
              key={i}
              className="text-[13px] font-bold text-[#191B19] tracking-tight pt-1 first:pt-0"
            >
              {renderInlineMarkdown(block.text)}
            </h4>
          );
        }
        if (block.type === 'ul') {
          return (
            <ul key={i} className="space-y-1.5 pl-4 list-disc marker:text-[#6BA353]">
              {block.items.map((item, j) => (
                <li key={j} className="pl-0.5">
                  {renderInlineMarkdown(item)}
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === 'ol') {
          return (
            <ol
              key={i}
              className="space-y-1.5 pl-4 list-decimal marker:font-semibold marker:text-[#191B19]"
            >
              {block.items.map((item, j) => (
                <li key={j} className="pl-0.5">
                  {renderInlineMarkdown(item)}
                </li>
              ))}
            </ol>
          );
        }
        return <p key={i}>{renderInlineMarkdown(block.text)}</p>;
      })}
    </div>
  );
}

export function AiChatScreen() {
  const {
    user,
    accounts,
    transactions,
    goals,
    recurringSchedules,
    geminiByokStatus,
    loadActiveByokKey,
    openSettingsSheet,
    aiChatMessages,
    setAiChatMessages,
    clearAiChatMessages,
  } = usePennywise();

  const prefersReducedMotion = useReducedMotion();
  const [inputValue, setInputValue] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const bottomAnchorRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const userIdRef = useRef<string | null>(user?.id || null);

  useEffect(() => {
    userIdRef.current = user?.id || null;
  }, [user?.id]);

  // Auto-scroll smoothly when messages update or thinking indicator appears
  useEffect(() => {
    bottomAnchorRef.current?.scrollIntoView({
      behavior: prefersReducedMotion ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [aiChatMessages.length, isGenerating, prefersReducedMotion]);

  // Auto-grow composer textarea cleanly up to 4 lines (~108px)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 108)}px`;
  }, [inputValue]);

  const handleCopyMessage = useCallback(async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMessageId(id);
      window.setTimeout(() => {
        setCopiedMessageId((prev) => (prev === id ? null : prev));
      }, 1800);
    } catch {
      // Ignore clipboard failures in restricted environments
    }
  }, []);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const clean = rawText.trim();
      if (!clean || isGenerating) return;

      const activeUserId = user?.id || null;
      setLastFailedPrompt(null);
      setInputValue('');

      const userMessage: AiChatMessage = {
        id: makeMessageId('user'),
        role: 'user',
        content: clean.slice(0, MAX_USER_MESSAGE_CHARS),
        createdAt: new Date().toISOString(),
      };

      const historyForApi = trimChatHistoryForModel(
        aiChatMessages
          .filter((m) => !m.isError)
          .map((m) => ({ role: m.role, content: m.content }))
      );

      setAiChatMessages((prev) => [...prev, userMessage]);
      setIsGenerating(true);

      try {
        const userGeminiKey = await loadActiveByokKey('gemini');
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (userGeminiKey) {
          headers[BYOK_GEMINI_HEADER_NAME] = userGeminiKey;
        }

        const res = await apiFetch('/api/ai/chat', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            message: userMessage.content,
            history: historyForApi,
          }),
        });

        const json = await res.json().catch(() => ({}));

        // Guard against user switching accounts mid-request
        if (userIdRef.current !== activeUserId) {
          return;
        }

        if (!res.ok || !json?.reply) {
          const errorCode =
            typeof json?.code === 'string' ? json.code : 'UPSTREAM_ERROR';
          const errorMsg =
            typeof json?.error === 'string'
              ? json.error
              : 'Could not reach Pennywise AI right now. Please try again.';

          setLastFailedPrompt(userMessage.content);
          setAiChatMessages((prev) => [
            ...prev,
            {
              id: makeMessageId('err'),
              role: 'assistant',
              content: errorMsg,
              createdAt: new Date().toISOString(),
              isError: true,
              errorCode,
            },
          ]);
          return;
        }

        setAiChatMessages((prev) => [
          ...prev,
          {
            id: makeMessageId('ai'),
            role: 'assistant',
            content: String(json.reply),
            createdAt: new Date().toISOString(),
            isOffTopicRefusal: Boolean(json.isOffTopicRefusal),
          },
        ]);
      } catch (err: any) {
        if (userIdRef.current !== activeUserId) return;
        const isOffline =
          err?.name === 'TypeError' ||
          /offline|failed to fetch|network/i.test(String(err?.message || ''));

        setLastFailedPrompt(userMessage.content);
        setAiChatMessages((prev) => [
          ...prev,
          {
            id: makeMessageId('err'),
            role: 'assistant',
            content: isOffline
              ? 'You appear to be offline. Reconnect to the internet to chat with Pennywise AI.'
              : 'Something went wrong while connecting to Pennywise AI. Please try again.',
            createdAt: new Date().toISOString(),
            isError: true,
            errorCode: 'NETWORK_ERROR',
          },
        ]);
      } finally {
        if (userIdRef.current === activeUserId) {
          setIsGenerating(false);
        }
      }
    },
    [
      isGenerating,
      user?.id,
      aiChatMessages,
      setAiChatMessages,
      loadActiveByokKey,
    ]
  );

  const handleComposerKeyDown = (
    e: React.KeyboardEvent<HTMLTextAreaElement>
  ) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(inputValue);
    }
  };

  const handleRetryLast = () => {
    if (!lastFailedPrompt || isGenerating) return;
    // Remove trailing error bubble + failed user message so retry doesn't duplicate bubbles
    setAiChatMessages((prev) => {
      const next = [...prev];
      if (next.length > 0 && next[next.length - 1].isError) {
        next.pop();
      }
      if (
        next.length > 0 &&
        next[next.length - 1].role === 'user' &&
        next[next.length - 1].content === lastFailedPrompt
      ) {
        next.pop();
      }
      return next;
    });
    const promptToRetry = lastFailedPrompt;
    setLastFailedPrompt(null);
    void sendMessage(promptToRetry);
  };

  const keyStatusChip = (() => {
    switch (geminiByokStatus) {
      case 'verified':
        return {
          label: 'Gemini Verified',
          dotClass: 'bg-[#2E7D32]',
          pillClass: 'bg-white border border-[#E7EBE5] text-[#191B19]',
        };
      case 'configured':
        return {
          label: 'Key Saved',
          dotClass: 'bg-[#D98A3C]',
          pillClass: 'bg-white border border-[#E7EBE5] text-[#191B19]',
        };
      default:
        return {
          label: 'Setup Key',
          dotClass: 'bg-[#DFFF52]',
          pillClass: 'bg-[#191B19] border border-[#191B19] text-[#DFFF52]',
        };
    }
  })();

  const hasLedgerData =
    accounts.length > 0 ||
    transactions.length > 0 ||
    goals.length > 0 ||
    recurringSchedules.length > 0;

  return (
    <LazyMotion features={domAnimation}>
      <div className="flex flex-col min-h-[calc(100dvh-11rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] pb-24">
        {/* Minimal Top Header */}
        <header className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-[#E7EBE5]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-[#191B19] text-[#DFFF52] flex items-center justify-center shadow-xs shrink-0">
              <Sparkles className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-bold text-[#191B19] tracking-tight leading-tight truncate">
                Pennywise AI
              </h1>
              <p className="text-[11px] text-[#777F77] truncate">
                Personal Finance Advisor
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={openSettingsSheet}
              aria-label="Configure Gemini API key in Settings"
              className={`h-8 px-2.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 shadow-xs active:scale-95 transition-all ${keyStatusChip.pillClass}`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${keyStatusChip.dotClass}`}
              />
              <span>{keyStatusChip.label}</span>
            </button>

            {aiChatMessages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  clearAiChatMessages();
                  setLastFailedPrompt(null);
                }}
                disabled={isGenerating}
                aria-label="Start new chat"
                title="New chat"
                className="w-8 h-8 rounded-full bg-white border border-[#E7EBE5] text-[#191B19] hover:bg-[#EBF0E9] flex items-center justify-center active:scale-95 transition-all disabled:opacity-50"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </header>

        {/* Missing Gemini Key Setup Prompt */}
        {geminiByokStatus === 'not_configured' && (
          <div className="mb-3.5 p-4 rounded-[24px] bg-white border border-[#E7EBE5] shadow-xs space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-2xl bg-[#EBF0E9] text-[#191B19] flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xs font-bold text-[#191B19]">
                  Connect your Gemini API key
                </h2>
                <p className="text-[11px] text-[#777F77] mt-0.5 leading-relaxed">
                  Pennywise AI uses your personal Google Gemini key to analyze your spending, recurring bills, and savings goals privately on your own quota.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={openSettingsSheet}
              className="w-full h-10 rounded-full bg-[#191B19] hover:bg-[#252825] text-[#DFFF52] text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Configure Gemini Key in Settings</span>
            </button>
          </div>
        )}

        {/* Conversation Body OR Welcome Empty State */}
        {aiChatMessages.length === 0 ? (
          <div className="flex-1 flex flex-col justify-center py-3 space-y-5">
            <div className="text-center space-y-2 px-2">
              <div className="w-12 h-12 rounded-[20px] bg-[#191B19] text-[#DFFF52] flex items-center justify-center mx-auto shadow-pw-card">
                <Sparkles className="w-6 h-6" />
              </div>
              <h2 className="text-lg font-bold text-[#191B19] tracking-tight">
                Ask Pennywise about your money
              </h2>
              <p className="text-xs text-[#777F77] leading-relaxed max-w-[320px] mx-auto">
                Get personalized budgeting insights, spending breakdowns, and savings plans grounded in your real accounts and goals.
              </p>

              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EBF0E9] border border-[#D8DFD4] text-[10px] font-semibold text-[#191B19]">
                <ShieldCheck className="w-3 h-3 text-[#2E7D32]" />
                <span>
                  {hasLedgerData
                    ? `Grounded in ${accounts.length} ${
                        accounts.length === 1 ? 'account' : 'accounts'
                      } · ${transactions.length} tx · ${goals.length} ${
                        goals.length === 1 ? 'goal' : 'goals'
                      }`
                    : 'Private personal finance advisor · Ready to plan'}
                </span>
              </div>
            </div>

            {/* Starter Prompt Chips */}
            <div className="space-y-2">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#777F77] px-1">
                Try asking
              </p>
              <div className="grid grid-cols-1 gap-2">
                {AI_CHAT_STARTER_PROMPTS.map((prompt, index) => (
                  <m.button
                    key={prompt}
                    type="button"
                    disabled={isGenerating}
                    onClick={() => void sendMessage(prompt)}
                    initial={
                      prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }
                    }
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: prefersReducedMotion ? 0.01 : 0.18,
                      delay: prefersReducedMotion ? 0 : index * 0.04,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className="w-full px-4 py-3 rounded-[20px] bg-white border border-[#E7EBE5] hover:border-[#191B19] text-left text-xs font-medium text-[#191B19] flex items-center justify-between gap-2 shadow-xs active:scale-[0.99] transition-all disabled:opacity-50"
                  >
                    <span className="leading-snug">{prompt}</span>
                    <ArrowUp className="w-3.5 h-3.5 text-[#777F77] rotate-45 shrink-0" />
                  </m.button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 space-y-3.5">
            <AnimatePresence initial={false}>
              {aiChatMessages.map((msg) => {
                const isUser = msg.role === 'user';
                const isKeyError =
                  msg.errorCode === 'MISSING_KEY' ||
                  msg.errorCode === 'INVALID_KEY' ||
                  msg.errorCode === 'QUOTA_EXCEEDED';

                return (
                  <m.div
                    key={msg.id}
                    initial={
                      prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 8 }
                    }
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: prefersReducedMotion ? 0.01 : 0.18,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}
                  >
                    {isUser ? (
                      <div className="max-w-[84%] px-4 py-2.5 rounded-[22px] rounded-br-md bg-[#191B19] text-white text-[13px] leading-relaxed shadow-xs whitespace-pre-wrap break-words">
                        {msg.content}
                      </div>
                    ) : msg.isError ? (
                      <div className="w-full p-3.5 rounded-[22px] rounded-bl-md bg-[#FFEFEF] border border-[#F5C2C7] text-xs text-[#B42318] space-y-2.5">
                        <div className="flex items-start gap-2">
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                          <p className="leading-relaxed font-medium">
                            {msg.content}
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2 pl-6">
                          {isKeyError && (
                            <button
                              type="button"
                              onClick={openSettingsSheet}
                              className="px-3 py-1.5 rounded-full bg-[#191B19] text-[#DFFF52] text-[11px] font-semibold active:scale-95 transition-transform"
                            >
                              Open Gemini Settings →
                            </button>
                          )}
                          {lastFailedPrompt && (
                            <button
                              type="button"
                              onClick={handleRetryLast}
                              className="px-3 py-1.5 rounded-full bg-white border border-[#F5C2C7] text-[#B42318] text-[11px] font-semibold inline-flex items-center gap-1 active:scale-95 transition-transform"
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>Retry</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <div className="max-w-[94%] w-full p-4 rounded-[22px] rounded-bl-md bg-white border border-[#E7EBE5] shadow-xs space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-[#5A625A]">
                            <span className="w-4 h-4 rounded-md bg-[#191B19] text-[#DFFF52] inline-flex items-center justify-center">
                              <Sparkles className="w-2.5 h-2.5" />
                            </span>
                            <span>
                              {msg.isOffTopicRefusal
                                ? 'Pennywise Scope Guardrail'
                                : 'Pennywise AI'}
                            </span>
                          </span>

                          <button
                            type="button"
                            onClick={() => handleCopyMessage(msg.id, msg.content)}
                            aria-label="Copy response"
                            className="px-2 py-0.5 rounded-full text-[10px] font-medium text-[#777F77] hover:text-[#191B19] hover:bg-[#F5F7F3] inline-flex items-center gap-1 transition-colors"
                          >
                            {copiedMessageId === msg.id ? (
                              <>
                                <Check className="w-3 h-3 text-[#2E7D32]" />
                                <span className="text-[#2E7D32]">Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>

                        <ChatMarkdownContent content={msg.content} />
                      </div>
                    )}
                  </m.div>
                );
              })}
            </AnimatePresence>

            {/* Thinking / Typing Indicator */}
            {isGenerating && (
              <m.div
                initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex justify-start"
              >
                <div className="px-4 py-3 rounded-[22px] rounded-bl-md bg-white border border-[#E7EBE5] shadow-xs inline-flex items-center gap-2.5">
                  <span className="w-5 h-5 rounded-lg bg-[#191B19] text-[#DFFF52] flex items-center justify-center">
                    <Sparkles className="w-3 h-3" />
                  </span>
                  <span className="text-xs font-medium text-[#777F77]">
                    Analyzing your finances
                  </span>
                  <span className="inline-flex items-center gap-1">
                    {[0, 1, 2].map((dot) => (
                      <m.span
                        key={dot}
                        animate={
                          prefersReducedMotion
                            ? undefined
                            : { opacity: [0.3, 1, 0.3], y: [0, -2, 0] }
                        }
                        transition={{
                          duration: 0.9,
                          repeat: Infinity,
                          delay: dot * 0.16,
                        }}
                        className="w-1.5 h-1.5 rounded-full bg-[#191B19]"
                      />
                    ))}
                  </span>
                </div>
              </m.div>
            )}

            <div ref={bottomAnchorRef} className="h-2" />
          </div>
        )}

        {/* Sticky Bottom Composer Bar anchored cleanly above BottomNavigation */}
        <div className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom,0px))] left-1/2 -translate-x-1/2 w-full max-w-[430px] px-3 z-30 pointer-events-none">
          <div className="pointer-events-auto bg-white/95 backdrop-blur-md rounded-[26px] border border-[#DDE3DA] shadow-[0_10px_28px_-10px_rgba(25,27,25,0.2)] p-1.5 pl-3.5 flex items-end gap-2">
            <textarea
              ref={textareaRef}
              rows={1}
              value={inputValue}
              maxLength={MAX_USER_MESSAGE_CHARS}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={handleComposerKeyDown}
              disabled={isGenerating}
              placeholder="Ask about spending, bills, or savings..."
              aria-label="Message Pennywise AI"
              className="flex-1 min-w-0 py-2 bg-transparent text-[13px] text-[#191B19] placeholder:text-[#949D94] focus:outline-none resize-none max-h-[108px] leading-snug disabled:opacity-60"
            />
            <button
              type="button"
              onClick={() => void sendMessage(inputValue)}
              disabled={isGenerating || !inputValue.trim()}
              aria-label="Send message"
              className="w-9 h-9 rounded-full bg-[#191B19] hover:bg-[#252825] text-[#DFFF52] flex items-center justify-center shrink-0 active:scale-95 transition-all disabled:opacity-40"
            >
              {isGenerating ? (
                <PwSpinner className="w-4 h-4 text-[#DFFF52]" />
              ) : (
                <ArrowUp className="w-4 h-4 stroke-[2.5]" />
              )}
            </button>
          </div>
        </div>
      </div>
    </LazyMotion>
  );
}
