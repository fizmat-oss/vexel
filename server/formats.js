// Viral Faceless Formats Studio (Crayo / Short.ai / Faceless.video style):
// 1. Reddit Story Maker (animated dark/light Reddit post intro card + TTS narration + viral captions over Satisfying/Split video)
// 2. Fake Text Chat Video Generator (iMessage / WhatsApp / Discord themes, typing indicator, 2 voices, send/receive SFX over Satisfying video)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { z } from 'zod';
import { ask } from './ai.js';
import { run } from './ffmpeg.js';
import * as banners from './banners.js';
import * as under from './under.js';
import * as uq from './uniqualize.js';
import * as dubbing from './dubbing.js';
import * as retention from './retention.js';
import * as autopost from './autopost.js';
import { DATA, readJson, writeJson } from './paths.js';
import { cleanUqPreset } from '../shared/uniqualizeSchema.js';

const ROOT = path.join(DATA, 'formats');
fs.mkdirSync(ROOT, { recursive: true });

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const dir = (id) => {
  if (!/^fmt_[a-f0-9]{10}$/.test(String(id || ''))) throw fail('Invalid format id.', 400);
  return path.join(ROOT, id);
};
const readItem = (id) => JSON.parse(fs.readFileSync(path.join(dir(id), 'item.json'), 'utf8'));
const writeItem = (it) => writeJson(path.join(dir(it.id), 'item.json'), it);
const update = (id, patch) => { const next = { ...readItem(id), ...patch }; writeItem(next); return next; };

export function list() {
  return fs.readdirSync(ROOT)
    .filter((id) => /^fmt_[a-f0-9]{10}$/.test(id))
    .flatMap((id) => { try { return [readItem(id)]; } catch { return []; } })
    .sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
}

export function videoPath(id) {
  const f = path.join(dir(id), 'video.mp4');
  if (!fs.existsSync(f)) throw fail('Video not ready yet.', 404);
  return f;
}

export function remove(id) {
  fs.rmSync(dir(id), { recursive: true, force: true });
  return { ok: true };
}

// Fetch a public Reddit post's subreddit, author, title, body, upvotes, comments from its URL.
export async function fetchRedditPost(url) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { throw fail('Paste a valid https://reddit.com/r/... link.'); }
  const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^old\./, '');
  if (host !== 'reddit.com' || u.protocol !== 'https:') throw fail('Only https://reddit.com post links are supported.');
  const cleanUrl = `https://www.reddit.com${u.pathname.replace(/\/$/, '')}.json`;
  const res = await fetch(cleanUrl, { headers: { 'User-Agent': 'Vexel/1.2 (local creator tool)' }, signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw fail(`Reddit returned ${res.status}. Try pasting the story text directly.`, 502);
  const j = await res.json();
  const post = j?.[0]?.data?.children?.[0]?.data;
  if (!post) throw fail('Could not read a Reddit post from that link.');
  const fmtK = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n || 0));
  return {
    subreddit: post.subreddit_name_prefixed || `r/${post.subreddit || 'AskReddit'}`,
    author: `u/${post.author || 'anonymous'}`,
    title: String(post.title || '').slice(0, 180),
    body: String(post.selftext || '').replace(/\s+/g, ' ').trim().slice(0, 2500),
    upvotes: fmtK(post.score || 12400),
    comments: fmtK(post.num_comments || 1400),
  };
}

// AI Story / Fake Chat Script Generator
const RedditDraft = z.object({
  subreddit: z.string(),
  author: z.string(),
  title: z.string(),
  body: z.string(),
});
const ChatDraft = z.object({
  contactName: z.string(),
  messages: z.array(z.object({ side: z.enum(['left', 'right']), text: z.string() })),
});

export async function generateFormatScript({ kind = 'reddit', topic = '', language = 'en' }) {
  const prompt = String(topic || '').trim().slice(0, 300) || (kind === 'chat' ? 'shocking plot twist breakup text' : 'unbelievable revenge on an entitled neighbor');
  if (kind === 'chat') {
    const r = await ask({
      role: 'storyteller',
      language: language === 'en' ? 'English' : language,
      schema: ChatDraft,
      task: `Write an ultra-addictive Fake Text Message drama for TikTok/Reels/Shorts about: ${JSON.stringify(prompt)}.
Structure (8 to 13 messages alternating "left" = contact and "right" = me):
- Message 1-2: instant mid-action shock hook (no "hey how are you").
- Message 3-7: rapid escalation with short realistic texting bursts (3-14 words each, natural contractions, realistic double-texts).
- Message 8-13: jaw-dropping reveal or karma twist in the final 2 messages that makes viewers rewatch & comment.
Keep punctuation crisp for clear TTS delivery.`,
    }, prompt);
    return {
      contactName: String(r.contactName || 'Alex').slice(0, 30),
      messages: (r.messages || []).slice(0, 16).map((m) => ({ side: m.side === 'right' ? 'right' : 'left', text: String(m.text || '').trim().slice(0, 160) })).filter((m) => m.text),
    };
  }
  const r = await ask({
    role: 'storyteller',
    language: language === 'en' ? 'English' : language,
    schema: RedditDraft,
    task: `Write a viral first-person Reddit Story for TikTok/Reels/Shorts about: ${JSON.stringify(prompt)}.
Rules:
- title: scroll-stopping curiosity hook (10-18 words) with clear personal stakes.
- body: 110-155 words structured in 3 tight beats: (1) immediate setup & unfair conflict, (2) escalating tension/confrontation with specific vivid detail, (3) satisfying twist or petty-revenge payoff that invites heated comment debates.
- Write in natural spoken first-person sentences (short-to-medium length, clean TTS punctuation, zero meta commentary).`,
  }, prompt);
  return {
    subreddit: String(r.subreddit || 'r/TrueOffMyChest').slice(0, 36),
    author: String(r.author || 'u/throwaway9281').slice(0, 30),
    title: String(r.title || '').slice(0, 160),
    body: String(r.body || '').slice(0, 2000),
    upvotes: `${(6 + Math.random() * 24).toFixed(1)}k`,
    comments: `${(0.8 + Math.random() * 4.5).toFixed(1)}k`,
  };
}

// ---------- Canvas Renderers ----------
function wrapLines(ctx, text, maxW, maxLines = 6) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const cand = cur ? `${cur} ${w}` : w;
    if (cur && ctx.measureText(cand).width > maxW) {
      lines.push(cur);
      cur = w;
      if (lines.length >= maxLines - 1) break;
    } else cur = cand;
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines.length ? lines : [''];
}

export function drawRedditCardPng({ subreddit = 'r/AskReddit', author = 'u/anonymous', title = '', upvotes = '14.2k', comments = '1.8k', theme = 'dark' }, outPath) {
  const W = 940;
  const dark = theme !== 'light';
  const tmp = createCanvas(W, 100);
  const tctx = tmp.getContext('2d');
  tctx.font = 'bold 42px sans-serif';
  const titleLines = wrapLines(tctx, title || 'AITA for walking out mid-dinner?', W - 96, 5);
  const H = 220 + titleLines.length * 56;

  const cv = createCanvas(W, H);
  const ctx = cv.getContext('2d');

  // Rounded card shadow & background
  ctx.fillStyle = dark ? '#16181f' : '#ffffff';
  ctx.strokeStyle = dark ? '#2d3142' : '#e2e8f0';
  ctx.lineWidth = 4;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(12, 12, W - 24, H - 24, 34);
  else ctx.rect(12, 12, W - 24, H - 24);
  ctx.fill();
  ctx.stroke();

  // Reddit orange avatar circle
  ctx.fillStyle = '#ff4500';
  ctx.beginPath(); ctx.arc(76, 78, 30, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText('r/', 76, 80);

  // Header metadata
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = dark ? '#f8fafc' : '#0f172a';
  ctx.font = 'bold 28px sans-serif';
  ctx.fillText(String(subreddit).slice(0, 32), 124, 72);
  ctx.fillStyle = dark ? '#94a3b8' : '#64748b';
  ctx.font = '22px sans-serif';
  ctx.fillText(`Posted by ${String(author).slice(0, 26)} · 4h ago`, 124, 104);

  // Awards pills
  const awards = ['#facc15', '#38bdf8', '#f43f5e'];
  awards.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.arc(W - 64 - i * 36, 74, 13, 0, Math.PI * 2); ctx.fill();
  });

  // Title text
  ctx.fillStyle = dark ? '#ffffff' : '#0f172a';
  ctx.font = 'bold 42px sans-serif';
  titleLines.forEach((ln, idx) => ctx.fillText(ln, 48, 174 + idx * 56));

  // Footer upvote / comment bar
  const fy = H - 64;
  ctx.fillStyle = dark ? '#232736' : '#f1f5f9';
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(46, fy - 30, 200, 48, 24);
  else ctx.rect(46, fy - 30, 200, 48);
  ctx.fill();
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(264, fy - 30, 190, 48, 24);
  else ctx.rect(264, fy - 30, 190, 48);
  ctx.fill();

  ctx.fillStyle = '#ff4500';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText(`▲  ${upvotes}`, 72, fy + 2);
  ctx.fillStyle = dark ? '#cbd5e1' : '#334155';
  ctx.fillText(`💬  ${comments}`, 290, fy + 2);

  fs.writeFileSync(outPath, cv.toBuffer('image/png'));
  return outPath;
}

export function drawChatFramePng({ theme = 'imessage', contactName = 'Alex', messages = [], typingSide = null }, outPath) {
  const W = 940, H = 1140;
  const cv = createCanvas(W, H);
  const ctx = cv.getContext('2d');

  const styles = {
    imessage: { bg: '#0b0c10', header: '#181a20', leftBg: '#262830', leftFg: '#ffffff', rightBg: '#0b84fe', rightFg: '#ffffff', accent: '#0b84fe', label: 'iMessage' },
    whatsapp: { bg: '#0b141a', header: '#1f2c34', leftBg: '#202c33', leftFg: '#e9edef', rightBg: '#005c4b', rightFg: '#e9edef', accent: '#25d366', label: 'online' },
    discord: { bg: '#2b2d31', header: '#1e1f22', leftBg: '#383a40', leftFg: '#f2f3f5', rightBg: '#5865f2', rightFg: '#ffffff', accent: '#5865f2', label: 'Direct Message' },
  };
  const S = styles[theme] || styles.imessage;

  // Phone window container
  ctx.fillStyle = S.bg;
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(10, 10, W - 20, H - 20, 42);
  else ctx.rect(10, 10, W - 20, H - 20);
  ctx.fill(); ctx.stroke();

  // Clip interior
  ctx.save();
  ctx.beginPath();
  if (ctx.roundRect) ctx.roundRect(12, 12, W - 24, H - 24, 40);
  else ctx.rect(12, 12, W - 24, H - 24);
  ctx.clip();

  // Top Header Bar
  ctx.fillStyle = S.header;
  ctx.fillRect(0, 0, W, 134);
  ctx.fillStyle = S.accent;
  ctx.beginPath(); ctx.arc(92, 74, 34, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 34px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(String(contactName || 'A').charAt(0).toUpperCase(), 92, 76);

  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#ffffff'; ctx.font = 'bold 34px sans-serif';
  ctx.fillText(String(contactName || 'Contact').slice(0, 26), 146, 72);
  ctx.fillStyle = '#94a3b8'; ctx.font = '22px sans-serif';
  ctx.fillText(S.label, 146, 104);

  // Measure visible messages from the bottom up so new messages auto-scroll smoothly
  ctx.font = '32px sans-serif';
  const maxBubbleW = 640;
  const rendered = [];
  for (const m of messages) {
    const lines = wrapLines(ctx, m.text, maxBubbleW - 48, 5);
    const w = Math.min(maxBubbleW, Math.max(120, ...lines.map((ln) => ctx.measureText(ln).width)) + 52);
    const h = lines.length * 42 + 34;
    rendered.push({ ...m, lines, w, h });
  }
  if (typingSide) rendered.push({ side: typingSide, typing: true, w: 136, h: 68 });

  // Fit as many bottom messages as cleanly fit in the viewport (y: 164..H-40)
  const visible = [];
  let usedH = 0;
  for (let i = rendered.length - 1; i >= 0; i--) {
    const bh = rendered[i].h + 22;
    if (visible.length && usedH + bh > H - 210) break;
    visible.unshift(rendered[i]);
    usedH += bh;
  }

  let y = 166;
  for (const m of visible) {
    const isRight = m.side === 'right';
    const x = isRight ? W - 44 - m.w : 44;
    ctx.fillStyle = isRight ? S.rightBg : S.leftBg;
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, m.w, m.h, 28);
    else ctx.rect(x, y, m.w, m.h);
    ctx.fill();

    if (m.typing) {
      ctx.fillStyle = 'rgba(255,255,255,0.8)';
      for (let d = 0; d < 3; d++) {
        ctx.beginPath(); ctx.arc(x + 42 + d * 26, y + 34, 7, 0, Math.PI * 2); ctx.fill();
      }
    } else {
      ctx.fillStyle = isRight ? S.rightFg : S.leftFg;
      ctx.font = '32px sans-serif';
      m.lines.forEach((ln, li) => ctx.fillText(ln, x + 26, y + 44 + li * 42));
    }
    y += m.h + 22;
  }
  ctx.restore();

  fs.writeFileSync(outPath, cv.toBuffer('image/png'));
  return outPath;
}

// Helper: probe audio duration via ffprobe
async function audioDuration(file) {
  const out = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', file]);
  return Math.max(0.4, +JSON.parse(out).format?.duration || 1);
}

// Helper: obtain a 1080x1920 background video (either Satisfying Studio scene or existing Split Video)
async function resolveBackground(bgSource, seconds, workDir) {
  const src = String(bgSource || 'studio:escape_pro');
  if (src.startsWith('studio:')) {
    const res = await under.makeFor({ seconds: Math.max(5, seconds + 1), cwd: workDir, kind: src });
    return res.file;
  }
  try {
    return under.mediaPath(src);
  } catch {
    const res = await under.makeFor({ seconds: Math.max(5, seconds + 1), cwd: workDir, kind: 'studio:escape_pro' });
    return res.file;
  }
}

// Helper: estimate evenly timed word array from spoken text over [offset, offset+dur]
function estimateWordTimings(text, offset, duration) {
  const ws = String(text || '').trim().split(/\s+/).filter(Boolean);
  if (!ws.length) return [];
  const weights = ws.map((w) => Math.max(2, w.length));
  const totalW = weights.reduce((a, b) => a + b, 0);
  let cur = offset;
  return ws.map((word, idx) => {
    const d = (weights[idx] / totalW) * duration;
    const out = { word, start: +cur.toFixed(3), end: +(cur + d).toFixed(3) };
    cur += d;
    return out;
  });
}

// ---------- 1. Reddit Story Pipeline ----------
export async function renderRedditStory(cfg, workDir, onStage = () => {}) {
  const subreddit = String(cfg.subreddit || 'r/AskReddit').trim().slice(0, 40);
  const author = String(cfg.author || 'u/throwaway').trim().slice(0, 32);
  const title = String(cfg.title || '').trim().slice(0, 200);
  const body = String(cfg.body || '').trim().slice(0, 2600);
  if (!title || !body) throw fail('Enter both a Reddit post title and story text.');
  const language = /^[a-z]{2}$/.test(cfg.language || '') ? cfg.language : 'en';
  const voice = cfg.voice || 'man';

  onStage('Synthesizing narration voice…');
  const titleWav = path.join(workDir, 'title.wav');
  const bodyWav = path.join(workDir, 'body.wav');
  await dubbing.synthesizeVoice(title, { voice, language, outFile: titleWav, cwd: workDir });
  await dubbing.synthesizeVoice(body, { voice, language, outFile: bodyWav, cwd: workDir });
  const tTitle = await audioDuration(titleWav);
  const tBody = await audioDuration(bodyWav);
  const totalDur = +(tTitle + 0.3 + tBody + 0.4).toFixed(2);

  onStage('Drawing Reddit intro card & captions…');
  const cardPng = path.join(workDir, 'reddit-card.png');
  drawRedditCardPng({ subreddit, author, title, upvotes: cfg.upvotes || '14.2k', comments: cfg.comments || '1.8k', theme: cfg.theme || 'dark' }, cardPng);

  const sfxWav = path.join(workDir, 'sfx.wav');
  retention.synthSfxWav([{ t: 0.05, sfx: 'pop' }, { t: tTitle + 0.15, sfx: 'whoosh' }], totalDur, sfxWav);

  const words = estimateWordTimings(body, tTitle + 0.3, tBody);
  const uqPreset = cleanUqPreset({
    title: { on: false },
    subs: { on: true, font: 'Montserrat Black', size: 70, color: '#ffffff', hl: '#ffe600', anim: cfg.subAnim || 'pop', words: 3, pos: 'center', outline: 6 },
  });
  const assFile = path.join(workDir, 'story.ass');
  fs.writeFileSync(assFile, uq.buildRichAss(words, uqPreset, { hc: 1920, y0: 0, camh: 0, both: 1920, top: true, cw: 1080, dy: 0, block: [0, 0, 1080, 0], cam: [0, 0, 1080, 0], bot: [0, 0, 1080, 1920] }));

  onStage('Generating Satisfying background & compositing…');
  const bgFile = await resolveBackground(cfg.bgSource, totalDur, workDir);
  const fontsDir = path.join(DATA, 'shorts', 'fonts');
  const relFonts = path.relative(workDir, fontsDir);
  const fontsArg = relFonts && !path.isAbsolute(relFonts) && !relFonts.includes(':')
    ? relFonts.replace(/\\/g, '/')
    : fontsDir.replace(/\\/g, '/').replace(/:/g, '\\:');

  const outMp4 = path.join(workDir, 'video.mp4');
  const g = [
    `[0:v]fps=30,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,eq=brightness=-0.06,setsar=1[bg]`,
    `[1:v]format=rgba,fade=in:st=0:d=0.18:alpha=1,fade=out:st=${Math.max(0.2, tTitle - 0.12).toFixed(2)}:d=0.18:alpha=1[card]`,
    `[bg][card]overlay=(W-w)/2:(H-h)/2:enable='between(t,0,${(tTitle + 0.15).toFixed(2)})',ass='story.ass':fontsdir='${fontsArg}',format=yuv420p[vout]`,
    `[2:a]aformat=sample_rates=48000:channel_layouts=stereo[at]`,
    `anullsrc=r=48000:cl=stereo:d=0.30,aformat=sample_rates=48000:channel_layouts=stereo[agap]`,
    `[3:a]aformat=sample_rates=48000:channel_layouts=stereo[ab]`,
    `[at][agap][ab]concat=n=3:v=0:a=1,loudnorm=I=-14:TP=-1.5:LRA=11[avoice]`,
    `[4:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=0.35[asfx]`,
    `[avoice][asfx]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[aout]`,
  ].join(';');

  await run('ffmpeg', [
    '-y', '-hide_banner',
    '-stream_loop', '-1', '-t', String(totalDur), '-i', bgFile,
    '-loop', '1', '-framerate', '30', '-t', String(tTitle + 0.25), '-i', cardPng,
    '-i', titleWav, '-i', bodyWav, '-i', sfxWav,
    '-filter_complex', g,
    '-map', '[vout]', '-map', '[aout]', '-t', String(totalDur),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', outMp4,
  ], { cwd: workDir });

  return { file: outMp4, duration: totalDur };
}

// ---------- 2. Fake Text Chat Video Pipeline ----------
export async function renderFakeTextChat(cfg, workDir, onStage = () => {}) {
  const theme = ['imessage', 'whatsapp', 'discord'].includes(cfg.theme) ? cfg.theme : 'imessage';
  const contactName = String(cfg.contactName || 'Alex').trim().slice(0, 32) || 'Alex';
  const messages = (Array.isArray(cfg.messages) ? cfg.messages : [])
    .map((m) => ({ side: m.side === 'right' ? 'right' : 'left', text: String(m.text || '').trim().slice(0, 180) }))
    .filter((m) => m.text)
    .slice(0, 20);
  if (messages.length < 2) throw fail('Add at least 2 chat messages.');

  const language = /^[a-z]{2}$/.test(cfg.language || '') ? cfg.language : 'en';
  const leftVoice = cfg.leftVoice || 'woman';
  const rightVoice = cfg.rightVoice || 'man';

  onStage('Synthesizing dual-voice chat messages…');
  const timeline = []; // [{ png, dur, wav, sfx }]
  const shown = [];
  let cursor = 0;
  const sfxEvents = [];

  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    // Brief typing indicator before incoming ('left') messages after the first
    if (m.side === 'left' && i > 0) {
      const tpPng = path.join(workDir, `chat-tp-${i}.png`);
      drawChatFramePng({ theme, contactName, messages: shown, typingSide: 'left' }, tpPng);
      timeline.push({ png: tpPng, dur: 0.55, wav: null });
      cursor += 0.55;
    }
    const wav = path.join(workDir, `chat-m-${i}.wav`);
    await dubbing.synthesizeVoice(m.text, { voice: m.side === 'right' ? rightVoice : leftVoice, language, outFile: wav, cwd: workDir });
    const d = +(await audioDuration(wav) + 0.25).toFixed(3);
    shown.push(m);
    const png = path.join(workDir, `chat-m-${i}.png`);
    drawChatFramePng({ theme, contactName, messages: shown, typingSide: null }, png);
    sfxEvents.push({ t: cursor + 0.02, sfx: m.side === 'right' ? 'pop' : 'ding' });
    timeline.push({ png, dur: d, wav });
    cursor += d;
  }

  const totalDur = +(cursor + 0.5).toFixed(2);
  onStage('Generating Satisfying background & compositing phone chat…');
  const bgFile = await resolveBackground(cfg.bgSource, totalDur, workDir);
  const sfxWav = path.join(workDir, 'chat-sfx.wav');
  retention.synthSfxWav(sfxEvents, totalDur, sfxWav);

  // Build slideshow of chat PNGs with concat demuxer + synced audio concat
  const listTxt = path.join(workDir, 'frames.txt');
  const listBody = timeline.map((step) => `file '${path.basename(step.png)}'\nduration ${step.dur.toFixed(3)}`).join('\n')
    + `\nfile '${path.basename(timeline.at(-1).png)}'\nduration 0.500\n`;
  fs.writeFileSync(listTxt, listBody);

  // Build audio track by concatenating each message WAV (or silence for typing steps)
  const aInputs = [];
  const aGraph = [];
  timeline.forEach((step, idx) => {
    if (step.wav) {
      const inIdx = aInputs.length / 2;
      aInputs.push('-i', step.wav);
      aGraph.push(`[${inIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_dur=${step.dur.toFixed(3)},atrim=0:${step.dur.toFixed(3)},asetpts=PTS-STARTPTS[ca${idx}]`);
    } else {
      aGraph.push(`anullsrc=r=48000:cl=stereo:d=${step.dur.toFixed(3)},aformat=sample_rates=48000:channel_layouts=stereo[ca${idx}]`);
    }
  });
  const sfxIdx = aInputs.length / 2;
  aInputs.push('-i', sfxWav);
  const concatVoices = timeline.map((_, i) => `[ca${i}]`).join('');
  aGraph.push(`${concatVoices}concat=n=${timeline.length}:v=0:a=1,loudnorm=I=-14:TP=-1.5:LRA=11[voices]`);
  aGraph.push(`[${sfxIdx}:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=0.45[csfx]`);
  aGraph.push('[voices][csfx]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[aout]');
  const mergedAudio = path.join(workDir, 'chat-audio.wav');
  await run('ffmpeg', ['-y', '-hide_banner', ...aInputs, '-filter_complex', aGraph.join(';'), '-map', '[aout]', mergedAudio], { cwd: workDir });

  // Composite animated chat phone card cleanly over Satisfying background
  const outMp4 = path.join(workDir, 'video.mp4');
  await run('ffmpeg', [
    '-y', '-hide_banner',
    '-stream_loop', '-1', '-t', String(totalDur), '-i', bgFile,
    '-f', 'concat', '-safe', '0', '-i', listTxt,
    '-i', mergedAudio,
    '-filter_complex', '[0:v]fps=30,scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,eq=brightness=-0.1,setsar=1[bg];[1:v]fps=30,scale=940:-1,format=rgba[chat];[bg][chat]overlay=(W-w)/2:140:shortest=1,format=yuv420p[vout]',
    '-map', '[vout]', '-map', '2:a', '-t', String(totalDur),
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart', outMp4,
  ], { cwd: workDir });

  return { file: outMp4, duration: totalDur };
}

// ---------- Async Queue for Format Renders ----------
let queue = Promise.resolve();

export function createFormatJob(body = {}) {
  const kind = body.kind === 'chat' ? 'chat' : 'reddit';
  const id = `fmt_${crypto.randomBytes(5).toString('hex')}`;
  const workDir = dir(id);
  fs.mkdirSync(workDir, { recursive: true });
  const name = kind === 'chat'
    ? `Chat with ${String(body.contactName || 'Alex').slice(0, 40)}`
    : String(body.title || 'Reddit Story').slice(0, 80);

  const item = {
    id, kind, name, status: 'queued', stage: 'Queued…', error: '', duration: 0,
    theme: body.theme || (kind === 'chat' ? 'imessage' : 'dark'),
    createdAt: Date.now(),
  };
  writeItem(item);

  queue = queue.then(async () => {
    try {
      update(id, { status: 'working', stage: 'Starting render…' });
      const res = kind === 'chat'
        ? await renderFakeTextChat(body, workDir, (stage) => update(id, { stage }))
        : await renderRedditStory(body, workDir, (stage) => update(id, { stage }));
      update(id, { status: 'done', stage: '', duration: res.duration, error: '' });
    } catch (e) {
      try { update(id, { status: 'error', stage: '', error: e.message || 'Render failed.' }); } catch { /* deleted */ }
    }
  });
  return item;
}

export async function sendToPosts(id) {
  const it = readItem(id);
  if (it.status !== 'done') throw fail('Wait until the video finishes rendering.');
  return autopost.fromFile(videoPath(id), { name: it.name, ai: true });
}
