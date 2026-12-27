// Retention Power-Up Engine:
// - Auto Contextual Emojis (Canvas-rendered glossy vector/emoji pop sprites synced to punch words)
// - Auto Punch SFX synthesizer (whoosh, pop, ding, boom, riser mixed locally into WAV)
// - Seamless Infinite Loop Cut (tail-to-head micro-crossfade for 100%+ Shorts/TikTok retention)
// - Brand Kit Intro/Outro Bumpers & animated CTA End-Card ("Follow for Part 2")
// - Multi-Hook A/B Variant Generator (3 competing opening hook angles from one clip)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { z } from 'zod';
import { ask } from './ai.js';
import { run } from './ffmpeg.js';
import * as banners from './banners.js';

// Multilingual EN + RU keyword-to-badge emoji map with accent colors & vector fallback labels
const EMOJI_RULES = [
  { re: /^(?:money|cash|rich|dollar|million|billion|profit|pay|cost|expensive|price|деньг\p{L}*|миллион\p{L}*|бабл\p{L}*|богат\p{L}*)$/iu, emoji: '💰', label: '$$$', color: '#22c55e', sfx: 'ding' },
  { re: /^(?:fire|insane|crazy|wild|lit|unreal|epic|goat|огонь|жесть|безум\p{L}*|имб\p{L}*)$/iu, emoji: '🔥', label: 'HOT', color: '#f97316', sfx: 'boom' },
  { re: /^(?:laugh|funny|lmao|haha|hilarious|joke|comedy|смеш\p{L}*|угар\p{L}*|хаха\p{L}*)$/iu, emoji: '😂', label: 'LOL', color: '#eab308', sfx: 'pop' },
  { re: /^(?:shock|wtf|what|impossible|unbelievable|no|wait|шок\p{L}*|невозможно|реально)$/iu, emoji: '😱', label: 'WOW', color: '#38bdf8', sfx: 'whoosh' },
  { re: /^(?:win|won|clutch|victory|champion|best|first|побед\p{L}*|клатч\p{L}*|лучш\p{L}*)$/iu, emoji: '🏆', label: 'WIN', color: '#facc15', sfx: 'ding' },
  { re: /^(?:dead|rip|kill|killed|destroyed|bro|skull|убил\p{L}*|мертв\p{L}*|смерт\p{L}*)$/iu, emoji: '💀', label: 'RIP', color: '#94a3b8', sfx: 'boom' },
  { re: /^(?:love|heart|amazing|beautiful|любл\p{L}*|красив\p{L}*)$/iu, emoji: '❤️', label: 'LOVE', color: '#ef4444', sfx: 'pop' },
  { re: /^(?:warning|stop|danger|never|mistake|fail|wrong|опасн\p{L}*|ошибк\p{L}*|стоп)$/iu, emoji: '⚠️', label: 'WARN', color: '#f59e0b', sfx: 'boom' },
  { re: /^(?:rocket|fast|growth|viral|explode|boom|boost|рост|вирус\p{L}*|взлет\p{L}*)$/iu, emoji: '🚀', label: 'UP', color: '#6366f1', sfx: 'whoosh' },
  { re: /^(?:brain|smart|idea|genius|hack|tip|trick|иде\p{L}*|умн\p{L}*|лайфхак\p{L}*)$/iu, emoji: '🧠', label: 'IQ', color: '#ec4899', sfx: 'ding' },
  { re: /^(?:angry|rage|mad|hate|furious|бесит|злост\p{L}*|рейдж\p{L}*)$/iu, emoji: '🤬', label: 'RAGE', color: '#dc2626', sfx: 'boom' },
  { re: /^(?:secret|hidden|truth|expose|секрет\p{L}*|правд\p{L}*)$/iu, emoji: '🤫', label: 'SHH', color: '#a855f7', sfx: 'pop' },
  { re: /^(?:look|watch|eyes|check|смотри|глянь)$/iu, emoji: '👀', label: 'LOOK', color: '#06b6d4', sfx: 'pop' },
  { re: /^(?:hundred|facts|real|true|literally|факт\p{L}*|точн\p{L}*)$/iu, emoji: '💯', label: '100', color: '#ef4444', sfx: 'ding' },
];

export function pickEmojiEvents(words = [], strong = [], maxCount = 6) {
  const strongSet = new Set((strong || []).map((w) => String(w || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')));
  const out = [];
  let lastT = -9;
  for (const w of words) {
    const start = +(w.start ?? w.s ?? 0);
    const end = +(w.end ?? w.e ?? start + 0.4);
    if (start - lastT < 2.2) continue;
    const bare = String(w.word ?? w.w ?? '').replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
    if (!bare) continue;
    let hit = EMOJI_RULES.find((r) => r.re.test(bare));
    if (!hit && strongSet.has(bare.toLowerCase())) {
      hit = { emoji: '⚡', label: 'KEY', color: '#ffe600', sfx: 'pop' };
    }
    if (!hit) continue;
    out.push({ start: +start.toFixed(3), end: +Math.max(end + 0.55, start + 0.85).toFixed(3), emoji: hit.emoji, label: hit.label, color: hit.color, sfx: hit.sfx });
    lastT = start;
    if (out.length >= maxCount) break;
  }
  return out;
}

// Renders a crisp glowing circular pop-badge PNG (160x160) with the emoji & accent aura.
export function renderEmojiBadgePng(ev, outPath) {
  const S = 160;
  const cv = createCanvas(S, S);
  const ctx = cv.getContext('2d');
  const cx = S / 2, cy = S / 2;
  const rg = ctx.createRadialGradient(cx, cy, 14, cx, cy, 74);
  rg.addColorStop(0, ev.color || '#ffe600');
  rg.addColorStop(0.55, `${ev.color || '#ffe600'}55`);
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rg;
  ctx.beginPath(); ctx.arc(cx, cy, 74, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = 'rgba(15, 17, 26, 0.82)';
  ctx.strokeStyle = ev.color || '#ffe600';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.arc(cx, cy, 50, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '60px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(ev.emoji || '🔥', cx, cy + 2);
  fs.writeFileSync(outPath, cv.toBuffer('image/png'));
  return outPath;
}

// Synthesizes a synced stereo 48kHz WAV containing procedural pop / whoosh / ding / boom / riser hits.
export function synthSfxWav(events, duration, outPath) {
  const sr = 48000;
  const total = Math.max(sr, Math.ceil(duration * sr));
  const buf = new Float32Array(total);

  const addSfx = (t0, kind) => {
    const startIdx = Math.max(0, Math.floor(t0 * sr));
    const dur = kind === 'boom' ? 0.36 : kind === 'whoosh' ? 0.28 : kind === 'ding' ? 0.32 : kind === 'riser' ? 0.45 : 0.14;
    const len = Math.min(total - startIdx, Math.floor(dur * sr));
    let phase = 0;
    for (let i = 0; i < len; i++) {
      const t = i / sr, u = t / dur;
      let s = 0;
      if (kind === 'pop') {
        const f = 520 * Math.pow(0.42, u);
        phase += (2 * Math.PI * f) / sr;
        s = Math.sin(phase) * Math.exp(-u * 6.5) * 0.65;
      } else if (kind === 'ding') {
        s = (Math.sin(2 * Math.PI * 1318 * t) * 0.6 + Math.sin(2 * Math.PI * 1975 * t) * 0.3) * Math.exp(-u * 5.2) * 0.55;
      } else if (kind === 'boom') {
        const f = 135 * Math.pow(0.28, u);
        phase += (2 * Math.PI * f) / sr;
        s = (Math.sin(phase) * 0.85 + Math.sin(phase * 0.5) * 0.3) * Math.exp(-u * 4.5) * 0.78;
      } else if (kind === 'riser') {
        const f = 180 + 720 * u * u;
        phase += (2 * Math.PI * f) / sr;
        s = Math.sin(phase) * Math.sin(u * Math.PI) * 0.45;
      } else {
        // whoosh
        const env = Math.sin(u * Math.PI) * Math.exp(-u * 1.4);
        const f = 320 + 680 * u;
        phase += (2 * Math.PI * f) / sr;
        s = (Math.sin(phase) * 0.35 + ((Math.sin(i * 12.9898) * 43758.5453) % 1) * 0.35) * env * 0.55;
      }
      buf[startIdx + i] += s;
    }
  };

  for (const e of events) addSfx(e.t ?? e.start ?? 0, e.sfx || 'pop');

  const pcm = Buffer.alloc(total * 2);
  for (let i = 0; i < total; i++) {
    const v = Math.max(-1, Math.min(1, buf[i]));
    pcm.writeInt16LE(Math.round(v * 29000), i * 2);
  }
  const hdr = Buffer.alloc(44);
  hdr.write('RIFF', 0); hdr.writeUInt32LE(36 + pcm.length, 4); hdr.write('WAVE', 8);
  hdr.write('fmt ', 12); hdr.writeUInt32LE(16, 16); hdr.writeUInt16LE(1, 20); hdr.writeUInt16LE(1, 22);
  hdr.writeUInt32LE(sr, 24); hdr.writeUInt32LE(sr * 2, 28); hdr.writeUInt16LE(2, 32); hdr.writeUInt16LE(16, 34);
  hdr.write('data', 36); hdr.writeUInt32LE(pcm.length, 40);
  fs.writeFileSync(outPath, Buffer.concat([hdr, pcm]));
  return outPath;
}

// Applies Auto Emojis (pop-in sprites) and/or Auto Punch SFX onto a finished clip.
export async function applyEmojisAndSfx(inputFile, outputFile, { words = [], strong = [], emojis = false, sfx = false, yPct = 0.36 }, cwd) {
  const absIn = path.isAbsolute(inputFile) ? inputFile : path.join(cwd, inputFile);
  const absOut = path.isAbsolute(outputFile) ? outputFile : path.join(cwd, outputFile);
  const events = pickEmojiEvents(words, strong, 6);
  const sfxEvents = sfx ? [{ t: 0.06, sfx: 'whoosh' }, ...events.map((e) => ({ t: e.start, sfx: e.sfx }))] : [];
  if ((!emojis || !events.length) && !sfxEvents.length) {
    fs.copyFileSync(absIn, absOut);
    return { emojis: 0, sfx: 0 };
  }

  const meta = await banners.probe(absIn);
  const W = meta.width || 1080, H = meta.height || 1920, fps = meta.fps || 30;
  const temps = [];
  try {
    const inputs = [];
    const g = [];
    let vLabel = '0:v';

    if (emojis && events.length) {
      g.push(`[0:v]fps=${fps},setsar=1[eb0]`);
      let cur = 'eb0';
      const yPos = Math.round(H * yPct);
      const xPos = Math.round((W - 140) / 2);
      events.forEach((ev, idx) => {
        const png = path.join(cwd, `emj-${crypto.randomBytes(3).toString('hex')}-${idx}.png`);
        renderEmojiBadgePng(ev, png);
        temps.push(png);
        const inIdx = inputs.length / 6 + 1;
        inputs.push('-loop', '1', '-framerate', String(fps), '-t', String(+(ev.end - ev.start).toFixed(3)), '-i', png);
        const d = Math.max(0.4, ev.end - ev.start);
        const fade = Math.min(0.12, d / 4).toFixed(3);
        const next = idx === events.length - 1 ? 'v_emj' : `eb${idx + 1}`;
        g.push(`[${inIdx}:v]scale=140:140,format=rgba,fade=in:st=0:d=${fade}:alpha=1,fade=out:st=${(d - +fade).toFixed(3)}:d=${fade}:alpha=1,setpts=PTS+${ev.start}/TB[es${idx}]`);
        g.push(`[${cur}][es${idx}]overlay=x=${xPos}:y=${yPos}:enable='between(t,${ev.start},${ev.end})':eof_action=pass[${next}]`);
        cur = next;
      });
      g.push(`[${cur}]format=yuv420p[vout]`);
      vLabel = '[vout]';
    }

    let aLabel = '0:a?';
    if (sfxEvents.length) {
      const wav = path.join(cwd, `sfx-${crypto.randomBytes(3).toString('hex')}.wav`);
      synthSfxWav(sfxEvents, meta.duration + 0.5, wav);
      temps.push(wav);
      const sfxInIdx = 1 + (emojis ? events.length : 0);
      inputs.push('-i', wav);
      if (meta.audio) {
        g.push(`[0:a]aresample=48000[a0]`, `[${sfxInIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=0.35[asfx]`, `[a0][asfx]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[aout]`);
        aLabel = '[aout]';
      } else {
        g.push(`[${sfxInIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=0.5[aout]`);
        aLabel = '[aout]';
      }
    }

    const args = ['-y', '-hide_banner', '-i', absIn, ...inputs];
    if (g.length) args.push('-filter_complex', g.join(';'));
    args.push('-map', vLabel, '-map', aLabel);
    if (vLabel === '0:v') args.push('-c:v', 'copy');
    else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p');
    if (aLabel === '0:a?') args.push('-c:a', 'copy');
    else args.push('-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2');
    args.push('-movflags', '+faststart', absOut);

    await run('ffmpeg', args, { cwd });
    return { emojis: emojis ? events.length : 0, sfx: sfxEvents.length };
  } finally {
    for (const f of temps) { try { fs.rmSync(f, { force: true }); } catch { /* ignore */ } }
  }
}

// Seamless Infinite Loop Cut: blends the last 0.35s tail seamlessly into the opening 0.35s head
// so when Shorts/TikTok/Reels restarts at t=0 there is zero audio click or visual cut.
export async function applySeamlessLoop(inputFile, outputFile, cwd) {
  const absIn = path.isAbsolute(inputFile) ? inputFile : path.join(cwd, inputFile);
  const absOut = path.isAbsolute(outputFile) ? outputFile : path.join(cwd, outputFile);
  const m = await banners.probe(absIn);
  const D = 0.35;
  if (m.duration < 3.0) {
    fs.copyFileSync(absIn, absOut);
    return { looped: false };
  }
  const splitT = +(m.duration - D).toFixed(3);
  const graph = [
    `[0:v]fps=${m.fps || 30},setsar=1,split[vbody][vtail]`,
    `[vtail]trim=start=${splitT},setpts=PTS-STARTPTS[vt]`,
    `[vbody]trim=end=${splitT},setpts=PTS-STARTPTS[vb]`,
    `[vt][vb]xfade=transition=fade:duration=${D}:offset=0,setsar=1,format=yuv420p[vout]`,
    ...(m.audio ? [
      `[0:a]aformat=sample_rates=48000:channel_layouts=stereo,asplit[abody][atail]`,
      `[atail]atrim=start=${splitT},asetpts=PTS-STARTPTS[at]`,
      `[abody]atrim=end=${splitT},asetpts=PTS-STARTPTS[ab]`,
      `[at][ab]acrossfade=d=${D}:c1=tri:c2=tri[aout]`,
    ] : []),
  ].join(';');

  await run('ffmpeg', [
    '-y', '-hide_banner', '-i', absIn,
    '-filter_complex', graph,
    '-map', '[vout]', ...(m.audio ? ['-map', '[aout]', '-c:a', 'aac', '-b:a', '160k'] : []),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart', absOut,
  ], { cwd });
  return { looped: true };
}

// Renders a sleek 2.4s animated Brand CTA Outro End-Card ("FOLLOW FOR PART 2") using @napi-rs/canvas + FFmpeg.
export async function renderOutroCard(ctaText, outPath, { accent = '#ffe600', width = 1080, height = 1920 } = {}) {
  const cv = createCanvas(width, height);
  const ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, width, height);
  g.addColorStop(0, '#090b16'); g.addColorStop(1, '#1a1230');
  ctx.fillStyle = g; ctx.fillRect(0, 0, width, height);

  const rg = ctx.createRadialGradient(width / 2, height / 2, 40, width / 2, height / 2, 520);
  rg.addColorStop(0, `${accent}44`); rg.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = rg; ctx.fillRect(0, 0, width, height);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 74px sans-serif';
  const words = String(ctaText || 'FOLLOW FOR MORE').toUpperCase().split(/\s+/);
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (cur && (`${cur} ${w}`).length > 16) { lines.push(cur); cur = w; }
    else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  lines.forEach((ln, idx) => ctx.fillText(ln, width / 2, height * 0.44 + (idx - (lines.length - 1) / 2) * 92));

  // Accent pill button
  const bw = 460, bh = 96, bx = (width - bw) / 2, by = height * 0.6;
  ctx.fillStyle = accent;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(bx, by, bw, bh, 48);
  else ctx.rect(bx, by, bw, bh);
  ctx.fill();
  ctx.fillStyle = '#090b16';
  ctx.font = 'bold 42px sans-serif';
  ctx.fillText('SUBSCRIBE / FOLLOW', width / 2, by + bh / 2 + 2);

  const png = `${outPath}.png`;
  const wav = `${outPath}.wav`;
  fs.writeFileSync(png, cv.toBuffer('image/png'));
  synthSfxWav([{ t: 0.05, sfx: 'whoosh' }, { t: 0.35, sfx: 'ding' }], 2.4, wav);
  try {
    await run('ffmpeg', [
      '-y', '-hide_banner', '-loop', '1', '-framerate', '30', '-t', '2.4', '-i', png, '-i', wav,
      '-vf', 'fade=t=in:st=0:d=0.25,fade=t=out:st=2.1:d=0.3,setsar=1,format=yuv420p',
      '-af', 'aformat=sample_rates=48000:channel_layouts=stereo',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-c:a', 'aac', '-b:a', '160k', '-shortest', outPath,
    ]);
  } finally {
    try { fs.rmSync(png, { force: true }); fs.rmSync(wav, { force: true }); } catch { /* ignore */ }
  }
  return outPath;
}

// Prepends optional intro bumper and/or appends optional outro clip or generated CTA card cleanly.
export async function applyBumpers(inputFile, outputFile, { introFile = '', outroFile = '', outroCta = '', accent = '#ffe600' }, cwd) {
  const absIn = path.isAbsolute(inputFile) ? inputFile : path.join(cwd, inputFile);
  const absOut = path.isAbsolute(outputFile) ? outputFile : path.join(cwd, outputFile);
  const list = [];
  const temps = [];
  try {
    if (introFile && fs.existsSync(introFile)) list.push(introFile);
    list.push(absIn);
    if (outroFile && fs.existsSync(outroFile)) list.push(outroFile);
    else if (outroCta && outroCta.trim()) {
      const card = path.join(cwd, `outro-${crypto.randomBytes(3).toString('hex')}.mp4`);
      await renderOutroCard(outroCta.trim(), card, { accent });
      temps.push(card);
      list.push(card);
    }
    if (list.length === 1) {
      fs.copyFileSync(absIn, absOut);
      return { segments: 1 };
    }

    const metas = await Promise.all(list.map((f) => banners.probe(f)));
    const inputs = [];
    const g = [];
    list.forEach((f, idx) => {
      inputs.push('-i', f);
      g.push(`[${idx}:v]fps=30,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,format=yuv420p[bv${idx}]`);
      if (metas[idx].audio) {
        g.push(`[${idx}:a]aformat=sample_rates=48000:channel_layouts=stereo[ba${idx}]`);
      } else {
        g.push(`anullsrc=r=48000:cl=stereo:d=${Math.max(0.5, metas[idx].duration || 2).toFixed(3)},aformat=sample_rates=48000:channel_layouts=stereo[ba${idx}]`);
      }
    });
    const concatIn = list.map((_, i) => `[bv${i}][ba${i}]`).join('');
    g.push(`${concatIn}concat=n=${list.length}:v=1:a=1[vout][aout]`);
    await run('ffmpeg', [
      '-y', '-hide_banner', ...inputs,
      '-filter_complex', g.join(';'),
      '-map', '[vout]', '-map', '[aout]',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', absOut,
    ], { cwd });
    return { segments: list.length };
  } finally {
    for (const f of temps) { try { fs.rmSync(f, { force: true }); } catch { /* ignore */ } }
  }
}

// Multi-Hook A/B Variant Generator ("Hook Lab"): generates 3 competing opening hooks for 1 clip.
const HookVariants = z.object({
  variants: z.array(z.object({
    style: z.string(),
    hook: z.string(),
    title: z.string(),
  })),
});

export async function generateHookVariants({ title = '', hook = '', text = '' }, { useAi = true } = {}) {
  const base = String(title || hook || 'This Moment').slice(0, 60);
  const fallback = [
    { style: 'Question', hook: `WHY DID THIS HAPPEN?`, title: `Why did ${base}?`.slice(0, 95) },
    { style: 'Bold Claim', hook: `THIS CHANGED EVERYTHING`, title: `Wait until the end: ${base}`.slice(0, 95) },
    { style: 'Curiosity', hook: `WAIT FOR THE ENDING`, title: `Nobody expected this (${base})`.slice(0, 95) },
  ];
  if (!useAi || !text.trim()) return fallback;
  try {
    const r = await ask({
      role: 'copywriter',
      schema: HookVariants,
      task: `Write 3 distinct, high-CTR A/B test opening hooks for this short-form clip (same language as the clip text):
1. style="Question": sharp pattern-interrupt question viewers can't scroll past (<=5 words)
2. style="Bold Claim": contrarian or high-stakes shock claim (<=5 words)
3. style="Curiosity": open-loop suspense or specific-number teaser (<=5 words)
Each variant also includes a scroll-stopping complementary title (<=65 chars) that does not verbatim-repeat the hook. No links, no @handles.`,
    }, `Original title: ${base}\nSpoken text: ${text.slice(0, 1200)}`);
    const out = (r.variants || []).slice(0, 3).map((v, i) => ({
      style: String(v.style || fallback[i].style).slice(0, 24),
      hook: String(v.hook || fallback[i].hook).replace(/[\x00-\x1f]/g, ' ').trim().toUpperCase().slice(0, 60),
      title: String(v.title || fallback[i].title).replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 95),
    }));
    return out.length === 3 ? out : fallback;
  } catch {
    return fallback;
  }
}
