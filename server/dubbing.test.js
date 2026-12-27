import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DUB_LANGUAGES, buildTempoChain, mixDubTrack } from './dubbing.js';
import { systemVoice } from './voices.js';
import { ensureSample } from './uniqualize.js';
import { probe } from './banners.js';

test('DUB_LANGUAGES exposes 20 languages and buildTempoChain clamps safely', () => {
  assert.ok(Object.keys(DUB_LANGUAGES).length >= 20);
  assert.equal(DUB_LANGUAGES.es, 'Spanish');
  assert.equal(DUB_LANGUAGES.ru, 'Russian');
  assert.equal(buildTempoChain(1.0), '');
  assert.equal(buildTempoChain(1.25), 'atempo=1.250');
  assert.equal(buildTempoChain(3.5), 'atempo=1.800');
  assert.equal(buildTempoChain(0.2), 'atempo=0.600');
});

test('the computer own voice makes a dubbed speech WAV and mixDubTrack mixes cleanly into MP4', async () => {
  const sample = await ensureSample();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipnaut-dub-'));
  try {
    const wav = path.join(tmpDir, 'dub.wav');
    await systemVoice('Hello world, this is a dubbed short clip.', wav, { language: 'en' });
    assert.ok(fs.existsSync(wav) && fs.statSync(wav).size > 10000);

    const out = path.join(tmpDir, 'dubbed.mp4');
    const r = await mixDubTrack({ inputVideo: sample, dubWav: wav, outputVideo: out, keepBgAudio: true, cwd: tmpDir });
    assert.ok(fs.existsSync(r.output));
    const m = await probe(r.output);
    assert.equal(m.audio, true);
    assert.ok(m.duration > 10);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
