import * as THREE from 'three';

/** Hit tiers: light = flinch only, heavy = stagger clip + interrupt + hitstop. */
export function hitTier(dmg, maxHp, o = {}) {
  if (o.heavy || o.stun >= 0.6 || o.knock >= 5 || dmg >= maxHp * 0.3) return 'heavy';
  return 'light';
}

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

/**
 * Non-linear knockback: travels `dist` along `dir` over `dur` seconds with an ease-out
 * curve (fast burst, soft settle) instead of a linear velocity decay.
 */
export class Knockback {
  constructor() { this.dir = new THREE.Vector3(); this.dist = 0; this.t = 0; this.dur = 0; }

  apply(dir, dist, dur = 0.32) {
    const remaining = this.dur > 0 ? this.dist * (1 - easeOutCubic(Math.min(1, this.t / this.dur))) : 0;
    if (dist < remaining) return; // keep the stronger push
    this.dir.copy(dir).setY(0).normalize();
    this.dist = dist;
    this.t = 0;
    this.dur = dur;
  }

  /** Adds this frame's displacement to `pos`. */
  update(dt, pos) {
    if (this.dur <= 0) return;
    const k0 = easeOutCubic(Math.min(1, this.t / this.dur));
    this.t += dt;
    const k1 = easeOutCubic(Math.min(1, this.t / this.dur));
    pos.addScaledVector(this.dir, this.dist * (k1 - k0));
    if (this.t >= this.dur) this.dur = 0;
  }

  get active() { return this.dur > 0; }
}

/**
 * Emissive hit flash with a decaying curve on a set of materials.
 * Each material's own emissive colour is restored afterwards.
 */
export class HitFlash {
  constructor(mats) {
    this.mats = mats;
    for (const m of mats) {
      m.userData.baseEmissive ??= m.emissive.getHex();
      m.userData.baseEmissiveIntensity ??= m.emissiveIntensity;
    }
    this.t = 0;
    this.dur = 0.14;
    this.color = new THREE.Color(1, 1, 1);
    this.glowColor = new THREE.Color(1, 1, 1);
    this.gt = 0;
    this.gdur = 0;
    this.tint = null; // persistent status tint (frozen / burning)
    this._last = -1;
  }

  flash(color = 0xffffff, dur = 0.14) { this.color.set(color); this.t = dur; this.dur = dur; }

  /** Wind-up glow: the body lights up in `color`, rising over `dur` seconds (a hit flash wins). */
  charge(color, dur) { this.glowColor.set(color); this.gt = 0; this.gdur = Math.max(0.05, dur); }

  /** Ends a wind-up glow early (the strike landed or was interrupted). */
  release() { this.gdur = 0; }

  setTint(hex) { this.tint = hex; }

  update(dt) {
    this.t = Math.max(0, this.t - dt);
    const k = this.dur > 0 ? Math.pow(this.t / this.dur, 1.5) : 0;
    let gk = 0;
    if (this.gdur > 0) {
      this.gt += dt;
      if (this.gt >= this.gdur) this.gdur = 0;
      else gk = Math.round(Math.pow(this.gt / this.gdur, 2.6) * 20) / 20; // quantised: fewer material writes
    }
    const key = k > 0 ? k : gk > 0 ? 10 + gk : this.tint ?? -2;
    if (key === this._last) return;
    this._last = key;
    for (const m of this.mats) {
      if (k > 0) { m.emissive.copy(this.color); m.emissiveIntensity = 1.6 * k; }
      else if (gk > 0) { m.emissive.copy(this.glowColor); m.emissiveIntensity = 0.6 * gk; }
      else if (this.tint != null) { m.emissive.setHex(this.tint); m.emissiveIntensity = 0.9; }
      else { m.emissive.setHex(m.userData.baseEmissive); m.emissiveIntensity = m.userData.baseEmissiveIntensity; }
    }
  }
}
