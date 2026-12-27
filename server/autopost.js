// Generate & post: AI writes the title, description, tags, caption and thumbnail from what is said in the video,
// then it is posted now or at a set time. Automations do this for new Shorts clips, or pick long YouTube videos
// in a niche and make the clips themselves, on the chosen days and times.
// Each post lives in <data folder>/posts/<id>/ (post.json, video.mp4, thumb). Automations: <data folder>/posts/automations.json.
import crypto from 'node:crypto';
import { MAX_CLIP, MIN_CLIP } from '../shared/clipLength.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { generate } from './ai.js';
import { imageBytes } from './image.js';
import { run } from './ffmpeg.js';
import { checkId } from './voices.js';
import { cleanFx } from './effects.js';
import * as banners from './banners.js';
import * as under from './under.js';
import { getSettings, youtubeKey } from './settings.js';
import { cached } from './cache.js';
import { outliers, resolveChannelId, videosWithChannels, yt } from './youtube.js';
import { uploadVideo, setThumbnailBytes } from './youtubeAuth.js';
import * as shorts from './shorts.js';
import * as studio from './studio.js';
import * as radar from './radar.js';
import { chromeMay } from './chrome.js';
import * as guard from './guard.js';
import * as results from './results.js';
import * as winnerLoop from './winnerLoop.js';
import * as tiktok from './tiktok.js';
import * as scout from './scout.js';
import * as firefox from './firefoxAddon.js';
import * as warmup from './warmup.js';
import { clampInt, normalizeTimes, warmupTimesForDay, deterministicJitterMs } from './channelParams.js';
import { DATA, writeJson } from './paths.js';

const ROOT = process.env.GROWTHLAB_POSTS || path.join(DATA, 'posts'); // the variable is for tests
fs.mkdirSync(ROOT, { recursive: true });
const AUTOS = path.join(ROOT, 'automations.json');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const dir = (id) => path.join(ROOT, checkId(id));
// Our own write forgets the remembered copy: Windows can give two quick writes the same time stamp (see posts()).
const save = (file, x) => { writeJson(file, x); if (path.basename(file) === 'post.json') known.delete(path.basename(path.dirname(file))); };
const read = (id) => { try { return JSON.parse(fs.readFileSync(path.join(dir(id), 'post.json'), 'utf8')); } catch (e) { throw e.code === 'ENOENT' ? fail('That post no longer exists.', 404) : e; } };
const update = (id, patch) => { const p = { ...read(id), ...patch }; save(path.join(dir(id), 'post.json'), p); return p; };
export const videoPath = (id) => { const f = path.join(dir(id), 'video.mp4'); if (read(id).videoGone) throw fail('This video was cleaned up after posting.', 404); return f; };
export const thumb = (id) => { const f = path.join(dir(id), 'thumb'); if (!fs.existsSync(f)) throw fail('No thumbnail yet.', 404); return { file: f, type: read(id).thumbType }; };
// What the extension uploads: the smaller copy when one was made (see shrink), else the video itself.
export const extVideo = (id) => { const small = path.join(dir(id), 'small.mp4'); return fs.existsSync(small) ? small : videoPath(id); };
// Every post, newest first. Posts are kept in memory and a file is parsed again only when it changed (its time stamp),
// so the clock (every 20 s, many calls) stays fast with thousands of posts. Frozen: a caller that tried to change a
// shared post would fail loudly instead of changing it for everyone.
const known = new Map();
export const posts = () => fs.readdirSync(ROOT).flatMap((id) => {
  const f = path.join(ROOT, id, 'post.json');
  let at;
  try { const st = fs.statSync(f); at = `${st.mtimeMs}:${st.ino}:${st.size}`; } catch { known.delete(id); return []; } // ino: every save is a new file (renamed in)
  const k = known.get(id);
  if (k?.at === at) return [k.post];
  try { const post = Object.freeze(JSON.parse(fs.readFileSync(f, 'utf8'))); known.set(id, { at, post }); return [post]; } catch { return []; }
}).sort((a, b) => b.createdAt - a.createdAt);
export const automations = () => { try { return JSON.parse(fs.readFileSync(AUTOS, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return []; throw e; } };
export const list = () => {
  const jobs = shorts.list();
  const step = (a) => { const j = jobs.find((x) => x.id === a.run?.job); return j ? `${j.step} ${j.progress || ''}`.trim() : ''; };
  return { posts: posts(), automations: automations().map((a) => ({ ...a, step: step(a) })) };
};

// ---------- writing ----------
const oneLine = (v, max) => String(v || '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, max).trim();
// Models ignore length rules, so YouTube's and TikTok's limits are applied here.
export function tidyWriting(w) {
  const tags = [];
  for (const t of (w.tags || []).map((x) => oneLine(x, 60).replace(/[#,"]/g, '')).filter(Boolean)) if ([...tags, t].join(',').length <= 450 && !tags.includes(t)) tags.push(t);
  return {
    title: oneLine(w.title, 100), description: String(w.description || '').replace(/[<>]/g, '').trim().slice(0, 4900), tags: tags.join(', '),
    caption: oneLine(w.caption, 2000), thumbPrompt: oneLine(w.thumbnailPrompt, 700),
  };
}

let queue = Promise.resolve(); // one at a time: speech-to-text and image limits
function write(id, after = () => {}, tries = 0) {
  update(id, { status: 'writing', step: 'Waiting', error: null });
  queue = queue.then(async () => {
    try {
      let p = update(id, { step: 'Reading what is said in the video' });
      if (p.text == null) p = update(id, { text: await shorts.speechText(videoPath(id), dir(id)) });
      update(id, { step: 'AI is writing the title, description and tags' });
      const w = tidyWriting(await generate('post', { spokenInVideo: p.text.slice(0, 6000) || '(no speech)', videoName: p.name, vertical: p.vertical, trendingOnTikTok: scout.hashtags() }, { strong: true }));
      if (p.credit) w.description = `${w.description}

${p.credit}`;
      if (p.ai && !/#aigenerated/i.test(w.caption)) w.caption = `${w.caption} #AIgenerated`.trim(); // TikTok asks for a label
      if (!w.title) throw fail('The AI returned no title. Try again.', 502);
      if (p.prefix) { w.title = `${p.prefix} ${w.title}`.slice(0, 100); w.caption = `${p.prefix} ${w.caption}`.trim(); } // "Part 2:"
      update(id, { ...w, step: 'Making the thumbnail' });
      const note = await makeThumb(id, w.thumbPrompt || w.title).then(() => null, (e) => `No thumbnail: ${e.message}`);
      const tt = Object.fromEntries(Object.entries(p.tt).map(([acc, o]) => [acc, { ...o, caption: o.caption || w.caption }]));
      update(id, { step: 'Checking the video' });
      const others = posts().filter((x) => x.id !== id && x.twin !== id && ['review', 'scheduled', 'handoff', 'posting', 'posted'].includes(x.status));
      const cfg = getSettings();
      const safety = guard.analyzeSafety({ text: p.text, title: w.title, description: w.description, caption: w.caption, adult18: !!p.adult18?.ai });
      const problems = await guard.check(videoPath(id), { ...read(id), ...w, ...safety }, others, cfg.blockedWords, { skipAdult18: cfg.skipAdult18 === 'on' }).catch(() => []); // a failed check must not lose the post
      if (p.warning) problems.push(p.warning);
      after(update(id, { status: 'review', step: '', note, tt, problems, profanity: safety.profanity, adult18: safety.adult18 }));
    } catch (e) {
      if (!fs.existsSync(dir(id))) return;
      // The internet dropped (the AI or the picture service could not be reached): again in 2 minutes, 3 times.
      if (isOffline(e.message) && tries < 3) { update(id, { step: 'No internet for a moment. Trying again in 2 minutes.' }); setTimeout(() => write(id, after, tries + 1), 120000).unref(); return; }
      update(id, { status: 'error', step: '', error: e.message });
    }
  });
}

async function makeThumb(id, prompt) {
  const p = read(id), img = await imageBytes(prompt, crypto.randomInt(1e9), ...(p.vertical ? [768, 1344] : [1280, 720]));
  fs.writeFileSync(path.join(dir(id), 'thumb'), img.bytes);
  return update(id, { thumbPrompt: prompt, thumbType: img.type, thumbAt: Date.now() });
}
export function newThumb({ id, prompt }) {
  if (['posting', 'posted', 'writing'].includes(read(id).status)) throw fail('This post cannot be changed now.');
  return makeThumb(id, oneLine(prompt, 700));
}

const base = (name) => ({ id: crypto.randomUUID(), createdAt: Date.now(), name: oneLine(name, 120) || 'Video', status: 'writing', step: 'Waiting', at: null, yt: [], tt: {}, ig: [], ext: [], privacy: 'private', kids: false, results: {}, errors: {} });

async function begin(p, put, after) {
  fs.mkdirSync(dir(p.id));
  try {
    await put(path.join(dir(p.id), 'video.mp4'));
    const m = await banners.probe(path.join(dir(p.id), 'video.mp4'));
    save(path.join(dir(p.id), 'post.json'), { ...p, vertical: m.height > m.width, seconds: m.duration });
  } catch (e) {
    fs.rmSync(dir(p.id), { recursive: true, force: true });
    throw e.status ? e : fail('That file could not be read as a video.');
  }
  write(p.id, after);
  return read(p.id);
}

// The clip is copied, so re-doing or deleting the Shorts job later never changes what gets posted.
export function fromClip({ job, clip }, extra = {}, after) {
  const c = shorts.clipInfo(job, clip);
  return begin({ ...base(c.title), clip: `${job}:${clip}`, ...(c.score != null && { clipScore: c.score }), text: c.text, ...(c.profanity && { profanity: c.profanity }), ...(c.adult18 && { adult18: c.adult18 }), ...(c.signals && { signals: c.signals }), ...(c.ai && { ai: true }), ...(c.credit && { credit: c.credit }), ...(c.warning && { warning: c.warning }), ...extra }, (f) => fs.promises.copyFile(c.file, f), after);
}
export const fromFile = (file, extra, after) => begin({ ...base(extra.name), ...extra }, (f) => fs.promises.copyFile(file, f), after);
export function fromUpload(req, name) {
  const size = Number(req.headers['content-length']);
  if (!size) throw fail('No video file received.');
  if (size > 4e9) throw fail('Videos can be up to 4 GB.', 413);
  return begin(base(name), (f) => pipeline(req, fs.createWriteStream(f)));
}
export function rewrite({ id }) {
  const p = read(id), a = automations().find((x) => x.id === p.autoId);
  if (!['review', 'error'].includes(p.status)) throw fail('This post cannot be rewritten now.');
  write(id, a ? (q) => plan(a, q) : undefined); // an automation's post goes back to its schedule
  return read(id);
}

// ---------- saving and scheduling ----------
const PRIVACY = ['private', 'unlisted', 'public'];
const bools = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k] === true]));
const ttOptions = (tt) => Object.fromEntries(Object.entries(tt || {}).slice(0, 10).map(([id, o]) => [tiktok.checkId(id),
  { privacy: String(o.privacy || ''), caption: String(o.caption || '').slice(0, 2200), ...bools(o, ['comment', 'duet', 'stitch', 'consent']) }]));
const words = (v, n) => [...new Set(String(v || '').split(/[,\n]/).map((x) => oneLine(x, 100)).filter(Boolean))].slice(0, n);
// ext: TikTok accounts (just names) posted to with the browser extension; extAuto: the extension also presses Post.
const igIds = (ig) => [...new Set((Array.isArray(ig) ? ig : []).map((id) => tiktok.checkId(String(id))))].slice(0, 10);
const targets = (b) => ({ ext: words(b.ext, 10), extAuto: b.extAuto === true, yt: [...new Set((b.yt || []).map(String))].slice(0, 20), tt: ttOptions(b.tt), ig: igIds(b.ig), privacy: PRIVACY.includes(b.privacy) ? b.privacy : 'private', kids: b.kids === true });
const ttParams = (account, o) => new URLSearchParams({ ...o, account });

export function checkReady(p) {
  if (!p.yt.length && !Object.keys(p.tt).length && !(p.ig?.length) && !(p.extAuto && p.ext?.length)) throw fail('Choose at least one account.');
  const known = getSettings().youtubeAccounts.map((a) => a.id);
  if (p.yt.some((id) => !known.includes(id))) throw fail('A chosen YouTube channel is no longer connected.');
  if (p.yt.length && !p.title) throw fail('Add a title.');
  for (const [id, o] of Object.entries(p.tt)) tiktok.postBody(ttParams(id, o), ''); // refuses a missing audience or agreement
}

// action: 'draft' keeps it for later, 'schedule' posts at `at`, 'now' posts straight away.
export function edit(b) {
  const old = read(b.id);
  if (!['review', 'scheduled', 'error'].includes(old.status)) throw fail('This post cannot be changed now.');
  const p = { ...old, ...targets(b), title: oneLine(b.title, 100), description: String(b.description || '').replace(/[<>]/g, '').slice(0, 5000), tags: oneLine(b.tags, 480), useThumb: b.useThumb !== false, error: null, ...(b.caption != null && { caption: oneLine(b.caption, 2000) }) };
  const at = b.action === 'now' ? Date.now() : +b.at || null;
  if (b.action === 'draft') return update(b.id, { ...p, at, status: 'review' });
  // A retry would forget these claims; Chrome's "posted" would then be refused and the video handed out again.
  const busy = uploading(old);
  if (busy.length) throw fail(`Chrome is still posting this to ${busy.join(', ')}. Try again in a few minutes.`);
  checkReady(p);
  if (b.action === 'schedule') checkSlot(p, b.id, at);
  if (b.action === 'schedule' && !(at > Date.now())) throw fail('Choose a time in the future.');
  if (!['schedule', 'now'].includes(b.action)) throw fail('Unknown action.');
  // Accounts that already got it stay done, so a retry never posts twice.
  const out = update(b.id, { ...p, at, status: 'scheduled', errors: {}, claims: {}, checked: {}, handoffAt: null });
  if (b.action === 'now') tick();
  return out;
}

// Drag and drop in the calendar.
import { orderedSlots, sharesDestination } from './schedule.js';

export function move({ id, at }) {
  const p = read(id);
  if (!['review', 'scheduled'].includes(p.status)) throw fail('Only posts that are waiting or scheduled can be moved.');
  if (warmup.isLockedForDispatch(p)) throw fail('Locked: this post is scheduled to dispatch in under 15 minutes.');
  if (!(+at > Date.now() + 60000)) throw fail('Choose a time in the future.');
  checkSlot(p, id, +at);
  return update(id, { at: +at });
}
function checkSlot(p, id, at) {
  if (!Number.isFinite(at)) throw fail('Invalid schedule time.');
  if (posts().some(other => other.id !== id && other.at === +at && ['scheduled','review'].includes(other.status)
    && sharesDestination(p, other, tiktok.plainAccount))) throw fail('That account already has a post at this time. Choose another time.');
}
// The free times automations will fill, for the calendar.
export function openSlots(days) {
  const all = posts(), now = Date.now();
  return automations().filter(a => a.on && !['clips', 'uploads'].includes(a.source)).flatMap(a => {
    const reserved = new Set(taken(a, null, all));
    return slots(a, now, days).filter(t => !reserved.has(t)).map(at => ({ at, name: a.name, id: a.id }));
  }).sort((a,b) => a.at - b.at);
}
// A posted video's file (its history stays). Returns the bytes freed.
export function dropVideo(id) {
  const f = path.join(dir(id), 'video.mp4');
  if (read(id).status !== 'posted' || !fs.existsSync(f)) return 0;
  const { size } = fs.statSync(f);
  try { fs.rmSync(f); } catch { return 0; } // being played
  fs.rmSync(path.join(dir(id), 'small.mp4'), { force: true });
  update(id, { videoGone: true });
  return size;
}

export function remove(id) {
  if (['posting', 'writing'].includes(read(id).status)) throw fail('Wait until this post finishes.');
  fs.rmSync(path.join(dir(id), 'post.json')); // gone from the list (and never posted) even if the video is being played
  try { fs.rmSync(dir(id), { recursive: true, force: true, maxRetries: 5 }); } catch { /* a player holds the video; harmless leftover */ }
}

// Bulk operations on waiting review/error posts from the Posts page or Telegram Control.
export function bulkAction({ action = '', ids = null } = {}) {
  const filterSet = Array.isArray(ids) && ids.length ? new Set(ids.map(String)) : null;
  const pick = (st) => posts().filter((p) => p.status === st && (!filterSet || filterSet.has(p.id)));
  if (action === 'delete_review' || action === 'delete_errors') {
    const list = pick(action === 'delete_review' ? 'review' : 'error');
    let count = 0;
    for (const p of list) { try { remove(p.id); count++; } catch { /* skip busy */ } }
    return { ok: true, count, scheduledIds: [] };
  }
  if (action === 'approve_schedule') {
    const autos = automations();
    const list = pick('review');
    const scheduledIds = [];
    let fallbackOffset = 1;
    for (const p of list) {
      const hasAnyTarget = (p.yt?.length || 0) + Object.keys(p.tt || {}).length + (p.ig?.length || 0) + (p.ext?.length || 0) > 0;
      if (!hasAnyTarget || !p.title) continue;
      const auto = p.autoId ? autos.find((x) => x.id === p.autoId) : null;
      let at = p.at && p.at > Date.now() + 2 * 60000 ? p.at : null;
      if (!at && auto && auto.times?.length) {
        try { at = nextSlot(auto, taken(auto, p.id)); } catch { at = null; }
      }
      if (!at) at = Date.now() + (fallbackOffset++ * 30 * 60000);
      const tt = Object.fromEntries(Object.entries(p.tt || {}).map(([k, o]) => [k, { ...o, consent: true }]));
      try {
        edit({
          id: p.id, title: p.title, description: p.description || '', tags: p.tags || '', caption: p.caption || '',
          useThumb: p.useThumb !== false, yt: p.yt || [], tt, ig: p.ig || [], ext: p.ext || [],
          extAuto: (p.ext || []).length > 0, privacy: p.privacy || 'public', kids: !!p.kids,
          at, action: 'schedule',
        });
        scheduledIds.push(p.id);
      } catch { /* skip unready post */ }
    }
    return { ok: true, count: scheduledIds.length, scheduledIds };
  }
  throw fail('Unknown bulk action.');
}

// ---------- posting ----------
// The size first: a stream opened on a missing file fails later with nobody listening, and that stops all of Vexel.
const asRequest = (file) => { const { size } = fs.statSync(file); return Object.assign(fs.createReadStream(file), { headers: { 'content-length': String(size), 'content-type': 'video/mp4' } }); };
async function withVideo(id, fn) {
  const req = asRequest(videoPath(id));
  try { return await fn(req); } finally { req.destroy(); }
}

// What a post is once some accounts are dealt with: done, failed, or waiting for TikToks in the browser.
function settle(p) {
  const n = Object.keys(p.errors).length, left = (p.ext || []).filter((x) => !p.results[`ext:${x}`]);
  if (n) return { status: 'error', step: '', error: `${n} account${n > 1 ? 's' : ''} failed. Fix it and post again; accounts that worked are skipped.` };
  if (!left.length) return { status: 'posted', step: '', postedAt: Date.now(), error: null };
  return p.extAuto ? { status: 'handoff', step: '' } : { status: 'review', step: '' };
}
// "I posted it" for a TikTok posted with the browser extension.
export function postedByHand({ id, account }) {
  const p = read(id), key = `ext:${account}`;
  if (!p.ext?.includes(account)) throw fail('That account is not on this post.');
  if (!['review', 'scheduled', 'error', 'handoff'].includes(p.status)) throw fail('This post cannot be changed now.');
  const { [key]: gone, ...errors } = p.errors, next = { ...p, errors, results: { ...p.results, [key]: { status: 'posted by you', at: Date.now() } } };
  const left = p.status === 'scheduled' || [...p.yt, ...Object.keys(p.tt)].some((k) => !next.results[k]);
  return update(id, { results: next.results, errors, ...(!left && settle(next)) });
}

// ---------- TikToks the extension posts by itself ----------
const LATE = 6 * 3600000, CLAIM = 40 * 60000; // more than the add-on's 35 min: a slow upload on a slow line still finishes
// TikTok accounts whose Chrome took this post and has not answered yet.
export const uploading = (p, now = Date.now()) => Object.entries(p.claims || {}).filter(([n, t]) => now - t < CLAIM && !p.results?.[`ext:${n}`] && !p.errors?.[`ext:${n}`]).map(([n]) => n);
// The next one due for this account. Claimed first and never handed out again, so it can't be posted twice.
export const EXT_VERSION = JSON.parse(fs.readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8')).version;
const older = (v) => { const a = String(v || '1.1').split('.').map(Number), b = [1, 2]; return a[0] < b[0] || (a[0] === b[0] && (a[1] || 0) < b[1]); }; // before 1.2 TikTok could keep the file's name as the caption
export const seen = () => Object.values(G.seen).map((s) => ({ ...s, old: older(s.version) }));
// busy: Firefox's add-on checking in for its other accounts while one job runs; only noted, nothing handed out.
export function extNext({ account, version, browser, busy }) {
  const firefoxAsks = browser === 'firefox';
  const key = tiktok.plainAccount(String(account || '').slice(0, 60)), now0 = Date.now(); // '@x' and 'x' are one account
  G.seen[key] = { account: String(account || '').slice(0, 60), version: String(version || '1.1').slice(0, 10), at: now0, browser: firefoxAsks ? 'firefox' : 'chrome', firefoxAt: firefoxAsks ? now0 : G.seen[key]?.firefoxAt };
  if (firefoxAsks) {
    firefox.remember(account); // so Vexel opens Firefox, not Chrome, for this account later
    firefox.clearExpired(account);
  }
  if (busy || older(version)) return { id: null };
  if (!firefoxAsks && !chromeMay(account)) return { id: null, firefoxOnly: true }; // Firefox posts this account
  const plain = tiktok.plainAccount;
  const p = handedOff().find((x) => free(x).some((n) => plain(n) === plain(account)));
  if (!p) return { id: null, version: EXT_VERSION };
  const name = free(p).find((n) => plain(n) === plain(account)), now = Date.now();
  update(p.id, { claims: { ...p.claims, [name]: now } });
  return { id: p.id, account: name, version: EXT_VERSION };
}
// Posts waiting for the extension, oldest first, and their accounts not yet posted or claimed.
const handedOff = (now = Date.now()) => posts().filter((x) => x.extAuto && x.handoffAt && x.handoffAt <= now && now - x.handoffAt < LATE && ['handoff', 'error'].includes(x.status)).sort((a, b) => a.handoffAt - b.handoffAt);
const free = (x) => x.ext.filter((n) => !x.results[`ext:${n}`] && !x.claims?.[n]);
// TikTok accounts whose Chrome has a post to do now (chrome.js opens it when it is closed).
export const extWaiting = (now = Date.now()) => handedOff(now).flatMap(free);
// Failed before anything was posted (often TikTok's page could not load because the PC had just woken up without
// internet): handed out once more, 5 minutes later. Never after Post was pressed: that could post twice.
const NOTHING_POSTED = /Nothing was posted|upload box was not found/;
export function extResult({ id, account, error }, now = Date.now()) {
  const p = read(id), key = `ext:${account}`;
  if (!p.claims?.[account] || p.results[key]) throw fail('Nothing was waiting for that account.');
  if (error && /signed in\?|log\s*in|logged out/i.test(error)) firefox.markExpired(account, error, now);
  if (error && NOTHING_POSTED.test(error) && p.status === 'handoff' && !p.retried?.[account]) {
    const { [account]: gone, ...claims } = p.claims;
    return update(id, { claims, retried: { ...p.retried, [account]: true }, handoffAt: now + 5 * 60000 });
  }
  const next = error ? { ...p, errors: { ...p.errors, [key]: oneLine(error, 300) } } : { ...p, errors: Object.fromEntries(Object.entries(p.errors).filter(([k]) => k !== key)), results: { ...p.results, [key]: { status: 'posted', at: Date.now() } } };
  return update(id, { errors: next.errors, results: next.results, ...(['handoff', 'error'].includes(p.status) && settle(next)) });
}
// Chrome closed, or it went quiet half-way.
function checkHandoffs(now) {
  for (const p of posts().filter((x) => x.status === 'handoff')) {
    const errors = { ...p.errors };
    for (const n of p.ext.filter((x) => !p.results[`ext:${x}`])) {
      if (p.claims?.[n]) { if (now - p.claims[n] > CLAIM) errors[`ext:${n}`] = 'Chrome stopped answering. Look at TikTok first: it may already be there. If it is, press "I posted it".'; }
      else if (now - p.handoffAt > LATE) errors[`ext:${n}`] = 'Not posted: Chrome with this account was closed, or the extension is off.';
    }
    if (Object.keys(errors).length > Object.keys(p.errors).length) update(p.id, { errors, ...settle({ ...p, errors }) });
  }
}

// ---------- did it reach TikTok after all? ----------
// A post that failed half-way ("TikTok did not confirm it") is looked up on the account's public page: found = posted,
// not there = safe to post again, which is left to the person: TikTok may still be holding the video back.
const SETTLE_TIME = 60 * 60000, LOOK_BACK = 14 * 86400000;
// Post was pressed and only TikTok's answer is missing: usually it is there already, so it is looked up at once.
export const unconfirmed = (p, n) => /did not confirm/.test(p.errors?.[`ext:${n}`] || '');
const twins = (a, b) => guard.similarity(a, b) > 0.6;
// Pure. videos: the profile's newest, as results.tiktokVideos gives them; others: captions of the account's other posts.
export function findOnProfile(p, triedAt, videos, others = []) {
  const after = videos.filter((v) => v.at > triedAt - 10 * 60000);
  const hit = after.find((v) => p.caption && twins(v.caption, p.caption));
  if (hit) return { found: hit };
  const maybe = after.find((v) => v.at < triedAt + 60 * 60000 && !others.some((c) => c && twins(v.caption, c)));
  if (maybe) return { maybe };
  // The list holds only the newest videos: it must reach back to the try, or not finding it means nothing.
  return { absent: videos.length < 60 || videos.some((v) => v.at < triedAt) };
}
const unsure = (p) => (p.status !== 'error' ? [] : (p.ext || []).filter((n) => p.errors[`ext:${n}`] && p.claims?.[n] && !p.results[`ext:${n}`]));
// account: only this one, now (a button); none: every account with a post not looked up yet, an hour after the try.
export async function checkTikTok({ account = '', now = Date.now(), read: videosOf = results.tiktokVideos } = {}) {
  if (G.checking) { if (account) throw fail('Vexel is already looking at TikTok. Try again in a minute.'); return null; }
  G.checking = true;
  const only = tiktok.plainAccount(account), out = { found: 0, absent: 0, maybe: 0, unread: [] };
  try {
    const todo = new Map();
    for (const p of posts()) for (const n of unsure(p)) {
      const key = tiktok.plainAccount(n);
      if (only ? key !== only : p.checked?.[n] || (now - p.claims[n] < SETTLE_TIME && !unconfirmed(p, n)) || now - p.claims[n] > LOOK_BACK || now < (G.checkAgain[key] || 0)) continue;
      todo.set(key, [...(todo.get(key) || []), [p.id, n, p.claims[n]]]);
    }
    for (const [name, list] of todo) {
      let videos;
      try { videos = await videosOf(name); } catch { videos = null; }
      if (!videos) { out.unread.push(`@${name}`); G.checkAgain[name] = now + 3 * HOUR; continue; }
      const used = new Set(posts().flatMap((p) => Object.values(p.results || {}).map((r) => r.url).filter(Boolean)));
      const url = (v) => `https://www.tiktok.com/@${name}/video/${v.id}`;
      for (const [id, n, triedAt] of list) {
        const p = posts().find((x) => x.id === id), key = `ext:${n}`;
        if (!p || !unsure(p).includes(n) || p.claims[n] !== triedAt) continue; // changed while TikTok was being read
        const others = posts().filter((x) => x.id !== id && (x.ext || []).some((y) => tiktok.plainAccount(y) === name)).map((x) => x.caption);
        const r = findOnProfile(p, triedAt, videos.filter((v) => !used.has(url(v))), others), checked = (what) => ({ ...p.checked, [n]: { at: now, what } });
        if (r.found) {
          const { [key]: gone, ...errors } = p.errors, next = { ...p, errors, results: { ...p.results, [key]: { status: 'posted', at: r.found.at, url: url(r.found), note: 'Vexel found it on TikTok.' } } };
          const end = settle(next);
          update(id, { errors, results: next.results, checked: checked('found'), ...end, ...(end.postedAt && { postedAt: r.found.at }) });
          used.add(url(r.found));
          out.found++;
        } else if (!only && now - triedAt < SETTLE_TIME) G.checkAgain[name] = now + 10 * 60000; // too early to say it is not there
        else if (r.maybe) {
          update(id, { checked: checked('maybe'), errors: { ...p.errors, [key]: `Not sure: a TikTok with another text went up at about that time: ${url(r.maybe)}. If it is this video, press "I posted it".` } });
          out.maybe++;
        } else if (r.absent && now - triedAt >= SETTLE_TIME) {
          update(id, { checked: checked('absent'), errors: { ...p.errors, [key]: 'Not on the TikTok profile: Vexel looked. You can post it again.' } });
          out.absent++;
        } else if (!only) update(id, { checked: checked('unknown') }); // the list does not reach back far enough: not read again every 20 s
      }
    }
    return out;
  } finally { G.checking = false; }
}
// "Post again": the same post to the accounts that did not get it. Only after the check above found none of them.
export function postAgain({ id }) {
  const p = read(id), left = unsure(p);
  if (!left.length || left.some((n) => p.checked?.[n]?.what !== 'absent')) throw fail('Let Vexel look on TikTok first, so it is not posted twice.');
  return edit({ ...p, action: 'now' });
}

// ---------- a smaller copy for slow internet ----------
// The extension's uploads must end within 35 minutes. The original stays for YouTube.
const BIG = 40e6;
// Highest video speed (kbit/s) that keeps a video near BIG; under 900 it would look bad, so very long ones stay bigger.
export const smallRate = (seconds) => Math.max(900, Math.round((BIG * 8) / 1000 / Math.max(1, seconds)) - 96);
async function shrink(id) {
  const file = videoPath(id), out = path.join(dir(id), 'small.mp4'), tmp = path.join(dir(id), 'small-part.mp4'), size = fs.statSync(file).size;
  if (size <= BIG || fs.existsSync(out)) return;
  update(id, { step: 'Making the file smaller for a faster upload' });
  const rate = smallRate(read(id).seconds), short = read(id).seconds > 180 ? 720 : 1080;
  try {
    await run('ffmpeg', ['-y', '-hide_banner', '-i', file, '-vf', `scale='if(gt(iw,ih),-2,min(iw,${short}))':'if(gt(iw,ih),min(ih,${short}),-2)'`, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '24', '-maxrate', `${rate}k`, '-bufsize', `${rate * 2}k`, '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', tmp]);
    if (fs.statSync(tmp).size < size * 0.9) fs.renameSync(tmp, out);
  } catch (e) { console.error('Smaller copy:', e.message); } // the original is posted instead
  fs.rmSync(tmp, { force: true });
}

async function publish(id) {
  let p = update(id, { status: 'posting', step: 'Posting', errors: {} });
  const done = (key, r) => { p = update(id, { results: { ...p.results, [key]: { ...r, at: Date.now() } } }); };
  const bad = (key, e) => { p = update(id, { errors: { ...p.errors, [key]: e.message } }); };
  const img = p.useThumb !== false && fs.existsSync(path.join(dir(id), 'thumb')) ? { bytes: fs.readFileSync(path.join(dir(id), 'thumb')), type: p.thumbType } : null;
  for (const ch of p.yt) {
    if (p.results[ch]) continue;
    try {
      const searchParams = new URLSearchParams({ channel: ch, title: p.title, description: p.description, tags: p.tags, privacy: p.privacy, kids: String(p.kids), ai: String(!!p.ai) });
      const v = await withVideo(id, (req) => uploadVideo(req, { searchParams }));
      done(ch, { url: v.url, status: v.privacy });
      if (img) await setThumbnailBytes(v.id, img, ch).catch((e) => done(ch, { url: v.url, status: v.privacy, note: e.message }));
    } catch (e) { bad(ch, e); }
  }
  for (const [acc, o] of Object.entries(p.tt)) {
    if (p.results[acc]) continue;
    try { done(acc, await withVideo(id, (req) => tiktok.post(req, ttParams(acc, o), { key: `${id}-${acc}`, cover: img }))); } catch (e) { bad(acc, e); }
  }
  for (const acc of (p.ig || [])) {
    if (p.results[`ig:${acc}`]) continue;
    try {
      const igParams = new URLSearchParams({ account: acc, caption: p.caption || p.title || '' });
      done(`ig:${acc}`, await withVideo(id, (req) => tiktok.postInstagram(req, igParams, { key: `${id}-ig-${acc}`, cover: img })));
    } catch (e) { bad(`ig:${acc}`, e); }
  }
  if (p.extAuto && p.ext?.some((n) => !p.results[`ext:${n}`])) await shrink(id);
  update(id, { ...settle(p), handoffAt: Date.now() });
}

// ---------- a long video in parts ----------
// Every part of a Shorts video cut into parts: written by AI one after another, then posted in order, `hours` apart.
export async function fromParts({ job, ext, first, hours, agree }) {
  const names = words(ext, 10), at = +first, gap = Math.min(168, Math.max(1, +hours || 24)) * HOUR;
  const parts = shorts.partsOf(job);
  if (!parts.length) throw fail('This video was not cut into parts.');
  if (parts.some((c) => !c.ready)) throw fail('Wait until every part is ready.');
  if (!names.length || agree !== true) throw fail('Choose a TikTok account and agree to posting by itself.');
  if (!(at > Date.now())) throw fail('Choose a time in the future.');
  if (posts().some((p) => p.series === job)) throw fail('These parts are already on the Posts page. Delete them there first.');
  // A part that needs a person holds the later ones back too: Part 3 must not go out before Part 2.
  const after = (p) => {
    const before = posts().some((x) => x.series === job && x.part < p.part && !['scheduled', 'handoff', 'posting', 'posted'].includes(x.status));
    update(p.id, p.problems?.length || before ? { ...(before && { note: 'Waits for you: an earlier part is not scheduled yet.' }) } : { status: 'scheduled' });
  };
  for (const [k, c] of parts.entries()) await fromClip({ job, clip: c.i }, { series: job, part: k + 1, prefix: `Part ${k + 1}/${parts.length}:`, ext: names, extAuto: true, at: at + k * gap }, after);
  return { ok: true, count: parts.length };
}

// ---------- automations ----------
// Times of day ("HH:MM", this PC's clock) on the chosen days, from now on.
// Supports optional 7-day new-account warm-up ramp and deterministic anti-spam minute jitter.
export function slots({ id = '', times, every, weekdays = [], monthdays = [], bornAt = 0, warmupRamp = false, jitterMinutes = 0 }, now, days) {
  const out = [];
  for (let day = 0; day < days; day++) {
    const d = new Date(now);
    d.setDate(d.getDate() + day);
    if (every === 'week' && !weekdays.includes(d.getDay())) continue;
    if (every === 'month' && !monthdays.includes(d.getDate())) continue;
    const dayTimes = warmupTimesForDay([...times].sort(), { bornAt, warmupRamp, dayMs: +d });
    for (const t of dayTimes) {
      const [h, m] = t.split(':').map(Number);
      const baseMs = d.setHours(h, m, 0, 0);
      const slotMs = baseMs + deterministicJitterMs(id, baseMs, jitterMinutes);
      if (slotMs > now + 5 * 60000) out.push(slotMs);
    }
  }
  return orderedSlots(out);
}
export function nextSlot(a, taken, now = Date.now()) {
  const reserved = new Set(taken);
  const at = slots(a, now, 400).find(t => !reserved.has(t));
  if (!at) throw fail('No free time was found.');
  return at;
}
// Is this post for an account the automation still posts to? After its TikTok account is changed, the old account's posts stay
// on the calendar but no longer take the new one's times or fill its buffer.
export const sameAccounts = (a, p) => !a?.ext?.length || !p.ext?.length || p.ext.some((n) => a.ext.some((m) => tiktok.plainAccount(m) === tiktok.plainAccount(n)));
const taken = (a, except, all = posts()) => all.filter(p => p.at && p.id !== except &&
  ((p.autoId === a.id && sameAccounts(a, p)) ||
   (['review', 'scheduled'].includes(p.status) && sharesDestination(a, p, tiktok.plainAccount)))).map(p => p.at);

// 'ai' = original videos about the niche; 'clips' = videos made by hand on the Shorts page; 'uploads' = each new long video of the channels; 'streamers' = live Twitch/Kick/YouTube streamers
const SOURCES = ['clips', 'outlier', 'popular', 'author', 'channels', 'uploads', 'ai', 'streamers'];
export const EVERY_5_HOURS = ['00:00', '05:00', '10:00', '15:00', '20:00'];
const whole = (v, min, max, d) => Math.min(max, Math.max(min, Math.round(+v) || d));
const daysOf = (v, min, max) => [...new Set((v || []).map(Number))].filter((n) => Number.isInteger(n) && n >= min && n <= max).sort((x, y) => x - y);
const clock = (l) => [...new Set((l || []).filter((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x)))].slice(0, 12).sort();

export function saveAutomation(b) {
  const all = automations(), old = all.find((a) => a.id === b.id), t = targets(b);
  const source = SOURCES.includes(b.source) ? b.source : 'clips', asap = ['uploads', 'streamers'].includes(source) && b.asap === true, times = normalizeTimes(b.times), checks = normalizeTimes(b.checks);
  if (!times.length && !asap) throw fail('Add at least one time of day.');
  if (!t.yt.length && !Object.keys(t.tt).length && !(t.ig?.length) && !t.ext.length) throw fail('Choose at least one account.');
  for (const o of Object.values(t.tt)) { if (!o.privacy) throw fail('Choose who can see the TikTok.'); o.consent = false; o.caption = ''; } // agreed per video, after seeing it
  const every = ['week', 'month'].includes(b.every) ? b.every : 'day', weekdays = daysOf(b.weekdays, 0, 6), monthdays = daysOf(b.monthdays, 1, 31);
  if ((every === 'week' && !weekdays.length) || (every === 'month' && !monthdays.length)) throw fail('Choose at least one day.');
  const niche = words(b.niche, 5), channels = words(b.channels, source === 'uploads' ? 15 : 5), streamersList = words(b.streamers, 15);
  if (['outlier', 'popular', 'author', 'ai'].includes(source) && !niche.length) throw fail('Add a niche.');
  if (['channels', 'uploads'].includes(source) && !channels.length) throw fail('Add at least one channel.');
  if (source === 'streamers' && !streamersList.length) throw fail('Add at least one streamer.');
  const m = b.make || {}, minLen = whole(m.minLen, MIN_CLIP, MAX_CLIP - MIN_CLIP, 20);
  if (m.banner) banners.get(m.banner); // refuses a deleted one
  const on = b.on !== false;
  const warmupRamp = b.warmupRamp !== undefined ? b.warmupRamp === true : !!old?.warmupRamp;
  const a = {
    id: old?.id || crypto.randomUUID(), name: oneLine(b.name, 60) || 'Automation', icon: oneLine(b.icon ?? old?.icon, 8), bornAt: old?.bornAt || (b.bornAt ? +b.bornAt : (warmupRamp ? Date.now() : 0)), on, times, every, weekdays, monthdays, ...t,
    source, niche, channels, streamers: streamersList, days: [7, 30, 90, 365].includes(+b.days) ? +b.days : 30, length: b.length === 'long' ? 'long' : 'medium', maxMinutes: whole(b.maxMinutes, 5, 180, 30), free: b.free !== false,
    make: {
      minLen, maxLen: whole(m.maxLen, minLen + MIN_CLIP, MAX_CLIP, 60), format: String(m.format || 'blur').slice(0, 20), hook: String(m.hook || 'all').slice(0, 10),
      language: /^[a-z]{2}$/.test(m.language || '') ? m.language : '', hookStyle: ['question', 'number', 'bold'].includes(m.hookStyle) ? m.hookStyle : '', prompt: oneLine(m.prompt, 300), banner: m.banner ? checkId(m.banner) : '', uqPreset: /^[\w-]{2,64}$/.test(m.uqPreset || '') ? m.uqPreset : '', under: under.cleanUnder(m.under), style: shorts.cleanStyle(m.style), fx: cleanFx(m.fx),
    },
    made: studio.cleanMade({ ...b.made, topic: '', script: '' }), ideas: String(Array.isArray(b.ideas) ? b.ideas.join('\n') : b.ideas || '').split('\n').map((x) => oneLine(x, 200)).filter((x) => x && !old?.doneIdeas?.includes(x)).slice(0, 100), doneIdeas: old?.doneIdeas || [],
    minScore: Math.min(100, Math.max(0, Math.round(+b.minScore) || 0)), max: whole(b.max, 1, 10, 3),
    dailyCap: b.dailyCap !== undefined ? clampInt(b.dailyCap, 0, 30, 0) : (old?.dailyCap ?? (source === 'streamers' ? 6 : 0)),
    bufferLimit: b.bufferLimit !== undefined ? clampInt(b.bufferLimit, 0, 50, 0) : (old?.bufferLimit ?? (source === 'streamers' ? 9 : 0)),
    autoApproveScore: b.autoApproveScore !== undefined ? clampInt(b.autoApproveScore, 0, 100, 0) : (old?.autoApproveScore ?? 0),
    jitterMinutes: b.jitterMinutes !== undefined ? clampInt(b.jitterMinutes, 0, 30, 0) : (old?.jitterMinutes ?? 0),
    warmupRamp,
    vodFallback: b.vodFallback !== undefined ? b.vodFallback === true : (old?.vodFallback ?? false),
    auto: b.auto === true, handled: old?.handled || [], used: old?.used || [], run: old?.run || null, error: null, retryAt: 0,
    since: old?.on && on ? old.since : Date.now(), // only videos made after it was switched on
    checks: checks.length ? checks : EVERY_5_HOURS, asap, checkDays: [1, 2, 3, 7].includes(+b.checkDays) ? +b.checkDays : 1, perCheck: whole(b.perCheck, 1, 5, 1), older: b.older === true, queue: old?.source === source ? old.queue || [] : [], channelIds: old?.channelIds || {}, checkedAt: old?.checkedAt || 0,
    pilot: ['off', 'suggest', 'auto'].includes(b.pilot) ? b.pilot : 'suggest', pilotLog: old?.pilotLog || [], pilotIdea: old?.pilotIdea || null, pilotTrial: old?.pilotTrial || null, pilotCheckedAt: old?.pilotCheckedAt || 0,
    jailUntil: jailed(old || {}) ? old.jailUntil : 0, // editing it does not end a jail sentence (Undo does)
  };
  save(AUTOS, old ? all.map((x) => (x.id === a.id ? a : x)) : [...all, a]);
  return a;
}
export const jailed = (a, now = Date.now()) => a.jailUntil > now; // sentenced by the city court
export const removeAutomation = (id) => save(AUTOS, automations().filter((a) => a.id !== id));
export const patchAuto = (id, patch) => save(AUTOS, automations().map((a) => (a.id === id ? { ...a, ...patch } : a)));
// Rebinds an automation and any unsent posts from an initial/placeholder TikTok handle to the real signed-in handle.
export function rebindExtAccount(oldAccount, newAccount) {
  const from = tiktok.plainAccount(oldAccount), to = `@${tiktok.plainAccount(newAccount)}`;
  if (!from || !/^@[\w.]{2,30}$/.test(to) || from === tiktok.plainAccount(to)) return { automations: 0, posts: 0 };
  const swap = (list) => [...new Set((list || []).map((x) => (tiktok.plainAccount(x) === from ? to : x)))];
  let autoCount = 0;
  const nextAutos = automations().map((a) => {
    if (!(a.ext || []).some((x) => tiktok.plainAccount(x) === from)) return a;
    autoCount++;
    return { ...a, ext: swap(a.ext) };
  });
  if (autoCount) save(AUTOS, nextAutos);
  let postCount = 0;
  for (const p of posts()) {
    if (!['writing', 'review', 'scheduled', 'handoff', 'error'].includes(p.status)) continue;
    if (!(p.ext || []).some((x) => tiktok.plainAccount(x) === from)) continue;
    postCount++;
    update(p.id, { ext: swap(p.ext), ...(p.status === 'handoff' ? { status: 'scheduled', handoffAt: null } : {}) });
  }
  return { automations: autoCount, posts: postCount };
}
// An idea from the trend radar: next in line for an automation that makes AI videos.
export function addIdea({ id, idea }) {
  const a = automations().find((x) => x.id === id), topic = oneLine(idea, 200);
  if (!a || a.source !== 'ai') throw fail('Choose an automation that makes AI videos.');
  if (!topic) throw fail('Write an idea first.');
  if (![...(a.ideas || []), ...(a.doneIdeas || [])].some((x) => x.toLowerCase() === topic.toLowerCase())) patchAuto(id, { ideas: [topic, ...(a.ideas || [])].slice(0, 100) });
  return { ok: true };
}

export const pickClips = (a, job) => job.clips.map((c, i) => ({ ...c, i })).filter((c) => c.version && c.score >= a.minScore).sort((x, y) => y.score - x.score).slice(0, a.max);

// The alphabet a title is mostly written in.
const SCRIPTS = { Latin: /\p{Script=Latin}/gu, Cyrillic: /\p{Script=Cyrillic}/gu, Armenian: /\p{Script=Armenian}/gu, Devanagari: /\p{Script=Devanagari}/gu, Arabic: /\p{Script=Arabic}/gu, Han: /\p{Script=Han}/gu, Kana: /[\p{Script=Hiragana}\p{Script=Katakana}]/gu, Hangul: /\p{Script=Hangul}/gu, Bengali: /\p{Script=Bengali}/gu, Tamil: /\p{Script=Tamil}/gu, Telugu: /\p{Script=Telugu}/gu, Thai: /\p{Script=Thai}/gu };
const ALPHABET = { en: 'Latin', es: 'Latin', de: 'Latin', fr: 'Latin', pt: 'Latin', it: 'Latin', tr: 'Latin', id: 'Latin', ru: 'Cyrillic', uk: 'Cyrillic', hy: 'Armenian', hi: 'Devanagari', ar: 'Arabic', ur: 'Arabic', zh: 'Han', ja: 'Kana', ko: 'Hangul', bn: 'Bengali', ta: 'Tamil', te: 'Telugu' };
export function titleFits(title, lang) {
  const want = ALPHABET[lang];
  if (!want) return true;
  const count = Object.fromEntries(Object.entries(SCRIPTS).map(([k, r]) => [k, (title.match(r) || []).length]));
  const total = Object.values(count).reduce((s, n) => s + n, 0);
  if (lang === 'ja') count.Kana += count.Han; // Japanese mixes both
  // Spanish, Portuguese and similar give themselves away with their own letters when English is wanted.
  if (lang === 'en' && /[ñ¿¡ãõçáéíóúâêôàèìòù]/i.test(title)) return false;
  return total === 0 || count[want] / total >= 0.8;
}

// Music videos, lyric videos, albums, and ambient loops have little spoken content and high copyright-strike risk.
const MUSIC_TITLE_RE = /\b(official\s+(?:music\s+)?video|music\s+video|lyric(?:s)?\s+video|official\s+audio|official\s+visualizer|full\s+album|type\s+beat|instrumental|soundtrack|\bost\b|sped\s+up|slowed\s*\+?\s*reverb|10\s*hours?|1\s*hour\s+loop|lofi\s+beats?)\b|\bft\.?\s+[A-Z]/i;
const MUSIC_NICHE_RE = /\b(music|song|songs|beat|beats|rap|hip\s*hop|album|ost|soundtrack|asmr|remix|lofi|singer|concert)\b/i;
export const isMusicOrNonSpoken = (title, nicheList = []) => {
  if ((nicheList || []).some((n) => MUSIC_NICHE_RE.test(String(n || '')))) return false;
  return MUSIC_TITLE_RE.test(String(title || ''));
};

// Long videos this automation may use, best first.
export function rankVideos(list, a) {
  const by = { popular: 'views', author: 'subscribers' }[a.source] || 'breakout', lang = a.make.language;
  return list.filter((v) => v.seconds >= 240 && v.seconds <= a.maxMinutes * 60 && !a.used.includes(v.id) && !isMusicOrNonSpoken(v.title || '', a.niche) && (!lang || ((!v.language || v.language.startsWith(lang)) && titleFits(v.title || '', lang))))
    .sort((x, y) => y[by] - x[by] || y.views - x.views);
}

// Where to look, in turn: the chosen period by views (the first search keeps its old cache key), by relevance, newest; then longer periods.
export const searchSteps = (days) => [days, 90, 365].filter((d, i, l) => d >= days && l.indexOf(d) === i)
  .flatMap((d) => [d === days ? null : 'viewCount', 'relevance', 'date'].map((order) => ({ days: d, order })));
async function findVideo(a) {
  // searchIdeas: today's hot topics from the Scout agent (agents.js), looked for before the niche words.
  const key = youtubeKey(), list = a.source === 'channels' ? a.channels : [...new Set([...(a.searchIdeas || []), ...a.niche])];
  const extra = { videoDuration: a.length, maxResults: 50, ...(a.free && { videoLicense: 'creativeCommon' }), ...(a.make.language && { relevanceLanguage: a.make.language }) };
  // Starts from the next niche or channel each time, so all of them get a turn. One search = 100 quota units, kept for a day.
  // The most viewed 50 run out after a few days (same search, same answer): then other orders, then a longer period.
  for (const { days, order } of searchSteps(a.days)) {
    for (let n = 0; n < list.length; n++) {
      const term = list[(a.used.length + n) % list.length], more = { ...extra, ...(order && { order }) };
      const found = await cached(`av:${a.source === 'channels'}:${days}:${JSON.stringify(more)}:${term}`, async () => (a.source === 'channels'
        ? outliers('', days, key, { ...more, channelId: await resolveChannelId(term, key) }) : outliers(term, days, key, more)));
      const v = rankVideos(found, a)[0];
      if (v) return v;
    }
  }
  throw fail(`No new video was found. Try ${a.free ? 'allowing videos that are not free to reuse, ' : ''}a longer period, a longer video, or other words.`);
}

// upload: a video from the channel watcher, kept in the run so an interrupted one goes back in line.
async function startVideo(a, count, upload) {
  const v = upload || await findVideo(a), { under: second, style, fx, ...m } = a.make;
  const prompt = winnerLoop.mergeWinnerPrompt(m.prompt, posts(), a.id, a.winnerLoop !== false);
  const p = new URLSearchParams({ ...m, prompt, fx: JSON.stringify(fx || null), count, under: JSON.stringify(second), style: JSON.stringify(style), name: v.title, url: `https://www.youtube.com/watch?v=${v.id}` });
  const job = shorts.createFromLink(p, { autoId: a.id, automation: a.name, strictLanguage: !!a.make.language });
  patchAuto(a.id, { run: { job: job.id, video: v.id, title: v.title, channel: v.channel, ...(upload && { upload }) }, error: null });
}

// ---------- channel watcher ----------
// Is a check due: has a check time (today or yesterday) passed since the last check? A check missed while the PC was off happens once.
// days > 1: only on a day at least that many calendar days after the last check (every 2 days, every week).
const localDay = (t) => Math.floor((t - new Date(t).getTimezoneOffset() * 60000) / 86400000);
export function dueCheck(checks, last, now = Date.now(), days = 1) {
  const passed = slots({ times: checks, every: 'day' }, now - 2 * 86400000, 3).filter((t) => t <= now && t > last && (days === 1 || localDay(t) - localDay(last) >= days));
  return passed.length > 0;
}
export const nextCheck = (a, now = Date.now()) => { const checks = a.checks || EVERY_5_HOURS; return slots({ times: checks, every: 'day' }, now, 8 * checks.length).find((t) => !a.checkedAt || (a.checkDays || 1) === 1 || localDay(t) - localDay(a.checkedAt) >= a.checkDays) || null; };
const allowed = (v, a) => v.live === 'none' && (!a.free || v.license === 'creativeCommon');
// The new long videos of the followed channels this automation may use, oldest first: posted after it was switched on,
// not live, free to reuse when asked, and the length and language it wants.
export const pickUploads = (videos, a) => rankVideos(videos.filter((v) => Date.parse(v.publishedAt) > a.since && allowed(v, a)), a)
  .sort((x, y) => Date.parse(x.publishedAt) - Date.parse(y.publishedAt));
// When the channels posted too little that is new: their most viewed older videos, one channel after another.
export function pickOlder(videos, a, n) {
  const by = new Map();
  for (const v of rankVideos(videos.filter((x) => Date.parse(x.publishedAt) <= a.since && allowed(x, a)), a).sort((x, y) => y.views - x.views)) by.set(v.channelId, [...(by.get(v.channelId) || []), v]);
  const out = [];
  for (let round = 0; out.length < n && [...by.values()].some((l) => l.length > round); round++) for (const l of by.values()) if (l[round] && out.length < n) out.push(l[round]);
  return out;
}
// Each channel's uploads list: 1 quota unit a channel, and 1 for the details of each 50 videos.
async function newUploads(a) {
  const key = youtubeKey(), ids = { ...a.channelIds }, latest = [];
  for (const c of a.channels) {
    ids[c] ??= await resolveChannelId(c, key);
    latest.push(...(await yt('playlistItems', { part: 'contentDetails', playlistId: `UU${ids[c].slice(2)}`, maxResults: a.older ? 25 : 10 }, key)).map((i) => i.contentDetails.videoId));
  }
  patchAuto(a.id, { channelIds: ids });
  const fresh = latest.filter((id) => !a.used.includes(id) && !(a.queue || []).some((q) => q.id === id)), videos = [];
  for (let i = 0; i < fresh.length; i += 50) videos.push(...(await videosWithChannels(fresh.slice(i, i + 50), key)));
  const per = a.perCheck || Infinity, picked = pickUploads(videos, a).slice(0, per);
  if (a.older && picked.length < per) picked.push(...pickOlder(videos, a, per - picked.length));
  return picked.map(({ id, title, channel, publishedAt }) => ({ id, title, channel, publishedAt }));
}

// What happens once a clip is written: it gets its time, and what may go out without asking is scheduled.
export function plan(a, p) {
  const primaryAcc = p.yt?.[0] ? `yt:${p.yt[0]}` : p.ig?.[0] ? `ig:${p.ig[0]}` : p.ext?.[0] ? `ext:${p.ext[0]}` : 'default';
  // An earlier render can finish while this one is running. Recheck its slot at commit time.
  const reserved = taken(a, p.id), clock = Date.now();
  let at = p.at > clock && !reserved.includes(p.at) ? p.at : null;
  if (!at && a.asap) {
    at = clock + 60000;
    while (reserved.includes(at)) at += 60000;
  }
  if (!at) {
    const warm = warmup.nextWarmupSlot(primaryAcc, reserved, { livePriority: !!p.livePriority });
    at = warm && !reserved.includes(warm) ? warm : nextSlot(a, reserved, clock);
  }
  const now = automations().find((x) => x.id === a.id);
  const skipYtProfanity = getSettings().skipProfanityYouTube === 'on' && !!p.profanity?.found;
  // It may have been switched off, or told to ask first, while this was being made.
  const go = { yt: now?.auto && !skipYtProfanity ? p.yt : [], ig: now?.auto ? (p.ig || []) : [], ext: now?.extAuto ? p.ext || [] : [] };
  const ytSkipNote = skipYtProfanity && p.yt?.length ? 'YouTube skipped automatically: profanity detected in clip.' : '';
  const mergedNote = [p.note, ytSkipNote].filter(Boolean).join(' ') || null;
  if (!now?.on || p.problems?.length || p.hold || !(go.yt.length + go.ig.length + go.ext.length)) return update(p.id, { at, ...(mergedNote && { note: mergedNote }) }); // anything the guard found needs a person; so do held clips
  // The rest waits for a click, as its own post. Zernio's TikToks always do: its API makes you confirm you saw each video.
  const rest = { yt: skipYtProfanity ? [] : p.yt.filter((x) => !go.yt.includes(x)), tt: p.tt, ig: (p.ig || []).filter((x) => !go.ig.includes(x)), ext: (p.ext || []).filter((x) => !go.ext.includes(x)) };
  if (rest.yt.length || Object.keys(rest.tt).length || rest.ig.length || rest.ext.length) {
    const id = crypto.randomUUID();
    fs.cpSync(dir(p.id), dir(id), { recursive: true });
    save(path.join(dir(id), 'post.json'), { ...read(p.id), id, twin: p.id, at, ...rest, extAuto: false, ...(mergedNote && { note: mergedNote }) });
  }
  return update(p.id, { at, ...go, tt: {}, extAuto: go.ext.length > 0, status: 'scheduled', ...(mergedNote && { note: mergedNote }) });
}

// An original video about the next idea; the AI thinks of new ones when the list is empty.
async function startAi(a) {
  const winners = results.winners(posts(), a.id);
  let list = a.ideas || [];
  if (!list.length) {
    const niche = a.niche[(a.doneIdeas || []).length % a.niche.length], done = new Set((a.doneIdeas || []).map((x) => x.toLowerCase()));
    // What people read about today comes first: a timely video is found more. Without trends, the AI's own ideas.
    list = await radar.ideas(niche).then((r) => r.ideas.map((x) => x.topic).filter((x) => !done.has(x.toLowerCase())), () => []);
    if (!list.length) list = await studio.ideas(niche, a.doneIdeas || [], winners);
    if (!list.length) throw fail('The AI found no new ideas. Add some to the automation, or change the niche.');
  }
  const [topic, ...rest] = list, { under: second, style, fx, ...m } = a.make;
  const p = new URLSearchParams({ ...m, fx: JSON.stringify(fx || null), under: JSON.stringify(second), style: JSON.stringify(style) });
  const job = shorts.createFromTopic(p, { ...a.made, topic }, { autoId: a.id, automation: a.name, winners });
  patchAuto(a.id, { run: { job: job.id, ai: true, title: topic, channel: 'AI video' }, ideas: rest, doneIdeas: [...(a.doneIdeas || []), topic].slice(-300), error: null });
}

// Turns one clip into a post, planned for this automation's next free time (or `at`).
const post = (a, job, clip, credit, at) => fromClip({ job, clip }, { automation: a.name, autoId: a.id, ...(a.hold && { hold: true }), ...(credit && { credit }), ...(guard.strikeRisk(credit) && { warning: guard.strikeRisk(credit) }), at: at || nextSlot(a, taken(a)), yt: a.yt, tt: a.tt, ext: a.ext || [], privacy: a.privacy, kids: a.kids }, (p) => plan(a, p));

const HOUR = 3600000, WAITING = 10;
export const isOffline = (text) => /fetch failed|ENOTFOUND|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ECONNREFUSED|getaddrinfo failed|Failed to resolve|Could not reach|Connect Timeout/.test(text);
// Programs that could not get memory. yt-dlp then often dies with an empty "ERROR:" (2026-12-16: Windows had 0.4 of 32 GB left).
export const isOutOfMemory = (text) => /failed to allocate|Unable to allocate|not enough memory|MemoryError|OutOfMemory|bad allocation|Cannot allocate memory|paging file is too small|yt-dlp failed: ERROR:\s*(If it worked before|$)/i.test(text);
export const isRateLimited = (text) => /Sign in to confirm you.?re not a bot|HTTP Error 429|YouTube (?:page|feed) 429|Too Many Requests/i.test(text);
export const isCleanSkip = (text) => /This video is in .+,\s*not .+\.\s*Skipped\./i.test(text || '');
export const isVoiceDown = (text) => /^VoiceStudio is not running/.test(text); // the app is closed: not the video's fault
const OFFLINE = { error: 'No internet for a moment (the PC may have just woken up). Trying again in 5 minutes.', wait: 5 * 60000 };
const NO_MEMORY = { error: 'The PC has probably run out of memory. Close programs you do not need, or restart the PC. Trying again in 20 minutes.', wait: 20 * 60000 };
const RATE_LIMITED = { error: 'YouTube is temporarily rate-limiting this PC (bot check / 429). Paused for 1 hour to cool down; if it persists, try Home → Update yt-dlp.', wait: HOUR };
async function advance(a, jobs, force) {
  // 1. A video it picked: wait for its clips, then plan them.
  if (a.run) {
    const job = jobs.find((j) => j.id === a.run.job);
    if (job && !['done', 'error'].includes(job.status)) return;
    const offline = job?.status === 'error' && isOffline(job.error || '');
    const limited = job?.status === 'error' && isRateLimited(job.error || '');
    const memory = job?.status === 'error' && isOutOfMemory(job.error || '');
    const voiceDown = job?.status === 'error' && isVoiceDown(job.error || '');
    const cleanSkip = job?.status === 'error' && isCleanSkip(job.error || '');
    const stopped = !job || offline || memory || limited || voiceDown || /^Interrupted/.test(job.error || ''); // not the video's fault: it may be picked again
    if (limited) G.ytCooldownUntil = Math.max(G.ytCooldownUntil || 0, Date.now() + RATE_LIMITED.wait);
    const clips = job?.status !== 'done' ? [] : a.run.ai ? pickClips({ minScore: 0, max: 1 }, job) : pickClips(a, job);
    // Stopped on the Shorts page or clean language skip: mark used & move on quietly without a red Control Room alert.
    const error = clips.length || job?.error === shorts.STOPPED || cleanSkip ? null : !job ?'The video was deleted before it was finished.' : `"${a.run.title}": ${job.error || 'no clip reached your lowest score.'}`;
    // Marked first: a crash can skip a video but never post it twice.
    const fails = error && !stopped ? (a.fails || 0) + 1 : 0; // one bad video: try the next soon; many in a row: something else is wrong
    patchAuto(a.id, { run: null, fails, error: offline ? OFFLINE.error : memory ? NO_MEMORY.error : limited ? RATE_LIMITED.error : error, retryAt: cleanSkip ? Date.now() + 2 * 60000 : error ? Date.now() + (offline ? OFFLINE.wait : memory ? NO_MEMORY.wait : limited ? RATE_LIMITED.wait : voiceDown ? HOUR : fails < 4 ? 60000 : HOUR) : 0, ...(a.run.ai ? stopped && { ideas: [a.run.title, ...(a.ideas || [])], doneIdeas: (a.doneIdeas || []).filter((x) => x !== a.run.title) } : !stopped && !a.run.own && { used: [...a.used, a.run.video].slice(-500) }),
      ...(stopped && a.run.upload && { queue: [a.run.upload, ...(a.queue || [])] }) });
    // "As soon as ready": the first clip in a minute or two, then one an hour.
    for (const [k, c] of clips.entries()) await post({ ...a, hold: !!a.run.review }, job.id, c.i, a.run.ai || a.run.own ? null : oneLine(`Original video: ${a.run.title} by ${a.run.channel}`, 250) + ` https://youtu.be/${a.run.video}`, a.asap ? Date.now() + 2 * 60000 + k * HOUR : 0);
    return;
  }
  // 2. Videos made by hand on the Shorts page.
  if (a.source === 'clips') {
    for (const job of jobs.filter((j) => a.on && !jailed(a) && j.status === 'done' && !j.autoId && j.createdAt > a.since && !a.handled.includes(j.id))) {
      a.handled = [...a.handled, job.id].slice(-200);
      patchAuto(a.id, { handled: a.handled });
      for (const c of pickClips(a, job)) await post(a, job.id, c.i);
    }
    return;
  }
  const mine = posts().filter((p) => p.autoId === a.id && sameAccounts(a, p)), used = mine.map((p) => p.at), now = Date.now();
  const waiting = () => { if (mine.filter((p) => ['review', 'error'].includes(p.status)).length >= WAITING) throw fail(`Paused: ${WAITING} clips are waiting for you. Post or delete some.`); };
  // 2b. Live streamers are recorded and clipped by server/streamers.js, which schedules them through plan(a, p).
  if (a.source === 'streamers') return;
  // 3. New long videos of the followed channels: looked for at the check times (or "Make clips now"), then clipped one by one, oldest first.
  if (a.source === 'uploads') {
    if (!force && (!a.on || jailed(a, now) || now < a.retryAt || now < (G.ytCooldownUntil || 0) || mine.some((p) => p.status === 'writing'))) return;
    let queue = a.queue || [];
    if (force || dueCheck(a.checks || EVERY_5_HOURS, a.checkedAt || a.since, now, a.checkedAt ? a.checkDays || 1 : 1)) {
      const found = await newUploads(a);
      queue = [...queue, ...found.filter((v) => !queue.some((q) => q.id === v.id))];
      patchAuto(a.id, { checkedAt: now, queue });
    }
    if (!queue.length) { if (force) throw fail(`No ${a.older ? 'unused' : 'new'} long video from these channels${a.older ? '' : ' since this automation was switched on'}.`); return; }
    if (!force) waiting();
    patchAuto(a.id, { queue: queue.slice(1) });
    return startVideo(a, a.max, queue[0]);
  }
  // 4. Free times in the next 24 hours: pick a new video.
  const free = slots(a, now, 2).filter((t) => t <= now + 24 * HOUR && !used.includes(t)).length;
  if (!force) {
    if (!a.on || jailed(a, now) || !free || now < a.retryAt || (a.source !== 'ai' && now < (G.ytCooldownUntil || 0)) || mine.some((p) => p.status === 'writing')) return;
    waiting();
  }
  if (a.source === 'ai') await startAi(automations().find((x) => x.id === a.id) || a); // the idea list may just have been edited
  else await startVideo(a, Math.min(a.max, free || a.times.length));
}

async function runOne(a, jobs, force) {
  if (G.making.has(a.id)) return;
  G.making.add(a.id);
  try { await advance(a, jobs, force); } catch (e) {
    // No internet or YouTube rate limit: back off cleanly instead of hammering YouTube.
    const raw = `${e.message} ${e.cause?.code || ''}`;
    const offline = isOffline(raw);
    const limited = isRateLimited(raw);
    const memory = isOutOfMemory(raw);
    if (limited && !force) G.ytCooldownUntil = Math.max(G.ytCooldownUntil || 0, Date.now() + RATE_LIMITED.wait);
    patchAuto(a.id, offline ? { error: OFFLINE.error, retryAt: Date.now() + OFFLINE.wait }
      : memory ? { error: NO_MEMORY.error, retryAt: Date.now() + NO_MEMORY.wait }
      : limited ? { error: RATE_LIMITED.error, retryAt: Date.now() + RATE_LIMITED.wait }
        : { error: e.message, retryAt: Date.now() + HOUR });
    if (force) throw e;
  } finally { G.making.delete(a.id); }
}
export async function runNow(id) {
  const a = automations().find((x) => x.id === id);
  if (!a || a.source === 'clips') throw fail('This automation cannot be started by hand.');
  if (a.source === 'streamers') throw fail('Streamer automations cut clips automatically whenever the streamer goes live (open Live Streamers to check status).');
  if (a.run || G.making.has(id)) throw fail('It is already making a video.');
  if (jailed(a)) throw fail(`${a.name} is in the city jail until ${new Date(a.jailUntil).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}.`);
  await runOne(a, shorts.list(), true);
  return list();
}
// A long video someone chose (a link sent to an agent, or one the agents saw take off): clipped next, then posted at
// the automation's times like one it found itself.
// review: its clips wait for a person instead of going out by themselves.
export async function clipLink(id, url, { review = false } = {}) {
  const a = automations().find((x) => x.id === id), video = (String(url).match(/(?:v=|youtu\.be\/|shorts\/|live\/)([\w-]{11})/) || [])[1];
  if (!a) throw fail('That automation no longer exists.', 404);
  if (!video) throw fail('That is not a YouTube video link.');
  if (a.run || G.making.has(id)) throw fail(`${a.name} is making a video now. Send it again when that one is done.`);
  if (a.used.includes(video) || posts().some((p) => p.autoId === id && String(p.credit || '').includes(`youtu.be/${video}`))) throw fail(`${a.name} already made clips of that video.`);
  G.making.add(id); // before any wait: the clock or another link must not start a second video meanwhile
  try {
    let v = { id: video, title: 'YouTube video', channel: '' };
    try { const [x] = await videosWithChannels([video], youtubeKey()); if (x) v = { id: video, title: x.title, channel: x.channel }; } catch { /* clipped all the same */ }
    await startVideo(a, a.max, v);
    if (review) patchAuto(id, { run: { ...automations().find((x) => x.id === id).run, review: true } });
    return v;
  } finally { G.making.delete(id); }
}

// The owner's own video file (sent to an agent): cut with the automation's settings and posted like any other, no credit.
export async function clipFile(id, file, title) {
  const a = automations().find((x) => x.id === id);
  if (!a) throw fail('That automation no longer exists.', 404);
  if (a.run || G.making.has(id)) throw fail(`${a.name} is making a video now. Send it again when that one is done.`);
  G.making.add(id);
  try {
    const { under: second, style, fx, ...m } = a.make;
    const p = new URLSearchParams({ ...m, fx: JSON.stringify(fx || null), count: a.max, under: JSON.stringify(second), style: JSON.stringify(style), name: title });
    const job = shorts.createFromFile(p, file, { autoId: a.id, automation: a.name, strictLanguage: !!a.make.language });
    patchAuto(id, { run: { job: job.id, video: job.id, title, channel: '', own: true }, error: null });
    return { title };
  } finally { G.making.delete(id); }
}

const KEEP = 3 * 24 * HOUR; // downloaded videos are big; the clips were copied into the posts
async function runAutomations() {
  if (G.runningAutos) return;
  const autos = automations();
  if (!autos.length) return;
  G.runningAutos = true;
  try {
    const jobs = shorts.list();
    // Step through automations one at a time so multiple channels never fire simultaneous YouTube bursts.
    for (const a of autos) await runOne(a, jobs);
    for (const j of jobs) if (j.autoId && ['done', 'error'].includes(j.status) && Date.now() - j.createdAt > KEEP && !autos.some((a) => a.run?.job === j.id)) shorts.remove(j.id);
  } finally { G.runningAutos = false; }
}

// ---------- clock ----------
// globalThis: one clock per process even if this file is ever loaded twice (older versions ran inside Vite, which did), since two clocks would post twice.
const G = (globalThis.growthlabAutopost ??= { active: new Set() });
G.making ??= new Set();
G.checkAgain ??= {}; // TikTok profiles that could not be read: not before this time
G.seen ??= {}; // when each TikTok account's Chrome last asked for work
export function tick(now = Date.now()) {
  if (warmup.isAutopilotOn()) {
    for (const p of posts().filter((x) => x.status === 'scheduled' && x.at <= now && !G.active.has(x.id))) {
      if (now - p.at > LATE) { update(p.id, { status: 'error', error: 'Missed: Vexel was closed at that time. Choose a new time.' }); continue; }
      G.active.add(p.id);
      publish(p.id).catch((e) => { try { update(p.id, { status: 'error', step: '', error: e.message }); } catch { /* deleted */ } }).finally(() => G.active.delete(p.id));
    }
  }
  checkHandoffs(now);
  if (process.env.NODE_TEST_CONTEXT) return;
  if (warmup.isAutopilotOn()) runAutomations();
  results.maybe(posts(), now);
  checkTikTok().catch((e) => console.error('TikTok check:', e.message));
}
if (!process.env.NODE_TEST_CONTEXT) {
  for (const p of posts()) {
    if (p.status === 'writing') update(p.id, { status: 'error', step: '', error: 'Interrupted: the app was restarted. Press Write again.' });
    if (p.status === 'posting' && !G.active.has(p.id)) update(p.id, { status: 'error', step: '', error: 'Interrupted while posting. Check the account first: it may already be there.' });
  }
  clearInterval(G.timer);
  G.timer = setInterval(() => { try { tick(); } catch (e) { console.error('Autopost:', e.message); } }, 20000);
}
