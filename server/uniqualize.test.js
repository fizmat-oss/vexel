import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  TITLE_ANIMS, SUB_ANIMS, DEFAULT_UQ_PRESET, BUILTIN_UQ_PRESETS,
  cleanUqPreset, effectiveUqPreset, computeUqLayout, uqTextAnchor,
  detectProfanity, maskProfanityWord, resolvePauseAt,
} from '../shared/uniqualizeSchema.js';
import * as uq from './uniqualize.js';
import { cleanBanner, bannerGraph, probe } from './banners.js';

test('all 25 bundled fonts are synced and resolve TTF internal family names', () => {
  uq.syncFonts();
  const fonts = uq.listFonts();
  assert.ok(fonts.length >= 25, `expected >= 25 bundled fonts, got ${fonts.length}`);
  for (const f of fonts.slice(0, 25)) {
    assert.ok(f.family && f.family.length > 0, `missing TTF family for ${f.name}`);
    assert.ok(fs.existsSync(uq.fontFilePath(f.file)), `missing font file ${f.file}`);
  }
});

test('cleanUqPreset clamps ranges and effectiveUqPreset enforces No-Cam overrides', () => {
  const dirty = {
    layout: { mode: 'nocam', aspect: '3:4', cam_share: 99, cam_w: 10, screen_zoom: 999, bottom: 'screen' },
    title: { size: 500, color: 'nothex', anim: 'bogus', glow: true },
    subs: { words: 99, anim: 'karaoke', censor: true },
    fx: { stretch: { on: true, min: 30, max: 10 }, cam_zoom: { on: true, scale: 99, count: 9 } },
  };
  const clean = cleanUqPreset(dirty);
  assert.equal(clean.layout.cam_share, 60);
  assert.equal(clean.layout.cam_w, 30);
  assert.equal(clean.layout.screen_zoom, 300);
  assert.equal(clean.title.size, 130);
  assert.equal(clean.title.color, '#ffffff');
  assert.equal(clean.title.anim, 'pop');
  assert.equal(clean.subs.words, 6);
  assert.equal(clean.subs.anim, 'karaoke');
  assert.deepEqual([clean.fx.stretch.min, clean.fx.stretch.max], [10, 30]);

  const eff = effectiveUqPreset(clean);
  assert.equal(eff.layout.bottom, 'ball');
  assert.equal(eff.layout.cam_w, 100);
  assert.equal(eff.fx.cam_zoom.on, false);
  assert.equal(eff.fx.stretch.on, false);

  const L = computeUqLayout(eff);
  assert.equal(L.hc, 1440);
  assert.equal(L.y0, 240);
  const [al, y] = uqTextAnchor('subs', eff.subs, L, true, 1, 68);
  assert.equal(al, 5);
  assert.ok(y > 0 && y < 1920);
});

test('profanity detector and masker handle EN and RU words', () => {
  const r = detectProfanity('This fucking clutch was блять insane!');
  assert.equal(r.found, true);
  assert.ok(r.words.some((w) => w.includes('fuck')));
  assert.ok(r.words.some((w) => w.includes('бля')));
  assert.equal(maskProfanityWord('fucking!'), 'f*****g!');
  assert.equal(maskProfanityWord('clean'), 'clean');
  assert.equal(resolvePauseAt({ at: 'middle' }, 20), 10);
  assert.equal(resolvePauseAt({ at: 'sec', sec: 7 }, 20), 7);
});

test('buildRichAss renders all 6 hook animations and all 8 subtitle animations plus glow, box, and censor', () => {
  const words = [
    { word: 'This', start: 0.2, end: 0.5 },
    { word: 'fucking', start: 0.55, end: 0.9 },
    { word: 'works!', start: 0.95, end: 1.3 },
  ];
  for (const tAnim of Object.keys(TITLE_ANIMS)) {
    for (const sAnim of Object.keys(SUB_ANIMS)) {
      const p = cleanUqPreset({
        title: { on: true, anim: tAnim, glow: true, box: tAnim === 'fade', box_color: '#112233', box_opacity: 80 },
        subs: { on: true, anim: sAnim, glow: true, censor: true, dim: '#888888', hl: '#00ffaa' },
      });
      const ass = uq.buildRichAss(words, p, null, { hookText: 'HELLO *WORLD* NOW' });
      assert.ok(ass.includes('PlayResX: 1080'), `PlayResX missing for ${tAnim}/${sAnim}`);
      assert.ok(ass.includes('Style: TitleGlow,'), `TitleGlow missing for ${tAnim}/${sAnim}`);
      assert.ok(ass.includes('Style: SubsGlow,'), `SubsGlow missing for ${tAnim}/${sAnim}`);
      assert.ok(ass.includes('F*****G'), `Profanity censor failed for ${tAnim}/${sAnim}`);
      assert.ok(!ass.includes('FUCKING'), `Uncensored word leaked for ${tAnim}/${sAnim}`);
      assert.ok(ass.includes('Dialogue: 2,'), `Title dialogue missing for ${tAnim}`);
      assert.ok(ass.includes('Dialogue: 4,'), `Subs dialogue missing for ${sAnim}`);
    }
  }
});

test('buildKeyFilter and upgraded banners.js support despill and freeze blur backdrop', () => {
  const greenKey = uq.buildKeyFilter({ on: true, color: '#00ff00', sim: 35, blend: 12, despill: true });
  assert.match(greenKey, /colorkey=0x00ff00:0\.350:0\.120,despill=type=green/);
  const blueKey = uq.buildKeyFilter({ on: true, color: '#0022ff', sim: 25, blend: 5, despill: true });
  assert.match(blueKey, /colorkey=0x0022ff:0\.250:0\.050,despill=type=blue/);

  const g = bannerGraph(
    cleanBanner({ mode: 'pause', chroma: true, despill: true, blur: true, dim: 30 }),
    { duration: 10, width: 1080, height: 1920, fps: 30, audio: true },
    { audio: false },
  ).graph;
  assert.match(g, /boxblur=20:3/);
  assert.match(g, /despill=type=green/);
});

test('preset CRUD forks built-ins instead of mutating them and manages assignments', () => {
  const saved = uq.savePreset({ id: 'classic', preset: { ...BUILTIN_UQ_PRESETS.classic, name: 'My Forked Classic' } });
  assert.notEqual(saved.id, 'classic');
  assert.equal(saved.preset.name, 'My Forked Classic');
  assert.equal(uq.getPreset(saved.id)?.name, 'My Forked Classic');

  const assign = uq.assignPreset({ target: 'test_streamer', presetId: saved.id });
  assert.equal(assign.test_streamer, saved.id);
  assert.equal(uq.presetForTarget('test_streamer')?.id, saved.id);

  uq.deletePreset(saved.id);
  assert.equal(uq.getPreset(saved.id), null);
  assert.equal(uq.presetForTarget('test_streamer'), null);
});

test('end-to-end FFmpeg uniqualize smoke render produces valid 1080x1920 H.264+AAC clip', async () => {
  const sample = await uq.ensureSample();
  assert.ok(fs.existsSync(sample));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipnaut-uq-'));
  const outMp4 = path.join(tmpDir, 'out.mp4');
  try {
    const preset = cleanUqPreset({
      layout: { mode: 'cam', aspect: '9:16', cam_pos: 'top', cam_share: 35, cam_w: 85, bottom: 'screen', screen_zoom: 115 },
      title: { on: true, anim: 'pop', glow: true },
      subs: { on: true, anim: 'karaoke', censor: true, glow: false, box: true },
      fx: {
        hook: { on: true, dur: 1.5, zoom: 18, bw: true, flash: true, sfx: true },
        cam_zoom: { on: true, scale: 14, count: 2 },
        stretch: { on: true, min: 8, max: 14, axis: 'w' },
        speed: { on: true, min: 4, max: 6, dir: 'fast' },
        grade: { on: true, contrast: 8, saturation: 14, brightness: 2 },
        mirror: true,
      },
      particles: { on: true, type: 'dust', layer: 'all', count: 25, size: 5, opacity: 40, speed: 25, dir: 'down', color: '#ffffff' },
      fx2: {
        hue: { on: true, min: 2, max: 5 },
        zoom: { on: true, min: 2, max: 4 },
        rotate: { on: true, min: 0.5, max: 1.0 },
        grain: { on: true, amount: 6 },
        vignette: { on: true, amount: 30 },
        sharpen: { on: true, amount: 25 },
        border: { on: true, size: 6, color: '#ffe600' },
        progress: { on: true, pos: 'top', size: 8, color: '#00ffaa' },
        leaks: { on: true, amount: 30, speed: 30, color: 'warm' },
        pitch: { on: true, min: 0.4, max: 0.8 },
        eq: { on: true },
        meta: { on: true },
      },
    });
    const res = await uq.renderUniqualizedClip({
      input: sample,
      output: outMp4,
      start: 0,
      seconds: 5,
      words: uq.SAMPLE_WORDS.filter((w) => w.end <= 5),
      preset,
      facecam: uq.SAMPLE_FACECAM,
      blurZones: [{ x: 0.02, y: 0.8, w: 0.35, h: 0.18 }],
      hookText: uq.SAMPLE_HOOK,
      strong: ['INSANE'],
      cwd: tmpDir,
      seed: 12345,
    });
    assert.ok(fs.existsSync(res.output));
    const m = await probe(res.output);
    assert.equal(m.width, 1080);
    assert.equal(m.height, 1920);
    assert.equal(m.audio, true);
    assert.ok(m.duration > 4.5, `expected duration > 4.5s (main + hook), got ${m.duration}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
