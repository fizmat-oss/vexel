// Optimize Studio: the user's own videos, edited through the YouTube API with their Google sign-in.
import path from 'node:path';
import { accessToken } from './youtubeAuth.js';
import { getSettings, youtubeKey } from './settings.js';
import { seconds, channelReport } from './youtube.js';
import { keyword } from './research.js';
import { peek } from './cache.js';
import { DATA, readJson, writeJson } from './paths.js';

const YT = 'https://www.googleapis.com/youtube/v3';
const HISTORY = path.join(DATA, 'history.json');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const videoId = (id) => { if (!/^[\w-]{11}$/.test(id || '')) throw fail('Invalid video id.'); return id; };

async function call(p, params, { method = 'GET', body } = {}) {
  const res = await fetch(`${YT}/${p}?${new URLSearchParams(params)}`, {
    method,
    headers: { Authorization: `Bearer ${await accessToken()}`, ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (res.ok) return j;
  const msg = j.error?.message || `YouTube API ${res.status}`;
  const reason = j.error?.errors?.[0]?.reason;
  if (/insufficient.*scope/i.test(msg) || reason === 'insufficientPermissions') throw fail('Reconnect YouTube in Settings (Disconnect, then Connect) to allow editing videos and reading comments.', 403);
  if (reason === 'commentsDisabled' || reason === 'playlistNotFound') return { items: [] }; // a channel with no uploads has no playlist
  throw fail(`YouTube: ${msg.replace(/<[^>]+>/g, '')}`, 502);
}

const toMine = (v) => ({
  id: v.id, title: v.snippet.title, description: v.snippet.description, tags: v.snippet.tags || [],
  thumbnail: v.snippet.thumbnails?.medium?.url, publishedAt: v.snippet.publishedAt, channel: v.snippet.channelTitle,
  views: +(v.statistics?.viewCount || 0), likes: +(v.statistics?.likeCount || 0), comments: +(v.statistics?.commentCount || 0),
  privacy: v.status?.privacyStatus, seconds: seconds(v.contentDetails?.duration),
});

export async function myVideos() {
  const s = getSettings();
  const active = s.youtubeChannel;
  const fallbackTarget = active?.id || active?.handle || s.myChannel;
  if (!fallbackTarget) throw fail('Connect your YouTube channel (@handle or Google Sign-In) on the Settings page first.');

  // Full Google OAuth mode when connected and valid
  if (active?.mode === 'oauth' && s.googleRefreshToken) {
    try {
      const { items: [ch] = [] } = await call('channels', { part: 'contentDetails', mine: 'true' });
      if (!ch) throw fail('There is no YouTube channel on the connected Google account.');
      const list = await call('playlistItems', { part: 'contentDetails', playlistId: ch.contentDetails.relatedPlaylists.uploads, maxResults: 50 });
      const ids = list.items.map((i) => i.contentDetails.videoId);
      if (!ids.length) return [];
      return (await call('videos', { part: 'snippet,statistics,status,contentDetails', id: ids.join(',') })).items.map(toMine);
    } catch (e) {
      // Never lock the user out if Google expired a Testing-mode token after 7 days: gracefully fall back to public channel videos!
      if (e.status !== 401 && e.code !== 'oauth_expired' && e.code !== 'handle_only') throw e;
    }
  }

  // Never-expiring @handle / public channel fallback
  const rep = await channelReport(fallbackTarget, youtubeKey());
  return (rep.videos || []).map((v) => ({
    id: v.id,
    title: v.title || '',
    description: v.description || '',
    tags: v.tags || [],
    thumbnail: v.thumbnail || (v.id ? `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg` : ''),
    publishedAt: v.publishedAt || '',
    channel: rep.title || v.channel || '',
    views: Number(v.views) || 0,
    likes: Number(v.likes) || 0,
    comments: Number(v.comments) || 0,
    privacy: 'public',
    seconds: Number(v.durationSeconds ?? v.seconds) || 0,
    readOnly: true,
  }));
}

const readHistory = () => readJson(HISTORY, {});
export const history = (id) => readHistory()[videoId(id)] || [];

// YouTube counts a tag with spaces as if it were quoted, plus a comma between tags.
export const tagLength = (tags) => tags.reduce((n, t) => n + t.length + (t.includes(' ') ? 2 : 0), 0) + Math.max(0, tags.length - 1);

export function cleanEdit({ title, description, tags }) {
  title = String(title ?? '').trim();
  description = String(description ?? '');
  tags = [...new Set((Array.isArray(tags) ? tags : []).map((t) => String(t).replace(/[<>,"]/g, '').trim()).filter(Boolean))];
  if (!title) throw fail('The title cannot be empty.');
  if (title.length > 100) throw fail('Titles can be up to 100 characters.');
  if (Buffer.byteLength(description) > 5000) throw fail('Descriptions can be up to 5,000 bytes (some letters count as 2).');
  if (/[<>]/.test(title + description)) throw fail('YouTube does not allow < or > in titles and descriptions.');
  if (tagLength(tags) > 500) throw fail('Tags can be up to 500 characters in total.');
  return { title, description, tags };
}

export async function save({ id, ...edit }) {
  const next = cleanEdit(edit);
  const { items: [v] = [] } = await call('videos', { part: 'snippet', id: videoId(id) });
  if (!v) throw fail('Video not found.', 404);
  // Keep the old version before changing anything, so it can always be restored.
  const all = readHistory();
  all[id] = [{ at: Date.now(), title: v.snippet.title, description: v.snippet.description, tags: v.snippet.tags || [] }, ...(all[id] || [])].slice(0, 20);
  writeJson(HISTORY, all, { space: 0 }); // the old titles must never be lost half-way
  // videos.update replaces the whole snippet, so carry over what is not edited here.
  const { categoryId, defaultLanguage, defaultAudioLanguage } = v.snippet;
  const snippet = { categoryId, ...(defaultLanguage && { defaultLanguage }), ...(defaultAudioLanguage && { defaultAudioLanguage }), ...next };
  const out = await call('videos', { part: 'snippet' }, { method: 'PUT', body: { id, snippet } });
  return { title: out.snippet.title, description: out.snippet.description, tags: out.snippet.tags || [] };
}

export async function comments(id) {
  const j = await call('commentThreads', { part: 'snippet', videoId: videoId(id), maxResults: 50, order: 'time', textFormat: 'plainText' });
  return j.items.map((t) => {
    const c = t.snippet.topLevelComment.snippet;
    return { id: t.id, author: c.authorDisplayName, text: c.textDisplay, likes: c.likeCount, at: c.publishedAt, replies: t.snippet.totalReplyCount };
  });
}

// Every comment nobody answered yet on the channel's 8 newest videos, newest first (one inbox instead of video by video).
export async function inbox() {
  const vids = (await myVideos()).sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)).slice(0, 8).filter((v) => v.comments);
  const all = await Promise.all(vids.map(async (v) => (await comments(v.id)).filter((c) => !c.replies).map((c) => ({ ...c, video: { id: v.id, title: v.title } }))));
  return all.flat().sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 40);
}

// The channel's About text (YouTube lets apps change it, not the channel's name or picture).
export async function channelDescription(channel, description) {
  const get = await fetch(`${YT}/channels?${new URLSearchParams({ part: 'brandingSettings', id: channel })}`, { headers: { Authorization: `Bearer ${await accessToken(channel)}` } }).then((r) => r.json());
  const ch = get.items?.[0];
  if (!ch) throw fail('That YouTube channel was not found.', 404);
  const body = { id: channel, brandingSettings: { ...ch.brandingSettings, channel: { ...ch.brandingSettings.channel, description: String(description).replace(/[<>]/g, '').slice(0, 1000) } } };
  const res = await fetch(`${YT}/channels?part=brandingSettings`, { method: 'PUT', headers: { Authorization: `Bearer ${await accessToken(channel)}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw fail(`YouTube: ${(await res.json().catch(() => ({}))).error?.message || res.status}`, 502);
  return { ok: true };
}

// A comment under a video of one of your channels (the first comment: a question that starts the replies).
export async function addComment({ videoId: v, text, channel }) {
  text = String(text || '').trim();
  if (!text || text.length > 500) throw fail('Write a comment of up to 500 characters.');
  const res = await fetch(`${YT}/commentThreads?part=snippet`, { method: 'POST', headers: { Authorization: `Bearer ${await accessToken(channel)}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ snippet: { videoId: videoId(v), topLevelComment: { snippet: { textOriginal: text } } } }) });
  if (!res.ok) throw fail(`YouTube: ${(await res.json().catch(() => ({}))).error?.message || res.status}`, 502);
  return { ok: true };
}

export async function reply({ id, text }) {
  text = String(text || '').trim();
  if (!/^[\w.-]{10,80}$/.test(id || '')) throw fail('Invalid comment id.');
  if (!text || text.length > 2000) throw fail('Write a reply of up to 2,000 characters.');
  await call('comments', { part: 'snippet' }, { method: 'POST', body: { snippet: { parentId: id, textOriginal: text } } });
  return { ok: true };
}

// cachedOnly: scores already known, without spending quota (100 units per new tag).
export async function tagScores({ tags, cachedOnly }) {
  const out = {};
  for (const raw of (Array.isArray(tags) ? tags : []).slice(0, 40)) {
    const t = String(raw).toLowerCase().trim().slice(0, 100);
    const hit = t && (cachedOnly ? peek(`kw2:${t}`) : await keyword(t));
    if (hit) out[t] = hit.stats.overall;
  }
  return out;
}
