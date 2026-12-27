// One-day cache on disk: YouTube searches cost time and quota, so restarts must not repeat them.
// Kept in memory; written to disk 2 seconds after the last change (and at exit), not on every answer.
import path from 'node:path';
import { DATA, readJson, writeJson } from './paths.js';

const FILE = path.join(DATA, 'cache.json');
const DAY = 86400000;
const fresh = (x) => Object.fromEntries(Object.entries(x).filter(([, v]) => Date.now() - v.at < DAY));
let data = fresh(readJson(FILE, {}));
let timer = null;
const pending = new Map(); // same request twice at once: fetch once

export const flush = () => { clearTimeout(timer); timer = null; data = fresh(data); try { writeJson(FILE, data, { space: 0 }); } catch { /* disk full or locked: the cache only saves time */ } };
process.on('exit', () => timer && flush());

export const peek = (key) => (data[key] && Date.now() - data[key].at < DAY ? data[key].value : undefined);

export function cached(key, fn) {
  const hit = peek(key);
  if (hit !== undefined) return Promise.resolve(hit); // always a promise: callers chain .catch()
  if (!pending.has(key)) {
    pending.set(key, Promise.resolve().then(fn).then((value) => {
      data[key] = { at: Date.now(), value };
      timer ??= setTimeout(flush, 2000).unref();
      return value;
    }).finally(() => pending.delete(key)));
  }
  return pending.get(key);
}
