import Decimal from 'decimal.js';
import {
  Account,
  DerivedRecurringOccurrence,
  RecurringContribution,
  RecurringExpenseSchedule,
  RecurringPaymentOccurrence,
  SavingsGoal,
  Transaction,
} from '@/types/pennywise';
import { roundMoney, toDecimal } from '@/lib/money';
import {
  addCalendarDays,
  deriveOccurrencesInRange,
  formatCalendarDate,
  getDaysInMonth,
  getLocalTodayDateString,
  listScheduleDatesInRange,
  parseCalendarDate,
} from '@/lib/recurring-schedule';

export type CalendarEventSource =
  | 'recurring'
  | 'transaction'
  | 'goal_recurring'
  | 'goal_target';

export type CalendarEventBadge =
  | 'overdue'
  | 'due'
  | 'scheduled'
  | 'completed'
  | 'skipped'
  | 'cancelled'
  | 'income'
  | 'goal';

export type CalendarEventDotKind =
  | 'due_or_expense'
  | 'scheduled'
  | 'income'
  | 'goal';

export type CalendarFilterMode =
  | 'all'
  | 'due_scheduled'
  | 'completed'
  | 'income_goals';

export interface CalendarGridCell {
  date: string; // YYYY-MM-DD
  dayNumber: number;
  weekdayIndex: number; // 0 (Sun) - 6 (Sat)
  isCurrentMonth: boolean;
  isToday: boolean;
}

export interface FinancialCalendarItem {
  id: string;
  date: string; // YYYY-MM-DD
  source: CalendarEventSource;
  title: string;
  subtitle: string;
  category?: string;
  amount: number;
  direction: 'out' | 'in' | 'savings';
  badge: CalendarEventBadge;
  badgeLabel: string;
  dotKind: CalendarEventDotKind;
  isActionableRecurring: boolean;
  scheduleId?: string;
  occurrenceId?: string;
  transactionId?: string;
  goalId?: string;
  accountId?: string;
  notes?: string;
  recurringOccurrence?: DerivedRecurringOccurrence;
}

export interface CalendarDaySummary {
  date: string;
  dueAndScheduledOut: number;
  completedOut: number;
  incomeTotal: number;
  goalRemindersTotal: number;
  expectedTotalOut: number;
  netCashFlow: number;
  itemCount: number;
  dots: CalendarEventDotKind[];
}

export interface FinancialCalendarMonthData {
  year: number;
  month: number; // 1-12
  monthLabel: string;
  monthStart: string;
  monthEnd: string;
  gridStart: string;
  gridEnd: string;
  gridCells: CalendarGridCell[];
  itemsByDate: Record<string, FinancialCalendarItem[]>;
  daySummaries: Record<string, CalendarDaySummary>;
  monthDatesWithItems: string[];
  monthTotals: {
    dueAndScheduledOut: number;
    completedOut: number;
    incomeTotal: number;
    goalRemindersTotal: number;
    eventCount: number;
  };
}

export const WEEKDAY_SHORT_LABELS = [
  'Sun',
  'Mon',
  'Tue',
  'Wed',
  'Thu',
  'Fri',
  'Sat',
] as const;

export function getWeekdayIndex(isoDate: string): number {
  const parts = parseCalendarDate(isoDate);
  if (!parts) return 0;
  return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

export function shiftCalendarMonth(
  year: number,
  month: number,
  deltaMonths: number
): { year: number; month: number } {
  const total = year * 12 + (month - 1) + deltaMonths;
  const nextYear = Math.floor(total / 12);
  const nextMonth = (((total % 12) + 12) % 12) + 1;
  return { year: nextYear, month: nextMonth };
}

export function formatMonthHeading(year: number, month: number): string {
  const d = new Date(Date.UTC(year, month - 1, 1));
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

export function formatAgendaDayHeading(
  isoDate: string,
  today: string = getLocalTodayDateString()
): string {
  const parts = parseCalendarDate(isoDate);
  if (!parts) return isoDate;
  const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  const formatted = new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(d);

  if (isoDate === today) {
    return `Today · ${formatted}`;
  }
  if (isoDate === addCalendarDays(today, 1)) {
    return `Tomorrow · ${formatted}`;
  }
  if (isoDate === addCalendarDays(today, -1)) {
    return `Yesterday · ${formatted}`;
  }
  return formatted;
}

/**
 * Builds the 35- or 42-cell Sunday-to-Saturday grid for a calendar month
 * using pure UTC date math so weekday columns never drift across time zones.
 */
export function buildMonthCalendarGrid(
  year: number,
  month: number,
  today: string = getLocalTodayDateString()
): {
  monthStart: string;
  monthEnd: string;
  gridStart: string;
  gridEnd: string;
  cells: CalendarGridCell[];
} {
  const daysInMonth = getDaysInMonth(year, month);
  const monthStart = formatCalendarDate(year, month, 1);
  const monthEnd = formatCalendarDate(year, month, daysInMonth);

  const firstWeekday = getWeekdayIndex(monthStart); // 0..6
  const totalNeeded = firstWeekday + daysInMonth;
  const cellCount = totalNeeded <= 35 ? 35 : 42;

  const gridStart = addCalendarDays(monthStart, -firstWeekday);
  const gridEnd = addCalendarDays(gridStart, cellCount - 1);

  const cells: CalendarGridCell[] = [];
  for (let i = 0; i < cellCount; i++) {
    const date = addCalendarDays(gridStart, i);
    const parts = parseCalendarDate(date)!;
    cells.push({
      date,
      dayNumber: parts.day,
      weekdayIndex: i % 7,
      isCurrentMonth: parts.year === year && parts.month === month,
      isToday: date === today,
    });
  }

  return { monthStart, monthEnd, gridStart, gridEnd, cells };
}

/**
 * Builds the 7-day Sunday-to-Saturday strip containing `selectedDate`
 * (used when the bottom agenda sheet expands).
 */
export function buildWeekStripForDate(
  selectedDate: string,
  activeYear: number,
  activeMonth: number,
  today: string = getLocalTodayDateString()
): CalendarGridCell[] {
  const parsed = parseCalendarDate(selectedDate);
  const anchor = parsed ? selectedDate : today;
  const weekday = getWeekdayIndex(anchor);
  const weekStart = addCalendarDays(anchor, -weekday);

  const strip: CalendarGridCell[] = [];
  for (let i = 0; i < 7; i++) {
    const date = addCalendarDays(weekStart, i);
    const parts = parseCalendarDate(date)!;
    strip.push({
      date,
      dayNumber: parts.day,
      weekdayIndex: i,
      isCurrentMonth: parts.year === activeYear && parts.month === activeMonth,
      isToday: date === today,
    });
  }
  return strip;
}

const DOT_PRIORITY: readonly CalendarEventDotKind[] = [
  'due_or_expense',
  'scheduled',
  'income',
  'goal',
];

function sortCalendarItemsForDay(
  a: FinancialCalendarItem,
  b: FinancialCalendarItem
): number {
  const badgeRank: Record<CalendarEventBadge, number> = {
    overdue: 0,
    due: 1,
    scheduled: 2,
    goal: 3,
    income: 4,
    completed: 5,
    skipped: 6,
    cancelled: 7,
  };
  const diff = badgeRank[a.badge] - badgeRank[b.badge];
  if (diff !== 0) return diff;
  return a.title.localeCompare(b.title);
}

/**
 * Aggregates recurring schedules/occurrences, actual ledger transactions, and
 * savings goal reminders into a single timezone-safe monthly calendar structure.
 *
 * Single Source of Truth Guarantees:
 * - Delegates all recurring schedule math to `deriveOccurrencesInRange` and
 *   `listScheduleDatesInRange` from `src/lib/recurring-schedule.ts`.
 * - Deduplicates linked recurring-payment transactions so marking a bill paid
 *   never double-counts daily outgoing totals or renders duplicate rows.
 * - Never fabricates fake completed expenses from future recurring rules or goals.
 */
export function buildFinancialCalendarMonthData(params: {
  year: number;
  month: number; // 1-12
  today?: string;
  accounts: ReadonlyArray<Account>;
  transactions: ReadonlyArray<Transaction>;
  recurringSchedules: ReadonlyArray<RecurringExpenseSchedule>;
  recurringOccurrences: ReadonlyArray<RecurringPaymentOccurrence>;
  goals: ReadonlyArray<SavingsGoal>;
  recurringGoalRules: ReadonlyArray<RecurringContribution>;
}): FinancialCalendarMonthData {
  const {
    year,
    month,
    today = getLocalTodayDateString(),
    accounts,
    transactions,
    recurringSchedules,
    recurringOccurrences,
    goals,
    recurringGoalRules,
  } = params;

  const { monthStart, monthEnd, gridStart, gridEnd, cells } =
    buildMonthCalendarGrid(year, month, today);

  const accountNameById = new Map<string, string>();
  for (const acc of accounts) {
    accountNameById.set(acc.id, acc.name);
  }

  const goalById = new Map<string, SavingsGoal>();
  for (const g of goals) {
    goalById.set(g.id, g);
  }

  const itemsByDate: Record<string, FinancialCalendarItem[]> = {};
  const pushItem = (item: FinancialCalendarItem) => {
    if (!itemsByDate[item.date]) {
      itemsByDate[item.date] = [];
    }
    itemsByDate[item.date].push(item);
  };

  // Track linked transaction IDs already represented by a completed recurring occurrence
  // within this grid range so they are never double-counted in daily totals.
  const linkedRecurringTxIds = new Set<string>();

  // 1. Recurring Expense Schedules & Persisted Occurrences (via shared engine)
  const derivedRecurring = deriveOccurrencesInRange({
    schedules: recurringSchedules,
    persistedOccurrences: recurringOccurrences,
    rangeStart: gridStart,
    rangeEnd: gridEnd,
    today,
  });

  for (const occ of derivedRecurring) {
    if (occ.status === 'completed' && occ.transactionId) {
      linkedRecurringTxIds.add(occ.transactionId);
    }

    const accountName = accountNameById.get(occ.accountId) || 'Account';
    const badge: CalendarEventBadge =
      occ.status === 'due' && occ.isOverdue
        ? 'overdue'
        : occ.status === 'due'
        ? 'due'
        : occ.status === 'scheduled'
        ? 'scheduled'
        : occ.status === 'completed'
        ? 'completed'
        : occ.status === 'skipped'
        ? 'skipped'
        : 'cancelled';

    const badgeLabel =
      badge === 'overdue'
        ? 'Overdue'
        : badge === 'due'
        ? 'Due'
        : badge === 'scheduled'
        ? 'Scheduled'
        : badge === 'completed'
        ? occ.transactionId
          ? 'Paid'
          : 'Completed'
        : badge === 'skipped'
        ? 'Skipped'
        : 'Cancelled';

    const dotKind: CalendarEventDotKind =
      badge === 'overdue' || badge === 'due' || badge === 'completed'
        ? 'due_or_expense'
        : 'scheduled';

    pushItem({
      id: `rec:${occ.key}`,
      date: occ.scheduledDate,
      source: 'recurring',
      title: occ.scheduleName,
      subtitle: `${accountName} · ${occ.category}`,
      category: occ.category,
      amount: roundMoney(occ.amount),
      direction: 'out',
      badge,
      badgeLabel,
      dotKind,
      isActionableRecurring: badge === 'due' || badge === 'overdue' || badge === 'scheduled',
      scheduleId: occ.scheduleId,
      occurrenceId: occ.occurrenceId,
      transactionId: occ.transactionId,
      accountId: occ.accountId,
      notes: occ.notes,
      recurringOccurrence: occ,
    });
  }

  // 2. Completed Ledger Transactions (Expenses & Income)
  for (const tx of transactions) {
    if (tx.transactionDate < gridStart || tx.transactionDate > gridEnd) {
      continue;
    }
    if (linkedRecurringTxIds.has(tx.id)) {
      continue;
    }

    const accountName = accountNameById.get(tx.accountId) || 'Account';
    const isIncome = tx.transactionType === 'income';

    pushItem({
      id: `tx:${tx.id}`,
      date: tx.transactionDate,
      source: 'transaction',
      title: tx.title,
      subtitle: `${accountName} · ${tx.category}`,
      category: tx.category,
      amount: roundMoney(tx.amount),
      direction: isIncome ? 'in' : 'out',
      badge: isIncome ? 'income' : 'completed',
      badgeLabel: isIncome ? 'Income' : 'Completed',
      dotKind: isIncome ? 'income' : 'due_or_expense',
      isActionableRecurring: false,
      transactionId: tx.id,
      accountId: tx.accountId,
      notes: tx.notes,
    });
  }

  // 3. Scheduled Savings Goal Contributions (clearly marked as Savings Goal reminders)
  for (const rule of recurringGoalRules) {
    if (!rule.isEnabled) continue;
    const goal = goalById.get(rule.goalId);
    if (!goal) continue;
    if (goal.savedAmount >= goal.targetAmount && goal.targetAmount > 0) continue;

    const projectionStart =
      rule.nextRunDate > gridStart ? rule.nextRunDate : gridStart;
    if (projectionStart > gridEnd) continue;

    const dates = listScheduleDatesInRange({
      startDate: rule.startDate,
      frequency: rule.frequency,
      rangeStart: projectionStart,
      rangeEnd: gridEnd,
    });

    const accountName = accountNameById.get(rule.sourceAccountId) || 'Account';
    for (const date of dates) {
      if (date < rule.nextRunDate) continue;
      pushItem({
        id: `goal-rule:${rule.id}:${date}`,
        date,
        source: 'goal_recurring',
        title: `${goal.name} Allocation`,
        subtitle: `Goal reminder · from ${accountName}`,
        amount: roundMoney(rule.amount),
        direction: 'savings',
        badge: 'goal',
        badgeLabel: 'Goal',
        dotKind: 'goal',
        isActionableRecurring: false,
        goalId: goal.id,
        accountId: rule.sourceAccountId,
      });
    }
  }

  // 4. Savings Goal Target Date Reminders
  for (const goal of goals) {
    if (!goal.targetDate) continue;
    if (goal.targetDate < gridStart || goal.targetDate > gridEnd) continue;
    const remaining = roundMoney(
      Math.max(0, goal.targetAmount - goal.savedAmount)
    );
    if (remaining <= 0) continue;

    pushItem({
      id: `goal-target:${goal.id}:${goal.targetDate}`,
      date: goal.targetDate,
      source: 'goal_target',
      title: `${goal.name} Target Date`,
      subtitle: `Goal deadline · ${remaining > 0 ? 'remaining target' : 'completed'}`,
      amount: remaining,
      direction: 'savings',
      badge: 'goal',
      badgeLabel: 'Goal Target',
      dotKind: 'goal',
      isActionableRecurring: false,
      goalId: goal.id,
    });
  }

  // Sort items within each date and compute daily summaries + monthly totals
  const daySummaries: Record<string, CalendarDaySummary> = {};
  let monthDueAndScheduled = new Decimal(0);
  let monthCompletedOut = new Decimal(0);
  let monthIncome = new Decimal(0);
  let monthGoalReminders = new Decimal(0);
  let monthEventCount = 0;

  for (const date of Object.keys(itemsByDate)) {
    const items = itemsByDate[date].sort(sortCalendarItemsForDay);
    itemsByDate[date] = items;

    let dueSched = new Decimal(0);
    let completedOut = new Decimal(0);
    let income = new Decimal(0);
    let goalsTotal = new Decimal(0);
    const dotSet = new Set<CalendarEventDotKind>();

    for (const item of items) {
      if (item.badge !== 'skipped' && item.badge !== 'cancelled') {
        dotSet.add(item.dotKind);
      }

      const amt = toDecimal(item.amount);
      if (item.direction === 'in') {
        income = income.plus(amt);
      } else if (item.direction === 'savings') {
        goalsTotal = goalsTotal.plus(amt);
      } else if (
        item.badge === 'due' ||
        item.badge === 'overdue' ||
        item.badge === 'scheduled'
      ) {
        dueSched = dueSched.plus(amt);
      } else if (item.badge === 'completed') {
        completedOut = completedOut.plus(amt);
      }
    }

    const expectedTotalOut = dueSched.plus(completedOut);
    const orderedDots = DOT_PRIORITY.filter((k) => dotSet.has(k)).slice(0, 3);

    daySummaries[date] = {
      date,
      dueAndScheduledOut: roundMoney(dueSched),
      completedOut: roundMoney(completedOut),
      incomeTotal: roundMoney(income),
      goalRemindersTotal: roundMoney(goalsTotal),
      expectedTotalOut: roundMoney(expectedTotalOut),
      netCashFlow: roundMoney(income.minus(expectedTotalOut)),
      itemCount: items.length,
      dots: orderedDots,
    };

    if (date >= monthStart && date <= monthEnd) {
      monthDueAndScheduled = monthDueAndScheduled.plus(dueSched);
      monthCompletedOut = monthCompletedOut.plus(completedOut);
      monthIncome = monthIncome.plus(income);
      monthGoalReminders = monthGoalReminders.plus(goalsTotal);
      monthEventCount += items.length;
    }
  }

  const monthDatesWithItems = Object.keys(itemsByDate)
    .filter((d) => d >= monthStart && d <= monthEnd)
    .sort((a, b) => a.localeCompare(b));

  return {
    year,
    month,
    monthLabel: formatMonthHeading(year, month),
    monthStart,
    monthEnd,
    gridStart,
    gridEnd,
    gridCells: cells,
    itemsByDate,
    daySummaries,
    monthDatesWithItems,
    monthTotals: {
      dueAndScheduledOut: roundMoney(monthDueAndScheduled),
      completedOut: roundMoney(monthCompletedOut),
      incomeTotal: roundMoney(monthIncome),
      goalRemindersTotal: roundMoney(monthGoalReminders),
      eventCount: monthEventCount,
    },
  };
}

export function filterCalendarItems(
  items: ReadonlyArray<FinancialCalendarItem>,
  filter: CalendarFilterMode
): FinancialCalendarItem[] {
  switch (filter) {
    case 'due_scheduled':
      return items.filter(
        (i) =>
          i.badge === 'due' ||
          i.badge === 'overdue' ||
          i.badge === 'scheduled'
      );
    case 'completed':
      return items.filter(
        (i) =>
          i.badge === 'completed' ||
          i.badge === 'skipped' ||
          i.badge === 'cancelled'
      );
    case 'income_goals':
      return items.filter(
        (i) => i.badge === 'income' || i.badge === 'goal'
      );
    default:
      return [...items];
  }
}

export interface HorizontalSwipeInput {
  deltaX: number;
  deltaY: number;
  durationMs: number;
  isMultiTouch?: boolean;
}

export type HorizontalSwipeDecision = -1 | 0 | 1;

export const SWIPE_DISTANCE_THRESHOLD_PX = 52;
export const SWIPE_FLICK_MIN_DISTANCE_PX = 32;
export const SWIPE_FLICK_MIN_VELOCITY_PX_PER_MS = 0.35;
export const SWIPE_HORIZONTAL_DOMINANCE_RATIO = 1.25;

/**
 * Evaluates whether a completed touch/pointer gesture is a deliberate
 * horizontal swipe for calendar month navigation.
 *
 * Returns:
 * - `1`  -> swiped left (negative deltaX) -> advance to next month
 * - `-1` -> swiped right (positive deltaX) -> return to previous month
 * - `0`  -> ignore (vertical scroll, tap, multi-touch, or insufficient movement)
 */
export function evaluateHorizontalSwipe(
  input: HorizontalSwipeInput
): HorizontalSwipeDecision {
  if (input.isMultiTouch) {
    return 0;
  }

  const absX = Math.abs(input.deltaX);
  const absY = Math.abs(input.deltaY);

  if (absX <= absY * SWIPE_HORIZONTAL_DOMINANCE_RATIO) {
    return 0;
  }

  const durationMs = Math.max(1, input.durationMs);
  const velocity = absX / durationMs;

  const meetsDistance = absX >= SWIPE_DISTANCE_THRESHOLD_PX;
  const meetsFlick =
    absX >= SWIPE_FLICK_MIN_DISTANCE_PX &&
    velocity >= SWIPE_FLICK_MIN_VELOCITY_PX_PER_MS;

  if (!meetsDistance && !meetsFlick) {
    return 0;
  }

  return input.deltaX < 0 ? 1 : -1;
}

export interface UpcomingWindowDay {
  date: string; // YYYY-MM-DD
  dayNumber: number;
  weekdayLabel: string;
  isToday: boolean;
  dots: CalendarEventDotKind[];
  itemCount: number;
  dueAndScheduledOut: number;
}

export interface UpcomingCalendarWindowData {
  today: string;
  windowStart: string;
  windowEnd: string;
  days: UpcomingWindowDay[];
  dueTotal: number;
  itemCount: number;
  upcomingItems: FinancialCalendarItem[];
}

const UPCOMING_BADGE_SORT_ORDER: Record<CalendarEventBadge, number> = {
  overdue: 0,
  due: 1,
  scheduled: 2,
  goal: 3,
  income: 4,
  completed: 5,
  skipped: 6,
  cancelled: 7,
};

/**
 * Builds a rolling N-day window (default 7 days) starting from `today`,
 * safely spanning month and year boundaries by composing `buildFinancialCalendarMonthData`.
 */
export function buildUpcomingWindow(params: {
  today?: string;
  windowDays?: number;
  accounts: ReadonlyArray<Account>;
  transactions: ReadonlyArray<Transaction>;
  recurringSchedules: ReadonlyArray<RecurringExpenseSchedule>;
  recurringOccurrences: ReadonlyArray<RecurringPaymentOccurrence>;
  goals: ReadonlyArray<SavingsGoal>;
  recurringGoalRules: ReadonlyArray<RecurringContribution>;
}): UpcomingCalendarWindowData {
  const {
    today = getLocalTodayDateString(),
    windowDays = 7,
    accounts,
    transactions,
    recurringSchedules,
    recurringOccurrences,
    goals,
    recurringGoalRules,
  } = params;

  const count = Math.max(1, Math.min(31, Math.floor(windowDays)));
  const dates: string[] = [];
  for (let i = 0; i < count; i++) {
    dates.push(addCalendarDays(today, i));
  }

  // Collect unique (year, month) pairs touched by this rolling window (1 or 2 months)
  const monthKeys = new Map<string, { year: number; month: number }>();
  for (const iso of dates) {
    const parsed = parseCalendarDate(iso);
    if (!parsed) continue;
    const key = `${parsed.year}-${parsed.month}`;
    if (!monthKeys.has(key)) {
      monthKeys.set(key, { year: parsed.year, month: parsed.month });
    }
  }

  const monthDataList: FinancialCalendarMonthData[] = [];
  for (const { year, month } of monthKeys.values()) {
    monthDataList.push(
      buildFinancialCalendarMonthData({
        year,
        month,
        today,
        accounts,
        transactions,
        recurringSchedules,
        recurringOccurrences,
        goals,
        recurringGoalRules,
      })
    );
  }

  const days: UpcomingWindowDay[] = [];
  const upcomingItems: FinancialCalendarItem[] = [];
  let dueTotalDec = new Decimal(0);

  for (const date of dates) {
    const parsed = parseCalendarDate(date)!;
    // Prefer the monthData whose own month matches `date`
    const matchingMonth =
      monthDataList.find(
        (m) => m.year === parsed.year && m.month === parsed.month
      ) || monthDataList[0];

    const summary = matchingMonth?.daySummaries[date];
    const dayItems = (matchingMonth?.itemsByDate[date] || []).filter(
      (item) => item.badge !== 'skipped' && item.badge !== 'cancelled'
    );

    const dayDueOut = summary?.dueAndScheduledOut ?? 0;
    dueTotalDec = dueTotalDec.plus(toDecimal(dayDueOut));

    days.push({
      date,
      dayNumber: parsed.day,
      weekdayLabel: WEEKDAY_SHORT_LABELS[getWeekdayIndex(date)],
      isToday: date === today,
      dots: summary?.dots ?? [],
      itemCount: dayItems.length,
      dueAndScheduledOut: dayDueOut,
    });

    for (const item of dayItems) {
      upcomingItems.push(item);
    }
  }

  upcomingItems.sort((a, b) => {
    if (a.date !== b.date) {
      return a.date.localeCompare(b.date);
    }
    const rankDiff =
      UPCOMING_BADGE_SORT_ORDER[a.badge] - UPCOMING_BADGE_SORT_ORDER[b.badge];
    if (rankDiff !== 0) return rankDiff;
    return a.title.localeCompare(b.title);
  });

  return {
    today,
    windowStart: dates[0],
    windowEnd: dates[dates.length - 1],
    days,
    dueTotal: roundMoney(dueTotalDec),
    itemCount: upcomingItems.length,
    upcomingItems,
  };
}
