-- seed_innovation_accounts.sql
--
-- Provisions the seven innovation accounts, each pinned to DeepSeek V4 Flash
-- with one shared DeepSeek key.
--
-- Run it against the live database as the superuser. The local Supabase stack
-- publishes no host port, so this goes over the VPS tunnel (see
-- docs/koadr/deploy-vps.md):
--
--   psql "$SUPABASE_DB_URL" -f supabase/seed_innovation_accounts.sql
--
-- Then write the DeepSeek key (this script cannot: see the note further down):
--
--   API_KEY_ENCRYPTION_SECRET=... node scripts/seed-deepseek-keys.mjs
--
-- Both read their input from the environment. Never commit the key or the
-- encryption secret; the key ends up encrypted in public.api_keys, exactly as if
-- it had been pasted into the app.
--
-- Idempotent: re-running resets each password and provider selection instead of
-- failing on the unique email. Passwords match the account numbers
-- (innovation1 -> 1innovation, ... innovation7 -> 7innovation).
--
-- The accounts are also marked as onboarded: the welcome flow's provider step is
-- already done here, so the first sign-in lands in the chat.

\set ON_ERROR_STOP on

begin;

-- GoTrue authenticates with bcrypt. pgcrypto ships with the Supabase image; this
-- is a no-op if it is already installed.
create extension if not exists pgcrypto;

/*
 * Seed the auth.users rows first: the existing on_auth_user_created trigger then
 * creates the matching public.profiles rows (username = email local-part).
 *
 * `auth.identities` is required: GoTrue's password sign-in joins it, and a user
 * without an email identity can authenticate but has no way to send mail (reset
 * links, etc.). `provider_id` is the new NOT NULL column; `id` must be unique
 * across providers, hence the email in it.
 */
with accounts(email, pass) as (
  values
    ('innovation1@gnrs.gr', '1innovation'),
    ('innovation2@gnrs.gr', '2innovation'),
    ('innovation3@gnrs.gr', '3innovation'),
    ('innovation4@gnrs.gr', '4innovation'),
    ('innovation5@gnrs.gr', '5innovation'),
    ('innovation6@gnrs.gr', '6innovation'),
    ('innovation7@gnrs.gr', '7innovation')
),
upserted as (
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, created_at, updated_at,
    raw_app_meta_data, raw_user_meta_data,
    confirmation_token, recovery_token, email_change_token_new, email_change
  )
  select
    '00000000-0000-0000-0000-000000000000',
    gen_random_uuid(),
    'authenticated',
    'authenticated',
    a.email,
    crypt(a.pass, gen_salt('bf')),
    now(), now(), now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{}'::jsonb,
    '', '', '', ''
  from accounts a
  -- `users_email_partial_key` is a partial unique index, so the predicate is part
  -- of the conflict target; the inserted rows default to is_sso_user = false.
  on conflict (email) where is_sso_user = false do update
    set encrypted_password = excluded.encrypted_password,
        email_confirmed_at = coalesce(auth.users.email_confirmed_at, now()),
        updated_at = now()
  returning id
),
-- ON CONFLICT DO UPDATE writes every row on a re-run, so these are all seven.
seeded as (
  select count(*) as n from upserted
)
select (select n from seeded) as accounts_upserted \gset

/*
 * Identities must be a plain statement, not a data-modifying CTE: Postgres only
 * runs a CTE whose rows are consumed, and an identity insert whose result nobody
 * reads is silently skipped. That leaves accounts that can reset a password but
 * whose mail flows have no identity row to hang off.
 */

insert into auth.identities (provider_id, user_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
select
  u.id::text,
  u.id,
  'email',
  jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
  now(), now(), now()
from auth.users u
where u.email like 'innovation%@gnrs.gr'
on conflict (provider_id, provider) do nothing;

-- A password sign-in joins identities, so a missing row is a broken account.
do $$
begin
  if (
    select count(*)
      from auth.identities i
      join auth.users u on u.id = i.user_id
     where u.email like 'innovation%@gnrs.gr'
       and i.provider = 'email'
  ) <> 7 then
    raise exception 'Expected 7 email identities, found %', (
      select count(*)
        from auth.identities i
        join auth.users u on u.id = i.user_id
       where u.email like 'innovation%@gnrs.gr'
         and i.provider = 'email'
    );
  end if;
end;
$$;

/*
 * A profile row exists for every account by now (the signup trigger seeded it).
 * user_settings does not: the app creates that row on the first onboarding save,
 * so it is upserted here rather than assumed.
 */
insert into public.user_settings (profile_id)
select p.id
  from public.profiles p
  join auth.users u on u.id = p.id
 where u.email like 'innovation%@gnrs.gr'
on conflict (profile_id) do nothing;

-- Mark onboarding done so these users land straight in the chat.
update public.profiles p
   set onboarding_completed_at = coalesce(p.onboarding_completed_at, now()),
       updated_at = now()
  from auth.users u
 where u.id = p.id
   and u.email in (
     'innovation1@gnrs.gr', 'innovation2@gnrs.gr', 'innovation3@gnrs.gr',
     'innovation4@gnrs.gr', 'innovation5@gnrs.gr', 'innovation6@gnrs.gr',
     'innovation7@gnrs.gr'
   );

/*
 * The DeepSeek key is NOT inserted here.
 *
 * It has to land in public.api_keys in the exact shape app/lib/.server/crypto.ts
 * produces (AES-256-GCM, ciphertext / 12-byte IV / 16-byte tag in separate
 * columns). Doing that from SQL would need a second, hand-written crypto
 * implementation, and the database image has no Node runtime to borrow. Both are
 * how a key ends up stored but unreadable, which only shows up later as "Missing
 * API key" on a user's first prompt.
 *
 * So the key is written right after this script by scripts/seed-deepseek-keys.mjs,
 * which imports app/lib/.server/crypto.ts itself. Run it with the same two
 * secrets; it is listed in the header above.
 */

-- Verify every account exists before reporting success.
do $$
begin
  if (select count(*) from auth.users u where u.email like 'innovation%@gnrs.gr') <> 7 then
    raise exception 'Expected 7 innovation accounts, found %', (select count(*) from auth.users u where u.email like 'innovation%@gnrs.gr');
  end if;
end;
$$;

-- Pin the provider: enabled only for DeepSeek, V4 Flash selected. A written
-- provider map disables anything it does not list, which is what makes DeepSeek
-- the only choice in onboarding and in the chat picker.
update public.user_settings s
   set provider_settings = jsonb_build_object(
         'Deepseek',
         jsonb_build_object(
           'settings',
           jsonb_build_object('enabled', true, 'selectedModel', 'deepseek-v4-flash')
         )
       ),
       updated_at = now()
  from auth.users u
 where u.id = s.profile_id
   and u.email like 'innovation%@gnrs.gr';

/*
 * Record the pin server-side too. The account copy above configures the provider
 * on load, but a device re-pushes that map from its own state; app_meta survives
 * that, and /api/settings/model-lock uses it to keep the chat picker read-only.
 */
insert into public.app_meta (profile_id, profile_settings, updated_at)
select p.id, jsonb_build_object('model_locks', jsonb_build_object('Deepseek', 'deepseek-v4-flash')), now()
  from public.profiles p
  join auth.users u on u.id = p.id
 where u.email like 'innovation%@gnrs.gr'
on conflict (profile_id) do update
  set profile_settings = excluded.profile_settings,
      updated_at = now();

commit;

select
  u.email,
  u.email_confirmed_at is not null as confirmed,
  p.username,
  exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email') as has_identity,
  exists (select 1 from public.api_keys k where k.profile_id = p.id and k.provider = 'Deepseek') as has_key,
  s.provider_settings -> 'Deepseek' -> 'settings' as deepseek_settings,
  m.profile_settings -> 'model_locks' as model_locks
from auth.users u
join public.profiles p on p.id = u.id
join public.user_settings s on s.profile_id = u.id
left join public.app_meta m on m.profile_id = u.id
where u.email like 'innovation%@gnrs.gr'
order by u.email;
