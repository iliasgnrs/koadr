import { createDeepSeek } from '@ai-sdk/deepseek';
import type { LanguageModel } from 'ai';
import { BaseProvider } from '~/lib/modules/llm/base-provider';
import type { ModelInfo } from '~/lib/modules/llm/types';
import type { IProviderSetting } from '~/types/model';

export default class DeepseekProvider extends BaseProvider {
  name = 'Deepseek';
  getApiKeyLink = 'https://platform.deepseek.com/apiKeys';

  config = {
    apiTokenKey: 'DEEPSEEK_API_KEY',
  };

  /**
   * V4-generation ids (and the `deepseek-flash`/`deepseek-pro` aliases) run in
   * thinking mode by default, where the API answers 400 for a forced tool_choice.
   * Legacy v3 ids accept it.
   */
  supportsToolChoice = (model: string) => !this.isThinkingModel(model);

  /*
   * V4 reports a 384k output ceiling, but that is a maximum, not a sensible
   * per-response default: a long plain reasoning answer then has to be re-parsed
   * chunk by chunk (jsonrepair) inside the Workers CPU budget. Keep the effective
   * default at 32k.
   */
  getCompletionTokenLimitHint = () => 32_000;

  /** The SDK enables thinking mode for V4 models by default. */
  isThinkingModel = (model: string) => DeepseekProvider.isThinkingModelName(model);

  static isThinkingModelName(model: string) {
    return model.includes('deepseek-v4') || model.startsWith('deepseek-flash') || model.startsWith('deepseek-pro');
  }

  /**
   * Thinking is billed as output tokens on every step, and build turns are
   * tool-driven rather than reasoning-driven, so the chat call turns it off.
   */
  static thinkingDisabledProviderOptions(
    model: string,
  ): Record<string, { thinking: { type: 'disabled' } }> | undefined {
    return DeepseekProvider.isThinkingModelName(model) ? { deepseek: { thinking: { type: 'disabled' } } } : undefined;
  }

  staticModels: ModelInfo[] = [
    {
      name: 'deepseek-v4-pro',
      label: 'DeepSeek V4 Pro',
      provider: 'Deepseek',
      maxTokenAllowed: 1000000,
      maxCompletionTokens: 384000,
    },
    {
      name: 'deepseek-v4-flash',
      label: 'DeepSeek V4 Flash',
      provider: 'Deepseek',
      maxTokenAllowed: 1000000,
      maxCompletionTokens: 384000,
    },
    {
      name: 'deepseek-coder',
      label: 'Deepseek-Coder',
      provider: 'Deepseek',
      maxTokenAllowed: 8000,
      maxCompletionTokens: 8192,
    },
    {
      name: 'deepseek-chat',
      label: 'Deepseek-Chat',
      provider: 'Deepseek',
      maxTokenAllowed: 8000,
      maxCompletionTokens: 8192,
    },
    {
      name: 'deepseek-reasoner',
      label: 'Deepseek-Reasoner',
      provider: 'Deepseek',
      maxTokenAllowed: 8000,
      maxCompletionTokens: 8192,
    },
    {
      name: 'deepseek-v3.2',
      label: 'DeepSeek V3.2 (Coding + Tool Use)',
      provider: 'Deepseek',
      maxTokenAllowed: 64000,
      maxCompletionTokens: 8192,
    },
    {
      name: 'deepseek-v3.2-speciale',
      label: 'DeepSeek V3.2 Speciale (High-Compute)',
      provider: 'Deepseek',
      maxTokenAllowed: 64000,
      maxCompletionTokens: 8192,
    },
  ];

  async getDynamicModels(
    apiKeys?: Record<string, string>,
    settings?: IProviderSetting,
    serverEnv?: Record<string, string>,
  ): Promise<ModelInfo[]> {
    const { apiKey } = this.getProviderBaseUrlAndKey({
      apiKeys,
      providerSettings: settings,
      serverEnv: serverEnv as any,
      defaultBaseUrlKey: '',
      defaultApiTokenKey: 'DEEPSEEK_API_KEY',
    });

    if (!apiKey) {
      return [];
    }

    try {
      const response = await fetch('https://api.deepseek.com/models', {
        headers: {
          Authorization: `Bearer ${apiKey}`,
        },
        signal: this.createTimeoutSignal(5000),
      });

      if (!response.ok) {
        console.error(`DeepSeek API error: ${response.statusText}`);
        return [];
      }

      const data = (await response.json()) as any;
      const staticModelIds = this.staticModels.map((m) => m.name);

      // Filter out models we already have in staticModels
      const dynamicModels =
        data.data
          ?.filter((model: any) => !staticModelIds.includes(model.id))
          .map((m: any) => ({
            name: m.id,
            label: `${m.id} (Dynamic)`,
            provider: this.name,
            maxTokenAllowed: m.id?.startsWith('deepseek-v4') ? 1000000 : 64000,
            maxCompletionTokens: m.id?.startsWith('deepseek-v4') ? 384000 : 8192,
          })) || [];

      return dynamicModels;
    } catch (error) {
      console.error(`Failed to fetch DeepSeek models:`, error);
      return [];
    }
  }

  getModelInstance(options: {
    model: string;
    serverEnv: Env;
    apiKeys?: Record<string, string>;
    providerSettings?: Record<string, IProviderSetting>;
  }): LanguageModel {
    const { model, serverEnv, apiKeys, providerSettings } = options;

    const { apiKey } = this.getProviderBaseUrlAndKey({
      apiKeys,
      providerSettings: providerSettings?.[this.name],
      serverEnv: serverEnv as any,
      defaultBaseUrlKey: '',
      defaultApiTokenKey: 'DEEPSEEK_API_KEY',
    });

    if (!apiKey) {
      throw new Error(`Missing API key for ${this.name} provider`);
    }

    const deepseek = createDeepSeek({
      apiKey,
    });

    /*
     * v4's callable took a second settings argument and supported
     * `simulateStreaming`. Both are gone in v3: the callable is 1-arg and
     * `simulateStreaming` no longer exists in the package at all, so the
     * commented-out flag was permanently dead rather than merely disabled.
     */
    return deepseek.chat(model);
  }
}
