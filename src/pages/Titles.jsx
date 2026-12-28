import { useEffect, useState } from 'react';
import { api, fmt, tone } from '../api.js';
import { ErrorText, useAction } from '../ui.jsx';

const AXES = [['overall', 'Overall'], ['emotion', 'Emotion'], ['clarity', 'Clarity'], ['reading_age', 'Readability'], ['length', 'Length']];

const PHASE = { a: 'testing title A (2 days)', b: 'testing title B (2 days)', done: 'finished' };
// Two titles on one YouTube video, 2 days each; the better one stays.
function TitleLab() {
  const [t, setT] = useState(null), [vids, setVids] = useState(null), act = useAction();
  useEffect(() => { act.run(async () => { setT(await api('/api/titletests')); setVids(await api('/api/optimize/videos')); }); }, []);
  const [id, setId] = useState(''), [b, setB] = useState(''), [ideas, setIdeas] = useState([]), v = vids?.find((x) => x.id === id);
  return (<>
    <p>Try a second title on a YouTube video: 2 days with the old title, 2 days with the new one. The title that wins more views stays.</p>
    <ErrorText error={act.error} />
    {vids && <div className="tool-form">
      <label>Video<select value={id} onChange={(e) => { setId(e.target.value); setIdeas([]); }}><option value="">Choose a video…</option>{vids.map((x) => <option key={x.id} value={x.id}>{x.title} ({fmt(x.views)} views)</option>)}</select></label>
      {v && <>
        <label>New title<input value={b} maxLength={100} onChange={(e) => setB(e.target.value)} placeholder={v.title} /></label>
        <div className="row">
          <button type="button" className="small secondary" disabled={act.loading} onClick={() => act.run(async () => setIdeas((await api('/api/generate', { body: { kind: 'titles', input: { title: v.title, description: v.description } } })).titles))}>Ideas from AI</button>
          <button type="button" className="small" disabled={act.loading || !b.trim()} onClick={() => act.run(async () => { setT(await api('/api/titletests', { body: { id, b } })); setB(''); setId(''); })}>Start the test</button>
        </div>
        {ideas.length > 0 && <ul className="next-posts">{ideas.map((x) => <li key={x}><button type="button" className="link" onClick={() => setB(x)}>{x}</button></li>)}</ul>}
      </>}
    </div>}
    {t?.tests.length > 0 && <><h3>Tests</h3><ul className="next-posts">{t.tests.map((x) => (
      <li key={`${x.id}${x.start}`}><strong>{x.video}</strong><br />A: “{x.a}” · B: “{x.b}” <span className="muted">· {PHASE[x.phase]}{x.phase === 'done' && `: ${x.winner === 'b' ? 'B won' : 'A won'} (${fmt(x.gainA)} vs ${fmt(x.gainB)} views)`}</span>
        {x.phase !== 'done' && <> <button type="button" className="link" disabled={act.loading} onClick={() => act.run(async () => { await api(`/api/titletests?id=${x.id}`, { method: 'DELETE' }); setT(await api('/api/titletests')); })}>Stop</button></>}</li>
    ))}</ul></>}
  </>);
}

export default function Titles() {
  const [text, setText] = useState('');
  const [scores, setScores] = useState([]);
  const [lab, setLab] = useState(false);
  const { loading, error, run } = useAction();

  const score = (lines) => run(async () => setScores(await api('/api/title-score', { body: { titles: lines } })));
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  return (
    <>
      <p className="muted">Paste one or more titles, one per line. Scoring is instant and free.</p>
      <label className="sr-only" htmlFor="titles">Titles</label>
      <textarea id="titles" rows="5" value={text} onChange={(e) => setText(e.target.value)} placeholder={'I Tried Every Minecraft Speedrun Trick\n7 Speedrun Secrets Pros Never Tell You'} />
      <p className="actions">
        <button disabled={loading || !lines.length} onClick={() => score(lines)}>Score titles</button>
        {lines[0] && <a href={`#/ai-tools?topic=${encodeURIComponent(lines[0])}`}>Get AI title ideas →</a>}
      </p>
      <ErrorText error={error} />
      {scores.length > 0 && (
        <div className="table-wrap">
          <table>
            <thead><tr><th>Title</th>{AXES.map(([, l]) => <th key={l}>{l}</th>)}<th>Chars</th></tr></thead>
            <tbody>
              {[...scores].sort((a, b) => b.overall - a.overall).map((s) => (
                <tr key={s.title}>
                  <td>{s.title}</td>
                  {AXES.map(([k]) => <td key={k}><span className={`pill ${tone(s[k])}`}>{s[k]}</span></td>)}
                  <td>{s.chars}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <details className="fold" onToggle={(e) => setLab(e.currentTarget.open)}><summary>Test two titles on one of your YouTube videos</summary>{lab && <TitleLab />}</details>
    </>
  );
}
