import * as THREE from 'three';
import { G, disposeObj } from '../fx';
import { waterArcMaterial, waterFlowMaterial } from '../../shaders/WaterMaterials';
import { emit } from '../fire/fireFx';

/*
 * Shared building blocks for the Water grimoire and the Water Union (Tidal Valkyrie):
 * splashes, water crescents, moving waves, airborne launches, hazard washing.
 * Generic timeline helpers (sequence / during / cine / within / inCone / segDist) live in
 * game/fire/fireFx.js and are reused as-is.
 */

export const WATER = 0x2a9dff;
export const AQUA = 0x6ae0ff;
export const FOAM = 0xe8fbff;
export const DEEP = 0x0a3a8a;
export const ABYSS = 0x05122e;
const _v = new THREE.Vector3();

/** Layered splash: flash, spray column, droplets, mist, rings, light. */
export function splash(g, pos, scale = 1, { rings = true, light = true, mist = true, color = WATER } = {}) {
  const pt = g.vfx.particles;
  const at = _v.set(pos.x, Math.max(0.5, pos.y ?? 0.6), pos.z);
  pt.burst('flare', at, 1, { color: AQUA, intensity: 2.4, size: [2.4 * scale, 3 * scale], life: [0.12, 0.18], speed: [0, 0] });
  pt.burst('stream', at, Math.round(24 * scale), { color, intensity: 2.4, speed: [3 * scale, 8 * scale], size: [0.35 * scale, 0.7 * scale], life: [0.35, 0.7], radius: 0.5 * scale });
  pt.burst('sparks', at, Math.round(20 * scale), { color: FOAM, intensity: 2.6, speed: [5, 11 * Math.sqrt(scale)], size: [0.06, 0.12], life: [0.3, 0.6], radius: 0.3 });
  if (mist) pt.burst('smoke', _v.set(pos.x, 0.8, pos.z), Math.round(5 * scale), { color: 0xa8d8ff, intensity: 0.7, speed: [1, 2.5], size: [1.2 * scale, 2 * scale], life: [0.6, 1.1], radius: 0.8 * scale });
  if (rings) {
    g.vfx.ring(pos, FOAM, 0.3, 2.2 * scale, 0.4);
    g.vfx.ring(pos, WATER, 0.4, 3.2 * scale, 0.6, 0.16);
  }
  if (light) g.vfx.lights.flash(pos, AQUA, { intensity: 30 * scale, distance: 6 + 4 * scale, duration: 0.3, y: 1.4 });
}

/** A water crescent (slash / whip / wave front). Visual only; the caller deals damage. */
export function tideArc(g, center, dir, radius, half, { life = 0.36, y = 1, sweep = 0.9, color = WATER, foam = FOAM, tilt = 0, flip = false, spray = true } = {}) {
  const mat = waterArcMaterial({ color, foam, half, inner: 0.45 });
  const mesh = new THREE.Mesh(G('ring', 0.45, 1, 64, 4, -Math.PI / 2 - half, half * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  const grp = new THREE.Group();
  grp.add(mesh);
  grp.position.set(center.x, y, center.z);
  const yaw = Math.atan2(dir.x, dir.z);
  grp.rotation.set(0, yaw, 0);
  grp.rotateZ(tilt);
  g.scene.add(grp);
  let t = 0;
  g.abilities.add({
    update(dt) {
      t += dt;
      const k = Math.min(1, t / life);
      const e = 1 - Math.pow(1 - k, 3);
      const r = radius * (0.35 + 0.65 * e);
      mesh.scale.set(r, r, 1);
      mesh.rotation.z = (flip ? -1 : 1) * (1 - Math.min(1, k / 0.5)) * half * sweep;
      mat.userData.u.uOpacity.value = Math.min(1, t / 0.05) * (1 - k * k);
      if (spray) {
        for (let i = 0; i < 3; i++) {
          const a = yaw + (Math.random() * 2 - 1) * half;
          const rr = r * (0.85 + Math.random() * 0.15);
          emit(g, 'stream', center.x + Math.sin(a) * rr, y + Math.random() * 0.3, center.z + Math.cos(a) * rr, Math.random() < 0.4 ? FOAM : color, 2.2, 0.35, 0.35, 1.6, 0.1);
        }
      }
      return k < 1;
    },
    dispose() { g.scene.remove(grp); mat.dispose(); },
  });
  g.vfx.particles.burst('sparks', _v.set(center.x, y, center.z).addScaledVector(dir, radius * 0.6), 12, { color: FOAM, intensity: 2.6, speed: [5, 10], size: [0.06, 0.1], life: [0.2, 0.4], radius: radius * 0.3 });
}

/**
 * Throw a (non-boss) enemy into the air: stunned while airborne, a parabola on e.yOff.
 * Bosses only stagger briefly.
 */
export function launch(g, e, height = 3, dur = 1) {
  if (!e.alive) return;
  if (e.isBoss) { e.stunT = Math.max(e.stunT, 0.3); return; }
  e.stunT = Math.max(e.stunT, dur + 0.15);
  if (e.airT > 0) { e.airDur = Math.max(e.airDur, dur); return; }
  e.airT = 0; e.airDur = dur; e.airH = height;
  let t = 0;
  g.abilities.add({
    update(dt) {
      t += dt;
      if (!e.alive) return false;
      const k = Math.min(1, t / e.airDur);
      e.yOff = Math.sin(k * Math.PI) * e.airH;
      e.airT = t;
      if (k >= 1) {
        e.yOff = 0; e.airT = 0;
        g.vfx.particles.burst('stream', _v.set(e.pos.x, 0.3, e.pos.z), 6, { color: WATER, intensity: 2, speed: [2, 4], size: [0.25, 0.45], life: [0.25, 0.4], radius: 0.4 });
        return false;
      }
      return true;
    },
    dispose() { if (e.alive) { e.yOff = 0; e.airT = 0; } },
  });
}

/** Wash away enemy ground hazards (telegraphs, lingering pools) where `test(h)` is true. */
export function washHazards(g, test) {
  let n = 0;
  for (let i = g.hazards.length - 1; i >= 0; i--) {
    const h = g.hazards[i];
    if (!test(h)) continue;
    g.scene.remove(h.mesh);
    if (h.proj) g.scene.remove(h.proj);
    disposeObj(h.mesh);
    g.hazards.splice(i, 1);
    splash(g, h.pos, 0.6, { rings: false, light: false });
    n++;
  }
  return n;
}

/** Pull an enemy toward a point (bosses barely budge). */
export function pullTo(e, x, z, strength) {
  const dx = x - e.pos.x, dz = z - e.pos.z;
  const d = Math.hypot(dx, dz) || 1;
  e.kb.apply(_v.set(dx / d, 0, dz / d), strength * (e.isBoss ? 0.1 : 1));
}

/** Flowing-water mesh helper (caller owns disposal through `disposeWater`). */
export function waterMesh(geo, opts) {
  const mat = waterFlowMaterial(opts);
  const m = new THREE.Mesh(geo, mat);
  m.renderOrder = 2;
  return m;
}

export function disposeWater(...meshes) {
  for (const m of meshes) {
    m.parent?.remove(m);
    m.traverse?.((o) => { if (o.material && !o.material.userData.shared) o.material.dispose(); });
  }
}

/** Rising droplet / mote spray around a point (cheap, call per frame). */
export function droplets(g, x, y, z, r, n = 2, color = WATER) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, rr = r * Math.sqrt(Math.random());
    emit(g, 'stream', x + Math.cos(a) * rr, y, z + Math.sin(a) * rr, Math.random() < 0.3 ? FOAM : color, 2.1, 0.3, 0.45, 1.8, 0.05);
  }
}
