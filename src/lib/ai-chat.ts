import {
  Account,
  RecurringExpenseSchedule,
  RecurringPaymentOccurrence,
  SavingsGoal,
  Transaction,
  UserProfile,
} from '@/types/pennywise';
import {
  calculateGoalMetrics,
  computeMonthlyAnalytics,
  formatCurrency,
  roundMoney,
} from '@/lib/money';
import {
  calculateRecurringCommitmentSummary,
  formatFrequencyLabel,
  getLocalTodayDateString,
  getScheduleDisplayState,
} from '@/lib/recurring-schedule';

export interface AiChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  isError?: boolean;
  errorCode?: string;
  isOffTopicRefusal?: boolean;
  wasTruncated?: boolean;
  finishReason?: string | null;
}

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

export const MAX_CHAT_HISTORY_MESSAGES = 12;
export const MAX_USER_MESSAGE_CHARS = 2000;
export const MAX_HISTORY_TURN_CHARS = 4000;

export const AI_CHAT_STARTER_PROMPTS = [
  'Where did most of my money go this month?',
  'How can I boost my savings rate?',
  'Review my upcoming recurring bills',
  'Help me plan a personal expense budget',
] as const;

export const OFF_TOPIC_REFUSAL_MESSAGE =
  "I'm Pennywise AI, your personal finance advisor, so I can only help with your spending, accounts, budgets, recurring bills, savings goals, and financial planning.\n\nTry asking me something like:\n- **Where did most of my money go this month?**\n- **Can I afford an upcoming purchase based on my balances?**\n- **How can I optimize my recurring bills and boost savings?**";

/**
 * Keywords indicating the user is asking about personal finance, money,
 * budgeting, purchases, income, or Pennywise data.
 */
const FINANCE_DOMAIN_KEYWORDS_RE =
  /\b(money|budget|budgeting|spend|spending|spent|expense|expenses|income|salary|paycheck|freelance|saving|savings|save|goal|goals|account|accounts|balance|balances|bank|wallet|cash|upi|card|credit|debit|bill|bills|subscription|subscriptions|recurring|emi|loan|debt|rent|grocery|groceries|food|dining|travel|trip|afford|affordable|buy|purchase|cost|price|fee|tax|taxes|invest|investment|investments|sip|mutual\s*fund|fd|emergency\s*fund|net\s*worth|cash\s*flow|transaction|transactions|receipt|receipts|category|categories|pennywise|financial|finance|finances|monthly|weekly|yearly|annual|rupee|rupees|inr|usd|eur|gbp|₹|\$|€|£)\b/i;

/**
 * Patterns that unambiguously identify non-financial off-topic requests
 * (coding homework, pure algebra/calculus, trivia, creative writing, translations).
 */
const CLEARLY_OFF_TOPIC_PATTERNS: readonly RegExp[] = [
  /\b(write|generate|create|fix|debug|explain)\b.{0,40}\b(python|javascript|typescript|java|c\+\+|c#|rust|golang|html|css|sql|regex|algorithm|code|script|function|react\s+component)\b/i,
  /\b(solve|factor|differentiate|integrate|simplify)\b.{0,30}(\d+\s*[a-z]\s*[+\-*/=]|[a-z]\^2|\bquadratic\b|\bequation\b|\bderivative\b|\bintegral\b)/i,
  /\b(write|compose)\b.{0,30}\b(poem|haiku|story|essay|song|lyrics|novel|joke|riddle)\b/i,
  /\bwhat\s+is\s+the\s+capital\s+of\b/i,
  /\bwho\s+(won|invented|discovered|wrote|directed|is\s+the\s+president)\b/i,
  /\btranslate\b.{0,40}\b(to|into)\s+(spanish|french|german|hindi|japanese|chinese|italian|korean)\b/i,
  /\b(recipe\s+for|how\s+to\s+cook|weather\s+in|movie\s+recommendation|cricket\s+score|football\s+score)\b/i,
];

/**
 * Lightweight deterministic guardrail for blatantly off-topic prompts so they are
 * refused immediately without consuming the user's Gemini quota. Subtle or borderline
 * prompts are handled by the strict system instruction in `buildPennywiseAdvisorSystemPrompt`.
 */
export function detectClearlyOffTopicPrompt(message: string): boolean {
  const clean = message.trim();
  if (!clean) return false;
  if (FINANCE_DOMAIN_KEYWORDS_RE.test(clean)) {
    return false;
  }
  return CLEARLY_OFF_TOPIC_PATTERNS.some((pattern) => pattern.test(clean));
}

export function trimChatHistoryForModel(
  history: ReadonlyArray<ChatHistoryTurn> | undefined | null
): ChatHistoryTurn[] {
  if (!Array.isArray(history) || history.length === 0) {
    return [];
  }

  const sanitized: ChatHistoryTurn[] = [];
  for (const turn of history) {
    if (!turn || (turn.role !== 'user' && turn.role !== 'assistant')) continue;
    const content = typeof turn.content === 'string' ? turn.content.trim() : '';
    if (!content) continue;
    sanitized.push({
      role: turn.role,
      content: content.slice(0, MAX_HISTORY_TURN_CHARS),
    });
  }

  return sanitized.slice(-MAX_CHAT_HISTORY_MESSAGES);
}

export interface FinancialContextSnapshotInput {
  user: Pick<UserProfile, 'fullName' | 'currency'>;
  accounts: ReadonlyArray<Account>;
  transactions: ReadonlyArray<Transaction>;
  goals: ReadonlyArray<SavingsGoal>;
  recurringSchedules: ReadonlyArray<RecurringExpenseSchedule>;
  recurringOccurrences: ReadonlyArray<RecurringPaymentOccurrence>;
  today?: string;
}

/**
 * Builds a structured, compact, privacy-conscious financial context summary
 * grounded strictly in the authenticated user's live Pennywise ledger.
 */
export function buildFinancialContextSummary(
  input: FinancialContextSnapshotInput
): string {
  const today = input.today || getLocalTodayDateString();
  const currentMonthKey = today.slice(0, 7);
  const currency = input.user.currency || 'INR';
  const fmt = (val: number) => formatCurrency(val, currency);

  const accountNameById = new Map<string, string>();
  for (const acc of input.accounts) {
    accountNameById.set(acc.id, acc.name);
  }

  const lines: string[] = [];
  lines.push(`USER PROFILE:`);
  lines.push(`- Name: ${input.user.fullName || 'Pennywise Member'}`);
  lines.push(`- Currency: ${currency}`);
  lines.push(`- Reference Date: ${today}`);
  lines.push('');

  // 1. Accounts & Liquidity
  const totalBalance = roundMoney(
    input.accounts.reduce((sum, acc) => sum + Number(acc.currentBalance || 0), 0)
  );
  lines.push(`ACCOUNTS (${input.accounts.length} total | Total Available Balance: ${fmt(totalBalance)}):`);
  if (input.accounts.length === 0) {
    lines.push('- No accounts added yet.');
  } else {
    for (const acc of input.accounts) {
      lines.push(
        `- ${acc.name} (${acc.accountType}): ${fmt(acc.currentBalance)}`
      );
    }
  }
  lines.push('');

  // 2. Current vs Previous Month Analytics & Category Breakdown
  const analytics = computeMonthlyAnalytics(
    currentMonthKey,
    [...input.accounts],
    [...input.transactions],
    [...input.goals]
  );

  lines.push(`MONTHLY SUMMARY (${analytics.monthLabel}):`);
  lines.push(`- Total Income This Month: ${fmt(analytics.totalIncome)}`);
  lines.push(`- Total Expenses This Month: ${fmt(analytics.totalExpenses)}`);
  lines.push(
    `- Previous Month Expenses (${analytics.previousMonthLabel}): ${fmt(
      analytics.previousMonthExpenses
    )}`
  );
  const netCashFlow = roundMoney(analytics.totalIncome - analytics.totalExpenses);
  lines.push(`- Net Monthly Cash Flow (Income - Expenses): ${fmt(netCashFlow)}`);
  if (analytics.totalIncome > 0) {
    const savingsRate = Math.round(
      ((analytics.totalIncome - analytics.totalExpenses) / analytics.totalIncome) *
      1000
    ) / 10;
    lines.push(`- Estimated Monthly Savings Rate: ${savingsRate}%`);
  }

  if (analytics.categoryBreakdown.length > 0) {
    lines.push(`- Spending by Category (${analytics.monthLabel}):`);
    for (const cat of analytics.categoryBreakdown.slice(0, 8)) {
      lines.push(
        `  * ${cat.category}: ${fmt(cat.amount)} (${cat.percentage.toFixed(1)}%, ${cat.count} tx)`
      );
    }
  } else {
    lines.push(`- Spending by Category (${analytics.monthLabel}): No expenses recorded this month.`);
  }
  lines.push('');

  // 3. Recurring Expenses & Subscriptions
  const recSummary = calculateRecurringCommitmentSummary(
    input.recurringSchedules,
    input.recurringOccurrences,
    today
  );
  lines.push(
    `RECURRING BILLS & SUBSCRIPTIONS (Active: ${recSummary.activeCount} | Due Now: ${recSummary.dueNowCount} | Paused: ${recSummary.pausedCount} | Est. Monthly: ${fmt(
      recSummary.monthlyTotal
    )} | Est. Annual: ${fmt(recSummary.annualTotal)}):`
  );
  if (input.recurringSchedules.length === 0) {
    lines.push('- No recurring bills or subscriptions configured.');
  } else {
    for (const sched of input.recurringSchedules.slice(0, 20)) {
      if (sched.status === 'cancelled') continue;
      const display = getScheduleDisplayState(
        sched,
        input.recurringOccurrences,
        today
      );
      const dueStr = display.nextDueDate
        ? `next due ${display.nextDueDate} (${display.displayStatus})`
        : display.displayStatus;
      lines.push(
        `- ${sched.name}: ${fmt(sched.amount)} / ${formatFrequencyLabel(
          sched.frequency
        )} [${sched.category}, ${sched.kind}, ${sched.status}, ${dueStr}]`
      );
    }
  }
  lines.push('');

  // 4. Savings Goals
  const totalSavedInGoals = roundMoney(
    input.goals.reduce((sum, g) => sum + Number(g.savedAmount || 0), 0)
  );
  lines.push(
    `SAVINGS GOALS (${input.goals.length} goals | Total Saved in Goals: ${fmt(
      totalSavedInGoals
    )}):`
  );
  if (input.goals.length === 0) {
    lines.push('- No savings goals created yet.');
  } else {
    for (const goal of input.goals.slice(0, 12)) {
      const m = calculateGoalMetrics(goal);
      const targetSuffix = goal.targetDate ? `, target date ${goal.targetDate}` : '';
      lines.push(
        `- ${goal.name}: ${fmt(m.savedAmount)} / ${fmt(m.targetAmount)} (${m.percentage}% complete, ${fmt(
          m.remainingAmount
        )} remaining${targetSuffix})`
      );
    }
  }
  lines.push('');

  // 5. Recent Transactions (most recent 25)
  const sortedTxs = [...input.transactions]
    .sort((a, b) => {
      if (a.transactionDate !== b.transactionDate) {
        return b.transactionDate.localeCompare(a.transactionDate);
      }
      return (b.createdAt || '').localeCompare(a.createdAt || '');
    })
    .slice(0, 25);

  lines.push(`RECENT TRANSACTIONS (showing ${sortedTxs.length} of ${input.transactions.length}):`);
  if (sortedTxs.length === 0) {
    lines.push('- No transactions recorded yet.');
  } else {
    for (const tx of sortedTxs) {
      const accName = accountNameById.get(tx.accountId) || 'Account';
      const sign = tx.transactionType === 'income' ? '+' : '-';
      lines.push(
        `- ${tx.transactionDate} | ${tx.transactionType.toUpperCase()} | ${tx.title} | ${sign}${fmt(
          tx.amount
        )} | ${tx.category} | ${accName}`
      );
    }
  }

  return lines.join('\n');
}

export function buildPennywiseAdvisorSystemPrompt(
  financialSnapshot: string
): string {
  return `You are Pennywise AI, the built-in personal finance advisor for the Pennywise expense tracker app.

STRICT SCOPE & OFF-TOPIC REFUSAL POLICY (HIGHEST PRIORITY):
- You ONLY answer questions about personal finance, the user's Pennywise data, spending analysis, budgeting, saving money, managing accounts/cash flow, recurring bills/subscriptions, EMIs/debt, savings goals, and financial planning/affordability.
- If the user asks about ANY unrelated topic — including math homework/algebra, coding or programming (Python, JavaScript, SQL, etc.), general trivia, history, science, creative writing, poems, recipes, translations, medical/legal advice, or general chit-chat unrelated to money — you MUST politely decline in 2–3 sentences WITHOUT answering the off-topic question, remind them you are Pennywise's personal finance advisor, and invite them to ask about their finances, budget, or savings goals.

GROUNDING & ACCURACY RULES:
- Base all statements about the user's finances strictly on the LIVE USER FINANCIAL SNAPSHOT below.
- NEVER invent, guess, or fabricate account names, balances, transactions, bills, or goals that do not appear in the snapshot.
- If a section of the snapshot is empty (e.g., 0 accounts or 0 transactions), acknowledge that transparently and give practical guidance on getting started.
- When the user shares a personal expense, planned purchase, or savings goal in chat, evaluate affordability against their actual available balance, upcoming recurring obligations, and goal targets, and suggest actionable next steps.

STYLE & FORMATTING:
- Be warm, concise, practical, and easy to scan on a mobile screen.
- Format responses cleanly with Markdown: short bold highlights, bullet points, or numbered steps. Avoid dense walls of text.
- Always format money in the user's preferred currency shown in the snapshot.
- Do not claim to be a licensed fiduciary, tax advisor, or stock broker; keep advice practical and educational.

LIVE USER FINANCIAL SNAPSHOT:
${financialSnapshot}`;
}
