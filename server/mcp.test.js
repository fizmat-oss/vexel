import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

// A fake Clipnaut that remembers what it was asked.
const asked = [];
const fake = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  asked.push(`${req.method} ${req.url} ${body}`);
  const job = { id: 'j1', name: 'n', status: 'queued', step: 'Waiting', progress: '', clips: [{ start: 1, end: 31.4, title: 'T', score: 80 }], transcriptish: 'x'.repeat(50) };
  const out = req.url === '/api/shorts' ? [job] : req.url === '/api/shorts/link' ? job : req.url === '/api/shorts/stop' ? null : {};
  res.writeHead(out ? 200 : 400, { 'Content-Type': 'application/json' }).end(JSON.stringify(out ?? { error: 'This video is not being made.' }));
});
fake.listen(0);
await once(fake, 'listening');
process.env.PORT = String(fake.address().port);
const { handle } = await import('./mcp.js');
test.after(() => fake.close());

const call = async (name, args) => (await handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).result;

test('mcp: lists tools, none of them posts or deletes', async () => {
  const init = await handle({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-03-26' } });
  assert.equal(init.result.protocolVersion, '2025-03-26');
  assert.equal(await handle({ jsonrpc: '2.0', method: 'notifications/initialized' }), null);
  const names = (await handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).result.tools.map((t) => t.name);
  assert.ok(names.includes('make_clips_from_link') && names.includes('stop_video'));
  assert.ok(!names.some((n) => /post|delete|setting/.test(n)));
  assert.equal((await handle({ jsonrpc: '2.0', id: 3, method: 'nope' })).error.code, -32601);
  assert.equal((await handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'constructor' } })).error.code, -32602);
});

test('mcp: tools call the running Clipnaut and keep answers small', async () => {
  const list = JSON.parse((await call('list_videos', {})).content[0].text);
  assert.deepEqual(list, [{ id: 'j1', name: 'n', status: 'queued', step: 'Waiting', clips: [{ clip: 0, title: 'T', score: 80, seconds: 30 }] }]);
  await call('make_clips_from_link', { url: 'https://youtu.be/x', length: '30-60' });
  assert.deepEqual(JSON.parse(asked.at(-1).split(' ').slice(2).join(' ')), { url: 'https://youtu.be/x', name: 'https://youtu.be/x', count: 3, minLen: 30, maxLen: 60 });
  const stopped = await call('stop_video', { id: 'j1' });
  assert.equal(stopped.isError, true);
  assert.match(stopped.content[0].text, /not being made/);
});

test('mcp: says so when Clipnaut is not running', async () => {
  const p = spawn(process.execPath, ['server/mcp.js'], { env: { ...process.env, PORT: '1' } });
  p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'results', arguments: {} } })}\nnot json\n`);
  let out = '';
  for await (const c of p.stdout) { out += c; if (out.split('\n').length > 2) break; }
  p.kill();
  const lines = out.trim().split('\n').map((l) => JSON.parse(l)), a = lines.find((x) => x.id === 9), b = lines.find((x) => x.id === null);
  assert.equal(a.result.isError, true);
  assert.match(a.result.content[0].text, /not running/);
  assert.equal(b.error.code, -32700);
});
