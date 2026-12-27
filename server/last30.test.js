import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-l30-'));
process.env.CLIPNAUT_HOME = root;
// A fake engine: answers like last30days does, and tells whether it was asked to wait for Claude.
const fake = path.join(root, 'fake.py');
fs.writeFileSync(fake, `import json, os, sys
topic = sys.argv[1]
if topic == 'boom':
    sys.stderr.write('line one\\nreddit exploded\\n'); sys.exit(2)
print(json.dumps({'results': [
  {'source': 'youtube', 'title': topic + ' review <b>', 'url': 'https://www.youtube.com/watch?v=abc', 'published_at': '2026-12-01', 'engagement': {'views': 5000, 'likes': 30}, 'summary': 'ok'},
  {'source': 'hackernews', 'title': 'claude=' + str('CLAUDECODE' in os.environ) + ' args=' + ' '.join(sys.argv[2:]), 'url': 'javascript:alert(1)', 'engagement': {'points': 9}},
  {'source': 'reddit', 'title': ''},
]}))
`);
process.env.LAST30DAYS_ENGINE = fake;
process.env.CLAUDECODE = '1'; // as when Clipnaut is started from Claude Code
const l30 = await import('./last30.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('a search runs the engine without Claude and gives short, safe items', async () => {
  const [yt, hn, ...rest] = await l30.search('GTA 6', { sources: 'youtube' });
  assert.equal(rest.length, 0); // an item without a title is dropped
  assert.deepEqual(yt, { source: 'youtube', title: 'GTA 6 review b', url: 'https://www.youtube.com/watch?v=abc', date: '2026-12-01', views: 5000, engagement: '5000 views, 30 likes', summary: 'ok' });
  assert.match(hn.title, /^claude=False /); // the engine plans by itself instead of waiting for Claude
  assert.match(hn.title, /--search youtube --days 30 --emit=json --no-browser-cookies/);
  assert.equal(hn.url, ''); // only https links
});

test('a failing engine says why; an empty topic is refused', async () => {
  await assert.rejects(l30.search('boom'), /last30days failed: line one reddit exploded/);
  await assert.rejects(l30.search('  '), /Write a topic/);
  assert.equal((await l30.search('after a failure')).length, 2); // the queue keeps going
});

test('days are kept between 1 and 90', async () => {
  const hn = async (days) => (await l30.search('x', { days }))[1].title;
  assert.match(await hn(7), /--days 7 /);
  assert.match(await hn(500), /--days 90 /);
  assert.match(await hn('junk'), /--days 30 /);
});
