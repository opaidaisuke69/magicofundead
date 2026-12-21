/**
 * Code-driven polish layered on top of clip animation. Applied to a "body" pivot that sits
 * between the positioned/yawed character group and the animated model:
 *   - lean into movement (forward + sideways), smoothed
 *   - flinch tilt away from hits (directional hit reaction)
 *   - squash & stretch spring that preserves volume (dash, landing, spawn)
 */
class Spring {
  constructor(k = 220, damp = 16) { this.x = 0; this.v = 0; this.k = k; this.d = damp; }
  kick(v) { this.v += v; }
  update(dt) {
    this.v += (-this.k * this.x - this.d * this.v) * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

export class ProceduralRig {
  constructor(body, { lean = 0.14, maxSquash = 0.35 } = {}) {
    this.body = body;
    this.leanAmt = lean;
    this.maxSquash = maxSquash;
    this.leanF = 0;
    this.leanS = 0;
    this.squash = new Spring(260, 14);
    this.flinchX = new Spring(180, 12);
    this.flinchZ = new Spring(180, 12);
  }

  /** Positive = stretch (tall/thin), negative = squash (short/wide). */
  pop(amount) { this.squash.kick(amount * 8); }

  /** Tilt away from a hit. localX/localZ: hit direction in the character's local frame. */
  flinch(localX, localZ, strength = 1) {
    this.flinchX.kick(localZ * 4 * strength);
    this.flinchZ.kick(-localX * 4 * strength);
  }

  /**
   * fwd/side: movement velocity in the character's local frame, normalized to 0..1 of max speed.
   */
  update(dt, fwd = 0, side = 0) {
    const k = Math.min(1, dt * 8);
    this.leanF += (fwd * this.leanAmt - this.leanF) * k;
    this.leanS += (side * this.leanAmt * 0.8 - this.leanS) * k;
    const fx = this.flinchX.update(dt);
    const fz = this.flinchZ.update(dt);
    this.body.rotation.x = this.leanF + fx;
    this.body.rotation.z = -this.leanS + fz;
    const s = Math.max(-this.maxSquash, Math.min(this.maxSquash, this.squash.update(dt)));
    const sy = 1 + s;
    const sxz = 1 / Math.sqrt(sy);
    this.body.scale.set(sxz, sy, sxz);
  }
}
