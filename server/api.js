import { scoreTitle } from './titleScore.js';
import { outliers, channelReport, searchHealth } from './youtube.js';
import { publicSettings, saveSettings, pickEditable, removeAi, youtubeKey, getSettings } from './settings.js';
import { coachStream, generate, generatorKinds, aiError } from './ai.js';
import { listModels } from './openaiCompat.js';
import { imageBytes } from './image.js';
import { authUrl, handleCallback, connectByHandle, disconnect, useAccount, uploadVideo, setThumbnail, redirectUri } from './youtubeAuth.js';
import { PUBLIC } from './paths.js';
import * as voices from './voices.js';
import * as shorts from './shorts.js';
import * as scout from './scout.js';
import * as banners from './banners.js';
import * as tiktok from './tiktok.js';
import * as under from './under.js';
import * as youtubeAnalytics from './youtubeAnalytics.js';
import * as research from './research.js';
import * as optimize from './optimize.js';
import * as studio from './studio.js';
import * as music from './music.js';
import * as presets from './presets.js';
import * as results from './results.js';
import * as winnerLoop from './winnerLoop.js';
import * as control from './control.js';
import * as remote from './remote.js';
import * as autopost from './autopost.js';
import * as radar from './radar.js';
import * as nicheMap from './map.js';
import * as pilot from './pilot.js';
import * as city from './city.js';
import * as agents from './agents.js';
import * as chrome from './chrome.js';
import * as accounts from './accounts.js';
import * as firefox from './firefoxAddon.js';
import * as news from './news.js';
import * as backup from './backup.js';
import * as titletest from './titletest.js';
import * as media from './media.js';
import * as templates from './templates.js';
import * as uq from './uniqualize.js';
import * as blur from './blur.js';
import * as streamers from './streamers.js';
import * as warmup from './warmup.js';
import * as formats from './formats.js';
import * as packaging from './packaging.js';
import * as scriptlab from './scriptlab.js';
import * as growth from './growth.js';
import * as brandSync from './brandSync.js';
import { cached } from './cache.js';
import fs from 'node:fs';
import { pipeline } from 'node:stream';

const send = (res, status, body) => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
};

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 1e6) throw Object.assign(new Error('Request too large'), { status: 413 });
  }
  try { return raw ? JSON.parse(raw) : {}; } catch { throw Object.assign(new Error('Invalid JSON'), { status: 400 }); }
}

async function readRaw(req, max) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw Object.assign(new Error('File too large'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

const sendWav = (res, buf) => { res.setHeader('Content-Type', 'audio/wav'); res.end(buf); };

const text = (v, max = 2000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const need = (v, msg) => { if (!v) throw Object.assign(new Error(msg), { status: 400 }); return v; };

const period = (url) => ([7, 30, 90, 365].includes(+url.searchParams.get('days')) ? +url.searchParams.get('days') : 90);

const range = (url) => ([7, 28, 90].includes(+url.searchParams.get('days')) ? +url.searchParams.get('days') : 28);

const routes = {
  'GET /api/settings': (req) => ({ ...publicSettings(), redirectUri: redirectUri(req), hosted: !!PUBLIC }),
  'GET /api/ai/models': () => listModels(),
  'POST /api/ai/remove': async (req) => { removeAi((await readJson(req)).url); return publicSettings(); },
  'POST /api/settings': async (req) => {
    const patch = pickEditable(await readJson(req));
    saveSettings(patch); control.applyAwake(); return publicSettings();
  },

  'GET /api/keywords': async (req, url) => {
    const q = need(text(url.searchParams.get('q'), 100).toLowerCase(), 'q is required');
    return research.keyword(q);
  },

  'GET /api/outliers': async (req, url) => {
    const q = need(text(url.searchParams.get('q'), 100), 'q is required');
    const days = [7, 30, 90, 365].includes(+url.searchParams.get('days')) ? +url.searchParams.get('days') : 30;
    const key = youtubeKey();
    return cached(`out:${q}:${days}`, async () => ({ term: q, days, videos: (await outliers(q, days, key)).map(({ tags, ...v }) => v) }));
  },

  'GET /api/channel': async (req, url) => {
    const s = getSettings();
    const q = url.searchParams.get('mine') ? need(s.youtubeChannel?.id || s.myChannel, 'Enter your channel (@handle or link) under "Your channel" in Settings.')
      : need(text(url.searchParams.get('q'), 200), 'Enter a channel name, @handle, or link');
    const key = youtubeKey();
    return cached(`ch:${q}`, () => channelReport(q, key));
  },

  'POST /api/title-score': async (req) => {
    const titles = (await readJson(req)).titles;
    if (!Array.isArray(titles) || !titles.length) throw Object.assign(new Error('Send at least one title'), { status: 400 });
    return titles.slice(0, 20).map((t) => scoreTitle(text(t, 200)));
  },

  'POST /api/generate': async (req) => {
    const { kind, input } = await readJson(req);
    if (!generatorKinds.includes(kind)) throw Object.assign(new Error('Unknown generator'), { status: 400 });
    return generate(kind, JSON.parse(JSON.stringify(input ?? {}).slice(0, 20000)));
  },

  // Server-sent events: {text} chunks, then {done} or {error}.
  'POST /api/coach': async (req, url, res) => {
    const body = await readJson(req);
    const messages = (Array.isArray(body.messages) ? body.messages : [])
      .filter((m) => (m.role === 'user' || m.role === 'assistant') && text(m.content, 20000))
      .slice(-40)
      .map((m) => ({ role: m.role, content: text(m.content, 20000) }));
    if (messages[0]?.role !== 'user' || messages.at(-1).role !== 'user') throw Object.assign(new Error('Send a message first'), { status: 400 });
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    const event = (o) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    try {
      const final = await coachStream(messages, (t) => event({ text: t }));
      event(final.stop_reason === 'refusal' ? { error: 'Claude declined to answer that.' } : { done: true });
    } catch (e) {
      event({ error: aiError(e).message });
    }
    res.end();
  },

  'GET /api/image': async (req, url, res) => {
    const p = url.searchParams;
    const w = Math.min(1920, +p.get('w') || 1280), h = Math.min(1080, +p.get('h') || 720);
    const img = await imageBytes(p.get('prompt'), p.get('seed'), w, h);
    res.setHeader('Content-Type', img.type);
    res.setHeader('Cache-Control', 'max-age=86400');
    res.end(img.bytes);
  },

  'GET /api/youtube/auth': (req, url, res) => { res.writeHead(302, { Location: authUrl(req, { hint: url.searchParams.get('hint') || '' }) }).end(); },
  'POST /api/youtube/connect-handle': async (req) => { await connectByHandle((await readJson(req)).handle); return publicSettings(); },
  'GET /api/youtube/callback': async (req, url, res) => {
    try {
      await handleCallback(req, url);
      res.writeHead(302, { Location: '/#/settings?connected=1' }).end();
    } catch (e) {
      res.writeHead(302, { Location: `/#/settings?error=${encodeURIComponent(e.message)}` }).end();
    }
  },
  'POST /api/youtube/disconnect': async (req) => { disconnect((await readJson(req)).id); return publicSettings(); },
  'POST /api/youtube/active': async (req) => { useAccount((await readJson(req)).id); return publicSettings(); },
  'POST /api/youtube/upload': (req, url) => uploadVideo(req, url),
  'POST /api/youtube/thumbnail': async (req) => { await setThumbnail(await readJson(req)); return { ok: true }; },

  // Voice cloning via VoiceStudio
  'GET /api/search/health': () => searchHealth,
  'GET /api/voices/status': () => voices.status(),
  'GET /api/voices/packs': () => voices.listPacks(),
  'POST /api/voices/packs': async (req, url) => voices.createPack({
    name: url.searchParams.get('name'), basis: url.searchParams.get('basis'), refText: url.searchParams.get('refText'),
    audio: await readRaw(req, 60e6), type: req.headers['content-type'],
  }),
  'DELETE /api/voices/packs': async (req, url) => { await voices.deletePack(url.searchParams.get('id')); return { ok: true }; },
  'GET /api/voices/packs/audio': async (req, url, res) => {
    const r = await voices.packAudio(url.searchParams.get('id'));
    res.setHeader('Content-Type', r.headers['content-type'] || 'audio/wav');
    res.end(r.body);
  },
  'GET /api/voices/clips': () => voices.listClips(),
  'POST /api/voices/clips': async (req) => voices.createClip(await readJson(req)),
  'DELETE /api/voices/clips': (req, url) => { voices.deleteClip(url.searchParams.get('id')); return { ok: true }; },
  'GET /api/voices/clips/audio': (req, url, res) => sendWav(res, fs.readFileSync(voices.clipFile(url.searchParams.get('id')))),

  // Research (cached for a day: searches cost YouTube quota)
  'GET /api/research/topics': (req, url) => research.topics(text(url.searchParams.get('q'), 100)),
  'GET /api/research/keywords': (req, url) => research.keywords(need(text(url.searchParams.get('topics'), 500), 'topics is required').split('|').filter(Boolean).slice(0, 5)),
  'GET /api/research/videos': (req, url) => research.videos(need(text(url.searchParams.get('q'), 100), 'q is required'), url.searchParams.get('kind') === 'short' ? 'short' : 'video', period(url)),
  'GET /api/research/channels': (req, url) => research.channels(need(text(url.searchParams.get('q'), 100), 'q is required'), period(url)),

  // Optimize
  'GET /api/optimize/videos': () => optimize.myVideos(),
  'POST /api/optimize/save': async (req) => optimize.save(await readJson(req)),
  'GET /api/optimize/history': (req, url) => optimize.history(url.searchParams.get('id')),
  'GET /api/optimize/comments': (req, url) => optimize.comments(url.searchParams.get('id')),
  'POST /api/optimize/reply': async (req) => optimize.reply(await readJson(req)),
  'POST /api/optimize/tag-scores': async (req) => optimize.tagScores(await readJson(req)),

  // TikTok (through Zernio) and analytics
  'GET /api/tiktok/accounts': () => tiktok.accounts(),
  'GET /api/tiktok/creator': (req, url) => tiktok.creatorInfo(url.searchParams.get('id')),
  'GET /api/tiktok/connect': async (req, url, res) => {
    let to;
    try { to = await tiktok.connectUrl(req); } catch (e) { to = `/#/settings?error=${encodeURIComponent(e.message)}`; }
    res.writeHead(302, { Location: to }).end();
  },
  'GET /api/tiktok/callback': (req, url, res) => { res.writeHead(302, { Location: url.searchParams.get('connected') ? '/#/settings?tiktok=1' : `/#/settings?error=${encodeURIComponent('TikTok was not connected. Try again.')}` }).end(); },
  'POST /api/tiktok/post': (req, url) => tiktok.post(req, url.searchParams),
  'POST /api/tiktok/sync': async (req) => tiktok.sync((await readJson(req)).account),
  // Instagram Reels (through Zernio on the same API key)
  'GET /api/instagram/accounts': () => tiktok.instagramAccounts(),
  'GET /api/instagram/connect': async (req, url, res) => {
    let to;
    try { to = await tiktok.connectUrl(req, 'instagram'); } catch (e) { to = `/#/settings?error=${encodeURIComponent(e.message)}`; }
    res.writeHead(302, { Location: to }).end();
  },
  'GET /api/instagram/callback': (req, url, res) => { res.writeHead(302, { Location: url.searchParams.get('connected') ? '/#/settings?instagram=1' : `/#/settings?error=${encodeURIComponent('Instagram was not connected. Make sure it is a Creator or Business account linked to a Facebook Page.')}` }).end(); },
  'POST /api/instagram/post': (req, url) => tiktok.postInstagram(req, url.searchParams),
  'GET /api/analytics/youtube': (req, url) => youtubeAnalytics.analytics(range(url)),
  'GET /api/analytics/tiktok': (req, url) => tiktok.analytics(range(url), url.searchParams.get('account')),

  // Generate & post, schedules, automations
  'GET /api/posts': () => autopost.list(),
  'POST /api/posts': async (req) => autopost.fromClip(await readJson(req)),
  'POST /api/posts/upload': (req, url) => autopost.fromUpload(req, url.searchParams.get('name')),
  'POST /api/posts/edit': async (req) => autopost.edit(await readJson(req)),
  'POST /api/posts/parts': async (req) => autopost.fromParts(await readJson(req)),
  'POST /api/posts/check': async (req) => { const account = text((await readJson(req)).account, 60); if (!account) throw Object.assign(new Error('Choose an account.'), { status: 400 }); return autopost.checkTikTok({ account }); },
  'POST /api/posts/again': async (req) => autopost.postAgain(await readJson(req)),
  'GET /api/accounts': () => accounts.overview(),
  'POST /api/accounts/login': async (req) => firefox.openSignup({ account: text((await readJson(req)).account, 60), login: true, openGmail: false }),
  'POST /api/posts/rewrite': async (req) => autopost.rewrite(await readJson(req)),
  // A post first; with none to do, a profile change from the government, only to an extension of this very version
  // (an older one reloads itself on this answer, and a job handed to it would be lost).
  'POST /api/ext/next': async (req) => {
    const b = await readJson(req), r = autopost.extNext(b);
    if (r.id || r.firefoxOnly || b.version !== autopost.EXT_VERSION) return r;
    const profile = city.profileFor(text(b.account, 60));
    return { ...r, profile, scout: profile ? null : scout.next(text(b.account, 60)) };
  },
  // Firefox's add-on checking in for its other accounts while one job runs: noted, nothing handed out.
  'POST /api/ext/alive': async (req) => autopost.extNext({ ...(await readJson(req)), busy: true }),
  'GET /api/ext/firefox-cmd': () => firefox.takeCommand(),
  'POST /api/ext/firefox-cmd-done': async (req) => firefox.finishCommand(await readJson(req)),
  'POST /api/ext/session-expired': async (req) => { const b = await readJson(req); firefox.markExpired(text(b.account, 60), text(b.reason, 160)); return { ok: true }; },
  'POST /api/ext/bind-account': async (req) => agents.rebindChannelAccount(await readJson(req)),
  'GET /api/firefox/accounts': () => ({ ...firefox.status(), used: [...new Set([...autopost.automations().flatMap((a) => a.ext || []), ...agents.view().agents.map((a) => a.account).filter(Boolean)])] }),
  'POST /api/firefox/open-signup': async (req) => firefox.openSignup(await readJson(req)),
  'POST /api/ext/scout': async (req) => { const b = await readJson(req); return scout.done({ id: text(b.id, 40), error: b.error ? text(b.error, 300) : '', samples: b.samples }); },
  'GET /api/scout': () => scout.view(),
  'POST /api/scout/account': async (req) => scout.setAccount((await readJson(req)).account),
  'POST /api/scout/run': () => scout.runNow(),
  'POST /api/ext/profile': async (req) => { const b = await readJson(req); return city.profileDone({ id: text(b.id, 40), error: b.error ? text(b.error, 300) : '', later: +b.later || 0 }); },
  // The extension's own: one post's caption and its video (it used to download the whole post list).
  'GET /api/ext/post': (req, url) => { const p = autopost.posts().find((x) => x.id === url.searchParams.get('id')); if (!p) throw Object.assign(new Error('That post no longer exists in Vexel.'), { status: 404 }); return { caption: Object.values(p.tt || {}).find((o) => o.caption)?.caption || p.caption || p.title || '', title: p.title }; },
  'GET /api/ext/video': (req, url, res) => sendVideo(req, res, autopost.extVideo(url.searchParams.get('id'))),
  'GET /api/ext/picture': (req, url, res) => { const p = city.picture(text(url.searchParams.get('id'), 40)); sendVideo(req, res, p.file, p.type); },
  'POST /api/ext/result': async (req) => { const p = autopost.extResult(await readJson(req)); return { status: p.status }; },
  'POST /api/posts/move': async (req) => autopost.move(await readJson(req)),
  'GET /api/calendar': (req, url) => {
    const days = Math.min(60, Math.max(7, +url.searchParams.get('days') || 30));
    const past = Math.min(90, Math.max(7, +url.searchParams.get('past') || 35));
    const readyShortsCount = shorts.list().reduce((sum, j) => sum + (j.clips || []).filter((c) => c.version).length, 0);
    const plan = warmup.buildCalendarPlan({ posts: autopost.posts(), automations: autopost.automations(), readyShortsCount, upcomingDays: days, pastDays: past });
    return {
      ...plan,
      slots: [...autopost.openSlots(days).map((s) => ({ ...s, estimated: (s.at - Date.now()) > 3 * 86400000, source: 'automation' })), ...plan.projectedSlots],
    };
  },
  'GET /api/plan/forecast': () => {
    const readyShortsCount = shorts.list().reduce((sum, j) => sum + (j.clips || []).filter((c) => c.version).length, 0);
    return warmup.buildCalendarPlan({ posts: autopost.posts(), automations: autopost.automations(), readyShortsCount }).forecast;
  },
  'GET /api/warmup': () => warmup.listSchedules(),
  'POST /api/warmup': async (req) => { const b = await readJson(req); return warmup.saveSchedule(b.accountKey, b.schedule); },
  'DELETE /api/warmup': (req, url) => warmup.deleteSchedule(url.searchParams.get('accountKey')),
  'POST /api/autopilot': async (req) => warmup.setAutopilot((await readJson(req)).on === true),
  'GET /api/onboarding': () => {
    const s = getSettings();
    const uqPresets = uq.listPresets().filter((p) => !p.builtin);
    const splitVids = under.list().filter((x) => x.status === 'done');
    const tracked = streamers.list();
    const autos = autopost.automations();
    const blurList = Object.values(blur.list()).filter((b) => b.zones?.length > 0);
    const jobs = shorts.list();
    const allPosts = autopost.posts();
    return {
      steps: [
        { id: 'keys', title: 'Configure AI & API keys', desc: 'Add your AI provider (Claude/OpenAI/NVIDIA) or YouTube key.', href: '#/settings', done: !!(s.anthropicApiKey || s.openaiApiKey || s.youtubeApiKey) },
        { id: 'accounts', title: 'Connect a publishing account', desc: 'Connect YouTube, TikTok, or Instagram Reels (Creator/Business).', href: '#/settings', done: !!(s.youtubeAccounts?.length || s.zernioKey) },
        { id: 'uniqualize', title: 'Create an Uniqualize preset', desc: 'Customize stacked webcam/No-Cam, fonts, animations & effects.', href: '#/uniqualize', done: uqPresets.length > 0 },
        { id: 'split', title: 'Generate a Satisfying split video', desc: 'Build 1080p physics scenes in Satisfying Studio.', href: '#/split', done: splitVids.length > 0 },
        { id: 'source', title: 'Track a live streamer or automation', desc: 'Add a Twitch/YouTube/Kick streamer or YouTube automation.', href: '#/streamers', done: tracked.length > 0 || autos.length > 0 },
        { id: 'safety', title: 'Set Ad Blur or Content Safety Guard', desc: 'Configure webcam blur zones or profanity/18+ protection.', href: '#/settings', done: blurList.length > 0 || s.skipProfanityYouTube === 'on' || s.censorProfanitySubs === 'on' || s.skipAdult18 === 'on' },
        { id: 'publish', title: 'Clip & schedule with warm-up', desc: 'Cut your first clip and check your 30-day Runway Calendar.', href: '#/calendar', done: jobs.some((j) => j.status === 'done') || allPosts.length > 0 },
      ],
    };
  },

  // Control room, results, storage
  'GET /api/control': () => control.status(),
  'POST /api/control/autostart': async (req) => { control.autostart((await readJson(req)).on === true); return control.status(); },
  'GET /api/remote': () => remote.state(),
  'POST /api/remote': async (req) => { saveSettings({ remote: (await readJson(req)).on === true ? 'on' : 'off' }); return remote.apply(); },
  'POST /api/remote/new-key': () => remote.newKey(),
  'POST /api/remote/forget': () => remote.forget(),
  'POST /api/remote/reconnect': () => remote.reconnect(),
  'POST /api/remote/test': async () => { if (!(await remote.tell(await control.summary()))) throw Object.assign(new Error('Send any message to your bot in Telegram first, then try again.'), { status: 400 }); return { ok: true }; },
  'POST /api/control/update-ytdlp': () => control.updateYtdlp(),
  'POST /api/control/test-alert':() => { control.toast('Vexel', 'Alerts work. You will see one when something needs you.'); return { ok: true }; },
  'GET /api/storage': () => control.storage(),
  'POST /api/storage/clean-posted': () => control.cleanPosted(),
  'POST /api/storage/clean-all': async (req) => control.cleanAll(await readJson(req)),
  'GET /api/results': (req, url) => results.report(autopost.posts(), text(url.searchParams.get('account'), 200)),
  'GET /api/results/winners': (req, url) => winnerLoop.analyzeWinners(autopost.posts(), text(url.searchParams.get('autoId'), 60)),
  'GET /api/recap': () => results.recap(autopost.posts(), shorts.list()),
  'POST /api/results/refresh': async (req) => { const { account } = await readJson(req); await results.refresh(autopost.posts()); return results.report(autopost.posts(), text(account, 200)); },
  'POST /api/results/advice': async (req) => results.advice(results.report(autopost.posts(), text((await readJson(req)).account, 200))),
  'POST /api/posts/by-hand': async (req) => autopost.postedByHand(await readJson(req)),
  'POST /api/posts/bulk': async (req) => {
    const r = autopost.bulkAction(await readJson(req));
    if (r.scheduledIds?.length) agents.markAsked(r.scheduledIds);
    return r;
  },
  'POST /api/posts/thumb': async (req) => autopost.newThumb(await readJson(req)),
  'DELETE /api/posts': (req, url) => { autopost.remove(url.searchParams.get('id')); return { ok: true }; },
  'GET /api/posts/video': (req, url, res) => sendVideo(req, res, autopost.videoPath(url.searchParams.get('id'))),
  'GET /api/posts/thumb': (req, url, res) => { const t = autopost.thumb(url.searchParams.get('id')); sendVideo(req, res, t.file, t.type); },
  'POST /api/automations': async (req) => {
    const saved = autopost.saveAutomation(await readJson(req));
    if (saved.source === 'streamers') streamers.syncFromAutomation(saved);
    return saved;
  },
  'POST /api/automations/run': async (req) => autopost.runNow((await readJson(req)).id),
  'POST /api/automations/idea': async (req) => autopost.addIdea(await readJson(req)),
  'POST /api/pilot/apply': async (req) => { const b = await readJson(req); return pilot.apply(b.id, b.change); },
  'POST /api/pilot/dismiss': async (req) => pilot.dismiss((await readJson(req)).id),
  'POST /api/pilot/undo': async (req) => pilot.undo((await readJson(req)).id),
  'GET /api/agents': () => agents.view(),
  'POST /api/agents/bot': async (req) => { const b = await readJson(req); return agents.setBot({ id: text(b.id, 60), token: text(b.token, 120) }); },
  'POST /api/agents/channel': async (req) => { const b = await readJson(req); return agents.createChannel({ banner: text(b.banner, 60), account: text(b.account, 30), profile: text(b.profile, 30), brief: text(b.brief, 500), freedom: text(b.freedom, 5) }); },
  'POST /api/agents/launch': async (req) => agents.launchChannel(await readJson(req)),
  'POST /api/city/avatar': async (req) => city.saveAvatar(await readRaw(req, 10e6), req.headers['content-type']),
  'POST /api/agents/edit': async (req) => { const b = await readJson(req); return agents.edit({ id: text(b.id, 60), on: b.on, freedom: text(b.freedom, 5), name: text(b.name, 20) }); },
  'POST /api/agents/settings': async (req) => agents.updateChannelSettings(await readJson(req)),
  'POST /api/agents/say': async (req) => { const b = await readJson(req); return agents.answer(text(b.to, 60), text(b.text, 2000)); },
  'POST /api/agents/answer': async (req) => { const b = await readJson(req); return agents.resolve(text(b.id, 60), b.yes === true); },
  'POST /api/agents/retry': async (req) => agents.retry(text((await readJson(req)).id, 60)),
  'POST /api/agents/reddit': async (req) => { const b = await readJson(req); return agents.setReddit({ id: text(b.id, 60), secret: text(b.secret, 80) }); },
  'POST /api/agents/leave': () => agents.forgetGroup(),
  'POST /api/agents/clone': async (req) => { const b = await readJson(req); return agents.cloneChannel({ from: text(b.from, 60), niche: text(b.niche, 40), account: text(b.account, 30), profile: text(b.profile, 30) }); },
  'POST /api/agents/note': async (req) => agents.note({ text: text((await readJson(req)).text, 3500) }), // Gudjer's weekly review, from Claude Code
  'POST /api/agents/weekly': () => { agents.weekly().catch((e) => agents.say('chief', `The weekly report failed: ${e.message}`)); return agents.view(); },
  'POST /api/agents/meeting': () => { agents.meeting({ asked: true }).catch((e) => agents.say('chief', `The meeting failed: ${e.message}`)); return agents.view(); },
  'POST /api/agents/research': () => { agents.research().catch((e) => agents.say('scout', `Research failed: ${e.message}`)); return agents.view(); },
  'DELETE /api/agents': (req, url) => agents.remove(text(url.searchParams.get('id'), 60)),
  'GET /api/city': () => ({ ...city.city(), busy: city.busy() }),
  'POST /api/city/court': () => city.courtNow(),
  'POST /api/city/undo': () => city.undo(),
  'POST /api/city/recruit/ideas': () => city.recruitIdeas(),
  'POST /api/city/recruit': async (req) => { const b = await readJson(req); return city.recruit({ idea: b.idea, handle: text(b.handle, 30), profile: text(b.profile, 30) }); },
  'POST /api/chrome/fix': async (req) => chrome.fix(text((await readJson(req)).account, 60)),
  'GET /api/news': () => news.list(),
  'POST /api/news': () => news.writeNow(),
  'GET /api/backup': () => backup.list(),
  'POST /api/backup': () => backup.backup(),
  'GET /api/comments': () => optimize.inbox(),
  'GET /api/titletests': () => titletest.list(),
  'POST /api/titletests': async (req) => { const b = await readJson(req); return titletest.start({ id: text(b.id, 20), b: text(b.b, 100) }); },
  'DELETE /api/titletests': (req, url) => titletest.stop(text(url.searchParams.get('id'), 20)),
  'POST /api/city/lawyer': async (req) => city.hireLawyer(text((await readJson(req)).id, 40)),
  // vote: true (guilty), false (not guilty) or null (the judge decides now)
  'POST /api/city/jury': async (req) => { const b = await readJson(req); return city.juryVote(typeof b.vote === 'boolean' ? b.vote : undefined, +b.at || 0); },
  'POST /api/city/buy': async (req) => { const b = await readJson(req); return city.buy(text(b.id, 40), text(b.item, 20)); },
  'POST /api/city/election': () => city.electionNow(),
  'GET /api/city/press': (req, url, res) => { const p = city.pressPicture(text(url.searchParams.get('id'), 40)); sendVideo(req, res, p.file, p.type); },
  'POST /api/city/profile': async (req) => city.queueProfile(text((await readJson(req)).id, 40)),
  'GET /api/chrome': () => chrome.state(),
  'GET /api/map': () => nicheMap.map(autopost.posts(), autopost.automations()),
  'POST /api/map/advice': async (req) => nicheMap.advice(autopost.posts(), text((await readJson(req)).account, 200)),
  'GET /api/radar': (req, url) => radar.ideas(text(url.searchParams.get('niche'), 100) || autopost.automations().find((a) => a.niche?.length)?.niche[0] || ''), // no niche: the first automation's
  'DELETE /api/automations': (req, url) => { autopost.removeAutomation(url.searchParams.get('id')); return { ok: true }; },

  // Second videos for split-screen clips
  'GET /api/under': () => ({ videos: under.list(), kinds: under.kinds(), styles: under.styles(), studioCards: under.studioCards(), settings: under.getSettings() }),
  'POST /api/under': (req, url) => under.upload(req, url.searchParams.get('name')),
  'POST /api/under/generate': async (req) => { const b = await readJson(req); return under.generate(b.kind || b.card, b.options, { duration: b.duration, sound: b.sound, name: b.name, seed: b.seed, params: b.params }); },
  'POST /api/under/batch': async (req) => under.generateBatch(await readJson(req)),
  'POST /api/under/update': async (req) => { const b = await readJson(req); return under.update(b.id, { name: b.name, enabled: b.enabled }); },
  'POST /api/under/settings': async (req) => under.saveSettings(await readJson(req)),
  'DELETE /api/under': (req, url) => { under.remove(url.searchParams.get('id')); return { ok: true }; },
  'GET /api/under/thumb': (req, url, res) => { res.setHeader('Cache-Control', 'max-age=86400'); sendVideo(req, res, under.thumbPath(url.searchParams.get('id')), 'image/jpeg'); },
  'GET /api/under/media': (req, url, res) => {
    const id = url.searchParams.get('id');
    if (url.searchParams.get('download')) {
      const it = under.get(id);
      const safe = String(it.name || 'satisfying').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'satisfying';
      res.setHeader('Content-Disposition', `attachment; filename="${safe}.mp4"`);
    }
    sendVideo(req, res, under.mediaPath(id));
  },

  // AI video studio
  'GET /api/studio': () => studio.options(),
  'POST /api/studio': async (req) => { const { made, ...o } = await readJson(req); return shorts.createFromTopic(new URLSearchParams(o), made, {}, { byHand: true }); },
  'POST /api/studio/resume': async (req) => { const b = await readJson(req); return shorts.resumeStudio({ id: b.id, scenes: b.scenes }); },
  'POST /api/studio/scene': async (req) => shorts.editScene(await readJson(req)),
  'POST /api/studio/shot': (req, url) => shorts.uploadShot(req, url.searchParams.get('id'), url.searchParams.get('scene')),
  'GET /api/studio/shot': (req, url, res) => { const f = shorts.shotPath(url.searchParams.get('id'), url.searchParams.get('file')); res.setHeader('Cache-Control', 'max-age=86400'); sendVideo(req, res, f.file, f.type); },
  'POST /api/studio/review': async (req) => { const b = await readJson(req); return shorts.review({ id: text(b.id, 60), effort: b.effort === 'high' ? 'high' : 'low' }); },

  // Templates: saved looks with a video style; copy a style from a video; test it
  'POST /api/templates/test': async (req) => templates.test(text((await readJson(req)).id, 60)),
  'GET /api/templates/image': (req, url, res) => sendVideo(req, res, templates.imagePath(text(url.searchParams.get('id'), 60)), 'image/jpeg'),
  'POST /api/templates/extract': async (req) => { const b = await readJson(req); return templates.extract({ url: need(text(b.url, 500), 'Paste a link first.'), name: text(b.name, 40) }); },
  'POST /api/templates/extract-file': (req, url) => templates.extract({ req, name: text(url.searchParams.get('name'), 40) }),
  'POST /api/thumbs/style': async (req) => templates.channelStyle(text((await readJson(req)).channel, 200)),
  'POST /api/thumbs/describe': (req) => templates.describe(req),

  // Media Lab
  'POST /api/media/read': async (req) => media.read((await readJson(req)).url),
  'POST /api/media/subtitles': async (req) => { const b = await readJson(req); return media.subtitles(b.url, text(b.lang, 12)); },
  'GET /api/media': () => media.list(),
  'POST /api/media': async (req) => media.start(await readJson(req)),
  'DELETE /api/media': (req, url) => media.remove(text(url.searchParams.get('id'), 60)),
  'GET /api/media/file': (req, url, res) => { const f = media.filePath(text(url.searchParams.get('id'), 60)); if (url.searchParams.get('download')) res.setHeader('Content-Disposition', `attachment; filename="${f.name}"`); sendVideo(req, res, f.file, f.type); },
  'POST /api/studio/ideas': async (req) => { const b = await readJson(req); return { ideas: await studio.ideas(need(text(b.niche, 200), 'Write a niche first.'), []) }; },

  // Saved looks
  'GET /api/presets': () => presets.list(),
  'POST /api/presets': async (req) => presets.add(await readJson(req)),
  'DELETE /api/presets': (req, url) => presets.remove(url.searchParams.get('id')),

  // Music
  'GET /api/music': () => ({ tracks: music.list(), moods: music.moods() }),
  'POST /api/music': (req, url) => music.upload(req, url.searchParams.get('name')),
  'POST /api/music/generate': async (req) => music.generate((await readJson(req)).mood),
  'DELETE /api/music': (req, url) => { music.remove(url.searchParams.get('id')); return { ok: true }; },
  'GET /api/music/media': (req, url, res) => sendVideo(req, res, music.mediaPath(url.searchParams.get('id')), 'audio/mp4'),

  // Uniqualization Studio (presets, fonts, assets, music, live sample, FFmpeg test-render)
  'GET /api/fonts': () => ({ fonts: uq.listFonts() }),
  'GET /api/uq': () => uq.listState(),
  'POST /api/uq': async (req) => {
    const b = await readJson(req);
    if (b.action === 'save') return uq.savePreset({ id: b.id, preset: b.preset });
    if (b.action === 'delete') return uq.deletePreset(b.id);
    if (b.action === 'assign') return { assign: uq.assignPreset({ target: b.target, presetId: b.presetId }) };
    if (b.action === 'test') return uq.startTestRender(b.preset);
    if (b.action === 'delete-asset') return uq.deleteAsset(b.file);
    throw Object.assign(new Error('Unknown uq action'), { status: 400 });
  },
  'GET /api/uq/test': () => uq.getTestStatus(),
  'PUT /api/uq/upload': async (req, url) => uq.uploadFile(await readRaw(req, 60e6), url.searchParams.get('kind') || 'asset', url.searchParams.get('name') || 'file'),
  'POST /api/uq/upload': async (req, url) => uq.uploadFile(await readRaw(req, 60e6), url.searchParams.get('kind') || 'asset', url.searchParams.get('name') || 'file'),
  'GET /api/uq/font': (req, url, res) => {
    const fp = uq.fontFilePath(url.searchParams.get('file'));
    res.setHeader('Cache-Control', 'max-age=604800');
    sendVideo(req, res, fp, uq.assetMime(fp));
  },
  'GET /api/uq/asset': (req, url, res) => {
    const fp = uq.assetPath(url.searchParams.get('file'));
    res.setHeader('Cache-Control', 'max-age=86400');
    sendVideo(req, res, fp, uq.assetMime(fp));
  },
  'GET /api/uq/sample': async (req, url, res) => {
    const fp = await uq.ensureSample();
    res.setHeader('Cache-Control', 'max-age=86400');
    sendVideo(req, res, fp, 'video/mp4');
  },
  'GET /api/uq/test-video': (req, url, res) => sendVideo(req, res, uq.testVideoPath(), 'video/mp4'),

  // Viral Faceless Formats Studio (Reddit Stories & Fake Text Chats)
  'GET /api/formats': () => ({ items: formats.list() }),
  'POST /api/formats': async (req) => formats.createFormatJob(await readJson(req)),
  'POST /api/formats/reddit-fetch': async (req) => formats.fetchRedditPost((await readJson(req)).url),
  'POST /api/formats/ai': async (req) => formats.generateFormatScript(await readJson(req)),
  'POST /api/formats/to-post': async (req) => formats.sendToPosts((await readJson(req)).id),
  'DELETE /api/formats': (req, url) => formats.remove(url.searchParams.get('id')),
  'GET /api/formats/video': (req, url, res) => sendVideo(req, res, formats.videoPath(url.searchParams.get('id'))),

  // Vexel Packaging Lab (Feed Simulator, Local CV Attention Heatmap, Swipe File, A/B Spy, Rescue Doctor)
  'GET /api/packaging/peers': (req, url) => packaging.fetchFeedPeers(url.searchParams.get('q') || ''),
  'POST /api/packaging/audit': async (req) => {
    const raw = await readRaw(req, 12e6);
    const body = raw.length ? JSON.parse(raw.toString('utf8')) : {};
    return packaging.analyzeThumbnailInput(body);
  },
  'GET /api/packaging/swipe': () => packaging.listSwipeFile(),
  'POST /api/packaging/swipe': async (req) => packaging.saveSwipeItem(await readJson(req)),
  'DELETE /api/packaging/swipe': (req, url) => packaging.deleteSwipeItem(url.searchParams.get('id')),
  'POST /api/packaging/remix': async (req) => packaging.remixSwipeItem(await readJson(req)),
  'GET /api/packaging/trackers': () => packaging.listTrackers(),
  'POST /api/packaging/trackers': async (req) => packaging.addTracker(await readJson(req)),
  'POST /api/packaging/trackers/check': () => packaging.checkTrackers(),
  'DELETE /api/packaging/trackers': (req, url) => packaging.removeTracker(url.searchParams.get('id')),
  'POST /api/packaging/rescue': async (req) => packaging.rescueVideo(await readJson(req)),

  // Vexel Script Lab (Viral Deconstructor, Script Coach & WPM Timer, Hook Grader, YouTube Upload Kit)
  'POST /api/scriptlab/pacing': async (req) => {
    const b = await readJson(req);
    return scriptlab.analyzeScriptPacing(b.script, b);
  },
  'POST /api/scriptlab/deconstruct': async (req) => scriptlab.deconstructVideo(await readJson(req)),
  'POST /api/scriptlab/hook-grade': async (req) => scriptlab.gradeAndRewriteHook(await readJson(req)),
  'POST /api/scriptlab/upload-kit': async (req) => scriptlab.buildUploadKit(await readJson(req)),

  // Vexel Growth Intelligence (NexLev Niche RPM Explorer, ViewStats Projections, Daily Pulse)
  'GET /api/growth/niches': () => ({ niches: growth.listNiches() }),
  'GET /api/growth/niche-scan': (req, url) => growth.scanNicheBreakouts(url.searchParams.get('q') || ''),
  'POST /api/growth/subniches': async (req) => growth.findSubNiches(await readJson(req)),
  'POST /api/growth/projections': async (req) => growth.computeChannelProjections(await readJson(req)),
  'GET /api/growth/pulse': () => growth.buildDailyPulse(),

  // Brand Sync (Telegram bots & group rebrand)
  'POST /api/brand/sync-telegram': async (req) => brandSync.syncTelegramBrand(await readJson(req)),

  // Live Streamer Tracker (Twitch, YouTube, Kick) & 4-Axis Moment Scoring Table
  'GET /api/streamers': () => streamers.dashboard(),
  'POST /api/streamers': async (req) => streamers.addOrUpdate(await readJson(req)),
  'POST /api/streamers/stages': async (req) => streamers.setStages(await readJson(req)),
  'POST /api/streamers/check': async (req) => streamers.checkLive((await readJson(req)).id),
  'POST /api/streamers/stop-all': async (req) => streamers.stopAll((await readJson(req)).on !== false),
  'POST /api/streamers/publish': async (req) => streamers.publishMoment(await readJson(req)),
  'DELETE /api/streamers': (req, url) => streamers.remove(url.searchParams.get('id')),

  // Per-streamer / per-target webcam ad blur zones
  'GET /api/blur': (req, url) => {
    const t = url.searchParams.get('target');
    return t ? blur.get(t) : { targets: blur.list() };
  },
  'POST /api/blur': async (req) => {
    const b = await readJson(req);
    return blur.save(b.target, { zones: b.zones, ref: b.ref });
  },
  'DELETE /api/blur': (req, url) => blur.remove(url.searchParams.get('target')),
  'GET /api/blur/frame': async (req, url, res) => {
    const fp = await blur.framePath(url.searchParams.get('target') || 'sample');
    res.setHeader('Cache-Control', 'no-cache');
    sendVideo(req, res, fp, 'image/jpeg');
  },

  // Banners
  'GET /api/banners': () => banners.list(),
  'POST /api/banners': async (req, url) => banners.create(await readRaw(req, 100e6), req.headers['content-type'], JSON.parse(url.searchParams.get('settings') || '{}')),
  'POST /api/banners/update': async (req) => banners.update(await readJson(req)),
  'POST /api/banners/media': async (req, url) => banners.replaceMedia(url.searchParams.get('id'), await readRaw(req, 100e6), req.headers['content-type']),
  'DELETE /api/banners': (req, url) => { banners.remove(url.searchParams.get('id')); return { ok: true }; },
  'GET /api/banners/media': (req, url, res) => { const id = url.searchParams.get('id'); sendVideo(req, res, banners.mediaPath(id), banners.get(id).type); },

  // Shorts maker
  'GET /api/shorts': () => shorts.list(),
  'POST /api/shorts': (req, url) => shorts.create(req, url.searchParams),
  'POST /api/shorts/link': async (req) => shorts.createFromLink(new URLSearchParams(await readJson(req))),
  'GET /api/shorts/text': (req, url) => shorts.clipText(url.searchParams.get('id'), url.searchParams.get('clip')),
  'POST /api/shorts/clip': async (req) => shorts.editClip(await readJson(req)),
  'POST /api/shorts/series': async (req) => shorts.createSeries(await readJson(req)),
  'POST /api/shorts/broll': async (req) => shorts.addBroll(await readJson(req)),
  'POST /api/shorts/hooks': async (req) => shorts.createHookVariants(await readJson(req)),
  'POST /api/shorts/dub': async (req) => shorts.translateAndDub(await readJson(req)),
  'POST /api/shorts/rerender': async (req) => shorts.rerender(await readJson(req)),
  'POST /api/shorts/stop': async (req) => shorts.stop((await readJson(req)).id),
  'DELETE /api/shorts': (req, url) => { shorts.remove(url.searchParams.get('id')); return { ok: true }; },
  'GET /api/shorts/file': (req, url, res) => sendVideo(req, res, shorts.clipPath(url.searchParams.get('id'), url.searchParams.get('clip'))),
};

// Streams an mp4 with Range support so the browser's player can seek.
function sendVideo(req, res, file, type = 'video/mp4') {
  const size = fs.statSync(file).size;
  const m = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  const start = m && m[1] ? +m[1] : 0, last = m && m[2] ? Math.min(+m[2], size - 1) : size - 1;
  // Short pieces: a paused player would otherwise keep the file open, and Windows then refuses to replace it.
  const end = m ? Math.min(last, start + 2e6 - 1) : last;
  if (start > end) return res.writeHead(416, { 'Content-Range': `bytes */${size}` }).end();
  res.writeHead(m ? 206 : 200, {
    'Content-Type': type, 'X-Content-Type-Options': 'nosniff', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1,
    ...(m && { 'Content-Range': `bytes ${start}-${end}/${size}` }),
  });
  pipeline(fs.createReadStream(file, { start, end }), res, () => {}); // closes the file when the browser goes away
}

const EXTENSION = 'chrome-extension://caeilhbechgnpfpkigmeiglcbjkamhni'; // the id from "key" in extension/manifest.json

export async function apiMiddleware(req, res, next) {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const handler = routes[`${req.method} ${url.pathname}`];
  if (!handler) return url.pathname.startsWith('/api/') ? send(res, 404, { error: 'Not found' }) : next();
  // Block other websites from posting to this local app (CSRF).
  const origin = req.headers.origin, extension = (origin === EXTENSION || (origin?.startsWith('moz-extension://') && firefox.extensionOrigins().includes(origin))) && url.pathname.startsWith('/api/ext/');
  const host = (() => { try { return new URL(origin).host; } catch { return null; } })(); // "null" from sandboxed pages
  if (req.method !== 'GET' && origin && !extension && host !== req.headers.host) return send(res, 403, { error: 'Forbidden' });
  // A page on another site must not even read: searches and pictures cost quota and credits (the extension uses /api/ext/ only).
  // Google and Zernio send you back to their callbacks as a whole page; nothing else may be reached from another site or port.
  const site = req.headers['sec-fetch-site'], signIn = /^\/api\/(youtube\/(auth|callback)|tiktok\/(connect|callback)|instagram\/(connect|callback))$/.test(url.pathname) && req.headers['sec-fetch-dest'] === 'document';
  if (['cross-site', 'same-site'].includes(site) && !signIn && !url.pathname.startsWith('/api/ext/')) return send(res, 403, { error: 'Forbidden' });
  try {
    const out = await handler(req, url, res);
    if (!res.writableEnded && !res.headersSent) send(res, 200, out);
  } catch (e) {
    const { status, message } = aiError(e);
    if (!res.headersSent) send(res, status, { error: message });
    else res.end();
  }
}
