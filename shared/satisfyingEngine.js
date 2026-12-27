// Shared deterministic 1080x1920 procedural satisfying/ADHD physics engine.
// Runs identically in Browser Canvas2D, Web Worker (classic_char solver), and Node.js (@napi-rs/canvas -> FFmpeg).

export const W = 1080;
export const H = 1920;
export const CX = 540;
export const CY = 960;
export const FPS = 30;
const TAU = Math.PI * 2;

export function mulberry(a) {
  const f = function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  f.st = () => a;
  f.set = (v) => { a = v; };
  return f;
}

const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function hex2(h) {
  h = (h || '#ffffff').replace('#', '');
  if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return [parseInt(h.slice(0, 2), 16) || 0, parseInt(h.slice(2, 4), 16) || 0, parseInt(h.slice(4, 6), 16) || 0];
}
function mix(c1, c2, t) {
  const a = hex2(c1), b = hex2(c2);
  return `rgb(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))})`;
}
function rgba(h, a) {
  const c = hex2(h);
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`;
}
function hexRgb(h) { return hex2(h).map((v) => v / 255); }
function rgbHex(c) { return '#' + c.map((x) => Math.round(clamp(x, 0, 1) * 255).toString(16).padStart(2, '0')).join(''); }
function lumH(h) {
  const c = hexRgb(h).map((x) => (x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4)));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrastH(a, b) { const x = lumH(a), y = lumH(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
function mixH(a, b, k) { const x = hexRgb(a), y = hexRgb(b); return rgbHex(x.map((v, i) => v + (y[i] - v) * k)); }
export function hsl2hex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

export const PALS = {
  rainbow: ['#ff2d55', '#ff9500', '#ffd60a', '#34c759', '#00c7be', '#0a84ff', '#5e5ce6', '#bf5af2'],
  neon: ['#ff00e5', '#00f0ff', '#39ff14', '#fffb00', '#ff3d00', '#7c4dff'],
  pastel: ['#ffadad', '#ffd6a5', '#fdffb6', '#caffbf', '#9bf6ff', '#a0c4ff', '#bdb2ff', '#ffc6ff'],
  fire: ['#ff0000', '#ff4d00', '#ff9a00', '#ffd000', '#fff3b0'],
  ice: ['#e0fbfc', '#98f5ff', '#4cc9f0', '#4361ee', '#3a0ca3'],
  candy: ['#f72585', '#b5179e', '#7209b7', '#4361ee', '#4cc9f0', '#80ffdb'],
};

export const PAL_OPTS = {
  rainbow: 'Rainbow', neon: 'Neon', pastel: 'Pastel', fire: 'Fire', ice: 'Ice', candy: 'Candy', scheme: 'Matched color scheme',
};

// Curated harmonious 5-color palettes (MIT nice-color-palettes selection) + cosine palettes.
const NICE = [
  '69d2e7a7dbd8e0e4ccf38630fa6900', '774f38e08e79f1d4afece5cec5e0dc', '594f4f54798045ada89de0ade5fcc2',
  'e94e77d68189c6a49ac6e5d9f4ead5', '3fb8af7fc7afdad8a7ff9e9dff3d7f', 'ffffffcbe86bf2e9e11c140dcbe86b',
  '65564380bca3f6f7bde6ac27bf4d28', '00a8c640c0cbf9f2e7aee2398fbe00', '554236f77825d3ce3df1efa560b99a',
  'fad089ff9c5bf5634aed303c3b8183', 'ff4242f4fad2d4ee5ee1edb9f0f2eb', 'f8b195f67280c06c846c5b7b355c7d',
  'd1e751ffffff0000004dbce926ade4', '1b676b51954888c425bef202eafde6', '5e412ffcebb678c0a8f07818f0a830',
  'f04155ff823af2f26ffff7bd95cfb7', 'b3cc57ecf081ffbe40ef746fab3e5b', 'e8d5b70e2430fc3a51f5b349e8d5b9',
  'cc0c39e6781ec8cf02f8fcc11693a7', '230f2bf21d41ebebbcbce3c582b3ae', '1b325f9cc4e4e9f2f93a89c9f26c4f',
  'a1dbb2fee5adfaca66f7a541f45d4c', '046d8b3092922fb8ac93a42aecbe13', 'a70267f10c49fb6b41f6d86b339194',
  'caff42ebf7f8d0e0eb88abc249708a', '058789503d2ed54b1ae3a72ff0ecc9', 'c7fcd7d9d5a7d9ab91e6867aed4a6a',
  'f1396dfd6081f3ffebacc95f8f9924', '5cacc48cd19dcee879fcb653ff5254', 'ec4401cc9b2513cd4a7b6ed65e525c',
  '0411222590737fda89c8e98ee6f99d', '2d1b33f36a71ee887ae4e3919abc8a', '161616c94d65e7c04992b35a1f6764',
  '26251ceb0a44f2643df2a73da0e8b7', '029dafe5d599ffc219f07c19e32551', '1693a545b5c47ececaa0ded6c7ede8',
  'f2cc67f38264f400345f051f75baa8', '00ccbe09a6a39dbfafedebc9fcf9d8', '71dbd2eeffdbade4b5d0eaa3fff18c',
  '1f0310442433a3d95baae3abf6f0bc', '0fc3e80194bee2d397f07e13481800', '288d85b9d9b4d18e8fb05574f0a991',
  'aef055e0ffc325e4bc3f8978514442', 'e04891e1b7edf5e1e2d1e389b9de51', '4180abffffff8ab3cfbdd1dee4ebf0',
  'f9d423ede574e1f5c4add6bc79b7b4', 'f2502ccad17afcf59b91c494c42311', '0426082a5c0b808f12faedd9ea2a15',
  'f3d915e9e4bbbfd4b7a899071a1c27', '2f35599a5071e394a7f1bbbbe6d8cb', '31827c95c68ff7e9aafc8a80fd4e6d',
  'f26b7af0f2dcd9eb528ac7de87796f', '2b9eb385cc9cbcd9a0edf79efafad7', 'ff9934ffc018f8fef4cde54eb3c631',
  'fdf4b0a4dcb95bcebf32b9be2e97b7', '302727ba2d2df2511bf2861bc7c730', '332e1d5ac7aa9adcb9fafcd3efeba9',
].map((s) => s.match(/.{6}/g).map((h) => '#' + h));

function cosPal(r) {
  const a = [0.55, 0.55, 0.55], b = [0.45, 0.45, 0.45];
  const c = [0, 1, 2].map(() => 0.5 + r() * 1.2), d = [0, 1, 2].map(() => r());
  return [0, 1, 2, 3, 4].map((i) => {
    const t = i / 5 + r() * 0.05;
    return rgbHex([0, 1, 2].map((j) => a[j] + b[j] * Math.cos(TAU * (c[j] * t + d[j]))));
  });
}

function palOf(P, fallback) {
  return P.pal === 'scheme' && Array.isArray(P.palS) && P.palS.length ? P.palS : (PALS[P.pal] || PALS[fallback]);
}

function paint(scene, P, o, r) {
  const cols = SCENES[scene].params.filter((p) => p.t === 'col' && p.k !== 'fireCol');
  if (!cols.length) return;
  const pal = (r() < 0.75 ? NICE[(r() * NICE.length) | 0] : cosPal(r)).slice();
  for (let i = pal.length - 1; i > 0; i--) { const j = (r() * (i + 1)) | 0; [pal[i], pal[j]] = [pal[j], pal[i]]; }
  const dk = pal.slice().sort((x, y) => lumH(x) - lumH(y))[0];
  const bg = mixH(dk, '#000000', 0.86 + r() * 0.08);
  const fg = pal.filter((c) => contrastH(c, bg) >= 4);
  while (fg.length < 3) fg.push(mixH(pal[fg.length % pal.length], '#ffffff', 0.35 + 0.2 * fg.length));
  fg.sort((x, y) => lumH(y) - lumH(x));
  const ballCol = fg[0], rest = fg.slice(1);
  let k = 0;
  for (const p of cols) {
    if (p.k === 'bg') { o.bg = bg; continue; }
    if (p.k === 'ballCol') o.ballCol = ballCol;
    else if (p.k === 'trailCol') o.trailCol = mixH(ballCol, rest[0] || ballCol, 0.5);
    else o[p.k] = rest[(k++) % rest.length];
  }
  const pp = SCENES[scene].params.find((p) => p.k === 'pal' && p.opts && p.opts.scheme);
  if (pp && r() < 0.5) {
    o.pal = 'scheme';
    o.palS = fg.concat(fg.map((c) => mixH(c, '#ffffff', 0.3))).slice(0, 8);
  }
}

// Geometry & physics helpers
function angN(a) { a %= TAU; return a < 0 ? a + TAU : a; }
function inArc(a, s, len) { return angN(a - s) <= len; }
function reflect(o, nx, ny, e) {
  const d = o.vx * nx + o.vy * ny;
  if (d > 0) return false;
  o.vx -= (1 + e) * d * nx;
  o.vy -= (1 + e) * d * ny;
  return true;
}
function segHit(o, r, x1, y1, x2, y2, e) {
  const dx = x2 - x1, dy = y2 - y1, L = dx * dx + dy * dy;
  if (L < 1e-6) return false;
  let t = ((o.x - x1) * dx + (o.y - y1) * dy) / L;
  t = clamp(t, 0, 1);
  const px = x1 + dx * t, py = y1 + dy * t;
  let nx = o.x - px, ny = o.y - py;
  const d = Math.hypot(nx, ny);
  if (d >= r || d < 1e-6) return false;
  nx /= d; ny /= d;
  o.x = px + nx * r; o.y = py + ny * r;
  return reflect(o, nx, ny, e);
}
function limitSpeed(o, mn, mx) {
  const s = Math.hypot(o.vx, o.vy);
  if (s < 1e-6) { o.vx = mn; return; }
  if (s < mn) { o.vx *= mn / s; o.vy *= mn / s; }
  if (s > mx) { o.vx *= mx / s; o.vy *= mx / s; }
}
function collideBalls(arr, R, e) {
  const cell = Math.max(4, R * 2), g = new Map();
  for (let i = 0; i < arr.length; i++) {
    const b = arr[i], k = ((b.x / cell) | 0) * 4096 + ((b.y / cell) | 0);
    let l = g.get(k);
    if (!l) { l = []; g.set(k, l); }
    l.push(i);
  }
  for (let i = 0; i < arr.length; i++) {
    const a = arr[i], gx = (a.x / cell) | 0, gy = (a.y / cell) | 0;
    for (let ox = -1; ox <= 1; ox++) for (let oy = -1; oy <= 1; oy++) {
      const l = g.get((gx + ox) * 4096 + gy + oy);
      if (!l) continue;
      for (const j of l) {
        if (j <= i) continue;
        const b = arr[j];
        let dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy, m = a.r + b.r;
        if (d2 >= m * m || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        dx /= d; dy /= d;
        const ov = (m - d) / 2;
        a.x -= dx * ov; a.y -= dy * ov; b.x += dx * ov; b.y += dy * ov;
        const rv = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy;
        if (rv < 0) {
          const imp = -(1 + e) * rv / 2;
          a.vx -= imp * dx; a.vy -= imp * dy; b.vx += imp * dx; b.vy += imp * dy;
        }
      }
    }
  }
}
function bounceInCircle(o, R, e) {
  const dx = o.x - CX, dy = o.y - CY, d = Math.hypot(dx, dy);
  if (d <= R - o.r || d < 1e-6) return false;
  const nx = -dx / d, ny = -dy / d;
  o.x = CX - nx * (R - o.r); o.y = CY - ny * (R - o.r);
  return reflect(o, nx, ny, e);
}
function jitter(o, S, amt) {
  const a = (S.rng() - 0.5) * amt, c = Math.cos(a), s = Math.sin(a), vx = o.vx * c - o.vy * s;
  o.vy = o.vx * s + o.vy * c; o.vx = vx;
}
function particles(S, x, y, n, col, spd, life, grav) {
  for (let i = 0; i < n; i++) {
    const a = S.rng() * TAU, s = spd * (0.3 + S.rng() * 0.7);
    S.fx.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life, max: life, col, g: grav ?? 600, r: 2 + S.rng() * 3 });
  }
}
function stepFx(S, dt) {
  for (const p of S.fx) { p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.life -= dt; }
  S.fx = S.fx.filter((p) => p.life > 0);
}
function drawFx(ctx, S) {
  for (const p of S.fx) {
    if (p.h) continue;
    ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
    ctx.fillStyle = p.col;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function ev(S, v, k = 0) {
  if (S.events && S.events.length < 60000) S.events.push([+S.t.toFixed(3), +clamp(v, 0, 1).toFixed(2), k]);
}
function rrect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
function bg(ctx, P) { ctx.fillStyle = P.bg || '#000000'; ctx.fillRect(0, 0, W, H); }
function stars(ctx, S, n) {
  if (!S.st) {
    S.st = [];
    const r = mulberry(99);
    for (let i = 0; i < n; i++) S.st.push([r() * W, 240 + r() * 1440, r() * 2 + 0.5, r() * 6]);
  }
  for (const s of S.st) {
    ctx.globalAlpha = 0.25 + 0.25 * Math.sin(S.t * 2 + s[3]);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(s[0], s[1], s[2], s[2]);
  }
  ctx.globalAlpha = 1;
}
function trail(ctx, S, o, col, w, kind) {
  if (!o.tr || o.tr.length < 2) return;
  const tr = o.tr;
  if (kind === 'comet') {
    for (let i = 1; i < tr.length; i++) {
      const t = i / tr.length;
      ctx.strokeStyle = rgba(col, t * 0.85);
      ctx.lineWidth = w * t * 1.9;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(tr[i - 1][0], tr[i - 1][1]); ctx.lineTo(tr[i][0], tr[i][1]); ctx.stroke();
    }
  } else if (kind === 'ghost') {
    for (let i = 0; i < tr.length; i++) {
      const t = i / tr.length;
      ctx.globalAlpha = t * 0.35;
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.arc(tr[i][0], tr[i][1], w, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
function pushTrail(o, n) { (o.tr = o.tr || []).push([o.x, o.y]); if (o.tr.length > n) o.tr.shift(); }

// Default canvas factory (overridden in Node via makeCanvas parameter)
const defaultMakeCanvas = (w, h) => {
  if (typeof document !== 'undefined') {
    const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
  }
  return null;
};

function makeCacheHelpers(makeCanvas) {
  const mk = makeCanvas || defaultMakeCanvas;
  const SPR = new Map();
  const HALO = new Map();
  const ISPR = new Map();
  function sprite(col, r) {
    const k = col + '|' + Math.round(r * 2);
    let c = SPR.get(k);
    if (c) return c;
    const R = Math.ceil(r) + 2;
    c = mk(R * 2, R * 2);
    if (!c) return null;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(R - r * 0.35, R - r * 0.35, r * 0.1, R, R, r);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.28, col); g.addColorStop(1, col);
    x.fillStyle = g; x.beginPath(); x.arc(R, R, r, 0, TAU); x.fill();
    if (SPR.size > 400) SPR.clear();
    SPR.set(k, c);
    return c;
  }
  function drawBall(ctx, b) {
    const c = sprite(b.c, b.r);
    if (c) ctx.drawImage(c, b.x - c.width / 2, b.y - c.height / 2);
    else { ctx.fillStyle = b.c; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill(); }
  }
  function halo(ctx, x, y, col, R) {
    const k = col + '|' + Math.round(R);
    let c = HALO.get(k);
    if (!c) {
      const n = Math.max(2, Math.ceil(R));
      c = mk(n * 2, n * 2);
      if (!c) return;
      const g = c.getContext('2d'), gr = g.createRadialGradient(n, n, 0, n, n, n);
      gr.addColorStop(0, rgba(col, 0.55)); gr.addColorStop(0.35, rgba(col, 0.22)); gr.addColorStop(1, rgba(col, 0));
      g.fillStyle = gr; g.fillRect(0, 0, n * 2, n * 2);
      if (HALO.size > 300) HALO.clear();
      HALO.set(k, c);
    }
    ctx.drawImage(c, x - c.width / 2, y - c.height / 2);
  }
  function icoBall(key, r) {
    const k = key + '|' + Math.round(r * 2);
    let c = ISPR.get(k);
    if (c) return c;
    const R = Math.ceil(r) + 1;
    c = mk(R * 2, R * 2);
    if (!c) return null;
    const x = c.getContext('2d');
    x.save(); x.beginPath(); x.arc(R, R, r, 0, TAU); x.clip();
    drawTokenIcon(x, key, R, r);
    x.restore();
    if (ISPR.size > 200) ISPR.clear();
    ISPR.set(k, c);
    return c;
  }
  return { drawBall, halo, icoBall, mk };
}

// Rotation rhythm ("warped time") & finale pacing curve
function vnoise(seed, x) {
  const h = (n) => mulberry((seed * 7919 + n * 104729) | 0)() * 2 - 1;
  const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f);
  return h(i) * (1 - u) + h(i + 1) * u;
}
function wt(P, S) {
  const t = S.t, m = P.rmode || 'const';
  if (m === 'pulse') return t + (0.6 / 1.6) * Math.sin(t * 1.6);
  if (m === 'swing') return (2.2 / 0.8) * Math.sin(t * 0.8);
  if (m === 'accel') return t + (t * t) / 50;
  if (m === 'steps') { const L = 1.2, k = Math.floor(t / L), f = t / L - k; return L * (k + f * f * (3 - 2 * f)); }
  if (m === 'noise') return t + 0.9 * vnoise(S.seed || 1, t * 0.45);
  return t;
}

export const PACE = { k: 'pace', l: 'Finale at end of video', t: 'tg', d: true };
function pace(P, S) { return S.dur > 0 && P.pace !== false ? S.t / S.dur : null; }
function paceF(u) { return Math.min(1, Math.pow(Math.max(0, u) / 0.94, 1.7)); }

export const RMODE = {
  k: 'rmode', l: 'Rotation rhythm', t: 'sel',
  opts: { const: 'Steady', pulse: 'Pulse', swing: 'Swing', accel: 'Accelerate', steps: 'Steps', noise: 'Organic drift' },
  d: 'const',
};

/* ───────────── 1 & 7. Ring Escape Pro / Comet & Cracked Core ───────────── */
const RINGS = {
  name: 'Ring Escape Pro',
  styles: [
    { w: 3, set: { spiral: [14, 32], gap: [30, 50], rings: [30, 58], thick: [2, 4], alt: false } },
    { w: 2, set: { thick: [1, 2.5], rings: [45, 70], gap: [25, 45], trail: 'comet', ballR: [7, 12] } },
    { w: 2, set: { rings: [10, 20], thick: [8, 14], gap: [45, 80], ballR: [16, 28], spiral: [4, 12] } },
    { w: 2, set: { alt: true, spiral: [0, 6], gap: [22, 36], rot: [0.6, 1.4] } },
    { w: 1, set: { rot: [1.6, 3], alt: true, rmode: 'swing' } },
    { w: 2, set: {} },
  ],
  params: [
    { k: 'rings', l: 'Rings', t: 'range', min: 6, max: 70, d: 36, rnd: [14, 60] },
    { k: 'inner', l: 'Inner radius', t: 'range', min: 60, max: 260, d: 130, rnd: [90, 200] },
    { k: 'outer', l: 'Outer radius', t: 'range', min: 300, max: 520, d: 470, rnd: [420, 500] },
    { k: 'thick', l: 'Ring thickness', t: 'range', min: 1, max: 14, step: 0.5, d: 3, rnd: [2, 7] },
    { k: 'gap', l: 'Gap size', t: 'range', min: 10, max: 120, d: 40, u: '°', rnd: [25, 70] },
    { k: 'rot', l: 'Spin speed', t: 'range', min: 0, max: 4, step: 0.05, d: 0.9, rnd: [0.4, 2] },
    { k: 'spiral', l: 'Spiral twist', t: 'range', min: 0, max: 40, d: 9, u: '°', rnd: [3, 20] },
    { k: 'alt', l: 'Alternate spin directions', t: 'tg', d: false },
    RMODE, PACE,
    { k: 'col1', l: 'Inner color', t: 'col', d: '#ffd18a' },
    { k: 'col2', l: 'Outer color', t: 'col', d: '#c2410c' },
    { k: 'ballR', l: 'Ball size', t: 'range', min: 5, max: 34, d: 11, rnd: [8, 20] },
    { k: 'ballCol', l: 'Ball color', t: 'col', d: '#7dd3fc' },
    { k: 'grav', l: 'Gravity', t: 'range', min: 0, max: 2000, step: 10, d: 900, rnd: [500, 1300] },
    { k: 'vmax', l: 'Max speed', t: 'range', min: 400, max: 2600, step: 20, d: 1500, rnd: [1000, 2000] },
    { k: 'trail', l: 'Ball trail', t: 'sel', opts: { none: 'None', comet: 'Comet', ghost: 'Ghost' }, d: 'none' },
    { k: 'trailCol', l: 'Trail color', t: 'col', d: '#fbbf24', if: (P) => P.trail !== 'none' || P.brk === 'sparks' },
    { k: 'brk', l: 'Ring shatter FX', t: 'sel', opts: { dots: 'Falling dots', sparks: 'Sparks', none: 'Vanish' }, d: 'dots' },
    { k: 'counter', l: 'Broken-ring counter', t: 'tg', d: false, if: (P) => !P.orb },
    { k: 'orb', l: 'Cracking target core', t: 'tg', d: false },
    { k: 'orbHits', l: 'Hits to crack core', t: 'range', min: 2, max: 9, d: 4, if: (P) => P.orb },
    { k: 'fireT', l: 'Ignite duration', t: 'range', min: 1, max: 15, d: 6, u: ' s', if: (P) => P.orb },
    { k: 'fireCol', l: 'Ignited comet color', t: 'col', d: '#ff5a1f', if: (P) => P.orb },
    { k: 'stars', l: 'Background stars', t: 'tg', d: false },
    { k: 'bg', l: 'Background', t: 'col', d: '#0b0604' },
  ],
  init(P, S) {
    const a = S.rng() * TAU, v = P.grav > 50 ? 400 : P.vmax * 0.55;
    S.ball = { x: CX + Math.cos(a) * 40, y: CY + Math.sin(a) * 40, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: P.ballR };
    S.broken = 0; S.fire = 0;
    S.orb = { x: CX, y: CY, hp: P.orbHits | 0, core: false, cd: 0, r: 22, cracks: [] };
    this.make(P, S);
    const R0 = Math.max(60, P.inner - P.thick - S.orb.r - P.ballR - 20);
    const a2 = S.rng() * TAU, dd = Math.sqrt(S.rng()) * R0;
    S.orb.x = CX + Math.cos(a2) * dd; S.orb.y = CY + Math.sin(a2) * dd;
  },
  make(P, S) {
    S.rings = [];
    const n = P.rings | 0, base = S.rng() * TAU;
    for (let i = 0; i < n; i++) {
      const r = lerp(P.inner, P.outer, n > 1 ? i / (n - 1) : 0);
      S.rings.push({ r, a: base + (i * P.spiral * Math.PI) / 180, alive: true, dir: P.alt && i % 2 ? -1 : 1 });
    }
    S.k = 0;
  },
  gapA(P, S, R) { return R.a + R.dir * P.rot * wt(P, S); },
  gapR(P, S) { return (P.gap * Math.PI) / 180 * (S.gm || 1); },
  paceStep(P, S, dt) {
    const u = pace(P, S);
    if (u === null) { S.gm = 1; return; }
    const N = S.rings.length || 1;
    const err = N * paceF(u) - S.broken;
    const want = u > 0.97 ? 3 : clamp(1 + 0.45 * err, 0.25, 2.6);
    S.gm = (S.gm || 1) + (want - (S.gm || 1)) * Math.min(1, dt * 2.5);
  },
  step(P, S, dt) {
    this.paceStep(P, S, dt);
    const b = S.ball;
    b.vy += P.grav * dt; b.x += b.vx * dt; b.y += b.vy * dt;
    pushTrail(b, 16);
    const R = S.rings[S.k];
    if (R) {
      const dx = b.x - CX, dy = b.y - CY, d = Math.hypot(dx, dy) || 1, lim = R.r - P.thick / 2 - b.r;
      if (d > lim) {
        const a = Math.atan2(dy, dx), g = this.gapR(P, S);
        if (inArc(a, this.gapA(P, S, R), g)) {
          if (d > R.r) { R.alive = false; S.k++; S.broken++; ev(S, 1, 1); this.burst(P, S, R); }
        } else {
          const nx = -dx / d, ny = -dy / d;
          b.x = CX - nx * lim; b.y = CY - ny * lim;
          if (reflect(b, nx, ny, 1.0)) {
            ev(S, Math.min(1, Math.hypot(b.vx, b.vy) / P.vmax), 0);
            const t = Math.atan2(-ny, -nx) + Math.PI / 2;
            b.vx += Math.cos(t) * (S.rng() - 0.5) * 60;
            b.vy += Math.sin(t) * (S.rng() - 0.5) * 60;
          }
        }
      }
    } else {
      const d = Math.hypot(b.x - CX, b.y - CY), u = pace(P, S);
      if ((d > P.outer + 200 || b.y > H + 100) && (u === null || u >= 1)) {
        this.make(P, S); b.x = CX; b.y = CY - 20; b.vx = (S.rng() - 0.5) * 600; b.vy = -300; b.tr = [];
      }
    }
    if (P.orb) {
      const o = S.orb;
      o.cd = Math.max(0, o.cd - dt);
      const dx = b.x - o.x, dy = b.y - o.y, d = Math.hypot(dx, dy) || 1;
      if (!o.core && d < b.r + o.r) {
        const nx = dx / d, ny = dy / d;
        b.x = o.x + nx * (b.r + o.r); b.y = o.y + ny * (b.r + o.r);
        reflect(b, nx, ny, 1);
        if (!o.cd) {
          o.cd = 0.12; o.hp--;
          if (o.hp > 0) {
            const stg = (P.orbHits | 0) - o.hp;
            o.cracks = o.cracks || [];
            for (let q = 0; q < stg; q++) {
              const a0 = Math.atan2(ny, nx) + (q ? (S.rng() - 0.5) * 2.4 : 0);
              const pts = [[Math.cos(a0) * o.r, Math.sin(a0) * o.r]];
              let a = a0 + Math.PI + (S.rng() - 0.5) * 0.5, x0 = pts[0][0], y0 = pts[0][1];
              const L = o.r * (0.8 + S.rng() * 0.7), n = 4;
              for (let k = 0; k < n; k++) { a += (S.rng() - 0.5) * 1.1; x0 += Math.cos(a) * L / n; y0 += Math.sin(a) * L / n; pts.push([x0, y0]); }
              const j = 1 + ((S.rng() * 2) | 0), ba = a + (S.rng() < 0.5 ? -1 : 1) * (0.6 + S.rng() * 0.6), bl = o.r * (0.3 + S.rng() * 0.3);
              o.cracks.push(pts, [pts[j], [pts[j][0] + Math.cos(ba) * bl, pts[j][1] + Math.sin(ba) * bl]]);
            }
          }
          ev(S, 0.8, 2);
          particles(S, o.x + nx * o.r, o.y + ny * o.r, 8, '#cbd5e1', 220, 0.4, 0);
          if (o.hp <= 0) {
            o.core = true; ev(S, 1, 3);
            particles(S, o.x, o.y, 40, '#9ca3af', 380, 0.9, 0);
            particles(S, o.x, o.y, 14, '#ff3b1f', 200, 0.6, 0);
          }
        }
      } else if (o.core && d < b.r + 16) {
        S.fire = P.fireT; ev(S, 1, 3);
        particles(S, o.x, o.y, 26, P.fireCol, 420, 0.8, 0);
        const R0 = Math.max(60, (S.rings[S.k] || { r: P.inner }).r - P.thick - o.r - b.r - 20);
        const a = S.rng() * TAU, dd = Math.sqrt(S.rng()) * R0;
        o.x = CX + Math.cos(a) * dd; o.y = CY + Math.sin(a) * dd;
        o.hp = P.orbHits | 0; o.core = false; o.cd = 0.3; o.cracks = [];
      }
    }
    S.fire = Math.max(0, S.fire - dt);
    limitSpeed(b, P.grav > 50 ? 280 : P.vmax * 0.5, P.vmax);
    stepFx(S, dt);
  },
  burst(P, S, R) {
    if (P.brk === 'none') return;
    const col = mix(P.col1, P.col2, (R.r - P.inner) / Math.max(1, P.outer - P.inner));
    const n = Math.min(80, Math.round(R.r / 9));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU, x = CX + Math.cos(a) * R.r, y = CY + Math.sin(a) * R.r;
      if (P.brk === 'dots') S.fx.push({ x, y, vx: Math.cos(a) * 40, vy: Math.sin(a) * 40 + 60, life: 1.6, max: 1.6, col, g: 500, r: P.thick * 0.9 + 1 });
      else S.fx.push({ x, y, vx: Math.cos(a) * (150 + S.rng() * 250), vy: Math.sin(a) * (150 + S.rng() * 250), life: 0.9, max: 0.9, col: P.trailCol, g: 200, r: 2 + S.rng() * 2 });
    }
  },
  draw(ctx, P, S, Hc) {
    bg(ctx, P);
    if (P.stars) stars(ctx, S, 160);
    ctx.lineCap = 'butt';
    for (let i = S.rings.length - 1; i >= 0; i--) {
      const R = S.rings[i];
      if (!R.alive) continue;
      const g = this.gapR(P, S), a = this.gapA(P, S, R);
      ctx.strokeStyle = mix(P.col1, P.col2, (R.r - P.inner) / Math.max(1, P.outer - P.inner));
      ctx.lineWidth = P.thick;
      ctx.beginPath(); ctx.arc(CX, CY, R.r, a + g, a + TAU); ctx.stroke();
    }
    drawFx(ctx, S);
    const b = S.ball, fc = S.fire > 0 ? P.fireCol : P.trailCol;
    if (P.orb) {
      const o = S.orb;
      if (o.core) {
        const p = 1 + 0.15 * Math.sin(S.t * 9);
        Hc.halo(ctx, o.x, o.y, '#ff2a10', 38 * p);
        ctx.fillStyle = '#ff4a1c'; ctx.beginPath(); ctx.arc(o.x, o.y, 9 * p, 0, TAU); ctx.fill();
        ctx.fillStyle = '#ffd0a0'; ctx.beginPath(); ctx.arc(o.x, o.y, 4 * p, 0, TAU); ctx.fill();
      } else {
        const g = ctx.createRadialGradient(o.x - o.r * 0.35, o.y - o.r * 0.35, 2, o.x, o.y, o.r);
        g.addColorStop(0, 'rgba(200,220,235,0.55)'); g.addColorStop(1, 'rgba(90,110,130,0.35)');
        ctx.fillStyle = g; ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, TAU); ctx.fill();
        if (o.cracks?.length) {
          ctx.save(); ctx.beginPath(); ctx.arc(o.x, o.y, o.r - 0.5, 0, TAU); ctx.clip();
          ctx.lineJoin = 'round'; ctx.lineCap = 'round';
          for (const [w, c] of [[3.4, 'rgba(10,14,22,0.9)'], [1.4, 'rgba(235,245,255,0.75)']]) {
            ctx.lineWidth = w; ctx.strokeStyle = c; ctx.beginPath();
            for (const pl of o.cracks) {
              ctx.moveTo(o.x + pl[0][0] + (w < 2 ? 0.8 : 0), o.y + pl[0][1] + (w < 2 ? 0.8 : 0));
              for (let k = 1; k < pl.length; k++) ctx.lineTo(o.x + pl[k][0] + (w < 2 ? 0.8 : 0), o.y + pl[k][1] + (w < 2 ? 0.8 : 0));
            }
            ctx.stroke();
          }
          ctx.restore();
        }
        ctx.strokeStyle = 'rgba(220,235,245,0.5)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, TAU); ctx.stroke();
      }
    }
    trail(ctx, S, b, fc, b.r, P.trail);
    const bCol = S.fire > 0 ? P.fireCol : P.ballCol;
    Hc.halo(ctx, b.x, b.y, bCol, b.r + (S.fire > 0 ? 34 : 18) * 1.3);
    ctx.fillStyle = bCol; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
    if (P.counter && !P.orb) {
      ctx.fillStyle = 'rgba(255,200,150,0.18)'; ctx.beginPath(); ctx.arc(CX, CY, 26, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 26px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(S.broken), CX, CY + 1);
    }
  },
};

/* ───────────── 2. Trap Multipliers ───────────── */
const MULTI = {
  name: 'Trap Multipliers',
  styles: [
    { w: 2, set: { spin: [0.4, 0.8], start: [2, 3], gap: [60, 100] } },
    { w: 2, set: { start: [3, 5], speed: [500, 800] } },
    { w: 2, set: { rr: [170, 220], gap: [30, 60], thick: [24, 38] } },
    { w: 1, set: { mode: 'swing', spin: [0.8, 1.6] } },
    { w: 2, set: { n: [3, 5], mode: 'alt', rr: [110, 160], thick: [12, 22] } },
    { w: 2, set: { n: [2, 4], shape: 'tri', thick: [18, 30], gap: [50, 90] } },
    { w: 1, set: { n: [3, 4], shape: 'star', mode: 'same', rr: [130, 180] } },
    { w: 2, set: {} },
  ],
  params: [
    { k: 'R', l: 'Arena radius', t: 'range', min: 300, max: 520, d: 470 },
    { k: 'wallW', l: 'Arena ring width', t: 'range', min: 2, max: 30, d: 4, rnd: [3, 14] },
    { k: 'start', l: 'Starting balls', t: 'range', min: 1, max: 6, d: 3, rnd: [2, 4] },
    { k: 'newCol', l: 'New color on multiply', t: 'tg', d: true },
    { k: 'max', l: 'Max balls', t: 'range', min: 50, max: 2500, step: 10, d: 1500, rnd: [800, 2000] },
    PACE,
    { k: 'n', l: 'Traps', t: 'range', min: 2, max: 6, d: 4, rnd: [4, 6] },
    { k: 'shape', l: 'Trap shape', t: 'sel', opts: { circle: 'Circle', tri: 'Triangle', sq: 'Square', pent: 'Pentagon', hex: 'Hexagon', star: 'Star', mixed: 'Mixed' }, d: 'circle' },
    { k: 'rr', l: 'Trap size', t: 'range', min: 60, max: 220, d: 150, rnd: [120, 180] },
    { k: 'thick', l: 'Trap wall width', t: 'range', min: 6, max: 40, d: 16, rnd: [12, 30] },
    { k: 'part', l: 'Arc fraction', t: 'range', min: 30, max: 100, d: 50, u: '%', rnd: [40, 65] },
    { k: 'gap', l: 'Trap gap (full shape)', t: 'range', min: 0, max: 140, d: 70, u: '°', rnd: [40, 100] },
    { k: 'spin', l: 'Spin speed', t: 'range', min: 0.1, max: 3, step: 0.05, d: 0.9, rnd: [0.6, 1.4] },
    { ...RMODE, if: (P) => P.mode !== 'swing' },
    { k: 'mode', l: 'Spin pattern', t: 'sel', opts: { v: 'Mirror vertical', h: 'Mirror horizontal', same: 'Same direction', alt: 'Alternating', swing: 'Swing back & forth' }, d: 'v' },
    { k: 'ballR', l: 'Ball size', t: 'range', min: 4, max: 16, d: 9, rnd: [7, 11] },
    { k: 'sizeVar', l: 'Ball size variance', t: 'range', min: 0, max: 40, d: 0, u: '%', rnd: [5, 25] },
    { k: 'grav', l: 'Gravity', t: 'range', min: 0, max: 1500, step: 10, d: 0, rnd: [0, 700] },
    { k: 'rest', l: 'Bounciness', t: 'range', min: 0.5, max: 1, step: 0.01, d: 1, rnd: [0.8, 0.98] },
    { k: 'speed', l: 'Ball speed', t: 'range', min: 150, max: 1000, step: 10, d: 420, rnd: [320, 600] },
    { k: 'pal', l: 'Palette', t: 'sel', opts: PAL_OPTS, d: 'rainbow' },
    { k: 'wall', l: 'Arena color', t: 'col', d: '#ffffff' },
    { k: 'shapeCol', l: 'Trap color', t: 'col', d: '#9ca3af' },
    { k: 'bg', l: 'Background', t: 'col', d: '#07070d' },
  ],
  N(P) { return clamp((P.n | 0) || 2, 2, 6); },
  rsz(P, S) { const v = clamp(+P.sizeVar || 0, 0, 40) / 100; return P.ballR * (1 + (S.rng() * 2 - 1) * v); },
  kick(P, gv) { return Math.sqrt(2 * gv * P.R * 1.15); },
  rmax(P) { return P.ballR * (1 + clamp(+P.sizeVar || 0, 0, 40) / 100); },
  hub(P) { return Math.max(14, (P.thick || 16) * 0.9); },
  ang(P, S) {
    const w = P.spin, N = this.N(P);
    const kf = (i) => (P.mode === 'same' ? 1 - (0.75 * i) / Math.max(1, N - 1) : (N % 2 && i === N - 1 ? 0.5 : 1));
    if (P.mode === 'swing') {
      const q = Math.sin(S.t * w) * 1.4;
      if (N === 2) { const a = Math.PI / 2 + q; return [a, Math.PI - a]; }
      return Array.from({ length: N }, (_, i) => Math.PI / 2 + (TAU * i) / N + (i % 2 ? -q : q) * (1 + (0.3 * i) / N));
    }
    const a = wt(P, S) * w;
    if (N === 2 && (P.mode === 'v' || P.mode === 'h' || !P.mode)) return P.mode === 'h' ? [a, -a] : [a, Math.PI - a];
    return Array.from({ length: N }, (_, i) => (TAU * i) / N + (P.mode === 'same' ? a : (i % 2 ? -a : a)) * kf(i));
  },
  reach(P, sh) {
    const R0 = P.rr * ({ tri: 1.3, sq: 1.12, pent: 1.06, hex: 1.04, star: 1.22 }[sh] || 1);
    const nv = { tri: 3, sq: 4, pent: 5, hex: 6, star: 10 }[sh] || 4;
    return sh === 'circle' ? 2 * P.rr : R0 * (sh === 'star' ? 2 : Math.hypot(1 - Math.cos((Math.PI * Math.floor(nv / 2) * 2) / nv), Math.sin((Math.PI * Math.floor(nv / 2) * 2) / nv)));
  },
  fit(P, sh) {
    const reach = this.reach(P, sh), lim = Math.min(P.R * 0.5, P.R - (P.wallW || 4) / 2 - (P.thick || 16) / 2 - 6);
    return reach > lim ? lim / reach : 1;
  },
  shapeOf(P, i) { const sh = P.shape || 'circle'; return sh !== 'mixed' ? sh : ['circle', 'tri', 'sq', 'hex', 'pent', 'star'][i % 6]; },
  traps(P, S) {
    const g = ((P.gap || 0) * Math.PI) / 180;
    return this.ang(P, S).map((th, i) => {
      const sh = this.shapeOf(P, i), kz = this.fit(P, sh), rr = P.rr * kz;
      const nv = { tri: 3, sq: 4, pent: 5, hex: 6, star: 10 }[sh] || 4;
      const R0 = rr * ({ tri: 1.3, sq: 1.12, pent: 1.06, hex: 1.04, star: 1.22 }[sh] || 1);
      const off = sh === 'circle' ? rr : R0;
      const x = CX + Math.cos(th) * off, y = CY + Math.sin(th) * off;
      const pt0 = clamp((P.part == null ? 50 : +P.part) / 100, 0.3, 1), half = pt0 < 0.995, mir = i % 2 === 1;
      const A = { i, x, y, r: rr, th, g: half ? TAU * (1 - pt0) : g, ga: half ? (mir ? th + Math.PI : th + Math.PI + TAU * pt0) : th - g / 2, sh };
      if (sh === 'circle') return A;
      const pts = [];
      for (let k = 0; k < nv; k++) {
        const q = th + Math.PI + (TAU * k) / nv, rk = sh === 'star' && k % 2 ? R0 * 0.52 : R0;
        pts.push([x + Math.cos(q) * rk, y + Math.sin(q) * rk]);
      }
      const EL = Math.hypot(pts[1][0] - pts[0][0], pts[1][1] - pts[0][1]), per = EL * nv, s0 = per / 2, gl = (per * g) / TAU;
      const g0 = half ? (mir ? -1 : per * pt0) : s0 - gl / 2;
      const g1 = half ? (mir ? per * (1 - pt0) : per + 1) : s0 + gl / 2;
      const pt = (sp) => {
        const k = Math.min(nv - 1, Math.floor(sp / EL)), u = sp / EL - k, p0 = pts[k], p1 = pts[(k + 1) % nv];
        return [p0[0] + (p1[0] - p0[0]) * u, p0[1] + (p1[1] - p0[1]) * u];
      };
      const seg = [], SUB = 8;
      for (let k = 0; k < nv; k++) for (let m = 0; m < SUB; m++) {
        let a0 = (k + m / SUB) * EL, a1 = (k + (m + 1) / SUB) * EL;
        if (half || g > 0) {
          if (a0 >= g0 && a1 <= g1) continue;
          if (a0 < g0 && a1 > g0) a1 = g0;
          else if (a0 < g1 && a1 > g1) a0 = g1;
        }
        const p = pt(a0), q = pt(a1);
        seg.push([p[0], p[1], q[0], q[1]]);
      }
      A.r = R0; A.seg = seg;
      A.rin = sh === 'star' ? R0 * 0.52 * Math.cos(Math.PI / 5) : R0 * Math.cos(Math.PI / nv);
      return A;
    });
  },
  wallHit(P, A, b, pad) {
    if (A.sh === 'circle') {
      const dx = b.x - A.x, dy = b.y - A.y, d = Math.hypot(dx, dy) || 1;
      if (A.g > 0 && inArc(Math.atan2(dy, dx), A.ga, A.g)) return null;
      return Math.abs(d - A.r) < b.r + pad ? { dx, dy, d } : null;
    }
    const dc = Math.hypot(b.x - A.x, b.y - A.y);
    if (dc > A.r + b.r + pad + 2 || dc < A.rin - b.r - pad - 2) return null;
    let best = null;
    for (const q of A.seg) {
      const ex = q[2] - q[0], ey = q[3] - q[1], L = ex * ex + ey * ey;
      let t = ((b.x - q[0]) * ex + (b.y - q[1]) * ey) / (L || 1);
      t = clamp(t, 0, 1);
      const px = q[0] + ex * t, py = q[1] + ey * t, dx = b.x - px, dy = b.y - py, d = Math.hypot(dx, dy);
      if (d < b.r + pad && (!best || d < best.d)) best = { px, py, dx, dy, d: d || 0.001 };
    }
    return best;
  },
  init(P, S) {
    S.balls = []; S.full = 0; S.glow = new Array(this.N(P)).fill(0); S.lastMul = S.t;
    const pal = palOf(P, 'rainbow'), T = this.traps(P, S);
    let far = 0;
    for (let i = 0; i < this.N(P); i++) { const sh = this.shapeOf(P, i); far = Math.max(far, this.reach(P, sh) * this.fit(P, sh)); }
    for (let i = 0; i < P.start; i++) {
      const r = this.rsz(P, S), out = P.R - (P.wallW || 4) / 2 - r - 4, inn = Math.min(out, far + (P.thick || 16) / 2 + r + 12);
      const d = inn + (out - inn) * Math.sqrt(S.rng()), a = S.rng() * TAU, va = a + Math.PI + (S.rng() - 0.5) * 0.8;
      S.balls.push({ x: CX + Math.cos(a) * d, y: CY + Math.sin(a) * d, vx: Math.cos(va) * P.speed, vy: Math.sin(va) * P.speed, r, c: pal[(S.rng() * pal.length) | 0], cd: 0 });
    }
    for (const b of S.balls) for (const A of T) if (A.sh === 'circle') b['s' + A.i] = Math.hypot(b.x - A.x, b.y - A.y) > A.r ? 1 : -1;
  },
  step(P, S, dt) {
    const pal = palOf(P, 'rainbow'), T = this.traps(P, S), nb = [], pad = Math.max(3, (P.thick || 16) / 2);
    if (S.glow.length !== T.length) S.glow = new Array(T.length).fill(0);
    const e = clamp(P.rest == null ? 1 : +P.rest, 0.5, 1), gv = +P.grav || 0;
    const om = T.map((A, k) => (S.pa && S.pa[k] != null && dt > 0 ? Math.atan2(Math.sin(A.th - S.pa[k]), Math.cos(A.th - S.pa[k])) / dt : 0));
    S.pa = T.map((A) => A.th);
    for (const b of S.balls) {
      b.vy += gv * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.cd = Math.max(0, b.cd - dt);
      for (const A of T) {
        const h = this.wallHit(P, A, b, pad);
        if (!h) continue;
        if (A.sh === 'circle') {
          const s = b['s' + A.i] ?? (h.d > A.r ? 1 : -1);
          b.x = A.x + (h.dx / h.d) * (A.r + s * (b.r + pad));
          b.y = A.y + (h.dy / h.d) * (A.r + s * (b.r + pad));
          reflect(b, (h.dx / h.d) * s, (h.dy / h.d) * s, e);
        } else {
          const nx = h.dx / h.d, ny = h.dy / h.d;
          b.x = h.px + nx * (b.r + pad); b.y = h.py + ny * (b.r + pad);
          reflect(b, nx, ny, e);
        }
      }
      for (const A of T) if (A.sh === 'circle') b['s' + A.i] = Math.hypot(b.x - A.x, b.y - A.y) > A.r ? 1 : -1;
      const hr = this.hub(P), hdx = b.x - CX, hdy = b.y - CY, hd = Math.hypot(hdx, hdy) || 0.01;
      if (hd < hr + b.r) {
        const nx = hdx / hd, ny = hdy / hd;
        b.x = CX + nx * (hr + b.r); b.y = CY + ny * (hr + b.r);
        reflect(b, nx, ny, 1);
      }
      if (bounceInCircle(b, P.R - (P.wallW || 4) / 2 - 1, e)) {
        if (!gv) jitter(b, S, 0.6);
        if (gv > 0) { const sp = Math.hypot(b.vx, b.vy), need = this.kick(P, gv); if (sp > 1e-6 && sp < need) { b.vx *= need / sp; b.vy *= need / sp; } }
        if (S.rng() < 15 / S.balls.length) ev(S, 0.4, 0);
      }
      const hh = [], near = hr + b.r * 2 + pad * 4 + 10;
      if (Math.hypot(b.x - CX, b.y - CY) > near) {
        for (const A of T) {
          const h = this.wallHit(P, A, b, pad + 4);
          if (!h) continue;
          let px, py, nx, ny;
          if (A.sh === 'circle') { const sd = h.d > A.r ? 1 : -1; nx = (h.dx / h.d) * sd; ny = (h.dy / h.d) * sd; px = A.x + (h.dx / h.d) * A.r; py = A.y + (h.dy / h.d) * A.r; }
          else { nx = h.dx / h.d; ny = h.dy / h.d; px = h.px; py = h.py; }
          if (Math.hypot(px - CX, py - CY) < near) continue;
          const w = om[A.i] || 0, vx = -w * (py - CY), vy = w * (px - CX);
          hh.push({ A, nx, ny, cl: vx * nx + vy * ny });
        }
      }
      let hit = null;
      for (let x = 0; x < hh.length && !hit; x++) for (let y = x + 1; y < hh.length; y++) {
        if (hh[x].nx * hh[y].nx + hh[x].ny * hh[y].ny < -0.5 && hh[x].cl + hh[y].cl > 40) { hit = [hh[x].A, hh[y].A]; break; }
      }
      if (!hit) b.pin = 0;
      else if (!b.pin) {
        b.pin = 1;
        for (const A of hit) S.glow[A.i] = 0.6;
        S.lastMul = S.t;
        const nc = P.newCol ? pal[(S.rng() * pal.length) | 0] : b.c;
        b.c = nc;
        const u = pace(P, S), cap = u === null ? P.max : Math.min(P.max, P.start + (P.max - P.start) * paceF(u));
        if (S.balls.length + nb.length < cap) {
          const a = S.rng() * TAU;
          const o = { x: b.x + Math.cos(a) * b.r, y: b.y + Math.sin(a) * b.r, vx: Math.cos(a) * P.speed, vy: Math.sin(a) * P.speed, r: this.rsz(P, S), c: nc, cd: 0, pin: 1 };
          for (const A of T) o['s' + A.i] = b['s' + A.i];
          nb.push(o);
        }
        ev(S, 1, 2);
        particles(S, b.x, b.y, 8, '#ffffff', 260, 0.35, 0);
      }
    }
    S.balls.push(...nb);
    collideBalls(S.balls, this.rmax(P), 0.95);
    for (const b of S.balls) {
      bounceInCircle(b, P.R - (P.wallW || 4) / 2 - 1, e);
      if (gv > 0) limitSpeed(b, 0, Math.max(P.speed * 1.4, this.kick(P, gv) * 1.6));
      else limitSpeed(b, P.speed * 0.7, P.speed * 1.4);
    }
    S.glow = S.glow.map((g) => Math.max(0, g - dt));
    stepFx(S, dt);
    const uu = pace(P, S);
    if (S.balls.length >= P.max - 10 && (uu === null || uu >= 1)) { S.full += dt; if (S.full > 6) this.init(P, S); }
    else S.full = 0;
  },
  draw(ctx, P, S, Hc) {
    bg(ctx, P);
    ctx.strokeStyle = P.wall; ctx.lineWidth = P.wallW || 4;
    ctx.beginPath(); ctx.arc(CX, CY, P.R, 0, TAU); ctx.stroke();
    for (const b of S.balls) Hc.drawBall(ctx, b);
    const lw = P.thick || 16;
    for (const A of this.traps(P, S)) {
      const gl = S.glow[A.i] || 0;
      ctx.strokeStyle = gl ? mix(P.shapeCol, '#ffffff', Math.min(1, gl * 1.6)) : P.shapeCol;
      ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      if (gl) { ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 26 * gl; }
      ctx.beginPath();
      if (A.sh === 'circle') { if (A.g > 0) ctx.arc(A.x, A.y, A.r, A.ga + A.g, A.ga + TAU); else ctx.arc(A.x, A.y, A.r, 0, TAU); }
      else {
        let lx = null, ly = null;
        for (const q of A.seg) {
          if (lx === null || Math.abs(q[0] - lx) > 0.5 || Math.abs(q[1] - ly) > 0.5) ctx.moveTo(q[0], q[1]);
          ctx.lineTo(q[2], q[3]); lx = q[2]; ly = q[3];
        }
      }
      ctx.stroke(); ctx.shadowBlur = 0;
    }
    const hr = this.hub(P);
    ctx.fillStyle = '#e5e7eb'; ctx.beginPath(); ctx.arc(CX, CY, hr, 0, TAU); ctx.fill();
    ctx.fillStyle = '#4b5563'; ctx.beginPath(); ctx.arc(CX, CY, hr * 0.43, 0, TAU); ctx.fill();
    drawFx(ctx, S);
  },
};

/* ───────────── 3. Spiked Shaft ───────────── */
const TUBE = {
  name: 'Spiked Shaft',
  styles: [
    { w: 2, set: { width: [360, 480], spikes: [4, 7], depth: [60, 110] } },
    { w: 2, set: { width: [620, 760], spikes: [1, 3], depth: [140, 220], exitW: [160, 240] } },
    { w: 2, set: { shape: 'star', grav: [300, 600], fill: true } },
    { w: 1, set: { grav: [0, 80], speed: [300, 600] } },
    { w: 2, set: {} },
  ],
  params: [
    { k: 'spikes', l: 'Spikes per wall', t: 'range', min: 1, max: 7, d: 3, rnd: [2, 5] },
    { k: 'depth', l: 'Spike depth', t: 'range', min: 40, max: 220, d: 110, rnd: [70, 160] },
    { k: 'width', l: 'Shaft width', t: 'range', min: 360, max: 760, step: 10, d: 600, rnd: [480, 700] },
    { k: 'shape', l: 'Shapes', t: 'sel', opts: { tri: 'Triangles', sq: 'Squares', circ: 'Circles', star: 'Stars' }, d: 'tri' },
    { k: 'size', l: 'Shape size', t: 'range', min: 10, max: 40, d: 17, rnd: [13, 26] },
    { k: 'mult', l: 'Spawn per exit', t: 'range', min: 2, max: 5, d: 2 },
    { k: 'max', l: 'Max shapes', t: 'range', min: 10, max: 400, d: 220, rnd: [120, 300] },
    PACE,
    { k: 'speed', l: 'Shape speed', t: 'range', min: 60, max: 700, step: 10, d: 230, rnd: [150, 360] },
    { k: 'grav', l: 'Gravity', t: 'range', min: 0, max: 800, step: 10, d: 220, rnd: [120, 320] },
    { k: 'exitW', l: 'Exit gate width', t: 'range', min: 30, max: 260, d: 150, rnd: [110, 190] },
    { k: 'look', l: 'Visual style', t: 'sel', opts: { soft: 'Styled glow', line: 'Clean lines' }, d: 'soft' },
    { k: 'fill', l: 'Solid filled shapes', t: 'tg', d: false },
    { k: 'pal', l: 'Palette', t: 'sel', opts: PAL_OPTS, d: 'neon' },
    { k: 'line', l: 'Wall color', t: 'col', d: '#ffffff' },
    { k: 'exit', l: 'Exit gate color', t: 'col', d: '#22c55e' },
    { k: 'bg', l: 'Background', t: 'col', d: '#000000' },
  ],
  geo(P) {
    const w = P.width, x0 = CX - w / 2, x1 = CX + w / 2, y0 = 380, y1 = 1380, ex = P.exitW / 2, fy = 170;
    const segs = [[x0, y0, x1, y0]], n = P.spikes | 0, step = (y1 - y0 - 80) / (n + 0.5), sh = step * 0.42;
    const lp = [[x0, y0]];
    for (let i = 0; i < n; i++) { const y = y0 + 40 + i * step; lp.push([x0, y], [x0 + P.depth, y + sh / 2], [x0, y + sh]); }
    lp.push([x0, y1]);
    const rp = [[x1, y0]];
    for (let i = 0; i < n; i++) { const y = y0 + 40 + step / 2 + i * step; rp.push([x1, y], [x1 - P.depth, y + sh / 2], [x1, y + sh]); }
    rp.push([x1, y1]);
    for (let i = 1; i < lp.length; i++) segs.push([...lp[i - 1], ...lp[i]]);
    for (let i = 1; i < rp.length; i++) segs.push([...rp[i - 1], ...rp[i]]);
    segs.push([x0, y1, CX - ex, y1 + fy], [x1, y1, CX + ex, y1 + fy]);
    return { segs, x0, x1, y0, y1, ex, lp, rp, fy };
  },
  spawn(P, S, n) {
    const pal = palOf(P, 'neon'), G = this.geo(P), u = pace(P, S);
    const cap = u === null ? P.max : Math.max(1, Math.min(P.max, 1 + (P.max - 1) * paceF(u)));
    for (let i = 0; i < n && S.sh.length < cap; i++) {
      const a = S.rng() * TAU;
      S.sh.push({
        x: lerp(G.x0 + P.depth + 30, G.x1 - P.depth - 30, S.rng()), y: G.y0 + 30,
        vx: Math.cos(a) * P.speed, vy: Math.abs(Math.sin(a)) * P.speed,
        r: P.size, a: S.rng() * TAU, w: (S.rng() - 0.5) * 4, c: pal[(S.rng() * pal.length) | 0],
      });
    }
  },
  init(P, S) { S.sh = []; S.full = 0; S.flash = 0; this.spawn(P, S, 1); },
  step(P, S, dt) {
    const G = this.geo(P);
    let out = 0;
    for (const o of S.sh) {
      o.vy += P.grav * dt; o.x += o.vx * dt; o.y += o.vy * dt; o.a += o.w * dt;
      for (const s of G.segs) {
        if (segHit(o, o.r, s[0], s[1], s[2], s[3], 0.98)) {
          o.w = (S.rng() - 0.5) * 5; jitter(o, S, 0.5);
          if (S.rng() < 10 / S.sh.length) ev(S, 0.5, 0);
        }
      }
      if (Math.hypot(o.vx, o.vy) < 90) {
        o.slow = (o.slow || 0) + dt;
        if (o.slow > 1.2) { const k = S.rng() * TAU; o.vx = Math.cos(k) * P.speed; o.vy = -Math.abs(Math.sin(k)) * P.speed; o.slow = 0; }
      } else o.slow = 0;
      limitSpeed(o, P.grav > 30 ? 40 : P.speed * 0.6, P.speed * 1.8);
      if (o.y > G.y1 + G.fy + o.r) { o.dead = 1; out++; }
    }
    if (out) { S.sh = S.sh.filter((o) => !o.dead); S.flash = 0.35; ev(S, 1, 1); this.spawn(P, S, out * Math.max(2, P.mult | 0)); }
    if (!S.sh.length) this.spawn(P, S, 1);
    S.flash = Math.max(0, S.flash - dt);
    const u = pace(P, S);
    if (S.sh.length >= P.max && (u === null || u >= 1)) { S.full += dt; if (S.full > 8) this.init(P, S); }
  },
  shapePath(ctx, P, o) {
    const r = o.r; ctx.beginPath();
    if (P.shape === 'circ') { ctx.arc(0, 0, r * 0.8, 0, TAU); return; }
    const st = P.shape === 'star', n = P.shape === 'tri' ? 3 : P.shape === 'sq' ? 4 : 10;
    for (let i = 0; i < n; i++) {
      const rr = st ? (i % 2 ? r * 0.45 : r) : r, a = (i / n) * TAU - Math.PI / 2;
      if (i) ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath();
  },
  outC(B) { return lumH(B) < 0.2 ? mixH(B, '#ffffff', 0.12) : mixH(B, '#000000', 0.16); },
  glowBar(ctx, x, y, w, h, col, k) {
    for (const [d, a] of [[34, 0.05], [20, 0.09], [10, 0.16]]) {
      ctx.fillStyle = rgba(col, Math.min(1, a * k)); rrect(ctx, x - d, y - d, w + d * 2, h + d * 2, h / 2 + d); ctx.fill();
    }
  },
  shaftPath(ctx, G) {
    const ly = G.y1 + G.fy;
    ctx.beginPath(); ctx.moveTo(G.lp[0][0], G.lp[0][1]);
    G.lp.forEach((p) => ctx.lineTo(p[0], p[1]));
    ctx.lineTo(CX - G.ex, ly); ctx.lineTo(CX + G.ex, ly);
    for (let i = G.rp.length - 1; i >= 0; i--) ctx.lineTo(G.rp[i][0], G.rp[i][1]);
    ctx.closePath();
  },
  draw(ctx, P, S) {
    const G = this.geo(P), L = P.line || '#ffffff', E = P.exit || '#22c55e', B = P.bg || '#000000', ly = G.y1 + G.fy;
    if (P.look === 'line') {
      ctx.fillStyle = this.outC(B); ctx.fillRect(0, 0, W, H);
      this.shaftPath(ctx, G); ctx.fillStyle = B; ctx.fill();
      ctx.fillRect(CX - G.ex, ly, G.ex * 2, H);
      ctx.strokeStyle = L; ctx.lineWidth = 4; ctx.lineJoin = 'miter';
      ctx.beginPath(); ctx.moveTo(G.x1, G.y0); ctx.lineTo(G.x0, G.y0); G.lp.forEach((p, i) => i && ctx.lineTo(p[0], p[1])); ctx.lineTo(CX - G.ex, ly); ctx.stroke();
      ctx.beginPath(); G.rp.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.lineTo(CX + G.ex, ly); ctx.stroke();
      if (S.flash > 0) this.glowBar(ctx, CX - G.ex, ly, G.ex * 2, 34, E, S.flash * 2.2);
      ctx.fillStyle = E; ctx.fillRect(CX - G.ex, ly, G.ex * 2, 34);
      for (const o of S.sh) {
        ctx.save(); ctx.translate(o.x, o.y); ctx.rotate(o.a); this.shapePath(ctx, P, o);
        if (P.fill) { ctx.fillStyle = o.c; ctx.fill(); } else { ctx.strokeStyle = o.c; ctx.lineWidth = 3; ctx.stroke(); }
        ctx.restore();
      }
      return;
    }
    const O = this.outC(B);
    let g = ctx.createLinearGradient(0, 0, 0, H); g.addColorStop(0, mixH(O, L, 0.04)); g.addColorStop(1, O);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.save(); this.shaftPath(ctx, G); ctx.clip();
    g = ctx.createLinearGradient(0, G.y0, 0, ly); g.addColorStop(0, mixH(B, O, 0.15)); g.addColorStop(1, B);
    ctx.fillStyle = g; ctx.fillRect(0, G.y0, W, ly - G.y0);
    ctx.fillStyle = rgba(L, 0.07);
    for (let y = G.y0 + 40; y < ly; y += 48) for (let x = G.x0 + 24; x < G.x1; x += 48) ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    g = ctx.createRadialGradient(CX, ly, 0, CX, ly, G.ex * 3.4);
    g.addColorStop(0, rgba(E, 0.3 + S.flash * 0.8)); g.addColorStop(1, rgba(E, 0));
    ctx.fillStyle = g; ctx.fillRect(0, ly - G.ex * 3.4, W, G.ex * 3.4);
    ctx.restore();
    ctx.fillStyle = B; ctx.fillRect(CX - G.ex, ly, G.ex * 2, H - ly);
    const edge = () => {
      ctx.beginPath(); ctx.moveTo(G.x1, G.y0); ctx.lineTo(G.x0, G.y0);
      G.lp.forEach((p, i) => i && ctx.lineTo(p[0], p[1])); ctx.lineTo(CX - G.ex, ly);
      ctx.moveTo(G.rp[0][0], G.rp[0][1]); G.rp.forEach((p, i) => i && ctx.lineTo(p[0], p[1])); ctx.lineTo(CX + G.ex, ly);
    };
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    edge(); ctx.strokeStyle = rgba(L, 0.1); ctx.lineWidth = 16; ctx.stroke();
    edge(); ctx.strokeStyle = rgba(L, 0.9); ctx.lineWidth = 2.5; ctx.stroke();
    ctx.strokeStyle = rgba(L, 0.35); ctx.lineWidth = 1.5;
    for (const [pts, sd] of [[G.lp, 1], [G.rp, -1]]) {
      for (let i = 1; i + 1 < pts.length; i += 3) {
        ctx.beginPath(); ctx.moveTo(pts[i][0] + sd * 3, pts[i][1] + 5); ctx.lineTo(pts[i + 1][0] - sd * 5, pts[i + 1][1]); ctx.stroke();
      }
    }
    this.glowBar(ctx, CX - G.ex, ly + 4, G.ex * 2, 14, E, 0.6 + S.flash * 2.2);
    ctx.fillStyle = E; rrect(ctx, CX - G.ex, ly + 4, G.ex * 2, 14, 7); ctx.fill();
    ctx.fillStyle = rgba('#ffffff', 0.55); rrect(ctx, CX - G.ex + 10, ly + 6, Math.max(4, G.ex * 2 - 20), 4, 2); ctx.fill();
    for (const o of S.sh) {
      ctx.save(); ctx.translate(o.x, o.y); ctx.rotate(o.a);
      ctx.save(); ctx.scale(1.45, 1.45); this.shapePath(ctx, P, o); ctx.fillStyle = rgba(o.c, 0.1); ctx.fill(); ctx.restore();
      this.shapePath(ctx, P, o); ctx.fillStyle = rgba(o.c, P.fill ? 0.95 : 0.22); ctx.fill();
      ctx.strokeStyle = P.fill ? mixH(o.c, '#ffffff', 0.45) : o.c; ctx.lineWidth = 2.5; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.restore();
    }
  },
};

/* ───────────── 4. Multipliers Under Glass ───────────── */
function arcHit(b, cx, cy, rad, a0, a1, w, e) {
  let th = Math.atan2(b.y - cy, b.x - cx);
  while (th < a0) th += TAU;
  while (th >= a0 + TAU) th -= TAU;
  let px, py;
  if (th <= a1) { px = cx + Math.cos(th) * rad; py = cy + Math.sin(th) * rad; }
  else {
    const e0 = [cx + Math.cos(a0) * rad, cy + Math.sin(a0) * rad], e1 = [cx + Math.cos(a1) * rad, cy + Math.sin(a1) * rad];
    [px, py] = (b.x - e0[0]) ** 2 + (b.y - e0[1]) ** 2 < (b.x - e1[0]) ** 2 + (b.y - e1[1]) ** 2 ? e0 : e1;
  }
  let nx = b.x - px, ny = b.y - py;
  const d = Math.hypot(nx, ny), r = b.r + w;
  if (d >= r || d < 1e-6) return false;
  nx /= d; ny /= d;
  b.x = px + nx * r; b.y = py + ny * r;
  return reflect(b, nx, ny, e);
}
const MW = 3, MM = 2, GCS = 20, SHMAX = 300, GFAST = 0.35, GFAST_MIN = 12;
const MBIG = [10, 15, 20], MSWING = [0.3, 1];
function multIn(g, x, y) {
  if (x < g.ox) return false;
  const dy = y - g.oy;
  if (dy > 0) { const dx = x - g.ax; return dx * dx + dy * dy < g.inner * g.inner; }
  const dx = x - g.ox; return dx * dx + dy * dy < g.R * g.R;
}
const MULT = {
  name: 'Multipliers Under Glass',
  styles: [
    { w: 2, set: { n: [5, 6], tube: [60, 80], ballR: [8, 13] } },
    { w: 2, set: { n: [2, 3], ballR: [20, 26], tube: [110, 140] } },
    { w: 2, set: { gap: [0.03, 0.08], max: [250, 300] } },
    { w: 1, set: { bounce: [0.4, 0.6] } },
    { w: 2, set: {} },
  ],
  params: [
    { k: 'R', l: 'Arena radius', t: 'range', min: 300, max: 470, d: 430 },
    { k: 'n', l: 'Chutes', t: 'range', min: 2, max: 6, d: 4, rnd: [3, 5] },
    { k: 'tube', l: 'Tube width', t: 'range', min: 60, max: 140, d: 95 },
    { k: 'glass', l: 'Breakable glass over big multipliers', t: 'tg', d: true },
    { k: 'start', l: 'Starting balls', t: 'range', min: 1, max: 5, d: 1 },
    { k: 'max', l: 'Max balls', t: 'range', min: 30, max: 1500, step: 10, d: 200, rnd: [150, 300] },
    PACE,
    { k: 'ballR', l: 'Ball size', t: 'range', min: 8, max: 26, d: 17, rnd: [13, 20] },
    { k: 'grav', l: 'Gravity', t: 'range', min: 600, max: 2500, step: 10, d: 1400, rnd: [1100, 1800] },
    { k: 'launch', l: 'Drop speed', t: 'range', min: 300, max: 2000, step: 20, d: 900, rnd: [700, 1200] },
    { k: 'gap', l: 'Spawn interval', t: 'range', min: 0.03, max: 0.5, step: 0.01, d: 0.12, u: ' s' },
    { k: 'bounce', l: 'Wall bounce', t: 'range', min: 0, max: 0.6, step: 0.05, d: 0.1 },
    { k: 'fang', l: 'Fang angle', t: 'range', min: -150, max: -90, d: -90, rnd: [-90, -90], u: '°' },
    { k: 'fangSize', l: 'Fang size', t: 'range', min: 20, max: 80, d: 40 },
    { k: 'cycle', l: 'Rainbow cycling arena', t: 'tg', d: true },
    { k: 'wall', l: 'Arena color', t: 'col', d: '#f472b6', if: (P) => !P.cycle },
    { k: 'pal', l: 'Ball palette', t: 'sel', opts: PAL_OPTS, d: 'candy' },
    { k: 'bg', l: 'Background', t: 'col', d: '#000000' },
  ],
  geo(P) {
    const R = P.R, t = P.tube, n = P.n | 0, ox = CX - t * 0.35, oy = CY - 80, ax = ox + t / 2, inner = R - t / 2, outer = R + t / 2, lo = 0.215 * R;
    const arcs = [], lanes = [], bub = [], side = [];
    for (let j = 0; j < n; j++) arcs.push(n > 1 ? lo + ((inner - lo) * j) / (n - 1) : inner);
    for (let j = 0; j < n; j++) lanes.push([j ? arcs[j - 1] : 0, arcs[j]]);
    for (let j = 0; j < n; j++) {
      const [ri, ro] = lanes[j];
      const r0 = ri > 0 ? Math.min(0.084 * R, (ro - ri) / 2 - MW - MM) : Math.min(0.084 * R, (ro - MW - MM - MM * Math.SQRT2) / (1 + Math.SQRT2));
      const rc = ro - MW - MM - r0, r = Math.min(r0, rc / Math.SQRT2 - MM);
      const h = ox - ax - r - MM, sy = Math.sqrt(Math.max(0, rc * rc - h * h)), q = rc * Math.SQRT1_2;
      if (j > 0 && sy >= r + MM) side.push([j, false, r, ax + h, oy + sy]);
      else side.push([j, true, r, ax + q, oy + q]);
    }
    const nS = side.filter((s) => !s[1]).length;
    let ns = 0, nb = 0;
    for (const [j, big, r, x, y] of side.reverse()) bub.push({ id: j, k: big ? MBIG[Math.min(nb++, 2)] : 2 + (ns++ >= nS / 2 ? 1 : 0), x, y, r, big, lane: j });
    const fa = (P.fang * Math.PI) / 180, fs = P.fangSize, dw = (fs / R) * 0.6;
    const p1 = [ox + Math.cos(fa - dw) * R, oy + Math.sin(fa - dw) * R], p2 = [ox + Math.cos(fa + dw) * R, oy + Math.sin(fa + dw) * R];
    const tip = [ox + Math.cos(fa + dw * 0.8) * (R - fs * 0.75), oy + Math.sin(fa + dw * 0.8) * (R - fs * 0.75)];
    return { ox, oy, ax, inner, outer, arcs, lanes, bub, wall: MW, fang: [p1, p2, tip], spawn: [ax + R, oy - 0.18 * R] };
  },
  glassKey(P) { return P.glass === false ? '' : [P.R, P.tube, P.n | 0].join('|'); },
  glassInit(P, S) {
    const key = this.glassKey(P);
    if (!key) { S.gl = null; return; }
    const G = this.geo(P), cs = GCS, x0 = G.ox, y0 = G.oy - P.R - cs;
    const cols = Math.ceil((G.ox + P.R - x0) / cs) + 1, rows = Math.ceil((P.R + G.inner) / cs) + 2;
    const a = new Uint8Array(cols * rows), jx = new Float32Array((cols + 1) * (rows + 1)), jy = new Float32Array((cols + 1) * (rows + 1));
    const g = { key, cs, x0, y0, cols, rows, a, jx, jy, n: 0, ax: G.ax, ox: G.ox, oy: G.oy, R: P.R, inner: G.inner, dirty: 1, cv: null };
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
      let hit = false;
      for (let u = 0; u <= 2 && !hit; u++) for (let v = 0; v <= 2 && !hit; v++) hit = multIn(g, x0 + (i + u / 2) * cs, y0 + (j + v / 2) * cs);
      a[j * cols + i] = hit ? 1 : 2; if (hit) g.n++;
    }
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
      const k = j * (cols + 1) + i;
      jx[k] = i ? (S.rng() - 0.5) * cs * 0.55 : 0; jy[k] = (S.rng() - 0.5) * cs * 0.55;
    }
    S.gl = g;
  },
  glassHit(P, S, b) {
    const g = S.gl, cs = g.cs, r = b.r;
    const i0 = Math.max(0, Math.floor((b.x - r - g.x0) / cs)), i1 = Math.min(g.cols - 1, Math.floor((b.x + r - g.x0) / cs));
    const j0 = Math.max(0, Math.floor((b.y - r - g.y0) / cs)), j1 = Math.min(g.rows - 1, Math.floor((b.y + r - g.y0) / cs));
    let hi = -1;
    for (let j = j0; j <= j1 && hi < 0; j++) for (let i = i0; i <= i1; i++) {
      if (g.a[j * g.cols + i] !== 1) continue;
      const cx0 = g.x0 + i * cs, cy0 = g.y0 + j * cs, qx = clamp(b.x, cx0, cx0 + cs), qy = clamp(b.y, cy0, cy0 + cs);
      if ((qx - b.x) ** 2 + (qy - b.y) ** 2 < r * r && multIn(g, qx, qy)) { hi = j * g.cols + i; break; }
    }
    if (hi < 0) return false;
    const rr = cs * (1.4 + S.rng() * 1.6), k0 = Math.ceil(rr / cs) + 1;
    const bi = Math.floor((b.x - g.x0) / cs), bj = Math.floor((b.y - g.y0) / cs);
    const kill = (k) => {
      g.a[k] = 0; g.n--;
      const i = k % g.cols, j = (k / g.cols) | 0, cx = g.x0 + (i + 0.5) * cs, cy = g.y0 + (j + 0.5) * cs;
      for (let m = S.rng() < 0.5 ? 2 : 1; m > 0 && S.sh.length < SHMAX; m--) {
        let dx = cx - b.x, dy = cy - b.y;
        const d = Math.hypot(dx, dy) || 1, sp = 150 + S.rng() * 320, an = (S.rng() - 0.5) * 1.2, c = Math.cos(an), s = Math.sin(an);
        dx /= d; dy /= d;
        const max = 0.6 + S.rng() * 0.4;
        S.sh.push({ x: cx + (S.rng() - 0.5) * cs * 0.5, y: cy + (S.rng() - 0.5) * cs * 0.5, vx: (dx * c - dy * s) * sp + b.vx * 0.15, vy: (dx * s + dy * c) * sp + b.vy * 0.15, a: S.rng() * TAU, va: (S.rng() - 0.5) * 14, s: cs * (0.22 + S.rng() * 0.3), life: max, max });
      }
    };
    kill(hi);
    for (let j = Math.max(0, bj - k0); j <= Math.min(g.rows - 1, bj + k0); j++) {
      for (let i = Math.max(0, bi - k0); i <= Math.min(g.cols - 1, bi + k0); i++) {
        const k = j * g.cols + i;
        if (g.a[k] !== 1) continue;
        const cx = g.x0 + (i + 0.5) * cs, cy = g.y0 + (j + 0.5) * cs;
        if ((cx - b.x) ** 2 + (cy - b.y) ** 2 < rr * rr) kill(k);
      }
    }
    g.dirty = 1; b.dead = 1;
    particles(S, b.x, b.y, 10, b.c, 320, 0.45, 500);
    ev(S, 0.6, 2);
    if (S.balls.length < GFAST_MIN) S.q.push(1);
    return true;
  },
  init(P, S) {
    S.balls = []; S.q = []; S.qt = 0; S.full = 0; S.pulse = {}; S.sh = []; S.fx = []; S.nsp = 0;
    this.glassInit(P, S);
    for (let i = 0; i < P.start; i++) S.q.push(1);
  },
  col(P, S) { return P.cycle ? `hsl(${(S.t * 28) % 360},85%,65%)` : P.wall; },
  spawn(P, S, G) {
    const pal = palOf(P, 'candy');
    let v = P.launch * (0.9 + S.rng() * 0.25);
    S.nsp = (S.nsp || 0) + 1;
    if (S.gl && S.gl.n > 0) {
      const h = G.spawn[1] - (G.oy - P.R) + P.ballR * 4, vt = Math.sqrt(2 * P.grav * h);
      if (S.balls.length < GFAST_MIN) v = Math.min(v, vt * 0.9);
      else if (S.rng() < GFAST) v = Math.max(v, vt * (1.1 + S.rng() * 0.2));
    }
    S.balls.push({ x: G.spawn[0] + (S.rng() - 0.5) * P.tube * 0.3, y: G.spawn[1], vx: (S.rng() - 0.5) * 40, vy: v, r: P.ballR, c: pal[(S.rng() * pal.length) | 0], pass: 0 });
  },
  step(P, S, dt) {
    const G = this.geo(P), F = G.fang, e = P.bounce;
    if (!S.sh) S.sh = [];
    if ((S.gl ? S.gl.key : '') !== this.glassKey(P)) this.glassInit(P, S);
    const gl = S.gl && S.gl.n > 0 ? S.gl : null;
    S.idle = (S.idle || 0) + dt;
    const pu = pace(P, S), pcap = pu === null ? P.max : Math.max(P.start, Math.min(P.max, P.start + (P.max - P.start) * paceF(pu)));
    const behind = pu !== null && S.balls.length < pcap * 0.6;
    S.qt -= dt;
    if (S.q.length && S.qt <= 0 && S.balls.length < pcap) {
      S.q.pop(); this.spawn(P, S, G); S.qt = P.gap / (1 + S.q.length / 6) / (behind ? 3 : 1);
    }
    for (const b of S.balls) {
      b.vy += P.grav * dt; b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.vx < 0 && b.y > G.oy && b.x <= G.ax && b.x - b.vx * dt > G.ax && (b.y - G.oy) ** 2 > G.inner * G.inner && ++b.pass > 1) {
        const vb0 = Math.hypot(b.vx, b.vy), vn = Math.sqrt(2 * P.grav * (b.y - G.oy + P.R * Math.min(MSWING[1], MSWING[0] * b.pass)));
        if (vb0 > 1e-6 && vb0 < vn) { b.vx *= vn / vb0; b.vy *= vn / vb0; }
      }
      const vb = Math.hypot(b.vx, b.vy);
      let hit = false;
      if (gl && this.glassHit(P, S, b)) { S.idle = 0; continue; }
      hit = arcHit(b, G.ox, G.oy, P.R, Math.PI, TAU, MW, e) || hit;
      hit = arcHit(b, G.ax, G.oy, G.outer, 0, Math.PI, MW, e) || hit;
      for (const a of G.arcs) hit = arcHit(b, G.ax, G.oy, a, 0, Math.PI, MW, e) || hit;
      for (let i = 0; i < 3; i++) {
        const A = F[i], B = F[(i + 1) % 3];
        if (segHit(b, b.r + 2, A[0], A[1], B[0], B[1], 0.5)) { hit = true; if (vb > 500 && S.rng() < 6 / S.balls.length) ev(S, 0.5, 0); }
      }
      if (hit && vb > 700 && S.rng() < 3 / S.balls.length) ev(S, 0.25, 0);
      for (const B of G.bub) {
        const dx = b.x - B.x, dy = b.y - B.y;
        if (dx * dx + dy * dy < (b.r + B.r) ** 2) {
          b.dead = 1; S.idle = 0; S.pulse[B.id] = 0.35; ev(S, 1, B.big ? 3 : 1);
          for (let j = 0; j < B.k * (behind ? 2 : 1); j++) S.q.push(1);
          break;
        }
      }
      if (vb < 30) { b.slow = (b.slow || 0) + dt; if (b.slow > 1) { b.vx = (S.rng() - 0.5) * 300; b.vy = -400; b.slow = 0; } } else b.slow = 0;
      if (b.y > H + 200 || b.x < -200 || b.x > W + 200) b.dead = 1;
      limitSpeed(b, 0, 3000);
    }
    if (S.idle > 8 && S.balls.length && pace(P, S) === null) { for (const b of S.balls) { b.dead = 1; S.q.push(1); } S.idle = 0; }
    const before = S.balls.length;
    S.balls = S.balls.filter((b) => !b.dead);
    if (S.balls.length < before && S.balls.length + S.q.length === 0) S.q.push(1);
    if (S.q.length > P.max) S.q.length = P.max;
    for (const k in S.pulse) S.pulse[k] = Math.max(0, S.pulse[k] - dt);
    if (S.sh.length) {
      const gg = P.grav * 0.7;
      for (const s of S.sh) { s.vy += gg * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.a += s.va * dt; s.life -= dt; }
      S.sh = S.sh.filter((s) => s.life > 0);
    }
    if (S.fx.length) stepFx(S, dt);
    const fu = pace(P, S);
    if (S.balls.length + S.q.length >= P.max - 5 && (fu === null || fu >= 1)) { S.full += dt; if (S.full > 5) this.init(P, S); }
    else S.full = 0;
  },
  drawGlass(ctx, S, Hc) {
    const g = S.gl;
    if (!g || g.n <= 0) return;
    const bx = g.ox - 6, by = g.oy - g.R - 6, bw = Math.ceil(g.R + 12), bh = Math.ceil(g.R + g.inner + 12);
    if (!g.cv) { g.cv = Hc.mk(bw, bh); g.dirty = 1; }
    if (!g.cv) return;
    if (g.dirty) {
      const x = g.cv.getContext('2d'), cs = g.cs, C = g.cols;
      const V = (i, j) => { const k = j * (C + 1) + i; return [g.x0 + i * cs + g.jx[k] - bx, g.y0 + j * cs + g.jy[k] - by]; };
      x.clearRect(0, 0, bw, bh); x.save(); x.beginPath();
      x.arc(g.ox - bx, g.oy - by, g.R, -Math.PI / 2, 0);
      x.arc(g.ax - bx, g.oy - by, g.inner, 0, Math.acos(clamp((g.ox - g.ax) / g.inner, -1, 1)));
      x.closePath(); x.clip();
      x.fillStyle = 'rgba(150,210,255,0.26)'; x.beginPath();
      for (let j = 0; j < g.rows; j++) for (let i = 0; i < C; i++) {
        if (g.a[j * C + i] !== 1) continue;
        const p = V(i, j), q = V(i + 1, j), r = V(i + 1, j + 1), s = V(i, j + 1);
        x.moveTo(p[0], p[1]); x.lineTo(q[0], q[1]); x.lineTo(r[0], r[1]); x.lineTo(s[0], s[1]); x.closePath();
      }
      x.fill();
      x.strokeStyle = 'rgba(235,248,255,0.8)'; x.lineWidth = 1.5; x.lineJoin = 'round'; x.beginPath();
      const off = (i, j) => i < 0 || j < 0 || i >= C || j >= g.rows || g.a[j * C + i] === 0;
      const seg = (a, b) => { x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); };
      for (let j = 0; j < g.rows; j++) for (let i = 0; i < C; i++) {
        if (g.a[j * C + i] !== 1) continue;
        if (off(i - 1, j)) seg(V(i, j), V(i, j + 1));
        if (off(i + 1, j)) seg(V(i + 1, j), V(i + 1, j + 1));
        if (off(i, j - 1)) seg(V(i, j), V(i + 1, j));
        if (off(i, j + 1)) seg(V(i, j + 1), V(i + 1, j + 1));
      }
      x.stroke(); x.restore(); g.dirty = 0;
    }
    ctx.drawImage(g.cv, bx, by);
  },
  draw(ctx, P, S, Hc) {
    bg(ctx, P);
    const c = this.col(P, S), G = this.geo(P);
    ctx.strokeStyle = c; ctx.lineWidth = 6; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(G.ax, G.oy, G.outer, 0, Math.PI); ctx.arc(G.ox, G.oy, P.R, Math.PI, TAU); ctx.arc(G.ax, G.oy, G.inner, 0, Math.PI); ctx.stroke();
    for (let j = 0; j < G.arcs.length - 1; j++) { ctx.beginPath(); ctx.arc(G.ax, G.oy, G.arcs[j], 0, Math.PI); ctx.stroke(); }
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(...G.fang[0]); ctx.lineTo(...G.fang[1]); ctx.lineTo(...G.fang[2]); ctx.closePath(); ctx.fill();
    const bc = ['#6ec6f0', '#b062e0', '#4ade80', '#f0a35e', '#f472b6', '#facc15'];
    for (const B of G.bub) {
      const s = 1 + (S.pulse[B.id] || 0) * 0.5;
      ctx.fillStyle = bc[(B.k - 1) % 6]; ctx.beginPath(); ctx.arc(B.x, B.y, B.r * s, 0, TAU); ctx.fill();
      ctx.strokeStyle = B.big ? 'rgba(255,240,170,0.9)' : 'rgba(255,255,255,0.35)'; ctx.lineWidth = B.big ? 3 : 2; ctx.stroke();
      ctx.fillStyle = '#1a1a1a'; ctx.font = `bold ${Math.round(B.r * (B.k > 9 ? 0.62 : 0.72))}px sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('x' + B.k, B.x, B.y + 1);
    }
    this.drawGlass(ctx, S, Hc);
    for (const b of S.balls) {
      ctx.fillStyle = b.c; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 2; ctx.stroke();
    }
    if (S.sh?.length) {
      ctx.fillStyle = 'rgba(205,236,255,0.9)';
      for (const s of S.sh) {
        ctx.globalAlpha = clamp(s.life / s.max, 0, 1);
        const c0 = Math.cos(s.a) * s.s, s0 = Math.sin(s.a) * s.s;
        ctx.beginPath(); ctx.moveTo(s.x + c0, s.y + s0); ctx.lineTo(s.x - s0 * 0.6 - c0 * 0.5, s.y + c0 * 0.6 - s0 * 0.5); ctx.lineTo(s.x + s0 * 0.4 - c0 * 0.7, s.y - c0 * 0.4 - s0 * 0.7); ctx.closePath(); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    drawFx(ctx, S);
  },
};

/* ───────────── 5. Pattern Breaker ───────────── */
const BREAK = {
  name: 'Pattern Breaker',
  styles: [
    { w: 2, set: { pattern: 'spiral', band: [1, 2] } },
    { w: 2, set: { pattern: 'stripes', r: [8, 12] } },
    { w: 2, set: { r: [16, 24], bigR: [40, 60] } },
    { w: 1, set: { grav: [0, 60], kick: [400, 600] } },
    { w: 2, set: { mode: 'eat' } },
    { w: 2, set: {} },
  ],
  params: [
    { k: 'R', l: 'Arena radius', t: 'range', min: 320, max: 520, d: 450 },
    { k: 'pattern', l: 'Pattern', t: 'sel', opts: { rings: 'Rainbow rings', spiral: 'Spiral', stripes: 'Stripes', random: 'Random' }, d: 'rings' },
    { k: 'r', l: 'Dot size', t: 'range', min: 7, max: 24, d: 12, rnd: [9, 16] },
    { k: 'band', l: 'Color band width', t: 'range', min: 1, max: 5, d: 2, rnd: [1, 3] },
    { k: 'bigR', l: 'Heavy ball size', t: 'range', min: 16, max: 60, d: 30, rnd: [22, 40] },
    { k: 'grav', l: 'Gravity', t: 'range', min: 0, max: 300, step: 5, d: 150, rnd: [60, 170] },
    { k: 'kick', l: 'Wall kick speed', t: 'range', min: 300, max: 650, step: 10, d: 550, rnd: [400, 650] },
    { k: 'grow', l: 'Pattern reveal time', t: 'range', min: 0.2, max: 4, step: 0.1, d: 1, u: ' s', rnd: [0.6, 1.5] },
    { k: 'mode', l: 'Ball mode', t: 'sel', opts: { std: 'Standard bounce', eat: 'Eat through dots (wall bounce only)' }, d: 'std' },
    { k: 'trail', l: 'Ball trail', t: 'tg', d: true },
    PACE,
    { k: 'pal', l: 'Palette', t: 'sel', opts: PAL_OPTS, d: 'rainbow' },
    { k: 'bigCol', l: 'Heavy ball color', t: 'col', d: '#ffffff' },
    { k: 'wall', l: 'Arena color', t: 'col', d: '#ffffff' },
    { k: 'bg', l: 'Background', t: 'col', d: '#000000' },
  ],
  init(P, S) {
    const pal = palOf(P, 'rainbow'), r = P.r, dx = r * 2.04, dy = r * 1.77;
    S.sm = [];
    let row = 0;
    const pat = P.pattern === 'random' ? ['rings', 'spiral', 'stripes'][(S.rng() * 3) | 0] : P.pattern;
    for (let y = CY - P.R + r; y < CY + P.R; y += dy, row++) {
      for (let x = CX - P.R + r + ((row % 2) * dx) / 2; x < CX + P.R; x += dx) {
        const ddx = x - CX, ddy = y - CY, d = Math.hypot(ddx, ddy);
        if (d > P.R - r - 6) continue;
        const a = angN(Math.atan2(ddy, ddx)), ring = Math.floor(d / (r * 2 * P.band));
        const ci = pat === 'rings' ? ring : pat === 'spiral' ? Math.floor((a / TAU) * pal.length * 2 + d / (r * 6)) : Math.floor((y - CY + P.R) / (r * 2 * P.band));
        S.sm.push({ x, y, r, d, c: pal[((ci % pal.length) + pal.length) % pal.length] });
      }
    }
    S.big = null; S.total = S.sm.length; S.t0 = S.t; S.fx = [];
  },
  step(P, S, dt) {
    const KICK = Math.min(650, +P.kick || 550), GRAV = Math.min(+P.grav || 0, (KICK * KICK) / (2.1 * P.R));
    if (S.t - S.t0 < P.grow) return;
    if (!S.big) S.big = { x: CX, y: CY, vx: (S.rng() - 0.5) * 500, vy: -300, r: P.bigR };
    const b = S.big;
    b.vy += GRAV * dt; b.x += b.vx * dt; b.y += b.vy * dt; pushTrail(b, 9);
    const dx = b.x - CX, dy = b.y - CY, d = Math.hypot(dx, dy) || 1;
    if (d > P.R - b.r - 3) {
      const nx = dx / d, ny = dy / d;
      b.x = CX + nx * (P.R - b.r - 3); b.y = CY + ny * (P.R - b.r - 3);
      const vn = b.vx * nx + b.vy * ny;
      if (vn > 0) {
        b.vx -= 2 * vn * nx; b.vy -= 2 * vn * ny;
        const sp = Math.hypot(b.vx, b.vy) || 1;
        if (sp < KICK) { b.vx *= KICK / sp; b.vy *= KICK / sp; }
        const eat = P.mode === 'eat', a = (S.rng() - 0.5) * (eat ? 1.8 : 0.5), c = Math.cos(a), s = Math.sin(a), vx = b.vx * c - b.vy * s;
        b.vy = b.vx * s + b.vy * c; b.vx = vx;
        if (eat) {
          const k = 0.8 + S.rng() * 0.45; b.vx *= k; b.vy *= k;
          const vn2 = b.vx * nx + b.vy * ny;
          if (vn2 > 0) { b.vx -= 2 * vn2 * nx; b.vy -= 2 * vn2 * ny; }
        }
        ev(S, 0.6, 0);
      }
    }
    const u = pace(P, S), dn = S.total - S.sm.length, tg = u === null ? 0 : S.total * paceF(u);
    const shield = P.mode !== 'eat' && u !== null && u < 0.97 && dn > tg + S.total * 0.02;
    const br = u !== null && dn < tg - S.total * 0.05 ? b.r * 1.6 : b.r;
    let hit = 0;
    for (const o of S.sm) {
      if (o.dead) continue;
      const ox = o.x - b.x, oy = o.y - b.y, dd = ox * ox + oy * oy;
      if (shield) {
        if (dd < (o.r + b.r) ** 2) {
          const dist = Math.sqrt(dd) || 1;
          reflect(b, -ox / dist, -oy / dist, 1);
          b.x = o.x - (ox / dist) * (o.r + b.r); b.y = o.y - (oy / dist) * (o.r + b.r);
        }
        continue;
      }
      if (dd < (o.r + br) ** 2) { o.dead = 1; hit++; }
    }
    if (hit) { S.sm = S.sm.filter((o) => !o.dead); if (S.rng() < 0.5) ev(S, Math.min(1, 0.3 + hit * 0.1), 1); }
    limitSpeed(b, 200, KICK * 1.4);
    if (S.sm.length < Math.max(3, S.total * 0.02) && (u === null || u >= 1)) {
      S.wait = (S.wait || 0) + dt; if (S.wait > 1.5) { S.wait = 0; this.init(P, S); }
    }
  },
  draw(ctx, P, S, Hc) {
    bg(ctx, P);
    ctx.strokeStyle = P.wall;
    for (const [w, k] of [[24, 0.08], [12, 0.18]]) { ctx.globalAlpha = k; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(CX, CY, P.R, 0, TAU); ctx.stroke(); }
    ctx.globalAlpha = 1; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(CX, CY, P.R, 0, TAU); ctx.stroke();
    const age = S.t - S.t0, lim = age < P.grow ? (age / P.grow) * P.R : 1e9;
    for (const o of S.sm) if (o.d <= lim) Hc.drawBall(ctx, o);
    const b = S.big;
    if (!b) return;
    if (P.trail) trail(ctx, S, b, P.bigCol, b.r, 'ghost');
    ctx.fillStyle = P.bigCol; ctx.beginPath(); ctx.arc(b.x, b.y, b.r, 0, TAU); ctx.fill();
    ctx.strokeStyle = '#999999'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.55, 0, TAU); ctx.stroke();
    ctx.fillStyle = '#111111'; ctx.beginPath(); ctx.arc(b.x, b.y, b.r * 0.22, 0, TAU); ctx.fill();
  },
};

/* ───────────── 6. Laser Battle (Procedural Vector Token Icons) ───────────── */
function drawTokenIcon(ctx, key, R, r) {
  const [kind, id] = key.split('/');
  const sz = r * 2, x0 = R - r, y0 = R - r;
  if (kind === 'f') {
    // Crisp procedural vector country flags
    const stripeH = (cols) => cols.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(x0, y0 + (sz * i) / cols.length, sz, sz / cols.length + 1); });
    const stripeV = (cols) => cols.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(x0 + (sz * i) / cols.length, y0, sz / cols.length + 1, sz); });
    if (id === 'ru') stripeH(['#ffffff', '#0039a6', '#d52b1e']);
    else if (id === 'de') stripeH(['#111111', '#dd0000', '#ffce00']);
    else if (id === 'am') stripeH(['#d90012', '#0033a0', '#f2a800']);
    else if (id === 'fr') stripeV(['#002395', '#ffffff', '#ed2939']);
    else if (id === 'it') stripeV(['#009246', '#ffffff', '#ce2b37']);
    else if (id === 'pl') stripeH(['#ffffff', '#dc143c']);
    else if (id === 'ua') stripeH(['#0057b7', '#ffd700']);
    else if (id === 'jp') { ctx.fillStyle = '#ffffff'; ctx.fillRect(x0, y0, sz, sz); ctx.fillStyle = '#bc002d'; ctx.beginPath(); ctx.arc(R, R, r * 0.52, 0, TAU); ctx.fill(); }
    else if (id === 'us') {
      for (let i = 0; i < 9; i++) { ctx.fillStyle = i % 2 ? '#ffffff' : '#b22234'; ctx.fillRect(x0, y0 + (sz * i) / 9, sz, sz / 9 + 1); }
      ctx.fillStyle = '#3c3b6e'; ctx.fillRect(x0, y0, sz * 0.52, sz * 0.52);
      ctx.fillStyle = '#ffffff'; for (let gy = 0; gy < 3; gy++) for (let gx = 0; gx < 3; gx++) { ctx.beginPath(); ctx.arc(x0 + sz * (0.14 + gx * 0.13), y0 + sz * (0.15 + gy * 0.12), r * 0.06, 0, TAU); ctx.fill(); }
    } else if (id === 'cn') {
      ctx.fillStyle = '#de2910'; ctx.fillRect(x0, y0, sz, sz);
      ctx.fillStyle = '#ffde00'; drawStar(ctx, x0 + sz * 0.34, y0 + sz * 0.38, r * 0.28, 5);
    } else if (id === 'br') {
      ctx.fillStyle = '#009b3a'; ctx.fillRect(x0, y0, sz, sz);
      ctx.fillStyle = '#fedf00'; ctx.beginPath(); ctx.moveTo(R, y0 + sz * 0.14); ctx.lineTo(x0 + sz * 0.88, R); ctx.lineTo(R, y0 + sz * 0.86); ctx.lineTo(x0 + sz * 0.12, R); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#002776'; ctx.beginPath(); ctx.arc(R, R, r * 0.38, 0, TAU); ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = r * 0.09; ctx.beginPath(); ctx.arc(R, R + r * 0.55, r * 0.65, -Math.PI * 0.72, -Math.PI * 0.28); ctx.stroke();
    } else if (id === 'gb') {
      ctx.fillStyle = '#012169'; ctx.fillRect(x0, y0, sz, sz);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = r * 0.34;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + sz, y0 + sz); ctx.moveTo(x0 + sz, y0); ctx.lineTo(x0, y0 + sz); ctx.stroke();
      ctx.strokeStyle = '#c8102e'; ctx.lineWidth = r * 0.14;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x0 + sz, y0 + sz); ctx.moveTo(x0 + sz, y0); ctx.lineTo(x0, y0 + sz); ctx.stroke();
      ctx.fillStyle = '#ffffff'; ctx.fillRect(R - r * 0.24, y0, r * 0.48, sz); ctx.fillRect(x0, R - r * 0.24, sz, r * 0.48);
      ctx.fillStyle = '#c8102e'; ctx.fillRect(R - r * 0.14, y0, r * 0.28, sz); ctx.fillRect(x0, R - r * 0.14, sz, r * 0.28);
    } else if (id === 'tr') {
      ctx.fillStyle = '#e30a17'; ctx.fillRect(x0, y0, sz, sz);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(R - r * 0.1, R, r * 0.4, 0, TAU); ctx.fill();
      ctx.fillStyle = '#e30a17'; ctx.beginPath(); ctx.arc(R + r * 0.04, R, r * 0.32, 0, TAU); ctx.fill();
      ctx.fillStyle = '#ffffff'; drawStar(ctx, R + r * 0.32, R, r * 0.17, 5);
    } else if (id === 'in') {
      stripeH(['#ff9933', '#ffffff', '#138808']);
      ctx.strokeStyle = '#000080'; ctx.lineWidth = r * 0.08; ctx.beginPath(); ctx.arc(R, R, r * 0.24, 0, TAU); ctx.stroke();
    } else if (id === 'kr') {
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x0, y0, sz, sz);
      ctx.fillStyle = '#cd2e3a'; ctx.beginPath(); ctx.arc(R, R, r * 0.44, Math.PI, 0); ctx.fill();
      ctx.fillStyle = '#0047a0'; ctx.beginPath(); ctx.arc(R, R, r * 0.44, 0, Math.PI); ctx.fill();
    } else if (id === 'ca') {
      stripeV(['#d52b1e', '#ffffff', '#d52b1e']);
      ctx.fillStyle = '#d52b1e'; drawStar(ctx, R, R, r * 0.26, 7);
    } else if (id === 'ar') {
      stripeH(['#74acdf', '#ffffff', '#74acdf']);
      ctx.fillStyle = '#f6b40e'; ctx.beginPath(); ctx.arc(R, R, r * 0.22, 0, TAU); ctx.fill();
    } else if (id === 'kz') {
      ctx.fillStyle = '#00abc2'; ctx.fillRect(x0, y0, sz, sz);
      ctx.fillStyle = '#ffec2d'; ctx.beginPath(); ctx.arc(R, R, r * 0.32, 0, TAU); ctx.fill();
    }
    return;
  }
  if (kind === 'o') {
    // Stylized fruits on dark backdrop
    ctx.fillStyle = '#14141f'; ctx.fillRect(x0, y0, sz, sz);
    const cols = { apple: ['#ef4444', '#22c55e'], orange: ['#f97316', '#22c55e'], lemon: ['#facc15', '#84cc16'], cherry: ['#e11d48', '#22c55e'], melon: ['#22c55e', '#fb7185'], berry: ['#f43f5e', '#4ade80'], kiwi: ['#84cc16', '#713f12'], grape: ['#a855f7', '#22c55e'] }[id] || ['#ef4444', '#22c55e'];
    if (id === 'melon') {
      ctx.fillStyle = cols[0]; ctx.beginPath(); ctx.arc(R, R + r * 0.05, r * 0.65, 0, Math.PI); ctx.fill();
      ctx.fillStyle = cols[1]; ctx.beginPath(); ctx.arc(R, R + r * 0.05, r * 0.52, 0, Math.PI); ctx.fill();
      ctx.fillStyle = '#111'; for (const dx of [-0.22, 0, 0.22]) { ctx.beginPath(); ctx.arc(R + dx * r, R + r * 0.28, r * 0.06, 0, TAU); ctx.fill(); }
    } else if (id === 'grape') {
      ctx.fillStyle = cols[0];
      for (const [gx, gy] of [[0, -0.25], [-0.22, 0], [0.22, 0], [-0.12, 0.25], [0.12, 0.25], [0, 0.45]]) { ctx.beginPath(); ctx.arc(R + gx * r, R + gy * r, r * 0.2, 0, TAU); ctx.fill(); }
      ctx.fillStyle = cols[1]; ctx.fillRect(R - r * 0.05, R - r * 0.55, r * 0.1, r * 0.22);
    } else if (id === 'cherry') {
      ctx.strokeStyle = cols[1]; ctx.lineWidth = r * 0.09; ctx.beginPath(); ctx.moveTo(R - r * 0.25, R + r * 0.1); ctx.quadraticCurveTo(R, R - r * 0.55, R + r * 0.25, R + r * 0.1); ctx.stroke();
      ctx.fillStyle = cols[0]; ctx.beginPath(); ctx.arc(R - r * 0.26, R + r * 0.22, r * 0.24, 0, TAU); ctx.arc(R + r * 0.26, R + r * 0.22, r * 0.24, 0, TAU); ctx.fill();
    } else {
      ctx.fillStyle = cols[0]; ctx.beginPath(); ctx.arc(R, R + r * 0.08, r * 0.54, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.arc(R - r * 0.18, R - r * 0.12, r * 0.16, 0, TAU); ctx.fill();
      ctx.fillStyle = cols[1]; ctx.beginPath(); ctx.ellipse(R + r * 0.14, R - r * 0.48, r * 0.22, r * 0.11, -0.5, 0, TAU); ctx.fill();
    }
    return;
  }
  // Geometric neon emblems / social / badge monograms
  const BADGES = {
    's/diamond': ['#06b6d4', '◆'], 's/bolt': ['#facc15', '⚡'], 's/crown': ['#f59e0b', '★'], 's/flame': ['#ef4444', '▲'],
    's/moon': ['#818cf8', '☾'], 's/sun': ['#fb923c', '☀'], 's/shield': ['#22c55e', '⬟'], 's/nova': ['#ec4899', '✦'],
    'p/yt': ['#ff0000', '▶'], 'p/tt': ['#111118', '♪'], 'p/ig': ['#e1306c', '◎'], 'p/tw': ['#9146ff', 'TV'],
    'p/tg': ['#26a5e4', '➤'], 'p/dc': ['#5865f2', 'DC'], 'p/x': ['#111118', 'X'], 'p/rd': ['#ff4500', 'R'],
    'p/st': ['#1b2838', 'ST'], 'p/rb': ['#27272a', 'RB'],
    'b/a': ['#18181b', 'A'], 'b/g': ['#2563eb', 'G'], 'b/n': ['#dc2626', 'N'], 'b/s': ['#16a34a', 'S'],
    'b/m': ['#eab308', 'M'], 'b/t': ['#ef4444', 'T'], 'b/b': ['#0284c7', 'B'], 'b/f': ['#ea580c', 'F'],
    'b/l': ['#ca8a04', 'L'], 'b/p': ['#7c3aed', 'P'],
  };
  const [bgc, txt] = BADGES[key] || ['#312e81', (id || '?').toUpperCase().slice(0, 2)];
  ctx.fillStyle = bgc; ctx.fillRect(x0, y0, sz, sz);
  ctx.fillStyle = lumH(bgc) > 0.55 ? '#111111' : '#ffffff';
  ctx.font = `bold ${Math.round(r * (txt.length > 1 ? 0.72 : 0.92))}px sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(txt, R, R + 1);
}
function drawStar(ctx, cx, cy, r, pts) {
  ctx.beginPath();
  for (let i = 0; i < pts * 2; i++) {
    const rr = i % 2 ? r * 0.42 : r, a = (i * Math.PI) / pts - Math.PI / 2;
    if (i) ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    else ctx.moveTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath(); ctx.fill();
}

function rayX(tpx, tpy, tx, ty, wx, wy, epx, epy, ex, ey) {
  const s0 = (tpx - wx) * (epy - wy) - (tpy - wy) * (epx - wx);
  const s1 = (tx - wx) * (ey - wy) - (ty - wy) * (ex - wx);
  if (s0 * s1 > 0 || (s0 === 0 && s1 === 0)) return false;
  const dx = wx - tx, dy = wy - ty, L = dx * dx + dy * dy;
  const u = ((ex - tx) * dx + (ey - ty) * dy) / (L || 1);
  return u > 0 && u < 1;
}

const LASER = {
  name: 'Laser Battle', cap: 220, capP: [48, 32], grace: 0.6, warm: 0.3, cu: 2, lv: 0.5, fadeK: 0.5, lifeK: 0.22, pull: 0.46, gulp: 0.22,
  styles: [
    { w: 2, set: { n: 2, tokR: [50, 60] } },
    { w: 2, set: { n: [6, 8], tokR: [30, 38] } },
    { w: 1, set: { speed: [220, 280], gain: [7, 10] } },
    { w: 2, set: {} },
  ],
  sets: {
    letters: { l: 'Letters' },
    flags: { l: 'Countries', k: ['f/us', 'f/ru', 'f/cn', 'f/de', 'f/fr', 'f/jp', 'f/br', 'f/it', 'f/gb', 'f/am', 'f/kz', 'f/tr', 'f/in', 'f/kr', 'f/ca', 'f/ar', 'f/pl', 'f/ua'] },
    fruit: { l: 'Fruits', k: ['o/apple', 'o/orange', 'o/lemon', 'o/cherry', 'o/melon', 'o/berry', 'o/kiwi', 'o/grape'] },
    shapes: { l: 'Emblems', k: ['s/diamond', 's/bolt', 's/crown', 's/flame', 's/moon', 's/sun', 's/shield', 's/nova'] },
    social: { l: 'Social & Gaming', k: ['p/yt', 'p/tt', 'p/ig', 'p/tw', 'p/tg', 'p/dc', 'p/x', 'p/rd', 'p/st', 'p/rb'] },
    brands: { l: 'Monogram Badges', k: ['b/a', 'b/g', 'b/n', 'b/s', 'b/m', 'b/t', 'b/b', 'b/f', 'b/l', 'b/p'] },
  },
  params: [
    { k: 'R', l: 'Arena radius', t: 'range', min: 320, max: 520, d: 450 },
    { k: 'set', l: 'Fighter pack', t: 'sel', opts: { letters: 'Letters', flags: 'Countries', fruit: 'Fruits', shapes: 'Emblems', social: 'Social & Gaming', brands: 'Monogram Badges' }, d: 'flags' },
    { k: 'n', l: 'Fighters', t: 'range', min: 2, max: 8, d: 4, rnd: [3, 6] },
    { k: 'labels', l: 'Custom labels (comma-separated)', t: 'text', d: 'A,B,C,D,E,F,G,H', if: (P) => P.set === 'letters' },
    { k: 'pal', l: 'Beam palette', t: 'sel', opts: { neon: 'Neon', rainbow: 'Rainbow', candy: 'Candy', ice: 'Ice', fire: 'Fire' }, d: 'neon' },
    { k: 'rays0', l: 'Starting rays', t: 'range', min: 3, max: 48, d: 16, rnd: [12, 22] },
    { k: 'gain', l: 'Rays per wall hit', t: 'range', min: 1, max: 20, d: 6, rnd: [4, 9] },
    { k: 'spread', l: 'Ray fan spread', t: 'range', min: 5, max: 90, d: 30, u: '°', rnd: [20, 45] },
    { k: 'speed', l: 'Fighter speed', t: 'range', min: 50, max: 900, step: 10, d: 330, rnd: [260, 420] },
    { k: 'tokR', l: 'Fighter size', t: 'range', min: 16, max: 60, d: 42, rnd: [32, 50] },
    PACE,
    { k: 'score', l: 'Show "+N" popups', t: 'tg', d: true },
    { k: 'stealFx', l: 'Shockwave ring on steal', t: 'tg', d: true },
    { k: 'wall', l: 'Arena color', t: 'col', d: '#ffffff' },
    { k: 'bg', l: 'Background', t: 'col', d: '#000000' },
  ],
  span(P, S) { return S.dur > 0 && P.pace !== false ? S.dur : 30; },
  cols(P, n) {
    const pal = palOf(P, 'neon');
    if (n <= pal.length) return pal.slice(0, n);
    return Array.from({ length: n }, (_, i) => hsl2hex((200 + (i * 360) / n) % 360, 95, 62));
  },
  capOf(n) { return n <= 4 ? LASER.capP[0] : LASER.capP[1]; },
  ray(P, S, a, life) { return { a, d: life === Infinity ? Infinity : S.t + life * (1 - LASER.lv + 2 * LASER.lv * S.rng()) }; },
  init(P, S) {
    const n = clamp(P.n | 0, 2, 8), lab = String(P.labels || '').split(',').map((x) => x.trim());
    const cols = this.cols(P, n), set = this.sets[P.set] || this.sets.letters;
    S.tk = []; S.txt = []; S.fl = []; S.win = 0; S.winner = -1; S.r0 = S.t;
    let pics = null;
    if (set.k) {
      pics = set.k.slice();
      for (let i = pics.length - 1; i > 0; i--) { const j = (S.rng() * (i + 1)) | 0; [pics[i], pics[j]] = [pics[j], pics[i]]; }
    }
    const life = this.span(P, S) * LASER.lifeK, a0 = S.rng() * TAU;
    const R0 = Math.min(Math.max(1, P.rays0 | 0), this.capOf(n), Math.floor(LASER.cap / n)), sec = (TAU / n) * 0.8;
    for (let i = 0; i < n; i++) {
      const am = a0 + (i / n) * TAU, va = S.rng() * TAU, ry = [];
      for (let j = 0; j < R0; j++) ry.push(this.ray(P, S, am + ((j + 0.5) / R0 - 0.5) * sec, life));
      S.tk.push({
        x: CX + Math.cos(am) * P.R * 0.5, y: CY + Math.sin(am) * P.R * 0.5,
        vx: Math.cos(va) * P.speed, vy: Math.sin(va) * P.speed, r: P.tokR, c: cols[i],
        l: lab[i] || String.fromCharCode(65 + i), img: pics ? pics[i % pics.length] : null,
        ry, alive: true, glow: 0, lastD: 0,
      });
    }
  },
  wall(P, r) { if (r.wx === undefined) { r.wx = CX + Math.cos(r.a) * P.R; r.wy = CY + Math.sin(r.a) * P.R; } },
  weave(P, S, t, a, solo, rt, sp, tot, nl, life) {
    const avg = tot / nl, own = t.ry.length, lim = Math.min(this.capOf(nl) - own, LASER.cap - tot);
    const g = Math.min(Math.round((P.gain | 0) * (solo ? 1 : Math.min(1, 30 / sp) * clamp((LASER.fadeK * sp - rt) / ((LASER.fadeK - LASER.warm) * sp), 0, 1) * clamp(avg / Math.max(1, own), 1, LASER.cu))), lim);
    if (g <= 0) return 0;
    const s = (P.spread * Math.PI) / 180;
    for (let j = 0; j < g; j++) t.ry.push(this.ray(P, S, a + (S.rng() - 0.5) * s, life));
    ev(S, 0.6, 1);
    if (P.score) S.txt.push({ x: CX + Math.cos(a) * (P.R + 6), y: CY + Math.sin(a) * (P.R + 6), s: '+' + g, c: t.c, life: 1 });
    return g;
  },
  toss(P, S, r, from) {
    const h = (k) => { const v = Math.sin(r.a * 127.1 + S.t * 311.7 + k * 74.7) * 43758.5453; return v - Math.floor(v); };
    const was = r.ft !== undefined && S.t - r.ft < r.fw + r.fd ? this.tip(P, r, from, S.t) : from;
    r.ox = was.x; r.oy = was.y; r.oc = from.c; r.ft = S.t;
    r.fw = h(1) * 0.12; r.fd = LASER.pull - 0.05 + h(2) * 0.12;
    r.bend = (h(3) < 0.5 ? -1 : 1) * (0.22 + 0.2 * h(4));
  },
  tip(P, r, t, now) {
    const k = clamp((now - r.ft - r.fw) / r.fd, 0, 1);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(2 - 2 * k, 3) / 2;
    const dx = t.x - r.ox, dy = t.y - r.oy, b = 2 * e * (1 - e) * r.bend;
    let x = r.ox + dx * e - dy * b, y = r.oy + dy * e + dx * b;
    const d = Math.hypot(x - CX, y - CY), m = P.R - 6;
    if (d > m) { x = CX + ((x - CX) * m) / d; y = CY + ((y - CY) * m) / d; }
    return { x, y, e };
  },
  fly(ctx, P, S, fly, lw) {
    const B = new Map(), dots = new Map(), core = [];
    const mixMid = (p, q) => { const x = hex2(p), y = hex2(q); return `rgb(${(x[0] + y[0]) >> 1},${(x[1] + y[1]) >> 1},${(x[2] + y[2]) >> 1})`; };
    const put = (col, w, al, x0, y0, x1, y1) => {
      const k = col + '|' + w + '|' + al;
      let b = B.get(k);
      if (!b) B.set(k, (b = { col, w, al, p: [] }));
      b.p.push(x0, y0, x1, y1);
    };
    for (let i = 0; i < fly.length; i += 2) {
      const t = fly[i], r = fly[i + 1], h = this.tip(P, r, t, S.t), e = h.e;
      const w = e * 1.5 - 0.25, a = clamp(w - 0.2, 0, 1), b = clamp(w + 0.2, 0, 1), dx = r.wx - h.x, dy = r.wy - h.y;
      if (a > 0) put(t.c, lw + 2, 1, h.x, h.y, h.x + dx * a, h.y + dy * a);
      if (b > a) put(mixMid(t.c, r.oc), lw + 2, 0.95, h.x + dx * a, h.y + dy * a, h.x + dx * b, h.y + dy * b);
      if (b < 1) put(r.oc, lw + 1, 0.85, h.x + dx * b, h.y + dy * b, r.wx, r.wy);
      if (e <= 0) continue;
      let q = h;
      for (let z = 0; z < 3; z++) { const n = this.tip(P, r, t, S.t - (z + 1) * 0.055); put(t.c, [15, 10, 5][z], [0.7, 0.45, 0.22][z], q.x, q.y, n.x, n.y); q = n; }
      let d = dots.get(t.c); if (!d) dots.set(t.c, (d = []));
      d.push(h.x, h.y); core.push(h.x, h.y);
    }
    ctx.lineCap = 'round';
    for (const g of B.values()) {
      ctx.strokeStyle = g.col; ctx.lineWidth = g.w; ctx.globalAlpha = g.al; ctx.beginPath();
      for (let i = 0; i < g.p.length; i += 4) { ctx.moveTo(g.p[i], g.p[i + 1]); ctx.lineTo(g.p[i + 2], g.p[i + 3]); }
      ctx.stroke();
    }
    const spot = (xy, rad) => { ctx.beginPath(); for (let i = 0; i < xy.length; i += 2) { ctx.moveTo(xy[i] + rad, xy[i + 1]); ctx.arc(xy[i], xy[i + 1], rad, 0, TAU); } ctx.fill(); };
    ctx.globalAlpha = 0.35; for (const [c, xy] of dots) { ctx.fillStyle = c; spot(xy, 17); }
    ctx.globalAlpha = 1; ctx.fillStyle = '#ffffff'; spot(core, 5); ctx.lineCap = 'butt';
  },
  step(P, S, dt) {
    const live = S.tk.filter((t) => t.alive), sp = this.span(P, S), rt = S.t - S.r0, solo = live.length <= 1, life = solo ? Infinity : sp * LASER.lifeK;
    let tot = 0; for (const t of live) tot += t.ry.length;
    for (const t of live) {
      t.px = t.x; t.py = t.y; t.x += t.vx * dt; t.y += t.vy * dt; t.glow = Math.max(0, t.glow - dt);
      if (bounceInCircle(t, P.R - 4, 1)) tot += this.weave(P, S, t, Math.atan2(t.y - CY, t.x - CX), solo, rt, sp, tot, live.length, life);
      limitSpeed(t, P.speed * 0.85, P.speed * 1.15);
    }
    collideBalls(live, P.tokR, 1);
    if (!solo) for (const t of live) {
      let k = 0; for (const r of t.ry) { if (r.d <= S.t) { if (r.d > t.lastD) t.lastD = r.d; } else t.ry[k++] = r; }
      t.ry.length = k;
    }
    const mv = [];
    for (const t of live) {
      if (!t.ry.length) continue;
      let k = 0;
      for (const r of t.ry) {
        this.wall(P, r);
        let th = null;
        for (const e of live) { if (e !== t && e.px !== undefined && rayX(t.px, t.py, t.x, t.y, r.wx, r.wy, e.px, e.py, e.x, e.y)) { th = e; break; } }
        if (th) mv.push(th, r, t); else t.ry[k++] = r;
      }
      t.ry.length = k;
    }
    let snd = 0;
    for (let i = 0; i < mv.length; i += 3) {
      const th = mv[i], r = mv[i + 1], from = mv[i + 2];
      const dx = r.wx - from.x, dy = r.wy - from.y, u = clamp(((th.x - from.x) * dx + (th.y - from.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      const hx = from.x + dx * u, hy = from.y + dy * u;
      this.toss(P, S, r, from); th.ry.push(r); th.glow = 0.3;
      const fx = P.stealFx !== false;
      if (fx && S.fl.length < 80) S.fl.push({ x: hx, y: hy, c: th.c, t: S.t });
      if (!snd) { snd = 1; ev(S, 0.5, 2); }
      if (S.fx.length < 400) for (let j = 0; j < 3; j++) S.fx.push({ x: hx, y: hy, vx: (S.rng() - 0.5) * 320, vy: (S.rng() - 0.5) * 320, life: 0.45, max: 0.45, col: from.c, g: 0, r: 2 + S.rng() * 2, h: !fx });
    }
    for (const t of live) { const cp = this.capOf(live.length); if (t.ry.length > cp) { t.ry.sort((p, q) => q.d - p.d); t.ry.length = cp; } }
    if (!solo) {
      const warm = rt < LASER.warm * sp;
      for (const t of live) { if (t.ry.length || warm) t.et = 0; else if (!t.et) t.et = S.t; }
      const out = warm ? [] : live.filter((t) => !t.ry.length && S.t - t.et >= LASER.grace);
      if (out.length && live.every((t) => out.includes(t))) {
        let w = out[0]; for (const t of out) if (t.lastD > w.lastD) w = t;
        out.splice(out.indexOf(w), 1);
      }
      for (const t of out) { t.alive = false; ev(S, 1, 3); particles(S, t.x, t.y, 60, t.c, 520, 1.1, 0); }
      const al = S.tk.filter((t) => t.alive);
      if (al.length === 1) {
        S.winner = S.tk.indexOf(al[0]);
        for (const r of al[0].ry) r.d = Infinity;
        particles(S, al[0].x, al[0].y, 90, al[0].c, 700, 1.4, 0); ev(S, 1, 3);
      }
    } else {
      S.win += dt;
      if (!(S.dur > 0 && P.pace !== false) && S.win > 3) this.init(P, S);
    }
    S.fl = S.fl.filter((f) => S.t - f.t < 0.35);
    for (const t of S.txt) t.life -= dt * 0.8;
    S.txt = S.txt.filter((t) => t.life > 0);
    stepFx(S, dt);
  },
  draw(ctx, P, S, Hc) {
    bg(ctx, P);
    let tot = 0; for (const t of S.tk) if (t.alive) tot += t.ry.length;
    const lw = clamp(3.4 - tot / 90, 1.8, 3.2), fly = [], gulp = [];
    for (let i = 0; i < S.tk.length; i++) {
      const t = S.tk[i]; if (!t.alive || !t.ry.length) continue;
      const g = ctx.createRadialGradient(t.x, t.y, 0, t.x, t.y, P.R * 1.1);
      g.addColorStop(0, rgba(t.c, 0.95)); g.addColorStop(1, rgba(t.c, 0.45));
      ctx.strokeStyle = g; ctx.lineWidth = lw; ctx.beginPath();
      for (const r of t.ry) {
        this.wall(P, r);
        if (r.ft !== undefined) {
          const a = S.t - r.ft - r.fw - r.fd;
          if (a < 0) { fly.push(t, r); continue; }
          if (a < LASER.gulp) gulp[i] = Math.max(gulp[i] || 0, Math.sin((Math.PI * a) / LASER.gulp));
        }
        ctx.moveTo(t.x, t.y); ctx.lineTo(r.wx, r.wy);
      }
      ctx.stroke();
    }
    if (fly.length) this.fly(ctx, P, S, fly, lw);
    ctx.strokeStyle = P.wall; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(CX, CY, P.R, 0, TAU); ctx.stroke();
    drawFx(ctx, S);
    for (let i = 0; i < S.tk.length; i++) {
      const t = S.tk[i]; if (!t.alive) continue;
      if (i === S.winner) {
        Hc.halo(ctx, t.x, t.y, t.c, t.r * 2.6);
        ctx.strokeStyle = rgba(t.c, 0.7); ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(t.x, t.y, t.r + 12 + 6 * Math.sin(S.t * 6), 0, TAU); ctx.stroke();
      }
      const gp = gulp[i] || 0, rr = t.r * (1 + 0.14 * gp);
      if (gp) Hc.halo(ctx, t.x, t.y, t.c, Math.round(t.r * (1.5 + 0.5 * gp)));
      const emp = !t.ry.length && i !== S.winner;
      if (emp) ctx.globalAlpha = 0.45 + 0.35 * Math.sin(S.t * 14);
      const ic = t.img ? Hc.icoBall(t.img, t.r) : null;
      if (ic) {
        const w = (ic.width * rr) / t.r, h = (ic.height * rr) / t.r;
        ctx.drawImage(ic, t.x - w / 2, t.y - h / 2, w, h);
      } else {
        ctx.fillStyle = '#0b0b12'; ctx.beginPath(); ctx.arc(t.x, t.y, rr, 0, TAU); ctx.fill();
      }
      ctx.strokeStyle = emp ? '#8a8a94' : t.c; ctx.lineWidth = 5 + t.glow * 20;
      ctx.shadowColor = t.c; ctx.shadowBlur = 16; ctx.beginPath(); ctx.arc(t.x, t.y, rr, 0, TAU); ctx.stroke(); ctx.shadowBlur = 0;
      if (!ic) { ctx.fillStyle = '#ffffff'; ctx.font = `bold ${Math.round(t.r * 0.8)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(t.l, t.x, t.y + 1); }
      ctx.globalAlpha = 1;
    }
    for (const f of S.fl || []) {
      const k = (S.t - f.t) / 0.35; if (k < 0 || k > 1) continue;
      Hc.halo(ctx, f.x, f.y, f.c, Math.round(44 + 36 * k));
      ctx.globalAlpha = 1 - k; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 5 * (1 - k) + 1.5;
      ctx.beginPath(); ctx.arc(f.x, f.y, 18 + 50 * k, 0, TAU); ctx.stroke();
      if (k < 0.35) { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(f.x, f.y, 9 * (1 - k / 0.35) + 2, 0, TAU); ctx.fill(); }
    }
    ctx.globalAlpha = 1;
    ctx.font = 'bold 22px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const t of S.txt) { ctx.globalAlpha = clamp(t.life, 0, 1); ctx.fillStyle = t.c; ctx.fillText(t.s, t.x, t.y); }
    ctx.globalAlpha = 1;
  },
};

/* ───────────── 8. Character Ball in Rings ───────────── */
export const BR_THEMES = {
  cat:     { h0: 175, hs: 150, glow: '#7cf4ff', bgIn: '#1b1040', bgOut: '#06050d', star: '#cfe9ff', body: '#f6f2ff', ink: '#1a1238', acc: '#ff7ab8' },
  ghost:   { h0: 95,  hs: 120, glow: '#9dffd9', bgIn: '#0e2a2e', bgOut: '#030a0c', star: '#d6fff0', body: '#effff9', ink: '#0d2a2a', acc: '#7cf4c8' },
  star:    { h0: 20,  hs: 70,  glow: '#ffd36e', bgIn: '#2b1409', bgOut: '#0a0503', star: '#ffe9b8', body: '#fff2c4', ink: '#3a1d05', acc: '#ffc83d' },
  heart:   { h0: 300, hs: 80,  glow: '#ff8ac6', bgIn: '#2a0b25', bgOut: '#0a0309', star: '#ffd0ec', body: '#ffffff', ink: '#2a0b25', acc: '#ff4d8d' },
  alien:   { h0: 60,  hs: 110, glow: '#b6ff5a', bgIn: '#0f2a0b', bgOut: '#040a03', star: '#e4ffbf', body: '#ffffff', ink: '#0d2a0b', acc: '#8cff3a' },
  robot:   { h0: 200, hs: 60,  glow: '#5ac8ff', bgIn: '#0a1c33', bgOut: '#02060d', star: '#bfe4ff', body: '#e8f1fa', ink: '#0a1c33', acc: '#ffd23d' },
  pumpkin: { h0: 15,  hs: 55,  glow: '#ff9a3c', bgIn: '#2a1006', bgOut: '#0a0402', star: '#ffd9b0', body: '#ffffff', ink: '#1b0a03', acc: '#ff8a1c' },
  skull:   { h0: 270, hs: 110, glow: '#c58bff', bgIn: '#190d33', bgOut: '#05030d', star: '#e0ccff', body: '#f4f0ff', ink: '#190d33', acc: '#ff7ab8' },
  fox:     { h0: 185, hs: 90,  glow: '#ff9a5a', bgIn: '#06242b', bgOut: '#02080b', star: '#c8f1ff', body: '#fff6ea', ink: '#1e0e05', acc: '#ff7a2e' },
  bunny:   { h0: 330, hs: 140, glow: '#ffb3e6', bgIn: '#241033', bgOut: '#07030d', star: '#ffe0f5', body: '#fff6fb', ink: '#241033', acc: '#ff7ab8' },
};
export const BR_CHARS = {
  cat: 'Cat', ghost: 'Ghost', star: 'Star', heart: 'Heart', alien: 'Alien',
  robot: 'Robot', pumpkin: 'Pumpkin', skull: 'Skull', fox: 'Fox', bunny: 'Bunny', random: 'Random',
};
function brPoly(ctx, pts) { ctx.beginPath(); pts.forEach((p, k) => (k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.closePath(); ctx.fill(); }
function brEye(ctx, x, y, rx, ry) { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU); ctx.fill(); }
const BR_SHAPES = {
  cat(ctx, s, T) {
    ctx.shadowColor = T.glow; ctx.shadowBlur = 26; ctx.fillStyle = '#f6f2ff'; ctx.beginPath(); ctx.arc(0, 0.1 * s, s, 0, TAU); ctx.fill();
    brPoly(ctx, [[-0.98 * s, -0.15 * s], [-0.88 * s, -1.3 * s], [-0.18 * s, -0.78 * s]]);
    brPoly(ctx, [[0.98 * s, -0.15 * s], [0.88 * s, -1.3 * s], [0.18 * s, -0.78 * s]]);
    ctx.shadowBlur = 0; ctx.fillStyle = '#1a1238';
    ctx.beginPath(); ctx.ellipse(-0.36 * s, 0.05 * s, 0.13 * s, 0.22 * s, 0.15, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0.36 * s, 0.05 * s, 0.13 * s, 0.22 * s, -0.15, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ff7ab8'; brPoly(ctx, [[-0.1 * s, 0.38 * s], [0.1 * s, 0.38 * s], [0, 0.5 * s]]);
  },
  ghost(ctx, s, T) {
    ctx.shadowColor = T.glow; ctx.shadowBlur = 26; ctx.fillStyle = T.body;
    ctx.beginPath(); ctx.arc(0, -0.15 * s, 0.85 * s, Math.PI, 0); ctx.lineTo(0.85 * s, 0.75 * s);
    for (let k = 0; k < 4; k++) { const x1 = 0.85 * s - (k + 0.5) * 0.425 * s, x2 = 0.85 * s - (k + 1) * 0.425 * s; ctx.quadraticCurveTo(x1, k % 2 ? 0.6 * s : 0.98 * s, x2, 0.75 * s); }
    ctx.closePath(); ctx.fill(); ctx.shadowBlur = 0; ctx.fillStyle = T.ink;
    brEye(ctx, -0.3 * s, -0.2 * s, 0.12 * s, 0.18 * s); brEye(ctx, 0.3 * s, -0.2 * s, 0.12 * s, 0.18 * s); brEye(ctx, 0, 0.18 * s, 0.1 * s, 0.14 * s);
  },
  star(ctx, s, T) {
    ctx.shadowColor = T.glow; ctx.shadowBlur = 26; ctx.fillStyle = T.acc;
    const pts = []; for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? 0.45 * s : s; pts.push([Math.cos(a) * rr, Math.sin(a) * rr + 0.06 * s]); }
    ctx.lineJoin = 'round'; brPoly(ctx, pts); ctx.shadowBlur = 0; ctx.fillStyle = T.ink;
    brEye(ctx, -0.2 * s, 0.05 * s, 0.07 * s, 0.11 * s); brEye(ctx, 0.2 * s, 0.05 * s, 0.07 * s, 0.11 * s);
    ctx.strokeStyle = T.ink; ctx.lineWidth = s * 0.06; ctx.beginPath(); ctx.arc(0, 0.2 * s, 0.14 * s, 0.2, Math.PI - 0.2); ctx.stroke();
  },
  heart(ctx, s, T) {
    ctx.shadowColor = T.glow; ctx.shadowBlur = 26; ctx.fillStyle = T.acc;
    ctx.beginPath(); ctx.moveTo(0, 0.95 * s); ctx.bezierCurveTo(-1.25 * s, 0.05 * s, -0.8 * s, -0.95 * s, 0, -0.35 * s);
    ctx.bezierCurveTo(0.8 * s, -0.95 * s, 1.25 * s, 0.05 * s, 0, 0.95 * s); ctx.fill();
    ctx.shadowBlur = 0; ctx.fillStyle = T.body; brEye(ctx, -0.5 * s, -0.3 * s, 0.11 * s, 0.15 * s);
  },
  alien(ctx, s, T) {
    ctx.shadowColor = T.glow; ctx.shadowBlur = 26; ctx.fillStyle = T.acc;
    ctx.beginPath(); ctx.moveTo(0, -0.98 * s); ctx.bezierCurveTo(s, -0.95 * s, 0.95 * s, 0.1 * s, 0.35 * s, 0.9 * s);
    ctx.quadraticCurveTo(0, 1.05 * s, -0.35 * s, 0.9 * s); ctx.bezierCurveTo(-0.95 * s, 0.1 * s, -s, -0.95 * s, 0, -0.98 * s); ctx.fill();
    ctx.shadowBlur = 0; ctx.fillStyle = T.ink;
    ctx.beginPath(); ctx.ellipse(-0.38 * s, -0.1 * s, 0.26 * s, 0.14 * s, 0.5, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0.38 * s, -0.1 * s, 0.26 * s, 0.14 * s, -0.5, 0, TAU); ctx.fill();
  },
  robot(ctx, s, T) {
    ctx.shadowColor = T.glow; ctx.shadowBlur = 26; ctx.fillStyle = T.body;
    rrect(ctx, -0.82 * s, -0.55 * s, 1.64 * s, 1.35 * s, 0.25 * s); ctx.fill();
    ctx.fillRect(-0.04 * s, -0.95 * s, 0.08 * s, 0.4 * s);
    ctx.beginPath(); ctx.arc(0, -0.97 * s, 0.1 * s, 0, TAU); ctx.fillStyle = T.acc; ctx.fill();
    ctx.shadowBlur = 0; ctx.fillStyle = T.ink; rrect(ctx, -0.62 * s, -0.3 * s, 1.24 * s, 0.55 * s, 0.18 * s); ctx.fill();
    ctx.fillStyle = T.glow; brEye(ctx, -0.3 * s, -0.03 * s, 0.13 * s, 0.13 * s); brEye(ctx, 0.3 * s, -0.03 * s, 0.13 * s, 0.13 * s);
    ctx.fillStyle = T.ink; ctx.fillRect(-0.4 * s, 0.45 * s, 0.8 * s, 0.1 * s);
  },
  pumpkin(ctx, s, T) {
    ctx.shadowColor = T.glow; ctx.shadowBlur = 26; ctx.fillStyle = T.acc;
    for (const dx of [-0.5, 0.5, -0.25, 0.25]) { ctx.beginPath(); ctx.ellipse(dx * s, 0.1 * s, 0.5 * s, 0.82 * s, 0, 0, TAU); ctx.fill(); }
    ctx.shadowBlur = 0; ctx.fillStyle = '#2c7a3a'; brPoly(ctx, [[-0.06 * s, -0.7 * s], [0.12 * s, -0.7 * s], [0.2 * s, -s], [-0.02 * s, -0.95 * s]]);
    ctx.fillStyle = T.ink; brPoly(ctx, [[-0.5 * s, -0.1 * s], [-0.2 * s, -0.1 * s], [-0.35 * s, -0.4 * s]]);
    brPoly(ctx, [[0.5 * s, -0.1 * s], [0.2 * s, -0.1 * s], [0.35 * s, -0.4 * s]]);
    brPoly(ctx, [[-0.55 * s, 0.25 * s], [-0.3 * s, 0.4 * s], [-0.1 * s, 0.3 * s], [0.1 * s, 0.4 * s], [0.3 * s, 0.3 * s], [0.55 * s, 0.25 * s], [0.3 * s, 0.6 * s], [-0.3 * s, 0.6 * s]]);
  },
  skull(ctx, s, T) {
    ctx.shadowColor = T.glow; ctx.shadowBlur = 26; ctx.fillStyle = T.body;
    ctx.beginPath(); ctx.arc(0, -0.15 * s, 0.82 * s, 0, TAU); ctx.fill();
    rrect(ctx, -0.45 * s, 0.4 * s, 0.9 * s, 0.55 * s, 0.15 * s); ctx.fill();
    ctx.shadowBlur = 0; ctx.fillStyle = T.ink;
    brEye(ctx, -0.33 * s, -0.12 * s, 0.22 * s, 0.24 * s); brEye(ctx, 0.33 * s, -0.12 * s, 0.22 * s, 0.24 * s);
    brPoly(ctx, [[0, 0.12 * s], [-0.1 * s, 0.35 * s], [0.1 * s, 0.35 * s]]);
    for (let k = -2; k <= 2; k++) ctx.fillRect(k * 0.16 * s - 0.02 * s, 0.55 * s, 0.04 * s, 0.38 * s);
  },
  fox(ctx, s, T) {
    ctx.shadowColor = T.glow; ctx.shadowBlur = 26; ctx.fillStyle = T.acc;
    brPoly(ctx, [[-0.98 * s, -0.95 * s], [-0.2 * s, -0.5 * s], [-0.95 * s, 0.05 * s]]);
    brPoly(ctx, [[0.98 * s, -0.95 * s], [0.2 * s, -0.5 * s], [0.95 * s, 0.05 * s]]);
    ctx.beginPath(); ctx.moveTo(-0.95 * s, -0.3 * s); ctx.quadraticCurveTo(0, -0.85 * s, 0.95 * s, -0.3 * s); ctx.lineTo(0, 0.98 * s); ctx.closePath(); ctx.fill();
    ctx.shadowBlur = 0; ctx.fillStyle = T.body;
    brPoly(ctx, [[-0.9 * s, -0.1 * s], [0, 0.98 * s], [0, 0.35 * s], [-0.45 * s, 0.1 * s]]);
    brPoly(ctx, [[0.9 * s, -0.1 * s], [0, 0.98 * s], [0, 0.35 * s], [0.45 * s, 0.1 * s]]);
    ctx.fillStyle = T.ink; brEye(ctx, -0.35 * s, -0.1 * s, 0.09 * s, 0.13 * s); brEye(ctx, 0.35 * s, -0.1 * s, 0.09 * s, 0.13 * s); brEye(ctx, 0, 0.88 * s, 0.1 * s, 0.07 * s);
  },
  bunny(ctx, s, T) {
    ctx.shadowColor = T.glow; ctx.shadowBlur = 26; ctx.fillStyle = T.body;
    ctx.beginPath(); ctx.ellipse(-0.35 * s, -0.6 * s, 0.2 * s, 0.42 * s, -0.1, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0.35 * s, -0.6 * s, 0.2 * s, 0.42 * s, 0.1, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0.3 * s, 0.68 * s, 0, TAU); ctx.fill();
    ctx.shadowBlur = 0; ctx.fillStyle = T.acc;
    ctx.beginPath(); ctx.ellipse(-0.35 * s, -0.6 * s, 0.09 * s, 0.28 * s, -0.1, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.ellipse(0.35 * s, -0.6 * s, 0.09 * s, 0.28 * s, 0.1, 0, TAU); ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0.42 * s, 0.07 * s, 0, TAU); ctx.fill();
    ctx.fillStyle = T.ink; brEye(ctx, -0.26 * s, 0.25 * s, 0.07 * s, 0.1 * s); brEye(ctx, 0.26 * s, 0.25 * s, 0.07 * s, 0.1 * s);
  },
};

function brRun(P, G, st, i, spec, tmax, rec) {
  const dt = 1 / 960, g = P.grav, e = P.rest, th2 = P.thick / 2, Rg = { R: G.R[i], gapW: G.gap[i], g0: spec.g0, w: spec.w };
  let { x, y, vx, vy, r, t } = st;
  const hits = [], smp = rec ? [] : null;
  let pass = null, k = 0;
  while (t < tmax) {
    vy += g * dt; x += vx * dt; y += vy * dt;
    for (let it = 0; it < 2; it++) {
      const dx = x - CX, dy = y - CY, d = Math.hypot(dx, dy) || 1e-6, a = Math.atan2(dy, dx), gc = Rg.g0 + Rg.w * t;
      if (d > Rg.R) { pass = { t, a, sp: Math.hypot(vx, vy) }; break; }
      let qx = 0, qy = 0, best = 1e9, cap = false;
      let da = Math.abs((((a - gc) % TAU) + TAU) % TAU);
      if (da > Math.PI) da = TAU - da;
      if (da >= Rg.gapW / 2) { qx = CX + (dx / d) * Rg.R; qy = CY + (dy / d) * Rg.R; best = Math.abs(d - Rg.R); }
      for (const s of [-1, 1]) {
        const ea = gc + (s * Rg.gapW) / 2, ex = CX + Math.cos(ea) * Rg.R, ey = CY + Math.sin(ea) * Rg.R, dd = Math.hypot(x - ex, y - ey);
        if (dd < best) { best = dd; qx = ex; qy = ey; cap = true; }
      }
      const need = r + th2;
      if (best >= need) break;
      let nx = x - qx, ny = y - qy;
      const nl = Math.hypot(nx, ny) || 1e-6;
      nx /= nl; ny /= nl; x = qx + nx * need; y = qy + ny * need;
      const wvx = -Rg.w * (qy - CY), wvy = Rg.w * (qx - CX);
      let rvx = vx - wvx, rvy = vy - wvy;
      const vn = rvx * nx + rvy * ny;
      if (vn < 0) {
        rvx -= (1 + e) * vn * nx; rvy -= (1 + e) * vn * ny;
        vx = wvx + rvx; vy = wvy + rvy;
        if (-vn > 120) hits.push({ t, ang: Math.atan2(qy - CY, qx - CX), dir: Math.atan2(-ny, -nx), near: cap, sp: -vn });
      }
    }
    const sp = Math.hypot(vx, vy);
    if (sp > P.vmax) { vx *= P.vmax / sp; vy *= P.vmax / sp; }
    if (rec && k % 8 === 0) smp.push([t, x, y, r, Math.atan(vx / 900) * 0.6]);
    t += dt; k++;
    if (pass) break;
  }
  return { st: { x, y, vx, vy, r, t }, hits, smp, pass };
}

export function brBuild(P, rng) {
  const N = P.rings | 0, R0 = P.inner, gapR = (P.outer - R0) / Math.max(1, N - 1), G = { R: [], gap: [] };
  for (let i = 0; i < N; i++) { const R = R0 + i * gapR, ri = P.ballR + i * P.grow, clr = 12 + 3 * i; G.R.push(R); G.gap.push((2 * (ri + P.thick / 2 + clr)) / R); }
  const mean = P.roundT / N, a = 1.3, b = 2 - a;
  let st = { x: CX, y: CY, vx: (rng() < 0.5 ? -1 : 1) * (300 + rng() * 120), vy: -(250 + rng() * 150), r: P.ballR, t: 0 };
  const rings = [], hits = [], smp = [];
  for (let i = 0; i < N; i++) {
    const D = Math.max(2.5, mean * (a + ((b - a) * i) / Math.max(1, N - 1))), B = Math.round(D * 0.85);
    let best = null;
    for (let relax = 0; relax < 3 && !best; relax++) {
      const need = Math.round(B * (1 - 0.25 * relax)), lo = 0.75 - 0.1 * relax, hi = 1.3 + 0.2 * relax;
      for (let k = 0; k < 70; k++) {
        const cand = { g0: rng() * TAU, w: (i % 2 ? -1 : 1) * (P.wMin + rng() * (P.wMax - P.wMin)) };
        const r = brRun(P, G, st, i, cand, st.t + D * hi + 0.5, false);
        if (!r.pass) continue;
        const dw = r.pass.t - st.t;
        if (dw < D * lo || r.hits.length < need) continue;
        const sc = r.hits.filter((h) => h.near).length * 2 - Math.abs(dw - D);
        if (!best || sc > best.sc) best = { cand, sc };
      }
    }
    if (!best) {
      for (let k = 0; k < 60 && !best; k++) {
        const cand = { g0: rng() * TAU, w: (i % 2 ? -1 : 1) * (P.wMin + rng() * (P.wMax - P.wMin)) };
        const r = brRun(P, G, st, i, cand, st.t + 40, false);
        if (r.pass) best = { cand };
      }
    }
    const spec = best ? best.cand : { g0: rng() * TAU, w: (i % 2 ? -1 : 1) * P.wMin };
    const r = brRun(P, G, st, i, spec, st.t + 60, true);
    rings.push({ i, R: G.R[i], gapW: G.gap[i], g0: spec.g0, w: spec.w, hits: r.hits, popT: r.pass ? r.pass.t : 1e9 });
    for (const h of r.hits) hits.push({ t: h.t, ring: i, kind: h.near ? 'near' : 'bounce', angle: h.dir, ang: h.ang, sp: h.sp });
    if (r.pass) hits.push({ t: r.pass.t, ring: i, kind: 'pass', angle: r.pass.a, sp: r.pass.sp });
    smp.push(...r.smp);
    st = r.st; st.r += P.grow;
    if (!r.pass) break;
  }
  const dt = 1 / 960, end = st.t + 2.5, lim = P.outer + 40;
  let { x, y, vx, vy, r, t } = st, k = 0;
  while (t < end) {
    vy += P.grav * dt; x += vx * dt; y += vy * dt;
    const dx = x - CX, dy = y - CY, d = Math.hypot(dx, dy) || 1;
    if (d > lim - r) { const nx = dx / d, ny = dy / d, vn = vx * nx + vy * ny; if (vn > 0) { vx -= 2 * vn * nx; vy -= 2 * vn * ny; } x = CX + nx * (lim - r); y = CY + ny * (lim - r); }
    if (k % 8 === 0) smp.push([t, x, y, r, Math.atan(vx / 900) * 0.6]);
    t += dt; k++;
  }
  hits.sort((p, q) => p.t - q.t);
  return { rings, hits, smp, end, N };
}

const BRC = new Map();
let BRA = null;
export function setBrAsync(fn) { BRA = fn; }
function brPut(k, v) { BRC.delete(k); BRC.set(k, v); if (BRC.size > 10) BRC.delete(BRC.keys().next().value); }
function brGet(P, S) {
  const k = JSON.stringify(P) + '|' + S.rng.st(), c = BRC.get(k);
  if (c) { S.rng.set(c.after); return c.br; }
  if (BRA) {
    const st = S.rng.st(); S.brk = k;
    S.brq = Promise.resolve().then(() => BRA(P, st, S)).then((r) => { if (r) brPut(k, r); }, () => { const r = mulberry(st), br = brBuild(P, r); brPut(k, { br, after: r.st() }); });
    return null;
  }
  const br = brBuild(P, S.rng); brPut(k, { br, after: S.rng.st() }); return br;
}
function brTake(S) { const c = S.brk && BRC.get(S.brk); if (c) { S.rng.set(c.after); S.br = c.br; S.brk = null; } }

const CLASSIC = {
  name: 'Character Ball in Rings',
  styles: [
    { w: 2, set: { roundT: [25, 35], wMin: [0.7, 1], wMax: [1.4, 2] } },
    { w: 2, set: { rings: [10, 12], thick: [6, 9] } },
    { w: 2, set: { rings: [5, 6], thick: [16, 20], ballR: [28, 36] } },
    { w: 1, set: { grow: [2.5, 4] } },
    { w: 2, set: {} },
  ],
  params: [
    { k: 'char', l: 'Character', t: 'sel', opts: BR_CHARS, d: 'random' },
    { k: 'rings', l: 'Rings', t: 'range', min: 5, max: 12, d: 9, rnd: [7, 10] },
    { k: 'roundT', l: 'Round length', t: 'range', min: 20, max: 60, d: 50, u: ' s', rnd: [40, 55] },
    { k: 'inner', l: 'Inner radius', t: 'range', min: 50, max: 160, d: 80 },
    { k: 'outer', l: 'Outer radius', t: 'range', min: 300, max: 500, d: 410 },
    { k: 'thick', l: 'Ring thickness', t: 'range', min: 5, max: 20, d: 12, rnd: [10, 14] },
    { k: 'ballR', l: 'Character size', t: 'range', min: 14, max: 40, d: 24, rnd: [22, 26] },
    { k: 'grow', l: 'Growth per ring', t: 'range', min: 0, max: 4, step: 0.1, d: 1.2 },
    { k: 'grav', l: 'Gravity', t: 'range', min: 600, max: 2000, step: 10, d: 1200, rnd: [1100, 1350] },
    { k: 'rest', l: 'Bounciness', t: 'range', min: 0.9, max: 1, step: 0.001, d: 0.997 },
    { k: 'vmax', l: 'Max speed', t: 'range', min: 800, max: 2500, step: 20, d: 1700 },
    { k: 'wMin', l: 'Spin min', t: 'range', min: 0.1, max: 2, step: 0.05, d: 0.5, rnd: [0.4, 0.6] },
    { k: 'wMax', l: 'Spin max', t: 'range', min: 0.2, max: 3, step: 0.05, d: 1.2, rnd: [1, 1.4] },
    { k: 'bgStars', l: 'Background stars', t: 'tg', d: true },
    PACE,
  ],
  theme(P, S) { return BR_THEMES[S.char] || BR_THEMES.cat; },
  init(P, S) {
    S.char = P.char === 'random' ? Object.keys(BR_THEMES)[(S.rng() * 10) | 0] : P.char;
    const rt = S.dur > 0 && P.pace !== false && S.t < 1 ? Math.max(8, S.dur * 0.93) : P.roundT;
    S.t0 = S.t; S.hp = 0; S.bgc = null;
    S.br = brGet({ ...P, roundT: rt }, S);
  },
  step(P, S, dt) {
    if (!S.br) { S.t -= dt; brTake(S); return; }
    const br = S.br, lt = S.t - S.t0;
    while (S.hp < br.hits.length && br.hits[S.hp].t <= lt) {
      const h = br.hits[S.hp++];
      ev(S, h.kind === 'pass' ? 1 : Math.min(1, h.sp / 1200), h.kind === 'pass' ? 1 : 0);
    }
    const u = pace(P, S);
    if (lt > br.end + 1.6 && (u === null || u >= 1)) this.init(P, S);
  },
  sample(S, t) {
    const A = S.br.smp;
    if (!A.length) return [CX, CY, 24, 0];
    let lo = 0, hi = A.length - 1;
    if (t <= A[0][0]) return A[0].slice(1);
    if (t >= A[hi][0]) return A[hi].slice(1);
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (A[m][0] <= t) lo = m; else hi = m; }
    const a = A[lo], b = A[hi], k = (t - a[0]) / ((b[0] - a[0]) || 1);
    return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k, a[4] + (b[4] - a[4]) * k];
  },
  draw(ctx, P, S) {
    const T = this.theme(P, S);
    const g = ctx.createRadialGradient(CX, CY, 40, CX, CY, 900);
    g.addColorStop(0, T.bgIn); g.addColorStop(1, T.bgOut);
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (!S.br) return;
    const br = S.br, N = br.rings.length, lt = S.t - S.t0;
    const hsl = (i, l, a) => `hsla(${T.h0 + (T.hs * i) / Math.max(1, N - 1)},100%,${l}%,${a})`;
    if (P.bgStars) {
      if (!S.bgs) { S.bgs = []; const r = mulberry(77); for (let i = 0; i < 140; i++) S.bgs.push([r() * W, r() * H, 0.6 + r() * 1.4, 0.15 + r() * 0.35]); }
      ctx.fillStyle = T.star;
      for (const s of S.bgs) { ctx.globalAlpha = s[3]; ctx.beginPath(); ctx.arc(s[0], s[1], s[2], 0, TAU); ctx.fill(); }
      ctx.globalAlpha = 1;
    }
    const fadeIn = clamp(lt / 1.2, 0, 1), fadeOut = lt > br.end ? clamp(1 - (lt - br.end) / 1.6, 0, 1) : 1;
    const ring = (R, gc, gw, th, i, al, l, bump, fl) => {
      ctx.save(); ctx.lineCap = 'round';
      const a1 = gc + gw / 2, a2 = gc - gw / 2 + TAU, rr = R + bump;
      ctx.strokeStyle = hsl(i, 60, 1);
      for (const [w, k] of [[th + 16, 0.1], [th + 7, 0.22]]) { ctx.globalAlpha = al * k; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(CX, CY, rr, a1, a2); ctx.stroke(); }
      ctx.globalAlpha = al; ctx.strokeStyle = hsl(i, l, 1); ctx.lineWidth = th; ctx.beginPath(); ctx.arc(CX, CY, rr, a1, a2); ctx.stroke();
      for (const s of [-1, 1]) {
        const a = gc + (s * gw) / 2, px = CX + Math.cos(a) * rr, py = CY + Math.sin(a) * rr, r0 = th * (0.42 + 0.9 * fl);
        ctx.fillStyle = '#ffffff'; ctx.globalAlpha = al * (0.18 + 0.3 * fl); ctx.beginPath(); ctx.arc(px, py, r0 * 2.2 + 10 * fl, 0, TAU); ctx.fill();
        ctx.globalAlpha = al; if (fl > 0) { ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 18 + 26 * fl; }
        ctx.fillStyle = fl > 0 ? '#fff3b0' : '#ffffff'; ctx.beginPath(); ctx.arc(px, py, r0, 0, TAU); ctx.fill(); ctx.shadowBlur = 0;
      }
      ctx.restore();
    };
    for (const R of br.rings) {
      const a0 = clamp(fadeIn * 1.6 - (R.i / N) * 0.6, 0, 1);
      if (a0 <= 0) continue;
      if (lt < R.popT) {
        let bump = 0, fl = 0;
        for (const h of R.hits) { const q = lt - h.t; if (q >= 0 && q < 0.5) bump += 3.5 * Math.exp(-q * 16); if (h.near && q >= 0 && q < 0.35) fl = Math.max(fl, 1 - q / 0.35); }
        ring(R.R * (0.88 + 0.12 * a0), R.g0 + R.w * lt, R.gapW, P.thick, R.i, a0, 60, bump, fl);
        for (const h of R.hits) {
          const q = lt - h.t; if (q < 0 || q > 0.28) continue;
          ctx.save(); ctx.globalAlpha = 1 - q / 0.28; ctx.strokeStyle = '#ffffff'; ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 22;
          ctx.lineWidth = P.thick + 3; ctx.lineCap = 'round'; ctx.beginPath(); ctx.arc(CX, CY, R.R + bump, h.ang - 0.26, h.ang + 0.26); ctx.stroke(); ctx.restore();
        }
      } else {
        const q = (lt - R.popT) / 0.45; if (q >= 1) continue;
        const e = 1 - Math.pow(1 - q, 3);
        ring(R.R * (1 + 0.16 * e), R.g0 + R.w * R.popT, R.gapW, P.thick * (1 - 0.5 * e), R.i, 1 - e, 70, 0, 0);
        ctx.save(); ctx.globalAlpha = (1 - e) * 0.7; ctx.strokeStyle = '#ffffff'; ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 16;
        ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(CX, CY, R.R + 150 * e, 0, TAU); ctx.stroke(); ctx.restore();
      }
    }
    ctx.save();
    br.hits.forEach((h, idx) => {
      const q = lt - h.t; if (q < 0 || q > 0.45) return;
      const rnd = mulberry(idx * 31 + 7), pass = h.kind === 'pass', cnt = pass ? 18 : (h.kind === 'near' ? 12 : 7), col = hsl(h.ring, 75, 1), Rr = br.rings[h.ring].R;
      for (let k = 0; k < cnt; k++) {
        const dir = pass ? h.angle + (rnd() - 0.5) * 1.2 : h.angle + Math.PI + (rnd() - 0.5) * 1.6;
        const sp = 160 + rnd() * 380, px = CX + Math.cos(h.angle) * Rr, py = CY + Math.sin(h.angle) * Rr;
        ctx.globalAlpha = 1 - q / 0.45; ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 8;
        ctx.beginPath(); ctx.arc(px + Math.cos(dir) * sp * q, py + Math.sin(dir) * sp * q + 380 * q * q, Math.max(0.3, 2.6 * (1 - q / 0.6)), 0, TAU); ctx.fill();
      }
    });
    ctx.restore();
    const b = this.sample(S, lt);
    ctx.save();
    for (let k = 12; k >= 1; k--) {
      const p = this.sample(S, Math.max(0, lt - k * 0.012));
      ctx.globalAlpha = 0.28 * (1 - k / 13) * fadeOut; ctx.fillStyle = T.glow;
      ctx.beginPath(); ctx.arc(p[0], p[1], p[2] * (1 - k / 16) * 1.15, 0, TAU); ctx.fill();
    }
    ctx.globalAlpha = fadeOut;
    let sq = null;
    for (const h of br.hits) { const q = lt - h.t; if (h.kind !== 'pass' && q >= 0 && q < 0.11) sq = { ang: h.angle, k: 1 - q / 0.11 }; }
    ctx.translate(b[0], b[1]); ctx.rotate(b[3]);
    if (sq) { ctx.rotate(sq.ang); ctx.scale(1 - sq.k * 0.28, 1 + sq.k * 0.28); ctx.rotate(-sq.ang); }
    (BR_SHAPES[S.char] || BR_SHAPES.cat)(ctx, b[2] * 0.84, T);
    ctx.restore();
  },
};

export const SCENES = { rings: RINGS, multi: MULTI, tube: TUBE, mult: MULT, brk: BREAK, laser: LASER, classic: CLASSIC };

export const CARDS = [
  { id: 'escape_pro', scene: 'rings', name: 'Ring Escape Pro', desc: 'Ball shatters concentric rotating rings with rhythm modes & finale pacing', p: {} },
  { id: 'multiply', scene: 'multi', name: 'Trap Multipliers', desc: 'Spinning trap shapes pinch & double balls until the arena fills', p: {} },
  { id: 'tube', scene: 'tube', name: 'Spiked Shaft', desc: 'Shapes tumble through opposing spikes; exiting spawns 2–5 more at top', p: {} },
  { id: 'mult', scene: 'mult', name: 'Multipliers Under Glass', desc: 'Spiral tube drops balls into xN chutes; smash breakable glass for x10–x20', p: {} },
  { id: 'break', scene: 'brk', name: 'Pattern Breaker', desc: 'Rainbow hex dot pattern grows outward, then a heavy ball smashes & eats it', p: {} },
  { id: 'laser', scene: 'laser', name: 'Laser Battle', desc: 'Fighters weave laser webs & steal enemy rays by slicing them; last wins', p: {} },
  {
    id: 'comet', scene: 'rings', name: 'Comet & Cracked Core',
    desc: 'Comet cracks a floating target orb to expose a burning core that ignites it',
    p: { col1: '#8b8bf5', col2: '#5b57d9', thick: 3.5, rings: 22, inner: 200, gap: 42, rot: 0.7, trail: 'comet', trailCol: '#fbbf24', ballCol: '#d946ef', ballR: 12, brk: 'sparks', orb: true, orbHits: 4, counter: false, stars: true, bg: '#05050c', grav: 900, vmax: 1500, spiral: 14 },
  },
  { id: 'classic_char', scene: 'classic', name: 'Character Ball in Rings', desc: 'Cute vector character bounces through glowing rings with timed escape finale', p: {} },
];

export const CARD_MAP = Object.fromEntries(CARDS.map((c) => [c.id, c]));

export function defaults(scene) {
  const o = {};
  for (const p of SCENES[scene].params) o[p.k] = p.d;
  return o;
}

export function cardParams(card) {
  const c = typeof card === 'string' ? CARD_MAP[card] : card;
  return { ...defaults(c.scene), ...(c.p || {}) };
}

export function cleanStudioParams(cardOrScene, raw = {}) {
  const card = CARD_MAP[cardOrScene];
  const scene = card ? card.scene : cardOrScene;
  const sc = SCENES[scene];
  if (!sc) return {};
  const base = card ? cardParams(card) : defaults(scene);
  const out = { ...base };
  for (const p of sc.params) {
    if (!(p.k in raw)) continue;
    const v = raw[p.k];
    if (p.t === 'range') { if (Number.isFinite(+v)) out[p.k] = clamp(+v, p.min, p.max); }
    else if (p.t === 'tg') { if (typeof v === 'boolean') out[p.k] = v; }
    else if (p.t === 'sel') { if (Object.hasOwn(p.opts, String(v))) out[p.k] = String(v); }
    else if (p.t === 'col') { if (/^#[0-9a-f]{6}$/i.test(String(v || ''))) out[p.k] = String(v).toLowerCase(); }
    else if (p.t === 'text') { out[p.k] = String(v || '').slice(0, 120); }
  }
  if (Array.isArray(raw.palS)) out.palS = raw.palS.filter((c) => /^#[0-9a-f]{6}$/i.test(String(c || ''))).slice(0, 8);
  return out;
}

export function randomize(scene, P, rng) {
  const o = { ...P }, r = rng || Math.random, SC = SCENES[scene];
  let sty = null;
  if (SC.styles?.length) {
    const tw = SC.styles.reduce((a, x) => a + (x.w || 1), 0);
    let q = r() * tw;
    for (const x of SC.styles) { q -= x.w || 1; if (q <= 0) { sty = x; break; } }
    sty = sty || SC.styles[0];
  }
  for (const p of SC.params) {
    if (sty && p.k in sty.set) {
      const v = sty.set[p.k];
      if (Array.isArray(v)) { const st = p.step || 1; o[p.k] = +(Math.round((v[0] + r() * (v[1] - v[0])) / st) * st).toFixed(3); }
      else o[p.k] = v;
      continue;
    }
    if (p.t === 'range') {
      const [a, b] = p.rnd || [p.min, p.max], st = p.step || 1;
      o[p.k] = +(Math.round((a + r() * (b - a)) / st) * st).toFixed(3);
    } else if (p.t === 'sel') {
      const ks = Object.keys(p.opts); o[p.k] = ks[(r() * ks.length) | 0];
    } else if (p.t === 'tg' && !['stars', 'orb', 'pace', 'glass', 'stealFx'].includes(p.k)) {
      o[p.k] = r() < 0.5;
    }
  }
  paint(scene, P, o, r);
  return o;
}

export function newSim(scene, P, seed = 1, dur = 0) {
  const S = { t: 0, seed: seed || 1, dur: +dur || 0, rng: mulberry(seed || 1), fx: [], events: [] };
  SCENES[scene].init(P, S);
  return S;
}

export function stepSim(scene, P, S, dt) {
  const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
  for (let i = 0; i < n; i++) { S.t += h; SCENES[scene].step(P, S, h); }
}

const defaultHelpers = makeCacheHelpers(null);
export function createDrawContext(makeCanvas) {
  const Hc = makeCanvas ? makeCacheHelpers(makeCanvas) : defaultHelpers;
  return (scene, ctx, P, S) => SCENES[scene].draw(ctx, P, S, Hc);
}
export function drawSim(scene, ctx, P, S) {
  SCENES[scene].draw(ctx, P, S, defaultHelpers);
}
