import { flushPrivateCache, privateCache } from '@/lib/private-cache';
import {
  Account,
  AccountTransfer,
  GoalContribution,
  ReceiptRecord,
  RecurringContribution,
  RecurringExpenseSchedule,
  RecurringPaymentOccurrence,
  SavingsGoal,
  Transaction,
  UserProfile,
} from '@/types/pennywise';
import {
  clearAllInMemoryByokKeys,
  revokeWebByokSessionOnSignOut,
} from '@/lib/ai-byok';

export const AUTH_SESSION_STORAGE_KEY = 'pennywise_active_user_v1';
export const AUTH_SIGNED_OUT_FLAG_KEY = 'pennywise_signed_out_v1';

export interface LedgerState {
  accounts: Account[];
  transactions: Transaction[];
  transfers: AccountTransfer[];
  receipts: ReceiptRecord[];
  goals: SavingsGoal[];
  contributions: GoalContribution[];
  recurringRules: RecurringContribution[];
  recurringSchedules: RecurringExpenseSchedule[];
  recurringOccurrences: RecurringPaymentOccurrence[];
}

export const EMPTY_LEDGER: LedgerState = {
  accounts: [],
  transactions: [],
  transfers: [],
  receipts: [],
  goals: [],
  contributions: [],
  recurringRules: [],
  recurringSchedules: [],
  recurringOccurrences: [],
};

export function getLedgerStorageKey(userId: string): string {
  return `pennywise_ledger_v1_${userId}`;
}

export function normalizeLedgerState(
  raw: Partial<LedgerState> | null | undefined
): LedgerState {
  if (!raw || typeof raw !== 'object') {
    return EMPTY_LEDGER;
  }
  return {
    accounts: Array.isArray(raw.accounts) ? raw.accounts : [],
    transactions: Array.isArray(raw.transactions) ? raw.transactions : [],
    transfers: Array.isArray(raw.transfers) ? raw.transfers : [],
    receipts: Array.isArray(raw.receipts) ? raw.receipts : [],
    goals: Array.isArray(raw.goals) ? raw.goals : [],
    contributions: Array.isArray(raw.contributions) ? raw.contributions : [],
    recurringRules: Array.isArray(raw.recurringRules) ? raw.recurringRules : [],
    recurringSchedules: Array.isArray(raw.recurringSchedules)
      ? raw.recurringSchedules
      : [],
    recurringOccurrences: Array.isArray(raw.recurringOccurrences)
      ? raw.recurringOccurrences
      : [],
  };
}

function resolveDefaultStorage(storage?: Storage | null): Storage | null {
  if (storage !== undefined) {
    return storage;
  }
  if (typeof window !== 'undefined') {
    return privateCache;
  }
  return null;
}

/**
 * Restores the cached authenticated user profile and ledger from private cache.
 *
 * Security & Sign-Out Guarantees:
 * - Strictly respects `AUTH_SIGNED_OUT_FLAG_KEY`: never restores a cached account
 *   after an explicit sign-out.
 * - Validates user profile structure before returning.
 */
export function restoreCachedSessionFromStorage(
  storage?: Storage | null
): { user: UserProfile; ledger: LedgerState } | null {
  const targetStorage = resolveDefaultStorage(storage);
  if (!targetStorage) {
    return null;
  }

  try {
    if (targetStorage.getItem(AUTH_SIGNED_OUT_FLAG_KEY) === 'true') {
      return null;
    }

    const savedUserRaw = targetStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!savedUserRaw) {
      return null;
    }

    const parsedUser = JSON.parse(savedUserRaw) as Partial<UserProfile> | null;
    if (
      !parsedUser ||
      typeof parsedUser.id !== 'string' ||
      parsedUser.id.trim().length === 0
    ) {
      return null;
    }

    const user: UserProfile = {
      id: parsedUser.id,
      email: typeof parsedUser.email === 'string' ? parsedUser.email : '',
      fullName:
        typeof parsedUser.fullName === 'string' && parsedUser.fullName.trim().length > 0
          ? parsedUser.fullName
          : 'Pennywise Member',
      currency:
        typeof parsedUser.currency === 'string' && parsedUser.currency.trim().length > 0
          ? parsedUser.currency
          : 'INR',
      createdAt:
        typeof parsedUser.createdAt === 'string'
          ? parsedUser.createdAt
          : new Date().toISOString(),
    };

    let ledger: LedgerState = EMPTY_LEDGER;
    const savedLedgerRaw = targetStorage.getItem(getLedgerStorageKey(user.id));
    if (savedLedgerRaw) {
      try {
        const parsedLedger = JSON.parse(savedLedgerRaw) as Partial<LedgerState>;
        ledger = normalizeLedgerState(parsedLedger);
      } catch {
        ledger = EMPTY_LEDGER;
      }
    }

    return { user, ledger };
  } catch {
    return null;
  }
}

/**
 * Persists the authenticated user profile to private cache and clears any prior signed-out flag.
 */
export function saveAuthenticatedUserToStorage(
  user: UserProfile,
  storage?: Storage | null
): void {
  const targetStorage = resolveDefaultStorage(storage);
  if (!targetStorage) return;

  try {
    targetStorage.removeItem(AUTH_SIGNED_OUT_FLAG_KEY);
    targetStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Clears the cached user profile from private cache.
 * When `markExplicitSignOut` is true, also sets `AUTH_SIGNED_OUT_FLAG_KEY = 'true'`
 * so offline restarts never restore the signed-out account.
 */
export function clearCachedSessionFromStorage(
  storage?: Storage | null,
  markExplicitSignOut: boolean = false
): void {
  const targetStorage = resolveDefaultStorage(storage);
  if (!targetStorage) return;

  try {
    if (targetStorage === privateCache) privateCache.clear();
    else targetStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
    if (markExplicitSignOut) {
      targetStorage.setItem(AUTH_SIGNED_OUT_FLAG_KEY, 'true');
    }
  } catch {
    // Ignore storage errors
  }
}

export type SessionSyncOutcome =
  | 'authenticated_online'
  | 'offline_cached'
  | 'unauthenticated'
  | 'unauthorized_cleared'
  | 'aborted_by_epoch';

export interface SupabaseAuthLike {
  auth: {
    onAuthStateChange: (
      callback: (event: string, session: any) => void | Promise<void>
    ) => { data: { subscription: { unsubscribe: () => void } } };
    signOut: (options?: { scope?: 'global' | 'local' | 'others' }) => Promise<any>;
  };
}

export interface SessionSyncControllerOptions {
  getEpoch: () => number;
  isMounted: () => boolean;
  storage?: Storage | null;
  fetchLedger: () => Promise<Response>;
  getSupabaseClient: () => SupabaseAuthLike | null;
  onApplySession: (
    user: UserProfile,
    ledger: LedgerState,
    source: 'cache' | 'server'
  ) => void;
  onClearSession: (reason: 'unauthorized' | 'signed_out') => void;
  onFinishLoading: () => void;
}

/**
 * Orchestrates Pennywise startup session restoration, auth-state listener registration,
 * and authoritative server synchronization:
 *
 * 1. Restores cached user and ledger from private cache FIRST (respecting `AUTH_SIGNED_OUT_FLAG_KEY`).
 * 2. Registers `supabase.auth.onAuthStateChange` independently of the initial network call,
 *    wrapping listener network calls in their own try/catch and preventing duplicate initial syncs.
 * 3. Synchronizes with `/api/ledger`:
 *    - 200 OK: replaces cached state with authoritative server user & ledger.
 *    - 401 Unauthorized: clears cached user and signs out revoked session.
 *    - Network error / 5xx server error: preserves cached user & ledger offline.
 * 4. Checks `getEpoch()` before applying any async result so a concurrent `signOut()` can
 *    never be overwritten by an in-flight network response.
 */
export function initializeAndSyncSession(
  options: SessionSyncControllerOptions
): {
  cleanup: () => void;
  promise: Promise<SessionSyncOutcome>;
} {
  const targetStorage = resolveDefaultStorage(options.storage);
  const startEpoch = options.getEpoch();
  let isInitialSyncInFlight = true;
  let unsubscribed = false;
  let authSubscription: { unsubscribe: () => void } | null = null;

  const isStale = (epochToCheck: number = startEpoch) =>
    unsubscribed || !options.isMounted() || options.getEpoch() !== epochToCheck;

  // 1. Restore cached user profile and ledger BEFORE attempting network synchronization
  const cached = restoreCachedSessionFromStorage(targetStorage);
  let hasCachedSession = false;

  if (cached && !isStale(startEpoch)) {
    hasCachedSession = true;
    options.onApplySession(cached.user, cached.ledger, 'cache');
  }

  // 2. Register onAuthStateChange independently of the initial network request
  let supabaseClient: SupabaseAuthLike | null = null;
  let isClearingUnauthorized = false;

  const handleUnauthorizedResponse = (epochToVerify: number): boolean => {
    if (isStale(epochToVerify)) {
      return false;
    }
    revokeWebByokSessionOnSignOut();
    clearCachedSessionFromStorage(targetStorage, false);
    if (supabaseClient && !isClearingUnauthorized) {
      isClearingUnauthorized = true;
      try {
        // Local scope clears the device session immediately without network delay.
        // The SIGNED_OUT handler below returns immediately without re-calling signOut(),
        // preventing any listener loop.
        void Promise.resolve(
          supabaseClient.auth.signOut({ scope: 'local' })
        )
          .catch(() => {})
          .finally(() => {
            isClearingUnauthorized = false;
          });
      } catch {
        isClearingUnauthorized = false;
      }
    }
    options.onClearSession('unauthorized');
    return true;
  };

  try {
    supabaseClient = options.getSupabaseClient();
    if (supabaseClient) {
      const { data } = supabaseClient.auth.onAuthStateChange(
        async (event, session) => {
          if (unsubscribed || !options.isMounted()) return;

          if (event === 'SIGNED_OUT') {
            revokeWebByokSessionOnSignOut();
            clearCachedSessionFromStorage(targetStorage, false);
            options.onClearSession('signed_out');
            return;
          }

          // Prevent duplicate /api/ledger synchronization while initial startup sync is in flight
          if (isInitialSyncInFlight) {
            return;
          }

          if (
            session?.user ||
            event === 'SIGNED_IN' ||
            event === 'TOKEN_REFRESHED'
          ) {
            const listenerEpoch = options.getEpoch();
            // Defer native fetch until Supabase has released its auth callback lock.
            if (targetStorage === privateCache) {
              setTimeout(() => { if (!isStale(listenerEpoch)) void refresh(); },0);
              return;
            }
            await refresh();
            async function refresh() {
              try {
                const refreshRes = await options.fetchLedger();
                if (isStale(listenerEpoch)) return;

                if (refreshRes.ok) {
                  const rJson = await refreshRes.json();
                  if (isStale(listenerEpoch)) return;
                  if (rJson?.success && rJson?.data?.user) {
                    const syncedLedger = normalizeLedgerState(rJson.data.ledger);
                    saveAuthenticatedUserToStorage(
                      rJson.data.user,
                      targetStorage
                    );
                    options.onApplySession(
                      rJson.data.user,
                      syncedLedger,
                      'server'
                    );
                  }
                } else if (refreshRes.status === 401) {
                  handleUnauthorizedResponse(listenerEpoch);
                }
              } catch {
                // Preserve cached state offline.
              }
            }
          }
        }
      );
      authSubscription = data?.subscription || null;
    }
  } catch {
    // Do not fail session initialization if auth listener setup throws
  }

  // 3. Synchronize with authoritative backend (/api/ledger)
  const promise = (async (): Promise<SessionSyncOutcome> => {
    try {
      const res = await options.fetchLedger();

      if (isStale(startEpoch)) {
        return 'aborted_by_epoch';
      }

      if (res.ok) {
        const json = await res.json();
        if (isStale(startEpoch)) {
          return 'aborted_by_epoch';
        }

        if (json?.success && json?.data?.user) {
          const syncedLedger = normalizeLedgerState(json.data.ledger);
          saveAuthenticatedUserToStorage(json.data.user, targetStorage);
          options.onApplySession(json.data.user, syncedLedger, 'server');
          return 'authenticated_online';
        }
      }

      if (res.status === 401) {
        // Server explicitly rejected credentials: do not permanently accept cached user
        handleUnauthorizedResponse(startEpoch);
        return 'unauthorized_cleared';
      }

      // HTTP 5xx or other non-401 error: treat as server failure, keep cached session if present
      return hasCachedSession ? 'offline_cached' : 'unauthenticated';
    } catch {
      if (isStale(startEpoch)) {
        return 'aborted_by_epoch';
      }
      // Network exception (offline TypeError: Failed to fetch, DNS, timeout): preserve cached session
      return hasCachedSession ? 'offline_cached' : 'unauthenticated';
    } finally {
      isInitialSyncInFlight = false;
      if (!unsubscribed && options.isMounted()) {
        options.onFinishLoading();
      }
    }
  })();

  const cleanup = () => {
    unsubscribed = true;
    if (authSubscription) {
      try {
        authSubscription.unsubscribe();
      } catch {
        // Ignore unsubscribe errors
      }
      authSubscription = null;
    }
  };

  return { cleanup, promise };
}

export type SignOutExecutionOutcome =
  | 'signed_out'
  | 'already_in_progress'
  | 'aborted_by_epoch';

export interface ExecuteSignOutOptions {
  isSigningOut: () => boolean;
  setSigningOut: (active: boolean) => void;
  advanceEpoch: () => number;
  getEpoch: () => number;
  isNative: boolean;
  isOffline?: () => boolean;
  remoteTimeoutMs?: number;
  storage?: Storage | null;
  getSupabaseClient: () => SupabaseAuthLike | null;
  performRemoteWebLogout?: (signal?: AbortSignal) => Promise<unknown>;
  onClearLocalState: () => void;
  onNavigateToLogin: () => void;
}

const DEFAULT_WEB_LOGOUT_TIMEOUT_MS = 1200;

/**
 * Executes an immediate, offline-safe sign-out flow:
 * 1. Guards against duplicate concurrent sign-out taps.
 * 2. Advances the auth epoch so stale startup/listener/sign-out callbacks cannot override newer actions.
 * 3. Immediately clears cached user storage (setting `AUTH_SIGNED_OUT_FLAG_KEY = 'true'`),
 *    clears in-memory React state, and clears the Supabase device session using `{ scope: 'local' }`.
 * 4. On native Capacitor Android, skips cookie-only `/api/auth/logout` requests completely.
 *    On normal Web when online, runs `/api/auth/logout` bounded by a short timeout so cookies clear
 *    without stalling navigation on slow or failing networks.
 * 5. Redirects to `/login` only if no newer authentication epoch has started since sign-out began.
 */
export async function executeSignOut(
  options: ExecuteSignOutOptions
): Promise<SignOutExecutionOutcome> {
  if (options.isSigningOut()) {
    return 'already_in_progress';
  }

  options.setSigningOut(true);
  const signOutEpoch = options.advanceEpoch();
  const targetStorage = resolveDefaultStorage(options.storage);

  try {
    // 1. Immediate authoritative local teardown (offline-safe, zero network delay)
    revokeWebByokSessionOnSignOut();
    clearCachedSessionFromStorage(targetStorage, true);
    options.onClearLocalState();

    const supabaseClient = options.getSupabaseClient();
    if (supabaseClient) {
      await Promise.resolve(
        supabaseClient.auth.signOut({ scope: 'local' })
      ).catch(() => {});
    }

    // If a newer login already started during microtask ticks, abort before any remote/redirect step
    if (options.getEpoch() !== signOutEpoch) {
      return 'aborted_by_epoch';
    }

    // 2. Web-only cookie cleanup bounded by a short timeout (Capacitor Android uses Bearer + private cache, not cookies)
    const deviceOffline = options.isOffline ? options.isOffline() : false;
    if (!options.isNative && !deviceOffline && options.performRemoteWebLogout) {
      const timeoutMs = options.remoteTimeoutMs ?? DEFAULT_WEB_LOGOUT_TIMEOUT_MS;
      const controller =
        typeof AbortController !== 'undefined' ? new AbortController() : null;
      let timeoutId: ReturnType<typeof setTimeout> | null = null;

      try {
        await Promise.race([
          options.performRemoteWebLogout(controller?.signal).catch(() => {}),
          new Promise<void>((resolve) => {
            timeoutId = setTimeout(() => {
              controller?.abort();
              resolve();
            }, timeoutMs);
          }),
        ]);
      } finally {
        if (timeoutId !== null) {
          clearTimeout(timeoutId);
        }
      }
    }

    // Re-check epoch after bounded await so an older sign-out can NEVER redirect after a newer login
    if (options.getEpoch() !== signOutEpoch) {
      return 'aborted_by_epoch';
    }

    if (targetStorage === privateCache) await flushPrivateCache();
    if (options.getEpoch() !== signOutEpoch) return 'aborted_by_epoch';
    options.onNavigateToLogin();
    return 'signed_out';
  } finally {
    if (options.getEpoch() === signOutEpoch) {
      options.setSigningOut(false);
    }
  }
}
