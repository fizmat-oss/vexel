import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import { detectSpeakerSegments, buildReframeVideoGraph } from './reframe.js';
import { fallbackBrollPlan, applyBrollCutaways } from './broll.js';
import { ensureSample } from './uniqualize.js';
import { probe } from './banners.js';

function makeFrame(activeZone, tick) {
  const W = 160, H = 90;
  const f = new Uint8Array(W * H * 3);
  // Dark static background
  f.fill(24);
  const paintSpeaker = (x0, x1) => {
    for (let y = 18; y < 64; y++) {
      for (let x = x0; x < x1; x++) {
        const i = (y * W + x) * 3;
        // Realistic skin tone RGB with animated talking movement on odd/even ticks
        const pulse = (tick % 2) * 28;
        f[i] = Math.min(255, 200 + pulse);
        f[i + 1] = Math.min(255, 145 + pulse);
        f[i + 2] = Math.min(255, 115 + pulse);
      }
    }
  };
  if (activeZone === 'left' || activeZone === 'dual') paintSpeaker(12, 46);
  if (activeZone === 'right' || activeZone === 'dual') paintSpeaker(114, 148);
  if (activeZone === 'center') paintSpeaker(62, 98);
  return f;
}

test('Active Speaker detector distinguishes left, right, and dual 2-speaker podcast frames', () => {
  const frames = [
    makeFrame('left', 0), makeFrame('left', 1), makeFrame('left', 2), makeFrame('left', 3), makeFrame('left', 4),
    makeFrame('right', 5), makeFrame('right', 6), makeFrame('right', 7), makeFrame('right', 8),
    makeFrame('dual', 9), makeFrame('dual', 10), makeFrame('dual', 11), makeFrame('dual', 12),
  ];
  const segs = detectSpeakerSegments(frames, 6, 2);
  const modes = segs.map((s) => s.mode);
  assert.ok(modes.includes('left'), `expected left in ${JSON.stringify(segs)}`);
  assert.ok(modes.includes('right'), `expected right in ${JSON.stringify(segs)}`);
  assert.ok(modes.includes('dual'), `expected dual in ${JSON.stringify(segs)}`);

  const graph = buildReframeVideoGraph(segs);
  assert.match(graph, /vstack/);
  assert.match(graph, /concat=n=/);
});

test('fallbackBrollPlan picks spaced cutaway windows and applyBrollCutaways renders cleanly in FFmpeg', async () => {
  const words = Array.from({ length: 30 }, (_, i) => ({ word: i % 5 === 0 ? 'rocket' : 'launch', start: i * 0.5, end: i * 0.5 + 0.4 }));
  const plan = fallbackBrollPlan(words, 15, 2);
  assert.equal(plan.length, 2);
  assert.ok(plan[0].start >= 1.2 && plan[0].query.includes('rocket'));

  const sample = await ensureSample();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipnaut-broll-'));
  try {
    // Draw a crisp test B-Roll image using @napi-rs/canvas
    const cv = createCanvas(360, 480);
    const ctx = cv.getContext('2d');
    ctx.fillStyle = '#0ea5e9'; ctx.fillRect(0, 0, 360, 480);
    ctx.fillStyle = '#fff'; ctx.font = 'bold 36px sans-serif'; ctx.fillText('B-ROLL', 100, 240);
    const imgFile = path.join(tmpDir, 'br.png');
    fs.writeFileSync(imgFile, cv.toBuffer('image/png'));

    const out = path.join(tmpDir, 'out.mp4');
    const res = await applyBrollCutaways(sample, out, [{ start: 1.5, duration: 2.0, file: imgFile, kind: 'image' }], tmpDir, { style: 'card' });
    assert.equal(res.applied, 1);
    const m = await probe(out);
    assert.ok(m.width > 0 && m.duration > 10);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
