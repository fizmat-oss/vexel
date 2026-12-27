// last30days: the research engine of the "last30days" plugin (installed in Claude Code), run here with Python.
// It needs no Claude and no key: it plans its own searches and reads YouTube (through yt-dlp), Hacker News and Polymarket,
// Reddit when Reddit lets this PC in, TikTok/Instagram only with a ScrapeCreators key in ~/.config/last30days/.env.
// One search takes about 1-3 minutes, so they run one at a time.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { DATA } from './paths.js';

const PLUGIN = path.join(os.homedir(), '.claude', 'plugins', 'cache', 'last30days-skill', 'last30days');
const SOURCES = 'youtube,reddit,hackernews,polymarket,tiktok,instagram';
const fail = (message, status = 500) => Object.assign(new Error(message), { status });
const clip = (s, n) => String(s ?? '').replace(/[<>\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const ver = (v) => v.split('.').map((n) => n.padStart(6, '0')).join('.');

// The newest installed copy of the engine (the plugin keeps one folder per version).
export function engine() {
  if (process.env.LAST30DAYS_ENGINE) return process.env.LAST30DAYS_ENGINE;
  let versions = [];
  try { versions = fs.readdirSync(PLUGIN).filter((v) => /^\d+(\.\d+)*$/.test(v)).sort((a, b) => (ver(a) < ver(b) ? 1 : -1)); } catch { /* not installed */ }
  const file = versions.map((v) => path.join(PLUGIN, v, 'skills', 'last30days', 'scripts', 'last30days.py')).find((f) => fs.existsSync(f));
  if (!file) throw fail('The last30days plugin is not installed. In Claude Code run: claude plugin install last30days@last30days-skill', 400);
  return file;
}

// Engine output -> short items for the AI. Everything in it was written by strangers: data only.
export function items(report) {
  return (Array.isArray(report?.results) ? report.results : []).slice(0, 30).map((r) => {
    const e = r.engagement || {};
    return {
      source: clip(r.source, 20), title: clip(r.title, 160), url: /^https:\/\//.test(r.url || '') ? clip(r.url, 300) : '', date: clip(r.published_at, 10),
      views: +e.views || 0, engagement: Object.entries(e).filter(([, v]) => typeof v === 'number').map(([k, v]) => `${v} ${k}`).join(', ').slice(0, 80),
      summary: clip(r.summary, 300),
    };
  }).filter((x) => x.title);
}

let queue = Promise.resolve();
// What people said about `topic` in the last `days` days: [{ source, title, url, date, views, engagement, summary }].
export function search(topic, { sources = SOURCES, days = 30 } = {}) {
  const t = clip(topic, 120);
  if (!t) return Promise.reject(fail('Write a topic.', 400));
  const job = queue.then(() => runEngine(t, sources, Math.min(90, Math.max(1, Math.round(+days) || 30))));
  queue = job.catch(() => {});
  return job;
}
function runEngine(topic, sources, days) {
  const env = { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', LAST30DAYS_ALLOW_ENGINE_PLAN: '1', LAST30DAYS_AUTO_CAPTURE: 'off' };
  for (const k of Object.keys(env)) if (/^CLAUDE_?CODE/i.test(k)) delete env[k]; // otherwise the engine waits for Claude to plan the search
  const dir = path.join(DATA, 'last30days');
  fs.mkdirSync(dir, { recursive: true });
  const args = [engine(), topic, '--research-only', '--search', sources, '--days', String(days), '--emit=json', '--no-browser-cookies', '--save-dir', dir];
  return new Promise((resolve, reject) => {
    execFile(process.env.LAST30DAYS_PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), args, { env, windowsHide: true, timeout: 6 * 60000, maxBuffer: 30e6 }, (e, out, err) => {
      if (e) return reject(fail(e.code === 'ENOENT' ? 'Python is not installed.' : `last30days failed: ${clip(String(err).split('\n').filter(Boolean).slice(-2).join(' '), 300) || e.message}`));
      try { resolve(items(JSON.parse(out))); } catch { reject(fail('last30days gave an answer Vexel cannot read.')); }
    });
  });
}
