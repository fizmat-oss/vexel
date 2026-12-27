import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { SearchForm, VideoList, ErrorText, useAction } from '../ui.jsx';
import { Bookmark, Microscope, Activity } from 'lucide-react';

function tierInfo(m = 0) {
  if (m >= 20) return { label: `${m}× Monster`, cls: 'bad', bg: '#f43f5e' };
  if (m >= 10) return { label: `${m}× Breakout`, cls: 'ok', bg: '#f59e0b' };
  if (m >= 5) return { label: `${m}× Strong`, cls: 'good', bg: '#00d084' };
  if (m >= 3) return { label: `${m}× Outlier`, cls: 'good', bg: '#22d3ee' };
  return { label: `${m}× avg`, cls: m >= 1 ? 'ok' : 'bad', bg: '' };
}

const PRESET_KEY = 'vexel-outlier-presets';

export default function Outliers({ params }) {
  const q = params.get('q') || '';
  const days = params.get('days') || '30';
  const [data, setData] = useState(null);
  const [minMult, setMinMult] = useState(0);
  const [maxSubs, setMaxSubs] = useState(0);
  const [format, setFormat] = useState('all'); // all | shorts | long
  const [notice, setNotice] = useState('');
  const [presets, setPresets] = useState(() => { try { return JSON.parse(localStorage.getItem(PRESET_KEY) || '[]'); } catch { return []; } });
  const { loading, error, run } = useAction();

  useEffect(() => {
    if (q) run(async () => setData(await api(`/api/outliers?q=${encodeURIComponent(q)}&days=${days}`)));
  }, [q, days]);

  const go = (term, d = days) => { location.hash = `#/outliers?q=${encodeURIComponent(term)}&days=${d}`; };

  function savePreset() {
    if (!q.trim()) return;
    const p = { id: Date.now(), label: `${q} (${minMult ? `${minMult}×+` : 'All'}${maxSubs ? `, <${maxSubs / 1000}K` : ''})`, q, days, minMult, maxSubs, format };
    const next = [p, ...presets.filter((x) => x.label !== p.label)].slice(0, 8);
    setPresets(next);
    localStorage.setItem(PRESET_KEY, JSON.stringify(next));
    setNotice('Filter preset saved.');
    setTimeout(() => setNotice(''), 2000);
  }

  async function saveSwipe(v) {
    await api('/api/packaging/swipe', {
      body: { title: v.title, channel: v.channel || v.channelTitle, url: v.url || `https://youtube.com/watch?v=${v.id}`, thumbnail: v.thumbnail, views: v.views, outlier: v.breakout, folder: 'Outliers' },
    }).catch(() => {});
    setNotice(`Bookmarked "${v.title.slice(0, 44)}…" to Swipe File.`);
    setTimeout(() => setNotice(''), 2400);
  }

  async function trackVideo(v) {
    await api('/api/packaging/trackers', { body: { url: v.url || `https://youtube.com/watch?v=${v.id}` } }).catch(() => {});
    setNotice(`Tracking "${v.title.slice(0, 40)}…" in Packaging A/B Change Spy.`);
    setTimeout(() => setNotice(''), 2400);
  }

  const filtered = (data?.videos || []).filter((v) => {
    if (minMult && (v.breakout || 0) < minMult) return false;
    const subs = v.subscribers || v.subs || v.channelSubs || 0;
    if (maxSubs && subs > 0 && subs > maxSubs) return false;
    const dur = v.seconds || v.durationSeconds || 0;
    if (format === 'shorts' && dur > 65) return false;
    if (format === 'long' && dur > 0 && dur <= 65) return false;
    return true;
  });

  return (
    <>
      <p className="muted">ViralMint & 1of10 tiered outlier discovery — spot videos hitting 3×, 5×, 10× Breakout, or 20× Monster velocity above their channel baseline.</p>
      <SearchForm label="Topic" placeholder="Topic, e.g. ai automation, minecraft, personal finance" initial={q} loading={loading} onSubmit={(t) => go(t)}>
        <label className="sr-only" htmlFor="days">Published within</label>
        <select id="days" value={days} onChange={(e) => q && go(q, e.target.value)}>
          <option value="7">Last 7 days</option><option value="30">Last 30 days</option>
          <option value="90">Last 90 days</option><option value="365">Last year</option>
        </select>
      </SearchForm>

      <div className="panel" style={{ padding: '12px 16px' }}>
        <div className="row wrap">
          <select value={minMult} onChange={(e) => setMinMult(+e.target.value)}>
            <option value={0}>Tier: All Multipliers</option>
            <option value={3}>3×+ Outlier</option>
            <option value={5}>5×+ Strong</option>
            <option value={10}>10×+ Breakout</option>
            <option value={20}>20×+ Monster</option>
          </select>
          <select value={maxSubs} onChange={(e) => setMaxSubs(+e.target.value)}>
            <option value={0}>Channel Size: Any</option>
            <option value={50000}>Micro (&lt;50K subs)</option>
            <option value={100000}>Rising (&lt;100K subs)</option>
            <option value={500000}>Mid (&lt;500K subs)</option>
          </select>
          <select value={format} onChange={(e) => setFormat(e.target.value)}>
            <option value="all">Format: All</option>
            <option value="long">Long-form (&gt;65s)</option>
            <option value="shorts">Shorts (≤65s)</option>
          </select>
          {q && <button type="button" className="small secondary" onClick={savePreset}>Save Filter Preset</button>}
        </div>
        {presets.length > 0 && (
          <div className="chips" style={{ marginTop: 10 }}>
            {presets.map((p) => (
              <button key={p.id} type="button" className="chip-btn small" onClick={() => { setMinMult(p.minMult); setMaxSubs(p.maxSubs); setFormat(p.format); go(p.q, p.days); }}>{p.label}</button>
            ))}
          </div>
        )}
      </div>

      <ErrorText error={error} />
      {notice && <p className="notice">{notice}</p>}
      {data && (filtered.length ? (
        <section className="panel">
          <div className="job-head">
            <h2>{filtered.length} Outlier Match{filtered.length === 1 ? '' : 'es'}</h2>
            <span className="muted">Showing {filtered.length} of {data.videos.length}</span>
          </div>
          <VideoList videos={filtered} extra={(v) => {
            const t = tierInfo(v.breakout);
            return (
              <div className="row wrap" style={{ marginTop: 6, gap: 6 }}>
                <span className={`pill ${t.cls}`} style={t.bg ? { background: t.bg, color: '#031511' } : undefined}>{t.label}</span>
                <button type="button" className="small secondary" onClick={() => saveSwipe(v)}><Bookmark size={12} /> Swipe File</button>
                <a className="button small secondary" href={`#/scriptlab?tab=deconstruct&url=${encodeURIComponent(v.url || `https://youtube.com/watch?v=${v.id}`)}`}><Microscope size={12} /> Deconstruct</a>
                <button type="button" className="small secondary" onClick={() => trackVideo(v)}><Activity size={12} /> Spy A/B</button>
              </div>
            );
          }} />
        </section>
      ) : <p className="muted">No videos match your current outlier tier/size filters.</p>)}
    </>
  );
}
