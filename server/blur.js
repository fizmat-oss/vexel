// Per-streamer / per-channel webcam ad blur zones (<data folder>/blur-zones.json)
// and webcam frame extraction for the interactive crosshair Blur Editor.
import fs from 'node:fs';
import path from 'node:path';
import { run } from './ffmpeg.js';
import * as banners from './banners.js';
import * as uq from './uniqualize.js';
import { DATA, readJson, writeJson } from './paths.js';

const FILE = path.join(DATA, 'blur-zones.json');
const FRAMES_DIR = path.join(DATA, 'blur-frames');
fs.mkdirSync(FRAMES_DIR, { recursive: true });

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

export function cleanTarget(t) {
  const s = String(t || '').trim().toLowerCase().replace(/[^a-z0-9_.:-]/g, '_').slice(0, 80);
  return s || '';
}

export function cleanZones(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const z of raw) {
    if (!z || typeof z !== 'object') continue;
    const x = Math.max(0, Math.min(0.98, Number(Array.isArray(z) ? z[0] : z.x)));
    const y = Math.max(0, Math.min(0.98, Number(Array.isArray(z) ? z[1] : z.y)));
    const w = Math.max(0, Math.min(1 - x, Number(Array.isArray(z) ? z[2] : z.w)));
    const h = Math.max(0, Math.min(1 - y, Number(Array.isArray(z) ? z[3] : z.h)));
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) continue;
    if (w < 0.015 || h < 0.015) continue;
    out.push({ x: +x.toFixed(4), y: +y.toFixed(4), w: +w.toFixed(4), h: +h.toFixed(4) });
    if (out.length >= 12) break;
  }
  return out;
}

function readAll() {
  const d = readJson(FILE, {});
  return d && typeof d === 'object' ? d : {};
}

export function list() {
  const all = readAll();
  const out = {};
  for (const [k, v] of Object.entries(all)) {
    const fp = path.join(FRAMES_DIR, `${k}.jpg`);
    out[k] = {
      zones: cleanZones(v?.zones || []),
      ref: v?.ref === 'crop' ? 'crop' : 'box',
      updatedAt: v?.updatedAt || 0,
      hasFrame: fs.existsSync(fp),
    };
  }
  return out;
}

export function get(target) {
  const k = cleanTarget(target);
  if (!k) return { target: '', zones: [], ref: 'box', hasFrame: false };
  const all = readAll();
  const v = all[k];
  const fp = path.join(FRAMES_DIR, `${k}.jpg`);
  return {
    target: k,
    zones: cleanZones(v?.zones || []),
    ref: v?.ref === 'crop' ? 'crop' : 'box',
    updatedAt: v?.updatedAt || 0,
    hasFrame: fs.existsSync(fp),
  };
}

export function zonesForTarget(target) {
  const k = cleanTarget(target);
  if (!k) return [];
  return get(k).zones;
}

export function save(target, { zones = [], ref = 'box' } = {}) {
  const k = cleanTarget(target);
  if (!k) throw fail('Target key is required.');
  const all = readAll();
  const cleaned = cleanZones(zones);
  all[k] = { zones: cleaned, ref: ref === 'crop' ? 'crop' : 'box', updatedAt: Date.now() };
  writeJson(FILE, all);
  return get(k);
}

export function remove(target) {
  const k = cleanTarget(target);
  if (!k) throw fail('Target key is required.');
  const all = readAll();
  delete all[k];
  writeJson(FILE, all);
  try { fs.rmSync(path.join(FRAMES_DIR, `${k}.jpg`), { force: true }); } catch { /* ignore */ }
  return { ok: true };
}

export async function extractWebcamFrame(target, videoFile, facecam = null) {
  const k = cleanTarget(target);
  if (!k) throw fail('Target key is required.');
  if (!fs.existsSync(videoFile)) throw fail('Video file not found.', 404);
  const m = await banners.probe(videoFile);
  const out = path.join(FRAMES_DIR, `${k}.jpg`);
  const ss = Math.min(Math.max(0.5, m.duration * 0.25), Math.max(0.5, m.duration - 0.5));
  const vf = facecam && facecam.w > 20 && facecam.h > 20
    ? `crop=${Math.min(m.width, Math.round(facecam.w))}:${Math.min(m.height, Math.round(facecam.h))}:${Math.max(0, Math.round(facecam.x))}:${Math.max(0, Math.round(facecam.y))},scale=640:-2`
    : 'scale=640:-2';
  await run('ffmpeg', ['-y', '-v', 'error', '-ss', ss.toFixed(2), '-i', videoFile, '-frames:v', '1', '-vf', vf, '-q:v', '3', out]);
  return out;
}

export async function framePath(target) {
  const k = cleanTarget(target);
  if (!k) throw fail('Target key is required.', 400);
  const fp = path.join(FRAMES_DIR, `${k}.jpg`);
  if (fs.existsSync(fp)) return fp;
  if (k === 'sample') {
    const sample = await uq.ensureSample();
    return extractWebcamFrame('sample', sample, uq.SAMPLE_FACECAM);
  }
  throw fail('No webcam frame extracted for this target yet.', 404);
}
