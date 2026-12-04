import { MockLanguageModelV4 } from 'ai/test';
import { describe, expect, it } from 'vitest';
import { streamText } from './stream-text';

/*
 * The split layout exists so DeepSeek can reuse its prefix cache across turns:
 * a cache key is written only at a turn boundary, and one inside the system
 * block is rewritten every turn. A failing run must not change the request the
 * provider receives.
 */
describe('cache-friendly system prompt layout', () => {
  it('sends the stable rules as a system message so a later turn can cache them', async () => {
    const model = new MockLanguageModelV4({
      doStream: async () => ({
        stream: new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'stream-start', warnings: [] });
            controller.enqueue({ type: 'text-start', id: 'text' });
            controller.enqueue({ type: 'text-delta', id: 'text', delta: 'ok' });
            controller.enqueue({ type: 'text-end', id: 'text' });
            controller.enqueue({
              type: 'finish',
              finishReason: { unified: 'stop', raw: 'stop' },
              usage: {
                inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                outputTokens: { total: 1, text: 1, reasoning: 0 },
              },
            });
            controller.close();
          },
        }),
      }),
    });

    /*
     * The provider is bypassed with a pre-built model instance (resolving
     * "Anthropic" would need an API key here), and the SDK's UI-message
     * conversion is skipped because the prompt is what this test asserts.
     */
    const result = await streamText({
      messages: [],
      model: 'claude-3-5-sonnet-latest',
      options: { model, messages: [{ role: 'user', content: 'Change the heading' }] } as never,
      chatMode: 'build',
    });

    // Consume the stream: the SDK only calls the model once the result is read.
    const stream = result.stream.getReader();

    while (!(await stream.read()).done) {
      // drain
    }

    const call = model.doStreamCalls[0] as never as { prompt: Array<{ role: string; content?: unknown }> };
    const prompt = call.prompt;
    const systemBlocks = prompt.filter((message) => message.role === 'system');

    expect(systemBlocks.length).toBeGreaterThan(0);
    expect(systemBlocks.some((block) => String(block.content).includes('<project_rules>'))).toBe(true);
  });
});
