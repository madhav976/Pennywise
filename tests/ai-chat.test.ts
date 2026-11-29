import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('server-only', () => ({}));

const requireAuthUserMock = vi.fn();
vi.mock('@/lib/server-auth', () => ({
  requireAuthUser: () => requireAuthUserMock(),
}));

import {
  buildFinancialContextSummary,
  buildPennywiseAdvisorSystemPrompt,
  detectClearlyOffTopicPrompt,
  MAX_CHAT_HISTORY_MESSAGES,
  trimChatHistoryForModel,
} from '@/lib/ai-chat';
import {
  createBlankConversation,
  deleteConversationFromList,
  deriveConversationTitleFromPrompt,
  getAiConversationsStorageKey,
  loadUserAiConversations,
  renameConversationInList,
  saveUserAiConversations,
  upsertConversationMessages,
  type AiConversation,
  type AiConversationStorageLike,
} from '@/lib/ai-chat-storage';
import { computeMobileKeyboardState } from '@/lib/mobile-keyboard';
import {
  buildGeminiChatRequestBody,
  callGeminiChatWithFallback,
  extractGeminiCandidateText,
  GEMINI_CHAT_MAX_OUTPUT_TOKENS,
  GEMINI_CHAT_THINKING_BUDGET,
  GEMINI_CHAT_TIMEOUT_MS,
} from '@/lib/gemini-server';
import {
  maxDuration as aiChatMaxDuration,
  POST as aiChatPost,
} from '@/app/api/ai/chat/route';

function createMockSupabaseForUser() {
  const makeQuery = (data: any = []) => {
    const chain: any = {
      select: () => chain,
      eq: () => chain,
      order: () => chain,
      limit: () => chain,
      maybeSingle: async () => ({
        data: Array.isArray(data) ? data[0] ?? null : data,
        error: null,
      }),
      then: (resolve: (val: any) => void) =>
        Promise.resolve({ data, error: null }).then(resolve),
    };
    return chain;
  };

  return {
    from: (table: string) => {
      switch (table) {
        case 'accounts':
          return makeQuery([
            {
              id: 'acc-1',
              user_id: 'u-1',
              name: 'HDFC Salary',
              account_type: 'salary',
              opening_balance: 50000,
              current_balance: 48000,
              currency: 'INR',
              icon: 'Landmark',
              created_at: '2026-11-01T00:00:00Z',
              updated_at: '2026-11-01T00:00:00Z',
            },
          ]);
        case 'transactions':
          return makeQuery([
            {
              id: 'tx-1',
              user_id: 'u-1',
              account_id: 'acc-1',
              title: 'Blue Tokai Coffee',
              amount: 2000,
              transaction_type: 'expense',
              category: 'Food & Dining',
              transaction_date: '2026-11-28',
              tax_amount: null,
              notes: null,
              created_at: '2026-11-28T00:00:00Z',
              updated_at: '2026-11-28T00:00:00Z',
            },
          ]);
        case 'profiles':
          return makeQuery({ full_name: 'Madhav', currency: 'INR' });
        default:
          return makeQuery([]);
      }
    },
  };
}

describe('Pennywise AI Financial Advisor Chat', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    requireAuthUserMock.mockReset();
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  });

  it('builds grounded financial context summaries for both populated and empty ledgers', () => {
    const emptySnapshot = buildFinancialContextSummary({
      user: { fullName: 'Alex', currency: 'INR' },
      accounts: [],
      transactions: [],
      goals: [],
      recurringSchedules: [],
      recurringOccurrences: [],
      today: '2026-11-29',
    });

    expect(emptySnapshot).toContain('No accounts added yet.');
    expect(emptySnapshot).toContain('No transactions recorded yet.');
    expect(emptySnapshot).toContain('No savings goals created yet.');

    const populated = buildFinancialContextSummary({
      user: { fullName: 'Madhav', currency: 'INR' },
      accounts: [
        {
          id: 'acc-1',
          userId: 'u-1',
          name: 'HDFC Salary',
          accountType: 'salary',
          openingBalance: 50000,
          currentBalance: 45000,
          icon: 'Landmark',
          createdAt: '2026-11-01T00:00:00Z',
          updatedAt: '2026-11-01T00:00:00Z',
        },
      ],
      transactions: [
        {
          id: 'tx-1',
          userId: 'u-1',
          accountId: 'acc-1',
          title: 'Monthly Salary',
          amount: 80000,
          transactionType: 'income',
          category: 'Salary',
          transactionDate: '2026-11-01',
          createdAt: '2026-11-01T00:00:00Z',
          updatedAt: '2026-11-01T00:00:00Z',
        },
        {
          id: 'tx-2',
          userId: 'u-1',
          accountId: 'acc-1',
          title: 'Whole Foods Groceries',
          amount: 8000,
          transactionType: 'expense',
          category: 'Groceries',
          transactionDate: '2026-11-12',
          createdAt: '2026-11-12T00:00:00Z',
          updatedAt: '2026-11-12T00:00:00Z',
        },
      ],
      goals: [
        {
          id: 'g-1',
          userId: 'u-1',
          name: 'Japan Trip',
          targetAmount: 100000,
          savedAmount: 25000,
          targetDate: '2027-06-01',
          icon: 'vacation',
          createdAt: '2026-11-01T00:00:00Z',
          updatedAt: '2026-11-01T00:00:00Z',
        },
      ],
      recurringSchedules: [
        {
          id: 'r-1',
          userId: 'u-1',
          accountId: 'acc-1',
          name: 'Netflix',
          amount: 649,
          category: 'Entertainment',
          frequency: 'monthly',
          kind: 'subscription',
          startDate: '2026-11-05',
          nextDueDate: '2026-12-05',
          status: 'active',
          createdAt: '2026-11-01T00:00:00Z',
          updatedAt: '2026-11-01T00:00:00Z',
        },
      ],
      recurringOccurrences: [],
      today: '2026-11-29',
    });

    expect(populated).toContain('HDFC Salary (salary): ₹45,000');
    expect(populated).toContain('Groceries: ₹8,000');
    expect(populated).toContain('Netflix: ₹649 / Monthly');
    expect(populated).toContain('Japan Trip: ₹25,000 / ₹1,00,000 (25% complete');

    const prompt = buildPennywiseAdvisorSystemPrompt(populated);
    expect(prompt).toContain('STRICT SCOPE & OFF-TOPIC REFUSAL POLICY');
    expect(prompt).toContain('NEVER invent, guess, or fabricate');
    expect(prompt).toContain('HDFC Salary');
  });

  it('refuses clearly off-topic prompts while permitting personal finance questions', () => {
    expect(detectClearlyOffTopicPrompt('Write a Python script to sort a list')).toBe(
      true
    );
    expect(detectClearlyOffTopicPrompt('Solve 2x + 5 = 15')).toBe(true);
    expect(detectClearlyOffTopicPrompt('Write a poem about the ocean')).toBe(true);
    expect(detectClearlyOffTopicPrompt('What is the capital of France?')).toBe(
      true
    );

    // Personal finance prompts must NOT be blocked
    expect(
      detectClearlyOffTopicPrompt('Where did most of my money go this month?')
    ).toBe(false);
    expect(
      detectClearlyOffTopicPrompt('Can I afford a ₹4,000 weekend trip?')
    ).toBe(false);
    expect(
      detectClearlyOffTopicPrompt(
        'How much should I save each month for my Japan Trip goal?'
      )
    ).toBe(false);
    expect(
      detectClearlyOffTopicPrompt('Help me budget my grocery expenses')
    ).toBe(false);
  });

  it('caps conversation history to MAX_CHAT_HISTORY_MESSAGES turns', () => {
    const longHistory = Array.from({ length: 20 }, (_, i) => ({
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `Turn ${i + 1}`,
    }));
    const trimmed = trimChatHistoryForModel(longHistory);
    expect(trimmed).toHaveLength(MAX_CHAT_HISTORY_MESSAGES);
    expect(trimmed[0].content).toBe('Turn 9');
    expect(trimmed[trimmed.length - 1].content).toBe('Turn 20');
  });

  it('enforces auth, strict BYOK header, off-topic refusal, model 404 fallback, and error mapping in POST /api/ai/chat', async () => {
    // 1. Unauthenticated -> 401
    requireAuthUserMock.mockResolvedValueOnce({
      success: false,
      status: 401,
      error: 'Authentication required',
    });

    const unauthRes = await aiChatPost(
      new NextRequest('http://localhost/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'How much did I spend?' }),
      })
    );
    expect(unauthRes.status).toBe(401);

    // Authenticated user for subsequent checks
    requireAuthUserMock.mockResolvedValue({
      success: true,
      user: {
        id: 'u-1',
        email: 'u@example.com',
        fullName: 'Madhav',
        currency: 'INR',
        isDevUser: false,
      },
      supabase: createMockSupabaseForUser(),
    });

    // 2. Missing BYOK key -> 400 MISSING_KEY even if process.env.GEMINI_API_KEY is set
    process.env.GEMINI_API_KEY = 'AIzaServerEnvMustBeIgnored';
    const missingKeyRes = await aiChatPost(
      new NextRequest('http://localhost/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: 'How much did I spend?' }),
      })
    );
    expect(missingKeyRes.status).toBe(400);
    expect(await missingKeyRes.json()).toMatchObject({ code: 'MISSING_KEY' });

    // 3. Clearly off-topic prompt -> politely refused without calling upstream fetch
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const offTopicRes = await aiChatPost(
      new NextRequest('http://localhost/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Gemini-Api-Key': 'AQ.UserKey123',
        },
        body: JSON.stringify({ message: 'Write a Python script to sort a list' }),
      })
    );
    expect(offTopicRes.status).toBe(200);
    const offTopicJson = await offTopicRes.json();
    expect(offTopicJson.isOffTopicRefusal).toBe(true);
    expect(offTopicJson.reply).toContain('personal finance advisor');
    expect(fetchSpy).not.toHaveBeenCalled();

    // 4. Valid finance question -> forwards x-goog-api-key header ONLY (never in URL), retries 3.5-flash on 404
    const userSecret = 'AQ.SecretAdvisorKey777';
    fetchSpy
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { status: 'NOT_FOUND' } }), {
          status: 404,
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                content: {
                  parts: [
                    {
                      text: 'You spent **₹2,000** on **Food & Dining** so far, leaving **₹48,000** in HDFC Salary.',
                    },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        )
      );

    const chatRes = await aiChatPost(
      new NextRequest('http://localhost/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Gemini-Api-Key': userSecret,
        },
        body: JSON.stringify({
          message: 'Where did my money go this month?',
          history: [
            { role: 'user', content: 'Hi, check my budget' },
            { role: 'assistant', content: 'Sure! What would you like to review?' },
          ],
        }),
      })
    );

    expect(chatRes.status).toBe(200);
    const chatJson = await chatRes.json();
    expect(chatJson.modelUsed).toBe('gemini-3.5-flash');
    expect(chatJson.reply).toContain('₹2,000');
    expect(JSON.stringify(chatJson)).not.toContain(userSecret);

    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(String(fetchSpy.mock.calls[0][0])).not.toContain(userSecret);
    expect(String(fetchSpy.mock.calls[0][0])).not.toContain('key=');
    expect(
      (fetchSpy.mock.calls[1][1]?.headers as Record<string, string>)['x-goog-api-key']
    ).toBe(userSecret);

    // 5. Upstream 429 quota exceeded -> mapped to HTTP 429 QUOTA_EXCEEDED
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { status: 'RESOURCE_EXHAUSTED' } }), {
        status: 429,
      })
    );
    const quotaRes = await aiChatPost(
      new NextRequest('http://localhost/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Gemini-Api-Key': userSecret,
        },
        body: JSON.stringify({ message: 'Can I afford a ₹5,000 trip?' }),
      })
    );
    expect(quotaRes.status).toBe(429);
    expect(await quotaRes.json()).toMatchObject({ code: 'QUOTA_EXCEEDED' });
  });

  it('persists unlimited user-scoped conversations, auto-titles from prompts, renames safely, deletes cleanly, and isolates users', () => {
    const map = new Map<string, string>();
    const fakeStorage: AiConversationStorageLike = {
      getItem: (k) => map.get(k) ?? null,
      setItem: (k, v) => {
        map.set(k, v);
      },
      removeItem: (k) => {
        map.delete(k);
      },
    };

    // 1. Create and persist 18 conversations (verifies unlimited saved conversations with recent-first ordering)
    let list: AiConversation[] = [];
    for (let i = 1; i <= 18; i++) {
      const iso = `2026-11-${String(i).padStart(2, '0')}T10:00:00.000Z`;
      list = upsertConversationMessages({
        userId: 'user-a',
        conversations: list,
        conversationId: `conv-${i}`,
        messages: [
          {
            id: `m-${i}`,
            role: 'user',
            content: `Monthly review #${i}: how much did I spend on groceries and bills?`,
            createdAt: iso,
          },
        ],
        nowIso: iso,
      });
    }

    expect(list).toHaveLength(18);
    expect(list[0].id).toBe('conv-18');
    expect(list[17].id).toBe('conv-1');
    expect(list[0].title).toBe(
      deriveConversationTitleFromPrompt(
        'Monthly review #18: how much did I spend on groceries and bills?'
      )
    );

    saveUserAiConversations('user-a', list, 'conv-12', fakeStorage);

    // Reload for user-a restores all 18 conversations and active conversation ID
    const reloaded = loadUserAiConversations('user-a', fakeStorage);
    expect(reloaded.conversations).toHaveLength(18);
    expect(reloaded.activeConversationId).toBe('conv-12');

    // Continuing an older conversation ('conv-3') bumps it to the top (most recent)
    const continued = upsertConversationMessages({
      userId: 'user-a',
      conversations: reloaded.conversations,
      conversationId: 'conv-3',
      messages: [
        ...reloaded.conversations.find((c) => c.id === 'conv-3')!.messages,
        {
          id: 'm-3-reply',
          role: 'assistant',
          content: 'You spent ₹4,200 on groceries.',
          createdAt: '2026-11-29T12:00:00.000Z',
        },
      ],
      nowIso: '2026-11-29T12:00:00.000Z',
    });
    expect(continued[0].id).toBe('conv-3');

    // 2. Rename rejects empty/whitespace titles, applies custom title, and preserves custom title on future messages
    const invalidRename = renameConversationInList({
      conversations: continued,
      conversationId: 'conv-3',
      newTitle: '    ',
    });
    expect(invalidRename.ok).toBe(false);

    const validRename = renameConversationInList({
      conversations: continued,
      conversationId: 'conv-3',
      newTitle: '  Q4 Grocery Deep Dive  ',
      nowIso: '2026-11-29T12:05:00.000Z',
    });
    expect(validRename.ok).toBe(true);
    expect(validRename.conversations[0].title).toBe('Q4 Grocery Deep Dive');
    expect(validRename.conversations[0].isCustomTitle).toBe(true);

    const afterFollowUp = upsertConversationMessages({
      userId: 'user-a',
      conversations: validRename.conversations,
      conversationId: 'conv-3',
      messages: [
        ...validRename.conversations[0].messages,
        {
          id: 'm-3-next',
          role: 'user',
          content: 'What about dining out?',
          createdAt: '2026-11-29T12:10:00.000Z',
        },
      ],
      nowIso: '2026-11-29T12:10:00.000Z',
    });
    expect(afterFollowUp[0].title).toBe('Q4 Grocery Deep Dive');

    // 3. Delete active conversation falls back to most recent remaining; deleting non-active preserves active
    const deletedNonActive = deleteConversationFromList({
      conversations: afterFollowUp,
      conversationId: 'conv-1',
      currentActiveId: 'conv-3',
    });
    expect(deletedNonActive.conversations).toHaveLength(17);
    expect(deletedNonActive.nextActiveId).toBe('conv-3');

    const deletedActive = deleteConversationFromList({
      conversations: deletedNonActive.conversations,
      conversationId: 'conv-3',
      currentActiveId: 'conv-3',
    });
    expect(deletedActive.conversations).toHaveLength(16);
    expect(deletedActive.nextActiveId).toBe('conv-18');

    // Deleting the sole remaining conversation returns nextActiveId = null (fresh blank chat state)
    const blank = createBlankConversation('user-a', '2026-11-29T13:00:00.000Z');
    const deletedLast = deleteConversationFromList({
      conversations: [blank],
      conversationId: blank.id,
      currentActiveId: blank.id,
    });
    expect(deletedLast.conversations).toHaveLength(0);
    expect(deletedLast.nextActiveId).toBeNull();

    // 4. Strict user isolation: User B sees zero conversations from User A (even if foreign userId record is injected)
    expect(loadUserAiConversations('user-b', fakeStorage).conversations).toHaveLength(0);
    fakeStorage.setItem(
      getAiConversationsStorageKey('user-b'),
      JSON.stringify([afterFollowUp[0]]) // belongs to user-a
    );
    expect(loadUserAiConversations('user-b', fakeStorage).conversations).toHaveLength(0);
  });

  it('computes mobile virtual keyboard state accurately across Brave Android, iOS Safari, Android dismiss chevron, and desktop', () => {
    // 1. Desktop window resize never triggers virtual keyboard docking
    expect(
      computeMobileKeyboardState({
        isMobileViewport: false,
        isEditableFocused: true,
        baselineHeight: 900,
        layoutInnerHeight: 600,
        visualViewportHeight: 600,
        visualViewportOffsetTop: 0,
      }).isKeyboardOpen
    ).toBe(false);

    // 2. Brave Android with hidden 54px bottom toolbar (layoutInnerHeight=506, visualViewportHeight=560)
    const braveOpen = computeMobileKeyboardState({
      isMobileViewport: true,
      isEditableFocused: true,
      baselineHeight: 858,
      layoutInnerHeight: 506,
      visualViewportHeight: 560,
      visualViewportOffsetTop: 0,
    });
    expect(braveOpen.isKeyboardOpen).toBe(true);
    expect(braveOpen.visualBottomPx).toBe(560);

    // 3. iOS Safari where layoutInnerHeight stays 844 while visualViewport shrinks to 508
    const iosOpen = computeMobileKeyboardState({
      isMobileViewport: true,
      isEditableFocused: true,
      baselineHeight: 844,
      layoutInnerHeight: 844,
      visualViewportHeight: 508,
      visualViewportOffsetTop: 24,
    });
    expect(iosOpen.isKeyboardOpen).toBe(true);
    expect(iosOpen.visualBottomPx).toBe(532);

    // 4. Android system chevron dismisses keyboard while textarea remains focused -> resets to closed
    const androidChevronDismiss = computeMobileKeyboardState({
      isMobileViewport: true,
      isEditableFocused: true,
      baselineHeight: 858,
      layoutInnerHeight: 858,
      visualViewportHeight: 858,
      visualViewportOffsetTop: 0,
    });
    expect(androidChevronDismiss.isKeyboardOpen).toBe(false);
  });

  it('excludes thought parts, joins multi-part candidate text, configures generous maxOutputTokens/thinkingConfig, and handles MAX_TOKENS', async () => {
    // 1. Serverless maxDuration & upstream fetch timeout meet long-response budgets
    expect(aiChatMaxDuration).toBe(60);
    expect(GEMINI_CHAT_MAX_OUTPUT_TOKENS).toBeGreaterThanOrEqual(4096);
    expect(GEMINI_CHAT_TIMEOUT_MS).toBeGreaterThanOrEqual(45_000);

    // 2. Multi-part candidate extraction filters out thought:true parts and joins all visible text parts
    const extracted = extractGeminiCandidateText({
      candidates: [
        {
          finishReason: 'STOP',
          content: {
            parts: [
              { thought: true, text: 'Internal scratchpad calculating totals...' },
              { text: 'Here is your monthly summary:\n' },
              { thought: true, text: 'Double checking savings rate...' },
              { text: '- **Total Spent:** ₹12,400\n- **Savings Rate:** 42%' },
            ],
          },
        },
      ],
    });
    expect(extracted.finishReason).toBe('STOP');
    expect(extracted.text).not.toContain('Internal scratchpad');
    expect(extracted.text).not.toContain('Double checking');
    expect(extracted.text).toBe(
      'Here is your monthly summary:\n- **Total Spent:** ₹12,400\n- **Savings Rate:** 42%'
    );

    // 3. Default chat payload includes generous maxOutputTokens + controlled thinkingBudget
    const payload = buildGeminiChatRequestBody({
      systemPrompt: 'System prompt',
      turns: [{ role: 'user', text: 'Analyze my budget' }],
    });
    expect(payload.generationConfig).toMatchObject({
      maxOutputTokens: GEMINI_CHAT_MAX_OUTPUT_TOKENS,
      thinkingConfig: { thinkingBudget: GEMINI_CHAT_THINKING_BUDGET },
    });

    // 4. Model rejecting thinkingConfig with HTTP 400 retries cleanly without thinkingConfig
    const retryFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              status: 'INVALID_ARGUMENT',
              message: 'Unknown name "thinkingConfig" in generation_config',
            },
          }),
          { status: 400 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: { parts: [{ text: 'Complete budget plan without thinkingConfig.' }] },
              },
            ],
          }),
          { status: 200 }
        )
      );

    const retryRes = await callGeminiChatWithFallback({
      apiKey: 'AQ.TestKey',
      systemPrompt: 'Advisor',
      turns: [{ role: 'user', text: 'Make a budget plan' }],
      models: ['gemini-3.1-flash-lite'],
      fetchImpl: retryFetch as unknown as typeof fetch,
    });

    expect(retryRes.ok).toBe(true);
    expect(retryRes.replyText).toBe('Complete budget plan without thinkingConfig.');
    expect(retryRes.wasTruncated).toBe(false);
    expect(retryFetch).toHaveBeenCalledTimes(2);
    const firstBody = JSON.parse(String(retryFetch.mock.calls[0][1]?.body));
    const secondBody = JSON.parse(String(retryFetch.mock.calls[1][1]?.body));
    expect(firstBody.generationConfig.thinkingConfig).toEqual({
      thinkingBudget: GEMINI_CHAT_THINKING_BUDGET,
    });
    expect(secondBody.generationConfig.thinkingConfig).toBeUndefined();

    // 5. finishReason === MAX_TOKENS triggers automatic seamless continuation
    const continueFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'MAX_TOKENS',
                content: {
                  parts: [
                    { thought: true, text: 'Planning detailed breakdown...' },
                    { text: 'Step 1: Allocate ₹15,000 for rent and bills.' },
                  ],
                },
              },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'STOP',
                content: {
                  parts: [{ text: 'Step 2: Save ₹10,000 toward your emergency fund.' }],
                },
              },
            ],
          }),
          { status: 200 }
        )
      );

    const contRes = await callGeminiChatWithFallback({
      apiKey: 'AQ.TestKey',
      systemPrompt: 'Advisor',
      turns: [{ role: 'user', text: 'Give me a detailed plan' }],
      models: ['gemini-2.5-flash'],
      fetchImpl: continueFetch as unknown as typeof fetch,
    });

    expect(contRes.ok).toBe(true);
    expect(contRes.wasTruncated).toBe(false);
    expect(contRes.finishReason).toBe('STOP');
    expect(contRes.replyText).toContain('Step 1: Allocate ₹15,000');
    expect(contRes.replyText).toContain('Step 2: Save ₹10,000');
    expect(contRes.replyText).not.toContain('Planning detailed breakdown');

    // 6. If continuation STILL hits MAX_TOKENS, preserves combined text and surfaces wasTruncated: true
    const doubleMaxFetch = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'MAX_TOKENS',
                content: { parts: [{ text: 'Part 1 of very long answer.' }] },
              },
            ],
          }),
          { status: 200 }
        )
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [
              {
                finishReason: 'MAX_TOKENS',
                content: { parts: [{ text: 'Part 2 still hitting limit' }] },
              },
            ],
          }),
          { status: 200 }
        )
      );

    const truncatedRes = await callGeminiChatWithFallback({
      apiKey: 'AQ.TestKey',
      systemPrompt: 'Advisor',
      turns: [{ role: 'user', text: 'Exhaustive breakdown' }],
      models: ['gemini-2.5-flash'],
      fetchImpl: doubleMaxFetch as unknown as typeof fetch,
    });

    expect(truncatedRes.ok).toBe(true);
    expect(truncatedRes.wasTruncated).toBe(true);
    expect(truncatedRes.finishReason).toBe('MAX_TOKENS');
    expect(truncatedRes.replyText).toContain('Part 1 of very long answer.');
    expect(truncatedRes.replyText).toContain('Part 2 still hitting limit');
  });
});
