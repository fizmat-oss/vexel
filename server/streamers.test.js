import test from 'node:test';
import assert from 'node:assert/strict';
import * as streamers from './streamers.js';
import * as pc from './peakcut.js';

test('parseStreamerInput normalizes Twitch, YouTube, and Kick URLs and bare handles', () => {
  const tw = streamers.parseStreamerInput('https://www.twitch.tv/XQC');
  assert.deepEqual(tw, { platform: 'twitch', handle: 'xqc', url: 'https://www.twitch.tv/xqc', blurTarget: 'streamer_twitch_xqc' });

  const yt = streamers.parseStreamerInput('https://youtube.com/@IShowSpeed');
  assert.equal(yt.platform, 'youtube');
  assert.equal(yt.handle, 'ishowspeed');
  assert.match(yt.url, /\/live$/);

  const kk = streamers.parseStreamerInput('https://kick.com/AdinRoss');
  assert.deepEqual(kk, { platform: 'kick', handle: 'adinross', url: 'https://kick.com/adinross', blurTarget: 'streamer_kick_adinross' });

  const bare = streamers.parseStreamerInput('@KaiCenat', 'twitch');
  assert.equal(bare.platform, 'twitch');
  assert.equal(bare.handle, 'kaicenat');

  assert.throws(() => streamers.parseStreamerInput('https://example.com/nope'));
});

test('streamer CRUD, 3-stage toggles, global Stop-All, and dashboard KPIs work cleanly', () => {
  const handle = `test_str_${Date.now()}`;
  const added = streamers.addOrUpdate({ input: handle, platform: 'kick', uqPreset: 'classic', segmentMinutes: 5, minScore: 72 });
  assert.equal(added.platform, 'kick');
  assert.equal(added.segmentMinutes, 5);
  assert.equal(added.minScore, 72);
  assert.equal(added.recordOn, true);
  assert.equal(added.editOn, true);
  assert.equal(added.publishOn, false);

  const toggled = streamers.setStages({ id: added.id, recordOn: false, publishOn: true });
  assert.equal(toggled.recordOn, false);
  assert.equal(toggled.publishOn, true);

  const stopped = streamers.stopAll(true);
  assert.equal(stopped.globalStop, true);
  const dash = streamers.dashboard();
  assert.equal(dash.globalStop, true);
  assert.ok(dash.streamers.some((s) => s.id === added.id));

  streamers.stopAll(false);
  streamers.remove(added.id);
  assert.ok(!streamers.list().some((s) => s.id === added.id));
});

test('PeakCut 4-axis AI scoring, chat spike lines, and fallback fillAxes work without regressions', () => {
  const words = 'One two three four. Five six seven eight.'.split(' ').map((word, i) => ({ word, start: i * 0.5, end: i * 0.5 + 0.4 }));
  const chat = [...Array(20).fill(1)];
  chat[2] = 45; chat[3] = 52;
  const lines = pc.makeLines(words, [], { chat });
  assert.equal(lines[1].chatSpike, true);
  assert.match(pc.formatLines(lines), /\(CHAT\) Five/);

  const t = pc.tidy({
    title: 'Insane clutch', score: 84, reason: 'Huge reaction', hook: 'NO WAY',
    chat_score: 92, emotion_score: 88, thought_score: 79, silence_score: 91, adult18: true,
  });
  assert.equal(t.chatScore, 92);
  assert.equal(t.emotionScore, 88);
  assert.equal(t.thoughtScore, 79);
  assert.equal(t.silenceScore, 91);
  assert.equal(t.adult18, true);

  const filled = pc.fillAxes({ start: 0, end: 4, score: 70 }, { words, zs: [0, 0, 2.5, 0], chat });
  assert.ok(filled.chatScore >= 50 && filled.emotionScore >= 50 && filled.silenceScore >= 50 && filled.thoughtScore === 70);
});
