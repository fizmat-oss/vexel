import { useEffect, useRef, useState } from 'react';
import { Trash2, Save, ShieldAlert } from 'lucide-react';
import { api } from './api.js';
import { ErrorText } from './ui.jsx';

// Interactive crosshair drag-to-select webcam ad blur editor.
// Zones are normalized [0..1] { x, y, w, h } relative to the webcam frame.
export default function BlurEditor({ target = 'sample', title = 'Webcam Ad Blur Zones', onSaved }) {
  const [zones, setZones] = useState([]);
  const [hasFrame, setHasFrame] = useState(false);
  const [frameVer, setFrameVer] = useState(Date.now());
  const [drag, setDrag] = useState(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!target) return;
    setError('');
    setMsg('');
    api(`/api/blur?target=${encodeURIComponent(target)}`)
      .then((d) => {
        setZones(d.zones || []);
        setHasFrame(!!d.hasFrame || target === 'sample');
        setFrameVer(Date.now());
      })
      .catch((e) => setError(e.message));
  }, [target]);

  const relPos = (e) => {
    const r = wrapRef.current.getBoundingClientRect();
    return [
      Math.max(0, Math.min(1, (e.clientX - r.left) / Math.max(1, r.width))),
      Math.max(0, Math.min(1, (e.clientY - r.top) / Math.max(1, r.height))),
    ];
  };

  function onPointerDown(e) {
    if (!hasFrame || e.target.closest('button')) return;
    e.preventDefault();
    const pt = relPos(e);
    setDrag({ x0: pt[0], y0: pt[1], x1: pt[0], y1: pt[1] });
    e.currentTarget.setPointerCapture?.(e.pointerId);
  }

  function onPointerMove(e) {
    if (!drag) return;
    const pt = relPos(e);
    setDrag((d) => ({ ...d, x1: pt[0], y1: pt[1] }));
  }

  function onPointerUp(e) {
    if (!drag) return;
    const pt = relPos(e);
    const x = Math.min(drag.x0, pt[0]);
    const y = Math.min(drag.y0, pt[1]);
    const w = Math.abs(pt[0] - drag.x0);
    const h = Math.abs(pt[1] - drag.y0);
    setDrag(null);
    if (w > 0.02 && h > 0.02) {
      setZones((z) => [...z.slice(0, 11), { x: +x.toFixed(4), y: +y.toFixed(4), w: +w.toFixed(4), h: +h.toFixed(4) }]);
    }
  }

  async function save() {
    setSaving(true); setError(''); setMsg('');
    try {
      const r = await api('/api/blur', { body: { target, zones, ref: 'box' } });
      setZones(r.zones || []);
      setMsg(`Saved ${r.zones.length} blur zone${r.zones.length === 1 ? '' : 's'} — will apply to new clips.`);
      onSaved?.(r);
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  }

  const draftRect = drag ? {
    left: `${Math.min(drag.x0, drag.x1) * 100}%`,
    top: `${Math.min(drag.y0, drag.y1) * 100}%`,
    width: `${Math.abs(drag.x1 - drag.x0) * 100}%`,
    height: `${Math.abs(drag.y1 - drag.y0) * 100}%`,
  } : null;

  return (
    <div className="blur-editor">
      <div className="row wrap" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
        <div className="row" style={{ gap: 6 }}>
          <ShieldAlert size={16} />
          <strong>{title}</strong>
          <span className="pill">{zones.length} zone{zones.length === 1 ? '' : 's'}</span>
        </div>
        <div className="row" style={{ gap: 6 }}>
          {zones.length > 0 && (
            <button type="button" className="secondary small" onClick={() => setZones([])}>
              <Trash2 size={13} /> Clear
            </button>
          )}
          <button type="button" className="small" disabled={saving} onClick={save}>
            <Save size={13} /> {saving ? 'Saving…' : 'Save blur'}
          </button>
        </div>
      </div>

      <p className="muted small" style={{ marginTop: 0 }}>
        Drag rectangles over sponsor banners, betting logos, or watermarks in the webcam frame. Blurred with FFmpeg <code>boxblur</code> before scaling.
      </p>

      {hasFrame ? (
        <div
          ref={wrapRef}
          className="blur-stage"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
        >
          <img
            src={`/api/blur/frame?target=${encodeURIComponent(target)}&v=${frameVer}`}
            alt="Webcam frame for blur selection"
            draggable={false}
            onError={() => setHasFrame(false)}
          />
          {zones.map((z, idx) => (
            <div
              key={idx}
              className="blur-box"
              style={{ left: `${z.x * 100}%`, top: `${z.y * 100}%`, width: `${z.w * 100}%`, height: `${z.h * 100}%` }}
            >
              <span className="blur-idx">{idx + 1}</span>
              <button
                type="button"
                className="blur-del"
                aria-label={`Remove blur zone ${idx + 1}`}
                onClick={() => setZones((arr) => arr.filter((_, i) => i !== idx))}
              >×</button>
            </div>
          ))}
          {draftRect && <div className="blur-draft" style={draftRect} />}
        </div>
      ) : (
        <p className="muted small">
          No webcam frame captured for <strong>{target}</strong> yet. It appears automatically once the first stream segment or clip is recorded.
        </p>
      )}

      {msg && <p className="notice" style={{ marginTop: 8 }}>{msg}</p>}
      <ErrorText error={error} />
    </div>
  );
}
