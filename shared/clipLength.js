// Clip length in seconds: the limits for the pages and the server.
export const MIN_CLIP = 5, MAX_CLIP = 20 * 60;

// "20-45" -> [20, 45], always inside the limits; anything unreadable is the usual 20-45 s.
export function clipLength(text) {
  const [a, b] = String(text || '').split('-').map((x) => Math.round(parseFloat(x)));
  if (!Number.isFinite(a) || !Number.isFinite(b)) return [20, 45];
  const min = Math.min(MAX_CLIP - MIN_CLIP, Math.max(MIN_CLIP, a));
  return [min, Math.min(MAX_CLIP, Math.max(min + MIN_CLIP, b))];
}
