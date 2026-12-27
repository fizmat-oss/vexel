// Winner Hook Feedback Loop:
// Reads real view counts from results.js, finds each channel's breakout winners (above channel median),
// extracts their opening spoken hooks, titles, and ideal length, and builds a compact prompt boost for future clips.
import * as results from './results.js';

const median = (arr) => {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

const cleanSnippet = (s, max = 90) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);

export function analyzeWinners(allPosts = [], autoId = '', { minViews = 100, limit = 5, rows = null } = {}) {
  const reportRows = rows || results.report(allPosts).rows || [];
  const postById = new Map(allPosts.map((p) => [p.id, p]));
  // Merge rows by post id (in case a post went to multiple platforms)
  const merged = new Map();
  for (const r of reportRows) {
    const p = postById.get(r.id);
    if (!p) continue;
    if (autoId && p.autoId !== autoId) continue;
    const views = Number(r.views) || 0;
    if (views < minViews) continue;
    const prev = merged.get(r.id);
    merged.set(r.id, {
      id: r.id,
      views: (prev?.views || 0) + views,
      title: cleanSnippet(p.title || r.title || '', 70),
      seconds: Math.round(Number(p.seconds) || 0),
      hookOpening: cleanSnippet(p.text || p.caption || '', 110),
    });
  }
  const items = [...merged.values()].sort((a, b) => b.views - a.views);
  if (items.length < 3) {
    return { ready: false, count: items.length, medianViews: 0, avgWinnerViews: 0, bestLengthSec: 0, topVideos: items, promptHint: '' };
  }
  const medianViews = Math.round(median(items.map((x) => x.views)));
  const above = items.filter((x) => x.views >= medianViews);
  const topVideos = (above.length >= 2 ? above : items).slice(0, limit);
  const avgWinnerViews = Math.round(topVideos.reduce((s, x) => s + x.views, 0) / topVideos.length);
  const lens = topVideos.map((x) => x.seconds).filter((n) => n >= 10 && n <= 180);
  const bestLengthSec = lens.length ? Math.round(median(lens)) : 0;

  const examples = topVideos
    .slice(0, 3)
    .map((v) => `"${v.title}"${v.hookOpening ? ` (hook: "${cleanSnippet(v.hookOpening, 60)}")` : ''}`)
    .join('; ');
  const lenText = bestLengthSec ? `, sweet-spot ~${bestLengthSec}s` : '';
  const promptHint = cleanSnippet(
    `Channel winners (avg ${avgWinnerViews.toLocaleString()} views${lenText}): ${examples}. Favor similar high-retention opening hooks and pacing.`,
    260,
  );
  return { ready: true, count: items.length, medianViews, avgWinnerViews, bestLengthSec, topVideos, promptHint };
}

export function mergeWinnerPrompt(basePrompt, allPosts, autoId, enabled = true) {
  const base = String(basePrompt || '').trim();
  if (!enabled || !autoId) return base;
  try {
    const { promptHint } = analyzeWinners(allPosts, autoId);
    if (!promptHint) return base;
    return [base, promptHint].filter(Boolean).join(' | ').slice(0, 480);
  } catch {
    return base;
  }
}
