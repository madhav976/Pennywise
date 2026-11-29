import { NextRequest, NextResponse } from 'next/server';
import { requireAuthUser } from '@/lib/server-auth';
import {
  computeNextDueDate,
  mapRecurringOccurrenceRow,
  mapRecurringScheduleRow,
  validateRecurringScheduleInput,
} from '@/lib/recurring-schedule';
import { RecurringScheduleStatus } from '@/types/pennywise';

const ALLOWED_STATUSES: readonly RecurringScheduleStatus[] = [
  'active',
  'paused',
  'cancelled',
];

export async function PATCH(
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
    const { id } = await context.params;
    const body = await req.json();

    // Load existing schedule and verify user ownership
    const { data: existing, error: fetchErr } = await supabase
      .from('recurring_schedules')
      .select('*')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (fetchErr) throw fetchErr;
    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Recurring schedule not found.' },
        { status: 404 }
      );
    }

    const requestedStatus: RecurringScheduleStatus =
      typeof body?.status === 'string' &&
      ALLOWED_STATUSES.includes(body.status as RecurringScheduleStatus)
        ? (body.status as RecurringScheduleStatus)
        : (existing.status as RecurringScheduleStatus);

    if (
      body?.status !== undefined &&
      !ALLOWED_STATUSES.includes(body.status as RecurringScheduleStatus)
    ) {
      return NextResponse.json(
        { success: false, error: 'Invalid schedule status.' },
        { status: 400 }
      );
    }

    // Merge edited fields with existing values so status-only PATCHes also work cleanly
    const mergedValidation = validateRecurringScheduleInput({
      name: body?.name !== undefined ? body.name : existing.name,
      amount: body?.amount !== undefined ? body.amount : Number(existing.amount),
      category: body?.category !== undefined ? body.category : existing.category,
      accountId:
        body?.accountId !== undefined ? body.accountId : existing.account_id,
      frequency:
        body?.frequency !== undefined ? body.frequency : existing.frequency,
      kind: body?.kind !== undefined ? body.kind : existing.kind,
      startDate:
        body?.startDate !== undefined ? body.startDate : existing.start_date,
      endDate:
        body?.endDate !== undefined
          ? body.endDate
          : existing.end_date || undefined,
      notes:
        body?.notes !== undefined ? body.notes : existing.notes || undefined,
    });

    if (!mergedValidation.valid || !mergedValidation.normalized) {
      return NextResponse.json(
        {
          success: false,
          error: mergedValidation.error || 'Invalid recurring schedule update.',
        },
        { status: 400 }
      );
    }

    const normalized = mergedValidation.normalized;

    // Verify account ownership if account changed (or always for safety)
    const { data: account, error: accErr } = await supabase
      .from('accounts')
      .select('id')
      .eq('id', normalized.accountId)
      .eq('user_id', user.id)
      .maybeSingle();

    if (accErr) throw accErr;
    if (!account) {
      return NextResponse.json(
        { success: false, error: 'Selected account not found or access denied.' },
        { status: 404 }
      );
    }

    // Load recorded occurrences so next_due_date recalculates cleanly without altering past history
    const { data: occRows, error: occErr } = await supabase
      .from('recurring_payment_occurrences')
      .select('*')
      .eq('schedule_id', id)
      .eq('user_id', user.id);

    if (occErr) throw occErr;
    const occurrences = (occRows || []).map(mapRecurringOccurrenceRow);

    const nextDueDate = computeNextDueDate(
      {
        startDate: normalized.startDate,
        endDate: normalized.endDate,
        frequency: normalized.frequency,
        status: requestedStatus,
      },
      occurrences
    );

    const { data: updated, error: updateErr } = await supabase
      .from('recurring_schedules')
      .update({
        name: normalized.name,
        amount: normalized.amount,
        category: normalized.category,
        account_id: normalized.accountId,
        frequency: normalized.frequency,
        kind: normalized.kind,
        start_date: normalized.startDate,
        end_date: normalized.endDate || null,
        next_due_date: nextDueDate,
        status: requestedStatus,
        notes: normalized.notes || null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('user_id', user.id)
      .select('*')
      .single();

    if (updateErr) throw updateErr;

    return NextResponse.json({
      success: true,
      data: mapRecurringScheduleRow(updated),
    });
  } catch (error: any) {
    console.error('Update recurring schedule error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to update recurring schedule.',
      },
      { status: 500 }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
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
    const { id } = await context.params;

    const { data: deleted, error } = await supabase
      .from('recurring_schedules')
      .delete()
      .eq('id', id)
      .eq('user_id', user.id)
      .select('id')
      .maybeSingle();

    if (error) throw error;
    if (!deleted) {
      return NextResponse.json(
        { success: false, error: 'Recurring schedule not found.' },
        { status: 404 }
      );
    }

    return NextResponse.json({ success: true, data: { id: deleted.id } });
  } catch (error: any) {
    console.error('Delete recurring schedule error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to delete recurring schedule.',
      },
      { status: 500 }
    );
  }
}
