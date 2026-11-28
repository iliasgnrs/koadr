#!/usr/bin/env node
//
// Writes the shared DeepSeek key onto every provisioned innovation account.
//
//   API_KEY_ENCRYPTION_SECRET=... SUPABASE_DB_URL=... npx tsx scripts/seed-deepseek-keys.mjs
//
// (tsx, because the crypto module below is TypeScript.)
//
// Kept apart from supabase/seed_innovation_accounts.sql because the key must be
// encrypted by app/lib/.server/crypto.ts — the exact code that decrypts it. The
// script imports that module rather than re-implementing AES-256-GCM, so the
// stored bytes cannot drift from what the app expects. It also loads .env, so
// the usual local setup needs nothing beyond the key itself.

import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import dotenv from 'dotenv';
import { Client } from 'pg';

/*
 * `KOADR_APP_ROOT` overrides the repo layout for images that copy sources into a
 * subdirectory (the production Dockerfile puts them in /app/app).
 */
const root = process.env.KOADR_APP_ROOT ?? resolve(dirname(fileURLToPath(import.meta.url)), '..');

dotenv.config({ path: resolve(root, '.env'), quiet: true });

const key = process.env.DEEPSEEK_API_KEY;
const accountPattern = 'innovation%@gnrs.gr';

if (!key) {
  console.error('DEEPSEEK_API_KEY is not set');
  process.exit(1);
}

if (!process.env.API_KEY_ENCRYPTION_SECRET) {
  console.error('API_KEY_ENCRYPTION_SECRET is not set (it must match the running koadr-web)');
  process.exit(1);
}

/*
 * Dynamic import, not a static one: crypto.ts reads API_KEY_ENCRYPTION_SECRET
 * when it encrypts, and .env has to be loaded before the module graph is pulled
 * in. The extension is required because Node runs this file as plain ESM.
 */
const { encryptSecret, keyHint } = await import(resolve(root, 'app/lib/.server/crypto.ts'));

const connectionString = process.env.SUPABASE_DB_URL;

if (!connectionString) {
  console.error('SUPABASE_DB_URL is not set');
  process.exit(1);
}

const client = new Client({ connectionString });
await client.connect();

try {
  const { rows } = await client.query(
    `select p.id
       from public.profiles p
       join auth.users u on u.id = p.id
      where u.email like $1
      order by u.email`,
    [accountPattern],
  );

  if (rows.length === 0) {
    console.error('No provisioned accounts found — run supabase/seed_innovation_accounts.sql first');
    process.exitCode = 1;
  }

  for (const { id } of rows) {
    // Fresh IV per row: the column pair must be unique, and re-using an IV across
    // rows would leak that they hold the same plaintext.
    const encrypted = encryptSecret(key);

    await client.query(
      `insert into public.api_keys
         (profile_id, provider, ciphertext, iv, auth_tag, key_version, hint, updated_at)
       values ($1, 'Deepseek', $2, $3, $4, $5, $6, now())
       on conflict (profile_id, provider) do update
         set ciphertext = excluded.ciphertext,
             iv = excluded.iv,
             auth_tag = excluded.auth_tag,
             key_version = excluded.key_version,
             hint = excluded.hint,
             updated_at = now()`,
      [id, encrypted.ciphertext, encrypted.iv, encrypted.authTag, encrypted.keyVersion, keyHint(key)],
    );
  }

  console.log(`DeepSeek key written for ${rows.length} account(s)`);
} finally {
  await client.end();
}
