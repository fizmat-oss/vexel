import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { DollarSign, Sparkles, Radar, Bookmark, Microscope, TrendingUp } from 'lucide-react';

const compact = (n) => Intl.NumberFormat('en', { notation: 'compact' }).format(n || 0);

export default function Niches() {
  const [niches, setNiches] = useState([]);
  const [cat, setCat] = useState('All');
  const [sortBy, setSortBy] = useState('opportunity');
  const [monthlyViews, setMonthlyViews] = useState(250000);
  const [scanRes, setScanRes] = useState(null);
  const [scanBusy, setScanBusy] = useState('');
  const [customScan, setCustomScan] = useState('');
  const [subTopic, setSubTopic] = useState('');
  const [subGoal, setSubGoal] = useState('high RPM faceless YouTube');
  const [subRes, setSubRes] = useState(null);
  const [subBusy, setSubBusy] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');
  const [err, setErr] = useState('');

  useEffect(() => {
    api('/api/growth/niches').then((r) => setNiches(r.niches || []), (e) => setErr(e.message));
  }, []);

  const categories = ['All', ...new Set(niches.map((n) => n.category))];
  const filtered = niches
    .filter((n) => cat === 'All' || n.category === cat)
    .sort((a, b) => sortBy === 'rpm' ? b.avgRpm - a.avgRpm : sortBy === 'competition' ? a.competition - b.competition : sortBy === 'demand' ? b.demand - a.demand : b.opportunity - a.opportunity);

  async function scanNiche(n) {
    setErr(''); setScanBusy(n.id);
    try {
      const r = await api(`/api/growth/niche-scan?q=${encodeURIComponent(n.query)}`);
      setScanRes({ niche: n.name, ...r });
      document.getElementById('niche-breakouts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) { setErr(e.message); } finally { setScanBusy(''); }
  }

  async function runCustomScan(e) {
    e.preventDefault();
    if (!customScan.trim()) return;
    await scanNiche({ id: '__custom__', name: customScan.trim(), query: customScan.trim() });
  }

  async function runSubNiches(e) {
    e.preventDefault();
    setErr(''); setSubBusy(true);
    try {
      const r = await api('/api/growth/subniches', { body: { niche: subTopic, goal: subGoal } });
      setSubRes(r.subNiches || []);
    } catch (e2) { setErr(e2.message); } finally { setSubBusy(false); }
  }

  async function saveToSwipe(v) {
    await api('/api/packaging/swipe', {
      body: { title: v.title, channel: v.channel, url: v.url, thumbnail: v.thumbnail, views: v.views, outlier: v.breakout, folder: 'Outliers' },
    }).catch(() => {});
    setSavedMsg(`Saved "${v.title.slice(0, 42)}…" to Swipe File!`);
    setTimeout(() => setSavedMsg(''), 2500);
  }

  return (
    <div className="stagger">
      <p className="muted">Discover profitable faceless & creator niches ranked by RPM, demand, and competition (NexLev style), scan live micro-channel breakouts, and mine blue-ocean sub-niches with AI.</p>

      <div className="panel">
        <div className="job-head">
          <h2>AI Blue-Ocean Sub-Niche Miner</h2>
          <span className="pill good">High-RPM Strategy</span>
        </div>
        <form className="row wrap" onSubmit={runSubNiches}>
          <input style={{ flex: '2 1 240px' }} value={subTopic} onChange={(e) => setSubTopic(e.target.value)} placeholder="Enter any broad niche (e.g. AI, History, Finance, Gaming, Health…)" required />
          <select value={subGoal} onChange={(e) => setSubGoal(e.target.value)}>
            <option value="high RPM faceless YouTube">High-RPM Faceless</option>
            <option value="fast viral Shorts & TikTok">Fast Viral Shorts/TikTok</option>
            <option value="low competition documentary">Low-Competition Documentary</option>
          </select>
          <button type="submit" disabled={subBusy}><Sparkles size={15} /> {subBusy ? 'Mining…' : 'Find 5 Untapped Sub-Niches'}</button>
        </form>
        {subRes && (
          <div className="pkg-pivots" style={{ marginTop: 14 }}>
            {subRes.map((sn, i) => (
              <div key={i} className="panel" style={{ margin: 0, border: '1px solid rgba(45, 212, 191, .35)' }}>
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong>{sn.name}</strong>
                  <span className="pill good">{sn.estRpm} RPM</span>
                </div>
                <p style={{ fontSize: 13.5, margin: '6px 0' }}>{sn.whyLowCompetition}</p>
                <div className="muted">Format: {sn.format}</div>
                <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 13 }}>
                  {(sn.starterTitles || []).map((t, j) => <li key={j}>{t}</li>)}
                </ul>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="panel">
        <div className="row wrap" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <div className="row wrap">
            {categories.map((c) => (
              <button key={c} type="button" className={`small ${cat === c ? '' : 'secondary'}`} onClick={() => setCat(c)}>{c}</button>
            ))}
          </div>
          <div className="row wrap">
            <label className="inline muted">
              Monthly Views Sim: <b>{compact(monthlyViews)}</b>
              <input type="range" min={50000} max={2000000} step={50000} value={monthlyViews} onChange={(e) => setMonthlyViews(+e.target.value)} style={{ width: 120 }} />
            </label>
            <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
              <option value="opportunity">Sort: Opportunity Score</option>
              <option value="rpm">Sort: Highest RPM</option>
              <option value="competition">Sort: Lowest Competition</option>
              <option value="demand">Sort: Highest Demand</option>
            </select>
          </div>
        </div>

        <form className="row wrap" onSubmit={runCustomScan} style={{ marginBottom: 12 }}>
          <input style={{ flex: '2 1 240px' }} value={customScan} onChange={(e) => setCustomScan(e.target.value)} placeholder="Scan live breakout videos for ANY custom niche (e.g. math puzzles, AI tools, gaming)…" />
          <button type="submit" disabled={scanBusy === '__custom__' || !customScan.trim()}><Radar size={15} /> {scanBusy === '__custom__' ? 'Scanning YouTube…' : 'Scan Custom Niche'}</button>
        </form>

        {err && <p className="error">{err}</p>}
        {savedMsg && <p className="notice">{savedMsg}</p>}
        {scanBusy && <p className="notice" role="status"><span className="spinner" aria-hidden="true" /> Scanning YouTube for live breakouts…</p>}

        {scanRes && (
          <div id="niche-breakouts" className="panel" style={{ border: '1px solid rgba(45, 212, 191, .4)', marginBottom: 16 }}>
            <div className="job-head">
              <h2>Live Breakouts: {scanRes.niche} <span className="pill good">{scanRes.count} videos · {scanRes.microCount} Micro-Channel Gems</span></h2>
              <button type="button" className="small secondary" onClick={() => setScanRes(null)}>Close</button>
            </div>
            {!scanRes.videos?.length ? (
              <p className="muted">No breakout videos returned for "{scanRes.query}". Try a broader 2–3 word keyword.</p>
            ) : (
              <div className="thumbs">
                {scanRes.videos.map((v) => (
                  <figure key={v.id} style={{ display: 'grid', gap: 6, alignContent: 'start' }}>
                    <div style={{ position: 'relative' }}>
                      <a href={v.url || `https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noreferrer">
                        <img src={v.thumbnail} alt="" />
                      </a>
                      {v.tier && <span className="yt-out-badge" style={{ background: v.tier.color, color: '#031411' }}>{v.tier.label}</span>}
                    </div>
                    <figcaption>
                      <a href={v.url || `https://www.youtube.com/watch?v=${v.id}`} target="_blank" rel="noreferrer" className="plain"><strong className="clamp2">{v.title}</strong></a>
                      <div className="muted" style={{ margin: '4px 0' }}>{v.emerging && <strong>Emerging · </strong>}{v.channel} · {compact(v.views)} views{v.hourly > 0 && ` · ~${compact(v.hourly)} views/hour`}{v.subscribers > 0 ? ` · ${compact(v.subscribers)} subs` : ''}</div>
                      <div className="row wrap">
                        <button type="button" className="small secondary" onClick={() => saveToSwipe(v)}><Bookmark size={12} /> Swipe File</button>
                        <a className="button small secondary" href={`#/scriptlab?tab=deconstruct&url=${encodeURIComponent(v.url || `https://youtube.com/watch?v=${v.id}`)}`}><Microscope size={12} /> Deconstruct</a>
                      </div>
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="niche-grid">
          {filtered.map((n) => {
            const estLow = Math.round((monthlyViews / 1000) * n.rpm[0]);
            const estHigh = Math.round((monthlyViews / 1000) * n.rpm[1]);
            return (
              <article key={n.id} className="panel niche-card">
                <div className="row" style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
                  <div>
                    <span className="muted" style={{ fontSize: 11.5, textTransform: 'uppercase', letterSpacing: '.06em' }}>{n.category}</span>
                    <h3 style={{ margin: '2px 0 0', fontSize: 16 }}>{n.name}</h3>
                  </div>
                  <span className={`pill ${n.opportunity >= 78 ? 'good' : 'ok'}`}>{n.opportunity}/100</span>
                </div>

                <div className="niche-metrics">
                  <div><span>Long RPM</span><b>${n.rpm[0]}–${n.rpm[1]}</b></div>
                  <div><span>Est. / {compact(monthlyViews)}v</span><b style={{ color: 'var(--accent)' }}>${compact(estLow)}–${compact(estHigh)}</b></div>
                  <div><span>Competition</span><b>{n.competition}/100</b></div>
                  <div><span>Difficulty</span><b>{n.difficulty}</b></div>
                </div>

                <div className="chips">
                  {n.formats.map((f, i) => <span key={i} className="chip" style={{ fontSize: 12 }}>{f}</span>)}
                </div>

                <div className="row wrap" style={{ marginTop: 'auto', paddingTop: 8 }}>
                  <button type="button" className="small" disabled={scanBusy === n.id} onClick={() => scanNiche(n)}><Radar size={13} /> {scanBusy === n.id ? 'Scanning…' : 'Scan Live Breakouts'}</button>
                  <a className="button small secondary" href={`#/outliers?q=${encodeURIComponent(n.query)}`}><TrendingUp size={13} /> Outliers</a>
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
