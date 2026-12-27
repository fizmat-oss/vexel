// YouTube Analytics:
// - With Google OAuth: Official YouTube Analytics API v2 (watch time, AVD, retention %, daily views, subs gained/lost)
// - With Quick @handle (OR if a Google Testing-mode token expired): Never-expiring live channel analytics +
//   local daily snapshot history + ViewStats-style revenue/projections/milestones!
import path from 'node:path';
import { accessToken, googleAudienceUrl } from './youtubeAuth.js';
import { getSettings, youtubeKey } from './settings.js';
import { myVideos } from './optimize.js';
import { channelReport } from './youtube.js';
import { computeChannelProjections } from './growth.js';
import { DATA, readJson, writeJson } from './paths.js';

const SNAP_FILE = path.join(DATA, 'yt-history.json');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const iso = (t) => new Date(t).toISOString().slice(0, 10);

async function report(params) {
  const res = await fetch(`https://youtubeanalytics.googleapis.com/v2/reports?${new URLSearchParams({ ids: 'channel==MINE', ...params })}`, { headers: { Authorization: `Bearer ${await accessToken()}` } });
  const j = await res.json().catch(() => ({}));
  if (res.ok) return (j.rows || []).map((r) => Object.fromEntries(j.columnHeaders.map((h, i) => [h.name, r[i]])));
  const msg = j.error?.message || `YouTube Analytics ${res.status}`;
  if (/has not been used|is disabled/i.test(msg)) {
    const project = msg.match(/project (\d+)/)?.[1] || '';
    throw Object.assign(fail(`The "YouTube Analytics API" is off in the Google project Vexel uses (${project}). Turn it on with this link, wait a few minutes, then reload.`, 403), { link: `https://console.cloud.google.com/apis/library/youtubeanalytics.googleapis.com?project=${project}` });
  }
  if (/insufficient/i.test(msg)) throw fail('Reconnect YouTube in Settings (Disconnect, then Sign in with Google) to allow private watch-time analytics.', 403);
  throw fail(`YouTube Analytics: ${msg}`, 502);
}

// Days YouTube has no row for are zero days; the chart needs them. Days after the last row are not processed yet.
export function fillDays(rows, start, end) {
  const by = new Map(rows.map((r) => [r.day, r])), out = [];
  for (let t = Date.parse(start); t <= Date.parse(end); t += 86400000) out.push({ day: iso(t), value: by.get(iso(t))?.views || 0 });
  return out;
}

// Records 1 daily snapshot per channel locally so @handle-connected channels build real daily growth charts that never expire.
function recordSnapshot(ch) {
  if (!ch?.id) return [];
  const store = readJson(SNAP_FILE, {});
  const day = iso(Date.now());
  const list = (store[ch.id] || []).filter((x) => x.day !== day);
  list.push({ day, views: Number(ch.views) || 0, subs: Number(ch.subscribers) || 0, videos: Number(ch.videoCount) || 0 });
  list.sort((a, b) => a.day.localeCompare(b.day));
  store[ch.id] = list.slice(-180);
  writeJson(SNAP_FILE, store);
  return store[ch.id];
}

function buildPublicDaily(snaps, videos, start, end) {
  // If we have >=2 recorded daily snapshots in range, compute real daily view deltas!
  const inRange = snaps.filter((s) => s.day >= start && s.day <= end);
  if (inRange.length >= 2) {
    const rows = [];
    for (let i = 1; i < inRange.length; i++) {
      rows.push({ day: inRange[i].day, views: Math.max(0, inRange[i].views - inRange[i - 1].views) });
    }
    return fillDays(rows, rows[0].day, rows.at(-1).day);
  }
  // Otherwise aggregate views by publish date across recent uploads in the window
  const byDay = new Map();
  for (const v of videos) {
    const d = (v.at || v.publishedAt || '').slice(0, 10);
    if (d && d >= start && d <= end) byDay.set(d, (byDay.get(d) || 0) + (Number(v.views) || 0));
  }
  const rows = [...byDay.entries()].map(([day, views]) => ({ day, views })).sort((a, b) => a.day.localeCompare(b.day));
  return rows.length >= 2 ? fillDays(rows, start, end) : [];
}

async function publicAnalytics(days, target, { mode = 'handle', authWarning = '' } = {}) {
  const rep = await channelReport(target, youtubeKey());
  const snaps = recordSnapshot(rep);
  const end = iso(Date.now());
  const start = iso(Date.now() - days * 86400000);
  const since = Date.now() - days * 86400000;
  const basic = (rep.videos || []).map((v) => ({
    id: v.id,
    title: v.title,
    at: v.publishedAt,
    views: Number(v.views) || 0,
    likes: Number(v.likes) || 0,
    comments: Number(v.comments) || 0,
    periodViews: Date.parse(v.publishedAt || 0) >= since ? Number(v.views) || 0 : 0,
  }));
  const inPeriod = basic.filter((v) => Date.parse(v.at || 0) >= since);
  const totalVideoViews = basic.reduce((s, v) => s + v.views, 0);
  const totalViews = Math.max(Number(rep.views) || 0, totalVideoViews);
  const videoCount = Math.max(Number(rep.videoCount) || 0, basic.length);
  const projections = computeChannelProjections({
    subs: rep.subscribers,
    totalViews,
    avgViews: rep.recentAvgViews,
    videos: rep.videos || [],
  });
  return {
    mode,
    ...(authWarning && { authWarning, audienceUrl: googleAudienceUrl() }),
    channel: {
      id: rep.id,
      title: rep.title,
      handle: rep.handle,
      thumbnail: rep.thumbnail,
      subscribers: rep.subscribers,
      totalViews,
      videoCount,
      recentAvgViews: rep.recentAvgViews,
    },
    publicSummary: {
      periodUploads: inPeriod.length,
      periodViews: inPeriod.reduce((s, v) => s + v.views, 0),
      periodLikes: inPeriod.reduce((s, v) => s + v.likes, 0),
      periodComments: inPeriod.reduce((s, v) => s + v.comments, 0),
    },
    projections,
    daily: buildPublicDaily(snaps, basic, start, end),
    videos: basic,
  };
}

export async function analytics(days) {
  const s = getSettings();
  const active = s.youtubeChannel;
  const fallbackTarget = active?.id || active?.handle || s.myChannel;
  if (!fallbackTarget) throw fail('Connect your YouTube channel (@handle or Google Sign-In) on the Settings page first.');

  // Quick @handle mode (never expires, zero OAuth required)
  if (!active || active.mode !== 'oauth' || !s.googleRefreshToken) {
    return publicAnalytics(days, fallbackTarget, { mode: 'handle' });
  }

  // Full Google OAuth mode — with seamless never-crash fallback if Google Testing-mode expired after 7 days!
  let videos;
  try {
    videos = await myVideos();
  } catch (e) {
    if (e.status === 401 || e.code === 'oauth_expired') {
      return publicAnalytics(days, fallbackTarget, { mode: 'oauth_expired', authWarning: e.message });
    }
    throw e;
  }

  // If myVideos itself already fell back to readOnly because token expired, serve rich public analytics cleanly
  if (videos[0]?.readOnly) {
    return publicAnalytics(days, fallbackTarget, {
      mode: 'oauth_expired',
      authWarning: `Google's 7-day Testing-mode login expired for "${active.title}". Showing live channel analytics (never expires). Click "Publish App" once in Google Cloud Audience so Google Sign-In never expires again.`,
    });
  }

  const basic = videos.map((v) => ({ id: v.id, title: v.title, at: v.publishedAt, views: v.views, likes: v.likes, comments: v.comments }));
  const end = iso(Date.now() - 86400000), start = iso(Date.now() - days * 86400000); // YouTube's numbers lag a day or more
  const period = { startDate: start, endDate: end };
  try {
    const metrics = 'views,estimatedMinutesWatched,averageViewDuration,subscribersGained,subscribersLost,likes,comments';
    const [[total = {}], byDay, top] = await Promise.all([
      report({ ...period, metrics }),
      report({ ...period, metrics: 'views', dimensions: 'day', sort: 'day' }),
      report({ ...period, metrics: 'views,estimatedMinutesWatched,averageViewPercentage', dimensions: 'video', sort: '-views', maxResults: 25 }),
    ]);
    const more = new Map(top.map((r) => [r.video, r]));
    return { mode: 'oauth', total, daily: fillDays(byDay, start, byDay.at(-1)?.day || end), videos: basic.map((v) => ({ ...v, periodViews: more.get(v.id)?.views ?? 0, watched: more.get(v.id)?.averageViewPercentage ?? null })) };
  } catch (e) {
    if (e.status === 401 || e.code === 'oauth_expired') {
      return publicAnalytics(days, fallbackTarget, { mode: 'oauth_expired', authWarning: e.message });
    }
    if (e.status === 403) return { mode: 'oauth', problem: e.message, link: e.link, videos: basic };
    throw e;
  }
}
