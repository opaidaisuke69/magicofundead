import * as THREE from 'three';
import { ELEMENTS } from '../grimoireData';
import { ELEMENT_VFX } from '../vfx/SkillVFX';
import { G, makeGlow, sharedStd, disposeObj, pillarFx, boltFx, spikeFx } from './fx';
import { energyOrbMaterial, energyDiscMaterial, energyBeamMaterial } from '../shaders/EnergyMaterials';
import { sigilTexture } from './GrimoireBook';
import { gsap } from '../vfx/VfxClock';
import { CAST_RANGE } from './spells';

/*
 * Spell archetypes added with the 20 grimoires (beam, orbit, wave, vortex, rain, turret,
 * time stop) and the ULTIMATE cinematics. Each active effect is an object with
 * update(dt, raw) -> alive and dispose(); the Abilities manager owns them.
 */

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();

const color = (el) => ELEMENTS[el]?.color ?? 0xffffff;
const pal = (el) => ELEMENT_VFX[el] ?? ELEMENT_VFX.fire;
const status = (s) => ({ element: s.element, burn: s.burn, slow: s.slow, stun: s.stun, freeze: s.freeze, knock: s.knock, leech: s.leech });

function addMat(hex, k = 2.4) {
  return new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
}

/** Projectile / drop body shaped by the element (blade, shard, rock, drop, ring, cube, orb). */
export function elementBody(el, size = 1) {
  const fx = pal(el);
  const kind = ELEMENTS[el]?.core || 'orb';
  const mat = energyOrbMaterial({ color: fx.main, core: fx.core, intensity: 2.6, coreIntensity: 3.4, power: 1.5, scroll: 1.6 });
  let m;
  switch (kind) {
    case 'blade': m = new THREE.Mesh(G('box', 0.16, 0.05, 1.3), mat); break;
    case 'shard': m = new THREE.Mesh(G('oct', 1, 0), mat); m.scale.set(0.45, 0.45, 1.6); break;
    case 'rock': m = new THREE.Mesh(G('dodeca', 0.9, 0), sharedStd(0x5a4632, { emissive: fx.main, emissiveIntensity: 0.5 })); break;
    case 'drop': m = new THREE.Mesh(G('sphere', 1, 14, 10), mat); m.scale.set(0.8, 0.8, 1.3); break;
    case 'ring': m = new THREE.Mesh(G('torus', 0.7, 0.16, 8, 20), mat); break;
    case 'cube': m = new THREE.Mesh(G('box', 1, 1, 1), mat); m.scale.setScalar(0.85); break;
    default: m = new THREE.Mesh(G('sphere', 1, 16, 12), mat); m.scale.setScalar(0.85);
  }
  const g = new THREE.Group();
  g.add(m);
  g.scale.setScalar(size);
  g.userData.body = m;
  g.userData.kind = kind;
  return g;
}

/** Distance from point to segment origin + dir * [0, len], on the ground plane. Returns [perp, along]. */
function segDist(p, o, dir, len) {
  const dx = p.x - o.x, dz = p.z - o.z;
  const along = Math.max(0, Math.min(len, dx * dir.x + dz * dir.z));
  const px = o.x + dir.x * along - p.x, pz = o.z + dir.z * along - p.z;
  return [Math.hypot(px, pz), along];
}

// ═══════════════ BEAM (also used by the Annihilation ultimate) ═══════════════
export class Beam {
  constructor(g, o) {
    this.g = g; this.o = o; this.t = 0; this.tick = 0;
    const fx = pal(o.element);
    this.grp = new THREE.Group();
    this.outerMat = energyOrbMaterial({ color: fx.main, core: fx.core, intensity: 2.6, coreIntensity: 3, power: 1.2, scroll: 4, shared: false });
    this.outer = new THREE.Mesh(G('cyl', 1, 1, 1, 20, 1, true), this.outerMat);
    this.inner = new THREE.Mesh(G('cyl', 1, 1, 1, 12, 1, true), addMat(0xffffff, 2.2));
    this.grp.add(this.outer, this.inner);
    this.startGlow = makeGlow(fx.main, o.width * 3, 1);
    this.endGlow = makeGlow(fx.main, o.width * 2.4, 1);
    g.scene.add(this.grp, this.startGlow, this.endGlow);
    this.base = Math.atan2(g.aimDir.x, g.aimDir.z);
    this.dir = new THREE.Vector3();
    this.origin = new THREE.Vector3();
    g.sfx('nova');
  }

  update(dt) {
    const { g, o } = this;
    this.t += dt;
    if (this.t >= o.duration) return false;
    const w = Math.min(1, this.t / 0.12) * Math.min(1, (o.duration - this.t) / 0.18);
    if (o.sweep) {
      const k = this.t / o.duration;
      const a = this.base + o.sweep[0] + (o.sweep[1] - o.sweep[0]) * (k * k * (3 - 2 * k));
      this.dir.set(Math.sin(a), 0, Math.cos(a));
    } else this.dir.copy(g.aimDir).setY(0).normalize();
    this.origin.copy(g.castOrigin(this.dir));
    if (o.ground) this.origin.y = 1.2;
    const len = o.length;
    _a.copy(this.origin).addScaledVector(this.dir, len / 2);
    this.grp.position.copy(_a);
    this.grp.quaternion.setFromUnitVectors(UP, this.dir);
    const r = o.width * 0.5 * w * (1 + Math.sin(this.t * 40) * 0.06);
    this.outer.scale.set(r, len, r);
    this.inner.scale.set(r * 0.35, len, r * 0.35);
    this.startGlow.position.copy(this.origin);
    this.startGlow.scale.setScalar(o.width * 3 * w);
    _b.copy(this.origin).addScaledVector(this.dir, len);
    this.endGlow.position.copy(_b);
    g.shake = Math.max(g.shake, (o.big ? 0.6 : 0.22) * w);
    // particles streaming along the beam
    const fx = pal(o.element);
    for (let i = 0; i < (o.big ? 4 : 2); i++) {
      const d = Math.random() * len;
      _a.copy(this.origin).addScaledVector(this.dir, d);
      g.vfx.particles.burst('zaps', _a, 1, { color: fx.main, intensity: 2.6, speed: [2, 5], size: [0.05, 0.1], life: [0.15, 0.3], radius: o.width * 0.4 });
    }
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.15;
      for (const e of g.enemies) {
        if (!e.alive || e.spawnT > 0) continue;
        const [perp] = segDist(e.pos, this.origin, this.dir, len);
        if (perp < o.width * 0.5 + e.radius) g.damageEnemy(e, o.dps * 0.15, { ...o.st, dir: this.dir, heavy: o.big });
      }
      g.vfx.impact(o.element, _b.setY(0.6), o.big ? 2 : 0.8, { ring: false, light: o.big });
    }
    return true;
  }

  dispose() {
    this.g.scene.remove(this.grp, this.startGlow, this.endGlow);
    this.outerMat.dispose();
    this.inner.material.dispose();
  }
}

// ═══════════════ ORBIT ═══════════════
class Orbit {
  constructor(g, s, dmg) {
    this.g = g; this.s = s; this.dmg = dmg; this.t = 0; this.ang = 0;
    this.st = status(s);
    this.hits = new Map();
    this.orbs = [];
    for (let i = 0; i < s.count; i++) {
      const body = elementBody(s.element, 0.42);
      body.add(makeGlow(pal(s.element).main, 2.2, 0.9));
      g.scene.add(body);
      this.orbs.push(body);
    }
    g.sfx(ELEMENTS[s.element].sfx);
  }

  update(dt) {
    const { g, s } = this;
    this.t += dt;
    if (this.t >= s.duration) return false;
    this.ang += dt * 3.4;
    const p = g.player.pos;
    const grow = Math.min(1, this.t / 0.3) * Math.min(1, (s.duration - this.t) / 0.3);
    const r = s.radius * (0.4 + 0.6 * grow);
    const fx = pal(s.element);
    this.orbs.forEach((o, i) => {
      const a = this.ang + (i / this.orbs.length) * Math.PI * 2;
      o.position.set(p.x + Math.cos(a) * r, 1.2 + Math.sin(this.t * 4 + i) * 0.25, p.z + Math.sin(a) * r);
      o.rotation.set(this.t * 3, -a, 0);
      o.scale.setScalar(0.42 * Math.max(0.01, grow));
      if (Math.random() < 0.5) g.particles.spawn(o.position.x, o.position.y, o.position.z, 0, 0.5, 0, fx.main, 0.45, 0.3);
      for (const e of g.enemies) {
        if (!e.alive || e.spawnT > 0) continue;
        if (Math.hypot(e.pos.x - o.position.x, e.pos.z - o.position.z) > 0.75 + e.radius) continue;
        if (this.t - (this.hits.get(e) ?? -9) < 0.45) continue;
        this.hits.set(e, this.t);
        g.damageEnemy(e, this.dmg, { ...this.st, dir: _a.set(Math.cos(a), 0, Math.sin(a)).clone() });
        g.vfx.impact(s.element, o.position, 0.6, { ring: false, light: false });
      }
    });
    return true;
  }

  dispose() { for (const o of this.orbs) this.g.scene.remove(o); }
}

// ═══════════════ WAVE (a wall that rolls forward) ═══════════════
class Wave {
  constructor(g, s, dmg) {
    this.g = g; this.s = s; this.dmg = dmg; this.d = 1.2;
    this.st = status(s);
    this.dir = g.aimDir.clone().setY(0).normalize();
    this.start = g.player.pos.clone();
    this.hit = new Set();
    const fx = pal(s.element);
    this.mat = energyBeamMaterial({ color: fx.main, streak: fx.core, intensity: 1.5, streakIntensity: 2.2, speed: 2.2 });
    this.mesh = new THREE.Mesh(G('plane', 1, 1, 12, 1), this.mat);
    this.mesh.scale.set(s.width, 3.4, 1);
    this.mesh.rotation.y = Math.atan2(this.dir.x, this.dir.z);
    g.scene.add(this.mesh);
    g.sfx(ELEMENTS[s.element].sfx);
    g.sfx('nova');
  }

  update(dt) {
    const { g, s } = this;
    this.d += s.speed * dt;
    if (this.d >= s.range) return false;
    const k = this.d / s.range;
    this.mat.userData.uOpacity.value = Math.min(1, this.d / 3) * Math.min(1, (1 - k) * 4);
    const cx = this.start.x + this.dir.x * this.d, cz = this.start.z + this.dir.z * this.d;
    this.mesh.position.set(cx, 1.7, cz);
    const fx = pal(s.element);
    const side = _b.set(this.dir.z, 0, -this.dir.x);
    for (let i = 0; i < 3; i++) {
      const l = (Math.random() - 0.5) * s.width;
      _a.set(cx + side.x * l, 0.3, cz + side.z * l);
      g.vfx.particles.burst(fx.smoke && Math.random() < 0.4 ? 'smoke' : 'motes', _a, 1, {
        color: fx.smoke && Math.random() < 0.4 ? fx.smoke : fx.main, alpha: 0.5, intensity: 2,
        speed: [2, 5], size: [0.3, 0.7], life: [0.3, 0.6], radius: 0.4,
      });
    }
    for (const e of g.enemies) {
      if (!e.alive || e.spawnT > 0 || this.hit.has(e)) continue;
      const dx = e.pos.x - cx, dz = e.pos.z - cz;
      const along = dx * this.dir.x + dz * this.dir.z;
      const lat = dx * side.x + dz * side.z;
      if (Math.abs(along) < 1.1 + e.radius && Math.abs(lat) < s.width / 2 + e.radius) {
        this.hit.add(e);
        g.damageEnemy(e, this.dmg, { ...this.st, knock: s.knock, dir: this.dir });
        g.vfx.impact(s.element, e.pos, 0.8, { ring: false, light: false });
      }
    }
    return true;
  }

  dispose() { this.g.scene.remove(this.mesh); this.mat.dispose(); }
}

// ═══════════════ VORTEX ═══════════════
class Vortex {
  constructor(g, s, dmg, pos, o = {}) {
    this.g = g; this.s = s; this.dmg = dmg; this.t = 0; this.tick = 0;
    this.st = status(s);
    this.pos = pos;
    this.radius = o.radius ?? s.radius;
    this.duration = o.duration ?? s.duration;
    this.pull = o.pull ?? s.pull;
    this.implode = o.implode ?? s.implode;
    const fx = pal(s.element);
    this.grp = new THREE.Group();
    this.discMat = energyDiscMaterial({ color: fx.main, edge: fx.core, intensity: 0.9, edgeIntensity: 1.6, spin: 1.4, speed: 0.9, opacity: 0 });
    const disc = new THREE.Mesh(G('circle', 1, 48), this.discMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.06;
    disc.scale.setScalar(this.radius);
    this.funnelMat = energyOrbMaterial({ color: fx.main, core: fx.core, intensity: 2, coreIntensity: 2.4, power: 1.1, scroll: 5, opacity: 0, side: THREE.DoubleSide, shared: false });
    this.funnel = new THREE.Mesh(G('cyl', 1, 0.18, 1, 24, 1, true), this.funnelMat);
    this.funnel.scale.set(this.radius * 0.45, 5, this.radius * 0.45);
    this.funnel.position.y = 2.5;
    this.grp.add(disc, this.funnel);
    this.grp.position.set(pos.x, 0, pos.z);
    g.scene.add(this.grp);
    g.sfx('nova');
  }

  update(dt) {
    const { g } = this;
    this.t += dt;
    const fade = Math.min(1, this.t / 0.25) * Math.min(1, (this.duration - this.t) / 0.25);
    this.discMat.userData.uOpacity.value = fade;
    this.funnelMat.userData.uOpacity.value = 0.8 * fade;
    this.funnel.rotation.y += dt * 9;
    const fx = pal(this.s.element);
    g.vfx.particles.burst('gather', _a.set(this.pos.x, 0.8, this.pos.z), 3, { color: fx.main, intensity: 2.5, speed: [-this.radius * 1.6, -this.radius], size: [0.12, 0.24], life: [0.3, 0.5], radius: this.radius });
    for (const e of g.enemies) {
      if (!e.alive || e.spawnT > 0) continue;
      const dx = this.pos.x - e.pos.x, dz = this.pos.z - e.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > this.radius * 1.35 || d < 0.4) continue;
      const k = this.pull * dt * (e.isBoss ? 0.12 : 1) * Math.min(1, d);
      e.pos.x += (dx / d) * k;
      e.pos.z += (dz / d) * k;
    }
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.3;
      g.aoe(this.pos, this.radius, this.dmg * 0.3, { ...this.st, dot: true });
    }
    if (this.t >= this.duration) {
      g.vfx.impact(this.s.element, _a.set(this.pos.x, 0.8, this.pos.z), Math.max(2, this.radius * 0.45));
      g.aoe(this.pos, this.radius, this.implode, { ...this.st, stun: 0.6, knock: 4, heavy: true });
      g.shake = Math.min(1.5, g.shake + 0.5);
      g.sfx('explode');
      return false;
    }
    return true;
  }

  dispose() { this.g.scene.remove(this.grp); this.discMat.dispose(); this.funnelMat.dispose(); }
}

// ═══════════════ RAIN ═══════════════
export class Rain {
  constructor(g, s, dmg, center, o = {}) {
    this.g = g; this.s = s; this.dmg = dmg; this.t = 0;
    this.st = status(s);
    this.center = center;
    this.count = o.count ?? s.count;
    this.duration = o.duration ?? s.duration;
    this.radius = o.radius ?? s.radius;
    this.drop = o.drop ?? s.drop;
    this.size = o.size ?? 0.55;
    this.spawned = 0;
    this.drops = [];
    g.sfx(ELEMENTS[s.element].sfx);
  }

  target() {
    const g = this.g;
    if (Math.random() < 0.6) {
      const near = g.enemies.filter((e) => e.alive && e.spawnT <= 0 && Math.hypot(e.pos.x - this.center.x, e.pos.z - this.center.z) < this.radius);
      if (near.length) { const e = near[(Math.random() * near.length) | 0]; return new THREE.Vector3(e.pos.x, 0, e.pos.z); }
    }
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * this.radius;
    return new THREE.Vector3(this.center.x + Math.cos(a) * r, 0, this.center.z + Math.sin(a) * r);
  }

  update(dt) {
    const { g, s } = this;
    this.t += dt;
    while (this.spawned < this.count && this.t >= (this.spawned / this.count) * this.duration) {
      const to = this.target();
      const body = elementBody(s.element, this.size);
      const from = to.clone().add(_a.set(-2.5, 15, -3.5));
      body.position.copy(from);
      body.lookAt(to);
      g.scene.add(body);
      this.drops.push({ body, from, to, t: 0, i: this.spawned });
      this.spawned++;
    }
    const fx = pal(s.element);
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.t += dt / 0.32;
      const k = Math.min(1, d.t);
      d.body.position.lerpVectors(d.from, d.to, k * k);
      if (Math.random() < 0.6) g.particles.spawn(d.body.position.x, d.body.position.y, d.body.position.z, 0, 2, 0, fx.main, 0.5, 0.25);
      if (k < 1) continue;
      g.scene.remove(d.body);
      this.drops.splice(i, 1);
      g.vfx.impact(s.element, _a.set(d.to.x, 0.4, d.to.z), 0.75, { ring: false, light: d.i % 6 === 0 });
      g.aoe(d.to, this.drop, this.dmg, { ...this.st, dot: false });
      g.shake = Math.min(1.2, g.shake + 0.05);
    }
    return this.spawned < this.count || this.drops.length > 0;
  }

  dispose() { for (const d of this.drops) this.g.scene.remove(d.body); }
}

// ═══════════════ TURRET (summoned familiar) ═══════════════
class Turret {
  constructor(g, s, dmg) {
    this.g = g; this.s = s; this.dmg = dmg; this.t = 0; this.cd = 0.4;
    this.st = status(s);
    const fx = pal(s.element);
    this.pos = g.clampedAim(CAST_RANGE.turret); // placed where the player aims
    this.grp = new THREE.Group();
    const base = new THREE.Mesh(G('cyl', 0.45, 0.65, 0.35, 8), sharedStd(0x2a2430, { emissive: fx.deep, emissiveIntensity: 0.4 }));
    base.position.y = 0.18;
    const crystal = elementBody(s.element, 0.8);
    crystal.position.y = 1.5;
    crystal.userData.body.scale.multiply(_b.set(0.8, 1.6, 0.8));
    const glow = makeGlow(fx.main, 2.6, 0.9);
    glow.position.y = 1.5;
    this.ringMat = new THREE.MeshBasicMaterial({ map: sigilTexture(), color: new THREE.Color(fx.main).multiplyScalar(1.4), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const sig = new THREE.Mesh(G('plane', 2.6, 2.6), this.ringMat);
    sig.rotation.x = -Math.PI / 2;
    sig.position.y = 0.05;
    this.grp.add(base, crystal, glow, sig);
    this.crystal = crystal; this.sig = sig;
    this.grp.position.set(this.pos.x, 0, this.pos.z);
    this.grp.scale.setScalar(0.01);
    g.scene.add(this.grp);
    gsap.to(this.grp.scale, { x: 1, y: 1, z: 1, duration: 0.45, ease: 'back.out(2)' });
    g.vfx.impact(s.element, this.pos, 1.2);
  }

  update(dt) {
    const { g, s } = this;
    this.t += dt;
    this.crystal.rotation.y += dt * 2;
    this.crystal.position.y = 1.5 + Math.sin(this.t * 3) * 0.12;
    this.sig.rotation.z += dt;
    if (this.t >= s.duration) return false;
    this.cd -= dt;
    if (this.cd <= 0) {
      let best = null, bd = s.range;
      for (const e of g.enemies) {
        if (!e.alive || e.spawnT > 0) continue;
        const d = Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z);
        if (d < bd) { bd = d; best = e; }
      }
      if (best) {
        this.cd = s.rate;
        const from = new THREE.Vector3(this.pos.x, 1.5, this.pos.z);
        const dir = new THREE.Vector3(best.pos.x - from.x, 0, best.pos.z - from.z).normalize();
        g.spawnProjectile({ ...this.st, pos: from, dir, speed: 28, dmg: this.dmg, size: 0.26, homing: 3, life: 1.2, pierce: 0, explode: 0, chain: 0 });
        g.vfx.muzzle(s.element, from, 0.7);
      }
    }
    return true;
  }

  dispose() {
    gsap.killTweensOf(this.grp.scale);
    this.g.vfx.impact(this.s.element, this.pos, 0.8, { ring: false, light: false });
    this.g.scene.remove(this.grp);
    this.ringMat.dispose();
  }
}

// ═══════════════ ULTIMATES ═══════════════
const CHANNEL = 0.95; // seconds (real time) of the cinematic wind-up

class Ultimate {
  constructor(g, s, dmg) {
    this.g = g; this.s = s; this.dmg = dmg; this.t = 0; this.phase = 'channel';
    this.st = status(s);
    this.fx = pal(s.element);
    this.col = color(s.element);
    this.objs = [];
    this.mats = [];
    this.hit = new Set();
    this.dur = { cataclysm: 1.7, eruption: 1.8, annihilation: 2.4, singularity: 3.0, apocalypse: 3.2, judgment: 1.7, stasis: 2.8 }[s.style] ?? 2;
    const p = g.player;
    p.iframes = Math.max(p.iframes, CHANNEL + this.dur + 0.4);
    g.cinematic(CHANNEL, 0.22, 1.38);
    // the channel runs in slow-mo (~0.22x) while the book tweens on game time
    p.ch.extras.book?.ultimate(CHANNEL * 0.25 + this.dur * 0.6);
    g.cb.onUltimate?.({ name: s.name, icon: s.icon, css: ELEMENTS[s.element].css });
    g.sfx('boss');
    g.sfx(ELEMENTS[s.element].sfx);
    g.veil(ELEMENTS[s.element].css, 1);

    // giant magic circle under the caster
    this.circleMat = new THREE.MeshBasicMaterial({ map: sigilTexture(), color: new THREE.Color(this.col).multiplyScalar(1.8), transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    this.circle = new THREE.Mesh(G('plane', 1, 1), this.circleMat);
    this.circle.rotation.x = -Math.PI / 2;
    this.circle.position.set(p.pos.x, 0.08, p.pos.z);
    this.circle.scale.setScalar(0.1);
    g.scene.add(this.circle);
    gsap.to(this.circle.scale, { x: 15, y: 15, z: 15, duration: 0.7, ease: 'expo.out' });
    pillarFx(g.fx, p.pos, this.col, 1.4, 30, CHANNEL + 0.3);
    g.vfx.lights.flash(p.pos, this.col, { intensity: 80, distance: 16, duration: CHANNEL + 0.3, y: 2 });
  }

  own(obj, ...mats) { this.g.scene.add(obj); this.objs.push(obj); this.mats.push(...mats); return obj; }

  hitEnemy(e, mult, extra = {}) {
    const p = this.g.player.pos;
    const dir = _b.set(e.pos.x - p.x, 0, e.pos.z - p.z);
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, 1);
    this.g.damageEnemy(e, this.dmg * mult, { ...this.st, heavy: true, dir: dir.normalize().clone(), ...extra });
  }

  enemiesWithin(center, r) {
    return this.g.enemies.filter((e) => e.alive && e.spawnT <= 0 && Math.hypot(e.pos.x - center.x, e.pos.z - center.z) < r + e.radius);
  }

  boom(pos, scale, { light = 220, rings = true } = {}) {
    const g = this.g;
    g.vfx.impact(this.s.element, _a.set(pos.x, 0.8, pos.z), scale, { light: false });
    g.vfx.lights.flash(pos, this.fx.light, { intensity: light, distance: 12 + scale * 6, duration: 0.9, y: 2 });
    if (rings) {
      g.vfx.ring(pos, this.fx.core, 1, scale * 4.2, 0.9);
      g.vfx.ring(pos, this.fx.main, 0.5, scale * 3.2, 0.7, 0.2);
    }
    g.vfx.particles.burst('motes', _a.set(pos.x, 1, pos.z), 50, { color: this.fx.motes, intensity: 2.6, speed: [3, 4 * scale], size: [0.15, 0.32], life: [0.8, 1.6], radius: scale });
    g.shake = Math.min(1.8, g.shake + 0.9);
    g.hitstop(0.12);
    g.sfx('explode');
  }

  start() {
    const g = this.g, s = this.s, p = g.player;
    this.center = s.style === 'singularity' || s.style === 'cataclysm' ? g.clampedAim(CAST_RANGE.ultimate) : p.pos.clone();
    const fx = this.fx;
    switch (s.style) {
      case 'cataclysm': {
        const R = 12;
        this.R = R;
        this.teleMat = energyDiscMaterial({ color: fx.main, edge: fx.core, intensity: 0.7, edgeIntensity: 2, spin: 0.6, speed: 1, opacity: 0.2 });
        const tele = new THREE.Mesh(G('circle', 1, 64), this.teleMat);
        tele.rotation.x = -Math.PI / 2;
        tele.position.set(this.center.x, 0.09, this.center.z);
        tele.scale.setScalar(R);
        this.own(tele, this.teleMat);
        this.bodyMat = energyOrbMaterial({ color: fx.main, core: fx.core, intensity: 2.8, coreIntensity: 4, power: 1.6, scroll: 1.2, shared: false });
        const mass = new THREE.Group();
        const kind = ELEMENTS[s.element].core;
        const geo = kind === 'blade' ? G('box', 1.4, 0.4, 9) : kind === 'shard' ? G('oct', 3.2, 0) : kind === 'rock' ? G('dodeca', 3.2, 0) : kind === 'cube' ? G('box', 4.2, 4.2, 4.2) : G('sphere', 3.2, 32, 24);
        const core = new THREE.Mesh(geo, this.bodyMat);
        mass.add(core, makeGlow(fx.main, 26, 1));
        this.mass = this.own(mass, this.bodyMat);
        this.from = new THREE.Vector3(this.center.x - 10, 36, this.center.z - 14);
        mass.position.copy(this.from);
        mass.lookAt(this.center);
        this.trail = g.vfx.trail(mass, s.element, 6, 26);
        g.sfx('telegraph');
        break;
      }
      case 'annihilation':
        g.abilities.add(new Beam(g, { element: s.element, dps: this.dmg * 2.4, duration: this.dur - 0.2, length: 46, width: 5, sweep: [-1.25, 1.25], big: true, st: { ...this.st, heavy: true } }));
        break;
      case 'singularity': {
        const holeMat = new THREE.MeshBasicMaterial({ color: 0x000000 });
        const hole = new THREE.Mesh(G('sphere', 1.6, 32, 20), holeMat);
        this.rimMat = energyOrbMaterial({ color: fx.main, core: fx.core, intensity: 3, coreIntensity: 3, power: 3, scroll: 2, shared: false });
        const rim = new THREE.Mesh(G('sphere', 2.1, 32, 20), this.rimMat);
        this.diskMat = energyDiscMaterial({ color: fx.main, edge: fx.core, intensity: 1.4, edgeIntensity: 2.2, spin: 2.2, speed: 1.4, opacity: 0 });
        const disk = new THREE.Mesh(G('circle', 1, 64), this.diskMat);
        disk.rotation.x = -Math.PI / 2 + 0.35;
        disk.scale.setScalar(9);
        const hg = new THREE.Group();
        hg.add(hole, rim, disk);
        hg.position.set(this.center.x, 3, this.center.z);
        hg.scale.setScalar(0.01);
        this.hole = this.own(hg, holeMat, this.rimMat, this.diskMat);
        gsap.to(hg.scale, { x: 1, y: 1, z: 1, duration: 0.5, ease: 'back.out(1.8)' });
        break;
      }
      case 'judgment':
        this.marks = this.enemiesWithin(p.pos, 34).map((e) => {
          const m = new THREE.Mesh(G('plane', 2.2, 2.2), this.circleMat);
          m.rotation.x = -Math.PI / 2;
          this.own(m);
          return { e, m };
        });
        g.sfx('telegraph');
        break;
      case 'stasis': {
        g.timeStopT = Math.max(g.timeStopT, this.dur);
        this.sphereMat = energyOrbMaterial({ color: fx.main, core: fx.core, intensity: 1.6, coreIntensity: 0.2, power: 2.4, scroll: 0.6, opacity: 0.7, side: THREE.BackSide, shared: false });
        const sph = new THREE.Mesh(G('sphere', 1, 40, 24), this.sphereMat);
        sph.position.set(p.pos.x, 0, p.pos.z);
        sph.scale.setScalar(0.1);
        this.own(sph, this.sphereMat);
        gsap.to(sph.scale, { x: 34, y: 34, z: 34, duration: 0.9, ease: 'expo.out' });
        this.sphere = sph;
        g.canvasFilter('saturate(0.35) brightness(1.1)');
        break;
      }
      default: break;
    }
    this.nextT = 0;
    this.step = 0;
  }

  update(dt, raw) {
    const g = this.g, s = this.s, p = g.player;
    this.t += raw;
    this.circle.rotation.z += raw * (this.phase === 'channel' ? 3 : 1);
    if (this.phase === 'channel') {
      // energy spirals into the caster
      g.vfx.particles.burst('gather', _a.set(p.pos.x, 1.2, p.pos.z), 6, { color: this.fx.main, intensity: 3, speed: [-14, -9], size: [0.15, 0.3], life: [0.4, 0.6], radius: 7 });
      g.vfx.particles.burst('motes', _a.set(p.pos.x, 0.3, p.pos.z), 3, { color: this.fx.motes, intensity: 2.6, speed: [2, 6], size: [0.15, 0.3], life: [0.6, 1], radius: 5 });
      if (this.t >= CHANNEL) {
        this.phase = 'exec';
        this.t = 0;
        g.vfx.muzzle(s.element, g.castOrigin(g.aimDir), 2.5);
        g.shake = Math.min(1.5, g.shake + 0.6);
        this.start();
      }
      return true;
    }
    const t = this.t;
    switch (s.style) {
      case 'cataclysm': {
        const fall = 1.0;
        const k = Math.min(1, t / fall);
        this.teleMat.userData.uOpacity.value = 0.25 + 0.9 * k * k;
        if (this.mass && k < 1) {
          this.mass.position.lerpVectors(this.from, _a.set(this.center.x, 1.5, this.center.z), Math.pow(k, 2.2));
          this.mass.rotation.z += raw * 2;
          g.vfx.particles.burst('motes', this.mass.position, 3, { color: this.fx.main, intensity: 2.6, speed: [1, 4], size: [0.4, 0.8], life: [0.3, 0.6], radius: 2.5 });
        } else if (this.mass) {
          g.vfx.endTrail(this.trail);
          this.mass.visible = false;
          this.mass = null;
          this.boom(this.center, 6);
          pillarFx(g.fx, this.center, this.col, 5, 40, 1.2);
          for (const e of this.enemiesWithin(this.center, this.R)) this.hitEnemy(e, 1, { knock: 10, stun: 1 });
          g.addZone({ ...this.st, pos: this.center.clone(), radius: this.R * 0.8, dps: this.dmg * 0.08, duration: 3, healPs: 0 });
        }
        break;
      }
      case 'eruption': {
        const rings = 6;
        while (this.step < rings && t >= this.step * 0.22) {
          const i = this.step++;
          const r0 = i === 0 ? 0 : 3 + (i - 1) * 3.6, r1 = 3 + i * 3.6;
          const n = Math.max(6, Math.ceil(r1 * 0.75));
          for (let k = 0; k < n; k++) {
            const a = (k / n) * Math.PI * 2 + i * 0.4;
            const pt = _a.set(p.pos.x + Math.cos(a) * r1, 0.4, p.pos.z + Math.sin(a) * r1);
            if (!g.insideArena(pt, 0.5)) continue;
            g.vfx.impact(s.element, pt, 1.3, { ring: false, light: false });
            if (ELEMENTS[s.element].vfx === 'earth' || ELEMENTS[s.element].vfx === 'nature') spikeFx(g.fx, pt.clone(), pal(s.element).deep, 2.4, 0.8);
          }
          g.vfx.ring(p.pos, this.fx.core, Math.max(0.5, r1 - 1.5), r1 + 1.5, 0.45);
          g.vfx.lights.flash(p.pos, this.fx.light, { intensity: 120, distance: r1 + 8, duration: 0.4, y: 2 });
          for (const e of this.enemiesWithin(p.pos, r1 + 1.5)) {
            if (this.hit.has(e)) continue;
            const d = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
            if (d < r0 - 1) continue;
            this.hit.add(e);
            this.hitEnemy(e, 1, { knock: 6, stun: 0.5 });
          }
          g.shake = Math.min(1.6, g.shake + 0.35);
          g.sfx(i % 2 ? 'explode' : 'nova');
        }
        break;
      }
      case 'singularity': {
        const pullT = 2.4;
        if (t < pullT) {
          this.diskMat.userData.uOpacity.value = Math.min(1, t / 0.4);
          this.hole.rotation.y += raw * 3;
          g.vfx.particles.burst('gather', _a.set(this.center.x, 2, this.center.z), 8, { color: this.fx.main, intensity: 3, speed: [-20, -12], size: [0.2, 0.4], life: [0.5, 0.8], radius: 12 });
          for (const e of g.enemies) {
            if (!e.alive || e.spawnT > 0) continue;
            const dx = this.center.x - e.pos.x, dz = this.center.z - e.pos.z;
            const d = Math.hypot(dx, dz);
            if (d > 24 || d < 0.6) continue;
            const k = 16 * dt * (e.isBoss ? 0.15 : 1) * Math.min(1, d / 2);
            e.pos.x += (dx / d) * k;
            e.pos.z += (dz / d) * k;
          }
          if (t >= this.nextT) {
            this.nextT += 0.3;
            for (const e of this.enemiesWithin(this.center, 6)) this.hitEnemy(e, 0.06, { dot: true, heavy: false });
          }
          g.shake = Math.max(g.shake, 0.35);
        } else if (this.hole.visible) {
          this.hole.visible = false;
          this.boom(this.center, 6.5);
          for (const e of this.enemiesWithin(this.center, 11)) this.hitEnemy(e, 1, { knock: 12, stun: 0.8 });
        }
        break;
      }
      case 'apocalypse': {
        const last = this.dur - 0.4;
        while (t < last && t >= this.nextT) {
          this.nextT += 0.055;
          const cands = this.enemiesWithin(p.pos, 28);
          let pos;
          if (cands.length && Math.random() < 0.75) { const e = cands[(Math.random() * cands.length) | 0]; pos = e.pos.clone(); } else {
            const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 16;
            pos = new THREE.Vector3(p.pos.x + Math.cos(a) * r, 0, p.pos.z + Math.sin(a) * r);
          }
          if (!g.insideArena(pos, 0.5)) continue;
          g.skyStrike(pos, this.dmg * 0.16, 2.6, { ...this.st, heavy: true }, { light: this.step++ % 7 === 0, quiet: this.step % 3 !== 0 });
        }
        if (t >= last && !this.finale) {
          this.finale = true;
          g.nova(p.pos, 11, this.dmg * 0.35, { ...this.st, heavy: true, knock: 6 });
          this.boom(p.pos, 4, { rings: false });
        }
        break;
      }
      case 'judgment': {
        const mark = 1.0;
        if (t < mark) {
          for (const { e, m } of this.marks) {
            m.position.set(e.pos.x, 0.1, e.pos.z);
            m.rotation.z += raw * 4;
            m.scale.setScalar(0.4 + Math.min(1, t * 3) * (e.radius * 1.2 + 0.6));
          }
        } else if (!this.fired) {
          this.fired = true;
          let n = 0;
          for (const { e, m } of this.marks) {
            m.visible = false;
            if (!e.alive) continue;
            pillarFx(g.fx, e.pos, this.col, 1.8, 26, 0.9);
            g.vfx.impact(s.element, _a.set(e.pos.x, 0.8, e.pos.z), 1.8, { light: n++ < 2 });
            this.hitEnemy(e, 1, { stun: 1.5 });
          }
          this.boom(p.pos, 3, { rings: true });
        }
        break;
      }
      case 'stasis': {
        const shatter = 2.1;
        if (t < shatter) {
          this.sphereMat.userData.uOpacity.value = 0.7 * Math.min(1, (shatter - t) * 2 + 0.2);
          if (Math.random() < 0.6) g.vfx.particles.burst('motes', _a.set(p.pos.x, 1, p.pos.z), 4, { color: this.fx.motes, intensity: 2.4, speed: [2, 10], size: [0.1, 0.2], life: [0.6, 1.2], radius: 20 });
        } else if (!this.fired) {
          this.fired = true;
          this.sphere.visible = false;
          g.timeStopT = 0;
          g.canvasFilter('');
          let n = 0;
          for (const e of this.enemiesWithin(p.pos, 34)) {
            g.vfx.impact(s.element, _a.set(e.pos.x, 1, e.pos.z), 1.6, { light: n++ < 2, ring: false });
            this.hitEnemy(e, 1, { freeze: 1.5 });
          }
          this.boom(p.pos, 4);
        }
        break;
      }
      default: break;
    }
    if (t >= this.dur) return false;
    return true;
  }

  dispose() {
    const g = this.g;
    gsap.killTweensOf(this.circle.scale);
    g.scene.remove(this.circle);
    this.circleMat.dispose();
    if (this.trail && this.mass) g.vfx.endTrail(this.trail);
    for (const o of this.objs) { gsap.killTweensOf(o.scale); g.scene.remove(o); }
    for (const m of this.mats) m.dispose();
    if (this.s.style === 'stasis') { g.canvasFilter(''); g.timeStopT = 0; }
    g.veil(null, 0);
    g.camZoomTarget = 1;
  }
}

// ═══════════════ manager ═══════════════
export class Abilities {
  constructor(g) {
    this.g = g;
    this.list = [];
  }

  add(a) { this.list.push(a); return a; }

  beam(s, dmg) { this.add(new Beam(this.g, { element: s.element, dps: dmg, duration: s.duration, length: s.length, width: s.width, st: status(s) })); }
  orbit(s, dmg) { this.add(new Orbit(this.g, s, dmg)); }
  wave(s, dmg) { this.add(new Wave(this.g, s, dmg)); }
  vortex(s, dmg) { this.add(new Vortex(this.g, s, dmg, this.g.clampedAim(CAST_RANGE.vortex), { implode: s.implode * (dmg / s.dmg) })); }
  rain(s, dmg) { this.add(new Rain(this.g, s, dmg, this.g.clampedAim(CAST_RANGE.rain))); }
  turret(s, dmg) { this.add(new Turret(this.g, s, dmg)); }
  ultimate(s, dmg) { this.add(new Ultimate(this.g, s, dmg)); }

  timestop(s) {
    const g = this.g;
    g.timeStopT = s.duration;
    g.canvasFilter('saturate(0.3) sepia(0.4)');
    g.vfx.ring(g.player.pos, pal(s.element).main, 1, 40, 0.9);
    g.vfx.impact(s.element, g.player.pos, 2.5);
    g.sfx('telegraph');
    g.sfx('holy');
    this.add({
      t: 0,
      update(dt, raw) { this.t += raw; if (this.t >= s.duration) { g.timeStopT = 0; g.canvasFilter(''); return false; } return true; },
      dispose() {},
    });
  }

  get ulting() { return this.list.some((a) => a instanceof Ultimate && a.phase === 'channel'); }

  update(dt, raw) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const a = this.list[i];
      if (!a.update(dt, raw)) {
        a.dispose();
        this.list.splice(i, 1);
      }
    }
  }

  dispose() {
    for (const a of this.list) a.dispose();
    this.list = [];
  }
}

export { boltFx, disposeObj };
