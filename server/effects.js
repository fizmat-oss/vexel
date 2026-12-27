// Clip effects: cut out pauses, punch-in zooms, faster speech, progress bar, music under the voice.
import path from 'node:path';
import { run } from './ffmpeg.js';
import { probe } from './banners.js';
import * as music from './music.js';

const num = (v, min, max, d) => (v !== '' && v != null && Number.isFinite(+v) ? Math.min(max, Math.max(min, +v)) : d);
export const STUDIO_SOUND_AF = 'highpass=f=85,afftdn=nf=-22,equalizer=f=240:t=q:w=1.2:g=2,equalizer=f=3200:t=q:w=1.4:g=2.5,acompressor=threshold=-20dB:ratio=3.5:attack=12:release=140:makeup=3,alimiter=limit=0.95';

const FILLER_RE = /^(?:um+|uh+|uhh+|umm+|er+|erm+|hmm+|hm+|ah+|ээ+|мм+|ну|типа|короче)$/iu;
export function isFillerWord(word) {
  const bare = String(word || '').toLowerCase().replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  return FILLER_RE.test(bare);
}

// music: '' | 'random' | a track's id
export function cleanFx(s) {
  s = s || {};
  return {
    pauses: s.pauses === true, zoom: s.zoom === true, speed: num(s.speed, 1, 1.5, 1),
    bar: s.bar === true, barColor: /^#[0-9a-f]{6}$/i.test(s.barColor || '') ? s.barColor : '#ffe600',
    music: ['random', 'daily'].includes(s.music) ? s.music : music.has(s.music) ? s.music : '', musicVolume: num(s.musicVolume, 1, 100, 25),
    ...(s.fillers === true && { fillers: true }),
    ...(s.studioSound === true && { studioSound: true }),
    ...(s.loop === true && { loop: true }),
    ...(s.emojis === true && { emojis: true }),
    ...(s.sfx === true && { sfx: true }),
  };
}

const GAP = 0.5, AFTER = 0.12, BEFORE = 0.1, MAX = 40, PUNCH = 1.12;

function subtractRanges(keep, cuts) {
  if (!cuts?.length) return keep;
  const sorted = cuts
    .map((c) => ({ a: Math.max(0, +c.start || +c.a || 0), b: Math.max(0, +c.end || +c.b || 0) }))
    .filter((c) => c.b > c.a + 0.04)
    .sort((x, y) => x.a - y.a);
  if (!sorted.length) return keep;
  // Merge overlapping/adjacent cut spans
  const merged = [sorted[0]];
  for (const c of sorted.slice(1)) {
    const prev = merged.at(-1);
    if (c.a <= prev.b + 0.08) prev.b = Math.max(prev.b, c.b);
    else merged.push(c);
  }
  const out = [];
  for (const seg of keep) {
    let cur = seg.a;
    for (const cut of merged) {
      if (cut.b <= cur || cut.a >= seg.b) continue;
      if (cut.a > cur + 0.12) out.push({ a: cur, b: cut.a });
      cur = Math.max(cur, cut.b);
    }
    if (seg.b > cur + 0.12) out.push({ a: cur, b: seg.b });
  }
  return out.length ? out.slice(0, MAX) : keep;
}

// Pieces of the clip to keep, in order: [{ a, b, zoom }]. words are relative to the clip.
export function pieces(words, length, fx, cutRanges = []) {
  let keep = [{ a: 0, b: length }];
  if (fx.pauses && words.length) {
    keep = [];
    let a = words[0].start > GAP ? words[0].start - BEFORE : 0;
    for (let i = 0; i < words.length - 1; i++) {
      if (words[i + 1].start - words[i].end <= GAP || keep.length > MAX - 2) continue;
      keep.push({ a, b: words[i].end + AFTER });
      a = words[i + 1].start - BEFORE;
    }
    const last = words.at(-1).end;
    keep.push({ a, b: length - last > GAP ? last + 0.3 : length });
  }
  const cuts = [...(Array.isArray(cutRanges) ? cutRanges : [])];
  if (fx.fillers && words.length) {
    for (const w of words) {
      if (isFillerWord(w.word)) cuts.push({ start: Math.max(0, w.start - 0.02), end: w.end + 0.02 });
    }
  }
  if (cuts.length) keep = subtractRanges(keep, cuts);
  if (!fx.zoom) return keep.map((p) => ({ ...p, zoom: false }));
  // A new piece at each finished sentence, so the picture jumps closer on every second one.
  const out = [], ends = words.filter((w) => /[.!?]$/.test(w.word)).map((w) => w.end + 0.05);
  for (const p of keep) {
    let a = p.a;
    for (const t of ends) if (t - a > 1.5 && p.b - t > 1.2 && out.length < MAX) { out.push({ a, b: t }); a = t; }
    out.push({ a, b: p.b });
  }
  return out.map((p, i) => ({ ...p, zoom: i % 2 === 1 }));
}

// Where the words end up after the pieces are joined and sped up.
export function remap(words, parts, speed = 1) {
  const out = [];
  let at = 0;
  for (const p of parts) {
    for (const w of words) {
      const mid = (w.start + w.end) / 2;
      if (mid >= p.a && mid < p.b) out.push({ ...w, start: (at + Math.max(w.start, p.a) - p.a) / speed, end: (at + Math.min(w.end, p.b) - p.a) / speed });
    }
    at += p.b - p.a;
  }
  return out;
}

const f = (n) => +n.toFixed(3);
export function cutGraph(parts, speed, { audio, width, height }) {
  const n = parts.length, g = [], even = (x) => 2 * Math.floor(x / 2), W = even(width), H = even(height);
  g.push(`[0:v]fps=30,scale=${W}:${H},setsar=1${n > 1 ? `,split=${n}${parts.map((_, i) => `[p${i}]`).join('')}` : '[p0]'}`);
  if (audio) g.push(`[0:a]aresample=48000${n > 1 ? `,asplit=${n}${parts.map((_, i) => `[q${i}]`).join('')}` : '[q0]'}`);
  parts.forEach((p, i) => {
    g.push(`[p${i}]trim=${f(p.a)}:${f(p.b)},setpts=PTS-STARTPTS${p.zoom ? `,crop=${even(W / PUNCH)}:${even(H / PUNCH)},scale=${W}:${H},setsar=1` : ''}[v${i}]`);
    if (audio) g.push(`[q${i}]atrim=${f(p.a)}:${f(p.b)},asetpts=PTS-STARTPTS,afade=t=in:d=0.015,afade=t=out:st=${f(Math.max(0, p.b - p.a - 0.015))}:d=0.015[a${i}]`); // no clicks at the joins
  });
  const all = parts.map((_, i) => `[v${i}]${audio ? `[a${i}]` : ''}`).join('');
  g.push(`${all}concat=n=${n}:v=1:a=${audio ? 1 : 0}[cv]${audio ? '[ca]' : ''}`, `[cv]setpts=PTS/${speed}[v]`);
  if (audio) g.push(`[ca]atempo=${speed}[a]`);
  return g.join(';');
}

export const needsCut = (fx, cutRanges = []) => (!!fx && (fx.pauses || fx.zoom || fx.speed > 1 || fx.fillers)) || (Array.isArray(cutRanges) && cutRanges.length > 0);

// Writes cut.mkv (in cwd) = the clip with its pieces joined. Returns the new words and length.
export async function cut(input, { start, seconds, words, fx, width, height, cutRanges = [] }, cwd) {
  const parts = pieces(words, seconds, fx || {}, cutRanges), m = await probe(path.join(cwd, input));
  const spd = fx?.speed > 1 ? fx.speed : 1;
  await run('ffmpeg', ['-y', '-hide_banner', '-ss', start.toFixed(2), '-t', seconds.toFixed(2), '-i', input, '-filter_complex', cutGraph(parts, spd, { audio: m.audio, width, height }),
    '-map', '[v]', ...(m.audio ? ['-map', '[a]', '-c:a', 'flac'] : []), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '15', '-pix_fmt', 'yuv420p', 'cut.mkv'], { cwd });
  return { words: remap(words, parts, spd), seconds: parts.reduce((s, p) => s + p.b - p.a, 0) / spd };
}

// Goes after the subtitles: a line along the top that fills as the clip plays.
export const barGraph = (fx, seconds, { w, h }) => {
  const H = 2 * Math.round(h / 240);
  return `;color=c=0x${fx.barColor.slice(1)}:s=${w}x${H}:r=30:d=${f(seconds)}[bar];[sub][bar]overlay=x='-w+w*t/${f(seconds)}':y=0:eof_action=pass,format=yuv420p[v]`;
};

// Puts music under the voice; it dips while someone speaks. Picture is copied.
// "Sound of the day" before Scout made one: no music, not a failed clip.
export const hasMusic = (fx) => !!fx?.music && (fx.music !== 'daily' || music.hasDaily());
export async function addMusic(input, output, fx, cwd) {
  const track = music.pick(fx.music), m = await probe(path.join(cwd, input)), vol = f(fx.musicVolume / 100);
  const fade = `afade=t=out:st=${f(Math.max(0, m.duration - 1.2))}:d=1.2`;
  const graph = m.audio
    ? `[0:a]aresample=48000,asplit[voice][key];[1:a]aresample=48000,volume=${vol}[low];[low][key]sidechaincompress=threshold=0.03:ratio=6:attack=15:release=350[duck];[voice][duck]amix=inputs=2:duration=first:normalize=0,${fade},alimiter=limit=0.95[a]`
    : `[1:a]aresample=48000,volume=${vol},${fade}[a]`;
  await run('ffmpeg', ['-y', '-hide_banner', '-i', input, '-stream_loop', '-1', '-i', music.mediaPath(track.id), '-filter_complex', graph, '-map', '0:v', '-map', '[a]', '-t', m.duration.toFixed(3),
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-movflags', '+faststart', output], { cwd });
}
