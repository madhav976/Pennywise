import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { apiFetch, isCapacitorNative } from '@/lib/api-client';

/**
 * Extensible AI provider identifier.
 * Currently supports `'gemini'`; designed so `'openrouter' | 'openai'`
 * plug into the exact same user-scoped vault and Settings UI contract.
 */
export type AiProviderId = 'gemini';

export type AiByokStatus = 'not_configured' | 'configured' | 'verified';

export const BYOK_GEMINI_HEADER_NAME = 'X-Gemini-Api-Key';

export interface AiByokRecord {
  provider: AiProviderId;
  userId: string;
  apiKey: string;
  verified: boolean;
  updatedAt: string;
}

export interface NativeSecureStorageAdapter {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
}

export interface ByokVaultDeps {
  isNativePlatform: () => boolean;
  nativeStorage: NativeSecureStorageAdapter;
}

export function buildByokStorageKey(
  provider: AiProviderId,
  userId: string
): string {
  const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
  if (!cleanUserId) {
    throw new Error('Cannot access BYOK storage without an authenticated userId.');
  }
  return `pennywise:byok:${provider}:${cleanUserId}`;
}

export function sanitizeByokApiKeyInput(raw: string): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (
    trimmed === 'your-gemini-api-key' ||
    trimmed === 'YOUR_GEMINI_API_KEY'
  ) {
    return null;
  }
  return trimmed;
}

export function getByokRecordStatus(
  record: Pick<AiByokRecord, 'apiKey' | 'verified'> | null | undefined
): AiByokStatus {
  if (!record || !record.apiKey) {
    return 'not_configured';
  }
  return record.verified ? 'verified' : 'configured';
}

const defaultNativeStorageAdapter: NativeSecureStorageAdapter = {
  getItem: async (key: string) => {
    try {
      return await SecureStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: async (key: string, value: string) => {
    await SecureStorage.setItem(key, value);
  },
  removeItem: async (key: string) => {
    try {
      await SecureStorage.removeItem(key);
    } catch {
      // Ignore if key already absent
    }
  },
};

/**
 * Creates a user-scoped BYOK vault instance:
 * - Web (`isNativePlatform() === false`): stores keys strictly in-memory (`Map`).
 *   NEVER writes to `localStorage`, `sessionStorage`, cookies, IndexedDB, or
 *   `@aparajita/capacitor-secure-storage`'s web fallback.
 * - Native Capacitor Android (`isNativePlatform() === true`): persists encrypted
 *   records via Android Keystore (`@aparajita/capacitor-secure-storage`) strictly
 *   namespaced by `pennywise:byok:${provider}:${userId}`.
 */
export function createByokVault(
  deps: ByokVaultDeps = {
    isNativePlatform: isCapacitorNative,
    nativeStorage: defaultNativeStorageAdapter,
  }
) {
  const memoryStore = new Map<string, AiByokRecord>();

  async function loadRecord(
    provider: AiProviderId,
    userId: string
  ): Promise<AiByokRecord | null> {
    if (!userId || !userId.trim()) return null;
    const storageKey = buildByokStorageKey(provider, userId);

    const inMemory = memoryStore.get(storageKey);
    if (inMemory) {
      return { ...inMemory };
    }

    // Strictly skip native plugin on Web so localStorage is NEVER touched
    if (!deps.isNativePlatform()) {
      return null;
    }

    const raw = await deps.nativeStorage.getItem(storageKey);
    if (!raw) {
      return null;
    }

    try {
      const parsed = JSON.parse(raw) as Partial<AiByokRecord> | null;
      const cleanKey = sanitizeByokApiKeyInput(parsed?.apiKey || '');
      if (!cleanKey) {
        return null;
      }
      const record: AiByokRecord = {
        provider,
        userId: userId.trim(),
        apiKey: cleanKey,
        verified: Boolean(parsed?.verified),
        updatedAt:
          typeof parsed?.updatedAt === 'string'
            ? parsed.updatedAt
            : new Date().toISOString(),
      };
      memoryStore.set(storageKey, record);
      return { ...record };
    } catch {
      return null;
    }
  }

  function getCachedRecordSync(
    provider: AiProviderId,
    userId: string
  ): AiByokRecord | null {
    if (!userId || !userId.trim()) return null;
    const storageKey = buildByokStorageKey(provider, userId);
    const hit = memoryStore.get(storageKey);
    return hit ? { ...hit } : null;
  }

  async function saveKey(params: {
    provider: AiProviderId;
    userId: string;
    apiKey: string;
    verified?: boolean;
  }): Promise<AiByokRecord> {
    const cleanKey = sanitizeByokApiKeyInput(params.apiKey);
    if (!cleanKey) {
      throw new Error('Please enter a valid API key.');
    }

    const storageKey = buildByokStorageKey(params.provider, params.userId);
    const existing = memoryStore.get(storageKey);
    // Replacing an existing key with a different value resets verified -> false unless explicitly verified now
    const isSameKey = existing?.apiKey === cleanKey;
    const verified =
      params.verified !== undefined
        ? params.verified
        : isSameKey
        ? Boolean(existing?.verified)
        : false;

    const record: AiByokRecord = {
      provider: params.provider,
      userId: params.userId.trim(),
      apiKey: cleanKey,
      verified,
      updatedAt: new Date().toISOString(),
    };

    memoryStore.set(storageKey, record);

    if (deps.isNativePlatform()) {
      await deps.nativeStorage.setItem(
        storageKey,
        JSON.stringify({
          apiKey: record.apiKey,
          verified: record.verified,
          updatedAt: record.updatedAt,
        })
      );
    }

    return { ...record };
  }

  async function markVerified(
    provider: AiProviderId,
    userId: string,
    verified: boolean
  ): Promise<AiByokRecord | null> {
    const current = await loadRecord(provider, userId);
    if (!current) return null;
    return saveKey({
      provider,
      userId,
      apiKey: current.apiKey,
      verified,
    });
  }

  async function removeKey(
    provider: AiProviderId,
    userId: string
  ): Promise<void> {
    if (!userId || !userId.trim()) return;
    const storageKey = buildByokStorageKey(provider, userId);
    memoryStore.delete(storageKey);

    if (deps.isNativePlatform()) {
      await deps.nativeStorage.removeItem(storageKey);
    }
  }

  /**
   * Immediately wipes all in-memory key material across all users/providers.
   * Invoked on sign-out and account transitions.
   */
  function clearAllInMemory(): void {
    memoryStore.clear();
  }

  return {
    loadRecord,
    getCachedRecordSync,
    saveKey,
    markVerified,
    removeKey,
    clearAllInMemory,
  };
}

export const defaultByokVault = createByokVault();

export function clearAllInMemoryByokKeys(): void {
  defaultByokVault.clearAllInMemory();
}

export interface ValidateGeminiKeyResponse {
  valid: boolean;
  code?: string;
  error?: string;
}

/**
 * Tests a Gemini API key via `POST /api/ai/gemini/validate` sending the key
 * exclusively in the `X-Gemini-Api-Key` header.
 */
export async function testGeminiApiKeyConnection(
  rawKey: string
): Promise<ValidateGeminiKeyResponse> {
  const cleanKey = sanitizeByokApiKeyInput(rawKey);
  if (!cleanKey) {
    return {
      valid: false,
      code: 'MISSING_KEY',
      error: 'Please enter a Gemini API key to test.',
    };
  }

  try {
    const res = await apiFetch('/api/ai/gemini/validate', {
      method: 'POST',
      headers: {
        [BYOK_GEMINI_HEADER_NAME]: cleanKey,
      },
    });

    const json = await res.json().catch(() => ({}));
    if (res.ok && json?.valid === true) {
      return { valid: true };
    }

    return {
      valid: false,
      code: json?.code || 'INVALID_KEY',
      error:
        json?.error ||
        'Could not verify this Gemini API key. Please check the key and try again.',
    };
  } catch (err: any) {
    const isOfflineErr =
      err?.name === 'TypeError' ||
      /offline|failed to fetch|network/i.test(String(err?.message || ''));
    return {
      valid: false,
      code: 'NETWORK_ERROR',
      error: isOfflineErr
        ? 'You appear to be offline. Connect to the internet to test your Gemini API key.'
        : 'Connection error while testing your Gemini API key.',
    };
  }
}
