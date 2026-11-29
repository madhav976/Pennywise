import { describe, expect, it } from 'vitest';
import {
  buildFinancialCalendarMonthData,
  buildMonthCalendarGrid,
  buildUpcomingWindow,
  buildWeekStripForDate,
  evaluateHorizontalSwipe,
  filterCalendarItems,
  shiftCalendarMonth,
} from '@/lib/financial-calendar';
import type {
  Account,
  RecurringContribution,
  RecurringExpenseSchedule,
  RecurringPaymentOccurrence,
  SavingsGoal,
  Transaction,
} from '@/types/pennywise';

const TEST_ACCOUNTS: Account[] = [
  {
    id: 'acc-1',
    userId: 'user-1',
    name: 'HDFC Salary',
    accountType: 'salary',
    openingBalance: 50000,
    currentBalance: 45000,
    icon: 'Landmark',
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
  },
];

describe('Financial Calendar Grid & Aggregation Engine', () => {
  it('builds exact Sunday-to-Saturday grids across 28, 29 (leap year), 30, and 31 day months', () => {
    // Leap year February 2028 (starts Tuesday, 29 days)
    const feb2028 = buildMonthCalendarGrid(2028, 2, '2028-02-29');
    expect(feb2028.monthStart).toBe('2028-02-01');
    expect(feb2028.monthEnd).toBe('2028-02-29');
    expect(feb2028.cells).toHaveLength(35);
    expect(feb2028.cells[0].weekdayIndex).toBe(0); // Sun
    expect(feb2028.cells[feb2028.cells.length - 1].weekdayIndex).toBe(6); // Sat
    expect(feb2028.cells.filter((c) => c.isCurrentMonth)).toHaveLength(29);
    expect(feb2028.cells.find((c) => c.date === '2028-02-29')?.isToday).toBe(true);

    // Non-leap February 2027 (28 days)
    const feb2027 = buildMonthCalendarGrid(2027, 2, '2027-02-10');
    expect(feb2027.cells.filter((c) => c.isCurrentMonth)).toHaveLength(28);

    // 6-row month (e.g., May 2027 starts Saturday, 31 days -> 42 cells)
    const may2027 = buildMonthCalendarGrid(2027, 5, '2027-05-01');
    expect(may2027.cells).toHaveLength(42);
    expect(may2027.cells.filter((c) => c.isCurrentMonth)).toHaveLength(31);

    // Month shifting wraps years cleanly
    expect(shiftCalendarMonth(2027, 1, -1)).toEqual({ year: 2026, month: 12 });
    expect(shiftCalendarMonth(2027, 12, 1)).toEqual({ year: 2028, month: 1 });
  });

  it('builds a 7-day Sunday-to-Saturday week strip around the selected date', () => {
    const strip = buildWeekStripForDate('2028-02-29', 2028, 2, '2028-02-29');
    expect(strip).toHaveLength(7);
    expect(strip[0].date).toBe('2028-02-27'); // Sunday
    expect(strip[0].weekdayIndex).toBe(0);
    expect(strip[2].date).toBe('2028-02-29'); // Tuesday
    expect(strip[6].date).toBe('2028-03-04'); // Saturday (next month overflow)
    expect(strip[6].isCurrentMonth).toBe(false);
  });

  it('aggregates recurring items, completed transactions, income, and goal reminders on the same day without duplicates', () => {
    const schedules: RecurringExpenseSchedule[] = [
      {
        id: 'sched-rent',
        userId: 'user-1',
        accountId: 'acc-1',
        name: 'Apartment Rent',
        amount: 20000,
        category: 'Bills & Utilities',
        frequency: 'monthly',
        kind: 'bill',
        startDate: '2027-02-15',
        nextDueDate: '2027-02-15',
        status: 'active',
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z',
      },
      {
        id: 'sched-netflix',
        userId: 'user-1',
        accountId: 'acc-1',
        name: 'Netflix',
        amount: 649,
        category: 'Entertainment',
        frequency: 'monthly',
        kind: 'subscription',
        startDate: '2027-01-10',
        nextDueDate: '2027-03-10',
        status: 'active',
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z',
      },
      {
        id: 'sched-paused',
        userId: 'user-1',
        accountId: 'acc-1',
        name: 'Paused Magazine',
        amount: 299,
        category: 'Other',
        frequency: 'monthly',
        kind: 'subscription',
        startDate: '2027-01-15',
        status: 'paused',
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z',
      },
      {
        id: 'sched-cancelled',
        userId: 'user-1',
        accountId: 'acc-1',
        name: 'Old Gym',
        amount: 1200,
        category: 'Healthcare',
        frequency: 'monthly',
        kind: 'subscription',
        startDate: '2027-01-05',
        status: 'cancelled',
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z',
      },
    ];

    const occurrences: RecurringPaymentOccurrence[] = [
      {
        id: 'occ-netflix-feb',
        userId: 'user-1',
        scheduleId: 'sched-netflix',
        accountId: 'acc-1',
        scheduledDate: '2027-02-10',
        amount: 649,
        status: 'completed',
        paidAt: '2027-02-10T09:00:00.000Z',
        transactionId: 'tx-linked-netflix',
        createdAt: '2027-02-10T09:00:00.000Z',
        updatedAt: '2027-02-10T09:00:00.000Z',
      },
      {
        id: 'occ-gym-feb',
        userId: 'user-1',
        scheduleId: 'sched-cancelled',
        accountId: 'acc-1',
        scheduledDate: '2027-02-05',
        amount: 1200,
        status: 'completed',
        paidAt: '2027-02-05T09:00:00.000Z',
        createdAt: '2027-02-05T09:00:00.000Z',
        updatedAt: '2027-02-05T09:00:00.000Z',
      },
    ];

    const transactions: Transaction[] = [
      // Linked transaction for Netflix on Feb 10 — MUST be deduplicated (not counted twice!)
      {
        id: 'tx-linked-netflix',
        userId: 'user-1',
        accountId: 'acc-1',
        title: 'Netflix',
        amount: 649,
        transactionType: 'expense',
        category: 'Entertainment',
        transactionDate: '2027-02-10',
        createdAt: '2027-02-10T09:00:00.000Z',
        updatedAt: '2027-02-10T09:00:00.000Z',
      },
      // Normal expense + income on Feb 15 (same day as Rent due + Goal reminder)
      {
        id: 'tx-coffee',
        userId: 'user-1',
        accountId: 'acc-1',
        title: 'Blue Tokai Coffee',
        amount: 350,
        transactionType: 'expense',
        category: 'Food & Dining',
        transactionDate: '2027-02-15',
        createdAt: '2027-02-15T08:00:00.000Z',
        updatedAt: '2027-02-15T08:00:00.000Z',
      },
      {
        id: 'tx-freelance',
        userId: 'user-1',
        accountId: 'acc-1',
        title: 'Design Retainer',
        amount: 30000,
        transactionType: 'income',
        category: 'Freelance',
        transactionDate: '2027-02-15',
        createdAt: '2027-02-15T10:00:00.000Z',
        updatedAt: '2027-02-15T10:00:00.000Z',
      },
    ];

    const goals: SavingsGoal[] = [
      {
        id: 'goal-1',
        userId: 'user-1',
        name: 'Japan Trip',
        targetAmount: 100000,
        savedAmount: 40000,
        targetDate: '2027-02-28',
        icon: 'vacation',
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z',
      },
    ];

    const recurringGoalRules: RecurringContribution[] = [
      {
        id: 'grule-1',
        userId: 'user-1',
        goalId: 'goal-1',
        sourceAccountId: 'acc-1',
        amount: 5000,
        frequency: 'monthly',
        startDate: '2027-01-15',
        nextRunDate: '2027-02-15',
        isEnabled: true,
        createdAt: '2027-01-01T00:00:00.000Z',
        updatedAt: '2027-01-01T00:00:00.000Z',
      },
    ];

    const data = buildFinancialCalendarMonthData({
      year: 2027,
      month: 2,
      today: '2027-02-15',
      accounts: TEST_ACCOUNTS,
      transactions,
      recurringSchedules: schedules,
      recurringOccurrences: occurrences,
      goals,
      recurringGoalRules,
    });

    // Feb 10: Netflix appears ONCE (deduplicated linked transaction!)
    const feb10 = data.itemsByDate['2027-02-10'] || [];
    expect(feb10).toHaveLength(1);
    expect(feb10[0].badge).toBe('completed');
    expect(data.daySummaries['2027-02-10'].completedOut).toBe(649);

    // Feb 05: Historical completed occurrence from cancelled Old Gym is preserved
    const feb05 = data.itemsByDate['2027-02-05'] || [];
    expect(feb05).toHaveLength(1);
    expect(feb05[0].title).toBe('Old Gym');
    expect(feb05[0].badge).toBe('completed');

    // Feb 15: Rent (due 20000) + Coffee (completed 350) + Freelance (income 30000) + Goal Allocation (5000)
    // Paused Magazine must NOT appear!
    const feb15 = data.itemsByDate['2027-02-15'] || [];
    expect(feb15).toHaveLength(4);
    expect(new Set(feb15.map((i) => i.id)).size).toBe(4);
    expect(feb15.some((i) => i.title === 'Paused Magazine')).toBe(false);

    const feb15Summary = data.daySummaries['2027-02-15'];
    expect(feb15Summary.dueAndScheduledOut).toBe(20000);
    expect(feb15Summary.completedOut).toBe(350);
    expect(feb15Summary.expectedTotalOut).toBe(20350);
    expect(feb15Summary.incomeTotal).toBe(30000);
    expect(feb15Summary.goalRemindersTotal).toBe(5000);
    expect(feb15Summary.netCashFlow).toBe(9650);
    expect(feb15Summary.dots).toEqual(['due_or_expense', 'income', 'goal']);

    // Filters work accurately
    expect(filterCalendarItems(feb15, 'due_scheduled')).toHaveLength(1);
    expect(filterCalendarItems(feb15, 'completed')).toHaveLength(1);
    expect(filterCalendarItems(feb15, 'income_goals')).toHaveLength(2);

    // Feb 28: Goal Target Date reminder with remaining 60000
    const feb28 = data.itemsByDate['2027-02-28'] || [];
    expect(feb28).toHaveLength(1);
    expect(feb28[0].source).toBe('goal_target');
    expect(feb28[0].amount).toBe(60000);
  });

  it('evaluates deliberate horizontal month swipes while ignoring vertical scroll, taps, and multi-touch', () => {
    // Swipe left -> next month (+1)
    expect(
      evaluateHorizontalSwipe({ deltaX: -68, deltaY: 12, durationMs: 260 })
    ).toBe(1);

    // Swipe right -> previous month (-1)
    expect(
      evaluateHorizontalSwipe({ deltaX: 64, deltaY: -10, durationMs: 280 })
    ).toBe(-1);

    // Quick deliberate flick (>= 32px with velocity >= 0.35 px/ms)
    expect(
      evaluateHorizontalSwipe({ deltaX: -38, deltaY: 6, durationMs: 80 })
    ).toBe(1);

    // Vertical scroll or diagonal scroll must NOT trigger month switch
    expect(
      evaluateHorizontalSwipe({ deltaX: -55, deltaY: 50, durationMs: 200 })
    ).toBe(0);
    expect(
      evaluateHorizontalSwipe({ deltaX: 12, deltaY: -95, durationMs: 180 })
    ).toBe(0);

    // Short tap jitter must NOT trigger month switch
    expect(
      evaluateHorizontalSwipe({ deltaX: -14, deltaY: 2, durationMs: 90 })
    ).toBe(0);

    // Multi-touch pinch must NOT trigger month switch
    expect(
      evaluateHorizontalSwipe({
        deltaX: -90,
        deltaY: 4,
        durationMs: 160,
        isMultiTouch: true,
      })
    ).toBe(0);
  });

  it('builds a rolling 7-day upcoming window across month/year boundaries with dots, due totals, and ordered items', () => {
    const schedules: RecurringExpenseSchedule[] = [
      {
        id: 'sched-spotify',
        userId: 'user-1',
        accountId: 'acc-1',
        name: 'Spotify',
        amount: 199,
        category: 'Entertainment',
        frequency: 'monthly',
        kind: 'subscription',
        startDate: '2026-12-29',
        nextDueDate: '2026-12-29',
        status: 'active',
        createdAt: '2026-11-01T00:00:00.000Z',
        updatedAt: '2026-11-01T00:00:00.000Z',
      },
      {
        id: 'sched-rent',
        userId: 'user-1',
        accountId: 'acc-1',
        name: 'Rent',
        amount: 15000,
        category: 'Bills & Utilities',
        frequency: 'monthly',
        kind: 'bill',
        startDate: '2027-01-01',
        nextDueDate: '2027-01-01',
        status: 'active',
        createdAt: '2026-11-01T00:00:00.000Z',
        updatedAt: '2026-11-01T00:00:00.000Z',
      },
      {
        id: 'sched-outside',
        userId: 'user-1',
        accountId: 'acc-1',
        name: 'Outside Window Bill',
        amount: 999,
        category: 'Bills & Utilities',
        frequency: 'monthly',
        kind: 'bill',
        startDate: '2027-01-10',
        nextDueDate: '2027-01-10',
        status: 'active',
        createdAt: '2026-11-01T00:00:00.000Z',
        updatedAt: '2026-11-01T00:00:00.000Z',
      },
    ];

    const windowData = buildUpcomingWindow({
      today: '2026-12-29',
      windowDays: 7,
      accounts: TEST_ACCOUNTS,
      transactions: [],
      recurringSchedules: schedules,
      recurringOccurrences: [],
      goals: [],
      recurringGoalRules: [],
    });

    expect(windowData.days).toHaveLength(7);
    expect(windowData.windowStart).toBe('2026-12-29');
    expect(windowData.windowEnd).toBe('2027-01-04');
    expect(windowData.days[0]).toMatchObject({
      date: '2026-12-29',
      dayNumber: 29,
      isToday: true,
      dots: ['due_or_expense'],
    });
    expect(windowData.days[3]).toMatchObject({
      date: '2027-01-01',
      dayNumber: 1,
      isToday: false,
      dots: ['scheduled'],
    });
    expect(windowData.dueTotal).toBe(15199);
    expect(windowData.itemCount).toBe(2);
    expect(windowData.upcomingItems.map((i) => i.title)).toEqual([
      'Spotify',
      'Rent',
    ]);
  });
});
