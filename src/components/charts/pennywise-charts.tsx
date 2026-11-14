'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { curveMonotoneX } from 'd3-shape';
import {
  AreaChart,
  Area,
  Grid,
  XAxis,
  ChartTooltip,
  SegmentBackground,
  SegmentLineFrom,
  SegmentLineTo,
  PieChart,
  PieSlice,
  PieCenter,
  type ChartSelection,
} from '@/components/ui/charts';
import {
  CategoryBreakdownItem,
  DailySpendingPoint,
  EXPENSE_CATEGORIES,
  ExpenseCategoryName,
  MonthlyAnalyticsSummary,
} from '@/types/pennywise';
import { getCategoryMeta } from '@/lib/categories';
import { formatCurrency } from '@/lib/money';
import { PwIcon, PercentagePillBadge } from '@/components/ui/pw-icon';
import { TrendingDown, TrendingUp } from 'lucide-react';

/**
 * Responsive aspect ratio helper for mobile chart containers:
 * Below 380px: 1.75:1
 * 380px and above: 1.85:1
 */
function useIsMobileNarrow() {
  const [isNarrow, setIsNarrow] = useState(false);

  useEffect(() => {
    function handleResize() {
      setIsNarrow(typeof window !== 'undefined' && window.innerWidth < 380);
    }
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  return isNarrow;
}

function formatPct(value: number): string {
  if (!Number.isFinite(value)) return '0%';
  const rounded = Number(value.toFixed(1));
  return `${rounded}%`;
}

/**
 * 1. Monthly Spending Trend — Interactive Bklit Area Chart
 * Features:
 * - Exact supplied JSX component structure
 * - Real Supabase financial series mapping
 * - Range selection with SegmentBackground, SegmentLineFrom, SegmentLineTo
 * - Non-blocking vertical scroll on touch (touch-action: pan-y)
 * - Responsive aspect ratio: <412px: 2.6 / 1; >=412px: 4 / 1
 * - Indian Rupee (₹) formatting
 */
export function MonthlySpendingAreaChart({
  dailySeries,
  totalExpenses,
  monthLabel,
  currency,
}: {
  dailySeries: DailySpendingPoint[];
  totalExpenses: number;
  monthLabel: string;
  currency: string;
}) {
  const [viewMode, setViewMode] = useState<'daily' | 'cumulative'>('daily');
  const [selection, setSelection] = useState<ChartSelection | null>(null);
  const isNarrow = useIsMobileNarrow();
  const hasSpending = totalExpenses > 0;

  // Transform Supabase/Ledger daily series into Bklit chart data
  const chartData = useMemo(() => {
    if (!dailySeries || dailySeries.length === 0) return [];
    return dailySeries.map((point) => {
      let dateObj: Date;
      if (point.fullDate) {
        const parts = point.fullDate.split('-').map(Number);
        dateObj = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
      } else {
        dateObj = new Date(2024, 0, point.day || 1);
      }
      const currentVal =
        viewMode === 'daily' ? point.currentMonthSpend : point.cumulativeCurrent;
      const previousVal =
        viewMode === 'daily' ? point.previousMonthSpend : point.cumulativePrevious;

      return {
        date: dateObj,
        revenue: currentVal,
        costs: previousVal,
        dateLabel: point.dateLabel || `Day ${point.day}`,
        day: point.day,
      };
    });
  }, [dailySeries, viewMode]);

  // Compute selected date range and total spend
  const selectedRangeSummary = useMemo(() => {
    if (!selection || !selection.active || chartData.length === 0) return null;
    const startIdx = Math.max(
      0,
      Math.min(selection.startIndex, selection.endIndex)
    );
    const endIdx = Math.min(
      chartData.length - 1,
      Math.max(selection.startIndex, selection.endIndex)
    );
    const slice = chartData.slice(startIdx, endIdx + 1);
    if (slice.length === 0) return null;

    const total = slice.reduce((sum, item) => sum + (Number(item.revenue) || 0), 0);
    const startDate = slice[0]?.date
      ? slice[0].date.toLocaleDateString('en-IN', {
          month: 'short',
          day: 'numeric',
        })
      : '';
    const endDate = slice[slice.length - 1]?.date
      ? slice[slice.length - 1].date.toLocaleDateString('en-IN', {
          month: 'short',
          day: 'numeric',
        })
      : '';

    return { total, startDate, endDate, count: slice.length };
  }, [selection, chartData]);

  const handleClearSelection = useCallback(() => {
    setSelection(null);
  }, []);

  const handleModeChange = useCallback((mode: 'daily' | 'cumulative') => {
    setViewMode(mode);
    setSelection(null);
  }, []);

  // Peak day & prior month totals for context strip
  const trendStats = useMemo(() => {
    if (!dailySeries || dailySeries.length === 0) {
      return { peakSpend: 0, peakLabel: '', priorTotal: 0 };
    }
    let peakSpend = 0;
    let peakLabel = '';
    for (const pt of dailySeries) {
      if (pt.currentMonthSpend > peakSpend) {
        peakSpend = pt.currentMonthSpend;
        peakLabel = pt.dateLabel || `Day ${pt.day}`;
      }
    }
    const lastPt = dailySeries[dailySeries.length - 1];
    const priorTotal = lastPt ? lastPt.cumulativePrevious : 0;
    return { peakSpend, peakLabel, priorTotal };
  }, [dailySeries]);

  return (
    <div className="bg-[#EBF0E9] rounded-[28px] p-4 border border-[#E7EBE5] overflow-hidden">
      {/* Top Header */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-white border border-[#E7EBE5] flex items-center justify-center text-[#191B19] shrink-0">
            <PwIcon name="TrendingUp" className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[#191B19] tracking-tight truncate">
              Monthly Spending Trend
            </h3>
            <p className="text-[11px] text-[#777F77] truncate">{monthLabel}</p>
          </div>
        </div>

        {/* Mode Toggle Pill */}
        <div className="inline-flex items-center bg-white rounded-full p-0.5 border border-[#E7EBE5] shrink-0">
          <button
            type="button"
            onClick={() => handleModeChange('daily')}
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-all ${
              viewMode === 'daily'
                ? 'bg-[#191B19] text-white shadow-xs'
                : 'text-[#777F77]'
            }`}
          >
            Daily
          </button>
          <button
            type="button"
            onClick={() => handleModeChange('cumulative')}
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-all ${
              viewMode === 'cumulative'
                ? 'bg-[#191B19] text-white shadow-xs'
                : 'text-[#777F77]'
            }`}
          >
            Cumulative
          </button>
        </div>
      </div>

      {!hasSpending ? (
        <div className="h-[175px] rounded-2xl bg-white/70 border border-dashed border-[#CFD7CB] flex flex-col items-center justify-center px-4 text-center">
          <p className="text-xs font-medium text-[#191B19]">
            No expenses recorded in {monthLabel}
          </p>
          <p className="text-[11px] text-[#777F77] mt-1">
            Add an expense or scan a receipt to visualize your monthly spending area chart.
          </p>
        </div>
      ) : (
        <div className="w-full space-y-2.5">
          {/* Compact Summary & Series Legend Strip */}
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-white/75 border border-[#DFE7DC] text-[11px]">
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="w-2 h-2 rounded-full bg-[#191B19] shrink-0" />
                <span className="text-[#777F77] truncate">
                  {viewMode === 'daily' ? 'Peak day:' : 'Cumulative:'}
                </span>
                <span className="font-bold text-[#191B19] tabular-nums shrink-0">
                  {formatCurrency(
                    viewMode === 'daily' ? trendStats.peakSpend : totalExpenses,
                    currency
                  )}
                </span>
                {viewMode === 'daily' && trendStats.peakLabel && (
                  <span className="text-[10px] text-[#777F77] shrink-0">
                    ({trendStats.peakLabel})
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0 text-[10px] font-medium text-[#777F77]">
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#191B19]" />
                Current
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-[#84B553]" />
                Prior
              </span>
            </div>
          </div>

          {/* Contained Plot Surface */}
          <div className="rounded-2xl bg-white/85 border border-[#DFE7DC] px-2 pt-2.5 pb-1.5 overflow-hidden">
            <AreaChart
              key={viewMode}
              aspectRatio={isNarrow ? '1.75 / 1' : '1.85 / 1'}
              className="min-h-[176px]"
              margin={{ top: 14, right: 16, bottom: 28, left: 16 }}
              data={chartData}
              onSelectionChange={setSelection}
            >
              <Grid horizontal />
              <Area
                curve={curveMonotoneX}
                dataKey="revenue"
                fill="var(--chart-line-primary)"
                fillOpacity={0.28}
                strokeWidth={2.25}
              />
              <Area
                curve={curveMonotoneX}
                dataKey="costs"
                fill="var(--chart-line-secondary)"
                fillOpacity={0.18}
                strokeWidth={1.75}
              />
              <SegmentBackground />
              <SegmentLineFrom />
              <SegmentLineTo />
              <XAxis />
              <ChartTooltip
                rows={(point) => [
                  {
                    color: 'var(--chart-line-primary)',
                    label:
                      viewMode === 'daily'
                        ? `${monthLabel.split(' ')[0]} Daily`
                        : `${monthLabel.split(' ')[0]} Total`,
                    value: formatCurrency(Number(point.revenue || 0), currency),
                  },
                  {
                    color: 'var(--chart-line-secondary)',
                    label:
                      viewMode === 'daily'
                        ? 'Prior Month Daily'
                        : 'Prior Month Total',
                    value: formatCurrency(Number(point.costs || 0), currency),
                  },
                ]}
              />
            </AreaChart>
          </div>

          {/* Interactive Range Selection Callout */}
          {selectedRangeSummary && (
            <div className="px-3.5 py-2.5 rounded-2xl bg-[#191B19] text-white flex items-center justify-between text-xs animate-fadeIn shadow-pw-card">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2 h-2 rounded-full bg-[#DFFF52] shrink-0" />
                <span className="text-[11px] text-[#E7EBE5] truncate">
                  Selected:{' '}
                  <strong className="text-white font-semibold">
                    {selectedRangeSummary.startDate} – {selectedRangeSummary.endDate}
                  </strong>{' '}
                  ({selectedRangeSummary.count} days)
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-bold text-[#DFFF52] text-xs">
                  {formatCurrency(selectedRangeSummary.total, currency)}
                </span>
                <button
                  type="button"
                  onClick={handleClearSelection}
                  className="text-white/70 hover:text-white text-[10px] underline ml-1 cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * 2. Previous Month Comparison — Dual-Series Bklit Area Chart
 * Features:
 * - Exact supplied AreaChart JSX component structure
 * - Dual area curves comparing current vs prior month cumulative spending
 * - Responsive aspect ratio: <412px: 2.6 / 1; >=412px: 4 / 1
 * - Preserved summary strip, badges, and monetary comparisons
 */
export function PreviousMonthComparisonChart({
  analytics,
  currency,
}: {
  analytics: MonthlyAnalyticsSummary;
  currency: string;
}) {
  const {
    dailySeries,
    monthLabel,
    previousMonthLabel,
    totalExpenses,
    previousMonthExpenses,
    expenseDifferenceAmount,
    expenseDifferencePercent,
  } = analytics;

  const isNarrow = useIsMobileNarrow();
  const hasAnyData = totalExpenses > 0 || previousMonthExpenses > 0;
  const isSpendingHigher = expenseDifferenceAmount > 0;
  const isSpendingLower = expenseDifferenceAmount < 0;

  // Comparison series mapped to revenue (current) and costs (prior)
  const chartData = useMemo(() => {
    if (!dailySeries || dailySeries.length === 0) return [];
    return dailySeries.map((point) => {
      let dateObj: Date;
      if (point.fullDate) {
        const parts = point.fullDate.split('-').map(Number);
        dateObj = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1);
      } else {
        dateObj = new Date(2024, 0, point.day || 1);
      }
      return {
        date: dateObj,
        revenue: point.cumulativeCurrent,
        costs: point.cumulativePrevious,
        dateLabel: point.dateLabel || `Day ${point.day}`,
        day: point.day,
      };
    });
  }, [dailySeries]);

  return (
    <div className="bg-white rounded-[28px] p-4 border border-[#E7EBE5] shadow-pw-card overflow-hidden">
      {/* Header */}
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-[#EBF0E9] flex items-center justify-center text-[#191B19] shrink-0">
            <PwIcon name="Calendar" className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[#191B19] tracking-tight truncate">
              Previous Month Comparison
            </h3>
            <p className="text-[11px] text-[#777F77] truncate">
              Cumulative spending trajectory
            </p>
          </div>
        </div>

        {/* Difference Badge in Monetary & Percentage terms */}
        {hasAnyData && (
          <div
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 ${
              isSpendingLower
                ? 'bg-[#DFFF52] text-[#191B19]'
                : isSpendingHigher
                ? 'bg-[#FFEFEF] text-[#B42318]'
                : 'bg-[#EBF0E9] text-[#191B19]'
            }`}
          >
            {isSpendingLower ? (
              <TrendingDown className="w-3.5 h-3.5" />
            ) : isSpendingHigher ? (
              <TrendingUp className="w-3.5 h-3.5" />
            ) : null}
            <span>
              {expenseDifferencePercent !== null
                ? `${expenseDifferencePercent > 0 ? '+' : ''}${expenseDifferencePercent}%`
                : formatCurrency(expenseDifferenceAmount, currency, {
                    showSign: true,
                    compact: true,
                  })}
            </span>
          </div>
        )}
      </div>

      {/* Monetary Summary Strip */}
      <div className="grid grid-cols-2 gap-2.5 mb-2.5">
        <div className="rounded-2xl bg-[#F5F7F3] p-3 border border-[#E7EBE5]">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#191B19] shrink-0" />
            <span className="text-[11px] text-[#777F77] font-medium truncate">
              {monthLabel}
            </span>
          </div>
          <p className="text-sm font-semibold text-[#191B19] mt-1 tabular-nums">
            {formatCurrency(totalExpenses, currency)}
          </p>
        </div>

        <div className="rounded-2xl bg-[#F5F7F3] p-3 border border-[#E7EBE5]">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-[#84B553] shrink-0" />
            <span className="text-[11px] text-[#777F77] font-medium truncate">
              {previousMonthLabel}
            </span>
          </div>
          <p className="text-sm font-semibold text-[#191B19] mt-1 tabular-nums">
            {formatCurrency(previousMonthExpenses, currency)}
          </p>
        </div>
      </div>

      {/* Difference Callout Banner */}
      <div className="mb-3 px-3 py-2 rounded-2xl bg-[#EBF0E9]/70 flex items-center justify-between gap-2 text-xs">
        <span className="text-[#777F77] truncate">
          Difference vs {previousMonthLabel.split(' ')[0]}
        </span>
        <span className="font-semibold text-[#191B19] text-right shrink-0">
          {formatCurrency(expenseDifferenceAmount, currency, { showSign: true })}
          {expenseDifferencePercent !== null
            ? ` (${expenseDifferencePercent > 0 ? '+' : ''}${expenseDifferencePercent}%)`
            : ' (No prior month spend)'}
        </span>
      </div>

      {!hasAnyData ? (
        <div className="h-[165px] rounded-2xl bg-[#F5F7F3] border border-dashed border-[#D8DFD4] flex flex-col items-center justify-center px-4 text-center">
          <p className="text-xs font-medium text-[#191B19]">
            No comparison data yet
          </p>
          <p className="text-[11px] text-[#777F77] mt-1">
            Record expenses in {monthLabel} or {previousMonthLabel} to compare periods.
          </p>
        </div>
      ) : (
        <div className="rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] px-2 pt-2.5 pb-1.5 overflow-hidden">
          <AreaChart
            aspectRatio={isNarrow ? '1.75 / 1' : '1.85 / 1'}
            className="min-h-[176px]"
            margin={{ top: 14, right: 16, bottom: 28, left: 16 }}
            data={chartData}
          >
            <Grid horizontal />
            <Area
              curve={curveMonotoneX}
              dataKey="revenue"
              fill="var(--chart-line-primary)"
              fillOpacity={0.28}
              strokeWidth={2.25}
            />
            <Area
              curve={curveMonotoneX}
              dataKey="costs"
              fill="var(--chart-line-secondary)"
              fillOpacity={0.18}
              strokeWidth={1.75}
            />
            <SegmentBackground />
            <SegmentLineFrom />
            <SegmentLineTo />
            <XAxis />
            <ChartTooltip
              rows={(point) => [
                {
                  color: 'var(--chart-line-primary)',
                  label: `${monthLabel}`,
                  value: formatCurrency(Number(point.revenue || 0), currency),
                },
                {
                  color: 'var(--chart-line-secondary)',
                  label: `${previousMonthLabel}`,
                  value: formatCurrency(Number(point.costs || 0), currency),
                },
              ]}
            />
          </AreaChart>
        </div>
      )}
    </div>
  );
}

export interface CategoryAnalyticsViewState {
  allCategories: CategoryBreakdownItem[];
  visibleCategories: CategoryBreakdownItem[];
  selectedCategoryItem: CategoryBreakdownItem | null;
  selectedSliceIndex: number | null;
  isAllActive: boolean;
  centerDisplay: {
    label: string;
    amount: number;
    percentage: number | null;
    sublabel: string;
    isSelected: boolean;
  };
}

/**
 * Pure state-derivation helper for Category Analytics:
 * - Separates 1) category selection (`selectedCategory`), 2) resetting to All (`null`),
 *   3) expanding/collapsing the full 12-category list (`isExpanded`), and 4) transaction filter target.
 * - Safe division-by-zero handling when `totalExpenses === 0`.
 */
export function deriveCategoryAnalyticsView({
  breakdown,
  totalExpenses,
  monthLabel,
  selectedCategory,
  isExpanded,
  collapsedLimit = 4,
}: {
  breakdown: CategoryBreakdownItem[];
  totalExpenses: number;
  monthLabel: string;
  selectedCategory: string | null;
  isExpanded: boolean;
  collapsedLimit?: number;
}): CategoryAnalyticsViewState {
  const safeTotal = totalExpenses > 0 ? totalExpenses : 0;

  // 1. Active spending categories (sorted descending by amount)
  const activeMap = new Map<string, CategoryBreakdownItem>();
  const activeItems: CategoryBreakdownItem[] = breakdown
    .filter((item) => item.amount > 0)
    .map((item) => {
      const pct =
        safeTotal > 0
          ? Number(((item.amount / safeTotal) * 100).toFixed(1))
          : 0;
      const normalized: CategoryBreakdownItem = {
        ...item,
        percentage: pct,
      };
      activeMap.set(item.category, normalized);
      return normalized;
    });

  // 2. Remaining expense categories with ₹0 and 0%
  const zeroItems: CategoryBreakdownItem[] = [];
  for (const cat of EXPENSE_CATEGORIES) {
    if (!activeMap.has(cat)) {
      const meta = getCategoryMeta(cat);
      zeroItems.push({
        category: cat as ExpenseCategoryName,
        amount: 0,
        percentage: 0,
        count: 0,
        color: meta.color,
        icon: meta.icon,
      });
    }
  }

  const allCategories = [...activeItems, ...zeroItems];

  // 3. Selected category item (or null when "All" is active)
  const selectedCategoryItem =
    selectedCategory !== null
      ? allCategories.find((item) => item.category === selectedCategory) || null
      : null;

  const isAllActive = selectedCategoryItem === null;

  // 4. Slice index in the non-zero doughnut chart breakdown
  const selectedSliceIndex =
    selectedCategoryItem !== null
      ? (() => {
          const idx = activeItems.findIndex(
            (item) => item.category === selectedCategoryItem.category
          );
          return idx >= 0 ? idx : null;
        })()
      : null;

  // 5. Visible categories in the breakdown list
  let visibleCategories: CategoryBreakdownItem[];
  if (isExpanded) {
    visibleCategories = allCategories;
  } else {
    const baseSlice = activeItems.slice(0, collapsedLimit);
    if (
      selectedCategoryItem &&
      !baseSlice.some((item) => item.category === selectedCategoryItem.category)
    ) {
      visibleCategories = [...baseSlice, selectedCategoryItem];
    } else {
      visibleCategories = baseSlice;
    }
  }

  // 6. Central doughnut label, amount, and percentage
  const centerDisplay = selectedCategoryItem
    ? {
        label: selectedCategoryItem.category,
        amount: selectedCategoryItem.amount,
        percentage: selectedCategoryItem.percentage,
        sublabel: `${selectedCategoryItem.count} ${
          selectedCategoryItem.count === 1 ? 'expense' : 'expenses'
        }`,
        isSelected: true,
      }
    : {
        label: 'Total Spent',
        amount: safeTotal,
        percentage: null,
        sublabel: (monthLabel || '').split(' ')[0] || 'Month',
        isSelected: false,
      };

  return {
    allCategories,
    visibleCategories,
    selectedCategoryItem,
    selectedSliceIndex,
    isAllActive,
    centerDisplay,
  };
}

/**
 * 3. Category Analytics — Interactive Bklit Pie Chart with Synchronized Breakdown
 * Features:
 * - Single source of truth (`selectedCategory: string | null`) for slice, center, header, and list
 * - Genuine "All" reset button that restores total spending and full doughnut state
 * - Independent "Show All Categories" / "Show Less" toggle revealing all 12 spending categories
 * - Context-sensitive "Filter by [Category]" action to inspect matching transactions
 */
export function CategoryDonutChart({
  breakdown,
  totalExpenses,
  monthLabel,
  currency,
  onSelectCategoryFilter,
}: {
  breakdown: CategoryBreakdownItem[];
  totalExpenses: number;
  monthLabel: string;
  currency: string;
  onSelectCategoryFilter?: (category: string) => void;
}) {
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);

  // Reset active category if month changes or selected category is no longer valid
  useEffect(() => {
    setSelectedCategory(null);
  }, [monthLabel]);

  const view = useMemo(
    () =>
      deriveCategoryAnalyticsView({
        breakdown,
        totalExpenses,
        monthLabel,
        selectedCategory,
        isExpanded,
      }),
    [breakdown, totalExpenses, monthLabel, selectedCategory, isExpanded]
  );

  // Map active spending categories to Bklit pie slices
  const pieData = useMemo(() => {
    return breakdown
      .filter((item) => item.amount > 0)
      .map((item, idx) => ({
        label: item.category,
        value: item.amount,
        color: item.color || `var(--chart-slice-${(idx % 8) + 1})`,
      }));
  }, [breakdown]);

  const handleResetToAll = useCallback(() => {
    setSelectedCategory(null);
  }, []);

  const handleSliceChange = useCallback(
    (index: number | null) => {
      if (index === null) {
        setSelectedCategory(null);
        return;
      }
      const target = pieData[index];
      if (!target) {
        setSelectedCategory(null);
        return;
      }
      setSelectedCategory((prev) =>
        prev === target.label ? null : target.label
      );
    },
    [pieData]
  );

  const handleToggleCategoryRow = useCallback((categoryName: string) => {
    setSelectedCategory((prev) =>
      prev === categoryName ? null : categoryName
    );
  }, []);

  const activeCategory = view.selectedCategoryItem;

  return (
    <div className="bg-white rounded-[28px] p-4 border border-[#E7EBE5] shadow-pw-card overflow-hidden">
      {/* Card Header */}
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-[#EBF0E9] flex items-center justify-center text-[#191B19] shrink-0">
            <PwIcon name="CircleDot" className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-[#191B19] tracking-tight truncate">
              Category Analytics
            </h3>
            <p className="text-[11px] text-[#777F77] truncate">
              Tap any slice or category row to inspect
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            aria-pressed={view.isAllActive}
            onClick={handleResetToAll}
            className={`px-2.5 py-1 rounded-full text-[10px] font-semibold transition-all active:scale-95 ${
              view.isAllActive
                ? 'bg-[#191B19] text-white border border-[#191B19]'
                : 'bg-[#F5F7F3] hover:bg-[#DFFF52] text-[#191B19] border border-[#CFD7CB] cursor-pointer'
            }`}
          >
            All
          </button>
          {activeCategory ? (
            <PercentagePillBadge
              percentage={Number(activeCategory.percentage.toFixed(1))}
              variant="lime"
            />
          ) : (
            <span className="text-[11px] font-semibold text-[#191B19] px-2.5 py-1 rounded-full bg-[#EBF0E9]">
              {pieData.length} {pieData.length === 1 ? 'Category' : 'Categories'}
            </span>
          )}
        </div>
      </div>

      {pieData.length === 0 && !isExpanded ? (
        <div className="space-y-3">
          <div className="h-[165px] rounded-2xl bg-[#F5F7F3] border border-dashed border-[#D8DFD4] flex flex-col items-center justify-center px-4 text-center">
            <p className="text-xs font-medium text-[#191B19]">
              No category breakdown for {monthLabel}
            </p>
            <p className="text-[11px] text-[#777F77] mt-1">
              Categorized expenses will appear here in an interactive donut chart.
            </p>
          </div>
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => setIsExpanded(true)}
              className="px-3 py-1.5 rounded-full bg-[#F5F7F3] hover:bg-[#EBF0E9] border border-[#E7EBE5] text-[#191B19] text-[11px] font-semibold transition-colors"
            >
              Show All Categories
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-3.5">
          {/* Centered Bklit Pie Chart */}
          {pieData.length > 0 && (
            <div className="flex items-center justify-center py-2 rounded-2xl bg-[#F5F7F3]/70 border border-[#E7EBE5]/80">
              <PieChart
                data={pieData}
                hoveredIndex={view.selectedSliceIndex}
                hoverOffset={6}
                innerRadius={58}
                onHoverChange={handleSliceChange}
                size={188}
              >
                {pieData.map((_, i) => (
                  <PieSlice index={i} key={i} />
                ))}
                <PieCenter defaultLabel="Total Spent">
                  {() => (
                    <div
                      onClick={() => {
                        if (view.centerDisplay.isSelected) {
                          handleResetToAll();
                        }
                      }}
                      className={`flex flex-col items-center justify-center text-center px-2 select-none ${
                        view.centerDisplay.isSelected
                          ? 'cursor-pointer pointer-events-auto'
                          : ''
                      }`}
                    >
                      <span className="text-[9px] font-semibold text-[#777F77] uppercase tracking-wider leading-tight max-w-[104px] line-clamp-1">
                        {view.centerDisplay.label}
                      </span>
                      <span className="text-sm font-bold text-[#191B19] tracking-tight mt-0.5 tabular-nums">
                        {formatCurrency(view.centerDisplay.amount, currency, {
                          compact: view.centerDisplay.amount >= 100000,
                        })}
                      </span>
                      {view.centerDisplay.isSelected &&
                      view.centerDisplay.percentage !== null ? (
                        <span className="text-[10px] font-semibold text-[#191B19] bg-[#DFFF52] px-2 py-0.5 rounded-full mt-1 leading-none tabular-nums">
                          {formatPct(view.centerDisplay.percentage)}
                        </span>
                      ) : (
                        <span className="text-[9px] font-medium text-[#777F77] mt-0.5">
                          {view.centerDisplay.sublabel}
                        </span>
                      )}
                    </div>
                  )}
                </PieCenter>
              </PieChart>
            </div>
          )}

          {/* Synchronized Category Breakdown List */}
          <div
            role="list"
            aria-label="Spending categories breakdown"
            className={`w-full space-y-1.5 ${
              isExpanded
                ? 'max-h-[248px] overflow-y-auto overscroll-contain pr-1'
                : ''
            }`}
          >
            {view.visibleCategories.map((item) => {
              const isSelected = activeCategory?.category === item.category;
              const isDimmed = activeCategory !== null && !isSelected;

              return (
                <button
                  key={item.category}
                  type="button"
                  role="listitem"
                  aria-pressed={isSelected}
                  onClick={() => handleToggleCategoryRow(item.category)}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-2xl border text-left transition-all ${
                    isSelected
                      ? 'bg-[#F5F7F3] border-[#191B19]/25 shadow-2xs'
                      : 'border-transparent hover:bg-[#F5F7F3]/80'
                  } ${isDimmed ? 'opacity-65 hover:opacity-100' : 'opacity-100'}`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: item.color }}
                    />
                    <span className="text-xs font-semibold text-[#191B19] truncate">
                      {item.category}
                    </span>
                    {isExpanded && item.count > 0 && (
                      <span className="text-[10px] font-medium text-[#777F77] shrink-0">
                        ({item.count})
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-semibold text-[#191B19] tabular-nums">
                      {formatCurrency(item.amount, currency)}
                    </span>
                    <span
                      className={`text-[10px] font-semibold text-[#191B19] px-2 py-0.5 rounded-full tabular-nums ${
                        isSelected ? 'bg-[#DFFF52]' : 'bg-[#EBF0E9]'
                      }`}
                    >
                      {formatPct(item.percentage)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Independent Bottom Controls: Expand/Collapse All 12 Categories + Filter by Selected Category */}
          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              aria-expanded={isExpanded}
              onClick={() => setIsExpanded((prev) => !prev)}
              className="px-3 py-1.5 rounded-full bg-[#F5F7F3] hover:bg-[#EBF0E9] border border-[#E7EBE5] text-[#191B19] text-[11px] font-semibold transition-colors"
            >
              {isExpanded
                ? 'Show Less'
                : `Show All Categories`}
            </button>

            {activeCategory && onSelectCategoryFilter && (
              <button
                type="button"
                onClick={() => onSelectCategoryFilter(activeCategory.category)}
                className="px-3.5 py-1.5 rounded-full bg-[#191B19] text-white text-[11px] font-semibold hover:bg-[#202320] transition-colors truncate max-w-[180px]"
              >
                Filter by {activeCategory.category}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
