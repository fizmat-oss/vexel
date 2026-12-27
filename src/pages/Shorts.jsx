import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { ErrorText, LazyVideo, useAction } from '../ui.jsx';
import Looks from '../Looks.jsx';
import { SplitCustom, strip, useSplitStyles } from './SplitVideos.jsx';
import { CARDS as STUDIO_CARDS } from '../../shared/satisfyingEngine.js';
import { MAX_CLIP, MIN_CLIP, clipLength } from '../../shared/clipLength.js';

const DEFAULT_STYLE = {
  font: 'Arial Black', size: 90, color: '#ffffff', highlight: '#ffe600', outline: '#000000', outlineWidth: 6, shadow: 2,
  position: 'middle', wordsPerLine: 3, uppercase: true, animation: 'pop', box: false,
};
const PRESETS = {
  Bounce: { font: 'Poppins ExtraBold', size: 110, color: '#ffffff', highlight: '#fff000', outlineWidth: 7, wordsPerLine: 3, uppercase: true, animation: 'pop', box: false },
  Hype: { font: 'Anton', size: 130, color: '#ffffff', highlight: '#ff3c3c', outlineWidth: 7, wordsPerLine: 2, uppercase: true, animation: 'pop', box: false },
  'One word': { font: 'Arial Black', size: 90, color: '#fff000', highlight: '#fff000', outline: '#000000', outlineWidth: 7, wordsPerLine: 1, uppercase: true, animation: 'pop', box: false, position: 'middle' }, // Arial Black has Cyrillic letters
  Clean: { font: 'Poppins ExtraBold', size: 84, color: '#ffffff', highlight: '#ffd76b', outlineWidth: 5, wordsPerLine: 4, uppercase: false, animation: 'highlight', box: false },
};
const FORMATS = [['blur', 'Full video + blurred background'], ['speaker', 'Smart Active Speaker (tracks who talks + 2-speaker split)'], ['zoom', 'Zoomed in + blurred background'], ['crop', 'Fill the screen, center'], ['left', 'Fill the screen, left side'], ['right', 'Fill the screen, right side'], ['split', 'Split: left half on top, right half below'], ['gameplay', 'Gameplay + facecam in the corner'], ['fit', 'Full video on black'], ['original', 'Keep original shape']];
const FONTS = ['Poppins ExtraBold', 'Anton', 'Archivo Black', 'Arial Black', 'Impact', 'Segoe UI Black', 'Arial', 'Verdana', 'Trebuchet MS', 'Comic Sans MS', 'Georgia'];
// Subtle's caption styles that suit talking heads on Windows (behind-the-speaker and music styles left out).
const SUBTLE = ['glide', 'glass', 'whisper', 'terminal', 'magazine', 'flip', 'cinema', 'accent', 'chip', 'title', 'hype', 'block', 'impact', 'bottom', 'stack', 'serif', 'shine', 'karaoke', 'sticker', 'ticket', 'highlighter', 'haiku', 'duo', 'editorial', 'newsroom', 'cards', 'punch', 'quiet'];
const LENGTHS = { '15-30': '15-30 s', '20-45': '20-45 s', '30-60': '30-60 s', '45-90': '45-90 s', '60-180': '1-3 min', '180-600': '3-10 min', '600-1200': '10-20 min' };
const clock = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
export const ACTIVE = ['uploading', 'queued', 'downloading', 'transcribing', 'choosing', 'making', 'rendering'];

export function loadStyle() {
  try { return { ...DEFAULT_STYLE, ...JSON.parse(localStorage.getItem('shortsStyle')) }; } catch { return DEFAULT_STYLE; }
}

// Approximate on-page preview of the burned-in subtitles (the real ones are drawn by ffmpeg/libass).
function Preview({ s }) {
  const words = ['This', 'changed', 'everything'].slice(0, Math.max(1, Math.min(3, s.wordsPerLine)));
  const stroke = s.box ? 'none' : `${s.outlineWidth * 0.35}px ${s.outline}`;
  return (
    <div className={`phone pos-${s.position}`} aria-label="Subtitle preview">
      <p style={{
        fontFamily: `'${s.font}', sans-serif`, fontWeight: 900, fontSize: s.size * 0.19, color: s.color,
        WebkitTextStroke: stroke, paintOrder: 'stroke fill', textShadow: s.shadow ? `${s.shadow}px ${s.shadow}px 0 rgba(0,0,0,.6)` : 'none',
        textTransform: s.uppercase ? 'uppercase' : 'none', background: s.box ? 'rgba(0,0,0,.6)' : 'none',
      }}>
        {words.map((w, i) => (
          <span key={w} style={i === 1 && s.animation !== 'none' ? { color: s.highlight, fontSize: s.animation === 'pop' ? '1.12em' : undefined } : undefined}>{w} </span>
        ))}
      </p>
    </div>
  );
}

export function StyleEditor({ s, set }) {
  const f = (k) => (e) => set({ ...s, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' || e.target.type === 'number' ? +e.target.value : e.target.value });
  return (
    <div className="style-editor">
      {s.subtle ? <div className="phone pos-middle"><p className="muted">Animated "{s.subtle}" captions<br />— <a href="https://subtle.refs.video" target="_blank" rel="noreferrer">see the styles</a></p></div> : <Preview s={s} />}
      <div className="form compact">
        <label>Animated captions (Subtle)
          <select value={s.subtle || ''} onChange={f('subtle')}>
            <option value="">Off: use the subtitles below</option>
            {SUBTLE.map((x) => <option key={x} value={x}>{x}</option>)}
          </select>
          {s.subtle && <span className="muted">Picks highlights by itself. Much slower: about 3–6 minutes more per clip. The hook title still uses the style below.</span>}
        </label>
        <div className="filters">{Object.entries(PRESETS).map(([n, p]) => <button key={n} type="button" className="chip-btn" onClick={() => set({ ...s, ...p })}>{n}</button>)}</div>
        <label>Font
          <input list="fonts" value={s.font} onChange={f('font')} />
          <datalist id="fonts">{FONTS.map((x) => <option key={x} value={x} />)}</datalist>
        </label>
        <label>Size: {s.size}<input type="range" min="40" max="160" value={s.size} onChange={f('size')} /></label>
        <div className="row">
          <label>Text<input type="color" value={s.color} onChange={f('color')} /></label>
          <label>Spoken word<input type="color" value={s.highlight} onChange={f('highlight')} /></label>
          <label>Outline<input type="color" value={s.outline} onChange={f('outline')} /></label>
        </div>
        <label>Outline thickness: {s.outlineWidth}<input type="range" min="0" max="14" value={s.outlineWidth} onChange={f('outlineWidth')} /></label>
        <div className="row">
          <label>Position
            <select value={s.position} onChange={f('position')}>
              <option value="top">Top</option><option value="middle">Middle</option><option value="bottom">Bottom</option>
            </select>
          </label>
          <label>Words at once
            <select value={s.wordsPerLine} onChange={f('wordsPerLine')}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n}>{n}</option>)}</select>
          </label>
          <label>Effect
            <select value={s.animation} onChange={f('animation')}>
              <option value="pop">Highlight + pop</option><option value="highlight">Highlight</option><option value="none">Plain</option>
            </select>
          </label>
        </div>
        <label className="check"><input type="checkbox" checked={s.uppercase} onChange={f('uppercase')} /> ALL CAPS</label>
        <label className="check"><input type="checkbox" checked={s.box} onChange={f('box')} /> Dark box behind text</label>
        <button type="button" className="secondary small" onClick={() => set(DEFAULT_STYLE)}>Reset style</button>
      </div>
    </div>
  );
}

export const DEFAULT_OPTIONS = { mode: 'smart', count: 6, length: '20-45', format: 'blur', language: '', hook: 'all', hookStyle: '', prompt: '', banner: '', uqPreset: '', split: { id: '', share: 50, place: 'bottom', volume: 0 }, fx: { pauses: false, zoom: false, speed: 1, bar: false, barColor: '#ffe600', music: '', musicVolume: 25 } };
export const fxBody = (x) => ({ ...DEFAULT_OPTIONS.fx, ...x, speed: +x.speed, musicVolume: +x.musicVolume });

// Quick lengths, or any shortest and longest from 0 to 20 minutes. v: "20-45" (seconds).
function ClipLength({ v, set }) {
  const [min, max] = clipLength(v);
  const pick = (a, b) => set(clipLength(`${Math.max(0, a)}-${b}`).join('-'));
  return (
    <fieldset><legend>Clip length: {clock(min)} to {clock(max)}</legend>
      <label>Quick choice
        <select value={LENGTHS[v] ? v : ''} onChange={(e) => set(e.target.value)}>{!LENGTHS[v] && <option value="">My own length</option>}{Object.entries(LENGTHS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </label>
      <label>Shortest: {clock(min)}<input type="range" min="0" max={MAX_CLIP} step="5" value={min} aria-valuetext={`${clock(min)} minutes`} onChange={(e) => pick(+e.target.value, Math.max(max, +e.target.value + MIN_CLIP))} /></label>
      <label>Longest: {clock(max)}<input type="range" min="0" max={MAX_CLIP} step="5" value={max} aria-valuetext={`${clock(max)} minutes`} onChange={(e) => pick(Math.min(min, +e.target.value - MIN_CLIP), +e.target.value)} /></label>
      {max > 180 && <span className="muted">The video must be longer than the clip. Over 3 minutes, YouTube shows it as a normal video, not a Short. Long clips take much longer to make and upload.</span>}
    </fieldset>
  );
}

// Part length in minutes, kept as the longest clip length ("55-60"): the server cuts by that one.
const PARTS = [30, 60, 90, 120, 180, 300, 600, 900, 1200];
function PartLength({ v, set }) {
  const max = clipLength(v)[1], value = PARTS.find((n) => n >= max) || 60;
  useEffect(() => { if (max !== value) set(`${value - MIN_CLIP}-${value}`); }, [max]);
  return <label>Each part is about<select value={value} onChange={(e) => set(`${e.target.value - MIN_CLIP}-${e.target.value}`)}>{PARTS.map((n) => <option key={n} value={n}>{clock(n)} minutes</option>)}</select>
    <span className="muted">Nothing is left out. Each part ends at the end of a sentence where possible, up to 50 parts.</span></label>;
}

// Every part of a whole video to TikTok: AI writes each text, then they go out in order.
const inAnHour = () => { const d = new Date(Date.now() + 3600000); return new Date(d - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };
function PostParts({ job }) {
  const [names, setNames] = useState([]);
  const [v, setV] = useState({ ext: [], first: inAnHour(), hours: 24, agree: false });
  const [done, setDone] = useState(0);
  const act = useAction();
  useEffect(() => { api('/api/accounts').then((d) => setNames(d.accounts.filter((a) => a.browser).map((a) => a.account)), () => {}); }, []);
  if (done) return <p className="notice">{done} parts are being written one by one. See them on the <a href="#/autopost">Posts</a> page.</p>;
  return (
    <form className="form compact" onSubmit={(e) => { e.preventDefault(); act.run(async () => setDone((await api('/api/posts/parts', { body: { ...v, job: job.id, first: +new Date(v.first) } })).count)); }}>
      <strong>Post all {job.clips.length} parts in order</strong>
      <div className="chips" role="group" aria-label="TikTok accounts">{names.map((n) => { const on = v.ext.includes(n); return <button key={n} type="button" className={`chip-btn ${on ? 'on' : ''}`} aria-pressed={on} onClick={() => setV({ ...v, ext: on ? v.ext.filter((x) => x !== n) : [...v.ext, n] })}>{n}</button>; })}</div>
      <div className="row wrap">
        <label>Part 1 goes out<input type="datetime-local" required value={v.first} onChange={(e) => setV({ ...v, first: e.target.value })} /></label>
        <label>Then one<select value={v.hours} onChange={(e) => setV({ ...v, hours: +e.target.value })}>{[[1, 'every hour'], [3, 'every 3 hours'], [6, 'every 6 hours'], [12, 'every 12 hours'], [24, 'every day'], [48, 'every 2 days']].map(([n, l]) => <option key={n} value={n}>{l}</option>)}</select></label>
      </div>
      <label className="check"><input type="checkbox" checked={v.agree} onChange={(e) => setV({ ...v, agree: e.target.checked })} /> <span>Let the extension press Post for me on every part. I agree to <a href="https://www.tiktok.com/legal/page/global/music-usage-confirmation/en" target="_blank" rel="noreferrer">TikTok's Music Usage Confirmation</a> for them, they are not ads, and I know TikTok may limit or ban accounts that post automatically.</span></label>
      <ErrorText error={act.error} />
      <div className="row"><button className="small" disabled={act.loading || !v.ext.length || !v.agree}>{act.loading ? 'Preparing…' : 'Write and schedule all parts'}</button></div>
    </form>
  );
}

function Effects({ v, set, tracks, made }) {
  const f = (k) => (e) => set({ ...v, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  return (
    <fieldset><legend>Effects</legend>
      <label className="check"><input type="checkbox" checked={v.pauses} onChange={f('pauses')} /> Cut out pauses</label>
      <label className="check"><input type="checkbox" checked={!!v.fillers} onChange={f('fillers')} /> Strip filler words <span className="muted">(um, uh, эээ, типа…)</span></label>
      <label className="check"><input type="checkbox" checked={!!v.studioSound} onChange={f('studioSound')} /> Studio Sound <span className="muted">(vocal denoise + EQ + compression)</span></label>
      <label className="check"><input type="checkbox" checked={!!v.loop} onChange={f('loop')} /> Seamless Infinite Loop <span className="muted">(tail-to-head crossfade)</span></label>
      <label className="check"><input type="checkbox" checked={!!v.emojis} onChange={f('emojis')} /> Auto contextual emojis <span className="muted">(pop badges on punch words)</span></label>
      <label className="check"><input type="checkbox" checked={!!v.sfx} onChange={f('sfx')} /> Auto punch SFX <span className="muted">(whoosh / pop / ding / boom)</span></label>
      {!made && <label className="check"><input type="checkbox" checked={v.zoom} onChange={f('zoom')} /> Punch-in zooms at new sentences</label>}
      <label className="check"><input type="checkbox" checked={v.bar} onChange={f('bar')} /> Progress bar on top {v.bar && <input type="color" aria-label="Bar color" value={v.barColor} onChange={f('barColor')} />}</label>
      <label>Speed: {(+v.speed).toFixed(2)}×<input type="range" min="1" max="1.5" step="0.05" value={v.speed} onChange={f('speed')} /></label>
      <label>Music under the voice
        <select value={v.music} onChange={f('music')}><option value="">No music</option><option value="daily">Scout's sound of the day (new every day; none until Scout makes one)</option>{tracks.length > 0 && <option value="random">Random for each clip</option>}{tracks.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
        <span className="muted"><a href="#/music">Make or upload music →</a></span>
      </label>
      {v.music && <label>Music volume: {v.musicVolume}%<input type="range" min="5" max="80" step="5" value={v.musicVolume} onChange={f('musicVolume')} /></label>}
    </fieldset>
  );
}

// Everything about how clips are made, except the subtitle style.
// made: options for AI videos, which are always one whole video.
// languageLabel: in automations it also decides which videos are taken.
export function ClipOptions({ v, set, seconds, banners, tracks = [], made, languageLabel, countLabel = 'How many clips', counts = [3, 4, 5, 6, 7, 8, 9, 10], modes }) {
  const f = (k) => (e) => set({ ...v, [k]: e.target.value }), split = v.split;
  const setSplit = (x) => set({ ...v, split: { ...split, ...x } });
  const styles = useSplitStyles();
  const [uqPresets, setUqPresets] = useState([]);
  useEffect(() => { api('/api/uq').then((d) => setUqPresets(d.presets || []), () => {}); }, []);
  const pickSplit = (id) => setSplit({ id, ...(id === 'custom' && !split.options && styles['rings-neon'] && { options: strip(styles[split.id] || styles['rings-neon']) }) });
  return (
    <>
      {modes && <label>How clips are picked
        <select value={v.mode || 'smart'} onChange={f('mode')}>
          <option value="fast">Fast: loud and lively moments, no AI (minutes)</option>
          <option value="smart">Smart: AI reads everything said</option>
          <option value="plus">Smart+: AI, then a second AI judges every opening and rewrites headlines</option>
          <option value="parts">Whole video: cut all of it into Part 1, 2, 3…</option>
        </select>
      </label>}
      {!made && modes && v.mode === 'parts' && <PartLength v={v.length} set={(length) => set({ ...v, length })} />}
      {!made && !(modes && v.mode === 'parts') && <>
        <label>{countLabel}
          <select value={v.count} onChange={(e) => set({ ...v, count: +e.target.value })}>{counts.map((n) => <option key={n}>{n}</option>)}</select>
        </label>
        <ClipLength v={v.length} set={(length) => set({ ...v, length })} />
      </>}
      <div className="row">
        {!made && <label>Frame
          <select value={v.format} onChange={f('format')}>
            {FORMATS.map(([x, l]) => <option key={x} value={x}>{l}</option>)}
          </select>
        </label>}
        <label>{languageLabel || 'Language'}
          <select value={v.language} onChange={f('language')}>
            <option value="">{languageLabel ? 'Any language' : 'Detect'}</option><option value="en">English</option><option value="es">Spanish</option><option value="ru">Russian</option><option value="hy">Armenian</option>
            <option value="de">German</option><option value="fr">French</option><option value="pt">Portuguese</option><option value="it">Italian</option><option value="hi">Hindi</option><option value="ar">Arabic</option><option value="tr">Turkish</option><option value="uk">Ukrainian</option>
          </select>
        </label>
      </div>
      <label>Hook headline
        <select value={v.hook} onChange={f('hook')}><option value="all">Whole clip</option><option value="start">First 3 seconds</option><option value="off">Off</option></select>
      </label>
      <label>Hook style
        <select value={v.hookStyle || ''} onChange={f('hookStyle')}><option value="">AI decides</option><option value="question">A question</option><option value="number">Starts with a number</option><option value="bold">A bold claim</option></select>
      </label>
      {!made && <label>AI focus prompt <span className="muted">(ClipAnything — optional; spoken "clip that / клипни" is auto-bookmarked)</span>
        <input value={v.prompt || ''} maxLength={300} onChange={f('prompt')} placeholder='e.g. "Find funny rages, clutches, or advice about money"' />
      </label>}
      <fieldset><legend>Split screen</legend>
        <label>Second video (satisfying, gameplay…)
          <select value={split.id} onChange={(e) => pickSplit(e.target.value)}>
            <option value="">Off</option>
            <option value="auto">Matched to each clip (a new scene for every clip, in your banner's colours)</option>
            <optgroup label="Physics Studio scenes (1080p, timed finale per clip)">
              {STUDIO_CARDS.map((c) => <option key={c.id} value={`studio:${c.id}`}>{c.name}</option>)}
            </optgroup>
            {Object.keys(styles).length > 0 && <optgroup label="Rings and growing ball (made for each clip, lasts the whole clip)">{Object.entries(styles).map(([k, x]) => <option key={k} value={k}>{x.label}</option>)}<option value="custom">Custom rings or ball…</option></optgroup>}
            {seconds.length > 0 && (
              <optgroup label="Your second videos library">
                <option value="random">Random from enabled pool</option>
                <option value="all">All enabled in round-robin (no repeats)</option>
                <option value="pick">Pick specific videos below…</option>
                {seconds.map((x) => <option key={x.id} value={x.id}>{x.name}{x.enabled === false ? ' (disabled)' : ''}</option>)}
              </optgroup>
            )}
          </select>
          <span className="muted"><a href="#/split">Open Satisfying Studio / upload videos →</a></span>
        </label>
        {split.id === 'pick' && (
          <div className="chips">
            {seconds.map((x) => {
              const ids = split.ids || [];
              const on = ids.includes(x.id);
              const toggle = () => setSplit({ ids: on ? ids.filter((id) => id !== x.id) : [...ids, x.id] });
              return (
                <button key={x.id} type="button" className={`chip-btn ${on ? 'on' : ''}`} onClick={toggle}>
                  {x.name}
                </button>
              );
            })}
          </div>
        )}
        {split.id === 'custom' && split.options && <SplitCustom value={split.options} onChange={(options) => setSplit({ options })} styles={styles} />}
        {split.id && (
          <div className="split-options">
            <div className={`split-demo ${split.place}`} aria-hidden="true"><span style={{ height: `${split.share}%` }}>Your video</span><span style={{ height: `${100 - split.share}%` }}>Second</span></div>
            <div className="form compact">
              <label>Your video takes: {split.share}%<input type="range" min="30" max="70" step="5" value={split.share} onChange={(e) => setSplit({ share: +e.target.value })} /></label>
              <label>Second video is<select value={split.place} onChange={(e) => setSplit({ place: e.target.value })}><option value="bottom">At the bottom</option><option value="top">At the top</option></select></label>
              <label>Its sound: {split.volume}%<input type="range" min="0" max="100" step="5" value={split.volume} onChange={(e) => setSplit({ volume: +e.target.value })} /></label>
            </div>
          </div>
        )}
      </fieldset>
      <label>Uniqualize Studio preset <span className="muted">(optional — overrides frame, subtitles &amp; effects)</span>
        <select value={v.uqPreset || ''} onChange={f('uqPreset')}>
          <option value="">Off — use Vexel frame &amp; subtitle settings below</option>
          {uqPresets.map((p) => <option key={p.id} value={p.id}>{p.name}{p.builtin ? ' (starter)' : ''}</option>)}
        </select>
        <span className="muted"><a href="#/uniqualize">Open Uniqualize Studio →</a></span>
      </label>
      <label>Banner
        <select value={v.banner} onChange={f('banner')}>
          <option value="">No banner</option>{banners.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <span className="muted"><a href="#/banners">Make or edit banners →</a></span>
      </label>
      <Effects v={{ ...DEFAULT_OPTIONS.fx, ...v.fx }} set={(x) => set({ ...v, fx: x })} tracks={tracks} made={made} />
    </>
  );
}

// Change one clip: its start/end, headline, title, subtitles, AND Text-Based Video Editor (click words to physically cut them out of the MP4).
function ClipEditor({ job, i, c, close, refresh }) {
  const [v, setV] = useState({ start: c.start, end: c.end, title: c.title, hook: c.hook || '', text: null });
  const [words, setWords] = useState([]);
  const [cutIdx, setCutIdx] = useState(() => new Set());
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api(`/api/shorts/text?id=${job.id}&clip=${i}`).then((d) => {
      setV((o) => ({ ...o, text: d.text }));
      const ws = d.words || [];
      setWords(ws);
      const existing = d.cutRanges || [];
      const init = new Set();
      ws.forEach((w, idx) => {
        const mid = (w.start + w.end) / 2;
        if (existing.some((r) => mid >= r.start && mid <= r.end)) init.add(idx);
      });
      setCutIdx(init);
    }, (e) => setError(e.message));
  }, []);
  const set = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const step = (k, n) => setV({ ...v, [k]: +Math.min(job.duration, Math.max(0, +v[k] + n)).toFixed(2) });
  const toggleWord = (idx) => setCutIdx((prev) => { const next = new Set(prev); next.has(idx) ? next.delete(idx) : next.add(idx); return next; });
  const markFillers = () => setCutIdx((prev) => { const next = new Set(prev); words.forEach((w, idx) => { if (w.filler) next.add(idx); }); return next; });
  const cutSec = [...cutIdx].reduce((sum, idx) => sum + Math.max(0, (words[idx]?.end || 0) - (words[idx]?.start || 0)), 0);
  const Time = ({ k, label }) => <div className="time-step"><span>{label}</span><button type="button" className="secondary small" onClick={() => step(k, -0.5)} aria-label={`${label} half a second earlier`}>−</button><strong>{(+v[k]).toFixed(1)} s</strong><button type="button" className="secondary small" onClick={() => step(k, 0.5)} aria-label={`${label} half a second later`}>+</button></div>;
  const save = async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const cutRanges = [...cutIdx].sort((a, b) => a - b).map((idx) => words[idx]).filter(Boolean).map((w) => ({ start: w.start, end: w.end }));
      await api('/api/shorts/clip', { body: { id: job.id, clip: i, ...v, start: +v.start, end: +v.end, cutRanges } });
      await refresh(); close();
    } catch (x) { setError(x.message); setBusy(false); }
  };
  return (
    <form className="form compact clip-editor" onSubmit={save}>
      {Time({ k: 'start', label: 'Start' })}{Time({ k: 'end', label: 'End' })}
      <span className="muted">{(v.end - v.start).toFixed(1)} s long{cutIdx.size > 0 ? ` · cutting ${cutIdx.size} word${cutIdx.size === 1 ? '' : 's'} (−${cutSec.toFixed(1)}s)` : ''}</span>
      <label>Headline<input value={v.hook} maxLength={60} onChange={set('hook')} /></label>
      <label>Title<input value={v.title} maxLength={100} onChange={set('title')} /></label>
      {words.length > 0 && (
        <div className="text-cut-box">
          <div className="row wrap" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
            <span className="small"><strong>Text-Based Video Cutter</strong> <span className="muted">(click words to cut them from the video)</span></span>
            <div className="row" style={{ gap: 6 }}>
              {words.some((w) => w.filler) && <button type="button" className="secondary small" onClick={markFillers}>Mark fillers</button>}
              {cutIdx.size > 0 && <button type="button" className="secondary small" onClick={() => setCutIdx(new Set())}>Restore all</button>}
            </div>
          </div>
          <div className="text-cut-words">
            {words.map((w, idx) => (
              <button key={idx} type="button" className={`tc-word ${cutIdx.has(idx) ? 'cut' : ''} ${w.filler ? 'filler' : ''}`} onClick={() => toggleWord(idx)}>
                {w.word}
              </button>
            ))}
          </div>
        </div>
      )}
      <label>Subtitles<textarea rows="4" value={v.text ?? ''} disabled={v.text === null} onChange={set('text')} /><span className="muted">Fix spelling mistakes here. To physically delete spoken words from the MP4, click the word pills above.</span></label>
      <ErrorText error={error} />
      <div className="row"><button className="small" disabled={busy || v.text === null}>{busy ? 'Saving…' : 'Save and render'}</button><button type="button" className="secondary small" onClick={close}>Cancel</button></div>
    </form>
  );
}

// The reviewer: a second AI reads the video's numbers and words and says what to fix before posting.
function Review({ job, refresh }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const r = job.review;
  const go = (effort) => { setBusy(effort); setError(''); api('/api/studio/review', { body: { id: job.id, effort } }).then(refresh, (e) => setError(e.message)).finally(() => setBusy('')); };
  return (
    <div className="review">
      <div className="filters">
        <button type="button" className="secondary small" disabled={!!busy} onClick={() => go('low')}>{busy === 'low' ? 'Reviewing…' : r ? 'Review again' : 'Review it'}</button>
        <button type="button" className="secondary small" disabled={!!busy} onClick={() => go('high')}>{busy === 'high' ? 'Reviewing every scene…' : 'Thorough review'}</button>
      </div>
      <ErrorText error={error} />
      {r && (
        <div className="review-out">
          <p><span className={`pill ${r.score >= 70 ? 'good' : r.score >= 45 ? 'ok' : 'bad'}`}>{r.score}</span> {r.verdict}</p>
          {r.good?.length > 0 && <ul className="good-list">{r.good.map((x) => <li key={x}>{x}</li>)}</ul>}
          {r.problems?.length > 0 && <ol className="problem-list">{r.problems.map((x, i) => <li key={i}><strong>{x.where}</strong>: {x.problem} <span className="muted">Fix: {x.fix}</span></li>)}</ol>}
          {r.titles?.length > 0 && <p className="muted">Better titles: {r.titles.join(' · ')}</p>}
        </div>
      )}
    </div>
  );
}

// Projects: a name on each video, and chips to show one project.
export function ProjectFilter({ jobs, value, set }) {
  const names = [...new Set(jobs.map((j) => j.project).filter(Boolean))];
  if (!names.length) return null;
  return <div className="filters"><span className="muted">Project</span>{['', ...names].map((n) => <button key={n || 'all'} type="button" className={`chip-btn ${value === n ? 'on' : ''}`} aria-pressed={value === n} onClick={() => set(n)}>{n || 'All'}</button>)}</div>;
}

export function Job({ job, style, opts, refresh, children }) {
  const { banner, format, hook, fx, uqPreset } = opts, under = opts.split.id ? opts.split : null;
  const [editing, setEditing] = useState(null);
  const [dubbingIdx, setDubbingIdx] = useState(null);
  const [dubCfg, setDubCfg] = useState({ lang: 'es', mode: 'subs', voice: 'man' });
  const [error, setError] = useState('');
  const act = (fn) => fn().then(refresh, (e) => setError(e.message));
  const busy = ACTIVE.includes(job.status);
  const ts = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  return (
    <section className="panel">
      <div className="job-head">
        <h2>{job.name} {job.project && <span className="pill">{job.project}</span>} {job.mode && job.mode !== 'smart' && <span className="pill">{{ fast: 'Fast', plus: 'Smart+', parts: 'Whole video in parts' }[job.mode]}</span>} {job.automation && <span className="pill">Automation: {job.automation}</span>} {job.uqPreset && <span className="pill">Uniqualize: {job.uqPreset}</span>} {job.banner && <span className="pill">Banner: {job.banner.name}</span>}</h2>
        <div className="row">
          {job.clips.length > 0 && !busy && (
            <button className="secondary small" onClick={() => act(() => api('/api/shorts/rerender', { body: { id: job.id, style, banner, format, hook, under, fx: fxBody(fx), uqPreset: uqPreset || '' } }))}>Re-do with current settings</button>
          )}
          {busy && job.status !== 'uploading' && <button className="secondary small" disabled={job.step === 'Stopping…'} onClick={() => confirm('Stop making this video? The work done so far is lost.') && act(() => api('/api/shorts/stop', { body: { id: job.id } }))}>Stop</button>}
          {!busy && <button className="secondary small" onClick={() => confirm('Delete this video and its clips?') && act(() => api(`/api/shorts?id=${job.id}`, { method: 'DELETE' }))}>Delete</button>}
        </div>
      </div>
      {busy && <p className="muted" role="status"><span className="spinner" aria-hidden="true" /> {job.step} {job.progress}</p>}
      {job.note && <p className="muted">{job.note}</p>}
      {job.credit && <p className="muted">{job.credit}</p>}
      {job.format === 'gameplay' && job.facecam === null && <p className="muted">No facecam was found, so the video fills the screen.</p>}
      {job.status === 'error' && <p className="error">{job.error}</p>}
      {job.status === 'waiting' && <p className="muted" role="status">{job.step}</p>}
      <ErrorText error={error} />
      {children}
      {job.clips.length > 0 && (
        <div className="shorts stagger">
          {job.clips.map((c, i) => (
            <figure key={i}>
              {c.version ? <LazyVideo controls src={`/api/shorts/file?id=${job.id}&clip=${i}&v=${c.version}`} /> : <div className="video-wait">Rendering…</div>}
              <figcaption>
                <div className="row"><span className={`pill ${c.score >= 70 ? 'good' : c.score >= 45 ? 'ok' : 'bad'}`}>{c.score}</span><strong>{c.title}</strong>{c.profanity?.found && <span className="pill ok" title={`Profanity detected: ${(c.profanity.words || []).join(', ')}`}>Profanity ({c.profanity.count})</span>}{c.adult18?.found && <span className="pill bad">18+</span>}</div>
                {c.hook && <p><span className="chip">{c.hook}</span> {c.category && c.category !== 'other' && <span className="muted">{c.category}</span>}</p>}
                <p className="muted">{ts(c.start)}–{ts(c.end)} · {Math.round(c.end - c.start)}s · {c.reason}</p>
                {c.signals && <p className="muted" title="What the AI picked on. Replayed: how much YouTube viewers replay this part.">AI {c.signals.ai}{c.signals.replay != null && ` · replayed ${Math.round(c.signals.replay * 100)}%`} · loud {c.signals.loud} · {c.signals.cuts} cuts
                  {c.signals.gapPercent != null && <span title="Long speech pauses reduce selection priority. Starting near a scene change adds two points. The original score stays unchanged.">
                    {' · '}{c.signals.gapPercent}% extended pauses{c.signals.cleanCut && ' · starts near a cut'}
                    {' · selection adjustment '}{c.signals.paceAdjustment > 0 ? '+' : ''}{c.signals.paceAdjustment}
                  </span>}
                </p>}
                {c.hashtags?.length > 0 && <p className="muted">{c.hashtags.map((h) => `#${h}`).join(' ')}</p>}
                {c.version && !busy && (
                  <p className="actions">
                    <a href={`/api/shorts/file?id=${job.id}&clip=${i}`} download={`${c.title.replace(/[^\w -]/g, '').slice(0, 60) || 'short'}.mp4`}>Download</a>
                    <button type="button" className="link" onClick={() => setEditing(editing === i ? null : i)}>Edit</button>
                    {(c.end - c.start) >= 15 && !c.seriesPart && (
                      <button type="button" className="link" onClick={() => act(() => api('/api/shorts/series', { body: { id: job.id, clip: i, parts: 3 } }))}>Split Part 1–3</button>
                    )}
                    <button type="button" className="link" onClick={() => act(() => api('/api/shorts/broll', { body: { id: job.id, clip: i, style: 'card' } }))}>+ AI B-Roll</button>
                    {!c.variantLabel && (
                      <button type="button" className="link" onClick={() => act(() => api('/api/shorts/hooks', { body: { id: job.id, clip: i } }))}>Hook Lab (×3)</button>
                    )}
                    <button type="button" className="link" onClick={() => setDubbingIdx(dubbingIdx === i ? null : i)}>Translate / Dub</button>
                    <a href={`#/autopost?clip=${job.id}:${i}`}>Write &amp; post with AI →</a>
                    <a href={`#/upload?clip=${job.id}:${i}&title=${encodeURIComponent(c.title.slice(0, 90) + ' #Shorts')}&description=${encodeURIComponent([c.description, (c.hashtags || []).map((h) => `#${h}`).join(' ')].filter(Boolean).join('\n\n'))}&tags=${encodeURIComponent((c.hashtags || []).join(', '))}`}>Post →</a>
                  </p>
                )}
                {editing === i && !busy && <ClipEditor job={job} i={i} c={c} close={() => setEditing(null)} refresh={refresh} />}
                {dubbingIdx === i && !busy && (
                  <div className="form compact clip-editor" style={{ marginTop: 8 }}>
                    <strong className="small">Translate Subtitles &amp; AI Voice Dubbing</strong>
                    <div className="row wrap">
                      <label className="small">Language
                        <select value={dubCfg.lang} onChange={(e) => setDubCfg({ ...dubCfg, lang: e.target.value })}>
                          {[['es', 'Spanish'], ['en', 'English'], ['ru', 'Russian'], ['fr', 'French'], ['de', 'German'], ['pt', 'Portuguese'], ['it', 'Italian'], ['tr', 'Turkish'], ['uk', 'Ukrainian'], ['hy', 'Armenian'], ['ar', 'Arabic'], ['hi', 'Hindi'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh', 'Chinese'], ['pl', 'Polish']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                        </select>
                      </label>
                      <label className="small">Mode
                        <select value={dubCfg.mode} onChange={(e) => setDubCfg({ ...dubCfg, mode: e.target.value })}>
                          <option value="subs">Translated subtitles only</option>
                          <option value="dub">Translated subtitles + AI Voice Dub</option>
                        </select>
                      </label>
                      {dubCfg.mode === 'dub' && (
                        <label className="small">Voice
                          <select value={dubCfg.voice} onChange={(e) => setDubCfg({ ...dubCfg, voice: e.target.value })}>
                            <option value="man">Young man</option><option value="woman">Woman</option><option value="deep">Deep narrator</option><option value="british">British man</option><option value="windows">Computer's voice (instant)</option>
                          </select>
                        </label>
                      )}
                    </div>
                    <div className="row">
                      <button type="button" className="small" onClick={() => act(async () => { await api('/api/shorts/dub', { body: { id: job.id, clip: i, ...dubCfg } }); setDubbingIdx(null); })}>Create {dubCfg.lang.toUpperCase()} Clip</button>
                      <button type="button" className="secondary small" onClick={() => setDubbingIdx(null)}>Cancel</button>
                    </div>
                  </div>
                )}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      {job.mode === 'parts' && job.status === 'done' && job.clips.every((c) => c.version) && <PostParts job={job} />}
      {job.clips.some((c) => c.version) && !busy && <Review job={job} refresh={refresh} />}
    </section>
  );
}

export default function Shorts() {
  const [style, setStyle] = useState(loadStyle);
  const [file, setFile] = useState(null);
  const [link, setLink] = useState('');
  const [opts, setOpts] = useState(DEFAULT_OPTIONS);
  const [seconds, setSeconds] = useState([]);
  const { count, length, format, language, hook, hookStyle, banner } = opts, under = opts.split.id ? opts.split : null;
  const [tracks, setTracks] = useState([]);
  const [jobs, setJobs] = useState([]);
  const [banners, setBanners] = useState([]);
  const [upload, setUpload] = useState(null);
  const [error, setError] = useState('');
  const [project, setProject] = useState('');
  const [show, setShow] = useState('');

  useEffect(() => { try { localStorage.setItem('shortsStyle', JSON.stringify(style)); } catch { /* private mode */ } }, [style]);
  const refresh = () => api('/api/shorts').then(setJobs, (e) => setError(e.message));
  useEffect(() => { refresh(); api('/api/banners').then(setBanners, (e) => setError(e.message)); api('/api/under').then((d) => setSeconds(d.videos.filter((x) => x.status === 'done')), (e) => setError(e.message)); api('/api/music').then((d) => setTracks(d.tracks.filter((x) => x.status === 'done' && !x.daily)), () => {}); }, []);
  const active = jobs.some((j) => ACTIVE.includes(j.status));
  useEffect(() => {
    if (!active) return undefined;
    const t = setInterval(refresh, 4000);
    return () => clearInterval(t);
  }, [active]);

  function start(e) {
    e.preventDefault();
    setError('');
    const [minLen, maxLen] = clipLength(length);
    const options = { mode: opts.mode, project, count, minLen, maxLen, format, hook, hookStyle, prompt: opts.prompt || '', language, banner, uqPreset: opts.uqPreset || '', under: JSON.stringify(under), fx: JSON.stringify(fxBody(opts.fx)), style: JSON.stringify(style) };
    if (!file) {
      setUpload(0);
      api('/api/shorts/link', { body: { ...options, url: link, name: link } }).then(() => { setLink(''); refresh(); }, (er) => setError(er.message)).finally(() => setUpload(null));
      return;
    }
    setUpload(0);
    const qs = new URLSearchParams({ ...options, name: file.name.replace(/\.[^.]+$/, '') });
    // XHR instead of fetch: it reports upload progress.
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/shorts?${qs}`);
    xhr.setRequestHeader('Content-Type', file.type || 'video/mp4');
    xhr.upload.onprogress = (ev) => ev.lengthComputable && setUpload(Math.round((ev.loaded / ev.total) * 100));
    xhr.onload = () => {
      setUpload(null);
      if (xhr.status >= 300) setError(JSON.parse(xhr.responseText || '{}').error || `Upload failed (${xhr.status})`);
      else { setFile(null); e.target.reset(); refresh(); }
    };
    xhr.onerror = () => { setUpload(null); setError('Network error during upload'); };
    xhr.send(file);
  }

  return (
    <>
      <p className="muted">Upload a long video. Vexel listens to it, finds the strongest moments from what is said and how loud and fast you speak, then cuts them into vertical Shorts with subtitles in your style.
        Speech-to-text runs in the VoiceStudio app on this PC, so keep it open.</p>
      <div className="cols shorts-setup">
        <form className="form" onSubmit={start}>
          <label>Video<input type="file" accept="video/*" onChange={(e) => setFile(e.target.files[0] || null)} /></label>
          <label>or a link<input type="url" value={link} disabled={!!file} placeholder="YouTube, Twitch or Kick link" onChange={(e) => setLink(e.target.value)} /><span className="muted">Only use videos you own or may reuse.</span></label>
          <ClipOptions v={opts} set={setOpts} seconds={seconds} banners={banners} tracks={tracks} modes counts={[3, 4, 5, 6, 8, 10, 15, 20, 30, 40, 50]} />
          <label>Project (optional)<input list="clip-projects" value={project} maxLength={40} onChange={(e) => setProject(e.target.value)} placeholder="Podcast episode 12" />
            <datalist id="clip-projects">{[...new Set(jobs.map((j) => j.project).filter(Boolean))].map((p) => <option key={p} value={p} />)}</datalist></label>
          <button disabled={(!file && !link.trim()) || upload !== null}>{upload !== null ? (file ? `Uploading ${upload}%` : 'Starting…') : opts.mode === 'parts' ? 'Cut into parts' : 'Find the best moments'}</button>
          {upload !== null && <progress value={upload} max="100" aria-label="Upload progress" />}
          <ErrorText error={error} />
        </form>
        <section>
          <h2>Your subtitle style</h2>
          <Looks value={{ style, opts }} use={(p) => { setStyle({ ...DEFAULT_STYLE, ...p.style }); setOpts({ ...DEFAULT_OPTIONS, ...p.opts, format: p.opts.format || 'blur' }); }} />
          <StyleEditor s={style} set={setStyle} />
        </section>
      </div>
      <ProjectFilter jobs={jobs.filter((j) => !j.made)} value={show} set={setShow} />
      {jobs.filter((j) => !j.made && (!show || j.project === show)).map((j) => <Job key={j.id} job={j} style={style} opts={opts} refresh={refresh} />)}
    </>
  );
}
