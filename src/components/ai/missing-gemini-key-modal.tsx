'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AnimatePresence,
  LazyMotion,
  domAnimation,
  m,
  useReducedMotion,
} from 'motion/react';
import {
  AlertTriangle,
  ExternalLink,
  KeyRound,
  Settings,
  X,
} from 'lucide-react';
import {
  type AiFeatureContext,
  GEMINI_AI_STUDIO_KEY_URL,
} from '@/lib/ai-byok';
import {
  isTopModal,
  registerModalCloseHandler,
} from '@/lib/capacitor-runtime';

export interface MissingGeminiKeyModalProps {
  isOpen: boolean;
  feature: AiFeatureContext;
  onClose: () => void;
  onOpenSettings: () => void;
}

export function MissingGeminiKeyModal({
  isOpen,
  feature,
  onClose,
  onOpenSettings,
}: MissingGeminiKeyModalProps) {
  const prefersReducedMotion = useReducedMotion();
  const titleId = useId();
  const descId = useId();
  const modalStackId = `missing-gemini-key-modal-${useId()}`;
  const onCloseRef = useRef(onClose);
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(() =>
    typeof document !== 'undefined' ? document.body : null
  );

  useEffect(() => {
    setPortalTarget(document.body);
  }, []);

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;

    const unregister = registerModalCloseHandler(modalStackId, () => {
      onCloseRef.current();
    });

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && isTopModal(modalStackId)) {
        e.stopPropagation();
        onCloseRef.current();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      unregister();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, modalStackId]);

  if (!portalTarget) return null;

  const isChat = feature === 'chat';
  const featureDescription = isChat
    ? 'To chat with Pennywise AI, add your personal Google Gemini API key in Settings first. Your key stays encrypted for your account and is never shared.'
    : 'To scan receipt photos with Gemini Vision OCR, add your personal Google Gemini API key in Settings first. Sample demo receipts and manual entry remain available anytime.';

  return createPortal(
    <LazyMotion features={domAnimation}>
      <AnimatePresence>
        {isOpen && (
          <div
            className="fixed inset-0 z-[130] flex items-center justify-center p-4"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={titleId}
            aria-describedby={descId}
          >
            {/* Backdrop */}
            <m.div
              key="missing-key-backdrop"
              aria-hidden="true"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: prefersReducedMotion ? 0.01 : 0.16 }}
              onClick={onClose}
              className="absolute inset-0 bg-[#191B19]/55 backdrop-blur-[3px]"
            />

            {/* Dialog Card */}
            <m.div
              key="missing-key-dialog"
              initial={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.94, y: 12 }
              }
              animate={
                prefersReducedMotion
                  ? { opacity: 1 }
                  : { opacity: 1, scale: 1, y: 0 }
              }
              exit={
                prefersReducedMotion
                  ? { opacity: 0 }
                  : { opacity: 0, scale: 0.96, y: 8 }
              }
              transition={{
                duration: prefersReducedMotion ? 0.01 : 0.2,
                ease: [0.22, 1, 0.36, 1],
              }}
              onClick={(e) => e.stopPropagation()}
              className="relative z-10 w-full max-w-[380px] rounded-[28px] bg-[#F5F7F3] border border-[#E7EBE5] p-5 shadow-2xl space-y-4"
            >
              {/* Header Row */}
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-2xl bg-[#191B19] text-[#DFFF52] flex items-center justify-center shrink-0 shadow-xs">
                    <KeyRound className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FEF6E7] border border-[#F3D7A5] text-[10px] font-semibold text-[#9A5B13]">
                      <AlertTriangle className="w-3 h-3 shrink-0" />
                      <span>API Key Missing</span>
                    </span>
                    <h2
                      id={titleId}
                      className="text-base font-bold text-[#191B19] tracking-tight mt-1 leading-snug"
                    >
                      Gemini API Key Required
                    </h2>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close warning dialog"
                  className="w-8 h-8 rounded-full bg-white border border-[#E7EBE5] text-[#191B19] hover:bg-[#EBF0E9] flex items-center justify-center active:scale-95 transition-all shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Explanation */}
              <p
                id={descId}
                className="text-xs text-[#4C544C] leading-relaxed"
              >
                {featureDescription}
              </p>

              {/* Quick Instructions Card */}
              <div className="rounded-2xl bg-white border border-[#E7EBE5] p-3.5 space-y-2">
                <p className="text-[11px] font-semibold text-[#191B19]">
                  How to set up in 30 seconds:
                </p>
                <ol className="text-[11px] text-[#5A625A] space-y-1 pl-4 list-decimal leading-relaxed">
                  <li>
                    Create a free key at{' '}
                    <a
                      href={GEMINI_AI_STUDIO_KEY_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-semibold text-[#191B19] underline decoration-[#84B553] underline-offset-2 hover:text-[#2E7D32]"
                    >
                      <span>Google AI Studio</span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                    </a>
                  </li>
                  <li>
                    Open{' '}
                    <span className="font-semibold text-[#191B19]">
                      Settings → AI &amp; Integrations → Gemini OCR
                    </span>
                  </li>
                  <li>Paste your key and tap Save or Test Connection.</li>
                </ol>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-col gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenSettings();
                  }}
                  className="w-full h-11 rounded-full bg-[#191B19] hover:bg-[#252825] text-[#DFFF52] text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-xs active:scale-[0.98] transition-all"
                >
                  <Settings className="w-4 h-4" />
                  <span>Open Gemini Settings</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  className="w-full h-10 rounded-full bg-white hover:bg-[#EBF0E9] border border-[#E7EBE5] text-[#191B19] text-xs font-semibold active:scale-[0.98] transition-all"
                >
                  Not Now
                </button>
              </div>
            </m.div>
          </div>
        )}
      </AnimatePresence>
    </LazyMotion>,
    portalTarget
  );
}
