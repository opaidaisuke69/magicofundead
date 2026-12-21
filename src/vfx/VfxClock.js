import { gsap } from 'gsap';

/**
 * GSAP driven by the game loop instead of its own requestAnimationFrame ticker:
 * tweens advance in game time, so pause, slow-motion and hitstop apply to them too.
 * The clock is monotonic across engines (GSAP's root time must never go backwards).
 */
let clock = 0;
let installed = false;

export function installGsap() {
  if (installed) return;
  installed = true;
  gsap.ticker.remove(gsap.updateRoot);
}

export function tickVfx(dt) {
  clock += dt;
  gsap.updateRoot(clock);
}

/** Kill every VFX tween (engine teardown). Only the VFX layer uses GSAP. */
export function killAllTweens() {
  gsap.globalTimeline.clear();
}

export { gsap };
