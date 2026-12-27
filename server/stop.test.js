import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-stop-'));
process.env.CLIPNAUT_HOME = root;
const { run, jobSignal } = await import('./ffmpeg.js');
const shorts = await import('./shorts.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('Stop kills the program a job is running', async () => {
  const c = new AbortController(), started = Date.now();
  const p = jobSignal.run(c.signal, () => run(process.execPath, ['-e', 'setTimeout(() => {}, 60000)']));
  setTimeout(() => c.abort(), 300);
  await assert.rejects(p, { name: 'AbortError' });
  assert.ok(Date.now() - started < 10000);
  await run(process.execPath, ['-e', '0']); // outside a job nothing is stopped
});

test('Stop also kills the program that program started (yt-dlp on Windows)', { skip: process.platform !== 'win32' }, async () => {
  const c = new AbortController(), file = path.join(root, 'child.pid');
  // Through cmd, not node: what node starts dies with it anyway, what yt-dlp.exe starts does not.
  fs.writeFileSync(path.join(root, 'child.cjs'), "require('fs').writeFileSync('child.pid', String(process.pid)); setTimeout(() => {}, 60000)");
  const p = jobSignal.run(c.signal, () => run('cmd', ['/c', 'node', 'child.cjs'], { cwd: root }));
  p.catch(() => {});
  const pid = () => { try { return +fs.readFileSync(file, 'utf8'); } catch { return 0; } };
  for (const end = Date.now() + 10000; !pid() && Date.now() < end;) await new Promise((r) => setTimeout(r, 50));
  assert.ok(pid(), 'the second program started');
  c.abort();
  await assert.rejects(p, { name: 'AbortError' });
  const alive = () => { try { process.kill(pid(), 0); return true; } catch { return false; } };
  for (const end = Date.now() + 5000; alive() && Date.now() < end;) await new Promise((r) => setTimeout(r, 50));
  const left = alive();
  if (left) process.kill(pid());
  assert.equal(left, false);
});

// A finished job with one clip of `seconds`, so Re-do renders it again.
const source = path.join(root, 'source.mp4');
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc=s=320x240:r=30', '-f', 'lavfi', '-i', 'sine', '-t', '60', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-preset', 'ultrafast', source]);
function job(seconds) {
  const id = crypto.randomUUID(), d = path.join(root, 'shorts', id);
  fs.mkdirSync(d, { recursive: true });
  fs.copyFileSync(source, path.join(d, 'source'));
  fs.writeFileSync(path.join(d, 'transcript.json'), JSON.stringify({ words: [{ word: 'hi', start: 0.2, end: 0.6 }] }));
  fs.writeFileSync(path.join(d, 'job.json'), JSON.stringify({ id, createdAt: Date.now(), status: 'done', name: 't', format: 'blur', hook: 'off', width: 320, height: 240, duration: 60, style: {}, banner: null, under: null, fx: null, clips: [{ start: 0, end: seconds, title: 't', version: 1 }] }));
  return id;
}
const status = (id) => shorts.list().find((j) => j.id === id);
async function until(id, ok, ms = 60000) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 100))) if (ok(status(id))) return status(id);
  assert.fail(`job stayed ${JSON.stringify(status(id))}`);
}

test('Stop ends a running job, a waiting one never starts, and the next job still runs', async () => {
  const long = job(55), waiting = job(55), next = job(1);
  shorts.rerender({ id: long });
  shorts.rerender({ id: waiting });
  await until(long, (j) => j.status === 'rendering');
  assert.equal(shorts.stop(waiting).error, shorts.STOPPED); // at once: it was only waiting
  assert.equal(shorts.stop(long).step, 'Stopping…');
  const started = Date.now();
  assert.equal((await until(long, (j) => j.status === 'error', 10000)).error, shorts.STOPPED);
  assert.ok(Date.now() - started < 10000);
  assert.equal(status(long).clips[0].version, 1, 'no half-made clip replaced the old one');
  assert.throws(() => shorts.stop(long), /not being made/);
  shorts.rerender({ id: next });
  assert.equal((await until(next, (j) => j.status === 'done')).clips[0].version > 1, true);
  assert.equal(status(waiting).status, 'error');
  assert.equal(status(waiting).clips[0].version, 1);
});
