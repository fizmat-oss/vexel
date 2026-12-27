import os from 'node:os';

export function capacity(cores = os.availableParallelism(), free = os.freemem()) {
  return Math.max(1, Math.min(3, Math.floor(cores / 4), Math.floor(free / 2 ** 31)));
}

// The caller awaits admission before spawning so AsyncLocalStorage stays with its job.
export function createQueue(limit = capacity) {
  const waiting = [];
  let active = 0;
  function drain() {
    while (waiting.length && active < limit()) {
      const item = waiting.shift();
      item.signal?.removeEventListener('abort', item.cancel);
      active++;
      item.resolve();
    }
  }
  async function run(task, signal) {
    signal?.throwIfAborted();
    await new Promise((resolve, reject) => {
      const item = { resolve, signal, cancel() {
        const i = waiting.indexOf(item);
        if (i >= 0) waiting.splice(i, 1);
        reject(signal.reason);
      }};
      waiting.push(item);
      signal?.addEventListener('abort', item.cancel, { once: true });
      drain();
    });
    try { signal?.throwIfAborted(); return await task(); }
    finally { active--; drain(); }
  }
  return { run, status: () => ({ active, waiting: waiting.length, limit: limit() }) };
}

export const renders = createQueue();

// Limit hardware substitution to overwrite-safe, single-file H.264 exports with known quality settings.
export function nvencArgs(args) {
  const i = args.indexOf('libx264');
  if (i < 1 || args[i-1] !== '-c:v' || !args.includes('-y') || !/\.mp4$/i.test(args.at(-1)) ||
      args[i+1] !== '-preset' || args[i+3] !== '-crf' || !/^\d+$/.test(args[i+4]) ||
      args.filter(x => x === '-c:v').length !== 1 || args.includes('-pass')) return null;
  return [...args.slice(0,i), 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', args[i+4], '-b:v', '0', ...args.slice(i+5)];
}
