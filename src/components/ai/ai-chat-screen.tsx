'use client';

import { useDesktop } from '@/components/desktop/viewport';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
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
  MessageSquare,
  PanelLeft,
  Pencil,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { usePennywise } from '@/context/pennywise-context';
import { apiFetch } from '@/lib/api-client';
import {
  AI_CHAT_STARTER_PROMPTS,
  type AiChatMessage,
  MAX_USER_MESSAGE_CHARS,
  trimChatHistoryForModel,
} from '@/lib/ai-chat';
import {
  isTopModal,
  registerModalCloseHandler,
} from '@/lib/capacitor-runtime';
import { useMobileKeyboardViewport } from '@/lib/mobile-keyboard';
import { MissingGeminiKeyModal } from '@/components/ai/missing-gemini-key-modal';
import { PwSpinner } from '@/components/ui/pw-icon';

function makeMessageId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatShortConversationDate(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    const now = new Date();
    const isSameDay =
      d.getFullYear() === now.getFullYear() &&
      d.getMonth() === now.getMonth() &&
      d.getDate() === now.getDate();
    if (isSameDay) {
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
  } catch {
    return '';
  }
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
    manageGeminiKey,
    showToast,
    openSettingsSheet,
    aiConversations,
    activeAiConversationId,
    activeAiConversation,
    aiChatMessages,
    startNewAiConversation,
    selectAiConversation,
    ensureActiveAiConversationId,
    setConversationMessages,
    renameAiConversation,
    deleteAiConversation,
  } = usePennywise();

  const prefersReducedMotion = useReducedMotion();
  const { isKeyboardOpen, visualViewportTop, visualBottomPx } =
    useMobileKeyboardViewport();
  const [inputValue, setInputValue] = useState('');
  const [generatingConvId, setGeneratingConvId] = useState<string | null>(null);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [lastFailedByConv, setLastFailedByConv] = useState<
    Record<string, string>
  >({});
  const [isHeaderScrolled, setIsHeaderScrolled] = useState(false);
  const [isMissingKeyModalOpen, setIsMissingKeyModalOpen] = useState(false);

  // Conversation History Sidebar / Drawer states
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [renamingConvId, setRenamingConvId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [deletingConvId, setDeletingConvId] = useState<string | null>(null);
  const desktop = useDesktop();
  const dock = (node: React.ReactElement, target: HTMLElement) => desktop ? node : createPortal(node, target);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' ? document.body : null
  );

  useEffect(() => {
    setPortalTarget(document.body);
  }, []);

  // Track window scroll to elevate the pinned top header subtly when scrolled
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleScroll = () => {
      setIsHeaderScrolled(window.scrollY > 6);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
    };
  }, []);

  const sidebarModalId = `ai-chat-sidebar-${useId()}`;
  const bottomAnchorRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const userIdRef = useRef<string | null>(user?.id || null);

  const isGenerating =
    generatingConvId !== null &&
    (generatingConvId === activeAiConversationId ||
      activeAiConversationId === null);

  useEffect(() => {
    userIdRef.current = user?.id || null;
    setIsSidebarOpen(false);
    setRenamingConvId(null);
    setDeletingConvId(null);
  }, [user?.id]);

  // Register open History Sidebar in the Android hardware back-button LIFO stack & Escape handler
  useEffect(() => {
    if (!isSidebarOpen) return;

    const unregister = registerModalCloseHandler(sidebarModalId, () => {
      setIsSidebarOpen(false);
    });

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && isTopModal(sidebarModalId)) {
        e.stopPropagation();
        setIsSidebarOpen(false);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      unregister();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isSidebarOpen, sidebarModalId]);

  // Auto-scroll smoothly when messages update, thinking indicator appears, or mobile keyboard opens
  useEffect(() => {
    if (aiChatMessages.length === 0 && !isGenerating) return;
    bottomAnchorRef.current?.scrollIntoView({
      behavior: prefersReducedMotion || isKeyboardOpen ? 'auto' : 'smooth',
      block: 'end',
    });
  }, [aiChatMessages.length, isGenerating, isKeyboardOpen, prefersReducedMotion]);

  // Auto-grow composer textarea cleanly up to 4 lines (~104px)
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 104)}px`;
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
    async (rawText: string, explicitConvId?: string) => {
      const clean = rawText.trim();
      if (!clean || generatingConvId !== null) return;

      const activeUserId = user?.id || null;

      if (!activeUserId) return;
      const access = await manageGeminiKey('status');
      if (userIdRef.current !== activeUserId) return;
      if (!access.ok) {
        showToast('error', access.error);
        return;
      }
      if (access.status === 'not_configured') {
        setIsMissingKeyModalOpen(true);
        return;
      }

      if (!window.confirm('Send this message, recent chat history and account names, balances, recent transactions, goals and bills through PennyWise to Google Gemini using your API key? Leave out private details.')) return;
      const targetConvId = explicitConvId || ensureActiveAiConversationId();

      setLastFailedByConv((prev) => {
        const next = { ...prev };
        delete next[targetConvId];
        return next;
      });
      setInputValue('');

      const existingConv = aiConversations.find((c) => c.id === targetConvId);
      const priorMessages = existingConv?.messages || [];

      const userMessage: AiChatMessage = {
        id: makeMessageId('user'),
        role: 'user',
        content: clean.slice(0, MAX_USER_MESSAGE_CHARS),
        createdAt: new Date().toISOString(),
      };

      const historyForApi = trimChatHistoryForModel(
        priorMessages
          .filter((m) => !m.isError)
          .map((m) => ({ role: m.role, content: m.content }))
      );

      setConversationMessages(targetConvId, (prev) => [...prev, userMessage]);
      setGeneratingConvId(targetConvId);

      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-PennyWise-Account': activeUserId,
        };

        const res = await apiFetch('/api/ai/chat', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            message: userMessage.content,
            history: historyForApi,
          }),
        });

        const json = await res.json().catch(() => ({}));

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

          setLastFailedByConv((prev) => ({
            ...prev,
            [targetConvId]: userMessage.content,
          }));
          setConversationMessages(targetConvId, (prev) => [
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

        setConversationMessages(targetConvId, (prev) => [
          ...prev,
          {
            id: makeMessageId('ai'),
            role: 'assistant',
            content: String(json.reply),
            createdAt: new Date().toISOString(),
            isOffTopicRefusal: Boolean(json.isOffTopicRefusal),
            wasTruncated: Boolean(json.wasTruncated),
            finishReason:
              typeof json.finishReason === 'string' ? json.finishReason : null,
          },
        ]);
      } catch (err: any) {
        if (userIdRef.current !== activeUserId) return;
        const isOffline =
          err?.name === 'TypeError' ||
          /offline|failed to fetch|network/i.test(String(err?.message || ''));

        setLastFailedByConv((prev) => ({
          ...prev,
          [targetConvId]: userMessage.content,
        }));
        setConversationMessages(targetConvId, (prev) => [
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
          setGeneratingConvId(null);
        }
      }
    },
    [
      generatingConvId,
      user?.id,
      ensureActiveAiConversationId,
      aiConversations,
      setConversationMessages,
      manageGeminiKey,
      showToast,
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

  const activeFailedPrompt = activeAiConversationId
    ? lastFailedByConv[activeAiConversationId] || null
    : null;

  const handleRetryLast = () => {
    if (!activeAiConversationId || !activeFailedPrompt || generatingConvId !== null) {
      return;
    }
    const convId = activeAiConversationId;
    const promptToRetry = activeFailedPrompt;

    setConversationMessages(convId, (prev) => {
      const next = [...prev];
      if (next.length > 0 && next[next.length - 1].isError) {
        next.pop();
      }
      if (
        next.length > 0 &&
        next[next.length - 1].role === 'user' &&
        next[next.length - 1].content === promptToRetry
      ) {
        next.pop();
      }
      return next;
    });

    setLastFailedByConv((prev) => {
      const next = { ...prev };
      delete next[convId];
      return next;
    });
    void sendMessage(promptToRetry, convId);
  };

  const handleStartNewChat = () => {
    setIsSidebarOpen(false);
    setRenamingConvId(null);
    setDeletingConvId(null);
    setInputValue('');
    startNewAiConversation();
  };

  const handleBeginRename = (convId: string, currentTitle: string) => {
    setDeletingConvId(null);
    setRenamingConvId(convId);
    setRenameDraft(currentTitle);
    setRenameError(null);
  };

  const handleCommitRename = (convId: string) => {
    const res = renameAiConversation(convId, renameDraft);
    if (!res.ok) {
      setRenameError(res.error || 'Title cannot be empty.');
      return;
    }
    setRenamingConvId(null);
    setRenameError(null);
  };

  const keyStatusChip = (() => {
    switch (geminiByokStatus) {
      case 'loading':
      case 'unavailable':
        return {
          label: geminiByokStatus === 'loading' ? 'Checking key...' : 'Key unavailable',
          dotClass: 'bg-[#D98A3C]',
          pillClass: 'bg-white border border-[#E7EBE5] text-[#191B19]',
        };
      case 'verified':
        return {
          label: 'Verified',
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
      {/* Portaled to document.body so .animate-pageEnter transform never breaks viewport position:fixed */}
      {portalTarget &&
        createPortal(
          <AnimatePresence>
            {isSidebarOpen && (
              <div className="chat-history-overlay fixed inset-0 z-50 flex justify-center pointer-events-none">
            <div className="relative w-full max-w-[430px] h-full flex pointer-events-auto overflow-hidden">
              {/* Click-away Backdrop */}
              <m.div
                key="ai-sidebar-backdrop"
                aria-hidden="true"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: prefersReducedMotion ? 0.01 : 0.18 }}
                onClick={() => setIsSidebarOpen(false)}
                className="absolute inset-0 bg-[#191B19]/35 backdrop-blur-[2px]"
              />

              {/* Sliding Left Drawer */}
              <m.aside
                key="ai-sidebar-drawer"
                aria-label="Saved AI conversations"
                initial={
                  prefersReducedMotion ? { opacity: 0 } : { x: '-100%' }
                }
                animate={prefersReducedMotion ? { opacity: 1 } : { x: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { x: '-100%' }}
                transition={{
                  duration: prefersReducedMotion ? 0.01 : 0.24,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="relative z-10 w-[84%] max-w-[320px] h-full bg-[#F5F7F3] border-r border-[#E7EBE5] shadow-2xl flex flex-col pt-[max(1rem,env(safe-area-inset-top,0px))] pb-[max(1rem,env(safe-area-inset-bottom,0px))]"
              >
                {/* Drawer Header */}
                <div className="px-4 pb-3 border-b border-[#E7EBE5] space-y-2.5 shrink-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-7 h-7 rounded-xl bg-[#191B19] text-[#DFFF52] flex items-center justify-center shrink-0">
                        <Sparkles className="w-3.5 h-3.5" />
                      </span>
                      <div className="min-w-0">
                        <h2 className="text-sm font-bold text-[#191B19] truncate">
                          Conversations
                        </h2>
                        <p className="text-[10px] text-[#777F77]">
                          {aiConversations.length}{' '}
                          {aiConversations.length === 1 ? 'saved chat' : 'saved chats'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setIsSidebarOpen(false)}
                      aria-label="Close conversation history"
                      className="w-8 h-8 rounded-full bg-white border border-[#E7EBE5] text-[#191B19] hover:bg-[#EBF0E9] flex items-center justify-center active:scale-95 transition-all shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleStartNewChat}
                    className="w-full h-10 px-3.5 rounded-full bg-[#191B19] hover:bg-[#252825] text-[#DFFF52] text-xs font-semibold flex items-center justify-center gap-1.5 shadow-xs active:scale-[0.98] transition-all"
                  >
                    <Plus className="w-4 h-4" />
                    <span>New Conversation</span>
                  </button>
                </div>

                {/* Saved Conversations List */}
                <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-2">
                  {aiConversations.length === 0 ? (
                    <div className="py-10 px-4 text-center space-y-2">
                      <div className="w-10 h-10 rounded-2xl bg-white border border-[#E7EBE5] text-[#777F77] flex items-center justify-center mx-auto">
                        <MessageSquare className="w-4 h-4" />
                      </div>
                      <p className="text-xs font-semibold text-[#191B19]">
                        No saved conversations yet
                      </p>
                      <p className="text-[11px] text-[#777F77] leading-relaxed">
                        Every question you ask Pennywise AI is automatically saved here so you can continue anytime.
                      </p>
                    </div>
                  ) : (
                    aiConversations.map((conv) => {
                      const isActive = conv.id === activeAiConversationId;
                      const isRenaming = renamingConvId === conv.id;
                      const isDeleting = deletingConvId === conv.id;
                      const lastMsg = conv.messages[conv.messages.length - 1];
                      const previewText = lastMsg
                        ? lastMsg.content.replace(/\s+/g, ' ').slice(0, 60)
                        : 'Empty conversation';

                      return (
                        <div
                          key={conv.id}
                          className={`rounded-2xl border p-2.5 transition-all ${
                            isActive
                              ? 'bg-[#191B19] border-[#191B19] text-white shadow-xs'
                              : 'bg-white border-[#E7EBE5] text-[#191B19] hover:border-[#191B19]/35'
                          }`}
                        >
                          {isRenaming ? (
                            <div className="space-y-1.5">
                              <input
                                type="text"
                                autoFocus
                                maxLength={80}
                                value={renameDraft}
                                onChange={(e) => {
                                  setRenameDraft(e.target.value);
                                  if (renameError) setRenameError(null);
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleCommitRename(conv.id);
                                  } else if (e.key === 'Escape') {
                                    setRenamingConvId(null);
                                    setRenameError(null);
                                  }
                                }}
                                aria-label="Rename conversation"
                                className="w-full h-8 px-2.5 rounded-xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-medium text-[#191B19] focus:outline-none focus:border-[#191B19]"
                              />
                              {renameError && (
                                <p className="text-[10px] text-[#E5484D]">
                                  {renameError}
                                </p>
                              )}
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingConvId(null);
                                    setRenameError(null);
                                  }}
                                  className={`px-2.5 py-1 rounded-full text-[10px] font-semibold ${
                                    isActive
                                      ? 'bg-white/15 text-white'
                                      : 'bg-[#F5F7F3] text-[#777F77]'
                                  }`}
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleCommitRename(conv.id)}
                                  className="px-2.5 py-1 rounded-full bg-[#DFFF52] text-[#191B19] text-[10px] font-semibold inline-flex items-center gap-1"
                                >
                                  <Check className="w-3 h-3" />
                                  <span>Save</span>
                                </button>
                              </div>
                            </div>
                          ) : isDeleting ? (
                            <div className="space-y-2">
                              <p
                                className={`text-[11px] font-medium ${
                                  isActive ? 'text-white' : 'text-[#191B19]'
                                }`}
                              >
                                Delete &ldquo;{conv.title}&rdquo;?
                              </p>
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setDeletingConvId(null)}
                                  className={`px-2.5 py-1 rounded-full text-[10px] font-semibold ${
                                    isActive
                                      ? 'bg-white/15 text-white'
                                      : 'bg-[#F5F7F3] text-[#191B19]'
                                  }`}
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    deleteAiConversation(conv.id);
                                    setDeletingConvId(null);
                                  }}
                                  className="px-2.5 py-1 rounded-full bg-[#E5484D] text-white text-[10px] font-semibold"
                                >
                                  Delete
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-start justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  selectAiConversation(conv.id);
                                  setIsSidebarOpen(false);
                                }}
                                className="flex-1 min-w-0 text-left"
                              >
                                <div className="flex items-center gap-1.5">
                                  {isActive && (
                                    <span className="w-1.5 h-1.5 rounded-full bg-[#DFFF52] shrink-0" />
                                  )}
                                  <p
                                    className={`text-xs font-semibold truncate ${
                                      isActive ? 'text-white' : 'text-[#191B19]'
                                    }`}
                                  >
                                    {conv.title}
                                  </p>
                                </div>
                                <p
                                  className={`text-[10px] truncate mt-0.5 ${
                                    isActive ? 'text-white/70' : 'text-[#777F77]'
                                  }`}
                                >
                                  {previewText}
                                </p>
                                <p
                                  className={`text-[9px] mt-1 ${
                                    isActive ? 'text-[#DFFF52]/80' : 'text-[#949D94]'
                                  }`}
                                >
                                  {formatShortConversationDate(conv.updatedAt)} ·{' '}
                                  {conv.messages.length}{' '}
                                  {conv.messages.length === 1 ? 'msg' : 'msgs'}
                                </p>
                              </button>

                              <div className="flex items-center gap-0.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleBeginRename(conv.id, conv.title)
                                  }
                                  aria-label={`Rename ${conv.title}`}
                                  title="Rename"
                                  className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                                    isActive
                                      ? 'text-white/75 hover:text-white hover:bg-white/10'
                                      : 'text-[#777F77] hover:text-[#191B19] hover:bg-[#F5F7F3]'
                                  }`}
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRenamingConvId(null);
                                    setDeletingConvId(conv.id);
                                  }}
                                  aria-label={`Delete ${conv.title}`}
                                  title="Delete"
                                  className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                                    isActive
                                      ? 'text-white/75 hover:text-[#FF8A8E] hover:bg-white/10'
                                      : 'text-[#777F77] hover:text-[#E5484D] hover:bg-[#FFEFEF]'
                                  }`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              </m.aside>
            </div>
          </div>
            )}
          </AnimatePresence>,
          portalTarget
        )}

      {/* Missing Gemini API Key Warning Popup */}
      <MissingGeminiKeyModal
        isOpen={isMissingKeyModalOpen}
        feature="chat"
        onClose={() => setIsMissingKeyModalOpen(false)}
        onOpenSettings={openSettingsSheet}
      />

      {/* Sticky Top Header (portaled to document.body outside .animate-pageEnter & overflow-x-hidden so it stays pinned during scroll) */}
      {portalTarget &&
        dock(
          <header
            style={
              isKeyboardOpen && visualViewportTop > 0
                ? { top: `${visualViewportTop}px` }
                : undefined
            }
            className={`chat-header fixed top-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-30 px-4 pt-[calc(0.75rem+env(safe-area-inset-top,0px))] pb-3 bg-[#F5F7F3]/95 backdrop-blur-md border-b border-[#E7EBE5] transition-shadow ${
              isHeaderScrolled
                ? 'shadow-[0_6px_18px_-12px_rgba(25,27,25,0.22)]'
                : ''
            }`}
          >
            <div className="flex items-center justify-between gap-2 min-w-0">
              <div className="flex items-center gap-2 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setIsSidebarOpen(true)}
                  aria-label="Open conversation history"
                  title="Conversations"
                  className="relative w-9 h-9 rounded-2xl bg-white border border-[#E7EBE5] hover:bg-[#EBF0E9] text-[#191B19] flex items-center justify-center shadow-xs active:scale-95 transition-all shrink-0"
                >
                  <PanelLeft className="w-4 h-4" />
                  {aiConversations.length > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#191B19] text-[#DFFF52] text-[9px] font-bold flex items-center justify-center">
                      {aiConversations.length > 99
                        ? '99+'
                        : aiConversations.length}
                    </span>
                  )}
                </button>

                <div className="min-w-0 flex-1">
                  <h1 className="text-sm sm:text-base font-bold text-[#191B19] tracking-tight leading-tight truncate">
                    Pennywise AI
                  </h1>
                  <p className="text-[11px] text-[#777F77] truncate">
                    {activeAiConversation
                      ? activeAiConversation.title
                      : 'New conversation'}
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

                <button
                  type="button"
                  onClick={handleStartNewChat}
                  disabled={
                    generatingConvId !== null ||
                    (!activeAiConversationId && aiChatMessages.length === 0)
                  }
                  aria-label="Start a new conversation"
                  className="h-8 px-3 rounded-full bg-[#191B19] hover:bg-[#252825] text-[#DFFF52] text-[11px] font-semibold inline-flex items-center gap-1 shadow-xs active:scale-95 transition-all disabled:opacity-45"
                >
                  <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
                  <span>New</span>
                </button>
              </div>
            </div>
          </header>,
          portalTarget
        )}

      {/* Main Chat Container with top clearance for pinned header & generous bottom clearance for composer */}
      <div className="chat-thread flex flex-col pt-[3.85rem] pb-24">

        {/* Missing Gemini Key Setup Prompt */}
        {geminiByokStatus === 'not_configured' && (
          <div className="mb-3 p-3.5 rounded-[22px] bg-white border border-[#E7EBE5] shadow-xs space-y-2.5">
            <div className="flex items-start gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-[#EBF0E9] text-[#191B19] flex items-center justify-center shrink-0">
                <KeyRound className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xs font-bold text-[#191B19]">
                  Connect your Gemini API key
                </h2>
                <p className="text-[11px] text-[#777F77] mt-0.5 leading-relaxed">
                  Add your personal Google Gemini key once in Settings — it stays encrypted for your account across reloads.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={openSettingsSheet}
              className="w-full h-9 rounded-full bg-[#191B19] hover:bg-[#252825] text-[#DFFF52] text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Configure Gemini Key in Settings</span>
            </button>
          </div>
        )}

        {/* Conversation Body OR Compact Balanced Welcome Empty State */}
        {aiChatMessages.length === 0 && !isGenerating ? (
          <div className="pt-1 space-y-3.5">
            <div className="text-center space-y-1.5 px-2">
              <div className="w-11 h-11 rounded-[18px] bg-[#191B19] text-[#DFFF52] flex items-center justify-center mx-auto shadow-pw-card">
                <Sparkles className="w-5 h-5" />
              </div>
              <h2 className="text-base sm:text-lg font-bold text-[#191B19] tracking-tight">
                Ask Pennywise about your money
              </h2>
              <p className="text-xs text-[#777F77] leading-relaxed max-w-[320px] mx-auto">
                Personalized budgeting insights, spending breakdowns, and savings plans grounded in your real accounts and goals.
              </p>

              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#EBF0E9] border border-[#D8DFD4] text-[10px] font-semibold text-[#191B19]">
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

            {/* Starter Prompt Chips (compact spacing so all 4 fit cleanly above composer) */}
            <div className="space-y-1.5">
              <p className="text-[10px] font-semibold uppercase tracking-wider text-[#777F77] px-1">
                Try asking
              </p>
              <div className="grid grid-cols-1 gap-2">
                {AI_CHAT_STARTER_PROMPTS.map((prompt, index) => (
                  <m.button
                    key={prompt}
                    type="button"
                    disabled={generatingConvId !== null}
                    onClick={() => void sendMessage(prompt)}
                    initial={
                      prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }
                    }
                    animate={{ opacity: 1, y: 0 }}
                    transition={{
                      duration: prefersReducedMotion ? 0.01 : 0.16,
                      delay: prefersReducedMotion ? 0 : index * 0.035,
                      ease: [0.22, 1, 0.36, 1],
                    }}
                    className="w-full px-3.5 py-2.5 rounded-[18px] bg-white border border-[#E7EBE5] hover:border-[#191B19] text-left text-xs font-medium text-[#191B19] flex items-center justify-between gap-2 shadow-xs active:scale-[0.99] transition-all disabled:opacity-50"
                  >
                    <span className="leading-snug">{prompt}</span>
                    <ArrowUp className="w-3.5 h-3.5 text-[#777F77] rotate-45 shrink-0" />
                  </m.button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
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
                          {activeFailedPrompt && (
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

                        {msg.wasTruncated && (
                          <div className="pt-2 mt-1 border-t border-[#E7EBE5] flex items-center justify-between gap-2">
                            <span className="text-[11px] font-medium text-[#777F77]">
                              Response reached the model length limit.
                            </span>
                            <button
                              type="button"
                              disabled={generatingConvId !== null}
                              onClick={() =>
                                void sendMessage(
                                  'Please continue from where you left off.'
                                )
                              }
                              className="px-2.5 py-1 rounded-full bg-[#191B19] text-[#DFFF52] text-[10px] font-semibold shrink-0 active:scale-95 transition-all disabled:opacity-45"
                            >
                              Continue →
                            </button>
                          </div>
                        )}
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

            <div
              ref={bottomAnchorRef}
              className={`h-2 ${isKeyboardOpen ? 'scroll-mb-24' : 'scroll-mb-40'}`}
            />
          </div>
        )}
      </div>

      {/* Viewport-Pinned Bottom Composer Bar:
          - Keyboard closed: sits cleanly right above BottomNavigation and follows page scroll.
          - Keyboard open: BottomNavigation hides and composer docks flush right above the virtual keyboard. */}
      {portalTarget &&
        dock(
          <div data-chat-composer=""
            style={isKeyboardOpen ? { top: `${visualBottomPx}px` } : undefined}
            className={
              isKeyboardOpen
                ? 'fixed left-1/2 -translate-x-1/2 -translate-y-full w-full max-w-[430px] px-3 pt-4 pb-2 bg-gradient-to-t from-[#F5F7F3] via-[#F5F7F3]/98 to-transparent z-40 pointer-events-none'
                : 'fixed bottom-[calc(4.85rem+env(safe-area-inset-bottom,0px))] left-1/2 -translate-x-1/2 w-full max-w-[430px] px-3 pt-5 pb-2.5 bg-gradient-to-t from-[#F5F7F3] via-[#F5F7F3]/95 to-transparent z-20 pointer-events-none'
            }
          >
            <div className="pointer-events-auto bg-white/95 backdrop-blur-md rounded-[26px] border border-[#DDE3DA] focus-within:border-[#191B19]/35 shadow-[0_8px_24px_-10px_rgba(25,27,25,0.18)] p-1.5 pl-3.5 flex items-end gap-2 transition-colors">
              <textarea
                ref={textareaRef}
                rows={1}
                value={inputValue}
                maxLength={MAX_USER_MESSAGE_CHARS}
                onChange={(e) => setInputValue(e.target.value)}
                onKeyDown={handleComposerKeyDown}
                disabled={generatingConvId !== null}
                placeholder="Ask about spending, bills, or savings..."
                aria-label="Message Pennywise AI"
                className="flex-1 min-w-0 py-2 bg-transparent text-[13px] text-[#191B19] placeholder:text-[#949D94] focus:outline-none resize-none max-h-[104px] leading-snug disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => void sendMessage(inputValue)}
                disabled={generatingConvId !== null || !inputValue.trim()}
                aria-label="Send message"
                className="w-9 h-9 rounded-full bg-[#191B19] hover:bg-[#252825] text-[#DFFF52] flex items-center justify-center shrink-0 active:scale-95 transition-all disabled:opacity-40"
              >
                {generatingConvId !== null ? (
                  <PwSpinner className="w-4 h-4 text-[#DFFF52]" />
                ) : (
                  <ArrowUp className="w-4 h-4 stroke-[2.5]" />
                )}
              </button>
            </div>
          </div>,
          portalTarget
        )}
    </LazyMotion>
  );
}
