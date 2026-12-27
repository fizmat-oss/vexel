// Shared pieces of the AI city (city3d.js, cityRoom.js): shapes, painted textures and the people.
// Everything is built from simple shapes and textures painted on a canvas: no image files to download.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// Cyberpunk colours: whites and greys become dark violet steel, colours become neon. tone: false keeps a colour (skin).
const tmp = new THREE.Color(), hsl = {};
export function neon(color) {
  tmp.set(color).getHSL(hsl);
  if (hsl.s < 0.2) tmp.setHSL(0.7, 0.35, 0.06 + hsl.l * 0.2);
  else tmp.setHSL(hsl.h, Math.min(1, hsl.s * 1.3), Math.min(0.55, Math.max(0.4, hsl.l)));
  return tmp.getHex();
}
export const mat = (color, { tone = true, ...o } = {}) => new THREE.MeshStandardMaterial({ color: !tone ? color : o.map ? 0xb9b4e0 : neon(color), roughness: 0.75, ...o });
export function box(w, h, d, m, x = 0, y = 0, z = 0) {
  const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  b.position.set(x, y + h / 2, z); b.castShadow = b.receiveShadow = true;
  return b;
}
export function cyl(rt, rb, h, m, x = 0, y = 0, z = 0, seg = 16) {
  const c = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), m);
  c.position.set(x, y + h / 2, z); c.castShadow = c.receiveShadow = true;
  return c;
}
export function ball(r, m, x = 0, y = 0, z = 0, seg = 16) {
  const s = new THREE.Mesh(new THREE.SphereGeometry(r, seg, Math.max(6, seg * 0.6 | 0)), m);
  s.position.set(x, y, z); s.castShadow = true;
  return s;
}
export function group(x = 0, z = 0, rot = 0, ...kids) {
  const g = new THREE.Group(); g.position.set(x, 0, z); g.rotation.y = rot; kids.forEach((k) => g.add(k));
  return g;
}
// Many small boxes as one mesh (fast): [[w, h, d, x, y, z, color?]], coloured per box when colors are given.
export function boxes(list, m) {
  const geos = list.map(([w, h, d, x, y, z, color]) => {
    const g = new THREE.BoxGeometry(w, h, d).translate(x, y + h / 2, z).toNonIndexed();
    if (m.vertexColors) { const c = new THREE.Color(neon(color ?? 0xffffff)), n = g.attributes.position.count; g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n * 3 }, (_, i) => [c.r, c.g, c.b][i % 3]), 3)); }
    return g;
  });
  const mesh = new THREE.Mesh(mergeGeometries(geos), m);
  geos.forEach((g) => g.dispose());
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// Merges the plain, still meshes under root into one mesh per kind of surface (colours kept per vertex), so the
// graphics card draws a building, a tree line or a person's arm in one go. Moving, glowing, see-through and
// textured meshes stay as they are. deep = false: only root's own children. mats: shared materials (one person).
const still = (m) => m.isMesh && !m.children.length && !Array.isArray(m.material) && !m.material.transparent && Object.keys(m.userData).every((k) => k === 'pick');
const plain = (m) => still(m) && m.material.isMeshStandardMaterial && !m.material.map && !m.material.vertexColors && m.material.emissive.getHex() === 0;
export function bake(root, deep = true, mats = new Map()) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert(), buckets = new Map(), shared = new Map(), gone = [];
  const visit = (o) => {
    for (const c of o.children) {
      if (!plain(c) && still(c) && !c.material.vertexColors && c.geometry.attributes.uv) { // glowing or textured: merged with others of the same material
        const g = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone();
        for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a);
        g.applyMatrix4(inv.clone().multiply(c.matrixWorld));
        (shared.get(c.material) || shared.set(c.material, []).get(c.material)).push(g); gone.push(c);
      } else if (plain(c)) {
        const g = c.geometry.index ? c.geometry.toNonIndexed() : c.geometry.clone(), col = c.material.color, n = g.attributes.position.count;
        for (const a of Object.keys(g.attributes)) if (a !== 'position' && a !== 'normal') g.deleteAttribute(a);
        g.applyMatrix4(inv.clone().multiply(c.matrixWorld));
        g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 3).map((_, i) => [col.r, col.g, col.b][i % 3]), 3));
        const key = `${c.material.roughness.toFixed(1)}|${c.material.metalness.toFixed(1)}|${c.material.flatShading}|${c.material.side}`;
        (buckets.get(key) || buckets.set(key, []).get(key)).push(g); gone.push(c);
      }
      if (deep && !c.isSprite) visit(c);
    }
  };
  visit(root);
  for (const c of gone) { c.parent.remove(c); c.geometry.dispose(); }
  for (const [key, geos] of buckets) {
    const [rough, metal, flat, side] = key.split('|');
    if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: +rough, metalness: +metal, flatShading: flat === 'true', side: +side }));
    const m = new THREE.Mesh(mergeGeometries(geos), mats.get(key)); m.castShadow = m.receiveShadow = true; root.add(m);
    geos.forEach((g) => g.dispose());
  }
  for (const [material, geos] of shared) {
    const m = new THREE.Mesh(mergeGeometries(geos), material); m.castShadow = m.receiveShadow = true; root.add(m);
    geos.forEach((g) => g.dispose());
  }
  return root;
}

export const hash = (s) => { let h = [...String(s)].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7); h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); return (h ^ (h >>> 16)) >>> 0; };
export function rng(seed) { let s = (hash(seed) % 2147483646) + 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const css = (hex, light = 0) => { const c = new THREE.Color(hex); if (light) c.offsetHSL(0, 0, light); return `#${c.getHexString()}`; };

// A picture of an emoji and/or text that always faces the camera.
export function label(text, { size = 1, bg = 'rgba(12,10,20,.78)', color = '#fff', font = 34, emoji = false } = {}) {
  const c = document.createElement('canvas'), g = c.getContext('2d'), f = `${emoji ? 96 : font}px "Segoe UI Emoji", "Apple Color Emoji", system-ui, sans-serif`;
  g.font = f;
  const w = Math.ceil(emoji ? 128 : g.measureText(text).width + 28), h = emoji ? 128 : font + 22;
  c.width = w; c.height = h;
  g.font = f; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (!emoji) { g.fillStyle = bg; g.beginPath(); g.roundRect(0, 0, w, h, h / 2.4); g.fill(); }
  g.fillStyle = color; g.fillText(text, w / 2, h / 2 + (emoji ? 6 : 2));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false }));
  size *= 1.7; // readable from the city view
  s.scale.set(size * (w / h), size, 1);
  s.renderOrder = 10;
  return s;
}

// A speech bubble over someone's head: up to 3 lines, white with a little tail.
export function bubble(text, size = 1) {
  const words = String(text).replace(/\s+/g, ' ').trim().split(' '), lines = [];
  for (const w of words) { const l = lines.at(-1); if (l != null && (l + ' ' + w).length <= 28) lines[lines.length - 1] = `${l} ${w}`; else if (lines.length < 3) lines.push(w.slice(0, 28)); else { lines[2] = `${lines[2].slice(0, 25)}…`; break; } }
  const c = document.createElement('canvas'), g = c.getContext('2d'), f = '30px "Segoe UI", "Segoe UI Emoji", system-ui, sans-serif';
  g.font = f;
  const w = Math.ceil(Math.max(...lines.map((l) => g.measureText(l).width)) + 36), h = lines.length * 38 + 38;
  c.width = w; c.height = h;
  g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 3;
  g.beginPath(); g.roundRect(2, 2, w - 4, h - 22, 18); g.moveTo(w / 2 - 12, h - 21); g.lineTo(w / 2, h - 2); g.lineTo(w / 2 + 12, h - 21); g.fill(); g.stroke();
  g.font = f; g.fillStyle = '#111827'; g.textBaseline = 'middle';
  lines.forEach((l, i) => g.fillText(l, 18, 26 + i * 38));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false }));
  s.scale.set(size * 0.9 * (w / h) * (h / 60), size * 0.9 * (h / 60), 1); s.renderOrder = 11; s.center.set(0.5, 0);
  return s;
}
// A canvas texture drawn now (not cached): live numbers on a screen or board.
export function drawn(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---------- painted textures (canvas, cached) ----------
const ADS = [['VEXEL', 'GO VIRAL TONIGHT', '#2dd4bf', '#064e3b'], ['NEON NOODLES', 'ラーメン 24/7', '#facc15', '#7c2d12'], ['AI DREAMS', 'UPLOAD YOUR MIND', '#22d3ee', '#0c4a6e'],
  ['VIEWS = LIFE', 'ビュー・ビュー・ビュー', '#a3e635', '#14532d'], ['HYPER SHORTS', '60 SECONDS OF FAME', '#fb7185', '#831843'], ['CYBER COURT', 'JUSTICE.EXE', '#c4b5fd', '#312e81']];
const cache = new Map();
function paint(key, w, h, draw) {
  let t = cache.get(key);
  if (!t) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h, rng(key));
    t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
    cache.set(key, t);
  }
  return t;
}
// A copy that repeats rx × ry times (the picture itself is shared).
export const tiled = (t, rx, ry) => { const c = t.clone(); c.repeat.set(rx, ry); c.needsUpdate = true; return c; };
const noise = (g, w, h, r, n, colors, size = 2) => { for (let i = 0; i < n; i++) { g.fillStyle = colors[(r() * colors.length) | 0]; g.fillRect(r() * w, r() * h, size, size); } };

export const tex = {
  wood: (base = 0x8a5a32) => paint(`wood${base}`, 512, 512, (g, w, h, r) => {
    const rows = 8, ph = h / rows;
    for (let i = 0; i < rows; i++) {
      for (let x = -r() * 300; x < w; x += 180 + r() * 160) {
        g.fillStyle = css(base, (r() - 0.5) * 0.09); g.fillRect(x, i * ph, 400, ph);
        g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x, i * ph, 2, ph);
      }
      g.strokeStyle = 'rgba(40,20,5,.12)';
      for (let k = 0; k < 7; k++) { const y = i * ph + r() * ph; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + (r() - 0.5) * 8, w * 0.6, y + (r() - 0.5) * 8, w, y); g.stroke(); }
      g.fillStyle = 'rgba(0,0,0,.3)'; g.fillRect(0, i * ph, w, 2);
    }
  }),
  tiles: (a = 0xf5f5f4, b = 0xd6d3d1, n = 4) => paint(`tiles${a}${b}${n}`, 512, 512, (g, w, h, r) => {
    const s = w / n;
    for (let i = 0; i < n; i++) for (let k = 0; k < n; k++) { g.fillStyle = css((i + k) % 2 ? a : b, (r() - 0.5) * 0.03); g.fillRect(i * s, k * s, s, s); }
    g.strokeStyle = 'rgba(120,113,108,.18)'; g.lineWidth = 1.5;
    for (let v = 0; v < 14; v++) { g.beginPath(); let x = r() * w, y = r() * h; g.moveTo(x, y); for (let j = 0; j < 4; j++) { x += (r() - 0.5) * 120; y += (r() - 0.5) * 120; g.lineTo(x, y); } g.stroke(); } // marble veins
    g.strokeStyle = 'rgba(60,55,50,.45)'; g.lineWidth = 3;
    for (let i = 0; i <= n; i++) { g.beginPath(); g.moveTo(i * s, 0); g.lineTo(i * s, h); g.moveTo(0, i * s); g.lineTo(w, i * s); g.stroke(); }
  }),
  carpet: (c = 0x7f1d1d) => paint(`carpet${c}`, 256, 256, (g, w, h, r) => { g.fillStyle = css(c); g.fillRect(0, 0, w, h); noise(g, w, h, r, 5000, [css(c, 0.06), css(c, -0.06), css(c, 0.03)]); }),
  rug: (c = 0x9f1239, d = 0xfbbf24) => paint(`rug${c}${d}`, 512, 384, (g, w, h) => {
    g.fillStyle = css(c); g.fillRect(0, 0, w, h);
    g.strokeStyle = css(d); g.lineWidth = 10; g.strokeRect(22, 22, w - 44, h - 44); g.lineWidth = 3; g.strokeRect(44, 44, w - 88, h - 88);
    g.fillStyle = css(d); g.beginPath(); g.ellipse(w / 2, h / 2, w * 0.18, h * 0.2, 0, 0, Math.PI * 2); g.fill();
    g.fillStyle = css(c); g.beginPath(); g.ellipse(w / 2, h / 2, w * 0.12, h * 0.13, 0, 0, Math.PI * 2); g.fill();
  }),
  wall: (c = 0xf5f0e6, accent = 0xd6c7a1) => paint(`wall${c}${accent}`, 256, 256, (g, w, h, r) => {
    g.fillStyle = css(c); g.fillRect(0, 0, w, h);
    g.fillStyle = css(c, -0.025); for (let x = 0; x < w; x += 64) g.fillRect(x, 0, 24, h);
    g.fillStyle = css(accent); g.globalAlpha = 0.22;
    for (let x = 32; x < w; x += 64) for (let y = 16; y < h; y += 64) { g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 5, y); g.lineTo(x, y + 6); g.lineTo(x - 5, y); g.fill(); }
    g.globalAlpha = 1; noise(g, w, h, r, 600, ['rgba(0,0,0,.03)', 'rgba(255,255,255,.04)']);
  }),
  grass: () => paint('grass', 256, 256, (g, w, h, r) => { g.fillStyle = '#4f7f1a'; g.fillRect(0, 0, w, h); noise(g, w, h, r, 9000, ['#5c8f22', '#466f14', '#6a9d2a', '#3f6612', '#77a832'], 2); }),
  asphalt: () => paint('asphalt', 256, 256, (g, w, h, r) => { g.fillStyle = '#3b3b40'; g.fillRect(0, 0, w, h); noise(g, w, h, r, 7000, ['#46464c', '#323236', '#505056'], 2); }),
  stone: () => paint('stone', 256, 256, (g, w, h, r) => {
    g.fillStyle = '#cfcac2'; g.fillRect(0, 0, w, h); noise(g, w, h, r, 3000, ['#d9d4cc', '#c2bdb5'], 2);
    g.strokeStyle = 'rgba(90,85,80,.35)'; g.lineWidth = 2;
    for (let y = 0; y < h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); for (let x = (y / 32) % 2 ? 0 : 32; x < w; x += 64) { g.beginPath(); g.moveTo(x, y); g.lineTo(x, y + 32); g.stroke(); } }
  }),
  steel: () => paint('steel', 256, 256, (g, w, h, r) => {
    g.fillStyle = '#8b939e'; g.fillRect(0, 0, w, h); noise(g, w, h, r, 2500, ['#97a0ab', '#7f8792'], 1);
    g.fillStyle = '#5b636e'; for (let x = 16; x < w; x += 64) for (let y = 16; y < h; y += 64) { g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill(); }
  }),
  // A framed picture: a landscape or shapes.
  painting: (seed) => paint(`painting${seed}`, 256, 320, (g, w, h, r) => {
    const sky = g.createLinearGradient(0, 0, 0, h); const hue = (r() * 360) | 0;
    sky.addColorStop(0, `hsl(${hue},60%,70%)`); sky.addColorStop(1, `hsl(${(hue + 40) % 360},70%,85%)`); g.fillStyle = sky; g.fillRect(0, 0, w, h);
    if (r() < 0.5) {
      g.fillStyle = `hsl(${(hue + 180) % 360},80%,60%)`; g.beginPath(); g.arc(w * (0.2 + r() * 0.6), h * 0.3, 26, 0, Math.PI * 2); g.fill();
      for (let k = 0; k < 3; k++) { g.fillStyle = `hsl(${(hue + 120 + k * 15) % 360},${30 + k * 10}%,${45 - k * 10}%)`; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 32) g.lineTo(x, h * (0.5 + k * 0.13) + (r() - 0.5) * 60); g.lineTo(w, h); g.fill(); }
    } else for (let k = 0; k < 7; k++) { g.fillStyle = `hsla(${(hue + k * 50) % 360},75%,55%,.8)`; g.beginPath(); g.arc(r() * w, r() * h, 20 + r() * 60, 0, Math.PI * 2); g.fill(); }
  }),
  // What a screen shows: edit (a video editor), chart, code, movie, title (A/B test), tv.
  screen: (kind, seed = 0) => paint(`screen${kind}${seed}`, 512, 300, (g, w, h, r) => {
    g.fillStyle = '#0b1020'; g.fillRect(0, 0, w, h);
    if (kind === 'edit') {
      const p = g.createLinearGradient(0, 0, w, 0); p.addColorStop(0, '#7c3aed'); p.addColorStop(1, '#ec4899'); g.fillStyle = p; g.fillRect(w * 0.3, 14, w * 0.4, h * 0.45);
      g.fillStyle = '#fff'; g.beginPath(); g.moveTo(w * 0.47, h * 0.17); g.lineTo(w * 0.55, h * 0.24); g.lineTo(w * 0.47, h * 0.31); g.fill();
      for (let t = 0; t < 4; t++) for (let x = 10; x < w - 20;) { const len = 30 + r() * 90; g.fillStyle = ['#22d3ee', '#a78bfa', '#f472b6', '#facc15'][t]; g.fillRect(x, h * 0.58 + t * 26, len, 18); x += len + 6; }
      g.fillStyle = '#ef4444'; g.fillRect(w * (0.2 + r() * 0.6), h * 0.55, 3, h * 0.45);
    } else if (kind === 'chart') {
      g.strokeStyle = '#1e293b'; for (let y = 30; y < h; y += 40) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      g.fillStyle = '#334155'; for (let x = 30; x < w; x += 46) { const bh = 30 + r() * 120; g.fillRect(x, h - bh - 10, 26, bh); }
      g.strokeStyle = '#22c55e'; g.lineWidth = 5; g.beginPath(); let y = h * 0.8; g.moveTo(10, y);
      for (let x = 10; x < w; x += 30) { y = Math.max(30, y - r() * 30 + 10); g.lineTo(x, y); } g.stroke();
    } else if (kind === 'code') {
      for (let i = 0; i < 13; i++) { g.fillStyle = ['#93c5fd', '#f9a8d4', '#86efac', '#fde68a', '#cbd5e1'][(r() * 5) | 0]; g.fillRect(16 + (i % 4) * 18, 14 + i * 21, 60 + r() * 300, 10); }
    } else if (kind === 'movie') {
      const p = g.createLinearGradient(0, 0, 0, h); p.addColorStop(0, '#f97316'); p.addColorStop(0.6, '#be185d'); p.addColorStop(1, '#1e1b4b'); g.fillStyle = p; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fde68a'; g.beginPath(); g.arc(w * 0.5, h * 0.55, 50, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#0f0a1e'; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 40) g.lineTo(x, h * 0.72 + (r() - 0.5) * 40); g.lineTo(w, h); g.fill();
    } else if (kind === 'title') {
      g.fillStyle = '#f8fafc'; g.fillRect(0, 0, w, h);
      for (const [x, l, c] of [[20, 'A', '#2563eb'], [w / 2 + 10, 'B', '#db2777']]) {
        g.fillStyle = c; g.fillRect(x, 20, w / 2 - 30, 60); g.fillStyle = '#fff'; g.font = 'bold 44px sans-serif'; g.fillText(l, x + 14, 66);
        g.fillStyle = '#94a3b8'; for (let i = 0; i < 5; i++) g.fillRect(x, 100 + i * 30, (w / 2 - 40) * (0.5 + r() * 0.5), 12);
      }
      g.fillStyle = '#16a34a'; g.font = 'bold 34px sans-serif'; g.fillText('✓', w - 60, 70);
    } else if (kind === 'welcome') {
      g.fillStyle = '#fff7ed'; g.fillRect(0, 0, w, h); g.fillStyle = '#ea580c'; g.font = 'bold 64px sans-serif'; g.textAlign = 'center'; g.fillText('WELCOME', w / 2, h * 0.45);
      g.font = '28px sans-serif'; g.fillStyle = '#9a3412'; g.fillText('new accounts move in here', w / 2, h * 0.7);
    } else { // tv: a colourful show
      for (let i = 0; i < 9; i++) { g.fillStyle = `hsl(${(r() * 360) | 0},80%,60%)`; g.fillRect(r() * w, r() * h, 40 + r() * 160, 30 + r() * 120); }
    }
  }),
  // The view from a window: sky, a skyline, stars at night.
  view: (night) => paint(`view${night}`, 256, 256, (g, w, h, r) => {
    const p = g.createLinearGradient(0, 0, 0, h);
    p.addColorStop(0, night ? '#0b1026' : '#60a5fa'); p.addColorStop(1, night ? '#86198f' : '#dbeafe'); g.fillStyle = p; g.fillRect(0, 0, w, h);
    if (night) noise(g, w, h * 0.6, r, 70, ['#fff', '#fde68a'], 2);
    else { g.fillStyle = 'rgba(255,255,255,.9)'; for (let k = 0; k < 3; k++) { const x = r() * w, y = 30 + r() * 60; g.beginPath(); g.ellipse(x, y, 34, 12, 0, 0, Math.PI * 2); g.fill(); } }
    for (let x = 0; x < w;) { const bw = 20 + r() * 30, bh = 50 + r() * 110; g.fillStyle = night ? '#111827' : '#64748b'; g.fillRect(x, h - bh, bw, bh); if (night) { g.fillStyle = r() < 0.5 ? '#22d3ee' : '#f472b6'; for (let k = 0; k < 6; k++) g.fillRect(x + 4 + r() * (bw - 8), h - bh + 6 + r() * (bh - 12), 3, 4); } x += bw + 2; }
    g.fillStyle = night ? '#1e1b4b' : '#4d7c0f'; g.fillRect(0, h - 12, w, 12);
  }),
  // A sign with words, for the front of a building.
  sign: (text, bg = '#111827', fg = '#fff') => paint(`sign${text}${bg}${fg}`, 512, 128, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg; g.font = 'bold 64px "Segoe UI", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4);
  }),
  // A vertical neon blade sign (East-Asian style), one character under the other.
  vsign: (text, fg = '#22d3ee') => paint(`vsign${text}${fg}`, 128, 512, (g, w, h) => {
    const ch = [...text]; g.fillStyle = '#06030f'; g.fillRect(0, 0, w, h); g.strokeStyle = fg; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = fg; g.shadowColor = fg; g.shadowBlur = 18; g.font = `bold ${Math.min(96, (h - 40) / ch.length)}px "Yu Gothic", Meiryo, "Segoe UI", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    ch.forEach((c, i) => g.fillText(c, w / 2, 20 + ((h - 40) / ch.length) * (i + 0.5)));
  }),
  // Holographic adverts for the towers and the blimp.
  ad: (i) => paint(`ad${i % ADS.length}`, 512, 256, (g, w, h) => {
    const [title, sub, fg, bg] = ADS[i % ADS.length], grad = g.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, bg); grad.addColorStop(1, '#06030f'); g.fillStyle = grad; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.shadowColor = fg; g.shadowBlur = 24; g.textAlign = 'center'; g.font = 'bold 76px "Segoe UI", system-ui, sans-serif'; g.fillText(title, w / 2, 120, w - 30);
    g.shadowBlur = 10; g.font = '38px "Yu Gothic", Meiryo, "Segoe UI", sans-serif'; g.fillText(sub, w / 2, 190, w - 40);
    g.shadowBlur = 0; g.fillStyle = 'rgba(0,0,0,.25)'; for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 2); // scan lines
  }),
  // A strip of glowing text that wraps around (the hologram ring on the government tower).
  band: (text, fg = '#facc15') => paint(`band${text}${fg}`, 1024, 64, (g, w, h) => {
    g.fillStyle = fg; g.shadowColor = fg; g.shadowBlur = 12; g.font = 'bold 44px "Segoe UI", system-ui, sans-serif'; g.textBaseline = 'middle';
    let x = 10; while (x < w) { g.fillText(text, x, h / 2); x += g.measureText(text).width + 40; }
  }),
  emoji: (e) => paint(`emoji${e}`, 128, 128, (g, w, h) => { g.font = '96px "Segoe UI Emoji", "Apple Color Emoji", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e, w / 2, h / 2 + 6); }),
};
// A flat picture (an emoji or a sign) hung on a wall.
export function picture(t, w, h, { glow = false, transparent = false } = {}) {
  const m = glow ? new THREE.MeshBasicMaterial({ map: t, transparent, toneMapped: false }) : mat(0xffffff, { map: t, transparent, roughness: 0.5 });
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
}

// ---------- people ----------
const SKIN = [0xf1c27d, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac, 0xd9a066, 0xa0673f];
const HAIR = [0x2b1b0e, 0xec4899, 0x0f0f0f, 0x22d3ee, 0xd6b370, 0xa855f7, 0x1f2937, 0x84cc16];
const SHIRT = [0x7c3aed, 0x2563eb, 0x0891b2, 0x16a34a, 0xdb2777, 0xea580c, 0xca8a04, 0xdc2626, 0x4f46e5, 0x0d9488, 0xf8fafc, 0x111827];
const PANTS = [0x1e3a8a, 0x1f2937, 0x44403c, 0x334155, 0x78716c, 0x0f172a];
// Clothes and props of the city's staff.
const ROLES = {
  judge: { shirt: 0x111827, pants: 0x111827, hair: 0xf1f5f9, robe: true },
  lawyer: { shirt: 0x1f2937, pants: 0x111827, tie: 0xb91c1c, bag: true, sleeves: true },
  president: { shirt: 0x1e3a8a, pants: 0x0f172a, tie: 0xfbbf24, sash: true, sleeves: true },
  banker: { shirt: 0x166534, pants: 0x14532d, tie: 0xfbbf24, sleeves: true },
  guard: { shirt: 0x1e3a8a, pants: 0x0f172a, cap: 0x0f172a, sleeves: true },
  postman: { shirt: 0x1d4ed8, pants: 0x1e3a8a, cap: 0x1d4ed8, bag: 'mail' },
  reporter: { shirt: 0xd6c7a1, pants: 0x57534e, hat: 0x44403c, sleeves: true },
  recruiter: { shirt: 0xea580c, pants: 0x1f2937, sleeves: true },
  seller: { shirt: 0xf8fafc, pants: 0x334155, apron: 0x16a34a },
  chef: { shirt: 0xffffff, pants: 0x1f2937, hat: 0xffffff, apron: 0xffffff, sleeves: true },
  jogger: { shirt: 0xf43f5e, pants: 0x111827, cap: 0xf43f5e },
};

// A person about 1.75 tall, facing +z. Hips, knees, shoulders and elbows bend (see pose()).
export function person({ seed = 'x', icon = '', name = '', role = '', agent = false, labels = 1, off = false, carry = false, sash = false, gold = false } = {}) {
  const h = hash(seed), pick = (a, n) => a[(h >>> n) % a.length], R = ROLES[role] || {};
  const skin = mat(pick(SKIN, 1), { roughness: 0.6, tone: false }), shirt = mat(off ? 0x6b7280 : R.shirt ?? pick(SHIRT, 9), { roughness: 0.7 }), pants = mat(R.pants ?? pick(PANTS, 13), { roughness: 0.8 });
  const shoe = mat(0x1c1917, { roughness: 0.4 }), hairM = mat(R.hair ?? pick(HAIR, 5), { roughness: 0.95 }), dark = mat(0x111111, { roughness: 0.3, tone: false }), white = mat(0xffffff, { roughness: 0.3, tone: false });
  if (gold) for (const m of [skin, shirt, pants, shoe, hairM, white, dark]) { m.color.setHex(0xf5c542); m.metalness = 0.85; m.roughness = 0.25; } // a statue
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const limb = (r1, r2, len, m) => { const c = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, 10), m); c.position.y = -len / 2; c.castShadow = true; return c; };
  const joint = (x, y, ...kids) => { const j = new THREE.Group(); j.position.set(x, y, 0); kids.forEach((k) => j.add(k)); return j; };
  const legs = [-1, 1].map((s) => {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.07, 0.22), shoe); foot.position.set(0, -0.43, 0.03); foot.castShadow = true;
    const toe = ball(0.056, shoe, 0, -0.43, 0.13, 10); toe.scale.set(1, 0.62, 1);
    const knee = joint(0, -0.42, limb(0.06, 0.05, 0.42, pants), foot, toe, ball(0.062, pants, 0, 0, 0, 10)), hip = joint(s * 0.095, 0.9, limb(0.075, 0.062, 0.42, pants), knee);
    body.add(hip); return { hip, knee };
  });
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.155, 0.56, 14), shirt); torso.position.y = 1.2; torso.scale.z = 0.62; torso.castShadow = true;
  const chest = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), shirt); chest.position.y = 1.46; chest.scale.set(1, 0.42, 0.62);
  body.add(torso, chest, box(0.3, 0.14, 0.2, pants, 0, 0.84), cyl(0.05, 0.055, 0.1, skin, 0, 1.47));
  if (!R.robe) { const belt = cyl(0.158, 0.158, 0.045, mat(0x292524, { roughness: 0.4 }), 0, 0.93); belt.scale.z = 0.66; body.add(belt, box(0.05, 0.035, 0.02, mat(0xd4a017, { metalness: 0.8 }), 0, 0.93, 0.105)); }
  if (R.apron) body.add(box(0.28, 0.55, 0.02, mat(R.apron, { roughness: 0.9 }), 0, 0.72, 0.112), box(0.2, 0.2, 0.02, mat(R.apron, { roughness: 0.9 }), 0, 1.25, 0.118));
  if (R.robe) body.add(cyl(0.21, 0.36, 1.08, shirt, 0, 0.38), box(0.16, 0.08, 0.02, mat(0xffffff), 0, 1.42, 0.12));
  if (R.tie) body.add(box(0.13, 0.07, 0.02, mat(0xffffff), 0, 1.4, 0.112), box(0.045, 0.26, 0.02, mat(R.tie), 0, 1.15, 0.118));
  if (R.sash || sash) { const s = box(0.06, 0.62, 0.02, mat(0xfbbf24, { metalness: 0.5 }), 0, 1.18, 0.12); s.rotation.z = 0.6; body.add(s); }
  // The head: face, ears, hair (or a cap or a hat).
  const head = new THREE.Group(); head.position.y = 1.62; body.add(head);
  const skull = ball(0.125, skin, 0, 0, 0, 20); skull.scale.y = 1.08;
  const blush = gold ? skin : mat(0xf0a0a0, { roughness: 0.9, tone: false }), cheek = (x) => { const c = ball(0.022, blush, x, -0.035, 0.1, 8); c.scale.z = 0.4; return c; };
  head.add(skull, ball(0.026, white, -0.044, 0.02, 0.1, 10), ball(0.026, white, 0.044, 0.02, 0.1, 10), ball(0.014, dark, -0.044, 0.02, 0.122, 8), ball(0.014, dark, 0.044, 0.02, 0.122, 8), cheek(-0.078), cheek(0.078), ball(0.02, skin, 0, -0.012, 0.126, 8),
    ball(0.026, skin, -0.124, 0, 0, 8), ball(0.026, skin, 0.124, 0, 0, 8), box(0.045, 0.008, 0.01, mat(0x7f1d1d), 0, -0.058, 0.113),
    box(0.04, 0.008, 0.01, hairM, -0.043, 0.055, 0.112), box(0.04, 0.008, 0.01, hairM, 0.043, 0.055, 0.112));
  if (!gold && (h >>> 21) % 3 === 0) { const v = [0x22d3ee, 0xf472b6, 0xa3e635][(h >>> 23) % 3]; head.add(box(0.2, 0.04, 0.03, mat(v, { emissive: v, emissiveIntensity: 1.6, tone: false }), 0, 0, 0.12)); } // a neon visor
  const style = (h >>> 17) % 5;
  if (R.cap) { head.add(cyl(0.135, 0.135, 0.07, mat(R.cap), 0, 0.07), box(0.2, 0.015, 0.12, mat(R.cap), 0, 0.07, 0.12)); }
  else if (R.hat) { head.add(cyl(0.21, 0.21, 0.015, mat(R.hat), 0, 0.08), cyl(0.12, 0.13, 0.12, mat(R.hat), 0, 0.09)); }
  if (!R.cap && !R.hat && style < 3) {
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.134, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), hairM); hair.rotation.x = -0.35; hair.position.set(0, 0.012, -0.006); head.add(hair);
    if (style === 1) head.add(box(0.24, 0.26, 0.07, hairM, 0, -0.22, -0.085)); // long hair
    if (style === 2) head.add(ball(0.06, hairM, 0, 0.11, -0.1, 10)); // a bun
  }
  if (!R.cap && !R.hat && style === 3) for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; head.add(ball(0.05, hairM, Math.cos(a) * 0.09, 0.08 + (i % 2) * 0.03, Math.sin(a) * 0.09 - 0.02, 8)); } // curls
  if (!R.cap && !R.hat && style === 4) for (let i = 0; i < 7; i++) { const sp = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.11, 6), hairM); sp.position.set((i - 3) * 0.035, 0.12, -0.02 - Math.abs(i - 3) * 0.012); sp.rotation.x = -0.3; head.add(sp); } // spikes
  if (((h >>> 23) % 5) === 0) { const rim = mat(0x111827, { metalness: 0.4 }); for (const x of [-0.044, 0.044]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.032, 0.006, 6, 14), rim); r.position.set(x, 0.02, 0.128); head.add(r); } head.add(box(0.03, 0.006, 0.006, rim, 0, 0.025, 0.13)); } // glasses
  if (R.robe) for (let i = -1; i <= 1; i += 2) head.add(ball(0.06, hairM, i * 0.12, -0.06, -0.02, 8)); // the judge's wig
  const arms = [-1, 1].map((s) => {
    const sleeve = R.sleeves || R.robe ? shirt : skin, hand = ball(0.047, skin, 0, -0.3, 0, 10), elbow = joint(0, -0.3, limb(0.043, 0.038, 0.27, sleeve), hand, ball(0.044, sleeve, 0, 0, 0, 8));
    const shoulder = joint(s * 0.235, 1.42, limb(0.052, 0.045, 0.3, shirt), elbow, ball(0.07, shirt, 0, 0, 0, 10)); shoulder.rotation.z = s * 0.07;
    body.add(shoulder); return { shoulder, elbow, hand };
  });
  if (R.bag === true) arms[1].elbow.add(box(0.32, 0.22, 0.09, mat(0x3f2a14, { roughness: 0.5 }), 0, -0.56, 0)); // briefcase
  if (R.bag === 'mail') body.add(box(0.08, 0.3, 0.26, mat(0x78350f), 0.24, 0.85, 0));
  if (carry) { const parcel = box(0.36, 0.26, 0.3, mat(0xc79559), 0, 1.0, 0.33); body.add(parcel); } // a video on its way to the post office
  if (role === 'judge') arms[1].elbow.add(box(0.05, 0.05, 0.22, mat(0x5b3a1e), 0, -0.34, 0.08)); // gavel
  if (role === 'recruiter') arms[0].elbow.add(box(0.2, 0.28, 0.02, mat(0xd6a76c), 0, -0.35, 0.06)); // clipboard
  let bulb = null;
  if (agent) { bulb = ball(0.032, mat(0x22d3ee, { emissive: 0x22d3ee, emissiveIntensity: 1.5 }), 0, 0.31, 0, 10); head.add(cyl(0.008, 0.008, 0.18, dark, 0, 0.13), bulb); } // an AI agent's antenna
  // The name just over the head, the icon over the name (label() draws 1.7 × size high).
  const hn = name ? 0.34 * labels : 0, hi = icon ? 0.6 * labels : 0, ny = 1.84 + hn / 2;
  if (name) { const n = label(name, { size: 0.2 * labels, font: 30 }); n.position.y = ny; n.userData.tag = true; g.add(n); }
  if (icon) { const s = label(icon, { emoji: true, size: 0.35 * labels }); s.position.y = ny + hn / 2 + hi / 2; s.userData.tag = true; g.add(s); }
  const mats = new Map(); // each moving part becomes one mesh; all share this person's materials
  for (const part of [body, head, ...legs.flatMap((l) => [l.hip, l.knee]), ...arms.flatMap((a) => [a.shoulder, a.elbow])]) bake(part, false, mats);
  return { g, body, head, legs, arms, mats: [...mats.values()], bulb, top: 1.84 + hn + hi };
}

// Moves the joints. mode: walk | run | stand | sit | work (sitting, typing) | sleep (sitting, head down) | cheer | wave | talk
// (standing, hands moving) | sittalk | point | dance.
// carry: the arms hold a parcel in front. gavel: sitting, the right arm strikes.
export function pose(p, t, mode, ph = 0, carry = false) {
  const fast = mode === 'run' ? 13 : 8, s = Math.sin(t * fast + ph), [L, R] = p.legs, [AL, AR] = p.arms, sitting = mode === 'sit' || mode === 'work' || mode === 'sleep' || mode === 'sittalk';
  let swayZ = 0, turn = 0;
  let hip = [0, 0], knee = [0, 0], sh = [Math.sin(t * 1.4 + ph) * 0.04, -Math.sin(t * 1.4 + ph) * 0.04], el = [-0.12, -0.12], y = 0, nod = 0;
  if (mode === 'walk' || mode === 'run') { const k = mode === 'run' ? 1.5 : 1; hip = [s * 0.5 * k, -s * 0.5 * k]; knee = [Math.max(0, -s) * 0.8 * k, Math.max(0, s) * 0.8 * k]; sh = [-s * 0.45 * k, s * 0.45 * k]; el = [-0.3 * k * k, -0.3 * k * k]; y = Math.abs(Math.cos(t * fast + ph)) * 0.04 * k; }
  if (sitting) { hip = [-1.5, -1.5]; knee = [1.5, 1.5]; y = -0.37; sh = [-0.3, -0.3]; el = [-0.7, -0.7]; }
  if (mode === 'work') { sh = [-0.5 + Math.sin(t * 13 + ph) * 0.06, -0.5 + Math.sin(t * 13 + ph + 2) * 0.06]; el = [-0.95, -0.95]; nod = 0.12; }
  if (mode === 'sleep') nod = 0.45 + Math.sin(t * 1.2 + ph) * 0.04;
  if (mode === 'cheer') { sh = [-2.9 + s * 0.15, -2.9 - s * 0.15]; el = [-0.2, -0.2]; y = Math.abs(s) * 0.08; }
  if (mode === 'gavel') { hip = [-1.5, -1.5]; knee = [1.5, 1.5]; y = -0.37; sh = [-0.4, -1.9 + Math.abs(Math.sin(t * 3.5)) * 0.9]; el = [-0.6, -0.4]; }
  if (mode === 'wave') { sh = [sh[0], -2.75]; el = [el[0], -0.25]; swayZ = Math.sin(t * 9 + ph) * 0.45; }
  if (mode === 'talk' || mode === 'sittalk') { const a = Math.sin(t * 3.1 + ph), b = Math.sin(t * 2.3 + ph + 1); sh = [-0.55 - a * 0.35, -0.7 - b * 0.4]; el = [-0.9 + b * 0.3, -1 + a * 0.3]; nod = Math.sin(t * 4 + ph) * 0.07; }
  if (mode === 'point') { sh = [sh[0], -1.55]; el = [el[0], -0.05]; }
  if (mode === 'dance') { hip = [s * 0.25, -s * 0.25]; knee = [0.3 + s * 0.2, 0.3 - s * 0.2]; sh = [-2.3 + s * 0.6, -2.3 - s * 0.6]; el = [-0.5, -0.5]; y = Math.abs(s) * 0.09; turn = Math.sin(t * 2.6 + ph) * 0.5; }
  if (carry) { sh = [-0.95, -0.95]; el = [-0.55, -0.55]; }
  L.hip.rotation.x = hip[0]; R.hip.rotation.x = hip[1]; L.knee.rotation.x = knee[0]; R.knee.rotation.x = knee[1];
  AL.shoulder.rotation.x = sh[0]; AR.shoulder.rotation.x = sh[1]; AL.elbow.rotation.x = el[0]; AR.elbow.rotation.x = el[1];
  AR.shoulder.rotation.z = 0.07 + swayZ; p.body.rotation.y = turn;
  p.body.position.y = y; p.head.rotation.x = nod;
  p.head.rotation.y = mode === 'stand' ? Math.sin(t * 0.45 + ph) * 0.4 : mode === 'talk' || mode === 'sittalk' ? Math.sin(t * 1.3 + ph) * 0.15 : 0; // looking around
  if (p.bulb) p.bulb.material.emissiveIntensity = 0.6 + Math.abs(Math.sin(t * 2.5 + ph)) * 1.6;
}

// A dog (a pet at home, or walked by someone in the park).
export function dog(seed = 'dog') {
  const h = hash(seed), fur = mat([0x8b5a2b, 0xf5deb3, 0x1c1917, 0xd6d3d1, 0xb45309][h % 5], { roughness: 0.95 }), dark = mat(0x111111);
  const g = new THREE.Group(), body = box(0.22, 0.2, 0.5, fur, 0, 0.3), head = new THREE.Group();
  head.position.set(0, 0.48, 0.28); head.add(box(0.18, 0.17, 0.2, fur), box(0.1, 0.08, 0.12, fur, 0, -0.03, 0.14), ball(0.025, dark, 0, -0.01, 0.2, 6), ball(0.018, dark, -0.05, 0.04, 0.1, 6), ball(0.018, dark, 0.05, 0.04, 0.1, 6), box(0.05, 0.1, 0.03, dark, -0.07, 0.1, -0.02), box(0.05, 0.1, 0.03, dark, 0.07, 0.1, -0.02));
  const tail = new THREE.Group(); tail.position.set(0, 0.38, -0.25); const tl = box(0.04, 0.04, 0.18, fur, 0, 0.05, -0.08); tl.rotation.x = 0.7; tail.add(tl);
  const legs = [[-0.07, 0.17], [0.07, 0.17], [-0.07, -0.17], [0.07, -0.17]].map(([x, z]) => { const j = new THREE.Group(); j.position.set(x, 0.22, z); const l = box(0.05, 0.22, 0.05, fur, 0, -0.11); j.add(l); g.add(j); return j; });
  g.add(body, head, tail);
  return { g, head, tail, legs };
}
export function dogPose(d, t, walking, ph = 0) {
  const s = Math.sin(t * 12 + ph);
  d.legs.forEach((l, i) => { l.rotation.x = walking ? (i === 0 || i === 3 ? s : -s) * 0.6 : 0; });
  d.tail.rotation.y = Math.sin(t * (walking ? 14 : 8) + ph) * 0.5; d.head.rotation.y = walking ? 0 : Math.sin(t * 0.7 + ph) * 0.4;
}
