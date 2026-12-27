import { useEffect, useState } from 'react';
import { MessageSquareText, Sparkles, Plus, Trash2, Send, Download, Link as LinkIcon, RefreshCw } from 'lucide-react';
import { api } from '../api.js';
import { ErrorText } from '../ui.jsx';
import { CARDS as STUDIO_CARDS } from '../../shared/satisfyingEngine.js';

const DEFAULT_CHAT = [
  { side: 'left', text: 'Did you really just quit your job without telling me?!' },
  { side: 'right', text: 'Wait before you freak out, look at my bank account' },
  { side: 'left', text: 'No way… how did you make that in one week?!' },
  { side: 'right', text: 'I finally launched that side project you told me to delete.' },
];

function RedditPreview({ form }) {
  const dark = form.theme !== 'light';
  return (
    <div className="fmt-phone-preview">
      <div className={`fmt-reddit-card ${dark ? 'dark' : 'light'}`}>
        <div className="fmt-rc-head">
          <span className="fmt-rc-avatar">r/</span>
          <div>
            <strong>{form.subreddit || 'r/AskReddit'}</strong>
            <div className="muted small">Posted by {form.author || 'u/anonymous'} · 4h ago</div>
          </div>
        </div>
        <h3>{form.title || 'Your Reddit story hook title appears here…'}</h3>
        <div className="fmt-rc-foot">
          <span>▲ {form.upvotes || '14.2k'}</span>
          <span>💬 {form.comments || '1.8k'}</span>
        </div>
      </div>
      <div className="fmt-pv-sub">VIRAL CAPTIONS POP HERE</div>
    </div>
  );
}

function ChatPreview({ form }) {
  return (
    <div className={`fmt-phone-preview fmt-chat-theme-${form.theme}`}>
      <div className="fmt-chat-win">
        <div className="fmt-chat-head">
          <span className="fmt-chat-av">{(form.contactName || 'A').charAt(0).toUpperCase()}</span>
          <div>
            <strong>{form.contactName || 'Alex'}</strong>
            <div className="muted small">{form.theme === 'whatsapp' ? 'online' : form.theme === 'discord' ? 'Direct Message' : 'iMessage'}</div>
          </div>
        </div>
        <div className="fmt-chat-msgs">
          {(form.messages || []).slice(-6).map((m, idx) => (
            <div key={idx} className={`fmt-bubble ${m.side}`}>{m.text || '…'}</div>
          ))}
        </div>
      </div>
    </div>
  );
}

export default function ViralFormats() {
  const [tab, setTab] = useState('reddit'); // 'reddit' | 'chat'
  const [items, setItems] = useState([]);
  const [splitVids, setSplitVids] = useState([]);
  const [redditUrl, setRedditUrl] = useState('');
  const [aiTopic, setAiTopic] = useState('');
  const [redditForm, setRedditForm] = useState({
    subreddit: 'r/TrueOffMyChest', author: 'u/throwaway9482',
    title: 'My boss tried to cancel my vacation at the airport, so I quit on speakerphone',
    body: 'I booked this trip six months ago and got written approval. While I was literally boarding the plane, my manager called screaming that I had to fly back for a Monday meeting. I put him on speaker so the whole gate could hear, told him I resign effective immediately, and turned on airplane mode.',
    upvotes: '24.8k', comments: '2.1k', theme: 'dark', voice: 'man', language: 'en',
    bgSource: 'studio:escape_pro', subAnim: 'pop',
  });
  const [chatForm, setChatForm] = useState({
    theme: 'imessage', contactName: 'Mom', leftVoice: 'woman', rightVoice: 'man',
    language: 'en', bgSource: 'studio:multiply', messages: DEFAULT_CHAT,
  });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const flash = (m) => { setNotice(m); setTimeout(() => setNotice((x) => (x === m ? '' : x)), 3500); };

  const load = async () => {
    try {
      const [f, u] = await Promise.all([api('/api/formats'), api('/api/under')]);
      setItems(f.items || []);
      setSplitVids((u.videos || []).filter((x) => x.status === 'done'));
    } catch (e) { setError(e.message); }
  };

  useEffect(() => { load(); }, []);
  const working = items.some((x) => x.status === 'queued' || x.status === 'working');
  useEffect(() => {
    if (!working) return undefined;
    const t = setInterval(load, 2500);
    return () => clearInterval(t);
  }, [working]);

  async function importReddit() {
    if (!redditUrl.trim()) return;
    setBusy(true); setError('');
    try {
      const r = await api('/api/formats/reddit-fetch', { body: { url: redditUrl } });
      setRedditForm((f) => ({ ...f, ...r }));
      flash('Imported Reddit post!');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function aiGenerate() {
    setBusy(true); setError('');
    try {
      const lang = tab === 'reddit' ? redditForm.language : chatForm.language;
      const r = await api('/api/formats/ai', { body: { kind: tab, topic: aiTopic, language: lang } });
      if (tab === 'reddit') setRedditForm((f) => ({ ...f, ...r }));
      else setChatForm((f) => ({ ...f, contactName: r.contactName || f.contactName, messages: r.messages?.length ? r.messages : f.messages }));
      flash('AI wrote a fresh viral script!');
    } catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }

  async function renderNow(e) {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      const payload = tab === 'reddit' ? { kind: 'reddit', ...redditForm } : { kind: 'chat', ...chatForm };
      await api('/api/formats', { body: payload });
      await load();
      flash('Render started — watch progress below!');
    } catch (err) { setError(err.message); }
    finally { setBusy(false); }
  }

  const BgSelect = ({ value, onChange }) => (
    <label>Background Satisfying Video
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <optgroup label="Satisfying Studio 1080p Physics Scenes">
          {STUDIO_CARDS.map((c) => <option key={c.id} value={`studio:${c.id}`}>{c.name}</option>)}
        </optgroup>
        {splitVids.length > 0 && (
          <optgroup label="Your Split Videos Library">
            {splitVids.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
          </optgroup>
        )}
      </select>
    </label>
  );

  return (
    <div className="fmt-page">
      <p className="muted">
        Generate high-retention faceless viral formats locally: <strong>Reddit Story Videos</strong> (animated Reddit card + TTS narration + captions over Satisfying physics loops) and <strong>Fake Text Chat Videos</strong> (iMessage, WhatsApp &amp; Discord themes with typing dots, dual AI voices, and pop/ding SFX).
      </p>

      <div className="filters" style={{ marginBottom: 14 }}>
        <button type="button" className={`chip-btn ${tab === 'reddit' ? 'on' : ''}`} onClick={() => setTab('reddit')}>
          <MessageSquareText size={14} /> Reddit Story Maker
        </button>
        <button type="button" className={`chip-btn ${tab === 'chat' ? 'on' : ''}`} onClick={() => setTab('chat')}>
          <MessageSquareText size={14} /> Fake Text Chat Studio
        </button>
      </div>

      <ErrorText error={error} />
      {notice && <p className="notice">{notice}</p>}

      <div className="fmt-layout">
        <form className="panel form" onSubmit={renderNow}>
          {/* AI SCRIPT WRITER BAR */}
          <div className="uq-subbox">
            <strong className="small">AI Script Generator (optional)</strong>
            <div className="row wrap">
              <input style={{ flex: 1 }} value={aiTopic} onChange={(e) => setAiTopic(e.target.value)}
                placeholder={tab === 'reddit' ? 'e.g. "petty revenge on noisy upstairs neighbor"' : 'e.g. "creepy wrong-number text with shocking plot twist"'} />
              <button type="button" className="secondary small" disabled={busy} onClick={aiGenerate}>
                <Sparkles size={14} /> AI Write {tab === 'reddit' ? 'Story' : 'Chat'}
              </button>
            </div>
          </div>

          {tab === 'reddit' ? (
            <>
              <div className="row wrap">
                <input style={{ flex: 1 }} value={redditUrl} onChange={(e) => setRedditUrl(e.target.value)} placeholder="Optional: paste https://reddit.com/r/... link to import" />
                <button type="button" className="secondary small" disabled={busy || !redditUrl.trim()} onClick={importReddit}>
                  <LinkIcon size={14} /> Import Reddit
                </button>
              </div>
              <div className="uq-grid">
                <label>Subreddit<input value={redditForm.subreddit} onChange={(e) => setRedditForm({ ...redditForm, subreddit: e.target.value })} /></label>
                <label>Author<input value={redditForm.author} onChange={(e) => setRedditForm({ ...redditForm, author: e.target.value })} /></label>
                <label>Upvotes<input value={redditForm.upvotes} onChange={(e) => setRedditForm({ ...redditForm, upvotes: e.target.value })} /></label>
                <label>Comments<input value={redditForm.comments} onChange={(e) => setRedditForm({ ...redditForm, comments: e.target.value })} /></label>
              </div>
              <label>Post Title (shown on animated Reddit card)
                <input required maxLength={200} value={redditForm.title} onChange={(e) => setRedditForm({ ...redditForm, title: e.target.value })} />
              </label>
              <label>Story Body (narrated with synced viral captions)
                <textarea required rows="5" maxLength={2600} value={redditForm.body} onChange={(e) => setRedditForm({ ...redditForm, body: e.target.value })} />
              </label>
              <div className="uq-grid">
                <label>Card Theme
                  <select value={redditForm.theme} onChange={(e) => setRedditForm({ ...redditForm, theme: e.target.value })}>
                    <option value="dark">Dark Mode</option><option value="light">Light Mode</option>
                  </select>
                </label>
                <label>Narrator Voice
                  <select value={redditForm.voice} onChange={(e) => setRedditForm({ ...redditForm, voice: e.target.value })}>
                    <option value="man">Young man</option><option value="deep">Deep narrator</option><option value="woman">Woman</option><option value="british">British man</option><option value="windows">Computer's voice (instant)</option>
                  </select>
                </label>
                <label>Caption Style
                  <select value={redditForm.subAnim} onChange={(e) => setRedditForm({ ...redditForm, subAnim: e.target.value })}>
                    <option value="pop">Word Pop</option><option value="karaoke">Karaoke</option><option value="word">One Word at a Time</option>
                  </select>
                </label>
                <BgSelect value={redditForm.bgSource} onChange={(bgSource) => setRedditForm({ ...redditForm, bgSource })} />
              </div>
            </>
          ) : (
            <>
              <div className="uq-grid">
                <label>Chat UI Theme
                  <select value={chatForm.theme} onChange={(e) => setChatForm({ ...chatForm, theme: e.target.value })}>
                    <option value="imessage">iMessage (iOS Dark)</option>
                    <option value="whatsapp">WhatsApp Dark</option>
                    <option value="discord">Discord DM</option>
                  </select>
                </label>
                <label>Contact Name<input value={chatForm.contactName} maxLength={32} onChange={(e) => setChatForm({ ...chatForm, contactName: e.target.value })} /></label>
                <label>Incoming (Left) Voice
                  <select value={chatForm.leftVoice} onChange={(e) => setChatForm({ ...chatForm, leftVoice: e.target.value })}>
                    <option value="woman">Woman</option><option value="man">Young man</option><option value="deep">Deep</option><option value="windows">Computer's voice</option>
                  </select>
                </label>
                <label>Your (Right) Voice
                  <select value={chatForm.rightVoice} onChange={(e) => setChatForm({ ...chatForm, rightVoice: e.target.value })}>
                    <option value="man">Young man</option><option value="woman">Woman</option><option value="deep">Deep</option><option value="windows">Computer's voice</option>
                  </select>
                </label>
                <div className="uq-full"><BgSelect value={chatForm.bgSource} onChange={(bgSource) => setChatForm({ ...chatForm, bgSource })} /></div>
              </div>

              <div className="uq-stack">
                <div className="row" style={{ justifyContent: 'space-between' }}>
                  <strong className="small">Messages ({chatForm.messages.length})</strong>
                  <button type="button" className="secondary small" onClick={() => setChatForm((f) => ({ ...f, messages: [...f.messages, { side: f.messages.at(-1)?.side === 'left' ? 'right' : 'left', text: '' }] }))}>
                    <Plus size={13} /> Add message
                  </button>
                </div>
                {chatForm.messages.map((m, idx) => (
                  <div key={idx} className="row" style={{ gap: 6 }}>
                    <select value={m.side} style={{ width: 105 }} onChange={(e) => setChatForm((f) => ({ ...f, messages: f.messages.map((x, j) => (j === idx ? { ...x, side: e.target.value } : x)) }))}>
                      <option value="left">Incoming</option><option value="right">Me</option>
                    </select>
                    <input style={{ flex: 1 }} value={m.text} maxLength={180} placeholder="Type message…"
                      onChange={(e) => setChatForm((f) => ({ ...f, messages: f.messages.map((x, j) => (j === idx ? { ...x, text: e.target.value } : x)) }))} />
                    {chatForm.messages.length > 2 && (
                      <button type="button" className="secondary small" onClick={() => setChatForm((f) => ({ ...f, messages: f.messages.filter((_, j) => j !== idx) }))}><Trash2 size={13} /></button>
                    )}
                  </div>
                ))}
              </div>
            </>
          )}

          <button type="submit" disabled={busy}>
            <Sparkles size={15} /> {busy ? 'Starting…' : `Render 1080p ${tab === 'reddit' ? 'Reddit Story' : 'Fake Text Chat'} Video`}
          </button>
        </form>

        {/* LIVE MOCKUP PREVIEW */}
        <aside className="panel fmt-preview-col">
          <strong className="small" style={{ marginBottom: 8, display: 'block' }}>Live Visual Preview</strong>
          {tab === 'reddit' ? <RedditPreview form={redditForm} /> : <ChatPreview form={chatForm} />}
        </aside>
      </div>

      {/* RENDERED VIDEOS LIBRARY */}
      <section style={{ marginTop: 22 }}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 10 }}>
          <h2 style={{ margin: 0 }}>Rendered Viral Format Videos ({items.length})</h2>
          <button type="button" className="secondary small" onClick={load}><RefreshCw size={13} /> Refresh</button>
        </div>
        {items.length === 0 && <p className="muted">No videos generated here yet. Render a Reddit Story or Fake Text Chat above!</p>}
        <div className="shorts">
          {items.map((it) => (
            <figure key={it.id} className="panel" style={{ padding: 12 }}>
              {it.status === 'done'
                ? <video controls playsInline src={`/api/formats/video?id=${encodeURIComponent(it.id)}`} style={{ width: '100%', borderRadius: 10, background: '#000' }} />
                : <div className="video-wait">{it.status === 'error' ? it.error : (it.stage || 'Rendering…')}</div>}
              <figcaption style={{ marginTop: 8 }}>
                <div className="row wrap" style={{ gap: 6 }}>
                  <span className="pill">{it.kind === 'chat' ? `Chat (${it.theme})` : 'Reddit Story'}</span>
                  <strong>{it.name}</strong>
                </div>
                {it.status === 'done' && (
                  <p className="actions" style={{ marginTop: 8 }}>
                    <a href={`/api/formats/video?id=${encodeURIComponent(it.id)}`} download={`${it.name.replace(/[^\w -]/g, '').slice(0, 50) || 'viral'}.mp4`}><Download size={13} /> Download</a>
                    <button type="button" className="link" onClick={async () => { await api('/api/formats/to-post', { body: { id: it.id } }); flash('Sent to Posts queue for YT / TikTok / Reels!'); }}><Send size={13} /> Send to Posts</button>
                    <button type="button" className="link" onClick={async () => { if (confirm('Delete this video?')) { await api(`/api/formats?id=${encodeURIComponent(it.id)}`, { method: 'DELETE' }); load(); } }}>Delete</button>
                  </p>
                )}
              </figcaption>
            </figure>
          ))}
        </div>
      </section>
    </div>
  );
}
