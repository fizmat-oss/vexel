import { useEffect, useState } from 'react';
import {
  Scissors, Radar, Upload, Clapperboard, CalendarClock, Flame, Send, Trophy, Lightbulb,
  SlidersHorizontal, Radio, CheckCircle2, Circle, MessageSquareText, Microscope, DollarSign,
  TrendingUp, Sparkles, ArrowRight, Zap,
} from 'lucide-react';
import { api, fmt } from '../api.js';
import { Stat, CountUp, LazyVideo } from '../ui.jsx';
import Control from '../Control.jsx';

const ACTIONS = [
  ['packaging', 'Packaging Lab', 'YouTube Feed Simulator, CV Heatmap & Swipe File', Flame],
  ['scriptlab', 'Script Coach', 'Viral Deconstructor, WPM Timer & Upload Kit', Microscope],
  ['niches', 'Niche RPM Finder', 'High-RPM faceless niches & micro-breakouts', DollarSign],
  ['uniqualize', 'Uniqualize Studio', 'Live 9:16 preset, effects & brand bumpers', SlidersHorizontal],
  ['formats', 'Viral Formats', 'Reddit Stories & Fake Text Chat studio', MessageSquareText],
  ['streamers', 'Live Streamers', 'Twitch, YouTube & Kick auto-clipper', Radio],
  ['studio', 'AI Video Studio', 'Original narrated Shorts & Long-form', Clapperboard],
  ['shorts', 'Shorts Maker', 'ClipAnything, Active Speaker, B-Roll & Dubbing', Scissors],
  ['automations', 'Automations', 'Autonomous daily clipping & posting', CalendarClock],
];

const HERO_MODES = [
  { id: 'outliers', label: 'Find Outliers', placeholder: 'Enter niche or topic (e.g. ai automation, finance)…', go: (q) => `#/outliers?q=${encodeURIComponent(q)}` },
  { id: 'deconstruct', label: 'Deconstruct URL', placeholder: 'Paste any YouTube or TikTok URL to reverse-engineer…', go: (q) => `#/scriptlab?tab=deconstruct&url=${encodeURIComponent(q)}` },
  { id: 'packaging', label: 'Simulate Packaging', placeholder: 'Enter a video title to audit in YouTube Feed…', go: (q) => `#/packaging?title=${encodeURIComponent(q)}` },
  { id: 'studio', label: 'Create AI Video', placeholder: 'Enter a topic to script & generate an AI video…', go: (q) => `#/studio?topic=${encodeURIComponent(q)}` },
  { id: 'coach', label: 'Ask AI Coach', placeholder: 'Ask Vexel Coach about your channel strategy…', go: (q) => `#/coach?q=${encodeURIComponent(q)}` },
];

const QUICK_CHAINS = [
  { title: 'Outlier → Deconstruct → Script', desc: 'Spot a 5×+ breakout, extract its retention skeleton, and remix for your niche.', href: '#/outliers', badge: 'INTELLIGENCE' },
  { title: 'Packaging Heatmap → Upload Kit', desc: 'Simulate your thumbnail in live search, run CV eye-tracking, and compile chapters + .srt.', href: '#/packaging', badge: 'CTR ENGINE' },
  { title: 'Faceless Story → Auto-Schedule', desc: 'Generate a Reddit Story or Fake Text Chat over physics loops and queue to Posts.', href: '#/formats', badge: 'VIRAL FACTORY' },
];

function GettingStarted() {
  const [steps, setSteps] = useState([]);
  const [hidden, setHidden] = useState(() => localStorage.getItem('clipnautGuideHidden') === '1');
  useEffect(() => { api('/api/onboarding').then((d) => setSteps(d.steps || []), () => {}); }, []);
  if (!steps.length || hidden) return null;
  const doneCount = steps.filter((s) => s.done).length;
  return (
    <details className="panel onboarding-card" open={doneCount < steps.length}>
      <summary className="uq-acc-head">
        <span>Vexel Launch Checklist ({doneCount}/{steps.length} complete)</span>
        <div className="row" style={{ gap: 8 }}>
          <span className={`pill ${doneCount === steps.length ? 'good' : 'ok'}`}>{Math.round((doneCount / steps.length) * 100)}%</span>
          <button type="button" className="link small" onClick={(e) => { e.preventDefault(); localStorage.setItem('clipnautGuideHidden', '1'); setHidden(true); }}>Dismiss</button>
        </div>
      </summary>
      <div className="uq-acc-body">
        <div className="onboarding-grid">
          {steps.map((s, idx) => (
            <a key={s.id} href={s.href} className={`onboarding-step ${s.done ? 'done' : ''}`}>
              {s.done ? <CheckCircle2 size={18} className="ob-ok" /> : <Circle size={18} className="muted" />}
              <div>
                <strong>{idx + 1}. {s.title}</strong>
                <span className="muted small">{s.desc}</span>
              </div>
            </a>
          ))}
        </div>
      </div>
    </details>
  );
}

function QuickControls() {
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const load = () => Promise.all([
    api('/api/posts').catch(() => null),
    api('/api/control').catch(() => null),
    api('/api/streamers').catch(() => null),
  ]).then(([ps, ctl, st]) => setData({
    unavailable: [!ps && 'Posts', !ctl && 'System status', !st && 'Streamers'].filter(Boolean),
    errors: ps?.posts?.filter(p => p.status === 'error').length || 0,
    next: ps?.posts?.filter(p => p.status === 'scheduled' && p.at > Date.now()).sort((a,b) => a.at-b.at)[0],
    renders: ctl?.renders,
    automations: ps?.automations || [],
    reviewCount: (ps?.posts || []).filter((p) => p.status === 'review').length,
    freeGb: ctl?.disk != null ? (ctl.disk / 1e9).toFixed(1) : null,
    streamers: st?.streamers || [],
    globalStop: !!st?.globalStop,
  }));
  useEffect(() => { load(); }, []);
  if (!data) return <p role="status">Checking posting queue…</p>;

  const runAct = async (fn, text) => {
    setBusy(true); setMsg('');
    try {
      const r = await fn();
      setMsg(typeof text === 'function' ? text(r) : text);
      await load();
    } catch (e) { setMsg(e.message); } finally { setBusy(false); }
  };

  return (
    <section className="panel" style={{ display: 'grid', gap: 10 }}>
      <div className="row wrap" style={{ alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <strong>Publishing queue</strong>
        <button className="secondary small" type="button" disabled={busy} onClick={() => load()}>Refresh</button>
      </div>
      {data.unavailable.length > 0 && <p role="alert">Unavailable — {data.unavailable.join(', ')}. Refresh to retry.</p>}
      <div className="row wrap" style={{ gap: 12 }}>
        {data.errors > 0 && <a className="button secondary small" href="#/autopost">{data.errors} failed · Review posts</a>}
        {!data.unavailable.includes('Posts') && <a href="#/calendar">{data.next ? `Next · ${new Date(data.next.at).toLocaleString()} · ${data.next.title || 'Untitled'}` : 'No upcoming posts · Open calendar'}</a>}
        {data.renders && <span className="muted">FFmpeg · {data.renders.active} active · {data.renders.waiting} waiting · limit {data.renders.limit}</span>}
      </div>
      <div>
        <div className="row wrap" style={{ gap: 6 }}>
          <a className="button small" href="#/launch">🚀 New Channel</a>
          {data.reviewCount > 0 && (
            <>
              <a className="button secondary small" href="#/autopost">👀 Review ({data.reviewCount})</a>
              <button type="button" className="small" disabled={busy} onClick={() => confirm(`Approve and schedule all ${data.reviewCount} waiting posts?`) && runAct(() => api('/api/posts/bulk', { body: { action: 'approve_schedule' } }), (r) => `Scheduled ${r.count} posts.`)}>
                ✅ Approve All
              </button>
            </>
          )}
          <button type="button" className="secondary small" disabled={busy} onClick={() => confirm('Remove completed recordings and clips from disk? This cannot be undone.') && runAct(() => api('/api/storage/clean-all', { body: { forceAllDone: true } }), (r) => `Freed ${(r.bytes / 1e9).toFixed(2)} GB (${r.recordings} recordings, ${r.shorts} clips).`)}>
            🧹 Clean Disk{data.freeGb ? ` (${data.freeGb} GB free)` : ''}
          </button>
          <a className="button secondary small" href="#/streamers">
            📻 Streamers ({data.streamers.filter((s) => s.live).length} live)
          </a>
        </div>
      </div>
      {data.automations.length > 0 && (
        <div className="row wrap" style={{ gap: 6, alignItems: 'center' }}>
          <span className="muted" style={{ fontSize: 12 }}>Channels (tap to pause/resume):</span>
          {data.automations.map((a) => (
            <button
              key={a.id}
              type="button"
              disabled={busy}
              className={`chip-btn ${a.on ? 'on' : ''}`}
              onClick={() => runAct(() => api('/api/automations', { body: { ...a, on: !a.on } }), `${a.name} ${a.on ? 'paused' : 'resumed'}.`)}
            >
              {a.on ? '🟢' : '⏸'} {a.name}
            </button>
          ))}
        </div>
      )}
      {msg && <span className="muted" role="status" style={{ fontSize: 13 }}>{msg}</span>}
    </section>
  );
}

function DailyPulse() {
  const [pulse, setPulse] = useState(null);
  useEffect(() => { api('/api/growth/pulse').then(setPulse, () => {}); }, []);
  if (!pulse) return null;
  return (
    <section className="panel pulse-card">
      <div className="job-head">
        <h2><Zap size={16} style={{ verticalAlign: -2, color: 'var(--accent)' }} /> Morning Daily Pulse</h2>
        <a className="button small" href={pulse.focusAction.href}>{pulse.focusAction.label} <ArrowRight size={13} /></a>
      </div>
      <div className="pulse-grid">
        <div className="pulse-stat"><span>Scheduled Runway</span><b>{pulse.scheduledCount}</b><small className="muted">{pulse.pendingReview} waiting OK</small></div>
        <div className="pulse-stat"><span>Swipe File Vault</span><b>{pulse.swipeCount}</b><small className="muted">Saved formulas</small></div>
        <div className="pulse-stat"><span>Competitor A/B Spy</span><b>{pulse.trackedVideos}</b><small className="muted">{pulse.detectedSwaps} swaps caught</small></div>
        <div className="pulse-stat">
          <span>Top High-RPM Opportunity</span>
          <b style={{ fontSize: 15, color: 'var(--accent-2)' }}>{pulse.topOpportunities?.[0]?.name || 'AI Automation'}</b>
          <small className="muted">{pulse.topOpportunities?.[0]?.rpm || '$14–$28'} RPM · <a href="#/niches">Explore →</a></small>
        </div>
      </div>
    </section>
  );
}

function useLoad(url) {
  const [s, setS] = useState({});
  useEffect(() => { let live = true; api(url).then((data) => live && setS({ data }), (e) => live && setS({ error: e.message })); return () => { live = false; }; }, [url]);
  return s;
}

function Numbers({ title, s, stats, more }) {
  return (
    <section className="home-block">
      <div className="job-head"><h2>{title}</h2><a href="#/analytics">{more} →</a></div>
      {s.error ? <p className="muted">{s.error} <a href="#/settings">Settings →</a></p>
        : <div className="scores stagger">{s.data ? stats(s.data).map(([l, v]) => <Stat key={l} label={l} value={v} />) : [1, 2, 3, 4].map((i) => <div key={i} className="score skeleton" aria-hidden="true" />)}</div>}
    </section>
  );
}

function Recap() {
  const [d, setD] = useState(null);
  useEffect(() => { api('/api/recap').then(setD, () => {}); }, []);
  if (!d || (!d.posts && !d.total)) return null;
  const change = d.before ? Math.round((100 * (d.views - d.before)) / d.before) : null;
  return (
    <section className="recap" aria-label="Last 24 hours">
      <div className="recap-big">
        <span className="recap-num"><CountUp value={`+${fmt(d.views)}`} /></span>
        <span>views in the last 24 hours</span>
        {change !== null && <span className={`recap-change ${change >= 0 ? 'up' : 'down'}`}>{change >= 0 ? '▲' : '▼'} {Math.abs(change)}% compared with the day before</span>}
      </div>
      <ul className="recap-facts">
        <li><Flame size={16} aria-hidden="true" /><span><strong>{d.streak}</strong> day{d.streak === 1 ? '' : 's'} in a row with a post</span></li>
        <li><Send size={16} aria-hidden="true" /><span><strong>{d.posted.length}</strong> posted{d.made > 0 && <> and <strong>{d.made}</strong> made</>} in the last 24 hours</span></li>
        {d.best && <li><Trophy size={16} aria-hidden="true" /><span>Most new views: <a href={d.best.url} target="_blank" rel="noreferrer">{d.best.title}</a> (+{fmt(d.best.views)})</span></li>}
      </ul>
      <div className="recap-goal">
        <div className="job-head"><span>Next goal: <strong>{fmt(d.goal)} views</strong></span><span className="muted">{fmt(d.total)} of {fmt(d.goal)} · {d.progress}%</span></div>
        <div className="bar-track" role="progressbar" aria-label="Views towards the next goal" aria-valuenow={d.progress} aria-valuemin={0} aria-valuemax={100}><span className="bar-fill" style={{ width: `${d.progress}%` }} /></div>
      </div>
      {d.insights.length > 0 && <ul className="tips">{d.insights.map((t) => <li key={t.text}><Lightbulb size={16} aria-hidden="true" /><span>{t.text} {t.href && <a href={t.href}>{t.label} →</a>}</span></li>)}</ul>}
    </section>
  );
}

function Hot() {
  const [d, setD] = useState(null);
  useEffect(() => { api(`/api/radar?niche=${encodeURIComponent(localStorage.getItem('radarNiche') || '')}`).then(setD, () => {}); }, []);
  if (!d?.ideas.length) return null;
  return (
    <section className="home-block">
      <div className="job-head"><h2>Hot today for {d.niche}</h2><a href={`#/trends?niche=${encodeURIComponent(d.niche)}`}>All ideas →</a></div>
      <div className="idea-list">{d.ideas.slice(0, 3).map((i) => <a key={i.topic} className="button chip-btn" href={`#/studio?topic=${encodeURIComponent(i.topic)}`}><Radar size={15} aria-hidden="true" /> {i.topic}</a>)}</div>
    </section>
  );
}

export default function Home() {
  const [heroMode, setHeroMode] = useState('outliers');
  const [heroQuery, setHeroQuery] = useState('');
  const yt = useLoad('/api/analytics/youtube?days=28'), tt = useLoad('/api/analytics/tiktok?days=28'), shorts = useLoad('/api/shorts');
  const h = new Date().getHours(), sum = (l, k) => l.reduce((n, x) => n + (x[k] || 0), 0);
  const clips = (shorts.data || []).flatMap((j) => j.clips.map((c, i) => ({ ...c, job: j, i }))).filter((c) => c.version).sort((a, b) => b.version - a.version).slice(0, 5);
  const busy = (shorts.data || []).find((j) => !['done', 'error'].includes(j.status));
  const best = yt.data?.videos?.length ? [...yt.data.videos].sort((a, b) => b.views - a.views)[0] : null;
  const activeMode = HERO_MODES.find((m) => m.id === heroMode) || HERO_MODES[0];

  function submitHero(e) {
    e.preventDefault();
    location.hash = activeMode.go(heroQuery.trim());
  }

  return (
    <>
      <div className="home-hero">
        <span className="hero-eyebrow">VEXEL OS 2.0 · SCOUT · PACKAGE · SCRIPT · CLIP · AUTOPILOT</span>
        <h2>{h < 5 ? 'Night shift' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'} — Command Center</h2>
        <p>Your local-first AI Creator OS. Research outliers, simulate packaging, deconstruct viral scripts, and scale on autopilot.</p>
        <div className="hero-modes">
          {HERO_MODES.map((m) => (
            <button key={m.id} type="button" className={`small ${heroMode === m.id ? '' : 'secondary'}`} onClick={() => setHeroMode(m.id)}>{m.label}</button>
          ))}
        </div>
        <form className="hero-cmd" onSubmit={submitHero}>
          <input value={heroQuery} onChange={(e) => setHeroQuery(e.target.value)} placeholder={activeMode.placeholder} />
          <button type="submit"><Sparkles size={15} /> Launch</button>
        </form>
      </div>

      <DailyPulse />
      <QuickControls />

      <div className="chains-row">
        {QUICK_CHAINS.map((c) => (
          <a key={c.title} href={c.href} className="chain-card">
            <span className="chain-badge">{c.badge}</span>
            <strong>{c.title}</strong>
            <span className="muted">{c.desc}</span>
          </a>
        ))}
      </div>

      <GettingStarted />
      <Recap />
      <Control />
      <Hot />

      <div className="actions-grid stagger">
        {ACTIONS.map(([id, l, d, Icon]) => <a key={id} href={`#/${id}`} className="action-card"><span className="action-icon"><Icon size={20} aria-hidden="true" /></span><span><strong>{l}</strong><span className="muted">{d}</span></span></a>)}
      </div>

      {busy && <p className="notice" role="status"><span className="spinner" aria-hidden="true" /> {busy.name}: {busy.step} {busy.progress} <a href="#/shorts">Open →</a></p>}
      <Numbers title="YouTube, last 28 days" more="All numbers" s={yt} stats={(d) => (d.total
        ? [['Views', fmt(d.total.views)], ['Watch hours', fmt(Math.round((d.total.estimatedMinutesWatched || 0) / 60))], ['New subscribers', `+${d.total.subscribersGained || 0}`], ['Likes', fmt(d.total.likes)]]
        : d.channel
          ? [[d.channel.subscribers > 0 ? 'Subscribers' : 'Videos', fmt(d.channel.subscribers > 0 ? d.channel.subscribers : (d.channel.videoCount || d.videos.length))], ['Total views', fmt(d.channel.totalViews)], ['Avg views', fmt(d.channel.recentAvgViews)], ['Est. Monthly Rev', d.projections ? `$${fmt(d.projections.estMonthlyRev[0])}–$${fmt(d.projections.estMonthlyRev[1])}` : fmt(d.videos.length)]]
          : [['Views', fmt(sum(d.videos, 'views'))], ['Likes', fmt(sum(d.videos, 'likes'))], ['Comments', fmt(sum(d.videos, 'comments'))], ['Videos', d.videos.length]])} />
      {best && <p className="muted">Your most viewed recent video: <a href={`#/optimize?id=${best.id}`}>{best.title}</a> ({fmt(best.views)} views)</p>}
      <Numbers title="TikTok, last 28 days" more="All numbers" s={tt} stats={(d) => (d.account ? [['Followers', fmt(d.account.followers)], ['Views', fmt(sum(d.posts, 'views'))], ['Likes', fmt(sum(d.posts, 'likes'))], ['Posts', d.posts.length]] : [['Accounts', 0]])} />
      {clips.length > 0 && (
        <section className="home-block">
          <div className="job-head"><h2>Latest clips</h2><a href="#/shorts">All clips →</a></div>
          <div className="cards tall stagger">
            {clips.map((c) => <article key={c.job.id + c.i} className="card"><LazyVideo className="clip-thumb" src={`/api/shorts/file?id=${c.job.id}&clip=${c.i}&v=${c.version}#t=0.5`} muted loop onPointerEnter={(e) => e.currentTarget.play().catch(() => {})} onPointerLeave={(e) => e.currentTarget.pause()} /><strong>{c.title}</strong><a className="small-link" href={`#/upload?clip=${c.job.id}:${c.i}&title=${encodeURIComponent(`${c.title.slice(0, 90)} #Shorts`)}`}>Post →</a></article>)}
          </div>
        </section>
      )}
    </>
  );
}
