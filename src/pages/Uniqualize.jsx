import { useCallback, useEffect, useRef, useState } from 'react';
import { Undo2, Redo2, Shuffle, RotateCcw, Save, Plus, Copy, Trash2, Pipette, Volume2, VolumeX, Play, Upload, Sparkles } from 'lucide-react';
import { api } from '../api.js';
import { ErrorText } from '../ui.jsx';
import BlurEditor from '../BlurEditor.jsx';
import {
  DEFAULT_UQ_PRESET,
  TITLE_ANIMS,
  SUB_ANIMS,
  CASE_MODES,
  POSITIONS,
  PARTICLE_TYPES,
  cleanUqPreset,
} from '../../shared/uniqualizeSchema.js';
import { PW, PH, createUqPreview, ensureBrowserFonts, randomizeUqPreset, sampleEyedropper } from '../uqPreview.js';

const clone = (x) => JSON.parse(JSON.stringify(x));

function setPath(obj, pathStr, val) {
  const next = clone(obj);
  const parts = pathStr.split('.');
  let cur = next;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
    cur = cur[parts[i]];
  }
  cur[parts.at(-1)] = val;
  return next;
}

function getPath(obj, pathStr) {
  return pathStr.split('.').reduce((a, k) => (a && typeof a === 'object' ? a[k] : undefined), obj);
}

const OVERLAY_GRID = [
  ['tl', '↖'], ['tc', '↑'], ['tr', '↗'],
  ['ml', '←'], ['mc', '•'], ['mr', '→'],
  ['bl', '↙'], ['bc', '↓'], ['br', '↘'],
];

function Section({ title, badge, open, onToggle, children }) {
  return (
    <details className="uq-acc" open={open} onToggle={(e) => onToggle(e.currentTarget.open)}>
      <summary className="uq-acc-head">
        <span>{title}</span>
        {badge && <span className="pill">{badge}</span>}
      </summary>
      <div className="uq-acc-body">{children}</div>
    </details>
  );
}

function RangeRow({ label, path, preset, onChange, min, max, step = 1, unit = '' }) {
  const val = getPath(preset, path) ?? min;
  return (
    <label className="uq-field">
      <div className="uq-field-top"><span>{label}</span><strong>{val}{unit}</strong></div>
      <input type="range" min={min} max={max} step={step} value={val} onChange={(e) => onChange(path, +e.target.value)} />
    </label>
  );
}

function ToggleRow({ label, path, preset, onChange, hint }) {
  const val = !!getPath(preset, path);
  return (
    <label className="check uq-check">
      <input type="checkbox" checked={val} onChange={(e) => onChange(path, e.target.checked)} />
      <span>{label}{hint && <span className="muted"> — {hint}</span>}</span>
    </label>
  );
}

function ColorRow({ label, path, preset, onChange }) {
  const val = getPath(preset, path) || '#ffffff';
  return (
    <label className="uq-color">
      <span>{label}</span>
      <span className="uq-color-chip">
        <input type="color" value={val} onChange={(e) => onChange(path, e.target.value)} />
        <code>{String(val).toUpperCase()}</code>
      </span>
    </label>
  );
}

function ChromaKeyControls({ prefix, preset, onChange, pickMode, setPickMode }) {
  const on = !!getPath(preset, `${prefix}.key.on`);
  const active = pickMode === prefix;
  const quick = (hex) => {
    onChange(`${prefix}.key.color`, hex);
    if (!on) onChange(`${prefix}.key.on`, true);
  };
  return (
    <div className="uq-subbox">
      <ToggleRow label="Chroma key — remove solid background" path={`${prefix}.key.on`} preset={preset} onChange={onChange} />
      {on && (
        <div className="uq-grid">
          <div className="uq-full row">
            <ColorRow label="Key color" path={`${prefix}.key.color`} preset={preset} onChange={onChange} />
            <button type="button" className={`small ${active ? '' : 'secondary'}`} onClick={() => setPickMode(active ? null : prefix)}>
              <Pipette size={14} /> {active ? 'Cancel' : 'Eyedropper'}
            </button>
            <button type="button" className="secondary small" onClick={() => quick('#00ff00')}>Green</button>
            <button type="button" className="secondary small" onClick={() => quick('#0000ff')}>Blue</button>
          </div>
          <RangeRow label="Tolerance (similarity)" path={`${prefix}.key.sim`} preset={preset} onChange={onChange} min={1} max={100} unit="%" />
          <RangeRow label="Edge softness (blend)" path={`${prefix}.key.blend`} preset={preset} onChange={onChange} min={0} max={100} unit="%" />
          <div className="uq-full">
            <ToggleRow label="Despill (remove green/blue halo)" path={`${prefix}.key.despill`} preset={preset} onChange={onChange} />
          </div>
        </div>
      )}
    </div>
  );
}

function TextStyleControls({ kind, preset, fonts, onChange, onUploadFont, uploading }) {
  const cfg = preset[kind];
  const anims = kind === 'title' ? TITLE_ANIMS : SUB_ANIMS;
  return (
    <div className="uq-stack">
      <ToggleRow label={kind === 'title' ? 'Show Hook Title' : 'Show Subtitles'} path={`${kind}.on`} preset={preset} onChange={onChange} />
      {cfg.on && (
        <>
          <div className="uq-grid">
            <label className="uq-field uq-full">
              <div className="uq-field-top">
                <span>Font ({fonts.length} available)</span>
                <label className="link" style={{ cursor: 'pointer' }}>
                  {uploading === 'font' ? 'Uploading…' : '+ Upload .ttf/.otf'}
                  <input type="file" hidden accept=".ttf,.otf" onChange={(e) => { if (e.target.files?.[0]) onUploadFont(e.target.files[0]); e.target.value = ''; }} />
                </label>
              </div>
              <select value={cfg.font} onChange={(e) => onChange(`${kind}.font`, e.target.value)} style={{ fontFamily: `'${cfg.font}', sans-serif` }}>
                {fonts.map((f) => <option key={f.name} value={f.name}>{f.name}{f.custom ? ' (custom)' : ''}</option>)}
              </select>
            </label>
            <RangeRow label="Font size" path={`${kind}.size`} preset={preset} onChange={onChange} min={24} max={130} unit=" px" />
            <RangeRow label="Letter spacing" path={`${kind}.spacing`} preset={preset} onChange={onChange} min={-3} max={12} unit=" px" />
            <label className="uq-field">
              <span>Animation</span>
              <select value={cfg.anim} onChange={(e) => onChange(`${kind}.anim`, e.target.value)}>
                {Object.entries(anims).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label className="uq-field">
              <span>Text case</span>
              <select value={cfg.case} onChange={(e) => onChange(`${kind}.case`, e.target.value)}>
                {Object.entries(CASE_MODES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label className="uq-field">
              <span>Anchor position</span>
              <select value={cfg.pos} onChange={(e) => onChange(`${kind}.pos`, e.target.value)}>
                {Object.entries(POSITIONS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <RangeRow label="Vertical offset" path={`${kind}.offset`} preset={preset} onChange={onChange} min={-500} max={500} step={5} unit=" px" />
            {kind === 'subs' && <RangeRow label="Words per line" path="subs.words" preset={preset} onChange={onChange} min={1} max={6} />}
          </div>

          <div className="row wrap">
            <ColorRow label="Text" path={`${kind}.color`} preset={preset} onChange={onChange} />
            {kind === 'title' ? (
              <ColorRow label="*Accent*" path="title.accent" preset={preset} onChange={onChange} />
            ) : (
              <>
                <ColorRow label="Active word" path="subs.hl" preset={preset} onChange={onChange} />
                {cfg.anim === 'karaoke' && <ColorRow label="Unspoken" path="subs.dim" preset={preset} onChange={onChange} />}
              </>
            )}
            <ColorRow label="Outline" path={`${kind}.outline_color`} preset={preset} onChange={onChange} />
          </div>

          <div className="uq-grid">
            <RangeRow label="Outline width" path={`${kind}.outline`} preset={preset} onChange={onChange} min={0} max={14} unit=" px" />
            <RangeRow label="Drop shadow" path={`${kind}.shadow`} preset={preset} onChange={onChange} min={0} max={10} unit=" px" />
          </div>

          <div className="row wrap">
            <ToggleRow label="Italic" path={`${kind}.italic`} preset={preset} onChange={onChange} />
            <ToggleRow label="Soft glow" path={`${kind}.glow`} preset={preset} onChange={onChange} />
            {cfg.glow && <ColorRow label="Glow" path={`${kind}.glow_color`} preset={preset} onChange={onChange} />}
            <ToggleRow label="Background box" path={`${kind}.box`} preset={preset} onChange={onChange} />
            {kind === 'subs' && <ToggleRow label="Mask profanity (f***)" path="subs.censor" preset={preset} onChange={onChange} />}
          </div>

          {cfg.box && (
            <div className="uq-grid">
              <ColorRow label="Box color" path={`${kind}.box_color`} preset={preset} onChange={onChange} />
              <RangeRow label="Box opacity" path={`${kind}.box_opacity`} preset={preset} onChange={onChange} min={10} max={100} unit="%" />
            </div>
          )}
        </>
      )}
    </div>
  );
}

export default function Uniqualize() {
  const [data, setData] = useState(null);
  const [underList, setUnderList] = useState([]);
  const [selectedId, setSelectedId] = useState('classic');
  const [preset, setPreset] = useState(() => cleanUqPreset(DEFAULT_UQ_PRESET));
  const [dirty, setDirty] = useState(false);
  const [hist, setHist] = useState({ past: [], future: [] });
  const [openSec, setOpenSec] = useState({ layout: true, title: false, subs: false, fx: false, particles: false, overlay: false, fx2: false, pause: false, blur: false });
  const [blurTarget, setBlurTarget] = useState('sample');
  const [pickMode, setPickMode] = useState(null);
  const [safeZone, setSafeZone] = useState(false);
  const [muted, setMuted] = useState(true);
  const [uploading, setUploading] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [testStatus, setTestStatus] = useState({ status: 'idle', stage: '', error: '', hasVideo: false, version: 0 });

  const canvasRef = useRef(null);
  const videoRef = useRef(null);
  const previewRef = useRef(null);
  if (!previewRef.current) previewRef.current = createUqPreview();
  const stateRef = useRef({ preset, data, underList, pickMode, safeZone });
  stateRef.current = { preset, data, underList, pickMode, safeZone };

  const flash = (msg) => { setNotice(msg); setTimeout(() => setNotice((m) => (m === msg ? '' : m)), 3500); };

  const loadAll = useCallback(async (keepSelection = false) => {
    try {
      const [uqRes, underRes] = await Promise.all([api('/api/uq'), api('/api/under')]);
      setData(uqRes);
      setTestStatus(uqRes.test || { status: 'idle' });
      setUnderList((underRes.videos || []).filter((v) => v.status === 'done'));
      ensureBrowserFonts(uqRes.fonts || []);
      if (!keepSelection && uqRes.presets?.length) {
        const first = uqRes.presets.find((p) => !p.builtin) || uqRes.presets[0];
        setSelectedId(first.id);
        setPreset(cleanUqPreset(first));
        setDirty(false);
        setHist({ past: [], future: [] });
      }
    } catch (e) { setError(e.message); }
  }, []);

  useEffect(() => { loadAll(false); }, [loadAll]);

  // Live 60fps Canvas preview loop + sample <video>
  useEffect(() => {
    const v = document.createElement('video');
    v.src = '/api/uq/sample';
    v.muted = true;
    v.loop = false;
    v.playsInline = true;
    v.preload = 'auto';
    videoRef.current = v;
    v.play().catch(() => {});

    let raf = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const cv = canvasRef.current;
      if (!cv) return;
      const ctx = cv.getContext('2d');
      const s = stateRef.current;
      previewRef.current.renderFrame(ctx, v, s.preset, {
        sample: s.data?.sample,
        underList: s.underList,
        pickMode: s.pickMode,
        safeZone: s.safeZone,
      });
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      v.pause();
      v.src = '';
    };
  }, []);

  // Poll FFmpeg Test-Render while running
  useEffect(() => {
    if (testStatus.status !== 'running') return undefined;
    const t = setInterval(async () => {
      try {
        const st = await api('/api/uq/test');
        setTestStatus(st);
      } catch { /* retry next tick */ }
    }, 2000);
    return () => clearInterval(t);
  }, [testStatus.status]);

  const currentMeta = data?.presets?.find((p) => p.id === selectedId);
  const isBuiltin = !!currentMeta?.builtin;

  const commitChange = useCallback((nextPreset) => {
    setHist((h) => ({ past: [...h.past.slice(-39), clone(stateRef.current.preset)], future: [] }));
    // Editing a built-in starter preset automatically forks it into a new editable user preset
    if (data?.presets?.find((p) => p.id === selectedId)?.builtin) {
      setSelectedId('');
      nextPreset.name = `${nextPreset.name.replace(/ \(copy\)$/i, '')} (custom)`;
    }
    setPreset(nextPreset);
    setDirty(true);
  }, [data, selectedId]);

  const onField = useCallback((pathStr, val) => {
    commitChange(setPath(stateRef.current.preset, pathStr, val));
  }, [commitChange]);

  const undo = useCallback(() => {
    setHist((h) => {
      if (!h.past.length) return h;
      const prev = h.past.at(-1);
      setPreset(prev);
      setDirty(true);
      return { past: h.past.slice(0, -1), future: [clone(stateRef.current.preset), ...h.future.slice(0, 39)] };
    });
  }, []);

  const redo = useCallback(() => {
    setHist((h) => {
      if (!h.future.length) return h;
      const next = h.future[0];
      setPreset(next);
      setDirty(true);
      return { past: [...h.past.slice(-39), clone(stateRef.current.preset)], future: h.future.slice(1) };
    });
  }, []);

  // Keyboard shortcuts: Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y / Escape eyedropper
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && pickMode) { setPickMode(null); return; }
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        if (e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
        else if (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey)) { e.preventDefault(); redo(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pickMode, undo, redo]);

  function selectPreset(p) {
    setSelectedId(p.id);
    setPreset(cleanUqPreset(p));
    setDirty(false);
    setHist({ past: [], future: [] });
    setPickMode(null);
  }

  function createNew(fromCurrent = false) {
    const base = fromCurrent ? clone(preset) : cleanUqPreset(DEFAULT_UQ_PRESET);
    base.name = fromCurrent ? `${base.name} copy` : 'New Preset';
    setSelectedId('');
    setPreset(base);
    setDirty(true);
    setHist({ past: [], future: [] });
  }

  async function saveCurrent() {
    setSaving(true); setError('');
    try {
      const r = await api('/api/uq', { body: { action: 'save', id: isBuiltin ? '' : selectedId, preset } });
      setSelectedId(r.id);
      setPreset(cleanUqPreset(r.preset));
      setDirty(false);
      await loadAll(true);
      flash(`Saved preset "${r.preset.name}".`);
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  }

  async function deleteCurrent() {
    if (!selectedId || isBuiltin) return;
    if (!confirm(`Delete preset "${preset.name}"?`)) return;
    try {
      await api('/api/uq', { body: { action: 'delete', id: selectedId } });
      await loadAll(false);
      flash('Preset deleted.');
    } catch (e) { setError(e.message); }
  }

  async function uploadAsset(kind, file, assignPath) {
    setUploading(kind); setError('');
    try {
      const res = await fetch(`/api/uq/upload?kind=${encodeURIComponent(kind)}&name=${encodeURIComponent(file.name)}`, {
        method: 'PUT',
        headers: { 'Content-Type': file.type || 'application/octet-stream' },
        body: file,
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Upload failed.');
      await loadAll(true);
      if (kind === 'font' && body.font) {
        ensureBrowserFonts([body.font]);
        if (assignPath) onField(assignPath, body.font.name);
        flash(`Font "${body.font.name}" uploaded.`);
      } else if (body.file && assignPath) {
        onField(assignPath, body.file);
        const onPath = assignPath.replace(/\.file$/, '.on');
        onField(onPath, true);
        flash(`Uploaded "${body.name}".`);
      }
    } catch (e) { setError(e.message); }
    finally { setUploading(''); }
  }

  async function runTestRender() {
    setError('');
    try {
      const st = await api('/api/uq', { body: { action: 'test', preset } });
      setTestStatus(st);
    } catch (e) { setError(e.message); }
  }

  // Canvas interactions: Eyedropper click & Drag-to-place custom overlay banner
  const dragRef = useRef(null);
  const canvasPt = (e) => {
    const r = canvasRef.current.getBoundingClientRect();
    return [(e.clientX - r.left) * PW / r.width, (e.clientY - r.top) * PH / r.height];
  };

  function handleCanvasPointerDown(e) {
    const [x, y] = canvasPt(e);
    const pv = previewRef.current.state;
    if (pickMode) {
      e.preventDefault();
      const R = pickMode === 'pause' ? pv.pzRect : pv.ovRect;
      const im = pickMode === 'pause' ? pv.pzIm : pv.ovIm;
      if (!R || !im) { flash('Banner is not visible in preview yet.'); return; }
      if (x < R[0] || x > R[0] + R[2] || y < R[1] || y > R[1] + R[3]) { flash('Click directly on the banner background.'); return; }
      const c = sampleEyedropper(im, (x - R[0]) / R[2], (y - R[1]) / R[3]);
      if (!c) { flash('That spot is already transparent.'); return; }
      let next = setPath(preset, `${pickMode}.key.color`, c);
      next = setPath(next, `${pickMode}.key.on`, true);
      commitChange(next);
      setPickMode(null);
      flash(`Key color set to ${c.toUpperCase()}.`);
      return;
    }
    const R = pv.ovRect;
    if (preset.overlay.on && R && x >= R[0] && x <= R[0] + R[2] && y >= R[1] && y <= R[1] + R[3]) {
      dragRef.current = { dx: x - R[0], dy: y - R[1], w: R[2], h: R[3] };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    }
  }

  function handleCanvasPointerMove(e) {
    if (!dragRef.current) return;
    const [x, y] = canvasPt(e);
    const d = dragRef.current;
    const nx = Math.round(Math.max(0, Math.min(100, (x - d.dx) / Math.max(1, PW - d.w) * 100)));
    const ny = Math.round(Math.max(0, Math.min(100, (y - d.dy) / Math.max(1, PH - d.h) * 100)));
    setPreset((old) => ({ ...old, overlay: { ...old.overlay, pos: 'custom', x: nx, y: ny } }));
    setDirty(true);
  }

  function handleCanvasPointerUp() {
    if (dragRef.current) {
      dragRef.current = null;
      if (isBuiltin) setSelectedId('');
    }
  }

  const fonts = data?.fonts || [];
  const assets = data?.assets || [];
  const musicList = data?.music || [];
  const nocam = preset.layout.mode === 'nocam';
  const togSec = (k) => (open) => setOpenSec((s) => ({ ...s, [k]: open }));

  return (
    <div className="uq-page">
      <p className="muted">
        Design reusable visual &amp; audio presets for TikTok, Reels, and Shorts: stacked webcam or No-Cam split, 25+ bundled &amp; custom fonts, 8 subtitle animations, 6 hook animations, particles, light leaks, chroma-key banners with despill, viral hook cuts, and freeze-frame pause inserts. Live preview updates immediately.
      </p>

      <ErrorText error={error} />
      {notice && <p className="notice">{notice}</p>}

      <div className="uq-studio">
        {/* LEFT COLUMN: PRESETS LIST */}
        <aside className="panel uq-sidebar">
          <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
            <strong>Presets</strong>
            <div className="row" style={{ gap: 4 }}>
              <button type="button" className="secondary small" onClick={() => createNew(false)} title="New preset"><Plus size={14} /> New</button>
              <button type="button" className="secondary small" onClick={() => createNew(true)} title="Duplicate current"><Copy size={14} /></button>
            </div>
          </div>

          <div className="uq-preset-group">
            <span className="muted small">Built-in Starters</span>
            {(data?.presets || []).filter((p) => p.builtin).map((p) => (
              <button key={p.id} type="button" className={`uq-preset-item ${selectedId === p.id ? 'active' : ''}`} onClick={() => selectPreset(p)}>
                <span>{p.name}</span>
                <span className="pill">built-in</span>
              </button>
            ))}
          </div>

          <div className="uq-preset-group" style={{ marginTop: 12 }}>
            <span className="muted small">Your Presets</span>
            {(data?.presets || []).filter((p) => !p.builtin).length === 0 && (
              <p className="muted small" style={{ margin: '6px 0' }}>Edit any starter or click + New to create your own preset.</p>
            )}
            {(data?.presets || []).filter((p) => !p.builtin).map((p) => (
              <button key={p.id} type="button" className={`uq-preset-item ${selectedId === p.id ? 'active' : ''}`} onClick={() => selectPreset(p)}>
                <span>{p.name}</span>
                <span className="muted small">{p.layout?.mode === 'nocam' ? 'No-Cam' : 'Cam'}</span>
              </button>
            ))}
          </div>
        </aside>

        {/* CENTER COLUMN: TOOLBAR + 8 ACCORDIONS */}
        <div className="uq-editor">
          <div className="panel uq-toolbar">
            <input className="uq-name-input" value={preset.name} maxLength={60} aria-label="Preset name"
              onChange={(e) => onField('name', e.target.value)} placeholder="Preset name" />
            <div className="row wrap" style={{ gap: 6 }}>
              <button type="button" className="secondary small" disabled={!hist.past.length} onClick={undo} title="Undo (Ctrl+Z)"><Undo2 size={14} /></button>
              <button type="button" className="secondary small" disabled={!hist.future.length} onClick={redo} title="Redo (Ctrl+Y)"><Redo2 size={14} /></button>
              <button type="button" className="secondary small" onClick={() => commitChange(randomizeUqPreset(preset, fonts))} title="Generate a clean random style">
                <Shuffle size={14} /> Randomize
              </button>
              <button type="button" className="secondary small" onClick={() => commitChange(cleanUqPreset({ ...DEFAULT_UQ_PRESET, name: preset.name }))} title="Reset to defaults">
                <RotateCcw size={14} /> Reset
              </button>
              {selectedId && !isBuiltin && (
                <button type="button" className="secondary small" onClick={deleteCurrent} title="Delete preset"><Trash2 size={14} /></button>
              )}
              <button type="button" className="small" disabled={saving} onClick={saveCurrent}>
                <Save size={14} /> {saving ? 'Saving…' : dirty || !selectedId || isBuiltin ? 'Save preset' : 'Saved'}
              </button>
            </div>
          </div>

          {/* 1. FRAME & LAYOUT */}
          <Section title="1. Frame & Layout" badge={nocam ? 'No-Cam' : `${preset.layout.aspect} · ${preset.layout.bottom}`} open={openSec.layout} onToggle={togSec('layout')}>
            <div className="uq-grid">
              <label className="uq-field">
                <span>Layout mode</span>
                <select value={preset.layout.mode} onChange={(e) => onField('layout.mode', e.target.value)}>
                  <option value="cam">Stacked Webcam + Bottom</option>
                  <option value="nocam">No-Cam Split (Screen + Satisfying)</option>
                </select>
              </label>
              <label className="uq-field">
                <span>Aspect ratio</span>
                <select value={preset.layout.aspect} onChange={(e) => onField('layout.aspect', e.target.value)}>
                  <option value="9:16">9:16 Full vertical</option>
                  <option value="3:4">3:4 Centered with bars</option>
                </select>
              </label>
              {preset.layout.aspect === '3:4' && (
                <>
                  <label className="uq-field">
                    <span>Top &amp; bottom bars</span>
                    <select value={preset.layout.bars} onChange={(e) => onField('layout.bars', e.target.value)}>
                      <option value="blur">Blurred video</option>
                      <option value="black">Solid black</option>
                      <option value="color">Custom color</option>
                    </select>
                  </label>
                  {preset.layout.bars === 'color' && <ColorRow label="Bar color" path="layout.bar_color" preset={preset} onChange={onField} />}
                </>
              )}
              {!nocam && (
                <label className="uq-field">
                  <span>Webcam position</span>
                  <select value={preset.layout.cam_pos} onChange={(e) => onField('layout.cam_pos', e.target.value)}>
                    <option value="top">Top</option>
                    <option value="bottom">Bottom</option>
                  </select>
                </label>
              )}
              <RangeRow label={nocam ? 'Top screen height' : 'Webcam height'} path="layout.cam_share" preset={preset} onChange={onField} min={20} max={60} unit="%" />
              {!nocam && (
                <>
                  <RangeRow label="Webcam width (blurred sides <100%)" path="layout.cam_w" preset={preset} onChange={onField} min={30} max={100} unit="%" />
                  <RangeRow label="Webcam vertical nudge" path="layout.cam_dy" preset={preset} onChange={onField} min={-400} max={400} step={5} unit=" px" />
                  <label className="uq-field">
                    <span>Bottom slot source</span>
                    <select value={preset.layout.bottom} onChange={(e) => onField('layout.bottom', e.target.value)}>
                      <option value="auto">Auto (screen if active, else satisfying)</option>
                      <option value="screen">Always gameplay / main screen</option>
                      <option value="ball">Always satisfying split-screen</option>
                    </select>
                  </label>
                </>
              )}
              {(nocam || preset.layout.bottom !== 'ball') && (
                <>
                  <RangeRow label="Screen zoom" path="layout.screen_zoom" preset={preset} onChange={onField} min={60} max={300} step={5} unit="%" />
                  <RangeRow label="Screen pan X" path="layout.scr_x" preset={preset} onChange={onField} min={0} max={100} unit="%" />
                  <RangeRow label="Screen pan Y" path="layout.scr_y" preset={preset} onChange={onField} min={0} max={100} unit="%" />
                </>
              )}
              {(nocam || preset.layout.bottom !== 'screen') && (
                <>
                  <label className="uq-field">
                    <span>Satisfying video pool</span>
                    <select value={preset.layout.zl_src} onChange={(e) => onField('layout.zl_src', e.target.value)}>
                      <option value="random">Random from enabled pool</option>
                      <option value="all">Round-robin (no repeats)</option>
                      <option value="pick">Selected videos below</option>
                    </select>
                  </label>
                  <RangeRow label="Satisfying sound volume" path="layout.zl_sound" preset={preset} onChange={onField} min={0} max={100} step={5} unit="%" />
                  {preset.layout.zl_src === 'pick' && (
                    <div className="uq-full chips">
                      {underList.length === 0 && <span className="muted small">No Split Videos yet — <a href="#/split">create in Satisfying Studio →</a></span>}
                      {underList.map((u) => {
                        const on = preset.layout.zl_ids.includes(u.id);
                        return (
                          <button key={u.id} type="button" className={`chip-btn ${on ? 'on' : ''}`}
                            onClick={() => onField('layout.zl_ids', on ? preset.layout.zl_ids.filter((id) => id !== u.id) : [...preset.layout.zl_ids, u.id])}>
                            {u.name}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          </Section>

          {/* 2. HOOK TITLE */}
          <Section title="2. Hook Title" badge={preset.title.on ? TITLE_ANIMS[preset.title.anim] : 'Off'} open={openSec.title} onToggle={togSec('title')}>
            <TextStyleControls kind="title" preset={preset} fonts={fonts} onChange={onField}
              onUploadFont={(f) => uploadAsset('font', f, 'title.font')} uploading={uploading} />
          </Section>

          {/* 3. SUBTITLES */}
          <Section title="3. Subtitles" badge={preset.subs.on ? SUB_ANIMS[preset.subs.anim] : 'Off'} open={openSec.subs} onToggle={togSec('subs')}>
            <TextStyleControls kind="subs" preset={preset} fonts={fonts} onChange={onField}
              onUploadFont={(f) => uploadAsset('font', f, 'subs.font')} uploading={uploading} />
          </Section>

          {/* 4. EDITING & EFFECTS */}
          <Section title="4. Editing & Effects" badge={[preset.fx.hook.on && 'Hook', preset.fx.cam_zoom.on && 'CamZoom', preset.fx.speed.on && 'Speed'].filter(Boolean).join(' · ') || 'Off'} open={openSec.fx} onToggle={togSec('fx')}>
            <div className="uq-stack">
              <ToggleRow label="Cut out silence pauses" path="fx.pauses" preset={preset} onChange={onField} />
              <ToggleRow label="Strip filler words (um, uh, эээ, типа…)" path="fx.fillers" preset={preset} onChange={onField} />
              <ToggleRow label="Seamless Infinite Loop cut (tail-to-head crossfade)" path="fx.loop" preset={preset} onChange={onField} />
              <ToggleRow label="Auto contextual emojis on punch words" path="fx.emojis" preset={preset} onChange={onField} />
              <ToggleRow label="Auto punch SFX (pop / whoosh / boom on hooks)" path="fx.sfx" preset={preset} onChange={onField} />
              <ToggleRow label="Horizontal mirror flip" path="fx.mirror" preset={preset} onChange={onField} />

              <div className="uq-subbox">
                <ToggleRow label="Early Viral Hook Cut (prepend loudest peak)" path="fx.hook.on" preset={preset} onChange={onField} />
                {preset.fx.hook.on && (
                  <div className="uq-grid">
                    <RangeRow label="Hook duration" path="fx.hook.dur" preset={preset} onChange={onField} min={1} max={4} step={0.5} unit="s" />
                    <RangeRow label="Hook zoom" path="fx.hook.zoom" preset={preset} onChange={onField} min={0} max={30} unit="%" />
                    <ToggleRow label="Black & white hook" path="fx.hook.bw" preset={preset} onChange={onField} />
                    <ToggleRow label="White flash transition" path="fx.hook.flash" preset={preset} onChange={onField} />
                    <ToggleRow label="Impact whoosh SFX" path="fx.hook.sfx" preset={preset} onChange={onField} />
                  </div>
                )}
              </div>

              {!nocam && (
                <>
                  <div className="uq-subbox">
                    <ToggleRow label="Reaction Webcam Zoom on peaks" path="fx.cam_zoom.on" preset={preset} onChange={onField} />
                    {preset.fx.cam_zoom.on && (
                      <div className="uq-grid">
                        <RangeRow label="Zoom scale" path="fx.cam_zoom.scale" preset={preset} onChange={onField} min={5} max={30} unit="%" />
                        <RangeRow label="Peaks per clip" path="fx.cam_zoom.count" preset={preset} onChange={onField} min={1} max={4} />
                      </div>
                    )}
                  </div>

                  <div className="uq-subbox">
                    <ToggleRow label="Anisotropic Webcam Stretch" path="fx.stretch.on" preset={preset} onChange={onField} />
                    {preset.fx.stretch.on && (
                      <div className="uq-grid">
                        <RangeRow label="Min stretch" path="fx.stretch.min" preset={preset} onChange={onField} min={0} max={40} unit="%" />
                        <RangeRow label="Max stretch" path="fx.stretch.max" preset={preset} onChange={onField} min={0} max={40} unit="%" />
                        <label className="uq-field">
                          <span>Axis</span>
                          <select value={preset.fx.stretch.axis} onChange={(e) => onField('fx.stretch.axis', e.target.value)}>
                            <option value="random">Random</option><option value="w">Horizontal (width)</option><option value="h">Vertical (height)</option>
                          </select>
                        </label>
                      </div>
                    )}
                  </div>
                </>
              )}

              <div className="uq-subbox">
                <ToggleRow label="Randomized Playback Speed" path="fx.speed.on" preset={preset} onChange={onField} />
                {preset.fx.speed.on && (
                  <div className="uq-grid">
                    <RangeRow label="Min shift" path="fx.speed.min" preset={preset} onChange={onField} min={1} max={15} unit="%" />
                    <RangeRow label="Max shift" path="fx.speed.max" preset={preset} onChange={onField} min={1} max={15} unit="%" />
                    <label className="uq-field">
                      <span>Direction</span>
                      <select value={preset.fx.speed.dir} onChange={(e) => onField('fx.speed.dir', e.target.value)}>
                        <option value="fast">Faster (+)</option><option value="slow">Slower (−)</option><option value="random">Random (±)</option>
                      </select>
                    </label>
                  </div>
                )}
              </div>

              <div className="uq-subbox">
                <ToggleRow label="Color Grading" path="fx.grade.on" preset={preset} onChange={onField} />
                {preset.fx.grade.on && (
                  <div className="uq-grid">
                    <RangeRow label="Contrast" path="fx.grade.contrast" preset={preset} onChange={onField} min={-30} max={40} unit="%" />
                    <RangeRow label="Saturation" path="fx.grade.saturation" preset={preset} onChange={onField} min={-60} max={60} unit="%" />
                    <RangeRow label="Brightness" path="fx.grade.brightness" preset={preset} onChange={onField} min={-20} max={20} unit="%" />
                  </div>
                )}
              </div>
            </div>
          </Section>

          {/* 5. PARTICLES */}
          <Section title="5. Particles" badge={preset.particles.on ? PARTICLE_TYPES[preset.particles.type] : 'Off'} open={openSec.particles} onToggle={togSec('particles')}>
            <div className="uq-stack">
              <ToggleRow label="Enable procedural particles" path="particles.on" preset={preset} onChange={onField} />
              {preset.particles.on && (
                <div className="uq-grid">
                  <label className="uq-field">
                    <span>Type</span>
                    <select value={preset.particles.type} onChange={(e) => onField('particles.type', e.target.value)}>
                      {Object.entries(PARTICLE_TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                    </select>
                  </label>
                  <label className="uq-field">
                    <span>Layer</span>
                    <select value={preset.particles.layer} onChange={(e) => onField('particles.layer', e.target.value)}>
                      <option value="all">Whole frame</option><option value="game">Bottom / game only</option>
                    </select>
                  </label>
                  <label className="uq-field">
                    <span>Direction</span>
                    <select value={preset.particles.dir} onChange={(e) => onField('particles.dir', e.target.value)}>
                      <option value="down">Down</option><option value="up">Up</option><option value="left">Left</option><option value="right">Right</option><option value="random">Random</option>
                    </select>
                  </label>
                  <ColorRow label="Color" path="particles.color" preset={preset} onChange={onField} />
                  <RangeRow label="Count" path="particles.count" preset={preset} onChange={onField} min={5} max={300} />
                  <RangeRow label="Size" path="particles.size" preset={preset} onChange={onField} min={1} max={24} unit=" px" />
                  <RangeRow label="Opacity" path="particles.opacity" preset={preset} onChange={onField} min={5} max={100} unit="%" />
                  <RangeRow label="Speed" path="particles.speed" preset={preset} onChange={onField} min={0} max={100} />
                </div>
              )}
            </div>
          </Section>

          {/* 6. BANNER / LOGO OVERLAY */}
          <Section title="6. Banner / Logo Overlay" badge={preset.overlay.on && preset.overlay.file ? 'Active' : 'Off'} open={openSec.overlay} onToggle={togSec('overlay')}>
            <div className="uq-stack">
              <ToggleRow label="Show Overlay Banner (plays continuously)" path="overlay.on" preset={preset} onChange={onField} />
              <div className="row wrap">
                <select value={preset.overlay.file} onChange={(e) => onField('overlay.file', e.target.value)} style={{ flex: 1 }}>
                  <option value="">Choose uploaded asset…</option>
                  {assets.map((a) => <option key={a.file} value={a.file}>{a.name} ({a.kind})</option>)}
                </select>
                <label className="button secondary small" style={{ cursor: 'pointer' }}>
                  <Upload size={14} /> {uploading === 'overlay' ? 'Uploading…' : 'Upload PNG/WebP/GIF/Video'}
                  <input type="file" hidden accept=".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov"
                    onChange={(e) => { if (e.target.files?.[0]) uploadAsset('overlay', e.target.files[0], 'overlay.file'); e.target.value = ''; }} />
                </label>
              </div>
              {preset.overlay.file && (
                <>
                  <div className="uq-grid">
                    <div>
                      <span className="muted small">Position (or drag banner in preview)</span>
                      <div className="uq-pos-grid">
                        {OVERLAY_GRID.map(([code, sym]) => (
                          <button key={code} type="button" className={`secondary small ${preset.overlay.pos === code ? 'active' : ''}`}
                            onClick={() => onField('overlay.pos', code)}>{sym}</button>
                        ))}
                      </div>
                    </div>
                    <div className="uq-stack">
                      <RangeRow label="Width" path="overlay.size" preset={preset} onChange={onField} min={5} max={100} unit="%" />
                      <RangeRow label="Opacity" path="overlay.opacity" preset={preset} onChange={onField} min={5} max={100} unit="%" />
                      <RangeRow label="Margin" path="overlay.margin" preset={preset} onChange={onField} min={0} max={200} unit=" px" />
                    </div>
                    <RangeRow label="Show from (sec)" path="overlay.from" preset={preset} onChange={onField} min={0} max={120} step={0.5} unit="s" />
                    <RangeRow label="Hide at (0 = full clip)" path="overlay.to" preset={preset} onChange={onField} min={0} max={120} step={0.5} unit="s" />
                  </div>
                  <ChromaKeyControls prefix="overlay" preset={preset} onChange={onField} pickMode={pickMode} setPickMode={setPickMode} />
                </>
              )}
            </div>
          </Section>

          {/* 7. DEEP UNIQUALIZATION & AUDIO */}
          <Section title="7. Deep Uniqualization & Audio" badge={preset.fx2.meta.on ? 'Clean Meta' : 'Custom'} open={openSec.fx2} onToggle={togSec('fx2')}>
            <div className="uq-stack">
              <div className="uq-grid">
                <div className="uq-subbox">
                  <ToggleRow label="Hue Shift (±deg)" path="fx2.hue.on" preset={preset} onChange={onField} />
                  {preset.fx2.hue.on && <><RangeRow label="Min" path="fx2.hue.min" preset={preset} onChange={onField} min={0} max={30} unit="°" /><RangeRow label="Max" path="fx2.hue.max" preset={preset} onChange={onField} min={0} max={30} unit="°" /></>}
                </div>
                <div className="uq-subbox">
                  <ToggleRow label="Micro Zoom" path="fx2.zoom.on" preset={preset} onChange={onField} />
                  {preset.fx2.zoom.on && <><RangeRow label="Min" path="fx2.zoom.min" preset={preset} onChange={onField} min={0} max={15} unit="%" /><RangeRow label="Max" path="fx2.zoom.max" preset={preset} onChange={onField} min={0} max={15} unit="%" /></>}
                </div>
                <div className="uq-subbox">
                  <ToggleRow label="Cornerless Rotation" path="fx2.rotate.on" preset={preset} onChange={onField} />
                  {preset.fx2.rotate.on && <><RangeRow label="Min" path="fx2.rotate.min" preset={preset} onChange={onField} min={0} max={4} step={0.1} unit="°" /><RangeRow label="Max" path="fx2.rotate.max" preset={preset} onChange={onField} min={0} max={4} step={0.1} unit="°" /></>}
                </div>
                <div className="uq-subbox">
                  <ToggleRow label="Film Grain" path="fx2.grain.on" preset={preset} onChange={onField} />
                  {preset.fx2.grain.on && <RangeRow label="Amount" path="fx2.grain.amount" preset={preset} onChange={onField} min={1} max={30} />}
                </div>
                <div className="uq-subbox">
                  <ToggleRow label="Vignette" path="fx2.vignette.on" preset={preset} onChange={onField} />
                  {preset.fx2.vignette.on && <RangeRow label="Intensity" path="fx2.vignette.amount" preset={preset} onChange={onField} min={5} max={100} unit="%" />}
                </div>
                <div className="uq-subbox">
                  <ToggleRow label="Unsharp Sharpen" path="fx2.sharpen.on" preset={preset} onChange={onField} />
                  {preset.fx2.sharpen.on && <RangeRow label="Strength" path="fx2.sharpen.amount" preset={preset} onChange={onField} min={5} max={100} unit="%" />}
                </div>
                <div className="uq-subbox">
                  <ToggleRow label="Frame Border" path="fx2.border.on" preset={preset} onChange={onField} />
                  {preset.fx2.border.on && <><RangeRow label="Thickness" path="fx2.border.size" preset={preset} onChange={onField} min={2} max={60} unit=" px" /><ColorRow label="Color" path="fx2.border.color" preset={preset} onChange={onField} /></>}
                </div>
                <div className="uq-subbox">
                  <ToggleRow label="Progress Bar" path="fx2.progress.on" preset={preset} onChange={onField} />
                  {preset.fx2.progress.on && (
                    <>
                      <select value={preset.fx2.progress.pos} onChange={(e) => onField('fx2.progress.pos', e.target.value)}>
                        <option value="bottom">Bottom</option><option value="top">Top</option>
                      </select>
                      <RangeRow label="Thickness" path="fx2.progress.size" preset={preset} onChange={onField} min={2} max={30} unit=" px" />
                      <ColorRow label="Color" path="fx2.progress.color" preset={preset} onChange={onField} />
                    </>
                  )}
                </div>
                <div className="uq-subbox">
                  <ToggleRow label="Light Leaks" path="fx2.leaks.on" preset={preset} onChange={onField} />
                  {preset.fx2.leaks.on && (
                    <>
                      <select value={preset.fx2.leaks.color} onChange={(e) => onField('fx2.leaks.color', e.target.value)}>
                        <option value="warm">Warm</option><option value="pink">Pink</option><option value="blue">Blue</option><option value="random">Random</option>
                      </select>
                      <RangeRow label="Amount" path="fx2.leaks.amount" preset={preset} onChange={onField} min={5} max={100} unit="%" />
                      <RangeRow label="Speed" path="fx2.leaks.speed" preset={preset} onChange={onField} min={1} max={100} />
                    </>
                  )}
                </div>
                <div className="uq-subbox">
                  <ToggleRow label="FPS Override" path="fx2.fps.on" preset={preset} onChange={onField} />
                  {preset.fx2.fps.on && (
                    <select value={preset.fx2.fps.value} onChange={(e) => onField('fx2.fps.value', e.target.value)}>
                      <option value="random">Random (24/25/29.97/30/60)</option>
                      <option value="24">24 fps</option><option value="25">25 fps</option>
                      <option value="29.97">29.97 fps</option><option value="30">30 fps</option><option value="60">60 fps</option>
                    </select>
                  )}
                </div>
                <div className="uq-subbox">
                  <ToggleRow label="Voice Pitch Shift (±semitones)" path="fx2.pitch.on" preset={preset} onChange={onField} />
                  {preset.fx2.pitch.on && (
                    <>
                      <RangeRow label="Min" path="fx2.pitch.min" preset={preset} onChange={onField} min={0} max={3} step={0.1} />
                      <RangeRow label="Max" path="fx2.pitch.max" preset={preset} onChange={onField} min={0} max={3} step={0.1} />
                    </>
                  )}
                </div>
                <div className="uq-subbox">
                  <ToggleRow label="Studio Sound (broadcast vocal denoise + EQ + comp)" path="fx2.studio_sound.on" preset={preset} onChange={onField} />
                  <ToggleRow label="Random 3-band Audio EQ (±3 dB)" path="fx2.eq.on" preset={preset} onChange={onField} />
                  <ToggleRow label="Strip metadata & vary CRF/GOP" path="fx2.meta.on" preset={preset} onChange={onField} />
                </div>
              </div>

              <div className="uq-subbox">
                <ToggleRow label="Background Music Track" path="fx2.music.on" preset={preset} onChange={onField} />
                <div className="row wrap" style={{ marginTop: 6 }}>
                  <select value={preset.fx2.music.file} onChange={(e) => onField('fx2.music.file', e.target.value)} style={{ flex: 1 }}>
                    <option value="">Choose uploaded track…</option>
                    {musicList.map((m) => <option key={m.file} value={m.file}>{m.name} ({Math.round(m.duration || 0)}s)</option>)}
                  </select>
                  <label className="button secondary small" style={{ cursor: 'pointer' }}>
                    <Upload size={14} /> {uploading === 'music' ? 'Uploading…' : 'Upload MP3/WAV'}
                    <input type="file" hidden accept=".mp3,.wav,.m4a,.ogg,.aac,.flac"
                      onChange={(e) => { if (e.target.files?.[0]) uploadAsset('music', e.target.files[0], 'fx2.music.file'); e.target.value = ''; }} />
                  </label>
                </div>
                {preset.fx2.music.on && <RangeRow label="Music volume" path="fx2.music.volume" preset={preset} onChange={onField} min={1} max={60} unit="%" />}
              </div>

              <div className="uq-subbox">
                <strong className="small">Brand Kit Intro / Outro Bumpers</strong>
                <div className="uq-grid">
                  <label className="uq-field">
                    <span>Intro video bumper (optional)</span>
                    <select value={preset.fx2.intro_file || ''} onChange={(e) => onField('fx2.intro_file', e.target.value)}>
                      <option value="">None</option>
                      {assets.filter((a) => a.kind === 'video').map((a) => <option key={a.file} value={a.file}>{a.name}</option>)}
                    </select>
                  </label>
                  <label className="uq-field">
                    <span>Outro video bumper (optional)</span>
                    <select value={preset.fx2.outro_file || ''} onChange={(e) => onField('fx2.outro_file', e.target.value)}>
                      <option value="">None (or use CTA text card below)</option>
                      {assets.filter((a) => a.kind === 'video').map((a) => <option key={a.file} value={a.file}>{a.name}</option>)}
                    </select>
                  </label>
                  <label className="uq-field uq-full">
                    <span>Auto-generated Outro CTA Card text (2.4s animated end-card)</span>
                    <input value={preset.fx2.outro_cta || ''} maxLength={80} onChange={(e) => onField('fx2.outro_cta', e.target.value)} placeholder='e.g. "FOLLOW FOR PART 2" (leave blank for none)' />
                  </label>
                </div>
              </div>
            </div>
          </Section>

          {/* 8. PAUSE BANNER (FREEZE-FRAME INSERT) */}
          <Section title="8. Pause Banner (Freeze Insert)" badge={preset.pause.on && preset.pause.file ? `${preset.pause.at} · ${preset.pause.dur}s` : 'Off'} open={openSec.pause} onToggle={togSec('pause')}>
            <div className="uq-stack">
              <ToggleRow label="Freeze clip & insert promo/CTA banner" path="pause.on" preset={preset} onChange={onField} />
              <div className="row wrap">
                <select value={preset.pause.file} onChange={(e) => onField('pause.file', e.target.value)} style={{ flex: 1 }}>
                  <option value="">Choose uploaded asset…</option>
                  {assets.map((a) => <option key={a.file} value={a.file}>{a.name} ({a.kind})</option>)}
                </select>
                <label className="button secondary small" style={{ cursor: 'pointer' }}>
                  <Upload size={14} /> {uploading === 'pause' ? 'Uploading…' : 'Upload Banner'}
                  <input type="file" hidden accept=".png,.jpg,.jpeg,.webp,.gif,.mp4,.webm,.mov"
                    onChange={(e) => { if (e.target.files?.[0]) uploadAsset('pause', e.target.files[0], 'pause.file'); e.target.value = ''; }} />
                </label>
              </div>
              {preset.pause.file && (
                <>
                  <div className="uq-grid">
                    <label className="uq-field">
                      <span>Insert moment</span>
                      <select value={preset.pause.at} onChange={(e) => onField('pause.at', e.target.value)}>
                        <option value="start">Start</option><option value="first_half">First quarter</option>
                        <option value="middle">Middle</option><option value="second_half">Three-quarters</option>
                        <option value="end">Near end</option><option value="sec">Exact second…</option>
                      </select>
                    </label>
                    {preset.pause.at === 'sec' && <RangeRow label="Second" path="pause.sec" preset={preset} onChange={onField} min={0.5} max={120} step={0.5} unit="s" />}
                    <RangeRow label="Freeze duration" path="pause.dur" preset={preset} onChange={onField} min={1} max={15} step={0.5} unit="s" />
                    <RangeRow label="Banner width" path="pause.size" preset={preset} onChange={onField} min={20} max={100} unit="%" />
                    <label className="uq-field">
                      <span>Frozen frame backdrop</span>
                      <select value={preset.pause.bg} onChange={(e) => onField('pause.bg', e.target.value)}>
                        <option value="dim">Dimmed dark</option><option value="blur">Gaussian blur</option><option value="none">Unchanged</option>
                      </select>
                    </label>
                    <label className="uq-field">
                      <span>Audio during freeze</span>
                      <select value={preset.pause.audio} onChange={(e) => onField('pause.audio', e.target.value)}>
                        <option value="banner">Play banner audio</option><option value="silence">Silence</option>
                      </select>
                    </label>
                  </div>
                  <ChromaKeyControls prefix="pause" preset={preset} onChange={onField} pickMode={pickMode} setPickMode={setPickMode} />
                </>
              )}
            </div>
          </Section>
          {/* 9. WEBCAM AD BLUR ZONES */}
          <Section title="9. Webcam Ad Blur Zones" badge={blurTarget} open={openSec.blur} onToggle={togSec('blur')}>
            <div className="uq-stack">
              <label className="uq-field">
                <span>Target (sample or streamer / automation key)</span>
                <input value={blurTarget} onChange={(e) => setBlurTarget(e.target.value || 'sample')} placeholder="sample" />
              </label>
              <BlurEditor target={blurTarget} title={`Ad Blur for "${blurTarget}"`} />
            </div>
          </Section>
        </div>

        {/* RIGHT STICKY COLUMN: 9:16 LIVE PREVIEW & REAL FFMPEG TEST-RENDER */}
        <aside className="uq-preview-col">
          <div className="panel uq-preview-card">
            <div className="uq-canvas-wrap">
              <canvas
                ref={canvasRef}
                width={PW}
                height={PH}
                className={`uq-canvas ${pickMode ? 'picking' : ''}`}
                onPointerDown={handleCanvasPointerDown}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
              />
            </div>
            <div className="row wrap uq-pv-bar">
              <button type="button" className="secondary small" onClick={() => previewRef.current.restart(videoRef.current, preset)}>
                <Play size={14} /> Restart
              </button>
              <button type="button" className="secondary small" onClick={() => {
                const next = !muted;
                setMuted(next);
                if (videoRef.current) videoRef.current.muted = next;
              }}>
                {muted ? <><VolumeX size={14} /> Muted</> : <><Volume2 size={14} /> Sound</>}
              </button>
              <label className="check small" style={{ marginLeft: 'auto' }}>
                <input type="checkbox" checked={safeZone} onChange={(e) => setSafeZone(e.target.checked)} />
                TikTok zones
              </label>
            </div>
            <button type="button" className="uq-test-btn" disabled={testStatus.status === 'running'} onClick={runTestRender}>
              <Sparkles size={15} /> {testStatus.status === 'running' ? (testStatus.stage || 'Rendering FFmpeg preview…') : 'Test-Render with FFmpeg'}
            </button>
            <p className="muted small" style={{ margin: '6px 0 0' }}>
              Live preview shows range averages immediately; Test-Render runs the exact FFmpeg + libass pipeline on the sample clip.
            </p>
            {testStatus.status === 'error' && <ErrorText error={testStatus.error} />}
            {testStatus.status === 'done' && testStatus.hasVideo && (
              <div className="uq-test-result">
                <strong className="small">Real FFmpeg Render Output</strong>
                <video key={testStatus.version} controls playsInline src={`/api/uq/test-video?v=${testStatus.version}`} />
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
