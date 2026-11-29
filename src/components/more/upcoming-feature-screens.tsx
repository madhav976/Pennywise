'use client';

import React from 'react';
import {
  ArrowRight,
  Calendar,
  Clock,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { usePennywise } from '@/context/pennywise-context';
export { RecurringSubscriptionsScreen } from '@/components/recurring/recurring-subscriptions-screen';

export function FinancialCalendarScreen() {
  const { setActiveTab } = usePennywise();

  const plannedHighlights = [
    {
      icon: Calendar,
      title: 'Day-by-Day Cash Flow',
      description:
        'See expenses, income deposits, and transfers mapped cleanly onto each day of the month.',
    },
    {
      icon: Clock,
      title: 'Due-Date Timeline',
      description:
        'Preview upcoming goal allocations and recurring obligations before balances are impacted.',
    },
    {
      icon: TrendingUp,
      title: 'Spending Rhythm Insights',
      description:
        'Spot high-spend days and no-spend streaks at a glance across your monthly calendar.',
    },
  ];

  return (
    <div className="space-y-4">
      {/* Header */}
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-[#191B19] tracking-tight">
            Financial Calendar
          </h1>
          <p className="text-xs text-[#777F77] mt-0.5">
            Visualize income, bills, and daily spending by date
          </p>
        </div>
        <div className="w-10 h-10 rounded-2xl bg-white border border-[#E7EBE5] flex items-center justify-center text-[#191B19] shadow-xs shrink-0">
          <Calendar className="w-5 h-5" />
        </div>
      </header>

      {/* Hero Card */}
      <section className="rounded-[28px] bg-[#191B19] text-white p-5 shadow-pw-elevated relative overflow-hidden">
        <div className="flex items-center justify-between gap-2 mb-4">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#DFFF52] text-[#191B19] text-[11px] font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Coming Soon</span>
          </span>
          <span className="text-[11px] text-white/60 font-medium">
            Planned Module
          </span>
        </div>

        <h2 className="text-lg font-bold tracking-tight leading-snug">
          Your monthly money timeline is coming soon
        </h2>
        <p className="text-xs text-white/75 mt-2 leading-relaxed">
          Soon you&apos;ll be able to explore your financial activity on an interactive calendar with daily totals, paydays, and upcoming commitments.
        </p>

        <div className="mt-4 pt-4 border-t border-white/10 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('transactions')}
            className="px-3.5 py-2 rounded-full bg-[#DFFF52] text-[#191B19] text-xs font-semibold inline-flex items-center gap-1.5 active:scale-95 transition-transform"
          >
            <span>Browse Transactions</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            className="px-3.5 py-2 rounded-full bg-white/10 hover:bg-white/15 text-white text-xs font-medium inline-flex items-center gap-1.5 active:scale-95 transition-all"
          >
            <span>Back to Home</span>
          </button>
        </div>
      </section>

      {/* Planned Highlights */}
      <section className="bg-white rounded-[24px] p-4 sm:p-5 border border-[#E7EBE5] shadow-xs space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-[#777F77]">
          What&apos;s Planned
        </h3>
        <div className="space-y-3">
          {plannedHighlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="flex items-start gap-3 p-3 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5]"
              >
                <div className="w-9 h-9 rounded-xl bg-white border border-[#E7EBE5] flex items-center justify-center text-[#191B19] shrink-0">
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#191B19]">
                    {item.title}
                  </p>
                  <p className="text-[11px] text-[#777F77] mt-0.5 leading-relaxed">
                    {item.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
