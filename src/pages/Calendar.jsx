import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Flame, Lock, Power, Plus, Trash2, Save, AlertTriangle, CalendarRange } from 'lucide-react';
import { api } from '../api.js';
import { ErrorText, useAction } from '../ui.jsx';

const TONE = { scheduled: 'ok', handoff: 'ok', posting: 'ok', posted: 'good', error: 'bad' };
const LABEL = { review: 'waits for you', scheduled: 'scheduled', handoff: 'Chrome is posting', posting: 'posting', posted: 'posted', error: 'problem', writing: 'being written' };
const startOfWeek = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const plus = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const time = (ms) => new Date(ms).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const shortDate = (ms) => new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

function WarmupDrawer({ onSaved }) {
  const [data, setData] = useState(null);
  const [accountKey, setAccountKey] = useState('default');
  const [form, setForm] = useState(null);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const load = async () => {
    try {
      const w = await api('/api/warmup');
      setData(w);
      const cur = w.schedules?.[accountKey] || w.presets?.[0];
      if (cur && !form) setForm({ ...cur, enabled: cur.enabled !== false });
    } catch (e) { setError(e.message); }
  };

  useEffect(() => { load(); }, []);

  function pickAccount(k) {
    setAccountKey(k);
    const existing = data?.schedules?.[k];
    if (existing) setForm({ ...existing });
    else if (data?.presets?.[0]) setForm({ ...data.presets[0], enabled: true, preset: 'new_account', startedAt: Date.now() });
  }

  function applyPreset(p) {
    setForm((old) => ({
      ...old,
      preset: p.id,
      windowStart: p.windowStart,
      windowEnd: p.windowEnd,
      minGapMin: p.minGapMin,
      jitterMin: p.jitterMin,
      phases: p.phases.map((x) => ({ ...x })),
    }));
  }

  async function save() {
    if (!form) return;
    setSaving(true); setError(''); setMsg('');
    try {
      await api('/api/warmup', { body: { accountKey, schedule: form } });
      await load();
      onSaved?.();
      setMsg(`Saved warm-up schedule for "${accountKey}".`);
    } catch (e) { setError(e.message); }
    finally { setSaving(false); }
  }

  async function remove() {
    try {
      await api(`/api/warmup?accountKey=${encodeURIComponent(accountKey)}`, { method: 'DELETE' });
      await load();
      onSaved?.();
      setMsg(`Removed warm-up schedule for "${accountKey}".`);
    } catch (e) { setError(e.message); }
  }

  if (!data || !form) return null;
  const savedKeys = Object.keys(data.schedules || {});

  return (
    <details className="panel cal-warmup-panel">
      <summary className="uq-acc-head">
        <span><Flame size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />Multi-Phase Account Warm-up &amp; Daytime Randomizer</span>
        <span className="pill">{savedKeys.length} active</span>
      </summary>
      <div className="uq-acc-body">
        <p className="muted small" style={{ marginTop: 0 }}>
          Ramp up new TikTok, Instagram Reels, and YouTube Shorts accounts gradually with randomized daytime timestamps (never robotic :00 posting) and minimum spacing between uploads.
        </p>
        <div className="row wrap" style={{ gap: 8, marginBottom: 10 }}>
          <label className="small">
            Account key (e.g. <code>default</code>, <code>yt:ID</code>, <code>ext:@handle</code>)
            <input value={accountKey} onChange={(e) => pickAccount(e.target.value)} placeholder="default" style={{ width: 220 }} />
          </label>
          {savedKeys.length > 0 && (
            <div className="row wrap" style={{ gap: 4, alignItems: 'center' }}>
              <span className="muted small">Saved:</span>
              {savedKeys.map((k) => (
                <button key={k} type="button" className={`chip-btn ${k === accountKey ? 'on' : ''}`} onClick={() => pickAccount(k)}>{k}</button>
              ))}
            </div>
          )}
        </div>

        <div className="row wrap" style={{ gap: 6, marginBottom: 10 }}>
          <span className="muted small">Starter presets:</span>
          {(data.presets || []).map((p) => (
            <button key={p.id} type="button" className={`chip-btn ${form.preset === p.id ? 'on' : ''}`} onClick={() => applyPreset(p)}>
              {p.name}
            </button>
          ))}
        </div>

        <div className="row wrap" style={{ gap: 12, marginBottom: 12 }}>
          <label className="check small">
            <input type="checkbox" checked={form.enabled !== false} onChange={(e) => setForm({ ...form, enabled: e.target.checked })} />
            Enabled
          </label>
          <label className="small">Window start <input type="time" value={form.windowStart || '09:00'} onChange={(e) => setForm({ ...form, windowStart: e.target.value })} /></label>
          <label className="small">Window end <input type="time" value={form.windowEnd || '22:00'} onChange={(e) => setForm({ ...form, windowEnd: e.target.value })} /></label>
          <label className="small">Min gap (min) <input type="number" min={15} max={240} style={{ width: 72 }} value={form.minGapMin || 45} onChange={(e) => setForm({ ...form, minGapMin: +e.target.value })} /></label>
          <label className="small">Jitter (±min) <input type="number" min={0} max={90} style={{ width: 72 }} value={form.jitterMin ?? 20} onChange={(e) => setForm({ ...form, jitterMin: +e.target.value })} /></label>
        </div>

        <div className="cal-phases">
          {(form.phases || []).map((ph, idx) => {
            const isLast = idx === form.phases.length - 1;
            return (
              <div key={idx} className="row wrap cal-phase-row">
                <span className="pill">Phase {idx + 1}</span>
                {isLast ? (
                  <span className="muted small">Then forever:</span>
                ) : (
                  <label className="small">
                    For <input type="number" min={1} max={90} style={{ width: 64 }} value={ph.days}
                      onChange={(e) => setForm({ ...form, phases: form.phases.map((x, j) => (j === idx ? { ...x, days: +e.target.value } : x)) })} /> days
                  </label>
                )}
                <label className="small">
                  <input type="number" min={1} max={24} style={{ width: 64 }} value={ph.perDay}
                    onChange={(e) => setForm({ ...form, phases: form.phases.map((x, j) => (j === idx ? { ...x, perDay: +e.target.value } : x)) })} /> clips/day
                </label>
                {form.phases.length > 1 && !isLast && (
                  <button type="button" className="secondary small" onClick={() => setForm({ ...form, phases: form.phases.filter((_, j) => j !== idx) })}><Trash2 size={13} /></button>
                )}
              </div>
            );
          })}
          {form.phases.length < 7 && (
            <button type="button" className="secondary small" onClick={() => {
              const last = form.phases.at(-1);
              setForm({ ...form, phases: [...form.phases.slice(0, -1), { days: 4, perDay: Math.max(1, (last?.perDay || 4) - 1) }, last] });
            }}><Plus size={13} /> Add warm-up phase</button>
          )}
        </div>

        <div className="row wrap" style={{ gap: 8, marginTop: 12 }}>
          <button type="button" className="small" disabled={saving} onClick={save}><Save size={13} /> {saving ? 'Saving…' : 'Save warm-up schedule'}</button>
          {savedKeys.includes(accountKey) && <button type="button" className="secondary small" onClick={remove}><Trash2 size={13} /> Delete</button>}
          {msg && <span className="muted small">{msg}</span>}
        </div>
        <ErrorText error={error} />
      </div>
    </details>
  );
}

export default function Calendar() {
  const [d, setD] = useState(null);
  const [view, setView] = useState('upcoming'); // 'upcoming' (30d) | 'past' (35d)
  const [spanDays, setSpanDays] = useState(14); // 14 | 30
  const [from, setFrom] = useState(() => startOfWeek(Date.now()));
  const [over, setOver] = useState(null);
  const [picked, setPicked] = useState(null);
  const act = useAction();

  const load = () => api('/api/calendar?days=30&past=35').then(setD);
  useEffect(() => { act.run(load); const t = setInterval(() => load().catch(() => {}), 30000); return () => clearInterval(t); }, []);

  const toggleAutopilot = () => act.run(async () => {
    const next = !d.autopilotOn;
    await api('/api/autopilot', { body: { on: next } });
    await load();
  });

  const drop = (id, day) => act.run(async () => {
    const p = d.posts.find((x) => x.id === id), at = new Date(day), old = new Date(p.at);
    at.setHours(old.getHours(), old.getMinutes(), 0, 0);
    await api('/api/posts/move', { body: { id, at: +at } });
    await load();
  });

  const setTime = (p, v) => act.run(async () => { await api('/api/posts/move', { body: { id: p.id, at: +new Date(v) } }); setPicked(null); await load(); });
  const local = (ms) => new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);

  if (!d) return act.error ? <ErrorText error={act.error} /> : <p className="muted">Loading…</p>;

  const fc = d.forecast || { readyClips: 0, totalPerDay: 0, runwayDays: null, until: null, newAccountWarning: false };
  const days = view === 'upcoming'
    ? Array.from({ length: spanDays }, (_, i) => plus(from, i))
    : Array.from({ length: 35 }, (_, i) => plus(new Date(), -34 + i)).map((x) => { x.setHours(0, 0, 0, 0); return x; });
  const today = new Date().toDateString();

  return (
    <>
      <p className="muted">
        30-day publishing calendar &amp; 35-day history. Days 1–3 show exact scheduled times; days 4–30 show <code>≈</code> estimated warm-up/automation slots. Posts lock 15 minutes before dispatch.
      </p>

      {/* GLOBAL AUTOPILOT MASTER SWITCH + CONTENT RUNWAY FORECAST */}
      <div className="cal-top-grid">
        <section className={`panel cal-autopilot ${d.autopilotOn ? 'on' : 'paused'}`}>
          <div>
            <strong>Global Autopilot</strong>
            <p className="muted small" style={{ margin: '2px 0 0' }}>
              {d.autopilotOn ? 'Active: scheduled posts & automations dispatch automatically.' : 'Paused: no scheduled posts will publish until turned back on.'}
            </p>
          </div>
          <button type="button" className={d.autopilotOn ? 'secondary small' : 'small'} disabled={act.loading} onClick={toggleAutopilot}>
            <Power size={14} /> {d.autopilotOn ? 'Pause Autopilot' : 'Turn Autopilot ON'}
          </button>
        </section>

        <section className="panel cal-runway">
          <div className="row" style={{ gap: 14, flexWrap: 'wrap' }}>
            <div><span className="muted small">Ready Clips</span><strong style={{ display: 'block', fontSize: 20 }}>{fc.readyClips}</strong></div>
            <div><span className="muted small">Daily Cadence</span><strong style={{ display: 'block', fontSize: 20 }}>{fc.totalPerDay || 0}/day</strong></div>
            <div>
              <span className="muted small">Content Runway</span>
              <strong style={{ display: 'block', fontSize: 20 }}>
                {fc.runwayDays != null ? `${fc.runwayDays} days` : '—'}
              </strong>
            </div>
            {fc.until && (
              <div><span className="muted small">Runs out around</span><strong style={{ display: 'block', fontSize: 16 }}>{shortDate(fc.until)}</strong></div>
            )}
          </div>
        </section>
      </div>

      {fc.newAccountWarning && (
        <p className="notice warn" style={{ marginTop: 10 }}>
          <AlertTriangle size={15} style={{ verticalAlign: '-2px', marginRight: 6 }} />
          <strong>New-Account Warm-up Active:</strong> One or more accounts are in Days 1–7 of warm-up. Keep daily volume low (1–2 clips/day) to avoid early platform throttle or shadowbans.
        </p>
      )}

      <WarmupDrawer onSaved={load} />

      <div className="filters" style={{ marginTop: 12 }}>
        <button type="button" className={`chip-btn ${view === 'upcoming' ? 'on' : ''}`} onClick={() => setView('upcoming')}>
          <CalendarRange size={14} /> Upcoming (30d)
        </button>
        <button type="button" className={`chip-btn ${view === 'past' ? 'on' : ''}`} onClick={() => setView('past')}>
          Past 35 Days
        </button>
        {view === 'upcoming' && (
          <>
            <button className="secondary small" aria-label="Earlier" onClick={() => setFrom(plus(from, -7))}><ChevronLeft size={16} /></button>
            <button className="secondary small" onClick={() => setFrom(startOfWeek(Date.now()))}>Today</button>
            <button className="secondary small" aria-label="Later" onClick={() => setFrom(plus(from, 7))}><ChevronRight size={16} /></button>
            <button type="button" className={`chip-btn ${spanDays === 14 ? 'on' : ''}`} onClick={() => setSpanDays(14)}>2 weeks</button>
            <button type="button" className={`chip-btn ${spanDays === 30 ? 'on' : ''}`} onClick={() => setSpanDays(30)}>30 days</button>
            <strong>{days[0].toLocaleDateString(undefined, { day: 'numeric', month: 'long' })} – {days.at(-1).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}</strong>
          </>
        )}
      </div>

      <ErrorText error={act.error} />

      <div className="calendar">
        {days.map((day) => {
          const a = +day, b = +plus(day, 1);
          const posts = d.posts.filter((p) => p.at >= a && p.at < b).sort((x, y) => x.at - y.at);
          const free = view === 'upcoming' ? (d.slots || []).filter((s) => s.at >= a && s.at < b).sort((x, y) => x.at - y.at) : [];
          return (
            <section
              key={a}
              className={`cal-day ${day.toDateString() === today ? 'today' : ''} ${over === a ? 'over' : ''} ${b < Date.now() ? 'past' : ''}`}
              aria-label={day.toDateString()}
              onDragOver={(e) => { if (b > Date.now()) { e.preventDefault(); setOver(a); } }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => { e.preventDefault(); setOver(null); drop(e.dataTransfer.getData('text/plain'), day); }}
            >
              <h3>{day.toLocaleDateString(undefined, { weekday: 'short' })} <span>{day.getDate()}</span></h3>
              {posts.map((p) => {
                const can = ['review', 'scheduled'].includes(p.status) && !p.locked;
                return (
                  <article key={p.id} className={`cal-post ${TONE[p.status] || ''}`} draggable={can} onDragStart={(e) => e.dataTransfer.setData('text/plain', p.id)}>
                    <button className="link" onClick={() => setPicked(picked === p.id ? null : p.id)} aria-expanded={picked === p.id}>
                      <strong>{time(p.at)}</strong> {p.title}
                    </button>
                    <div className="row wrap" style={{ gap: 4, marginTop: 2 }}>
                      {p.yt > 0 && <span className="pill">YT</span>}
                      {(p.tt > 0 || p.ext?.length > 0) && <span className="pill">TT</span>}
                      {p.ig > 0 && <span className="pill">IG</span>}
                      {p.livePriority && <span className="pill bad">LIVE</span>}
                      {p.locked && <span className="pill ok" title="Dispatches in under 15 minutes"><Lock size={10} /> Locked</span>}
                    </div>
                    <span className="muted">{LABEL[p.status]}</span>
                    {picked === p.id && (
                      <div className="cal-edit">
                        {can && (
                          <label>New time
                            <input type="datetime-local" defaultValue={local(p.at)} onBlur={(e) => e.target.value && +new Date(e.target.value) !== Math.floor(p.at / 60000) * 60000 && setTime(p, e.target.value)} />
                          </label>
                        )}
                        {p.locked && <p className="muted small">Locked (under 15m before publish).</p>}
                        <a href="#/autopost">Open in Posts →</a>
                      </div>
                    )}
                  </article>
                );
              })}
              {free.map((s, idx) => (
                <p key={`${s.at}-${s.id}-${idx}`} className="cal-free" title={s.estimated ? 'Estimated projected slot (days 4–30)' : 'Exact scheduled slot (days 1–3)'}>
                  {s.estimated ? '≈ ' : ''}{time(s.at)} {s.name}
                </p>
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}
