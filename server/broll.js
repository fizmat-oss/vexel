// Auto Contextual B-Roll Cutaways for Shorts clips (Opus Clip / Submagic / Spikes Studio style):
// Plans 2-4 contextual cutaway moments from the clip transcript, fetches vertical Pexels stock video
// (when pexelsKey is set) or generates local AI B-Roll images with smooth Ken Burns zoom, and
// composites them cleanly over the clip with fade transitions.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ask } from './ai.js';
import { imageBytes } from './image.js';
import { getSettings } from './settings.js';
import { run } from './ffmpeg.js';
import * as banners from './banners.js';

const BrollPlan = z.object({
  cutaways: z.array(z.object({
    start: z.number(),
    duration: z.number(),
    query: z.string(),
    label: z.string().optional(),
  })),
});

const STOP_WORDS = new Set([
  'this', 'that', 'with', 'from', 'they', 'them', 'then', 'when', 'what', 'where', 'which', 'about', 'there', 'their',
  'have', 'just', 'like', 'know', 'really', 'actually', 'literally', 'going', 'gonna', 'because', 'would', 'could', 'should',
  'very', 'some', 'more', 'most', 'into', 'over', 'after', 'before', 'your', 'our', 'been', 'were', 'will', 'here',
]);

// Deterministic fallback cutaway planner when AI is unavailable or in offline tests.
export function fallbackBrollPlan(words, duration, count = 3) {
  const n = Math.max(1, Math.min(4, Math.floor(duration / 6) || 1, count));
  const out = [];
  const span = Math.max(4, duration - 3);
  for (let i = 0; i < n; i++) {
    const start = +(1.8 + (span * (i + 0.5)) / n - 1.2).toFixed(2);
    const dur = +Math.min(2.8, Math.max(1.8, duration - start - 0.8)).toFixed(2);
    if (start < 1.2 || start + dur > duration - 0.3) continue;
    const nearby = [...new Set((words || [])
      .filter((w) => w.start >= start - 1 && w.start <= start + dur + 1)
      .map((w) => String(w.word || '').replace(/[^\p{L}\p{N}]/gu, ''))
      .filter((w) => w.length >= 4 && !STOP_WORDS.has(w.toLowerCase())))];
    const query = nearby.slice(0, 3).join(' ') || 'cinematic dramatic atmosphere';
    out.push({ start, duration: dur, query, label: nearby[0] || 'B-Roll' });
  }
  return out;
}

export async function planBrollCutaways(words, duration, { title = '', count = 3, useAi = true } = {}) {
  const maxCuts = Math.max(1, Math.min(4, Math.floor(duration / 6) || 1, count));
  if (!useAi || !words?.length) return fallbackBrollPlan(words, duration, maxCuts);
  try {
    const transcript = words.map((w) => `[${(w.start || 0).toFixed(1)}s] ${w.word}`).join(' ').slice(0, 3500);
    const r = await ask({
      role: 'brollDirector',
      language: 'English',
      schema: BrollPlan,
      task: `Pick ${maxCuts} high-impact contextual B-Roll cutaway moments for a ${Math.round(duration)}s clip titled ${JSON.stringify(title)}.
Rules:
- Each cutaway must start >= 1.8s and end <= ${(duration - 0.6).toFixed(1)}s, lasting 2.0-3.2s, with at least 3.5s gap between cutaways.
- query: 2-4 concrete visual English search keywords depicting filmable physical footage matching what the speaker says at that exact timestamp (e.g. "stock market crash red chart", "sports car night highway", "counting cash closeup"). Never abstract words like "success" or "mindset".
- label: 1-2 short words describing the cutaway.`,
    }, transcript);
    const clean = [];
    for (const c of (r.cutaways || [])) {
      const s = Math.max(1.5, Math.min(duration - 1.8, +c.start || 0));
      const d = Math.max(1.6, Math.min(3.5, +c.duration || 2.4, duration - s - 0.3));
      const q = String(c.query || '').replace(/[^\w\s-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60);
      if (!q || d < 1.5 || clean.some((x) => s < x.start + x.duration + 1.5 && s + d + 1.5 > x.start)) continue;
      clean.push({ start: +s.toFixed(2), duration: +d.toFixed(2), query: q, label: String(c.label || q.split(' ')[0]).slice(0, 24) });
      if (clean.length >= maxCuts) break;
    }
    return clean.length ? clean : fallbackBrollPlan(words, duration, maxCuts);
  } catch {
    return fallbackBrollPlan(words, duration, maxCuts);
  }
}

async function fetchPexelsVideo(query, outPath) {
  const key = getSettings().pexelsKey;
  if (!key) return null;
  try {
    const res = await fetch(`https://api.pexels.com/videos/search?${new URLSearchParams({ query, orientation: 'portrait', per_page: '3', size: 'medium' })}`, {
      headers: { Authorization: key },
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return null;
    const j = await res.json();
    const vid = (j.videos || [])[0];
    const file = (vid?.video_files || []).find((f) => f.width >= 540 && f.width <= 1200) || vid?.video_files?.[0];
    if (!file?.link) return null;
    const dl = await fetch(file.link, { signal: AbortSignal.timeout(30000) });
    if (!dl.ok) return null;
    const buf = Buffer.from(await dl.arrayBuffer());
    fs.writeFileSync(outPath, buf);
    return { file: outPath, kind: 'video', credit: vid.user?.name ? `Pexels / ${vid.user.name}` : 'Pexels' };
  } catch {
    return null;
  }
}

export async function fetchBrollAsset(query, dir, idx) {
  const mp4 = path.join(dir, `broll-${idx}.mp4`);
  const pex = await fetchPexelsVideo(query, mp4);
  if (pex) return pex;

  // Fallback to Vexel's local/configured AI image generator (Cloudflare / NVIDIA / Pollinations)
  const img = await imageBytes(`cinematic vertical B-roll photography of ${query}, sharp focus, dramatic lighting, no text`, crypto.randomInt(1e9), 768, 1344);
  const ext = img.type === 'image/png' ? 'png' : img.type === 'image/webp' ? 'webp' : 'jpg';
  const imgPath = path.join(dir, `broll-${idx}.${ext}`);
  fs.writeFileSync(imgPath, img.bytes);
  return { file: imgPath, kind: 'image', credit: 'AI B-Roll' };
}

// Composites B-Roll cutaways (either 'card' upper PiP window or 'full' cutaway) onto an existing rendered clip.
export async function applyBrollCutaways(inputFile, outputFile, cutaways, cwd, { style = 'card' } = {}) {
  const valid = (cutaways || []).filter((c) => c?.file && fs.existsSync(c.file) && c.duration >= 0.8);
  if (!valid.length) {
    fs.copyFileSync(path.isAbsolute(inputFile) ? inputFile : path.join(cwd, inputFile), path.isAbsolute(outputFile) ? outputFile : path.join(cwd, outputFile));
    return { applied: 0 };
  }
  const absIn = path.isAbsolute(inputFile) ? inputFile : path.join(cwd, inputFile);
  const meta = await banners.probe(absIn);
  const W = meta.width || 1080, H = meta.height || 1920, fps = meta.fps || 30;
  const isCard = style === 'card';
  const bw = isCard ? Math.round(W * 0.86 / 2) * 2 : W;
  const bh = isCard ? Math.round(H * 0.44 / 2) * 2 : H;
  const ox = Math.round((W - bw) / 2);
  const oy = isCard ? Math.round(H * 0.14) : 0;

  const inputs = [];
  const g = [`[0:v]fps=${fps},setsar=1[b0]`];
  let cur = 'b0';

  valid.forEach((c, idx) => {
    const inIdx = idx + 1;
    const d = +c.duration.toFixed(3);
    const s = +c.start.toFixed(3);
    const e = +(s + d).toFixed(3);
    const fade = Math.min(0.2, d / 4).toFixed(3);
    if (c.kind === 'image') {
      inputs.push('-loop', '1', '-framerate', String(fps), '-t', String(d), '-i', c.file);
      // Smooth Ken Burns subtle zoom-in over the cutaway duration
      const sw = Math.round(bw * 1.12 / 2) * 2, sh = Math.round(bh * 1.12 / 2) * 2;
      g.push(`[${inIdx}:v]scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},format=rgba,fade=in:st=0:d=${fade}:alpha=1,fade=out:st=${(d - +fade).toFixed(3)}:d=${fade}:alpha=1,setpts=PTS+${s}/TB[br${idx}]`);
    } else {
      inputs.push('-stream_loop', '-1', '-t', String(d), '-i', c.file);
      g.push(`[${inIdx}:v]fps=${fps},trim=0:${d},setpts=PTS-STARTPTS,scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},format=rgba,fade=in:st=0:d=${fade}:alpha=1,fade=out:st=${(d - +fade).toFixed(3)}:d=${fade}:alpha=1,setpts=PTS+${s}/TB[br${idx}]`);
    }
    const next = idx === valid.length - 1 ? 'vout' : `b${idx + 1}`;
    g.push(`[${cur}][br${idx}]overlay=x=${ox}:y=${oy}:enable='between(t,${s},${e})':eof_action=pass[${next}]`);
    cur = next;
  });

  await run('ffmpeg', [
    '-y', '-hide_banner', '-i', absIn, ...inputs,
    '-filter_complex', `${g.join(';')};[${cur}]format=yuv420p[vf]`,
    '-map', '[vf]', '-map', '0:a?',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'copy', '-movflags', '+faststart',
    path.isAbsolute(outputFile) ? outputFile : path.join(cwd, outputFile),
  ], { cwd });
  return { applied: valid.length };
}
