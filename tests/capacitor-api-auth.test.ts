import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
import {
  AUTH_SESSION_STORAGE_KEY,
  AUTH_SIGNED_OUT_FLAG_KEY,
  clearCachedSessionFromStorage,
  EMPTY_LEDGER,
  executeSignOut,
  getLedgerStorageKey,
  initializeAndSyncSession,
  type LedgerState,
  restoreCachedSessionFromStorage,
  saveAuthenticatedUserToStorage,
} from '../src/lib/session-hydration';
import {
  AuthTransitionOverlay,
  getAuthTransitionCopy,
} from '../src/components/auth/auth-transition-overlay';
import type { UserProfile } from '../src/types/pennywise';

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

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, String(value));
    },
  };
}

describe('Offline Session Persistence, Hydration & Race Protection', () => {
  const originalEnv = process.env.NEXT_PUBLIC_APP_URL;
  const mockFetch = vi.fn();

  const sampleCachedUser: UserProfile = {
    id: 'usr-cached-123',
    email: 'madhav@pennywise.app',
    fullName: 'Madhav Saini',
    currency: 'INR',
    createdAt: '2026-11-15T10:00:00.000Z',
  };

  const sampleCachedLedger: LedgerState = {
    ...EMPTY_LEDGER,
    accounts: [
      {
        id: 'acc-hdfc-1',
        userId: 'usr-cached-123',
        name: 'HDFC Checking',
        accountType: 'salary',
        openingBalance: 45000,
        currentBalance: 45000,
        icon: 'Landmark',
        createdAt: '2026-11-15T10:00:00.000Z',
        updatedAt: '2026-11-15T10:00:00.000Z',
      },
    ],
  };

  const sampleServerUser: UserProfile = {
    id: 'usr-cached-123',
    email: 'madhav@pennywise.app',
    fullName: 'Madhav Saini (Synced)',
    currency: 'INR',
    createdAt: '2026-11-15T10:00:00.000Z',
  };

  const sampleServerLedger: LedgerState = {
    ...EMPTY_LEDGER,
    accounts: [
      {
        id: 'acc-hdfc-1',
        userId: 'usr-cached-123',
        name: 'HDFC Checking',
        accountType: 'salary',
        openingBalance: 52000,
        currentBalance: 52000,
        icon: 'Landmark',
        createdAt: '2026-11-15T10:00:00.000Z',
        updatedAt: '2026-11-16T08:00:00.000Z',
      },
    ],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.NEXT_PUBLIC_APP_URL = 'https://pennywise-prod.vercel.app';
    vi.stubGlobal('fetch', mockFetch);
  });

  afterEach(() => {
    process.env.NEXT_PUBLIC_APP_URL = originalEnv;
    vi.unstubAllGlobals();
  });

  // 1. Online startup with a valid session
  it('1. restores cached state immediately and replaces it with authoritative server data on online startup', async () => {
    const storage = createMemoryStorage();
    saveAuthenticatedUserToStorage(sampleCachedUser, storage);
    storage.setItem(
      getLedgerStorageKey(sampleCachedUser.id),
      JSON.stringify(sampleCachedLedger)
    );

    const appliedEvents: Array<{ user: UserProfile; ledger: LedgerState; source: string }> = [];
    const onClearSession = vi.fn();
    const onFinishLoading = vi.fn();
    const onAuthStateChange = vi.fn(() => ({
      data: { subscription: { unsubscribe: vi.fn() } },
    }));

    const { promise } = initializeAndSyncSession({
      getEpoch: () => 0,
      isMounted: () => true,
      storage,
      fetchLedger: async () =>
        new Response(
          JSON.stringify({
            success: true,
            data: { user: sampleServerUser, ledger: sampleServerLedger },
          }),
          { status: 200 }
        ),
      getSupabaseClient: () => ({
        auth: {
          onAuthStateChange,
          signOut: vi.fn().mockResolvedValue({}),
        },
      }),
      onApplySession: (user, ledger, source) => {
        appliedEvents.push({ user, ledger, source });
      },
      onClearSession,
      onFinishLoading,
    });

    const outcome = await promise;
    expect(outcome).toBe('authenticated_online');
    expect(appliedEvents).toHaveLength(2);
    expect(appliedEvents[0].source).toBe('cache');
    expect(appliedEvents[0].ledger.accounts[0].currentBalance).toBe(45000);
    expect(appliedEvents[1].source).toBe('server');
    expect(appliedEvents[1].user.fullName).toBe('Madhav Saini (Synced)');
    expect(appliedEvents[1].ledger.accounts[0].currentBalance).toBe(52000);
    expect(onClearSession).not.toHaveBeenCalled();
    expect(onFinishLoading).toHaveBeenCalledTimes(1);
  });

  // 2. Offline startup with cached user and ledger & 3. Network failure during initial ledger request
  it('2 & 3. preserves cached user and ledger when offline / network fetch throws TypeError', async () => {
    const storage = createMemoryStorage();
    saveAuthenticatedUserToStorage(sampleCachedUser, storage);
    storage.setItem(
      getLedgerStorageKey(sampleCachedUser.id),
      JSON.stringify(sampleCachedLedger)
    );

    let activeUser = null as UserProfile | null;
    let activeLedger: LedgerState = EMPTY_LEDGER;
    const onClearSession = vi.fn(() => {
      activeUser = null;
      activeLedger = EMPTY_LEDGER;
    });
    const onFinishLoading = vi.fn();

    const { promise } = initializeAndSyncSession({
      getEpoch: () => 0,
      isMounted: () => true,
      storage,
      fetchLedger: async () => {
        throw new TypeError('Failed to fetch');
      },
      getSupabaseClient: () => ({
        auth: {
          onAuthStateChange: vi.fn(() => ({
            data: { subscription: { unsubscribe: vi.fn() } },
          })),
          signOut: vi.fn().mockResolvedValue({}),
        },
      }),
      onApplySession: (user, ledger) => {
        activeUser = user;
        activeLedger = ledger;
      },
      onClearSession,
      onFinishLoading,
    });

    const outcome = await promise;
    expect(outcome).toBe('offline_cached');
    expect(activeUser).not.toBeNull();
    expect(activeUser!.id).toBe('usr-cached-123');
    expect(activeLedger.accounts).toHaveLength(1);
    expect(activeLedger.accounts[0].currentBalance).toBe(45000);
    expect(onClearSession).not.toHaveBeenCalled();
    expect(onFinishLoading).toHaveBeenCalledTimes(1);
    // Cached user must still be intact in storage
    expect(restoreCachedSessionFromStorage(storage)?.user.id).toBe('usr-cached-123');
  });

  // 4. HTTP 500 during initial synchronization
  it('4. preserves cached user and ledger when backend returns HTTP 500 during initial sync', async () => {
    const storage = createMemoryStorage();
    saveAuthenticatedUserToStorage(sampleCachedUser, storage);
    storage.setItem(
      getLedgerStorageKey(sampleCachedUser.id),
      JSON.stringify(sampleCachedLedger)
    );

    let activeUser = null as UserProfile | null;
    const onClearSession = vi.fn();

    const { promise } = initializeAndSyncSession({
      getEpoch: () => 0,
      isMounted: () => true,
      storage,
      fetchLedger: async () =>
        new Response(JSON.stringify({ success: false, error: 'Internal Server Error' }), {
          status: 500,
        }),
      getSupabaseClient: () => null,
      onApplySession: (user) => {
        activeUser = user;
      },
      onClearSession,
      onFinishLoading: vi.fn(),
    });

    const outcome = await promise;
    expect(outcome).toBe('offline_cached');
    expect(activeUser?.id).toBe('usr-cached-123');
    expect(onClearSession).not.toHaveBeenCalled();
    expect(storage.getItem(AUTH_SESSION_STORAGE_KEY)).not.toBeNull();
  });

  // 5. HTTP 401 with invalid/revoked authentication
  it('5. clears cached user and signs out when server explicitly returns HTTP 401', async () => {
    const storage = createMemoryStorage();
    saveAuthenticatedUserToStorage(sampleCachedUser, storage);
    storage.setItem(
      getLedgerStorageKey(sampleCachedUser.id),
      JSON.stringify(sampleCachedLedger)
    );

    let activeUser = null as UserProfile | null;
    const mockSignOut = vi.fn().mockResolvedValue({});
    const onClearSession = vi.fn(() => {
      activeUser = null;
    });

    const { promise } = initializeAndSyncSession({
      getEpoch: () => 0,
      isMounted: () => true,
      storage,
      fetchLedger: async () =>
        new Response(JSON.stringify({ success: false, error: 'Unauthorized' }), {
          status: 401,
        }),
      getSupabaseClient: () => ({
        auth: {
          onAuthStateChange: vi.fn(() => ({
            data: { subscription: { unsubscribe: vi.fn() } },
          })),
          signOut: mockSignOut,
        },
      }),
      onApplySession: (user) => {
        activeUser = user;
      },
      onClearSession,
      onFinishLoading: vi.fn(),
    });

    const outcome = await promise;
    expect(outcome).toBe('unauthorized_cleared');
    expect(activeUser).toBeNull();
    expect(onClearSession).toHaveBeenCalledWith('unauthorized');
    expect(mockSignOut).toHaveBeenCalledTimes(1);
    expect(storage.getItem(AUTH_SESSION_STORAGE_KEY)).toBeNull();
  });

  // 6. Expired access token while offline
  it('6. preserves cached session when access token is expired while offline and token refresh fails due to network', async () => {
    mockIsNativePlatform.mockReturnValue(true);
    const storage = createMemoryStorage();
    saveAuthenticatedUserToStorage(sampleCachedUser, storage);
    storage.setItem(
      getLedgerStorageKey(sampleCachedUser.id),
      JSON.stringify(sampleCachedLedger)
    );

    // Access token expired 10 minutes ago; refresh fails with a network fetch error while offline
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'expired-access-token',
          refresh_token: 'valid-refresh-token',
          expires_at: Math.floor(Date.now() / 1000) - 600,
        },
      },
      error: null,
    });
    mockRefreshSession.mockResolvedValue({
      data: { session: null },
      error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 },
    });

    let activeUser = null as UserProfile | null;
    const onClearSession = vi.fn();

    const { promise } = initializeAndSyncSession({
      getEpoch: () => 0,
      isMounted: () => true,
      storage,
      fetchLedger: () => apiFetch('/api/ledger'),
      getSupabaseClient: () => null,
      onApplySession: (user) => {
        activeUser = user;
      },
      onClearSession,
      onFinishLoading: vi.fn(),
    });

    const outcome = await promise;
    expect(outcome).toBe('offline_cached');
    expect(activeUser?.id).toBe('usr-cached-123');
    expect(onClearSession).not.toHaveBeenCalled();
    // Crucial: apiFetch did NOT send an unauthenticated request to /api/ledger when offline refresh failed
    expect(mockFetch).not.toHaveBeenCalled();
    expect(restoreCachedSessionFromStorage(storage)?.user.id).toBe('usr-cached-123');
  });

  // 7. Explicit sign-out followed by offline restart
  it('7. never restores cached account on offline restart after explicit sign-out', async () => {
    const storage = createMemoryStorage();
    // Seed cached user & ledger, then perform explicit sign-out
    saveAuthenticatedUserToStorage(sampleCachedUser, storage);
    storage.setItem(
      getLedgerStorageKey(sampleCachedUser.id),
      JSON.stringify(sampleCachedLedger)
    );

    clearCachedSessionFromStorage(storage, true);
    expect(storage.getItem(AUTH_SIGNED_OUT_FLAG_KEY)).toBe('true');
    expect(restoreCachedSessionFromStorage(storage)).toBeNull();

    const onApplySession = vi.fn();

    const { promise } = initializeAndSyncSession({
      getEpoch: () => 1,
      isMounted: () => true,
      storage,
      fetchLedger: async () => {
        throw new TypeError('Failed to fetch');
      },
      getSupabaseClient: () => null,
      onApplySession,
      onClearSession: vi.fn(),
      onFinishLoading: vi.fn(),
    });

    const outcome = await promise;
    expect(outcome).toBe('unauthenticated');
    expect(onApplySession).not.toHaveBeenCalled();
  });

  // 8. Auth listener registration when the backend is unavailable
  it('8. registers onAuthStateChange listener even when initial /api/ledger request fails offline, and handles listener network errors safely', async () => {
    const storage = createMemoryStorage();
    saveAuthenticatedUserToStorage(sampleCachedUser, storage);

    let capturedCallback: ((event: string, session: any) => Promise<void>) | null = null;
    const mockUnsubscribe = vi.fn();
    const onAuthStateChange = vi.fn((cb) => {
      capturedCallback = cb;
      return { data: { subscription: { unsubscribe: mockUnsubscribe } } };
    });

    let fetchCount = 0;
    const onClearSession = vi.fn();

    const { cleanup, promise } = initializeAndSyncSession({
      getEpoch: () => 0,
      isMounted: () => true,
      storage,
      fetchLedger: async () => {
        fetchCount += 1;
        throw new TypeError('Failed to fetch');
      },
      getSupabaseClient: () => ({
        auth: {
          onAuthStateChange,
          signOut: vi.fn().mockResolvedValue({}),
        },
      }),
      onApplySession: vi.fn(),
      onClearSession,
      onFinishLoading: vi.fn(),
    });

    await promise;
    expect(onAuthStateChange).toHaveBeenCalledTimes(1);
    expect(capturedCallback).not.toBeNull();

    // Triggering SIGNED_IN inside listener when still offline must not throw or clear the cached session
    await expect(
      capturedCallback!('SIGNED_IN', { user: { id: 'usr-cached-123' } })
    ).resolves.toBeUndefined();
    expect(fetchCount).toBe(2);
    expect(onClearSession).not.toHaveBeenCalled();

    cleanup();
    expect(mockUnsubscribe).toHaveBeenCalledTimes(1);
  });

  // 9. Race between session initialization and sign-out
  it('9. prevents a slow in-flight initial /api/ledger response from overwriting a newer explicit sign-out', async () => {
    const storage = createMemoryStorage();
    saveAuthenticatedUserToStorage(sampleCachedUser, storage);

    let currentEpoch = 0;
    let activeUser = null as UserProfile | null;

    let resolveNetwork!: (res: Response) => void;
    const delayedResponse = new Promise<Response>((resolve) => {
      resolveNetwork = resolve;
    });

    const { promise } = initializeAndSyncSession({
      getEpoch: () => currentEpoch,
      isMounted: () => true,
      storage,
      fetchLedger: () => delayedResponse,
      getSupabaseClient: () => null,
      onApplySession: (user) => {
        activeUser = user;
      },
      onClearSession: () => {
        activeUser = null;
      },
      onFinishLoading: vi.fn(),
    });

    // Cached user is initially applied before network finishes
    expect(activeUser?.id).toBe('usr-cached-123');

    // User explicitly signs out while /api/ledger is still in flight
    currentEpoch += 1;
    clearCachedSessionFromStorage(storage, true);
    activeUser = null;

    // Now the slow /api/ledger 200 OK response arrives late
    resolveNetwork(
      new Response(
        JSON.stringify({
          success: true,
          data: { user: sampleServerUser, ledger: sampleServerLedger },
        }),
        { status: 200 }
      )
    );

    const outcome = await promise;
    expect(outcome).toBe('aborted_by_epoch');
    expect(activeUser).toBeNull();
    expect(storage.getItem(AUTH_SESSION_STORAGE_KEY)).toBeNull();
    expect(storage.getItem(AUTH_SIGNED_OUT_FLAG_KEY)).toBe('true');
  });

  // 10. Existing web cookie authentication
  it('10. preserves existing web cookie authentication when localStorage is empty on normal Web', async () => {
    mockIsNativePlatform.mockReturnValue(false);
    const storage = createMemoryStorage();

    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          success: true,
          data: { user: sampleServerUser, ledger: sampleServerLedger },
        }),
        { status: 200 }
      )
    );

    let activeUser = null as UserProfile | null;
    let activeLedger: LedgerState = EMPTY_LEDGER;

    const { promise } = initializeAndSyncSession({
      getEpoch: () => 0,
      isMounted: () => true,
      storage,
      fetchLedger: () => apiFetch('/api/ledger'),
      getSupabaseClient: () => null,
      onApplySession: (user, ledger) => {
        activeUser = user;
        activeLedger = ledger;
      },
      onClearSession: vi.fn(),
      onFinishLoading: vi.fn(),
    });

    const outcome = await promise;
    expect(outcome).toBe('authenticated_online');
    expect(mockFetch).toHaveBeenCalledWith('/api/ledger', undefined);
    expect(mockGetSession).not.toHaveBeenCalled();
    expect(activeUser?.id).toBe('usr-cached-123');
    expect(activeLedger.accounts[0].currentBalance).toBe(52000);
    expect(restoreCachedSessionFromStorage(storage)?.user.fullName).toBe(
      'Madhav Saini (Synced)'
    );
  });
});

describe('Sign-Out Optimization, 401 Listener Consistency & Auth Transition Overlays', () => {
  const sampleUser: UserProfile = {
    id: 'usr-signout-test',
    email: 'user@pennywise.app',
    fullName: 'Pennywise Tester',
    currency: 'INR',
    createdAt: '2026-11-16T00:00:00.000Z',
  };

  // 1. Local sign-out works without internet & skips /api/auth/logout on Capacitor Native
  it('1. executes local sign-out immediately without internet on Capacitor Native using scope local and skips cookie-only /api/auth/logout', async () => {
    const storage = createMemoryStorage();
    saveAuthenticatedUserToStorage(sampleUser, storage);

    let epoch = 0;
    let signingOut = false;
    const transitionLog: boolean[] = [];
    const mockSupabaseSignOut = vi.fn().mockResolvedValue({ error: null });
    const mockRemoteWebLogout = vi.fn().mockResolvedValue(undefined);
    const onClearLocalState = vi.fn();
    const onNavigateToLogin = vi.fn();

    const outcome = await executeSignOut({
      isSigningOut: () => signingOut,
      setSigningOut: (active) => {
        signingOut = active;
        transitionLog.push(active);
      },
      advanceEpoch: () => ++epoch,
      getEpoch: () => epoch,
      isNative: true,
      isOffline: () => true,
      storage,
      getSupabaseClient: () => ({
        auth: {
          onAuthStateChange: vi.fn(() => ({
            data: { subscription: { unsubscribe: vi.fn() } },
          })),
          signOut: mockSupabaseSignOut,
        },
      }),
      performRemoteWebLogout: mockRemoteWebLogout,
      onClearLocalState,
      onNavigateToLogin,
    });

    expect(outcome).toBe('signed_out');
    expect(mockSupabaseSignOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(mockRemoteWebLogout).not.toHaveBeenCalled();
    expect(onClearLocalState).toHaveBeenCalledTimes(1);
    expect(onNavigateToLogin).toHaveBeenCalledTimes(1);
    expect(storage.getItem(AUTH_SESSION_STORAGE_KEY)).toBeNull();
    expect(storage.getItem(AUTH_SIGNED_OUT_FLAG_KEY)).toBe('true');
    // Sign-out loader turns on before clearing and off in finally (tests #9 as well)
    expect(transitionLog).toEqual([true, false]);
    expect(signingOut).toBe(false);
  });

  // 2. Login can start immediately after sign-out & 4. Duplicate sign-out calls are handled safely
  it('2 & 4. ignores duplicate sign-out calls while allowing immediate subsequent login', async () => {
    const storage = createMemoryStorage();
    saveAuthenticatedUserToStorage(sampleUser, storage);

    let epoch = 0;
    let signingOut = false;
    let resolveSlowWebLogout!: () => void;
    const slowLogoutPromise = new Promise<void>((resolve) => {
      resolveSlowWebLogout = resolve;
    });
    const onNavigateToLogin = vi.fn();

    const firstSignOut = executeSignOut({
      isSigningOut: () => signingOut,
      setSigningOut: (active) => {
        signingOut = active;
      },
      advanceEpoch: () => ++epoch,
      getEpoch: () => epoch,
      isNative: false,
      isOffline: () => false,
      remoteTimeoutMs: 5000,
      storage,
      getSupabaseClient: () => null,
      performRemoteWebLogout: () => slowLogoutPromise,
      onClearLocalState: vi.fn(),
      onNavigateToLogin,
    });

    // Duplicate sign-out tap while first is in progress
    const duplicateResult = await executeSignOut({
      isSigningOut: () => signingOut,
      setSigningOut: (active) => {
        signingOut = active;
      },
      advanceEpoch: () => ++epoch,
      getEpoch: () => epoch,
      isNative: false,
      storage,
      getSupabaseClient: () => null,
      onClearLocalState: vi.fn(),
      onNavigateToLogin,
    });
    expect(duplicateResult).toBe('already_in_progress');
    expect(onNavigateToLogin).not.toHaveBeenCalled();

    // Finish first sign-out
    resolveSlowWebLogout();
    expect(await firstSignOut).toBe('signed_out');
    expect(signingOut).toBe(false);
    expect(onNavigateToLogin).toHaveBeenCalledTimes(1);

    // Immediate subsequent login works cleanly and clears AUTH_SIGNED_OUT_FLAG_KEY
    epoch += 1;
    saveAuthenticatedUserToStorage(sampleUser, storage);
    expect(storage.getItem(AUTH_SIGNED_OUT_FLAG_KEY)).toBeNull();
    expect(restoreCachedSessionFromStorage(storage)?.user.id).toBe(sampleUser.id);
  });

  // 3. Older sign-out operation cannot redirect after a newer login succeeds
  it('3. prevents an older pending sign-out from redirecting after a newer login has started', async () => {
    const storage = createMemoryStorage();
    saveAuthenticatedUserToStorage(sampleUser, storage);

    let epoch = 0;
    let signingOut = false;
    let resolveDelayedRemoteLogout!: () => void;
    const delayedRemoteLogout = new Promise<void>((resolve) => {
      resolveDelayedRemoteLogout = resolve;
    });
    const onNavigateToLogin = vi.fn();

    const pendingSignOut = executeSignOut({
      isSigningOut: () => signingOut,
      setSigningOut: (active) => {
        signingOut = active;
      },
      advanceEpoch: () => ++epoch,
      getEpoch: () => epoch,
      isNative: false,
      isOffline: () => false,
      remoteTimeoutMs: 5000,
      storage,
      getSupabaseClient: () => null,
      performRemoteWebLogout: () => delayedRemoteLogout,
      onClearLocalState: vi.fn(),
      onNavigateToLogin,
    });

    // User immediately logs back in (newer auth epoch supersedes pending sign-out)
    epoch += 1;
    signingOut = false;
    saveAuthenticatedUserToStorage(sampleUser, storage);

    // Delayed remote logout from the previous sign-out resolves later
    resolveDelayedRemoteLogout();
    const outcome = await pendingSignOut;

    expect(outcome).toBe('aborted_by_epoch');
    expect(onNavigateToLogin).not.toHaveBeenCalled();
    expect(storage.getItem(AUTH_SESSION_STORAGE_KEY)).not.toBeNull();
  });

  // 5. Remote logout failure or hang does not block local sign-out
  it('5. completes sign-out cleanly within timeout even when remote web logout hangs or rejects', async () => {
    const storage = createMemoryStorage();
    saveAuthenticatedUserToStorage(sampleUser, storage);

    let epoch = 0;
    let signingOut = false;
    let aborted = false;
    const onNavigateToLogin = vi.fn();

    const outcome = await executeSignOut({
      isSigningOut: () => signingOut,
      setSigningOut: (active) => {
        signingOut = active;
      },
      advanceEpoch: () => ++epoch,
      getEpoch: () => epoch,
      isNative: false,
      isOffline: () => false,
      remoteTimeoutMs: 30,
      storage,
      getSupabaseClient: () => null,
      performRemoteWebLogout: (signal) =>
        new Promise((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            aborted = true;
            reject(new Error('Aborted'));
          });
        }),
      onClearLocalState: vi.fn(),
      onNavigateToLogin,
    });

    expect(outcome).toBe('signed_out');
    expect(aborted).toBe(true);
    expect(signingOut).toBe(false);
    expect(onNavigateToLogin).toHaveBeenCalledTimes(1);
    expect(storage.getItem(AUTH_SIGNED_OUT_FLAG_KEY)).toBe('true');
  });

  // 6 & 7. Auth-listener HTTP 401 clears Supabase local session without creating a SIGNED_OUT loop
  it('6 & 7. clears Supabase local session on later auth-listener HTTP 401 without creating an infinite SIGNED_OUT loop', async () => {
    const storage = createMemoryStorage();
    saveAuthenticatedUserToStorage(sampleUser, storage);

    let capturedCallback: ((event: string, session: any) => Promise<void>) | null =
      null;
    let fetchCount = 0;
    const onClearSession = vi.fn();

    const mockSupabaseSignOut = vi.fn(async () => {
      // Simulate Supabase emitting SIGNED_OUT synchronously inside signOut({ scope: 'local' })
      if (capturedCallback) {
        await capturedCallback('SIGNED_OUT', null);
      }
      return { error: null };
    });

    const { cleanup, promise } = initializeAndSyncSession({
      getEpoch: () => 0,
      isMounted: () => true,
      storage,
      fetchLedger: async () => {
        fetchCount += 1;
        if (fetchCount === 1) {
          return new Response(
            JSON.stringify({
              success: true,
              data: { user: sampleUser, ledger: EMPTY_LEDGER },
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ success: false, error: 'Unauthorized' }), {
          status: 401,
        });
      },
      getSupabaseClient: () => ({
        auth: {
          onAuthStateChange: vi.fn((cb) => {
            capturedCallback = cb;
            return { data: { subscription: { unsubscribe: vi.fn() } } };
          }),
          signOut: mockSupabaseSignOut,
        },
      }),
      onApplySession: vi.fn(),
      onClearSession,
      onFinishLoading: vi.fn(),
    });

    // Startup succeeds online
    expect(await promise).toBe('authenticated_online');
    expect(fetchCount).toBe(1);

    // Later TOKEN_REFRESHED hits HTTP 401 from server
    await capturedCallback!('TOKEN_REFRESHED', { user: { id: sampleUser.id } });
    // Flush queued signOut promise microtasks
    await Promise.resolve();

    expect(fetchCount).toBe(2);
    // Called exactly ONCE with local scope, and SIGNED_OUT handler did not loop back!
    expect(mockSupabaseSignOut).toHaveBeenCalledTimes(1);
    expect(mockSupabaseSignOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(storage.getItem(AUTH_SESSION_STORAGE_KEY)).toBeNull();
    expect(onClearSession).toHaveBeenCalledWith('unauthorized');
    expect(onClearSession).toHaveBeenCalledWith('signed_out');
    expect(onClearSession).toHaveBeenCalledTimes(2);

    cleanup();
  });

  // 8 & 9. Login and Sign-out transition overlay copy & rendered state
  it('8 & 9. renders cohesive Pennywise login and sign-out full-screen loading overlays', () => {
    const loginCopy = getAuthTransitionCopy('signing_in');
    expect(loginCopy.title).toBe('Signing you in…');
    expect(loginCopy.subtitle).toBe('Preparing your financial dashboard');

    const logoutCopy = getAuthTransitionCopy('signing_out');
    expect(logoutCopy.title).toBe('Signing you out…');
    expect(logoutCopy.subtitle).toBe('Securing your session');

    const loginMarkup = renderToStaticMarkup(
      React.createElement(AuthTransitionOverlay, { mode: 'signing_in' })
    );
    expect(loginMarkup).toContain('Signing you in…');
    expect(loginMarkup).toContain('Preparing your financial dashboard');
    expect(loginMarkup).toContain('auth-transition-signing_in');

    const logoutMarkup = renderToStaticMarkup(
      React.createElement(AuthTransitionOverlay, { mode: 'signing_out' })
    );
    expect(logoutMarkup).toContain('Signing you out…');
    expect(logoutMarkup).toContain('Securing your session');
    expect(logoutMarkup).toContain('auth-transition-signing_out');
  });
});
