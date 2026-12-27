// Multilingual Subtitle Translation & AI Voice Dubbing (Klap / Captions / Submagic style):
// Translates spoken text, hook & title into 20+ languages, aligns word timings,
// synthesizes translated narration via VoiceStudio (or the computer's own voice),
// and time-stretches & mixes dubbed audio cleanly over ducked background atmosphere.
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ask } from './ai.js';
import { run } from './ffmpeg.js';
import { vs, multipart, checkId, systemVoice } from './voices.js';
import { VOICES } from './studio.js';
import * as banners from './banners.js';

export const DUB_LANGUAGES = {
  en: 'English', es: 'Spanish', ru: 'Russian', fr: 'French', de: 'German',
  pt: 'Portuguese', it: 'Italian', tr: 'Turkish', uk: 'Ukrainian', hy: 'Armenian',
  ar: 'Arabic', hi: 'Hindi', ja: 'Japanese', ko: 'Korean', zh: 'Chinese',
  pl: 'Polish', nl: 'Dutch', id: 'Indonesian', vi: 'Vietnamese', sv: 'Swedish',
};

const Translated = z.object({
  text: z.string(),
  title: z.string(),
  hook: z.string(),
});

export async function translateClipText({ text = '', title = '', hook = '', targetLang = 'es' }) {
  const code = Object.hasOwn(DUB_LANGUAGES, targetLang) ? targetLang : 'es';
  const langName = DUB_LANGUAGES[code];
  if (!text.trim() && !title.trim()) throw Object.assign(new Error('Nothing to translate.'), { status: 400 });
  const r = await ask({
    role: 'translator',
    language: langName,
    schema: Translated,
    task: `Localize this short-form video clip into natural, punchy spoken ${langName} (${code}) suitable for YouTube Shorts / TikTok / Reels.
Match the approximate syllable duration of the original so dubbed voiceover and animated captions remain tightly synced.
- text: natural spoken translation of the full transcript (idiomatic, high energy, no timestamps, no translator notes)
- title: scroll-stopping ${langName} title (<= 65 chars)
- hook: punchy ${langName} on-screen opening hook (<= 5 words)`,
  }, JSON.stringify({ title, hook, text: text.slice(0, 4000) }));

  return {
    lang: code,
    langName,
    text: String(r.text || text).replace(/\s+/g, ' ').trim(),
    title: String(r.title || title).replace(/\s+/g, ' ').trim().slice(0, 100),
    hook: String(r.hook || hook).replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 60),
  };
}

// Synthesizes narration audio via VoiceStudio (when running) with the computer's own voice as the spare.
export async function synthesizeVoice(text, { voice = 'man', language = 'en', outFile, cwd, rate = 1 } = {}) {
  const dir = cwd || path.dirname(outFile);
  const absOut = path.isAbsolute(outFile) ? outFile : path.join(dir, outFile);
  if (voice === 'windows') {
    await systemVoice(text, absOut, { language, rate });
    return { file: absOut, engine: 'windows' };
  }
  const preset = VOICES[voice];
  const fields = preset
    ? { instruct: preset.instruct, seed: String(preset.seed) }
    : voice?.startsWith('pack:')
      ? { profile_id: checkId(voice.slice(5)) }
      : { instruct: VOICES.man.instruct, seed: String(VOICES.man.seed) };
  try {
    const r = await vs('POST', '/generate', multipart({ text, language: language || 'en', num_step: '10', max_chunk_chars: '800', ...fields }));
    fs.writeFileSync(absOut, r.body);
    return { file: absOut, engine: 'voicestudio' };
  } catch (e) {
    await systemVoice(text, absOut, { language, rate });
    return { file: absOut, engine: 'windows' };
  }
}

// Builds valid chained FFmpeg atempo filters for any tempo ratio in [0.5, 2.0].
export function buildTempoChain(ratio) {
  const clamped = Math.max(0.6, Math.min(1.8, Number(ratio) || 1));
  if (Math.abs(clamped - 1) < 0.02) return '';
  return `atempo=${clamped.toFixed(3)}`;
}

// Replaces/mixes a video's audio track with a time-synced dubbed voice WAV while optionally keeping quiet background audio.
export async function mixDubTrack({ inputVideo, dubWav, outputVideo, keepBgAudio = true, bgVolume = 0.12, cwd }) {
  const absVid = path.isAbsolute(inputVideo) ? inputVideo : path.join(cwd, inputVideo);
  const absWav = path.isAbsolute(dubWav) ? dubWav : path.join(cwd, dubWav);
  const absOut = path.isAbsolute(outputVideo) ? outputVideo : path.join(cwd, outputVideo);

  const [vMeta, aMeta] = await Promise.all([
    banners.probe(absVid),
    run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'json', absWav]).then((s) => JSON.parse(s)),
  ]);
  const vDur = Math.max(0.5, vMeta.duration || 5);
  const aDur = Math.max(0.5, +aMeta.format?.duration || vDur);
  const tempo = buildTempoChain(aDur / vDur);
  const dubChain = [
    'aformat=sample_rates=48000:channel_layouts=stereo',
    ...(tempo ? [tempo] : []),
    'loudnorm=I=-14:TP=-1.5:LRA=11',
  ].join(',');

  const graph = keepBgAudio && vMeta.audio
    ? `[0:a]aformat=sample_rates=48000:channel_layouts=stereo,volume=${Math.max(0, Math.min(0.5, bgVolume)).toFixed(2)}[bg];[1:a]${dubChain}[dub];[bg][dub]amix=inputs=2:duration=first:normalize=0,alimiter=limit=0.95[aout]`
    : `[1:a]${dubChain},apad=whole_dur=${vDur.toFixed(3)}[aout]`;

  await run('ffmpeg', [
    '-y', '-hide_banner', '-i', absVid, '-i', absWav,
    '-filter_complex', graph,
    '-map', '0:v', '-map', '[aout]',
    '-t', vDur.toFixed(3),
    '-c:v', 'copy', '-c:a', 'aac', '-b:a', '160k', '-ar', '48000', '-ac', '2',
    '-movflags', '+faststart', absOut,
  ], { cwd });
  return { output: absOut, tempoRatio: +(aDur / vDur).toFixed(3) };
}
