'use client';

import Link from 'next/link';
import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { usePennywise } from '@/context/pennywise-context';
import { defaultByokVault } from '@/lib/ai-byok';
import { MobileBottomSheet, PwSpinner } from '@/components/ui/pw-icon';

export function ProfileSettingsSheet() {
  const {
    user,
    isSettingsOpen,
    closeSettingsSheet,
    isSupabaseConnected,
    updateProfile,
    signOut,
    isSigningOut,
    geminiByokStatus,
    manageGeminiKey,
  } = usePennywise();

  const currency = user?.currency || 'INR';

  // Profile fields
  const [profileName, setProfileName] = useState(user?.fullName || '');
  const [profileCurrency, setProfileCurrency] = useState(currency);

  // Gemini BYOK fields
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [hasDeviceKey, setHasDeviceKey] = useState(false);
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [pending, setPending] = useState<'save' | 'test' | 'remove' | 'import' | null>(null);
  const [keyFeedback, setKeyFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  useEffect(() => {
    setProfileName(user?.fullName || '');
    setProfileCurrency(user?.currency || 'INR');
  }, [isSettingsOpen, user?.id, user?.fullName, user?.currency]);

  useEffect(() => {
    setGeminiKeyInput('');
    setShowGeminiKey(false);
    setKeyFeedback(null);
    setHasDeviceKey(false);
    if (!isSettingsOpen || !user?.id) return;
    const owner = user.id;
    let cancelled = false;
    void (async () => {
      const result = await manageGeminiKey('status');
      if (cancelled || !result.ok || result.status !== 'not_configured') return;
      const local = await defaultByokVault.loadRecord('gemini', owner);
      if (!cancelled) setHasDeviceKey(Boolean(local?.apiKey));
    })();
    return () => { cancelled = true; };
  }, [isSettingsOpen, user?.id, manageGeminiKey]);

  const trimmedInput = geminiKeyInput.trim();
  const saved = geminiByokStatus === 'configured' || geminiByokStatus === 'verified';
  const busy = !!pending || geminiByokStatus === 'loading' || geminiByokStatus === 'unavailable';

  const statusMeta = (() => {
    switch (geminiByokStatus) {
      case 'loading':
      case 'unavailable':
        return {
          label: geminiByokStatus === 'loading' ? 'Checking...' : 'Unavailable',
          className: 'bg-[#F3F4F2] text-[#666E66] border border-[#E2E6E0]',
        };
      case 'verified':
        return {
          label: 'Verified',
          className: 'bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9]',
        };
      case 'configured':
        return {
          label: 'Configured',
          className: 'bg-[#FEF6E7] text-[#9A5B13] border border-[#F3D7A5]',
        };
      default:
        return {
          label: 'Not configured',
          className: 'bg-[#F3F4F2] text-[#666E66] border border-[#E2E6E0]',
        };
    }
  })();

  async function handleKey(action: 'save' | 'test' | 'remove' | 'import') {
    if (busy || !user?.id) return;
    if (action === 'remove' && !window.confirm('Remove your saved Gemini key from this PennyWise account on all devices? This does not revoke it at Google.')) return;
    if (action === 'test' && !window.confirm(trimmedInput
      ? 'Test this key with Google Gemini and save it to your PennyWise account if it works? This replaces any previous account key.'
      : 'Test your saved account key with Google Gemini?')) return;
    if (action === 'save' && saved && !window.confirm('Replace your saved key on all devices?')) return;
    setPending(action);
    setKeyFeedback(null);
    try {
      const key = action === 'import'
        ? (await defaultByokVault.loadRecord('gemini', user.id))?.apiKey
        : trimmedInput || undefined;
      if ((action === 'import' || action === 'save') && !key) {
        setKeyFeedback({ type: 'error', message: 'Paste your Gemini key to save it.' });
        return;
      }
      const result = await manageGeminiKey(action === 'import' ? 'save' : action, action === 'remove' ? undefined : key);
      if (!result.ok) {
        setKeyFeedback({ type: 'error', message: result.error });
        return;
      }
      setGeminiKeyInput('');
      setShowGeminiKey(false);
      setHasDeviceKey(false);
      setKeyFeedback({
        type: 'success',
        message: action === 'remove' ? 'Key removed from your account.'
          : action === 'test' ? 'Connection verified. Your key is ready on all updated devices.'
          : 'Key saved to your account. Test the connection to verify it.',
      });
    } finally {
      setPending(null);
    }
  }

  return (
    <MobileBottomSheet
      isOpen={isSettingsOpen}
      onClose={closeSettingsSheet}
      title="Profile & Preferences"
      subtitle={user?.email || 'Authenticated Account'}
      footer={
        <button
          type="button"
          onClick={() => {
            updateProfile({
              fullName: profileName,
              currency: profileCurrency,
            });
            closeSettingsSheet();
          }}
          className="w-full h-[52px] rounded-full bg-[#191B19] hover:bg-[#252825] text-[#DFFF52] text-xs font-semibold flex items-center justify-center gap-2 shadow-xs active:scale-[0.98] transition-all"
        >
          <Check className="w-4 h-4 text-[#DFFF52]" />
          <span>Save Preferences</span>
        </button>
      }
    >
      <div className="preference-grid space-y-4">
        {/* User Profile Header Card */}
        <div className="bg-white rounded-[24px] p-5 border border-[#E7EBE5] shadow-xs">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 rounded-2xl bg-[#191B19] text-[#DFFF52] flex items-center justify-center text-base font-bold shrink-0 shadow-xs">
              {(user?.fullName || user?.email || 'P').charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <p className="text-sm font-bold text-[#191B19] truncate">
                  {user?.fullName || 'Pennywise Member'}
                </p>
                <span className="px-2 py-0.5 rounded-full bg-[#EBF0E9] text-[10px] font-semibold text-[#191B19] shrink-0">
                  Pro
                </span>
              </div>
              <p className="text-xs text-[#777F77] truncate mt-0.5">
                {user?.email}
              </p>
            </div>
          </div>
        </div>

        {/* Preferences Section */}
        <div className="bg-white rounded-[24px] p-5 border border-[#E7EBE5] shadow-xs space-y-4">
          <div>
            <label className="block text-xs font-semibold text-[#191B19] mb-2">
              Display Name
            </label>
            <input
              type="text"
              value={profileName}
              onChange={(e) => setProfileName(e.target.value)}
              placeholder="Your full name"
              className="w-full h-12 px-4 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-sm font-medium text-[#191B19] placeholder:text-[#9BA39B] focus:outline-none focus:border-[#191B19] focus:ring-1 focus:ring-[#191B19] transition-all"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-[#191B19] mb-2">
              Preferred Currency
            </label>
            <div className="grid grid-cols-4 gap-2.5">
              {[
                { code: 'INR', symbol: '₹' },
                { code: 'USD', symbol: '$' },
                { code: 'EUR', symbol: '€' },
                { code: 'GBP', symbol: '£' },
              ].map(({ code, symbol }) => {
                const active = profileCurrency === code;
                return (
                  <button
                    key={code}
                    type="button"
                    onClick={() => setProfileCurrency(code)}
                    className={`h-12 rounded-2xl text-xs font-semibold border flex flex-col items-center justify-center gap-0.5 transition-all active:scale-95 ${
                      active
                        ? 'bg-[#191B19] border-[#191B19] text-[#DFFF52] shadow-xs ring-1 ring-[#191B19]'
                        : 'bg-[#F5F7F3] border-[#E7EBE5] text-[#777F77] hover:border-[#191B19] hover:bg-white'
                    }`}
                  >
                    <span className="font-bold">{code}</span>
                    <span className="text-[10px] opacity-80 font-medium">
                      {symbol}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* AI & Integrations -> Gemini OCR (BYOK) */}
        <div data-integration=""
          id="settings-gemini-ocr"
          className="bg-white rounded-[24px] p-5 border border-[#E7EBE5] shadow-xs space-y-3.5"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-3 min-w-0">
              <div className="w-9 h-9 rounded-2xl bg-[#191B19] text-[#DFFF52] flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[#777F77]">
                  AI & Integrations
                </p>
                <h4 className="text-sm font-bold text-[#191B19] leading-snug">
                  Gemini OCR
                </h4>
              </div>
            </div>

            <span
              className={`px-2.5 py-1 rounded-full text-[10px] font-semibold inline-flex items-center gap-1 shrink-0 ${statusMeta.className}`}
            >
              {geminiByokStatus === 'verified' && (
                <CheckCircle2 className="w-3 h-3" />
              )}
              <span>{statusMeta.label}</span>
            </span>
          </div>

          <p className="text-xs text-[#777F77] leading-relaxed">
            Chat and receipt scanning use your personal Google Gemini quota.{' '}
            <a
              href="https://aistudio.google.com/app/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-[#191B19] underline inline-flex items-center gap-0.5 hover:opacity-80"
            >
              <span>Get key in Google AI Studio</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </p>

          {/* Masked API Key Input with Show/Hide */}
          <div>
            <label
              htmlFor="gemini-api-key-input"
              className="block text-xs font-semibold text-[#191B19] mb-1.5"
            >
              Gemini API Key
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-[#777F77] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="gemini-api-key-input"
                type={showGeminiKey ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                value={geminiKeyInput}
                onChange={(e) => {
                  setGeminiKeyInput(e.target.value);
                  if (keyFeedback) setKeyFeedback(null);
                }}
                disabled={!!pending}
                maxLength={512}
                placeholder={saved ? 'Saved securely. Paste to replace' : 'Paste your Gemini API key'}
                className="w-full h-12 pl-10 pr-11 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-mono text-[#191B19] placeholder:font-sans placeholder:text-[#9BA39B] focus:outline-none focus:border-[#191B19] focus:ring-1 focus:ring-[#191B19] transition-all"
              />
              <button
                type="button"
                onClick={() => setShowGeminiKey((prev) => !prev)}
                aria-label={showGeminiKey ? 'Hide API key' : 'Show API key'}
                className="w-8 h-8 rounded-xl text-[#777F77] hover:text-[#191B19] hover:bg-white flex items-center justify-center absolute right-2 top-1/2 -translate-y-1/2 transition-colors"
              >
                {showGeminiKey ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          {hasDeviceKey && !saved && !trimmedInput && (
            <button type="button" disabled={busy} onClick={() => handleKey('import')}
              className="text-xs text-[#2E7D32] font-semibold underline">
              {pending === 'import' ? 'Saving...' : 'Save the key on this device to my account'}
            </button>
          )}
          {geminiByokStatus === 'unavailable' && (
            <button type="button" className="text-xs font-semibold underline" onClick={() => void manageGeminiKey('status')}>
              Cannot check your saved key. Retry
            </button>
          )}

          {keyFeedback && (
            <div
              className={`p-3 rounded-2xl text-xs flex items-start gap-2 ${
                keyFeedback.type === 'success'
                  ? 'bg-[#E8F5E9] border border-[#C8E6C9] text-[#1B5E20]'
                  : keyFeedback.type === 'error'
                  ? 'bg-[#FFEFEF] border border-[#F5C2C7] text-[#B42318]'
                  : 'bg-[#F5F7F3] border border-[#E7EBE5] text-[#191B19]'
              }`}
            >
              {keyFeedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{keyFeedback.message}</span>
            </div>
          )}

          {/* Save / Test Connection / Remove Key Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!trimmedInput || busy}
              onClick={() => handleKey('save')}
              className="h-10 px-4 rounded-full bg-[#EBF0E9] hover:bg-[#DFE7DC] text-[#191B19] text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-50"
            >
              {pending === 'save' && <PwSpinner className="w-3.5 h-3.5 text-[#191B19]" />}
              <span>{pending === 'save' ? 'Saving...' : saved ? 'Replace key' : 'Save to account'}</span>
            </button>

            <button
              type="button"
              disabled={(!trimmedInput && !saved) || busy}
              onClick={() => handleKey('test')}
              className="flex-1 min-w-[132px] h-10 px-4 rounded-full bg-[#191B19] hover:bg-[#252825] text-[#DFFF52] text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-50"
            >
              {pending === 'test' ? (
                <PwSpinner className="w-3.5 h-3.5 text-[#DFFF52]" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>{pending === 'test' ? 'Testing...' : trimmedInput ? 'Test & save' : 'Test connection'}</span>
            </button>

            {saved && (
              <button
                type="button"
                disabled={busy}
                onClick={() => handleKey('remove')}
                aria-label="Remove Gemini API key"
                className="h-10 px-3.5 rounded-full bg-white border border-[#F5C2C7] text-[#B42318] hover:bg-[#FFEFEF] text-xs font-semibold inline-flex items-center justify-center gap-1 active:scale-95 transition-all disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove</span>
              </button>
            )}
          </div>


          <div className="p-3 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] flex items-start gap-2 text-[11px] text-[#5A625A] leading-snug">
            <ShieldCheck className="w-4 h-4 text-[#2E7D32] shrink-0 mt-0.5" />
            <span>
              Saved keys are encrypted in your PennyWise account and stay available after logout on web and updated Android devices. You can remove the key here at any time.
            </span>
          </div>
        </div>

        {/* Backend Sync Information */}
        <div className="p-4 rounded-[24px] bg-white border border-[#E7EBE5] shadow-xs flex items-center justify-between text-xs">
          <div className="flex items-center gap-3.5">
            <span
              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                isSupabaseConnected
                  ? 'bg-[#2E7D32] ring-4 ring-[#EBF0E9]'
                  : 'bg-[#F59E0B] ring-4 ring-[#FEF3C7]'
              }`}
            />
            <div className="min-w-0">
              <p className="font-semibold text-[#191B19] leading-snug">
                {isSupabaseConnected ? 'Cloud Sync Active' : 'Offline'}
              </p>
              <p className="text-[11px] text-[#777F77] mt-0.5 leading-tight">
                {isSupabaseConnected
                  ? 'Connected to Supabase'
                  : 'Cloud sync unavailable'}
              </p>
            </div>
          </div>
        </div>

        <nav className="flex flex-wrap justify-center gap-4 text-xs underline" aria-label="Account and privacy">
          <Link onClick={closeSettingsSheet} href="/privacy">Privacy Policy</Link>
          <Link onClick={closeSettingsSheet} href="/terms">Terms of Service</Link>
          <Link onClick={closeSettingsSheet} className="text-red-700" href="/delete-account">Delete my profile</Link>
        </nav>
        {/* Sign Out Action */}
        <button
          type="button"
          disabled={isSigningOut}
          onClick={async () => {
            if (isSigningOut) return;
            closeSettingsSheet();
            await signOut();
          }}
          className="w-full h-12 rounded-full bg-white border border-[#F5C2C7] text-[#E5484D] hover:bg-[#FFEFEF] text-xs font-semibold flex items-center justify-center gap-2 shadow-xs active:scale-[0.98] transition-all disabled:opacity-50"
        >
          <LogOut className="w-4 h-4" />
          <span>{isSigningOut ? 'Signing Out…' : 'Sign Out Securely'}</span>
        </button>
      </div>
    </MobileBottomSheet>
  );
}
