import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-money-'));
process.env.CLIPNAUT_HOME = root;
process.env.GROWTHLAB_POSTS = path.join(root, 'posts');
process.env.GROWTHLAB_SETTINGS = path.join(root, 'settings.json');
fs.mkdirSync(process.env.GROWTHLAB_POSTS, { recursive: true });
fs.writeFileSync(process.env.GROWTHLAB_SETTINGS, JSON.stringify({ alerts: 'off' })); // no AI key: the judge's comments are skipped
const ap = await import('./autopost.js'), city = await import('./city.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const DAY = 86400000, now = Date.now(), rows = {};
// An automation with `n` posted videos of `views` views each, all this week.
function account(name, views, n = 6) {
  const a = ap.saveAutomation({ name, times: ['12:00'], ext: `@${name}`, source: 'outlier', niche: name });
  for (let i = 0; i < n; i++) {
    const id = crypto.randomUUID(), at = now - (i + 1) * DAY / 2;
    fs.mkdirSync(path.join(process.env.GROWTHLAB_POSTS, id));
    fs.writeFileSync(path.join(process.env.GROWTHLAB_POSTS, id, 'post.json'), JSON.stringify({ id, createdAt: at - 1000, postedAt: at, autoId: a.id, automation: name, title: `${name} ${i}`, status: 'posted', yt: [], tt: {}, ext: [] }));
    rows[`${id}|ext:@${name}`] = { name, platform: 'TikTok', views, likes: 0, comments: 0, history: [[at, views]] };
  }
  fs.writeFileSync(path.join(process.env.GROWTHLAB_POSTS, 'results.json'), JSON.stringify({ last: now, rows }));
  return a;
}
const setCity = (patch) => { const f = path.join(root, 'city.json'); fs.writeFileSync(f, JSON.stringify({ ...JSON.parse(fs.readFileSync(f, 'utf8')), ...patch })); };

test('wages, danger and the rule of a lawyer', () => {
  const c = { id: 'x', week: { videos: 3, views: 1250 } };
  assert.equal(city.wage(c, null), 30 + 12);
  assert.equal(city.wage(c, 'x'), 30 + 12 + 50);
  assert.deepEqual([city.atRisk(c, 'x', null), city.atRisk(c, null, 'x'), city.atRisk(c, 'y', 'z')], [true, true, false]);
  assert.equal(city.defend({ views: 300 }, { views: 1000 }), 'won');
  assert.equal(city.defend({ views: 100 }, { views: 1000 }), 'disbarred'); // under 15% of the best
  assert.equal(city.defend({ views: 5 }, undefined), 'won'); // nobody to compare with
});

test('a court pays wages; the worst one buys a lawyer, who wins; the next time the judge throws a lawyer out', async () => {
  const top = account('top', 1000), low = account('low', 300);
  city.city(); // the city starts
  assert.throws(() => city.hireLawyer(low.id), /costs 150/);
  setCity({ wallets: { [low.id]: 200 } });
  let d = await city.court(now);
  const c = d.courts[0], me = (id) => d.citizens.find((x) => x.id === id);
  assert.equal(c.lawyer.outcome, 'won');
  assert.equal(c.verdict, null); // protected: not changed
  assert.match(c.why, /lawyer .* won the trial/);
  assert.equal(me(low.id).coins, 200 + 60 + 18 - 150); // wages (6 videos, 1800 views) minus the lawyer
  assert.equal(me(top.id).coins, 60 + 60 + 50); // 6 videos, 6000 views, the crown
  assert.equal(me(low.id).lawyer, null); // one case per lawyer
  assert.equal(ap.automations().find((x) => x.id === low.id).name, 'low');
  // Very bad work: the judge throws the lawyer out (and then needs the AI for the verdict, which this test has not).
  const bad = account('bad', 10);
  setCity({ wallets: { ...JSON.parse(fs.readFileSync(path.join(root, 'city.json'), 'utf8')).wallets, [bad.id]: 500 } });
  d = city.hireLawyer(bad.id);
  assert.equal(d.citizens.find((x) => x.id === bad.id).lawyer.by, 'you');
  assert.throws(() => city.hireLawyer(bad.id), /already has a lawyer/);
  // This payday buys a video. Record the order without launching a live posting job.
  const orders = [];
  await assert.rejects(city.court(now + 1000, async id => orders.push(id)));
  assert.deepEqual(orders, [top.id]);
  let s = JSON.parse(fs.readFileSync(path.join(root, 'city.json'), 'utf8'));
  assert.equal(s.lawyers[bad.id], undefined); // the hearing was held: the lawyer is used
  assert.equal(s.courts[0].pending.id, bad.id); // the verdict waits (tried again later)
  await assert.rejects(city.courtNow(), /jury/); // no new court before this one is decided
  // You are the jury: "not guilty" needs no AI, and it is final.
  d = await city.juryVote(false, s.courts[0].at);
  s = JSON.parse(fs.readFileSync(path.join(root, 'city.json'), 'utf8'));
  assert.equal(s.courts[0].pending, null);
  assert.equal(s.courts[0].lawyer.outcome, 'won');
  assert.equal(s.courts[0].appeal, null);
  assert.equal(ap.automations().find((x) => x.id === bad.id).name, 'bad');
  await assert.rejects(city.juryVote(true, s.courts[0].at), /already decided/);
});

test('jail: no making, no buying, your switch and your edits stay; release only ends the sentence', async () => {
  const a = account('jailbird', 500);
  ap.patchAuto(a.id, { jailUntil: now + DAY });
  ap.saveAutomation({ ...ap.automations().find((x) => x.id === a.id), on: false }); // you switch it off while it sits
  assert.equal(ap.automations().find((x) => x.id === a.id).jailUntil, now + DAY); // editing does not end it
  await assert.rejects(ap.runNow(a.id), /jail/);
  setCity({ wallets: { [a.id]: 500 } });
  await assert.rejects(city.buy(a.id, 'extra'), /switched off/);
  ap.patchAuto(a.id, { on: true });
  await assert.rejects(city.buy(a.id, 'extra'), /jail/);
  city.release(now + 2 * DAY);
  const after = ap.automations().find((x) => x.id === a.id);
  assert.equal(after.jailUntil, 0);
  ap.patchAuto(a.id, { on: false });
  city.release(now + 3 * DAY);
  assert.equal(ap.automations().find((x) => x.id === a.id).on, false); // never switched back on
});

test('your vote is saved before the verdict; a verdict that keeps failing is closed after 3 tries', async () => {
  const read = () => JSON.parse(fs.readFileSync(path.join(root, 'city.json'), 'utf8'));
  const a = account('doomed', 1); // the worst; no AI here, so every new life fails
  setCity({ last: 0, lawyers: {}, courts: [] });
  await assert.rejects(city.court(now + 10 * DAY));
  let s = read();
  assert.equal(s.courts[0].pending.id, a.id);
  await assert.rejects(city.juryVote(true, s.courts[0].at)); // guilty: the new life needs the AI
  s = read();
  assert.equal(s.courts[0].pending.vote, true); // kept for the next try
  for (let i = 1; i <= 3; i++) await city.government(now + 10 * DAY + i * 5 * 3600000).catch(() => {});
  s = read();
  assert.equal(s.courts[0].pending, null);
  assert.match(s.courts[0].why, /could not decide/);
  assert.equal(ap.automations().find((x) => x.id === a.id).name, 'doomed');
});
