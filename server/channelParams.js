// Shared channel scheduling, normalization, anti-spam jitter, and new-account warm-up ramp helpers.
// Used by autopost.js, agents.js, and streamers.js so scheduling rules live in one place.

export const clampInt = (v, min, max, fallback) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
};

export function normalizeTimes(raw) {
  const arr = Array.isArray(raw) ? raw : String(raw || '').split(/[,\n]/);
  return [...new Set(
    arr
      .map((x) => String(x || '').trim())
      .map((x) => (/^\d:\d{2}$/.test(x) ? `0${x}` : x))
      .filter((x) => /^([01]\d|2[0-3]):[0-5]\d$/.test(x)),
  )].slice(0, 12).sort();
}

// Evenly selects up to `limit` times from a sorted daily schedule (e.g. picking 2 or 4 spread-out slots out of 6).
export function spreadTimes(times, limit) {
  if (!Array.isArray(times) || times.length <= limit) return times || [];
  if (limit <= 1) return [times[0]];
  const out = [];
  for (let i = 0; i < limit; i++) {
    const idx = Math.round((i * (times.length - 1)) / (limit - 1));
    if (!out.includes(times[idx])) out.push(times[idx]);
  }
  return out;
}

// 7-day new-account warm-up ramp: Days 0–2 => max 2/day, Days 3–6 => max 4/day, Day 7+ => full schedule.
export function warmupTimesForDay(times, { bornAt = 0, warmupRamp = false, dayMs = Date.now() } = {}) {
  if (!warmupRamp || !bornAt || !times?.length) return times || [];
  const ageDays = Math.floor((dayMs - bornAt) / 86400000);
  if (ageDays < 3) return spreadTimes(times, 2);
  if (ageDays < 7) return spreadTimes(times, 4);
  return times;
}

// Deterministic per-(automation, slot) jitter in [-jitterMinutes, +jitterMinutes] minutes.
// Deterministic so `taken.includes(slotMs)` always matches across repeated calls while every day posts at a natural minute.
export function deterministicJitterMs(seed, baseMs, jitterMinutes = 0) {
  const maxMin = clampInt(jitterMinutes, 0, 30, 0);
  if (!maxMin) return 0;
  const str = `${seed || 'vexel'}:${Math.floor(baseMs / 60000)}`;
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  const span = maxMin * 2 + 1;
  const offsetMin = (h % span) - maxMin;
  return offsetMin * 60000;
}

export const formatBytes = (b) => {
  const n = Number(b) || 0;
  if (n >= 1e9) return `${(n / 1e9).toFixed(2)} GB`;
  if (n >= 1e6) return `${Math.round(n / 1e6)} MB`;
  if (n >= 1e3) return `${Math.round(n / 1e3)} KB`;
  return `${n} B`;
};
