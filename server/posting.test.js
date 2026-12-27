import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-night-'));
process.env.GROWTHLAB_POSTS = path.join(root, 'posts');
process.env.GROWTHLAB_SETTINGS = path.join(root, 'settings.json');
process.env.CLIPNAUT_FIREFOX_KNOWN = path.join(root, 'firefox-accounts.json'); // never the user's own list
fs.writeFileSync(process.env.GROWTHLAB_SETTINGS, JSON.stringify({ youtubeAccounts: [{ id: 'A', title: 'Mine' }] }));
const guard = await import('./guard.js'), results = await import('./results.js'), ap = await import('./autopost.js'), control = await import('./control.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const ID = '22222222-2222-2222-2222-222222222222', DIR = path.join(root, 'posts', ID);
const put = (x) => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(path.join(DIR, 'video.mp4'), 'x'); fs.writeFileSync(path.join(DIR, 'post.json'), JSON.stringify({ id: ID, createdAt: 1, status: 'review', yt: [], tt: {}, results: {}, errors: {}, title: 'T', ...x })); };
const get = () => ap.posts().find((p) => p.id === ID);

test('guard: twins, blocked words and AI mistakes are found; normal texts pass', () => {
  const text = 'the slowest spaceship ever built would need eighty thousand years to reach the next star from here today';
  assert.deepEqual(guard.textProblems({ title: 'A', text }, [{ title: 'B', text: 'something else entirely about cats and their funny little naps in the afternoon sun' }]), []);
  assert.match(guard.textProblems({ title: 'A', text }, [{ title: 'B', text: `well ${text} my friends` }])[0], /Looks the same as "B"/);
  assert.match(guard.textProblems({ title: 'Cat kills time' }, [], 'kills, foo')[0], /kills/);
  assert.deepEqual(guard.textProblems({ title: 'Skills' }, [], 'kills'), []);
  assert.equal(guard.textProblems({ title: 'As an AI language model' }, []).length, 1);
});

test('guard: a silent black video is caught, a normal one is not', async () => {
  const mk = (name, v, a) => execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', v, '-f', 'lavfi', '-i', a, '-t', '7', '-pix_fmt', 'yuv420p', path.join(root, name)]);
  mk('bad.mp4', 'color=black:s=180x320:r=10', 'anullsrc');
  mk('ok.mp4', 'testsrc=s=180x320:r=10', 'sine=300');
  const bad = await guard.check(path.join(root, 'bad.mp4'), { title: 'x' }, [], '');
  assert.equal(bad.length, 2, bad.join());
  assert.deepEqual(await guard.check(path.join(root, 'ok.mp4'), { title: 'x' }, [], ''), []);
});

test('a post the guard stopped is never scheduled by an automation', () => {
  const a = ap.saveAutomation({ times: ['10:00'], yt: ['A'], auto: true });
  put({ autoId: a.id, at: Date.now() + 1e7, yt: ['A'], problems: ['Almost silent.'] });
  ap.plan(a, get());
  assert.equal(get().status, 'review');
  put({ autoId: a.id, at: Date.now() + 1e7, yt: ['A'], problems: [] });
  ap.plan(a, get());
  assert.equal(get().status, 'scheduled');
});

test('an old extension gets nothing (it lost captions), a new one does', () => {
  put({ status: 'handoff', handoffAt: Date.now(), ext: ['@x'], extAuto: true, at: Date.now() });
  assert.equal(ap.extNext({ account: '@x' }).id, null);
  assert.equal(ap.extNext({ account: '@x', version: '1.1' }).id, null);
  const list = control.problems({ posts: ap.posts(), automations: [], seen: ap.seen(), disk: 1e12, voice: null });
  assert.match(list[0].text, /Reload the extension/);
  assert.equal(ap.extNext({ account: '@x', version: '1.2', browser: 'firefox' }).id, ID);
});

test('problems: silent Chrome, full disk, closed VoiceStudio; nothing when all is well', () => {
  const now = Date.now(), p = { id: '1', status: 'scheduled', at: now + 1000, extAuto: true, ext: ['@x'], results: {} };
  const ids = (x) => control.problems({ posts: [p], automations: [{ on: true }], seen: [], disk: 1e12, voice: { running: true }, now, ...x }).map((y) => y.id);
  assert.deepEqual(ids({}), ['ext-x']);
  assert.deepEqual(ids({ seen: [{ account: 'X', at: now - 1000, old: false }] }), []);
  assert.deepEqual(ids({ seen: [{ account: 'X', at: now - 1000 }], disk: 1e9, voice: { running: false } }), ['disk', 'voice']);
});

test('problems: a silent Firefox account says Firefox (not Chrome), and a failed Firefox start is shown for 30 minutes', () => {
  const now = Date.now(), p = { id: '1', status: 'handoff', at: now - 10 * 60000, handoffAt: now - 10 * 60000, extAuto: true, ext: ['@x', '@y'], results: {} };
  const list = (x, posts = [p]) => control.problems({ posts, automations: [], seen: [], disk: 1e12, voice: null, now, ...x });
  // Not due yet: Firefox is closed on purpose (it opens when work is due), so only Chrome's silence is a problem.
  assert.deepEqual(list({ firefoxKnown: { x: now } }, [{ ...p, status: 'scheduled', at: now + 3600000 }]).map((y) => y.id), ['ext-y']);
  assert.deepEqual(list({ firefoxKnown: { x: now } }, [{ ...p, handoffAt: now - 60000 }]).map((y) => y.id), ['ext-y']); // handed out 1 min ago: Firefox is still opening
  const texts = list({ firefoxKnown: { x: now } }).map((y) => y.text);
  assert.match(texts[0], /^Firefox for TikTok @x is not answering/);
  assert.match(texts[1], /^Chrome for TikTok @y is not answering/);
  assert.match(list({ seen: [{ account: '@y', at: now - 10 * 60000, browser: 'firefox' }] }).find((y) => y.id === 'ext-y').text, /^Firefox/);
  const err = { text: 'Firefox is open without the add-on.', at: now - 60000 };
  const out = [{ account: '@x', reason: 'logged out' }, { account: '@retired', reason: 'its Firefox container was deleted' }];
  assert.deepEqual(list({ firefoxExpired: out }).map((y) => y.id).filter((id) => id.startsWith('ff-exp')), ['ff-exp-x']); // nothing posts to @retired any more
  assert.ok(list({ firefoxError: err }).some((y) => y.id === 'firefox'));
  assert.ok(!list({ firefoxError: { ...err, at: now - 31 * 60000 } }).some((y) => y.id === 'firefox'));
});

test('the Firefox add-on is remembered as Firefox when it asks for work', () => {
  ap.extNext({ account: '@ff_only', version: '1.3.8', browser: 'firefox' });
  ap.extNext({ account: '@chrome_only', version: '1.3.8' });
  const by = Object.fromEntries(ap.seen().map((s) => [s.account, s.browser]));
  assert.equal(by['@ff_only'], 'firefox');
  assert.equal(by['@chrome_only'], 'chrome');
});

test('problems: an old yt-dlp is pointed out, a fresh or unknown one is not', () => {
  const now = Date.UTC(2026, 10, 27), ids = (tools) => control.problems({ posts: [], automations: [], seen: [], disk: 1e12, voice: null, tools, now }).map((y) => y.id);
  assert.equal(control.ytdlpAge('2026.10.26', now), 32);
  assert.equal(control.ytdlpAge('2026.09.01.233419', now), 87); // nightly builds add a time
  assert.equal(control.ytdlpAge('yes', now), null);
  assert.deepEqual(ids({ ffmpeg: true, ytdlp: true, ytdlpVersion: '2026.10.26' }), []);
  assert.deepEqual(ids({ ffmpeg: true, ytdlp: true, ytdlpVersion: '2026.09.01' }), ['tool-ytdlp-old']);
  assert.deepEqual(ids({ ffmpeg: true, ytdlp: true, ytdlpVersion: '' }), []);
});

test('moving a post needs a future time; cleaning keeps the history', () => {
  put({ status: 'scheduled', at: Date.now() + 1e7 });
  assert.throws(() => ap.move({ id: ID, at: 5 }), /future/);
  const at = Date.now() + 5e7;
  assert.equal(ap.move({ id: ID, at }).at, at);
  assert.equal(ap.dropVideo(ID), 0); // not posted yet
  put({ status: 'posted' });
  assert.equal(ap.dropVideo(ID), 1);
  assert.ok(get().videoGone && !fs.existsSync(path.join(DIR, 'video.mp4')));
  assert.throws(() => ap.videoPath(ID), /cleaned/);
});

test('a scheduled post whose video file is gone fails on its own, without stopping Clipnaut', async () => {
  put({ status: 'scheduled', at: Date.now() - 1000, yt: ['A'] });
  fs.rmSync(path.join(DIR, 'video.mp4'));
  ap.tick();
  for (let i = 0; i < 50 && get().status !== 'error'; i++) await new Promise((ok) => setTimeout(ok, 20));
  assert.equal(get().status, 'error');
  await new Promise((ok) => setTimeout(ok, 100)); // a stray stream error would end the test process here
});

test('AI automations keep their own ideas, one per line', () => {
  const a = ap.saveAutomation({ times: ['10:00'], yt: ['A'], source: 'ai', niche: 'space', ideas: 'one\n\n two ', made: { tone: 'scary', topic: 'ignored' } });
  assert.deepEqual([a.ideas, a.made.tone, a.made.topic], [['one', 'two'], 'scary', '']);
  assert.deepEqual(ap.saveAutomation({ ...a }).ideas, ['one', 'two']);
  assert.throws(() => ap.saveAutomation({ times: ['10:00'], yt: ['A'], source: 'ai' }), /niche/);
});

test('channel watcher: a check is due once a check time has passed since the last one', () => {
  const at = (d, h, m = 0) => new Date(2026, 10, 27 + d, h, m).getTime(), now = at(0, 15, 44);
  assert.equal(ap.dueCheck(ap.EVERY_5_HOURS, at(0, 14, 0), now), true); // 15:00 passed since
  assert.equal(ap.dueCheck(ap.EVERY_5_HOURS, at(0, 15, 1), now), false); // already checked after 15:00
  assert.equal(ap.dueCheck(['10:00'], at(-3, 12), at(0, 9, 58)), true); // the PC was off: yesterday's 10:00 counts once
  assert.equal(ap.dueCheck(['10:00'], at(-1, 10, 30), at(0, 9, 58)), false);
  // Every 2 days at 10:00: not the next day, then the day after (also when the last check ran late).
  assert.equal(ap.dueCheck(['10:00'], at(-1, 10, 5), at(0, 10, 30), 2), false);
  assert.equal(ap.dueCheck(['10:00'], at(-2, 15, 0), at(0, 10, 30), 2), true);
  assert.equal(ap.dueCheck(['10:00'], at(-6, 10, 0), at(0, 10, 30), 7), false);
  assert.equal(ap.dueCheck(['10:00'], at(-7, 10, 0), at(0, 10, 30), 7), true);
  assert.equal(new Date(ap.nextCheck({ checks: ['10:00'], checkDays: 2, checkedAt: at(0, 10, 2) }, at(0, 11))).getDate(), 29);
});

test('channel watcher: older videos fill a check, most viewed first, one channel after another', () => {
  const a = { since: Date.parse('2026-11-27T08:00:00Z'), free: false, maxMinutes: 30, used: ['usedOld'], make: { language: '' } };
  const v = (id, channelId, views, x) => ({ id, title: id, channelId, publishedAt: '2026-10-01T09:00:00Z', seconds: 600, live: 'none', license: 'youtube', views, ...x });
  const list = [v('a1', 'A', 100), v('a2', 'A', 900), v('a3', 'A', 500), v('b1', 'B', 50), v('usedOld', 'B', 9999), v('aNew', 'A', 5, { publishedAt: '2026-11-27T09:00:00Z' }), v('bShort', 'B', 800, { seconds: 30 })];
  assert.deepEqual(ap.pickOlder(list, a, 3).map((x) => x.id), ['a2', 'b1', 'a3']);
  assert.deepEqual(ap.pickOlder(list, { ...a, free: true }, 3), []);
});

test('channel watcher: only new long videos it may use, oldest first', () => {
  const a = { since: Date.parse('2026-11-27T08:00:00Z'), free: false, maxMinutes: 30, used: ['used'], make: { language: '' } };
  const v = (id, published, x) => ({ id, title: id, publishedAt: published, seconds: 600, live: 'none', license: 'youtube', views: 1, ...x });
  const list = [v('later', '2026-11-27T12:00:00Z'), v('first', '2026-11-27T09:00:00Z'), v('old', '2026-11-26T09:00:00Z'), v('short', '2026-11-27T10:00:00Z', { seconds: 50 }),
    v('live', '2026-11-27T10:00:00Z', { live: 'live' }), v('used', '2026-11-27T10:00:00Z'), v('tooLong', '2026-11-27T10:00:00Z', { seconds: 3600 })];
  assert.deepEqual(ap.pickUploads(list, a).map((x) => x.id), ['first', 'later']);
  assert.deepEqual(ap.pickUploads(list, { ...a, free: true }).map((x) => x.id), []); // none is marked free to reuse
});

test('channel watcher settings: channels needed, every 5 hours by default, no posting times when posting as soon as ready', () => {
  assert.throws(() => ap.saveAutomation({ times: ['10:00'], yt: ['A'], source: 'uploads' }), /channel/);
  const a = ap.saveAutomation({ yt: ['A'], source: 'uploads', channels: '@mine', asap: true });
  assert.deepEqual([a.checks, a.asap, a.pilot, a.checkDays, a.perCheck, a.older], [ap.EVERY_5_HOURS, true, 'suggest', 1, 1, false]);
  const b = ap.saveAutomation({ ...a, channels: Array.from({ length: 20 }, (_, i) => `@c${i}`).join(','), checkDays: 2, perCheck: 9, older: true });
  assert.deepEqual([b.channels.length, b.checkDays, b.perCheck, b.older], [15, 2, 5, true]);
  assert.equal(ap.saveAutomation({ ...a, checkDays: 5 }).checkDays, 1);
  assert.deepEqual(ap.saveAutomation({ ...a, checks: ['09:30', '21:00', 'bad'] }).checks, ['09:30', '21:00']);
  assert.throws(() => ap.saveAutomation({ yt: ['A'], source: 'uploads', channels: '@mine' }), /time of day/);
});

test('ideas from the trend radar go first in line, once, and only to AI automations', () => {
  const a = ap.saveAutomation({ times: ['10:00'], yt: ['A'], source: 'ai', niche: 'space', ideas: 'old' });
  ap.addIdea({ id: a.id, idea: ' Mars 2 crash ' });
  ap.addIdea({ id: a.id, idea: 'mars 2 CRASH' });
  assert.deepEqual(ap.automations().find((x) => x.id === a.id).ideas, ['Mars 2 crash', 'old']);
  const clips = ap.saveAutomation({ times: ['10:00'], yt: ['A'] });
  assert.throws(() => ap.addIdea({ id: clips.id, idea: 'x' }), /AI videos/);
  assert.throws(() => ap.addIdea({ id: a.id, idea: '  ' }), /idea/);
});

test('TikTok matching: by words, else by time, never an older video', () => {
  const at = 1e12, v = [{ id: 'old', caption: 'the slowest spaceship ever built', at: at - 9e7 }, { id: 'new', caption: 'video', at: at + 60000 }, { id: 'w', caption: 'the slowest spaceship ever built wow', at: at + 9e5 }];
  assert.equal(results.matchTikTok({ caption: 'The slowest spaceship ever built' }, at, v).id, 'w');
  assert.equal(results.matchTikTok({ caption: 'other words here' }, at, v).id, 'new');
  assert.equal(results.matchTikTok({ caption: 'other' }, at + 9e9, v), null);
});

test('results are grouped, and winners need enough videos', () => {
  const rows = {};
  for (let i = 0; i < 6; i++) results.record(rows, `${ID}|A${i}`, { platform: 'YouTube', views: i * 10, likes: 1, comments: 0 }, 1e12);
  results.record(rows, `${ID}|A0`, { views: 7 }, 1e12 + 1);
  assert.equal(rows[`${ID}|A0`].history.length, 2);
  put({ status: 'posted', postedAt: 1e12, seconds: 30, autoId: 'z', automation: 'Z' });
  fs.writeFileSync(path.join(root, 'posts', 'results.json'), JSON.stringify({ last: 1, rows }));
  const r = results.report(ap.posts());
  assert.deepEqual([r.total.videos, r.total.views, r.lengths[0].name], [6, 157, '20-35 s']);
  assert.ok(results.winners(ap.posts(), 'z').length > 0 && results.winners(ap.posts(), 'none').length === 0);
  const one = results.report(ap.posts(), 'YouTube A3');
  assert.deepEqual([one.rows.length, one.channels.length, one.best[0].views, one.timeline.at(-1).views], [1, 6, 30, 30]);
  assert.equal(r.timeline.at(-1).views, 157); // A0 counts with its newest reading
});

test('timeline: each video counts from its first reading, with its latest number', () => {
  const rows = [{ history: [[0, 5], [3.6e6, 9]] }, { history: [[3.6e6, 2]] }];
  assert.deepEqual(results.timeline(rows).map((p) => p.views), [5, 11]);
});

test('the Telegram report puts failed posts with one cause on one line', () => {
  const post = (id, errors) => ({ id, title: id, status: 'error', errors });
  const bad = control.problems({ posts: [post('a', { 'ext:@x': 'Stopped.' }), post('b', { 'ext:@y': 'Stopped.' }), post('c', { 'ext:@x': 'Stopped.' })], automations: [], seen: [], disk: 1e12, voice: null });
  assert.deepEqual(control.alertLines(bad), ['• 2 posts, @x: Stopped.', '• "b": Stopped.']);
});

test('alerts: red for what stops posting, orange for one thing that failed, red first', () => {
  const now = Date.now(), list = control.problems({ posts: [{ id: 'a', title: 'a', status: 'error', errors: { 'ext:@x': 'Stopped.' } }], automations: [{ id: 'z', name: 'GTA', on: true, error: 'No good moment.' }], seen: [], disk: 1e9, voice: { running: false }, now });
  assert.deepEqual(list.map((p) => [p.id.split('-')[0], p.level]), [['disk', 'bad'], ['post', 'warn'], ['auto', 'warn'], ['voice', 'warn']]);
  assert.match(control.alertText(list), /^🔴 [^\n]+\n• Only 1\.0 GB[^\n]+\n\n🟠 [^\n]+\n• "a": Stopped\.\n• Automation "GTA"/);
  assert.ok(!control.alertText(list.slice(1)).includes('🔴'));
  assert.equal(control.alertText([]), '');
});
