import { describe, expect, it, vi } from 'vitest';
import { enforcePinnedModel, normaliseLocks, pinnedModel } from './model-locks';

vi.mock('./pg', () => ({
  getPgPool: () => {
    throw new Error('no database in unit tests');
  },
}));

describe('model locks', () => {
  it('keeps only string, non-empty pins from stored settings', () => {
    expect(normaliseLocks({ Deepseek: 'deepseek-v4-flash', Other: 3, Empty: '' })).toEqual({
      Deepseek: 'deepseek-v4-flash',
    });
    expect(normaliseLocks(null)).toEqual({});
    expect(normaliseLocks(['Deepseek'])).toEqual({});
  });

  it('replaces a requested model with the account pin', () => {
    const log = vi.fn();
    const locks = { Deepseek: 'deepseek-v4-flash' };

    expect(enforcePinnedModel(locks, 'Deepseek', 'deepseek-v4-pro', log)).toBe('deepseek-v4-flash');
    expect(log).toHaveBeenCalledOnce();
    expect(log.mock.calls[0][0]).toContain('deepseek-v4-pro');
  });

  it('leaves the pin alone when it already matches, and other providers untouched', () => {
    const log = vi.fn();
    const locks = { Deepseek: 'deepseek-v4-flash' };

    expect(enforcePinnedModel(locks, 'Deepseek', 'deepseek-v4-flash', log)).toBe('deepseek-v4-flash');
    expect(enforcePinnedModel(locks, 'Anthropic', 'claude-3-5-sonnet-latest', log)).toBe('claude-3-5-sonnet-latest');
    expect(log).not.toHaveBeenCalled();
    expect(pinnedModel(locks, 'Deepseek')).toBe('deepseek-v4-flash');
  });
});

describe('model lock storage failures', () => {
  it('answers with no locks when the gateway table or database is unavailable', async () => {
    const { getModelLocks } = await import('./model-locks');

    await expect(getModelLocks('00000000-0000-0000-0000-000000000000')).resolves.toEqual({});
  });
});
