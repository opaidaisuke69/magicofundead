/*
 * Procedural sound engine (WebAudio, no audio files).
 *
 *   master → compressor (glue / limiter) → speakers
 *   every layer can also send into a shared convolution reverb (generated impulse) for size.
 *
 * Layers are tiny node graphs created per call and freed when they end. Textures that would
 * need hundreds of nodes (fire crackle, bubbling, rain patter) are pre-rendered ONCE into
 * buffers and played as filtered slices, so a big spell costs ~10–25 nodes, not hundreds.
 * A voice budget drops new layers when too many are already playing (protects low-end/mobile).
 */

export const A = { ctx: null, out: null, verb: null, bufs: null, voices: 0 };
const MAX_VOICES = 110;

// ─────────────── one-time buffers ───────────────
function makeBuffers(ctx) {
  const sr = ctx.sampleRate;
  const mk = (sec, ch = 1) => ctx.createBuffer(ch, Math.floor(sr * sec), sr);
  const white = mk(2);
  const brown = mk(2);
  {
    const w = white.getChannelData(0), b = brown.getChannelData(0);
    let last = 0;
    for (let i = 0; i < w.length; i++) {
      const r = Math.random() * 2 - 1;
      w[i] = r;
      last = (last + 0.02 * r) / 1.02;
      b[i] = last * 3.5;
    }
  }
  // fire crackle: sparse pops of decaying noise, a few loud snaps, a low hiss bed
  const crackle = mk(3);
  {
    const d = crackle.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.02;
    const pops = 3 * 260;
    for (let p = 0; p < pops; p++) {
      const at = Math.floor(Math.random() * d.length);
      const big = Math.random() < 0.08;
      const len = Math.floor(sr * (big ? 0.006 + Math.random() * 0.01 : 0.0008 + Math.random() * 0.003));
      const amp = big ? 0.6 + Math.random() * 0.4 : 0.08 + Math.random() * 0.35;
      for (let j = 0; j < len && at + j < d.length; j++) d[at + j] += (Math.random() * 2 - 1) * amp * Math.exp(-6 * j / len);
    }
  }
  // bubbling: many rising sine chirps (Van den Doel bubble model: f(t) = f0·(1 + σt), exp decay)
  const bubbles = mk(3);
  {
    const d = bubbles.getChannelData(0);
    const n = 3 * 70;
    for (let b = 0; b < n; b++) {
      const at = Math.floor(Math.random() * d.length);
      const r = 0.0015 + Math.pow(Math.random(), 2) * 0.006; // bubble radius (m)
      const f0 = 3.26 / r; // Minnaert frequency (Hz)
      const damp = 0.043 * f0 + 0.0014 * Math.pow(f0, 1.5); // 1/s
      const rise = 0.1 * damp; // pitch climbs as the bubble rises
      const len = Math.floor(sr * Math.min(0.15, 5 / damp));
      const amp = 0.2 + Math.random() * 0.4;
      let ph = 0;
      for (let j = 0; j < len && at + j < d.length; j++) {
        const t = j / sr;
        ph += (2 * Math.PI * f0 * (1 + rise * t)) / sr;
        d[at + j] += Math.sin(ph) * amp * Math.exp(-damp * t);
      }
    }
  }
  // rain: dense tiny droplet ticks (short damped high sines) over a soft hiss
  const rain = mk(3);
  {
    const d = rain.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * 0.05;
    const n = 3 * 900;
    for (let k = 0; k < n; k++) {
      const at = Math.floor(Math.random() * d.length);
      const f = 1800 + Math.random() * 5000;
      const len = Math.floor(sr * (0.003 + Math.random() * 0.008));
      const amp = 0.05 + Math.pow(Math.random(), 3) * 0.5;
      for (let j = 0; j < len && at + j < d.length; j++) d[at + j] += Math.sin((2 * Math.PI * f * j) / sr) * amp * Math.exp(-5 * j / len);
    }
  }
  return { white, brown, crackle, bubbles, rain };
}

function makeImpulse(ctx, sec = 2.2) {
  const sr = ctx.sampleRate;
  const buf = ctx.createBuffer(2, Math.floor(sr * sec), sr);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    let lp = 0;
    for (let i = 0; i < d.length; i++) {
      const t = i / d.length;
      lp += 0.35 * ((Math.random() * 2 - 1) - lp); // darker tail
      d[i] = lp * Math.pow(1 - t, 2.6) * (i < sr * 0.012 ? i / (sr * 0.012) : 1);
    }
  }
  return buf;
}

/** Builds the graph on `ctx` (a live AudioContext, or an OfflineAudioContext for measuring). */
export function initGraph(ctx, volume = 0.32) {
  A.ctx = ctx;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 10;
  comp.ratio.value = 5;
  comp.attack.value = 0.003;
  comp.release.value = 0.22;
  comp.connect(ctx.destination);
  A.out = ctx.createGain();
  A.out.gain.value = volume;
  A.out.connect(comp);
  const conv = ctx.createConvolver();
  conv.buffer = makeImpulse(ctx);
  A.verb = ctx.createGain();
  A.verb.gain.value = 0.55;
  A.verb.connect(conv).connect(A.out);
  A.bufs = makeBuffers(ctx);
  A.voices = 0;
}

// ─────────────── layers ───────────────
const now = (delay) => A.ctx.currentTime + (delay || 0);

/** Attack → (hold) → exponential release on `param`, from t0. */
function shape(param, t0, { a = 0.006, vol = 0.2, hold = 0, dur = 0.2, curve = 'exp' }) {
  param.setValueAtTime(0.0001, t0);
  if (a > 0.02) param.linearRampToValueAtTime(vol, t0 + a);
  else param.exponentialRampToValueAtTime(vol, t0 + Math.max(0.002, a));
  if (hold > 0) param.setValueAtTime(vol, t0 + a + hold);
  if (curve === 'lin') param.linearRampToValueAtTime(0.0001, t0 + a + hold + dur);
  else param.exponentialRampToValueAtTime(0.0001, t0 + a + hold + dur);
  return t0 + a + hold + dur;
}

/** Routes a gain node to the master (+ optional pan and reverb send). */
function route(g, { pan = 0, rev = 0 }, t0, end) {
  let node = g;
  if (pan && A.ctx.createStereoPanner) {
    const p = A.ctx.createStereoPanner();
    p.pan.value = pan;
    node = node.connect(p);
  }
  node.connect(A.out);
  if (rev > 0) {
    const s = A.ctx.createGain();
    s.gain.value = rev;
    node.connect(s).connect(A.verb);
  }
}

function track(src, stopAt) {
  A.voices++;
  src.onended = () => { A.voices--; };
  src.stop(stopAt + 0.05);
}

const busy = () => A.voices > MAX_VOICES;

/**
 * Oscillator layer.
 * { type, f, to, mid (Hz reached at `midAt` fraction), dur, a, hold, vol, delay, pan, rev,
 *   vib: [rateHz, depthHz], lp: Hz (lowpass), fm: [ratio, indexHz] }
 */
export function osc(o) {
  if (busy()) return;
  const t0 = now(o.delay);
  const ctx = A.ctx;
  const src = ctx.createOscillator();
  src.type = o.type || 'sine';
  const f = src.frequency;
  const total = (o.a || 0.006) + (o.hold || 0) + (o.dur || 0.2);
  f.setValueAtTime(o.f, t0);
  if (o.mid) f.exponentialRampToValueAtTime(o.mid, t0 + total * (o.midAt || 0.3));
  if (o.to) f.exponentialRampToValueAtTime(Math.max(20, o.to), t0 + total);
  const g = ctx.createGain();
  let head = src;
  if (o.lp) {
    const flt = ctx.createBiquadFilter();
    flt.type = 'lowpass';
    flt.frequency.value = o.lp;
    flt.Q.value = o.q ?? 0.7;
    head = head.connect(flt);
  }
  head.connect(g);
  const end = shape(g.gain, t0, o);
  const extra = [];
  if (o.vib) {
    const l = ctx.createOscillator(), lg = ctx.createGain();
    l.frequency.value = o.vib[0];
    lg.gain.value = o.vib[1];
    l.connect(lg).connect(f);
    l.start(t0); l.stop(end + 0.05);
    extra.push(l);
  }
  if (o.fm) {
    const m = ctx.createOscillator(), mg = ctx.createGain();
    m.frequency.setValueAtTime(o.f * o.fm[0], t0);
    if (o.to) m.frequency.exponentialRampToValueAtTime(Math.max(20, o.to * o.fm[0]), t0 + total);
    mg.gain.value = o.fm[1];
    m.connect(mg).connect(f);
    m.start(t0); m.stop(end + 0.05);
    extra.push(m);
  }
  route(g, o, t0, end);
  src.start(t0);
  track(src, end);
}

/**
 * Buffer/noise layer through a filter.
 * { buf: 'white'|'brown'|'crackle'|'bubbles'|'rain', type ('lowpass'|'bandpass'|'highpass'),
 *   f, to, mid, midAt, q, dur, a, hold, vol, delay, pan, rev, rate (playback rate),
 *   lfo: [rateHz, depthHz] on the filter, panLfo: [rateHz, depth] (swirl), curve }
 */
export function nz(o) {
  if (busy()) return;
  const ctx = A.ctx;
  const t0 = now(o.delay);
  const src = ctx.createBufferSource();
  const buf = A.bufs[o.buf || 'white'];
  src.buffer = buf;
  src.loop = true;
  src.playbackRate.value = o.rate || 1;
  const flt = ctx.createBiquadFilter();
  flt.type = o.type || 'lowpass';
  flt.Q.value = o.q ?? 0.8;
  const total = (o.a || 0.006) + (o.hold || 0) + (o.dur || 0.2);
  const ff = flt.frequency;
  ff.setValueAtTime(o.f || 1000, t0);
  if (o.mid) ff.exponentialRampToValueAtTime(o.mid, t0 + total * (o.midAt || 0.3));
  if (o.to) ff.exponentialRampToValueAtTime(Math.max(30, o.to), t0 + total);
  const g = ctx.createGain();
  src.connect(flt).connect(g);
  const end = shape(g.gain, t0, o);
  if (o.lfo) {
    const l = ctx.createOscillator(), lg = ctx.createGain();
    l.frequency.value = o.lfo[0];
    lg.gain.value = o.lfo[1];
    l.connect(lg).connect(ff);
    l.start(t0); l.stop(end + 0.05);
  }
  let pn = null;
  if (o.panLfo && ctx.createStereoPanner) {
    pn = ctx.createStereoPanner();
    const l = ctx.createOscillator(), lg = ctx.createGain();
    l.frequency.value = o.panLfo[0];
    lg.gain.value = o.panLfo[1];
    l.connect(lg).connect(pn.pan);
    l.start(t0); l.stop(end + 0.05);
    g.connect(pn);
    route(pn, { rev: o.rev }, t0, end);
  } else route(g, o, t0, end);
  src.start(t0, Math.random() * (buf.duration - 0.05));
  track(src, end);
}

/** Small helpers for recipes. */
export const rnd = (a, b) => a + Math.random() * (b - a);
export const pick = (arr) => arr[(Math.random() * arr.length) | 0];

/** Renders one recipe offline and returns { peak, rms } (dev / tests). */
export async function measure(recipe, opt, sec = 3) {
  const live = { ...A };
  const off = new OfflineAudioContext(2, Math.floor(44100 * sec), 44100);
  initGraph(off);
  recipe(opt || {});
  const buf = await off.startRendering();
  Object.assign(A, live);
  const d = buf.getChannelData(0);
  let peak = 0, sum = 0;
  for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > peak) peak = v; sum += v * v; }
  return { peak: +peak.toFixed(3), rms: +Math.sqrt(sum / d.length).toFixed(4), buf };
}
