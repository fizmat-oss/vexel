// Force layout like Obsidian's graph view: dots push each other apart, links pull like springs, everything drifts to the middle.
// nodes: [{ x, y, vx, vy, m (weight, 1 = small), pinned }], links: [{ a, b, len }] with node indexes.
// One call moves everything once; alpha (the heat, 1 at the start) slowly falls and the layout stops at REST.
export const REST = 0.005;
const REPEL = 200, SPRING = 0.35, GRAVITY = 0.035, FRICTION = 0.6, COOL = 0.0228;

export function step(nodes, links, alpha) {
  for (let i = 0; i < nodes.length; i++) {
    const p = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const q = nodes[j];
      let dx = q.x - p.x, dy = q.y - p.y, d2 = dx * dx + dy * dy;
      if (d2 < 1) { dx = (i % 7) - 3 || 1; dy = (j % 5) - 2; d2 = dx * dx + dy * dy; } // on top of each other: any way apart
      const f = (REPEL * alpha * (p.m || 1) * (q.m || 1)) / Math.max(d2, 25);
      p.vx -= dx * f / (p.m || 1); p.vy -= dy * f / (p.m || 1);
      q.vx += dx * f / (q.m || 1); q.vy += dy * f / (q.m || 1);
    }
  }
  for (const l of links) {
    const p = nodes[l.a], q = nodes[l.b], dx = q.x - p.x, dy = q.y - p.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
    const k = ((d - (l.len || 60)) / d) * SPRING * alpha * 0.5;
    p.vx += dx * k; p.vy += dy * k; q.vx -= dx * k; q.vy -= dy * k;
  }
  for (const p of nodes) {
    if (p.pinned) { p.vx = p.vy = 0; continue; }
    p.vx = (p.vx - p.x * GRAVITY * alpha) * FRICTION;
    p.vy = (p.vy - p.y * GRAVITY * alpha) * FRICTION;
    p.x += p.vx; p.y += p.vy;
  }
  return alpha * (1 - COOL);
}

// Where a new dot starts: on a sunflower spiral, so the first layout is the same every time. Big dots get a wider one,
// so groups start apart instead of tangled.
export const spiral = (i, gap = 18) => ({ x: Math.cos(i * 2.39996) * gap * Math.sqrt(i + 1), y: Math.sin(i * 2.39996) * gap * Math.sqrt(i + 1) });
