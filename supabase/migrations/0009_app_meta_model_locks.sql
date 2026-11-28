-- 0009_app_meta_model_locks.sql
--
-- Per-account provisioning data that must not be writable by the browser.
--
-- `user_settings.provider_settings` is re-pushed from device state, so anything
-- a client can remove from its copy is gone on the next write. The pinned model
-- is therefore also recorded here:
--
--   profile_settings.model_locks   { "<provider name>": "<model name>" }
--
-- /api/settings/model-lock returns the lock state for one provider (never a
-- key), and the chat picker renders read-only when it is set.
--
-- Same locks as api_keys: RLS with no policy and no grants for any PostgREST
-- role, so only the server (direct Postgres) can read it.
--
-- Idempotent: safe to re-run.

begin;

create table if not exists public.app_meta (
  profile_id uuid primary key references public.profiles (id) on delete cascade,
  profile_settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

comment on table public.app_meta is 'Provisioned, client-immutable account facts (model locks). Server-only.';

drop trigger if exists app_meta_set_updated_at on public.app_meta;
create trigger app_meta_set_updated_at
  before update on public.app_meta
  for each row execute function public.set_updated_at();

alter table public.app_meta enable row level security;

revoke all on public.app_meta from anon, authenticated, service_role;

notify pgrst, 'reload schema';

commit;
