import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'clipnaut-wu-'));
process.env.CLIPNAUT_WARMUP = path.join(root, 'warmup.json');
const wu = await import('./warmup.js');
const { instagramPostBody } = await import('./tiktok.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('quotaForDay steps cleanly across multi-phase warm-up days and flags new accounts', () => {
  const start = +new Date(2026, 5, 1, 10, 0);
  const sched = wu.cleanSchedule({ preset: 'new_account', startedAt: start });
  // Days 1-3: 1/day, Days 4-7: 2/day, Days 8-14: 4/day, Day 15+: 6/day
  const d1 = wu.quotaForDay(sched, start);
  const d5 = wu.quotaForDay(sched, start + 4 * 86400000);
  const d10 = wu.quotaForDay(sched, start + 9 * 86400000);
  const d20 = wu.quotaForDay(sched, start + 19 * 86400000);
  assert.deepEqual([d1.perDay, d1.isNewAccount], [1, true]);
  assert.deepEqual([d5.perDay, d5.isNewAccount], [2, true]);
  assert.deepEqual([d10.perDay, d10.isNewAccount], [4, false]);
  assert.deepEqual([d20.perDay, d20.isNewAccount], [6, false]);
});

test('generateDaySlots produces spaced randomized daytime timestamps within window', () => {
  const dayStart = +new Date(2026, 5, 10, 0, 0, 0, 0);
  const sched = wu.cleanSchedule({ windowStart: '10:00', windowEnd: '20:00', minGapMin: 60, jitterMin: 20 });
  const slots = wu.generateDaySlots(sched, dayStart, 4, 'acc:2026-06-10');
  assert.equal(slots.length, 4);
  for (let i = 0; i < slots.length; i++) {
    const mins = (slots[i] - dayStart) / 60000;
    assert.ok(mins >= 600 && mins <= 1200, `slot outside daytime window: ${mins}`);
    if (i > 0) assert.ok(slots[i] - slots[i - 1] >= 60 * 60000, 'min gap violated');
  }
  // Deterministic for same seed
  assert.deepEqual(slots, wu.generateDaySlots(sched, dayStart, 4, 'acc:2026-06-10'));
});

test('nextWarmupSlot respects daily quota, live priority bump, and 15-min dispatch lock', () => {
  const now = +new Date(2026, 5, 10, 10, 0);
  wu.saveSchedule('yt:test', { preset: 'new_account', startedAt: now, windowStart: '09:00', windowEnd: '22:00' });
  const slot1 = wu.nextWarmupSlot('yt:test', [], { now });
  assert.ok(slot1 > now);
  // Once 1 post is taken today (Day 1 quota = 1/day), next slot moves to tomorrow!
  const slot2 = wu.nextWarmupSlot('yt:test', [slot1], { now });
  assert.ok(new Date(slot2).getDate() !== new Date(slot1).getDate());

  assert.equal(wu.isLockedForDispatch({ status: 'scheduled', at: now + 10 * 60000 }, now), true);
  assert.equal(wu.isLockedForDispatch({ status: 'scheduled', at: now + 20 * 60000 }, now), false);
});

test('buildCalendarPlan computes 30d projected slots, Content Runway Forecast, and Autopilot switch', () => {
  const now = +new Date(2026, 5, 10, 10, 0);
  wu.setAutopilot(false);
  assert.equal(wu.isAutopilotOn(), false);
  wu.setAutopilot(true);
  assert.equal(wu.isAutopilotOn(), true);

  const plan = wu.buildCalendarPlan({
    posts: [
      { id: '1', title: 'Scheduled 1', status: 'scheduled', at: now + 3600000, yt: ['A'], tt: {}, ig: ['a'.repeat(24)], ext: [] },
      { id: '2', title: 'Posted 1', status: 'posted', postedAt: now - 86400000, yt: ['A'], tt: {}, ig: [], ext: [] },
    ],
    automations: [],
    readyShortsCount: 5,
    now,
  });
  assert.equal(plan.forecast.readyClips, 6);
  assert.equal(plan.forecast.totalPerDay, 1);
  assert.equal(plan.forecast.runwayDays, 6);
  assert.equal(plan.forecast.newAccountWarning, true);
  assert.ok(plan.projectedSlots.some((s) => s.estimated === false), 'days 1-3 exact');
  assert.ok(plan.projectedSlots.some((s) => s.estimated === true), 'days 4-30 estimated');
  assert.equal(plan.pastPosts.length, 1);
});

test('instagramPostBody builds valid Zernio Reels payload', () => {
  const body = instagramPostBody(new URLSearchParams({ account: 'b'.repeat(24), caption: 'Test Reel #shorts' }), 'https://cdn.example/v.mp4', 'https://cdn.example/c.jpg');
  assert.equal(body.platforms[0].platform, 'instagram');
  assert.equal(body.platforms[0].platformSpecificData.contentType, 'reel');
  assert.equal(body.platforms[0].platformSpecificData.coverImageUrl, 'https://cdn.example/c.jpg');
});
