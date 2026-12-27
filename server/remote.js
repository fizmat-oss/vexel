// Phone access: a locked door on 127.0.0.1:5174 (only the door is put on the internet, through a tunnel),
// and Telegram messages with the link and how the work is going. State: <data>/remote.json (key, link, chat).
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import { getSettings } from './settings.js';
import { DATA, PUBLIC, readJson, writeJson } from './paths.js';

const FILE = path.join(DATA, 'remote.json');
const read = () => readJson(FILE, {});
const save = (patch) => { const x = { ...read(), ...patch }; writeJson(FILE, x, { space: 0, secret: true }); return x; }; // it holds the phone key (on Windows the file is as private as your user folder, no more)
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
export const DOOR = 5174;
const G = (globalThis.growthlabRemote ??= { door: null, tunnel: null, restarts: 0 });

export const key = () => read().key || save({ key: crypto.randomBytes(32).toString('base64url') }).key;
export function same(a, b) { const x = Buffer.from(String(a || '')), y = Buffer.from(String(b || '')); return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y); }
// Serveo shows free links a warning page first, which would drop the key; this setting skips it (Serveo removes it again).
export const link = () => { const u = PUBLIC || read().url; return u ? `${u}/?key=${key()}${/serveo/.test(u) ? '&serveo-skip-browser-warning=true' : ''}` : null; };
export function newKey() { save({ key: crypto.randomBytes(32).toString('base64url') }); return state(); }
// Only the chat that sends this code (shown on the Settings page) is paired: anyone can find a bot and write to it.
const pairCode = () => read().code || save({ code: String(crypto.randomInt(10000000, 100000000)) }).code;
const isOn = () => !!PUBLIC || getSettings().remote === 'on' || process.env.VEXEL_REMOTE === 'on';
export const state = () => {
  const x = read(), s = getSettings(), waiting = !!s.telegramToken && !x.chat;
  return { on: isOn(), hosted: !!PUBLIC, url: PUBLIC || x.url || null, link: link(), fixed: !!(x.url && x.name && x.url.includes(x.name)), register: x.register || null, chat: !!x.chat, telegram: !!s.telegramToken, waiting, code: waiting ? pairCode() : null };
};

// The form takes a pasted link or key: a phone's home-screen app keeps its own cookies, so it must be unlocked once too.
const LOCKED = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#070a0d"><title>Vexel</title>
<body style="margin:0;font:16px system-ui,sans-serif;background:#070a0d;color:#edf4f7;display:grid;place-items:center;min-height:100vh;text-align:center">
<div style="padding:24px;max-width:420px"><img src="data:image/svg+xml;base64,${Buffer.from(fs.readFileSync(new URL('../public/logo.svg', import.meta.url))).toString('base64')}" width="84" height="84" alt="">
<h1 style="margin:16px 0 6px">Vexel is locked</h1><p style="color:#8499aa">Open it with your link (Telegram or Settings → Phone on your PC), or paste the link here.</p>
<form style="display:flex;gap:8px;margin-top:18px" onsubmit="var v=this.k.value,m=/key=([\\w-]+)/.exec(v);location.href='/?key='+encodeURIComponent(m?m[1]:v.trim())+(/serveo/.test(location.host)?'&amp;serveo-skip-browser-warning=true':'');return false">
<input name="k" aria-label="Your link or key" placeholder="Paste your link" autocomplete="off" style="flex:1;min-width:0;padding:12px;border-radius:12px;border:1px solid #21303d;background:#10161d;color:#edf4f7;font:inherit">
<button style="padding:12px 18px;border:0;border-radius:12px;background:linear-gradient(135deg,#00d084,#06b6d4);color:#031511;font:700 16px system-ui;cursor:pointer">Open</button></form></div>`.replace('&amp;', '&');

// ---------- the built site for phones ----------
// The development site is ~200 small files; through a tunnel that is slow, so phones get the built site
// (a few files), made again in the background whenever the sources change. It is built aside and copied in when ready,
// so during a rebuild phones keep the last build; only before the very first one do they get the development site.
const ROOT = fileURLToPath(new URL('..', import.meta.url)), DIST = path.join(ROOT, 'dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
const newest = (p) => { try { const s = fs.statSync(p); return s.isDirectory() ? Math.max(0, ...fs.readdirSync(p).map((f) => newest(path.join(p, f)))) : s.mtimeMs; } catch { return 0; } };
const NEXT = path.join(ROOT, 'node_modules', '.phone-build'); // where Vite's watcher does not look
// Older assets stay for a week: a page left open on the phone may still ask for them.
export function swapIn(next, dist) {
  fs.cpSync(next, dist, { recursive: true, force: true });
  const assets = path.join(dist, 'assets');
  for (const f of fs.readdirSync(assets)) {
    const old = path.join(assets, f);
    if (!fs.existsSync(path.join(next, 'assets', f)) && Date.now() - fs.statSync(old).mtimeMs > 7 * 86400000) fs.rmSync(old, { force: true });
  }
}
function built() {
  if (Date.now() - (G.checked || 0) < 20000) return G.ready;
  G.checked = Date.now();
  const made = newest(path.join(DIST, 'index.html'));
  G.ready = made > 0;
  if (made <= Math.max(newest(path.join(ROOT, 'src')), newest(path.join(ROOT, 'public')), newest(path.join(ROOT, 'index.html'))) && !G.building && fs.existsSync(path.join(ROOT, 'node_modules', 'vite'))) {
    G.building = true;
    const p = spawn(process.execPath, [path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--outDir', NEXT, '--emptyOutDir', '--logLevel', 'error'], { cwd: ROOT, windowsHide: true, stdio: 'ignore', env: { ...process.env, NODE_ENV: 'production' } }); // the running site sets 'development', which builds a React twice as big and slow
    const done = (code) => {
      if (code === 0) try { swapIn(NEXT, DIST); } catch (e) { console.error('Phone build:', e.message); }
      G.building = false; G.checked = 0;
    };
    p.on('exit', done); p.on('error', done);
  }
  return G.ready;
}
const zipped = new Map();
function serveBuilt(req, res, DIST, fresh) {
  if (!['GET', 'HEAD'].includes(req.method) || req.url.startsWith('/api/') || !fresh()) return false;
  let file, stat;
  try { file = path.join(DIST, decodeURIComponent(new URL(req.url, 'http://door').pathname)); } catch { return false; }
  if (file !== DIST && !file.startsWith(DIST + path.sep)) return false;
  stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile()) {
    if (!/text\/html/.test(req.headers.accept || '')) return false;
    file = path.join(DIST, 'index.html');
    stat = fs.statSync(file, { throwIfNoEntry: false });
    if (!stat) return false;
  }
  const type = TYPES[path.extname(file)] || 'application/octet-stream';
  let body = fs.readFileSync(file);
  const headers = { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Cache-Control': file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : /html|manifest/.test(type) ? 'no-cache' : 'public, max-age=86400' };
  if (/gzip/.test(req.headers['accept-encoding'] || '') && /text|json|svg|manifest/.test(type)) {
    const z = zipped.get(file);
    body = z?.at === stat.mtimeMs ? z.body : zipped.set(file, { at: stat.mtimeMs, body: zlib.gzipSync(body) }).get(file).body;
    Object.assign(headers, { 'Content-Encoding': 'gzip', Vary: 'Accept-Encoding' });
  }
  res.writeHead(200, { ...headers, 'Content-Length': body.length });
  res.end(req.method === 'HEAD' ? undefined : body);
  return true;
}

// Every request needs the key: once in the address (then a cookie), so nothing of the real site is reachable without it.
const PACKABLE = /json|javascript|css|html|svg|text\/plain/; // not videos, and not the chat's event stream
export function door(upstreamPort = 5173, { fast = true, dist = DIST, fresh = built } = {}) {
  const server = http.createServer((req, res) => {
    const k = key(), u = new URL(req.url, 'http://door'), cookie = /(?:^|;\s*)gl_key=([\w-]+)/.exec(req.headers.cookie || '')?.[1];
    if (u.searchParams.has('key')) {
      if (!same(u.searchParams.get('key'), k)) { res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(LOCKED); }
      res.writeHead(302, { Location: '/', 'Set-Cookie': `gl_key=${k}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${60 * 86400}`, 'Cache-Control': 'no-store' });
      return res.end();
    }
    if (!same(cookie, k)) { req.resume(); res.writeHead(401, { 'Content-Type': 'text/html; charset=utf-8', 'X-Clipnaut': 'door', 'X-Vexel': 'door' }); return res.end(LOCKED); }
    // Another site (even a neighbour on the same tunnel domain) may only open pages here, never act: the cookie alone is no proof.
    const site = req.headers['sec-fetch-site'], own = (o) => { try { return new URL(o).host === req.headers.host || o === new URL(read().url).origin; } catch { return false; } };
    if ((site && !['same-origin', 'none'].includes(site) && !(req.method === 'GET' && req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document')) || (req.headers.origin && !['GET', 'HEAD'].includes(req.method) && !own(req.headers.origin))) {
      req.resume(); res.writeHead(403, { 'Content-Type': 'text/plain' }); return res.end('Forbidden');
    }
    if (fast && serveBuilt(req, res, dist, fresh)) return undefined;
    // To the site the request looks local; the cookie is SameSite=Lax, so other websites cannot send it along with a POST.
    const headers = { ...req.headers, host: `localhost:${upstreamPort}`, cookie: String(req.headers.cookie || '').replace(/(?:^|;\s*)gl_key=[\w-]+/, '') };
    if (headers.origin) headers.origin = `http://localhost:${upstreamPort}`;
    const up = http.request({ host: 'localhost', port: upstreamPort, method: req.method, path: req.url, headers }, (r) => {
      const zip = r.statusCode === 200 && /gzip/.test(req.headers['accept-encoding'] || '') && PACKABLE.test(r.headers['content-type'] || '') && !r.headers['content-encoding'];
      const h = { ...r.headers };
      if (zip) { delete h['content-length']; Object.assign(h, { 'content-encoding': 'gzip', vary: 'Accept-Encoding' }); }
      res.writeHead(r.statusCode, h);
      pipeline(...(zip ? [r, zlib.createGzip(), res] : [r, res]), () => {});
    });
    // A phone that goes away must not leave the site sending (an open video file cannot be replaced on Windows).
    res.on('close', () => { if (!res.writableFinished) up.destroy(); });
    up.on('error', (e) => { if (!res.headersSent && !res.destroyed) console.error('Door:', e.code || e.message); if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain' }); res.end('Vexel is restarting. Try again in a minute.'); });
    req.pipe(up);
    return undefined;
  }).on('upgrade', (req, socket) => socket.destroy()); // no live reloading from outside
  server.requestTimeout = 3600000; // a long video from a phone takes more than Node's 5 minutes
  return server;
}

// ---------- tunnel ----------
// Not Serveo's sign-in page (console.serveo.net), which it prints next to the address.
const URLS = /https:\/\/(?!console\.)[\w.-]+\.(?:lhr\.life|trycloudflare\.com|serveousercontent\.com|serveo\.net)/;
export const findUrl = (text) => URLS.exec(text)?.[0] || null;
const REGISTER = /https:\/\/console\.serveo\.net\/ssh\/keys\?add=[\w%.-]+/;
const has = (cmd) => { try { execFileSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { stdio: 'ignore' }); return true; } catch { return false; } };
// Serveo keeps the same address for a key once its owner signs in to Serveo one time (Settings shows the link).
function tunnelKey() {
  const file = path.join(DATA, 'tunnel_key');
  if (!fs.existsSync(file)) try { execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'clipnaut-tunnel', '-f', file], { windowsHide: true, stdio: 'ignore' }); } catch { return null; }
  return file;
}
const isTunnel = (pid) => {
  try {
    if (process.platform === 'win32') return /"(ssh|cloudflared)\.exe"/i.test(execFileSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { windowsHide: true, encoding: 'utf8' }));
    return /^(ssh|cloudflared)$/i.test(execFileSync('ps', ['-p', String(pid), '-o', 'comm='], { encoding: 'utf8' }).trim());
  } catch { return false; }
};
// spare: a second try at serveo while the slow tunnel keeps working; it takes over only once it has an address.
export function startTunnel(spare = false) {
  const old = !spare && read().pid;
  if (old && isTunnel(old)) { try { process.kill(old); } catch { /* already gone */ } } // left from before a restart; after a reboot the number may belong to another program
  const name = read().name || save({ name: `clipnaut-${crypto.randomBytes(4).toString('hex')}` }).name, id = tunnelKey();
  // Cloudflare when installed; otherwise Windows' own ssh (no account, nothing to install): serveo, which is fast,
  // and localhost.run (slow: about 4 KB a second) when serveo keeps failing.
  const ssh = (host, sub) => ['ssh', ['-T', ...(id && sub ? ['-i', id, '-o', 'IdentitiesOnly=yes'] : []), '-o', 'StrictHostKeyChecking=accept-new', '-o', 'ServerAliveInterval=30', '-o', 'ServerAliveCountMax=3', '-o', 'ExitOnForwardFailure=yes', '-R', `${sub && id ? `${name}:` : ''}80:127.0.0.1:${DOOR}`, host]];
  const [cmd, args] = has('cloudflared') ? ['cloudflared', ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${DOOR}`]] : !spare && G.restarts % 4 === 3 ? ssh('nokey@localhost.run') : ssh('serveo.net', true);
  const p = (G.spawn || spawn)(cmd, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }); // Windows' ssh gives no address when its input is closed
  if (spare) {
    G.spare = p;
    setTimeout(() => G.spare === p && p.kill(), 60000).unref();
  } else {
    G.tunnel = p;
    save({ pid: p.pid });
  }
  const look = (chunk) => {
    const text = String(chunk), url = findUrl(text), reg = REGISTER.exec(text)?.[0];
    if (reg) save({ register: reg });
    if (url && G.spare === p) {
      const slow = G.tunnel;
      G.spare = null; G.tunnel = p; slow?.kill();
      save({ pid: p.pid });
    }
    if (!url || G.tunnel !== p || url === read().url) return;
    save({ url, ...(url.includes(name) && { register: null }) });
    G.restarts = 0;
    if (process.env.VEXEL_REMOTE === 'on') console.log(`\n  Vexel remote link: ${link()}\n`);
    tell(`🔗 Vexel is open from your phone:\n${link()}\n\nKeep this link to yourself: it is the key.`);
  };
  p.stdout.on('data', look); p.stderr.on('data', look);
  p.on('error', () => {});
  p.on('exit', () => {
    if (G.spare === p) G.spare = null;
    if (G.tunnel !== p) return;
    G.tunnel = null;
    if (isOn()) setTimeout(() => isOn() && !G.tunnel && startTunnel(), Math.min(300000, 10000 * 2 ** G.restarts++));
  });
}
export const upgrade = () => { if (G.tunnel && !G.spare && /lhr\.life/.test(read().url || '')) startTunnel(true); };
// A tunnel can stay connected while its address stops answering: connect again after 3 misses in a row. Only for an
// address this PC has reached before, so a network that cannot call itself does not keep changing the link.
export async function check() {
  const url = read().url, p = G.tunnel;
  if (!url || !p) return;
  const ok = await fetch(url, { headers: { 'serveo-skip-browser-warning': 'true' }, signal: AbortSignal.timeout(20000) }).then((r) => r.headers.has('x-clipnaut'), () => false);
  if (G.tunnel !== p) return;
  if (ok) { G.reached = url; G.misses = 0; return; }
  if (G.reached === url && ++G.misses >= 3) { G.misses = 0; G.reached = null; p.kill(); }
}
// After signing in to Serveo: connect again to get the fixed address.
export function reconnect() { if (G.tunnel) { G.restarts = 0; G.tunnel.kill(); } return state(); }

export function apply() {
  const on = isOn();
  if (on && !G.door) { G.door = door(); G.door.on('error', (e) => console.error('Phone access:', e.message)); G.door.listen(DOOR, PUBLIC ? '0.0.0.0' : '127.0.0.1'); if (PUBLIC) console.log(`\n  Your private Vexel link: ${link()}\n`); }
  if (on && !PUBLIC && !G.tunnel) startTunnel();
  if (!on) {
    if (G.tunnel) { const t = G.tunnel; G.tunnel = null; t.kill(); }
    G.spare?.kill();
    if (G.door) { G.door.close(); G.door = null; }
    save({ url: null, pid: null });
  }
  return state();
}

// ---------- Telegram ----------
const tg = async (method, body) => {
  const token = getSettings().telegramToken;
  if (!token) throw fail('Add a Telegram bot token first.');
  const r = await fetch(`https://api.telegram.org/bot${token}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) throw fail(r.status === 401 || r.status === 404 ? 'Telegram rejected the bot token. Copy it again from @BotFather.' : `Telegram: ${j.description || r.status}`, 502);
  return j.result;
};
export async function tell(text, extra = {}) {
  const chat = read().chat;
  if (!chat || !getSettings().telegramToken) return false;
  await tg('sendMessage', { chat_id: chat, text: text.slice(0, 4000), disable_web_page_preview: true, ...extra }).catch((e) => console.error('Telegram:', e.message));
  return true;
}
export const forget = () => { save({ chat: null, offset: 0, code: null }); return state(); };

export const BOT_COMMANDS = [
  { command: 'link', description: 'Give the link for the phone app' },
  { command: 'status', description: 'Vexel status, next posts & alerts' },
  { command: 'schedule', description: 'Upcoming scheduled posts across channels' },
  { command: 'review', description: 'Approve or delete waiting review posts' },
  { command: 'views', description: '24h views & top performing clips' },
  { command: 'clean', description: 'Free disk space (recordings & old clips)' },
  { command: 'pause', description: 'Pause or resume channels remotely' },
];
const MAIN_KEYBOARD = {
  keyboard: [
    [{ text: '🔗 Give the link' }, { text: '📊 Status' }, { text: '👀 Review' }],
    [{ text: '📅 Schedule' }, { text: '📈 Views' }, { text: '🧹 Free Space' }, { text: '⏸ Pause / Resume' }],
  ],
  resize_keyboard: true,
  is_persistent: true,
};
export const isLinkCommand = (text) => {
  const t = String(text || '').trim();
  return /^\/(?:link|give_link|give_the_link|app|phone)(?:@\w+)?(?:\s|$)/i.test(t)
    || /^(?:🔗\s*)?(?:give\s+(?:me\s+)?(?:the\s+)?)?(?:phone\s+|app\s+)?link\s*$/i.test(t);
};
export function classifyCommand(text) {
  const t = String(text || '').trim();
  if (isLinkCommand(t)) return 'link';
  if (/^\/review(?:@\w+)?(?:\s|$)|^(?:👀\s*)?(?:review|waiting|approve)$/i.test(t)) return 'review';
  if (/^\/schedule(?:@\w+)?(?:\s|$)|^(?:📅\s*)?(?:schedule|next\s+posts?)$/i.test(t)) return 'schedule';
  if (/^\/views(?:@\w+)?(?:\s|$)|^(?:📈\s*)?(?:views|stats|analytics)$/i.test(t)) return 'views';
  if (/^\/clean(?:@\w+)?(?:\s|$)|^(?:🧹\s*)?(?:free\s+space|clean(?:\s+disk|\s+storage)?)$/i.test(t)) return 'clean';
  if (/^\/pause(?:@\w+)?(?:\s|$)|^\/resume(?:@\w+)?(?:\s|$)|^(?:⏸\s*)?(?:pause\s*\/\s*resume|pause|resume)$/i.test(t)) return 'pause';
  return 'status';
}
export async function syncCommands() {
  const token = getSettings().telegramToken;
  const sig = `${token}:${BOT_COMMANDS.map((c) => c.command).join(',')}`;
  if (!token || G.cmdsSig === sig) return false;
  try {
    await tg('setMyCommands', { commands: BOT_COMMANDS });
    G.cmdsSig = sig;
    return true;
  } catch (e) {
    console.error('Telegram commands:', e.message);
    return false;
  }
}
async function sendPhoneLink() {
  const u = link();
  if (u) {
    return tell(`🔗 Vexel phone app:\n${u}`, {
      reply_markup: { inline_keyboard: [[{ text: '📱 Open Vexel Phone App', url: u }]] },
    });
  }
  if (getSettings().remote === 'on') {
    apply();
    return tell('⏳ Starting your phone app link right now… tap "🔗 Give the link" again in 5 seconds.', { reply_markup: MAIN_KEYBOARD });
  }
  return tell('Phone access is off. Turn it on in Vexel → Settings → Phone, then tap /link.', { reply_markup: MAIN_KEYBOARD });
}

// Messages to the bot: the private chat that sends the pairing code is paired; after that only it is answered.
const H = {
  status: async () => 'Vexel is running.',
  schedule: async () => 'No schedule handler configured.',
  views: async () => 'No views handler configured.',
  clean: async () => 'No cleanup handler configured.',
  pauseMenu: () => ({ text: 'No channels configured.' }),
  togglePause: () => ({ text: 'No channels configured.' }),
  reviewMenu: () => ({ text: 'No review handler configured.' }),
  handleReviewAction: async () => ({ text: 'No review handler configured.' }),
};
export const setStatus = (fn) => { H.status = fn; };
export const setHandlers = (map) => Object.assign(H, map);
async function poll() {
  if (!getSettings().telegramToken || G.polling) return;
  G.polling = true;
  try {
    await syncCommands();
    const x = read();
    for (const u of await tg('getUpdates', { offset: x.offset || 0, timeout: 0, allowed_updates: ['message', 'callback_query'] })) {
      save({ offset: u.update_id + 1 });
      const chat = read().chat;
      if (u.callback_query) {
        const cq = u.callback_query;
        if (cq.message?.chat?.id !== chat) continue;
        const [prefix, action, target] = String(cq.data || '').split(':');
        if (prefix === 'ctl') {
          const updated = await H.togglePause(action, target);
          await tg('answerCallbackQuery', { callback_query_id: cq.id, text: 'Updated!' }).catch(() => {});
          await tg('editMessageText', { chat_id: chat, message_id: cq.message.message_id, text: updated.text, reply_markup: updated.reply_markup }).catch(() => {});
        } else if (prefix === 'rev') {
          const updated = await H.handleReviewAction(action, target);
          await tg('answerCallbackQuery', { callback_query_id: cq.id, text: updated.toast || 'Done!' }).catch(() => {});
          await tg('editMessageText', { chat_id: chat, message_id: cq.message.message_id, text: updated.text, ...(updated.reply_markup && { reply_markup: updated.reply_markup }) }).catch(() => {});
        }
        continue;
      }
      const m = u.message;
      if (!m?.chat?.id) continue;
      const digits = String(m.text || '').replace(/\D/g, '');
      if (!chat && m.chat.type === 'private' && x.code && digits !== x.code) {
        if (digits.length >= 6) { save({ code: String(crypto.randomInt(10000000, 100000000)) }); x.code = read().code; } // a wrong guess burns the code
        await tg('sendMessage', { chat_id: m.chat.id, text: digits.length >= 6 ? 'That code is not right. Open Vexel → Settings → Phone and send the code shown there now.' : 'Hi! Send me the code shown in Vexel → Settings → Phone.' }).catch(() => {});
        continue;
      }
      if (!chat && m.chat.type === 'private' && x.code && String(m.text || '').replace(/\D/g, '') === x.code) {
        save({ chat: m.chat.id, code: null });
        await tell(`✅ Connected. Vexel will message you here: the phone link, posts that went out, and anything that needs you.\n\nUse the buttons below anytime!${link() ? `\n\n🔗 ${link()}` : ''}`, { reply_markup: MAIN_KEYBOARD });
      } else if (m.chat.id === chat) {
        const cmd = classifyCommand(m.text);
        if (cmd === 'link') await sendPhoneLink();
        else if (cmd === 'review') {
          const menu = await H.reviewMenu();
          await tell(menu.text, menu.reply_markup ? { reply_markup: menu.reply_markup } : { reply_markup: MAIN_KEYBOARD });
        } else if (cmd === 'schedule') await tell(await H.schedule(), { reply_markup: MAIN_KEYBOARD });
        else if (cmd === 'views') await tell(await H.views(), { reply_markup: MAIN_KEYBOARD });
        else if (cmd === 'clean') await tell(await H.clean(), { reply_markup: MAIN_KEYBOARD });
        else if (cmd === 'pause') {
          const menu = await H.pauseMenu();
          await tell(menu.text, menu.reply_markup ? { reply_markup: menu.reply_markup } : { reply_markup: MAIN_KEYBOARD });
        } else await tell(await H.status(), { reply_markup: MAIN_KEYBOARD });
      }
    }
  } catch (e) { if (e.status !== 400) console.error('Telegram:', e.message); } finally { G.polling = false; }
}

if (!process.env.NODE_TEST_CONTEXT) {
  apply();
  syncCommands();
  clearInterval(G.poller);
  G.poller = setInterval(poll, 4000);
  clearInterval(G.watch);
  let minute = 0;
  G.watch = setInterval(() => { check(); if (++minute % 5 === 0) upgrade(); }, 60000);
}
