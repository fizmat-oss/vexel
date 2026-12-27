import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-map-'));
process.env.CLIPNAUT_HOME = root;
const { graph } = await import('./map.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('niche map graph: shared topics and creators are one dot, videos link to their topics, sources and ideas attach', () => {
  const list = [
    { key: 'TikTok @foot', name: '@foot', platform: 'TikTok', ids: ['p1', 'p2', 'gone'], automations: ['A1'] },
    { key: 'YouTube Hoops', name: 'Hoops', platform: 'YouTube', ids: ['p3'], automations: [] },
    { key: 'TikTok @empty', name: '@empty', platform: 'TikTok', ids: [], automations: [] },
  ];
  const ai = {
    accounts: [
      { n: 0, niche: 'Football clips', topics: ['Messi', 'Sport'], creators: ['IShowSpeed'], audience: 'teens', videos: [{ t: 0, topics: [0] }, { t: 1, topics: [1, 7] }] },
      { n: 1, niche: 'basketball', topics: ['sport!', 'NBA', 'IShowSpeed'], creators: [], audience: 'fans', videos: [{ t: 0, topics: [1] }] },
    ],
    links: [{ a: 0, b: 1, themes: [{ name: 'IShowSpeed', strength: 3 }, { name: 'Sport', strength: 9 }], idea: 'Speed plays both' }],
    ideas: [{ name: 'NBA', why: 'covered already', near: [] }, { name: 'Tennis', why: 'close to sport', near: ['Sport', 'nothing'] }],
  };
  const rows = { 'TikTok @foot': [{ id: 'p1', title: 'Goal', views: 10, url: 'u' }, { id: 'p2', title: 'Run', views: 5 }], 'YouTube Hoops': [{ id: 'p3', title: 'Dunk', views: 50 }] };
  const autos = [{ id: 'A1', source: 'uploads', channels: ['@Veritasium'] }, { id: 'A2', source: 'ai', channels: ['@nope'] }];
  const g = graph(list, ai, (k) => rows[k] || [], autos);
  const ids = g.nodes.map((n) => n.id), w = (a, b) => g.edges.find((e) => (e.a === a && e.b === b) || (e.a === b && e.b === a))?.w;

  assert.equal(ids.filter((i) => i === 'topic:sport').length, 1);
  assert.equal(w('TikTok @foot', 'topic:sport'), 3); // the strongest of topic (2) and theme (clamped to 3)
  assert.equal(w('YouTube Hoops', 'topic:sport'), 3);
  assert.ok(w('YouTube Hoops', 'creator:ishowspeed') && !ids.includes('topic:ishowspeed'), 'a creator named as a topic or theme stays one creator dot');
  assert.equal(g.nodes.find((n) => n.id === 'topic:football clips').niche, true);
  assert.equal(w('video:TikTok @foot|p2', 'topic:sport'), 1);
  assert.equal(w('video:TikTok @foot|p1', 'topic:messi'), 1);
  assert.ok(!ids.some((i) => i.endsWith('|gone')), 'a video without numbers is not drawn');
  assert.equal(g.nodes.find((n) => n.id === 'video:YouTube Hoops|p3').views, 50);
  assert.equal(w('source:veritasium', 'TikTok @foot'), 2);
  assert.ok(!ids.includes('source:nope'), 'AI automations have no source channels');
  assert.ok(!ids.includes('idea:nba'), 'an idea that is already a topic is left out');
  assert.equal(w('idea:tennis', 'topic:sport'), 1);
  assert.equal(g.nodes.find((n) => n.id === 'idea:tennis').why, 'close to sport');
  assert.ok(ids.includes('TikTok @empty'), 'every account shows, even without links');
  assert.ok(g.edges.every((e) => ids.includes(e.a) && ids.includes(e.b)));
});

test('niche map graph: without the AI only accounts and videos show', () => {
  const g = graph([{ key: 'YouTube A', name: 'A', platform: 'YouTube', ids: ['p1'], automations: [] }], { accounts: [], links: [], ideas: [] }, () => [{ id: 'p1', title: 'T', views: 3 }], []);
  assert.deepEqual(g.nodes.map((n) => n.type), ['account', 'video']);
  assert.equal(g.edges.length, 1);
});
