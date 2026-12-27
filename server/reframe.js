// Active Speaker Smart Auto-Reframe (Opus Clip / Vizard / Klap style):
// Tracks face/skin presence + temporal speaking motion across Left / Center / Right zones
// and dynamically switches between single-speaker focus crops and 2-speaker podcast split.
import { stabilizeShots } from './editing.js';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { run } from './ffmpeg.js';

const W = 160;
const H = 90;
const SAMPLE_FPS = 2;

// Lightweight YCbCr skin-tone detector for locating faces without external ML binaries.
function isSkin(r, g, b) {
  if (r < 60 || g < 35 || b < 20) return false;
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173;
}

// Pure analyzer over raw RGB24 frames (160x90 each): returns smoothed speaker focus segments.
export function detectSpeakerSegments(frames, duration, fps = SAMPLE_FPS) {
  if (!frames?.length || frames.length < 2) {
    return [{ a: 0, b: +Math.max(0.5, duration).toFixed(3), mode: 'center' }];
  }
  const y0 = Math.floor(H * 0.1), y1 = Math.floor(H * 0.78);
  const zones = [
    { name: 'left', x0: 0, x1: Math.floor(W * 0.38) },
    { name: 'center', x0: Math.floor(W * 0.31), x1: Math.floor(W * 0.69) },
    { name: 'right', x0: Math.floor(W * 0.62), x1: W },
  ];

  const scores = [];
  for (let fi = 1; fi < frames.length; fi++) {
    const cur = frames[fi], prev = frames[fi - 1];
    const row = { t: fi / fps, left: 0, center: 0, right: 0 };
    for (const z of zones) {
      let mot = 0, skin = 0, skinMot = 0, cnt = 0;
      for (let y = y0; y < y1; y++) {
        for (let x = z.x0; x < z.x1; x++) {
          const idx = (y * W + x) * 3;
          const r = cur[idx], g = cur[idx + 1], b = cur[idx + 2];
          const d = Math.min(35, (Math.abs(r - prev[idx]) + Math.abs(g - prev[idx + 1]) + Math.abs(b - prev[idx + 2])) / 3);
          const sk = isSkin(r, g, b);
          mot += d;
          if (sk) { skin++; skinMot += d; }
          cnt++;
        }
      }
      const avgMot = mot / Math.max(1, cnt);
      const skinRatio = skin / Math.max(1, cnt);
      const avgSkinMot = skin ? skinMot / skin : 0;
      row[z.name] = avgMot * 0.4 + skinRatio * 60 + avgSkinMot * 0.8;
    }
    scores.push(row);
  }

  // Group into 2.0-second windows with hysteresis so cuts feel like intentional podcast editing.
  const winSec = 2.0;
  let index = 0;
  const rawSegs = [];
  for (let a = 0; a < duration; a += winSec) {
    const b = Math.min(duration, a + winSec);
    const begin = index;
    while (index < scores.length && scores[index].t < b) index++;
    const slice = scores.slice(begin, index);
    if (!slice.length) {
      rawSegs.push({ a, b, mode: rawSegs.at(-1)?.mode || 'center' });
      continue;
    }
    const avg = (k) => slice.reduce((acc, s) => acc + s[k], 0) / slice.length;
    const L = avg('left'), C = avg('center'), R = avg('right');
    let mode = 'center';
    // Both left and right sides strongly active (2-person conversation) -> dual split!
    if (L > 6 && R > 6 && Math.min(L, R) >= 0.55 * Math.max(L, R) && Math.max(L, R) > C * 1.05) {
      mode = 'dual';
    } else if (L > C * 1.18 && L > R * 1.15) {
      mode = 'left';
    } else if (R > C * 1.18 && R > L * 1.15) {
      mode = 'right';
    }
    rawSegs.push({ a, b, mode });
  }

  // Merge consecutive identical modes and enforce minimum shot duration (>= 1.5s)
  const merged = stabilizeShots(rawSegs);
  return merged.map((s) => ({ a: +s.a.toFixed(3), b: +s.b.toFixed(3), mode: s.mode }));
}

export async function analyzeActiveSpeaker(inputFile, start, seconds, cwd) {
  const raw = path.join(cwd, `reframe-${crypto.randomBytes(3).toString('hex')}.rgb`);
  try {
    await run('ffmpeg', [
      '-y', '-v', 'error', '-ss', start.toFixed(2), '-t', seconds.toFixed(2), '-i', inputFile,
      '-vf', `fps=${SAMPLE_FPS},scale=${W}:${H}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw,
    ], { cwd });
    const buf = fs.readFileSync(raw);
    const frameBytes = W * H * 3;
    const frames = [];
    for (let o = 0; o + frameBytes <= buf.length; o += frameBytes) {
      frames.push(buf.subarray(o, o + frameBytes));
    }
    return detectSpeakerSegments(frames, seconds, SAMPLE_FPS);
  } catch {
    return [{ a: 0, b: +Math.max(0.5, seconds).toFixed(3), mode: 'center' }];
  } finally {
    try { fs.rmSync(raw, { force: true }); } catch { /* ignore */ }
  }
}

// Builds an FFmpeg video filtergraph ending in an unlabelled 1080x1920 stream (compatible with shorts.js `,ass=...`).
export function buildReframeVideoGraph(segments) {
  const segs = Array.isArray(segments) && segments.length ? segments : [{ a: 0, b: 10, mode: 'center' }];
  const fill = (at = '') => `scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920${at},setsar=1`;
  const cropFor = (mode) => {
    if (mode === 'left') return fill(':0:0');
    if (mode === 'right') return fill(':in_w-out_w:0');
    if (mode === 'center') return fill();
    return null; // dual split handled via split+vstack
  };

  if (segs.length === 1 && segs[0].mode !== 'dual') {
    return `[0:v]${cropFor(segs[0].mode)}`;
  }

  const n = segs.length;
  const g = [];
  g.push(`[0:v]fps=30${n > 1 ? `,split=${n}${segs.map((_, i) => `[rf${i}]`).join('')}` : '[rf0]'}`);
  segs.forEach((s, i) => {
    const trim = `trim=${s.a}:${s.b},setpts=PTS-STARTPTS`;
    if (s.mode === 'dual') {
      const half = 'scale=1080:960:force_original_aspect_ratio=increase,crop=1080:960';
      g.push(`[rf${i}]${trim},split[dl${i}][dr${i}];[dl${i}]crop=iw/2:ih:0:0,${half}[dt${i}];[dr${i}]crop=iw/2:ih:iw/2:0,${half}[db${i}];[dt${i}][db${i}]vstack,setsar=1[rv${i}]`);
    } else {
      g.push(`[rf${i}]${trim},${cropFor(s.mode)}[rv${i}]`);
    }
  });
  g.push(`${segs.map((_, i) => `[rv${i}]`).join('')}concat=n=${n}:v=1:a=0,setsar=1`);
  return g.join(';');
}
