import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-profiles-'));
process.env.CLIPNAUT_HOME = root;
process.env.GROWTHLAB_POSTS = path.join(root, 'posts');
process.env.GROWTHLAB_SETTINGS = path.join(root, 'settings.json');
fs.writeFileSync(process.env.GROWTHLAB_SETTINGS, JSON.stringify({ alerts: 'off', youtubeAccounts: [{ id: 'A', title: 'Mine' }] }));
// What an older Vexel with the AI city left behind: a waiting change with its picture, and an automation in "jail".
fs.mkdirSync(path.join(root, 'city'));
fs.writeFileSync(path.join(root, 'city', 'old.png'), 'x');
fs.writeFileSync(path.join(root, 'city.json'), JSON.stringify({ last: 1, courts: [], profiles: [{ id: 'j0', account: '@older', name: 'Older', bio: '', picture: 'old.png', at: 1, status: 'waiting' }] }));
const ap = await import('./autopost.js'), profiles = await import('./profiles.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('a profile change that waited in the old city file still goes out, with its picture', () => {
  assert.deepEqual(profiles.profileWaiting(), ['@older']);
  const j = profiles.profileFor('@older');
  assert.deepEqual([j.name, j.picture], ['Older', true]);
  assert.ok(fs.existsSync(profiles.picture('j0').file));
  assert.deepEqual(profiles.profileDone({ id: 'j0' }), { ok: true });
});

test('a protected account is never changed', () => {
  fs.writeFileSync(path.join(root, 'agents.json'), JSON.stringify({ team: { protected: ['@My_Main'] } }));
  assert.throws(() => profiles.queueAccountProfile({ account: '@my_main', name: 'x' }), /protected/);
  fs.rmSync(path.join(root, 'agents.json'));
});

test('a profile change is handed to the right extension once, can get lost, and a newer one replaces a waiting one', () => {
  const a = ap.saveAutomation({ name: 'Mystery Vault', times: ['12:00'], ext: '@Acc', source: 'outlier', niche: 'mysteries' });
  assert.throws(() => profiles.queueProfile(ap.saveAutomation({ name: 'YT only', times: ['12:00'], yt: ['A'], source: 'outlier', niche: 'x' }).id), /no TikTok account/);
  profiles.queueProfile(a.id, { bio: 'old' });
  profiles.queueProfile(a.id, { bio: 'Unsolved mysteries daily', picture: 'p.png' });
  assert.deepEqual(profiles.profileWaiting(), ['@Acc']); // the first one was replaced
  assert.equal(profiles.profileFor('@other'), null);
  const j = profiles.profileFor('acc');
  assert.deepEqual([j.name, j.bio, j.picture], ['Mystery Vault', 'Unsolved mysteries daily', true]);
  assert.equal(profiles.profileFor('@acc'), null); // claimed: never twice
  assert.deepEqual(profiles.profileDone({ id: j.id }), { ok: true });
  assert.throws(() => profiles.profileDone({ id: j.id }), /Nothing was waiting/);
  profiles.queueProfile(a.id);
  const k = profiles.profileFor('@acc', Date.now() - 30 * 60000); // claimed half an hour ago, never answered
  profiles.profileFor('@acc');
  assert.match(profiles.list().find((x) => x.id === k.id).error, /stopped answering/);
  assert.throws(() => profiles.picture(k.id), /No picture/);
  // TikTok locks the name for a week: the job waits until then, and nobody opens Chrome for it before.
  profiles.queueProfile(a.id, { bio: 'b', picture: 'p.png' });
  const l = profiles.profileFor('@acc'), later = Date.now() + 4 * 86400000;
  profiles.profileDone({ id: l.id, error: 'locked', later });
  assert.deepEqual([profiles.profileWaiting(), profiles.profileFor('@acc')], [[], null]);
  assert.deepEqual(profiles.profileWaiting(later + 1), ['@Acc']);
  const again = profiles.profileFor('@acc', later + 1);
  assert.deepEqual([again.id, again.picture], [l.id, false]); // the picture was already put on
});

test('icon and start date survive saving from the form; an old jail time does not', () => {
  const a = ap.saveAutomation({ name: 'Orbit', times: ['12:00'], yt: ['A'], source: 'outlier', niche: 'space' });
  ap.patchAuto(a.id, { icon: '\u{1F680}', bornAt: 5, jailUntil: Date.now() + 1e9 });
  const b = ap.saveAutomation({ ...ap.automations().find((x) => x.id === a.id), icon: undefined, name: 'Orbit 2' });
  assert.deepEqual([b.icon, b.bornAt, b.name], ['\u{1F680}', 5, 'Orbit 2']);
  assert.equal(b.jailUntil, undefined);
  assert.equal(profiles.channels().find((x) => x.id === a.id).doing, 'Waiting for the next free time');
});
