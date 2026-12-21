import * as THREE from 'three';
import { gsap } from './VfxClock';

/**
 * Fixed pool of point lights for impact flashes. The lights always exist (intensity 0 when
 * idle), so the scene's light count never changes and no shader ever recompiles mid-fight.
 * A new flash takes the dimmest light (oldest flash) and decays with an expo ease.
 */
export class LightPool {
  constructor(scene, count) {
    this.lights = [];
    for (let i = 0; i < count; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 10, 2);
      l.castShadow = false;
      scene.add(l);
      this.lights.push(l);
    }
  }

  flash(pos, color, { intensity = 60, distance = 10, duration = 0.35, y = 1.2 } = {}) {
    if (!this.lights.length) return;
    let l = this.lights[0];
    for (const x of this.lights) if (x.intensity < l.intensity) l = x;
    gsap.killTweensOf(l);
    l.position.set(pos.x, (pos.y || 0) + y, pos.z);
    l.color.set(color);
    l.distance = distance;
    l.intensity = intensity;
    gsap.to(l, { intensity: 0, duration, ease: 'expo.out' });
  }

  dispose() {
    for (const l of this.lights) { gsap.killTweensOf(l); l.parent?.remove(l); }
    this.lights = [];
  }
}
