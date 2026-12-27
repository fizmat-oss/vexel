import test from 'node:test';
import assert from 'node:assert/strict';
import { checkLink, parseVtt } from './media.js';

test('Media Lab takes https links from known sites only', () => {
  for (const u of ['https://www.tiktok.com/@a/video/1', 'https://youtu.be/x', 'https://www.instagram.com/reel/x', 'https://x.com/a/status/1', 'https://www.linkedin.com/posts/x']) assert.equal(checkLink(u), new URL(u).href);
  for (const u of ['http://youtube.com/x', 'https://evil.com/youtube.com', 'https://youtube.com.evil.com/x', 'file:///c:/x', '']) assert.throws(() => checkLink(u));
});

test('subtitles: tags removed, rolling repeats dropped, times read', () => {
  const vtt = 'WEBVTT\n\n00:00:01.000 --> 00:00:02.500\n<c>hello</c> world\n\n00:00:02.500 --> 00:00:04.000\nhello world\nhow are you\n\n01:00:00.000 --> 01:00:01.000\nfine &amp; you\n';
  assert.deepEqual(parseVtt(vtt), [{ start: 1, end: 2.5, text: 'hello world' }, { start: 2.5, end: 4, text: 'how are you' }, { start: 3600, end: 3601, text: 'fine & you' }]);
});
