import { describe, expect, it } from 'vitest';
import promptLibrary from '~/lib/common/prompt-library?raw';
import projectRules from '~/lib/common/prompts/projectRules?raw';

/*
 * DeepSeek bills a cache hit at 1/50th of a miss, but only for the longest
 * unchanged prefix: a change to an earlier block turns everything after it into
 * a miss. These tests pin the split between the stable blocks (base prompt,
 * workstyle, project rules) and the per-turn blocks (context buffer, summary).
 */
describe('system prompt cache layout', () => {
  it('builds the per-turn context buffer in stream-text, not in a library prompt', () => {
    expect(promptLibrary).not.toMatch(/CONTEXT BUFFER|CHAT SUMMARY/);
  });

  it('keeps the shared rulebook free of per-turn state', () => {
    expect(projectRules).not.toMatch(/CONTEXT BUFFER|CHAT SUMMARY/);
  });
});
