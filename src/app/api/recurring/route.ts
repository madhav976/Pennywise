import { NextRequest, NextResponse } from 'next/server';
import { requireAuthUser } from '@/lib/server-auth';
import {
  computeNextDueDate,
  mapRecurringOccurrenceRow,
  mapRecurringScheduleRow,
  validateRecurringScheduleInput,
} from '@/lib/recurring-schedule';

export async function GET() {
  try {
    const auth = await requireAuthUser();
    if (!auth.success) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    const { user, supabase } = auth;

    const [schedulesRes, occurrencesRes] = await Promise.all([
      supabase
        .from('recurring_schedules')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false }),
      supabase
        .from('recurring_payment_occurrences')
        .select('*')
        .eq('user_id', user.id)
        .order('scheduled_date', { ascending: false })
        .order('created_at', { ascending: false }),
    ]);

    if (schedulesRes.error) throw schedulesRes.error;
    if (occurrencesRes.error) throw occurrencesRes.error;

    return NextResponse.json({
      success: true,
      data: {
        schedules: (schedulesRes.data || []).map(mapRecurringScheduleRow),
        occurrences: (occurrencesRes.data || []).map(mapRecurringOccurrenceRow),
      },
    });
  } catch (error: any) {
    console.error('Failed to fetch recurring schedules:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to retrieve recurring schedules.',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await requireAuthUser();
    if (!auth.success) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    const { user, supabase } = auth;
    const body = await req.json();

    const validation = validateRecurringScheduleInput({
      name: body?.name,
      amount: body?.amount,
      category: body?.category,
      accountId: body?.accountId,
      frequency: body?.frequency,
      kind: body?.kind,
      startDate: body?.startDate,
      endDate: body?.endDate,
      notes: body?.notes,
    });

    if (!validation.valid || !validation.normalized) {
      return NextResponse.json(
        { success: false, error: validation.error || 'Invalid schedule details.' },
        { status: 400 }
      );
    }

    const normalized = validation.normalized;

    // Enforce account ownership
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

    const nextDueDate = computeNextDueDate(
      {
        startDate: normalized.startDate,
        endDate: normalized.endDate,
        frequency: normalized.frequency,
        status: 'active',
      },
      []
    );

    const { data: inserted, error: insertErr } = await supabase
      .from('recurring_schedules')
      .insert({
        user_id: user.id,
        account_id: normalized.accountId,
        name: normalized.name,
        amount: normalized.amount,
        category: normalized.category,
        frequency: normalized.frequency,
        kind: normalized.kind,
        start_date: normalized.startDate,
        end_date: normalized.endDate || null,
        next_due_date: nextDueDate,
        status: 'active',
        notes: normalized.notes || null,
      })
      .select('*')
      .single();

    if (insertErr) throw insertErr;

    return NextResponse.json(
      {
        success: true,
        data: mapRecurringScheduleRow(inserted),
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('Create recurring schedule error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to create recurring schedule.',
      },
      { status: 500 }
    );
  }
}
