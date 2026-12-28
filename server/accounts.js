// Every TikTok account posted to from the browser, on one page: is it signed in, what went out, what failed, what is next.
import * as autopost from './autopost.js';
import * as firefox from './firefoxAddon.js';
import * as chrome from './chrome.js';
import * as profiles from './profiles.js';
import { plainAccount as plain } from './tiktok.js';

const DAY = 86400000, WEEK = 7 * DAY;

// Pure, so it can be tested. chromeAccounts: { name: Chrome profile folder }; known: { name: last time Firefox had it }.
export function build({ posts, automations, seen = [], known = {}, chromeAccounts = {}, expired = [], changes = [], now = Date.now() }) {
  const names = new Set([...Object.keys(known), ...Object.keys(chromeAccounts), ...automations.flatMap((a) => a.ext || []).map(plain)]);
  // An account no browser has any more shows only while something is still waiting for it or went wrong this week.
  for (const p of posts) if (['scheduled', 'handoff'].includes(p.status) || (p.status === 'error' && now - (p.at || p.createdAt) < WEEK)) for (const n of p.ext || []) names.add(plain(n));
  names.delete('');
  return [...names].map((name) => {
    const key = (p) => (p.ext || []).find((n) => plain(n) === name), mine = posts.filter(key);
    const s = seen.find((x) => plain(x.account) === name), browser = known[name] ? 'firefox' : chromeAccounts[name] ? 'chrome' : '';
    const out = mine.map((p) => ({ p, r: p.results?.[`ext:${key(p)}`] })).filter((x) => x.r).sort((a, b) => b.r.at - a.r.at)[0];
    const failed = mine.filter((p) => p.status === 'error' && p.errors?.[`ext:${key(p)}`]);
    const next = mine.filter((p) => ['scheduled', 'handoff'].includes(p.status) && !p.results?.[`ext:${key(p)}`]).sort((a, b) => a.at - b.at);
    const signedOut = expired.find((e) => plain(e.account) === name);
    const last = Math.max(s?.at || 0, known[name] || 0), quiet = browser === 'firefox' ? Math.floor((now - last) / DAY) : 0;
    const profile = changes.filter((j) => plain(j.account) === name).at(-1), auto = automations.find((a) => (a.ext || []).some((n) => plain(n) === name));
    const recent = failed.filter((p) => now - (p.at || p.createdAt) < WEEK).length;
    const [level, text] = signedOut ? ['bad', 'Signed out of TikTok. Sign in again.']
      : !browser ? ['bad', 'Not found in Firefox or Chrome on this PC, so nothing can be posted.']
        : quiet >= 3 ? ['ok', `Has not answered for ${quiet} days. It may have a new name, or be signed out.`]
        : recent ? ['ok', `${recent} post${recent > 1 ? 's' : ''} failed in the last 7 days.`]
          : ['good', 'No problem found.'];
    return {
      account: `@${name}`, browser, level, text, login: browser === 'firefox' || (!browser && !!signedOut),
      seen: last || null,
      last: out ? { title: out.p.title || out.p.name, at: out.r.at, url: out.r.url || '' } : null,
      failed: failed.length, check: failed.some((p) => p.claims?.[key(p)]),
      waiting: mine.filter((p) => p.status === 'review').length, scheduled: next.length, next: next[0]?.at || null,
      profile: profile ? { name: profile.name, status: profile.status, error: profile.error || '' } : null, autoId: auto?.id || null,
      automations: automations.filter((a) => a.on && (a.ext || []).some((n) => plain(n) === name)).map((a) => a.name),
    };
  }).sort((a, b) => ['bad', 'ok', 'good'].indexOf(a.level) - ['bad', 'ok', 'good'].indexOf(b.level) || a.account.localeCompare(b.account));
}

export const overview = () => ({ accounts: build({ posts: autopost.posts(), automations: autopost.automations(), seen: autopost.seen(), known: firefox.ready() ? firefox.knownAccounts() : {}, chromeAccounts: chrome.accounts(), changes: profiles.list(), expired: firefox.expiredAccounts() }) });
