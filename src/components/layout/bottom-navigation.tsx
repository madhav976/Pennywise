'use client';

import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  AnimatePresence,
  LazyMotion,
  domAnimation,
  m,
  useReducedMotion,
} from 'motion/react';
import {
  Calendar,
  Home,
  Landmark,
  MoreHorizontal,
  Plus,
  Receipt,
  Repeat,
  Sparkles,
  Target,
} from 'lucide-react';
import { isMoreNavTab, NavTab } from '@/context/pennywise-context';
import {
  isTopModal,
  registerModalCloseHandler,
} from '@/lib/capacitor-runtime';
import { useMobileKeyboardViewport } from '@/lib/mobile-keyboard';

export type BottomNavSlotId = 'home' | 'transactions' | 'add' | 'ai-chat' | 'more';

export interface BottomNavSlot {
  id: BottomNavSlotId;
  label: string;
}

export interface MoreMenuOption {
  id: Extract<NavTab, 'accounts' | 'goals' | 'recurring' | 'calendar'>;
  label: string;
}

/**
 * Exact 5-position bottom navigation order:
 * Home -> Transactions -> + -> AI Chat -> More
 * The central + action is strictly at index 2 (3rd position).
 */
export const BOTTOM_NAV_SLOTS: readonly BottomNavSlot[] = [
  { id: 'home', label: 'Home' },
  { id: 'transactions', label: 'Transactions' },
  { id: 'add', label: 'Add' },
  { id: 'ai-chat', label: 'AI Chat' },
  { id: 'more', label: 'More' },
] as const;

export const MORE_MENU_OPTIONS: readonly MoreMenuOption[] = [
  { id: 'accounts', label: 'Accounts' },
  { id: 'goals', label: 'Goals' },
  { id: 'recurring', label: 'Recurring & Subscriptions' },
  { id: 'calendar', label: 'Financial Calendar' },
] as const;

const SLOT_ICONS: Record<
  BottomNavSlotId,
  React.ComponentType<{ className?: string }>
> = {
  home: Home,
  transactions: Receipt,
  add: Plus,
  'ai-chat': Sparkles,
  more: MoreHorizontal,
};

const MORE_OPTION_ICONS: Record<
  MoreMenuOption['id'],
  React.ComponentType<{ className?: string }>
> = {
  accounts: Landmark,
  goals: Target,
  recurring: Repeat,
  calendar: Calendar,
};

export interface BottomNavigationProps {
  activeTab: NavTab;
  isAddSheetOpen: boolean;
  onSelectTab: (tab: NavTab) => void;
  onOpenAdd: () => void;
}

export function BottomNavigation({
  activeTab,
  isAddSheetOpen,
  onSelectTab,
  onOpenAdd,
}: BottomNavigationProps) {
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const { isKeyboardOpen } = useMobileKeyboardViewport();
  const navContainerRef = useRef<HTMLDivElement>(null);
  const menuId = useId();
  const modalStackId = `more-nav-menu-${menuId}`;

  const closeMoreMenu = useCallback(() => {
    setIsMoreOpen(false);
  }, []);

  // Automatically close the More menu if navigation changes externally, Add sheet opens, or mobile keyboard opens
  useEffect(() => {
    setIsMoreOpen(false);
  }, [activeTab, isAddSheetOpen, isKeyboardOpen]);

  // Register open More menu in the Capacitor Android hardware back-button LIFO stack & Escape handler
  useEffect(() => {
    if (!isMoreOpen) return;

    const unregister = registerModalCloseHandler(modalStackId, () => {
      setIsMoreOpen(false);
    });

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && isTopModal(modalStackId)) {
        e.stopPropagation();
        setIsMoreOpen(false);
      }
    }

    function handlePointerDownOutside(e: PointerEvent) {
      const target = e.target as Node | null;
      if (
        navContainerRef.current &&
        target &&
        !navContainerRef.current.contains(target)
      ) {
        setIsMoreOpen(false);
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('pointerdown', handlePointerDownOutside, true);

    return () => {
      unregister();
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('pointerdown', handlePointerDownOutside, true);
    };
  }, [isMoreOpen, modalStackId]);

  const isMoreDestinationActive = isMoreNavTab(activeTab);

  const handlePrimarySlotClick = (slotId: BottomNavSlotId) => {
    if (slotId === 'add') {
      closeMoreMenu();
      onOpenAdd();
      return;
    }

    if (slotId === 'more') {
      setIsMoreOpen((prev) => !prev);
      return;
    }

    closeMoreMenu();
    onSelectTab(slotId);
  };

  const handleMoreOptionClick = (tab: MoreMenuOption['id']) => {
    closeMoreMenu();
    onSelectTab(tab);
  };

  return (
    <LazyMotion features={domAnimation}>
      {/* Subtle click-away backdrop when More menu is open */}
      <AnimatePresence>
        {isMoreOpen && (
          <m.div
            key="more-menu-backdrop"
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: prefersReducedMotion ? 0.01 : 0.16 }}
            onClick={closeMoreMenu}
            className="fixed inset-0 z-30 bg-[#191B19]/15"
          />
        )}
      </AnimatePresence>

      {/* Fixed Bottom Navigation Bar (hides cleanly when mobile virtual keyboard opens) */}
      <nav
        aria-label="Primary Bottom Navigation"
        aria-hidden={isKeyboardOpen || undefined}
        className={`fixed bottom-0 left-1/2 -translate-x-1/2 w-full max-w-[430px] z-40 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] pt-2 bg-gradient-to-t from-[#F5F7F3] via-[#F5F7F3]/95 to-transparent pointer-events-none transition-all duration-150 ease-out ${
          isKeyboardOpen ? 'translate-y-[120%] opacity-0' : 'translate-y-0 opacity-100'
        }`}
      >
        <div
          ref={navContainerRef}
          className={`relative ${
            isKeyboardOpen ? 'pointer-events-none' : 'pointer-events-auto'
          }`}
        >
          {/* Expandable Floating More Menu anchored above the right-most More button */}
          <AnimatePresence>
            {isMoreOpen && (
              <m.div
                key="more-floating-menu"
                id={menuId}
                role="menu"
                aria-label="More navigation destinations"
                initial={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: 10, scale: 0.94 }
                }
                animate={
                  prefersReducedMotion
                    ? { opacity: 1 }
                    : { opacity: 1, y: 0, scale: 1 }
                }
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, y: 8, scale: 0.96 }
                }
                transition={{
                  duration: prefersReducedMotion ? 0.01 : 0.2,
                  ease: [0.22, 1, 0.36, 1],
                }}
                style={{ transformOrigin: 'bottom right' }}
                className="absolute right-0 bottom-[calc(100%+0.75rem)] w-[236px] max-w-[calc(100%-0.5rem)] rounded-[24px] bg-white/95 backdrop-blur-md border border-[#E7EBE5] p-1.5 shadow-[0_14px_34px_-10px_rgba(25,27,25,0.22),0_2px_8px_-2px_rgba(25,27,25,0.06)]"
              >
                <div className="space-y-1">
                  {MORE_MENU_OPTIONS.map((option, index) => {
                    const OptionIcon = MORE_OPTION_ICONS[option.id];
                    const isSelected = activeTab === option.id;

                    return (
                      <m.button
                        key={option.id}
                        type="button"
                        role="menuitem"
                        aria-current={isSelected ? 'page' : undefined}
                        onClick={() => handleMoreOptionClick(option.id)}
                        initial={
                          prefersReducedMotion
                            ? { opacity: 1 }
                            : { opacity: 0, y: 6 }
                        }
                        animate={{ opacity: 1, y: 0 }}
                        exit={
                          prefersReducedMotion
                            ? { opacity: 0 }
                            : { opacity: 0, y: 3 }
                        }
                        transition={{
                          duration: prefersReducedMotion ? 0.01 : 0.17,
                          delay: prefersReducedMotion ? 0 : 0.03 + index * 0.035,
                          ease: [0.22, 1, 0.36, 1],
                        }}
                        className={`w-full min-h-[46px] px-2.5 py-2 rounded-[18px] flex items-center justify-between gap-2.5 text-left transition-colors active:scale-[0.98] ${
                          isSelected
                            ? 'bg-[#191B19] text-white'
                            : 'text-[#191B19] hover:bg-[#F5F7F3] active:bg-[#EBF0E9]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                              isSelected
                                ? 'bg-[#2B2F2B] text-[#DFFF52]'
                                : 'bg-[#EBF0E9] text-[#191B19]'
                            }`}
                          >
                            <OptionIcon className="w-4 h-4" />
                          </span>
                          <span
                            className={`text-[13px] leading-tight truncate ${
                              isSelected
                                ? 'font-semibold text-white'
                                : 'font-medium text-[#191B19]'
                            }`}
                          >
                            {option.label}
                          </span>
                        </div>
                        {isSelected && (
                          <span
                            aria-hidden="true"
                            className="w-1.5 h-1.5 rounded-full bg-[#DFFF52] shrink-0 mr-1"
                          />
                        )}
                      </m.button>
                    );
                  })}
                </div>
              </m.div>
            )}
          </AnimatePresence>

          {/* 5-Position Pill Navigation Bar */}
          <div className="bg-[#202320] text-white rounded-[28px] px-1.5 py-2 shadow-pw-nav grid grid-cols-5 items-center border border-[#191B19]">
            {BOTTOM_NAV_SLOTS.map((item) => {
              const Icon = SLOT_ICONS[item.id];

              if (item.id === 'add') {
                return (
                  <div key="add" className="flex items-center justify-center min-w-0">
                    <button
                      type="button"
                      onClick={() => handlePrimarySlotClick('add')}
                      aria-label="Add Expense"
                      className="w-12 h-12 rounded-full bg-[#DFFF52] text-[#191B19] shadow-pw-lime border-2 border-[#202320] flex items-center justify-center -translate-y-2 active:scale-95 transition-transform"
                    >
                      <Plus className="w-6 h-6 stroke-[2.5] block m-auto" />
                    </button>
                  </div>
                );
              }

              const isMoreButton = item.id === 'more';
              const isActive = isMoreButton
                ? isMoreOpen || isMoreDestinationActive
                : activeTab === item.id;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handlePrimarySlotClick(item.id)}
                  aria-expanded={isMoreButton ? isMoreOpen : undefined}
                  aria-haspopup={isMoreButton ? 'menu' : undefined}
                  aria-controls={isMoreButton && isMoreOpen ? menuId : undefined}
                  aria-current={!isMoreButton && isActive ? 'page' : undefined}
                  className={`flex flex-col items-center justify-center py-1 px-0.5 rounded-2xl min-w-0 transition-all active:scale-95 ${
                    isActive
                      ? 'text-[#DFFF52]'
                      : 'text-white/60 hover:text-white/90'
                  }`}
                >
                  <span className="relative flex items-center justify-center">
                    <Icon
                      className={`w-5 h-5 transition-transform duration-200 ${
                        isMoreButton && isMoreOpen ? 'scale-110' : ''
                      }`}
                    />
                    {isMoreButton && isMoreDestinationActive && !isMoreOpen && (
                      <span
                        aria-hidden="true"
                        className="absolute -top-0.5 -right-1.5 w-1.5 h-1.5 rounded-full bg-[#DFFF52]"
                      />
                    )}
                  </span>
                  <span className="text-[10px] font-medium mt-1 tracking-tight truncate max-w-full">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </nav>
    </LazyMotion>
  );
}
