import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-chrome-'));
process.env.CLIPNAUT_CHROME_DATA = root;
const chrome = await import('./chrome.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const store = (dir, bytes) => {
  const d = path.join(root, dir, 'Local Extension Settings', 'caeilhbechgnpfpkigmeiglcbjkamhni');
  fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, '000003.log'), Buffer.from(bytes, 'latin1'));
};

test("each Chrome profile's account is read from the Clipnaut extension's settings; the last value wins", () => {
  assert.deepEqual(chrome.accounts(), {}); // no Chrome at all
  fs.writeFileSync(path.join(root, 'Local State'), JSON.stringify({ profile: { info_cache: { Default: {}, 'Profile 5': {}, 'Profile 8': {} } } }));
  store('Profile 8', '\x00\x01\x07account\x0f"@old_name"\x00junk\x01account":"@My_Account1"\x00');
  store('Profile 5', '\x00on\x04true\x00'); // installed, no account typed yet
  assert.deepEqual(chrome.accounts(), { my_account1: 'Profile 8' });
});

test('Firefox only: every account with work goes to Firefox, never to Chrome, and a Chrome window takes no post', () => {
  const now = 1e9, known = { a: now - 3600000, b: now - 3600000 }, seen = { a: now - 10000, b: now - 600000 };
  assert.deepEqual(chrome.route(['@A', '@a', '@b', '@c'], known, seen, undefined, now), { firefox: ['a', 'b', 'c'], chrome: [], again: false });
  assert.deepEqual(chrome.route(['@a', '@b'], known, seen, now - 11 * 60000, now), { firefox: ['a', 'b'], chrome: [], again: false }); // b never answered: still Firefox
  assert.deepEqual(chrome.route(['@a'], {}, seen, undefined, now), { firefox: ['a'], chrome: [], again: false });
  assert.equal(chrome.chromeMay('@c'), false);
  // Firefox answered after it was opened 12 min ago, then quit when its work was done: open Firefox again.
  const gone = { a: now - 5 * 60000, b: now - 6 * 60000 };
  assert.deepEqual(chrome.route(['@b'], known, gone, now - 12 * 60000, now), { firefox: ['b'], chrome: [], again: true });
});

test('a failed Firefox start is tried again after 3 minutes, at once when Firefox only quit after its work', () => {
  const now = 1e9;
  assert.equal(chrome.firefoxDue(undefined, false, now), true);
  assert.equal(chrome.firefoxDue(now - 2 * 60000, false, now), false);
  assert.equal(chrome.firefoxDue(now - 4 * 60000, false, now), true);
  assert.equal(chrome.firefoxDue(now - 1000, true, now), true);
});

test('a closed Chrome with work is opened, not when it is already awake or was just opened', () => {
  const now = 1e9, map = { a: 'Profile 1', b: 'Profile 2', c: 'Profile 3' };
  const seen = { a: now - 10000, b: now - 600000 }, opened = { c: now - 60000 };
  assert.deepEqual(chrome.due(['@a', '@B', '@b', '@c', '@unknown'], seen, map, opened, now), ['b']);
  assert.deepEqual(chrome.due(['@c'], seen, map, { c: now - 20 * 60000 }, now), ['c']);
});
