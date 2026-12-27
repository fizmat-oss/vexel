// Centralized disk hygiene for Vexel:
// - Removes orphaned raw live-stream recordings in <data>/streamers-recordings/
// - Prunes old finished/errored Shorts jobs in <data>/shorts/ (keeping fonts and active jobs safe)
// - Drops local video copies of already-posted posts (history stays intact)
import fs from 'node:fs';
import path from 'node:path';
import { DATA } from './paths.js';
import { getSettings } from './settings.js';
import * as autopost from './autopost.js';

export const RECORDINGS_DIR = path.join(DATA, 'streamers-recordings');
export const SHORTS_DIR = path.join(DATA, 'shorts');

export function dirBytes(p) {
  try {
    const s = fs.statSync(p);
    return s.isDirectory() ? fs.readdirSync(p).reduce((n, f) => n + dirBytes(path.join(p, f)), 0) : s.size;
  } catch {
    return 0;
  }
}

// Deletes raw stream segment files older than `maxAgeMs` outside active recording sessions, plus empty session folders.
export function pruneRecordings({ root = RECORDINGS_DIR, maxAgeMs = 6 * 3600000, activeDirs = new Set(), now = Date.now() } = {}) {
  let bytes = 0, files = 0;
  if (!fs.existsSync(root)) return { bytes, files };
  for (const name of fs.readdirSync(root)) {
    const sessionDir = path.join(root, name);
    if (activeDirs.has(sessionDir)) continue;
    let st;
    try { st = fs.statSync(sessionDir); } catch { continue; }
    if (!st.isDirectory()) {
      if (now - st.mtimeMs >= maxAgeMs) {
        try { fs.rmSync(sessionDir, { force: true }); bytes += st.size; files++; } catch { /* locked */ }
      }
      continue;
    }
    for (const f of fs.readdirSync(sessionDir)) {
      const full = path.join(sessionDir, f);
      let fst;
      try { fst = fs.statSync(full); } catch { continue; }
      if (now - fst.mtimeMs < maxAgeMs) continue;
      try { fs.rmSync(full, { recursive: true, force: true }); bytes += fst.size; files++; } catch { /* locked */ }
    }
    try {
      if (fs.readdirSync(sessionDir).length === 0) fs.rmdirSync(sessionDir);
    } catch { /* ignore */ }
  }
  return { bytes, files };
}

// Deletes finished/errored Shorts job directories older than `maxAgeDays` (never touches fonts/ or running jobs).
export function pruneShorts({ root = SHORTS_DIR, maxAgeDays = 3, minAgeMs = null, now = Date.now() } = {}) {
  let bytes = 0, jobs = 0;
  if (!fs.existsSync(root)) return { bytes, jobs };
  const cutoffMs = minAgeMs != null ? minAgeMs : Math.max(0, Number(maxAgeDays) || 0) * 86400000;
  for (const name of fs.readdirSync(root)) {
    if (name === 'fonts') continue;
    const jobDir = path.join(root, name);
    const metaPath = path.join(jobDir, 'job.json');
    let meta = null;
    try { meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')); } catch { meta = null; }
    // Keep any job that is still actively downloading/transcribing/rendering/waiting for approval.
    if (meta && !['done', 'error'].includes(meta.status)) continue;
    let refTime = meta?.createdAt || 0;
    try { refTime = Math.max(refTime, fs.statSync(metaPath).mtimeMs); } catch {
      try { refTime = Math.max(refTime, fs.statSync(jobDir).mtimeMs); } catch { /* ignore */ }
    }
    if (now - refTime < cutoffMs) continue;
    const b = dirBytes(jobDir);
    try {
      fs.rmSync(jobDir, { recursive: true, force: true, maxRetries: 3 });
      bytes += b;
      jobs++;
    } catch { /* file in use by player */ }
  }
  return { bytes, jobs };
}

export function cleanPostedVideos() {
  let bytes = 0, count = 0;
  for (const p of autopost.posts()) {
    if (p.status === 'posted' && !p.videoGone) {
      const freed = autopost.dropVideo(p.id);
      if (freed > 0) { bytes += freed; count++; }
    }
  }
  return { bytes, count };
}

// Full disk cleanup: posted video files + raw stream recordings + finished Shorts jobs.
export function cleanAll({ maxAgeDays, includePosted = true, forceAllDone = false, activeDirs = new Set(), now = Date.now() } = {}) {
  const s = getSettings();
  const days = maxAgeDays !== undefined ? Number(maxAgeDays) : (Number(s.autoCleanDays) || 3);
  const posted = includePosted ? cleanPostedVideos() : { bytes: 0, count: 0 };
  const recordings = pruneRecordings({ maxAgeMs: forceAllDone ? 10 * 60000 : 6 * 3600000, activeDirs, now });
  const shorts = pruneShorts({ maxAgeDays: days, minAgeMs: forceAllDone ? 60 * 60000 : null, now });
  return {
    bytes: posted.bytes + recordings.bytes + shorts.bytes,
    posted: posted.count,
    recordings: recordings.files,
    shorts: shorts.jobs,
    breakdown: { posted: posted.bytes, recordings: recordings.bytes, shorts: shorts.bytes },
  };
}

const G = (globalThis.vexelCleanup ??= { timer: null, getActiveDirs: () => new Set() });
export const setActiveRecordingDirs = (fn) => { G.getActiveDirs = fn; };

export function runAutoCleanIfEnabled() {
  const s = getSettings();
  if (s.autoClean === 'off') return null;
  return cleanAll({
    maxAgeDays: Number(s.autoCleanDays) || 3,
    includePosted: true,
    forceAllDone: false,
    activeDirs: G.getActiveDirs ? G.getActiveDirs() : new Set(),
  });
}

if (!process.env.NODE_TEST_CONTEXT) {
  clearInterval(G.timer);
  G.timer = setInterval(() => {
    try { runAutoCleanIfEnabled(); } catch (e) { console.error('Cleanup:', e.message); }
  }, 3600000);
  G.timer.unref?.();
}
