// Shared schema, defaults, built-in presets, font catalog, typography helpers, and profanity masker
// for Vexel's Uniqualization Studio (used identically by Browser Canvas preview and Node FFmpeg backend).

export const TITLE_ANIMS = {
  none: 'No animation', fade: 'Fade in', pop: 'Pop scale', slide: 'Slide up', bounce: 'Drop bounce', typewriter: 'Typewriter',
};

export const SUB_ANIMS = {
  karaoke: 'Karaoke (spoken brighter)', highlight: 'Highlight word', pop: 'Word pop',
  word: 'One word at a time', typewriter: 'Words appear', fade: 'Phrase fade', bounce: 'Phrase slide', none: 'No animation',
};

export const CASE_MODES = {
  upper: 'ALL CAPS', none: 'As spoken', sentence: 'Sentence case', lower: 'lowercase',
};

export const POSITIONS = {
  under_cam: 'Under webcam', top: 'Top', center: 'Center of bottom frame', bottom: 'Bottom',
};

export const PARTICLE_TYPES = {
  dust: 'Dust', snow: 'Snow', sparks: 'Sparks', bokeh: 'Bokeh', confetti: 'Confetti', stars: 'Stars',
};

export const BUNDLED_FONTS = [
  { name: 'Montserrat Black', file: 'Montserrat-Black.ttf' },
  { name: 'Montserrat ExtraBold', file: 'Montserrat-ExtraBold.ttf' },
  { name: 'Poppins ExtraBold', file: 'Poppins-ExtraBold.ttf' },
  { name: 'Anton', file: 'Anton-Regular.ttf' },
  { name: 'Archivo Black', file: 'ArchivoBlack-Regular.ttf' },
  { name: 'Rubik Black', file: 'Rubik-Black.ttf' },
  { name: 'Rubik Bold', file: 'Rubik-Bold.ttf' },
  { name: 'Rubik Mono One', file: 'RubikMonoOne-Regular.ttf' },
  { name: 'Russo One', file: 'RussoOne-Regular.ttf' },
  { name: 'Unbounded Black', file: 'Unbounded-Black.ttf' },
  { name: 'Oswald Bold', file: 'Oswald-Bold.ttf' },
  { name: 'Inter Bold', file: 'Inter-Bold.ttf' },
  { name: 'Manrope ExtraBold', file: 'Manrope-ExtraBold.ttf' },
  { name: 'Golos Text ExtraBold', file: 'GolosText-ExtraBold.ttf' },
  { name: 'Nunito Black', file: 'Nunito-Black.ttf' },
  { name: 'Exo 2 Black', file: 'Exo2-Black.ttf' },
  { name: 'Tektur ExtraBold', file: 'Tektur-ExtraBold.ttf' },
  { name: 'Roboto Black', file: 'Roboto-Black.ttf' },
  { name: 'PT Sans Bold', file: 'PTSans-Bold.ttf' },
  { name: 'Ubuntu Bold', file: 'Ubuntu-Bold.ttf' },
  { name: 'Comfortaa Bold', file: 'Comfortaa-Bold.ttf' },
  { name: 'Caveat Bold', file: 'Caveat-Bold.ttf' },
  { name: 'Lobster', file: 'Lobster-Regular.ttf' },
  { name: 'Pacifico', file: 'Pacifico-Regular.ttf' },
  { name: 'Press Start 2P', file: 'PressStart2P-Regular.ttf' },
];

export const DEFAULT_UQ_PRESET = {
  name: 'My Preset',
  layout: {
    mode: 'cam', // 'cam' | 'nocam'
    aspect: '9:16', // '9:16' | '3:4'
    bars: 'blur', // 'blur' | 'black' | 'color'
    bar_color: '#000000',
    cam_pos: 'top', // 'top' | 'bottom'
    cam_share: 35,
    cam_w: 100,
    cam_dy: 0,
    bottom: 'auto', // 'auto' | 'screen' | 'ball'
    zl_src: 'random', // 'random' | 'all' | 'pick'
    zl_ids: [],
    zl_sound: 0,
    screen_zoom: 100,
    scr_x: 50,
    scr_y: 50,
  },
  title: {
    on: true, font: 'Montserrat Black', size: 68, color: '#ffffff', accent: '#ffe600',
    case: 'upper', spacing: 0, italic: false, anim: 'pop', pos: 'under_cam', offset: 0,
    outline: 5, outline_color: '#000000', shadow: 2, glow: false, glow_color: '#000000',
    box: false, box_color: '#000000', box_opacity: 70,
  },
  subs: {
    on: true, font: 'Montserrat ExtraBold', size: 64, color: '#ffffff', hl: '#ffe600', dim: '#9ca3af',
    case: 'upper', spacing: 0, italic: false, anim: 'pop', words: 3, pos: 'center', offset: 0,
    outline: 5, outline_color: '#000000', shadow: 2, glow: false, glow_color: '#000000',
    box: false, box_color: '#000000', box_opacity: 70, censor: false,
  },
  fx: {
    pauses: false,
    fillers: false,
    loop: false,
    emojis: false,
    sfx: false,
    hook: { on: false, dur: 2, zoom: 18, bw: false, flash: true, sfx: true },
    cam_zoom: { on: false, scale: 15, count: 2 },
    stretch: { on: false, min: 8, max: 20, axis: 'random' },
    speed: { on: false, min: 3, max: 8, dir: 'fast' },
    grade: { on: false, contrast: 8, saturation: 15, brightness: 0 },
    mirror: false,
  },
  particles: {
    on: false, type: 'dust', layer: 'all', count: 60, size: 6, opacity: 45, speed: 30, dir: 'down', color: '#ffffff',
  },
  overlay: {
    on: false, file: '', pos: 'tr', x: 50, y: 15, size: 28, opacity: 100, margin: 24, from: 0, to: 0,
    key: { on: false, color: '#00ff00', sim: 30, blend: 10, despill: true },
  },
  fx2: {
    hue: { on: false, min: 0, max: 10 },
    zoom: { on: false, min: 2, max: 8 },
    rotate: { on: false, min: 0.3, max: 1.5 },
    grain: { on: false, amount: 8 },
    vignette: { on: false, amount: 35 },
    sharpen: { on: false, amount: 35 },
    border: { on: false, size: 8, color: '#ffffff' },
    progress: { on: false, pos: 'bottom', size: 8, color: '#ffe600' },
    leaks: { on: false, amount: 35, speed: 35, color: 'warm' },
    fps: { on: false, value: 'random' },
    pitch: { on: false, min: 0.3, max: 1.2 },
    eq: { on: false },
    studio_sound: { on: false },
    music: { on: false, file: '', volume: 18 },
    intro_file: '',
    outro_file: '',
    outro_cta: '',
    meta: { on: true },
  },
  pause: {
    on: false, file: '', at: 'middle', sec: 5, dur: 3, size: 75, bg: 'dim', audio: 'banner',
    key: { on: false, color: '#00ff00', sim: 30, blend: 10, despill: true },
  },
};

function deepClone(x) { return JSON.parse(JSON.stringify(x)); }

export const BUILTIN_UQ_PRESETS = {
  classic: (() => {
    const p = deepClone(DEFAULT_UQ_PRESET);
    p.id = 'classic'; p.builtin = true; p.name = 'Classic Streamer';
    p.fx.grade = { on: true, contrast: 8, saturation: 15, brightness: 0 };
    return p;
  })(),
  with_hook: (() => {
    const p = deepClone(DEFAULT_UQ_PRESET);
    p.id = 'with_hook'; p.builtin = true; p.name = 'With Viral Hook';
    p.fx.hook = { on: true, dur: 2, zoom: 20, bw: true, flash: true, sfx: true };
    p.fx.cam_zoom = { on: true, scale: 15, count: 2 };
    p.fx.stretch = { on: true, min: 10, max: 25, axis: 'random' };
    p.fx.speed = { on: true, min: 5, max: 10, dir: 'fast' };
    p.fx.grade = { on: true, contrast: 10, saturation: 18, brightness: 0 };
    return p;
  })(),
  nocam: (() => {
    const p = deepClone(DEFAULT_UQ_PRESET);
    p.id = 'nocam'; p.builtin = true; p.name = 'No-Cam Split';
    p.layout.mode = 'nocam';
    p.layout.cam_share = 50;
    p.layout.bottom = 'ball';
    p.layout.screen_zoom = 120;
    p.title.pos = 'under_cam';
    p.subs.pos = 'center';
    return p;
  })(),
};

const num = (v, min, max, d) => (v !== '' && v != null && Number.isFinite(+v) ? Math.min(max, Math.max(min, +v)) : d);
const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v || '')) ? String(v).toLowerCase() : d);
const one = (v, list, d) => (list.includes(v) ? v : d);
const bool = (v, d) => (typeof v === 'boolean' ? v : d);
const fontName = (v, d) => (/^[\w .-]{1,60}$/.test(String(v || '')) ? String(v).trim() : d);
const fileName = (v) => (/^[\w .()-]{1,120}$/.test(String(v || '')) && !String(v).includes('..') ? String(v) : '');

function cleanKey(raw = {}, def = DEFAULT_UQ_PRESET.overlay.key) {
  return {
    on: bool(raw.on, def.on),
    color: hex(raw.color, def.color),
    sim: num(raw.sim, 1, 100, def.sim),
    blend: num(raw.blend, 0, 100, def.blend),
    despill: bool(raw.despill, def.despill),
  };
}

function cleanText(raw = {}, def, isSubs = false) {
  const out = {
    on: bool(raw.on, def.on),
    font: fontName(raw.font, def.font),
    size: num(raw.size, 24, 130, def.size),
    color: hex(raw.color, def.color),
    case: one(raw.case, Object.keys(CASE_MODES), def.case),
    spacing: num(raw.spacing, -3, 12, def.spacing),
    italic: bool(raw.italic, def.italic),
    anim: one(raw.anim, Object.keys(isSubs ? SUB_ANIMS : TITLE_ANIMS), def.anim),
    pos: one(raw.pos, Object.keys(POSITIONS), def.pos),
    offset: num(raw.offset, -500, 500, def.offset),
    outline: num(raw.outline, 0, 14, def.outline),
    outline_color: hex(raw.outline_color, def.outline_color),
    shadow: num(raw.shadow, 0, 10, def.shadow),
    glow: bool(raw.glow, def.glow),
    glow_color: hex(raw.glow_color, def.glow_color),
    box: bool(raw.box, def.box),
    box_color: hex(raw.box_color, def.box_color),
    box_opacity: num(raw.box_opacity, 10, 100, def.box_opacity),
  };
  if (isSubs) {
    out.hl = hex(raw.hl, def.hl);
    out.dim = hex(raw.dim, def.dim);
    out.words = Math.round(num(raw.words, 1, 6, def.words));
    out.censor = bool(raw.censor, def.censor);
  } else {
    out.accent = hex(raw.accent, def.accent);
  }
  return out;
}

export function cleanUqPreset(raw = {}) {
  const D = DEFAULT_UQ_PRESET;
  const L = raw.layout || {}, FX = raw.fx || {}, P = raw.particles || {}, OV = raw.overlay || {}, F2 = raw.fx2 || {}, PZ = raw.pause || {};
  const minMax = (obj, mn, mx, dm, dx) => {
    const a = num(obj?.min, mn, mx, dm), b = num(obj?.max, mn, mx, dx);
    return a <= b ? [a, b] : [b, a];
  };
  const [stMin, stMax] = minMax(FX.stretch, 0, 40, D.fx.stretch.min, D.fx.stretch.max);
  const [spMin, spMax] = minMax(FX.speed, 1, 15, D.fx.speed.min, D.fx.speed.max);
  const [huMin, huMax] = minMax(F2.hue, 0, 30, D.fx2.hue.min, D.fx2.hue.max);
  const [zmMin, zmMax] = minMax(F2.zoom, 0, 15, D.fx2.zoom.min, D.fx2.zoom.max);
  const [rtMin, rtMax] = minMax(F2.rotate, 0, 4, D.fx2.rotate.min, D.fx2.rotate.max);
  const [ptMin, ptMax] = minMax(F2.pitch, 0, 3, D.fx2.pitch.min, D.fx2.pitch.max);

  return {
    name: String(raw.name || D.name).replace(/\s+/g, ' ').trim().slice(0, 60) || D.name,
    layout: {
      mode: one(L.mode, ['cam', 'nocam'], D.layout.mode),
      aspect: one(L.aspect, ['9:16', '3:4'], D.layout.aspect),
      bars: one(L.bars, ['blur', 'black', 'color'], D.layout.bars),
      bar_color: hex(L.bar_color, D.layout.bar_color),
      cam_pos: one(L.cam_pos, ['top', 'bottom'], D.layout.cam_pos),
      cam_share: Math.round(num(L.cam_share, 20, 60, D.layout.cam_share)),
      cam_w: Math.round(num(L.cam_w, 30, 100, D.layout.cam_w)),
      cam_dy: Math.round(num(L.cam_dy, -700, 700, D.layout.cam_dy)),
      bottom: one(L.bottom, ['auto', 'screen', 'ball'], D.layout.bottom),
      zl_src: one(L.zl_src, ['random', 'all', 'pick'], D.layout.zl_src),
      zl_ids: Array.isArray(L.zl_ids) ? L.zl_ids.filter((x) => typeof x === 'string' && x.length < 80).slice(0, 50) : [],
      zl_sound: Math.round(num(L.zl_sound, 0, 100, D.layout.zl_sound)),
      screen_zoom: Math.round(num(L.screen_zoom, 60, 300, D.layout.screen_zoom)),
      scr_x: Math.round(num(L.scr_x, 0, 100, D.layout.scr_x)),
      scr_y: Math.round(num(L.scr_y, 0, 100, D.layout.scr_y)),
    },
    title: cleanText(raw.title, D.title, false),
    subs: cleanText(raw.subs, D.subs, true),
    fx: {
      pauses: bool(FX.pauses, D.fx.pauses),
      fillers: bool(FX.fillers, D.fx.fillers),
      loop: bool(FX.loop, D.fx.loop),
      emojis: bool(FX.emojis, D.fx.emojis),
      sfx: bool(FX.sfx, D.fx.sfx),
      hook: {
        on: bool(FX.hook?.on, D.fx.hook.on), dur: num(FX.hook?.dur, 1, 4, D.fx.hook.dur),
        zoom: num(FX.hook?.zoom, 0, 30, D.fx.hook.zoom), bw: bool(FX.hook?.bw, D.fx.hook.bw),
        flash: bool(FX.hook?.flash, D.fx.hook.flash), sfx: bool(FX.hook?.sfx, D.fx.hook.sfx),
      },
      cam_zoom: { on: bool(FX.cam_zoom?.on, D.fx.cam_zoom.on), scale: num(FX.cam_zoom?.scale, 5, 30, D.fx.cam_zoom.scale), count: Math.round(num(FX.cam_zoom?.count, 1, 4, D.fx.cam_zoom.count)) },
      stretch: { on: bool(FX.stretch?.on, D.fx.stretch.on), min: stMin, max: stMax, axis: one(FX.stretch?.axis, ['random', 'w', 'h'], D.fx.stretch.axis) },
      speed: { on: bool(FX.speed?.on, D.fx.speed.on), min: spMin, max: spMax, dir: one(FX.speed?.dir, ['random', 'slow', 'fast'], D.fx.speed.dir) },
      grade: {
        on: bool(FX.grade?.on, D.fx.grade.on),
        contrast: num(FX.grade?.contrast, -30, 40, D.fx.grade.contrast),
        saturation: num(FX.grade?.saturation, -60, 60, D.fx.grade.saturation),
        brightness: num(FX.grade?.brightness, -20, 20, D.fx.grade.brightness),
      },
      mirror: bool(FX.mirror, D.fx.mirror),
    },
    particles: {
      on: bool(P.on, D.particles.on),
      type: one(P.type, Object.keys(PARTICLE_TYPES), D.particles.type),
      layer: one(P.layer, ['all', 'game'], D.particles.layer),
      count: Math.round(num(P.count, 5, 300, D.particles.count)),
      size: num(P.size, 1, 24, D.particles.size),
      opacity: num(P.opacity, 5, 100, D.particles.opacity),
      speed: num(P.speed, 0, 100, D.particles.speed),
      dir: one(P.dir, ['down', 'up', 'left', 'right', 'random'], D.particles.dir),
      color: hex(P.color, D.particles.color),
    },
    overlay: {
      on: bool(OV.on, D.overlay.on),
      file: fileName(OV.file),
      pos: one(OV.pos, ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br', 'custom'], D.overlay.pos),
      x: num(OV.x, 0, 100, D.overlay.x), y: num(OV.y, 0, 100, D.overlay.y),
      size: num(OV.size, 5, 100, D.overlay.size), opacity: num(OV.opacity, 5, 100, D.overlay.opacity),
      margin: num(OV.margin, 0, 200, D.overlay.margin),
      from: num(OV.from, 0, 300, D.overlay.from), to: num(OV.to, 0, 300, D.overlay.to),
      key: cleanKey(OV.key, D.overlay.key),
    },
    fx2: {
      hue: { on: bool(F2.hue?.on, false), min: huMin, max: huMax },
      zoom: { on: bool(F2.zoom?.on, false), min: zmMin, max: zmMax },
      rotate: { on: bool(F2.rotate?.on, false), min: rtMin, max: rtMax },
      grain: { on: bool(F2.grain?.on, false), amount: num(F2.grain?.amount, 1, 30, D.fx2.grain.amount) },
      vignette: { on: bool(F2.vignette?.on, false), amount: num(F2.vignette?.amount, 5, 100, D.fx2.vignette.amount) },
      sharpen: { on: bool(F2.sharpen?.on, false), amount: num(F2.sharpen?.amount, 5, 100, D.fx2.sharpen.amount) },
      border: { on: bool(F2.border?.on, false), size: num(F2.border?.size, 2, 60, D.fx2.border.size), color: hex(F2.border?.color, D.fx2.border.color) },
      progress: { on: bool(F2.progress?.on, false), pos: one(F2.progress?.pos, ['bottom', 'top'], D.fx2.progress.pos), size: num(F2.progress?.size, 2, 30, D.fx2.progress.size), color: hex(F2.progress?.color, D.fx2.progress.color) },
      leaks: { on: bool(F2.leaks?.on, false), amount: num(F2.leaks?.amount, 5, 100, D.fx2.leaks.amount), speed: num(F2.leaks?.speed, 1, 100, D.fx2.leaks.speed), color: one(F2.leaks?.color, ['warm', 'pink', 'blue', 'random'], D.fx2.leaks.color) },
      fps: { on: bool(F2.fps?.on, false), value: one(String(F2.fps?.value || 'random'), ['random', '24', '25', '29.97', '30', '60'], 'random') },
      pitch: { on: bool(F2.pitch?.on, false), min: ptMin, max: ptMax },
      eq: { on: bool(F2.eq?.on, false) },
      studio_sound: { on: bool(F2.studio_sound?.on, false) },
      music: { on: bool(F2.music?.on, false), file: fileName(F2.music?.file), volume: num(F2.music?.volume, 1, 60, D.fx2.music.volume) },
      intro_file: fileName(F2.intro_file),
      outro_file: fileName(F2.outro_file),
      outro_cta: String(F2.outro_cta || '').replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 80),
      meta: { on: bool(F2.meta?.on, true) },
    },
    pause: {
      on: bool(PZ.on, false),
      file: fileName(PZ.file),
      at: one(PZ.at, ['start', 'first_half', 'middle', 'second_half', 'end', 'sec'], D.pause.at),
      sec: num(PZ.sec, 0, 300, D.pause.sec),
      dur: num(PZ.dur, 1, 15, D.pause.dur),
      size: num(PZ.size, 20, 100, D.pause.size),
      bg: one(PZ.bg, ['dim', 'blur', 'none'], D.pause.bg),
      audio: one(PZ.audio, ['banner', 'silence'], D.pause.audio),
      key: cleanKey(PZ.key, D.pause.key),
    },
  };
}

// Effective preset for No-Cam mode (identical to DelayClip uqNocam)
export function effectiveUqPreset(P) {
  if (P?.layout?.mode !== 'nocam') return P;
  const p = deepClone(P);
  Object.assign(p.layout, { cam_pos: 'top', cam_w: 100, cam_dy: 0, bottom: 'ball' });
  p.fx.cam_zoom.on = false;
  p.fx.stretch.on = false;
  return p;
}

// Exact 1080x1920 layout geometry shared by Canvas preview and FFmpeg renderer
export function computeUqLayout(P) {
  const L = P.layout || DEFAULT_UQ_PRESET.layout;
  const hc = L.aspect === '3:4' ? 1440 : 1920;
  const y0 = (1920 - hc) / 2;
  const camh = Math.round((hc * Math.max(20, Math.min(60, L.cam_share || 35))) / 100 / 2) * 2;
  const both = hc - camh;
  const top = L.cam_pos !== 'bottom';
  const cw = Math.round((1080 * Math.max(30, Math.min(100, L.cam_w || 100))) / 100 / 2) * 2;
  const dy = +L.cam_dy || 0;
  const by = top ? y0 : y0 + both;
  return {
    hc, y0, camh, both, top, cw, dy,
    block: [0, by, 1080, camh],
    cam: [(1080 - cw) / 2, by + dy, cw, camh],
    bot: [0, top ? y0 + camh : y0, 1080, both],
  };
}

export function uqTextAnchor(kind, t, L, titleOn, titleLines = 1, titleSize = 68) {
  const off = Number(t.offset || 0), pos = t.pos || (kind === 'title' ? 'under_cam' : 'center');
  const [, by, , bh] = L.bot, [, cy, , ch] = L.cam;
  if (pos === 'top') return [8, Math.max(170, L.y0 + 40) + off];
  if (pos === 'bottom') return [2, Math.min(1920 - 360, L.y0 + L.hc - 40) + off];
  if (pos === 'center') return [5, by + bh / 2 + off];
  const shift = kind === 'subs' && titleOn ? Math.round(titleLines * titleSize * 1.15) + 30 : 0;
  return L.top ? [8, cy + ch + 44 + shift + off] : [2, cy - 44 - shift + off];
}

export function applyCase(text, mode) {
  const t = String(text || '');
  if (mode === 'upper') return t.toUpperCase();
  if (mode === 'lower') return t.toLowerCase();
  if (mode === 'sentence') {
    const i = t.search(/[\p{L}\p{N}_]/u);
    return i < 0 ? t : t.slice(0, i) + t.charAt(i).toUpperCase() + t.slice(i + 1).toLowerCase();
  }
  return t;
}

// Multilingual profanity detector & asterisk masker (EN + RU)
const PROFANITY_RU = /(?:^|[^\p{L}])(бля\p{L}*|хуй\p{L}*|хуе\p{L}*|хуё\p{L}*|пизд\p{L}*|еба\p{L}*|ёба\p{L}*|ебл\p{L}*|ебу\p{L}*|ебн\p{L}*|заеб\p{L}*|уеб\p{L}*|сук\p{L}*|мудак\p{L}*|нахуй\p{L}*|похуй\p{L}*)/giu;
const PROFANITY_EN = /\b(fuck\w*|shit\w*|bitch\w*|motherfuck\w*|cunt\w*|asshole\w*|bastard\w*|dickhead\w*|bullshit\w*)\b/gi;
const PROFANITY_WORD = /^(?:бля|хуй|хуе|хуё|пизд|еба|ёба|ебл|ебу|ебн|заеб|уеб|сук|мудак|нахуй|похуй|fuck|shit|bitch|motherfuck|cunt|asshole|bastard|dickhead|bullshit)/i;

export function maskProfanityWord(w) {
  const s = String(w || '');
  const core = s.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
  if (!PROFANITY_WORD.test(core)) return s;
  const masked = core.length <= 3 ? core[0] + '*'.repeat(Math.max(1, core.length - 1)) : core[0] + '*'.repeat(core.length - 2) + core.at(-1);
  return s.replace(core, masked);
}

export function detectProfanity(text) {
  const s = String(text || '');
  const hits = new Set();
  for (const m of s.matchAll(PROFANITY_RU)) hits.add(m[1].toLowerCase());
  for (const m of s.matchAll(PROFANITY_EN)) hits.add(m[1].toLowerCase());
  const words = [...hits];
  return { found: words.length > 0, count: words.length, words: words.slice(0, 20) };
}

export function chunkUqWords(ws, n) {
  const out = [];
  let cur = [];
  for (const w of ws) {
    const word = w.word ?? w.w ?? '';
    const start = w.start ?? w.s ?? 0;
    const end = w.end ?? w.e ?? start;
    const txt = cur.concat([{ word }]).map((x) => x.word).join(' ');
    const gap = cur.length && start - cur.at(-1).end > 0.45;
    if (cur.length && (cur.length >= n || txt.length > 8 * n + 6 || gap || /[.?!]$/.test(cur.at(-1).word))) {
      out.push(cur); cur = [];
    }
    cur.push({ word, start, end });
  }
  if (cur.length) out.push(cur);
  return out;
}

export function resolvePauseAt(pz, dur) {
  const a = pz.at;
  if (a === 'start') return 0.6;
  if (a === 'first_half') return Math.max(0.6, 0.25 * dur);
  if (a === 'second_half') return Math.min(dur - 0.8, 0.72 * dur);
  if (a === 'end') return Math.max(0.6, dur - 1.2);
  if (a === 'sec') return Math.min(Math.max(0.2, dur - 0.5), +pz.sec || 5);
  return 0.5 * dur;
}
