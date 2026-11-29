'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  Account,
  AccountTransfer,
  AccountType,
  DerivedRecurringOccurrence,
  ExpenseCategoryName,
  GoalContribution,
  MonthlyAnalyticsSummary,
  ReceiptItemInput,
  ReceiptRecord,
  RecurringContribution,
  RecurringExpenseFrequency,
  RecurringExpenseSchedule,
  RecurringFrequency,
  RecurringPaymentKind,
  RecurringPaymentOccurrence,
  RecurringScheduleStatus,
  SavingsGoal,
  Transaction,
  TransactionCategoryName,
  TransactionType,
  UserProfile,
} from '@/types/pennywise';
import {
  computeNextDueDate,
  deriveOccurrencesInRange,
  getLocalTodayDateString,
  validateRecurringScheduleInput,
} from '@/lib/recurring-schedule';
import {
  advanceDateByFrequency,
  canSafelyDeleteAccount,
  computeMonthlyAnalytics,
  getPeriodKeyForDate,
  roundMoney,
  synchronizeBalances,
  validateTransferInput,
} from '@/lib/money';
import { createClient, isSupabaseConfigured } from '@/lib/supabase/client';
import { apiFetch, getAppOrigin, isCapacitorNative } from '@/lib/api-client';
import {
  configureNativeStatusBar,
  hideNativeSplashScreen,
  registerAndroidBackButtonListener,
  registerNativeKeyboardListeners,
} from '@/lib/capacitor-runtime';
import {
  AUTH_SESSION_STORAGE_KEY,
  AUTH_SIGNED_OUT_FLAG_KEY,
  EMPTY_LEDGER,
  executeSignOut,
  getLedgerStorageKey,
  initializeAndSyncSession,
  type LedgerState,
  saveAuthenticatedUserToStorage,
} from '@/lib/session-hydration';
import {
  AuthTransitionOverlay,
  type AuthTransitionMode,
} from '@/components/auth/auth-transition-overlay';
import {
  AiByokStatus,
  AiProviderId,
  clearAllInMemoryByokKeys,
  defaultByokVault,
  getByokRecordStatus,
  revokeWebByokSessionOnSignOut,
  sanitizeByokApiKeyInput,
  testGeminiApiKeyConnection,
} from '@/lib/ai-byok';
import { type AiChatMessage } from '@/lib/ai-chat';
import {
  type AiConversation,
  createBlankConversation,
  deleteConversationFromList,
  loadUserAiConversations,
  renameConversationInList,
  saveUserAiConversations,
  upsertConversationMessages,
} from '@/lib/ai-chat-storage';

export type NavTab =
  | 'home'
  | 'transactions'
  | 'ai-chat'
  | 'accounts'
  | 'goals'
  | 'recurring'
  | 'calendar';

export const VALID_NAV_TABS: readonly NavTab[] = [
  'home',
  'transactions',
  'ai-chat',
  'accounts',
  'goals',
  'recurring',
  'calendar',
] as const;

export const MORE_NAV_TABS: readonly NavTab[] = [
  'accounts',
  'goals',
  'recurring',
  'calendar',
] as const;

export function isMoreNavTab(tab: NavTab): boolean {
  return MORE_NAV_TABS.includes(tab);
}

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  title: string;
  description?: string;
}

interface PennywiseContextValue {
  user: UserProfile | null;
  isAuthLoading: boolean;
  isSigningOut: boolean;
  isDataLoading: boolean;
  isSupabaseConnected: boolean;
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  selectedMonth: string; // YYYY-MM
  setSelectedMonth: (month: string) => void;
  accounts: Account[];
  transactions: Transaction[];
  transfers: AccountTransfer[];
  receipts: ReceiptRecord[];
  goals: SavingsGoal[];
  contributions: GoalContribution[];
  recurringRules: RecurringContribution[];
  recurringSchedules: RecurringExpenseSchedule[];
  recurringOccurrences: RecurringPaymentOccurrence[];
  monthlyAnalytics: MonthlyAnalyticsSummary;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  showToast: (type: ToastMessage['type'], title: string, description?: string) => void;

  // Navigation & Action Sheet triggers
  calendarFocusDate: string | null;
  openCalendarOnDate: (isoDate?: string) => void;
  clearCalendarFocusDate: () => void;
  isSettingsOpen: boolean;
  openSettingsSheet: () => void;
  closeSettingsSheet: () => void;
  isAddExpenseSheetOpen: boolean;
  setIsAddExpenseSheetOpen: (open: boolean) => void;
  activeAddMode: 'chooser' | 'scan' | 'manual' | null;
  initialTransactionType: TransactionType;
  initialTransactionDate: string | null;
  openAddFlow: (
    mode?: 'chooser' | 'scan' | 'manual',
    initialType?: TransactionType,
    initialDate?: string
  ) => void;
  closeAddFlow: () => void;

  // Extensible AI BYOK (Gemini OCR first; ready for additional providers)
  geminiByokStatus: AiByokStatus;
  loadActiveByokKey: (provider?: AiProviderId) => Promise<string | null>;
  saveByokKey: (
    provider: AiProviderId,
    apiKey: string
  ) => Promise<{ ok: boolean; error?: string; status?: AiByokStatus }>;
  testAndSaveByokKey: (
    provider: AiProviderId,
    apiKey?: string
  ) => Promise<{ ok: boolean; error?: string; status?: AiByokStatus }>;
  removeByokKey: (provider: AiProviderId) => Promise<void>;

  // AI Financial Advisor Chat (unlimited user-scoped saved conversations, isolated per userId)
  aiConversations: AiConversation[];
  activeAiConversationId: string | null;
  activeAiConversation: AiConversation | null;
  aiChatMessages: AiChatMessage[];
  startNewAiConversation: () => void;
  selectAiConversation: (conversationId: string) => void;
  ensureActiveAiConversationId: () => string;
  setConversationMessages: (
    conversationId: string,
    updater: AiChatMessage[] | ((prev: AiChatMessage[]) => AiChatMessage[])
  ) => void;
  renameAiConversation: (
    conversationId: string,
    newTitle: string
  ) => { ok: boolean; error?: string };
  deleteAiConversation: (conversationId: string) => void;

  // Filter presets when navigating from Accounts or Categories
  transactionFilters: {
    month: string; // 'all' or YYYY-MM
    category: string; // 'all' or CategoryName
    accountId: string; // 'all' or AccountId
    search: string;
  };
  setTransactionFilters: React.Dispatch<
    React.SetStateAction<{
      month: string;
      category: string;
      accountId: string;
      search: string;
    }>
  >;

  // Auth actions
  signIn: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  signUp: (
    fullName: string,
    email: string,
    password: string,
    currency?: string
  ) => Promise<{ ok: boolean; error?: string; requiresConfirmation?: boolean }>;
  signOut: () => Promise<void>;
  updateProfile: (updates: { fullName?: string; currency?: string }) => void;
  sendPasswordResetEmail: (email: string) => Promise<{ ok: boolean; error?: string }>;
  updatePassword: (password: string) => Promise<{ ok: boolean; error?: string }>;

  // Module 4: Accounts
  createAccount: (input: {
    name: string;
    accountType: AccountType;
    openingBalance: number;
    monthlyIncome?: number;
    icon: string;
    description?: string;
  }) => Promise<{ ok: boolean; error?: string; account?: Account }>;
  updateAccount: (
    id: string,
    updates: {
      name: string;
      accountType: AccountType;
      openingBalance: number;
      icon: string;
      description?: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteAccount: (id: string) => Promise<{ ok: boolean; error?: string }>;
  transferBetweenAccounts: (input: {
    sourceAccountId: string;
    destinationAccountId: string;
    amount: number;
    transferDate: string;
    description?: string;
    idempotencyKey?: string;
  }) => Promise<{ ok: boolean; error?: string; transfer?: AccountTransfer }>;
  reverseTransfer: (transferId: string) => Promise<{ ok: boolean; error?: string }>;

  // Module 1 & 2: Transactions & Receipts
  isReceiptHashDuplicate: (hash: string) => boolean;
  addTransaction: (input: {
    accountId: string;
    title: string;
    amount: number;
    transactionType: TransactionType;
    category: TransactionCategoryName;
    transactionDate: string;
    taxAmount?: number;
    notes?: string;
    receipt?: {
      merchantName: string;
      receiptDate: string;
      totalAmount: number;
      taxAmount?: number;
      suggestedCategory: ExpenseCategoryName;
      receiptHash: string;
      rawOcrText?: string;
      items: ReceiptItemInput[];
    };
  }) => Promise<{ ok: boolean; error?: string; transaction?: Transaction }>;
  updateTransaction: (
    id: string,
    updates: {
      accountId: string;
      title: string;
      amount: number;
      transactionType: TransactionType;
      category: TransactionCategoryName;
      transactionDate: string;
      taxAmount?: number;
      notes?: string;
      receiptItems?: ReceiptItemInput[];
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteTransaction: (id: string) => Promise<{ ok: boolean; error?: string }>;

  // Module 3: Savings Goals & Contributions
  createGoal: (input: {
    name: string;
    targetAmount: number;
    targetDate?: string;
    icon: string;
    initialContribution?: number;
    sourceAccountId?: string;
  }) => Promise<{ ok: boolean; error?: string; goal?: SavingsGoal }>;
  updateGoal: (
    id: string,
    updates: {
      name: string;
      targetAmount: number;
      targetDate?: string;
      icon: string;
    }
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteGoal: (id: string) => Promise<{ ok: boolean; error?: string }>;
  contributeToGoal: (input: {
    goalId: string;
    sourceAccountId: string;
    amount: number;
    contributionDate?: string;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string }>;
  saveRecurringContribution: (input: {
    goalId: string;
    sourceAccountId: string;
    amount: number;
    frequency: RecurringFrequency;
    startDate: string;
    isEnabled: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  toggleRecurringContribution: (
    ruleId: string,
    isEnabled: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteRecurringContribution: (ruleId: string) => Promise<{ ok: boolean; error?: string }>;
  processDueRecurringContributions: () => Promise<{ processedCount: number }>;

  // Module 5: Recurring Expenses & Subscriptions (shared model for Financial Calendar)
  getRecurringOccurrencesInRange: (
    rangeStart: string,
    rangeEnd: string,
    today?: string
  ) => DerivedRecurringOccurrence[];
  createRecurringSchedule: (input: {
    name: string;
    amount: number;
    category: ExpenseCategoryName;
    accountId: string;
    frequency: RecurringExpenseFrequency;
    kind?: RecurringPaymentKind;
    startDate: string;
    endDate?: string;
    notes?: string;
  }) => Promise<{ ok: boolean; error?: string; schedule?: RecurringExpenseSchedule }>;
  updateRecurringSchedule: (
    id: string,
    updates: {
      name?: string;
      amount?: number;
      category?: ExpenseCategoryName;
      accountId?: string;
      frequency?: RecurringExpenseFrequency;
      kind?: RecurringPaymentKind;
      startDate?: string;
      endDate?: string | null;
      notes?: string | null;
      status?: RecurringScheduleStatus;
    }
  ) => Promise<{ ok: boolean; error?: string; schedule?: RecurringExpenseSchedule }>;
  setRecurringScheduleStatus: (
    id: string,
    status: RecurringScheduleStatus
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteRecurringSchedule: (id: string) => Promise<{ ok: boolean; error?: string }>;
  markRecurringOccurrencePaid: (
    scheduleId: string,
    input?: {
      scheduledDate?: string;
      paidDate?: string;
      amount?: number;
      accountId?: string;
      recordTransaction?: boolean;
      notes?: string;
    }
  ) => Promise<{
    ok: boolean;
    error?: string;
    alreadyProcessed?: boolean;
    occurrence?: RecurringPaymentOccurrence;
  }>;
  skipRecurringOccurrence: (
    scheduleId: string,
    input?: {
      scheduledDate?: string;
      notes?: string;
    }
  ) => Promise<{
    ok: boolean;
    error?: string;
    alreadyProcessed?: boolean;
  }>;
}

const PennywiseContext = createContext<PennywiseContextValue | null>(null);

const USERS_REGISTRY_STORAGE_KEY = 'pennywise_users_registry_v1';

const DEFAULT_USER_PROFILE: UserProfile = {
  id: 'usr-pennywise-default',
  email: 'personal@pennywise.app',
  fullName: 'Personal Workspace',
  currency: 'INR',
  createdAt: '2026-11-01T00:00:00.000Z',
};

function generateId(prefix: string): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

function getCurrentMonthKey(): string {
  return new Date().toISOString().slice(0, 7);
}

export function PennywiseProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [isDataLoading, setIsDataLoading] = useState(false);
  const [activeTab, setActiveTabState] = useState<NavTab>('home');
  const [selectedMonth, setSelectedMonth] = useState<string>(getCurrentMonthKey);
  const [ledger, setLedger] = useState<LedgerState>(EMPTY_LEDGER);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [authTransition, setAuthTransition] = useState<AuthTransitionMode | null>(null);
  const authEpochRef = useRef(0);
  const isSigningOutRef = useRef(false);

  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [calendarFocusDate, setCalendarFocusDate] = useState<string | null>(null);
  const [geminiByokStatus, setGeminiByokStatus] =
    useState<AiByokStatus>('not_configured');
  const [aiConversations, setAiConversations] = useState<AiConversation[]>([]);
  const [activeAiConversationId, setActiveAiConversationId] = useState<
    string | null
  >(null);
  const prevByokUserIdRef = useRef<string | null>(null);

  const [isAddExpenseSheetOpen, setIsAddExpenseSheetOpen] = useState(false);
  const [activeAddMode, setActiveAddMode] = useState<'chooser' | 'scan' | 'manual' | null>(
    null
  );
  const [initialTransactionType, setInitialTransactionType] =
    useState<TransactionType>('expense');
  const [initialTransactionDate, setInitialTransactionDate] =
    useState<string | null>(null);

  const [transactionFilters, setTransactionFilters] = useState({
    month: 'all',
    category: 'all',
    accountId: 'all',
    search: '',
  });

  const isSupabaseConnected = useMemo(() => isSupabaseConfigured(), []);

  // Synchronize page navigation and modal states with browser back/forward history
  const setActiveTab = useCallback((nextTab: NavTab) => {
    setActiveTabState((prevTab) => {
      if (prevTab !== nextTab && typeof window !== 'undefined') {
        try {
          window.history.pushState(
            { pwTab: nextTab, pwAddSheet: false, pwAddMode: null },
            '',
            `#${nextTab}`
          );
        } catch {
          // Ignore history push errors in restricted environments
        }
      }
      return nextTab;
    });
  }, []);

  const openCalendarOnDate = useCallback(
    (isoDate?: string) => {
      setCalendarFocusDate(isoDate ?? null);
      setActiveTab('calendar');
    },
    [setActiveTab]
  );

  const clearCalendarFocusDate = useCallback(() => {
    setCalendarFocusDate(null);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // Seed initial history state if none exists
    const initialHash = window.location.hash.replace('#', '') as NavTab;
    const startingTab: NavTab = VALID_NAV_TABS.includes(initialHash)
      ? initialHash
      : 'home';

    if (startingTab !== 'home') {
      setActiveTabState(startingTab);
    }

    try {
      window.history.replaceState(
        { pwTab: startingTab, pwAddSheet: false, pwAddMode: null },
        '',
        window.location.hash || '#home'
      );
    } catch {
      // Ignore history errors
    }

    function handlePopState(event: PopStateEvent) {
      const state = event.state;
      if (state && typeof state.pwTab === 'string') {
        if (VALID_NAV_TABS.includes(state.pwTab as NavTab)) {
          setActiveTabState(state.pwTab as NavTab);
        }
        if (state.pwAddSheet && state.pwAddMode) {
          setActiveAddMode(state.pwAddMode);
          setIsAddExpenseSheetOpen(true);
        } else {
          setIsAddExpenseSheetOpen(false);
          setActiveAddMode(null);
        }
      } else {
        const hashTab = window.location.hash.replace('#', '') as NavTab;
        if (VALID_NAV_TABS.includes(hashTab)) {
          setActiveTabState(hashTab);
        }
        setIsAddExpenseSheetOpen(false);
        setActiveAddMode(null);
      }
    }

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  const showToast = useCallback(
    (type: ToastMessage['type'], title: string, description?: string) => {
      const id = generateId('toast');
      setToasts((prev) => [...prev, { id, type, title, description }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 3800);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const openSettingsSheet = useCallback(() => {
    setIsSettingsOpen(true);
  }, []);

  const closeSettingsSheet = useCallback(() => {
    setIsSettingsOpen(false);
  }, []);

  // Hydrate & strictly isolate BYOK state and AI Chat conversations whenever the authenticated user changes
  useEffect(() => {
    const activeUserId = user?.id || null;
    if (
      prevByokUserIdRef.current &&
      prevByokUserIdRef.current !== activeUserId
    ) {
      clearAllInMemoryByokKeys();
      setAiConversations([]);
      setActiveAiConversationId(null);
    }
    prevByokUserIdRef.current = activeUserId;

    if (!activeUserId) {
      setGeminiByokStatus('not_configured');
      setAiConversations([]);
      setActiveAiConversationId(null);
      return;
    }

    const loadedChats = loadUserAiConversations(activeUserId);
    setAiConversations(loadedChats.conversations);
    setActiveAiConversationId(loadedChats.activeConversationId);

    let cancelled = false;
    void (async () => {
      const record = await defaultByokVault.loadRecord('gemini', activeUserId);
      if (!cancelled) {
        setGeminiByokStatus(getByokRecordStatus(record));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const activeAiConversation = useMemo(
    () =>
      activeAiConversationId
        ? aiConversations.find((c) => c.id === activeAiConversationId) || null
        : null,
    [aiConversations, activeAiConversationId]
  );

  const aiChatMessages = useMemo(
    () => activeAiConversation?.messages || [],
    [activeAiConversation]
  );

  const startNewAiConversation = useCallback(() => {
    setActiveAiConversationId(null);
    if (user?.id) {
      saveUserAiConversations(user.id, aiConversations, null);
    }
  }, [user?.id, aiConversations]);

  const selectAiConversation = useCallback(
    (conversationId: string) => {
      setActiveAiConversationId(conversationId);
      if (user?.id) {
        saveUserAiConversations(user.id, aiConversations, conversationId);
      }
    },
    [user?.id, aiConversations]
  );

  const ensureActiveAiConversationId = useCallback((): string => {
    if (activeAiConversationId) {
      return activeAiConversationId;
    }
    const fresh = createBlankConversation(user?.id || 'anonymous');
    setActiveAiConversationId(fresh.id);
    return fresh.id;
  }, [activeAiConversationId, user?.id]);

  const setConversationMessages = useCallback(
    (
      conversationId: string,
      updater: AiChatMessage[] | ((prev: AiChatMessage[]) => AiChatMessage[])
    ) => {
      const activeUserId = user?.id;
      if (!activeUserId) return;

      setAiConversations((prevList) => {
        const currentConv = prevList.find((c) => c.id === conversationId);
        const prevMessages = currentConv?.messages || [];
        const nextMessages =
          typeof updater === 'function' ? updater(prevMessages) : updater;

        const nextList = upsertConversationMessages({
          userId: activeUserId,
          conversations: prevList,
          conversationId,
          messages: nextMessages,
        });

        saveUserAiConversations(activeUserId, nextList, conversationId);
        return nextList;
      });
    },
    [user?.id]
  );

  const renameAiConversation = useCallback(
    (
      conversationId: string,
      newTitle: string
    ): { ok: boolean; error?: string } => {
      const activeUserId = user?.id;
      if (!activeUserId) {
        return { ok: false, error: 'Please sign in first.' };
      }

      const result = renameConversationInList({
        conversations: aiConversations,
        conversationId,
        newTitle,
      });

      if (!result.ok) {
        return { ok: false, error: result.error };
      }

      setAiConversations(result.conversations);
      saveUserAiConversations(
        activeUserId,
        result.conversations,
        activeAiConversationId
      );
      return { ok: true };
    },
    [user?.id, aiConversations, activeAiConversationId]
  );

  const deleteAiConversation = useCallback(
    (conversationId: string) => {
      const activeUserId = user?.id;
      if (!activeUserId) return;

      const { conversations: remaining, nextActiveId } =
        deleteConversationFromList({
          conversations: aiConversations,
          conversationId,
          currentActiveId: activeAiConversationId,
        });

      setAiConversations(remaining);
      setActiveAiConversationId(nextActiveId);
      saveUserAiConversations(activeUserId, remaining, nextActiveId);
    },
    [user?.id, aiConversations, activeAiConversationId]
  );

  const loadActiveByokKey = useCallback(
    async (provider: AiProviderId = 'gemini'): Promise<string | null> => {
      if (!user?.id) return null;
      const record = await defaultByokVault.loadRecord(provider, user.id);
      if (provider === 'gemini') {
        setGeminiByokStatus(getByokRecordStatus(record));
      }
      return record?.apiKey || null;
    },
    [user?.id]
  );

  const saveByokKey = useCallback(
    async (
      provider: AiProviderId,
      apiKey: string
    ): Promise<{ ok: boolean; error?: string; status?: AiByokStatus }> => {
      if (!user?.id) {
        return { ok: false, error: 'Please sign in before saving an API key.' };
      }
      const clean = sanitizeByokApiKeyInput(apiKey);
      if (!clean) {
        return { ok: false, error: 'Please enter a valid Gemini API key.' };
      }
      try {
        const record = await defaultByokVault.saveKey({
          provider,
          userId: user.id,
          apiKey: clean,
        });
        const status = getByokRecordStatus(record);
        if (provider === 'gemini') {
          setGeminiByokStatus(status);
        }
        return { ok: true, status };
      } catch (err: any) {
        return {
          ok: false,
          error: err?.message || 'Failed to save API key securely.',
        };
      }
    },
    [user?.id]
  );

  const testAndSaveByokKey = useCallback(
    async (
      provider: AiProviderId,
      apiKey?: string
    ): Promise<{ ok: boolean; error?: string; status?: AiByokStatus }> => {
      if (!user?.id) {
        return { ok: false, error: 'Please sign in first.' };
      }
      const candidateKey =
        apiKey !== undefined
          ? sanitizeByokApiKeyInput(apiKey)
          : await loadActiveByokKey(provider);

      if (!candidateKey) {
        return {
          ok: false,
          error: 'Please enter a Gemini API key before testing.',
        };
      }

      const check = await testGeminiApiKeyConnection(candidateKey);
      if (!check.valid) {
        // If user edited & tested an unverified key, keep saved status unverified if already stored
        const existing = defaultByokVault.getCachedRecordSync(provider, user.id);
        if (existing && existing.apiKey === candidateKey && existing.verified) {
          const downgraded = await defaultByokVault.markVerified(
            provider,
            user.id,
            false
          );
          if (provider === 'gemini') {
            setGeminiByokStatus(getByokRecordStatus(downgraded));
          }
        }
        return {
          ok: false,
          error: check.error || 'Invalid Gemini API key.',
        };
      }

      const saved = await defaultByokVault.saveKey({
        provider,
        userId: user.id,
        apiKey: candidateKey,
        verified: true,
      });
      const nextStatus = getByokRecordStatus(saved);
      if (provider === 'gemini') {
        setGeminiByokStatus(nextStatus);
      }
      showToast('success', 'Gemini API key verified');
      return { ok: true, status: nextStatus };
    },
    [user?.id, loadActiveByokKey, showToast]
  );

  const removeByokKey = useCallback(
    async (provider: AiProviderId): Promise<void> => {
      if (!user?.id) return;
      await defaultByokVault.removeKey(provider, user.id);
      if (provider === 'gemini') {
        setGeminiByokStatus('not_configured');
      }
      showToast('info', 'Gemini API key removed');
    },
    [user?.id, showToast]
  );

  const openAddFlow = useCallback(
    (
      mode: 'chooser' | 'scan' | 'manual' = 'chooser',
      initialType: TransactionType = 'expense',
      initialDate?: string
    ) => {
      setInitialTransactionType(initialType);
      setInitialTransactionDate(initialDate || null);
      setActiveAddMode(mode);
      setIsAddExpenseSheetOpen(true);
      if (typeof window !== 'undefined') {
        try {
          window.history.pushState(
            {
              pwTab: activeTab,
              pwAddSheet: true,
              pwAddMode: mode,
              pwTxType: initialType,
            },
            '',
            `#${activeTab}`
          );
        } catch {
          // Ignore
        }
      }
    },
    [activeTab]
  );

  const closeAddFlow = useCallback(() => {
    setIsAddExpenseSheetOpen(false);
    setActiveAddMode(null);
    setInitialTransactionType('expense');
    setInitialTransactionDate(null);
    if (typeof window !== 'undefined') {
      try {
        window.history.replaceState(
          { pwTab: activeTab, pwAddSheet: false, pwAddMode: null },
          '',
          `#${activeTab}`
        );
      } catch {
        // Ignore
      }
    }
  }, [activeTab]);

  // Keep latest navigation & sheet state in a ref for the single Capacitor Android backButton listener
  const backStateRef = useRef({
    isAddExpenseSheetOpen,
    activeTab,
  });

  useEffect(() => {
    backStateRef.current = {
      isAddExpenseSheetOpen,
      activeTab,
    };
  }, [isAddExpenseSheetOpen, activeTab]);

  // Initialize Capacitor Android native runtime (StatusBar, Keyboard, Hardware Back Button)
  useEffect(() => {
    void configureNativeStatusBar('light');
    const cleanupKeyboard = registerNativeKeyboardListeners();
    const cleanupBackButton = registerAndroidBackButtonListener(
      () => ({
        isAddExpenseSheetOpen: backStateRef.current.isAddExpenseSheetOpen,
        activeTab: backStateRef.current.activeTab,
        pathname:
          typeof window !== 'undefined' ? window.location.pathname : undefined,
      }),
      {
        closeAddFlow,
        setActiveTab,
        onNavigateBack: () => {
          if (typeof window !== 'undefined') {
            window.history.back();
          }
        },
      }
    );

    return () => {
      cleanupKeyboard();
      cleanupBackButton();
    };
  }, [closeAddFlow, setActiveTab]);

  const persistLedger = useCallback((userId: string, nextLedger: LedgerState) => {
    const transfersList = nextLedger.transfers || [];
    const synced = synchronizeBalances(
      nextLedger.accounts,
      nextLedger.transactions,
      nextLedger.goals,
      nextLedger.contributions,
      transfersList
    );
    const finalState: LedgerState = {
      ...nextLedger,
      accounts: synced.accounts,
      goals: synced.goals,
      transfers: transfersList,
    };
    setLedger(finalState);
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(getLedgerStorageKey(userId), JSON.stringify(finalState));
      } catch (e) {
        console.warn('Failed to persist local ledger mirror:', e);
      }
    }
    return finalState;
  }, []);

  // Load initial authentication & user ledger (restores cached session first, then syncs with server)
  useEffect(() => {
    let mounted = true;
    setIsDataLoading(true);

    const { cleanup } = initializeAndSyncSession({
      getEpoch: () => authEpochRef.current,
      isMounted: () => mounted,
      fetchLedger: () => apiFetch('/api/ledger'),
      getSupabaseClient: () => (isSupabaseConfigured() ? createClient() : null),
      onApplySession: (nextUser, nextLedger) => {
        setUser(nextUser);
        persistLedger(nextUser.id, nextLedger);
      },
      onClearSession: () => {
        setUser(null);
        setLedger(EMPTY_LEDGER);
      },
      onFinishLoading: () => {
        setIsAuthLoading(false);
        setIsDataLoading(false);
        void hideNativeSplashScreen();
      },
    });

    // Safety timer so native splash screen never hangs if initial network request is slow
    const splashFallbackTimer = setTimeout(() => {
      void hideNativeSplashScreen();
    }, 2200);

    return () => {
      mounted = false;
      clearTimeout(splashFallbackTimer);
      cleanup();
    };
  }, [persistLedger]);

  // Dismiss sign-out loading overlay cleanly once route arrives at /login
  useEffect(() => {
    if (authTransition === 'signing_out' && pathname === '/login') {
      setAuthTransition(null);
    }
  }, [authTransition, pathname]);

  // Auth Actions
  const signIn = useCallback(
    async (email: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !password) {
        return { ok: false, error: 'Please enter both email and password.' };
      }

      // Advance epoch immediately so any older sign-out or startup sync cannot interfere with this login
      const loginEpoch = (authEpochRef.current += 1);
      isSigningOutRef.current = false;
      setAuthTransition((prev) => (prev === 'signing_out' ? null : prev));

      // 1. Try server-side login endpoint first to establish HTTP session cookies
      try {
        const loginRes = await apiFetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email: cleanEmail, password }),
        });

        if (authEpochRef.current !== loginEpoch) {
          return { ok: false, error: 'Sign-in was superseded.' };
        }

        if (loginRes.ok) {
          const lJson = await loginRes.json();
          if (lJson.success && lJson.user) {
            if (isSupabaseConfigured()) {
              const supabase = createClient();
              if (supabase) {
                await supabase.auth.signInWithPassword({
                  email: cleanEmail,
                  password,
                }).catch(() => {});
              }
            }

            if (authEpochRef.current !== loginEpoch) {
              return { ok: false, error: 'Sign-in was superseded.' };
            }

            const profile: UserProfile = {
              id: lJson.user.id,
              email: lJson.user.email,
              fullName: lJson.user.fullName,
              currency: lJson.user.currency,
              createdAt: new Date().toISOString(),
            };

            const ledgerRes = await apiFetch('/api/ledger');
            if (authEpochRef.current !== loginEpoch) {
              return { ok: false, error: 'Sign-in was superseded.' };
            }

            if (ledgerRes.ok) {
              const ledJson = await ledgerRes.json();
              if (ledJson.success && ledJson.data) {
                persistLedger(profile.id, ledJson.data.ledger);
              } else {
                setLedger(EMPTY_LEDGER);
              }
            } else {
              setLedger(EMPTY_LEDGER);
            }

            setUser(profile);
            saveAuthenticatedUserToStorage(profile);
            showToast('success', `Welcome back, ${profile.fullName}`);
            return { ok: true };
          }
        } else {
          const errJson = await loginRes.json().catch(() => ({}));
          if (loginRes.status === 401 || (errJson.error && !errJson.error.includes('not configured'))) {
            return { ok: false, error: errJson.error || 'Invalid email or password.' };
          }
        }
      } catch {
        // Fall back to direct client-side Supabase authentication
      }

      // 2. Client-side Supabase authentication fallback
      if (isSupabaseConfigured()) {
        const supabase = createClient();
        if (supabase) {
          try {
            const { data, error } = await supabase.auth.signInWithPassword({
              email: cleanEmail,
              password,
            });

            if (authEpochRef.current !== loginEpoch) {
              return { ok: false, error: 'Sign-in was superseded.' };
            }

            if (error) {
              const msg = error.message || '';
              if (/failed to fetch|network|fetch/i.test(msg)) {
                return {
                  ok: false,
                  error:
                    'Unable to reach Pennywise servers. Please check your internet connection and try again.',
                };
              }
              return { ok: false, error: msg };
            }

            if (data.user) {
              let profile: UserProfile = {
                id: data.user.id,
                email: data.user.email || cleanEmail,
                fullName:
                  data.user.user_metadata?.full_name ||
                  cleanEmail.split('@')[0] ||
                  'Pennywise User',
                currency: data.user.user_metadata?.currency || 'INR',
                createdAt: data.user.created_at,
              };

              const ledgerRes = await apiFetch('/api/ledger');
              if (authEpochRef.current !== loginEpoch) {
                return { ok: false, error: 'Sign-in was superseded.' };
              }

              if (ledgerRes.ok) {
                const lJson = await ledgerRes.json();
                if (lJson.success && lJson.data) {
                  profile = lJson.data.user;
                  persistLedger(profile.id, lJson.data.ledger);
                } else {
                  setLedger(EMPTY_LEDGER);
                }
              } else {
                setLedger(EMPTY_LEDGER);
              }

              setUser(profile);
              saveAuthenticatedUserToStorage(profile);
              showToast('success', `Welcome back, ${profile.fullName}`);
              return { ok: true };
            }
          } catch {
            return {
              ok: false,
              error:
                'Unable to reach Pennywise servers. Please check your internet connection and try again.',
            };
          }
        }
      }

      return {
        ok: false,
        error: 'Invalid email or password. Please verify your credentials.',
      };
    },
    [persistLedger, showToast]
  );

  const signUp = useCallback(
    async (
      fullName: string,
      email: string,
      password: string,
      currency: string = 'INR'
    ): Promise<{ ok: boolean; error?: string; requiresConfirmation?: boolean }> => {
      const cleanName = fullName.trim();
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanName) return { ok: false, error: 'Please enter your name.' };
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return { ok: false, error: 'Please enter a valid email address.' };
      }
      if (password.length < 8) {
        return { ok: false, error: 'Password must be at least 8 characters.' };
      }

      authEpochRef.current += 1;
      isSigningOutRef.current = false;
      setAuthTransition((prev) => (prev === 'signing_out' ? null : prev));

      // 1. Call dedicated server signup endpoint to create auth user and insert into public.profiles
      try {
        const res = await apiFetch('/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: cleanName,
            email: cleanEmail,
            password,
            currency,
          }),
        });

        const json = await res.json();

        if (!res.ok || !json.success) {
          return {
            ok: false,
            error: json.error || 'Failed to create your account in Supabase.',
          };
        }

        // 2. Automatically log in via server login endpoint to establish session cookies
        const loginRes = await apiFetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmail,
            password,
          }),
        });

        if (loginRes.ok) {
          const loginData = await loginRes.json();
          if (loginData.success && loginData.user) {
            if (isSupabaseConfigured()) {
              const supabase = createClient();
              if (supabase) {
                await supabase.auth.signInWithPassword({
                  email: cleanEmail,
                  password,
                }).catch(() => {});
              }
            }

            const profile: UserProfile = {
              id: loginData.user.id,
              email: cleanEmail,
              fullName: cleanName,
              currency,
              createdAt: new Date().toISOString(),
            };
            setUser(profile);
            localStorage.removeItem(AUTH_SIGNED_OUT_FLAG_KEY);
            localStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(profile));

            const lRes = await apiFetch('/api/ledger');
            if (lRes.ok) {
              const lJson = await lRes.json();
              if (lJson.success && lJson.data) {
                persistLedger(profile.id, lJson.data.ledger);
              } else {
                persistLedger(profile.id, EMPTY_LEDGER);
              }
            } else {
              persistLedger(profile.id, EMPTY_LEDGER);
            }

            showToast('success', 'Account created! Welcome to Pennywise.');
            return { ok: true, requiresConfirmation: false };
          }
        }

        return {
          ok: true,
          requiresConfirmation: Boolean(json.requiresConfirmation),
        };
      } catch (apiErr: any) {
        return {
          ok: false,
          error: apiErr?.message || 'Network error connecting to signup service.',
        };
      }
    },
    [persistLedger, showToast]
  );

  const signOut = useCallback(async () => {
    const isNative = isCapacitorNative();

    await executeSignOut({
      isSigningOut: () => isSigningOutRef.current,
      setSigningOut: (active) => {
        isSigningOutRef.current = active;
        if (active) {
          setAuthTransition('signing_out');
        } else {
          // Ensure overlay never remains stuck even if already on /login or navigation completed synchronously
          setTimeout(() => {
            setAuthTransition((prev) => (prev === 'signing_out' ? null : prev));
          }, 300);
        }
      },
      advanceEpoch: () => {
        authEpochRef.current += 1;
        return authEpochRef.current;
      },
      getEpoch: () => authEpochRef.current,
      isNative,
      isOffline: () =>
        typeof navigator !== 'undefined' && navigator.onLine === false,
      remoteTimeoutMs: 1200,
      getSupabaseClient: () => (isSupabaseConfigured() ? createClient() : null),
      performRemoteWebLogout: async (signal) => {
        await apiFetch('/api/auth/logout', {
          method: 'POST',
          signal,
        });
      },
      onClearLocalState: () => {
        revokeWebByokSessionOnSignOut(user?.id);
        setAiConversations([]);
        setActiveAiConversationId(null);
        setIsSettingsOpen(false);
        setGeminiByokStatus('not_configured');
        setIsAddExpenseSheetOpen(false);
        setActiveAddMode(null);
        setInitialTransactionType('expense');
        setTransactionFilters({
          month: 'all',
          category: 'all',
          accountId: 'all',
          search: '',
        });
        setUser(null);
        setLedger(EMPTY_LEDGER);
        setActiveTabState('home');
      },
      onNavigateToLogin: () => {
        if (typeof window === 'undefined') return;
        if (isNative) {
          router.replace('/login');
        } else {
          window.location.replace('/login');
        }
      },
    });
  }, [router]);

  const sendPasswordResetEmail = useCallback(
    async (email: string): Promise<{ ok: boolean; error?: string }> => {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail) {
        return { ok: false, error: 'Please enter your email address.' };
      }

      if (isSupabaseConfigured()) {
        const supabase = createClient();
        if (supabase) {
          const origin = getAppOrigin();
          const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
            redirectTo: `${origin}/auth/callback?type=recovery`,
          });
          if (error) {
            return { ok: false, error: error.message };
          }
          showToast('success', 'Reset instructions sent to your email');
          return { ok: true };
        }
      }

      showToast('info', 'Password reset instructions sent');
      return { ok: true };
    },
    [showToast]
  );

  const updatePassword = useCallback(
    async (password: string): Promise<{ ok: boolean; error?: string }> => {
      if (!password || password.length < 8) {
        return { ok: false, error: 'Password must be at least 8 characters.' };
      }

      if (isSupabaseConfigured()) {
        const supabase = createClient();
        if (supabase) {
          const { error } = await supabase.auth.updateUser({
            password,
          });
          if (error) {
            return { ok: false, error: error.message };
          }
          showToast('success', 'Password updated successfully');
          return { ok: true };
        }
      }

      showToast('success', 'Password updated successfully');
      return { ok: true };
    },
    [showToast]
  );

  const updateProfile = useCallback(
    async (updates: { fullName?: string; currency?: string }) => {
      if (!user) return;
      const nextFullName = updates.fullName?.trim() || user.fullName;
      const nextCurrency = updates.currency || user.currency;

      try {
        const res = await apiFetch('/api/profile', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: nextFullName,
            currency: nextCurrency,
          }),
        });

        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to update profile preferences';
          showToast('error', err);
          return;
        }

        const updated: UserProfile = {
          ...user,
          fullName: json.data?.fullName || nextFullName,
          currency: json.data?.currency || nextCurrency,
        };
        setUser(updated);
        saveAuthenticatedUserToStorage(updated);
        showToast('success', 'Profile preferences updated');
      } catch (e: any) {
        console.warn('Failed to persist profile to server:', e);
        showToast(
          'error',
          'You appear to be offline. Profile changes require an internet connection.'
        );
      }
    },
    [user, showToast]
  );

  // Module 4: Account Management
  const createAccount = useCallback(
    async (input: {
      name: string;
      accountType: AccountType;
      openingBalance: number;
      monthlyIncome?: number;
      icon: string;
      description?: string;
    }) => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      const trimmedName = input.name.trim();
      if (!trimmedName) return { ok: false, error: 'Account name is required.' };
      if (isNaN(input.openingBalance) || input.openingBalance < 0) {
        return { ok: false, error: 'Opening balance must be 0 or greater.' };
      }

      const duplicate = ledger.accounts.some(
        (a) => a.name.toLowerCase() === trimmedName.toLowerCase()
      );
      if (duplicate) {
        return { ok: false, error: `An account named "${trimmedName}" already exists.` };
      }

      const parsedMonthlyIncome =
        input.monthlyIncome !== undefined && !isNaN(input.monthlyIncome)
          ? roundMoney(Math.max(0, input.monthlyIncome))
          : undefined;

      try {
        const res = await apiFetch('/api/accounts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: trimmedName,
            accountType: input.accountType,
            openingBalance: roundMoney(input.openingBalance),
            monthlyIncome: parsedMonthlyIncome,
            icon: input.icon || 'Landmark',
            description: input.description?.trim(),
          }),
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to create account';
          showToast('error', err);
          return { ok: false, error: err };
        }

        const newAcc: Account = json.data;
        persistLedger(user.id, {
          ...ledger,
          accounts: [...ledger.accounts, newAcc],
        });

        showToast('success', `${trimmedName} created`);
        return { ok: true, account: newAcc };
      } catch (err: any) {
        const msg = err.message || 'Network error creating account';
        showToast('error', msg);
        return { ok: false, error: msg };
      }
    },
    [user, ledger, persistLedger, showToast]
  );

  const updateAccount = useCallback(
    async (
      id: string,
      updates: {
        name: string;
        accountType: AccountType;
        openingBalance: number;
        icon: string;
        description?: string;
      }
    ) => {
      if (!user) return { ok: false, error: 'Not signed in.' };
      const trimmedName = updates.name.trim();
      if (!trimmedName) return { ok: false, error: 'Account name is required.' };
      if (isNaN(updates.openingBalance) || updates.openingBalance < 0) {
        return { ok: false, error: 'Opening balance must be 0 or greater.' };
      }

      try {
        const res = await apiFetch(`/api/accounts/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: trimmedName,
            accountType: updates.accountType,
            openingBalance: roundMoney(updates.openingBalance),
            icon: updates.icon || 'Landmark',
            description: updates.description?.trim(),
          }),
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to update account';
          showToast('error', err);
          return { ok: false, error: err };
        }

        const updatedAccount: Account = json.data;
        persistLedger(user.id, {
          ...ledger,
          accounts: ledger.accounts.map((a) => (a.id === id ? updatedAccount : a)),
        });

        showToast('success', `${trimmedName} updated`);
        return { ok: true, account: updatedAccount };
      } catch (err: any) {
        const msg = err.message || 'Error updating account';
        showToast('error', msg);
        return { ok: false, error: msg };
      }
    },
    [user, ledger, persistLedger, showToast]
  );

  const deleteAccount = useCallback(
    async (id: string) => {
      if (!user) return { ok: false, error: 'Not signed in.' };

      const safety = canSafelyDeleteAccount(
        id,
        ledger.transactions,
        ledger.contributions,
        ledger.transfers
      );
      if (!safety.allowed) {
        showToast('error', 'Cannot delete account', safety.reason);
        return { ok: false, error: safety.reason };
      }

      const hasRecurring = ledger.recurringRules.some((r) => r.sourceAccountId === id);
      if (hasRecurring) {
        const msg =
          'This account is linked to an automated savings contribution rule. Remove or reassign that rule first.';
        showToast('error', 'Cannot delete account', msg);
        return { ok: false, error: msg };
      }

      try {
        const res = await apiFetch(`/api/accounts/${id}`, {
          method: 'DELETE',
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to delete account';
          showToast('error', err);
          return { ok: false, error: err };
        }

        persistLedger(user.id, {
          ...ledger,
          accounts: ledger.accounts.filter((a) => a.id !== id),
        });

        showToast('info', 'Account deleted');
        return { ok: true };
      } catch (err: any) {
        const msg = err.message || 'Error deleting account';
        showToast('error', msg);
        return { ok: false, error: msg };
      }
    },
    [user, ledger, persistLedger, showToast]
  );

  const transferBetweenAccounts = useCallback(
    async (input: {
      sourceAccountId: string;
      destinationAccountId: string;
      amount: number;
      transferDate: string;
      description?: string;
      idempotencyKey?: string;
    }) => {
      if (!user) return { ok: false, error: 'Please sign in first.' };

      const validation = validateTransferInput({
        userId: user.id,
        sourceAccountId: input.sourceAccountId,
        destinationAccountId: input.destinationAccountId,
        amount: input.amount,
        transferDate: input.transferDate,
        accounts: ledger.accounts,
        defaultCurrency: user.currency || 'INR',
      });

      if (!validation.valid) {
        return { ok: false, error: validation.error };
      }

      const sourceAcc = ledger.accounts.find((a) => a.id === input.sourceAccountId)!;
      const destAcc = ledger.accounts.find((a) => a.id === input.destinationAccountId)!;
      const cleanAmount = roundMoney(input.amount);

      try {
        const res = await apiFetch('/api/transfers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceAccountId: input.sourceAccountId,
            destinationAccountId: input.destinationAccountId,
            amount: cleanAmount,
            transferDate: input.transferDate,
            description: input.description?.trim() || undefined,
            currency: user.currency || 'INR',
            idempotencyKey: input.idempotencyKey,
          }),
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to execute account transfer';
          showToast('error', err);
          return { ok: false, error: err };
        }

        const newTransfer: AccountTransfer = json.data;
        const alreadyExists = ledger.transfers.some((t) => t.id === newTransfer.id);
        const nextTransfers = alreadyExists
          ? ledger.transfers
          : [newTransfer, ...ledger.transfers].sort(
              (a, b) =>
                b.transferDate.localeCompare(a.transferDate) ||
                b.createdAt.localeCompare(a.createdAt)
            );

        persistLedger(user.id, {
          ...ledger,
          transfers: nextTransfers,
        });

        showToast(
          'success',
          'Transfer completed',
          `${sourceAcc.name} → ${destAcc.name}`
        );
        return { ok: true, transfer: newTransfer };
      } catch (err: any) {
        const msg = err.message || 'Network error executing transfer';
        showToast('error', msg);
        return { ok: false, error: msg };
      }
    },
    [user, ledger, persistLedger, showToast]
  );

  const reverseTransfer = useCallback(
    async (transferId: string) => {
      if (!user) return { ok: false, error: 'Not signed in.' };
      const target = ledger.transfers.find((t) => t.id === transferId);
      if (!target) return { ok: false, error: 'Transfer record not found.' };

      try {
        const res = await apiFetch(`/api/transfers/${transferId}`, {
          method: 'DELETE',
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to reverse transfer';
          showToast('error', err);
          return { ok: false, error: err };
        }

        persistLedger(user.id, {
          ...ledger,
          transfers: ledger.transfers.filter((t) => t.id !== transferId),
        });

        showToast('info', 'Transfer reversed & account balances restored');
        return { ok: true };
      } catch (err: any) {
        const msg = err.message || 'Error reversing transfer';
        showToast('error', msg);
        return { ok: false, error: msg };
      }
    },
    [user, ledger, persistLedger, showToast]
  );

  // Module 1 & 2: Transactions & Receipts
  const isReceiptHashDuplicate = useCallback(
    (hash: string) => {
      if (!hash) return false;
      return ledger.receipts.some((r) => r.receiptHash === hash);
    },
    [ledger.receipts]
  );

  const addTransaction = useCallback(
    async (input: {
      accountId: string;
      title: string;
      amount: number;
      transactionType: TransactionType;
      category: TransactionCategoryName;
      transactionDate: string;
      taxAmount?: number;
      notes?: string;
      receipt?: {
        merchantName: string;
        receiptDate: string;
        totalAmount: number;
        taxAmount?: number;
        suggestedCategory: ExpenseCategoryName;
        receiptHash: string;
        rawOcrText?: string;
        items: ReceiptItemInput[];
      };
    }) => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      if (!input.accountId) {
        return {
          ok: false,
          error: 'Please select an account. Every transaction must be linked to an account.',
        };
      }

      const targetAccount = ledger.accounts.find((a) => a.id === input.accountId);
      if (!targetAccount) {
        return { ok: false, error: 'Selected account was not found.' };
      }

      const cleanTitle = input.title.trim();
      if (!cleanTitle) {
        return { ok: false, error: 'Please enter a merchant or expense title.' };
      }

      const cleanAmount = roundMoney(input.amount);
      if (cleanAmount <= 0) {
        return { ok: false, error: 'Amount must be greater than zero.' };
      }

      if (input.receipt && isReceiptHashDuplicate(input.receipt.receiptHash)) {
        return {
          ok: false,
          error: 'This receipt has already been recorded. Duplicate receipt prevented.',
        };
      }

      try {
        const res = await apiFetch('/api/transactions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accountId: input.accountId,
            title: cleanTitle,
            amount: cleanAmount,
            transactionType: input.transactionType,
            category: input.category,
            transactionDate: input.transactionDate,
            taxAmount: input.taxAmount,
            notes: input.notes?.trim(),
            receipt: input.receipt,
          }),
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to record transaction';
          showToast('error', err);
          return { ok: false, error: err };
        }

        const newTx: Transaction = json.data;
        const updatedAcc = json.updatedAccount;

        let nextReceipts = ledger.receipts;
        if (input.receipt && newTx.receiptId) {
          const newReceipt: ReceiptRecord = {
            id: newTx.receiptId,
            userId: user.id,
            merchantName: input.receipt.merchantName,
            receiptDate: input.receipt.receiptDate,
            totalAmount: roundMoney(input.receipt.totalAmount),
            taxAmount:
              input.receipt.taxAmount !== undefined
                ? roundMoney(input.receipt.taxAmount)
                : undefined,
            suggestedCategory: input.receipt.suggestedCategory,
            receiptHash: input.receipt.receiptHash,
            rawOcrText: input.receipt.rawOcrText,
            items: input.receipt.items,
            createdAt: newTx.createdAt,
          };
          nextReceipts = [newReceipt, ...ledger.receipts];
        }

        const nextAccounts = updatedAcc
          ? ledger.accounts.map((a) =>
              a.id === updatedAcc.id ? { ...a, currentBalance: updatedAcc.currentBalance } : a
            )
          : ledger.accounts;

        const nextTransactions = [newTx, ...ledger.transactions].sort(
          (a, b) =>
            b.transactionDate.localeCompare(a.transactionDate) ||
            b.createdAt.localeCompare(a.createdAt)
        );

        persistLedger(user.id, {
          ...ledger,
          accounts: nextAccounts,
          receipts: nextReceipts,
          transactions: nextTransactions,
        });

        const txMonth = input.transactionDate.slice(0, 7);
        if (txMonth) {
          setSelectedMonth(txMonth);
        }

        showToast(
          'success',
          input.transactionType === 'expense' ? 'Expense recorded' : 'Income credited',
          `${cleanTitle} · ${targetAccount.name}`
        );
        return { ok: true, transaction: newTx };
      } catch (err: any) {
        const msg = err.message || 'Error recording transaction';
        showToast('error', msg);
        return { ok: false, error: msg };
      }
    },
    [user, ledger, isReceiptHashDuplicate, persistLedger, showToast]
  );

  const updateTransaction = useCallback(
    async (
      id: string,
      updates: {
        accountId: string;
        title: string;
        amount: number;
        transactionType: TransactionType;
        category: TransactionCategoryName;
        transactionDate: string;
        taxAmount?: number;
        notes?: string;
        receiptItems?: ReceiptItemInput[];
      }
    ) => {
      if (!user) return { ok: false, error: 'Not signed in.' };
      if (!updates.accountId) return { ok: false, error: 'Account is required.' };
      const cleanTitle = updates.title.trim();
      if (!cleanTitle) return { ok: false, error: 'Title is required.' };
      const cleanAmount = roundMoney(updates.amount);
      if (cleanAmount <= 0) return { ok: false, error: 'Amount must be greater than zero.' };

      try {
        const res = await apiFetch(`/api/transactions/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accountId: updates.accountId,
            title: cleanTitle,
            amount: cleanAmount,
            category: updates.category,
            transactionDate: updates.transactionDate,
            taxAmount: updates.taxAmount,
            notes: updates.notes,
          }),
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to update transaction';
          showToast('error', err);
          return { ok: false, error: err };
        }

        const updatedTx: Transaction = json.data;
        const updatedAcc = json.updatedAccount;

        const nextAccounts = updatedAcc
          ? ledger.accounts.map((a) =>
              a.id === updatedAcc.id ? { ...a, currentBalance: updatedAcc.currentBalance } : a
            )
          : ledger.accounts;

        const nextTransactions = ledger.transactions
          .map((tx) => (tx.id === id ? updatedTx : tx))
          .sort(
            (a, b) =>
              b.transactionDate.localeCompare(a.transactionDate) ||
              b.createdAt.localeCompare(a.createdAt)
          );

        persistLedger(user.id, {
          ...ledger,
          accounts: nextAccounts,
          transactions: nextTransactions,
        });

        showToast('success', 'Transaction updated');
        return { ok: true, transaction: updatedTx };
      } catch (err: any) {
        const msg = err.message || 'Error updating transaction';
        showToast('error', msg);
        return { ok: false, error: msg };
      }
    },
    [user, ledger, persistLedger, showToast]
  );

  const deleteTransaction = useCallback(
    async (id: string) => {
      if (!user) return { ok: false, error: 'Not signed in.' };
      const target = ledger.transactions.find((t) => t.id === id);
      if (!target) return { ok: false, error: 'Transaction not found.' };

      try {
        const res = await apiFetch(`/api/transactions/${id}`, {
          method: 'DELETE',
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to delete transaction';
          showToast('error', err);
          return { ok: false, error: err };
        }

        const updatedAcc = json.updatedAccount;
        const nextAccounts = updatedAcc
          ? ledger.accounts.map((a) =>
              a.id === updatedAcc.id ? { ...a, currentBalance: updatedAcc.currentBalance } : a
            )
          : ledger.accounts;

        persistLedger(user.id, {
          ...ledger,
          accounts: nextAccounts,
          transactions: ledger.transactions.filter((t) => t.id !== id),
          receipts: target.receiptId
            ? ledger.receipts.filter((r) => r.id !== target.receiptId)
            : ledger.receipts,
        });

        showToast('info', 'Transaction deleted & balance restored');
        return { ok: true };
      } catch (err: any) {
        const msg = err.message || 'Error deleting transaction';
        showToast('error', msg);
        return { ok: false, error: msg };
      }
    },
    [user, ledger, persistLedger, showToast]
  );

  // Module 3: Savings Goals & Contributions
  const createGoal = useCallback(
    async (input: {
      name: string;
      targetAmount: number;
      targetDate?: string;
      icon: string;
      initialContribution?: number;
      sourceAccountId?: string;
    }) => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      const cleanName = input.name.trim();
      if (!cleanName) return { ok: false, error: 'Goal name is required.' };
      const targetAmt = roundMoney(input.targetAmount);
      if (targetAmt <= 0) return { ok: false, error: 'Target amount must be greater than zero.' };

      const initContrib = roundMoney(input.initialContribution || 0);
      if (initContrib > 0) {
        if (!input.sourceAccountId) {
          return {
            ok: false,
            error: 'Please select a source account for your initial contribution.',
          };
        }
        const sourceAcc = ledger.accounts.find((a) => a.id === input.sourceAccountId);
        if (!sourceAcc) {
          return { ok: false, error: 'Selected source account was not found.' };
        }
        if (sourceAcc.currentBalance < initContrib) {
          return {
            ok: false,
            error: `Insufficient available funds in ${sourceAcc.name} for the initial contribution.`,
          };
        }
      }

      try {
        const res = await apiFetch('/api/goals', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: cleanName,
            targetAmount: targetAmt,
            targetDate: input.targetDate,
            icon: input.icon || 'smartphone',
            initialContribution: initContrib,
            initialSourceAccountId: input.sourceAccountId,
          }),
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to create savings goal';
          showToast('error', err);
          return { ok: false, error: err };
        }

        const newGoal: SavingsGoal = json.data;
        const contribRecord = json.contribution;
        const updatedAcc = json.updatedAccount;

        const nextAccounts = updatedAcc
          ? ledger.accounts.map((a) =>
              a.id === updatedAcc.id ? { ...a, currentBalance: updatedAcc.currentBalance } : a
            )
          : ledger.accounts;

        const nextContributions = contribRecord
          ? [contribRecord, ...ledger.contributions]
          : ledger.contributions;

        persistLedger(user.id, {
          ...ledger,
          accounts: nextAccounts,
          goals: [...ledger.goals, newGoal],
          contributions: nextContributions,
        });

        showToast('success', `Goal "${cleanName}" created`);
        return { ok: true, goal: newGoal };
      } catch (err: any) {
        const msg = err.message || 'Error creating goal';
        showToast('error', msg);
        return { ok: false, error: msg };
      }
    },
    [user, ledger, persistLedger, showToast]
  );

  const updateGoal = useCallback(
    async (
      id: string,
      updates: {
        name: string;
        targetAmount: number;
        targetDate?: string;
        icon: string;
      }
    ) => {
      if (!user) return { ok: false, error: 'Not signed in.' };
      const cleanName = updates.name.trim();
      if (!cleanName) return { ok: false, error: 'Goal name is required.' };
      const targetAmt = roundMoney(updates.targetAmount);
      if (targetAmt <= 0) return { ok: false, error: 'Target amount must be greater than zero.' };

      try {
        const res = await apiFetch(`/api/goals/${id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: cleanName,
            targetAmount: targetAmt,
            targetDate: updates.targetDate,
            icon: updates.icon || 'smartphone',
          }),
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to update goal';
          showToast('error', err);
          return { ok: false, error: err };
        }

        const updatedGoal: SavingsGoal = json.data;
        persistLedger(user.id, {
          ...ledger,
          goals: ledger.goals.map((g) => (g.id === id ? updatedGoal : g)),
        });

        showToast('success', 'Savings goal updated');
        return { ok: true, goal: updatedGoal };
      } catch (err: any) {
        const msg = err.message || 'Error updating goal';
        showToast('error', msg);
        return { ok: false, error: msg };
      }
    },
    [user, ledger, persistLedger, showToast]
  );

  const deleteGoal = useCallback(
    async (id: string) => {
      if (!user) return { ok: false, error: 'Not signed in.' };

      try {
        const res = await apiFetch(`/api/goals/${id}`, {
          method: 'DELETE',
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to delete goal';
          showToast('error', err);
          return { ok: false, error: err };
        }

        const updatedAccountsList: Array<{ id: string; currentBalance: number }> =
          json.updatedAccounts || [];

        const nextAccounts = ledger.accounts.map((a) => {
          const matched = updatedAccountsList.find((u) => u.id === a.id);
          return matched ? { ...a, currentBalance: matched.currentBalance } : a;
        });

        persistLedger(user.id, {
          ...ledger,
          accounts: nextAccounts,
          goals: ledger.goals.filter((g) => g.id !== id),
          contributions: ledger.contributions.filter((c) => c.goalId !== id),
          recurringRules: ledger.recurringRules.filter((r) => r.goalId !== id),
        });

        showToast('info', 'Goal removed & allocated funds returned to accounts');
        return { ok: true };
      } catch (err: any) {
        const msg = err.message || 'Error deleting goal';
        showToast('error', msg);
        return { ok: false, error: msg };
      }
    },
    [user, ledger, persistLedger, showToast]
  );

  const contributeToGoal = useCallback(
    async (input: {
      goalId: string;
      sourceAccountId: string;
      amount: number;
      contributionDate?: string;
      notes?: string;
    }) => {
      if (!user) return { ok: false, error: 'Please sign in first.' };
      const goal = ledger.goals.find((g) => g.id === input.goalId);
      if (!goal) return { ok: false, error: 'Savings goal not found.' };

      const account = ledger.accounts.find((a) => a.id === input.sourceAccountId);
      if (!account) return { ok: false, error: 'Please select a valid source account.' };

      const amt = roundMoney(input.amount);
      if (amt <= 0) return { ok: false, error: 'Contribution amount must be greater than zero.' };

      if (account.currentBalance < amt) {
        return {
          ok: false,
          error: `Insufficient available balance in ${account.name} (Available: ${account.currentBalance}).`,
        };
      }

      try {
        const res = await apiFetch('/api/goals/contributions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            goalId: input.goalId,
            sourceAccountId: input.sourceAccountId,
            amount: amt,
            contributionDate: input.contributionDate,
            notes: input.notes?.trim(),
          }),
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to record contribution';
          showToast('error', err);
          return { ok: false, error: err };
        }

        const newContrib: GoalContribution = json.data;
        const updatedAcc = json.updatedAccount;
        const updatedGoal = json.updatedGoal;

        const nextAccounts = updatedAcc
          ? ledger.accounts.map((a) =>
              a.id === updatedAcc.id ? { ...a, currentBalance: updatedAcc.currentBalance } : a
            )
          : ledger.accounts;

        const nextGoals = updatedGoal
          ? ledger.goals.map((g) => (g.id === updatedGoal.id ? updatedGoal : g))
          : ledger.goals;

        persistLedger(user.id, {
          ...ledger,
          accounts: nextAccounts,
          goals: nextGoals,
          contributions: [newContrib, ...ledger.contributions],
        });

        showToast('success', `Allocated to ${goal.name}`, `From ${account.name}`);
        return { ok: true };
      } catch (err: any) {
        const msg = err.message || 'Error recording contribution';
        showToast('error', msg);
        return { ok: false, error: msg };
      }
    },
    [user, ledger, persistLedger, showToast]
  );

  const saveRecurringContribution = useCallback(
    async (input: {
      goalId: string;
      sourceAccountId: string;
      amount: number;
      frequency: RecurringFrequency;
      startDate: string;
      isEnabled: boolean;
    }) => {
      if (!user) return { ok: false, error: 'Not signed in.' };
      if (!input.sourceAccountId) {
        return { ok: false, error: 'Please select a source account.' };
      }
      const amt = roundMoney(input.amount);
      if (amt <= 0) {
        return { ok: false, error: 'Contribution amount must be greater than zero.' };
      }

      try {
        const res = await apiFetch('/api/goals/recurring', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            goalId: input.goalId,
            sourceAccountId: input.sourceAccountId,
            amount: amt,
            frequency: input.frequency,
            startDate: input.startDate,
            isEnabled: input.isEnabled,
          }),
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to save recurring schedule';
          showToast('error', err);
          return { ok: false, error: err };
        }

        const savedRule: RecurringContribution = json.data;
        const otherRules = ledger.recurringRules.filter((r) => r.goalId !== input.goalId);

        persistLedger(user.id, {
          ...ledger,
          recurringRules: [...otherRules, savedRule],
        });

        showToast(
          'success',
          input.isEnabled
            ? 'Automated savings allocation enabled'
            : 'Automated savings allocation paused'
        );
        return { ok: true, rule: savedRule };
      } catch (err: any) {
        const msg = err.message || 'Error saving recurring schedule';
        showToast('error', msg);
        return { ok: false, error: msg };
      }
    },
    [user, ledger, persistLedger, showToast]
  );

  const toggleRecurringContribution = useCallback(
    async (ruleId: string, isEnabled: boolean) => {
      if (!user) return { ok: false, error: 'Not signed in.' };
      const rule = ledger.recurringRules.find((r) => r.id === ruleId);
      if (!rule) return { ok: false, error: 'Recurring rule not found.' };

      try {
        const res = await apiFetch('/api/goals/recurring', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            goalId: rule.goalId,
            sourceAccountId: rule.sourceAccountId,
            amount: rule.amount,
            frequency: rule.frequency,
            startDate: rule.startDate,
            isEnabled,
          }),
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to toggle recurring schedule';
          showToast('error', err);
          return { ok: false, error: err };
        }

        persistLedger(user.id, {
          ...ledger,
          recurringRules: ledger.recurringRules.map((r) =>
            r.id === ruleId ? { ...r, isEnabled, updatedAt: new Date().toISOString() } : r
          ),
        });

        showToast(
          'info',
          isEnabled ? 'Recurring contribution enabled' : 'Recurring contribution paused'
        );
        return { ok: true };
      } catch (err: any) {
        const msg = err.message || 'Error toggling recurring rule';
        showToast('error', msg);
        return { ok: false, error: msg };
      }
    },
    [user, ledger, persistLedger, showToast]
  );

  const deleteRecurringContribution = useCallback(
    async (ruleId: string) => {
      if (!user) return { ok: false, error: 'Not signed in.' };

      try {
        const res = await apiFetch(`/api/goals/recurring?id=${ruleId}`, {
          method: 'DELETE',
        });

        const json = await res.json();
        if (!res.ok || !json.success) {
          const err = json.error || 'Failed to delete schedule';
          showToast('error', err);
          return { ok: false, error: err };
        }

        persistLedger(user.id, {
          ...ledger,
          recurringRules: ledger.recurringRules.filter((r) => r.id !== ruleId),
        });

        showToast('info', 'Automated contribution rule removed');
        return { ok: true };
      } catch (err: any) {
        const msg = err.message || 'Error deleting recurring schedule';
        showToast('error', msg);
        return { ok: false, error: msg };
      }
    },
    [user, ledger, persistLedger, showToast]
  );

  const processDueRecurringContributions = useCallback(async () => {
    if (!user) return { processedCount: 0 };
    const today = new Date().toISOString().slice(0, 10);

    let workingAccounts = [...ledger.accounts];
    let workingGoals = [...ledger.goals];
    const workingContributions = [...ledger.contributions];
    const workingRules = [...ledger.recurringRules];
    let processedCount = 0;

    for (let i = 0; i < workingRules.length; i++) {
      const rule = { ...workingRules[i] };
      if (!rule.isEnabled) continue;

      let safetyCounter = 0;
      while (rule.nextRunDate <= today && safetyCounter < 12) {
        safetyCounter++;
        const periodKey = getPeriodKeyForDate(rule.nextRunDate, rule.frequency);
        const alreadyExecuted = workingContributions.some(
          (c) => c.recurringRuleId === rule.id && c.periodKey === periodKey
        );

        if (alreadyExecuted) {
          rule.nextRunDate = advanceDateByFrequency(rule.nextRunDate, rule.frequency);
          continue;
        }

        const synced = synchronizeBalances(
          workingAccounts,
          ledger.transactions,
          workingGoals,
          workingContributions,
          ledger.transfers
        );
        workingAccounts = synced.accounts;
        workingGoals = synced.goals;

        const sourceAcc = workingAccounts.find((a) => a.id === rule.sourceAccountId);
        const targetGoal = workingGoals.find((g) => g.id === rule.goalId);

        if (!sourceAcc || !targetGoal) break;

        const remainingGoal = roundMoney(targetGoal.targetAmount - targetGoal.savedAmount);
        if (remainingGoal <= 0) {
          rule.isEnabled = false;
          break;
        }

        const actualAllocation = Math.min(rule.amount, remainingGoal);
        if (sourceAcc.currentBalance < actualAllocation) {
          break;
        }

        const newContrib: GoalContribution = {
          id: generateId('contrib'),
          userId: user.id,
          goalId: rule.goalId,
          sourceAccountId: rule.sourceAccountId,
          recurringRuleId: rule.id,
          periodKey,
          amount: actualAllocation,
          contributionDate: rule.nextRunDate,
          notes: `Automated ${rule.frequency} allocation`,
          createdAt: new Date().toISOString(),
        };

        workingContributions.unshift(newContrib);
        rule.lastProcessedDate = rule.nextRunDate;
        rule.nextRunDate = advanceDateByFrequency(rule.nextRunDate, rule.frequency);
        rule.updatedAt = new Date().toISOString();
        processedCount++;
      }

      workingRules[i] = rule;
    }

    if (processedCount > 0) {
      persistLedger(user.id, {
        ...ledger,
        contributions: workingContributions,
        recurringRules: workingRules,
      });
      showToast(
        'success',
        `Processed ${processedCount} scheduled savings allocation(s)`
      );
    }

    return { processedCount };
  }, [user, ledger, persistLedger, showToast]);

  useEffect(() => {
    if (!user || ledger.recurringRules.length === 0) return;
    const today = new Date().toISOString().slice(0, 10);
    const hasDue = ledger.recurringRules.some(
      (r) => r.isEnabled && r.nextRunDate <= today
    );
    if (hasDue) {
      processDueRecurringContributions();
    }
  }, [user, ledger.recurringRules, processDueRecurringContributions]);

  // ---------------------------------------------------------------------------
  // MODULE 5: RECURRING EXPENSES & SUBSCRIPTIONS
  // ---------------------------------------------------------------------------
  const getRecurringOccurrencesInRange = useCallback(
    (
      rangeStart: string,
      rangeEnd: string,
      today: string = getLocalTodayDateString()
    ): DerivedRecurringOccurrence[] => {
      return deriveOccurrencesInRange({
        schedules: ledger.recurringSchedules,
        persistedOccurrences: ledger.recurringOccurrences,
        rangeStart,
        rangeEnd,
        today,
      });
    },
    [ledger.recurringSchedules, ledger.recurringOccurrences]
  );

  const createRecurringSchedule = useCallback(
    async (input: {
      name: string;
      amount: number;
      category: ExpenseCategoryName;
      accountId: string;
      frequency: RecurringExpenseFrequency;
      kind?: RecurringPaymentKind;
      startDate: string;
      endDate?: string;
      notes?: string;
    }): Promise<{
      ok: boolean;
      error?: string;
      schedule?: RecurringExpenseSchedule;
    }> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };

      const validation = validateRecurringScheduleInput(input);
      if (!validation.valid || !validation.normalized) {
        return { ok: false, error: validation.error };
      }

      const normalized = validation.normalized;
      const account = ledger.accounts.find((a) => a.id === normalized.accountId);
      if (!account) {
        return { ok: false, error: 'Selected account not found.' };
      }

      if (isSupabaseConnected) {
        try {
          const res = await apiFetch('/api/recurring', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(normalized),
          });
          const json = await res.json();
          if (!res.ok || !json.success || !json.data) {
            const msg = json.error || 'Failed to save recurring payment.';
            showToast('error', 'Could not create schedule', msg);
            return { ok: false, error: msg };
          }
          const created = json.data as RecurringExpenseSchedule;
          persistLedger(user.id, {
            ...ledger,
            recurringSchedules: [created, ...ledger.recurringSchedules],
          });
          showToast('success', 'Recurring schedule created', created.name);
          return { ok: true, schedule: created };
        } catch (err: any) {
          const msg =
            err?.message?.includes('fetch') || err?.name === 'TypeError'
              ? 'You appear to be offline. Connect to save recurring schedules.'
              : err?.message || 'Network error while creating recurring schedule.';
          showToast('error', 'Connection error', msg);
          return { ok: false, error: msg };
        }
      }

      const now = new Date().toISOString();
      const nextDueDate = computeNextDueDate(
        {
          startDate: normalized.startDate,
          endDate: normalized.endDate,
          frequency: normalized.frequency,
          status: 'active',
        },
        []
      );

      const newSchedule: RecurringExpenseSchedule = {
        id: generateId('rsched'),
        userId: user.id,
        accountId: normalized.accountId,
        name: normalized.name,
        amount: normalized.amount,
        category: normalized.category,
        frequency: normalized.frequency,
        kind: normalized.kind,
        startDate: normalized.startDate,
        endDate: normalized.endDate,
        nextDueDate: nextDueDate || undefined,
        status: 'active',
        notes: normalized.notes,
        createdAt: now,
        updatedAt: now,
      };

      persistLedger(user.id, {
        ...ledger,
        recurringSchedules: [newSchedule, ...ledger.recurringSchedules],
      });
      showToast('success', 'Recurring schedule created', newSchedule.name);
      return { ok: true, schedule: newSchedule };
    },
    [user, ledger, isSupabaseConnected, persistLedger, showToast]
  );

  const updateRecurringSchedule = useCallback(
    async (
      id: string,
      updates: {
        name?: string;
        amount?: number;
        category?: ExpenseCategoryName;
        accountId?: string;
        frequency?: RecurringExpenseFrequency;
        kind?: RecurringPaymentKind;
        startDate?: string;
        endDate?: string | null;
        notes?: string | null;
        status?: RecurringScheduleStatus;
      }
    ): Promise<{
      ok: boolean;
      error?: string;
      schedule?: RecurringExpenseSchedule;
    }> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };

      const existing = ledger.recurringSchedules.find((s) => s.id === id);
      if (!existing) {
        return { ok: false, error: 'Recurring schedule not found.' };
      }

      const mergedStatus = updates.status ?? existing.status;
      const mergedValidation = validateRecurringScheduleInput({
        name: updates.name !== undefined ? updates.name : existing.name,
        amount: updates.amount !== undefined ? updates.amount : existing.amount,
        category:
          updates.category !== undefined ? updates.category : existing.category,
        accountId:
          updates.accountId !== undefined
            ? updates.accountId
            : existing.accountId,
        frequency:
          updates.frequency !== undefined
            ? updates.frequency
            : existing.frequency,
        kind: updates.kind !== undefined ? updates.kind : existing.kind,
        startDate:
          updates.startDate !== undefined
            ? updates.startDate
            : existing.startDate,
        endDate:
          updates.endDate !== undefined ? updates.endDate : existing.endDate,
        notes: updates.notes !== undefined ? updates.notes : existing.notes,
      });

      if (!mergedValidation.valid || !mergedValidation.normalized) {
        return { ok: false, error: mergedValidation.error };
      }

      if (isSupabaseConnected) {
        try {
          const res = await apiFetch(`/api/recurring/${id}`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              ...mergedValidation.normalized,
              endDate: mergedValidation.normalized.endDate ?? null,
              notes: mergedValidation.normalized.notes ?? null,
              status: mergedStatus,
            }),
          });
          const json = await res.json();
          if (!res.ok || !json.success || !json.data) {
            const msg = json.error || 'Failed to update recurring schedule.';
            showToast('error', 'Update failed', msg);
            return { ok: false, error: msg };
          }
          const updated = json.data as RecurringExpenseSchedule;
          persistLedger(user.id, {
            ...ledger,
            recurringSchedules: ledger.recurringSchedules.map((s) =>
              s.id === id ? updated : s
            ),
          });
          showToast('success', 'Recurring schedule updated', updated.name);
          return { ok: true, schedule: updated };
        } catch (err: any) {
          const msg =
            err?.message?.includes('fetch') || err?.name === 'TypeError'
              ? 'You appear to be offline. Connect to update recurring schedules.'
              : err?.message || 'Network error while updating schedule.';
          showToast('error', 'Connection error', msg);
          return { ok: false, error: msg };
        }
      }

      const normalized = mergedValidation.normalized;
      const scheduleOccurrences = ledger.recurringOccurrences.filter(
        (o) => o.scheduleId === id
      );
      const recalculatedNextDue = computeNextDueDate(
        {
          startDate: normalized.startDate,
          endDate: normalized.endDate,
          frequency: normalized.frequency,
          status: mergedStatus,
        },
        scheduleOccurrences
      );

      const updated: RecurringExpenseSchedule = {
        ...existing,
        name: normalized.name,
        amount: normalized.amount,
        category: normalized.category,
        accountId: normalized.accountId,
        frequency: normalized.frequency,
        kind: normalized.kind,
        startDate: normalized.startDate,
        endDate: normalized.endDate,
        notes: normalized.notes,
        status: mergedStatus,
        nextDueDate: recalculatedNextDue || undefined,
        updatedAt: new Date().toISOString(),
      };

      persistLedger(user.id, {
        ...ledger,
        recurringSchedules: ledger.recurringSchedules.map((s) =>
          s.id === id ? updated : s
        ),
      });
      showToast('success', 'Recurring schedule updated', updated.name);
      return { ok: true, schedule: updated };
    },
    [user, ledger, isSupabaseConnected, persistLedger, showToast]
  );

  const setRecurringScheduleStatus = useCallback(
    async (
      id: string,
      status: RecurringScheduleStatus
    ): Promise<{ ok: boolean; error?: string }> => {
      const res = await updateRecurringSchedule(id, { status });
      return { ok: res.ok, error: res.error };
    },
    [updateRecurringSchedule]
  );

  const deleteRecurringSchedule = useCallback(
    async (id: string): Promise<{ ok: boolean; error?: string }> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };

      if (isSupabaseConnected) {
        try {
          const res = await apiFetch(`/api/recurring/${id}`, {
            method: 'DELETE',
          });
          const json = await res.json();
          if (!res.ok || !json.success) {
            const msg = json.error || 'Failed to delete recurring schedule.';
            showToast('error', 'Delete failed', msg);
            return { ok: false, error: msg };
          }
        } catch (err: any) {
          const msg =
            err?.message?.includes('fetch') || err?.name === 'TypeError'
              ? 'You appear to be offline. Connect to delete recurring schedules.'
              : err?.message || 'Network error while deleting schedule.';
          showToast('error', 'Connection error', msg);
          return { ok: false, error: msg };
        }
      }

      persistLedger(user.id, {
        ...ledger,
        recurringSchedules: ledger.recurringSchedules.filter((s) => s.id !== id),
        recurringOccurrences: ledger.recurringOccurrences.filter(
          (o) => o.scheduleId !== id
        ),
      });
      showToast('info', 'Recurring schedule deleted');
      return { ok: true };
    },
    [user, ledger, isSupabaseConnected, persistLedger, showToast]
  );

  const markRecurringOccurrencePaid = useCallback(
    async (
      scheduleId: string,
      input?: {
        scheduledDate?: string;
        paidDate?: string;
        amount?: number;
        accountId?: string;
        recordTransaction?: boolean;
        notes?: string;
      }
    ): Promise<{
      ok: boolean;
      error?: string;
      alreadyProcessed?: boolean;
      occurrence?: RecurringPaymentOccurrence;
    }> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };

      const schedule = ledger.recurringSchedules.find((s) => s.id === scheduleId);
      if (!schedule) {
        return { ok: false, error: 'Recurring schedule not found.' };
      }
      if (schedule.status === 'cancelled') {
        return {
          ok: false,
          error: 'Cancelled schedules cannot record new payments.',
        };
      }

      const scheduleOccurrences = ledger.recurringOccurrences.filter(
        (o) => o.scheduleId === scheduleId
      );
      const targetScheduledDate =
        input?.scheduledDate ||
        schedule.nextDueDate ||
        computeNextDueDate(schedule, scheduleOccurrences);

      if (!targetScheduledDate) {
        return {
          ok: false,
          error: 'No upcoming or due payment occurrence available.',
        };
      }

      const targetAccountId = input?.accountId || schedule.accountId;
      const effectiveAmount = roundMoney(input?.amount ?? schedule.amount);
      if (!Number.isFinite(effectiveAmount) || effectiveAmount <= 0) {
        return { ok: false, error: 'Payment amount must be greater than zero.' };
      }
      const recordTransaction = input?.recordTransaction !== false;
      const effectivePaidDate = input?.paidDate || getLocalTodayDateString();

      if (isSupabaseConnected) {
        try {
          const res = await apiFetch(`/api/recurring/${scheduleId}/occurrences`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'mark_paid',
              scheduledDate: targetScheduledDate,
              paidDate: effectivePaidDate,
              amount: effectiveAmount,
              accountId: targetAccountId,
              recordTransaction,
              notes: input?.notes,
            }),
          });
          const json = await res.json();
          if (!res.ok || !json.success || !json.data) {
            const msg = json.error || 'Failed to mark payment as paid.';
            showToast('error', 'Payment failed', msg);
            return { ok: false, error: msg };
          }

          const updatedSchedule = json.data.schedule as RecurringExpenseSchedule;
          const savedOccurrence = json.data
            .occurrence as RecurringPaymentOccurrence;
          const createdTx = json.data.transaction as Transaction | null;

          const nextTransactions =
            createdTx &&
            !ledger.transactions.some((t) => t.id === createdTx.id)
              ? [createdTx, ...ledger.transactions]
              : ledger.transactions;

          const nextOccurrences = [
            savedOccurrence,
            ...ledger.recurringOccurrences.filter(
              (o) => o.id !== savedOccurrence.id
            ),
          ];

          persistLedger(user.id, {
            ...ledger,
            transactions: nextTransactions,
            recurringSchedules: ledger.recurringSchedules.map((s) =>
              s.id === scheduleId ? updatedSchedule : s
            ),
            recurringOccurrences: nextOccurrences,
          });

          if (json.alreadyProcessed) {
            showToast('info', 'Payment already recorded', schedule.name);
          } else {
            showToast(
              'success',
              'Payment marked as paid',
              createdTx
                ? `${schedule.name} recorded in Transactions`
                : schedule.name
            );
          }

          return {
            ok: true,
            alreadyProcessed: Boolean(json.alreadyProcessed),
            occurrence: savedOccurrence,
          };
        } catch (err: any) {
          const msg =
            err?.message?.includes('fetch') || err?.name === 'TypeError'
              ? 'You appear to be offline. Connect to record this payment.'
              : err?.message || 'Network error while marking payment as paid.';
          showToast('error', 'Connection error', msg);
          return { ok: false, error: msg };
        }
      }

      // Offline/local-only demo mode fallback with identical idempotency guarantees
      const existingForDate = scheduleOccurrences.find(
        (o) => o.scheduledDate === targetScheduledDate
      );
      if (existingForDate?.status === 'completed') {
        showToast('info', 'Payment already recorded', schedule.name);
        return {
          ok: true,
          alreadyProcessed: true,
          occurrence: existingForDate,
        };
      }

      const nowIso = new Date().toISOString();
      let createdTx: Transaction | null = null;
      if (recordTransaction) {
        createdTx = {
          id: generateId('tx'),
          userId: user.id,
          accountId: targetAccountId,
          title: schedule.name,
          amount: effectiveAmount,
          transactionType: 'expense',
          category: schedule.category,
          transactionDate: effectivePaidDate,
          notes: input?.notes
            ? `${input.notes.trim()} (Recurring due ${targetScheduledDate})`
            : `Recurring ${schedule.frequency} payment (due ${targetScheduledDate})`,
          createdAt: nowIso,
          updatedAt: nowIso,
        };
      }

      const savedOccurrence: RecurringPaymentOccurrence = {
        id: existingForDate?.id || generateId('rocc'),
        userId: user.id,
        scheduleId,
        accountId: targetAccountId,
        scheduledDate: targetScheduledDate,
        amount: effectiveAmount,
        status: 'completed',
        paidAt: nowIso,
        transactionId: createdTx?.id,
        notes: input?.notes?.trim() || undefined,
        createdAt: existingForDate?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      const nextOccurrences = [
        savedOccurrence,
        ...ledger.recurringOccurrences.filter((o) => o.id !== savedOccurrence.id),
      ];
      const recalculatedNextDue = computeNextDueDate(
        schedule,
        nextOccurrences.filter((o) => o.scheduleId === scheduleId)
      );

      const updatedSchedule: RecurringExpenseSchedule = {
        ...schedule,
        lastPaidAt: nowIso,
        nextDueDate: recalculatedNextDue || undefined,
        updatedAt: nowIso,
      };

      persistLedger(user.id, {
        ...ledger,
        transactions: createdTx
          ? [createdTx, ...ledger.transactions]
          : ledger.transactions,
        recurringSchedules: ledger.recurringSchedules.map((s) =>
          s.id === scheduleId ? updatedSchedule : s
        ),
        recurringOccurrences: nextOccurrences,
      });

      showToast('success', 'Payment marked as paid', schedule.name);
      return { ok: true, alreadyProcessed: false, occurrence: savedOccurrence };
    },
    [user, ledger, isSupabaseConnected, persistLedger, showToast]
  );

  const skipRecurringOccurrence = useCallback(
    async (
      scheduleId: string,
      input?: {
        scheduledDate?: string;
        notes?: string;
      }
    ): Promise<{
      ok: boolean;
      error?: string;
      alreadyProcessed?: boolean;
    }> => {
      if (!user) return { ok: false, error: 'Please sign in first.' };

      const schedule = ledger.recurringSchedules.find((s) => s.id === scheduleId);
      if (!schedule) {
        return { ok: false, error: 'Recurring schedule not found.' };
      }

      const scheduleOccurrences = ledger.recurringOccurrences.filter(
        (o) => o.scheduleId === scheduleId
      );
      const targetScheduledDate =
        input?.scheduledDate ||
        schedule.nextDueDate ||
        computeNextDueDate(schedule, scheduleOccurrences);

      if (!targetScheduledDate) {
        return { ok: false, error: 'No upcoming occurrence to skip.' };
      }

      if (isSupabaseConnected) {
        try {
          const res = await apiFetch(`/api/recurring/${scheduleId}/occurrences`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              action: 'skip',
              scheduledDate: targetScheduledDate,
              recordTransaction: false,
              notes: input?.notes,
            }),
          });
          const json = await res.json();
          if (!res.ok || !json.success || !json.data) {
            const msg = json.error || 'Failed to skip payment occurrence.';
            showToast('error', 'Skip failed', msg);
            return { ok: false, error: msg };
          }

          const updatedSchedule = json.data.schedule as RecurringExpenseSchedule;
          const savedOccurrence = json.data
            .occurrence as RecurringPaymentOccurrence;

          persistLedger(user.id, {
            ...ledger,
            recurringSchedules: ledger.recurringSchedules.map((s) =>
              s.id === scheduleId ? updatedSchedule : s
            ),
            recurringOccurrences: [
              savedOccurrence,
              ...ledger.recurringOccurrences.filter(
                (o) => o.id !== savedOccurrence.id
              ),
            ],
          });
          showToast('info', 'Occurrence skipped', schedule.name);
          return {
            ok: true,
            alreadyProcessed: Boolean(json.alreadyProcessed),
          };
        } catch (err: any) {
          const msg =
            err?.message?.includes('fetch') || err?.name === 'TypeError'
              ? 'You appear to be offline. Connect to skip this occurrence.'
              : err?.message || 'Network error while skipping occurrence.';
          showToast('error', 'Connection error', msg);
          return { ok: false, error: msg };
        }
      }

      const existingForDate = scheduleOccurrences.find(
        (o) => o.scheduledDate === targetScheduledDate
      );
      if (existingForDate?.status === 'skipped') {
        return { ok: true, alreadyProcessed: true };
      }

      const nowIso = new Date().toISOString();
      const savedOccurrence: RecurringPaymentOccurrence = {
        id: existingForDate?.id || generateId('rocc'),
        userId: user.id,
        scheduleId,
        accountId: schedule.accountId,
        scheduledDate: targetScheduledDate,
        amount: schedule.amount,
        status: 'skipped',
        notes: input?.notes?.trim() || undefined,
        createdAt: existingForDate?.createdAt || nowIso,
        updatedAt: nowIso,
      };

      const nextOccurrences = [
        savedOccurrence,
        ...ledger.recurringOccurrences.filter((o) => o.id !== savedOccurrence.id),
      ];
      const recalculatedNextDue = computeNextDueDate(
        schedule,
        nextOccurrences.filter((o) => o.scheduleId === scheduleId)
      );

      persistLedger(user.id, {
        ...ledger,
        recurringSchedules: ledger.recurringSchedules.map((s) =>
          s.id === scheduleId
            ? {
                ...s,
                nextDueDate: recalculatedNextDue || undefined,
                updatedAt: nowIso,
              }
            : s
        ),
        recurringOccurrences: nextOccurrences,
      });

      showToast('info', 'Occurrence skipped', schedule.name);
      return { ok: true, alreadyProcessed: false };
    },
    [user, ledger, isSupabaseConnected, persistLedger, showToast]
  );

  const monthlyAnalytics = useMemo(
    () =>
      computeMonthlyAnalytics(
        selectedMonth,
        ledger.accounts,
        ledger.transactions,
        ledger.goals
      ),
    [selectedMonth, ledger.accounts, ledger.transactions, ledger.goals]
  );

  const value = useMemo<PennywiseContextValue>(
    () => ({
      user,
      isAuthLoading,
      isSigningOut: authTransition === 'signing_out',
      isDataLoading,
      isSupabaseConnected,
      activeTab,
      setActiveTab,
      selectedMonth,
      setSelectedMonth,
      accounts: ledger.accounts,
      transactions: ledger.transactions,
      transfers: ledger.transfers,
      receipts: ledger.receipts,
      goals: ledger.goals,
      contributions: ledger.contributions,
      recurringRules: ledger.recurringRules,
      recurringSchedules: ledger.recurringSchedules,
      recurringOccurrences: ledger.recurringOccurrences,
      monthlyAnalytics,
      toasts,
      dismissToast,
      showToast,
      calendarFocusDate,
      openCalendarOnDate,
      clearCalendarFocusDate,
      isSettingsOpen,
      openSettingsSheet,
      closeSettingsSheet,
      isAddExpenseSheetOpen,
      setIsAddExpenseSheetOpen,
      activeAddMode,
      initialTransactionType,
      initialTransactionDate,
      openAddFlow,
      closeAddFlow,
      geminiByokStatus,
      loadActiveByokKey,
      saveByokKey,
      testAndSaveByokKey,
      removeByokKey,
      aiConversations,
      activeAiConversationId,
      activeAiConversation,
      aiChatMessages,
      startNewAiConversation,
      selectAiConversation,
      ensureActiveAiConversationId,
      setConversationMessages,
      renameAiConversation,
      deleteAiConversation,
      transactionFilters,
      setTransactionFilters,
      signIn,
      signUp,
      signOut,
      updateProfile,
      sendPasswordResetEmail,
      updatePassword,
      createAccount,
      updateAccount,
      deleteAccount,
      transferBetweenAccounts,
      reverseTransfer,
      isReceiptHashDuplicate,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      createGoal,
      updateGoal,
      deleteGoal,
      contributeToGoal,
      saveRecurringContribution,
      toggleRecurringContribution,
      deleteRecurringContribution,
      processDueRecurringContributions,
      getRecurringOccurrencesInRange,
      createRecurringSchedule,
      updateRecurringSchedule,
      setRecurringScheduleStatus,
      deleteRecurringSchedule,
      markRecurringOccurrencePaid,
      skipRecurringOccurrence,
    }),
    [
      user,
      isAuthLoading,
      authTransition,
      isDataLoading,
      isSupabaseConnected,
      activeTab,
      setActiveTab,
      selectedMonth,
      ledger,
      monthlyAnalytics,
      toasts,
      dismissToast,
      showToast,
      calendarFocusDate,
      openCalendarOnDate,
      clearCalendarFocusDate,
      isSettingsOpen,
      openSettingsSheet,
      closeSettingsSheet,
      isAddExpenseSheetOpen,
      activeAddMode,
      initialTransactionType,
      initialTransactionDate,
      openAddFlow,
      closeAddFlow,
      geminiByokStatus,
      loadActiveByokKey,
      saveByokKey,
      testAndSaveByokKey,
      removeByokKey,
      aiConversations,
      activeAiConversationId,
      activeAiConversation,
      aiChatMessages,
      startNewAiConversation,
      selectAiConversation,
      ensureActiveAiConversationId,
      setConversationMessages,
      renameAiConversation,
      deleteAiConversation,
      transactionFilters,
      signIn,
      signUp,
      signOut,
      updateProfile,
      sendPasswordResetEmail,
      updatePassword,
      createAccount,
      updateAccount,
      deleteAccount,
      transferBetweenAccounts,
      reverseTransfer,
      isReceiptHashDuplicate,
      addTransaction,
      updateTransaction,
      deleteTransaction,
      createGoal,
      updateGoal,
      deleteGoal,
      contributeToGoal,
      saveRecurringContribution,
      toggleRecurringContribution,
      deleteRecurringContribution,
      processDueRecurringContributions,
      getRecurringOccurrencesInRange,
      createRecurringSchedule,
      updateRecurringSchedule,
      setRecurringScheduleStatus,
      deleteRecurringSchedule,
      markRecurringOccurrencePaid,
      skipRecurringOccurrence,
    ]
  );

  return (
    <PennywiseContext.Provider value={value}>
      {children}
      {authTransition && <AuthTransitionOverlay mode={authTransition} />}
    </PennywiseContext.Provider>
  );
}

export function usePennywise() {
  const ctx = useContext(PennywiseContext);
  if (!ctx) {
    throw new Error('usePennywise must be used within a PennywiseProvider');
  }
  return ctx;
}
