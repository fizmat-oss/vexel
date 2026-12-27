import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { normalizeTimes, spreadTimes, warmupTimesForDay, deterministicJitterMs, formatBytes } from './channelParams.js';
import { pruneRecordings, pruneShorts } from './cleanup.js';
import { analyzeWinners } from './winnerLoop.js';
import { isMusicOrNonSpoken, isCleanSkip } from './autopost.js';
import { markExpired, clearExpired, expiredAccounts } from './firefoxAddon.js';

test('normalizeTimes pads single-digit hours, deduplicates, and sorts', () => {
  assert.deepEqual(normalizeTimes('9:00, 18:30, 09:00, bad, 25:00, 12:15'), ['09:00', '12:15', '18:30']);
});

test('warmupTimesForDay ramps 2/day -> 4/day -> full schedule over 7 days', () => {
  const times = ['10:00', '12:30', '15:00', '17:30', '20:00', '22:30'];
  const bornAt = Date.UTC(2026, 11, 1);
  assert.deepEqual(warmupTimesForDay(times, { bornAt, warmupRamp: true, dayMs: bornAt + 0 * 86400000 }), ['10:00', '22:30']);
  assert.deepEqual(warmupTimesForDay(times, { bornAt, warmupRamp: true, dayMs: bornAt + 2 * 86400000 }), ['10:00', '22:30']);
  assert.equal(warmupTimesForDay(times, { bornAt, warmupRamp: true, dayMs: bornAt + 4 * 86400000 }).length, 4);
  assert.deepEqual(warmupTimesForDay(times, { bornAt, warmupRamp: true, dayMs: bornAt + 7 * 86400000 }), times);
  assert.deepEqual(warmupTimesForDay(times, { bornAt, warmupRamp: false, dayMs: bornAt }), times);
  assert.deepEqual(spreadTimes(times, 1), ['10:00']);
});

test('deterministicJitterMs is repeatable per slot and stays inside bounds', () => {
  const base = Date.UTC(2026, 11, 13, 12, 0);
  const a = deterministicJitterMs('auto-1', base, 10);
  const b = deterministicJitterMs('auto-1', base, 10);
  assert.equal(a, b);
  assert.ok(Math.abs(a) <= 10 * 60000);
  assert.equal(deterministicJitterMs('auto-1', base, 0), 0);
  assert.equal(formatBytes(2.5e9), '2.50 GB');
});

test('pruneRecordings and pruneShorts remove stale files while protecting active sessions, fonts, and running jobs', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vexel-clean-'));
  try {
    const now = Date.now();
    const oldMs = now - 5 * 86400000;
    // Recordings: one stale session, one active session
    const recRoot = path.join(root, 'rec');
    const staleDir = path.join(recRoot, 'stale');
    const activeDir = path.join(recRoot, 'active');
    fs.mkdirSync(staleDir, { recursive: true });
    fs.mkdirSync(activeDir, { recursive: true });
    const f1 = path.join(staleDir, 'seg-000.mp4');
    const f2 = path.join(activeDir, 'seg-000.mp4');
    fs.writeFileSync(f1, 'x'.repeat(2000));
    fs.writeFileSync(f2, 'y'.repeat(2000));
    fs.utimesSync(f1, oldMs / 1000, oldMs / 1000);
    fs.utimesSync(f2, oldMs / 1000, oldMs / 1000);

    const r1 = pruneRecordings({ root: recRoot, activeDirs: new Set([activeDir]), now });
    assert.equal(r1.files, 1);
    assert.equal(fs.existsSync(staleDir), false);
    assert.equal(fs.existsSync(f2), true);

    // Shorts: fonts/, running job, recent done job, old done job
    const shRoot = path.join(root, 'shorts');
    for (const d of ['fonts', 'running', 'recent', 'olddone']) fs.mkdirSync(path.join(shRoot, d), { recursive: true });
    fs.writeFileSync(path.join(shRoot, 'fonts', 'a.ttf'), 'font');
    fs.writeFileSync(path.join(shRoot, 'running', 'job.json'), JSON.stringify({ status: 'rendering', createdAt: oldMs }));
    fs.writeFileSync(path.join(shRoot, 'recent', 'job.json'), JSON.stringify({ status: 'done', createdAt: now }));
    const oldMeta = path.join(shRoot, 'olddone', 'job.json');
    fs.writeFileSync(oldMeta, JSON.stringify({ status: 'done', createdAt: oldMs }));
    fs.writeFileSync(path.join(shRoot, 'olddone', 'source'), 'z'.repeat(4000));
    fs.utimesSync(oldMeta, oldMs / 1000, oldMs / 1000);

    const r2 = pruneShorts({ root: shRoot, maxAgeDays: 3, now });
    assert.equal(r2.jobs, 1);
    assert.equal(fs.existsSync(path.join(shRoot, 'olddone')), false);
    assert.equal(fs.existsSync(path.join(shRoot, 'fonts', 'a.ttf')), true);
    assert.equal(fs.existsSync(path.join(shRoot, 'running', 'job.json')), true);
    assert.equal(fs.existsSync(path.join(shRoot, 'recent', 'job.json')), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('winnerLoop extracts top performers, sweet-spot length, and prompt hint', () => {
  const posts = [
    { id: '1', autoId: 'a1', title: 'Voyager Edge of Space', seconds: 32, text: 'Wait until you hear what Voyager found at the edge of space.' },
    { id: '2', autoId: 'a1', title: 'Black Hole Myth', seconds: 28, text: 'Everyone gets black holes wrong.' },
    { id: '3', autoId: 'a1', title: 'Quiet Video', seconds: 58, text: 'Slow intro.' },
    { id: '4', autoId: 'a1', title: 'Planetary Parade', seconds: 30, text: 'For the first time in 176 years...' },
  ];
  const rows = [
    { id: '1', views: 25000 },
    { id: '2', views: 12000 },
    { id: '3', views: 400 },
    { id: '4', views: 18000 },
  ];
  const w = analyzeWinners(posts, 'a1', { rows });
  assert.equal(w.ready, true);
  assert.equal(w.topVideos[0].id, '1');
  assert.equal(w.bestLengthSec, 31);
  assert.match(w.promptHint, /Voyager Edge of Space/);
  assert.match(w.promptHint, /~31s/);
});

test('music video filter skips music videos unless niche is music, and detects clean language skips', () => {
  assert.equal(isMusicOrNonSpoken('Skillibeng - GTA VI ft Skippa (Official Music Video 2026)', ['gta 6']), true);
  assert.equal(isMusicOrNonSpoken('Skillibeng - GTA VI ft Skippa (Official Music Video 2026)', ['rap music']), false);
  assert.equal(isMusicOrNonSpoken('50 INSANE Details in GTA 6 Trailer 2', ['gta 6']), false);
  assert.equal(isCleanSkip('This video is in tl, not English. Skipped.'), true);
  assert.equal(isCleanSkip('yt-dlp failed: HTTP 429'), false);
});

test('Firefox session watchdog marks and clears expired accounts', () => {
  markExpired('@Test_User', 'TikTok showed login button');
  assert.equal(expiredAccounts().some((x) => x.account === '@test_user'), true);
  clearExpired('test_user');
  assert.equal(expiredAccounts().some((x) => x.account === '@test_user'), false);
});
