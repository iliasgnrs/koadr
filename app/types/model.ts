import type { ModelInfo } from '~/lib/modules/llm/types';

export type ProviderInfo = {
  staticModels: ModelInfo[];
  name: string;
  getDynamicModels?: (
    providerName: string,
    apiKeys?: Record<string, string>,
    providerSettings?: IProviderSetting,
    serverEnv?: Record<string, string>,
  ) => Promise<ModelInfo[]>;
  getApiKeyLink?: string;
  labelForGetApiKey?: string;
  icon?: string;
};

export interface IProviderSetting {
  enabled?: boolean;
  baseUrl?: string;
  OPENAI_LIKE_API_MODELS?: string;

  /** Last model picked for this provider; synced so a second device matches. */
  selectedModel?: string;

  /** The account pins `selectedModel`: re-applied on load and not changeable in the UI. */
  lockedModel?: boolean;
}

export type IProviderConfig = ProviderInfo & {
  settings: IProviderSetting;
};
