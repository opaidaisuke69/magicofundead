import * as THREE from 'three';
import { G, makeGlow } from '../fx';
import { flameArcMaterial, burningBodyMaterial } from '../../shaders/FireMaterials';
import { energyDiscMaterial } from '../../shaders/EnergyMaterials';

/*
 * Shared building blocks for the Fire grimoire and the Fire Union:
 * timelines, flame crescents, ember trails, lava rock, fire bursts.
 * Everything here runs inside g.abilities (paused / slowed with the world).
 */

export const UP = new THREE.Vector3(0, 1, 0);
export const FIRE = 0xff6a1a;
export const HOT = 0xffd27a;
export const WHITE = 0xfff4e0;
export const DEEP = 0xff3a08;
const _v = new THREE.Vector3();
const _c = new THREE.Color();

/** Runs callbacks at game-time offsets: sequence(g, [[0.2, fn], [0.5, fn]]). */
export function sequence(g, steps) {
  const list = [...steps].sort((a, b) => a[0] - b[0]);
  let t = 0, i = 0;
  g.abilities.add({
    update(dt) {
      t += dt;
      while (i < list.length && list[i][0] <= t) list[i++][1]();
      return i < list.length;
    },
    dispose() {},
  });
}

/** Run fn(t, k, dt) every frame for `dur` seconds (k = 0..1). */
export function during(g, dur, fn, end) {
  let t = 0;
  g.abilities.add({
    update(dt) {
      t += dt;
      fn(t, Math.min(1, t / dur), dt);
      if (t >= dur) { end?.(); return false; }
      return true;
    },
    dispose() {},
  });
}

/** Slow-mo + zoom punch that always restores the camera zoom. */
export function cine(g, sec, scale, zoom) {
  g.cinematic(sec, scale, zoom);
  sequence(g, [[sec * scale + 0.05, () => { g.camZoomTarget = 1; }]]);
}

export const emit = (g, style, x, y, z, hex, k, size, life, speed, radius = 0.1) => {
  _c.setHex(hex);
  g.vfx.particles.emit(style, x, y, z, _c, k, size, life, speed, radius);
};

/** Big layered fire explosion (flash, flare, fire, sparks, smoke, rings, light). */
export function fireBurst(g, pos, scale = 1, { smoke = true, rings = true, light = true, hot = HOT } = {}) {
  const pt = g.vfx.particles;
  const at = _v.set(pos.x, Math.max(0.6, pos.y ?? 0.8), pos.z);
  g.vfx.impact('fire', at, scale, { ring: false, light: false });
  pt.burst('flare', at, 1, { color: hot, intensity: 3.2, size: [3 * scale, 3.6 * scale], life: [0.16, 0.22], speed: [0, 0] });
  pt.burst('stream', at, Math.round(26 * scale), { color: FIRE, intensity: 2.8, speed: [2 * scale, 6 * scale], size: [0.5 * scale, 0.9 * scale], life: [0.35, 0.7], radius: 0.6 * scale });
  pt.burst('sparks', at, Math.round(18 * scale), { color: hot, intensity: 3.4, speed: [6, 12 * Math.sqrt(scale)], size: [0.06, 0.12], life: [0.3, 0.6], radius: 0.3 });
  if (smoke) pt.burst('smoke', _v.set(pos.x, 1, pos.z), Math.round(6 * scale), { color: 0x2a1c16, intensity: 1, speed: [1, 2.5], size: [1.2 * scale, 2 * scale], life: [0.8, 1.4], radius: 0.8 * scale });
  if (rings) {
    g.vfx.ring(pos, hot, 0.3, 2.4 * scale, 0.4);
    g.vfx.ring(pos, FIRE, 0.4, 3.4 * scale, 0.6, 0.18);
  }
  if (light) g.vfx.lights.flash(pos, FIRE, { intensity: 40 * scale, distance: 6 + 4 * scale, duration: 0.35, y: 1.5 });
}

/**
 * Flame crescent: a flaming arc band that sweeps across the cone and expands outward.
 * Visual only; damage is dealt by the caller.
 */
export function crescent(g, center, dir, radius, half, { life = 0.38, y = 1, sweep = 0.9, color = FIRE, core = WHITE, tilt = 0, flip = false } = {}) {
  const mat = flameArcMaterial({ color, core, half, inner: 0.5 });
  const mesh = new THREE.Mesh(G('ring', 0.5, 1, 64, 4, -Math.PI / 2 - half, half * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  const grp = new THREE.Group();
  grp.add(mesh);
  grp.position.set(center.x, y, center.z);
  const yaw = Math.atan2(dir.x, dir.z);
  grp.rotation.set(0, yaw, 0);
  grp.rotateZ(tilt);
  g.scene.add(grp);
  let t = 0;
  const pt = g.vfx.particles;
  g.abilities.add({
    update(dt) {
      t += dt;
      const k = Math.min(1, t / life);
      const e = 1 - Math.pow(1 - k, 3);
      const r = radius * (0.35 + 0.65 * e);
      mesh.scale.set(r, r, 1);
      // the band wipes from one side to the other while it grows
      mesh.rotation.z = (flip ? -1 : 1) * (1 - Math.min(1, k / 0.5)) * half * sweep;
      mat.userData.u.uOpacity.value = Math.min(1, t / 0.05) * (1 - k * k);
      // flame licks off the leading edge
      for (let i = 0; i < 3; i++) {
        const a = yaw + (Math.random() * 2 - 1) * half;
        const rr = r * (0.85 + Math.random() * 0.15);
        emit(g, 'stream', center.x + Math.sin(a) * rr, y + Math.random() * 0.4, center.z + Math.cos(a) * rr, Math.random() < 0.4 ? HOT : color, 2.6, 0.5, 0.3, 1.5, 0.1);
      }
      if (k >= 1) return false;
      return true;
    },
    dispose() { g.scene.remove(grp); mat.dispose(); },
  });
  pt.burst('sparks', _v.set(center.x, y, center.z).addScaledVector(dir, radius * 0.6), 14, { color: HOT, intensity: 3, speed: [6, 12], size: [0.06, 0.1], life: [0.2, 0.4], radius: radius * 0.3 });
}

/** True when enemy `e` is inside the cone (center, dir, radius, half-angle). */
export function inCone(e, center, dir, radius, half) {
  const dx = e.pos.x - center.x, dz = e.pos.z - center.z;
  const d = Math.hypot(dx, dz);
  if (d > radius + e.radius) return false;
  if (d < e.radius + 0.6) return true;
  const cos = (dx * dir.x + dz * dir.z) / d;
  return Math.acos(Math.max(-1, Math.min(1, cos))) <= half + Math.atan2(e.radius, d);
}

export const alive = (g) => g.enemies.filter((e) => e.alive && e.spawnT <= 0);

export function within(g, center, r) {
  return g.enemies.filter((e) => e.alive && e.spawnT <= 0 && Math.hypot(e.pos.x - center.x, e.pos.z - center.z) < r + e.radius);
}

/** Distance from a point to the segment o + dir * [0, len] on the ground plane. */
export function segDist(p, o, dir, len) {
  const dx = p.x - o.x, dz = p.z - o.z;
  const along = Math.max(0, Math.min(len, dx * dir.x + dz * dir.z));
  return Math.hypot(o.x + dir.x * along - p.x, o.z + dir.z * along - p.z);
}

/**
 * Burning ground trail: a list of ember patches that damage enemies standing in them.
 * add(pos) drops a patch; the trail lives until its last patch burns out.
 */
export class EmberTrail {
  constructor(g, { dps, life = 4, radius = 1.3, scorch = 0, base = {} }) {
    this.g = g; this.dps = dps; this.life = life; this.radius = radius; this.scorch = scorch; this.base = base;
    this.patches = [];
    this.tick = 0;
    this.mat = energyDiscMaterial({ color: DEEP, edge: FIRE, intensity: 1.1, edgeIntensity: 1.8, spin: 0.3, speed: 1.2, opacity: 0.85 });
    g.abilities.add(this);
  }

  add(pos) {
    const m = new THREE.Mesh(G('circle', 1, 20), this.mat);
    m.rotation.x = -Math.PI / 2;
    m.position.set(pos.x, 0.05 + Math.random() * 0.01, pos.z);
    m.scale.setScalar(this.radius);
    this.g.scene.add(m);
    this.patches.push({ m, t: 0, x: pos.x, z: pos.z });
  }

  update(dt) {
    const g = this.g;
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const p = this.patches[i];
      p.t += dt;
      const k = p.t / this.life;
      p.m.scale.setScalar(this.radius * (k > 0.8 ? (1 - k) / 0.2 : 1));
      if (Math.random() < dt * 6) emit(g, 'stream', p.x + (Math.random() - 0.5) * this.radius, 0.15, p.z + (Math.random() - 0.5) * this.radius, Math.random() < 0.3 ? HOT : FIRE, 2.4, 0.55, 0.5, 1.6, 0.1);
      if (k >= 1) { g.scene.remove(p.m); this.patches.splice(i, 1); }
    }
    this.tick -= dt;
    if (this.tick <= 0 && this.patches.length) {
      this.tick = 0.25;
      const hit = new Set();
      for (const p of this.patches) {
        for (const e of g.enemies) {
          if (!e.alive || e.spawnT > 0 || hit.has(e)) continue;
          if (Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < this.radius + e.radius) hit.add(e);
        }
      }
      for (const e of hit) g.damageEnemy(e, this.dps * 0.25, { ...this.base, dot: true, scorch: this.scorch && Math.random() < 0.35 ? 1 : 0 });
    }
    return this.patches.length > 0;
  }

  dispose() { for (const p of this.patches) this.g.scene.remove(p.m); this.patches = []; this.mat.dispose(); }
}

/** Dark volcanic rock with flowing lava veins (the burning-body shader, fully burnt). */
export function lavaRockMaterial() {
  const m = burningBodyMaterial(new THREE.MeshStandardMaterial({ color: 0x3a2a24, roughness: 0.95 }), { level: 1 });
  const u = m.userData.u;
  u.uBurn.value = 1;
  u.uFeet.value = 0;
  u.uHead.value = 100; // fire front far above: burnt everywhere
  u.uRimCol.value.multiplyScalar(0.35); // rock: dark faces, light only in the cracks
  u.uLava.value.multiplyScalar(1.4);
  u.uSharp.value = 45; // thin cracks
  return m;
}

/** Keeps a lava-rock material's view matrix current (call once per frame). */
export function syncLava(g, mat) { mat.userData.u.uInvView.value.copy(g.camera.matrixWorld); }

/** A pulsing glow sprite that the caller positions; returns { sprite, dispose }. */
export function glow(g, color, size, opacity = 1) {
  const s = makeGlow(color, size, opacity);
  g.scene.add(s);
  return s;
}
