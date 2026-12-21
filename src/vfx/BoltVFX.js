import * as THREE from 'three';
import { glowTexture } from '../game/fx';
import { sigilTexture } from '../game/GrimoireBook';
import { flareTexture } from './textures';
import { QUALITY, pcount } from './Quality';

/*
 * Grimoire bolt visuals (execution + impact of projectile spells).
 *
 *   head  : element body (from the caller) + a soft HDR halo + a spinning lens-flare star
 *   tail  : a comet stream of soft orbs laid down along the flight path (distance-spaced,
 *           so it stays continuous at any speed / frame rate). Basic attacks add two helix
 *           wisps that braid around the flight line.
 *   cast  : a magic circle that blooms in front of the grimoire, tilted toward the camera
 *   hit   : lens flare + shock ring + spark spray
 *
 * Everything is pooled: sprites/materials are created once per level, tails and hits are
 * GPU-batched particles. No ribbons, so no tapered "triangle" trails.
 */
const BOLT_POOL = QUALITY.mobile ? 24 : 48;
const CIRCLE_POOL = 8;
const SPACING = QUALITY.mobile ? 0.2 : 0.1;
const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _r = new THREE.Vector3();
const _p = new THREE.Vector3();
const _main = new THREE.Color();
const _core = new THREE.Color();

const easeOutBack = (x) => 1 + 2.4 * (x - 1) ** 3 + 1.4 * (x - 1) ** 2;

export class BoltVFX {
  constructor(scene, particles) {
    this.scene = scene;
    this.particles = particles;
    this.bolts = [];
    this.circles = [];
    this.live = [];
    for (let i = 0; i < BOLT_POOL; i++) {
      const root = new THREE.Group();
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      const flare = new THREE.Sprite(new THREE.SpriteMaterial({ map: flareTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      root.add(halo, flare);
      root.visible = false;
      scene.add(root);
      this.bolts.push({
        root, halo, flare, busy: false,
        main: new THREE.Color(), core: new THREE.Color(), deep: new THREE.Color(), wisp: new THREE.Color(),
        last: new THREE.Vector3(), acc: 0, dist: 0, t: 0, size: 0.4, basic: false, heavy: false,
      });
    }
    for (let i = 0; i < CIRCLE_POOL; i++) {
      const mesh = new THREE.Mesh(
        new THREE.PlaneGeometry(1, 1),
        new THREE.MeshBasicMaterial({ map: sigilTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
      );
      mesh.visible = false;
      scene.add(mesh);
      this.circles.push({ mesh, busy: false, t: 0, dur: 0.4, size: 1, spin: 1, base: new THREE.Quaternion(), angle: 0 });
    }
  }

  /** fx: an ELEMENT_VFX palette. Returns a handle (or null if the pool is exhausted). */
  start(fx, pos, size, { basic = false, heavy = false } = {}) {
    const b = this.bolts.find((x) => !x.busy);
    if (!b) return null;
    b.busy = true;
    b.basic = basic; b.heavy = heavy;
    b.size = size;
    b.t = 0; b.acc = 0; b.dist = Math.random() * 10;
    b.main.set(fx.main); b.core.set(fx.core); b.deep.set(fx.deep);
    b.wisp.copy(b.main).lerp(b.core, 0.45);
    b.halo.material.color.copy(b.main).multiplyScalar(1.7);
    b.halo.material.opacity = 0.85;
    b.flare.material.color.copy(b.main).lerp(b.core, 0.35).multiplyScalar(2.6);
    b.flare.material.rotation = Math.random() * Math.PI;
    b.root.position.copy(pos);
    b.last.copy(pos);
    b.root.visible = true;
    this.live.push(b);
    return b;
  }

  /** Per frame: follow the projectile and lay the comet tail down behind it. */
  move(b, pos, vel, dt) {
    if (!b) return;
    b.t += dt;
    b.root.position.copy(pos);
    const s = b.size;
    const pulse = 1 + Math.sin(b.t * 30) * 0.08;
    b.halo.scale.setScalar(s * (b.heavy ? 6.5 : 5) * pulse);
    const fs = s * (b.heavy ? 6 : 4.2) * (1 + Math.sin(b.t * 17) * 0.12);
    b.flare.scale.set(fs, fs, 1);
    b.flare.material.rotation += dt * 5;

    _v.subVectors(pos, b.last);
    const seg = _v.length();
    if (seg < 1e-5) return;
    _v.divideScalar(seg);
    _r.crossVectors(_v, UP);
    if (_r.lengthSq() < 1e-6) _r.set(1, 0, 0); else _r.normalize();
    const p = this.particles;
    const spacing = SPACING * Math.max(0.6, s / 0.4);
    // b.acc = distance travelled since the last puff; puffs land every `spacing` units
    let along = spacing - b.acc;
    for (; along <= seg; along += spacing) {
      _p.copy(b.last).addScaledVector(_v, along);
      const traveled = b.dist + along;
      // core stream: hot inner orb + a wider, darker outer haze
      p.emit('stream', _p.x, _p.y, _p.z, b.main, 1.9, s * 1.9, 0.24, 0.5, s * 0.15);
      p.emit('stream', _p.x, _p.y, _p.z, b.deep, 0.8, s * 3.1, 0.4, 0.9, s * 0.4);
      if (b.basic || b.heavy) {
        // two braided helix wisps
        const a = traveled * (b.heavy ? 2.2 : 3.2);
        const r = s * (b.heavy ? 1.5 : 1.15);
        for (let k = 0; k < 2; k++) {
          const ang = a + k * Math.PI;
          const ox = (_r.x * Math.cos(ang)) * r, oy = Math.sin(ang) * r, oz = (_r.z * Math.cos(ang)) * r;
          p.emit('stream', _p.x + ox, _p.y + oy, _p.z + oz, b.wisp, 2, s * 0.9, 0.34, 0);
        }
      }
    }
    b.acc = seg - (along - spacing);
    b.dist += seg;
    // glitter shed by the head
    if (Math.random() < dt * (b.heavy ? 50 : 20)) {
      p.emit('motes', pos.x, pos.y, pos.z, b.core, 2.5, s * 0.35, 0.5, 2.2, s * 0.6);
    }
    b.last.copy(pos);
  }

  /** The projectile is gone: release the head (its tail keeps fading on its own). */
  end(b) {
    if (!b || !b.busy) return;
    b.busy = false;
    b.root.visible = false;
    const i = this.live.indexOf(b);
    if (i >= 0) this.live.splice(i, 1);
  }

  /** Impact accent layered over the element's own impact burst. */
  hit(fx, pos, size) {
    const p = this.particles;
    const s = Math.max(0.35, size);
    p.burst('flare', pos, 1, { color: fx.main, intensity: 3, size: [s * 5, s * 6], life: [0.16, 0.2], speed: [0, 0] });
    p.burst('shock', pos, 1, { color: fx.main, intensity: 2.2, size: [s * 6, s * 7], life: [0.26, 0.3], speed: [0, 0] });
    p.burst('flash', pos, 1, { color: fx.core, intensity: 2.5, size: [s * 2.5, s * 3], life: [0.08, 0.1], speed: [0, 0] });
    p.burst('sparks', pos, pcount(Math.round(10 + s * 10)), { color: fx.main, intensity: 3, speed: [4, 9], size: [0.05, 0.1], life: [0.18, 0.35], radius: s * 0.3 });
  }

  /**
   * Magic circle blooming in front of the grimoire, facing the aim direction but tipped up
   * toward the camera so it reads from the top-down view in every direction.
   */
  circle(fx, pos, dir, size = 1, dur = 0.42, spin = 1) {
    const c = this.circles.find((x) => !x.busy) ?? this.circles[0];
    c.busy = true;
    c.t = 0; c.dur = dur; c.size = size; c.spin = spin; c.angle = Math.random() * Math.PI;
    c.mesh.material.color.copy(_main.set(fx.main)).lerp(_core.set(fx.core), 0.2).multiplyScalar(2.4);
    c.mesh.position.copy(pos);
    _v.set(dir.x * 0.72, 0.7, dir.z * 0.72).normalize();
    c.mesh.lookAt(_p.copy(pos).add(_v));
    c.base.copy(c.mesh.quaternion);
    c.mesh.visible = true;
    this.particles.burst('flare', pos, 1, { color: fx.main, intensity: 2.2, size: [size * 1.1, size * 1.3], life: [0.12, 0.16], speed: [0, 0] });
    return c;
  }

  update(dt) {
    for (const c of this.circles) {
      if (!c.busy) continue;
      c.t += dt;
      const k = c.t / c.dur;
      if (k >= 1) { c.busy = false; c.mesh.visible = false; continue; }
      const grow = easeOutBack(Math.min(1, c.t / 0.11));
      c.mesh.scale.setScalar(c.size * grow * (1 + k * 0.25));
      c.angle += dt * 7 * c.spin * (1 - k * 0.7);
      c.mesh.quaternion.copy(c.base);
      c.mesh.rotateZ(c.angle);
      c.mesh.material.opacity = k < 0.5 ? 1 : 1 - (k - 0.5) / 0.5;
    }
  }

  dispose() {
    for (const b of this.bolts) {
      this.scene.remove(b.root);
      b.halo.material.dispose();
      b.flare.material.dispose();
    }
    for (const c of this.circles) {
      this.scene.remove(c.mesh);
      c.mesh.geometry.dispose();
      c.mesh.material.dispose();
    }
    this.live.length = 0;
  }
}

