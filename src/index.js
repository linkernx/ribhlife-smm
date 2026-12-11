// RibhLife Social Media Manager — single-user dashboard to post/schedule
// Reels/Shorts/images to Facebook Page, Instagram, YouTube Shorts, TikTok.
// Free-tier design: Render/Vercel host + Turso DB + R2/B2 direct uploads.
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  db, initDb, getSetting, setSetting, getAccount, listAccounts,
  saveAccount, disconnectAccount,
} from './db.js';
import { encryptJSON, decryptJSON, hashPassword, verifyPassword, makeSession, verifySession, randomToken } from './crypto.js';
import { PUBLISHERS, verifyFacebook, metaExchange, youtubeExchange, tiktokExchange } from './connectors.js';
import { getStorageConfig, presignUpload } from './storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '1h' }));

const PLATFORMS = ['facebook', 'instagram', 'youtube', 'tiktok'];
const nowISO = () => new Date().toISOString();

// ---------- auth ----------
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function requireAuth(req, res, next) {
  if (verifySession(parseCookies(req).smm_session)) return next();
  return res.status(401).json({ error: 'Login required' });
}
function setSessionCookie(res) {
  res.setHeader('Set-Cookie',
    `smm_session=${makeSession()}; HttpOnly; Path=/; Max-Age=${30 * 24 * 3600}; SameSite=Lax; Secure`);
}

app.get('/api/health', (req, res) => res.json({ ok: true, app: 'ribhlife-smm', time: nowISO() }));

app.get('/api/auth/state', async (req, res) => {
  const hash = await getSetting('admin_password_hash');
  res.json({ setupNeeded: !hash, loggedIn: verifySession(parseCookies(req).smm_session) });
});

// First run only: Huzaif opens the app first and creates his password.
app.post('/api/auth/setup', async (req, res) => {
  const existing = await getSetting('admin_password_hash');
  if (existing) return res.status(400).json({ error: 'Password already set — please log in' });
  const { password } = req.body || {};
  if (!password || password.length < 8) return res.status(400).json({ error: 'Password must be at least 8 characters' });
  await setSetting('admin_password_hash', hashPassword(password));
  setSessionCookie(res);
  res.json({ ok: true });
});

app.post('/api/auth/login', async (req, res) => {
  const hash = await getSetting('admin_password_hash');
  if (!hash) return res.status(400).json({ error: 'Setup needed first' });
  if (!verifyPassword(req.body?.password || '', hash)) return res.status(401).json({ error: 'Wrong password' });
  setSessionCookie(res);
  res.json({ ok: true });
});

app.post('/api/auth/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'smm_session=; HttpOnly; Path=/; Max-Age=0; SameSite=Lax; Secure');
  res.json({ ok: true });
});

app.post('/api/auth/change-password', requireAuth, async (req, res) => {
  const hash = await getSetting('admin_password_hash');
  if (!verifyPassword(req.body?.current || '', hash)) return res.status(401).json({ error: 'Current password is wrong' });
  if (!req.body?.next || req.body.next.length < 8) return res.status(400).json({ error: 'New password must be at least 8 characters' });
  await setSetting('admin_password_hash', hashPassword(req.body.next));
  res.json({ ok: true });
});

// ---------- dashboard / posts ----------
app.get('/api/dashboard', requireAuth, async (req, res) => {
  const counts = await db.execute(
    `SELECT status, COUNT(*) AS n FROM smm_posts GROUP BY status`);
  const upcoming = await db.execute(
    `SELECT * FROM smm_posts WHERE status IN ('scheduled','publishing')
     ORDER BY scheduled_at ASC LIMIT 10`);
  const recent = await db.execute(
    `SELECT * FROM smm_posts WHERE status IN ('published','partial','failed')
     ORDER BY updated_at DESC LIMIT 10`);
  const accounts = await listAccounts();
  res.json({
    counts: Object.fromEntries(counts.rows.map((r) => [r.status, Number(r.n)])),
    upcoming: await withTargets(upcoming.rows),
    recent: await withTargets(recent.rows),
    accounts,
    storageConnected: !!(await getStorageConfig()),
  });
});

async function withTargets(posts) {
  if (!posts.length) return [];
  const ids = posts.map((p) => Number(p.id));
  const r = await db.execute({
    sql: `SELECT * FROM smm_targets WHERE post_id IN (${ids.map(() => '?').join(',')}) ORDER BY id`,
    args: ids,
  });
  const byPost = {};
  for (const t of r.rows) (byPost[t.post_id] ||= []).push(t);
  return posts.map((p) => ({ ...p, targets: byPost[p.id] || [] }));
}

app.get('/api/posts', requireAuth, async (req, res) => {
  const { view = 'queue' } = req.query;
  let sql;
  if (view === 'history') {
    sql = `SELECT * FROM smm_posts WHERE status IN ('published','partial','failed') ORDER BY updated_at DESC LIMIT 100`;
  } else if (view === 'calendar') {
    sql = `SELECT * FROM smm_posts ORDER BY scheduled_at ASC LIMIT 300`;
  } else {
    sql = `SELECT * FROM smm_posts WHERE status IN ('scheduled','publishing','draft') ORDER BY scheduled_at ASC LIMIT 100`;
  }
  const r = await db.execute(sql);
  res.json({ posts: await withTargets(r.rows) });
});

app.post('/api/posts', requireAuth, async (req, res) => {
  const { caption = '', title = '', mediaType = 'none', mediaUrl = null, mediaKey = null,
          mediaName = null, platforms = [], scheduledAt = null } = req.body || {};
  const chosen = platforms.filter((p) => PLATFORMS.includes(p));
  if (!chosen.length) return res.status(400).json({ error: 'Pick at least one platform' });
  if (!caption.trim() && mediaType === 'none') return res.status(400).json({ error: 'Write a caption or add media' });
  const when = scheduledAt ? new Date(scheduledAt) : new Date();
  if (Number.isNaN(when.getTime())) return res.status(400).json({ error: 'Invalid date/time' });
  const ins = await db.execute({
    sql: `INSERT INTO smm_posts(caption, title, media_type, media_url, media_key, media_name, status, scheduled_at, created_at, updated_at)
          VALUES(?,?,?,?,?,?,'scheduled',?,?,?)`,
    args: [caption, title, mediaType, mediaUrl, mediaKey, mediaName, when.toISOString(), nowISO(), nowISO()],
  });
  const postId = Number(ins.lastInsertRowid);
  for (const platform of chosen) {
    await db.execute({
      sql: `INSERT INTO smm_targets(post_id, platform, status, updated_at) VALUES(?,?,'pending',?)`,
      args: [postId, platform, nowISO()],
    });
  }
  // If it is due now, publish immediately (still through the scheduler path).
  if (when.getTime() <= Date.now() + 5000) runScheduler().catch((e) => console.error('[scheduler]', e.message));
  res.json({ ok: true, id: postId });
});

app.delete('/api/posts/:id', requireAuth, async (req, res) => {
  const r = await db.execute({ sql: 'SELECT status FROM smm_posts WHERE id = ?', args: [req.params.id] });
  if (!r.rows[0]) return res.status(404).json({ error: 'Post not found' });
  if (r.rows[0].status === 'publishing') return res.status(400).json({ error: 'Post is publishing right now' });
  await db.execute({ sql: 'DELETE FROM smm_targets WHERE post_id = ?', args: [req.params.id] });
  await db.execute({ sql: 'DELETE FROM smm_posts WHERE id = ?', args: [req.params.id] });
  res.json({ ok: true });
});

app.post('/api/posts/:id/retry', requireAuth, async (req, res) => {
  await db.execute({
    sql: `UPDATE smm_targets SET status='pending', error=NULL, attempts=0, next_attempt_at=NULL, updated_at=?
          WHERE post_id=? AND status='failed'`,
    args: [nowISO(), req.params.id],
  });
  await db.execute({
    sql: `UPDATE smm_posts SET status='scheduled', scheduled_at=?, updated_at=? WHERE id=?`,
    args: [nowISO(), nowISO(), req.params.id],
  });
  runScheduler().catch((e) => console.error('[scheduler]', e.message));
  res.json({ ok: true });
});

// ---------- media upload (direct to free storage) ----------
app.post('/api/media/presign', requireAuth, async (req, res) => {
  try {
    const { filename, contentType } = req.body || {};
    if (!filename) return res.status(400).json({ error: 'filename required' });
    res.json(await presignUpload({ filename, contentType }));
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ---------- accounts & settings ----------
app.get('/api/accounts', requireAuth, async (req, res) => {
  const accounts = await listAccounts();
  const byPlatform = Object.fromEntries(accounts.map((a) => [a.platform, a]));
  const appCreds = {};
  for (const key of ['meta_app', 'google_app', 'tiktok_app']) {
    appCreds[key] = !!(await getSetting(key));
  }
  res.json({
    platforms: PLATFORMS.map((p) => byPlatform[p] || { platform: p, status: 'disconnected' }),
    appCreds,
    storageConnected: !!(await getStorageConfig()),
    tiktokAudited: (await getSetting('tiktok_audited')) === '1',
  });
});

app.post('/api/accounts/:platform/disconnect', requireAuth, async (req, res) => {
  await disconnectAccount(req.params.platform);
  res.json({ ok: true });
});

// Manual Facebook connect: paste a long-lived Page token.
app.post('/api/accounts/facebook/manual', requireAuth, async (req, res) => {
  try {
    const { pageId = '1529900133537521', pageToken } = req.body || {};
    if (!pageToken) return res.status(400).json({ error: 'Page token required' });
    const info = await verifyFacebook(pageId, pageToken);
    await saveAccount('facebook', {
      displayName: info.name, externalId: String(pageId),
      credentials: encryptJSON({ pageId: String(pageId), pageToken }),
      meta: { igId: info.igId },
    });
    if (info.igId) {
      await saveAccount('instagram', {
        displayName: '@ribhlife', externalId: String(info.igId),
        credentials: encryptJSON({ igId: String(info.igId), accessToken: pageToken }),
        meta: { via: 'facebook-page-token' },
      });
    }
    res.json({ ok: true, pageName: info.name, instagramLinked: !!info.igId });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// Save developer-app credentials (encrypted) for OAuth connect flows.
app.post('/api/settings/app-creds', requireAuth, async (req, res) => {
  const { kind, values } = req.body || {};
  const allowed = { meta: 'meta_app', google: 'google_app', tiktok: 'tiktok_app' };
  if (!allowed[kind] || !values) return res.status(400).json({ error: 'Unknown app kind' });
  await setSetting(allowed[kind], encryptJSON(values));
  res.json({ ok: true });
});

app.post('/api/settings/storage', requireAuth, async (req, res) => {
  const { endpoint, region, bucket, accessKeyId, secretAccessKey, publicBaseUrl } = req.body || {};
  if (!endpoint || !bucket || !accessKeyId || !secretAccessKey) {
    return res.status(400).json({ error: 'Endpoint, bucket, access key and secret are required' });
  }
  await setSetting('storage_config', encryptJSON({ endpoint, region: region || 'auto', bucket, accessKeyId, secretAccessKey, publicBaseUrl }));
  res.json({ ok: true });
});

app.post('/api/settings/tiktok-audited', requireAuth, async (req, res) => {
  await setSetting('tiktok_audited', req.body?.audited ? '1' : '0');
  res.json({ ok: true });
});

// ---------- OAuth connect flows ----------
function baseUrl(req) {
  return process.env.APP_BASE_URL || `${req.protocol}://${req.get('host')}`;
}
async function appCreds(key) {
  const raw = await getSetting(key);
  return raw ? decryptJSON(raw) : null;
}

app.get('/auth/meta/start', requireAuth, async (req, res) => {
  const creds = await appCreds('meta_app');
  if (!creds?.appId) return res.status(400).send('Save your Meta App ID/Secret in Settings first.');
  const redirectUri = `${baseUrl(req)}/auth/meta/callback`;
  const scope = 'pages_manage_posts,pages_read_engagement,instagram_basic,instagram_content_publish,business_management';
  res.redirect(`https://www.facebook.com/v21.0/dialog/oauth?client_id=${creds.appId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${scope}&response_type=code`);
});

app.get('/auth/meta/callback', requireAuth, async (req, res) => {
  try {
    const creds = await appCreds('meta_app');
    const result = await metaExchange({
      appId: creds.appId, appSecret: creds.appSecret, code: req.query.code,
      redirectUri: `${baseUrl(req)}/auth/meta/callback`, pageId: '1529900133537521',
    });
    await saveAccount('facebook', {
      displayName: result.pageName, externalId: String(result.pageId),
      credentials: encryptJSON({ pageId: String(result.pageId), pageToken: result.pageToken }),
      meta: { igId: result.igId },
    });
    if (result.igId) {
      await saveAccount('instagram', {
        displayName: '@ribhlife', externalId: String(result.igId),
        credentials: encryptJSON({ igId: String(result.igId), accessToken: result.pageToken }),
        meta: { via: 'meta-oauth' },
      });
    }
    res.redirect('/#accounts?connected=facebook');
  } catch (e) { res.status(400).send(`Facebook connect failed: ${e.message}`); }
});

app.get('/auth/google/start', requireAuth, async (req, res) => {
  const creds = await appCreds('google_app');
  if (!creds?.clientId) return res.status(400).send('Save your Google Client ID/Secret in Settings first.');
  const redirectUri = `${baseUrl(req)}/auth/google/callback`;
  const scope = 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly';
  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?client_id=${creds.clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&response_type=code&scope=${encodeURIComponent(scope)}&access_type=offline&prompt=consent`);
});

app.get('/auth/google/callback', requireAuth, async (req, res) => {
  try {
    const creds = await appCreds('google_app');
    const result = await youtubeExchange({
      clientId: creds.clientId, clientSecret: creds.clientSecret,
      code: req.query.code, redirectUri: `${baseUrl(req)}/auth/google/callback`,
    });
    await saveAccount('youtube', {
      displayName: result.channelName, externalId: result.channelId,
      credentials: encryptJSON({ clientId: creds.clientId, clientSecret: creds.clientSecret, refreshToken: result.refreshToken }),
    });
    res.redirect('/#accounts?connected=youtube');
  } catch (e) { res.status(400).send(`YouTube connect failed: ${e.message}`); }
});

app.get('/auth/tiktok/start', requireAuth, async (req, res) => {
  const creds = await appCreds('tiktok_app');
  if (!creds?.clientKey) return res.status(400).send('Save your TikTok Client Key/Secret in Settings first.');
  const redirectUri = `${baseUrl(req)}/auth/tiktok/callback`;
  const state = randomToken(12);
  res.redirect(`https://www.tiktok.com/v2/auth/authorize/?client_key=${creds.clientKey}&scope=user.info.basic,video.publish,video.upload&response_type=code&redirect_uri=${encodeURIComponent(redirectUri)}&state=${state}`);
});

app.get('/auth/tiktok/callback', requireAuth, async (req, res) => {
  try {
    const creds = await appCreds('tiktok_app');
    const result = await tiktokExchange({
      clientKey: creds.clientKey, clientSecret: creds.clientSecret,
      code: req.query.code, redirectUri: `${baseUrl(req)}/auth/tiktok/callback`,
    });
    await saveAccount('tiktok', {
      displayName: result.username ? `@${result.username}` : result.displayName,
      externalId: result.openId,
      credentials: encryptJSON({ clientKey: creds.clientKey, clientSecret: creds.clientSecret, refreshToken: result.refreshToken, username: result.username }),
    });
    res.redirect('/#accounts?connected=tiktok');
  } catch (e) { res.status(400).send(`TikTok connect failed: ${e.message}`); }
});

// ---------- scheduler ----------
// Runs every minute while the server is awake, plus whenever an external
// free pinger (e.g. cron-job.org) hits /api/cron/tick. Free hosts sleep, so
// the pinger both wakes the app and triggers due posts.
let schedulerRunning = false;
export async function runScheduler() {
  if (schedulerRunning) return { skipped: true };
  schedulerRunning = true;
  let published = 0, failed = 0;
  try {
    const due = await db.execute({
      sql: `SELECT p.*, t.id AS target_id, t.platform, t.attempts
            FROM smm_posts p JOIN smm_targets t ON t.post_id = p.id
            WHERE p.scheduled_at <= ? AND t.status = 'pending'
              AND (t.next_attempt_at IS NULL OR t.next_attempt_at <= ?)
            ORDER BY p.scheduled_at ASC LIMIT 20`,
      args: [nowISO(), nowISO()],
    });
    for (const row of due.rows) {
      await db.execute({
        sql: `UPDATE smm_targets SET status='publishing', updated_at=? WHERE id=? AND status='pending'`,
        args: [nowISO(), row.target_id],
      });
      await db.execute({
        sql: `UPDATE smm_posts SET status='publishing', updated_at=? WHERE id=?`,
        args: [nowISO(), row.id],
      });
      try {
        const account = await getAccount(row.platform);
        const creds = account?.credentials ? decryptJSON(account.credentials) : null;
        if (!creds) throw new Error(`${row.platform} is not connected yet — connect it in Connected Accounts`);
        const opts = row.platform === 'tiktok'
          ? { audited: (await getSetting('tiktok_audited')) === '1' } : {};
        const result = await PUBLISHERS[row.platform](creds, row, opts);
        await db.execute({
          sql: `UPDATE smm_targets SET status='published', external_id=?, external_url=?, error=?, published_at=?, updated_at=? WHERE id=?`,
          args: [result.externalId || null, result.externalUrl || null, result.note || null, nowISO(), nowISO(), row.target_id],
        });
        published++;
      } catch (e) {
        const attempts = Number(row.attempts) + 1;
        const giveUp = attempts >= 3;
        const retryAt = new Date(Date.now() + attempts * 10 * 60 * 1000).toISOString();
        await db.execute({
          sql: `UPDATE smm_targets SET status=?, error=?, attempts=?, next_attempt_at=?, updated_at=? WHERE id=?`,
          args: [giveUp ? 'failed' : 'pending', String(e.message).slice(0, 500), attempts, giveUp ? null : retryAt, nowISO(), row.target_id],
        });
        failed++;
      }
      await refreshPostStatus(row.id);
    }
  } finally {
    schedulerRunning = false;
  }
  return { published, failed };
}

async function refreshPostStatus(postId) {
  const r = await db.execute({ sql: 'SELECT status FROM smm_targets WHERE post_id = ?', args: [postId] });
  const statuses = r.rows.map((x) => x.status);
  let status = 'scheduled';
  if (statuses.every((s) => s === 'published')) status = 'published';
  else if (statuses.every((s) => s === 'failed')) status = 'failed';
  else if (statuses.some((s) => s === 'published') && statuses.every((s) => s === 'published' || s === 'failed')) status = 'partial';
  else if (statuses.some((s) => s === 'publishing')) status = 'publishing';
  await db.execute({
    sql: 'UPDATE smm_posts SET status=?, updated_at=? WHERE id=?',
    args: [status, nowISO(), postId],
  });
}

app.post('/api/cron/tick', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  const given = req.get('x-cron-secret') || req.query.key;
  if (secret && given !== secret) return res.status(401).json({ error: 'Bad cron secret' });
  const result = await runScheduler();
  res.json({ ok: true, ...result, time: nowISO() });
});
app.get('/api/cron/tick', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (secret && req.query.key !== secret) return res.status(401).json({ error: 'Bad cron secret' });
  const result = await runScheduler();
  res.json({ ok: true, ...result, time: nowISO() });
});

// SPA fallback
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/') || req.path.startsWith('/auth/')) return res.status(404).json({ error: 'Not found' });
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

const PORT = process.env.PORT || 3000;
initDb()
  .then(() => {
    app.listen(PORT, () => console.log(`RibhLife SMM listening on ${PORT}`));
    setInterval(() => runScheduler().catch((e) => console.error('[scheduler]', e.message)), 60 * 1000);
    runScheduler().catch(() => {});
  })
  .catch((e) => { console.error('DB init failed', e); process.exit(1); });
