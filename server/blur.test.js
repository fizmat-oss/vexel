import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as blur from './blur.js';
import * as guard from './guard.js';
import { buildWebcamBlurFilter } from './uniqualize.js';

test('blur zone cleaning clamps coordinates, rejects tiny zones, and persists CRUD', () => {
  const cleaned = blur.cleanZones([
    { x: -0.2, y: 0.8, w: 0.5, h: 0.4 },
    { x: 0.1, y: 0.1, w: 0.005, h: 0.005 }, // too small, dropped
    [0.2, 0.3, 0.25, 0.2],
  ]);
  assert.equal(cleaned.length, 2);
  assert.deepEqual(cleaned[0], { x: 0, y: 0.8, w: 0.5, h: 0.2 });
  assert.deepEqual(cleaned[1], { x: 0.2, y: 0.3, w: 0.25, h: 0.2 });

  const key = `test_blur_${Date.now()}`;
  const saved = blur.save(key, { zones: cleaned, ref: 'box' });
  assert.equal(saved.zones.length, 2);
  assert.equal(blur.zonesForTarget(key).length, 2);
  blur.remove(key);
  assert.equal(blur.zonesForTarget(key).length, 0);
});

test('blur frame extraction extracts sample webcam JPEG and builds safe FFmpeg boxblur filter', async () => {
  const fp = await blur.framePath('sample');
  assert.ok(fs.existsSync(fp));
  assert.ok(fs.statSync(fp).size > 2000);

  const filter = buildWebcamBlurFilter('in', 'out', [{ x: 0.05, y: 0.75, w: 0.3, h: 0.2 }], 500, 320);
  assert.match(filter, /crop=150:64:25:240,boxblur=16:3:10:3/);
  assert.match(filter, /overlay=25:240\[out\]/);
});

test('guard safety analyzer detects profanity and 18+ NSFW flags', () => {
  const s = guard.analyzeSafety({ text: 'Check out this fucking OnlyFans leak!' });
  assert.equal(s.profanity.found, true);
  assert.equal(s.adult18.found, true);
  assert.ok(s.adult18.words.includes('onlyfans'));

  const probsOff = guard.textProblems({ title: 'Clip', text: 'nsfw porn clip' }, [], '', { skipAdult18: false });
  assert.equal(probsOff.length, 0);

  const probsOn = guard.textProblems({ title: 'Clip', text: 'nsfw porn clip' }, [], '', { skipAdult18: true });
  assert.equal(probsOn.length, 1);
  assert.match(probsOn[0], /18\+/);
});
