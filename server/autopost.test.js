import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-posts-'));
process.env.GROWTHLAB_POSTS = path.join(root, 'posts');
process.env.GROWTHLAB_SETTINGS = path.join(root, 'settings.json');
process.env.CLIPNAUT_FIREFOX_KNOWN = path.join(root, 'firefox-accounts.json'); // never the user's own list
process.env.CLIPNAUT_FIREFOX_PROFILES = path.join(root, 'no-firefox'); // Firefox posting off here: Chrome gets every account
fs.writeFileSync(process.env.GROWTHLAB_SETTINGS, JSON.stringify({ youtubeAccounts: [{ id: 'A', title: 'Mine' }] }));
const ap = await import('./autopost.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const ID = '11111111-1111-1111-1111-111111111111', TT = 'a'.repeat(24), DIR = path.join(root, 'posts', ID);
const put = (x) => {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(path.join(DIR, 'video.mp4'), 'x');
  fs.writeFileSync(path.join(DIR, 'post.json'), JSON.stringify({ id: ID, createdAt: 1, status: 'review', yt: [], tt: {}, results: {}, errors: {}, ...x }));
};
const get = () => ap.posts().find((p) => p.id === ID);

test('a yt-dlp name lookup failure counts as no internet, a missing video does not', () => {
  assert.ok(ap.isOffline("yt-dlp failed: Unable to download API page: Failed to resolve 'www.youtube.com' ([Errno 11002] getaddrinfo failed)"));
  assert.ok(!ap.isOffline('yt-dlp failed: ERROR: [youtube] x: This video is not available'));
  assert.ok(ap.isOffline('Could not reach https://integrate.api.nvidia.com/v1: Connect Timeout Error'));
});

test('a used-up search tries other orders, then longer periods', () => {
  const s = ap.searchSteps(30);
  assert.deepEqual(s[0], { days: 30, order: null });
  assert.deepEqual(s.map((x) => x.days), [30, 30, 30, 90, 90, 90, 365, 365, 365]);
  assert.deepEqual(ap.searchSteps(365), [{ days: 365, order: null }, { days: 365, order: 'relevance' }, { days: 365, order: 'date' }]);
});

test('a post saved twice with the same time stamp is never read stale', () => {
  put({ title: 'old' });
  const f = path.join(DIR, 'post.json');
  fs.utimesSync(f, 1000, 1000);
  assert.equal(get().title, 'old');
  ap.edit({ id: ID, title: 'new', action: 'draft' });
  fs.utimesSync(f, 1000, 1000); // Windows can give both writes the same time
  assert.equal(get().title, 'new');
});

test('"Post again" waits while a Chrome is still uploading, so a TikTok is never handed out twice', () => {
  put({ status: 'error', title: 'T', ext: ['@x', '@y'], extAuto: true, claims: { '@x': Date.now() - 60000, '@y': Date.now() - 60000 }, errors: { 'ext:@x': 'Nothing was posted.' } });
  assert.deepEqual(ap.uploading(get()), ['@y']); // @x answered (failed), @y is still busy
  assert.throws(() => ap.edit({ id: ID, title: 'T', ext: '@x, @y', extAuto: true, action: 'now' }), /still posting this to @y/);
  put({ status: 'error', title: 'T', ext: ['@x'], extAuto: true, claims: { '@x': Date.now() - 45 * 60000 }, errors: {} }); // Chrome went quiet long ago
  assert.deepEqual(ap.uploading(get()), []);
});

test('what the AI writes is cut to the limits and cleaned', () => {
  const w = ap.tidyWriting({ title: `<b>${'x'.repeat(200)}`, description: 'a <b>', tags: ['#one', 'one', ...Array(80).fill().map((_, i) => `tag number ${i}`)], caption: 'hi\n#x' });
  assert.equal(w.title.length, 100);
  assert.ok(!/[<>]/.test(w.title + w.description) && w.tags.length < 520 && w.tags.startsWith('one, tag') && w.caption === 'hi #x');
});

test('slots: next free time, skipping used ones and the past', () => {
  const now = +new Date(2026, 10, 24, 13, 0), at = (d, h) => +new Date(2026, 10, d, h, 0);
  assert.equal(ap.nextSlot({ times: ['18:00', '09:00'] }, [], now), at(24, 18));
  assert.equal(ap.nextSlot({ times: ['18:00', '09:00'] }, [at(24, 18)], now), at(25, 9));
  assert.equal(ap.nextSlot({ times: ['09:00'], every: 'week', weekdays: [5] }, [], now), at(27, 9)); // 24 Nov 2026 is a Tuesday
  assert.equal(ap.nextSlot({ times: ['09:00'], every: 'month', monthdays: [28] }, [], now), at(28, 9));
});

test('nothing is scheduled without an account, a TikTok agreement, or a future time', () => {
  put({});
  const b = { id: ID, title: 'T', action: 'schedule', at: Date.now() + 1e6 };
  assert.throws(() => ap.edit(b), /account/);
  assert.throws(() => ap.edit({ ...b, yt: ['gone'] }), /no longer connected/);
  assert.throws(() => ap.edit({ ...b, tt: { [TT]: { privacy: 'PUBLIC_TO_EVERYONE' } } }), /agree/);
  assert.throws(() => ap.edit({ ...b, yt: ['A'], at: 5 }), /future/);
  assert.equal(get().status, 'review');
  assert.equal(ap.edit({ ...b, yt: ['A'] }).status, 'scheduled');
});

test('a post missed by hours is not posted late, and future ones wait', () => {
  put({ status: 'scheduled', at: 1000 });
  ap.tick(1000 + 7 * 3600000);
  assert.match(get().error, /Missed/);
  put({ status: 'scheduled', at: 9e12 });
  ap.tick(Date.now());
  assert.equal(get().status, 'scheduled');
});

test('accounts that already got the video are skipped', async () => {
  put({ status: 'scheduled', at: 1000, yt: ['A'], results: { A: { url: 'u' } } });
  ap.tick(2000);
  ap.tick(2000); // a second tick must not start it again
  for (let i = 0; i < 50 && get().status !== 'posted'; i++) await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual([get().status, get().results], ['posted', { A: { url: 'u' } }]);
});

test('automations need a time and an account, drop any TikTok agreement, and pick the best clips', () => {
  assert.throws(() => ap.saveAutomation({ times: [], yt: ['A'] }), /time/);
  assert.throws(() => ap.saveAutomation({ times: ['25:00'], yt: ['A'] }), /time/);
  assert.throws(() => ap.saveAutomation({ times: ['10:00'] }), /account/);
  const a = ap.saveAutomation({ times: ['10:00'], tt: { [TT]: { privacy: 'PUBLIC_TO_EVERYONE', consent: true } }, minScore: 50, max: 1 });
  assert.equal(a.tt[TT].consent, false);
  assert.deepEqual(ap.pickClips(a, { clips: [{ score: 60, version: 1 }, { score: 90, version: 1 }, { score: 95 }, { score: 10, version: 1 }] }).map((c) => c.i), [1]);
});

test('niche automations need a niche or channel, and days', () => {
  const b = { times: ['10:00'], yt: ['A'], source: 'outlier' };
  assert.throws(() => ap.saveAutomation(b), /niche/);
  assert.throws(() => ap.saveAutomation({ ...b, source: 'channels' }), /channel/);
  assert.throws(() => ap.saveAutomation({ ...b, niche: 'x', every: 'week' }), /day/);
  const a = ap.saveAutomation({ ...b, niche: 'space, ocean', make: { minLen: 30, maxLen: 60 } });
  assert.deepEqual([a.niche, a.free, a.auto, a.make.maxLen], [['space', 'ocean'], true, false, 60]);
  const long = ap.saveAutomation({ ...a, make: { minLen: 600, maxLen: 5000 } }).make;
  assert.deepEqual([long.minLen, long.maxLen], [600, 1200]);
  ap.saveAutomation(a);
  assert.equal(ap.saveAutomation({ ...a, name: 'N' }).id, a.id);
});

test('videos are ranked by the chosen way; used, short, too long and wrong-language ones are left out', () => {
  const a = { source: 'outlier', used: ['u'], maxMinutes: 30, make: { language: 'en' } };
  const v = (id, x) => ({ id, title: 'Space facts', seconds: 600, views: 1, subscribers: 1, breakout: 1, language: '', ...x });
  const list = [v('u', { breakout: 99 }), v('short', { seconds: 60, breakout: 99 }), v('long', { seconds: 9000, breakout: 99 }), v('hi', { language: 'hi', breakout: 99 }), v('b', { breakout: 5, language: 'en-US' }), v('p', { views: 9 }), v('s', { subscribers: 9 })];
  const first = (source) => ap.rankVideos(list, { ...a, source })[0].id;
  assert.deepEqual([first('outlier'), first('popular'), first('author')], ['b', 'p', 's']);
  assert.equal(ap.rankVideos(list, a).length, 3);
  assert.equal(ap.rankVideos([v('es', { title: 'Datos del espacio que te sorprenderán' }), v('hi', { title: 'अंतरिक्ष के तथ्य' }), v('ok')], a).map((x) => x.id).join(), 'ok');
});

test('titles: the alphabet must fit the chosen language', () => {
  assert.ok(ap.titleFits('10 Space Facts', 'en') && ap.titleFits('12345', 'en'));
  assert.ok(!ap.titleFits('Los planetas más raros', 'en') && !ap.titleFits('अंतरिक्ष space facts', 'en'));
  assert.ok(ap.titleFits('Факты о космосе', 'ru') && !ap.titleFits('Space facts', 'ru'));
  assert.ok(ap.titleFits('Los planetas más raros', 'es'));
});

test('without asking, YouTube is scheduled and TikTok waits as its own post; switched off, everything waits', () => {
  const tt = { [TT]: { privacy: 'PUBLIC_TO_EVERYONE' } }, b = { times: ['10:00'], yt: ['A'], tt, auto: true };
  const a = ap.saveAutomation(b), at = Date.now() + 1e7;
  put({ autoId: a.id, at, yt: ['A'], tt });
  ap.plan(a, get());
  const other = ap.posts().find((p) => p.id !== ID);
  assert.deepEqual([get().status, get().yt, get().tt, other.status, other.yt, other.tt, other.at], ['scheduled', ['A'], {}, 'review', [], tt, at]);
  ap.saveAutomation({ ...a, on: false });
  put({ autoId: a.id, at, yt: ['A'], tt });
  ap.plan(a, get());
  assert.deepEqual([get().status, get().tt], ['review', tt]);
});

test('TikToks posted by hand keep a post waiting until each is marked', async () => {
  put({ status: 'scheduled', at: 1000, yt: ['A'], ext: ['@x', '@y'], results: { A: { url: 'u' } } });
  ap.tick(2000);
  for (let i = 0; i < 50 && get().status !== 'review'; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(get().status, 'review');
  assert.throws(() => ap.postedByHand({ id: ID, account: '@z' }), /not on this post/);
  assert.equal(ap.postedByHand({ id: ID, account: '@x' }).status, 'review');
  assert.equal(ap.postedByHand({ id: ID, account: '@y' }).status, 'posted');
  const a = ap.saveAutomation({ times: ['10:00'], ext: '@x, @y' });
  put({ autoId: a.id, at: Date.now() + 1e7, ext: a.ext });
  ap.plan({ ...a, auto: true }, get());
  assert.equal(get().status, 'review');
});

test('the extension gets a due TikTok once, only with the agreement, and its answer settles the post', () => {
  put({ status: 'handoff', handoffAt: Date.now(), ext: ['@x'], extAuto: false });
  assert.equal(ap.extNext({ account: '@x', version: '1.2', browser: 'firefox' }).id, null);
  assert.deepEqual(ap.extWaiting(), []);
  put({ status: 'handoff', handoffAt: Date.now(), ext: ['@x', '@y'], extAuto: true });
  assert.deepEqual(ap.extWaiting(), ['@x', '@y']); // their Chrome is opened if it is closed
  assert.equal(ap.extNext({ account: '@z', version: '1.2', browser: 'firefox' }).id, null);
  assert.equal(ap.extNext({ account: '@x', version: '1.2', browser: 'firefox', busy: true }).id, null); // Firefox busy with another job: only noted
  assert.ok(ap.seen().some((s) => s.account === '@x' && s.browser === 'firefox'));
  assert.equal(ap.extNext({ account: 'X', version: '1.2', browser: 'firefox' }).account, '@x');
  assert.deepEqual(ap.extWaiting(), ['@y']);
  assert.equal(ap.extNext({ account: '@x', version: '1.2', browser: 'firefox' }).id, null);
  assert.throws(() => ap.extResult({ id: ID, account: '@y' }), /Nothing was waiting/);
  assert.equal(ap.extResult({ id: ID, account: '@x' }).status, 'handoff');
  ap.extNext({ account: '@y', version: '1.2', browser: 'firefox' });
  assert.equal(ap.extResult({ id: ID, account: '@y', error: 'no' }).status, 'error');
  assert.equal(ap.postedByHand({ id: ID, account: '@y' }).status, 'posted');
});

test("a TikTok that failed before Post was pressed is handed out once more, 5 minutes later; after Post never", () => {
  const now = Date.now();
  put({ status: 'handoff', handoffAt: now - 60000, ext: ['@x'], extAuto: true });
  ap.extNext({ account: '@x', version: '1.2', browser: 'firefox' });
  assert.equal(ap.extResult({ id: ID, account: '@x', error: "TikTok's upload box was not found. Add the video by hand." }, now).status, 'handoff');
  assert.equal(ap.extNext({ account: '@x', version: '1.2', browser: 'firefox' }).id, null); // not before 5 minutes
  assert.deepEqual(ap.extWaiting(now + 6 * 60000), ['@x']);
  put({ ...get(), handoffAt: now - 1000 }); // the 5 minutes are over
  assert.equal(ap.extNext({ account: '@x', version: '1.2', browser: 'firefox' }).id, ID);
  assert.equal(ap.extResult({ id: ID, account: '@x', error: "TikTok's upload box was not found." }).status, 'error'); // only once
  put({ status: 'handoff', handoffAt: now - 60000, ext: ['@x'], extAuto: true, claims: {}, retried: {} });
  ap.extNext({ account: '@x', version: '1.2', browser: 'firefox' });
  assert.equal(ap.extResult({ id: ID, account: '@x', error: 'Post was pressed, but TikTok did not confirm it.' }).status, 'error'); // may be posted: a person looks
});

test('a TikTok Chrome never took, or took and went quiet, becomes a problem and is not retried', () => {
  const h = 3600000, now = Date.now();
  put({ status: 'handoff', handoffAt: now - 7 * h, ext: ['@x'], extAuto: true });
  ap.tick(now);
  assert.match(get().errors['ext:@x'], /closed/);
  put({ status: 'handoff', handoffAt: now - h, claims: { '@x': now - h }, ext: ['@x'], extAuto: true });
  ap.tick(now);
  assert.match(get().errors['ext:@x'], /Look at TikTok first/);
  assert.equal(ap.extNext({ account: '@x', version: '1.2' }).id, null);
});

test('an automation with the agreement schedules its browser TikToks; Zernio ones still wait', () => {
  const tt = { [TT]: { privacy: 'PUBLIC_TO_EVERYONE' } };
  const a = ap.saveAutomation({ times: ['10:00'], ext: '@x', extAuto: true, tt });
  put({ autoId: a.id, at: Date.now() + 1e7, ext: ['@x'], tt });
  ap.plan(a, get());
  assert.deepEqual([get().status, get().ext, get().tt, get().extAuto], ['scheduled', ['@x'], {}, true]);
  const other = ap.posts().find((p) => p.id !== ID && p.autoId === a.id);
  assert.deepEqual([other.status, other.ext, other.tt], ['review', [], tt]);
});

test('another automation cannot take the same YouTube slot during rendering or a manual move', () => {
  const a = ap.saveAutomation({times:['10:00'], yt:['A'], auto:true});
  const other = '22222222-2222-4222-8222-222222222222';
  const folder = path.join(root, 'posts', other);
  const at = Date.now() + 7200000;
  fs.mkdirSync(folder, {recursive:true});
  fs.writeFileSync(path.join(folder,'post.json'), JSON.stringify({
    id:other, autoId:'different', status:'scheduled', yt:['A'], tt:{}, createdAt:1, at
  }));
  put({autoId:a.id, yt:['A'], at});
  assert.throws(() => ap.move({id:ID,at}), /already has a post/);
  ap.plan(a,get());
  assert.notEqual(get().at,at);
  assert.equal(get().status,'scheduled');
});
