// Sounds of the AI city, made in the browser (no sound files): a soft wind and traffic hum, birds by day,
// crickets at night, footsteps when you walk in a room. Off until you switch it on (the page remembers).
export function createSound() {
  let ctx = null, master = null, hum = null, noise = null, timer = 0, on = false, inside = false, night = false;
  function start() {
    ctx = new AudioContext(); master = ctx.createGain(); master.gain.value = 0.6; master.connect(ctx.destination);
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0, last = 0; i < len; i++) { last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = last * 3.5; } // brown noise: wind and far traffic
    const src = ctx.createBufferSource(), lp = ctx.createBiquadFilter(); src.buffer = buf; src.loop = true; lp.type = 'lowpass'; lp.frequency.value = 600;
    hum = ctx.createGain(); hum.gain.value = inside ? 0.08 : 0.25; src.connect(lp).connect(hum).connect(master); src.start();
    noise = ctx.createBuffer(1, ctx.sampleRate * 0.08, ctx.sampleRate); noise.getChannelData(0).forEach((_, i, a) => { a[i] = (Math.random() * 2 - 1) * (1 - i / a.length); });
    timer = setInterval(life, 700);
  }
  const tone = (f, at, len, vol, to = f) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(f, at); o.frequency.exponentialRampToValueAtTime(to, at + len * 0.8);
    g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(vol, at + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g).connect(master); o.start(at); o.stop(at + len + 0.02);
  };
  const chirp = () => { const f = 2200 + Math.random() * 1800; for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) tone(f, ctx.currentTime + i * 0.12, 0.1, 0.04, f * 1.4); };
  const cricket = () => { for (let i = 0; i < 4; i++) tone(4300, ctx.currentTime + i * 0.06, 0.04, 0.015); };
  function life() { if (on && !inside && Math.random() < (night ? 0.5 : 0.3)) (night ? cricket : chirp)(); }
  return {
    set(next) { on = next; if (on && !ctx) start(); ctx?.[on ? 'resume' : 'suspend']().catch(() => {}); },
    place(where) { inside = where.inside; night = where.night; if (hum) hum.gain.setTargetAtTime(inside ? 0.08 : 0.25, ctx.currentTime, 0.3); },
    resume() { if (on) ctx?.resume().catch(() => {}); }, // a browser starts sound only after a click
    step() {
      if (!on || !ctx) return;
      const s = ctx.createBufferSource(), lp = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noise; lp.type = 'lowpass'; lp.frequency.value = 380 + Math.random() * 80; g.gain.value = 0.35; s.connect(lp).connect(g).connect(master); s.start();
    },
    get on() { return on; },
    close() { clearInterval(timer); ctx?.close().catch(() => {}); },
  };
}
