import { renders, nvencArgs } from './renderQueue.js';
import { AsyncLocalStorage } from 'node:async_hooks';
import { spawn, execFile } from 'node:child_process';
import { getSettings } from './settings.js';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// The command that installs a missing program on this system.
const PACKAGES = { win32: { ffmpeg: 'Gyan.FFmpeg', 'yt-dlp': 'yt-dlp.yt-dlp' }, darwin: { ffmpeg: 'ffmpeg-full', 'yt-dlp': 'yt-dlp' }, linux: { ffmpeg: 'ffmpeg', 'espeak-ng': 'espeak-ng' } };
export function howToInstall(cmd, os = process.platform) {
  const name = cmd === 'ffprobe' ? 'ffmpeg' : cmd, pkg = (PACKAGES[os] || PACKAGES.linux)[name];
  if (pkg) return `${os === 'win32' ? 'winget install' : os === 'darwin' ? 'brew install' : 'sudo apt install'} ${pkg}`;
  // Linux packages of yt-dlp are too old for YouTube.
  return name === 'yt-dlp' ? 'mkdir -p ~/.local/bin && curl -fL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o ~/.local/bin/yt-dlp && chmod +x ~/.local/bin/yt-dlp' : '';
}

// The stop signal of the video being made (shorts.js): Stop kills every program it started.
export const jobSignal = new AsyncLocalStorage();
export const checkStop = () => jobSignal.getStore()?.throwIfAborted();

// On Windows yt-dlp.exe is a shell around a second yt-dlp.exe that does the download: killing only the first leaves it running.
const killTree = (p, done) => (process.platform === 'win32' ? execFile('taskkill', ['/PID', String(p.pid), '/T', '/F'], { windowsHide: true }, () => { p.kill(); done(); }) : (p.kill(), done()));

function runOnce(cmd, args, { cwd, log } = {}) {
  return new Promise((resolve, reject) => {
    const signal = jobSignal.getStore();
    signal?.throwIfAborted();
    const p = spawn(cmd, args, { cwd, windowsHide: true });
    const stop = () => p.pid && killTree(p, () => reject(signal.reason)); // only once it is dead: its files can be deleted then
    signal?.addEventListener('abort', stop, { once: true });
    p.on('close', () => signal?.removeEventListener('abort', stop));
    let out = '', err = '';
    p.stdout.on('data', (c) => (out += c));
    p.stderr.on('data', (c) => { err = log ? err + c : (err + c).slice(-4000); });
    p.on('error', (e) => reject(e.code === 'ENOENT' ? fail(`${cmd} is not installed. ${howToInstall(cmd) ? `Run: ${howToInstall(cmd)}` : 'Install it'}, then restart Vexel.`, 500) : e));
    const tip = cmd === 'yt-dlp' ? ' If it worked before, updating yt-dlp often fixes this: Home → Update yt-dlp.' : '';
    p.on('close', (code) => (signal?.aborted ? reject(signal.reason) : code === 0 ? resolve(log ? out + err : out) : reject(fail(`${cmd} failed: ${err.trim().split('\n').slice(-3).join(' ')}${tip}`, 500))));
  });
}

const onYouTube = (cmd, args) => cmd === 'yt-dlp' && Array.isArray(args) && args.some((a) => /youtube\.com|youtu\.be/i.test(String(a || '')));
const wantsYtCookies = (cmd, args) => {
  if (!onYouTube(cmd, args) || args.some((a) => a === '--version' || a === '-U' || a === '--cookies-from-browser' || a === '--cookies')) return '';
  const browser = String(getSettings().ytdlpCookies || '').trim().toLowerCase();
  return ['firefox', 'chrome', 'edge'].includes(browser) ? browser : '';
};

// log: also return what the program reported (ffmpeg's measuring filters write there).
let gpuRetryAt = 0;
export async function run(cmd, args, opts = {}) {
  if (cmd === 'ffmpeg') {
    const signal = jobSignal.getStore();
    return renders.run(async () => {
      const gpu = process.env.VEXEL_NVENC === '1' && Date.now() >= gpuRetryAt && nvencArgs(args);
      if (gpu) {
        try { return await runOnce(cmd, gpu, opts); }
        catch (error) {
          signal?.throwIfAborted();
          if (error.code === 'ENOENT') throw error;
          gpuRetryAt = Date.now() + 600000;
          console.warn('NVENC export failed. Retrying on CPU.', error.message);
        }
      }
      return runOnce(cmd, args, opts);
    }, signal);
  }
  // YouTube needs a JavaScript program next to yt-dlp; Vexel's own Node is always there (Deno is used first where it is installed).
  if (onYouTube(cmd, args)) args = ['--js-runtimes', `node:${process.execPath}`, ...args];
  const browser = wantsYtCookies(cmd, args);
  if (!browser) return runOnce(cmd, args, opts);
  try {
    return await runOnce(cmd, ['--cookies-from-browser', browser, ...args], opts);
  } catch (e) {
    // If browser cookie DB is locked or unavailable, retry cleanly without cookies.
    if (/cookie|dpapi|could not find .* cookies|sqlite|decrypt/i.test(e?.message || '')) {
      return runOnce(cmd, args, opts);
    }
    throw e;
  }
}
