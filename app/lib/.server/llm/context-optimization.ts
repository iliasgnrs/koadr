import { isReasoningModel } from './constants';
import DeepseekProvider from '~/lib/modules/llm/providers/deepseek';

/** Native agents read files through tools; summaries would add calls and replace their exact tool history. */
export function shouldOptimizeRequestContext({
  enabled,
  agentLoopEnabled,
  isInitialTemplateRequest,
  hasFiles,
}: {
  enabled: boolean | undefined;
  agentLoopEnabled: boolean;
  isInitialTemplateRequest: boolean;
  hasFiles: boolean;
}): boolean {
  return Boolean(enabled && hasFiles && !agentLoopEnabled && !isInitialTemplateRequest);
}

/**
 * DeepSeek only writes a cache key at a turn boundary, so a key inside the
 * system block is rewritten every turn. OpenAI-compatible providers read
 * several system messages; OpenAI and reasoning models (including DeepSeek's
 * default thinking mode) do not, and agent state is threaded into the
 * instructions anyway.
 */
export function shouldSplitSystemMessages({
  chatMode,
  hasAgentStepState,
  hasVolatilePrompt,
  modelName,
  providerName,
}: {
  chatMode: 'discuss' | 'build' | undefined;
  hasAgentStepState: boolean;
  hasVolatilePrompt: boolean;
  modelName: string;
  providerName: string;
}): boolean {
  return (
    chatMode === 'build' &&
    !hasAgentStepState &&
    !hasVolatilePrompt &&
    !isReasoningModel(modelName) &&
    !DeepseekProvider.isThinkingModelName(modelName) &&
    providerName !== 'OpenAI'
  );
}
