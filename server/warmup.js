// Multi-phase account warm-up schedules, randomized daytime publishing slots,
// live-clip priority bumping, 15-minute pre-dispatch lock window, 30-day calendar forecast,
// Content Runway Forecast, and Global Autopilot Master Switch.
import fs from 'node:fs';
import path from 'node:path';
import { DATA, readJson, writeJson } from './paths.js';

const FILE = process.env.CLIPNAUT_WARMUP || path.join(DATA, 'warmup.json');
const DAY = 86400000;
export const LOCK_WINDOW_MS = 15 * 60000;

export const WARMUP_PRESETS = {
  new_account: {
    id: 'new_account',
    name: 'New Account Safe (Recommended)',
    desc: 'Gradual 14-day ramp to protect fresh TikTok, Reels & Shorts accounts from shadowbans.',
    windowStart: '10:00',
    windowEnd: '21:30',
    minGapMin: 60,
    jitterMin: 25,
    phases: [
      { days: 3, perDay: 1 },
      { days: 4, perDay: 2 },
      { days: 7, perDay: 4 },
      { days: 0, perDay: 6 },
    ],
  },
  standard: {
    id: 'standard',
    name: 'Standard Ramp',
    desc: 'Moderate 5-day warm-up for warmed accounts.',
    windowStart: '09:00',
    windowEnd: '22:00',
    minGapMin: 45,
    jitterMin: 20,
    phases: [
      { days: 2, perDay: 2 },
      { days: 3, perDay: 4 },
      { days: 0, perDay: 6 },
    ],
  },
  full_speed: {
    id: 'full_speed',
    name: 'Full Speed',
    desc: 'Established channels posting up to 8 clips per day across daytime hours.',
    windowStart: '09:00',
    windowEnd: '23:00',
    minGapMin: 40,
    jitterMin: 20,
    phases: [{ days: 0, perDay: 8 }],
  },
};

function readStore() {
  const d = readJson(FILE, {});
  return {
    autopilotOn: d?.autopilotOn !== false, // default ON so existing automations work unchanged
    schedules: d?.schedules && typeof d.schedules === 'object' ? d.schedules : {},
  };
}

function saveStore(st) {
  writeJson(FILE, st);
  return st;
}

const cleanClock = (v, d) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(v || '')) ? String(v) : d);
const clockMin = (hhmm) => {
  const [h, m] = String(hhmm || '09:00').split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

export function cleanSchedule(raw = {}) {
  const base = WARMUP_PRESETS[raw.preset] || WARMUP_PRESETS.new_account;
  const phasesRaw = Array.isArray(raw.phases) && raw.phases.length ? raw.phases : base.phases;
  const phases = phasesRaw.slice(0, 8).map((ph, idx, arr) => ({
    days: idx === arr.length - 1 ? 0 : Math.max(1, Math.min(90, Math.round(+ph.days) || 3)),
    perDay: Math.max(1, Math.min(24, Math.round(+ph.perDay) || 2)),
  }));
  const windowStart = cleanClock(raw.windowStart, base.windowStart);
  const windowEnd = cleanClock(raw.windowEnd, base.windowEnd);
  return {
    enabled: raw.enabled !== false,
    preset: Object.hasOwn(WARMUP_PRESETS, raw.preset) ? raw.preset : 'custom',
    startedAt: Number.isFinite(+raw.startedAt) && +raw.startedAt > 0 ? +raw.startedAt : Date.now(),
    windowStart,
    windowEnd: clockMin(windowEnd) > clockMin(windowStart) + 60 ? windowEnd : '22:00',
    minGapMin: Math.max(15, Math.min(240, Math.round(+raw.minGapMin) || base.minGapMin)),
    jitterMin: Math.max(0, Math.min(90, Math.round(raw.jitterMin ?? base.jitterMin))),
    phases,
  };
}

export function isAutopilotOn() {
  return readStore().autopilotOn;
}

export function setAutopilot(on) {
  const st = readStore();
  st.autopilotOn = !!on;
  saveStore(st);
  return { autopilotOn: st.autopilotOn };
}

export function listSchedules() {
  const st = readStore();
  return { autopilotOn: st.autopilotOn, schedules: st.schedules, presets: Object.values(WARMUP_PRESETS) };
}

export function getSchedule(accountKey) {
  const k = String(accountKey || '').trim().slice(0, 80);
  if (!k) return null;
  return readStore().schedules[k] || null;
}

export function saveSchedule(accountKey, raw) {
  const k = String(accountKey || '').trim().replace(/[^a-zA-Z0-9_@.:-]/g, '').slice(0, 80);
  if (!k) throw Object.assign(new Error('Account key is required.'), { status: 400 });
  const st = readStore();
  st.schedules[k] = cleanSchedule(raw);
  saveStore(st);
  return { accountKey: k, schedule: st.schedules[k] };
}

export function deleteSchedule(accountKey) {
  const st = readStore();
  delete st.schedules[accountKey];
  saveStore(st);
  return { ok: true };
}

// Which warm-up phase applies on `dayMs` relative to schedule.startedAt.
export function quotaForDay(schedule, dayMs = Date.now()) {
  if (!schedule || !schedule.phases?.length) return { perDay: 2, phaseIndex: 0, dayNumber: 1, isNewAccount: false };
  const startDay = new Date(schedule.startedAt || dayMs); startDay.setHours(0, 0, 0, 0);
  const curDay = new Date(dayMs); curDay.setHours(0, 0, 0, 0);
  const dayNumber = Math.max(1, Math.floor((+curDay - +startDay) / DAY) + 1);
  let acc = 0;
  for (let i = 0; i < schedule.phases.length; i++) {
    const ph = schedule.phases[i];
    if (!ph.days || dayNumber <= acc + ph.days) {
      return { perDay: ph.perDay, phaseIndex: i, dayNumber, isNewAccount: dayNumber <= 7 && ph.perDay <= 3 };
    }
    acc += ph.days;
  }
  const last = schedule.phases.at(-1);
  return { perDay: last.perDay, phaseIndex: schedule.phases.length - 1, dayNumber, isNewAccount: false };
}

// Deterministic hash PRNG so randomized daytime slots stay stable across refreshes for a given account+day.
function seededRng(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => {
    h |= 0; h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Generates `count` randomized daytime timestamps within [windowStart, windowEnd] obeying minGapMin.
export function generateDaySlots(schedule, dayStartMs, count, seedKey = 'default') {
  const n = Math.max(0, Math.min(24, Math.round(count)));
  if (!n) return [];
  const startM = clockMin(schedule.windowStart || '09:00');
  const endM = Math.max(startM + 60, clockMin(schedule.windowEnd || '22:00'));
  const span = endM - startM;
  const minGap = Math.min(schedule.minGapMin || 45, Math.floor(span / Math.max(1, n)));
  const jitter = Math.min(schedule.jitterMin ?? 20, Math.floor(span / Math.max(2, n * 2)));
  const rng = seededRng(seedKey);
  const step = span / n;
  const mins = [];
  for (let i = 0; i < n; i++) {
    const base = startM + step * (i + 0.5);
    const offset = (rng() * 2 - 1) * jitter;
    let m = Math.round(Math.max(startM + 5, Math.min(endM - 5, base + offset)));
    if (mins.length && m - mins.at(-1) < minGap) m = Math.min(endM - 2, mins.at(-1) + minGap);
    mins.push(m);
  }
  return mins.map((m) => dayStartMs + m * 60000);
}

// Picks the next free randomized daytime slot for an account's warm-up schedule.
// When `livePriority` is true, tries to grab the earliest free slot today (at least 16m from now).
export function nextWarmupSlot(accountKey, taken = [], { now = Date.now(), livePriority = false, daysAhead = 30 } = {}) {
  const sched = getSchedule(accountKey);
  if (!sched || !sched.enabled) return null;
  const minLead = livePriority ? now + 16 * 60000 : now + 20 * 60000;
  const gapMs = (sched.minGapMin || 45) * 60000;

  for (let d = 0; d < daysAhead; d++) {
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    day.setDate(day.getDate() + d);
    const dayStart = +day;
    const dayEnd = dayStart + DAY;
    const { perDay } = quotaForDay(sched, dayStart);
    const alreadyToday = taken.filter((t) => t >= dayStart && t < dayEnd);
    if (alreadyToday.length >= perDay) continue;

    const dayKey = `${accountKey}:${day.toISOString().slice(0, 10)}`;
    const candidates = generateDaySlots(sched, dayStart, perDay, dayKey);
    for (const c of candidates) {
      if (c < minLead) continue;
      if (alreadyToday.some((t) => Math.abs(t - c) < gapMs * 0.7)) continue;
      return c;
    }
    if (livePriority && d === 0) {
      const endMs = dayStart + clockMin(sched.windowEnd || '22:00') * 60000;
      const bumped = Math.max(minLead, (alreadyToday.length ? Math.max(...alreadyToday) + gapMs : minLead));
      if (bumped <= endMs) return bumped;
    }
  }
  return null;
}

// 15-minute pre-dispatch lock window prevents last-minute race conditions before upload starts.
export function isLockedForDispatch(post, now = Date.now()) {
  if (!post || post.status !== 'scheduled' || !post.at) return false;
  return post.at - now <= LOCK_WINDOW_MS && post.at > now - 60000;
}

// Builds full 30-day Upcoming (exact 1-3d + ≈ projected 4-30d) + 35-day Past calendar + Content Runway Forecast.
export function buildCalendarPlan({ posts = [], automations = [], readyShortsCount = 0, now = Date.now(), upcomingDays = 30, pastDays = 35 } = {}) {
  const st = readStore();
  const activeSchedules = Object.entries(st.schedules).filter(([, s]) => s && s.enabled);

  const dayStart0 = new Date(now);
  dayStart0.setHours(0, 0, 0, 0);
  const start0 = +dayStart0;
  const pastFrom = start0 - pastDays * DAY;
  const futureTo = start0 + upcomingDays * DAY;

  const mapPost = (p) => ({
    id: p.id,
    title: p.title || p.name,
    at: p.status === 'posted' ? (p.postedAt || p.at) : p.at,
    status: p.status,
    automation: p.automation || '',
    yt: (p.yt || []).length,
    tt: Object.keys(p.tt || {}).length,
    ig: (p.ig || []).length,
    ext: p.ext || [],
    vertical: p.vertical,
    problems: p.problems || [],
    profanity: p.profanity || null,
    livePriority: !!p.livePriority,
    locked: isLockedForDispatch(p, now),
  });

  const allMapped = posts.map(mapPost).filter((p) => p.at);
  const upcomingPosts = allMapped.filter((p) => p.at >= start0 && p.at < futureTo && p.status !== 'posted').sort((a, b) => a.at - b.at);
  const pastPosts = allMapped.filter((p) => p.at >= pastFrom && p.at <= now + DAY && (p.status === 'posted' || p.at < now)).sort((a, b) => b.at - a.at);

  // Projected slots from active warm-up schedules (Days 1-3 = exact, Days 4-30 = ≈ estimated)
  const projectedSlots = [];
  for (const [accountKey, sched] of activeSchedules) {
    for (let d = 0; d < upcomingDays; d++) {
      const ds = start0 + d * DAY;
      const { perDay, phaseIndex } = quotaForDay(sched, ds);
      const dayIso = new Date(ds).toISOString().slice(0, 10);
      const times = generateDaySlots(sched, ds, perDay, `${accountKey}:${dayIso}`);
      for (const t of times) {
        if (t <= now) continue;
        projectedSlots.push({
          id: `wu:${accountKey}`,
          name: accountKey,
          at: t,
          estimated: d >= 3, // exact for 3 days, ≈ estimated for days 4..30
          phase: phaseIndex + 1,
          source: 'warmup',
        });
      }
    }
  }

  // Content Runway Forecast
  const scheduledOrReview = posts.filter((p) => ['review', 'scheduled', 'writing'].includes(p.status)).length;
  const readyClips = scheduledOrReview + Math.max(0, readyShortsCount);

  let totalPerDay = 0;
  let newAccountWarning = false;
  for (const [, sched] of activeSchedules) {
    const q = quotaForDay(sched, now);
    totalPerDay += q.perDay;
    if (q.isNewAccount) newAccountWarning = true;
  }
  if (totalPerDay === 0) {
    // Derive daily cadence from active automations if no warm-up schedules configured yet
    for (const a of automations) {
      if (!a.on) continue;
      const perDay = a.every === 'week'
        ? ((a.weekdays?.length || 0) * (a.times?.length || 1)) / 7
        : a.every === 'month'
          ? ((a.monthdays?.length || 0) * (a.times?.length || 1)) / 30
          : (a.times?.length || 1);
      totalPerDay += perDay;
    }
  }
  totalPerDay = +totalPerDay.toFixed(2);
  const runwayDays = totalPerDay > 0 ? +(readyClips / totalPerDay).toFixed(1) : null;
  const until = runwayDays != null ? now + Math.round(runwayDays * DAY) : null;

  return {
    autopilotOn: st.autopilotOn,
    posts: allMapped,
    upcomingPosts,
    pastPosts,
    projectedSlots,
    forecast: {
      readyClips,
      scheduledOrReview,
      totalPerDay,
      runwayDays,
      until,
      newAccountWarning,
      activeWarmups: activeSchedules.length,
    },
  };
}
