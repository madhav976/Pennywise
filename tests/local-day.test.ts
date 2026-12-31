import { afterEach, describe, expect, it, vi } from 'vitest';
import { watchLocalDay } from '../src/lib/local-day';
import { getLocalTodayDateString } from '../src/lib/recurring-schedule';
import { parseRawReceiptText, SAMPLE_RECEIPT_TEXTS } from '../src/lib/receipt-intelligence';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function startClock() {
  vi.useFakeTimers();
  vi.stubGlobal('document', new EventTarget());
  vi.stubGlobal('window', new EventTarget());
  vi.setSystemTime(new Date(2026, 11, 31, 23, 59, 59, 900));
  const changes: string[] = [];
  const stop = watchLocalDay(day => changes.push(day));
  return { changes, stop };
}

describe('local transaction dates', () => {
  it('uses the device date for early and late entries at the year boundary', () => {
    expect(getLocalTodayDateString(new Date(2027, 0, 1, 0, 15))).toBe('2027-01-01');
    expect(getLocalTodayDateString(new Date(2026, 11, 31, 23, 59))).toBe('2026-12-31');
  });

  it('updates at local midnight and stops after unmount', () => {
    const { changes, stop } = startClock();
    vi.advanceTimersByTime(99);
    expect(changes).toEqual(['2026-12-31']);
    vi.advanceTimersByTime(1);
    expect(changes).toEqual(['2026-12-31', '2027-01-01']);
    stop();
    window.dispatchEvent(new Event('focus'));
    expect(vi.getTimerCount()).toBe(0);
    expect(changes).toHaveLength(2);
  });

  it('refreshes after a suspended app misses midnight', () => {
    const { changes, stop } = startClock();
    vi.setSystemTime(new Date(2027, 0, 2, 1, 30));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(changes.at(-1)).toBe('2027-01-02');
    expect(vi.getTimerCount()).toBe(1);
    stop();
  });

  it('preserves printed dates and leaves undated scans for the device to date', () => {
    const { stop } = startClock();
    vi.advanceTimersByTime(100);
    expect(SAMPLE_RECEIPT_TEXTS.dining.rawText).toContain('Date: 2027-01-01');
    const receipt = 'Example Store\nTotal 100.00';
    expect(parseRawReceiptText(receipt, 'sample', '').transactionDate).toBe('');
    expect(parseRawReceiptText(receipt, 'sample').transactionDate).toBe('2027-01-01');
    expect(parseRawReceiptText(receipt + '\nDate: 2026-12-28', 'sample', '').transactionDate)
      .toBe('2026-12-28');
    stop();
  });
});
