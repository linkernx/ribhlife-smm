// Secret handling: AES-256-GCM encryption for stored platform tokens,
// scrypt password hashing, HMAC session cookies. Keys come from env only.
import crypto from 'node:crypto';

function encKey() {
  const raw = process.env.ENCRYPTION_KEY || '';
  if (raw.length >= 32) return crypto.createHash('sha256').update(raw).digest();
  // Dev fallback only — production must set ENCRYPTION_KEY.
  return crypto.createHash('sha256').update('ribhlife-smm-dev-key-change-me').digest();
}

export function encryptJSON(obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const ct = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ct]).toString('base64');
}

export function decryptJSON(s) {
  if (!s) return null;
  try {
    const buf = Buffer.from(s, 'base64');
    const iv = buf.subarray(0, 12), tag = buf.subarray(12, 28), ct = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', encKey(), iv);
    decipher.setAuthTag(tag);
    return JSON.parse(Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8'));
  } catch { return null; }
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, 64);
  return `${salt.toString('base64')}:${hash.toString('base64')}`;
}
export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [saltB64, hashB64] = stored.split(':');
  const expected = Buffer.from(hashB64, 'base64');
  const actual = crypto.scryptSync(password, Buffer.from(saltB64, 'base64'), 64);
  return expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
}

function sessionSecret() {
  return process.env.SESSION_SECRET || 'ribhlife-smm-dev-session-secret';
}
export function makeSession() {
  const payload = Buffer.from(JSON.stringify({ u: 'admin', exp: Date.now() + 30 * 24 * 3600 * 1000 })).toString('base64url');
  const sig = crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}
export function verifySession(token) {
  if (!token || !token.includes('.')) return false;
  const [payload, sig] = token.split('.');
  const expected = crypto.createHmac('sha256', sessionSecret()).update(payload).digest('base64url');
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return false;
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString()).exp > Date.now(); }
  catch { return false; }
}

export function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('base64url');
}
