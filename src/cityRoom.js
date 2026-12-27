// The inside of one room of the AI city, to walk around in (city3d.js drives the camera).
// The room is a real box: floor, four walls with windows and doors, a ceiling with lamps, furniture of its kind and
// the people who are there right now. Doors lead to the building's other rooms and back to the city.
import * as THREE from 'three';
import { mat, box, cyl, ball, group, boxes, rng, tex, tiled, picture, label, person, pose as poseOf, bake, drawn } from './cityParts.js';

// How each building looks inside: wallpaper, floor and room size.
const THEME = { // cyberpunk: dark walls with neon patterns, dark tiled or metal floors
  gov: { wall: [0x1a1433, 0xf472b6], floor: () => tex.tiles(0x1e1b3a, 0x0e0b1f), wainscot: 0x4c1d95, W: 13, D: 11, H: 5 },
  bank: { wall: [0x0f1f24, 0x22d3ee], floor: () => tex.tiles(0x132a2e, 0x0a1416), wainscot: 0x155e75, W: 12, D: 10, H: 4.4 },
  law: { wall: [0x141a33, 0x818cf8], floor: () => tex.carpet(0x1e1b4b), wainscot: 0x312e81, W: 12, D: 10, H: 4.2 },
  studio: { wall: [0x1c1030, 0xc026d3], floor: () => tex.tiles(0x1a1028, 0x2e1065), W: 12, D: 10, H: 4.4 },
  post: { wall: [0x24101c, 0xec4899], floor: () => tex.tiles(0x1f1420, 0x2a1530, 6), W: 12, D: 10, H: 4.2 },
  news: { wall: [0x1a1a24, 0xfacc15], floor: () => tex.tiles(0x1c1c26, 0x101018), W: 12, D: 10, H: 4.2 },
  hire: { wall: [0x221410, 0xfb923c], floor: () => tex.tiles(0x1f1a1a, 0x2b1d1d), W: 12, D: 10, H: 4.2 },
  market: { wall: [0x0f2018, 0x4ade80], floor: () => tex.tiles(0x112018, 0x0a140f), W: 12, D: 10, H: 4.2 },
  jail: { wall: [0x1a1c22, 0xef4444], floor: () => tex.tiles(0x22242a, 0x16171c), W: 11, D: 9, H: 3.8 },
  home: { wall: [0x1a1530, 0xa78bfa], floor: () => tex.tiles(0x1e1a30, 0x151225), W: 9, D: 8, H: 3.3 },
};
const BIG = { court: { W: 16, D: 13, H: 6 }, vault: { W: 10, D: 9 }, cinema: { W: 13, D: 11 }, meeting: { W: 13, D: 12.5 } };
// The team that lives in the meeting room (the channel agents come for the daily meeting).
const CORE = [['chief', '🧠', 'Chief'], ['scout', '🔎', 'Scout'], ['medic', '🩺', 'Medic'], ['judge', '⚖️', 'Judge'], ['gudjer', '🧐', 'Gudjer']];
const DARK = new Set(['cinema', 'chair', 'vault']); // rooms with no windows and dimmer light
// The staff who work in a room: [role, name].
const STAFF = {
  'gov/court': ['judge', 'Judge'], 'gov/president': ['president', 'President'], 'gov/archive': ['reporter', 'Archivist'], 'bank/vault': ['banker', 'Banker'],
  'bank/payroll': ['banker', 'Cashier'], 'bank/safe': ['guard', 'Guard'], 'law/discipline': ['lawyer', 'Inspector'], 'news/today': ['reporter', 'Editor'],
  'news/old': ['reporter', 'Archivist'], 'post/mail': ['postman', 'Postman'], 'post/sent': ['postman', 'Courier'], 'hire/ideas': ['recruiter', 'Recruiter'], 'hire/join': ['recruiter', 'Receptionist'],
  'market/shop': ['seller', 'Shopkeeper'], 'jail/cells': ['guard', 'Guard'],
};

// ---------- furniture pieces (local: the front, where a person sits, is +z) ----------
function kit(seed) {
  return {
    r: rng(seed), wood: mat(0xffffff, { map: tex.wood(0x8a5a32), roughness: 0.6 }), dark: mat(0xffffff, { map: tex.wood(0x4a2c17), roughness: 0.55 }),
    metal: mat(0x9ca3af, { metalness: 0.7, roughness: 0.35 }), black: mat(0x1f2937, { roughness: 0.5 }), white: mat(0xf8fafc), gold: mat(0xf5b81f, { metalness: 0.35, roughness: 0.3 }),
    red: mat(0xb91c1c, { roughness: 0.6 }), leather: mat(0x6b2410, { roughness: 0.45 }), leaf: mat(0x2f7d32, { flatShading: true, roughness: 0.8 }), pot: mat(0xc2703d),
    paper: mat(0xf5f5f4), colors: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }), glass: mat(0xbfdbfe, { transparent: true, opacity: 0.35, roughness: 0.05 }),
  };
}
function table(k, w, d, h = 0.76, m = k.wood) {
  const g = group(); g.add(box(w, 0.06, d, m, 0, h - 0.06));
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(box(0.06, h - 0.06, 0.06, m, x * (w / 2 - 0.08), 0, z * (d / 2 - 0.08)));
  return g;
}
function chair(k, m = k.black, back = 0.5) {
  const g = group(); g.add(box(0.46, 0.06, 0.46, m, 0, 0.42), box(0.46, back, 0.06, m, 0, 0.48, -0.2));
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) g.add(box(0.04, 0.42, 0.04, m, x * 0.2, 0, z * 0.2));
  return g;
}
function officeChair(k) {
  const g = group(); g.add(cyl(0.04, 0.04, 0.38, k.metal, 0, 0.04), box(0.5, 0.08, 0.5, k.black, 0, 0.42), box(0.48, 0.6, 0.07, k.black, 0, 0.55, -0.24));
  for (let i = 0; i < 5; i++) { const leg = box(0.3, 0.03, 0.04, k.metal, 0, 0.03); leg.rotation.y = (i / 5) * Math.PI * 2; leg.position.x = Math.cos(-leg.rotation.y) * 0.15; leg.position.z = Math.sin(-leg.rotation.y) * 0.15; g.add(leg); }
  return g;
}
function monitor(k, kind, seed, w = 0.62, y = 0.76) {
  const g = group(), scr = picture(tex.screen(kind, seed), w - 0.04, w * 0.56 - 0.04, { glow: true });
  scr.position.set(0, y + 0.12 + w * 0.28, 0.026); scr.userData.screen = true;
  g.add(box(0.16, 0.02, 0.12, k.black, 0, y), box(0.04, 0.12, 0.03, k.black, 0, y), box(w, w * 0.56, 0.04, k.black, 0, y + 0.12), scr);
  return g;
}
// A desk with a computer and a chair; the seat is in front of it.
function deskSet(k, kind, seed, screens = 1) {
  const g = table(k, 1.5, 0.75);
  for (let i = 0; i < screens; i++) { const m = monitor(k, kind, seed + i); m.position.set((i - (screens - 1) / 2) * 0.66, 0, -0.15); g.add(m); }
  g.add(box(0.45, 0.02, 0.15, k.black, 0, 0.76, 0.15), cyl(0.04, 0.035, 0.1, mat([0xef4444, 0x3b82f6, 0xfacc15][seed % 3]), 0.55, 0.76, 0.1), box(0.25, 0.01, 0.32, k.paper, -0.5, 0.76, 0.05));
  const c = officeChair(k); c.position.z = 0.7; c.rotation.y = Math.PI; g.add(c);
  return g;
}
function sofa(k, color = 0x7c3aed, w = 2.2) {
  const m = mat(color, { roughness: 0.9 }), g = group();
  g.add(box(w, 0.42, 0.9, m, 0, 0.05), box(w, 0.55, 0.22, m, 0, 0.4, -0.34), box(0.2, 0.62, 0.9, m, -w / 2 + 0.1, 0.05), box(0.2, 0.62, 0.9, m, w / 2 - 0.1, 0.05));
  for (let i = 0; i < 2; i++) g.add(box(w / 2 - 0.25, 0.12, 0.6, mat(color, { roughness: 1 }).clone(), (i - 0.5) * (w / 2 - 0.2), 0.47, 0.05));
  for (const x of [-1, 1]) g.add(box(0.06, 0.05, 0.06, k.black, x * (w / 2 - 0.1), 0, 0.35));
  return g;
}
function plant(k, s = 1) {
  const g = group(); g.add(cyl(0.2 * s, 0.15 * s, 0.4 * s, k.pot));
  for (let i = 0; i < 5; i++) { const l = ball((0.2 + k.r() * 0.12) * s, k.leaf, (k.r() - 0.5) * 0.3 * s, (0.6 + k.r() * 0.5) * s, (k.r() - 0.5) * 0.3 * s, 6); g.add(l); }
  return g;
}
function bookcase(k, w = 2, h = 2.2) {
  const g = group(), n = Math.round(h / 0.45), books = [];
  g.add(box(w, h, 0.4, k.dark, 0, 0, -0.02), box(w - 0.08, h - 0.08, 0.02, mat(0x2a1a0e), 0, 0.04, -0.2));
  for (let s = 0; s < n; s++) {
    g.add(box(w - 0.06, 0.03, 0.38, k.wood, 0, s * (h / n) + 0.04, 0.02));
    for (let x = -w / 2 + 0.08; x < w / 2 - 0.12;) { const bw = 0.04 + k.r() * 0.05, bh = 0.24 + k.r() * 0.12; books.push([bw, bh, 0.26, x + bw / 2, s * (h / n) + 0.07, 0.05, new THREE.Color().setHSL(k.r(), 0.5, 0.25 + k.r() * 0.3).getHex()]); x += bw + 0.008; }
  }
  g.add(boxes(books, k.colors));
  return g;
}
function lamp(k) { const g = group(); g.add(cyl(0.18, 0.18, 0.03, k.black), cyl(0.02, 0.02, 1.5, k.black), cyl(0.15, 0.25, 0.3, mat(0xfef3c7, { emissive: 0xfde68a, emissiveIntensity: 0.8 }), 0, 1.45)); return g; }
function frame(k, seed, w = 0.9, h = 1.1) {
  const g = group(), p = picture(tex.painting(seed), w, h); p.position.z = 0.04; g.add(box(w + 0.12, h + 0.12, 0.05, k.gold, 0, -(h + 0.12) / 2), p);
  return g;
}
function flag(k, color, x, z) { const g = group(x, z); g.add(cyl(0.03, 0.03, 2.5, k.gold), ball(0.06, k.gold, 0, 2.55, 0, 8), box(0.02, 0.9, 0.7, mat(color, { roughness: 0.9 }), 0, 1.5, 0.37)); return g; }
const rugMesh = (w, d, t) => { const r = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat(0xffffff, { map: t, roughness: 1 })); r.rotation.x = -Math.PI / 2; r.position.y = 0.012; r.receiveShadow = true; return r; };

// Where a person goes: a seat in room coordinates (from a piece placed at x, z, turned rot).
const at = (p, lx, lz, pose = 'sit', y = 0, turn = Math.PI) => {
  const c = Math.cos(p.rotation.y), s = Math.sin(p.rotation.y);
  return { x: p.position.x + c * lx + s * lz, z: p.position.z - s * lx + c * lz, y, rot: p.rotation.y + turn, pose };
};
const place = (piece, x, z, rot = 0) => { piece.position.set(x, piece.position.y, z); piece.rotation.y = rot; return piece; };

// The furniture of each kind of room. Returns the pieces (solid: you cannot walk through them) and the seats.
function furnish(kind, { W, D, list, home, k }) {
  const solid = [], flat = [], seats = [], staff = [], add = (p) => (solid.push(p), p), back = -D / 2;
  const wallFrame = (seed, x, y, z, rot) => { const f = frame(k, seed); f.position.set(x, y, z); f.rotation.y = rot; flat.push(f); };
  switch (kind) {
    case 'court': {
      flat.push(rugMesh(2, D * 0.55, tex.carpet(0x7f1d1d)));
      flat[0].position.z = D * 0.15;
      add(place(box(W * 0.55, 0.7, 2.8, k.dark), 0, back + 1.5));
      const bench = add(group(0, back + 2.45)); bench.add(box(W * 0.42, 0.95, 0.7, k.dark, 0, 0.0), box(W * 0.42 + 0.1, 0.08, 0.85, k.wood, 0, 0.95), box(W * 0.42, 0.06, 0.02, k.gold, 0, 0.7, 0.36));
      const throne = add(group(0, back + 1.15)); throne.add(box(0.8, 0.45, 0.7, k.leather, 0, 0.7), box(0.9, 1.9, 0.15, k.leather, 0, 0.7, -0.38), ball(0.08, k.gold, 0, 2.7, -0.38, 8));
      staff.push({ x: 0, z: back + 1.3, y: 0.73, rot: 0, pose: 'sit' });
      const emblem = picture(tex.emoji('⚖️'), 1.6, 1.6, { transparent: true }); emblem.position.set(0, 3.6, back + 0.08); const disc = cyl(1.05, 1.05, 0.06, k.gold); disc.rotation.x = Math.PI / 2; disc.position.set(0, 3.6, back + 0.04);
      flat.push(disc, emblem, flag(k, 0x7c3aed, -W * 0.33, back + 0.7), flag(k, 0x16a34a, W * 0.33, back + 0.7));
      const witness = add(group(-W * 0.32, back + 3.8)); witness.add(box(1.3, 1.05, 1, k.dark), place(chair(k, k.leather), 0, -0.1));
      for (const s of [-1, 1]) { add(place(table(k, 2.2, 0.9, 0.76, k.dark), s * 2.4, -0.6)); for (const x of [-0.5, 0.5]) { const c = add(place(chair(k, k.leather), s * 2.4 + x, 0.25, Math.PI)); seats.push(at(c, 0, 0.05, 'sit', 0, 0)); } }
      const posts = []; for (let x = -W * 0.36; x <= W * 0.36; x += 0.35) if (Math.abs(x) > 0.7) posts.push([0.05, 0.9, 0.05, x, 0, 1]);
      flat.push(boxes([...posts, [W * 0.36 - 0.7, 0.07, 0.1, -(W * 0.36 + 0.7) / 2, 0.9, 1], [W * 0.36 - 0.7, 0.07, 0.1, (W * 0.36 + 0.7) / 2, 0.9, 1]], k.dark));
      for (const z of [2, 3.1, 4.2]) for (const s of [-1, 1]) {
        const b = add(group(s * 3.2, z)); b.add(box(4.4, 0.08, 0.5, k.dark, 0, 0.42), box(4.4, 0.6, 0.06, k.dark, 0, 0.5, 0.25));
        for (const x of [-1.5, -0.5, 0.5, 1.5]) b.add(box(0.06, 0.42, 0.4, k.dark, x * 1.3, 0));
        for (const x of [-1.6, -0.55, 0.55, 1.6]) seats.push({ x: s * 3.2 + x, z: z - 0.05, y: 0, rot: Math.PI, pose: 'sit' });
      }
      break;
    }
    case 'desk': {
      flat.push(rugMesh(6, 4, tex.rug(0x7f1d1d, 0xfbbf24)));
      const d = add(group(0, back + 2.5)); d.add(box(2.8, 0.74, 1.1, k.dark), box(2.7, 0.02, 1, mat(0x14532d, { roughness: 0.5 }), 0, 0.74), place(cyl(0.08, 0.1, 0.05, k.gold), -1, 0), box(0.5, 0.01, 0.35, k.paper, 0.3, 0.75, 0.1), box(0.4, 0.1, 0.06, k.gold, 0.9, 0.75, 0.4));
      d.add(cyl(0.02, 0.02, 0.4, k.gold, -1, 0.78), box(0.35, 0.12, 0.15, mat(0x166534, { emissive: 0x14532d, emissiveIntensity: 0.4 }), -1, 1.15));
      const c = add(group(0, back + 1.4)); c.add(box(0.7, 0.5, 0.65, k.leather, 0, 0.0), box(0.75, 1.3, 0.14, k.leather, 0, 0.45, -0.33));
      staff.push({ x: 0, z: back + 1.55, y: 0.08, rot: 0, pose: 'sit' });
      flat.push(flag(k, 0x7c3aed, -2, back + 0.6), flag(k, 0x16a34a, 2, back + 0.6));
      add(place(bookcase(k, 2.2, 2.6), -W / 2 + 1.5, back + 0.25)); add(place(bookcase(k, 2.2, 2.6), W / 2 - 1.5, back + 0.25));
      const f = frame(k, 'president', 1.2, 1.5); f.position.set(0, 3.6, back + 0.03); flat.push(f);
      const globe = add(group(W / 2 - 1.6, -2.2)); globe.add(cyl(0.25, 0.3, 0.05, k.dark), cyl(0.03, 0.03, 0.8, k.gold), ball(0.35, mat(0x1d4ed8, { roughness: 0.4 }), 0, 1.15, 0, 20));
      for (const x of [-0.8, 0.8]) { const v = add(place(chair(k, k.leather, 0.6), x, back + 3.8, Math.PI)); seats.push(at(v, 0, 0.05, 'sit', 0, 0)); }
      add(place(sofa(k, 0x7f1d1d), -W / 2 + 1, 2.2, Math.PI / 2)); seats.push({ x: -W / 2 + 1.1, z: 1.7, rot: Math.PI / 2, pose: 'sit' }, { x: -W / 2 + 1.1, z: 2.7, rot: Math.PI / 2, pose: 'sit' });
      add(place(plant(k), W / 2 - 0.7, D / 2 - 0.7)); add(place(plant(k), -W / 2 + 0.7, back + 0.8));
      break;
    }
    case 'shelves': {
      for (const z of [back + 0.25]) for (const x of [-3.5, -1.2, 1.2, 3.5]) add(place(bookcase(k, 2.2, 2.8), x, z));
      for (const [z, xs] of [[-1.8, [-2.4, 0, 2.4]], [0.8, [-3.2, 3.2]]]) for (const x of xs) { add(place(bookcase(k, 2.2, 2.1), x, z)); add(place(bookcase(k, 2.2, 2.1), x, z - 0.42, Math.PI)); }
      const t = add(place(table(k, 2, 1, 0.76, k.dark), 3.2, 3)); t.add(box(0.35, 0.05, 0.5, mat(0x92400e), 0.3, 0.76), lamp(k).translateY(0.76).translateX(-0.6));
      add(place(chair(k), 3.2, 3.75, Math.PI)); staff.push({ x: 3.2, z: 3.8, rot: Math.PI, pose: 'work' });
      add(boxes(Array.from({ length: 9 }, (_, i) => [0.45, 0.32, 0.35, -W / 2 + 0.6 + (i % 3) * 0.48, Math.floor(i / 3) * 0.33, 3.2, 0xd6a76c]), mat(0xd6a76c)));
      break;
    }
    case 'pedestals': {
      const rug = rugMesh(2, D - 1, tex.carpet(0x991b1b)); rug.position.z = 0.4; flat.push(rug);
      const top = [...(list || [])].sort((a, b) => b.crowns - a.crowns || b.views - a.views).slice(0, 5);
      for (let i = 0; i < 5; i++) {
        const a = (i - 2) * 0.42, x = Math.sin(a) * 4.2, z = back + 4.6 - Math.cos(a) * 3.6, p = add(group(x, z, -a));
        p.add(cyl(0.55, 0.65, 1 - Math.abs(i - 2) * 0.15, mat(0xf1f5f9, { roughness: 0.3 })), cyl(0.1, 0.16, 0.25, k.gold, 0, 1 - Math.abs(i - 2) * 0.15), cyl(0.28, 0.12, 0.4, k.gold, 0, 1.25 - Math.abs(i - 2) * 0.15));
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.9, 3.2, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xfff7d6, transparent: true, opacity: 0.08, depthWrite: false, side: THREE.DoubleSide }));
        cone.position.y = 3; p.add(cone);
        const c = top[i]; if (c) { const l = label(`${c.icon || '🤖'} ${c.name} · 👑${c.crowns}`, { size: 0.16, font: 30 }); l.position.y = 1.9 + (i % 2) * 0.45; p.add(l); }
      }
      for (const s of [-1, 1]) for (let z = -1; z <= 3; z += 1.3) flat.push(place(group(0, 0, 0, cyl(0.05, 0.06, 0.95, k.gold), ball(0.07, k.gold, 0, 0.98, 0, 8)), s * 1.3, z));
      add(place(bookcase(k, 2, 2.4), -W / 2 + 1.3, back + 0.25)); add(place(plant(k, 1.2), W / 2 - 0.8, back + 0.8));
      break;
    }
    case 'vault': {
      const door = cyl(1.9, 1.9, 0.5, mat(0xa8b0ba, { metalness: 0.85, roughness: 0.25 }), 0, 0, 0, 40); door.rotation.x = Math.PI / 2; door.position.set(0, 2.1, back + 0.3); flat.push(door);
      const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.06, 10, 30), k.gold); wheel.position.set(0, 2.1, back + 0.6); wheel.userData.spin = 'z'; flat.push(wheel);
      for (let i = 0; i < 3; i++) { const s = box(1.2, 0.06, 0.06, k.gold, 0, -0.03, 0); s.rotation.z = (i / 3) * Math.PI; wheel.add(s); }
      for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; flat.push(ball(0.08, k.metal, Math.cos(a) * 1.6, 2.1 + Math.sin(a) * 1.6, back + 0.58, 8)); }
      for (const s of [-1, 1]) {
        const bars = []; for (let row = 0; row < 4; row++) for (let i = 0; i < 4 - row; i++) for (let j = 0; j < 2; j++) bars.push([0.38, 0.14, 0.2, (i - (3 - row) / 2) * 0.4, row * 0.14, j * 0.22 - 0.11]);
        add(place(boxes(bars, k.gold), s * 2.8, -0.8, s * 0.4));
        for (let i = 0; i < 4; i++) flat.push(cyl(0.18 + k.r() * 0.1, 0.25, 0.08 + k.r() * 0.2, k.gold, s * (2.2 + k.r()), 0, 1.2 + k.r() * 1.2, 24));
        const bag = add(group(s * 3.5, 2.6)); bag.add(ball(0.4, mat(0xd6c7a1, { roughness: 1 }), 0, 0.38, 0, 14), cyl(0.06, 0.12, 0.2, mat(0xd6c7a1), 0, 0.72), place(picture(tex.emoji('💲'), 0.4, 0.4, { transparent: true }), 0, 0.4));
        bag.children.at(-1).position.set(0, 0.4, 0.41);
      }
      staff.push({ x: 1.6, z: back + 2, rot: -0.4, pose: 'stand' });
      break;
    }
    case 'shop': { // shelves of goods on both sides, a fruit stand in the middle, the counter at the back
      const goods = [], COL = [0xef4444, 0xf97316, 0xfacc15, 0x22c55e, 0x3b82f6, 0xa855f7, 0xec4899, 0xf8fafc];
      for (const s of [-1, 1]) {
        add(place(box(0.6, 2.2, D * 0.6, k.wood), s * (W / 2 - 0.45), 0));
        for (const y of [0.45, 1.05, 1.65]) for (let z = -D * 0.28; z < D * 0.28; z += 0.32) goods.push([0.22, 0.3, 0.24, s * (W / 2 - 0.85), y, z, COL[Math.abs(Math.round(z * 7 + y * 3 + s)) % COL.length]]);
      }
      flat.push(boxes(goods, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 })));
      const fruit = add(place(box(2.2, 0.8, 1.2, k.wood), 0, 0.6)), balls = [];
      for (let i = 0; i < 24; i++) balls.push(ball(0.12, mat(COL[i % 4]), -0.9 + (i % 8) * 0.26, 0.92, -0.35 + Math.floor(i / 8) * 0.35, 8));
      fruit.add(...balls);
      const counter = add(place(table(k, 2.8, 0.9, 1, k.dark), 0, back + 1.7)); counter.add(box(0.4, 0.3, 0.35, mat(0x1f2937), 0.6, 1), box(0.3, 0.02, 0.2, mat(0x22c55e, { emissive: 0x22c55e, emissiveIntensity: 0.6 }), 0.6, 1.3));
      staff.push({ x: 0, z: back + 0.9, rot: 0, pose: 'stand' });
      break;
    }
    case 'cells': { // three cells behind bars at the back, a bunk in each; the guard's desk in front
      const bars = []; for (let x = -W / 2 + 0.15; x < W / 2; x += 0.26) bars.push([0.05, 3, 0.05, x, 0, back + 3]);
      bars.push([W, 0.08, 0.08, 0, 2.95, back + 3], [W, 0.08, 0.08, 0, 1.3, back + 3]);
      for (const x of [-W / 6, W / 6]) bars.push([0.1, 3, 3, x, 0, back + 1.5]); // the walls between the cells
      add(boxes(bars, mat(0x374151, { metalness: 0.7, roughness: 0.35 })));
      for (const x of [-W / 3, 0, W / 3]) { flat.push(place(box(1.5, 0.42, 0.75, mat(0x57534e)), x, back + 0.9), place(box(1.3, 0.1, 0.6, mat(0xe7e5e4)), x, back + 0.9)); seats.push({ x, z: back + 1.15, y: 0.02, rot: 0, pose: 'sit' }); }
      add(place(table(k, 1.6, 0.8, 0.76, k.dark), W * 0.3, back + 5.2)); staff.push({ x: W * 0.3, z: back + 4.4, rot: Math.PI, pose: 'stand' });
      break;
    }
    case 'lockers': {
      const cells = []; for (let x = -W / 2 + 0.6; x < W / 2 - 0.6; x += 0.55) for (let y = 0.1; y < 3; y += 0.42) cells.push([0.5, 0.38, 0.4, x, y, back + 0.2]);
      add(boxes(cells, mat(0xb8c0ca, { metalness: 0.8, roughness: 0.3 })));
      add(boxes(cells.map(([, , , x, y, z]) => [0.05, 0.05, 0.03, x + 0.15, y + 0.17, z + 0.21]), k.gold));
      const t = add(place(table(k, 2.4, 1.1, 0.9, k.metal), 0, 0)); t.add(box(0.5, 0.25, 0.4, mat(0xb8c0ca, { metalness: 0.8 }), 0, 0.9), box(0.3, 0.05, 0.2, k.gold, 0.6, 0.9));
      staff.push({ x: -2.5, z: -1.5, rot: 0.5, pose: 'stand' });
      add(place(plant(k), W / 2 - 0.7, D / 2 - 0.8)); add(place(plant(k), -W / 2 + 0.7, D / 2 - 0.8));
      break;
    }
    case 'desks': case 'lab': {
      const n = kind === 'lab' ? 2 : 4;
      for (let i = 0; i < n; i++) {
        const d = add(place(deskSet(k, i % 2 ? 'chart' : 'code', i + 1, kind === 'lab' ? 2 : 1), (i % 2 ? 1 : -1) * 2.4, i < 2 ? -1.8 : 1.1));
        seats.push(at(d, 0, 0.75, 'work', 0));
      }
      if (kind === 'lab') {
        for (const s of [-1, 1]) { const b = picture(tex.screen('title', s), 2.6, 1.5); b.position.set(s * 1.6, 2.2, back + 0.05); flat.push(b, box(2.8, 1.7, 0.03, k.white, s * 1.6, 1.35, back + 0.02)); }
        const bench = add(place(table(k, 3, 1, 0.9, k.white), 0, 0.9));
        for (let i = 0; i < 7; i++) bench.add(cyl(0.06, 0.09, 0.22 + k.r() * 0.2, mat([0x22d3ee, 0xa78bfa, 0x4ade80, 0xf472b6][i % 4], { emissive: [0x22d3ee, 0xa78bfa, 0x4ade80, 0xf472b6][i % 4], emissiveIntensity: 0.6, transparent: true, opacity: 0.8 }), -1.2 + i * 0.4, 0.9, (k.r() - 0.5) * 0.4));
      } else {
        const wb = picture(tex.screen('chart', 9), 2.6, 1.4); wb.userData.screen = 'board'; wb.position.set(0, 2.2, back + 0.05); flat.push(wb, box(2.8, 1.6, 0.03, k.white, 0, 1.4, back + 0.02));
        const cooler = add(group(W / 2 - 0.8, back + 0.8)); cooler.add(box(0.4, 1, 0.4, k.white), cyl(0.17, 0.17, 0.45, mat(0x93c5fd, { transparent: true, opacity: 0.6 }), 0, 1));
      }
      add(place(plant(k, 1.2), -W / 2 + 0.7, back + 0.7)); add(place(plant(k), W / 2 - 0.7, D / 2 - 0.8));
      break;
    }
    case 'chair': {
      const c = add(place(chair(k, k.black, 0.6), 0, 0, Math.PI)); seats.push(at(c, 0, 0.05, 'sit', 0, 0));
      flat.push(cyl(0.015, 0.015, 2.4, k.black, 0, 1.75, 0), cyl(0.12, 0.45, 0.35, mat(0xfde68a, { emissive: 0xfde68a, emissiveIntensity: 1.2 }), 0, 1.75, 0));
      const d = add(place(table(k, 1.6, 0.8, 0.76, k.dark), 0, back + 1.8)); d.add(box(0.3, 0.02, 0.4, k.paper, 0.3, 0.76), cyl(0.06, 0.06, 0.12, k.red, -0.4, 0.76));
      staff.push({ x: 0, z: back + 1.15, rot: 0, pose: 'work' }); add(place(chair(k), 0, back + 1.15));
      const no = picture(tex.emoji('🚫'), 1.2, 1.2, { transparent: true }); no.position.set(0, 2.5, back + 0.05); flat.push(no);
      add(place(boxes([[0.6, 1.4, 0.6, 0, 0, 0, 0x6b7280]], mat(0x6b7280, { metalness: 0.5 })), W / 2 - 0.8, back + 0.8));
      break;
    }
    case 'screens': {
      if (home) {
        const d = add(place(deskSet(k, 'edit', 3, 2), 0, back + 0.9)); seats.push(at(d, 0, 0.75, 'work', 0));
        d.traverse((o) => { if (o.userData.screen) o.userData.screen = 'status'; });
        add(place(bookcase(k, 1.6, 2), W / 2 - 1.1, back + 0.25)); add(place(plant(k), -W / 2 + 0.6, back + 0.6));
        const poster = picture(tex.screen('movie', 4), 1.2, 0.8); poster.position.set(-W / 2 + 0.03, 1.9, -0.8); poster.rotation.y = Math.PI / 2; flat.push(poster);
        break;
      }
      const long = add(place(table(k, 5, 0.9, 0.76, k.black), 0, back + 0.9));
      for (let i = 0; i < 3; i++) { const m = monitor(k, i === 1 ? 'edit' : i ? 'chart' : 'code', i + 5, 1); m.position.set((i - 1) * 1.6, 0, -0.2); if (i === 1) m.traverse((o) => { if (o.userData.screen) o.userData.screen = 'status'; }); long.add(m); }
      for (let i = 0; i < 3; i++) { const c = add(place(officeChair(k), (i - 1) * 1.6, back + 1.75, Math.PI)); seats.push(at(c, 0, 0.05, 'work', 0, 0)); }
      const green = picture(tex.carpet(0x16a34a), 3, 3); green.position.set(W / 2 - 0.03, 1.5, 2.2); green.rotation.y = -Math.PI / 2; flat.push(green);
      const tri = add(group(W / 2 - 1.6, 0)); for (let i = 0; i < 3; i++) { const l = cyl(0.02, 0.02, 1.5, k.black); l.rotation.z = 0.25; l.rotation.y = (i / 3) * Math.PI * 2; tri.add(l); } tri.add(box(0.35, 0.22, 0.25, k.black, 0, 1.5), cyl(0.07, 0.08, 0.15, k.black, 0, 1.55, 0.2));
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.05, 10, 40), mat(0xffffff, { emissive: 0xffffff, emissiveIntensity: 1.5 })); ring.position.set(W / 2 - 1.6, 1.9, -1.4); flat.push(ring, cyl(0.02, 0.02, 1.45, k.black, W / 2 - 1.6, 0, -1.4));
      for (const s of [-1, 1]) add(place(boxes([[0.35, 1.1, 0.35, 0, 0, 0, 0x111827]], k.black), s * 3.2, back + 0.5));
      break;
    }
    case 'cinema': {
      const scr = picture(tex.screen('movie', 1), W * 0.72, W * 0.72 * 0.56, { glow: true }); scr.userData.screen = 'video'; scr.position.set(0, 2.5, back + 0.06); flat.push(scr, box(W * 0.75, W * 0.4 + 0.1, 0.04, k.black, 0, 2.5 - W * 0.2 - 0.05, back + 0.02));
      flat.push(box(W * 0.85, 0.4, 1.2, mat(0x450a0a), 0, 0, back + 0.6));
      for (let r = 0; r < 3; r++) {
        const z = -0.6 + r * 1.2, y = r * 0.2;
        if (r) flat.push(box(W - 0.2, y, 1.25, mat(0x3f0d12), 0, 0, z));
        for (let i = 0; i < 8; i++) { if (i === 4) continue; const x = (i - 3.5) * 0.8, s = add(group(x, z)); s.position.y = y; s.add(box(0.55, 0.42, 0.5, k.red), box(0.55, 0.45, 0.1, k.red, 0, 0.42, 0.22), box(0.06, 0.6, 0.5, k.black, -0.3, 0), box(0.06, 0.6, 0.5, k.black, 0.3, 0)); seats.push({ x, z: z - 0.05, y, rot: Math.PI, pose: 'sit' }); }
      }
      const pop = add(group(-W / 2 + 1, D / 2 - 1.2)); pop.add(box(0.8, 0.9, 0.6, k.red), box(0.8, 0.8, 0.6, k.glass, 0, 0.9), box(0.85, 0.2, 0.65, k.red, 0, 1.7), box(0.7, 0.3, 0.5, mat(0xfef3c7), 0, 0.92));
      break;
    }
    case 'boxes': {
      const cells = [], letters = [];
      for (let i = 0; i < 12; i++) for (let j = 0; j < 6; j++) { const x = -3.3 + i * 0.6, y = 0.6 + j * 0.42; cells.push([0.58, 0.04, 0.4, x, y, back + 0.22], [0.04, 0.42, 0.4, x - 0.29, y, back + 0.22]); if (k.r() < 0.6) letters.push([0.4, 0.22 + k.r() * 0.1, 0.02, x, y + 0.04, back + 0.35, [0xfafafa, 0xfef3c7, 0xdbeafe, 0xfce7f3][(k.r() * 4) | 0]]); }
      add(boxes(cells, k.wood)); flat.push(boxes(letters, k.colors));
      const t = add(place(table(k, 3, 1.2, 0.9), 0, 0.3)); t.add(boxes(Array.from({ length: 14 }, () => [0.25, 0.01 + k.r() * 0.06, 0.15, (k.r() - 0.5) * 2.6, 0.9, (k.r() - 0.5) * 0.9, 0xfafafa]), k.colors));
      for (const s of [-1, 1]) add(place(boxes(Array.from({ length: 10 }, (_, i) => { const w = 0.4 + k.r() * 0.3; return [w, 0.3 + k.r() * 0.25, w, (i % 3 - 1) * 0.6, Math.floor(i / 3) * 0.4, (k.r() - 0.5) * 0.3, [0xd6a76c, 0xc79559, 0xe0b27e][i % 3]]; }), k.colors), s * (W / 2 - 1.2), 2.6));
      const cart = add(group(2.6, -1.8)); cart.add(box(1, 0.6, 0.6, mat(0x1d4ed8), 0, 0.2)); for (const x of [-0.4, 0.4]) for (const z of [-0.25, 0.25]) { const w = cyl(0.1, 0.1, 0.05, k.black, x, 0.1, z); w.rotation.x = Math.PI / 2; cart.add(w); }
      staff.push({ x: 0, z: -0.6, rot: 0, pose: 'stand' });
      for (let i = 0; i < 6; i++) seats.push({ x: -1.6 + (i % 3) * 1.6, z: 1.4 + Math.floor(i / 3) * 0.8, rot: Math.PI, pose: 'stand' });
      break;
    }
    case 'outbox': {
      const belt = add(group(0, -0.8)); belt.add(box(7, 0.8, 1, k.metal), box(7, 0.04, 0.9, k.black, 0, 0.8));
      const parcels = []; for (let i = 0; i < 8; i++) parcels.push([0.4, 0.3, 0.35, -3 + i * 0.85, 0.84, 0, [0xd6a76c, 0xc79559, 0xe0b27e][i % 3]]); belt.add(boxes(parcels, k.colors));
      for (const s of [-1, 1]) { const bin = add(group(s * 3.5, back + 1)); bin.add(box(1.6, 1, 1.2, mat(s > 0 ? 0xbe185d : 0x1d4ed8))); bin.add(boxes(Array.from({ length: 6 }, (_, i) => [0.4, 0.3, 0.3, (i % 3 - 1) * 0.45, 1, (Math.floor(i / 3) - 0.5) * 0.4, 0xd6a76c]), k.colors)); }
      const stamp = picture(tex.emoji('📤'), 1.2, 1.2, { transparent: true }); stamp.position.set(0, 2.6, back + 0.05); flat.push(stamp);
      staff.push({ x: -1, z: 0.2, rot: Math.PI, pose: 'stand' });
      break;
    }
    case 'press': {
      const press = add(group(0, back + 1.6)); press.add(box(4.5, 1.3, 1.6, mat(0x1f2937, { metalness: 0.5 })), box(4.2, 0.4, 1.4, mat(0x374151, { metalness: 0.6 }), 0, 1.3));
      for (let i = 0; i < 3; i++) { const r = cyl(0.25, 0.25, 1.4, mat(0x9ca3af, { metalness: 0.8, roughness: 0.3 }), 0, 0, 0, 20); r.rotation.x = Math.PI / 2; r.position.set(-1.4 + i * 1.4, 1.95, 0); r.userData.spin = 'y'; press.add(r); }
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(4, 1.2), k.paper); sheet.rotation.x = -Math.PI / 2; sheet.position.set(0, 2.22, 0); press.add(sheet);
      add(place(boxes(Array.from({ length: 12 }, (_, i) => [0.5, 0.35, 0.36, (i % 4) * 0.55, Math.floor(i / 4) * 0.36, 0, 0xf5f5f4]), k.colors), -W / 2 + 0.9, 2.4, Math.PI / 2));
      const d = add(place(table(k, 1.6, 0.8, 0.76, k.dark), 2.6, 2.2)); d.add(box(0.45, 0.18, 0.35, mat(0x111827), 0, 0.76), box(0.3, 0.01, 0.4, k.paper, -0.5, 0.76));
      staff.push(at(add(place(chair(k), 2.6, 2.9, Math.PI)), 0, 0.05, 'work', 0, 0));
      const head = picture(tex.sign('THE CITY DAILY', '#f5f0e6', '#1c1917'), 3.2, 0.8); head.position.set(0, 3.3, back + 0.05); flat.push(head);
      break;
    }
    case 'reception': {
      const d = add(group(0, back + 2.2)); d.add(box(3.4, 1.05, 0.7, mat(0xea580c)), box(3.6, 0.06, 0.9, k.wood, 0, 1.05), ball(0.08, k.gold, 1.2, 1.15, 0, 10), place(monitor(k, 'code', 7, 0.5, 1.11), -0.8, -0.1));
      staff.push({ x: 0, z: back + 1.3, rot: 0, pose: 'stand' });
      const w = picture(tex.screen('welcome'), 3.2, 1.9); w.position.set(0, 2.6, back + 0.05); flat.push(w);
      const keys = []; for (let i = 0; i < 8; i++) keys.push([0.05, 0.16, 0.03, -W / 2 + 1 + i * 0.25, 1.6, back + 0.1]); flat.push(boxes(keys, k.gold));
      add(place(sofa(k, 0x0d9488, 2.4), -W / 2 + 0.9, 2.2, Math.PI / 2)); seats.push({ x: -W / 2 + 1, z: 1.7, rot: Math.PI / 2, pose: 'sit' }, { x: -W / 2 + 1, z: 2.7, rot: Math.PI / 2, pose: 'sit' });
      add(place(table(k, 0.6, 1.2, 0.4), -W / 2 + 2.1, 2.2)); add(place(plant(k, 1.3), W / 2 - 0.8, back + 0.8)); add(place(plant(k), 2.6, 3.3));
      break;
    }
    case 'meeting': {
      flat.push(rugMesh(8, 6, tex.rug(0x1e3a8a, 0xfbbf24)));
      const t = add(group(0, 0.3)); const top = cyl(2.2, 2.2, 0.08, k.dark, 0, 0.72, 0, 40); top.scale.x = 1.55; t.add(top, cyl(0.5, 0.7, 0.72, k.dark));
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2, x = Math.cos(a) * 3.9, z = 0.3 + Math.sin(a) * 2.75, rot = Math.atan2(-x, 0.3 - z);
        const c = add(place(officeChair(k), x, z, rot)); seats.push({ x: c.position.x, z: c.position.z, rot, pose: 'sit' });
      }
      for (let i = 0; i < 6; i++) flat.push(cyl(0.035, 0.035, 0.22, mat(0x93c5fd, { transparent: true, opacity: 0.7 }), Math.cos(i) * 2.2, 0.8, 0.3 + Math.sin(i) * 1.4, 10));
      const wb = picture(tex.screen('chart', 3), 3.4, 1.8); wb.userData.screen = 'board'; wb.position.set(0, 2.4, back + 0.05); flat.push(wb, box(3.6, 2, 0.03, k.white, 0, 1.4, back + 0.02));
      add(place(plant(k, 1.3), -W / 2 + 0.8, back + 0.8)); add(place(plant(k, 1.3), W / 2 - 0.8, back + 0.8));
      break;
    }
    case 'sofa': default: {
      flat.push(rugMesh(3.2, 2.4, tex.rug(home ? 0x1e3a8a : 0x7c2d12, 0xfde68a)));
      const tv = add(group(0, back + 0.35)); tv.add(box(2.2, 0.55, 0.45, k.dark), box(1.9, 1.1, 0.06, k.black, 0, 1.15, -0.1)); const scr = place(picture(tex.screen('tv', 2), 1.82, 1.02, { glow: true }), 0, -0.065); scr.position.y = 1.7; scr.userData.screen = 'video'; tv.add(scr);
      add(place(sofa(k, home ? 0x7c3aed : 0x0d9488), 0, 1.2, Math.PI)); seats.push({ x: -0.5, z: 1.25, rot: Math.PI, pose: 'sit' }, { x: 0.5, z: 1.25, rot: Math.PI, pose: 'sit' });
      add(place(table(k, 1.2, 0.6, 0.42, k.dark), 0, -0.1)).add(cyl(0.05, 0.04, 0.1, mat(0xef4444), 0.3, 0.42), box(0.3, 0.03, 0.22, k.paper, -0.2, 0.42));
      add(place(lamp(k), W / 2 - 0.7, 1.4)); add(place(plant(k, 1.1), -W / 2 + 0.6, back + 0.6)); add(place(bookcase(k, 1.6, 2), W / 2 - 1.1, back + 0.25));
      wallFrame(home ? `home${home.id}` : 'living', -W / 2 + 0.03, 2.3, -1.5, Math.PI / 2);
      break;
    }
  }
  return { solid, flat, seats, staff };
}

// Who is in this room right now: [{ c (a citizen) or role, name, pose }].
function cast(building, room, list, phase, homeC, meeting, trial) {
  if (homeC) return [{ c: homeC, pose: homeC.doing.mood === 'sleep' ? 'sleep' : room === 'work' ? 'work' : homeC.doing.mood === 'stuck' ? 'stand' : 'sit' }];
  const key = `${building}/${room}`;
  if (key === 'gov/court' && phase !== 'live' && trial) {
    // The prosecutor and a clerk at the left table, the accused and its lawyer at the right one, the rest on the benches.
    const accused = list.find((c) => c.id === trial.accused), rest = list.filter((c) => c !== accused);
    const lawyer = (name, who) => ({ role: 'lawyer', name, seed: name, who, pose: 'sit' });
    const scout = trial.lines?.some((l) => l.role === 'witness' && l.name === 'Scout') && { name: 'Scout', icon: '🔎', seed: 'scout', agent: true, who: 'scout', pose: 'stand', witness: true };
    return [lawyer(trial.prosecutor, 'prosecutor'), { role: 'reporter', name: 'Clerk', seed: 'clerk', pose: 'sit' }, trial.lawyer && lawyer(trial.defender, 'defense'), accused && { c: accused, pose: 'sit' }, scout, ...rest.map((c) => ({ c, pose: 'sit' }))].filter(Boolean);
  }
  if (key === 'gov/court') return phase === 'live' ? [] : list.map((c) => ({ c, pose: 'sit' }));
  if (key === 'studio/editing') return list.filter((c) => c.doing.at === 'studio').map((c) => ({ c, pose: 'work' }));
  if (key === 'studio/screening') return list.filter((c) => c.doing.mood === 'rest').slice(0, 14).map((c) => ({ c, pose: 'sit' }));
  if (key === 'post/mail') return list.filter((c) => c.doing.at === 'post').map((c) => ({ c, pose: 'stand' }));
  if (key === 'gov/meeting') return list.filter((c) => c.agent && c.on && meeting).map((c) => ({ c, pose: 'sit' }));
  if (key === 'jail/cells') return list.filter((c) => c.doing.at === 'jail').map((c) => ({ c, pose: 'sit' }));
  if (key === 'market/shop') return list.filter((c) => c.on && (c.items || []).length).slice(0, 6).map((c) => ({ c, pose: 'stand' }));
  if (key === 'law/lawyers') return list.filter((c) => c.lawyer).map((c) => ({ role: 'lawyer', name: c.lawyer.name, seed: c.lawyer.name, pose: 'work' }));
  return [];
}

// Builds a room. rooms: the building's rooms [id, name, icon, kind]; homeC: the citizen when it is a home.
// meeting: the daily meeting is on now. sound: videos play with their sound.
export function buildRoom({ building, room, rooms, list = [], phase = 'live', homeC = null, night = false, light = false, meeting = false, sound = false, trial = null }) {
  const kind = rooms.find((r) => r[0] === room)?.[3] || 'sofa', t = THEME[homeC ? 'home' : building] || THEME.home;
  const { W, D, H } = { ...t, ...BIG[kind], H: BIG[kind]?.H || t.H }, k = kit(`${building}/${room}`), scene = new THREE.Scene(), picks = [], solids = [];
  scene.background = new THREE.Color(0x111111);
  const wallTex = tex.wall(...(homeC ? [0x1a1530, { good: 0x22c55e, ok: 0xeab308, bad: 0xef4444 }[homeC.health.status] || 0xa78bfa] : t.wall));
  const wallM = mat(0xffffff, { map: tiled(wallTex, W / 2.5, H / 2.5), roughness: 0.9 }), sideM = mat(0xffffff, { map: tiled(wallTex, D / 2.5, H / 2.5), roughness: 0.9 });
  const floorM = mat(0xffffff, { map: tiled(t.floor(), W / 4, D / 4), roughness: 0.55 });
  if (kind === 'vault') { const st = tex.steel(); wallM.map = tiled(st, W / 2, H / 2); sideM.map = tiled(st, D / 2, H / 2); floorM.map = tiled(st, W / 2, D / 2); }
  const floor = box(W, 0.1, D, floorM, 0, -0.1); floor.userData.floor = true; scene.add(floor);
  scene.add(box(W + 0.4, 0.2, D + 0.4, mat(kind === 'cinema' ? 0x1c1917 : 0xf8fafc, { roughness: 1 }), 0, H));
  scene.add(box(W, H, 0.2, wallM, 0, 0, -D / 2 - 0.1), box(W, H, 0.2, wallM, 0, 0, D / 2 + 0.1), box(0.2, H, D, sideM, -W / 2 - 0.1), box(0.2, H, D, sideM, W / 2 + 0.1));
  // Baseboards, a crown moulding and, in grand buildings, wooden panels on the lower walls.
  const trim = mat(t.wainscot || 0xffffff, { roughness: 0.6 }), panels = t.wainscot ? 1.1 : 0.12;
  scene.add(boxes([[W, panels, 0.04, 0, 0, -D / 2 + 0.02], [W, panels, 0.04, 0, 0, D / 2 - 0.02], [0.04, panels, D, -W / 2 + 0.02, 0, 0], [0.04, panels, D, W / 2 - 0.02, 0, 0]], trim));
  if (t.wainscot) scene.add(boxes([[W, 0.06, 0.08, 0, 1.1, -D / 2 + 0.04], [W, 0.06, 0.08, 0, 1.1, D / 2 - 0.04], [0.08, 0.06, D, -W / 2 + 0.04, 1.1, 0], [0.08, 0.06, D, W / 2 - 0.04, 1.1, 0]], trim));
  scene.add(boxes([[W, 0.14, 0.1, 0, H - 0.14, -D / 2 + 0.05], [W, 0.14, 0.1, 0, H - 0.14, D / 2 - 0.05], [0.1, 0.14, D, -W / 2 + 0.05, H - 0.14, 0], [0.1, 0.14, D, W / 2 - 0.05, H - 0.14, 0]], mat(0xffffff)));

  // Doors: the way out on the front wall; the other rooms on the side walls (and the back wall's corner).
  const others = rooms.filter((r) => r[0] !== room), spots = [[-W / 2, 0, Math.PI / 2], [W / 2, 0, -Math.PI / 2], [-W / 4, D / 2, Math.PI], [W / 4, D / 2, Math.PI]];
  const door = (x, z, rot, sign, pick, color = 0x7c4a1e) => {
    const g = group(x, z, rot), dm = mat(color, { roughness: 0.5 });
    g.add(boxes([[1.3, 0.12, 0.12, 0, 2.3, 0.06], [0.12, 2.3, 0.12, -0.6, 0, 0.06], [0.12, 2.3, 0.12, 0.6, 0, 0.06]], mat(0xffffff)), box(1.08, 2.28, 0.06, dm, 0, 0, 0.03),
      boxes([[0.8, 0.8, 0.02, 0, 1.2, 0.06], [0.8, 0.8, 0.02, 0, 0.25, 0.06]], mat(color, { roughness: 0.4 })), ball(0.05, k.gold, 0.4, 1.1, 0.1, 10));
    const s = label(sign, { size: 0.26, font: 30 }); s.position.set(0, 2.75, 0.2); g.add(s);
    bake(g).traverse((m) => { if (m.isMesh || m.isSprite) { m.userData.pick = pick; picks.push(m); } });
    scene.add(g);
  };
  door(0, D / 2, Math.PI, '🏙️ Back to the city', { type: 'city' }, 0x334155);
  others.slice(0, 4).forEach(([id, name, icon], i) => door(spots[i][0], spots[i][1], spots[i][2], `${icon} ${name}`, { type: 'room', building, room: id }));
  // Windows (with curtains) on the side walls, beside the doors.
  if (!DARK.has(kind)) {
    const view = mat(0xffffff, { map: tex.view(night), emissive: 0xffffff, emissiveMap: tex.view(night), emissiveIntensity: night ? 0.5 : 0.9 });
    for (const [x, rot] of [[-W / 2, Math.PI / 2], [W / 2, -Math.PI / 2]]) for (const z of [-D / 4 - 0.4, D / 4 + 0.4]) {
      const g = group(x, z, rot), pane = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.3), view);
      pane.position.set(0, 1.85, 0.02); g.add(pane, boxes([[1.7, 0.1, 0.1, 0, 1.15, 0.05], [1.7, 0.1, 0.1, 0, 2.5, 0.05], [0.1, 1.45, 0.1, -0.8, 1.15, 0.05], [0.1, 1.45, 0.1, 0.8, 1.15, 0.05], [0.05, 1.3, 0.05, 0, 1.2, 0.05], [1.5, 0.05, 0.05, 0, 1.83, 0.05], [1.9, 0.05, 0.2, 0, 1.12, 0.1]], mat(0xffffff)));
      const cur = mat(homeC ? 0x7c3aed : 0x9f1239, { roughness: 1 }); g.add(box(0.35, 1.9, 0.06, cur, -1.05, 0.75, 0.12), box(0.35, 1.9, 0.06, cur, 1.05, 0.75, 0.12), box(2.6, 0.05, 0.05, k.gold, 0, 2.7, 0.14));
      scene.add(bake(g));
    }
  }
  // A clock on the back wall, pictures by the front door.
  const clock = group(-W / 2 + 1.2, -D / 2 + 0.03); const face = cyl(0.3, 0.3, 0.05, mat(0xffffff)); face.rotation.x = Math.PI / 2; face.position.y = H - 0.8; clock.add(face);
  const hand = (len, w) => { const h = box(w, len, 0.01, k.black, 0, 0, 0.04); h.geometry.translate(0, len / 2, 0); h.position.y = H - 0.8; clock.add(h); return h; };
  const hrs = hand(0.16, 0.03), mins = hand(0.24, 0.02); scene.add(clock);
  if (D > 7) for (const s of [-1, 1]) if (others.length < (s < 0 ? 3 : 4)) { const f = frame(k, `${building}${room}${s}`, 0.8, 1); f.position.set(s * W / 4, 2.4, D / 2 - 0.03); f.rotation.y = Math.PI; scene.add(f); }

  // Furniture and people.
  const f = furnish(kind, { W, D, list, home: homeC, k });
  f.flat.forEach((x) => scene.add(bake(x)));
  for (const p of f.solid) { scene.add(bake(p)); p.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(p); if (b.max.y > 0.3) solids.push(b); }
  const people = [], who = cast(building, room, list, phase, homeC, meeting, trial), [role, staffName] = homeC ? [] : STAFF[`${building}/${room}`] || [];
  const stand = (i) => ({ x: -2 + (i % 5), z: D / 2 - 2.4 - Math.floor(i / 5) * 0.9, rot: Math.PI, pose: 'stand' });
  const put = (p, s, pose, c, id = c?.id) => { p.g.position.set(s.x, s.y || 0, s.z); p.g.rotation.y = s.rot; scene.add(p.g); people.push({ p, pose, ph: Math.random() * 6, c, who: id }); };
  const desk = role && !f.staff[0] && f.seats.find((s) => s.pose === 'work');
  if (desk) f.seats.splice(f.seats.indexOf(desk), 1);
  if (role) { const s = f.staff[0] || desk || stand(9); put(person({ seed: `${building}${role}`, role, name: staffName, labels: 0.8 }), s, role === 'judge' && phase !== 'live' ? 'gavel' : s.pose || 'stand', null, role === 'judge' ? 'judge' : null); }
  if (kind === 'meeting') CORE.forEach(([id, icon, name]) => put(person({ seed: id, icon, name, agent: true, labels: 0.8 }), f.seats.pop(), 'sit', null, id));
  who.forEach((w, i) => {
    const free = f.seats[i], shop = building === 'market' && w.c && { x: -W / 2 + 2 + (i % 4) * 2.3, z: -0.8 - Math.floor(i / 4) * 1.6, rot: i % 2 ? 0.7 : -0.7, pose: 'stand' }; // shoppers along the shelves
    const seat = shop || (w.pose === 'stand' ? free?.pose === 'stand' && free : free) || stand(i);
    const pose = seat.pose === 'stand' ? 'stand' : w.pose === 'sleep' ? 'sleep' : seat.pose;
    if (w.witness) { put(person({ seed: w.seed, icon: w.icon, name: w.name, agent: w.agent, labels: 0.8 }), { x: -W * 0.32 + 1.1, z: -D / 2 + 3.9, rot: 0.5 }, 'stand', null, w.who); return; } // at the witness stand
    const p = w.c ? person({ seed: w.c.id, icon: w.c.icon || '🤖', name: w.c.name, agent: w.c.agent, labels: 0.8, off: !w.c.on }) : person({ seed: w.seed, role: w.role, name: w.name, icon: w.icon, agent: w.agent, labels: 0.8 });
    if (w.c) { p.g.traverse((m) => { if (m.isMesh || m.isSprite) { m.userData.pick = { type: 'citizen', id: w.c.id }; picks.push(m); } }); }
    if (pose === 'sleep') { const z = label('💤', { emoji: true, size: 0.3 }); z.position.set(0.3, 1.9, 0); p.g.add(z); }
    put(p, seat, pose, w.c, w.c?.id ?? w.who);
  });

  // Light: a soft fill, a warm lamp in the ceiling (two in big rooms), daylight through the windows.
  const dim = kind === 'chair' ? 0.7 : DARK.has(kind) ? 0.5 : 1;
  scene.add(new THREE.HemisphereLight(0x67e8f9, 0x701a75, (night ? 0.55 : 0.8) * dim));
  const lamps = W > 12 ? [-W / 4, W / 4] : [0], neonM = (c) => mat(c, { emissive: c, emissiveIntensity: 2, tone: false });
  // Neon strips along the ceiling: cyan on the long walls, pink on the short ones.
  scene.add(boxes([[W - 0.3, 0.06, 0.06, 0, H - 0.3, -D / 2 + 0.15], [W - 0.3, 0.06, 0.06, 0, H - 0.3, D / 2 - 0.15]], neonM(0x22d3ee)), boxes([[0.06, 0.06, D - 0.3, -W / 2 + 0.15, H - 0.3, 0], [0.06, 0.06, D - 0.3, W / 2 - 0.15, H - 0.3, 0]], neonM(0xf472b6)));
  for (const [i, x] of lamps.entries()) {
    const l = new THREE.PointLight(i % 2 ? 0xf0abfc : 0xc7d2fe, (W > 12 ? 45 : 30) * dim * (H / 4.2), 0, 1.6); l.position.set(x, H - 0.6, 0.5);
    if (!light) { l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.002; }
    scene.add(l, cyl(0.02, 0.02, 0.4, k.black, x, H - 0.4, 0.5), cyl(0.12, 0.4, 0.3, neonM(i % 2 ? 0xf472b6 : 0x22d3ee), x, H - 0.75, 0.5));
  }
  if (!DARK.has(kind) && !night) { const sun = new THREE.DirectionalLight(0xfff1d6, 0.9); sun.position.set(-W, H * 2, 2); scene.add(sun); }

  const videos = [], screens = []; scene.traverse((m) => { if (m.userData.screen && m.material) screens.push(m); });
  const best = [...list].filter((c) => c.best).sort((a, b) => b.views - a.views)[0], play = homeC ? homeC.best || homeC.latest : kind === 'cinema' ? best?.best : null;
  for (const m of screens) {
    let t = null;
    if (m.userData.screen === 'video' && play) {
      const v = Object.assign(document.createElement('video'), { src: `/api/posts/video?id=${encodeURIComponent(play)}`, loop: true, muted: !sound, playsInline: true, volume: 0.5 });
      v.play().catch(() => { v.muted = true; v.play().catch(() => {}); }); // a browser may refuse sound before a click
      videos.push(v); t = new THREE.VideoTexture(v); t.colorSpace = THREE.SRGBColorSpace;
    }
    if (m.userData.screen === 'board') t = board(list);
    if (m.userData.screen === 'status') t = status(homeC ? [homeC] : list.filter((c) => c.doing.at === 'studio'));
    if (t) { m.material.map?.dispose(); m.material.map = t; m.material.needsUpdate = true; }
  }
  const spinners = []; scene.traverse((m) => { if (m.userData.spin) spinners.push(m); });
  return {
    scene, W, D, H, picks, solids, floor, people, videos, start: { x: 0, z: D / 2 - 1.2, yaw: 0 },
    close() { for (const v of videos) { v.pause(); v.removeAttribute('src'); v.load(); } },
    tick(t, dt) {
      for (const r of people) poseOf(r.p, t, r.bubbleText && (r.pose === 'sit' || r.pose === 'stand') ? (r.pose === 'sit' ? 'sittalk' : 'talk') : r.pose, r.ph);
      for (const m of spinners) m.rotation[m.userData.spin] += dt * (m.userData.spin === 'z' ? 0.2 : 3);
      const now = new Date(); hrs.rotation.z = -((now.getHours() % 12) + now.getMinutes() / 60) / 12 * Math.PI * 2; mins.rotation.z = -now.getMinutes() / 60 * Math.PI * 2;
    },
  };
}

// This week's views of every account, as bars with their names.
function board(list) {
  const rows = [...list].sort((a, b) => b.week.views - a.week.views).slice(0, 6), top = Math.max(1, ...rows.map((c) => c.week.views));
  return drawn(512, 280, (g, w, h) => {
    g.fillStyle = '#f8fafc'; g.fillRect(0, 0, w, h); g.fillStyle = '#0f172a'; g.font = 'bold 26px sans-serif'; g.fillText('Views this week', 16, 34);
    if (!rows.length) { g.font = '22px sans-serif'; g.fillText('No accounts yet', 16, 80); return; }
    const bw = (w - 32) / rows.length;
    rows.forEach((c, i) => {
      const bh = (c.week.views / top) * (h - 110), x = 16 + i * bw;
      g.fillStyle = ['#7c3aed', '#2563eb', '#16a34a', '#ea580c', '#db2777', '#0891b2'][i]; g.fillRect(x + 8, h - 50 - bh, bw - 16, bh);
      g.fillStyle = '#0f172a'; g.font = '18px sans-serif'; g.fillText(Intl.NumberFormat('en', { notation: 'compact' }).format(c.week.views), x + 8, h - 56 - bh);
      g.font = '16px "Segoe UI Emoji", sans-serif'; g.fillText(`${c.icon || '🤖'} ${c.name}`.slice(0, 14), x + 4, h - 22);
    });
  });
}
// What is being made right now.
function status(list) {
  return drawn(512, 300, (g, w, h) => {
    g.fillStyle = '#0b1020'; g.fillRect(0, 0, w, h); g.fillStyle = '#a78bfa'; g.font = 'bold 26px sans-serif'; g.fillText(list.some((c) => c.doing.at === 'studio') ? '● NOW MAKING' : 'STATUS', 18, 40);
    g.fillStyle = '#e2e8f0'; g.font = '22px "Segoe UI Emoji", sans-serif';
    const lines = list.length ? list.flatMap((c) => [`${c.icon || '🤖'} ${c.name}`, ...(c.doing.text.match(/.{1,36}(\s|$)/g) || []).slice(0, 3)]) : ['Nobody is making a video now.'];
    lines.slice(0, 8).forEach((l, i) => g.fillText(l.trim(), 18, 86 + i * 28));
  });
}
