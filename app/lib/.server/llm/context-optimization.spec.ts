import { describe, expect, it } from 'vitest';
import { shouldOptimizeRequestContext, shouldSplitSystemMessages } from './context-optimization';

describe('request context optimization', () => {
  const request = { enabled: true, agentLoopEnabled: false, isInitialTemplateRequest: false, hasFiles: true };

  it('retains native agent tool history without extra summary and selection requests', () => {
    expect(shouldOptimizeRequestContext({ ...request, agentLoopEnabled: true })).toBe(false);
  });

  it('preserves ordinary context optimization when enabled', () => {
    expect(shouldOptimizeRequestContext(request)).toBe(true);
    expect(shouldOptimizeRequestContext({ ...request, enabled: false })).toBe(false);
    expect(shouldOptimizeRequestContext({ ...request, hasFiles: false })).toBe(false);
    expect(shouldOptimizeRequestContext({ ...request, isInitialTemplateRequest: true })).toBe(false);
  });
});

describe('system message split layout', () => {
  const split = {
    chatMode: 'build' as const,
    hasAgentStepState: false,
    hasVolatilePrompt: false,
    modelName: 'claude-3-5-sonnet-latest',
    providerName: 'Anthropic',
  };

  it('splits a plain build turn on a non-reasoning provider', () => {
    expect(shouldSplitSystemMessages(split)).toBe(true);
  });

  it('stays in one system prompt when per-turn state or reasoning models are involved', () => {
    expect(shouldSplitSystemMessages({ ...split, hasVolatilePrompt: true })).toBe(false);
    expect(shouldSplitSystemMessages({ ...split, hasAgentStepState: true })).toBe(false);
    expect(shouldSplitSystemMessages({ ...split, providerName: 'OpenAI', modelName: 'gpt-4o' })).toBe(false);
    expect(shouldSplitSystemMessages({ ...split, modelName: 'o3' })).toBe(false);
    expect(shouldSplitSystemMessages({ ...split, providerName: 'Deepseek', modelName: 'deepseek-flash' })).toBe(false);
    expect(shouldSplitSystemMessages({ ...split, chatMode: 'discuss' })).toBe(false);
  });
});
