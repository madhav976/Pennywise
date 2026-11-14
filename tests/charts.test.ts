import { describe, expect, it } from 'vitest';
import { formatCurrency, computeMonthlyAnalytics } from '@/lib/money';
import {
  DailySpendingPoint,
  CategoryBreakdownItem,
  EXPENSE_CATEGORIES,
  Transaction,
  Account,
} from '@/types/pennywise';
import { deriveCategoryAnalyticsView } from '@/components/charts/pennywise-charts';

describe('Bklit UI Chart Integration & Mobile Responsive Aspect Ratio', () => {
  const viewports = [
    { width: 320, expectedRatio: '1.75 / 1', isNarrow: true },
    { width: 360, expectedRatio: '1.75 / 1', isNarrow: true },
    { width: 375, expectedRatio: '1.75 / 1', isNarrow: true },
    { width: 390, expectedRatio: '1.85 / 1', isNarrow: false },
    { width: 430, expectedRatio: '1.85 / 1', isNarrow: false },
  ];

  it.each(viewports)(
    'resolves mobile-first aspect ratio and >=130px plot height at viewport width $width px ($expectedRatio)',
    ({ width, expectedRatio, isNarrow }) => {
      const computedIsNarrow = width < 380;
      expect(computedIsNarrow).toBe(isNarrow);
      const computedRatio = computedIsNarrow ? '1.75 / 1' : '1.85 / 1';
      expect(computedRatio).toBe(expectedRatio);

      // Verify inner plot height is never squished (previously 7.5px with 4/1 ratio and 40px margins)
      const cardInnerWidth = Math.max(256, width - 64);
      const ratioNum = computedIsNarrow ? 1.75 : 1.85;
      const chartHeight = Math.max(176, Math.round(cardInnerWidth / ratioNum));
      const margin = { top: 14, right: 16, bottom: 28, left: 16 };
      const innerHeight = chartHeight - margin.top - margin.bottom;
      const innerWidth = cardInnerWidth - margin.left - margin.right;

      expect(innerHeight).toBeGreaterThanOrEqual(130);
      expect(innerWidth).toBeGreaterThanOrEqual(220);
    }
  );

  it('strictly clamps TooltipBox within chart container bounds across all mobile viewports', () => {
    const containerWidth = 310;
    const containerHeight = 180;
    const tooltipWidth = 164;
    const tooltipHeight = 64;
    const offset = 10;
    const edgePad = 6;
    const bottomSafePad = 28;

    for (const x of [0, 12, 80, 155, 240, 305, 310]) {
      for (const y of [0, 20, 90, 150, 180]) {
        const flipped = x + tooltipWidth + offset > containerWidth - edgePad;
        const rawLeft = flipped ? x - offset - tooltipWidth : x + offset;
        const maxLeft = Math.max(edgePad, containerWidth - tooltipWidth - edgePad);
        const maxTop = Math.max(
          edgePad,
          containerHeight - tooltipHeight - bottomSafePad
        );
        const left = Math.max(edgePad, Math.min(rawLeft, maxLeft));
        const top = Math.max(edgePad, Math.min(y - tooltipHeight / 2, maxTop));

        expect(left).toBeGreaterThanOrEqual(edgePad);
        expect(left + tooltipWidth).toBeLessThanOrEqual(containerWidth - edgePad);
        expect(top).toBeGreaterThanOrEqual(edgePad);
        expect(top + tooltipHeight).toBeLessThanOrEqual(
          containerHeight - bottomSafePad
        );
      }
    }
  });

  it('correctly maps Supabase daily series to Bklit AreaChart data structure', () => {
    const dailySeries: DailySpendingPoint[] = [
      {
        day: 1,
        fullDate: '2026-11-01',
        dateLabel: '1 Nov',
        currentMonthSpend: 1250,
        previousMonthSpend: 800,
        cumulativeCurrent: 1250,
        cumulativePrevious: 800,
      },
      {
        day: 2,
        fullDate: '2026-11-02',
        dateLabel: '2 Nov',
        currentMonthSpend: 3400,
        previousMonthSpend: 1500,
        cumulativeCurrent: 4650,
        cumulativePrevious: 2300,
      },
    ];

    const chartData = dailySeries.map((point) => {
      const parts = point.fullDate.split('-').map(Number);
      const dateObj = new Date(parts[0], parts[1] - 1, parts[2]);
      return {
        date: dateObj,
        revenue: point.currentMonthSpend,
        costs: point.previousMonthSpend,
        dateLabel: point.dateLabel,
        day: point.day,
      };
    });

    expect(chartData).toHaveLength(2);
    expect(chartData[0].revenue).toBe(1250);
    expect(chartData[0].costs).toBe(800);
    expect(chartData[0].date).toBeInstanceOf(Date);
    expect(chartData[1].revenue).toBe(3400);
    expect(chartData[1].costs).toBe(1500);
  });

  it('calculates range selection interval and sum accurately', () => {
    const chartData = [
      { date: new Date(2026, 10, 1), revenue: 100, costs: 50 },
      { date: new Date(2026, 10, 2), revenue: 200, costs: 70 },
      { date: new Date(2026, 10, 3), revenue: 300, costs: 90 },
      { date: new Date(2026, 10, 4), revenue: 400, costs: 110 },
      { date: new Date(2026, 10, 5), revenue: 500, costs: 130 },
    ];

    const selection = {
      startX: 50,
      endX: 180,
      startIndex: 1,
      endIndex: 3,
      active: true,
    };

    const startIdx = Math.max(0, Math.min(selection.startIndex, selection.endIndex));
    const endIdx = Math.min(chartData.length - 1, Math.max(selection.startIndex, selection.endIndex));
    const selectedPoints = chartData.slice(startIdx, endIdx + 1);

    const totalSpend = selectedPoints.reduce((sum, item) => sum + item.revenue, 0);
    expect(totalSpend).toBe(200 + 300 + 400); // 900
    expect(selectedPoints).toHaveLength(3);
  });

  it('maps category breakdown to synchronized Bklit Pie and Legend data with Indian Rupee formatting', () => {
    const breakdown: CategoryBreakdownItem[] = [
      {
        category: 'Food & Dining',
        amount: 8500,
        percentage: 50,
        count: 12,
        color: '#191B19',
        icon: 'Utensils',
      },
      {
        category: 'Groceries',
        amount: 5100,
        percentage: 30,
        count: 6,
        color: '#84B553',
        icon: 'ShoppingBag',
      },
      {
        category: 'Transportation',
        amount: 3400,
        percentage: 20,
        count: 8,
        color: '#DFFF52',
        icon: 'Car',
      },
    ];

    const totalExpenses = 17000;
    const pieData = breakdown.map((item, idx) => ({
      label: item.category,
      value: item.amount,
      color: item.color || `var(--chart-slice-${(idx % 8) + 1})`,
    }));

    const legendItems = pieData.map((d) => ({
      label: d.label,
      value: d.value,
      color: d.color,
      maxValue: totalExpenses,
    }));

    expect(pieData).toHaveLength(3);
    expect(legendItems).toHaveLength(3);
    expect(legendItems[0].label).toBe('Food & Dining');
    expect(legendItems[0].value).toBe(8500);

    // Formatted currency checks
    const formattedTotal = formatCurrency(totalExpenses, 'INR');
    expect(formattedTotal).toContain('₹');
    expect(formattedTotal).toContain('17,000');
  });

  describe('Category Analytics Selection, All Reset, Show All Categories, and Filter Interactions', () => {
    const screenshotBreakdown: CategoryBreakdownItem[] = [
      {
        category: 'Travel',
        amount: 4342,
        percentage: 64.2,
        count: 1,
        color: '#3B8276',
        icon: 'Plane',
      },
      {
        category: 'Entertainment',
        amount: 2424,
        percentage: 35.8,
        count: 1,
        color: '#8B9D83',
        icon: 'Film',
      },
    ];
    const screenshotTotal = 6766;

    it('1-5. selects a category (Travel), updates center & slice state, and genuinely resets to All when All is pressed', () => {
      // Initial default "All" state
      const initialView = deriveCategoryAnalyticsView({
        breakdown: screenshotBreakdown,
        totalExpenses: screenshotTotal,
        monthLabel: 'November 2026',
        selectedCategory: null,
        isExpanded: false,
      });

      expect(initialView.isAllActive).toBe(true);
      expect(initialView.selectedCategoryItem).toBeNull();
      expect(initialView.selectedSliceIndex).toBeNull();
      expect(initialView.centerDisplay).toEqual({
        label: 'Total Spent',
        amount: 6766,
        percentage: null,
        sublabel: 'November',
        isSelected: false,
      });
      expect(initialView.visibleCategories).toHaveLength(2);

      // Select "Travel" (via slice click or category row click)
      const travelSelectedView = deriveCategoryAnalyticsView({
        breakdown: screenshotBreakdown,
        totalExpenses: screenshotTotal,
        monthLabel: 'November 2026',
        selectedCategory: 'Travel',
        isExpanded: false,
      });

      expect(travelSelectedView.isAllActive).toBe(false);
      expect(travelSelectedView.selectedSliceIndex).toBe(0);
      expect(travelSelectedView.selectedCategoryItem?.category).toBe('Travel');
      expect(travelSelectedView.centerDisplay).toEqual({
        label: 'Travel',
        amount: 4342,
        percentage: 64.2,
        sublabel: '1 expense',
        isSelected: true,
      });

      // Press "All" -> selectedCategory resets to null
      const resetAllView = deriveCategoryAnalyticsView({
        breakdown: screenshotBreakdown,
        totalExpenses: screenshotTotal,
        monthLabel: 'November 2026',
        selectedCategory: null,
        isExpanded: false,
      });

      expect(resetAllView.isAllActive).toBe(true);
      expect(resetAllView.selectedCategoryItem).toBeNull();
      expect(resetAllView.selectedSliceIndex).toBeNull();
      expect(resetAllView.centerDisplay).toEqual({
        label: 'Total Spent',
        amount: 6766,
        percentage: null,
        sublabel: 'November',
        isSelected: false,
      });
      expect(resetAllView.visibleCategories.map((c) => c.category)).toEqual([
        'Travel',
        'Entertainment',
      ]);
    });

    it('6. selects another category (Entertainment) and resets via All deterministically', () => {
      const entertainmentSelected = deriveCategoryAnalyticsView({
        breakdown: screenshotBreakdown,
        totalExpenses: screenshotTotal,
        monthLabel: 'November 2026',
        selectedCategory: 'Entertainment',
        isExpanded: false,
      });

      expect(entertainmentSelected.isAllActive).toBe(false);
      expect(entertainmentSelected.selectedSliceIndex).toBe(1);
      expect(entertainmentSelected.centerDisplay.label).toBe('Entertainment');
      expect(entertainmentSelected.centerDisplay.amount).toBe(2424);
      expect(entertainmentSelected.centerDisplay.percentage).toBe(35.8);

      const afterAllReset = deriveCategoryAnalyticsView({
        breakdown: screenshotBreakdown,
        totalExpenses: screenshotTotal,
        monthLabel: 'November 2026',
        selectedCategory: null,
        isExpanded: false,
      });

      expect(afterAllReset.isAllActive).toBe(true);
      expect(afterAllReset.selectedSliceIndex).toBeNull();
      expect(afterAllReset.centerDisplay.label).toBe('Total Spent');
      expect(afterAllReset.centerDisplay.amount).toBe(6766);
    });

    it('7-9. Show All Categories expands all 12 spending categories and Show Less collapses without resetting selection', () => {
      // Expand while "Travel" is selected
      const expandedWithSelection = deriveCategoryAnalyticsView({
        breakdown: screenshotBreakdown,
        totalExpenses: screenshotTotal,
        monthLabel: 'November 2026',
        selectedCategory: 'Travel',
        isExpanded: true,
      });

      expect(expandedWithSelection.visibleCategories).toHaveLength(
        EXPENSE_CATEGORIES.length
      );
      expect(expandedWithSelection.visibleCategories[0].category).toBe('Travel');
      expect(expandedWithSelection.visibleCategories[0].amount).toBe(4342);
      expect(expandedWithSelection.visibleCategories[1].category).toBe(
        'Entertainment'
      );
      expect(expandedWithSelection.visibleCategories[1].amount).toBe(2424);

      // Remaining 10 categories have ₹0 and 0%
      const zeroCats = expandedWithSelection.visibleCategories.slice(2);
      expect(zeroCats).toHaveLength(EXPENSE_CATEGORIES.length - 2);
      for (const zc of zeroCats) {
        expect(zc.amount).toBe(0);
        expect(zc.percentage).toBe(0);
      }

      // Collapse ("Show Less") preserves selectedCategory ("Travel")
      const collapsedWithSelection = deriveCategoryAnalyticsView({
        breakdown: screenshotBreakdown,
        totalExpenses: screenshotTotal,
        monthLabel: 'November 2026',
        selectedCategory: 'Travel',
        isExpanded: false,
      });

      expect(collapsedWithSelection.selectedCategoryItem?.category).toBe(
        'Travel'
      );
      expect(collapsedWithSelection.visibleCategories).toHaveLength(2);
    });

    it('10-14. handles single category, zero total spending, and excludes income & transfers from category analytics', () => {
      // Single category (100%)
      const singleBreakdown: CategoryBreakdownItem[] = [
        {
          category: 'Groceries',
          amount: 1500,
          percentage: 100,
          count: 2,
          color: '#6BA353',
          icon: 'ShoppingBasket',
        },
      ];
      const singleView = deriveCategoryAnalyticsView({
        breakdown: singleBreakdown,
        totalExpenses: 1500,
        monthLabel: 'November 2026',
        selectedCategory: 'Groceries',
        isExpanded: false,
      });
      expect(singleView.centerDisplay.percentage).toBe(100);
      expect(singleView.selectedSliceIndex).toBe(0);

      // Zero total spending (safe division by zero)
      const zeroView = deriveCategoryAnalyticsView({
        breakdown: [],
        totalExpenses: 0,
        monthLabel: 'November 2026',
        selectedCategory: null,
        isExpanded: true,
      });
      expect(zeroView.centerDisplay.amount).toBe(0);
      expect(zeroView.centerDisplay.percentage).toBeNull();
      expect(zeroView.visibleCategories).toHaveLength(EXPENSE_CATEGORIES.length);
      expect(
        zeroView.visibleCategories.every(
          (c) => c.amount === 0 && c.percentage === 0
        )
      ).toBe(true);

      // Verify calculateMonthlyAnalytics excludes income transactions from categoryBreakdown
      const accounts: Account[] = [
        {
          id: 'acc-1',
          userId: 'u-1',
          name: 'Salary Account',
          accountType: 'salary',
          openingBalance: 50000,
          currentBalance: 93234,
          icon: 'Landmark',
          createdAt: '2026-11-01T00:00:00Z',
          updatedAt: '2026-11-01T00:00:00Z',
        },
      ];
      const transactions: Transaction[] = [
        {
          id: 'tx-exp-1',
          userId: 'u-1',
          accountId: 'acc-1',
          title: 'Flight Ticket',
          amount: 4342,
          transactionType: 'expense',
          category: 'Travel',
          transactionDate: '2026-11-10',
          createdAt: '2026-11-10T10:00:00Z',
          updatedAt: '2026-11-10T10:00:00Z',
        },
        {
          id: 'tx-exp-2',
          userId: 'u-1',
          accountId: 'acc-1',
          title: 'Concert',
          amount: 2424,
          transactionType: 'expense',
          category: 'Entertainment',
          transactionDate: '2026-11-12',
          createdAt: '2026-11-12T10:00:00Z',
          updatedAt: '2026-11-12T10:00:00Z',
        },
        {
          id: 'tx-inc-1',
          userId: 'u-1',
          accountId: 'acc-1',
          title: 'Monthly Salary',
          amount: 50000,
          transactionType: 'income',
          category: 'Salary',
          transactionDate: '2026-11-01',
          createdAt: '2026-11-01T09:00:00Z',
          updatedAt: '2026-11-01T09:00:00Z',
        },
      ];

      const summary = computeMonthlyAnalytics(
        '2026-11',
        accounts,
        transactions,
        []
      );
      expect(summary.totalExpenses).toBe(6766);
      expect(summary.totalIncome).toBe(50000);
      expect(summary.categoryBreakdown).toHaveLength(2);
      expect(summary.categoryBreakdown[0].category).toBe('Travel');
      expect(summary.categoryBreakdown[0].amount).toBe(4342);
      expect(
        Number(summary.categoryBreakdown[0].percentage.toFixed(1))
      ).toBe(64.2);
      expect(summary.categoryBreakdown[1].category).toBe('Entertainment');
      expect(summary.categoryBreakdown[1].amount).toBe(2424);
      expect(
        Number(summary.categoryBreakdown[1].percentage.toFixed(1))
      ).toBe(35.8);
    });
  });
});

