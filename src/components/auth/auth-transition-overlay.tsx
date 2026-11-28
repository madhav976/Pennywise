'use client';

import React from 'react';
import { ShieldCheck, Sparkles } from 'lucide-react';
import { PwSpinner } from '@/components/ui/pw-icon';

export type AuthTransitionMode = 'signing_in' | 'signing_out';

export interface AuthTransitionOverlayProps {
  mode: AuthTransitionMode;
}

const TRANSITION_COPY: Record<
  AuthTransitionMode,
  {
    title: string;
    subtitle: string;
  }
> = {
  signing_in: {
    title: 'Signing you in…',
    subtitle: 'Preparing your financial dashboard',
  },
  signing_out: {
    title: 'Signing you out…',
    subtitle: 'Securing your session',
  },
};

export function getAuthTransitionCopy(mode: AuthTransitionMode): {
  title: string;
  subtitle: string;
} {
  return TRANSITION_COPY[mode];
}

/**
 * Full-screen Pennywise authentication transition overlay shared across sign-in
 * and sign-out flows so both feel like cohesive states of the same experience.
 */
export function AuthTransitionOverlay({ mode }: AuthTransitionOverlayProps) {
  const { title, subtitle } = getAuthTransitionCopy(mode);

  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      data-testid={`auth-transition-${mode}`}
      className="fixed inset-0 z-[200] w-full bg-[#E4EAE0] flex justify-center items-center overflow-hidden animate-fadeIn"
    >
      <div className="w-full max-w-[430px] min-h-dvh bg-[#F5F7F3] flex flex-col items-center justify-between px-6 pt-[calc(3rem+env(safe-area-inset-top,0px))] pb-[calc(2.5rem+env(safe-area-inset-bottom,0px))] shadow-pw-elevated">
        <div />

        <div className="flex flex-col items-center text-center space-y-5">
          <div className="relative flex items-center justify-center">
            <div className="w-16 h-16 rounded-3xl bg-[#191B19] flex items-center justify-center text-[#DFFF52] shadow-pw-elevated">
              <Sparkles className="w-7 h-7" />
            </div>
            <div className="absolute -bottom-1.5 -right-1.5 w-7 h-7 rounded-full bg-white border border-[#E7EBE5] shadow-xs flex items-center justify-center">
              <PwSpinner className="w-4 h-4 text-[#191B19]" />
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-base font-bold tracking-tight text-[#191B19]">
              {title}
            </p>
            <p className="text-xs text-[#777F77]">{subtitle}</p>
          </div>
        </div>

        <div className="flex items-center justify-center gap-1.5 text-[11px] text-[#9EA89E]">
          <ShieldCheck className="w-3.5 h-3.5 text-[#2E7D32]" />
          <span>Pennywise · Encrypted Financial Session</span>
        </div>
      </div>
    </div>
  );
}
