import test from 'node:test';
import assert from 'node:assert/strict';
import { related, cleanMade, splitScript, sceneTimes, pickNasa, tidyScript, sceneFilter, recentFacts, voiceParts, speakers, freeLicense, wrap, cardText, withCast, measure } from './studio.js';
import { applyJudge } from './shorts.js';

test('studio settings are limited, and a voice pack id is kept', () => {
  const m = cleanMade({ topic: '  a  b ', seconds: 999, tone: 'x', look: 'anime', voice: 'pack:ab-1', pictures: 'evil' });
  assert.deepEqual([m.topic, m.seconds, m.tone, m.look, m.voice, m.pictures], ['a b', 180, 'curious', 'anime', 'pack:ab-1', 'ai']);
  assert.equal(cleanMade({ voice: 'pack:../x' }).voice, 'deep');
});

test('a script is cut at sentences; short ones join, long ones split, nothing is lost', () => {
  const text = 'Stop. Look up now! The sky you see tonight is already gone, and that is the strange truth about every single star that you have ever seen. Really?';
  const s = splitScript(text);
  assert.equal(s.join(' '), text);
  assert.equal(s[0], 'Stop. Look up now!');
  assert.ok(s.every((x) => x.split(' ').length <= 20));
});

test('scenes follow the voice without gaps', () => {
  const words = ['a', 'b', 'c', 'd'].map((word, i) => ({ word, start: i + 0.5, end: i + 1 }));
  assert.deepEqual(sceneTimes(['a b', 'c d'], words, 5), [{ start: 0, end: 2.5 }, { start: 2.5, end: 5 }]);
});

test('NASA: big, unused, uncopyrighted photos from the NASA host only', () => {
  const it = (id, x = {}, l = {}) => ({ data: [{ nasa_id: id, center: 'JPL', title: 'Neptune Rings', description: '', ...x }], links: [{ href: `https://images-assets.nasa.gov/${id} a.jpg`, render: 'image', width: 1500, height: 1200, size: 1, ...l }] });
  const items = [it('c', { description: 'Copyright Someone' }), it('s', {}, { width: 300 }), it('h', {}, { href: 'https://evil.com/a.jpg' }), it('u'), it('people', { center: 'KSC' }), it('other', { title: 'Saturn' }), it('ok')];
  assert.deepEqual(pickNasa(items, new Set(['u']), 'Neptune planet'), { id: 'ok', url: 'https://images-assets.nasa.gov/ok%20a.jpg' });
  assert.equal(pickNasa([], new Set(), 'Neptune'), null);
  assert.equal(pickNasa(items, new Set(), ''), null);
});

test('only Wikipedia pages about the topic are used', () => {
  assert.ok(related('Rings of Saturn', "The real reason Saturn's rings are disappearing"));
  assert.ok(!related('Real Sound: Kaze no Regret', "The real reason Saturn's rings are disappearing"));
  assert.ok(related('Olympus Mons', 'Olympus Mons, the tallest volcano'));
});

test('an empty script is refused, and every move ends at full size', () => {
  assert.throws(() => tidyScript({ title: 't', hook: '', hashtags: [], highlight_words: [], scenes: [{ say: ' ', show: '', search: '' }] }), /no script/);
  for (const i of [0, 1, 2]) assert.match(sceneFilter(i, 3), /1080[x:]1920/);
});

test('fresh news facts: recent posts become facts with a credit; too few give none', () => {
  const p = (n, source = 'youtube') => ({ source, title: `Post ${n}`, date: '2026-12-01', engagement: `${n} views`, summary: `fact ${n}` });
  assert.equal(recentFacts([p(1), p(2)]), null);
  const f = recentFacts([p(1), p(2, 'hackernews'), p(3), { source: 'reddit', title: 'empty' }]);
  assert.equal(f.recent, true);
  assert.equal(f.credit, 'Facts: posts from the last 30 days (youtube, hackernews)');
  assert.equal(f.text.split('\n')[0], 'Post 1 (youtube, 2026-12-01, 1 views): fact 1');
});

test('new studio options are limited: long videos, picture rate, moving scenes, size', () => {
  const l = cleanMade({ shape: 'long', seconds: 99999, every: 1, animate: 9, resolution: '8k', approve: 'yes', pictures: 'real', quality: 'x', styleText: 'a'.repeat(900) });
  assert.deepEqual([l.shape, l.seconds, l.every, l.animate, l.resolution, l.approve, l.pictures, l.quality, l.styleText.length], ['long', 3600, 2, 5, '1080', false, 'real', 'standard', 400]);
  assert.equal(cleanMade({ shape: 'long', seconds: 10 }).seconds, 120);
  assert.equal(cleanMade({ shape: 'odd', every: 4, animate: 2, resolution: '4k', approve: true }).shape, 'short');
  assert.deepEqual(Object.values(cleanMade({ every: 4, animate: 2, resolution: '4k', approve: true })).slice(-4), [false, false, true, '4k']);
});

test('a scene keeps its index even when it gets no time', () => {
  const words = ['a', 'b', 'c'].map((word, i) => ({ word, start: i, end: i + 0.5 }));
  const t = sceneTimes(['a', 'b', 'c'], words.slice(0, 2), 3);
  assert.equal(t.length, 3);
  assert.deepEqual(t[2], { start: 3, end: 3 });
});

test('camera moves fit any frame, and a chosen framing is used', () => {
  for (const i of [0, 1, 2]) assert.match(sceneFilter(i, 3, { w: 1920, h: 1080 }), /1920[x:]1080/);
  assert.equal(sceneFilter(5, 2, { w: 1920, h: 1080 }, 'still'), 'scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1');
  assert.match(sceneFilter(0, 2, undefined, 'pan'), /crop=1080:1920:x=/);
  assert.match(sceneFilter(0, 2, undefined, 'out'), /1\.14-0\.14/);
});

test('narration in pieces: one per speaker turn, long text split, every speaker gets a voice', () => {
  const sc = [{ say: 'Hello there.', speaker: 'narrator' }, { say: 'I am Rex.', speaker: 'Rex' }, { say: 'And I am Ana.', speaker: 'Ana' }, { say: 'Back to me.', speaker: '' }];
  assert.deepEqual(voiceParts(sc, false).map((p) => p.text), ['Hello there. I am Rex. And I am Ana. Back to me.']);
  const parts = voiceParts(sc, true);
  assert.deepEqual(parts.map((p) => p.who), ['narrator', 'rex', 'ana', 'narrator']);
  assert.deepEqual(speakers(parts, 'man'), { narrator: 'man', rex: 'deep', ana: 'woman' });
  assert.equal(voiceParts([{ say: 'a'.repeat(600) }, { say: 'b'.repeat(600) }], false).length, 2);
});

test('only free licences are used for real photos', () => {
  for (const l of ['Public domain', 'CC BY-SA 4.0', 'CC0', 'CC BY 2.0', 'PD-US']) assert.ok(freeLicense(l), l);
  for (const l of ['CC BY-NC-SA 4.0', 'CC BY-ND 3.0', 'Fair use', '', 'All rights reserved']) assert.ok(!freeLicense(l), l);
});

test('cards and motion graphics: words wrap, a card shows the big words first', () => {
  assert.equal(wrap('NOVEMBER 1863 GETTYSBURG', 14), 'NOVEMBER 1863\nGETTYSBURG');
  const sc = { say: 'In November 1863 Lincoln traveled to Gettysburg by train.', graphic: 'November 1863' };
  assert.equal(cardText(sc, 0), 'NOVEMBER 1863');
  assert.equal(cardText(sc, 1), 'TO GETTYSBURG BY TRAIN.');
});

test('a character description is added only to scenes that name the character', () => {
  const cast = [{ name: 'Mara the hunter', look: 'tall woman, fur cloak' }];
  assert.equal(withCast('Mara stretches a hide', cast), 'Mara stretches a hide. Mara the hunter: tall woman, fur cloak');
  assert.equal(withCast('A frozen river', cast), 'A frozen river');
});

test('review numbers: pace, pauses, and how long a still picture stays', () => {
  const words = [{ word: 'a', start: 0, end: 0.4 }, { word: 'b', start: 2, end: 2.4 }, { word: 'c', start: 2.5, end: 3 }];
  const m = measure({ clips: [{ start: 0, end: 4, title: 't' }], scenes: [{ start: 0, end: 4, say: 'a b c', shots: [{ kind: 'image' }, { kind: 'video' }] }] }, words);
  assert.equal(m.longestPause, 1.6);
  assert.equal(m.pausesOverOneSecond, 1);
  assert.equal(m.longestStill, 2);
  assert.equal(m.moving, 1);
  assert.equal(m.firstThreeSeconds, 'a b c');
});

test('Smart+: the judge mixes its opening score in, rewrites headlines and re-sorts', () => {
  const picked = [{ score: 80, hook: 'old', title: 'A', signals: {} }, { score: 60, hook: 'old2', title: 'B', signals: {} }];
  const out = applyJudge(picked, [{ n: 1, hook_score: 20, hook: 'New one', title: '' }, { n: 2, hook_score: 100, hook: 'Wow', title: 'B2' }]);
  assert.deepEqual(out.map((c) => [c.score, c.hook, c.title]), [[80, 'Wow', 'B2'], [50, 'New one', 'A']]);
});
