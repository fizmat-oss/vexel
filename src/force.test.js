import test from 'node:test';
import assert from 'node:assert/strict';
import { step, spiral, REST } from './force.js';

const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

test('force layout settles: linked dots near their link length, two groups apart, pinned dots stay', () => {
  // Two triangles (0-1-2, 3-4-5), and dot 6 pinned far away.
  const nodes = Array.from({ length: 7 }, (_, i) => ({ ...spiral(i), vx: 0, vy: 0, m: i === 0 ? 3 : 1 }));
  Object.assign(nodes[6], { x: 400, y: -300, pinned: true });
  const links = [[0, 1], [1, 2], [2, 0], [3, 4], [4, 5], [5, 3]].map(([a, b]) => ({ a, b, len: 60 }));
  let alpha = 1, ticks = 0;
  while (alpha > REST) { alpha = step(nodes, links, alpha); ticks++; }
  assert.ok(ticks > 100 && ticks < 400, `stops by itself (${ticks} ticks)`);
  assert.ok(nodes.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y)));
  for (const l of links) { const d = dist(nodes[l.a], nodes[l.b]); assert.ok(d > 30 && d < 140, `link ${l.a}-${l.b} is ${d.toFixed(0)}`); }
  const mid = (i) => ({ x: (nodes[i].x + nodes[i + 1].x + nodes[i + 2].x) / 3, y: (nodes[i].y + nodes[i + 1].y + nodes[i + 2].y) / 3 });
  assert.ok(dist(mid(0), mid(3)) > 80, 'groups that share nothing drift apart');
  assert.deepEqual([nodes[6].x, nodes[6].y], [400, -300]);
});

test('force layout: dots that start on the same spot still separate', () => {
  const nodes = [0, 1, 2].map(() => ({ x: 0, y: 0, vx: 0, vy: 0 }));
  let alpha = 1;
  for (let i = 0; i < 300; i++) alpha = step(nodes, [], alpha);
  assert.ok(dist(nodes[0], nodes[1]) > 10 && dist(nodes[1], nodes[2]) > 10 && dist(nodes[0], nodes[2]) > 10);
});
