// Procedural sound effects (WebAudio, no audio files). The synth core lives in src/audio/.
import { A, initGraph, osc, nz } from '../audio/SoundEngine';
import { FIRE_SOUNDS, FIRE_THROTTLE } from '../audio/fireSounds';
import { WATER_SOUNDS, WATER_THROTTLE } from '../audio/waterSounds';

let muted = false;
const last = {};

function ensure() {
  if (!A.ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    initGraph(new AC());
  }
  if (A.ctx.state === 'suspended') A.ctx.resume();
  return A.ctx;
}

// legacy one-layer helpers (UI / other elements), now routed through the shared engine
const tone = ({ freq = 440, to = null, dur = 0.15, type = 'sine', vol = 0.2, delay = 0 }) =>
  osc({ type, f: freq, to, dur, vol, delay, a: 0.008 });
const noise = ({ dur = 0.2, vol = 0.2, freq = 1000, to = null, type = 'lowpass', q = 1, delay = 0 }) =>
  nz({ buf: 'white', type, f: freq, to, q, dur, vol, delay, a: 0.01 });

const SOUNDS = {
  water: () => { noise({ dur: 0.35, vol: 0.14, freq: 500, to: 1800, type: 'bandpass', q: 1.2 }); noise({ dur: 0.25, vol: 0.06, freq: 3000, to: 900, type: 'highpass', delay: 0.05 }); },
  slash: () => { noise({ dur: 0.14, vol: 0.12, freq: 900, to: 3800, type: 'bandpass', q: 2 }); },
  shield: () => { tone({ freq: 420, to: 640, dur: 0.3, type: 'sine', vol: 0.06 }); noise({ dur: 0.25, vol: 0.05, freq: 1500, type: 'bandpass', q: 3 }); },
  beam: () => { tone({ freq: 220, to: 880, dur: 0.25, type: 'sawtooth', vol: 0.05 }); noise({ dur: 0.3, vol: 0.1, freq: 2000, to: 600, type: 'bandpass', q: 1 }); },
  fire: () => { noise({ dur: 0.2, vol: 0.12, freq: 1200, to: 300 }); tone({ freq: 180, to: 90, dur: 0.12, type: 'sawtooth', vol: 0.03 }); },
  ice: () => { tone({ freq: 1600, to: 900, dur: 0.1, type: 'triangle', vol: 0.06 }); noise({ dur: 0.08, vol: 0.05, freq: 5000, type: 'highpass' }); },
  lightning: () => { noise({ dur: 0.12, vol: 0.14, freq: 3000, type: 'highpass' }); tone({ freq: 900, to: 200, dur: 0.08, type: 'square', vol: 0.03 }); },
  earth: () => { tone({ freq: 130, to: 55, dur: 0.18, type: 'square', vol: 0.06 }); noise({ dur: 0.15, vol: 0.1, freq: 400 }); },
  holy: () => { tone({ freq: 880, to: 1320, dur: 0.2, type: 'sine', vol: 0.06 }); tone({ freq: 1320, to: 1760, dur: 0.2, type: 'sine', vol: 0.03, delay: 0.04 }); },
  hit: () => noise({ dur: 0.06, vol: 0.07, freq: 1800 }),
  explode: () => { noise({ dur: 0.55, vol: 0.3, freq: 900, to: 60 }); tone({ freq: 90, to: 35, dur: 0.45, vol: 0.25 }); },
  thunder: () => { noise({ dur: 0.6, vol: 0.3, freq: 2500, to: 100 }); tone({ freq: 70, to: 30, dur: 0.5, type: 'sawtooth', vol: 0.12 }); },
  nova: () => { noise({ dur: 0.45, vol: 0.22, freq: 300, to: 2400, type: 'bandpass', q: 2 }); },
  hurt: () => tone({ freq: 220, to: 80, dur: 0.22, type: 'sawtooth', vol: 0.12 }),
  kill: () => { noise({ dur: 0.18, vol: 0.08, freq: 600, to: 150 }); },
  coin: () => { tone({ freq: 1250, dur: 0.06, type: 'square', vol: 0.025 }); tone({ freq: 1870, dur: 0.09, type: 'square', vol: 0.025, delay: 0.05 }); },
  pickup: () => tone({ freq: 600, to: 1200, dur: 0.15, type: 'sine', vol: 0.08 }),
  dash: () => noise({ dur: 0.2, vol: 0.1, freq: 400, to: 2000, type: 'bandpass', q: 1.5 }),
  levelup: () => { [523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 0.35, type: 'triangle', vol: 0.09, delay: i * 0.09 })); },
  boss: () => { tone({ freq: 55, to: 45, dur: 2.2, type: 'sawtooth', vol: 0.14 }); tone({ freq: 82, to: 70, dur: 2.2, type: 'sawtooth', vol: 0.1 }); noise({ dur: 1.5, vol: 0.12, freq: 200 }); },
  victory: () => { [392, 523, 659, 784, 1046].forEach((f, i) => tone({ freq: f, dur: 0.5, type: 'triangle', vol: 0.09, delay: i * 0.12 })); },
  death: () => { [392, 330, 262, 196].forEach((f, i) => tone({ freq: f, dur: 0.5, type: 'sawtooth', vol: 0.07, delay: i * 0.18 })); },
  telegraph: () => tone({ freq: 160, to: 320, dur: 0.25, type: 'sine', vol: 0.06 }),
  click: () => tone({ freq: 700, dur: 0.05, type: 'triangle', vol: 0.05 }),
  buy: () => { tone({ freq: 880, dur: 0.08, type: 'square', vol: 0.04 }); tone({ freq: 1320, dur: 0.12, type: 'square', vol: 0.04, delay: 0.07 }); },
  ...FIRE_SOUNDS,
  ...WATER_SOUNDS,
};

const THROTTLE = { hit: 45, coin: 60, kill: 50, fire: 60, ice: 60, lightning: 60, earth: 60, holy: 60, hurt: 120, explode: 80, thunder: 80, telegraph: 150, ...FIRE_THROTTLE, ...WATER_THROTTLE };

export const sfx = {
  /** opt: recipe options, e.g. { dur } for sustained spells or { k } for size */
  play(name, opt) {
    if (muted) return;
    const now = performance.now();
    if (last[name] && now - last[name] < (THROTTLE[name] ?? 30)) return;
    last[name] = now;
    try {
      if (!ensure()) return;
      SOUNDS[name]?.(opt);
    } catch { /* audio unavailable */ }
  },
  setMuted(m) { muted = m; },
  isMuted() { return muted; },
};
