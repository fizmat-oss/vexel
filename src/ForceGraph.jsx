import { useEffect, useRef } from 'react';
import { step, spiral, REST } from './force.js';

const PINS = 'clipnaut-map-pins';
const readPins = () => { try { return JSON.parse(localStorage.getItem(PINS)) || {}; } catch { return {}; } };
const cut = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

// A live graph on a canvas, like Obsidian's graph view. Drag a dot (it stays where you drop it; double-click lets it float
// again), drag the background to move, wheel or pinch to zoom, hover to light up a dot and its neighbours.
// nodes: [{ id, label, type }]; edges: [{ a, b, w, len }] by id; look(node) → { r, color, dashed, label: 'always' | 'near' | 'far' }.
// center: { id } (a new object each time) moves the view to that dot. A new fitKey zooms to fit every dot again;
// a new resetKey also forgets where dots were dropped.
export default function ForceGraph({ nodes, edges, look, pick, onPick, center, fitKey, resetKey, label }) {
  const ref = useRef(null);
  const s = useRef({ sim: new Map(), view: { k: 1, x: 0, y: 0 }, auto: true, alpha: 1, list: [], links: [], near: new Map(), pointers: new Map(), frame: 0 }).current;
  const now = useRef({}); now.current = { look, pick, onPick }; // the canvas handlers are set once and read these

  useEffect(() => {
    const c = ref.current, ctx = c.getContext('2d');
    const size = () => {
      const w = c.clientWidth, h = c.clientHeight, d = window.devicePixelRatio || 1;
      if (c.width !== Math.round(w * d)) c.width = Math.round(w * d);
      if (c.height !== Math.round(h * d)) c.height = Math.round(h * d);
      return { w, h, d };
    };
    const world = (sx, sy) => { const { w, h } = size(); return { x: (sx - w / 2 - s.view.x) / s.view.k, y: (sy - h / 2 - s.view.y) / s.view.k }; };
    const where = (e) => { const b = c.getBoundingClientRect(); return { sx: e.clientX - b.left, sy: e.clientY - b.top }; };
    const hit = (sx, sy) => {
      const p = world(sx, sy);
      let best = null, bd = Infinity;
      for (const n of s.list) { const d = Math.hypot(n.x - p.x, n.y - p.y); if (d < now.current.look(n.node).r + 5 / s.view.k && d < bd) { best = n; bd = d; } }
      return best;
    };

    // Until you zoom, pan or drag, the view follows the layout so every dot fits.
    const fit = () => {
      const { w, h } = size();
      if (!s.list.length || !w) return;
      const xs = s.list.map((n) => n.x), ys = s.list.map((n) => n.y), [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      const k = Math.min(1.6, (w - 90) / Math.max(1, x1 - x0), (h - 90) / Math.max(1, y1 - y0));
      s.view = { k, x: -((x0 + x1) / 2) * k, y: -((y0 + y1) / 2) * k };
    };
    const draw = () => {
      if (s.auto) fit();
      const { w, h, d } = size(), { k, x, y } = s.view, { look, pick } = now.current;
      ctx.setTransform(d, 0, 0, d, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.setTransform(d * k, 0, 0, d * k, d * (w / 2 + x), d * (h / 2 + y));
      const focus = s.hover?.node.id, lit = focus && s.near.get(focus);
      for (const l of s.links) {
        const p = s.list[l.a], q = s.list[l.b], on = lit && (p.node.id === focus || q.node.id === focus);
        ctx.globalAlpha = lit ? (on ? 0.9 : 0.06) : 0.4;
        ctx.strokeStyle = on ? '#c4b5fd' : '#8d86a3';
        ctx.lineWidth = (0.5 + 0.45 * (l.w || 1)) / k;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(q.x, q.y); ctx.stroke();
      }
      for (const n of s.list) {
        const o = look(n.node);
        ctx.globalAlpha = lit && !lit.has(n.node.id) ? 0.15 : 1;
        ctx.beginPath(); ctx.arc(n.x, n.y, o.r, 0, Math.PI * 2);
        if (o.dashed) { ctx.setLineDash([3 / k, 2 / k]); ctx.strokeStyle = o.color; ctx.lineWidth = 1.6 / k; ctx.stroke(); ctx.setLineDash([]); } else { ctx.fillStyle = o.color; ctx.fill(); }
        if (n.node.id === pick) { ctx.beginPath(); ctx.arc(n.x, n.y, o.r + 4 / k, 0, Math.PI * 2); ctx.strokeStyle = '#f4f2fa'; ctx.lineWidth = 2 / k; ctx.stroke(); }
      }
      // Names: accounts, the picked and the hovered ones always; the rest fade in as you zoom in (Obsidian's text fade).
      ctx.font = `600 ${12 / k}px system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.lineJoin = 'round';
      for (const n of s.list) {
        const o = look(n.node), sure = n.node.id === pick || o.label === 'always' || (lit && lit.has(n.node.id));
        if (lit && !lit.has(n.node.id)) continue;
        ctx.globalAlpha = sure ? 1 : Math.max(0, Math.min(1, (k - (o.label === 'near' ? 0.45 : 1.4)) / 0.3));
        if (!ctx.globalAlpha) continue;
        const text = cut(n.node.label, o.label === 'far' && !sure ? 24 : 40), ty = n.y + o.r + 3 / k;
        ctx.lineWidth = 4 / k; ctx.strokeStyle = '#0e0c16'; ctx.strokeText(text, n.x, ty);
        ctx.fillStyle = o.label === 'always' ? '#f4f2fa' : '#cfc9df'; ctx.fillText(text, n.x, ty);
      }
      ctx.globalAlpha = 1;
    };
    const tick = () => {
      s.frame = 0;
      if (s.alpha > REST) { s.alpha = step(s.list, s.links, s.alpha); s.frame = requestAnimationFrame(tick); }
      draw();
    };
    s.kick = (heat = 0) => { s.alpha = Math.max(s.alpha, heat); if (!s.frame) s.frame = requestAnimationFrame(tick); };
    const zoom = (sx, sy, k) => {
      const p = world(sx, sy), { w, h } = size();
      s.auto = false;
      s.view.k = Math.min(5, Math.max(0.15, k));
      s.view.x = sx - w / 2 - p.x * s.view.k; s.view.y = sy - h / 2 - p.y * s.view.k;
      s.kick();
    };

    const down = (e) => {
      c.setPointerCapture(e.pointerId);
      const { sx, sy } = where(e);
      s.pointers.set(e.pointerId, { sx, sy });
      if (s.pointers.size === 2) { const [a, b] = [...s.pointers.values()]; s.drag = null; s.pinch = { d: Math.hypot(a.sx - b.sx, a.sy - b.sy) || 1, k: s.view.k }; return; }
      s.drag = { n: hit(sx, sy), sx, sy, x: s.view.x, y: s.view.y, moved: false };
    };
    const move = (e) => {
      const { sx, sy } = where(e);
      if (s.pointers.has(e.pointerId)) s.pointers.set(e.pointerId, { sx, sy });
      if (s.pinch) { const [a, b] = [...s.pointers.values()]; if (b) zoom((a.sx + b.sx) / 2, (a.sy + b.sy) / 2, (s.pinch.k * Math.hypot(a.sx - b.sx, a.sy - b.sy)) / s.pinch.d); return; }
      const g = s.drag;
      if (g) {
        if (!g.moved && Math.hypot(sx - g.sx, sy - g.sy) < 4) return; // a click, not a drag
        g.moved = true;
        s.auto = false;
        if (g.n) { Object.assign(g.n, world(sx, sy), { pinned: true }); s.kick(0.25); } else { s.view.x = g.x + sx - g.sx; s.view.y = g.y + sy - g.sy; s.kick(); }
        return;
      }
      const h = hit(sx, sy);
      if (h !== s.hover) { s.hover = h; c.style.cursor = h ? 'pointer' : ''; s.kick(); }
    };
    const up = (e) => {
      s.pointers.delete(e.pointerId);
      if (s.pinch) { if (!s.pointers.size) s.pinch = null; return; }
      const g = s.drag;
      s.drag = null;
      if (!g) return;
      if (g.moved && g.n) { const pins = readPins(); pins[g.n.node.id] = [Math.round(g.n.x), Math.round(g.n.y)]; localStorage.setItem(PINS, JSON.stringify(pins)); }
      if (!g.moved) now.current.onPick(g.n?.node || null);
    };
    const wheel = (e) => { e.preventDefault(); const { sx, sy } = where(e); zoom(sx, sy, s.view.k * Math.exp(-e.deltaY * 0.0015)); };
    const unpin = (e) => {
      const { sx, sy } = where(e), n = hit(sx, sy);
      if (!n?.pinned) return;
      n.pinned = false;
      const pins = readPins(); delete pins[n.node.id]; localStorage.setItem(PINS, JSON.stringify(pins));
      s.kick(0.3);
    };
    const leave = () => { if (s.hover) { s.hover = null; s.kick(); } };
    const on = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up], ['dblclick', unpin], ['pointerleave', leave]];
    for (const [ev, fn] of on) c.addEventListener(ev, fn);
    c.addEventListener('wheel', wheel, { passive: false });
    const ro = new ResizeObserver(() => s.kick());
    ro.observe(c);
    return () => { for (const [ev, fn] of on) c.removeEventListener(ev, fn); c.removeEventListener('wheel', wheel); ro.disconnect(); cancelAnimationFrame(s.frame); s.frame = 0; };
  }, []);

  // New or changed dots: known ones keep their place (or where they were dropped). New ones start next to a dot they link
  // to, in the order you would walk the graph from its busiest dot, so related groups start together instead of tangled.
  useEffect(() => {
    const pins = readPins(), index = new Map(nodes.map((n, i) => [n.id, i])), adj = new Map(nodes.map((n) => [n.id, []]));
    for (const e of edges) { adj.get(e.a)?.push(e.b); adj.get(e.b)?.push(e.a); }
    const seen = new Set();
    for (const root of [...nodes].sort((a, b) => adj.get(b.id).length - adj.get(a.id).length)) {
      for (const queue = seen.has(root.id) ? [] : [root.id]; queue.length;) {
        const id = queue.shift();
        if (seen.has(id)) continue;
        seen.add(id);
        queue.push(...adj.get(id));
        if (s.sim.has(id)) continue;
        const from = adj.get(id).map((x) => s.sim.get(x)).find(Boolean), i = s.sim.size, pin = pins[id];
        const at = pin ? { x: pin[0], y: pin[1] } : from ? { x: from.x + Math.cos(i * 2.4) * 40, y: from.y + Math.sin(i * 2.4) * 40 } : spiral(i, nodes[index.get(id)].type === 'account' ? 110 : 18);
        s.sim.set(id, { ...at, vx: 0, vy: 0, pinned: !!pin });
      }
    }
    s.list = nodes.map((node) => Object.assign(s.sim.get(node.id), { node, m: node.type === 'account' ? 3 : 1 }));
    s.links = edges.filter((e) => index.has(e.a) && index.has(e.b)).map((e) => ({ a: index.get(e.a), b: index.get(e.b), w: e.w, len: e.len }));
    s.near = new Map(nodes.map((n) => [n.id, new Set([n.id])]));
    for (const l of s.links) { s.near.get(s.list[l.a].node.id).add(s.list[l.b].node.id); s.near.get(s.list[l.b].node.id).add(s.list[l.a].node.id); }
    if (s.hover && !index.has(s.hover.node.id)) s.hover = null;
    s.kick(0.5);
  }, [nodes, edges, resetKey]);

  useEffect(() => {
    if (!resetKey) return;
    localStorage.removeItem(PINS);
    for (const n of s.sim.values()) n.pinned = false;
    s.auto = true;
    s.kick(0.8);
  }, [resetKey]);

  useEffect(() => { if (fitKey) { s.auto = true; s.kick(); } }, [fitKey]);

  useEffect(() => {
    const n = center && s.sim.get(center.id);
    if (n) { s.auto = false; s.view.x = -n.x * s.view.k; s.view.y = -n.y * s.view.k; }
  }, [center]);

  useEffect(() => s.kick?.()); // the picked dot or the colours may have changed: draw again

  return <canvas ref={ref} className="graph" role="img" aria-label={label} />;
}
