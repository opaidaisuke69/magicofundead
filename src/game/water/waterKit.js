import * as THREE from 'three';
import { G, makeGlow, pillarFx, boltFx } from '../fx';
import { energyDiscMaterial } from '../../shaders/EnergyMaterials';
import { UP, sequence, during, cine, emit, inCone, within, segDist } from '../fire/fireFx';
import { WATER, AQUA, FOAM, DEEP, ABYSS, splash, tideArc, launch, washHazards, pullTo, waterMesh, disposeWater, droplets } from './waterFx';

/*
 * WATER GRIMOIRE — code-driven spells (ids from grimoireData.js, called as f(g, dmg, base, { rank, s, mods })).
 *   Novice        Ripple Dart (plain projectile), Dewdrop Veil, Splash Step
 *   Adept         Riptide Lash, Tidal Surge, Brine Prison
 *   Master        Maelstrom Spire, Abyssal Lance, Monsoon Aegis
 *   Transcendent  Leviathan's Awakening, Hadal Domain, Primordial Deluge
 * Engine hooks used: p.aegis (absorb), g.hazards (washed away), g.eprojectiles (deflected),
 * g.flood (Primordial Deluge: flooded terrain buffs every later water spell, see playerStats).
 */

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const dirTo = (c, e) => _w.set(e.pos.x - c.x, 0, e.pos.z - c.z).normalize().clone();

// ═════════════════════ 2. DEWDROP VEIL ═════════════════════
class DewdropVeil {
  constructor(g, dmg, base, s) {
    this.g = g; this.t = 0; this.dur = s.duration || 7;
    const p = g.player;
    this.pool = this.max = Math.round(p.maxHp * 0.22 + dmg);
    this.film = waterMesh(G('sphere', 1, 32, 20), { color: AQUA, foam: FOAM, intensity: 0.55, foamIntensity: 0.9, opacity: 0.5, speed: 0.25, tile: [3, 2], fresnel: 2.4 });
    g.scene.add(this.film);
    this.ripple = 0;
    // cleanse: slows, and any fire pooled around the caster is put out
    p.slowT = 0;
    const put = washHazards(g, (h) => h.effect === 'fire' && Math.hypot(h.pos.x - p.pos.x, h.pos.z - p.pos.z) < 5 + h.radius);
    if (put) g.floatText(_v.set(p.pos.x, 3, p.pos.z), 'EXTINGUISHED', '#9ae8ff', 14);
    if (p.aegis?.owner && p.aegis.owner !== this) p.aegis.owner.end?.(true);
    p.aegis = { owner: this, absorb: (d) => this.absorb(d) };
    splash(g, p.pos, 0.8, { light: true });
    g.sfx('water_shield');
  }

  absorb(d) {
    const a = Math.min(d, this.pool);
    this.pool -= a;
    this.ripple = 1;
    const p = this.g.player;
    this.g.floatText(_v.set(p.pos.x, 2.8, p.pos.z), `💧${Math.round(a)}`, '#9ae8ff', 13);
    if (this.pool <= 0) this.end();
    return d - a;
  }

  end(quiet) {
    if (this.done) return;
    this.done = true;
    const g = this.g, p = g.player;
    if (p.aegis?.owner === this) p.aegis = null;
    if (!quiet) splash(g, _v.set(p.pos.x, 1.2, p.pos.z), 0.9, { light: false });
  }

  update(dt) {
    if (this.done) return false;
    const g = this.g, p = g.player;
    this.t += dt;
    if (this.t >= this.dur) { this.end(); return false; }
    this.ripple = Math.max(0, this.ripple - dt * 4);
    const pop = Math.min(1, this.t / 0.2);
    const k = 1.25 * (0.6 + 0.4 * pop) * (1 + Math.sin(this.t * 6) * 0.02 + this.ripple * 0.12);
    this.film.scale.set(k, k * 1.15, k);
    this.film.position.set(p.pos.x, 1.1 + p.lift + (p.hover || 0), p.pos.z);
    this.film.material.userData.u.uOpacity.value = (0.35 + 0.25 * (this.pool / this.max) + this.ripple * 0.5) * (this.t > this.dur - 0.5 ? (this.dur - this.t) / 0.5 : 1);
    if (Math.random() < 0.5) droplets(g, p.pos.x, 0.3 + Math.random() * 2, p.pos.z, 1.3, 1, AQUA);
    return true;
  }

  dispose() { this.end(true); disposeWater(this.film); }
}

// ═════════════════════ 3. SPLASH STEP ═════════════════════
/** Slippery foam patches: slow (and lightly chill) whoever crosses them. */
class FoamTrail {
  constructor(g, { dps, life, radius, base }) {
    this.g = g; this.dps = dps; this.life = life; this.radius = radius; this.base = base;
    this.patches = []; this.tick = 0;
  }
  add(pos) {
    const m = waterMesh(G('circle', 1, 24), { color: AQUA, foam: FOAM, intensity: 0.6, foamIntensity: 1.2, opacity: 0.6, speed: 0.15, tile: [2, 2], fresnel: 0 });
    m.rotation.x = -Math.PI / 2;
    m.position.set(pos.x, 0.05, pos.z);
    m.scale.setScalar(this.radius);
    this.g.scene.add(m);
    this.patches.push({ m, t: 0, x: pos.x, z: pos.z });
    if (this.patches.length === 1) this.g.abilities.add(this);
  }
  update(dt) {
    const g = this.g;
    this.tick -= dt;
    const doTick = this.tick <= 0;
    if (doTick) this.tick = 0.25;
    for (let i = this.patches.length - 1; i >= 0; i--) {
      const pt = this.patches[i];
      pt.t += dt;
      const k = pt.t / this.life;
      pt.m.material.userData.u.uOpacity.value = 0.6 * Math.min(1, pt.t / 0.1) * (1 - k * k);
      if (Math.random() < 0.1) emit(g, 'stream', pt.x + (Math.random() - 0.5) * this.radius, 0.15, pt.z + (Math.random() - 0.5) * this.radius, FOAM, 1.6, 0.25, 0.4, 0.8, 0.05);
      if (k >= 1) { disposeWater(pt.m); this.patches.splice(i, 1); }
    }
    if (doTick) {
      for (const e of g.enemies) {
        if (!e.alive || e.spawnT > 0) continue;
        if (this.patches.some((pt) => Math.hypot(e.pos.x - pt.x, e.pos.z - pt.z) < this.radius + e.radius * 0.5)) {
          g.damageEnemy(e, this.dps * 0.25, { ...this.base, slow: 0.55, dot: true });
        }
      }
    }
    return this.patches.length > 0;
  }
  dispose() { for (const pt of this.patches) disposeWater(pt.m); this.patches = []; }
}

function splashStep(g, dmg, base) {
  const p = g.player;
  const dir = g.aimDir.clone().setY(0).normalize();
  const from = p.pos.clone();
  const D = 8.5, T = 0.26;
  p.slowT = 0; p.staggerT = 0;
  p.lockT = T + 0.03;
  p.iframes = Math.max(p.iframes, T + 0.18);
  p.ch.animator.play('dodgeF', { restart: true, duration: T + 0.2 });
  p.ch.rig.pop(-0.3);
  g.sfx('water_dash');
  splash(g, from, 0.8, { light: true });
  const trail = new FoamTrail(g, { dps: dmg * 0.25, life: 3.5, radius: 1.5, base });
  const hit = new Set();
  let t = 0, last = -2;
  g.abilities.add({
    update(dt) {
      t += dt;
      const k = Math.min(1, t / T);
      const e = 1 - Math.pow(1 - k, 2);
      const x = from.x + dir.x * D * e, z = from.z + dir.z * D * e;
      p.pos.x = x; p.pos.z = z;
      // the lower body dissolves into a rushing burst of foam
      for (let i = 0; i < 5; i++) emit(g, 'stream', x + (Math.random() - 0.5) * 0.9, 0.15 + Math.random() * 0.9, z + (Math.random() - 0.5) * 0.9, Math.random() < 0.45 ? FOAM : AQUA, 2.3, 0.55, 0.35, 1.4, 0.15);
      emit(g, 'smoke', x, 0.4, z, 0xc8ecff, 0.8, 1.1, 0.6, 0.6, 0.3);
      if (D * e - last > 1.4) { last = D * e; trail.add(_v.set(x, 0, z)); }
      for (const en of g.enemies) {
        if (!en.alive || en.spawnT > 0 || hit.has(en)) continue;
        if (Math.hypot(en.pos.x - x, en.pos.z - z) < 1.5 + en.radius) {
          hit.add(en);
          const side = (en.pos.x - x) * dir.z - (en.pos.z - z) * dir.x >= 0 ? 1 : -1;
          g.damageEnemy(en, dmg, { ...base, dir: new THREE.Vector3(dir.z * side, 0, -dir.x * side), knock: 4, slow: 0.4 });
        }
      }
      if (k >= 1) {
        trail.add(_v.set(x, 0, z));
        splash(g, p.pos, 0.8, { light: false });
        return false;
      }
      return true;
    },
    dispose() {},
  });
}

// ═════════════════════ 4. RIPTIDE LASH ═════════════════════
function riptideLash(g, dmg, base, { s }) {
  const p = g.player;
  const dir = g.aimDir.clone().setY(0).normalize();
  const c = p.pos.clone();
  const [R, half] = s.aim.cone;
  tideArc(g, c, dir, R, half, { life: 0.42, y: 1.2, sweep: 1.3, tilt: 0.12 });
  sequence(g, [[0.07, () => tideArc(g, c, dir, R * 0.7, half * 0.9, { life: 0.36, y: 0.9, flip: true, color: AQUA, tilt: -0.15 })]]);
  g.sfx('water_whip');
  let n = 0;
  for (const e of g.enemies) {
    if (!e.alive || e.spawnT > 0 || !inCone(e, c, dir, R, half)) continue;
    const d = Math.hypot(e.pos.x - c.x, e.pos.z - c.z);
    g.damageEnemy(e, dmg, { ...base, slow: 0.3 });
    // the whip coils around distant foes and drags them in
    if (d > 3.5) pullTo(e, c.x + dir.x * 2.5, c.z + dir.z * 2.5, Math.min(2.2, (d - 2.5) * 0.24));
    droplets(g, e.pos.x, 1, e.pos.z, 0.6, 4);
    n++;
  }
  if (n) g.hitstop(0.03);
}

// ═════════════════════ 5. TIDAL SURGE ═════════════════════
export class TidalWave {
  constructor(g, { from, dir, len, width, speed, dmg, base, height = 1.3, stun = 0.9, knock = 10, launchH = 0, color = WATER }) {
    Object.assign(this, { g, from: from.clone().setY(0), dir: dir.clone().setY(0).normalize(), len, width, speed, dmg, base, height, stun, knock, launchH });
    this.t = 0; this.hit = new Set();
    // curling wall: half-pipe across the lane + foam lip + a trailing sheet of water
    this.grp = new THREE.Group();
    this.wall = waterMesh(G('cyl', 1, 1, 1, 28, 1, true, 0, Math.PI), { color, foam: FOAM, intensity: 1.2, foamIntensity: 2, opacity: 0.95, speed: 1.4, tile: [3, 1.5], fresnel: 1.5 });
    this.wall.rotation.z = Math.PI / 2; // axis across the lane
    this.wall.scale.set(height, width, height * 1.25);
    this.wall.position.y = 0;
    this.sheet = waterMesh(G('rectz'), { color, foam: FOAM, intensity: 0.7, foamIntensity: 1.2, opacity: 0.6, speed: 1, tile: [2, 4], fresnel: 0 });
    this.sheet.rotation.y = Math.PI;
    this.grp.add(this.wall, this.sheet);
    this.grp.rotation.y = Math.atan2(this.dir.x, this.dir.z);
    this.grp.position.copy(this.from);
    g.scene.add(this.grp);
  }

  update(dt) {
    const g = this.g;
    this.t += dt;
    const along = Math.min(this.len, this.t * this.speed);
    const fade = this.t * this.speed > this.len ? Math.max(0, 1 - (this.t * this.speed - this.len) / (this.speed * 0.3)) : 1;
    const rise = Math.min(1, this.t / 0.15);
    this.grp.position.set(this.from.x + this.dir.x * along, 0, this.from.z + this.dir.z * along);
    this.wall.scale.set(this.height * rise * fade, this.width, this.height * 1.25 * rise);
    this.sheet.scale.set(this.width * 0.9, 1, Math.min(along, 6));
    this.wall.material.userData.u.uOpacity.value = 0.95 * fade;
    this.sheet.material.userData.u.uOpacity.value = 0.55 * fade;
    const fx = this.grp.position;
    // foam spray along the crest
    for (let i = 0; i < 4; i++) {
      const s = (Math.random() - 0.5) * this.width;
      emit(g, 'stream', fx.x + this.dir.z * s, this.height * 1.1 * rise, fx.z - this.dir.x * s, Math.random() < 0.5 ? FOAM : AQUA, 2.4, 0.45, 0.4, 2.2, 0.15);
    }
    if (fade >= 1) {
      for (const e of g.enemies) {
        if (!e.alive || e.spawnT > 0 || this.hit.has(e)) continue;
        const dx = e.pos.x - this.from.x, dz = e.pos.z - this.from.z;
        const a = dx * this.dir.x + dz * this.dir.z;
        const side = Math.abs(dx * this.dir.z - dz * this.dir.x);
        if (a < along + e.radius && a > along - 2.5 && side < this.width / 2 + e.radius) {
          this.hit.add(e);
          g.damageEnemy(e, this.dmg, { ...this.base, dir: this.dir, knock: this.knock, stun: this.stun, heavy: true });
          if (this.launchH) launch(g, e, this.launchH, 0.9);
          droplets(g, e.pos.x, 1, e.pos.z, 0.8, 5);
        }
      }
      // wash away the ground hazards the wave has swept over
      washHazards(g, (h) => {
        const dx = h.pos.x - this.from.x, dz = h.pos.z - this.from.z;
        const a = dx * this.dir.x + dz * this.dir.z;
        return a > -1 && a < along + 1 && Math.abs(dx * this.dir.z - dz * this.dir.x) < this.width / 2 + (h.radius || 1) * 0.5;
      });
    }
    if (fade <= 0) return false;
    return true;
  }

  dispose() { this.g.scene.remove(this.grp); disposeWater(this.wall, this.sheet); }
}

function tidalSurge(g, dmg, base, { s }) {
  const p = g.player;
  const dir = g.aimDir.clone().setY(0).normalize();
  const [len, width] = s.aim.lane;
  g.abilities.add(new TidalWave(g, { from: p.pos.clone().addScaledVector(dir, 1), dir, len, width, speed: 26, dmg, base }));
  splash(g, _v.copy(p.pos).addScaledVector(dir, 1.5), 1, { light: true });
  g.shake = Math.min(1, g.shake + 0.25);
  g.sfx('water_wave');
}

// ═════════════════════ 6. BRINE PRISON ═════════════════════
class BrinePrison {
  constructor(g, dmg, base, s) {
    this.g = g; this.dmg = dmg; this.base = base; this.t = 0; this.dur = s.duration || 3; this.tick = 0;
    const at = g.clampedAim(s.aim.area[0]);
    let best = null, bd = 5;
    for (const e of g.enemies) {
      if (!e.alive || e.spawnT > 0) continue;
      const d = Math.hypot(e.pos.x - at.x, e.pos.z - at.z) - (e.isBoss ? 1.5 : 0);
      if (d < bd) { bd = d; best = e; }
    }
    this.e = best;
    this.anchor = best ? best.pos.clone() : at.clone();
    const r = (best ? best.radius : 0.6) + 1.1;
    this.r = r;
    this.cy = best ? Math.max(1, best.height * 0.5) : 1;
    this.inner = waterMesh(G('sphere', 1, 32, 20), { color: WATER, foam: FOAM, intensity: 0.9, foamIntensity: 1.6, opacity: 0.75, speed: 2.4, tile: [4, 2], fresnel: 2 });
    this.rings = [0, 1, 2].map((i) => {
      const m = waterMesh(G('torus', 1, 0.08, 8, 48), { color: AQUA, foam: FOAM, intensity: 1.6, foamIntensity: 2.4, opacity: 1, speed: 3, tile: [8, 1], fresnel: 0 });
      m.rotation.set(Math.random() * 3, Math.random() * 3, 0);
      m.userData.spin = new THREE.Vector3(2 + i, 3 - i, 1.5 * (i - 1)).multiplyScalar(1.6);
      return m;
    });
    this.grp = new THREE.Group();
    this.grp.add(this.inner, ...this.rings);
    this.grp.position.set(this.anchor.x, this.cy, this.anchor.z);
    this.grp.scale.setScalar(0.01);
    g.scene.add(this.grp);
    splash(g, this.anchor, 0.9);
    if (best) g.floatText(_v.set(best.pos.x, best.height + 1, best.pos.z), 'IMPRISONED', '#7ae8ff', 16);
    g.sfx('water_prison');
  }

  update(dt) {
    const g = this.g, e = this.e;
    this.t += dt;
    const grow = Math.min(1, this.t / 0.25);
    const squeeze = 1 - 0.12 * Math.sin(this.t * 9) * 0.5;
    this.grp.scale.setScalar(this.r * (0.2 + 0.8 * (1 - Math.pow(1 - grow, 3))) * squeeze);
    this.inner.rotation.y += dt * 6;
    for (const m of this.rings) { m.rotation.x += m.userData.spin.x * dt; m.rotation.y += m.userData.spin.y * dt; m.rotation.z += m.userData.spin.z * dt; }
    if (e?.alive) {
      // held in place, crushed every tick
      if (!e.isBoss) { e.pos.x = this.anchor.x; e.pos.z = this.anchor.z; e.stunT = Math.max(e.stunT, 0.15); }
      else { e.slowT = 0.3; e.slowAmt = 0.6; }
      this.tick -= dt;
      if (this.tick <= 0) {
        this.tick = 0.25;
        g.damageEnemy(e, this.dmg * 0.3, { ...this.base, dot: true });
        e.ch.rig?.pop(-0.08);
      }
    }
    if (Math.random() < 0.6) droplets(g, this.anchor.x, this.cy + (Math.random() - 0.5) * this.r, this.anchor.z, this.r, 1, AQUA);
    if (this.t >= this.dur || (e && !e.alive && this.t > 0.4)) {
      // the prison bursts
      splash(g, _v.set(this.anchor.x, this.cy, this.anchor.z), 1.3);
      g.aoe(this.anchor, 3.5, this.dmg * 1.2, { ...this.base, knock: 6, heavy: true });
      if (e?.alive) launch(g, e, 2, 0.6);
      g.shake = Math.min(1, g.shake + 0.2);
      return false;
    }
    return true;
  }

  dispose() { this.g.scene.remove(this.grp); disposeWater(this.inner, ...this.rings); }
}

// ═════════════════════ 7. MAELSTROM SPIRE ═════════════════════
export class Maelstrom {
  constructor(g, { pos, dmg, base, duration = 5, radius = 9, height = 12, scale = 1, collapse = 2.5 }) {
    Object.assign(this, { g, dmg, base, dur: duration, R: radius, H: height, scale, collapse });
    this.pos = pos.clone().setY(0);
    this.t = 0; this.tick = 0;
    this.grp = new THREE.Group();
    const mk = (rt, rb, h, op, sp, col) => waterMesh(G('cyl', rt, rb, h, 36, 1, true), { color: col, foam: FOAM, intensity: 1.1, foamIntensity: 1.9, opacity: op, speed: sp, tile: [3, 2], fresnel: 1.4 });
    this.funnels = [mk(3.4, 0.7, 1, 0.65, 1.6, WATER), mk(2.4, 0.45, 1, 0.75, 2.3, AQUA), mk(1.2, 0.25, 1, 0.9, 3.2, FOAM)];
    this.funnels.forEach((f, i) => { f.position.y = 0.5; f.userData.spin = (i % 2 ? -1 : 1) * (4 + i * 2.5); });
    this.base = base;
    this.disc = waterMesh(G('circle', 1, 48), { color: DEEP, foam: AQUA, intensity: 1, foamIntensity: 1.4, opacity: 0.7, speed: 0.5, tile: [6, 1], fresnel: 0 });
    this.disc.rotation.x = -Math.PI / 2;
    this.disc.position.y = 0.06;
    this.grp.add(...this.funnels, this.disc);
    this.grp.position.copy(this.pos);
    g.scene.add(this.grp);
    splash(g, this.pos, 1.4 * scale);
    g.sfx('water_vortex', { dur: Math.min(6, this.dur) });
  }

  update(dt) {
    const g = this.g;
    this.t += dt;
    const grow = 1 - Math.pow(1 - Math.min(1, this.t / 0.5), 3);
    const end = this.t > this.dur - 0.35 ? Math.max(0, (this.dur - this.t) / 0.35) : 1;
    const H = this.H * this.scale * grow;
    this.funnels.forEach((f, i) => {
      f.rotation.y += f.userData.spin * dt;
      const w = this.scale * (1 + Math.sin(this.t * 3 + i) * 0.05) * (0.3 + 0.7 * end);
      f.scale.set(w, H * (1 - i * 0.08), w);
      f.position.y = H * (1 - i * 0.08) * 0.5;
      f.material.userData.u.uOpacity.value = [0.65, 0.75, 0.9][i] * end;
    });
    this.disc.scale.setScalar(this.R * grow);
    this.disc.rotation.z += dt * 2.2;
    this.disc.material.userData.u.uOpacity.value = 0.7 * end;
    // spiralling spray climbing the funnel
    for (let i = 0; i < 6; i++) {
      const h = Math.random() * H;
      const a = this.t * 9 + i * 1.05 + h * 0.6;
      const r = (0.6 + (h / Math.max(1, H)) * 2.6) * this.scale;
      emit(g, 'stream', this.pos.x + Math.cos(a) * r, h, this.pos.z + Math.sin(a) * r, i % 3 ? AQUA : FOAM, 2.2, 0.4, 0.35, 1.2, 0.05);
    }
    // drag everything toward the eye
    for (const e of g.enemies) {
      if (!e.alive || e.spawnT > 0) continue;
      const d = Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z);
      if (d < this.R * this.scale + e.radius && d > 0.6) pullTo(e, this.pos.x, this.pos.z, dt * (5 + (1 - d / (this.R * this.scale)) * 9));
    }
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.25;
      for (const e of within(g, this.pos, this.R * this.scale * 0.6)) {
        g.damageEnemy(e, this.dmg * 0.22, { ...this.base, dot: true, slow: 0.4 });
        if (Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z) < 1.8 * this.scale) e.stunT = Math.max(e.stunT, 0.3);
      }
    }
    if (this.t >= this.dur) {
      splash(g, this.pos, 2 * this.scale);
      pillarFx(g.fx, this.pos, AQUA, 2.4 * this.scale, 14 * this.scale, 0.6);
      g.aoe(this.pos, 7 * this.scale, this.dmg * this.collapse, { ...this.base, knock: 10, heavy: true });
      g.shake = Math.min(1.4, g.shake + 0.4);
      return false;
    }
    return true;
  }

  dispose() { this.g.scene.remove(this.grp); disposeWater(...this.funnels, this.disc); }
}

// ═════════════════════ 8. ABYSSAL LANCE ═════════════════════
function abyssalLance(g, dmg, base, { s }) {
  const p = g.player;
  const hand = p.ch.model.getObjectByName('handslotr');
  const C = 0.42;
  p.castLockT = Math.max(p.castLockT || 0, C + 0.12);
  p.ch.animator.playUpper('channel', { restart: true });
  g.sfx('water_charge', { dur: C });
  // compress: a churning orb at the hand shrinks into a needle point
  const orb = waterMesh(G('sphere', 1, 24, 16), { color: DEEP, foam: AQUA, intensity: 1.6, foamIntensity: 2.6, opacity: 1, speed: 4, tile: [3, 3], fresnel: 2.5 });
  g.scene.add(orb);
  during(g, C, (t, k) => {
    hand ? hand.getWorldPosition(_v) : _v.set(p.pos.x, 1.4, p.pos.z);
    orb.position.copy(_v);
    orb.scale.setScalar(0.9 * (1 - k) + 0.12);
    g.vfx.particles.burst('gather', _v, 2, { color: AQUA, intensity: 2.6, speed: [-8, -5], size: [0.08, 0.14], life: [0.22, 0.28], radius: 2.2 });
  }, () => {
    disposeWater(orb);
    p.ch.animator.playUpper('castShoot', { restart: true });
    const dir = g.aimDir.clone().setY(0).normalize();
    const o = p.pos.clone().addScaledVector(dir, 0.8);
    const L = s.aim.lane[0];
    // the needle: white-hot core inside a deep-blue pressure sheath
    const grp = new THREE.Group();
    const core = waterMesh(G('cyl', 1, 1, 1, 12, 1, true), { color: FOAM, foam: 0xffffff, intensity: 3, foamIntensity: 3, opacity: 1, speed: 8, tile: [1, 6], fresnel: 0 });
    const sheath = waterMesh(G('cyl', 1, 1, 1, 18, 1, true), { color: WATER, foam: AQUA, intensity: 1.4, foamIntensity: 2.2, opacity: 0.85, speed: 6, tile: [2, 8], fresnel: 1.5 });
    for (const m of [core, sheath]) { m.rotation.x = Math.PI / 2; m.position.z = L / 2; }
    grp.add(core, sheath);
    grp.position.set(o.x, 1.3, o.z);
    grp.rotation.y = Math.atan2(dir.x, dir.z);
    g.scene.add(grp);
    during(g, 0.4, (t, k) => {
      const w = 1 - k;
      core.scale.set(0.12 * w + 0.02, L, 0.12 * w + 0.02);
      sheath.scale.set(0.45 * w + 0.05, L, 0.45 * w + 0.05);
      core.material.userData.u.uOpacity.value = w;
      sheath.material.userData.u.uOpacity.value = 0.85 * w;
    }, () => { g.scene.remove(grp); disposeWater(core, sheath); });
    // pressure rings + spray along the line
    for (let d = 3; d < L; d += 4) {
      const at = _v.copy(o).addScaledVector(dir, d);
      g.vfx.ring(at, AQUA, 0.2, 1.6, 0.3);
      g.vfx.particles.burst('stream', _w.set(at.x, 1.3, at.z), 4, { color: FOAM, intensity: 2.4, speed: [3, 6], size: [0.2, 0.35], life: [0.25, 0.4], radius: 0.3 });
    }
    // punches through every foe in the line, ignoring part of their armour
    let n = 0;
    for (const e of g.enemies) {
      if (!e.alive || e.spawnT > 0) continue;
      if (segDist(e.pos, o, dir, L) < 0.9 + e.radius) {
        e.shred = Math.max(e.shredT > 0 ? e.shred : 0, s.shred || 0.35);
        e.shredT = Math.max(e.shredT || 0, 4);
        g.damageEnemy(e, dmg * (e.isBoss ? 1.3 : 1), { ...base, dir, knock: 6, heavy: true });
        droplets(g, e.pos.x, 1.3, e.pos.z, 0.5, 6, FOAM);
        n++;
      }
    }
    if (n) g.hitstop(0.05);
    g.vfx.lights.flash(o, AQUA, { intensity: 60, distance: 10, duration: 0.25, y: 1.4 });
    p.kb?.apply(dir.clone().negate(), 0.5);
    g.shake = Math.min(1, g.shake + 0.3);
    g.sfx('water_beam');
  });
}

// ═════════════════════ 9. MONSOON AEGIS ═════════════════════
class MonsoonAegis {
  constructor(g, dmg, base, s) {
    this.g = g; this.dmg = dmg; this.base = base; this.t = 0; this.dur = s.duration || 8;
    this.R = s.aim.self || 7;
    this.dome = waterMesh(new THREE.SphereGeometry(1, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), { color: WATER, foam: FOAM, intensity: 0.5, foamIntensity: 1, opacity: 0.45, speed: -0.6, tile: [6, 2], fresnel: 2.6 });
    this.mist = waterMesh(G('circle', 1, 48), { color: 0x8ac8ff, foam: FOAM, intensity: 0.35, foamIntensity: 0.7, opacity: 0.5, speed: 0.2, tile: [4, 4], fresnel: 0 });
    this.mist.rotation.x = -Math.PI / 2;
    this.mist.position.y = 0.08;
    this.grp = new THREE.Group();
    this.grp.add(this.dome, this.mist);
    g.scene.add(this.grp);
    this.deflected = 0;
    g.sfx('water_shield'); g.sfx('water_rain', { dur: Math.min(6, this.dur) });
    g.toast('🌧️ Monsoon Aegis — shots are turned back, you heal inside', 'good');
  }

  update(dt) {
    const g = this.g, p = g.player;
    this.t += dt;
    const grow = 1 - Math.pow(1 - Math.min(1, this.t / 0.4), 3);
    const end = this.t > this.dur - 0.5 ? Math.max(0, (this.dur - this.t) / 0.5) : 1;
    this.grp.position.set(p.pos.x, 0, p.pos.z);
    this.dome.scale.set(this.R * grow, this.R * 0.7 * grow, this.R * grow);
    this.mist.scale.setScalar(this.R * grow);
    this.dome.material.userData.u.uOpacity.value = 0.45 * end;
    this.mist.material.userData.u.uOpacity.value = 0.5 * end;
    // torrential rain inside the dome
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2, r = this.R * 0.9 * Math.sqrt(Math.random());
      emit(g, 'debris', p.pos.x + Math.cos(a) * r, 5 + Math.random() * 2, p.pos.z + Math.sin(a) * r, i % 3 ? AQUA : FOAM, 1.8, 0.07, 0.6, 0.5, 0);
    }
    if (Math.random() < 0.3) emit(g, 'smoke', p.pos.x + (Math.random() - 0.5) * this.R, 0.5, p.pos.z + (Math.random() - 0.5) * this.R, 0xa8d8ff, 0.5, 2.2, 1.2, 0.3, 0.5);
    // restores the mage (and keeps her clean of slows)
    p.hp = Math.min(p.maxHp, p.hp + p.maxHp * 0.05 * dt);
    p.mana = Math.min(p.maxMana, p.mana + p.maxMana * 0.08 * dt);
    p.slowT = 0;
    // deflect every enemy shot that crosses the dome: it is flung back as water
    for (const ep of g.eprojectiles) {
      if (ep.life <= 0) continue;
      const pos = ep.mesh.position;
      if (Math.hypot(pos.x - p.pos.x, pos.z - p.pos.z) > this.R) continue;
      ep.life = 0;
      const back = ep.vel.clone().setY(0).normalize().negate();
      g.spawnProjectile({ ...this.base, element: 'water', pos: pos.clone().setY(1.2), dir: back, speed: 30, dmg: this.dmg, size: 0.4, pierce: 1, chain: 0, homing: 0.5, life: 1.2, knock: 3, explode: 0 });
      splash(g, pos, 0.5, { rings: false, light: false, mist: false });
      this.deflected++;
    }
    if (this.t >= this.dur) {
      splash(g, p.pos, 1.2, { light: false });
      if (this.deflected) g.floatText(_v.set(p.pos.x, 3.2, p.pos.z), `${this.deflected} shots deflected`, '#9ae8ff', 14);
      return false;
    }
    return true;
  }

  dispose() { this.g.scene.remove(this.grp); disposeWater(this.dome, this.mist); this.dome.geometry.dispose(); }
}

// ═════════════════════ ULT 1. LEVIATHAN'S AWAKENING ═════════════════════
export class Leviathan {
  constructor(g, dmg, base, { center, dir, R = 11, H = 9, rise = 1, scale = 1 }) {
    Object.assign(this, { g, dmg, base, R, H, rise, scale });
    this.c = center.clone().setY(0);
    this.dir = dir.clone().setY(0).normalize();
    this.t = 0; this.stage = 0;
    // marked zone + ground cracks
    this.zoneMat = energyDiscMaterial({ color: DEEP, edge: AQUA, intensity: 0.7, edgeIntensity: 2, spin: 0.4, speed: 0.6, opacity: 0.6 });
    this.zone = new THREE.Mesh(G('circle', 1, 64), this.zoneMat);
    this.zone.rotation.x = -Math.PI / 2;
    this.zone.position.set(this.c.x, 0.07, this.c.z);
    this.zone.scale.setScalar(R);
    g.scene.add(this.zone);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + Math.random() * 0.4;
      const to = this.c.clone().add(_v.set(Math.cos(a) * R * 0.95, 0.1, Math.sin(a) * R * 0.95));
      sequence(g, [[i * 0.06, () => boltFx(g.fx, this.c.clone().setY(0.1), to, AQUA, 1.2, 0.12)]]);
    }
    // the serpent: a chain of dark-ocean segments with a horned head
    // dark ocean water (normal blending, so the overlapping body reads as a solid serpent)
    this.mat = waterMesh(G('sphere', 1, 20, 14), { color: 0x0e4fb8, foam: AQUA, intensity: 0.9, foamIntensity: 1.3, opacity: 1.15, speed: 1.2, tile: [3, 2], fresnel: 1.6, additive: false }).material;
    this.mat.depthWrite = true;
    this.segs = [];
    const N = 22;
    for (let i = 0; i < N; i++) {
      const m = new THREE.Mesh(G('sphere', 1, 20, 14), this.mat);
      const k = i / (N - 1);
      m.userData.r = (1.7 - 1.25 * k) * scale;
      m.visible = false;
      m.renderOrder = 2;
      this.segs.push(m);
      g.scene.add(m);
    }
    this.head = this.segs[0];
    this.head.userData.r = 2 * scale;
    this.eyes = [-1, 1].map((sd) => {
      const s = makeGlow(0x9af8ff, 1.2 * scale, 1);
      s.userData.side = sd;
      s.visible = false;
      g.scene.add(s);
      return s;
    });
    this.horns = [-1, 1].map((sd) => {
      const h = waterMesh(G('cone', 0.35, 2.2, 10), { color: AQUA, foam: FOAM, intensity: 1.6, foamIntensity: 2.4, opacity: 1, speed: 1, tile: [1, 2], fresnel: 1 });
      h.userData.side = sd;
      h.visible = false;
      g.scene.add(h);
      return h;
    });
    this.hitLaunch = new Set();
    g.shake = Math.min(1, g.shake + 0.3);
    g.sfx('water_serpent'); g.sfx('water_wave', { k: 0.7 });
  }

  /** Head path: breaches near the back of the zone, arcs high over it, dives at the front. */
  path(s, out) {
    const along = (-0.55 + s * 1.25) * this.R;
    const y = Math.sin(Math.min(1, Math.max(0, s)) * Math.PI) * this.H * this.scale - 2.5;
    const sway = Math.sin(s * 7) * 1.2 * this.scale;
    return out.set(this.c.x + this.dir.x * along + this.dir.z * sway, y, this.c.z + this.dir.z * along - this.dir.x * sway);
  }

  update(dt) {
    const g = this.g;
    this.t += dt;
    const t = this.t;
    // rumble: geysers through the cracks
    if (t < this.rise) {
      g.shake = Math.min(0.8, g.shake + dt * 0.6);
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * this.R;
        emit(g, 'stream', this.c.x + Math.cos(a) * r, 0.2, this.c.z + Math.sin(a) * r, Math.random() < 0.4 ? FOAM : AQUA, 2.4, 0.5, 0.6, 5, 0.1);
      }
      this.zoneMat.userData.uOpacity.value = 0.3 + 0.4 * (t / this.rise);
    }
    if (this.stage === 0 && t >= this.rise) {
      this.stage = 1;
      // BREACH
      cine(g, 0.9, 0.35, 0.82);
      g.hitstop(0.12);
      splash(g, this.c, 3 * this.scale);
      pillarFx(g.fx, this.c, AQUA, 4 * this.scale, 22, 0.9);
      g.vfx.ring(this.c, FOAM, 0.5, this.R * 1.2, 0.7);
      for (const e of within(g, this.c, this.R)) {
        g.damageEnemy(e, this.dmg, { ...this.base, dir: dirTo(this.c, e), knock: 6, heavy: true });
        launch(g, e, 5, 1.3);
      }
      g.shake = Math.min(1.8, g.shake + 1);
      g.sfx('water_crash', { k: 1.3 });
    }
    if (this.stage >= 1) {
      const travel = 1.7;
      const hs = Math.min(1.35, (t - this.rise) / travel);
      for (let i = 0; i < this.segs.length; i++) {
        const m = this.segs[i];
        const s = hs - i * 0.05;
        if (s < 0 || s > 1.02) { m.visible = false; continue; }
        this.path(s, m.position);
        m.visible = m.position.y > -1.5;
        m.scale.setScalar(m.userData.r);
        if (i === 0) {
          this.path(s + 0.01, _v);
          m.lookAt(_v);
          m.scale.set(m.userData.r * 0.85, m.userData.r * 0.75, m.userData.r * 1.4);
        }
      }
      // spray shed by the body
      const h = this.head.position;
      if (this.head.visible) {
        for (let i = 0; i < 4; i++) emit(g, 'stream', h.x + (Math.random() - 0.5) * 2, h.y + (Math.random() - 0.5) * 2, h.z + (Math.random() - 0.5) * 2, Math.random() < 0.4 ? FOAM : AQUA, 2.4, 0.6, 0.6, 2, 0.3);
      }
      const fwd = _w.set(0, 0, 1).applyQuaternion(this.head.quaternion);
      const right = new THREE.Vector3().crossVectors(fwd, UP).normalize();
      for (const s of this.eyes) {
        s.visible = this.head.visible;
        s.position.copy(h).addScaledVector(fwd, 1.9 * this.scale).addScaledVector(right, s.userData.side * 0.8 * this.scale).y += 0.6 * this.scale;
      }
      for (const hn of this.horns) {
        hn.visible = this.head.visible;
        hn.position.copy(h).addScaledVector(right, hn.userData.side * 0.9 * this.scale).y += 1.2 * this.scale;
        hn.quaternion.copy(this.head.quaternion);
        hn.rotateX(-1.1);
        hn.scale.setScalar(this.scale);
      }
      // DIVE: the head crashes down at the front of the zone
      if (this.stage === 1 && hs >= 1) {
        this.stage = 2;
        const at = this.path(1, new THREE.Vector3()).setY(0);
        splash(g, at, 2.4 * this.scale);
        g.vfx.ring(at, AQUA, 0.5, 8, 0.6);
        g.aoe(at, 7 * this.scale, this.dmg * 0.6, { ...this.base, knock: 12, heavy: true, stun: 1 });
        g.shake = Math.min(1.6, g.shake + 0.7);
        g.sfx('water_crash', { k: 1.2 });
      }
      this.zoneMat.userData.uOpacity.value = 0.7 * Math.max(0, 1 - (t - this.rise) / (travel + 0.6));
    }
    return t < this.rise + 2.4;
  }

  dispose() {
    const g = this.g;
    for (const m of this.segs) g.scene.remove(m);
    for (const s of this.eyes) { g.scene.remove(s); s.material.dispose(); }
    disposeWater(...this.horns);
    g.scene.remove(this.zone);
    this.zoneMat.dispose();
    this.mat.dispose();
  }
}

// ═════════════════════ ULT 2. HADAL DOMAIN ═════════════════════
class HadalDomain {
  constructor(g, dmg, base, s) {
    this.g = g; this.dmg = dmg; this.base = base; this.t = 0; this.dur = s.duration || 12; this.tick = 0;
    const p = g.player;
    this.c = p.pos.clone().setY(0);
    this.R = s.aim.self || 24;
    this.sea = waterMesh(G('circle', 1, 72), { color: ABYSS, foam: 0x1a6aaa, intensity: 1, foamIntensity: 0.8, opacity: 0.8, speed: 0.12, tile: [10, 10], fresnel: 0, dark: 0.6, additive: false });
    this.sea.rotation.x = -Math.PI / 2;
    this.sea.position.set(this.c.x, 0.09, this.c.z);
    this.sea.scale.setScalar(0.1);
    this.rim = waterMesh(G('ring', 0.97, 1, 96), { color: AQUA, foam: FOAM, intensity: 1.2, foamIntensity: 1.8, opacity: 0.8, speed: 0.4, tile: [20, 1], fresnel: 0 });
    this.rim.rotation.x = -Math.PI / 2;
    this.rim.position.set(this.c.x, 0.1, this.c.z);
    g.scene.add(this.sea, this.rim);
    this.drained = 0;
    cine(g, 0.6, 0.5, 0.9);
    g.veil('#020a1e', 0.75);
    g.canvasFilter('saturate(0.6) brightness(0.85) hue-rotate(8deg)');
    splash(g, p.pos, 1.8);
    g.sfx('water_deep', { dur: Math.min(8, this.dur) });
    g.toast('🌊 Hadal Domain — the abyss crushes all within', 'boss');
  }

  update(dt) {
    const g = this.g, p = g.player;
    this.t += dt;
    const grow = 1 - Math.pow(1 - Math.min(1, this.t / 0.8), 3);
    const end = this.t > this.dur - 0.6 ? Math.max(0, (this.dur - this.t) / 0.6) : 1;
    this.sea.scale.setScalar(this.R * grow);
    this.rim.scale.setScalar(this.R * grow);
    this.sea.material.userData.u.uOpacity.value = 0.8 * end;
    this.rim.material.userData.u.uOpacity.value = 0.8 * end;
    // pressure bubbles drifting up out of the trench
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2, r = this.R * grow * Math.sqrt(Math.random());
      emit(g, 'motes', this.c.x + Math.cos(a) * r, 0.2, this.c.z + Math.sin(a) * r, i ? 0x3a8aff : AQUA, 1.6, 0.18, 1.4, 0.4, 0.05);
    }
    // crushing pressure: slow movement and attacks, drain life
    for (const e of g.enemies) {
      if (!e.alive || e.spawnT > 0) continue;
      if (Math.hypot(e.pos.x - this.c.x, e.pos.z - this.c.z) > this.R * grow + e.radius) continue;
      e.atkCd += dt * (e.isBoss ? 0.35 : 0.6); // attacks come ~40–60% slower
      e.slowT = Math.max(e.slowT, 0.3);
      e.slowAmt = Math.max(e.slowAmt || 0, e.isBoss ? 0.35 : 0.65);
    }
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.25;
      for (const e of within(g, this.c, this.R * grow)) {
        const hp0 = e.hp;
        g.damageEnemy(e, this.dmg * 0.25, { ...this.base, dot: true });
        this.drained += Math.max(0, hp0 - Math.max(0, e.hp));
        if (Math.random() < 0.3) g.vfx.particles.burst('gather', _v.set(e.pos.x, 1, e.pos.z), 2, { color: 0x3a8aff, intensity: 2, speed: [-3, -2], size: [0.1, 0.16], life: [0.3, 0.4], radius: 1 });
      }
      // the drained life force flows back to the mage
      const heal = this.drained * 0.15;
      if (heal > 0) { p.hp = Math.min(p.maxHp, p.hp + heal); this.drained = 0; }
    }
    if (this.t >= this.dur) { this.finish(); return false; }
    return true;
  }

  finish() {
    if (this.done) return;
    this.done = true;
    this.g.veil(null, 0);
    this.g.canvasFilter('');
  }

  dispose() { this.finish(); this.g.scene.remove(this.sea, this.rim); disposeWater(this.sea, this.rim); }
}

// ═════════════════════ ULT 3. PRIMORDIAL DELUGE ═════════════════════
/** Flooded terrain: every water spell afterwards hits harder and recovers faster. */
class Flood {
  constructor(g, dur) {
    this.g = g; this.t = 0; this.dur = dur;
    this.sea = waterMesh(G('circle', 1, 72), { color: WATER, foam: FOAM, intensity: 0.4, foamIntensity: 0.9, opacity: 0.32, speed: 0.1, tile: [14, 14], fresnel: 0 });
    this.sea.rotation.x = -Math.PI / 2;
    this.sea.position.y = 0.05;
    this.sea.scale.setScalar(48);
    g.scene.add(this.sea);
    g.flood = this;
    g.refreshGrimoire();
  }
  /** playerStats hook. */
  modStats(st) { st.dmgMult *= 1.5; st.cdMult *= 0.8; }
  refresh(dur) { this.t = 0; this.dur = dur; }
  update(dt) {
    const g = this.g;
    this.t += dt;
    const k = this.t > this.dur - 1 ? Math.max(0, this.dur - this.t) : Math.min(1, this.t / 0.6);
    this.sea.material.userData.u.uOpacity.value = 0.32 * k;
    // ripples around the mage's feet and random raindrop rings
    const p = g.player;
    if (Math.random() < 0.25) g.vfx.ring(_v.set(p.pos.x + (Math.random() - 0.5) * 30, 0, p.pos.z + (Math.random() - 0.5) * 30), AQUA, 0.1, 0.9, 0.5);
    if (p.moving !== false && Math.random() < 0.2) g.vfx.ring(p.pos, FOAM, 0.2, 1.3, 0.4);
    if (this.t >= this.dur) return false;
    return true;
  }
  dispose() {
    const g = this.g;
    g.scene.remove(this.sea);
    disposeWater(this.sea);
    if (g.flood === this) { g.flood = null; g.refreshGrimoire(); g.toast('The flood recedes.', 'info'); }
  }
}

class PrimordialDeluge {
  constructor(g, dmg, base, s) {
    this.g = g; this.dmg = dmg; this.base = base; this.t = 0; this.hit = false;
    const p = g.player;
    this.c = p.pos.clone().setY(0);
    this.R0 = 34;
    this.floodDur = s.duration || 20;
    // the sky's column and the sea's ring converge on the mage
    this.column = waterMesh(G('cyl', 1, 1, 1, 32, 1, true), { color: AQUA, foam: FOAM, intensity: 1.4, foamIntensity: 2.4, opacity: 0.9, speed: -2.5, tile: [3, 4], fresnel: 1.4 });
    this.ring = waterMesh(G('torus', 1, 0.06, 10, 128), { color: WATER, foam: FOAM, intensity: 1.6, foamIntensity: 2.4, opacity: 1, speed: 1.5, tile: [40, 1], fresnel: 0 });
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.set(this.c.x, 0.6, this.c.z);
    g.scene.add(this.column, this.ring);
    cine(g, 1.5, 0.6, 0.8);
    g.veil('#06244e', 0.8);
    g.sfx('water_deluge', { dur: 1.4 });
  }

  update(dt) {
    const g = this.g;
    this.t += dt;
    const T = 1.4;
    if (!this.hit) {
      const k = Math.min(1, this.t / T);
      const e = k * k;
      // column falls from the sky
      const top = 40, bottom = top - top * e;
      this.column.scale.set(3.2, top - bottom + 0.01, 3.2);
      this.column.position.set(this.c.x, (top + bottom) / 2, this.c.z);
      // ring of tide rushing inward from every edge
      const r = this.R0 * (1 - e) + 1;
      this.ring.scale.set(r, r, 2.2 + 6 * (1 - e));
      for (let i = 0; i < 10; i++) {
        const a = Math.random() * Math.PI * 2;
        emit(g, 'stream', this.c.x + Math.cos(a) * r, 0.4 + Math.random() * 1.6, this.c.z + Math.sin(a) * r, Math.random() < 0.5 ? FOAM : WATER, 2.4, 0.8, 0.4, 2, 0.2);
      }
      emit(g, 'stream', this.c.x + (Math.random() - 0.5) * 3, bottom, this.c.z + (Math.random() - 0.5) * 3, FOAM, 2.6, 1, 0.4, 3, 0.4);
      g.shake = Math.min(0.9, g.shake + dt * 0.8);
      if (k >= 1) this.strike();
      return true;
    }
    return this.t < T + 0.8;
  }

  strike() {
    const g = this.g, p = g.player;
    this.hit = true;
    g.scene.remove(this.column, this.ring);
    // blinding flash of endless tide over the whole screen
    g.hitstop(0.16);
    g.canvasFilter('brightness(2.3) saturate(1.4)');
    during(g, 0.8, (t, k) => g.canvasFilter(`brightness(${(2.3 - 1.3 * k).toFixed(2)}) saturate(${(1.4 - 0.4 * k).toFixed(2)})`), () => { g.canvasFilter(''); g.veil(null, 0); });
    splash(g, this.c, 4);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      pillarFx(g.fx, _v.set(this.c.x + Math.cos(a) * 9, 0, this.c.z + Math.sin(a) * 9), AQUA, 2.4, 18, 0.8);
    }
    pillarFx(g.fx, this.c, FOAM, 5, 30, 1);
    g.vfx.ring(this.c, FOAM, 1, 40, 0.9);
    g.vfx.ring(this.c, WATER, 1, 30, 1.2, 0.3);
    for (const e of within(g, p.pos, this.R0 + 4)) {
      g.damageEnemy(e, this.dmg, { ...this.base, dir: dirTo(this.c, e), knock: 10, heavy: true, stun: 1.2 });
      launch(g, e, 3.5, 1.1);
    }
    g.shake = Math.min(2, g.shake + 1.2);
    g.sfx('water_crash', { k: 1.6 });
    // the battlefield stays flooded
    if (g.flood) g.flood.refresh(this.floodDur);
    else g.abilities.add(new Flood(g, this.floodDur));
    g.floatText(_v.set(p.pos.x, 3.6, p.pos.z), 'FLOODED: WATER +50%', '#9ae8ff', 22);
  }

  dispose() {
    const g = this.g;
    g.scene.remove(this.column, this.ring);
    disposeWater(this.column, this.ring);
    if (!this.hit) { g.canvasFilter(''); g.veil(null, 0); }
  }
}

export const WATER_CASTS = {
  water_dewdrop_veil: (g, dmg, base, { s }) => g.abilities.add(new DewdropVeil(g, dmg, base, s)),
  water_splash_step: (g, dmg, base) => splashStep(g, dmg, base),
  water_riptide_lash: (g, dmg, base, o) => riptideLash(g, dmg, base, o),
  water_tidal_surge: (g, dmg, base, o) => tidalSurge(g, dmg, base, o),
  water_brine_prison: (g, dmg, base, { s }) => g.abilities.add(new BrinePrison(g, dmg, base, s)),
  water_maelstrom_spire: (g, dmg, base, { s }) => g.abilities.add(new Maelstrom(g, { pos: g.clampedAim(s.aim.area[0]), dmg, base, duration: s.duration || 5, radius: 9 })),
  water_abyssal_lance: (g, dmg, base, o) => abyssalLance(g, dmg, base, o),
  water_monsoon_aegis: (g, dmg, base, { s }) => g.abilities.add(new MonsoonAegis(g, dmg, base, s)),
  water_leviathan_s_awakening: (g, dmg, base, { s }) => {
    const c = g.clampedAim(s.aim.area[0]);
    const dir = g.aimDir.clone().setY(0).normalize();
    g.abilities.add(new Leviathan(g, dmg, base, { center: c, dir, R: s.aim.area[1] }));
  },
  water_hadal_domain: (g, dmg, base, { s }) => g.abilities.add(new HadalDomain(g, dmg, base, s)),
  water_primordial_deluge: (g, dmg, base, { s }) => g.abilities.add(new PrimordialDeluge(g, dmg, base, s)),
};
