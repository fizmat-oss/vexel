// Live Streamer Tracker (Twitch, YouTube, Kick):
// 60-second live status poller, anonymous Twitch IRC chat density telemetry,
// segmented live recording (yt-dlp + FFmpeg -f segment), auto webcam frame extraction for Blur Editor,
// per-streamer 3-stage pipeline switches (Record -> Edit -> Publish), global Stop-All kill switch,
// and 4-Axis Moment Scoring Table dashboard.
import crypto from 'node:crypto';
import { MAX_CLIP, MIN_CLIP } from '../shared/clipLength.js';
import fs from 'node:fs';
import path from 'node:path';
import tls from 'node:tls';
import { spawn } from 'node:child_process';
import { run } from './ffmpeg.js';
import * as shorts from './shorts.js';
import * as autopost from './autopost.js';
import * as pc from './peakcut.js';
import * as blur from './blur.js';
import * as uq from './uniqualize.js';
import { setActiveRecordingDirs } from './cleanup.js';
import * as winnerLoop from './winnerLoop.js';
import { DATA, readJson, writeJson } from './paths.js';

const FILE = path.join(DATA, 'streamers.json');
const REC_ROOT = path.join(DATA, 'streamers-recordings');
fs.mkdirSync(REC_ROOT, { recursive: true });

const fail = (message, status = 400) => Object.assign(new Error(message), { status });

const PLATFORMS = ['twitch', 'youtube', 'kick'];

// Parses a Twitch, YouTube, or Kick URL or bare handle into normalized streamer identity.
export function parseStreamerInput(raw, platformHint = '') {
  const s = String(raw || '').trim();
  if (!s) throw fail('Enter a Twitch, YouTube, or Kick channel URL or handle.');
  if (/^https?:\/\//i.test(s)) {
    let u;
    try { u = new URL(s); } catch { throw fail('Invalid channel URL.'); }
    const host = u.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    const segs = u.pathname.split('/').filter(Boolean);
    if (host === 'twitch.tv' && segs[0]) {
      const handle = segs[0].toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (!handle) throw fail('Invalid Twitch handle.');
      return { platform: 'twitch', handle, url: `https://www.twitch.tv/${handle}`, blurTarget: `streamer_twitch_${handle}` };
    }
    if (host === 'kick.com' && segs[0]) {
      const handle = segs[0].toLowerCase().replace(/[^a-z0-9_-]/g, '');
      if (!handle) throw fail('Invalid Kick handle.');
      return { platform: 'kick', handle, url: `https://kick.com/${handle}`, blurTarget: `streamer_kick_${handle}` };
    }
    if (host === 'youtube.com' || host === 'youtu.be') {
      let handle = segs[0] || '';
      let url = '';
      if (handle.startsWith('@')) {
        handle = handle.slice(1).replace(/[^a-zA-Z0-9_.-]/g, '');
        url = `https://www.youtube.com/@${handle}/live`;
      } else if (handle === 'channel' && segs[1]) {
        handle = segs[1].replace(/[^a-zA-Z0-9_-]/g, '');
        url = `https://www.youtube.com/channel/${handle}/live`;
      } else if ((handle === 'c' || handle === 'user') && segs[1]) {
        handle = segs[1].replace(/[^a-zA-Z0-9_.-]/g, '');
        url = `https://www.youtube.com/@${handle}/live`;
      } else {
        throw fail('Paste a YouTube @handle or /channel/ link.');
      }
      return { platform: 'youtube', handle: handle.toLowerCase(), url, blurTarget: `streamer_youtube_${handle.toLowerCase()}` };
    }
    throw fail('Supported live platforms: Twitch (twitch.tv), YouTube (youtube.com), and Kick (kick.com).');
  }

  const platform = PLATFORMS.includes(platformHint) ? platformHint : 'twitch';
  const clean = s.replace(/^@/, '').trim().toLowerCase().replace(/[^a-z0-9_.-]/g, '');
  if (!clean) throw fail('Enter a valid handle.');
  const url = platform === 'twitch'
    ? `https://www.twitch.tv/${clean}`
    : platform === 'kick'
      ? `https://kick.com/${clean}`
      : `https://www.youtube.com/@${clean}/live`;
  return { platform, handle: clean, url, blurTarget: `streamer_${platform}_${clean}` };
}

function readStore() {
  const d = readJson(FILE, {});
  return {
    globalStop: !!d?.globalStop,
    items: Array.isArray(d?.items) ? d.items : [],
  };
}

function saveStore(st) {
  writeJson(FILE, st);
  return st;
}

const cleanTargets = (raw = {}) => ({
  yt: Array.isArray(raw.yt) ? [...new Set(raw.yt.map(String))].slice(0, 20) : [],
  tt: raw.tt && typeof raw.tt === 'object' ? raw.tt : {},
  ig: Array.isArray(raw.ig) ? [...new Set(raw.ig.map(String))].slice(0, 20) : [],
  ext: Array.isArray(raw.ext)
    ? raw.ext.map((x) => String(x).trim()).filter(Boolean).slice(0, 10)
    : String(raw.ext || '').split(/[,\n]/).map((x) => x.trim()).filter(Boolean).slice(0, 10),
  extAuto: raw.extAuto === true,
});

const localMidnight = (now = Date.now()) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return +d; };

// Computes how many more clips a tracked streamer should record/cut/dispatch right now.
// Keeps a rolling buffer of ready posts so the channel never runs dry AND never piles up dozens of videos early.
export function streamerBudget(s, auto = null, allPosts = autopost.posts(), allJobs = shorts.list(), now = Date.now()) {
  const dailyCap = auto?.dailyCap !== undefined ? Math.max(0, Math.round(+auto.dailyCap) || 0)
    : (s?.dailyCap !== undefined ? Math.max(0, Math.round(+s.dailyCap) || 0) : 6);
  const bufferLimit = auto?.bufferLimit !== undefined ? Math.max(0, Math.round(+auto.bufferLimit) || 0)
    : (s?.bufferLimit !== undefined ? Math.max(0, Math.round(+s.bufferLimit) || 0) : 9);
  const autoId = auto?.id || s?.autoId || '';
  const mine = allPosts.filter((p) => ((autoId && p.autoId === autoId) || (s?.id && p.streamerId === s.id)) && autopost.sameAccounts(auto || s, p));
  const queued = mine.filter((p) => ['writing', 'review', 'scheduled', 'handoff'].includes(p.status)).length;
  const startOfDay = localMidnight(now);
  const madeToday = mine.filter((p) => (p.createdAt || 0) >= startOfDay && ['writing', 'review', 'scheduled', 'handoff', 'posted'].includes(p.status)).length;
  const inFlightJobs = allJobs.filter((j) => j.streamerId === s?.id && !['done', 'error'].includes(j.status)).length;
  const roomInBuffer = bufferLimit > 0 ? Math.max(0, bufferLimit - queued) : Infinity;
  const roomToday = dailyCap > 0 ? Math.max(0, dailyCap - madeToday) : Infinity;
  const remaining = Math.min(roomInBuffer, roomToday);
  const shouldRecord = remaining > 0
    && (bufferLimit <= 0 || queued + inFlightJobs < bufferLimit)
    && (dailyCap <= 0 || madeToday + inFlightJobs < dailyCap);
  let reason = '';
  if (!shouldRecord) {
    if (bufferLimit > 0 && queued >= bufferLimit) reason = `Buffer full (${queued}/${bufferLimit} waiting)`;
    else if (dailyCap > 0 && madeToday >= dailyCap) reason = `Daily target reached (${madeToday}/${dailyCap} today)`;
    else reason = `Finishing ${inFlightJobs} clip job${inFlightJobs === 1 ? '' : 's'} in progress`;
  }
  return { queued, madeToday, inFlightJobs, dailyCap, bufferLimit, remaining: Number.isFinite(remaining) ? remaining : 999, shouldRecord, reason };
}

export function list() {
  const st = readStore();
  const allAutos = autopost.automations();
  const allPosts = autopost.posts();
  const allJobs = shorts.list();
  return st.items.map((s) => {
    const auto = (s.autoId && allAutos.find((a) => a.id === s.autoId))
      || allAutos.find((a) => a.source === 'streamers' && (a.streamers || []).some((k) => k.toLowerCase() === `${s.platform}:${s.handle}`.toLowerCase()))
      || null;
    return {
      ...s,
      recording: activeRecorders.has(s.id),
      blurZonesCount: blur.zonesForTarget(s.blurTarget).length,
      hasBlurFrame: blur.get(s.blurTarget).hasFrame,
      budget: streamerBudget(s, auto, allPosts, allJobs),
    };
  });
}

export function get(id) {
  const st = readStore();
  const s = st.items.find((x) => x.id === id);
  if (!s) throw fail('Streamer not found.', 404);
  return s;
}

export function addOrUpdate(body = {}) {
  const st = readStore();
  const existing = body.id ? st.items.find((x) => x.id === body.id) : null;
  const parsed = body.input || body.url || body.handle
    ? parseStreamerInput(body.input || body.url || body.handle, body.platform)
    : existing
      ? { platform: existing.platform, handle: existing.handle, url: existing.url, blurTarget: existing.blurTarget }
      : null;
  if (!parsed) throw fail('Enter a Twitch, YouTube, or Kick URL or handle.');

  if (!existing && st.items.some((x) => x.platform === parsed.platform && x.handle === parsed.handle)) {
    throw fail(`${parsed.handle} on ${parsed.platform} is already being tracked.`);
  }

  const presetId = body.uqPreset !== undefined
    ? (body.uqPreset && uq.getPreset(body.uqPreset) ? body.uqPreset : '')
    : (existing?.uqPreset ?? 'classic');
  const segMin = [5, 10, 15].includes(+body.segmentMinutes) ? +body.segmentMinutes : (existing?.segmentMinutes || 10);
  const minScore = Number.isFinite(+body.minScore) ? Math.max(0, Math.min(100, Math.round(+body.minScore))) : (existing?.minScore ?? 65);
  const maxClips = Number.isFinite(+body.maxClipsPerSegment) ? Math.max(1, Math.min(10, Math.round(+body.maxClipsPerSegment))) : (existing?.maxClipsPerSegment ?? 3);
  const dailyCap = body.dailyCap !== undefined && Number.isFinite(+body.dailyCap) ? Math.max(0, Math.min(30, Math.round(+body.dailyCap))) : (existing?.dailyCap ?? 6);
  const bufferLimit = body.bufferLimit !== undefined && Number.isFinite(+body.bufferLimit) ? Math.max(0, Math.min(50, Math.round(+body.bufferLimit))) : (existing?.bufferLimit ?? 9);

  const minLen = Number.isFinite(+body.minLen) ? Math.max(MIN_CLIP, Math.min(MAX_CLIP - MIN_CLIP, Math.round(+body.minLen))) : (existing?.minLen ?? 20);
  const maxLen = Number.isFinite(+body.maxLen) ? Math.max(minLen + MIN_CLIP, Math.min(MAX_CLIP, Math.round(+body.maxLen))) : (existing?.maxLen ?? 60);
  const banner = body.banner !== undefined ? String(body.banner || '').trim().slice(0, 60) : (existing?.banner || '');
  const autoId = body.autoId !== undefined ? String(body.autoId || '').trim().slice(0, 60) : (existing?.autoId || '');
  const hasTargets = body.targets !== undefined || ['yt', 'tt', 'ig', 'ext', 'extAuto'].some((k) => body[k] !== undefined);

  const item = {
    ...(existing || {
      id: `str_${crypto.randomBytes(5).toString('hex')}`,
      createdAt: Date.now(),
      live: false,
      title: '',
      game: '',
      viewers: 0,
      lastChecked: 0,
      lastLiveAt: 0,
      segmentsCount: 0,
      handledJobs: [],
      lastError: '',
    }),
    ...parsed,
    name: String(body.name || existing?.name || parsed.handle).trim().slice(0, 60) || parsed.handle,
    recordOn: typeof body.recordOn === 'boolean' ? body.recordOn : (existing ? existing.recordOn : true),
    editOn: typeof body.editOn === 'boolean' ? body.editOn : (existing ? existing.editOn : true),
    publishOn: typeof body.publishOn === 'boolean' ? body.publishOn : (existing ? existing.publishOn : false),
    uqPreset: presetId,
    segmentMinutes: segMin,
    minScore,
    maxClipsPerSegment: maxClips,
    dailyCap,
    bufferLimit,
    vodFallback: typeof body.vodFallback === 'boolean' ? body.vodFallback : (existing?.vodFallback ?? false),
    lastVodAt: existing?.lastVodAt || 0,
    usedVods: existing?.usedVods || [],
    minLen,
    maxLen,
    banner,
    autoId,
    prompt: body.prompt !== undefined ? String(body.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 300) : (existing?.prompt || ''),
    language: body.language !== undefined ? (/^[a-z]{2}$/.test(body.language || '') ? body.language : '') : (existing?.language || ''),
    ...(hasTargets ? cleanTargets(body.targets || body) : { yt: existing?.yt || [], tt: existing?.tt || {}, ig: existing?.ig || [], ext: existing?.ext || [], extAuto: !!existing?.extAuto }),
  };

  if (existing) st.items = st.items.map((x) => (x.id === existing.id ? item : x));
  else st.items.unshift(item);
  saveStore(st);

  if (item.autoId && (body.dailyCap !== undefined || body.bufferLimit !== undefined || body.minScore !== undefined || body.vodFallback !== undefined)) {
    const patch = {};
    if (body.dailyCap !== undefined) patch.dailyCap = item.dailyCap;
    if (body.bufferLimit !== undefined) patch.bufferLimit = item.bufferLimit;
    if (body.minScore !== undefined) patch.minScore = item.minScore;
    if (body.vodFallback !== undefined) patch.vodFallback = item.vodFallback;
    try { autopost.patchAuto(item.autoId, patch); } catch { /* ignore */ }
  }

  if (!item.recordOn && activeRecorders.has(item.id)) stopRecorder(item.id);
  return { ...item, recording: activeRecorders.has(item.id) };
}

// Keeps streamer tracker entries synchronized whenever their linked 'streamers' automation is saved/edited.
export function syncFromAutomation(auto) {
  if (!auto || auto.source !== 'streamers') return [];
  const entries = (auto.streamers || []).map((raw) => {
    const m = /^(twitch|kick|youtube):(.+)$/i.exec(String(raw || '').trim());
    try {
      return m ? parseStreamerInput(m[2], m[1].toLowerCase()) : parseStreamerInput(raw, 'twitch');
    } catch { return null; }
  }).filter(Boolean);
  const existing = readStore().items;
  const synced = [];
  for (const parsed of entries) {
    const hit = existing.find((x) => x.platform === parsed.platform && x.handle === parsed.handle);
    const saved = addOrUpdate({
      ...(hit ? { id: hit.id } : { input: parsed.url, platform: parsed.platform }),
      autoId: auto.id,
      ext: auto.ext || hit?.ext || [],
      extAuto: !!auto.extAuto,
      yt: auto.yt || hit?.yt || [],
      tt: auto.tt || hit?.tt || {},
      ig: auto.ig || hit?.ig || [],
      minScore: auto.minScore,
      maxClipsPerSegment: auto.max,
      dailyCap: auto.dailyCap,
      bufferLimit: auto.bufferLimit,
      vodFallback: !!auto.vodFallback,
      minLen: auto.make?.minLen,
      maxLen: auto.make?.maxLen,
      banner: auto.make?.banner || '',
      uqPreset: auto.make?.uqPreset ?? hit?.uqPreset ?? 'classic',
      language: auto.make?.language ?? hit?.language ?? '',
      prompt: auto.make?.prompt ?? hit?.prompt ?? '',
      publishOn: hit ? hit.publishOn : true,
    });
    synced.push(saved);
  }
  return synced;
}

export function setStages({ id, recordOn, editOn, publishOn }) {
  const st = readStore();
  const item = st.items.find((x) => x.id === id);
  if (!item) throw fail('Streamer not found.', 404);
  if (typeof recordOn === 'boolean') item.recordOn = recordOn;
  if (typeof editOn === 'boolean') item.editOn = editOn;
  if (typeof publishOn === 'boolean') item.publishOn = publishOn;
  saveStore(st);
  if (!item.recordOn && activeRecorders.has(id)) stopRecorder(id);
  if (item.recordOn && item.live && !st.globalStop && !activeRecorders.has(id)) {
    startRecorder(item).catch((e) => patchItem(id, { lastError: e.message }));
  }
  return { ...item, recording: activeRecorders.has(id) };
}

export function remove(id) {
  stopRecorder(id);
  const st = readStore();
  st.items = st.items.filter((x) => x.id !== id);
  saveStore(st);
  return { ok: true };
}

function patchItem(id, patch) {
  const st = readStore();
  const idx = st.items.findIndex((x) => x.id === id);
  if (idx < 0) return null;
  st.items[idx] = { ...st.items[idx], ...patch };
  saveStore(st);
  return st.items[idx];
}

// ---------- Anonymous Twitch IRC Chat Density Capture ----------
const activeChats = new Map(); // id -> { sock, counts: number[], startMs, close() }

function startTwitchChat(id, handle) {
  stopTwitchChat(id);
  const counts = [];
  const startMs = Date.now();
  let closed = false;
  try {
    const sock = tls.connect({ host: 'irc.chat.twitch.tv', port: 6697, servername: 'irc.chat.twitch.tv' }, () => {
      const nick = `justinfan${10000 + crypto.randomInt(89999)}`;
      sock.write(`NICK ${nick}\r\nJOIN #${handle.toLowerCase()}\r\n`);
    });
    let buf = '';
    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      const lines = buf.split('\r\n');
      buf = lines.pop() || '';
      for (const ln of lines) {
        if (ln.startsWith('PING')) { try { sock.write(ln.replace('PING', 'PONG') + '\r\n'); } catch { /* ignore */ } }
        else if (ln.includes(' PRIVMSG ')) {
          const sec = Math.max(0, Math.floor((Date.now() - startMs) / 1000));
          while (counts.length <= sec) counts.push(0);
          counts[sec]++;
        }
      }
    });
    sock.on('error', () => { /* optional telemetry */ });
    const close = () => {
      if (closed) return;
      closed = true;
      try { sock.destroy(); } catch { /* ignore */ }
    };
    activeChats.set(id, { sock, counts, startMs, close });
  } catch { /* ignore */ }
}

function sliceChatDensity(id, segIndex, segSeconds) {
  const c = activeChats.get(id);
  if (!c) return [];
  const a = segIndex * segSeconds;
  const b = a + segSeconds;
  return c.counts.slice(a, b);
}

function stopTwitchChat(id) {
  const c = activeChats.get(id);
  if (c) { c.close(); activeChats.delete(id); }
}

// ---------- Segmented Live Recorder ----------
const activeRecorders = new Map(); // id -> { proc, dir, segSeconds, seen: Set, timer, facecamDone: boolean, stop() }
setActiveRecordingDirs(() => new Set([...activeRecorders.values()].map((r) => r.dir)));

async function processFinishedSegment(streamerId, segFile, segIdx, segSeconds, state) {
  const s = readStore().items.find((x) => x.id === streamerId);
  if (!s) return;
  try {
    const stat = fs.statSync(segFile);
    if (stat.size < 250000) return; // skip empty / broken fragments
  } catch { return; }

  // Extract webcam frame on first completed segment so Blur Editor works immediately!
  if (!state.facecamDone) {
    state.facecamDone = true;
    try {
      const m = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:format=duration', '-of', 'json', segFile]);
      const j = JSON.parse(m);
      const v = j.streams?.[0];
      if (v) {
        const tmpDir = path.dirname(segFile);
        const link = path.join(tmpDir, 'source');
        try { fs.copyFileSync(segFile, link); } catch { /* ignore */ }
        const fc = await pc.detectFacecam(tmpDir, { width: v.width, height: v.height, duration: +j.format?.duration || 60 }).catch(() => null);
        try { fs.rmSync(link, { force: true }); } catch { /* ignore */ }
        await blur.extractWebcamFrame(s.blurTarget, segFile, fc).catch(() => {});
      }
    } catch { /* non-fatal */ }
  }

  patchItem(streamerId, { segmentsCount: (s.segmentsCount || 0) + 1 });

  // Stage 2: Edit (dispatch segment to Shorts pipeline with linked automation's settings + Uniqualize preset + Blur zones + Chat density)
  if (!s.editOn || readStore().globalStop) return;
  const auto = s.autoId ? autopost.automations().find((a) => a.id === s.autoId) : null;
  if (auto && !auto.on) return;
  const budget = streamerBudget(s, auto);
  if (!budget.shouldRecord) {
    if (activeRecorders.has(streamerId)) stopRecorder(streamerId);
    return;
  }
  const m = auto?.make || {};
  const wantClips = Math.max(1, Math.min(auto?.max || s.maxClipsPerSegment || 3, budget.remaining));
  const chatDensity = sliceChatDensity(streamerId, segIdx, segSeconds);
  const p = new URLSearchParams({
    name: `${s.name} LIVE #${segIdx + 1}${s.title ? ` — ${s.title.slice(0, 40)}` : ''}`,
    count: String(wantClips),
    minLen: String(m.minLen || s.minLen || 20),
    maxLen: String(m.maxLen || s.maxLen || 60),
    format: m.format || 'gameplay',
    hook: m.hook || 'all',
    language: m.language ?? s.language ?? '',
    project: auto?.name || s.name,
    prompt: winnerLoop.mergeWinnerPrompt(m.prompt ?? s.prompt ?? '', autopost.posts(), auto?.id || '', auto?.winnerLoop !== false),
    uqPreset: m.uqPreset ?? s.uqPreset ?? '',
    ...(m.banner || s.banner ? { banner: m.banner || s.banner } : {}),
    ...(m.hookStyle ? { hookStyle: m.hookStyle } : {}),
    ...(m.under ? { under: JSON.stringify(m.under) } : {}),
    ...(m.style ? { style: JSON.stringify(m.style) } : {}),
    ...(m.fx ? { fx: JSON.stringify(m.fx) } : {}),
  });
  shorts.createFromFile(p, segFile, {
    streamerId: s.id,
    ...(auto ? { autoId: auto.id, automation: auto.name } : {}),
    blurTarget: s.blurTarget,
    liveSource: true,
    chatDensity,
  });
  // createFromFile copies segFile into shorts/<job>/source synchronously, so drop the raw recording immediately to save disk space.
  try { fs.rmSync(segFile, { force: true }); } catch { /* ignore */ }
}

async function startRecorder(streamer) {
  if (activeRecorders.has(streamer.id)) return;
  const st = readStore();
  if (st.globalStop || !streamer.recordOn) return;
  const auto = streamer.autoId ? autopost.automations().find((a) => a.id === streamer.autoId) : null;
  if (auto && !auto.on) return;
  if (!streamerBudget(streamer, auto).shouldRecord) return;

  // Resolve live HLS stream URL via yt-dlp
  let streamUrl = '';
  try {
    const out = await run('yt-dlp', ['--ignore-config', '--no-playlist', '--quiet', '--no-warnings', '-g', '-f', 'best[height<=1080]/best', '--', streamer.url]);
    streamUrl = out.trim().split('\n')[0]?.trim() || '';
  } catch (e) {
    patchItem(streamer.id, { lastError: `Stream URL failed: ${e.message}` });
    return;
  }
  if (!streamUrl) return;

  const sessionDir = path.join(REC_ROOT, `${streamer.id}-${Date.now().toString(36)}`);
  fs.mkdirSync(sessionDir, { recursive: true });
  const segSeconds = (streamer.segmentMinutes || 10) * 60;
  const pattern = path.join(sessionDir, 'seg-%03d.mp4');

  const proc = spawn('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5',
    '-i', streamUrl,
    '-c', 'copy',
    '-f', 'segment', '-segment_time', String(segSeconds), '-reset_timestamps', '1',
    // Fragmented: a recording that is killed (Windows has no soft stop) can still be read up to that moment.
    '-segment_format', 'mp4', '-segment_format_options', 'movflags=+frag_keyframe+empty_moov+default_base_moof:flush_packets=1',
    pattern,
  ], { windowsHide: true });

  if (streamer.platform === 'twitch') startTwitchChat(streamer.id, streamer.handle);

  const state = {
    proc,
    dir: sessionDir,
    segSeconds,
    seen: new Set(),
    facecamDone: false,
    timer: null,
    stop: () => {
      if (state.timer) clearInterval(state.timer);
      stopTwitchChat(streamer.id);
      try { proc.kill('SIGTERM'); } catch { /* ignore */ }
      activeRecorders.delete(streamer.id);
    },
  };

  const scanSegments = (finalPass = false) => {
    try {
      const files = fs.readdirSync(sessionDir).filter((f) => /^seg-\d+\.mp4$/.test(f)).sort();
      // Every segment except the currently-writing last one is finalized (on finalPass, include last too)
      const ready = finalPass ? files : files.slice(0, -1);
      for (const f of ready) {
        if (state.seen.has(f)) continue;
        state.seen.add(f);
        const idx = parseInt(f.slice(4, 7), 10) || 0;
        processFinishedSegment(streamer.id, path.join(sessionDir, f), idx, segSeconds, state).catch(() => {});
      }
    } catch { /* ignore */ }
  };

  state.timer = setInterval(() => scanSegments(false), 10000);
  state.timer.unref();

  proc.on('close', () => {
    if (state.timer) clearInterval(state.timer);
    scanSegments(true);
    stopTwitchChat(streamer.id);
    activeRecorders.delete(streamer.id);
  });
  proc.on('error', (e) => {
    patchItem(streamer.id, { lastError: e.message });
    state.stop();
  });

  activeRecorders.set(streamer.id, state);
  patchItem(streamer.id, { lastError: '' });
}

export function stopRecorder(id) {
  const rec = activeRecorders.get(id);
  if (rec) rec.stop();
}

export function stopAll(on = true) {
  const st = readStore();
  st.globalStop = !!on;
  saveStore(st);
  if (st.globalStop) {
    for (const id of [...activeRecorders.keys()]) stopRecorder(id);
  }
  return { globalStop: st.globalStop };
}

// Offline VOD fallback: if a streamer is offline and their buffer hits 0, pull 1 recent archived VOD so the channel never misses a day.
async function maybeRunVodFallback(s, auto, budget) {
  const on = auto ? !!auto.vodFallback : !!s.vodFallback;
  if (!on || readStore().globalStop || (auto && !auto.on)) return false;
  if (!s.editOn || budget.queued > 0 || !budget.shouldRecord || budget.remaining <= 0) return false;
  if (Date.now() - (s.lastVodAt || 0) < 18 * 3600000) return false;
  const vodListUrl = s.platform === 'twitch'
    ? `https://www.twitch.tv/${s.handle}/videos?filter=archives`
    : s.platform === 'youtube'
      ? `https://www.youtube.com/@${s.handle}/streams`
      : '';
  if (!vodListUrl) return false;
  patchItem(s.id, { lastVodAt: Date.now() });
  try {
    const out = await run('yt-dlp', ['--ignore-config', '--no-warnings', '--flat-playlist', '--playlist-end', '5', '-J', vodListUrl]);
    const entries = (JSON.parse(out).entries || []).filter((e) => e && e.id && e.live_status !== 'is_live');
    const used = new Set(s.usedVods || []);
    const pick = entries.find((e) => !used.has(String(e.id)));
    if (!pick) return false;
    const url = pick.webpage_url || pick.url || (s.platform === 'twitch' ? `https://www.twitch.tv/videos/${pick.id}` : `https://www.youtube.com/watch?v=${pick.id}`);
    patchItem(s.id, { usedVods: [...used, String(pick.id)].slice(-60) });
    const m = auto?.make || {};
    const wantClips = Math.max(1, Math.min(auto?.max || s.maxClipsPerSegment || 3, budget.remaining));
    const p = new URLSearchParams({
      url,
      name: `${s.name} VOD — ${String(pick.title || pick.id).slice(0, 60)}`,
      count: String(wantClips),
      minLen: String(m.minLen || s.minLen || 20),
      maxLen: String(m.maxLen || s.maxLen || 60),
      format: m.format || 'gameplay',
      hook: m.hook || 'all',
      language: m.language ?? s.language ?? '',
      project: auto?.name || s.name,
      prompt: m.prompt ?? s.prompt ?? '',
      uqPreset: m.uqPreset ?? s.uqPreset ?? '',
      ...(m.banner || s.banner ? { banner: m.banner || s.banner } : {}),
      ...(m.style ? { style: JSON.stringify(m.style) } : {}),
      ...(m.fx ? { fx: JSON.stringify(m.fx) } : {}),
    });
    shorts.createFromLink(p, {
      streamerId: s.id,
      ...(auto ? { autoId: auto.id, automation: auto.name } : {}),
      blurTarget: s.blurTarget,
      vodFallback: true,
    });
    return true;
  } catch {
    return false;
  }
}

// ---------- Live Status Polling (60s loop) & Stage 3 Auto-Publish ----------
export async function checkLive(id) {
  const item = get(id);
  try {
    const out = await run('yt-dlp', [
      '--ignore-config', '--no-playlist', '--dump-single-json', '--no-download', '--quiet', '--no-warnings', '--', item.url,
    ]);
    const info = JSON.parse(out.trim().split('\n').at(-1) || '{}');
    const live = info.is_live === true || info.live_status === 'is_live';
    const patch = {
      live,
      title: String(info.title || info.fulltitle || '').slice(0, 140),
      game: String((Array.isArray(info.categories) ? info.categories[0] : info.category) || '').slice(0, 60),
      viewers: Number(info.concurrent_view_count || 0) || 0,
      lastChecked: Date.now(),
      ...(live ? { lastLiveAt: Date.now(), lastError: '' } : {}),
    };
    const updated = patchItem(id, patch);
    const auto = updated.autoId ? autopost.automations().find((a) => a.id === updated.autoId) : null;
    const budget = streamerBudget(updated, auto);
    if (live && updated.recordOn && !readStore().globalStop && (!auto || auto.on) && budget.shouldRecord && !activeRecorders.has(id)) {
      startRecorder(updated).catch(() => {});
    } else if ((!live || !budget.shouldRecord || (auto && !auto.on)) && activeRecorders.has(id)) {
      stopRecorder(id);
    }
    if (!live) maybeRunVodFallback(updated, auto, budget).catch(() => {});
    return { ...updated, recording: activeRecorders.has(id), budget };
  } catch (e) {
    // yt-dlp exits non-zero when a streamer is offline — treat cleanly as offline!
    const msg = String(e.message || '');
    const isOfflineMsg = /offline|not currently live|live event will begin|no video formats|is not live/i.test(msg);
    const updated = patchItem(id, {
      live: false,
      viewers: 0,
      lastChecked: Date.now(),
      lastError: isOfflineMsg ? '' : msg.slice(0, 200),
    });
    if (activeRecorders.has(id)) stopRecorder(id);
    const auto = updated.autoId ? autopost.automations().find((a) => a.id === updated.autoId) : null;
    maybeRunVodFallback(updated, auto, streamerBudget(updated, auto)).catch(() => {});
    return { ...updated, recording: false };
  }
}

// Stage 3: Auto-queue finished clips from live streamer jobs when publishOn is enabled.
function dispatchReadyStreamerClips() {
  const st = readStore();
  if (st.globalStop) return;
  const jobs = shorts.list().filter((j) => j.streamerId && j.status === 'done');
  const allAutos = autopost.automations();
  for (const s of st.items) {
    if (!s.publishOn) continue;
    const auto = (s.autoId && allAutos.find((a) => a.id === s.autoId))
      || allAutos.find((a) => a.source === 'streamers' && (a.streamers || []).some((k) => k.toLowerCase() === `${s.platform}:${s.handle}`.toLowerCase()));
    if (auto && !auto.on) continue;
    const yt = auto ? (auto.yt || []) : (s.yt || []);
    const tt = auto ? (auto.tt || {}) : (s.tt || {});
    const ig = auto ? (auto.ig || []) : (s.ig || []);
    const ext = auto ? (auto.ext || []) : (s.ext || []);
    const extAuto = auto ? !!auto.extAuto : !!s.extAuto;
    const hasTarget = yt.length + Object.keys(tt).length + ext.length + ig.length > 0;
    if (!hasTarget) continue;
    const minScore = auto ? (auto.minScore ?? 0) : (s.minScore || 0);
    const maxClips = auto ? (auto.max || 3) : (s.maxClipsPerSegment || 3);
    const handled = new Set(s.handledJobs || []);
    let budget = streamerBudget(s, auto);
    if (budget.remaining <= 0) {
      if (activeRecorders.has(s.id)) stopRecorder(s.id);
      continue;
    }
    let left = budget.remaining;
    for (const j of jobs) {
      if (j.streamerId !== s.id || handled.has(j.id)) continue;
      if (left <= 0) break;
      handled.add(j.id);
      patchItem(s.id, { handledJobs: [...handled].slice(-200) });
      const picked = j.clips
        .map((c, ci) => ({ c, ci }))
        .filter(({ c }) => c.version && (c.score || 0) >= minScore)
        .sort((x, y) => (y.c.score || 0) - (x.c.score || 0))
        .slice(0, Math.min(maxClips, left));
      left -= picked.length;
      for (const { ci } of picked) {
        autopost.fromClip(
          { job: j.id, clip: ci },
          {
            automation: auto ? auto.name : `Live: ${s.name}`,
            ...(auto ? { autoId: auto.id } : {}),
            streamerId: s.id,
            livePriority: !auto || !!auto.asap,
            yt,
            tt,
            ig,
            ext,
            extAuto,
            privacy: auto?.privacy || 'public',
            kids: !!auto?.kids,
          },
          auto ? (p) => autopost.plan(auto, p) : undefined,
        ).catch(() => {});
      }
      if (left <= 0 && activeRecorders.has(s.id)) stopRecorder(s.id);
    }
  }
}

let pollTimer = null;
let polling = false;
export function startPoller() {
  if (pollTimer || process.env.NODE_TEST_CONTEXT) return;
  pollTimer = setInterval(async () => {
    dispatchReadyStreamerClips();
    if (polling) return;
    const st = readStore();
    if (st.globalStop || !st.items.length) return;
    polling = true;
    try {
      for (const s of st.items) {
        await checkLive(s.id).catch(() => {});
      }
    } finally {
      polling = false;
    }
  }, 60000);
  pollTimer.unref();
}

// ---------- Overview KPIs + Sortable 4-Axis Moment Scoring Table ----------
export function dashboard() {
  const st = readStore();
  const streamers = list();
  const jobs = shorts.list();
  const posts = autopost.posts();
  const now = Date.now();
  const dayAgo = now - 86400000;

  const moments = [];
  for (const j of jobs) {
    if (j.made || !j.clips?.length) continue;
    j.clips.forEach((c, i) => {
      if (!c.version) return;
      moments.push({
        id: `${j.id}:${i}`,
        jobId: j.id,
        clipIndex: i,
        sourceName: j.name,
        streamerId: j.streamerId || '',
        liveSource: !!j.liveSource,
        title: c.title || 'Clip',
        hook: c.hook || '',
        reason: c.reason || '',
        category: c.category || 'other',
        score: c.score || 0,
        chatScore: c.chatScore ?? c.score ?? 50,
        emotionScore: c.emotionScore ?? Math.min(100, Math.round(40 + (c.signals?.loud || 0) * 18)),
        thoughtScore: c.thoughtScore ?? c.score ?? 55,
        silenceScore: c.silenceScore ?? 75,
        profanity: c.profanity || { found: false, count: 0, words: [] },
        adult18: c.adult18 || { found: false, words: [] },
        duration: Math.round((c.end || 0) - (c.start || 0)),
        createdAt: j.createdAt || 0,
        videoUrl: `/api/shorts/file?id=${j.id}&clip=${i}&v=${c.version}`,
      });
    });
  }

  const clipsToday = moments.filter((m) => m.createdAt >= dayAgo).length;
  const queued = posts.filter((p) => ['writing', 'review', 'scheduled', 'handoff', 'posting'].includes(p.status)).length;
  const published24h = posts.filter((p) => p.status === 'posted' && (p.postedAt || 0) >= dayAgo).length;
  const problems = posts.filter((p) => p.status === 'error' || (p.problems?.length > 0 && p.status !== 'posted')).length
    + streamers.filter((s) => !!s.lastError).length;

  return {
    globalStop: st.globalStop,
    kpis: {
      liveNow: streamers.filter((s) => s.live).length,
      recordingNow: streamers.filter((s) => s.recording).length,
      clipsToday,
      queued,
      published24h,
      problems,
    },
    streamers,
    moments: moments.sort((a, b) => b.createdAt - a.createdAt || b.score - a.score).slice(0, 120),
  };
}

export async function publishMoment({ jobId, clipIndex, yt = [], tt = {}, ig = [], ext = [], extAuto = false }) {
  return autopost.fromClip(
    { job: jobId, clip: clipIndex },
    { livePriority: true, yt, tt, ig, ext, extAuto, privacy: 'public' },
  );
}
