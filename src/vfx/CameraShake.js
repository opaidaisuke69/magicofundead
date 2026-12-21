import * as THREE from 'three';

/**
 * Trauma-based camera shake (offset = trauma² × smooth noise) plus a directional "kick"
 * spring that shoves the camera away from big impacts and settles back.
 * Smooth sums of sines replace per-frame random jitter, which read as noise rather than impact.
 */
export class CameraShake {
  constructor() {
    this.offset = new THREE.Vector3();
    this.kickPos = new THREE.Vector3();
    this.kickVel = new THREE.Vector3();
    this.t = 0;
  }

  /** dir: world direction to push the camera (normalized-ish); strength ~0.1–1. */
  kick(dir, strength) {
    this.kickVel.x += dir.x * strength * 6;
    this.kickVel.z += dir.z * strength * 6;
    this.kickVel.y -= strength * 3;
  }

  /** Returns the camera offset for this frame. `trauma` is 0..~1.5. */
  update(dt, trauma) {
    this.t += dt;
    const t = this.t;
    const s = Math.min(1.5, trauma);
    const amp = s * s * 0.55;
    this.offset.set(
      (Math.sin(t * 37.1) * 0.6 + Math.sin(t * 61.7 + 1.3) * 0.4) * amp,
      (Math.sin(t * 43.3 + 2.1) * 0.6 + Math.sin(t * 71.9 + 0.4) * 0.4) * amp,
      (Math.sin(t * 29.5 + 4.2) * 0.6 + Math.sin(t * 53.3 + 3.3) * 0.4) * amp,
    );
    // critically-damped-ish spring back to rest
    const k = 140, d = 18;
    this.kickVel.addScaledVector(this.kickPos, -k * dt);
    this.kickVel.multiplyScalar(Math.max(0, 1 - d * dt));
    this.kickPos.addScaledVector(this.kickVel, dt);
    return this.offset.add(this.kickPos);
  }
}
