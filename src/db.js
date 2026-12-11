// Turso (libSQL) storage. Tables are prefixed smm_ so this app can share the
// shop's free Turso database safely, or point DATABASE_URL at its own free DB.
import { createClient } from '@libsql/client';

const url = process.env.DATABASE_URL;
const authToken = process.env.DATABASE_AUTH_TOKEN;
if (!url) console.warn('[db] DATABASE_URL not set — using local file DB (dev only)');
export const db = createClient(url ? { url, authToken } : { url: 'file:local.db' });

export async function initDb() {
  await db.batch([
    `CREATE TABLE IF NOT EXISTS smm_settings (
       key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS smm_accounts (
       platform TEXT PRIMARY KEY,          -- facebook | instagram | youtube | tiktok
       display_name TEXT, external_id TEXT,
       credentials TEXT,                    -- AES-256-GCM encrypted JSON
       status TEXT NOT NULL DEFAULT 'disconnected',
       meta TEXT,                           -- JSON (non-secret)
       updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS smm_posts (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       caption TEXT NOT NULL DEFAULT '',
       title TEXT NOT NULL DEFAULT '',
       media_type TEXT NOT NULL DEFAULT 'none',  -- video | image | none
       media_url TEXT, media_key TEXT, media_name TEXT,
       status TEXT NOT NULL DEFAULT 'scheduled', -- scheduled | publishing | published | partial | failed | draft
       scheduled_at TEXT NOT NULL,
       created_at TEXT NOT NULL, updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS smm_targets (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       post_id INTEGER NOT NULL REFERENCES smm_posts(id),
       platform TEXT NOT NULL,
       status TEXT NOT NULL DEFAULT 'pending',   -- pending | publishing | published | failed
       external_id TEXT, external_url TEXT, error TEXT,
       attempts INTEGER NOT NULL DEFAULT 0,
       next_attempt_at TEXT,
       published_at TEXT, updated_at TEXT NOT NULL,
       UNIQUE(post_id, platform))`,
  ], 'write');
}

const now = () => new Date().toISOString();

export async function getSetting(key) {
  const r = await db.execute({ sql: 'SELECT value FROM smm_settings WHERE key = ?', args: [key] });
  return r.rows[0]?.value ?? null;
}
export async function setSetting(key, value) {
  await db.execute({
    sql: `INSERT INTO smm_settings(key, value, updated_at) VALUES(?,?,?)
          ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
    args: [key, value, now()],
  });
}
export async function deleteSetting(key) {
  await db.execute({ sql: 'DELETE FROM smm_settings WHERE key = ?', args: [key] });
}

export async function getAccount(platform) {
  const r = await db.execute({ sql: 'SELECT * FROM smm_accounts WHERE platform = ?', args: [platform] });
  return r.rows[0] ?? null;
}
export async function listAccounts() {
  const r = await db.execute('SELECT platform, display_name, external_id, status, meta, updated_at FROM smm_accounts');
  return r.rows;
}
export async function saveAccount(platform, { displayName, externalId, credentials, status, meta }) {
  await db.execute({
    sql: `INSERT INTO smm_accounts(platform, display_name, external_id, credentials, status, meta, updated_at)
          VALUES(?,?,?,?,?,?,?)
          ON CONFLICT(platform) DO UPDATE SET display_name=excluded.display_name,
            external_id=excluded.external_id, credentials=excluded.credentials,
            status=excluded.status, meta=excluded.meta, updated_at=excluded.updated_at`,
    args: [platform, displayName ?? null, externalId ?? null, credentials ?? null,
           status ?? 'connected', meta ? JSON.stringify(meta) : null, now()],
  });
}
export async function disconnectAccount(platform) {
  await db.execute({
    sql: `UPDATE smm_accounts SET credentials=NULL, status='disconnected', updated_at=? WHERE platform=?`,
    args: [now(), platform],
  });
}
