// Keys live in the user's home folder, not the project, so OneDrive never syncs them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA, readJson, writeJson } from './paths.js';

const FILE = process.env.GROWTHLAB_SETTINGS || path.join(DATA, 'settings.json'); // the variable is for tests
const SECRET = ['youtubeApiKey', 'anthropicApiKey', 'openaiApiKey', 'pollinationsKey', 'cloudflareToken', 'googleClientId', 'googleClientSecret', 'zernioKey', 'telegramToken', 'pexelsKey'];
const PLAIN = ['aiProvider', 'openaiBaseUrl', 'openaiModel', 'myChannel', 'cloudflareAccount', 'alerts', 'keepAwake', 'blockedWords', 'remote', 'skipProfanityYouTube', 'censorProfanitySubs', 'skipAdult18', 'ytdlpCookies', 'autoClean', 'autoCleanDays']; // not secret: shown back in full
const EDITABLE = [...SECRET, ...PLAIN];

const read = () => readJson(FILE, {});

// youtubeAccounts: every connected channel (either Google OAuth or never-expiring @handle).
export function getSettings() {
  const s = read();
  // Older versions stored a single connection.
  const list = s.youtubeAccounts || (s.googleRefreshToken && s.youtubeChannel?.id ? [{ ...s.youtubeChannel, refreshToken: s.googleRefreshToken }] : []);
  const a = list.find((x) => x.id === s.youtubeActive) || list[0];
  return {
    ...s,
    youtubeAccounts: list,
    youtubeChannel: a ? { id: a.id, title: a.title, thumbnail: a.thumbnail, handle: a.handle || '', mode: a.refreshToken ? 'oauth' : 'handle' } : null,
    googleRefreshToken: a?.refreshToken,
  };
}

export function saveYoutubeAccounts(list, active) {
  return saveSettings({ youtubeAccounts: list, youtubeActive: active, googleRefreshToken: null, youtubeChannel: null });
}

export function saveSettings(patch) {
  const next = { ...read(), ...patch };
  for (const k of Object.keys(next)) if (next[k] === '' || next[k] == null) delete next[k];
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  writeJson(FILE, next, { secret: true }); // a crash or power cut must not lose the keys
  return next;
}

// What the browser may see: whether each key is set and its last 4 chars, never the key itself.
export function publicSettings() {
  const s = getSettings(), out = {};
  for (const k of SECRET) out[k] = s[k] ? `••••${s[k].slice(-4)}` : '';
  for (const k of PLAIN) out[k] = s[k] || '';
  out.youtubeChannel = s.youtubeChannel;
  out.youtubeAccounts = s.youtubeAccounts.map(({ id, title, thumbnail, handle, refreshToken, authError, connectedAt }) => ({
    id, title, thumbnail, ...(handle && { handle }), mode: refreshToken ? 'oauth' : 'handle', hasOauth: !!refreshToken, ...(authError && { authError }), ...(connectedAt && { connectedAt }),
  }));
  const proj = String(s.googleClientId || '').match(/^(\d{6,})-/)?.[1] || '';
  out.googleProjectNumber = proj;
  out.googleAudienceUrl = proj
    ? `https://console.cloud.google.com/auth/audience?project=${proj}`
    : 'https://console.cloud.google.com/auth/audience';
  return out;
}

export function validateYoutubeApiKey(k) {
  const v = String(k || '').trim();
  if (!v) return '';
  if (/^GOCSPX-/i.test(v))
    throw Object.assign(new Error('That is a Google OAuth client secret (starts with GOCSPX-), not a YouTube Data API key. Paste it under "Posting to YouTube" instead, or create an API key (starts with AIza) in Google Cloud Credentials.'), { status: 400 });
  if (/\.apps\.googleusercontent\.com$/i.test(v))
    throw Object.assign(new Error('That is a Google OAuth client ID, not a YouTube Data API key. Paste it under "Posting to YouTube" instead.'), { status: 400 });
  if (!/^AIza[\w-]{30,}$/.test(v))
    throw Object.assign(new Error('That does not look like a YouTube Data API key (Google API keys start with AIza…). Leave it blank to let Vexel read public YouTube pages without a key.'), { status: 400 });
  return v;
}

export const pickEditable = (body) => {
  const out = Object.fromEntries(EDITABLE.filter((k) => typeof body[k] === 'string').map((k) => [k, body[k].trim()]));
  if (Object.hasOwn(out, 'youtubeApiKey')) out.youtubeApiKey = validateYoutubeApiKey(out.youtubeApiKey);
  return out;
};

// Returns the configured YouTube Data API key, or 'public' so Vexel reads public YouTube pages without a key.
export function youtubeKey() {
  const k = (getSettings().youtubeApiKey || process.env.YT_API_KEY || '').trim();
  return k && !/^GOCSPX-|\.apps\.googleusercontent\.com$/i.test(k) ? k : 'public';
}
