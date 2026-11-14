'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { usePennywise } from '@/context/pennywise-context';
import { ACCOUNT_TYPE_METADATA } from '@/lib/categories';
import { formatCurrency, roundMoney } from '@/lib/money';
import { Account, AccountTransfer } from '@/types/pennywise';
import { MobileBottomSheet, PwIcon, PwSpinner } from '@/components/ui/pw-icon';
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowRight,
  ArrowUpRight,
  Calendar,
  Check,
  FileText,
  Plus,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';

export interface TransferMoneySheetProps {
  isOpen: boolean;
  sourceAccount: Account | null;
  onClose: () => void;
  onCreateSecondAccount?: () => void;
}

export function TransferMoneySheet({
  isOpen,
  sourceAccount,
  onClose,
  onCreateSecondAccount,
}: TransferMoneySheetProps) {
  const { user, accounts, transferBetweenAccounts } = usePennywise();
  const currency = user?.currency || 'INR';

  // Live source account reference from ledger state
  const liveSourceAccount = useMemo(() => {
    if (!sourceAccount) return null;
    return accounts.find((a) => a.id === sourceAccount.id) || sourceAccount;
  }, [accounts, sourceAccount]);

  // Other accounts owned by the user (strictly excluding sourceAccount)
  const destinationOptions = useMemo(() => {
    if (!liveSourceAccount) return [];
    return accounts.filter((a) => a.id !== liveSourceAccount.id);
  }, [accounts, liveSourceAccount]);

  const [toAccountId, setToAccountId] = useState<string>('');
  const [amountInput, setAmountInput] = useState<string>('');
  const [transferDate, setTransferDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [note, setNote] = useState<string>('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');

  // Reset form state cleanly whenever modal opens or source account changes
  useEffect(() => {
    if (!isOpen || !liveSourceAccount) return;
    const others = accounts.filter((a) => a.id !== liveSourceAccount.id);
    setToAccountId(others[0]?.id || '');
    setAmountInput('');
    setTransferDate(new Date().toISOString().slice(0, 10));
    setNote('');
    setErrorMessage(null);
    setIsSubmitting(false);
    setIdempotencyKey(
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? `trf-${crypto.randomUUID()}`
        : `trf-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
    );
  }, [isOpen, liveSourceAccount?.id, accounts.length]);

  const destinationAccount = useMemo(
    () => destinationOptions.find((a) => a.id === toAccountId) || null,
    [destinationOptions, toAccountId]
  );

  const parsedAmount = useMemo(() => {
    const val = parseFloat(amountInput);
    if (!Number.isFinite(val) || val <= 0) return 0;
    return roundMoney(val);
  }, [amountInput]);

  const availableSourceBalance = liveSourceAccount
    ? roundMoney(liveSourceAccount.currentBalance)
    : 0;

  const isInsufficientBalance =
    parsedAmount > 0 && parsedAmount > availableSourceBalance;

  const sourceBalanceAfter = liveSourceAccount
    ? roundMoney(availableSourceBalance - parsedAmount)
    : 0;

  const destinationBalanceAfter = destinationAccount
    ? roundMoney(destinationAccount.currentBalance + parsedAmount)
    : 0;

  const canConfirm =
    Boolean(liveSourceAccount) &&
    Boolean(destinationAccount) &&
    liveSourceAccount?.id !== destinationAccount?.id &&
    parsedAmount > 0 &&
    !isInsufficientBalance &&
    /^\d{4}-\d{2}-\d{2}$/.test(transferDate) &&
    !isSubmitting;

  function applyQuickPercentage(pct: number) {
    if (!liveSourceAccount || availableSourceBalance <= 0) return;
    const computed = roundMoney((availableSourceBalance * pct) / 100);
    setAmountInput(computed > 0 ? String(computed) : '');
    setErrorMessage(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (isSubmitting || !liveSourceAccount) return;
    setErrorMessage(null);

    if (!destinationAccount) {
      setErrorMessage('Please select a destination account.');
      return;
    }

    if (liveSourceAccount.id === destinationAccount.id) {
      setErrorMessage('Source and destination accounts must be different.');
      return;
    }

    if (parsedAmount <= 0) {
      setErrorMessage('Please enter a transfer amount greater than zero.');
      return;
    }

    if (parsedAmount > availableSourceBalance) {
      setErrorMessage(
        `Insufficient balance in ${liveSourceAccount.name}. Available balance is ${formatCurrency(
          availableSourceBalance,
          currency
        )}.`
      );
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await transferBetweenAccounts({
        sourceAccountId: liveSourceAccount.id,
        destinationAccountId: destinationAccount.id,
        amount: parsedAmount,
        transferDate,
        description: note.trim() || undefined,
        idempotencyKey,
      });

      if (!res.ok) {
        setErrorMessage(res.error || 'Could not complete money transfer.');
        return;
      }

      onClose();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <MobileBottomSheet
      isOpen={isOpen && Boolean(liveSourceAccount)}
      onClose={onClose}
      title="Transfer Money"
      subtitle="Move funds instantly between your own financial accounts"
      footer={
        destinationOptions.length > 0 ? (
          <button
            type="submit"
            form="transfer-money-form"
            disabled={!canConfirm}
            className="w-full h-[52px] rounded-full bg-[#191B19] hover:bg-[#252825] text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-xs active:scale-[0.98] transition-all disabled:opacity-45"
          >
            {isSubmitting ? (
              <PwSpinner className="w-4 h-4 text-[#DFFF52]" />
            ) : (
              <Check className="w-4 h-4 text-[#DFFF52]" />
            )}
            <span>
              {isSubmitting
                ? 'Executing Transfer...'
                : parsedAmount > 0 && !isInsufficientBalance
                ? `Confirm Transfer · ${formatCurrency(parsedAmount, currency)}`
                : 'Confirm Transfer'}
            </span>
          </button>
        ) : undefined
      }
    >
      {liveSourceAccount && (
        <form id="transfer-money-form" onSubmit={handleSubmit} className="space-y-4">
          {errorMessage && (
            <div className="p-3.5 rounded-2xl bg-[#FFEFEF] border border-[#F5C2C7] text-xs text-[#B42318] flex items-start gap-2 animate-fadeIn">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          {/* 1. SOURCE ACCOUNT (Preselected) */}
          <div className="bg-white rounded-[24px] p-4 border border-[#E7EBE5] shadow-pw-card space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#777F77]">
                From Source Account
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#EBF0E9] text-[#191B19] text-[10px] font-semibold">
                Preselected
              </span>
            </div>

            <div className="p-3.5 rounded-2xl bg-[#202320] text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-[#DFFF52] text-[#191B19] flex items-center justify-center shrink-0">
                  <PwIcon name={liveSourceAccount.icon || 'Landmark'} className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">
                    {liveSourceAccount.name}
                  </p>
                  <p className="text-[11px] text-white/65 truncate">
                    {ACCOUNT_TYPE_METADATA[liveSourceAccount.accountType]?.label ||
                      'Account'}
                  </p>
                </div>
              </div>

              <div className="text-right shrink-0">
                <span className="text-[10px] text-white/65 block">Available</span>
                <span className="text-sm font-bold text-[#DFFF52]">
                  {formatCurrency(availableSourceBalance, currency)}
                </span>
              </div>
            </div>
          </div>

          {/* 2. DESTINATION ACCOUNT SELECTOR */}
          {destinationOptions.length === 0 ? (
            <div className="bg-white rounded-[24px] p-5 border border-[#E7EBE5] shadow-pw-card text-center space-y-3">
              <div className="w-11 h-11 rounded-2xl bg-[#EBF0E9] text-[#191B19] mx-auto flex items-center justify-center">
                <ArrowLeftRight className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-semibold text-[#191B19]">
                  Add a second account to transfer money
                </h4>
                <p className="text-xs text-[#777F77] max-w-[260px] mx-auto">
                  Account-to-account transfers require at least two accounts (for example, Salary Account and Savings Account or Cash Wallet).
                </p>
              </div>
              {onCreateSecondAccount && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onCreateSecondAccount();
                  }}
                  className="px-4 py-2.5 rounded-full bg-[#191B19] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5 text-[#DFFF52]" />
                  <span>Create Another Account</span>
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="bg-white rounded-[24px] p-4 border border-[#E7EBE5] shadow-pw-card space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-semibold uppercase tracking-wider text-[#777F77]">
                    To Destination Account *
                  </label>
                  <span className="text-[11px] text-[#777F77]">
                    {destinationOptions.length}{' '}
                    {destinationOptions.length === 1 ? 'option' : 'options'}
                  </span>
                </div>

                <div className="space-y-2">
                  {destinationOptions.map((dest) => {
                    const isSelected = dest.id === toAccountId;
                    return (
                      <button
                        key={dest.id}
                        type="button"
                        onClick={() => {
                          setToAccountId(dest.id);
                          setErrorMessage(null);
                        }}
                        className={`w-full p-3.5 rounded-2xl border text-left flex items-center justify-between gap-3 transition-all active:scale-[0.99] ${
                          isSelected
                            ? 'bg-[#191B19] border-[#191B19] text-white shadow-xs'
                            : 'bg-[#F5F7F3] border-[#E7EBE5] text-[#191B19] hover:bg-white hover:border-[#191B19]'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                              isSelected
                                ? 'bg-[#DFFF52] text-[#191B19]'
                                : 'bg-white border border-[#E7EBE5] text-[#191B19]'
                            }`}
                          >
                            <PwIcon name={dest.icon || 'Landmark'} className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p
                              className={`text-xs font-semibold truncate ${
                                isSelected ? 'text-white' : 'text-[#191B19]'
                              }`}
                            >
                              {dest.name}
                            </p>
                            <p
                              className={`text-[10px] truncate ${
                                isSelected ? 'text-white/70' : 'text-[#777F77]'
                              }`}
                            >
                              Available: {formatCurrency(dest.currentBalance, currency)}
                            </p>
                          </div>
                        </div>

                        <div
                          className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                            isSelected
                              ? 'bg-[#DFFF52] text-[#191B19]'
                              : 'border border-[#C6CFC2] bg-white'
                          }`}
                        >
                          {isSelected && <Check className="w-3 h-3 stroke-[2.5]" />}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 3. TRANSFER AMOUNT, DATE & NOTE */}
              <div className="bg-white rounded-[24px] p-4 border border-[#E7EBE5] shadow-pw-card space-y-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="transfer-amount-input"
                      className="text-xs font-semibold text-[#191B19]"
                    >
                      Transfer Amount ({currency}) *
                    </label>
                    {availableSourceBalance > 0 && (
                      <div className="inline-flex items-center gap-1">
                        {[25, 50, 100].map((pct) => (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => applyQuickPercentage(pct)}
                            className="px-2 py-0.5 rounded-full bg-[#EBF0E9] hover:bg-[#DFFF52] text-[10px] font-semibold text-[#191B19] transition-colors"
                          >
                            {pct === 100 ? 'Max' : `${pct}%`}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-[#777F77]">
                      {currency === 'INR' ? '₹' : currency}
                    </span>
                    <input
                      id="transfer-amount-input"
                      type="number"
                      required
                      min="0.01"
                      step="0.01"
                      value={amountInput}
                      onChange={(e) => {
                        setAmountInput(e.target.value);
                        setErrorMessage(null);
                      }}
                      placeholder="0.00"
                      className={`w-full h-12 pl-8 pr-4 rounded-2xl bg-[#F5F7F3] border text-sm font-semibold text-[#191B19] placeholder:text-[#9BA39B] focus:outline-none transition-all ${
                        isInsufficientBalance
                          ? 'border-[#E5484D] focus:border-[#E5484D] focus:ring-1 focus:ring-[#E5484D]'
                          : 'border-[#E7EBE5] focus:border-[#191B19] focus:ring-1 focus:ring-[#191B19]'
                      }`}
                    />
                  </div>

                  {isInsufficientBalance && (
                    <p className="text-[11px] font-medium text-[#B42318] mt-1.5 flex items-center gap-1">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                      <span>
                        Exceeds available balance in {liveSourceAccount.name} (
                        {formatCurrency(availableSourceBalance, currency)}).
                      </span>
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="transfer-date-input"
                      className="block text-xs font-semibold text-[#191B19] mb-1.5"
                    >
                      Transfer Date *
                    </label>
                    <div className="relative">
                      <input
                        id="transfer-date-input"
                        type="date"
                        required
                        value={transferDate}
                        onChange={(e) => setTransferDate(e.target.value)}
                        className="w-full h-11 px-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-semibold text-[#191B19] focus:outline-none focus:border-[#191B19] transition-all"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="transfer-note-input"
                      className="block text-xs font-semibold text-[#191B19] mb-1.5"
                    >
                      Note (Optional)
                    </label>
                    <input
                      id="transfer-note-input"
                      type="text"
                      maxLength={200}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      placeholder="e.g. Move cash to savings"
                      className="w-full h-11 px-3.5 rounded-2xl bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-medium text-[#191B19] placeholder:text-[#9BA39B] focus:outline-none focus:border-[#191B19] transition-all"
                    />
                  </div>
                </div>
              </div>

              {/* 4. TRANSFER SUMMARY (Before Confirmation) */}
              {destinationAccount && (
                <div className="bg-[#EBF0E9] rounded-[24px] p-4 border border-[#DCE4D8] space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[#191B19] flex items-center gap-1.5">
                      <ArrowLeftRight className="w-3.5 h-3.5 text-[#191B19]" />
                      <span>Transfer Summary</span>
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-white text-[#191B19] text-[10px] font-semibold border border-[#E7EBE5]">
                      Zero Net-Worth Impact
                    </span>
                  </div>

                  {/* Visual Route Strip */}
                  <div className="p-3 rounded-2xl bg-white border border-[#E7EBE5] flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <span className="text-[10px] text-[#777F77] block">Source</span>
                      <span className="font-semibold text-[#191B19] truncate block">
                        {liveSourceAccount.name}
                      </span>
                    </div>
                    <div className="w-7 h-7 rounded-full bg-[#DFFF52] text-[#191B19] flex items-center justify-center shrink-0">
                      <ArrowRight className="w-3.5 h-3.5" />
                    </div>
                    <div className="min-w-0 flex-1 text-right">
                      <span className="text-[10px] text-[#777F77] block">
                        Destination
                      </span>
                      <span className="font-semibold text-[#191B19] truncate block">
                        {destinationAccount.name}
                      </span>
                    </div>
                  </div>

                  {/* Detailed Summary Rows */}
                  <div className="space-y-1.5 text-xs pt-0.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[#777F77]">Transfer Amount</span>
                      <span className="font-bold text-[#191B19]">
                        {formatCurrency(parsedAmount, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#777F77]">Transfer Date</span>
                      <span className="font-semibold text-[#191B19]">
                        {transferDate}
                      </span>
                    </div>
                    <div className="pt-2 border-t border-[#D6DFD2] flex items-center justify-between">
                      <span className="text-[#777F77]">
                        {liveSourceAccount.name} After Transfer
                      </span>
                      <span
                        className={`font-bold ${
                          isInsufficientBalance ? 'text-[#B42318]' : 'text-[#191B19]'
                        }`}
                      >
                        {formatCurrency(sourceBalanceAfter, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#777F77]">
                        {destinationAccount.name} After Transfer
                      </span>
                      <span className="font-bold text-[#2E7D32]">
                        {formatCurrency(destinationBalanceAfter, currency)}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </form>
      )}
    </MobileBottomSheet>
  );
}

export interface TransferDetailSheetProps {
  transfer: AccountTransfer | null;
  onClose: () => void;
}

export function TransferDetailSheet({
  transfer,
  onClose,
}: TransferDetailSheetProps) {
  const { user, accounts, reverseTransfer } = usePennywise();
  const currency = user?.currency || 'INR';

  const [confirmReverse, setConfirmReverse] = useState(false);
  const [isReversing, setIsReversing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setConfirmReverse(false);
    setIsReversing(false);
    setErrorMsg(null);
  }, [transfer?.id]);

  if (!transfer) return null;

  const fromAcc = accounts.find((a) => a.id === transfer.sourceAccountId);
  const toAcc = accounts.find((a) => a.id === transfer.destinationAccountId);

  async function handleReverse() {
    if (!transfer || isReversing) return;
    setIsReversing(true);
    setErrorMsg(null);
    try {
      const res = await reverseTransfer(transfer.id);
      if (!res.ok) {
        setErrorMsg(res.error || 'Could not reverse transfer.');
        return;
      }
      onClose();
    } finally {
      setIsReversing(false);
    }
  }

  return (
    <MobileBottomSheet
      isOpen={Boolean(transfer)}
      onClose={onClose}
      title="Transfer Details"
      subtitle="Linked dual-sided internal account transfer"
    >
      <div className="space-y-4">
        {errorMsg && (
          <div className="p-3 rounded-2xl bg-[#FFEFEF] border border-[#F5C2C7] text-xs text-[#B42318] flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Hero Transfer Card */}
        <div className="bg-[#202320] text-white rounded-[26px] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#DFFF52] text-[#191B19] text-[11px] font-bold">
              <ArrowLeftRight className="w-3.5 h-3.5" />
              <span>Account Transfer</span>
            </span>
            <span className="text-[11px] text-white/60 font-mono">
              ID: {transfer.id.slice(0, 8)}
            </span>
          </div>

          <div>
            <span className="text-xs text-white/65 block">Transferred Amount</span>
            <p className="text-3xl font-normal tracking-tight text-white mt-0.5">
              {formatCurrency(transfer.amount, currency)}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <div className="p-3 rounded-2xl bg-white/10 border border-white/10 space-y-1">
              <div className="flex items-center gap-1 text-[10px] text-white/65">
                <ArrowUpRight className="w-3 h-3 text-[#DFFF52]" />
                <span>Transfer Out (Debit)</span>
              </div>
              <p className="text-xs font-semibold text-white truncate">
                {fromAcc?.name || 'Source Account'}
              </p>
              <p className="text-xs font-bold text-white/90">
                -{formatCurrency(transfer.amount, currency)}
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-white/10 border border-white/10 space-y-1">
              <div className="flex items-center gap-1 text-[10px] text-white/65">
                <ArrowDownLeft className="w-3 h-3 text-[#B9D99B]" />
                <span>Transfer In (Credit)</span>
              </div>
              <p className="text-xs font-semibold text-white truncate">
                {toAcc?.name || 'Destination Account'}
              </p>
              <p className="text-xs font-bold text-[#DFFF52]">
                +{formatCurrency(transfer.amount, currency)}
              </p>
            </div>
          </div>
        </div>

        {/* Metadata Card */}
        <div className="bg-white rounded-[24px] p-4 border border-[#E7EBE5] space-y-2.5 text-xs">
          <div className="flex items-center justify-between">
            <span className="text-[#777F77] flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5" />
              <span>Transfer Date</span>
            </span>
            <span className="font-semibold text-[#191B19]">
              {transfer.transferDate}
            </span>
          </div>

          {transfer.description && (
            <div className="flex items-start justify-between gap-4 pt-2 border-t border-[#E7EBE5]">
              <span className="text-[#777F77] flex items-center gap-1.5 shrink-0">
                <FileText className="w-3.5 h-3.5" />
                <span>Note</span>
              </span>
              <span className="font-medium text-[#191B19] text-right">
                {transfer.description}
              </span>
            </div>
          )}

          <div className="pt-2 border-t border-[#E7EBE5] flex items-start gap-2 text-[11px] text-[#777F77]">
            <ShieldCheck className="w-4 h-4 text-[#2E7D32] shrink-0 mt-0.5" />
            <span>
              Internal transfers move money between your own accounts and are excluded from Monthly Income and Monthly Expense analytics.
            </span>
          </div>
        </div>

        {/* Safe Atomic Reversal Action */}
        <div className="bg-white rounded-[24px] p-4 border border-[#E7EBE5] space-y-3">
          {!confirmReverse ? (
            <button
              type="button"
              onClick={() => setConfirmReverse(true)}
              className="w-full py-2.5 px-4 rounded-full bg-[#F5F7F3] hover:bg-[#FFEFEF] text-[#B42318] border border-[#E7EBE5] text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reverse Transfer &amp; Restore Balances</span>
            </button>
          ) : (
            <div className="space-y-2.5">
              <p className="text-xs text-[#191B19] font-medium">
                Reversing this transfer will atomically restore{' '}
                <strong>+{formatCurrency(transfer.amount, currency)}</strong> to{' '}
                <strong>{fromAcc?.name || 'Source'}</strong> and deduct{' '}
                <strong>-{formatCurrency(transfer.amount, currency)}</strong> from{' '}
                <strong>{toAcc?.name || 'Destination'}</strong>.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={isReversing}
                  onClick={handleReverse}
                  className="py-2.5 rounded-full bg-[#E5484D] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  {isReversing && <PwSpinner className="w-3.5 h-3.5 text-white" />}
                  <span>{isReversing ? 'Reversing...' : 'Confirm Reversal'}</span>
                </button>
                <button
                  type="button"
                  disabled={isReversing}
                  onClick={() => setConfirmReverse(false)}
                  className="py-2.5 rounded-full bg-[#F5F7F3] border border-[#E7EBE5] text-xs font-semibold text-[#191B19]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </MobileBottomSheet>
  );
}
