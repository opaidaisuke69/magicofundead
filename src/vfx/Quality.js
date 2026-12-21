/**
 * One place for device-dependent graphics budgets.
 *
 * Presets (saved in localStorage, chosen in the pause menu):
 *   auto        — picks one of the below for this device and steps down by itself when the
 *                 game cannot stay smooth (default)
 *   clear       — sharpest: high resolution + 4x MSAA
 *   balanced    — 2x MSAA, mid resolution
 *   performance — no MSAA, low resolution, fewer lights
 *   low         — for low-end phones: no shadows, no bloom, very low resolution, fewer
 *                 particles, capped at a steady 60 fps
 * On phones the resolution is adaptive inside the preset's range (see vfx/FrameGovernor.js).
 */
const hasWindow = typeof window !== 'undefined';
const coarse = hasWindow && window.matchMedia?.('(pointer: coarse)').matches;
const small = hasWindow && Math.min(window.innerWidth, window.innerHeight) < 700;

export const MOBILE = !!(coarse || small);

const DPR = hasWindow ? window.devicePixelRatio || 1 : 1;
const KEY = 'magic-of-undead-graphics-v1';
const cap = (d) => Math.min(DPR, d);

export const PRESETS = {
  clear: {
    label: 'Clear', msaa: 4, shadow: 2048, bloom: true, bloomResolution: MOBILE ? 0.4 : 0.5,
    maxDpr: cap(MOBILE ? 2 : 1.75), minDpr: cap(MOBILE ? 1.25 : 1.75),
    sceneLights: true, particles: MOBILE ? 0.5 : 1, impactLights: MOBILE ? 2 : 3, maxFps: 120,
  },
  balanced: {
    label: 'Balanced', msaa: 2, shadow: 1024, bloom: true, bloomResolution: 0.35,
    maxDpr: cap(1.6), minDpr: cap(1),
    sceneLights: true, particles: MOBILE ? 0.5 : 0.8, impactLights: 2, maxFps: 120,
  },
  performance: {
    label: 'Fast', msaa: 0, shadow: 1024, bloom: true, bloomResolution: 0.3,
    maxDpr: cap(1.15), minDpr: cap(0.75),
    sceneLights: false, particles: 0.45, impactLights: 1, maxFps: 120,
  },
  low: {
    label: 'Low-end', msaa: 0, shadow: 0, bloom: false, bloomResolution: 0.25,
    maxDpr: cap(0.9), minDpr: cap(0.6),
    sceneLights: false, particles: 0.3, impactLights: 0, maxFps: 60,
  },
};

/** Auto mode walks down this list when the device cannot hold a smooth frame rate. */
export const AUTO_ORDER = ['clear', 'balanced', 'performance', 'low'];

/** Best starting preset for this device (auto mode). */
function detectLevel() {
  if (!MOBILE || !hasWindow) return 'clear';
  const mem = navigator.deviceMemory || 0; // GB (Chrome / Android only)
  const cores = navigator.hardwareConcurrency || 0;
  let gpu = '';
  try {
    const gl = document.createElement('canvas').getContext('webgl');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    gpu = String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) || '');
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
  } catch { /* blocked */ }
  // old / entry-level mobile GPUs
  const weakGpu = /Mali-(4|T[6-8])|Mali-G(31|51|52|57|68)|Adreno \(TM\) (3|4|50|51|52|53|60|61)\d|PowerVR|SGX|GE8|IMG/i.test(gpu);
  if ((mem && mem <= 2) || (cores && cores <= 4) || weakGpu) return 'low';
  if (mem && mem <= 4) return 'performance';
  if (mem && mem <= 6) return 'balanced';
  return 'clear';
}

function load() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}');
    const preset = s.preset === 'auto' || PRESETS[s.preset] ? s.preset : 'auto';
    const autoLevel = PRESETS[s.autoLevel] ? s.autoLevel : detectLevel();
    return { preset, autoLevel, showFps: !!s.showFps };
  } catch {
    return { preset: 'auto', autoLevel: detectLevel(), showFps: false };
  }
}

/** Live graphics settings; mutate via setGraphics() so it is saved. */
export const GRAPHICS = hasWindow ? load() : { preset: 'auto', autoLevel: 'clear', showFps: false };

export function setGraphics(patch) {
  Object.assign(GRAPHICS, patch);
  try { localStorage.setItem(KEY, JSON.stringify(GRAPHICS)); } catch { /* private mode */ }
}

/** The concrete preset in use (auto resolves to its current level). */
export const presetKey = () => (GRAPHICS.preset === 'auto' ? GRAPHICS.autoLevel : GRAPHICS.preset);
export const preset = () => PRESETS[presetKey()] || PRESETS.clear;

/** Auto mode: one step lighter. Returns true when it changed. */
export function autoStepDown() {
  if (GRAPHICS.preset !== 'auto') return false;
  const i = AUTO_ORDER.indexOf(GRAPHICS.autoLevel);
  if (i < 0 || i >= AUTO_ORDER.length - 1) return false;
  setGraphics({ autoLevel: AUTO_ORDER[i + 1] });
  return true;
}

export const QUALITY = {
  mobile: MOBILE,
  get msaa() { return preset().msaa; },
  get bloomResolution() { return preset().bloomResolution; },
  get particleScale() { return preset().particles; },
  get impactLights() { return preset().impactLights; },
  trailPool: MOBILE ? 14 : 28,
};

/** Scales a particle count by the device budget (never below 1). */
export const pcount = (n) => Math.max(1, Math.round(n * QUALITY.particleScale));
