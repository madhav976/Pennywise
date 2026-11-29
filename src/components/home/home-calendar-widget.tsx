'use client';

import React, { useMemo } from 'react';
import { ArrowUpRight, Calendar, Plus } from 'lucide-react';
import { usePennywise } from '@/context/pennywise-context';
import {
  buildUpcomingWindow,
  type CalendarEventDotKind,
  type FinancialCalendarItem,
} from '@/lib/financial-calendar';
import { formatCurrency } from '@/lib/money';
import {
  formatCalendarDateShort,
  getLocalTodayDateString,
} from '@/lib/recurring-schedule';

function getDotColorClass(dotKind: CalendarEventDotKind, isToday: boolean): string {
  if (isToday) {
    switch (dotKind) {
      case 'due_or_expense':
        return 'bg-[#FF8A8E]';
      case 'scheduled':
        return 'bg-[#F8C268]';
      case 'income':
        return 'bg-[#DFFF52]';
      case 'goal':
        return 'bg-[#B9D99B]';
    }
  }
  switch (dotKind) {
    case 'due_or_expense':
      return 'bg-[#D65A5A]';
    case 'scheduled':
      return 'bg-[#D98A3C]';
    case 'income':
      return 'bg-[#2E7D32]';
    case 'goal':
      return 'bg-[#6BA353]';
  }
}

function getCompactBadgeStyle(item: FinancialCalendarItem): {
  label: string;
  className: string;
} {
  switch (item.badge) {
    case 'overdue':
      return {
        label: 'Overdue',
        className: 'bg-[#FFEFEF] text-[#B42318] border border-[#F5C2C7]',
      };
    case 'due':
      return {
        label: 'Due',
        className: 'bg-[#FEF6E7] text-[#9A5B13] border border-[#F3D7A5]',
      };
    case 'scheduled':
      return {
        label: 'Sched.',
        className: 'bg-[#F5F7F3] text-[#191B19] border border-[#D8DFD4]',
      };
    case 'income':
      return {
        label: 'Income',
        className: 'bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9]',
      };
    case 'goal':
      return {
        label: 'Goal',
        className: 'bg-[#F3FAD8] text-[#3D570B] border border-[#D9EB9B]',
      };
    default:
      return {
        label: 'Paid',
        className: 'bg-[#EBF0E9] text-[#191B19] border border-[#D8DFD4]',
      };
  }
}

export function HomeCalendarWidget() {
  const {
    user,
    isDataLoading,
    accounts,
    transactions,
    goals,
    recurringRules,
    recurringSchedules,
    recurringOccurrences,
    openCalendarOnDate,
    setActiveTab,
  } = usePennywise();

  const currency = user?.currency || 'INR';
  const today = useMemo(() => getLocalTodayDateString(), []);

  const windowData = useMemo(
    () =>
      buildUpcomingWindow({
        today,
        windowDays: 7,
        accounts,
        transactions,
        recurringSchedules,
        recurringOccurrences,
        goals,
        recurringGoalRules: recurringRules,
      }),
    [
      today,
      accounts,
      transactions,
      recurringSchedules,
      recurringOccurrences,
      goals,
      recurringRules,
    ]
  );

  if (isDataLoading) {
    return (
      <section aria-busy="true" aria-label="Loading financial calendar">
        <div className="bg-white rounded-[26px] p-4 border border-[#E7EBE5] shadow-pw-card space-y-3 animate-fadeIn">
          <div className="flex items-center justify-between">
            <div className="h-4 w-36 rounded-full animate-pwSkeleton" />
            <div className="h-4 w-14 rounded-full animate-pwSkeleton" />
          </div>
          <div className="grid grid-cols-7 gap-1.5">
            {Array.from({ length: 7 }).map((_, idx) => (
              <div key={idx} className="h-12 rounded-2xl animate-pwSkeleton" />
            ))}
          </div>
          <div className="h-8 w-full rounded-xl animate-pwSkeleton" />
        </div>
      </section>
    );
  }

  const previewItems = windowData.upcomingItems.slice(0, 2);

  return (
    <section className="space-y-2.5" aria-label="Financial Calendar overview">
      <div className="bg-white rounded-[26px] p-4 border border-[#E7EBE5] shadow-pw-card space-y-3">
        {/* Card Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="w-7 h-7 rounded-xl bg-[#EBF0E9] text-[#191B19] flex items-center justify-center shrink-0">
              <Calendar className="w-3.5 h-3.5" />
            </span>
            <h2 className="text-sm font-semibold text-[#191B19] truncate">
              Financial Calendar
            </h2>
            <span className="px-2 py-0.5 rounded-full bg-[#F5F7F3] border border-[#E7EBE5] text-[10px] font-semibold text-[#5A625A] shrink-0">
              Next 7 days
            </span>
          </div>

          <button
            type="button"
            onClick={() => openCalendarOnDate()}
            className="text-xs font-semibold text-[#191B19] inline-flex items-center gap-0.5 shrink-0 active:scale-95 transition-transform"
          >
            <span>Open</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Rolling 7-Day Strip */}
        <div className="grid grid-cols-7 gap-1">
          {windowData.days.map((day) => (
            <button
              key={day.date}
              type="button"
              onClick={() => openCalendarOnDate(day.date)}
              aria-label={`Open calendar for ${day.date}${
                day.itemCount > 0 ? `, ${day.itemCount} items` : ''
              }`}
              className={`py-2 px-0.5 rounded-2xl flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${
                day.isToday
                  ? 'bg-[#191B19] text-white shadow-xs'
                  : 'bg-[#F5F7F3] hover:bg-[#EBF0E9] text-[#191B19]'
              }`}
            >
              <span
                className={`text-[9px] font-semibold leading-none ${
                  day.isToday ? 'text-[#DFFF52]' : 'text-[#777F77]'
                }`}
              >
                {day.weekdayLabel}
              </span>
              <span className="text-xs font-bold leading-none tabular-nums">
                {day.dayNumber}
              </span>
              <span className="h-1.5 flex items-center justify-center gap-0.5">
                {day.dots.slice(0, 3).map((dotKind) => (
                  <span
                    key={dotKind}
                    className={`w-1 h-1 rounded-full ${getDotColorClass(
                      dotKind,
                      day.isToday
                    )}`}
                  />
                ))}
              </span>
            </button>
          ))}
        </div>

        {/* Summary Line & Next 2 Upcoming Items (or Empty State) */}
        {previewItems.length === 0 ? (
          <div className="pt-2 border-t border-[#E7EBE5] flex items-center justify-between gap-2">
            <p className="text-[11px] font-medium text-[#777F77]">
              Nothing scheduled this week
            </p>
            <button
              type="button"
              onClick={() => setActiveTab('recurring')}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#191B19] hover:text-[#2E7D32] shrink-0 active:scale-95 transition-transform"
            >
              <Plus className="w-3 h-3" />
              <span>Add recurring bill</span>
            </button>
          </div>
        ) : (
          <div className="pt-2 border-t border-[#E7EBE5] space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-[#191B19] truncate">
                {windowData.dueTotal > 0
                  ? `${formatCurrency(windowData.dueTotal, currency)} due in 7 days`
                  : 'Upcoming activity in 7 days'}
              </span>
              <span className="text-[#777F77] font-medium shrink-0">
                {windowData.itemCount}{' '}
                {windowData.itemCount === 1 ? 'item' : 'items'}
              </span>
            </div>

            <div className="space-y-1.5">
              {previewItems.map((item) => {
                const badge = getCompactBadgeStyle(item);
                const dateLabel =
                  item.date === today
                    ? 'Today'
                    : formatCalendarDateShort(item.date);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => openCalendarOnDate(item.date)}
                    className="w-full px-2.5 py-2 rounded-2xl bg-[#F5F7F3] hover:bg-[#EBF0E9] flex items-center justify-between gap-2 text-left active:scale-[0.99] transition-all"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <span className="text-[10px] font-semibold text-[#5A625A] w-11 shrink-0 tabular-nums">
                        {dateLabel}
                      </span>
                      <span className="text-xs font-semibold text-[#191B19] truncate">
                        {item.title}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {item.amount > 0 && (
                        <span className="text-xs font-bold text-[#191B19] tabular-nums">
                          {formatCurrency(item.amount, currency)}
                        </span>
                      )}
                      <span
                        className={`px-1.5 py-0.5 rounded-full text-[9px] font-semibold leading-none ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
