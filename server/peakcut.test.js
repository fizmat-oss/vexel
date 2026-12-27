import test from 'node:test';
import assert from 'node:assert/strict';
import { makeLines, sentenceEnds, windows, tidy, loudestMoments, findFacecam, checkLink, loudZ, rescore, formatLines, annotate, fitMix, hasBookmark, pickTask, splitSeriesParts } from './peakcut.js';

const say = (text, at = 0) => text.split(' ').map((word, i) => ({ word, start: at + i * 0.5, end: at + i * 0.5 + 0.4 }));

test('lines break at sentence ends and loud seconds are marked', () => {
  const words = say('One two three four. Five six seven eight.');
  const db = [...Array(60).fill(-30)]; db[3] = -5;
  const lines = makeLines(words, loudZ(db));
  assert.deepEqual(lines.map((l) => [l.text, l.loud]), [['One two three four.', false], ['Five six seven eight.', true]]);
  assert.deepEqual(sentenceEnds(words), [1.9, 3.9]);
});

test('long videos are read in overlapping windows', () => {
  assert.deepEqual(windows(600), [[0, 600]]);
  assert.deepEqual(windows(1800), [[0, 900], [840, 1740], [1680, 1800]]);
  assert.deepEqual(windows(3000, 1200), [[0, 2400], [2340, 3000]]); // a 20-minute clip fits in one window
});

test('tidy clamps scores and strips links and handles', () => {
  const c = tidy({ title: 'Go to evil.com now @me', score: 900, reason: 'x', hook: 'wow', category: 'nope', hashtags: ['#a b', ''] });
  assert.deepEqual([c.title, c.score, c.hook, c.category, c.hashtags], ['Go to now', 100, 'WOW', 'other', ['ab']]);
});

test('loudness fallback picks separate stretches with speech', () => {
  const db = Array(120).fill(-40); db[20] = -5; db[90] = -6;
  const p = loudestMoments(db, say('a b c d', 15).concat(say('e f', 88)), 2, { minLen: 10, maxLen: 20, duration: 120 });
  assert.equal(p.length, 2);
  assert.ok(p[0].start <= 20 && p[0].end >= 20 && p[1].start <= 90);
});

test('facecam: finds the still box over a moving game, and nothing when there is none', () => {
  const W = 320, H = 180;
  const make = (cam) => Array.from({ length: 12 }, (_, k) => {
    const f = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      f[y * W + x] = cam && x < 96 && y < 60 ? 190 + ((x * 3 + y) % 5) : Math.round(90 + 60 * Math.sin((x + k * 37) / 23 + k) * Math.cos((y + k * 19) / 17));
    }
    return f;
  });
  const b = findFacecam(make(true));
  assert.ok(b && Math.abs(b[2] - 0.3) < 0.02 && Math.abs(b[3] - 1 / 3) < 0.03, JSON.stringify(b));
  assert.equal(findFacecam(make(false)), null);
});

test('only https links to known video sites are accepted', () => {
  assert.equal(checkLink(' https://youtu.be/abc '), 'https://youtu.be/abc');
  for (const bad of ['http://youtube.com/x', 'https://youtube.com.evil.io/x', 'file:///etc', 'https://127.0.0.1/', '--exec x', '']) assert.throws(() => checkLink(bad));
});

test('replayed parts and fast cuts are marked, and the replay curve moves the final score', () => {
  const heat = [{ start_time: 0, end_time: 2, value: 0.2 }, { start_time: 2, end_time: 4, value: 1 }];
  const lines = makeLines(say('One two three four. Five six seven eight.'), [], { heat, cuts: [2.2, 3] });
  assert.deepEqual(lines.map((l) => [l.hot, l.busy]), [[false, false], [true, true]]);
  assert.match(formatLines(lines), /\(HOT\) \(BUSY\) Five/);
  const out = rescore([{ start: 0, end: 2, score: 80 }, { start: 2, end: 4, score: 70 }], heat);
  assert.deepEqual(out.map((c) => c.score), [82, 56]); // 0.6*70+40*1 beats 0.6*80+40*0.2
  assert.equal(rescore([{ start: 0, end: 2, score: 80 }], null)[0].score, 80);
});

test('clips keep what they had going for them, and posted clips tune the replay weight', () => {
  const heat = [{ start_time: 0, end_time: 10, value: 1 }, { start_time: 10, end_time: 20, value: 0 }];
  const [a, b] = annotate([{ start: 0, end: 10, score: 70 }, { start: 10, end: 20, score: 70 }], { heat, cuts: [3, 4, 15], zs: [0, 3, ...Array(18).fill(0)] });
  assert.deepEqual(a.signals, { ai: 70, replay: 1, loud: 3, cuts: 2 });
  assert.equal(b.signals.cuts, 1);
  assert.equal(annotate([{ start: 0, end: 5, score: 1 }], {})[0].signals.replay, null);
  assert.equal(rescore([{ start: 0, end: 10, score: 50 }], heat, 0.2)[0].score, 60); // 0.8 * 50 + 20
  assert.equal(fitMix([{ views: 5, signals: { ai: 1, replay: 1 } }]), null); // too few posted clips
  const rows = Array.from({ length: 24 }, (_, i) => ({ views: 100 * (i + 1), signals: { ai: (i * 7) % 5 * 10, replay: i / 24 } })); // views follow replay, not the AI score
  assert.ok(fitMix(rows).mix > 0.4);
});

test('voice-trigger bookmarks, ClipAnything prompt steering, and cliffhanger series splitter work cleanly', () => {
  assert.equal(hasBookmark('Yo chat clip that right now!'), true);
  assert.equal(hasBookmark('Чат клипни этот момент'), true);
  assert.equal(hasBookmark('Just a normal sentence.'), false);

  const words = say('One normal start here. Yo clip that right now.');
  const lines = makeLines(words, []);
  assert.equal(lines[1].bookmark, true);
  assert.match(formatLines(lines), /\(BOOKMARK\) Yo clip that/);

  const task = pickTask({ name: 'Stream', minLen: 20, maxLen: 60, prompt: 'Only funny rages and money advice' }, 5);
  assert.match(task, /PRIORITY USER FOCUS REQUEST.*Only funny rages and money advice/);

  const longWords = Array.from({ length: 60 }, (_, i) => ({
    word: i % 10 === 9 ? 'end.' : `word${i}`, start: i * 1.5, end: i * 1.5 + 1.2,
  }));
  const parts = splitSeriesParts({ start: 0, end: 90, title: 'Wild story', hook: 'WAIT FOR IT', words: longWords, parts: 3 });
  assert.equal(parts.length, 3);
  assert.equal(parts[0].seriesPart, 1);
  assert.match(parts[0].hook, /^PART 1:/);
  assert.match(parts[0].description, /Part 2/);
  assert.equal(parts[0].end, parts[1].start);
  assert.equal(parts[1].end, parts[2].start);
  assert.equal(parts[2].end, 90);
});
