// Vexel Script Lab: Viral Video Deconstructor (Sandcastles/OutlierKit), Interactive Script Coach & WPM Timer (ViralMint),
// Hook Grader (1-10 + 3 rewrites), and One-Click YouTube Upload Kit (validated chapters, .srt, titles, pinned comment).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { ask } from './ai.js';
import { scoreTitle } from './titleScore.js';
import { run } from './ffmpeg.js';

async function fetchOembed(url) {
  const r = await fetch(`https://www.youtube.com/oembed?${new URLSearchParams({ url, format: 'json' })}`, { signal: AbortSignal.timeout(12000) });
  return r.ok ? r.json() : null;
}

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

const WEAK_OPENERS = [
  /^hey\s+(guys|everyone|everybody|there|youtube)\b/i,
  /^welcome\s+back\s+to\s+(my|the|our)\s+channel/i,
  /^in\s+today'?s\s+video/i,
  /^what'?s\s+up\s+(guys|everyone)/i,
  /^before\s+we\s+(start|begin|get\s+into)/i,
  /^so\s+today\s+(i|we)\s+(want|are\s+going)\s+to/i,
];

const SLOP_PHRASES = [
  'in today\'s fast-paced world', 'dive deep', 'unlock the secrets', 'game-changer',
  'delve into', 'without further ado', 'let\'s explore', 'revolutionize', 'unleash the power',
];

// ---------- 1. Real-Time Script Pacing & Retention Linter ----------
export function analyzeScriptPacing(script = '', { targetSeconds = 60, wpm = 155 } = {}) {
  const clean = String(script || '').replace(/\r/g, '').trim();
  const speed = Math.max(100, Math.min(220, Number(wpm) || 155));
  const target = Math.max(10, Math.min(3600, Number(targetSeconds) || 60));
  const words = clean ? clean.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const estSeconds = Math.round((wordCount / speed) * 60);
  const targetWords = Math.round((target / 60) * speed);
  const deltaSec = estSeconds - target;

  const sentences = clean.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
  const avgSentenceWords = sentences.length ? +(wordCount / sentences.length).toFixed(1) : 0;
  const firstSentence = sentences[0] || '';
  const hookWords = words.slice(0, 12).join(' ');

  const issues = [];
  const wins = [];
  let score = 92;

  if (!wordCount) {
    return { wordCount: 0, estSeconds: 0, targetSeconds: target, targetWords, deltaSec: -target, avgSentenceWords: 0, score: 0, issues: ['Write or paste a script to measure pacing and retention beats.'], wins: [], slopFound: [] };
  }

  if (WEAK_OPENERS.some((rx) => rx.test(firstSentence))) {
    score -= 22;
    issues.push('Weak greeting opener detected — cut "Hey guys / Welcome back" and open immediately on tension or curiosity within the first 3 seconds.');
  } else if (firstSentence.split(/\s+/).length <= 16) {
    wins.push('Tight opening sentence delivers the hook within the first ~3–5 seconds.');
  } else {
    score -= 10;
    issues.push(`Opening sentence is ${firstSentence.split(/\s+/).length} words — tighten under 14 words for an instant scroll-stop.`);
  }

  if (avgSentenceWords > 20) {
    score -= 14;
    issues.push(`Average sentence length is ${avgSentenceWords} words — shorten to 8–15 words so spoken delivery stays punchy.`);
  } else if (avgSentenceWords >= 6) {
    wins.push(`Crisp spoken cadence (${avgSentenceWords} words/sentence).`);
  }

  // Check for dense stretches without a re-hook / question / shift / number
  const paragraphs = clean.split(/\n{2,}/).filter(Boolean);
  const longBlocks = paragraphs.filter((p) => p.split(/\s+/).length > 75 && !/[?!]/.test(p));
  if (longBlocks.length) {
    score -= Math.min(18, longBlocks.length * 8);
    issues.push(`${longBlocks.length} dense block(s) exceed 75 words without a question or pattern-interrupt beat — plant a re-hook or micro-payoff.`);
  }

  const lower = clean.toLowerCase();
  const slopFound = SLOP_PHRASES.filter((p) => lower.includes(p));
  if (slopFound.length) {
    score -= Math.min(20, slopFound.length * 8);
    issues.push(`AI cliché(s) detected: ${slopFound.map((s) => `"${s}"`).join(', ')} — replace with concrete human phrasing.`);
  } else {
    wins.push('Zero AI-slop clichés detected.');
  }

  const tol = Math.max(8, target * 0.18);
  if (Math.abs(deltaSec) > tol) {
    score -= 10;
    issues.push(deltaSec > 0 ? `Runs ~${deltaSec}s over your ${target}s budget (cut ~${Math.max(1, wordCount - targetWords)} words).` : `Runs ~${Math.abs(deltaSec)}s under your ${target}s target (add ~${Math.max(1, targetWords - wordCount)} words).`);
  } else {
    wins.push(`Right on target for your ${target}s runtime (${estSeconds}s at ${speed} WPM).`);
  }

  return {
    wordCount,
    sentenceCount: sentences.length,
    estSeconds,
    targetSeconds: target,
    targetWords,
    deltaSec,
    avgSentenceWords,
    hookPreview: hookWords,
    score: Math.max(10, Math.min(100, Math.round(score))),
    issues,
    wins,
    slopFound,
  };
}

// ---------- 2. Subtitle Fetcher for Viral Deconstructor ----------
function cleanVtt(vtt) {
  const lines = String(vtt || '').replace(/\r/g, '').split('\n');
  const out = [];
  let prev = '';
  for (const raw of lines) {
    const l = raw.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
    if (!l || l === 'WEBVTT' || /^\d+$/.test(l) || /-->/.test(l) || /^(Kind|Language):/i.test(l)) continue;
    if (l !== prev) { out.push(l); prev = l; }
  }
  return out.join(' ').replace(/\s+/g, ' ').trim();
}

async function fetchUrlTranscript(url) {
  const cleanUrl = String(url || '').trim();
  if (!/^https?:\/\/([\w-]+\.)?(youtube\.com|youtu\.be|tiktok\.com|instagram\.com)\//i.test(cleanUrl)) {
    throw fail('Only YouTube, TikTok, or Instagram URLs are supported for auto-fetch.');
  }
  const meta = /youtu/i.test(cleanUrl) ? await fetchOembed(cleanUrl).catch(() => null) : null;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vexel-decon-'));
  try {
    await run('yt-dlp', [
      '--skip-download', '--no-playlist', '--write-auto-sub', '--write-sub',
      '--sub-format', 'vtt', '--sub-langs', 'en.*,en,ru,es,fr,de',
      '-o', path.join(dir, 'vid.%(ext)s'), cleanUrl,
    ], { cwd: dir }).catch(() => null);
    const vttFile = fs.readdirSync(dir).find((f) => f.endsWith('.vtt'));
    const transcript = vttFile ? cleanVtt(fs.readFileSync(path.join(dir, vttFile), 'utf8')) : '';
    return { title: meta?.title || '', author: meta?.author_name || '', transcript };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const DeconstructSchema = z.object({
  hookType: z.string(),
  hookLine: z.string(),
  hookScore: z.number(),
  psychologicalDrivers: z.array(z.string()),
  pacingSummary: z.string(),
  beats: z.array(z.object({
    label: z.string(),
    timing: z.string(),
    purpose: z.string(),
    technique: z.string(),
  })),
  reusableBlueprint: z.string(),
  remixedScript: z.string(),
});

export async function deconstructVideo({ url = '', transcript = '', title = '', niche = '' }) {
  let text = String(transcript || '').trim();
  let resolvedTitle = String(title || '').trim();
  let author = '';

  if (url && !text) {
    const fetched = await fetchUrlTranscript(url);
    text = fetched.transcript;
    if (!resolvedTitle) resolvedTitle = fetched.title;
    author = fetched.author;
  }
  if (!text && !resolvedTitle) throw fail('Paste a YouTube/TikTok URL or a video transcript to deconstruct.');

  const sample = text || `Video title only (no captions found): ${resolvedTitle}`;
  const pacing = analyzeScriptPacing(text || resolvedTitle, { targetSeconds: 60 });

  try {
    const r = await ask({
      role: 'deconstructor',
      schema: DeconstructSchema,
      task: `Forensically deconstruct why this viral video works and convert its retention architecture into a reusable template${niche ? ` plus an original remixed script for the creator's topic: ${JSON.stringify(niche)}` : ''}.
- hookType: exact hook archetype name (e.g. "Contrarian Shock", "Stakes-First Open Loop", "Specific Number Reveal").
- hookLine: the exact opening hook sentence from the transcript (or reconstructed from title).
- hookScore: honest 1-10 scroll-stop rating.
- psychologicalDrivers: 3-5 concrete emotional/cognitive triggers used (e.g. "Loss aversion", "Unfinished loop", "Status contrast").
- pacingSummary: 1-2 concrete sentences on sentence rhythm, beat transitions, and payoff placement.
- beats: 4-6 sequential structural beats with label, approximate timing (e.g. "0:00–0:04"), purpose, and technique.
- reusableBlueprint: fill-in-the-blank structural skeleton with [BRACKETS] any creator can adapt cleanly.
- remixedScript: a completely fresh, high-retention spoken script applying the same structure${niche ? ` specifically for ${JSON.stringify(niche)}` : ' for a fresh example topic'}. Never copy lines verbatim.`,
    }, { title: resolvedTitle, author, wordCount: pacing.wordCount, transcript: sample.slice(0, 6500) }, { strong: true });

    return {
      title: resolvedTitle || 'Deconstructed Video',
      author,
      wordCount: pacing.wordCount,
      estSeconds: pacing.estSeconds,
      ...r,
      hookScore: Math.max(1, Math.min(10, Number(r.hookScore) || 7)),
    };
  } catch {
    const first = (text || resolvedTitle).split(/(?<=[.!?])\s+/)[0] || resolvedTitle;
    return {
      title: resolvedTitle || 'Deconstructed Video',
      author,
      wordCount: pacing.wordCount,
      estSeconds: pacing.estSeconds,
      hookType: 'Curiosity Open Loop',
      hookLine: first.slice(0, 140),
      hookScore: 7,
      psychologicalDrivers: ['Curiosity gap', 'Fast stakes setup', 'Payoff anticipation'],
      pacingSummary: `Estimated ${pacing.estSeconds}s runtime (${pacing.wordCount} words, ${pacing.avgSentenceWords} words/sentence).`,
      beats: [
        { label: '0-3s Hook', timing: '0:00–0:03', purpose: 'Interrupt scroll with immediate stakes', technique: 'Short declarative claim' },
        { label: 'Context Setup', timing: '0:03–0:15', purpose: 'Establish the conflict quickly', technique: 'Concrete numbers & contrast' },
        { label: 'Escalation / Re-Hook', timing: '0:15–0:40', purpose: 'Deepen tension before viewers drop', technique: 'Mid-video twist or proof' },
        { label: 'Payoff & Loop', timing: '0:40–0:60', purpose: 'Deliver answer & spark comments', technique: 'Crisp resolution + question' },
      ],
      reusableBlueprint: '[0-3s SHOCK HOOK] -> [WHY COMMON ADVICE FAILS] -> [SPECIFIC PROOF / EXAMPLE] -> [SURPRISING TWIST] -> [1-LINE PAYOFF]',
      remixedScript: niche
        ? `Almost everyone gets ${niche} completely wrong.\n\nMost people spend weeks copying outdated templates, while top creators focus on one overlooked leverage point.\n\nHere is what actually flips the switch: test one bold angle, cut the first 10 seconds of fluff, and plant a curiosity loop every 15 seconds.\n\nTry this on your very next upload and watch your first-30-second graph jump.`
        : 'Add an AI key in Settings for custom niche script remixing, or edit this blueprint directly in Script Coach.',
    };
  }
}

// ---------- 3. Interactive Hook Grader & 3-Angle Rewriter ----------
const HookGradeSchema = z.object({
  score: z.number(),
  verdict: z.string(),
  weaknesses: z.array(z.string()),
  rewrites: z.array(z.object({
    framework: z.string(),
    hook: z.string(),
    why: z.string(),
  })),
});

export async function gradeAndRewriteHook({ hook = '', topic = '', duration = 60 }) {
  const cleanHook = String(hook || '').trim();
  if (!cleanHook) throw fail('Enter your opening hook (first 1–2 sentences) to grade.');
  try {
    const r = await ask({
      role: 'scriptCoach',
      schema: HookGradeSchema,
      task: `Grade this 0-5 second opening video hook for a ~${duration}s video${topic ? ` about ${JSON.stringify(topic)}` : ''}.
- score: brutally honest 1-10 scroll-stop rating.
- verdict: 1 sharp sentence on whether viewers will keep watching past second 3.
- weaknesses: 1-3 exact reasons viewers might swipe away.
- rewrites: 3 dramatically stronger opening hooks (each 1-2 crisp spoken sentences, <=22 words) using 3 distinct frameworks: (1) Contrarian Shock, (2) Curiosity Gap, (3) Stakes-First Micro-Story.`,
    }, cleanHook, { strong: true });
    return { ...r, score: Math.max(1, Math.min(10, Number(r.score) || 6)) };
  } catch {
    const weak = WEAK_OPENERS.some((rx) => rx.test(cleanHook));
    const wc = cleanHook.split(/\s+/).filter(Boolean).length;
    const score = weak ? 3 : wc > 24 ? 5 : 7;
    const t = topic || cleanHook.slice(0, 40);
    return {
      score,
      verdict: weak ? 'Opening starts with a greeting that triggers instant swipe-aways.' : 'Decent direction, but sharpening specificity and tension in the first 6 words will lift retention.',
      weaknesses: [
        ...(weak ? ['Starts with a low-retention greeting instead of stakes.'] : []),
        ...(wc > 20 ? [`Too wordy (${wc} words) for a 3-second scroll-stop.`] : ['Needs a sharper open loop or specific number.']),
      ],
      rewrites: [
        { framework: 'Contrarian Shock', hook: `Everything you were told about ${t} is backwards — here is the proof.`, why: 'Immediate pattern interrupt against consensus belief.' },
        { framework: 'Curiosity Gap', hook: `One tiny tweak to ${t} tripled results overnight — and nobody notices it.`, why: 'Forces viewers to wait for the hidden mechanism.' },
        { framework: 'Stakes-First', hook: `I almost threw away 30 days of work on ${t} until this happened.`, why: 'Drops viewers straight into peak emotional stakes.' },
      ],
    };
  }
}

// ---------- 4. One-Click YouTube Upload Kit (Validated Chapters + .srt + Packaging) ----------
export function formatChapterTime(sec) {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0
    ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
    : `${m}:${String(r).padStart(2, '0')}`;
}

export function formatSrtTime(sec) {
  const msTotal = Math.max(0, Math.round(sec * 1000));
  const h = Math.floor(msTotal / 3600000);
  const m = Math.floor((msTotal % 3600000) / 60000);
  const s = Math.floor((msTotal % 60000) / 1000);
  const ms = msTotal % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

/**
 * Generates clean, YouTube-Studio-ready .srt captions from any spoken script & total duration.
 */
export function buildSrtFromScript(text = '', totalSeconds = 60) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  if (!words.length) return '';
  const chunks = [];
  for (let i = 0; i < words.length; i += 7) chunks.push(words.slice(i, i + 7).join(' '));
  const dur = Math.max(chunks.length * 1.2, Number(totalSeconds) || Math.round((words.length / 155) * 60));
  const step = dur / chunks.length;
  return chunks.map((line, i) => {
    const start = i * step;
    const end = Math.min(dur, (i + 1) * step - 0.05);
    return `${i + 1}\n${formatSrtTime(start)} --> ${formatSrtTime(Math.max(start + 0.3, end))}\n${line}\n`;
  }).join('\n');
}

/**
 * Validates and normalizes YouTube chapters against YouTube's official rendering rules:
 * - First chapter MUST start at 0:00
 * - Minimum 3 chapters, strictly ascending, each >=10s apart
 */
export function validateChapters(chapters = [], totalSeconds = 180) {
  const clean = (chapters || [])
    .map((c) => ({ seconds: Math.max(0, Math.round(Number(c.seconds) || 0)), label: String(c.label || '').trim().slice(0, 80) }))
    .filter((c) => c.label)
    .sort((a, b) => a.seconds - b.seconds);

  const out = [];
  if (!clean.length || clean[0].seconds !== 0) {
    out.push({ seconds: 0, time: '0:00', label: clean[0]?.label || 'Hook & Intro' });
  }
  for (const c of clean) {
    const prev = out.at(-1);
    if (!prev) out.push({ seconds: 0, time: '0:00', label: c.label });
    else if (c.seconds - prev.seconds >= 10 && c.seconds < Math.max(30, totalSeconds)) {
      out.push({ seconds: c.seconds, time: formatChapterTime(c.seconds), label: c.label });
    }
  }
  // Ensure at least 3 valid chapters when video >= 35s
  if (out.length < 3 && totalSeconds >= 35) {
    const step = Math.max(12, Math.floor(totalSeconds / 3));
    return [
      { seconds: 0, time: '0:00', label: out[0]?.label || 'Hook & Setup' },
      { seconds: step, time: formatChapterTime(step), label: 'Core Breakdown' },
      { seconds: step * 2, time: formatChapterTime(step * 2), label: 'Key Takeaway & Next Step' },
    ];
  }
  return out;
}

const UploadKitSchema = z.object({
  titles: z.array(z.string()),
  description: z.string(),
  hashtags: z.array(z.string()),
  tags: z.array(z.string()),
  chapters: z.array(z.object({ seconds: z.number(), label: z.string() })),
  pinnedComment: z.string(),
  thumbnailText: z.string(),
  thumbnailConcept: z.string(),
});

export async function buildUploadKit({ title = '', script = '', durationSeconds = 0, niche = '' }) {
  const text = String(script || '').trim();
  const baseTitle = String(title || '').trim();
  if (!text && !baseTitle) throw fail('Provide a script, transcript, or topic title to build the Upload Kit.');
  const pacing = analyzeScriptPacing(text || baseTitle, { targetSeconds: durationSeconds || 60 });
  const dur = Math.max(15, Number(durationSeconds) || pacing.estSeconds || 60);
  const srt = buildSrtFromScript(text || baseTitle, dur);

  let data;
  try {
    data = await ask({
      role: 'copywriter',
      schema: UploadKitSchema,
      task: `Compile a complete, ready-to-paste YouTube Upload Kit for a ~${dur}s video${niche ? ` in the ${JSON.stringify(niche)} niche` : ''}.
- titles: 5 ranked high-CTR titles (<64 chars each, distinct angles, no clickbait lies).
- description: SEO-optimized description with an irresistible 2-line opening above the fold + concise summary (do NOT paste timestamps inside description — chapters are separate).
- hashtags: 3 clean hashtags without spaces.
- tags: 15-20 YouTube tags ordered specific -> broad, total under 450 chars, no # prefix.
- chapters: 3-6 YouTube chapters with integer seconds starting at 0 and spaced >=10s apart (matching the ${dur}s duration).
- pinnedComment: 1 natural engagement-driving question to pin under the video.
- thumbnailText: 1-4 punchy words that complement (never repeat) the #1 title.
- thumbnailConcept: 1 crisp sentence describing the ideal high-CTR frame/composition.`,
    }, { workingTitle: baseTitle, durationSeconds: dur, script: text.slice(0, 6000) }, { strong: true });
  } catch {
    const cleanTopic = baseTitle || text.split(/\s+/).slice(0, 8).join(' ');
    data = {
      titles: [
        cleanTopic.slice(0, 62),
        `Why ${cleanTopic.slice(0, 48)} Changes Everything`,
        `The Real Truth About ${cleanTopic.slice(0, 40)}`,
        `I Tested ${cleanTopic.slice(0, 44)} (Results)`,
        `Stop Making This ${cleanTopic.slice(0, 38)} Mistake`,
      ],
      description: `${cleanTopic} — here is the complete breakdown without the fluff.\n\nWatch until the end for the single biggest takeaway, and drop your thoughts in the comments below.`,
      hashtags: ['#youtube', '#creators', '#viral'],
      tags: [cleanTopic.toLowerCase(), ...(niche ? [niche.toLowerCase()] : []), 'tutorial', 'breakdown', 'strategy', 'tips', 'guide'],
      chapters: [
        { seconds: 0, label: 'Hook & Setup' },
        { seconds: Math.max(10, Math.round(dur * 0.35)), label: 'Core Breakdown' },
        { seconds: Math.max(22, Math.round(dur * 0.72)), label: 'Payoff & Key Takeaway' },
      ],
      pinnedComment: 'Which part surprised you most? Let me know below — I reply to every comment in the first hour!',
      thumbnailText: 'REAL PROOF',
      thumbnailConcept: 'Single bold focal subject with clean dark-obsidian background separation and dramatic emerald rim lighting.',
    };
  }

  // Score titles & enforce 500-char YouTube tag limit + validated chapters
  const scoredTitles = (data.titles || []).slice(0, 6).map((t) => {
    const s = scoreTitle(t);
    return { title: String(t).trim().slice(0, 95), score: s.overall, chars: String(t).trim().length };
  }).sort((a, b) => b.score - a.score);

  const tags = [];
  let tagChars = 0;
  for (const raw of (data.tags || [])) {
    const tag = String(raw || '').replace(/^#+/, '').trim();
    if (!tag || tags.includes(tag)) continue;
    if (tagChars + tag.length + 1 > 490) break;
    tags.push(tag);
    tagChars += tag.length + 1;
  }

  const chapters = validateChapters(data.chapters, dur);
  const chaptersBlock = chapters.map((c) => `${c.time} ${c.label}`).join('\n');
  const fullDescription = `${String(data.description || '').trim()}\n\nChapters:\n${chaptersBlock}\n\n${(data.hashtags || []).map((h) => (String(h).startsWith('#') ? h : `#${h}`)).slice(0, 5).join(' ')}`.trim();

  return {
    durationSeconds: dur,
    titles: scoredTitles,
    description: fullDescription,
    chapters,
    chaptersValid: chapters.length >= 3 && chapters[0].seconds === 0,
    tags,
    tagChars,
    pinnedComment: String(data.pinnedComment || '').trim(),
    thumbnailText: String(data.thumbnailText || '').trim().slice(0, 40),
    thumbnailConcept: String(data.thumbnailConcept || '').trim(),
    srt,
  };
}
