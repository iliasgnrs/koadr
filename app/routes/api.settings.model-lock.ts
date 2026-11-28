import type { LoaderFunctionArgs } from 'react-router';
import { getPgPool } from '~/lib/.server/pg';
import { getUser } from '~/lib/auth-guard';

/*
 * Answers the one question the browser needs about a pinned model: "is this
 * account locked to this model?" The account keeps the lock in
 * `user_settings.provider_settings`, but that copy is re-pushed from device
 * state, so the locks also live in `app_meta.model_locks` — written only by the
 * provisioning script and read only here, never by a client role.
 *
 * Provider keys stay write-only: this returns no keys, only the lock state.
 */

interface ModelLock {
  provider: string;
  model: string;
}

function parseLocks(value: unknown): ModelLock[] {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return [];
  }

  return Object.entries(value as Record<string, unknown>).flatMap(([provider, model]) => {
    return typeof model === 'string' && model ? [{ provider, model }] : [];
  });
}

export async function loader({ context, request }: LoaderFunctionArgs) {
  const user = getUser(context);

  if (!user) {
    return Response.json({ ok: true, locks: [] });
  }

  const provider = new URL(request.url).searchParams.get('provider');

  try {
    const { rows } = await getPgPool().query<{ locks: unknown }>(
      `select profile_settings -> 'model_locks' as locks
         from public.app_meta
        where profile_id = $1`,
      [user.id],
    );

    const locks = parseLocks(rows[0]?.locks);

    if (!provider) {
      return Response.json({ ok: true, locks });
    }

    return Response.json({ ok: true, locked: locks.some((lock) => lock.provider === provider) });
  } catch (error) {
    /*
     * Until the provisioning table exists this is the normal path. Answering
     * "not locked" keeps the picker usable rather than failing the page.
     */
    console.error('Could not read model locks:', error instanceof Error ? error.message : 'unknown error');

    return Response.json({ ok: true, locked: false, locks: [] });
  }
}
