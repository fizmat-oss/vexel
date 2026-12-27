import { useEffect, useMemo, useRef, useState } from 'react';
import { Lightbulb, Clapperboard, Play, RotateCcw, Crosshair, ExternalLink } from 'lucide-react';
import { api, fmt } from '../api.js';
import { ErrorText, useAction } from '../ui.jsx';
import ForceGraph from '../ForceGraph.jsx';

const PILOT = { suggest: 'suggests changes', auto: 'changes by itself', off: 'off' };
const HEALTH = { good: '#22c55e', ok: '#eab308', bad: '#ef4444', new: '#a19bb4' };
const KINDS = [['topic', 'Topics', '#a78bfa'], ['creator', 'Creators', '#f472b6'], ['video', 'Videos', '#6f6888'], ['source', 'Sources', '#38bdf8'], ['idea', 'Ideas', '#a19bb4']];
const COLOR = Object.fromEntries(KINDS.map(([k, , c]) => [k, c]));
const day = (t) => (t ? new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
const studio = (topic) => `#/studio?topic=${encodeURIComponent(topic)}`;
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

// One account: health, what it is about, tips, and the changes its automations could make.
function Account({ a, reload }) {
  const act = useAction(), think = useAction();
  const [tips, setTips] = useState(null);
  const apply = (id, change) => act.run(async () => { await api('/api/pilot/apply', { body: { id, change } }); await reload(); });
  return (
    <section className="panel map-panel">
      <div className="job-head"><h2>{a.name} <span className="muted">{a.platform}</span></h2><span className={`pill ${a.health.status}`}>{a.health.score == null ? 'Too early' : `Health ${a.health.score}/100`}</span></div>
      <ul className="next-posts">{a.health.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
      {a.profile && <p className="muted">Niche: <strong>{a.profile.niche}</strong> · Topics: {a.profile.topics.join(', ')}{a.profile.creators.length > 0 && ` · Creators: ${a.profile.creators.join(', ')}`} · Audience: {a.profile.audience}</p>}
      {a.insights.length > 0 && <ul className="tips">{a.insights.map((t) => <li key={t.text}><Lightbulb size={16} aria-hidden="true" /><span>{t.text} {t.href && <a href={t.href}>{t.label} →</a>}</span></li>)}</ul>}
      {a.automations.map((x) => (
        <div key={x.id}>
          <h3>{x.name} <span className="muted">· autopilot {PILOT[x.pilot]}</span></h3>
          {x.moves.length ? <ul className="next-posts">{x.moves.map((m) => <li key={m.text}>{m.text}. <span className="muted">{m.reason}</span> <button type="button" className="small" disabled={act.loading} onClick={() => apply(x.id, m.change)}>Do it</button></li>)}</ul>
            : <p className="muted">The numbers don't point to a change yet.</p>}
        </div>
      ))}
      <button type="button" className="secondary" disabled={think.loading || a.videos < 3} onClick={() => think.run(async () => setTips(await api('/api/map/advice', { body: { account: a.key } })))}>{think.loading ? 'Thinking…' : 'Ask the AI what to change'}</button>
      {a.videos < 3 && <span className="muted"> (after 3 videos with numbers)</span>}
      {tips && <div className="map-advice"><p>{tips.summary}</p><ul>{tips.tips.map((t) => <li key={t.title}><strong>{t.title}:</strong> {t.detail}</li>)}</ul><p className="muted">Ideas: {tips.ideas.join(' · ')}</p></div>}
      <ErrorText error={act.error || think.error} />
    </section>
  );
}

const Links = ({ list, open }) => list.map((x, i) => <span key={x.id}>{i > 0 && ', '}<button type="button" className="link" onClick={() => open(x.id)}>{x.label}</button></span>);

// A topic or creator: which accounts cover it and how its videos do there, against each account's usual.
function Topic({ n, d, linked, accounts, open }) {
  const videos = linked.filter((x) => x.type === 'video').sort((a, b) => b.views - a.views);
  const shared = d.links.find((l) => l.themes.some((t) => norm(t.name) === norm(n.label)));
  return (
    <section className="panel map-panel">
      <div className="job-head"><h2>{n.label} <span className="muted">{n.niche ? 'niche' : n.type}</span></h2><a className="button small" href={studio(n.label)}><Clapperboard size={15} aria-hidden="true" /> Make a video about it</a></div>
      <ul className="next-posts">{linked.filter((x) => x.type === 'account').map((a) => {
        const mine = videos.filter((v) => v.account === a.id), each = mine.length && Math.round(mine.reduce((s, v) => s + v.views, 0) / mine.length), usual = accounts.get(a.id)?.health.avg || 0;
        const how = !mine.length || !usual ? '' : each >= 1.5 * usual ? ': better than its usual' : each <= 0.5 * usual ? ': worse than its usual' : '';
        return <li key={a.id}><button type="button" className="link" onClick={() => open(a.id)}>{a.label}</button> <span className="muted">{a.platform}</span> · {mine.length ? `${plural(mine.length, 'video')} about it, ${fmt(each)} views each (usual ${fmt(usual)})${how}` : 'no video about it yet'}</li>;
      })}</ul>
      {shared?.idea && <p><strong>A video for both:</strong> {shared.idea} <a className="button small secondary" href={studio(shared.idea)}>Make it</a></p>}
      {videos.length > 0 && <p className="muted">Best videos: <Links list={videos.slice(0, 5).map((v) => ({ ...v, label: `${v.label} (${fmt(v.views)})` }))} open={open} /></p>}
    </section>
  );
}

function Video({ n, linked, byId, open }) {
  return (
    <section className="panel map-panel">
      <div className="job-head"><h2>{n.label}</h2>{n.url && <a className="button small secondary" href={n.url} target="_blank" rel="noreferrer"><ExternalLink size={15} aria-hidden="true" /> Watch</a>}</div>
      <p>{fmt(n.views)} views · {fmt(n.likes)} likes · {day(n.at)} on <button type="button" className="link" onClick={() => open(n.account)}>{byId.get(n.account)?.label}</button></p>
      {linked.some((x) => x.type !== 'account') && <p className="muted">About: <Links list={linked.filter((x) => x.type !== 'account')} open={open} /></p>}
    </section>
  );
}

function Source({ n, linked, open }) {
  return (
    <section className="panel map-panel">
      <h2>{n.label} <span className="muted">source channel</span></h2>
      <p>An automation makes clips from this channel's videos for <Links list={linked} open={open} />. <a href="#/automations">Automations →</a></p>
    </section>
  );
}

// An idea no account covers yet: make it now, or line it up in an automation that makes AI videos.
function Idea({ n, d, linked, open }) {
  const act = useAction(), [auto, setAuto] = useState(d.autos[0]?.id || ''), [done, setDone] = useState('');
  const add = (e) => { e.preventDefault(); act.run(async () => { await api('/api/automations/idea', { body: { id: auto, idea: n.label } }); setDone(`Added to the ideas of "${d.autos.find((a) => a.id === auto)?.name}".`); }); };
  return (
    <section className="panel map-panel">
      <div className="job-head"><h2>{n.label} <span className="muted">idea nobody covers yet</span></h2><a className="button small" href={studio(n.label)}><Clapperboard size={15} aria-hidden="true" /> Make it</a></div>
      <p>{n.why}</p>
      {linked.length > 0 && <p className="muted">Close to: <Links list={linked} open={open} /></p>}
      {d.autos.length ? (
        <form className="row" onSubmit={add}>
          <select value={auto} onChange={(e) => setAuto(e.target.value)} aria-label="Automation">{d.autos.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
          <button className="secondary small" disabled={act.loading}>Add to automation</button>
        </form>
      ) : <p className="muted">Make an automation that makes AI videos to line ideas up in it.</p>}
      {done && <p role="status">{done}</p>}
      <ErrorText error={act.error} />
    </section>
  );
}

// Niche map, Obsidian style: accounts, what they are about, their videos and sources, and ideas, as one live graph.
export default function NicheMap() {
  const [d, setD] = useState(null);
  const [pick, setPick] = useState(null);
  const [show, setShow] = useState({ topic: true, creator: true, video: true, source: true, idea: true });
  const [focus, setFocus] = useState(false);
  const [q, setQ] = useState('');
  const [center, setCenter] = useState(null);
  const [reset, setReset] = useState(0);
  const [fit, setFit] = useState(0);
  const [time, setTime] = useState(null); // Animate: only what existed at this time
  const anim = useRef(0);
  const { loading, error, run } = useAction();
  const load = () => run(async () => setD(await api('/api/map')));
  useEffect(() => { load(); return () => cancelAnimationFrame(anim.current); }, []);

  const byId = useMemo(() => new Map((d?.nodes || []).map((n) => [n.id, n])), [d]);
  const accounts = useMemo(() => new Map((d?.accounts || []).map((a) => [a.key, a])), [d]);
  const near = useMemo(() => {
    const m = new Map((d?.nodes || []).map((n) => [n.id, new Set()]));
    for (const e of d?.edges || []) { m.get(e.a)?.add(e.b); m.get(e.b)?.add(e.a); }
    return m;
  }, [d]);
  // When each dot appears in Animate: videos when posted, accounts with their first video, topics with theirs, ideas last.
  const born = useMemo(() => {
    const b = new Map(), list = d?.nodes || [], at = list.filter((n) => n.type === 'video' && n.at).map((n) => n.at);
    const start = at.length ? Math.min(...at) : Date.now(), end = at.length ? Math.max(...at) : start;
    const first = (id, type) => Math.min(...[...(near.get(id) || [])].filter((x) => byId.get(x)?.type === type && b.has(x)).map((x) => b.get(x)));
    for (const n of list) if (n.type === 'video' && n.at) b.set(n.id, n.at);
    for (const n of list) if (n.type === 'account') { const t = first(n.id, 'video'); b.set(n.id, Number.isFinite(t) ? t : start); }
    for (const n of list) if (!b.has(n.id)) { const t = n.type === 'idea' ? Infinity : Math.min(first(n.id, 'video'), first(n.id, 'account')); b.set(n.id, Number.isFinite(t) ? t : end); }
    return { b, start, end };
  }, [d, near, byId]);

  const g = useMemo(() => {
    if (!d) return null;
    const keep = focus && pick ? new Set([pick, ...(near.get(pick) || [])]) : null;
    const nodes = d.nodes.filter((n) => (n.type === 'account' || show[n.type]) && (!keep || keep.has(n.id)) && (time == null || born.b.get(n.id) <= time));
    const ids = new Set(nodes.map((n) => n.id));
    const edges = d.edges.filter((e) => ids.has(e.a) && ids.has(e.b)).map((e) => ({ ...e, len: e.a.startsWith('video:') || e.b.startsWith('video:') ? 30 : 70 }));
    return { nodes, edges };
  }, [d, show, focus && pick, time, near, born]); // pick only matters in Focus: picking must not shake the graph

  const look = (n) => {
    const links = near.get(n.id)?.size || 0;
    if (n.type === 'account') return { r: 12 + Math.min(10, Math.sqrt(links) * 2), color: HEALTH[accounts.get(n.id)?.health.status] || HEALTH.new, label: 'always' };
    if (n.type === 'video') { const usual = accounts.get(n.account)?.health.avg || 0; return { r: 2.5 + Math.min(6, Math.sqrt(n.views || 0) / 5), color: usual && n.views >= 2 * usual ? '#e9d5ff' : COLOR.video, label: 'far' }; }
    if (n.type === 'idea') return { r: 6, color: COLOR.idea, dashed: true, label: 'near' };
    return { r: (n.niche ? 7 : 4) + Math.min(5, links * 0.8), color: n.niche ? '#8b5cf6' : COLOR[n.type], label: 'near' };
  };
  const open = (id) => {
    const n = byId.get(id);
    if (!n) return;
    if (n.type !== 'account' && !show[n.type]) setShow({ ...show, [n.type]: true });
    setPick(id);
    setCenter({ id });
  };
  const animate = () => {
    cancelAnimationFrame(anim.current);
    const t0 = performance.now(), { start, end } = born;
    const frame = (t) => { const f = Math.min(1, (t - t0) / 9000); setTime(f < 1 ? start + (end - start) * f : null); if (f < 1) anim.current = requestAnimationFrame(frame); };
    setTime(start);
    setFit(fit + 1);
    anim.current = requestAnimationFrame(frame);
  };

  const count = Object.fromEntries(['account', ...KINDS.map(([k]) => k)].map((k) => [k, (d?.nodes || []).filter((n) => n.type === k).length]));
  const hits = q.trim() ? (d?.nodes || []).filter((n) => n.label.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 8) : [];
  const picked = pick && byId.get(pick), linked = picked ? [...(near.get(pick) || [])].map((id) => byId.get(id)).filter(Boolean) : [];
  const account = picked?.type === 'account' && accounts.get(pick);
  const panel = { n: picked, d, linked, byId, accounts, open };
  return (
    <>
      <p className="muted">Every account you post to and what it is about: topics, creators, its videos and the channels it clips from. A dot two accounts share links them. Drag dots, scroll or pinch to zoom, hover to light up neighbours, press a dot for details. Dashed dots are ideas no account covers yet. The AI reads your accounts once a day; account colours show health (green good, yellow so-so, red bad).</p>
      <ErrorText error={error} />
      {loading && !d && <p className="muted" role="status"><span className="spinner" aria-hidden="true" /> Reading your accounts (the first time each day takes up to a minute)…</p>}
      {d && !d.accounts.length && <p className="muted">No accounts yet. Post a video or make an automation first.</p>}
      {d?.error && <p className="notice warn">The AI could not read your accounts ({d.error}), so only accounts and videos show. The numbers still work.</p>}
      {d?.accounts.length > 0 && (
        <>
          <div className="graph-bar">
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search the map" aria-label="Search the map" />
            {KINDS.filter(([k]) => count[k]).map(([k, name, color]) => (
              <button key={k} type="button" className={`chip-btn small ${show[k] ? 'on' : ''}`} aria-pressed={show[k]} onClick={() => setShow({ ...show, [k]: !show[k] })}><span className="dot" style={{ background: color }} aria-hidden="true" />{name} {count[k]}</button>
            ))}
            <button type="button" className={`chip-btn small ${focus ? 'on' : ''}`} aria-pressed={focus} disabled={!pick} title="Only the picked dot and its neighbours" onClick={() => { setFocus(!focus); setFit(fit + 1); }}><Crosshair size={14} aria-hidden="true" /> Focus</button>
            <button type="button" className="chip-btn small" disabled={!count.video} onClick={animate}><Play size={14} aria-hidden="true" /> {time == null ? 'Animate' : 'Playing…'}</button>
            <button type="button" className="chip-btn small" onClick={() => setReset(reset + 1)}><RotateCcw size={14} aria-hidden="true" /> Reset layout</button>
          </div>
          <div className="chips graph-hits">
            {(q.trim() ? hits : d.nodes.filter((n) => n.type === 'account')).map((n) => <button key={n.id} type="button" className={`chip-btn small ${pick === n.id ? 'on' : ''}`} onClick={() => open(n.id)}>{n.label}</button>)}
            {q.trim() && !hits.length && <span className="muted">Nothing found.</span>}
          </div>
          <div className="graph-wrap">
            <ForceGraph nodes={g.nodes} edges={g.edges} look={look} pick={pick} onPick={(n) => setPick(n?.id || null)} center={center} fitKey={fit} resetKey={reset}
              label={`Map of ${plural(count.account, 'account')}, ${plural(count.topic, 'topic')} and ${plural(count.video, 'video')}. Use the search and the buttons above to open any dot.`} />
            {time != null && <span className="graph-when" role="status">{day(time)}</span>}
          </div>
        </>
      )}
      {account && <Account key={account.key} a={account} reload={load} />}
      {['topic', 'creator'].includes(picked?.type) && <Topic {...panel} />}
      {picked?.type === 'video' && <Video {...panel} />}
      {picked?.type === 'source' && <Source {...panel} />}
      {picked?.type === 'idea' && <Idea key={pick} {...panel} />}
      {d?.accounts.length > 0 && !pick && <p className="muted">Press a dot, or pick an account above.</p>}
    </>
  );
}
