'use client';

import dynamic from 'next/dynamic';
import { useDesktop } from '@/components/desktop/viewport';
import React, { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { usePennywise } from '@/context/pennywise-context';
import { LoginForm } from '@/components/auth/login-form';
import { HomeScreen } from '@/components/home/home-screen';
import { TransactionsScreen } from '@/components/transactions/transactions-screen';
import { GoalsScreen } from '@/components/goals/goals-screen';
import { AccountsScreen } from '@/components/accounts/accounts-screen';
import {
  FinancialCalendarScreen,
  RecurringSubscriptionsScreen,
} from '@/components/more/upcoming-feature-screens';
import { AiChatScreen } from '@/components/ai/ai-chat-screen';
import { AddExpenseSheet } from '@/components/expenses/add-expense-sheet';
import { ProfileSettingsSheet } from '@/components/settings/profile-settings-sheet';
import { BottomNavigation } from '@/components/layout/bottom-navigation';
import {
  CheckCircle2,
  AlertCircle,
  Info,
  X,
  Sparkles,
} from 'lucide-react';

const Sidebar = dynamic(() => import('@/components/desktop/navigation').then(m => m.Sidebar));
const Toolbar = dynamic(() => import('@/components/desktop/navigation').then(m => m.Toolbar));
const Overview = dynamic(() => import('@/components/desktop/overview').then(m => m.Overview));

export function MobileAppShell() {
  const desktop = useDesktop();
  const router = useRouter();
  const {
    user,
    isAuthLoading,
    accounts,
    activeTab,
    setActiveTab,
    isAddExpenseSheetOpen,
    openAddFlow,
    toasts,
    dismissToast,
  } = usePennywise();

  useEffect(() => {
    if (!isAuthLoading && !user) {
      router.replace('/login');
    }
  }, [isAuthLoading, user, router]);

  if (isAuthLoading) {
    return (
      <div className="pw-opening min-h-dvh w-full bg-[#E4EAE0] flex justify-center items-center">
        <div className="w-full max-w-[430px] min-h-dvh bg-[#F5F7F3] flex flex-col items-center justify-center p-6 shadow-pw-elevated animate-fadeIn">
          <div className="w-12 h-12 rounded-2xl bg-[#191B19] flex items-center justify-center text-[#DFFF52] shadow-xs mb-4 animate-pulse">
            <Sparkles className="w-6 h-6" />
          </div>
          <p className="text-sm font-semibold text-[#191B19]">Pennywise</p>
          <p className="text-xs text-[#777F77] mt-1">Opening your workspace...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginForm />;
  }

  return (
    <div className={desktop ? 'desk' : 'min-h-dvh w-full bg-[#F5F7F3] min-[431px]:bg-[#E4EAE0] flex justify-center overflow-x-hidden'}>
      {desktop && <Sidebar />}
      <div className={desktop ? 'desk-work' : 'w-full max-w-[430px] min-h-dvh bg-[#F5F7F3] relative flex flex-col shadow-pw-elevated overflow-x-hidden'}>
        {desktop && <Toolbar />}
        {/* Toast Notification Stack */}
        {toasts.length > 0 && (
          <div className="fixed top-[calc(0.75rem+env(safe-area-inset-top,0px))] left-1/2 -translate-x-1/2 z-50 w-full max-w-[400px] px-4 space-y-2 pointer-events-none">
            {toasts.map((toast) => (
              <div
                key={toast.id}
                className="pointer-events-auto p-3 rounded-2xl bg-[#191B19] text-white shadow-pw-elevated flex items-center justify-between gap-2.5 animate-slideUp"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {toast.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-[#DFFF52] shrink-0" />
                  ) : toast.type === 'error' ? (
                    <AlertCircle className="w-4 h-4 text-[#F17D8B] shrink-0" />
                  ) : (
                    <Info className="w-4 h-4 text-[#B9D99B] shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold truncate">{toast.title}</p>
                    {toast.description && (
                      <p className="text-[10px] text-white/75 truncate">
                        {toast.description}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(toast.id)}
                  className="text-white/60 hover:text-white p-1"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Main Scrollable Screen Content with Page-to-Page Transition */}
        <main className={desktop ? 'desk-page' : 'flex-1 px-4 pt-[calc(1rem+env(safe-area-inset-top,0px))] pb-[calc(7.5rem+env(safe-area-inset-bottom,0px))] overflow-x-hidden'}>
          <div key={activeTab} data-page={activeTab} className="animate-pageEnter">
            {activeTab === 'home' && (desktop && accounts.length > 0 ? <Overview /> : <HomeScreen />)}
            {activeTab === 'transactions' && <TransactionsScreen />}
            {activeTab === 'ai-chat' && <AiChatScreen />}
            {activeTab === 'accounts' && <AccountsScreen />}
            {activeTab === 'goals' && <GoalsScreen />}
            {activeTab === 'recurring' && <RecurringSubscriptionsScreen />}
            {activeTab === 'calendar' && <FinancialCalendarScreen />}
          </div>
        </main>

        {/* Fixed Bottom Navigation Bar with Expandable More Menu */}
        {!desktop && <BottomNavigation
          activeTab={activeTab}
          isAddSheetOpen={isAddExpenseSheetOpen}
          onSelectTab={setActiveTab}
          onOpenAdd={() => openAddFlow('chooser')}
        />}

        {/* Central Add Expense / Scan Receipt Action Sheet */}
        <AddExpenseSheet />

        {/* Shared Profile, Preferences & AI Integrations Settings Sheet */}
        <ProfileSettingsSheet key={user.id} />
      </div>
    </div>
  );
}
