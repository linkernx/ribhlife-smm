// RibhLife Social Media Manager — single-page dashboard.
const $app = document.getElementById('app');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const PLAT = {
  facebook: { name: 'Facebook Page', sub: 'RibhLife Page', ic: 'f', cls: 'fb' },
  instagram: { name: 'Instagram', sub: '@ribhlife Reels', ic: '◎', cls: 'ig' },
  youtube: { name: 'YouTube Shorts', sub: 'Shorts upload', ic: '▶', cls: 'yt' },
  tiktok: { name: 'TikTok', sub: 'Private until app audit', ic: '♪', cls: 'tt' },
};
let toastTimer;
function toast(msg, err = false) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 4200);
}
async function api(path, opts = {}) {
  const res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...opts });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}
const fmtDT = (iso) => new Date(iso).toLocaleString('en-GB', {
  timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true,
});
function statusBadge(s) {
  const map = { published: ['ok', 'Published ✓'], scheduled: ['gold', 'Scheduled'], publishing: ['warn', 'Publishing…'],
    failed: ['err', 'Failed'], partial: ['warn', 'Partial'], pending: ['grey', 'Pending'], connected: ['ok', 'Connected ✓'],
    disconnected: ['grey', 'Not connected'], draft: ['grey', 'Draft'] };
  const [cls, label] = map[s] || ['grey', s];
  return `<span class="badge ${cls}">${label}</span>`;
}
function targetBadges(post) {
  return `<div class="targets">${(post.targets || []).map((t) => {
    const p = PLAT[t.platform];
    const link = t.external_url ? ` <a href="${esc(t.external_url)}" target="_blank" rel="noopener">view</a>` : '';
    const err = t.error ? ` <small title="${esc(t.error)}">(${esc(t.error.slice(0, 80))})</small>` : '';
    return `<span>${p.name} ${statusBadge(t.status)}${link}${err}</span>`;
  }).join('')}</div>`;
}
function postRow(post, actions = '') {
  const thumb = post.media_type === 'image' && post.media_url
    ? `<img class="thumb" src="${esc(post.media_url)}" alt="">`
    : `<div class="thumb">${post.media_type === 'video' ? '🎬' : post.media_type === 'image' ? '🖼️' : '📝'}</div>`;
  return `<div class="post-row">${thumb}<div style="flex:1;min-width:0">
    <div class="cap">${esc(post.title || post.caption.slice(0, 140) || '(no caption)')}</div>
    <small>${fmtDT(post.scheduled_at)} (Dhaka) · ${statusBadge(post.status)}</small>
    ${targetBadges(post)}${actions}</div></div>`;
}

// ---------- shell ----------
const NAV = [
  ['dashboard', '🏠', 'Dashboard'], ['compose', '➕', 'New Post'], ['queue', '🗂️', 'Queue'],
  ['calendar', '📅', 'Calendar'], ['history', '🕘', 'History'], ['accounts', '🔗', 'Accounts'],
  ['settings', '⚙️', 'Settings'],
];
function shell(view, title, sub, body) {
  $app.innerHTML = `<div class="shell">
    <aside class="sidebar">
      <div class="logo"><div class="mark">R</div><div><b>RibhLife</b><small>Social Media Manager</small></div></div>
      <nav class="nav">${NAV.map(([v, i, l]) => `<a href="#${v}" class="${v === view ? 'active' : ''}">${i} ${l}</a>`).join('')}</nav>
      <div class="spacer"></div>
      <nav class="nav"><a href="#" id="logout">🚪 Log out</a></nav>
    </aside>
    <main class="main"><h1>${title}</h1><p class="sub">${sub}</p>${body}</main>
  </div>
  <nav class="bottomnav">${NAV.slice(0, 6).map(([v, i, l]) =>
    `<a href="#${v}" class="${v === view ? 'active' : ''}"><span class="i">${i}</span>${l.split(' ')[0]}</a>`).join('')}
    <a href="#settings" class="${view === 'settings' ? 'active' : ''}"><span class="i">⚙️</span>Settings</a></nav>`;
  document.getElementById('logout').onclick = async (e) => {
    e.preventDefault(); await api('/api/auth/logout', { method: 'POST' }); location.hash = ''; render();
  };
}

// ---------- auth ----------
async function renderAuth(setupNeeded) {
  $app.innerHTML = `<div class="auth-wrap"><form class="auth-card" id="authForm">
    <div class="mark">R</div>
    <h1>RibhLife Social Media Manager</h1>
    <p><small>${setupNeeded
      ? 'প্রথমবার এসেছো, Huzaif — নিজের পাসওয়ার্ড বানিয়ে নাও। এটাই তোমার লগইন।'
      : 'Huzaif, পাসওয়ার্ড দিয়ে ঢোকো।'}</small></p>
    <label>Password</label>
    <input type="password" id="pw" autocomplete="${setupNeeded ? 'new-password' : 'current-password'}" required minlength="8" placeholder="কমপক্ষে ৮ অক্ষর">
    ${setupNeeded ? '<label>আবার লেখো (confirm)</label><input type="password" id="pw2" autocomplete="new-password" required>' : ''}
    <button class="btn gold" type="submit">${setupNeeded ? 'পাসওয়ার্ড বানিয়ে শুরু করো' : 'Log in'}</button>
  </form></div>`;
  document.getElementById('authForm').onsubmit = async (e) => {
    e.preventDefault();
    const pw = document.getElementById('pw').value;
    try {
      if (setupNeeded) {
        if (pw !== document.getElementById('pw2').value) return toast('দুইবারের পাসওয়ার্ড মিলছে না', true);
        await api('/api/auth/setup', { method: 'POST', body: JSON.stringify({ password: pw }) });
        toast('হয়ে গেছে! স্বাগতম, Huzaif 🎉');
      } else {
        await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ password: pw }) });
      }
      location.hash = '#dashboard'; render();
    } catch (err) { toast(err.message, true); }
  };
}

// ---------- dashboard ----------
async function viewDashboard() {
  shell('dashboard', 'Dashboard', 'এক জায়গা থেকে Facebook, Instagram, YouTube Shorts আর TikTok — পোস্ট আর শিডিউল।', '<div class="card">Loading…</div>');
  const d = await api('/api/dashboard');
  const connected = d.accounts.filter((a) => a.status === 'connected').length;
  shell('dashboard', 'Dashboard', 'এক জায়গা থেকে Facebook, Instagram, YouTube Shorts আর TikTok — পোস্ট আর শিডিউল।', `
    ${connected === 0 ? `<div class="notice amber mb">⚠️ এখনো কোনো অ্যাকাউন্ট কানেক্ট হয়নি। <a href="#accounts"><b>Accounts</b></a> পেজে ধাপে ধাপে নির্দেশনা আছে — Pikachu পাশে থেকে করিয়ে দেবে।</div>` : ''}
    ${!d.storageConnected ? `<div class="notice amber mb">🗄️ ভিডিও/ছবি আপলোডের জন্য ফ্রি স্টোরেজ (R2/B2) এখনো জোড়া হয়নি — <a href="#settings"><b>Settings</b></a>-এ নির্দেশনা আছে। ততক্ষণ পাবলিক ছবির লিংক দিয়ে পোস্ট করা যাবে।</div>` : ''}
    <div class="grid stats">
      <div class="card stat"><div class="n">${d.counts.scheduled || 0}</div><div class="l">Scheduled</div></div>
      <div class="card stat"><div class="n">${d.counts.published || 0}</div><div class="l">Published</div></div>
      <div class="card stat"><div class="n">${d.counts.failed || 0}</div><div class="l">Failed</div></div>
      <div class="card stat"><div class="n">${connected}/4</div><div class="l">Accounts connected</div></div>
    </div>
    <div class="grid two mt">
      <div class="card"><h3>⏭️ Upcoming</h3>${d.upcoming.length ? d.upcoming.map((p) => postRow(p)).join('') : '<p class="mt"><small>কিছু শিডিউল করা নেই।</small></p>'}
        <a class="btn gold small mt" href="#compose">➕ New Post</a></div>
      <div class="card"><h3>🕘 Recent</h3>${d.recent.length ? d.recent.map((p) => postRow(p)).join('') : '<p class="mt"><small>এখনো কিছু পাবলিশ হয়নি।</small></p>'}</div>
    </div>`);
}

// ---------- compose ----------
let composeMedia = null; // {type,url,key,name}
async function viewCompose() {
  composeMedia = null;
  const acc = await api('/api/accounts').catch(() => ({ platforms: [], storageConnected: false }));
  const connected = Object.fromEntries(acc.platforms.map((a) => [a.platform, a.status === 'connected']));
  shell('compose', 'New Post', 'ভিডিও বা ছবি দাও, ক্যাপশন লেখো, প্ল্যাটফর্ম বেছে এখনই পোস্ট বা শিডিউল করো।', `
  <div class="card">
    <label>🎬 ভিডিও / ছবি</label>
    <div class="drop" id="drop">📁 ফাইল বেছে নাও বা এখানে টেনে দাও<br><small>${acc.storageConnected ? 'সরাসরি ফ্রি স্টোরেজে আপলোড হবে' : 'স্টোরেজ জোড়া হয়নি — নিচে পাবলিক লিংক দাও, অথবা Settings-এ স্টোরেজ জোড়ো'}</small></div>
    <input type="file" id="file" accept="video/*,image/*" hidden>
    <div id="upStatus" class="mt"></div>
    <label>অথবা পাবলিক মিডিয়া লিংক (URL)</label>
    <input id="mediaUrl" placeholder="https://…/video.mp4 বা ছবির লিংক">
    <label>Title <small>(YouTube/TikTok-এর জন্য, না দিলে ক্যাপশনের প্রথম লাইন)</small></label>
    <input id="title" placeholder="যেমন: কাঞ্জিভরম কাতান শাড়ি ৳১,২৫০">
    <label>Caption</label>
    <textarea id="caption" placeholder="ক্যাপশন লেখো… দাম, ক্যাশব্যাক, অর্ডারের লিংক"></textarea>
    <label>কোথায় পোস্ট হবে?</label>
    <div class="platforms" id="plats">
      ${Object.entries(PLAT).map(([key, p]) => `
        <button type="button" class="plat" data-plat="${key}">
          <span class="ic ${p.cls}">${p.ic}</span>
          <span><b>${p.name}</b><small>${p.sub} · ${connected[key] ? '✅ connected' : '⚠️ not connected yet'}</small></span>
        </button>`).join('')}
    </div>
    <label>কখন যাবে?</label>
    <div class="row">
      <label style="margin:0;font-weight:600"><input type="radio" name="when" value="now" checked style="width:auto"> এখনই (Post Now)</label>
      <label style="margin:0;font-weight:600"><input type="radio" name="when" value="schedule" style="width:auto"> শিডিউল</label>
      <input type="datetime-local" id="whenAt" style="max-width:260px">
    </div>
    <small>সময়টা ঢাকার সময় (Asia/Dhaka) ধরা হবে।</small>
    <div class="row mt">
      <button class="btn gold" id="submitPost">🚀 পোস্ট করো</button>
    </div>
  </div>`);

  const chosen = new Set();
  document.querySelectorAll('.plat').forEach((el) => {
    el.onclick = () => {
      const k = el.dataset.plat;
      chosen.has(k) ? chosen.delete(k) : chosen.add(k);
      el.classList.toggle('on');
    };
  });
  const drop = document.getElementById('drop');
  const fileInput = document.getElementById('file');
  drop.onclick = () => fileInput.click();
  drop.ondragover = (e) => e.preventDefault();
  drop.ondrop = (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) uploadFile(e.dataTransfer.files[0]); };
  fileInput.onchange = () => { if (fileInput.files[0]) uploadFile(fileInput.files[0]); };

  async function uploadFile(file) {
    const status = document.getElementById('upStatus');
    try {
      status.innerHTML = `<small>আপলোডের লিংক নিচ্ছি…</small>`;
      const { uploadUrl, key, publicUrl } = await api('/api/media/presign', {
        method: 'POST', body: JSON.stringify({ filename: file.name, contentType: file.type }),
      });
      status.innerHTML = `<small>আপলোড হচ্ছে: ${esc(file.name)}</small><progress id="upBar" max="100" value="0"></progress>`;
      await new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', uploadUrl);
        xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
        xhr.upload.onprogress = (e) => {
          if (e.lengthComputable) document.getElementById('upBar').value = Math.round((e.loaded / e.total) * 100);
        };
        xhr.onload = () => (xhr.status >= 200 && xhr.status < 300) ? resolve() : reject(new Error(`Upload failed HTTP ${xhr.status}`));
        xhr.onerror = () => reject(new Error('Upload failed — check storage CORS settings'));
        xhr.send(file);
      });
      composeMedia = {
        type: file.type.startsWith('video') ? 'video' : 'image',
        url: publicUrl, key, name: file.name,
      };
      document.getElementById('mediaUrl').value = publicUrl;
      status.innerHTML = `<span class="badge ok">✅ আপলোড হয়ে গেছে: ${esc(file.name)}</span>`;
    } catch (e) {
      status.innerHTML = `<span class="badge err">${esc(e.message)}</span>`;
    }
  }

  document.getElementById('submitPost').onclick = async () => {
    const caption = document.getElementById('caption').value.trim();
    const title = document.getElementById('title').value.trim();
    const urlInput = document.getElementById('mediaUrl').value.trim();
    let media = composeMedia;
    if (!media && urlInput) {
      media = { type: /\.(mp4|mov|webm|mkv)(\?|$)/i.test(urlInput) ? 'video' : 'image', url: urlInput, key: null, name: null };
    }
    if (!chosen.size) return toast('কমপক্ষে একটা প্ল্যাটফর্ম বেছে নাও', true);
    const whenMode = document.querySelector('input[name=when]:checked').value;
    let scheduledAt = null;
    if (whenMode === 'schedule') {
      const v = document.getElementById('whenAt').value;
      if (!v) return toast('তারিখ আর সময় দাও', true);
      scheduledAt = new Date(`${v}:00+06:00`).toISOString(); // Dhaka time
    }
    const btn = document.getElementById('submitPost');
    btn.disabled = true;
    try {
      await api('/api/posts', {
        method: 'POST',
        body: JSON.stringify({
          caption, title,
          mediaType: media?.type || 'none', mediaUrl: media?.url || null,
          mediaKey: media?.key || null, mediaName: media?.name || null,
          platforms: [...chosen], scheduledAt,
        }),
      });
      toast(scheduledAt ? 'শিডিউল হয়ে গেছে 📅' : 'পোস্ট যাচ্ছে… 🚀');
      location.hash = scheduledAt ? '#queue' : '#history';
      render();
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  };
}

// ---------- queue / history ----------
async function viewList(view, title, sub, apiView) {
  shell(view, title, sub, '<div class="card">Loading…</div>');
  const { posts } = await api(`/api/posts?view=${apiView}`);
  shell(view, title, sub, `<div class="card">${posts.length ? posts.map((p) => postRow(p, `
    <div class="row mt">
      ${p.targets?.some((t) => t.status === 'failed') ? `<button class="btn small ghost" data-retry="${p.id}">↻ আবার চেষ্টা করো</button>` : ''}
      <button class="btn small danger" data-del="${p.id}">🗑️ মুছে ফেলো</button>
    </div>`)).join('') : '<p><small>এখানে কিছু নেই।</small></p>'}</div>`);
  document.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
    if (!confirm('এই পোস্টটা মুছে ফেলবে?')) return;
    await api(`/api/posts/${b.dataset.del}`, { method: 'DELETE' }); toast('মুছে গেছে'); render();
  });
  document.querySelectorAll('[data-retry]').forEach((b) => b.onclick = async () => {
    await api(`/api/posts/${b.dataset.retry}/retry`, { method: 'POST' }); toast('আবার চেষ্টা চলছে'); render();
  });
}

// ---------- calendar ----------
async function viewCalendar() {
  shell('calendar', 'Calendar', 'কোন দিন কী যাবে — এক নজরে।', '<div class="card">Loading…</div>');
  const { posts } = await api('/api/posts?view=calendar');
  const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }));
  const year = now.getFullYear(), month = now.getMonth();
  const first = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const byDay = {};
  for (const p of posts) {
    const d = new Date(new Date(p.scheduled_at).toLocaleString('en-US', { timeZone: 'Asia/Dhaka' }));
    if (d.getFullYear() === year && d.getMonth() === month) (byDay[d.getDate()] ||= []).push(p);
  }
  let cells = ['রবি', 'সোম', 'মঙ্গল', 'বুধ', 'বৃহঃ', 'শুক্র', 'শনি'].map((d) => `<div class="dow">${d}</div>`).join('');
  for (let i = 0; i < first.getDay(); i++) cells += '<div></div>';
  for (let day = 1; day <= daysInMonth; day++) {
    const evs = (byDay[day] || []).map((p) => {
      const t = new Date(p.scheduled_at).toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka', hour: 'numeric', minute: '2-digit', hour12: true });
      const cls = p.status === 'published' ? 'done' : p.status === 'failed' ? 'fail' : '';
      return `<div class="ev ${cls}" title="${esc(p.caption)}">${t} ${esc((p.title || p.caption).slice(0, 18))}</div>`;
    }).join('');
    cells += `<div class="day ${day === now.getDate() ? 'today' : ''}"><div class="num">${day}</div>${evs}</div>`;
  }
  shell('calendar', 'Calendar', `${first.toLocaleString('en-GB', { month: 'long', year: 'numeric' })} — ঢাকার সময়।`,
    `<div class="card"><div class="cal">${cells}</div></div>`);
}

// ---------- accounts ----------
async function viewAccounts() {
  shell('accounts', 'Connected Accounts', 'প্রতিটা অ্যাকাউন্ট একবার জুড়লেই হবে। ধাপগুলো নিচে দেওয়া আছে — Pikachu পাশে থেকে করিয়ে দেবে।', '<div class="card">Loading…</div>');
  const d = await api('/api/accounts');
  const byPlat = Object.fromEntries(d.platforms.map((a) => [a.platform, a]));
  const card = (key, extra) => {
    const a = byPlat[key]; const p = PLAT[key];
    return `<div class="card">
      <div class="row"><span class="ic ${p.cls}" style="width:40px;height:40px;border-radius:10px;display:grid;place-items:center;color:#fff;font-weight:800">${p.ic}</span>
      <div style="flex:1"><b>${p.name}</b><br><small>${a.status === 'connected' ? esc(a.display_name || '') : p.sub}</small></div>
      ${statusBadge(a.status)}</div>${extra}</div>`;
  };
  shell('accounts', 'Connected Accounts', 'প্রতিটা অ্যাকাউন্ট একবার জুড়লেই হবে। ধাপগুলো নিচে দেওয়া আছে — Pikachu পাশে থেকে করিয়ে দেবে।', `
  <div class="grid two">
    ${card('facebook', `
      <ol class="steps">
        <li><b>developers.facebook.com</b>-এ গিয়ে একটা Meta App বানাও (type: Business)।</li>
        <li>App-এ <b>Facebook Login</b> যোগ করে Valid OAuth Redirect URI-তে দাও:<br><code>${location.origin}/auth/meta/callback</code></li>
        <li>App ID আর App Secret <a href="#settings">Settings</a>-এ বসাও।</li>
        <li>তারপর নিচের বাটনে ক্লিক করে RibhLife Page-এর অনুমতি দাও। Instagram-ও একসাথে জুড়ে যাবে।</li>
      </ol>
      <div class="row mt">
        <a class="btn small" href="/auth/meta/start">🔗 Facebook + Instagram জোড়ো</a>
        ${byPlat.facebook.status === 'connected' ? '<button class="btn small danger" data-disc="facebook">Disconnect</button>' : ''}
      </div>
      <details class="mt"><summary><small>অথবা Page Token সরাসরি বসাও</small></summary>
        <label>Page ID</label><input id="fbPageId" value="1529900133537521">
        <label>Long-lived Page Token</label><input id="fbToken" type="password" placeholder="EAAB…">
        <button class="btn small ghost mt" id="fbManual">Token দিয়ে জোড়ো</button>
      </details>`)}
    ${card('instagram', `
      <p class="mt"><small>Instagram (@ribhlife, Business) Facebook Page-এর সাথে জোড়া থাকলেই উপরের Facebook কানেকশনেই Instagram চালু হয়ে যাবে। আলাদা কিছু লাগবে না। Reels যাবে Graph API দিয়ে — ভিডিওর পাবলিক লিংক লাগে, তাই স্টোরেজ জোড়া থাকতে হবে।</small></p>
      ${byPlat.instagram.status === 'connected' ? '<div class="row mt"><button class="btn small danger" data-disc="instagram">Disconnect</button></div>' : ''}`)}
    ${card('youtube', `
      <ol class="steps">
        <li><b>console.cloud.google.com</b>-এ নতুন Project বানাও, <b>YouTube Data API v3</b> Enable করো।</li>
        <li>OAuth consent screen: External, Testing মোডে নিজের Gmail-কে <b>Test user</b> হিসেবে যোগ করো।</li>
        <li>Credentials → OAuth Client ID (Web) বানিয়ে Redirect URI দাও:<br><code>${location.origin}/auth/google/callback</code></li>
        <li>Client ID/Secret <a href="#settings">Settings</a>-এ বসিয়ে নিচের বাটনে জোড়ো।</li>
      </ol>
      <div class="notice amber mt">ফ্রি কোটা: দিনে ১০,০০০ ইউনিট — একটা আপলোডে ১,৬০০, মানে দিনে প্রায় <b>৬টা Shorts</b> ফ্রিতে যাবে।</div>
      <div class="row mt">
        <a class="btn small" href="/auth/google/start">🔗 YouTube জোড়ো</a>
        ${byPlat.youtube.status === 'connected' ? '<button class="btn small danger" data-disc="youtube">Disconnect</button>' : ''}
      </div>`)}
    ${card('tiktok', `
      <ol class="steps">
        <li><b>developers.tiktok.com</b>-এ App বানিয়ে <b>Content Posting API</b> যোগ করো।</li>
        <li>Redirect URI দাও:<br><code>${location.origin}/auth/tiktok/callback</code></li>
        <li>Client Key/Secret <a href="#settings">Settings</a>-এ বসিয়ে নিচের বাটনে জোড়ো।</li>
      </ol>
      <div class="notice amber mt">⚠️ সত্যি কথা: TikTok অ্যাপ <b>audit</b> না করা পর্যন্ত পোস্ট শুধু <b>Private (শুধু তুমি দেখবে)</b> যাবে — এটা TikTok-এর নিয়ম, ফ্রি/পেইড সবার জন্যই। Audit পাস হলে Settings-এ টিক দিলেই Public যাবে।</div>
      <div class="row mt">
        <a class="btn small" href="/auth/tiktok/start">🔗 TikTok জোড়ো</a>
        ${byPlat.tiktok.status === 'connected' ? '<button class="btn small danger" data-disc="tiktok">Disconnect</button>' : ''}
      </div>`)}
  </div>`);
  document.querySelectorAll('[data-disc]').forEach((b) => b.onclick = async () => {
    if (!confirm('Disconnect করবে?')) return;
    await api(`/api/accounts/${b.dataset.disc}/disconnect`, { method: 'POST' }); render();
  });
  const fbManual = document.getElementById('fbManual');
  if (fbManual) fbManual.onclick = async () => {
    try {
      const r = await api('/api/accounts/facebook/manual', {
        method: 'POST',
        body: JSON.stringify({ pageId: document.getElementById('fbPageId').value.trim(), pageToken: document.getElementById('fbToken').value.trim() }),
      });
      toast(`জুড়ে গেছে: ${r.pageName}${r.instagramLinked ? ' + Instagram' : ''}`); render();
    } catch (e) { toast(e.message, true); }
  };
}

// ---------- settings ----------
async function viewSettings() {
  const d = await api('/api/accounts').catch(() => ({}));
  shell('settings', 'Settings', 'Developer app-এর চাবি আর ফ্রি স্টোরেজ — সব এখানে, এনক্রিপ্ট করে রাখা হয়।', `
  <div class="grid two">
    <div class="card"><h3>🗄️ ফ্রি স্টোরেজ (ভিডিও/ছবি) ${d.storageConnected ? statusBadge('connected') : statusBadge('disconnected')}</h3>
      <ol class="steps">
        <li><b>Backblaze B2</b> (backblaze.com) ফ্রি অ্যাকাউন্ট — ১০GB ফ্রি, কার্ড লাগে না। অথবা Cloudflare R2 (১০GB ফ্রি, কার্ড লাগতে পারে)।</li>
        <li>একটা <b>Public bucket</b> বানাও, Application Key বানাও।</li>
        <li>Bucket-এর CORS-এ এই সাইট থেকে PUT অনুমতি দাও: <code>${location.origin}</code></li>
        <li>নিচে তথ্যগুলো বসাও।</li>
      </ol>
      <label>Endpoint</label><input id="stEndpoint" placeholder="https://s3.us-west-004.backblazeb2.com">
      <label>Region</label><input id="stRegion" placeholder="us-west-004 (R2 হলে auto)">
      <label>Bucket name</label><input id="stBucket" placeholder="ribhlife-media">
      <label>Access Key ID</label><input id="stKey" autocomplete="off">
      <label>Secret Access Key</label><input id="stSecret" type="password" autocomplete="off">
      <label>Public base URL</label><input id="stPublic" placeholder="https://f004.backblazeb2.com/file/ribhlife-media">
      <button class="btn gold small mt" id="saveStorage">স্টোরেজ সেভ করো</button>
    </div>
    <div>
      <div class="card mb"><h3>🔑 Developer App-এর চাবি</h3>
        <label>Meta App ID</label><input id="metaId" autocomplete="off" placeholder="${d.appCreds?.meta_app ? 'সেভ করা আছে — বদলাতে নতুনটা বসাও' : ''}">
        <label>Meta App Secret</label><input id="metaSecret" type="password" autocomplete="off">
        <button class="btn small ghost mt" data-creds="meta">Meta সেভ</button>
        <label>Google Client ID</label><input id="googleId" autocomplete="off" placeholder="${d.appCreds?.google_app ? 'সেভ করা আছে' : ''}">
        <label>Google Client Secret</label><input id="googleSecret" type="password" autocomplete="off">
        <button class="btn small ghost mt" data-creds="google">Google সেভ</button>
        <label>TikTok Client Key</label><input id="ttKey" autocomplete="off" placeholder="${d.appCreds?.tiktok_app ? 'সেভ করা আছে' : ''}">
        <label>TikTok Client Secret</label><input id="ttSecret" type="password" autocomplete="off">
        <button class="btn small ghost mt" data-creds="tiktok">TikTok সেভ</button>
        <label style="margin-top:18px"><input type="checkbox" id="ttAudited" style="width:auto" ${d.tiktokAudited ? 'checked' : ''}> TikTok অ্যাপ audit পাস করেছে (Public পোস্ট চালু)</label>
      </div>
      <div class="card mb"><h3>⏰ শিডিউল ঠিকমতো চালাতে</h3>
        <p class="mt"><small>ফ্রি হোস্টিং ঘুমিয়ে পড়ে, তাই <b>cron-job.org</b> (ফ্রি)-এ একটা job বানিয়ে প্রতি ৩০ মিনিটে এই ঠিকানায় ping দিতে হবে (Pikachu সেট করে দেবে):</small></p>
        <p class="mt"><code style="word-break:break-all">${location.origin}/api/cron/tick?key=তোমার-গোপন-চাবি</code></p>
        <small>তাতে শিডিউল করা পোস্ট সর্বোচ্চ ~১৫ মিনিট দেরিতে যেতে পারে। Vercel-এ নিলে এই দেরি থাকবে না।</small>
      </div>
      <div class="card"><h3>🔐 পাসওয়ার্ড বদলাও</h3>
        <label>এখনকার পাসওয়ার্ড</label><input type="password" id="pwCur" autocomplete="current-password">
        <label>নতুন পাসওয়ার্ড</label><input type="password" id="pwNew" autocomplete="new-password">
        <button class="btn small ghost mt" id="changePw">বদলাও</button>
        <div class="row mt"><button class="btn small danger" id="logout2">🚪 Log out</button></div>
      </div>
    </div>
  </div>`);
  document.getElementById('saveStorage').onclick = async () => {
    try {
      await api('/api/settings/storage', { method: 'POST', body: JSON.stringify({
        endpoint: document.getElementById('stEndpoint').value.trim(),
        region: document.getElementById('stRegion').value.trim(),
        bucket: document.getElementById('stBucket').value.trim(),
        accessKeyId: document.getElementById('stKey').value.trim(),
        secretAccessKey: document.getElementById('stSecret').value.trim(),
        publicBaseUrl: document.getElementById('stPublic').value.trim(),
      })});
      toast('স্টোরেজ সেভ হয়ে গেছে ✅'); render();
    } catch (e) { toast(e.message, true); }
  };
  const credMap = {
    meta: () => ({ appId: document.getElementById('metaId').value.trim(), appSecret: document.getElementById('metaSecret').value.trim() }),
    google: () => ({ clientId: document.getElementById('googleId').value.trim(), clientSecret: document.getElementById('googleSecret').value.trim() }),
    tiktok: () => ({ clientKey: document.getElementById('ttKey').value.trim(), clientSecret: document.getElementById('ttSecret').value.trim() }),
  };
  document.querySelectorAll('[data-creds]').forEach((b) => b.onclick = async () => {
    const values = credMap[b.dataset.creds]();
    if (Object.values(values).some((v) => !v)) return toast('দুটো ঘরই পূরণ করো', true);
    try {
      await api('/api/settings/app-creds', { method: 'POST', body: JSON.stringify({ kind: b.dataset.creds, values }) });
      toast('সেভ হয়ে গেছে ✅ এখন Accounts থেকে জোড়ো'); render();
    } catch (e) { toast(e.message, true); }
  });
  document.getElementById('ttAudited').onchange = async (e) => {
    await api('/api/settings/tiktok-audited', { method: 'POST', body: JSON.stringify({ audited: e.target.checked }) });
    toast(e.target.checked ? 'TikTok Public পোস্ট চালু' : 'TikTok Private মোডে ফিরলো');
  };
  document.getElementById('changePw').onclick = async () => {
    try {
      await api('/api/auth/change-password', { method: 'POST', body: JSON.stringify({
        current: document.getElementById('pwCur').value, next: document.getElementById('pwNew').value }) });
      toast('পাসওয়ার্ড বদলে গেছে ✅');
    } catch (e) { toast(e.message, true); }
  };
  document.getElementById('logout2').onclick = async () => {
    await api('/api/auth/logout', { method: 'POST' }); location.hash = ''; render();
  };
}

// ---------- router ----------
async function render() {
  try {
    const state = await api('/api/auth/state');
    if (state.setupNeeded || !state.loggedIn) return renderAuth(state.setupNeeded);
    const view = (location.hash.replace('#', '').split('?')[0]) || 'dashboard';
    if (view === 'compose') return viewCompose();
    if (view === 'queue') return viewList('queue', 'Queue', 'শিডিউল করা পোস্টগুলো।', 'queue');
    if (view === 'history') return viewList('history', 'History', 'যা যা পাবলিশ হয়েছে বা ফেইল করেছে।', 'history');
    if (view === 'calendar') return viewCalendar();
    if (view === 'accounts') return viewAccounts();
    if (view === 'settings') return viewSettings();
    return viewDashboard();
  } catch (e) {
    $app.innerHTML = `<div class="auth-wrap"><div class="auth-card"><h1>একটু সমস্যা হয়েছে</h1><p><small>${esc(e.message)}</small></p><button class="btn gold" onclick="location.reload()">আবার চেষ্টা করো</button></div></div>`;
  }
}
window.addEventListener('hashchange', render);
render();
