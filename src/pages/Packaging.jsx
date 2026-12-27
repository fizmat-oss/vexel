import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Flame, Eye, Bookmark, Sparkles, RefreshCw, ShieldAlert, Trash2, Search, Layers, Activity, CheckCircle2, AlertTriangle } from 'lucide-react';

const compact = (n) => Intl.NumberFormat('en', { notation: 'compact' }).format(n || 0);

function fileToDataUrl(file) {
  return new Promise((ok, fail) => {
    const r = new FileReader();
    r.onload = () => ok(r.result);
    r.onerror = () => fail(new Error('Could not read file'));
    r.readAsDataURL(file);
  });
}

export default function Packaging({ params }) {
  const [tab, setTab] = useState('sim');
  // Simulator & Heatmap state
  const [variant, setVariant] = useState('A');
  const [titleA, setTitleA] = useState(() => params?.get('title')?.slice(0, 100) || 'I Tested 10 Viral Hooks in 48 Hours — Only 1 Worked');
  const [titleB, setTitleB] = useState('Why 95% of Creators Lose Viewers in 3 Seconds');
  const [thumbTextA, setThumbTextA] = useState('10X PROOF');
  const [thumbTextB, setThumbTextB] = useState('3 SEC FIX');
  const [imgA, setImgA] = useState('');
  const [imgB, setImgB] = useState('');
  const [imgUrl, setImgUrl] = useState('');
  const [channel, setChannel] = useState('Your Channel');
  const [duration, setDuration] = useState('12:48');
  const [feedMode, setFeedMode] = useState('home'); // home | search | sidebar
  const [ytTheme, setYtTheme] = useState('dark');
  const [nicheQuery, setNicheQuery] = useState('');
  const [peers, setPeers] = useState([]);
  const [livePeers, setLivePeers] = useState(false);
  const [showHeat, setShowHeat] = useState(true);
  const [audit, setAudit] = useState(null);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');

  // Swipe File state
  const [swipe, setSwipe] = useState({ folders: ['Thumbnail Inspo', 'Title Frameworks', 'Format Blueprints', 'Outliers'], items: [] });
  const [folderFilter, setFolderFilter] = useState('All');
  const [newSwipe, setNewSwipe] = useState({ title: '', channel: '', url: '', thumbnail: '', folder: 'Title Frameworks', outlier: '' });
  const [remixNiche, setRemixNiche] = useState('');
  const [remixRes, setRemixRes] = useState(null);

  // Tracker state
  const [trackers, setTrackers] = useState([]);
  const [trackUrl, setTrackUrl] = useState('');
  const [trackMsg, setTrackMsg] = useState('');

  // Rescue Doctor state
  const [rescueForm, setRescueForm] = useState({ title: '', views: '', avgViews: '', niche: '', thumbnailText: '', hook: '' });
  const [rescueRes, setRescueRes] = useState(null);

  useEffect(() => {
    api('/api/packaging/peers').then((r) => { setPeers(r.peers || []); setLivePeers(!!r.live); }, () => {});
    api('/api/packaging/swipe').then(setSwipe, () => {});
    api('/api/packaging/trackers').then((r) => setTrackers(r.tracked || []), () => {});
  }, []);

  const curTitle = variant === 'A' ? titleA : titleB;
  const curThumb = variant === 'A' ? imgA : imgB;
  const curThumbText = variant === 'A' ? thumbTextA : thumbTextB;

  async function onUpload(which, file) {
    if (!file) return;
    const url = await fileToDataUrl(file);
    if (which === 'A') setImgA(url); else setImgB(url);
  }

  async function runAudit() {
    setErr(''); setBusy('audit');
    try {
      const payload = { title: curTitle, thumbnailText: curThumbText };
      if (curThumb) payload.imageDataUrl = curThumb;
      else if (imgUrl.trim()) payload.imageUrl = imgUrl.trim();
      else throw new Error('Upload a thumbnail image (Variant A/B) or paste an image URL first.');
      const res = await api('/api/packaging/audit', { body: payload });
      setAudit(res);
      setShowHeat(true);
    } catch (e) { setErr(e.message); } finally { setBusy(''); }
  }

  async function loadNichePeers() {
    setErr(''); setBusy('peers');
    try {
      const r = await api(`/api/packaging/peers?q=${encodeURIComponent(nicheQuery)}`);
      setPeers(r.peers || []);
      setLivePeers(!!r.live);
    } catch (e) { setErr(e.message); } finally { setBusy(''); }
  }

  async function addToSwipe(e) {
    e.preventDefault();
    setErr('');
    try {
      const r = await api('/api/packaging/swipe', { body: newSwipe });
      setSwipe({ folders: r.folders, items: r.items });
      setNewSwipe({ title: '', channel: '', url: '', thumbnail: '', folder: newSwipe.folder, outlier: '' });
    } catch (e2) { setErr(e2.message); }
  }

  async function runRemix(title) {
    setErr(''); setBusy('remix');
    try {
      const r = await api('/api/packaging/remix', { body: { title, niche: remixNiche || 'creator growth' } });
      setRemixRes({ source: title, ...r });
    } catch (e) { setErr(e.message); } finally { setBusy(''); }
  }

  async function addTrack(e) {
    e.preventDefault();
    setErr(''); setTrackMsg(''); setBusy('track');
    try {
      const r = await api('/api/packaging/trackers', { body: { url: trackUrl } });
      setTrackers(r.tracked || []);
      setTrackUrl('');
      setTrackMsg('Snapshot saved! Run "Scan for A/B Swaps" anytime to catch title or thumbnail tests.');
    } catch (e2) { setErr(e2.message); } finally { setBusy(''); }
  }

  async function scanTracks() {
    setErr(''); setTrackMsg(''); setBusy('scan');
    try {
      const r = await api('/api/packaging/trackers/check', { body: {} });
      setTrackers(r.tracked || []);
      setTrackMsg(r.detected?.length ? `Detected ${r.detected.length} live packaging change(s)!` : 'All tracked videos checked — no new swaps since last snapshot.');
    } catch (e) { setErr(e.message); } finally { setBusy(''); }
  }

  async function runRescue(e) {
    e.preventDefault();
    setErr(''); setBusy('rescue');
    try {
      const r = await api('/api/packaging/rescue', { body: rescueForm });
      setRescueRes(r);
    } catch (e2) { setErr(e2.message); } finally { setBusy(''); }
  }

  const yourCard = {
    id: '__yours__',
    yours: true,
    title: curTitle || 'Your Video Title Here',
    channel: channel || 'Your Channel',
    views: 0,
    duration: duration || '12:48',
    ago: 'Just now',
    thumbnail: curThumb || imgUrl,
  };
  const feedCards = [peers[0], yourCard, ...peers.slice(1, 5)].filter(Boolean);

  return (
    <div className="stagger">
      <p className="muted">Test thumbnails & titles inside a live YouTube feed against real niche competitors, inspect local Computer Vision eye-tracking heatmaps, curate a packaging Swipe File, spy on competitor A/B swaps, and rescue underperforming videos.</p>

      <div className="tabs">
        <button type="button" className={tab === 'sim' ? '' : 'secondary'} onClick={() => setTab('sim')}><Eye size={15} /> Feed Simulator & Heatmap</button>
        <button type="button" className={tab === 'swipe' ? '' : 'secondary'} onClick={() => setTab('swipe')}><Bookmark size={15} /> Swipe File ({swipe.items.length})</button>
        <button type="button" className={tab === 'spy' ? '' : 'secondary'} onClick={() => setTab('spy')}><Activity size={15} /> A/B Change Spy ({trackers.length})</button>
        <button type="button" className={tab === 'rescue' ? '' : 'secondary'} onClick={() => setTab('rescue')}><ShieldAlert size={15} /> Pre-Flight & Rescue Doctor</button>
      </div>

      {err && <p className="error" role="alert">{err}</p>}

      {tab === 'sim' && (
        <div className="pkg-grid">
          <div className="panel">
            <div className="job-head">
              <h2>Packaging Controls</h2>
              <div className="row">
                <button type="button" className={`small ${variant === 'A' ? '' : 'secondary'}`} onClick={() => setVariant('A')}>Variant A</button>
                <button type="button" className={`small ${variant === 'B' ? '' : 'secondary'}`} onClick={() => setVariant('B')}>Variant B</button>
              </div>
            </div>

            <div className="form compact">
              <label>
                Title ({variant}) <span className="muted">{curTitle.length}/65 chars {curTitle.length > 65 ? '· truncates on mobile' : '· crisp'}</span>
                <input value={curTitle} onChange={(e) => variant === 'A' ? setTitleA(e.target.value) : setTitleB(e.target.value)} maxLength={100} />
              </label>

              <label>
                Text printed inside thumbnail (for duplication check)
                <input value={curThumbText} onChange={(e) => variant === 'A' ? setThumbTextA(e.target.value) : setThumbTextB(e.target.value)} placeholder="e.g. 10X PROOF (leave blank if no text)" />
              </label>

              <div className="row wrap">
                <label className="file-btn">
                  <Layers size={15} /> Upload Thumb {variant}
                  <input type="file" accept="image/*" onChange={(e) => onUpload(variant, e.target.files?.[0])} />
                </label>
                <input style={{ flex: 1, minWidth: 160 }} value={imgUrl} onChange={(e) => setImgUrl(e.target.value)} placeholder="…or paste image URL (https://…)" />
              </div>

              <div className="row">
                <label style={{ flex: 1 }}>Channel Name<input value={channel} onChange={(e) => setChannel(e.target.value)} /></label>
                <label style={{ width: 110 }}>Duration<input value={duration} onChange={(e) => setDuration(e.target.value)} /></label>
              </div>

              <div className="row wrap">
                <input value={nicheQuery} onChange={(e) => setNicheQuery(e.target.value)} placeholder="Compare against live niche (e.g. minecraft, finance, AI tools)" />
                <button type="button" className="secondary" disabled={busy === 'peers'} onClick={loadNichePeers}><Search size={15} /> {busy === 'peers' ? 'Loading…' : 'Load Live Feed'}</button>
              </div>

              <div className="row wrap">
                <button type="button" disabled={busy === 'audit'} onClick={runAudit}><Flame size={15} /> {busy === 'audit' ? 'Analyzing…' : 'Run Attention Heatmap & CTR Audit'}</button>
                {audit && (
                  <label className="uq-check">
                    <input type="checkbox" checked={showHeat} onChange={(e) => setShowHeat(e.target.checked)} /> Overlay Heatmap
                  </label>
                )}
              </div>
            </div>

            {audit && (
              <div className="pkg-audit">
                <div className="pkg-score-head">
                  <div className={`pkg-grade g-${audit.grade}`}>{audit.grade}</div>
                  <div>
                    <strong>Packaging CTR Readiness: {audit.overall}/100</strong>
                    <div className="muted">Primary Eye Focus: ({Math.round(audit.focalPoint.x * 100)}%, {Math.round(audit.focalPoint.y * 100)}%) {audit.faceDetected ? '· Face detected' : ''}</div>
                  </div>
                </div>
                <div className="pkg-bars">
                  {Object.entries(audit.metrics).map(([k, v]) => (
                    <div key={k} className="pkg-bar-item">
                      <span>{k}</span>
                      <div className="bar-track"><i className="bar-fill" style={{ width: `${v}%`, background: v >= 75 ? 'var(--good)' : v >= 55 ? 'var(--ok)' : 'var(--bad)' }} /></div>
                      <b>{v}</b>
                    </div>
                  ))}
                </div>
                {audit.warnings?.length > 0 && (
                  <ul className="pkg-notes warn">
                    {audit.warnings.map((w, i) => <li key={i}><AlertTriangle size={14} /> {w}</li>)}
                  </ul>
                )}
                {audit.strengths?.length > 0 && (
                  <ul className="pkg-notes ok">
                    {audit.strengths.map((s, i) => <li key={i}><CheckCircle2 size={14} /> {s}</li>)}
                  </ul>
                )}
              </div>
            )}
          </div>

          <div className="panel">
            <div className="job-head">
              <h2>YouTube Context Simulator {livePeers && <span className="pill good">Live Niche Peers</span>}</h2>
              <div className="row wrap">
                <select value={feedMode} onChange={(e) => setFeedMode(e.target.value)}>
                  <option value="home">Home Feed</option>
                  <option value="search">Search Results</option>
                  <option value="sidebar">Suggested Sidebar</option>
                </select>
                <select value={ytTheme} onChange={(e) => setYtTheme(e.target.value)}>
                  <option value="dark">YouTube Dark</option>
                  <option value="light">YouTube Light</option>
                </select>
              </div>
            </div>

            <div className={`yt-sim ${ytTheme} mode-${feedMode}`}>
              {feedCards.map((v) => (
                <article key={v.id} className={`yt-card ${v.yours ? 'yours' : ''}`}>
                  <div className="yt-thumb-box">
                    {v.thumbnail ? (
                      <img src={v.thumbnail} alt="" />
                    ) : (
                      <div className="yt-thumb-ph">{v.yours ? (curThumbText || 'Upload Thumbnail') : v.channel}</div>
                    )}
                    {v.yours && showHeat && audit?.heatmapDataUrl && (
                      <img className="yt-heat" src={audit.heatmapDataUrl} alt="Attention Heatmap" />
                    )}
                    <span className="yt-dur">{v.duration}</span>
                    {v.yours && <span className="yt-you-badge">YOURS ({variant})</span>}
                    {!v.yours && v.outlier > 0 && <span className="yt-out-badge">{v.outlier}×</span>}
                  </div>
                  <div className="yt-meta">
                    <strong className="clamp2">{v.title}</strong>
                    <span className="yt-sub">{v.channel} · {v.yours ? 'Preview' : `${compact(v.views)} views`} · {v.ago}</span>
                  </div>
                </article>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'swipe' && (
        <div className="panel">
          <h2>Packaging Swipe File & Title Formula Remix</h2>
          <form className="row wrap" style={{ marginBottom: 14 }} onSubmit={addToSwipe}>
            <input style={{ flex: '2 1 240px' }} value={newSwipe.title} onChange={(e) => setNewSwipe({ ...newSwipe, title: e.target.value })} placeholder="Winning outlier title to bookmark…" required />
            <input style={{ flex: '1 1 130px' }} value={newSwipe.channel} onChange={(e) => setNewSwipe({ ...newSwipe, channel: e.target.value })} placeholder="Channel" />
            <input style={{ flex: '1 1 180px' }} value={newSwipe.url} onChange={(e) => setNewSwipe({ ...newSwipe, url: e.target.value })} placeholder="Video URL (optional)" />
            <select value={newSwipe.folder} onChange={(e) => setNewSwipe({ ...newSwipe, folder: e.target.value })}>
              {swipe.folders.map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
            <button type="submit"><Bookmark size={15} /> Save</button>
          </form>

          <div className="row wrap" style={{ marginBottom: 14 }}>
            {['All', ...swipe.folders].map((f) => (
              <button key={f} type="button" className={`small ${folderFilter === f ? '' : 'secondary'}`} onClick={() => setFolderFilter(f)}>{f}</button>
            ))}
            <input style={{ marginLeft: 'auto', maxWidth: 260 }} value={remixNiche} onChange={(e) => setRemixNiche(e.target.value)} placeholder="Your niche for AI Remix…" />
          </div>

          {remixRes && (
            <div className="notice" style={{ marginBottom: 14 }}>
              <div className="job-head">
                <strong>Formula Extracted: <code>{remixRes.formula}</code></strong>
                <button type="button" className="small secondary" onClick={() => setRemixRes(null)}>Close</button>
              </div>
              <p className="muted" style={{ margin: '4px 0 10px' }}>{remixRes.psychology}</p>
              <div className="pkg-pivots">
                {(remixRes.remixes || []).map((rx, i) => (
                  <div key={i} className="panel" style={{ margin: 0, padding: 12 }}>
                    <strong>{rx.title}</strong>
                    <div className="muted" style={{ marginTop: 4 }}>Thumb Text: <code>{rx.thumbText}</code></div>
                    <p className="muted" style={{ margin: '6px 0 0' }}>{rx.visualConcept}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {swipe.items.length === 0 ? (
            <p className="muted">Your Swipe File is empty. Save outlier videos from the Outliers/Research pages or add a winning title above.</p>
          ) : (
            <ul className="list">
              {swipe.items.filter((x) => folderFilter === 'All' || x.folder === folderFilter).map((item) => (
                <li key={item.id} style={{ alignItems: 'flex-start' }}>
                  <div style={{ flex: 1 }}>
                    <div className="row wrap" style={{ gap: 8 }}>
                      <span className="pill">{item.folder}</span>
                      {item.outlier > 0 && <span className="pill good">{item.outlier}×</span>}
                      <strong>{item.title}</strong>
                    </div>
                    <div className="muted" style={{ marginTop: 4 }}>
                      Formula: <code>{item.formula}</code> {item.channel && `· ${item.channel}`} {item.views > 0 && `· ${compact(item.views)} views`}
                    </div>
                  </div>
                  <div className="row">
                    <button type="button" className="small" disabled={busy === 'remix'} onClick={() => runRemix(item.title)}><Sparkles size={13} /> Remix</button>
                    <button type="button" className="small secondary" onClick={async () => setSwipe(await api(`/api/packaging/swipe?id=${item.id}`, { method: 'DELETE' }))}><Trash2 size={13} /></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'spy' && (
        <div className="panel">
          <div className="job-head">
            <h2>Competitor Thumbnail & Title A/B Change Spy</h2>
            <button type="button" className="secondary" disabled={busy === 'scan'} onClick={scanTracks}><RefreshCw size={15} /> {busy === 'scan' ? 'Scanning…' : 'Scan for A/B Swaps Now'}</button>
          </div>
          <p className="muted">Track top competitor videos to catch live title edits and thumbnail A/B tests automatically (ViewStats-style).</p>
          <form className="row wrap" style={{ marginBottom: 14 }} onSubmit={addTrack}>
            <input value={trackUrl} onChange={(e) => setTrackUrl(e.target.value)} placeholder="Paste YouTube video URL (https://youtube.com/watch?v=…)" required />
            <button type="submit" disabled={busy === 'track'}>Track Video</button>
          </form>
          {trackMsg && <p className="notice">{trackMsg}</p>}
          {trackers.length === 0 ? (
            <p className="muted">No videos tracked yet. Paste a competitor URL above to take an initial title + thumbnail fingerprint snapshot.</p>
          ) : (
            <ul className="list">
              {trackers.map((t) => (
                <li key={t.id} style={{ alignItems: 'flex-start' }}>
                  <img src={t.thumbnailUrl} alt="" width={112} height={63} style={{ borderRadius: 8, objectFit: 'cover', flex: 'none' }} />
                  <div style={{ flex: 1 }}>
                    <strong>{t.currentTitle}</strong>
                    <div className="muted">{t.author} · {t.changesCount || 0} swap(s) detected · Last checked {new Date(t.lastChecked).toLocaleString()}</div>
                    <div className="muted" style={{ marginTop: 4 }}>
                      History: {(t.history || []).slice(0, 3).map((h, i) => `${h.event} (${new Date(h.at).toLocaleDateString()})`).join(' → ')}
                    </div>
                  </div>
                  <button type="button" className="small secondary" onClick={async () => setTrackers((await api(`/api/packaging/trackers?id=${t.id}`, { method: 'DELETE' })).tracked || [])}><Trash2 size={13} /></button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === 'rescue' && (
        <div className="panel">
          <h2>Pre-Flight Launch Audit & "Rescue Flopped Video" Doctor</h2>
          <p className="muted">Diagnose why a video stalled (or check an upcoming upload before launch) and get 3 competing high-CTR Title + Thumbnail + 0–5s Hook pivots.</p>
          <form className="form" onSubmit={runRescue}>
            <label>Video Title<input value={rescueForm.title} onChange={(e) => setRescueForm({ ...rescueForm, title: e.target.value })} placeholder="Paste your underperforming or draft video title" required /></label>
            <div className="row wrap">
              <label style={{ flex: 1 }}>Current Views (optional)<input type="number" value={rescueForm.views} onChange={(e) => setRescueForm({ ...rescueForm, views: e.target.value })} placeholder="e.g. 420" /></label>
              <label style={{ flex: 1 }}>Channel Avg Views<input type="number" value={rescueForm.avgViews} onChange={(e) => setRescueForm({ ...rescueForm, avgViews: e.target.value })} placeholder="e.g. 8500" /></label>
              <label style={{ flex: 1 }}>Niche<input value={rescueForm.niche} onChange={(e) => setRescueForm({ ...rescueForm, niche: e.target.value })} placeholder="e.g. tech, gaming, finance" /></label>
            </div>
            <div className="row wrap">
              <label style={{ flex: 1 }}>Thumbnail Text (optional)<input value={rescueForm.thumbnailText} onChange={(e) => setRescueForm({ ...rescueForm, thumbnailText: e.target.value })} placeholder="Text on thumbnail" /></label>
              <label style={{ flex: 2 }}>First 5-Second Hook Line (optional)<input value={rescueForm.hook} onChange={(e) => setRescueForm({ ...rescueForm, hook: e.target.value })} placeholder="What you say in the first 5 seconds…" /></label>
            </div>
            <button type="submit" disabled={busy === 'rescue'}><Sparkles size={15} /> {busy === 'rescue' ? 'Diagnosing…' : 'Diagnose & Generate 3 Rescue Pivots'}</button>
          </form>

          {rescueRes && (
            <div style={{ marginTop: 18 }}>
              <div className="notice" style={{ marginBottom: 14 }}>
                <div className="row wrap" style={{ justifyContent: 'space-between' }}>
                  <strong>#1 Bottleneck: <span style={{ color: 'var(--ok)' }}>{rescueRes.bottleneck}</span></strong>
                  <span className={`pill ${rescueRes.preflightScore >= 75 ? 'good' : rescueRes.preflightScore >= 55 ? 'ok' : 'bad'}`}>Launch Readiness: {rescueRes.preflightScore}/100</span>
                </div>
                <p style={{ margin: '8px 0 0' }}>{rescueRes.diagnosis}</p>
              </div>
              <div className="pkg-pivots">
                {(rescueRes.pivots || []).map((p, i) => (
                  <div key={i} className="panel" style={{ margin: 0, border: '1px solid var(--line)' }}>
                    <span className="pill good">{p.angle}</span>
                    <h3 style={{ margin: '8px 0 4px', fontSize: 16 }}>{p.newTitle}</h3>
                    <div className="muted">Thumbnail Text: <code>{p.thumbText}</code></div>
                    <p style={{ fontSize: 13.5, margin: '8px 0' }}><b>Visual:</b> {p.thumbConcept}</p>
                    <p style={{ fontSize: 13.5, margin: '6px 0' }}><b>0–5s Hook:</b> “{p.newHook}”</p>
                    <p className="muted" style={{ margin: '6px 0 0' }}>{p.whyItWins}</p>
                    <button type="button" className="small secondary" style={{ marginTop: 10 }} onClick={() => { setTitleB(p.newTitle); setThumbTextB(p.thumbText); setVariant('B'); setTab('sim'); }}>Load into Feed Simulator (B)</button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
