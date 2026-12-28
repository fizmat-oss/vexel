import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { CopyButton, ErrorText, useAction } from '../ui.jsx';
import { AI_PROVIDERS, NIM_URL, aiName, isLocalAi } from '../../shared/aiProviders.js';

const PLAIN = ['aiProvider', 'openaiBaseUrl', 'openaiModel', 'myChannel', 'cloudflareAccount', 'blockedWords', 'skipProfanityYouTube', 'censorProfanitySubs', 'skipAdult18', 'ytdlpCookies', 'autoClean', 'autoCleanDays']; // shown in full; '' clears them

const Help = ({ text, link }) => <span className="muted">{text} {link && <a href={link} target="_blank" rel="noreferrer">Get one →</a>}</span>;

// The Telegram bot token, right where Telegram is explained (it is also in the keys below).
function TelegramBox({ act, done }) {
  const [token, setToken] = useState('');
  const ok = /^\d{5,}:[\w-]{30,}$/.test(token.trim());
  return (
    <div className="notice">
      <p><strong>Get the phone link, posts, problems and the morning dispatch in Telegram:</strong></p>
      <ol className="steps">
        <li>In Telegram, open <a href="https://t.me/BotFather" target="_blank" rel="noreferrer">@BotFather</a> and send <code>/newbot</code>.</li>
        <li>Give your bot any name, then a username ending in <code>bot</code> (for example <code>my_vexel_bot</code>).</li>
        <li>BotFather answers with a token like <code>123456789:AAH…</code>. Copy it and paste it here:</li>
      </ol>
      <div className="row">
        <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="123456789:AAH…" aria-label="Telegram bot token" autoComplete="off" />
        <button type="button" className="small" disabled={act.loading || !ok} onClick={() => act.run(async () => { await api('/api/settings', { body: { telegramToken: token.trim() } }); setToken(''); await done(); })}>Save</button>
      </div>
      {token && !ok && <p className="muted">That does not look like a bot token yet: numbers, a colon, then letters.</p>}
      <p className="muted">Then send your new bot the code that appears in Settings → Phone once the token is saved: Vexel answers, and the connection is done.</p>
    </div>
  );
}

// Open Vexel from a phone, and the Telegram bot.
function Phone() {
  const [r, setR] = useState(null);
  const [told, setTold] = useState('');
  const act = useAction();
  const load = () => api('/api/remote').then(setR);
  useEffect(() => { load().catch(() => {}); const t = setInterval(() => load().catch(() => {}), 5000); return () => clearInterval(t); }, []);
  if (!r) return null;
  const go = (path, body = {}, done = '') => act.run(async () => { setR(await api(path, { body })); setTold(done); });
  return (
    <section className="panel form">
      <h2>Phone</h2>
      {!r.hosted && <label className="check"><input type="checkbox" disabled={act.loading} checked={r.on} onChange={(e) => go('/api/remote', { on: e.target.checked })} /> Open Vexel from my phone, anywhere</label>}
      <p className="muted">{r.hosted ? 'This is your private link, also for your phone.' : 'Vexel stays on this PC; a secure link reaches it through the internet.'} The link holds a secret key: whoever has it can use Vexel, so keep it to yourself.{!r.hosted && ' This PC and Vexel must stay on.'}</p>
      {r.on && !r.link && <p className="muted" role="status"><span className="spinner" aria-hidden="true" /> Getting a link…</p>}
      {r.link && (
        <>
          <div className="row"><input readOnly value={r.link} aria-label="Phone link" onFocus={(e) => e.target.select()} /><CopyButton text={r.link} /></div>
          <div className="row">
            <button type="button" className="secondary small" disabled={act.loading} onClick={() => confirm('Make a new key? Links you shared before stop working, also on your phone.') && go('/api/remote/new-key', {}, 'New key made. Open the new link on your phone.')}>New key</button>
          </div>
          {r.fixed ? <p className="muted">✅ This address stays the same, so the phone app below keeps working.</p> : r.register && (
            <div className="notice warn">
              <p>The address changes each time the connection restarts. To keep it the same: open <a href={r.register} target="_blank" rel="noreferrer">this Serveo page</a> once, sign in with GitHub or Google, then press the button below.</p>
              <button type="button" className="secondary small" disabled={act.loading} onClick={() => go('/api/remote/reconnect', {}, 'Connecting again… the new address appears in a few seconds.')}>I signed in: connect again</button>
            </div>
          )}
          <details>
            <summary>Put Vexel on your phone's home screen</summary>
            <ol className="steps">
              <li>Open the link on your phone.</li>
              <li><strong>Android (Chrome):</strong> menu ⋮ → <strong>Add to Home screen</strong> (or <strong>Install app</strong>). <strong>iPhone (Safari):</strong> Share → <strong>Add to Home Screen</strong>.</li>
              <li>Open it from the new icon. On iPhone it asks once for the link: paste it.</li>
            </ol>
          </details>
        </>
      )}
      {!r.telegram ? <TelegramBox act={act} done={load} /> : <p className="muted">{r.waiting ? <>Telegram: send this code to your bot to connect it: <strong>{r.code}</strong> (only the chat that sends it gets your messages and the phone link).</> : 'Telegram is connected.'}</p>}
      {r.chat && (
        <div className="row">
          <button type="button" className="secondary small" disabled={act.loading} onClick={() => act.run(async () => { await api('/api/remote/test', { body: {} }); setTold('Sent. Look in Telegram.'); })}>Send a summary now</button>
          <button type="button" className="secondary small" disabled={act.loading} onClick={() => confirm('Disconnect this Telegram chat? To connect again, send the new code shown here to the bot.') && go('/api/remote/forget')}>Disconnect chat</button>
        </div>
      )}
      <span className="muted" role="status">{told}</span>
      <ErrorText error={act.error} />
    </section>
  );
}

function Pc({ saved, reload }) {
  const [auto, setAuto] = useState(null);
  const [told, setTold] = useState('');
  const act = useAction();
  useEffect(() => { api('/api/control').then((d) => setAuto(d.autostart), () => {}); }, []);
  const flip = (k, on) => act.run(async () => { await api('/api/settings', { body: { [k]: on ? 'on' : 'off' } }); await reload(); });
  const setVal = (k, val) => act.run(async () => { await api('/api/settings', { body: { [k]: val } }); await reload(); setTold('Saved.'); });
  return (
    <section className="panel form">
      <h2>This PC, Downloads &amp; Disk Hygiene</h2>
      {!saved.hosted && <>
      <label className="check"><input type="checkbox" disabled={act.loading} checked={saved.keepAwake === 'on'} onChange={(e) => flip('keepAwake', e.target.checked)} /> Keep the computer awake while Vexel runs <span className="muted">(the screen may still turn off)</span></label>
      <label className="check"><input type="checkbox" disabled={act.loading || auto === null} checked={!!auto} onChange={(e) => { const on = e.target.checked; act.run(async () => setAuto((await api('/api/control/autostart', { body: { on } })).autostart)); }} /> Start Vexel when I sign in to this computer</label>
      <label className="check"><input type="checkbox" disabled={act.loading} checked={saved.alerts !== 'off'} onChange={(e) => flip('alerts', e.target.checked)} /> Show a desktop alert when something needs you</label>
      </>}
      <div className="row wrap" style={{ gap: 12 }}>
        <label style={{ flex: '1 1 220px' }}>
          YouTube download cookies (fixes yt-dlp bot check)
          <select disabled={act.loading} value={saved.ytdlpCookies || ''} onChange={(e) => setVal('ytdlpCookies', e.target.value)}>
            <option value="">Off (anonymous downloads)</option>
            <option value="firefox">Firefox (recommended)</option>
            <option value="chrome">Chrome</option>
            <option value="edge">Edge</option>
          </select>
        </label>
        <label style={{ flex: '0 1 180px' }}>
          Auto-delete finished Shorts after (days)
          <input type="number" min="1" max="30" disabled={act.loading} value={saved.autoCleanDays || '3'} onChange={(e) => setVal('autoCleanDays', e.target.value)} />
        </label>
      </div>
      <label className="check">
        <input type="checkbox" disabled={act.loading} checked={saved.autoClean !== 'off'} onChange={(e) => flip('autoClean', e.target.checked)} />
        Automatically clean raw stream recordings, posted video copies, and old Shorts jobs every hour
      </label>
      <div className="row"><button type="button" className="secondary small" disabled={act.loading} onClick={() => act.run(async () => { await api('/api/control/test-alert', { body: {} }); setTold('Sent. It should appear at the bottom right.'); })}>Try an alert</button><span className="muted" role="status">{told}</span></div>
      <ErrorText error={act.error} />
    </section>
  );
}

export default function Settings({ params }) {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState({});
  const [models, setModels] = useState([]);
  const [ytHandle, setYtHandle] = useState('');
  const [googleHint, setGoogleHint] = useState('');
  const [msg, setMsg] = useState(params.get('connected') ? 'YouTube channel connected.' : params.get('tiktok') ? 'TikTok connected.' : params.get('instagram') ? 'Instagram Reels account connected.' : '');
  const [tiktoks, setTiktoks] = useState(null);
  const [instagrams, setInstagrams] = useState(null);
  const { loading, error, run } = useAction();

  useEffect(() => { run(async () => setSaved(await api('/api/settings'))); }, []);
  useEffect(() => { if (saved?.zernioKey) { api('/api/tiktok/accounts').then(setTiktoks, (e) => setMsg(e.message)); api('/api/instagram/accounts').then(setInstagrams, () => setInstagrams([])); } }, [saved?.zernioKey]);

  const value = (k) => draft[k] ?? saved[k] ?? '';
  const set = (k) => (e) => setDraft({ ...draft, [k]: e.target.value });

  async function persist() {
    const body = Object.fromEntries(Object.entries(draft).filter(([k, v]) => PLAIN.includes(k) || v.trim()));
    if (!Object.keys(body).length) return;
    setSaved({ ...saved, ...(await api('/api/settings', { body })) });
    setDraft({});
  }
  const save = (e) => { e.preventDefault(); run(async () => { await persist(); setMsg('Saved.'); }); };
  const loadModels = () => run(async () => { await persist(); setModels(await api('/api/ai/models')); });
  const change = (what, a, done) => run(async () => { setSaved({ ...saved, ...(await api(`/api/youtube/${what}`, { body: { id: a.id } })) }); setMsg(done); dispatchEvent(new Event('accounts')); });

  const Secret = ({ k, label, help, link }) => (
    <label>{label}
      <input type="password" autoComplete="off" value={draft[k] ?? ''} onChange={set(k)}
        placeholder={saved[k] ? `Saved (${saved[k]}). Paste a new one to replace it.` : 'Paste here'} />
      {(help || link) && <Help text={help} link={link} />}
    </label>
  );

  if (!saved) return <ErrorText error={error || params.get('error')} />;
  const provider = value('aiProvider') || 'claude';
  const aiUrl = provider === 'claude' ? 'claude' : draft.openaiBaseUrl ?? (saved.openaiBaseUrl || NIM_URL);
  const listed = aiUrl === 'claude' || AI_PROVIDERS.some(([u]) => u === aiUrl);
  const connected = [...(saved.anthropicApiKey ? [{ url: 'claude', key: saved.anthropicApiKey, model: '' }] : []), ...saved.aiKeys];
  const inUse = saved.aiProvider === 'openai' ? saved.openaiBaseUrl || NIM_URL : 'claude';
  const nameOf = (u) => (u === 'claude' ? 'Claude (Anthropic)' : aiName(u));
  const chooseAi = (u) => { setModels([]); setDraft(({ openaiApiKey: _k, openaiModel: _m, openaiBaseUrl: _u, ...rest }) => (u === 'claude' ? { ...rest, aiProvider: 'claude' }
    : { ...rest, aiProvider: 'openai', openaiBaseUrl: u, openaiModel: saved.aiKeys.find((a) => a.url === u)?.model || '' })); };
  const aiAction = (path, body, done) => run(async () => { setSaved({ ...saved, ...(await api(path, { body })) }); setDraft(({ aiProvider: _p, openaiApiKey: _k, openaiModel: _m, openaiBaseUrl: _u, ...rest }) => rest); setModels([]); setMsg(done); });
  const canConnect = saved.googleClientId && saved.googleClientSecret;
  const effectiveHandle = ytHandle || saved.myChannel || '';

  return (
    <>
      <p className="muted">{saved.hosted ? 'Keys are stored only in your own private Vexel on our server.' : 'Keys are stored on this computer only, in your home folder (not in OneDrive).'} The browser never sees them again after you save.</p>

      <section className="panel">
        <div className="job-head">
          <h2>YouTube Channels</h2>
          <span className="pill good">Instant @handle · Never Expires</span>
        </div>

        {saved.youtubeAccounts.length > 0 && (
          <ul className="list accounts">
            {saved.youtubeAccounts.map((a) => (
              <li key={a.id}>
                <span className="row wrap">
                  {a.thumbnail && <img src={a.thumbnail} alt="" width="32" height="32" />}
                  <strong>{a.title}</strong>
                  {a.handle && <span className="muted">{a.handle}</span>}
                  {a.id === saved.youtubeChannel?.id && <span className="pill good">In use</span>}
                  {a.authError === 'expired_7d' ? (
                    <span className="pill bad">Google 7-day limit hit</span>
                  ) : a.hasOauth ? (
                    <span className="pill good">Google Sign-In</span>
                  ) : (
                    <span className="pill">@handle · Never expires</span>
                  )}
                </span>
                <span className="row wrap">
                  {!a.hasOauth && canConnect && <a className="button secondary small" href={`/api/youtube/auth${googleHint.trim() ? `?hint=${encodeURIComponent(googleHint.trim())}` : ''}`}>Add Google Upload</a>}
                  {a.authError === 'expired_7d' && canConnect && <a className="button small" href={`/api/youtube/auth${googleHint.trim() ? `?hint=${encodeURIComponent(googleHint.trim())}` : ''}`}>Reconnect Google</a>}
                  {a.id !== saved.youtubeChannel?.id && <button type="button" className="secondary small" onClick={() => change('active', a, `Now using ${a.title}.`)}>Use</button>}
                  <button type="button" className="secondary small" onClick={() => confirm(`Disconnect ${a.title}?`) && change('disconnect', a, `${a.title} disconnected.`)}>Disconnect</button>
                </span>
              </li>
            ))}
          </ul>
        )}

        <div className="cols even" style={{ marginTop: 12 }}>
          <div className="uq-subbox">
            <strong>1. Quick Connect by @username (Never Expires)</strong>
            <span className="muted">Zero Google Cloud setup. Powers Analytics, Home, Research, AI Coach &amp; Optimize permanently without expiring.</span>
            <div className="row wrap" style={{ marginTop: 4 }}>
              <input
                value={effectiveHandle}
                onChange={(e) => setYtHandle(e.target.value)}
                placeholder="@yourhandle or youtube.com/@yourhandle"
              />
              <button
                type="button"
                disabled={loading || !effectiveHandle.trim()}
                onClick={() => run(async () => {
                  const res = await api('/api/youtube/connect-handle', { body: { handle: effectiveHandle.trim() } });
                  setSaved({ ...saved, ...res });
                  setYtHandle('');
                  setMsg('YouTube channel connected in instant @handle mode (never expires!).');
                  dispatchEvent(new Event('accounts'));
                })}
              >
                Connect @handle
              </button>
            </div>
          </div>

          <div className="uq-subbox">
            <strong>2. Sign in with Google (Uploads + Private Watch-Time)</strong>
            <span className="muted">Tap your Google account once to unlock direct uploads, live video editing, comments &amp; watch-time retention.</span>
            {canConnect ? (
              <div className="row wrap" style={{ marginTop: 4 }}>
                <input
                  type="email"
                  value={googleHint}
                  onChange={(e) => setGoogleHint(e.target.value)}
                  placeholder="Optional Gmail (pre-selects account)"
                />
                <a className="button" href={`/api/youtube/auth${googleHint.trim() ? `?hint=${encodeURIComponent(googleHint.trim())}` : ''}`}>Sign in with Google</a>
              </div>
            ) : (
              <p className="muted" style={{ margin: '4px 0 0' }}>Open "Google OAuth Client Credentials" below to paste your Client ID &amp; Secret once.</p>
            )}
          </div>
        </div>

        <div className="notice" style={{ marginTop: 14 }}>
          <strong>Stop Google's 7-Day Sign-In Expiry Forever (1 Click, Free):</strong>
          <p className="muted" style={{ margin: '4px 0 8px' }}>
            Google expires OAuth sign-ins after 7 days ONLY while your Google Cloud app is in <strong>Testing</strong> mode. Open the link below → click <strong>Publish App</strong> once (free, no Google verification needed for personal use — click <em>Advanced → Continue</em> when signing in). After that, your Google sign-in <strong>never expires</strong>.
          </p>
          <div className="row wrap">
            <a className="button small secondary" href={saved.googleAudienceUrl || 'https://console.cloud.google.com/auth/audience'} target="_blank" rel="noreferrer">
              Open Google Cloud Audience {saved.googleProjectNumber ? `(Project ${saved.googleProjectNumber})` : ''} →
            </a>
            <span className="muted">Redirect URI: <code>{saved.redirectUri}</code></span>
          </div>
        </div>
      </section>

      {msg && <p className="notice" role="status">{msg}</p>}
      <ErrorText error={error || params.get('error')} />

      <form className="form" onSubmit={save}>
        <h2>YouTube API &amp; OAuth Credentials</h2>
        {Secret({ k: 'youtubeApiKey', label: 'YouTube Data API key (optional)', help: 'Starts with AIza… (Google Cloud → Credentials → API key, not a GOCSPX- OAuth secret). Without one, Vexel reads public YouTube pages automatically.', link: 'https://console.cloud.google.com/apis/credentials' })}
        {draft.youtubeApiKey && /^GOCSPX-|\.apps\.googleusercontent\.com$/i.test(draft.youtubeApiKey.trim()) && (
          <p className="notice warn">That looks like a Google OAuth credential, not a YouTube Data API key (which starts with <code>AIza…</code>). Paste OAuth credentials under "Google OAuth Client Credentials" below instead.</p>
        )}
        {saved.youtubeApiKey && (
          <div className="row">
            <button type="button" className="secondary small" disabled={loading} onClick={() => run(async () => { setSaved({ ...saved, ...(await api('/api/settings', { body: { youtubeApiKey: '' } })) }); setDraft(({ youtubeApiKey: _, ...rest }) => rest); setMsg('YouTube API key cleared. Vexel will read public YouTube pages automatically.'); })}>Clear saved YouTube API key</button>
          </div>
        )}
        <label>Default fallback channel
          <input value={value('myChannel')} onChange={set('myChannel')} placeholder="@yourhandle or https://www.youtube.com/@yourhandle" />
          <Help text={'Used automatically by Analytics, Channel Analyzer & Research if no channel is picked above.'} />
        </label>

        <details className="fold" open={!canConnect}>
          <summary><strong>Google OAuth Client Credentials {canConnect ? '(Saved ✓ — click to edit)' : '(Required only for direct uploads)'}</strong></summary>
          {Secret({ k: 'googleClientId', label: 'Google OAuth client ID', help: 'Web application OAuth Client ID (only needed for direct YouTube uploads & private watch-time).', link: 'https://console.cloud.google.com/apis/credentials' })}
          {Secret({ k: 'googleClientSecret', label: 'Google OAuth client secret' })}
          <span className="muted">Authorized redirect URI: <code>{saved.redirectUri}</code></span>
        </details>

        <h2>AI</h2>
        <p className="muted">Connect as many AI services as you like. Vexel remembers each key and writes with the one marked "In use"; switch any time.</p>
        {connected.length > 0 && (
          <ul className="list accounts">
            {connected.map((a) => (
              <li key={a.url}>
                <span className="row wrap"><strong>{nameOf(a.url)}</strong><span className="muted">{[a.key, a.model].filter(Boolean).join(' · ')}</span>{a.url === inUse && <span className="pill good">In use</span>}</span>
                <span className="row wrap">
                  {a.url !== inUse && <button type="button" className="secondary small" disabled={loading} onClick={() => aiAction('/api/settings', a.url === 'claude' ? { aiProvider: 'claude' } : { aiProvider: 'openai', openaiBaseUrl: a.url }, `Now using ${nameOf(a.url)}.`)}>Use</button>}
                  <button type="button" className="secondary small" disabled={loading} onClick={() => confirm(`Remove the ${nameOf(a.url)} key from Vexel?`) && (a.url === 'claude' ? aiAction('/api/settings', { anthropicApiKey: '' }, 'Claude key removed.') : aiAction('/api/ai/remove', { url: a.url }, `${nameOf(a.url)} removed.`))}>Remove</button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <label>AI service
          <select value={listed ? aiUrl : 'other'} onChange={(e) => chooseAi(e.target.value === 'other' ? '' : e.target.value)}>
            <option value="claude">Claude (Anthropic)</option>
            {AI_PROVIDERS.map(([u, n]) => <option key={u} value={u}>{n}</option>)}
            <option value="other">Another service…</option>
          </select>
        </label>
        {aiUrl === 'claude' ? (
          Secret({ k: 'anthropicApiKey', label: 'Claude API key', help: 'Paid separately, not part of a Claude Pro plan.', link: 'https://platform.claude.com/settings/keys' })
        ) : (
          <>
            {!listed && <label>Address
              <input required type="url" value={aiUrl} onChange={set("openaiBaseUrl")} placeholder="https://api.example.com/v1" />
              <Help text="Any service with an OpenAI-compatible API works. The address usually ends in /v1; its documentation calls it the base URL." />
            </label>}
            {!isLocalAi(aiUrl) && <label>{listed ? `${aiName(aiUrl)} key` : 'API key'}
              <input type="password" autoComplete="off" value={draft.openaiApiKey ?? ''} onChange={set('openaiApiKey')}
                placeholder={(() => { const k = saved.aiKeys.find((a) => a.url === aiUrl)?.key; return k ? `Saved (${k}). Paste a new one to replace it.` : 'Paste here'; })()} />
              <Help text="" link={AI_PROVIDERS.find(([u]) => u === aiUrl)?.[2]} />
            </label>}
            <label>Model
              <div className="row">
                <input list="ai-models" value={value('openaiModel')} onChange={set('openaiModel')} placeholder={aiUrl === NIM_URL ? 'e.g. nvidia/nemotron-3.5-lightning-30b-a3b' : 'Press Load models, or type its name'} />
                <button type="button" className="secondary" disabled={loading || !aiUrl} onClick={loadModels}>Load models</button>
              </div>
              <datalist id="ai-models">{models.map((m) => <option key={m} value={m} />)}</datalist>
              {models.length > 0 && <Help text={`${models.length} models available. Click the box to choose.`} />}
            </label>
          </>
        )}
        <h2>Images</h2>
        <label>Cloudflare Account ID
          <input value={value('cloudflareAccount')} onChange={set('cloudflareAccount')} placeholder="32 letters and numbers" autoComplete="off" />
          <Help text="On the same Cloudflare page as the token." />
        </label>
        {Secret({ k: 'cloudflareToken', label: 'Cloudflare Workers AI token', help: 'Best free images, used first. 10,000 free neurons a day; after that NVIDIA is used. Open Workers AI, then "Use REST API".', link: 'https://dash.cloudflare.com/?to=/:account/ai/workers-ai' })}
        {Secret({ k: 'pollinationsKey', label: 'Pollinations key (optional)', help: 'Only used when Cloudflare and NVIDIA are missing or down. Without either, thumbnails are limited to 1 image every 45 seconds.', link: 'https://enter.pollinations.ai' })}
        {Secret({ k: 'pexelsKey', label: 'Pexels key (optional)', help: 'Free stock videos (B-roll) for AI videos with Pictures: real photos and stock video. Credited in the description.', link: 'https://www.pexels.com/api/' })}

        <h2>TikTok</h2>
        {Secret({ k: 'zernioKey', label: 'Zernio API key', help: 'Needed to post to TikTok and see its analytics. Zernio is a separate service; its first 2 connected accounts are free.', link: 'https://zernio.com' })}
        <h2>Telegram</h2>
        {Secret({ k: 'telegramToken', label: 'Telegram bot token', help: 'In Telegram, write to @BotFather, send /newbot, and paste the token it gives here. Then send any message to your new bot: Vexel answers and from then on sends you the phone link, posts that went out, problems and a morning summary. Write /status to it any time.', link: 'https://t.me/BotFather' })}
        <h2>Safety &amp; Content Guard</h2>
        <label>Words that must never be posted
          <input value={value('blockedWords')} onChange={set('blockedWords')} placeholder="word1, word2" />
          <span className="muted">A video that says or shows one of these waits for you instead of being posted. The guard also stops near-copies of earlier posts, silent or black videos, and AI mistakes.</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={value('skipProfanityYouTube') === 'on'} onChange={(e) => setDraft({ ...draft, skipProfanityYouTube: e.target.checked ? 'on' : 'off' })} />
          <span>Skip YouTube automatically when profanity is detected <span className="muted">(TikTok and Instagram still post normally)</span></span>
        </label>
        <label className="check">
          <input type="checkbox" checked={value('censorProfanitySubs') === 'on'} onChange={(e) => setDraft({ ...draft, censorProfanitySubs: e.target.checked ? 'on' : 'off' })} />
          <span>Mask profanity in burned-in subtitles globally <span className="muted">(e.g. f*** / б***ь across all clips)</span></span>
        </label>
        <label className="check">
          <input type="checkbox" checked={value('skipAdult18') === 'on'} onChange={(e) => setDraft({ ...draft, skipAdult18: e.target.checked ? 'on' : 'off' })} />
          <span>Hold 18+ / NSFW clips for manual review instead of auto-posting</span>
        </label>
        <button disabled={loading || !Object.keys(draft).length}>Save settings</button>
      </form>

      <Phone />
      <Pc saved={saved} reload={() => api('/api/settings').then(setSaved)} />

      <section className="panel">
        <h2>TikTok account</h2>
        {!saved.zernioKey ? <p className="muted">Save a Zernio API key first.</p> : (
          <>
            {tiktoks?.length > 0 && <ul className="list accounts">{tiktoks.map((a) => <li key={a.id}><strong>@{a.username.replace(/^@/, '')}</strong></li>)}</ul>}
            <a className={tiktoks?.length ? 'button secondary small' : 'button'} href="/api/tiktok/connect">{tiktoks?.length ? 'Connect another account' : 'Connect TikTok'}</a>
            <p className="muted">To add a different account, log out of TikTok in this browser first, or TikTok reuses the one you are signed in to. Zernio's first 2 accounts are free; it charges for each one after that. Remove accounts in <a href="https://zernio.com/dashboard" target="_blank" rel="noreferrer">Zernio's dashboard</a>.</p>
          </>
        )}
      </section>

      <section className="panel">
        <h2>Instagram Reels accounts</h2>
        {!saved.zernioKey ? <p className="muted">Save your Zernio API key above first — Instagram Reels uses the exact same Zernio key.</p> : (
          <>
            {instagrams?.length > 0 && <ul className="list accounts">{instagrams.map((a) => <li key={a.id}><strong>@{a.username.replace(/^@/, '')}</strong>{a.accountType && <span className="pill">{a.accountType}</span>}</li>)}</ul>}
            <a className={instagrams?.length ? 'button secondary small' : 'button'} href="/api/instagram/connect">{instagrams?.length ? 'Connect another Instagram account' : 'Connect Instagram Reels'}</a>
            <p className="muted">Instagram requires a <strong>Creator or Business</strong> account linked to a Facebook Page in order to publish Reels automatically via API.</p>
          </>
        )}
      </section>

      {!saved.hosted && <section className="panel">
        <h2>TikTok browser extension</h2>
        <p className="muted">Free, for any number of TikTok accounts. It puts the video and caption on TikTok's own upload page. It can also press Post by itself.</p>
        <ol className="steps">
          <li>In Chrome, open <code>chrome://extensions</code> and turn on <strong>Developer mode</strong> (top right).</li>
          <li>Press <strong>Load unpacked</strong> and choose the <code>extension</code> folder inside Vexel's folder.</li>
          <li>Sign in to TikTok in that Chrome. For another account, make another Chrome profile, do the same there, and open Vexel in it.</li>
          <li>In <a href="#/autopost">Posts</a> or an <a href="#/automations">automation</a>, write the account under "TikTok in my browser". Then press <strong>Open in TikTok</strong> on a ready post, or do the next step once.</li>
          <li>To post by itself: press the extension's icon in Chrome, write that profile's account, and turn it on. In Posts or an automation, tick <strong>Let the extension press Post for me</strong>. Keep that Chrome profile open at posting times.</li>
        </ol>
      </section>}
    </>
  );
}
