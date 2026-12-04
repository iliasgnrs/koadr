import type { UIMessage } from 'ai';

/*
 * Client-side chat history over the account API.
 *
 * IndexedDB stays the local cache so a reload is instant and works offline; the
 * server is the durable copy that makes history follow the user. Every write goes
 * out immediately, one at a time per chat: a browser-only copy is not history, so
 * a rejected or dropped account write must never pass silently.
 */

export interface RemoteChat {
  id: string;
  urlId?: string;
  description?: string;
  messages: UIMessage[];
  timestamp: string;
  metadata?: Record<string, unknown>;
}

/**
 * Persist a chat to the account now.
 *
 * Resolves to `undefined` when the account has it, or to the reason it does not:
 * `conflict` means the id belongs to another account (chat ids are per-browser
 * counters, so "1" is taken), anything else is a transient failure. The caller
 * decides what to do, because showing a chat as saved when the account never got
 * it is what made history disappear between devices.
 */
export type ChatSaveFailure = 'conflict' | 'failed';

export async function saveChatNow(chat: RemoteChat): Promise<ChatSaveFailure | undefined> {
  try {
    const response = await fetch('/api/chats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat }),
      credentials: 'same-origin',
    });

    if (response.ok) {
      return undefined;
    }

    console.error(`Chat ${chat.id} was not saved to the account (HTTP ${response.status})`);

    return response.status === 409 ? 'conflict' : 'failed';
  } catch {
    console.error(`Chat ${chat.id} was not saved to the account (network error)`);

    return 'failed';
  }
}

export async function fetchRemoteChats(): Promise<RemoteChat[] | null> {
  try {
    const response = await fetch('/api/chats', { credentials: 'same-origin' });

    if (!response.ok) {
      return null;
    }

    const data = (await response.json()) as { chats?: RemoteChat[] };

    return data.chats ?? [];
  } catch {
    return null;
  }
}

export async function deleteRemoteChat(id: string): Promise<boolean> {
  try {
    const response = await fetch('/api/chats', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
      credentials: 'same-origin',
    });

    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Fetch a single chat by id, for cache misses.
 *
 * Returns the same shape IndexedDB stores, so the caller can repopulate the local
 * cache and every downstream read keeps working unchanged.
 */
export async function fetchRemoteChat(id: string): Promise<RemoteChat | null> {
  const chats = await fetchRemoteChats();

  if (!chats) {
    return null;
  }

  return chats.find((chat) => chat.id === id || chat.urlId === id) ?? null;
}

/**
 * Write a chat fetched from the account into the local IndexedDB cache.
 *
 * Mirrors the record shape `setMessages` writes, so a hydrated chat is
 * indistinguishable from one created on this browser.
 */
export async function writeRemoteChatLocally(database: IDBDatabase, chat: RemoteChat): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const transaction = database.transaction('chats', 'readwrite');
    const store = transaction.objectStore('chats');

    store.put({
      id: chat.id,
      messages: chat.messages,
      urlId: chat.urlId,
      description: chat.description,
      timestamp: chat.timestamp,
      metadata: chat.metadata,
    });

    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

/** Save the chat's project snapshot; it follows the account like history does. */
export async function pushChatSnapshot(chatId: string, snapshot: unknown): Promise<void> {
  try {
    const response = await fetch('/api/chats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat: { id: chatId, snapshot } }),
      credentials: 'same-origin',
    });

    if (!response.ok) {
      console.error(`Snapshot for chat ${chatId} was not saved to the account (HTTP ${response.status})`);
    }
  } catch {
    // Offline: the IndexedDB copy still has it for this browser.
  }
}

/**
 * Read the account's snapshot for a chat.
 *
 * Returns `undefined` when the account has none, so the caller can fall back to
 * its cached copy.
 */
export async function fetchChatSnapshot(chatId: string): Promise<unknown | undefined> {
  try {
    const response = await fetch(`/api/chats?snapshot=${encodeURIComponent(chatId)}`, { credentials: 'same-origin' });

    if (!response.ok) {
      return undefined;
    }

    const data = (await response.json()) as { snapshot?: unknown };

    return data.snapshot ?? undefined;
  } catch {
    return undefined;
  }
}
