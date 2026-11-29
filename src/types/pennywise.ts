export const EXPENSE_CATEGORIES = [
  'Food & Dining',
  'Groceries',
  'Shopping',
  'Transportation',
  'Entertainment',
  'Bills & Utilities',
  'Healthcare',
  'Education',
  'Travel',
  'Personal Care',
  'Luxury',
  'Other',
] as const;

export type ExpenseCategoryName = (typeof EXPENSE_CATEGORIES)[number];

export const INCOME_CATEGORIES = [
  'Salary',
  'Freelance',
  'Investments',
  'Refund',
  'Cash Deposit',
  'Other Income',
] as const;

export type IncomeCategoryName = (typeof INCOME_CATEGORIES)[number];

export type LegacyIncomeCategoryName =
  | 'Refund / Cashback'
  | 'Refund / Cash Deposit';

export type TransactionCategoryName =
  | ExpenseCategoryName
  | IncomeCategoryName
  | LegacyIncomeCategoryName;

export type AccountType =
  | 'salary'
  | 'savings'
  | 'cash'
  | 'personal'
  | 'credit'
  | 'custom';

export type TransactionType = 'expense' | 'income';

export type RecurringFrequency = 'daily' | 'weekly' | 'monthly';

export const RECURRING_EXPENSE_FREQUENCIES = [
  'daily',
  'weekly',
  'monthly',
  'quarterly',
  'yearly',
] as const;

export type RecurringExpenseFrequency =
  (typeof RECURRING_EXPENSE_FREQUENCIES)[number];

export type RecurringScheduleStatus = 'active' | 'paused' | 'cancelled';

export type RecurringOccurrenceStatus =
  | 'scheduled'
  | 'due'
  | 'completed'
  | 'skipped'
  | 'cancelled';

export const RECURRING_PAYMENT_KINDS = [
  'subscription',
  'bill',
  'emi',
  'investment',
  'other',
] as const;

export type RecurringPaymentKind = (typeof RECURRING_PAYMENT_KINDS)[number];

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  currency: string;
  createdAt: string;
}

export interface Account {
  id: string;
  userId: string;
  name: string;
  accountType: AccountType;
  openingBalance: number;
  currentBalance: number;
  monthlyIncome?: number;
  currency?: string;
  icon: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AccountTransfer {
  id: string;
  userId: string;
  sourceAccountId: string;
  destinationAccountId: string;
  amount: number;
  currency: string;
  transferDate: string; // YYYY-MM-DD
  description?: string;
  idempotencyKey?: string;
  status: 'completed' | 'reversed';
  createdAt: string;
  updatedAt: string;
}

export interface AccountTransferLedgerEntry {
  id: string;
  transferId: string;
  userId: string;
  accountId: string;
  counterpartyAccountId: string;
  counterpartyAccountName: string;
  direction: 'out' | 'in';
  title: 'Transfer Out' | 'Transfer In';
  subtitle: string;
  amount: number;
  currency: string;
  transferDate: string; // YYYY-MM-DD
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReceiptItemInput {
  id?: string;
  name: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

export interface ReceiptRecord {
  id: string;
  userId: string;
  merchantName: string;
  receiptDate: string;
  totalAmount: number;
  taxAmount?: number;
  suggestedCategory: ExpenseCategoryName;
  imageUrl?: string;
  receiptHash: string;
  rawOcrText?: string;
  items: ReceiptItemInput[];
  createdAt: string;
}

export interface Transaction {
  id: string;
  userId: string;
  accountId: string;
  receiptId?: string;
  title: string;
  amount: number;
  transactionType: TransactionType;
  category: TransactionCategoryName;
  transactionDate: string; // YYYY-MM-DD
  taxAmount?: number;
  notes?: string;
  receiptItems?: ReceiptItemInput[];
  createdAt: string;
  updatedAt: string;
}

export interface SavingsGoal {
  id: string;
  userId: string;
  name: string;
  targetAmount: number;
  savedAmount: number;
  targetDate?: string; // YYYY-MM-DD
  icon: string;
  imageUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface GoalContribution {
  id: string;
  userId: string;
  goalId: string;
  sourceAccountId: string;
  recurringRuleId?: string;
  periodKey?: string;
  amount: number;
  contributionDate: string; // YYYY-MM-DD
  notes?: string;
  createdAt: string;
}

export interface RecurringContribution {
  id: string;
  userId: string;
  goalId: string;
  sourceAccountId: string;
  amount: number;
  frequency: RecurringFrequency;
  startDate: string; // YYYY-MM-DD
  nextRunDate: string; // YYYY-MM-DD
  lastProcessedDate?: string;
  isEnabled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface RecurringExpenseSchedule {
  id: string;
  userId: string;
  accountId: string;
  name: string;
  amount: number;
  category: ExpenseCategoryName;
  frequency: RecurringExpenseFrequency;
  kind: RecurringPaymentKind;
  startDate: string; // YYYY-MM-DD (canonical anchor date for recurrence math)
  endDate?: string; // YYYY-MM-DD
  nextDueDate?: string; // YYYY-MM-DD
  lastPaidAt?: string; // ISO timestamp
  status: RecurringScheduleStatus;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RecurringPaymentOccurrence {
  id: string;
  userId: string;
  scheduleId: string;
  accountId: string;
  scheduledDate: string; // YYYY-MM-DD
  amount: number;
  status: RecurringOccurrenceStatus;
  paidAt?: string; // ISO timestamp
  transactionId?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DerivedRecurringOccurrence {
  key: string; // `${scheduleId}:${scheduledDate}`
  occurrenceId?: string;
  scheduleId: string;
  scheduleName: string;
  category: ExpenseCategoryName;
  accountId: string;
  kind: RecurringPaymentKind;
  frequency: RecurringExpenseFrequency;
  scheduledDate: string; // YYYY-MM-DD
  amount: number;
  status: RecurringOccurrenceStatus;
  isOverdue: boolean;
  paidAt?: string;
  transactionId?: string;
  notes?: string;
}

export interface ReceiptConfidence {
  merchantName: number;
  totalAmount: number;
  purchaseDate: number;
}

export interface ScannedReceiptExtraction {
  isValidReceipt: boolean;
  qualityWarning?: string;
  isDuplicateWarning?: boolean;
  receiptHash: string;
  merchantName: string;
  transactionDate: string;
  purchaseTime?: string;
  currency?: string;
  subtotal?: number;
  discount?: number;
  taxAmount?: number;
  totalAmount: number;
  paymentMethod?: string;
  invoiceNumber?: string;
  items: ReceiptItemInput[];
  suggestedCategory: ExpenseCategoryName;
  categoryReasoning: string;
  rawText?: string;
  extractionSource: 'gemini-vision' | 'ocr-engine';
  confidence?: ReceiptConfidence;
  needsReview?: boolean;
  warnings?: string[];
  previewUrl?: string;
}

export interface DailySpendingPoint {
  day: number;
  dateLabel: string;
  fullDate: string;
  currentMonthSpend: number;
  previousMonthSpend: number;
  cumulativeCurrent: number;
  cumulativePrevious: number;
}

export interface CategoryBreakdownItem {
  category: ExpenseCategoryName;
  amount: number;
  percentage: number;
  count: number;
  color: string;
  icon: string;
}

export interface MonthlyAnalyticsSummary {
  monthKey: string; // YYYY-MM
  monthLabel: string; // e.g. "November 2026"
  previousMonthLabel: string; // e.g. "October 2026"
  totalExpenses: number;
  totalIncome: number;
  previousMonthExpenses: number;
  expenseDifferenceAmount: number;
  expenseDifferencePercent: number | null;
  totalAvailableBalance: number;
  totalSavedInGoals: number;
  dailySeries: DailySpendingPoint[];
  categoryBreakdown: CategoryBreakdownItem[];
}

