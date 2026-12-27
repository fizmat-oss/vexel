import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cn-search-'));
process.env.GROWTHLAB_SETTINGS = path.join(root, 'settings.json');
fs.writeFileSync(process.env.GROWTHLAB_SETTINGS, JSON.stringify({ youtubeApiKey: 'GOCSPX-wrong-secret-here' }));

const { searchFilter, isBadKey, parseCompactCount, isoDuration, seconds, yt } = await import('./youtube.js');
const { validateYoutubeApiKey, pickEditable, youtubeKey } = await import('./settings.js');
const { isRateLimited, isVoiceDown } = await import('./autopost.js');
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

test('searchFilter matches the values YouTube itself uses', () => {
  assert.equal(searchFilter(), 'CAASAhAB'); // relevance, videos
  assert.equal(searchFilter({ order: 'viewCount', days: 1 }), 'CAMSBAgCEAE='); // most viewed, today
  assert.equal(searchFilter({ days: 7, duration: 'medium' }), 'CAASBggDEAEYAw=='); // this week, 4-20 min
  assert.equal(searchFilter({ type: 'channel' }), 'CAASAhAC');
});

test('isBadKey and settings validation catch OAuth credentials pasted as YouTube API keys', () => {
  assert.equal(isBadKey(''), true);
  assert.equal(isBadKey('public'), true);
  assert.equal(isBadKey('none'), true);
  assert.equal(isBadKey('GOCSPX-not-a-real-secret-for-tests'), true);
  assert.equal(isBadKey('799605159814-abc.apps.googleusercontent.com'), true);
  assert.equal(isBadKey('AIzaSyA12345678901234567890123456789012'), false);

  assert.throws(() => validateYoutubeApiKey('GOCSPX-not-a-real-secret-for-tests'), /OAuth client secret/i);
  assert.throws(() => validateYoutubeApiKey('799605159814-abc.apps.googleusercontent.com'), /OAuth client ID/i);
  assert.throws(() => validateYoutubeApiKey('not-a-key'), /AIza/);
  assert.equal(validateYoutubeApiKey(''), '');
  assert.equal(validateYoutubeApiKey('AIzaSyA12345678901234567890123456789012'), 'AIzaSyA12345678901234567890123456789012');
  assert.throws(() => pickEditable({ youtubeApiKey: 'GOCSPX-test' }), /OAuth client secret/i);
  assert.equal(youtubeKey(), 'public'); // stored GOCSPX- key falls back to public reader instead of breaking automations
});

test('compact counts and ISO durations parse cleanly', () => {
  assert.equal(parseCompactCount('8.83M subscribers'), 8830000);
  assert.equal(parseCompactCount('156 thousand likes'), 156000);
  assert.equal(parseCompactCount('809,217,100 views'), 809217100);
  assert.equal(parseCompactCount('4.2K'), 4200);
  assert.equal(seconds(isoDuration(6530)), 6530);
  assert.equal(seconds(isoDuration(0)), 0);
});

test('yt falls back to oEmbed and RSS without scraping /watch pages when API key is invalid', async () => {
  const realFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    calls.push(u);
    if (u.startsWith('https://www.googleapis.com/youtube/v3/')) {
      return new Response(JSON.stringify({ error: { message: 'API key not valid. Please pass a valid API key.', errors: [{ reason: 'keyInvalid' }] } }), { status: 400 });
    }
    if (u.startsWith('https://www.youtube.com/oembed?')) {
      return new Response(JSON.stringify({ title: 'Space Test', author_name: 'Space Lab', thumbnail_url: 'https://i.ytimg.com/vi/AbCdEfGhIjK/hqdefault.jpg' }), { status: 200 });
    }
    if (u.includes('youtube.com/feeds/videos.xml?channel_id=UC1234567890123456789012')) {
      return new Response('<feed><entry><yt:videoId>ZyXwVuTsRqP</yt:videoId><title>Recent Video</title><published>2026-12-01T00:00:00+00:00</published><media:statistics views="5500"/></entry></feed>', { status: 200 });
    }
    throw new Error(`Unexpected URL: ${u}`);
  };
  try {
    // 1. GOCSPX- key skips Google API and never scrapes /watch HTML (uses lightweight oEmbed for single-video title)
    const v1 = await yt('videos', { part: 'snippet,statistics,contentDetails,status', id: 'AbCdEfGhIjK' }, 'GOCSPX-not-a-real-secret-for-tests');
    assert.equal(v1.length, 1);
    assert.equal(v1[0].snippet.title, 'Space Test');
    assert.equal(v1[0].snippet.channelTitle, 'Space Lab');
    assert.equal(calls.some((u) => u.includes('googleapis.com')), false);
    assert.equal(calls.some((u) => u.includes('youtube.com/watch?v=')), false);

    // 2. Real-looking AIza key rejected by Google falls back to RSS feed
    const pl = await yt('playlistItems', { part: 'contentDetails', playlistId: 'UU1234567890123456789012', maxResults: 15 }, 'AIzaSyA12345678901234567890123456789012');
    assert.equal(pl.length, 1);
    assert.equal(pl[0].contentDetails.videoId, 'ZyXwVuTsRqP');
    assert.equal(calls.some((u) => u.includes('googleapis.com')), true);

    // 3. Subsequent statistics lookup for RSS video hits cached RSS stats with zero extra fetches
    const before = calls.length;
    const stats = await yt('videos', { part: 'statistics', id: 'ZyXwVuTsRqP' }, 'public');
    assert.equal(stats[0].statistics.viewCount, '5500');
    assert.equal(calls.length, before);
  } finally {
    globalThis.fetch = realFetch;
  }
});

test('a closed VoiceStudio is not blamed on the video, a real VoiceStudio error is', () => {
  assert.equal(isVoiceDown('VoiceStudio is not running. Open the VoiceStudio app on this PC and try again.'), true);
  assert.equal(isVoiceDown('VoiceStudio: bad audio'), false);
});

test('isRateLimited catches YouTube bot-check and 429 errors without catching normal clip errors', () => {
  assert.equal(isRateLimited("yt-dlp failed: ERROR: [youtube] x: Sign in to confirm you're not a bot."), true);
  assert.equal(isRateLimited('yt-dlp failed: ERROR: [youtube] x: Sign in to confirm you\ufffdre not a bot.'), true);
  assert.equal(isRateLimited('YouTube page 429'), true);
  assert.equal(isRateLimited('HTTP Error 429: Too Many Requests'), true);
  assert.equal(isRateLimited('no clip reached your lowest score.'), false);
});
