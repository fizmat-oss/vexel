import { useEffect, useRef, useState } from 'react';
import { Send, Sun, Flame, Trash2, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { api } from '../api.js';
import { ErrorText, useAction } from '../ui.jsx';

const LANGS = [['', 'Any language'], ['en', 'English'], ['ru', 'Russian'], ['es', 'Spanish'], ['hy', 'Armenian'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese']];

const ROLE = { chief: 'Leads the team, the daily meeting and the Sunday report', research: 'Finds the hottest topics every morning and videos taking off', health: 'Fixes failed posts and tells you about problems', judge: 'Scores every video before it goes out and holds the weak ones for you', critic: 'Reviews the code every week (from Claude Code) and reports what is wrong', channel: 'Runs one TikTok account with your banner' };
const time = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
const plain = (s) => String(s || '').replace(/^@/, '').toLowerCase();

function BotKey({ a, onSaved }) {
  const [token, setToken] = useState('');
  const act = useAction();
  if (a.bot) return <span className="muted">Telegram bot: @{a.botName}</span>;
  return (
    <form className="row" onSubmit={(e) => { e.preventDefault(); act.run(async () => { onSaved(await api('/api/agents/bot', { body: { id: a.id, token } })); setToken(''); }); }}>
      <input aria-label={`Bot token for ${a.name}`} placeholder="Bot token from @BotFather" value={token} onChange={(e) => setToken(e.target.value)} />
      <button type="submit" className="secondary small" disabled={act.loading || !token}>Save</button>
      <ErrorText error={act.error} />
    </form>
  );
}

function ChannelParamsEditor({ a, banners, presets, ytAccounts, igAccounts, onSaved, onClose }) {
  const source = a.source || a.mode || 'outlier';
  const [f, setF] = useState({
    name: a.name || '',
    email: a.email || '',
    times: (a.times && a.times.length ? a.times : ['12:00', '18:00', '21:00']).join(', '),
    asap: !!a.asap,
    minScore: a.minScore ?? 60,
    max: a.max ?? 3,
    dailyCap: a.dailyCap ?? 6,
    bufferLimit: a.bufferLimit ?? 9,
    autoApproveScore: a.autoApproveScore ?? 0,
    jitterMinutes: a.jitterMinutes ?? 0,
    warmupRamp: !!a.warmupRamp,
    vodFallback: !!a.vodFallback,
    minLen: a.minLen ?? 20,
    maxLen: a.maxLen ?? 60,
    banner: a.banner || '',
    uqPreset: a.uqPreset || '',
    language: a.language || '',
    prompt: a.prompt || '',
    autoOn: a.autoOn !== false,
    extAuto: a.extAuto !== false,
    yt: a.yt || [],
    ig: a.ig || [],
    autoPostOthers: !!a.autoPostOthers,
    niche: (a.nicheList || []).join(', ') || (source !== 'streamers' && source !== 'uploads' ? a.niche || '' : ''),
    channels: (a.channels || []).join(', '),
    streamers: (a.streamers || []).join(', '),
  });
  const act = useAction();
  const set = (k) => (e) => setF((old) => ({ ...old, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const toggleIn = (k, id) => setF((old) => ({ ...old, [k]: old[k].includes(id) ? old[k].filter((x) => x !== id) : [...old[k], id] }));
  return (
    <form className="panel form" style={{ marginTop: 8, background: 'rgba(255,255,255,0.02)', display: 'grid', gap: 12 }} onSubmit={(e) => {
      e.preventDefault();
      act.run(async () => {
        const next = await api('/api/agents/settings', { body: { id: a.id, ...f } });
        onSaved(next);
        onClose();
      });
    }}>
      <div className="row wrap" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
        <strong>Parameters for {a.name}</strong>
        {a.autoId && <a className="button secondary small" href={`#/automations?edit=${encodeURIComponent(a.autoId)}`}>Full Automation Editor →</a>}
      </div>

      <fieldset><legend>Channel &amp; Source</legend>
        <div className="row wrap" style={{ gap: 10 }}>
          <label style={{ flex: '1 1 160px' }}>Channel name<input value={f.name} onChange={set('name')} maxLength={40} required /></label>
          <label style={{ flex: '1 1 200px' }}>Email<input type="email" value={f.email} onChange={set('email')} placeholder="channel@gmail.com" /></label>
        </div>
        {source === 'streamers' ? (
          <label>Live streamers (comma-separated, e.g. <code>twitch:ramzes</code>)<input value={f.streamers} onChange={set('streamers')} placeholder="twitch:ramzes, kick:adinross" required /></label>
        ) : ['uploads', 'channels'].includes(source) ? (
          <label>YouTube channels (comma-separated)<input value={f.channels} onChange={set('channels')} placeholder="@veritasium, @3blue1brown" required /></label>
        ) : (
          <label>Niche / topics (comma-separated)<input value={f.niche} onChange={set('niche')} placeholder="space facts, dark history" required /></label>
        )}
      </fieldset>

      <fieldset><legend>Schedule, Anti-Spam &amp; Hands-Free Approval</legend>
        <div className="row wrap" style={{ gap: 10 }}>
          <label style={{ flex: '2 1 200px' }}>Posting times (24h, comma-separated)<input value={f.times} onChange={set('times')} placeholder="10:00, 12:30, 15:00, 17:30, 20:00, 22:30" disabled={f.asap && ['uploads', 'streamers'].includes(source)} /></label>
          <label style={{ flex: '1 1 130px' }}>Jitter (± min)<input type="number" min="0" max="30" value={f.jitterMinutes} onChange={set('jitterMinutes')} title="Randomizes posting times naturally by ±N minutes so TikTok doesn't see robotic exact-minute posts" /></label>
          <label style={{ flex: '1 1 155px' }}>Auto-approve ≥ score<input type="number" min="0" max="100" value={f.autoApproveScore} onChange={set('autoApproveScore')} title="0 = always ask in Telegram; e.g. 75 = post clean clips scoring 75+ hands-free without asking" /></label>
        </div>
        <div className="row wrap" style={{ gap: 16 }}>
          <label className="check"><input type="checkbox" checked={f.warmupRamp} onChange={set('warmupRamp')} /> 7-day new-account warm-up ramp (2/day → 4/day → full)</label>
          {['uploads', 'streamers'].includes(source) && (
            <label className="check"><input type="checkbox" checked={f.asap} onChange={set('asap')} /> Post as soon as ready</label>
          )}
        </div>
      </fieldset>

      {source === 'streamers' && (
        <fieldset><legend>Smart Streamer Buffer &amp; Offline Fallback</legend>
          <div className="row wrap" style={{ gap: 10 }}>
            <label style={{ flex: '1 1 140px' }}>Daily clips to cut<input type="number" min="0" max="30" value={f.dailyCap} onChange={set('dailyCap')} /></label>
            <label style={{ flex: '1 1 150px' }}>Smart buffer (max waiting)<input type="number" min="0" max="50" value={f.bufferLimit} onChange={set('bufferLimit')} /></label>
          </div>
          <label className="check"><input type="checkbox" checked={f.vodFallback} onChange={set('vodFallback')} /> Offline VOD fallback (clip 1 recent VOD if streamer is offline and buffer hits 0)</label>
        </fieldset>
      )}

      <fieldset><legend>Clip Quality &amp; Style</legend>
        <div className="row wrap" style={{ gap: 10 }}>
          <label style={{ flex: '0 1 105px' }}>Min score<input type="number" min="0" max="100" value={f.minScore} onChange={set('minScore')} /></label>
          <label style={{ flex: '0 1 105px' }}>{source === 'streamers' ? 'Clips/seg' : 'Max clips'}<input type="number" min="1" max="10" value={f.max} onChange={set('max')} /></label>
          <label style={{ flex: '0 1 90px' }}>Min (s)<input type="number" min="5" max="1195" value={f.minLen} onChange={set('minLen')} /></label>
          <label style={{ flex: '0 1 90px' }}>Max (s)<input type="number" min="10" max="1200" value={f.maxLen} onChange={set('maxLen')} /></label>
          <label style={{ flex: '1 1 140px' }}>Banner<select value={f.banner} onChange={set('banner')}><option value="">No banner</option>{banners.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
          <label style={{ flex: '1 1 140px' }}>Uniqualize preset<select value={f.uqPreset} onChange={set('uqPreset')}><option value="">Default style</option>{presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label style={{ flex: '1 1 120px' }}>Language<select value={f.language} onChange={set('language')}>{LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        </div>
        <label>Clip instructions / AI prompt<input value={f.prompt} onChange={set('prompt')} maxLength={300} placeholder="Optional instructions for choosing & writing clips" /></label>
      </fieldset>

      <fieldset><legend>Publishing &amp; Cross-Posting</legend>
        <div className="row wrap" style={{ gap: 16 }}>
          <label className="check"><input type="checkbox" checked={f.autoOn} onChange={set('autoOn')} /> Automation active</label>
          <label className="check"><input type="checkbox" checked={f.extAuto} onChange={set('extAuto')} /> Auto-post in Firefox (TikTok)</label>
        </div>
        {(ytAccounts.length > 0 || igAccounts.length > 0) && (
          <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
            <span className="muted" style={{ fontSize: 12 }}>Also cross-post the same clips to:</span>
            <div className="row wrap" style={{ gap: 12 }}>
              {ytAccounts.map((c) => <label key={c.id} className="check"><input type="checkbox" checked={f.yt.includes(c.id)} onChange={() => toggleIn('yt', c.id)} /> YouTube ({c.title})</label>)}
              {igAccounts.map((c) => <label key={c.id} className="check"><input type="checkbox" checked={f.ig.includes(c.id)} onChange={() => toggleIn('ig', c.id)} /> Instagram (@{c.username.replace(/^@/, '')})</label>)}
            </div>
            {(f.yt.length > 0 || f.ig.length > 0) && (
              <label className="check"><input type="checkbox" checked={f.autoPostOthers} onChange={set('autoPostOthers')} /> Auto-post to YouTube / Instagram without asking</label>
            )}
          </div>
        )}
      </fieldset>

      <ErrorText error={act.error} />
      <div className="row">
        <button type="submit" className="small" disabled={act.loading}>{act.loading ? 'Saving…' : 'Save parameters'}</button>
        <button type="button" className="secondary small" onClick={onClose}>Cancel</button>
      </div>
    </form>
  );
}

// The AI agents: who is on the team, the Telegram group, a new channel agent, and the team's talk.
export default function Agents() {
  const [d, setD] = useState(null);
  const [banners, setBanners] = useState([]);
  const [presets, setPresets] = useState([]);
  const [ytAccounts, setYtAccounts] = useState([]);
  const [igAccounts, setIgAccounts] = useState([]);
  const [profiles, setProfiles] = useState([]);
  const [ffAccounts, setFfAccounts] = useState([]);
  const [seenExt, setSeenExt] = useState([]);
  const [editParamsId, setEditParamsId] = useState('');
  const [form, setForm] = useState({ banner: '', account: '', profile: '', brief: '', freedom: 'do' });
  const [clone, setClone] = useState(null); // { from, niche, account, profile }: copying a channel
  const [msg, setMsg] = useState({ to: 'chief', text: '' });
  const [reddit, setReddit] = useState({ id: '', secret: '' });
  const [sc, setSc] = useState(null); // the Scout's TikTok reading
  const act = useAction(), talk = useAction();
  const end = useRef(null);
  const load = () => {
    api('/api/agents').then(setD, () => {});
    api('/api/firefox/accounts').then((r) => setFfAccounts(r.accounts || []), () => {});
    api('/api/control').then((c) => setSeenExt(c.seen || []), () => {});
  };
  useEffect(() => {
    load();
    api('/api/scout').then(setSc, () => {});
    api('/api/banners').then((l) => { setBanners(l); setForm((f) => ({ ...f, banner: f.banner || l[0]?.id || '' })); }, () => {});
    api('/api/uq').then((u) => setPresets(u.presets || []), () => {});
    api('/api/settings').then((s) => {
      setYtAccounts((s.youtubeAccounts || []).filter((x) => x.hasOauth));
      if (s.zernioKey) api('/api/instagram/accounts').then((ig) => setIgAccounts(Array.isArray(ig) ? ig : []), () => {});
    }, () => {});
    api('/api/chrome').then((c) => setProfiles((c.profiles || []).filter((p) => p.clipnaut)), () => {});
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => { const box = end.current?.parentElement; if (box) box.scrollTop = box.scrollHeight; }, [d?.talk.length]); // the newest message, without moving the page
  if (!d) return <p className="muted">Loading…</p>;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const edit = (id, patch) => act.run(async () => setD(await api('/api/agents/edit', { body: { id, ...patch } })));
  const asks = new Set(d.asks.map((q) => q.id));
  const chief = d.agents.find((a) => a.id === 'chief'); // its name in /join: with several bots in a group, Telegram only hands a bot the commands named for it
  const ffSet = new Set(ffAccounts.map(plain));
  const seenMap = new Map(seenExt.map((x) => [plain(x.account), x]));

  return (
    <>
      <p className="muted">Your AI team. Each agent works by itself, talks with the others in your Telegram group, and asks you only when it needs you. Every change it makes is tested on the next videos and goes back if views drop.</p>

      <section className="panel form">
        <h2>Your team in Telegram</h2>
        {d.team.chat ? <p>✅ Connected to your Telegram group. Write there, or here below.</p> : (
          <ol className="steps">
            <li>In Telegram, open <strong>@BotFather</strong>, send <code>/newbot</code> and make one bot for each agent below (for example "My Chief", username <code>my_chief_bot</code>). Paste each bot's token next to its agent.</li>
            <li>Make a new Telegram group, add all the bots, then make the <strong>Chief</strong> bot an admin (group settings → Administrators), so it can read your messages.</li>
            <li>In the group, send: <code>/join{chief.bot ? `@${chief.botName}` : ''} {d.team.code}</code></li>
          </ol>
        )}
        {!chief.bot && <p className="notice">Start with the Chief's bot: it reads the group for the whole team. Agents without their own bot speak through the Chief.</p>}
        {d.team.chat && (
          <div className="row wrap" style={{ marginTop: 8 }}>
            <button type="button" className="small" disabled={act.loading} onClick={() => act.run(async () => {
              const r = await api('/api/brand/sync-telegram', { body: { announce: false } });
              const okBots = (r.bots || []).filter((b) => b.nameOk).length;
              alert(`Synced Vexel brand to Telegram: ${okBots}/${(r.bots || []).length} bots renamed${r.group?.titleOk ? ', group renamed to "Vexel HQ"' : ''}${r.group?.photoOk ? ', group logo updated' : ''}.`);
            })}>Sync Vexel Brand to Telegram Bots & Group</button>
            <button type="button" className="secondary small" disabled={act.loading} onClick={() => act.run(async () => setD(await api('/api/agents/leave', { body: {} })))}>Disconnect the group</button>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>Agents</h2>
        <ul className="list">
          {d.agents.map((a) => {
            const k = plain(a.account);
            const live = k && seenMap.get(k);
            const signedInFirefox = a.kind === 'channel' && a.browser !== 'chrome' && (ffSet.has(k) || live?.browser === 'firefox');
            const signedInChrome = a.kind === 'channel' && a.browser === 'chrome' && live && live.browser !== 'firefox';
            return (
            <li key={a.id} className="form">
              <div>
                <div className="row wrap" style={{ alignItems: 'center', gap: 8 }}>
                  <strong>{a.icon} {a.name}</strong>
                  {a.kind === 'channel' && (signedInFirefox ? (
                    <span className="chip plain" style={{ color: '#22c55e', borderColor: 'rgba(34,197,94,0.45)', background: 'rgba(34,197,94,0.1)' }}>✅ Signed in (Firefox)</span>
                  ) : signedInChrome ? (
                    <span className="chip plain" style={{ color: '#22c55e', borderColor: 'rgba(34,197,94,0.45)', background: 'rgba(34,197,94,0.1)' }}>✅ Connected (Chrome)</span>
                  ) : a.browser !== 'chrome' ? (
                    <span className="chip plain" style={{ color: '#f59e0b', borderColor: 'rgba(245,158,11,0.45)', background: 'rgba(245,158,11,0.1)' }}>⏳ Waiting for Firefox sign-in</span>
                  ) : null)}
                </div>
                <span className="muted">{a.kind === 'channel' ? `${a.account}${a.browser ? ` (${a.browser})` : ''}${a.email ? ` · ${a.email}` : ''}${a.niche ? ` · ${a.niche}` : ''}${a.automation ? ` · automation "${a.automation}"` : ''}${a.goal ? ` · goal ${a.goal.toLocaleString()} views a week` : ''}` : ROLE[a.kind]}</span>
                {a.kind === 'channel' && (
                  <div className="muted" style={{ fontSize: 12, marginTop: 2 }}>
                    {a.autoId ? (
                      <>
                        Schedule: <strong>{a.asap ? 'As soon as ready' : (a.times?.length ? a.times.join(', ') : 'No times set')}</strong>
                        {a.jitterMinutes ? ` (±${a.jitterMinutes}m)` : ''}
                        {a.warmupRamp ? ' · Warm-up ramp' : ''}
                        {' · '}Min score {a.minScore ?? 60}
                        {a.autoApproveScore > 0 ? ` · Auto-approve ≥${a.autoApproveScore}` : ''}
                        {' · '}{a.minLen ?? 20}–{a.maxLen ?? 60}s
                        {a.uqPreset ? ` · Preset ${a.uqPreset}` : ''}
                        {a.budget ? ` · Buffer ${a.budget.queued}/${a.budget.bufferLimit || '∞'} waiting · Today ${a.budget.madeToday}/${a.budget.dailyCap || '∞'} cut` : ''}
                        {a.vodFallback ? ' · VOD fallback' : ''}
                        {a.yt?.length ? ` · +${a.yt.length} YT` : ''}
                        {a.ig?.length ? ` · +${a.ig.length} IG` : ''}
                        {' · '}Automation {a.autoOn === false ? 'Off' : 'On'}
                      </>
                    ) : (
                      <span>No automation linked yet — click <strong>Edit parameters</strong> to set posting times &amp; rules.</span>
                    )}
                  </div>
                )}
              </div>
              {a.kind === 'channel' && a.status !== 'working' && <p className={a.status === 'stuck' ? 'error' : 'muted'}>{a.status === 'stuck' ? `Stuck: ${a.error}` : `Now: ${a.status}…`}</p>}
              <div className="row wrap">
                <label className="check"><input type="checkbox" checked={a.on} disabled={act.loading} onChange={(e) => edit(a.id, { on: e.target.checked })} /> Working</label>
                <select aria-label={`Freedom of ${a.name}`} value={a.freedom} disabled={act.loading} onChange={(e) => edit(a.id, { freedom: e.target.value })}>
                  <option value="do">Its own ideas: does them and tells me</option>
                  <option value="ask">Its own ideas: asks me first</option>
                </select>
                {a.status === 'stuck' && <button type="button" className="secondary small" disabled={act.loading} onClick={() => act.run(async () => setD(await api('/api/agents/retry', { body: { id: a.id } })))}><RotateCcw size={14} aria-hidden="true" /> Try again</button>}
                {a.kind === 'channel' && (
                  <button type="button" className="secondary small" onClick={() => setEditParamsId(editParamsId === a.id ? '' : a.id)}>
                    <SlidersHorizontal size={14} aria-hidden="true" /> {editParamsId === a.id ? 'Close parameters' : 'Edit parameters'}
                  </button>
                )}
                {a.kind === 'channel' && a.autoId && <a className="button secondary small" href={`#/automations?edit=${encodeURIComponent(a.autoId)}`}>Automation</a>}
                {a.kind === 'channel' && a.browser !== 'chrome' && <button type="button" className="secondary small" disabled={act.loading} onClick={() => act.run(async () => { const r = await api('/api/firefox/open-signup', { body: { label: a.name, email: a.email || '', account: a.account || '', agentId: a.id } }); alert(`Opened Firefox container "${r.container || a.name}".${signedInFirefox ? '' : ' Just sign in to TikTok there and Vexel links it automatically.'}`); })}>{signedInFirefox ? 'Open in Firefox' : 'Open Firefox Sign-in'}</button>}
                {a.kind === 'channel' && a.automation && a.source !== 'streamers' && <button type="button" className="secondary small" onClick={() => setClone({ from: a.id, name: a.name, niche: '', account: '', profile: '' })}>Make one like this</button>}
                {a.kind === 'channel' && <button type="button" className="secondary small" disabled={act.loading} onClick={() => confirm(`Take the agent away from ${a.name}? Its automation and videos stay; it becomes a plain automation again.`) && act.run(async () => setD(await api(`/api/agents?id=${a.id}`, { method: 'DELETE' })))}><Trash2 size={14} aria-hidden="true" /> Remove</button>}
              </div>
              {editParamsId === a.id && (
                <ChannelParamsEditor a={a} banners={banners} presets={presets} ytAccounts={ytAccounts} igAccounts={igAccounts} onSaved={setD} onClose={() => setEditParamsId('')} />
              )}
              <BotKey a={a} onSaved={setD} />
            </li>
            );
          })}
        </ul>
        <ErrorText error={act.error} />
      </section>

      {clone && (
        <section className="panel form" aria-label={`Make a channel like ${clone.name}`}>
          <h2>A channel like {clone.name}</h2>
          <p className="muted">Same posting times, clip length, captions, effects and banner, in a new niche on another TikTok account. Its agent starts at once.</p>
          <form className="form" onSubmit={(e) => { e.preventDefault(); act.run(async () => { setD(await api('/api/agents/clone', { body: clone })); setClone(null); }); }}>
            <label>New niche<input value={clone.niche} onChange={(e) => setClone({ ...clone, niche: e.target.value })} placeholder="football" maxLength={40} required /></label>
            <label>TikTok account<input value={clone.account} onChange={(e) => setClone({ ...clone, account: e.target.value })} placeholder="@newchannel" maxLength={30} required /></label>
            <label>Chrome profile signed in to it<select value={clone.profile} onChange={(e) => setClone({ ...clone, profile: e.target.value })} required>
              <option value="">Choose…</option>
              {profiles.map((p) => <option key={p.dir} value={p.dir}>{p.name}{p.account ? ` (${p.account})` : ''}</option>)}
            </select></label>
            <div className="row">
              <button type="submit" disabled={act.loading || !clone.niche || !clone.account || !clone.profile}>Make the channel</button>
              <button type="button" className="secondary" onClick={() => setClone(null)}>Cancel</button>
            </div>
          </form>
        </section>
      )}

      <section className="panel form">
        <div className="row wrap" style={{ alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <h2 style={{ margin: 0 }}>New channel agent</h2>
          <a className="button small" href="#/launch">🚀 Open Launch Channel Wizard (Firefox · Streamers · Photo · Bot)</a>
        </div>
        <p className="muted">Use the <a href="#/launch">Launch Channel</a> wizard to open a fresh Firefox container for signup, pick your exact name, bio, photo, niche or live streamers, and connect a Telegram bot in one shot. Or use the quick Chrome AI-niche creator below:</p>
        <p className="muted">Agents can't solve TikTok's signup captcha or email code for you: finish signup in Firefox/Chrome first, then Vexel handles everything else.</p>
        {!banners.length ? <p className="notice">Add your banner on the <a href="#/banners">Banners</a> page first.</p> : (
          <form className="form" onSubmit={(e) => { e.preventDefault(); act.run(async () => { setD(await api('/api/agents/channel', { body: form })); setForm({ ...form, account: '', brief: '' }); }); }}>
            <label>Banner<select value={form.banner} onChange={set('banner')}>{banners.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
            <label>TikTok account<input placeholder="@new_account" value={form.account} onChange={set('account')} /></label>
            <label>Chrome profile signed in to it<select value={form.profile} onChange={set('profile')}>
              <option value="">Choose…</option>
              {profiles.map((p) => <option key={p.dir} value={p.dir}>{p.name}{p.account ? ` (${p.account})` : ''}</option>)}
            </select></label>
            {!profiles.length && <p className="muted">No Chrome profile has the Vexel extension yet.</p>}
            <label>What it is about (optional)<textarea rows="2" placeholder="e.g. a streamer who plays GTA; or: any niche that grows fast" value={form.brief} onChange={set('brief')} /></label>
            <label>Its own ideas<select value={form.freedom} onChange={set('freedom')}><option value="do">Does them and tells me</option><option value="ask">Asks me first</option></select></label>
            <div className="row"><button type="submit" disabled={act.loading || !form.account || !form.profile || !form.banner}>Create the agent</button></div>
          </form>
        )}
      </section>

      <section className="panel">
        <h2>Team talk</h2>
        <div className="row">
          <button type="button" className="secondary small" disabled={talk.loading} onClick={() => talk.run(async () => setD(await api('/api/agents/meeting', { body: {} })))}><Sun size={14} aria-hidden="true" /> Hold the meeting now</button>
          <button type="button" className="secondary small" disabled={talk.loading} onClick={() => talk.run(async () => setD(await api('/api/agents/research', { body: {} })))}><Flame size={14} aria-hidden="true" /> Find hot topics now</button>
        </div>
        <div className="chat-log" aria-live="polite" style={{ maxHeight: 520, overflowY: 'auto', minHeight: 120 }}>
          {!d.talk.length && <p className="muted">Nothing yet. The meeting is every morning from 10:00, the hot topics from 9:00.</p>}
          {d.talk.map((m, i) => (
            <div key={i} className={`bubble ${m.from === 'you' ? 'user' : 'assistant'}`}>
              <span className="muted">{m.icon} {m.name}{m.to ? ` → ${d.agents.find((a) => a.id === m.to)?.name || ''}` : ''} · {time(m.at)}</span>{'\n'}{m.text}
              {m.ask && asks.has(m.ask) && (
                <div className="row">
                  <button type="button" className="small" disabled={talk.loading} onClick={() => talk.run(async () => setD(await api('/api/agents/answer', { body: { id: m.ask, yes: true } })))}>Yes</button>
                  <button type="button" className="secondary small" disabled={talk.loading} onClick={() => talk.run(async () => setD(await api('/api/agents/answer', { body: { id: m.ask, yes: false } })))}>No</button>
                </div>
              )}
            </div>
          ))}
          <div ref={end} />
        </div>
        <form className="composer" onSubmit={(e) => { e.preventDefault(); const t = msg.text; setMsg({ ...msg, text: '' }); talk.run(async () => setD(await api('/api/agents/say', { body: { to: msg.to, text: t } }))); }}>
          <textarea rows="2" aria-label="Message" placeholder="Write to an agent, e.g. post more in the evening" value={msg.text} onChange={(e) => setMsg({ ...msg, text: e.target.value })} />
          <div className="composer-bar">
            <select aria-label="To" value={msg.to} onChange={(e) => setMsg({ ...msg, to: e.target.value })}>{d.agents.map((a) => <option key={a.id} value={a.id}>To {a.icon} {a.name}</option>)}</select>
            <button type="submit" className="small" disabled={talk.loading || !msg.text.trim()}><Send size={14} aria-hidden="true" /> {talk.loading ? 'Thinking…' : 'Send'}</button>
          </div>
        </form>
        <ErrorText error={talk.error} />
      </section>

      <section className="panel">
        <h2>Playbook</h2>
        <p className="muted">What works, written down so every agent learns it.</p>
        {d.playbook.length ? <ul>{d.playbook.map((p) => <li key={p.text}>{p.text} <span className="muted">({p.by})</span></li>)}</ul> : <p className="muted">Empty for now.</p>}
      </section>

      {sc && (
        <section className="panel form">
          <h2>TikTok for the Scout</h2>
          {sc.enabled === false ? (
            <p className="muted">Scout is switched off above — TikTok scouting is stopped and will not open browsers or send Telegram messages.</p>
          ) : (
            <>
              <p className="muted">The Scout's own TikTok account (not one you post on) is opened in its Chrome every 8 hours. It scrolls the For You feed, opens the comments of 12 videos and only reads: it never likes, follows or writes. Then it tells the channel agents what is trending, and asks you on Telegram about words it does not know.</p>
              <div className="row">
                <select aria-label="The Scout's TikTok account" value={sc.account} onChange={(e) => act.run(async () => setSc(await api('/api/scout/account', { body: { account: e.target.value } })))}>
                  <option value="">No account chosen</option>
                  {sc.accounts.map((a) => <option key={a} value={a}>{a}</option>)}
                </select>
                <button type="button" className="secondary small" disabled={act.loading || !sc.account || sc.running} onClick={() => act.run(async () => setSc(await api('/api/scout/run', { body: {} })))}>{sc.running ? 'Reading now…' : 'Read TikTok now'}</button>
              </div>
              {!sc.accounts.length && <p className="muted">No TikTok account has the Vexel extension set up yet. Add it in a Chrome profile first (see <a href="#/launch">Launch Channel</a>).</p>}
              {sc.last > 0 && <p className="muted">Last read: {time(sc.last)} · {sc.videos} videos kept · {Object.keys(sc.glossary).length} words learned</p>}
              {sc.topics.length > 0 && <ul className="next-posts">{sc.topics.map((t) => <li key={t.name}><strong>{t.name}</strong>: {t.why} <span className="muted">{t.hashtags.map((h) => `#${h}`).join(' ')}{t.niches.length ? ` · niches: ${t.niches.join(', ')}` : ''}</span></li>)}</ul>}
              <ErrorText error={act.error} />
            </>
          )}
        </section>
      )}

      <section className="panel form">
        <h2>Reddit for the Scout (optional)</h2>
        {d.team.reddit ? <p>✅ Reddit is connected.</p> : <p className="muted">Reddit doesn't let programs read it without a key. Make a free app at <a href="https://www.reddit.com/prefs/apps" target="_blank" rel="noreferrer">reddit.com/prefs/apps</a> (type "script"), then paste its id and secret. Without it, the Scout uses Google Trends, YouTube, Wikipedia and the news.</p>}
        <form className="row" onSubmit={(e) => { e.preventDefault(); act.run(async () => { setD(await api('/api/agents/reddit', { body: reddit })); setReddit({ id: '', secret: '' }); }); }}>
          <input aria-label="Reddit app id" placeholder="App id" value={reddit.id} onChange={(e) => setReddit({ ...reddit, id: e.target.value })} />
          <input aria-label="Reddit app secret" placeholder="Secret" type="password" value={reddit.secret} onChange={(e) => setReddit({ ...reddit, secret: e.target.value })} />
          <button type="submit" className="secondary small" disabled={act.loading || !reddit.id || !reddit.secret}>Save</button>
        </form>
      </section>
    </>
  );
}
