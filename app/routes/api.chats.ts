import type { ActionFunctionArgs, LoaderFunctionArgs } from 'react-router';
import { findChatSaveProblems } from '~/lib/.server/chat-guards';
import {
  ChatOwnershipError,
  deleteChat,
  getChatSnapshot,
  listChats,
  setChatSnapshot,
  upsertChat,
  type StoredChat,
} from '~/lib/.server/chats';
import { requireApiUser } from '~/lib/auth-guard';

/*
 * Chat history for the signed-in account.
 *
 * The profile id always comes from the session; nothing here trusts a body field
 * for ownership, and the RLS policies would reject it anyway.
 */

const MAX_MESSAGES = 2000;

function fail(message: string, status = 400) {
  return Response.json({ ok: false, error: message }, { status });
}

export async function loader({ context, request }: LoaderFunctionArgs) {
  const user = requireApiUser(context);

  /*
   * `?snapshot=<chatId>` reads one chat's project snapshot (files at save time),
   * which used to be a localStorage key. Kept on the same route so the client
   * has a single history endpoint.
   */
  const snapshotId = new URL(request.url).searchParams.get('snapshot');

  if (snapshotId) {
    try {
      return Response.json({ ok: true, snapshot: await getChatSnapshot(user.id, snapshotId) });
    } catch (error) {
      return fail(error instanceof Error ? error.message : 'Could not load snapshot', 500);
    }
  }

  try {
    return Response.json({ ok: true, chats: await listChats(user.id) });
  } catch (error) {
    return fail(error instanceof Error ? error.message : 'Could not load chats', 500);
  }
}

export async function action({ context, request }: ActionFunctionArgs) {
  const user = requireApiUser(context);

  let body: { chat?: StoredChat; id?: string };

  /*
   * Clone: React Router consumes the original body before the action runs. Same
   * trap that broke /api/auth in Slice 1 — see api.auth.spec.ts.
   */
  try {
    body = (await request.clone().json()) as typeof body;
  } catch {
    return fail('Invalid request body');
  }

  try {
    if (request.method === 'DELETE') {
      if (typeof body.id !== 'string' || !body.id) {
        return fail('Chat id is required');
      }

      await deleteChat(user.id, body.id);

      return Response.json({ ok: true });
    }

    const chat = body.chat;

    if (!chat || typeof chat.id !== 'string' || !chat.id) {
      return fail('Chat with an id is required');
    }

    /*
     * A snapshot-only write (`{ id, snapshot }`) updates an existing chat's files
     * and carries no messages; requiring them here made every project snapshot
     * fail with a 400, so a second device had the conversation but no project.
     */
    const snapshotChat = chat as StoredChat & { snapshot?: unknown };
    const snapshotOnly = chat.messages === undefined && snapshotChat.snapshot !== undefined;

    if (snapshotOnly) {
      if (Object.keys(chat).some((field) => field !== 'id' && field !== 'snapshot')) {
        return fail('A snapshot-only write may carry only id and snapshot');
      }

      await setChatSnapshot(user.id, chat.id, snapshotChat.snapshot);

      return Response.json({ ok: true });
    }

    if (!Array.isArray(chat.messages)) {
      return fail('messages must be an array');
    }

    if (chat.messages.length > MAX_MESSAGES) {
      /*
       * A single chat with more messages than this is a client bug, and accepting
       * it would mean one huge insert holding a connection.
       */
      return fail(`A chat may hold at most ${MAX_MESSAGES} messages`);
    }

    /*
     * A save that would lose a field or a message is rejected, not trimmed: the
     * account copy must match the browser, or history silently diverges.
     */
    const problems = findChatSaveProblems(chat as unknown as Record<string, unknown>);

    if (problems.length > 0) {
      console.error(`Chat ${chat.id} rejected: ${problems.map((p) => `${p.field} (${p.reason})`).join(', ')}`);

      return fail(`Chat has unstorable fields: ${problems.map((p) => p.field).join(', ')}`, 422);
    }

    const { snapshot, ...rest } = chat as StoredChat & { snapshot?: unknown };

    await upsertChat(user.id, { ...rest, messages: chat.messages });
    await setChatSnapshot(user.id, chat.id, snapshot);

    return Response.json({ ok: true });
  } catch (error) {
    if (error instanceof ChatOwnershipError) {
      return fail('That chat id belongs to another account', 409);
    }

    console.error(`Chat ${request.method} failed`);

    return fail(error instanceof Error ? error.message : 'Could not save chat', 500);
  }
}
