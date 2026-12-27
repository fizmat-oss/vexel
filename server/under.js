// Second videos for split-screen clips (<data folder>/under/<id>/: media + item.json): uploaded or generated.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { run } from './ffmpeg.js';
import { checkId } from './voices.js';
import { probe } from './banners.js';
import { KINDS, SPLIT_STYLES, splitOptions } from './satisfying.js';
import { CARDS, CARD_MAP, SCENES, cardParams, cleanStudioParams, randomize } from '../shared/satisfyingEngine.js';
import { DATA, readJson, writeJson } from './paths.js';

const ROOT = path.join(DATA, 'under');
const SETTINGS_FILE = path.join(ROOT, '_settings.json');
fs.mkdirSync(ROOT, { recursive: true });

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const dir = (id) => path.join(ROOT, checkId(id));
const write = (x) => fs.writeFileSync(path.join(dir(x.id), 'item.json'), JSON.stringify(x));
const read = (id) => JSON.parse(fs.readFileSync(path.join(dir(id), 'item.json'), 'utf8'));

export const kinds = () => KINDS;
export const styles = () => SPLIT_STYLES;
export const studioCards = () => CARDS.map((c) => ({
  id: c.id, scene: c.scene, name: c.name, desc: c.desc,
  defaults: cardParams(c),
  params: SCENES[c.scene].params.map(({ if: _if, rnd: _rnd, ...rest }) => rest),
}));

export const mediaPath = (id) => {
  const f = path.join(dir(id), 'media');
  if (!fs.existsSync(f)) throw fail('That video no longer exists.', 404);
  return f;
};
export const thumbPath = (id) => {
  const f = path.join(dir(id), 'thumb.jpg');
  if (!fs.existsSync(f)) throw fail('No thumbnail.', 404);
  return f;
};
export const get = (id) => {
  try { return read(id); } catch (e) { if (e.code === 'ENOENT') throw fail('That video no longer exists.', 404); throw e; }
};

export const list = () => fs.readdirSync(ROOT)
  .filter((id) => !id.startsWith('_'))
  .flatMap((id) => {
    try {
      const it = read(id);
      return [{ enabled: it.enabled !== false, hasThumb: fs.existsSync(path.join(ROOT, id, 'thumb.jpg')), ...it }];
    } catch { return []; }
  })
  .sort((a, b) => b.createdAt - a.createdAt);

export function getSettings() {
  const s = readJson(SETTINGS_FILE, {});
  return { autoReplace: !!s.autoReplace, maxItems: Math.max(5, Math.min(500, +s.maxItems || 100)) };
}
export function saveSettings(patch = {}) {
  const cur = getSettings();
  const next = {
    autoReplace: typeof patch.autoReplace === 'boolean' ? patch.autoReplace : cur.autoReplace,
    maxItems: Number.isFinite(+patch.maxItems) ? Math.max(5, Math.min(500, Math.round(+patch.maxItems))) : cur.maxItems,
  };
  writeJson(SETTINGS_FILE, next);
  return next;
}

function enforceCap() {
  const s = getSettings();
  if (!s.autoReplace) return;
  const done = list().filter((x) => x.status === 'done').sort((a, b) => a.createdAt - b.createdAt);
  while (done.length >= s.maxItems) {
    const oldest = done.shift();
    try { fs.rmSync(dir(oldest.id), { recursive: true, force: true, maxRetries: 3 }); } catch { /* ignore */ }
  }
}

// Generation interrupted by a restart never finishes.
if (!process.env.NODE_TEST_CONTEXT) {
  for (const x of list()) if (x.status === 'working' || x.status === 'queued') write({ ...x, status: 'error', error: 'Interrupted: the app was restarted.' });
}

export async function upload(req, name) {
  const size = Number(req.headers['content-length']);
  if (!size) throw fail('No video file received.');
  if (size > 2e9) throw fail('These videos can be up to 2 GB.', 413);
  enforceCap();
  const x = { id: crypto.randomUUID(), createdAt: Date.now(), name: String(name || 'Video').slice(0, 80), status: 'done', enabled: true };
  fs.mkdirSync(dir(x.id));
  try {
    await pipeline(req, fs.createWriteStream(path.join(dir(x.id), 'media')));
    const m = await probe(path.join(dir(x.id), 'media'));
    if (m.duration < 1) throw fail('That video is too short.');
    Object.assign(x, { duration: m.duration, audio: m.audio });
    try {
      await run('ffmpeg', ['-y', '-v', 'error', '-ss', String(Math.min(2, m.duration / 3)), '-i', path.join(dir(x.id), 'media'),
        '-frames:v', '1', '-vf', 'scale=360:-2', path.join(dir(x.id), 'thumb.jpg')]);
    } catch { /* thumb optional */ }
    write(x);
    return { ...x, hasThumb: fs.existsSync(path.join(dir(x.id), 'thumb.jpg')) };
  } catch (e) {
    fs.rmSync(dir(x.id), { recursive: true, force: true });
    throw e.status === 400 ? e : fail('That file could not be read as a video.');
  }
}

// Run satisfyingCanvas.js subprocess with live PROGRESS streaming.
function runStudioSubprocess(cfg, onProgress) {
  return new Promise((resolve, reject) => {
    const cfgFile = `${cfg.output}.cfg.json`;
    fs.writeFileSync(cfgFile, JSON.stringify(cfg));
    const script = fileURLToPath(new URL('./satisfyingCanvas.js', import.meta.url));
    const p = spawn(process.execPath, [script, cfgFile], { windowsHide: true });
    let err = '', buf = '';
    p.stdout.on('data', (c) => {
      buf += c.toString();
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) {
        const m = /^PROGRESS\s+([\d.]+)/.exec(l.trim());
        if (m && onProgress) onProgress(Math.min(1, Math.max(0, +m[1])));
      }
    });
    p.stderr.on('data', (c) => { err += c.toString(); });
    p.on('error', (e) => { fs.rmSync(cfgFile, { force: true }); reject(e); });
    p.on('close', (code) => {
      fs.rmSync(cfgFile, { force: true });
      if (code) reject(new Error(err.trim() || `Satisfying renderer exited ${code}`));
      else resolve();
    });
  });
}

let queue = Promise.resolve(); // one at a time: it uses a whole CPU core
const cleanDur = (v, fallback) => {
  const n = +v;
  return Number.isFinite(n) && n >= 10 && n <= 120 ? Math.round(n) : fallback;
};

export function generate(kind, options, meta = {}) {
  const isStudio = Object.hasOwn(CARD_MAP, kind);
  const isClassic = Object.hasOwn(KINDS, kind) || Object.hasOwn(SPLIT_STYLES, kind) || kind === 'custom';
  if (!isStudio && !isClassic) throw fail('Choose a kind of video.');

  enforceCap();
  const dur = cleanDur(meta.duration ?? options?.duration, isStudio ? 45 : 60);
  const sound = meta.sound !== false;
  const seed = Number.isFinite(+meta.seed) && +meta.seed > 0 ? Math.floor(+meta.seed) : crypto.randomInt(1e9);

  if (isStudio) {
    const card = CARD_MAP[kind];
    const params = cleanStudioParams(card.id, meta.params || options || cardParams(card));
    const customName = String(meta.name || '').trim().slice(0, 80);
    const x = {
      id: crypto.randomUUID(), createdAt: Date.now(), name: customName || card.name,
      status: 'working', stage: 'queued', progress: 0, duration: dur, audio: sound,
      enabled: true, card: card.id, scene: card.scene, seed, params,
    };
    fs.mkdirSync(dir(x.id));
    write(x);
    queue = queue.then(async () => {
      try {
        write({ ...x, status: 'working', stage: 'rendering', progress: 0.01 });
        let lastWrite = 0;
        await runStudioSubprocess({
          card: card.id, params, seed, seconds: dur, sound,
          output: path.join(dir(x.id), 'media'),
          thumb: path.join(dir(x.id), 'thumb.jpg'),
        }, (progress) => {
          const now = Date.now();
          if (now - lastWrite > 400 || progress >= 1) {
            lastWrite = now;
            try { write({ ...read(x.id), status: 'working', stage: 'rendering', progress }); } catch { /* deleted */ }
          }
        });
        write({ ...read(x.id), status: 'done', stage: 'done', progress: 1 });
      } catch (e) {
        try { write({ ...read(x.id), status: 'error', stage: 'error', error: e.message }); } catch { /* deleted */ }
      }
    });
    return { ...x, hasThumb: false };
  }

  const custom = kind === 'custom' ? splitOptions(options) : null;
  const label = custom ? `Custom ${custom.type === 'grow' ? 'growing ball' : 'rings'}` : (SPLIT_STYLES[kind]?.label || KINDS[kind]);
  const customName = String(meta.name || '').trim().slice(0, 80);
  const x = {
    id: crypto.randomUUID(), createdAt: Date.now(), name: customName || label,
    status: 'working', stage: 'queued', progress: 0, duration: dur, audio: true, enabled: true, kind,
  };
  fs.mkdirSync(dir(x.id));
  write(x);
  queue = queue.then(async () => {
    try {
      write({ ...x, stage: 'rendering', progress: 0.1 });
      await run(process.execPath, [
        fileURLToPath(new URL('./satisfying.js', import.meta.url)),
        kind, String(seed), String(dur), path.join(dir(x.id), 'media'), '0',
        ...(custom ? [JSON.stringify(custom)] : []),
      ]);
      try {
        await run('ffmpeg', ['-y', '-v', 'error', '-ss', '5', '-i', path.join(dir(x.id), 'media'),
          '-frames:v', '1', '-vf', 'scale=360:-2', path.join(dir(x.id), 'thumb.jpg')]);
      } catch { /* optional */ }
      write({ ...read(x.id), status: 'done', stage: 'done', progress: 1 });
    } catch (e) {
      try { write({ ...read(x.id), status: 'error', stage: 'error', error: e.message }); } catch { /* deleted */ }
    }
  });
  return { ...x, hasThumb: false };
}

export function generateBatch({ count = 3, duration = 45, sound = true } = {}) {
  const n = Math.max(1, Math.min(10, Math.round(+count) || 1));
  const out = [];
  for (let i = 0; i < n; i++) {
    const card = CARDS[crypto.randomInt(CARDS.length)];
    const seed = crypto.randomInt(1e9);
    const params = randomize(card.scene, cardParams(card));
    out.push(generate(card.id, null, { name: `Random · ${card.name}`, duration, sound, seed, params }));
  }
  return out;
}

export function update(id, patch = {}) {
  const cur = get(id);
  const next = { ...cur };
  if (typeof patch.name === 'string') {
    const nm = patch.name.trim().slice(0, 80);
    if (!nm) throw fail('Name cannot be empty.');
    next.name = nm;
  }
  if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
  write(next);
  return { ...next, hasThumb: fs.existsSync(path.join(dir(id), 'thumb.jpg')) };
}

export function remove(id) {
  if (read(id).status === 'working') throw fail('Wait until this video is made.');
  fs.rmSync(dir(id), { recursive: true, force: true, maxRetries: 5 });
}

const num = (v, min, max, d) => (v !== '' && v != null && Number.isFinite(+v) ? Math.min(max, Math.max(min, +v)) : d);

// { id | 'auto' | 'custom' | 'studio:<card>' | 'random' | 'all' | 'pick', ids?, share, place, volume, options?, params? } or null
export function cleanUnder(s) {
  if (!s?.id) return null;
  const base = { share: num(s.share, 30, 70, 50), place: s.place === 'top' ? 'top' : 'bottom', volume: num(s.volume, 0, 100, 0) };
  if (s.id === 'auto' || s.id === 'custom' || Object.hasOwn(SPLIT_STYLES, s.id)) {
    return { id: s.id, ...(s.id === 'custom' && { options: splitOptions(s.options) }), ...base };
  }
  if (typeof s.id === 'string' && s.id.startsWith('studio:')) {
    const cardId = s.id.slice(7);
    if (!Object.hasOwn(CARD_MAP, cardId)) throw fail('Choose a valid satisfying studio scene.');
    return { id: s.id, ...(s.params && { params: cleanStudioParams(cardId, s.params) }), ...base };
  }
  if (s.id === 'all') {
    if (!list().some((x) => x.status === 'done' && x.enabled !== false)) throw fail('Enable or add a second video first (Split videos page).');
    return { id: 'all', ...base };
  }
  if (s.id === 'pick') {
    const done = new Set(list().filter((x) => x.status === 'done').map((x) => x.id));
    const ids = [...new Set((Array.isArray(s.ids) ? s.ids : []).filter((id) => done.has(id)))];
    if (!ids.length) throw fail('Choose at least one finished second video.');
    return { id: 'pick', ids, ...base };
  }
  if (s.id !== 'random') {
    const x = list().find((y) => y.id === s.id);
    if (!x || x.status !== 'done') throw fail('Choose a finished second video.');
  } else if (!list().some((x) => x.status === 'done')) {
    throw fail('Add a second video first (Split videos page).');
  }
  return { id: s.id, ...base };
}

// Input 0 = main video, input 1 = second video. Ends at [v] (before subtitles) and, when there is sound, [a].
export function underGraph(u, format, { mainAudio, underAudio }) {
  const h = 2 * Math.round((1920 * u.share) / 200), fill = (H, at = '') => `scale=1080:${H}:force_original_aspect_ratio=increase,crop=1080:${H}${at},setsar=1`;
  const at = { left: ':0:0', right: ':in_w-out_w:0' }[format] || '';
  const main = ['crop', 'left', 'right', 'zoom'].includes(format) ? `[0:v]${fill(h, at)}[m]`
    : `[0:v]split[a0][b0];[a0]${fill(h)},boxblur=20:2,eq=brightness=-0.14[bg];[b0]scale=1080:${h}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1[m]`;
  const g = [main, `[1:v]fps=30,${fill(1920 - h)}[u]`, `${u.place === 'top' ? '[u][m]' : '[m][u]'}vstack`];
  const loud = 'loudnorm=I=-14:TP=-1.5:LRA=11,aresample=48000', mix = u.volume > 0 && underAudio;
  const audio = [];
  if (mainAudio) audio.push(`[0:a]${loud}${mix ? '[am]' : '[a]'}`);
  if (mix) audio.push(`[1:a]aresample=48000,volume=${u.volume / 100}${mainAudio ? '[au]' : '[a]'}`);
  if (mix && mainAudio) audio.push('[am][au]amix=inputs=2:duration=first:normalize=0[a]');
  return { video: g.join(';'), audio: audio.join(';') };
}

// "Matched to each clip": a new scene for every clip, of a kind that suits the video, in the banner's colours.
const MATCH = [
  [/gam(e|ing)|gta|minecraft|fortnite|roblox|valorant|\bcod\b|fifa|stream|speedrun/i, ['race', 'runner', 'ballrace']],
  [/podcast|interview|talk|story|motivat|advice|mindset|money|business|relationship|life/i, ['spiral', 'orbs', 'wave', 'marble']],
  [/math|science|space|physic|fact|history|tech|\bai\b|learn|quiz/i, ['countdown', 'bricks', 'escape', 'sort']],
];
const ANY = ['countdown', 'spiral', 'bricks', 'orbs', 'race', 'marble', 'sort', 'ballrace'];
export const matchKind = (text, seed) => { const set = MATCH.find(([re]) => re.test(text))?.[1] || ANY; return set[seed % set.length]; };

export async function bannerHue(file) {
  const out = await new Promise((resolve) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-i', file, '-vf', 'scale=1:1', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { windowsHide: true, timeout: 20000 }), parts = [];
    p.stdout.on('data', (c) => parts.push(c)); p.on('error', () => resolve(Buffer.alloc(0))); p.on('close', () => resolve(Buffer.concat(parts)));
  });
  const [R, G, B] = out.length >= 3 ? [...out.subarray(0, 3)].map((v) => v / 255) : [0, 0, 0], max = Math.max(R, G, B), min = Math.min(R, G, B), d = max - min;
  if (d < 0.08) return 0;
  const h = max === R ? ((G - B) / d) % 6 : max === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return Math.round(((h * 60) + 360) % 360);
}

// kind: a style (rings-neon…), 'custom', 'studio:<card>', or none = matched to text.
export async function makeFor({ text, seconds, hue = 0, cwd, kind, options, params }) {
  const seed = crypto.randomInt(1e9), file = path.join(cwd, 'under-auto.mp4');
  if (typeof kind === 'string' && kind.startsWith('studio:')) {
    const cardId = kind.slice(7);
    const length = Math.max(4, Math.ceil(seconds * 10) / 10 + 0.5);
    await runStudioSubprocess({
      card: cardId,
      params: { ...cleanStudioParams(cardId, params || cardParams(cardId)), pace: true },
      seed, seconds: length, sound: true, output: file,
    });
    return { file, from: 0, audio: true, duration: seconds, kind };
  }
  const length = kind ? Math.ceil(seconds * 10) / 10 + 0.5 : Math.ceil(seconds) + 1;
  kind ||= matchKind(text, seed);
  await run(process.execPath, [
    fileURLToPath(new URL('./satisfying.js', import.meta.url)),
    kind, String(seed), String(length), file, String(hue),
    ...(kind === 'custom' ? [JSON.stringify(splitOptions(options))] : []),
  ]);
  return { file, from: 0, audio: true, duration: seconds, kind };
}

// Round-robin state for 'all' and 'pick' pool modes (no back-to-back repeats).
const RR = { idx: 0, lastId: null };
export function pick(u, seconds) {
  const allDone = list().filter((x) => x.status === 'done');
  const enabled = allDone.filter((x) => x.enabled !== false);
  const pool = enabled.length ? enabled : allDone;
  let x = null;
  if (u.id === 'random') {
    const choices = pool.length > 1 ? pool.filter((y) => y.id !== RR.lastId) : pool;
    x = choices[crypto.randomInt(Math.max(1, choices.length))];
  } else if (u.id === 'all') {
    if (!pool.length) throw fail('Enable or add a second video first (Split videos page).');
    x = pool[RR.idx % pool.length];
    RR.idx = (RR.idx + 1) % pool.length;
  } else if (u.id === 'pick') {
    const ids = Array.isArray(u.ids) ? u.ids : [];
    const subset = allDone.filter((y) => ids.includes(y.id));
    if (!subset.length) throw fail('The selected second videos were deleted. Choose others.');
    x = subset[RR.idx % subset.length];
    RR.idx = (RR.idx + 1) % subset.length;
  } else {
    x = allDone.find((y) => y.id === u.id);
  }
  if (!x) throw fail('The second video was deleted. Choose another one.');
  RR.lastId = x.id;
  return { ...x, file: mediaPath(x.id), from: Math.random() * Math.max(0, x.duration - seconds) };
}
