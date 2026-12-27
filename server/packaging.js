// Vexel Packaging Lab: Local CV Attention Heatmap & CTR Audit, YouTube Feed Simulator peers,
// Packaging Swipe File & Title Formula Extractor, Competitor Thumbnail/Title History Spy, and Rescue Doctor.
import crypto from 'node:crypto';
import path from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { z } from 'zod';
import { DATA, readJson, writeJson } from './paths.js';
import { ask } from './ai.js';
import { scoreTitle } from './titleScore.js';
import { topVideos, outliers } from './youtube.js';
import { youtubeKey } from './settings.js';

async function fetchOembed(url) {
  const r = await fetch(`https://www.youtube.com/oembed?${new URLSearchParams({ url, format: 'json' })}`, { signal: AbortSignal.timeout(12000) });
  return r.ok ? r.json() : null;
}

const SWIPE_FILE = path.join(DATA, 'swipefile.json');
const TRACKER_FILE = path.join(DATA, 'trackers.json');
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// ---------- 1. Local CV Attention Heatmap & 6-Pillar CTR Audit ----------
function isSkin(r, g, b) {
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return r > 65 && g > 35 && b > 20 && r > g && r > b && cb >= 77 && cb <= 127 && cr >= 133 && cr <= 173;
}

function heatColor(v) {
  // Smooth attention ramp: transparent -> cyan -> emerald -> yellow -> red-orange
  const t = Math.max(0, Math.min(1, v));
  if (t < 0.22) return [0, 0, 0, 0];
  if (t < 0.48) {
    const k = (t - 0.22) / 0.26;
    return [14, Math.round(165 + 55 * k), Math.round(233 - 90 * k), Math.round(55 + 95 * k)];
  }
  if (t < 0.74) {
    const k = (t - 0.48) / 0.26;
    return [Math.round(16 + 234 * k), Math.round(220 - 20 * k), Math.round(140 - 120 * k), Math.round(150 + 55 * k)];
  }
  const k = (t - 0.74) / 0.26;
  return [255, Math.round(200 - 155 * k), Math.round(20 + 25 * k), Math.round(205 + 35 * k)];
}

export function checkTitleThumbSynergy(title = '', thumbnailText = '') {
  const tWords = String(title || '').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [];
  const bWords = String(thumbnailText || '').toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [];
  if (!bWords.length) {
    return { score: 86, overlap: 0, note: 'Clean visual-first thumbnail (zero text clutter competing with title).' };
  }
  const tSet = new Set(tWords);
  const shared = bWords.filter((w) => tSet.has(w));
  const overlap = Math.round((shared.length / Math.max(1, bWords.length)) * 100);
  const wc = String(thumbnailText).trim().split(/\s+/).filter(Boolean).length;
  let score = 96;
  const notes = [];
  if (overlap >= 65) { score -= 40; notes.push(`Thumbnail repeats ${overlap}% of title words — create curiosity gap instead of duplicating.`); }
  else if (overlap >= 35) { score -= 18; notes.push(`Moderate title/thumbnail word overlap (${overlap}%). Try a contrasting emotional hook on the thumbnail.`); }
  if (wc > 5) { score -= 24; notes.push(`Thumbnail has ${wc} words (aim for 1–4 punchy words for instant mobile readability).`); }
  else if (wc <= 4 && overlap < 35) notes.push('Strong complementary title + thumbnail pairing (low duplication, readable word count).');
  return { score: Math.max(15, Math.min(100, score)), overlap, wordCount: wc, note: notes.join(' ') };
}

export async function analyzeThumbnailBuffer(buf, { title = '', thumbnailText = '' } = {}) {
  if (!buf || !Buffer.isBuffer(buf) || buf.length < 32) throw fail('Provide a valid PNG/JPG/WebP thumbnail image.');
  const img = await loadImage(buf);
  const W = 160, H = 90;
  const c = createCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0, W, H);
  const { data } = ctx.getImageData(0, 0, W, H);

  // Per-pixel luminance, saturation, skin mask
  const lum = new Float32Array(W * H);
  const sat = new Float32Array(W * H);
  const skin = new Float32Array(W * H);
  let lumSum = 0, satSum = 0, skinPx = 0;
  for (let i = 0; i < W * H; i++) {
    const r = data[i * 4], g = data[i * 4 + 1], b = data[i * 4 + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    const s = mx > 0 ? (mx - mn) / mx : 0;
    lum[i] = l; sat[i] = s;
    lumSum += l; satSum += s;
    if (isSkin(r, g, b)) { skin[i] = 1; skinPx++; }
  }
  const meanLum = lumSum / (W * H);
  let lumVar = 0;
  for (let i = 0; i < W * H; i++) lumVar += (lum[i] - meanLum) ** 2;
  const lumStd = Math.sqrt(lumVar / (W * H));

  // Build 16x9 saliency grid
  const GW = 16, GH = 9;
  const grid = Array.from({ length: GH }, () => new Array(GW).fill(0));
  const cellW = W / GW, cellH = H / GH;
  let maxSal = 0.0001;
  for (let gy = 0; gy < GH; gy++) {
    for (let gx = 0; gx < GW; gx++) {
      let edgeSum = 0, contSum = 0, satCell = 0, skinCell = 0, count = 0;
      const x0 = Math.floor(gx * cellW), x1 = Math.min(W - 1, Math.floor((gx + 1) * cellW));
      const y0 = Math.floor(gy * cellH), y1 = Math.min(H - 1, Math.floor((gy + 1) * cellH));
      for (let y = Math.max(1, y0); y < y1; y++) {
        for (let x = Math.max(1, x0); x < x1; x++) {
          const idx = y * W + x;
          const gxSob = Math.abs(lum[idx + 1] - lum[idx - 1]);
          const gySob = Math.abs(lum[idx + W] - lum[idx - W]);
          edgeSum += Math.min(180, gxSob + gySob) / 180;
          contSum += Math.abs(lum[idx] - meanLum) / 128;
          satCell += sat[idx];
          skinCell += skin[idx];
          count++;
        }
      }
      if (!count) continue;
      // Mild rule-of-thirds + center human gaze bias
      const nx = (gx + 0.5) / GW, ny = (gy + 0.5) / GH;
      const centerBias = 1.15 - 0.35 * Math.hypot(nx - 0.5, ny - 0.46);
      const val = ((edgeSum / count) * 0.42 + (contSum / count) * 0.25 + (satCell / count) * 0.18 + (skinCell / count) * 0.65) * centerBias;
      grid[gy][gx] = val;
      if (val > maxSal) maxSal = val;
    }
  }

  // Normalize grid + locate primary focal point + check bottom-right YouTube duration badge zone
  let peakX = 0.5, peakY = 0.5, highCells = 0, brSum = 0, brCount = 0;
  for (let gy = 0; gy < GH; gy++) {
    for (let gx = 0; gx < GW; gx++) {
      const n = grid[gy][gx] / maxSal;
      grid[gy][gx] = +n.toFixed(3);
      if (n >= 0.999) { peakX = +((gx + 0.5) / GW).toFixed(2); peakY = +((gy + 0.5) / GH).toFixed(2); }
      if (n >= 0.62) highCells++;
      if (gx >= 12 && gy >= 7) { brSum += n; brCount++; }
    }
  }
  const brAvg = brCount ? brSum / brCount : 0;

  // Render smooth translucent heatmap overlay PNG (320x180)
  const hc = createCanvas(320, 180);
  const hctx = hc.getContext('2d');
  const raw = createCanvas(GW, GH);
  const rctx = raw.getContext('2d');
  const idata = rctx.createImageData(GW, GH);
  for (let gy = 0; gy < GH; gy++) {
    for (let gx = 0; gx < GW; gx++) {
      const [r, g, b, a] = heatColor(grid[gy][gx]);
      const p = (gy * GW + gx) * 4;
      idata.data[p] = r; idata.data[p + 1] = g; idata.data[p + 2] = b; idata.data[p + 3] = a;
    }
  }
  rctx.putImageData(idata, 0, 0);
  hctx.imageSmoothingEnabled = true;
  hctx.filter = 'blur(8px)';
  hctx.drawImage(raw, 0, 0, 320, 180);
  hctx.filter = 'none';
  // Mark primary gaze target
  hctx.strokeStyle = 'rgba(255,255,255,0.92)';
  hctx.lineWidth = 2.5;
  hctx.beginPath();
  hctx.arc(peakX * 320, peakY * 180, 16, 0, Math.PI * 2);
  hctx.stroke();

  // Compute 6-pillar scores
  const contrast = Math.round(Math.max(20, Math.min(100, (lumStd / 64) * 100)));
  const colorPop = Math.round(Math.max(25, Math.min(100, ((satSum / (W * H)) / 0.55) * 100)));
  const focalClarity = Math.round(
    highCells >= 4 && highCells <= 34 ? 92 - Math.abs(highCells - 16) * 1.1 : highCells > 34 ? Math.max(35, 85 - (highCells - 34) * 1.2) : 64
  );
  const safeZone = Math.round(Math.max(25, Math.min(100, 100 - Math.max(0, brAvg - 0.45) * 110)));
  const tEval = title.trim() ? scoreTitle(title) : { overall: 75, feedback: [] };
  const synergy = checkTitleThumbSynergy(title, thumbnailText);
  const overall = Math.round(contrast * 0.2 + focalClarity * 0.22 + colorPop * 0.14 + safeZone * 0.1 + tEval.overall * 0.18 + synergy.score * 0.16);
  const grade = overall >= 88 ? 'S' : overall >= 78 ? 'A' : overall >= 66 ? 'B' : overall >= 52 ? 'C' : 'D';

  const warnings = [];
  const strengths = [];
  if (contrast < 55) warnings.push('Low contrast — thumbnail may look flat at small mobile feed sizes.');
  else strengths.push(`Strong contrast pop (${contrast}/100) holds up on mobile screens.`);
  if (highCells > 36) warnings.push('Visual clutter detected — simplify to 1–3 clear elements so eyes lock in under 0.4s.');
  else strengths.push(`Focused visual hierarchy locks viewer gaze at (${Math.round(peakX * 100)}%, ${Math.round(peakY * 100)}%).`);
  if (safeZone < 65) warnings.push('High detail in bottom-right corner — YouTube\'s timestamp badge will cover it.');
  else strengths.push('Bottom-right YouTube timestamp safe zone is clean.');
  if (skinPx / (W * H) >= 0.04) strengths.push('Human face/skin focal region detected (boosts scroll-stop eye contact).');
  if (synergy.score < 70) warnings.push(synergy.note);
  else if (synergy.note) strengths.push(synergy.note);
  if (title.trim() && tEval.overall < 68) warnings.push(`Title CTR score is ${tEval.overall}/100 — tighten length to 42–62 chars and sharpen curiosity gap.`);

  return {
    overall,
    grade,
    metrics: { contrast, focalClarity, colorPop, safeZone, titleScore: tEval.overall, synergy: synergy.score },
    focalPoint: { x: peakX, y: peakY },
    faceDetected: skinPx / (W * H) >= 0.04,
    heatmap: grid,
    heatmapDataUrl: `data:image/png;base64,${hc.toBuffer('image/png').toString('base64')}`,
    warnings,
    strengths,
  };
}

export async function analyzeThumbnailInput({ imageDataUrl, imageUrl, title = '', thumbnailText = '' }) {
  let buf = null;
  if (imageDataUrl && /^data:image\/(png|jpe?g|webp);base64,/i.test(imageDataUrl)) {
    buf = Buffer.from(imageDataUrl.split(',')[1], 'base64');
  } else if (imageUrl && /^https?:\/\//i.test(imageUrl)) {
    const r = await fetch(imageUrl, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw fail(`Could not load image URL (${r.status}).`);
    buf = Buffer.from(await r.arrayBuffer());
  } else {
    throw fail('Upload an image or provide an http(s) thumbnail URL.');
  }
  return analyzeThumbnailBuffer(buf, { title, thumbnailText });
}

// ---------- 2. YouTube Feed Simulator Peers ----------
const FALLBACK_PEERS = [
  { id: 'peer1', title: 'I Tested Every Viral AI Tool for 30 Days (Brutal Truth)', channel: 'Creator Lab', views: 842000, duration: '14:22', ago: '5 days ago', outlier: 6.4, thumbnail: '' },
  { id: 'peer2', title: 'Why 99% of New Channels Fail in the First 90 Days', channel: 'Growth Signal', views: 412000, duration: '11:08', ago: '2 weeks ago', outlier: 4.1, thumbnail: '' },
  { id: 'peer3', title: 'The Hidden Algorithm Shift Nobody Is Talking About', channel: 'Metric Studio', views: 1290000, duration: '18:45', ago: '3 days ago', outlier: 11.2, thumbnail: '' },
  { id: 'peer4', title: '$0 to $10,000/mo With One Simple Content System', channel: 'Scale Craft', views: 268000, duration: '9:54', ago: '1 week ago', outlier: 3.5, thumbnail: '' },
  { id: 'peer5', title: 'Stop Making These 5 Thumbnail Mistakes Right Now', channel: 'Frame Theory', views: 530000, duration: '12:30', ago: '6 days ago', outlier: 5.2, thumbnail: '' },
];

export async function fetchFeedPeers(query = '') {
  const q = String(query || '').trim();
  if (!q) return { query: '', live: false, peers: FALLBACK_PEERS };
  try {
    const key = youtubeKey();
    const res = await outliers(q, 90, key).catch(() => null);
    const list = (Array.isArray(res) ? res : res?.videos || []).slice(0, 7);
    if (list.length >= 2) {
      return {
        query: q,
        live: true,
        peers: list.map((v) => ({
          id: v.id,
          title: v.title,
          channel: v.channel || v.channelTitle || 'Creator',
          views: v.views || 0,
          duration: v.duration || '12:04',
          ago: v.publishedAt ? new Date(v.publishedAt).toLocaleDateString() : 'recent',
          outlier: v.breakout || v.outlier || null,
          thumbnail: v.thumbnail || (v.id ? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` : ''),
        })),
      };
    }
    const sr = await topVideos(q, key).catch(() => []);
    if (sr?.length) {
      return {
        query: q,
        live: true,
        peers: sr.slice(0, 7).map((v) => ({
          id: v.id,
          title: v.title,
          channel: v.channel || v.channelTitle || 'Creator',
          views: v.views || 0,
          duration: v.duration || '10:15',
          ago: v.publishedAt ? new Date(v.publishedAt).toLocaleDateString() : 'recent',
          outlier: null,
          thumbnail: v.thumbnail || (v.id ? `https://i.ytimg.com/vi/${v.id}/hqdefault.jpg` : ''),
        })),
      };
    }
  } catch { /* fall through */ }
  return { query: q, live: false, peers: FALLBACK_PEERS };
}

// ---------- 3. Packaging Swipe File & Title Formula Extractor ----------
export function extractTitleFormula(title = '') {
  let f = String(title || '').trim();
  if (!f) return '';
  f = f.replace(/\$[\d,.]+[KMBkmb]?/g, '[$AMOUNT]');
  f = f.replace(/\b\d+\s*(hours?|days?|weeks?|months?|years?|mins?|minutes?|seconds?)\b/gi, '[NUMBER TIME]');
  f = f.replace(/\b\d{1,3}(?:,\d{3})+\b|\b\d+(?:\.\d+)?[KMB%]\b/gi, '[BIG NUMBER]');
  f = f.replace(/\b\d+\b/g, '[N]');
  f = f.replace(/\b(202[0-9])\b/g, '[YEAR]');
  return f;
}

function readSwipe() {
  const s = readJson(SWIPE_FILE, { folders: ['Thumbnail Inspo', 'Title Frameworks', 'Format Blueprints', 'Outliers'], items: [] });
  return { folders: s.folders || ['Thumbnail Inspo', 'Title Frameworks', 'Format Blueprints', 'Outliers'], items: s.items || [] };
}

export function listSwipeFile() { return readSwipe(); }

export function saveSwipeItem(body = {}) {
  const title = String(body.title || '').trim().slice(0, 140);
  if (!title) throw fail('Title is required to save to Swipe File.');
  const s = readSwipe();
  const folder = String(body.folder || 'Outliers').trim().slice(0, 40) || 'Outliers';
  if (!s.folders.includes(folder)) s.folders.push(folder);
  const item = {
    id: crypto.randomUUID(),
    at: Date.now(),
    title,
    formula: String(body.formula || extractTitleFormula(title)).slice(0, 160),
    channel: String(body.channel || '').slice(0, 80),
    url: String(body.url || '').slice(0, 300),
    thumbnail: String(body.thumbnail || '').slice(0, 500),
    views: Number(body.views) || 0,
    outlier: Number(body.outlier) || 0,
    folder,
    notes: String(body.notes || '').slice(0, 500),
  };
  s.items = [item, ...s.items.filter((x) => !(x.url && item.url && x.url === item.url))].slice(0, 300);
  writeJson(SWIPE_FILE, s);
  return { item, ...s };
}

export function deleteSwipeItem(id) {
  const s = readSwipe();
  s.items = s.items.filter((x) => x.id !== id);
  writeJson(SWIPE_FILE, s);
  return s;
}

const RemixSchema = z.object({
  formula: z.string(),
  psychology: z.string(),
  remixes: z.array(z.object({
    title: z.string(),
    thumbText: z.string(),
    visualConcept: z.string(),
  })),
});

export async function remixSwipeItem({ title, niche = 'your niche' }) {
  const cleanTitle = String(title || '').trim();
  const cleanNiche = String(niche || '').trim() || 'creator growth';
  if (!cleanTitle) throw fail('Provide an inspiration title to remix.');
  try {
    return await ask({
      role: 'copywriter',
      schema: RemixSchema,
      task: `Reverse-engineer this viral outlier title into a reusable packaging formula and generate 4 fresh high-CTR remixes adapted for the niche ${JSON.stringify(cleanNiche)}.
- formula: bracketed structural template (e.g. "I Tried [Extreme Method] for [Time] — Here's What Broke")
- psychology: 1 sharp sentence explaining WHY viewers feel compelled to click
- remixes: 4 distinct angles tailored to ${JSON.stringify(cleanNiche)}, each with title (<62 chars), thumbText (1-4 bold non-duplicate words), and visualConcept (1 concrete sentence describing the 16:9 thumbnail).`,
    }, cleanTitle, { strong: true });
  } catch {
    const formula = extractTitleFormula(cleanTitle);
    return {
      formula,
      psychology: 'Combines clear stakes with an open curiosity loop that forces viewers to see the outcome.',
      remixes: [
        { title: `I Tested the Fastest ${cleanNiche} Strategy for 30 Days`, thumbText: '30 DAYS LATER', visualConcept: 'Split before/after contrast with bold upward graph glow.' },
        { title: `Why 90% of ${cleanNiche} Advice Fails Beginners`, thumbText: 'STOP DOING THIS', visualConcept: 'Red X over common cliché with crisp highlighted alternative.' },
        { title: `The Hidden ${cleanNiche} Formula Nobody Shares`, thumbText: '10X SECRET', visualConcept: 'Close-up focal object illuminated in emerald rim light against dark carbon background.' },
      ],
    };
  }
}

// ---------- 4. Competitor Thumbnail & Title History Spy (ViewStats style) ----------
export function extractVideoId(input = '') {
  const s = String(input || '').trim();
  if (/^[\w-]{11}$/.test(s)) return s;
  const m = s.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([\w-]{11})/);
  return m ? m[1] : null;
}

async function fetchSnapshot(videoId) {
  const url = `https://www.youtube.com/watch?v=${videoId}`;
  const thumbUrl = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  const [meta, imgRes] = await Promise.all([
    fetchOembed(url).catch(() => null),
    fetch(thumbUrl, { signal: AbortSignal.timeout(12000) }).catch(() => null),
  ]);
  const title = meta?.title || `YouTube Video (${videoId})`;
  const author = meta?.author_name || 'Unknown Channel';
  let thumbHash = '';
  if (imgRes?.ok) {
    const buf = Buffer.from(await imgRes.arrayBuffer());
    thumbHash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 14);
  }
  return { at: Date.now(), title, author, thumbnailUrl: thumbUrl, thumbHash };
}

export function listTrackers() {
  return readJson(TRACKER_FILE, { tracked: [] });
}

export async function addTracker({ url }) {
  const videoId = extractVideoId(url);
  if (!videoId) throw fail('Paste a valid YouTube video URL or 11-character video ID.');
  const store = listTrackers();
  const snap = await fetchSnapshot(videoId);
  const existing = store.tracked.find((x) => x.videoId === videoId);
  if (existing) return store;
  store.tracked.unshift({
    id: crypto.randomUUID(),
    videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    author: snap.author,
    currentTitle: snap.title,
    currentThumbHash: snap.thumbHash,
    thumbnailUrl: snap.thumbnailUrl,
    lastChecked: snap.at,
    changesCount: 0,
    history: [{ at: snap.at, event: 'initial', title: snap.title, thumbHash: snap.thumbHash }],
  });
  store.tracked = store.tracked.slice(0, 60);
  writeJson(TRACKER_FILE, store);
  return store;
}

export async function checkTrackers() {
  const store = listTrackers();
  const detected = [];
  for (const item of store.tracked) {
    try {
      const snap = await fetchSnapshot(item.videoId);
      const titleChanged = snap.title && snap.title !== item.currentTitle;
      const thumbChanged = snap.thumbHash && item.currentThumbHash && snap.thumbHash !== item.currentThumbHash;
      item.lastChecked = snap.at;
      if (titleChanged || thumbChanged) {
        const event = titleChanged && thumbChanged ? 'title+thumbnail' : titleChanged ? 'title' : 'thumbnail';
        item.history.unshift({ at: snap.at, event, title: snap.title, prevTitle: item.currentTitle, thumbHash: snap.thumbHash });
        item.history = item.history.slice(0, 25);
        item.currentTitle = snap.title;
        item.currentThumbHash = snap.thumbHash || item.currentThumbHash;
        item.changesCount = (item.changesCount || 0) + 1;
        detected.push({ videoId: item.videoId, event, title: snap.title });
      }
    } catch { /* skip transient fetch errors */ }
  }
  writeJson(TRACKER_FILE, store);
  return { ...store, detected };
}

export function removeTracker(id) {
  const store = listTrackers();
  store.tracked = store.tracked.filter((x) => x.id !== id);
  writeJson(TRACKER_FILE, store);
  return store;
}

// ---------- 5. Pre-Flight Launch Score & "Rescue Flopped Video" Doctor ----------
const RescueSchema = z.object({
  bottleneck: z.enum(['Packaging (CTR)', '0-30s Hook', 'Retention Pacing', 'Topic Demand']),
  diagnosis: z.string(),
  preflightScore: z.number(),
  pivots: z.array(z.object({
    angle: z.string(),
    newTitle: z.string(),
    thumbText: z.string(),
    thumbConcept: z.string(),
    newHook: z.string(),
    whyItWins: z.string(),
  })),
});

export async function rescueVideo({ title = '', views = 0, avgViews = 0, niche = '', thumbnailText = '', hook = '', duration = '' }) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) throw fail('Enter the video title to diagnose or run Pre-Flight Check.');
  const tScore = scoreTitle(cleanTitle);
  const syn = checkTitleThumbSynergy(cleanTitle, thumbnailText);
  try {
    const r = await ask({
      role: 'strategist',
      schema: RescueSchema,
      task: `Act as Vexel Rescue Doctor & Pre-Flight Launch Auditor.
Evaluate this video's packaging, hook, and performance vs channel average.
- bottleneck: pinpoint the #1 limiting factor ("Packaging (CTR)", "0-30s Hook", "Retention Pacing", or "Topic Demand").
- diagnosis: 2 razor-sharp sentences explaining exactly why clicks or retention are leaking.
- preflightScore: honest 0-100 launch readiness score.
- pivots: 3 radically better competing packaging & hook pivots, each with:
  - angle (e.g. "Contrarian Warning", "High-Stakes Experiment", "Curiosity Reveal")
  - newTitle (<62 chars, punchy, honest)
  - thumbText (1-4 bold words that do NOT repeat the title)
  - thumbConcept (concrete visual scene)
  - newHook (exact 0-5s opening spoken line)
  - whyItWins (1 crisp sentence)`,
    }, { title: cleanTitle, titleRuleScore: tScore.overall, synergyScore: syn.score, views, avgViews, niche, thumbnailText, hook, duration }, { strong: true });
    return {
      ...r,
      preflightScore: Math.max(0, Math.min(100, Math.round(r.preflightScore || tScore.overall))),
      titleRuleScore: tScore.overall,
      synergyScore: syn.score,
    };
  } catch {
    const baseScore = Math.round(tScore.overall * 0.55 + syn.score * 0.45);
    return {
      bottleneck: tScore.overall < 68 ? 'Packaging (CTR)' : '0-30s Hook',
      diagnosis: `Rule audit scores Title at ${tScore.overall}/100 and Title-Thumbnail synergy at ${syn.score}/100. Sharpen the curiosity gap and eliminate text duplication to unlock higher CTR.`,
      preflightScore: baseScore,
      titleRuleScore: tScore.overall,
      synergyScore: syn.score,
      pivots: [
        {
          angle: 'Contrarian Shock',
          newTitle: `Stop Believing This Myth About ${cleanTitle.slice(0, 28)}`,
          thumbText: 'BIGGEST LIE',
          thumbConcept: 'Bold high-contrast split showing the common mistake crossed out in crimson vs the winning result glowing emerald.',
          newHook: 'Everyone gets this completely backwards — and it costs them 80% of their results.',
          whyItWins: 'Creates immediate cognitive dissonance that forces clicks from viewers invested in the topic.',
        },
        {
          angle: 'Stakes-First Experiment',
          newTitle: `I Tested ${cleanTitle.slice(0, 34)} So You Don't Have To`,
          thumbText: 'REAL PROOF',
          thumbConcept: 'Close-up reaction next to a single dramatic proof visual with clean dark background.',
          newHook: 'I spent the last 14 days testing every version of this, and only one actually worked.',
          whyItWins: 'Transfers proof-of-work curiosity directly onto the viewer with concrete stakes.',
        },
        {
          angle: 'Curiosity Reveal',
          newTitle: `What Actually Happens When You Try ${cleanTitle.slice(0, 25)}`,
          thumbText: 'WAIT FOR IT',
          thumbConcept: 'Minimal 2-element composition with dramatic arrow/highlight pointing at an unexpected detail.',
          newHook: 'Watch closely at the 10-second mark — this single detail changed everything.',
          whyItWins: 'Plants an open loop in both the title and the first 3 seconds.',
        },
      ],
    };
  }
}
