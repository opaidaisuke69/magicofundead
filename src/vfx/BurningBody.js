import { burningBodyMaterial } from '../shaders/FireMaterials';

/**
 * Turns a character into a burning body and back.
 *   request(key, level, sweep)  – ignite (several sources may ask; the strongest level wins)
 *   release(key, sweep)         – when nobody asks any more, the fire recedes head → feet
 * The ignition is a glowing edge that climbs the body over `sweep` seconds (world height),
 * leaving charcoal skin with flowing lava veins and a flame rim (shaders/FireMaterials.js).
 * Original materials are restored and the burning ones disposed once fully receded.
 */
export class BurningBody {
  constructor(ch, { exclude = null } = {}) {
    this.ch = ch;
    this.exclude = exclude; // Object3D subtree left alone (e.g. the held grimoire)
    this.reqs = new Map();
    this.entries = null;
    this.burn = 0;
    this.speed = 1;
  }

  get active() { return !!this.entries; }

  request(key, level = 1, sweep = 0.9) {
    this.reqs.set(key, level);
    this.speed = 1 / Math.max(0.05, sweep);
    if (!this.entries) this.swapIn();
    this.applyLevel();
  }

  release(key, sweep = 0.8) {
    this.reqs.delete(key);
    this.speed = 1 / Math.max(0.05, sweep);
    this.applyLevel();
  }

  /** Jump straight to fully burnt (no sweep). */
  instant() { this.burn = 1; }

  level() { let l = 0; for (const v of this.reqs.values()) l = Math.max(l, v); return l; }

  applyLevel() {
    if (!this.entries) return;
    const l = this.level();
    if (l > 0) for (const e of this.entries) e.mat.userData.u.uLevel.value = l;
  }

  swapIn() {
    const skip = new Set();
    this.exclude?.traverse((o) => skip.add(o));
    const made = new Map();
    this.entries = [];
    this.ch.model.traverse((o) => {
      if (!o.isMesh || skip.has(o) || Array.isArray(o.material)) return;
      const src = o.material;
      let mat = made.get(src);
      if (!mat) {
        mat = burningBodyMaterial(src, { level: this.level() });
        mat.emissive = src.emissive; // share: hit flashes on the original still show
        made.set(src, mat);
      }
      this.entries.push({ mesh: o, orig: src, mat });
      o.material = mat;
    });
    this.mats = [...made.values()];
    this.pairs = [...made.entries()];
  }

  swapOut() {
    for (const e of this.entries) e.mesh.material = e.orig;
    for (const m of this.mats) m.dispose();
    this.entries = null;
    this.mats = null;
    this.pairs = null;
  }

  update(dt, camera) {
    if (!this.entries) return;
    const want = this.reqs.size ? 1 : 0;
    this.burn += Math.sign(want - this.burn) * Math.min(Math.abs(want - this.burn), dt * this.speed);
    const g = this.ch.group;
    const feet = g.position.y;
    const head = feet + (this.ch.height || 2.5) * 1.05;
    for (const [src, m] of this.pairs) {
      m.emissiveIntensity = src.emissiveIntensity;
      const u = m.userData.u;
      u.uBurn.value = this.burn;
      u.uFeet.value = feet;
      u.uHead.value = head;
      u.uInvView.value.copy(camera.matrixWorld);
    }
    if (!want && this.burn <= 0) this.swapOut();
  }

  dispose() { if (this.entries) this.swapOut(); this.reqs.clear(); }
}
