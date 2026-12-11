# RibhLife Social Media Manager

Free multi-platform post scheduler for RibhLife: one dashboard to post/schedule
Reels/Shorts/images to Facebook Page, Instagram, YouTube Shorts and TikTok.

## Stack (all free tiers)
- **Host:** Render free web service (or Vercel free — no sleep there)
- **DB:** Turso free (tables prefixed `smm_`; can share the shop DB or use its own)
- **Media:** Cloudflare R2 / Backblaze B2 free 10GB, browser uploads direct via presigned URLs
- **Scheduler:** in-process minute tick + `GET/POST /api/cron/tick?key=CRON_SECRET`
  pinged by a free external cron (cron-job.org) to wake the sleeping free host

## Env vars (never commit real values)
- `DATABASE_URL`, `DATABASE_AUTH_TOKEN` — Turso
- `SESSION_SECRET`, `ENCRYPTION_KEY`, `CRON_SECRET` — long random strings
- `APP_BASE_URL` — public URL of the app (for OAuth redirects)
- `PORT` — provided by host

## First run
Open the app, create the admin password (first-run setup), then follow the
in-app **Accounts** and **Settings** instructions to connect storage and each
platform. Platform tokens are stored AES-256-GCM encrypted in the DB.

## Honest limits
- TikTok posts are **private** until TikTok audits the developer app.
- YouTube free quota ≈ 6 Shorts uploads/day.
- Render free sleeps after 15 min idle; with a 30-min external ping, scheduled
  posts can go out up to ~15 min late. Vercel free avoids sleep entirely.
- Instagram/TikTok need publicly reachable media URLs (hence R2/B2 storage).
