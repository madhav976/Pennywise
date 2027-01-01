'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  History,
  Landmark,
  Pause,
  Play,
  Plus,
  Receipt,
  Repeat,
  SkipForward,
  Trash2,
} from 'lucide-react';
import { usePennywise } from '@/context/pennywise-context';
import { getCategoryMeta } from '@/lib/categories';
import { formatCurrency } from '@/lib/money';
import {
  calculateRecurringCommitmentSummary,
  formatCalendarDateShort,
  formatFrequencyLabel,
  formatRecurringKindLabel,
  getLocalTodayDateString,
  getScheduleDisplayState,
  validateRecurringScheduleInput,
} from '@/lib/recurring-schedule';
import {
  EXPENSE_CATEGORIES,
  ExpenseCategoryName,
  RECURRING_EXPENSE_FREQUENCIES,
  RECURRING_PAYMENT_KINDS,
  RecurringExpenseFrequency,
  RecurringExpenseSchedule,
  RecurringPaymentKind,
} from '@/types/pennywise';
import {
  MobileBottomSheet,
  PwIcon,
  PwSpinner,
} from '@/components/ui/pw-icon';

type FilterTab = 'all' | 'due' | 'active' | 'paused' | 'cancelled';

export function RecurringSubscriptionsScreen() {
  const {
    user,
    accounts,
    isDataLoading,
    recurringSchedules,
    recurringOccurrences,
    createRecurringSchedule,
    updateRecurringSchedule,
    setRecurringScheduleStatus,
    deleteRecurringSchedule,
    markRecurringOccurrencePaid,
    skipRecurringOccurrence,
    setActiveTab,
    today,
  } = usePennywise();

  const currency = user?.currency || 'INR';

  // Filter state
  const [filter, setFilter] = useState<FilterTab>('all');

  // Create / Edit modal state
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingSchedule, setEditingSchedule] =
    useState<RecurringExpenseSchedule | null>(null);
  const [name, setName] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] =
    useState<ExpenseCategoryName>('Bills & Utilities');
  const [accountId, setAccountId] = useState('');
  const [frequency, setFrequency] =
    useState<RecurringExpenseFrequency>('monthly');
  const [kind, setKind] = useState<RecurringPaymentKind>('subscription');
  const [startDate, setStartDate] = useState(() => getLocalTodayDateString());
  const [endDate, setEndDate] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSavingForm, setIsSavingForm] = useState(false);
  const [confirmAction, setConfirmAction] = useState<'cancel' | 'delete' | null>(
    null
  );
  const [isLifecycleBusy, setIsLifecycleBusy] = useState(false);

  // Mark Paid modal state
  const [payingSchedule, setPayingSchedule] =
    useState<RecurringExpenseSchedule | null>(null);
  const [payingDueDate, setPayingDueDate] = useState('');
  const [paidAmount, setPaidAmount] = useState('');
  const [paidDateOverride, setPaidDate] = useState<string | null>(null);
  const paidDate = paidDateOverride ?? today;
  const [paidAccountId, setPaidAccountId] = useState('');
  const [recordTransaction, setRecordTransaction] = useState(true);
  const [paidNotes, setPaidNotes] = useState('');
  const [payError, setPayError] = useState<string | null>(null);
  const [isMarkingPaid, setIsMarkingPaid] = useState(false);

  // Skip & quick-status busy tracking per schedule ID
  const [busyScheduleId, setBusyScheduleId] = useState<string | null>(null);

  // History modal state
  const [historySchedule, setHistorySchedule] =
    useState<RecurringExpenseSchedule | null>(null);

  const summary = useMemo(
    () =>
      calculateRecurringCommitmentSummary(
        recurringSchedules,
        recurringOccurrences,
        today
      ),
    [recurringSchedules, recurringOccurrences, today]
  );

  const enrichedSchedules = useMemo(() => {
    const rankOrder = {
      overdue: 0,
      due: 1,
      scheduled: 2,
      paused: 3,
      ended: 4,
      cancelled: 5,
    };

    return recurringSchedules
      .map((schedule) => {
        const display = getScheduleDisplayState(
          schedule,
          recurringOccurrences,
          today
        );
        const scheduleOccs = recurringOccurrences
          .filter((o) => o.scheduleId === schedule.id)
          .sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate));
        const account = accounts.find((a) => a.id === schedule.accountId);
        return {
          schedule,
          display,
          occurrences: scheduleOccs,
          account,
        };
      })
      .sort((a, b) => {
        const rankDiff =
          rankOrder[a.display.displayStatus] - rankOrder[b.display.displayStatus];
        if (rankDiff !== 0) return rankDiff;
        const aDue = a.display.nextDueDate || '9999-12-31';
        const bDue = b.display.nextDueDate || '9999-12-31';
        if (aDue !== bDue) return aDue.localeCompare(bDue);
        return a.schedule.name.localeCompare(b.schedule.name);
      });
  }, [recurringSchedules, recurringOccurrences, accounts, today]);

  const filteredSchedules = useMemo(() => {
    switch (filter) {
      case 'due':
        return enrichedSchedules.filter(
          (item) =>
            item.display.displayStatus === 'due' ||
            item.display.displayStatus === 'overdue'
        );
      case 'active':
        return enrichedSchedules.filter(
          (item) => item.schedule.status === 'active'
        );
      case 'paused':
        return enrichedSchedules.filter(
          (item) => item.schedule.status === 'paused'
        );
      case 'cancelled':
        return enrichedSchedules.filter(
          (item) => item.schedule.status === 'cancelled'
        );
      default:
        return enrichedSchedules;
    }
  }, [enrichedSchedules, filter]);

  const openCreateModal = () => {
    setEditingSchedule(null);
    setName('');
    setAmount('');
    setCategory('Bills & Utilities');
    setAccountId(accounts[0]?.id || '');
    setFrequency('monthly');
    setKind('subscription');
    setStartDate(getLocalTodayDateString());
    setEndDate('');
    setNotes('');
    setFormError(null);
    setConfirmAction(null);
    setIsFormOpen(true);
  };

  const openEditModal = (schedule: RecurringExpenseSchedule) => {
    setEditingSchedule(schedule);
    setName(schedule.name);
    setAmount(String(schedule.amount));
    setCategory(schedule.category);
    setAccountId(schedule.accountId);
    setFrequency(schedule.frequency);
    setKind(schedule.kind);
    setStartDate(schedule.startDate);
    setEndDate(schedule.endDate || '');
    setNotes(schedule.notes || '');
    setFormError(null);
    setConfirmAction(null);
    setIsFormOpen(true);
  };

  const openMarkPaidModal = (
    schedule: RecurringExpenseSchedule,
    dueDate: string
  ) => {
    setPayingSchedule(schedule);
    setPayingDueDate(dueDate);
    setPaidAmount(String(schedule.amount));
    setPaidDate(null);
    setPaidAccountId(schedule.accountId || accounts[0]?.id || '');
    setRecordTransaction(true);
    setPaidNotes('');
    setPayError(null);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingForm) return;
    setFormError(null);

    const validation = validateRecurringScheduleInput({
      name,
      amount,
      category,
      accountId,
      frequency,
      kind,
      startDate,
      endDate: endDate || undefined,
      notes: notes || undefined,
    });

    if (!validation.valid || !validation.normalized) {
      setFormError(validation.error || 'Please check the form fields.');
      return;
    }

    setIsSavingForm(true);
    try {
      const normalized = validation.normalized;
      if (editingSchedule) {
        const res = await updateRecurringSchedule(editingSchedule.id, {
          name: normalized.name,
          amount: normalized.amount,
          category: normalized.category,
          accountId: normalized.accountId,
          frequency: normalized.frequency,
          kind: normalized.kind,
          startDate: normalized.startDate,
          endDate: normalized.endDate ?? null,
          notes: normalized.notes ?? null,
        });
        if (!res.ok) {
          setFormError(res.error || 'Failed to save changes.');
          return;
        }
      } else {
        const res = await createRecurringSchedule(normalized);
        if (!res.ok) {
          setFormError(res.error || 'Failed to create recurring payment.');
          return;
        }
      }
      setIsFormOpen(false);
    } finally {
      setIsSavingForm(false);
    }
  };

  const handleConfirmMarkPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingSchedule || isMarkingPaid) return;
    setPayError(null);

    const parsedAmt = Number(paidAmount);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setPayError('Please enter a valid payment amount greater than zero.');
      return;
    }
    if (!paidAccountId) {
      setPayError('Please select the payment account.');
      return;
    }

    setIsMarkingPaid(true);
    try {
      const res = await markRecurringOccurrencePaid(payingSchedule.id, {
        scheduledDate: payingDueDate,
        paidDate,
        amount: parsedAmt,
        accountId: paidAccountId,
        recordTransaction,
        notes: paidNotes.trim() || undefined,
      });
      if (!res.ok) {
        setPayError(res.error || 'Failed to mark payment as paid.');
        return;
      }
      setPayingSchedule(null);
    } finally {
      setIsMarkingPaid(false);
    }
  };

  const handleSkipOccurrence = async (
    schedule: RecurringExpenseSchedule,
    dueDate: string
  ) => {
    if (busyScheduleId) return;
    setBusyScheduleId(schedule.id);
    try {
      await skipRecurringOccurrence(schedule.id, { scheduledDate: dueDate });
    } finally {
      setBusyScheduleId(null);
    }
  };

  const handleTogglePause = async (schedule: RecurringExpenseSchedule) => {
    if (busyScheduleId) return;
    setBusyScheduleId(schedule.id);
    try {
      const nextStatus = schedule.status === 'paused' ? 'active' : 'paused';
      await setRecurringScheduleStatus(schedule.id, nextStatus);
    } finally {
      setBusyScheduleId(null);
    }
  };

  const filterTabs: Array<{ id: FilterTab; label: string; count: number }> = [
    { id: 'all', label: 'All', count: recurringSchedules.length },
    { id: 'due', label: 'Due', count: summary.dueNowCount },
    { id: 'active', label: 'Active', count: summary.activeCount },
    { id: 'paused', label: 'Paused', count: summary.pausedCount },
    { id: 'cancelled', label: 'Cancelled', count: summary.cancelledCount },
  ];

  const activeHistoryOccurrences = useMemo(() => {
    if (!historySchedule) return [];
    return recurringOccurrences
      .filter((o) => o.scheduleId === historySchedule.id)
      .sort((a, b) => b.scheduledDate.localeCompare(a.scheduledDate));
  }, [historySchedule, recurringOccurrences]);

  const activeHistoryDisplay = useMemo(() => {
    if (!historySchedule) return null;
    return getScheduleDisplayState(historySchedule, recurringOccurrences, today);
  }, [historySchedule, recurringOccurrences, today]);

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <header className="workspace-heading flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-bold text-[#191B19] tracking-tight">
            Recurring & Subscriptions
          </h1>
          <p className="text-xs text-[#777F77] mt-0.5">
            Track bills, subscriptions, EMIs, and scheduled payments
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="h-10 px-3.5 rounded-full bg-[#191B19] hover:bg-[#252825] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs active:scale-95 transition-all shrink-0"
        >
          <Plus className="w-3.5 h-3.5 text-[#DFFF52]" />
          <span>Add New</span>
        </button>
      </header>

      {/* Commitment Summary Hero Card */}
      <section className="bill-summary rounded-[28px] bg-[#191B19] text-white p-5 shadow-pw-elevated space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-white/65">
              Active Monthly Commitment
            </p>
            <p className="text-2xl sm:text-[26px] font-bold tracking-tight mt-1">
              {formatCurrency(summary.monthlyTotal, currency)}
            </p>
            <p className="text-[11px] text-white/65 mt-1">
              ≈ {formatCurrency(summary.annualTotal, currency)} / year across{' '}
              {summary.activeCount}{' '}
              {summary.activeCount === 1 ? 'active schedule' : 'active schedules'}
            </p>
          </div>
          <div className="w-10 h-10 rounded-2xl bg-[#2B2F2B] text-[#DFFF52] flex items-center justify-center shrink-0">
            <Repeat className="w-5 h-5" />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 pt-3 border-t border-white/10">
          <button
            type="button"
            onClick={() => setFilter('due')}
            className={`p-2.5 rounded-2xl text-left transition-all active:scale-[0.98] ${
              summary.dueNowCount > 0
                ? 'bg-[#DFFF52] text-[#191B19]'
                : 'bg-white/8 text-white'
            }`}
          >
            <p
              className={`text-[10px] font-medium ${
                summary.dueNowCount > 0 ? 'text-[#191B19]/75' : 'text-white/60'
              }`}
            >
              Due Now
            </p>
            <p className="text-base font-bold mt-0.5">{summary.dueNowCount}</p>
          </button>

          <button
            type="button"
            onClick={() => setFilter('active')}
            className="p-2.5 rounded-2xl bg-white/8 text-white text-left transition-all active:scale-[0.98]"
          >
            <p className="text-[10px] font-medium text-white/60">Next 7 Days</p>
            <p className="text-base font-bold mt-0.5">
              {summary.upcoming7DaysCount}
            </p>
          </button>

          <button
            type="button"
            onClick={() => setFilter('paused')}
            className="p-2.5 rounded-2xl bg-white/8 text-white text-left transition-all active:scale-[0.98]"
          >
            <p className="text-[10px] font-medium text-white/60">Paused</p>
            <p className="text-base font-bold mt-0.5">{summary.pausedCount}</p>
          </button>
        </div>
      </section>

      {/* Filter Pills */}
      <div className="bill-filter flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
        {filterTabs.map((tab) => {
          const active = filter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3.5 py-2 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 transition-all active:scale-95 ${
                active
                  ? 'bg-[#191B19] text-[#DFFF52] shadow-xs'
                  : 'bg-white text-[#191B19] border border-[#E7EBE5] hover:bg-[#EBF0E9]'
              }`}
            >
              <span>{tab.label}</span>
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                  active
                    ? 'bg-white/15 text-white'
                    : 'bg-[#EBF0E9] text-[#777F77]'
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      {/* Loading State */}
      {isDataLoading && recurringSchedules.length === 0 ? (
        <div className="space-y-3">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="h-32 rounded-[24px] animate-pwSkeleton border border-[#E7EBE5]"
            />
          ))}
        </div>
      ) : accounts.length === 0 && recurringSchedules.length === 0 ? (
        /* Zero Accounts Empty State */
        <section className="bg-white rounded-[28px] p-6 border border-[#E7EBE5] shadow-xs text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-[#EBF0E9] text-[#191B19] flex items-center justify-center mx-auto">
            <Landmark className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#191B19]">
              Create an account first
            </h2>
            <p className="text-xs text-[#777F77] mt-1 leading-relaxed">
              Recurring bills and subscriptions link to one of your accounts so marked payments keep balances accurate.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('accounts')}
            className="px-5 py-2.5 rounded-full bg-[#191B19] text-white text-xs font-semibold inline-flex items-center gap-1.5 active:scale-95 transition-transform"
          >
            <span>Go to Accounts</span>
          </button>
        </section>
      ) : recurringSchedules.length === 0 ? (
        /* Zero Schedules Empty State */
        <section className="bg-white rounded-[28px] p-6 border border-[#E7EBE5] shadow-xs text-center space-y-3.5">
          <div className="w-12 h-12 rounded-2xl bg-[#EBF0E9] text-[#191B19] flex items-center justify-center mx-auto">
            <Repeat className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#191B19]">
              No recurring payments yet
            </h2>
            <p className="text-xs text-[#777F77] mt-1 leading-relaxed">
              Add subscriptions like Netflix, rent, electricity bills, EMIs, or SIPs to track upcoming due dates and payment history without auto-creating fake transactions.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="px-5 py-3 rounded-full bg-[#191B19] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs active:scale-95 transition-transform"
          >
            <Plus className="w-4 h-4 text-[#DFFF52]" />
            <span>Add Recurring Payment</span>
          </button>
        </section>
      ) : filteredSchedules.length === 0 ? (
        /* Empty Filter State */
        <section className="bg-white rounded-[24px] p-6 border border-[#E7EBE5] text-center space-y-2.5">
          <p className="text-xs font-semibold text-[#191B19]">
            No schedules match this filter
          </p>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className="px-4 py-2 rounded-full bg-[#EBF0E9] text-[#191B19] text-xs font-semibold"
          >
            Show All Schedules
          </button>
        </section>
      ) : (
        /* Schedule List */
        <div className="portfolio-grid space-y-3">
          {filteredSchedules.map(({ schedule, display, occurrences, account }) => {
            const catMeta = getCategoryMeta(schedule.category);
            const isBusy = busyScheduleId === schedule.id;
            const completedCount = occurrences.filter(
              (o) => o.status === 'completed'
            ).length;
            const canActOnDue =
              schedule.status === 'active' && Boolean(display.nextDueDate);

            const statusBadge = (() => {
              switch (display.displayStatus) {
                case 'overdue':
                  return {
                    label: `Overdue ${Math.abs(display.daysUntilDue || 0)}d`,
                    className:
                      'bg-[#FFEFEF] text-[#B42318] border border-[#F5C2C7]',
                  };
                case 'due':
                  return {
                    label: 'Due Today',
                    className:
                      'bg-[#FEF6E7] text-[#9A5B13] border border-[#F3D7A5]',
                  };
                case 'scheduled':
                  return {
                    label:
                      display.daysUntilDue === 1
                        ? 'Due Tomorrow'
                        : `Next: ${formatCalendarDateShort(display.nextDueDate!)}`,
                    className:
                      'bg-[#EBF0E9] text-[#191B19] border border-[#D8DFD4]',
                  };
                case 'paused':
                  return {
                    label: 'Paused',
                    className:
                      'bg-[#F3F4F2] text-[#666E66] border border-[#E2E6E0]',
                  };
                case 'cancelled':
                  return {
                    label: 'Cancelled',
                    className:
                      'bg-[#F4F1F1] text-[#8A5A5A] border border-[#E8DCDC]',
                  };
                case 'ended':
                  return {
                    label: 'Completed Term',
                    className:
                      'bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9]',
                  };
              }
            })();

            return (
              <article
                key={schedule.id}
                className={`bg-white rounded-[24px] p-4 border shadow-xs space-y-3 transition-opacity ${
                  schedule.status === 'cancelled'
                    ? 'border-[#E7EBE5] opacity-80'
                    : display.displayStatus === 'overdue' ||
                      display.displayStatus === 'due'
                    ? 'border-[#191B19]/30'
                    : 'border-[#E7EBE5]'
                }`}
              >
                {/* Top Row: Icon, Name, Amount */}
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    <div
                      className="w-10 h-10 rounded-2xl flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor: catMeta.bgSoft,
                        color: catMeta.textColor,
                      }}
                    >
                      <PwIcon name={catMeta.icon} className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-[#191B19] truncate">
                        {schedule.name}
                      </h3>
                      <p className="text-[11px] text-[#777F77] mt-0.5 truncate">
                        {formatRecurringKindLabel(schedule.kind)} ·{' '}
                        {formatFrequencyLabel(schedule.frequency)} ·{' '}
                        {account?.name || 'Account'}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold text-[#191B19]">
                      {formatCurrency(schedule.amount, currency)}
                    </p>
                    <p className="text-[10px] text-[#777F77] mt-0.5">
                      {schedule.category}
                    </p>
                  </div>
                </div>

                {/* Status & Meta Row */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${statusBadge.className}`}
                  >
                    {display.displayStatus === 'overdue' ||
                    display.displayStatus === 'due' ? (
                      <Clock className="w-3 h-3" />
                    ) : display.displayStatus === 'paused' ? (
                      <Pause className="w-3 h-3" />
                    ) : display.displayStatus === 'cancelled' ? (
                      <Ban className="w-3 h-3" />
                    ) : (
                      <Calendar className="w-3 h-3" />
                    )}
                    <span>{statusBadge.label}</span>
                  </span>

                  <span className="text-[11px] text-[#777F77]">
                    {completedCount > 0
                      ? `${completedCount} ${
                          completedCount === 1 ? 'payment' : 'payments'
                        } recorded`
                      : `Starts ${formatCalendarDateShort(schedule.startDate)}`}
                  </span>
                </div>

                {/* Action Row */}
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#E7EBE5]">
                  {canActOnDue && display.nextDueDate && (
                    <>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          openMarkPaidModal(schedule, display.nextDueDate!)
                        }
                        className="flex-1 min-w-[116px] h-9 px-3 rounded-full bg-[#191B19] hover:bg-[#252825] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-50"
                      >
                        <Check className="w-3.5 h-3.5 text-[#DFFF52]" />
                        <span>Mark Paid</span>
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          handleSkipOccurrence(schedule, display.nextDueDate!)
                        }
                        className="h-9 px-3 rounded-full bg-[#F5F7F3] hover:bg-[#EBF0E9] border border-[#E7EBE5] text-[#191B19] text-xs font-semibold inline-flex items-center gap-1 active:scale-95 transition-all disabled:opacity-50"
                      >
                        {isBusy ? (
                          <PwSpinner className="w-3.5 h-3.5 text-[#191B19]" />
                        ) : (
                          <SkipForward className="w-3.5 h-3.5" />
                        )}
                        <span>Skip</span>
                      </button>
                    </>
                  )}

                  {schedule.status === 'paused' && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleTogglePause(schedule)}
                      className="flex-1 h-9 px-3 rounded-full bg-[#DFFF52] text-[#191B19] text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-50"
                    >
                      {isBusy ? (
                        <PwSpinner className="w-3.5 h-3.5 text-[#191B19]" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      <span>Resume</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => setHistorySchedule(schedule)}
                    aria-label={`View payment history for ${schedule.name}`}
                    className="h-9 px-3 rounded-full bg-[#F5F7F3] hover:bg-[#EBF0E9] border border-[#E7EBE5] text-[#191B19] text-xs font-semibold inline-flex items-center gap-1 active:scale-95 transition-all"
                  >
                    <History className="w-3.5 h-3.5" />
                    <span>History</span>
                  </button>

                  {schedule.status !== 'cancelled' && (
                    <button
                      type="button"
                      onClick={() => openEditModal(schedule)}
                      aria-label={`Edit ${schedule.name}`}
                      className="h-9 w-9 rounded-full bg-[#F5F7F3] hover:bg-[#EBF0E9] border border-[#E7EBE5] text-[#191B19] inline-flex items-center justify-center active:scale-95 transition-all"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                  )}

                  {schedule.status === 'cancelled' && (
                    <button
                      type="button"
                      onClick={() => openEditModal(schedule)}
                      className="h-9 px-3 rounded-full bg-white border border-[#E7EBE5] text-[#777F77] text-xs font-semibold inline-flex items-center gap-1 active:scale-95 transition-all"
                    >
                      <span>Manage</span>
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* CREATE / EDIT SCHEDULE SHEET */}
      <MobileBottomSheet
        isOpen={isFormOpen}
        onClose={() => setIsFormOpen(false)}
        title={
          editingSchedule
            ? 'Edit Recurring Payment'
            : 'Add Recurring Payment'
        }
        subtitle={
          editingSchedule
            ? 'Changes apply to future occurrences; past payments stay intact'
            : 'Schedule a subscription, bill, EMI, or regular expense'
        }
        footer={
          <div className="space-y-2.5">
            {editingSchedule && confirmAction === 'cancel' && (
              <div className="p-3 rounded-2xl bg-[#FEF6E7] border border-[#F3D7A5] flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#9A5B13]">
                  Stop future charges & keep history?
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isLifecycleBusy}
                    onClick={async () => {
                      setIsLifecycleBusy(true);
                      try {
                        const res = await setRecurringScheduleStatus(
                          editingSchedule.id,
                          'cancelled'
                        );
                        if (res.ok) {
                          setConfirmAction(null);
                          setIsFormOpen(false);
                        }
                      } finally {
                        setIsLifecycleBusy(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-full bg-[#191B19] text-[#DFFF52] text-xs font-semibold disabled:opacity-50"
                  >
                    {isLifecycleBusy ? 'Cancelling...' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    disabled={isLifecycleBusy}
                    onClick={() => setConfirmAction(null)}
                    className="px-2.5 py-1.5 rounded-full bg-white border border-[#E7EBE5] text-xs font-semibold"
                  >
                    Back
                  </button>
                </div>
              </div>
            )}

            {editingSchedule && confirmAction === 'delete' && (
              <div className="p-3 rounded-2xl bg-[#FFEFEF] border border-[#F5C2C7] flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-[#B42318]">
                  Delete schedule permanently?
                </span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isLifecycleBusy}
                    onClick={async () => {
                      setIsLifecycleBusy(true);
                      try {
                        const res = await deleteRecurringSchedule(
                          editingSchedule.id
                        );
                        if (res.ok) {
                          setConfirmAction(null);
                          setIsFormOpen(false);
                        }
                      } finally {
                        setIsLifecycleBusy(false);
                      }
                    }}
                    className="px-3 py-1.5 rounded-full bg-[#E5484D] text-white text-xs font-semibold disabled:opacity-50"
                  >
                    {isLifecycleBusy ? 'Deleting...' : 'Delete'}
                  </button>
                  <button
                    type="button"
                    disabled={isLifecycleBusy}
                    onClick={() => setConfirmAction(null)}
                    className="px-2.5 py-1.5 rounded-full bg-white border border-[#E7EBE5] text-xs font-semibold"
                  >
                    Back
                  </button>
                </div>
              </div>
            )}

            <button
              type="submit"
              form="recurring-schedule-form"
              disabled={isSavingForm || isLifecycleBusy || accounts.length === 0}
              className="w-full h-[52px] rounded-full bg-[#191B19] hover:bg-[#252825] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-all disabled:opacity-50"
            >
              {isSavingForm ? (
                <PwSpinner className="w-4 h-4 text-[#DFFF52]" />
              ) : (
                <Check className="w-4 h-4 text-[#DFFF52]" />
              )}
              <span>
                {isSavingForm
                  ? 'Saving Schedule...'
                  : editingSchedule
                  ? 'Save Changes'
                  : 'Create Recurring Schedule'}
              </span>
            </button>
          </div>
        }
      >
        <form
          id="recurring-schedule-form"
          onSubmit={handleFormSubmit}
          className="space-y-3.5"
        >
          {formError && (
            <div className="p-3 rounded-2xl bg-[#FFEFEF] border border-[#F5C2C7] text-xs text-[#B42318] flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{formError}</span>
            </div>
          )}

          {/* Details Card */}
          <div className="bg-white rounded-[24px] p-4 sm:p-5 border border-[#E7EBE5] shadow-xs space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                Name / Merchant *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Netflix, Apartment Rent, Electricity, Gym"
                className="w-full h-12 px-4 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-sm font-medium text-[#191B19] placeholder:text-[#9BA39B] focus:outline-none focus:border-[#191B19]"
              />
            </div>

            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                  Amount ({currency}) *
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#777F77] pointer-events-none">
                    {currency === 'INR' ? '₹' : currency}
                  </span>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="649"
                    className="w-full min-w-0 h-12 pl-8 pr-3 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-sm font-semibold text-[#191B19] placeholder:text-[#9BA39B] focus:outline-none focus:border-[#191B19]"
                  />
                </div>
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                  Frequency *
                </label>
                <select
                  value={frequency}
                  onChange={(e) =>
                    setFrequency(e.target.value as RecurringExpenseFrequency)
                  }
                  className="w-full min-w-0 h-12 px-3 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-semibold text-[#191B19] focus:outline-none focus:border-[#191B19]"
                >
                  {RECURRING_EXPENSE_FREQUENCIES.map((freq) => (
                    <option key={freq} value={freq}>
                      {formatFrequencyLabel(freq)}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* Kind Tag */}
            <div>
              <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                Type
              </label>
              <div className="flex flex-wrap gap-1.5">
                {RECURRING_PAYMENT_KINDS.map((k) => {
                  const selected = kind === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setKind(k)}
                      className={`px-3 py-1.5 rounded-full text-[11px] font-semibold transition-all ${
                        selected
                          ? 'bg-[#191B19] text-[#DFFF52]'
                          : 'bg-[#F5F7F3] text-[#191B19] border border-[#E7EBE5]'
                      }`}
                    >
                      {formatRecurringKindLabel(k)}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Category & Account Card */}
          <div className="bg-white rounded-[24px] p-4 sm:p-5 border border-[#E7EBE5] shadow-xs space-y-3.5">
            <div>
              <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                Category *
              </label>
              <select
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as ExpenseCategoryName)
                }
                className="w-full h-12 px-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-semibold text-[#191B19] focus:outline-none focus:border-[#191B19]"
              >
                {EXPENSE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                Payment Account *
              </label>
              {accounts.length === 0 ? (
                <div className="p-3 rounded-2xl bg-[#FFEFEF] border border-[#F5C2C7] text-xs text-[#B42318] space-y-2">
                  <p>You need at least one account to schedule payments.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setIsFormOpen(false);
                      setActiveTab('accounts');
                    }}
                    className="px-3 py-1.5 rounded-full bg-[#191B19] text-white text-[11px] font-semibold"
                  >
                    Create Account
                  </button>
                </div>
              ) : (
                <select
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                  className="w-full h-12 px-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-semibold text-[#191B19] focus:outline-none focus:border-[#191B19]"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatCurrency(acc.currentBalance, currency)})
                    </option>
                  ))}
                </select>
              )}
            </div>
          </div>

          {/* Dates & Notes Card */}
          <div className="bg-white rounded-[24px] p-4 sm:p-5 border border-[#E7EBE5] shadow-xs space-y-3.5">
            <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
              <div className="min-w-0">
                <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                  Start Date *
                </label>
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="w-full min-w-0 h-12 px-3 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-semibold text-[#191B19] focus:outline-none focus:border-[#191B19]"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                  End Date (Optional)
                </label>
                <input
                  type="date"
                  min={startDate || undefined}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="w-full min-w-0 h-12 px-3 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-semibold text-[#191B19] focus:outline-none focus:border-[#191B19]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                Notes (Optional)
              </label>
              <input
                type="text"
                maxLength={300}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Auto-debit on 5th, family plan"
                className="w-full h-11 px-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs text-[#191B19] placeholder:text-[#9BA39B] focus:outline-none focus:border-[#191B19]"
              />
            </div>
          </div>

          {/* Lifecycle Actions in Edit Mode */}
          {editingSchedule && (
            <div className="bg-white rounded-[24px] p-4 border border-[#E7EBE5] space-y-2.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#777F77]">
                Schedule Lifecycle
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {editingSchedule.status !== 'cancelled' && (
                  <button
                    type="button"
                    disabled={isLifecycleBusy}
                    onClick={async () => {
                      setIsLifecycleBusy(true);
                      try {
                        const nextStatus =
                          editingSchedule.status === 'paused'
                            ? 'active'
                            : 'paused';
                        const res = await setRecurringScheduleStatus(
                          editingSchedule.id,
                          nextStatus
                        );
                        if (res.ok) setIsFormOpen(false);
                      } finally {
                        setIsLifecycleBusy(false);
                      }
                    }}
                    className="px-3.5 py-2 rounded-full bg-[#EBF0E9] text-[#191B19] text-xs font-semibold inline-flex items-center gap-1.5 active:scale-95 transition-all"
                  >
                    {editingSchedule.status === 'paused' ? (
                      <>
                        <Play className="w-3.5 h-3.5" />
                        <span>Resume Schedule</span>
                      </>
                    ) : (
                      <>
                        <Pause className="w-3.5 h-3.5" />
                        <span>Pause Schedule</span>
                      </>
                    )}
                  </button>
                )}

                {editingSchedule.status !== 'cancelled' && (
                  <button
                    type="button"
                    onClick={() => setConfirmAction('cancel')}
                    className="px-3.5 py-2 rounded-full bg-[#FEF6E7] border border-[#F3D7A5] text-[#9A5B13] text-xs font-semibold inline-flex items-center gap-1.5 active:scale-95 transition-all"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    <span>Cancel (Keep History)</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setConfirmAction('delete')}
                  className="px-3.5 py-2 rounded-full bg-[#FFEFEF] border border-[#F5C2C7] text-[#B42318] text-xs font-semibold inline-flex items-center gap-1.5 active:scale-95 transition-all"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Delete</span>
                </button>
              </div>
            </div>
          )}
        </form>
      </MobileBottomSheet>

      {/* MARK PAYMENT AS PAID SHEET */}
      <MobileBottomSheet
        isOpen={Boolean(payingSchedule)}
        onClose={() => setPayingSchedule(null)}
        title={`Mark Paid: ${payingSchedule?.name || ''}`}
        subtitle={
          payingDueDate
            ? `Scheduled due date: ${formatCalendarDateShort(payingDueDate)}`
            : 'Confirm payment details'
        }
        footer={
          payingSchedule ? (
            <button
              type="submit"
              form="mark-recurring-paid-form"
              disabled={isMarkingPaid}
              className="w-full h-[52px] rounded-full bg-[#191B19] hover:bg-[#252825] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-all disabled:opacity-50"
            >
              {isMarkingPaid ? (
                <PwSpinner className="w-4 h-4 text-[#DFFF52]" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-[#DFFF52]" />
              )}
              <span>
                {isMarkingPaid ? 'Recording Payment...' : 'Confirm Payment'}
              </span>
            </button>
          ) : undefined
        }
      >
        {payingSchedule && (
          <form
            id="mark-recurring-paid-form"
            onSubmit={handleConfirmMarkPaid}
            className="space-y-3.5"
          >
            {payError && (
              <div className="p-3 rounded-2xl bg-[#FFEFEF] border border-[#F5C2C7] text-xs text-[#B42318]">
                {payError}
              </div>
            )}

            <div className="bg-white rounded-[24px] p-4 sm:p-5 border border-[#E7EBE5] space-y-3.5">
              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                    Paid Amount ({currency}) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="0.01"
                    value={paidAmount}
                    onChange={(e) => setPaidAmount(e.target.value)}
                    className="w-full min-w-0 h-12 px-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-sm font-semibold text-[#191B19]"
                  />
                </div>

                <div className="min-w-0">
                  <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                    Payment Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={paidDate}
                    onChange={(e) => setPaidDate(e.target.value)}
                    className="w-full min-w-0 h-12 px-3 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-semibold text-[#191B19]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                  Account *
                </label>
                <select
                  value={paidAccountId}
                  onChange={(e) => setPaidAccountId(e.target.value)}
                  className="w-full h-12 px-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-semibold text-[#191B19]"
                >
                  {accounts.map((acc) => (
                    <option key={acc.id} value={acc.id}>
                      {acc.name} ({formatCurrency(acc.currentBalance, currency)})
                    </option>
                  ))}
                </select>
              </div>

              {/* Record Expense Transaction Toggle */}
              <div className="p-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#191B19]">
                    Record as expense transaction
                  </p>
                  <p className="text-[11px] text-[#777F77] mt-0.5 leading-snug">
                    Deducts from account balance and logs in Transactions with duplicate protection
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={recordTransaction}
                  onClick={() => setRecordTransaction((prev) => !prev)}
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition-all ${
                    recordTransaction
                      ? 'bg-[#DFFF52] text-[#191B19]'
                      : 'bg-white border border-[#E7EBE5] text-[#777F77]'
                  }`}
                >
                  {recordTransaction ? 'On' : 'Off'}
                </button>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                  Note (Optional)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={paidNotes}
                  onChange={(e) => setPaidNotes(e.target.value)}
                  placeholder="e.g. Paid via UPI autopay"
                  className="w-full h-11 px-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs text-[#191B19]"
                />
              </div>
            </div>
          </form>
        )}
      </MobileBottomSheet>

      {/* PAYMENT HISTORY SHEET */}
      <MobileBottomSheet
        isOpen={Boolean(historySchedule)}
        onClose={() => setHistorySchedule(null)}
        title={`${historySchedule?.name || 'Schedule'} History`}
        subtitle="Recorded payments and skipped occurrences (preserved across edits & cancellations)"
      >
        {historySchedule && (
          <div className="space-y-3">
            {activeHistoryDisplay?.nextDueDate &&
              historySchedule.status === 'active' && (
                <div className="p-3.5 rounded-2xl bg-[#EBF0E9] border border-[#D8DFD4] flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#777F77]">
                      Next Scheduled
                    </p>
                    <p className="text-xs font-bold text-[#191B19] mt-0.5">
                      {formatCalendarDateShort(activeHistoryDisplay.nextDueDate)}
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#191B19]">
                    {formatCurrency(historySchedule.amount, currency)}
                  </span>
                </div>
              )}

            {activeHistoryOccurrences.length === 0 ? (
              <div className="p-6 rounded-2xl bg-white border border-[#E7EBE5] text-center">
                <p className="text-xs text-[#777F77]">
                  No completed or skipped payments recorded yet.
                </p>
              </div>
            ) : (
              activeHistoryOccurrences.map((occ) => {
                const occAccount = accounts.find((a) => a.id === occ.accountId);
                return (
                  <div
                    key={occ.id}
                    className="p-3.5 rounded-2xl bg-white border border-[#E7EBE5] flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize ${
                            occ.status === 'completed'
                              ? 'bg-[#E8F5E9] text-[#1B5E20]'
                              : occ.status === 'skipped'
                              ? 'bg-[#F3F4F2] text-[#666E66]'
                              : 'bg-[#FFEFEF] text-[#B42318]'
                          }`}
                        >
                          {occ.status}
                        </span>
                        <span className="text-xs font-semibold text-[#191B19]">
                          {formatCalendarDateShort(occ.scheduledDate)}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#777F77] mt-1">
                        {occAccount?.name || 'Account'}
                        {occ.notes ? ` · ${occ.notes}` : ''}
                      </p>
                      {occ.transactionId && (
                        <p className="text-[10px] text-[#2E7D32] font-medium mt-1 inline-flex items-center gap-1">
                          <Receipt className="w-3 h-3" />
                          <span>Linked to Transactions</span>
                        </p>
                      )}
                    </div>
                    <span className="text-xs font-bold text-[#191B19] shrink-0">
                      {formatCurrency(occ.amount, currency)}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        )}
      </MobileBottomSheet>
    </div>
  );
}
