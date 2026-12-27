// One Firefox posts for every TikTok account it holds (one container each), with the add-on in extension-firefox/.
// Release Firefox won't keep an unsigned add-on, but its debugger server (started with -start-debugger-server <port>)
// can install one until Firefox closes — the same call web-ext makes. Run directly, this file (re)loads the add-on.
// Imports only paths.js from server/, so running it never starts a second posting clock.
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DATA, readJson, writeJson } from './paths.js';

export const ADDON_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'extension-firefox');
export const PORT = 6007;
const ID = 'clipnaut@local';
const PROFILES = process.env.CLIPNAUT_FIREFOX_PROFILES || (process.platform === 'win32'
  ? path.join(process.env.APPDATA || '', 'Mozilla', 'Firefox', 'Profiles')
  : [path.join(os.homedir(), 'Library', 'Application Support', 'Firefox', 'Profiles'), path.join(os.homedir(), '.mozilla', 'firefox'), path.join(os.homedir(), 'snap', 'firefox', 'common', '.mozilla', 'firefox')].find((d) => fs.existsSync(d)) || path.join(os.homedir(), '.mozilla', 'firefox')); // the variables are for tests
const EXE = process.env.CLIPNAUT_FIREFOX_EXE || (process.platform === 'win32' ? [
  path.join(process.env.LOCALAPPDATA || '', 'Programs', 'Firefox', 'firefox.exe'), // per-user install (this PC)
  path.join(process.env.PROGRAMFILES || '', 'Mozilla Firefox', 'firefox.exe'),
] : ['/Applications/Firefox.app/Contents/MacOS/firefox', '/usr/bin/firefox', '/usr/bin/firefox-esr', '/snap/bin/firefox']).find((f) => fs.existsSync(f));
// The switch: a Firefox profile whose user.js has this line posts TikTok instead of Chrome. Delete that user.js to go back.
export const MARK = '// clipnaut: posts TikTok from this Firefox';
export const USER_JS = `${MARK}
user_pref("devtools.debugger.remote-enabled", true);
user_pref("devtools.chrome.enabled", true);
user_pref("devtools.debugger.prompt-connection", false);
user_pref("extensions.webextensions.keepStorageOnUninstall", true);
user_pref("extensions.webextensions.keepUuidOnUninstall", true);
// A window behind another app counts as hidden and its timers lag up to 25 s: TikTok's "Please wait" check then ends in 403.
user_pref("widget.windows.window_occlusion_tracking.enabled", false);
`;
export const OPEN_WITHOUT = "Firefox is open without Vexel's add-on, so it cannot post. Close Firefox fully (Ctrl+Shift+Q): Vexel opens it again by itself.";

export function ready() {
  if (!EXE) return false;
  let dirs = [];
  try { dirs = fs.readdirSync(PROFILES); } catch { return false; }
  return dirs.some((d) => { try { return fs.readFileSync(path.join(PROFILES, d, 'user.js'), 'utf8').includes(MARK); } catch { return false; } });
}

// The add-on's address, moz-extension://<uuid>, for Vexel's guard against other sites (api.js): unlike Chrome's
// fixed id, Firefox picks the uuid per profile and keeps it (keepUuidOnUninstall); prefs.js has it.
let cached = { key: '', origins: [] };
export function extensionOrigins() {
  let dirs = [];
  try { dirs = fs.readdirSync(PROFILES); } catch { return []; }
  const files = dirs.map((d) => path.join(PROFILES, d, 'prefs.js')).filter((f) => fs.existsSync(f));
  const key = files.map((f) => `${f}:${fs.statSync(f).mtimeMs}`).join('|');
  if (key === cached.key) return cached.origins;
  const origins = [];
  for (const f of files) {
    const m = /"clipnaut@local\\":\\"([0-9a-f-]{36})\\"/.exec(fs.readFileSync(f, 'utf8')); // inside a JSON string: \"id\":\"uuid\"
    if (m) origins.push(`moz-extension://${m[1]}`);
  }
  cached = { key, origins };
  return origins;
}

// The TikTok accounts the add-on has told Vexel about (it says so each time it asks for work), kept across restarts
// so Vexel opens Firefox, not Chrome, for them while Firefox is closed. Forgotten after 14 days without a word.
const KNOWN = process.env.CLIPNAUT_FIREFOX_KNOWN || path.join(DATA, 'firefox-accounts.json');
const FORGET = 14 * 86400000;
const plain = (n) => String(n || '').replace(/^@/, '').toLowerCase(); // as tiktok.plainAccount
let known = null;
export function knownAccounts(now = Date.now()) {
  known ??= readJson(KNOWN, {});
  return Object.fromEntries(Object.entries(known).filter(([, at]) => now - at < FORGET));
}
export function remember(account, now = Date.now()) {
  const k = plain(account);
  if (k) clearExpired(k);
  known ??= readJson(KNOWN, {});
  if (!k || now - (known[k] || 0) < 3600000) return; // once an hour per account is plenty
  known = { ...known, [k]: now };
  writeJson(KNOWN, known);
}

// Session watchdog: remembers containers whose TikTok login expired so Control Room & Telegram warn early.
const EXPIRED = (globalThis.clipnautFirefoxExpired ??= new Map());
export function markExpired(account, reason = 'TikTok session logged out', now = Date.now()) {
  const k = plain(account);
  if (!k) return;
  EXPIRED.set(k, { account: `@${k}`, reason: String(reason || '').slice(0, 160), at: now });
}
export function clearExpired(account) {
  const k = plain(account);
  if (k) EXPIRED.delete(k);
}
export function expiredAccounts(now = Date.now()) {
  const out = [];
  for (const [k, v] of EXPIRED.entries()) {
    if (now - v.at > 7 * 86400000) EXPIRED.delete(k);
    else out.push(v);
  }
  return out;
}

// Firefox debugger protocol: each packet is "<byte length>:<json>".
export function packets(onPacket) {
  let buf = Buffer.alloc(0);
  return (chunk) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      const colon = buf.indexOf(58);
      if (colon < 0) return;
      const len = Number(buf.subarray(0, colon).toString());
      if (!Number.isInteger(len)) throw new Error('bad packet from Firefox');
      if (buf.length < colon + 1 + len) return;
      onPacket(JSON.parse(buf.subarray(colon + 1, colon + 1 + len).toString()));
      buf = buf.subarray(colon + 1 + len);
    }
  };
}

// Installs the add-on unless Firefox already has it (a reinstall would cut a post in the middle); force: always.
export function loadAddon({ port = PORT, addonPath = ADDON_DIR, timeoutMs = 15000, force = false } = {}) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(port, '127.0.0.1');
    const done = (err, val) => { clearTimeout(timer); sock.destroy(); err ? reject(err) : resolve(val); };
    const timer = setTimeout(() => done(new Error('Firefox did not answer')), timeoutMs);
    const send = (msg) => { const s = Buffer.from(JSON.stringify(msg)); sock.write(`${s.length}:`); sock.write(s); };
    let step = 'hello';
    sock.on('error', (e) => done(e));
    sock.on('data', packets((msg) => {
      if (msg.error) return done(new Error(`${msg.error}: ${msg.message || ''}`));
      if (step === 'hello' && msg.applicationType) { step = 'list'; send({ to: 'root', type: 'listAddons' }); }
      else if (step === 'list' && msg.addons) {
        if (!force && msg.addons.some((a) => a.id === ID)) return done(null, ID);
        step = 'root'; send({ to: 'root', type: 'getRoot' });
      } else if (step === 'root' && msg.addonsActor) { step = 'install'; send({ to: msg.addonsActor, type: 'installTemporaryAddon', addonPath, openDevTools: false }); }
      else if (step === 'install' && msg.addon) done(null, msg.addon.id);
    }));
  });
}

// Checks whether the Vexel add-on is installed in Firefox and whether its background script is currently awake.
export function addonStatus({ port = PORT, timeoutMs = 4000 } = {}) {
  return new Promise((resolve, reject) => {
    const sock = net.connect(port, '127.0.0.1');
    const done = (err, val) => { clearTimeout(timer); sock.destroy(); err ? reject(err) : resolve(val); };
    const timer = setTimeout(() => done(new Error('Firefox did not answer')), timeoutMs);
    const send = (msg) => { const s = Buffer.from(JSON.stringify(msg)); sock.write(`${s.length}:`); sock.write(s); };
    let step = 'hello';
    sock.on('error', (e) => done(e));
    sock.on('data', packets((msg) => {
      if (msg.error) return done(new Error(`${msg.error}: ${msg.message || ''}`));
      if (step === 'hello' && msg.applicationType) { step = 'list'; send({ to: 'root', type: 'listAddons' }); }
      else if (step === 'list' && msg.addons) {
        const mine = msg.addons.find((a) => a.id === ID);
        done(null, { installed: !!mine, running: mine?.backgroundScriptStatus === 'RUNNING' });
      }
    }));
  });
}

// Firefox may still be starting (slow when the memory is full): retry for ~60 s.
export async function loadWhenUp(port = PORT, force = false) {
  for (let i = 0; ; i++) {
    try { return await loadAddon({ port, force }); }
    catch (e) { if (i >= 60) throw e; await new Promise((r) => setTimeout(r, 1000)); }
  }
}

const portOpen = (port = PORT) => new Promise((ok) => {
  const s = net.connect(port, '127.0.0.1');
  s.once('connect', () => { s.destroy(); ok(true); });
  s.once('error', () => ok(false));
});
// Only this Firefox counts: Tor Browser and other Firefox copies are also named firefox.exe.
const running = () => new Promise((ok) => (process.platform === 'win32'
  ? execFile('powershell', ['-NoProfile', '-Command', 'Get-Process firefox -ErrorAction SilentlyContinue | ForEach-Object { $_.Path }'], { windowsHide: true, timeout: 10000 }, (e, out) => ok(String(out || '').split(/\r?\n/).some((p) => p.trim().toLowerCase() === String(EXE).toLowerCase())))
  : execFile('pgrep', ['-x', 'firefox|firefox-esr|firefox-bin'], { timeout: 5000 }, (e) => ok(!e))));
const run = (args) => spawn(EXE, args, { detached: true, stdio: 'ignore' }).on('error', (e) => console.error('Firefox:', e.message)).unref();

const FOCUS_PS = `
Add-Type -Namespace VexelFF -Name Win -MemberDefinition '
[DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
[DllImport("user32.dll")] public static extern IntPtr GetThreadDesktop(uint tid);
[DllImport("user32.dll")] public static extern bool GetUserObjectInformation(IntPtr h, int idx, System.Text.StringBuilder sb, uint len, out uint need);
[DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
[DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int c);
[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
'
$desk = New-Object System.Text.StringBuilder 256
$need = [uint32]0
$hd = [VexelFF.Win]::GetThreadDesktop([VexelFF.Win]::GetCurrentThreadId())
if ($hd -ne [IntPtr]::Zero) { [VexelFF.Win]::GetUserObjectInformation($hd, 2, $desk, 256, [ref]$need) | Out-Null }
$dName = $desk.ToString()
$p = Get-Process firefox -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.Path -eq '${String(EXE || '').replace(/'/g, "''")}' } | Select-Object -First 1
if ($p) {
  $h = $p.MainWindowHandle
  if ([VexelFF.Win]::IsIconic($h)) { [VexelFF.Win]::ShowWindowAsync($h, 9) | Out-Null }
  [VexelFF.Win]::SetForegroundWindow($h) | Out-Null
  Write-Output "focused:$dName"
} else {
  Write-Output "no-window:$dName"
}
`;
const focusFirefoxWindow = () => new Promise((ok) => {
  if (process.platform !== 'win32') return ok({ focused: false, desktop: '' });
  execFile('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(FOCUS_PS, 'utf16le').toString('base64')], { windowsHide: true, timeout: 4000 }, (e, out) => {
    const line = String(out || '').trim();
    const [status, desktop = ''] = line.split(':');
    ok({ focused: status === 'focused', desktop });
  });
});

// Opens Firefox with the add-on when it is closed, or puts the add-on into a Firefox started with the debugger port
// (the "TikTok Accounts" shortcut). The extension closes the #clipnaut-close window when idle; with no window left
// Firefox quits and frees its memory. A Firefox started without the port cannot take the add-on: it must be closed.
export async function launch({ openCloseTab = true } = {}) {
  if (!EXE) throw new Error('Firefox was not found on this PC.');
  const fresh = !await portOpen();
  if (fresh) {
    if (await running()) throw new Error(OPEN_WITHOUT);
    run(['-start-debugger-server', String(PORT)]);
  }
  await loadWhenUp();
  if (fresh && openCloseTab) run(['https://www.tiktok.com/#clipnaut-close']);
  return { fresh };
}

const FCMD = (globalThis.clipnautFirefoxCmd ??= { queue: [], waiters: new Map(), taken: new Set() });
FCMD.queue ??= [];
FCMD.waiters ??= new Map();
FCMD.taken ??= new Set();

export function finishCommand({ id, ok = true, container = '', windowId = 0, error = '' } = {}) {
  const w = FCMD.waiters.get(id);
  if (w) {
    clearTimeout(w.timer);
    FCMD.waiters.delete(id);
    w.resolve({ ok: !!ok, container: String(container || ''), windowId: Number(windowId || 0), error: String(error || '') });
  }
  FCMD.taken.delete(id);
  return { ok: true };
}

// Opens Firefox with the Vexel add-on and tells it to create/focus a TikTok container with TikTok signup (+ Gmail if provided).
export async function openSignup({ label = '', email = '', account = '', agentId = '', openGmail = true, login = false, timeoutMs = 12000 } = {}) {
  const clean = String(label || '').replace(/[^\w\s@.-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 30);
  const urls = [login ? 'https://www.tiktok.com/login' : 'https://www.tiktok.com/signup/phone-or-email/email'];
  if (openGmail && email) urls.push('https://mail.google.com/');
  const cmd = {
    id: crypto.randomUUID(),
    kind: 'signup',
    label: clean,
    email: String(email || '').trim().slice(0, 120),
    account: String(account || '').trim().slice(0, 40),
    agentId: String(agentId || '').trim().slice(0, 60),
    url: urls[0],
    urls,
    at: Date.now(),
  };
  let resolveWaiter;
  const done = new Promise((resolve) => { resolveWaiter = resolve; });
  const timer = setTimeout(() => {
    FCMD.waiters.delete(cmd.id);
    resolveWaiter({ timeout: true });
  }, timeoutMs);
  FCMD.waiters.set(cmd.id, { resolve: resolveWaiter, timer });
  FCMD.queue.push(cmd);
  try {
    await launch({ openCloseTab: false });
    // If Firefox was already open and its MV3 background script went to sleep, wake it cleanly after 3.5 s.
    const wake = setTimeout(async () => {
      if (!FCMD.waiters.has(cmd.id) || FCMD.taken.has(cmd.id)) return;
      const st = await addonStatus().catch(() => null);
      if (!st?.installed || !st?.running) await loadAddon({ force: true }).catch(() => {});
    }, 3500);
    const res = await done;
    clearTimeout(wake);
    if (res?.timeout) {
      FCMD.queue = FCMD.queue.filter((x) => x.id !== cmd.id);
      FCMD.taken.delete(cmd.id);
      throw new Error('Firefox did not open the sign-in window. Close Firefox fully (Ctrl+Shift+Q) and try again.');
    }
    if (!res?.ok) throw new Error(res?.error || 'Firefox could not open the sign-in window.');
    const win = await focusFirefoxWindow();
    if (process.platform === 'win32' && win.desktop && win.desktop.toLowerCase() !== 'default') {
      throw new Error('Vexel was started in a background desktop, so Firefox opened off-screen. Close Vexel and start it with start.cmd.');
    }
    return { ok: true, id: cmd.id, container: res.container, windowId: res.windowId };
  } catch (e) {
    clearTimeout(timer);
    FCMD.waiters.delete(cmd.id);
    FCMD.taken.delete(cmd.id);
    FCMD.queue = FCMD.queue.filter((x) => x.id !== cmd.id);
    throw Object.assign(new Error(e.message), { status: 400 });
  }
}

export function takeCommand(now = Date.now()) {
  FCMD.queue = FCMD.queue.filter((c) => now - c.at <= 10 * 60000);
  const cmd = FCMD.queue.shift() || null;
  if (cmd) FCMD.taken.add(cmd.id);
  return cmd ? { command: cmd } : {};
}

export function status(now = Date.now()) {
  return { ready: ready(), accounts: Object.keys(knownAccounts(now)).map((a) => `@${a}`) };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  try { console.log('loaded', await loadWhenUp(Number(process.argv[2]) || PORT, true)); }
  catch (e) { console.error(e.message); process.exit(1); }
}
