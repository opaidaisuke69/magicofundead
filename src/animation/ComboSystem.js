/**
 * Chained attack states with an input buffer.
 *
 *  - press(now): record an input (call every frame while a button is held, or on click).
 *  - A step starts when: no step is running, or the running step opened its combo window
 *    (call openWindow() from the step's animation event) — and the input is no older than
 *    `buffer` seconds (so a click slightly before the window is not lost).
 *  - After the last step, or `reset` seconds without a new step, the chain restarts at step 0.
 */
export class ComboSystem {
  constructor({ steps, buffer = 0.15, reset = 0.55 }) {
    this.steps = steps;
    this.buffer = buffer;
    this.resetTime = reset;
    this.index = -1; // last step started
    this.running = false;
    this.windowOpen = false;
    this.lastInput = -Infinity;
    this.lastStepEnd = -Infinity;
    this.startedAt = 0;
  }

  press(now) { this.lastInput = now; }

  openWindow() { this.windowOpen = true; }

  stepEnded(now) {
    this.running = false;
    this.windowOpen = false;
    this.lastStepEnd = now;
  }

  cancel(now) { this.stepEnded(now); this.index = -1; }

  /** Returns the step index to start now, or -1. `canStart()` gates on cooldown/mana. */
  poll(now, canStart) {
    // a step interrupted before its end event (e.g. by a dodge) must not stall the chain
    if (this.running && now - this.startedAt > 1.2) this.stepEnded(now);
    if (now - this.lastInput > this.buffer) return -1;
    if (this.running && !this.windowOpen) return -1;
    if (!this.running && now - this.lastStepEnd > this.resetTime) this.index = -1;
    const next = (this.index + 1) % this.steps.length;
    if (!canStart(next)) return -1;
    this.index = next;
    this.running = true;
    this.windowOpen = false;
    this.startedAt = now;
    this.lastInput = -Infinity; // consume
    return next;
  }
}
