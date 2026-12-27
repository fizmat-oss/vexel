// The city newspaper: every morning the AI writes a short paper from the last day's facts (posts, views, coins,
// lawyers, the court) and it also goes to Telegram. Kept 30 days in <data folder>/news.json.
import path from 'node:path';
import { z } from 'zod';
import { ask } from './ai.js';
import { DATA, readJson, writeJson } from './paths.js';
import * as autopost from './autopost.js';
import * as results from './results.js';
import * as shorts from './shorts.js';
import * as city from './city.js';
import * as remote from './remote.js';

const FILE = path.join(DATA, 'news.json'), DAY = 86400000, HOUR = 3600000;
const read = () => readJson(FILE, []);
const save = (x) => writeJson(FILE, x);
const sameDay = (a, b) => new Date(a).toDateString() === new Date(b).toDateString();

// What happened in the last day, in plain numbers: the AI only writes it up.
export function facts(now = Date.now()) {
  const day = results.recap(autopost.posts(), shorts.list(), now), c = city.city(now), since = now - DAY;
  return {
    viewsLastDay: day.views, viewsDayBefore: day.before, posted: day.posted.map((p) => p.title), bestVideo: day.best && { title: day.best.title, views: day.best.views }, streakDays: day.streak,
    accounts: c.citizens.map((x) => ({ name: x.name, niche: x.niche.join(', '), doing: x.doing.text, coins: x.coins, lawyer: x.lawyer?.name || null, grade: x.grade || null, crown: x.crown })),
    money: c.ledger.filter((x) => x.at > since).map((x) => `${x.name}: ${x.amount > 0 ? '+' : ''}${x.amount} (${x.why})`),
    court: c.courts[0] && c.courts[0].at > since ? { why: c.courts[0].why, verdict: c.courts[0].verdict?.text || null, lawyer: c.courts[0].lawyer || null } : null,
    nextCourt: new Date(c.next).toDateString(),
    profileChanges: c.profiles.filter((j) => (j.doneAt || j.at) > since).map((j) => `${j.account} -> "${j.name}": ${j.status}${j.error ? ` (${j.error})` : ''}`),
  };
}

const Paper = z.object({ headline: z.string(), stories: z.array(z.object({ title: z.string(), text: z.string() })), tip: z.string() });
export async function write(now = Date.now()) {
  const f = facts(now);
  const p = await ask({ role: 'operations', schema: Paper, task: `You write "The Vexel Dispatch", a crisp, energetic morning executive briefing covering Vexel City's creator accounts, performance velocity, coins, lawyers, and court rulings. Use ONLY the facts in the input — never invent numbers.
headline: one punchy front-page line. stories: 3 to 5 tight stories (sharp headline + 1-3 clear, concrete sentences covering views, posts, standout accounts, earnings, and court updates). tip: one sharp, immediately actionable growth move for today.` }, f, {});
  const paper = { at: now, headline: String(p.headline).slice(0, 140), stories: p.stories.slice(0, 5).map((s) => ({ title: String(s.title).slice(0, 100), text: String(s.text).slice(0, 500) })), tip: String(p.tip).slice(0, 300), views: f.viewsLastDay, posted: f.posted.length };
  save([paper, ...read().filter((x) => !sameDay(x.at, now))].slice(0, 30));
  remote.tell(`📰 The Vexel Dispatch\n\n${paper.headline}\n\n${paper.stories.map((s) => `• ${s.title}\n${s.text}`).join('\n\n')}\n\n💡 ${paper.tip}`);
  return list();
}
export const list = () => ({ papers: read() });

const G = (globalThis.clipnautNews ??= {});
if (!process.env.NODE_TEST_CONTEXT) {
  clearInterval(G.timer);
  // From 8:00, once a day; a failed try (no AI) is tried again an hour later.
  G.timer = setInterval(() => {
    const now = Date.now();
    if (new Date(now).getHours() >= 8 && !read().some((x) => sameDay(x.at, now)) && !G.busy) { G.busy = true; write(now).catch((e) => console.error('Newspaper:', e.message)).finally(() => { G.busy = false; }); }
  }, HOUR);
}
export async function writeNow() {
  if (G.busy) throw Object.assign(new Error('The newspaper is being written.'), { status: 409 });
  G.busy = true;
  try { return await write(); } finally { G.busy = false; }
}
