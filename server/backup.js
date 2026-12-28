// A daily copy of what Vexel knows: automations, TikTok profile changes, results, the newspaper, title tests and every post's
// texts. Not the videos (too big) and never the keys (settings.json): those stay on this PC only. It goes into
// OneDrive when this PC has it, so a broken PC loses nothing. The last 14 days are kept.
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './paths.js';

const POSTS = process.env.GROWTHLAB_POSTS || path.join(DATA, 'posts');
export const DEST = process.env.CLIPNAUT_BACKUP || path.join(process.env.OneDrive || DATA, 'Vexel backups');
const FILES = [
  [POSTS, 'automations.json'],
  [POSTS, 'results.json'],
  [DATA, 'profiles.json'],
  [DATA, 'news.json'],
  [DATA, 'titletests.json'],
  [DATA, 'history.json'],
  [DATA, 'streamers.json'],
  [DATA, 'warmup.json'],
  [DATA, 'firefox-accounts.json'],
];
const KEEP = 14;
const today = (now) => new Date(now - new Date(now).getTimezoneOffset() * 60000).toISOString().slice(0, 10);

export function backup(now = Date.now()) {
  const dir = path.join(DEST, today(now)), tmp = `${dir}.tmp`;
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  for (const [from, name] of FILES) if (fs.existsSync(path.join(from, name))) fs.copyFileSync(path.join(from, name), path.join(tmp, name));
  // Include a secret-redacted copy of agents.json (never writes bot tokens or Reddit secrets to cloud backups).
  const agentsPath = path.join(DATA, 'agents.json');
  if (fs.existsSync(agentsPath)) {
    try {
      const ag = JSON.parse(fs.readFileSync(agentsPath, 'utf8'));
      const safeAgents = {
        ...ag,
        reddit: ag.reddit ? { id: ag.reddit.id || '' } : null,
        agents: (ag.agents || []).map(({ token, ...rest }) => rest),
      };
      fs.writeFileSync(path.join(tmp, 'agents-safe.json'), JSON.stringify(safeAgents, null, 2));
    } catch { /* skip unreadable */ }
  }
  const posts = fs.readdirSync(POSTS, { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => { try { return [JSON.parse(fs.readFileSync(path.join(POSTS, d.name, 'post.json'), 'utf8'))]; } catch { return []; } });
  fs.writeFileSync(path.join(tmp, 'posts.json'), JSON.stringify(posts));
  fs.rmSync(dir, { recursive: true, force: true });
  fs.renameSync(tmp, dir); // whole or not at all
  for (const old of days().slice(KEEP)) fs.rmSync(path.join(DEST, old.day), { recursive: true, force: true });
  return list();
}
const days = () => { try { return fs.readdirSync(DEST).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().reverse().map((day) => ({ day })); } catch { return []; } };
export function list() {
  return { folder: DEST, days: days().map(({ day }) => ({ day, bytes: fs.readdirSync(path.join(DEST, day)).reduce((s, f) => s + fs.statSync(path.join(DEST, day, f)).size, 0) })) };
}

const G = (globalThis.clipnautBackup ??= {});
if (!process.env.NODE_TEST_CONTEXT) {
  clearInterval(G.timer);
  const daily = () => { try { if (!days().some((d) => d.day === today(Date.now()))) backup(); } catch (e) { console.error('Backup:', e.message); } };
  G.timer = setInterval(daily, 3600000);
  setTimeout(daily, 60000);
}
