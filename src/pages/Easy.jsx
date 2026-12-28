import { useEffect, useState } from 'react';
import { api, fmt } from '../api.js';
import { ErrorText, useAction } from '../ui.jsx';

// Easy mode: the few things that matter, in big buttons and plain words. A problem with a known fix gets a Fix button.
export const EASY = 'clipnaut-easy';
const accountOf = (id) => /^ext(?:old)?-(.+)$/.exec(id)?.[1]; // "Chrome for TikTok @x is not answering" and "reload the extension"

export default function Easy() {
  const [c, setC] = useState(null), [day, setDay] = useState(null), [paper, setPaper] = useState(null), [done, setDone] = useState({});
  const [start, setStart] = useState(() => localStorage.getItem(EASY) === '1');
  const act = useAction();
  const load = () => Promise.all([api('/api/control').then(setC), api('/api/recap').then(setDay), api('/api/news').then((n) => setPaper(n.papers[0] || null))]).catch(() => {});
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, []);
  const bad = c?.problems || [];
  const fix = (p) => act.run(async () => { await api('/api/chrome/fix', { body: { account: `@${accountOf(p.id)}` } }); setDone({ ...done, [p.id]: true }); });
  const make = (a) => act.run(async () => { await api('/api/automations/run', { body: { id: a.id } }); setDone({ ...done, [a.id]: true }); load(); });

  return (
    <div className="easy">
      <section className="easy-card">
        <h2>📰 What happened?</h2>
        {day ? <p className="easy-big">+{fmt(day.views)} views in the last 24 hours · {day.posted.length} video{day.posted.length === 1 ? '' : 's'} posted{day.streak > 1 ? ` · 🔥 ${day.streak} days in a row` : ''}</p> : <p>Loading…</p>}
        {paper ? (
          <details className="easy-paper"><summary>{new Date(paper.at).toDateString() === new Date().toDateString() ? "Today's paper" : 'The last paper'}: <strong>{paper.headline}</strong></summary>
            {paper.stories.map((s) => <p key={s.title}><strong>{s.title}{/[.!?]$/.test(s.title) ? '' : '.'}</strong> {s.text}</p>)}
            <p>💡 {paper.tip}</p>
          </details>
        ) : <button type="button" className="easy-btn" disabled={act.loading} onClick={() => act.run(async () => setPaper((await api('/api/news', { body: {} })).papers[0] || null))}>{act.loading ? 'Writing…' : "Write today's paper"}</button>}
      </section>

      <section className="easy-card">
        <h2>{bad.length ? `🛠️ ${bad.length} thing${bad.length > 1 ? 's' : ''} to fix` : '✅ Everything is fine'}</h2>
        {bad.map((p) => (
          <div key={p.id} className="easy-row">
            <p>{{ bad: '🔴', warn: '🟠' }[p.level] || 'ℹ️'} {p.text}</p>
            {accountOf(p.id) ? (done[p.id] ? <p className="good-text">Done: give it a minute.</p> : <button type="button" className="easy-btn" disabled={act.loading} onClick={() => fix(p)}>Fix it for me</button>)
              : p.link && <a className="button secondary easy-btn" href={p.link}>Show me</a>}
          </div>
        ))}
      </section>

      <section className="easy-card">
        <h2>🎬 Make a video now</h2>
        {(c?.automations || []).filter((a) => a.on && !a.watch).map((a) => (
          <div key={a.id} className="easy-row">
            <p><strong>{a.name}</strong>{a.step ? `: making "${a.step}"` : ''}</p>
            {done[a.id] || a.step ? <p className="good-text">Working on it…</p> : <button type="button" className="easy-btn" disabled={act.loading} onClick={() => make(a)}>Make one now</button>}
          </div>
        ))}
        {c && !c.automations.some((a) => a.on) && <p>No automation is on. <a href="#/automations">Open automations</a></p>}
      </section>

      <div className="easy-grid">
        <a className="button easy-btn" href="#/optimize?comments=1">💬 Answer comments</a>
        <a className="button easy-btn" href="#/launch">🆕 New account</a>
        <a className="button easy-btn" href="#/results">🏆 Results</a>
      </div>
      <ErrorText error={act.error} />
      <label className="easy-start"><input type="checkbox" checked={start} onChange={(e) => { setStart(e.target.checked); localStorage.setItem(EASY, e.target.checked ? '1' : '0'); }} /> Open Vexel in Easy mode</label>
    </div>
  );
}
