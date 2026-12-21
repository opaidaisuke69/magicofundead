import { preset } from './Quality';

/**
 * Keeps the game at the display's refresh rate on phones.
 *
 *  1. Detects the refresh rate from requestAnimationFrame intervals (60 / 90 / 120 / 144 Hz)
 *     and targets it (at most 120 fps).
 *  2. Adaptive resolution: every second it compares the measured fps with the target and
 *     lowers / raises the render pixel ratio in small steps inside the preset's range.
 *  3. If a high target (90-120) cannot be held at a sharp resolution, it falls back to a
 *     steady 60 fps (frames are capped so the motion stays even instead of wobbling between
 *     70 and 100) and the resolution climbs back up.
 *
 *  4. If even 60 fps cannot be held at the lowest resolution, it calls onStruggle() (auto
 *     graphics mode then switches to a lighter preset, down to Low-end).
 *
 * Detection results and the chosen resolution carry over between levels (module state).
 */
const SNAP = [60, 75, 90, 120, 144];
const STEP = 0.1;
const WINDOW = 1000; // ms per measurement window

const memory = { hz: 0, target: 0, dpr: 0, fellBack: false };

export class FrameGovernor {
  /** onDpr(dpr) is called whenever the render resolution should change. */
  constructor({ adaptive, onDpr, onStruggle }) {
    this.adaptive = adaptive;
    this.onDpr = onDpr;
    this.onStruggle = onStruggle;
    this.floorBad = 0;
    this.samples = [];
    this.lastRaf = 0;
    this.lastRender = 0;
    this.winStart = 0;
    this.winFrames = 0;
    this.winHitch = false;
    this.good = 0;
    this.bad = 0;
    this.fps = 0;
    this.reset();
  }

  /** Re-reads the preset (call after the player changes graphics settings). */
  reset() {
    const pr = preset();
    this.maxFps = pr.maxFps || 120;
    this.max = pr.maxDpr;
    this.min = pr.minDpr;
    // while aiming above 60 fps, never trade below a still-sharp floor: fall back to 60 instead
    this.highFloor = Math.min(this.max, Math.max(this.min, 1.1));
    if (!this.adaptive) {
      this.dpr = this.max;
    } else {
      const d = memory.dpr || this.max;
      this.dpr = Math.min(this.max, Math.max(this.min, d));
    }
    this.good = this.bad = this.floorBad = 0;
    this.onDpr(this.dpr);
  }

  get hz() { return memory.hz || 60; }
  get target() { return Math.min(memory.target || Math.min(120, this.hz), this.maxFps || 120); }

  /** Call first thing in every rAF; returns false when this frame should be skipped (cap). */
  frame(now) {
    const dtRaf = this.lastRaf ? now - this.lastRaf : 0;
    this.lastRaf = now;

    // ── refresh-rate detection (first ~90 frames, once per session) ──
    if (!memory.hz && dtRaf > 0 && dtRaf < 50) {
      this.samples.push(dtRaf);
      if (this.samples.length >= 90) {
        const s = this.samples.slice().sort((a, b) => a - b);
        const med = s[s.length >> 1];
        const hz = 1000 / med;
        memory.hz = SNAP.reduce((best, h) => (Math.abs(h - hz) < Math.abs(best - hz) ? h : best), 60);
        memory.target = Math.min(120, memory.hz);
      }
    }

    // ── frame cap (only after falling back to 60 on a faster screen) ──
    const t = this.target;
    if (this.adaptive && memory.hz > t + 5 && this.lastRender && now - this.lastRender < 1000 / t - 2) return false;
    const dt = this.lastRender ? now - this.lastRender : 0;
    this.lastRender = now;

    // ── measurement window ──
    if (!this.winStart) this.winStart = now;
    this.winFrames++;
    if (dt > 250) this.winHitch = true; // tab switch / long stall: ignore this window
    const span = now - this.winStart;
    if (span >= WINDOW) {
      this.fps = (this.winFrames * 1000) / span;
      if (this.adaptive && !this.winHitch && memory.hz) this.adapt();
      this.winStart = now;
      this.winFrames = 0;
      this.winHitch = false;
    }
    return true;
  }

  adapt() {
    const t = this.target;
    const floor = t > 60 ? this.highFloor : this.min;
    if (this.fps < t * 0.9) {
      this.good = 0;
      if (++this.bad >= 2) {
        this.bad = 0;
        if (this.dpr > floor + 0.01) this.setDpr(Math.max(floor, this.dpr - STEP));
        else if (t > 60) {
          // cannot hold the high rate sharply: steady 60 fps at full sharpness instead
          memory.target = 60;
          memory.fellBack = true;
        } else if (++this.floorBad >= 2) {
          // lowest resolution and still under 60: ask for a lighter preset (auto mode)
          this.floorBad = 0;
          this.onStruggle?.();
        }
      }
    } else if (this.fps >= t * 0.97) {
      this.bad = 0;
      if (++this.good >= 3 && this.dpr < this.max - 0.01) {
        this.good = 0;
        this.setDpr(Math.min(this.max, this.dpr + STEP));
      }
    } else {
      this.good = this.bad = 0;
    }
  }

  setDpr(d) {
    this.dpr = Math.round(d * 100) / 100;
    memory.dpr = this.dpr;
    this.onDpr(this.dpr);
  }

  /** Lets the player retry the high refresh rate (e.g. after picking a lighter preset). */
  retryHighRate() {
    if (memory.hz) memory.target = Math.min(120, memory.hz);
    memory.fellBack = false;
    memory.dpr = 0;
  }
}
