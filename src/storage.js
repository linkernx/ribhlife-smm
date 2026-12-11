// S3-compatible media storage (Cloudflare R2 / Backblaze B2 free tiers).
// The browser uploads directly to storage with a presigned URL, so video
// bytes never pass through (or burn the bandwidth of) the app host.
import { AwsClient } from 'aws4fetch';
import { getSetting } from './db.js';
import { decryptJSON } from './crypto.js';

export async function getStorageConfig() {
  const raw = await getSetting('storage_config');
  if (!raw) return null;
  const cfg = decryptJSON(raw);
  if (!cfg?.endpoint || !cfg?.bucket || !cfg?.accessKeyId || !cfg?.secretAccessKey) return null;
  return cfg;
}

export async function presignUpload({ filename, contentType }) {
  const cfg = await getStorageConfig();
  if (!cfg) throw new Error('Storage not connected yet — open Settings to add free R2/B2 storage');
  const safe = filename.replace(/[^a-zA-Z0-9._-]/g, '_').slice(-80);
  const key = `media/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${safe}`;
  const client = new AwsClient({
    accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey,
    service: 's3', region: cfg.region || 'auto',
  });
  const endpoint = cfg.endpoint.replace(/\/$/, '');
  const url = `${endpoint}/${cfg.bucket}/${key}`;
  const signed = await client.sign(url, {
    method: 'PUT',
    headers: { 'Content-Type': contentType || 'application/octet-stream' },
    aws: { signQuery: true },
  });
  const publicBase = (cfg.publicBaseUrl || `${endpoint}/${cfg.bucket}`).replace(/\/$/, '');
  return { uploadUrl: signed.url, key, publicUrl: `${publicBase}/${key}` };
}
