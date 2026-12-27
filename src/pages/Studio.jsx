import { useEffect, useState } from 'react';
import { Sparkles, Lightbulb, Undo2, RefreshCw, Play, Upload as UploadIcon } from 'lucide-react';
import { api, request } from '../api.js';
import { ErrorText, useAction } from '../ui.jsx';
import Looks from '../Looks.jsx';
import { ClipOptions, StyleEditor, DEFAULT_OPTIONS, loadStyle, Job, ACTIVE, fxBody, ProjectFilter } from './Shorts.jsx';

export const DEFAULT_MADE = { shape: 'short', seconds: 40, tone: 'curious', look: 'cinematic', pictures: 'ai', voice: 'deep', facts: true, whoosh: true, quality: 'standard', every: 0, animate: 0, styleText: '', scriptStyle: '', characters: false, graphics: false, sfx: false, dialog: false, approve: false, resolution: '1080' };
const TONES = { curious: 'Curious', dramatic: 'Dramatic', calm: 'Calm documentary', funny: 'Funny', scary: 'Scary' };
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

// Voice, pictures, tone and style of an AI video. Used here and in Auto post (studio: options only a person at this page gets).
export function MadeOptions({ v, set, info, packs, studio }) {
  const f = (k) => (e) => set({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const long = studio && v.shape === 'long';
  return (
    <>
      {studio && <div className="row">
        <label>Format<select value={v.shape} onChange={(e) => set({ ...v, shape: e.target.value, seconds: e.target.value === 'long' ? 600 : 40 })}><option value="short">Short: vertical, up to 3 minutes</option><option value="long">Long video: 16:9, 2 to 60 minutes</option></select></label>
      </div>}
      <div className="row">
        {long
          ? <label>Length: {Math.round(v.seconds / 60)} min<input type="range" min="2" max="60" step="1" value={Math.round(v.seconds / 60)} onChange={(e) => set({ ...v, seconds: +e.target.value * 60 })} /></label>
          : <label>Length: {v.seconds} s<input type="range" min="15" max={studio ? 180 : 90} step="5" value={Math.min(v.seconds, 180)} onChange={(e) => set({ ...v, seconds: +e.target.value })} /></label>}
        <label>Tone<select value={v.tone} onChange={f('tone')}>{(info?.tones || []).map((t) => <option key={t} value={t}>{TONES[t] || t}</option>)}</select></label>
      </div>
      <div className="row">
        <label>Voice<select value={v.voice} onChange={f('voice')}>
          {Object.entries(info?.voices || {}).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          {packs.map((p) => <option key={p.id} value={`pack:${p.id}`}>My voice: {p.name}</option>)}
          <option value="windows">The computer's own voice (fast, robotic)</option>
        </select></label>
        <label>Pictures<select value={v.pictures} onChange={f('pictures')}>
          <option value="ai">Made by AI</option><option value="real">Real photos and stock video, AI for the rest</option>
          <option value="nasa">Real NASA photos, AI for the rest (space)</option><option value="graphics">Graphics drawn by code (no AI pictures)</option>
        </select></label>
      </div>
      {v.pictures !== 'graphics' && <div className="row">
        <label>AI picture style<select value={v.look} onChange={f('look')}>{Object.entries(info?.looks || {}).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label>Quality<select value={v.quality} onChange={f('quality')}>{Object.entries(info?.quality || { standard: 'Standard' }).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      </div>}
      {v.pictures !== 'graphics' && <div className="row">
        <label>New picture<select value={v.every} onChange={(e) => set({ ...v, every: +e.target.value })}><option value="0">With every sentence</option><option value="6">Every 6 seconds</option><option value="4">Every 4 seconds</option><option value="3">Every 3 seconds</option><option value="2">Every 2 seconds</option></select></label>
        <label>Moving scenes<select value={v.animate} onChange={(e) => set({ ...v, animate: +e.target.value })}><option value="0">Off: still pictures with a camera move</option><option value="1">Every picture moves</option><option value="2">1 in 2</option><option value="3">1 in 3</option><option value="5">1 in 5</option></select></label>
      </div>}
      {v.animate > 0 && v.pictures !== 'graphics' && <span className="muted">Moving scenes: NVIDIA's free video model when your key has it; otherwise Cloudflare's video model, which is <strong>paid</strong> on your Cloudflare account (about 3 cents a scene). With neither, scenes stay still pictures.</span>}
      <details className="fold" open={!!(v.styleText || v.scriptStyle)}>
        <summary>Own style (from a template, or write it)</summary>
        <label>Picture style<textarea rows="2" maxLength={400} value={v.styleText} onChange={f('styleText')} placeholder="2D flat cartoon, thick outlines, muted earth colors, cave light" /><span className="muted">Used instead of the AI picture style above.</span></label>
        <label>Writing style<textarea rows="2" maxLength={600} value={v.scriptStyle} onChange={f('scriptStyle')} placeholder="Second person, short punchy sentences, a question every few lines, ends on a twist" /></label>
      </details>
      <label className="check"><input type="checkbox" checked={v.facts} onChange={f('facts')} /> Take the facts from Wikipedia and check them</label>
      <label className="check"><input type="checkbox" checked={v.characters} onChange={f('characters')} /> Same characters in every scene (a character sheet first)</label>
      <label className="check"><input type="checkbox" checked={v.graphics} onChange={f('graphics')} /> Motion graphics: dates, numbers and places on screen</label>
      <label className="check"><input type="checkbox" checked={v.sfx} onChange={f('sfx')} /> Sound effects that fit the scenes</label>
      <label className="check"><input type="checkbox" checked={v.dialog} onChange={f('dialog')} /> Characters speak in their own voices</label>
      <label className="check"><input type="checkbox" checked={v.whoosh} onChange={f('whoosh')} /> Whoosh sound when the picture changes</label>
      {studio && <>
        <label className="check"><input type="checkbox" checked={v.approve} onChange={f('approve')} /> Let me check the script and the pictures before the video is made</label>
        <label>Final size<select value={v.resolution} onChange={f('resolution')}><option value="1080">1080p (normal)</option><option value="2k">2K (sharper on YouTube)</option><option value="4k">4K (big file, slow)</option></select></label>
      </>}
    </>
  );
}

export function useStudio() {
  const [x, setX] = useState({ info: null, packs: [], banners: [], seconds: [], tracks: [] });
  useEffect(() => {
    const put = (k, p) => p.then((d) => setX((o) => ({ ...o, [k]: d })), () => {});
    put('info', api('/api/studio')); put('packs', api('/api/voices/packs').catch(() => [])); put('banners', api('/api/banners'));
    put('seconds', api('/api/under').then((d) => d.videos.filter((y) => y.status === 'done'))); put('tracks', api('/api/music').then((d) => d.tracks.filter((y) => y.status === 'done' && !y.daily)));
  }, []);
  return x;
}

const shotUrl = (job, file) => `/api/studio/shot?id=${job.id}&file=${encodeURIComponent(file)}`;
function Shot({ job, s, small }) {
  if (!s) return <div className="shot card-shot">…</div>;
  if (s.kind === 'card') return <div className="shot card-shot"><span>{s.text}</span></div>;
  return s.kind === 'video'
    ? <video className="shot" src={shotUrl(job, s.file)} muted loop playsInline autoPlay={!small} preload="metadata" />
    : <img className="shot" src={shotUrl(job, s.file)} alt={s.prompt || ''} loading="lazy" />;
}

// Stop 1: the script (and the characters) before the voice is made. Every line can be changed or removed.
function ScriptCheck({ job, refresh }) {
  const [lines, setLines] = useState(job.script.scenes);
  const act = useAction();
  const put = (i, k, val) => setLines(lines.map((x, j) => (j === i ? { ...x, [k]: val } : x)));
  return (
    <div className="studio-step">
      <h3>Check the script</h3>
      {job.cast?.length > 0 && <div className="cast">{job.cast.map((c) => <figure key={c.name}>{c.file && <img src={shotUrl(job, c.file)} alt={`Character sheet: ${c.name}`} />}<figcaption><strong>{c.name}</strong><span className="muted">{c.look}</span></figcaption></figure>)}</div>}
      <ol className="script-lines">
        {lines.map((x, i) => (
          <li key={i}>
            <textarea rows="2" value={x.say} onChange={(e) => put(i, 'say', e.target.value)} aria-label={`Line ${i + 1}`} />
            <input value={x.show} onChange={(e) => put(i, 'show', e.target.value)} aria-label={`Picture of line ${i + 1}`} placeholder="What the picture shows" />
            <button type="button" className="look-x" aria-label={`Remove line ${i + 1}`} onClick={() => setLines(lines.filter((_, j) => j !== i))}>×</button>
          </li>
        ))}
      </ol>
      <ErrorText error={act.error} />
      <button disabled={act.loading} onClick={() => act.run(async () => { await api('/api/studio/resume', { body: { id: job.id, scenes: lines } }); await refresh(); })}><Play size={15} aria-hidden="true" /> Continue: make the voice and pictures</button>
    </div>
  );
}

// The scene editor: a timeline of scenes; pick one to make it again, move it, frame it, or use your own picture.
function SceneEditor({ job, refresh }) {
  const [sel, setSel] = useState(0);
  const [prompt, setPrompt] = useState(job.scenes[0]?.show || '');
  const act = useAction();
  const s = job.scenes[Math.min(sel, job.scenes.length - 1)], busy = ACTIVE.includes(job.status), waiting = job.status === 'waiting';
  const pick = (i) => { setSel(i); setPrompt(job.scenes[i].show); };
  const edit = (body) => act.run(async () => { await api('/api/studio/scene', { body: { id: job.id, scene: sel, ...body } }); await refresh(); });
  const upload = (file) => act.run(async () => {
    const r = await request(`/api/studio/shot?id=${job.id}&scene=${sel}`, { method: 'POST', headers: { 'Content-Type': file.type || 'application/octet-stream' }, body: file });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Upload failed');
    await refresh();
  });
  return (
    <div className="studio-step">
      <h3>{waiting ? 'Check the pictures' : 'Scene editor'} <span className="muted">{job.scenes.length} scenes</span></h3>
      <div className="timeline" role="listbox" aria-label="Scenes">
        {job.scenes.map((x, i) => (
          <button key={i} type="button" role="option" aria-selected={i === sel} className={i === sel ? 'on' : ''} style={{ flexGrow: Math.max(0.3, x.end - x.start) }} title={`${i + 1}. ${x.say}`} onClick={() => pick(i)}>
            <Shot job={job} s={x.shots?.[0]} small /><span>{i + 1}</span>
          </button>
        ))}
      </div>
      {s && (
        <div className="scene-edit">
          <div className="scene-shots">{(s.shots || []).map((x, k) => <Shot key={k} job={job} s={x} />)}</div>
          <div className="form compact">
            <p><strong>Scene {sel + 1}</strong> <span className="muted">{mmss(s.start)}–{mmss(s.end)} · {(s.end - s.start).toFixed(1)} s{s.speaker && s.speaker !== 'narrator' ? ` · ${s.speaker}` : ''}{s.graphic ? ` · on screen: ${s.graphic}` : ''}</span></p>
            <p>“{s.say}”</p>
            {s.shots?.[0]?.credit && <p className="muted">{s.shots[0].credit}</p>}
            <label>Picture prompt<textarea rows="3" maxLength={500} value={prompt} onChange={(e) => setPrompt(e.target.value)} /></label>
            <div className="filters">
              <button type="button" className="small" disabled={busy || act.loading} onClick={() => edit({ action: 'redo', prompt })}><RefreshCw size={14} aria-hidden="true" /> Make it again</button>
              {job.made.pictures !== 'graphics' && <button type="button" className="secondary small" disabled={busy || act.loading} onClick={() => edit({ action: 'animate', prompt })}>Make it move</button>}
              <button type="button" className="secondary small" disabled={busy || act.loading || !s.history?.length} onClick={() => edit({ action: 'undo' })}><Undo2 size={14} aria-hidden="true" /> Undo</button>
              <label className="secondary small file-btn"><UploadIcon size={14} aria-hidden="true" /> My own picture or video<input type="file" accept="image/jpeg,image/png,image/webp,video/*" disabled={busy || act.loading} onChange={(e) => e.target.files[0] && upload(e.target.files[0])} /></label>
            </div>
            <div className="row">
              <label>Camera<select value={s.framing || 'auto'} disabled={busy} onChange={(e) => edit({ action: 'framing', framing: e.target.value })}><option value="auto">Auto</option><option value="in">Zoom in</option><option value="out">Zoom out</option><option value="pan">Pan</option><option value="still">Still</option></select></label>
              {sel > 0 && <div className="time-step"><span>Starts</span><button type="button" className="secondary small" disabled={busy} onClick={() => edit({ action: 'timing', delta: -0.5 })} aria-label="Start half a second earlier">−</button><strong>{s.start.toFixed(1)} s</strong><button type="button" className="secondary small" disabled={busy} onClick={() => edit({ action: 'timing', delta: 0.5 })} aria-label="Start half a second later">+</button></div>}
            </div>
          </div>
        </div>
      )}
      <ErrorText error={act.error} />
      {(waiting || job.dirty) && !busy && <button disabled={act.loading} onClick={() => act.run(async () => { await api('/api/studio/resume', { body: { id: job.id } }); await refresh(); })}><Play size={15} aria-hidden="true" /> {waiting ? 'Make the video' : 'Render again with my changes'}</button>}
    </div>
  );
}

// What only AI videos have: the approval stops, the scene editor, and Continue after a restart.
function StudioExtras({ job, refresh }) {
  const act = useAction();
  const stuck = job.status === 'error' && /Continue/.test(job.error || '');
  return (
    <>
      {job.status === 'waiting' && job.phase === 'script' && <ScriptCheck job={job} refresh={refresh} />}
      {job.scenes?.length > 0 && job.phase !== 'script' && ['waiting', 'done', 'error', 'queued', 'making'].includes(job.status) && job.scenes.some((x) => x.shots?.length) && <SceneEditor job={job} refresh={refresh} />}
      {stuck && <button className="small" disabled={act.loading} onClick={() => act.run(async () => { await api('/api/studio/resume', { body: { id: job.id } }); await refresh(); })}>Continue</button>}
      <ErrorText error={act.error} />
    </>
  );
}

export default function Studio({ params }) {
  const like = params.get('like'); // "Ideas like it" on Home: new ideas next to the best video so far
  const [topic, setTopic] = useState(params.get('topic') || like || '');
  const [own, setOwn] = useState(false);
  const [script, setScript] = useState('');
  const [made, setMade] = useState(DEFAULT_MADE);
  const [opts, setOpts] = useState({ ...DEFAULT_OPTIONS, format: 'crop', hook: 'start', language: 'en', fx: { ...DEFAULT_OPTIONS.fx, bar: true } });
  const [style, setStyle] = useState(loadStyle);
  const [ideas, setIdeas] = useState([]);
  const [jobs, setJobs] = useState(null);
  const [project, setProject] = useState('');
  const [show, setShow] = useState('');
  const [template, setTemplate] = useState('');
  const s = useStudio(), act = useAction(), think = useAction();
  const load = () => api('/api/shorts').then((l) => setJobs(l.filter((j) => j.made)));
  const getIdeas = (t) => think.run(async () => setIdeas((await api('/api/studio/ideas', { body: { niche: t } })).ideas));
  const useLook = (p) => { setStyle({ ...style, ...p.style }); setOpts({ ...opts, ...p.opts, format: 'crop' }); if (p.made) setMade({ ...DEFAULT_MADE, ...made, ...p.made }); };
  useEffect(() => {
    act.run(load);
    if (like) getIdeas(like);
    const t = params.get('template'); // "Make a video" on the Templates page
    if (t) api('/api/presets').then((l) => { const p = l.find((x) => x.id === t); if (p) { useLook(p); setTemplate(p.name); } }, () => {});
  }, []);
  const active = jobs?.some((j) => ACTIVE.includes(j.status));
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(() => load().catch(() => {}), 4000);
    return () => clearInterval(t);
  }, [active]);
  const send = (t, words) => {
    const { split, fx, count, length, ...rest } = opts;
    return api('/api/studio', { body: { ...rest, project, under: JSON.stringify(split.id ? split : null), fx: JSON.stringify(fxBody(fx)), style: JSON.stringify(style), made: { ...made, topic: t, script: words } } });
  };
  const all = () => act.run(async () => { for (const i of ideas) await send(i, ''); setIdeas([]); await load(); });
  const start = (e) => {
    e.preventDefault();
    act.run(async () => {
      await send(topic, own ? script : '');
      setTopic(''); setScript('');
      await load();
    });
  };
  const long = made.shape === 'long';
  return (
    <>
      <p className="muted">Write a topic and get an original video: AI writes the script from Wikipedia facts, a narrator reads it, every scene gets its own picture (or moving clip), and subtitles, music and effects go on top. Nothing is taken from other creators. {template && <span className="pill">Template: {template}</span>} <a href="#/templates">Templates →</a></p>
      <form className="cols shorts-setup" onSubmit={start}>
        <div className="form">
          <label>Topic<input value={topic} onChange={(e) => setTopic(e.target.value)} maxLength={300} placeholder={long ? 'The rise and fall of the Roman Empire' : 'Why it rains diamonds on Neptune'} required={!own} /></label>
          <div className="filters">
            <button type="button" className="secondary small" disabled={think.loading || !topic.trim()} onClick={() => getIdeas(topic)}><Lightbulb size={15} aria-hidden="true" /> {think.loading ? 'Thinking…' : 'Ideas about this'}</button>
            <button type="button" className={`chip-btn ${own ? 'on' : ''}`} aria-pressed={own} onClick={() => setOwn(!own)}>Use my own script</button>
          </div>
          <ErrorText error={think.error} />
          {ideas.length > 0 && <div className="filters"><span className="muted">Press one to use it, or</span><button type="button" className="secondary small" disabled={act.loading} onClick={() => confirm(`Make ${ideas.length} videos, one after another? Each takes 15–30 minutes.`) && all()}>Make all {ideas.length}</button></div>}
          {ideas.length > 0 && <div className="idea-list">{ideas.map((i) => <button key={i} type="button" className="chip-btn" onClick={() => { setTopic(i); setIdeas([]); }}>{i}</button>)}</div>}
          {own && <label>Your script<textarea rows="7" maxLength={long ? 60000 : 4000} value={script} onChange={(e) => setScript(e.target.value)} required placeholder="The exact words the narrator says. AI only adds the pictures and title." /></label>}
          <MadeOptions v={made} set={setMade} info={s.info} packs={s.packs} studio />
          <label>Project (optional)<input list="studio-projects" value={project} maxLength={40} onChange={(e) => setProject(e.target.value)} placeholder="Ancient history series" />
            <datalist id="studio-projects">{[...new Set((jobs || []).map((j) => j.project).filter(Boolean))].map((p) => <option key={p} value={p} />)}</datalist></label>
          <button disabled={act.loading || (!topic.trim() && !(own && script.trim()))}><Sparkles size={16} aria-hidden="true" /> {act.loading ? 'Starting…' : 'Make the video'}</button>
          <span className="muted">{long ? 'A long video takes hours on this PC (the voice and pictures of every scene).' : 'Takes about 15–30 minutes on this PC'}; you can leave this page, but keep Vexel running. Keep VoiceStudio open.</span>
          <ErrorText error={act.error} />
        </div>
        <section>
          <h2>Subtitles and look</h2>
          <Looks value={{ style, opts, made }} use={useLook} />
          <StyleEditor s={style} set={setStyle} />
          <div className="form"><ClipOptions v={opts} set={setOpts} seconds={s.seconds} banners={s.banners} tracks={s.tracks} made /></div>
        </section>
      </form>
      {jobs && !jobs.length && <p className="muted">Your AI videos will appear here.</p>}
      {jobs && <ProjectFilter jobs={jobs} value={show} set={setShow} />}
      {jobs?.filter((j) => ACTIVE.includes(j.status) && j.script && !j.scenes).map((j) => <section key={`s${j.id}`} className="panel"><h2>Script: {j.script.title}</h2><ol>{j.script.scenes.map((x, i) => <li key={i}>{x.say}</li>)}</ol></section>)}
      {jobs?.filter((j) => !show || j.project === show).map((j) => <Job key={j.id} job={j} style={style} opts={opts} refresh={load}><StudioExtras job={j} refresh={load} /></Job>)}
    </>
  );
}
