import { osc, nz, rnd } from './SoundEngine';

/*
 * Fire sound set. Building blocks:
 *   fwoosh  – band-passed noise sweeping up then down (air sucked into a flame)
 *   roar    – brown noise, low-passed, with a slow filter wobble (a big body of fire)
 *   crackle – the pre-rendered crackle buffer (embers, wood snapping)
 *   boom    – a falling sub sine + a low-passed noise thump
 * Every recipe takes an optional { dur, k } (length for sustained spells, k = size).
 */

const fwoosh = (vol, dur, { f = 400, peak = 2600, end = 700, delay = 0, rev = 0.15, pan = 0 } = {}) =>
  nz({ buf: 'white', type: 'bandpass', q: 1.1, f, mid: peak, midAt: 0.35, to: end, a: dur * 0.3, dur: dur * 0.7, vol, delay, rev, pan });
const roar = (vol, dur, { f = 500, to = 300, a = 0.15, lfo = [4.5, 220], delay = 0, rev = 0.25 } = {}) =>
  nz({ buf: 'brown', type: 'lowpass', q: 1.2, f, to, a, hold: dur * 0.5, dur: dur * 0.5, vol, delay, rev, lfo });
const crackle = (vol, dur, { f = 1800, delay = 0, rev = 0.2, a = 0.02, rate = 1 } = {}) =>
  nz({ buf: 'crackle', type: 'highpass', f, q: 0.5, a, hold: dur * 0.4, dur: dur * 0.6, vol, delay, rev, rate });
const boom = (vol, dur, { f = 90, to = 32, delay = 0, rev = 0.45, lp = 1800 } = {}) => {
  osc({ type: 'sine', f, to, a: 0.004, dur, vol, delay, rev: rev * 0.5 });
  nz({ buf: 'brown', type: 'lowpass', f: lp, to: 70, a: 0.004, dur: dur * 1.3, vol: vol * 1.1, delay, rev });
};

export const FIRE_SOUNDS = {
  /** default fire cast (Sparkflick bolts, generic fire spells) */
  fire_cast: () => {
    fwoosh(0.16, 0.2, { f: 700, peak: 2400, end: 900, rev: 0.08, pan: rnd(-0.2, 0.2) });
    crackle(0.14, 0.22, { f: 2500 });
    osc({ type: 'triangle', f: rnd(150, 180), to: 70, dur: 0.1, vol: 0.05 });
  },
  /** hits on burning enemies: a little sizzle-pop */
  fire_hit: () => {
    crackle(0.12, 0.12, { f: 3000, rev: 0 });
    nz({ buf: 'white', type: 'lowpass', f: 2400, to: 500, dur: 0.07, vol: 0.07 });
  },
  /** Cinderstep / comet: rushing flame dash */
  fire_dash: () => {
    fwoosh(0.2, 0.32, { f: 300, peak: 3200, end: 600 });
    roar(0.12, 0.35, { f: 900, to: 250, a: 0.05 });
    crackle(0.16, 0.45, { delay: 0.05 });
  },
  /** Searing Arc / big flame swings */
  fire_swing: () => {
    fwoosh(0.24, 0.34, { f: 350, peak: 2900, end: 500, rev: 0.2 });
    roar(0.16, 0.3, { f: 1100, to: 300, a: 0.04, lfo: [9, 300] });
    crackle(0.14, 0.5, { delay: 0.08 });
  },
  /** Ignition Pulse and other "FWUMP" ignitions */
  fire_ignite: () => {
    boom(0.26, 0.35, { f: 110, to: 40, lp: 1400, rev: 0.3 });
    nz({ buf: 'white', type: 'bandpass', q: 0.9, f: 250, mid: 3200, midAt: 0.25, to: 600, a: 0.02, dur: 0.45, vol: 0.22, rev: 0.3 });
    crackle(0.2, 0.9, { delay: 0.05 });
  },
  /** big fiery explosion (meteor, cage burst, comet landing, phoenix dive) */
  fire_explode: ({ k = 1 } = {}) => {
    boom(0.42 * k, 0.75, { f: 85, to: 28, lp: 2600, rev: 0.55 });
    nz({ buf: 'white', type: 'lowpass', f: 6000, to: 300, a: 0.003, dur: 0.45, vol: 0.28 * k, rev: 0.4 });
    roar(0.2 * k, 0.9, { f: 900, to: 200, a: 0.02, lfo: [3, 200], rev: 0.5 });
    crackle(0.24 * k, 1.6, { delay: 0.05, rev: 0.4 });
    crackle(0.12 * k, 1.2, { delay: 0.35, f: 3500, rate: 0.8 });
  },
  /** Brimstone Cage: rock bars burst out of the ground, wreathed in fire */
  fire_cage: () => {
    boom(0.3, 0.4, { f: 70, to: 35, lp: 700 });
    osc({ type: 'square', f: 95, to: 45, dur: 0.25, vol: 0.05, lp: 500, rev: 0.2 });
    nz({ buf: 'crackle', type: 'lowpass', f: 900, dur: 0.5, vol: 0.3, rate: 0.5, rev: 0.25 }); // grinding rock
    fwoosh(0.16, 0.5, { delay: 0.08 });
    crackle(0.18, 1, { delay: 0.1 });
  },
  /** Ashen Aegis: a ring of fire wraps around you */
  fire_shield: () => {
    nz({ buf: 'white', type: 'bandpass', q: 2, f: 500, mid: 2200, to: 900, a: 0.12, dur: 0.6, vol: 0.18, panLfo: [2.5, 0.8], rev: 0.35 });
    osc({ type: 'sawtooth', f: 110, a: 0.15, dur: 0.7, vol: 0.05, lp: 700, rev: 0.4 });
    osc({ type: 'sawtooth', f: 165, a: 0.15, dur: 0.7, vol: 0.04, lp: 900, rev: 0.4 });
    crackle(0.16, 0.9);
  },
  /** charge-up: fire pulled into a point (Hellfire Lance, ultimates) */
  fire_charge: ({ dur = 0.6 } = {}) => {
    nz({ buf: 'white', type: 'bandpass', q: 3, f: 250, to: 4200, a: dur * 0.9, dur: 0.08, vol: 0.2, rev: 0.3 });
    osc({ type: 'sawtooth', f: 70, to: 260, a: dur * 0.9, dur: 0.08, vol: 0.07, lp: 1200, rev: 0.3 });
    nz({ buf: 'crackle', type: 'highpass', f: 1500, a: dur, dur: 0.1, vol: 0.2, rate: 1.4 });
  },
  /** Hellfire Lance release: a screaming jet of fire */
  fire_beam: () => {
    boom(0.26, 0.35, { f: 140, to: 50, lp: 1500 });
    nz({ buf: 'white', type: 'bandpass', q: 0.7, f: 2600, to: 1200, a: 0.01, hold: 0.25, dur: 0.5, vol: 0.26, rev: 0.35 });
    roar(0.22, 0.8, { f: 1300, to: 400, a: 0.01, lfo: [12, 350] });
    crackle(0.2, 1);
  },
  /** sustained inferno (Pyrebound Cyclone, Throne of Cinders): dur = seconds */
  fire_inferno: ({ dur = 2 } = {}) => {
    roar(0.26, dur, { f: 650, to: 400, a: 0.35, lfo: [2.2, 260], rev: 0.35 });
    nz({ buf: 'white', type: 'bandpass', q: 1.6, f: 900, a: 0.4, hold: dur * 0.6, dur: dur * 0.4, vol: 0.09, lfo: [5, 500], panLfo: [1.3, 0.6], rev: 0.3 });
    crackle(0.2, dur, { a: 0.3 });
  },
  /** a falling sun / meteor: descending whistle + growing roar */
  fire_fall: ({ dur = 1.2 } = {}) => {
    osc({ type: 'sine', f: 1700, to: 260, a: 0.1, dur, vol: 0.06, vib: [11, 25], rev: 0.4 });
    roar(0.22, dur, { f: 200, to: 1600, a: dur * 0.8, lfo: [6, 200], rev: 0.4 });
    crackle(0.14, dur, { a: dur * 0.6 });
  },
  /** the phoenix cry (union intro, Phoenix Ascension) */
  fire_phoenix: () => {
    osc({ type: 'sawtooth', f: 900, mid: 1500, midAt: 0.25, to: 650, a: 0.05, hold: 0.25, dur: 0.6, vol: 0.06, lp: 3200, q: 4, vib: [7, 40], rev: 0.6 });
    osc({ type: 'sawtooth', f: 1350, mid: 2200, midAt: 0.25, to: 980, a: 0.05, hold: 0.2, dur: 0.55, vol: 0.035, lp: 4200, q: 3, vib: [7.5, 60], rev: 0.6, delay: 0.02 });
    roar(0.2, 1.1, { f: 400, to: 1400, a: 0.3, rev: 0.4 });
  },
  /** Union transformation: rising firestorm */
  fire_transform: () => {
    roar(0.3, 1.5, { f: 150, to: 2500, a: 1.1, lfo: [3, 200], rev: 0.45 });
    osc({ type: 'sine', f: 40, to: 60, a: 1, dur: 0.5, vol: 0.2 });
    crackle(0.22, 1.6, { a: 0.8 });
    nz({ buf: 'white', type: 'bandpass', q: 3, f: 300, to: 5000, a: 1.3, dur: 0.1, vol: 0.12, panLfo: [3, 0.7], rev: 0.4 });
  },
  /** flame-fist jab (union combo) */
  fire_punch: () => {
    osc({ type: 'sine', f: 170, to: 55, dur: 0.12, vol: 0.36 });
    nz({ buf: 'white', type: 'lowpass', f: 3800, to: 500, dur: 0.12, vol: 0.26 });
    fwoosh(0.14, 0.18, { f: 900, peak: 2800, end: 1000, rev: 0.1 });
    crackle(0.12, 0.25, { delay: 0.03 });
  },
  /** golem rises from the lava / golem slam */
  fire_golem: () => {
    boom(0.3, 0.6, { f: 60, to: 30, lp: 500, rev: 0.4 });
    nz({ buf: 'crackle', type: 'lowpass', f: 700, dur: 0.8, vol: 0.3, rate: 0.4, rev: 0.3 });
    nz({ buf: 'brown', type: 'lowpass', f: 300, a: 0.1, dur: 0.8, vol: 0.2, lfo: [7, 120] }); // rumble
    crackle(0.14, 0.9, { delay: 0.15 });
  },
  golem_hit: () => {
    osc({ type: 'sine', f: 120, to: 45, dur: 0.16, vol: 0.2 });
    nz({ buf: 'crackle', type: 'lowpass', f: 1200, dur: 0.15, vol: 0.18, rate: 0.5 });
  },
};

export const FIRE_THROTTLE = { fire_cast: 55, fire_hit: 70, fire_punch: 60, golem_hit: 90, fire_explode: 90, fire_swing: 80 };
