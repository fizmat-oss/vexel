import { useEffect, useRef, useState } from 'react';
import { Dices, Download, Pause, Play, Plus, RotateCcw, Sparkles, Trash2, X } from 'lucide-react';
import { api, request } from '../api.js';
import { ErrorText, useAction } from '../ui.jsx';
import {
  W, H, CARDS, CARD_MAP, SCENES, cardParams, randomize,
  newSim, stepSim, drawSim, setBrAsync,
} from '../../shared/satisfyingEngine.js';

const LOOKS = { solid: 'Solid', gradient: 'Gradient', rainbow: 'Rainbow', neon: 'Neon glow', minimal: 'Minimal' };
export const strip = ({ label, ...o }) => o;
let cached = null;

// Ring and growing-ball styles (id -> { label, type, colours, settings }), loaded once.
export function useSplitStyles() {
  const [styles, setStyles] = useState(cached || {});
  useEffect(() => {
    if (!cached) api('/api/under').then((d) => { cached = d.styles; setStyles(d.styles || {}); }).catch(() => {});
  }, []);
  return styles;
}

const Swatch = ({ s }) => (
  <span className="split-swatch" aria-hidden="true" style={{ background: s.background, borderColor: s.border, boxShadow: `inset 0 0 0 3px ${s.background}, inset 0 0 0 5px ${s.borderEnd}` }}>
    <i style={{ background: s.ball }} />
  </span>
);

// Wire Web Worker once for heavy Character Ball in Rings solver (brBuild).
let brWorkerInit = false;
function initBrWorker() {
  if (brWorkerInit || typeof Worker === 'undefined') return;
  brWorkerInit = true;
  const q = [];
  let w = null, cur = null, seq = 0;
  const next = () => {
    if (cur) return;
    let x;
    while ((x = q.shift()) && x.S.dead) x.ok(null);
    if (!x) return;
    if (!w) {
      try {
        w = new Worker(new URL('../workers/satisfyingWorker.js', import.meta.url), { type: 'module' });
        w.onmessage = (e) => { const c = cur; cur = null; if (c && c.id === e.data.id) c.ok(e.data.v); next(); };
        w.onerror = () => { const all = (cur ? [cur] : []).concat(q.splice(0)); cur = null; all.forEach((item) => item.no()); };
      } catch {
        x.no(); return;
      }
    }
    cur = x;
    w.postMessage({ id: x.id, P: x.P, st: x.st });
  };
  setBrAsync((P, st, S) => new Promise((ok, no) => { q.push({ id: ++seq, P, st, S, ok, no }); next(); }));
}

// Legacy custom rings / growing ball control (kept exported for Shorts.jsx backward compatibility).
export function SplitCustom({ value: o, onChange, styles }) {
  const set = (k, v) => onChange({ ...o, [k]: v });
  const range = (k, label, min, max, step, show = (v) => v) => (
    <label>{label}: {show(o[k])}<input type="range" min={min} max={max} step={step} value={o[k]} onChange={(e) => set(k, +e.target.value)} /></label>
  );
  const color = (k, label) => <label className="inline">{label}<input type="color" value={o[k]} onChange={(e) => set(k, e.target.value)} /></label>;
  const two = o.style === 'gradient' || o.style === 'neon';
  return (
    <div className="form compact split-custom">
      <div className="filters" role="radiogroup" aria-label="Type">
        {[['rings', 'Rings', 'rings-neon'], ['grow', 'Growing ball', 'grow-rainbow']].map(([t, l, from]) => (
          <label key={t} className="inline">
            <input type="radio" name="split-type" checked={o.type === t} onChange={() => styles[from] && onChange(strip(styles[from]))} /> {l}
          </label>
        ))}
      </div>
      <label>Look<select value={o.style} onChange={(e) => set('style', e.target.value)}>{Object.entries(LOOKS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <div className="filters">{color('border', two ? 'Border start' : o.style === 'rainbow' ? 'Rainbow starts at' : 'Border')}{two && color('borderEnd', 'Border end')}{color('ball', 'Ball')}{color('background', 'Background')}</div>
      {range('ballSize', 'Ball size', 0.01, 0.1, 0.005, (v) => `${Math.round(v * 1000) / 10}%`)}
      {range('ballSpeed', 'Ball speed', 0.5, 4, 0.1, (v) => `${v}×`)}
      {range('gravity', 'Gravity', 0, 4, 0.1)}
      {o.type === 'rings'
        ? <>{range('ringCount', 'Rings', 1, 80, 1)}{range('gapDegrees', 'Gap in each ring', 15, 75, 1, (v) => `${v}°`)}{range('ringSpin', 'Spin', 0, 240, 5, (v) => `${v}°/s`)}</>
        : <><label className="inline"><input type="checkbox" checked={o.trail} onChange={(e) => set('trail', e.target.checked)} /> Trail (the ball leaves tubes of colour)</label>{range('growthCurve', 'Grows (0 = fast at first, 1 = fast at the end)', 0, 1, 0.05)}{range('borderWidth', 'Circle line', 0.005, 0.05, 0.001, (v) => `${Math.round(v * 1000) / 10}%`)}</>}
    </div>
  );
}

// Thumbnail canvas for one of the 8 studio scene cards.
function SceneThumb({ card }) {
  const ref = useRef(null);
  useEffect(() => {
    let alive = true;
    const render = () => {
      const cv = ref.current;
      if (!cv || !alive) return;
      const P = cardParams(card);
      const S = newSim(card.scene, P, 7, 0);
      if (S.brq && !S.br) { S.brq.then(() => alive && render()); return; }
      for (let i = 0; i < 80; i++) stepSim(card.scene, P, S, 1 / 30);
      const ctx = cv.getContext('2d');
      ctx.save();
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.scale(cv.width / W, cv.width / W);
      ctx.translate(0, -(H / 2 - 720));
      drawSim(card.scene, ctx, P, S);
      ctx.restore();
    };
    const t = setTimeout(render, 20);
    return () => { alive = false; clearTimeout(t); };
  }, [card]);
  return <canvas ref={ref} width={270} height={360} />;
}

// Detail modal for inspecting, renaming, toggling, downloading, or deleting a library item.
function LibraryModal({ item, onClose, onUpdate, onDelete }) {
  const [name, setName] = useState(item.name);
  const [confirmDel, setConfirmDel] = useState(false);
  const card = item.card ? CARD_MAP[item.card] : null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="job-head">
          <h2>{item.name} <span className={`pill ${item.enabled !== false ? 'good' : ''}`}>{item.enabled !== false ? 'In montage pool' : 'Disabled'}</span></h2>
          <button type="button" className="secondary small" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <div className="zl-modal-grid">
          <div>
            <video className="zl-modal-video" src={`/api/under/media?id=${item.id}`} poster={item.hasThumb ? `/api/under/thumb?id=${item.id}` : undefined} controls autoPlay loop playsInline />
            <div className="filters" style={{ marginTop: 10 }}>
              <a className="button small" href={`/api/under/media?id=${item.id}&download=1`} download><Download size={14} /> Download MP4</a>
            </div>
          </div>
          <div className="form compact">
            <label>Name
              <div className="row">
                <input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
                <button type="button" className="secondary small" onClick={() => name.trim() && onUpdate(item.id, { name: name.trim() })}>Save</button>
              </div>
            </label>
            <label className="check">
              <input type="checkbox" checked={item.enabled !== false} onChange={(e) => onUpdate(item.id, { enabled: e.target.checked })} />
              Enabled in montage pool (used by Random / Round-robin)
            </label>
            <div className="zl-meta">
              {card && <div><span>Style</span><strong>{card.name}</strong></div>}
              <div><span>Duration</span><strong>{item.duration ? `${Math.round(item.duration)} s` : '—'}</strong></div>
              <div><span>Sound</span><strong>{item.audio ? 'Yes' : 'Muted'}</strong></div>
              <div><span>Created</span><strong>{item.createdAt ? new Date(item.createdAt).toLocaleString() : '—'}</strong></div>
            </div>
            <div className="actions">
              <button
                type="button"
                className={confirmDel ? 'danger small' : 'secondary small'}
                onClick={() => (confirmDel ? onDelete(item.id) : setConfirmDel(true))}
              >
                <Trash2 size={14} /> {confirmDel ? 'Click again to delete' : 'Delete video'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function SplitVideos() {
  const [list, setList] = useState(null);
  const [kinds, setKinds] = useState({});
  const [styles, setStyles] = useState({});
  const [settings, setSettings] = useState({ autoReplace: false, maxItems: 100 });
  const [legacyCustom, setLegacyCustom] = useState(null);

  // Studio state (8 physics cards)
  const [cardId, setCardId] = useState(CARDS[0].id);
  const [params, setParams] = useState(() => cardParams(CARDS[0]));
  const [seed, setSeed] = useState(() => 1 + Math.floor(Math.random() * 1e6));
  const [dur, setDur] = useState(45);
  const [sound, setSound] = useState(true);
  const [customName, setCustomName] = useState('');
  const [batchCount, setBatchCount] = useState(3);
  const [paused, setPaused] = useState(false);
  const [openItem, setOpenItem] = useState(null);
  const [armedDel, setArmedDel] = useState(null);

  const canvasRef = useRef(null);
  const simRef = useRef({ sim: null, acc: 0, last: 0, drawn: false });
  const act = useAction();

  const card = CARD_MAP[cardId] || CARDS[0];
  const sceneObj = SCENES[card.scene];

  useEffect(() => { initBrWorker(); }, []);

  const load = () => api('/api/under').then((d) => {
    setList(d.videos);
    setKinds(d.kinds || {});
    setStyles(d.styles || {});
    if (d.settings) setSettings(d.settings);
    setOpenItem((prev) => (prev ? d.videos.find((x) => x.id === prev.id) || null : null));
  });

  useEffect(() => { act.run(load); }, []);

  const workingItems = (list || []).filter((x) => x.status === 'working');
  useEffect(() => {
    if (!workingItems.length) return undefined;
    const t = setInterval(() => load().catch(() => {}), 1500);
    return () => clearInterval(t);
  }, [workingItems.length]);

  // Restart live simulation whenever card, params, seed, or dur changes.
  useEffect(() => {
    if (simRef.current.sim) simRef.current.sim.dead = 1;
    simRef.current.sim = newSim(card.scene, params, seed, dur);
    simRef.current.acc = 0;
    simRef.current.last = 0;
    simRef.current.drawn = false;
  }, [card.scene, params, seed, dur]);

  // 30fps live preview loop matching FFmpeg render (two 1/60s substeps per frame).
  useEffect(() => {
    let raf = 0;
    const tick = (ts) => {
      raf = requestAnimationFrame(tick);
      if (paused) { simRef.current.last = ts; return; }
      const cv = canvasRef.current, st = simRef.current;
      if (!cv || !st.sim) return;
      const dt = st.last ? Math.min(0.2, (ts - st.last) / 1000) : 1 / 30;
      st.last = ts;
      st.acc += dt;
      if (st.acc < 1 / 30 - 0.002 && st.drawn) return;
      st.acc = Math.max(0, st.acc - 1 / 30);
      if (st.acc > 0.1) st.acc = 0;
      if (st.sim.dur && st.sim.t > st.sim.dur + 1.5) {
        st.sim.dead = 1;
        st.sim = newSim(card.scene, params, seed, dur);
      }
      stepSim(card.scene, params, st.sim, 1 / 60);
      stepSim(card.scene, params, st.sim, 1 / 60);
      st.drawn = true;
      const ctx = cv.getContext('2d');
      ctx.save();
      ctx.scale(cv.width / W, cv.width / W);
      drawSim(card.scene, ctx, params, st.sim);
      // Dashed split-screen crop box (shows typical bottom-half frame under main video/webcam)
      ctx.setLineDash([16, 12]);
      ctx.strokeStyle = 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 3;
      ctx.strokeRect(4, H / 2 - 640, W - 8, 1280);
      ctx.restore();
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [card.scene, params, seed, dur, paused]);

  const pickCard = (id) => {
    const c = CARD_MAP[id];
    if (!c) return;
    setCardId(id);
    setParams(cardParams(c));
    setSeed(1 + Math.floor(Math.random() * 1e6));
  };
  const doRandomize = () => {
    setParams((p) => randomize(card.scene, p));
    setSeed(1 + Math.floor(Math.random() * 1e6));
  };
  const doReset = () => {
    setParams(cardParams(card));
    setSeed(1 + Math.floor(Math.random() * 1e6));
  };

  const generateStudio = () => act.run(async () => {
    await api('/api/under/generate', {
      body: { kind: card.id, params, seed, duration: dur, sound, name: customName.trim() || card.name },
    });
    setCustomName('');
    await load();
  });

  const generateBatch = () => act.run(async () => {
    await api('/api/under/batch', { body: { count: batchCount, duration: dur, sound } });
    await load();
  });

  const makeLegacy = (kind, options) => act.run(async () => {
    await api('/api/under/generate', { body: { kind, options, duration: dur, sound } });
    await load();
  });

  const updateItem = (id, patch) => act.run(async () => {
    await api('/api/under/update', { body: { id, ...patch } });
    await load();
  });

  const deleteItem = (id) => act.run(async () => {
    await api(`/api/under?id=${id}`, { method: 'DELETE' });
    setArmedDel(null);
    setOpenItem((prev) => (prev?.id === id ? null : prev));
    await load();
  });

  const saveCapSettings = (patch) => act.run(async () => {
    const s = await api('/api/under/settings', { body: patch });
    setSettings(s);
  });

  const upload = (f) => act.run(async () => {
    const res = await request(`/api/under?name=${encodeURIComponent(f.name.replace(/\.[^.]+$/, ''))}`, {
      method: 'POST', headers: { 'Content-Type': f.type || 'video/mp4' }, body: f,
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || `Upload failed (${res.status})`);
    await load();
  });

  const visibleParams = sceneObj.params.filter((p) => !p.if || p.if(params));

  return (
    <>
      <p className="muted">
        Generate crisp 1080×1920 procedural satisfying / ADHD videos with live preview, or upload your own footage for split-screen clips in <a href="#/shorts">Shorts maker</a> and <a href="#/uniqualize">Uniqualize</a>.
      </p>

      {/* 8 Physics Studio Scene Cards */}
      <div className="zl-cards">
        {CARDS.map((c) => (
          <button key={c.id} type="button" className={`zl-card ${c.id === cardId ? 'on' : ''}`} onClick={() => pickCard(c.id)}>
            <SceneThumb card={c} />
            <strong>{c.name}</strong>
            <small>{c.desc}</small>
          </button>
        ))}
      </div>

      {/* Main Studio Workspace: Parameter Controls + Sticky Live 9:16 Preview */}
      <div className="zl-studio">
        <div className="panel" style={{ marginBottom: 0 }}>
          <div className="job-head" style={{ marginBottom: 12 }}>
            <div>
              <h2 style={{ margin: 0 }}>{card.name}</h2>
              <p className="muted" style={{ margin: '2px 0 0' }}>{card.desc}</p>
            </div>
            <div className="filters" style={{ margin: 0 }}>
              <button type="button" className="secondary small" onClick={doRandomize}><Dices size={14} /> Randomize</button>
              <button type="button" className="secondary small" onClick={doReset}><RotateCcw size={14} /> Defaults</button>
              <button type="button" disabled={act.loading} onClick={generateStudio}><Sparkles size={14} /> Generate MP4</button>
            </div>
          </div>

          {/* Global length / sound / name bar */}
          <div className="zl-bar">
            <label>Length
              <select value={dur} onChange={(e) => setDur(+e.target.value)}>
                {[20, 30, 45, 60].map((s) => <option key={s} value={s}>{s} s</option>)}
              </select>
            </label>
            <label className="check" style={{ margin: 0 }}>
              <input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> Hit sounds
            </label>
            <input value={customName} maxLength={80} onChange={(e) => setCustomName(e.target.value)} placeholder="Optional name…" style={{ flex: '1 1 160px' }} />
          </div>

          {/* Batch Random Generator Bar */}
          <div className="zl-bar">
            <strong>Batch random</strong>
            <label>Count
              <input type="number" min={1} max={10} value={batchCount} onChange={(e) => setBatchCount(Math.max(1, Math.min(10, +e.target.value || 1)))} style={{ width: 68 }} />
            </label>
            <button type="button" className="secondary small" disabled={act.loading} onClick={generateBatch}><Dices size={14} /> Generate {batchCount} random</button>
            <label className="button secondary small" style={{ marginLeft: 'auto' }}>
              <Plus size={14} /> Upload video
              <input className="sr-only" type="file" accept="video/*" onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) upload(f); }} />
            </label>
          </div>

          {/* Multi-Stage Live Render Progress Queue */}
          {workingItems.length > 0 && (
            <div className="zl-prog">
              {workingItems.map((w) => {
                const pct = Math.round((w.progress || 0) * 100);
                const stage = w.stage || (pct > 0 ? 'rendering' : 'queued');
                return (
                  <div key={w.id} className="zl-prog-row">
                    <div className="job-head" style={{ marginBottom: 4 }}>
                      <strong>{w.name}</strong>
                      <span className="pill">{stage === 'rendering' ? `Rendering ${pct}%` : 'Queued…'}</span>
                    </div>
                    <div className="zl-prog-track"><div className="zl-prog-fill" style={{ width: `${Math.max(8, pct)}%` }} /></div>
                    <div className="zl-prog-steps">
                      <span className="on">Queued</span>
                      <span className={stage === 'rendering' ? 'on' : ''}>Rendering</span>
                      <span>Done</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          <ErrorText error={act.error} />

          {/* Scene Parameters Grid */}
          <div className="zl-params">
            {visibleParams.map((p) => {
              const v = params[p.k];
              const setVal = (nv) => setParams((prev) => ({ ...prev, [p.k]: nv }));
              if (p.t === 'tg') {
                return (
                  <label key={p.k} className="check zl-param">
                    <input type="checkbox" checked={!!v} onChange={(e) => setVal(e.target.checked)} />
                    {p.l}
                  </label>
                );
              }
              return (
                <label key={p.k} className="zl-param">
                  <span>{p.l}{p.t === 'range' && <b> {v}{p.u || ''}</b>}</span>
                  {p.t === 'range' && <input type="range" min={p.min} max={p.max} step={p.step || 1} value={v} onChange={(e) => setVal(+e.target.value)} />}
                  {p.t === 'sel' && (
                    <select value={v} onChange={(e) => setVal(e.target.value)}>
                      {Object.entries(p.opts).map(([k, lbl]) => <option key={k} value={k}>{lbl}</option>)}
                    </select>
                  )}
                  {p.t === 'col' && (
                    <div className="row">
                      <input type="color" value={v} onChange={(e) => setVal(e.target.value)} style={{ width: 50, padding: 2 }} />
                      <span className="muted">{String(v).toUpperCase()}</span>
                    </div>
                  )}
                  {p.t === 'text' && <input value={v || ''} onChange={(e) => setVal(e.target.value)} />}
                </label>
              );
            })}
          </div>
        </div>

        {/* Sticky Live 9:16 Preview Column */}
        <aside className="zl-preview">
          <div className="zl-canvas-wrap">
            <canvas ref={canvasRef} width={540} height={960} />
          </div>
          <div className="filters" style={{ marginTop: 10 }}>
            <button type="button" className="secondary small" onClick={() => setPaused((p) => !p)}>
              {paused ? <><Play size={14} /> Play</> : <><Pause size={14} /> Pause</>}
            </button>
            <button type="button" className="secondary small" onClick={() => setSeed(1 + Math.floor(Math.random() * 1e6))}>
              <RotateCcw size={14} /> New seed
            </button>
          </div>
          <p className="muted" style={{ margin: '6px 0 0' }}>
            Live 30fps preview — identical physics to rendered MP4. Dashed frame shows the split-screen crop region.
          </p>
        </aside>
      </div>

      {/* Collapsible Classic 14 Scenes & Timed Rings/Grow Presets */}
      <details className="panel" style={{ marginTop: 16 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 650 }}>Classic Vexel scenes (14) &amp; timed rings/growing ball styles (13)</summary>
        <div style={{ marginTop: 14 }}>
          <div className="filters">
            {Object.entries(kinds).filter(([k]) => !styles[k]).map(([k, l]) => (
              <button key={k} type="button" className="secondary small" disabled={act.loading} onClick={() => makeLegacy(k)}><Sparkles size={14} /> {l}</button>
            ))}
          </div>
          {Object.keys(styles).length > 0 && (
            <>
              <h2 style={{ marginTop: 14 }}>Timed rings &amp; growing ball</h2>
              <div className="filters">
                {Object.entries(styles).map(([k, x]) => (
                  <button key={k} type="button" className="secondary small" disabled={act.loading} onClick={() => makeLegacy(k)}><Swatch s={x} /> {x.label}</button>
                ))}
                <button type="button" className="secondary small" aria-expanded={!!legacyCustom} onClick={() => setLegacyCustom(legacyCustom ? null : strip(styles['rings-neon']))}>Custom rings/ball…</button>
              </div>
              {legacyCustom && (
                <>
                  <SplitCustom value={legacyCustom} onChange={setLegacyCustom} styles={styles} />
                  <button type="button" style={{ marginTop: 10 }} disabled={act.loading} onClick={() => makeLegacy('custom', legacyCustom)}><Sparkles size={14} /> Generate ({dur} s)</button>
                </>
              )}
            </>
          )}
        </div>
      </details>

      {/* Library Section */}
      <section style={{ marginTop: 22 }}>
        <div className="job-head">
          <div>
            <h2 style={{ margin: 0 }}>Library ({list ? list.length : 0})</h2>
            <p className="muted" style={{ margin: '2px 0 0' }}>Enabled videos are used automatically by Random &amp; Round-robin split-screen modes.</p>
          </div>
          <label className="check muted" style={{ fontSize: 13 }}>
            <input type="checkbox" checked={settings.autoReplace} onChange={(e) => saveCapSettings({ autoReplace: e.target.checked })} />
            Auto-replace oldest at {settings.maxItems} videos
          </label>
        </div>

        {list && !list.length && <p className="muted">Library is empty — pick a scene above and click Generate MP4 or Generate Random.</p>}

        <div className="zl-lib">
          {list?.map((x) => (
            <article key={x.id} className={`card zl-lib-item ${x.enabled === false ? 'off' : ''}`}>
              {x.status === 'done' ? (
                <div
                  className="zl-lib-media"
                  onClick={() => setOpenItem(x)}
                  onMouseEnter={(e) => { const v = e.currentTarget.querySelector('video'); if (v) { if (!v.src) v.src = `/api/under/media?id=${x.id}`; v.play().catch(() => {}); } }}
                  onMouseLeave={(e) => { const v = e.currentTarget.querySelector('video'); if (v) { v.pause(); v.removeAttribute('src'); v.load(); } }}
                  title="Click to inspect & play with sound"
                >
                  {x.hasThumb && <img src={`/api/under/thumb?id=${x.id}`} alt={x.name} loading="lazy" />}
                  <video muted loop playsInline />
                  {!x.hasThumb && <span className="muted" style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center' }}>Hover to preview</span>}
                </div>
              ) : (
                <div className="zl-lib-media skeleton" role="status">
                  <span>{x.status === 'working' ? `${x.stage === 'rendering' ? `Rendering ${Math.round((x.progress || 0) * 100)}%` : 'Queued…'}` : x.error || 'Error'}</span>
                </div>
              )}
              <div className="zl-lib-body">
                <input
                  className="zl-inline-name"
                  defaultValue={x.name}
                  key={`${x.id}:${x.name}`}
                  onBlur={(e) => { const nv = e.target.value.trim(); if (nv && nv !== x.name) updateItem(x.id, { name: nv }); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                  title="Click to rename"
                />
                <div className="row" style={{ gap: 6 }}>
                  <label className="check" style={{ fontSize: 12, margin: 0 }} title="Include in montage pool">
                    <input type="checkbox" checked={x.enabled !== false} onChange={(e) => updateItem(x.id, { enabled: e.target.checked })} />
                    Pool
                  </label>
                  <span className="muted" style={{ fontSize: 12, marginLeft: 'auto' }}>{x.duration ? `${Math.round(x.duration)}s` : ''}</span>
                  {x.status === 'done' && (
                    <a className="secondary small icon" href={`/api/under/media?id=${x.id}&download=1`} download title="Download MP4"><Download size={13} /></a>
                  )}
                  {x.status !== 'working' && (
                    <button
                      type="button"
                      className={`small ${armedDel === x.id ? 'danger' : 'secondary icon'}`}
                      onClick={() => (armedDel === x.id ? deleteItem(x.id) : setArmedDel(x.id))}
                      onBlur={() => armedDel === x.id && setArmedDel(null)}
                      title={armedDel === x.id ? 'Click again to confirm delete' : 'Delete'}
                    >
                      {armedDel === x.id ? 'Sure?' : <Trash2 size={13} />}
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      </section>

      {openItem && (
        <LibraryModal
          item={openItem}
          onClose={() => setOpenItem(null)}
          onUpdate={updateItem}
          onDelete={deleteItem}
        />
      )}
    </>
  );
}
