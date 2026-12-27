// npm run doctor: what is missing on this computer and the command that fixes it. Changes nothing.
import fs from 'node:fs';
import os from 'node:os';
import { DATA } from './paths.js';
import { getSettings } from './settings.js';
import { run, howToInstall } from './ffmpeg.js';
import * as voices from './voices.js';

const PORT = +process.env.PORT || 5173;
let broken = 0;
const good = (text) => console.log(`  OK    ${text}`);
const bad = (text, fix) => { broken++; console.log(`  FIX   ${text}\n        ${fix}`); };
const info = (text) => console.log(`  info  ${text}`);
const out = (cmd, args) => run(cmd, args).catch(() => null);

console.log(`\nVexel check-up: ${os.type()} ${os.release()} (${process.arch}), data in ${DATA}\n`);

const node = process.versions.node;
if (+node.split('.')[0] >= 22) good(`Node.js ${node}`); else bad(`Node.js ${node} is too old`, 'Install version 22 or newer from https://nodejs.org');

const [filters, probe, ytdlp] = await Promise.all([out('ffmpeg', ['-hide_banner', '-filters']), out('ffprobe', ['-version']), out('yt-dlp', ['--version'])]);
const lacks = filters && ['ass', 'drawtext'].filter((f) => !new RegExp(` ${f} `).test(filters));
if (!filters || !probe) bad('FFmpeg is not installed (or not on the PATH)', howToInstall('ffmpeg'));
else if (lacks.length) bad(`This FFmpeg cannot draw subtitles (no ${lacks.join(', ')})`, `Install the full version: ${howToInstall('ffmpeg')}`);
else good('FFmpeg, with subtitles');
if (ytdlp) good(`yt-dlp ${ytdlp.trim()}`); else bad('yt-dlp is not installed (or not on the PATH)', howToInstall('yt-dlp'));
if (process.platform === 'linux' && !(await out('espeak-ng', ['--version']))) info(`No computer voice (optional): ${howToInstall('espeak-ng')}`);

const voice = await voices.status().catch(() => null);
if (voice?.running) good('VoiceStudio (speech-to-text and narrator)'); else info('VoiceStudio is closed: clips with subtitles and narrator voices need it open.');
const s = getSettings();
if (s.openaiApiKey || s.anthropicApiKey) good('An AI key is saved'); else info('No AI key yet: add one in Vexel → Settings → AI.');

try { fs.accessSync(DATA, fs.constants.W_OK); good('The data folder can be written'); } catch { bad(`Vexel may not write in ${DATA}`, 'Give your user the right to write there, or set CLIPNAUT_HOME to another folder'); }
const disk = fs.statfsSync(DATA), free = disk.bavail * disk.bsize / 1e9;
if (free < 5) bad(`Only ${free.toFixed(1)} GB free on the disk`, 'Free some space: videos need about 10 GB'); else good(`${Math.round(free)} GB free on the disk`);
const site = await fetch(`http://localhost:${PORT}/api/settings`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, (e) => (e.cause?.code === 'ECONNREFUSED' || e.cause?.errors ? null : false));
info(site ? `Vexel is running on port ${PORT}` : site === null ? `Vexel is not running (port ${PORT} is free)` : `Another program uses port ${PORT}: close it, or start Vexel with PORT=5180`);

console.log(broken ? `\n${broken} thing(s) to fix.\n` : '\nEverything Vexel needs is here.\n');
process.exit(broken ? 1 : 0);
