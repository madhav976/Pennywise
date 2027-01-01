import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { History } from '@/components/desktop/history';
import type { ChronologicalHistoryItem } from '@/components/transactions/transactions-screen';
import { formatCurrency } from '@/lib/money';

vi.mock('@/context/pennywise-context', () => ({
  usePennywise: () => ({
    user: { currency: 'INR' },
    accounts: [{ id: 'a', name: 'Wallet' }, { id: 'b', name: 'Bank' }],
  }),
}));

const date = '2027-01-01';
const common = { id: '1', userId: 'test', createdAt: date, updatedAt: date, amount: 250 };
function render(items: ChronologicalHistoryItem[], recent = false) {
  return renderToStaticMarkup(createElement(History, {
    items, recent, onTransaction: vi.fn(), onTransfer: vi.fn(),
  }));
}

const transaction: ChronologicalHistoryItem = {
  kind: 'transaction', id: common.id, createdAt: date, date,
  transaction: {
    ...common, title: 'Lunch & coffee', accountId: 'a', transactionDate: date,
    transactionType: 'expense', category: 'Food & Dining',
  },
};

describe('Desktop transaction history', () => {
  it('preserves the local date, escapes titles and formats account activity', () => {
    const output = render([transaction], true);
    expect(output).toContain('Lunch &amp; coffee');
    expect(output).toContain('Wallet');
    expect(output).toContain('1 Jan 2027');
    expect(output).toContain('\u2212' + formatCurrency(250));
    expect(output).not.toContain('Previous');
  });

  it.each([['in', '+'], ['out', '\u2212'], ['internal', '']] as const)(
    'shows the correct sign for %s transfers', (direction, sign) => {
      const output = render([{
        kind: 'transfer', direction, id: common.id, date, createdAt: date,
        title: 'Transfer', subtitle: 'Wallet to bank', signedAmount: 250,
        transfer: { ...common, currency: 'INR', sourceAccountId: 'a', destinationAccountId: 'b',
          transferDate: date, status: 'completed' },
      }]);
      expect(output).toContain('Wallet → Bank');
      expect(output).toContain('>' + sign + formatCurrency(250) + '</td>');
    });

  it('limits long histories to one page of rows, retaining the supplied sort order', () => {
    const output = render(Array.from({ length: 26 }, (_, i) => ({
      ...transaction, id: String(i), transaction: { ...transaction.transaction, title: 'Order ' + i },
    })));
    expect(output).toContain('Order 24');
    expect(output).not.toContain('Order 25');
    expect(output).toContain('Page 1 of 2');
  });
});
