import { useEffect, useRef, useState } from 'react';
import { Gavel, RotateCcw, ArrowLeft, Briefcase, Volume2, VolumeX, Send, Maximize2, Minimize2, Footprints, Play, Vote } from 'lucide-react';
import { api, fmt } from '../api.js';
import { ErrorText, useAction } from '../ui.jsx';
import { BUILDINGS, HOME_ROOMS, createCity } from '../city3d.js';

// The AI city: a 3D town (city3d.js) where every automation lives. Click a building to walk into its rooms; the rooms'
// contents are shown under the picture. Every 7 days the court meets in the government building.
const KIND = { ai: 'original AI videos', outlier: 'viral clips', popular: 'popular clips', author: 'clips of a creator', channels: 'clips of channels', uploads: 'clips of new uploads', clips: 'your own clips' };
const SEEN = 'clipnaut-city-seen', SOUND = 'clipnaut-city-sound';
const SPEAKS = { prosecutor: '📕', witness: '🧾', defense: '💼', judge: '⚖️', plaintiff: '📕', appeal: '📮', gudjer: '🧐' }, STEP = 7000; // a trial line every 7 seconds in the 3D court
const ROLE = { prosecutor: ' (prosecutor)', witness: ' (witness)', plaintiff: ' (suing)', appeal: ' (appeal)' };
// Who said a trial line, as the 3D city knows them: a role, an account, or Scout.
const speaker = (l, t, list) => (l.role === 'defense' && !t.lawyer ? t.accused : l.role === 'witness' ? (l.name === 'Scout' ? 'scout' : list.find((c) => c.name === l.name)?.id || 'witness') : l.role);
function Lines({ lines, t }) {
  return <ol className="court-trial">{lines.map((l, i) => <li key={i}><strong>{SPEAKS[l.role] || '•'} {l.name}{ROLE[l.role] || (l.role === 'defense' && t ? (t.lawyer ? ' (lawyer)' : ' (defending itself)') : '')}:</strong> {l.text}</li>)}</ol>;
}
// You are the jury: guilty, not guilty, or let the judge decide now.
function Jury({ c, vote, busy }) {
  return (<div className="city-jury" role="group" aria-label="Your vote as the jury">
    <p><Vote size={16} aria-hidden="true" /> <strong>You are the jury.</strong> Is {c.trial?.name || 'the account'} guilty? {c.pending?.until && <span className="muted">Without your vote the judge decides {until(c.pending.until)}.</span>}</p>
    <div className="row"><button type="button" disabled={busy} onClick={() => vote(true)}>🔨 Guilty</button><button type="button" disabled={busy} onClick={() => vote(false)}>🕊️ Not guilty</button><button type="button" className="secondary" disabled={busy} onClick={() => vote(null)}>Let the judge decide</button></div>
  </div>);
}
const SENTENCE = { rebirth: 'a new life', jail: '2 days in jail' };
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { /* private window: not remembered */ } return null; };
const PROFILE = { waiting: 'waiting for its Chrome', claimed: 'being changed now', done: 'done', error: 'failed' };
const day = (t) => new Date(t).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const until = (t) => { const d = Math.max(0, t - Date.now()), h = Math.round(d / 3600000); return h >= 24 ? `in ${Math.round(h / 24)} day${Math.round(h / 24) === 1 ? '' : 's'}` : h ? `in ${h} h` : 'very soon'; };
const coins = (n) => `🪙 ${fmt(n)}`;
const who = (c) => `${c.icon || '🤖'} ${c.name}${c.agent ? ' 🧠' : ''}`; // 🧠: an AI agent that changes itself

function Videos({ list }) {
  if (!list.length) return <p className="muted">No videos yet.</p>;
  return (
    <ul className="city-videos">{list.map((v) => (
      <li key={v.id}>
        {v.thumb ? <img src={`/api/posts/thumb?id=${v.id}`} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }} /> : <span className="city-thumb">🎬</span>}
        <span><strong>{v.title}</strong><br /><span className="muted">{v.status}{v.views != null && ` · ${fmt(v.views)} views`} · {day(v.at)}</span></span>
      </li>
    ))}</ul>
  );
}

// Loads a room's own data when the room opens.
function useGet(url) {
  const [x, setX] = useState(null), [error, setError] = useState('');
  useEffect(() => { api(url).then(setX, (e) => setError(e.message)); }, [url]);
  return [x, setX, error];
}
const bytes = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

function Safe({ act }) {
  const [b, setB, error] = useGet('/api/backup');
  return (<>
    <p>Every day Vexel saves a copy of your automations, the city, the results and every post's texts{b && <> into <code>{b.folder}</code></>}.{b?.folder.includes('OneDrive') && ' It is in OneDrive, so even a broken PC loses nothing.'} Keys and passwords are never copied there; videos neither (too big).</p>
    <button type="button" className="small" disabled={act.loading} onClick={() => act.run(async () => setB(await api('/api/backup', { body: {} })))}>Back up now</button>
    <ErrorText error={error} />
    {b && (b.days.length ? <ul className="next-posts">{b.days.map((x) => <li key={x.day}>🗄️ {x.day} <span className="muted">· {bytes(x.bytes)}</span></li>)}</ul> : <p className="muted">No backup yet: the first one is made within an hour.</p>)}
  </>);
}

function Paper({ act, old }) {
  const [n, setN, error] = useGet('/api/news'), papers = n?.papers || [];
  const show = (p) => (<article key={p.at} className="city-paper">
    <p className="muted">📰 The Vexel Dispatch · {day(p.at)}</p><h3>{p.headline}</h3>
    {p.stories.map((s) => <p key={s.title}><strong>{s.title}{/[.!?]$/.test(s.title) ? '' : '.'}</strong> {s.text}</p>)}
    <p>💡 {p.tip}</p></article>);
  return (<>
    {!old && <><p className="muted">A new paper every morning from 8:00, also sent to Telegram.</p>
      <button type="button" className="small" disabled={act.loading} onClick={() => act.run(async () => setN(await api('/api/news', { body: {} })))}>{act.loading ? 'Writing…' : "Write today's paper now"}</button></>}
    <ErrorText error={error} />
    {old ? (papers.length > 1 ? papers.slice(1).map(show) : <p className="muted">No old papers yet.</p>) : papers[0] ? show(papers[0]) : n && <p className="muted">No paper yet.</p>}
  </>);
}

// The City Daily: a front page for every trial and election.
function CityDaily({ press }) {
  return press.slice(0, 3).map((p) => (
    <article key={p.id} className="city-paper">
      <p className="muted">🗞️ The City Daily · {day(p.at)}</p><h3>{p.headline}</h3>
      {p.picture && <img src={`/api/city/press?id=${p.id}`} alt="" loading="lazy" className="city-press" onError={(e) => { e.currentTarget.style.display = 'none'; }} />}
      <p>{p.story}</p>
    </article>
  ));
}

function Comment({ c }) {
  const [text, setText] = useState(null), [sent, setSent] = useState(false), a = useAction();
  return (<li>
    <strong>{c.author}</strong> <span className="muted">on “{c.video.title}” · {day(c.at)}</span><br />{c.text}
    {sent ? <p className="good-text">Reply posted.</p> : text === null ? (
      <p className="row"><button type="button" className="small" disabled={a.loading} onClick={() => a.run(async () => setText((await api('/api/generate', { body: { kind: 'reply', input: { videoTitle: c.video.title, comment: c.text } } })).reply))}>{a.loading ? 'Writing…' : 'Write a reply with AI'}</button>
        <button type="button" className="small secondary" onClick={() => setText('')}>Write it myself</button></p>
    ) : (<>
      <textarea rows="3" aria-label={`Reply to ${c.author}`} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} />
      <p className="row"><button type="button" className="small" disabled={a.loading || !text.trim()} onClick={() => a.run(async () => { await api('/api/optimize/reply', { body: { id: c.id, text } }); setSent(true); })}>{a.loading ? 'Posting…' : 'Post reply'}</button>
        <button type="button" className="small secondary" onClick={() => setText(null)}>Cancel</button></p></>)}
    <ErrorText error={a.error} />
  </li>);
}
function Comments() {
  const [list, , error] = useGet('/api/comments');
  return (<>
    <p className="muted">Comments on your YouTube videos that nobody answered yet. Answering brings more views. (TikTok does not let apps read comments.)</p>
    <ErrorText error={error} />
    {list && (list.length ? <ul className="next-posts city-comments">{list.map((c) => <Comment key={c.id} c={c} />)}</ul> : <p className="muted">No unanswered comments. 🎉</p>)}
    {!list && !error && <p className="muted">Loading…</p>}
  </>);
}

const PHASE = { a: 'testing title A (2 days)', b: 'testing title B (2 days)', done: 'finished' };
function TitleLab({ act }) {
  const [t, setT, error] = useGet('/api/titletests'), [vids, , vError] = useGet('/api/optimize/videos');
  const [id, setId] = useState(''), [b, setB] = useState(''), [ideas, setIdeas] = useState([]), v = vids?.find((x) => x.id === id);
  return (<>
    <p>Try a second title on a YouTube video: 2 days with the old title, 2 days with the new one. The title that wins more views stays.</p>
    <ErrorText error={error || vError} />
    {vids && <div className="city-form">
      <label>Video<select value={id} onChange={(e) => { setId(e.target.value); setIdeas([]); }}><option value="">Choose a video…</option>{vids.map((x) => <option key={x.id} value={x.id}>{x.title} ({fmt(x.views)} views)</option>)}</select></label>
      {v && <>
        <label>New title<input value={b} maxLength={100} onChange={(e) => setB(e.target.value)} placeholder={v.title} /></label>
        <div className="row">
          <button type="button" className="small secondary" disabled={act.loading} onClick={() => act.run(async () => setIdeas((await api('/api/generate', { body: { kind: 'titles', input: { title: v.title, description: v.description } } })).titles))}>Ideas from AI</button>
          <button type="button" className="small" disabled={act.loading || !b.trim()} onClick={() => act.run(async () => { setT(await api('/api/titletests', { body: { id, b } })); setB(''); setId(''); })}>Start the test</button>
        </div>
        {ideas.length > 0 && <ul className="next-posts">{ideas.map((x) => <li key={x}><button type="button" className="link" onClick={() => setB(x)}>{x}</button></li>)}</ul>}
      </>}
    </div>}
    {t?.tests.length > 0 && <><h3>Tests</h3><ul className="next-posts">{t.tests.map((x) => (
      <li key={`${x.id}${x.start}`}><strong>{x.video}</strong><br />A: “{x.a}” · B: “{x.b}” <span className="muted">· {PHASE[x.phase]}{x.phase === 'done' && `: ${x.winner === 'b' ? 'B won' : 'A won'} (${fmt(x.gainA)} vs ${fmt(x.gainB)} views)`}</span>
        {x.phase !== 'done' && <> <button type="button" className="link" disabled={act.loading} onClick={() => act.run(async () => { await api(`/api/titletests?id=${x.id}`, { method: 'DELETE' }); setT(await api('/api/titletests')); })}>Stop</button></>}</li>
    ))}</ul></>}
  </>);
}

function Ideas({ d, setD, act }) {
  const ideas = d.recruit.ideas;
  return (<>
    <p>Ideas for new accounts, in niches your city does not have yet.</p>
    <button type="button" className="small" disabled={act.loading} onClick={() => act.run(async () => setD(await api('/api/city/recruit/ideas', { body: {} })))}>{act.loading ? 'Thinking…' : ideas.length ? 'Get new ideas' : 'Get ideas'}</button>
    <ul className="next-posts">{ideas.map((x) => <li key={x.name}>{x.icon} <strong>{x.name}</strong> <span className="muted">· {x.niche}</span><br />“{x.bio}” <span className="muted">· {x.why}</span></li>)}</ul>
  </>);
}
function MoveIn({ d, setD, act }) {
  const [c] = useGet('/api/chrome'), [idea, setIdea] = useState('0'), [handle, setHandle] = useState(''), [profile, setProfile] = useState('');
  const ideas = d.recruit.ideas, free = (c?.profiles || []).filter((p) => !p.account);
  if (!ideas.length) return <p className="muted">First get ideas in the “New account ideas” room.</p>;
  return (<>
    <ol className="city-laws">
      <li>Make a new Chrome profile (click your picture at the top right of Chrome, then Add) and create the TikTok account there.</li>
      <li>Only the first time in that profile: add the Vexel extension (chrome://extensions, Developer mode, Load unpacked, the <code>Vexel\extension</code> folder).</li>
      <li>Fill this in and press Move in. Vexel does the rest: automation, name, bio, picture and the extension's set-up.</li>
    </ol>
    <div className="city-form">
      <label>Idea<select value={idea} onChange={(e) => setIdea(e.target.value)}>{ideas.map((x, i) => <option key={x.name} value={i}>{x.icon} {x.name} ({x.niche})</option>)}</select></label>
      <label>New TikTok account<input value={handle} onChange={(e) => setHandle(e.target.value)} placeholder="@name" maxLength={25} /></label>
      <label>Chrome profile<select value={profile} onChange={(e) => setProfile(e.target.value)}><option value="">Choose…</option>{free.map((p) => <option key={p.dir} value={p.dir}>{p.name} {p.clipnaut ? '(Vexel ✓)' : '(add the extension first)'}</option>)}</select></label>
      <button type="button" disabled={act.loading || !handle.trim() || !profile} onClick={() => act.run(async () => { setD(await api('/api/city/recruit', { body: { idea: +idea, handle, profile } })); setHandle(''); })}>🔑 Move in</button>
    </div>
  </>);
}

// What is inside each room.
function Room({ building, room, d, act, setD, phase, courtNow, undo, open, team, setTeam, vote, replay }) {
  const list = d.citizens, last = d.courts[0], c = building.startsWith('home:') && list.find((x) => x.id === building.slice(5));
  const all = list.flatMap((x) => x.recent.map((v) => ({ ...v, who: x }))).sort((a, b) => b.at - a.at), hire = (id) => act.run(async () => setD(await api('/api/city/lawyer', { body: { id } })));
  const r = d.rules;
  switch (`${building.startsWith('home:') ? 'home' : building}/${room}`) {
    case 'gov/court': return (<>
      <p>The judge meets every 7 days. Next court {until(d.next)} ({day(d.next)}).</p>
      {last ? <>
        <p><strong>{last.pending ? `Trial of ${last.trial?.name || 'an account'}, ${day(last.at)}` : `Last court, ${day(last.at)}`}:</strong> {last.pending ? 'the arguments are done; the verdict waits for the jury.' : <>{last.verdict ? last.verdict.text : last.why}{last.verdict?.undone && ' (undone)'}</>}</p>
        {last.trial && <Lines lines={last.trial.lines} t={last.trial} />}
        {last.trial && !last.pending && <p><strong>{last.trial.guilty ? `🔨 Guilty: ${SENTENCE[last.trial.sentence] || 'punished'}` : '🕊️ Not guilty'}{last.trial.vote !== null && last.trial.vote !== undefined ? ', as you voted.' : '.'}</strong> {last.trial && <button type="button" className="link" onClick={() => replay(last)}><Play size={13} aria-hidden="true" /> Watch it again</button>}</p>}
        {last.pending && last.trial && <Jury c={last} vote={vote} busy={act.loading} />}
        {last.appeal && <><p>📮 <strong>Appeal to Judge Gudjer:</strong> {{ waiting: `heard ${until(last.appeal.due)}.`, upheld: 'the verdict stays.', reversed: 'reversed! The old life is back.', moot: 'not needed any more.' }[last.appeal.status]}</p>{last.appeal.lines && <Lines lines={last.appeal.lines} />}</>}
        {last.suit && <><p>⚖️ <strong>Lawsuit:</strong> {last.suit.plaintiff.name} sued {last.suit.defendant.name} for copying: {last.suit.liable ? `${last.suit.defendant.name} pays ${coins(last.suit.damages)}.` : 'dismissed.'}</p><Lines lines={last.suit.lines} /></>}
        {last.verdict?.speech && <blockquote>“{last.verdict.speech}”</blockquote>}
        {last.lawyer && <p>💼 Lawyer {last.lawyer.name} for {last.lawyer.client}: {last.lawyer.outcome === 'won' ? 'won the case.' : last.lawyer.outcome === 'lost' ? 'lost the case.' : 'thrown out by the judge: the work was too bad to defend.'}</p>}
        {last.pay > 0 && <p className="muted">Wages paid that day: {coins(last.pay)}</p>}
      </> : <p className="muted">No court yet.</p>}
      <div className="row">
        <button type="button" disabled={act.loading || phase === 'gather' || d.busy || !list.length || !!last?.pending} onClick={courtNow}><Gavel size={16} aria-hidden="true" /> {phase === 'gather' ? 'Judging…' : 'Call the court now'}</button>
        {d.courts.some((x) => x.verdict && !x.verdict.undone) && <button type="button" className="secondary" disabled={act.loading} onClick={undo}><RotateCcw size={16} aria-hidden="true" /> Undo last verdict</button>}
      </div>
    </>);
    case 'gov/president': return (<>
      {d.mayor ? <>
        <p>🏛️ <strong>President {d.mayor.icon} {d.mayor.name}</strong>, elected {day(d.mayor.at)} with {d.mayor.tally[d.mayor.id]} of {d.mayor.voters} votes.</p>
        <p>📜 <strong>The rule this month:</strong> {d.mayor.rule}. <span className="muted">(For accounts that have no hook style of their own.)</span></p>
        <ul className="next-posts">{d.mayor.speeches.map((x) => <li key={x.id}>{x.icon} <strong>{x.name}</strong> ({d.mayor.tally[x.id]} votes): “{x.speech}”</li>)}</ul>
      </> : <p>🏛️ No president yet.</p>}
      <p className="muted">Next election {until(d.nextElection)} ({day(d.nextElection)}). The two accounts with the most views per video run.</p>
      <button type="button" className="secondary" disabled={act.loading} onClick={() => act.run(async () => { if (confirm('Hold an election now? The winner\'s rule sets the hook style of every account that has none of its own, for a month.')) setD(await api('/api/city/election', { body: {} })); })}><Vote size={16} aria-hidden="true" /> {act.loading ? 'Voting…' : 'Hold an election now'}</button>
      <p>{list.length} account{list.length === 1 ? '' : 's'} live here and hold {coins(list.reduce((s, x) => s + x.coins, 0))} together.</p>
      <h3>The laws</h3>
      <ol className="city-laws">
        <li>Every 7 days the court meets. An account needs {r.enough} videos with numbers to be judged.</li>
        <li>The account with the fewest views per video gets a new life: name, icon, niche and kind of videos, also on TikTok. AI agents (🧠) are judged like everyone else: a judged agent keeps working, now on its new niche. Protected accounts are never changed.</li>
        <li>Wages each court: {coins(r.wage.video)} per video posted that week, {coins(1)} per {r.wage.views} views, {coins(r.wage.crown)} for the crown.</li>
        <li>An account in danger (a yellow card, or about to be judged) hires a lawyer for {coins(r.lawyer)} when it can pay.</li>
        <li>The worst account goes on trial. Prosecutor {r.prosecutor} accuses it, the best account and Scout are witnesses, its lawyer (or the account itself) defends it.</li>
        <li>You are the jury: your vote decides, in Telegram or here. Without it, the judge decides after 3 hours. Guilty means a new life, or 2 days in jail when it is close to the others.</li>
        <li>A lawyer argues one case. If the work is very bad (under 15% of the best account's views), it is guilty by law and the lawyer is thrown out (unless you vote otherwise).</li>
        <li>A guilty account may appeal for {coins(r.appeal)}: Judge Gudjer hears it the next day. Your own vote is final.</li>
        <li>Two accounts that make the same videos may sue each other at court; the loser pays.</li>
        <li>Every 30 days the accounts elect a president, who sets one rule for a month.</li>
      </ol>
    </>);
    case 'gov/archive': return d.courts.length ? (
      <ul className="next-posts">{d.courts.map((x) => (
        <li key={x.at}><strong>{day(x.at)}:</strong> {x.verdict ? <>{x.verdict.text}{x.verdict.undone && ' (undone)'}</> : x.why} {x.trial && !x.pending && <button type="button" className="link" onClick={() => replay(x)}><Play size={13} aria-hidden="true" /> Watch the trial</button>}
          {x.ranking.some((y) => y.comment) && <ul>{x.ranking.filter((y) => y.comment).map((y) => <li key={y.id}>{y.grade && <strong>{y.grade} </strong>}{y.icon} {y.name}{y.id === x.crown && ' 👑'}{y.id === x.card && ' 🟨'}: <span className="muted">{y.comment}</span></li>)}</ul>}</li>
      ))}</ul>) : <p className="muted">No courts yet.</p>;
    case 'gov/fame': return (
      <ol className="city-rank">{[...list].sort((a, b) => b.crowns - a.crowns || b.views - a.views).map((x) => (
        <li key={x.id}><button type="button" className="link" onClick={() => open(`home:${x.id}`)}>{who(x)}</button> <span className="muted">· 👑 {x.crowns} · reborn {x.judged}× · grade {x.grade || '—'}</span></li>
      ))}</ol>);
    case 'bank/vault': return (<>
      <p>Coins the accounts earned by working. Total: <strong>{coins(list.reduce((s, x) => s + x.coins, 0))}</strong></p>
      <ol className="city-rank">{[...list].sort((a, b) => b.coins - a.coins).map((x) => <li key={x.id}>{who(x)} <span className="muted">· {coins(x.coins)}</span></li>)}</ol>
    </>);
    case 'bank/payroll': return d.ledger.length ? (
      <ul className="next-posts">{d.ledger.map((x, i) => <li key={i}><span className={x.amount > 0 ? 'good-text' : 'bad-text'}>{x.amount > 0 ? '+' : ''}{x.amount}</span> {x.name}: <span className="muted">{x.why} · {day(x.at)}</span></li>)}</ul>
    ) : <p className="muted">No wages yet: they are paid at each court.</p>;
    case 'law/lawyers': return (<>
      <p>A lawyer costs {coins(r.lawyer)} and protects one time.</p>
      <ul className="next-posts">{list.map((x) => (
        <li key={x.id}>{who(x)} <span className="muted">· {coins(x.coins)}</span> · {x.lawyer ? <>💼 {x.lawyer.name} <span className="muted">(hired by {x.lawyer.by})</span></> : (
          <button type="button" className="small secondary" disabled={act.loading || x.coins < r.lawyer} onClick={() => hire(x.id)}><Briefcase size={14} aria-hidden="true" /> Hire a lawyer</button>)}</li>
      ))}</ul>
    </>);
    case 'law/discipline': return d.disbarred.length ? (
      <ul className="next-posts">{d.disbarred.map((x, i) => <li key={i}>🚫 {x.name}, lawyer of {x.client}: <span className="muted">{x.why} · {day(x.at)}</span></li>)}</ul>
    ) : <p className="muted">No lawyer was thrown out yet.</p>;
    case 'studio/editing': { const busy = list.filter((x) => x.doing.at === 'studio');
      return busy.length ? <ul className="next-posts">{busy.map((x) => <li key={x.id}>{who(x)}: {x.doing.text}</li>)}</ul> : <p className="muted">Nobody is making a video right now.</p>; }
    case 'studio/screening': return <Videos list={all.slice(0, 8)} />;
    case 'post/mail': return <Videos list={all.filter((v) => ['scheduled', 'handoff', 'review'].includes(v.status)).sort((a, b) => a.at - b.at).slice(0, 8)} />;
    case 'post/sent': return <Videos list={all.filter((v) => v.status === 'posted').slice(0, 8)} />;
    case 'home/living': return c ? (<>
      <p><strong>Now:</strong> {c.doing.text}</p>
      <p>{c.health.score == null ? 'Too early to judge' : `Health ${c.health.score}/100, grade ${c.grade}`}{c.agent && ' · 🧠 AI agent'}{c.crown && ' · 👑 best this week'}{c.card && ' · 🟨 warned'} · {coins(c.coins)}{c.lawyer && ` · 💼 ${c.lawyer.name}`}</p>
      {(c.items.length > 0 || c.president) && <p>{c.president && '🏛️ President of the city. '}{c.items.length > 0 && <>Owns: {c.items.map((k) => `${d.rules.shop[k]?.icon} ${d.rules.shop[k]?.name}`).join(', ')}.</>}</p>}
      <p className="muted">Niche: {c.niche.join(', ') || '—'} · makes {KIND[c.source]} · {c.videos} videos with numbers, {fmt(c.views)} views each · crowns {c.crowns} · reborn {c.judged}×</p>
      {last?.ranking.find((y) => y.id === c.id)?.comment && <blockquote>Judge: “{last.ranking.find((y) => y.id === c.id).comment}”</blockquote>}
      {d.profiles.filter((j) => j.autoId === c.id).slice(-2).reverse().map((j) => <p key={j.id} className="muted">TikTok {j.account}: “{j.name}” · {PROFILE[j.status]}{j.error && `: ${j.error}`}</p>)}
      <div className="row">
        {c.agent ? <a className="button small secondary" href="#/agents">Talk to this agent</a> : <a className="button small secondary" href="#/automations">Open automations</a>}
        <button type="button" className="small secondary" disabled={act.loading} onClick={() => act.run(async () => setD(await api('/api/city/profile', { body: { id: c.id } })))}>Put this name on TikTok</button>
      </div>
    </>) : null;
    case 'home/work': return c ? <Videos list={c.recent} /> : null;
    case 'gov/meeting': { const lines = (team?.talk || []).filter((m) => team.meetingAt && m.at >= team.meetingAt && m.from !== 'you').slice(-14);
      return (<>
        <p>The team meets here every morning from 10:00. The channel agents come over, say how their channel did, and Chief sums up.</p>
        {lines.length ? <ul className="next-posts">{lines.map((m) => <li key={m.at + m.from}>{m.icon} <strong>{m.name}:</strong> {m.text}</li>)}</ul> : <p className="muted">No meeting yet today.</p>}
        <button type="button" className="secondary" disabled={act.loading} onClick={() => act.run(async () => setTeam(await api('/api/agents/meeting', { body: {} })))}>Start a meeting now</button>
      </>); }
    case 'market/shop': return (<>
      <p>Accounts buy things with their coins: by themselves at payday (always keeping {coins(r.lawyer)} for a lawyer), or when you press Buy. An extra video is real: it is made now and posted at the next free time.</p>
      <ul className="next-posts city-shop">{list.map((x) => (
        <li key={x.id}>{who(x)} <span className="muted">· {coins(x.coins)}{x.items.length > 0 && ` · has ${x.items.map((k) => r.shop[k]?.icon).join(' ')}`}</span>
          <div className="row">{Object.entries(r.shop).map(([k, s]) => (
            <button key={k} type="button" className="small secondary" disabled={act.loading || x.coins < s.price || x.items.includes(k) || (k === 'extra' && (!x.on || x.doing.at === 'jail' || !['ai', 'outlier', 'popular'].includes(x.source)))} title={s.name} onClick={() => act.run(async () => { if (k !== 'extra' || confirm(`${x.name} makes a real extra video now and posts it at its next free time. Pay ${s.price} coins?`)) setD(await api('/api/city/buy', { body: { id: x.id, item: k } })); })}>{s.icon} {s.name} · {s.price}</button>
          ))}</div></li>
      ))}</ul>
    </>);
    case 'jail/cells': { const jailed = list.filter((x) => x.doing.at === 'jail');
      return jailed.length ? <ul className="next-posts">{jailed.map((x) => <li key={x.id}>🔒 {who(x)}: {x.doing.text}</li>)}</ul> : <p className="muted">The cells are empty. A guilty account that is close to the others gets 2 days here instead of a new life.</p>; }
    case 'bank/safe': return <Safe act={act} />;
    case 'post/comments': return <Comments />;
    case 'studio/titles': return <TitleLab act={act} />;
    case 'news/today': return (<>{d.press.length > 0 && <CityDaily press={d.press} />}<Paper act={act} /></>);
    case 'news/old': return <Paper act={act} old />;
    case 'hire/ideas': return <Ideas d={d} setD={setD} act={act} />;
    case 'hire/join': return <MoveIn d={d} setD={setD} act={act} />;
    default: return null;
  }
}

export default function City({ params }) {
  const [d, setD] = useState(null);
  const [phase, setPhase] = useState('live'); // live | gather | verdict
  const [shown, setShown] = useState(null); // the court being shown
  // { building, room }; a link like #/city?b=post&r=comments opens a room straight away (Easy mode uses that)
  const [where, setWhere] = useState(() => (params?.get('b') ? { building: params.get('b'), room: params.get('r') || (BUILDINGS.find((x) => x[0] === params.get('b'))?.[7][0][0] ?? 'living') } : null));
  const act = useAction(), load = useAction(), talk = useAction(), box = useRef(null), city = useRef(null);
  const [team, setTeam] = useState(null); // the AI agents and what they said
  const [talkTo, setTalkTo] = useState(null); // the account you clicked in a room
  const [line, setLine] = useState('');
  const [sound, setSound] = useState(() => store(SOUND) === 'on');
  const [heard, setHeard] = useState({ n: 0, at: 0, court: 0 }); // how many trial lines were said in the 3D court, from when
  const [walking, setWalking] = useState(false), [full, setFull] = useState(false), [max, setMax] = useState(false); // max: full screen without the browser's (phones)

  useEffect(() => {
    // The 3D city lives as long as the page; clicks in it open buildings and rooms.
    city.current = createCity(box.current, {
      onPick: (p) => {
        if (p.type === 'city') return setWhere(null);
        if (p.type === 'citizen' && p.inside) return setTalkTo(p.id); // in a room: talk to them
        if (p.type === 'citizen') return setWhere({ building: `home:${p.id}`, room: 'living' });
        if (p.type === 'room') return setWhere({ building: p.building, room: p.room });
        const rooms = p.id.startsWith('home:') ? HOME_ROOMS : BUILDINGS.find((b) => b[0] === p.id)[7];
        return setWhere({ building: p.id, room: rooms[0][0] });
      },
    });
    load.run(async () => {
      const x = await api('/api/city');
      setD(x);
      const c = x.courts[0]; // a court that happened while you were away is played once
      if (c && c.at > +(localStorage.getItem(SEEN) || 0)) { setPhase('gather'); setTimeout(() => { setShown(c); setPhase('verdict'); localStorage.setItem(SEEN, c.at); }, 4000); }
    });
    const agents = () => api('/api/agents').then(setTeam, () => {});
    agents();
    const t = setInterval(() => { if (!document.hidden) { api('/api/city').then(setD, () => {}); agents(); } }, 15000);
    return () => { clearInterval(t); city.current.dispose(); };
  }, []);
  // What the agents said, by who says it in the city: a channel agent is its account's citizen.
  useEffect(() => {
    if (!d) return;
    const by = new Map((team?.agents || []).map((a) => [a.id, a.autoId || a.id]));
    const said = (team?.talk || []).filter((m) => by.has(m.from)).slice(-60).map((m) => ({ who: by.get(m.from), text: m.text, at: m.at }));
    const t = phase === 'verdict' ? shown?.trial : null, lines = (t?.lines || []).slice(0, heard.n).map((l, i) => ({ who: speaker(l, t, d.citizens), text: l.text, at: heard.at + i * STEP }));
    const c = d.courts[0], board = { headline: d.press?.[0]?.headline, court: c?.pending ? `The trial of ${c.trial?.name || 'an account'}: the jury decides` : `Next court ${until(d.next)}` };
    city.current.set({ list: d.citizens, phase, verdictId: shown?.verdict?.id, talk: [...said, ...lines], meetingAt: team?.meetingAt || 0, trial: t, board });
  }, [d, phase, shown, team, heard]);
  // A trial is played in the court room: everyone says their line in turn, then the verdict.
  useEffect(() => {
    if (phase !== 'verdict' || !shown?.trial) return;
    setWhere({ building: 'gov', room: 'court' }); setHeard((h) => (h.court === shown.at ? { ...h, at: Date.now() - h.n * STEP } : { n: 1, at: Date.now(), court: shown.at })); // the same trial (after your vote) goes on where it was
    const t = setInterval(() => setHeard((h) => (h.n >= shown.trial.lines.length ? h : { ...h, n: h.n + 1 })), STEP);
    return () => clearInterval(t);
  }, [phase, shown]);
  useEffect(() => { city.current.sound(sound); store(SOUND, sound ? 'on' : 'off'); }, [sound]);
  useEffect(() => { city.current.show(where && { building: where.building, room: where.room }); }, [where?.building, where?.room]);
  useEffect(() => { city.current.walk(walking); }, [walking]);
  useEffect(() => { const on = () => setFull(!!document.fullscreenElement); document.addEventListener('fullscreenchange', on); return () => document.removeEventListener('fullscreenchange', on); }, []);
  const toggleFull = () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    if (max) return setMax(false);
    if (box.current.requestFullscreen) box.current.requestFullscreen().catch(() => setMax(true)); else setMax(true); // phones without it: the city fills the screen
  };

  async function courtNow() {
    setWhere(null); setPhase('gather'); setShown(null);
    const x = await act.run(async () => { await new Promise((r) => setTimeout(r, 3000)); return api('/api/city/court', { body: {} }); });
    if (!x) { setPhase('live'); return; }
    setD(x); setShown(x.courts[0]); setPhase('verdict'); localStorage.setItem(SEEN, x.courts[0].at);
  }
  const undo = () => act.run(async () => { if (confirm('Undo the last verdict (its old name, icon and niche back, or out of jail)?')) { setD(await api('/api/city/undo', { body: {} })); setPhase('live'); } });
  // Your vote as the jury (null: the judge decides now). The trial goes on in the court room with the judge's words.
  const vote = (v) => act.run(async () => { const at = d.courts[0]?.at, x = await api('/api/city/jury', { body: { vote: v, at } }); setD(x); setShown(x.courts[0]); setPhase('verdict'); localStorage.setItem(SEEN, x.courts[0].at); });
  const replay = (c) => { setHeard({ n: 0, at: 0, court: 0 }); setShown(c); setPhase('verdict'); };

  const list = d?.citizens || [];
  const home = where?.building.startsWith('home:') && list.find((c) => c.id === where.building.slice(5));
  const def = where && (home ? [where.building, home.name, home.icon || '🏠', 0, 0, 0, 0, HOME_ROOMS] : BUILDINGS.find((b) => b[0] === where.building));
  const verdict = shown?.verdict && !shown.verdict.undone ? shown.verdict : null;
  // Who you talk to: the one you clicked in this room, or the owner of this home. Only AI agents answer.
  const talker = where && list.find((c) => c.id === (talkTo || (home && home.id)));
  const talkAgent = talker && team?.agents.find((a) => a.autoId === talker.id);
  useEffect(() => { setTalkTo(null); }, [where?.building, where?.room]);
  useEffect(() => { if (!max) return; const esc = (e) => { if (e.key === 'Escape') setMax(false); }; addEventListener('keydown', esc); return () => removeEventListener('keydown', esc); }, [max]);
  const say = (e) => { e.preventDefault(); const text = line.trim(); if (!text || !talkAgent) return; setLine(''); talk.run(async () => setTeam(await api('/api/agents/say', { body: { to: talkAgent.id, text } }))); };

  const jury = d?.courts[0]?.pending && phase === 'live' ? <Jury c={d.courts[0]} vote={vote} busy={act.loading} /> : null;
  const panels = (talker || (def && d)) ? (<>
      {talker && (talkAgent ? (
        <form className="city-talk" onSubmit={say}>
          <label htmlFor="city-say">💬 Talk to {talker.icon || '🤖'} {talker.name}</label>
          <input id="city-say" value={line} onChange={(e) => setLine(e.target.value)} placeholder="Say something… (the answer appears over their head)" maxLength={500} autoComplete="off" />
          <button type="submit" disabled={talk.loading || !line.trim()}><Send size={14} aria-hidden="true" /> {talk.loading ? 'Thinking…' : 'Send'}</button>
          <ErrorText error={talk.error} />
        </form>
      ) : <p className="muted city-talk">{talker.name} is a plain automation, not an AI agent, so it can't talk.</p>)}
      {def && d && (
        <section className="panel city-rooms" aria-label={def[1]}>
          <div className="job-head"><h2>{def[2]} {def[1]}</h2><button type="button" className="small secondary" onClick={() => setWhere(null)}><ArrowLeft size={14} aria-hidden="true" /> Back to the city</button></div>
          <div className="utabs" role="tablist">{def[7].map(([id, name, icon]) => (
            <button key={id} type="button" role="tab" aria-selected={where.room === id} className={where.room === id ? 'on' : ''} onClick={() => setWhere({ ...where, room: id })}>{icon} {name}</button>
          ))}</div>
          <Room building={where.building} room={where.room} d={d} act={act} setD={setD} phase={phase} courtNow={courtNow} undo={undo} open={(b) => setWhere({ building: b, room: 'living' })} team={team} setTeam={setTeam} vote={vote} replay={replay} />
          <ErrorText error={act.error} />
        </section>
      )}
    </>) : null;
  return (
    <div className="city-page">
      <p className="muted">Your AI agents (🧠) live and work here with the townsfolk: they make videos, rest in the park, shop at the market and go to court. Click a building to walk inside, an agent to visit its home, or press “Walk in the city” to walk the streets yourself. Every 7 days the court meets; you are the jury.</p>
      {!(full || max) && jury}
      <div className={`city3d${max ? ' city-max' : ''}`} ref={box} tabIndex={0} aria-label="The 3D city. Inside a room, or when you walk the streets, walk with W A S D or the arrow keys.">
        {phase !== 'live' && <div className="city-banner" role="status">
          {phase === 'gather' ? '⚖️ The court is meeting…' : shown?.trial && heard.n < shown.trial.lines.length ? <>⚖️ The trial of {shown.trial.name || 'an account'} is on… <button type="button" className="small secondary" onClick={() => setHeard((h) => ({ ...h, n: shown.trial.lines.length }))}>Skip ahead</button></> : shown?.pending ? <Jury c={shown} vote={vote} busy={act.loading} /> : <>⚖️ {verdict?.speech || verdict?.text || shown?.why} <button type="button" className="small secondary" onClick={() => setPhase('live')}>Back to work</button></>}
        </div>}
        <div className="city-tools">
          <button type="button" className="small secondary" aria-pressed={walking} onClick={() => { if (!walking) setWhere(null); setWalking(!walking); }}><Footprints size={16} aria-hidden="true" /> {walking ? 'Stop walking' : 'Walk in the city'}</button>
          <button type="button" className="small secondary" aria-pressed={full || max} onClick={toggleFull}>{full || max ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />} {full || max ? 'Exit full screen' : 'Full screen'}</button>
          <button type="button" className="small secondary" aria-pressed={sound} onClick={() => setSound(!sound)} title={sound ? 'Sound off' : 'Sound on'}>{sound ? <Volume2 size={16} aria-hidden="true" /> : <VolumeX size={16} aria-hidden="true" />} {sound ? 'Sound on' : 'Sound off'}</button>
        </div>
        {walking && !where && <p className="city-hint">W A S D or arrows to walk · Shift to run · drag to turn · click the ground to walk there · walk into a door to go inside · click people to hear them</p>}
        {where && <p className="city-hint">Drag to look around · W A S D or arrows to walk · click the floor to walk there · click a door to go to another room · click someone to talk</p>}
        {list.length === 0 && d && <p className="city-empty">No AI agents yet. <a href="#/agents">Make one</a> and it moves in.</p>}
        {(full || max) && (jury || panels) && <div className="city-over">{jury}{panels}</div>}
      </div>
      {!(full || max) && panels}
      <ErrorText error={load.error || (!def && act.error)} />
      <section className="panel">
        <div className="job-head"><h2>Accounts</h2>
          <button type="button" disabled={act.loading || phase === 'gather' || d?.busy || !list.length || !!d?.courts[0]?.pending} onClick={courtNow}><Gavel size={16} aria-hidden="true" /> {phase === 'gather' ? 'Judging…' : 'Call the court now'}</button>
        </div>
        {d && <p className="muted">Next court {until(d.next)} ({day(d.next)}).</p>}
        <ol className="city-rank">{[...list].sort((a, b) => b.views - a.views).map((c) => (
          <li key={c.id}>{c.grade && <span className={`pill ${c.health.status}`}>{c.grade}</span>} <button type="button" className="link" onClick={() => setWhere({ building: `home:${c.id}`, room: 'living' })}>{who(c)}{c.crown && ' 👑'}{c.card && ' 🟨'}{c.lawyer && ' 💼'}{c.president && ' 🏛️'}{c.doing.at === 'jail' && ' 🔒'}</button> <span className="muted">· {coins(c.coins)} · {c.videos >= 5 ? `${fmt(c.views)} views per video` : `${c.videos} videos (needs 5 to be judged)`} · {c.doing.text}</span></li>
        ))}</ol>
      </section>
    </div>
  );
}
