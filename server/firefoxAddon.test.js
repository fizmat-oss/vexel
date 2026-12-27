import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-firefox-'));
process.env.CLIPNAUT_FIREFOX_PROFILES = path.join(root, 'Profiles');
process.env.CLIPNAUT_FIREFOX_EXE = process.execPath; // any existing file; nothing is started here
process.env.CLIPNAUT_FIREFOX_KNOWN = path.join(root, 'firefox-accounts.json');
const ff = await import('./firefoxAddon.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const frame = (o) => { const s = JSON.stringify(o); return `${Buffer.byteLength(s)}:${s}`; };

test('debugger packets are read whole even when split or joined', () => {
  const got = [];
  const feed = ff.packets((m) => got.push(m));
  const all = Buffer.from(frame({ a: 'é' }) + frame({ b: 2 }));
  feed(all.subarray(0, 3)); feed(all.subarray(3, 12)); feed(all.subarray(12));
  assert.deepEqual(got, [{ a: 'é' }, { b: 2 }]);
});

test('Firefox posts TikTok only once a profile has the Clipnaut user.js', () => {
  assert.equal(ff.ready(), false); // no Firefox profiles at all
  fs.mkdirSync(path.join(root, 'Profiles', 'a.default'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Profiles', 'a.default', 'user.js'), 'user_pref("x", 1);');
  assert.equal(ff.ready(), false);
  fs.mkdirSync(path.join(root, 'Profiles', 'b.default-release'));
  fs.writeFileSync(path.join(root, 'Profiles', 'b.default-release', 'user.js'), ff.USER_JS);
  assert.equal(ff.ready(), true);
});

test("Clipnaut lets in only the Clipnaut add-on's own moz-extension address, read from prefs.js", () => {
  const prefs = (dir, text) => { fs.mkdirSync(path.join(root, 'Profiles', dir), { recursive: true }); fs.writeFileSync(path.join(root, 'Profiles', dir, 'prefs.js'), text); };
  prefs('b.default-release', 'user_pref("extensions.webextensions.uuids", "{\\"other@x\\":\\"11111111-1111-1111-1111-111111111111\\",\\"clipnaut@local\\":\\"04a5b4bc-fe1b-4eae-8b66-61d93384e1ae\\"}");\n');
  assert.deepEqual(ff.extensionOrigins(), ['moz-extension://04a5b4bc-fe1b-4eae-8b66-61d93384e1ae']);
  prefs('a.default', 'user_pref("extensions.webextensions.uuids", "{\\"other@x\\":\\"22222222-2222-2222-2222-222222222222\\"}");\n');
  assert.deepEqual(ff.extensionOrigins(), ['moz-extension://04a5b4bc-fe1b-4eae-8b66-61d93384e1ae']); // another add-on's address is not let in
});

// A pretend Firefox debugger server; `has` lists the add-ons it already has.
async function fakeFirefox(has, run) {
  const asked = [];
  const server = net.createServer((sock) => {
    sock.write(frame({ from: 'root', applicationType: 'browser' }));
    sock.on('data', ff.packets((m) => {
      asked.push(m);
      if (m.type === 'listAddons') sock.write(frame({ from: 'root', addons: has.map((id) => ({ id, actor: `server1.${id}` })) }));
      if (m.type === 'getRoot') sock.write(frame({ from: 'root', addonsActor: 'server1.addons2' }));
      if (m.type === 'installTemporaryAddon') sock.write(frame({ from: m.to, addon: { id: 'clipnaut@local' } }));
    }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try { await run(server.address().port); } finally { server.close(); }
  return asked;
}

test('the add-on is installed the way Firefox asks: hello, listAddons, getRoot, installTemporaryAddon', async () => {
  const asked = await fakeFirefox(['other@x'], async (port) => assert.equal(await ff.loadAddon({ port, addonPath: 'C:\\x' }), 'clipnaut@local'));
  assert.deepEqual(asked, [{ to: 'root', type: 'listAddons' }, { to: 'root', type: 'getRoot' }, { to: 'server1.addons2', type: 'installTemporaryAddon', addonPath: 'C:\\x', openDevTools: false }]);
});

test('a Firefox that already has the add-on keeps it (a reinstall would cut a post in half), unless forced', async () => {
  const kept = await fakeFirefox(['clipnaut@local'], async (port) => assert.equal(await ff.loadAddon({ port }), 'clipnaut@local'));
  assert.deepEqual(kept.map((m) => m.type), ['listAddons']);
  const forced = await fakeFirefox(['clipnaut@local'], async (port) => assert.equal(await ff.loadAddon({ port, force: true }), 'clipnaut@local'));
  assert.deepEqual(forced.map((m) => m.type), ['listAddons', 'getRoot', 'installTemporaryAddon']);
});

test('the accounts Firefox reported are kept across restarts, written at most hourly, and forgotten after 14 days', () => {
  const day = 86400000, t = Date.UTC(2026, 11, 5);
  ff.remember('@First__Account', t);
  ff.remember('first__account', t + 60000); // within the hour: no new write
  ff.remember('@second_account', t + 2 * day);
  assert.deepEqual(ff.knownAccounts(t + 2 * day), { first__account: t, second_account: t + 2 * day });
  assert.deepEqual(JSON.parse(fs.readFileSync(process.env.CLIPNAUT_FIREFOX_KNOWN, 'utf8')), { first__account: t, second_account: t + 2 * day });
  assert.deepEqual(ff.knownAccounts(t + 15 * day), { second_account: t + 2 * day });
});

test('addonStatus reports whether clipnaut@local is installed and running', async () => {
  const server = net.createServer((sock) => {
    sock.write(frame({ from: 'root', applicationType: 'browser' }));
    sock.on('data', ff.packets((m) => {
      if (m.type === 'listAddons') sock.write(frame({ from: 'root', addons: [{ id: 'clipnaut@local', backgroundScriptStatus: 'STOPPED' }] }));
    }));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    assert.deepEqual(await ff.addonStatus({ port: server.address().port }), { installed: true, running: false });
  } finally { server.close(); }
});

test('takeCommand and finishCommand round-trip cleanly', () => {
  assert.deepEqual(ff.takeCommand(), {});
  assert.deepEqual(ff.finishCommand({ id: 'missing', ok: true }), { ok: true });
});

// The add-on's background script with a pretend Firefox.
async function addon({ boxes, containers, openWindow, name = 'Box', answer = {} }) {
  const calls = [], closed = [], alarms = [], store = { boxes }, session = {}, quiet = { addListener() {} };
  let tick, hear;
  const area = (o) => ({ get: async (k) => Object.fromEntries([k].flat().map((x) => [x, structuredClone(o[x])])), set: async (v) => { Object.assign(o, structuredClone(v)); }, remove: async (k) => { delete o[k]; } });
  const chrome = {
    storage: { local: area(store), session: area(session) },
    runtime: { onMessage: { addListener: (f) => { hear = f; } }, onStartup: quiet, onInstalled: quiet, onConnect: quiet, getManifest: () => ({ version: '2.0.0' }), reload() {} },
    alarms: { create: (n) => alarms.push(n), onAlarm: { addListener: (f) => { tick = f; } } },
    contextualIdentities: { query: async () => containers.map((n) => ({ cookieStoreId: `firefox-container-${n}`, name: `${name} ${n}` })) },
    windows: { create: openWindow, remove: async (id) => { closed.push(id); } },
    tabs: { get: async (id) => ({ windowId: id + 100, url: 'https://www.tiktok.com/tiktokstudio/upload' }), update: async () => ({}), remove: async (id) => { closed.push(`tab${id}`); } },
  };
  const fetch = async (url, o) => {
    const where = new URL(url).pathname, body = o?.body && JSON.parse(o.body);
    if (body) calls.push([where, body]);
    return { ok: true, json: async () => (where === '/api/ext/next' ? { id: '11111111-1111-1111-1111-111111111111', account: body.account } : where === '/api/ext/result' ? answer : {}) };
  };
  vm.runInNewContext(fs.readFileSync(path.join(ff.ADDON_DIR, 'background.js'), 'utf8'), { chrome, fetch, URL, structuredClone, setTimeout() {}, setInterval() {}, console: { log() {} } });
  await new Promise((r) => setTimeout(r, 20)); // its own first look for commands
  await tick();
  const say = (m, id) => new Promise((ok) => hear(m, { tab: { id, url: 'https://www.tiktok.com/tiktokstudio/upload' } }, ok));
  return { calls, store, closed, alarms, tick, say };
}

test('an account whose container was deleted takes no posts, and Vexel is told', async () => {
  const { calls, store } = await addon({ boxes: { 'firefox-container-11': { account: '@gone' }, 'firefox-container-9': { pendingAccount: '@gone' } }, containers: [1], openWindow: async () => assert.fail('no window') });
  assert.deepEqual(calls.filter(([w]) => w === '/api/ext/next'), []);
  assert.equal(calls.find(([w]) => w === '/api/ext/session-expired')[1].account, '@gone');
  assert.deepEqual(Object.keys(store.boxes), ['firefox-container-11']);
  const back = await addon({ boxes: { 'firefox-container-11': { account: '@gone', gone: Date.now() }, 'firefox-container-1': { account: '@gone' } }, containers: [1], openWindow: async () => ({ tabs: [{ id: 5 }] }) });
  assert.deepEqual(Object.keys(back.store.boxes), ['firefox-container-1']); // signed in again elsewhere
  assert.equal(back.store.active.account, '@gone');
  assert.ok(!back.calls.some(([w]) => w === '/api/ext/session-expired'));
});

test('a waiting post goes before looking who is signed in to a new container', async () => {
  const opened = [];
  const { store } = await addon({ name: 'TikTok', boxes: { 'firefox-container-2': { account: '@x' } }, containers: [1, 2], openWindow: async (w) => { opened.push(w.cookieStoreId); return { id: 9, tabs: [{ id: 5 }] }; } });
  assert.deepEqual(opened, ['firefox-container-2']);
  assert.equal(store.active.account, '@x');
});

test("a failed post's window is closed when nobody needs it, and the next post starts at once", async () => {
  const run = async (error, answer) => {
    let n = 4, a, closedBefore;
    a = await addon({ boxes: { 'firefox-container-1': { account: '@x' } }, containers: [1], answer, openWindow: async () => { closedBefore = a?.closed.length; return { tabs: [{ id: ++n }] }; } });
    await a.say({ result: { error } }, 5);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(a.store.active.tabId, 6); // the next one, without waiting for the clock
    assert.equal(closedBefore, 0); // its window opens before the old one closes: the last window closing quits Firefox
    return a;
  };
  assert.deepEqual((await run('Nothing was posted.', { status: 'handoff' })).closed, [105]); // handed out again
  assert.deepEqual((await run('Signed in as y. Nothing was posted.', { status: 'error' })).closed, []); // a person looks
  const a = await run('Post was pressed, but TikTok did not confirm it.', { status: 'error' });
  assert.deepEqual([a.closed, a.alarms.at(-1)], [[], 'close5']);
  await a.tick({ name: 'close5' });
  assert.deepEqual(a.closed, ['tab5']);
});

test('a window that cannot open is reported, not lost', async () => {
  const { calls } = await addon({ boxes: { 'firefox-container-1': { account: '@x' } }, containers: [1], openWindow: async () => { throw new Error('No cookie store'); } });
  assert.match(calls.find(([w]) => w === '/api/ext/result')[1].error, /No cookie store\). Nothing was posted/);
});
