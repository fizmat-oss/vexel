// High-resolution 1080x1920 Canvas2D -> FFmpeg renderer for the 8 Studio satisfying/ADHD scenes.
// Can be imported or run as a child process: node server/satisfyingCanvas.js <config.json>
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import {
  W, H, CY, FPS, CARDS, CARD_MAP, SCENES, cardParams, cleanStudioParams,
  newSim, stepSim, createDrawContext,
} from '../shared/satisfyingEngine.js';

const RATE = 44100;
const SCALE = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];

// Multi-timbre PCM WAV synthesizer for scene hit events ([t, vel, kind]).
// kind: 0 = bounce pluck, 1 = ring break / exit chime, 2 = multiply / steal pop, 3 = core / win chord.
export function synthEventsWav(events, seconds) {
  const n = Math.max(1, Math.round(seconds * RATE));
  const mix = new Float32Array(n);
  const noteFreq = (v, shift = 0) => {
    const idx = Math.min(SCALE.length - 1, Math.max(0, Math.floor(v * SCALE.length)));
    return 261.63 * 2 ** ((SCALE[idx] + shift) / 12);
  };
  for (const e of events) {
    const t = e[0], v = e[1] ?? 0.5, k = e[2] ?? 0;
    const at = Math.floor(t * RATE);
    if (at < 0 || at >= n) continue;
    const f0 = noteFreq(v, k === 1 ? 12 : k === 2 ? 7 : 0);
    const len = Math.min(n - at, Math.floor(RATE * (k === 3 ? 0.55 : k === 1 ? 0.42 : 0.28)));
    const decay = k === 3 ? 0.16 : k === 1 ? 0.12 : 0.08;
    const gain = k === 3 ? 0.2 : k === 1 ? 0.16 : 0.12;
    for (let i = 0; i < len; i++) {
      const env = Math.exp(-i / (RATE * decay));
      const tt = i / RATE;
      let s = Math.sin(2 * Math.PI * f0 * tt);
      if (k === 1) s = 0.7 * s + 0.3 * Math.sin(2 * Math.PI * f0 * 2 * tt);
      else if (k === 2) s = 0.75 * s + 0.25 * Math.sin(2 * Math.PI * f0 * 1.5 * tt);
      else if (k === 3) s = 0.5 * s + 0.3 * Math.sin(2 * Math.PI * f0 * 1.25 * tt) + 0.2 * Math.sin(2 * Math.PI * (f0 * 0.5) * tt);
      mix[at + i] += gain * s * env;
    }
  }
  const out = Buffer.alloc(44 + n * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + n * 2, 4); out.write('WAVEfmt ', 8);
  out.writeUInt32LE(16, 16); out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22);
  out.writeUInt32LE(RATE, 24); out.writeUInt32LE(RATE * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) out.writeInt16LE(Math.round(Math.tanh(mix[i]) * 30000), 44 + i * 2);
  return out;
}

export async function renderStudioVideo({
  card, scene: explicitScene, params, seed = 1, seconds = 45, output, thumb = '', sound = true, onProgress,
}) {
  const cardObj = CARD_MAP[card];
  const scene = cardObj ? cardObj.scene : explicitScene;
  if (!SCENES[scene]) throw new Error(`Unknown studio scene: ${card || explicitScene}`);
  const P = cleanStudioParams(cardObj ? cardObj.id : scene, params || (cardObj ? cardParams(cardObj) : {}));
  const dur = Math.max(2, Math.min(180, +seconds || 45));
  const totalFrames = Math.round(dur * FPS);

  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const draw = createDrawContext((w, h) => createCanvas(w, h));
  const S = newSim(scene, P, +seed || 1, dur);

  const vid = `${output}.v.mp4`;
  const aud = `${output}.wav`;
  const enc = spawn('ffmpeg', [
    '-y', '-v', 'error',
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${W}x${H}`, '-r', String(FPS), '-i', 'pipe:0',
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p',
    vid,
  ], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true });

  let encErr = '';
  enc.stderr.on('data', (d) => { encErr += d; });
  const done = new Promise((resolve, reject) => {
    enc.on('error', reject);
    enc.on('close', (c) => (c ? reject(new Error(encErr.trim() || `ffmpeg exited ${c}`)) : resolve()));
  });

  const thumbFrame = Math.min(totalFrames - 1, Math.max(15, Math.floor(totalFrames * 0.25)));
  const stepReport = Math.max(1, Math.floor(totalFrames / 40));

  try {
    for (let f = 0; f < totalFrames; f++) {
      stepSim(scene, P, S, 1 / 60);
      stepSim(scene, P, S, 1 / 60);
      draw(scene, ctx, P, S);
      if (thumb && f === thumbFrame) {
        // Save a crisp 9:12 cropped center thumbnail matching the split-screen zone.
        const tc = createCanvas(360, 480);
        const tctx = tc.getContext('2d');
        tctx.drawImage(canvas, 0, CY - 720, W, 1440, 0, 0, 360, 480);
        fs.writeFileSync(thumb, tc.toBuffer('image/jpeg', 82));
      }
      const buf = Buffer.from(canvas.data());
      if (!enc.stdin.write(buf)) await new Promise((r) => enc.stdin.once('drain', r));
      if (onProgress && (f % stepReport === 0 || f === totalFrames - 1)) {
        onProgress(Math.min(0.96, (f + 1) / totalFrames));
      }
    }
    enc.stdin.end();
    await done;

    if (sound) {
      fs.writeFileSync(aud, synthEventsWav(S.events, dur));
      await new Promise((resolve, reject) => {
        let err = '';
        const p = spawn('ffmpeg', [
          '-y', '-v', 'error', '-i', vid, '-i', aud,
          '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-shortest', '-movflags', '+faststart',
          '-f', 'mp4', output,
        ], { windowsHide: true });
        p.stderr.on('data', (d) => { err += d; });
        p.on('error', reject);
        p.on('close', (c) => (c ? reject(new Error(err.trim() || `ffmpeg mux exited ${c}`)) : resolve()));
      });
    } else {
      await new Promise((resolve, reject) => {
        let err = '';
        const p = spawn('ffmpeg', [
          '-y', '-v', 'error', '-i', vid, '-c:v', 'copy', '-an', '-movflags', '+faststart',
          '-f', 'mp4', output,
        ], { windowsHide: true });
        p.stderr.on('data', (d) => { err += d; });
        p.on('error', reject);
        p.on('close', (c) => (c ? reject(new Error(err.trim() || `ffmpeg faststart exited ${c}`)) : resolve()));
      });
    }
    if (onProgress) onProgress(1);
    return { frames: totalFrames, events: S.events.length, duration: dur, audio: !!sound };
  } finally {
    fs.rmSync(vid, { force: true });
    fs.rmSync(aud, { force: true });
  }
}

// CLI entrypoint for isolated worker subprocess rendering.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const cfgPath = process.argv[2];
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  await renderStudioVideo({
    ...cfg,
    onProgress: (p) => process.stdout.write(`PROGRESS ${p.toFixed(3)}\n`),
  });
}
