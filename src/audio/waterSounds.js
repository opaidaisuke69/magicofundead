import { osc, nz, rnd } from './SoundEngine';

/*
 * Water sound set. Building blocks:
 *   plip    – a single droplet: a fast-rising sine chirp (bubble/drop resonance)
 *   splash  – broadband burst falling in brightness + bubbling + spray ticks
 *   surge   – brown/white noise swelling up then crashing (a wave breaking)
 *   bubbly  – the pre-rendered bubble buffer (underwater, glugging)
 *   shing   – inharmonic metal partials (the Valkyrie's sword)
 * Every recipe takes an optional { dur, k } (length for sustained spells, k = size).
 */

const plip = (vol, f, { delay = 0, rev = 0.15, pan = 0 } = {}) =>
  osc({ type: 'sine', f, to: f * rnd(1.8, 2.4), a: 0.002, dur: 0.07, vol, delay, rev, pan });
const bubbly = (vol, dur, { rate = 1, f = 300, delay = 0, a = 0.02, rev = 0.25 } = {}) =>
  nz({ buf: 'bubbles', type: 'highpass', f, q: 0.5, rate, a, hold: dur * 0.4, dur: dur * 0.6, vol, delay, rev });
const spray = (vol, dur, { delay = 0, rev = 0.15, a = 0.01 } = {}) =>
  nz({ buf: 'rain', type: 'highpass', f: 1500, q: 0.5, a, hold: dur * 0.2, dur: dur * 0.8, vol, delay, rev });
function splash(vol, dur = 0.45, { delay = 0, rev = 0.3, low = 1 } = {}) {
  nz({ buf: 'white', type: 'lowpass', f: 7000, to: 600, a: 0.004, dur, vol, delay, rev });
  nz({ buf: 'white', type: 'bandpass', q: 1.2, f: 900, to: 350, a: 0.004, dur: dur * 0.7, vol: vol * 0.7 * low, delay, rev });
  bubbly(vol * 0.8, dur * 1.4, { delay: delay + 0.03 });
  spray(vol * 0.6, dur * 1.2, { delay: delay + 0.05 });
}
function surge(vol, dur, { delay = 0, rev = 0.4 } = {}) {
  // the swell (water rising) then the crash
  nz({ buf: 'brown', type: 'lowpass', f: 200, to: 1600, a: dur * 0.45, dur: dur * 0.55, vol: vol * 0.9, delay, rev, lfo: [1.6, 150] });
  nz({ buf: 'white', type: 'lowpass', f: 400, mid: 5000, midAt: 0.45, to: 500, a: dur * 0.45, dur: dur * 0.55, vol: vol * 0.55, delay, rev });
  osc({ type: 'sine', f: 70, to: 38, a: 0.01, dur: dur * 0.5, vol: vol * 0.6, delay: delay + dur * 0.42 });
  bubbly(vol * 0.5, dur * 0.8, { delay: delay + dur * 0.45, rate: 0.8 });
  spray(vol * 0.4, dur * 0.7, { delay: delay + dur * 0.45 });
}
function shing(vol, { delay = 0, base = rnd(2500, 2900) } = {}) {
  for (const [m, v, d] of [[1, 1, 0.45], [1.53, 0.7, 0.35], [2.17, 0.45, 0.28], [2.91, 0.3, 0.2]]) {
    osc({ type: 'sine', f: base * m, a: 0.002, dur: d, vol: vol * v, delay, rev: 0.35 });
  }
}

export const WATER_SOUNDS = {
  /** default water cast (Ripple Dart, generic water spells): a pressurised droplet shot */
  water_cast: () => {
    const f = rnd(650, 850);
    plip(0.3, f, { pan: rnd(-0.2, 0.2) });
    plip(0.15, f * 1.6, { delay: 0.025 });
    nz({ buf: 'white', type: 'bandpass', q: 2.5, f: 3500, to: 1500, a: 0.003, dur: 0.09, vol: 0.2 });
    nz({ buf: 'white', type: 'lowpass', f: 2500, to: 600, a: 0.003, dur: 0.12, vol: 0.12 });
  },
  /** wet impact on enemies */
  water_hit: () => {
    nz({ buf: 'white', type: 'bandpass', q: 1, f: 1600, to: 500, dur: 0.08, vol: 0.14 });
    plip(0.09, rnd(380, 520));
  },
  /** small splash (Splash Step, landings, tide arcs) */
  water_splash: ({ k = 1 } = {}) => splash(0.22 * k, 0.4),
  /** Splash Step foam glide */
  water_dash: () => {
    nz({ buf: 'white', type: 'bandpass', q: 1.2, f: 400, mid: 2600, midAt: 0.4, to: 900, a: 0.08, dur: 0.25, vol: 0.18, rev: 0.15 });
    spray(0.14, 0.45, { delay: 0.04 });
    bubbly(0.1, 0.4, { delay: 0.05 });
  },
  /** Riptide Lash: a whip of water cracking, then spray */
  water_whip: () => {
    nz({ buf: 'white', type: 'bandpass', q: 1.5, f: 500, to: 3800, a: 0.12, dur: 0.05, vol: 0.18 });
    nz({ buf: 'white', type: 'highpass', f: 2500, a: 0.001, dur: 0.035, vol: 0.32, delay: 0.13 }); // the crack
    splash(0.14, 0.35, { delay: 0.14, rev: 0.2 });
  },
  /** Tidal Surge / Tsunami: a wave that rises and crashes */
  water_wave: ({ k = 1 } = {}) => surge(0.32 * k, 0.9 + 0.3 * k),
  /** Dewdrop Veil: bubbles closing into a shimmering film */
  water_shield: () => {
    bubbly(0.16, 0.6, { rate: 1.3, f: 600 });
    for (const [f, d] of [[660, 0], [990, 0.06], [1320, 0.12]]) osc({ type: 'sine', f, a: 0.12, dur: 0.6, vol: 0.035, delay: d, vib: [6, 8], rev: 0.5 });
    nz({ buf: 'white', type: 'bandpass', q: 4, f: 4000, a: 0.2, dur: 0.4, vol: 0.04, rev: 0.4 });
  },
  /** Brine Prison: a churning, glugging sphere */
  water_prison: () => {
    osc({ type: 'sine', f: 180, to: 420, a: 0.01, dur: 0.35, vol: 0.12, vib: [14, 30] });
    bubbly(0.24, 1.1, { rate: 0.6, f: 150 });
    nz({ buf: 'brown', type: 'lowpass', f: 500, a: 0.1, dur: 0.9, vol: 0.14, lfo: [6, 200], panLfo: [3, 0.5] });
  },
  /** whirlpools (Maelstrom Spire, Maelstrom Whirl): dur = seconds */
  water_vortex: ({ dur = 2 } = {}) => {
    nz({ buf: 'white', type: 'bandpass', q: 3, f: 900, a: 0.3, hold: dur * 0.6, dur: dur * 0.4, vol: 0.14, lfo: [2.6, 550], panLfo: [1.3, 0.8], rev: 0.35 });
    nz({ buf: 'brown', type: 'lowpass', f: 260, a: 0.3, hold: dur * 0.6, dur: dur * 0.4, vol: 0.24, lfo: [0.9, 90], rev: 0.3 });
    bubbly(0.14, dur, { rate: 0.8, a: 0.3 });
  },
  /** charge: water compressed into a point (Abyssal Lance) */
  water_charge: ({ dur = 0.45 } = {}) => {
    osc({ type: 'sine', f: 160, to: 1300, a: dur * 0.95, dur: 0.05, vol: 0.08, vib: [18, 20] });
    nz({ buf: 'white', type: 'bandpass', q: 4, f: 300, to: 4500, a: dur * 0.95, dur: 0.05, vol: 0.14 });
    bubbly(0.12, dur, { rate: 1.8, a: dur * 0.5 });
  },
  /** Abyssal Lance / Pierce: a hyper-pressurised jet */
  water_beam: () => {
    osc({ type: 'sine', f: 150, to: 45, a: 0.003, dur: 0.3, vol: 0.28 });
    nz({ buf: 'white', type: 'highpass', f: 1800, q: 0.7, a: 0.004, hold: 0.15, dur: 0.45, vol: 0.26, rev: 0.3 });
    nz({ buf: 'white', type: 'bandpass', q: 1, f: 700, to: 300, a: 0.004, dur: 0.5, vol: 0.16, rev: 0.3 });
    spray(0.16, 0.7, { delay: 0.06 });
  },
  /** Monsoon Aegis: rain bursting down around you (dur = seconds of rain) */
  water_rain: ({ dur = 3 } = {}) => {
    spray(0.2, dur, { a: 0.4, rev: 0.25 });
    nz({ buf: 'white', type: 'lowpass', f: 2500, a: 0.4, hold: dur * 0.5, dur: dur * 0.5, vol: 0.06 });
    nz({ buf: 'brown', type: 'lowpass', f: 120, to: 60, a: 0.05, dur: 1.6, vol: 0.18, delay: 0.1, rev: 0.6 }); // distant thunder
  },
  /** Leviathan: a deep, wet growl from the abyss */
  water_serpent: () => {
    osc({ type: 'sawtooth', f: 52, mid: 68, midAt: 0.4, to: 44, a: 0.2, hold: 0.5, dur: 0.8, vol: 0.12, lp: 380, q: 6, vib: [8, 6], rev: 0.5 });
    osc({ type: 'sawtooth', f: 78, mid: 104, midAt: 0.4, to: 66, a: 0.2, hold: 0.4, dur: 0.8, vol: 0.06, lp: 600, q: 4, vib: [9, 9], rev: 0.5 });
    nz({ buf: 'brown', type: 'lowpass', f: 300, a: 0.3, hold: 0.4, dur: 0.8, vol: 0.2, lfo: [11, 120], rev: 0.4 });
    bubbly(0.18, 1.4, { rate: 0.5, f: 100 });
  },
  /** a huge body of water landing (Leviathan dive, Valkyrie Dive, Ragnarök impact) */
  water_crash: ({ k = 1 } = {}) => {
    osc({ type: 'sine', f: 85, to: 30, a: 0.003, dur: 0.7, vol: 0.38 * k });
    splash(0.34 * k, 0.8, { rev: 0.5 });
    nz({ buf: 'brown', type: 'lowpass', f: 1500, to: 120, a: 0.004, dur: 1.2, vol: 0.3 * k, rev: 0.5 });
    spray(0.18 * k, 1.4, { delay: 0.3 });
  },
  /** Hadal Domain: crushing deep pressure */
  water_deep: ({ dur = 4 } = {}) => {
    osc({ type: 'sine', f: 55, a: 0.8, hold: dur * 0.5, dur: dur * 0.5, vol: 0.1 });
    osc({ type: 'sawtooth', f: 56, a: 0.8, hold: dur * 0.5, dur: dur * 0.5, vol: 0.06, lp: 260, vib: [0.3, 1.5] }); // audible on laptop speakers
    osc({ type: 'sine', f: 320, mid: 190, midAt: 0.5, to: 260, a: 0.6, hold: 0.6, dur: 1.4, vol: 0.04, vib: [4, 6], rev: 0.8, delay: 0.4 }); // whale-like moan
    bubbly(0.12, dur, { rate: 0.45, f: 80, a: 0.6 });
  },
  /** Primordial Deluge: a screen-wide roaring tide */
  water_deluge: ({ dur = 1.4 } = {}) => {
    nz({ buf: 'brown', type: 'lowpass', f: 120, to: 2200, a: dur, dur: 1.2, vol: 0.42, lfo: [1.2, 150], rev: 0.5 });
    nz({ buf: 'white', type: 'lowpass', f: 300, to: 7000, a: dur, dur: 1.3, vol: 0.2, rev: 0.5 });
    osc({ type: 'sine', f: 35, to: 60, a: dur, dur: 0.5, vol: 0.18 });
  },
  /** Tidal Valkyrie transformation: bubbles rise, a chord blooms */
  water_transform: () => {
    bubbly(0.22, 1.4, { rate: 1, a: 0.8 });
    nz({ buf: 'white', type: 'bandpass', q: 3, f: 300, to: 4000, a: 1.3, dur: 0.1, vol: 0.12, panLfo: [3, 0.7], rev: 0.4 });
    nz({ buf: 'brown', type: 'lowpass', f: 150, to: 1200, a: 1.2, dur: 0.3, vol: 0.2, rev: 0.4 });
    [440, 554, 659, 880].forEach((f, i) => osc({ type: 'triangle', f, a: 0.3, dur: 1.4, vol: 0.03, delay: 0.25 + i * 0.12, vib: [5, 4], rev: 0.7 }));
  },
  /** the Valkyrie's sword: a wet swish with a metallic ring */
  water_slash: ({ k = 1 } = {}) => {
    const f = rnd(1000, 1400);
    nz({ buf: 'white', type: 'bandpass', q: 2, f, mid: f * 3.4, midAt: 0.5, to: f * 1.5, a: 0.05, dur: 0.16, vol: 0.4 * k, pan: rnd(-0.3, 0.3) });
    nz({ buf: 'brown', type: 'lowpass', f: 900, to: 300, a: 0.04, dur: 0.14, vol: 0.18 * k });
    shing(0.05 * k, { delay: 0.04 });
    spray(0.16 * k, 0.25, { delay: 0.05 });
  },
  /** heavier two-handed swing (cleave, finisher chop) */
  water_cleave: () => {
    nz({ buf: 'white', type: 'bandpass', q: 1.6, f: 500, mid: 2400, midAt: 0.5, to: 700, a: 0.08, dur: 0.22, vol: 0.26 });
    shing(0.04, { delay: 0.07, base: rnd(1900, 2200) });
    splash(0.2, 0.45, { delay: 0.12 });
  },
};

export const WATER_THROTTLE = { water_cast: 55, water_hit: 70, water_slash: 60, water_splash: 70, water_whip: 80 };
