import { describe, expect, it, vi, beforeEach } from 'vitest';
import {
  BOTTOM_NAV_SLOTS,
  MORE_MENU_OPTIONS,
} from '@/components/layout/bottom-navigation';
import {
  isMoreNavTab,
  MORE_NAV_TABS,
  VALID_NAV_TABS,
  type NavTab,
} from '@/context/pennywise-context';
import {
  clearModalStackForTests,
  handleAndroidBackPress,
  registerModalCloseHandler,
} from '@/lib/capacitor-runtime';

describe('Pennywise Bottom Navigation & More Menu', () => {
  beforeEach(() => {
    clearModalStackForTests();
  });

  it('enforces the exact 5-position bottom navigation order with + centered at index 2', () => {
    expect(BOTTOM_NAV_SLOTS.map((slot) => slot.id)).toEqual([
      'home',
      'transactions',
      'add',
      'accounts',
      'more',
    ]);
    expect(BOTTOM_NAV_SLOTS).toHaveLength(5);
    expect(BOTTOM_NAV_SLOTS[2].id).toBe('add');
  });

  it('exposes the exact 3 destinations in the expandable More menu', () => {
    expect(MORE_MENU_OPTIONS.map((opt) => opt.id)).toEqual([
      'goals',
      'recurring',
      'calendar',
    ]);
    expect(MORE_MENU_OPTIONS.map((opt) => opt.label)).toEqual([
      'Goals',
      'Recurring & Subscriptions',
      'Financial Calendar',
    ]);
  });

  it('marks More active only for Goals, Recurring & Subscriptions, and Financial Calendar', () => {
    expect(MORE_NAV_TABS).toEqual(['goals', 'recurring', 'calendar']);
    expect(VALID_NAV_TABS).toEqual([
      'home',
      'transactions',
      'accounts',
      'goals',
      'recurring',
      'calendar',
    ]);

    expect(isMoreNavTab('home')).toBe(false);
    expect(isMoreNavTab('transactions')).toBe(false);
    expect(isMoreNavTab('accounts')).toBe(false);
    expect(isMoreNavTab('goals')).toBe(true);
    expect(isMoreNavTab('recurring')).toBe(true);
    expect(isMoreNavTab('calendar')).toBe(true);
  });

  it('closes an open More menu first on Android back press before returning to Home', () => {
    const closeMoreMenu = vi.fn();
    const setActiveTab = vi.fn();
    const closeAddFlow = vi.fn();
    const minimizeApp = vi.fn();

    const unregister = registerModalCloseHandler('more-nav-menu-test', closeMoreMenu);

    const firstResult = handleAndroidBackPress(
      { isAddExpenseSheetOpen: false, activeTab: 'recurring' },
      { closeAddFlow, setActiveTab, minimizeApp }
    );

    expect(firstResult).toBe('closed_modal');
    expect(closeMoreMenu).toHaveBeenCalledTimes(1);
    expect(setActiveTab).not.toHaveBeenCalled();

    unregister();

    // Next back press on a More destination returns to Home
    for (const tab of ['goals', 'recurring', 'calendar'] as NavTab[]) {
      setActiveTab.mockClear();
      const result = handleAndroidBackPress(
        { isAddExpenseSheetOpen: false, activeTab: tab },
        { closeAddFlow, setActiveTab, minimizeApp }
      );
      expect(result).toBe('returned_home');
      expect(setActiveTab).toHaveBeenCalledWith('home');
    }
  });
});
