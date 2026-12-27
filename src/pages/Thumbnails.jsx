import { useEffect, useRef, useState } from 'react';
import { api, request } from '../api.js';
import { ErrorText, useAction } from '../ui.jsx';

// One image from the image service (fetch, not <img src>, so the free-limit message can be shown).
// The free service allows one image every 45 seconds: on its limit, wait as long as it says and try again.
async function image(prompt, seed, w = 1280, h = 720, tries = 3) {
  const res = await request(`/api/image?prompt=${encodeURIComponent(prompt.slice(0, 800))}&seed=${seed}&w=${w}&h=${h}`);
  if (res.ok) return res.blob();
  const error = (await res.json().catch(() => ({}))).error || `Image failed (${res.status})`;
  if (res.status !== 429 || tries <= 1) throw new Error(error);
  await new Promise((ok) => setTimeout(ok, (+(/(\d+) seconds/.exec(error)?.[1]) || 45) * 1000 + 1500));
  return image(prompt, seed, w, h, tries - 1);
}
const load = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

// Edit an area: drag a box over the picture, say what goes there; a new picture is painted into the box with soft edges.
function AreaEditor({ item, style, done, close }) {
  const ref = useRef(null);
  const [box, setBox] = useState(null);
  const [drag, setDrag] = useState(null);
  const [what, setWhat] = useState('');
  const act = useAction();
  useEffect(() => { load(item.url).then((img) => { const c = ref.current; c.width = img.naturalWidth; c.height = img.naturalHeight; c.getContext('2d').drawImage(img, 0, 0); }); }, [item.url]);
  const at = (e) => { const r = ref.current.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width) * ref.current.width, y: ((e.clientY - r.top) / r.height) * ref.current.height }; };
  const move = (e) => { if (!drag) return; const p = at(e); setBox({ x: Math.min(drag.x, p.x), y: Math.min(drag.y, p.y), w: Math.abs(p.x - drag.x), h: Math.abs(p.y - drag.y) }); };
  const paint = () => act.run(async () => {
    if (!box || box.w < 24 || box.h < 24) throw new Error('Drag a box over the part to change first.');
    const base = await load(item.url), wide = box.w >= box.h;
    const fresh = await load(URL.createObjectURL(await image(`${what}. ${style || 'matching the rest of the picture'}, no text`, Math.floor(Math.random() * 1e6), wide ? 1280 : 720, wide ? 720 : 1280)));
    const out = document.createElement('canvas'); out.width = base.naturalWidth; out.height = base.naturalHeight;
    const g = out.getContext('2d'); g.drawImage(base, 0, 0);
    const part = document.createElement('canvas'); part.width = Math.round(box.w); part.height = Math.round(box.h);
    const pg = part.getContext('2d'), scale = Math.max(box.w / fresh.width, box.h / fresh.height); // cover the box without stretching
    pg.drawImage(fresh, (box.w - fresh.width * scale) / 2, (box.h - fresh.height * scale) / 2, fresh.width * scale, fresh.height * scale);
    const soft = Math.max(6, Math.min(box.w, box.h) * 0.08), mask = document.createElement('canvas'); mask.width = part.width; mask.height = part.height;
    const mg = mask.getContext('2d'); mg.filter = `blur(${soft / 2}px)`; mg.fillRect(soft, soft, part.width - soft * 2, part.height - soft * 2);
    pg.globalCompositeOperation = 'destination-in'; pg.drawImage(mask, 0, 0);
    g.drawImage(part, box.x, box.y);
    done(await new Promise((ok) => out.toBlob(ok, 'image/jpeg', 0.92)), `${item.prompt} (edited: ${what})`);
  });
  const r = ref.current && box ? { left: `${(box.x / ref.current.width) * 100}%`, top: `${(box.y / ref.current.height) * 100}%`, width: `${(box.w / ref.current.width) * 100}%`, height: `${(box.h / ref.current.height) * 100}%` } : null;
  return (
    <section className="panel">
      <h2>Edit an area</h2>
      <p className="muted">Drag a box over the part to change, then say what should be there.</p>
      <div className="area-edit" onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDrag(at(e)); setBox(null); }} onPointerMove={move} onPointerUp={() => setDrag(null)}>
        <canvas ref={ref} />
        {r && <div className="area-box" style={r} />}
      </div>
      <div className="row"><input value={what} onChange={(e) => setWhat(e.target.value)} placeholder="a shocked face looking at the gold" /><button disabled={act.loading || !what.trim()} onClick={paint}>{act.loading ? 'Painting…' : 'Change this area'}</button><button type="button" className="secondary" onClick={close}>Close</button></div>
      <ErrorText error={act.error} />
    </section>
  );
}

export default function Thumbnails({ params }) {
  const [title, setTitle] = useState(params.get('title') || '');
  const [prompt, setPrompt] = useState('');
  const [style, setStyle] = useState('');
  const [channel, setChannel] = useState('');
  const [refs, setRefs] = useState([]); // words for each reference picture
  const [images, setImages] = useState([]); // newest first: { seed, prompt, url }
  const [editing, setEditing] = useState(null);
  const ai = useAction(), img = useAction(), look = useAction();

  const writePrompt = () => ai.run(async () => setPrompt((await api('/api/generate', { body: { kind: 'thumbnailPrompt', input: { videoTitle: title } } })).prompt));
  const copyStyle = () => look.run(async () => { const r = await api('/api/thumbs/style', { body: { channel } }); setStyle(r.style); });
  const addRef = (file) => look.run(async () => {
    const r = await request('/api/thumbs/describe', { method: 'POST', headers: { 'Content-Type': file.type || 'image/jpeg' }, body: file });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'The picture could not be read.');
    const { text } = await r.json();
    setRefs((l) => [...l, { name: file.name, text }].slice(-3));
  });
  const full = () => [prompt.trim(), ...refs.map((r) => `featuring ${r.text}`), style && `in this style: ${style}`].filter(Boolean).join('. ');
  // Three versions of the same idea, each with its own seed.
  const generate = () => img.run(async () => {
    const p = full();
    for (let k = 0; k < 3; k++) {
      const seed = Math.floor(Math.random() * 1e6), url = URL.createObjectURL(await image(p, seed));
      setImages((list) => [{ seed, prompt: p, url }, ...list]);
    }
  });

  return (
    <>
      <p className="muted">Each press makes 3 versions. Images come from Cloudflare or NVIDIA FLUX when a key is saved in Settings (a few seconds each), otherwise from the free Pollinations service (one image every 45 seconds).</p>
      {editing && <AreaEditor item={editing} style={style} close={() => setEditing(null)} done={(blob, p) => { setImages((l) => [{ seed: Date.now(), prompt: p, url: URL.createObjectURL(blob), edited: true }, ...l]); setEditing(null); }} />}
      <div className="form">
        <label>Video title (optional, lets the AI write the image prompt)
          <div className="row">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="I Survived 100 Days in Hardcore Minecraft" />
            <button type="button" className="secondary" disabled={ai.loading || !title.trim()} onClick={writePrompt}>{ai.loading ? 'Writing…' : 'Write prompt with AI'}</button>
          </div>
        </label>
        <ErrorText error={ai.error} />
        <label>Image prompt
          <textarea rows="3" value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Shocked gamer face next to a giant glowing diamond, dark cave, dramatic lighting" />
        </label>
        <details className="fold" open={!!(style || refs.length)}>
          <summary>Channel style and reference pictures</summary>
          <label>Copy the thumbnail style of a channel
            <div className="row"><input value={channel} onChange={(e) => setChannel(e.target.value)} placeholder="Empty = your channel, or @handle / link" /><button type="button" className="secondary" disabled={look.loading} onClick={copyStyle}>{look.loading ? 'Looking…' : 'Copy style'}</button></div>
          </label>
          <label>Style<textarea rows="2" value={style} onChange={(e) => setStyle(e.target.value)} placeholder="Bright saturated colors, one huge face on the left, dark blurred background" /></label>
          <label>Reference pictures (a person, a product, an object to include)<input type="file" accept="image/*" disabled={look.loading} onChange={(e) => { if (e.target.files[0]) addRef(e.target.files[0]); e.target.value = ''; }} /></label>
          {refs.map((r, i) => <p key={i} className="muted">{r.name}: {r.text} <button type="button" className="link" onClick={() => setRefs(refs.filter((_, j) => j !== i))}>remove</button></p>)}
          <span className="muted">Reference pictures are described in words for the image AI, so the result looks alike, not identical.</span>
          <ErrorText error={look.error} />
        </details>
        <button disabled={img.loading || !prompt.trim()} onClick={generate}>{img.loading ? 'Generating…' : images.length ? 'Make 3 more' : 'Make 3 thumbnails'}</button>
      </div>
      <ErrorText error={img.error} />
      {images.length > 0 && (
        <div className="thumbs">
          {images.map((i) => (
            <figure key={i.seed}>
              <img src={i.url} alt={`Generated thumbnail for: ${i.prompt}`} width="640" height="360" />
              <figcaption className="actions">
                <a href={i.url} download={`thumbnail-${i.seed}.jpg`}>Download</a>
                <button type="button" className="link" onClick={() => setEditing(i)}>Edit an area</button>
                {!i.edited && <a href={`#/upload?thumb=${encodeURIComponent(i.prompt)}&seed=${i.seed}&title=${encodeURIComponent(title)}`}>Use when posting →</a>}
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </>
  );
}
