// Bounded tie-breakers keep measured replay and the editor's original score dominant.
export function rankScenes(clips, words, cuts) {
  return clips.map(clip => {
    const duration = clip.end - clip.start;
    if (!(duration > 0)) return clip;
    const speech = words.filter(w => w.end > clip.start && w.start < clip.end);
    if (speech.length < 3) return clip;
    let cursor = clip.start, silence = 0;
    for (const w of speech) {
      silence += Math.max(0, w.start - cursor - 0.6);
      cursor = Math.max(cursor, w.end);
    }
    silence += Math.max(0, clip.end - cursor - 0.6);
    const gap = Math.min(1, silence / duration);
    const cleanCut = cuts.some(t => Math.abs(t - clip.start) <= 0.35);
    const delta = (cleanCut ? 2 : 0) - Math.round(6 * gap);
    return { ...clip, signals: { ...clip.signals, gapPercent: Math.round(gap * 100), cleanCut, paceAdjustment: delta } };
  }).sort((a,b) => (b.score + (b.signals?.paceAdjustment || 0)) - (a.score + (a.signals?.paceAdjustment || 0)));
}

export function stabilizeShots(shots) {
  const merged = [];
  for (const shot of shots) {
    const prev = merged.at(-1);
    if (prev && (prev.mode === shot.mode || shot.b - shot.a < 1.5)) prev.b = shot.b;
    else merged.push({ ...shot });
  }
  // A short uncertain center reading between two identical side detections is often a pause.
  for (let i = 1; i + 1 < merged.length; i++) {
    const a = merged[i-1], b = merged[i], c = merged[i+1];
    if (b.mode === 'center' && b.b - b.a <= 2 && a.mode === c.mode && ['left','right'].includes(a.mode)) {
      a.b = c.b;
      merged.splice(i, 2);
      i--;
    }
  }
  return merged;
}
