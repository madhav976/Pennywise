import { apiFetch } from '@/lib/api-client';
import type { AiByokStatus } from '@/lib/ai-byok';

export type AccountKeyStatus = AiByokStatus | 'loading' | 'unavailable';
export type KeyAction = 'status' | 'save' | 'test' | 'remove';
export type KeyResult = { ok: true; status: AiByokStatus } | { ok: false; error: string };

export async function requestGeminiKey(owner: string, action: KeyAction, key?: string): Promise<KeyResult> {
  const unavailable = 'Cannot reach your Gemini settings. Check your connection and retry.';
  try {
    const response = await apiFetch('/api/ai/gemini/key', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-PennyWise-Account': owner },
      cache: 'no-store',
      body: JSON.stringify({ action, key }),
    });
    const result = await response.json();
    if (!response.ok) return { ok: false, error: result?.error || unavailable };
    if (['configured', 'verified', 'not_configured'].includes(result?.status)) {
      return { ok: true, status: result.status };
    }
  } catch {
    // Do not log credentials or request payloads.
  }
  return { ok: false, error: unavailable };
}
