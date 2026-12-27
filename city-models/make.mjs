// Writes the detailed cyberpunk models as Forma scripts and builds them into public/city/*.glb.
// Run from vidiq-clone/: node city-models/make.mjs   (Forma comes from the forma-3d npm package in ../forma-demo)
// Forma is Z-up and the model's front is -y (it becomes +z, the street side, in the city).
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url)), out = path.join(here, '..', 'public', 'city');
const forma = path.join(here, '..', '..', 'forma-demo', 'node_modules', 'forma-3d', 'bin', 'forma.mjs');
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const P = (list) => `[${list.map((p) => `(${p.map((v) => +v.toFixed(2)).join(', ')})`).join(', ')}]`;
const neon = (name, [r, g, b]) => `mat("${name}", color=(${r}, ${g}, ${b}), emissive=(${r}, ${g}, ${b}))`;
const CYAN = [0.1, 0.9, 1], PINK = [1, 0.15, 0.65], GOLD = [1, 0.72, 0.15], VIOLET = [0.6, 0.25, 1];

// ---------- the megablock: the AI homes. Must match MEGA in src/city3d.js ----------
export const MEGA = { cols: 6, floors: 9, colX: (c) => -15 + 6 * c, floorZ: (f) => 8 + 5 * f, front: -9 };
function megablock() {
  const { cols, floors, colX, floorZ } = MEGA, bays = [], shops = [], slabs = [], rails = [], acs = [], backs = [[], [], []], shopGlow = [];
  for (let f = 0; f < floors; f++) for (let c = 0; c < cols; c++) {
    const x = colX(c), z = floorZ(f);
    bays.push([x, -7, z + 2.5]); slabs.push([x, -9.55, z + 0.55]); rails.push([x, -10.15, z + 1.15]);
    const k = rnd(); if (k < 0.75) backs[k < 0.3 ? 0 : k < 0.6 ? 1 : 2].push([x, -4.95, z + 2.5]);
    if (c < cols - 1 && rnd() < 0.7) acs.push([x + 3, -9.35, z + 1 + rnd() * 2.5]);
  }
  for (let c = 0; c < cols; c++) { shops.push([colX(c), -7.6, 3.2]); shopGlow.push([colX(c), -6.05, 3.2]); }
  const pipes = [0, 2, 4].map((c) => [colX(c) + 3.6, -9.25, 0]);
  return `
shell = box(44, 18, 53, z0=0) | cut(box(5, 4.2, 4), at=${P(bays)}) | cut(box(5, 3, 5.5), at=${P(shops)}) | mat("concrete", color=(0.17, 0.16, 0.21), roughness=0.9)
penthouse = box(32, 12, 6, at=(0, 2, 0), z0=53) | add(box(20, 8, 4, at=(0, 2, 0), z0=59)) | mat("penthouse", color=(0.1, 0.09, 0.15), metallic=0.6, roughness=0.3)
lit_crown = box(44.4, 18.4, 0.4, z0=52.8) | add(box(32.4, 12.4, 0.4, at=(0, 2, 0), z0=58.8)) | add(box(20.4, 8.4, 0.4, at=(0, 2, 0), z0=62.8)) | ${neon('lit_crown', GOLD)}
slabs = box(5.6, 1.3, 0.3, at=${P(slabs)}) | mat("slabs", color=(0.22, 0.21, 0.27), roughness=0.8)
rails = box(5.6, 0.08, 0.9, at=${P(rails)}) | mat("rails", color=(0.35, 0.36, 0.42), metallic=0.8, roughness=0.3)
ac = box(0.9, 0.6, 0.65, at=${P(acs)}) | mat("ac", color=(0.55, 0.56, 0.6), metallic=0.4, roughness=0.6)
pipes = cyl(0.2, 53, segs=8, at=${P(pipes)}, z0=0) | mat("pipes", color=(0.3, 0.27, 0.25), metallic=0.7, roughness=0.5)
lit_win_cyan = box(4.6, 0.1, 3.4, at=${P(backs[0])}) | ${neon('lit_win_cyan', CYAN)}
lit_win_pink = box(4.6, 0.1, 3.4, at=${P(backs[1])}) | ${neon('lit_win_pink', PINK)}
lit_win_gold = box(4.6, 0.1, 3.4, at=${P(backs[2])}) | ${neon('lit_win_gold', GOLD)}
lit_shops = box(4.6, 0.1, 4.6, at=${P(shopGlow)}) | add(box(5.2, 0.3, 0.7, at=${P(shops.map(([x]) => [x, -9.25, 6.6]))})) | ${neon('lit_shops', PINK)}
lifts = box(3, 3, 60, at=[(-23.6, -3, 0), (23.6, -3, 0)], z0=0) | mat("glass", color=(0.3, 0.8, 1), alpha=0.3, roughness=0.05)
lit_cabins = box(2.4, 2.4, 2.4, at=[(-23.6, -3, 18), (23.6, -3, 37)]) | ${neon('lit_cabins', CYAN)}
frame = box(26, 0.6, 11, at=(0, -6.5, 0), z0=53.4) | cut(box(24, 2, 9, at=(0, -6.5, 0), z0=54.4)) | mat("frame", color=(0.2, 0.2, 0.25), metallic=0.8, roughness=0.4)
tanks = cyl(1.5, 3, segs=14, at=[(-19, -5, 0), (19, -5, 0), (-19, 5, 0), (19, 5, 0)], z0=53) | mat("tanks", color=(0.32, 0.28, 0.3), metallic=0.5)
antennas = cyl(0.15, 10, segs=6, at=[(-8, 4, 0), (7, 5, 0), (9, -1, 0)], z0=63) | add(cyl(0.12, 16, segs=6, at=(-5, 0, 0), z0=63)) | add(cone(1.6, 0.15, 0.9, at=[(15, 6, 0), (-15, 6, 0)], z0=59.2)) | mat("antennas", color=(0.45, 0.45, 0.5), metallic=0.8)
pad = cyl(3.6, 0.3, segs=32, at=(5, 2, 0), z0=63) | mat("pad", color=(0.15, 0.15, 0.2))
lit_beacons = sphere(0.5, at=[(-8, 4, 73.5), (7, 5, 73.5), (9, -1, 73.5), (-5, 0, 79.5)]) | add(torus(3.3, 0.12, at=(5, 2, 63.35))) | ${neon('lit_beacons', [1, 0.1, 0.1])}
`;
}

// ---------- the government: a brutalist podium with an art-deco stepped tower ----------
function government() {
  const fins1 = [], fins2 = [];
  for (let i = 0; i <= 6; i++) fins1.push([-4.5 + 1.5 * i, -3.85, 13]);
  for (let i = 0; i <= 4; i++) fins2.push([-3 + 1.5 * i, -2.6, 25]);
  // window stripes: [width, depth, z from, z to, y of the front face, x of the side faces]
  const front = [], side = [];
  for (const [w, d, z0, z1, y, x] of [[10.6, 8.6, 7, 19.5, -3.55, 5.55], [7.6, 6.1, 21, 29.5, -2.3, 4.05], [5.1, 4.1, 31, 37.5, -1.3, 2.8]])
    for (let z = z0; z < z1; z += 1.25) { front.push([w, 0.1, 0.55, 0, y, z]); side.push([0.1, d, 0.55, -x, 1, z], [0.1, d, 0.55, x, 1, z]); }
  const stripes = [...front, ...side].map(([w, d, h, x, y, z]) => `box(${w}, ${d}, ${h}, at=(${x}, ${y}, ${+z.toFixed(2)}))`);
  const ring = (w, d, z, y = 0) => `box(${w + 0.4}, ${d + 0.4}, 0.35, at=(0, ${y}, 0), z0=${z}) | cut(box(${w - 0.6}, ${d - 0.6}, 2, at=(0, ${y}, 0), z0=${z - 1}))`;
  return `
podium = box(16, 14, 6, z0=0) | cut(box(12, 3.2, 5.2, at=(0, -6, 0), z0=0)) | mat("podium", color=(0.22, 0.21, 0.26), roughness=0.9)
pillars = box(1.1, 1.1, 5.2, at=${P([-5.4, -3.6, -1.8, 1.8, 3.6, 5.4].map((x) => [x, -6.3, 2.6]))}) | mat("pillars", color=(0.28, 0.27, 0.32), roughness=0.85)
tower = box(11, 9, 14, at=(0, 1, 0), z0=6) | add(box(8, 6.5, 10, at=(0, 1, 0), z0=20)) | add(box(5.5, 4.5, 8, at=(0, 1, 0), z0=30)) | mat("tower", color=(0.12, 0.11, 0.17), metallic=0.6, roughness=0.3)
crown = cone(3, 0.15, 12, segs=4, at=(0, 1, 0), z0=38) | rot(0, 0, 45) | add(cyl(0.12, 9, segs=6, at=(0, 1, 0), z0=50)) | mat("crown", color=(0.75, 0.55, 0.2), metallic=0.9, roughness=0.25)
lit_windows = ${stripes[0]}${stripes.slice(1).map((s) => ` | add(${s})`).join('')} | ${neon('lit_windows', CYAN)}
fins = box(0.35, 0.7, 14, at=${P(fins1)}) | add(box(0.35, 0.6, 10, at=${P(fins2)})) | mat("fins", color=(0.16, 0.15, 0.22), metallic=0.7, roughness=0.3)
lit_trim = ${ring(16, 14, 5.85)} | add(${ring(11, 9, 19.85, 1)}) | add(${ring(8, 6.5, 29.85, 1)}) | add(${ring(5.5, 4.5, 37.85, 1)}) | ${neon('lit_trim', GOLD)}
lit_beacon = sphere(0.5, at=(0, 1, 59.4)) | ${neon('lit_beacon', [1, 0.1, 0.1])}
`;
}

// ---------- extra clutter for the district towers ----------
function clutter(name, w, d, h, color) {
  const acs = [], ledges = [];
  for (let z = 4; z < h - 2; z += 4) {
    ledges.push([0, 0, z]);
    for (let k = 0; k < 3; k++) acs.push([(rnd() - 0.5) * (w - 2), -d / 2 - 0.35, z + 1 + rnd() * 2]);
  }
  return `
${name}_ledges = box(${w + 0.6}, ${d + 0.6}, 0.25, at=${P(ledges)}) | mat("${name}_ledges", color=(0.25, 0.24, 0.3), metallic=0.5)
${name}_ac = box(1, 0.7, 0.7, at=${P(acs)}) | mat("${name}_ac", color=(0.55, 0.56, 0.6), metallic=0.4)
lit_${name}_strip = box(0.3, 0.3, ${h - 2}, at=[(${-w / 2 - 0.1}, ${-d / 2 - 0.1}, 0), (${w / 2 + 0.1}, ${-d / 2 - 0.1}, 0)], z0=1) | ${neon(`lit_${name}_strip`, color)}
`;
}

const build = (file, script) => {
  const src = path.join(here, `${file}.forma`);
  writeFileSync(src, script.trim() + '\n');
  const log = execFileSync(process.execPath, [forma, 'eval', '--strict', '--scene', '--out', path.join(out, `${file}.glb`), src], { encoding: 'utf8' });
  console.log(file, log.split('\n')[0]);
};
build('megablock', megablock());
build('government', government());
// The district towers keep their hand-written shape (*.base.forma) plus generated clutter.
const base = (f) => readFileSync(path.join(here, `${f}.base.forma`), 'utf8');
build('megatower', base('megatower') + clutter('mt', 14, 14, 30, CYAN));
build('apartments', base('apartments') + clutter('ap', 22, 9, 36, VIOLET));
