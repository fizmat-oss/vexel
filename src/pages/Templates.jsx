import { useEffect, useState } from 'react';
import { Wand2, Clapperboard, FlaskConical } from 'lucide-react';
import { api, request } from '../api.js';
import { ErrorText, useAction } from '../ui.jsx';

const SHAPE = { short: 'Short', long: 'Long video' };
const PICTURES = { ai: 'AI pictures', real: 'Real photos + stock video', nasa: 'NASA photos', graphics: 'Drawn graphics' };
const summary = (m = {}) => [SHAPE[m.shape] || 'Short', m.styleText ? 'own picture style' : m.look, m.tone, PICTURES[m.pictures] || 'AI pictures', m.animate ? (m.animate === 1 ? 'every scene moves' : `1 in ${m.animate} scenes move`) : 'still pictures', m.every ? `new picture every ${m.every} s` : '', m.characters && 'same characters', m.sfx && 'sound effects'].filter(Boolean).join(' · ');

// Templates: a style you make many videos with. Copy one from any video, test it with a sample picture, then make videos.
export default function Templates() {
  const [list, setList] = useState(null);
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [file, setFile] = useState(null);
  const [stamp, setStamp] = useState(Date.now());
  const [testing, setTesting] = useState('');
  const [missing, setMissing] = useState({});
  const copy = useAction(), act = useAction();
  const load = () => api('/api/presets').then(setList);
  useEffect(() => { act.run(load); }, []);
  const extract = (e) => {
    e.preventDefault();
    copy.run(async () => {
      if (file) {
        const r = await request(`/api/templates/extract-file?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': file.type || 'video/mp4' }, body: file });
        if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Failed (${r.status})`);
      } else await api('/api/templates/extract', { body: { url, name } });
      setUrl(''); setName(''); setFile(null); e.target.reset();
      await load(); setMissing({}); setStamp(Date.now());
    });
  };
  const test = (id) => { setTesting(id); act.run(async () => { try { await api('/api/templates/test', { body: { id } }); setMissing((m) => ({ ...m, [id]: false })); setStamp(Date.now()); } finally { setTesting(''); } }); };
  const remove = (p) => confirm(`Delete the template "${p.name}"?`) && act.run(async () => setList(await api(`/api/presets?id=${p.id}`, { method: 'DELETE' })));
  return (
    <>
      <p className="muted">A template keeps a video's look: picture style, writing style, voice, tone, how often the picture changes, moving scenes, subtitles and music. Make one from any video below, or set up the AI video studio and press <strong>Save this look</strong>.</p>
      <form className="form panel" onSubmit={extract}>
        <h2><Wand2 size={18} aria-hidden="true" /> Copy a style from a video</h2>
        <label>Link (YouTube, TikTok, Instagram, Facebook, X, LinkedIn…)<input type="url" value={url} disabled={!!file} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" /></label>
        <label>or upload a video<input type="file" accept="video/*" onChange={(e) => setFile(e.target.files[0] || null)} /></label>
        <label>Name (optional)<input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="2D ancient humans" /></label>
        <span className="muted">Vexel watches the first two minutes: 6 frames give the picture style, the words give the writing style. Only the style is copied, never the content, people or characters.</span>
        <button disabled={copy.loading || (!url.trim() && !file)}>{copy.loading ? 'Reading the video… (a minute or two)' : 'Copy this style'}</button>
        <ErrorText error={copy.error} />
      </form>
      <ErrorText error={act.error} />
      {list && !list.length && <p className="muted">No templates yet.</p>}
      <div className="thumbs templates">
        {list?.map((p) => (
          <figure key={p.id} className="template">
            {missing[p.id] ? <div className="template-empty">No sample picture yet</div> : <img src={`/api/templates/image?id=${p.id}&v=${stamp}`} alt={`Sample picture of ${p.name}`} onError={() => setMissing((m) => ({ ...m, [p.id]: true }))} />}
            <figcaption>
              <strong>{p.name}</strong>
              <p className="muted">{summary(p.made)}</p>
              {p.made?.styleText && <p className="muted small-text">{p.made.styleText}</p>}
              {p.made?.from && <p className="muted small-text">Copied from {p.made.from}</p>}
              <div className="filters">
                <a className="button small" href={`#/studio?template=${p.id}`}><Clapperboard size={14} aria-hidden="true" /> Make a video</a>
                <button type="button" className="secondary small" disabled={!!testing} onClick={() => test(p.id)}><FlaskConical size={14} aria-hidden="true" /> {testing === p.id ? 'Drawing…' : 'Test style'}</button>
                <button type="button" className="secondary small" onClick={() => remove(p)}>Delete</button>
              </div>
            </figcaption>
          </figure>
        ))}
      </div>
    </>
  );
}
