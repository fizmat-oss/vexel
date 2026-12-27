// Reads posts from Vexel on this PC for the script on TikTok's page (a page script may not read localhost itself).
const SITE = 'http://localhost:5173';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

// Remembers which post a tab was opened for: a TikTok sign-in on the way drops it from the address.
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!sender.tab) return false;
  const key = `tab${sender.tab.id}`;
  (async () => {
    // A link never turns on posting by itself: only this file does (see tick).
    if (m.open && UUID.test(m.open.id)) await chrome.storage.session.set({ [key]: { id: m.open.id, account: m.open.account } });
    const got = (await chrome.storage.session.get(key))[key];
    if (m.stage && got) await chrome.storage.session.set({ [key]: { ...got, stage: m.stage } });
    if (m.take && got && !got.auto) await chrome.storage.session.remove(key);
    if (m.result && got?.auto) await finish(got, m.result.error, sender.tab.id, m.result.later, m.result.samples);
    // The account TikTok says is signed in fills an empty account box. Posting by itself is on unless switched off in the popup.
    if (m.me && !(await local.get('account')).account) await local.set({ account: `@${String(m.me).slice(0, 40)}` });
    // Vexel opened this window because work was waiting: it is closed again once nothing is left (see tick).
    if (m.launched) await local.set({ launched: { windowId: sender.tab.windowId, at: Date.now() } });
    if (m.picture && got?.kind === 'profile') {
      const r = await fetch(`${SITE}/api/ext/picture?id=${got.id}`);
      if (!r.ok) return { error: 'Vexel has no picture for this change.' };
      const b = new Uint8Array(await r.arrayBuffer());
      let s = '';
      for (let i = 0; i < b.length; i += 30000) s += String.fromCharCode(...b.subarray(i, i + 30000));
      return { type: r.headers.get('content-type'), data: btoa(s) };
    }
    return got || null;
  })().then(reply);
  return true; // replies later
});

// ---------- posting by itself ----------
const local = chrome.storage.local, GIVE_UP = 15 * 60000;
const call = async (path, body) => {
  const r = await fetch(SITE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
};
const note = (status) => local.set({ status: `${new Date().toLocaleString()}: ${status}` });

async function finish(job, error, tabId, later, samples) {
  await local.remove('active');
  await chrome.storage.session.remove(`tab${tabId}`);
  await call({ profile: '/api/ext/profile', scout: '/api/ext/scout' }[job.kind] || '/api/ext/result', { id: job.id, account: job.account, error, later, samples }).catch(() => {}); // Vexel notices the silence itself
  await note(error || { profile: 'Profile changed.', scout: 'Scouting done.' }[job.kind] || 'Posted.');
  if (!error || later) chrome.tabs.remove(tabId).catch(() => {}); // a problem stays open to look at; a "later" is no problem
}

let ticking = false;
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    const { on, account, active, launched } = await local.get(['on', 'account', 'active', 'launched']);
    if (active) {
      const open = await chrome.tabs.get(active.tabId).catch(() => null);
      const st = (await chrome.storage.session.get(`tab${active.tabId}`))[`tab${active.tabId}`];
      const what = { profile: 'changed', scout: 'changed' }[active.kind] || 'posted';
      const sure = st && st.stage !== 'clicked' ? `Nothing was ${what}.` : 'Look at TikTok first: it may already be there.';
      if (!open) await finish(active, `The TikTok window was closed. ${sure}`, active.tabId);
      else if (Date.now() - active.at > GIVE_UP) await finish(active, `TikTok's page did not finish: is ${active.account} signed in? ${sure}`, active.tabId);
      return;
    }
    const idle = async () => { // nothing to do: close the window Vexel opened, after a minute for slow starts
      if (launched && Date.now() - launched.at > 60000) { await local.remove('launched'); await chrome.windows.remove(launched.windowId).catch(() => {}); }
    };
    // On unless switched off in the popup: Vexel hands out work only for its automations set to post by themselves.
    if (on === false || !account) return idle();
    const { id, account: name, version, profile, scout } = await call('/api/ext/next', { account, version: chrome.runtime.getManifest().version });
    // Vexel has a newer copy of this folder: load it, once per version.
    if (version && version !== chrome.runtime.getManifest().version && !id && (await local.get('updated')).updated !== version) { await local.set({ updated: version }); chrome.runtime.reload(); return; }
    if (!id && !profile && !scout) return idle();
    // Its own window, without taking the focus: pages in hidden tabs are slowed down.
    const w = await chrome.windows.create({ url: 'about:blank', focused: false, width: 1280, height: 900 });
    const tabId = w.tabs[0].id, job = id ? { id, account: name } : profile ? { ...profile, kind: 'profile' } : { ...scout, kind: 'scout' };
    await chrome.storage.session.set({ [`tab${tabId}`]: { ...job, auto: true, stage: 'new' } });
    await local.set({ active: { ...job, tabId, at: Date.now() } });
    await chrome.tabs.update(tabId, { url: id ? 'https://www.tiktok.com/tiktokstudio/upload' : scout && !profile ? 'https://www.tiktok.com/foryou' : `https://www.tiktok.com/@${encodeURIComponent(job.account.replace(/^@/, ''))}` });
    await note(id ? 'Posting now…' : profile ? 'Changing the profile now…' : 'Scouting TikTok now…');
  } catch (e) { await note(`Vexel could not be reached (${e.message}).`); } finally { ticking = false; }
}
chrome.alarms.create('tick', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(tick);

// Sends the caption, then the video in pieces (messages are limited to 64 MB).
chrome.runtime.onConnect.addListener((port) => port.onMessage.addListener(async ({ id }) => {
  try {
    if (!UUID.test(id)) throw new Error('Unknown post.');
    const get = async (path) => {
      const r = await fetch(SITE + path).catch(() => { throw new Error('Vexel is not running on this PC.'); });
      if (!r.ok) throw new Error('That post no longer exists in Vexel.');
      return r;
    };
    const post = await (await get(`/api/ext/post?id=${id}`)).json();
    // shortcut: the video still crosses to the page as base64 pieces (messages carry text only); a direct page fetch would need CORS for tiktok.com
    const bytes = new Uint8Array(await (await get(`/api/ext/video?id=${id}`)).arrayBuffer());
    port.postMessage({ caption: post.caption, title: post.title });
    for (let i = 0; i < bytes.length; i += 3e6) {
      let s = '';
      for (let j = i; j < Math.min(bytes.length, i + 3e6); j += 30000) s += String.fromCharCode(...bytes.subarray(j, Math.min(bytes.length, i + 3e6, j + 30000)));
      port.postMessage({ piece: btoa(s) });
    }
    port.postMessage({ done: true });
  } catch (e) { port.postMessage({ error: e.message }); }
}));
