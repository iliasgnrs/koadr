import { describe, expect, it } from 'vitest';
import { findChatSaveProblems } from './chat-guards';

const message = (id: string, role = 'user') => ({ id, role, parts: [{ type: 'text', text: 'hi' }] });

describe('chat save guards', () => {
  it('accepts what the browser actually sends', () => {
    expect(
      findChatSaveProblems({
        id: '3',
        urlId: 'feature-page',
        description: 'Build a page',
        messages: [message('a'), message('b', 'assistant')],
        timestamp: '2026-12-04T20:00:00.000Z',
        metadata: { gitUrl: '' },
        snapshot: { chatIndex: 'a', files: {} },
      }),
    ).toEqual([]);
  });

  it('rejects a chat that would silently lose data', () => {
    expect(
      findChatSaveProblems({ id: '3', messages: [message('a'), message('a'), { role: 'user' }], files: {} }),
    ).toEqual([
      { field: 'files', reason: 'unknown field' },
      { field: 'messages[1].id', reason: 'duplicate message id' },
      { field: 'messages[2].id', reason: 'missing message id' },
    ]);
  });

  it('accepts a snapshot-only write', () => {
    expect(findChatSaveProblems({ id: '3', snapshot: { chatIndex: 'a', files: {} } })).toEqual([]);
  });
});
