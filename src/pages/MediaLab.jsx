import { useEffect, useState } from 'react';
import { api, fmt } from '../api.js';
import { CopyButton, ErrorText, useAction } from '../ui.jsx';

const KINDS = { video: 'Video', audio: 'Audio', image: 'Picture', transcript: 'Transcript' };
const ts = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// Media Lab: read a post, get its subtitles, download it, or turn its speech into a transcript.
export default function MediaLab() {
  const [url, setUrl] = useState('');
  const [lang, setLang] = useState('en');
  const [post, setPost] = useState(null);
  const [subs, setSubs] = useState(null);
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState('');
  const act = useAction();
  const load = () => api('/api/media').then(setItems);
  useEffect(() => { load().catch(() => {}); }, []);
  const working = items.some((x) => x.status === 'working');
  useEffect(() => {
    if (!working) return undefined;
    const t = setInterval(() => load().catch(() => {}), 4000);
    return () => clearInterval(t);
  }, [working]);
  const read = () => act.run(async () => { setSubs(null); setPost(await api('/api/media/read', { body: { url } })); });
  const subtitles = () => act.run(async () => { setPost(null); setSubs(await api('/api/media/subtitles', { body: { url, lang } })); });
  const start = (kind) => act.run(async () => setItems(await api('/api/media', { body: { url, kind } })));
  const transcriptText = (x) => x.transcript.map((s) => `[${ts(s.start)}] ${s.speaker ? `${s.speaker}: ` : ''}${s.text}`).join('\n');
  return (
    <>
      <p className="muted">Paste a link from YouTube, TikTok, Instagram, Facebook, X, LinkedIn, Twitch, Kick, Vimeo, Reddit, Threads or Bluesky. Reading a post and its subtitles is instant; downloads and transcripts run in the background. Only download what you own or may reuse.</p>
      <div className="form panel">
        <label>Link<input type="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.tiktok.com/@someone/video/…" /></label>
        <div className="filters">
          <button type="button" disabled={act.loading || !url.trim()} onClick={read}>Read the post</button>
          <label className="inline">Subtitles in<select value={lang} onChange={(e) => setLang(e.target.value)}>{['en', 'es', 'ru', 'hy', 'de', 'fr', 'pt', 'it', 'hi', 'ar', 'tr', 'uk', 'ja', 'ko', 'zh'].map((l) => <option key={l}>{l}</option>)}</select></label>
          <button type="button" className="secondary" disabled={act.loading || !url.trim()} onClick={subtitles}>Get subtitles</button>
        </div>
        <div className="filters">
          {['video', 'audio', 'image'].map((k) => <button key={k} type="button" className="secondary small" disabled={act.loading || !url.trim()} onClick={() => start(k)}>Download {KINDS[k].toLowerCase()}</button>)}
          <button type="button" className="secondary small" disabled={act.loading || !url.trim()} onClick={() => start('transcript')}>Transcribe (with speakers)</button>
        </div>
        {act.loading && <p className="muted" role="status"><span className="spinner" aria-hidden="true" /> Working…</p>}
        <ErrorText error={act.error} />
      </div>
      {post && (
        <section className="panel post-card">
          {post.thumbnail && <img src={post.thumbnail} alt="" referrerPolicy="no-referrer" />}
          <div>
            <h2>{post.title || 'Untitled post'}</h2>
            <p className="muted">{post.author}{post.site && ` · ${post.site}`}{post.date && ` · ${post.date}`}{post.duration ? ` · ${ts(post.duration)}` : ''}</p>
            <p className="stats">{[['views', post.views], ['likes', post.likes], ['comments', post.comments], ['reposts', post.reposts]].filter(([, v]) => v != null).map(([k, v]) => <span key={k}><strong>{fmt(v)}</strong> {k}</span>)}</p>
            {post.description && <p className="pre">{post.description}</p>}
            {post.tags?.length > 0 && <p className="muted">{post.tags.map((t) => `#${t}`).join(' ')}</p>}
            {(post.subtitles.length > 0 || post.autoSubtitles.length > 0) && <p className="muted">Subtitles: {post.subtitles.join(', ') || 'none'} · automatic: {post.autoSubtitles.slice(0, 12).join(', ') || 'none'}</p>}
            <CopyButton text={[post.title, post.description].filter(Boolean).join('\n\n')} />
          </div>
        </section>
      )}
      {subs && (
        <section className="panel">
          <h2>Subtitles ({subs.language}) <CopyButton text={subs.text} /></h2>
          <p className="pre">{subs.text}</p>
        </section>
      )}
      {items.length > 0 && (
        <section className="panel">
          <h2>Downloads and transcripts</h2>
          <ul className="list">
            {items.map((x) => (
              <li key={x.id} className="media-item">
                <div>
                  <strong>{x.title || x.url}</strong> <span className="pill">{KINDS[x.kind]}</span>
                  <p className="muted">{x.status === 'working' ? <><span className="spinner" aria-hidden="true" /> {x.step}</> : x.status === 'error' ? <span className="error">{x.error}</span> : `${x.author || ''}${x.size ? ` · ${(x.size / 1e6).toFixed(1)} MB` : ''}`}</p>
                  {open === x.id && x.transcript && (
                    <div className="transcript">
                      {x.guessed && <p className="muted">Speakers are guessed by the AI from the words, not from the voices.</p>}
                      <CopyButton text={transcriptText(x)} />
                      {x.transcript.map((s, i) => <p key={i}><span className="muted">{ts(s.start)}</span> {s.speaker && <strong>{s.speaker}: </strong>}{s.text}</p>)}
                    </div>
                  )}
                </div>
                <div className="actions">
                  {x.status === 'done' && x.kind !== 'transcript' && <a href={`/api/media/file?id=${x.id}&download=1`}>Save</a>}
                  {x.status === 'done' && x.transcript && <button type="button" className="link" onClick={() => setOpen(open === x.id ? '' : x.id)}>{open === x.id ? 'Hide' : 'Show'} transcript</button>}
                  {x.status !== 'working' && <button type="button" className="link" onClick={() => act.run(async () => setItems(await api(`/api/media?id=${x.id}`, { method: 'DELETE' })))}>Delete</button>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
