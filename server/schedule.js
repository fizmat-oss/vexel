export function sharesDestination(a, b, normalize = value => value) {
  const overlap = (x = [], y = []) => x.some(id => id && y.includes(id));
  return overlap(a.yt, b.yt) || overlap(a.ig, b.ig) ||
    overlap(Object.keys(a.tt || {}), Object.keys(b.tt || {})) ||
    overlap((a.ext || []).map(normalize), (b.ext || []).map(normalize));
}

export function orderedSlots(times) {
  return [...new Set(times)].sort((a,b) => a-b);
}
