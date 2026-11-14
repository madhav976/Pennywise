import { NextRequest, NextResponse } from 'next/server';
import { requireAuthUser } from '@/lib/server-auth';
import { createServerSupabase } from '@/lib/supabase/server';
import { roundMoney } from '@/lib/money';

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const auth = await requireAuthUser();
    if (!auth.success) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    const { user, supabase } = auth;

    const { data: existing, error: findErr } = await supabase
      .from('account_transfers')
      .select('*')
      .eq('id', id)
      .eq('user_id', user.id)
      .maybeSingle();

    if (findErr) throw findErr;
    if (!existing) {
      return NextResponse.json(
        { success: false, error: 'Transfer record not found or access denied.' },
        { status: 404 }
      );
    }

    if (existing.status === 'reversed') {
      return NextResponse.json(
        { success: false, error: 'This transfer has already been reversed.' },
        { status: 400 }
      );
    }

    // 1. Try reverse_account_transfer RPC when user JWT session is active
    if (!user.isDevUser) {
      const serverClient = await createServerSupabase();
      if (serverClient) {
        const { data: rpcResult, error: rpcErr } = await serverClient.rpc(
          'reverse_account_transfer',
          { p_transfer_id: id }
        );

        if (!rpcErr && rpcResult) {
          return NextResponse.json({
            success: true,
            updatedAccounts: [
              {
                id: existing.source_account_id,
                currentBalance: roundMoney(Number(rpcResult.source_balance)),
              },
              {
                id: existing.destination_account_id,
                currentBalance: roundMoney(Number(rpcResult.destination_balance)),
              },
            ],
          });
        }
      }
    }

    // 2. Atomic update to status = 'reversed' (trg_account_transfers_sync recalculates both accounts)
    const { error: revErr } = await supabase
      .from('account_transfers')
      .update({
        status: 'reversed',
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('user_id', user.id);

    if (revErr) throw revErr;

    const { data: updatedAccounts } = await supabase
      .from('accounts')
      .select('id, current_balance')
      .eq('user_id', user.id)
      .in('id', [existing.source_account_id, existing.destination_account_id]);

    return NextResponse.json({
      success: true,
      updatedAccounts: (updatedAccounts || []).map((a) => ({
        id: a.id,
        currentBalance: roundMoney(Number(a.current_balance)),
      })),
    });
  } catch (error: any) {
    console.error('Reverse transfer error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error.message || 'Failed to reverse account transfer',
      },
      { status: 500 }
    );
  }
}
