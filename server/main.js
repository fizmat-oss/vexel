// Starts Vexel on http://localhost:5173: the API and the interface in one Node process.
// The API is loaded here once, not inside Vite's config: when Vite reloads its config (a file rewrite, a git
// checkout), the API and the posting clock keep running instead of disappearing or running twice.
import http from 'node:http';
import { exec } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createServer, loadEnv } from 'vite';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PORT = +process.env.PORT || 5173; // Google sign-in only accepts 5173; another port is for test copies
const key = loadEnv('development', ROOT, '').YT_API_KEY; // an optional key in .env
if (key) process.env.YT_API_KEY = key;
// A stray error in a background job must not stop the posting clock: show it and keep running.
process.on('unhandledRejection', (e) => console.error('Vexel:', e?.stack || e));

const server = http.createServer();
server.requestTimeout = 3600000; // a long video uploaded from a phone takes more than Node's 5 minutes
const ui = await createServer({ root: ROOT, server: { middlewareMode: true, hmr: { server } } });
const { apiMiddleware } = await import('./api.js');
const { checkSearch } = await import('./youtube.js');
const { startTokenKeepAlive } = await import('./youtubeAuth.js');
const streamers = await import('./streamers.js');
// Only this PC's own names: a website that points its domain at 127.0.0.1 (DNS rebinding) gets nothing.
const HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'].map((h) => `${h}:${PORT}`));
server.on('request', (req, res) => {
  if (!HOSTS.has(String(req.headers.host).toLowerCase())) return res.writeHead(403, { 'Content-Type': 'text/plain' }).end(`Open Vexel at http://localhost:${PORT}/`);
  return apiMiddleware(req, res, () => ui.middlewares(req, res));
});
server.on('error', (e) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is busy: Vexel is probably running already. Open http://localhost:${PORT}/` : e.message);
  process.exit(1);
});
// Not 'localhost': in Docker that name listens on ::1 but connects to 127.0.0.1.
server.listen(PORT, '127.0.0.1', () => {
  const url = `http://localhost:${PORT}/`;
  if (!process.env.NODE_TEST_CONTEXT) { checkSearch(); setInterval(checkSearch, 86400000).unref(); streamers.startPoller(); startTokenKeepAlive(); }
  console.log(`\n  Vexel is running: ${url}\n`);
  if (process.argv.includes('--open')) exec(`${process.platform === 'win32' ? 'start ""' : process.platform === 'darwin' ? 'open' : 'xdg-open'} ${url}`);
});
