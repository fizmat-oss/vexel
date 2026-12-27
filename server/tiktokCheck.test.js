import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-check-'));
process.env.GROWTHLAB_POSTS = path.join(root, 'posts');
process.env.GROWTHLAB_SETTINGS = path.join(root, 'settings.json');
process.env.CLIPNAUT_FIREFOX_KNOWN = path.join(root, 'firefox-accounts.json');
process.env.CLIPNAUT_FIREFOX_PROFILES = path.join(root, 'no-firefox');
fs.writeFileSync(process.env.GROWTHLAB_SETTINGS, '{}');
const ap = await import('./autopost.js'), { build } = await import('./accounts.js'), { streamerBudget } = await import('./streamers.js'), { beingLookedUp } = await import('./control.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const HOUR = 3600000, now = Date.now(), tried = now - 3 * HOUR;
const id = (n) => `${n}`.repeat(8) + '-1111-1111-1111-111111111111';
let writes = 0; // a longer file each time: Windows can give two quick writes the same time stamp
const put = (n, x) => {
  const d = path.join(root, 'posts', id(n));
  fs.mkdirSync(d, { recursive: true });
  if (!fs.existsSync(path.join(d, 'video.mp4'))) fs.writeFileSync(path.join(d, 'video.mp4'), 'x');
  fs.writeFileSync(path.join(d, 'post.json'), JSON.stringify({ id: id(n), createdAt: 1, status: 'error', title: `T${n}`, yt: [], tt: {}, ext: ['@x'], extAuto: true, results: {}, errors: { 'ext:@x': 'TikTok did not confirm it' }, claims: { '@x': tried }, pad: 'x'.repeat(++writes), ...x }));
};
const get = (n) => ap.posts().find((p) => p.id === id(n));
const A = 'One random quantum fluctuation rewrites all of the physics we know', B = 'They died one hundred miles up while rescuers cheered below';
const old = { id: '1', caption: 'something much older than the others here', at: tried - 50 * HOUR };

test('a failed post that is on TikTok becomes posted, one that is not can be posted again', async () => {
  put(1, { caption: A }); put(2, { caption: B });
  assert.throws(() => ap.postAgain({ id: id(2) }), /look on TikTok first/);
  const r = await ap.checkTikTok({ read: async () => [{ id: '9', caption: `${A.slice(0, 50)}...`, at: tried + 60000 }, old] });
  assert.deepEqual([r.found, r.absent, r.maybe], [1, 1, 0]);
  assert.equal(get(1).status, 'posted');
  assert.equal(get(1).postedAt, tried + 60000);
  assert.match(get(1).results['ext:@x'].url, /@x\/video\/9$/);
  assert.equal(get(2).status, 'error');
  assert.match(get(2).errors['ext:@x'], /You can post it again/);
  assert.equal(ap.postAgain({ id: id(2) }).status, 'scheduled');
  assert.deepEqual(get(2).checked, {});
});

test('no answer, a try just now, or an unknown video at that time never say "post it again"', async () => {
  put(1, { caption: A }); put(2, { status: 'posted', errors: {} });
  const r = await ap.checkTikTok({ account: 'X', read: async () => { throw new Error('no'); } });
  assert.deepEqual(r.unread, ['@x']);
  assert.equal(get(1).checked, undefined);
  put(1, { caption: A, claims: { '@x': now - 10 * 60000 } });
  assert.equal((await ap.checkTikTok({ account: '@x', read: async () => [old] })).absent, 0);
  put(1, { caption: A });
  assert.equal((await ap.checkTikTok({ account: '@x', read: async () => [{ id: '8', caption: 'draft', at: tried + 60000 }, old] })).maybe, 1);
  assert.throws(() => ap.postAgain({ id: id(1) }), /look on TikTok first/);
  // 60 newer videos: the list does not reach back to the try
  assert.equal(ap.findOnProfile({ caption: A }, tried, Array.from({ length: 60 }, (_, i) => ({ id: String(i), caption: 'other', at: now - i }))).absent, false);
});

test('posts of an account the automation left do not fill its times or buffer', () => {
  const auto = { id: 'a', ext: ['@new'], dailyCap: 6, bufferLimit: 2 };
  const posts = Array.from({ length: 5 }, () => ({ autoId: 'a', ext: ['@old'], status: 'scheduled', createdAt: 1 }));
  assert.equal(streamerBudget({ id: 's' }, auto, posts, [], now).queued, 0);
  assert.equal(streamerBudget({ id: 's' }, { ...auto, ext: ['OLD'] }, posts, [], now).queued, 5);
});

test('the accounts page: signed out, failing, missing from every browser, fine', () => {
  const l = build({ now, automations: [{ name: 'Hub', on: true, ext: ['@Hub'] }], known: { hub: now, out: now, bad: now, renamed: now - 5 * 24 * HOUR }, expired: [{ account: '@out' }], posts: [
    { status: 'error', at: now, ext: ['@bad'], errors: { 'ext:@bad': 'x' }, claims: { '@bad': 1 } }, { status: 'scheduled', at: now + 1, ext: ['@gone'] },
    { status: 'posted', title: 'Z', ext: ['@hub'], results: { 'ext:@hub': { at: 5 } } }] });
  const by = Object.fromEntries(l.map((a) => [a.account, a]));
  assert.deepEqual([by['@out'].level, by['@gone'].level, by['@bad'].level, by['@hub'].level], ['bad', 'bad', 'ok', 'good']);
  assert.match(by['@renamed'].text, /not answered for 5 days/);
  assert.ok(by['@bad'].check && by['@hub'].last.title === 'Z' && by['@hub'].automations[0] === 'Hub');
});

test('a big video gets a smaller copy for the extension and the original stays', async () => {
  assert.equal(ap.smallRate(1200), 900);
  assert.ok(ap.smallRate(60) > 5000);
  put(3, { status: 'scheduled', at: now, errors: {}, claims: {}, seconds: 12 });
  const f = path.join(root, 'posts', id(3), 'video.mp4');
  // Noise at a very high bitrate: over 40 MB in a few seconds.
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'nullsrc=s=720x1280:r=30,geq=random(1)*255:128:128', '-t', '4', '-c:v', 'libx264', '-preset', 'ultrafast', '-qp', '10', '-pix_fmt', 'yuv420p', f]);
  const size = fs.statSync(f).size;
  assert.ok(size > 40e6, `${size}`);
  ap.tick(now);
  for (let i = 0; i < 600 && get(3).status !== 'handoff'; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(get(3).status, 'handoff');
  assert.equal(path.basename(ap.extVideo(id(3))), 'small.mp4');
  assert.ok(fs.statSync(ap.extVideo(id(3))).size < size && fs.statSync(f).size === size);
});

test('an unconfirmed post is looked up at once, and only called missing after an hour', async () => {
  for (const n of [1, 2, 3]) fs.rmSync(path.join(root, 'posts', id(n)), { recursive: true, force: true });
  const just = now - 10 * 60000, look = (videos, at = now) => ap.checkTikTok({ now: at, read: async () => videos });
  put(4, { caption: A, ext: ['@fresh'], errors: { 'ext:@fresh': 'TikTok did not confirm it' }, claims: { '@fresh': just } });
  put(5, { caption: B, ext: ['@fresh'], errors: { 'ext:@fresh': 'TikTok did not confirm it' }, claims: { '@fresh': just } });
  assert.deepEqual(await look([{ id: '7', caption: A, at: just + 60000 }, { id: '6', caption: 'another text', at: just + 60000 }, old]), { found: 1, absent: 0, maybe: 0, unread: [] });
  assert.equal(get(4).status, 'posted');
  assert.equal(get(5).checked, undefined); // still open: looked up again later
  assert.ok(beingLookedUp(get(5), now) && !beingLookedUp(get(5), now + 2 * HOUR) && !beingLookedUp(get(4), now)); // no alert meanwhile
  assert.equal((await look([old], now + 60000)).absent, 0);
  assert.equal((await look([old], now + HOUR)).absent, 1);
});

test('running out of memory is told apart from a bad video', () => {
  for (const t of ['VoiceStudio: mkl_malloc: failed to allocate memory', 'VoiceStudio: Unable to allocate 3.17 MiB for an array with shape (832000,)', 'yt-dlp failed: ERROR: If it worked before, updating yt-dlp often fixes this: Home → Update yt-dlp.']) assert.ok(ap.isOutOfMemory(t), t);
  assert.ok(!ap.isOutOfMemory('yt-dlp failed: ERROR: [youtube] x: This video is not available If it worked before, updating'));
});
