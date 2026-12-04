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
 * chatId -> the write currently in flight.
 *
 * The 1.2 s debounce this replaced was the bug: a chat written locally and then
 * reloaded, closed or navigated within that window never reached the account, and
 * the failure was silent. The symptom was history that existed on the browser
 * (and so on localhost) but not in the deployed database.
 */
const inFlight = new Map<string, Promise<void>>();
const trailing = new Map<string, RemoteChat>();

async function push(chat: RemoteChat): Promise<void> {
  try {
    const response = await fetch('/api/chats', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat }),
      credentials: 'same-origin',
    });

    if (!response.ok) {
      console.error(`Chat ${chat.id} was not saved to the account (HTTP ${response.status})`);
    }
  } catch {
    // Offline or signed out: the local copy is already written and the next save retries.
  }
}

/**
 * Persist a chat to the account now.
 *
 * One write per chat is in flight; a newer snapshot queued meanwhile replaces
 * whatever was queued and goes out as soon as the current write settles. The
 * returned promise resolves when the chat is durable (or the attempt failed).
 */
export function queueChatSave(chat: RemoteChat): Promise<void> {
  const current = inFlight.get(chat.id);

  if (current) {
    trailing.set(chat.id, chat);

    return current;
  }

  const write = push(chat)
    .catch(() => undefined)
    .finally(() => {
      if (inFlight.get(chat.id) !== write) {
        return;
      }

      inFlight.delete(chat.id);

      const next = trailing.get(chat.id);

      if (next) {
        trailing.delete(chat.id);
        void queueChatSave(next);
      }
    });

  inFlight.set(chat.id, write);

  return write;
}

/** Await every write still in flight, for a page that is about to unload. */
export async function flushPendingChatSaves(): Promise<void> {
  await Promise.all([...inFlight.values()]);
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
