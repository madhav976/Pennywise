'use client';

import React, { useState } from 'react';
import { ArrowLeftRight, ChevronRight, ReceiptText } from 'lucide-react';
import { usePennywise } from '@/context/pennywise-context';
import { PwIcon } from '@/components/ui/pw-icon';
import { getCategoryMeta } from '@/lib/categories';
import { formatCurrency } from '@/lib/money';
import type { ChronologicalHistoryItem } from '@/components/transactions/transactions-screen';
import type { AccountTransfer, Transaction } from '@/types/pennywise';

const dateFormat = new Intl.DateTimeFormat('en-GB', {day:'numeric',month:'short',year:'numeric'});
const pageSize = 25;

export function History({ items, onTransaction, onTransfer, recent = false }: {
  items: ChronologicalHistoryItem[];
  onTransaction: (transaction: Transaction) => void;
  onTransfer?: (transfer: AccountTransfer) => void;
  recent?: boolean;
}) {
  const { user, accounts } = usePennywise();
  const [index, setIndex] = useState(0);
  const count = Math.ceil(items.length / pageSize);
  const page = Math.min(index, Math.max(0, count - 1));
  const names = new Map(accounts.map(a => [a.id, a.name]));

  return <div className="desk-history" data-recent={recent}>
    <table aria-label={recent ? 'Recent transactions' : 'Transaction history'}>
      <thead><tr>
        <th>Description</th><th>Category</th><th>Account</th><th>Date</th>
        {!recent && <th>Type</th>}<th>Amount</th><th aria-label="Details"/>
      </tr></thead>
      <tbody>
        {items.slice(page * pageSize, (page + 1) * pageSize).map(item => {
          const tx = item.kind === 'transaction' ? item.transaction : null;
          const transfer = item.kind === 'transfer' ? item.transfer : null;
          const meta = tx && getCategoryMeta(tx.category);
          const title = item.kind === 'transfer' ? item.title : item.transaction.title;
          const account = transfer ? [names.get(transfer.sourceAccountId), names.get(transfer.destinationAccountId)].join(' → ') : names.get(tx?.accountId ?? '');
          const sign = item.kind === 'transfer' ? {internal:'',in:'+',out:'−'}[item.direction] : tx?.transactionType === 'income' ? '+' : '−';
          const amount = item.kind === 'transfer' ? item.transfer.amount : item.transaction.amount;
          return <tr key={item.kind + item.id}>
            <td><button onClick={() => item.kind === 'transfer' ? onTransfer?.(item.transfer) : onTransaction(item.transaction)}
              aria-label={'View details for ' + title} title={title}>
              <i style={meta ? {background:meta.bgSoft, color:meta.textColor} : undefined}>
                {meta ? <PwIcon name={meta.icon} className="w-4 h-4"/> : <ArrowLeftRight size={16}/>}
              </i>
              <span>{title}</span>{tx?.receiptId && <ReceiptText size={15} aria-label="Receipt attached"/>}
            </button></td>
            <td>{tx?.category || 'Transfer'}</td><td title={account}>{account || 'Account'}</td>
            <td><time dateTime={item.date}>{dateFormat.format(new Date(item.date + 'T12:00:00'))}</time></td>
            {!recent && <td><span data-type={tx?.transactionType}>{tx?.transactionType || 'Transfer'}</span></td>}
            <td data-credit={sign === '+'}>{sign}{formatCurrency(amount, user?.currency)}</td>
            <td><ChevronRight size={15} aria-hidden/></td>
          </tr>;
        })}
      </tbody>
    </table>
    {count > 1 && <div className="desk-paging">
      <button disabled={!page} onClick={() => setIndex(page - 1)}>Previous</button>
      <span aria-live="polite">Page {page + 1} of {count}</span>
      <button disabled={page + 1 === count} onClick={() => setIndex(page + 1)}>Next</button>
    </div>}
  </div>;
}
