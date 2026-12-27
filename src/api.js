// fetch with a clear message when the local server is down.
export const request = (...args) => fetch(...args).catch(() => {
  throw new Error(['localhost', '127.0.0.1'].includes(location.hostname) ? 'Vexel is not running. Start it (start.cmd on Windows, start.sh on Mac and Linux), then try again.' : 'Cannot reach your PC. Check the internet, then try again.');
});

// fetch wrapper: JSON in/out, throws Error(message) on failure.
export async function api(path, { body, ...opts } = {}) {
  const res = await request(path, body === undefined ? opts : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), ...opts,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export const fmt = (n) => Intl.NumberFormat('en', { notation: 'compact' }).format(n || 0);
export const tone = (v) => (v >= 60 ? 'good' : v >= 35 ? 'ok' : 'bad');
