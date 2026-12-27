import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { EventEmitter } from 'node:events';

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'gl-remote-'));
process.env.CLIPNAUT_HOME = path.join(home, 'data'); // the key file must not touch the real one
const remote = await import('./remote.js');
test.after(() => fs.rmSync(home, { recursive: true, force: true }));

const listen = (s) => new Promise((ok) => s.listen(0, '127.0.0.1', () => ok(s.address().port)));
const get = (port, p, headers = {}, method = 'GET') => new Promise((ok, no) => http.request({ host: '127.0.0.1', port, path: p, headers, method }, (r) => { let b = ''; r.on('data', (c) => { b += c; }); r.on('end', () => ok({ status: r.statusCode, headers: r.headers, body: b })); }).on('error', no).end());

test('the door lets nothing through without the key, and passes everything with it', async () => {
  const seen = [];
  const site = http.createServer((req, res) => { seen.push({ url: req.url, host: req.headers.host, origin: req.headers.origin, cookie: req.headers.cookie }); res.end('site'); });
  const sitePort = await listen(site), door = remote.door(sitePort, { fast: false }), port = await listen(door), k = remote.key();
  try {
    for (const p of ['/', '/api/settings', '/@fs/C:/Users/x/.vidiq-clone/settings.json', '/?key=wrong']) assert.equal((await get(port, p)).status, 401);
    assert.equal((await get(port, '/api/settings', { cookie: 'gl_key=nope' })).status, 401);
    assert.equal(seen.length, 0);
    const open = await get(port, `/?key=${k}`);
    assert.equal(open.status, 302);
    assert.match(open.headers['set-cookie'][0], /HttpOnly; Secure; SameSite=Lax/);
    // A neighbour on the same tunnel domain has the cookie sent along, but may not act; the phone's own page may.
    assert.equal((await get(port, '/api/x', { host: 'abc.lhr.life', cookie: `gl_key=${k}`, origin: 'https://evil.lhr.life' }, 'POST')).status, 403);
    assert.equal((await get(port, '/api/x', { host: 'abc.lhr.life', cookie: `gl_key=${k}`, 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'no-cors' })).status, 403);
    assert.equal((await get(port, '/api/keywords?q=x', { host: 'abc.lhr.life', cookie: `gl_key=${k}`, 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'iframe' })).status, 403); // a hidden frame is no page opening
    assert.equal(seen.length, 0);
    const r = await get(port, '/api/x?a=1', { host: 'abc.lhr.life', cookie: `gl_key=${k}; other=1`, origin: 'https://abc.lhr.life', 'sec-fetch-site': 'same-origin' }, 'POST');
    assert.deepEqual([r.status, r.body], [200, 'site']);
    assert.deepEqual(seen[0], { url: '/api/x?a=1', host: `localhost:${sitePort}`, origin: `http://localhost:${sitePort}`, cookie: '; other=1' });
  } finally { door.close(); site.close(); }
});

test('through the door text is packed, videos are not, and the locked page says it is Clipnaut', async () => {
  const site = http.createServer((req, res) => { res.setHeader('Content-Type', req.url === '/api/v' ? 'video/mp4' : 'application/json'); res.end(JSON.stringify({ x: 'y'.repeat(5000) })); });
  const sitePort = await listen(site), door = remote.door(sitePort, { fast: false }), port = await listen(door), c = { cookie: `gl_key=${remote.key()}`, 'accept-encoding': 'gzip' };
  try {
    const bytes = (p) => new Promise((ok) => http.get({ host: '127.0.0.1', port, path: p, headers: c }, (r) => { const b = []; r.on('data', (x) => b.push(x)); r.on('end', () => ok({ headers: r.headers, body: Buffer.concat(b) })); }));
    const json = await bytes('/api/j');
    assert.equal(json.headers['content-encoding'], 'gzip');
    assert.equal(JSON.parse(zlib.gunzipSync(json.body)).x.length, 5000);
    assert.equal((await bytes('/api/v')).headers['content-encoding'], undefined);
    assert.equal((await get(port, '/')).headers['x-clipnaut'], 'door');
  } finally { door.close(); site.close(); }
});

test('a second serveo try takes over from the slow tunnel only once it has an address', () => {
  const made = [], G = globalThis.growthlabRemote;
  G.spawn = () => {
    const p = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), dead: false, kill() { this.dead = true; this.emit('exit'); } });
    made.push(p);
    return p;
  };
  G.restarts = 3;
  remote.startTunnel();
  made[0].stdout.emit('data', 'https://abc123.lhr.life\n');
  remote.upgrade();
  assert.deepEqual([made.length, made[0].dead, G.tunnel === made[0]], [2, false, true]);
  made[1].stdout.emit('data', 'Forwarding HTTP traffic from https://ff00.serveousercontent.com\n');
  assert.deepEqual([made[0].dead, G.tunnel === made[1], remote.state().url], [true, true, 'https://ff00.serveousercontent.com']);
  remote.upgrade();
  assert.equal(made.length, 2); // already on the fast one
});

test('a new build is copied in, and only week-old assets are cleared', () => {
  const next = path.join(home, 'next'), dist = path.join(home, 'swap');
  for (const d of [next, dist]) fs.mkdirSync(path.join(d, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(next, 'index.html'), 'new'); fs.writeFileSync(path.join(next, 'assets', 'new.js'), '1');
  for (const f of ['old.js', 'recent.js']) fs.writeFileSync(path.join(dist, 'assets', f), '0');
  const long = new Date(Date.now() - 8 * 86400000);
  fs.utimesSync(path.join(dist, 'assets', 'old.js'), long, long);
  remote.swapIn(next, dist);
  assert.deepEqual(fs.readdirSync(path.join(dist, 'assets')).sort(), ['new.js', 'recent.js']);
  assert.equal(fs.readFileSync(path.join(dist, 'index.html'), 'utf8'), 'new');
});

test('keys compare safely, a new key locks old links, and tunnel addresses are found', () => {
  assert.ok(remote.same('abc', 'abc') && !remote.same('abc', 'abd') && !remote.same('', '') && !remote.same('a', 'ab'));
  const k = remote.key();
  remote.newKey();
  assert.notEqual(remote.key(), k);
  assert.equal(remote.findUrl('blah f12a.app.lhr.life tunneled with tls termination, https://f12a44.app.lhr.life\n'), 'https://f12a44.app.lhr.life');
  assert.equal(remote.findUrl('INF |  https://some-words-here.trycloudflare.com  |'), 'https://some-words-here.trycloudflare.com');
  assert.equal(remote.findUrl('Forwarding HTTP traffic from https://3f2a1b.serveousercontent.com\n'), 'https://3f2a1b.serveousercontent.com');
  assert.equal(remote.findUrl('https://evil.com'), null);
  assert.equal(remote.findUrl('register at https://console.serveo.net/ssh/keys?add=SHA256%3Ax\nForwarding HTTP traffic from https://ab12.serveousercontent.com'), 'https://ab12.serveousercontent.com');
  assert.equal(remote.findUrl('https://console.serveo.net/ssh/keys?add=x'), null);
});

test('phones get the built site: only files inside it, the page for unknown addresses, never the key file', async () => {
  const dist = path.join(home, 'dist');
  fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });
  fs.writeFileSync(path.join(dist, 'index.html'), '<p>built</p>');
  fs.writeFileSync(path.join(dist, 'assets', 'a.js'), 'x'.repeat(5000));
  fs.writeFileSync(path.join(home, 'secret.txt'), 'TOPSECRET');
  const site = http.createServer((req, res) => res.end(`dev ${req.url}`));
  const sitePort = await listen(site), door = remote.door(sitePort, { dist, fresh: () => true }), port = await listen(door), c = { cookie: `gl_key=${remote.key()}` };
  try {
    const js = await get(port, '/assets/a.js', { ...c, 'accept-encoding': 'gzip' });
    assert.deepEqual([js.status, js.headers['content-encoding'], js.headers['cache-control']], [200, 'gzip', 'public, max-age=31536000, immutable']);
    assert.equal((await get(port, '/', { ...c, accept: 'text/html' })).body, '<p>built</p>');
    assert.equal((await get(port, '/calendar', { ...c, accept: 'text/html' })).body, '<p>built</p>');
    for (const p of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%5csecret.txt', '/assets/..%2f..%2fsecret.txt']) assert.ok(!(await get(port, p, c)).body.includes('TOPSECRET'), p);
    assert.equal((await get(port, '/api/x', c)).body, 'dev /api/x');
    assert.equal((await get(port, '/assets/a.js')).status, 401);
  } finally { door.close(); site.close(); }
});

test('isLinkCommand and classifyCommand recognize all Telegram Control commands and buttons', () => {
  for (const s of ['/link', '/link@vexel_control_bot', '/give_link', '/give_the_link', '/app', 'give the link', 'Give me the link', 'phone link', '🔗 Give the link', 'link']) {
    assert.equal(remote.isLinkCommand(s), true, s);
    assert.equal(remote.classifyCommand(s), 'link', s);
  }
  assert.equal(remote.classifyCommand('/schedule'), 'schedule');
  assert.equal(remote.classifyCommand('📅 Schedule'), 'schedule');
  assert.equal(remote.classifyCommand('/review'), 'review');
  assert.equal(remote.classifyCommand('👀 Review'), 'review');
  assert.equal(remote.classifyCommand('/views'), 'views');
  assert.equal(remote.classifyCommand('📈 Views'), 'views');
  assert.equal(remote.classifyCommand('/clean'), 'clean');
  assert.equal(remote.classifyCommand('🧹 Free Space'), 'clean');
  assert.equal(remote.classifyCommand('/pause'), 'pause');
  assert.equal(remote.classifyCommand('⏸ Pause / Resume'), 'pause');
  for (const s of ['/status', '📊 Status', 'how are my videos?', '']) {
    assert.equal(remote.isLinkCommand(s), false, s);
    assert.equal(remote.classifyCommand(s), 'status', s);
  }
});
