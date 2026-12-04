import { getPgPool } from './pg';

/*
 * Account model pins, read from `app_meta.profile_settings.model_locks`
 * (`{ "<provider name>": "<model name>" }`), which only the provisioning script
 * writes and no client role can read.
 *
 * The browser copy of `selectedModel` is only a default: the requested model
 * travels in the message text, so a client can name any model. The live DeepSeek
 * key is billed for `deepseek-v4-pro` at over four times the Flash rate, which is
 * how a pinned account can still run up a Flash-sized bill — the pin has to be
 * enforced where the request is built, not only in the picker.
 */

export type ModelLocks = Record<string, string>;

export async function getModelLocks(profileId: string): Promise<ModelLocks> {
  try {
    const { rows } = await getPgPool().query<{ locks: unknown }>(
      `select profile_settings -> 'model_locks' as locks
         from public.app_meta
        where profile_id = $1`,
      [profileId],
    );

    return normaliseLocks(rows[0]?.locks);
  } catch (error) {
    // Before migration 0009 this is the normal path; a failed read must not break chat.
    console.error('Could not read model locks:', error instanceof Error ? error.message : 'unknown error');

    return {};
  }
}

export function normaliseLocks(value: unknown): ModelLocks {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }

  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).filter(
      (entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1].length > 0,
    ),
  );
}

/** The model the account pins for this provider, if any. */
export function pinnedModel(locks: ModelLocks, provider: string): string | undefined {
  return locks[provider];
}

/**
 * The model to request: the account pin wins over whatever the message asked
 * for. A replacement is logged, because a silently swapped model is exactly the
 * behaviour that needs to be visible when it surprises someone.
 */
export function enforcePinnedModel(
  locks: ModelLocks,
  provider: string,
  requestedModel: string,
  log: (message: string) => void,
): string {
  const pinned = pinnedModel(locks, provider);

  if (pinned && pinned !== requestedModel) {
    log(`Model "${requestedModel}" replaced by the account pin "${pinned}" for provider "${provider}"`);

    return pinned;
  }

  return requestedModel;
}
