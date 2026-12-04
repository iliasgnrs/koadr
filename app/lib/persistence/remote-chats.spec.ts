import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { queueChatSave } from './remote-chats';

const chat = (id: string, text: string) => ({
  id,
  urlId: id,
  description: 'Build a page',
  timestamp: new Date().toISOString(),
  messages: [{ id: `${id}-${text}`, role: 'user' as const, parts: [{ type: 'text' as const, text }] }],
});

describe('chat saves reach the account without waiting', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('posts immediately instead of leaving the write on a 1.2s timer', async () => {
    await queueChatSave(chat('3', 'first'));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/chats');
  });

  it('collapses writes that overlap the one in flight, keeping the newest last', async () => {
    const first = queueChatSave(chat('4', 'first'));
    const second = queueChatSave(chat('4', 'second'));

    expect(fetchMock).toHaveBeenCalledTimes(1);

    await first;
    await second;

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][1].body)).toContain('second');
  });

  it('reports a rejected save instead of swallowing it', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    fetchMock.mockResolvedValue({ ok: false, status: 500 });

    await queueChatSave(chat('5', 'rejected'));

    expect(error).toHaveBeenCalledWith(expect.stringContaining('HTTP 500'));
    error.mockRestore();
  });
});
