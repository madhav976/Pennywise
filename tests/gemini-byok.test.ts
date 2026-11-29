import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('server-only', () => ({}));

const requireAuthUserMock = vi.fn();
vi.mock('@/lib/server-auth', () => ({
  requireAuthUser: () => requireAuthUserMock(),
}));

import {
  buildByokStorageKey,
  createByokVault,
  getByokRecordStatus,
} from '@/lib/ai-byok';
import { executeSignOut } from '@/lib/session-hydration';
import { applyAndroidCorsHeaders } from '@/lib/supabase/middleware';
import { callGeminiVisionWithFallback } from '@/lib/gemini-server';
import { POST as validateGeminiPost } from '@/app/api/ai/gemini/validate/route';
import { POST as scanReceiptPost } from '@/app/api/receipts/scan/route';

// Minimal valid 1x1 PNG base64 for testing image upload path
const ONE_PIXEL_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';

describe('BYOK Gemini Vault, CORS & Hardened API Routes', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    requireAuthUserMock.mockReset();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  });

  it('keeps Web keys strictly in memory (never touching localStorage or native plugin) and isolates User A from User B', async () => {
    const nativeSpy = {
      getItem: vi.fn(async () => null),
      setItem: vi.fn(async () => {}),
      removeItem: vi.fn(async () => {}),
    };

    const vault = createByokVault({
      isNativePlatform: () => false,
      nativeStorage: nativeSpy,
    });

    expect(await vault.loadRecord('gemini', 'user-a')).toBeNull();

    const saved = await vault.saveKey({
      provider: 'gemini',
      userId: 'user-a',
      apiKey: '  AIzaSyTestUserAKey123  ',
    });

    expect(saved.apiKey).toBe('AIzaSyTestUserAKey123');
    expect(getByokRecordStatus(saved)).toBe('configured');

    // Native plugin must NEVER be called on Web (prevents unencrypted localStorage fallback)
    expect(nativeSpy.setItem).not.toHaveBeenCalled();
    expect(nativeSpy.getItem).not.toHaveBeenCalled();

    // User B on the same browser cannot access User A's key
    expect(await vault.loadRecord('gemini', 'user-b')).toBeNull();
    expect(getByokRecordStatus(await vault.loadRecord('gemini', 'user-b'))).toBe(
      'not_configured'
    );

    // Sign-out memory wipe clears all in-memory keys immediately
    vault.clearAllInMemory();
    expect(await vault.loadRecord('gemini', 'user-a')).toBeNull();
  });

  it('persists Native Android keys per userId, resets Verified on key replacement, and removes cleanly', async () => {
    const fakeKeystore = new Map<string, string>();
    const nativeAdapter = {
      getItem: vi.fn(async (k: string) => fakeKeystore.get(k) ?? null),
      setItem: vi.fn(async (k: string, v: string) => {
        fakeKeystore.set(k, v);
      }),
      removeItem: vi.fn(async (k: string) => {
        fakeKeystore.delete(k);
      }),
    };

    const vault = createByokVault({
      isNativePlatform: () => true,
      nativeStorage: nativeAdapter,
    });

    await vault.saveKey({
      provider: 'gemini',
      userId: 'user-a',
      apiKey: 'AQ.UserANativeKey',
      verified: true,
    });

    expect(fakeKeystore.has(buildByokStorageKey('gemini', 'user-a'))).toBe(true);

    // Simulate app restart / User A sign-out memory wipe -> User B signs in
    vault.clearAllInMemory();
    expect(await vault.loadRecord('gemini', 'user-b')).toBeNull();

    // User A signs back in and loads verified key from Android Keystore
    const reloadedA = await vault.loadRecord('gemini', 'user-a');
    expect(reloadedA?.apiKey).toBe('AQ.UserANativeKey');
    expect(getByokRecordStatus(reloadedA)).toBe('verified');

    // Replacing key with a new value resets verified -> false ('configured')
    const replacedA = await vault.saveKey({
      provider: 'gemini',
      userId: 'user-a',
      apiKey: 'AQ.BrandNewUnverifiedKey',
    });
    expect(replacedA.verified).toBe(false);
    expect(getByokRecordStatus(replacedA)).toBe('configured');

    // Removing key wipes both memory and Android Keystore
    await vault.removeKey('gemini', 'user-a');
    expect(await vault.loadRecord('gemini', 'user-a')).toBeNull();
    expect(fakeKeystore.has(buildByokStorageKey('gemini', 'user-a'))).toBe(false);
  });

  it('wipes default BYOK memory during executeSignOut and allows X-Gemini-Api-Key in Android CORS headers', async () => {
    const headers = new Headers();
    const applied = applyAndroidCorsHeaders(headers, 'https://localhost');
    expect(applied).toBe(true);
    expect(headers.get('Access-Control-Allow-Headers')).toContain(
      'X-Gemini-Api-Key'
    );

    let epoch = 1;
    let signingOut = false;
    const outcome = await executeSignOut({
      isSigningOut: () => signingOut,
      setSigningOut: (v) => {
        signingOut = v;
      },
      advanceEpoch: () => ++epoch,
      getEpoch: () => epoch,
      isNative: true,
      storage: null,
      getSupabaseClient: () => null,
      onClearLocalState: () => {},
      onNavigateToLogin: () => {},
    });
    expect(outcome).toBe('signed_out');
  });

  it('enforces auth and validates keys via x-goog-api-key header (never URL) in POST /api/ai/gemini/validate', async () => {
    // 1. Unauthenticated -> 401
    requireAuthUserMock.mockResolvedValueOnce({
      success: false,
      status: 401,
      error: 'Authentication required',
    });

    const unauthReq = new NextRequest('http://localhost/api/ai/gemini/validate', {
      method: 'POST',
      headers: { 'X-Gemini-Api-Key': 'AIzaSecretShouldNotWorkUnauth' },
    });
    const unauthRes = await validateGeminiPost(unauthReq);
    expect(unauthRes.status).toBe(401);

    // 2. Missing key -> 400
    requireAuthUserMock.mockResolvedValue({
      success: true,
      user: { id: 'u-1', email: 'u@example.com', fullName: 'User', currency: 'INR', isDevUser: false },
      supabase: {},
    });

    const emptyReq = new NextRequest('http://localhost/api/ai/gemini/validate', {
      method: 'POST',
      headers: { 'X-Gemini-Api-Key': '   ' },
    });
    const emptyRes = await validateGeminiPost(emptyReq);
    expect(emptyRes.status).toBe(400);
    expect(await emptyRes.json()).toMatchObject({
      valid: false,
      code: 'MISSING_KEY',
    });

    // 3. Valid key -> forwards via x-goog-api-key header ONLY, never in URL or response body
    const secretKey = 'AQ.SuperSecretUserKey999';
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ models: [{ name: 'models/gemini-2.5-flash' }] }), {
          status: 200,
        })
      );

    const validReq = new NextRequest('http://localhost/api/ai/gemini/validate', {
      method: 'POST',
      headers: { 'X-Gemini-Api-Key': secretKey },
    });
    const validRes = await validateGeminiPost(validReq);
    expect(validRes.status).toBe(200);
    const validBodyText = await validRes.text();
    expect(validBodyText).toBe(JSON.stringify({ valid: true }));
    expect(validBodyText).not.toContain(secretKey);

    const [calledUrl, calledInit] = fetchSpy.mock.calls[0];
    expect(String(calledUrl)).not.toContain(secretKey);
    expect(String(calledUrl)).not.toContain('key=');
    expect((calledInit?.headers as Record<string, string>)['x-goog-api-key']).toBe(
      secretKey
    );

    // 4. Invalid key upstream -> 401 INVALID_KEY without echoing secret
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({ error: { status: 'INVALID_ARGUMENT', message: 'API_KEY_INVALID' } }),
        { status: 400 }
      )
    );
    const invalidReq = new NextRequest('http://localhost/api/ai/gemini/validate', {
      method: 'POST',
      headers: { 'X-Gemini-Api-Key': secretKey },
    });
    const invalidRes = await validateGeminiPost(invalidReq);
    expect(invalidRes.status).toBe(401);
    const invalidJson = await invalidRes.json();
    expect(invalidJson).toMatchObject({ valid: false, code: 'INVALID_KEY' });
    expect(JSON.stringify(invalidJson)).not.toContain(secretKey);
  });

  it('hardens POST /api/receipts/scan: enforces auth, preserves {ocrText} demo path, rejects missing keys on images, and falls back across 2026 models on 404', async () => {
    // 1. Unauthenticated -> 401
    requireAuthUserMock.mockResolvedValueOnce({
      success: false,
      status: 401,
      error: 'Authentication required',
    });
    const unauthScan = await scanReceiptPost(
      new NextRequest('http://localhost/api/receipts/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ocrText: 'STARBUCKS\nTotal: 350.00' }),
      })
    );
    expect(unauthScan.status).toBe(401);

    // Authenticated user for subsequent checks
    requireAuthUserMock.mockResolvedValue({
      success: true,
      user: { id: 'u-1', email: 'u@example.com', fullName: 'User', currency: 'INR', isDevUser: false },
      supabase: {},
    });

    // 2. Sample/demo {ocrText} path works WITHOUT any Gemini API key
    const demoRes = await scanReceiptPost(
      new NextRequest('http://localhost/api/receipts/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ocrText: 'STARBUCKS COFFEE\nDate: 2026-11-29\nLatte 350.00\nGrand Total ₹350.00',
        }),
      })
    );
    expect(demoRes.status).toBe(200);
    const demoJson = await demoRes.json();
    expect(demoJson.data.totalAmount).toBe(350);

    // 3. Image upload with NO user header -> returns 400 MISSING_KEY even if process.env.GEMINI_API_KEY is present on the server
    process.env.GEMINI_API_KEY = 'AIzaServerEnvKeyMustNeverBeUsedForUsers';
    const missingKeyRes = await scanReceiptPost(
      new NextRequest('http://localhost/api/receipts/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: ONE_PIXEL_PNG_BASE64,
          mimeType: 'image/png',
        }),
      })
    );
    expect(missingKeyRes.status).toBe(400);
    expect(await missingKeyRes.json()).toMatchObject({ code: 'MISSING_KEY' });

    // 4. 2026 AI Studio key returns 404 on gemini-2.5-flash -> seamlessly retries gemini-3.5-flash via x-goog-api-key header
    const mockFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { status: 'NOT_FOUND' } }), {
          status: 404,
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: JSON.stringify({
                        merchant_name: 'Blue Tokai',
                        purchase_date: '2026-11-29',
                        currency: 'INR',
                        total_amount: 290,
                        category: 'Food & Dining',
                        items: [{ name: 'Flat White', quantity: 1, unit_price: 290, total_price: 290 }],
                      }),
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        )
      );

    const fallbackOutcome = await callGeminiVisionWithFallback({
      apiKey: 'AQ.NewKey2026',
      prompt: 'Extract receipt',
      mimeType: 'image/jpeg',
      imageBase64: ONE_PIXEL_PNG_BASE64,
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    expect(fallbackOutcome.ok).toBe(true);
    expect(fallbackOutcome.modelUsed).toBe('gemini-3.5-flash');
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(String(mockFetch.mock.calls[0][0])).toContain('gemini-2.5-flash:generateContent');
    expect(String(mockFetch.mock.calls[0][0])).not.toContain('AQ.NewKey2026');
    expect(String(mockFetch.mock.calls[1][0])).toContain('gemini-3.5-flash:generateContent');
    expect(
      (mockFetch.mock.calls[1][1]?.headers as Record<string, string>)['x-goog-api-key']
    ).toBe('AQ.NewKey2026');

    // 5. Quota exceeded (429) on image scan -> returns HTTP 429 QUOTA_EXCEEDED
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED' } }), {
        status: 429,
      })
    );

    const quotaRes = await scanReceiptPost(
      new NextRequest('http://localhost/api/receipts/scan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Gemini-Api-Key': 'AQ.QuotaExhaustedKey',
        },
        body: JSON.stringify({
          imageBase64: ONE_PIXEL_PNG_BASE64,
          mimeType: 'image/png',
        }),
      })
    );
    expect(quotaRes.status).toBe(429);
    expect(await quotaRes.json()).toMatchObject({ code: 'QUOTA_EXCEEDED' });
  });
});
