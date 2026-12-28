// Where Vexel keeps its data. Earlier versions used other names; those folders are kept wherever they already exist.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Programs in the usual places that a Mac or Linux app start does not look in. ffmpeg-full first: Homebrew's plain ffmpeg cannot draw subtitles.
if (process.platform !== 'win32') {
  process.env.PATH = [...['/opt/homebrew', '/usr/local'].map((d) => `${d}/opt/ffmpeg-full/bin`), process.env.PATH, '/opt/homebrew/bin', '/usr/local/bin', path.join(os.homedir(), '.local', 'bin')].join(':');
}

const inHome = (name) => path.join(os.homedir(), name);
export const DATA = process.env.VEXEL_HOME || process.env.CLIPNAUT_HOME || inHome(['.vidiq-clone', '.clipnaut'].find((d) => fs.existsSync(inHome(d))) || '.vexel');
fs.mkdirSync(DATA, { recursive: true });

// The web address of a hosted Vexel (HOSTING.md), without the last slash; '' on your own computer.
export const PUBLIC = (process.env.VEXEL_PUBLIC_URL || '').replace(/\/+$/, '');

// Vexel's JSON files. A missing or unreadable file gives `fallback`. Files whose loss would wipe the user's work
// (automations, presets) are read strictly by their own module instead, so a damaged file is never saved over.
export const readJson = (file, fallback) => { try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); } catch { return fallback; } };
// Whole or not at all: a crash or power cut never leaves half a file. secret: mode 600 (private on Mac and Linux; on Windows
// it does nothing, and the file is as private as the user's home folder).
export function writeJson(file, x, { space = 2, secret = false } = {}) {
  fs.writeFileSync(`${file}.tmp`, JSON.stringify(x, null, space), secret ? { mode: 0o600 } : undefined);
  fs.renameSync(`${file}.tmp`, file);
}
