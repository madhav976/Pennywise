'use client';

import { useDesktop } from '@/components/desktop/viewport';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  LazyMotion,
  domAnimation,
  m,
  useReducedMotion,
} from 'motion/react';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Plus,
  Receipt,
  Repeat,
  SkipForward,
  Target,
} from 'lucide-react';
import { usePennywise } from '@/context/pennywise-context';
import { formatCurrency } from '@/lib/money';
import {
  buildFinancialCalendarMonthData,
  buildWeekStripForDate,
  CalendarEventDotKind,
  CalendarFilterMode,
  evaluateHorizontalSwipe,
  filterCalendarItems,
  FinancialCalendarItem,
  formatAgendaDayHeading,
  shiftCalendarMonth,
  SWIPE_HORIZONTAL_DOMINANCE_RATIO,
  WEEKDAY_SHORT_LABELS,
} from '@/lib/financial-calendar';
import {
  formatCalendarDateShort,
  formatFrequencyLabel,
  parseCalendarDate,
  validateRecurringScheduleInput,
} from '@/lib/recurring-schedule';
import {
  EXPENSE_CATEGORIES,
  ExpenseCategoryName,
  RECURRING_EXPENSE_FREQUENCIES,
  RecurringExpenseFrequency,
} from '@/types/pennywise';
import { MobileBottomSheet, PwSpinner } from '@/components/ui/pw-icon';

function getDotColorClass(dotKind: CalendarEventDotKind): string {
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

function getAccentStripClass(item: FinancialCalendarItem): string {
  switch (item.badge) {
    case 'overdue':
      return 'bg-[#D65A5A]';
    case 'due':
      return 'bg-[#D98A3C]';
    case 'scheduled':
      return 'bg-[#D98A3C]';
    case 'income':
      return 'bg-[#2E7D32]';
    case 'goal':
      return 'bg-[#6BA353]';
    case 'completed':
      return 'bg-[#191B19]';
    case 'skipped':
    case 'cancelled':
      return 'bg-[#9BA39B]';
  }
}

function getStatusBadgeClass(item: FinancialCalendarItem): string {
  switch (item.badge) {
    case 'overdue':
      return 'bg-[#FFEFEF] text-[#B42318] border border-[#F5C2C7]';
    case 'due':
      return 'bg-[#FEF6E7] text-[#9A5B13] border border-[#F3D7A5]';
    case 'scheduled':
      return 'bg-[#F5F7F3] text-[#191B19] border border-[#D8DFD4]';
    case 'income':
      return 'bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9]';
    case 'goal':
      return 'bg-[#F3FAD8] text-[#3D570B] border border-[#D9EB9B]';
    case 'completed':
      return 'bg-[#EBF0E9] text-[#191B19] border border-[#D8DFD4]';
    case 'skipped':
    case 'cancelled':
      return 'bg-[#F3F4F2] text-[#777F77] border border-[#E2E6E0]';
  }
}

export function FinancialCalendarScreen() {
  const desktop = useDesktop();
  const {
    user,
    accounts,
    transactions,
    goals,
    recurringRules,
    recurringSchedules,
    recurringOccurrences,
    isDataLoading,
    calendarFocusDate,
    clearCalendarFocusDate,
    openAddFlow,
    setActiveTab,
    createRecurringSchedule,
    markRecurringOccurrencePaid,
    skipRecurringOccurrence,
    today,
  } = usePennywise();

  const prefersReducedMotion = useReducedMotion();
  const currency = user?.currency || 'INR';
  const todayParts = useMemo(
    () => parseCalendarDate(today) || { year: 2026, month: 11, day: 1 },
    [today]
  );
  const initialFocusParts = useMemo(
    () => (calendarFocusDate ? parseCalendarDate(calendarFocusDate) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // Month & selection state (seeded once from calendarFocusDate when deep-linked from Home)
  const [viewYear, setViewYear] = useState(
    initialFocusParts?.year ?? todayParts.year
  );
  const [viewMonth, setViewMonth] = useState(
    initialFocusParts?.month ?? todayParts.month
  );
  const [monthDirection, setMonthDirection] = useState<1 | -1>(1);
  const [selectedDate, setSelectedDate] = useState(
    initialFocusParts && calendarFocusDate ? calendarFocusDate : today
  );

  const previousDay = useRef(today);
  useEffect(() => {
    if (previousDay.current === today) return;
    if (selectedDate === previousDay.current && !calendarFocusDate) {
      setSelectedDate(today);
      setViewYear(todayParts.year);
      setViewMonth(todayParts.month);
    }
    previousDay.current = today;
  }, [today, todayParts, selectedDate, calendarFocusDate]);

  useEffect(() => {
    if (!calendarFocusDate) return;
    const parsed = parseCalendarDate(calendarFocusDate);
    if (parsed) {
      setViewYear(parsed.year);
      setViewMonth(parsed.month);
      setSelectedDate(calendarFocusDate);
    }
    clearCalendarFocusDate();
  }, [calendarFocusDate, clearCalendarFocusDate]);
  const [isAgendaExpanded, setIsAgendaExpanded] = useState(false);
  const [filterMode, setFilterMode] = useState<CalendarFilterMode>('all');
  const [swipeDragOffsetX, setSwipeDragOffsetX] = useState(0);

  // Horizontal swipe gesture tracking refs (pointer + multi-touch safe)
  const activePointerIdsRef = useRef<Set<number>>(new Set());
  const swipeGestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startTime: number;
    isMultiTouch: boolean;
    lockedAxis: 'horizontal' | 'vertical' | null;
  } | null>(null);
  const suppressCalendarClickUntilRef = useRef<number>(0);

  // Actionable recurring item modal state
  const [selectedRecurringItem, setSelectedRecurringItem] =
    useState<FinancialCalendarItem | null>(null);
  const [paidAmount, setPaidAmount] = useState('');
  const [paidDate, setPaidDate] = useState(today);
  const [paidAccountId, setPaidAccountId] = useState('');
  const [recordTransaction, setRecordTransaction] = useState(true);
  const [paidNotes, setPaidNotes] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [isSubmittingAction, setIsSubmittingAction] = useState(false);

  // Quick-add sheet state (+ FAB)
  const [isQuickAddOpen, setIsQuickAddOpen] = useState(false);
  const [isQuickRecurringForm, setIsQuickRecurringForm] = useState(false);
  const [recName, setRecName] = useState('');
  const [recAmount, setRecAmount] = useState('');
  const [recFrequency, setRecFrequency] =
    useState<RecurringExpenseFrequency>('monthly');
  const [recCategory, setRecCategory] =
    useState<ExpenseCategoryName>('Bills & Utilities');
  const [recAccountId, setRecAccountId] = useState('');
  const [recError, setRecError] = useState<string | null>(null);
  const [isSavingQuickRec, setIsSavingQuickRec] = useState(false);

  const monthData = useMemo(
    () =>
      buildFinancialCalendarMonthData({
        year: viewYear,
        month: viewMonth,
        today,
        accounts,
        transactions,
        recurringSchedules,
        recurringOccurrences,
        goals,
        recurringGoalRules: recurringRules,
      }),
    [
      viewYear,
      viewMonth,
      today,
      accounts,
      transactions,
      recurringSchedules,
      recurringOccurrences,
      goals,
      recurringRules,
    ]
  );

  const weekStrip = useMemo(
    () => buildWeekStripForDate(selectedDate, viewYear, viewMonth, today),
    [selectedDate, viewYear, viewMonth, today]
  );

  // Keep selected item in sync if closed
  useEffect(() => {
    if (!selectedRecurringItem) {
      setActionError(null);
    }
  }, [selectedRecurringItem]);

  const isViewingCurrentMonthAndToday =
    viewYear === todayParts.year &&
    viewMonth === todayParts.month &&
    selectedDate === today;

  const handleShiftMonth = (delta: 1 | -1) => {
    const next = shiftCalendarMonth(viewYear, viewMonth, delta);
    setMonthDirection(delta);
    setViewYear(next.year);
    setViewMonth(next.month);

    // Keep selected date inside the newly viewed month (today if current month, else 1st)
    if (next.year === todayParts.year && next.month === todayParts.month) {
      setSelectedDate(today);
    } else {
      const mStr = String(next.month).padStart(2, '0');
      setSelectedDate(`${next.year}-${mStr}-01`);
    }
  };

  const handleJumpToToday = () => {
    const targetMonthKey = todayParts.year * 12 + todayParts.month;
    const currentMonthKey = viewYear * 12 + viewMonth;
    setMonthDirection(targetMonthKey >= currentMonthKey ? 1 : -1);
    setViewYear(todayParts.year);
    setViewMonth(todayParts.month);
    setSelectedDate(today);
  };

  const handleSelectCellDate = (date: string) => {
    if (Date.now() < suppressCalendarClickUntilRef.current) {
      return;
    }
    const parts = parseCalendarDate(date);
    if (parts && (parts.year !== viewYear || parts.month !== viewMonth)) {
      const targetKey = parts.year * 12 + parts.month;
      const currentKey = viewYear * 12 + viewMonth;
      setMonthDirection(targetKey >= currentKey ? 1 : -1);
      setViewYear(parts.year);
      setViewMonth(parts.month);
    }
    setSelectedDate(date);
  };

  const resetSwipeGesture = () => {
    swipeGestureRef.current = null;
    setSwipeDragOffsetX(0);
  };

  const handleCalendarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Only react to primary mouse button or touch/pen contacts
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    activePointerIdsRef.current.add(e.pointerId);
    if (activePointerIdsRef.current.size > 1) {
      if (swipeGestureRef.current) {
        swipeGestureRef.current.isMultiTouch = true;
      }
      setSwipeDragOffsetX(0);
      return;
    }

    swipeGestureRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      startTime: Date.now(),
      isMultiTouch: false,
      lockedAxis: null,
    };
  };

  const handleCalendarPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const gesture = swipeGestureRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) return;

    if (gesture.isMultiTouch || activePointerIdsRef.current.size > 1) {
      gesture.isMultiTouch = true;
      setSwipeDragOffsetX(0);
      return;
    }

    const deltaX = e.clientX - gesture.startX;
    const deltaY = e.clientY - gesture.startY;
    const absX = Math.abs(deltaX);
    const absY = Math.abs(deltaY);

    if (!gesture.lockedAxis && (absX >= 10 || absY >= 10)) {
      if (absX > absY * SWIPE_HORIZONTAL_DOMINANCE_RATIO) {
        gesture.lockedAxis = 'horizontal';
      } else {
        gesture.lockedAxis = 'vertical';
      }
    }

    if (gesture.lockedAxis === 'vertical') {
      if (swipeDragOffsetX !== 0) setSwipeDragOffsetX(0);
      return;
    }

    if (gesture.lockedAxis === 'horizontal' && !prefersReducedMotion) {
      // Subtle damped horizontal drag feedback (max ±36px) so swipe feels physical without jank
      const damped = Math.max(-36, Math.min(36, deltaX * 0.35));
      setSwipeDragOffsetX(damped);
    }
  };

  const handleCalendarPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointerIdsRef.current.delete(e.pointerId);
    const gesture = swipeGestureRef.current;
    if (!gesture || gesture.pointerId !== e.pointerId) {
      return;
    }

    const deltaX = e.clientX - gesture.startX;
    const deltaY = e.clientY - gesture.startY;
    const durationMs = Date.now() - gesture.startTime;

    const decision = evaluateHorizontalSwipe({
      deltaX,
      deltaY,
      durationMs,
      isMultiTouch: gesture.isMultiTouch,
    });

    resetSwipeGesture();

    if (decision !== 0) {
      suppressCalendarClickUntilRef.current = Date.now() + 260;
      handleShiftMonth(decision);
    }
  };

  const handleCalendarPointerCancel = (
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    activePointerIdsRef.current.delete(e.pointerId);
    if (swipeGestureRef.current?.pointerId === e.pointerId) {
      resetSwipeGesture();
    }
  };

  const handleCalendarPointerLeave = (
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    if (
      e.pointerType === 'mouse' &&
      swipeGestureRef.current?.pointerId === e.pointerId
    ) {
      handleCalendarPointerUp(e);
    }
  };

  const openRecurringItemActions = (item: FinancialCalendarItem) => {
    if (!item.scheduleId) return;
    setSelectedRecurringItem(item);
    setPaidAmount(String(item.amount));
    setPaidDate(today);
    setPaidAccountId(item.accountId || accounts[0]?.id || '');
    setRecordTransaction(true);
    setPaidNotes('');
    setActionError(null);
  };

  const handleCardClick = (item: FinancialCalendarItem) => {
    if (item.source === 'recurring' && item.isActionableRecurring) {
      openRecurringItemActions(item);
      return;
    }
    if (item.source === 'recurring') {
      setActiveTab('recurring');
      return;
    }
    if (item.source === 'goal_recurring' || item.source === 'goal_target') {
      setActiveTab('goals');
      return;
    }
    if (item.source === 'transaction') {
      setActiveTab('transactions');
    }
  };

  const handleConfirmMarkPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRecurringItem?.scheduleId || isSubmittingAction) return;
    setActionError(null);

    const parsedAmt = Number(paidAmount);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setActionError('Please enter a valid payment amount greater than zero.');
      return;
    }
    if (!paidAccountId) {
      setActionError('Please select a payment account.');
      return;
    }

    setIsSubmittingAction(true);
    try {
      const res = await markRecurringOccurrencePaid(
        selectedRecurringItem.scheduleId,
        {
          scheduledDate: selectedRecurringItem.date,
          paidDate,
          amount: parsedAmt,
          accountId: paidAccountId,
          recordTransaction,
          notes: paidNotes.trim() || undefined,
        }
      );
      if (!res.ok) {
        setActionError(res.error || 'Could not record payment.');
        return;
      }
      setSelectedRecurringItem(null);
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const handleSkipSelectedRecurring = async () => {
    if (!selectedRecurringItem?.scheduleId || isSubmittingAction) return;
    setActionError(null);
    setIsSubmittingAction(true);
    try {
      const res = await skipRecurringOccurrence(
        selectedRecurringItem.scheduleId,
        {
          scheduledDate: selectedRecurringItem.date,
        }
      );
      if (!res.ok) {
        setActionError(res.error || 'Could not skip this occurrence.');
        return;
      }
      setSelectedRecurringItem(null);
    } finally {
      setIsSubmittingAction(false);
    }
  };

  const openQuickAddSheet = () => {
    setIsQuickRecurringForm(false);
    setRecName('');
    setRecAmount('');
    setRecFrequency('monthly');
    setRecCategory('Bills & Utilities');
    setRecAccountId(accounts[0]?.id || '');
    setRecError(null);
    setIsQuickAddOpen(true);
  };

  const handleCreateQuickRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSavingQuickRec) return;
    setRecError(null);

    const validation = validateRecurringScheduleInput({
      name: recName,
      amount: recAmount,
      category: recCategory,
      accountId: recAccountId,
      frequency: recFrequency,
      kind: 'subscription',
      startDate: selectedDate,
    });

    if (!validation.valid || !validation.normalized) {
      setRecError(validation.error || 'Please check the schedule details.');
      return;
    }

    setIsSavingQuickRec(true);
    try {
      const res = await createRecurringSchedule(validation.normalized);
      if (!res.ok) {
        setRecError(res.error || 'Could not create recurring schedule.');
        return;
      }
      setIsQuickAddOpen(false);
    } finally {
      setIsSavingQuickRec(false);
    }
  };

  const selectedDayRawItems = monthData.itemsByDate[selectedDate] || [];
  const selectedDayItems = useMemo(
    () => filterCalendarItems(selectedDayRawItems, filterMode),
    [selectedDayRawItems, filterMode]
  );
  const selectedDaySummary = monthData.daySummaries[selectedDate];

  const filterOptions: Array<{ id: CalendarFilterMode; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'due_scheduled', label: 'Due & Scheduled' },
    { id: 'completed', label: 'Completed' },
    { id: 'income_goals', label: 'Income & Goals' },
  ];

  const monthTransitionDuration = prefersReducedMotion ? 0.01 : 0.2;

  return (
    <LazyMotion features={domAnimation}>
      <div className="calendar-layout space-y-3.5 pb-2">
        {/* Top Header */}
        <header className="workspace-heading flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('home')}
              aria-label="Back to Home"
              className="w-9 h-9 rounded-full bg-white border border-[#E7EBE5] flex items-center justify-center text-[#191B19] hover:bg-[#EBF0E9] active:scale-95 transition-all shadow-xs shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="text-lg font-bold text-[#191B19] tracking-tight truncate">
                Financial Calendar
              </h1>
              <p className="text-[11px] text-[#777F77] truncate">
                Bills, income, transactions & goal milestones
              </p>
            </div>
          </div>

          {!isViewingCurrentMonthAndToday && (
            <button
              type="button"
              onClick={handleJumpToToday}
              className="h-8 px-3 rounded-full bg-[#191B19] text-[#DFFF52] text-[11px] font-semibold shrink-0 active:scale-95 transition-all shadow-xs"
            >
              Today
            </button>
          )}
        </header>

        {/* Calendar Card: Month Switcher + Full Grid OR Compact Week Strip */}
        <section className="bg-white rounded-[28px] p-4 border border-[#E7EBE5] shadow-xs overflow-hidden">
          {/* Month Switcher */}
          <div className="flex items-center justify-between gap-2 mb-3">
            <button
              type="button"
              onClick={() => handleShiftMonth(-1)}
              aria-label="Previous month"
              className="w-8 h-8 rounded-full bg-[#F5F7F3] hover:bg-[#EBF0E9] text-[#191B19] flex items-center justify-center active:scale-95 transition-all"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <div className="text-center min-w-0">
              <AnimatePresence mode="wait" initial={false}>
                <m.h2
                  key={`${viewYear}-${viewMonth}`}
                  initial={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, x: monthDirection * 12 }
                  }
                  animate={{ opacity: 1, x: 0 }}
                  exit={
                    prefersReducedMotion
                      ? { opacity: 0 }
                      : { opacity: 0, x: monthDirection * -12 }
                  }
                  transition={{
                    duration: monthTransitionDuration,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  className="text-sm font-bold text-[#191B19] tracking-tight"
                >
                  {monthData.monthLabel}
                </m.h2>
              </AnimatePresence>
              <p className="text-[10px] text-[#777F77]">
                {monthData.monthTotals.eventCount}{' '}
                {monthData.monthTotals.eventCount === 1 ? 'entry' : 'entries'} ·{' '}
                {formatCurrency(
                  monthData.monthTotals.dueAndScheduledOut +
                    monthData.monthTotals.completedOut,
                  currency
                )}{' '}
                out
              </p>
            </div>

            <button
              type="button"
              onClick={() => handleShiftMonth(1)}
              aria-label="Next month"
              className="w-8 h-8 rounded-full bg-[#F5F7F3] hover:bg-[#EBF0E9] text-[#191B19] flex items-center justify-center active:scale-95 transition-all"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Animated Grid / Week Strip Switch with Horizontal Month Swipe Support */}
          <m.div
            onPointerDown={handleCalendarPointerDown}
            onPointerMove={handleCalendarPointerMove}
            onPointerUp={handleCalendarPointerUp}
            onPointerCancel={handleCalendarPointerCancel}
            onPointerLeave={handleCalendarPointerLeave}
            animate={{ x: prefersReducedMotion ? 0 : swipeDragOffsetX }}
            transition={
              swipeDragOffsetX !== 0
                ? { duration: 0 }
                : {
                    duration: prefersReducedMotion ? 0.01 : 0.18,
                    ease: [0.22, 1, 0.36, 1],
                  }
            }
            className="touch-pan-y select-none"
          >
          <AnimatePresence mode="wait" initial={false}>
            {!desktop && isAgendaExpanded ? (
              /* Expanded Agenda Mode: Compact 1-Week Strip (inspired by Reference Frame 2) */
              <m.div
                key={`week-${viewYear}-${viewMonth}-${weekStrip[0]?.date}`}
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, x: monthDirection * 22 }
                }
                animate={{ opacity: 1, x: 0 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, x: monthDirection * -22 }
                }
                transition={{
                  duration: prefersReducedMotion ? 0.01 : 0.2,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="grid grid-cols-7 gap-1"
              >
                {weekStrip.map((cell) => {
                  const isSelected = cell.date === selectedDate;
                  const summary = monthData.daySummaries[cell.date];
                  const dots = summary?.dots || [];

                  return (
                    <button
                      key={cell.date}
                      type="button"
                      onClick={() => handleSelectCellDate(cell.date)}
                      aria-pressed={isSelected}
                      className={`py-2 px-0.5 rounded-2xl flex flex-col items-center justify-center gap-1 transition-all active:scale-95 ${
                        isSelected
                          ? 'bg-[#191B19] text-[#DFFF52] shadow-xs'
                          : cell.isToday
                          ? 'bg-[#EBF0E9] text-[#191B19]'
                          : 'bg-transparent text-[#191B19] hover:bg-[#F5F7F3]'
                      }`}
                    >
                      <span
                        className={`text-[10px] font-medium ${
                          isSelected
                            ? 'text-[#DFFF52]/85'
                            : cell.isCurrentMonth
                            ? 'text-[#777F77]'
                            : 'text-[#B4BCB2]'
                        }`}
                      >
                        {WEEKDAY_SHORT_LABELS[cell.weekdayIndex]}
                      </span>
                      <span
                        className={`text-xs font-bold leading-none ${
                          isSelected
                            ? 'text-[#DFFF52]'
                            : cell.isCurrentMonth
                            ? 'text-[#191B19]'
                            : 'text-[#B4BCB2]'
                        }`}
                      >
                        {cell.dayNumber}
                      </span>
                      <span className="h-1.5 flex items-center justify-center gap-0.5">
                        {dots.map((dot) => (
                          <span
                            key={dot}
                            className={`w-1 h-1 rounded-full ${
                              isSelected ? 'bg-[#DFFF52]' : getDotColorClass(dot)
                            }`}
                          />
                        ))}
                      </span>
                    </button>
                  );
                })}
              </m.div>
            ) : (
              /* Full Month Grid View */
              <m.div
                key={`month-${viewYear}-${viewMonth}`}
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, x: monthDirection * 24 }
                }
                animate={{ opacity: 1, x: 0 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, x: monthDirection * -24 }
                }
                transition={{
                  duration: monthTransitionDuration,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="space-y-2"
              >
                {/* Weekday Header */}
                <div className="grid grid-cols-7 text-center">
                  {WEEKDAY_SHORT_LABELS.map((dayLabel) => (
                    <span
                      key={dayLabel}
                      className="text-[11px] font-semibold text-[#777F77] py-1"
                    >
                      {dayLabel}
                    </span>
                  ))}
                </div>

                {/* Date Grid */}
                <div className="calendar-days grid grid-cols-7 gap-y-1 text-center">
                  {monthData.gridCells.map((cell) => {
                    const isSelected = cell.date === selectedDate;
                    const summary = monthData.daySummaries[cell.date];
                    const dots = summary?.dots || [];

                    return (
                      <button
                        key={cell.date}
                        type="button"
                        onClick={() => handleSelectCellDate(cell.date)}
                        aria-label={`${cell.date}${
                          summary?.itemCount
                            ? `, ${summary.itemCount} financial items`
                            : ''
                        }`}
                        aria-pressed={isSelected}
                        className="calendar-day relative py-1 flex flex-col items-center justify-center gap-0.5 rounded-2xl active:scale-95 transition-transform"
                      >
                        <span className="relative w-8 h-8 flex items-center justify-center">
                          {isSelected && (
                            <m.span
                              layoutId={
                                prefersReducedMotion
                                  ? undefined
                                  : 'pw-calendar-selected-pill'
                              }
                              transition={{
                                duration: prefersReducedMotion ? 0.01 : 0.2,
                                ease: [0.22, 1, 0.36, 1],
                              }}
                              className="absolute inset-0 rounded-full bg-[#191B19] shadow-xs"
                            />
                          )}
                          {!isSelected && cell.isToday && (
                            <span className="absolute inset-0 rounded-full bg-[#EBF0E9] border border-[#191B19]/25" />
                          )}
                          <span
                            className={`relative z-10 text-xs font-semibold leading-none ${
                              isSelected
                                ? 'text-[#DFFF52] font-bold'
                                : cell.isCurrentMonth
                                ? 'text-[#191B19]'
                                : 'text-[#BCC3BA]'
                            }`}
                          >
                            {cell.dayNumber}
                          </span>
                        </span>

                        {/* Subtle Indicator Dots */}
                        <span className="h-1.5 flex items-center justify-center gap-0.5">
                          {dots.map((dot) => (
                            <span
                              key={dot}
                              className={`w-1 h-1 rounded-full ${getDotColorClass(
                                dot
                              )}`}
                            />
                          ))}
                        </span>
                      {desktop && !!summary?.itemCount && <small>{summary.itemCount} {summary.itemCount === 1 ? 'item' : 'items'}</small>}
                      </button>
                    );
                  })}
                </div>

                {/* Compact Legend */}
                <div className="calendar-legend flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-2 border-t border-[#F0F3EE]">
                  <span className="inline-flex items-center gap-1 text-[10px] text-[#777F77]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D65A5A]" />
                    Due / Spend
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] text-[#777F77]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#D98A3C]" />
                    Scheduled
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] text-[#777F77]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#2E7D32]" />
                    Income
                  </span>
                  <span className="inline-flex items-center gap-1 text-[10px] text-[#777F77]">
                    <span className="w-1.5 h-1.5 rounded-full bg-[#6BA353]" />
                    Goal
                  </span>
                </div>
              </m.div>
            )}
          </AnimatePresence>
          </m.div>
        </section>

        {/* Expandable / Collapsible Agenda Sheet Card */}
        <section className="day-agenda bg-white rounded-[28px] border border-[#E7EBE5] shadow-pw-elevated overflow-hidden">
          {/* Grab Handle + Expand/Collapse Control */}
          <div className="px-4 pt-2.5 pb-3 border-b border-[#F0F3EE] space-y-2.5">
            <button
              type="button"
              onClick={() => setIsAgendaExpanded((prev) => !prev)}
              aria-expanded={isAgendaExpanded}
              className="w-full flex flex-col items-center justify-center gap-1.5 group"
            >
              <span className="w-10 h-1 rounded-full bg-[#D4DBD0] group-hover:bg-[#191B19]/40 transition-colors" />
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#777F77]">
                {isAgendaExpanded ? (
                  <>
                    <ChevronDown className="w-3 h-3" />
                    <span>Show Full Month Grid</span>
                  </>
                ) : (
                  <>
                    <ChevronUp className="w-3 h-3" />
                    <span>Expand Agenda View</span>
                  </>
                )}
              </span>
            </button>

            {/* Selected Day Badge + Right-Aligned Quick Add (+) Button */}
            <div className="flex items-center justify-between gap-3">
              <span className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-[#191B19] text-[#DFFF52] text-[11px] font-semibold shadow-xs">
                Selected Day
              </span>

              <m.button
                type="button"
                onClick={openQuickAddSheet}
                aria-label={`Quick add for ${formatCalendarDateShort(selectedDate)}`}
                title={`Add transaction or recurring payment for ${formatCalendarDateShort(selectedDate)}`}
                whileHover={prefersReducedMotion ? undefined : { scale: 1.05 }}
                whileTap={prefersReducedMotion ? undefined : { scale: 0.93 }}
                transition={{ duration: prefersReducedMotion ? 0.01 : 0.14 }}
                className="w-9 h-9 rounded-full bg-[#191B19] hover:bg-[#252825] text-[#DFFF52] border border-[#2F332F] shadow-xs flex items-center justify-center shrink-0 transition-colors"
              >
                <Plus className="w-4 h-4 stroke-[2.5]" />
              </m.button>
            </div>

            {/* Lightweight Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {filterOptions.map((opt) => {
                const active = filterMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setFilterMode(opt.id)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 transition-all ${
                      active
                        ? 'bg-[#EBF0E9] text-[#191B19] border border-[#191B19]/25'
                        : 'bg-white text-[#777F77] border border-[#E7EBE5] hover:bg-[#F5F7F3]'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Agenda Body */}
          <div className="p-4 space-y-3.5">
            {isDataLoading &&
            transactions.length === 0 &&
            recurringSchedules.length === 0 ? (
              <div className="space-y-2.5">
                {[1, 2].map((idx) => (
                  <div
                    key={idx}
                    className="h-16 rounded-2xl animate-pwSkeleton border border-[#E7EBE5]"
                  />
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                {/* Selected Date Heading + Daily Summary */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold text-[#191B19]">
                      {formatAgendaDayHeading(selectedDate, today)}
                    </h3>
                    {selectedDaySummary && selectedDaySummary.itemCount > 0 && (
                      <span className="text-[11px] font-semibold text-[#777F77]">
                        {selectedDaySummary.itemCount}{' '}
                        {selectedDaySummary.itemCount === 1 ? 'item' : 'items'}
                      </span>
                    )}
                  </div>

                  {selectedDaySummary && selectedDaySummary.itemCount > 0 && (
                    <div className="grid grid-cols-2 gap-2">
                      <div className="p-2.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5]">
                        <p className="text-[10px] text-[#777F77] font-medium">
                          Expected Outgoing
                        </p>
                        <p className="text-xs font-bold text-[#191B19] mt-0.5">
                          {formatCurrency(
                            selectedDaySummary.expectedTotalOut,
                            currency
                          )}
                        </p>
                        {selectedDaySummary.dueAndScheduledOut > 0 && (
                          <p className="text-[10px] text-[#9A5B13] mt-0.5">
                            {formatCurrency(
                              selectedDaySummary.dueAndScheduledOut,
                              currency
                            )}{' '}
                            due/scheduled
                          </p>
                        )}
                      </div>

                      <div className="p-2.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5]">
                        <p className="text-[10px] text-[#777F77] font-medium">
                          Income & Goals
                        </p>
                        <p className="text-xs font-bold text-[#1B5E20] mt-0.5">
                          +{formatCurrency(selectedDaySummary.incomeTotal, currency)}
                        </p>
                        {selectedDaySummary.goalRemindersTotal > 0 ? (
                          <p className="text-[10px] text-[#3D570B] mt-0.5">
                            {formatCurrency(
                              selectedDaySummary.goalRemindersTotal,
                              currency
                            )}{' '}
                            goal reminder
                          </p>
                        ) : (
                          <p className="text-[10px] text-[#777F77] mt-0.5">
                            Net{' '}
                            {formatCurrency(
                              selectedDaySummary.netCashFlow,
                              currency,
                              { showSign: true }
                            )}
                          </p>
                        )}
                      </div>
                    </div>
                  )}
                </div>

                {/* Selected Date Items or Empty State */}
                {selectedDayItems.length === 0 ? (
                  <div className="py-7 px-4 rounded-2xl bg-[#F5F7F3]/75 border border-dashed border-[#D8DFD4] text-center space-y-2.5">
                    <div className="w-10 h-10 rounded-2xl bg-white border border-[#E7EBE5] flex items-center justify-center text-[#777F77] mx-auto">
                      <CalendarIcon className="w-5 h-5" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-[#191B19]">
                        {selectedDayRawItems.length > 0
                          ? 'No items match this filter on this date'
                          : 'No financial activity on this date'}
                      </p>
                      <p className="text-[11px] text-[#777F77] mt-0.5">
                        {selectedDayRawItems.length > 0
                          ? 'Switch back to All to inspect all items for this day.'
                          : 'Tap + to add a transaction or schedule a recurring bill here.'}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                      {selectedDayRawItems.length > 0 ? (
                        <button
                          type="button"
                          onClick={() => setFilterMode('all')}
                          className="px-3.5 py-1.5 rounded-full bg-white border border-[#E7EBE5] text-xs font-semibold text-[#191B19]"
                        >
                          Show All
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={openQuickAddSheet}
                          className="px-3.5 py-1.5 rounded-full bg-[#191B19] text-[#DFFF52] text-xs font-semibold inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Add for This Date</span>
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {selectedDayItems.map((item, idx) => (
                      <CalendarAgendaCard
                        key={item.id}
                        item={item}
                        currency={currency}
                        index={idx}
                        prefersReducedMotion={Boolean(prefersReducedMotion)}
                        onClick={() => handleCardClick(item)}
                      />
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </section>

        {/* RECURRING PAYMENT ACTION SHEET (MARK PAID / SKIP / MANAGE) */}
        <MobileBottomSheet
          isOpen={Boolean(selectedRecurringItem)}
          onClose={() => setSelectedRecurringItem(null)}
          title={selectedRecurringItem?.title || 'Recurring Payment'}
          subtitle={
            selectedRecurringItem
              ? `${selectedRecurringItem.badgeLabel} · ${formatCalendarDateShort(
                  selectedRecurringItem.date
                )}`
              : undefined
          }
          footer={
            selectedRecurringItem ? (
              <div className="space-y-2">
                <button
                  type="submit"
                  form="calendar-mark-paid-form"
                  disabled={isSubmittingAction}
                  className="w-full h-[50px] rounded-full bg-[#191B19] hover:bg-[#252825] text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-sm active:scale-[0.98] transition-all disabled:opacity-50"
                >
                  {isSubmittingAction ? (
                    <PwSpinner className="w-4 h-4 text-[#DFFF52]" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-[#DFFF52]" />
                  )}
                  <span>
                    {isSubmittingAction
                      ? 'Recording Payment...'
                      : 'Mark as Paid'}
                  </span>
                </button>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={isSubmittingAction}
                    onClick={handleSkipSelectedRecurring}
                    className="h-10 rounded-full bg-[#F5F7F3] border border-[#E7EBE5] text-[#191B19] text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-50"
                  >
                    <SkipForward className="w-3.5 h-3.5" />
                    <span>Skip Occurrence</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSubmittingAction}
                    onClick={() => {
                      setSelectedRecurringItem(null);
                      setActiveTab('recurring');
                    }}
                    className="h-10 rounded-full bg-white border border-[#E7EBE5] text-[#191B19] text-xs font-semibold inline-flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                  >
                    <Repeat className="w-3.5 h-3.5" />
                    <span>Manage Rules</span>
                  </button>
                </div>
              </div>
            ) : undefined
          }
        >
          {selectedRecurringItem && (
            <form
              id="calendar-mark-paid-form"
              onSubmit={handleConfirmMarkPaid}
              className="space-y-3.5"
            >
              {actionError && (
                <div className="p-3 rounded-2xl bg-[#FFEFEF] border border-[#F5C2C7] text-xs text-[#B42318] flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{actionError}</span>
                </div>
              )}

              <div className="bg-white rounded-[24px] p-4 border border-[#E7EBE5] space-y-3.5">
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
                      className="w-full min-w-0 h-11 px-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-sm font-semibold text-[#191B19]"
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
                      className="w-full min-w-0 h-11 px-3 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-semibold text-[#191B19]"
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
                    className="w-full h-11 px-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-semibold text-[#191B19]"
                  >
                    {accounts.map((acc) => (
                      <option key={acc.id} value={acc.id}>
                        {acc.name} ({formatCurrency(acc.currentBalance, currency)})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="p-3 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#191B19]">
                      Record expense transaction
                    </p>
                    <p className="text-[11px] text-[#777F77] mt-0.5">
                      Deducts balance & links with duplicate prevention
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
                    placeholder="e.g. Paid via autopay"
                    className="w-full h-11 px-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs text-[#191B19]"
                  />
                </div>
              </div>
            </form>
          )}
        </MobileBottomSheet>

        {/* QUICK-ADD SHEET FOR SELECTED CALENDAR DATE */}
        <MobileBottomSheet
          isOpen={isQuickAddOpen}
          onClose={() => setIsQuickAddOpen(false)}
          title={
            isQuickRecurringForm
              ? 'New Recurring Schedule'
              : `Quick Add · ${formatCalendarDateShort(selectedDate)}`
          }
          subtitle={
            isQuickRecurringForm
              ? `Starts on ${formatCalendarDateShort(selectedDate)}`
              : 'Add a transaction or schedule a recurring bill for this date'
          }
          footer={
            isQuickRecurringForm ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsQuickRecurringForm(false)}
                  className="h-[50px] px-4 rounded-full bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-semibold text-[#191B19]"
                >
                  Back
                </button>
                <button
                  type="submit"
                  form="calendar-quick-recurring-form"
                  disabled={isSavingQuickRec || accounts.length === 0}
                  className="flex-1 h-[50px] rounded-full bg-[#191B19] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isSavingQuickRec ? (
                    <PwSpinner className="w-4 h-4 text-[#DFFF52]" />
                  ) : (
                    <Check className="w-4 h-4 text-[#DFFF52]" />
                  )}
                  <span>
                    {isSavingQuickRec ? 'Saving...' : 'Save Schedule'}
                  </span>
                </button>
              </div>
            ) : undefined
          }
        >
          {!isQuickRecurringForm ? (
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => {
                  setIsQuickAddOpen(false);
                  openAddFlow('manual', 'expense', selectedDate);
                }}
                className="w-full p-4 rounded-[22px] bg-white border border-[#E7EBE5] hover:border-[#191B19] flex items-center justify-between gap-3 text-left transition-all active:scale-[0.99]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-2xl bg-[#FFEFEF] text-[#B42318] flex items-center justify-center shrink-0">
                    <ArrowUpRight className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#191B19]">
                      Add Expense
                    </p>
                    <p className="text-[11px] text-[#777F77]">
                      Pre-filled for {formatCalendarDateShort(selectedDate)}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#777F77] shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsQuickAddOpen(false);
                  openAddFlow('manual', 'income', selectedDate);
                }}
                className="w-full p-4 rounded-[22px] bg-white border border-[#E7EBE5] hover:border-[#191B19] flex items-center justify-between gap-3 text-left transition-all active:scale-[0.99]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-2xl bg-[#E8F5E9] text-[#1B5E20] flex items-center justify-center shrink-0">
                    <ArrowDownLeft className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[#191B19]">
                      Add Income
                    </p>
                    <p className="text-[11px] text-[#777F77]">
                      Log salary, freelance, or deposit on this date
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#777F77] shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => setIsQuickRecurringForm(true)}
                className="w-full p-4 rounded-[22px] bg-[#191B19] text-white flex items-center justify-between gap-3 text-left transition-all active:scale-[0.99]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-2xl bg-[#2B2F2B] text-[#DFFF52] flex items-center justify-center shrink-0">
                    <Repeat className="w-5 h-5" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white">
                      Schedule Recurring Bill
                    </p>
                    <p className="text-[11px] text-white/70">
                      Starts {formatCalendarDateShort(selectedDate)}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-[#DFFF52] shrink-0" />
              </button>
            </div>
          ) : (
            <form
              id="calendar-quick-recurring-form"
              onSubmit={handleCreateQuickRecurring}
              className="space-y-3.5"
            >
              {recError && (
                <div className="p-3 rounded-2xl bg-[#FFEFEF] border border-[#F5C2C7] text-xs text-[#B42318]">
                  {recError}
                </div>
              )}

              <div className="bg-white rounded-[24px] p-4 border border-[#E7EBE5] space-y-3">
                <div>
                  <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                    Name / Merchant *
                  </label>
                  <input
                    type="text"
                    required
                    value={recName}
                    onChange={(e) => setRecName(e.target.value)}
                    placeholder="e.g. Netflix, Rent, Broadband"
                    className="w-full h-11 px-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-sm font-medium text-[#191B19]"
                  />
                </div>

                <div className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
                  <div className="min-w-0">
                    <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                      Amount ({currency}) *
                    </label>
                    <input
                      type="number"
                      required
                      min="0.01"
                      step="0.01"
                      value={recAmount}
                      onChange={(e) => setRecAmount(e.target.value)}
                      placeholder="649"
                      className="w-full min-w-0 h-11 px-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-sm font-semibold text-[#191B19]"
                    />
                  </div>
                  <div className="min-w-0">
                    <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                      Frequency *
                    </label>
                    <select
                      value={recFrequency}
                      onChange={(e) =>
                        setRecFrequency(
                          e.target.value as RecurringExpenseFrequency
                        )
                      }
                      className="w-full min-w-0 h-11 px-3 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-semibold text-[#191B19]"
                    >
                      {RECURRING_EXPENSE_FREQUENCIES.map((f) => (
                        <option key={f} value={f}>
                          {formatFrequencyLabel(f)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#191B19] mb-1.5">
                    Category *
                  </label>
                  <select
                    value={recCategory}
                    onChange={(e) =>
                      setRecCategory(e.target.value as ExpenseCategoryName)
                    }
                    className="w-full h-11 px-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-semibold text-[#191B19]"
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
                    <p className="text-xs text-[#B42318]">
                      Please create an account first under Accounts.
                    </p>
                  ) : (
                    <select
                      value={recAccountId}
                      onChange={(e) => setRecAccountId(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-semibold text-[#191B19]"
                    >
                      {accounts.map((acc) => (
                        <option key={acc.id} value={acc.id}>
                          {acc.name} (
                          {formatCurrency(acc.currentBalance, currency)})
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            </form>
          )}
        </MobileBottomSheet>
      </div>
    </LazyMotion>
  );
}

function CalendarAgendaCard({
  item,
  currency,
  index,
  prefersReducedMotion,
  onClick,
}: {
  item: FinancialCalendarItem;
  currency: string;
  index: number;
  prefersReducedMotion: boolean;
  onClick: () => void;
}) {
  return (
    <m.button
      type="button"
      onClick={onClick}
      initial={prefersReducedMotion ? { opacity: 1 } : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        duration: prefersReducedMotion ? 0.01 : 0.16,
        delay: prefersReducedMotion ? 0 : Math.min(index * 0.03, 0.18),
        ease: [0.22, 1, 0.36, 1],
      }}
      className="w-full p-3 rounded-[20px] bg-white border border-[#E7EBE5] hover:border-[#191B19]/30 shadow-xs flex items-stretch gap-3 text-left active:scale-[0.99] transition-all"
    >
      {/* Reference-inspired colored vertical accent strip */}
      <span
        aria-hidden="true"
        className={`w-1 rounded-full shrink-0 ${getAccentStripClass(item)}`}
      />

      <div className="flex-1 min-w-0 py-0.5">
        <div className="flex items-start justify-between gap-2">
          <p className="text-xs font-bold text-[#191B19] truncate">
            {item.title}
          </p>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-semibold shrink-0 ${getStatusBadgeClass(
              item
            )}`}
          >
            {item.badgeLabel}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2 mt-1">
          <p className="text-[11px] text-[#777F77] truncate inline-flex items-center gap-1">
            {item.source === 'recurring' ? (
              <Repeat className="w-3 h-3 shrink-0" />
            ) : item.source === 'goal_recurring' ||
              item.source === 'goal_target' ? (
              <Target className="w-3 h-3 shrink-0" />
            ) : (
              <Receipt className="w-3 h-3 shrink-0" />
            )}
            <span className="truncate">{item.subtitle}</span>
          </p>

          <span
            className={`text-xs font-bold shrink-0 ${
              item.direction === 'in'
                ? 'text-[#1B5E20]'
                : item.direction === 'savings'
                ? 'text-[#3D570B]'
                : 'text-[#191B19]'
            }`}
          >
            {item.direction === 'in' ? '+' : ''}
            {formatCurrency(item.amount, currency)}
          </span>
        </div>

        {item.isActionableRecurring && (
          <p className="text-[10px] font-medium text-[#5A625A] mt-1">
            Tap to mark paid or skip
          </p>
        )}
      </div>
    </m.button>
  );
}
