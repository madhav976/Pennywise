import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { isCapacitorNative } from './api-client';

const addressKey = 'pennywise-pending-signup';
const delayKey = 'pw-resend-after';
const lifetime = 24 * 60 * 60 * 1000;
let nextSend = 0;

export function startResendDelay() {
  nextSend = Date.now() + 60_000;
  try { sessionStorage.setItem(delayKey, String(nextSend)); } catch { /* In-memory fallback. */ }
}

export function secondsRemaining() {
  try { nextSend = Number(sessionStorage.getItem(delayKey)) || nextSend; } catch {}
  return Math.max(0, Math.min(60, Math.ceil((nextSend - Date.now()) / 1000)));
}

// Keep the address on the originating device. Never put it in a URL or intent.
export async function rememberSignup(email: string) {
  if (!isCapacitorNative()) return;
  try {
    if (email) {
      await SecureStorage.setItem(addressKey, JSON.stringify({ email, until: Date.now() + lifetime }));
    } else {
      await SecureStorage.removeItem(addressKey);
    }
  } catch { /* Prefill is optional. */ }
}

export async function pendingSignup(): Promise<string> {
  if (!isCapacitorNative()) return '';
  try {
    const raw = await SecureStorage.getItem(addressKey);
    if (raw) {
      const value = JSON.parse(raw);
      if (value.until > Date.now() && typeof value.email === 'string') return value.email;
      await rememberSignup('');
    }
  } catch { /* Leave login usable when storage is unavailable. */ }
  return '';
}

export function androidLoginIntent(origin: string) {
  const fallback = encodeURIComponent(new URL('/login', origin).href);
  return 'intent://login/#Intent;scheme=pennywise;package=com.pennywise.app;S.browser_fallback_url=' + fallback + ';end';
}
