import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { ErrorText, useAction } from '../ui.jsx';

const nice = (ms) => new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const LABEL = { good: 'OK', ok: 'Look at this', bad: 'Fix this' };
const PROFILE = { waiting: 'waiting for its browser', claimed: 'being changed now', done: 'done', error: 'failed' };

function Account({ a, reload }) {
  const act = useAction();
  const [said, setSaid] = useState('');
  const look = () => act.run(async () => {
    const r = await api('/api/posts/check', { body: { account: a.account } });
    setSaid(r.unread.length ? "TikTok's page for this account could not be read. An account without videos looks like that too."
      : `Looked: ${r.found} found on TikTok, ${r.absent} not there${r.maybe ? `, ${r.maybe} not sure` : ''}.`);
    await reload();
  });
  const login = () => act.run(async () => { await api('/api/accounts/login', { body: { account: a.account } }); setSaid("TikTok's sign-in page is open in Firefox. Sign in there."); });
  const fix = () => act.run(async () => { await api('/api/chrome/fix', { body: { account: a.account } }); setSaid('Done: give Chrome a minute.'); });
  const rename = () => act.run(async () => { await api('/api/profiles', { body: { id: a.autoId } }); setSaid('The name goes on TikTok the next time its browser is open.'); await reload(); });
  return (
    <section className="panel">
      <div className="job-head">
        <h2><a href={`https://www.tiktok.com/${a.account}`} target="_blank" rel="noreferrer">{a.account}</a></h2>
        <span className={`pill ${a.level}`}>{LABEL[a.level]}</span>
      </div>
      <p>{a.text}</p>
      <p className="muted">{a.browser ? `In ${a.browser === 'firefox' ? 'Firefox' : 'Chrome'}${a.seen ? `, last answered ${nice(a.seen)}` : ', has not answered since Vexel started'}` : 'In no browser'}{a.automations.length > 0 && ` · Automation: ${a.automations.join(', ')}`}</p>
      <p className="muted">{a.last ? <>Last post {nice(a.last.at)}: {a.last.url ? <a href={a.last.url} target="_blank" rel="noreferrer">{a.last.title}</a> : a.last.title}</> : 'Nothing posted yet.'}</p>
      <p className="muted"><a href="#/autopost">{a.failed} failed · {a.waiting} waiting for you · {a.scheduled} scheduled</a>{a.next && `, next ${nice(a.next)}`}</p>
      {a.profile && <p className="muted">TikTok profile “{a.profile.name}”: {PROFILE[a.profile.status]}{a.profile.error && `. ${a.profile.error}`}</p>}
      <div className="row wrap">
        {a.check && <button type="button" className="small" disabled={act.loading} onClick={look}>{act.loading ? 'Looking…' : 'Look on TikTok for failed posts'}</button>}
        {a.login && <button type="button" className="secondary small" disabled={act.loading} onClick={login}>Open sign-in</button>}
        {a.browser === 'chrome' && <button type="button" className="secondary small" disabled={act.loading} onClick={fix}>Fix Chrome</button>}
        {a.autoId && <button type="button" className="secondary small" disabled={act.loading} onClick={rename}>Put the automation's name on TikTok</button>}
      </div>
      {said && <p role="status">{said}</p>}
      <ErrorText error={act.error} />
    </section>
  );
}

// Every TikTok account posted to from the browser: what works, what failed, and a button for it.
export default function Accounts() {
  const [list, setList] = useState(null);
  const act = useAction();
  const load = () => api('/api/accounts').then((d) => setList(d.accounts));
  useEffect(() => {
    act.run(load);
    const t = setInterval(() => load().catch(() => {}), 30000);
    return () => clearInterval(t);
  }, []);
  if (!list) return act.error ? <ErrorText error={act.error} /> : <p className="muted">Loading…</p>;
  return (
    <>
      <p className="muted">Firefox and Chrome close themselves when there is nothing to post, so a quiet account is normal. Vexel can only tell that an account was signed out after TikTok shows its sign-in page.</p>
      {!list.length && <p className="muted">No TikTok accounts yet. <a href="#/launch">Add one →</a></p>}
      <div className="results-grid">{list.map((a) => <Account key={a.account} a={a} reload={load} />)}</div>
    </>
  );
}
