import { describe, expect, it } from 'vitest';
import {
  applyProviderSettings,
  DEFAULT_INTERFACE_OPTIONS,
  INVALID_PROVIDER_SETTINGS,
  isKnownTheme,
  isStoredTheme,
  normaliseInterfaceOptions,
  normaliseProviderSettings,
  resolveSettings,
  type InterfaceOptions,
} from './settings-sync';

const local = {
  theme: 'light' as const,
  interfaceOptions: { ...DEFAULT_INTERFACE_OPTIONS, compactMode: true } as InterfaceOptions,
};

describe('normaliseInterfaceOptions', () => {
  it('returns defaults for junk', () => {
    expect(normaliseInterfaceOptions(null)).toEqual(DEFAULT_INTERFACE_OPTIONS);
    expect(normaliseInterfaceOptions('nope')).toEqual(DEFAULT_INTERFACE_OPTIONS);
  });

  it('keeps valid values and fills only the gaps', () => {
    const result = normaliseInterfaceOptions({ accentIntensity: 80, cornerRadius: 'sharp' });

    expect(result.accentIntensity).toBe(80);
    expect(result.cornerRadius).toBe('sharp');

    // Untouched fields still get their defaults.
    expect(result.compactMode).toBe(false);
    expect(result.animatedTransitions).toBe(true);
  });

  it('rejects an unknown corner radius without discarding the rest', () => {
    const result = normaliseInterfaceOptions({ cornerRadius: 'roundish', compactMode: true });

    expect(result.cornerRadius).toBe('soft');
    expect(result.compactMode).toBe(true);
  });
});

describe('isKnownTheme', () => {
  it('accepts only the two modes the app renders', () => {
    expect(isKnownTheme('dark')).toBe(true);
    expect(isKnownTheme('light')).toBe(true);
    expect(isKnownTheme('dark-halloween-harvest')).toBe(false);
    expect(isKnownTheme(null)).toBe(false);
    expect(isKnownTheme(42)).toBe(false);
  });
});

describe('isStoredTheme', () => {
  it('accepts any stored theme string so legacy palettes can be migrated', () => {
    expect(isStoredTheme('dark')).toBe(true);
    expect(isStoredTheme('dark-halloween-harvest')).toBe(true);
    expect(isStoredTheme('')).toBe(false);
    expect(isStoredTheme(null)).toBe(false);
  });
});

describe('resolveSettings', () => {
  it('pushes local settings when the server has no row', () => {
    expect(resolveSettings(local, null)).toEqual({ action: 'push-local' });
    expect(resolveSettings(local, { theme: null, interfaceOptions: null, updated_at: null })).toEqual({
      action: 'push-local',
    });
  });

  it('applies the server copy when it exists', () => {
    const result = resolveSettings(local, {
      theme: 'dark-ocean-depths',
      interfaceOptions: { ...DEFAULT_INTERFACE_OPTIONS, accentIntensity: 90, cornerRadius: 'round' },
      updated_at: '2026-11-06T00:00:00Z',
    });

    expect(result.action).toBe('apply-remote');

    if (result.action === 'apply-remote') {
      // Legacy palette ids are migrated to their mode on the way in.
      expect(result.settings.theme).toBe('dark');
      expect(result.settings.interfaceOptions.accentIntensity).toBe(90);
    }
  });

  it('migrates an unknown stored theme instead of blanking the UI', () => {
    const result = resolveSettings(local, {
      theme: 'dark-removed-theme',
      interfaceOptions: null,
      updated_at: '2026-11-06T00:00:00Z',
    });

    expect(result.action).toBe('apply-remote');

    if (result.action === 'apply-remote') {
      // Keeping the mode avoids flashing a light UI at a dark-theme user.
      expect(result.settings.theme).toBe('dark');
      expect(result.settings.interfaceOptions).toEqual(local.interfaceOptions);
    }
  });
});

describe('normaliseProviderSettings', () => {
  it('returns undefined when nothing was sent, so the column is left alone', () => {
    expect(normaliseProviderSettings(undefined)).toBeUndefined();
  });

  it('rejects payloads that are not a provider map', () => {
    expect(normaliseProviderSettings(null)).toBe(INVALID_PROVIDER_SETTINGS);
    expect(normaliseProviderSettings(['a'])).toBe(INVALID_PROVIDER_SETTINGS);
    expect(normaliseProviderSettings({ 'bad name!': { settings: { enabled: true } } })).toBe(INVALID_PROVIDER_SETTINGS);
  });

  it('keeps only the synced fields and drops runtime-only data', () => {
    const result = normaliseProviderSettings({
      OpenAI: { settings: { enabled: true, baseUrl: 'https://x.test', models: ['a'], selectedModel: 'gpt-4o' } },
      Anthropic: { settings: { enabled: false } },
    });

    expect(result).toEqual({
      OpenAI: { settings: { enabled: true, baseUrl: 'https://x.test', selectedModel: 'gpt-4o' } },
      Anthropic: { settings: { enabled: false } },
    });
  });

  it('drops entries with nothing usable left', () => {
    expect(normaliseProviderSettings({ Groq: { settings: { models: ['x'] } } })).toEqual({});
  });

  it('keeps a locked model so a pinned provider survives the round trip', () => {
    expect(
      normaliseProviderSettings({
        Deepseek: { settings: { enabled: true, selectedModel: 'deepseek-v4-flash', lockedModel: true } },
      }),
    ).toEqual({
      Deepseek: { settings: { enabled: true, selectedModel: 'deepseek-v4-flash', lockedModel: true } },
    });
  });

  it('cannot page the pinned DeepSeek provider out of the provider limit', () => {
    // Every filler sorts before `Deepseek`, so a plain slice would drop the pin.
    const filler = Object.fromEntries(
      Array.from({ length: 100 }, (_, index) => [`A${index}`, { settings: { enabled: true } }]),
    );
    const result = normaliseProviderSettings({
      ...filler,
      Deepseek: { settings: { enabled: true, selectedModel: 'deepseek-v4-flash' } },
    }) as Record<string, unknown>;

    expect(result.Deepseek).toEqual({ settings: { enabled: true, selectedModel: 'deepseek-v4-flash' } });
  });
});

describe('applyProviderSettings', () => {
  const store = () => ({
    OpenRouter: { settings: { enabled: true } },
    Anthropic: { settings: { enabled: true } },
    OpenAI: { settings: { enabled: true } },
    Google: { settings: { enabled: true } },
    Deepseek: { settings: { enabled: false } },
  });

  it('disables defaults the account does not list', () => {
    const next = applyProviderSettings(store(), { Deepseek: { settings: { enabled: true } } });

    expect(Object.keys(next).filter((name) => next[name].settings.enabled)).toEqual(['Deepseek']);
  });

  it('leaves the defaults alone when the account never saved a choice', () => {
    const next = applyProviderSettings(store(), {});

    expect(next.OpenRouter.settings.enabled).toBe(true);
    expect(next.Deepseek.settings.enabled).toBe(false);
  });

  it('keeps a provider the account explicitly disabled', () => {
    const next = applyProviderSettings(store(), { OpenRouter: { settings: { enabled: false } } });

    expect(next.OpenRouter.settings.enabled).toBe(false);
  });
});
