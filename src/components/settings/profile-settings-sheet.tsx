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
import { isCapacitorNative } from '@/lib/api-client';
import { AiByokStatus } from '@/lib/ai-byok';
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
    loadActiveByokKey,
    saveByokKey,
    testAndSaveByokKey,
    removeByokKey,
  } = usePennywise();

  const currency = user?.currency || 'INR';

  // Profile fields
  const [profileName, setProfileName] = useState(user?.fullName || '');
  const [profileCurrency, setProfileCurrency] = useState(currency);

  // Gemini BYOK fields
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [savedKeySnapshot, setSavedKeySnapshot] = useState('');
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [isSavingKey, setIsSavingKey] = useState(false);
  const [isTestingKey, setIsTestingKey] = useState(false);
  const [isRemovingKey, setIsRemovingKey] = useState(false);
  const [keyFeedback, setKeyFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  const isNative = isCapacitorNative();

  // Sync form fields whenever Settings opens or active user changes
  useEffect(() => {
    if (!isSettingsOpen) {
      setShowGeminiKey(false);
      setKeyFeedback(null);
      return;
    }

    setProfileName(user?.fullName || '');
    setProfileCurrency(user?.currency || 'INR');

    let cancelled = false;
    void (async () => {
      const storedKey = await loadActiveByokKey('gemini');
      if (!cancelled) {
        setGeminiKeyInput(storedKey || '');
        setSavedKeySnapshot(storedKey || '');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isSettingsOpen, user?.id, user?.fullName, user?.currency, loadActiveByokKey]);

  const trimmedInput = geminiKeyInput.trim();
  const hasUnsavedKeyEdit = trimmedInput !== savedKeySnapshot;

  // Live visual status reflects unverified state immediately if user edits an already-verified key
  const effectiveStatus: AiByokStatus = !trimmedInput && !savedKeySnapshot
    ? 'not_configured'
    : hasUnsavedKeyEdit
    ? trimmedInput
      ? 'configured'
      : 'not_configured'
    : geminiByokStatus;

  const statusMeta = (() => {
    switch (effectiveStatus) {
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

  const handleSaveGeminiKey = async () => {
    if (isSavingKey || isTestingKey || isRemovingKey) return;
    setKeyFeedback(null);
    setIsSavingKey(true);
    try {
      const res = await saveByokKey('gemini', geminiKeyInput);
      if (!res.ok) {
        setKeyFeedback({
          type: 'error',
          message: res.error || 'Please enter a valid Gemini API key.',
        });
        return;
      }
      setSavedKeySnapshot(trimmedInput);
      setKeyFeedback({
        type: 'info',
        message:
          'API key saved. Tap "Test Connection" to verify it with Google Gemini.',
      });
    } finally {
      setIsSavingKey(false);
    }
  };

  const handleTestConnection = async () => {
    if (isTestingKey || isSavingKey || isRemovingKey) return;
    setKeyFeedback(null);
    if (!window.confirm('Send your API key through PennyWise to Google Gemini to test the connection?')) return;
    setIsTestingKey(true);
    try {
      const res = await testAndSaveByokKey('gemini', geminiKeyInput);
      if (!res.ok) {
        setKeyFeedback({
          type: 'error',
          message:
            res.error || 'Gemini API key verification failed. Check your key.',
        });
        return;
      }
      setSavedKeySnapshot(trimmedInput);
      setKeyFeedback({
        type: 'success',
        message:
          'Connection verified! AI Chat and Receipt OCR will use your Gemini API key.',
      });
    } finally {
      setIsTestingKey(false);
    }
  };

  const handleRemoveKey = async () => {
    if (isRemovingKey || isSavingKey || isTestingKey) return;
    setKeyFeedback(null);
    setIsRemovingKey(true);
    try {
      await removeByokKey('gemini');
      setGeminiKeyInput('');
      setSavedKeySnapshot('');
      setShowGeminiKey(false);
      setKeyFeedback({
        type: 'info',
        message: 'Gemini API key removed from this session/device.',
      });
    } finally {
      setIsRemovingKey(false);
    }
  };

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
              {effectiveStatus === 'verified' && (
                <CheckCircle2 className="w-3 h-3" />
              )}
              <span>{statusMeta.label}</span>
            </span>
          </div>

          <p className="text-xs text-[#777F77] leading-relaxed">
            Use your own Google Gemini API key so receipt scanning runs on your personal quota.{' '}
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
                placeholder="Paste your Gemini API key"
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

          {/* Inline Key Action Feedback */}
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
              disabled={!trimmedInput || isSavingKey || isTestingKey || isRemovingKey}
              onClick={handleSaveGeminiKey}
              className="h-10 px-4 rounded-full bg-[#EBF0E9] hover:bg-[#DFE7DC] text-[#191B19] text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-50"
            >
              {isSavingKey && <PwSpinner className="w-3.5 h-3.5 text-[#191B19]" />}
              <span>{isSavingKey ? 'Saving...' : 'Save'}</span>
            </button>

            <button
              type="button"
              disabled={!trimmedInput || isTestingKey || isSavingKey || isRemovingKey}
              onClick={handleTestConnection}
              className="flex-1 min-w-[132px] h-10 px-4 rounded-full bg-[#191B19] hover:bg-[#252825] text-[#DFFF52] text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-50"
            >
              {isTestingKey ? (
                <PwSpinner className="w-3.5 h-3.5 text-[#DFFF52]" />
              ) : (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              <span>{isTestingKey ? 'Testing...' : 'Test Connection'}</span>
            </button>

            {(savedKeySnapshot || trimmedInput) && (
              <button
                type="button"
                disabled={isRemovingKey || isSavingKey || isTestingKey}
                onClick={handleRemoveKey}
                aria-label="Remove Gemini API key"
                className="h-10 px-3.5 rounded-full bg-white border border-[#F5C2C7] text-[#B42318] hover:bg-[#FFEFEF] text-xs font-semibold inline-flex items-center justify-center gap-1 active:scale-95 transition-all disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Remove</span>
              </button>
            )}
          </div>

          {/* Explicit Storage Security Notice (Web vs. Android) */}
          <div className="p-3 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] flex items-start gap-2 text-[11px] text-[#5A625A] leading-snug">
            <ShieldCheck className="w-4 h-4 text-[#2E7D32] shrink-0 mt-0.5" />
            <span>
              {isNative
                ? 'Encrypted in Android Keystore on this device and strictly isolated to your account.'
                : 'Encrypted locally in this browser (AES-GCM) and scoped to your account across reloads — cleared when you sign out.'}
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
