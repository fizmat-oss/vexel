// Vexel Growth Intelligence: Outlier Tiers (ViralMint/1of10), NexLev Faceless Niche RPM Explorer,
// ViewStats Channel Projections & Milestones, and Morning Creator Brief ("Daily Pulse").
import { rankBreakouts } from '../shared/performance.js';
import { z } from 'zod';
import { ask } from './ai.js';
import { outliers, topVideos } from './youtube.js';
import { youtubeKey } from './settings.js';
import * as results from './results.js';
import * as autopost from './autopost.js';
import * as shorts from './shorts.js';
import * as packaging from './packaging.js';

// ---------- 1. ViralMint / 1of10 Outlier Multiplier Tiers ----------
export function outlierTier(mult = 0) {
  const m = Number(mult) || 0;
  if (m >= 20) return { tier: 'monster', label: `${m.toFixed(1)}× Monster`, min: 20, color: '#f43f5e' };
  if (m >= 10) return { tier: 'breakout', label: `${m.toFixed(1)}× Breakout`, min: 10, color: '#f59e0b' };
  if (m >= 5) return { tier: 'strong', label: `${m.toFixed(1)}× Strong`, min: 5, color: '#00d084' };
  if (m >= 3) return { tier: 'outlier', label: `${m.toFixed(1)}× Outlier`, min: 3, color: '#22d3ee' };
  return { tier: 'normal', label: `${m.toFixed(1)}×`, min: 0, color: '#8499aa' };
}

// ---------- 2. NexLev-Style High-RPM Faceless Niches Database ----------
const RAW_NICHES = [
  { id: 'ai-automation', name: 'AI Tools & Workflow Automation', category: 'Tech & AI', rpm: [14, 28], shortsRpm: [0.09, 0.22], demand: 95, competition: 66, difficulty: 'Medium', query: 'ai automation workflow tutorial', formats: ['Screen-recorded tool breakdowns', 'Before/After workflow demos', 'AI stack comparisons'] },
  { id: 'personal-finance', name: 'Personal Finance & Investing Breakdowns', category: 'Finance & Business', rpm: [16, 34], shortsRpm: [0.10, 0.24], demand: 92, competition: 76, difficulty: 'Medium', query: 'personal finance investing mistakes', formats: ['Animated chart explainers', 'Wealth-building case studies', 'Salary/budget teardowns'] },
  { id: 'business-case-studies', name: 'Business Collapses & Brand Case Studies', category: 'Finance & Business', rpm: [12, 24], shortsRpm: [0.08, 0.18], demand: 90, competition: 62, difficulty: 'Medium', query: 'how company went bankrupt documentary', formats: ['3D/collage brand documentaries', 'Rise & fall timelines', 'Hidden monopoly stories'] },
  { id: 'saas-micro-startups', name: 'Indie SaaS & Solopreneur Teardowns', category: 'Finance & Business', rpm: [18, 36], shortsRpm: [0.11, 0.25], demand: 82, competition: 48, difficulty: 'Low', query: 'solo developer saas revenue story', formats: ['Revenue story breakdowns', 'Product launch post-mortems', 'Niche software audits'] },
  { id: 'cybersecurity-stories', name: 'Cybersecurity, Hacks & Dark Web Forensics', category: 'Tech & AI', rpm: [10, 20], shortsRpm: [0.07, 0.16], demand: 88, competition: 52, difficulty: 'Medium', query: 'biggest cyber hack explained documentary', formats: ['Forensic timeline docs', 'Social engineering stories', 'Zero-day explainers'] },
  { id: 'aviation-engineering', name: 'Aviation Disasters & Mega-Engineering', category: 'Documentary & Mystery', rpm: [9, 18], shortsRpm: [0.06, 0.14], demand: 89, competition: 54, difficulty: 'High', query: 'engineering failure disaster explained', formats: ['3D cutaway reconstructions', 'Black-box incident timelines', 'How mega-structures work'] },
  { id: 'stoicism-psychology', name: 'Dark Psychology & Behavioral Science', category: 'Self-Improvement', rpm: [7, 15], shortsRpm: [0.06, 0.14], demand: 91, competition: 64, difficulty: 'Low', query: 'psychology manipulation tactics explained', formats: ['Minimalist motion essays', 'Movie-scene behavioral studies', 'Daily cognitive biases'] },
  { id: 'true-crime-3d', name: '3D True Crime & Cold Case Investigations', category: 'Documentary & Mystery', rpm: [8, 16], shortsRpm: [0.06, 0.15], demand: 94, competition: 68, difficulty: 'High', query: 'unsolved mystery investigation documentary', formats: ['3D map crime reconstructions', 'Interrogation body-language analysis', 'Disappearance timelines'] },
  { id: 'ancient-history', name: 'Forgotten History & Deep-Time Empires', category: 'History & Science', rpm: [7, 14], shortsRpm: [0.05, 0.13], demand: 87, competition: 55, difficulty: 'Low', query: 'day in the life ancient history documentary', formats: ['"A Day in the Life of…" POV', 'Map animation battle chronicles', 'Hidden historical biographies'] },
  { id: 'space-cosmos', name: 'Deep Space, Astrophysics & Future Earth', category: 'History & Science', rpm: [8, 16], shortsRpm: [0.06, 0.14], demand: 90, competition: 58, difficulty: 'Medium', query: 'terrifying space discovery james webb', formats: ['NASA/ESA visual essays', 'Hypothetical cosmic scenarios', 'Scale comparisons'] },
  { id: 'geopolitics-maps', name: 'Geopolitics & Animated Map Explainers', category: 'Documentary & Mystery', rpm: [10, 19], shortsRpm: [0.07, 0.15], demand: 89, competition: 56, difficulty: 'Medium', query: 'why geography explains geopolitics map', formats: ['Animated border & trade maps', 'Resource chokepoints', 'Economic corridor explainers'] },
  { id: 'health-longevity', name: 'Evidence-Based Longevity & Sleep Science', category: 'Self-Improvement', rpm: [11, 22], shortsRpm: [0.08, 0.18], demand: 86, competition: 60, difficulty: 'Low', query: 'sleep neuroscience protocol explained', formats: ['Visual protocol breakdowns', 'Myth-busting study summaries', '30-day self-experiment logs'] },
  { id: 'real-estate-urbanism', name: 'Urban Design, Architecture & Mega-Cities', category: 'Documentary & Mystery', rpm: [10, 21], shortsRpm: [0.07, 0.16], demand: 84, competition: 46, difficulty: 'Medium', query: 'why cities are designed urban planning', formats: ['Before/after transit maps', 'Failed futuristic city audits', 'Housing market explainers'] },
  { id: 'car-mechanics-ev', name: 'EV Tech, Automotive Engineering & Reliability', category: 'Tech & AI', rpm: [9, 18], shortsRpm: [0.06, 0.14], demand: 85, competition: 59, difficulty: 'Medium', query: 'most reliable engines mechanic explains', formats: ['Engine teardown lists', 'EV battery longevity data', 'Hidden car design flaws'] },
  { id: 'reddit-text-drama', name: 'Faceless Reddit Stories & Text Dramas', category: 'Gaming & Pop Culture', rpm: [3, 7], shortsRpm: [0.04, 0.10], demand: 96, competition: 78, difficulty: 'Low', query: 'reddit revenge story minecraft parkour', formats: ['Dual-voice Reddit stories + physics loops', 'Fake iMessage/WhatsApp plot twists', 'Cliffhanger Part 1–3 series'] },
  { id: 'gaming-lore-essays', name: 'Gaming Lore, Icebergs & Speedrun History', category: 'Gaming & Pop Culture', rpm: [4, 9], shortsRpm: [0.04, 0.11], demand: 93, competition: 72, difficulty: 'Medium', query: 'video game iceberg explained speedrun history', formats: ['Multi-tier Iceberg deep dives', 'World-record progression docs', 'Hidden Easter egg mysteries'] },
  { id: 'luxury-watches-design', name: 'Industrial Design, Luxury Goods & Craftsmanship', category: 'Finance & Business', rpm: [11, 23], shortsRpm: [0.07, 0.17], demand: 79, competition: 42, difficulty: 'Medium', query: 'why luxury watches cost so much', formats: ['Price-breakdown teardowns', 'Design heritage documentaries', 'Counterfeit vs authentic tests'] },
  { id: 'ai-news-briefs', name: 'Daily AI & Silicon Valley News Briefings', category: 'Tech & AI', rpm: [13, 25], shortsRpm: [0.09, 0.20], demand: 94, competition: 69, difficulty: 'Low', query: 'new ai model release news explained', formats: ['60s daily news alerts', 'Live benchmark showdowns', 'Weekend roundup deep dives'] },
];

export function listNiches() {
  return RAW_NICHES.map((n) => {
    const avgRpm = +(((n.rpm[0] + n.rpm[1]) / 2)).toFixed(1);
    const opportunity = Math.round(Math.min(99, Math.max(25, (avgRpm * 1.45) + (n.demand * 0.48) + ((100 - n.competition) * 0.45) - 18)));
    return { ...n, avgRpm, opportunity };
  }).sort((a, b) => b.opportunity - a.opportunity);
}

export async function scanNicheBreakouts(query = '') {
  const q = String(query || '').trim();
  if (!q) throw Object.assign(new Error('Provide a niche search phrase to scan.'), { status: 400 });
  const key = youtubeKey();
  let res = await outliers(q, 90, key).catch(() => []);
  const raw = [...(Array.isArray(res) ? res : res?.videos || [])];
  if (raw.length < 4) {
    const extra = await topVideos(q, key).catch(() => []);
    const seen = new Set(raw.map((v) => v.id));
    for (const v of extra) {
      if (!seen.has(v.id)) {
        seen.add(v.id);
        raw.push({ ...v, breakout: +(v.views / Math.max(1, v.channelAvgViews || v.views)).toFixed(1) });
      }
    }
  }
  const videos = rankBreakouts(raw.map((v) => {
    const subs = Number(v.subscribers ?? v.subs ?? v.channelSubs ?? 0);
    return {
      ...v,
      url: v.url || (v.id ? `https://www.youtube.com/watch?v=${v.id}` : ''),
      thumbnail: v.thumbnail || (v.id ? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` : ''),
      subscribers: subs,
      tier: outlierTier(v.breakout || 0),
      isMicro: subs > 0 && subs < 150000,
    };
  }));
  const microBreakouts = videos.filter((v) => (v.breakout || 0) >= 3 && v.isMicro);
  const avgBreakout = videos.length ? +(videos.reduce((s, v) => s + (v.breakout || 0), 0) / videos.length).toFixed(1) : 0;
  return { query: q, count: videos.length, microCount: microBreakouts.length, avgBreakout, videos: videos.slice(0, 18) };
}

const SubNicheSchema = z.object({
  subNiches: z.array(z.object({
    name: z.string(),
    estRpm: z.string(),
    whyLowCompetition: z.string(),
    format: z.string(),
    starterTitles: z.array(z.string()),
  })),
});

export async function findSubNiches({ niche = '', goal = 'high RPM faceless' }) {
  const clean = String(niche || '').trim();
  if (!clean) throw Object.assign(new Error('Enter a broad niche to mine blue-ocean sub-niches.'), { status: 400 });
  try {
    return await ask({
      role: 'strategist',
      schema: SubNicheSchema,
      task: `Act as a NexLev / YouTube business strategist. Break the broad niche ${JSON.stringify(clean)} into 5 untapped, blue-ocean sub-niches optimized for ${JSON.stringify(goal)}.
For each sub-niche return:
- name: crisp sub-niche positioning name
- estRpm: realistic USD long-form RPM range (e.g. "$14–$24")
- whyLowCompetition: 1 concrete sentence on why incumbents ignore this angle
- format: repeatable faceless/hybrid production format
- starterTitles: 3 high-CTR (<62 chars) launch video titles.`,
    }, clean, { strong: true });
  } catch {
    return {
      subNiches: [
        { name: `${clean} Forensic Failures`, estRpm: '$11–$19', whyLowCompetition: 'Most creators only cover hype; post-mortems attract high-intent curiosity.', format: 'Animated timeline + visual breakdown', starterTitles: [`Why 90% of ${clean} Projects Quietly Fail`, `The $10M ${clean} Mistake Nobody Saw Coming`, `Inside the Biggest ${clean} Collapse`] },
        { name: `${clean} Data & Teardowns`, estRpm: '$14–$24', whyLowCompetition: 'High-signal original numbers beat generic opinion commentary.', format: 'Screen/chart motion essays', starterTitles: [`I Analyzed 100 ${clean} Winners — Here Is the Pattern`, `The Real Numbers Behind ${clean} in 2026`, `Why Small ${clean} Players Beat Giants`] },
        { name: `Beginner-to-Pro ${clean} Case Studies`, estRpm: '$10–$18', whyLowCompetition: 'Specific real-world journeys outperform abstract how-to lists.', format: 'Narrated documentary shorts + long-form', starterTitles: [`How One Tiny Shift Transformed This ${clean} Channel`, `30 Days Testing the Hardest ${clean} Method`, `What Nobody Tells You Before Starting ${clean}`] },
      ],
    };
  }
}

// ---------- 3. ViewStats-Style Channel Projections, Milestones & Est. Revenue ----------
const SUB_MILESTONES = [1000, 5000, 10000, 25000, 50000, 100000, 250000, 500000, 1000000, 2500000, 5000000, 10000000, 25000000, 50000000, 100000000, 250000000, 500000000];
const VIEW_MILESTONES = [10000, 50000, 100000, 500000, 1000000, 5000000, 10000000, 50000000, 100000000, 500000000, 1000000000, 5000000000, 10000000000];

function nextMilestone(current, list) {
  const found = list.find((m) => m > current);
  if (found) return found;
  const pow = 10 ** Math.floor(Math.log10(Math.max(10, current)));
  return Math.ceil((current + 1) / pow) * pow;
}

export function computeChannelProjections({ subs = 0, totalViews = 0, videos = [], avgViews = 0 } = {}) {
  const s = Math.max(0, Number(subs) || 0);
  const tv = Math.max(0, Number(totalViews) || 0);
  const list = Array.isArray(videos) ? videos : [];

  // Separate Shorts (<=65s) vs Long-form (>65s)
  let shortViews = 0, longViews = 0, shortCount = 0, longCount = 0;
  const now = Date.now();
  let views30d = 0, spanDays = 30;

  if (list.length) {
    const times = list.map((v) => new Date(v.publishedAt || now).getTime()).filter((t) => Number.isFinite(t));
    const oldest = times.length ? Math.min(...times) : now - 30 * 86400000;
    spanDays = Math.max(7, Math.min(180, Math.round((now - oldest) / 86400000)));
    let recentTotal = 0;
    for (const v of list) {
      const vw = Number(v.views) || 0;
      recentTotal += vw;
      const dur = Number(v.durationSeconds ?? v.seconds ?? 0);
      if (dur > 0 && dur <= 65) { shortViews += vw; shortCount++; }
      else { longViews += vw; longCount++; }
    }
    views30d = Math.round((recentTotal / spanDays) * 30);
  } else {
    views30d = Math.round(Math.max(avgViews * 8, tv * 0.04));
    longViews = views30d;
  }

  const totalSampleViews = Math.max(1, shortViews + longViews);
  const shortsPct = Math.round((shortViews / totalSampleViews) * 100);
  const longsPct = 100 - shortsPct;

  // Blended RPM estimate (Long-form $2.50–$9.00 baseline; Shorts $0.05–$0.16)
  const lowMonthly = Math.round(((views30d * (longsPct / 100)) / 1000) * 2.5 + ((views30d * (shortsPct / 100)) / 1000) * 0.05);
  const highMonthly = Math.round(((views30d * (longsPct / 100)) / 1000) * 9.5 + ((views30d * (shortsPct / 100)) / 1000) * 0.18);

  const dailyViews = Math.max(1, Math.round(views30d / 30));
  // Realistic subscriber conversion (~0.6%–1.1% of views, bounded by current channel ratio)
  const ratio = tv > 0 && s > 0 ? Math.min(0.025, Math.max(0.002, s / tv)) : 0.007;
  const dailySubs = Math.max(1, Math.round(dailyViews * ratio));

  const intervals = [
    { label: '30 Days', days: 30 },
    { label: '90 Days', days: 90 },
    { label: '6 Months', days: 180 },
    { label: '1 Year', days: 365 },
    { label: '2 Years', days: 730 },
  ].map((it) => {
    // Mild compounding momentum factor for longer horizons
    const compound = 1 + (it.days / 365) * 0.08;
    return {
      label: it.label,
      days: it.days,
      projectedSubs: Math.round(s + dailySubs * it.days * compound),
      projectedViews: Math.round(tv + dailyViews * it.days * compound),
    };
  });

  const nextSub = nextMilestone(s, SUB_MILESTONES);
  const nextView = nextMilestone(tv, VIEW_MILESTONES);
  const daysToSub = Math.max(1, Math.ceil((nextSub - s) / dailySubs));
  const daysToView = Math.max(1, Math.ceil((nextView - tv) / dailyViews));

  const latest = list[0] || null;
  const spotlight = latest ? {
    title: latest.title,
    views: latest.views || 0,
    vsAvg: latest.vsRecentAvg || (avgViews > 0 ? +((latest.views || 0) / avgViews).toFixed(1) : 1),
    tier: outlierTier(latest.vsRecentAvg || (avgViews > 0 ? (latest.views || 0) / avgViews : 1)),
    publishedAt: latest.publishedAt,
  } : null;

  return {
    views30d,
    dailyViews,
    dailySubs,
    longsPct,
    shortsPct,
    longCount,
    shortCount,
    estMonthlyRev: [lowMonthly, Math.max(lowMonthly + 1, highMonthly)],
    estYearlyRev: [lowMonthly * 12, Math.max(lowMonthly + 1, highMonthly) * 12],
    milestones: {
      nextSubs: nextSub,
      daysToSubs: daysToSub,
      nextViews: nextView,
      daysToViews: daysToView,
    },
    projections: intervals,
    spotlight,
  };
}

// ---------- 4. Morning Creator Brief ("Daily Pulse") ----------
export function buildDailyPulse() {
  const posts = autopost.posts();
  const list = shorts.list();
  const recap = results.recap(posts, list);
  const trackers = packaging.listTrackers().tracked || [];
  const swipe = packaging.listSwipeFile().items || [];
  const topNiches = listNiches().slice(0, 3);
  const swaps = trackers.reduce((sum, t) => sum + (t.changesCount || 0), 0);
  const scheduled = posts.filter((p) => p.status === 'scheduled').length;
  const pendingReview = posts.filter((p) => p.status === 'review').length;

  const focusAction = pendingReview > 0
    ? { label: `Review ${pendingReview} post(s) waiting for approval`, href: '#/autopost' }
    : scheduled < 3
      ? { label: 'Build a 3-clip batch or Viral Format to extend your posting runway', href: '#/formats' }
      : swipe.length === 0
        ? { label: 'Bookmark 3 breakout outliers into your Packaging Swipe File', href: '#/outliers' }
        : { label: 'Run a Packaging Feed Simulator & Heatmap audit before your next upload', href: '#/packaging' };

  return {
    generatedAt: Date.now(),
    views24h: recap.views || 0,
    viewsBefore: recap.before || 0,
    streakDays: recap.streak || 0,
    bestVideo: recap.best || null,
    scheduledCount: scheduled,
    pendingReview,
    swipeCount: swipe.length,
    trackedVideos: trackers.length,
    detectedSwaps: swaps,
    topOpportunities: topNiches.map((n) => ({ id: n.id, name: n.name, rpm: `$${n.rpm[0]}–$${n.rpm[1]}`, opportunity: n.opportunity, query: n.query })),
    focusAction,
  };
}
