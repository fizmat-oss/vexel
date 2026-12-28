import { useEffect, useState } from 'react';
import { Rocket, ExternalLink, Upload, Sparkles, Radio, Scissors, Tv, Bot, CheckCircle2, RefreshCw } from 'lucide-react';
import { api, request } from '../api.js';
import { CopyButton, ErrorText, useAction } from '../ui.jsx';

const MODES = [
  { id: 'outlier', label: 'Viral Niche Clips', icon: Scissors, desc: 'Finds breakout long YouTube videos in your niche and cuts the best moments.' },
  { id: 'streamers', label: 'Streamer Cutter', icon: Radio, desc: 'Tracks live Twitch, YouTube Live, or Kick streamers, records, scores & clips automatically.' },
  { id: 'ai', label: 'AI Original Videos', icon: Sparkles, desc: 'Writes scripts, narrates, draws visuals and posts original AI Shorts in your niche.' },
  { id: 'uploads', label: 'Channel Watcher', icon: Tv, desc: 'Follows specific YouTube channels and cuts new long uploads automatically.' },
];

const ICONS = ['🎬', '🎮', '🔥', '🧠', '🚀', '😂', '⚡', '⚽', '💰', '🌌', '🎵', '🏆'];

const LANGS = [
  ['en', 'English'], ['', 'Any language'], ['ru', 'Russian'], ['es', 'Spanish'],
  ['hy', 'Armenian'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'],
];

const slugBot = (name, account) => {
  const base = String(name || account || 'channel').toLowerCase().replace(/^@/, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 22) || 'channel';
  return `${base}_vexel_bot`;
};

export default function LaunchChannel() {
  const [ff, setFf] = useState({ ready: false, accounts: [], used: [] });
  const [chromeProfiles, setChromeProfiles] = useState([]);
  const [banners, setBanners] = useState([]);
  const [presets, setPresets] = useState([]);
  const [ytAccounts, setYtAccounts] = useState([]);
  const [igAccounts, setIgAccounts] = useState([]);
  const [photoPreview, setPhotoPreview] = useState('');
  const [result, setResult] = useState(null);
  const [ffMsg, setFfMsg] = useState('');

  const [form, setForm] = useState({
    browser: 'firefox',
    openBrowser: true,
    profile: '',
    email: '',
    account: '',
    name: '',
    icon: '🎬',
    bio: '',
    photoMode: 'upload',
    photoFile: '',
    photoPrompt: '',
    mode: 'outlier',
    niche: '',
    channels: '',
    times: '12:00, 18:00, 21:00',
    asap: false,
    days: 90,
    length: 'medium',
    minLen: 20,
    maxLen: 55,
    minScore: 65,
    max: 3,
    language: 'en',
    banner: '',
    uqPreset: 'classic',
    prompt: '',
    extAuto: true,
    autoApproveScore: 75,
    jitterMinutes: 10,
    warmupRamp: true,
    vodFallback: true,
    yt: [],
    ig: [],
    autoPostOthers: true,
    // Streamer cutter fields
    streamers: '',
    streamerPlatform: 'twitch',
    segmentMinutes: 10,
    maxClipsPerSegment: 3,
    dailyCap: 6,
    bufferLimit: 9,
    recordOn: true,
    editOn: true,
    publishOn: true,
    // Agent & Telegram bot
    freedom: 'do',
    botToken: '',
  });

  const launch = useAction();
  const signupAct = useAction();
  const uploadAct = useAction();

  const loadFirefox = () => api('/api/firefox/accounts').then(setFf, () => {});

  useEffect(() => {
    loadFirefox();
    api('/api/chrome').then((c) => setChromeProfiles((c.profiles || []).filter((p) => p.clipnaut)), () => {});
    api('/api/banners').then(setBanners, () => {});
    api('/api/uq').then((u) => setPresets(u.presets || []), () => {});
    api('/api/settings').then((s) => {
      setYtAccounts((s.youtubeAccounts || []).filter((x) => x.hasOauth));
      if (s.zernioKey) api('/api/instagram/accounts').then((ig) => setIgAccounts(Array.isArray(ig) ? ig : []), () => {});
    }, () => {});
    const t = setInterval(loadFirefox, 4000);
    return () => clearInterval(t);
  }, []);

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const patch = (obj) => setForm((f) => ({ ...f, ...obj }));

  const usedSet = new Set((ff.used || []).map((x) => x.replace(/^@/, '').toLowerCase()));
  const ffAccounts = ff.accounts || [];
  const unusedFf = ffAccounts.filter((a) => !usedSet.has(a.replace(/^@/, '').toLowerCase()));

  async function onPhotoFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    uploadAct.run(async () => {
      const res = await request('/api/profiles/avatar', {
        method: 'POST',
        headers: { 'Content-Type': file.type || 'image/png' },
        body: file,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Upload failed (${res.status})`);
      setPhotoPreview(URL.createObjectURL(file));
      patch({ photoMode: 'upload', photoFile: data.file });
    });
  }

  function openFirefoxSignup() {
    setFfMsg('');
    signupAct.run(async () => {
      const r = await api('/api/firefox/open-signup', { body: { label: form.name || form.account || form.email.split('@')[0] || '', email: form.email, account: form.account } });
      setFfMsg(`Opened Firefox container "${r.container || 'TikTok'}" (with TikTok signup${form.email ? ' + Gmail' : ''}). Just sign in there — Vexel detects the account automatically.`);
    });
  }

  function submit(e) {
    e.preventDefault();
    setResult(null);
    launch.run(async () => {
      const out = await api('/api/agents/launch', { body: form });
      setResult(out);
      loadFirefox();
    });
  }

  const suggestedBot = slugBot(form.name, form.account);
  const botDisplay = `${form.icon || '🎬'} ${form.name || form.account.replace(/^@/, '') || 'New Channel'}`.trim();

  return (
    <>
      <p className="muted">
        One-stop Firefox channel setup: open a fresh Firefox container to finish TikTok signup with your Gmail, pick your display name, photo, niche or live streamers, and attach a Telegram bot — Vexel creates the automation/streamers, agent, and queues the TikTok profile update automatically.
      </p>

      {result && (() => {
        const handle = result.account || (form.account.startsWith('@') ? form.account : `@${form.account}`);
        const signedInNow = ffAccounts.some((x) => x.replace(/^@/, '').toLowerCase() === handle.replace(/^@/, '').toLowerCase());
        return (
        <section className="panel" style={{ borderColor: 'var(--good, #22c55e)' }}>
          <div className="row" style={{ alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={20} color="#22c55e" aria-hidden="true" />
            <h2 style={{ margin: 0 }}>Channel Launched!</h2>
          </div>
          <ul className="next-posts" style={{ marginTop: 10 }}>
            <li><strong>Account:</strong> {handle} ({form.browser === 'firefox' ? 'Firefox' : 'Chrome'})</li>
            {form.browser === 'firefox' && (signedInNow ? (
              <li style={{ color: '#22c55e' }}><strong>✅ Signed in (Firefox):</strong> Vexel detected {handle} in Firefox and linked it automatically. You're all set!</li>
            ) : result.firefoxOpened ? (
              <li><strong>⏳ Waiting for Firefox sign-in:</strong> Opened a container (TikTok{form.email ? ' + Gmail' : ''}) — <strong>just sign in there and do nothing else</strong>. This line turns green automatically once TikTok signs in.</li>
            ) : null)}
            {result.autoId && <li><strong>Automation:</strong> created and running → <a href="#/automations">Open Automations</a></li>}
            {result.streamers?.length > 0 && <li><strong>Streamers tracked ({result.streamers.length}):</strong> {result.streamers.map((s) => `${s.handle} (${s.platform})`).join(', ')} → <a href="#/streamers">Open Live Streamers</a></li>}
            <li><strong>TikTok Profile:</strong> {result.profileQueued ? 'Name, bio & photo queued for Firefox add-on.' : 'No profile changes queued.'}</li>
            <li><strong>AI Agent &amp; Telegram:</strong> {result.botConnected ? `Bot @${result.botName} connected & branded.` : 'Created (speaks through Chief until you paste a bot token in AI Agents).'} → <a href="#/agents">Open AI Agents</a></li>
          </ul>
          {result.warnings?.length > 0 && (
            <div className="notice warn" style={{ marginTop: 10 }}>
              {result.warnings.map((w, i) => <div key={i}>{w}</div>)}
            </div>
          )}
        </section>
        );
      })()}

      <form className="form" onSubmit={submit}>
        {/* STEP 1: FIREFOX ACCOUNT & GMAIL */}
        <section className="panel form">
          <h2>1. TikTok Account (Firefox)</h2>
          <div className="row wrap" style={{ gap: 12 }}>
            <label className="check">
              <input type="radio" name="browser" checked={form.browser === 'firefox'} onChange={() => patch({ browser: 'firefox' })} />
              Firefox Containers (recommended)
            </label>
            <label className="check">
              <input type="radio" name="browser" checked={form.browser === 'chrome'} onChange={() => patch({ browser: 'chrome' })} />
              Chrome Profile
            </label>
          </div>

          <label>
            Gmail for this account (saved locally as your note, easy copy for signup)
            <div className="row">
              <input type="email" value={form.email} onChange={set('email')} placeholder="newchannel@gmail.com" />
              {form.email && <CopyButton text={form.email} />}
            </div>
          </label>

          {form.browser === 'firefox' ? (
            <div className="notice" style={{ display: 'grid', gap: 10 }}>
              <label className="check">
                <input type="checkbox" checked={form.openBrowser} onChange={set('openBrowser')} />
                <span><strong>Auto-open Firefox when I click Launch Channel</strong> (opens a brand-new Firefox container with TikTok signup{form.email ? ' + Gmail' : ''} — you just sign in and do nothing else)</span>
              </label>
              <div className="row wrap" style={{ alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                <span className="muted">Want to sign in before launching instead?</span>
                <button type="button" className="secondary small" disabled={signupAct.loading} onClick={openFirefoxSignup}>
                  <ExternalLink size={14} aria-hidden="true" /> {signupAct.loading ? 'Opening Firefox…' : 'Open Firefox Container Now'}
                </button>
              </div>
              {!ff.ready && (
                <p className="muted" style={{ margin: 0 }}>
                  Note: Firefox add-on mode is not marked ready yet — make sure Firefox is closed fully (Ctrl+Shift+Q) if Vexel asks, then click again.
                </p>
              )}
              {ffMsg && <p className="muted" style={{ margin: 0, color: 'var(--good, #22c55e)' }}>{ffMsg}</p>}
              <ErrorText error={signupAct.error} />
            </div>
          ) : (
            <label>
              Chrome profile signed in to it
              <select value={form.profile} onChange={set('profile')} required={form.browser === 'chrome'}>
                <option value="">Choose Chrome profile…</option>
                {chromeProfiles.map((p) => (
                  <option key={p.dir} value={p.dir}>{p.name}{p.account ? ` (${p.account})` : ''}</option>
                ))}
              </select>
            </label>
          )}

          {form.browser === 'firefox' && (
            <div>
              <div className="row" style={{ alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                <span className="muted">
                  Detected Firefox TikTok accounts ({unusedFf.length} unused / {ffAccounts.length} total)
                </span>
                <button type="button" className="secondary small" onClick={loadFirefox}>
                  <RefreshCw size={13} aria-hidden="true" /> Refresh
                </button>
              </div>
              {ffAccounts.length > 0 ? (
                <div className="chips">
                  {ffAccounts.map((acc) => {
                    const isUsed = usedSet.has(acc.replace(/^@/, '').toLowerCase());
                    const selected = form.account.replace(/^@/, '').toLowerCase() === acc.replace(/^@/, '').toLowerCase();
                    return (
                      <button
                        type="button"
                        key={acc}
                        className={`chip ${selected ? '' : 'plain'}`}
                        style={isUsed ? { opacity: 0.55 } : selected ? { outline: '2px solid var(--accent, #7c3aed)' } : { borderColor: '#22c55e' }}
                        onClick={() => patch({ account: acc })}
                      >
                        {acc} {isUsed ? '(in use)' : '✓ ready'}
                      </button>
                    );
                  })}
                </div>
              ) : (
                <p className="muted">No Firefox TikTok accounts detected yet — sign in inside a Firefox container or type the @username below.</p>
              )}
            </div>
          )}

          <label>
            TikTok @username {form.browser === 'firefox' && form.openBrowser ? '(optional — auto-detected when you sign in to Firefox)' : '(pick above or type)'}
            <div className="row">
              <input value={form.account} onChange={set('account')} placeholder="@new_channel_name (or leave blank to auto-detect)" maxLength={31} required={!(form.browser === 'firefox' && form.openBrowser)} />
              {form.account && <CopyButton text={form.account.replace(/^@/, '')} />}
            </div>
            <span className="muted">Even if TikTok assigns a different @username during signup, Vexel automatically rebinds your channel, streamers, profile update, and posts to the real signed-in account.</span>
          </label>
        </section>

        {/* STEP 2: PROFILE (NAME, BIO, PHOTO) */}
        <section className="panel form">
          <h2>2. Profile Name, Bio &amp; Photo</h2>
          <div className="row wrap" style={{ gap: 12 }}>
            <label style={{ flex: '2 1 220px' }}>
              Display Name (shown on TikTok &amp; Vexel)
              <input value={form.name} onChange={set('name')} placeholder="e.g. xQc Daily Clips" maxLength={30} required />
            </label>
            <label style={{ flex: '0 0 110px' }}>
              Icon
              <input value={form.icon} onChange={set('icon')} maxLength={4} />
            </label>
          </div>
          <div className="chips">
            {ICONS.map((ic) => (
              <button type="button" key={ic} className={`chip ${form.icon === ic ? '' : 'plain'}`} onClick={() => patch({ icon: ic })}>{ic}</button>
            ))}
          </div>
          <label>
            TikTok Bio (optional, max 80 chars)
            <input value={form.bio} onChange={set('bio')} placeholder="Daily best moments & viral clips 🔥" maxLength={80} />
          </label>

          <fieldset>
            <legend>Profile Photo</legend>
            <div className="row wrap" style={{ gap: 14 }}>
              <label className="check"><input type="radio" name="photoMode" checked={form.photoMode === 'upload'} onChange={() => patch({ photoMode: 'upload' })} /> Upload photo</label>
              <label className="check"><input type="radio" name="photoMode" checked={form.photoMode === 'ai'} onChange={() => patch({ photoMode: 'ai' })} /> Generate with AI</label>
              <label className="check"><input type="radio" name="photoMode" checked={form.photoMode === 'none'} onChange={() => patch({ photoMode: 'none', photoFile: '' })} /> Keep existing</label>
            </div>
          </fieldset>

          {form.photoMode === 'upload' && (
            <div className="row wrap" style={{ alignItems: 'center', gap: 14 }}>
              <label className="button secondary small" style={{ cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Upload size={14} aria-hidden="true" /> {uploadAct.loading ? 'Uploading…' : form.photoFile ? 'Change photo' : 'Choose image (PNG/JPG/WebP)'}
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={onPhotoFile} style={{ display: 'none' }} />
              </label>
              {photoPreview && <img src={photoPreview} alt="Avatar preview" width="56" height="56" style={{ borderRadius: '50%', objectFit: 'cover', border: '2px solid rgba(255,255,255,0.2)' }} />}
              {form.photoFile && <span className="muted">Photo uploaded and ready.</span>}
              <ErrorText error={uploadAct.error} />
            </div>
          )}

          {form.photoMode === 'ai' && (
            <label>
              AI avatar style / idea (optional — defaults to your niche or channel name)
              <input value={form.photoPrompt} onChange={set('photoPrompt')} placeholder="e.g. neon purple gaming controller emblem" maxLength={120} />
            </label>
          )}
        </section>

        {/* STEP 3: MODE — NICHE AUTOMATION OR STREAMER CUTTER */}
        <section className="panel form">
          <h2>3. Content Engine — Niche or Streamer Cutter</h2>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
            {MODES.map((m) => {
              const Icon = m.icon;
              const active = form.mode === m.id;
              return (
                <button
                  type="button"
                  key={m.id}
                  className={active ? '' : 'secondary'}
                  style={{ textAlign: 'left', padding: '12px 14px', display: 'grid', gap: 4, alignContent: 'start' }}
                  onClick={() => patch({
                    mode: m.id,
                    icon: m.id === 'streamers' && form.icon === '🎬' ? '🎮' : form.icon,
                    ...(m.id === 'streamers' && form.times === '12:00, 18:00, 21:00' ? { times: '10:00, 12:30, 15:00, 17:30, 20:00, 22:30' } : {}),
                  })}
                >
                  <span className="row" style={{ gap: 6, alignItems: 'center' }}><Icon size={16} aria-hidden="true" /><strong>{m.label}</strong></span>
                  <span style={{ fontSize: 12, opacity: 0.85, fontWeight: 400 }}>{m.desc}</span>
                </button>
              );
            })}
          </div>

          {form.mode === 'streamers' ? (
            <>
              <label>
                Which streamers should Vexel track &amp; cut? (one per line or comma-separated — handles or Twitch / Kick / YouTube URLs)
                <textarea
                  rows="4"
                  value={form.streamers}
                  onChange={set('streamers')}
                  placeholder={'xqc\nkaicenat\nhttps://kick.com/adinross\nhttps://www.youtube.com/@ishowspeed'}
                  required
                />
              </label>
              <div className="row wrap" style={{ gap: 12 }}>
                <label style={{ flex: '2 1 200px' }}>
                  Daily posting times (24h, comma-separated)
                  <input value={form.times} onChange={set('times')} placeholder="12:00, 18:00, 21:00" disabled={form.asap} />
                </label>
                <label style={{ flex: '1 1 160px' }}>
                  Default platform (for bare handles)
                  <select value={form.streamerPlatform} onChange={set('streamerPlatform')}>
                    <option value="twitch">Twitch</option>
                    <option value="kick">Kick</option>
                    <option value="youtube">YouTube Live</option>
                  </select>
                </label>
                <label style={{ flex: '1 1 130px' }}>
                  Segment length
                  <select value={form.segmentMinutes} onChange={set('segmentMinutes')}>
                    <option value={5}>5 min</option>
                    <option value={10}>10 min</option>
                    <option value={15}>15 min</option>
                  </select>
                </label>
              </div>
              <label className="check">
                <input type="checkbox" checked={form.asap} onChange={set('asap')} />
                Post streamer clips as soon as they are ready (instead of waiting for the daily posting times above)
              </label>
              <div className="row wrap" style={{ gap: 12 }}>
                <label style={{ flex: '1 1 130px' }}>
                  Daily clips to cut
                  <input type="number" min="0" max="30" value={form.dailyCap} onChange={set('dailyCap')} />
                </label>
                <label style={{ flex: '1 1 140px' }}>
                  Smart buffer (max waiting)
                  <input type="number" min="0" max="50" value={form.bufferLimit} onChange={set('bufferLimit')} />
                </label>
                <label style={{ flex: '1 1 120px' }}>
                  Min score (0–100)
                  <input type="number" min="0" max="100" value={form.minScore} onChange={set('minScore')} />
                </label>
                <label style={{ flex: '1 1 120px' }}>
                  Max clips / segment
                  <input type="number" min="1" max="10" value={form.maxClipsPerSegment} onChange={set('maxClipsPerSegment')} />
                </label>
                <label style={{ flex: '0 1 100px' }}>
                  Min clip (s)
                  <input type="number" min="5" max="1195" value={form.minLen} onChange={set('minLen')} />
                </label>
                <label style={{ flex: '0 1 100px' }}>
                  Max clip (s)
                  <input type="number" min="10" max="1200" value={form.maxLen} onChange={set('maxLen')} />
                </label>
              </div>
              <p className="muted" style={{ margin: 0, fontSize: 12 }}>
                Smart buffer: Vexel cuts up to <strong>{form.dailyCap || '∞'}</strong> clips/day when live and automatically pauses recording once <strong>{form.bufferLimit || '∞'}</strong> ready videos are queued, so the channel never runs dry and never piles up dozens of videos early.
              </p>
              <div className="row wrap" style={{ gap: 12 }}>
                <label style={{ flex: '1 1 180px' }}>
                  Banner overlay (optional)
                  <select value={form.banner} onChange={set('banner')}>
                    <option value="">No banner</option>
                    {banners.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </label>
                <label style={{ flex: '1 1 180px' }}>
                  Uniqualize style preset
                  <select value={form.uqPreset} onChange={set('uqPreset')}>
                    <option value="">Default Vexel style</option>
                    {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
                <label style={{ flex: '1 1 150px' }}>
                  Language
                  <select value={form.language} onChange={set('language')}>
                    {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
              </div>
              <label>
                Clip instructions (optional)
                <input value={form.prompt} onChange={set('prompt')} placeholder="e.g. Focus on rage moments, funny fails, loud reactions" maxLength={300} />
              </label>
              <div className="row wrap" style={{ gap: 16 }}>
                <label className="check"><input type="checkbox" checked={form.recordOn} onChange={set('recordOn')} /> Record when live</label>
                <label className="check"><input type="checkbox" checked={form.editOn} onChange={set('editOn')} /> Auto-edit &amp; score clips</label>
                <label className="check"><input type="checkbox" checked={form.publishOn} onChange={set('publishOn')} /> Auto-publish to TikTok</label>
                <label className="check"><input type="checkbox" checked={form.extAuto} onChange={set('extAuto')} /> Let Firefox add-on press Post</label>
              </div>
            </>
          ) : (
            <>
              {form.mode === 'uploads' ? (
                <label>
                  YouTube channels to watch (comma or newline separated: @handles or URLs)
                  <textarea rows="3" value={form.channels} onChange={set('channels')} placeholder="@3blue1brown, @veritasium" required />
                </label>
              ) : (
                <label>
                  Niche / search topics (comma-separated, up to 5)
                  <input value={form.niche} onChange={set('niche')} placeholder={form.mode === 'ai' ? 'e.g. psychology facts, dark history' : 'e.g. GTA 6, space facts, podcast clips'} required />
                </label>
              )}
              <div className="row wrap" style={{ gap: 12 }}>
                <label style={{ flex: '2 1 200px' }}>
                  Daily posting times (24h, comma-separated)
                  <input value={form.times} onChange={set('times')} placeholder="12:00, 18:00, 21:00" />
                </label>
                <label style={{ flex: '1 1 140px' }}>
                  Language
                  <select value={form.language} onChange={set('language')}>
                    {LANGS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                </label>
                <label style={{ flex: '1 1 120px' }}>
                  Min score
                  <input type="number" min="0" max="100" value={form.minScore} onChange={set('minScore')} />
                </label>
              </div>
              <div className="row wrap" style={{ gap: 12 }}>
                <label style={{ flex: '1 1 180px' }}>
                  Banner overlay (optional)
                  <select value={form.banner} onChange={set('banner')}>
                    <option value="">No banner</option>
                    {banners.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </label>
                <label style={{ flex: '1 1 180px' }}>
                  Uniqualize preset (optional)
                  <select value={form.uqPreset} onChange={set('uqPreset')}>
                    <option value="">Off — standard Vexel style</option>
                    {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
                {form.mode !== 'ai' && (
                  <>
                    <label style={{ flex: '0 1 110px' }}>
                      Min clip (s)
                      <input type="number" min="5" max="1195" value={form.minLen} onChange={set('minLen')} />
                    </label>
                    <label style={{ flex: '0 1 110px' }}>
                      Max clip (s)
                      <input type="number" min="10" max="1200" value={form.maxLen} onChange={set('maxLen')} />
                    </label>
                  </>
                )}
              </div>
              <label>
                Custom AI instructions (optional)
                <input value={form.prompt} onChange={set('prompt')} placeholder="e.g. Keep hooks punchy under 3 seconds, no intros" maxLength={300} />
              </label>
              <label className="check">
                <input type="checkbox" checked={form.extAuto} onChange={set('extAuto')} />
                Let Firefox add-on press Post automatically at scheduled times
              </label>
            </>
          )}

          <div className="notice" style={{ display: 'grid', gap: 10, marginTop: 6 }}>
            <strong>Smart Pacing, Hands-Free Approval &amp; Cross-Posting</strong>
            <div className="row wrap" style={{ gap: 12 }}>
              <label style={{ flex: '1 1 150px' }}>
                Anti-spam jitter (± min)
                <input type="number" min="0" max="30" value={form.jitterMinutes} onChange={set('jitterMinutes')} />
              </label>
              <label style={{ flex: '1 1 180px' }}>
                Auto-approve score (0 = always ask in Telegram)
                <input type="number" min="0" max="100" value={form.autoApproveScore} onChange={set('autoApproveScore')} />
              </label>
            </div>
            <div className="row wrap" style={{ gap: 16 }}>
              <label className="check"><input type="checkbox" checked={form.warmupRamp} onChange={set('warmupRamp')} /> 7-day new-account warm-up ramp (2/day → 4/day → full)</label>
              {form.mode === 'streamers' && (
                <label className="check"><input type="checkbox" checked={form.vodFallback} onChange={set('vodFallback')} /> Offline VOD fallback (clip 1 VOD when buffer hits 0)</label>
              )}
            </div>
            {(ytAccounts.length > 0 || igAccounts.length > 0) && (
              <div style={{ display: 'grid', gap: 6 }}>
                <span className="muted" style={{ fontSize: 12 }}>Optional: cross-post the exact same clips to YouTube Shorts / Instagram Reels:</span>
                <div className="row wrap" style={{ gap: 12 }}>
                  {ytAccounts.map((c) => <label key={c.id} className="check"><input type="checkbox" checked={form.yt.includes(c.id)} onChange={() => patch({ yt: form.yt.includes(c.id) ? form.yt.filter((x) => x !== c.id) : [...form.yt, c.id] })} /> YouTube ({c.title})</label>)}
                  {igAccounts.map((c) => <label key={c.id} className="check"><input type="checkbox" checked={form.ig.includes(c.id)} onChange={() => patch({ ig: form.ig.includes(c.id) ? form.ig.filter((x) => x !== c.id) : [...form.ig, c.id] })} /> Instagram (@{c.username.replace(/^@/, '')})</label>)}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* STEP 4: AGENT & TELEGRAM BOT */}
        <section className="panel form">
          <h2>4. AI Agent &amp; Telegram Bot</h2>
          <label>
            Agent autonomy
            <select value={form.freedom} onChange={set('freedom')}>
              <option value="do">Does its own ideas and tells me</option>
              <option value="ask">Asks me first</option>
            </select>
          </label>

          <div className="notice" style={{ display: 'grid', gap: 8 }}>
            <div className="row wrap" style={{ alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <strong><Bot size={15} style={{ verticalAlign: 'text-bottom' }} aria-hidden="true" /> Optional: Dedicated Telegram Bot for this Channel</strong>
              <a className="button secondary small" href="https://t.me/BotFather" target="_blank" rel="noreferrer">
                <ExternalLink size={13} aria-hidden="true" /> Open @BotFather
              </a>
            </div>
            <div className="muted" style={{ fontSize: 13 }}>
              In @BotFather send <code>/newbot</code>, then paste these two lines, copy the token back here, and add the bot to your Telegram group:
            </div>
            <div className="row wrap" style={{ gap: 10, alignItems: 'center' }}>
              <span className="chip plain">Name: <strong>{botDisplay}</strong></span>
              <CopyButton text={botDisplay} />
              <span className="chip plain">Username: <strong>{suggestedBot}</strong></span>
              <CopyButton text={suggestedBot} />
            </div>
          </div>

          <label>
            Telegram Bot Token (optional — leave blank to speak through Chief)
            <input
              type="password"
              autoComplete="off"
              value={form.botToken}
              onChange={set('botToken')}
              placeholder="123456789:AAH… (Vexel auto-names & brands it on launch)"
            />
          </label>
        </section>

        <div className="row wrap" style={{ alignItems: 'center', gap: 12 }}>
          <button type="submit" disabled={launch.loading || !form.name.trim() || (!(form.browser === 'firefox' && form.openBrowser) && !form.account.trim())}>
            <Rocket size={16} aria-hidden="true" /> {launch.loading ? 'Launching channel…' : 'Launch Channel'}
          </button>
          <span className="muted">
            Creates the {form.mode === 'streamers' ? 'streamer cutters' : 'automation'}, channel agent, TikTok profile update, and Telegram bot wiring in one shot.
          </span>
        </div>
        <ErrorText error={launch.error} />
      </form>
    </>
  );
}
