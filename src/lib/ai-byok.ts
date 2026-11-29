import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { apiFetch, isCapacitorNative } from '@/lib/api-client';

/**
 * Extensible AI provider identifier.
 * Currently supports `'gemini'`; designed so `'openrouter' | 'openai'`
 * plug into the exact same user-scoped vault and Settings UI contract.
 */
export type AiProviderId = 'gemini';

export type AiByokStatus = 'not_configured' | 'configured' | 'verified';

export type AiFeatureContext = 'chat' | 'receipt_ocr';

export interface MissingKeyGuardDecision {
  canProceed: boolean;
  shouldShowWarningModal: boolean;
  feature: AiFeatureContext;
  reason?: 'MISSING_KEY';
}

export const GEMINI_AI_STUDIO_KEY_URL = 'https://aistudio.google.com/app/apikey';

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

export interface WebStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
  key?: (index: number) => string | null;
  readonly length?: number;
}

export interface ByokVaultDeps {
  isNativePlatform: () => boolean;
  nativeStorage: NativeSecureStorageAdapter;
  webStorage?: () => WebStorageLike | null;
  subtleCrypto?: () => SubtleCrypto | null;
  getRandomBytes?: (length: number) => Uint8Array;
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

export function buildWebEncryptedRecordKey(
  provider: AiProviderId,
  userId: string
): string {
  const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
  if (!cleanUserId) {
    throw new Error('Cannot access BYOK storage without an authenticated userId.');
  }
  return `pennywise:byok:enc:v1:${provider}:${cleanUserId}`;
}

export function buildWebUserKeyMaterialStorageKey(userId: string): string {
  const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
  if (!cleanUserId) {
    throw new Error('Cannot access BYOK key material without an authenticated userId.');
  }
  return `pennywise:byok:kmat:v1:${cleanUserId}`;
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

/**
 * Evaluates whether an AI feature (`chat` or `receipt_ocr`) has a usable Gemini API key
 * or should present the Missing Gemini API Key warning modal before calling the backend.
 * Preserves non-image sample/demo `{ocrText}` flows without requiring a key.
 */
export function evaluateGeminiKeyAvailability(params: {
  feature: AiFeatureContext;
  apiKey: string | null | undefined;
  isSampleDemoFlow?: boolean;
}): MissingKeyGuardDecision {
  if (params.isSampleDemoFlow) {
    return {
      canProceed: true,
      shouldShowWarningModal: false,
      feature: params.feature,
    };
  }

  const cleanKey = sanitizeByokApiKeyInput(params.apiKey || '');
  if (cleanKey) {
    return {
      canProceed: true,
      shouldShowWarningModal: false,
      feature: params.feature,
    };
  }

  return {
    canProceed: false,
    shouldShowWarningModal: true,
    feature: params.feature,
    reason: 'MISSING_KEY',
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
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

function defaultWebStorage(): WebStorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

function defaultSubtleCrypto(): SubtleCrypto | null {
  try {
    if (typeof globalThis !== 'undefined' && globalThis.crypto?.subtle) {
      return globalThis.crypto.subtle;
    }
  } catch {
    // Ignore in non-secure contexts
  }
  return null;
}

function defaultRandomBytes(length: number): Uint8Array {
  const arr = new Uint8Array(length);
  globalThis.crypto.getRandomValues(arr);
  return arr;
}

interface EncryptedWebEnvelope {
  v: 1;
  alg: 'AES-GCM';
  iv: string;
  ct: string;
}

/**
 * Creates a user-scoped BYOK vault instance:
 * - Native Capacitor Android (`isNativePlatform() === true`): persists encrypted
 *   records via Android Keystore (`@aparajita/capacitor-secure-storage`) strictly
 *   namespaced by `pennywise:byok:${provider}:${userId}`.
 * - Web (`isNativePlatform() === false`): encrypts the record with Web Crypto
 *   `AES-GCM` (256-bit key derived from per-user random key material + user/provider
 *   AAD authentication tag + fresh 96-bit random IV per write) so reloading or
 *   reopening the browser restores the user's key & `Verified` status without ever
 *   storing plaintext API keys. Falls back safely to in-memory only if Web Crypto
 *   is unavailable. Revokes Web key material on explicit sign-out.
 */
export function createByokVault(deps?: Partial<ByokVaultDeps>) {
  const resolvedDeps: ByokVaultDeps = {
    isNativePlatform: deps?.isNativePlatform ?? isCapacitorNative,
    nativeStorage: deps?.nativeStorage ?? defaultNativeStorageAdapter,
    webStorage: deps?.webStorage ?? defaultWebStorage,
    subtleCrypto: deps?.subtleCrypto ?? defaultSubtleCrypto,
    getRandomBytes: deps?.getRandomBytes ?? defaultRandomBytes,
  };

  const memoryStore = new Map<string, AiByokRecord>();
  const derivedCryptoKeyCache = new Map<string, CryptoKey>();

  async function getOrCreateWebAesKey(
    userId: string,
    createIfMissing: boolean
  ): Promise<CryptoKey | null> {
    const cleanUserId = userId.trim();
    const cachedKey = derivedCryptoKeyCache.get(cleanUserId);
    if (cachedKey) return cachedKey;

    const subtle = resolvedDeps.subtleCrypto?.() ?? null;
    const storage = resolvedDeps.webStorage?.() ?? null;
    if (!subtle || !storage) {
      return null;
    }

    const kmatKey = buildWebUserKeyMaterialStorageKey(cleanUserId);
    let rawMaterialB64 = storage.getItem(kmatKey);

    if (!rawMaterialB64) {
      if (!createIfMissing) {
        return null;
      }
      const randomSecret = (resolvedDeps.getRandomBytes ?? defaultRandomBytes)(32);
      rawMaterialB64 = bytesToBase64(randomSecret);
      try {
        storage.setItem(kmatKey, rawMaterialB64);
      } catch {
        return null;
      }
    }

    try {
      const secretBytes = base64ToBytes(rawMaterialB64);
      const baseKey = await subtle.importKey(
        'raw',
        secretBytes as BufferSource,
        'PBKDF2',
        false,
        ['deriveKey']
      );

      const encoder = new TextEncoder();
      const salt = encoder.encode(`pennywise:byok:pbkdf2:v1:${cleanUserId}`);

      const aesKey = await subtle.deriveKey(
        {
          name: 'PBKDF2',
          salt: salt as BufferSource,
          iterations: 100_000,
          hash: 'SHA-256',
        },
        baseKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );

      derivedCryptoKeyCache.set(cleanUserId, aesKey);
      return aesKey;
    } catch {
      return null;
    }
  }

  async function encryptWebRecord(
    record: AiByokRecord
  ): Promise<EncryptedWebEnvelope | null> {
    const subtle = resolvedDeps.subtleCrypto?.() ?? null;
    if (!subtle) return null;

    const aesKey = await getOrCreateWebAesKey(record.userId, true);
    if (!aesKey) return null;

    const iv = (resolvedDeps.getRandomBytes ?? defaultRandomBytes)(12);
    const encoder = new TextEncoder();
    const aad = encoder.encode(
      `pennywise:byok:aad:v1:${record.provider}:${record.userId}`
    );
    const plaintext = encoder.encode(
      JSON.stringify({
        apiKey: record.apiKey,
        verified: record.verified,
        updatedAt: record.updatedAt,
      })
    );

    const cipherBuffer = await subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
        additionalData: aad as BufferSource,
        tagLength: 128,
      },
      aesKey,
      plaintext as BufferSource
    );

    return {
      v: 1,
      alg: 'AES-GCM',
      iv: bytesToBase64(iv),
      ct: bytesToBase64(new Uint8Array(cipherBuffer)),
    };
  }

  async function decryptWebRecord(
    provider: AiProviderId,
    userId: string,
    rawEnvelope: string
  ): Promise<AiByokRecord | null> {
    const subtle = resolvedDeps.subtleCrypto?.() ?? null;
    if (!subtle) return null;

    let parsedEnv: Partial<EncryptedWebEnvelope> | null = null;
    try {
      parsedEnv = JSON.parse(rawEnvelope);
    } catch {
      return null;
    }

    if (
      !parsedEnv ||
      parsedEnv.v !== 1 ||
      parsedEnv.alg !== 'AES-GCM' ||
      typeof parsedEnv.iv !== 'string' ||
      typeof parsedEnv.ct !== 'string'
    ) {
      return null;
    }

    const aesKey = await getOrCreateWebAesKey(userId, false);
    if (!aesKey) return null;

    try {
      const encoder = new TextEncoder();
      const aad = encoder.encode(
        `pennywise:byok:aad:v1:${provider}:${userId.trim()}`
      );
      const plainBuffer = await subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: base64ToBytes(parsedEnv.iv) as BufferSource,
          additionalData: aad as BufferSource,
          tagLength: 128,
        },
        aesKey,
        base64ToBytes(parsedEnv.ct) as BufferSource
      );

      const decoded = JSON.parse(new TextDecoder().decode(plainBuffer)) as {
        apiKey?: string;
        verified?: boolean;
        updatedAt?: string;
      };
      const cleanKey = sanitizeByokApiKeyInput(decoded?.apiKey || '');
      if (!cleanKey) return null;

      return {
        provider,
        userId: userId.trim(),
        apiKey: cleanKey,
        verified: Boolean(decoded?.verified),
        updatedAt:
          typeof decoded?.updatedAt === 'string'
            ? decoded.updatedAt
            : new Date().toISOString(),
      };
    } catch {
      return null;
    }
  }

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

    if (resolvedDeps.isNativePlatform()) {
      const raw = await resolvedDeps.nativeStorage.getItem(storageKey);
      if (!raw) return null;

      try {
        const parsed = JSON.parse(raw) as Partial<AiByokRecord> | null;
        const cleanKey = sanitizeByokApiKeyInput(parsed?.apiKey || '');
        if (!cleanKey) return null;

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

    // Web path: load & decrypt AES-GCM user-scoped envelope
    const webStore = resolvedDeps.webStorage?.() ?? null;
    if (!webStore) return null;

    const encKey = buildWebEncryptedRecordKey(provider, userId);
    const rawEnvelope = webStore.getItem(encKey);
    if (!rawEnvelope) return null;

    const decrypted = await decryptWebRecord(provider, userId, rawEnvelope);
    if (decrypted) {
      memoryStore.set(storageKey, decrypted);
      return { ...decrypted };
    }
    return null;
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
    const existing =
      memoryStore.get(storageKey) ||
      (await loadRecord(params.provider, params.userId));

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

    if (resolvedDeps.isNativePlatform()) {
      await resolvedDeps.nativeStorage.setItem(
        storageKey,
        JSON.stringify({
          apiKey: record.apiKey,
          verified: record.verified,
          updatedAt: record.updatedAt,
        })
      );
    } else {
      const webStore = resolvedDeps.webStorage?.() ?? null;
      if (webStore) {
        const envelope = await encryptWebRecord(record);
        if (envelope) {
          try {
            webStore.setItem(
              buildWebEncryptedRecordKey(params.provider, params.userId),
              JSON.stringify(envelope)
            );
          } catch {
            // Ignore quota errors; in-memory copy remains active for current session
          }
        }
      }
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

    if (resolvedDeps.isNativePlatform()) {
      await resolvedDeps.nativeStorage.removeItem(storageKey);
    } else {
      const webStore = resolvedDeps.webStorage?.() ?? null;
      if (webStore) {
        try {
          webStore.removeItem(buildWebEncryptedRecordKey(provider, userId));
        } catch {
          // Ignore storage errors
        }
      }
    }
  }

  /**
   * Immediately wipes all in-memory key & CryptoKey caches across all users.
   * Safe to call on account transitions without destroying another user's persisted
   * encrypted envelope.
   */
  function clearAllInMemory(): void {
    memoryStore.clear();
    derivedCryptoKeyCache.clear();
  }

  /**
   * Revokes & removes Web encrypted BYOK storage on explicit sign-out so shared
   * browsers never retain active key material after signing out (Native Android
   * keeps Keystore entries strictly isolated per userId).
   */
  function revokeWebSessionKeys(userId?: string): void {
    clearAllInMemory();
    if (resolvedDeps.isNativePlatform()) {
      return;
    }
    const webStore = resolvedDeps.webStorage?.() ?? null;
    if (!webStore) return;

    try {
      if (userId && userId.trim()) {
        const cleanId = userId.trim();
        webStore.removeItem(buildWebEncryptedRecordKey('gemini', cleanId));
        webStore.removeItem(buildWebUserKeyMaterialStorageKey(cleanId));
        return;
      }

      // If no specific userId was supplied, purge all Pennywise Web BYOK keys
      if (typeof webStore.length === 'number' && typeof webStore.key === 'function') {
        const keysToDelete: string[] = [];
        for (let i = 0; i < webStore.length; i++) {
          const k = webStore.key(i);
          if (
            k &&
            (k.startsWith('pennywise:byok:enc:v1:') ||
              k.startsWith('pennywise:byok:kmat:v1:'))
          ) {
            keysToDelete.push(k);
          }
        }
        for (const k of keysToDelete) {
          webStore.removeItem(k);
        }
      }
    } catch {
      // Ignore storage cleanup errors
    }
  }

  return {
    loadRecord,
    getCachedRecordSync,
    saveKey,
    markVerified,
    removeKey,
    clearAllInMemory,
    revokeWebSessionKeys,
  };
}

export const defaultByokVault = createByokVault();

export function clearAllInMemoryByokKeys(): void {
  defaultByokVault.clearAllInMemory();
}

export function revokeWebByokSessionOnSignOut(userId?: string): void {
  defaultByokVault.revokeWebSessionKeys(userId);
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
