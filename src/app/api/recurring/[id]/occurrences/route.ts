import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthUser } from '@/lib/server-auth';
import { roundMoney } from '@/lib/money';
import {
  computeNextDueDate,
  getLocalTodayDateString,
  mapRecurringOccurrenceRow,
  mapRecurringScheduleRow,
  parseCalendarDate,
} from '@/lib/recurring-schedule';

const OccurrenceActionSchema = z.object({
  action: z.enum(['mark_paid', 'skip']),
  scheduledDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid scheduled date (YYYY-MM-DD)')
    .optional(),
  paidDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid payment date (YYYY-MM-DD)')
    .optional(),
  amount: z.number().positive('Payment amount must be greater than zero').optional(),
  accountId: z.string().min(1).optional(),
  recordTransaction: z.boolean().default(true),
  notes: z.string().max(300).optional(),
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuthUser();
    if (!auth.success) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    const { user, supabase } = auth;
    const { id: scheduleId } = await context.params;
    const body = await req.json();

    const parsed = OccurrenceActionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error:
            parsed.error.errors[0]?.message ||
            'Invalid recurring payment action payload.',
        },
        { status: 400 }
      );
    }

    const {
      action,
      scheduledDate: requestedScheduledDate,
      paidDate,
      amount: requestedAmount,
      accountId: requestedAccountId,
      recordTransaction,
      notes,
    } = parsed.data;

    // 1. Verify schedule exists and belongs to user
    const { data: scheduleRow, error: scheduleErr } = await supabase
      .from('recurring_schedules')
      .select('*')
      .eq('id', scheduleId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (scheduleErr) throw scheduleErr;
    if (!scheduleRow) {
      return NextResponse.json(
        { success: false, error: 'Recurring schedule not found.' },
        { status: 404 }
      );
    }

    if (scheduleRow.status === 'cancelled') {
      return NextResponse.json(
        {
          success: false,
          error: 'Cancelled schedules cannot record new payments or skips.',
        },
        { status: 400 }
      );
    }

    const { data: existingOccRows, error: occListErr } = await supabase
      .from('recurring_payment_occurrences')
      .select('*')
      .eq('schedule_id', scheduleId)
      .eq('user_id', user.id);

    if (occListErr) throw occListErr;
    const allOccurrences = (existingOccRows || []).map(mapRecurringOccurrenceRow);

    const schedule = mapRecurringScheduleRow(scheduleRow);
    const targetScheduledDate =
      requestedScheduledDate ||
      schedule.nextDueDate ||
      computeNextDueDate(schedule, allOccurrences);

    if (!targetScheduledDate || !parseCalendarDate(targetScheduledDate)) {
      return NextResponse.json(
        {
          success: false,
          error: 'No upcoming or due payment occurrence is available for this schedule.',
        },
        { status: 400 }
      );
    }

    // 2. Verify target account ownership
    const targetAccountId = requestedAccountId || schedule.accountId;
    const { data: accountRow, error: accErr } = await supabase
      .from('accounts')
      .select('id, current_balance')
      .eq('id', targetAccountId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (accErr) throw accErr;
    if (!accountRow) {
      return NextResponse.json(
        { success: false, error: 'Selected account not found or access denied.' },
        { status: 404 }
      );
    }

    const effectiveAmount = roundMoney(requestedAmount ?? schedule.amount);
    const cleanNotes = notes ? notes.trim() : null;

    // 3. Idempotency check: prevent duplicate occurrence or duplicate transaction on retry/double-tap
    const existingForDate = allOccurrences.find(
      (occ) => occ.scheduledDate === targetScheduledDate
    );

    if (action === 'mark_paid' && existingForDate?.status === 'completed') {
      return NextResponse.json({
        success: true,
        alreadyProcessed: true,
        data: {
          schedule,
          occurrence: existingForDate,
          transaction: null,
          updatedAccount: {
            id: targetAccountId,
            currentBalance: Number(accountRow.current_balance),
          },
        },
      });
    }

    if (action === 'skip' && existingForDate?.status === 'skipped') {
      return NextResponse.json({
        success: true,
        alreadyProcessed: true,
        data: {
          schedule,
          occurrence: existingForDate,
          transaction: null,
        },
      });
    }

    if (action === 'skip' && existingForDate?.status === 'completed') {
      return NextResponse.json(
        {
          success: false,
          error: 'This payment occurrence is already marked as paid.',
        },
        { status: 409 }
      );
    }

    const nowIso = new Date().toISOString();
    const effectivePaidDate =
      paidDate && parseCalendarDate(paidDate)
        ? paidDate
        : getLocalTodayDateString();

    let createdTransaction: any = null;
    let createdTransactionId: string | null = existingForDate?.transactionId || null;

    // 4. For mark_paid: optionally create linked expense transaction (idempotent via occurrence check)
    if (action === 'mark_paid' && recordTransaction && !createdTransactionId) {
      const txNote = cleanNotes
        ? `${cleanNotes} (Recurring due ${targetScheduledDate})`
        : `Recurring ${schedule.frequency} payment (due ${targetScheduledDate})`;

      const { data: insertedTx, error: txErr } = await supabase
        .from('transactions')
        .insert({
          user_id: user.id,
          account_id: targetAccountId,
          title: schedule.name,
          amount: effectiveAmount,
          transaction_type: 'expense',
          category: schedule.category,
          transaction_date: effectivePaidDate,
          notes: txNote,
        })
        .select('*')
        .single();

      if (txErr) throw txErr;

      createdTransactionId = insertedTx.id;
      createdTransaction = {
        id: insertedTx.id,
        userId: insertedTx.user_id,
        accountId: insertedTx.account_id,
        receiptId: insertedTx.receipt_id || undefined,
        title: insertedTx.title,
        amount: Number(insertedTx.amount),
        transactionType: insertedTx.transaction_type,
        category: insertedTx.category,
        transactionDate: insertedTx.transaction_date,
        taxAmount:
          insertedTx.tax_amount !== null
            ? Number(insertedTx.tax_amount)
            : undefined,
        notes: insertedTx.notes || undefined,
        createdAt: insertedTx.created_at,
        updatedAt: insertedTx.updated_at,
      };
    }

    // 5. Insert or update occurrence row with unique constraint protection
    let savedOccRow: any = null;
    const nextStatus = action === 'mark_paid' ? 'completed' : 'skipped';

    if (existingForDate) {
      const { data: updatedOcc, error: updOccErr } = await supabase
        .from('recurring_payment_occurrences')
        .update({
          account_id: targetAccountId,
          amount: effectiveAmount,
          status: nextStatus,
          paid_at: action === 'mark_paid' ? nowIso : null,
          transaction_id:
            action === 'mark_paid' ? createdTransactionId : null,
          notes: cleanNotes,
          updated_at: nowIso,
        })
        .eq('id', existingForDate.id)
        .eq('user_id', user.id)
        .select('*')
        .single();

      if (updOccErr) {
        if (createdTransaction?.id) {
          await supabase
            .from('transactions')
            .delete()
            .eq('id', createdTransaction.id)
            .eq('user_id', user.id);
        }
        throw updOccErr;
      }
      savedOccRow = updatedOcc;
    } else {
      const { data: insertedOcc, error: insOccErr } = await supabase
        .from('recurring_payment_occurrences')
        .insert({
          user_id: user.id,
          schedule_id: scheduleId,
          account_id: targetAccountId,
          scheduled_date: targetScheduledDate,
          amount: effectiveAmount,
          status: nextStatus,
          paid_at: action === 'mark_paid' ? nowIso : null,
          transaction_id:
            action === 'mark_paid' ? createdTransactionId : null,
          notes: cleanNotes,
        })
        .select('*')
        .single();

      if (insOccErr) {
        // Concurrent double-submit hit unique constraint (23505): roll back orphan tx and return existing row
        if (createdTransaction?.id) {
          await supabase
            .from('transactions')
            .delete()
            .eq('id', createdTransaction.id)
            .eq('user_id', user.id);
        }

        if (insOccErr.code === '23505') {
          const { data: concurrentExisting } = await supabase
            .from('recurring_payment_occurrences')
            .select('*')
            .eq('schedule_id', scheduleId)
            .eq('scheduled_date', targetScheduledDate)
            .eq('user_id', user.id)
            .maybeSingle();

          if (concurrentExisting) {
            return NextResponse.json({
              success: true,
              alreadyProcessed: true,
              data: {
                schedule,
                occurrence: mapRecurringOccurrenceRow(concurrentExisting),
                transaction: null,
              },
            });
          }
        }
        throw insOccErr;
      }
      savedOccRow = insertedOcc;
    }

    const savedOccurrence = mapRecurringOccurrenceRow(savedOccRow);
    const updatedOccurrences = [
      ...allOccurrences.filter((o) => o.id !== savedOccurrence.id),
      savedOccurrence,
    ];

    // 6. Advance schedule's next_due_date and update last_paid_at cleanly
    const recalculatedNextDue = computeNextDueDate(schedule, updatedOccurrences);
    const { data: updatedScheduleRow, error: updSchedErr } = await supabase
      .from('recurring_schedules')
      .update({
        next_due_date: recalculatedNextDue,
        last_paid_at:
          action === 'mark_paid' ? nowIso : scheduleRow.last_paid_at,
        updated_at: nowIso,
      })
      .eq('id', scheduleId)
      .eq('user_id', user.id)
      .select('*')
      .single();

    if (updSchedErr) throw updSchedErr;

    // Fetch updated account balance (updated by PostgreSQL trigger if transaction inserted)
    let updatedAccount: { id: string; currentBalance: number } | undefined;
    if (createdTransaction) {
      const { data: refreshedAcc } = await supabase
        .from('accounts')
        .select('current_balance')
        .eq('id', targetAccountId)
        .eq('user_id', user.id)
        .maybeSingle();
      if (refreshedAcc) {
        updatedAccount = {
          id: targetAccountId,
          currentBalance: Number(refreshedAcc.current_balance),
        };
      }
    }

    return NextResponse.json({
      success: true,
      alreadyProcessed: false,
      data: {
        schedule: mapRecurringScheduleRow(updatedScheduleRow),
        occurrence: savedOccurrence,
        transaction: createdTransaction,
        updatedAccount,
      },
    });
  } catch (error: any) {
    console.error('Recurring occurrence action error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to record recurring payment action.',
      },
      { status: 500 }
    );
  }
}
