/*
 * A chat save must either store everything the browser sent or fail loudly.
 *
 * Silently discarding a field the schema does not know, or dropping a message
 * without an id, makes the account copy quietly different from the one in the
 * browser. That difference is undetectable from the UI, which is how a saved
 * conversation can look present on one machine and missing on another.
 */

/*
 * `profile_id` is listed because ownership is decided by the session, and an
 * older client may still echo the row back. It is never read: upsertChat takes
 * the owner as an argument. Any other unknown field is a client bug.
 */
const KNOWN_CHAT_FIELDS = new Set([
  'id',
  'urlId',
  'description',
  'messages',
  'timestamp',
  'metadata',
  'snapshot',
  'profile_id',
]);

export interface ChatSaveProblem {
  field: string;
  reason: string;
}

export function findChatSaveProblems(chat: Record<string, unknown>): ChatSaveProblem[] {
  const problems: ChatSaveProblem[] = [];

  for (const field of Object.keys(chat)) {
    if (!KNOWN_CHAT_FIELDS.has(field)) {
      problems.push({ field, reason: 'unknown field' });
    }
  }

  /*
   * A snapshot-only write (`{ id, snapshot }`) carries no messages: it updates the
   * project files of a chat that already exists, so only the field list applies.
   */
  if (!Array.isArray(chat.messages)) {
    return problems;
  }

  const seen = new Set<string>();

  chat.messages.forEach((message, index) => {
    if (!message || typeof message !== 'object') {
      problems.push({ field: `messages[${index}]`, reason: 'not an object' });
      return;
    }

    const { id, role } = message as { id?: unknown; role?: unknown };

    if (typeof id !== 'string' || id.length === 0) {
      problems.push({ field: `messages[${index}].id`, reason: 'missing message id' });
    } else if (seen.has(id)) {
      problems.push({ field: `messages[${index}].id`, reason: 'duplicate message id' });
    } else {
      seen.add(id);
    }

    if (typeof role !== 'string' || role.length === 0) {
      problems.push({ field: `messages[${index}].role`, reason: 'missing role' });
    }
  });

  return problems;
}
