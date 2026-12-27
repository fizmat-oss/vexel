import test from 'node:test';
import assert from 'node:assert/strict';
import { retentionBrief, cohortChange, rankBreakouts } from '../shared/performance.js';
import { stabilizeShots, rankScenes } from './editing.js';
import { capacity, createQueue, nvencArgs } from './renderQueue.js';
import { sharesDestination, orderedSlots } from './schedule.js';

test('retention requires three measured videos and weights by period views', () => {
  const rows = [[0,100],[50,100],[100,300],[null,200],[180,1]].map(([watched,periodViews]) => ({ watched,periodViews }));
  assert.equal(retentionBrief(rows.slice(1)), null);
  const r = retentionBrief(rows);
  assert.equal(r.count, 3);
  assert.equal(r.mean, 70);
  assert.equal(r.best.watched, 100);
  assert.equal(r.lift, 30);
});

test('agent cohorts use medians, ignore drafts and handle zero prior views', () => {
  const data = [10,20,20000,5,10,15].map(views => ({status:'posted', views}));
  assert.equal(cohortChange(data.slice(1)), null);
  assert.deepEqual(cohortChange([{status:'review',views:0}, ...data]), {latest:20, previous:10, changePct:100});
  assert.equal(cohortChange(data.map(p => ({...p,views:0}))).changePct, null);
});

test('breakout ranking resists tiny samples and only labels recent videos', () => {
  const now = Date.parse('2026-06-03');
  const row = {views:2400, breakout:5, publishedAt:'2026-06-02'};
  const result = rankBreakouts([{...row, views:8, breakout:100}, {...row, publishedAt:'2025-03-02'}, row], now);
  assert.equal(result[0].hourly, 100);
  assert.deepEqual(result.map(v => v.emerging), [true,false,false]);
});

test('reframe suppresses brief uncertain center detections and retains dual scenes', () => {
  const shots = ['left','center','left','dual','right'].map((mode,i) => ({mode,a:i*2,b:i*2+2}));
  assert.deepEqual(stabilizeShots(shots).map(s=>s.mode), ['left','dual','right']);
  assert.equal(shots[0].b, 2);
});

test('scene ranking rewards clean cuts and discounts pauses without changing scores', () => {
  const clips = [{start:0,end:10,score:85},{start:12,end:22,score:84}];
  const words = [0,1,2,12,15,18].map(start => ({start,end:start+(start<10?1:3)}));
  const ranked = rankScenes(clips, words, [12]);
  assert.equal(ranked[0].start,12);
  assert.equal(ranked[0].score,84);
  assert.ok(ranked[1].signals.paceAdjustment < 0);
});

test('scheduler separates platforms, normalizes handles and sorts unique slots', () => {
  assert.deepEqual(orderedSlots([9,6,6,5]), [5,6,9]);
  assert.ok(sharesDestination({yt:['x']},{yt:['x']}));
  assert.ok(sharesDestination({tt:{a:{}}},{tt:{a:{}}}));
  assert.ok(sharesDestination({ext:['@AB']},{ext:['ab']}, x=>x.toLowerCase().replace('@','')));
  assert.ok(!sharesDestination({yt:['x']},{ig:['x']}));
});

test('render admission scales with memory and available cores', () => {
  assert.equal(capacity(32, 1e9), 1);
  assert.equal(capacity(8, 32e9), 2);
  assert.equal(capacity(32, 32e9), 3);
});

test('queue cancels waiting jobs, releases failures and preserves order', async () => {
  const q = createQueue(()=>1), controller = new AbortController();
  let unlock;
  const lock = new Promise(resolve => { unlock = resolve; });
  const first = q.run(async () => { await lock; throw Error('failed'); });
  const cancelled = q.run(() => assert.fail('cancelled job ran'), controller.signal);
  const last = q.run(() => 42);
  assert.equal(q.status().waiting,2);
  controller.abort();
  await assert.rejects(cancelled, {name:'AbortError'});
  unlock();
  await assert.rejects(first, /failed/);
  assert.equal(await last,42);
  assert.equal(q.status().active,0);
});

test('hardware export leaves unsupported or non-overwrite jobs untouched', () => {
  const args = ['-y','-c:v','libx264','-preset','veryfast','-crf','20','out.mp4'];
  assert.ok(nvencArgs(args).includes('h264_nvenc'));
  assert.equal(nvencArgs(args.slice(1)), null);
  assert.equal(nvencArgs([...args.slice(0,-1),'pipe:1']), null);
  assert.equal(args[2], 'libx264');
});
