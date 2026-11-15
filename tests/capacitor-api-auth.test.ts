import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockIsNativePlatform = vi.fn(() => false);
const mockGetSession = vi.fn();
const mockRefreshSession = vi.fn();

vi.mock('@capacitor/core', () => ({
  Capacitor: {
    isNativePlatform: () => mockIsNativePlatform(),
  },
}));

vi.mock('@/lib/supabase/client', () => ({
  isSupabaseConfigured: () => true,
  createClient: () => ({
    auth: {
      getSession: () => mockGetSession(),
      refreshSession: () => mockRefreshSession(),
    },
  }),
}));

import {
  apiFetch,
  getAppOrigin,
  resolveApiUrl,
} from '../src/lib/api-client';
import {
  ALLOWED_ANDROID_ORIGINS,
  applyAndroidCorsHeaders,
} from '../src/lib/supabase/middleware';
import {
  clearModalStackForTests,
  closeTopModal,
  getOpenModalCount,
  handleAndroidBackPress,
  isTopModal,
  registerModalCloseHandler,
} from '../src/lib/capacitor-runtime';

describe('Capacitor API Communication Layer & CORS Security', () => {
  const originalEnv = process.env.NEXT_PUBLIC_APP_URL;
  const mockFetch = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_APP_URL = 'https://pennywise-prod.vercel.app/';
    vi.stubGlobal('fetch', mockFetch);
  });

  afterEach(() => {
    process.env.NEXT_PUBLIC_APP_URL = originalEnv;
    vi.unstubAllGlobals();
  });

  it('preserves relative /api/... requests and cookie behavior on normal Web', async () => {
    mockIsNativePlatform.mockReturnValue(false);
    mockFetch.mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));

    expect(resolveApiUrl('/api/ledger')).toBe('/api/ledger');

    await apiFetch('/api/ledger', { method: 'GET' });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith('/api/ledger', { method: 'GET' });
    expect(mockGetSession).not.toHaveBeenCalled();
  });

  it('prefixes NEXT_PUBLIC_APP_URL and attaches Bearer token on Capacitor Android', async () => {
    mockIsNativePlatform.mockReturnValue(true);
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'valid-supabase-jwt-token',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        },
      },
    });
    mockFetch.mockResolvedValue(new Response(JSON.stringify({ success: true }), { status: 200 }));

    expect(resolveApiUrl('/api/accounts')).toBe(
      'https://pennywise-prod.vercel.app/api/accounts'
    );
    expect(getAppOrigin()).toBe('https://pennywise-prod.vercel.app');

    await apiFetch('/api/accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Main Checking' }),
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = mockFetch.mock.calls[0];
    expect(calledUrl).toBe('https://pennywise-prod.vercel.app/api/accounts');

    const headers = calledInit.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer valid-supabase-jwt-token');
    expect(headers.get('Content-Type')).toBe('application/json');
  });

  it('preserves binary FormData receipt uploads without overriding multipart Content-Type boundary', async () => {
    mockIsNativePlatform.mockReturnValue(true);
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'receipt-scan-jwt-token',
          expires_at: Math.floor(Date.now() / 1000) + 3600,
        },
      },
    });
    mockFetch.mockResolvedValue(new Response(JSON.stringify({ data: {} }), { status: 200 }));

    const formData = new FormData();
    const receiptBlob = new Blob(['fake-jpeg-bytes'], { type: 'image/jpeg' });
    formData.append('receipt', receiptBlob, 'receipt.jpg');

    await apiFetch('/api/receipts/scan', {
      method: 'POST',
      body: formData,
    });

    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = mockFetch.mock.calls[0];
    expect(calledUrl).toBe('https://pennywise-prod.vercel.app/api/receipts/scan');
    expect(calledInit.body).toBe(formData);

    const headers = calledInit.headers as Headers;
    expect(headers.get('Authorization')).toBe('Bearer receipt-scan-jwt-token');
    expect(headers.get('Content-Type')).toBeNull();
  });

  it('refreshes expired session and retries once on 401 response in Capacitor Android', async () => {
    mockIsNativePlatform.mockReturnValue(true);
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'expired-jwt-token',
          expires_at: Math.floor(Date.now() / 1000) + 300,
        },
      },
    });
    mockRefreshSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'freshly-rotated-jwt-token',
        },
      },
      error: null,
    });

    mockFetch
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ success: true }), { status: 200 }));

    const res = await apiFetch('/api/ledger');
    expect(res.status).toBe(200);
    expect(mockFetch).toHaveBeenCalledTimes(2);

    const secondHeaders = mockFetch.mock.calls[1][1].headers as Headers;
    expect(secondHeaders.get('Authorization')).toBe('Bearer freshly-rotated-jwt-token');
  });

  it('restricts CORS strictly to exact Android origins and never allows wildcards', () => {
    expect(ALLOWED_ANDROID_ORIGINS.has('https://localhost')).toBe(true);
    expect(ALLOWED_ANDROID_ORIGINS.has('capacitor://localhost')).toBe(true);
    expect(ALLOWED_ANDROID_ORIGINS.has('*')).toBe(false);

    const allowedHeaders = new Headers();
    expect(applyAndroidCorsHeaders(allowedHeaders, 'https://localhost')).toBe(true);
    expect(allowedHeaders.get('Access-Control-Allow-Origin')).toBe('https://localhost');
    expect(allowedHeaders.get('Vary')).toBe('Origin');

    const disallowedHeaders = new Headers();
    expect(applyAndroidCorsHeaders(disallowedHeaders, 'https://malicious.example.com')).toBe(false);
    expect(disallowedHeaders.get('Access-Control-Allow-Origin')).toBeNull();
  });

  it('enforces Android hardware back-button priority: top-most modal -> Add sheet -> Home tab -> minimizeApp', () => {
    clearModalStackForTests();

    const closeAddFlow = vi.fn();
    const setActiveTab = vi.fn();
    const onNavigateBack = vi.fn();
    const minimizeApp = vi.fn();

    let parentSheetClosed = false;
    let childLightboxClosed = false;

    const unregisterParent = registerModalCloseHandler('parent-sheet', () => {
      parentSheetClosed = true;
      unregisterParent();
    });
    const unregisterChild = registerModalCloseHandler('child-lightbox', () => {
      childLightboxClosed = true;
      unregisterChild();
    });

    expect(getOpenModalCount()).toBe(2);
    expect(isTopModal('child-lightbox')).toBe(true);
    expect(isTopModal('parent-sheet')).toBe(false);

    // 1. First back press closes ONLY the top-most child lightbox modal
    const res1 = handleAndroidBackPress(
      { isAddExpenseSheetOpen: true, activeTab: 'transactions' },
      { closeAddFlow, setActiveTab, onNavigateBack, minimizeApp }
    );
    expect(res1).toBe('closed_modal');
    expect(childLightboxClosed).toBe(true);
    expect(parentSheetClosed).toBe(false);
    expect(closeAddFlow).not.toHaveBeenCalled();
    expect(setActiveTab).not.toHaveBeenCalled();

    // 2. Second back press closes the remaining parent modal in the stack
    const res2 = handleAndroidBackPress(
      { isAddExpenseSheetOpen: true, activeTab: 'transactions' },
      { closeAddFlow, setActiveTab, onNavigateBack, minimizeApp }
    );
    expect(res2).toBe('closed_modal');
    expect(parentSheetClosed).toBe(true);
    expect(getOpenModalCount()).toBe(0);

    // 3. When no generic modal is in stack but isAddExpenseSheetOpen is true, closes Add sheet
    const res3 = handleAndroidBackPress(
      { isAddExpenseSheetOpen: true, activeTab: 'transactions' },
      { closeAddFlow, setActiveTab, onNavigateBack, minimizeApp }
    );
    expect(res3).toBe('closed_add_sheet');
    expect(closeAddFlow).toHaveBeenCalledTimes(1);
    expect(setActiveTab).not.toHaveBeenCalled();

    // 4. When on a non-Home tab (e.g. 'transactions', 'goals', 'accounts') with no modal open, returns to 'home'
    const res4 = handleAndroidBackPress(
      { isAddExpenseSheetOpen: false, activeTab: 'goals' },
      { closeAddFlow, setActiveTab, onNavigateBack, minimizeApp }
    );
    expect(res4).toBe('returned_home');
    expect(setActiveTab).toHaveBeenCalledWith('home');
    expect(minimizeApp).not.toHaveBeenCalled();

    // 5. When on a secondary auth screen (/signup) with canGoBack, navigates back
    const res5 = handleAndroidBackPress(
      {
        isAddExpenseSheetOpen: false,
        activeTab: 'home',
        pathname: '/signup',
        canGoBack: true,
      },
      { closeAddFlow, setActiveTab, onNavigateBack, minimizeApp }
    );
    expect(res5).toBe('navigated_back');
    expect(onNavigateBack).toHaveBeenCalledTimes(1);

    // 6. When already on the Home tab with no modal open, minimizes the Android app
    const res6 = handleAndroidBackPress(
      { isAddExpenseSheetOpen: false, activeTab: 'home', pathname: '/dashboard' },
      { closeAddFlow, setActiveTab, onNavigateBack, minimizeApp }
    );
    expect(res6).toBe('minimized_app');
    expect(minimizeApp).toHaveBeenCalledTimes(1);
    expect(closeTopModal()).toBe(false);
  });
});
