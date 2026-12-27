// Title lab: a YouTube video keeps title A for 2 days, then gets title B for 2 days; the title that won more views
// stays. One test per video, checked every hour. Kept in <data folder>/titletests.json.
import path from 'node:path';
import { DATA, readJson, writeJson } from './paths.js';
import * as optimize from './optimize.js';

const FILE = path.join(DATA, 'titletests.json'), HOUR = 3600000, ROUND = 48 * HOUR;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const read = () => readJson(FILE, []);
const save = (x) => writeJson(FILE, x);
export const list = () => ({ tests: read() });

// The next step of one test, from the video's views now. Pure: returns the changed test and the title to set, if any.
// shortcut: compares raw views won in each 2-day round; a video gets fewer views as it ages, so B starts a bit behind.
export function step(t, views, now) {
  if (t.phase === 'a' && now - t.start >= ROUND) return { t: { ...t, phase: 'b', switched: now, gainA: views - t.base, mid: views }, title: t.b };
  if (t.phase === 'b' && now - t.switched >= ROUND) {
    const gainB = views - t.mid, winner = gainB > t.gainA ? 'b' : 'a';
    return { t: { ...t, phase: 'done', end: now, gainB, winner }, title: winner === 'a' ? t.a : null };
  }
  return { t, title: null };
}

const video = async (id) => (await optimize.myVideos()).find((v) => v.id === id) || (() => { throw fail('That video is not on your connected channel.', 404); })();
const retitle = async (v, title) => optimize.save({ id: v.id, title, description: v.description, tags: v.tags });

export async function start({ id, b }, now = Date.now()) {
  b = String(b || '').trim();
  const all = read();
  if (all.some((t) => t.id === id && t.phase !== 'done')) throw fail('This video already has a title test running.');
  const v = await video(id);
  if (!b || b === v.title) throw fail('Write a second title that is different from the current one.');
  optimize.cleanEdit({ title: b, description: v.description, tags: v.tags }); // YouTube's rules, checked before the test starts
  save([{ id, video: v.title, a: v.title, b, phase: 'a', start: now, base: v.views }, ...all].slice(0, 50));
  return list();
}
export function stop(id) {
  save(read().filter((t) => !(t.id === id && t.phase !== 'done')));
  return list();
}

export async function tick(now = Date.now()) {
  const all = read();
  if (!all.some((t) => t.phase !== 'done')) return;
  const mine = await optimize.myVideos();
  for (const [i, t] of all.entries()) {
    const v = t.phase !== 'done' && mine.find((x) => x.id === t.id);
    if (!v) continue;
    const r = step(t, v.views, now);
    if (r.title && r.title !== v.title) await retitle(v, r.title);
    all[i] = r.t;
  }
  save(all);
}

const G = (globalThis.clipnautTitles ??= {});
if (!process.env.NODE_TEST_CONTEXT) {
  clearInterval(G.timer);
  G.timer = setInterval(() => tick().catch((e) => console.error('Title lab:', e.message)), HOUR);
}
