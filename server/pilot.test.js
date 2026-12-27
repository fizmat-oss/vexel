import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-pilot-'));
process.env.CLIPNAUT_HOME = root;
process.env.GROWTHLAB_POSTS = path.join(root, 'posts');
process.env.GROWTHLAB_SETTINGS = path.join(root, 'settings.json');
fs.writeFileSync(process.env.GROWTHLAB_SETTINGS, JSON.stringify({ alerts: 'off', youtubeAccounts: [{ id: 'A', title: 'Mine' }] }));
const ap = await import('./autopost.js'), pilot = await import('./pilot.js'), map = await import('./map.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

const group = (name, count, views) => ({ name, count, views });
const get = (id) => ap.automations().find((x) => x.id === id);
const clips = () => ap.saveAutomation({ times: ['12:00', '21:00'], yt: ['A'], source: 'outlier', niche: 'space', make: { minLen: 20, maxLen: 45 } });

test('autopilot: the numbers point to AI videos instead of clips, a better length and a better time', () => {
  const a = { source: 'outlier', niche: ['space'], times: ['12:00', '21:00'], make: { minLen: 20, maxLen: 45 } };
  const r = { rows: [{ views: 10 }, { views: 30 }], lengths: [group('35-60 s', 2, 40), group('20-35 s', 3, 5)], hours: [group('18:00', 2, 50), group('21:00', 2, 2), group('12:00', 3, 20)] };
  const all = { kinds: [group('AI video', 3, 330), group('Clip', 5, 6)] };
  const m = pilot.moves(a, r, all);
  assert.deepEqual(m.map((x) => x.change), [{ source: 'ai' }, { make: { minLen: 30, maxLen: 60 } }, { times: ['12:00', '18:00'] }]); // 21:00 did worst and gives way
  assert.match(m[0].reason, /55× more views/);
  assert.deepEqual(pilot.moves({ ...a, source: 'ai' }, { ...r, hours: [] }, all), []);
});

test('autopilot: a change goes through the automation checks, is tested, and can be undone; never more posts a day', () => {
  const a = clips();
  pilot.apply(a.id, { make: { minLen: 30, maxLen: 60 }, times: ['01:00', '02:00', '03:00'], yt: ['other'] });
  let b = get(a.id);
  assert.deepEqual([b.make.minLen, b.make.maxLen, b.times, b.yt], [30, 60, ['12:00', '21:00'], ['A']]);
  assert.deepEqual([b.pilotTrial.text, b.pilotTrial.before], ['clips of 30-60 s', { make: { minLen: 20, maxLen: 45 } }]);
  pilot.undo(a.id);
  b = get(a.id);
  assert.deepEqual([b.make.minLen, b.make.maxLen, b.pilotTrial], [20, 45, null]);
  assert.deepEqual(b.pilotLog.map((l) => l.kind), ['changed', 'undone']);
  assert.throws(() => pilot.apply(a.id, { times: ['01:00', '02:00', '03:00'] }), /Nothing to change/);
  assert.throws(() => pilot.undo(a.id), /no change/);
});

test('autopilot: a week later, with bad numbers, it suggests one change and changes nothing by itself', async () => {
  const a = clips(), rows = {}, now = Date.now(), D = 86400000;
  const put = (views, x) => {
    const id = crypto.randomUUID();
    fs.mkdirSync(path.join(root, 'posts', id));
    fs.writeFileSync(path.join(root, 'posts', id, 'post.json'), JSON.stringify({ id, createdAt: x.at - D, status: 'posted', title: id, yt: ['A'], tt: {}, ext: [], errors: {}, results: { A: { at: x.at } }, postedAt: x.at, ...x }));
    rows[`${id}|A`] = { platform: 'YouTube', views, likes: 0, comments: 0, at: now, history: [[now, views]] };
  };
  for (let i = 1; i <= 9; i++) put(5, { at: now - i * D, autoId: a.id }); // this automation's clips
  for (let i = 1; i <= 3; i++) put(400, { at: now - i * D, ai: true }); // AI videos elsewhere
  fs.writeFileSync(path.join(root, 'posts', 'results.json'), JSON.stringify({ last: now, rows }));
  await pilot.check(get(a.id), ap.posts(), now + 8 * D);
  const b = get(a.id);
  assert.deepEqual([b.pilotIdea.text, b.source], ['make original AI videos instead of clips', 'outlier']);
  await pilot.check(b, ap.posts(), now + 9 * D); // one idea at a time
  assert.equal(get(a.id).pilotLog.filter((l) => l.kind === 'suggested').length, 1);
  pilot.dismiss(a.id);
  assert.equal(get(a.id).pilotIdea, null);
});

test('niche map: every account an automation posts to, named like the results name them', () => {
  ap.saveAutomation({ times: ['10:00'], yt: ['A'], ext: 'good', source: 'ai', niche: 'space' });
  const keys = map.accounts(ap.posts(), ap.automations()).map((x) => x.key);
  assert.ok(keys.includes('YouTube Mine') && keys.includes('TikTok @good'), keys.join());
});

test('caption styles: the autopilot tries one it has not tried, never the one in use, and none without Subtle', () => {
  const styles = ['glide', 'punch', 'highlighter'], fresh = { pilotLog: [], make: { style: {} } };
  assert.equal(pilot.captionMove(fresh, styles).change.subtle, 'punch');
  assert.equal(pilot.captionMove({ pilotLog: [{ text: 'Autopilot: captions "punch". x' }], make: { style: { subtle: 'highlighter' } } }, styles).change.subtle, 'glide');
  assert.equal(pilot.captionMove(fresh, []), null);
  assert.equal(pilot.describe({ subtle: '' }), 'classic captions');
});

test('hooks: the style reaches the AI, and the autopilot takes turns between captions and hooks', async () => {
  const pc = await import('./peakcut.js');
  assert.match(pc.pickTask({ name: 'x', minLen: 20, maxLen: 40, hookStyle: 'question' }, 3), /hook: at most 5 words[^\n]*Write it as a question\./);
  assert.doesNotMatch(pc.pickTask({ name: 'x', minLen: 20, maxLen: 40 }, 3), /Write it as a question/);
  assert.equal(pilot.hookMove({ pilotLog: [{ text: 'Autopilot: hooks "question".' }], make: {} }).change.hookStyle, 'number');
  assert.equal(pilot.styleMove({ pilotLog: [{ kind: 'changed', text: 'Autopilot: captions "punch".' }], make: { style: {} } }).change.hookStyle, 'question');
  assert.equal(pilot.describe({ hookStyle: '' }), 'hooks "plain"');
});
