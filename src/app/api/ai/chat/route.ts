import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAuthUser } from '@/lib/server-auth';
import {
  buildFinancialContextSummary,
  buildPennywiseAdvisorSystemPrompt,
  detectClearlyOffTopicPrompt,
  MAX_USER_MESSAGE_CHARS,
  OFF_TOPIC_REFUSAL_MESSAGE,
  trimChatHistoryForModel,
} from '@/lib/ai-chat';
import {
  callGeminiChatWithFallback,
  missingGeminiKeyError,
  resolveRequestGeminiApiKey,
} from '@/lib/gemini-server';
import { synchronizeBalances } from '@/lib/money';
import {
  mapRecurringOccurrenceRow,
  mapRecurringScheduleRow,
} from '@/lib/recurring-schedule';
import {
  Account,
  AccountTransfer,
  GoalContribution,
  SavingsGoal,
  Transaction,
} from '@/types/pennywise';

export const maxDuration = 60;

const ChatRequestSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, 'Please enter a message.')
    .max(
      MAX_USER_MESSAGE_CHARS,
      `Message must be ${MAX_USER_MESSAGE_CHARS} characters or fewer.`
    ),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string(),
      })
    )
    .optional(),
});

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAuthUser();
    if (!auth.success) {
      return NextResponse.json(
        {
          error: auth.error,
          code: 'UNAUTHORIZED',
        },
        { status: auth.status }
      );
    }

    const { user, supabase } = auth;

    const body = await request.json().catch(() => null);
    const parsed = ChatRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.errors[0]?.message || 'Invalid chat request.',
          code: 'BAD_REQUEST',
        },
        { status: 400 }
      );
    }

    const { message, history } = parsed.data;

    // Strict BYOK key resolution (never falls back to shared server env key)
    const resolvedKey = resolveRequestGeminiApiKey(request.headers, {
      allowServerFallback: false,
    });

    if (!resolvedKey.apiKey) {
      const missing = missingGeminiKeyError();
      return NextResponse.json(
        {
          error: resolvedKey.rejectedEmptyUserHeader
            ? 'Your configured Gemini API key is empty or invalid. Update it in Settings → AI & Integrations → Gemini OCR.'
            : missing.error,
          code: resolvedKey.rejectedEmptyUserHeader
            ? 'INVALID_KEY'
            : missing.code,
        },
        { status: missing.status }
      );
    }

    // Fast deterministic guardrail for blatantly off-topic requests (saves user API quota)
    if (detectClearlyOffTopicPrompt(message)) {
      return NextResponse.json({
        reply: OFF_TOPIC_REFUSAL_MESSAGE,
        isOffTopicRefusal: true,
      });
    }

    // Fetch authoritative financial snapshot strictly scoped to auth user.id
    const [
      accountsRes,
      transactionsRes,
      transfersRes,
      goalsRes,
      contributionsRes,
      recurringSchedulesRes,
      recurringOccurrencesRes,
      profileRes,
    ] = await Promise.all([
      supabase
        .from('accounts')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true }),
      supabase
        .from('transactions')
        .select('*')
        .eq('user_id', user.id)
        .order('transaction_date', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(200),
      supabase
        .from('account_transfers')
        .select('*')
        .eq('user_id', user.id)
        .eq('status', 'completed'),
      supabase
        .from('savings_goals')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: true }),
      supabase
        .from('goal_contributions')
        .select('*')
        .eq('user_id', user.id),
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
        .limit(100),
      supabase
        .from('profiles')
        .select('full_name, currency')
        .eq('id', user.id)
        .maybeSingle(),
    ]);

    if (accountsRes.error) throw accountsRes.error;
    if (transactionsRes.error) throw transactionsRes.error;
    if (goalsRes.error) throw goalsRes.error;
    if (contributionsRes.error) throw contributionsRes.error;

    const rawAccounts: Account[] = (accountsRes.data || []).map((row) => ({
      id: row.id,
      userId: row.user_id,
      name: row.name,
      accountType: row.account_type,
      openingBalance: Number(row.opening_balance),
      currentBalance: Number(row.current_balance),
      currency: row.currency || undefined,
      icon: row.icon,
      description: row.description || undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));

    const transactions: Transaction[] = (transactionsRes.data || []).map(
      (row) => ({
        id: row.id,
        userId: row.user_id,
        accountId: row.account_id,
        receiptId: row.receipt_id || undefined,
        title: row.title,
        amount: Number(row.amount),
        transactionType: row.transaction_type,
        category: row.category,
        transactionDate: row.transaction_date,
        taxAmount:
          row.tax_amount !== null ? Number(row.tax_amount) : undefined,
        notes: row.notes || undefined,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })
    );

    const transfers: AccountTransfer[] = transfersRes.error
      ? []
      : (transfersRes.data || []).map((row) => ({
          id: row.id,
          userId: row.user_id,
          sourceAccountId: row.source_account_id,
          destinationAccountId: row.destination_account_id,
          amount: Number(row.amount),
          currency: row.currency || 'INR',
          transferDate: row.transfer_date,
          description: row.description || undefined,
          status: row.status,
          createdAt: row.created_at,
          updatedAt: row.updated_at,
        }));

    const rawGoals: SavingsGoal[] = (goalsRes.data || []).map((row) => ({
      id: row.id,
      userId: row.user_id,
      name: row.name,
      targetAmount: Number(row.target_amount),
      savedAmount: Number(row.saved_amount),
      targetDate: row.target_date || undefined,
      icon: row.icon,
      imageUrl: row.image_url || undefined,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));

    const contributions: GoalContribution[] = (contributionsRes.data || []).map(
      (row) => ({
        id: row.id,
        userId: row.user_id,
        goalId: row.goal_id,
        sourceAccountId: row.source_account_id,
        recurringRuleId: row.recurring_rule_id || undefined,
        amount: Number(row.amount),
        contributionDate: row.contribution_date,
        notes: row.notes || undefined,
        createdAt: row.created_at,
      })
    );

    const synced = synchronizeBalances(
      rawAccounts,
      transactions,
      rawGoals,
      contributions,
      transfers
    );

    const recurringSchedules = recurringSchedulesRes.error
      ? []
      : (recurringSchedulesRes.data || []).map(mapRecurringScheduleRow);
    const recurringOccurrences = recurringOccurrencesRes.error
      ? []
      : (recurringOccurrencesRes.data || []).map(mapRecurringOccurrenceRow);

    const snapshot = buildFinancialContextSummary({
      user: {
        fullName: profileRes.data?.full_name || user.fullName,
        currency: profileRes.data?.currency || user.currency,
      },
      accounts: synced.accounts,
      transactions,
      goals: synced.goals,
      recurringSchedules,
      recurringOccurrences,
    });

    const systemPrompt = buildPennywiseAdvisorSystemPrompt(snapshot);
    const trimmedHistory = trimChatHistoryForModel(history);

    const turns = [
      ...trimmedHistory.map((turn) => ({
        role: (turn.role === 'assistant' ? 'model' : 'user') as
          | 'user'
          | 'model',
        text: turn.content,
      })),
      { role: 'user' as const, text: message },
    ];

    const aiRes = await callGeminiChatWithFallback({
      apiKey: resolvedKey.apiKey,
      systemPrompt,
      turns,
    });

    if (!aiRes.ok || !aiRes.replyText) {
      const mapped = aiRes.mappedError || {
        status: 502,
        code: 'UPSTREAM_ERROR',
        error:
          'Pennywise AI could not generate a response right now. Please try again.',
      };
      return NextResponse.json(
        {
          error: mapped.error,
          code: mapped.code,
        },
        { status: mapped.status }
      );
    }

    return NextResponse.json({
      reply: aiRes.replyText,
      modelUsed: aiRes.modelUsed,
      finishReason: aiRes.finishReason ?? null,
      wasTruncated: Boolean(aiRes.wasTruncated),
      isOffTopicRefusal: false,
    });
  } catch (error: any) {
    console.error('[AI_CHAT] Fatal error:', error?.message || 'Unknown error');
    return NextResponse.json(
      {
        error: 'Unable to process your request right now. Please try again.',
        code: 'UPSTREAM_ERROR',
      },
      { status: 500 }
    );
  }
}
