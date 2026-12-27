import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-scout-'));
process.env.CLIPNAUT_HOME = root;
process.env.GROWTHLAB_SETTINGS = path.join(root, 'settings.json');
process.env.CLIPNAUT_CHROME_DATA = path.join(root, 'chrome'); // never the real Chrome
fs.writeFileSync(process.env.GROWTHLAB_SETTINGS, JSON.stringify({ alerts: 'off', youtubeAccounts: [] }));
const scout = await import('./scout.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));
const FILE = path.join(root, 'scout.json');

test('the Scout account must have the Clipnaut extension, and nothing is due without one', () => {
  assert.throws(() => scout.setAccount('@nobody'), /Vexel extension/);
  assert.deepEqual(scout.waiting(), []);
  assert.equal(scout.next('@nobody'), null);
});

test('reading is handed to the Scout account once, every 8 hours, and a failure is told once a day', async () => {
  fs.writeFileSync(FILE, JSON.stringify({ account: 'scout_acc', last: 0 }));
  assert.deepEqual(scout.waiting(), ['scout_acc']);
  assert.equal(scout.next('@someone_else'), null);
  const job = scout.next('@Scout_Acc');
  assert.ok(job.id && job.videos === 12);
  assert.equal(scout.next('@scout_acc'), null, 'claimed: never handed out twice');
  await assert.rejects(scout.done({ id: 'wrong', samples: [] }), /Nothing was waiting/);
  await scout.done({ id: job.id, error: 'TikTok asked to sign in' });
  assert.equal(scout.next('@scout_acc'), null, 'read 8 hours ago at most: not due again yet');
  assert.equal(JSON.parse(fs.readFileSync(FILE, 'utf8')).job, null);
  await assert.rejects(scout.done({ id: job.id, samples: [] }), /Nothing was waiting/);
});

test('words you explain are learned, and old trends are not passed on', () => {
  assert.equal(scout.teach('rizz = charm, being good at flirting'), 'Learned: "rizz" = charm, being good at flirting');
  assert.equal(scout.teach('no equals sign here'), '');
  assert.equal(scout.view().glossary.rizz, 'charm, being good at flirting');
  const s = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  fs.writeFileSync(FILE, JSON.stringify({ ...s, trends: { at: Date.now(), topics: [{ name: 'Gym pranks', why: 'comments laugh', hashtags: ['gym', 'prank'], niches: ['gym humor'], descriptions: ['He did what?'] }] } }));
  assert.deepEqual(scout.hashtags(), ['gym', 'prank']);
  assert.equal(scout.brief()[0].topic, 'Gym pranks');
  assert.equal(scout.brief(4, Date.now() + 4 * 86400000).length, 0);
});

test('when Scout is turned off in agents.json, it never schedules work or runs', () => {
  fs.writeFileSync(FILE, JSON.stringify({ account: 'scout_acc', last: 0 }));
  fs.writeFileSync(path.join(root, 'agents.json'), JSON.stringify({ agents: [{ id: 'scout', on: false }] }));
  assert.equal(scout.isEnabled(), false);
  assert.deepEqual(scout.waiting(), []);
  assert.equal(scout.next('@scout_acc'), null);
  assert.throws(() => scout.runNow(), /switched off/);
  scout.stop();
  assert.equal(JSON.parse(fs.readFileSync(FILE, 'utf8')).account, '');
});
