import * as THREE from 'three';
import { G, pillarFx, spikeFx } from '../fx';
import { energyDiscMaterial } from '../../shaders/EnergyMaterials';
import { waterFlowMaterial } from '../../shaders/WaterMaterials';
import { ValkyrieArmor } from '../../vfx/ValkyrieArmor';
import { sequence, during, cine, emit, inCone, within, segDist } from '../fire/fireFx';
import { WATER, AQUA, FOAM, DEEP, splash, tideArc, launch, pullTo, waterMesh, disposeWater, droplets } from './waterFx';
import { TidalWave, Maelstrom } from './waterKit';

/*
 * WATER GRIMOIRE UNION — "Tidal Valkyrie".
 *   intro()  the mage rises inside a spiral of water, a cocoon of sea closes around her, the
 *            Knight's plate (ValkyrieArmor) forms bottom-up out of water, then the cocoon
 *            bursts, water wings unfold and the sword is raised.
 *   tick()   the valkyrie form: wings of flowing water (instanced feathers on the back), a
 *            watery blade, sea spray at the feet, a light hover.
 *   basic    sword-and-shield combo: diagonal slash, horizontal slash, wave-crashing chop.
 *   skills   eight melee techniques (keys 1–8).
 *   outro()  the armour melts away, the wings fold, the book returns.
 */

const INTRO = 1.8;
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const easeOutBack = (k) => 1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2);
const dirTo = (c, e) => new THREE.Vector3(e.pos.x - c.x, 0, e.pos.z - c.z).normalize();
const FEATHERS = 7;

// ═════════════════════ wings of water (one instanced draw call) ═════════════════════
function buildWings(ch) {
  const mat = waterFlowMaterial({ color: AQUA, foam: FOAM, intensity: 1, foamIntensity: 1.8, opacity: 0, speed: 1.2, tile: [1, 2], fresnel: 0 });
  const mesh = new THREE.InstancedMesh(G('sphere', 1, 12, 8), mat, FEATHERS * 2);
  mesh.frustumCulled = false;
  mesh.renderOrder = 3;
  ch.group.add(mesh);
  return { mesh, mat };
}

function poseWings(w, spread, t, fade) {
  const flap = Math.sin(t * 3) * 0.14;
  let i = 0;
  for (const side of [-1, 1]) {
    for (let f = 0; f < FEATHERS; f++) {
      const k = f / (FEATHERS - 1);
      const el = THREE.MathUtils.lerp(-0.9, -0.35 + k * 1.55, spread) + flap * (0.5 + k);
      const back = 0.35 + (1 - k) * 0.35;
      const len = (1 + k * 1.3) * (0.25 + 0.75 * spread);
      const dx = side * Math.cos(el) * Math.cos(back), dy = Math.sin(el), dz = -Math.cos(el) * Math.sin(back);
      _v.set(dx, dy, dz).normalize();
      _q.setFromUnitVectors(_w.set(0, 0, 1), _v);
      _s.set(0.17 * (0.6 + 0.4 * spread), 0.045, len * 0.5);
      _m.compose(_w.set(side * 0.22 + dx * len * 0.5, 1.5 + dy * len * 0.5, -0.32 + dz * len * 0.5), _q, _s);
      w.mesh.setMatrixAt(i++, _m);
    }
  }
  w.mesh.instanceMatrix.needsUpdate = true;
  w.mat.userData.u.uOpacity.value = 0.85 * spread * fade;
  w.mesh.visible = spread * fade > 0.01;
}

// ═════════════════════ transformation ═════════════════════
function intro(g, u) {
  const p = g.player;
  const def = u.def;
  const at = p.pos.clone();
  const armor = new ValkyrieArmor(p.ch, { exclude: p.ch.extras.book?.root });
  u.form = { wing: 0, t: 0, armor, wings: buildWings(p.ch), cocoon: null, hands: ['handslotr', 'handslotl'].map((n) => p.ch.model.getObjectByName(n)).filter(Boolean) };
  p.lockT = INTRO;
  p.iframes = Math.max(p.iframes, INTRO + 0.5);
  p.ch.animator.holdOff = true; // the left arm now carries a shield, not the book
  p.ch.animator.play('transform', { fade: 0.25 });
  p.ch.extras.book?.dive();
  g.cinematic(INTRO * 0.85, 0.85, 0.74);
  g.sfx('water_transform');
  g.nova(at, 7, 60 * p.dmgMult, { element: 'water', knock: 12, stun: 1.2 });
  splash(g, at, 1.2);

  const cocoon = waterMesh(G('sphere', 1, 36, 24), { color: 0x1670d8, foam: AQUA, intensity: 0.55, foamIntensity: 1.3, opacity: 0, speed: 1.8, tile: [4, 3], fresnel: 2.6 });
  g.scene.add(cocoon);
  u.form.cocoon = cocoon;

  during(g, INTRO, (t, k) => {
    const rise = t < 1.4 ? easeOut(Math.min(1, t / 0.9)) * 1.2 : 1.2 - easeOut((t - 1.4) / 0.4) * 1.2;
    p.lift = rise;
    const y0 = p.lift;
    if (t < 1.4) {
      // spiral of water climbing and tightening around the body
      for (let i = 0; i < 12; i++) {
        const h = Math.random() * 3.2;
        const a = t * 11 + (i % 3) * 2.094 + h * 1.7;
        const r = (2 - t * 0.8) * (1 - h * 0.1);
        emit(g, 'stream', p.pos.x + Math.cos(a) * r, y0 + h, p.pos.z + Math.sin(a) * r, i % 3 ? WATER : FOAM, 2.4, 0.3, 0.28, 1.2, 0.03);
      }
      g.vfx.particles.burst('gather', _v.set(p.pos.x, y0 + 1.3, p.pos.z), 2, { color: AQUA, intensity: 2.6, speed: [-9, -6], size: [0.1, 0.16], life: [0.25, 0.3], radius: 2.6 });
    }
    // the sea closes over her (0.5s) and holds while the armour forms
    if (cocoon.parent) {
      const grow = t < 0.5 ? 0 : t < 0.75 ? easeOut((t - 0.5) / 0.25) : 1;
      cocoon.position.set(p.pos.x, y0 + 1.15, p.pos.z);
      cocoon.scale.set(1.35 * grow, 1.75 * grow, 1.35 * grow);
      cocoon.rotation.y += 0.12;
      cocoon.material.userData.u.uOpacity.value = 0.6 * grow;
    }
    if (Math.floor(t * 10) !== Math.floor((t - 1 / 60) * 10)) g.vfx.lights.flash(_v.set(p.pos.x, 0, p.pos.z), AQUA, { intensity: 20 + 50 * k, distance: 10, duration: 0.15, y: y0 + 1.5 });
    if (u.vis) u.vis.disc.scale.setScalar(def.aura.radius * easeOut(Math.min(1, t / 1.2)));
  }, () => { p.lift = 0; g.camZoomTarget = 1; });

  sequence(g, [
    [0.35, () => splash(g, _v.set(p.pos.x, p.lift + 1.4, p.pos.z), 0.7, { rings: false, mist: false })], // the book dives in
    [0.72, () => armor.show(0.65)],
    [1.4, () => {
      // the cocoon BURSTS: the valkyrie stands revealed
      if (cocoon.parent) { g.scene.remove(cocoon); disposeWater(cocoon); }
      u.form.cocoon = null;
      g.hitstop(0.12);
      g.shake = Math.min(2, g.shake + 1.1);
      const c = _w.set(p.pos.x, p.lift + 1.3, p.pos.z);
      splash(g, c, 3.2);
      pillarFx(g.fx, p.pos, AQUA, 2.6, 30, 1.2);
      g.vfx.ring(p.pos, FOAM, 0.3, 10, 0.5);
      g.vfx.ring(p.pos, WATER, 0.5, 14, 0.8, 0.2);
      g.vfx.lights.flash(p.pos, AQUA, { intensity: 240, distance: 26, duration: 0.6, y: 3 });
      g.vfx.particles.burst('flare', c, 2, { color: FOAM, intensity: 3.2, size: [8, 10], life: [0.25, 0.35], speed: [0, 0] });
      g.canvasFilter('brightness(1.7) saturate(1.3)');
      during(g, 0.45, (t, k) => g.canvasFilter(`brightness(${(1.7 - 0.7 * k).toFixed(2)}) saturate(${(1.3 - 0.3 * k).toFixed(2)})`), () => g.canvasFilter(''));
      g.nova(p.pos, 9, 120 * p.dmgMult, { element: 'water', knock: 14, heavy: true, slow: 0.4 });
      during(g, 0.5, (t, k) => { if (u.form) u.form.wing = easeOutBack(k); }, () => { if (u.form) u.form.wing = 1; });
      p.ch.animator.play('vraise', { restart: true, duration: 0.9 });
      g.cb.onUltimate?.({ name: def.name, icon: def.icon, css: '#4ab8ff', label: 'GRIMOIRE UNION' });
      g.sfx('water_crash', { k: 1.1 }); g.sfx('holy');
    }],
    [INTRO, () => g.toast(`${def.icon} UNION: ${def.name} — ${def.duration}s. Keys 1–8 are union skills.`, 'boss')],
  ]);
}

function outro(g, u) {
  const p = g.player;
  p.lift = 0;
  u.form?.armor.hide(0.55);
  during(g, 0.45, (t, k) => { if (u.form) u.form.wing = 1 - easeOut(k); });
  splash(g, _v.set(p.pos.x, 1.2, p.pos.z), 1.2);
  g.vfx.ring(p.pos, WATER, 0.4, 4, 0.5);
}

function cleanup(g, u) {
  const p = g.player;
  const f = u.form;
  if (!f) return;
  f.armor.dispose();
  f.wings.mesh.parent?.remove(f.wings.mesh);
  f.wings.mesh.dispose();
  f.wings.mat.dispose();
  if (f.cocoon) { g.scene.remove(f.cocoon); disposeWater(f.cocoon); }
  p.ch.animator.holdOff = false;
}

// ═════════════════════ the valkyrie form (every frame) ═════════════════════
function tick(g, dt, u, fade) {
  const p = g.player;
  const f = u.form;
  if (!f) return;
  f.t += dt;
  f.armor.update(dt, g.camera);
  if (u.active && p.lockT <= 0) p.hover = 0.18 + Math.sin(f.t * 2.4) * 0.05;
  else if (!u.active) p.hover = 0;
  poseWings(f.wings, f.wing, f.t, fade);
  const y0 = p.lift + (p.hover || 0);
  u.emitAcc += dt * 60;
  const n = Math.min(3, Math.floor(u.emitAcc));
  u.emitAcc -= n;
  const sf = Math.sin(p.facing), cf = Math.cos(p.facing);
  for (let k = 0; k < n && f.wing * fade > 0.05; k++) {
    // spray streaming off the wing tips
    for (const side of [-1, 1]) {
      const lx = side * (1.2 + Math.random() * 1.2) * f.wing, ly = y0 + 2 + Math.random() * 1.2 * f.wing, lz = -0.6 - Math.random() * 0.8;
      emit(g, 'stream', p.pos.x + lx * cf + lz * sf, ly, p.pos.z - lx * sf + lz * cf, Math.random() < 0.4 ? FOAM : AQUA, 2.2 * fade, 0.3, 0.4, 0.8, 0.05);
    }
    // water trickling from the blade, sea spray at the feet
    const h = f.hands[0];
    if (h) {
      h.getWorldPosition(_v);
      emit(g, 'stream', _v.x, _v.y, _v.z, Math.random() < 0.5 ? FOAM : AQUA, 2 * fade, 0.25, 0.3, 0.6, 0.15);
    }
    const a = Math.random() * Math.PI * 2;
    emit(g, 'stream', p.pos.x + Math.cos(a) * 0.55, y0 + 0.1, p.pos.z + Math.sin(a) * 0.55, WATER, 1.8 * fade, 0.45, 0.35, 1, 0.12);
  }
}

// ═════════════════════ basic attack: sword & shield combo ═════════════════════
const POWER = 2.3;
function basic(g, s, dmg, base, mods) {
  const p = g.player;
  const dir = g.aimDir.clone().setY(0).normalize();
  const c = p.pos.clone();
  const step = mods?.step ?? 0;
  const st = { ...base, element: 'water' };
  g.sfx(mods?.finisher ? 'water_cleave' : 'water_slash');
  if (mods?.finisher) {
    // wave-crashing chop: the blade splits the ground and a wave runs out ahead
    const at = c.clone().addScaledVector(dir, 2);
    splash(g, at, 1.6);
    g.vfx.ring(at, FOAM, 0.3, 5, 0.4);
    g.aoe(at, 4.5, dmg * POWER * 1.2, { ...st, knock: 9, heavy: true, stun: 0.6 });
    g.abilities.add(new TidalWave(g, { from: at, dir, len: 13, width: 5, speed: 30, dmg: dmg * 1.6, base: st, height: 1.2, stun: 0.6, knock: 9, launchH: 2.2 }));
    g.shake = Math.min(1.4, g.shake + 0.4);
    g.hitstop(0.05);
    return;
  }
  const flip = step === 1;
  tideArc(g, c, dir, 5.4, 1.05, { life: 0.26, y: 1.15 + (p.hover || 0), flip, tilt: flip ? -0.1 : 0.45, sweep: 1.2 });
  let n = 0;
  for (const e of g.enemies) {
    if (!e.alive || e.spawnT > 0 || !inCone(e, c, dir, 5.4, 1.05)) continue;
    n++;
    g.damageEnemy(e, dmg * POWER, { ...st, dir: dirTo(c, e), knock: 3, slow: 0.25 });
    droplets(g, e.pos.x, 1.1, e.pos.z, 0.5, 3);
  }
  if (n) g.hitstop(0.03);
  // the slash throws a short crescent of water past the blade
  g.spawnProjectile({ ...st, basic: true, pos: g.castOrigin(dir), dir, speed: 34, dmg: dmg * 1.2, size: 0.55, explode: 0, pierce: 3, chain: 0, homing: 0, life: 0.32, knock: 3 });
}

// ═════════════════════ the eight union skills ═════════════════════
/** 1. Tidebreaker Cleave: an enormous two-handed sweep. */
function tidebreaker(g, dmg, base) {
  const p = g.player;
  const dir = g.aimDir.clone().setY(0).normalize();
  p.castLockT = Math.max(p.castLockT || 0, 0.3);
  p.ch.animator.playUpper('vslash', { restart: true, duration: 0.55 });
  sequence(g, [[0.16, () => {
    const c = p.pos.clone();
    tideArc(g, c, dir, 9.5, 1.4, { life: 0.4, y: 1.2, sweep: 1.4, tilt: 0.1 });
    tideArc(g, c, dir, 7, 1.3, { life: 0.34, y: 0.7, flip: true, color: AQUA, sweep: 1.2 });
    let n = 0;
    for (const e of g.enemies) {
      if (!e.alive || e.spawnT > 0 || !inCone(e, c, dir, 9.5, 1.4)) continue;
      g.damageEnemy(e, dmg, { ...base, dir: dirTo(c, e), knock: 10, heavy: true, stun: 0.5 });
      splash(g, e.pos, 0.5, { rings: false, light: false, mist: false });
      n++;
    }
    if (n) g.hitstop(0.06);
    g.shake = Math.min(1.2, g.shake + 0.35);
    g.sfx('water_cleave');
  }]]);
}

/** 2. Riptide Rush: a lunging stab that tears a channel through the horde and drags them into the wake. */
function riptideRush(g, dmg, base) {
  const p = g.player;
  const dir = g.aimDir.clone().setY(0).normalize();
  const from = p.pos.clone();
  const D = 14, T = 0.3;
  p.lockT = T + 0.05;
  p.iframes = Math.max(p.iframes, T + 0.25);
  p.ch.animator.play('dodgeF', { restart: true, duration: T + 0.15 });
  p.ch.animator.playUpper('vstab', { restart: true, duration: T + 0.25 });
  splash(g, from, 1);
  g.sfx('water_dash'); g.sfx('water_slash');
  const hit = new Set();
  let t = 0;
  g.abilities.add({
    update(dt) {
      t += dt;
      const k = Math.min(1, t / T);
      const e = 1 - Math.pow(1 - k, 2);
      const x = from.x + dir.x * D * e, z = from.z + dir.z * D * e;
      p.pos.x = x; p.pos.z = z;
      for (let i = 0; i < 6; i++) emit(g, 'stream', x + (Math.random() - 0.5), 0.3 + Math.random() * 1.8, z + (Math.random() - 0.5), Math.random() < 0.4 ? FOAM : AQUA, 2.4, 0.6, 0.35, 1.4, 0.15);
      for (const en of g.enemies) {
        if (!en.alive || en.spawnT > 0 || hit.has(en)) continue;
        if (Math.hypot(en.pos.x - x, en.pos.z - z) < 2 + en.radius) {
          hit.add(en);
          g.damageEnemy(en, dmg, { ...base, dir, knock: 2, stun: 0.6, heavy: true });
          droplets(g, en.pos.x, 1, en.pos.z, 0.6, 5);
        }
      }
      if (k >= 1) {
        // the wake: everything struck is dragged in behind her, then a slash finishes
        for (const en of hit) if (en.alive) pullTo(en, x - dir.x * 2, z - dir.z * 2, 1.6);
        tideArc(g, p.pos, dir, 6, 1.2, { life: 0.3, y: 1.1 });
        g.aoe(p.pos, 5, dmg * 0.6, { ...base, knock: 5 });
        splash(g, p.pos, 1.2);
        return false;
      }
      return true;
    },
    dispose() {},
  });
}

/** 3. Maelstrom Whirl: spin like a whirlpool, cutting and dragging everything close. */
function maelstromWhirl(g, dmg, base) {
  const p = g.player;
  const D = 1.8, R = 5.5;
  p.ch.animator.play('vspin', { restart: true });
  p.iframes = Math.max(p.iframes, 0.3);
  const ring = waterMesh(G('ring', 0.55, 1, 64), { color: WATER, foam: FOAM, intensity: 1.2, foamIntensity: 2.2, opacity: 0.8, speed: 2, tile: [12, 1], fresnel: 0 });
  ring.rotation.x = -Math.PI / 2;
  g.scene.add(ring);
  g.sfx('water_vortex', { dur: D });
  let t = 0, tick = 0;
  g.abilities.add({
    update(dt) {
      t += dt;
      const k = Math.min(1, t / D);
      ring.position.set(p.pos.x, 0.9 + (p.hover || 0), p.pos.z);
      ring.scale.setScalar(R * Math.min(1, t / 0.15));
      ring.rotation.z -= dt * 14;
      ring.material.userData.u.uOpacity.value = 0.8 * (1 - Math.max(0, (k - 0.85) / 0.15));
      for (let i = 0; i < 4; i++) {
        const a = Math.random() * Math.PI * 2;
        emit(g, 'stream', p.pos.x + Math.cos(a) * R * 0.9, 0.6 + Math.random(), p.pos.z + Math.sin(a) * R * 0.9, Math.random() < 0.4 ? FOAM : AQUA, 2.2, 0.4, 0.3, 2, 0.1);
      }
      for (const e of g.enemies) {
        if (!e.alive || e.spawnT > 0) continue;
        const d = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
        if (d < R + 3 && d > 1.4) pullTo(e, p.pos.x, p.pos.z, dt * 7);
      }
      tick -= dt;
      if (tick <= 0) {
        tick = 0.2;
        for (const e of within(g, p.pos, R)) g.damageEnemy(e, dmg, { ...base, dot: false, knock: 0.5, dir: dirTo(p.pos, e) });
        g.sfx('water_slash', { k: 0.6 });
      }
      if (k >= 1) {
        splash(g, p.pos, 1.6);
        g.aoe(p.pos, R + 1, dmg * 3, { ...base, knock: 10, heavy: true });
        p.ch.animator.play('locomotion', { fade: 0.15 });
        return false;
      }
      return true;
    },
    dispose() { g.scene.remove(ring); disposeWater(ring); },
  });
}

/** 4. Valkyrie Dive: wings spread, she leaps and crashes down blade-first. */
class ValkyrieDive {
  constructor(g, dmg, base) {
    this.g = g; this.dmg = dmg; this.base = base; this.t = 0;
    const p = g.player;
    this.from = p.pos.clone();
    this.to = g.clampedAim(18);
    this.T = 0.8;
    p.lockT = this.T + 0.15;
    p.iframes = Math.max(p.iframes, this.T + 0.4);
    p.ch.animator.play('vjump', { restart: true, duration: this.T + 0.35 });
    this.mat = energyDiscMaterial({ color: WATER, edge: FOAM, intensity: 0.8, edgeIntensity: 2.2, spin: 1.5, speed: 1.5, opacity: 0 });
    this.tele = new THREE.Mesh(G('circle', 1, 48), this.mat);
    this.tele.rotation.x = -Math.PI / 2;
    this.tele.position.set(this.to.x, 0.08, this.to.z);
    this.tele.scale.setScalar(7);
    g.scene.add(this.tele);
    splash(g, this.from, 1);
    g.sfx('water_dash');
  }

  update(dt) {
    const { g } = this;
    const p = g.player;
    this.t += dt;
    const k = Math.min(1, this.t / this.T);
    const e = k * k * (3 - 2 * k);
    p.pos.lerpVectors(this.from, this.to, e).setY(0);
    p.lift = Math.sin(k * Math.PI) * 5.5 * (k < 0.5 ? 1 : 1 - (k - 0.5) * 0.3);
    this.mat.userData.uOpacity.value = 0.25 + 0.6 * k;
    for (let i = 0; i < 3; i++) emit(g, 'stream', p.pos.x + (Math.random() - 0.5), p.lift + 0.5 + Math.random() * 2, p.pos.z + (Math.random() - 0.5), i % 2 ? AQUA : FOAM, 2.4, 0.6, 0.4, 1, 0.1);
    if (k >= 1) {
      p.lift = 0;
      const c = this.to;
      g.hitstop(0.1);
      g.shake = Math.min(2, g.shake + 1.1);
      splash(g, c, 3);
      pillarFx(g.fx, c, AQUA, 2.5, 18, 0.8);
      g.vfx.ring(c, FOAM, 0.3, 8, 0.45);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        spikeFx(g.fx, _v.set(c.x + Math.cos(a) * 4.2, 0, c.z + Math.sin(a) * 4.2), AQUA, 2.8, 0.9);
      }
      for (const en of within(g, c, 7.5)) {
        g.damageEnemy(en, this.dmg, { ...this.base, dir: dirTo(c, en), knock: 8, heavy: true });
        launch(g, en, 3.5, 1.1);
      }
      g.sfx('water_crash');
      return false;
    }
    return true;
  }

  dispose() { this.g.scene.remove(this.tele); this.mat.dispose(); }
}

/** 5. Abyssal Pierce: the blade's thrust extends into a 22m spear of deep-sea pressure. */
function abyssalPierce(g, dmg, base) {
  const p = g.player;
  const dir = g.aimDir.clone().setY(0).normalize();
  p.castLockT = Math.max(p.castLockT || 0, 0.35);
  p.ch.animator.playUpper('vthrust', { restart: true, duration: 0.6 });
  sequence(g, [[0.2, () => {
    const o = p.pos.clone().addScaledVector(dir, 0.8);
    const L = 22;
    const grp = new THREE.Group();
    const core = waterMesh(G('cone', 1, 1, 12, 1, true), { color: FOAM, foam: 0xffffff, intensity: 2.6, foamIntensity: 3, opacity: 1, speed: 8, tile: [1, 6], fresnel: 0 });
    const sheath = waterMesh(G('cone', 1, 1, 18, 1, true), { color: DEEP, foam: AQUA, intensity: 1.6, foamIntensity: 2.4, opacity: 0.9, speed: 6, tile: [2, 8], fresnel: 1.5 });
    for (const m of [core, sheath]) { m.rotation.x = Math.PI / 2; m.position.z = L / 2; }
    grp.add(core, sheath);
    grp.position.set(o.x, 1.25, o.z);
    grp.rotation.y = Math.atan2(dir.x, dir.z);
    g.scene.add(grp);
    during(g, 0.35, (t, k) => {
      const ext = Math.min(1, t / 0.08), w = 1 - k * k;
      core.scale.set(0.22 * w, L * ext, 0.22 * w);
      sheath.scale.set(0.7 * w, L * ext, 0.7 * w);
      core.position.z = sheath.position.z = (L * ext) / 2;
      core.material.userData.u.uOpacity.value = w;
      sheath.material.userData.u.uOpacity.value = 0.9 * w;
    }, () => { g.scene.remove(grp); disposeWater(core, sheath); });
    for (let d = 3; d < L; d += 3.5) g.vfx.ring(_v.copy(o).addScaledVector(dir, d), AQUA, 0.2, 1.4, 0.3);
    let n = 0;
    for (const e of g.enemies) {
      if (!e.alive || e.spawnT > 0) continue;
      if (segDist(e.pos, o, dir, L) < 1.1 + e.radius) {
        e.shred = Math.max(e.shredT > 0 ? e.shred : 0, 0.4);
        e.shredT = Math.max(e.shredT || 0, 5);
        g.damageEnemy(e, dmg * (e.isBoss ? 1.3 : 1), { ...base, dir, knock: 7, heavy: true });
        droplets(g, e.pos.x, 1.2, e.pos.z, 0.5, 5, FOAM);
        n++;
      }
    }
    if (n) g.hitstop(0.05);
    g.shake = Math.min(1, g.shake + 0.3);
    g.sfx('water_slash'); g.sfx('water_beam');
  }]]);
}

/** 6. Tsunami Crash: the sword slams the earth and a wall of sea rolls out. */
function tsunamiCrash(g, dmg, base) {
  const p = g.player;
  const dir = g.aimDir.clone().setY(0).normalize();
  p.lockT = 0.55;
  p.ch.animator.play('vchop', { restart: true, duration: 0.85 });
  sequence(g, [[0.4, () => {
    const at = p.pos.clone().addScaledVector(dir, 1.8);
    splash(g, at, 2.2);
    g.vfx.ring(at, FOAM, 0.3, 7, 0.45);
    g.aoe(at, 4.5, dmg * 0.8, { ...base, knock: 8, heavy: true });
    g.abilities.add(new TidalWave(g, { from: at, dir, len: 30, width: 9, speed: 24, dmg, base, height: 2.6, stun: 1.2, knock: 14, launchH: 3 }));
    g.hitstop(0.08);
    g.shake = Math.min(1.6, g.shake + 0.7);
    g.sfx('water_crash', { k: 0.8 }); g.sfx('water_wave', { k: 1.3 });
  }]]);
}

/** 7. Leviathan Fang: three blinding cuts, then a sea serpent lunges out of the blade. */
class SerpentStrike {
  constructor(g, dmg, base, from, dir) {
    this.g = g; this.dmg = dmg; this.base = base; this.t = 0;
    this.from = from.clone().setY(0); this.dir = dir.clone();
    this.L = 17;
    this.mat = waterFlowMaterial({ color: 0x1a5aff, foam: AQUA, intensity: 1.2, foamIntensity: 2.2, opacity: 0.95, speed: 1.6, tile: [3, 2], fresnel: 2 });
    this.segs = [];
    for (let i = 0; i < 14; i++) {
      const m = new THREE.Mesh(G('sphere', 1, 16, 12), this.mat);
      m.userData.r = 1.2 - i * 0.06;
      m.renderOrder = 2;
      g.scene.add(m);
      this.segs.push(m);
    }
    this.hit = new Set();
  }
  update(dt) {
    const g = this.g;
    this.t += dt;
    const T = 0.5;
    const hs = Math.min(1.3, this.t / T);
    for (let i = 0; i < this.segs.length; i++) {
      const m = this.segs[i];
      const s = Math.max(0, hs - i * 0.045);
      const along = s * this.L;
      const sway = Math.sin(s * 9 - this.t * 6) * 1.1 * (1 - s * 0.5);
      m.position.set(this.from.x + this.dir.x * along + this.dir.z * sway, 1.4 + Math.sin(s * Math.PI) * 1.2, this.from.z + this.dir.z * along - this.dir.x * sway);
      const fade = this.t > T + 0.15 ? Math.max(0, 1 - (this.t - T - 0.15) / 0.25) : 1;
      m.scale.setScalar(m.userData.r * fade * (i === 0 ? 1.4 : 1));
    }
    const h = this.segs[0].position;
    emit(g, 'stream', h.x, h.y, h.z, FOAM, 2.4, 0.7, 0.4, 2, 0.4);
    for (const e of g.enemies) {
      if (!e.alive || e.spawnT > 0 || this.hit.has(e)) continue;
      if (Math.hypot(e.pos.x - h.x, e.pos.z - h.z) < 2.2 + e.radius) {
        this.hit.add(e);
        g.damageEnemy(e, this.dmg, { ...this.base, dir: this.dir, knock: 8, heavy: true });
        launch(g, e, 3, 0.9);
        splash(g, e.pos, 0.6, { rings: false, light: false, mist: false });
      }
    }
    if (this.t >= T && !this.bit) {
      this.bit = true;
      const at = this.from.clone().addScaledVector(this.dir, this.L);
      splash(g, at, 2);
      g.aoe(at, 5, this.dmg * 0.7, { ...this.base, knock: 10, heavy: true });
      g.shake = Math.min(1.4, g.shake + 0.4);
    }
    return this.t < T + 0.4;
  }
  dispose() { for (const m of this.segs) this.g.scene.remove(m); this.mat.dispose(); }
}

function leviathanFang(g, dmg, base) {
  const p = g.player;
  const dir = g.aimDir.clone().setY(0).normalize();
  p.castLockT = Math.max(p.castLockT || 0, 0.7);
  const cut = (anim, flip, tilt, at) => [at, () => {
    p.ch.animator.playUpper(anim, { restart: true, duration: 0.3 });
    const c = p.pos.clone();
    tideArc(g, c, dir, 7, 1.1, { life: 0.24, y: 1.2, flip, tilt, color: flip ? AQUA : WATER });
    for (const e of g.enemies) if (e.alive && e.spawnT <= 0 && inCone(e, c, dir, 7, 1.1)) g.damageEnemy(e, dmg * 0.35, { ...base, dir, knock: 1.5 });
    g.sfx('water_slash');
  }];
  sequence(g, [
    cut('vcombo1', false, 0.5, 0),
    cut('vcombo2', true, -0.4, 0.17),
    cut('vstab', false, 0, 0.34),
    [0.48, () => {
      g.abilities.add(new SerpentStrike(g, dmg, base, p.pos.clone().addScaledVector(dir, 1), dir));
      g.hitstop(0.05);
      g.sfx('water_serpent'); g.sfx('water_splash', { k: 1.3 });
    }],
  ]);
}

/** 8. Ragnarök Tide: she rises on her wings and drives a colossal blade of sea into the earth. */
class RagnarokTide {
  constructor(g, dmg, base) {
    this.g = g; this.dmg = dmg; this.base = base; this.t = 0; this.hit = false;
    const p = g.player;
    this.at = g.clampedAim(24).setY(0);
    this.R = 10;
    p.lockT = 1.35;
    p.iframes = Math.max(p.iframes, 1.6);
    p.ch.animator.play('vraise', { restart: true, duration: 1.2 });
    this.zoneMat = energyDiscMaterial({ color: DEEP, edge: FOAM, intensity: 0.8, edgeIntensity: 2.4, spin: 0.8, speed: 1, opacity: 0 });
    this.zone = new THREE.Mesh(G('circle', 1, 64), this.zoneMat);
    this.zone.rotation.x = -Math.PI / 2;
    this.zone.position.set(this.at.x, 0.08, this.at.z);
    this.zone.scale.setScalar(this.R);
    // the blade: a long flattened shard of sea with a foam edge, falling point-first
    this.blade = new THREE.Group();
    const body = waterMesh(G('oct', 1, 0), { color: WATER, foam: AQUA, intensity: 0.9, foamIntensity: 1.6, opacity: 0.85, speed: 2.5, tile: [1, 3], fresnel: 2 });
    body.scale.set(1.2, 8, 0.28);
    const guard = waterMesh(G('box', 1, 1, 1), { color: AQUA, foam: FOAM, intensity: 1.8, foamIntensity: 2.6, opacity: 1, speed: 1, tile: [2, 1], fresnel: 1 });
    guard.scale.set(3.6, 0.45, 0.6);
    guard.position.y = 7.6;
    this.blade.add(body, guard);
    this.parts = [body, guard];
    this.blade.visible = false;
    g.scene.add(this.zone, this.blade);
    cine(g, 1.2, 0.6, 0.85);
    g.sfx('water_charge', { dur: 1 });
  }

  update(dt) {
    const g = this.g, p = g.player;
    this.t += dt;
    const t = this.t;
    if (t < 1.25) p.lift = easeOut(Math.min(1, t / 0.5)) * 3.2;
    this.zoneMat.userData.uOpacity.value = Math.min(0.75, t * 0.9);
    // the blade gathers above the target, then falls
    if (t > 0.35 && !this.hit) {
      this.blade.visible = true;
      const k = Math.min(1, (t - 0.35) / 0.7);
      const y = k < 0.6 ? 12.5 + (1 - k / 0.6) * 2 : 12.5 - easeOut((k - 0.6) / 0.4) * 5.5; // stays well below the camera (y≈21)
      this.blade.position.set(this.at.x, y, this.at.z);
      this.blade.rotation.set(0, (p.facing || 0) + t * 0.3, 0);
      const s = Math.min(1, (t - 0.35) / 0.3);
      this.blade.scale.setScalar(s);
      for (let i = 0; i < 4; i++) emit(g, 'stream', this.at.x + (Math.random() - 0.5) * 2, y - 7 + Math.random() * 15, this.at.z + (Math.random() - 0.5) * 3, Math.random() < 0.5 ? FOAM : AQUA, 2.4, 0.8, 0.4, 1.5, 0.3);
      if (k >= 1) this.strike();
    }
    if (this.hit && t > this.hitT + 0.25) p.lift = Math.max(0, p.lift - dt * 9);
    if (this.hit) {
      const k = Math.min(1, (t - this.hitT) / 0.6);
      this.blade.position.y = 7 - k * 8;
      for (const m of this.parts) m.material.userData.u.uOpacity.value = 1 - k;
    }
    return !this.hit || t < this.hitT + 0.9;
  }

  strike() {
    const g = this.g, c = this.at;
    this.hit = true;
    this.hitT = this.t;
    g.hitstop(0.16);
    g.shake = Math.min(2.2, g.shake + 1.6);
    g.canvasFilter('brightness(1.9) saturate(1.4)');
    during(g, 0.6, (t, k) => g.canvasFilter(`brightness(${(1.9 - 0.9 * k).toFixed(2)}) saturate(${(1.4 - 0.4 * k).toFixed(2)})`), () => g.canvasFilter(''));
    splash(g, c, 4);
    pillarFx(g.fx, c, AQUA, 3, 20, 0.8);
    g.vfx.ring(c, FOAM, 0.5, this.R * 1.4, 0.6);
    g.vfx.ring(c, WATER, 0.5, this.R * 2, 0.9, 0.2);
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      spikeFx(g.fx, _v.set(c.x + Math.cos(a) * this.R * 0.7, 0, c.z + Math.sin(a) * this.R * 0.7), AQUA, 3.4, 1);
    }
    for (const e of within(g, c, this.R)) {
      g.damageEnemy(e, this.dmg, { ...this.base, dir: dirTo(c, e), knock: 10, heavy: true, stun: 1 });
      launch(g, e, 5, 1.4);
    }
    // the impact leaves a churning maelstrom behind
    g.abilities.add(new Maelstrom(g, { pos: c, dmg: this.dmg * 0.12, base: this.base, duration: 3, radius: 9, scale: 0.8, collapse: 4 }));
    g.sfx('water_crash', { k: 1.6 });
  }

  dispose() {
    const g = this.g;
    g.scene.remove(this.zone, this.blade);
    this.zoneMat.dispose();
    disposeWater(...this.parts);
    g.player.lift = 0;
  }
}

const SKILLS = [
  {
    id: 'union_water_cleave', name: 'Tidebreaker Cleave', icon: '🗡️', mana: 10, cd: 2.5, dmg: 300,
    anim: 'none', aim: { cone: [9.5, 1.4] },
    desc: 'A two-handed sweep that throws a towering crescent of sea: knocks back and staggers everything in front.',
    cast(g, dmg, base) { tidebreaker(g, dmg, base); },
  },
  {
    id: 'union_water_rush', name: 'Riptide Rush', icon: '⚡', mana: 12, cd: 4, dmg: 340,
    anim: 'none', aim: { lane: [14, 4] },
    desc: 'Lunge 14m in a stab that cuts a channel through the horde, then drag every foe struck into your wake and finish with a slash.',
    cast(g, dmg, base) { riptideRush(g, dmg, base); },
  },
  {
    id: 'union_water_whirl', name: 'Maelstrom Whirl', icon: '🌀', mana: 18, cd: 7, dmg: 80,
    anim: 'none', aim: { self: 5.5 },
    desc: 'Spin into a whirlpool of steel for 1.8s, cutting everything around you 5 times a second and dragging it in. Ends in a crushing burst.',
    cast(g, dmg, base) { maelstromWhirl(g, dmg, base); },
  },
  {
    id: 'union_water_dive', name: 'Valkyrie Dive', icon: '🦅', mana: 20, cd: 8, dmg: 760,
    anim: 'none', aim: { area: [18, 7.5] },
    desc: 'Spread your wings, leap high and crash down blade-first: a ring of water spears erupts and launches the undead.',
    cast(g, dmg, base) { g.abilities.add(new ValkyrieDive(g, dmg, base)); },
  },
  {
    id: 'union_water_pierce', name: 'Abyssal Pierce', icon: '🔱', mana: 16, cd: 5, dmg: 680,
    anim: 'none', aim: { lane: [22, 2.6] },
    desc: 'Your thrust extends into a 22m spear of deep-sea pressure that pierces every foe and sunders their armour (+40% damage taken).',
    cast(g, dmg, base) { abyssalPierce(g, dmg, base); },
  },
  {
    id: 'union_water_tsunami', name: 'Tsunami Crash', icon: '🌊', mana: 26, cd: 9, dmg: 560,
    anim: 'none', aim: { lane: [30, 9] },
    desc: 'Slam your sword into the ground: a giant wave rolls 30m forward, launching and stunning everything it buries.',
    cast(g, dmg, base) { tsunamiCrash(g, dmg, base); },
  },
  {
    id: 'union_water_fang', name: 'Leviathan Fang', icon: '🐍', mana: 30, cd: 12, dmg: 950,
    anim: 'none', aim: { lane: [17, 4.4] },
    desc: 'Three lightning-fast cuts, then a spectral sea serpent lunges out of the blade, tearing through the line and launching foes.',
    cast(g, dmg, base) { leviathanFang(g, dmg, base); },
  },
  {
    id: 'union_water_ragnarok', name: 'Ragnarök Tide', icon: '⚔️', mana: 45, cd: 25, dmg: 2600,
    anim: 'none', aim: { area: [24, 10] },
    desc: 'Rise on your wings and call down a colossal blade of sea: a cataclysmic impact that launches everything, then leaves a raging maelstrom.',
    cast(g, dmg, base) { g.abilities.add(new RagnarokTide(g, dmg, base)); },
  },
].map((s) => ({ ...s, element: 'water', type: 'union', union: true, label: 'Union' }));

export const WATER_UNION = {
  name: 'Tidal Valkyrie', icon: '🌊', element: 'water', duration: 60,
  color: WATER, hot: FOAM,
  dmgMul: 1.5, speedMul: 1.25, regen: 15, cdMul: 0.85, armorMul: 0.6,
  aura: { radius: 4.5, dps: 40, burn: 0, slow: 0.25 },
  perks: ['+50% damage', '+25% speed', '+15 mana/s', '-15% cooldowns', '-40% damage taken', 'Slowing tide aura', 'Sword & shield combo', 'Valkyrie armour + water wings'],
  comboAnim: 'vcombo',
  skills: SKILLS,
  introDur: INTRO,
  intro, outro, tick, basic, cleanup,
};
