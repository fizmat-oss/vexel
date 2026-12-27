import { useEffect, useState } from 'react';
import { api, fmt } from '../api.js';
import { Stat, SearchForm, VideoList, ErrorText, useAction } from '../ui.jsx';
import { Bookmark, Microscope, TrendingUp } from 'lucide-react';

export default function Channel({ params }) {
  const q = params.get('q') || '';
  const mine = params.get('mine') === '1';
  const [data, setData] = useState(null);
  const [proj, setProj] = useState(null);
  const [ideas, setIdeas] = useState(null);
  const [notice, setNotice] = useState('');
  const { loading, error, run } = useAction();
  const ai = useAction();

  useEffect(() => {
    if (q || mine) {
      setProj(null);
      run(async () => {
        const d = await api(mine ? '/api/channel?mine=1' : `/api/channel?q=${encodeURIComponent(q)}`);
        setData(d);
        api('/api/growth/projections', {
          body: { subs: d.subscribers, totalViews: d.views, videos: d.videos, avgViews: d.recentAvgViews },
        }).then(setProj, () => {});
      });
    }
  }, [q, mine]);

  const getIdeas = () => ai.run(async () => setIdeas((await api('/api/generate', {
    body: { kind: 'ideas', input: { channel: data.title, description: data.description.slice(0, 500), recentVideos: data.videos.map((v) => ({ title: v.title, views: v.views })) } },
  })).ideas));

  async function saveSwipe(v) {
    await api('/api/packaging/swipe', {
      body: { title: v.title, channel: data?.title, url: v.url || `https://youtube.com/watch?v=${v.id}`, thumbnail: v.thumbnail, views: v.views, outlier: v.vsRecentAvg, folder: 'Outliers' },
    }).catch(() => {});
    setNotice(`Saved "${v.title.slice(0, 42)}…" to Swipe File.`);
    setTimeout(() => setNotice(''), 2200);
  }

  return (
    <>
      <SearchForm label="Channel" placeholder="@handle, channel link, or name" initial={q} loading={loading}
        onSubmit={(t) => { location.hash = `#/channel?q=${encodeURIComponent(t)}`; }}>
        <a className="button secondary" href="#/channel?mine=1">My channel</a>
      </SearchForm>
      <ErrorText error={error} />
      {notice && <p className="notice">{notice}</p>}
      {data && (
        <>
          <header className="channel-head">
            {data.thumbnail && <img src={data.thumbnail} alt="" width="64" height="64" />}
            <div>
              <h2><a href={`https://www.youtube.com/channel/${data.id}`} target="_blank" rel="noreferrer">{data.title}</a></h2>
              <div className="muted">{data.handle} {data.country && `· ${data.country}`} · since {data.createdAt.slice(0, 4)}</div>
            </div>
          </header>
          <section className="scores">
            <Stat label="Subscribers" value={fmt(data.subscribers)} />
            <Stat label="Total views" value={fmt(data.views)} />
            <Stat label="Avg views (last 20)" value={fmt(data.recentAvgViews)} />
            {proj && <Stat label="Est. Monthly Rev" value={`$${fmt(proj.estMonthlyRev[0])}–$${fmt(proj.estMonthlyRev[1])}`} />}
          </section>

          {proj && (
            <section className="panel">
              <div className="job-head">
                <h2><TrendingUp size={16} style={{ verticalAlign: -2 }} /> Growth Projections, Milestones & Format Split</h2>
                <span className="pill good">Est. {fmt(proj.views30d)} views / 30d</span>
              </div>

              <div className="cols even" style={{ marginBottom: 14 }}>
                <div className="uq-subbox">
                  <strong>Longs vs Shorts Views Split</strong>
                  <div className="split-bar">
                    <div style={{ width: `${proj.longsPct}%`, background: 'var(--accent)' }} />
                    <div style={{ width: `${proj.shortsPct}%`, background: 'var(--accent-3)' }} />
                  </div>
                  <div className="row" style={{ justifyContent: 'space-between', fontSize: 13 }}>
                    <span>Long-form: <b>{proj.longsPct}%</b> ({proj.longCount})</span>
                    <span>Shorts: <b>{proj.shortsPct}%</b> ({proj.shortCount})</span>
                  </div>
                  <div className="muted">Est. Yearly Revenue: <b>${fmt(proj.estYearlyRev[0])} – ${fmt(proj.estYearlyRev[1])}</b></div>
                </div>

                <div className="uq-subbox">
                  <strong>Upcoming Milestones (ViewStats Chasing)</strong>
                  <div>Next Subs Milestone: <b>{fmt(proj.milestones.nextSubs)}</b> in ~<b>{proj.milestones.daysToSubs} days</b></div>
                  <div>Next Views Milestone: <b>{fmt(proj.milestones.nextViews)}</b> in ~<b>{proj.milestones.daysToViews} days</b></div>
                  {proj.spotlight && (
                    <div className="muted">Latest Video: <b>{proj.spotlight.vsAvg}×</b> vs recent avg ({proj.spotlight.tier?.label})</div>
                  )}
                </div>
              </div>

              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Horizon</th><th>Projected Subscribers</th><th>Projected Total Views</th></tr>
                  </thead>
                  <tbody>
                    {proj.projections.map((p) => (
                      <tr key={p.label}><td><b>{p.label}</b></td><td>{fmt(p.projectedSubs)}</td><td>{fmt(p.projectedViews)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className="cols">
            <section className="panel">
              <h2>Video ideas</h2>
              <p className="muted">AI ideas based on what this channel's recent videos are about and which did best.</p>
              <button disabled={ai.loading} onClick={getIdeas}>{ai.loading ? 'Thinking…' : 'Get 10 video ideas'}</button>
              <ErrorText error={ai.error} />
              {ideas && (
                <ol className="ideas">
                  {ideas.map((i) => (
                    <li key={i.title}>
                      <strong>{i.title}</strong>
                      <div className="muted">{i.why}</div>
                      <a href={`#/keywords?q=${encodeURIComponent(i.keyword)}`}>Research “{i.keyword}” →</a>
                    </li>
                  ))}
                </ol>
              )}
            </section>
            <section className="panel">
              <h2>Recent videos</h2>
              <VideoList videos={data.videos} extra={(v) => (
                <div className="row wrap" style={{ marginTop: 6, gap: 6 }}>
                  <span className={`pill ${v.vsRecentAvg >= 3 ? 'good' : v.vsRecentAvg >= 1 ? 'ok' : 'bad'}`}>{v.vsRecentAvg}× recent average</span>
                  <button type="button" className="small secondary" onClick={() => saveSwipe(v)}><Bookmark size={12} /> Swipe File</button>
                  <a className="button small secondary" href={`#/scriptlab?tab=deconstruct&url=${encodeURIComponent(v.url || `https://youtube.com/watch?v=${v.id}`)}`}><Microscope size={12} /> Deconstruct</a>
                </div>
              )} />
            </section>
          </div>
        </>
      )}
    </>
  );
}
