// Research: keywords, breakout videos/Shorts and rising channels around a topic or the user's own channel.
import { scoreKeyword, relatedKeywords } from './score.js';
import { topVideos, outliers, channelReport } from './youtube.js';
import { generate } from './ai.js';
import { getSettings, youtubeKey } from './settings.js';
import { cached } from './cache.js';

// What people type after these words: YouTube's own autocomplete (free, no key).
export const suggest = (q) => fetch(`https://suggestqueries.google.com/complete/search?${new URLSearchParams({ client: 'firefox', ds: 'yt', q })}`, { signal: AbortSignal.timeout(8000) })
  .then((r) => r.json()).then((j) => (Array.isArray(j[1]) ? j[1] : []), () => []);

// The search goes through yt-dlp (no quota); reading the videos costs about 3 units.
export function keyword(q) {
  const key = youtubeKey();
  return cached(`kw2:${q}`, async () => {
    const [videos, typed] = await Promise.all([topVideos(q, key), suggest(q)]);
    // Autocomplete first (what people really type), then the tags the top videos share.
    const seen = new Set([q]), related = [...typed.map((term) => ({ term, count: 0, suggested: true })), ...relatedKeywords(q, videos)]
      .filter((r) => { const t = r.term.toLowerCase(); return !seen.has(t) && seen.add(t); });
    return { term: q, stats: scoreKeyword(q, videos), related, videos: videos.map(({ tags, ...v }) => v) };
  });
}

// Search phrases for a typed topic, or for the user's channel when none is typed.
export function topics(q) {
  const s = getSettings(), mine = s.youtubeChannel?.id || s.myChannel;
  if (!q && !mine) throw Object.assign(new Error('Connect YouTube or set "Your channel" in Settings, or type a topic.'), { status: 400 });
  return cached(`topics:${q || mine}`, async () => {
    let input = { topic: q };
    if (!q) {
      const ch = await channelReport(mine, youtubeKey());
      input = { channel: ch.title, description: ch.description.slice(0, 500), recentVideos: ch.videos.map((v) => v.title) };
    }
    const { topics: found } = await generate('topics', input);
    const all = [...(q ? [q] : []), ...found].map((t) => t.toLowerCase().replace(/[#|]/g, '').trim());
    return { source: q || input.channel, topics: [...new Set(all)].filter(Boolean).slice(0, 5) };
  });
}

export async function keywords(list) {
  return Promise.all(list.map(async (t) => {
    const { term, stats, related } = await keyword(t.trim().toLowerCase().slice(0, 100));
    return { term, ...stats, related: related.slice(0, 5).map((r) => r.term) };
  }));
}

export function videos(q, kind, days) {
  const key = youtubeKey();
  return cached(`rv:${kind}:${days}:${q}`, async () => {
    // shortcut: "video" means YouTube's 4-20 min bucket (one search = 100 units); add a "long" search for longer videos
    const found = await outliers(q, days, key, { videoDuration: kind === 'short' ? 'short' : 'medium' });
    return found.filter((v) => kind !== 'short' || v.seconds <= 180).map(({ tags, ...v }) => v);
  });
}

// Smaller channels whose videos around this topic outgrow their subscriber count. Reuses the two video searches above.
export async function channels(q, days) {
  const by = new Map();
  for (const v of [...await videos(q, 'video', days), ...await videos(q, 'short', days)]) {
    const c = by.get(v.channelId) || { id: v.channelId, title: v.channel, thumbnail: v.channelThumb, subscribers: v.subscribers, avgViews: v.channelAvgViews, best: 0, views: 0 };
    c.best = Math.max(c.best, v.breakout);
    c.views += v.views;
    by.set(v.channelId, c);
  }
  return [...by.values()].map((c) => ({ ...c, reach: +(c.views / Math.max(1, c.subscribers)).toFixed(1) }))
    .filter((c) => c.subscribers > 0 && c.subscribers < 500000).sort((a, b) => b.reach - a.reach);
}
