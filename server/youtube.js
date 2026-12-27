// YouTube reads. Uses Data API v3 when a valid API key or YouTube sign-in is set; otherwise falls back to
// single-request yt-dlp flat listings, official RSS feeds, and oEmbed (zero batch /watch scraping, zero quota).
import { getSettings } from './settings.js';
import { accessToken } from './youtubeAuth.js';
import { run } from './ffmpeg.js';

const YT = 'https://www.googleapis.com/youtube/v3';
const PUBLIC_HEADERS = {
  'Accept-Language': 'en-US,en;q=0.9',
  'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
};
const CACHE_TTL = 30 * 60000;
const flatVideoCache = new Map();
const channelCache = new Map();
const rssCache = new Map();
const rssVideoStats = new Map();

// OAuth client secrets (GOCSPX-…) and client IDs (….apps.googleusercontent.com) are never YouTube Data API keys.
export function isBadKey(key) {
  const k = String(key || '').trim();
  return !k || k === 'none' || k === 'public' || /^GOCSPX-/i.test(k) || /\.apps\.googleusercontent\.com$/i.test(k);
}

const cacheGet = (map, k) => {
  const e = map.get(k);
  if (!e) return null;
  if (Date.now() - e.at > CACHE_TTL) { map.delete(k); return null; }
  return e.v;
};
const cacheSet = (map, k, v, max = 1000) => {
  if (map.size >= max) map.delete(map.keys().next().value);
  map.set(k, { at: Date.now(), v });
  return v;
};

export function parseCompactCount(s) {
  const m = String(s || '').replace(/,/g, '').match(/([\d.]+)\s*([KMB]|thousand|million|billion)?/i);
  if (!m) return 0;
  const mul = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, billion: 1e9 }[(m[2] || '').toLowerCase()] || 1;
  return Math.round(parseFloat(m[1]) * mul);
}

export function isoDuration(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return `PT${h ? `${h}H` : ''}${m ? `${m}M` : ''}${r || (!h && !m) ? `${r}S` : ''}`;
}

function decodeXml(s) {
  return String(s || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

function toApiVideoFromFlat(e, { days = 0, free = false, fallbackChannelId = '', fallbackChannel = '' } = {}) {
  const id = e.id;
  const rss = cacheGet(rssVideoStats, id);
  const publishedAt = rss?.publishedAt
    || (e.timestamp ? new Date(e.timestamp * 1000).toISOString() : '')
    || (e.upload_date && /^\d{8}$/.test(e.upload_date) ? `${e.upload_date.slice(0, 4)}-${e.upload_date.slice(4, 6)}-${e.upload_date.slice(6, 8)}T12:00:00Z` : '')
    || new Date(Date.now() - Math.max(1, Math.min(days || 30, 365)) * 43200000).toISOString();
  const live = e.live_status === 'is_live' ? 'live' : e.live_status === 'is_upcoming' ? 'upcoming' : 'none';
  return {
    id,
    snippet: {
      title: e.title || rss?.title || '',
      channelTitle: e.channel || e.uploader || fallbackChannel || '',
      channelId: e.channel_id || rss?.channelId || fallbackChannelId || '',
      thumbnails: { medium: { url: e.thumbnails?.[0]?.url || `https://i.ytimg.com/vi/${id}/mqdefault.jpg` } },
      publishedAt,
      defaultAudioLanguage: '',
      liveBroadcastContent: live,
      tags: [],
    },
    contentDetails: { duration: isoDuration(e.duration || 0) },
    status: { license: free ? 'creativeCommon' : 'youtube' },
    statistics: {
      viewCount: String(Number(e.view_count ?? rss?.views ?? 0)),
      likeCount: '0',
      commentCount: '0',
    },
    _flat: true,
  };
}

async function fetchRssUploads(channelId) {
  const cached = cacheGet(rssCache, channelId);
  if (cached) return cached;
  const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId)}`, {
    headers: PUBLIC_HEADERS,
    signal: AbortSignal.timeout(12000),
  });
  if (!res.ok) throw Object.assign(new Error(`YouTube feed ${res.status}`), { status: res.status });
  const xml = await res.text();
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => {
    const block = m[1];
    const id = block.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1] || '';
    const title = decodeXml(block.match(/<title>([^<]*)<\/title>/)?.[1] || '');
    const publishedAt = block.match(/<published>([^<]+)<\/published>/)?.[1] || '';
    const views = Number(block.match(/views="(\d+)"/)?.[1] || 0);
    return { id, title, publishedAt, views, channelId };
  }).filter((e) => /^[\w-]{11}$/.test(e.id));
  for (const e of entries) cacheSet(rssVideoStats, e.id, e, 2500);
  return cacheSet(rssCache, channelId, entries, 400);
}

async function fetchOEmbedVideo(id) {
  const res = await fetch(`https://www.youtube.com/oembed?${new URLSearchParams({ url: `https://www.youtube.com/watch?v=${id}`, format: 'json' })}`, {
    headers: PUBLIC_HEADERS,
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) return null;
  const j = await res.json();
  return {
    id,
    snippet: {
      title: j.title || '',
      channelTitle: j.author_name || '',
      channelId: '',
      thumbnails: { medium: { url: j.thumbnail_url || `https://i.ytimg.com/vi/${id}/mqdefault.jpg` } },
      publishedAt: '',
      defaultAudioLanguage: '',
      liveBroadcastContent: 'none',
      tags: [],
    },
    contentDetails: { duration: 'PT0S' },
    status: { license: 'youtube' },
    statistics: { viewCount: '0', likeCount: '0', commentCount: '0' },
    _flat: true,
  };
}

// One single yt-dlp flat-playlist request for a channel's uploads tab: returns channel info + up to `n` videos.
async function fetchFlatChannel(ref, n = 20) {
  const cacheKey = `${ref.toLowerCase()}:${n}`;
  const hit = cacheGet(channelCache, cacheKey);
  if (hit) return hit;
  const pathPart = /^UC[\w-]{22}$/.test(ref) ? `channel/${ref}` : ref.startsWith('@') ? ref : `@${ref}`;
  const url = `https://www.youtube.com/${pathPart}/videos`;
  const out = await run('yt-dlp', ['--ignore-config', '--no-warnings', '--flat-playlist', '--playlist-end', String(n), '-J', url]);
  const d = JSON.parse(out);
  const id = d.channel_id || (/^UC[\w-]{22}$/.test(d.id || '') ? d.id : /^UC[\w-]{22}$/.test(ref) ? ref : '');
  if (!id) return null;
  const title = d.channel || d.uploader || d.title || '';
  const thumb = (d.thumbnails || []).find((t) => t.id === 'avatar_uncropped')?.url || d.thumbnails?.at(-1)?.url || '';
  const entries = (d.entries || []).filter((e) => /^[\w-]{11}$/.test(e.id));
  for (const e of entries) cacheSet(flatVideoCache, e.id, toApiVideoFromFlat(e, { fallbackChannelId: id, fallbackChannel: title }), 1500);
  const item = {
    id,
    snippet: {
      title,
      customUrl: d.uploader_id || (ref.startsWith('@') ? ref : ''),
      description: d.description || '',
      thumbnails: { default: { url: thumb }, medium: { url: thumb } },
      country: '',
      publishedAt: '',
    },
    statistics: {
      subscriberCount: String(Number(d.channel_follower_count || 0)),
      viewCount: '0',
      videoCount: String(entries.length),
    },
    contentDetails: { relatedPlaylists: { uploads: `UU${id.slice(2)}` } },
    _entries: entries,
  };
  cacheSet(channelCache, cacheKey, item, 300);
  cacheSet(channelCache, id.toLowerCase(), item, 300);
  if (item.snippet.customUrl) cacheSet(channelCache, item.snippet.customUrl.toLowerCase(), item, 300);
  return item;
}

async function publicPlaylistItems(playlistId, maxResults = 15) {
  const items = [];
  const seen = new Set();
  const channelId = /^UU[\w-]{22}$/.test(playlistId || '') ? `UC${playlistId.slice(2)}` : null;
  let rssErr = null;
  if (channelId) {
    try {
      for (const e of await fetchRssUploads(channelId)) {
        if (seen.has(e.id)) continue;
        seen.add(e.id);
        items.push({ contentDetails: { videoId: e.id, videoPublishedAt: e.publishedAt } });
      }
    } catch (e) { rssErr = e; }
  }
  if (items.length >= maxResults || (channelId && !rssErr && maxResults <= 15)) return items.slice(0, maxResults);
  try {
    const url = channelId
      ? `https://www.youtube.com/channel/${channelId}/videos`
      : `https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`;
    const out = await run('yt-dlp', ['--ignore-config', '--no-warnings', '--flat-playlist', '--playlist-end', String(maxResults), '-J', url]);
    const d = JSON.parse(out);
    for (const e of d.entries || []) {
      if (!/^[\w-]{11}$/.test(e.id) || seen.has(e.id)) continue;
      seen.add(e.id);
      const v = toApiVideoFromFlat(e, { fallbackChannelId: channelId || '', fallbackChannel: d.channel || d.uploader || '' });
      cacheSet(flatVideoCache, e.id, v, 1500);
      items.push({ contentDetails: { videoId: e.id, videoPublishedAt: v.snippet.publishedAt } });
    }
  } catch (e) {
    if (!items.length) throw rssErr || e;
  }
  return items.slice(0, maxResults);
}

async function publicYt(path, params) {
  if (path === 'videos') {
    const ids = String(params.id || '').split(',').map((s) => s.trim()).filter((id) => /^[\w-]{11}$/.test(id));
    if (!ids.length) return [];
    const needDuration = /\bcontentDetails\b/.test(params.part || '');
    // If a channel-watcher flow asked for durations on videos that only came from RSS, enrich once per channel via flat-playlist.
    if (needDuration) {
      const rssChannels = [...new Set(ids.filter((id) => !cacheGet(flatVideoCache, id)).map((id) => cacheGet(rssVideoStats, id)?.channelId).filter((c) => /^UC[\w-]{22}$/.test(c || '')))];
      for (const chId of rssChannels.slice(0, 5)) await fetchFlatChannel(chId, 25).catch(() => null);
    }
    const items = [];
    const missing = [];
    for (const id of ids) {
      const flat = cacheGet(flatVideoCache, id);
      if (flat) { items.push(flat); continue; }
      const rss = cacheGet(rssVideoStats, id);
      if (rss) {
        items.push({
          id: rss.id,
          snippet: { title: rss.title, channelId: rss.channelId, channelTitle: '', publishedAt: rss.publishedAt, thumbnails: { medium: { url: `https://i.ytimg.com/vi/${rss.id}/mqdefault.jpg` } }, tags: [] },
          contentDetails: { duration: 'PT0S' },
          status: { license: 'youtube' },
          statistics: { viewCount: String(rss.views), likeCount: '0', commentCount: '0' },
          _flat: true,
        });
        continue;
      }
      missing.push(id);
    }
    // Single-video title lookup (e.g. pasting a link to clip): lightweight official oEmbed (never batch-scrapes /watch pages).
    if (missing.length === 1 && /\bsnippet\b/.test(params.part || '')) {
      const one = await fetchOEmbedVideo(missing[0]).catch(() => null);
      if (one) items.push(one);
    }
    return items;
  }

  if (path === 'channels') {
    if (params.forHandle) {
      const c = cacheGet(channelCache, params.forHandle.toLowerCase()) || await fetchFlatChannel(params.forHandle, 20);
      return c ? [c] : [];
    }
    const ids = [...new Set(String(params.id || '').split(',').map((s) => s.trim()).filter((id) => /^UC[\w-]{22}$/.test(id)))];
    if (!ids.length) return [];
    // Single channel (e.g. channelReport): one flat-playlist call gets avatar, subscribers, handle and recent videos.
    if (ids.length === 1) {
      const c = cacheGet(channelCache, ids[0].toLowerCase()) || await fetchFlatChannel(ids[0], 20).catch(() => null);
      if (c) return [c];
    }
    // Multi-channel batch (search results): return lightweight stubs from cache with zero extra network calls.
    return ids.map((id) => cacheGet(channelCache, id.toLowerCase()) || ({
      id,
      snippet: { title: '', customUrl: '', description: '', thumbnails: { default: { url: '' }, medium: { url: '' } }, country: '', publishedAt: '' },
      statistics: { subscriberCount: '0', viewCount: '0', videoCount: '0' },
      contentDetails: { relatedPlaylists: { uploads: `UU${id.slice(2)}` } },
      _stub: true,
    }));
  }

  if (path === 'playlistItems') {
    return publicPlaylistItems(params.playlistId, Number(params.maxResults) || 15);
  }

  if (path === 'search') {
    const n = Number(params.maxResults) || 25;
    if (params.channelId) {
      if (!params.q) {
        const list = await publicPlaylistItems(`UU${params.channelId.slice(2)}`, n);
        return list.map((i) => ({ id: { videoId: i.contentDetails.videoId } }));
      }
      const url = `https://www.youtube.com/channel/${encodeURIComponent(params.channelId)}/search?${new URLSearchParams({ query: params.q })}`;
      const out = await run('yt-dlp', ['--ignore-config', '--no-warnings', '--flat-playlist', '--playlist-end', String(n), '-J', url]);
      const entries = (JSON.parse(out).entries || []).filter((e) => /^[\w-]{11}$/.test(e.id));
      for (const e of entries) cacheSet(flatVideoCache, e.id, toApiVideoFromFlat(e, { fallbackChannelId: params.channelId }), 1500);
      return entries.map((e) => ({ id: { videoId: e.id } }));
    }
    const days = params.publishedAfter ? Math.max(1, Math.ceil((Date.now() - Date.parse(params.publishedAfter)) / 86400000)) : 0;
    const entries = await ytdlpSearch(params.q || '', { order: params.order, days, type: params.type === 'channel' ? 'channel' : 'video', duration: params.videoDuration, free: params.videoLicense === 'creativeCommon' }, n);
    if (params.type === 'channel') return entries.filter((e) => /^UC[\w-]{22}$/.test(e.id)).map((e) => ({ id: { channelId: e.id }, snippet: { title: e.title || e.channel || '' } }));
    return entries.filter((e) => /^[\w-]{11}$/.test(e.id)).map((e) => ({ id: { videoId: e.id } }));
  }

  throw Object.assign(new Error(`YouTube endpoint "${path}" needs a valid API key.`), { status: 400 });
}

async function tryOAuth(path, params) {
  if (!getSettings().youtubeAccounts.some((a) => a.refreshToken)) return null;
  try {
    const res = await fetch(`${YT}/${path}?${new URLSearchParams(params)}`, { headers: { Authorization: `Bearer ${await accessToken()}` } });
    const body = await res.json();
    if (res.ok) return body.items || [];
  } catch { /* expired or revoked sign-in: public YouTube can still answer reads */ }
  return null;
}

export async function yt(path, params, key) {
  const canFallback = ['videos', 'channels', 'playlistItems', 'search'].includes(path);
  if (isBadKey(key)) {
    const oauth = await tryOAuth(path, params);
    if (oauth) return oauth;
    if (canFallback) return publicYt(path, params);
    throw Object.assign(new Error('Add a valid YouTube Data API key (starts with AIza) on the Settings page.'), { status: 400 });
  }
  const res = await fetch(`${YT}/${path}?${new URLSearchParams({ ...params, key })}`);
  const body = await res.json();
  if (res.ok) return body.items || [];
  const msg = body.error?.message || '';
  const reasons = (body.error?.errors || []).map((e) => e.reason);
  const badKey = (res.status === 400 || res.status === 403) && (/API key not valid|API key expired|API has not been used|not enabled/i.test(msg) || reasons.some((r) => ['keyInvalid', 'keyExpired', 'accessNotConfigured'].includes(r)));
  const quota = reasons.some((r) => r === 'quotaExceeded' || r === 'dailyLimitExceeded');
  if (badKey) {
    const oauth = await tryOAuth(path, params);
    if (oauth) return oauth;
  }
  if ((badKey || quota) && canFallback) return publicYt(path, params);
  if (quota)
    throw Object.assign(new Error('YouTube quota for today is used up (it resets at midnight Pacific time). Searches use yt-dlp when they can; lists of a known channel or video wait until tomorrow.'), { status: 429 });
  throw Object.assign(new Error(msg || `YouTube API ${res.status}`), { status: 502 });
}

const num = (x) => Number(x || 0);
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };

// YouTube's own search-page filter ("sp" in its URL), a tiny protobuf: sort, then upload date / type / length / free to reuse.
export function searchFilter({ order = 'relevance', days = 0, type = 'video', duration, free } = {}) {
  const when = !days ? 0 : days <= 1 ? 2 : days <= 7 ? 3 : days <= 31 ? 4 : 5; // today, week, month, year (exact days are checked later)
  const filters = [...(when ? [0x08, when] : []), 0x10, type === 'channel' ? 2 : 1, ...(duration ? [0x18, { short: 1, long: 2, medium: 3 }[duration]] : []), ...(free ? [0x30, 1] : [])];
  return Buffer.from([0x08, { relevance: 0, rating: 1, date: 2, viewCount: 3 }[order] ?? 0, 0x12, filters.length, ...filters]).toString('base64');
}

// Search through yt-dlp: no quota. Returns the entries YouTube lists (and caches video metadata so key-free reads need 0 extra requests).
async function ytdlpSearch(q, filter, n) {
  const url = `https://www.youtube.com/results?${new URLSearchParams({ search_query: q, sp: searchFilter(filter) })}`;
  const out = await run('yt-dlp', ['--ignore-config', '--no-warnings', '--flat-playlist', '--playlist-end', String(n), '-J', url]);
  const entries = JSON.parse(out).entries || [];
  if (filter?.type !== 'channel') {
    for (const e of entries) {
      if (/^[\w-]{11}$/.test(e.id)) cacheSet(flatVideoCache, e.id, toApiVideoFromFlat(e, { days: filter?.days || 0, free: !!filter?.free }), 1500);
    }
  }
  return entries;
}

// Does the free search still work? YouTube changes its pages now and then: one known search a day, so a break shows up here
// (and in the console) before the keyword pages go quiet. health = { ok, at, error }.
export const searchHealth = { ok: null, at: 0, error: '' };
export async function checkSearch() {
  try {
    const found = (await ytdlpSearch('minecraft', { order: 'viewCount', days: 7 }, 3)).filter((e) => /^[\w-]{11}$/.test(e.id));
    if (!found.length) throw new Error('the search returned no videos');
    Object.assign(searchHealth, { ok: true, at: Date.now(), error: '' });
  } catch (e) {
    Object.assign(searchHealth, { ok: false, at: Date.now(), error: e.message });
    console.error(`Vexel: free YouTube search is not working (${e.message}). The API key answers instead.`);
  }
  return searchHealth;
}

// Video ids for a search. yt-dlp first (free); the API (100 units) only when yt-dlp fails or the search is inside one channel.
export async function searchIds(q, { order, days, videoDuration, videoLicense, maxResults = 25, channelId, ...rest } = {}, key) {
  if (!channelId) {
    try {
      return (await ytdlpSearch(q, { order, days, duration: videoDuration, free: videoLicense === 'creativeCommon' }, maxResults)).map((e) => e.id).filter((id) => /^[\w-]{11}$/.test(id));
    } catch { /* yt-dlp missing or blocked: the API answers */ }
  }
  const hits = await yt('search', { part: 'id', q, type: 'video', maxResults, ...(order && { order }), ...(videoDuration && { videoDuration }), ...(videoLicense && { videoLicense }), ...(channelId && { channelId }), ...(days && { publishedAfter: new Date(Date.now() - days * 86400000).toISOString() }), ...rest }, key);
  return hits.map((h) => h.id.videoId).filter(Boolean);
}

// Channels for a name: [{ id, title }].
export async function findChannels(q, n, key) {
  try {
    return (await ytdlpSearch(q, { type: 'channel' }, n)).filter((e) => /^UC[\w-]{22}$/.test(e.id)).map((e) => ({ id: e.id, title: e.title || e.channel || '' }));
  } catch { /* the API answers */ }
  return (await yt('search', { part: 'snippet', q, type: 'channel', maxResults: n, order: 'relevance' }, key)).map((c) => ({ id: c.id.channelId, title: c.snippet.title }));
}

// ISO 8601 duration (PT1H2M3S) to seconds.
export const seconds = (d = '') => {
  const [, days, h, m, s] = d.match(/P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?/) || [];
  return num(days) * 86400 + num(h) * 3600 + num(m) * 60 + num(s);
};

function toVideo(v, subsByChannel = new Map()) {
  return {
    id: v.id,
    title: v.snippet.title,
    channel: v.snippet.channelTitle,
    channelId: v.snippet.channelId,
    thumbnail: v.snippet.thumbnails?.medium?.url,
    seconds: seconds(v.contentDetails?.duration),
    publishedAt: v.snippet.publishedAt,
    language: v.snippet.defaultAudioLanguage || v.snippet.defaultLanguage || '',
    live: v.snippet.liveBroadcastContent || 'none', // 'live' or 'upcoming' while a stream is on or announced
    license: v.status?.license || '',
    tags: v.snippet.tags || [],
    views: num(v.statistics?.viewCount),
    likes: num(v.statistics?.likeCount),
    comments: num(v.statistics?.commentCount),
    subscribers: subsByChannel.get(v.snippet.channelId) || 0,
  };
}

async function channelsById(ids, key) {
  if (!ids.length) return [];
  return yt('channels', { part: 'snippet,statistics,contentDetails', id: [...new Set(ids)].join(',') }, key);
}

// What a channel's videos usually get: the median of its last uploads older than 3 days (a new one has not had its views yet),
// without the video itself. Map video id -> views; a video of a channel with fewer than 3 such uploads is left out.
async function usualViews(videos, channels, key) {
  const lists = new Map(await Promise.all(channels.map(async (c) =>
    [c.id, await yt('playlistItems', { part: 'contentDetails', playlistId: c.contentDetails.relatedPlaylists.uploads, maxResults: 15 }, key).catch(() => [])])));
  const old = Date.now() - 3 * 86400000;
  const sample = (id) => (lists.get(id) || []).filter((i) => Date.parse(i.contentDetails.videoPublishedAt) < old).map((i) => i.contentDetails.videoId);
  const all = [...new Set(videos.flatMap((v) => sample(v.snippet.channelId)))], views = new Map();
  for (let i = 0; i < all.length; i += 50)
    for (const v of await yt('videos', { part: 'statistics', id: all.slice(i, i + 50).join(',') }, key).catch(() => [])) views.set(v.id, num(v.statistics?.viewCount));
  const out = new Map();
  for (const v of videos) {
    const own = sample(v.snippet.channelId).filter((id) => id !== v.id && views.has(id)).slice(0, 10).map((id) => views.get(id));
    if (own.length >= 3) out.set(v.id, median(own));
  }
  return out;
}

// Videos for ids, enriched with channel subscribers and the channel's usual views per video.
// recent: "usual" is the median of its recent uploads (about 1 unit a channel more); else its lifetime average.
export async function videosWithChannels(ids, key, { recent = false } = {}) {
  if (!ids.length) return [];
  const videos = await yt('videos', { part: 'snippet,statistics,contentDetails,status', id: ids.join(',') }, key);
  if (!videos.length) return [];
  // Flat yt-dlp results (no API key): avoid per-channel network bursts; compare against the batch median instead.
  if (videos.every((v) => v._flat)) {
    const nz = videos.map((v) => num(v.statistics?.viewCount)).filter((n) => n > 0);
    const baseline = nz.length ? Math.round(median(nz)) : 0;
    return videos.map((v) => ({ ...toVideo(v), channelAvgViews: baseline, channelThumb: '' }));
  }
  const channels = await channelsById(videos.map((v) => v.snippet.channelId), key);
  const subs = new Map(channels.map((c) => [c.id, num(c.statistics.subscriberCount)]));
  const thumbs = new Map(channels.map((c) => [c.id, c.snippet.thumbnails?.default?.url]));
  const avg = new Map(channels.map((c) => [c.id, num(c.statistics.viewCount) / Math.max(1, num(c.statistics.videoCount))]));
  const usual = recent ? await usualViews(videos, channels, key) : new Map();
  return videos.map((v) => ({ ...toVideo(v, subs), channelAvgViews: Math.round(usual.get(v.id) ?? (avg.get(v.snippet.channelId) || 0)), channelThumb: thumbs.get(v.snippet.channelId) }));
}

export async function topVideos(term, key) {
  return videosWithChannels(await searchIds(term, { maxResults: 10 }, key), key);
}

// Videos that beat their own channel's average by the most ("outliers").
export async function outliers(term, days, key, extra = {}) {
  const since = Date.now() - days * 86400000;
  const ids = await searchIds(term, { order: 'viewCount', days, maxResults: 25, ...extra }, key);
  const fetched = await videosWithChannels(ids, key, { recent: true });
  const inWindow = fetched.filter((v) => Date.parse(v.publishedAt) >= since);
  // YouTube's coarse search filter ("This year" for 90d, or local clock skew) can return hits older than `since`;
  // keep strict window hits when enough exist, otherwise fall back to the fetched batch instead of returning 0.
  const videos = inWindow.length >= 4 ? inWindow : fetched;
  return videos
    .map((v) => ({
      ...v,
      breakout: +(v.views / Math.max(1, v.channelAvgViews)).toFixed(1),
      vph: +(v.views / Math.max(1, (Date.now() - Date.parse(v.publishedAt)) / 3600000)).toFixed(1),
    }))
    .sort((a, b) => b.breakout - a.breakout);
}

// Accepts @handle, a channel URL, a UC… id, or a name to search for.
export async function resolveChannelId(input, key) {
  const s = input.trim();
  const id = s.match(/(UC[\w-]{22})/)?.[1];
  if (id) return id;
  const handle = s.match(/@([\w.-]+)/)?.[1];
  if (handle) {
    const [c] = await yt('channels', { part: 'id', forHandle: `@${handle}` }, key);
    if (c) return c.id;
  }
  const [hit] = await findChannels(s, 1, key);
  if (!hit) throw Object.assign(new Error(`No channel found for "${s}"`), { status: 404 });
  return hit.id;
}

export async function channelReport(input, key) {
  const [c] = await channelsById([await resolveChannelId(input, key)], key);
  if (!c) throw Object.assign(new Error('Channel not found'), { status: 404 });
  const uploads = c.contentDetails.relatedPlaylists.uploads;
  const items = await yt('playlistItems', { part: 'contentDetails', playlistId: uploads, maxResults: 20 }, key);
  const videos = (await videosWithChannels(items.map((i) => i.contentDetails.videoId), key))
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  const recentAvg = videos.reduce((s, v) => s + v.views, 0) / Math.max(1, videos.length);
  return {
    id: c.id,
    title: c.snippet.title,
    handle: c.snippet.customUrl,
    description: c.snippet.description,
    thumbnail: c.snippet.thumbnails?.medium?.url,
    country: c.snippet.country,
    createdAt: c.snippet.publishedAt,
    subscribers: num(c.statistics.subscriberCount),
    views: num(c.statistics.viewCount),
    videoCount: num(c.statistics.videoCount),
    recentAvgViews: Math.round(recentAvg),
    videos: videos.map(({ tags, channelAvgViews, ...v }) => ({ ...v, vsRecentAvg: +(v.views / Math.max(1, recentAvg)).toFixed(1) })),
  };
}
