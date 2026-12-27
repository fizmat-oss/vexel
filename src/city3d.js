// The AI city in 3D (three.js). Buildings, streets, cars, fountains and people, all built from simple shapes and
// painted textures (cityParts.js). A click on a building walks you to its door and inside: each room is a real room
// you walk around in (cityRoom.js). The accounts walk between home, studio, post office and, on court day, the
// government. It is a cyberpunk city: always a neon night, with a ring of Forma-modelled towers around it. The page (City.jsx) shows the room contents under the picture.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mat, box, cyl, ball, group, boxes, rng, tex, tiled, picture, label, person, pose, bake, bubble, drawn, dog, dogPose, hash } from './cityParts.js';
import { createSound } from './citySound.js';
import { buildRoom } from './cityRoom.js';

// [id, name, icon, x, z, width, depth, rooms]; rooms: [id, name, icon, furniture]. Homes are added per account.
export const BUILDINGS = [
  ['gov', 'Government', '⚖️', 0, 0, 16, 14, [['court', 'Courtroom', '⚖️', 'court'], ['president', "President's office", '🏛️', 'desk'], ['archive', 'Archive', '📜', 'shelves'], ['fame', 'Hall of fame', '👑', 'pedestals'], ['meeting', 'Meeting room', '🗣️', 'meeting']]],
  ['bank', 'Bank', '🏦', -25, -13, 11, 9, [['vault', 'Vault', '💰', 'vault'], ['payroll', 'Payroll', '🧾', 'desks'], ['safe', 'Safe deposit', '🗄️', 'lockers']]],
  ['law', 'Law firm', '💼', 25, -13, 10, 9, [['lawyers', "Lawyers' office", '💼', 'desks'], ['discipline', 'Discipline room', '🚫', 'chair']]],
  ['studio', 'Studio', '🎬', -25, 14, 12, 9, [['editing', 'Editing room', '🎞️', 'screens'], ['screening', 'Screening room', '🍿', 'cinema'], ['titles', 'Title lab', '🧪', 'lab']]],
  ['post', 'Post office', '📮', 25, 14, 11, 9, [['mail', 'Mail room', '📬', 'boxes'], ['sent', 'Sent', '📤', 'outbox'], ['comments', 'Comments', '💬', 'desks']]],
  ['news', 'Newspaper', '📰', -10, -23, 10, 8, [['today', "Today's paper", '📰', 'press'], ['old', 'Old papers', '🗞️', 'shelves']]],
  ['hire', 'Recruitment office', '🏢', 10, 23, 10, 8, [['ideas', 'New account ideas', '💡', 'desks'], ['join', 'Move in', '🔑', 'reception']]],
  ['market', 'Market', '🛒', -10, 23, 11, 8, [['shop', 'Shop', '🛍️', 'shop']]],
  ['jail', 'Jail', '🔒', 10, -23, 9, 8, [['cells', 'Cells', '🔒', 'cells']]],
];
// Landmarks on the edge of town, modelled with Forma (scripts in city-models/, built to public/city/*.glb):
// [file, x, z, size, radius kept free of trees]. Materials named lit_* light up at night.
const LANDMARKS = [['megablock', 0, -68, 1, 34], ['stadium', 66, -22, 0.6, 18], ['tvtower', -70, -12, 1, 7], ['rocket', -30, 68, 1, 10]];
const DISTRICT = ['megatower', 'apartments', 'arcade', 'pyramid', 'twins']; // the outer neon district, also from Forma
export const HOME_ROOMS =[['living', 'Living room', '🛋️', 'sofa'], ['work', 'Work corner', '💻', 'screens']];
const HEALTH = { good: 0x22c55e, ok: 0xeab308, bad: 0xef4444, new: 0x8b5cf6 };
// The megablock where the accounts live (city-models/make.mjs builds it; these numbers must match MEGA there): it stands
// at (x, z) facing the middle of town, 6 columns × 9 floors of flats; a flat's front edge is `front` in front of its centre.
const MEGA = { x: 0, z: -68, cols: 6, floors: 9, colX: (c) => -15 + 6 * c, floorY: (f) => 8 + 5 * f, front: 9.5 };
// A vertical neon sign per building, in the East-Asian style of cyberpunk streets.
const BLADES = { bank: ['銀行', '#facc15'], law: ['法律事務所', '#818cf8'], studio: ['スタジオ', '#f472b6'], post: ['郵便局', '#fb7185'], news: ['新聞', '#22d3ee'], hire: ['求人', '#fb923c'], market: ['市場', '#4ade80'], jail: ['刑務所', '#f87171'] };
const COURT = 14, MEETING = 20 * 60000, OVERVIEW = [new THREE.Vector3(52, 46, 62), new THREE.Vector3(0, 2, 0)];
const SIGNS = { bank: ['BANK', '#06030f', '#facc15'], law: ['LAW FIRM', '#06030f', '#818cf8'], studio: ['STUDIO', '#06030f', '#f472b6'], post: ['POST OFFICE', '#06030f', '#fb7185'], news: ['THE CITY DAILY', '#06030f', '#22d3ee'], hire: ["WE'RE HIRING", '#06030f', '#fb923c'], market: ['MARKET', '#06030f', '#4ade80'], jail: ['JAIL', '#06030f', '#f87171'] };

// A grid of windows (one mesh) on the four sides of a w × d block from y0 to y0 + h.
function windowGrid(w, d, y0, h, m, { rows = 2, gap = 2.2, skipDoor = true } = {}) {
  const list = [], rh = h / rows;
  for (const [len, axis, off] of [[w, 'x', d / 2], [w, 'x', -d / 2], [d, 'z', w / 2], [d, 'z', -w / 2]]) {
    const n = Math.max(1, Math.floor((len - 1) / gap));
    for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) {
      const p = -len / 2 + (len / n) * (i + 0.5), y = y0 + rh * r + rh * 0.25;
      if (skipDoor && r === 0 && axis === 'x' && off > 0 && Math.abs(p) < 1.4) continue; // the door is there
      list.push(axis === 'x' ? [0.9, rh * 0.5, 0.08, p, y, off] : [0.08, rh * 0.5, 0.9, off, y, p]);
    }
  }
  return boxes(list, m);
}
// The front door, steps and a lamp; local +z is the street side.
function frontDoor(d, floor, color = 0x7c2d12, wide = 1.2) {
  const g = new THREE.Group();
  g.add(box(wide + 0.5, 0.15, 0.9, mat(0xd6d3d1), 0, 0, d / 2 + 0.45), box(wide + 0.3, 2.3, 0.1, mat(0xf8fafc), 0, floor, d / 2 + 0.02), box(wide, 2.15, 0.1, mat(color, { roughness: 0.5 }), 0, floor, d / 2 + 0.06),
    ball(0.06, mat(0xfbbf24, { metalness: 0.8 }), wide * 0.35, floor + 1.05, d / 2 + 0.14, 8), box(wide + 0.9, 0.08, 0.9, mat(0x334155), 0, floor + 2.45, d / 2 + 0.45));
  const l = ball(0.12, mat(0xfde68a, { emissive: 0xfde68a, emissiveIntensity: 0 }), wide / 2 + 0.35, floor + 2, d / 2 + 0.15, 10); l.userData.night = true; g.add(l);
  return g;
}

// ---------- buildings ----------
// AC units, pipes, roof clutter (antenna, dish, water tank, vents), neon edges and a vertical blade sign: what makes a
// block look lived-in and cyberpunk (Kowloon-style). w × d block, walls from floor to top; local +z is the street.
function dress(shell, id, w, d, floor, top) {
  const r = rng(id), [blade, col] = BLADES[id] || ['ネオン', '#22d3ee'], c = new THREE.Color(col).getHex(), ac = [], vents = [];
  for (const s of [-1, 1]) for (let y = floor + 1.4; y < top - 1.2; y += 2.2) for (let k = 0; k < 2; k++) if (r() < 0.6) ac.push([0.55, 0.5, 0.8, s * (w / 2 + 0.3), y, (r() - 0.5) * (d - 1.6)]);
  for (let k = 0; k < 3; k++) vents.push([0.8 + r(), 0.6, 0.8 + r(), (r() - 0.5) * (w - 2), top, (r() - 0.5) * (d - 2)]);
  if (ac.length) shell.add(boxes(ac, mat(0x8a8f99, { metalness: 0.4, roughness: 0.6, tone: false })));
  shell.add(boxes(vents, mat(0x3f3f50, { metalness: 0.6, tone: false })));
  for (const s of [-1, 1]) shell.add(cyl(0.12, 0.12, top, mat(0x4a3f3a, { metalness: 0.7, tone: false }), s * (w / 2 - 0.4), 0, -d / 2 - 0.15, 8));
  const ax = (r() - 0.5) * (w - 2), az = (r() - 0.5) * (d - 2), tall = 3 + r() * 4;
  shell.add(cyl(0.06, 0.06, tall, mat(0x9ca3af, { metalness: 0.8, tone: false }), ax, top, az, 6), cyl(0.7, 0.7, 1.4, mat(0x52464a, { metalness: 0.5, tone: false }), -ax * 0.6, top, -az * 0.6 + 0.5, 12));
  const tip = ball(0.12, mat(0xff2d55, { emissive: 0xff2d55, emissiveIntensity: 1, tone: false }), ax, top + tall, az, 8); tip.userData.blink = true; shell.add(tip);
  const dish = new THREE.Mesh(new THREE.SphereGeometry(0.9, 14, 6, 0, Math.PI * 2, 0, Math.PI / 3), mat(0xd4d4d8, { side: THREE.DoubleSide, tone: false })); dish.position.set(w / 2 - 1.2, top + 0.6, -d / 2 + 1.2); dish.rotation.x = -0.9; shell.add(dish);
  const edge = mat(c, { emissive: c, emissiveIntensity: 1.6, tone: false });
  shell.add(boxes([[w + 0.4, 0.12, 0.12, 0, top - 0.06, d / 2 + 0.2], [0.12, 0.12, d + 0.4, -w / 2 - 0.2, top - 0.06, 0], [0.12, 0.12, d + 0.4, w / 2 + 0.2, top - 0.06, 0], [0.12, top - floor, 0.12, -w / 2 - 0.16, floor, d / 2 + 0.16], [0.12, top - floor, 0.12, w / 2 + 0.16, floor, d / 2 + 0.16]], edge));
  const s = picture(tex.vsign(blade, col), 1, 1 + [...blade].length * 0.9, { glow: true }); s.material.side = THREE.DoubleSide;
  s.position.set(w / 2 - 0.6, Math.min(top - 0.5 - (s.geometry.parameters.height / 2), floor + 3 + s.geometry.parameters.height / 2), d / 2 + 0.75); s.rotation.y = Math.PI / 2; shell.add(s);
}

function building(def, home, attach) {
  const [id, name, icon, x, z, w, d] = def, g = new THREE.Group(), shell = new THREE.Group(), win = mat(0x1e293b, { emissive: [0x22d3ee, 0xf472b6, 0xa78bfa][hash(id) % 3], emissiveIntensity: 0, roughness: 0.2, metalness: 0.3 });
  g.position.set(x, 0, z);
  if (id !== 'gov' && !home) g.rotation.y = Math.atan2(-x, -z); // the door faces the middle of the city (flats face the megablock's front)
  let floor = 0.3, top = 0, doorY = 1.4;
  const walls = (color, h, { grid, ...o } = {}) => { shell.add(box(w, h, d, mat(color, { roughness: 0.85, ...o }), 0, floor), windowGrid(w, d, floor, h, win, { rows: Math.max(2, Math.round(h / 2.3)), ...grid }), box(w + 0.3, 0.25, d + 0.3, mat(0xf8fafc), 0, floor + h)); top = floor + h + 0.25; };
  const sign = (text, bg, fg, y, width = w * 0.6) => { const s = picture(tex.sign(text, bg, fg), width, width / 4, { glow: true }); s.position.set(0, y, d / 2 + 0.08); shell.add(s); };
  if (!home) shell.add(box(w + 0.6, 0.3, d + 0.6, mat(0x9ca3af), 0, 0)); // foundation
  if (id === 'gov') { // a brutalist podium with an art-deco stepped tower (Forma), searchlights, a hologram ring and the scales of justice
    g.add(box(w + 4, 0.4, d + 4, mat(0xffffff, { map: tiled(tex.stone(), 4, 4) })), box(w + 2.5, 0.4, d + 2.5, mat(0xf5f5f4), 0, 0.4)); floor = 0.8;
    attach?.(shell, 'government', floor, { type: 'building', id });
    const beam = new THREE.ConeGeometry(2.6, 46, 18, 1, true).rotateX(Math.PI).translate(0, 23, 0);
    for (const [bx, bz, ph] of [[-7, -6, 0], [7, -6, 1.7], [-7, 6, 3.1], [7, 6, 4.6]]) {
      const b = new THREE.Mesh(beam, new THREE.MeshBasicMaterial({ color: 0xc4b5fd, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      b.position.set(bx, floor + 6.2, bz); b.userData.sweep = ph; shell.add(b);
    }
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(7.4, 7.4, 1.4, 64, 1, true), new THREE.MeshBasicMaterial({ map: tex.band('CITY HALL · THE AI GOVERNMENT · ', '#facc15'), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.material.map.wrapS = THREE.RepeatWrapping; ring.material.map.repeat.set(3, 1); ring.position.y = floor + 24; ring.userData.spin = true; shell.add(ring);
    const scales = picture(tex.emoji('⚖️'), 4, 4, { glow: true, transparent: true }); scales.position.set(0, floor + 10.5, 5.4); shell.add(scales);
    const hall = picture(tex.sign('CITY HALL', '#06030f', '#facc15'), 7, 1.75, { glow: true }); hall.position.set(0, floor + 7, 6.7); shell.add(hall);
    const flag = box(1.6, 1, 0.05, mat(0x7c3aed, { emissive: 0x7c3aed, emissiveIntensity: 0.6 }), 0.85, floor + 57); flag.userData.flag = true; shell.add(flag);
    shell.add(frontDoor(d, floor, 0x92400e, 2.2)); top = floor + 60;
  } else if (id === 'bank') {
    walls(0x166534, 8);
    for (let i = 0; i < 4; i++) shell.add(cyl(0.3, 0.35, 4.5, mat(0xf8fafc), -w / 2 + 1.5 + i * ((w - 3) / 3), floor, d / 2 + 0.8));
    shell.add(box(w + 0.4, 0.5, d + 1.6, mat(0xfbbf24, { metalness: 0.6 }), 0, floor + 4.5, 0.6));
    const coin = cyl(1.3, 1.3, 0.3, mat(0xfbbf24, { metalness: 0.8, roughness: 0.25, emissive: 0xfbbf24, emissiveIntensity: 0.4 }), 0, 0, 0, 32); coin.rotation.x = Math.PI / 2; coin.position.set(0, top + 2, 0); coin.userData.spin = true; shell.add(coin);
    sign(...SIGNS.bank, floor + 3.6, 4); shell.add(frontDoor(d, floor, 0x14532d, 1.6)); dress(shell, id, w, d, floor, top); top += 3.4;
  } else if (id === 'law') { // a dark glass tower with an antenna
    walls(0x1e3a8a, 20, { metalness: 0.4, roughness: 0.3, grid: { rows: 11, gap: 1.6 } });
    shell.add(box(w * 0.5, 1.2, d * 0.5, mat(0x0f172a), 0, top), cyl(0.06, 0.06, 4, mat(0xd4d4d8), 0, top + 1.2));
    const tip = ball(0.18, mat(0xff0000, { emissive: 0xff0000, emissiveIntensity: 1 }), 0, top + 5.3, 0, 10); tip.userData.blink = true; shell.add(tip);
    sign(...SIGNS.law, floor + 2.9, 3.6); shell.add(frontDoor(d, floor, 0x0f172a, 1.4)); dress(shell, id, w, d, floor, top); top += 5.5;
  } else if (id === 'studio') {
    walls(0x6d28d9, 9);
    const board = picture(tex.screen('edit', 1), w * 0.6, 2.2, { glow: true }); board.position.set(0, top + 1.5, 0.12); shell.add(box(w * 0.62, 2.4, 0.2, mat(0x0f172a), 0, top + 0.3), board);
    const air = ball(0.3, mat(0xff0000, { emissive: 0xff0000, emissiveIntensity: 1 }), -w * 0.3, top + 0.3, d * 0.3, 12); air.userData.blink = true; shell.add(air);
    sign(...SIGNS.studio, floor + 3.7, 4); shell.add(frontDoor(d, floor, 0x0f172a, 1.6)); dress(shell, id, w, d, floor, top); top += 2.8;
  } else if (id === 'post') {
    walls(0xbe185d, 7);
    const mbox = new THREE.Group(); mbox.add(box(0.7, 1, 0.6, mat(0x1d4ed8), 0, 0.15), cyl(0.35, 0.35, 0.7, mat(0x1d4ed8), 0, 0, 0)); mbox.children[1].rotation.z = Math.PI / 2; mbox.children[1].position.y = 1.15; mbox.position.set(w / 2 - 0.8, 0, d / 2 + 1.2); shell.add(mbox);
    sign(...SIGNS.post, floor + 3.2, 4); shell.add(frontDoor(d, floor, 0x831843, 1.4)); dress(shell, id, w, d, floor, top); top += 1;
  } else if (id === 'news') { // a printing house with a giant rolled newspaper and a steaming chimney
    walls(0xe7dcc3, 7);
    const roll = cyl(1.2, 1.2, w * 0.8, mat(0xfafaf9), 0, 0, 0, 24); roll.rotation.z = Math.PI / 2; roll.position.set(0, top + 1.2, 0); shell.add(roll, box(w * 0.75, 0.05, 1.6, mat(0x1f2937), 0, top + 1.2, 1.15), cyl(0.5, 0.6, 2.4, mat(0x57534e), w * 0.35, top, -d * 0.3));
    for (let i = 0; i < 5; i++) { const s = ball(0.45, mat(0xe5e7eb, { transparent: true, opacity: 0.6, roughness: 1 }), w * 0.35, top + 2.6, -d * 0.3, 10); s.userData.smoke = i / 5; shell.add(s); }
    sign(...SIGNS.news, floor + 3.3, 5); shell.add(frontDoor(d, floor, 0x44403c, 1.4)); dress(shell, id, w, d, floor, top); top += 2.8;
  } else if (id === 'hire') { // a welcoming office: a neon arch over the door and a flag
    walls(0xea580c, 8);
    const arch = new THREE.Mesh(new THREE.TorusGeometry(1.4, 0.12, 10, 24, Math.PI), mat(0xfb923c, { emissive: 0xfb923c, emissiveIntensity: 1.5, tone: false })); arch.position.set(0, floor + 2.4, d / 2 + 0.15); shell.add(arch, cyl(0.06, 0.06, 3.5, mat(0xd4d4d8), w * 0.4, top));
    const flag = box(1.4, 0.9, 0.05, mat(0x22c55e), w * 0.4 + 0.75, top + 2.6); flag.userData.flag = true; shell.add(flag);
    sign(...SIGNS.hire, floor + 3.6, 4); shell.add(frontDoor(d, floor, 0x7c2d12, 1.4)); dress(shell, id, w, d, floor, top); top += 3.8;
  } else if (id === 'market') { // a night market: a striped awning, crates of fruit and paper lanterns
    walls(0xfef3c7, 5.5);
    const stripes = []; for (let i = 0; i < 10; i++) stripes.push([w / 10, 0.08, 1.8, -w / 2 + w / 20 + i * (w / 10), floor + 3.2, d / 2 + 0.85, i % 2 ? 0xffffff : 0xdc2626]);
    const awning = boxes(stripes, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })); awning.rotation.x = 0.18; shell.add(awning);
    for (const s of [-1, 1]) for (let k = 0; k < 2; k++) {
      const cx = s * (w / 2 - 1.2 - k * 1.3), crate = group(cx, d / 2 + 1.4); crate.add(box(1, 0.5, 0.7, mat(0xa16207), 0, 0));
      for (let f = 0; f < 6; f++) crate.add(ball(0.13, mat([0xef4444, 0xf97316, 0x84cc16, 0xfacc15][(f + k) % 4]), (f % 3 - 1) * 0.28, 0.6, (f < 3 ? -0.15 : 0.15), 8));
      shell.add(crate);
    }
    for (let i = 0; i < 6; i++) shell.add(ball(0.22, mat(0xef4444, { emissive: 0xff3b3b, emissiveIntensity: 1.2, tone: false }), -w / 2 + 1 + i * ((w - 2) / 5), floor + 3.05, d / 2 + 1.55, 10)); // lanterns
    sign(...SIGNS.market, floor + 4.2, 4); shell.add(frontDoor(d, floor, 0x065f46, 1.6)); dress(shell, id, w, d, floor, top); top += 1;
  } else if (id === 'jail') { // grey stone, barred windows, a watchtower with a searchlight and a yard behind bars
    walls(0x6b7280, 5.5, { grid: { rows: 2, gap: 2 } });
    const bars = []; for (let x = -w / 2 + 0.6; x < w / 2; x += 0.3) if (Math.abs(x) > 1) bars.push([0.04, 1.2, 0.04, x, floor + 2.6, d / 2 + 0.1]);
    shell.add(boxes(bars, mat(0x111827, { metalness: 0.6 })));
    const tower = group(w / 2 - 0.8, -d / 2 + 0.8); tower.add(cyl(0.9, 1, 9, mat(0x57534e)), cyl(1.2, 1.2, 0.3, mat(0x44403c), 0, 9), cyl(0.15, 0.15, 0.8, mat(0x111827), 0, 9.3));
    const beam = ball(0.3, mat(0xfef08a, { emissive: 0xfef08a, emissiveIntensity: 1.2 }), 0, 10.2, 0, 10); beam.userData.blink = true; tower.add(beam); shell.add(tower);
    // the yard, on the left side: four walls of bars
    const yard = [], Y = { x: -w / 2 - 3, w: 4.4, d: 4.4 };
    for (let k = -Y.d / 2; k <= Y.d / 2; k += 0.3) yard.push([0.06, 2.2, 0.06, Y.x - Y.w / 2, 0, k], [0.06, 2.2, 0.06, Y.x + Y.w / 2, 0, k]);
    for (let k = -Y.w / 2; k <= Y.w / 2; k += 0.3) yard.push([0.06, 2.2, 0.06, Y.x + k, 0, -Y.d / 2], [0.06, 2.2, 0.06, Y.x + k, 0, Y.d / 2]);
    yard.push([Y.w, 0.08, 0.08, Y.x, 2.2, -Y.d / 2], [Y.w, 0.08, 0.08, Y.x, 2.2, Y.d / 2], [0.08, 0.08, Y.d, Y.x - Y.w / 2, 2.2, 0], [0.08, 0.08, Y.d, Y.x + Y.w / 2, 2.2, 0]);
    g.add(box(Y.w, 0.06, Y.d, mat(0xa8a29e), Y.x, 0, 0), boxes(yard, mat(0x1f2937, { metalness: 0.6 })));
    sign(...SIGNS.jail, floor + 3.55, 3.2); shell.add(frontDoor(d, floor, 0x1f2937, 1.4)); dress(shell, id, w, d, floor, top); top += 2;
  } else { // a home: a flat in the megablock (the group stands on the street below it). It glows in the colour of its
    // health, richer accounts get a neon frame (level 1 pink, 2 cyan, 3 gold), a garden on the balcony, a flying car.
    const y = home.y, glow = HEALTH[home.health] || HEALTH.new, back = -(MEGA.front - 4.9);
    win.color.setHex(0x0b0b14); win.emissive.setHex(glow);
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 3.4), win); pane.position.set(0, y + 2.5, back + 0.12); shell.add(pane);
    shell.add(boxes([[1.6, 0.9, 0.5, -1, y + 0.5, back + 0.5], [0.3, 1.6, 0.3, 1.6, y + 0.5, back + 0.5]], mat(0x06030f, { tone: false }))); // a sofa and a lamp against the light
    if (home.level) {
      const c = [0, 0xf472b6, 0x22d3ee, 0xfacc15][home.level], fm = mat(c, { emissive: c, emissiveIntensity: 1.6, tone: false });
      shell.add(boxes([[5.2, 0.12, 0.12, 0, y + 0.42, -0.42], [5.2, 0.12, 0.12, 0, y + 4.5, -0.42], [0.12, 4.2, 0.12, -2.6, y + 0.42, -0.42], [0.12, 4.2, 0.12, 2.6, y + 0.42, -0.42]], fm));
    }
    if (home.items?.includes('garden')) shell.add(boxes(Array.from({ length: 8 }, (_, i) => [0.3, 0.35 + (i % 3) * 0.15, 0.3, -2.2 + i * 0.62, y + 0.7, 0, [0xf472b6, 0xa3e635, 0x22d3ee, 0xa78bfa][i % 4]]), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })));
    if (home.items?.includes('car')) { const c = car(0xdc2626, true); c.g.position.set(0, y + 1.4, 2.6); c.g.scale.setScalar(0.9); shell.add(c.g); }
    doorY = y + 2.5; top = y + 2.8;
  }
  const tag = label(`${icon} ${name}`, { size: id === 'gov' ? 1.6 : home ? 0.9 : 1.2 }); tag.position.y = top + 1.4; shell.add(tag);
  g.add(shell);
  bake(g);
  g.traverse((m) => { if (m.isMesh || m.isSprite) m.userData.pick = { type: 'building', id }; });
  return { id, group: g, shell, win, top, home, d, w, doorY };
}

// Cars on the ring road.
function car(color, sport = false) {
  const g = new THREE.Group(), body = mat(color, { metalness: 0.4, roughness: 0.35 }), glass = mat(0x0f172a, { metalness: 0.5, roughness: 0.1 });
  if (sport) g.add(box(2.4, 0.45, 1.15, body, 0, 0.3), box(1, 0.35, 0.95, glass, -0.2, 0.75), box(0.15, 0.3, 1.1, body, -1.15, 0.75), box(0.4, 0.05, 1.2, body, -1.15, 0.9));
  else g.add(box(2.2, 0.6, 1.1, body, 0, 0.3), box(1.2, 0.5, 0.95, glass, -0.15, 0.9));
  for (const x of [-0.7, 0.7]) for (const z of [-0.55, 0.55]) { const w = cyl(0.28, 0.28, 0.2, mat(0x111111), x, 0, z, 14); w.rotation.x = Math.PI / 2; w.position.y = 0.28; g.add(w); }
  const head = mat(0xfef9c3, { emissive: 0xfef9c3, emissiveIntensity: 0 }), tail = mat(0x7f1d1d, { emissive: 0xef4444, emissiveIntensity: 0 });
  g.add(box(0.05, 0.15, 0.25, head, 1.1, 0.5, -0.35), box(0.05, 0.15, 0.25, head, 1.1, 0.5, 0.35), box(0.05, 0.12, 0.25, tail, -1.1, 0.5, -0.35), box(0.05, 0.12, 0.25, tail, -1.1, 0.5, 0.35));
  return { g, lights: [head, tail] };
}
function bus() {
  const g = new THREE.Group(), body = mat(0xfacc15, { metalness: 0.3, roughness: 0.4 }), glass = mat(0x0f172a, { metalness: 0.5, roughness: 0.1 });
  g.add(box(5, 1.7, 1.5, body, 0, 0.35), box(4.4, 0.55, 1.52, glass, -0.1, 1.15), box(5.02, 0.14, 1.52, mat(0x7c3aed), 0, 0.75), box(0.05, 0.6, 1.3, glass, 2.5, 1.1));
  for (const x of [-1.7, 1.7]) for (const z of [-0.72, 0.72]) { const w = cyl(0.34, 0.34, 0.22, mat(0x111111), x, 0, z, 14); w.rotation.x = Math.PI / 2; w.position.y = 0.34; g.add(w); }
  const head = mat(0xfef9c3, { emissive: 0xfef9c3, emissiveIntensity: 0 }), tail = mat(0x7f1d1d, { emissive: 0xef4444, emissiveIntensity: 0 });
  g.add(box(0.05, 0.18, 0.3, head, 2.52, 0.6, -0.5), box(0.05, 0.18, 0.3, head, 2.52, 0.6, 0.5), box(0.05, 0.15, 0.3, tail, -2.52, 0.6, -0.5), box(0.05, 0.15, 0.3, tail, -2.52, 0.6, 0.5));
  const s = picture(tex.sign('VEXEL CITY', '#059669', '#ecfdf5'), 2.6, 0.65); s.position.set(0, 1.8, 0.77); const s2 = s.clone(); s2.position.z = -0.77; s2.rotation.y = Math.PI; g.add(s, s2);
  return { g, lights: [head, tail] };
}
function tree(i, leaves) {
  const t = new THREE.Group(), trunk = mat(0x6b3f1d);
  if (i % 3) { t.add(cyl(0.22, 0.3, 1.8, trunk)); for (let k = 0; k < 3; k++) t.add(ball(1.2 - k * 0.2, leaves[(i + k) % leaves.length], (k - 1) * 0.5, 2.4 + k * 0.6, (k % 2 - 0.5) * 0.5, 7)); }
  else { t.add(cyl(0.2, 0.25, 1.2, trunk)); for (let k = 0; k < 3; k++) { const c = new THREE.Mesh(new THREE.ConeGeometry(1.5 - k * 0.35, 1.8, 8), leaves[3]); c.position.y = 1.8 + k * 0.9; c.castShadow = true; t.add(c); } }
  return t;
}

export function createCity(el, { onPick }) {
  // Phones and small PCs get a lighter city: no shadows, sharpness 1, fewer trees, no clouds, 30 frames a second.
  const light = matchMedia('(pointer: coarse)').matches || innerWidth < 760 || (navigator.deviceMemory || 8) <= 4;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const renderer = new THREE.WebGLRenderer({ antialias: !light, alpha: false, powerPreference: light ? 'low-power' : 'default' });
  renderer.setPixelRatio(light ? 1 : Math.min(devicePixelRatio, 1.5)); renderer.shadowMap.enabled = !light; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.domElement.setAttribute('aria-hidden', 'true'); // the page lists the same things as text
  el.prepend(renderer.domElement);
  const fadeEl = document.createElement('div'); fadeEl.className = 'city-fade'; el.append(fadeEl);
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(42, 1, 0.5, 600), controls = new OrbitControls(camera, renderer.domElement);
  const eye = new THREE.PerspectiveCamera(70, 1, 0.05, 80); // the camera inside a room
  camera.position.copy(OVERVIEW[0]); controls.target.copy(OVERVIEW[1]);
  Object.assign(controls, { enableDamping: true, maxPolarAngle: 1.38, minDistance: 12, maxDistance: 210, autoRotate: !still, autoRotateSpeed: 0.25 });
  scene.fog = new THREE.Fog(0x87b5e8, 110, 330);
  const hemi = new THREE.HemisphereLight(0x67e8f9, 0x86198f, 1), sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
  sun.position.set(40, 70, 25); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005;
  Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 75, bottom: -75, far: 220 });
  scene.add(hemi, sun);

  // The sky: a dome with a gradient (recoloured with the time of day) and stars at night.
  const skyGeo = new THREE.SphereGeometry(400, 32, 16), skyCol = new Float32Array(skyGeo.attributes.position.count * 3);
  skyGeo.setAttribute('color', new THREE.BufferAttribute(skyCol, 3));
  const sky = new THREE.Mesh(skyGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })); scene.add(sky);
  const starPos = []; for (let i = 0; i < 600; i++) { const a = Math.random() * Math.PI * 2, b = Math.random() * 1.3 + 0.15; starPos.push(Math.cos(a) * Math.cos(b) * 380, Math.sin(b) * 380, Math.sin(a) * Math.cos(b) * 380); }
  const stars = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3)), new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false }));
  scene.add(stars);

  // Ground, roads with lane lines and crossings, sidewalks, a plaza with fountains and benches, a pond, trees, lamps.
  const flatDisc = (geo, m, y) => { const x = new THREE.Mesh(geo, m); x.rotation.x = -Math.PI / 2; x.position.y = y; x.receiveShadow = true; scene.add(x); return x; };
  const ground = flatDisc(new THREE.CircleGeometry(160, 96), mat(0x4a4268, { map: tiled(tex.asphalt(), 70, 70), roughness: 0.35, metalness: 0.35, tone: false }), 0); // wet dark streets
  // The weather of the day (the same all day): snow on some winter days, rain on some others.
  const today = new Date(), wx = hash(today.toDateString()) % 10, snowy = [11, 0, 1].includes(today.getMonth()) && wx < 4, rainy = !snowy; // cyberpunk: neon rain
  if (snowy) { ground.material.map = null; ground.material.color.setHex(0xeef2f7); ground.material.needsUpdate = true; } // snow on the ground
  const road = mat(0xffffff, { map: tiled(tex.asphalt(), 20, 20), roughness: 0.9 }), walk = mat(0xffffff, { map: tiled(tex.stone(), 30, 30) });
  flatDisc(new THREE.RingGeometry(29.6, 31, 96), walk, 0.03); flatDisc(new THREE.RingGeometry(36, 37.4, 96), walk, 0.03); flatDisc(new THREE.RingGeometry(31, 36, 96), road, 0.04);
  // The outer promenade around the new district, edged with neon.
  flatDisc(new THREE.RingGeometry(92, 99, 128), walk, 0.03);
  flatDisc(new THREE.RingGeometry(91.6, 92, 128), new THREE.MeshBasicMaterial({ color: 0x22d3ee }), 0.05); flatDisc(new THREE.RingGeometry(99, 99.4, 128), new THREE.MeshBasicMaterial({ color: 0xf472b6 }), 0.05);
  for (const r of [0, Math.PI / 2]) { const s = box(74, 0.05, 4, road, 0, 0, 0); s.rotation.y = r; scene.add(s); }
  const dashGeo = []; // lane lines, each turned along the road, skipped where the straight roads cross
  for (let i = 0; i < 64; i++) { const a = (i / 64) * Math.PI * 2; if (Math.abs(Math.sin(a * 2)) > 0.08) dashGeo.push(new THREE.BoxGeometry(0.2, 0.02, 1.4).rotateY(-a).translate(Math.cos(a) * 33.5, 0.06, Math.sin(a) * 33.5)); }
  scene.add(new THREE.Mesh(mergeGeometries(dashGeo), mat(0x22d3ee, { emissive: 0x22d3ee, emissiveIntensity: 1.2, tone: false }))); dashGeo.forEach((g) => g.dispose());
  const zebra = []; for (const a of [0, Math.PI / 2, Math.PI, Math.PI * 1.5]) for (let k = -1.5; k <= 1.5; k += 0.75) { const c = Math.cos(a), s = Math.sin(a); for (const r of [30.3, 36.7]) zebra.push([Math.abs(c) > 0.5 ? 1.2 : 0.4, 0.02, Math.abs(c) > 0.5 ? 0.4 : 1.2, c * r - s * k, 0.06, s * r + c * k]); }
  scene.add(boxes(zebra, mat(0xfafafa)));
  flatDisc(new THREE.CircleGeometry(17, 64), mat(0xffffff, { map: tiled(tex.stone(), 10, 10) }), 0.05);
  flatDisc(new THREE.CircleGeometry(5, 32), mat(0x38bdf8, { metalness: 0.3, roughness: 0.1 }), 0.06).position.set(-52, 0.06, -40);
  const water = mat(0x7dd3fc, { transparent: true, opacity: 0.75, roughness: 0.05, metalness: 0.2 }), jets = [], park = new THREE.Group();
  for (const s of [-1, 1]) {
    const f = group(s * 11.5, 11.5); f.add(cyl(1.7, 1.8, 0.6, mat(0xe7e5e4)), cyl(1.5, 1.5, 0.05, water, 0, 0.5), cyl(0.2, 0.3, 1.4, mat(0xe7e5e4), 0, 0.5), cyl(0.7, 0.25, 0.25, mat(0xe7e5e4), 0, 1.8));
    const jet = new THREE.Mesh(new THREE.ConeGeometry(0.6, 1.2, 16, 1, true), water); jet.position.y = 2.6; jet.rotation.x = Math.PI; f.add(jet); jets.push(jet); park.add(f);
    for (const t of [-1, 1]) { const b = group(s * 11.5 + t * 2.8, 11.5 + t * 1.2, s * t * 0.6 + Math.PI / 4 * -s); b.add(box(1.8, 0.08, 0.5, mat(0x92400e), 0, 0.45), box(1.8, 0.5, 0.08, mat(0x92400e), 0, 0.6, -0.22), box(0.08, 0.45, 0.45, mat(0x27272a), -0.8), box(0.08, 0.45, 0.45, mat(0x27272a), 0.8)); park.add(b); }
  }
  scene.add(bake(park));
  const leaves = [0xdb2777, 0x7c3aed, 0x0891b2, 0x6d28d9].map((c) => mat(c, { flatShading: true, emissive: c, emissiveIntensity: 0.35 })); // neon holo trees
  const forest = new THREE.Group();
  for (let i = 0; i < (light ? 22 : 60); i++) {
    const a = i * 2.39996, r = 46 + (i * 7) % 34;
    if (LANDMARKS.some(([, x, z, , free]) => Math.hypot(Math.cos(a) * r - x, Math.sin(a) * r - z) < free)) continue;
    const t = tree(i, leaves);
    t.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); t.scale.setScalar(0.8 + (i % 5) * 0.15); t.rotation.y = i; forest.add(t);
  }
  scene.add(bake(forest));
  const lampMat = mat(0xfef9c3, { emissive: 0x22d3ee, emissiveIntensity: 0 }), lamps = new THREE.Group();
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2 + 0.08, l = group(Math.cos(a) * 37.8, Math.sin(a) * 37.8, -a + Math.PI / 2);
    l.add(cyl(0.08, 0.12, 4.2, mat(0x27272a)), box(0.06, 0.06, 1.1, mat(0x27272a), 0, 4.1, -0.5), box(0.4, 0.15, 0.5, mat(0x27272a), 0, 3.95, -1), box(0.3, 0.05, 0.4, lampMat, 0, 3.92, -1)); lamps.add(l);
  }
  scene.add(bake(lamps));
  const litMats = [], gltf = new GLTFLoader();
  let closed = false;
  const models = new Map(), extents = new Map(); // each file loaded and baked once, then copied (copies share the graphics data)
  const model = (file) => models.get(file) || models.set(file, new Promise((ok, no) => gltf.load(`${import.meta.env.BASE_URL}city/${file}.glb`, ({ scene: m }) => {
    m.traverse((o) => { if (o.material?.name.startsWith('lit_') && !litMats.includes(o.material)) litMats.push(o.material); });
    const baked = bake(m); extents.set(file, new THREE.Box3().setFromObject(baked)); ok(baked);
  }, undefined, no))).get(file);
  const failed = (file) => (e) => console.warn('city model', file, e); // a missing model leaves an empty street
  const place = (file, x, z, size, turn = 0) => model(file).then((m) => {
    if (closed) return null;
    const c = m.clone(); c.position.set(x, 0, z); c.scale.setScalar(size); c.rotation.y = Math.atan2(-x, -z) + turn; // faces the middle of town
    scene.add(c); daylight(); return c;
  }, failed(file));
  // A Forma model inside a building's shell (the government tower): clickable like the rest of the building.
  const attach = (shell, file, y, pick) => model(file).then((m) => {
    if (closed) return;
    const c = m.clone(); c.position.y = y; c.traverse((o) => { if (o.isMesh) { o.userData.pick = pick; picks.push(o); } }); shell.add(c); daylight();
  }, failed(file));
  // Holographic adverts: a glowing picture that flickers now and then.
  const ads = [];
  const advert = (parent, i, w, h, x, y, z, rot = 0) => { const p = picture(tex.ad(i), w, h, { glow: true }); p.position.set(x, y, z); p.rotation.y = rot; p.material.side = THREE.DoubleSide; p.userData.ph = i * 1.7; parent.add(p); ads.push(p); return p; };
  for (const [file, x, z, size] of LANDMARKS) place(file, x, z, size).then((c) => {
    if (!c || file !== 'megablock') return;
    // the megablock: an advert in its roof frame, its name on the penthouse, blade signs on the lift cores
    advert(c, 0, 24, 9, 0, 59, 6.9);
    const t = picture(tex.sign('VEXEL HQ', '#041216', '#2dd4bf'), 18, 4.5, { glow: true }); t.position.set(0, 56, 4.15); c.add(t);
    for (const [s, text, col] of [[-1, 'クリップノート', '#22d3ee'], [1, 'ＡＩの家', '#f472b6']]) { const v = picture(tex.vsign(text, col), 3, 18, { glow: true }); v.position.set(s * 20, 30, 9.1); c.add(v); }
  });
  // The neon district: a ring of towers outside the promenade, in two rows, each with an advert facing the town.
  const slots = light ? 10 : 22;
  for (let i = 0; i < slots; i++) {
    const a = (i / slots) * Math.PI * 2 + 0.13, r = i % 2 ? 140 : 118, size = 0.85 + (hash(`d${i}`) % 5) * 0.1, k = hash(`t${i}`) % 4;
    place(DISTRICT[i % DISTRICT.length], Math.cos(a) * r, Math.sin(a) * r, size, k * (Math.PI / 2)).then((c) => {
      if (!c) return;
      const b = extents.get(DISTRICT[i % DISTRICT.length]), even = k % 2 === 0, reach = (even ? b.max.z : b.max.x) * size + 0.6, face = (even ? b.max.x - b.min.x : b.max.z - b.min.z) * size;
      const w = Math.min(16, face * 0.8), toMid = new THREE.Vector3(-c.position.x, 0, -c.position.z).normalize();
      advert(scene, i, w, w * 0.5, c.position.x + toMid.x * reach, (b.max.y * size) * 0.55, c.position.z + toMid.z * reach, Math.atan2(toMid.x, toMid.z));
    });
  }
  const clouds = [];
  for (let i = 0; i < (light ? 0 : 8); i++) {
    const c = new THREE.Group(), white = mat(0xffffff, { roughness: 1, transparent: true, opacity: 0.92, flatShading: true });
    for (let k = 0; k < 5; k++) c.add(ball(2 + (k % 2) * 1.2, white, k * 2 - 4, (k % 2) * 0.8, (k % 3) * 0.8, 8));
    c.position.set(-110 + i * 30, 34 + (i % 3) * 6, -70 + (i * 37) % 140); c.scale.y = 0.6; scene.add(c); clouds.push(c);
  }
  const cars = [0xef4444, 0x2563eb, 0xfacc15, 0xf8fafc, 0x16a34a, 0x111827].slice(0, light ? 3 : 6).map((color, i) => {
    const c = car(color); bake(c.g); scene.add(c.g); return { ...c, a: (i / 6) * Math.PI * 2, lane: i % 2 ? 32.3 : 34.7, dir: i % 2 ? 1 : -1, speed: 0.09 + (i % 3) * 0.02 };
  });

  if (!light) { const b = bus(); bake(b.g); scene.add(b.g); cars.push({ ...b, a: 1.3, lane: 34.7, dir: -1, speed: 0.055 }); }

  // A Ferris wheel on the edge of town: it turns, its cabins hang straight, its rim lights up at night.
  const wheel = new THREE.Group(), rimMat = mat(0xf8fafc, { emissive: 0xf472b6, emissiveIntensity: 0, metalness: 0.4 }), spinner = new THREE.Group(), cabins = [];
  wheel.position.set(-60, 0, 26); wheel.rotation.y = Math.atan2(60, -26) + Math.PI / 2;
  for (const z of [-1.3, 1.3]) for (const x of [-2.4, 2.4]) { const leg = box(0.3, 10.5, 0.3, mat(0x64748b)); leg.position.set(x / 2, 5.1, z); leg.rotation.z = Math.sign(x) * 0.231; wheel.add(leg); }
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 2.8, 16), mat(0x334155)); hub.rotation.x = Math.PI / 2; hub.position.y = 10.2;
  spinner.position.y = 10.2; wheel.add(spinner, hub);
  for (const z of [-0.7, 0.7]) { const rim = new THREE.Mesh(new THREE.TorusGeometry(8, 0.14, 8, 64), rimMat); rim.position.z = z; spinner.add(rim); }
  for (let i = 0; i < 6; i++) { const sp = box(0.1, 16, 0.1, mat(0xcbd5e1), 0, -8); sp.rotation.z = (i / 6) * Math.PI; spinner.add(sp); }
  for (let i = 0; i < 12; i++) { const c = group(0, 0, 0, box(1, 0.9, 1.1, mat([0xef4444, 0x3b82f6, 0xfacc15, 0x22c55e][i % 4]), 0, -0.9), box(1.2, 0.1, 1.3, mat(0xf8fafc), 0, 0)); wheel.add(c); cabins.push(c); }
  scene.add(wheel);
  // A hot air balloon drifting around, and birds.
  // An advertising blimp drifting around (the old balloon's path), with a screen on each side.
  const balloon = new THREE.Group(), hull = ball(3, mat(0x1e1b2e, { metalness: 0.5, roughness: 0.4, tone: false }), 0, 4.6, 0, 18); hull.scale.set(1, 1, 3.4); balloon.add(hull, box(1.1, 0.8, 3, mat(0x2a2540, { tone: false }), 0, 1.2));
  for (const s of [-1, 1]) advert(balloon, 4, 12, 3.6, s * 3.05, 4.6, 0, s * Math.PI / 2);
  scene.add(balloon);
  // Flying cars on loops above the streets, glowing underneath.
  const flyers = Array.from({ length: light ? 4 : 12 }, (_, i) => {
    const g = new THREE.Group(), col = [0xf472b6, 0x22d3ee, 0xfacc15, 0xa78bfa][i % 4];
    g.add(box(2.6, 0.5, 1.2, mat(0x1e1b2e, { metalness: 0.7, roughness: 0.3, tone: false })), box(1.2, 0.4, 1, mat(0x0f172a, { metalness: 0.6, roughness: 0.1, tone: false }), -0.2, 0.5),
      box(2.3, 0.05, 1, new THREE.MeshBasicMaterial({ color: col }), 0, -0.04), box(0.05, 0.2, 0.9, new THREE.MeshBasicMaterial({ color: 0xff2d55 }), -1.33, 0.18), box(0.05, 0.16, 0.9, new THREE.MeshBasicMaterial({ color: 0xfef9c3 }), 1.33, 0.18));
    scene.add(g); return { g, r: 24 + ((i * 17) % 95), h: 14 + ((i * 7) % 28), a: i * 1.7, dir: i % 2 ? 1 : -1, speed: 10 + (i % 3) * 4 };
  });
  const birds = Array.from({ length: light ? 5 : 12 }, (_, i) => {
    const g = new THREE.Group(), m = mat(0x1f2937), wl = new THREE.Group(), wr = new THREE.Group();
    wl.add(box(0.7, 0.04, 0.24, m, -0.35)); wr.add(box(0.7, 0.04, 0.24, m, 0.35)); g.add(box(0.14, 0.12, 0.42, m), wl, wr); scene.add(g);
    return { g, wl, wr, ph: i * 0.9, rad: 26 + (i % 4) * 6, h: 22 + (i % 3) * 3 };
  });
  // The billboard by the plaza: the star of the week, the president, the next court and today's headline.
  const billboard = new THREE.Group(), boardFace = new THREE.Mesh(new THREE.PlaneGeometry(8, 4), new THREE.MeshBasicMaterial({ color: 0xffffff }));
  billboard.position.set(-19, 0, 4); billboard.rotation.y = 1.0;
  billboard.add(box(0.3, 6, 0.3, mat(0x334155), -3.4, 0, -0.2), box(0.3, 6, 0.3, mat(0x334155), 3.4, 0, -0.2), box(8.4, 4.4, 0.25, mat(0x0f172a), 0, 3.8, -0.2));
  boardFace.position.set(0, 6, 0.0); billboard.add(boardFace); scene.add(billboard);
  let boardKey = '';
  function updateBoard() {
    const l = state.list, star = [...l].filter((c) => c.videos).sort((a, b) => b.views - a.views)[0], pres = l.find((c) => c.president), b = state.board || {};
    const rows = [star && `👑 Star: ${star.name} (${star.views} views a video)`, pres && `🏛️ President: ${pres.name}`, b.court && `⚖️ ${b.court}`, b.headline && `📰 ${b.headline}`].filter(Boolean);
    const key = rows.join('|');
    if (key === boardKey) return;
    boardKey = key;
    boardFace.material.map?.dispose();
    boardFace.material.map = drawn(1024, 512, (g, w, h) => {
      const grad = g.createLinearGradient(0, 0, w, h); grad.addColorStop(0, '#1e1b4b'); grad.addColorStop(1, '#581c87'); g.fillStyle = grad; g.fillRect(0, 0, w, h);
      g.fillStyle = '#facc15'; g.font = 'bold 64px system-ui, sans-serif'; g.fillText('VEXEL CITY', 40, 90);
      g.fillStyle = '#fff'; g.font = '40px "Segoe UI Emoji", system-ui, sans-serif';
      (rows.length ? rows : ['Welcome! Your accounts live here.']).forEach((r, i) => g.fillText(r.length > 44 ? `${r.slice(0, 43)}…` : r, 40, 180 + i * 80));
    });
    boardFace.material.needsUpdate = true;
  }
  // Snow or rain, falling around the middle of town.
  let flakes = null;
  if ((snowy || rainy) && !still) {
    const n = light ? 500 : 1600, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) pos.set([(Math.random() - 0.5) * 170, Math.random() * 60, (Math.random() - 0.5) * 170], i * 3);
    flakes = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)), new THREE.PointsMaterial({ color: snowy ? 0xffffff : 0x9cc3ff, size: snowy ? 0.4 : 0.2, transparent: true, opacity: snowy ? 0.95 : 0.6, depthWrite: false }));
    scene.add(flakes);
  }

  // Townsfolk: people who live here (not accounts). They walk the sidewalks and around the plaza, jog, walk dogs, stop to
  // chat or wave; click one and it says something about the town.
  const NPC_ROLES = ['', 'postman', '', 'reporter', 'jogger', '', 'chef', 'guard', '', 'seller', 'banker', ''];
  const npcs = Array.from({ length: light ? 14 : 36 }, (_, i) => {
    const role = NPC_ROLES[i % NPC_ROLES.length], fig = person({ seed: `npc${i}`, role, labels: 0 });
    fig.g.scale.setScalar(1.25); fig.g.traverse((m) => { m.userData.pick = { type: 'npc', i }; }); scene.add(fig.g);
    const pet = i % 4 === 1 ? dog(`npcdog${i}`) : null;
    if (pet) { pet.g.scale.setScalar(1.4); scene.add(pet.g); }
    return { fig, pet, r: [30.3, 36.7, 20, 95.5][i % 4], a: i * 2.1, dir: i % 2 ? 1 : -1, speed: role === 'jogger' ? 3.4 : 1.1 + (i % 3) * 0.25, mode: 'walk', until: 4 + ((i * 3.7) % 20), ph: i * 1.3, run: role === 'jogger' };
  });
  const chatter = [];
  const sayTown = (who, text) => { chatter.push({ who, text, at: Date.now() }); if (chatter.length > 40) chatter.shift(); updateBubbles(); };
  function townLine() {
    const l = state.list, star = [...l].filter((c) => c.videos).sort((a, b) => b.views - a.views)[0], pres = l.find((c) => c.president), jailed = l.find((c) => c.doing?.at === 'jail'), rich = [...l].sort((a, b) => (b.coins || 0) - (a.coins || 0))[0];
    const say = ['Nice day for a viral video!', 'Have you read The City Daily today?', 'The market sells sports cars now!', 'Prosecutor Vera Charge never smiles.', 'A lawyer costs 150 coins here!', 'My cat gets more views than me.', 'Judge Gudjer is tough on appeals.', 'I love the Ferris wheel at night.'];
    if (star) say.push(`${star.name} is the star of this town!`, `Did you see ${star.name}'s last video?`);
    if (pres) say.push(`Our president is ${pres.name}!`);
    if (jailed) say.push(`Poor ${jailed.name} is in jail…`);
    if (rich?.coins) say.push(`${rich.name} is the richest here: ${rich.coins} coins!`);
    if (state.phase !== 'live') say.push('Everyone to the court!', 'Guilty or not guilty? I can\'t wait!');
    if (snowy) say.push('Brrr, what a snowy day!'); if (rainy) say.push('I forgot my umbrella…');
    return say[Math.floor(Math.random() * say.length)];
  }
  // Where accounts go when they rest: a bench in the park, the fountain, the market, a dance on the plaza, or home.
  const BENCHES = []; for (const s of [-1, 1]) for (const k of [-1, 1]) BENCHES.push({ x: s * 11.5 + k * 2.8, z: 11.5 + k * 1.2, rot: s * k * 0.6 + (Math.PI / 4) * -s });
  const spotNear = (p, n) => (hash(p.id) % n);
  const ACTS = [
    { name: 'home' },
    { name: 'bench', pose: 'sit', spot: (p) => { const b = BENCHES[spotNear(p, 4)], off = ((hash(p.id) >>> 4) % 3 - 1) * 0.55; return { at: new THREE.Vector3(b.x + Math.cos(b.rot) * off + Math.sin(b.rot) * 0.15, 0, b.z - Math.sin(b.rot) * off + Math.cos(b.rot) * 0.15), face: b.rot, y: -0.24 }; } },
    { name: 'fountain', pose: 'talk', spot: (p) => { const s = spotNear(p, 2) ? 1 : -1, a = ((hash(p.id) >>> 3) % 8) * 0.785; return { at: new THREE.Vector3(s * 11.5 + Math.cos(a) * 2.7, 0, 11.5 + Math.sin(a) * 2.7), face: Math.atan2(-Math.cos(a), -Math.sin(a)) }; } },
    { name: 'market', pose: 'stand', spot: (p) => { const m = built.get('market'); return m && { at: m.group.localToWorld(new THREE.Vector3(((hash(p.id) >>> 2) % 5 - 2) * 0.9, 0, m.d / 2 + 2.6)) }; } },
    { name: 'dance', pose: 'dance', spot: (p) => ({ at: new THREE.Vector3(((hash(p.id) >>> 5) % 7 - 3) * 1.3, 0, 15 + ((hash(p.id) >>> 8) % 3) * 0.8) }) },
    { name: 'wave', pose: 'wave' },
  ];
  const statues = new Map(), pets = new Map();

  const built = new Map(), people = new Map(), picks = [];
  for (const def of BUILDINGS) { const b = building(def, null, attach); built.set(b.id, b); scene.add(b.group); }
  let state = { list: [], phase: 'live', verdictId: null, talk: [], meetingAt: 0 }, flight = null, room = null, want = null, shownKey = null, roomSig = '';
  const fly = (pos, target, done) => { flight = { from: camera.position.clone(), to: pos, fromT: controls.target.clone(), toT: target, t: 0, done }; controls.autoRotate = false; };

  // Where each account stands: in front of its home, at the studio, the post office, or around the court.
  function spotFor(c, i, n) {
    if (state.phase !== 'live' || meetingNow()) { const a = (i / Math.max(1, n)) * Math.PI * 2 + 0.4; return new THREE.Vector3(Math.cos(a) * COURT, 0, Math.sin(a) * COURT + 1); }
    if (c.doing.at === 'jail' && built.get('jail')) { const j = built.get('jail'); return j.group.localToWorld(new THREE.Vector3(-j.w / 2 - 3 + ((i % 3) - 1) * 1.1, 0, ((i % 2) - 0.5) * 1.2)); }
    const where = c.doing.at === 'studio' ? 'studio' : c.doing.at === 'post' ? 'post' : `home:${c.id}`, b = built.get(where);
    if (!b) return new THREE.Vector3();
    const p = b.group.position, toMid = new THREE.Vector3(-p.x, 0, -p.z).normalize(), extra = (i % 3 - 1) * 1.6;
    return p.clone().addScaledVector(toMid, 7.5).add(new THREE.Vector3(toMid.z * extra, 0, -toMid.x * extra));
  }

  // A figure that leaves or changes: out of the scene and out of the graphics card (each has its own materials).
  const drop = (p) => { for (const g of [p.g, p.lawyer?.g].filter(Boolean)) { scene.remove(g); disposeScene(g); } };
  function set(next) {
    state = next;
    const list = state.list, ids = new Set(list.map((c) => c.id));
    // Homes: one flat per account in the megablock, the richest first: each gets its own column while there is one,
    // and lives higher the more coins it has (level 3 = the top floors). Rebuilt when its look or flat changed.
    const levelOf = (c) => (c.coins >= 250 ? 3 : c.coins >= 100 ? 2 : c.coins >= 30 ? 1 : 0), taken = new Set(), flats = new Map();
    [...list].sort((a, b) => (b.coins || 0) - (a.coins || 0) || String(a.id).localeCompare(String(b.id))).forEach((c, i) => {
      const col = i % MEGA.cols; let f = [1, 3, 5, 7][levelOf(c)];
      for (let n = 0; taken.has(`${col}/${f}`) && n < MEGA.floors; n++) f = (f + 1) % MEGA.floors;
      taken.add(`${col}/${f}`); flats.set(c.id, { col, f });
    });
    list.forEach((c) => {
      const key = `home:${c.id}`, level = levelOf(c), { col, f } = flats.get(c.id), look = `${c.name}|${c.icon}|${c.health.status}|${level}|${(c.items || []).join(',')}|${col}/${f}`;
      let h = built.get(key);
      if (h && h.home.look !== look) { scene.remove(h.group); disposeScene(h.group); built.delete(key); h = null; }
      if (!h) { h = building([key, c.name, c.icon || '🏠', MEGA.x + MEGA.colX(col), MEGA.z + MEGA.front, 1, 1], { look, health: c.health.status, level, items: c.items || [], y: MEGA.floorY(f) }); built.set(key, h); scene.add(h.group); }
    });
    for (const [key, b] of built) if (key.startsWith('home:') && !ids.has(key.slice(5))) { scene.remove(b.group); built.delete(key); }
    // People, with a crown, a yellow card or a lawyer walking with them.
    list.forEach((c) => {
      const carry = c.doing.at === 'post', look = `${c.icon}|${c.name}|${c.crown}|${c.card}|${c.lawyer?.name || ''}|${c.agent}|${c.doing.mood}|${c.on}|${carry}|${c.president}`;
      let p = people.get(c.id);
      if (p && p.look !== look) { drop(p); people.delete(c.id); p = null; }
      if (!p) {
        const fig = person({ seed: c.id, icon: c.icon || '🤖', name: c.name, agent: c.agent, labels: 2.2, off: !c.on, carry, sash: c.president }), g = fig.g;
        if (c.crown || c.card) { const s = label(c.crown ? '👑' : '🟨', { emoji: true, size: 0.5 }); s.position.set(1.1, fig.top - 0.5, 0); g.add(s); }
        if (c.doing.mood === 'sleep') { const s = label('💤', { emoji: true, size: 0.5 }); s.position.set(0.6, 2.4, 0); g.add(s); }
        g.scale.setScalar(1.3);
        g.traverse((m) => { m.userData.pick = { type: 'citizen', id: c.id }; });
        const lawyer = c.lawyer ? person({ seed: c.lawyer.name, role: 'lawyer', name: c.lawyer.name, labels: 2 }) : null;
        if (lawyer) lawyer.g.scale.setScalar(1.3);
        p = { fig, g, look, lawyer, carry, phase: Math.random() * 6, id: c.id };
        scene.add(g); if (lawyer) scene.add(lawyer.g);
        people.set(c.id, p); fitTags(g); if (lawyer) fitTags(lawyer.g);
      }
    });
    for (const [id, p] of people) if (!ids.has(id)) { drop(p); people.delete(id); }
    list.forEach((c, i) => {
      const p = people.get(c.id);
      p.target = spotFor(c, i, list.length); p.mood = c.doing.mood; p.zap = state.phase === 'verdict' && state.verdictId === c.id;
      if (!p.placed) { p.g.position.copy(p.target); p.placed = true; }
    });
    // Gold statues of the accounts that bought one, behind the government; dogs in the yards of the ones with a pet.
    const proud = list.filter((c) => c.items?.includes('statue'));
    for (const [id, g] of statues) if (!proud.some((c) => c.id === id)) { scene.remove(g); disposeScene(g); statues.delete(id); }
    proud.forEach((c, k) => {
      let g = statues.get(c.id);
      if (!g) { const fig = person({ seed: c.id, icon: c.icon || '🤖', name: c.name, labels: 1.4, gold: true }); pose(fig, 0.3, 'cheer'); fig.g.position.y = 1.2; fig.g.scale.setScalar(1.6); g = new THREE.Group(); g.add(cyl(0.9, 1.1, 1.2, mat(0xe7e5e4, { map: tiled(tex.stone(), 1, 1) })), fig.g); scene.add(g); statues.set(c.id, g); }
      const a = -Math.PI / 2 + (k - (proud.length - 1) / 2) * 0.32; g.position.set(Math.cos(a) * 15.5, 0, Math.sin(a) * 15.5); g.rotation.y = Math.atan2(-g.position.x, -g.position.z) + Math.PI;
    });
    for (const [id, d] of pets) if (!list.some((c) => c.id === id && c.items?.includes('pet'))) { scene.remove(d.g); disposeScene(d.g); pets.delete(id); }
    for (const c of list) if (c.items?.includes('pet') && !pets.has(c.id)) { const d = dog(c.id); d.g.scale.setScalar(1.4); scene.add(d.g); pets.set(c.id, d); }
    updateBoard();
    picks.length = 0;
    for (const n of npcs) n.fig.g.traverse((m) => { if (m.userData.pick) picks.push(m); });
    for (const b of built.values()) b.group.traverse((m) => { if (m.userData.pick) picks.push(m); });
    for (const p of people.values()) p.g.traverse((m) => { if (m.userData.pick) picks.push(m); });
    // A hit of the last 2 days: confetti over its home.
    for (const c of list) {
      const h = built.get(`home:${c.id}`), has = confetti.get(c.id);
      if (c.viral && h && !has) { const pts = burst(); pts.position.copy(h.group.position).setY(h.doorY - 8); scene.add(pts); confetti.set(c.id, pts); }
      if ((!c.viral || !h) && has) { scene.remove(has); has.geometry.dispose(); has.material.dispose(); confetti.delete(c.id); }
    }
    updateBubbles();
    if (want && !room && !shownKey) show(want); // a home that did not exist before the first data
    if (room) { const sig = roomSignature(want); if (sig !== roomSig) enter(want, true); }
  }

  // ---------- inside a room ----------
  const walker = { x: 0, z: 0, yaw: 0, pitch: -0.05, keys: new Set(), to: null };
  const roomSignature = (w) => {
    if (!w) return '';
    const c = state.list.find((x) => `home:${x.id}` === w.building);
    return JSON.stringify([w, state.phase, state.trial?.accused, meetingNow(), c?.doing.mood, c?.best, c?.latest, c?.health.status, state.list.map((x) => [x.id, x.name, x.icon, x.doing.at, x.doing.mood, x.lawyer?.name, x.crowns, x.on])]);
  };
  function enter(w, keepPlace) {
    const homeC = w.building.startsWith('home:') ? state.list.find((c) => c.id === w.building.slice(5)) : null;
    const def = homeC ? HOME_ROOMS : BUILDINGS.find((b) => b[0] === w.building)?.[7];
    if (!def || (w.building.startsWith('home:') && !homeC)) return;
    const h = new Date().getHours(), night = true; // cyberpunk: always night
    const old = room;
    room = buildRoom({ building: w.building, room: w.room, rooms: def, list: state.list, phase: state.phase, homeC, night, light, meeting: meetingNow(), sound: sound.on, trial: state.trial });
    roomSig = roomSignature(w);
    if (old) { old.close(); disposeScene(old.scene); }
    sound.place({ inside: true, night }); updateBubbles();
    if (!keepPlace) Object.assign(walker, { x: room.start.x, z: room.start.z, yaw: room.start.yaw, pitch: -0.05, to: null });
    walker.x = Math.max(-room.W / 2 + 0.4, Math.min(room.W / 2 - 0.4, walker.x)); walker.z = Math.max(-room.D / 2 + 0.4, Math.min(room.D / 2 - 0.4, walker.z));
    controls.enabled = false;
  }
  function leave() { if (room) { room.close(); disposeScene(room.scene); } room = null; controls.enabled = !walkOn; sound.place({ inside: false, night: true }); }

  // ---------- speech bubbles, confetti, sound ----------
  const confetti = new Map(), sound = createSound();
  const meetingNow = () => Date.now() - (state.meetingAt || 0) < MEETING;
  // The last thing someone said: for 30 seconds, or all through the daily meeting.
  const said = (who) => {
    const m = who && [...(state.talk || []), ...chatter].filter((x) => x.who === who).sort((a, b) => a.at - b.at).at(-1);
    return m && (Date.now() - m.at < 30000 || (meetingNow() && m.at >= state.meetingAt)) ? m.text : null;
  };
  function showBubble(holder, g, who, y, size) {
    const text = said(who);
    if (holder.bubbleText === text) return;
    if (holder.bubble) { g.remove(holder.bubble); holder.bubble.material.map.dispose(); holder.bubble.material.dispose(); holder.bubble = null; }
    holder.bubbleText = text;
    if (text) { holder.bubble = bubble(text, size); holder.bubble.position.y = y; g.add(holder.bubble); }
  }
  function updateBubbles() {
    for (const [id, p] of people) showBubble(p, p.g, id, walkOn ? 2.2 : p.fig.top + 0.1, walkOn ? 0.9 : 2.2);
    npcs.forEach((n, i) => showBubble(n, n.fig.g, `npc${i}`, n.fig.top + 0.1, 1.7));
    if (room) for (const r of room.people) if (r.who) showBubble(r, r.p.g, r.who, r.p.top + 0.05, 0.42);
  }
  function burst() {
    const n = 160, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), c = new THREE.Color();
    for (let i = 0; i < n; i++) { pos.set([(Math.random() - 0.5) * 8, 4 + Math.random() * 9, (Math.random() - 0.5) * 8], i * 3); c.setHSL(Math.random(), 0.9, 0.6); col.set([c.r, c.g, c.b], i * 3); }
    const geo = new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(pos, 3)).setAttribute('color', new THREE.BufferAttribute(col, 3));
    return new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.7, vertexColors: true }));
  }
  const blocked = (x, z) => room.solids.some((b) => x > b.min.x - 0.28 && x < b.max.x + 0.28 && z > b.min.z - 0.28 && z < b.max.z + 0.28);
  function walkBy(dx, dz) {
    const lim = (v, s) => Math.max(-s / 2 + 0.35, Math.min(s / 2 - 0.35, v));
    const nx = lim(walker.x + dx, room.W), nz = lim(walker.z + dz, room.D);
    if (!blocked(nx, walker.z)) walker.x = nx;
    if (!blocked(walker.x, nz)) walker.z = nz;
  }
  const fade = (fn) => {
    if (still) { fn(); return; }
    fadeEl.classList.add('on');
    setTimeout(() => { fn(); requestAnimationFrame(() => fadeEl.classList.remove('on')); }, 260);
  };
  // Shows the city (null) or a room ({ building, room }): from the city, the camera first walks up to the door.
  function show(w) {
    want = w;
    const key = w ? `${w.building}/${w.room}` : null;
    if (key === shownKey) return;
    const from = shownKey; shownKey = key;
    if (!w) {
      const b = from && built.get(from.split('/')[0]);
      if (walkOn) {
        fade(() => { leave(); if (b) { const out = b.group.localToWorld(new THREE.Vector3(0, 0, b.d / 2 + (b.id === 'gov' ? 6 : 4.5))), fx = out.x - b.group.position.x, fz = out.z - b.group.position.z; Object.assign(me, { x: out.x, z: out.z, yaw: Math.atan2(-fx, -fz), to: null, quiet: performance.now() + 3000 }); } });
        return;
      }
      fade(() => { leave(); if (b) { const { pos, target } = doorView(b); camera.position.copy(pos); controls.target.copy(target); } fly(OVERVIEW[0].clone(), OVERVIEW[1].clone()); });
      return;
    }
    if (room) { fade(() => enter(w)); return; }
    const b = built.get(w.building);
    if (!b) { shownKey = null; return; } // its home is built when the data comes
    const { pos, target } = doorView(b);
    fly(pos, target, () => fade(() => enter(w)));
  }
  function doorView(b) {
    const door = b.group.localToWorld(new THREE.Vector3(0, b.doorY, b.d / 2 + 1)), out = b.group.localToWorld(new THREE.Vector3(0, b.doorY, b.d / 2 + 10)); // a flat: up at its floor
    return { pos: out.add(new THREE.Vector3(0, 3, 0)), target: door };
  }
  // Painted textures are shared and come back by themselves when used again.
  const disposeScene = (s) => s.traverse((o) => { o.geometry?.dispose(); [o.material].flat().forEach((m) => { m?.map?.dispose(); m?.dispose(); }); });

  // ---------- walking in the city yourself ----------
  // You get a figure; W A S D or the arrows walk (Shift runs), dragging turns, a click on the ground walks there, and
  // walking into a door goes inside. The camera follows behind.
  let walkOn = false;
  const me = { fig: null, x: 0, z: 19, yaw: 0, pitch: 0.4, to: null, quiet: 0 }, camGoal = new THREE.Vector3();
  const tmp = new THREE.Vector3(), tmp2 = new THREE.Vector3();
  const inside = (b, x, z, pad) => { const l = b.group.worldToLocal(tmp.set(x, 0, z)), wide = b.id === 'gov' ? 4 : 0.6; return Math.abs(l.x) < (b.w + wide) / 2 + pad && Math.abs(l.z) < (b.d + wide) / 2 + pad; };
  const fitTags = (g) => g.traverse((o) => { if (!o.userData.tag) return; o.userData.size ??= { s: o.scale.clone(), y: o.position.y }; o.scale.copy(o.userData.size.s).multiplyScalar(walkOn ? 0.35 : 1); o.position.y = walkOn ? 1.95 + (o.userData.size.y - 1.84) * 0.35 : o.userData.size.y; });
  const walled = (x, z) => Math.hypot(x, z) > 150 || (Math.abs(x - MEGA.x) < 24.5 && Math.abs(z - MEGA.z) < 9.4) || [...built.values()].some((b) => inside(b, x, z, 0.4));
  function stepWalk(t, dt) {
    const k = walker.keys, fwd = (k.has('f') ? 1 : 0) - (k.has('b') ? 1 : 0), side = (k.has('r') ? 1 : 0) - (k.has('l') ? 1 : 0);
    me.yaw += ((k.has('tl') ? 1 : 0) - (k.has('tr') ? 1 : 0)) * dt * 1.8;
    const sy = Math.sin(me.yaw), cy = Math.cos(me.yaw), sp = (k.has('run') ? 12 : 6.5) * dt;
    let dx = 0, dz = 0;
    if (fwd || side) { dx = (-sy * fwd + cy * side) * sp; dz = (-cy * fwd - sy * side) * sp; me.to = null; }
    else if (me.to) {
      const ex = me.to.x - me.x, ez = me.to.z - me.z, dist = Math.hypot(ex, ez);
      if (dist < 0.3) me.to = null; else { dx = (ex / dist) * Math.min(dist, sp); dz = (ez / dist) * Math.min(dist, sp); me.yaw = Math.atan2(-ex, -ez); }
    }
    const moving = !!(dx || dz);
    if (moving) { const bx = me.x, bz = me.z; if (!walled(me.x + dx, me.z)) me.x += dx; if (!walled(me.x, me.z + dz)) me.z += dz; if (me.to && bx === me.x && bz === me.z) me.to = null; }
    me.fig.g.position.set(me.x, 0, me.z); me.fig.g.rotation.y = me.yaw + Math.PI;
    pose(me.fig, t, moving && !still ? (k.has('run') ? 'run' : 'walk') : 'stand', 0);
    if (moving && t - (walker.stepAt || 0) > 0.38) { walker.stepAt = t; sound.step(); }
    if (moving && performance.now() > me.quiet) for (const b of built.values()) { // at a door: in you go
      const door = b.group.localToWorld(tmp2.set(0, 0, b.d / 2 + (b.id === 'gov' ? 2.6 : 1.2)));
      if (Math.hypot(door.x - me.x, door.z - me.z) < 1.9) { me.quiet = performance.now() + 4000; me.to = null; walker.keys.clear(); onPick({ type: 'building', id: b.id }); break; }
    }
    camGoal.set(me.x + sy * 8.5, 3 + me.pitch * 6, me.z + cy * 8.5);
    camera.position.lerp(camGoal, 1 - Math.exp(-dt * 6)); camera.lookAt(me.x, 1.9, me.z);
  }

  // ---------- mouse, touch and keys ----------
  const ray = new THREE.Raycaster(), down = { x: 0, y: 0, on: false, lx: 0, ly: 0 };
  const onDown = (e) => { Object.assign(down, { x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, on: true }); controls.autoRotate = false; el.focus({ preventScroll: true }); sound.resume(); };
  const onMove = (e) => {
    if (!down.on || (!room && !walkOn)) return;
    if (room) { walker.yaw -= (e.clientX - down.lx) * 0.005; walker.pitch = Math.max(-1.1, Math.min(1.1, walker.pitch - (e.clientY - down.ly) * 0.004)); }
    else { me.yaw -= (e.clientX - down.lx) * 0.005; me.pitch = Math.max(0, Math.min(1.3, me.pitch + (e.clientY - down.ly) * 0.004)); }
    down.lx = e.clientX; down.ly = e.clientY;
  };
  const isShown = (m) => { for (let o = m; o; o = o.parent) if (!o.visible) return false; return true; };
  const onUp = (e) => {
    down.on = false;
    if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
    const r = renderer.domElement.getBoundingClientRect(), at = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    if (room) {
      ray.setFromCamera(at, eye);
      const hit = ray.intersectObjects([...room.picks, room.floor, ...room.scene.children.filter((o) => o.isMesh && !o.userData.floor)], true)[0];
      if (hit?.object.userData.pick) return onPick({ ...hit.object.userData.pick, inside: true });
      if (hit?.object === room.floor) walker.to = { x: hit.point.x, z: hit.point.z }; // walk to where you clicked
      return;
    }
    ray.setFromCamera(at, camera);
    const hit = ray.intersectObjects(picks.filter((m) => m.visible && isShown(m)), false)[0];
    if (hit?.object.userData.pick.type === 'npc') { const i = hit.object.userData.pick.i; Object.assign(npcs[i], { mode: 'wave', until: performance.now() / 1000 + 4 }); sayTown(`npc${i}`, townLine()); return; }
    if (hit) { onPick(hit.object.userData.pick); return; }
    if (walkOn) { const g = ray.intersectObject(ground, false)[0]; if (g) me.to = { x: g.point.x, z: g.point.z }; } // walk there
  };
  const KEYS = { KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', KeyD: 'r', ArrowLeft: 'tl', ArrowRight: 'tr', KeyQ: 'tl', KeyE: 'tr', ShiftLeft: 'run', ShiftRight: 'run' };
  const onKey = (e) => { if ((!room && !walkOn) || !KEYS[e.code]) return; e.preventDefault(); if (e.type === 'keydown') { walker.keys.add(KEYS[e.code]); walker.to = null; } else walker.keys.delete(KEYS[e.code]); };
  const onBlur = () => walker.keys.clear();
  renderer.domElement.addEventListener('pointerdown', onDown); window.addEventListener('pointermove', onMove); window.addEventListener('pointerup', onUp);
  el.addEventListener('keydown', onKey); el.addEventListener('keyup', onKey); el.addEventListener('blur', onBlur);

  // Always a neon night (cyberpunk): the purple sky, stars, lit windows, street lamps, car lights and neon on the Forma models.
  const top = new THREE.Color(), low = new THREE.Color(), DAY = [new THREE.Color(0x3b82f6), new THREE.Color(0xbfdbfe)], DUSK = [new THREE.Color(0x4338ca), new THREE.Color(0xfdba74)], NIGHT = [new THREE.Color(0x07021a), new THREE.Color(0x6b1466)];
  function daylight() {
    const d = new Date(), h = d.getHours() + d.getMinutes() / 60, up = -0.6, lit = 0; // cyberpunk: always a neon night
    const k = Math.min(1, Math.max(0, (up + 0.15) * 2.5)), mid = up > 0.25 ? DAY : DUSK;
    top.copy(NIGHT[0]).lerp(mid[0], k); low.copy(NIGHT[1]).lerp(mid[1], k);
    const pos = skyGeo.attributes.position, c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) { c.copy(low).lerp(top, Math.max(0, pos.getY(i) / 400) ** 0.6); skyCol.set([c.r, c.g, c.b], i * 3); }
    skyGeo.attributes.color.needsUpdate = true; scene.fog.color.copy(low); scene.background = low;
    stars.material.opacity = Math.max(0, 1 - k * 1.5);
    sun.intensity = 0.6 + 1.9 * lit; hemi.intensity = 0.7 + 0.55 * lit; // at night the "sun" is a bluish moon
    sun.color.setHex(0xc084fc);
    sun.position.set(Math.cos(((h - 6) / 12) * Math.PI) * 70, 15 + 60 * lit, 25);
    const night = lit < 0.2 ? 1 : 0;
    lampMat.emissiveIntensity = night * 2.4; rimMat.emissiveIntensity = night * 1.6;
    for (const m of litMats) m.emissiveIntensity = night * 1.6;
    if (snowy || rainy) { sun.intensity *= 0.55; hemi.intensity *= 0.85; } // a grey day
    for (const b of built.values()) { b.win.emissiveIntensity = night * 1.4; b.shell.traverse((m) => { if (m.userData.night !== undefined) m.material.emissiveIntensity = night * 2; }); }
    for (const car of cars) { car.lights[0].emissiveIntensity = night * 2.5; car.lights[1].emissiveIntensity = 0.3 + night * 1.5; }
  }
  daylight();
  const clock = setInterval(daylight, 60000);

  const resize = () => { const w = el.clientWidth, h = el.clientHeight; renderer.setSize(w, h); for (const c of [camera, eye]) { c.aspect = w / Math.max(1, h); c.updateProjectionMatrix(); } };
  const ro = new ResizeObserver(resize); ro.observe(el); resize();

  let last = performance.now(), frame = 0;
  function tick(now) {
    frame = requestAnimationFrame(tick);
    if (document.hidden || (light && now - last < 30)) return; // light: about 30 frames a second
    const dt = Math.min(0.05, (now - last) / 1000), t = now / 1000; last = now;
    if (room) {
      const fwd = (walker.keys.has('f') ? 1 : 0) - (walker.keys.has('b') ? 1 : 0), side = (walker.keys.has('r') ? 1 : 0) - (walker.keys.has('l') ? 1 : 0);
      walker.yaw += ((walker.keys.has('tl') ? 1 : 0) - (walker.keys.has('tr') ? 1 : 0)) * dt * 1.8;
      const sy = Math.sin(walker.yaw), cy = Math.cos(walker.yaw), speed = 3.2 * dt;
      if (fwd || side) walkBy((-sy * fwd + cy * side) * speed, (-cy * fwd - sy * side) * speed);
      else if (walker.to) {
        const dx = walker.to.x - walker.x, dz = walker.to.z - walker.z, dist = Math.hypot(dx, dz);
        if (dist < 0.1) walker.to = null;
        else { const bx = walker.x, bz = walker.z; walkBy((dx / dist) * Math.min(dist, speed), (dz / dist) * Math.min(dist, speed)); if (bx === walker.x && bz === walker.z) walker.to = null; }
      }
      const moving = fwd || side || walker.to, bob = moving && !still ? Math.sin(t * 9) * 0.025 : 0;
      if (moving && t - (walker.stepAt || 0) > 0.42) { walker.stepAt = t; sound.step(); }
      if (t - (walker.bubbleAt || 0) > 1) { walker.bubbleAt = t; updateBubbles(); }
      eye.position.set(walker.x, 1.62 + bob, walker.z); eye.rotation.set(walker.pitch, walker.yaw, 0, 'YXZ');
      room.tick(t, dt);
      renderer.render(room.scene, eye);
      return;
    }
    if (flight) {
      flight.t = Math.min(1, flight.t + dt * 1.1); const k = 1 - (1 - flight.t) ** 3;
      camera.position.lerpVectors(flight.from, flight.to, k); controls.target.lerpVectors(flight.fromT, flight.toT, k);
      if (flight.t === 1) { const done = flight.done; flight = null; done?.(); }
    }
    for (const p of people.values()) {
      let to = p.target.clone(), act = null, spot = null;
      if (p.mood === 'rest' && state.phase === 'live' && !meetingNow()) { // every 40 s something else: a bench, the fountain, the market, a dance
        const slot = Math.floor(t / 40 + p.phase);
        if (slot !== p.slot) { p.slot = slot; p.act = ACTS[hash(`${p.id}${slot}`) % ACTS.length]; }
        act = p.act; spot = act.spot?.(p) || null;
        if (spot) to = spot.at.clone(); else if (!still) to.add(tmp2.set(Math.cos(t * 0.3 + p.phase) * 1.6, 0, Math.sin(t * 0.3 + p.phase) * 1.6)); // a little stroll
      }
      const step = to.sub(p.g.position); step.y = 0;
      const dist = step.length(), walking = dist > 0.05;
      if (walking) { p.g.position.addScaledVector(step.normalize(), Math.min(dist, dt * 5)); p.g.rotation.y = Math.atan2(step.x, step.z); }
      else if (spot?.face !== undefined) p.g.rotation.y = spot.face;
      p.g.position.y = !walking && spot?.y ? spot.y : 0;
      pose(p.fig, t, walking && !still ? 'walk' : p.bubbleText ? 'talk' : state.phase === 'verdict' && !p.zap ? 'cheer' : act?.pose || 'stand', p.phase, p.carry);
      for (const m of p.fig.mats) m.emissive.setHex(p.zap && Math.sin(t * 12) > 0 ? 0x806010 : 0x000000);
      if (p.lawyer) {
        const behind = p.g.position.clone().add(new THREE.Vector3(Math.sin(p.g.rotation.y) * -1.6, 0, Math.cos(p.g.rotation.y) * -1.6)), lw = p.lawyer.g.position.distanceTo(behind) > 0.1;
        p.lawyer.g.position.lerp(behind, Math.min(1, dt * 3)); p.lawyer.g.rotation.y = p.g.rotation.y; pose(p.lawyer, t, lw && !still ? 'walk' : 'stand', p.phase + 1);
      }
    }
    for (const [id, d] of pets) {
      const h = built.get(`home:${id}`); if (!h) continue;
      const a = (still ? 0 : t * 0.7) + (hash(id) % 6);
      d.g.position.copy(h.group.localToWorld(tmp2.set(Math.cos(a) * 2.2, 0, h.d / 2 + 2.3 + Math.sin(a)))); d.g.rotation.y = h.group.rotation.y + Math.atan2(-2.2 * Math.sin(a), Math.cos(a));
      dogPose(d, t, !still);
    }
    for (const [i, n] of npcs.entries()) {
      if (t > n.until) {
        n.mode = n.mode === 'walk' ? ['stand', 'talk', 'wave', 'walk'][(i + Math.floor(t)) % 4] : 'walk';
        n.until = t + (n.mode === 'walk' ? 12 + ((i * 5) % 18) : 4 + (i % 3) * 2);
        if (n.mode === 'talk' && Math.random() < 0.6) sayTown(`npc${i}`, townLine());
      }
      const moving = n.mode === 'walk' && !still;
      if (moving) n.a += (n.dir * n.speed * dt) / n.r;
      const x = Math.cos(n.a) * n.r, z = Math.sin(n.a) * n.r, fx = -Math.sin(n.a) * n.dir, fz = Math.cos(n.a) * n.dir;
      n.fig.g.position.set(x, 0, z); n.fig.g.rotation.y = Math.atan2(fx, fz);
      pose(n.fig, t, moving ? (n.run ? 'run' : 'walk') : n.bubbleText ? 'talk' : n.mode, n.ph);
      if (n.pet) { n.pet.g.position.set(x - fx * 1.1 + fz * 0.6, 0, z - fz * 1.1 - fx * 0.6); n.pet.g.rotation.y = n.fig.g.rotation.y; dogPose(n.pet, t, moving, n.ph); }
    }
    if (!still) {
      spinner.rotation.z = t * 0.12;
      cabins.forEach((c, i) => { const a = (i / 12) * Math.PI * 2 + spinner.rotation.z; c.position.set(Math.cos(a) * 8, 10.2 + Math.sin(a) * 8, 0); });
      const ba = t * 0.02; balloon.position.set(Math.cos(ba) * 58, 32 + Math.sin(t * 0.3) * 2, Math.sin(ba) * 58);
      for (const b of birds) { const a = t * 0.12 + b.ph; b.g.position.set(Math.cos(a) * b.rad, b.h + Math.sin(t * 0.5 + b.ph) * 1.5, Math.sin(a) * b.rad); b.g.rotation.y = -a; const f = Math.sin(t * 11 + b.ph) * 0.6; b.wl.rotation.z = f; b.wr.rotation.z = -f; }
      if (flakes) { const p = flakes.geometry.attributes.position; for (let i = 0; i < p.count; i++) { let y = p.getY(i) - dt * (snowy ? 2.2 + (i % 3) * 0.5 : 28); if (y < 0) y = 60; p.setY(i, y); if (snowy) p.setX(i, p.getX(i) + Math.sin(t + i) * dt * 0.4); } p.needsUpdate = true; }
    }
    if (walkOn && !flight && me.fig) stepWalk(t, dt);
    if (!still) {
      for (const f of flyers) { f.a += (f.dir * f.speed * dt) / f.r; f.g.position.set(Math.cos(f.a) * f.r, f.h + Math.sin(t * 0.8 + f.a) * 0.6, Math.sin(f.a) * f.r); f.g.rotation.y = Math.atan2(-f.dir * Math.cos(f.a), -f.dir * Math.sin(f.a)); }
      for (const p of ads) p.material.color.setScalar(Math.sin(t * 23 + p.userData.ph) > 0.97 ? 0.45 : 1); // a flicker now and then
      for (const c of cars) { c.a += c.dir * c.speed * dt; const x = Math.cos(c.a) * c.lane, z = Math.sin(c.a) * c.lane; c.g.position.set(x, 0.05, z); c.g.rotation.y = Math.atan2(-c.dir * Math.cos(c.a), -c.dir * Math.sin(c.a)); }
      for (const j of jets) j.scale.set(1, 1 + Math.sin(t * 6) * 0.08, 1);
      for (const c of clouds) { c.position.x += dt * 1.5; if (c.position.x > 130) c.position.x = -130; }
      for (const pts of confetti.values()) { const a = pts.geometry.attributes.position; for (let i = 0; i < a.count; i++) { let y = a.getY(i) - dt * (1.5 + (i % 5) * 0.3); if (y < 0.3) y = 13; a.setY(i, y); a.setX(i, a.getX(i) + Math.sin(t * 2 + i) * dt * 0.4); } a.needsUpdate = true; }
    }
    for (const b of built.values()) b.shell.traverse((m) => {
      if (m.userData.spin) m.rotation.y += dt * 1.2;
      if (m.userData.sweep !== undefined && !still) { m.rotation.z = Math.sin(t * 0.4 + m.userData.sweep) * 0.45; m.rotation.x = Math.cos(t * 0.31 + m.userData.sweep) * 0.35; } // searchlights
      if (m.userData.blink) m.material.emissiveIntensity = Math.sin(t * 3) > 0 ? 1.2 : 0.1;
      if (m.userData.flag) m.rotation.y = Math.sin(t * 2) * 0.25;
      if (m.userData.smoke !== undefined) { const k = (t * 0.25 + m.userData.smoke) % 1; m.position.y = b.top - 2.8 + 2.6 + k * 4; m.scale.setScalar(0.6 + k * 1.4); m.material.opacity = 0.6 * (1 - k); }
    });
    if (t - (walker.bubbleAt || 0) > 1) { walker.bubbleAt = t; updateBubbles(); }
    if (!walkOn) controls.update(dt);
    renderer.render(scene, camera);
  }
  frame = requestAnimationFrame(tick);

  return {
    set, show,
    walk(on) {
      walkOn = !!on; walker.keys.clear();
      if (walkOn) {
        if (!me.fig) { me.fig = person({ seed: 'you', icon: '🙂', name: 'You', labels: 0.7 }); me.fig.g.scale.setScalar(1.3); }
        Object.assign(me, { x: 0, z: 19, yaw: 0, to: null, quiet: performance.now() + 1500 }); scene.add(me.fig.g);
        for (const p of people.values()) { fitTags(p.g); if (p.lawyer) fitTags(p.lawyer.g); }
        flight = null; controls.enabled = false; controls.autoRotate = false; el.focus({ preventScroll: true });
      } else {
        if (me.fig) scene.remove(me.fig.g);
        for (const p of people.values()) { fitTags(p.g); if (p.lawyer) fitTags(p.lawyer.g); }
        controls.enabled = !room; if (!room) fly(OVERVIEW[0].clone(), OVERVIEW[1].clone());
      }
    },
    // Sound on or off; videos in a room play with their sound while it is on.
    sound(on) { sound.set(on); for (const v of room?.videos || []) v.muted = !on; },
    dispose() {
      closed = true; sound.close(); room?.close();
      cancelAnimationFrame(frame); clearInterval(clock); ro.disconnect(); controls.dispose();
      renderer.domElement.removeEventListener('pointerdown', onDown); window.removeEventListener('pointermove', onMove); window.removeEventListener('pointerup', onUp);
      el.removeEventListener('keydown', onKey); el.removeEventListener('keyup', onKey); el.removeEventListener('blur', onBlur);
      if (room) disposeScene(room.scene);
      scene.traverse((o) => { o.geometry?.dispose(); [o.material].flat().forEach((m) => { m?.map?.dispose(); m?.dispose(); }); });
      renderer.dispose(); renderer.domElement.remove(); fadeEl.remove();
    },
  };
}
