// The accounts behind the automations: their numbers, and the name, bio and picture of their TikTok profiles, which the
// Vexel extension puts there. Kept in <data folder>/profiles.json.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { imageBytes } from './image.js';
import { DATA, readJson, writeJson } from './paths.js';
import { plainAccount as plain } from './tiktok.js';
import { getSettings } from './settings.js';
import * as autopost from './autopost.js';
import * as results from './results.js';
import * as control from './control.js';
import * as remote from './remote.js';

// Older versions kept the profile changes in city.json and the pictures in the "city" folder.
const FILE = path.join(DATA, 'profiles.json'), OLD_PICS = path.join(DATA, 'city'), PICS = fs.existsSync(OLD_PICS) ? OLD_PICS : path.join(DATA, 'profile-pictures');
const WEEK = 7 * 86400000, LOST = 20 * 60000;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const read = () => ({ profiles: (readJson(FILE, null) || readJson(path.join(DATA, 'city.json'), {})).profiles || [] });
const write = (x) => writeJson(FILE, x);
const protectedAccounts = () => (readJson(path.join(DATA, 'agents.json'), {}).team?.protected || []).map(plain);
export const list = () => read().profiles.slice(-20);

function tell(text) {
  if (getSettings().alerts !== 'off') control.toast('Vexel', text);
  remote.tell(`👤 ${text}`);
}

// What each automation is doing right now, and its numbers.
export function channels(posts = autopost.posts(), autos = autopost.list().automations, now = Date.now()) {
  const owner = new Map(posts.map((p) => [p.id, p])), rows = results.report(posts).rows, views = new Map(rows.map((r) => [r.id, r.views]));
  const all = autos.map((a) => {
    const mine = rows.filter((r) => { const p = owner.get(r.id); return p?.autoId === a.id && (p.createdAt || 0) > (a.bornAt || 0); });
    const next = posts.filter((p) => p.autoId === a.id && p.status === 'scheduled' && p.at > now).sort((x, y) => x.at - y.at)[0];
    const doing = !a.on ? 'Sleeping (switched off)'
      : a.run ? `Making "${a.run.title}"${a.step ? ` · ${a.step}` : ''}`
        : posts.some((p) => p.autoId === a.id && ['posting', 'handoff'].includes(p.status)) ? 'Posting a video'
          : a.error || (next ? `Next post ${new Date(next.at).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : 'Waiting for the next free time');
    const week = rows.filter((r) => owner.get(r.id)?.autoId === a.id && now - r.at < WEEK);
    const recent = posts.filter((p) => p.autoId === a.id).sort((x, y) => (y.at || y.createdAt) - (x.at || x.createdAt)).slice(0, 6)
      .map((p) => ({ id: p.id, title: p.title || p.name, status: p.status, at: p.postedAt || p.at || p.createdAt, views: views.get(p.id) ?? null }));
    return { id: a.id, name: a.name, on: a.on, niche: a.niche || [], doing, videos: mine.length, views: Math.round(mine.reduce((s, r) => s + r.views, 0) / Math.max(1, mine.length)), rows: mine,
      week: { videos: new Set(week.map((r) => r.id)).size, views: week.reduce((s, r) => s + r.views, 0) }, recent };
  });
  const others = all.filter((c) => c.videos).map((c) => c.views);
  return all.map(({ rows: mine, ...c }) => ({ ...c, health: results.health(mine, others, now) }));
}

// ---------- name, bio and picture on TikTok ----------
export async function avatar(v) {
  const img = await imageBytes(`Profile picture for a short-video account about ${v.niche}, inspired by the emoji ${v.icon}: one bold simple centered symbol, vivid colors, clean background, no text, no letters`, Date.now() % 1e9, 768, 768);
  fs.mkdirSync(PICS, { recursive: true });
  const file = `${crypto.randomUUID()}.${img.type === 'image/png' ? 'png' : img.type === 'image/webp' ? 'webp' : 'jpg'}`;
  fs.writeFileSync(path.join(PICS, file), img.bytes);
  return file;
}
// Saves a user-uploaded profile picture (PNG, JPEG, or WebP) for a TikTok profile update job.
export function saveAvatar(bytes, contentType = '') {
  if (!bytes?.length) throw fail('Choose an image file first.');
  const t = String(contentType || '').toLowerCase();
  const isPng = t.includes('png') || (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47);
  const isWebp = t.includes('webp') || (bytes.length > 12 && bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP');
  const isJpg = t.includes('jpeg') || t.includes('jpg') || (bytes[0] === 0xff && bytes[1] === 0xd8);
  const ext = isPng ? 'png' : isWebp ? 'webp' : isJpg ? 'jpg' : '';
  if (!ext) throw fail('Upload a PNG, JPG, or WebP image.');
  fs.mkdirSync(PICS, { recursive: true });
  const file = `${crypto.randomUUID()}.${ext}`;
  fs.writeFileSync(path.join(PICS, file), bytes);
  return { file };
}
// Queues a TikTok profile change (display name, bio, picture) for any TikTok account (niche automation or streamer cutter).
export function queueAccountProfile({ account, name = '', bio = '', picture = null, autoId = null }, now = Date.now()) {
  const handle = `@${plain(account)}`;
  if (!/^@[\w.]{2,30}$/.test(handle)) throw fail('Write the TikTok account like @name.');
  const safe = protectedAccounts();
  if (safe.includes(plain(handle))) throw fail('That account is protected: its TikTok profile is never changed.');
  if (picture && !/^[\w-]+\.(png|jpg|webp)$/.test(picture)) throw fail('Invalid profile picture file.');
  const s = read();
  const jobs = s.profiles.filter((j) => !(plain(j.account) === plain(handle) && j.status === 'waiting'));
  jobs.push({ id: crypto.randomUUID(), autoId, account: handle, name: String(name || '').slice(0, 30), bio: String(bio || '').slice(0, 80), picture: picture || null, at: now, status: 'waiting' });
  write({ ...s, profiles: jobs.slice(-50) });
  return list();
}
export function rebindProfileAccount(oldAccount, newAccount) {
  const from = plain(oldAccount), to = `@${plain(newAccount)}`;
  if (!from || !/^@[\w.]{2,30}$/.test(to) || from === plain(to)) return 0;
  const s = read();
  let n = 0;
  const profiles = s.profiles.map((j) => {
    if (plain(j.account) !== from || !['waiting', 'error'].includes(j.status)) return j;
    n++;
    return { ...j, account: to, status: 'waiting', error: '' };
  });
  if (n) write({ ...s, profiles });
  return n;
}
// A change for every TikTok account of the automation; a newer one replaces one still waiting.
export function queueProfile(autoId, { bio = '', picture = null } = {}, now = Date.now()) {
  const a = autopost.automations().find((x) => x.id === autoId);
  if (!a) throw fail('That account no longer exists.', 404);
  if (!a.ext?.length) throw fail('This automation posts to no TikTok account through the Vexel extension.');
  const safe = protectedAccounts();
  if (a.ext.some((x) => safe.includes(plain(x)))) throw fail('That account is protected: its TikTok profile is never changed.');
  const s = read(), mine = new Set(a.ext.map(plain));
  const jobs = s.profiles.filter((j) => !(mine.has(plain(j.account)) && j.status === 'waiting'));
  for (const account of a.ext) jobs.push({ id: crypto.randomUUID(), autoId, account, name: String(a.name).slice(0, 30), bio, picture, at: now, status: 'waiting' });
  write({ ...s, profiles: jobs.slice(-50) });
  return list();
}
// The extension of `account` asks for work: the oldest waiting change, claimed so it is never handed out twice.
export function profileFor(account, now = Date.now()) {
  const s = read(), list = s.profiles, lost = list.filter((x) => x.status === 'claimed' && now - x.claimedAt > LOST);
  for (const x of lost) Object.assign(x, { status: 'error', error: 'Chrome stopped answering. Look at the TikTok profile: the change may be there.' });
  const j = list.find((x) => due(x, now) && plain(x.account) === plain(account));
  if (j) Object.assign(j, { status: 'claimed', claimedAt: now });
  if (j || lost.length) write(s); // asked every 30 s per account: saved only when something changed
  return j ? { id: j.id, account: j.account, name: j.name, bio: j.bio, picture: !!j.picture } : null;
}
// later: TikTok locks the name until then (once in 7 days); the rest is done and the name is tried again after it.
export function profileDone({ id, error, later }, now = Date.now()) {
  const s = read(), j = s.profiles.find((x) => x.id === id && x.status === 'claimed');
  if (!j) throw fail('Nothing was waiting for that change.');
  const wait = error && later > now && later < now + 40 * 86400000;
  Object.assign(j, wait ? { status: 'waiting', notBefore: later, error: String(error).slice(0, 300), picture: null } : error ? { status: 'error', error: String(error).slice(0, 300) } : { status: 'done', doneAt: now, error: '' });
  write(s);
  tell(wait ? `${j.account}: bio and picture done; ${j.error}` : error ? `${j.account}: the profile change failed. ${j.error}` : `${j.account} on TikTok is now "${j.name}".`);
  return { ok: true };
}
const due = (j, now) => j.status === 'waiting' && !(j.notBefore > now);
// Work waiting for a TikTok account's Chrome (opened by chrome.js when it is closed).
export const profileWaiting = (now = Date.now()) => read().profiles.filter((j) => due(j, now)).map((j) => j.account);
export function picture(id) {
  const j = read().profiles.find((x) => x.id === id);
  if (!j?.picture || !/^[\w-]+\.(png|jpg|webp)$/.test(j.picture)) throw fail('No picture for that change.', 404);
  return { file: path.join(PICS, j.picture), type: `image/${j.picture.endsWith('jpg') ? 'jpeg' : j.picture.split('.').pop()}` };
}
