import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthUser } from '@/lib/server-auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { roundMoney, validateTransferInput } from '@/lib/money';
import { Account, AccountTransfer } from '@/types/pennywise';

const CreateTransferSchema = z.object({
  sourceAccountId: z.string().min(1, 'Source account is required'),
  destinationAccountId: z.string().min(1, 'Destination account is required'),
  amount: z.number().positive('Transfer amount must be greater than zero'),
  transferDate: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Invalid transfer date format (YYYY-MM-DD)'),
  description: z.string().max(300).optional(),
  currency: z.string().min(1).max(10).optional(),
  idempotencyKey: z.string().max(120).optional(),
});

function mapTransferRow(row: any): AccountTransfer {
  return {
    id: row.id,
    userId: row.user_id,
    sourceAccountId: row.source_account_id,
    destinationAccountId: row.destination_account_id,
    amount: roundMoney(Number(row.amount)),
    currency: row.currency || 'INR',
    transferDate: row.transfer_date,
    description: row.description || undefined,
    idempotencyKey: row.idempotency_key || undefined,
    status: (row.status as 'completed' | 'reversed') || 'completed',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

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
    const { data, error } = await supabase
      .from('account_transfers')
      .select('*')
      .eq('user_id', user.id)
      .eq('status', 'completed')
      .order('transfer_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) throw error;

    return NextResponse.json({
      success: true,
      data: (data || []).map(mapTransferRow),
    });
  } catch (error: any) {
    console.error('Failed to get account transfers:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Failed to retrieve account transfers',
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
    const parsed = CreateTransferSchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid transfer details',
        },
        { status: 400 }
      );
    }

    const {
      sourceAccountId,
      destinationAccountId,
      amount,
      transferDate,
      description,
      currency,
      idempotencyKey,
    } = parsed.data;

    if (sourceAccountId === destinationAccountId) {
      return NextResponse.json(
        {
          success: false,
          error: 'Source and destination accounts must be different.',
        },
        { status: 400 }
      );
    }

    const cleanIdempotencyKey = idempotencyKey?.trim() || null;

    // 1. Check idempotency key first to prevent duplicate submissions
    if (cleanIdempotencyKey) {
      const { data: existingTransfer } = await supabase
        .from('account_transfers')
        .select('*')
        .eq('user_id', user.id)
        .eq('idempotency_key', cleanIdempotencyKey)
        .maybeSingle();

      if (existingTransfer) {
        const { data: refreshedAccs } = await supabase
          .from('accounts')
          .select('id, current_balance')
          .eq('user_id', user.id)
          .in('id', [
            existingTransfer.source_account_id,
            existingTransfer.destination_account_id,
          ]);

        return NextResponse.json(
          {
            success: true,
            idempotentReplay: true,
            data: mapTransferRow(existingTransfer),
            updatedAccounts: (refreshedAccs || []).map((a) => ({
              id: a.id,
              currentBalance: roundMoney(Number(a.current_balance)),
            })),
          },
          { status: 200 }
        );
      }
    }

    // 2. Verify account ownership and live balances on the server
    const { data: accountRows, error: accErr } = await supabase
      .from('accounts')
      .select('*')
      .eq('user_id', user.id)
      .in('id', [sourceAccountId, destinationAccountId]);

    if (accErr) throw accErr;

    const mappedAccounts: Account[] = (accountRows || []).map((row) => ({
      id: row.id,
      userId: row.user_id,
      name: row.name,
      accountType: row.account_type,
      openingBalance: roundMoney(Number(row.opening_balance)),
      currentBalance: roundMoney(Number(row.current_balance)),
      currency: user.currency || 'INR',
      icon: row.icon,
      description: row.description || undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));

    const validation = validateTransferInput({
      userId: user.id,
      sourceAccountId,
      destinationAccountId,
      amount,
      transferDate,
      accounts: mappedAccounts,
      defaultCurrency: currency || user.currency || 'INR',
    });

    if (!validation.valid || !validation.cleanAmount) {
      const isNotFound = validation.error?.includes('not found');
      return NextResponse.json(
        {
          success: false,
          error: validation.error || 'Invalid transfer request.',
        },
        { status: isNotFound ? 404 : 400 }
      );
    }

    const cleanAmount = validation.cleanAmount;
    const effectiveCurrency = (currency || user.currency || 'INR').trim();
    const cleanDescription = description?.trim() || null;

    // 3. Execute atomic transfer via execute_account_transfer RPC when user JWT session is active
    if (!user.isDevUser) {
      const serverClient = await createServerSupabase();
      if (serverClient) {
        const { data: rpcResult, error: rpcError } = await serverClient.rpc(
          'execute_account_transfer',
          {
            p_source_account_id: sourceAccountId,
            p_destination_account_id: destinationAccountId,
            p_amount: cleanAmount,
            p_transfer_date: transferDate,
            p_description: cleanDescription,
            p_currency: effectiveCurrency,
            p_idempotency_key: cleanIdempotencyKey,
          }
        );

        if (!rpcError && rpcResult && rpcResult.transfer) {
          const createdTransfer = mapTransferRow(rpcResult.transfer);
          return NextResponse.json(
            {
              success: true,
              idempotentReplay: Boolean(rpcResult.idempotent_replay),
              data: createdTransfer,
              updatedAccounts: [
                {
                  id: sourceAccountId,
                  currentBalance: roundMoney(Number(rpcResult.source_balance)),
                },
                {
                  id: destinationAccountId,
                  currentBalance: roundMoney(Number(rpcResult.destination_balance)),
                },
              ],
            },
            { status: rpcResult.idempotent_replay ? 200 : 201 }
          );
        }

        // If the RPC raised a domain validation error (e.g., Insufficient balance), return 400
        if (
          rpcError &&
          (rpcError.message?.includes('Insufficient') ||
            rpcError.message?.includes('different') ||
            rpcError.message?.includes('greater than zero') ||
            rpcError.message?.includes('not found'))
        ) {
          return NextResponse.json(
            { success: false, error: rpcError.message },
            { status: 400 }
          );
        }
      }
    }

    // 4. Atomic insert into public.account_transfers (triggers trg_account_transfers_sync in the same SQL transaction)
    const { data: liveSourceBal } = await supabase.rpc(
      'recalculate_account_balance',
      { p_account_id: sourceAccountId }
    );
    const verifiedSourceBalance =
      liveSourceBal !== null && liveSourceBal !== undefined
        ? roundMoney(Number(liveSourceBal))
        : validation.sourceBalanceBefore!;

    if (verifiedSourceBalance < cleanAmount) {
      const sourceName =
        mappedAccounts.find((a) => a.id === sourceAccountId)?.name ||
        'source account';
      return NextResponse.json(
        {
          success: false,
          error: `Insufficient available balance in ${sourceName} (Available: ${verifiedSourceBalance}).`,
        },
        { status: 400 }
      );
    }

    const { data: insertedTransfer, error: insertErr } = await supabase
      .from('account_transfers')
      .insert({
        user_id: user.id,
        source_account_id: sourceAccountId,
        destination_account_id: destinationAccountId,
        amount: cleanAmount,
        currency: effectiveCurrency,
        transfer_date: transferDate,
        description: cleanDescription,
        idempotency_key: cleanIdempotencyKey,
        status: 'completed',
      })
      .select('*')
      .single();

    if (insertErr) {
      // Handle unique idempotency constraint race condition gracefully
      if (insertErr.code === '23505' && cleanIdempotencyKey) {
        const { data: racedTransfer } = await supabase
          .from('account_transfers')
          .select('*')
          .eq('user_id', user.id)
          .eq('idempotency_key', cleanIdempotencyKey)
          .single();

        if (racedTransfer) {
          const { data: updatedAccs } = await supabase
            .from('accounts')
            .select('id, current_balance')
            .eq('user_id', user.id)
            .in('id', [sourceAccountId, destinationAccountId]);

          return NextResponse.json(
            {
              success: true,
              idempotentReplay: true,
              data: mapTransferRow(racedTransfer),
              updatedAccounts: (updatedAccs || []).map((a) => ({
                id: a.id,
                currentBalance: roundMoney(Number(a.current_balance)),
              })),
            },
            { status: 200 }
          );
        }
      }
      throw insertErr;
    }

    // Fetch updated balances recalculated by trg_account_transfers_sync
    const { data: updatedAccounts } = await supabase
      .from('accounts')
      .select('id, current_balance')
      .eq('user_id', user.id)
      .in('id', [sourceAccountId, destinationAccountId]);

    return NextResponse.json(
      {
        success: true,
        idempotentReplay: false,
        data: mapTransferRow(insertedTransfer),
        updatedAccounts: (updatedAccounts || []).map((a) => ({
          id: a.id,
          currentBalance: roundMoney(Number(a.current_balance)),
        })),
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('Execute account transfer error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Failed to execute account transfer',
      },
      { status: 500 }
    );
  }
}
