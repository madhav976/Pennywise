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

  it('enforces the exact 5-position bottom navigation order with + centered at index 2 and AI Chat at index 3', () => {
    expect(BOTTOM_NAV_SLOTS.map((slot) => slot.id)).toEqual([
      'home',
      'transactions',
      'add',
      'ai-chat',
      'more',
    ]);
    expect(BOTTOM_NAV_SLOTS).toHaveLength(5);
    expect(BOTTOM_NAV_SLOTS[2].id).toBe('add');
    expect(BOTTOM_NAV_SLOTS[3].id).toBe('ai-chat');
  });

  it('exposes the exact 4 destinations in the expandable More menu', () => {
    expect(MORE_MENU_OPTIONS.map((opt) => opt.id)).toEqual([
      'accounts',
      'goals',
      'recurring',
      'calendar',
    ]);
    expect(MORE_MENU_OPTIONS.map((opt) => opt.label)).toEqual([
      'Accounts',
      'Goals',
      'Recurring & Subscriptions',
      'Financial Calendar',
    ]);
  });

  it('marks More active only for Accounts, Goals, Recurring & Subscriptions, and Financial Calendar', () => {
    expect(MORE_NAV_TABS).toEqual([
      'accounts',
      'goals',
      'recurring',
      'calendar',
    ]);
    expect(VALID_NAV_TABS).toEqual([
      'home',
      'transactions',
      'ai-chat',
      'accounts',
      'goals',
      'recurring',
      'calendar',
    ]);

    expect(isMoreNavTab('home')).toBe(false);
    expect(isMoreNavTab('transactions')).toBe(false);
    expect(isMoreNavTab('ai-chat')).toBe(false);
    expect(isMoreNavTab('accounts')).toBe(true);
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
      { isAddExpenseSheetOpen: false, activeTab: 'accounts' },
      { closeAddFlow, setActiveTab, minimizeApp }
    );

    expect(firstResult).toBe('closed_modal');
    expect(closeMoreMenu).toHaveBeenCalledTimes(1);
    expect(setActiveTab).not.toHaveBeenCalled();

    unregister();

    // Next back press on AI Chat or any More destination returns to Home
    for (const tab of [
      'ai-chat',
      'accounts',
      'goals',
      'recurring',
      'calendar',
    ] as NavTab[]) {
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
