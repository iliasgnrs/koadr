import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveChatNow } from './remote-chats';

const chat = (id: string) => ({
  id,
  urlId: id,
  description: 'Build a page',
  timestamp: new Date().toISOString(),
  messages: [{ id: `${id}-m1`, role: 'user' as const, parts: [{ type: 'text' as const, text: 'hi' }] }],
});

describe('chat saves report what actually happened', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('posts immediately and reports success', async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });

    await expect(saveChatNow(chat('3'))).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/chats');
  });

  it('reports an id owned by another account as a conflict', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 409 });

    await expect(saveChatNow(chat('1'))).resolves.toBe('conflict');
  });

  it('reports a server failure instead of swallowing it', async () => {
    fetchMock.mockResolvedValue({ ok: false, status: 500 });

    await expect(saveChatNow(chat('4'))).resolves.toBe('failed');
  });

  it('reports a network failure', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));

    await expect(saveChatNow(chat('5'))).resolves.toBe('failed');
  });
});
