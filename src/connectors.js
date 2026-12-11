// Platform publishers. Every function receives the decrypted credentials for
// that platform plus the post, and returns { externalId, externalUrl }.
// Nothing here runs until Huzaif connects an account himself.
const GRAPH = 'https://graph.facebook.com/v21.0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function jfetch(url, opts = {}) {
  const res = await fetch(url, { ...opts, signal: AbortSignal.timeout(120000) });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* keep text */ }
  if (!res.ok) {
    const msg = json?.error?.message || json?.error_description || json?.error?.code || text.slice(0, 300);
    throw new Error(`HTTP ${res.status}: ${msg}`);
  }
  return json;
}
const form = (obj) => new URLSearchParams(obj).toString();
const FORM_H = { 'Content-Type': 'application/x-www-form-urlencoded' };

// ---------- Facebook Page ----------
export async function publishFacebook(creds, post) {
  const { pageId, pageToken } = creds;
  if (!pageId || !pageToken) throw new Error('Facebook Page not connected');
  let data;
  if (post.media_type === 'video' && post.media_url) {
    data = await jfetch(`${GRAPH}/${pageId}/videos`, {
      method: 'POST', headers: FORM_H,
      body: form({ file_url: post.media_url, description: post.caption, access_token: pageToken }),
    });
  } else if (post.media_type === 'image' && post.media_url) {
    data = await jfetch(`${GRAPH}/${pageId}/photos`, {
      method: 'POST', headers: FORM_H,
      body: form({ url: post.media_url, caption: post.caption, access_token: pageToken }),
    });
  } else {
    data = await jfetch(`${GRAPH}/${pageId}/feed`, {
      method: 'POST', headers: FORM_H,
      body: form({ message: post.caption, access_token: pageToken }),
    });
  }
  const id = data.post_id || data.id;
  return { externalId: String(id), externalUrl: `https://www.facebook.com/${id}` };
}

export async function verifyFacebook(pageId, pageToken) {
  const data = await jfetch(`${GRAPH}/${pageId}?fields=name,instagram_business_account&access_token=${encodeURIComponent(pageToken)}`);
  return { name: data.name, igId: data.instagram_business_account?.id || null };
}

// Exchange a short-lived user token for a long-lived one, then find the Page.
export async function metaExchange({ appId, appSecret, code, redirectUri, pageId }) {
  const short = await jfetch(`${GRAPH}/oauth/access_token?${form({
    client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code })}`);
  const long = await jfetch(`${GRAPH}/oauth/access_token?${form({
    grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret,
    fb_exchange_token: short.access_token })}`);
  const accounts = await jfetch(`${GRAPH}/me/accounts?fields=id,name,access_token,instagram_business_account&access_token=${encodeURIComponent(long.access_token)}`);
  const page = (accounts.data || []).find((p) => String(p.id) === String(pageId)) || (accounts.data || [])[0];
  if (!page) throw new Error('No Facebook Page found for this account');
  return {
    pageId: page.id, pageName: page.name, pageToken: page.access_token,
    igId: page.instagram_business_account?.id || null,
  };
}

// ---------- Instagram (Graph API content publishing) ----------
export async function publishInstagram(creds, post) {
  const { igId, accessToken } = creds;
  if (!igId || !accessToken) throw new Error('Instagram not connected');
  if (!post.media_url) throw new Error('Instagram needs a photo or video (public URL)');
  const params = post.media_type === 'video'
    ? { media_type: 'REELS', video_url: post.media_url, caption: post.caption, access_token: accessToken }
    : { image_url: post.media_url, caption: post.caption, access_token: accessToken };
  const container = await jfetch(`${GRAPH}/${igId}/media`, { method: 'POST', headers: FORM_H, body: form(params) });
  // Wait for the container to finish processing (videos take a while).
  for (let i = 0; i < 40; i++) {
    const st = await jfetch(`${GRAPH}/${container.id}?fields=status_code&access_token=${encodeURIComponent(accessToken)}`);
    if (st.status_code === 'FINISHED') break;
    if (st.status_code === 'ERROR') throw new Error('Instagram could not process this media');
    await sleep(5000);
  }
  const published = await jfetch(`${GRAPH}/${igId}/media_publish`, {
    method: 'POST', headers: FORM_H,
    body: form({ creation_id: container.id, access_token: accessToken }),
  });
  let permalink = null;
  try {
    const info = await jfetch(`${GRAPH}/${published.id}?fields=permalink&access_token=${encodeURIComponent(accessToken)}`);
    permalink = info.permalink || null;
  } catch { /* permalink is optional */ }
  return { externalId: String(published.id), externalUrl: permalink };
}

// ---------- YouTube Shorts (Data API v3) ----------
async function youtubeAccessToken(creds) {
  const data = await jfetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: FORM_H,
    body: form({
      client_id: creds.clientId, client_secret: creds.clientSecret,
      refresh_token: creds.refreshToken, grant_type: 'refresh_token',
    }),
  });
  return data.access_token;
}

export async function publishYouTube(creds, post) {
  if (post.media_type !== 'video' || !post.media_url) throw new Error('YouTube Shorts needs a video');
  const token = await youtubeAccessToken(creds);
  let title = (post.title || post.caption.split('\n')[0] || 'RibhLife').slice(0, 95);
  if (!/#shorts/i.test(title) && !/#shorts/i.test(post.caption)) title = `${title} #Shorts`.slice(0, 100);
  const meta = {
    snippet: { title, description: post.caption, categoryId: '22' },
    status: { privacyStatus: 'public', selfDeclaredMadeForKids: false },
  };
  const init = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`, 'Content-Type': 'application/json',
      'X-Upload-Content-Type': 'video/*',
    },
    body: JSON.stringify(meta), signal: AbortSignal.timeout(60000),
  });
  if (!init.ok) throw new Error(`YouTube upload init HTTP ${init.status}: ${(await init.text()).slice(0, 300)}`);
  const uploadUrl = init.headers.get('location');
  const media = await fetch(post.media_url, { signal: AbortSignal.timeout(300000) });
  if (!media.ok || !media.body) throw new Error(`Could not download media HTTP ${media.status}`);
  const put = await fetch(uploadUrl, {
    method: 'PUT', body: media.body, duplex: 'half',
    headers: { 'Content-Type': media.headers.get('content-type') || 'video/mp4' },
    signal: AbortSignal.timeout(900000),
  });
  const data = await put.json().catch(() => null);
  if (!put.ok || !data?.id) throw new Error(`YouTube upload HTTP ${put.status}: ${JSON.stringify(data).slice(0, 300)}`);
  return { externalId: data.id, externalUrl: `https://www.youtube.com/shorts/${data.id}` };
}

export async function youtubeExchange({ clientId, clientSecret, code, redirectUri }) {
  const data = await jfetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: FORM_H,
    body: form({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
  });
  if (!data.refresh_token) throw new Error('Google did not return a refresh token — remove app access and reconnect');
  const ch = await jfetch('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
    headers: { Authorization: `Bearer ${data.access_token}` },
  });
  const channel = ch.items?.[0];
  return { refreshToken: data.refresh_token, channelId: channel?.id || null, channelName: channel?.snippet?.title || 'YouTube' };
}

// ---------- TikTok (Content Posting API) ----------
// Until TikTok audits the app, posts are forced private (SELF_ONLY) by TikTok.
// We label that honestly in the UI and never claim a public post.
async function tiktokAccessToken(creds) {
  const data = await jfetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST', headers: FORM_H,
    body: form({
      client_key: creds.clientKey, client_secret: creds.clientSecret,
      grant_type: 'refresh_token', refresh_token: creds.refreshToken,
    }),
  });
  return data.access_token;
}

export async function publishTikTok(creds, post, { audited = false } = {}) {
  if (!post.media_url) throw new Error('TikTok needs a video or photo');
  const token = await tiktokAccessToken(creds);
  const privacy = audited ? 'PUBLIC_TO_EVERYONE' : 'SELF_ONLY';
  const authH = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' };
  let publishId;

  if (post.media_type === 'video') {
    const mediaRes = await fetch(post.media_url, { signal: AbortSignal.timeout(300000) });
    if (!mediaRes.ok) throw new Error(`Could not download media HTTP ${mediaRes.status}`);
    const buf = Buffer.from(await mediaRes.arrayBuffer());
    const chunkSize = Math.min(buf.length, 10 * 1024 * 1024);
    const totalChunks = Math.ceil(buf.length / chunkSize);
    const init = await jfetch('https://open.tiktokapis.com/v2/post/publish/video/init/', {
      method: 'POST', headers: authH,
      body: JSON.stringify({
        post_info: { title: post.caption.slice(0, 2200), privacy_level: privacy, disable_duet: false, disable_comment: false, disable_stitch: false },
        source_info: { source: 'FILE_UPLOAD', video_size: buf.length, chunk_size: chunkSize, total_chunk_count: totalChunks },
      }),
    });
    publishId = init.data.publish_id;
    const uploadUrl = init.data.upload_url;
    for (let i = 0; i < totalChunks; i++) {
      const start = i * chunkSize;
      const end = Math.min(buf.length, start + chunkSize) - 1;
      const res = await fetch(uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': 'video/mp4', 'Content-Range': `bytes ${start}-${end}/${buf.length}` },
        body: buf.subarray(start, end + 1), signal: AbortSignal.timeout(300000),
      });
      if (!res.ok && res.status !== 206) throw new Error(`TikTok chunk upload HTTP ${res.status}`);
    }
  } else {
    const init = await jfetch('https://open.tiktokapis.com/v2/post/publish/content/init/', {
      method: 'POST', headers: authH,
      body: JSON.stringify({
        post_info: { title: (post.title || post.caption.split('\n')[0] || 'RibhLife').slice(0, 90), description: post.caption.slice(0, 4000), privacy_level: privacy },
        source_info: { source: 'PULL_FROM_URL', photo_cover_index: 0, photo_images: [post.media_url] },
        post_mode: 'DIRECT_POST', media_type: 'PHOTO',
      }),
    });
    publishId = init.data.publish_id;
  }

  // Poll publish status.
  for (let i = 0; i < 30; i++) {
    await sleep(4000);
    const st = await jfetch('https://open.tiktokapis.com/v2/post/publish/status/fetch/', {
      method: 'POST', headers: authH, body: JSON.stringify({ publish_id: publishId }),
    }).catch(() => null);
    const status = st?.data?.status;
    if (status === 'PUBLISH_COMPLETE') {
      const postId = st.data.publicaly_available_post_id?.[0];
      return { externalId: String(postId || publishId), externalUrl: audited && postId ? `https://www.tiktok.com/@${creds.username || ''}/video/${postId}` : null, note: audited ? null : 'Posted as PRIVATE (TikTok app not audited yet)' };
    }
    if (status === 'FAILED') throw new Error(`TikTok publish failed: ${st.data.fail_reason || 'unknown'}`);
  }
  return { externalId: String(publishId), externalUrl: null, note: 'TikTok is still processing — check the app' };
}

export async function tiktokExchange({ clientKey, clientSecret, code, redirectUri }) {
  const data = await jfetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST', headers: FORM_H,
    body: form({ client_key: clientKey, client_secret: clientSecret, code, grant_type: 'authorization_code', redirect_uri: redirectUri }),
  });
  let username = null, displayName = 'TikTok';
  try {
    const me = await jfetch('https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username', {
      headers: { Authorization: `Bearer ${data.access_token}` },
    });
    username = me.data?.user?.username || null;
    displayName = me.data?.user?.display_name || displayName;
  } catch { /* optional */ }
  return { refreshToken: data.refresh_token, openId: data.open_id, username, displayName };
}

export const PUBLISHERS = {
  facebook: publishFacebook,
  instagram: publishInstagram,
  youtube: publishYouTube,
  tiktok: publishTikTok,
};
