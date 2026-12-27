import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { Sparkles, Microscope, Timer, PackageCheck, Copy, Download, CheckCircle2, AlertTriangle, ArrowRight } from 'lucide-react';

export default function ScriptLab({ params }) {
  const [tab, setTab] = useState(params?.get('tab') || 'deconstruct');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState('');
  const [copied, setCopied] = useState('');

  // Tab 1: Viral Deconstructor
  const [url, setUrl] = useState(params?.get('url') || '');
  const [rawTranscript, setRawTranscript] = useState('');
  const [remixTopic, setRemixTopic] = useState('');
  const [decon, setDecon] = useState(null);

  // Tab 2: Script Coach & WPM Timer
  const [scriptTitle, setScriptTitle] = useState(params?.get('title') || '');
  const [script, setScript] = useState('');
  const [targetSec, setTargetSec] = useState(60);
  const [wpm, setWpm] = useState(155);
  const [pacing, setPacing] = useState(null);
  const [hookGrade, setHookGrade] = useState(null);

  // Tab 3: YouTube Upload Kit
  const [kitNiche, setKitNiche] = useState('');
  const [kit, setKit] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => {
      if (!script.trim()) { setPacing(null); return; }
      api('/api/scriptlab/pacing', { body: { script, targetSeconds: targetSec, wpm } }).then(setPacing, () => {});
    }, 240);
    return () => clearTimeout(t);
  }, [script, targetSec, wpm]);

  async function runDeconstruct(e) {
    e.preventDefault();
    setErr(''); setBusy('decon');
    try {
      const r = await api('/api/scriptlab/deconstruct', { body: { url, transcript: rawTranscript, niche: remixTopic } });
      setDecon(r);
    } catch (e2) { setErr(e2.message); } finally { setBusy(''); }
  }

  async function runHookGrade() {
    setErr(''); setBusy('hook');
    try {
      const firstTwo = script.split(/(?<=[.!?])\s+|\n+/).slice(0, 2).join(' ').trim();
      const r = await api('/api/scriptlab/hook-grade', { body: { hook: firstTwo || scriptTitle, topic: scriptTitle, duration: targetSec } });
      setHookGrade(r);
    } catch (e2) { setErr(e2.message); } finally { setBusy(''); }
  }

  async function runUploadKit() {
    setErr(''); setBusy('kit');
    try {
      const r = await api('/api/scriptlab/upload-kit', { body: { title: scriptTitle, script, durationSeconds: pacing?.estSeconds || targetSec, niche: kitNiche } });
      setKit(r);
      setTab('kit');
    } catch (e2) { setErr(e2.message); } finally { setBusy(''); }
  }

  function copyText(label, val) {
    navigator.clipboard?.writeText(val);
    setCopied(label);
    setTimeout(() => setCopied(''), 1800);
  }

  function downloadSrt() {
    if (!kit?.srt) return;
    const blob = new Blob([kit.srt], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${(scriptTitle || 'vexel-subtitles').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}.srt`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  return (
    <div className="stagger">
      <p className="muted">Reverse-engineer any viral YouTube/TikTok video into its retention blueprint, write tight scripts with a real-time WPM pacing linter and 1–10 Hook Grader, and compile a complete YouTube Upload Kit with validated chapters and <code>.srt</code> captions.</p>

      <div className="tabs">
        <button type="button" className={tab === 'deconstruct' ? '' : 'secondary'} onClick={() => setTab('deconstruct')}><Microscope size={15} /> Viral Deconstructor</button>
        <button type="button" className={tab === 'coach' ? '' : 'secondary'} onClick={() => setTab('coach')}><Timer size={15} /> Script Coach & Timer</button>
        <button type="button" className={tab === 'kit' ? '' : 'secondary'} onClick={() => setTab('kit')}><PackageCheck size={15} /> YouTube Upload Kit</button>
      </div>

      {err && <p className="error" role="alert">{err}</p>}

      {tab === 'deconstruct' && (
        <div className="panel">
          <h2>Viral Video Deconstructor (Sandcastles + OutlierKit)</h2>
          <form className="form" onSubmit={runDeconstruct}>
            <label>
              YouTube / Shorts / TikTok URL (auto-fetches captions locally)
              <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://www.youtube.com/watch?v=… or https://youtube.com/shorts/…" />
            </label>
            <label>
              Or paste a raw transcript directly
              <textarea rows={4} value={rawTranscript} onChange={(e) => setRawTranscript(e.target.value)} placeholder="Optional if URL has captions…" />
            </label>
            <label>
              Remix this structure for my topic (optional)
              <input value={remixTopic} onChange={(e) => setRemixTopic(e.target.value)} placeholder="e.g. How to build a faceless AI news channel in 2026" />
            </label>
            <button type="submit" disabled={busy === 'decon'}><Microscope size={15} /> {busy === 'decon' ? 'Deconstructing…' : 'Deconstruct & Extract Blueprint'}</button>
          </form>

          {decon && (
            <div style={{ marginTop: 18, display: 'grid', gap: 14 }}>
              <div className="notice">
                <div className="row wrap" style={{ justifyContent: 'space-between' }}>
                  <strong>{decon.title} {decon.author && <span className="muted">· {decon.author}</span>}</strong>
                  <span className="pill good">Hook Score: {decon.hookScore}/10 · {decon.hookType}</span>
                </div>
                <p style={{ margin: '8px 0 4px' }}><b>0–3s Opening Line:</b> “{decon.hookLine}”</p>
                <p className="muted" style={{ margin: 0 }}>{decon.pacingSummary}</p>
                <div className="chips" style={{ marginTop: 10 }}>
                  {(decon.psychologicalDrivers || []).map((d, i) => <span key={i} className="chip">{d}</span>)}
                </div>
              </div>

              <div>
                <h3>Retention Beat Architecture</h3>
                <div className="pkg-pivots">
                  {(decon.beats || []).map((b, i) => (
                    <div key={i} className="panel" style={{ margin: 0, border: '1px solid var(--line)' }}>
                      <div className="row" style={{ justifyContent: 'space-between' }}>
                        <strong>{b.label}</strong>
                        <span className="pill">{b.timing}</span>
                      </div>
                      <p style={{ fontSize: 13.5, margin: '6px 0 4px' }}>{b.purpose}</p>
                      <div className="muted">Technique: {b.technique}</div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="panel" style={{ margin: 0, border: '1px solid var(--line)' }}>
                <h3>Reusable Fill-in-the-Blank Blueprint</h3>
                <pre className="output">{decon.reusableBlueprint}</pre>
              </div>

              {decon.remixedScript && (
                <div className="panel" style={{ margin: 0, border: '1px solid rgba(45, 212, 191, .35)' }}>
                  <div className="job-head">
                    <h3>Remixed Original Script (Same Retention Rhythm)</h3>
                    <button type="button" className="small" onClick={() => { setScript(decon.remixedScript); if (remixTopic) setScriptTitle(remixTopic); setTab('coach'); }}>Open in Script Coach <ArrowRight size={14} /></button>
                  </div>
                  <pre className="output">{decon.remixedScript}</pre>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {tab === 'coach' && (
        <div className="pkg-grid">
          <div className="panel">
            <h2>Interactive Script Coach & WPM Timer</h2>
            <div className="form compact">
              <label>Working Title / Topic<input value={scriptTitle} onChange={(e) => setScriptTitle(e.target.value)} placeholder="e.g. Why 90% of Shorts Die at 200 Views" /></label>
              <div className="row wrap">
                <label style={{ flex: 1 }}>
                  Target Length
                  <select value={targetSec} onChange={(e) => setTargetSec(+e.target.value)}>
                    <option value={30}>30s Short</option>
                    <option value={45}>45s Short</option>
                    <option value={60}>60s Short</option>
                    <option value={180}>3m Video</option>
                    <option value={480}>8m Video</option>
                    <option value={720}>12m Deep Dive</option>
                  </select>
                </label>
                <label style={{ flex: 1 }}>
                  Speaking Pace ({wpm} WPM)
                  <input type="range" min={115} max={195} value={wpm} onChange={(e) => setWpm(+e.target.value)} />
                </label>
              </div>
              <label>
                Spoken Script
                <textarea rows={13} value={script} onChange={(e) => setScript(e.target.value)} placeholder="Write your script here… First sentence is graded as your 0–3s hook." />
              </label>
              <div className="row wrap">
                <button type="button" disabled={busy === 'hook' || !script.trim()} onClick={runHookGrade}><Sparkles size={15} /> {busy === 'hook' ? 'Grading Hook…' : 'Grade Hook (1–10) + 3 Rewrites'}</button>
                <button type="button" className="secondary" disabled={busy === 'kit' || (!script.trim() && !scriptTitle.trim())} onClick={runUploadKit}><PackageCheck size={15} /> {busy === 'kit' ? 'Building Kit…' : 'Build Upload Kit'}</button>
                <a className="button secondary" href={`#/studio?topic=${encodeURIComponent(scriptTitle || script.slice(0, 80))}`}>Send to Video Studio →</a>
              </div>
            </div>
          </div>

          <div style={{ display: 'grid', gap: 14, alignContent: 'start' }}>
            <div className="panel" style={{ margin: 0 }}>
              <h2>Live Retention & Pacing Meter</h2>
              {!pacing ? (
                <p className="muted">Start typing your script to see live runtime, word budget, hook health, and AI-cliché checks.</p>
              ) : (
                <>
                  <div className="scores" style={{ margin: '10px 0 14px' }}>
                    <div className={`score ${pacing.score >= 78 ? 'good' : pacing.score >= 55 ? 'ok' : 'bad'}`}>
                      <span className="score-label">Pacing Score</span>
                      <span className="score-value">{pacing.score}</span>
                    </div>
                    <div className="score plain-stat">
                      <span className="score-label">Est. Runtime</span>
                      <span className="score-value">{pacing.estSeconds}s</span>
                    </div>
                    <div className="score plain-stat">
                      <span className="score-label">Words / Budget</span>
                      <span className="score-value" style={{ fontSize: 24 }}>{pacing.wordCount}/{pacing.targetWords}</span>
                    </div>
                  </div>
                  {pacing.issues?.length > 0 && (
                    <ul className="pkg-notes warn">
                      {pacing.issues.map((x, i) => <li key={i}><AlertTriangle size={14} /> {x}</li>)}
                    </ul>
                  )}
                  {pacing.wins?.length > 0 && (
                    <ul className="pkg-notes ok">
                      {pacing.wins.map((x, i) => <li key={i}><CheckCircle2 size={14} /> {x}</li>)}
                    </ul>
                  )}
                </>
              )}
            </div>

            {hookGrade && (
              <div className="panel" style={{ margin: 0, border: '1px solid rgba(45, 212, 191, .35)' }}>
                <div className="job-head">
                  <h2>Hook Score: {hookGrade.score}/10</h2>
                </div>
                <p style={{ margin: '0 0 8px' }}>{hookGrade.verdict}</p>
                {(hookGrade.rewrites || []).map((rw, i) => (
                  <div key={i} className="uq-subbox" style={{ marginTop: 8 }}>
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <span className="pill good">{rw.framework}</span>
                      <button type="button" className="small secondary" onClick={() => {
                        const rest = script.split(/(?<=[.!?])\s+/).slice(1).join(' ');
                        setScript(rest ? `${rw.hook}\n\n${rest}` : rw.hook);
                      }}>Swap Into Script</button>
                    </div>
                    <strong>“{rw.hook}”</strong>
                    <span className="muted">{rw.why}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'kit' && (
        <div className="panel">
          <div className="job-head">
            <h2>One-Click YouTube Upload Kit</h2>
            {kit?.srt && <button type="button" className="secondary small" onClick={downloadSrt}><Download size={14} /> Download .srt</button>}
          </div>
          <div className="row wrap" style={{ marginBottom: 14 }}>
            <input style={{ flex: '2 1 240px' }} value={scriptTitle} onChange={(e) => setScriptTitle(e.target.value)} placeholder="Video title or topic…" />
            <input style={{ flex: '1 1 160px' }} value={kitNiche} onChange={(e) => setKitNiche(e.target.value)} placeholder="Niche (optional)" />
            <button type="button" disabled={busy === 'kit'} onClick={runUploadKit}><PackageCheck size={15} /> {busy === 'kit' ? 'Generating Kit…' : 'Generate Complete Upload Kit'}</button>
          </div>
          <textarea rows={4} style={{ marginBottom: 14 }} value={script} onChange={(e) => setScript(e.target.value)} placeholder="Paste your video transcript or script here (optional if filled in Script Coach)…" />

          {kit && (
            <div style={{ display: 'grid', gap: 14 }}>
              <div className="uq-subbox">
                <strong>5 Ranked SEO Titles (CTR-Scored)</strong>
                <ul className="list">
                  {kit.titles.map((t, i) => (
                    <li key={i}>
                      <span><b>#{i + 1}</b> {t.title} <span className="muted">({t.chars} chars)</span></span>
                      <div className="row">
                        <span className={`pill ${t.score >= 75 ? 'good' : t.score >= 55 ? 'ok' : 'bad'}`}>{t.score}</span>
                        <button type="button" className="small secondary" onClick={() => copyText(`t${i}`, t.title)}><Copy size={13} /> {copied === `t${i}` ? 'Copied' : 'Copy'}</button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="cols even">
                <div className="uq-subbox">
                  <div className="row" style={{ justifyContent: 'space-between' }}>
                    <strong>Description + Validated Chapters {kit.chaptersValid && <span className="pill good">0:00 Valid</span>}</strong>
                    <button type="button" className="small secondary" onClick={() => copyText('desc', kit.description)}><Copy size={13} /> {copied === 'desc' ? 'Copied' : 'Copy'}</button>
                  </div>
                  <pre className="output" style={{ margin: 0 }}>{kit.description}</pre>
                </div>

                <div style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
                  <div className="uq-subbox">
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <strong>Tags ({kit.tagChars}/500 chars)</strong>
                      <button type="button" className="small secondary" onClick={() => copyText('tags', kit.tags.join(', '))}><Copy size={13} /> {copied === 'tags' ? 'Copied' : 'Copy'}</button>
                    </div>
                    <div className="chips">{kit.tags.map((t, i) => <span key={i} className="chip">{t}</span>)}</div>
                  </div>

                  <div className="uq-subbox">
                    <div className="row" style={{ justifyContent: 'space-between' }}>
                      <strong>Pinned First Comment</strong>
                      <button type="button" className="small secondary" onClick={() => copyText('pin', kit.pinnedComment)}><Copy size={13} /> {copied === 'pin' ? 'Copied' : 'Copy'}</button>
                    </div>
                    <p style={{ margin: 0 }}>{kit.pinnedComment}</p>
                  </div>

                  <div className="uq-subbox">
                    <strong>Thumbnail Pairing</strong>
                    <div>Overlay Text: <code>{kit.thumbnailText}</code></div>
                    <p className="muted" style={{ margin: 0 }}>{kit.thumbnailConcept}</p>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
