// Original "satisfying" videos, simulated and drawn here (no footage from anyone else).
// Run as a child process:  node satisfying.js <kind> <seed> <seconds> <output.mp4> [tint] [options JSON, for kind "custom"]
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const W = 720, H = 640, FPS = 30;
export const KINDS = { escape: 'Ring escape', countdown: 'Ring escape with a countdown', spiral: 'Spiral escape (glowing ball)', bricks: 'Brick trap (each bounce lays bricks)', orbs: 'Bouncing orbs with rainbow trails', race: 'Maze race with a rising flood', marble: 'Marble run', sort: 'Colour sort', ballrace: 'Which ball wins? (race with a score)',
  runner: 'Endless runner (fast, ADHD-style)', ring: 'Balls in a ring', plinko: 'Falling balls and pegs', wave: 'Pendulum wave', orbit: 'Spinning circles' };

const rng = (a) => () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
let TINT = 0; // a hue turn for all colours: a channel's own colours (from its banner)
const hsl = (h, l = 0.6) => [0, 8, 4].map((n) => { const k = (n + ((((h + TINT) % 360) + 360) % 360) / 30) % 12; return 255 * (l - Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); });

function disc(px, cx, cy, r, [cr, cg, cb], alpha = 1) {
  for (let y = Math.max(0, Math.floor(cy - r - 1)); y <= Math.min(H - 1, cy + r + 1); y++) {
    for (let x = Math.max(0, Math.floor(cx - r - 1)); x <= Math.min(W - 1, cx + r + 1); x++) {
      const a = r + 0.5 - Math.hypot(x - cx, y - cy);
      if (a <= 0) continue;
      const k = Math.min(1, a) * alpha, i = (y * W + x) * 3;
      px[i] += (cr - px[i]) * k; px[i + 1] += (cg - px[i + 1]) * k; px[i + 2] += (cb - px[i + 2]) * k;
    }
  }
}
function circle(px, cx, cy, r, w, color) {
  for (let y = Math.max(0, Math.floor(cy - r - w)); y < Math.min(H, cy + r + w + 1); y++) for (let x = Math.max(0, Math.floor(cx - r - w)); x < Math.min(W, cx + r + w); x++) {
    const a = w / 2 + 0.5 - Math.abs(Math.hypot(x - cx, y - cy) - r);
    if (a > 0) { const k = Math.min(1, a), i = (y * W + x) * 3; for (let c = 0; c < 3; c++) px[i + c] += (color[c] - px[i + c]) * k; }
  }
}

function rect(px, x, y, w, h, [cr, cg, cb]) {
  for (let j = Math.max(0, Math.floor(y)); j < Math.min(H, Math.ceil(y + h)); j++) for (let i = Math.max(0, Math.floor(x)); i < Math.min(W, Math.ceil(x + w)); i++) { const k = (j * W + i) * 3; px[k] = cr; px[k + 1] = cg; px[k + 2] = cb; }
}
function tri(px, ax, ay, bx, by, cx, cy, color) {
  const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
  if (!d) return;
  for (let y = Math.max(0, Math.floor(Math.min(ay, by, cy))); y <= Math.min(H - 1, Math.ceil(Math.max(ay, by, cy))); y++) {
    for (let x = Math.max(0, Math.floor(Math.min(ax, bx, cx))); x <= Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx))); x++) {
      const u = ((bx - x) * (cy - y) - (cx - x) * (by - y)) / d, v = ((cx - x) * (ay - y) - (ax - x) * (cy - y)) / d;
      if (u >= 0 && v >= 0 && u + v <= 1) { const i = (y * W + x) * 3; px[i] = color[0]; px[i + 1] = color[1]; px[i + 2] = color[2]; }
    }
  }
}
// Digits and ":" in a 5 × 7 pixel font, each pixel drawn as a size × size square.
const FONT = { 0: '01110100011001110101110011000101110', 1: '00100011000010000100001000010001110', 2: '01110100010000100010001000100011111', 3: '11110000010000101110000010000111110',
  4: '00010001100101010010111110001000010', 5: '11111100001111000001000011000101110', 6: '00110010001000011110100011000101110', 7: '11111000010001000100010000100001000',
  8: '01110100011000101110100011000101110', 9: '01110100011000101111000010001001100', ':': '00000001000010000000001000010000000' };
function text(px, s, x, y, size, color) {
  [...s].forEach((ch, n) => { const g = FONT[ch]; if (g) for (let k = 0; k < 35; k++) if (g[k] === '1') rect(px, x + n * 6 * size + (k % 5) * size, y + Math.floor(k / 5) * size, size, size, color); });
}

// Split-screen animations in two families, each run lasting exactly the clip: rings that break one by one as a ball
// escapes them, and a ball that grows at every bounce until it fills its circle. Colours: 5 looks × own hex colours.
const SPLIT_DEFAULTS = {
  rings: { type: 'rings', ringCount: 20, ballSpeed: 1.4, ballSize: 0.03, gravity: 0.6, gapDegrees: 42, ringSpin: 60, style: 'neon', background: '#05060d', border: '#22d3ee', borderEnd: '#d946ef', ball: '#f8fafc' },
  grow: { type: 'grow', ballSpeed: 1.8, ballSize: 0.085, gravity: 1.2, trail: true, borderWidth: 0.014, growthCurve: 0.45, style: 'rainbow', background: '#000000', border: '#c6e04a', borderEnd: '#f59e0b', ball: '#c6e04a' },
};
const RANGE = { ringCount: [1, 80], ballSpeed: [0.5, 4], ballSize: [0.01, 0.1], gravity: [0, 4], gapDegrees: [15, 75], ringSpin: [0, 240], borderWidth: [0.005, 0.05], growthCurve: [0, 1] };
export const LOOKS = ['solid', 'gradient', 'rainbow', 'neon', 'minimal'];
const preset = (label, type, o, [style, background, border, borderEnd, ball]) => ({ label, ...SPLIT_DEFAULTS[type], ...o, style, background, border, borderEnd, ball });
export const SPLIT_STYLES = {
  'rings-neon': preset('Neon rings', 'rings', {}, ['neon', '#05060d', '#22d3ee', '#d946ef', '#f8fafc']),
  'rings-rainbow': preset('Rainbow rings', 'rings', { ringCount: 24, gapDegrees: 38, ringSpin: 50 }, ['rainbow', '#000000', '#ff3b3b', '#ff3b3b', '#ffffff']),
  'rings-minimal': preset('Minimal rings', 'rings', { ringCount: 28, ballSpeed: 1.6, gapDegrees: 32, ringSpin: 45 }, ['minimal', '#070a1f', '#e2e8f0', '#e2e8f0', '#ffffff']),
  'rings-sunset': preset('Sunset rings', 'rings', { gapDegrees: 48, ringSpin: 70 }, ['gradient', '#120806', '#f97316', '#db2777', '#fde68a']),
  'rings-mint': preset('Mint rings', 'rings', { ringCount: 16, ballSize: 0.045, gapDegrees: 50, ringSpin: 90, gravity: 1.2 }, ['solid', '#04120d', '#34d399', '#34d399', '#ecfdf5']),
  'rings-ice': preset('Ice rings', 'rings', { gapDegrees: 36, ringSpin: 40 }, ['gradient', '#020617', '#e0f2fe', '#3b82f6', '#f8fafc']),
  'rings-gold': preset('Gold rings', 'rings', { gapDegrees: 40, ringSpin: 55 }, ['neon', '#0a0600', '#facc15', '#f97316', '#fff7ed']),
  'grow-rainbow': preset('Rainbow trail', 'grow', {}, ['rainbow', '#000000', '#c6e04a', '#f59e0b', '#c6e04a']),
  'grow-sunset': preset('Sunset trail', 'grow', { ballSpeed: 2 }, ['gradient', '#000000', '#f97316', '#8b5cf6', '#f59e0b']),
  'grow-solid': preset('Solid ball', 'grow', { trail: false, ballSpeed: 2.2, growthCurve: 0.3 }, ['solid', '#0b0b0b', '#ffffff', '#ffffff', '#ef4444']),
  'grow-neon': preset('Neon trail', 'grow', { ballSpeed: 2 }, ['neon', '#05060d', '#22d3ee', '#f472b6', '#f8fafc']),
  'grow-mono': preset('Mono trail', 'grow', { ballSize: 0.09, gravity: 0.6, growthCurve: 0.4 }, ['minimal', '#000000', '#f5f5f5', '#f5f5f5', '#f5f5f5']),
  'grow-candy': preset('Candy bounce', 'grow', { ballSize: 0.09, ballSpeed: 2.4, gravity: 2, growthCurve: 0.5 }, ['rainbow', '#0d0014', '#ff5fa2', '#ff5fa2', '#ff5fa2']),
};
for (const [k, x] of Object.entries(SPLIT_STYLES)) KINDS[k] = x.label;
// Untrusted settings to safe ones: numbers clamped to their ranges, colours #rrggbb, anything else the defaults.
export function splitOptions(o = {}) {
  const type = o?.type === 'grow' ? 'grow' : 'rings', out = { ...SPLIT_DEFAULTS[type] };
  for (const [k, [lo, hi]] of Object.entries(RANGE)) if (k in out && o[k] != null && o[k] !== '' && Number.isFinite(+o[k])) out[k] = Math.min(hi, Math.max(lo, +o[k]));
  for (const k of ['background', 'border', 'borderEnd', 'ball']) if (/^#[0-9a-f]{6}$/i.test(o[k])) out[k] = o[k].toLowerCase();
  if (LOOKS.includes(o.style)) out.style = o.style;
  if (type === 'grow' && typeof o.trail === 'boolean') out.trail = o.trail;
  if (type === 'rings') out.ringCount = Math.round(out.ringCount);
  return out;
}
const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const mix = (a, b, f) => a.map((v, i) => v + (b[i] - v) * f);
const hueOf = ([r, g, b]) => { const M = Math.max(r, g, b), d = M - Math.min(r, g, b) || 1; return ((M === r ? (g - b) / d : M === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60 + 360) % 360; };
// Colour at f (0..1: which ring, or where in its cycle the trail is) for a look.
const palette = (o) => { const a = hex(o.border), b = hex(o.borderEnd), h = hueOf(a); return (f) => (o.style === 'rainbow' ? hsl(h + f * 360, 0.6) : o.style === 'gradient' || o.style === 'neon' ? mix(a, b, f) : a); };
const fill = (color) => { const bg = new Uint8ClampedArray(W * H * 3); for (let i = 0; i < bg.length; i += 3) bg.set(color, i); return bg; };
const SPLIT_SCENES = {
  rings(rand, seconds, o) {
    const cx = W / 2, cy = H / 2, TAU = 2 * Math.PI, br = Math.max(5, o.ballSize * H), V = o.ballSpeed * 7, g = o.gravity * 0.45, E = V * V / 2; // E: the ball's energy, kept for the whole run (real falling and bouncing)
    const half = (o.gapDegrees * Math.PI) / 360, R1 = 300, R0 = Math.min(R1 - 10, Math.max(br * 2.2, 46, (1.5 * br) / half)); // the inner gap is wide enough for the ball
    const radius = new Float32Array(W * H), angle = new Float32Array(W * H), bg = fill(hex(o.background)), color = palette(o), ballColor = hex(o.ball);
    for (let i = 0; i < W * H; i++) { const x = (i % W) - cx, y = Math.floor(i / W) - cy; radius[i] = Math.hypot(x, y); angle[i] = Math.atan2(y, x); }
    const wrap = (a) => ((((a + Math.PI) % TAU) + TAU) % TAU) - Math.PI, spin = (o.ringSpin * Math.PI) / 180 / FPS, start = rand() * TAU;
    // One run of the physics, the same every time for the same seed. All rings turn together at one steady speed and
    // all turn back after every 4th break; nothing is nudged, the gaps never change.
    const world = (seed, N) => {
      const rnd = rng(seed), sp = N > 1 ? (R1 - R0) / (N - 1) : 0, a0 = rnd() * TAU;
      const w = { N, sp, lw: Math.max(1.5, Math.min(o.style === 'minimal' ? 2.5 : 5, sp ? sp * 0.4 : 5)), v: spin, ball: { x: cx, y: cy, vx: Math.cos(a0) * V, vy: Math.sin(a0) * V } };
      w.rings = Array.from({ length: N }, (_, i) => ({ r: R0 + i * sp, a: start + i * 0.22, color: color(i / N) }));
      w.step = (onBreak, onBounce) => {
        const { ball, rings } = w;
        for (const r of rings) r.a += w.v;
        for (let s = 0; s < 4; s++) {
          ball.vy += g / 4; ball.x += ball.vx / 4; ball.y += ball.vy / 4;
          const r = rings[0], dx = ball.x - cx, dy = ball.y - cy, d = Math.hypot(dx, dy);
          if (!r || d + br < r.r - w.lw / 2) continue;
          if (Math.abs(wrap(Math.atan2(dy, dx) - r.a)) < half - (0.5 * br) / r.r) { // through the gap: the ring breaks
            rings.shift();
            if ((N - rings.length) % 4 === 0) w.v = -w.v;
            onBreak(r);
            continue;
          }
          const nx = dx / d, ny = dy / d, vn = ball.vx * nx + ball.vy * ny;
          ball.x = cx + nx * (r.r - w.lw / 2 - br); ball.y = cy + ny * (r.r - w.lw / 2 - br);
          if (vn <= 0) continue;
          ball.vx -= 2 * vn * nx; ball.vy -= 2 * vn * ny;
          const turn = (rnd() - 0.5) * 0.12, c = Math.cos(turn), q = Math.sin(turn), m = Math.sqrt(Math.max(4, 2 * (E + g * (ball.y - cy)))) / (Math.hypot(ball.vx, ball.vy) || 1);
          [ball.vx, ball.vy] = [(ball.vx * c - ball.vy * q) * m, (ball.vx * q + ball.vy * c) * m];
          onBounce(vn);
        }
      };
      return w;
    };
    // Timing without cheating: try runs in advance (physics only, fast) and keep one whose last ring breaks near the
    // end; fewer rings when the ball is too slow for them all.
    const total = Math.round(seconds * FPS), lo = Math.max(0.5, seconds - 3.5) * FPS, hi = (seconds - 0.6) * FPS;
    let best = null;
    for (let N = Math.min(o.ringCount, Math.max(1, Math.floor(seconds / 0.7))); N >= 1 && !best?.ok; N--) {
      let slow = 0;
      for (let k = 0; k < 40 && !best?.ok; k++) {
        const seed = Math.floor(rand() * 2 ** 31), w = world(seed, N);
        let n = 0, last = 0;
        while (n < total && w.rings.length) { n++; w.step(() => { last = n; }, () => {}); }
        const score = w.rings.length ? 1e6 + w.rings.length : last < lo ? lo - last : last > hi ? last - hi : 0;
        if (w.rings.length) slow++;
        if (!best || score < best.score) best = { seed, N, score, ok: score === 0 };
      }
      if (slow < 20) break; // most runs finish: fewer rings would only end sooner
    }
    const w = world(best.seed, best.N), { N, sp, lw } = w, glow = o.style === 'neon' ? Math.max(2, Math.min(8, sp * 0.7 || 8)) : 0;
    let bits = [];
    return (t, hit, px) => {
      px.set(bg);
      w.step((r) => {
        for (let n = 0; n < 90; n++) { const a = rand() * TAU; if (Math.abs(wrap(a - r.a)) > half) bits.push({ x: cx + Math.cos(a) * r.r, y: cy + Math.sin(a) * r.r, vx: (rand() - 0.5) * 3, vy: (rand() - 0.5) * 3, life: 1, color: r.color }); }
        hit(0.5 + (0.5 * (N - w.rings.length)) / N); // breaks sound higher and higher; the last one is 1
      }, (vn) => { if (vn > 2) hit(0.2 + 0.25 * rand()); });
      const { ball, rings } = w, first = N - rings.length, edge = lw / 2;
      if (rings.length) for (let i = 0; i < W * H; i++) {
        const rr = radius[i], n = sp ? Math.round((rr - R0) / sp) : 0;
        if (n < first || n >= N) continue;
        const r = rings[n - first], off = Math.abs(rr - r.r) - edge, f = off <= 0 ? 1 : off < 1 ? 1 - off : glow ? 0.5 * Math.exp(-(off - 1) / glow) : 0;
        if (f < 0.02 || Math.abs(wrap(angle[i] - r.a)) < half) continue;
        for (let c = 0; c < 3; c++) px[i * 3 + c] += (r.color[c] - px[i * 3 + c]) * f;
      }
      bits = bits.filter((b) => (b.life -= 0.025) > 0 && b.y < H);
      for (const b of bits) { b.vy += 0.1; b.x += b.vx; b.y += b.vy; disc(px, b.x, b.y, 1.6 * b.life, b.color); }
      if (glow) disc(px, ball.x, ball.y, br * 1.7, ballColor, 0.2);
      disc(px, ball.x, ball.y, br, ballColor);
    };
  },
  grow(rand, seconds, o) {
    const cx = W / 2, cy = H / 2, RB = 300, lw = Math.max(2, o.borderWidth * H), inner = RB - lw / 2, V = o.ballSpeed * 7, g = o.gravity * 0.45, E = V * V / 2; // E: the ball's energy, kept for the whole run (real falling and bouncing)
    const r0 = Math.min(inner * 0.5, Math.max(6, o.ballSize * H)), bg = fill(hex(o.background)), color = palette(o), ballColor = hex(o.ball), glow = o.style === 'neon';
    const size = (t) => r0 + (inner - 2 - r0) * Math.min(1, t / Math.max(1, seconds - 1)) ** (0.5 + o.growthCurve * 1.5); // full just before the end
    const trail = fill(hex(o.background)), a0 = rand() * 2 * Math.PI, ball = { x: cx, y: cy, vx: Math.cos(a0) * V, vy: Math.sin(a0) * V, r: r0 };
    return (t, hit, px) => {
      const c = color(o.style === 'rainbow' ? (t / 6) % 1 : 0.5 - 0.5 * Math.cos(t * 0.8));
      for (let s = 0; s < 4; s++) {
        ball.vy += g / 4; ball.x += ball.vx / 4; ball.y += ball.vy / 4;
        const dx = ball.x - cx, dy = ball.y - cy, d = Math.hypot(dx, dy) || 1e-6;
        if (d + ball.r < inner) continue;
        const nx = dx / d, ny = dy / d, vn = ball.vx * nx + ball.vy * ny;
        ball.r = Math.max(ball.r, size(t)); // it grows at each bounce
        const room = Math.max(0, inner - ball.r);
        ball.x = cx + nx * room; ball.y = cy + ny * room;
        if (vn <= 0) continue;
        ball.vx -= 2 * vn * nx; ball.vy -= 2 * vn * ny;
        const turn = (rand() - 0.5) * 0.12, k = Math.cos(turn), q = Math.sin(turn), m = Math.sqrt(Math.max(4, 2 * (E + g * (ball.y - cy)))) / (Math.hypot(ball.vx, ball.vy) || 1);
        [ball.vx, ball.vy] = [(ball.vx * k - ball.vy * q) * m, (ball.vx * q + ball.vy * k) * m];
        hit(ball.r / inner);
      }
      if (o.trail) circle(trail, ball.x, ball.y, ball.r, 3, c); // the outline stays: tubes of colour
      px.set(o.trail ? trail : bg);
      if (glow) circle(px, cx, cy, RB, lw + 10, mix(hex(o.background), c, 0.3));
      circle(px, cx, cy, RB, lw, o.style === 'rainbow' || o.style === 'gradient' || glow ? c : hex(o.border));
      disc(px, ball.x, ball.y, ball.r, ballColor);
      if (o.style !== 'solid') circle(px, ball.x, ball.y, ball.r, 3, c);
    };
  },
};

// Each scene: step(t, hit) moves one frame (hit(0..1 pitch) = a sound) and draws on px.
const SCENES = {
  // A ball bounces inside turning rings; when it finds a ring's gap that ring shatters. Starts over in new colors.
  escape(rand) {
    const cx = W / 2, cy = H / 2, N = 22, R0 = 62, GAP = 11.6, TAU = 2 * Math.PI, HUES = [[28, 0], [44, 26], [180, 172]]; // inner and outer hue
    const radius = new Float32Array(W * H), angle = new Float32Array(W * H); // atan2 once per pixel, not per frame
    for (let i = 0; i < W * H; i++) { const x = (i % W) - cx, y = Math.floor(i / W) - cy; radius[i] = Math.hypot(x, y); angle[i] = Math.atan2(y, x); }
    const mod = (a) => ((a % TAU) + TAU) % TAU;
    let round = Math.floor(rand() * HUES.length), rings, ball, stuck, over, bits = [];
    const reset = () => {
      const [a, b] = HUES[round++ % HUES.length], start = rand() * TAU;
      rings = Array.from({ length: N }, (_, i) => ({ r: R0 + i * GAP, a: start + i * 0.05, v: 0.02 + i * 0.0006, half: 0.36, color: hsl(a + ((b - a) * i) / N, 0.62 - (0.2 * i) / N) }));
      ball = { x: cx, y: cy, vx: (rand() - 0.5) * 8, vy: -4 }; stuck = over = 0;
    };
    const shatter = (o) => {
      for (let k = 0; k < 110; k++) { const a = rand() * TAU; if (Math.abs(mod(a - o.a + Math.PI) - Math.PI) > o.half) bits.push({ x: cx + Math.cos(a) * o.r, y: cy + Math.sin(a) * o.r, vx: (rand() - 0.5) * 3, vy: (rand() - 0.5) * 3, r: 1 + rand() * 1.5, life: 1, color: o.color }); }
    };
    reset();
    return (t, hit, px) => {
      if (over && ++over > 30) reset();
      stuck++;
      for (const o of rings) o.a += o.v;
      for (let s = 0; s < 4; s++) {
        ball.vy += 0.05; ball.x += ball.vx / 4; ball.y += ball.vy / 4;
        const o = rings[0], dx = ball.x - cx, dy = ball.y - cy, d = Math.hypot(dx, dy);
        if (!o || d + 11 < o.r) continue;
        if (Math.abs(mod(Math.atan2(dy, dx) - o.a + Math.PI) - Math.PI) < o.half) {
          shatter(rings.shift()); stuck = 0; hit(1 - rings.length / N);
          if (!rings.length) over = 1;
          continue;
        }
        const nx = dx / d, ny = dy / d, vn = ball.vx * nx + ball.vy * ny;
        ball.x = cx + nx * (o.r - 11); ball.y = cy + ny * (o.r - 11);
        if (vn <= 0) continue;
        ball.vx -= 2 * vn * nx; ball.vy -= 2 * vn * ny;
        const turn = (rand() - 0.5) * 0.5, c = Math.cos(turn), q = Math.sin(turn), k = Math.min(17, Math.max(8 + o.r / 38, Math.hypot(ball.vx, ball.vy))) / Math.hypot(ball.vx, ball.vy);
        [ball.vx, ball.vy] = [(ball.vx * c - ball.vy * q) * k, (ball.vx * q + ball.vy * c) * k];
        if (vn > 2) hit(0.25 + 0.3 * rand());
      }
      const first = N - rings.length;
      for (let i = 0; i < W * H; i++) {
        const n = Math.round((radius[i] - R0) / GAP);
        if (n < first || n >= N) continue;
        const o = rings[n - first], off = Math.abs(radius[i] - o.r), k = off < 1.5 ? 1 : Math.max(0, 0.45 - (off - 1.5) * 0.15);
        if (!k || Math.abs(mod(angle[i] - o.a + Math.PI) - Math.PI) < o.half) continue;
        for (let c = 0; c < 3; c++) px[i * 3 + c] += (o.color[c] - px[i * 3 + c]) * k;
      }
      bits = bits.filter((b) => (b.life -= 0.02) > 0 && b.y < H);
      for (const b of bits) { b.vy += 0.12; b.x += b.vx; b.y += b.vy; disc(px, b.x, b.y, b.r * b.life, b.color); }
      disc(px, ball.x, ball.y, 11, [255, 255, 255]);
    };
  },
  // Endless runner: a square jumps over blocks and grabs coins while the ground races past (the fast "keep watching" look).
  runner(rand) {
    const G = 520, S = 50, V = 9, me = { y: G - S, vy: 0 }, blocks = [], coins = [];
    let next = 1, combo = 0, n = 0;
    return (t, hit, px) => {
      n++;
      if (--next <= 0) { const h = 40 + rand() * 30; blocks.push({ x: W + 20, h }); coins.push({ x: W + 40, y: G - 150 - rand() * 40 }); next = 45 + rand() * 40; }
      const b = blocks.find((o) => o.x + 40 > 140);
      if (me.y >= G - S && b && b.x - (140 + S) < 120) { me.vy = -17; hit(0.2); }
      me.vy += 0.9; me.y = Math.min(G - S, me.y + me.vy);
      if (me.y >= G - S) { if (me.vy > 1) hit(0); me.vy = 0; }
      for (const o of blocks) o.x -= V;
      for (const c of coins) { c.x -= V; if (!c.got && Math.hypot(c.x - (140 + S / 2), c.y - (me.y + S / 2)) < 38) { c.got = true; hit(Math.min(1, combo++ / 10)); } }
      while (blocks.length && blocks[0].x < -60) blocks.shift();
      while (coins.length && coins[0].x < -60) coins.shift();
      rect(px, 0, G, W, H - G, hsl(t * 20 + 220, 0.25));
      for (let x = -((n * V) % 80); x < W; x += 80) rect(px, x, G + 24, 40, 6, hsl(t * 20 + 220, 0.4));
      for (const o of blocks) rect(px, o.x, G - o.h, 40, o.h, hsl(350 + t * 20, 0.6));
      for (const c of coins) if (!c.got) disc(px, c.x, c.y, 13, hsl(50, 0.6));
      rect(px, 140, me.y, S, S, hsl(t * 40 + 120, 0.6));
    };
  },
  ring(rand) {
    const cx = W / 2, cy = H / 2, R = 290;
    const ball = (i) => ({ x: cx + (rand() - 0.5) * 120, y: cy - 80 * rand(), vx: (rand() - 0.5) * 9, vy: 0, r: 14, h: i * 97 + rand() * 60 });
    const balls = [0, 1, 2].map(ball);
    return (t, hit, px) => {
      for (let s = 0; s < 4; s++) {
        balls.forEach((b, i) => {
          b.vy += 0.09 / 4 * 2; b.x += b.vx / 4; b.y += b.vy / 4;
          const dx = b.x - cx, dy = b.y - cy, d = Math.hypot(dx, dy);
          if (d + b.r < R - 5) return;
          const nx = dx / d, ny = dy / d, vn = b.vx * nx + b.vy * ny;
          b.x = cx + nx * (R - 5 - b.r); b.y = cy + ny * (R - 5 - b.r);
          if (vn <= 0) return;
          b.vx -= 2 * vn * nx; b.vy -= 2 * vn * ny;
          const v = Math.hypot(b.vx, b.vy), k = Math.min(11, Math.max(6, v * 1.01)) / v;
          b.vx = b.vx * k + (rand() - 0.5) * 0.6; b.vy *= k; b.h += 23; b.r += 1.2;
          if (vn > 0.8) hit((b.h % 360) / 360);
          if (b.r > 95) balls[i] = ball(i);
        });
      }
      circle(px, cx, cy, R, 6, hsl(t * 40, 0.65));
      balls.forEach((b) => { disc(px, b.x, b.y, b.r + 3, [255, 255, 255]); disc(px, b.x, b.y, b.r, hsl(b.h)); });
    };
  },
  plinko(rand) {
    const pegs = [], balls = [];
    for (let row = 0; row < 7; row++) for (let c = 0; c < 9; c++) pegs.push({ x: 40 + c * 80 + (row % 2 ? 40 : 0), y: 110 + row * 72, glow: 0 });
    let n = 0;
    return (t, hit, px) => {
      if (n++ % 9 === 0 && balls.length < 40) balls.push({ x: W / 2 + (rand() - 0.5) * 420, y: -15, vx: (rand() - 0.5) * 2, vy: 0, r: 11 + rand() * 5, h: t * 60 + rand() * 60 });
      for (let s = 0; s < 3; s++) {
        for (const b of balls) {
          b.vy += 0.09; b.x += b.vx / 3; b.y += b.vy / 3;
          if (b.x < b.r || b.x > W - b.r) { b.x = Math.min(W - b.r, Math.max(b.r, b.x)); b.vx *= -0.8; }
          for (const p of pegs) {
            const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy) || 0.01, m = b.r + 10;
            if (d >= m) continue;
            const nx = dx / d, ny = dy / d, vn = b.vx * nx + b.vy * ny;
            b.x = p.x + nx * m; b.y = p.y + ny * m;
            if (vn < 0) { b.vx -= 1.6 * vn * nx; b.vy -= 1.6 * vn * ny; b.vx += (rand() - 0.5) * 0.4; if (vn < -1.2) { hit(1 - p.y / H); p.glow = 1; } }
          }
        }
      }
      for (let i = balls.length - 1; i >= 0; i--) if (balls[i].y > H + 30) balls.splice(i, 1);
      for (const p of pegs) { disc(px, p.x, p.y, 10 + p.glow * 4, hsl(p.y * 0.5 + t * 30, 0.45 + p.glow * 0.35)); p.glow *= 0.85; }
      for (const b of balls) disc(px, b.x, b.y, b.r, hsl(b.h));
    };
  },
  // 16 pendulums with whole numbers of swings per minute: the pattern repeats exactly every 60 s.
  wave() {
    const last = [];
    return (t, hit, px) => {
      for (let i = 0; i < 16; i++) {
        const x = W / 2 + Math.sin((2 * Math.PI * t * (26 + i)) / 60) * 290, y = 35 + i * 38;
        if (last[i] !== undefined && (last[i] < W / 2) !== (x < W / 2)) hit(1 - i / 16);
        last[i] = x;
        disc(px, x, y, 16, hsl(i * 22 + t * 12));
      }
    };
  },
  orbit() {
    let beat = 0;
    return (t, hit, px) => {
      for (let i = 0; i < 12; i++) {
        const r = 30 + i * 23, a = (2 * Math.PI * t * (14 - i)) / 60 * 2;
        for (let k = 0; k < 3; k++) disc(px, W / 2 + Math.cos(a + k * 2.0944) * r, H / 2 + Math.sin(a + k * 2.0944) * r, 6 + i * 0.9, hsl(i * 30 + k * 40 + t * 24));
      }
      if (Math.floor(t * 3) !== beat) { beat = Math.floor(t * 3); hit((beat % 8) / 8); }
    };
  },
  // A ball bounces inside a disc; every bounce lays bricks where it hit, so its space shrinks until it is trapped.
  bricks(rand) {
    const cx = W / 2, cy = H / 2, R = 300, BR = 9;
    const shade = new Uint8Array(W * H), brick = new Uint8Array(W * H); // shade: the brick or mortar grey of each pixel in the disc
    for (let i = 0; i < W * H; i++) {
      const x = (i % W) - cx, y = Math.floor(i / W) - cy, r = Math.hypot(x, y);
      if (r > R) continue;
      const row = Math.floor(r / 13), a = ((Math.atan2(y, x) + Math.PI) * r) / 26 + row * 0.5;
      shade[i] = r / 13 - row < 0.16 || a - Math.floor(a) < 0.07 ? 55 : 205 + ((row * 7 + Math.floor(a) * 13) % 40);
    }
    let free, total, ball, hue, over;
    const reset = () => {
      free = 0;
      for (let i = 0; i < W * H; i++) { brick[i] = shade[i] && Math.hypot((i % W) - cx, Math.floor(i / W) - cy) > R - 14 ? 1 : 0; if (shade[i] && !brick[i]) free++; }
      total = free; const a = rand() * 2 * Math.PI; ball = { x: cx, y: cy, vx: Math.cos(a) * 11, vy: Math.sin(a) * 11 }; hue = rand() * 360; over = 0;
      for (let k = 0; k < 5; k++) { const b = rand() * 2 * Math.PI; lay(cx + Math.cos(b) * (R - 20), cy + Math.sin(b) * (R - 20), 45 + rand() * 30); } // a few bumps to start with
    };
    // Where bricks touch a ball at x, y: a vector pointing away from them, and how many brick pixels it covers.
    const touch = (bx, by) => {
      let nx = 0, ny = 0, n = 0;
      for (let dy = -BR - 1; dy <= BR + 1; dy += 2) for (let dx = -BR - 1; dx <= BR + 1; dx += 2) {
        const x = Math.round(bx + dx), y = Math.round(by + dy);
        if (dx * dx + dy * dy <= (BR + 1) ** 2 && (x < 0 || y < 0 || x >= W || y >= H || brick[y * W + x] || !shade[y * W + x])) { nx -= dx; ny -= dy; n++; }
      }
      return [nx, ny, n];
    };
    const open = (x, y) => {
      for (let r = 0; r <= 150; r += 3) for (let a = 0; a < 2 * Math.PI; a += r ? 3 / r : 7) { const p = [x + Math.cos(a) * r, y + Math.sin(a) * r]; if (!touch(...p)[2]) return p; }
      return null;
    };
    const lay = (x0, y0, LAY) => { // bricks around the hit (the ball is pushed out of them after)
      for (let y = Math.max(0, Math.floor(y0 - LAY)); y <= Math.min(H - 1, y0 + LAY); y++) for (let x = Math.max(0, Math.floor(x0 - LAY)); x <= Math.min(W - 1, x0 + LAY); x++) {
        const i = y * W + x;
        if (shade[i] && !brick[i] && Math.hypot(x - x0, y - y0) < LAY) { brick[i] = 1; free--; }
      }
    };
    reset();
    return (t, hit, px) => {
      if (over && ++over > 45) reset();
      for (let s = 0; s < 4 && !over; s++) {
        ball.x += ball.vx / 4; ball.y += ball.vy / 4;
        let [nx, ny] = touch(ball.x, ball.y);
        const l = Math.hypot(nx, ny);
        if (!l) continue;
        nx /= l; ny /= l;
        const vn = ball.vx * nx + ball.vy * ny;
        if (vn >= 0) continue;
        ball.vx -= 2 * vn * nx; ball.vy -= 2 * vn * ny;
        const turn = (rand() - 0.5) * 0.3, c = Math.cos(turn), q = Math.sin(turn);
        [ball.vx, ball.vy] = [ball.vx * c - ball.vy * q, ball.vx * q + ball.vy * c];
        ball.x += nx * 1.5; ball.y += ny * 1.5;
        const size = 12 + 44 * (free / total); // big while there is room, small at the end: a round lasts about a minute
        lay(ball.x - nx * BR, ball.y - ny * BR, size);
        const spot = open(ball.x, ball.y); // out of the new bricks, to the nearest open place
        if (spot) [ball.x, ball.y] = spot;
        hit(Math.min(0.95, 1 - free / total));
        if (!spot || free < 4500) { over = 1; hit(1); } // trapped
      }
      for (let i = 0; i < W * H; i++) if (brick[i]) { const v = over && (over >> 2) % 2 ? Math.min(255, shade[i] + 40) : shade[i]; px[i * 3] = v; px[i * 3 + 1] = v; px[i * 3 + 2] = v; }
      circle(px, cx, cy, R + 2, 3, [235, 235, 235]);
      disc(px, ball.x, ball.y, BR, hsl(hue + t * 15, 0.55));
    };
  },
  // Orbs drop into a spiked bowl from almost the same spot; tiny differences grow into totally different paths.
  orbs(rand) {
    const cx = W / 2, cy = H / 2 + 30, R = 260, TAU = 2 * Math.PI, open = (a) => a > -Math.PI / 2 && a < -0.15; // the bowl's opening: top right
    let balls = [], n = 0, round = 0;
    const drop = (i) => ({ x: cx + 150 + i * 0.6 + rand() * 0.2, y: cy - R - 40, vx: -1.2, vy: 0, trail: [], i });
    return (t, hit, px) => {
      if (n % 600 === 0) { balls = []; round++; }
      if (n++ % 600 < 6 * 12 && n % 12 === 1) balls.push(drop(balls.length));
      for (const b of balls) for (let s = 0; s < 3; s++) {
        b.vy += 0.25 / 3; b.x += b.vx / 3; b.y += b.vy / 3;
        const dx = b.x - cx, dy = b.y - cy, d = Math.hypot(dx, dy);
        if (d < R - 9 || d > R + 12 || open(Math.atan2(dy, dx))) continue;
        const nx = dx / d, ny = dy / d, vn = b.vx * nx + b.vy * ny;
        if (vn <= 0) continue;
        b.vx -= 1.96 * vn * nx; b.vy -= 1.96 * vn * ny; b.x = cx + nx * (R - 9); b.y = cy + ny * (R - 9);
        if (vn > 2) hit(((Math.atan2(dy, dx) + Math.PI) / TAU + b.i * 0.07) % 1);
      }
      for (const b of balls) { b.trail.push([b.x, b.y]); if (b.trail.length > 70) b.trail.shift(); if (b.y > H + 60 || b.x < -60 || b.x > W + 60) Object.assign(b, drop(b.i), { trail: [] }); }
      const wall = hsl(round * 120 + t * 8, 0.55);
      for (let a = -Math.PI; a < Math.PI; a += 0.008) if (!open(a)) disc(px, cx + Math.cos(a) * (R + 4), cy + Math.sin(a) * (R + 4), 3, wall);
      for (let a = -Math.PI + 0.06; a < Math.PI; a += 0.19) {
        if (open(a) || open(a - 0.05) || open(a + 0.05)) continue;
        tri(px, cx + Math.cos(a - 0.05) * (R + 2), cy + Math.sin(a - 0.05) * (R + 2), cx + Math.cos(a + 0.05) * (R + 2), cy + Math.sin(a + 0.05) * (R + 2), cx + Math.cos(a) * (R - 16), cy + Math.sin(a) * (R - 16), [230, 30, 40]);
      }
      for (const b of balls) {
        b.trail.forEach(([x, y], k) => disc(px, x, y, 2.5, hsl(b.i * 55 + k * 5 + t * 40, 0.6), k / b.trail.length));
        disc(px, b.x, b.y, 10, [240, 240, 240]); disc(px, b.x, b.y, 8, [150, 150, 155]);
      }
    };
  },
  // A glowing ball inside a spiral of thin rings: each bounce cuts a gap, and slowly it digs its way out.
  spiral(rand) {
    const cx = W / 2, cy = H / 2, N = 42, R0 = 52, GAP = 6, CELLS = 240, TAU = 2 * Math.PI, ring = new Int8Array(W * H).fill(-1), cell = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const x = (i % W) - cx, y = Math.floor(i / W) - cy, r = Math.hypot(x, y), k = Math.round((r - R0) / GAP);
      if (k >= 0 && k < N && Math.abs(r - (R0 + k * GAP)) < 1.3) { ring[i] = k; cell[i] = Math.floor(((Math.atan2(y, x) + Math.PI) / TAU) * CELLS) % CELLS; }
    }
    const colors = [[[150, 40, 30], [200, 190, 110]], [[40, 60, 160], [150, 220, 230]], [[110, 30, 130], [240, 170, 210]]];
    let alive, ball, trail, over, look, age, round = Math.floor(rand() * 3);
    const reset = () => {
      const twist = 0.3 + rand() * 0.2, start = rand() * CELLS;
      alive = Array.from({ length: N }, (_, k) => Uint8Array.from({ length: CELLS }, (_, c) => (Math.abs(((c - start - k * twist * (CELLS / TAU) + CELLS * 10) % CELLS) - CELLS / 2) > CELLS * 0.47 ? 0 : 1)));
      const a = rand() * TAU; ball = { x: cx, y: cy, vx: Math.cos(a) * 8, vy: Math.sin(a) * 8 }; trail = []; over = 0; age = 0; look = colors[round++ % 3];
    };
    reset();
    return (t, hit, px) => {
      if (over && ++over > 40) reset();
      age++;
      for (let s = 0; s < 4 && !over; s++) {
        ball.x += ball.vx / 4; ball.y += ball.vy / 4;
        const dx = ball.x - cx, dy = ball.y - cy, d = Math.hypot(dx, dy), c = Math.floor(((Math.atan2(dy, dx) + Math.PI) / TAU) * CELLS) % CELLS;
        if (d > R0 + N * GAP + 20) { over = 1; hit(1); break; }
        for (let k = Math.max(0, Math.round((d - 8 - R0) / GAP)); k <= Math.min(N - 1, Math.round((d + 8 - R0) / GAP)); k++) {
          const rk = R0 + k * GAP, nx = dx / d, ny = dy / d, vn = ball.vx * nx + ball.vy * ny;
          if (Math.abs(d - rk) > 7 || !alive[k][c] || (d < rk ? vn <= 0 : vn >= 0)) continue;
          ball.vx -= 2 * vn * nx; ball.vy -= 2 * vn * ny;
          const turn = (rand() - 0.5) * 0.9, co = Math.cos(turn), si = Math.sin(turn); // never the same line twice
          [ball.vx, ball.vy] = [ball.vx * co - ball.vy * si, ball.vx * si + ball.vy * co];
          const wide = Math.min(40, 9 + Math.floor(age / 38)); // cuts grow as the round goes on: out in about a minute
          for (let j = -wide; j <= wide; j++) { alive[k][(c + j + CELLS) % CELLS] = 0; if (k + 1 < N && Math.abs(j) < 4) alive[k + 1][(c + j + CELLS) % CELLS] = 0; } // cut a gap where it hit, and nick the next ring
          for (const r of [k, k + 1]) if (r < N && alive[r].reduce((x, y) => x + y, 0) < CELLS * 0.76) alive[r].fill(0); // a ring cut too much breaks away
          hit(k / N);
          break;
        }
      }
      trail.push([ball.x, ball.y]); if (trail.length > 14) trail.shift();
      for (let i = 0; i < W * H; i++) {
        const k = ring[i];
        if (k < 0 || !alive[k][cell[i]]) continue;
        const f = k / N; for (let ch = 0; ch < 3; ch++) px[i * 3 + ch] = look[0][ch] + (look[1][ch] - look[0][ch]) * f;
      }
      trail.forEach(([x, y], k) => disc(px, x, y, 3 + k * 0.3, [255, 235, 90], (k / trail.length) * 0.5));
      disc(px, ball.x, ball.y, 22, [255, 240, 120], 0.18); disc(px, ball.x, ball.y, 14, [255, 240, 120], 0.3); disc(px, ball.x, ball.y, 7, [255, 250, 160]);
    };
  },
  // Rings with turning gaps and a clock: the ball has 60 seconds to get out. The clock turns red as time runs out.
  // seconds: the clip's length, so the clock reaches zero when the clip ends.
  countdown(rand, seconds = 60) {
    const cx = W / 2, cy = H / 2 - 30, N = 22, R0 = 70, GAP = 10, TAU = 2 * Math.PI, LIMIT = Math.max(15, Math.min(60, seconds)), mod = (a) => ((a % TAU) + TAU) % TAU;
    const radius = new Float32Array(W * H), angle = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) { const x = (i % W) - cx, y = Math.floor(i / W) - cy; radius[i] = Math.hypot(x, y); angle[i] = Math.atan2(y, x); }
    const looks = [[[255, 255, 255], [150, 20, 30]], [[255, 170, 255], [140, 90, 230]]];
    let rings, ball, start, over, stuck, bits = [], round = Math.floor(rand() * 2), look;
    const reset = (t) => {
      look = looks[round++ % 2]; const a0 = rand() * TAU;
      rings = Array.from({ length: N }, (_, i) => ({ r: R0 + i * GAP, a: a0 + i * 0.4, v: (i % 2 ? -1 : 1) * (0.012 + i * 0.0007), half: 0.5, color: look[0].map((c, ch) => c + ((look[1][ch] - c) * i) / N) }));
      ball = { x: cx, y: cy, vx: (rand() - 0.5) * 6, vy: -3 }; start = t; over = 0; stuck = 0;
    };
    reset(0);
    return (t, hit, px) => {
      if (over && t - over > 1.2) reset(t);
      const left = Math.max(0, LIMIT - (t - start));
      if (!over && !left) { over = t; hit(0); }
      for (const o of rings) o.a += o.v;
      for (let s = 0; s < 4 && !over; s++) {
        ball.vy += 0.045; ball.x += ball.vx / 4; ball.y += ball.vy / 4;
        const o = rings[0], dx = ball.x - cx, dy = ball.y - cy, d = Math.hypot(dx, dy);
        if (!o) { if (d > R0 + N * GAP + 30) { over = t; hit(1); } continue; }
        if (d + 7 < o.r) continue;
        if (Math.abs(mod(Math.atan2(dy, dx) - o.a + Math.PI) - Math.PI) < o.half) {
          for (let k = 0; k < 70; k++) { const a = rand() * TAU; bits.push({ x: cx + Math.cos(a) * o.r, y: cy + Math.sin(a) * o.r, vx: (rand() - 0.5) * 2, vy: rand() * -1, life: 1, color: o.color }); }
          rings.shift(); stuck = 0; hit(1 - rings.length / N); continue;
        }
        const nx = dx / d, ny = dy / d, vn = ball.vx * nx + ball.vy * ny;
        ball.x = cx + nx * (o.r - 7); ball.y = cy + ny * (o.r - 7);
        if (vn <= 0) continue;
        ball.vx -= 2 * vn * nx; ball.vy -= 2 * vn * ny;
        const k = Math.min(9, Math.max(5, Math.hypot(ball.vx, ball.vy))) / Math.hypot(ball.vx, ball.vy); ball.vx *= k; ball.vy *= k;
        if (vn > 1.5) hit(0.2 + 0.3 * rand());
      }
      const first = N - rings.length;
      for (let i = 0; i < W * H; i++) {
        const n = Math.round((radius[i] - R0) / GAP);
        if (n < first || n >= N || Math.abs(radius[i] - (R0 + n * GAP)) > 1.8) continue;
        const o = rings[n - first];
        if (Math.abs(mod(angle[i] - o.a + Math.PI) - Math.PI) < o.half) continue;
        px[i * 3] = o.color[0]; px[i * 3 + 1] = o.color[1]; px[i * 3 + 2] = o.color[2];
      }
      bits = bits.filter((b) => (b.life -= 0.025) > 0);
      for (const b of bits) { b.vy += 0.15; b.x += b.vx; b.y += b.vy; disc(px, b.x, b.y, 1.6, b.color, b.life); }
      disc(px, ball.x, ball.y, 7, [110, 240, 255]);
      const f = left / LIMIT, clock = `${String(Math.floor(left)).padStart(2, '0')}:${String(Math.floor((left % 1) * 100)).padStart(2, '0')}`;
      text(px, clock, W / 2 - 87, H - 72, 6, f > 0.66 ? [255, 255, 255] : f > 0.4 ? [255, 230, 60] : f > 0.2 ? [255, 150, 40] : [255, 50, 50]);
    };
  },
  // Marbles roll down zigzag ramps, fall off the low end onto the next one, and start again at the top.
  marble(rand) {
    const ramps = Array.from({ length: 6 }, (_, i) => { const y = 70 + i * 92; return i % 2 ? [W - 40, y, 190, y + 78] : [40, y, W - 190, y + 78]; });
    const balls = [];
    let n = 0;
    return (t, hit, px) => {
      if (n++ % 22 === 0 && balls.length < 14) balls.push({ x: 70 + rand() * 30, y: 20, vx: 0.5, vy: 0, r: 13, h: rand() * 360 });
      for (const b of balls) for (let s = 0; s < 3; s++) {
        b.vy += 0.3 / 3; b.x += b.vx / 3; b.y += b.vy / 3;
        ramps.forEach(([x1, y1, x2, y2], i) => {
          const dx = x2 - x1, dy = y2 - y1, k = Math.max(0, Math.min(1, ((b.x - x1) * dx + (b.y - y1) * dy) / (dx * dx + dy * dy))), qx = x1 + dx * k, qy = y1 + dy * k;
          const ex = b.x - qx, ey = b.y - qy, d = Math.hypot(ex, ey) || 0.01;
          if (d > b.r + 5) return;
          const nx = ex / d, ny = ey / d, vn = b.vx * nx + b.vy * ny;
          b.x = qx + nx * (b.r + 5); b.y = qy + ny * (b.r + 5);
          if (vn < 0) { b.vx -= 1.35 * vn * nx; b.vy -= 1.35 * vn * ny; b.vx *= 0.999; if (vn < -2.5) hit(1 - i / 6); }
        });
        if (b.x < b.r) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.6; }
        if (b.x > W - b.r) { b.x = W - b.r; b.vx = -Math.abs(b.vx) * 0.6; }
      }
      for (const b of balls) if (b.y > H + 30) Object.assign(b, { x: 70 + rand() * 30, y: 20, vx: 0.5, vy: 0, h: (b.h + 47) % 360 });
      ramps.forEach(([x1, y1, x2, y2], i) => { for (let k = 0; k <= 1; k += 0.006) disc(px, x1 + (x2 - x1) * k, y1 + (y2 - y1) * k, 5, hsl(200 + i * 25, 0.55)); });
      for (const b of balls) { disc(px, b.x, b.y, b.r, hsl(b.h, 0.55)); disc(px, b.x - 4, b.y - 4, 4, [255, 255, 255], 0.6); }
    };
  },
  // Mixed balls fall onto a belt that carries each one to the tube of its colour; full tubes empty and it starts over.
  sort(rand) {
    const TUBES = 4, R = 15, tx = (i) => 120 + i * ((W - 240) / (TUBES - 1)), FLOOR = 600, CAP = 11, hue = [0, 120, 210, 50];
    let stack = Array.from({ length: TUBES }, () => 0), balls = [], n = 0, flash = 0;
    return (t, hit, px) => {
      if (n++ % 14 === 0 && !flash) { const c = Math.floor(rand() * TUBES); balls.push({ c, x: W / 2, y: -20, vy: 0, stage: 0 }); }
      for (const b of balls) {
        if (b.stage === 0) { b.y += 9; if (b.y >= 150) { b.y = 150; b.stage = 1; } }
        else if (b.stage === 1) { const d = tx(b.c) - b.x; b.x += Math.sign(d) * Math.min(Math.abs(d), 11); if (Math.abs(d) < 1) b.stage = 2; }
        else if (b.stage === 2) {
          b.vy += 0.8; b.y += b.vy; const top = FLOOR - R - stack[b.c] * 2 * R;
          if (b.y >= top) { b.y = top; b.stage = 3; stack[b.c]++; hit(stack[b.c] / CAP); if (stack[b.c] >= CAP) flash = 1; }
        }
      }
      if (flash && ++flash > 40) { stack = stack.map(() => 0); balls = balls.filter((b) => b.stage < 3); flash = 0; hit(1); }
      rect(px, 0, 140 + R + 2, W, 10, [90, 90, 100]); // the belt
      for (let x = -((n * 11) % 40); x < W; x += 40) rect(px, x, 140 + R + 4, 20, 6, [140, 140, 150]);
      for (let i = 0; i < TUBES; i++) {
        const x = tx(i), glow = flash && stack[i] >= CAP && (flash >> 2) % 2;
        rect(px, x - R - 8, FLOOR - CAP * 2 * R - 10, 4, CAP * 2 * R + 14, glow ? [255, 255, 255] : [200, 200, 210]);
        rect(px, x + R + 4, FLOOR - CAP * 2 * R - 10, 4, CAP * 2 * R + 14, glow ? [255, 255, 255] : [200, 200, 210]);
        rect(px, x - R - 8, FLOOR + 4, 2 * R + 16, 4, [200, 200, 210]);
        disc(px, x, FLOOR + 30, 9, hsl(hue[i], 0.55));
      }
      for (const b of balls) disc(px, b.x, b.y, R - 1, hsl(hue[b.c], 0.55));
    };
  },
  // Four numbered balls race down through pegs: the first over the line wins a point; the score stays on top.
  ballrace(rand) {
    const pegs = [], hue = [0, 210, 120, 50], score = [0, 0, 0, 0], LINE = H - 46;
    for (let row = 0; row < 8; row++) for (let c = 0; c < 9; c++) pegs.push({ x: 40 + c * 80 + (row % 2 ? 40 : 0), y: 130 + row * 56, glow: 0 });
    let balls, won, wait = 0;
    const reset = () => { balls = hue.map((h, i) => ({ i, x: W / 2 - 45 + i * 30 + (rand() - 0.5) * 4, y: 50, vx: (rand() - 0.5) * 1.5, vy: 0, r: 14 })); won = -1; };
    reset();
    return (t, hit, px) => {
      if (won >= 0 && ++wait > 50) { wait = 0; reset(); }
      for (let s = 0; s < 3 && won < 0; s++) for (const b of balls) {
        b.vy += 0.09; b.x += b.vx / 3; b.y += b.vy / 3;
        if (b.x < b.r || b.x > W - b.r) { b.x = Math.min(W - b.r, Math.max(b.r, b.x)); b.vx *= -0.8; }
        for (const p of pegs) {
          const dx = b.x - p.x, dy = b.y - p.y, d = Math.hypot(dx, dy) || 0.01, m = b.r + 8;
          if (d >= m) continue;
          const nx = dx / d, ny = dy / d, vn = b.vx * nx + b.vy * ny;
          b.x = p.x + nx * m; b.y = p.y + ny * m;
          if (vn < 0) { b.vx -= 1.6 * vn * nx; b.vy -= 1.6 * vn * ny; b.vx += (rand() - 0.5) * 0.5; if (vn < -1) { p.glow = 1; hit(b.i / 4 + 0.1); } }
        }
        for (const o of balls) { if (o === b) continue; const dx = b.x - o.x, dy = b.y - o.y, d = Math.hypot(dx, dy); if (d && d < 2 * b.r) { b.x += (dx / d) * (2 * b.r - d) / 2; b.y += (dy / d) * (2 * b.r - d) / 2; } }
        if (b.y > LINE && won < 0) { won = b.i; score[b.i]++; hit(1); }
      }
      for (let x = 0; x < W; x += 20) rect(px, x, LINE, 10, 6, [240, 240, 240]);
      for (const p of pegs) { disc(px, p.x, p.y, 7 + p.glow * 3, [200 + p.glow * 55, 200 + p.glow * 55, 210]); p.glow *= 0.85; }
      for (const b of balls) { disc(px, b.x, b.y, b.r + 2, won === b.i && (wait >> 2) % 2 ? [255, 255, 255] : [20, 20, 30]); disc(px, b.x, b.y, b.r, hsl(hue[b.i], 0.55)); }
      score.forEach((v, i) => { disc(px, 120 + i * 160, 26, 10, hsl(hue[i], 0.55)); text(px, String(v), 140 + i * 160, 12, 4, [240, 240, 240]); });
    };
  },
  // Four squares race through a maze to the checkered finish while a flood fills it from the start behind them.
  race(rand) {
    const C = 9, Rw = 8, S = 64, X0 = (W - C * S) / 2, Y0 = (H - Rw * S) / 2, T = 12, TEAM = [[230, 50, 60], [50, 110, 235], [40, 170, 90], [240, 200, 40]];
    let open, dist, path, racers, level, start, won, round = 0;
    const id = (c, r) => r * C + c, at = (k) => [X0 + (k % C) * S + S / 2, Y0 + Math.floor(k / C) * S + S / 2];
    const reset = (t) => {
      open = Array.from({ length: C * Rw }, () => new Set()); // the cells each cell opens to
      const seen = new Set([id(0, Rw - 1)]), stack = [id(0, Rw - 1)];
      while (stack.length) { // a random maze: walk until stuck, then step back
        const k = stack.at(-1), c = k % C, r = Math.floor(k / C);
        const next = [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]].filter(([x, y]) => x >= 0 && y >= 0 && x < C && y < Rw && !seen.has(id(x, y)));
        if (!next.length) { stack.pop(); continue; }
        const [x, y] = next[Math.floor(rand() * next.length)], j = id(x, y);
        open[k].add(j); open[j].add(k); seen.add(j); stack.push(j);
      }
      for (let n = 0; n < 6; n++) { const k = Math.floor(rand() * C * Rw), j = k % C < C - 1 ? k + 1 : k - 1; open[k].add(j); open[j].add(k); } // a few loops, so racers can pass each other
      dist = new Array(C * Rw).fill(Infinity); dist[id(0, Rw - 1)] = 0; const q = [id(0, Rw - 1)], from = {};
      while (q.length) { const k = q.shift(); for (const j of open[k]) if (dist[j] === Infinity) { dist[j] = dist[k] + 1; from[j] = k; q.push(j); } }
      path = [id(C - 1, 0)]; while (path[0] !== id(0, Rw - 1)) path.unshift(from[path[0]]);
      racers = TEAM.map((color, i) => ({ color, p: 0, v: 1.6 + rand() * 0.5, lane: (i - 1.5) * 8, out: false, trail: [] }));
      level = -1.5; start = t; won = null; round++;
    };
    reset(0);
    return (t, hit, px) => {
      if ((won !== null || racers.every((r) => r.out)) && t - (won ?? t) > 2.5) reset(t);
      if (won === null && racers.every((r) => r.out)) won = t;
      const order = racers.filter((r) => !r.out).sort((a, b) => b.p - a.p)[0];
      if (won === null) {
        level += (1 / 30) * (0.9 + (t - start) * 0.01);
        for (const r of racers) {
          if (r.out) continue;
          if (rand() < 0.03) r.v = 1.4 + rand() * 0.8; // surges and slowdowns
          r.p = Math.min(path.length - 1, r.p + r.v / 30);
          if (dist[path[Math.floor(r.p)]] < level - 0.4) { r.out = true; hit(0.05); }
          if (r.p >= path.length - 1) { won = t; hit(1); }
        }
        const lead = racers.filter((r) => !r.out).sort((a, b) => b.p - a.p)[0];
        if (lead && order && lead !== order) hit(0.5);
      }
      rect(px, 0, 0, W, H, [165, 165, 170]);
      rect(px, X0 - T / 2, Y0 - T / 2, C * S + T, Rw * S + T, [70, 70, 80]);
      const flood = hsl(250 + round * 40, 0.4), floor = (k) => (dist[k] < level ? flood : [228, 228, 222]);
      for (let k = 0; k < C * Rw; k++) {
        const [x, y] = at(k), col = floor(k);
        rect(px, x - S / 2 + T / 2, y - S / 2 + T / 2, S - T, S - T, col);
        for (const j of open[k]) if (j > k) { // the corridor between two open cells
          const [x2, y2] = at(j), both = dist[k] < level && dist[j] < level ? flood : [228, 228, 222];
          if (x !== x2) rect(px, Math.min(x, x2), y - S / 2 + T / 2, S, S - T, both); else rect(px, x - S / 2 + T / 2, Math.min(y, y2), S - T, S, both);
        }
      }
      const [fx, fy] = at(id(C - 1, 0));
      for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) rect(px, fx - 20 + a * 10, fy - 20 + b * 10, 10, 10, (a + b) % 2 ? [20, 20, 20] : [245, 245, 245]);
      for (const r of racers) {
        const k = Math.floor(r.p), f = r.p - k, [x1, y1] = at(path[k]), [x2, y2] = at(path[Math.min(path.length - 1, k + 1)]);
        const x = x1 + (x2 - x1) * f + (y1 !== y2 ? r.lane : 0), y = y1 + (y2 - y1) * f + (x1 !== x2 ? r.lane : 0);
        if (!r.out) { r.trail.push([x, y]); if (r.trail.length > 10) r.trail.shift(); }
        r.trail.forEach(([tx, ty], n) => disc(px, tx, ty, 2 + n * 0.5, r.color, (n / r.trail.length) * 0.6));
        const c = r.out ? [120, 120, 125] : won !== null && r.p >= path.length - 1 && Math.floor(t * 6) % 2 ? [255, 255, 255] : r.color;
        rect(px, x - 9, y - 9, 18, 18, c); rect(px, x - 7, y - 7, 14, 3, c.map((v) => Math.min(255, v + 70)));
      }
    };
  },
};

// Yields RGB frames; sounds collects { t, pitch }.
export function* frames(kind, seed, seconds, sounds = [], tint = 0, options = null) {
  TINT = tint;
  const o = kind === 'custom' ? splitOptions(options) : SPLIT_STYLES[kind];
  const step = o ? SPLIT_SCENES[o.type](rng(seed), seconds, o) : SCENES[kind](rng(seed), seconds), px = new Uint8ClampedArray(W * H * 3), keep = { runner: 0, bricks: 0, orbs: 0, race: 0, sort: 0, marble: 0.4, ballrace: 0.55, escape: 0.5, countdown: 0.5, spiral: 0.6, plinko: 0.72 }[kind] ?? 0.86; // how much of the last frame stays (motion blur)
  for (let n = 0; n < seconds * FPS; n++) {
    if (!o) for (let i = 0; i < px.length; i += 3) { px[i] = 10 + (px[i] - 10) * keep; px[i + 1] = 11 + (px[i + 1] - 11) * keep; px[i + 2] = 20 + (px[i + 2] - 20) * keep; }
    step(n / FPS, (pitch) => sounds.push({ t: n / FPS, pitch }), px);
    yield px;
  }
}

// Soft plucked notes on a pentatonic scale, so any mix of hits sounds pleasant.
export function wav(sounds, seconds) {
  const rate = 44100, out = new Float32Array(Math.ceil(seconds * rate)), scale = [0, 2, 4, 7, 9, 12, 14, 16, 19, 21, 24];
  for (const { t, pitch } of sounds) {
    const f = 261.6 * 2 ** (scale[Math.min(10, Math.floor(Math.max(0, pitch) * 11))] / 12), at = Math.floor(t * rate);
    for (let i = 0; i < rate * 0.5 && at + i < out.length; i++) out[at + i] += 0.16 * Math.sin((2 * Math.PI * f * i) / rate) * Math.exp(-i / (rate * 0.11));
  }
  const b = Buffer.alloc(44 + out.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + out.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(out.length * 2, 40);
  out.forEach((v, i) => b.writeInt16LE(Math.round(Math.tanh(v) * 32767), 44 + i * 2));
  return b;
}

async function main([kind, seed, seconds, output, tint, options]) {
  if (!KINDS[kind] && kind !== 'custom') throw new Error('Unknown kind');
  const ff = (args) => spawn('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true });
  const end = (p) => new Promise((resolve, reject) => { p.on('error', reject); p.on('close', (c) => (c ? reject(new Error(`ffmpeg ${c}`)) : resolve())); });
  const sounds = [], silent = `${output}.v.mp4`, sound = `${output}.wav`;
  const p = ff(['-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-f', 'mp4', silent]);
  const closed = end(p);
  for (const px of frames(kind, +seed, +seconds, sounds, +tint || 0, options ? JSON.parse(options) : null)) if (!p.stdin.write(Buffer.from(px))) await new Promise((r) => p.stdin.once('drain', r));
  p.stdin.end();
  await closed;
  fs.writeFileSync(sound, wav(sounds, +seconds));
  const m = ff(['-i', silent, '-i', sound, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-f', 'mp4', output]);
  m.stdin.end();
  await end(m);
  fs.rmSync(silent); fs.rmSync(sound);
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main(process.argv.slice(2)).catch((e) => { console.error(e.message); process.exit(1); });
