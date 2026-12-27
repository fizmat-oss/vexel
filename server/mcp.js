// Lets Claude Code (or any MCP app) use Vexel: `claude mcp add clipnaut -- node <this folder>/server/mcp.js`.
// An MCP server over stdin/stdout that calls the running Vexel at http://localhost:5173.
// It can look and make videos, never post, delete or change settings: posting stays with the user and their automations.
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';

const BASE = `http://localhost:${+process.env.PORT || 5173}`, LIMIT = 20000;
const LENGTHS = { '15-30': [15, 30], '20-45': [20, 45], '30-60': [30, 60], '45-90': [45, 90] };

async function api(p, body) {
  let r;
  try {
    r = await fetch(BASE + p, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
  } catch { throw new Error(`Vexel is not running: start it, then check that ${BASE} opens.`); }
  const data = await r.json().catch(() => null);
  if (!r.ok || !data) throw new Error(`Vexel: ${data?.error || `answered ${r.status}`}`);
  return data;
}

// A job from the Shorts page, without the transcript-sized details.
const video = (j) => ({
  id: j.id, name: j.name, status: j.status, ...(j.step && { step: `${j.step} ${j.progress || ''}`.trim() }), ...(j.error && { error: j.error }),
  ...(j.automation && { automation: j.automation }), clips: j.clips.map((c, i) => ({ clip: i, title: c.title, score: c.score, seconds: Math.round(c.end - c.start) })),
});

const str = (description) => ({ type: 'string', description });
const TOOLS = {
  vexel_status: { read: true, description: 'What Vexel is doing now: active renders, problems to fix, automations, and next scheduled posts.', run: () => api('/api/control') },
  clipnaut_status: { read: true, description: 'Alias for vexel_status: what Vexel is doing now.', run: () => api('/api/control') },
  daily_pulse: { read: true, description: 'Vexel Morning Daily Pulse brief: 24h velocity, streak, tracked competitor A/B swaps, top high-RPM niches, and #1 focus action.', run: () => api('/api/growth/pulse') },
  niche_rpm: { read: true, description: 'NexLev-style database of lucrative faceless & creator niches ranked by RPM, demand, competition, and opportunity score.', run: () => api('/api/growth/niches') },
  deconstruct_video: {
    read: true,
    description: 'Forensically deconstruct any viral YouTube/TikTok URL or transcript into its hook archetype, retention beat timeline, reusable blueprint, and niche remix.',
    props: { url: str('YouTube or TikTok URL'), transcript: str('Optional raw transcript'), niche: str('Optional niche/topic to remix the structure for') },
    run: (a) => api('/api/scriptlab/deconstruct', a),
  },
  rescue_video: {
    read: true,
    description: 'Diagnose why a video underperformed (or audit before launch) and generate 3 competing Title + Thumbnail + 0-5s Hook pivots.',
    props: { title: str('Video title'), views: { type: 'integer', description: 'Current views' }, avgViews: { type: 'integer', description: 'Channel average views' }, niche: str('Channel niche') },
    required: ['title'],
    run: (a) => api('/api/packaging/rescue', a),
  },
  build_upload_kit: {
    read: true,
    description: 'Compile a complete YouTube Upload Kit from a script or topic: 5 CTR-scored titles, SEO description, 0:00-validated chapters, tags, pinned comment, and .srt subtitles.',
    props: { title: str('Working title'), script: str('Spoken script or transcript'), niche: str('Channel niche') },
    run: (a) => api('/api/scriptlab/upload-kit', a),
  },
  list_videos: { read: true, description: 'The 15 newest videos on the Shorts page with their status, progress and clips. Making one takes minutes to hours on this PC.', run: async () => (await api('/api/shorts')).slice(0, 15).map(video) },
  make_clips_from_link: {
    description: 'Downloads a long video (YouTube or another site) and makes short clips with subtitles from its best moments. Starts it and returns at once: follow it with list_videos.',
    props: { url: str('Link to the long video'), count: { type: 'integer', minimum: 1, maximum: 10, description: 'How many clips (default 3)' }, length: { type: 'string', enum: Object.keys(LENGTHS), description: 'Clip length in seconds (default 20-45)' }, language: str('Two-letter code of the spoken language, if known') },
    required: ['url'],
    run: async (a) => { const [minLen, maxLen] = LENGTHS[a.length] || LENGTHS['20-45']; return video(await api('/api/shorts/link', { url: a.url, name: a.url, count: a.count || 3, minLen, maxLen, ...(a.language && { language: a.language }) })); },
  },
  make_ai_video: {
    description: 'Makes an original AI short about a topic: script, voice, pictures and subtitles. Starts it and returns at once: follow it with list_videos.',
    props: { topic: str('What the video is about'), seconds: { type: 'integer', minimum: 15, maximum: 120, description: 'Length (default 40)' } },
    required: ['topic'],
    run: async (a) => video(await api('/api/studio', { made: { topic: a.topic, seconds: a.seconds || 40 } })),
  },
  stop_video: { destructive: true, description: 'Stops a video that is being made or waiting (id from list_videos). The work done on it is lost: ask the user first.', props: { id: str('The video id') }, required: ['id'], run: async (a) => video(await api('/api/shorts/stop', { id: a.id })) },
  results: { read: true, description: 'How the posted videos did in the last 24 hours: views, likes and the best video.', run: () => api('/api/recap') },
  niche_map: { read: true, description: "The user's accounts: health 0-100 with reasons, niche, topics, tips, and the themes accounts share. The first call each day takes up to a minute.", run: () => api('/api/map') },
  trend_ideas: { read: true, description: 'Video ideas from what people read most on Wikipedia today, for a niche (default: the first automation\'s).', props: { niche: str('For example "space" or "football"') }, run: (a) => api(`/api/radar?niche=${encodeURIComponent(a.niche || '')}`) },
};

const VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'];
const INSTRUCTIONS = 'Vexel is the user\'s short-video maker on this PC. These tools can look at it and start videos; they cannot post. Videos are posted by the user or their automations.';

// One JSON-RPC message in, its answer out (null for notifications).
export async function handle(m) {
  if (m?.id === undefined || m.id === null) return null;
  const answer = (result) => ({ jsonrpc: '2.0', id: m.id, result }), error = (code, message) => ({ jsonrpc: '2.0', id: m.id, error: { code, message } });
  if (m.method === 'initialize') {
    const v = m.params?.protocolVersion;
    return answer({ protocolVersion: VERSIONS.includes(v) ? v : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'vexel', version: '2.0.0' }, instructions: INSTRUCTIONS });
  }
  if (m.method === 'ping') return answer({});
  if (m.method === 'tools/list') {
    return answer({ tools: Object.entries(TOOLS).map(([name, t]) => ({
      name, description: t.description, inputSchema: { type: 'object', properties: t.props || {}, ...(t.required && { required: t.required }) },
      annotations: { readOnlyHint: !!t.read, destructiveHint: !!t.destructive, openWorldHint: false },
    })) });
  }
  if (m.method === 'tools/call') {
    const t = Object.hasOwn(TOOLS, m.params?.name) && TOOLS[m.params.name];
    if (!t) return error(-32602, `Unknown tool: ${m.params?.name}`);
    try {
      const text = JSON.stringify(await t.run(m.params.arguments || {}));
      return answer({ content: [{ type: 'text', text: text.length > LIMIT ? `${text.slice(0, LIMIT)}… (cut)` : text }] });
    } catch (e) { return answer({ content: [{ type: 'text', text: e.message }], isError: true }); }
  }
  return error(-32601, `Method not found: ${m.method}`);
}

// Run as a program: one JSON message per line on stdin and stdout.
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  readline.createInterface({ input: process.stdin }).on('line', async (line) => {
    if (!line.trim()) return;
    let m;
    try { m = JSON.parse(line); } catch { return process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } })}\n`); }
    const r = await handle(m);
    if (r) process.stdout.write(`${JSON.stringify(r)}\n`);
  });
}
