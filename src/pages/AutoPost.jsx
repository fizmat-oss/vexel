import { useEffect, useState } from 'react';
import { Plus, Bot } from 'lucide-react';
import { api, request } from '../api.js';
import { ErrorText, useAction, LazyVideo } from '../ui.jsx';
import Looks from '../Looks.jsx';
import { TikTokOptions } from './Upload.jsx';
import { ClipOptions, StyleEditor, DEFAULT_OPTIONS, loadStyle, fxBody } from './Shorts.jsx';
import { clipLength } from '../../shared/clipLength.js';
import { MadeOptions, DEFAULT_MADE, useStudio } from './Studio.jsx';

const at = (a) => `@${a.username.replace(/^@/, '')}`;
const LABEL = { writing: 'Writing', review: 'Waiting for you', scheduled: 'Scheduled', posting: 'Posting', handoff: 'Waiting for Chrome', posted: 'Posted', error: 'Problem' };
const TONE = { scheduled: 'ok', posting: 'ok', handoff: 'ok', posted: 'good', error: 'bad' };
const local = (ms) => { if (!ms) return ''; const d = new Date(ms); return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); }; // for <input type="datetime-local">
const nice = (ms) => new Date(ms).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

// Accounts to post to. template: no captions or agreements (automations).
function Targets({ v, set, acc, caption = '', template }) {
  const toggle = (id) => { const { [id]: on, ...rest } = v.tt; set({ tt: on ? rest : { ...v.tt, [id]: { privacy: '', caption, comment: false, duet: false, stitch: false, consent: false } } }); };
  const igList = v.ig || [], ext = v.ext.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean).map((x) => (x.startsWith('@') ? x : `@${x}`));
  return (
    <>
      <fieldset><legend>Post to</legend>
        {acc.youtube.map((c) => <label key={c.id} className="check"><input type="checkbox" checked={v.yt.includes(c.id)} onChange={(e) => set({ yt: e.target.checked ? [...v.yt, c.id] : v.yt.filter((x) => x !== c.id) })} /> YouTube <span className="muted">{c.title}</span></label>)}
        {acc.tiktok.map((a) => <label key={a.id} className="check"><input type="checkbox" checked={!!v.tt[a.id]} onChange={() => toggle(a.id)} /> TikTok <span className="muted">{at(a)}</span></label>)}
        {(acc.instagram || []).map((a) => <label key={a.id} className="check"><input type="checkbox" checked={igList.includes(a.id)} onChange={(e) => set({ ig: e.target.checked ? [...igList, a.id] : igList.filter((x) => x !== a.id) })} /> Instagram Reels <span className="muted">{at(a)}</span></label>)}
        <label>TikTok in my browser <span className="muted">(free, any number of accounts)</span><input value={v.ext} onChange={(e) => set({ ext: e.target.value })} placeholder="@account1, @account2" /></label>
        {acc.firefox?.length > 0 && <div className="chips" role="group" aria-label="TikTok accounts in Firefox">{acc.firefox.map((n) => { const on = ext.includes(n); return <button key={n} type="button" className={`chip-btn ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => set({ ext: (on ? ext.filter((x) => x !== n) : [...ext, n]).join(', ') })}>{n}</button>; })}</div>}
        {v.ext.trim() && <label className="check"><input type="checkbox" checked={v.extAuto} onChange={(e) => set({ extAuto: e.target.checked })} /> <span>Let the extension press Post for me{template ? ' on every video' : ''}. I agree to <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer">TikTok's Music Usage Confirmation</a> for them, they are not ads, and I know TikTok may limit or ban accounts that post automatically.</span></label>}
        <ErrorText error={acc.error} />
        {!acc.youtube.length && !acc.tiktok.length && <a href="#/settings">Connect an account →</a>}
      </fieldset>
      {v.yt.length > 0 && (
        <div className="row">
          <label>YouTube visibility<select value={v.privacy} onChange={(e) => set({ privacy: e.target.value })}><option value="private">Private</option><option value="unlisted">Unlisted</option><option value="public">Public</option></select></label>
          <label className="check"><input type="checkbox" checked={v.kids} onChange={(e) => set({ kids: e.target.checked })} /> Made for kids</label>
        </div>
      )}
      {acc.tiktok.filter((a) => v.tt[a.id]).map((a) => <TikTokOptions key={a.id} account={a} o={v.tt[a.id]} template={template} set={({ ready, ...patch }) => set((old) => ({ tt: { ...old.tt, [a.id]: { ...old.tt[a.id], ...patch } } }))} />)}
    </>
  );
}

// State object with partial updates: set({a}) or set((old) => ({a})).
function useFields(first) {
  const [v, setV] = useState(first);
  return [v, (patch) => setV((old) => ({ ...old, ...(typeof patch === 'function' ? patch(old) : patch) }))];
}

function Editor({ p, acc, reload, close }) {
  const [v, set] = useFields({ title: p.title || '', description: p.description || '', tags: p.tags || '', thumbPrompt: p.thumbPrompt || '', useThumb: p.useThumb !== false, yt: p.yt || [], tt: p.tt || {}, ig: p.ig || [], ext: (p.ext || []).join(', '), extAuto: !!p.extAuto, privacy: p.privacy, kids: p.kids, when: local(p.at) });
  const act = useAction();
  const f = (k) => (e) => set({ [k]: e.target.value });
  const save = (action) => act.run(async () => {
    await api('/api/posts/edit', { body: { id: p.id, ...v, at: v.when ? +new Date(v.when) : null, action } });
    await reload(); close();
  });
  const total = v.yt.length + Object.keys(v.tt).length + (v.ig || []).length + (v.extAuto ? v.ext.split(',').filter((x) => x.trim()).length : 0);
  return (
    <form className="form" onSubmit={(e) => { e.preventDefault(); save('schedule'); }}>
      {!p.videoGone && <LazyVideo className="post-preview" src={`/api/posts/video?id=${p.id}`} controls />}
      <label>Title<input value={v.title} maxLength={100} onChange={f('title')} /></label>
      <label>Description<textarea rows="5" maxLength={5000} value={v.description} onChange={f('description')} /></label>
      <label>Tags<input value={v.tags} onChange={f('tags')} /></label>
      <fieldset><legend>Thumbnail</legend>
        {p.thumbAt && <img className="post-preview" src={`/api/posts/thumb?id=${p.id}&v=${p.thumbAt}`} alt="Thumbnail made by AI" />}
        <label>What it shows<textarea rows="2" value={v.thumbPrompt} onChange={f('thumbPrompt')} /></label>
        <button type="button" className="secondary small" disabled={act.loading || !v.thumbPrompt.trim()} onClick={() => act.run(async () => { await api('/api/posts/thumb', { body: { id: p.id, prompt: v.thumbPrompt } }); await reload(); })}>Make a new one</button>
        {p.thumbAt && <label className="check"><input type="checkbox" checked={v.useThumb} onChange={(e) => set({ useThumb: e.target.checked })} /> Use this thumbnail</label>}
      </fieldset>
      <Targets v={v} set={set} acc={acc} caption={p.caption} />
      <label>When<input type="datetime-local" value={v.when} onChange={f('when')} /></label>
      <ErrorText error={act.error} />
      <div className="row">
        <button disabled={act.loading || !v.when || !total}>Schedule</button>
        <button type="button" disabled={act.loading || !total} onClick={() => confirm(`Post this to ${total} account${total > 1 ? 's' : ''} now?`) && save('now')}>Post now</button>
        <button type="button" className="secondary" disabled={act.loading} onClick={() => save('draft')}>Save for later</button>
        <button type="button" className="secondary" onClick={close}>Close</button>
      </div>
    </form>
  );
}

function Post({ p, acc, reload, open, setOpen }) {
  const act = useAction();
  const names = Object.fromEntries([...acc.youtube.map((c) => [c.id, `YouTube ${c.title}`]), ...acc.tiktok.map((a) => [a.id, `TikTok ${at(a)}`])]);
  const still = ['writing', 'posting'].includes(p.status), editable = ['review', 'scheduled', 'error'].includes(p.status) && p.title;
  const done = Object.entries(p.results || {});
  // Accounts where this failed after Chrome or Firefox had taken it: it may be on TikTok all the same.
  const unsure = p.status === 'error' ? (p.ext || []).filter((n) => p.errors?.[`ext:${n}`] && p.claims?.[n] && !p.results?.[`ext:${n}`]) : [];
  const absent = unsure.length > 0 && unsure.every((n) => p.checked?.[n]?.what === 'absent');
  const look = () => act.run(async () => {
    const un = [];
    for (const n of unsure) un.push(...(await api('/api/posts/check', { body: { account: n } })).unread);
    await reload();
    if (un.length) throw new Error(`TikTok's page for ${un.join(', ')} could not be read. An account without videos looks like that too. Look at TikTok yourself.`);
  });
  return (
    <section className="panel">
      <div className="job-head">
        <h2>{p.title || p.name} {p.profanity?.found && <span className="pill ok" title={(p.profanity.words || []).join(', ')}>Profanity</span>} {p.adult18?.found && <span className="pill bad">18+</span>}</h2>
        <div className="row">
          <span className={`pill ${TONE[p.status] || ''}`}>{LABEL[p.status]}</span>
          {editable && !open && <button className="small" onClick={() => setOpen(p.id)}>{p.status === 'review' ? 'Check and post' : 'Edit'}</button>}
          {['review', 'error'].includes(p.status) && !open && <button className="secondary small" disabled={act.loading} onClick={() => act.run(async () => { await api('/api/posts/rewrite', { body: { id: p.id } }); await reload(); })}>Write again</button>}
          {!still && <button className="secondary small" onClick={() => confirm('Delete this from Vexel? Videos already posted stay online.') && act.run(async () => { await api(`/api/posts?id=${p.id}`, { method: 'DELETE' }); await reload(); })}>Delete</button>}
        </div>
      </div>
      {still && <p className="muted" role="status"><span className="spinner" aria-hidden="true" /> {p.step}</p>}
      <p className="muted">{[p.automation && `Automation: ${p.automation}`, p.status === 'scheduled' && p.at && `Posts ${nice(p.at)}`, p.status === 'review' && p.at && `Planned for ${nice(p.at)}`, p.postedAt && `Posted ${nice(p.postedAt)}`].filter(Boolean).join(' · ')}</p>
      {p.note && <p className="muted">{p.note}</p>}
      {p.problems?.length > 0 && p.status !== 'posted' && <p className="notice warn">The quality guard found: {p.problems.join(' ')}</p>}
      <ErrorText error={p.error || act.error} />
      {Object.entries(p.errors || {}).map(([id, e]) => <ErrorText key={id} error={`${names[id] || id.replace(/^ext:/, 'TikTok ')}: ${e}`} />)}
      {unsure.length > 0 && <div className="row wrap">
        <button type="button" className="small" disabled={act.loading} onClick={look}>{act.loading ? 'Looking…' : 'Look on TikTok'}</button>
        {absent && !p.videoGone && <button type="button" className="small" disabled={act.loading} onClick={() => confirm(`Post this again to ${unsure.join(', ')} now?`) && act.run(async () => { await api('/api/posts/again', { body: { id: p.id } }); await reload(); })}>Post again</button>}
      </div>}
      {p.status !== 'scheduled' && !still && p.ext?.filter((n) => !p.results?.[`ext:${n}`]).map((n) => (
        <div key={n} className="row"><span>TikTok {n}</span>
          {p.status === 'handoff' ? <span className="muted">{p.claims?.[n] ? 'Chrome is posting it now' : 'Chrome with this account will post it'}</span> : <a className="button small" href={`https://www.tiktok.com/tiktokstudio/upload#growthlab=${p.id}&account=${encodeURIComponent(n)}`} target="_blank" rel="noreferrer">Open in TikTok</a>}
          <button className="secondary small" disabled={act.loading} onClick={() => act.run(async () => { await api('/api/posts/by-hand', { body: { id: p.id, account: n } }); await reload(); })}>I posted it</button></div>
      ))}
      {done.map(([id, r]) => <p key={id} className="muted">{names[id] || id.replace(/^ext:/, 'TikTok ')}: {r.status} {r.url && <a href={r.url} target="_blank" rel="noreferrer">open</a>} {r.note}</p>)}
      {open && editable && <Editor key={p.id} p={p} acc={acc} reload={reload} close={() => setOpen(null)} />}
    </section>
  );
}

const SOURCES = [['ai', 'AI makes original videos about a niche (nothing from other creators)'], ['streamers', 'Live Streamers: cut clips automatically from Twitch / Kick / YouTube Live'], ['uploads', 'YouTube: every new long video of channels I follow'], ['outlier', 'YouTube: outliers in a niche (far above their channel\'s usual)'], ['popular', 'YouTube: most viewed in a niche'], ['author', 'YouTube: biggest creators in a niche'], ['channels', 'YouTube: channels I choose'], ['clips', 'My own videos from the Shorts page']];
const EVERY_5_HOURS = ['00:00', '05:00', '10:00', '15:00', '20:00'];
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CHECK_DAYS = [[1, 'Every day, at these times'], [2, 'Every 2 days'], [3, 'Every 3 days'], [7, 'Once a week']];
const looks = (a) => ((a.checkDays || 1) > 1 ? `${a.checkDays === 7 ? 'once a week' : `every ${a.checkDays} days`} at ${a.checks[0]}` : `at ${(a.checks || EVERY_5_HOURS).join(', ')}`);
const when = (a) => `${['uploads', 'streamers'].includes(a.source) && a.asap ? 'as soon as ready' : `${a.every === 'week' ? a.weekdays.map((d) => WEEK[d]).join(', ') : a.every === 'month' ? `day ${a.monthdays.join(', ')} of the month` : 'every day'} at ${a.times.join(', ')}`}${a.source === 'uploads' ? ` · looks for videos ${looks(a)}` : ''}`;
const what = (a) => (a.source === 'clips' ? `Up to ${a.max} clips from each of your videos` : a.source === 'streamers' ? `Live streamers: ${(a.streamers || []).join(', ') || 'none'} · ${a.dailyCap ? `${a.dailyCap}/day cap` : `up to ${a.max}/segment`}${a.bufferLimit ? ` · buffer ${a.bufferLimit} max` : ''}` : `${{ outlier: 'Outliers', popular: 'Most viewed', author: 'Biggest creators', channels: 'Channels', uploads: 'Videos of', ai: 'Original AI videos' }[a.source]}: ${(['channels', 'uploads'].includes(a.source) ? a.channels : a.niche).join(', ')}${a.source === 'uploads' ? ` · ${a.perCheck || 'all new'} per check${a.older ? ', older ones when nothing is new' : ''}` : ''}${a.source === 'ai' ? '' : ` · up to ${a.max} clips per video`}`);

// Channels as chips: Add checks the channel on YouTube and shows its picture and name; × removes it.
function ChannelList({ list, set, max }) {
  const [text, setText] = useState('');
  const [info, setInfo] = useState({});
  const look = useAction();
  useEffect(() => { for (const c of list) if (!info[c]) api(`/api/channel?q=${encodeURIComponent(c)}`).then((x) => setInfo((o) => ({ ...o, [c]: x })), () => {}); }, [list.join()]);
  const add = () => look.run(async () => {
    const x = await api(`/api/channel?q=${encodeURIComponent(text.trim())}`), key = x.handle || x.id;
    if (list.some((c) => c.toLowerCase() === key.toLowerCase() || info[c]?.id === x.id)) throw new Error(`${x.title} is already in the list.`);
    setInfo((o) => ({ ...o, [key]: x }));
    set([...list, key]);
    setText('');
  });
  return (
    <fieldset><legend>Channels ({list.length} of {max})</legend>
      <div className="chips">{list.map((c) => (
        <span key={c} className="chip tag">{info[c]?.thumbnail && <img src={info[c].thumbnail} alt="" width="22" height="22" className="chip-pic" />}{info[c]?.title || c}
          <button type="button" className="icon" aria-label={`Remove ${info[c]?.title || c}`} onClick={() => set(list.filter((x) => x !== c))}>×</button></span>
      ))}</div>
      {list.length < max && <div className="row">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="@handle or channel link" aria-label="Channel to add" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (text.trim()) add(); } }} />
        <button type="button" className="secondary" disabled={!text.trim() || look.loading} onClick={add}>{look.loading ? 'Checking…' : 'Add'}</button>
      </div>}
      <ErrorText error={look.error} />
    </fieldset>
  );
}

// What the autopilot suggests, is testing, or did for one automation.
function Pilot({ a, reload }) {
  const act = useAction(), log = [...(a.pilotLog || [])].reverse();
  const call = (what) => act.run(async () => { await api(`/api/pilot/${what}`, { body: { id: a.id, change: a.pilotIdea?.change } }); await reload(); });
  if (!a.pilotIdea && !a.pilotTrial && !log.length) return null;
  return (
    <div className="pilot">
      {a.pilotIdea && <p className="notice"><Bot size={15} aria-hidden="true" /> <strong>Autopilot idea:</strong> {a.pilotIdea.text}. {a.pilotIdea.reason} <button type="button" className="small" disabled={act.loading} onClick={() => call('apply')}>Do it</button> <button type="button" className="secondary small" disabled={act.loading} onClick={() => call('dismiss')}>No, thanks</button></p>}
      {a.pilotTrial && <p className="muted"><Bot size={14} aria-hidden="true" /> Testing since {nice(a.pilotTrial.at)}: {a.pilotTrial.text}. After 8 new videos and a week it keeps this if they average at least {a.pilotTrial.baseline} views, else it goes back. <button type="button" className="link" disabled={act.loading} onClick={() => call('undo')}>Undo now</button></p>}
      {log.length > 0 && <details><summary className="muted">Autopilot history ({log.length})</summary><ul className="next-posts">{log.map((l) => <li key={l.at}><span className="muted">{nice(l.at)}</span> {l.text}</li>)}</ul></details>}
      <ErrorText error={act.error} />
    </div>
  );
}

// Times of day ("HH:MM"), up to 12.
const TimeList = ({ legend, name, list, set, add, children }) => (
  <fieldset><legend>{legend}</legend>
    {children}
    <div className="filters">
      {list.map((t, i) => <span key={i} className="row"><input type="time" aria-label={`${name} ${i + 1}`} required value={t} onChange={(e) => set(list.map((x, j) => (j === i ? e.target.value : x)))} />{list.length > 1 && <button type="button" className="secondary small" aria-label={`Remove ${name.toLowerCase()} ${i + 1}`} onClick={() => set(list.filter((_, j) => j !== i))}>×</button>}</span>)}
      {list.length < 12 && <button type="button" className="secondary small" onClick={() => set([...list, add])}>Add a time</button>}
    </div>
  </fieldset>
);

// Buttons that switch numbers in a list on and off.
const Days = ({ label, all, on, set }) => (
  <fieldset><legend>{label}</legend><div className="filters">{all.map(([n, text]) => (
    <button key={n} type="button" className={`chip-btn ${on.includes(n) ? 'on' : ''}`} aria-pressed={on.includes(n)} onClick={() => set(on.includes(n) ? on.filter((x) => x !== n) : [...on, n])}>{text}</button>
  ))}</div></fieldset>
);

function Automation({ a, acc, media, reload, close }) {
  const m = a.make, studio = useStudio();
  const [v, set] = useFields({
    made: { ...DEFAULT_MADE, ...a.made }, ideas: (a.ideas || []).join('\n'),
    name: a.name || 'My automation', on: a.on !== false, source: a.source || 'ai', niche: (a.niche || []).join(', '), channels: a.channels || [], streamers: (a.streamers || []).join(', '), days: a.days || 30, length: a.length || 'medium', maxMinutes: a.maxMinutes || 30, free: a.free !== false,
    every: a.every || 'day', weekdays: a.weekdays || [], monthdays: a.monthdays || [], times: a.times?.length ? a.times : ['12:00', '18:00'], minScore: a.minScore ?? 50, dailyCap: a.dailyCap ?? 6, bufferLimit: a.bufferLimit ?? 9, autoApproveScore: a.autoApproveScore ?? 0, jitterMinutes: a.jitterMinutes ?? 0, warmupRamp: !!a.warmupRamp, vodFallback: !!a.vodFallback, auto: !!a.auto, yt: a.yt || [], tt: a.tt || {}, ig: a.ig || [], ext: (a.ext || []).join(', '), extAuto: !!a.extAuto, privacy: a.privacy || 'private', kids: !!a.kids,
    // A new channel watcher looks every 2 days and also takes older videos; saved ones keep what they had.
    checks: a.checks || (a.id ? EVERY_5_HOURS : ['10:00']), checkDays: a.checkDays || (a.id ? 1 : 2), perCheck: a.perCheck || (a.id ? 5 : 1), older: a.older ?? !a.id, asap: !!a.asap, pilot: a.pilot || 'suggest',
    style: m?.style || loadStyle(),
    opts: m ? { count: a.max, length: `${m.minLen}-${m.maxLen}`, format: m.format, language: m.language, hook: m.hook, hookStyle: m.hookStyle || '', prompt: m.prompt || '', banner: m.banner, uqPreset: m.uqPreset || '', split: m.under || DEFAULT_OPTIONS.split, fx: { ...DEFAULT_OPTIONS.fx, ...m.fx } } : { ...DEFAULT_OPTIONS, count: 2 },
  });
  const [best, setBest] = useState([]);
  // Hours with at least 2 videos, most views first.
  useEffect(() => { api('/api/results').then((d) => d.rows.length >= 6 && setBest(d.hours.filter((h) => h.count > 1 && h.views > 0).sort((x, y) => y.views - x.views).slice(0, 3)), () => {}); }, []);
  const act = useAction();
  const f = (k) => (e) => set({ [k]: e.target.value });
  const tiktok = Object.keys(v.tt).length > 0, ai = v.source === 'ai', isStreamers = v.source === 'streamers', find = v.source !== 'clips';
  const save = () => act.run(async () => {
    const { opts: { count, length, split, fx, ...rest }, style, ...b } = v, [minLen, maxLen] = clipLength(length);
    await api('/api/automations', { body: { ...b, id: a.id, max: count, make: { ...rest, ...(ai && { format: 'crop' }), minLen, maxLen, under: split.id ? split : null, fx: fxBody(fx), style } } });
    await reload(); close();
  });
  return (
    <form className="panel" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="cols shorts-setup">
        <div className="form">
          <h2>1. Videos</h2>
          <label>Name<input value={v.name} maxLength={60} onChange={f('name')} /></label>
          <label>Make clips from<select value={v.source} onChange={f('source')}>{SOURCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          {!find && <p className="muted">When the Shorts page finishes one of your videos, its best clips are posted. They keep the look you chose there.</p>}
          {find && (
            <>
              {isStreamers ? (
                <>
                  <label>Live streamers (comma-separated: <code>twitch:ramzes</code>, <code>kick:adinross</code>, or URLs)<input value={v.streamers} onChange={f('streamers')} placeholder="twitch:ramzes, twitch:xqc" required /></label>
                  <div className="row">
                    <label>Daily clips to cut (0 = no cap)<input type="number" min="0" max="30" value={v.dailyCap} onChange={f('dailyCap')} /></label>
                    <label>Smart buffer (max waiting in queue)<input type="number" min="0" max="50" value={v.bufferLimit} onChange={f('bufferLimit')} /></label>
                  </div>
                  <label className="check"><input type="checkbox" checked={v.vodFallback} onChange={(e) => set({ vodFallback: e.target.checked })} /> <span>Offline VOD fallback: clip 1 recent VOD if the streamer is offline and the buffer hits 0</span></label>
                  <p className="muted">Stops recording &amp; cutting once {v.dailyCap || 'unlimited'} clips are cut today or {v.bufferLimit || 'unlimited'} ready videos are already waiting to post.</p>
                </>
              ) : ['channels', 'uploads'].includes(v.source) ? <ChannelList list={v.channels.slice(0, v.source === 'uploads' ? 15 : 5)} max={v.source === 'uploads' ? 15 : 5} set={(channels) => set({ channels })} />
                : <label>Niche (up to 5, with commas)<input value={v.niche} onChange={f('niche')} placeholder="space facts, ocean mysteries" required /></label>}
              {v.source === 'uploads' && <>
                <div className="row">
                  <label>Look for videos<select value={v.checkDays} onChange={(e) => set({ checkDays: +e.target.value, checks: +e.target.value > 1 && v.checks.length > 1 ? ['10:00'] : v.checks })}>{CHECK_DAYS.map(([n, l]) => <option key={n} value={n}>{l}</option>)}</select></label>
                  {v.checkDays > 1 && <label>At<input type="time" required value={v.checks[0]} onChange={(e) => set({ checks: [e.target.value] })} /></label>}
                  <label>Videos per check<select value={v.perCheck} onChange={(e) => set({ perCheck: +e.target.value })}>{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
                </div>
                {v.checkDays === 1 && <TimeList legend={`Check times: ${v.checks.length} a day (this PC's clock)`} name="Check time" list={v.checks} set={(checks) => set({ checks })} add="12:00">
                  <p className="muted"><button type="button" className="link" onClick={() => set({ checks: EVERY_5_HOURS })}>Every 5 hours</button></p>
                </TimeList>}
                <label className="check"><input type="checkbox" checked={v.older} onChange={(e) => set({ older: e.target.checked })} /> <span>When a check finds nothing new, use their most viewed older videos</span></label>
                <p className="muted">Each check takes up to {v.perCheck} video{v.perCheck > 1 ? 's' : ''}: new ones first (oldest first){v.older ? ', then older ones not used yet, one channel after another' : ''}. No video is used twice.</p>
              </>}
              {!ai && !isStreamers && <><div className="row">
                {v.source !== 'uploads' && <label>Published in the last<select value={v.days} onChange={(e) => set({ days: +e.target.value })}>{[[7, '7 days'], [30, '30 days'], [90, '3 months'], [365, 'Year']].map(([n, l]) => <option key={n} value={n}>{l}</option>)}</select></label>}
                <label>Video length<select value={v.length} onChange={(e) => set({ length: e.target.value, maxMinutes: e.target.value === 'long' ? 60 : 20 })}><option value="medium">4–20 minutes</option><option value="long">Over 20 minutes</option></select></label>
                <label>At most (minutes)<input type="number" min={v.length === 'long' ? 21 : 5} max="180" value={v.maxMinutes} onChange={f('maxMinutes')} /></label>
              </div>
              <label className="check"><input type="checkbox" checked={v.free} onChange={(e) => set({ free: e.target.checked })} /> <span>Only videos marked free to reuse (Creative Commons)</span></label>
              <p className="muted">{v.free ? 'The creator is credited in the YouTube description automatically.' : 'Without this, most videos belong to someone else. Posting them without permission can bring copyright strikes and close your channel.'}</p></>}
              {ai && <MadeOptions v={v.made} set={(made) => set({ made })} info={studio.info} packs={studio.packs} />}
              {ai && <label>Next ideas, one per line <span className="muted">(when empty, the AI thinks of 10 new ones and never repeats itself)</span><textarea rows="5" value={v.ideas} onChange={f('ideas')} placeholder="Why Venus spins backwards" /></label>}
              <ClipOptions v={v.opts} set={(opts) => set({ opts })} seconds={media.seconds} banners={media.banners} tracks={studio.tracks} made={ai} languageLabel={ai ? 'Language' : isStreamers ? 'Stream language' : 'Only videos in'} countLabel={isStreamers ? 'Clips per segment' : 'Clips per video'} counts={[1, 2, 3, 4, 5, 6, 7, 8, 9, 10]} />
            </>
          )}
          {!find && <label>Clips per video<input type="number" min="1" max="10" value={v.opts.count} onChange={(e) => set({ opts: { ...v.opts, count: +e.target.value } })} /></label>}
          {!ai && <label>Lowest clip score<input type="number" min="0" max="100" value={v.minScore} onChange={f('minScore')} /></label>}
        </div>
        <div className="form">
          {find && <><h2>2. Subtitles</h2><Looks value={{ style: v.style, opts: v.opts, made: v.made }} use={(p) => set((old) => ({ style: { ...old.style, ...p.style }, opts: { ...old.opts, ...p.opts, count: old.opts.count }, ...(p.made && { made: { ...old.made, ...p.made } }) }))} /><StyleEditor s={v.style} set={(style) => set({ style })} /></>}
          <h2>{find ? '3' : '2'}. When</h2>
          {['uploads', 'streamers'].includes(v.source) && <label className="check"><input type="checkbox" checked={v.asap} onChange={(e) => set({ asap: e.target.checked })} /> <span>Post the clips as soon as they are ready, not at set times</span></label>}
          {!(['uploads', 'streamers'].includes(v.source) && v.asap) && <>
            <label>Days<select value={v.every} onChange={f('every')}><option value="day">Every day</option><option value="week">Chosen days of the week</option><option value="month">Chosen days of the month</option></select></label>
            {v.every === 'week' && <Days label="Days of the week" all={[1, 2, 3, 4, 5, 6, 0].map((n) => [n, WEEK[n]])} on={v.weekdays} set={(weekdays) => set({ weekdays })} />}
            {v.every === 'month' && <Days label="Days of the month" all={Array.from({ length: 31 }, (_, i) => [i + 1, i + 1])} on={v.monthdays} set={(monthdays) => set({ monthdays })} />}
            <TimeList legend={`Times: ${v.times.length} a day (this PC's clock)`} name="Time" list={v.times} set={(times) => set({ times })} add="20:00">
              {best.length > 0 && <p className="muted">Your best hours so far: {best.map((h) => `${h.name} (${h.views} views on average)`).join(', ')}. <button type="button" className="link" onClick={() => set({ times: best.map((h) => h.name).sort() })}>Use these</button></p>}
            </TimeList>
          </>}
          <div className="row">
            <label>Anti-spam jitter (± min)<input type="number" min="0" max="30" value={v.jitterMinutes} onChange={f('jitterMinutes')} /></label>
            <label>Auto-approve score (0 = ask)<input type="number" min="0" max="100" value={v.autoApproveScore} onChange={f('autoApproveScore')} /></label>
          </div>
          <label className="check"><input type="checkbox" checked={v.warmupRamp} onChange={(e) => set({ warmupRamp: e.target.checked })} /> <span>7-day new-account warm-up ramp (2/day → 4/day → full schedule)</span></label>
          <h2>{find ? '4' : '3'}. Accounts</h2>
          <Targets v={v} set={set} acc={acc} template />
          <label className="check"><input type="checkbox" checked={v.auto} onChange={(e) => set({ auto: e.target.checked })} /> Post to YouTube without asking me</label>
          {tiktok && <p className="muted">TikTok accounts ticked above go through Zernio, which makes you confirm that you saw each video, so they wait for one click. To post to TikTok by itself, write the account under "TikTok in my browser" instead.</p>}
          <label>Autopilot <span className="muted">(looks at the numbers once a week)</span><select value={v.pilot} onChange={f('pilot')}>
            <option value="suggest">Suggest a change when the numbers are bad</option>
            <option value="auto">Change by itself, and go back if it gets worse</option>
            <option value="off">Off</option>
          </select></label>
          <label className="check"><input type="checkbox" checked={v.on} onChange={(e) => set({ on: e.target.checked })} /> On</label>
        </div>
      </div>
      <ErrorText error={act.error} />
      <div className="row"><button disabled={act.loading}>Save automation</button><button type="button" className="secondary" onClick={close}>Cancel</button></div>
    </form>
  );
}

// Posts and automations come from one place; both pages load it, with the accounts to post to, and refresh it.
function usePosts() {
  const [d, setD] = useState(null);
  const [acc, setAcc] = useState(null);
  const [media, setMedia] = useState({ seconds: [], banners: [] });
  const act = useAction();
  const load = () => api('/api/posts').then(setD);
  useEffect(() => {
    act.run(load);
    api('/api/settings').then(async (s) => {
      let tiktok = [], instagram = [], error = '';
      const firefox = await api('/api/firefox/accounts').then((r) => r.accounts || [], () => []);
      if (s.zernioKey) {
        await api('/api/tiktok/accounts').then((t) => { tiktok = t; }, (e) => { error = e.message; });
        await api('/api/instagram/accounts').then((ig) => { instagram = ig; }, () => {});
      }
      setAcc({ youtube: s.youtubeAccounts, tiktok, instagram, firefox, error });
    }, (e) => setAcc({ youtube: [], tiktok: [], instagram: [], error: e.message }));
    act.run(async () => { const [b, u] = await Promise.all([api('/api/banners'), api('/api/under')]); setMedia({ banners: b, seconds: u.videos.filter((x) => x.status === 'done') }); });
  }, []);
  const busy = d?.posts.some((p) => ['writing', 'posting', 'handoff'].includes(p.status)) || d?.automations.some((a) => a.run);
  useEffect(() => {
    const t = setInterval(() => load().catch(() => {}), busy ? 3000 : 20000); // scheduled posts change on their own
    return () => clearInterval(t);
  }, [busy]);
  return { d, setD, acc, media, act, load };
}

// Automations: their own page. Each finds or makes videos, cuts clips, writes everything with AI and posts on its schedule.
export function Automations({ params }) {
  const { d, setD, acc, media, act, load } = usePosts();
  const [auto, setAuto] = useState(null);
  const editId = params?.get('edit') || '';
  useEffect(() => {
    if (!editId || !d?.automations?.length) return;
    const hit = d.automations.find((x) => x.id === editId);
    if (hit) setAuto(hit);
  }, [editId, d?.automations?.length]);
  if (!d || !acc) return act.error ? <ErrorText error={act.error} /> : <p className="muted">Loading…</p>;
  return (
    <>
      <p className="muted">An automation finds long videos, cuts live streamers, or makes original AI ones, styles them, writes everything with AI and posts them on your schedule. Edit any automation whenever you like: changes are used from the next video. Its posts are on the <a href="#/autopost">Posts</a> page.</p>
      <ErrorText error={act.error} />
      {d.automations.map((a) => (auto?.id === a.id ? <Automation key={a.id} a={a} acc={acc} media={media} reload={load} close={() => setAuto(null)} /> : (
        <section key={a.id} className="panel job-head">
          <div><strong>{a.name}</strong> <span className={`pill ${a.on ? 'good' : ''}`}>{a.on ? 'On' : 'Off'}</span>
            <p className="muted">{what(a)} · {when(a)} · {[a.yt.length && `YouTube ${a.auto ? 'by itself' : 'asks you'}`, a.ext?.length && `TikTok ${a.ext.join(', ')} ${a.extAuto ? 'by itself' : 'asks you'}`, Object.keys(a.tt).length && 'TikTok through Zernio asks you'].filter(Boolean).join(' · ')}</p>
            {a.run && <p className="muted" role="status"><span className="spinner" aria-hidden="true" /> {a.run.title} ({a.run.channel}): {a.step || 'finishing'}</p>}
            {a.source === 'uploads' && a.queue?.length > 0 && <p className="muted">Next in line: {a.queue.map((q) => q.title).join(' · ')}</p>}
            <ErrorText error={a.error} />
            <Pilot a={a} reload={load} /></div>
          <div className="row">
            {a.source === 'streamers' ? (
              <a className="button secondary small" href="#/streamers">Live Streamers</a>
            ) : a.source !== 'clips' ? (
              <button className="small" disabled={!!a.run || act.loading} title="Makes the next video now" onClick={() => act.run(async () => setD(await api('/api/automations/run', { body: { id: a.id } })))}>Make clips now</button>
            ) : null}
            <button className="secondary small" disabled={act.loading} onClick={() => act.run(async () => { await api('/api/automations', { body: { ...a, on: !a.on } }); await load(); })}>{a.on ? 'Turn off' : 'Turn on'}</button>
            <button className="secondary small" onClick={() => setAuto(a)}>Edit</button>
            <button className="secondary small" disabled={act.loading} onClick={() => act.run(async () => { await api('/api/automations', { body: { ...a, id: undefined, name: `${a.name.slice(0, 52)} (copy)`, on: false } }); await load(); })}>Copy</button>
            <button className="secondary small" onClick={() => confirm(`Delete "${a.name}"?`) && act.run(async () => { await api(`/api/automations?id=${a.id}`, { method: 'DELETE' }); await load(); })}>Delete</button></div>
        </section>
      )))}
      {auto && !auto.id ? <Automation a={auto} acc={acc} media={media} reload={load} close={() => setAuto(null)} /> : <button className="secondary" onClick={() => setAuto({})}><Plus size={16} aria-hidden="true" /> New automation</button>}
    </>
  );
}

// Posts: everything written, waiting, scheduled or posted, and writing a new one from a clip or an upload.
export default function AutoPost({ params }) {
  const { d, acc, act, load } = usePosts();
  const [clips, setClips] = useState([]);
  const [clip, setClip] = useState(params.get('clip') || '');
  const [open, setOpen] = useState(null);
  useEffect(() => { api('/api/shorts').then((jobs) => setClips(jobs.flatMap((j) => j.clips.map((c, i) => ({ id: `${j.id}:${i}`, label: `${c.title} (${j.name.slice(0, 30)})`, ready: c.version }))).filter((c) => c.ready)), () => {}); }, []);

  const fromClip = () => act.run(async () => { const [job, i] = clip.split(':'); await api('/api/posts', { body: { job, clip: +i } }); setClip(''); await load(); });
  const upload = (f) => act.run(async () => {
    const res = await request(`/api/posts/upload?name=${encodeURIComponent(f.name.replace(/\.[^.]+$/, ''))}`, { method: 'POST', headers: { 'Content-Type': f.type || 'video/mp4' }, body: f });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || `Upload failed (${res.status})`);
    await load();
  });
  if (!d || !acc) return act.error ? <ErrorText error={act.error} /> : <p className="muted">Loading…</p>;
  const groups = [['Needs you', ['review', 'error']], ['Working', ['writing', 'posting', 'handoff']], ['Scheduled', ['scheduled']], ['Posted', ['posted']]];
  return (
    <>
      <p className="muted">AI listens to the video and writes the title, description, tags, TikTok caption and thumbnail. You check it, then post now or pick a time. Scheduled posts go out only while Vexel is running on this PC. <a href="#/automations">Automations →</a></p>
      <p className="muted">To post to any TikTok account for free, install the <a href="#/settings">browser extension</a> and write the account under "TikTok in my browser".</p>
      <div className="filters">
        <select aria-label="Clip" value={clip} onChange={(e) => setClip(e.target.value)}><option value="">Choose a Shorts clip…</option>{clips.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}</select>
        <button disabled={!clip || act.loading} onClick={fromClip}>Write everything with AI</button>
        <label className="button"><Plus size={16} aria-hidden="true" /> Upload a video<input className="sr-only" type="file" accept="video/*" onChange={(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) upload(f); }} /></label>
        {act.loading && <span className="muted">Working…</span>}
      </div>
      <ErrorText error={act.error} />
      {groups.map(([name, st]) => {
        const l = d.posts.filter((p) => st.includes(p.status)).sort((a, b) => (name === 'Scheduled' ? a.at - b.at : 0));
        const reviewCount = name === 'Needs you' ? l.filter((p) => p.status === 'review').length : 0;
        const errCount = name === 'Needs you' ? l.filter((p) => p.status === 'error').length : 0;
        return l.length > 0 && (
          <section key={name}>
            <div className="row wrap" style={{ alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <h2>{name} ({l.length})</h2>
              {name === 'Needs you' && (
                <div className="row wrap" style={{ gap: 6 }}>
                  {reviewCount > 0 && (
                    <button type="button" className="small" disabled={act.loading} onClick={() => confirm(`Approve and schedule all ${reviewCount} waiting posts onto their upcoming time slots?`) && act.run(async () => { await api('/api/posts/bulk', { body: { action: 'approve_schedule' } }); await load(); })}>
                      ✅ Approve &amp; Schedule All ({reviewCount})
                    </button>
                  )}
                  {reviewCount > 0 && (
                    <button type="button" className="secondary small" disabled={act.loading} onClick={() => confirm(`Delete all ${reviewCount} waiting review posts?`) && act.run(async () => { await api('/api/posts/bulk', { body: { action: 'delete_review' } }); await load(); })}>
                      Delete All Waiting
                    </button>
                  )}
                  {errCount > 0 && (
                    <button type="button" className="secondary small" disabled={act.loading} onClick={() => confirm(`Delete all ${errCount} failed error posts?`) && act.run(async () => { await api('/api/posts/bulk', { body: { action: 'delete_errors' } }); await load(); })}>
                      Clear Errors ({errCount})
                    </button>
                  )}
                </div>
              )}
            </div>
            {l.map((p) => <Post key={p.id} p={p} acc={acc} reload={load} open={open === p.id} setOpen={setOpen} />)}
          </section>
        );
      })}
      {!d.posts.length && <p className="muted">No posts yet. Write one above, or let an <a href="#/automations">automation</a> make them.</p>}
    </>
  );
}
