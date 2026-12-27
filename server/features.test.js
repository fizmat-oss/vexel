import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-features-'));
Object.assign(process.env, {
  CLIPNAUT_HOME: root, GROWTHLAB_POSTS: path.join(root, 'posts'), GROWTHLAB_SETTINGS: path.join(root, 'settings.json'),
  CLIPNAUT_BACKUP: path.join(root, 'backups'), CLIPNAUT_CHROME_DATA: path.join(root, 'chrome'), CLIPNAUT_CHROME_EXE: path.join(root, 'no-chrome.exe'),
});
fs.mkdirSync(process.env.GROWTHLAB_POSTS, { recursive: true });
fs.writeFileSync(process.env.GROWTHLAB_SETTINGS, JSON.stringify({ alerts: 'off', openaiApiKey: 'secret-key-123' }));
const ap = await import('./autopost.js'), city = await import('./city.js'), backup = await import('./backup.js'), guard = await import('./guard.js');
const titles = await import('./titletest.js'), chrome = await import('./chrome.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('clips of big rights holders wait for a person; others do not', () => {
  assert.match(guard.strikeRisk('Original video: GTA 6 Official Trailer 2 by Rockstar Games https://youtu.be/x'), /Copyright risk/);
  assert.match(guard.strikeRisk('Original video: Song by ArtistVEVO'), /vevo/i);
  assert.equal(guard.strikeRisk('Original video: I tried GTA 6 for 24 hours by SomeGamer'), '');
  assert.equal(guard.strikeRisk(''), '');
});

test('a backup holds automations, the city and posts, never the keys, and keeps 14 days', () => {
  ap.saveAutomation({ name: 'Orbit', times: ['12:00'], ext: '@orbit', source: 'outlier', niche: 'space' });
  city.city();
  const day = 86400000, start = Date.now() - 20 * day;
  for (let i = 0; i < 16; i++) backup.backup(start + i * day);
  const l = backup.backup();
  assert.equal(l.days.length, 14);
  const dir = path.join(l.folder, l.days[0].day), files = fs.readdirSync(dir).sort();
  assert.deepEqual(files, ['automations.json', 'city.json', 'posts.json']);
  for (const f of files) assert.ok(!fs.readFileSync(path.join(dir, f), 'utf8').includes('secret-key'));
  assert.ok(!fs.readdirSync(l.folder).some((x) => x.endsWith('.tmp')));
});

test('title lab: A for 2 days, then B for 2 days; the one that won more views stays', () => {
  const h = 3600000, t0 = { id: 'v', a: 'Old', b: 'New', phase: 'a', start: 0, base: 100 };
  assert.equal(titles.step(t0, 150, 10 * h).title, null); // too early
  const s1 = titles.step(t0, 300, 48 * h);
  assert.deepEqual([s1.title, s1.t.phase, s1.t.gainA], ['New', 'b', 200]);
  const lose = titles.step(s1.t, 400, 96 * h), win = titles.step(s1.t, 600, 96 * h);
  assert.deepEqual([lose.t.winner, lose.title], ['a', 'Old']); // B won 100 < 200: back to A
  assert.deepEqual([win.t.winner, win.title], ['b', null]); // B won 300: it stays
});

test('recruitment: a new account copies the best automation, gets its profile change, and its Chrome is set up', async () => {
  const dataDir = process.env.CLIPNAUT_CHROME_DATA;
  fs.mkdirSync(path.join(dataDir, 'Profile 9'), { recursive: true });
  fs.mkdirSync(path.join(dataDir, 'Profile 2'), { recursive: true });
  fs.writeFileSync(path.join(dataDir, 'Local State'), JSON.stringify({ profile: { info_cache: { 'Profile 9': { name: 'New one' }, 'Profile 2': { name: 'Other' } } } }));
  fs.writeFileSync(path.join(dataDir, 'Profile 9', 'Secure Preferences'), '{"extensions":{"settings":{"caeilhbechgnpfpkigmeiglcbjkamhni":{}}}}');
  assert.deepEqual(chrome.profiles().map((p) => [p.dir, p.clipnaut]).sort(), [['Profile 2', false], ['Profile 9', true]]);
  const f = path.join(root, 'city.json');
  fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), recruit: { at: 1, ideas: [{ niche: 'deep sea', name: 'Ocean Lab', icon: '🐙', bio: 'The deep sea, daily', why: 'x' }] } }));
  await assert.rejects(city.recruit({ idea: 5, handle: '@ocean', profile: 'Profile 9' }), /Choose one of the ideas/);
  await assert.rejects(city.recruit({ idea: 0, handle: 'bad name!', profile: 'Profile 9' }), /like @name/);
  await assert.rejects(city.recruit({ idea: 0, handle: '@ocean', profile: 'Profile 2' }), /not in that Chrome profile/);
  await assert.rejects(city.recruit({ idea: 0, handle: '@Orbit', profile: 'Profile 9' }), /already has an automation/);
  const d = await city.recruit({ idea: 0, handle: 'ocean.lab', profile: 'Profile 9' });
  const a = ap.automations().find((x) => x.name === 'Ocean Lab');
  assert.deepEqual([a.ext, a.niche, a.icon, a.source, a.times], [['@ocean.lab'], ['deep sea'], '🐙', 'outlier', ['12:00']]);
  assert.deepEqual(d.profiles.filter((j) => j.autoId === a.id).map((j) => [j.account, j.name, j.bio, j.status]), [['@ocean.lab', 'Ocean Lab', 'The deep sea, daily', 'waiting']]);
  assert.equal(d.recruit.ideas.length, 0); // the idea was used
});
