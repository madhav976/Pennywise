'use client';

import React, { useMemo } from 'react';
import { ChevronRight, Plus, Repeat } from 'lucide-react';
import { usePennywise } from '@/context/pennywise-context';
import { formatCurrency } from '@/lib/money';
import {
  buildRecurringHomeSummary,
  formatCalendarDateShort,
  getLocalTodayDateString,
} from '@/lib/recurring-schedule';

export function HomeRecurringWidget() {
  const {
    user,
    isDataLoading,
    recurringSchedules,
    recurringOccurrences,
    setActiveTab,
  } = usePennywise();

  const currency = user?.currency || 'INR';
  const today = useMemo(() => getLocalTodayDateString(), []);

  const summary = useMemo(
    () =>
      buildRecurringHomeSummary(recurringSchedules, recurringOccurrences, today),
    [recurringSchedules, recurringOccurrences, today]
  );

  if (isDataLoading) {
    return (
      <div
        aria-busy="true"
        aria-label="Loading recurring bills summary"
        className="h-[68px] rounded-[24px] bg-white border border-[#E7EBE5] px-4 flex items-center justify-between gap-3 animate-fadeIn"
      >
        <div className="flex items-center gap-3 flex-1">
          <div className="w-9 h-9 rounded-2xl animate-pwSkeleton shrink-0" />
          <div className="space-y-1.5 flex-1">
            <div className="h-3 w-24 rounded-full animate-pwSkeleton" />
            <div className="h-2.5 w-32 rounded-full animate-pwSkeleton" />
          </div>
        </div>
        <div className="h-6 w-24 rounded-full animate-pwSkeleton shrink-0" />
      </div>
    );
  }

  // Empty state: single compact row inviting the user to add recurring bills
  if (summary.activeCount === 0) {
    return (
      <button
        type="button"
        onClick={() => setActiveTab('recurring')}
        className="w-full min-h-[64px] px-4 py-3 rounded-[24px] bg-white border border-[#E7EBE5] shadow-pw-card flex items-center justify-between gap-3 text-left active:scale-[0.99] transition-all"
      >
        <div className="flex items-center gap-3 min-w-0">
          <span className="w-9 h-9 rounded-2xl bg-[#EBF0E9] text-[#191B19] flex items-center justify-center shrink-0">
            <Repeat className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[#191B19] leading-tight">
              Recurring
            </p>
            <p className="text-[11px] text-[#777F77] truncate mt-0.5">
              Track subscriptions &amp; bills
            </p>
          </div>
        </div>

        <span className="px-3 py-1.5 rounded-full bg-[#191B19] text-[#DFFF52] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0">
          <Plus className="w-3 h-3 stroke-[2.5]" />
          <span>Add</span>
        </span>
      </button>
    );
  }

  const hasDueAlert = summary.dueNowCount > 0;
  const nextBillDateLabel = summary.nextBill
    ? summary.nextBill.nextDueDate === today
      ? 'Today'
      : formatCalendarDateShort(summary.nextBill.nextDueDate)
    : null;

  return (
    <button
      type="button"
      onClick={() => setActiveTab('recurring')}
      aria-label={`Open recurring payments: ${summary.activeCount} active, ${formatCurrency(
        summary.monthlyTotal,
        currency
      )} per month`}
      className={`w-full min-h-[68px] px-4 py-3 rounded-[24px] flex items-center justify-between gap-2.5 text-left active:scale-[0.99] transition-all ${
        hasDueAlert
          ? 'bg-[#DFFF52] border border-[#CBEB3B] text-[#191B19] shadow-pw-card'
          : 'bg-white border border-[#E7EBE5] text-[#191B19] shadow-pw-card'
      }`}
    >
      {/* Left: Icon + Title + Commitment Summary */}
      <div className="flex items-center gap-2.5 min-w-0 shrink-0">
        <span
          className={`w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${
            hasDueAlert
              ? 'bg-[#191B19] text-[#DFFF52]'
              : 'bg-[#EBF0E9] text-[#191B19]'
          }`}
        >
          <Repeat className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-bold leading-tight text-[#191B19]">
            Recurring
          </p>
          <p
            className={`text-[11px] font-medium mt-0.5 whitespace-nowrap ${
              hasDueAlert ? 'text-[#191B19]/80' : 'text-[#777F77]'
            }`}
          >
            {summary.activeCount} active ·{' '}
            {formatCurrency(summary.monthlyTotal, currency)}/mo
          </p>
        </div>
      </div>

      {/* Right: Urgent Due Alert OR Next Bill Chip */}
      <div className="flex items-center gap-1 min-w-0 justify-end">
        {hasDueAlert ? (
          <span className="px-2.5 py-1 rounded-full bg-[#191B19] text-[#DFFF52] text-[10px] font-semibold inline-flex items-center gap-1 shrink-0">
            <span>{summary.dueNowCount} due now</span>
            <span>· Review</span>
          </span>
        ) : summary.nextBill ? (
          <span className="px-2.5 py-1 rounded-full bg-[#F5F7F3] border border-[#E7EBE5] text-[10px] font-semibold text-[#191B19] truncate max-w-[155px]">
            Next: {summary.nextBill.name} · {nextBillDateLabel}
          </span>
        ) : null}
        <ChevronRight
          className={`w-4 h-4 shrink-0 ${
            hasDueAlert ? 'text-[#191B19]' : 'text-[#777F77]'
          }`}
        />
      </div>
    </button>
  );
}
