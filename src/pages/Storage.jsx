import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { ErrorText, useAction } from '../ui.jsx';

const bytes = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
const size = (b) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);

// The daily copy of what Vexel knows.
function Backups() {
  const [b, setB] = useState(null), act = useAction();
  useEffect(() => { act.run(async () => setB(await api('/api/backup'))); }, []);
  return (<section className="panel">
    <h2>Backups</h2>
    <p>Every day Vexel saves a copy of your automations, the results and every post's texts{b && <> into <code>{b.folder}</code></>}.{b?.folder.includes('OneDrive') && ' It is in OneDrive, so even a broken PC loses nothing.'} Keys and passwords are never copied there; videos neither (too big).</p>
    <button type="button" className="small" disabled={act.loading} onClick={() => act.run(async () => setB(await api('/api/backup', { body: {} })))}>Back up now</button>
    <ErrorText error={act.error} />
    {b && (b.days.length ? <ul className="next-posts">{b.days.map((x) => <li key={x.day}>🗄️ {x.day} <span className="muted">· {bytes(x.bytes)}</span></li>)}</ul> : <p className="muted">No backup yet: the first one is made within an hour.</p>)}
  </section>);
}

export default function Storage() {
  const [d, setD] = useState(null);
  const [done, setDone] = useState('');
  const act = useAction();
  const load = () => api('/api/storage').then(setD);
  useEffect(() => { act.run(load); }, []);
  if (!d) return act.error ? <ErrorText error={act.error} /> : <p className="muted">Counting…</p>;
  const max = Math.max(1, ...d.parts.map((p) => p.bytes)), posted = d.posted.reduce((s, p) => s + p.bytes, 0);
  return (
    <>
      <p className="muted">What Vexel keeps on this PC. Free space on the disk: <strong>{size(d.free)}</strong>.</p>
      <ErrorText error={act.error} />
      {done && <p className="notice" role="status">{done}</p>}
      <section className="panel">
        <ul className="bars">{d.parts.map((p) => <li key={p.name}><span className="bar-name">{p.label}</span><span className="bar-track" aria-hidden="true"><span className="bar-fill" style={{ width: `${Math.max(1, (p.bytes / max) * 100)}%` }} /></span><span className="bar-value">{size(p.bytes)}</span></li>)}</ul>
      </section>
      <section className="panel job-head">
        <div>
          <h2>Quick Clean (Recommended)</h2>
          <p className="muted">Removes raw stream recordings, posted video copies, and finished Shorts jobs while keeping all scheduled &amp; queued posts completely safe.</p>
        </div>
        <button disabled={act.loading} onClick={() => confirm('Clean raw stream recordings, posted video copies, and finished Shorts jobs now? Scheduled and queued posts stay safe.') && act.run(async () => {
          const r = await api('/api/storage/clean-all', { body: { forceAllDone: true } });
          setDone(`Freed ${size(r.bytes)} (${r.recordings} recordings, ${r.shorts} Shorts jobs, ${r.posted} posted copies).`);
          await load();
        })}>Clean all safe files</button>
      </section>
      <section className="panel job-head">
        <div><h2>Videos already posted</h2><p className="muted">{d.posted.length} copies, {size(posted)}. They are online; here only the history stays.</p></div>
        <button className="secondary" disabled={act.loading || !d.posted.length} onClick={() => confirm(`Delete the copies of ${d.posted.length} posted videos from this PC? They stay on YouTube and TikTok.`) && act.run(async () => { const r = await api('/api/storage/clean-posted', { body: {} }); setDone(`${size(r.bytes)} freed.`); await load(); })}>Delete copies</button>
      </section>
      <Backups />
      <h2>Biggest videos in the Shorts maker</h2>
      {d.jobs.slice(0, 30).map((j) => (
        <section key={j.id} className="panel job-head">
          <div><strong>{j.name}</strong><p className="muted">{size(j.bytes)} · {j.clips} clip{j.clips === 1 ? '' : 's'} · {new Date(j.createdAt).toLocaleDateString()} {j.automation && `· automation ${j.automation}, deleted by itself after 3 days`}</p></div>
          <button className="secondary small" disabled={act.loading} onClick={() => confirm(`Delete "${j.name}" and its clips?`) && act.run(async () => { await api(`/api/shorts?id=${j.id}`, { method: 'DELETE' }); setDone(`${size(j.bytes)} freed.`); await load(); })}>Delete</button>
        </section>
      ))}
    </>
  );
}
