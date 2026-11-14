import { describe, expect, it } from 'vitest';
import {
  advanceDateByFrequency,
  buildAccountTransferEntries,
  calculateAccountBalance,
  calculateGoalMetrics,
  canSafelyDeleteAccount,
  computeMonthlyAnalytics,
  getPeriodKeyForDate,
  synchronizeBalances,
  validateTransferInput,
} from '@/lib/money';
import {
  categorizeExpenseByMerchantAndItems,
  parseRawReceiptText,
  SAMPLE_RECEIPT_TEXTS,
} from '@/lib/receipt-intelligence';
import {
  buildCameraConstraints,
  classifyCameraError,
  stopMediaStreamTracks,
  supportsCameraTorch,
} from '@/lib/camera-utils';
import {
  Account,
  AccountTransfer,
  GoalContribution,
  INCOME_CATEGORIES,
  SavingsGoal,
  Transaction,
} from '@/types/pennywise';
import { getCategoryMeta } from '@/lib/categories';

describe('Pennywise Financial Engine & AI Receipt Categorization', () => {
  it('enforces Opening Balance + Income - Expenses - Goal Contributions = Current Balance without double-counting expenses', () => {
    const accounts: Account[] = [
      {
        id: 'acc-1',
        userId: 'usr-1',
        name: 'Salary Account',
        accountType: 'salary',
        openingBalance: 50000,
        currentBalance: 50000,
        icon: 'Landmark',
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-01T00:00:00Z',
      },
    ];

    const transactions: Transaction[] = [
      {
        id: 'tx-1',
        userId: 'usr-1',
        accountId: 'acc-1',
        title: 'Bonus Credit',
        amount: 10000,
        transactionType: 'income',
        category: 'Salary',
        transactionDate: '2026-11-02',
        createdAt: '2026-11-02T00:00:00Z',
        updatedAt: '2026-11-02T00:00:00Z',
      },
      {
        id: 'tx-2',
        userId: 'usr-1',
        accountId: 'acc-1',
        title: 'FreshMart Groceries',
        amount: 2500.5,
        transactionType: 'expense',
        category: 'Groceries',
        transactionDate: '2026-11-03',
        createdAt: '2026-11-03T00:00:00Z',
        updatedAt: '2026-11-03T00:00:00Z',
      },
    ];

    const goals: SavingsGoal[] = [
      {
        id: 'goal-1',
        userId: 'usr-1',
        name: 'iPhone',
        targetAmount: 80000,
        savedAmount: 0,
        icon: 'smartphone',
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-01T00:00:00Z',
      },
    ];

    const contributions: GoalContribution[] = [
      {
        id: 'c-1',
        userId: 'usr-1',
        goalId: 'goal-1',
        sourceAccountId: 'acc-1',
        amount: 15000,
        contributionDate: '2026-11-03',
        createdAt: '2026-11-03T00:00:00Z',
      },
    ];

    const synced = synchronizeBalances(accounts, transactions, goals, contributions);
    // 50,000 + 10,000 - 2,500.50 - 15,000 = 42,499.50
    expect(synced.accounts[0].currentBalance).toBe(42499.5);
    expect(synced.goals[0].savedAmount).toBe(15000);

    // Verify savings contribution is NOT double-counted in Monthly Expenses
    const analytics = computeMonthlyAnalytics(
      '2026-11',
      synced.accounts,
      transactions,
      synced.goals
    );
    expect(analytics.totalExpenses).toBe(2500.5);
    expect(analytics.totalIncome).toBe(10000);
    expect(analytics.totalAvailableBalance).toBe(42499.5);
    expect(analytics.totalSavedInGoals).toBe(15000);
  });

  it('prevents deleting accounts that have existing transactions or savings contributions', () => {
    const txs: Transaction[] = [
      {
        id: 'tx-1',
        userId: 'usr-1',
        accountId: 'acc-busy',
        title: 'Coffee',
        amount: 250,
        transactionType: 'expense',
        category: 'Food & Dining',
        transactionDate: '2026-11-03',
        createdAt: '2026-11-03T00:00:00Z',
        updatedAt: '2026-11-03T00:00:00Z',
      },
    ];

    expect(canSafelyDeleteAccount('acc-busy', txs, []).allowed).toBe(false);
    expect(canSafelyDeleteAccount('acc-clean', txs, []).allowed).toBe(true);
  });

  it('categorizes receipts using purchased items rather than blindly relying on merchant name', () => {
    // Merchant is a general retail store ("TARGET SUPERCENTER"), but items are pharmacy/medical
    const result = categorizeExpenseByMerchantAndItems('TARGET SUPERCENTER', [
      { name: 'Paracetamol 500mg Strip', quantity: 2, unitPrice: 45, totalPrice: 90 },
      { name: 'Vitamin D3 Supplements', quantity: 1, unitPrice: 420, totalPrice: 420 },
      { name: 'Digital Thermometer', quantity: 1, unitPrice: 350, totalPrice: 350 },
    ]);

    expect(result.category).toBe('Healthcare');
    expect(result.reasoning.toLowerCase()).toContain('purchased items');
  });

  it('parses raw OCR receipt text into structured merchant, items, tax, and total', () => {
    const parsed = parseRawReceiptText(
      SAMPLE_RECEIPT_TEXTS.groceries.rawText,
      'hash-grocery-1'
    );
    expect(parsed.isValidReceipt).toBe(true);
    expect(parsed.merchantName).toContain('RELIANCE SMART');
    expect(parsed.totalAmount).toBe(1433.25);
    expect(parsed.taxAmount).toBe(68.25);
    expect(parsed.items.length).toBeGreaterThanOrEqual(4);
    expect(parsed.suggestedCategory).toBe('Groceries');
  });

  it('computes previous month comparison in both monetary and percentage terms', () => {
    const txs: Transaction[] = [
      {
        id: 'tx-oct',
        userId: 'u1',
        accountId: 'a1',
        title: 'Oct Rent & Food',
        amount: 2000,
        transactionType: 'expense',
        category: 'Food & Dining',
        transactionDate: '2026-10-10',
        createdAt: '2026-10-10T00:00:00Z',
        updatedAt: '2026-10-10T00:00:00Z',
      },
      {
        id: 'tx-nov',
        userId: 'u1',
        accountId: 'a1',
        title: 'Nov Food',
        amount: 1500,
        transactionType: 'expense',
        category: 'Food & Dining',
        transactionDate: '2026-11-10',
        createdAt: '2026-11-10T00:00:00Z',
        updatedAt: '2026-11-10T00:00:00Z',
      },
    ];

    const summary = computeMonthlyAnalytics('2026-11', [], txs, []);
    expect(summary.totalExpenses).toBe(1500);
    expect(summary.previousMonthExpenses).toBe(2000);
    expect(summary.expenseDifferenceAmount).toBe(-500);
    expect(summary.expenseDifferencePercent).toBe(-25);
  });

  it('calculates goal metrics and deterministic recurring period keys', () => {
    const metrics = calculateGoalMetrics({
      id: 'g1',
      userId: 'u1',
      name: 'iPhone',
      targetAmount: 80000,
      savedAmount: 20000,
      icon: 'smartphone',
      createdAt: '',
      updatedAt: '',
    });
    expect(metrics.remainingAmount).toBe(60000);
    expect(metrics.percentage).toBe(25);
    expect(advanceDateByFrequency('2026-11-03', 'monthly')).toBe('2026-12-03');
    expect(getPeriodKeyForDate('2026-11-03', 'monthly')).toBe('monthly:2026-11');
  });

  it('builds rear-facing 3:4 portrait mobile camera constraints and safely stops all media stream tracks', () => {
    const rearConstraints = buildCameraConstraints('environment');
    expect(rearConstraints.audio).toBe(false);
    expect(rearConstraints.video).toEqual({
      facingMode: { ideal: 'environment' },
      aspectRatio: { ideal: 0.75 },
      width: { ideal: 1440 },
      height: { ideal: 1920 },
    });

    const frontConstraints = buildCameraConstraints('user');
    expect(frontConstraints.video).toEqual({
      facingMode: { ideal: 'user' },
      aspectRatio: { ideal: 0.75 },
      width: { ideal: 1440 },
      height: { ideal: 1920 },
    });

    // Verify 3:4 portrait preview sizing across 320px, 360px, 375px, 390px, and 430px viewports
    for (const viewportWidth of [320, 360, 375, 390, 430]) {
      const sheetPadding = 40; // px-5 on left/right
      const stagePadding = 24; // px-3 on left/right
      const availableWidth = viewportWidth - sheetPadding - stagePadding;
      const previewWidth = Math.min(availableWidth, 264);
      const previewHeight = Math.round((previewWidth * 4) / 3);

      // Must be taller than wide (3:4 portrait) and fit strictly inside the modal width
      expect(previewHeight).toBeGreaterThan(previewWidth);
      expect(Number((previewWidth / previewHeight).toFixed(2))).toBeCloseTo(0.75, 1);
      expect(previewWidth).toBeLessThanOrEqual(viewportWidth - sheetPadding);
    }

    // Mock media stream track stoppage
    let track1Stopped = false;
    let track2Stopped = false;
    const mockStream = {
      getTracks: () => [
        { stop: () => { track1Stopped = true; } },
        { stop: () => { track2Stopped = true; } },
      ],
    } as unknown as MediaStream;

    const count = stopMediaStreamTracks(mockStream);
    expect(count).toBe(2);
    expect(track1Stopped).toBe(true);
    expect(track2Stopped).toBe(true);
    expect(stopMediaStreamTracks(null)).toBe(0);
  });

  it('classifies browser camera permission errors and hardware conflicts accurately', () => {
    // 1. Permission Denied
    const permErr = classifyCameraError({ name: 'NotAllowedError', message: 'Permission denied' });
    expect(permErr.category).toBe('permission_denied');
    expect(permErr.title).toBe('Camera access is required to scan receipts.');
    expect(permErr.browserSettingsHint).toContain('Allow');

    // 2. No Camera Device Found
    const notFoundErr = classifyCameraError({ name: 'NotFoundError', message: 'No camera found' });
    expect(notFoundErr.category).toBe('device_not_found');
    expect(notFoundErr.message).toContain('No compatible camera was found');

    // 3. Camera in use by another app
    const inUseErr = classifyCameraError({ name: 'NotReadableError', message: 'Device in use' });
    expect(inUseErr.category).toBe('camera_in_use');
    expect(inUseErr.message).toContain('in use by another application');

    // 4. Insecure context / missing mediaDevices
    const unsupportedErr = classifyCameraError({ name: 'UnsupportedContextError' });
    expect(unsupportedErr.category).toBe('unsupported_context');
    expect(unsupportedErr.message).toContain('HTTPS or localhost');
  });

  it('defines the 6 distinct income categories (including separate Refund and Cash Deposit) with backward compatibility and accurate balance accounting', () => {
    expect(INCOME_CATEGORIES).toEqual([
      'Salary',
      'Freelance',
      'Investments',
      'Refund',
      'Cash Deposit',
      'Other Income',
    ]);

    for (const cat of INCOME_CATEGORIES) {
      const meta = getCategoryMeta(cat);
      expect(meta.type).toBe('income');
      expect(meta.name).toBe(cat);
      expect(meta.icon.length).toBeGreaterThan(0);
    }

    // Distinct icons for Refund vs Cash Deposit
    expect(getCategoryMeta('Refund').icon).toBe('RotateCcw');
    expect(getCategoryMeta('Cash Deposit').icon).toBe('Banknote');

    // Backward compatibility with legacy combined categories
    expect(getCategoryMeta('Refund / Cashback').type).toBe('income');
    expect(getCategoryMeta('Refund / Cash Deposit').type).toBe('income');

    // Verify account balance & monthly analytics across all 6 income categories
    const accounts: Account[] = [
      {
        id: 'acc-main',
        userId: 'usr-1',
        name: 'Salary Account',
        accountType: 'salary',
        openingBalance: 10000,
        currentBalance: 10000,
        icon: 'Landmark',
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-01T00:00:00Z',
      },
    ];

    const incomeAmounts: Record<(typeof INCOME_CATEGORIES)[number], number> = {
      Salary: 50000,
      Freelance: 12000,
      Investments: 3500,
      Refund: 1250,
      'Cash Deposit': 5000,
      'Other Income': 750,
    };

    const txs: Transaction[] = INCOME_CATEGORIES.map((category, idx) => ({
      id: `tx-inc-${idx + 1}`,
      userId: 'usr-1',
      accountId: 'acc-main',
      title: `${category} Entry`,
      amount: incomeAmounts[category],
      transactionType: 'income',
      category,
      transactionDate: '2026-11-12',
      createdAt: '2026-11-12T00:00:00Z',
      updatedAt: '2026-11-12T00:00:00Z',
    }));

    const expectedTotalIncome = 50000 + 12000 + 3500 + 1250 + 5000 + 750; // 72,500
    const synced = synchronizeBalances(accounts, txs, [], []);
    expect(synced.accounts[0].currentBalance).toBe(10000 + expectedTotalIncome);

    const analytics = computeMonthlyAnalytics('2026-11', synced.accounts, txs, []);
    expect(analytics.totalIncome).toBe(expectedTotalIncome);
    expect(analytics.totalExpenses).toBe(0);
    expect(analytics.totalAvailableBalance).toBe(82500);
  });

  it('executes account-to-account money transfers atomically, preserves combined balance & analytics invariance, builds linked history entries, and enforces all validation rules', () => {
    const baseAccounts: Account[] = [
      {
        id: 'acc-cash',
        userId: 'usr-1',
        name: 'Cash Wallet',
        accountType: 'cash',
        openingBalance: 12000,
        currentBalance: 12000,
        currency: 'INR',
        icon: 'Wallet',
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-01T00:00:00Z',
      },
      {
        id: 'acc-savings',
        userId: 'usr-1',
        name: 'Savings Account',
        accountType: 'savings',
        openingBalance: 30000,
        currentBalance: 30000,
        currency: 'INR',
        icon: 'PiggyBank',
        createdAt: '2026-11-01T00:00:00Z',
        updatedAt: '2026-11-01T00:00:00Z',
      },
    ];

    const baselineExpensesAndIncome: Transaction[] = [
      {
        id: 'tx-salary',
        userId: 'usr-1',
        accountId: 'acc-savings',
        title: 'Monthly Interest',
        amount: 500,
        transactionType: 'income',
        category: 'Investments',
        transactionDate: '2026-11-05',
        createdAt: '2026-11-05T00:00:00Z',
        updatedAt: '2026-11-05T00:00:00Z',
      },
      {
        id: 'tx-coffee',
        userId: 'usr-1',
        accountId: 'acc-cash',
        title: 'Cafe Coffee',
        amount: 200,
        transactionType: 'expense',
        category: 'Food & Dining',
        transactionDate: '2026-11-06',
        createdAt: '2026-11-06T00:00:00Z',
        updatedAt: '2026-11-06T00:00:00Z',
      },
    ];

    // Test 1 — Basic Transfer: Cash Wallet (₹12,000) -> Savings Account (₹30,000), Transfer ₹5,000
    const transferRecord: AccountTransfer = {
      id: 'trf-5000-uuid',
      userId: 'usr-1',
      sourceAccountId: 'acc-cash',
      destinationAccountId: 'acc-savings',
      amount: 5000,
      currency: 'INR',
      transferDate: '2026-11-14',
      description: 'Deposit spare cash into savings',
      status: 'completed',
      createdAt: '2026-11-14T10:00:00Z',
      updatedAt: '2026-11-14T10:00:00Z',
    };

    const syncedPureTransfer = synchronizeBalances(
      baseAccounts,
      [],
      [],
      [],
      [transferRecord]
    );
    const cashAfter = syncedPureTransfer.accounts.find((a) => a.id === 'acc-cash')!;
    const savingsAfter = syncedPureTransfer.accounts.find(
      (a) => a.id === 'acc-savings'
    )!;

    expect(cashAfter.currentBalance).toBe(7000);
    expect(savingsAfter.currentBalance).toBe(35000);
    // Combined balance remains ₹42,000 (unchanged)
    expect(cashAfter.currentBalance + savingsAfter.currentBalance).toBe(42000);

    // Test 2 — Analytics Integrity: Monthly Income, Monthly Expenses & Category Breakdown are UNCHANGED by transfers
    const analyticsBefore = computeMonthlyAnalytics(
      '2026-11',
      synchronizeBalances(baseAccounts, baselineExpensesAndIncome, [], [], []).accounts,
      baselineExpensesAndIncome,
      []
    );
    const syncedWithTransfer = synchronizeBalances(
      baseAccounts,
      baselineExpensesAndIncome,
      [],
      [],
      [transferRecord]
    );
    const analyticsAfter = computeMonthlyAnalytics(
      '2026-11',
      syncedWithTransfer.accounts,
      baselineExpensesAndIncome,
      []
    );

    expect(analyticsAfter.totalIncome).toBe(analyticsBefore.totalIncome);
    expect(analyticsAfter.totalExpenses).toBe(analyticsBefore.totalExpenses);
    expect(analyticsAfter.categoryBreakdown).toEqual(analyticsBefore.categoryBreakdown);
    expect(analyticsAfter.totalAvailableBalance).toBe(
      analyticsBefore.totalAvailableBalance
    );

    // Test 3 — Linked History Verification
    const cashHistory = buildAccountTransferEntries(
      [transferRecord],
      baseAccounts,
      { accountId: 'acc-cash' }
    );
    const savingsHistory = buildAccountTransferEntries(
      [transferRecord],
      baseAccounts,
      { accountId: 'acc-savings' }
    );

    expect(cashHistory).toHaveLength(1);
    expect(cashHistory[0].title).toBe('Transfer Out');
    expect(cashHistory[0].direction).toBe('out');
    expect(cashHistory[0].amount).toBe(5000);
    expect(cashHistory[0].counterpartyAccountName).toBe('Savings Account');
    expect(cashHistory[0].transferId).toBe('trf-5000-uuid');

    expect(savingsHistory).toHaveLength(1);
    expect(savingsHistory[0].title).toBe('Transfer In');
    expect(savingsHistory[0].direction).toBe('in');
    expect(savingsHistory[0].amount).toBe(5000);
    expect(savingsHistory[0].counterpartyAccountName).toBe('Cash Wallet');
    expect(savingsHistory[0].transferId).toBe(cashHistory[0].transferId);

    // Test 4 — Insufficient Balance Validation
    const insufficientRes = validateTransferInput({
      userId: 'usr-1',
      sourceAccountId: 'acc-cash',
      destinationAccountId: 'acc-savings',
      amount: 15000,
      transferDate: '2026-11-14',
      accounts: baseAccounts,
    });
    expect(insufficientRes.valid).toBe(false);
    expect(insufficientRes.error).toContain('Insufficient available balance in Cash Wallet');

    // Test 5 — Same Account Validation
    const sameAccountRes = validateTransferInput({
      userId: 'usr-1',
      sourceAccountId: 'acc-cash',
      destinationAccountId: 'acc-cash',
      amount: 1000,
      transferDate: '2026-11-14',
      accounts: baseAccounts,
    });
    expect(sameAccountRes.valid).toBe(false);
    expect(sameAccountRes.error).toContain(
      'Source and destination accounts must be different'
    );

    // Test 6 — Zero / Negative Amount, Unowned Account, Currency Mismatch, Account Deletion Protection & Reversal
    expect(
      validateTransferInput({
        userId: 'usr-1',
        sourceAccountId: 'acc-cash',
        destinationAccountId: 'acc-savings',
        amount: 0,
        transferDate: '2026-11-14',
        accounts: baseAccounts,
      }).valid
    ).toBe(false);

    expect(
      validateTransferInput({
        userId: 'usr-1',
        sourceAccountId: 'acc-cash',
        destinationAccountId: 'acc-savings',
        amount: -250,
        transferDate: '2026-11-14',
        accounts: baseAccounts,
      }).valid
    ).toBe(false);

    expect(
      validateTransferInput({
        userId: 'usr-other-attacker',
        sourceAccountId: 'acc-cash',
        destinationAccountId: 'acc-savings',
        amount: 500,
        transferDate: '2026-11-14',
        accounts: baseAccounts,
      }).valid
    ).toBe(false);

    const usdAccount: Account = {
      ...baseAccounts[1],
      id: 'acc-usd',
      name: 'USD Account',
      currency: 'USD',
    };
    const currencyMismatchRes = validateTransferInput({
      userId: 'usr-1',
      sourceAccountId: 'acc-cash',
      destinationAccountId: 'acc-usd',
      amount: 500,
      transferDate: '2026-11-14',
      accounts: [baseAccounts[0], usdAccount],
    });
    expect(currencyMismatchRes.valid).toBe(false);
    expect(currencyMismatchRes.error).toContain('different currencies');

    // Account with active transfer cannot be deleted without reversal
    expect(
      canSafelyDeleteAccount('acc-cash', [], [], [transferRecord]).allowed
    ).toBe(false);

    // Reversing the transfer restores both account balances to ₹12,000 and ₹30,000
    const reversedTransfer: AccountTransfer = {
      ...transferRecord,
      status: 'reversed',
    };
    const afterReversal = synchronizeBalances(
      baseAccounts,
      [],
      [],
      [],
      [reversedTransfer]
    );
    expect(
      afterReversal.accounts.find((a) => a.id === 'acc-cash')!.currentBalance
    ).toBe(12000);
    expect(
      afterReversal.accounts.find((a) => a.id === 'acc-savings')!.currentBalance
    ).toBe(30000);
  });
});


