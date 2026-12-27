// Firefox copy of ../extension/background.js: one Firefox holds every TikTok account, each in its own container
// (TikTok 1, TikTok 2, ...), instead of one Chrome profile per account. tiktok.js is Chrome's file except how it types the caption (see fillCaption).
const SITE = 'http://localhost:5173';
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const local = chrome.storage.local, GIVE_UP = 35 * 60000, LEARN_AGAIN = 6 * 3600000;
const log = (...a) => console.log('[clipnaut]', ...a);
// boxes: { "firefox-container-1": { account: "@name", tried: time } }: which TikTok account is signed in where.
const boxes = async () => (await local.get('boxes')).boxes || {};
const home = (path) => /^\/(foryou|explore)?$/.test(path); // the signed-in account is read only here (see learn); some accounts land on /explore

chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (!sender.tab) return false;
  const key = `tab${sender.tab.id}`, box = sender.tab.cookieStoreId;
  (async () => {
    if (m.open && UUID.test(m.open.id)) await chrome.storage.session.set({ [key]: { id: m.open.id, account: m.open.account } });
    const got = (await chrome.storage.session.get(key))[key];
    if (m.stage && got) await chrome.storage.session.set({ [key]: { ...got, stage: m.stage } });
    if (m.take && got && !got.auto) await chrome.storage.session.remove(key);
    if (m.result && got?.auto) await finish(got, m.result.error, sender.tab.id, m.result.later, m.result.samples);
    // A container learns its account from TikTok's home page; on a profile page the name found could be someone else's.
    if (m.me && box?.startsWith('firefox-container-') && home(new URL(sender.tab.url).pathname)) {
      const all = await boxes();
      const handle = `@${String(m.me).slice(0, 40)}`;
      const cur = all[box] || {};
      const changed = !cur.account || cur.account !== handle;
      if (changed || cur.agentId || cur.pendingAccount) {
        const previousAccount = cur.account || '';
        const pendingAccount = cur.pendingAccount || '';
        const agentId = cur.agentId || '';
        // Auto-rebind both on initial signup AND whenever the user later renames their TikTok @username inside this container.
        // Kept in the box until Vexel answers: a lost call (Vexel restarting) used to leave posts on the old name forever.
        const rebind = (agentId || pendingAccount || (previousAccount && previousAccount.toLowerCase() !== handle.toLowerCase()))
          ? { agentId: agentId || cur.rebind?.agentId || '', expectedAccount: cur.rebind?.expectedAccount || pendingAccount || previousAccount }
          : cur.rebind;
        all[box] = { ...cur, account: handle, pendingAccount: '', agentId: '', awaitingSignup: false, signupWindowId: 0, rebind };
        await local.set({ boxes: all });
        log('learned', box, handle);
        call('/api/ext/alive', { account: handle, version: chrome.runtime.getManifest().version, browser: 'firefox' }).catch(() => {});
        sendRebinds();
      }
      const { learning } = await local.get('learning');
      if (learning?.box === box) { await local.remove('learning'); chrome.windows.remove(learning.windowId).catch(() => {}); }
    }
    if (m.learnFailed) {
      await local.set({ learnFailed: { box, ...m.learnFailed, at: Date.now() } });
      const cur = (await boxes())[box];
      if (m.learnFailed.login && cur?.account) {
        call('/api/ext/session-expired', { account: cur.account, reason: 'TikTok showed login button' }).catch(() => {});
      }
    }
    if (m.launched) await local.set({ launched: { windowId: sender.tab.windowId, tabId: sender.tab.id, at: Date.now() } });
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
  return true;
});

const call = async (path, body) => {
  const r = await fetch(SITE + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error);
  return j;
};
// Tell Vexel about renamed accounts until it answers. Network/HTML failures retry; a refusal from Vexel is final.
const sendRebinds = async () => {
  for (const [box, b] of Object.entries(await boxes())) {
    if (!b.rebind || !b.account) continue;
    let done = true;
    await call('/api/ext/bind-account', { ...b.rebind, actualAccount: b.account })
      .catch((e) => { if (e.name !== 'Error') done = false; else log('rebind refused', b.account, e.message); });
    if (!done) continue;
    const all = await boxes();
    if (all[box]?.rebind === undefined || all[box].account !== b.account) continue;
    delete all[box].rebind;
    await local.set({ boxes: all });
  }
};
const note = (status) => { log(status); return local.set({ status: `${new Date().toLocaleString()}: ${status}` }); };

async function finish(job, error, tabId, later, samples) {
  await local.remove('active');
  await chrome.storage.session.remove(`tab${tabId}`);
  const r = await call({ profile: '/api/ext/profile', scout: '/api/ext/scout' }[job.kind] || '/api/ext/result', { id: job.id, account: job.account, error, later, samples }).catch(() => null);
  await note(error || { profile: 'Profile changed.', scout: 'Scouting done.' }[job.kind] || `Posted for ${job.account}.`);
  // The next post now, not at the next half minute, and before this window goes: closing the last window quits Firefox, with that post taken.
  await tick();
  // handoff after an error: Vexel hands the post out again, in a new window.
  if (!error || later || r?.status === 'handoff') chrome.windows.remove((await chrome.tabs.get(tabId).catch(() => ({}))).windowId ?? -1).catch(() => {});
  // Vexel looks this one up on the profile by itself. Left open, the window kept Firefox and its memory; 15 minutes let a slow post end.
  else if (/did not confirm/.test(error)) chrome.alarms.create(`close${tabId}`, { delayInMinutes: 15 });
}
async function closeLeft(tabId) {
  await tick(); // first, for the same reason
  const t = await chrome.tabs.get(tabId).catch(() => null);
  if (/^https:\/\/www\.tiktok\.com\/(tiktokstudio|creator-center)\//.test(t?.url || '')) await chrome.tabs.remove(tabId).catch(() => {});
}

// A TikTok container with no account yet: open TikTok's home page in it once, and let tiktok.js say who is signed in.
async function learn(all) {
  const { learning } = await local.get('learning');
  if (learning) {
    if (Date.now() - learning.at < 60000) return true;
    await local.remove('learning');
    await chrome.windows.remove(learning.windowId).catch(() => {});
    log('no TikTok account found in', learning.box);
    return false;
  }
  const ids = await chrome.contextualIdentities.query({}).catch(() => []);
  const box = ids.find((c) => {
    const info = all[c.cookieStoreId];
    if (!/tiktok/i.test(c.name) || info?.account) return false;
    if (info?.awaitingSignup && Date.now() - (info.tried || 0) < 24 * 3600000) return false;
    return Date.now() - (info?.tried || 0) > LEARN_AGAIN;
  });
  if (!box) return false;
  all[box.cookieStoreId] = { ...all[box.cookieStoreId], tried: Date.now() };
  await local.set({ boxes: all });
  const w = await chrome.windows.create({ url: 'https://www.tiktok.com/', cookieStoreId: box.cookieStoreId, width: 1100, height: 800 });
  await local.set({ learning: { box: box.cookieStoreId, windowId: w.id, at: Date.now() } });
  log('learning', box.name);
  return true;
}

const COLORS = ['blue', 'turquoise', 'green', 'yellow', 'orange', 'red', 'pink', 'purple'];
const sameHandle = (a, b) => !!a && !!b && String(a).replace(/^@/, '').toLowerCase() === String(b).replace(/^@/, '').toLowerCase();
const ackCmd = (body) => call('/api/ext/firefox-cmd-done', body).catch(() => {});
let checkingCmd = false;
// One-click or automatic "Open New TikTok Container" from Vexel's Launch Channel wizard.
async function checkCmd() {
  if (checkingCmd) return false;
  checkingCmd = true;
  let command = null;
  try {
    const r = await fetch(`${SITE}/api/ext/firefox-cmd`);
    if (!r.ok) return false;
    ({ command } = await r.json());
    if (!command || command.kind !== 'signup') return false;
    const ids = await chrome.contextualIdentities.query({}).catch(() => []);
    const all = await boxes();
    const labelSuffix = command.label ? `· ${command.label.toLowerCase()}` : '';
    // Reuse an existing container for this account/agent/label so repeated clicks never create empty duplicates.
    let box = ids.find((c) => sameHandle(all[c.cookieStoreId]?.account, command.account))
      || ids.find((c) => {
        const info = all[c.cookieStoreId];
        if (!/tiktok/i.test(c.name) || info?.account) return false;
        if (command.agentId && info?.agentId === command.agentId) return true;
        if (sameHandle(info?.pendingAccount, command.account)) return true;
        if (labelSuffix && c.name.toLowerCase().endsWith(labelSuffix)) return true;
        return false;
      });
    if (!box) {
      const nums = ids.map((c) => Number(/tiktok\s*(\d+)/i.exec(c.name)?.[1] || 0)).filter(Boolean);
      const next = (nums.length ? Math.max(...nums) : ids.filter((c) => /tiktok/i.test(c.name)).length) + 1;
      const name = command.label ? `TikTok ${next} · ${command.label}` : `TikTok ${next}`;
      box = await chrome.contextualIdentities.create({ name, color: COLORS[(next - 1) % COLORS.length], icon: 'circle' });
    }
    const prev = all[box.cookieStoreId] || {};
    const urls = Array.isArray(command.urls) && command.urls.length ? command.urls : [command.url || 'https://www.tiktok.com/signup/phone-or-email/email'];
    await local.remove('launched'); // keep Firefox open while the user signs up
    // If the signup window for this container is already open, focus it instead of opening a duplicate window.
    let w = prev.signupWindowId ? await chrome.windows.get(prev.signupWindowId, { populate: true }).catch(() => null) : null;
    if (w) {
      await chrome.windows.update(w.id, { focused: true, state: w.state === 'minimized' ? 'normal' : w.state, drawAttention: true }).catch(() => {});
      const hasTikTok = (w.tabs || []).find((t) => /tiktok\.com/i.test(t.url || ''));
      if (hasTikTok) await chrome.tabs.update(hasTikTok.id, { active: true }).catch(() => {});
      else await chrome.tabs.create({ windowId: w.id, url: urls[0], cookieStoreId: box.cookieStoreId, active: true }).catch(() => {});
    } else {
      w = await chrome.windows.create({ url: urls[0], cookieStoreId: box.cookieStoreId, width: 1240, height: 880, focused: true });
      await chrome.windows.update(w.id, { focused: true, drawAttention: true }).catch(() => {});
      for (const extraUrl of urls.slice(1)) {
        await chrome.tabs.create({ windowId: w.id, url: extraUrl, cookieStoreId: box.cookieStoreId, active: false }).catch(() => {});
      }
    }
    all[box.cookieStoreId] = {
      ...prev,
      account: prev.account || '',
      pendingAccount: prev.account ? '' : (command.account || prev.pendingAccount || ''),
      agentId: prev.account ? '' : (command.agentId || prev.agentId || ''),
      email: command.email || prev.email || '',
      awaitingSignup: !prev.account,
      signupWindowId: w.id,
      tried: Date.now(), // keep learn() from hijacking and auto-closing this signup container
    };
    await local.set({ boxes: all });
    await note(`Opened container "${box.name}" for TikTok sign-in.`);
    await ackCmd({ id: command.id, ok: true, container: box.name, windowId: w.id });
    return true;
  } catch (e) {
    if (command?.id) {
      await note(`Could not open TikTok sign-in: ${e?.message || e}`).catch(() => {});
      await ackCmd({ id: command.id, ok: false, error: e?.message || String(e) });
    }
    return false;
  } finally {
    checkingCmd = false;
  }
}

// Accounts whose container was deleted: they must never take a post (its window cannot open, so the post was lost
// without a word). Vexel is told, until the account is signed in again in another container or 14 days pass.
async function dropGone(all) {
  const ids = await chrome.contextualIdentities.query({}).catch(() => []);
  if (!ids.length) return; // containers could not be read: change nothing
  const there = (box) => ids.some((c) => c.cookieStoreId === box);
  let changed = false;
  for (const [box, b] of Object.entries(all)) {
    if (there(box)) { if (b.gone) { delete b.gone; changed = true; } continue; }
    const again = Object.entries(all).some(([k, x]) => there(k) && sameHandle(x.account, b.account));
    if (!b.account || again || Date.now() - (b.gone || Date.now()) > 14 * 86400000) { delete all[box]; changed = true; continue; }
    if (!b.gone) { b.gone = Date.now(); changed = true; }
    await call('/api/ext/session-expired', { account: b.account, reason: 'its Firefox container was deleted' }).catch(() => {});
  }
  if (changed) await local.set({ boxes: all });
}

let ticking = false;
async function tick() {
  if (ticking) return;
  ticking = true;
  try {
    if (await checkCmd()) return;
    await sendRebinds();
    const { active, launched } = await local.get(['active', 'launched']);
    if (active) {
      const open = await chrome.tabs.get(active.tabId).catch(() => null);
      const st = (await chrome.storage.session.get(`tab${active.tabId}`))[`tab${active.tabId}`];
      const what = { profile: 'changed', scout: 'changed' }[active.kind] || 'posted';
      const sure = st && st.stage !== 'clicked' ? `Nothing was ${what}.` : 'Look at TikTok first: it may already be there.';
      if (!open) await finish(active, `The TikTok window was closed. ${sure}`, active.tabId);
      else if (Date.now() - active.at > GIVE_UP) await finish(active, `TikTok's page did not finish: is ${active.account} signed in? ${sure}`, active.tabId);
      // The other accounts keep checking in while this job runs (uploads can take 15+ min on a slow line), so Vexel
      // neither warns that Firefox is silent nor hands their posts to Chrome. /alive hands nothing out.
      else for (const { account, on, gone } of Object.values(await boxes())) if (account && on !== false && !gone) await call('/api/ext/alive', { account, version: chrome.runtime.getManifest().version, browser: 'firefox' }).catch(() => {});
      return;
    }
    const all = await boxes();
    await dropGone(all);
    // Vexel opened Firefox for work that is done: closing that window quits Firefox and frees its memory — but only
    // when the window holds nothing of the user's (they may browse in it); then just Vexel's own tab goes.
    const idle = async () => {
      if (!launched || Date.now() - launched.at <= 60000) return;
      await local.remove('launched');
      const tabs = await chrome.tabs.query({ windowId: launched.windowId }).catch(() => []);
      const ours = (t) => t.id === launched.tabId || /#clipnaut-close$/.test(t.url || '') || /^about:(home|newtab|blank)$/.test(t.url || '');
      if (tabs.length && tabs.every(ours)) await chrome.windows.remove(launched.windowId).catch(() => {});
      else if (launched.tabId) await chrome.tabs.remove(launched.tabId).catch(() => {});
    };
    // Each account asks in turn (so Vexel sees each one); the first with work gets it. One job at a time keeps memory low.
    const mine = chrome.runtime.getManifest().version;
    for (const [box, { account, on, gone }] of Object.entries(all)) {
      if (!account || on === false || gone) continue;
      const { id, account: name, version, profile, scout } = await call('/api/ext/next', { account, version: mine, browser: 'firefox' });
      if (version && version !== mine && !id && (await local.get('updated')).updated !== version) { await local.set({ updated: version }); chrome.runtime.reload(); return; }
      if (!id && !profile && !scout) continue;
      const job = id ? { id, account: name } : profile ? { ...profile, kind: 'profile' } : { ...scout, kind: 'scout' };
      let w;
      try { w = await chrome.windows.create({ url: 'about:blank', cookieStoreId: box, width: 1280, height: 900 }); } catch (e) {
        await finish(job, `Firefox could not open a window for ${job.account} (${e.message}). Nothing was posted.`, -1); // already taken from Vexel: it must hear back
        return;
      }
      const tabId = w.tabs[0].id;
      await chrome.storage.session.set({ [`tab${tabId}`]: { ...job, auto: true, stage: 'new' } });
      await local.set({ active: { ...job, tabId, at: Date.now() } });
      await chrome.tabs.update(tabId, { url: id ? 'https://www.tiktok.com/tiktokstudio/upload' : scout && !profile ? 'https://www.tiktok.com/foryou' : `https://www.tiktok.com/@${encodeURIComponent(job.account.replace(/^@/, ''))}` });
      await note(id ? `Posting now for ${job.account}…` : profile ? 'Changing the profile now…' : 'Scouting TikTok now…');
      return;
    }
    if (await learn(all)) return; // after the posts: it takes up to a minute for each container without an account
    await idle();
  } catch (e) { await note(`Vexel could not be reached (${e.message}).`); } finally { ticking = false; }
}
// Each Firefox start looks again for accounts not found yet (the user may have signed in since).
const relearn = async () => {
  const all = await boxes();
  for (const b of Object.values(all)) if (!b.awaitingSignup) delete b.tried;
  await local.set({ boxes: all });
  await local.remove('learning');
  checkCmd();
  setTimeout(checkCmd, 1500);
  tick(); // Vexel opened Firefox because a post waits
};
chrome.runtime.onStartup.addListener(relearn);
chrome.runtime.onInstalled.addListener(relearn);
setInterval(checkCmd, 2000);
chrome.alarms.create('tick', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener((a) => (a?.name?.startsWith('close') ? closeLeft(+a.name.slice(5)) : tick()));
checkCmd();

// Sends the caption, then the video in pieces.
chrome.runtime.onConnect.addListener((port) => port.onMessage.addListener(async ({ id }) => {
  try {
    if (!UUID.test(id)) throw new Error('Unknown post.');
    const get = async (path) => {
      const r = await fetch(SITE + path).catch(() => { throw new Error('Vexel is not running on this PC.'); });
      if (!r.ok) throw new Error('That post no longer exists in Vexel.');
      return r;
    };
    const post = await (await get(`/api/ext/post?id=${id}`)).json();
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
