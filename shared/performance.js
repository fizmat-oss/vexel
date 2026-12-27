// Only compare measured videos in the same reporting window.
export function retentionBrief(videos = []) {
  const sample = videos.filter(v => Number.isFinite(v.watched) && v.watched >= 0 && v.periodViews >= 30);
  if (sample.length < 3) return null;
  const mean = sample.reduce((s, v) => s + v.watched * v.periodViews, 0) /
    sample.reduce((s, v) => s + v.periodViews, 0);
  // Shrink small samples toward the pooled average before ranking.
  const adjusted = v => (v.watched - mean) * v.periodViews / (v.periodViews + 100);
  const best = sample.sort((a, b) => adjusted(b) - adjusted(a))[0];
  return { count: sample.length, mean: +mean.toFixed(1), best,
    lift: +(best.watched - mean).toFixed(1) };
}

// Recent posts are newest first. Equal-size cohorts avoid comparing totals of different sizes.
export function cohortChange(recent = []) {
  const measured = recent.filter(p => p.status === 'posted' && Number.isFinite(p.views) && p.views >= 0);
  if (measured.length < 6) return null;
  const median = group => group.map(p => p.views).sort((a,b) => a-b)[1];
  const latest = median(measured.slice(0,3)), previous = median(measured.slice(3,6));
  return { latest, previous, changePct: previous ? Math.round((latest / previous - 1) * 100) : null };
}

export function rankBreakouts(rows, now = Date.now()) {
  return rows.map(v => {
    const age = (now - Date.parse(v.publishedAt)) / 3600000;
    const speed = Math.max(0, Number(v.vph) || (age > 0 ? v.views / Math.max(1, age) : 0) || 0);
    const fresh = age >= 0 && age <= 168;
    const multiple = Math.max(0, Number(v.breakout) || 0);
    // A heuristic for triage, not a forecast. Reduce the influence of tiny view counts.
    const momentum = Math.log1p(multiple) * Math.log1p(speed) *
      Math.min(1, Math.max(0, Number(v.views) || 0) / 500) * (fresh ? 1.5 : 1);
    return { ...v, momentum, hourly: Math.round(speed), emerging: fresh && multiple >= 3 && speed >= 20 && v.views >= 500 };
  }).sort((a,b) => b.momentum - a.momentum || b.breakout - a.breakout);
}
