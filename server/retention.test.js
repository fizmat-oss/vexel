import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pickEmojiEvents, synthSfxWav, applyEmojisAndSfx, applySeamlessLoop, applyBumpers, generateHookVariants } from './retention.js';
import { ensureSample } from './uniqualize.js';
import { probe } from './banners.js';

test('pickEmojiEvents matches EN+RU keywords with spacing and Hook Lab returns 3 variants', async () => {
  const words = [
    { word: 'Huge', start: 0.2, end: 0.5 },
    { word: 'money', start: 0.6, end: 1.0 },
    { word: 'fire', start: 1.2, end: 1.5 }, // too close (<2.2s), skipped
    { word: 'деньги', start: 3.5, end: 4.0 },
    { word: 'clutch!', start: 6.2, end: 6.8 },
  ];
  const evs = pickEmojiEvents(words, []);
  assert.equal(evs.length, 3);
  assert.equal(evs[0].emoji, '💰');
  assert.equal(evs[2].emoji, '🏆');

  const vars = await generateHookVariants({ title: 'Wild Clutch', text: 'No way he won that' }, { useAi: false });
  assert.equal(vars.length, 3);
  assert.deepEqual(vars.map((v) => v.style), ['Question', 'Bold Claim', 'Curiosity']);
});

test('Emojis+SFX, Seamless Loop, and CTA Outro Bumper all render valid MP4s via FFmpeg', async () => {
  const sample = await ensureSample();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipnaut-ret-'));
  try {
    // 1) Synthesize WAV directly
    const wav = path.join(tmpDir, 'test.wav');
    synthSfxWav([{ t: 0.1, sfx: 'whoosh' }, { t: 0.8, sfx: 'boom' }, { t: 1.4, sfx: 'ding' }], 2.0, wav);
    assert.ok(fs.statSync(wav).size > 44000);

    // Trim 4s clip first to keep test fast
    const clip4 = path.join(tmpDir, 'clip4.mp4');
    const { run } = await import('./ffmpeg.js');
    await run('ffmpeg', ['-y', '-v', 'error', '-t', '4', '-i', sample, '-vf', 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'aac', clip4]);

    // 2) Auto Emojis + Punch SFX
    const outEmj = path.join(tmpDir, 'emj.mp4');
    const rEmj = await applyEmojisAndSfx(clip4, outEmj, {
      words: [{ word: 'insane', start: 0.8, end: 1.3 }, { word: 'clutch', start: 3.1, end: 3.6 }],
      emojis: true, sfx: true,
    }, tmpDir);
    assert.equal(rEmj.emojis, 2);
    assert.equal(rEmj.sfx, 3);
    assert.ok((await probe(outEmj)).duration > 3.5);

    // 3) Seamless Infinite Loop
    const outLoop = path.join(tmpDir, 'loop.mp4');
    const rLoop = await applySeamlessLoop(outEmj, outLoop, tmpDir);
    assert.equal(rLoop.looped, true);
    assert.ok((await probe(outLoop)).duration > 3.0);

    // 4) Brand CTA Outro Bumper
    const outBmp = path.join(tmpDir, 'bumper.mp4');
    const rBmp = await applyBumpers(outLoop, outBmp, { outroCta: 'FOLLOW FOR PART 2' }, tmpDir);
    assert.equal(rBmp.segments, 2);
    const bm = await probe(outBmp);
    assert.equal(bm.width, 1080);
    assert.equal(bm.height, 1920);
    assert.ok(bm.duration > 5.0, `expected > 5s with 2.4s outro, got ${bm.duration}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
