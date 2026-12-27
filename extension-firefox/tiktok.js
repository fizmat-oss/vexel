// On TikTok's upload page: adds the Vexel video and caption. It presses Post only for jobs the extension opened
// by itself (turned on in its popup and agreed to in Vexel). Any question or check from TikTok stops it.
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, seconds) {
  for (const end = Date.now() + seconds * 1000; Date.now() < end; await wait(500)) { const x = fn(); if (x) return x; }
  return null;
}

function panel() {
  const host = document.createElement('div'), root = host.attachShadow({ mode: 'closed' });
  host.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647';
  root.innerHTML = `<style>div{font:14px/1.45 system-ui,sans-serif;background:#151a23;color:#eef;padding:14px;border-radius:12px;width:290px;box-shadow:0 6px 30px #0008}
    b{display:block;margin-bottom:4px}textarea{width:100%;box-sizing:border-box;margin:8px 0;height:70px;background:#0c1017;color:#eef;border:1px solid #334;border-radius:8px;padding:6px}
    button{background:#2b6cff;color:#fff;border:0;border-radius:8px;padding:6px 10px;margin-right:6px;cursor:pointer}</style>
    <div role="status"><b>Vexel</b><span></span><textarea readonly hidden aria-label="Caption"></textarea><button hidden>Copy caption</button><button>Close</button></div>`;
  const [copy, close] = root.querySelectorAll('button'), text = root.querySelector('textarea');
  copy.onclick = () => navigator.clipboard.writeText(text.value).then(() => { copy.textContent = 'Copied'; });
  close.onclick = () => host.remove();
  document.documentElement.append(host);
  return { say: (t) => { root.querySelector('span').textContent = t; }, caption: (t) => { text.value = t; text.hidden = copy.hidden = false; } };
}

const load = (id) => new Promise((ok, no) => {
  const port = chrome.runtime.connect(), parts = [];
  let post;
  port.onMessage.addListener((m) => {
    if (m.error) return no(new Error(m.error));
    if (m.piece) return parts.push(Uint8Array.from(atob(m.piece), (c) => c.charCodeAt(0)));
    if (!m.done) { post = m; return undefined; }
    port.disconnect();
    // TikTok starts the caption with the file's name, so the file is named after the caption — whole: in Firefox the
    // caption can't be corrected afterwards (TikTok's editor ignores an add-on's paste and typing), and a browser file
    // name may hold : " ? etc. Only / and \ go (path separators). Chrome's copy still trims the name.
    // The caption itself loses / and \ too, so the file name, TikTok's prefill and what is checked are the same text.
    const caption = post.caption.replace(/[\\/]+/g, ' ').replace(/\s+/g, ' ').trim();
    return ok({ ...post, caption, file: new File(parts, `${caption || 'video'}.mp4`, { type: 'video/mp4' }) });
  });
  port.onDisconnect.addListener(() => no(new Error('The extension was reloaded. Refresh this page.')));
  port.postMessage({ id });
});

const EDITOR = () => document.querySelector('[contenteditable="true"]');
const flat = (s) => s.replace(/\s+/g, '');
let seen = 'no caption box'; // what the box held at the last try, so a failure says why
async function fillCaption(text) {
  // It appears once the video is added (slow when several uploads run at once); TikTok first puts the file name in it.
  const box = await until(EDITOR, 300);
  if (!box) { seen = 'no caption box after 5 minutes'; return false; }
  const ok = () => { seen = box.textContent.slice(0, 80) || '(empty)'; return flat(box.textContent) === flat(text); }; // exactly: never the caption twice, or after the file name
  if (await until(ok, 8)) return true; // TikTok's own start text is already right
  for (let round = 0; round < 3; round++) {
    // Firefox only (this file differs from Chrome's here): a script's paste reaches TikTok's editor with its text hidden
    // (handlePastedText gets null and the box breaks), so no paste; typing rarely takes either (seen 2026-12-06) — the
    // real fix is the file name in load(), which makes TikTok's own start text the caption.
    for (const put of [
      () => document.execCommand('insertText', false, text),
      () => { document.execCommand('delete'); document.execCommand('insertText', false, text); },
      () => { document.execCommand('delete'); box.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: text, bubbles: true, cancelable: true })); },
    ]) {
      box.focus();
      document.execCommand('selectAll'); // what Ctrl+A selects in the box
      await wait(500); // the editor notices the selection a moment later
      await put();
      if (await until(ok, 3)) return true;
    }
    await wait(5000); // TikTok may still be busy with the upload; try the whole thing again
  }
  return false;
}

// The name TikTok's page says is signed in, or null when it does not say.
function signedIn() {
  const scripts = [...document.querySelectorAll('script[type="application/json"]')].map((s) => s.textContent);
  for (const t of scripts) {
    const m = /"(?:user|userInfo|user_info)"\s*:\s*\{[^{}]*?"uniqueId"\s*:\s*"([^"]+)"/.exec(t);
    if (m) return m[1];
  }
  // The upload page names nobody else: one single uniqueId on it is the signed-in account. Only there: on someone
  // else's video or profile, their single uniqueId is not you.
  if (!/^\/(tiktokstudio|creator-center)\/upload/.test(location.pathname)) return null;
  const ids = new Set(scripts.flatMap((t) => [...t.matchAll(/"uniqueId"\s*:\s*"([^"]+)"/g)].map((m) => m[1].toLowerCase())));
  return ids.size === 1 ? [...ids][0] : null;
}
const same = (a, b) => a.replace(/^@/, '').toLowerCase() === b.replace(/^@/, '').toLowerCase();
const POST = /^(post|опубликовать|publicar|veröffentlichen|posten|publier)$/i; // the button's own mark is tried first
const postButton = () => document.querySelector('button[data-e2e="post_video_button"]') || [...document.querySelectorAll('button')].find((b) => POST.test(b.textContent.trim()));
const ready = (b) => b && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && b.getAttribute('data-disabled') !== 'true';
const sent = () => /^\/(tiktokstudio|creator-center)\/content/.test(location.pathname); // where TikTok goes after posting

async function pressPost(p, caption) {
  p.say('Waiting for TikTok to take the video, then posting…');
  if (!await until(() => ready(postButton()), 600)) throw new Error("TikTok's Post button was not found or stayed off. Nothing was posted.");
  await checked(p, 'Nothing was posted.');
  await wait(3000);
  const b = postButton();
  if (flat(EDITOR()?.textContent || '') !== flat(caption)) throw new Error('TikTok changed the caption. Nothing was posted.');
  if (!ready(b)) throw new Error("TikTok's Post button turned off again. Nothing was posted.");
  // Noted first, so it can never be pressed twice; no answer means the time limit ended this job.
  if (!await chrome.runtime.sendMessage({ stage: 'clicked' })) throw new Error('This took too long. Nothing was posted.');
  b.click();
  // TikTok asks "Continue to post?" while its copyright check runs: Cancel, let the check finish, then post.
  if (await until(() => (sent() && 'sent') || (ask() && 'ask') || dismissChecks(), 120) === 'ask') {
    [...ask().querySelectorAll('button')].find((x) => /^cancel$/i.test(x.textContent.trim()))?.click();
    await checked(p, 'Look at the open TikTok window.');
    await wait(2000);
    // Asked again: once the time limit ended this job (Vexel reported it failed), nothing more is pressed.
    if (!await chrome.runtime.sendMessage({ stage: 'clicked' })) throw new Error('This took too long. Look at the open TikTok window: it was not posted.');
    postButton()?.click();
  }
  if (!await until(() => sent() || dismissChecks(), 120)) throw new Error('Post was pressed, but TikTok did not confirm it or asked a question. Look at TikTok first: it may already be there.');
}
// shortcut: English TikTok texts only (the accounts' Studio is English, 2026-12-06); add others if a Studio changes language.
const checking = () => /checking in progress/i.test(document.body.innerText);
const ask = () => [...document.querySelectorAll('[role="dialog"]')].find((d) => /continue to post\?/i.test(d.textContent));
// After Post, TikTok may cover the page with "Turn on automatic content checks?" and not go on to the content list until
// it is answered (2026-12-06: the video was already posted). Cancel changes no setting of the account.
const dismissChecks = () => {
  const d = [...document.querySelectorAll('[role="dialog"]')].find((x) => /automatic content checks/i.test(x.textContent));
  [...(d?.querySelectorAll('button') || [])].find((x) => /^cancel$/i.test(x.textContent.trim()))?.click();
};
// TikTok's own copyright/content check: waited for, never skipped (a strike costs more than ~10 minutes).
async function checked(p, then) {
  if (!checking()) return;
  p.say("Waiting for TikTok's content check (about 10 minutes)…");
  if (!await until(() => !checking(), 1200)) throw new Error(`TikTok's content check did not finish in 20 minutes. ${then}`);
}
const report = (error) => chrome.runtime.sendMessage({ result: { error } });

async function run({ id, account, auto }) {
  const p = panel();
  try {
    p.say('Getting the video from Vexel…');
    const post = await load(id);
    p.caption(post.caption);
    const input = await until(() => document.querySelector('input[type="file"][accept*="video"]') || document.querySelector('input[type="file"]'), 60);
    if (!input) throw new Error('TikTok\'s upload box was not found. Add the video by hand; the caption is below.');
    const add = () => { const d = new DataTransfer(); d.items.add(post.file); input.files = d.files; input.dispatchEvent(new Event('change', { bubbles: true })); };
    // The page must be listening before the video is added; once more if it was not.
    await until(() => document.readyState === 'complete', 60);
    await wait(2000);
    add();
    if (!await until(() => EDITOR() || !input.isConnected, 10)) add();
    p.say('Video added. Filling the caption…');
    const done = await fillCaption(post.caption);
    if (auto) {
      if (!done) throw new Error(`The caption could not be filled (box said: "${seen}"). Nothing was posted.`);
      const name = signedIn();
      // shortcut: TikTok Studio's upload page usually hides the account (seen 2026-12-01), so then this Chrome profile is
      // trusted (Vexel sets up one account per profile); a name it can read must match. Upgrade when a reliable read exists.
      if (name && !same(name, account)) throw new Error(`Signed in as ${name}, not ${account}. Nothing was posted.`);
      // TikTok can put the file's name back while it takes the video: look again, and fill it once more if needed.
      await until(() => ready(postButton()), 600);
      if (!await fillCaption(post.caption)) throw new Error(`The caption could not be filled (box said: "${seen}"). Nothing was posted.`);
      await pressPost(p, post.caption);
      await report();
      return;
    }
    p.say(`${done ? 'Ready.' : 'The caption could not be filled: copy it from here.'} Check the video${account ? ` and that you are signed in as ${account}` : ''}, then press Post yourself. Afterwards press "I posted it" in Vexel.`);
  } catch (e) { p.say(e.message); if (auto) report(e.message); }
}

// ---------- the government's profile changes: name, bio and picture ----------
const POPUP = () => document.querySelector('[data-e2e="edit-profile-popup"]');
// React keeps its own copy of a field's value: set it the way typing does.
function put(field, value) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
}
// The crop window's buttons have no marks: the last unmarked button in the popup is its "Apply".
const cropApply = () => [...(POPUP()?.querySelectorAll('button:not([data-e2e])') || [])].at(-1);

async function editProfile(job, { dry = false, say = () => {} } = {}) {
  const name = signedIn();
  if (name && !same(name, job.account)) throw new Error(`Signed in as ${name}, not ${job.account}. Nothing was changed.`);
  const entry = await until(() => document.querySelector('[data-e2e="edit-profile-entrance"]'), 60);
  if (!entry) throw new Error(`TikTok's Edit profile button was not found: is ${job.account} signed in? Nothing was changed.`);
  entry.click();
  const pop = await until(POPUP, 20);
  if (!pop) throw new Error("TikTok's Edit profile window did not open. Nothing was changed.");
  if (job.picture) {
    say('Adding the new picture…');
    const pic = await chrome.runtime.sendMessage({ picture: true });
    if (!pic?.data) throw new Error(pic?.error || 'The picture could not be loaded from Vexel.');
    const input = pop.querySelector('input[type="file"]'), d = new DataTransfer();
    d.items.add(new File([Uint8Array.from(atob(pic.data), (c) => c.charCodeAt(0))], `avatar.${pic.type.split('/')[1]}`, { type: pic.type }));
    input.files = d.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    const apply = await until(() => { const b = cropApply(); return ready(b) && b; }, 30);
    if (!apply) throw new Error("TikTok's crop window did not open for the picture. Nothing was changed.");
    await wait(1000);
    apply.click();
    if (!await until(() => !cropApply(), 30)) throw new Error("TikTok's crop window did not close. Nothing was changed.");
  }
  // The fields can appear a moment after the window. A name changed in the last 7 days has no box, only a note with a date.
  const nameRow = await until(() => pop.querySelector('[data-e2e="edit-profile-name"]'), 20), bioBox = pop.querySelector('textarea[data-e2e="edit-profile-bio-input"]');
  if (!nameRow) throw new Error("TikTok's name row was not found. Nothing was changed.");
  await wait(1000);
  const nameBox = nameRow.querySelector('input'), wantName = job.name && !(nameBox ? nameBox.value === job.name : nameRow.textContent.includes(job.name));
  if (wantName && !nameBox) { // locked: the rest is still changed, and Vexel tries the name again after TikTok's date
    // The note sits outside the name's row; the earliest date in the window is the name's (the @handle's is 30 days).
    const dates = [...pop.textContent.matchAll(/([A-Z][a-z]{2,8}\.? \d{1,2}, \d{4})/g)].map((m) => Date.parse(m[1])).filter((t) => t > Date.now()).sort((a, b) => a - b);
    job.later = Math.max(dates[0] || 0, Date.now() + 86400000) + 3600000;
  }
  const todo = (wantName && nameBox) || (job.bio && bioBox && bioBox.value !== job.bio) || job.picture;
  const locked = !nameBox || nameBox.disabled || nameBox.readOnly;
  if (wantName && nameBox) put(nameBox, job.name);
  if (job.bio && bioBox && bioBox.value !== job.bio) put(bioBox, job.bio);
  const save = pop.querySelector('[data-e2e="edit-profile-save"]');
  const changed = await until(() => ready(save), 10);
  if (dry || !changed) {
    pop.querySelector('[data-e2e="edit-profile-cancel"]')?.click();
    if (dry) return { name: nameBox.value, bio: bioBox?.value, save: !!changed, locked };
    if (!todo) return null; // it already had this name and bio
    // Typing into the box is not enough: only a Save that turns on means TikTok took it.
    throw new Error(locked ? 'TikTok locks the name for now: it can change once in 7 days. Nothing was changed.' : "TikTok's Save stayed off: it did not take the new name or bio. Nothing was changed.");
  }
  if (!await chrome.runtime.sendMessage({ stage: 'clicked' })) throw new Error('This took too long. Nothing was changed.');
  save.click();
  // A question from TikTok (the name can change once in 7 days) keeps the window open: a person looks.
  if (!await until(() => !POPUP(), 30)) throw new Error('TikTok did not accept the change or asked a question. Look at the open TikTok window: the name can change once in 7 days.');
  // Done only once the profile itself shows the new name.
  const title = () => document.querySelector('[data-e2e="user-title"]')?.textContent.trim();
  if (wantName && nameBox && !await until(() => title() === job.name, 20)) throw new Error(`TikTok closed the window, but the profile still says "${title() || '?'}". Look at the TikTok window.`);
  return null;
}

async function runProfile(job) {
  const p = panel();
  try {
    p.say('Vexel is changing this profile…');
    await until(() => document.readyState === 'complete', 60);
    await wait(2000);
    await editProfile(job, { say: p.say });
    if (job.later) {
      const when = new Date(job.later).toLocaleDateString();
      p.say(`TikTok locks the name until ${when}. Everything else is done; Vexel tries the name again then.`);
      chrome.runtime.sendMessage({ result: { error: `TikTok locks the name for now (once in 7 days). Vexel tries again after ${when}.`, later: job.later } });
      return;
    }
    p.say('Profile changed.');
    report();
  } catch (e) { p.say(e.message); report(e.message); }
}

// ---------- the Scout: reads the For You feed and the comments under each video (read-only: no likes, follows or comments) ----------
// TikTok's own marks; when its page changes, this is the one place to fix. The feed shows one video at a time: its
// details sit in a shared overlay (checked on the live page, 2026-12-02), not inside the article. The comment marks are
// from memory: logged out, TikTok does not show comments, so they were not seen.
const SEL = { layer: '[data-e2e="anchoring-description-layer"], [data-e2e="video-desc"]', author: '[data-e2e="cinema-creator-identity"] a[href^="/@"], [data-e2e="video-author-uniqueid"]', like: '[data-e2e="like-count"]', count: '[data-e2e="comment-count"]',
  icon: '[data-e2e="comment-icon"]', comment: '[data-e2e="comment-level-1"]', commentLike: '[data-e2e="comment-like-count"]', next: '[data-e2e="feed-navigation-next"], [data-e2e="arrow-right"]', ask: '#login-modal, [data-e2e="modal-close-inner-button"], [id*="captcha"], [class*="captcha"]' };
const txt = (sel) => document.querySelector(sel)?.textContent.trim() || '';
const firstComment = () => document.querySelector(SEL.comment)?.textContent || '';
function likesOf(el) { for (let n = el, i = 0; n && i < 5; n = n.parentElement, i++) { const l = n.querySelector(SEL.commentLike); if (l) return l.textContent.trim(); } return ''; }
function readVideo() {
  const layer = document.querySelector(SEL.layer), a = document.querySelector(SEL.author);
  return {
    author: (a?.getAttribute('href') || a?.textContent || '').replace(/^\/?@/, '').trim(),
    caption: (layer?.innerText || '').split('\n').slice(layer?.matches('[data-e2e="anchoring-description-layer"]') ? 1 : 0).join(' ').replace(/\s+/g, ' ').trim(), // the first line is the creator's name
    tags: [...(layer?.querySelectorAll('a[href*="/tag/"]') || [])].map((x) => x.textContent.trim().replace(/^#/, '')),
    likes: txt(SEL.like), commentCount: txt(SEL.count),
    comments: [...document.querySelectorAll(SEL.comment)].slice(0, 10).map((c) => ({ text: c.textContent.trim(), likes: likesOf(c) })),
  };
}
async function runScout(job) {
  const p = panel(), samples = [], stop = (e) => chrome.runtime.sendMessage({ result: { error: e, samples } });
  try {
    p.say('The Scout is reading TikTok…');
    await until(() => document.readyState === 'complete', 60);
    if (!await until(() => document.querySelector(SEL.like), 30)) return stop("TikTok's feed was not found: is this account signed in, or did TikTok change its page?");
    for (let i = 0; i < (job.videos || 12); i++) {
      if (document.querySelector(SEL.ask)) { if (samples.length) break; return stop('TikTok asked to sign in or solve a check. Look at the open TikTok window.'); }
      const before = firstComment();
      p.say(`Reading video ${i + 1}…`);
      await wait(1500 + Math.random() * 1500);
      // The comment panel stays open from one video to the next; open it when it did not follow.
      if (!firstComment() || firstComment() === before) document.querySelector(SEL.icon)?.click();
      await until(() => firstComment() && firstComment() !== before, 8);
      await wait(1000);
      const v = readVideo();
      if (v.caption || v.comments.length) samples.push(v);
      document.querySelector(SEL.next)?.click() || document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40, bubbles: true }));
      await wait(3000 + Math.random() * 3000); // a person watches a little before scrolling on
    }
    if (!samples.length) return stop("TikTok's page showed no videos or comments: it may have changed, or this account is not signed in.");
    p.say(`Read ${samples.length} videos.`);
    chrome.runtime.sendMessage({ result: { samples } });
  } catch (e) { p.say(e.message); stop(e.message); }
}

(async () => {
  const h = new URLSearchParams(location.hash.slice(1)), id = h.get('growthlab');
  if (h.has('clipnaut-close')) chrome.runtime.sendMessage({ launched: true });
  addEventListener('load', () => { const me = signedIn(); if (me) chrome.runtime.sendMessage({ me }); });
  if (/^\/(foryou)?$/.test(location.pathname)) {
    const job = await chrome.runtime.sendMessage({});
    if (job?.kind === 'scout' && job.auto && job.stage !== 'clicked') runScout(job);
    return;
  }
  if (/^\/@/.test(location.pathname)) {
    const job = await chrome.runtime.sendMessage({});
    if (job?.kind === 'profile' && job.auto && job.stage !== 'clicked') runProfile(job);
    return;
  }
  if (id) await chrome.runtime.sendMessage({ open: { id, account: (h.get('account') || '').slice(0, 60) } });
  if (sent()) {
    const job = await chrome.runtime.sendMessage({});
    if (job?.auto && job.stage === 'clicked') report();
    return;
  }
  if (!/^\/(tiktokstudio|creator-center)\/upload/.test(location.pathname)) return;
  const job = await chrome.runtime.sendMessage({ take: true });
  if (!job) return;
  if (job.auto && job.stage === 'clicked') return; // the page reloaded after Post: wait for TikTok or the time limit
  run(job);
})();
