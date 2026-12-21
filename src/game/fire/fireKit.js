import * as THREE from 'three';
import { G, makeGlow, pillarFx, boltFx } from '../fx';
import { energyOrbMaterial, energyDiscMaterial, energyBeamMaterial } from '../../shaders/EnergyMaterials';
import { blackFlameMaterial } from '../../shaders/FireMaterials';
import { sigilTexture } from '../GrimoireBook';
import {
  UP, FIRE, HOT, WHITE, DEEP, sequence, during, cine, emit, fireBurst, crescent, inCone, within, segDist,
  EmberTrail, lavaRockMaterial, syncLava,
} from './fireFx';
import { summonGolem } from './FireGolem';

/*
 * The reworked FIRE grimoire. Every spell here is code-driven: castSkill() hands it
 * (g, dmg, base, { rank, s, mods }) where dmg already includes rank and player multipliers.
 * Mechanics added to the engine for this kit:
 *   e.scorch      stacking fire DoT (damageEnemy o.scorch), detonated by Ignition Pulse
 *   e.shred       seared armour: +x% damage taken (o.shred)
 *   g.taunts      Molten Vanguard golems pull aggro (enemies.js tauntedAI, game/fire/FireGolem.js)
 *   p.aegis       damage absorption + retaliation (Engine.hurtPlayer)
 *   g.avatar      Throne of Cinders stat buff / free fire spells (Engine.playerStats / manaCost)
 */

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const ARENA_MARGIN = 1.2;

const additive = (hex, k = 2.2, opacity = 1) => new THREE.MeshBasicMaterial({
  color: new THREE.Color(hex).multiplyScalar(k), transparent: true, opacity, depthWrite: false,
  blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
});

const dirTo = (from, e) => {
  const d = new THREE.Vector3(e.pos.x - from.x, 0, e.pos.z - from.z);
  return d.lengthSq() > 1e-4 ? d.normalize() : new THREE.Vector3(0, 0, 1);
};

const scale = (s, dmg) => dmg / (s.dmg || 1); // rank × player multipliers

// ═════════════════════ 1. CINDERSTEP ═════════════════════
function cinderstep(g, dmg, base) {
  const p = g.player;
  const dir = g.aimDir.clone().setY(0).normalize();
  const from = p.pos.clone();
  const D = 10, T = 0.24;
  // cleanse + commit
  p.slowT = 0; p.staggerT = 0;
  p.lockT = T + 0.03;
  p.iframes = Math.max(p.iframes, T + 0.2);
  p.ch.animator.play('dodgeF', { restart: true, duration: T + 0.22 });
  p.ch.rig.pop(-0.25);
  g.sfx('fire_dash');
  g.vfx.particles.burst('smoke', _v.set(from.x, 0.8, from.z), 10, { color: 0x3a2a22, intensity: 1, speed: [1.5, 3.5], size: [1.2, 2], life: [0.7, 1.1], radius: 0.8 });
  fireBurst(g, from, 0.8, { smoke: false, light: true });
  const trail = new EmberTrail(g, { dps: dmg * 0.7, life: 4, radius: 1.35, scorch: 1, base });
  const hit = new Set();
  let t = 0, last = 0;
  g.abilities.add({
    update(dt) {
      t += dt;
      const k = Math.min(1, t / T);
      const e = 1 - Math.pow(1 - k, 2.2);
      const x = from.x + dir.x * D * e, z = from.z + dir.z * D * e;
      p.pos.x = x; p.pos.z = z;
      // heat streak: flames + smoke wake + sparks
      for (let i = 0; i < 4; i++) emit(g, 'stream', x + (Math.random() - 0.5) * 0.8, 0.3 + Math.random() * 1.8, z + (Math.random() - 0.5) * 0.8, Math.random() < 0.35 ? HOT : FIRE, 2.6, 0.7, 0.35, 1.2, 0.15);
      emit(g, 'smoke', x, 0.6 + Math.random(), z, 0x3a2a22, 1, 1.2, 0.8, 0.6, 0.4);
      // ember patches every ~1.1 units
      if (D * e - last > 1.1) { last = D * e; trail.add(_v.set(x, 0, z)); }
      for (const en of g.enemies) {
        if (!en.alive || en.spawnT > 0 || hit.has(en)) continue;
        if (Math.hypot(en.pos.x - x, en.pos.z - z) < 1.7 + en.radius) {
          hit.add(en);
          // shoved to the side of the dash line
          const side = (en.pos.x - x) * dir.z - (en.pos.z - z) * dir.x >= 0 ? 1 : -1;
          g.damageEnemy(en, dmg, { ...base, dir: new THREE.Vector3(dir.z * side, 0, -dir.x * side), knock: 4, scorch: 2 });
          fireBurst(g, en.pos, 0.55, { smoke: false, rings: false, light: false });
        }
      }
      if (k >= 1) {
        trail.add(_v.set(x, 0, z));
        fireBurst(g, p.pos, 0.9, { smoke: true });
        g.vfx.ring(p.pos, FIRE, 0.3, 3.2, 0.35);
        return false;
      }
      return true;
    },
    dispose() {},
  });
}

// ═════════════════════ 2. IGNITION PULSE ═════════════════════
function ignitionPulse(g, dmg, base, { s }) {
  const p = g.player;
  const aim = g.clampedAim(24);
  // lock onto the most scorched enemy near the cursor
  let best = null, bs = -1;
  for (const e of g.enemies) {
    if (!e.alive || e.spawnT > 0) continue;
    const d = Math.hypot(e.pos.x - aim.x, e.pos.z - aim.z);
    if (d > 4) continue;
    const sc = (e.scorch || 0) * 2 - d;
    if (sc > bs) { bs = sc; best = e; }
  }
  const c = best ? new THREE.Vector3(best.pos.x, 0, best.pos.z) : aim;
  const R = 6.5;
  const per = (s.perStack || 60) * scale(s, dmg);
  const from = g.castOrigin(g.aimDir);
  boltFx(g.fx, from, _v.set(c.x, 1.2, c.z), HOT, 0.2, 0.16);
  boltFx(g.fx, from, _w.set(c.x, 1.2, c.z), FIRE, 0.3, 0.3);
  g.vfx.ring(c, HOT, 0.4, R, 0.3);
  g.vfx.particles.burst('gather', _v.set(c.x, 1, c.z), 40, { color: HOT, intensity: 3, speed: [-R * 2.4, -R * 1.6], size: [0.1, 0.2], life: [0.18, 0.22], radius: R });
  sequence(g, [[0.16, () => {
    const targets = within(g, c, R).sort((a, b) => Math.hypot(a.pos.x - c.x, a.pos.z - c.z) - Math.hypot(b.pos.x - c.x, b.pos.z - c.z));
    let consumed = 0;
    fireBurst(g, c, 2);
    g.vfx.ring(c, FIRE, 0.5, R * 1.15, 0.5, 0.2);
    g.shake = Math.min(1.4, g.shake + 0.45);
    g.sfx('fire_ignite');
    targets.forEach((e, i) => {
      const stacks = e.scorch || 0;
      consumed += stacks;
      e.scorch = 0;
      // chain of detonations rippling outward from the target
      sequence(g, [[i * 0.045, () => {
        if (!e.alive) return;
        boltFx(g.fx, _v.set(c.x, 1.1, c.z), _w.set(e.pos.x, 1.1, e.pos.z), HOT, 0.16, 0.08);
        fireBurst(g, e.pos, 0.7 + stacks * 0.14, { smoke: stacks >= 4, rings: stacks >= 3, light: stacks >= 5 });
        if (stacks > 0) g.floatText(_v.set(e.pos.x, e.height + 0.9, e.pos.z), `IGNITE ×${stacks}`, '#ffb040', 15 + stacks);
        g.damageEnemy(e, dmg + per * stacks, { ...base, dir: dirTo(c, e), knock: 2 + stacks * 0.5, heavy: stacks >= 6, scorch: 1 });
      }]]);
    });
    if (targets.length) g.hitstop(0.05);
    const refund = Math.min(45, consumed * 3);
    if (refund > 0) {
      p.mana = Math.min(p.maxMana, p.mana + refund);
      g.floatText(_v.set(p.pos.x, 3, p.pos.z), `+${refund} mana`, '#7fc8ff', 15);
    }
  }]]);
}

// ═════════════════════ 3. SEARING ARC ═════════════════════
function searingArc(g, dmg, base, { s }) {
  const p = g.player;
  const dir = g.aimDir.clone().setY(0).normalize();
  const c = p.pos.clone();
  const R = 12, half = 1.05;
  crescent(g, c, dir, R, half, { life: 0.4, y: 1.05 });
  crescent(g, c, dir, R * 0.72, half * 0.92, { life: 0.32, y: 1.4, flip: true, color: HOT, core: WHITE, tilt: 0.12 });
  g.vfx.lights.flash(_v.copy(c).addScaledVector(dir, 4), FIRE, { intensity: 60, distance: 14, duration: 0.3, y: 1.4 });
  g.shake = Math.min(1.2, g.shake + 0.35);
  sequence(g, [[0.06, () => {
    let n = 0;
    for (const e of g.enemies) {
      if (!e.alive || e.spawnT > 0 || !inCone(e, c, dir, R, half)) continue;
      n++;
      g.damageEnemy(e, dmg, { ...base, dir: dirTo(c, e), knock: s.knock || 5, shred: s.shred, scorch: 2 });
      g.vfx.particles.burst('stream', _v.set(e.pos.x, 1.1, e.pos.z), 8, { color: FIRE, intensity: 2.6, speed: [2, 5], size: [0.4, 0.7], life: [0.3, 0.5], radius: 0.4 });
    }
    if (n) { g.hitstop(0.05); g.sfx('fire_hit'); }
  }]]);
}

// ═════════════════════ 4. BRIMSTONE CAGE ═════════════════════
class BrimstoneCage {
  constructor(g, dmg, base, s) {
    this.g = g; this.dmg = dmg; this.base = base; this.t = 0; this.tick = 0;
    this.dur = s.duration || 3.5;
    const c = this.c = g.clampedAim(22);
    const R = this.R = 6.5;
    this.rockMat = lavaRockMaterial();
    this.grp = new THREE.Group();
    this.grp.position.set(c.x, 0, c.z);
    this.rocks = [];
    const N = 16;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 + Math.random() * 0.12;
      const m = new THREE.Mesh(G('dodeca', 1, 0), this.rockMat);
      const sc = 0.75 + Math.random() * 0.55;
      m.scale.set(sc, sc * (1.6 + Math.random() * 1.1), sc);
      m.position.set(Math.cos(a) * R, -3, Math.sin(a) * R);
      m.rotation.set((Math.random() - 0.5) * 0.4, Math.random() * 6, (Math.random() - 0.5) * 0.4);
      m.castShadow = true;
      this.grp.add(m);
      this.rocks.push({ m, a, delay: (i % 4) * 0.04 + Math.random() * 0.05, top: sc * 0.6 });
    }
    // fire wall (open cylinder with the beam shader) + burning floor
    this.wallMat = energyBeamMaterial({ color: FIRE, streak: HOT, intensity: 2.2, streakIntensity: 3, speed: 2.2, opacity: 0 });
    this.wall = new THREE.Mesh(G('cyl', 1, 1, 1, 64, 1, true), this.wallMat);
    this.wall.scale.set(R, 4.2, R);
    this.wall.position.y = 2.1;
    this.floorMat = energyDiscMaterial({ color: DEEP, edge: FIRE, intensity: 0.7, edgeIntensity: 2.2, spin: 0.4, speed: 1, opacity: 0 });
    const floor = new THREE.Mesh(G('circle', 1, 48), this.floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.05;
    floor.scale.setScalar(R);
    this.grp.add(this.wall, floor);
    g.scene.add(this.grp);
    // everything inside at the moment of casting is imprisoned
    this.trapped = new Set(within(g, c, R));
    for (const e of this.trapped) g.damageEnemy(e, dmg, { ...base, stun: 0.6, dir: dirTo(c, e) });
    g.vfx.ring(c, HOT, R * 0.2, R * 1.1, 0.4);
    fireBurst(g, c, 1.4, { rings: false });
    g.shake = Math.min(1.4, g.shake + 0.55);
    g.sfx('fire_cage');
  }

  update(dt) {
    const { g, c, R } = this;
    this.t += dt;
    syncLava(g, this.rockMat);
    const fade = Math.min(1, this.t / 0.25) * Math.min(1, (this.dur - this.t) / 0.2 + 0.0001);
    this.wallMat.userData.uOpacity.value = 0.85 * fade;
    this.floorMat.userData.uOpacity.value = 0.55 * fade;
    for (const r of this.rocks) {
      const k = Math.max(0, Math.min(1, (this.t - r.delay) / 0.22));
      const e = k < 1 ? 1 - Math.pow(1 - k, 3) * Math.cos(k * 5) : 1; // overshoot as it bursts up
      r.m.position.y = -3 + 3.4 * e + Math.sin(this.t * 3 + r.a) * 0.03;
      if (k > 0 && k < 1 && Math.random() < 0.5) emit(g, 'smoke', c.x + Math.cos(r.a) * R, 0.4, c.z + Math.sin(r.a) * R, 0x3a2a22, 1, 1.4, 0.8, 1.2, 0.4);
    }
    // flames licking up the wall
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * Math.PI * 2;
      emit(g, 'stream', c.x + Math.cos(a) * R, 0.2 + Math.random() * 1.5, c.z + Math.sin(a) * R, Math.random() < 0.3 ? HOT : FIRE, 2.4 * fade, 0.8, 0.5, 2.2, 0.2);
    }
    // the prison: trapped enemies cannot leave, outsiders cannot get in
    for (const e of g.enemies) {
      if (!e.alive || e.spawnT > 0) continue;
      const dx = e.pos.x - c.x, dz = e.pos.z - c.z;
      const d = Math.hypot(dx, dz) || 0.001;
      if (this.trapped.has(e)) {
        const max = R - e.radius - 0.35;
        if (d > max) { e.pos.x = c.x + (dx / d) * max; e.pos.z = c.z + (dz / d) * max; }
      } else {
        const min = R + e.radius + 0.35;
        if (d < min) { e.pos.x = c.x + (dx / d) * min; e.pos.z = c.z + (dz / d) * min; }
      }
    }
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.25;
      this.odd = !this.odd;
      for (const e of this.trapped) if (e.alive) g.damageEnemy(e, this.dmg * 0.25, { ...this.base, dot: true, scorch: this.odd ? 1 : 0 });
    }
    if (this.t >= this.dur) {
      // the cage erupts outward
      for (let i = 0; i < this.rocks.length; i += 2) {
        const r = this.rocks[i];
        fireBurst(g, _v.set(c.x + Math.cos(r.a) * R, 0.8, c.z + Math.sin(r.a) * R), 0.9, { rings: false, light: i % 4 === 0 });
      }
      fireBurst(g, c, 2.2);
      g.aoe(c, R + 0.5, this.dmg * 2.6, { ...this.base, knock: 9, heavy: true, scorch: 2 });
      g.shake = Math.min(1.6, g.shake + 0.7);
      g.hitstop(0.06);
      g.sfx('fire_explode');
      return false;
    }
    return true;
  }

  dispose() { this.g.scene.remove(this.grp); this.rockMat.dispose(); this.wallMat.dispose(); this.floorMat.dispose(); }
}

// ═════════════════════ 5. ASHEN AEGIS ═════════════════════
class AshenAegis {
  constructor(g, dmg, base, s) {
    this.g = g; this.dmg = dmg; this.base = base; this.t = 0;
    this.dur = s.duration || 9;
    const p = g.player;
    p.aegis?.owner.end(true);
    this.max = this.hp = Math.round(p.maxHp * 0.45 * (1 + 0.1 * (scale(s, dmg) - 1)));
    this.retaliateT = 0;
    this.shellMat = energyOrbMaterial({ color: FIRE, core: HOT, intensity: 1.5, coreIntensity: 0.25, power: 2.4, scroll: 1.6, opacity: 0, shared: false });
    this.shell = new THREE.Mesh(G('sphere', 1, 32, 20), this.shellMat);
    this.rockMat = lavaRockMaterial();
    this.grp = new THREE.Group();
    this.grp.add(this.shell);
    this.cinders = [];
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(G('dodeca', 0.2, 0), this.rockMat);
      this.grp.add(m);
      this.cinders.push({ m, a: (i / 12) * Math.PI * 2, y: 0.4 + (i % 3) * 0.85, r: 1.45 + (i % 2) * 0.25, s: 2.2 + (i % 3) * 0.6 });
    }
    g.scene.add(this.grp);
    this.pulse = 1;
    p.aegis = { owner: this, absorb: (d, o) => this.absorb(d, o) };
    g.vfx.ring(p.pos, HOT, 0.3, 3.5, 0.4);
    fireBurst(g, _v.set(p.pos.x, 1.2, p.pos.z), 0.9, { smoke: false });
    g.floatText(_v.set(p.pos.x, 3.1, p.pos.z), `Aegis ${this.hp}`, '#ffb040', 16);
    g.sfx('fire_shield');
  }

  absorb(d, o) {
    const g = this.g, p = g.player;
    const a = Math.min(this.hp, d);
    this.hp -= a;
    this.pulse = 1;
    g.floatText(_v.set(p.pos.x, 2.4, p.pos.z), `(${Math.round(a)})`, '#ffb040', 13);
    // melee attacker close by: the cinders lash out
    if (o?.from && !o.dot && this.retaliateT <= 0 && Math.hypot(o.from.x - p.pos.x, o.from.z - p.pos.z) < 4.2) {
      this.retaliateT = 0.25;
      for (const e of within(g, p.pos, 3.8)) {
        g.damageEnemy(e, this.dmg, { ...this.base, dir: dirTo(p.pos, e), knock: 8, scorch: 2, heavy: true });
        fireBurst(g, e.pos, 0.75, { smoke: false, rings: false });
      }
      g.vfx.ring(p.pos, FIRE, 0.5, 4, 0.3);
      g.sfx('fire_ignite');
    }
    if (this.hp <= 0) this.end(false);
    return d - a;
  }

  end(quiet) {
    if (this.done) return;
    this.done = true;
    const g = this.g, p = g.player;
    if (p.aegis?.owner === this) p.aegis = null;
    if (!quiet) {
      // shattering: a nova of cinders
      fireBurst(g, _v.set(p.pos.x, 1.2, p.pos.z), 1.6);
      g.nova(p.pos, 5.5, this.dmg * 1.4, { ...this.base, knock: 9, scorch: 2, heavy: true });
    }
  }

  update(dt) {
    const g = this.g, p = g.player;
    this.t += dt;
    this.retaliateT -= dt;
    if (this.t >= this.dur && !this.done) this.end(true);
    const out = this.done ? Math.max(0, 1 - (this.t - (this.endT ??= this.t)) / 0.3) : 1;
    syncLava(g, this.rockMat);
    this.pulse = Math.max(0, this.pulse - dt * 4);
    const k = Math.min(1, this.t / 0.2) * out;
    this.grp.position.set(p.pos.x, p.lift + (p.hover || 0), p.pos.z);
    this.shell.position.y = 1.25;
    this.shell.scale.setScalar(1.75 * (0.6 + 0.4 * k) * (1 + this.pulse * 0.08));
    this.shellMat.userData.uOpacity.value = (0.38 + this.pulse * 0.5 + (this.hp < this.max * 0.25 ? Math.sin(this.t * 30) * 0.15 : 0)) * k;
    for (const c of this.cinders) {
      const a = c.a + this.t * c.s;
      c.m.position.set(Math.cos(a) * c.r * k, c.y, Math.sin(a) * c.r * k);
      c.m.rotation.set(this.t * 3, this.t * 2, 0);
      if (Math.random() < 0.25) emit(g, 'stream', p.pos.x + c.m.position.x, c.y, p.pos.z + c.m.position.z, Math.random() < 0.4 ? HOT : FIRE, 2.2 * k, 0.35, 0.3, 0.6, 0.05);
    }
    return out > 0;
  }

  dispose() { this.end(true); this.g.scene.remove(this.grp); this.shellMat.dispose(); this.rockMat.dispose(); }
}

// ═════════════════════ 6. HELLFIRE LANCE ═════════════════════
const CHANNEL = 1.5;
const LANCE_LEN = 46;

class HellfireLance {
  constructor(g, dmg, base) {
    this.g = g; this.dmg = dmg; this.base = base; this.t = 0; this.phase = 'channel';
    const p = g.player;
    p.castLockT = CHANNEL + 0.15;
    p.slowT = CHANNEL;
    p.ch.animator.playUpper('channel', { fade: 0.12 });
    this.dir = g.aimDir.clone().setY(0).normalize();
    // white-hot core gathering at the hand
    this.orbMat = energyOrbMaterial({ color: HOT, core: WHITE, intensity: 3.2, coreIntensity: 5, power: 1.4, scroll: 3, shared: false });
    this.orb = new THREE.Mesh(G('sphere', 1, 20, 14), this.orbMat);
    this.orbGlow = makeGlow(FIRE, 3, 1);
    // aiming line on the ground (thin, flickering)
    this.lineMat = additive(FIRE, 1.6, 0);
    this.line = new THREE.Mesh(G('rectz'), this.lineMat);
    this.line.position.y = 0.07;
    g.scene.add(this.orb, this.orbGlow, this.line);
    this.acc = 0;
    g.sfx('fire_charge', { dur: CHANNEL });
  }

  update(dt) {
    const g = this.g, p = g.player;
    this.t += dt;
    if (this.phase === 'channel') {
      if (g.state === 'dead') return false;
      this.dir.copy(g.aimDir).setY(0).normalize();
      const k = Math.min(1, this.t / CHANNEL);
      const o = g.castOrigin(this.dir).addScaledVector(this.dir, 0.4);
      this.orb.position.copy(o);
      this.orb.scale.setScalar(0.12 + 0.5 * k * k + Math.sin(this.t * 40) * 0.03 * k);
      this.orbGlow.position.copy(o);
      this.orbGlow.scale.setScalar(1.5 + 5 * k);
      this.line.position.set(p.pos.x, 0.07, p.pos.z);
      this.line.rotation.y = Math.atan2(this.dir.x, this.dir.z);
      this.line.scale.set(0.12 + k * 0.5, 1, LANCE_LEN);
      this.lineMat.opacity = (0.25 + 0.35 * k) * (0.75 + 0.25 * Math.sin(this.t * 30));
      // heat converging on the hand, faster as it charges
      this.acc += dt * (20 + 50 * k);
      while (this.acc >= 1) {
        this.acc -= 1;
        const a = Math.random() * Math.PI * 2, b = Math.random() * Math.PI - Math.PI / 2, r = 1.6 + Math.random() * 1.5;
        _v.set(o.x + Math.cos(a) * Math.cos(b) * r, o.y + Math.sin(b) * r, o.z + Math.sin(a) * Math.cos(b) * r);
        g.vfx.particles.burst('gather', o, 1, { color: Math.random() < 0.5 ? HOT : FIRE, intensity: 3, speed: [-r * 4.5, -r * 4], size: [0.08, 0.16], life: [0.2, 0.24], radius: r });
      }
      if (Math.random() < dt * 8) g.vfx.ring(p.pos, k > 0.7 ? HOT : FIRE, 2.6 - k, 0.4, 0.25, 0.1);
      if (Math.floor(this.t * 6) !== Math.floor((this.t - dt) * 6)) g.vfx.lights.flash(o, FIRE, { intensity: 12 + 30 * k, distance: 6, duration: 0.2, y: o.y });
      if (this.t >= CHANNEL) this.fire();
      return true;
    }
    // the lance: blinding flash that narrows and fades
    const k = Math.min(1, (this.t - CHANNEL) / 0.55);
    const w = (1 - k) * (1 - k);
    this.outer.scale.set(1.6 * (0.6 + w), LANCE_LEN, 1.6 * (0.6 + w));
    this.inner.scale.set(0.55 * (0.4 + w), LANCE_LEN, 0.55 * (0.4 + w));
    this.outerMat.userData.uOpacity.value = w;
    this.innerMat.opacity = w;
    this.scarMat.opacity = Math.max(0, 0.9 - (this.t - CHANNEL) / 2.4);
    if (k < 0.6) {
      for (let i = 0; i < 4; i++) {
        _v.copy(this.from).addScaledVector(this.fdir, Math.random() * LANCE_LEN);
        g.vfx.particles.burst('zaps', _v, 1, { color: Math.random() < 0.5 ? WHITE : HOT, intensity: 3, speed: [3, 7], size: [0.05, 0.1], life: [0.15, 0.3], radius: 0.8 });
      }
    }
    return this.scarMat.opacity > 0;
  }

  fire() {
    const g = this.g, p = g.player;
    this.phase = 'fire';
    g.scene.remove(this.orb, this.orbGlow, this.line);
    p.ch.animator.playUpper('castShoot', { duration: 0.45 });
    const dir = this.fdir = this.dir.clone();
    const from = this.from = g.castOrigin(dir).addScaledVector(dir, 0.3);
    const mid = _v.copy(from).addScaledVector(dir, LANCE_LEN / 2);
    this.outerMat = energyOrbMaterial({ color: FIRE, core: HOT, intensity: 3, coreIntensity: 4, power: 1, scroll: 6, shared: false });
    this.innerMat = additive(WHITE, 4);
    this.outer = new THREE.Mesh(G('cyl', 1, 1, 1, 20, 1, true), this.outerMat);
    this.inner = new THREE.Mesh(G('cyl', 1, 1, 1, 12, 1, true), this.innerMat);
    for (const m of [this.outer, this.inner]) {
      m.position.copy(mid);
      m.quaternion.setFromUnitVectors(UP, dir);
      g.scene.add(m);
    }
    // molten scar burnt into the ground
    this.scarMat = additive(DEEP, 1.6, 0.9);
    this.scar = new THREE.Mesh(G('rectz'), this.scarMat);
    this.scar.position.set(p.pos.x, 0.06, p.pos.z);
    this.scar.rotation.y = Math.atan2(dir.x, dir.z);
    this.scar.scale.set(1.4, 1, LANCE_LEN);
    g.scene.add(this.scar);
    // damage: everything on the line, resistance ignored (bosses take more)
    let n = 0;
    for (const e of g.enemies) {
      if (!e.alive || e.spawnT > 0) continue;
      if (segDist(e.pos, from, dir, LANCE_LEN) < 1.5 + e.radius) {
        n++;
        g.damageEnemy(e, this.dmg * (e.isBoss ? 1.4 : 1), { ...this.base, dir, knock: 4, heavy: true, scorch: 3 });
        fireBurst(g, e.pos, 0.8, { smoke: false, rings: false, light: false });
      }
    }
    for (let i = 1; i <= 3; i++) g.vfx.lights.flash(_w.copy(from).addScaledVector(dir, (LANCE_LEN / 4) * i), HOT, { intensity: 90, distance: 14, duration: 0.35, y: 1.3 });
    g.vfx.muzzle('fire', from, 2.6);
    fireBurst(g, _w.copy(from).addScaledVector(dir, LANCE_LEN).setY(0.8), 1.4, { light: false });
    p.kb.apply(dir.clone().negate(), 1.4, 0.2); // recoil
    g.shake = Math.min(1.8, g.shake + 0.9);
    g.hitstop(n ? 0.09 : 0.04);
    g.sfx('fire_beam');
  }

  dispose() {
    const g = this.g;
    g.scene.remove(this.orb, this.orbGlow, this.line);
    this.orbMat.dispose(); this.lineMat.dispose();
    if (this.outer) { g.scene.remove(this.outer, this.inner, this.scar); this.outerMat.dispose(); this.innerMat.dispose(); this.scarMat.dispose(); }
  }
}

// ═════════════════════ 7. PYREBOUND CYCLONE (also used by the Union) ═════════════════════
export class FireCyclone {
  /** o: { pos, dmg (per tick), base, duration, radius, hunt, vel, scale } */
  constructor(g, o) {
    this.g = g; this.o = o; this.t = 0; this.tick = 0; this.retarget = 0;
    this.pos = o.pos.clone().setY(0);
    this.vel = o.vel ? o.vel.clone() : new THREE.Vector3();
    this.R = o.radius ?? 6.5;
    const S = o.scale ?? 1;
    this.grp = new THREE.Group();
    this.funnels = [];
    const layers = [[2.3, 6.5, 1, FIRE, 5], [1.6, 7.4, -1.6, HOT, 7], [0.95, 8.2, 2.3, WHITE, 9]];
    for (const [r, h, spin, col, scroll] of layers) {
      const mat = energyOrbMaterial({ color: col === WHITE ? HOT : FIRE, core: col, intensity: 2.2, coreIntensity: 3, power: 1.2, scroll, opacity: 0, side: THREE.DoubleSide, shared: false });
      const m = new THREE.Mesh(G('cyl', 1, 0.22, 1, 28, 1, true), mat);
      m.scale.set(r * S, h * S, r * S);
      m.position.y = (h * S) / 2;
      this.grp.add(m);
      this.funnels.push({ m, mat, spin });
    }
    this.discMat = energyDiscMaterial({ color: DEEP, edge: FIRE, intensity: 0.9, edgeIntensity: 1.8, spin: 2, speed: 1.5, opacity: 0 });
    const disc = new THREE.Mesh(G('circle', 1, 40), this.discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.05;
    disc.scale.setScalar(this.R * 0.8);
    this.grp.add(disc);
    this.grp.position.copy(this.pos);
    g.scene.add(this.grp);
    fireBurst(g, this.pos, 1.1 * S);
    g.sfx('fire_inferno', { dur: Math.min(6, o.duration || 4) });
  }

  update(dt) {
    const { g, o } = this;
    this.t += dt;
    const dur = o.duration;
    const fade = Math.min(1, this.t / 0.3) * Math.min(1, (dur - this.t) / 0.3);
    // roving: hunt the nearest undead, else keep drifting
    this.retarget -= dt;
    if (o.hunt && this.retarget <= 0) {
      this.retarget = 0.4;
      let best = null, bd = 16;
      for (const e of g.enemies) {
        if (!e.alive || e.spawnT > 0) continue;
        const d = Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z);
        if (d < bd) { bd = d; best = e; }
      }
      this.target = best;
    }
    if (this.target?.alive) {
      _v.set(this.target.pos.x - this.pos.x, 0, this.target.pos.z - this.pos.z);
      const d = _v.length();
      if (d > 0.5) this.vel.lerp(_v.multiplyScalar((o.speed ?? 5.5) / d), Math.min(1, dt * 3));
      else this.vel.multiplyScalar(1 - Math.min(1, dt * 4));
    }
    this.pos.addScaledVector(this.vel, dt);
    const r = Math.hypot(this.pos.x, this.pos.z), maxR = 44;
    if (r > maxR) { this.pos.x *= maxR / r; this.pos.z *= maxR / r; this.vel.multiplyScalar(-0.5); }
    this.grp.position.set(this.pos.x, 0, this.pos.z);
    for (const f of this.funnels) {
      f.m.rotation.y += dt * f.spin * 6;
      f.mat.userData.uOpacity.value = 0.75 * fade;
    }
    this.discMat.userData.uOpacity.value = 0.6 * fade;
    // spiral flames climbing the funnel
    const S = o.scale ?? 1;
    for (let i = 0; i < 6; i++) {
      const h = Math.random() * 7 * S;
      const a = this.t * 9 + i * 1.05 + h * 0.6;
      const rr = (0.4 + h * 0.3) * S;
      emit(g, 'stream', this.pos.x + Math.cos(a) * rr, h, this.pos.z + Math.sin(a) * rr, i % 3 === 0 ? HOT : FIRE, 2.6 * fade, (0.5 + h * 0.08) * S, 0.35, 1.5, 0.1);
    }
    if (Math.random() < 0.6) emit(g, 'smoke', this.pos.x, 0.4, this.pos.z, 0x3a2a22, 0.8, 1.6, 0.9, 2.5, this.R * 0.5);
    // pull everything in
    for (const e of g.enemies) {
      if (!e.alive || e.spawnT > 0) continue;
      const dx = this.pos.x - e.pos.x, dz = this.pos.z - e.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > this.R * 1.4 || d < 0.6) continue;
      const k = 9 * dt * (e.isBoss ? 0.1 : 1) * Math.min(1, d / 2);
      e.pos.x += (dx / d) * k;
      e.pos.z += (dz / d) * k;
    }
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.25;
      for (const e of within(g, this.pos, this.R * 0.7)) {
        const core = Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z) < 2.6 + e.radius;
        // in the core: interrupted (cancels attacks mid-swing)
        g.damageEnemy(e, o.dmg, { ...o.base, dot: !core, stun: core ? 0.35 : 0, scorch: core ? 1 : 0 });
      }
    }
    if (this.t >= dur) {
      fireBurst(g, this.pos, 1.8 * S);
      g.aoe(this.pos, this.R, o.dmg * 4, { ...o.base, knock: 8, heavy: true, scorch: 2 });
      g.shake = Math.min(1.4, g.shake + 0.5);
      g.sfx('fire_explode', { k: 0.8 });
      return false;
    }
    return true;
  }

  dispose() {
    this.g.scene.remove(this.grp);
    for (const f of this.funnels) f.mat.dispose();
    this.discMat.dispose();
  }
}

// ═════════════════════ ULT 1. SUNFALL DECREE ═════════════════════
const FALL = 2.5;

class SunfallDecree {
  constructor(g, dmg, base, s) {
    this.g = g; this.dmg = dmg; this.base = base; this.s = s; this.t = 0; this.hit = false;
    const c = this.c = g.clampedAim(24);
    const R = this.R = 13;
    g.cb.onUltimate?.({ name: s.name, icon: s.icon, css: '#ff8a2a' });
    g.veil('#ff8a2a', 0.8);
    g.sfx('boss'); g.sfx('fire_fall', { dur: FALL });
    this.objs = []; this.mats = [];
    // the decree: a burning sigil and a closing ring of judgement
    this.discMat = energyDiscMaterial({ color: FIRE, edge: HOT, intensity: 0.6, edgeIntensity: 2.4, spin: 0.5, speed: 1, opacity: 0 });
    this.add(this.flat(new THREE.Mesh(G('circle', 1, 64), this.discMat), R, 0.08), this.discMat);
    this.sigilMat = new THREE.MeshBasicMaterial({ map: sigilTexture(), color: new THREE.Color(HOT).multiplyScalar(1.8), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    this.sigil = this.add(this.flat(new THREE.Mesh(G('plane', 2, 2), this.sigilMat), R, 0.1), this.sigilMat);
    this.closeMat = additive(HOT, 2.4, 0);
    this.close = this.add(this.flat(new THREE.Mesh(G('ring', 0.97, 1, 96), this.closeMat), R * 1.8, 0.12), this.closeMat);
    // the star
    this.starMat = energyOrbMaterial({ color: HOT, core: WHITE, intensity: 4, coreIntensity: 6, power: 1.2, scroll: 1.5, shared: false });
    this.coronaMat = energyOrbMaterial({ color: FIRE, core: HOT, intensity: 2.4, coreIntensity: 0.5, power: 2.8, scroll: 3, opacity: 0.7, side: THREE.DoubleSide, shared: false });
    this.star = new THREE.Group();
    this.star.add(new THREE.Mesh(G('sphere', 2.6, 32, 24), this.starMat), new THREE.Mesh(G('sphere', 3.6, 32, 24), this.coronaMat), makeGlow(FIRE, 30, 1));
    this.add(this.star, this.starMat, this.coronaMat);
    this.from = new THREE.Vector3(c.x - 16, 62, c.z - 20);
    this.star.position.copy(this.from);
    this.trail = g.vfx.trail(this.star, 'fire', 5, 34);
  }

  flat(m, s, y) { m.rotation.x = -Math.PI / 2; m.position.set(this.c.x, y, this.c.z); m.scale.setScalar(s); return m; }
  add(o, ...mats) { this.g.scene.add(o); this.objs.push(o); this.mats.push(...mats); return o; }

  update(dt) {
    const { g, c, R } = this;
    this.t += dt;
    if (!this.hit) {
      const k = Math.min(1, this.t / FALL);
      this.discMat.userData.uOpacity.value = 0.25 + 0.6 * k;
      this.sigilMat.opacity = Math.min(1, this.t * 3) * (0.6 + 0.4 * Math.sin(this.t * (6 + k * 20)));
      this.sigil.rotation.z += dt * (0.4 + k * 3);
      this.close.scale.setScalar(R * (1.8 - 0.8 * k));
      this.closeMat.opacity = Math.min(1, this.t * 4);
      const e = Math.pow(k, 2.3);
      this.star.position.lerpVectors(this.from, _v.set(c.x, 1, c.z), e);
      this.star.rotation.y += dt * 2;
      this.star.scale.setScalar(0.7 + 0.5 * k);
      // the star sheds flame as it falls
      for (let i = 0; i < 6; i++) emit(g, 'stream', this.star.position.x + (Math.random() - 0.5) * 4, this.star.position.y + (Math.random() - 0.5) * 4, this.star.position.z + (Math.random() - 0.5) * 4, Math.random() < 0.4 ? HOT : FIRE, 3, 2.2, 0.5, 3, 1);
      // the ground starts to burn under it
      if (Math.random() < k) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R;
        emit(g, 'stream', c.x + Math.cos(a) * r, 0.2, c.z + Math.sin(a) * r, FIRE, 2.4 * k, 1, 0.5, 2.5, 0.2);
      }
      if (Math.floor(this.t * 8) !== Math.floor((this.t - dt) * 8)) g.vfx.lights.flash(this.star.position, FIRE, { intensity: 40 + 160 * k, distance: 20 + 20 * k, duration: 0.2, y: this.star.position.y });
      g.shake = Math.max(g.shake, k * 0.35);
      if (k >= 1) this.impact();
      return true;
    }
    const k = Math.min(1, (this.t - FALL) / 0.9);
    for (const m of [this.discMat]) m.userData.uOpacity.value = 0.85 * (1 - k);
    this.sigilMat.opacity = 1 - k;
    this.closeMat.opacity = 0;
    if (Math.random() < 0.5) emit(g, 'smoke', c.x + (Math.random() - 0.5) * R, 2 + this.t * 2, c.z + (Math.random() - 0.5) * R, 0x2a1c16, 1, 4, 1.4, 4, 2);
    return k < 1;
  }

  impact() {
    const { g, c, R } = this;
    this.hit = true;
    g.scene.remove(this.star);
    g.vfx.endTrail(this.trail);
    cine(g, 0.45, 0.15, 0.9);
    g.hitstop(0.16);
    g.shake = 2;
    g.canvasFilter('brightness(1.9) saturate(1.5)');
    during(g, 0.6, (t, k) => g.canvasFilter(`brightness(${(1.9 - 0.9 * k).toFixed(2)}) saturate(${(1.5 - 0.5 * k).toFixed(2)})`), () => { g.canvasFilter(''); g.veil(null, 0); });
    pillarFx(g.fx, c, HOT, 6, 46, 1.3);
    pillarFx(g.fx, c, WHITE, 2.5, 50, 0.8);
    fireBurst(g, c, 4.5);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2, r = R * (0.45 + Math.random() * 0.45);
      sequence(g, [[0.04 + i * 0.03, () => fireBurst(g, _v.set(c.x + Math.cos(a) * r, 0.8, c.z + Math.sin(a) * r), 1.6, { light: i % 3 === 0 })]]);
    }
    g.vfx.ring(c, WHITE, 1, R * 1.5, 0.7);
    g.vfx.ring(c, HOT, 0.5, R * 1.2, 0.9, 0.2);
    g.vfx.ring(c, FIRE, 0.5, R * 1.9, 1.2, 0.3);
    g.vfx.lights.flash(c, HOT, { intensity: 400, distance: 50, duration: 1, y: 6 });
    let blinded = 0;
    for (const e of within(g, c, R)) {
      const d = Math.hypot(e.pos.x - c.x, e.pos.z - c.z);
      g.damageEnemy(e, this.dmg * (1 - 0.35 * (d / R)), { ...this.base, dir: dirTo(c, e), knock: 12, heavy: true, stun: 3, burn: 40, scorch: 4 });
      if (e.alive && blinded++ < 6) g.floatText(_v.set(e.pos.x, e.height + 1.2, e.pos.z), 'BLINDED', '#fff2a0', 15);
    }
    g.addZone({ ...this.base, pos: c.clone(), radius: R * 0.85, dps: this.dmg * 0.07, duration: 10, healPs: 0 });
    g.sfx('fire_explode', { k: 1.5 }); g.sfx('fire_inferno', { dur: 2.5 });
  }

  dispose() {
    const g = this.g;
    if (!this.hit) { g.vfx.endTrail(this.trail); g.veil(null, 0); g.canvasFilter(''); }
    for (const o of this.objs) g.scene.remove(o);
    for (const m of this.mats) m.dispose();
  }
}

// ═════════════════════ ULT 2. THRONE OF CINDERS ═════════════════════
class ThroneOfCinders {
  constructor(g, dmg, base, s) {
    this.g = g; this.dmg = dmg; this.base = base; this.s = s; this.t = 0; this.tick = 0;
    this.dur = s.duration || 15;
    this.R = 9;
    this.freeMana = true;
    const p = g.player;
    g.avatar?.finish?.();
    g.avatar = this;
    g.refreshGrimoire();
    g.cb.onUltimate?.({ name: s.name, icon: s.icon, css: '#ff8a2a', label: 'AVATAR' });
    g.sfx('fire_transform'); g.sfx('fire_inferno', { dur: 6 });
    // ascension: lift, flames climb the body, the domain bursts outward
    p.iframes = Math.max(p.iframes, 1.2);
    cine(g, 0.7, 0.25, 0.85);
    p.burning.request('throne', 0.8, 0.8);
    p.ch.animator.playUpper('castRaise', { duration: 1 });
    pillarFx(g.fx, p.pos, FIRE, 2.2, 24, 1.1);
    g.vfx.ring(p.pos, HOT, 0.4, this.R * 1.2, 0.7);
    fireBurst(g, _v.set(p.pos.x, 1.2, p.pos.z), 2);
    g.nova(p.pos, this.R, dmg * 2, { ...base, knock: 10, heavy: true, scorch: 3 });
    // domain
    this.discMat = energyDiscMaterial({ color: DEEP, edge: FIRE, intensity: 0.8, edgeIntensity: 2.6, spin: 0.25, speed: 0.6, opacity: 0 });
    this.disc = new THREE.Mesh(G('circle', 1, 64), this.discMat);
    this.disc.rotation.x = -Math.PI / 2;
    this.sigilMat = new THREE.MeshBasicMaterial({ map: sigilTexture(), color: new THREE.Color(FIRE).multiplyScalar(1.6), transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    this.sigil = new THREE.Mesh(G('plane', 2, 2), this.sigilMat);
    this.sigil.rotation.x = -Math.PI / 2;
    // four molten spires orbiting the avatar: the throne's guard
    this.rockMat = lavaRockMaterial();
    this.spires = [0, 1, 2, 3].map((i) => {
      const m = new THREE.Mesh(G('oct', 1, 0), this.rockMat);
      m.scale.set(0.35, 0.9, 0.35);
      g.scene.add(m);
      return { m, a: (i / 4) * Math.PI * 2 };
    });
    g.scene.add(this.disc, this.sigil);
    this.head = p.ch.model.getObjectByName('head');
    this.hands = ['handslotr', 'handslotl'].map((n) => p.ch.model.getObjectByName(n)).filter(Boolean);
    g.toast('👑 Throne of Cinders — 15s: −40% cooldowns, Fire spells free.', 'boss');
  }

  modStats(st) { st.cdMult *= 0.6; st.dmgMult *= 1.35; }

  finish() {
    if (this.ended) return;
    this.ended = true;
    const g = this.g, p = g.player;
    if (g.avatar === this) g.avatar = null;
    p.burning.release('throne', 0.6);
    p.hover = 0;
    g.refreshGrimoire();
  }

  update(dt) {
    const g = this.g, p = g.player;
    this.t += dt;
    if (g.state === 'dead') { this.finish(); return false; }
    const fade = Math.min(1, this.t / 0.4) * Math.min(1, (this.dur - this.t) / 0.5);
    syncLava(g, this.rockMat);
    p.hover = (0.25 + Math.sin(this.t * 2.4) * 0.08) * fade;
    this.disc.position.set(p.pos.x, 0.06, p.pos.z);
    this.disc.scale.setScalar(this.R);
    this.discMat.userData.uOpacity.value = 0.55 * fade;
    this.sigil.position.set(p.pos.x, 0.09, p.pos.z);
    this.sigil.scale.setScalar(this.R * 0.95);
    this.sigil.rotation.z += dt * 0.5;
    this.sigilMat.opacity = 0.5 * fade;
    for (const sp of this.spires) {
      const a = sp.a + this.t * 1.6;
      sp.m.position.set(p.pos.x + Math.cos(a) * 2.2, 1.6 + Math.sin(this.t * 3 + sp.a) * 0.25 + p.hover, p.pos.z + Math.sin(a) * 2.2);
      sp.m.rotation.y += dt * 3;
      sp.m.scale.setScalar(fade);
      sp.m.scale.set(0.35 * fade, 0.9 * fade, 0.35 * fade);
      if (Math.random() < 0.6) emit(g, 'stream', sp.m.position.x, sp.m.position.y + 0.6, sp.m.position.z, Math.random() < 0.4 ? HOT : FIRE, 2.4 * fade, 0.55, 0.35, 1.5, 0.08);
    }
    // crown of fire + burning hands
    if (this.head) {
      this.head.getWorldPosition(_v);
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * Math.PI * 2;
        emit(g, 'stream', _v.x + Math.cos(a) * 0.32, _v.y + 0.45, _v.z + Math.sin(a) * 0.32, Math.random() < 0.45 ? HOT : FIRE, 2.8 * fade, 0.45, 0.35, 1.6, 0.04);
      }
    }
    for (const h of this.hands) {
      h.getWorldPosition(_v);
      emit(g, 'stream', _v.x, _v.y, _v.z, Math.random() < 0.4 ? HOT : FIRE, 2.6 * fade, 0.4, 0.3, 1.2, 0.08);
    }
    // embers rising across the domain
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * this.R;
      emit(g, 'stream', p.pos.x + Math.cos(a) * r, 0.15, p.pos.z + Math.sin(a) * r, i ? FIRE : HOT, 2.2 * fade, 0.5, 0.6, 1.8, 0.1);
    }
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.25;
      this.odd = !this.odd;
      for (const e of within(g, p.pos, this.R)) g.damageEnemy(e, this.dmg * 0.25, { ...this.base, dot: true, scorch: this.odd ? 1 : 0 });
    }
    if (this.t >= this.dur) {
      fireBurst(g, _v.set(p.pos.x, 1.2, p.pos.z), 1.8);
      g.nova(p.pos, this.R, this.dmg * 3, { ...this.base, knock: 8, scorch: 2 });
      this.finish();
      return false;
    }
    return true;
  }

  dispose() {
    this.finish();
    const g = this.g;
    g.scene.remove(this.disc, this.sigil);
    for (const sp of this.spires) g.scene.remove(sp.m);
    this.discMat.dispose(); this.sigilMat.dispose(); this.rockMat.dispose();
  }
}

// ═════════════════════ ULT 3. ASHEN OBLIVION ═════════════════════
const CONSUME = 1.05;

class AshenOblivion {
  constructor(g, dmg, base, s) {
    this.g = g; this.dmg = dmg; this.base = base; this.t = 0; this.done = false;
    const c = this.c = g.clampedAim(22);
    const R = this.R = 9;
    g.cb.onUltimate?.({ name: s.name, icon: s.icon, css: '#c0102a' });
    g.veil('#3a0008', 0.7);
    g.canvasFilter('saturate(0.3) contrast(1.2) brightness(0.95)');
    cine(g, 0.6, 0.3, 1.12);
    g.sfx('boss'); g.sfx('fire_charge', { dur: 1.4 });
    this.objs = []; this.mats = [];
    // black sigil
    this.sigilMat = new THREE.MeshBasicMaterial({ map: sigilTexture(), color: 0x000000, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    const sig = new THREE.Mesh(G('plane', 2, 2), this.sigilMat);
    sig.rotation.x = -Math.PI / 2;
    sig.position.set(c.x, 0.1, c.z);
    sig.scale.setScalar(R);
    this.sigil = this.own(sig, this.sigilMat);
    g.vfx.ring(c, 0xc0102a, 0.5, R, 0.6);
    // central column of black flame
    this.colMat = blackFlameMaterial({ ember: 0xd0182a, intensity: 2.6 });
    this.col = this.own(new THREE.Mesh(G('cyl', 1, 1.6, 1, 32, 1, true), this.colMat), this.colMat);
    this.col.position.set(c.x, 0, c.z);
    // black flames crawl onto every soul in reach
    this.flameMat = blackFlameMaterial({ ember: 0xd0182a, intensity: 2.2 });
    this.mats.push(this.flameMat);
    this.marks = within(g, c, R).map((e) => {
      const m = new THREE.Mesh(G('cyl', 0.7, 1, 1, 16, 1, true), this.flameMat);
      g.scene.add(m);
      this.objs.push(m);
      return { e, m };
    });
  }

  own(o, ...mats) { this.g.scene.add(o); this.objs.push(o); this.mats.push(...mats); return o; }

  update(dt) {
    const { g, c, R } = this;
    this.t += dt;
    const k = Math.min(1, this.t / CONSUME);
    if (!this.done) {
      this.sigilMat.opacity = Math.min(0.85, this.t * 2);
      this.sigil.rotation.z -= dt * (0.5 + k * 4);
      const h = 16 * (1 - Math.pow(1 - k, 3));
      this.col.scale.set(2.2 * (0.4 + 0.6 * k), Math.max(0.01, h), 2.2 * (0.4 + 0.6 * k));
      this.col.position.y = h / 2;
      for (const mk of this.marks) {
        const e = mk.e;
        mk.m.visible = e.alive;
        mk.m.position.set(e.pos.x, (e.height * 1.5 * k) / 2, e.pos.z);
        mk.m.scale.set(e.radius * 1.5, Math.max(0.01, e.height * 1.5 * k), e.radius * 1.5);
        if (Math.random() < 0.4) emit(g, 'smoke', e.pos.x, e.height * 0.8, e.pos.z, 0x080306, 1, 0.9, 0.7, 1.4, e.radius);
      }
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R;
        emit(g, 'smoke', c.x + Math.cos(a) * r, 0.3, c.z + Math.sin(a) * r, 0x050204, 1, 1.4, 1, 2.5, 0.3);
        emit(g, 'sparks', c.x + Math.cos(a) * r, 0.3, c.z + Math.sin(a) * r, 0xd0182a, 2.4, 0.08, 0.5, 4, 0.2);
      }
      if (k >= 1) this.consume();
      return true;
    }
    const f = Math.min(1, (this.t - CONSUME) / 0.7);
    this.colMat.userData.u.uOpacity.value = 1 - f;
    this.flameMat.userData.u.uOpacity.value = 1 - f;
    this.sigilMat.opacity = 0.85 * (1 - f);
    this.col.scale.x = this.col.scale.z = 2.2 * (1 + f * 1.5);
    return f < 1;
  }

  consume() {
    const { g, c, R } = this;
    const p = g.player;
    this.done = true;
    g.hitstop(0.14);
    g.shake = Math.min(2, g.shake + 1.2);
    g.vfx.lights.flash(c, 0xd0182a, { intensity: 260, distance: 30, duration: 0.7, y: 3 });
    g.vfx.ring(c, 0xd0182a, 0.5, R * 1.4, 0.7);
    g.vfx.ring(c, 0xff4a5a, 0.3, R * 0.9, 0.5, 0.2);
    g.vfx.particles.burst('smoke', _v.set(c.x, 1.5, c.z), 30, { color: 0x060205, intensity: 1, speed: [3, 9], size: [1.6, 3], life: [0.9, 1.6], radius: R * 0.5 });
    g.vfx.particles.burst('sparks', _v.set(c.x, 1.5, c.z), 60, { color: 0xff2a3a, intensity: 3, speed: [6, 16], size: [0.06, 0.14], life: [0.4, 0.9], radius: R * 0.4 });
    let kills = 0;
    for (const e of within(g, c, R + 1)) {
      const frac = Math.max(0, e.hp / e.maxHp);
      const before = e.alive;
      if (!e.isBoss && frac < 0.3) {
        // execute: whatever is left of it
        g.damageEnemy(e, e.hp + 1, { element: 'fire', heavy: true, dir: dirTo(c, e) });
        g.floatText(_v.set(e.pos.x, e.height + 1, e.pos.z), 'OBLITERATED', '#ff4a5a', 16);
      } else {
        // TRUE damage: scales up the lower their health
        g.damageEnemy(e, this.dmg * (1 + 2.5 * (1 - frac)), { element: 'fire', heavy: true, knock: 6, dir: dirTo(c, e), true: true });
      }
      g.vfx.particles.burst('smoke', _v.set(e.pos.x, 1.2, e.pos.z), 8, { color: 0x060205, intensity: 1, speed: [2, 5], size: [0.8, 1.4], life: [0.6, 1], radius: e.radius });
      g.vfx.particles.burst('flash', _v.set(e.pos.x, 1.2, e.pos.z), 1, { color: 0xff2a3a, intensity: 3, size: [2, 2.5], life: [0.15, 0.2], speed: [0, 0] });
      if (before && !e.alive) kills++;
    }
    if (kills) {
      p.mana = p.maxMana;
      g.floatText(_v.set(p.pos.x, 3.2, p.pos.z), 'MANA RESET', '#7fc8ff', 20);
      g.vfx.ring(p.pos, 0x7fc8ff, 0.3, 3, 0.4);
    }
    g.sfx('fire_explode', { k: 1.6 }); g.sfx('boss');
    sequence(g, [[0.5, () => { g.canvasFilter(''); g.veil(null, 0); }]]);
  }

  dispose() {
    const g = this.g;
    if (!this.done) { g.canvasFilter(''); g.veil(null, 0); }
    for (const o of this.objs) g.scene.remove(o);
    for (const m of this.mats) m.dispose();
  }
}

// ═════════════════════ registry ═════════════════════
export const CUSTOM_CASTS = {
  fire_cinderstep: (g, dmg, base) => cinderstep(g, dmg, base),
  fire_ignition_pulse: (g, dmg, base, o) => ignitionPulse(g, dmg, base, o),
  fire_searing_arc: (g, dmg, base, o) => searingArc(g, dmg, base, o),
  fire_brimstone_cage: (g, dmg, base, { s }) => g.abilities.add(new BrimstoneCage(g, dmg, base, s)),
  fire_ashen_aegis: (g, dmg, base, { s }) => g.abilities.add(new AshenAegis(g, dmg, base, s)),
  fire_hellfire_lance: (g, dmg, base) => g.abilities.add(new HellfireLance(g, dmg, base)),
  fire_pyrebound_cyclone: (g, dmg, base, { s }) => g.abilities.add(new FireCyclone(g, {
    pos: g.clampedAim(20), dmg: dmg * 0.25 * 4, base, duration: s.duration || 6, radius: 6.5, hunt: true,
  })),
  fire_molten_vanguard: (g, dmg, base, { s }) => summonGolem(g, dmg, base, s),
  fire_sunfall_decree: (g, dmg, base, { s }) => g.abilities.add(new SunfallDecree(g, dmg, base, s)),
  fire_throne_of_cinders: (g, dmg, base, { s }) => g.abilities.add(new ThroneOfCinders(g, dmg, base, s)),
  fire_ashen_oblivion: (g, dmg, base, { s }) => g.abilities.add(new AshenOblivion(g, dmg, base, s)),
};
