import test from 'node:test';
import assert from 'node:assert/strict';
import { underGraph, cleanUnder } from './under.js';
import { frames, wav, KINDS, W, H } from './satisfying.js';

const u = { id: 'x', share: 60, place: 'bottom', volume: 30 };

test('split layout: heights add up, order follows place', () => {
  const g = underGraph(u, 'crop', { mainAudio: true, underAudio: true });
  assert.match(g.video, /crop=1080:1152.*crop=1080:768.*\[m\]\[u\]vstack$/);
  assert.match(underGraph({ ...u, place: 'top' }, 'blur', {}).video, /\[u\]\[m\]vstack$/);
  assert.match(g.audio, /amix/);
});

test('sound is only mixed when asked for and present', () => {
  const a = (o, has) => underGraph({ ...u, ...o }, 'crop', has).audio;
  assert.ok(!/amix|\[1:a\]/.test(a({ volume: 0 }, { mainAudio: true, underAudio: true })));
  assert.ok(!/\[1:a\]/.test(a({}, { mainAudio: true, underAudio: false })));
  assert.match(a({}, { mainAudio: false, underAudio: true }), /^\[1:a\].*\[a\]$/);
  assert.equal(a({ volume: 0 }, { mainAudio: false, underAudio: true }), '');
});

test('no second video chosen, or one that does not exist', () => {
  assert.equal(cleanUnder({ id: '' }), null);
  assert.throws(() => cleanUnder({ id: 'nope' }));
});

test('every generated scene moves, is colorful and makes sound', () => {
  for (const kind of Object.keys(KINDS)) {
    const sounds = [];
    let first, n = 0, changed = 0, bright = 0;
    for (const px of frames(kind, 7, 4, sounds)) {
      n++;
      if (n === 30) first = px.slice();
      if (n === 15 || n === 60) { let b = 0; for (let i = 0; i < px.length; i += 3) if (Math.max(px[i], px[i + 1], px[i + 2]) > 120) b++; bright = Math.max(bright, b); } // ring runs end empty
      if (n === 120) for (let i = 0; i < px.length; i += 3) if (Math.abs(px[i] - first[i]) > 30) changed++;
    }
    assert.equal(n, 120);
    assert.ok(changed > 300 && bright > W * H * 0.005, `${kind} ${changed} ${bright}`);
    assert.ok(sounds.length > 2, `${kind} sounds ${sounds.length}`);
    assert.equal(wav(sounds, 4).length, 44 + 4 * 44100 * 2);
  }
});

test('matched bottoms: the topic picks the kind, the seed picks among them', async () => {
  const { matchKind } = await import('./under.js');
  assert.ok(['race', 'runner', 'ballrace'].includes(matchKind('GTA 6 Daily best moments', 4)));
  assert.ok(['spiral', 'orbs', 'wave', 'marble'].includes(matchKind('Joe Rogan podcast clip', 7)));
  assert.notEqual(matchKind('space facts', 1), matchKind('space facts', 2), 'different clips, different scenes');
  assert.ok(Object.keys(KINDS).includes(matchKind('cooking', 3)));
});

test('ring and growing-ball styles: settings are clamped, per-clip choices are kept', async () => {
  const { splitOptions, SPLIT_STYLES } = await import('./satisfying.js');
  assert.equal(Object.keys(SPLIT_STYLES).length, 13);
  const o = splitOptions({ type: 'rings', ringCount: 500, ballSpeed: -3, border: 'red', ball: '#ABCDEF', style: 'evil', trail: true });
  assert.equal(o.ringCount, 80); assert.equal(o.ballSpeed, 0.5); assert.equal(o.border, '#22d3ee'); assert.equal(o.ball, '#abcdef'); assert.equal(o.style, 'neon'); assert.ok(!('trail' in o));
  assert.equal(splitOptions({ type: 'grow', trail: 'false' }).trail, true, 'only real booleans');
  assert.deepEqual(cleanUnder({ id: 'rings-gold', share: 50 }), { id: 'rings-gold', share: 50, place: 'bottom', volume: 0 });
  assert.equal(cleanUnder({ id: 'custom', options: { type: 'grow', gravity: 9 } }).options.gravity, 4);
});

test('every ring breaks within the run, a custom grow run fills its circle', () => {
  for (const seconds of [6, 12]) { // the run is picked in advance: its last ring (sound pitch 1) breaks near the end
    const sounds = [];
    for (const _ of frames('rings-mint', 3, seconds, sounds));
    const end = sounds.find((s) => s.pitch === 1);
    assert.ok(end && end.t >= seconds - 3.6 && end.t <= seconds - 0.5, `${seconds}s: ${end?.t}`);
  }
  let last;
  for (const px of frames('custom', 1, 4, [], 0, { type: 'grow', ball: '#ff0000', background: '#000000', style: 'solid', trail: false })) last = px;
  const i = ((H / 2) * W + W / 2 + 200) * 3; // 200 px right of centre: inside the full-grown ball
  assert.deepEqual([last[i], last[i + 1], last[i + 2]], [255, 0, 0]);
});

test('all 8 new Studio ADHD/satisfying scenes simulate, draw on Canvas2D, and synthesize audio cleanly', async () => {
  const { createCanvas } = await import('@napi-rs/canvas');
  const { CARDS, cardParams, cleanStudioParams, randomize, newSim, stepSim, createDrawContext, W: SW, H: SH } = await import('../shared/satisfyingEngine.js');
  const { synthEventsWav } = await import('./satisfyingCanvas.js');
  assert.equal(CARDS.length, 8);
  const cv = createCanvas(SW, SH);
  const ctx = cv.getContext('2d');
  const draw = createDrawContext((w, h) => createCanvas(w, h));
  for (const card of CARDS) {
    const P = cardParams(card);
    const clean = cleanStudioParams(card.id, P);
    const rnd = randomize(card.scene, clean);
    assert.ok(rnd && typeof rnd === 'object', card.id);
    const S = newSim(card.scene, clean, 13, 20);
    for (let f = 0; f < 45; f++) {
      stepSim(card.scene, clean, S, 1 / 60);
      stepSim(card.scene, clean, S, 1 / 60);
    }
    draw(card.scene, ctx, clean, S);
    const data = cv.data();
    let nonBlack = 0;
    for (let k = 0; k < data.length; k += 16) if (data[k] + data[k + 1] + data[k + 2] > 30) nonBlack++;
    assert.ok(nonBlack > 100, `${card.id} rendered visible pixels (${nonBlack})`);
    const wavBuf = synthEventsWav(S.events, 2);
    assert.equal(wavBuf.length, 44 + 2 * 44100 * 2);
  }
});

test('cleanUnder validates studio:<card> modes and renders a short studio MP4 via FFmpeg', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { renderStudioVideo } = await import('./satisfyingCanvas.js');
  const { probe } = await import('./banners.js');
  const c = cleanUnder({ id: 'studio:laser', share: 55, place: 'bottom', volume: 20 });
  assert.equal(c.id, 'studio:laser');
  assert.equal(c.share, 55);
  assert.throws(() => cleanUnder({ id: 'studio:does_not_exist' }));
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'clipnaut-zl-'));
  const outMp4 = path.join(tmpDir, 'test.mp4');
  const outThumb = path.join(tmpDir, 'thumb.jpg');
  try {
    const res = await renderStudioVideo({ card: 'multiply', seed: 42, seconds: 2, output: outMp4, thumb: outThumb, sound: true });
    assert.equal(res.frames, 60);
    const meta = await probe(outMp4);
    assert.equal(meta.width, 1080);
    assert.equal(meta.height, 1920);
    assert.equal(meta.audio, true);
    assert.ok(fs.existsSync(outThumb) && fs.statSync(outThumb).size > 1000);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
