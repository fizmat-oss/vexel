// Live 540x960 Canvas2D + WebGL Chroma Key/Despill preview engine for Vexel Uniqualize Studio.
import {
  DEFAULT_UQ_PRESET,
  effectiveUqPreset,
  computeUqLayout,
  uqTextAnchor,
  applyCase,
  maskProfanityWord,
  chunkUqWords,
  resolvePauseAt,
} from '../shared/uniqualizeSchema.js';

export const PW = 540;
export const PH = 960;
const PK = 0.5;

const loadedFonts = new Set();
export function ensureBrowserFonts(fonts = []) {
  for (const f of fonts) {
    if (!f?.file || !f?.name || loadedFonts.has(f.name)) continue;
    loadedFonts.add(f.name);
    try {
      const face = new FontFace(f.name, `url(/api/uq/font?file=${encodeURIComponent(f.file)})`);
      face.load().then((loaded) => document.fonts.add(loaded)).catch(() => {});
    } catch { /* ignore */ }
  }
}

// ---------- WebGL Chroma Key + Despill (for video/GIF banners) + CPU cache (for images) ----------
const UQK = { gl: null, cv: null, u: null, fail: false, cache: new Map(), tmp: null };

function parseKey(k) {
  if (!k || !k.on || !/^#?[0-9a-f]{6}$/i.test(k.color || '')) return null;
  const c = String(k.color).replace('#', '');
  const r = parseInt(c.slice(0, 2), 16), g = parseInt(c.slice(2, 4), 16), b = parseInt(c.slice(4, 6), 16);
  const sim = Math.max(1, Math.min(100, k.sim == null ? 30 : +k.sim || 1)) / 100;
  const bl = Math.max(0, Math.min(100, +k.blend || 0)) / 100;
  const sp = !k.despill ? 0 : g > Math.max(r, b) ? 1 : b > Math.max(r, g) ? 2 : 0;
  return { r, g, b, sim, bl, sp };
}

function keyCpuPixels(d, P) {
  const K = 3 * 255 * 255;
  for (let i = 0; i < d.length; i += 4) {
    const r = d[i], g = d[i + 1], b = d[i + 2];
    const dr = r - P.r, dg = g - P.g, db = b - P.b;
    const df = Math.sqrt((dr * dr + dg * dg + db * db) / K);
    const a = Math.floor((P.bl > 1e-4 ? Math.min(1, Math.max(0, (df - P.sim) / P.bl)) : (df > P.sim ? 1 : 0)) * 255);
    if (a < d[i + 3]) d[i + 3] = a;
    if (P.sp === 1) { const m = Math.max(r, b); if (g > m) d[i + 1] = m; }
    else if (P.sp === 2) { const m = Math.max(r, g); if (b > m) d[i + 2] = m; }
  }
}

function getKeyGL() {
  if (UQK.gl || UQK.fail) return UQK.gl;
  try {
    const cv = document.createElement('canvas');
    const gl = cv.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true, alpha: true });
    if (!gl) throw new Error('no webgl');
    const mk = (type, src) => {
      const sh = gl.createShader(type);
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error('shader');
      return sh;
    };
    const pr = gl.createProgram();
    gl.attachShader(pr, mk(gl.VERTEX_SHADER,
      'attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}'));
    gl.attachShader(pr, mk(gl.FRAGMENT_SHADER,
      'precision mediump float;uniform sampler2D t;uniform vec3 kc;uniform float sim,bl,sp;varying vec2 v;' +
      'void main(){vec4 c=texture2D(t,v);vec3 d=c.rgb-kc;float df=sqrt(dot(d,d)/3.);' +
      'float a=bl>.0001?clamp((df-sim)/bl,0.,1.):step(sim,df);' +
      'if(sp>.5&&sp<1.5)c.g=min(c.g,max(c.r,c.b));if(sp>1.5)c.b=min(c.b,max(c.r,c.g));' +
      'gl_FragColor=vec4(c.rgb,min(c.a,a));}'));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('link');
    gl.useProgram(pr);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(pr, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    UQK.u = {
      kc: gl.getUniformLocation(pr, 'kc'),
      sim: gl.getUniformLocation(pr, 'sim'),
      bl: gl.getUniformLocation(pr, 'bl'),
      sp: gl.getUniformLocation(pr, 'sp'),
    };
    UQK.gl = gl;
    UQK.cv = cv;
  } catch {
    UQK.fail = true;
  }
  return UQK.gl;
}

export function keyMedia(im, key) {
  const P = parseKey(key);
  const iw = im?.videoWidth || im?.naturalWidth || 0;
  const ih = im?.videoHeight || im?.naturalHeight || 0;
  if (!P || !iw || !ih) return im;
  const isV = im.tagName === 'VIDEO';
  if (isV && im.readyState < 2) return im;
  const anim = isV || /\.gif$/i.test(im.src || '');
  const gl = anim ? getKeyGL() : null;
  const cap = anim && !gl ? 240 : 640;
  const s = Math.min(1, cap / Math.max(iw, ih));
  const w = Math.max(1, Math.round(iw * s)), h = Math.max(1, Math.round(ih * s));
  if (gl) {
    const cv = UQK.cv;
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    gl.viewport(0, 0, w, h);
    try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im); } catch { return im; }
    gl.uniform3f(UQK.u.kc, P.r / 255, P.g / 255, P.b / 255);
    gl.uniform1f(UQK.u.sim, P.sim);
    gl.uniform1f(UQK.u.bl, P.bl);
    gl.uniform1f(UQK.u.sp, P.sp);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return cv;
  }
  const ck = anim ? null : `${im.src}|${JSON.stringify(P)}|${w}`;
  if (ck && UQK.cache.has(ck)) return UQK.cache.get(ck);
  const c = anim ? (UQK.tmp = UQK.tmp || document.createElement('canvas')) : document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.clearRect(0, 0, w, h);
  x.drawImage(im, 0, 0, w, h);
  try {
    const d = x.getImageData(0, 0, w, h);
    keyCpuPixels(d.data, P);
    x.putImageData(d, 0, 0);
  } catch { return im; }
  if (ck) {
    if (UQK.cache.size >= 16) UQK.cache.delete(UQK.cache.keys().next().value);
    UQK.cache.set(ck, c);
  }
  return c;
}

// 3x3 average eyedropper directly off un-keyed source image/video
export function sampleEyedropper(im, u, v) {
  const iw = im?.videoWidth || im?.naturalWidth || 0;
  const ih = im?.videoHeight || im?.naturalHeight || 0;
  if (!iw || !ih) return null;
  const s = Math.min(1, 1024 / Math.max(iw, ih));
  const w = Math.max(1, Math.round(iw * s)), h = Math.max(1, Math.round(ih * s));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(im, 0, 0, w, h);
  const px = Math.max(0, Math.min(w - 1, Math.floor(u * w)));
  const py = Math.max(0, Math.min(h - 1, Math.floor(v * h)));
  const x0 = Math.max(0, px - 1), y0 = Math.max(0, py - 1);
  let d;
  try { d = x.getImageData(x0, y0, Math.min(3, w - x0), Math.min(3, h - y0)).data; } catch { return null; }
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3] < 128) continue;
    r += d[i]; g += d[i + 1]; b += d[i + 2]; n++;
  }
  if (!n) return null;
  const hx = (t) => Math.round(t / n).toString(16).padStart(2, '0');
  return `#${hx(r)}${hx(g)}${hx(b)}`.toLowerCase();
}

// ---------- Typography & Layout Helpers ----------
function hexA(h, a) {
  const s = (h || '#000000').replace('#', '');
  return `rgba(${parseInt(s.slice(0, 2), 16)},${parseInt(s.slice(2, 4), 16)},${parseInt(s.slice(4, 6), 16)},${a})`;
}

function layoutWords(ctx, words, maxw) {
  const sp = ctx.measureText(' ').width;
  const lines = [[]];
  let lw = 0;
  const tot = words.reduce((a, w) => a + ctx.measureText(w.t).width, 0) + sp * Math.max(0, words.length - 1);
  let lim = maxw;
  if (tot > lim) lim = Math.min(lim, tot / Math.ceil(tot / lim) + sp * 1.5);
  for (const w of words) {
    const ww = ctx.measureText(w.t).width;
    if (lines.at(-1).length && lw + sp + ww > lim) { lines.push([]); lw = 0; }
    lines.at(-1).push({ ...w, width: ww });
    lw += (lines.at(-1).length > 1 ? sp : 0) + ww;
  }
  return { lines, sp };
}

function drawWords(ctx, t, words, an, y, opt = {}) {
  const px = t.size * 0.84 * PK;
  ctx.font = `${t.italic ? 'italic ' : ''}900 ${px}px '${t.font}', sans-serif`;
  try { ctx.letterSpacing = `${(t.spacing || 0) * PK}px`; } catch { /* older browser */ }
  const { lines, sp } = layoutWords(ctx, words, (1080 - 240) * PK);
  const lh = px * 1.18;
  const H_ = lines.length * lh;
  let y0 = an === 8 ? y * PK : an === 2 ? y * PK - H_ : y * PK - H_ / 2;
  if (opt.dy) y0 += opt.dy * PK;
  ctx.textBaseline = 'top';
  ctx.lineJoin = 'round';
  lines.forEach((ln, i) => {
    const tw = ln.reduce((a, w) => a + w.width, 0) + sp * Math.max(0, ln.length - 1);
    let x = PW / 2 - tw / 2;
    const yy = y0 + i * lh;
    if (t.box) {
      ctx.save();
      ctx.fillStyle = hexA(t.box_color, (t.box_opacity || 70) / 100);
      const pad = Math.max(6, t.size / 4) * PK;
      const a = Math.min(1, ...ln.map((w) => w.alpha ?? 1));
      ctx.globalAlpha = a > 0 ? 1 : 0;
      const r = 8 * PK;
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(x - pad, yy - pad * 0.6, tw + 2 * pad, lh + pad * 0.6, r);
      else ctx.rect(x - pad, yy - pad * 0.6, tw + 2 * pad, lh + pad * 0.6);
      ctx.fill();
      ctx.restore();
    }
    for (const w of ln) {
      if ((w.alpha ?? 1) <= 0) { x += w.width + sp; continue; }
      ctx.save();
      ctx.globalAlpha = (w.alpha ?? 1) * (opt.alpha != null ? opt.alpha : 1);
      const s = (w.scale || 1) * (opt.scale || 1);
      const cxw = x + w.width / 2, cyw = yy + lh / 2;
      ctx.translate(cxw, cyw); ctx.scale(s, s); ctx.translate(-cxw, -cyw);
      if (t.glow && !t.box) {
        ctx.save();
        ctx.shadowColor = hexA(t.glow_color || '#000000', 0.85);
        ctx.shadowBlur = 26 * PK;
        ctx.lineWidth = Math.max(6, t.size * 0.18) * PK * 2;
        ctx.strokeStyle = hexA(t.glow_color || '#000000', 0.55);
        ctx.strokeText(w.t, x, yy);
        ctx.restore();
      }
      if (t.shadow && !t.box) {
        ctx.shadowColor = 'rgba(0,0,0,.55)';
        ctx.shadowOffsetX = ctx.shadowOffsetY = t.shadow * PK * 1.2;
      }
      if (t.outline > 0 && !t.box) {
        ctx.lineWidth = t.outline * 2 * PK * 1.1;
        ctx.strokeStyle = t.outline_color || '#000';
        ctx.strokeText(w.t, x, yy);
        ctx.shadowColor = 'transparent';
      }
      ctx.fillStyle = w.color || t.color;
      ctx.fillText(w.t, x, yy);
      ctx.restore();
      x += w.width + sp;
    }
  });
  try { ctx.letterSpacing = '0px'; } catch { /* ignore */ }
  return lines.length;
}

function titleWords(t, raw) {
  const out = [];
  applyCase(raw, t.case).split(/(\*[^*]+\*)/).forEach((part) => {
    if (!part) return;
    const acc = /^\*.*\*$/.test(part);
    part.replace(/\*/g, '').split(/\s+/).filter(Boolean).forEach((w) => out.push({ t: w, color: acc ? t.accent : t.color }));
  });
  return out;
}

// ---------- Live Preview Controller ----------
export function createUqPreview() {
  const state = {
    phase: 'main',
    flash: 0,
    hookAt: 6.2,
    parts: null,
    pkey: '',
    noise: null,
    ball: { x: 270, y: 300, vx: 4, vy: 0 },
    pz: null,
    pzDone: false,
    ovRect: null,
    ovIm: null,
    pzRect: null,
    pzIm: null,
    media: {},
    offscreen: null,
  };

  function getMedia(key, url, isVid) {
    if (state.media[key] && state.media[key].dataset?.src === url) return state.media[key];
    const el = isVid ? document.createElement('video') : new Image();
    el.dataset.src = url;
    if (isVid) {
      el.muted = true; el.loop = true; el.playsInline = true; el.preload = 'auto';
    }
    el.src = url;
    if (isVid) el.play().catch(() => {});
    state.media[key] = el;
    return el;
  }

  function getParts(pp) {
    const key = JSON.stringify(pp);
    if (state.pkey === key && state.parts) return state.parts;
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const n = Math.max(1, Math.min(300, pp.count | 0));
    const spd = Math.max(0, Math.min(100, pp.speed));
    const conf = ['#ff5050', '#ffd246', '#50c8ff', '#82ff82', '#f078ff'];
    const dirs = ['down', 'up', 'left', 'right'];
    const arr = [];
    for (let i = 0; i < n; i++) {
      const k = 1 + Math.floor(rnd() * (1 + spd / 25));
      let d = pp.dir === 'random' ? dirs[Math.floor(rnd() * 4)] : pp.dir;
      if (pp.type === 'sparks' && d === 'down') d = 'up';
      arr.push({
        x: rnd(), y: rnd(), k: spd > 0 ? k : 0, d,
        sw: 1 + Math.floor(rnd() * 3), ph: rnd() * 6.283, amp: 4 + rnd() * 14,
        r: Math.max(1, pp.size) / 2 * (0.6 + rnd() * 0.8) * (pp.type === 'bokeh' ? 3 : 1),
        tw: 1 + Math.floor(rnd() * 4), rot: [-2, -1, 1, 2][Math.floor(rnd() * 4)],
        c: pp.type === 'confetti' ? conf[Math.floor(rnd() * 5)] : pp.color,
      });
    }
    state.pkey = key;
    state.parts = arr;
    return arr;
  }

  function drawBall(ctx, x, y, w, h, time) {
    ctx.save();
    ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.fillStyle = '#0c0b16'; ctx.fillRect(x, y, w, h);
    const cx = x + w / 2, cy = y + h / 2;
    for (let i = 0; i < 7; i++) {
      const r = (18 + i * 16) * w / 270;
      ctx.strokeStyle = `hsl(${(i * 45 + time * 40) % 360},90%,60%)`;
      ctx.lineWidth = 4 * w / 270;
      const a0 = time * (0.6 + i * 0.15) * (i % 2 ? 1 : -1);
      ctx.beginPath(); ctx.arc(cx, cy, r, a0 + 0.5, a0 + 6.283 - 0.1); ctx.stroke();
    }
    const b = state.ball;
    b.vy += 0.25; b.x += b.vx; b.y += b.vy;
    const R = 10 * w / 270, rr = (18 + 6 * 16) * w / 270 - R;
    const dx = b.x - cx, dy = b.y - cy, d = Math.hypot(dx, dy);
    if (d > rr) {
      const nx = dx / d, ny = dy / d, dot = b.vx * nx + b.vy * ny;
      b.vx = (b.vx - 2 * dot * nx) * 1.01; b.vy = (b.vy - 2 * dot * ny) * 1.01;
      b.x = cx + nx * rr; b.y = cy + ny * rr;
    }
    if (Math.hypot(b.vx, b.vy) > 12) { b.vx *= 0.9; b.vy *= 0.9; }
    ctx.fillStyle = '#fff'; ctx.shadowColor = '#fff'; ctx.shadowBlur = 14;
    ctx.beginPath(); ctx.arc(b.x, b.y, R, 0, 6.283); ctx.fill();
    ctx.restore();
  }

  function drawParticles(ctx, pp, L, time) {
    const arr = getParts(pp);
    const t = (time % 10) / 10;
    const typ = pp.type;
    let ry = 0, rh = PH;
    if (pp.layer === 'game') { ry = L.bot[1] * PK; rh = L.bot[3] * PK; }
    ctx.save();
    ctx.beginPath(); ctx.rect(0, ry, PW, rh); ctx.clip();
    for (const q of arr) {
      const mv = q.k * t;
      let x = q.x, y = q.y;
      if (q.d === 'down') y = (y + mv) % 1;
      else if (q.d === 'up') y = ((y - mv) % 1 + 1) % 1;
      else if (q.d === 'left') x = ((x - mv) % 1 + 1) % 1;
      else x = (x + mv) % 1;
      const sway = q.amp * Math.sin(6.283 * q.sw * t + q.ph) * (['snow', 'dust', 'bokeh', 'confetti'].includes(typ) ? 1 : 0.3);
      const px = x * PW + ((q.d === 'down' || q.d === 'up') ? sway : 0);
      const py = y * PH + ((q.d === 'left' || q.d === 'right') ? sway : 0);
      let a = pp.opacity / 100;
      if (['stars', 'sparks', 'dust'].includes(typ)) a *= 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(6.283 * q.tw * t + q.ph));
      ctx.globalAlpha = a; ctx.fillStyle = q.c; ctx.strokeStyle = q.c;
      if (typ === 'confetti') {
        ctx.save(); ctx.translate(px, py); ctx.rotate((360 * q.rot * t + q.ph * 57) * Math.PI / 180);
        ctx.fillRect(-q.r * 1.2, -q.r * 0.6, q.r * 2.4, q.r * 1.2); ctx.restore();
      } else if (typ === 'stars') {
        const Lr = q.r * 2.6; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(px - Lr, py); ctx.lineTo(px + Lr, py); ctx.moveTo(px, py - Lr); ctx.lineTo(px, py + Lr); ctx.stroke();
        ctx.beginPath(); ctx.arc(px, py, Math.max(1, q.r * 0.7), 0, 6.283); ctx.fill();
      } else {
        ctx.shadowColor = q.c; ctx.shadowBlur = typ === 'bokeh' ? q.r * 2 : typ === 'snow' ? 2 : q.r * 1.5;
        ctx.beginPath(); ctx.arc(px, py, Math.max(0.8, q.r), 0, 6.283); ctx.fill();
        ctx.shadowBlur = 0;
      }
    }
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  function restart(video, preset) {
    if (!video) return;
    for (const m of Object.values(state.media)) {
      if (m.tagName === 'VIDEO') { try { m.pause(); m.currentTime = 0; } catch { /* ignore */ } }
    }
    state.pz = null;
    state.pzDone = false;
    state.flash = 0;
    state.ball = { x: 270, y: 300, vx: 4, vy: 0 };
    state.phase = preset?.fx?.hook?.on ? 'hook' : 'main';
    video.currentTime = state.phase === 'hook' ? state.hookAt : 0;
    video.play().catch(() => {});
  }

  function renderFrame(ctx, video, rawPreset, { sample, underList = [], pickMode = null, safeZone = false } = {}) {
    if (!ctx || !rawPreset) return;
    const NC = rawPreset.layout?.mode === 'nocam';
    const p = effectiveUqPreset(rawPreset);
    const L = computeUqLayout(p);
    const fx = p.fx, f2 = p.fx2;
    const dur = (video && video.duration && Number.isFinite(video.duration)) ? video.duration : 12;

    const hk = fx.hook.on;
    const speed = fx.speed.on
      ? (fx.speed.dir === 'slow' ? 1 - fx.speed.max / 100 : fx.speed.dir === 'fast' ? 1 + fx.speed.max / 100 : 1 + (fx.speed.min + fx.speed.max) / 200)
      : 1;
    if (video && video.readyState >= 2) {
      if (Math.abs(video.playbackRate - speed) > 0.005) video.playbackRate = Math.max(0.5, Math.min(2, speed));
      if (state.phase === 'hook' && video.currentTime - state.hookAt >= fx.hook.dur) {
        state.phase = 'main'; video.currentTime = 0; state.flash = performance.now();
      }
      if (state.phase === 'hook' && !hk) { state.phase = 'main'; video.currentTime = 0; }
      if (!state.pz && (video.ended || video.currentTime >= dur - 0.06)) {
        if (hk) { state.phase = 'hook'; video.currentTime = Math.min(dur - fx.hook.dur - 0.2, state.hookAt); }
        else video.currentTime = 0;
        state.pzDone = false;
        video.play().catch(() => {});
      }
    }

    const st = video ? video.currentTime : 0;
    const inHook = state.phase === 'hook';
    ctx.fillStyle = '#09090f';
    ctx.fillRect(0, 0, PW, PH);

    if (!video || video.readyState < 2) {
      ctx.fillStyle = '#9ca3af'; ctx.font = '14px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('Generating sample preview…', PW / 2, PH / 2);
      ctx.textAlign = 'left';
      return;
    }

    if (!state.offscreen) state.offscreen = document.createElement('canvas');
    state.offscreen.width = PW;
    state.offscreen.height = L.hc * PK;
    const c = state.offscreen.getContext('2d');
    const hueD = f2.hue.on ? (f2.hue.min + f2.hue.max) / 2 : 0;
    let g = (fx.grade.on ? `contrast(${1 + fx.grade.contrast / 100}) saturate(${1 + fx.grade.saturation / 100}) brightness(${1 + fx.grade.brightness / 100})` : '')
      + (hueD ? ` hue-rotate(${hueD}deg)` : '');
    if (!g) g = 'none';
    c.filter = g;

    const fc = sample?.facecam || { x: 1380, y: 40, w: 500, h: 320 };
    let camB = [fc.w, fc.h, fc.x, fc.y];
    if (NC) {
      const a = 1080 / L.camh, z = Math.max(0.6, (p.layout.screen_zoom || 100) / 100);
      const h = Math.min(1080, 1920 / a) / z, w = h * a;
      const fxP = (p.layout.scr_x ?? 50) / 100, fyP = (p.layout.scr_y ?? 50) / 100;
      camB = [w, h, Math.max(0, (1920 - w) * fxP), Math.max(0, (1080 - h) * fyP)];
    }

    const cr = [0, (L.top ? 0 : L.both) * PK, PW, L.camh * PK];
    const br = [0, (L.top ? L.camh : 0) * PK, PW, L.both * PK];

    // Bottom slot
    if (NC || p.layout.bottom === 'ball') {
      c.filter = 'none';
      const pickPool = p.layout.zl_src === 'pick' && p.layout.zl_ids.length
        ? underList.filter((u) => p.layout.zl_ids.includes(u.id))
        : underList.filter((u) => u.enabled !== false);
      const it = pickPool[0] || underList[0];
      if (it) {
        const zv = getMedia(`zl:${it.id}`, `/api/under/media?id=${encodeURIComponent(it.id)}`, true);
        if (zv.readyState >= 2) {
          if (zv.paused) zv.play().catch(() => {});
          const vw = zv.videoWidth, vh = zv.videoHeight, k = Math.max(br[2] / vw, br[3] / vh);
          const sw = br[2] / k, sh = br[3] / k;
          c.drawImage(zv, (vw - sw) / 2, (vh - sh) / 2, sw, sh, ...br);
        } else drawBall(c, ...br, performance.now() / 1000);
      } else drawBall(c, ...br, performance.now() / 1000);
      c.filter = g;
    } else {
      const z = Math.max(0.6, (p.layout.screen_zoom || 100) / 100);
      let ch = Math.min(1080, 1080 / z), cw = ch * 1080 / L.both;
      if (cw > 1920) { cw = 1920; ch = cw * L.both / 1080; }
      const fxP = (p.layout.scr_x ?? 50) / 100, fyP = (p.layout.scr_y ?? 50) / 100;
      c.drawImage(video, (1920 - cw) * fxP, (1080 - ch) * fyP, cw, ch, ...br);
    }

    // Top / Webcam slot
    let [sw, sh, sx, sy] = camB;
    if (fx.stretch.on) {
      const f = 1 + (fx.stretch.min + fx.stretch.max) / 200;
      const ax = fx.stretch.axis === 'h' ? 'h' : 'w';
      if (ax === 'w') { const n = sw / f; sx += (sw - n) / 2; sw = n; }
      else { const n = sh / f; sy += (sh - n) / 2; sh = n; }
    }
    let zCam = 1;
    if (fx.cam_zoom.on && !inHook) {
      const ph = st % 4.5;
      const zz = fx.cam_zoom.scale / 100;
      const k = Math.max(0, Math.min(1, Math.min((ph - 1.8) / 0.25, (3.0 - ph) / 0.25)));
      zCam = 1 + zz * k;
    }
    const cwP = L.cw * PK, dyP = L.dy * PK;
    if (L.cw < 1080) {
      c.save();
      c.filter = `${g !== 'none' ? `${g} ` : ''}blur(12px) brightness(0.88)`;
      const bh = cr[3], k = Math.max(PW / camB[0], bh / camB[1]), vw = PW / k, vh = bh / k;
      c.drawImage(video, camB[2] + (camB[0] - vw) / 2, camB[3] + (camB[1] - vh) / 2, vw, vh, 0, cr[1], PW, bh);
      c.restore();
      c.filter = g;
    }
    const zw = cwP * zCam, zh = cr[3] * zCam;
    const zx = (PW - zw) / 2, zy = L.top ? dyP : (L.hc * PK - zh + dyP);
    c.drawImage(video, sx, sy, sw, sh, zx, zy, zw, zh);
    c.filter = 'none';

    // Compose onto 9:16 canvas with 3:4 bars, mirror, rotation, zoom, hook zoom/B&W
    ctx.save();
    if (inHook) {
      const th = Math.max(0, st - state.hookAt);
      const sc = 1 + (fx.hook.zoom / 100) * Math.min(1, th / Math.max(0.2, fx.hook.dur));
      ctx.translate(PW / 2, PH / 2); ctx.scale(sc, sc); ctx.translate(-PW / 2, -PH / 2);
      if (fx.hook.bw) ctx.filter = 'grayscale(1)';
    }
    const y0 = L.y0 * PK;
    if (L.hc !== 1920) {
      if (p.layout.bars === 'blur') {
        ctx.save(); ctx.filter = `${ctx.filter !== 'none' ? `${ctx.filter} ` : ''}blur(18px) brightness(0.85)`;
        const s = PH / (L.hc * PK);
        ctx.drawImage(state.offscreen, (PW - PW * s) / 2, 0, PW * s, PH);
        ctx.restore();
      } else {
        ctx.fillStyle = p.layout.bars === 'color' ? (p.layout.bar_color || '#000') : '#000';
        ctx.fillRect(0, 0, PW, PH);
      }
    }
    {
      const rot = f2.rotate.on ? ((f2.rotate.min + f2.rotate.max) / 2) * Math.PI / 180 : 0;
      const zf = f2.zoom.on ? 1 + (f2.zoom.min + f2.zoom.max) / 200 : 1;
      const hcP = L.hc * PK;
      const need = rot ? Math.cos(rot) + Math.sin(rot) * Math.max(PW / hcP, hcP / PW) : 1;
      const zz = Math.max(zf, need);
      ctx.save();
      ctx.beginPath(); ctx.rect(0, y0, PW, hcP); ctx.clip();
      ctx.translate(PW / 2, y0 + hcP / 2); ctx.rotate(rot); ctx.scale(zz * (fx.mirror ? -1 : 1), zz);
      ctx.drawImage(state.offscreen, -PW / 2, -hcP / 2);
      ctx.restore();
    }

    if (p.particles.on) drawParticles(ctx, p.particles, L, performance.now() / 1000);

    // Overlay banner
    const ov = p.overlay;
    state.ovRect = null;
    state.ovIm = null;
    if ((ov.on || pickMode === 'overlay') && ov.file) {
      const isV = /\.(mp4|webm|mov)$/i.test(ov.file);
      const im = getMedia(`ov:${ov.file}`, `/api/uq/asset?file=${encodeURIComponent(ov.file)}`, isV);
      state.ovIm = im;
      const iw = im.videoWidth || im.naturalWidth || 0;
      const ih = im.videoHeight || im.naturalHeight || 0;
      const tt = inHook ? 0 : st / speed;
      const show = pickMode === 'overlay' || (ov.to > ov.from ? tt >= ov.from && tt <= ov.to : tt >= (ov.from || 0));
      if (iw && ih && show) {
        const w = 1080 * ov.size / 100 * PK, h = w * ih / iw, m = (ov.margin || 0) * PK;
        const pos = ov.pos || 'tr';
        let x = pos[1] === 'l' ? m : pos[1] === 'r' ? PW - w - m : (PW - w) / 2;
        let y = pos[0] === 't' ? m + 120 * PK : pos[0] === 'b' ? PH - h - m - 260 * PK : (PH - h) / 2;
        if (pos === 'custom') { x = (PW - w) * (+ov.x || 0) / 100; y = (PH - h) * (+ov.y || 0) / 100; }
        state.ovRect = [x, y, w, h];
        ctx.globalAlpha = ov.opacity / 100;
        ctx.drawImage(keyMedia(im, ov.key), x, y, w, h);
        ctx.globalAlpha = 1;
      }
    }

    // Light Leaks
    if (f2.leaks.on) {
      const t = performance.now() / 1000 * (0.2 + f2.leaks.speed / 60);
      const cols = {
        warm: ['255,140,40', '255,80,60', '255,200,90'],
        pink: ['255,80,170', '200,90,255', '255,120,140'],
        blue: ['60,140,255', '80,220,255', '150,110,255'],
      };
      const cs = cols[f2.leaks.color] || [...cols.warm, ...cols.pink, ...cols.blue];
      const a = f2.leaks.amount / 100;
      ctx.save(); ctx.globalCompositeOperation = 'screen';
      [[0, 0.3, 0], [1, 0.7, 1.7], [0.5, 0, 3.1], [0.5, 1, 4.4]].forEach((e, i) => {
        const u = 0.5 + 0.5 * Math.sin(t * (1 + i % 2) + e[2]);
        const vv = 0.5 + 0.5 * Math.sin(t * 0.8 * (1 + (i + 1) % 2) + e[2] * 1.3);
        const x = (e[0] === 0.5 ? u : e[0]) * PW, y = (e[1] === 0.3 || e[1] === 0.7 ? vv : e[1]) * PH;
        const r = PW * (0.45 + 0.15 * Math.sin(t + i));
        const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, `rgba(${cs[i % cs.length]},${0.75 * a})`);
        gr.addColorStop(1, `rgba(${cs[i % cs.length]},0)`);
        ctx.fillStyle = gr; ctx.fillRect(0, 0, PW, PH);
      });
      ctx.restore();
    }

    // Vignette, Film Grain, Frame Border
    if (f2.vignette.on) {
      const a = Math.min(1, f2.vignette.amount / 100);
      const gr = ctx.createRadialGradient(PW / 2, PH / 2, PH * 0.25, PW / 2, PH / 2, PH * 0.62);
      gr.addColorStop(0, 'rgba(0,0,0,0)');
      gr.addColorStop(1, `rgba(0,0,0,${0.85 * a})`);
      ctx.fillStyle = gr; ctx.fillRect(0, 0, PW, PH);
    }
    if (f2.grain.on) {
      if (!state.noise) {
        state.noise = [0, 1, 2].map(() => {
          const nc = document.createElement('canvas'); nc.width = PW / 2; nc.height = PH / 2;
          const nctx = nc.getContext('2d'), id = nctx.createImageData(nc.width, nc.height);
          for (let i = 0; i < id.data.length; i += 4) {
            const v = Math.random() * 255; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255;
          }
          nctx.putImageData(id, 0, 0);
          return nc;
        });
      }
      ctx.save(); ctx.globalAlpha = Math.min(0.5, f2.grain.amount / 45);
      ctx.globalCompositeOperation = 'overlay';
      ctx.drawImage(state.noise[Math.floor(performance.now() / 40) % 3], 0, 0, PW, PH);
      ctx.restore();
    }
    if (f2.border.on) {
      ctx.strokeStyle = f2.border.color;
      ctx.lineWidth = f2.border.size * PK * 2;
      ctx.strokeRect(0, 0, PW, PH);
    }

    // Hook Title
    let titleLines = 0;
    if (p.title.on) {
      const tt = inHook ? 10 : st;
      const [an, y] = uqTextAnchor('title', p.title, L, false);
      let ws = titleWords(p.title, sample?.hook || 'WAIT FOR THE *INSANE* ENDING');
      const opt = {}, a = p.title.anim;
      if (a === 'fade') opt.alpha = Math.min(1, tt / 0.35);
      if (a === 'pop') opt.scale = tt < 0.16 ? 0.4 + 0.72 * (tt / 0.16) : tt < 0.26 ? 1.12 - 0.12 * ((tt - 0.16) / 0.1) : 1;
      if (a === 'slide') { opt.dy = 90 * (1 - Math.min(1, tt / 0.3)); opt.alpha = Math.min(1, tt / 0.2); }
      if (a === 'bounce') opt.dy = -160 * (1 - Math.min(1, tt / 0.32));
      if (a === 'typewriter') {
        const tot = ws.reduce((acc, w) => acc + w.t.length + 1, 0);
        const step = Math.min(0.06, 0.9 / Math.max(tot, 1));
        let left = Math.floor(tt / step) + 1;
        ws = ws.map((w) => {
          const vis = Math.max(0, Math.min(w.t.length, left));
          left -= w.t.length + 1;
          return { ...w, alpha: vis > 0 ? 1 : 0, t: vis >= w.t.length ? w.t : w.t.slice(0, vis) };
        });
      }
      titleLines = drawWords(ctx, p.title, ws, an, y, opt);
    }

    // Subtitles
    if (p.subs.on && sample?.words?.length) {
      const s = p.subs;
      const words = sample.words.map((w) => ({
        word: applyCase(s.censor ? maskProfanityWord(w.word) : w.word, s.case),
        start: w.start, end: w.end,
      }));
      const chs = chunkUqWords(words, s.anim === 'word' ? 1 : Math.max(1, Math.min(6, s.words || 3)));
      let ci = -1, endAll = 0;
      for (let i = 0; i < chs.length; i++) {
        let e = chs[i].at(-1).end + 0.18;
        if (i + 1 < chs.length) e = Math.min(e, chs[i + 1][0].start);
        if (st >= chs[i][0].start && st < e) { ci = i; endAll = e; break; }
      }
      if (ci >= 0) {
        const ch = chs[ci];
        const [an, y] = uqTextAnchor('subs', s, L, p.title.on, titleLines || 1, p.title.size);
        let k = ch.findIndex((w, j) => st >= w.start && (j + 1 >= ch.length || st < ch[j + 1].start));
        if (k < 0) k = 0;
        const opt = {};
        const ws = ch.map((w) => ({ t: s.case === 'upper' ? w.word.replace(/[.?!,]+$/, '') : w.word, color: s.color }));
        if (s.anim === 'karaoke') ws.forEach((w, j) => { w.color = j === k ? s.hl : j < k ? s.color : s.dim; });
        if (s.anim === 'highlight') ws[k].color = s.hl;
        if (s.anim === 'pop') { ws[k].color = s.hl; const dt = st - ch[k].start; ws[k].scale = dt < 0.14 ? 1.22 - 0.22 * (dt / 0.14) : 1; }
        if (s.anim === 'typewriter') ws.forEach((w, j) => { w.alpha = j <= k ? 1 : 0; if (j === k) w.color = s.hl; });
        if (s.anim === 'word') { ws[0].color = s.hl; const dt = st - ch[0].start; opt.scale = dt < 0.11 ? 0.72 + 0.32 * (dt / 0.11) : 1; }
        if (s.anim === 'fade') opt.alpha = Math.min(1, (st - ch[0].start) / 0.14, (endAll - st) / 0.1);
        if (s.anim === 'bounce') { opt.dy = 42 * (1 - Math.min(1, (st - ch[0].start) / 0.18)); opt.alpha = Math.min(1, (st - ch[0].start) / 0.09); }
        drawWords(ctx, s, ws, an, y, opt);
      }
    }
    ctx.restore();

    // Progress Bar
    if (f2.progress.on) {
      const fr = Math.max(0, Math.min(1, inHook ? 0 : st / Math.max(1, dur)));
      const hh = f2.progress.size * PK;
      ctx.fillStyle = f2.progress.color;
      ctx.fillRect(0, f2.progress.pos === 'top' ? 0 : PH - hh, PW * fr, hh);
    }

    // Pause Banner Freeze Preview
    const pz = p.pause;
    state.pzRect = null;
    state.pzIm = null;
    const pzPick = pickMode === 'pause';
    if ((pz.on || pzPick) && pz.file && (!inHook || pzPick)) {
      const isV = /\.(mp4|webm|mov)$/i.test(pz.file);
      const im = getMedia(`pz:${pz.file}`, `/api/uq/asset?file=${encodeURIComponent(pz.file)}`, isV);
      const now = performance.now();
      if (pzPick) {
        if (isV && im.paused) im.play().catch(() => {});
        const iw = im.videoWidth || im.naturalWidth, ih = im.videoHeight || im.naturalHeight;
        if (iw && ih) {
          const w = PW * pz.size / 100, h = w * ih / iw;
          if (pz.bg !== 'none') { ctx.fillStyle = 'rgba(0,0,0,.45)'; ctx.fillRect(0, 0, PW, PH); }
          state.pzIm = im; state.pzRect = [(PW - w) / 2, (PH - h) / 2, w, h];
          ctx.drawImage(keyMedia(im, pz.key), ...state.pzRect);
        }
      } else {
        if (!state.pz && !state.pzDone && st >= resolvePauseAt(pz, dur)) {
          let D = +pz.dur || 3;
          if (isV && im.duration) D = Math.min(D, im.duration);
          state.pz = { until: now + D * 1000, D };
          video.pause();
          if (isV) { im.currentTime = 0; im.muted = video.muted; im.play().catch(() => {}); }
        }
        if (state.pz) {
          if (now >= state.pz.until) {
            state.pz = null; state.pzDone = true;
            if (isV) im.pause();
            video.play().catch(() => {});
          } else {
            const left = (state.pz.until - now) / 1000;
            const k = state.pz.D - left;
            const al = Math.min(1, k / 0.2, left / 0.2);
            if (pz.bg === 'dim') { ctx.fillStyle = 'rgba(0,0,0,.48)'; ctx.fillRect(0, 0, PW, PH); }
            else if (pz.bg === 'blur') { ctx.save(); ctx.filter = 'blur(10px) brightness(0.85)'; ctx.drawImage(ctx.canvas, 0, 0); ctx.restore(); }
            const iw = im.videoWidth || im.naturalWidth, ih = im.videoHeight || im.naturalHeight;
            if (iw && ih) {
              const w = PW * pz.size / 100, h = w * ih / iw;
              state.pzIm = im; state.pzRect = [(PW - w) / 2, (PH - h) / 2, w, h];
              ctx.globalAlpha = al; ctx.drawImage(keyMedia(im, pz.key), ...state.pzRect); ctx.globalAlpha = 1;
              ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = '12px system-ui';
              ctx.fillText(`Pause banner ${left.toFixed(1)}s`, 10, PH - 10);
            }
          }
        }
      }
    }

    // Hook flash & badge
    if (state.flash && fx.hook.flash) {
      const d = (performance.now() - state.flash) / 1000;
      if (d < 0.18) { ctx.fillStyle = `rgba(255,255,255,${1 - d / 0.18})`; ctx.fillRect(0, 0, PW, PH); }
    }
    if (inHook) {
      ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.62)'; ctx.fillRect(10, 10, 128, 24);
      ctx.fillStyle = '#fff'; ctx.font = '600 12px system-ui'; ctx.fillText('HOOK: intro cut', 18, 26); ctx.restore();
    }
    if (pickMode) {
      ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.78)'; ctx.fillRect(0, PH - 46, PW, 46);
      ctx.fillStyle = '#ffe600'; ctx.font = '600 15px system-ui'; ctx.textAlign = 'center';
      ctx.fillText('Eyedropper: click banner background (Esc to cancel)', PW / 2, PH - 18); ctx.restore();
    }
    if (safeZone) {
      ctx.save();
      ctx.fillStyle = 'rgba(255,60,90,.16)';
      ctx.fillRect(0, 0, PW, 150 * PK);
      ctx.fillRect(0, PH - 330 * PK, PW, 330 * PK);
      ctx.fillRect(PW - 140 * PK, 150 * PK, 140 * PK, PH - 480 * PK);
      ctx.strokeStyle = 'rgba(255,90,110,.55)'; ctx.setLineDash([6, 4]);
      ctx.strokeRect(0, 150 * PK, PW - 140 * PK, PH - 480 * PK);
      ctx.restore();
    }
  }

  return { state, renderFrame, restart };
}

// ---------- Smart Tasteful Style Randomizer (never touches uploaded files or metadata strip) ----------
function hsl2hex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))).toString(16).padStart(2, '0');
  return `#${f(0)}${f(8)}${f(4)}`;
}

export function randomizeUqPreset(cur, fonts = []) {
  const p = JSON.parse(JSON.stringify(cur || DEFAULT_UQ_PRESET));
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const col = (l) => hsl2hex(Math.floor(Math.random() * 360), 70 + Math.floor(Math.random() * 25), l);
  const fontNames = fonts.length ? fonts.map((f) => f.name) : ['Montserrat Black', 'Rubik Black', 'Anton', 'Unbounded Black', 'Oswald Bold'];
  const f1 = pick(fontNames), f2 = Math.random() < 0.6 ? f1 : pick(fontNames);

  p.layout.cam_share = pick([28, 32, 35, 38, 42, 46]);
  if (p.layout.mode !== 'nocam') p.layout.cam_w = pick([75, 85, 92, 100, 100]);

  const accent = col(58);
  Object.assign(p.title, {
    on: true, font: f1, size: 54 + Math.floor(Math.random() * 26), color: '#ffffff', accent,
    case: pick(['upper', 'upper', 'sentence']), anim: pick(['pop', 'slide', 'bounce', 'fade', 'typewriter']),
    outline: 3 + Math.floor(Math.random() * 5), outline_color: '#000000',
    glow: Math.random() < 0.4, glow_color: accent, box: Math.random() < 0.25,
  });
  Object.assign(p.subs, {
    on: true, font: f2, size: 52 + Math.floor(Math.random() * 24), color: '#ffffff', hl: accent, dim: '#9ca3af',
    case: pick(['upper', 'upper', 'none']), anim: pick(['pop', 'karaoke', 'highlight', 'word', 'typewriter', 'bounce']),
    words: pick([2, 3, 3, 4]), outline: 3 + Math.floor(Math.random() * 5), outline_color: '#000000',
    glow: Math.random() < 0.35, glow_color: accent, box: Math.random() < 0.2,
  });
  Object.assign(p.fx, {
    pauses: Math.random() < 0.35,
    mirror: Math.random() < 0.25,
    hook: { ...p.fx.hook, on: Math.random() < 0.5, dur: pick([1.5, 2, 2.5]), zoom: 12 + Math.floor(Math.random() * 14), bw: Math.random() < 0.4, flash: true, sfx: true },
    cam_zoom: { on: p.layout.mode !== 'nocam' && Math.random() < 0.6, scale: 10 + Math.floor(Math.random() * 12), count: pick([1, 2, 3]) },
    stretch: { on: p.layout.mode !== 'nocam' && Math.random() < 0.4, min: 6, max: 16, axis: 'random' },
    speed: { on: Math.random() < 0.65, min: 3, max: 8, dir: 'fast' },
    grade: { on: true, contrast: 4 + Math.floor(Math.random() * 12), saturation: 8 + Math.floor(Math.random() * 16), brightness: -2 + Math.floor(Math.random() * 5) },
  });
  Object.assign(p.particles, {
    on: Math.random() < 0.45,
    type: pick(['dust', 'snow', 'sparks', 'bokeh', 'stars']),
    count: 35 + Math.floor(Math.random() * 60),
    opacity: 25 + Math.floor(Math.random() * 35),
    color: Math.random() < 0.5 ? '#ffffff' : accent,
  });
  Object.assign(p.fx2, {
    hue: { on: Math.random() < 0.35, min: 2, max: 8 },
    zoom: { on: Math.random() < 0.5, min: 2, max: 6 },
    rotate: { on: Math.random() < 0.35, min: 0.3, max: 1.2 },
    grain: { on: Math.random() < 0.35, amount: 4 + Math.floor(Math.random() * 8) },
    vignette: { on: Math.random() < 0.45, amount: 20 + Math.floor(Math.random() * 30) },
    sharpen: { on: Math.random() < 0.5, amount: 20 + Math.floor(Math.random() * 30) },
    border: { on: Math.random() < 0.25, size: 6, color: accent },
    progress: { on: Math.random() < 0.55, pos: pick(['top', 'bottom']), size: 8, color: accent },
    leaks: { on: Math.random() < 0.3, amount: 25 + Math.floor(Math.random() * 25), speed: 30, color: pick(['warm', 'pink', 'blue']) },
    pitch: { on: Math.random() < 0.4, min: 0.3, max: 1.0 },
    eq: { on: Math.random() < 0.45 },
    meta: { on: true },
  });
  return p;
}
