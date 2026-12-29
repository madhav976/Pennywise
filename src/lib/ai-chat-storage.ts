import { privateCache } from '@/lib/private-cache';
import { type AiChatMessage } from '@/lib/ai-chat';

export interface AiConversation {
  id: string;
  userId: string;
  title: string;
  isCustomTitle?: boolean;
  messages: AiChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export interface AiConversationStorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
  removeItem: (key: string) => void;
}

export const DEFAULT_NEW_CONVERSATION_TITLE = 'New conversation';

export function getAiConversationsStorageKey(userId: string): string {
  const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
  if (!cleanUserId) {
    throw new Error('Cannot access AI conversations without a valid userId.');
  }
  return `pennywise_ai_conversations_v1_${cleanUserId}`;
}

export function getActiveAiConversationStorageKey(userId: string): string {
  const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
  if (!cleanUserId) {
    throw new Error('Cannot access active AI conversation without a valid userId.');
  }
  return `pennywise_ai_active_conv_v1_${cleanUserId}`;
}

function resolveStorage(
  storage?: AiConversationStorageLike | null
): AiConversationStorageLike | null {
  if (storage !== undefined) return storage;
  try {
    if (typeof window !== 'undefined') {
      return privateCache;
    }
  } catch {
    // Ignore storage errors
  }
  return null;
}

function makeConversationId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `conv-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
}

/**
 * Generates a concise, readable conversation title from the user's first prompt.
 */
export function deriveConversationTitleFromPrompt(prompt: string): string {
  const singleLine = prompt.replace(/\s+/g, ' ').trim();
  if (!singleLine) return DEFAULT_NEW_CONVERSATION_TITLE;
  if (singleLine.length <= 44) return singleLine;
  return `${singleLine.slice(0, 41).trimEnd()}…`;
}

/**
 * Sorts conversations by `updatedAt` descending (most recently active first).
 */
export function sortConversationsByRecent(
  conversations: ReadonlyArray<AiConversation>
): AiConversation[] {
  return [...conversations].sort((a, b) => {
    if (a.updatedAt !== b.updatedAt) {
      return b.updatedAt.localeCompare(a.updatedAt);
    }
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export function createBlankConversation(
  userId: string,
  nowIso: string = new Date().toISOString()
): AiConversation {
  return {
    id: makeConversationId(),
    userId: userId.trim(),
    title: DEFAULT_NEW_CONVERSATION_TITLE,
    isCustomTitle: false,
    messages: [],
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

/**
 * Loads all saved conversations for `userId` (unlimited count), ordered most recent first.
 * Strictly ignores any malformed or foreign-user records.
 */
export function loadUserAiConversations(
  userId: string,
  storage?: AiConversationStorageLike | null
): {
  conversations: AiConversation[];
  activeConversationId: string | null;
} {
  const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
  const targetStorage = resolveStorage(storage);
  if (!cleanUserId || !targetStorage) {
    return { conversations: [], activeConversationId: null };
  }

  try {
    const raw = targetStorage.getItem(getAiConversationsStorageKey(cleanUserId));
    const savedActiveId = targetStorage.getItem(
      getActiveAiConversationStorageKey(cleanUserId)
    );

    if (!raw) {
      return { conversations: [], activeConversationId: null };
    }

    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return { conversations: [], activeConversationId: null };
    }

    const valid: AiConversation[] = [];
    for (const item of parsed) {
      if (
        !item ||
        typeof item.id !== 'string' ||
        item.userId !== cleanUserId ||
        typeof item.title !== 'string' ||
        !Array.isArray(item.messages)
      ) {
        continue;
      }

      const cleanMessages: AiChatMessage[] = item.messages.filter(
        (m: any) =>
          m &&
          typeof m.id === 'string' &&
          (m.role === 'user' || m.role === 'assistant') &&
          typeof m.content === 'string'
      );

      valid.push({
        id: item.id,
        userId: cleanUserId,
        title: item.title.trim() || DEFAULT_NEW_CONVERSATION_TITLE,
        isCustomTitle: Boolean(item.isCustomTitle),
        messages: cleanMessages,
        createdAt:
          typeof item.createdAt === 'string'
            ? item.createdAt
            : new Date().toISOString(),
        updatedAt:
          typeof item.updatedAt === 'string'
            ? item.updatedAt
            : new Date().toISOString(),
      });
    }

    const ordered = sortConversationsByRecent(valid);
    const activeId =
      savedActiveId && ordered.some((c) => c.id === savedActiveId)
        ? savedActiveId
        : ordered[0]?.id || null;

    return {
      conversations: ordered,
      activeConversationId: activeId,
    };
  } catch {
    return { conversations: [], activeConversationId: null };
  }
}

export function saveUserAiConversations(
  userId: string,
  conversations: ReadonlyArray<AiConversation>,
  activeConversationId: string | null,
  storage?: AiConversationStorageLike | null
): void {
  const cleanUserId = typeof userId === 'string' ? userId.trim() : '';
  const targetStorage = resolveStorage(storage);
  if (!cleanUserId || !targetStorage) return;

  try {
    const ownedOnly = sortConversationsByRecent(
      conversations.filter((c) => c.userId === cleanUserId)
    );
    targetStorage.setItem(
      getAiConversationsStorageKey(cleanUserId),
      JSON.stringify(ownedOnly)
    );

    if (activeConversationId) {
      targetStorage.setItem(
        getActiveAiConversationStorageKey(cleanUserId),
        activeConversationId
      );
    } else {
      targetStorage.removeItem(getActiveAiConversationStorageKey(cleanUserId));
    }
  } catch {
    // Ignore storage quota errors
  }
}

/**
 * Updates messages inside a target conversation (or creates it if `conversationId`
 * is new), auto-titling from the first user prompt unless the user already gave it
 * a custom title.
 */
export function upsertConversationMessages(params: {
  userId: string;
  conversations: ReadonlyArray<AiConversation>;
  conversationId: string;
  messages: AiChatMessage[];
  nowIso?: string;
}): AiConversation[] {
  const {
    userId,
    conversations,
    conversationId,
    messages,
    nowIso = new Date().toISOString(),
  } = params;

  const firstUserMsg = messages.find((m) => m.role === 'user');
  const existing = conversations.find((c) => c.id === conversationId);

  const nextTitle = existing?.isCustomTitle
    ? existing.title
    : firstUserMsg
    ? deriveConversationTitleFromPrompt(firstUserMsg.content)
    : existing?.title || DEFAULT_NEW_CONVERSATION_TITLE;

  const updatedConv: AiConversation = existing
    ? {
        ...existing,
        title: nextTitle,
        messages,
        updatedAt: nowIso,
      }
    : {
        id: conversationId,
        userId: userId.trim(),
        title: nextTitle,
        isCustomTitle: false,
        messages,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

  const others = conversations.filter((c) => c.id !== conversationId);
  return sortConversationsByRecent([updatedConv, ...others]);
}

/**
 * Renames a conversation with non-empty title validation and marks `isCustomTitle = true`.
 */
export function renameConversationInList(params: {
  conversations: ReadonlyArray<AiConversation>;
  conversationId: string;
  newTitle: string;
  nowIso?: string;
}): { ok: boolean; error?: string; conversations: AiConversation[] } {
  const trimmed = typeof params.newTitle === 'string' ? params.newTitle.trim() : '';
  if (!trimmed) {
    return {
      ok: false,
      error: 'Conversation title cannot be empty.',
      conversations: [...params.conversations],
    };
  }

  const cleanTitle = trimmed.slice(0, 80);
  const target = params.conversations.find((c) => c.id === params.conversationId);
  if (!target) {
    return {
      ok: false,
      error: 'Conversation not found.',
      conversations: [...params.conversations],
    };
  }

  const updated = params.conversations.map((c) =>
    c.id === params.conversationId
      ? {
          ...c,
          title: cleanTitle,
          isCustomTitle: true,
          updatedAt: params.nowIso ?? c.updatedAt,
        }
      : c
  );

  return {
    ok: true,
    conversations: sortConversationsByRecent(updated),
  };
}

/**
 * Deletes a conversation and resolves the next active conversation ID cleanly
 * (keeps current active if unaffected, otherwise picks most recent remaining, or `null` for fresh chat).
 */
export function deleteConversationFromList(params: {
  conversations: ReadonlyArray<AiConversation>;
  conversationId: string;
  currentActiveId: string | null;
}): {
  conversations: AiConversation[];
  nextActiveId: string | null;
} {
  const remaining = sortConversationsByRecent(
    params.conversations.filter((c) => c.id !== params.conversationId)
  );

  const nextActiveId =
    params.currentActiveId &&
    params.currentActiveId !== params.conversationId &&
    remaining.some((c) => c.id === params.currentActiveId)
      ? params.currentActiveId
      : remaining[0]?.id || null;

  return {
    conversations: remaining,
    nextActiveId,
  };
}
