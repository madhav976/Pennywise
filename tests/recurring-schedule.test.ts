import { describe, expect, it } from 'vitest';
import {
  addMonthsClamped,
  buildRecurringHomeSummary,
  calculateRecurringCommitmentSummary,
  computeNextDueDate,
  deriveOccurrencesInRange,
  getOccurrenceDateAtStep,
  getScheduleDisplayState,
  listScheduleDatesInRange,
  parseCalendarDate,
  validateRecurringScheduleInput,
} from '@/lib/recurring-schedule';
import type {
  RecurringExpenseSchedule,
  RecurringPaymentOccurrence,
} from '@/types/pennywise';

function makeSchedule(
  overrides: Partial<RecurringExpenseSchedule> = {}
): RecurringExpenseSchedule {
  return {
    id: 'sched-1',
    userId: 'user-1',
    accountId: 'acc-1',
    name: 'Netflix',
    amount: 649,
    category: 'Entertainment',
    frequency: 'monthly',
    kind: 'subscription',
    startDate: '2027-01-31',
    status: 'active',
    createdAt: '2027-01-01T00:00:00.000Z',
    updatedAt: '2027-01-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeOccurrence(
  overrides: Partial<RecurringPaymentOccurrence> = {}
): RecurringPaymentOccurrence {
  return {
    id: 'occ-1',
    userId: 'user-1',
    scheduleId: 'sched-1',
    accountId: 'acc-1',
    scheduledDate: '2027-01-31',
    amount: 649,
    status: 'completed',
    paidAt: '2027-01-31T10:00:00.000Z',
    createdAt: '2027-01-31T10:00:00.000Z',
    updatedAt: '2027-01-31T10:00:00.000Z',
    ...overrides,
  };
}

describe('Recurring Schedule Recurrence Engine', () => {
  it('validates strict calendar dates and rejects impossible dates', () => {
    expect(parseCalendarDate('2028-02-29')).toEqual({
      year: 2028,
      month: 2,
      day: 29,
    });
    expect(parseCalendarDate('2027-02-29')).toBeNull();
    expect(parseCalendarDate('2026-02-30')).toBeNull();
    expect(parseCalendarDate('2026-13-01')).toBeNull();
    expect(parseCalendarDate('not-a-date')).toBeNull();
  });

  it('clamps month-end anchor dates without drifting on subsequent months', () => {
    // Non-leap year 2027: Jan 31 -> Feb 28 -> Mar 31 -> Apr 30 -> May 31
    expect(addMonthsClamped('2027-01-31', 0)).toBe('2027-01-31');
    expect(addMonthsClamped('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonthsClamped('2027-01-31', 2)).toBe('2027-03-31');
    expect(addMonthsClamped('2027-01-31', 3)).toBe('2027-04-30');
    expect(addMonthsClamped('2027-01-31', 4)).toBe('2027-05-31');

    // Leap year 2028: Jan 31 -> Feb 29 -> Mar 31
    expect(addMonthsClamped('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonthsClamped('2028-01-31', 2)).toBe('2028-03-31');
  });

  it('computes daily, weekly, monthly, quarterly, and yearly intervals accurately including leap years', () => {
    expect(getOccurrenceDateAtStep('2027-01-30', 'daily', 3)).toBe('2027-02-02');
    expect(getOccurrenceDateAtStep('2027-01-25', 'weekly', 2)).toBe('2027-02-08');
    expect(getOccurrenceDateAtStep('2027-01-31', 'quarterly', 1)).toBe('2027-04-30');
    expect(getOccurrenceDateAtStep('2027-01-31', 'quarterly', 2)).toBe('2027-07-31');

    // Yearly on leap day Feb 29 -> Feb 28 in non-leap years -> Feb 29 again in 2032
    expect(getOccurrenceDateAtStep('2028-02-29', 'yearly', 1)).toBe('2029-02-28');
    expect(getOccurrenceDateAtStep('2028-02-29', 'yearly', 4)).toBe('2032-02-29');
  });

  it('respects endDate boundaries and returns null once schedule term ends', () => {
    const dates = listScheduleDatesInRange({
      startDate: '2027-01-31',
      endDate: '2027-03-31',
      frequency: 'monthly',
      rangeStart: '2027-01-01',
      rangeEnd: '2027-12-31',
    });
    expect(dates).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);

    const schedule = makeSchedule({
      startDate: '2027-01-31',
      endDate: '2027-02-28',
      frequency: 'monthly',
    });
    expect(
      computeNextDueDate(schedule, [
        makeOccurrence({ scheduledDate: '2027-01-31', status: 'completed' }),
      ])
    ).toBe('2027-02-28');
    expect(
      computeNextDueDate(schedule, [
        makeOccurrence({ scheduledDate: '2027-01-31', status: 'completed' }),
        makeOccurrence({
          id: 'occ-2',
          scheduledDate: '2027-02-28',
          status: 'completed',
        }),
      ])
    ).toBeNull();
  });

  it('recalculates nextDueDate cleanly after completed/skipped occurrences and returns null when cancelled', () => {
    const active = makeSchedule({
      startDate: '2027-01-31',
      frequency: 'monthly',
      status: 'active',
    });

    expect(computeNextDueDate(active, [])).toBe('2027-01-31');
    expect(
      computeNextDueDate(active, [
        makeOccurrence({ scheduledDate: '2027-01-31', status: 'completed' }),
      ])
    ).toBe('2027-02-28');
    expect(
      computeNextDueDate(active, [
        makeOccurrence({ scheduledDate: '2027-01-31', status: 'completed' }),
        makeOccurrence({
          id: 'occ-2',
          scheduledDate: '2027-02-28',
          status: 'skipped',
        }),
      ])
    ).toBe('2027-03-31');

    // Editing frequency to quarterly preserves past history and advances to next quarterly occurrence after Feb 28
    expect(
      computeNextDueDate(
        { ...active, frequency: 'quarterly' },
        [
          makeOccurrence({ scheduledDate: '2027-01-31', status: 'completed' }),
          makeOccurrence({
            id: 'occ-2',
            scheduledDate: '2027-02-28',
            status: 'completed',
          }),
        ]
      )
    ).toBe('2027-04-30');

    // Cancelled schedules have no future due date
    expect(
      computeNextDueDate({ ...active, status: 'cancelled' }, [])
    ).toBeNull();
  });

  it('derives occurrences in a calendar range preserving historical amounts and never fabricating fake completed items', () => {
    const editedActiveSchedule = makeSchedule({
      id: 'sched-netflix',
      name: 'Netflix Premium',
      amount: 799, // edited upward from 649 after Jan was already paid
      startDate: '2027-01-15',
      nextDueDate: '2027-02-15',
      status: 'active',
    });

    const cancelledSchedule = makeSchedule({
      id: 'sched-gym',
      name: 'Old Gym',
      amount: 1500,
      startDate: '2027-01-05',
      status: 'cancelled',
    });

    const persisted: RecurringPaymentOccurrence[] = [
      makeOccurrence({
        id: 'occ-jan-netflix',
        scheduleId: 'sched-netflix',
        scheduledDate: '2027-01-15',
        amount: 649, // historical paid amount must remain 649, NOT 799
        status: 'completed',
        transactionId: 'tx-100',
      }),
      makeOccurrence({
        id: 'occ-jan-gym',
        scheduleId: 'sched-gym',
        scheduledDate: '2027-01-05',
        amount: 1500,
        status: 'completed',
      }),
    ];

    const derived = deriveOccurrencesInRange({
      schedules: [editedActiveSchedule, cancelledSchedule],
      persistedOccurrences: persisted,
      rangeStart: '2027-01-01',
      rangeEnd: '2027-03-31',
      today: '2027-02-20',
    });

    // Cancelled gym has ONLY its historical Jan 5 completed record (no Feb/Mar obligations)
    const gymItems = derived.filter((d) => d.scheduleId === 'sched-gym');
    expect(gymItems).toHaveLength(1);
    expect(gymItems[0].status).toBe('completed');
    expect(gymItems[0].amount).toBe(1500);

    // Netflix has:
    // - Jan 15: completed at historical 649
    // - Feb 15: due + overdue (since today is Feb 20) at new 799
    // - Mar 15: scheduled (future) at new 799
    const netflixItems = derived.filter((d) => d.scheduleId === 'sched-netflix');
    expect(netflixItems).toHaveLength(3);
    expect(netflixItems[0]).toMatchObject({
      scheduledDate: '2027-01-15',
      status: 'completed',
      amount: 649,
      isOverdue: false,
      transactionId: 'tx-100',
    });
    expect(netflixItems[1]).toMatchObject({
      scheduledDate: '2027-02-15',
      status: 'due',
      amount: 799,
      isOverdue: true,
    });
    expect(netflixItems[2]).toMatchObject({
      scheduledDate: '2027-03-15',
      status: 'scheduled',
      amount: 799,
      isOverdue: false,
    });
  });

  it('derives schedule display states and normalized monthly/annual commitment summaries', () => {
    const schedules: RecurringExpenseSchedule[] = [
      makeSchedule({
        id: 's-monthly',
        amount: 1000,
        frequency: 'monthly',
        startDate: '2027-01-10',
        nextDueDate: '2027-02-10',
        status: 'active',
      }),
      makeSchedule({
        id: 's-yearly',
        amount: 12000,
        frequency: 'yearly',
        startDate: '2027-02-15',
        nextDueDate: '2027-02-15',
        status: 'active',
      }),
      makeSchedule({
        id: 's-paused',
        amount: 5000,
        frequency: 'monthly',
        status: 'paused',
      }),
      makeSchedule({
        id: 's-cancelled',
        amount: 3000,
        frequency: 'monthly',
        status: 'cancelled',
      }),
    ];

    expect(
      getScheduleDisplayState(schedules[0], [], '2027-02-12').displayStatus
    ).toBe('overdue');
    expect(
      getScheduleDisplayState(schedules[1], [], '2027-02-15').displayStatus
    ).toBe('due');

    const summary = calculateRecurringCommitmentSummary(
      schedules,
      [],
      '2027-02-12'
    );
    // Active = 1000/mo (12000/yr) + 12000/yr (1000/mo) = 2000/mo, 24000/yr
    expect(summary.monthlyTotal).toBe(2000);
    expect(summary.annualTotal).toBe(24000);
    expect(summary.activeCount).toBe(2);
    expect(summary.dueNowCount).toBe(1);
    expect(summary.upcoming7DaysCount).toBe(1);
    expect(summary.pausedCount).toBe(1);
    expect(summary.cancelledCount).toBe(1);
  });

  it('rejects invalid schedule inputs cleanly', () => {
    expect(
      validateRecurringScheduleInput({
        name: '   ',
        amount: 500,
        category: 'Bills & Utilities',
        accountId: 'acc-1',
        frequency: 'monthly',
        startDate: '2027-01-01',
      }).valid
    ).toBe(false);

    expect(
      validateRecurringScheduleInput({
        name: 'Rent',
        amount: 0,
        category: 'Bills & Utilities',
        accountId: 'acc-1',
        frequency: 'monthly',
        startDate: '2027-01-01',
      }).valid
    ).toBe(false);

    expect(
      validateRecurringScheduleInput({
        name: 'Rent',
        amount: Number.NaN,
        category: 'Bills & Utilities',
        accountId: 'acc-1',
        frequency: 'monthly',
        startDate: '2027-01-01',
      }).valid
    ).toBe(false);

    const badRange = validateRecurringScheduleInput({
      name: 'EMI',
      amount: 5000,
      category: 'Bills & Utilities',
      accountId: 'acc-1',
      frequency: 'monthly',
      startDate: '2027-05-01',
      endDate: '2027-04-30',
    });
    expect(badRange.valid).toBe(false);
    expect(badRange.error).toContain('End date');
  });

  it('builds a compact home recurring summary with active count, monthly total, due-now count, and nearest active bill', () => {
    // Empty schedules -> zeroed summary
    expect(buildRecurringHomeSummary([], [], '2027-02-10')).toEqual({
      activeCount: 0,
      dueNowCount: 0,
      monthlyTotal: 0,
      nextBill: null,
    });

    const schedules: RecurringExpenseSchedule[] = [
      makeSchedule({
        id: 's-later',
        name: 'Internet',
        amount: 999,
        frequency: 'monthly',
        startDate: '2027-02-20',
        nextDueDate: '2027-02-20',
        status: 'active',
      }),
      makeSchedule({
        id: 's-soon',
        name: 'Netflix',
        amount: 649,
        frequency: 'monthly',
        startDate: '2027-02-14',
        nextDueDate: '2027-02-14',
        status: 'active',
      }),
      makeSchedule({
        id: 's-paused-earlier',
        name: 'Paused Gym',
        amount: 1500,
        frequency: 'monthly',
        startDate: '2027-02-11',
        nextDueDate: '2027-02-11',
        status: 'paused',
      }),
    ];

    // No due bills yet -> picks nearest active scheduled bill (Netflix on Feb 14, ignoring paused Feb 11)
    const normal = buildRecurringHomeSummary(schedules, [], '2027-02-10');
    expect(normal.activeCount).toBe(2);
    expect(normal.dueNowCount).toBe(0);
    expect(normal.monthlyTotal).toBe(1648);
    expect(normal.nextBill).toMatchObject({
      scheduleId: 's-soon',
      name: 'Netflix',
      nextDueDate: '2027-02-14',
      displayStatus: 'scheduled',
      daysUntilDue: 4,
    });

    // When today reaches Feb 15 -> Netflix becomes overdue and dueNowCount rises to 1
    const alert = buildRecurringHomeSummary(schedules, [], '2027-02-15');
    expect(alert.dueNowCount).toBe(1);
    expect(alert.nextBill?.displayStatus).toBe('overdue');
  });
});
