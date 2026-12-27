import { useCallback, useEffect, useMemo, useState } from 'react';
import { Radio, RefreshCw, Plus, Trash2, OctagonAlert, Play, ShieldAlert, Send, ArrowUpDown } from 'lucide-react';
import { api } from '../api.js';
import { ErrorText } from '../ui.jsx';
import BlurEditor from '../BlurEditor.jsx';

const PLATFORM_LABEL = { twitch: 'Twitch', youtube: 'YouTube Live', kick: 'Kick' };

function scoreTone(v) {
  if (v >= 75) return 'good';
  if (v >= 55) return 'ok';
  return 'bad';
}

export default function Streamers() {
  const [dash, setDash] = useState(null);
  const [uqPresets, setUqPresets] = useState([]);
  const [accounts, setAccounts] = useState({ yt: [], tt: [], ig: [] });
  const [form, setForm] = useState({
    input: '', platform: 'twitch', name: '', uqPreset: 'classic', prompt: '',
    segmentMinutes: 10, minScore: 65, maxClipsPerSegment: 3, language: '',
    recordOn: true, editOn: true, publishOn: false,
    yt: [], ext: '',
  });
  const [openBlurId, setOpenBlurId] = useState('');
  const [checkingId, setCheckingId] = useState('');
  const [selectedMoment, setSelectedMoment] = useState(null);
  const [sortBy, setSortBy] = useState('score');
  const [sortDir, setSortDir] = useState('desc');
  const [search, setSearch] = useState('');
  const [pubPlatforms, setPubPlatforms] = useState({ yt: true, tt: false, ig: false });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const flash = (m) => { setNotice(m); setTimeout(() => setNotice((x) => (x === m ? '' : x)), 3500); };

  const load = useCallback(async () => {
    try {
      const [d, uqRes, setRes] = await Promise.all([
        api('/api/streamers'),
        api('/api/uq').catch(() => ({ presets: [] })),
        api('/api/settings').catch(() => ({ youtubeAccounts: [] })),
      ]);
      setDash(d);
      setUqPresets(uqRes.presets || []);
      setAccounts((old) => ({ ...old, yt: setRes.youtubeAccounts || [] }));
      if (!selectedMoment && d.moments?.length) setSelectedMoment(d.moments[0]);
    } catch (e) { setError(e.message); }
  }, [selectedMoment]);

  useEffect(() => {
    load();
    api('/api/tiktok/accounts').then((tt) => setAccounts((a) => ({ ...a, tt: Array.isArray(tt) ? tt : [] })), () => {});
    api('/api/instagram/accounts').then((ig) => setAccounts((a) => ({ ...a, ig: Array.isArray(ig) ? ig : [] })), () => {});
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, []);

  async function addStreamer(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api('/api/streamers', { body: form });
      setForm((f) => ({ ...f, input: '', name: '' }));
      await load();
      flash('Streamer added to live tracker.');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  async function toggleStage(s, key, val) {
    setError('');
    try {
      await api('/api/streamers/stages', { body: { id: s.id, [key]: val } });
      await load();
    } catch (err) { setError(err.message); }
  }

  async function updateStreamerField(s, patch) {
    setError('');
    try {
      await api('/api/streamers', { body: { id: s.id, ...patch } });
      await load();
    } catch (err) { setError(err.message); }
  }

  async function checkNow(id) {
    setCheckingId(id); setError('');
    try {
      const r = await api('/api/streamers/check', { body: { id } });
      await load();
      flash(r.live ? `${r.name} is LIVE (${r.viewers} viewers)!` : `${r.name} is currently offline.`);
    } catch (err) { setError(err.message); }
    finally { setCheckingId(''); }
  }

  async function toggleStopAll() {
    const next = !dash?.globalStop;
    if (next && !confirm('Stop all live stream recordings and pause automatic publishing?')) return;
    try {
      await api('/api/streamers/stop-all', { body: { on: next } });
      await load();
      flash(next ? 'Global Stop-All activated.' : 'Live tracker resumed.');
    } catch (err) { setError(err.message); }
  }

  async function removeStreamer(s) {
    if (!confirm(`Stop tracking ${s.name}?`)) return;
    try {
      await api(`/api/streamers?id=${encodeURIComponent(s.id)}`, { method: 'DELETE' });
      await load();
      flash('Streamer removed.');
    } catch (err) { setError(err.message); }
  }

  async function queueMoment(m) {
    setBusy(true); setError('');
    try {
      const yt = pubPlatforms.yt ? accounts.yt.slice(0, 1).map((a) => a.id) : [];
      const ig = pubPlatforms.ig ? accounts.ig.slice(0, 1).map((a) => a.id) : [];
      const tt = pubPlatforms.tt && accounts.tt[0]
        ? { [accounts.tt[0].id]: { privacy: 'PUBLIC_TO_EVERYONE', caption: '', comment: true, duet: true, stitch: true, consent: false } }
        : {};
      await api('/api/streamers/publish', { body: { jobId: m.jobId, clipIndex: m.clipIndex, yt, tt, ig } });
      flash(`Queued "${m.title}" into Posts.`);
      await load();
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  const sortedMoments = useMemo(() => {
    const list = (dash?.moments || []).filter((m) => {
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (m.title || '').toLowerCase().includes(q) || (m.sourceName || '').toLowerCase().includes(q) || (m.category || '').toLowerCase().includes(q);
    });
    const mul = sortDir === 'desc' ? -1 : 1;
    return [...list].sort((a, b) => ((a[sortBy] || 0) - (b[sortBy] || 0)) * mul);
  }, [dash?.moments, sortBy, sortDir, search]);

  const changeSort = (col) => {
    if (sortBy === col) setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    else { setSortBy(col); setSortDir('desc'); }
  };

  const kpis = dash?.kpis || { liveNow: 0, recordingNow: 0, clipsToday: 0, queued: 0, published24h: 0, problems: 0 };

  return (
    <div className="str-page">
      <p className="muted">
        Track live streamers on <strong>Twitch</strong>, <strong>YouTube Live</strong>, and <strong>Kick</strong>. Vexel polls every 60 seconds, records rolling segments while live, captures Twitch chat hype spikes, cuts &amp; uniqualizes viral moments with 4-axis AI scoring, and dispatches top clips to your publishing queue.
      </p>

      <ErrorText error={error} />
      {notice && <p className="notice">{notice}</p>}

      {/* TOP OVERVIEW KPI STRIP + GLOBAL STOP-ALL */}
      <div className="str-kpi-bar">
        <div className="panel str-kpi"><span className="muted small">Live Now</span><strong className={kpis.liveNow ? 'str-live-num' : ''}>{kpis.liveNow}</strong><span className="muted small">{kpis.recordingNow} recording</span></div>
        <div className="panel str-kpi"><span className="muted small">Clips Today</span><strong>{kpis.clipsToday}</strong></div>
        <div className="panel str-kpi"><span className="muted small">Queued Posts</span><strong>{kpis.queued}</strong></div>
        <div className="panel str-kpi"><span className="muted small">Published 24h</span><strong>{kpis.published24h}</strong></div>
        <div className="panel str-kpi"><span className="muted small">Problems</span><strong className={kpis.problems ? 'str-err-num' : ''}>{kpis.problems}</strong></div>
        <button type="button" className={`str-stop-all ${dash?.globalStop ? 'stopped' : ''}`} onClick={toggleStopAll}>
          <OctagonAlert size={18} />
          {dash?.globalStop ? 'Resume All Pipelines' : 'Stop All Live Recorders'}
        </button>
      </div>

      {/* ADD STREAMER FORM */}
      <section className="panel" style={{ marginTop: 14 }}>
        <h2 style={{ marginTop: 0 }}>Track a Live Streamer</h2>
        <form className="str-add-grid" onSubmit={addStreamer}>
          <label>
            Channel URL or handle
            <input required value={form.input} onChange={(e) => setForm({ ...form, input: e.target.value })} placeholder="https://twitch.tv/xqc or @ishowspeed or kick.com/..." />
          </label>
          <label>
            Platform (if bare handle)
            <select value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
              <option value="twitch">Twitch (+ live chat spikes)</option>
              <option value="youtube">YouTube Live</option>
              <option value="kick">Kick</option>
            </select>
          </label>
          <label>
            Uniqualize Preset
            <select value={form.uqPreset} onChange={(e) => setForm({ ...form, uqPreset: e.target.value })}>
              <option value="">Default Vexel style</option>
              {uqPresets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label>
            Segment length
            <select value={form.segmentMinutes} onChange={(e) => setForm({ ...form, segmentMinutes: +e.target.value })}>
              <option value={5}>5 minutes</option>
              <option value={10}>10 minutes</option>
              <option value={15}>15 minutes</option>
            </select>
          </label>
          <label>
            Min auto-publish score
            <input type="number" min={0} max={100} value={form.minScore} onChange={(e) => setForm({ ...form, minScore: +e.target.value })} />
          </label>
          <label style={{ gridColumn: '1 / -2' }}>
            AI focus prompt (ClipAnything — optional)
            <input value={form.prompt} maxLength={300} onChange={(e) => setForm({ ...form, prompt: e.target.value })} placeholder='e.g. "Clip crazy clutches, rages, or funny chat moments"' />
          </label>
          <button type="submit" disabled={busy} style={{ alignSelf: 'end' }}>
            <Plus size={15} /> Track Streamer
          </button>
        </form>
      </section>

      {/* STREAMER 3-STAGE PIPELINE CARDS */}
      <section style={{ marginTop: 16 }}>
        <h2>Tracked Streamers ({dash?.streamers?.length || 0})</h2>
        {(!dash?.streamers || dash.streamers.length === 0) && (
          <p className="muted">No streamers added yet. Paste a Twitch, YouTube Live, or Kick link above to start live tracking.</p>
        )}
        <div className="str-cards">
          {(dash?.streamers || []).map((s) => (
            <article key={s.id} className={`panel str-card ${s.live ? 'is-live' : ''}`}>
              <div className="row wrap" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <div className="row" style={{ gap: 8 }}>
                  <span className={`pill ${s.live ? 'bad' : ''}`}>
                    <Radio size={12} style={{ marginRight: 4, verticalAlign: '-1px' }} />
                    {s.live ? `LIVE · ${s.viewers || 0}` : 'OFFLINE'}
                  </span>
                  <strong>{s.name}</strong>
                  <span className="pill">{PLATFORM_LABEL[s.platform] || s.platform}</span>
                  {s.recording && <span className="pill good">Recording</span>}
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <button type="button" className="secondary small" disabled={checkingId === s.id} onClick={() => checkNow(s.id)}>
                    <RefreshCw size={13} /> {checkingId === s.id ? 'Checking…' : 'Check Live'}
                  </button>
                  <button type="button" className="secondary small" onClick={() => setOpenBlurId(openBlurId === s.id ? '' : s.id)}>
                    <ShieldAlert size={13} /> Ad Blur ({s.blurZonesCount || 0})
                  </button>
                  <button type="button" className="secondary small" onClick={() => removeStreamer(s)} title="Remove">
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>

              {s.title && <p className="muted small" style={{ margin: '6px 0 0' }}>{s.game ? `[${s.game}] ` : ''}{s.title}</p>}
              {s.lastError && <p className="error small" style={{ margin: '6px 0 0' }}>{s.lastError}</p>}

              {/* 3 INDEPENDENT PIPELINE STAGE SWITCHES */}
              <div className="str-stages">
                <label className={`str-stage ${s.recordOn ? 'on' : ''}`}>
                  <input type="checkbox" checked={s.recordOn} onChange={(e) => toggleStage(s, 'recordOn', e.target.checked)} />
                  <div><strong>1. Record</strong><span className="muted small">Segments ({s.segmentMinutes}m)</span></div>
                </label>
                <label className={`str-stage ${s.editOn ? 'on' : ''}`}>
                  <input type="checkbox" checked={s.editOn} onChange={(e) => toggleStage(s, 'editOn', e.target.checked)} />
                  <div><strong>2. Edit &amp; Score</strong><span className="muted small">AI + Uniqualize</span></div>
                </label>
                <label className={`str-stage ${s.publishOn ? 'on' : ''}`}>
                  <input type="checkbox" checked={s.publishOn} onChange={(e) => toggleStage(s, 'publishOn', e.target.checked)} />
                  <div><strong>3. Auto-Publish</strong><span className="muted small">Score ≥ {s.minScore}</span></div>
                </label>
              </div>

              <div className="row wrap" style={{ marginTop: 10, gap: 10 }}>
                <label className="small">
                  Preset:{' '}
                  <select value={s.uqPreset || ''} onChange={(e) => updateStreamerField(s, { uqPreset: e.target.value })}>
                    <option value="">Default</option>
                    {uqPresets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
                <label className="small">
                  Min score:{' '}
                  <input type="number" min={0} max={100} style={{ width: 68 }} value={s.minScore} onChange={(e) => updateStreamerField(s, { minScore: +e.target.value })} />
                </label>
                <label className="small">
                  Daily cap:{' '}
                  <input type="number" min={0} max={30} style={{ width: 62 }} value={s.dailyCap ?? 6} onChange={(e) => updateStreamerField(s, { dailyCap: +e.target.value })} />
                </label>
                <label className="small">
                  Buffer max:{' '}
                  <input type="number" min={0} max={50} style={{ width: 62 }} value={s.bufferLimit ?? 9} onChange={(e) => updateStreamerField(s, { bufferLimit: +e.target.value })} />
                </label>
                <label className="check small" title="When offline and buffer hits 0, automatically clip 1 recent VOD so the channel never runs dry">
                  <input type="checkbox" checked={!!s.vodFallback} onChange={(e) => updateStreamerField(s, { vodFallback: e.target.checked })} />
                  VOD fallback
                </label>
                {s.budget && (
                  <span className={`pill ${s.budget.shouldRecord ? 'good' : 'ok'}`} title={s.budget.reason || 'Ready to record & cut when live'}>
                    {s.budget.shouldRecord ? `Buffer ${s.budget.queued}/${s.budget.bufferLimit || '∞'} · Today ${s.budget.madeToday}/${s.budget.dailyCap || '∞'}` : s.budget.reason}
                  </span>
                )}
                <span className="muted small" style={{ marginLeft: 'auto' }}>Segments captured: {s.segmentsCount || 0}</span>
              </div>

              {openBlurId === s.id && (
                <div style={{ marginTop: 12, paddingTop: 12, borderTop: '1px solid var(--border)' }}>
                  <BlurEditor target={s.blurTarget} title={`Webcam Ad Blur — ${s.name}`} onSaved={load} />
                </div>
              )}
            </article>
          ))}
        </div>
      </section>

      {/* SORTABLE 4-AXIS MOMENT SCORING TABLE + SIDE-BY-SIDE 9:16 PLAYER */}
      <section style={{ marginTop: 22 }}>
        <div className="row wrap" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>4-Axis AI Moment Scoring Table ({sortedMoments.length})</h2>
          <div className="row wrap" style={{ gap: 8 }}>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter clips…" style={{ width: 180 }} />
            <div className="row" style={{ gap: 4 }}>
              <button type="button" className={`chip-btn ${pubPlatforms.yt ? 'on' : ''}`} onClick={() => setPubPlatforms((p) => ({ ...p, yt: !p.yt }))}>YouTube</button>
              <button type="button" className={`chip-btn ${pubPlatforms.tt ? 'on' : ''}`} onClick={() => setPubPlatforms((p) => ({ ...p, tt: !p.tt }))}>TikTok</button>
              <button type="button" className={`chip-btn ${pubPlatforms.ig ? 'on' : ''}`} onClick={() => setPubPlatforms((p) => ({ ...p, ig: !p.ig }))}>Instagram</button>
            </div>
          </div>
        </div>

        <div className="str-table-layout">
          <div className="panel str-table-wrap">
            {sortedMoments.length === 0 ? (
              <p className="muted" style={{ padding: 12 }}>No rendered clips yet. Clips from live stream segments and the Shorts maker will appear here with 4-axis scores.</p>
            ) : (
              <table className="str-table">
                <thead>
                  <tr>
                    <th>Clip</th>
                    <th><button type="button" className="link" onClick={() => changeSort('score')}>Total <ArrowUpDown size={12} /></button></th>
                    <th><button type="button" className="link" onClick={() => changeSort('chatScore')}>Chat <ArrowUpDown size={12} /></button></th>
                    <th><button type="button" className="link" onClick={() => changeSort('emotionScore')}>Emotion <ArrowUpDown size={12} /></button></th>
                    <th><button type="button" className="link" onClick={() => changeSort('thoughtScore')}>Thought <ArrowUpDown size={12} /></button></th>
                    <th><button type="button" className="link" onClick={() => changeSort('silenceScore')}>Pacing <ArrowUpDown size={12} /></button></th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {sortedMoments.map((m) => (
                    <tr key={m.id} className={selectedMoment?.id === m.id ? 'selected' : ''} onClick={() => setSelectedMoment(m)}>
                      <td>
                        <div className="str-clip-title">
                          <strong>{m.title}</strong>
                          <div className="row wrap" style={{ gap: 4, marginTop: 2 }}>
                            <span className="muted small">{m.sourceName} · {m.duration}s</span>
                            {m.liveSource && <span className="pill bad">LIVE</span>}
                            {m.profanity?.found && <span className="pill ok">Profanity ({m.profanity.count})</span>}
                            {m.adult18?.found && <span className="pill bad">18+</span>}
                          </div>
                        </div>
                      </td>
                      <td><span className={`pill ${scoreTone(m.score)}`}>{m.score}</span></td>
                      <td><span className={`pill ${scoreTone(m.chatScore)}`}>{m.chatScore}</span></td>
                      <td><span className={`pill ${scoreTone(m.emotionScore)}`}>{m.emotionScore}</span></td>
                      <td><span className={`pill ${scoreTone(m.thoughtScore)}`}>{m.thoughtScore}</span></td>
                      <td><span className={`pill ${scoreTone(m.silenceScore)}`}>{m.silenceScore}</span></td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <button type="button" className="secondary small" disabled={busy} onClick={() => queueMoment(m)} title="Queue to selected platforms">
                          <Send size={13} /> Queue
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          {/* SIDE-BY-SIDE 9:16 CLIP PLAYER */}
          <aside className="panel str-player-col">
            {selectedMoment ? (
              <>
                <div className="str-player-frame">
                  <video key={selectedMoment.videoUrl} controls playsInline src={selectedMoment.videoUrl} />
                </div>
                <strong style={{ marginTop: 8, display: 'block' }}>{selectedMoment.title}</strong>
                {selectedMoment.hook && <p className="muted small" style={{ margin: '4px 0' }}>Hook: {selectedMoment.hook}</p>}
                {selectedMoment.reason && <p className="muted small" style={{ margin: '4px 0' }}>{selectedMoment.reason}</p>}
                <div className="row wrap" style={{ gap: 6, marginTop: 6 }}>
                  <span className={`pill ${scoreTone(selectedMoment.chatScore)}`}>Chat {selectedMoment.chatScore}</span>
                  <span className={`pill ${scoreTone(selectedMoment.emotionScore)}`}>Emotion {selectedMoment.emotionScore}</span>
                  <span className={`pill ${scoreTone(selectedMoment.thoughtScore)}`}>Thought {selectedMoment.thoughtScore}</span>
                  <span className={`pill ${scoreTone(selectedMoment.silenceScore)}`}>Pacing {selectedMoment.silenceScore}</span>
                </div>
                <button type="button" className="small" style={{ width: '100%', marginTop: 10 }} disabled={busy} onClick={() => queueMoment(selectedMoment)}>
                  <Send size={13} /> Send to Publish Queue
                </button>
              </>
            ) : (
              <div className="muted small" style={{ padding: 20, textAlign: 'center' }}>
                <Play size={22} style={{ opacity: 0.4, marginBottom: 6 }} /><br />
                Click any moment row to preview the 9:16 clip here.
              </div>
            )}
          </aside>
        </div>
      </section>
    </div>
  );
}
