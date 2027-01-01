'use client';

import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ArrowRight, Landmark, Target, type LucideIcon } from 'lucide-react';
import { usePennywise } from '@/context/pennywise-context';
import type { Transaction } from '@/types/pennywise';
import { calculateGoalMetrics, formatCurrency } from '@/lib/money';
import { PwIcon } from '@/components/ui/pw-icon';
import { HomeRecurringWidget } from '@/components/home/home-recurring-widget';
import { TransactionDetailSheet } from '@/components/transactions/transaction-detail-sheet';
import { CategoryDonutChart, MonthlySpendingAreaChart, PreviousMonthComparisonChart } from '@/components/charts/pennywise-charts';
import { History } from './history';

export function Overview() {
  const {user, accounts, transactions, goals, monthlyAnalytics: stats, selectedMonth,
    setTransactionFilters, setActiveTab, openAddFlow, isDataLoading} = usePennywise();
  const [selected, select] = useState<Transaction | null>(null);
  const [compare, setCompare] = useState(false);
  const currency = user?.currency || 'INR';

  function viewTransactions(category = 'all') {
    setTransactionFilters({month: category === 'all' ? 'all' : selectedMonth, category, accountId:'all', search:''});
    setActiveTab('transactions');
  }
  const metrics: [string, number, LucideIcon, string][] = [
    ['Available balance', stats.totalAvailableBalance, Landmark, accounts.length === 1 ? '1 account' : accounts.length + ' accounts'],
    ['Income', stats.totalIncome, ArrowDownLeft, stats.monthLabel],
    ['Expenses', stats.totalExpenses, ArrowUpRight, stats.monthLabel],
    ['Saved in goals', stats.totalSavedInGoals, Target, goals.length === 1 ? '1 goal' : goals.length + ' goals'],
  ];

  if (isDataLoading) return <div className="desk-metrics" aria-busy="true" aria-label="Loading balances">
    {metrics.map(([label]) => <section className="animate-pwSkeleton" key={label}/>)}
  </div>;

  return <div className="desk-overview">
    <div className="desk-metrics">
      {metrics.map(([label,value,Icon,detail]) => <section key={label}>
        <h2><i><Icon size={18}/></i>{label}</h2>
        <strong data-long={formatCurrency(value,currency).length > 12}>{formatCurrency(value,currency)}</strong>
        <p>{detail}</p>
      </section>)}
    </div>
    <div className="desk-charts">
      <div className="desk-trend">
        {compare ? <PreviousMonthComparisonChart analytics={stats} currency={currency}/> :
          <MonthlySpendingAreaChart dailySeries={stats.dailySeries} totalExpenses={stats.totalExpenses} monthLabel={stats.monthLabel} currency={currency}/>}
        <button className="desk-compare" onClick={() => setCompare(!compare)}>
          {compare ? 'Back to spending trend' : 'Compare with ' + stats.previousMonthLabel}<ArrowRight size={15}/>
        </button>
      </div>
      <CategoryDonutChart breakdown={stats.categoryBreakdown} totalExpenses={stats.totalExpenses}
        monthLabel={stats.monthLabel} currency={currency} onSelectCategoryFilter={viewTransactions}/>
    </div>
    <div className="desk-bottom">
      <section className="desk-panel">
        <div className="desk-heading"><h2>Recent transactions</h2>
          <button onClick={() => viewTransactions()}>View all <ArrowRight size={15}/></button></div>
        {transactions.length ? <History recent onTransaction={select}
          items={transactions.slice(0,5).map(transaction => ({kind:'transaction', transaction, id:transaction.id,
            createdAt:transaction.createdAt, date:transaction.transactionDate}))}/> :
          <button className="desk-empty" onClick={() => openAddFlow('chooser')}>Record your first transaction <ArrowRight size={16}/></button>}
      </section>
      <div className="desk-plans">
        <section className="desk-panel">
          <div className="desk-heading"><h2>Savings goals</h2>
            <button onClick={() => setActiveTab('goals')}>Manage <ArrowRight size={15}/></button></div>
          {goals.length ? goals.slice(0,3).map(goal => {
            const metrics = calculateGoalMetrics(goal);
            return <button key={goal.id} className="desk-goal" onClick={() => setActiveTab('goals')}>
              <i><PwIcon name={goal.icon} className="w-5 h-5"/></i>
              <span>{goal.name}<small>{formatCurrency(metrics.savedAmount,currency)} of {formatCurrency(metrics.targetAmount,currency)}</small></span>
              <b>{metrics.percentage}%</b>
              <progress value={metrics.percentage} max={100} aria-label={goal.name}/>
            </button>;
          }) : <button className="desk-empty" onClick={() => setActiveTab('goals')}>Set your first goal <ArrowRight size={16}/></button>}
        </section>
        <HomeRecurringWidget/>
      </div>
    </div>
    <TransactionDetailSheet transaction={selected} onClose={() => select(null)}/>
  </div>;
}
