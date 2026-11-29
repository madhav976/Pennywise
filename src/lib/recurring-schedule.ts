import Decimal from 'decimal.js';
import {
  DerivedRecurringOccurrence,
  EXPENSE_CATEGORIES,
  ExpenseCategoryName,
  RECURRING_EXPENSE_FREQUENCIES,
  RECURRING_PAYMENT_KINDS,
  RecurringExpenseFrequency,
  RecurringExpenseSchedule,
  RecurringOccurrenceStatus,
  RecurringPaymentKind,
  RecurringPaymentOccurrence,
} from '@/types/pennywise';
import { roundMoney, toDecimal } from '@/lib/money';

export interface CalendarDateParts {
  year: number;
  month: number; // 1-12
  day: number; // 1-31
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

export function getDaysInMonth(year: number, month: number): number {
  switch (month) {
    case 2:
      return isLeapYear(year) ? 29 : 28;
    case 4:
    case 6:
    case 9:
    case 11:
      return 30;
    default:
      return 31;
  }
}

/**
 * Strictly parses a YYYY-MM-DD calendar date without timezone conversion.
 * Returns null for invalid syntax or impossible calendar dates (e.g. 2026-02-30).
 */
export function parseCalendarDate(value: string): CalendarDateParts | null {
  if (typeof value !== 'string') return null;
  const match = DATE_RE.exec(value.trim());
  if (!match) return null;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12) return null;
  const maxDay = getDaysInMonth(year, month);
  if (day < 1 || day > maxDay) return null;

  return { year, month, day };
}

export function formatCalendarDate(year: number, month: number, day: number): string {
  const y = String(year).padStart(4, '0');
  const m = String(month).padStart(2, '0');
  const d = String(day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns today's calendar date in local wall-clock time as YYYY-MM-DD,
 * avoiding UTC off-by-one shifts near midnight.
 */
export function getLocalTodayDateString(now: Date = new Date()): string {
  return formatCalendarDate(
    now.getFullYear(),
    now.getMonth() + 1,
    now.getDate()
  );
}

/**
 * Adds a whole number of calendar days using pure UTC epoch arithmetic
 * on parsed calendar date tuples (immune to DST and local timezone offsets).
 */
export function addCalendarDays(isoDate: string, daysToAdd: number): string {
  const parts = parseCalendarDate(isoDate);
  if (!parts) return isoDate;
  const utcMs = Date.UTC(parts.year, parts.month - 1, parts.day + daysToAdd);
  const d = new Date(utcMs);
  return formatCalendarDate(
    d.getUTCFullYear(),
    d.getUTCMonth() + 1,
    d.getUTCDate()
  );
}

/**
 * Adds whole months from an anchor YYYY-MM-DD date with month-end clamping.
 * Example:
 *  - addMonthsClamped('2027-01-31', 1) -> '2027-02-28'
 *  - addMonthsClamped('2027-01-31', 2) -> '2027-03-31' (preserves anchor day 31!)
 *  - addMonthsClamped('2028-01-31', 1) -> '2028-02-29' (leap year)
 */
export function addMonthsClamped(anchorDate: string, monthsToAdd: number): string {
  const parts = parseCalendarDate(anchorDate);
  if (!parts) return anchorDate;

  const totalMonths = parts.year * 12 + (parts.month - 1) + monthsToAdd;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12 + 12) % 12 + 1;
  const maxDay = getDaysInMonth(targetYear, targetMonth);
  const clampedDay = Math.min(parts.day, maxDay);

  return formatCalendarDate(targetYear, targetMonth, clampedDay);
}

/**
 * Returns the exact calendar date at occurrence index `stepIndex` (0-based)
 * anchored to `startDate`. Always computes from `startDate` to eliminate drift.
 */
export function getOccurrenceDateAtStep(
  startDate: string,
  frequency: RecurringExpenseFrequency,
  stepIndex: number
): string {
  const step = Math.max(0, Math.floor(stepIndex));
  if (step === 0) return startDate;

  switch (frequency) {
    case 'daily':
      return addCalendarDays(startDate, step);
    case 'weekly':
      return addCalendarDays(startDate, step * 7);
    case 'monthly':
      return addMonthsClamped(startDate, step);
    case 'quarterly':
      return addMonthsClamped(startDate, step * 3);
    case 'yearly':
      return addMonthsClamped(startDate, step * 12);
    default:
      return addMonthsClamped(startDate, step);
  }
}

/**
 * Estimates a safe lower-bound step index close to `targetDate` so even long-running
 * daily schedules never loop linearly over thousands of steps.
 */
function estimateLowerBoundStep(
  startDate: string,
  targetDate: string,
  frequency: RecurringExpenseFrequency
): number {
  const start = parseCalendarDate(startDate);
  const target = parseCalendarDate(targetDate);
  if (!start || !target || targetDate <= startDate) return 0;

  if (frequency === 'daily' || frequency === 'weekly') {
    const startMs = Date.UTC(start.year, start.month - 1, start.day);
    const targetMs = Date.UTC(target.year, target.month - 1, target.day);
    const diffDays = Math.floor((targetMs - startMs) / 86_400_000);
    if (frequency === 'daily') return Math.max(0, diffDays - 1);
    return Math.max(0, Math.floor(diffDays / 7) - 1);
  }

  const diffMonths =
    (target.year - start.year) * 12 + (target.month - start.month);
  if (frequency === 'monthly') return Math.max(0, diffMonths - 1);
  if (frequency === 'quarterly') return Math.max(0, Math.floor(diffMonths / 3) - 1);
  return Math.max(0, Math.floor(diffMonths / 12) - 1);
}

/**
 * Returns the first occurrence date >= `minDate` (or > `minDate` when `strictlyAfter` is true)
 * anchored to `startDate`. Returns null if it exceeds `endDate`.
 */
export function findNextOccurrenceDate(params: {
  startDate: string;
  frequency: RecurringExpenseFrequency;
  endDate?: string;
  referenceDate: string;
  strictlyAfter?: boolean;
}): string | null {
  const { startDate, frequency, endDate, referenceDate, strictlyAfter = false } =
    params;

  if (!parseCalendarDate(startDate)) return null;
  if (endDate && !parseCalendarDate(endDate)) return null;
  if (endDate && endDate < startDate) return null;

  let step = estimateLowerBoundStep(startDate, referenceDate, frequency);
  let candidate = getOccurrenceDateAtStep(startDate, frequency, step);

  let guard = 0;
  while (
    (strictlyAfter ? candidate <= referenceDate : candidate < referenceDate) &&
    guard < 5000
  ) {
    step += 1;
    candidate = getOccurrenceDateAtStep(startDate, frequency, step);
    guard += 1;
  }

  if (endDate && candidate > endDate) {
    return null;
  }

  return candidate;
}

const RESOLVED_OCCURRENCE_STATUSES = new Set<RecurringOccurrenceStatus>([
  'completed',
  'skipped',
  'cancelled',
]);

/**
 * Deterministically computes the next unresolved due date for a recurring schedule
 * from its anchor `startDate`, `frequency`, optional `endDate`, `status`, and
 * recorded occurrences.
 *
 * Guarantees:
 * - Cancelled schedules have no future due date (`null`).
 * - Past completed/skipped occurrences are never altered or re-scheduled.
 * - Editing frequency or startDate advances cleanly past the latest resolved occurrence
 *   while honoring the new anchor date and optional endDate.
 */
export function computeNextDueDate(
  schedule: Pick<
    RecurringExpenseSchedule,
    'startDate' | 'endDate' | 'frequency' | 'status'
  >,
  occurrences: ReadonlyArray<
    Pick<RecurringPaymentOccurrence, 'scheduledDate' | 'status'>
  > = []
): string | null {
  if (schedule.status === 'cancelled') {
    return null;
  }

  if (!parseCalendarDate(schedule.startDate)) {
    return null;
  }

  if (schedule.endDate && schedule.endDate < schedule.startDate) {
    return null;
  }

  const resolvedDates = new Set<string>();
  let latestResolvedDate: string | null = null;

  for (const occ of occurrences) {
    if (!RESOLVED_OCCURRENCE_STATUSES.has(occ.status)) continue;
    resolvedDates.add(occ.scheduledDate);
    if (!latestResolvedDate || occ.scheduledDate > latestResolvedDate) {
      latestResolvedDate = occ.scheduledDate;
    }
  }

  // Start stepping from startDate (or strictly after latestResolvedDate if schedule has history)
  let step = 0;
  if (latestResolvedDate && latestResolvedDate >= schedule.startDate) {
    step = estimateLowerBoundStep(
      schedule.startDate,
      latestResolvedDate,
      schedule.frequency
    );
  }

  let guard = 0;
  while (guard < 5000) {
    const candidate = getOccurrenceDateAtStep(
      schedule.startDate,
      schedule.frequency,
      step
    );

    if (schedule.endDate && candidate > schedule.endDate) {
      return null;
    }

    const isAfterLatestResolved =
      !latestResolvedDate || candidate > latestResolvedDate;

    if (isAfterLatestResolved && !resolvedDates.has(candidate)) {
      return candidate;
    }

    step += 1;
    guard += 1;
  }

  return null;
}

/**
 * Generates all occurrence dates for a single schedule within an inclusive
 * calendar range `[rangeStart, rangeEnd]`.
 */
export function listScheduleDatesInRange(params: {
  startDate: string;
  endDate?: string;
  frequency: RecurringExpenseFrequency;
  rangeStart: string;
  rangeEnd: string;
  maxOccurrences?: number;
}): string[] {
  const {
    startDate,
    endDate,
    frequency,
    rangeStart,
    rangeEnd,
    maxOccurrences = 400,
  } = params;

  if (
    !parseCalendarDate(startDate) ||
    !parseCalendarDate(rangeStart) ||
    !parseCalendarDate(rangeEnd) ||
    rangeEnd < rangeStart
  ) {
    return [];
  }

  const effectiveEnd = endDate && endDate < rangeEnd ? endDate : rangeEnd;
  if (effectiveEnd < startDate) {
    return [];
  }

  const firstVisible =
    rangeStart <= startDate ? startDate : rangeStart;

  let step = estimateLowerBoundStep(startDate, firstVisible, frequency);
  let candidate = getOccurrenceDateAtStep(startDate, frequency, step);

  let guard = 0;
  while (candidate < firstVisible && guard < 5000) {
    step += 1;
    candidate = getOccurrenceDateAtStep(startDate, frequency, step);
    guard += 1;
  }

  const dates: string[] = [];
  while (candidate <= effectiveEnd && dates.length < maxOccurrences) {
    if (candidate >= rangeStart) {
      dates.push(candidate);
    }
    step += 1;
    candidate = getOccurrenceDateAtStep(startDate, frequency, step);
  }

  return dates;
}

/**
 * Reusable schedule + occurrence derivation function designed for BOTH the
 * Recurring Expenses Manager and the upcoming Financial Calendar.
 *
 * - Always preserves persisted occurrences (`completed`, `skipped`, `cancelled`)
 *   with their recorded amounts and dates, even if the schedule was later edited,
 *   paused, or cancelled.
 * - Projects upcoming (`scheduled`) and actionable (`due`) occurrences ONLY for
 *   `active` schedules, starting from their active timeline (`nextDueDate` or `startDate`),
 *   never fabricating fake completed transactions.
 */
export function deriveOccurrencesInRange(params: {
  schedules: ReadonlyArray<RecurringExpenseSchedule>;
  persistedOccurrences: ReadonlyArray<RecurringPaymentOccurrence>;
  rangeStart: string;
  rangeEnd: string;
  today?: string;
}): DerivedRecurringOccurrence[] {
  const {
    schedules,
    persistedOccurrences,
    rangeStart,
    rangeEnd,
    today = getLocalTodayDateString(),
  } = params;

  const scheduleById = new Map<string, RecurringExpenseSchedule>();
  for (const s of schedules) {
    scheduleById.set(s.id, s);
  }

  const byKey = new Map<string, DerivedRecurringOccurrence>();

  // 1. Add all persisted occurrences within the range (preserving exact recorded amounts & statuses)
  for (const occ of persistedOccurrences) {
    if (occ.scheduledDate < rangeStart || occ.scheduledDate > rangeEnd) {
      continue;
    }
    const schedule = scheduleById.get(occ.scheduleId);
    if (!schedule) continue;

    const key = `${occ.scheduleId}:${occ.scheduledDate}`;
    const derivedStatus: RecurringOccurrenceStatus =
      occ.status === 'scheduled' && occ.scheduledDate <= today
        ? 'due'
        : occ.status;

    byKey.set(key, {
      key,
      occurrenceId: occ.id,
      scheduleId: schedule.id,
      scheduleName: schedule.name,
      category: schedule.category,
      accountId: occ.accountId || schedule.accountId,
      kind: schedule.kind,
      frequency: schedule.frequency,
      scheduledDate: occ.scheduledDate,
      amount: roundMoney(occ.amount),
      status: derivedStatus,
      isOverdue: derivedStatus === 'due' && occ.scheduledDate < today,
      paidAt: occ.paidAt,
      transactionId: occ.transactionId,
      notes: occ.notes,
    });
  }

  // 2. Project scheduled/due occurrences for active schedules without duplicating persisted rows
  for (const schedule of schedules) {
    if (schedule.status !== 'active') continue;

    const scheduleOccurrences = persistedOccurrences.filter(
      (o) => o.scheduleId === schedule.id
    );
    const effectiveNextDue =
      schedule.nextDueDate ||
      computeNextDueDate(schedule, scheduleOccurrences);

    if (!effectiveNextDue) continue;

    const projectionStart =
      effectiveNextDue > rangeStart ? effectiveNextDue : rangeStart;
    if (projectionStart > rangeEnd) continue;

    const dates = listScheduleDatesInRange({
      startDate: schedule.startDate,
      endDate: schedule.endDate,
      frequency: schedule.frequency,
      rangeStart: projectionStart,
      rangeEnd,
    });

    for (const date of dates) {
      if (date < effectiveNextDue) continue;
      const key = `${schedule.id}:${date}`;
      if (byKey.has(key)) continue;

      const status: RecurringOccurrenceStatus =
        date <= today ? 'due' : 'scheduled';

      byKey.set(key, {
        key,
        scheduleId: schedule.id,
        scheduleName: schedule.name,
        category: schedule.category,
        accountId: schedule.accountId,
        kind: schedule.kind,
        frequency: schedule.frequency,
        scheduledDate: date,
        amount: roundMoney(schedule.amount),
        status,
        isOverdue: date < today,
      });
    }
  }

  return Array.from(byKey.values()).sort((a, b) => {
    if (a.scheduledDate !== b.scheduledDate) {
      return a.scheduledDate.localeCompare(b.scheduledDate);
    }
    return a.scheduleName.localeCompare(b.scheduleName);
  });
}

export interface ScheduleDisplayState {
  nextDueDate: string | null;
  displayStatus: 'due' | 'overdue' | 'scheduled' | 'paused' | 'cancelled' | 'ended';
  daysUntilDue: number | null;
}

export function diffCalendarDays(fromDate: string, toDate: string): number {
  const from = parseCalendarDate(fromDate);
  const to = parseCalendarDate(toDate);
  if (!from || !to) return 0;
  const fromMs = Date.UTC(from.year, from.month - 1, from.day);
  const toMs = Date.UTC(to.year, to.month - 1, to.day);
  return Math.round((toMs - fromMs) / 86_400_000);
}

export function getScheduleDisplayState(
  schedule: RecurringExpenseSchedule,
  occurrences: ReadonlyArray<RecurringPaymentOccurrence>,
  today: string = getLocalTodayDateString()
): ScheduleDisplayState {
  if (schedule.status === 'cancelled') {
    return {
      nextDueDate: null,
      displayStatus: 'cancelled',
      daysUntilDue: null,
    };
  }

  const nextDueDate =
    schedule.nextDueDate !== undefined
      ? schedule.nextDueDate
      : computeNextDueDate(
          schedule,
          occurrences.filter((o) => o.scheduleId === schedule.id)
        );

  if (schedule.status === 'paused') {
    return {
      nextDueDate: nextDueDate || null,
      displayStatus: 'paused',
      daysUntilDue: nextDueDate ? diffCalendarDays(today, nextDueDate) : null,
    };
  }

  if (!nextDueDate) {
    return {
      nextDueDate: null,
      displayStatus: 'ended',
      daysUntilDue: null,
    };
  }

  const daysUntilDue = diffCalendarDays(today, nextDueDate);
  if (daysUntilDue < 0) {
    return { nextDueDate, displayStatus: 'overdue', daysUntilDue };
  }
  if (daysUntilDue === 0) {
    return { nextDueDate, displayStatus: 'due', daysUntilDue: 0 };
  }
  return { nextDueDate, displayStatus: 'scheduled', daysUntilDue };
}

export interface RecurringCommitmentSummary {
  monthlyTotal: number;
  annualTotal: number;
  activeCount: number;
  dueNowCount: number;
  upcoming7DaysCount: number;
  pausedCount: number;
  cancelledCount: number;
}

/**
 * Computes normalized monthly & annual commitment totals for active, non-ended schedules.
 */
export function calculateRecurringCommitmentSummary(
  schedules: ReadonlyArray<RecurringExpenseSchedule>,
  occurrences: ReadonlyArray<RecurringPaymentOccurrence> = [],
  today: string = getLocalTodayDateString()
): RecurringCommitmentSummary {
  let monthlySum = new Decimal(0);
  let annualSum = new Decimal(0);
  let activeCount = 0;
  let dueNowCount = 0;
  let upcoming7DaysCount = 0;
  let pausedCount = 0;
  let cancelledCount = 0;

  for (const schedule of schedules) {
    if (schedule.status === 'cancelled') {
      cancelledCount += 1;
      continue;
    }
    if (schedule.status === 'paused') {
      pausedCount += 1;
      continue;
    }

    const display = getScheduleDisplayState(schedule, occurrences, today);
    if (display.displayStatus === 'ended') {
      continue;
    }

    activeCount += 1;
    if (display.displayStatus === 'due' || display.displayStatus === 'overdue') {
      dueNowCount += 1;
    } else if (
      display.daysUntilDue !== null &&
      display.daysUntilDue > 0 &&
      display.daysUntilDue <= 7
    ) {
      upcoming7DaysCount += 1;
    }

    const amt = toDecimal(schedule.amount);
    switch (schedule.frequency) {
      case 'daily':
        annualSum = annualSum.plus(amt.times(365));
        monthlySum = monthlySum.plus(amt.times(365).dividedBy(12));
        break;
      case 'weekly':
        annualSum = annualSum.plus(amt.times(52));
        monthlySum = monthlySum.plus(amt.times(52).dividedBy(12));
        break;
      case 'monthly':
        annualSum = annualSum.plus(amt.times(12));
        monthlySum = monthlySum.plus(amt);
        break;
      case 'quarterly':
        annualSum = annualSum.plus(amt.times(4));
        monthlySum = monthlySum.plus(amt.dividedBy(3));
        break;
      case 'yearly':
        annualSum = annualSum.plus(amt);
        monthlySum = monthlySum.plus(amt.dividedBy(12));
        break;
    }
  }

  return {
    monthlyTotal: roundMoney(monthlySum),
    annualTotal: roundMoney(annualSum),
    activeCount,
    dueNowCount,
    upcoming7DaysCount,
    pausedCount,
    cancelledCount,
  };
}

export interface RecurringHomeNextBill {
  scheduleId: string;
  name: string;
  amount: number;
  nextDueDate: string;
  displayStatus: 'overdue' | 'due' | 'scheduled';
  daysUntilDue: number;
}

export interface RecurringHomeSummary {
  activeCount: number;
  dueNowCount: number;
  monthlyTotal: number;
  nextBill: RecurringHomeNextBill | null;
}

/**
 * Composes `calculateRecurringCommitmentSummary` and `getScheduleDisplayState`
 * into a compact summary tailored for the Home screen's single-row Recurring widget.
 */
export function buildRecurringHomeSummary(
  schedules: ReadonlyArray<RecurringExpenseSchedule>,
  occurrences: ReadonlyArray<RecurringPaymentOccurrence> = [],
  today: string = getLocalTodayDateString()
): RecurringHomeSummary {
  const commitment = calculateRecurringCommitmentSummary(
    schedules,
    occurrences,
    today
  );

  const candidates: RecurringHomeNextBill[] = [];
  for (const schedule of schedules) {
    if (schedule.status !== 'active') continue;
    const display = getScheduleDisplayState(schedule, occurrences, today);
    if (
      !display.nextDueDate ||
      display.daysUntilDue === null ||
      (display.displayStatus !== 'overdue' &&
        display.displayStatus !== 'due' &&
        display.displayStatus !== 'scheduled')
    ) {
      continue;
    }

    candidates.push({
      scheduleId: schedule.id,
      name: schedule.name,
      amount: roundMoney(schedule.amount),
      nextDueDate: display.nextDueDate,
      displayStatus: display.displayStatus,
      daysUntilDue: display.daysUntilDue,
    });
  }

  candidates.sort((a, b) => {
    if (a.nextDueDate !== b.nextDueDate) {
      return a.nextDueDate.localeCompare(b.nextDueDate);
    }
    return a.name.localeCompare(b.name);
  });

  return {
    activeCount: commitment.activeCount,
    dueNowCount: commitment.dueNowCount,
    monthlyTotal: commitment.monthlyTotal,
    nextBill: candidates[0] ?? null,
  };
}

export interface RecurringScheduleValidationInput {
  name: string;
  amount: number | string;
  category: string;
  accountId: string;
  frequency: string;
  kind?: string;
  startDate: string;
  endDate?: string | null;
  notes?: string | null;
}

export interface RecurringScheduleValidationResult {
  valid: boolean;
  error?: string;
  normalized?: {
    name: string;
    amount: number;
    category: ExpenseCategoryName;
    accountId: string;
    frequency: RecurringExpenseFrequency;
    kind: RecurringPaymentKind;
    startDate: string;
    endDate?: string;
    notes?: string;
  };
}

export function validateRecurringScheduleInput(
  input: RecurringScheduleValidationInput
): RecurringScheduleValidationResult {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) {
    return { valid: false, error: 'Please enter a name or merchant.' };
  }
  if (name.length > 100) {
    return { valid: false, error: 'Name must be 100 characters or fewer.' };
  }

  const parsedAmount =
    typeof input.amount === 'number' ? input.amount : Number(input.amount);
  if (!Number.isFinite(parsedAmount) || parsedAmount <= 0) {
    return { valid: false, error: 'Amount must be greater than zero.' };
  }

  if (!input.accountId || typeof input.accountId !== 'string' || !input.accountId.trim()) {
    return { valid: false, error: 'Please select a payment account.' };
  }

  if (
    !EXPENSE_CATEGORIES.includes(input.category as ExpenseCategoryName)
  ) {
    return { valid: false, error: 'Please select a valid expense category.' };
  }

  if (
    !RECURRING_EXPENSE_FREQUENCIES.includes(
      input.frequency as RecurringExpenseFrequency
    )
  ) {
    return { valid: false, error: 'Please select a valid recurrence frequency.' };
  }

  const rawKind = input.kind || 'subscription';
  if (!RECURRING_PAYMENT_KINDS.includes(rawKind as RecurringPaymentKind)) {
    return { valid: false, error: 'Invalid payment type.' };
  }

  if (!parseCalendarDate(input.startDate)) {
    return { valid: false, error: 'Please enter a valid start date (YYYY-MM-DD).' };
  }

  const cleanEndDate =
    typeof input.endDate === 'string' && input.endDate.trim()
      ? input.endDate.trim()
      : undefined;
  if (cleanEndDate) {
    if (!parseCalendarDate(cleanEndDate)) {
      return { valid: false, error: 'Please enter a valid end date (YYYY-MM-DD).' };
    }
    if (cleanEndDate < input.startDate) {
      return {
        valid: false,
        error: 'End date cannot be earlier than the start date.',
      };
    }
  }

  const cleanNotes =
    typeof input.notes === 'string' && input.notes.trim()
      ? input.notes.trim().slice(0, 300)
      : undefined;

  return {
    valid: true,
    normalized: {
      name,
      amount: roundMoney(parsedAmount),
      category: input.category as ExpenseCategoryName,
      accountId: input.accountId.trim(),
      frequency: input.frequency as RecurringExpenseFrequency,
      kind: rawKind as RecurringPaymentKind,
      startDate: input.startDate,
      endDate: cleanEndDate,
      notes: cleanNotes,
    },
  };
}

export function formatFrequencyLabel(frequency: RecurringExpenseFrequency): string {
  switch (frequency) {
    case 'daily':
      return 'Daily';
    case 'weekly':
      return 'Weekly';
    case 'monthly':
      return 'Monthly';
    case 'quarterly':
      return 'Quarterly';
    case 'yearly':
      return 'Yearly';
  }
}

export function formatRecurringKindLabel(kind: RecurringPaymentKind): string {
  switch (kind) {
    case 'subscription':
      return 'Subscription';
    case 'bill':
      return 'Bill';
    case 'emi':
      return 'EMI';
    case 'investment':
      return 'SIP / Invest';
    case 'other':
      return 'Recurring';
  }
}

export function formatCalendarDateShort(isoDate: string): string {
  const parts = parseCalendarDate(isoDate);
  if (!parts) return isoDate;
  const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(d);
}

export function mapRecurringScheduleRow(row: any): RecurringExpenseSchedule {
  return {
    id: row.id,
    userId: row.user_id,
    accountId: row.account_id,
    name: row.name,
    amount: Number(row.amount),
    category: row.category as ExpenseCategoryName,
    frequency: row.frequency as RecurringExpenseFrequency,
    kind: (row.kind || 'subscription') as RecurringPaymentKind,
    startDate: row.start_date,
    endDate: row.end_date || undefined,
    nextDueDate: row.next_due_date || undefined,
    lastPaidAt: row.last_paid_at || undefined,
    status: row.status,
    notes: row.notes || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function mapRecurringOccurrenceRow(row: any): RecurringPaymentOccurrence {
  return {
    id: row.id,
    userId: row.user_id,
    scheduleId: row.schedule_id,
    accountId: row.account_id,
    scheduledDate: row.scheduled_date,
    amount: Number(row.amount),
    status: row.status as RecurringOccurrenceStatus,
    paidAt: row.paid_at || undefined,
    transactionId: row.transaction_id || undefined,
    notes: row.notes || undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
