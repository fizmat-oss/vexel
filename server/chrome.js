// Opens the Chrome of a TikTok account only when Vexel has work for it (a post, a profile change), so many
// accounts fit in this PC's memory. The extension there does the work and closes the window Vexel opened.
// Which Chrome profile holds which account is read from the extension's own settings inside each profile folder.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { plainAccount } from './tiktok.js';
import * as firefox from './firefoxAddon.js';

const USER = process.env.CLIPNAUT_CHROME_DATA || (process.platform === 'win32' ? path.join(process.env.LOCALAPPDATA || '', 'Google', 'Chrome', 'User Data')
  : process.platform === 'darwin' ? path.join(os.homedir(), 'Library', 'Application Support', 'Google', 'Chrome') : path.join(os.homedir(), '.config', 'google-chrome')); // the variable is for tests
const EXTENSION = 'caeilhbechgnpfpkigmeiglcbjkamhni'; // the id from "key" in extension/manifest.json
const EXE = process.env.CLIPNAUT_CHROME_EXE || [
  ...[process.env.PROGRAMFILES, process.env['PROGRAMFILES(X86)'], process.env.LOCALAPPDATA].filter(Boolean).map((d) => path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe')),
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable'].find((f) => fs.existsSync(f));
const QUIET = 90000, AGAIN = 15 * 60000, FIREFOX_AGAIN = 3 * 60000;
const plain = plainAccount;

// The account typed (or found) in each profile's Vexel extension: { "my_account": "Profile 8" }.
// shortcut: reads the raw LevelDB files of chrome.storage, last value wins; fine for one short string per profile.
export function accounts() {
  const out = {};
  let dirs = [];
  try { dirs = Object.keys(JSON.parse(fs.readFileSync(path.join(USER, 'Local State'), 'utf8')).profile.info_cache); } catch { return out; }
  for (const dir of dirs) {
    const store = path.join(USER, dir, 'Local Extension Settings', EXTENSION);
    let text = '';
    try { for (const f of fs.readdirSync(store).filter((x) => /\.(log|ldb)$/.test(x)).sort()) text += fs.readFileSync(path.join(store, f), 'latin1'); } catch { continue; }
    const found = [...text.matchAll(/account[^\w@]{0,12}"(@?[\w.]{2,30})"/g)].at(-1)?.[1];
    if (found) out[plain(found)] = dir;
  }
  return out;
}

// Accounts with work whose Chrome has been quiet for a while: open each at most once in 15 minutes.
export const due = (wanted, seen, map, opened, now) => [...new Set(wanted.map(plain))].filter((a) => map[a] && now - (seen[a] || 0) > QUIET && now - (opened[a] || 0) > AGAIN);

// Starts Chrome on its own; a failed start is logged, never a crash of Vexel.
const run = (args) => spawn(EXE, args, { detached: true, stdio: 'ignore' }).on('error', (e) => console.error('Chrome:', e.message)).unref();
function open(dir) {
  if (!EXE) throw new Error('Chrome was not found on this PC.');
  // #clipnaut-close: the extension closes this window once nothing is left to do.
  run([`--profile-directory=${dir}`, 'https://www.tiktok.com/#clipnaut-close']);
}

const G = (globalThis.clipnautChrome ??= { opened: {} });
// Who gets each account with work: always Firefox (known = the accounts its add-on has told Vexel about). again: the accounts with work answered since Firefox was opened and every account is
// quiet now, so it quit after its work (the add-on closes it when idle): open it again now, not Chrome. Pure, for tests.
export function route(wanted, known, seen, firefoxOpened, now) {
  const names = [...new Set(wanted.map(plain))], inFirefox = names.filter((a) => known[a]);
  const again = !!firefoxOpened && inFirefox.length > 0 && inFirefox.every((a) => (seen[a] || 0) > firefoxOpened)
    && Object.keys(known).every((a) => now - (seen[a] || 0) > QUIET);
  // The user wants Firefox ONLY (2026-12-18): no account is ever handed to Chrome, not even as a fallback.
  return { firefox: names, chrome: [], again };
}
// Asking Firefox often is harmless: launch() leaves a working one alone. (It waited 15 minutes after a failed start, and the posts with it.)
export const firefoxDue = (opened, again, now) => again || now - (opened || 0) > FIREFOX_AGAIN;
// wanted: accounts with work. seen: { account: last time any browser asked }; firefoxSeen: the same, Firefox only.
// A Chrome window left open (e.g. after a failed post) keeps asking for a Firefox account: that must not count as
// Firefox answering, or Firefox is never opened for it.
export function wake(wanted, seen, now = Date.now(), firefoxSeen = seen) {
  if (!wanted.length) { G.chromeFor = new Set(); return; }
  const on = firefox.ready(), known = on ? firefox.knownAccounts(now) : {};
  const fseen = { ...seen };
  for (const a of Object.keys(known)) fseen[a] = firefoxSeen[a] || 0;
  const r = route(wanted, known, fseen, G.opened.firefox, now);
  G.chromeFor = new Set(r.chrome);
  // One Firefox holds all its accounts (firefoxAddon.js).
  const quiet = due(r.firefox, fseen, Object.fromEntries(r.firefox.map((a) => [a, 'firefox'])), {}, now).length > 0;
  if (on && !G.opening && firefoxDue(G.opened.firefox, r.again, now) && quiet) {
    G.opened.firefox = now;
    G.opening = true; // two starts at once would install the add-on twice and cut a post in half
    firefox.launch().then(() => { G.firefoxError = null; }, (e) => { G.firefoxError = { text: e.message, at: Date.now() }; console.error('Firefox:', e.message); }).finally(() => { G.opening = false; });
  }
  const map = r.chrome.length ? accounts() : {}; // reads every Chrome profile's files
  for (const a of due(r.chrome, seen, map, G.opened, now)) {
    G.opened[a] = now;
    try { open(map[a]); } catch (e) { console.error('Chrome:', e.message); }
  }
}
// May a Chrome take this account's post? Yes unless it is a Firefox account that wake() has not moved to Chrome
// (Firefox stayed silent for it 10+ min). Stops a Chrome window left open from posting Firefox's accounts.
export const chromeMay = () => false; // Firefox only: a Chrome window never takes a post
// Every Chrome profile: its folder, its name, and whether the Vexel extension is in it.
export function profiles() {
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(path.join(USER, 'Local State'), 'utf8')).profile.info_cache; } catch { return []; }
  const has = (dir) => { try { return fs.readFileSync(path.join(USER, dir, 'Secure Preferences'), 'utf8').includes(EXTENSION); } catch { return false; } };
  const mine = Object.fromEntries(Object.entries(accounts()).map(([a, dir]) => [dir, `@${a}`]));
  return Object.entries(cache).map(([dir, v]) => ({ dir, name: String(v.name || dir), clipnaut: has(dir), account: mine[dir] || '' }));
}
// No click needed: the extension's own set-up page (setup.js) saves the account, switches it on and reloads it.
export function setup(dir, account) {
  if (!/^(Default|Profile \d+)$/.test(dir || '') || !/^@[\w.]{2,30}$/.test(account || '')) throw Object.assign(new Error('Choose a Chrome profile and a TikTok account.'), { status: 400 });
  if (!profiles().some((p) => p.dir === dir && p.clipnaut)) throw Object.assign(new Error("The Vexel extension is not in that Chrome profile yet: add it once there (chrome://extensions, Developer mode, Load unpacked, the extension folder inside Vexel's folder)."), { status: 400 });
  if (!EXE) throw Object.assign(new Error('Chrome was not found on this PC.'), { status: 400 });
  run([`--profile-directory=${dir}`, `chrome-extension://${EXTENSION}/setup.html#${account}`]);
  return { ok: true };
}
// "Chrome for TikTok @x is not answering": set it up again in the profile that has the account.
export function fix(account) {
  const dir = accounts()[plain(account)];
  if (!dir) throw Object.assign(new Error(`No Chrome profile on this PC has ${account} in its Vexel extension yet.`), { status: 404 });
  return setup(dir, `@${plain(account)}`);
}
export const state = () => ({ chrome: !!EXE, accounts: accounts(), profiles: profiles() });
// Why the last try to open Firefox failed (e.g. it is open without the add-on), until one works.
export const firefoxError = () => G.firefoxError || null;

if (!process.env.NODE_TEST_CONTEXT) {
  clearInterval(G.timer);
  G.timer = setInterval(async () => {
    try {
      const [autopost, profiles, scout] = await Promise.all([import('./autopost.js'), import('./profiles.js'), import('./scout.js')]); // here, not at the top: they import this file
      const seen = autopost.seen();
      wake([...autopost.extWaiting(), ...profiles.profileWaiting(), ...scout.waiting()], Object.fromEntries(seen.map((s) => [plain(s.account), s.at])), Date.now(), Object.fromEntries(seen.map((s) => [plain(s.account), s.firefoxAt || 0])));
    } catch (e) { console.error('Chrome:', e.message); }
  }, 15000);
}
