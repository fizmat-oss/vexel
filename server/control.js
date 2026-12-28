// Control room: is everything running, what needs the user, how much space is left. Also desktop alerts, keeping the computer awake and starting with it.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { getSettings } from './settings.js';
import { renders } from './renderQueue.js';
import { run, howToInstall } from './ffmpeg.js';
import * as autopost from './autopost.js';
import * as shorts from './shorts.js';
import * as voices from './voices.js';
import * as remote from './remote.js';
import * as results from './results.js';
import { DATA } from './paths.js';
import { plainAccount } from './tiktok.js';
import * as chrome from './chrome.js';
import * as firefox from './firefoxAddon.js';
import * as cleanup from './cleanup.js';
import * as streamers from './streamers.js';
import { formatBytes } from './channelParams.js';

const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const free = () => { try { const s = fs.statfsSync(DATA); return s.bavail * s.bsize; } catch { return null; } };
export const GB = 1e9;
const plain = plainAccount;

// Everything that needs the user, worst first: bad (red) = posting or making videos stops until it is fixed, warn (orange) = one
// thing went wrong and the rest keeps working, ok = only good to know. Pure, so it can be tested.
const LEVELS = ['bad', 'warn', 'ok'];
export function problems({ posts, automations, seen, disk, voice, tools, started = 0, now = Date.now(), firefoxKnown = {}, firefoxError = null, firefoxExpired = [] }) {
  const out = [], add = (id, level, text, link, more) => out.push({ id, level, text, link, ...more });
  if (tools && !tools.ffmpeg) add('tool-ffmpeg', 'bad', `FFmpeg is not installed, so no video can be made. In a terminal run: ${howToInstall('ffmpeg')}, then restart Vexel.`, null);
  if (tools && !tools.ytdlp) add('tool-ytdlp', 'bad', `yt-dlp is not installed: links, clips from YouTube and TikTok numbers need it. In a terminal run: ${howToInstall('yt-dlp')}, then restart Vexel.`, null);
  const age = tools?.ytdlp && ytdlpAge(tools.ytdlpVersion, now);
  if (age > 60) add('tool-ytdlp-old', 'ok', `yt-dlp is ${age} days old. YouTube changes often break old copies: press Update yt-dlp below.`, null);
  for (const p of posts.filter((x) => x.status === 'error')) {
    const [key, why] = Object.entries(p.errors || {})[0] || ['', p.error];
    add(`post-${p.id}`, 'warn', `"${p.title || p.name}": ${why}`, '#/autopost', { group: `${key.startsWith('ext:') ? `${key.slice(4)}: ` : ''}${why}` });
  }
  for (const a of automations.filter((x) => x.on && x.error)) add(`auto-${a.id}-${a.error}`, 'warn', `Automation "${a.name}": ${a.error}`, '#/automations');
  for (const a of automations.filter((x) => x.pilotIdea)) add(`pilot-${a.id}-${a.pilotIdea.at}`, 'ok', `Autopilot idea for "${a.name}": ${a.pilotIdea.text}. ${a.pilotIdea.reason}`, '#/automations');
  // Accounts whose posts the extension must send within a day.
  const need = new Map();
  for (const p of posts) if (p.extAuto && ['scheduled', 'handoff'].includes(p.status) && p.at < now + 24 * 3600000) for (const n of p.ext || []) if (!p.results?.[`ext:${n}`]) need.set(plain(n), { name: n, due: need.get(plain(n))?.due || (p.status === 'handoff' && now - (p.handoffAt || p.at) > 5 * 60000) });
  for (const [k, { name, due }] of need) {
    const s = seen.find((x) => plain(x.account) === k);
    if (!s && now - started < 3 * 60000) continue; // just started: give Chrome time to answer
    const inFirefox = s?.browser === 'firefox' || firefoxKnown[k];
    if (inFirefox && !due) continue; // Firefox closes itself when idle and is opened (~1-2 min) once work is handed out: quiet till then is normal
    if (!s || now - s.at > 4 * 60000) add(`ext-${k}`, 'bad', inFirefox ? `Firefox for TikTok ${name} is not answering. Vexel opens Firefox with its add-on by itself; if Firefox is already open, close it fully (Ctrl+Shift+Q).` : `Chrome for TikTok ${name} is not answering. Open its Chrome profile and check the extension is on.`, '#/settings');
    else if (s.old) add(`extold-${k}`, 'bad', `Reload the extension for ${name}: open chrome://extensions in that profile and press the reload arrow. Until then nothing is posted there, because the old copy loses the caption.`, '#/settings');
  }
  if (firefoxError && now - firefoxError.at < 30 * 60000) add('firefox', 'bad', firefoxError.text, null);
  const used = new Set([...posts.filter((p) => ['scheduled', 'handoff'].includes(p.status)), ...automations.filter((a) => a.on)].flatMap((x) => (x.ext || []).map(plain)));
  for (const exp of (firefoxExpired || []).filter((e) => used.has(plain(e.account)))) add(`ff-exp-${plain(exp.account)}`, 'bad', `TikTok session expired for ${exp.account} (${exp.reason || 'logged out'}). Open AI Agents → Open in Firefox to sign back in.`, '#/agents');
  if (disk != null && disk < 5 * GB) add('disk', 'bad', `Only ${(disk / GB).toFixed(1)} GB left on the disk.`, '#/storage');
  const makes = automations.some((x) => x.on);
  if (makes && voice && !voice.running) add('voice', 'warn', 'VoiceStudio is closed. Clips and AI videos need it.', null);
  const waiting = posts.filter((x) => x.status === 'review').length;
  if (waiting) add(`review-${waiting}`, 'ok', `${waiting} post${waiting > 1 ? 's wait' : ' waits'} for you.`, '#/autopost');
  return out.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
}

export async function status() {
  const posts = autopost.posts(), automations = autopost.list().automations, now = Date.now(), seen = autopost.seen(), disk = free();
  const voice = await voices.status().catch(() => ({ running: false }));
  const job = shorts.list().find((j) => !['done', 'error', 'waiting'].includes(j.status)); // waiting = paused for your approval
  const s = getSettings(), tools = await checkTools();
  return {
    now, disk, renders: renders.status(), voice: voice.running, job: job && { name: job.name, step: job.step, progress: job.progress }, seen, tools,
    ai: !!(s.openaiApiKey || s.anthropicApiKey), youtube: s.youtubeAccounts.length, awake: s.keepAwake === 'on', autostart: [STARTUP.file, ...OLD_STARTUPS].some((f) => fs.existsSync(f)), alerts: s.alerts !== 'off',
    problems: problems({ posts, automations, seen, disk, voice, tools, started: G.started, now, firefoxKnown: firefox.knownAccounts(now), firefoxError: chrome.firefoxError(), firefoxExpired: firefox.expiredAccounts(now) }),
    // A channel watcher's next time is its next check for new videos.
    automations: automations.map((a) => ({ id: a.id, name: a.name, on: a.on, step: a.run ? `${a.run.title}: ${a.step || 'finishing'}` : '', watch: a.source === 'uploads', next: !a.on ? null : a.source === 'uploads' ? autopost.nextCheck(a, now) : autopost.slots(a, now, 8)[0] || null })),
    next: posts.filter((p) => ['scheduled', 'handoff'].includes(p.status)).sort((a, b) => a.at - b.at).slice(0, 6).map((p) => ({ id: p.id, title: p.title, at: p.at, yt: p.yt.length, tiktok: [...Object.keys(p.tt || {}).map(() => 'Zernio'), ...(p.ext || [])], status: p.status })),
    today: posts.filter((p) => p.postedAt && new Date(p.postedAt).toDateString() === new Date(now).toDateString()).length,
  };
}

// FFmpeg and yt-dlp, checked once: a program installed later is only found after Vexel restarts anyway.
// What it answers, '' when it is missing; one that does not answer within 15 s counts as there, so the control room never hangs on it.
const answer = (cmd, arg) => Promise.race([run(cmd, [arg]).then((v) => v.trim() || 'yes', () => ''), new Promise((ok) => setTimeout(ok, 15000, 'yes').unref())]);
const checkTools = () => (G.tools ??= Promise.all([answer('ffmpeg', '-version'), answer('yt-dlp', '--version')])
  .then(([ffmpeg, ytdlp]) => (G.found = { ffmpeg: !!ffmpeg, ytdlp: !!ytdlp, ytdlpVersion: /^\d{4}\.\d\d\.\d\d/.test(ytdlp) ? ytdlp : '' })));

// yt-dlp versions are release dates ("2026.10.26"): its age in days.
export function ytdlpAge(version, now = Date.now()) {
  const m = /^(\d{4})\.(\d\d)\.(\d\d)/.exec(version || '');
  return m ? Math.floor((now - Date.UTC(+m[1], m[2] - 1, +m[3])) / 86400000) : null;
}

// Windows copies come from winget and Mac ones from Homebrew (the README's way); on Linux yt-dlp updates itself.
export async function updateYtdlp() {
  if (G.updating) throw fail('yt-dlp is already being updated.');
  G.updating = true;
  try {
    const version = () => run('yt-dlp', ['--version']).then((v) => v.trim(), () => '');
    const before = await version();
    const [cmd, args] = process.platform === 'win32' ? ['winget', ['upgrade', '--id', 'yt-dlp.yt-dlp', '--exact', '--source', 'winget', '--disable-interactivity']] : process.platform === 'darwin' ? ['brew', ['upgrade', 'yt-dlp']] : ['yt-dlp', ['-U']];
    const said = await new Promise((ok) => execFile(cmd, args, { windowsHide: true, timeout: 300000 }, (e, out, err) => ok(`${out || ''}${err || ''}` || e?.message || '')));
    G.tools = null;
    checkTools(); // the light shows the new version
    const after = await version();
    if (after && after !== before) return { text: `yt-dlp updated: ${before || 'none'} → ${after}.` };
    if (after && /no (applicable|available|newer)|up.to.date|already installed/i.test(said)) return { text: `yt-dlp ${after} is already the newest.` };
    throw fail(`yt-dlp was not updated: ${said.trim().split('\n').slice(-2).join(' ').slice(0, 300) || 'no answer'}`, 500);
  } finally { G.updating = false; }
}

// ---------- desktop alerts ----------
const TOAST = `[Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
[Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom, ContentType = WindowsRuntime] | Out-Null
$e = { param($t) [Security.SecurityElement]::Escape($t) }
$x = New-Object Windows.Data.Xml.Dom.XmlDocument
$x.LoadXml("<toast launch='http://localhost:5173/' activationType='protocol'><visual><binding template='ToastGeneric'><text>$(& $e $env:GL_TITLE)</text><text>$(& $e $env:GL_TEXT)</text></binding></visual></toast>")
[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe').Show([Windows.UI.Notifications.ToastNotification]::new($x))`;
const ps = (script, env = {}) => spawn('powershell', ['-NoProfile', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { windowsHide: true, stdio: 'ignore', env: { ...process.env, ...env } });
export function toast(title, text) {
  const words = text.slice(0, 250);
  const p = process.platform === 'win32' ? ps(TOAST, { GL_TITLE: title, GL_TEXT: words })
    : process.platform === 'darwin' ? spawn('osascript', ['-e', 'on run a', '-e', 'display notification (item 2 of a) with title (item 1 of a)', '-e', 'end run', title, words], { stdio: 'ignore' })
      : spawn('notify-send', ['-a', 'Vexel', '--', title, words], { stdio: 'ignore' });
  p.on('error', () => {}); // no desktop here (a server): Home and Telegram still show it
}

// ---------- staying awake, starting with the computer ----------
const G = (globalThis.growthlabControl ??= { told: new Set(), awake: null });
G.started ??= Date.now();
const AWAKE = `$p = ${process.pid}
Add-Type -Namespace GL -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
while (Get-Process -Id $p -ErrorAction SilentlyContinue) { [GL.Power]::SetThreadExecutionState(2147483649) | Out-Null; Start-Sleep 30 }`; // the screen may still turn off
export function applyAwake() {
  const on = getSettings().keepAwake === 'on', pid = String(process.pid);
  if (on && !G.awake) {
    G.awake = process.platform === 'win32' ? ps(AWAKE)
      : process.platform === 'darwin' ? spawn('caffeinate', ['-i', '-w', pid], { stdio: 'ignore' })
        : spawn('systemd-inhibit', ['--what=sleep:idle', '--who=Vexel', '--why=Vexel is working', 'tail', `--pid=${pid}`, '-f', '/dev/null'], { stdio: 'ignore' });
    for (const over of ['exit', 'error']) G.awake.on(over, () => { G.awake = null; });
  } else if (!on && G.awake) { G.awake.kill(); G.awake = null; }
}
// The file that starts Vexel when you sign in. Pure, for tests.
export function startupFile(root, os_ = process.platform, home = os.homedir(), appData = process.env.APPDATA || home) {
  const p = os_ === 'win32' ? path.win32 : path.posix;
  if (os_ === 'win32') return { file: p.join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'Vexel.cmd'), text: `@echo off\r\nstart "Vexel" /min "${p.join(root, 'start.cmd')}"\r\n` };
  const sh = p.join(root, 'start.sh');
  if (os_ === 'darwin') {
    const xml = sh.replace(/&/g, '&amp;').replace(/</g, '&lt;');
    return { file: p.join(home, 'Library', 'LaunchAgents', 'com.vexel.start.plist'), text: `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>com.vexel.start</string>
<key>ProgramArguments</key><array><string>/bin/bash</string><string>${xml}</string></array>
<key>RunAtLoad</key><true/>
</dict></plist>
` };
  }
  const quoted = sh.replace(/[\\"`$]/g, '\\\\$&').replace(/%/g, '%%');
  return { file: p.join(home, '.config', 'autostart', 'vexel.desktop'), text: `[Desktop Entry]\nType=Application\nName=Vexel\nExec=/bin/bash "${quoted}"\n` };
}
const STARTUP = startupFile(fileURLToPath(new URL('..', import.meta.url)));
const OLD_STARTUPS = ['GrowthLab.cmd', 'Clipnaut.cmd'].map((f) => path.join(path.dirname(STARTUP.file), f)); // the names before Vexel
export function autostart(on) {
  for (const f of OLD_STARTUPS) fs.rmSync(f, { force: true });
  if (!on) { fs.rmSync(STARTUP.file, { force: true }); return; }
  fs.mkdirSync(path.dirname(STARTUP.file), { recursive: true });
  fs.writeFileSync(STARTUP.file, STARTUP.text);
}

// ---------- storage ----------
const size = (p) => cleanup.dirBytes(p);
export function storage() {
  const part = (name, label) => ({ name, label, bytes: size(path.join(DATA, name)) });
  return {
    free: free(),
    parts: [
      part('shorts', 'Shorts: videos and clips'),
      part('streamers-recordings', 'Live streamer raw recordings'),
      part('posts', 'Posts: videos ready or posted'),
      part('under', 'Split videos'),
      part('music', 'Music'),
      part('clips', 'Voice clips'),
      part('banners', 'Banners'),
    ],
    jobs: shorts.list().filter((j) => ['done', 'error'].includes(j.status)).map((j) => ({ id: j.id, name: j.name, clips: j.clips.length, automation: j.automation || '', createdAt: j.createdAt, bytes: size(path.join(DATA, 'shorts', j.id)) })).sort((a, b) => b.bytes - a.bytes),
    posted: autopost.posts().filter((p) => p.status === 'posted' && !p.videoGone).map((p) => ({ id: p.id, bytes: size(path.join(DATA, 'posts', p.id, 'video.mp4')) })),
  };
}
// Posted videos are online already: the copy here can go, the history stays.
export function cleanPosted() {
  return cleanup.cleanPostedVideos();
}
export function cleanAll(opts = {}) {
  return cleanup.cleanAll({ ...opts, includePosted: true });
}

// Failed posts of one account with the same reason share a line: 39 lines were cut off by Telegram and hid the cause.
export function alertLines(bad) {
  const groups = Map.groupBy(bad, (p) => p.group || p.id);
  return [...groups.values()].map((g) => (g.length > 1 ? `• ${g.length} posts, ${g[0].group}` : `• ${g[0].text}`));
}
// The same list for Telegram, the red ones apart from the orange ones.
export function alertText(list) {
  const part = (level, head) => { const l = list.filter((p) => p.level === level); return l.length ? `${head}\n${alertLines(l).join('\n')}` : ''; };
  return [part('bad', '🔴 Important, please fix:'), part('warn', '🟠 Small problem, the rest keeps working:')].filter(Boolean).join('\n\n');
}

// "How is the work going", as a Telegram message.
export async function summary() {
  const d = await status(), bad = d.problems.filter((p) => p.level !== 'ok'), when = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const day = results.recap(autopost.posts(), shorts.list(), d.now);
  return [
    `📊 Vexel, ${when(d.now)}`,
    alertText(bad) || '✅ Everything is running.',
    `📈 Last 24 hours: +${day.views} views, ${day.posted.length} posted${day.streak > 1 ? `, 🔥 ${day.streak} days in a row` : ''}`,
    `Posted today: ${d.today}`,
    d.next.length ? `Next posts:\n${d.next.slice(0, 4).map((p) => `• ${when(p.at)} ${p.title} (${[p.yt && 'YouTube', ...p.tiktok].filter(Boolean).join(', ')})`).join('\n')}` : 'Nothing scheduled.',
    d.automations.length ? `Automations:\n${d.automations.map((a) => `• ${a.name}: ${!a.on ? 'off' : a.step || (a.next ? `${a.watch ? 'next check' : 'next free time'} ${when(a.next)}` : 'waiting')}`).join('\n')}` : '',
    d.job ? `Working on: ${d.job.name} (${d.job.step} ${d.job.progress || ''})` : '',
    remote.link() ? `🔗 ${remote.link()}` : '',
  ].filter(Boolean).join('\n\n');
}
export async function scheduleText() {
  const when = (t) => new Date(t).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
  const upcoming = autopost.posts()
    .filter((p) => ['scheduled', 'handoff'].includes(p.status))
    .sort((a, b) => (a.at || 0) - (b.at || 0))
    .slice(0, 12);
  if (!upcoming.length) return '📅 No upcoming posts scheduled right now.';
  const lines = upcoming.map((p) => `• ${p.status === 'handoff' ? 'NOW' : when(p.at)} — ${p.automation || (p.ext || []).join(', ') || 'Post'}: ${String(p.title || p.name || '').slice(0, 50)}`);
  return `📅 Upcoming schedule (${upcoming.length} next):\n\n${lines.join('\n')}`;
}

export async function viewsText() {
  const all = autopost.posts();
  const day = results.recap(all, shorts.list(), Date.now());
  const rep = results.report(all);
  const top = (rep.rows || []).filter((r) => r.views > 0).sort((a, b) => b.views - a.views).slice(0, 5);
  return [
    `📈 Views & Performance`,
    `• Last 24h: +${day.views.toLocaleString()} views across ${day.posted.length} post${day.posted.length === 1 ? '' : 's'}${day.streak > 1 ? ` · 🔥 ${day.streak}-day streak` : ''}`,
    top.length ? `Top videos:\n${top.map((r) => `• ${r.views.toLocaleString()} views — ${String(r.title || '').slice(0, 48)} (${r.account || ''})`).join('\n')}` : 'No view counts recorded yet.',
  ].join('\n\n');
}

export async function cleanDiskText() {
  const r = cleanAll({ forceAllDone: true });
  const freeNow = free();
  return [
    `🧹 Disk cleanup complete: freed ${formatBytes(r.bytes)}`,
    `• Raw stream recordings removed: ${r.recordings} (${formatBytes(r.breakdown.recordings)})`,
    `• Old Shorts jobs removed: ${r.shorts} (${formatBytes(r.breakdown.shorts)})`,
    `• Posted video copies dropped: ${r.posted} (${formatBytes(r.breakdown.posted)})`,
    freeNow != null ? `💾 Free space on PC now: ${formatBytes(freeNow)}` : '',
  ].filter(Boolean).join('\n');
}

export function pauseMenu() {
  const autos = autopost.automations();
  const rows = autos.map((a) => [{ text: `${a.on ? '⏸ Pause' : '▶️ Resume'} ${a.name}`, callback_data: `ctl:toggle:${a.id}` }]);
  rows.push([
    { text: '⏸ Pause All', callback_data: 'ctl:all:off' },
    { text: '▶️ Resume All', callback_data: 'ctl:all:on' },
  ]);
  const summaryLines = autos.map((a) => `• ${a.on ? '🟢' : '⏸'} ${a.name} (${a.ext?.join(', ') || a.source})`);
  return {
    text: `🎛 Channel Controls\n\n${summaryLines.join('\n') || 'No automations yet.'}\n\nTap any button below to pause or resume:`,
    reply_markup: { inline_keyboard: rows },
  };
}

export function togglePause(action, id) {
  const autos = autopost.automations();
  if (action === 'all') {
    const on = id === 'on';
    for (const a of autos) autopost.patchAuto(a.id, { on });
    streamers.stopAll(!on);
  } else if (action === 'toggle') {
    const hit = autos.find((a) => a.id === id);
    if (hit) autopost.patchAuto(hit.id, { on: !hit.on });
  }
  return pauseMenu();
}

export function reviewMenu() {
  const waiting = autopost.posts().filter((p) => p.status === 'review').sort((a, b) => (a.at || a.createdAt || 0) - (b.at || b.createdAt || 0));
  if (!waiting.length) return { text: '✅ No posts waiting for review right now.' };
  const when = (t) => (t ? new Date(t).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' }) : 'unscheduled');
  const lines = waiting.slice(0, 8).map((p, i) => `${i + 1}. ${String(p.title || p.name || 'Untitled').slice(0, 48)} (${p.automation || (p.ext || []).join(', ') || 'draft'} · ${when(p.at)})`);
  const rows = [
    [
      { text: `✅ Approve & Schedule All (${waiting.length})`, callback_data: 'rev:all:approve' },
      { text: '🗑 Delete All', callback_data: 'rev:all:delete' },
    ],
    ...waiting.slice(0, 4).map((p) => [
      { text: `✅ ${String(p.title || p.name || 'Post').slice(0, 26)}`, callback_data: `rev:ok:${p.id}` },
      { text: '❌', callback_data: `rev:del:${p.id}` },
    ]),
  ];
  return {
    text: `👀 Waiting for review (${waiting.length}):\n\n${lines.join('\n')}${waiting.length > 8 ? `\n…and ${waiting.length - 8} more in Vexel → Posts.` : ''}`,
    reply_markup: { inline_keyboard: rows },
  };
}

export async function handleReviewAction(action, target) {
  const { markAsked } = await import('./agents.js');
  if (action === 'all' && target === 'approve') {
    const r = autopost.bulkAction({ action: 'approve_schedule' });
    if (r.scheduledIds?.length) markAsked(r.scheduledIds);
    return { ...reviewMenu(), toast: `Approved & scheduled ${r.count} posts!` };
  }
  if (action === 'all' && target === 'delete') {
    const r = autopost.bulkAction({ action: 'delete_review' });
    return { ...reviewMenu(), toast: `Deleted ${r.count} waiting posts.` };
  }
  if (action === 'ok' && target) {
    const r = autopost.bulkAction({ action: 'approve_schedule', ids: [target] });
    if (r.scheduledIds?.length) markAsked(r.scheduledIds);
    return { ...reviewMenu(), toast: r.count ? 'Scheduled!' : 'Missing target or title — open in Vexel.' };
  }
  if (action === 'del' && target) {
    autopost.bulkAction({ action: 'delete_review', ids: [target] });
    return { ...reviewMenu(), toast: 'Deleted.' };
  }
  return reviewMenu();
}

remote.setHandlers({ status: summary, schedule: scheduleText, views: viewsText, clean: cleanDiskText, pauseMenu, togglePause, reviewMenu, handleReviewAction });

// Pure. Post was pressed but TikTok gave no answer: Vexel looks on the profile first and alerts only if it is not found in time.
export const beingLookedUp = (p, now = Date.now()) => p.status === 'error' && (p.ext || []).some((n) => autopost.unconfirmed(p, n) && !p.checked?.[n] && now - (p.claims?.[n] || 0) < 75 * 60000);

export function tick() {
  const list = problems({ posts: autopost.posts().filter((p) => !beingLookedUp(p)), automations: autopost.automations(), seen: autopost.seen(), disk: free(), voice: null, tools: G.found, started: G.started, firefoxKnown: firefox.knownAccounts(), firefoxError: chrome.firefoxError(), firefoxExpired: firefox.expiredAccounts() });
  const bad = list.filter((p) => p.level !== 'ok'), fresh = bad.filter((p) => !G.told.has(p.id));
  for (const id of G.told) if (!bad.some((p) => p.id === id)) G.told.delete(id); // solved: may be told again later
  for (const p of fresh) G.told.add(p.id);
  if (fresh.length) remote.tell(alertText(fresh));
  // Each post that went out, once; and a summary every morning.
  const posted = autopost.posts().filter((p) => p.status === 'posted');
  if (G.posted) for (const p of posted.filter((x) => !G.posted.has(x.id))) remote.tell(`✅ Posted: ${p.title}\n${Object.entries(p.results).map(([k, r]) => `• ${k.replace(/^ext:/, 'TikTok ')}${r.url ? ` ${r.url}` : ''}`).join('\n')}`);
  G.posted = new Set(posted.map((p) => p.id));
  const today = new Date().toDateString();
  if (new Date().getHours() >= 9 && G.digest !== today) { if (G.digest) summary().then(remote.tell).catch(() => {}); G.digest = today; }
  if (fresh.length && getSettings().alerts !== 'off') toast(fresh.length > 1 ? `Vexel: ${fresh.length} things need you` : 'Vexel needs you', fresh.map((p) => p.text).join(' · '));
}
if (!process.env.NODE_TEST_CONTEXT) {
  clearInterval(G.timer);
  G.timer = setInterval(() => { try { tick(); } catch (e) { console.error('Control:', e.message); } }, 60000);
  applyAwake();
  checkTools();
}
