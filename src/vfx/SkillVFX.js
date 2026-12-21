import * as THREE from 'three';
import { ParticleFX } from './ParticleFX';
import { LightPool } from './LightPool';
import { CameraShake } from './CameraShake';
import { QUALITY } from './Quality';
import { gsap } from './VfxClock';
import { G } from '../game/fx';
import { ELEMENTS } from '../grimoireData';
import { ringTexture } from './textures';
import { BoltVFX } from './BoltVFX';

/**
 * Spell VFX in three phases:
 *   1. anticipation – energy gathers at the casting socket while the cast animation winds up
 *   2. execution    – the spell's own visuals (projectile core + ribbon trail, zones, beams…)
 *   3. impact       – element-specific burst, pooled point-light flash, shock ring, camera shake
 *
 * Element looks live in ELEMENT_VFX so every spell of an element reads the same.
 */
const P = (core, main, deep, smoke, motes, grav) => ({ core, main, deep, smoke, motes, grav, light: main });
export const ELEMENT_VFX = {
  fire: P(0xfff1c8, 0xff7a24, 0xff3a08, 0x2a1c16, 0xffb05a, true),
  water: P(0xe8f8ff, 0x3aa8ff, 0x1a5aff, 0xcfe8ff, 0x9ad8ff, true),
  wind: P(0xffffff, 0x9affd8, 0x4ad8a0, 0xe0fff4, 0xc8fff0, false),
  earth: P(0xffe2b8, 0xd0a060, 0x8a6a4a, 0x5a4632, 0xc8a070, true),
  lightning: P(0xffffff, 0xb8a0ff, 0x6a4aff, null, 0xdcd0ff, false),
  ice: P(0xffffff, 0x8ae4ff, 0x3a9aff, 0xcfefff, 0xe8fbff, true),
  light: P(0xffffff, 0xffe07a, 0xffb83a, null, 0xfff2b0, false),
  dark: P(0xe0b0ff, 0x9a4aff, 0x4a1a8a, 0x0a0610, 0xc08aff, false),
  poison: P(0xe8ffb0, 0x9cff3a, 0x4aa01a, 0x3a5a1a, 0xc8ff7a, false),
  plant: P(0xe8ffd0, 0x5ae07a, 0x2a8a3a, 0x4a6a2a, 0xa8ff8a, true),
  steel: P(0xffffff, 0xd0dcea, 0x6a7a8a, 0x4a4a50, 0xfff0c0, true),
  crystal: P(0xfff0ff, 0xff7ae8, 0xb03ac0, 0xffd0f8, 0xffb0f0, true),
  sound: P(0xe0fffa, 0x3affd8, 0x1aa890, null, 0xa0fff0, false),
  spatial: P(0xe8f0ff, 0x6a8aff, 0x2a2aa0, 0x0a0a20, 0xb0c8ff, false),
  gravity: P(0xd8c8ff, 0x7a4aff, 0x2a0a6a, 0x0a0614, 0xa88aff, false),
  blood: P(0xffd0d0, 0xff2a4a, 0x8a0010, 0x3a0008, 0xff6a7a, true),
  mirror: P(0xffffff, 0xe8f4ff, 0xa0c0e0, 0xe8f0ff, 0xffffff, true),
  mercury: P(0xffffff, 0xc0ccdc, 0x6a7a8a, 0x8a9aaa, 0xe0e8f0, true),
  time: P(0xfff8d8, 0xffc83a, 0xc08a10, null, 0xffe8a0, false),
  dream: P(0xfff0ff, 0xffa0f0, 0xa06ad8, 0x3a2a5a, 0xffd0ff, false),
};
for (const [el, fx] of Object.entries(ELEMENT_VFX)) fx.style = ELEMENTS[el]?.vfx || 'holy';

const _v = new THREE.Vector3();
const ringMatCache = new Map();

export class SkillVFX {
  constructor(scene) {
    this.scene = scene;
    this.particles = new ParticleFX(scene);
    this.lights = new LightPool(scene, QUALITY.impactLights);
    this.shake = new CameraShake();
    this.charges = [];
    this.rings = [];
    this.bolts = new BoltVFX(scene, this.particles);
  }

  // ── projectile bolts (see BoltVFX) ──
  boltStart(element, pos, size, o) { return this.bolts.start(ELEMENT_VFX[element] ?? ELEMENT_VFX.fire, pos, size, o); }
  boltMove(h, pos, vel, dt) { this.bolts.move(h, pos, vel, dt); }
  boltEnd(h) { this.bolts.end(h); }
  boltHit(element, pos, size) { this.bolts.hit(ELEMENT_VFX[element] ?? ELEMENT_VFX.fire, pos, size); }
  /** Magic circle in front of the caster, facing `dir`. */
  castCircle(element, pos, dir, size = 1, dur = 0.42, spin = 1) {
    return this.bolts.circle(ELEMENT_VFX[element] ?? ELEMENT_VFX.fire, pos, dir, size, dur, spin);
  }

  // ── 1. anticipation ──────────────────────────────────────────────
  /** Energy converging on `socket` (an Object3D, e.g. the staff orb) for `duration` seconds. */
  charge(element, socket, duration) {
    if (!socket) return;
    const fx = ELEMENT_VFX[element] ?? ELEMENT_VFX.fire;
    this.charges.push({ fx, socket, t: 0, dur: Math.max(0.05, duration), acc: 0 });
    socket.getWorldPosition(_v);
    this.particles.burst('flash', _v, 1, { color: fx.main, intensity: 2.2, size: [0.5, 0.6], life: [duration + 0.05, duration + 0.08], speed: [0, 0] });
  }

  /** Release flash at the casting socket (start of the execution phase). */
  muzzle(element, pos, power = 1) {
    const fx = ELEMENT_VFX[element] ?? ELEMENT_VFX.fire;
    const p = this.particles;
    p.burst('flash', pos, 1, { color: fx.core, intensity: 3, size: [0.9 * power, 1.1 * power], life: [0.1, 0.14], speed: [0, 0] });
    p.burst('flare', pos, 1, { color: fx.main, intensity: 2.4, size: [1.4 * power, 1.7 * power], life: [0.12, 0.16], speed: [0, 0] });
    p.burst('sparks', pos, Math.round(6 * power), { color: fx.main, intensity: 3, speed: [3, 7], size: [0.05, 0.1], life: [0.12, 0.25], radius: 0.1 });
    if (power >= 1.4) this.lights.flash(pos, fx.light, { intensity: 25 * power, distance: 7, duration: 0.18, y: 0 });
  }

  // ── 2. execution ─────────────────────────────────────────────────
  trail(obj, element, width = 0.5, length = 14) {
    const fx = ELEMENT_VFX[element] ?? ELEMENT_VFX.fire;
    return this.particles.trail(obj, fx.main, { width, length, intensity: 2.6 });
  }

  endTrail(handle) {
    this.particles.endTrail(handle);
  }

  // ── 3. impact ────────────────────────────────────────────────────
  /**
   * pos: world position. scale ~ radius of the hit (0.5 small bolt … 6 meteor).
   * o: { light, shake, kickDir, ring, quiet }
   */
  impact(element, pos, scale = 1, o = {}) {
    const fx = ELEMENT_VFX[element] ?? ELEMENT_VFX.fire;
    const p = this.particles;
    const s = Math.max(0.4, scale);
    const at = _v.set(pos.x, Math.max(0.3, pos.y ?? 0.5), pos.z);

    // hot core flash
    p.burst('flash', at, 1, { color: fx.core, intensity: 3.5, size: [s * 1.6, s * 1.9], life: [0.12, 0.16], speed: [0, 0] });
    p.burst('flash', at, 2, { color: fx.main, intensity: 2.2, size: [s * 1.4, s * 2.2], life: [0.22, 0.32], speed: [0, 0.6], radius: s * 0.2 });

    switch (fx.style) {
      case 'fire':
        p.burst('sparks', at, 10 + s * 8, { color: fx.main, intensity: 3, speed: [4 * s + 3, 9 * s + 5], size: [0.07, 0.15], life: [0.25, 0.55], radius: 0.2 * s });
        p.burst('motes', at, 4 + s * 4, { color: fx.motes, intensity: 2.2, speed: [1, 3 * s], size: [0.12, 0.22], life: [0.6, 1.1], radius: 0.5 * s });
        p.burst('smoke', at, 2 + s * 2, { color: fx.smoke, alpha: 0.7, speed: [0.5, 1.5 * s], size: [s * 0.8, s * 1.3], life: [0.7, 1.2], radius: 0.4 * s });
        break;
      case 'ice':
        p.burst('debris', at, 6 + s * 6, { color: fx.core, intensity: 1, speed: [4 + 3 * s, 8 + 5 * s], size: [0.08, 0.16], life: [0.35, 0.7], radius: 0.2 * s });
        p.burst('sparks', at, 6 + s * 4, { color: fx.main, intensity: 2.5, speed: [3, 6 * s + 3], size: [0.05, 0.1], life: [0.2, 0.4], radius: 0.2 * s });
        p.burst('smoke', at, 2 + s * 2, { color: fx.smoke, alpha: 0.35, speed: [0.3, s], size: [s, s * 1.6], life: [0.6, 1], radius: 0.5 * s });
        break;
      case 'lightning':
        p.burst('zaps', at, 12 + s * 8, { color: fx.main, intensity: 3.5, speed: [8 + 6 * s, 16 + 8 * s], size: [0.05, 0.1], life: [0.08, 0.2], radius: 0.15 * s });
        p.burst('motes', at, 3 + s * 2, { color: fx.motes, intensity: 2.5, speed: [1, 3], size: [0.08, 0.16], life: [0.3, 0.6], radius: 0.4 * s });
        break;
      case 'earth':
        p.burst('debris', at, 8 + s * 6, { color: fx.deep, intensity: 0.8, speed: [4 + 2 * s, 8 + 4 * s], size: [0.1, 0.22], life: [0.5, 0.9], radius: 0.3 * s });
        p.burst('smoke', at, 3 + s * 3, { color: fx.smoke, alpha: 0.65, speed: [0.8, 2 * s], size: [s * 0.9, s * 1.6], life: [0.8, 1.4], radius: 0.5 * s });
        p.burst('sparks', at, 4 + s * 2, { color: fx.main, intensity: 2, speed: [3, 6], size: [0.05, 0.1], life: [0.2, 0.35] });
        break;
      case 'holy':
        p.burst('zaps', at, 8 + s * 6, { color: fx.main, intensity: 3, speed: [5 + 4 * s, 10 + 6 * s], size: [0.06, 0.12], life: [0.15, 0.3], radius: 0.2 * s });
        p.burst('motes', at, 6 + s * 5, { color: fx.motes, intensity: 2.5, speed: [1, 2.5 * s], size: [0.12, 0.24], life: [0.7, 1.3], radius: 0.5 * s });
        break;
      case 'liquid':
        p.burst('debris', at, 10 + s * 7, { color: fx.main, intensity: 1.6, speed: [4 + 2 * s, 8 + 4 * s], size: [0.08, 0.16], life: [0.35, 0.7], radius: 0.2 * s });
        p.burst('smoke', at, 2 + s * 2, { color: fx.smoke, alpha: 0.45, speed: [0.6, 1.6 * s], size: [s * 0.8, s * 1.4], life: [0.5, 0.9], radius: 0.4 * s });
        p.burst('motes', at, 3 + s * 3, { color: fx.motes, intensity: 2, speed: [1, 3 * s], size: [0.1, 0.2], life: [0.4, 0.8], radius: 0.4 * s });
        break;
      case 'gas':
        p.burst('smoke', at, 4 + s * 4, { color: fx.smoke, alpha: 0.6, speed: [1, 2.5 * s], size: [s, s * 1.8], life: [0.7, 1.3], radius: 0.5 * s });
        p.burst('zaps', at, 6 + s * 4, { color: fx.main, intensity: 2.5, speed: [5 + 3 * s, 9 + 5 * s], size: [0.05, 0.1], life: [0.12, 0.25], radius: 0.2 * s });
        p.burst('motes', at, 3 + s * 3, { color: fx.motes, intensity: 2, speed: [1, 3 * s], size: [0.12, 0.22], life: [0.5, 1], radius: 0.5 * s });
        break;
      case 'dark':
        p.burst('smoke', at, 4 + s * 3, { color: fx.smoke, alpha: 0.75, speed: [0.5, 1.8 * s], size: [s * 0.9, s * 1.6], life: [0.6, 1.1], radius: 0.4 * s });
        p.burst('zaps', at, 8 + s * 6, { color: fx.main, intensity: 3, speed: [5 + 4 * s, 10 + 6 * s], size: [0.05, 0.1], life: [0.12, 0.3], radius: 0.25 * s });
        p.burst('gather', at, 6 + s * 4, { color: fx.core, intensity: 2.5, speed: [-4 * s, -2 * s], size: [0.1, 0.2], life: [0.25, 0.4], radius: 1.2 * s });
        break;
      case 'nature':
        p.burst('debris', at, 6 + s * 5, { color: fx.main, intensity: 0.9, speed: [3 + 2 * s, 7 + 3 * s], size: [0.1, 0.2], life: [0.5, 0.9], radius: 0.3 * s });
        p.burst('motes', at, 6 + s * 5, { color: fx.motes, intensity: 2.2, speed: [1, 3 * s], size: [0.12, 0.24], life: [0.8, 1.4], radius: 0.6 * s });
        p.burst('smoke', at, 2 + s * 2, { color: fx.smoke, alpha: 0.5, speed: [0.5, 1.5 * s], size: [s * 0.8, s * 1.3], life: [0.6, 1], radius: 0.4 * s });
        break;
      case 'metal':
        p.burst('sparks', at, 14 + s * 10, { color: 0xffd89a, intensity: 3.2, speed: [6 + 3 * s, 12 + 6 * s], size: [0.05, 0.1], life: [0.2, 0.45], radius: 0.15 * s });
        p.burst('debris', at, 5 + s * 4, { color: fx.main, intensity: 1.3, speed: [4 + 2 * s, 8 + 3 * s], size: [0.08, 0.16], life: [0.4, 0.7], radius: 0.2 * s });
        p.burst('smoke', at, 2 + s, { color: fx.smoke, alpha: 0.4, speed: [0.5, 1.2 * s], size: [s * 0.7, s * 1.2], life: [0.5, 0.9], radius: 0.3 * s });
        break;
      case 'pulse':
        p.burst('zaps', at, 10 + s * 6, { color: fx.main, intensity: 3, speed: [7 + 5 * s, 12 + 7 * s], size: [0.05, 0.1], life: [0.1, 0.22], radius: 0.1 * s });
        p.burst('motes', at, 4 + s * 3, { color: fx.motes, intensity: 2.4, speed: [1, 3 * s], size: [0.1, 0.2], life: [0.4, 0.8], radius: 0.4 * s });
        if (o.ring !== false) this.ring(at, fx.core, s * 0.2, s * 1.6, 0.28);
        break;
      default: break;
    }

    if (o.light !== false) this.lights.flash(at, fx.light, { intensity: 30 + 22 * s, distance: 4 + s * 3, duration: 0.25 + s * 0.06, y: 0.8 });
    if (o.ring !== false && s >= 1) this.ring(at, fx.main, s * 0.3, s * 1.15, 0.35 + s * 0.04);
    if (o.kickDir) this.shake.kick(o.kickDir, Math.min(1, 0.08 * s));
  }

  /** Soul release on enemy death: motes rising, tinted by the arena theme. */
  soul(pos, color, big = false) {
    const p = this.particles;
    _v.set(pos.x, (pos.y ?? 0) + 1, pos.z);
    p.burst('motes', _v, big ? 40 : 8, { color, intensity: 2.2, speed: [1, big ? 6 : 3], size: [0.12, 0.25], life: [0.8, 1.6], radius: big ? 1.5 : 0.5 });
    p.burst('smoke', _v, big ? 10 : 3, { color: 0x1a1420, alpha: 0.6, speed: [0.5, 1.5], size: [0.8, 1.4], life: [0.6, 1.1], radius: 0.4 });
  }

  /** Flat shock ring, eased with GSAP (expo out, fading in power2). Material pooled per colour. */
  ring(pos, color, r0, r1, duration = 0.4, y = 0.12) {
    let mat = ringMatCache.get(color);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(2.2), map: ringTexture(), transparent: true,
        depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      });
      mat.userData.shared = true;
      ringMatCache.set(color, mat);
    }
    const mesh = new THREE.Mesh(G('plane', 2, 2), mat.clone());
    mesh.material.userData.shared = false;
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(pos.x, y, pos.z);
    mesh.scale.setScalar(r0);
    this.scene.add(mesh);
    this.rings.push(mesh);
    const state = { r: r0, a: 1 };
    gsap.to(state, {
      r: r1, a: 0, duration,
      ease: 'expo.out',
      onUpdate: () => { mesh.scale.setScalar(state.r); mesh.material.opacity = state.a; },
      onComplete: () => this.removeRing(mesh),
    });
  }

  removeRing(mesh) {
    const i = this.rings.indexOf(mesh);
    if (i < 0) return;
    this.rings.splice(i, 1);
    this.scene.remove(mesh);
    mesh.material.dispose();
  }

  update(dt, gameTime) {
    for (let i = this.charges.length - 1; i >= 0; i--) {
      const c = this.charges[i];
      c.t += dt;
      c.acc += dt;
      if (c.acc >= 0.016) {
        c.acc = 0;
        c.socket.getWorldPosition(_v);
        this.particles.burst('gather', _v, 3, { color: c.fx.main, intensity: 2.8, speed: [-5, -3.5], size: [0.08, 0.16], life: [0.16, 0.22], radius: 0.8 });
      }
      if (c.t >= c.dur || !c.socket.parent) this.charges.splice(i, 1);
    }
    this.bolts.update(dt);
    this.particles.update(dt);

  }

  dispose() {
    for (const m of [...this.rings]) this.removeRing(m);
    this.bolts.dispose();
    this.particles.dispose();
    this.lights.dispose();
    this.charges = [];
  }
}
