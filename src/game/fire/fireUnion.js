import * as THREE from 'three';
import { G, makeGlow, pillarFx, spikeFx } from '../fx';
import { Beam, Rain } from '../abilities';
import { energyOrbMaterial, energyDiscMaterial } from '../../shaders/EnergyMaterials';
import { UP, FIRE, HOT, WHITE, DEEP, sequence, during, emit, fireBurst, crescent, inCone, within, EmberTrail } from './fireFx';
import { FireCyclone } from './fireKit';

/*
 * FIRE UNION — "Phoenix Sovereign".
 *   intro()  the transformation: the mage rises, the grimoire dives into the chest, a fire
 *            vortex wraps the body, flames climb it from the feet up (BurningBody shader),
 *            then a detonation unfurls the phoenix wings and the mage descends, burning.
 *   tick()   the burning form: charcoal + lava skin, flame wings, a crown of fire for hair,
 *            burning hands, embers at the feet, a hovering stance.
 *   outro()  the fire recedes head → feet, the wings fold, the book returns.
 *   basic()  the basic attack becomes a flame-fist combo: punch crescents → punch → flame whirl.
 *   skills   eight union skills on keys 1–8.
 */

const INTRO = 1.8;
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _c = new THREE.Color();

const dirTo = (from, e) => {
  const d = new THREE.Vector3(e.pos.x - from.x, 0, e.pos.z - from.z);
  return d.lengthSq() > 1e-4 ? d.normalize() : new THREE.Vector3(0, 0, 1);
};
const easeOut = (k) => 1 - Math.pow(1 - k, 3);
const easeOutBack = (k) => 1 + 2.70158 * Math.pow(k - 1, 3) + 1.70158 * Math.pow(k - 1, 2);

// ═════════════════════ transformation ═════════════════════
function intro(g, u) {
  const p = g.player;
  const def = u.def;
  const at = p.pos.clone();
  u.form = { wing: 0, t: 0, head: p.ch.model.getObjectByName('head'), hands: ['handslotr', 'handslotl'].map((n) => p.ch.model.getObjectByName(n)).filter(Boolean) };
  p.lockT = INTRO;
  p.iframes = Math.max(p.iframes, INTRO + 0.5);
  p.ch.animator.play('transform', { fade: 0.25 });
  p.ch.extras.book?.dive();
  g.cinematic(INTRO * 0.85, 0.85, 0.74);
  g.sfx('fire_transform');
  // the first shockwave clears space
  g.nova(at, 7, 60 * p.dmgMult, { element: 'fire', knock: 12, stun: 1.2 });
  g.vfx.ring(at, HOT, 0.3, 7, 0.5);

  // rise + fire vortex + flames converging on the chest
  during(g, INTRO, (t, k) => {
    const rise = t < 1.4 ? easeOut(Math.min(1, t / 0.9)) * 1.5 : 1.5 - easeOut((t - 1.4) / 0.4) * 1.5;
    p.lift = rise;
    const y0 = p.lift;
    if (t < 1.4) {
      // spiral of fire wrapping the body, tightening as it climbs
      for (let i = 0; i < 12; i++) {
        const h = Math.random() * 3.4;
        const a = t * 12 + (i % 3) * 2.094 + h * 1.6;
        const r = (1.9 - t * 0.7) * (1 - h * 0.12);
        emit(g, 'stream', p.pos.x + Math.cos(a) * r, y0 + h, p.pos.z + Math.sin(a) * r, i % 3 ? FIRE : HOT, 2.8, 0.34, 0.28, 1.4, 0.03);
      }
      g.vfx.particles.burst('gather', _v.set(p.pos.x, y0 + 1.4, p.pos.z), 2, { color: HOT, intensity: 3, speed: [-9, -6], size: [0.1, 0.18], life: [0.25, 0.3], radius: 2.6 });
      // the ignition line climbing the body
      const b = p.burning.burn;
      if (b > 0 && b < 1) {
        const h = y0 + b * 2.7;
        for (let i = 0; i < 5; i++) {
          const a = Math.random() * Math.PI * 2;
          emit(g, 'stream', p.pos.x + Math.cos(a) * 0.45, h, p.pos.z + Math.sin(a) * 0.45, Math.random() < 0.5 ? WHITE : HOT, 3, 0.3, 0.3, 1.8, 0.03);
        }
      }
    }
    if (Math.floor(t * 10) !== Math.floor((t - 1 / 60) * 10)) g.vfx.lights.flash(_v.set(p.pos.x, 0, p.pos.z), FIRE, { intensity: 20 + 60 * k, distance: 10, duration: 0.15, y: y0 + 1.5 });
    if (u.vis) u.vis.disc.scale.setScalar(def.aura.radius * easeOut(Math.min(1, t / 1.2)));
  }, () => { p.lift = 0; g.camZoomTarget = 1; });

  sequence(g, [
    [0.35, () => fireBurst(g, _v.set(p.pos.x, p.lift + 1.4, p.pos.z), 0.9, { rings: false, smoke: false })], // the book enters
    [0.5, () => { p.burning.request('union', 1, 0.85); g.sfx('fire_ignite'); }],
    [1.4, () => {
      // DETONATION: wings unfurl
      g.hitstop(0.12);
      g.shake = Math.min(2, g.shake + 1.1);
      const c = _w.set(p.pos.x, p.lift + 1.4, p.pos.z);
      fireBurst(g, c, 3.2);
      pillarFx(g.fx, p.pos, HOT, 2.6, 30, 1.2);
      g.vfx.ring(p.pos, WHITE, 0.3, 10, 0.5);
      g.vfx.ring(p.pos, FIRE, 0.5, 14, 0.8, 0.2);
      g.vfx.lights.flash(p.pos, HOT, { intensity: 260, distance: 26, duration: 0.6, y: 3 });
      g.vfx.particles.burst('flare', c, 2, { color: WHITE, intensity: 3.4, size: [8, 10], life: [0.25, 0.35], speed: [0, 0] });
      g.canvasFilter('brightness(1.9) saturate(1.4)');
      during(g, 0.45, (t, k) => g.canvasFilter(`brightness(${(1.9 - 0.9 * k).toFixed(2)}) saturate(${(1.4 - 0.4 * k).toFixed(2)})`), () => g.canvasFilter(''));
      g.nova(p.pos, 9, 120 * p.dmgMult, { element: 'fire', knock: 14, heavy: true, burn: def.aura.burn, scorch: 3 });
      during(g, 0.5, (t, k) => { u.form.wing = easeOutBack(k); }, () => { u.form.wing = 1; });
      p.ch.animator.play('locomotion', { fade: 0.25 });
      p.ch.animator.playUpper('castRaise', { duration: 0.8 });
      g.cb.onUltimate?.({ name: def.name, icon: def.icon, css: '#ff8a2a', label: 'GRIMOIRE UNION' });
      g.sfx('fire_explode', { k: 1.2 }); g.sfx('fire_phoenix');
    }],
    [INTRO, () => g.toast(`${def.icon} UNION: ${def.name} — ${def.duration}s. Keys 1–8 are union skills.`, 'boss')],
  ]);
}

function outro(g, u) {
  const p = g.player;
  p.burning.release('union', 0.7);
  p.lift = 0;
  during(g, 0.45, (t, k) => { if (u.form) u.form.wing = 1 - easeOut(k); });
  fireBurst(g, _v.set(p.pos.x, 1.2, p.pos.z), 1.2, { smoke: true });
  g.vfx.ring(p.pos, FIRE, 0.4, 4, 0.5);
}

// ═════════════════════ the burning form ═════════════════════
function tick(g, dt, u, fade) {
  const p = g.player;
  const f = u.form;
  if (!f) return;
  f.t += dt;
  const y0 = p.lift + (p.hover || 0);
  if (u.active && p.lockT <= 0) p.hover = 0.3 + Math.sin(f.t * 2.6) * 0.07; // hovering stance
  else if (!u.active) p.hover = 0;
  const pt = g.vfx.particles;
  u.emitAcc += dt * 60;
  const n = Math.min(3, Math.floor(u.emitAcc));
  u.emitAcc -= n;
  const sf = Math.sin(p.facing), cf = Math.cos(p.facing);
  const W = f.wing * fade;
  const flap = Math.sin(f.t * 3.2);
  for (let k = 0; k < n && W > 0.02; k++) {
    for (const side of [-1, 1]) {
      for (let j = 0; j < 8; j++) {
        const s = Math.random();
        // wing in the mage's frame: a leading edge arcing out to the side and up, with a fan of
        // flame feathers trailing back from it (longer toward the tip) so it reads from above too
        const feather = Math.floor(Math.random() * 7) / 6;
        const v = Math.pow(Math.random(), 0.7);
        const se = Math.max(s, feather * 0.95);
        const span = W * (0.4 + se * 3.3);
        const lx = side * (span - v * 0.25 * W);
        const ly = y0 + 1.75 + (Math.sin(se * Math.PI) * 1.1 + se * 0.7) * W + flap * se * 0.55 * W - v * 0.7 * W;
        const lz = -0.4 - se * se * 0.8 * W - v * (0.6 + se * 1.7) * W;
        _c.setHex(v < 0.12 ? WHITE : v < 0.35 || se < 0.2 ? HOT : v > 0.85 ? DEEP : FIRE);
        pt.emit('stream', p.pos.x + lx * cf + lz * sf, ly, p.pos.z - lx * sf + lz * cf, _c, 3 * fade, 0.62 * (1 - v * 0.45), 0.22 + Math.random() * 0.12, 0.6, 0.05);
      }
    }
    // crown of fire for hair
    if (f.head) {
      f.head.getWorldPosition(_v);
      for (let i = 0; i < 3; i++) {
        const a = Math.random() * Math.PI * 2, r = Math.random() * 0.36;
        _c.setHex(Math.random() < 0.4 ? HOT : FIRE);
        pt.emit('stream', _v.x + Math.cos(a) * r - sf * 0.1, _v.y + 0.35 + Math.random() * 0.2, _v.z + Math.sin(a) * r - cf * 0.1, _c, 3 * fade, 0.55, 0.45, 2.2, 0.04);
      }
    }
    // burning hands
    for (const h of f.hands) {
      h.getWorldPosition(_v);
      _c.setHex(Math.random() < 0.5 ? HOT : FIRE);
      pt.emit('stream', _v.x, _v.y, _v.z, _c, 2.8 * fade, 0.45, 0.28, 1.4, 0.1);
    }
    // embers drifting off the body + fire at the feet
    const a = Math.random() * Math.PI * 2, rr = Math.random() * 0.6;
    _c.setHex(Math.random() < 0.5 ? HOT : FIRE);
    pt.emit('stream', p.pos.x + Math.cos(a) * rr, y0 + 0.3 + Math.random() * 2, p.pos.z + Math.sin(a) * rr, _c, 2 * fade, 0.25, 0.7, 2.2, 0.1);
    _c.setHex(FIRE);
    pt.emit('stream', p.pos.x + Math.cos(a) * 0.5, y0 + 0.1, p.pos.z + Math.sin(a) * 0.5, _c, 2.2 * fade, 0.6, 0.3, 1.2, 0.15);
  }
}

// ═════════════════════ basic attack: flame fists ═════════════════════
const UPPOWER = 2.4;
function basic(g, s, dmg, base, mods) {
  const p = g.player;
  const dir = g.aimDir.clone().setY(0).normalize();
  const c = p.pos.clone();
  const step = mods?.step ?? 0;
  const st = { ...base, element: 'fire', burn: Math.max(base.burn || 0, 8), scorch: 1 };
  g.sfx('fire_punch');
  if (mods?.finisher) {
    g.sfx('fire_explode', { k: 0.6 });
    // flame whirl: a full ring of fire + radial bolts
    crescent(g, c, dir, 7, Math.PI, { life: 0.42, y: 1.1 + p.lift + (p.hover || 0), sweep: 0 });
    crescent(g, c, dir, 4.6, Math.PI, { life: 0.34, y: 1.5 + (p.hover || 0), color: HOT, flip: true, sweep: 0 });
    g.nova(c, 7, dmg * UPPOWER, { ...st, knock: 9, heavy: true, scorch: 2 });
    for (let i = 0; i < 10; i++) {
      const d = dir.clone().applyAxisAngle(UP, (i / 10) * Math.PI * 2);
      g.spawnProjectile({ ...st, pos: g.castOrigin(d), dir: d, speed: 30, dmg: dmg * 0.8, size: 0.55, explode: 2, pierce: 1, chain: 0, homing: 0, life: 0.7, knock: 4 });
    }
    fireBurst(g, _v.set(c.x, 1.2, c.z), 1.3, { smoke: false });
    g.shake = Math.min(1.4, g.shake + 0.4);
    g.hitstop(0.05);
    return;
  }
  // punch crescents, alternating sides
  const flip = step === 1;
  crescent(g, c, dir, 5.5, 0.85, { life: 0.26, y: 1.25 + (p.hover || 0), flip, tilt: flip ? -0.25 : 0.25 });
  let n = 0;
  for (const e of g.enemies) {
    if (!e.alive || e.spawnT > 0 || !inCone(e, c, dir, 5.5, 0.85)) continue;
    n++;
    g.damageEnemy(e, dmg * UPPOWER, { ...st, dir: dirTo(c, e), knock: 3 });
  }
  if (n) g.hitstop(0.03);
  const o = g.castOrigin(dir);
  g.spawnProjectile({ ...st, basic: true, pos: o, dir, speed: 36, dmg: dmg * 1.4, size: 0.6, explode: 1.9, pierce: 1, chain: 0, homing: 0, life: 0.9, knock: 3 });
  g.vfx.muzzle('fire', o, 1.6);
}

// ═════════════════════ the eight union skills ═════════════════════
class BlazingComet {
  constructor(g, dmg, base) {
    this.g = g; this.dmg = dmg; this.base = base; this.t = 0;
    const p = g.player;
    this.dir = g.aimDir.clone().setY(0).normalize();
    this.from = p.pos.clone();
    this.D = 15; this.T = 0.34;
    p.lockT = this.T + 0.05;
    p.iframes = Math.max(p.iframes, this.T + 0.3);
    p.slowT = 0;
    p.ch.animator.play('dodgeF', { restart: true, duration: this.T + 0.2 });
    this.mat = energyOrbMaterial({ color: FIRE, core: HOT, intensity: 2.6, coreIntensity: 3.6, power: 1.6, scroll: 4, opacity: 0.85, side: THREE.DoubleSide, shared: false });
    this.shell = new THREE.Mesh(G('sphere', 1, 24, 16), this.mat);
    this.shell.scale.set(1.5, 1.5, 2.3);
    this.halo = makeGlow(FIRE, 7, 1);
    g.scene.add(this.shell, this.halo);
    this.trailH = g.vfx.trail(this.shell, 'fire', 2.6, 22);
    this.trail = new EmberTrail(g, { dps: dmg * 0.6, life: 5, radius: 1.7, scorch: 1, base });
    this.hit = new Set();
    this.last = 0;
    fireBurst(g, this.from, 1.2);
    g.sfx('fire_dash'); g.sfx('fire_inferno', { dur: 0.8 });
  }

  update(dt) {
    const { g, dir } = this;
    const p = g.player;
    this.t += dt;
    const k = Math.min(1, this.t / this.T);
    const e = k * k * (3 - 2 * k);
    p.pos.x = this.from.x + dir.x * this.D * e;
    p.pos.z = this.from.z + dir.z * this.D * e;
    p.lift = Math.sin(k * Math.PI) * 0.6;
    this.shell.position.set(p.pos.x, p.lift + 1.2, p.pos.z);
    this.shell.lookAt(_v.copy(this.shell.position).add(dir));
    this.halo.position.copy(this.shell.position);
    if (this.D * e - this.last > 1.4) { this.last = this.D * e; this.trail.add(p.pos); }
    for (let i = 0; i < 5; i++) emit(this.g, 'stream', p.pos.x + (Math.random() - 0.5) * 1.6, 0.4 + Math.random() * 2, p.pos.z + (Math.random() - 0.5) * 1.6, i % 2 ? FIRE : HOT, 3, 0.9, 0.35, 1.5, 0.1);
    for (const en of g.enemies) {
      if (!en.alive || en.spawnT > 0 || this.hit.has(en)) continue;
      if (Math.hypot(en.pos.x - p.pos.x, en.pos.z - p.pos.z) < 2.2 + en.radius) {
        this.hit.add(en);
        const side = (en.pos.x - p.pos.x) * dir.z - (en.pos.z - p.pos.z) * dir.x >= 0 ? 1 : -1;
        g.damageEnemy(en, this.dmg, { ...this.base, dir: new THREE.Vector3(dir.z * side, 0, -dir.x * side), knock: 8, scorch: 2, heavy: true });
        fireBurst(g, en.pos, 0.7, { smoke: false, rings: false, light: false });
      }
    }
    if (k >= 1) {
      p.lift = 0;
      fireBurst(g, _v.set(p.pos.x, 1, p.pos.z), 2.4);
      g.aoe(p.pos, 6.5, this.dmg * 1.6, { ...this.base, knock: 11, heavy: true, scorch: 2 });
      g.vfx.ring(p.pos, HOT, 0.4, 7, 0.5);
      g.shake = Math.min(1.6, g.shake + 0.7);
      g.hitstop(0.07);
      g.sfx('fire_explode');
      return false;
    }
    return true;
  }

  dispose() { this.g.vfx.endTrail(this.trailH); this.g.scene.remove(this.shell, this.halo); this.mat.dispose(); }
}

class PhoenixDive {
  constructor(g, dmg, base) {
    this.g = g; this.dmg = dmg; this.base = base; this.t = 0;
    const p = g.player;
    this.from = p.pos.clone();
    this.to = g.clampedAim(18);
    this.T = 0.85;
    p.lockT = this.T + 0.12;
    p.iframes = Math.max(p.iframes, this.T + 0.4);
    p.ch.animator.play('leap', { restart: true, duration: this.T + 0.3 });
    this.mat = energyDiscMaterial({ color: FIRE, edge: HOT, intensity: 0.8, edgeIntensity: 2.4, spin: 1.5, speed: 1.5, opacity: 0 });
    this.tele = new THREE.Mesh(G('circle', 1, 48), this.mat);
    this.tele.rotation.x = -Math.PI / 2;
    this.tele.position.set(this.to.x, 0.08, this.to.z);
    this.tele.scale.setScalar(8);
    g.scene.add(this.tele);
    fireBurst(g, this.from, 1, { rings: true });
    g.sfx('fire_dash');
  }

  update(dt) {
    const { g } = this;
    const p = g.player;
    this.t += dt;
    const k = Math.min(1, this.t / this.T);
    const e = k * k * (3 - 2 * k);
    p.pos.lerpVectors(this.from, this.to, e).setY(0);
    p.lift = Math.sin(k * Math.PI) * 6 * (k < 0.5 ? 1 : 1 - (k - 0.5) * 0.3);
    this.mat.userData.uOpacity.value = 0.25 + 0.6 * k;
    for (let i = 0; i < 4; i++) emit(g, 'stream', p.pos.x + (Math.random() - 0.5), p.lift + 0.5 + Math.random() * 2, p.pos.z + (Math.random() - 0.5), i % 2 ? FIRE : HOT, 3, 0.8, 0.4, 1, 0.1);
    if (k >= 1) {
      p.lift = 0;
      const c = this.to;
      g.hitstop(0.1);
      g.shake = Math.min(2, g.shake + 1.2);
      fireBurst(g, c, 3);
      pillarFx(g.fx, c, HOT, 2.5, 20, 0.8);
      g.vfx.ring(c, WHITE, 0.3, 8, 0.45);
      g.vfx.ring(c, FIRE, 0.5, 12, 0.8, 0.2);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        spikeFx(g.fx, _v.set(c.x + Math.cos(a) * 4.2, 0, c.z + Math.sin(a) * 4.2), FIRE, 2.6, 0.9);
      }
      g.aoe(c, 8.5, this.dmg, { ...this.base, knock: 13, stun: 1.6, heavy: true, scorch: 3 });
      g.addZone({ ...this.base, pos: c.clone(), radius: 6.5, dps: this.dmg * 0.1, duration: 4, healPs: 0 });
      g.sfx('fire_explode', { k: 1.2 }); g.sfx('fire_golem');
      return false;
    }
    return true;
  }

  dispose() { this.g.scene.remove(this.tele); this.mat.dispose(); }
}

class PhoenixAscension {
  constructor(g, dmg, base) {
    this.g = g; this.dmg = dmg; this.base = base; this.t = 0;
    const p = g.player;
    this.dir = g.aimDir.clone().setY(0).normalize();
    this.from = p.pos.clone().addScaledVector(this.dir, -5);
    this.len = 44; this.T = 1.4;
    this.mat = energyOrbMaterial({ color: FIRE, core: WHITE, intensity: 3, coreIntensity: 4.5, power: 1.3, scroll: 3, shared: false });
    this.bird = new THREE.Group();
    const body = new THREE.Mesh(G('sphere', 1, 20, 14), this.mat);
    body.scale.set(0.9, 0.9, 2.4);
    const head = new THREE.Mesh(G('sphere', 0.65, 16, 12), this.mat);
    head.position.set(0, 0.5, 2.2);
    this.bird.add(body, head, makeGlow(FIRE, 16, 1));
    g.scene.add(this.bird);
    this.trailH = g.vfx.trail(this.bird, 'fire', 4, 28);
    this.trail = new EmberTrail(g, { dps: dmg * 0.15, life: 5, radius: 2.2, scorch: 1, base });
    this.hit = new Set();
    this.last = 0;
    g.cinematic(0.35, 0.35, 0.9);
    sequence(g, [[0.25, () => { g.camZoomTarget = 1; }]]);
    pillarFx(g.fx, p.pos, HOT, 2, 18, 0.7);
    g.cb.onUltimate?.({ name: 'Phoenix Ascension', icon: '🐦‍🔥', css: '#ff8a2a', label: 'UNION ULTIMATE' });
    g.sfx('fire_phoenix'); g.sfx('fire_inferno', { dur: 2 });
  }

  update(dt) {
    const { g, dir } = this;
    this.t += dt;
    const k = Math.min(1, this.t / this.T);
    const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    const along = this.len * e;
    const x = this.from.x + dir.x * along, z = this.from.z + dir.z * along;
    const y = 3.2 + Math.sin(k * Math.PI) * 2.2 - (k > 0.85 ? (k - 0.85) * 20 : 0);
    this.bird.position.set(x, Math.max(0.8, y), z);
    this.bird.lookAt(_v.set(x + dir.x, this.bird.position.y, z + dir.z));
    const flap = Math.sin(this.t * 11);
    const sf = dir.x, cf = dir.z; // forward
    // wings (particles in the bird's frame), 9 units across
    for (const side of [-1, 1]) {
      for (let j = 0; j < 12; j++) {
        const s = Math.random();
        const v = Math.random() * (1 - s * 0.5);
        const lx = side * (0.8 + s * 4.6);
        const ly = Math.sin(s * Math.PI * 0.8) * 0.8 + flap * s * 1.8 - v * 0.6;
        const lz = -s * s * 1.6 - v * 1.4;
        // right = (cf, -sf), forward = (sf, cf)
        emit(g, 'stream', x + lx * cf + lz * sf, this.bird.position.y + ly, z - lx * sf + lz * cf, v < 0.2 || s < 0.2 ? HOT : FIRE, 3.2, 1.3 * (1 - s * 0.4), 0.28, 0.6, 0.1);
      }
    }
    for (let j = 0; j < 8; j++) {
      const s = Math.random();
      emit(g, 'stream', x - sf * (2 + s * 5) + (Math.random() - 0.5) * s * 2, this.bird.position.y - s * 0.5, z - cf * (2 + s * 5) + (Math.random() - 0.5) * s * 2, s < 0.3 ? HOT : FIRE, 3, 1.1 * (1 - s * 0.5), 0.35, 0.8, 0.1);
    }
    if (along - this.last > 2) { this.last = along; this.trail.add(_v.set(x, 0, z)); }
    for (const en of g.enemies) {
      if (!en.alive || en.spawnT > 0 || this.hit.has(en)) continue;
      if (Math.hypot(en.pos.x - x, en.pos.z - z) < 4 + en.radius) {
        this.hit.add(en);
        g.damageEnemy(en, this.dmg, { ...this.base, dir: dirTo(_v.set(x, 0, z), en), knock: 9, heavy: true, scorch: 3, burn: 30 });
        fireBurst(g, en.pos, 0.9, { smoke: false, rings: false, light: false });
      }
    }
    if (Math.floor(this.t * 8) !== Math.floor((this.t - dt) * 8)) g.vfx.lights.flash(this.bird.position, FIRE, { intensity: 90, distance: 16, duration: 0.2, y: this.bird.position.y });
    g.shake = Math.max(g.shake, 0.3);
    if (k >= 1) {
      const c = _w.set(x, 0, z);
      fireBurst(g, c, 3.6);
      pillarFx(g.fx, c, HOT, 3.5, 30, 1);
      g.vfx.ring(c, WHITE, 0.4, 10, 0.5);
      g.vfx.ring(c, FIRE, 0.5, 15, 0.9, 0.2);
      g.nova(c, 11, this.dmg * 0.8, { ...this.base, knock: 12, heavy: true, scorch: 3 });
      g.addZone({ ...this.base, pos: c.clone(), radius: 8, dps: this.dmg * 0.06, duration: 5, healPs: 0 });
      g.shake = Math.min(2, g.shake + 1.2);
      g.hitstop(0.12);
      g.sfx('fire_explode', { k: 1.4 });
      return false;
    }
    return true;
  }

  dispose() { this.g.vfx.endTrail(this.trailH); this.g.scene.remove(this.bird); this.mat.dispose(); }
}

const SKILLS = [
  {
    id: 'union_fire_wings', name: 'Phoenix Talons', icon: '🪶', mana: 10, cd: 2.2, dmg: 140, burn: 10, scorch: 1,
    anim: 'castShoot', aim: { cone: [22, 0.95] },
    desc: 'Three waves of 14 exploding phoenix feathers.',
    cast(g, dmg, base) {
      sequence(g, [0, 0.13, 0.26].map((at, w) => [at, () => {
        const o = g.castOrigin(g.aimDir);
        for (let i = 0; i < 14; i++) {
          const a = (i / 13 - 0.5) * 1.8 + (w % 2 ? 0.065 : 0);
          g.spawnProjectile({
            ...base, pos: o.clone(), dir: g.aimDir.clone().applyAxisAngle(UP, a), speed: 26, dmg, size: 0.5,
            explode: 1.8, pierce: 2, chain: 0, homing: 0, life: 0.85, heavy: w === 2, knock: 3,
          });
        }
        g.vfx.muzzle('fire', o, 2.2);
        g.shake = Math.min(1.2, g.shake + 0.12);
      }]));
    },
  },
  {
    id: 'union_fire_lance', name: 'Solar Lance', icon: '☀️', mana: 20, cd: 7, dmg: 420, burn: 14, scorch: 1,
    anim: 'castLong', aim: { lane: [44, 4] },
    desc: 'A colossal beam of sunfire that follows your aim.',
    cast(g, dmg, base) {
      g.abilities.add(new Beam(g, { element: 'fire', dps: dmg, duration: 2.2, length: 44, width: 4, big: true, st: { ...base, heavy: true } }));
    },
  },
  {
    id: 'union_fire_meteor', name: 'Meteor Cataclysm', icon: '☄️', mana: 25, cd: 9, dmg: 260, burn: 12, scorch: 1,
    anim: 'castRaise', aim: { area: [26, 9] },
    desc: '36 meteors rain on the target, then one giant meteor lands.',
    cast(g, dmg, base) {
      const center = g.clampedAim(26);
      g.abilities.add(new Rain(g, { ...base, count: 36, radius: 9, duration: 2, drop: 2.2 }, dmg, center, { size: 0.8 }));
      sequence(g, [[1.5, () => g.addStrike({ ...base, pos: center.clone(), radius: 6.5, delay: 0.9, dmg: dmg * 5, kind: 'meteor', heavy: true, knock: 12, stun: 1 })]]);
    },
  },
  {
    id: 'union_fire_nova', name: 'Rebirth Supernova', icon: '🔥', mana: 35, cd: 14, dmg: 800, burn: 20, scorch: 3,
    anim: 'castRaise', aim: { self: 16 },
    desc: 'Explode like a newborn sun: three shockwaves, a burning field, and 30% health restored.',
    cast(g, dmg, base) {
      const p = g.player;
      const at = p.pos.clone();
      g.cinematic(0.35, 0.3, 1.1);
      pillarFx(g.fx, at, FIRE, 3, 26, 1.1);
      fireBurst(g, _v.set(at.x, 1.2, at.z), 3);
      g.nova(at, 16, dmg, { ...base, heavy: true, knock: 14, stun: 1 });
      g.healPlayer(p.maxHp * 0.3, true);
      g.addZone({ ...base, pos: at.clone(), radius: 8, dps: dmg * 0.08, duration: 5, healPs: 0 });
      g.hitstop(0.08);
      sequence(g, [
        [0.45, () => g.nova(at, 11, dmg * 0.4, { ...base, knock: 8 })],
        [0.9, () => { g.nova(at, 7, dmg * 0.3, { ...base, knock: 6 }); g.camZoomTarget = 1; }],
      ]);
    },
  },
  {
    id: 'union_fire_comet', name: 'Blazing Comet', icon: '🌠', mana: 15, cd: 4, dmg: 380, burn: 10, scorch: 2,
    anim: 'none', aim: { lane: [15, 4.4] },
    desc: 'Become a comet: tear through the undead along your aim, leave a burning road, and explode where you land.',
    cast(g, dmg, base) { g.abilities.add(new BlazingComet(g, dmg, base)); },
  },
  {
    id: 'union_fire_dive', name: 'Phoenix Dive', icon: '🦅', mana: 25, cd: 8, dmg: 950, burn: 16, scorch: 3,
    anim: 'none', aim: { area: [18, 8.5] },
    desc: 'Leap high into the air and crash down on the target: a flaming crater that stuns and burns.',
    cast(g, dmg, base) { g.abilities.add(new PhoenixDive(g, dmg, base)); },
  },
  {
    id: 'union_fire_pyroclasm', name: 'Pyroclasm', icon: '🌪️', mana: 30, cd: 12, dmg: 90, burn: 10, scorch: 1,
    anim: 'castRaise', aim: { self: 12 },
    desc: 'Four fire cyclones burst from you and hunt the undead for 5 seconds.',
    cast(g, dmg, base) {
      const p = g.player;
      for (let i = 0; i < 4; i++) {
        const a = Math.atan2(g.aimDir.x, g.aimDir.z) + (i / 4) * Math.PI * 2;
        const vel = new THREE.Vector3(Math.sin(a) * 9, 0, Math.cos(a) * 9);
        g.abilities.add(new FireCyclone(g, { pos: p.pos.clone().addScaledVector(vel, 0.15), vel, dmg, base, duration: 5, radius: 5, hunt: true, speed: 7, scale: 0.8 }));
      }
      g.vfx.ring(p.pos, HOT, 0.4, 8, 0.5);
      g.shake = Math.min(1.4, g.shake + 0.4);
    },
  },
  {
    id: 'union_fire_ascension', name: 'Phoenix Ascension', icon: '🐦‍🔥', mana: 50, cd: 20, dmg: 1500, burn: 30, scorch: 3,
    anim: 'castLong', aim: { lane: [44, 9] },
    desc: 'A colossal phoenix of living flame bursts from you, scorching a 44m road before diving into a firestorm.',
    cast(g, dmg, base) { g.abilities.add(new PhoenixAscension(g, dmg, base)); },
  },
].map((s) => ({ ...s, element: 'fire', type: 'union', union: true, label: 'Union' }));

export const FIRE_UNION = {
  name: 'Phoenix Sovereign', icon: '🔥', duration: 60,
  color: FIRE, hot: HOT,
  dmgMul: 1.5, speedMul: 1.2, regen: 15, cdMul: 0.85,
  aura: { radius: 4.5, dps: 45, burn: 8 },
  perks: ['+50% damage', '+20% speed', '+15 mana/s', '-15% cooldowns', 'Burning aura', 'Flame-fist combo', 'Burning phoenix form'],
  skills: SKILLS,
  introDur: INTRO,
  intro, outro, tick, basic,
};
