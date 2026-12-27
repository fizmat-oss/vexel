// Uniqualization backend pipeline: presets, 25+ bundled + custom fonts, asset/music uploads,
// rich ASS animations (8 subtitle + 6 hook styles, glow, box, profanity censor),
// procedural alpha overlays (particles + light leaks), chroma key + despill,
// stacked/no-cam/3:4 layouts, webcam ad blur zones, early viral hook cut, freeze-frame pause banner,
// audio pitch/EQ/music ducking, metadata strip, and live FFmpeg Test-Render.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import { run } from './ffmpeg.js';
import * as banners from './banners.js';
import * as under from './under.js';
import * as fxMod from './effects.js';
import * as retention from './retention.js';
import { DATA, readJson, writeJson } from './paths.js';
import {
  BUNDLED_FONTS,
  BUILTIN_UQ_PRESETS,
  DEFAULT_UQ_PRESET,
  cleanUqPreset,
  effectiveUqPreset,
  computeUqLayout,
  uqTextAnchor,
  applyCase,
  maskProfanityWord,
  chunkUqWords,
  resolvePauseAt,
} from '../shared/uniqualizeSchema.js';

const ROOT = path.join(DATA, 'uq');
const FONTS_DIR = path.join(DATA, 'shorts', 'fonts');
const CUSTOM_FONTS_DIR = path.join(ROOT, 'fonts');
const ASSETS_DIR = path.join(ROOT, 'assets');
const CACHE_DIR = path.join(ROOT, 'cache');
const PRESETS_FILE = path.join(ROOT, 'presets.json');
const ASSIGN_FILE = path.join(ROOT, 'assign.json');
const ASSETS_META_FILE = path.join(ROOT, 'assets.json');
const SAMPLE_VIDEO = path.join(CACHE_DIR, 'sample.mp4');
const TEST_VIDEO = path.join(CACHE_DIR, 'test-render.mp4');

for (const d of [ROOT, FONTS_DIR, CUSTOM_FONTS_DIR, ASSETS_DIR, CACHE_DIR]) {
  fs.mkdirSync(d, { recursive: true });
}

const BUNDLED_FONT_DIRS = [
  fileURLToPath(new URL('../third_party/fonts', import.meta.url)),
  fileURLToPath(new URL('../third_party/peakcut/fonts', import.meta.url)),
];

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// ---------- Deterministic PRNG ----------
function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- TTF/OTF name table reader (for exact libass Fontname resolution) ----------
export function readFontMeta(file) {
  try {
    const b = fs.readFileSync(file);
    if (b.length < 16) return {};
    const numTables = b.readUInt16BE(4);
    for (let i = 0; i < numTables; i++) {
      const o = 12 + i * 16;
      if (o + 16 > b.length) break;
      if (b.toString('ascii', o, o + 4) === 'name') {
        const off = b.readUInt32BE(o + 8);
        const cnt = b.readUInt16BE(off + 2);
        const strOff = off + b.readUInt16BE(off + 4);
        const out = {};
        for (let j = 0; j < cnt; j++) {
          const r = off + 6 + j * 12;
          if (r + 12 > b.length) break;
          const pid = b.readUInt16BE(r);
          const nid = b.readUInt16BE(r + 6);
          const len = b.readUInt16BE(r + 8);
          const so = strOff + b.readUInt16BE(r + 10);
          if ((pid === 3 || pid === 1) && [1, 2, 4, 16, 17].includes(nid) && so + len <= b.length) {
            const raw = Buffer.from(b.subarray(so, so + len));
            const s = pid === 3 ? raw.swap16().toString('utf16le') : raw.toString('latin1');
            if (!out[nid] || pid === 3) out[nid] = s.replace(/\0/g, '').trim();
          }
        }
        return { family: out[1] || out[16] || '', subfamily: out[2] || out[17] || '', full: out[4] || '' };
      }
    }
  } catch { /* ignore invalid font */ }
  return {};
}

const FONT_CATALOG = new Map(); // displayName -> { name, file, family, bold, custom }

export function syncFonts() {
  FONT_CATALOG.clear();
  // Copy all bundled fonts into DATA/shorts/fonts if missing
  for (const dir of BUNDLED_FONT_DIRS) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!/\.(ttf|otf)$/i.test(f)) continue;
      const dst = path.join(FONTS_DIR, f);
      if (!fs.existsSync(dst)) {
        try { fs.copyFileSync(path.join(dir, f), dst); } catch { /* ignore */ }
      }
    }
  }
  // Register bundled fonts in display order
  for (const bf of BUNDLED_FONTS) {
    const fp = path.join(FONTS_DIR, bf.file);
    if (!fs.existsSync(fp)) continue;
    const meta = readFontMeta(fp);
    FONT_CATALOG.set(bf.name, {
      name: bf.name,
      file: bf.file,
      family: meta.family || bf.name,
      bold: /bold/i.test(meta.subfamily || ''),
      custom: false,
    });
  }
  // Copy and register user-uploaded custom fonts
  if (fs.existsSync(CUSTOM_FONTS_DIR)) {
    for (const f of fs.readdirSync(CUSTOM_FONTS_DIR)) {
      if (!/\.(ttf|otf)$/i.test(f)) continue;
      const src = path.join(CUSTOM_FONTS_DIR, f);
      const dst = path.join(FONTS_DIR, f);
      if (!fs.existsSync(dst)) {
        try { fs.copyFileSync(src, dst); } catch { /* ignore */ }
      }
      const meta = readFontMeta(src);
      const base = f.replace(/\.(ttf|otf)$/i, '').replace(/[_-]+/g, ' ').trim();
      const displayName = (meta.full || meta.family || base).slice(0, 60);
      FONT_CATALOG.set(displayName, {
        name: displayName,
        file: f,
        family: meta.family || displayName,
        bold: /bold/i.test(meta.subfamily || ''),
        custom: true,
      });
    }
  }
}

syncFonts();

export function listFonts() {
  return [...FONT_CATALOG.values()];
}

export function resolveFontMeta(displayName) {
  const hit = FONT_CATALOG.get(displayName);
  if (hit) return hit;
  for (const v of FONT_CATALOG.values()) {
    if (v.family.toLowerCase() === String(displayName || '').toLowerCase()) return v;
  }
  return { name: displayName || 'Montserrat Black', family: displayName || 'Montserrat Black', bold: true, file: '' };
}

export function fontFilePath(file) {
  const safe = path.basename(String(file || ''));
  if (!safe || !/\.(ttf|otf)$/i.test(safe)) throw fail('Invalid font file.', 400);
  const full = path.join(FONTS_DIR, safe);
  if (!fs.existsSync(full)) throw fail('Font file not found.', 404);
  return full;
}

// ---------- Presets & Assignments ----------
function readUserPresets() {
  const raw = readJson(PRESETS_FILE, {});
  return raw && typeof raw === 'object' ? raw : {};
}

export function listPresets() {
  const builtins = Object.values(BUILTIN_UQ_PRESETS);
  const user = Object.entries(readUserPresets())
    .map(([id, p]) => ({ ...cleanUqPreset(p), id, builtin: false, updatedAt: p.updatedAt || 0 }))
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  return [...builtins, ...user];
}

export function getPreset(id) {
  if (!id) return null;
  if (Object.hasOwn(BUILTIN_UQ_PRESETS, id)) return BUILTIN_UQ_PRESETS[id];
  const map = readUserPresets();
  if (!Object.hasOwn(map, id)) return null;
  return { ...cleanUqPreset(map[id]), id, builtin: false, updatedAt: map[id].updatedAt || 0 };
}

export function savePreset({ id, preset }) {
  const cleaned = cleanUqPreset(preset || {});
  const map = readUserPresets();
  // Never overwrite built-in starter presets: fork into a new user preset ID.
  const targetId = (!id || Object.hasOwn(BUILTIN_UQ_PRESETS, id) || !/^[\w-]{2,64}$/.test(id))
    ? `uq_${crypto.randomBytes(5).toString('hex')}`
    : id;
  map[targetId] = { ...cleaned, updatedAt: Date.now() };
  writeJson(PRESETS_FILE, map);
  return { id: targetId, preset: { ...map[targetId], id: targetId, builtin: false } };
}

export function deletePreset(id) {
  if (!id || Object.hasOwn(BUILTIN_UQ_PRESETS, id)) throw fail('Built-in presets cannot be deleted.');
  const map = readUserPresets();
  if (!Object.hasOwn(map, id)) throw fail('Preset not found.', 404);
  delete map[id];
  writeJson(PRESETS_FILE, map);
  const assign = getAssignments();
  let changed = false;
  for (const [k, v] of Object.entries(assign)) {
    if (v === id) { delete assign[k]; changed = true; }
  }
  if (changed) writeJson(ASSIGN_FILE, assign);
  return { ok: true };
}

export function getAssignments() {
  const raw = readJson(ASSIGN_FILE, {});
  return raw && typeof raw === 'object' ? raw : {};
}

export function assignPreset({ target, presetId }) {
  const key = String(target || '').replace(/[^a-zA-Z0-9_.:-]/g, '').slice(0, 80);
  if (!key) throw fail('Target is required.');
  const assign = getAssignments();
  if (!presetId) {
    delete assign[key];
  } else {
    if (!getPreset(presetId)) throw fail('Preset not found.', 404);
    assign[key] = presetId;
  }
  writeJson(ASSIGN_FILE, assign);
  return assign;
}

export function presetForTarget(target) {
  const id = getAssignments()[target];
  return id ? getPreset(id) : null;
}

// ---------- Uploaded Assets & Music ----------
function readAssetsMeta() {
  const raw = readJson(ASSETS_META_FILE, {});
  return raw && typeof raw === 'object' ? raw : {};
}

export function listAssets() {
  const meta = readAssetsMeta();
  const out = [];
  for (const [file, info] of Object.entries(meta)) {
    if (fs.existsSync(path.join(ASSETS_DIR, file))) out.push({ file, ...info });
  }
  return out.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function assetPath(file) {
  const safe = path.basename(String(file || ''));
  if (!safe || safe.includes('..') || !/^[\w .()-]{1,120}$/.test(safe)) throw fail('Invalid asset filename.', 400);
  const full = path.join(ASSETS_DIR, safe);
  if (!fs.existsSync(full)) throw fail('Asset file not found.', 404);
  return full;
}

export function assetMime(file) {
  const ext = path.extname(file).toLowerCase();
  return {
    '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
    '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime',
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.aac': 'audio/aac', '.flac': 'audio/flac',
    '.ttf': 'font/ttf', '.otf': 'font/otf',
  }[ext] || 'application/octet-stream';
}

export async function uploadFile(buf, kind, rawName) {
  const safeOrig = path.basename(String(rawName || 'file')).replace(/[^\w .()-]/g, '_').slice(0, 80);
  const ext = path.extname(safeOrig).toLowerCase();

  if (kind === 'font') {
    if (!['.ttf', '.otf'].includes(ext)) throw fail('Upload a .ttf or .otf font file.');
    if (!buf.length || buf.length > 20e6) throw fail('Fonts must be between 1 B and 20 MB.');
    const fname = `${Date.now().toString(36)}-${safeOrig}`.slice(0, 100);
    const dst = path.join(CUSTOM_FONTS_DIR, fname);
    fs.writeFileSync(dst, buf);
    const meta = readFontMeta(dst);
    if (!meta.family && !meta.full) {
      fs.rmSync(dst, { force: true });
      throw fail('That file does not look like a valid TrueType/OpenType font.');
    }
    fs.copyFileSync(dst, path.join(FONTS_DIR, fname));
    syncFonts();
    const displayName = (meta.full || meta.family || fname.replace(/\.(ttf|otf)$/i, '')).slice(0, 60);
    return { kind: 'font', font: FONT_CATALOG.get(displayName) || { name: displayName, file: fname, family: meta.family || displayName, custom: true } };
  }

  if (kind === 'music') {
    if (!['.mp3', '.wav', '.m4a', '.ogg', '.aac', '.flac'].includes(ext)) throw fail('Upload an MP3, WAV, M4A, OGG, AAC or FLAC audio file.');
    if (!buf.length || buf.length > 60e6) throw fail('Audio files can be up to 60 MB.');
    const fname = `mus_${Date.now().toString(36)}_${safeOrig}`.slice(0, 100);
    const dst = path.join(ASSETS_DIR, fname);
    fs.writeFileSync(dst, buf);
    try {
      const j = JSON.parse(await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type:format=duration', '-of', 'json', dst]));
      if (!j.streams?.some((s) => s.codec_type === 'audio')) throw fail('That file has no audio track.');
      const entry = { kind: 'music', name: safeOrig.replace(/\.[^.]+$/, ''), duration: +j.format?.duration || 0, type: assetMime(fname), createdAt: Date.now() };
      const all = readAssetsMeta();
      all[fname] = entry;
      writeJson(ASSETS_META_FILE, all);
      return { kind: 'music', file: fname, ...entry };
    } catch (e) {
      fs.rmSync(dst, { force: true });
      throw e.status ? e : fail('Could not read that audio file.');
    }
  }

  // Image or video asset (overlay or pause banner)
  if (!['.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp4', '.webm', '.mov'].includes(ext)) {
    throw fail('Upload a PNG, JPG, WebP, GIF, MP4, WebM or MOV file.');
  }
  if (!buf.length || buf.length > 60e6) throw fail('Asset files can be up to 60 MB.');
  const fname = `ast_${Date.now().toString(36)}_${safeOrig}`.slice(0, 100);
  const dst = path.join(ASSETS_DIR, fname);
  fs.writeFileSync(dst, buf);
  try {
    const m = await banners.probe(dst);
    const isImage = ['.png', '.jpg', '.jpeg', '.webp'].includes(ext);
    const entry = {
      kind: isImage ? 'image' : 'video',
      name: safeOrig.replace(/\.[^.]+$/, ''),
      width: m.width, height: m.height, duration: m.duration, audio: m.audio, codec: m.codec,
      type: assetMime(fname), createdAt: Date.now(),
    };
    const all = readAssetsMeta();
    all[fname] = entry;
    writeJson(ASSETS_META_FILE, all);
    return { file: fname, ...entry };
  } catch (e) {
    fs.rmSync(dst, { force: true });
    throw e.status ? e : fail('Could not read that image or video file.');
  }
}

export function deleteAsset(file) {
  const full = assetPath(file);
  const safe = path.basename(full);
  fs.rmSync(full, { force: true });
  const all = readAssetsMeta();
  delete all[safe];
  writeJson(ASSETS_META_FILE, all);
  return { ok: true };
}

// ---------- Sample Clip (12s 1920x1080 gameplay + webcam + peaks) ----------
export const SAMPLE_HOOK = 'WAIT FOR THE *INSANE* ENDING';
export const SAMPLE_FACECAM = { x: 1380, y: 40, w: 500, h: 320 };
export const SAMPLE_WORDS = [
  { word: 'No', start: 0.4, end: 0.65 },
  { word: 'way', start: 0.68, end: 0.98 },
  { word: 'this', start: 1.02, end: 1.28 },
  { word: 'actually', start: 1.32, end: 1.78 },
  { word: 'just', start: 1.82, end: 2.1 },
  { word: 'happened!', start: 2.15, end: 2.75 },
  { word: 'Look', start: 3.1, end: 3.4 },
  { word: 'at', start: 3.45, end: 3.62 },
  { word: 'the', start: 3.65, end: 3.82 },
  { word: 'damn', start: 3.86, end: 4.25 },
  { word: 'score', start: 4.3, end: 4.7 },
  { word: 'right', start: 4.75, end: 5.05 },
  { word: 'now.', start: 5.1, end: 5.45 },
  { word: 'Bro', start: 5.9, end: 6.2 },
  { word: 'that', start: 6.25, end: 6.5 },
  { word: 'clutch', start: 6.55, end: 7.05 },
  { word: 'was', start: 7.1, end: 7.35 },
  { word: 'fucking', start: 7.4, end: 7.9 },
  { word: 'unbelievable!', start: 7.95, end: 8.75 },
  { word: 'Chat', start: 9.1, end: 9.45 },
  { word: 'clip', start: 9.5, end: 9.85 },
  { word: 'that', start: 9.9, end: 10.25 },
  { word: 'immediately!', start: 10.3, end: 11.2 },
];

let samplePending = null;
export async function ensureSample() {
  if (fs.existsSync(SAMPLE_VIDEO) && fs.statSync(SAMPLE_VIDEO).size > 20000) return SAMPLE_VIDEO;
  if (samplePending) return samplePending;
  // Separate processes can render the same sample concurrently. Never share encoder inputs or outputs.
  const base = SAMPLE_VIDEO + '.' + crypto.randomUUID();
  const tmp = base + '.mp4', wav = base + '.wav';
  samplePending = (async () => {
    // Generate 12s expressive audio WAV with clear speech-like energy & peaks at ~2.3s, 6.7s, 9.6s
    const sr = 48000, secs = 12, n = sr * secs;
    const pcm = Buffer.alloc(n * 2);
    for (let i = 0; i < n; i++) {
      const t = i / sr;
      const inPause = (t > 2.78 && t < 3.08) || (t > 5.48 && t < 5.88) || (t > 8.78 && t < 9.08);
      const peak = Math.exp(-((t - 2.3) ** 2) / 0.12) + Math.exp(-((t - 6.7) ** 2) / 0.14) + Math.exp(-((t - 9.6) ** 2) / 0.12);
      const env = inPause ? 0.02 : (0.16 + 0.35 * peak) * (0.65 + 0.35 * Math.sin(t * 22));
      const sig = Math.sin(2 * Math.PI * (190 + 55 * Math.sin(t * 4)) * t) * 0.55
        + Math.sin(2 * Math.PI * (420 + 120 * Math.cos(t * 7)) * t) * 0.25
        + Math.sin(2 * Math.PI * 880 * t) * 0.12 * peak;
      pcm.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round(sig * env * 28000))), i * 2);
    }
    const hdr = Buffer.alloc(44);
    hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + pcm.length, 4); hdr.write('WAVE', 8);
    hdr.write('fmt ', 12); hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(1, 22);
    hdr.writeUInt32LE(sr, 24); hdr.writeUInt32LE(sr * 2, 28); hdr.writeUInt16LE(2, 32); hdr.writeUInt16LE(16, 34);
    hdr.write('data', 36); hdr.writeUInt32LE(pcm.length, 40);
    fs.writeFileSync(wav, Buffer.concat([hdr, pcm]));

    // Render crisp 1280x720 (upscaled cleanly to 1920x1080) gaming + webcam canvas into FFmpeg
    const cw = 960, ch = 540, fps = 30, totalFrames = secs * fps;
    const canvas = createCanvas(cw, ch);
    const ctx = canvas.getContext('2d');
    const { spawn } = await import('node:child_process');
    await new Promise((resolve, reject) => {
      const ff = spawn('ffmpeg', [
        '-y', '-v', 'error',
        '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${cw}x${ch}`, '-r', String(fps), '-i', '-',
        '-i', wav,
        '-vf', 'scale=1920:1080:flags=bilinear',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '22', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart', tmp,
      ], { windowsHide: true });
      let err = '';
      ff.stderr.on('data', (c) => { err += c.toString(); });
      ff.on('error', reject);
      ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err || `ffmpeg exit ${code}`))));
      let f = 0;
      const push = () => {
        while (f < totalFrames) {
          const t = f / fps;
          // Dynamic synthwave/arena gameplay backdrop
          const g = ctx.createLinearGradient(0, 0, cw, ch);
          g.addColorStop(0, `hsl(${(220 + t * 18) % 360}, 58%, 16%)`);
          g.addColorStop(1, `hsl(${(280 + t * 14) % 360}, 55%, 10%)`);
          ctx.fillStyle = g; ctx.fillRect(0, 0, cw, ch);
          // Perspective grid
          ctx.strokeStyle = 'rgba(80,210,255,0.22)'; ctx.lineWidth = 1.5;
          for (let i = 0; i < 10; i++) {
            const yy = 280 + ((i * 28 + t * 70) % 260);
            ctx.beginPath(); ctx.moveTo(0, yy); ctx.lineTo(cw, yy); ctx.stroke();
          }
          for (let i = -5; i <= 5; i++) {
            ctx.beginPath(); ctx.moveTo(cw / 2 + i * 32, 280); ctx.lineTo(cw / 2 + i * 190, ch); ctx.stroke();
          }
          // Moving gameplay orbs + HUD
          for (let i = 0; i < 6; i++) {
            const ang = t * 1.4 + i * 1.05;
            const ox = cw * 0.42 + Math.cos(ang) * 230, oy = ch * 0.55 + Math.sin(ang * 1.3) * 110;
            const rg = ctx.createRadialGradient(ox, oy, 4, ox, oy, 42);
            rg.addColorStop(0, `hsla(${(i * 60 + t * 50) % 360}, 95%, 65%, 0.95)`);
            rg.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(ox, oy, 42, 0, Math.PI * 2); ctx.fill();
          }
          // Simulated gameplay HUD
          ctx.fillStyle = 'rgba(0,0,0,0.48)'; ctx.fillRect(22, 22, 220, 44);
          ctx.fillStyle = '#38bdf8'; ctx.fillRect(30, 36, 150 + Math.sin(t * 3) * 30, 14);
          ctx.fillStyle = '#ffffff'; ctx.font = 'bold 18px sans-serif'; ctx.fillText(`SCORE ${Math.floor(1420 + t * 185)}`, 26, ch - 28);

          // Top-right Streamer Webcam Box (proportional to SAMPLE_FACECAM: 690, 20, 250, 160)
          const wx = 690, wy = 20, ww = 250, wh = 160;
          const wg = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
          wg.addColorStop(0, '#1e1b4b'); wg.addColorStop(1, '#312e81');
          ctx.fillStyle = wg; ctx.fillRect(wx, wy, ww, wh);
          // Warm key-light glow + animated streamer silhouette
          const bounce = Math.sin(t * 7) * 4;
          const cx = wx + ww * 0.5, cy = wy + wh * 0.48 + bounce;
          ctx.fillStyle = '#6366f1'; ctx.beginPath(); ctx.ellipse(cx, wy + wh * 0.95, 62, 52, 0, Math.PI, 0); ctx.fill();
          ctx.fillStyle = '#fde68a'; ctx.beginPath(); ctx.arc(cx, cy, 36, 0, Math.PI * 2); ctx.fill();
          // Headphones
          ctx.strokeStyle = '#ef4444'; ctx.lineWidth = 6;
          ctx.beginPath(); ctx.arc(cx, cy - 2, 39, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
          // Eyes + excited mouth on peaks
          ctx.fillStyle = '#0f172a';
          ctx.beginPath(); ctx.arc(cx - 12, cy - 4, 4.5, 0, Math.PI * 2); ctx.arc(cx + 12, cy - 4, 4.5, 0, Math.PI * 2); ctx.fill();
          const mouthH = 5 + 9 * Math.abs(Math.sin(t * 9));
          ctx.beginPath(); ctx.ellipse(cx, cy + 13, 10, mouthH * 0.5, 0, 0, Math.PI * 2); ctx.fill();
          // Fake webcam corner ad badge (for demonstrating Ad Blur in Phase 4!)
          ctx.fillStyle = 'rgba(239,68,68,0.88)'; ctx.fillRect(wx + 8, wy + wh - 30, 82, 22);
          ctx.fillStyle = '#fff'; ctx.font = 'bold 11px sans-serif'; ctx.fillText('PROMO 20%', wx + 14, wy + wh - 15);
          // Webcam frame border
          ctx.strokeStyle = '#a855f7'; ctx.lineWidth = 3; ctx.strokeRect(wx, wy, ww, wh);

          f++;
          if (!ff.stdin.write(Buffer.from(canvas.data()))) {
            ff.stdin.once('drain', push);
            return;
          }
        }
        ff.stdin.end();
      };
      push();
    });
    // Publish only a finished file. Windows can lock a sample already opened by another reader.
    try { fs.renameSync(tmp, SAMPLE_VIDEO); } catch (error) {
      if (!['EBUSY', 'EPERM', 'EEXIST', 'EACCES'].includes(error.code) ||
          !(fs.statSync(SAMPLE_VIDEO, { throwIfNoEntry: false })?.size > 20000)) throw error;
    }

    return SAMPLE_VIDEO;
  })().finally(() => {
    samplePending = null;
    for (const file of [tmp, wav]) {
      try { fs.rmSync(file, { force: true }); } catch { /* best-effort cache cleanup */ }
    }
  });
  return samplePending;
}

// ---------- Rich ASS Generator (all 8 sub + 6 hook anims, glow, box, profanity censor) ----------
const assColor = (h, alpha = '00') => {
  const s = /^#[0-9a-f]{6}$/i.test(h || '') ? h : '#ffffff';
  return `&H${alpha}${s.slice(5, 7)}${s.slice(3, 5)}${s.slice(1, 3)}`.toUpperCase();
};
const assAlphaHex = (opacityPct) => Math.round((1 - Math.max(0, Math.min(100, opacityPct)) / 100) * 255).toString(16).padStart(2, '0').toUpperCase();
const assTime = (t) => {
  const cs = Math.max(0, Math.round(t * 100));
  return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`;
};
const assEsc = (w) => String(w || '').replace(/[{}\\]/g, '').replace(/\s+/g, ' ');

function wrapHookText(raw, maxChars = 19) {
  const words = raw.trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const plain = (cur ? `${cur} ${w}` : w).replace(/\*/g, '');
    if (cur && plain.length > maxChars) { lines.push(cur); cur = w; }
    else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

function formatHookSpans(line, baseColor, accentColor) {
  // Parse *accent* spans cleanly into ASS primary color overrides
  return line.replace(/\*([^*]+)\*/g, (_, inner) => `{\\c${assColor(accentColor)}}${assEsc(inner)}{\\c${assColor(baseColor)}}`)
    .replace(/(^|\})([^{]+)/g, (m, pre, txt) => pre + assEsc(txt));
}

export function buildRichAss(words, rawPreset, layoutArg = null, opts = {}) {
  const P = effectiveUqPreset(cleanUqPreset(rawPreset || DEFAULT_UQ_PRESET));
  const L = layoutArg || computeUqLayout(P);
  const T = P.title, S = P.subs;
  const shift = Number(opts.shift || 0);
  const hookDuration = Number(opts.hookDuration || 3600);
  const hookTextRaw = String(opts.hookText || '').trim();
  const strongSet = new Set((opts.strong || []).map((w) => String(w || '').toLowerCase().replace(/[^\p{L}\p{N}']/gu, '')));

  const tFont = resolveFontMeta(T.font);
  const sFont = resolveFontMeta(S.font);

  const mkStyle = (name, cfg, fontMeta, align, isGlow = false) => {
    const primary = isGlow ? assColor(cfg.glow_color, 'FF') : assColor(cfg.color, '00');
    const secondary = assColor(cfg.color, '00');
    const outlineCol = isGlow
      ? assColor(cfg.glow_color, '40')
      : cfg.box
        ? assColor(cfg.box_color, assAlphaHex(cfg.box_opacity))
        : assColor(cfg.outline_color, '00');
    const backCol = isGlow
      ? '&HFF000000'
      : cfg.box
        ? assColor(cfg.box_color, assAlphaHex(cfg.box_opacity))
        : '&H80000000';
    const borderStyle = !isGlow && cfg.box ? 3 : 1;
    const outlineW = isGlow ? Math.max(8, cfg.outline + 10) : cfg.box ? Math.max(12, Math.round(cfg.size * 0.2)) : cfg.outline;
    const shadowW = isGlow ? 0 : cfg.shadow;
    return `Style: ${name},${fontMeta.family},${Math.round(cfg.size)},${primary},${secondary},${outlineCol},${backCol},${fontMeta.bold ? -1 : 0},${cfg.italic ? -1 : 0},0,0,100,100,${cfg.spacing},0,${borderStyle},${outlineW},${shadowW},${align},50,50,40,1`;
  };

  const titleLines = T.on && hookTextRaw ? wrapHookText(applyCase(hookTextRaw, T.case)) : [];
  const [tAlign, tY] = uqTextAnchor('title', T, L, T.on && !!hookTextRaw, titleLines.length || 1, T.size);
  const [sAlign, sY] = uqTextAnchor('subs', S, L, T.on && !!hookTextRaw, titleLines.length || 1, T.size);

  const styles = [
    mkStyle('Title', T, tFont, tAlign, false),
    mkStyle('TitleGlow', T, tFont, tAlign, true),
    mkStyle('Subs', S, sFont, sAlign, false),
    mkStyle('SubsGlow', S, sFont, sAlign, true),
  ];

  const events = [];
  const addEv = (layer, a, b, styleName, body) => {
    const s0 = Math.max(0, a), s1 = Math.max(s0, b);
    if (s1 - s0 >= 0.02) events.push(`Dialogue: ${layer},${assTime(s0)},${assTime(s1)},${styleName},,0,0,0,,${body}`);
  };

  // --- Hook Title Events (6 animations) ---
  if (T.on && hookTextRaw) {
    const t0 = shift, t1 = shift + hookDuration;
    const ty = Math.round(tY);
    const formatted = titleLines.map((ln) => formatHookSpans(ln, T.color, T.accent)).join('\\N');
    const emitTitle = (a, b, tag, txt) => {
      if (T.glow) addEv(1, a, b, 'TitleGlow', `{\\an${tAlign}${tag}\\blur12}${txt}`);
      addEv(2, a, b, 'Title', `{\\an${tAlign}${tag}}${txt}`);
    };
    if (T.anim === 'none') {
      emitTitle(t0, t1, `\\pos(540,${ty})`, formatted);
    } else if (T.anim === 'fade') {
      emitTitle(t0, t1, `\\pos(540,${ty})\\fad(360,220)`, formatted);
    } else if (T.anim === 'pop') {
      emitTitle(t0, t1, `\\pos(540,${ty})\\fscx15\\fscy15\\t(0,220,\\fscx108\\fscy108)\\t(220,340,\\fscx100\\fscy100)`, formatted);
    } else if (T.anim === 'slide') {
      emitTitle(t0, t1, `\\move(540,${ty + 56},540,${ty},0,280)\\fad(220,0)`, formatted);
    } else if (T.anim === 'bounce') {
      emitTitle(t0, t1, `\\move(540,${ty - 95},540,${ty},0,240)\\t(240,320,\\fscx108\\fscy92)\\t(320,420,\\fscx100\\fscy100)`, formatted);
    } else if (T.anim === 'typewriter') {
      const joined = titleLines.join('\n').replace(/\*/g, '');
      const chars = [...joined];
      const revealDur = Math.min(1.1, Math.max(0.35, chars.length * 0.035));
      const step = revealDur / Math.max(1, chars.length);
      for (let i = 1; i < chars.length; i++) {
        const slice = assEsc(chars.slice(0, i).join('')).replace(/\n/g, '\\N');
        emitTitle(t0 + (i - 1) * step, t0 + i * step, `\\pos(540,${ty})`, slice);
      }
      emitTitle(t0 + (chars.length - 1) * step, t1, `\\pos(540,${ty})`, formatted);
    }
  }

  // --- Subtitle Events (8 native animations + profanity censor) ---
  if (S.on && Array.isArray(words) && words.length) {
    const sy = Math.round(sY);
    const cleaned = words
      .map((w) => {
        let txt = String(w.word ?? w.w ?? '').trim();
        if (S.censor) txt = maskProfanityWord(txt);
        txt = assEsc(applyCase(txt, S.case)).trim();
        return { word: txt, start: (w.start ?? w.s ?? 0) + shift, end: (w.end ?? w.e ?? 0) + shift };
      })
      .filter((w) => w.word);

    const chunks = chunkUqWords(cleaned, S.words);
    const cMain = assColor(S.color);
    const cHl = assColor(S.hl);
    const cDim = assColor(S.dim);
    const bare = (x) => x.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
    const styleWord = (w) => (strongSet.has(bare(w.word)) ? `{\\c${cHl}}${w.word}{\\c${cMain}}` : w.word);

    const emitSub = (a, b, tag, txt) => {
      if (S.glow) addEv(3, a, b, 'SubsGlow', `{\\an${sAlign}${tag}\\blur10}${txt}`);
      addEv(4, a, b, 'Subs', `{\\an${sAlign}${tag}}${txt}`);
    };

    chunks.forEach((chunk, ci) => {
      const nextChunk = chunks[ci + 1];
      const chunkStart = chunk[0].start;
      const chunkEnd = Math.min(nextChunk ? nextChunk[0].start : Infinity, chunk.at(-1).end + 0.35);

      if (S.anim === 'none') {
        emitSub(chunkStart, chunkEnd, `\\pos(540,${sy})`, chunk.map(styleWord).join(' '));
      } else if (S.anim === 'fade') {
        emitSub(chunkStart, chunkEnd, `\\pos(540,${sy})\\fad(180,100)`, chunk.map(styleWord).join(' '));
      } else if (S.anim === 'bounce') {
        emitSub(chunkStart, chunkEnd, `\\move(540,${sy + 38},540,${sy},0,180)\\fad(120,0)`, chunk.map(styleWord).join(' '));
      } else if (S.anim === 'word') {
        chunk.forEach((w, wi) => {
          const wStart = w.start;
          const wEnd = wi < chunk.length - 1 ? chunk[wi + 1].start : chunkEnd;
          emitSub(wStart, wEnd, `\\pos(540,${sy})\\fscx84\\fscy84\\t(0,110,\\fscx108\\fscy108)\\t(110,190,\\fscx100\\fscy100)`, `{\\c${cHl}}${w.word}`);
        });
      } else if (S.anim === 'typewriter') {
        chunk.forEach((w, wi) => {
          const wStart = wi === 0 ? chunkStart : w.start;
          const wEnd = wi < chunk.length - 1 ? chunk[wi + 1].start : chunkEnd;
          const parts = chunk.slice(0, wi + 1).map((y, j) => (j === wi ? `{\\c${cHl}}${y.word}{\\c${cMain}}` : y.word));
          emitSub(wStart, wEnd, `\\pos(540,${sy})`, parts.join(' '));
        });
      } else if (S.anim === 'karaoke') {
        chunk.forEach((w, wi) => {
          const wStart = wi === 0 ? chunkStart : w.start;
          const wEnd = wi < chunk.length - 1 ? chunk[wi + 1].start : chunkEnd;
          const parts = chunk.map((y, j) => {
            if (j === wi) return `{\\c${cHl}}${y.word}{\\c${cMain}}`;
            if (j > wi) return `{\\c${cDim}}${y.word}{\\c${cMain}}`;
            return y.word;
          });
          emitSub(wStart, wEnd, `\\pos(540,${sy})`, parts.join(' '));
        });
      } else if (S.anim === 'highlight') {
        chunk.forEach((w, wi) => {
          const wStart = wi === 0 ? chunkStart : w.start;
          const wEnd = wi < chunk.length - 1 ? chunk[wi + 1].start : chunkEnd;
          const parts = chunk.map((y, j) => (j === wi ? `{\\c${cHl}}${y.word}{\\c${cMain}}` : styleWord(y)));
          emitSub(wStart, wEnd, `\\pos(540,${sy})`, parts.join(' '));
        });
      } else {
        // 'pop' (default)
        chunk.forEach((w, wi) => {
          const wStart = wi === 0 ? chunkStart : w.start;
          const wEnd = wi < chunk.length - 1 ? chunk[wi + 1].start : chunkEnd;
          const parts = chunk.map((y, j) => (j === wi
            ? `{\\c${cHl}\\fscx118\\fscy118\\t(0,120,\\fscx110\\fscy110)}${y.word}{\\c${cMain}\\fscx100\\fscy100}`
            : styleWord(y)));
          emitSub(wStart, wEnd, `\\pos(540,${sy})`, parts.join(' '));
        });
      }
    });
  }

  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${styles.join('\n')}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`;
}

// ---------- Chroma Key + Despill Filter Builder ----------
export function buildKeyFilter(key) {
  if (!key?.on) return '';
  const hex = /^#[0-9a-f]{6}$/i.test(key.color || '') ? key.color : '#00ff00';
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16);
  const sim = Math.max(0.01, Math.min(1, (+key.sim || 30) / 100)).toFixed(3);
  const blend = Math.max(0, Math.min(1, (+key.blend || 10) / 100)).toFixed(3);
  let f = `colorkey=0x${hex.slice(1)}:${sim}:${blend}`;
  if (key.despill) {
    const type = b > g ? 'blue' : 'green';
    f += `,despill=type=${type}:mix=0.5:expand=0`;
  }
  return f;
}

// ---------- Procedural Alpha Overlays (Particles & Light Leaks) ----------
function hexToRgb(h) {
  const s = /^#[0-9a-f]{6}$/i.test(h || '') ? h : '#ffffff';
  return [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];
}

async function renderCanvasAlphaMov(width, height, fps, secs, outPath, drawFrame) {
  if (fs.existsSync(outPath) && fs.statSync(outPath).size > 2000) return outPath;
  const tmp = `${outPath}.${crypto.randomBytes(3).toString('hex')}.mov`;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');
  const total = Math.round(fps * secs);
  const { spawn } = await import('node:child_process');
  await new Promise((resolve, reject) => {
    const ff = spawn('ffmpeg', [
      '-y', '-v', 'error',
      '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', String(fps), '-i', '-',
      '-c:v', 'qtrle', '-pix_fmt', 'argb', tmp,
    ], { windowsHide: true });
    let err = '';
    ff.stderr.on('data', (c) => { err += c.toString(); });
    ff.on('error', reject);
    ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(err || `qtrle exit ${code}`))));
    let i = 0;
    const push = () => {
      while (i < total) {
        ctx.clearRect(0, 0, width, height);
        drawFrame(ctx, i / fps, i / total, width, height);
        i++;
        if (!ff.stdin.write(Buffer.from(canvas.data()))) {
          ff.stdin.once('drain', push);
          return;
        }
      }
      ff.stdin.end();
    };
    push();
  });
  try { fs.renameSync(tmp, outPath); } catch { fs.rmSync(tmp, { force: true }); }
  return outPath;
}

export async function ensureParticlesOverlay(cfg, width = 540, height = 960) {
  const hash = crypto.createHash('sha1').update(JSON.stringify({ cfg, width, height, v: 1 })).digest('hex').slice(0, 14);
  const out = path.join(CACHE_DIR, `pt-${hash}.mov`);
  const rng = mulberry32(parseInt(hash.slice(0, 8), 16));
  const [R, G, B] = hexToRgb(cfg.color);
  const op = (cfg.opacity || 45) / 100;
  const count = Math.max(5, Math.min(300, cfg.count || 60));
  const baseSz = Math.max(1, (cfg.size || 6) * (width / 1080));
  const spd = (cfg.speed || 30) * 0.015; // loops cleanly over 6s!
  const pts = Array.from({ length: count }, () => {
    const ang = rng() * Math.PI * 2;
    let vx = 0, vy = 0;
    if (cfg.dir === 'down') { vx = (rng() - 0.5) * 0.25; vy = 0.6 + rng() * 0.7; }
    else if (cfg.dir === 'up') { vx = (rng() - 0.5) * 0.25; vy = -(0.6 + rng() * 0.7); }
    else if (cfg.dir === 'left') { vx = -(0.6 + rng() * 0.7); vy = (rng() - 0.5) * 0.25; }
    else if (cfg.dir === 'right') { vx = 0.6 + rng() * 0.7; vy = (rng() - 0.5) * 0.25; }
    else { vx = Math.cos(ang) * (0.4 + rng() * 0.7); vy = Math.sin(ang) * (0.4 + rng() * 0.7); }
    return {
      x: rng(), y: rng(),
      // Integer wrap rates make the 6s loop 100% seamless!
      kx: Math.round(vx * Math.max(1, spd * 6)),
      ky: Math.round(vy * Math.max(1, spd * 6)) || (cfg.dir === 'up' ? -1 : cfg.dir === 'down' ? 1 : 0),
      sz: baseSz * (0.55 + rng() * 1.15),
      al: (0.45 + rng() * 0.55) * op,
      ph: rng() * Math.PI * 2,
      hue: Math.floor(rng() * 360),
      rot: rng() * Math.PI * 2,
    };
  });

  return renderCanvasAlphaMov(width, height, 24, 6, out, (ctx, t, u, w, h) => {
    for (const p of pts) {
      const px = (((p.x + u * p.kx + Math.sin(u * Math.PI * 2 + p.ph) * 0.015) % 1) + 1) % 1 * w;
      const py = (((p.y + u * p.ky + Math.cos(u * Math.PI * 2 + p.ph) * 0.01) % 1) + 1) % 1 * h;
      const a = p.al * (0.75 + 0.25 * Math.sin(u * Math.PI * 4 + p.ph));
      if (cfg.type === 'bokeh') {
        const rg = ctx.createRadialGradient(px, py, 0, px, py, p.sz * 2.2);
        rg.addColorStop(0, `rgba(${R},${G},${B},${(a * 0.75).toFixed(3)})`);
        rg.addColorStop(0.65, `rgba(${R},${G},${B},${(a * 0.25).toFixed(3)})`);
        rg.addColorStop(1, `rgba(${R},${G},${B},0)`);
        ctx.fillStyle = rg; ctx.beginPath(); ctx.arc(px, py, p.sz * 2.2, 0, Math.PI * 2); ctx.fill();
      } else if (cfg.type === 'confetti') {
        ctx.save(); ctx.translate(px, py); ctx.rotate(p.rot + u * Math.PI * 4);
        ctx.fillStyle = `hsla(${p.hue},92%,60%,${a.toFixed(3)})`;
        ctx.fillRect(-p.sz, -p.sz * 0.45, p.sz * 2, p.sz * 0.9);
        ctx.restore();
      } else if (cfg.type === 'stars') {
        ctx.save(); ctx.translate(px, py); ctx.rotate(p.rot + u * Math.PI * 2);
        ctx.fillStyle = `rgba(${R},${G},${B},${a.toFixed(3)})`;
        ctx.beginPath();
        for (let k = 0; k < 8; k++) {
          const rad = k % 2 ? p.sz * 0.35 : p.sz * 1.45;
          const ang = (k * Math.PI) / 4;
          if (k === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
          else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
        }
        ctx.closePath(); ctx.fill(); ctx.restore();
      } else if (cfg.type === 'sparks') {
        ctx.strokeStyle = `rgba(${R},${G},${B},${a.toFixed(3)})`;
        ctx.lineWidth = Math.max(1, p.sz * 0.55);
        ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px - p.kx * 3, py - p.ky * 3); ctx.stroke();
      } else {
        // dust & snow
        ctx.fillStyle = `rgba(${R},${G},${B},${a.toFixed(3)})`;
        ctx.beginPath(); ctx.arc(px, py, p.sz * (cfg.type === 'snow' ? 1.15 : 0.85), 0, Math.PI * 2); ctx.fill();
      }
    }
  });
}

export async function ensureLightLeaksOverlay(cfg, width = 360, height = 640) {
  const hash = crypto.createHash('sha1').update(JSON.stringify({ cfg, width, height, v: 1 })).digest('hex').slice(0, 14);
  const out = path.join(CACHE_DIR, `lk-${hash}.mov`);
  const pals = {
    warm: [[255, 130, 50], [255, 200, 90], [255, 80, 60]],
    pink: [[255, 70, 190], [180, 70, 255], [255, 130, 220]],
    blue: [[60, 170, 255], [80, 255, 220], [110, 110, 255]],
    random: [[255, 120, 70], [180, 80, 255], [60, 210, 255]],
  };
  const cols = pals[cfg.color] || pals.warm;
  const amp = Math.max(0.05, Math.min(1, (cfg.amount || 35) / 100)) * 0.58;
  const cycles = Math.max(1, Math.round((cfg.speed || 35) / 30));

  return renderCanvasAlphaMov(width, height, 20, 6, out, (ctx, t, u, w, h) => {
    ctx.globalCompositeOperation = 'lighter';
    cols.forEach(([r, g, b], idx) => {
      const ang = u * Math.PI * 2 * cycles + idx * 2.1;
      const cx = w * (0.5 + 0.45 * Math.cos(ang));
      const cy = h * (0.5 + 0.42 * Math.sin(ang * (idx === 1 ? -1 : 1)));
      const rad = Math.max(w, h) * (0.48 + 0.14 * Math.sin(ang * 2));
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, rad);
      rg.addColorStop(0, `rgba(${r},${g},${b},${amp.toFixed(3)})`);
      rg.addColorStop(0.5, `rgba(${r},${g},${b},${(amp * 0.35).toFixed(3)})`);
      rg.addColorStop(1, `rgba(${r},${g},${b},0)`);
      ctx.fillStyle = rg; ctx.fillRect(0, 0, w, h);
    });
    ctx.globalCompositeOperation = 'source-over';
  });
}

// ---------- Smart Auto-Bottom Motion Detector ----------
export async function detectBottomMode(inputFile, start, seconds, facecam) {
  try {
    const W = 160, H = 90;
    const rawFile = path.join(CACHE_DIR, `mot-${crypto.randomBytes(4).toString('hex')}.raw`);
    const fps = Math.max(0.25, 6 / Math.max(2, seconds)).toFixed(3);
    await run('ffmpeg', ['-y', '-v', 'error', '-ss', start.toFixed(2), '-t', Math.min(12, seconds).toFixed(2), '-i', inputFile,
      '-vf', `fps=${fps},scale=${W}:${H},format=gray`, '-frames:v', '6', '-f', 'rawvideo', rawFile]);
    const buf = fs.readFileSync(rawFile);
    fs.rmSync(rawFile, { force: true });
    const frames = [];
    for (let o = 0; o + W * H <= buf.length; o += W * H) frames.push(buf.subarray(o, o + W * H));
    if (frames.length < 2) return 'screen';
    let diff = 0, cnt = 0;
    for (let f = 1; f < frames.length; f++) {
      for (let i = 0; i < W * H; i++) {
        diff += Math.abs(frames[f][i] - frames[f - 1][i]);
        cnt++;
      }
    }
    const meanMotion = diff / Math.max(1, cnt);
    // Low motion (< 6.5) indicates static screen / talking head -> add satisfying bottom video
    return meanMotion >= 6.5 ? 'screen' : 'ball';
  } catch {
    return 'screen';
  }
}

// ---------- Loudness Peak Finder (for Early Hook Cut & Reaction Cam Zooms) ----------
async function findLoudPeaks(file, start, seconds, count = 3) {
  try {
    const out = await run('ffmpeg', ['-hide_banner', '-ss', start.toFixed(2), '-t', seconds.toFixed(2), '-i', file,
      '-af', 'aresample=16000,asetnsamples=n=8000,astats=metadata=1:reset=1,ametadata=mode=print:key=lavfi.astats.Overall.RMS_level:file=-',
      '-f', 'null', '-']);
    const vals = [...out.matchAll(/RMS_level=(\S+)/g)].map((m, idx) => ({ t: idx * 0.5, db: Number.isFinite(+m[1]) ? +m[1] : -90 }));
    if (!vals.length) return [];
    const sorted = [...vals].sort((a, b) => b.db - a.db);
    const peaks = [];
    for (const v of sorted) {
      if (v.t < 0.8 || v.t > seconds - 0.8) continue;
      if (peaks.some((p) => Math.abs(p - v.t) < 2.2)) continue;
      peaks.push(v.t);
      if (peaks.length >= count) break;
    }
    return peaks.sort((a, b) => a - b);
  } catch {
    return [];
  }
}

// ---------- Impact Whoosh/Boom WAV Generator (for Viral Hook Cut SFX) ----------
function ensureImpactSfx() {
  const out = path.join(CACHE_DIR, 'hook-impact.wav');
  if (fs.existsSync(out) && fs.statSync(out).size > 1000) return out;
  const sr = 48000, dur = 0.45, n = Math.round(sr * dur);
  const pcm = Buffer.alloc(n * 2);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr, u = t / dur;
    const freq = 150 * Math.pow(0.25, u);
    phase += (2 * Math.PI * freq) / sr;
    const boom = Math.sin(phase) * Math.exp(-u * 5.2);
    const snap = (Math.random() * 2 - 1) * Math.exp(-u * 18) * 0.45;
    pcm.writeInt16LE(Math.max(-32767, Math.min(32767, Math.round((boom * 0.8 + snap) * 26000))), i * 2);
  }
  const hdr = Buffer.alloc(44);
  hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + pcm.length, 4); hdr.write('WAVE', 8);
  hdr.write('fmt ', 12); hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(1, 22);
  hdr.writeUInt32LE(sr, 24); hdr.writeUInt32LE(sr * 2, 28); hdr.writeUInt16LE(2, 32); hdr.writeUInt16LE(16, 34);
  hdr.write('data', 36); hdr.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(out, Buffer.concat([hdr, pcm]));
  return out;
}

// ---------- Webcam Blur Zones Filter Builder (shared with Phase 4) ----------
export function buildWebcamBlurFilter(inLabel, outLabel, blurZones, w, h) {
  const zones = Array.isArray(blurZones) ? blurZones.filter((z) => z && z.w > 0.01 && z.h > 0.01) : [];
  if (!zones.length) return `[${inLabel}]null[${outLabel}]`;
  const parts = [];
  let cur = inLabel;
  zones.forEach((z, idx) => {
    const zx = Math.max(0, Math.min(w - 2, Math.round(z.x * w)));
    const zy = Math.max(0, Math.min(h - 2, Math.round(z.y * h)));
    const zw = Math.max(8, Math.min(w - zx, Math.round(z.w * w)));
    const zh = Math.max(8, Math.min(h - zy, Math.round(z.h * h)));
    const lr = Math.max(1, Math.min(20, Math.floor(Math.min(zw, zh) / 4)));
    const cr = Math.max(1, Math.min(10, Math.floor(Math.min(zw, zh) / 4)));
    const next = idx === zones.length - 1 ? outLabel : `${outLabel}_b${idx}`;
    parts.push(`[${cur}]split[${cur}_base][${cur}_z];[${cur}_z]crop=${zw}:${zh}:${zx}:${zy},boxblur=${lr}:3:${cr}:3[${cur}_zb];[${cur}_base][${cur}_zb]overlay=${zx}:${zy}[${next}]`);
    cur = next;
  });
  return parts.join(';');
}

function ffmpegFilterPath(filePath, cwd) {
  const rel = path.relative(cwd, filePath);
  if (rel && !path.isAbsolute(rel) && !rel.includes(':')) return rel.replace(/\\/g, '/');
  return filePath.replace(/\\/g, '/').replace(/:/g, '\\:');
}

const f3 = (n) => +Number(n).toFixed(3);
const even = (n) => Math.max(2, 2 * Math.round(n / 2));

// ---------- Main Uniqualized Render Pipeline ----------
export async function renderUniqualizedClip({
  input,
  output,
  start = 0,
  seconds = 10,
  words = [],
  preset: rawPreset,
  facecam = null,
  blurZones = [],
  cutRanges = [],
  hookText = '',
  strong = [],
  cwd,
  seed = null,
}) {
  const P = effectiveUqPreset(cleanUqPreset(rawPreset || DEFAULT_UQ_PRESET));
  const L = computeUqLayout(P);
  const rng = mulberry32(seed != null ? seed : crypto.randomInt(1e9));
  const rndRange = (a, b) => a + rng() * Math.max(0, b - a);

  const absInput = path.isAbsolute(input) ? input : path.join(cwd, input);
  const meta = await banners.probe(absInput);
  const temps = [];
  const tmpFile = (name) => {
    const p = path.join(cwd, `uq-${Date.now().toString(36)}-${crypto.randomBytes(2).toString('hex')}-${name}`);
    temps.push(p);
    return p;
  };

  try {
    // 1) Pause removal & base words timing
    let srcFile = absInput;
    let srcStart = Math.max(0, start);
    let clipDur = Math.max(1, Math.min(seconds, meta.duration - srcStart));
    let curWords = (words || []).map((w) => ({
      word: w.word ?? w.w ?? '',
      start: (w.start ?? w.s ?? 0),
      end: (w.end ?? w.e ?? 0),
    }));

    if ((P.fx.pauses || P.fx.fillers || (cutRanges && cutRanges.length)) && curWords.length) {
      const cutOut = await fxMod.cut(srcFile, {
        start: srcStart, seconds: clipDur, words: curWords,
        fx: { pauses: P.fx.pauses, fillers: P.fx.fillers, zoom: false, speed: 1 }, width: meta.width, height: meta.height, cutRanges,
      }, cwd);
      const cutCopy = tmpFile('cut.mkv');
      fs.renameSync(path.join(cwd, 'cut.mkv'), cutCopy);
      srcFile = cutCopy;
      srcStart = 0;
      clipDur = cutOut.seconds;
      curWords = cutOut.words;
    }

    // 2) Speed factor
    let speed = 1;
    if (P.fx.speed.on) {
      const pct = rndRange(P.fx.speed.min, P.fx.speed.max) / 100;
      const sign = P.fx.speed.dir === 'slow' ? -1 : P.fx.speed.dir === 'fast' ? 1 : (rng() < 0.5 ? -1 : 1);
      speed = Math.max(0.8, Math.min(1.25, 1 + sign * pct));
    }
    const outDur = clipDur / speed;
    const remappedWords = curWords.map((w) => ({ ...w, start: w.start / speed, end: w.end / speed }));

    // 3) Loud peaks (for Reaction Cam Zoom and Early Viral Hook Cut)
    let peaks = [];
    if (meta.audio && (P.fx.cam_zoom.on || P.fx.hook.on)) {
      peaks = await findLoudPeaks(srcFile, srcStart, clipDur, Math.max(P.fx.cam_zoom.count || 2, 3));
    }

    // 4) Determine bottom mode ('screen' vs 'ball')
    let bottomMode = P.layout.bottom;
    if (P.layout.mode === 'nocam') bottomMode = 'ball';
    else if (bottomMode === 'auto') bottomMode = await detectBottomMode(srcFile, srcStart, clipDur, facecam);

    // 5) Prepare satisfying split-screen video when bottomMode === 'ball'
    let underClip = null;
    if (bottomMode === 'ball') {
      const zlSrc = P.layout.zl_src || 'random';
      try {
        if (zlSrc === 'pick' && P.layout.zl_ids.length) {
          underClip = under.pick({ id: 'pick', ids: P.layout.zl_ids }, outDur);
        } else if (zlSrc === 'all') {
          underClip = under.pick({ id: 'all' }, outDur);
        } else {
          underClip = under.pick({ id: 'random' }, outDur);
        }
      } catch {
        // Fallback if user has no split videos yet: synthesize a quick satisfying studio clip!
        underClip = await under.makeFor({ seconds: outDur, cwd, kind: 'studio:escape_pro' });
        if (underClip?.file) temps.push(underClip.file);
      }
    }

    // 6) Prepare optional extra inputs: particles, light leaks, overlay banner, background music
    const extraInputs = [];
    const addInput = (args) => {
      const idx = extraInputs.length + 1; // 0 is always main srcFile
      extraInputs.push(args);
      return idx;
    };

    const underIdx = underClip ? addInput(['-stream_loop', '-1', '-ss', f3(underClip.from || 0).toString(), '-i', underClip.file]) : -1;

    let partIdx = -1;
    if (P.particles.on) {
      const pFile = await ensureParticlesOverlay(P.particles);
      partIdx = addInput(['-stream_loop', '-1', '-i', pFile]);
    }

    let leakIdx = -1;
    if (P.fx2.leaks.on) {
      const lFile = await ensureLightLeaksOverlay(P.fx2.leaks);
      leakIdx = addInput(['-stream_loop', '-1', '-i', lFile]);
    }

    let ovIdx = -1, ovMeta = null;
    if (P.overlay.on && P.overlay.file) {
      try {
        const fpath = assetPath(P.overlay.file);
        ovMeta = await banners.probe(fpath);
        const isImg = ['.png', '.jpg', '.jpeg', '.webp'].includes(path.extname(fpath).toLowerCase());
        const dec = { vp8: ['-c:v', 'libvpx'], vp9: ['-c:v', 'libvpx-vp9'] }[ovMeta.codec] || [];
        ovIdx = addInput([...dec, ...(isImg ? ['-loop', '1', '-framerate', '30'] : ['-stream_loop', '-1']), '-i', fpath]);
      } catch { ovIdx = -1; }
    }

    let musIdx = -1;
    if (P.fx2.music.on && P.fx2.music.file) {
      try {
        const mpath = assetPath(P.fx2.music.file);
        musIdx = addInput(['-stream_loop', '-1', '-i', mpath]);
      } catch { musIdx = -1; }
    }

    // 7) Write rich ASS subtitle file
    const assFile = tmpFile('subs.ass');
    fs.writeFileSync(assFile, buildRichAss(remappedWords, P, L, { hookText, strong, shift: 0 }));

    // 8) Build complete FFmpeg filter_complex graph
    const fpsChoice = P.fx2.fps.on
      ? (P.fx2.fps.value === 'random' ? ['24', '25', '29.97', '30', '60'][Math.floor(rng() * 5)] : P.fx2.fps.value)
      : '30';
    const g = [];
    const fpsFilter = `fps=${fpsChoice}`;

    // Base trimmed/sped main video stream
    const mirror = P.fx.mirror ? ',hflip' : '';
    g.push(`[0:v]${fpsFilter},setpts=(PTS-STARTPTS)/${f3(speed)}${mirror},setsar=1[src_all]`);

    // Split main video as needed
    const needBlurBars = L.hc < 1920 && P.layout.bars === 'blur';
    const needBotFromSrc = bottomMode === 'screen';
    const srcSplitOuts = ['[src_top]'];
    if (needBotFromSrc) srcSplitOuts.push('[src_bot]');
    if (needBlurBars) srcSplitOuts.push('[src_bars]');
    if (srcSplitOuts.length > 1) {
      g.push(`[src_all]split=${srcSplitOuts.length}${srcSplitOuts.join('')}`);
    } else {
      g.push('[src_all]null[src_top]');
    }

    // --- TOP / WEBCAM BLOCK (`L.block` 1080 x L.camh) ---
    const [bx, by, bw, bh] = L.block;
    const [cx, cy, cw, ch] = L.cam;
    const camh = even(bh), camW = even(cw);

    if (P.layout.mode === 'nocam') {
      // No-cam mode: zoomed/panned screen fills top block
      const z = Math.max(0.6, Math.min(3, (P.layout.screen_zoom || 100) / 100));
      const sw = even(1080 * z), sh = even(camh * z);
      const sx = Math.max(0, Math.min(100, P.layout.scr_x ?? 50)) / 100;
      const sy = Math.max(0, Math.min(100, P.layout.scr_y ?? 50)) / 100;
      if (z >= 1) {
        g.push(`[src_top]scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=1080:${camh}:(iw-1080)*${f3(sx)}:(ih-${camh})*${f3(sy)},setsar=1[blk_top]`);
      } else {
        g.push(`[src_top]scale=${sw}:${sh}:force_original_aspect_ratio=decrease,pad=1080:${camh}:(ow-iw)/2:(oh-ih)/2:black,setsar=1[blk_top]`);
      }
    } else {
      // Webcam mode: crop facecam (or fallback center-top region if no facecam provided)
      const fc = facecam && facecam.w > 20 && facecam.h > 20
        ? {
          x: Math.max(0, Math.min(meta.width - 10, Math.round(facecam.x))),
          y: Math.max(0, Math.min(meta.height - 10, Math.round(facecam.y))),
          w: even(Math.min(meta.width, facecam.w)),
          h: even(Math.min(meta.height, facecam.h)),
        }
        : { x: Math.round(meta.width * 0.25), y: 0, w: even(meta.width * 0.5), h: even(meta.height * 0.5) };
      fc.w = Math.min(fc.w, even(meta.width - fc.x));
      fc.h = Math.min(fc.h, even(meta.height - fc.y));

      // Apply optional webcam ad blur zones BEFORE scaling!
      g.push(`[src_top]crop=${fc.w}:${fc.h}:${fc.x}:${fc.y}[cam_raw]`);
      g.push(buildWebcamBlurFilter('cam_raw', 'cam_clean', blurZones, fc.w, fc.h));

      // Anisotropic stretch on webcam (`fx.stretch`)
      let stW = 1, stH = 1;
      if (P.fx.stretch.on) {
        const pct = rndRange(P.fx.stretch.min, P.fx.stretch.max) / 100;
        const axis = P.fx.stretch.axis === 'random' ? (rng() < 0.5 ? 'w' : 'h') : P.fx.stretch.axis;
        if (axis === 'w') stW = 1 + pct;
        else stH = 1 + pct;
      }

      // Reaction webcam zoom on loudest peaks (`fx.cam_zoom`): overlay zoomed punch-in during peak windows
      const sw = even(camW * stW), sh = even(camh * stH);
      const normChain = `scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=${camW}:${camh}:(iw-${camW})/2:(ih-${camh})/2,setsar=1`;
      let camBuilt = 'cam_fg';
      if (P.fx.cam_zoom.on && peaks.length) {
        const zScale = 1 + (P.fx.cam_zoom.scale || 15) / 100;
        const win = 0.85;
        const conds = peaks.slice(0, P.fx.cam_zoom.count || 2).map((pt) => `between(t,${f3(Math.max(0, pt / speed - 0.15))},${f3(pt / speed + win)})`).join('+');
        const bigW = even(camW * zScale * stW), bigH = even(camh * zScale * stH);
        const zoomChain = `scale=${bigW}:${bigH}:force_original_aspect_ratio=increase,crop=${camW}:${camh}:(iw-${camW})/2:(ih-${camh})/2,setsar=1`;
        if (camW < 1080) {
          g.push('[cam_clean]split=3[cam_bg_in][cam_norm_in][cam_zoom_in]');
          g.push(`[cam_bg_in]scale=1080:${camh}:force_original_aspect_ratio=increase,crop=1080:${camh},boxblur=16:2,eq=brightness=-0.12,setsar=1[cam_bg]`);
          g.push(`[cam_norm_in]${normChain}[cam_norm]`);
          g.push(`[cam_zoom_in]${zoomChain}[cam_zm]`);
          g.push(`[cam_norm][cam_zm]overlay=0:0:enable='gt(${conds},0)'[cam_fg]`);
          g.push(`[cam_bg][cam_fg]overlay=${Math.round((1080 - camW) / 2)}:0[blk_top]`);
        } else {
          g.push('[cam_clean]split=2[cam_norm_in][cam_zoom_in]');
          g.push(`[cam_norm_in]${normChain}[cam_norm]`);
          g.push(`[cam_zoom_in]${zoomChain}[cam_zm]`);
          g.push(`[cam_norm][cam_zm]overlay=0:0:enable='gt(${conds},0)'[blk_top]`);
        }
      } else if (camW < 1080) {
        g.push('[cam_clean]split[cam_bg_in][cam_fg_in]');
        g.push(`[cam_bg_in]scale=1080:${camh}:force_original_aspect_ratio=increase,crop=1080:${camh},boxblur=16:2,eq=brightness=-0.12,setsar=1[cam_bg]`);
        g.push(`[cam_fg_in]${normChain}[${camBuilt}]`);
        g.push(`[cam_bg][${camBuilt}]overlay=${Math.round((1080 - camW) / 2)}:0[blk_top]`);
      } else {
        g.push(`[cam_clean]${normChain}[blk_top]`);
      }
    }

    // --- BOTTOM BLOCK (`L.bot` 1080 x L.both) ---
    const both = even(L.both);
    if (bottomMode === 'ball' && underIdx >= 0) {
      g.push(`[${underIdx}:v]${fpsFilter},scale=1080:${both}:force_original_aspect_ratio=increase,crop=1080:${both},setsar=1[blk_bot_raw]`);
    } else {
      const z = Math.max(0.6, Math.min(3, (P.layout.screen_zoom || 100) / 100));
      const sw = even(1080 * z), sh = even(both * z);
      const sx = Math.max(0, Math.min(100, P.layout.scr_x ?? 50)) / 100;
      const sy = Math.max(0, Math.min(100, P.layout.scr_y ?? 50)) / 100;
      if (z >= 1) {
        g.push(`[src_bot]scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=1080:${both}:(iw-1080)*${f3(sx)}:(ih-${both})*${f3(sy)},setsar=1[blk_bot_raw]`);
      } else {
        g.push(`[src_bot]scale=${sw}:${sh}:force_original_aspect_ratio=decrease,pad=1080:${both}:(ow-iw)/2:(oh-ih)/2:black,setsar=1[blk_bot_raw]`);
      }
    }

    // If particles layer === 'game', apply particles ONLY on bottom block before composing cam!
    if (partIdx >= 0 && P.particles.layer === 'game') {
      g.push(`[${partIdx}:v]${fpsFilter},scale=1080:${both},format=rgba[pt_game]`);
      g.push('[blk_bot_raw][pt_game]overlay=0:0:shortest=1[blk_bot]');
    } else {
      g.push('[blk_bot_raw]null[blk_bot]');
    }

    // --- COMPOSE 1080x1920 CANVAS (respecting 9:16 vs 3:4 bars + cam_pos + cam_dy) ---
    if (L.hc < 1920) {
      if (P.layout.bars === 'blur') {
        g.push(`[src_bars]scale=270:480:force_original_aspect_ratio=increase,crop=270:480,boxblur=10:2,scale=1080:1920,eq=brightness=-0.18,setsar=1[canvas0]`);
      } else {
        const col = P.layout.bars === 'color' ? `0x${P.layout.bar_color.slice(1)}` : 'black';
        g.push(`color=c=${col}:s=1080x1920:r=${fpsChoice}:d=${f3(outDur + 1)}[canvas0]`);
      }
      g.push(`[canvas0][blk_bot]overlay=0:${Math.round(L.bot[1])}:shortest=1[canvas1]`);
      g.push(`[canvas1][blk_top]overlay=0:${Math.round(by + L.dy)}:shortest=1[comp]`);
    } else {
      g.push(`color=c=black:s=1080x1920:r=${fpsChoice}:d=${f3(outDur + 1)}[canvas0]`);
      g.push(`[canvas0][blk_bot]overlay=0:${Math.round(L.bot[1])}:shortest=1[canvas1]`);
      g.push(`[canvas1][blk_top]overlay=0:${Math.round(by + L.dy)}:shortest=1[comp]`);
    }

    // --- GLOBAL VISUAL UNIQUALIZATION CHAIN ---
    const post = [];
    if (P.fx.grade.on) {
      const con = f3(1 + (P.fx.grade.contrast || 0) / 100);
      const sat = f3(1 + (P.fx.grade.saturation || 0) / 100);
      const bri = f3((P.fx.grade.brightness || 0) / 100);
      post.push(`eq=contrast=${con}:saturation=${sat}:brightness=${bri}`);
    }
    if (P.fx2.hue.on) {
      const deg = (rng() < 0.5 ? -1 : 1) * rndRange(P.fx2.hue.min, P.fx2.hue.max);
      if (Math.abs(deg) > 0.05) post.push(`hue=h=${f3(deg)}`);
    }
    if (P.fx2.zoom.on || P.fx2.rotate.on) {
      const zPct = P.fx2.zoom.on ? rndRange(P.fx2.zoom.min, P.fx2.zoom.max) / 100 : 0;
      const deg = P.fx2.rotate.on ? (rng() < 0.5 ? -1 : 1) * rndRange(P.fx2.rotate.min, P.fx2.rotate.max) : 0;
      const rad = Math.abs(deg) * Math.PI / 180;
      // Exact trigonometric cover scale so rotation NEVER introduces black corners!
      const rotCover = rad > 1e-4 ? (Math.cos(rad) + Math.sin(rad) * (1920 / 1080)) : 1;
      const sc = (1 + zPct) * rotCover;
      const sw = even(1080 * sc), sh = even(1920 * sc);
      post.push(`scale=${sw}:${sh}`);
      if (rad > 1e-4) post.push(`rotate=${f3(deg * Math.PI / 180)}:ow=${sw}:oh=${sh}:fillcolor=black`);
      post.push('crop=1080:1920:(iw-1080)/2:(ih-1920)/2');
    }
    if (P.fx2.sharpen.on) {
      const amt = f3((P.fx2.sharpen.amount || 35) / 50);
      post.push(`unsharp=5:5:${amt}:5:5:0`);
    }
    if (P.fx2.grain.on) {
      const amt = Math.max(1, Math.min(35, Math.round(P.fx2.grain.amount || 8)));
      post.push(`noise=alls=${amt}:allf=t+u`);
    }
    if (P.fx2.vignette.on) {
      const ang = f3((Math.PI / 5) * (0.4 + 0.8 * ((P.fx2.vignette.amount || 35) / 100)));
      post.push(`vignette=angle=${ang}`);
    }
    if (P.fx2.border.on) {
      const bsz = Math.max(2, Math.round(P.fx2.border.size || 8));
      post.push(`drawbox=x=0:y=0:w=1080:h=1920:color=0x${P.fx2.border.color.slice(1)}:t=${bsz}`);
    }

    let vCur = 'v_post';
    g.push(`[comp]${post.length ? post.join(',') : 'null'}[${vCur}]`);

    // Full-frame Particles (`layer === 'all'`)
    if (partIdx >= 0 && P.particles.layer !== 'game') {
      g.push(`[${partIdx}:v]${fpsFilter},scale=1080:1920,format=rgba[pt_all]`);
      g.push(`[${vCur}][pt_all]overlay=0:0:shortest=1[v_pt]`);
      vCur = 'v_pt';
    }

    // Light Leaks overlay
    if (leakIdx >= 0) {
      g.push(`[${leakIdx}:v]${fpsFilter},scale=1080:1920,format=rgba[lk_all]`);
      g.push(`[${vCur}][lk_all]overlay=0:0:shortest=1[v_lk]`);
      vCur = 'v_lk';
    }

    // Progress Bar (`fx2.progress`)
    if (P.fx2.progress.on) {
      const ph = even(Math.max(2, P.fx2.progress.size || 8));
      const py = P.fx2.progress.pos === 'top' ? 0 : 1920 - ph;
      g.push(`color=c=0x${P.fx2.progress.color.slice(1)}:s=1080x${ph}:r=${fpsChoice}:d=${f3(outDur + 0.5)}[pbar]`);
      g.push(`[${vCur}][pbar]overlay=x='-w+w*t/${f3(Math.max(0.2, outDur))}':y=${py}:eof_action=pass[v_bar]`);
      vCur = 'v_bar';
    }

    // ASS Subtitles + Hook Title
    const assRel = ffmpegFilterPath(assFile, cwd);
    const fontsRel = ffmpegFilterPath(FONTS_DIR, cwd);
    g.push(`[${vCur}]ass='${assRel}':fontsdir='${fontsRel}'[v_ass]`);
    vCur = 'v_ass';

    // Overlay Banner (`overlay`)
    if (ovIdx >= 0 && ovMeta) {
      const ow = even(Math.max(32, 1080 * (P.overlay.size || 28) / 100));
      const keyF = buildKeyFilter(P.overlay.key);
      const op = f3((P.overlay.opacity || 100) / 100);
      g.push(`[${ovIdx}:v]${fpsFilter},format=rgba${keyF ? `,${keyF}` : ''},scale=${ow}:-2,format=rgba,colorchannelmixer=aa=${op}[ov_s]`);
      const m = Math.round(P.overlay.margin || 24);
      const posMap = {
        tl: [`${m}`, `${m}`], tc: ['(W-w)/2', `${m}`], tr: [`W-w-${m}`, `${m}`],
        ml: [`${m}`, '(H-h)/2'], mc: ['(W-w)/2', '(H-h)/2'], mr: [`W-w-${m}`, '(H-h)/2'],
        bl: [`${m}`, `H-h-${m}`], bc: ['(W-w)/2', `H-h-${m}`], br: [`W-w-${m}`, `H-h-${m}`],
        custom: [`(W-w)*${f3((P.overlay.x || 50) / 100)}`, `(H-h)*${f3((P.overlay.y || 15) / 100)}`],
      };
      const [ox, oy] = posMap[P.overlay.pos] || posMap.tr;
      const fromT = Math.max(0, P.overlay.from || 0);
      const toT = P.overlay.to > fromT ? P.overlay.to : outDur + 2;
      g.push(`[${vCur}][ov_s]overlay=x='${ox}':y='${oy}':enable='between(t,${f3(fromT)},${f3(toT)})':shortest=1[v_ov]`);
      vCur = 'v_ov';
    }

    g.push(`[${vCur}]setsar=1,format=yuv420p[vout]`);

    // --- AUDIO UNIQUALIZATION CHAIN ---
    const hasMainAudio = !!meta.audio;
    const audioMixInputs = [];
    if (hasMainAudio) {
      const af = ['aresample=48000'];
      if (Math.abs(speed - 1) > 0.002) af.push(`atempo=${f3(speed)}`);
      if (P.fx2.pitch.on) {
        const semi = (rng() < 0.5 ? -1 : 1) * rndRange(P.fx2.pitch.min, P.fx2.pitch.max);
        const factor = Math.pow(2, semi / 12);
        af.push(`asetrate=${Math.round(48000 * factor)},aresample=48000,atempo=${f3(1 / factor)}`);
      }
      if (P.fx2.studio_sound?.on) af.push(fxMod.STUDIO_SOUND_AF);
      if (P.fx2.eq.on) {
        const g1 = f3(rndRange(-3, 3)), g2 = f3(rndRange(-3, 3)), g3 = f3(rndRange(-3, 3));
        af.push(`equalizer=f=180:t=q:w=1.2:g=${g1},equalizer=f=1200:t=q:w=1.2:g=${g2},equalizer=f=5500:t=q:w=1.2:g=${g3}`);
      }
      af.push('loudnorm=I=-14:TP=-1.5:LRA=11');
      g.push(`[0:a]${af.join(',')}[a_main]`);
      audioMixInputs.push('[a_main]');
    } else {
      g.push(`anullsrc=r=48000:cl=stereo:d=${f3(outDur + 0.5)}[a_main]`);
      audioMixInputs.push('[a_main]');
    }

    if (underIdx >= 0 && underClip?.audio && P.layout.zl_sound > 0) {
      g.push(`[${underIdx}:a]aresample=48000,volume=${f3(P.layout.zl_sound / 100)}[a_zl]`);
      audioMixInputs.push('[a_zl]');
    }

    if (musIdx >= 0) {
      const vol = f3((P.fx2.music.volume || 18) / 100);
      const fade = `afade=t=out:st=${f3(Math.max(0, outDur - 1))}:d=1`;
      g.push(`[${musIdx}:a]aresample=48000,volume=${vol},${fade}[a_mus]`);
      audioMixInputs.push('[a_mus]');
    }

    if (audioMixInputs.length > 1) {
      g.push(`${audioMixInputs.join('')}amix=inputs=${audioMixInputs.length}:duration=first:normalize=0,alimiter=limit=0.95[aout]`);
    } else {
      g.push('[a_main]anull[aout]');
    }

    // Metadata strip + subtle encoding variance when fx2.meta.on
    const crf = P.fx2.meta.on ? String(20 + Math.floor(rng() * 3)) : '21';
    const gop = P.fx2.meta.on ? String(56 + Math.floor(rng() * 9)) : '60';
    const metaArgs = P.fx2.meta.on ? ['-map_metadata', '-1', '-fflags', '+bitexact'] : [];

    let curVideo = tmpFile('main.mp4');
    const ffArgs = [
      '-y', '-hide_banner',
      '-ss', f3(srcStart).toString(), '-t', f3(clipDur).toString(), '-i', srcFile,
      ...extraInputs.flat(),
      '-filter_complex', g.join(';'),
      '-map', '[vout]', '-map', '[aout]',
      '-t', f3(outDur).toString(),
      '-r', fpsChoice,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', crf, '-g', gop, '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2',
      ...metaArgs, '-movflags', '+faststart', curVideo,
    ];
    await run('ffmpeg', ffArgs, { cwd });

    // 9) Optional Early Viral Hook Cut (`fx.hook.on`): prepend loudest peak snippet with zoom, optional B&W, flash & SFX
    if (P.fx.hook.on && outDur > 3.5) {
      const hookDur = Math.min(P.fx.hook.dur || 2, outDur * 0.45);
      const peakT = peaks.length ? Math.min(outDur - hookDur - 0.2, Math.max(0.5, peaks[0] / speed - hookDur * 0.35)) : outDur * 0.45;
      const zScale = 1 + (P.fx.hook.zoom || 18) / 100;
      const zw = even(1080 * zScale), zh = even(1920 * zScale);
      const hookVf = [
        `trim=${f3(peakT)}:${f3(peakT + hookDur)},setpts=PTS-STARTPTS`,
        `scale=${zw}:${zh},crop=1080:1920:(iw-1080)/2:(ih-1920)/2`,
        ...(P.fx.hook.bw ? ['hue=s=0'] : []),
        ...(P.fx.hook.flash ? [`fade=t=out:st=${f3(Math.max(0, hookDur - 0.16))}:d=0.16:color=white`] : []),
        'setsar=1',
      ].join(',');

      const sfxInputs = P.fx.hook.sfx ? ['-i', ensureImpactSfx()] : [];
      const hGraph = [
        `[0:v]split[hv0][mv0]`,
        `[hv0]${hookVf}[hv]`,
        `[mv0]setpts=PTS-STARTPTS${P.fx.hook.flash ? ',fade=t=in:st=0:d=0.14:color=white' : ''},setsar=1[mv]`,
        `[0:a]asplit[ha0][ma0]`,
        `[ha0]atrim=${f3(peakT)}:${f3(peakT + hookDur)},asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo[ha_raw]`,
        ...(P.fx.hook.sfx
          ? [`[1:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=0.85,adelay=${Math.round(Math.max(0, hookDur - 0.12) * 1000)}:all=1[sfx]`,
            '[ha_raw][sfx]amix=inputs=2:duration=first:normalize=0,aformat=sample_rates=48000:channel_layouts=stereo[ha]']
          : ['[ha_raw]anull[ha]']),
        '[ma0]asetpts=PTS-STARTPTS,aformat=sample_rates=48000:channel_layouts=stereo[ma]',
        '[hv][ha][mv][ma]concat=n=2:v=1:a=1[v][a]',
      ].join(';');

      const withHook = tmpFile('hook.mp4');
      await run('ffmpeg', [
        '-y', '-hide_banner', '-i', curVideo, ...sfxInputs,
        '-filter_complex', hGraph, '-map', '[v]', '-map', '[a]',
        '-c:v', 'libx264', '-preset', 'veryfast', '-crf', crf, '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2',
        ...metaArgs, '-movflags', '+faststart', withHook,
      ], { cwd });
      curVideo = withHook;
    }

    // 10) Optional Freeze-Frame Pause Banner (`pause.on` & valid file)
    if (P.pause.on && P.pause.file) {
      let pzFile = null;
      try { pzFile = assetPath(P.pause.file); } catch { pzFile = null; }
      if (pzFile) {
        const [clipMeta, pzMeta] = await Promise.all([banners.probe(curVideo), banners.probe(pzFile)]);
        const T = clipMeta.duration;
        const S = f3(Math.max(0.15, Math.min(T - 0.15, resolvePauseAt(P.pause, T))));
        const D = f3(Math.max(0.5, P.pause.dur || 3));
        const hasRest = T - S > 0.15;
        const pg = [];

        // Freeze backdrop: dim | blur | none
        const bgFilter = P.pause.bg === 'blur'
          ? 'boxblur=20:3,eq=brightness=-0.12'
          : P.pause.bg === 'dim'
            ? 'drawbox=c=black@0.58:t=fill'
            : 'null';

        pg.push(`[0:v]fps=${clipMeta.fps},setsar=1${hasRest ? ',split=3[vpre][vfrz][vpost]' : ',split=2[vpre][vfrz]'}`);
        pg.push(`[vpre]trim=0:${S},setpts=PTS-STARTPTS,setsar=1[vp]`);
        pg.push(`[vfrz]trim=${f3(Math.max(0, S - 0.05))}:${S},setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop_duration=${D},trim=0:${D},setpts=PTS-STARTPTS,${bgFilter},setsar=1[vf_bg]`);

        const bw2 = even(1080 * (P.pause.size || 75) / 100);
        const pKey = buildKeyFilter(P.pause.key);
        pg.push(`[1:v]fps=${clipMeta.fps},trim=0:${D},setpts=PTS-STARTPTS,format=rgba${pKey ? `,${pKey}` : ''},scale=${bw2}:1920:force_original_aspect_ratio=decrease,format=rgba[pban]`);
        pg.push('[vf_bg][pban]overlay=(W-w)/2:(H-h)/2:eof_action=pass,setsar=1,format=yuv420p[vf]');

        pg.push(`[0:a]aformat=sample_rates=48000:channel_layouts=stereo${hasRest ? ',asplit[apre][apost]' : ''}`);
        pg.push(`[${hasRest ? 'apre' : '0:a'}]atrim=0:${S},asetpts=PTS-STARTPTS[ap]`);
        if (P.pause.audio === 'banner' && pzMeta.audio) {
          pg.push(`[1:a]aformat=sample_rates=48000:channel_layouts=stereo,atrim=0:${D},asetpts=PTS-STARTPTS,apad=whole_dur=${D}[af]`);
        } else {
          pg.push(`anullsrc=r=48000:cl=stereo:d=${D},aformat=sample_rates=48000:channel_layouts=stereo[af]`);
        }

        if (hasRest) {
          pg.push(`[vpost]trim=start=${S},setpts=PTS-STARTPTS,setsar=1[vq]`);
          pg.push(`[apost]atrim=start=${S},asetpts=PTS-STARTPTS[aq]`);
          pg.push('[vp][ap][vf][af][vq][aq]concat=n=3:v=1:a=1[v][a]');
        } else {
          pg.push('[vp][ap][vf][af]concat=n=2:v=1:a=1[v][a]');
        }

        const isImg = ['.png', '.jpg', '.jpeg', '.webp'].includes(path.extname(pzFile).toLowerCase());
        const dec = { vp8: ['-c:v', 'libvpx'], vp9: ['-c:v', 'libvpx-vp9'] }[pzMeta.codec] || [];
        const withPause = tmpFile('pause.mp4');
        await run('ffmpeg', [
          '-y', '-hide_banner', '-i', curVideo,
          ...dec, ...(isImg ? ['-loop', '1', '-framerate', String(clipMeta.fps)] : ['-stream_loop', '-1']), '-t', String(D), '-i', pzFile,
          '-filter_complex', pg.join(';'), '-map', '[v]', '-map', '[a]',
          '-c:v', 'libx264', '-preset', 'veryfast', '-crf', crf, '-pix_fmt', 'yuv420p',
          '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2',
          ...metaArgs, '-movflags', '+faststart', withPause,
        ], { cwd });
        curVideo = withPause;
      }
    }

    // 11) Optional Auto Contextual Emojis & Punch SFX
    if (P.fx.emojis || P.fx.sfx) {
      const withEmj = tmpFile('emj.mp4');
      await retention.applyEmojisAndSfx(curVideo, withEmj, {
        words: remappedWords, strong, emojis: P.fx.emojis, sfx: P.fx.sfx,
      }, cwd);
      curVideo = withEmj;
    }

    // 12) Optional Seamless Infinite Loop Cut
    if (P.fx.loop) {
      const looped = tmpFile('loop.mp4');
      await retention.applySeamlessLoop(curVideo, looped, cwd);
      curVideo = looped;
    }

    // 13) Optional Brand Intro / Outro Bumper or CTA End-Card
    if (P.fx2.intro_file || P.fx2.outro_file || P.fx2.outro_cta) {
      let introPath = '', outroPath = '';
      if (P.fx2.intro_file) { try { introPath = assetPath(P.fx2.intro_file); } catch { introPath = ''; } }
      if (P.fx2.outro_file) { try { outroPath = assetPath(P.fx2.outro_file); } catch { outroPath = ''; } }
      if (introPath || outroPath || P.fx2.outro_cta) {
        const withBmp = tmpFile('bumper.mp4');
        await retention.applyBumpers(curVideo, withBmp, {
          introFile: introPath, outroFile: outroPath, outroCta: P.fx2.outro_cta, accent: P.title.accent || '#ffe600',
        }, cwd);
        curVideo = withBmp;
      }
    }

    const absOutput = path.isAbsolute(output) ? output : path.join(cwd, output);
    fs.renameSync(curVideo, absOutput);
    return { output: absOutput, bottomMode, speed };
  } finally {
    for (const t of temps) { try { fs.rmSync(t, { force: true }); } catch { /* ignore */ } }
  }
}

// ---------- Async FFmpeg Test-Render (for Uniqualization Studio Preview) ----------
let testState = { status: 'idle', stage: '', error: '', version: 0, updatedAt: 0 };

export function getTestStatus() {
  return {
    ...testState,
    hasVideo: fs.existsSync(TEST_VIDEO) && fs.statSync(TEST_VIDEO).size > 2000,
  };
}

export function testVideoPath() {
  if (!fs.existsSync(TEST_VIDEO)) throw fail('No test render exists yet.', 404);
  return TEST_VIDEO;
}

export function startTestRender(rawPreset) {
  if (testState.status === 'running') return getTestStatus();
  const preset = cleanUqPreset(rawPreset || DEFAULT_UQ_PRESET);
  testState = { status: 'running', stage: 'Preparing sample clip…', error: '', version: testState.version, updatedAt: Date.now() };
  (async () => {
    try {
      const sample = await ensureSample();
      testState = { ...testState, stage: 'Rendering FFmpeg preview…', updatedAt: Date.now() };
      const outTmp = path.join(CACHE_DIR, `test-${Date.now().toString(36)}.mp4`);
      await renderUniqualizedClip({
        input: sample,
        output: outTmp,
        start: 0,
        seconds: 12,
        words: SAMPLE_WORDS,
        preset,
        facecam: SAMPLE_FACECAM,
        blurZones: [],
        hookText: SAMPLE_HOOK,
        strong: ['INSANE', 'CLUTCH', 'UNBELIEVABLE'],
        cwd: CACHE_DIR,
        seed: 424242,
      });
      fs.renameSync(outTmp, TEST_VIDEO);
      testState = { status: 'done', stage: 'Done', error: '', version: Date.now(), updatedAt: Date.now() };
    } catch (e) {
      testState = { status: 'error', stage: '', error: e.message || 'Test render failed.', version: testState.version, updatedAt: Date.now() };
    }
  })();
  return getTestStatus();
}

export function listState() {
  const assets = listAssets();
  return {
    presets: listPresets(),
    assign: getAssignments(),
    fonts: listFonts(),
    assets: assets.filter((a) => a.kind !== 'music'),
    music: assets.filter((a) => a.kind === 'music'),
    sample: { words: SAMPLE_WORDS, hook: SAMPLE_HOOK, facecam: SAMPLE_FACECAM, ready: fs.existsSync(SAMPLE_VIDEO) },
    test: getTestStatus(),
  };
}
