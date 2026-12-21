import * as THREE from 'three';
import { Assets } from '../../assets/AssetLoader';
import { burningBodyMaterial } from '../../shaders/FireMaterials';
import { pillarFx, glowTexture } from '../fx';
import { FIRE, HOT, emit, fireBurst, within } from './fireFx';

/*
 * MOLTEN VANGUARD — fire golems (model: Grab3D "Stone Golem", CC0, see assets-src/golem).
 *  - one cast raises a squad of MAX_GOLEMS in a pentagon; recasting makes the old squad erupt
 *  - fragile: 80 HP, no armor or regeneration; hurt by enemy claws, shots, blasts and bosses
 *  - every hit deals a flat GOLEM_HIT; lives 30s (s.duration) then crumbles
 *  - hunts the undead (run clip) or follows the mage in formation (walk clip)
 *  - attacks are posed on top of the clips through the arm / spine bones:
 *    alternating burning punches and a two-handed ground slam
 *  - taunts nearby non-boss undead (enemies.js reads g.taunts)
 *  - erupts when it falls or its time runs out
 */

export const MAX_GOLEMS = 5;
export const GOLEM_HIT = 20; // damage of every punch / slam
const HEIGHT = 3.6;
const REACH = 2.7;
const HUNT_R = 24;

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _pq = new THREE.Quaternion();
const _d = new THREE.Quaternion();
const _ax = new THREE.Vector3();

// one lava-skinned material for every golem (built from the model's own stone texture)
let lavaSkin = null;
function golemMaterial(src) {
  if (lavaSkin) return lavaSkin;
  lavaSkin = burningBodyMaterial(src, { level: 0.9 });
  const u = lavaSkin.userData.u;
  u.uBurn.value = 1;
  u.uFeet.value = 0;
  u.uHead.value = 100; // burnt everywhere: charred stone laced with thin lava cracks
  u.uSharp.value = 70;
  u.uLava.value.multiplyScalar(0.7);
  u.uRimCol.value.multiplyScalar(0.18);
  lavaSkin.userData.shared = true;
  return lavaSkin;
}

/** Rotate a bone by `angle` around a WORLD axis (works whatever the rig's local bone axes are). */
function swing(bone, axis, angle) {
  if (!bone || !angle) return;
  bone.parent.getWorldQuaternion(_pq);
  _q.setFromAxisAngle(axis, angle);
  _d.copy(_pq).invert().multiply(_q).multiply(_pq);
  bone.quaternion.premultiply(_d);
}

function hpBar() {
  const mk = (color, opacity) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ color, transparent: true, opacity, depthTest: false, toneMapped: false }));
    s.center.set(0.5, 0.5);
    s.renderOrder = 10;
    return s;
  };
  const bg = mk(0x1a0a06, 0.75);
  const fill = mk(0xff7a1a, 1);
  return { bg, fill };
}

export class FireGolem {
  constructor(g, dmg, base, s, index, pos, delay = 0) {
    this.g = g; this.dmg = dmg; this.base = base;
    this.t = -delay; // staggered rise: waits underground until t reaches 0
    this.dur = s.duration || 60;
    this.index = index;
    const p = g.player;
    this.pos = pos.clone().setY(0);
    this.radius = 1.25;
    this.tauntR = 13;
    this.alive = true;
    // fragile: a flat 80 HP each
    this.maxHp = this.hp = 80;
    this.armor = 0;
    this.regen = 0;
    this.punchCd = 0.5; this.slamCd = 2.5; this.atk = null; this.arm = 0; this.hurtT = 0;
    this.facing = Math.atan2(p.pos.x - this.pos.x, p.pos.z - this.pos.z) + Math.PI;

    const t = Assets.character('golem');
    this.model = t.scene;
    const sc = HEIGHT / (t.height || 2.8);
    this.model.scale.multiplyScalar(sc);
    this.model.traverse((o) => {
      if (o.isMesh) { o.material = golemMaterial(o.material); o.castShadow = true; o.frustumCulled = false; }
    });
    this.bones = {};
    for (const n of ['Spine', 'Spine01', 'Spine02', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand', 'Head', 'headfront']) {
      this.bones[n] = this.model.getObjectByName(n);
    }
    this.root = new THREE.Group();
    this.root.add(this.model);
    this.mixer = new THREE.AnimationMixer(this.model);
    const clip = (n) => t.animations.find((a) => a.name === n);
    this.walk = this.mixer.clipAction(clip('walk'));
    this.run = this.mixer.clipAction(clip('run'));
    for (const a of [this.walk, this.run]) { a.play(); a.weight = 0; }
    this.walk.weight = 1;
    this.walk.timeScale = 0.2;
    this.moveW = 0; // 0 idle .. 1 walk .. 2 run
    // glowing eyes + core
    this.eyes = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color(HOT).multiplyScalar(3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    this.eyes.scale.setScalar(0.7);
    this.bar = hpBar();
    this.root.position.set(this.pos.x, -4, this.pos.z);
    this.root.visible = this.eyes.visible = this.bar.bg.visible = this.bar.fill.visible = false;
    g.scene.add(this.root, this.eyes, this.bar.bg, this.bar.fill);
    (g.taunts ||= []).push(this);
    if (this.t >= 0) this.riseFx();
  }

  /** Bursting up out of a magma pool. */
  riseFx() {
    const g = this.g;
    this.root.visible = this.eyes.visible = this.bar.bg.visible = this.bar.fill.visible = true;
    g.vfx.ring(this.pos, HOT, 0.4, 5.5, 0.55);
    g.vfx.ring(this.pos, FIRE, 0.5, 8, 0.8, 0.2);
    fireBurst(g, this.pos, 1.8, { light: this.index === 0 });
    pillarFx(g.fx, this.pos, FIRE, 1.8, 12, 0.8);
    g.shake = Math.min(1.4, g.shake + 0.35);
    g.sfx('fire_golem');
  }

  /** Taken from enemy claws (enemies.js tauntedAI). */
  hurt(d) {
    if (!this.alive || this.t < 0) return; // still underground
    const dd = d * (1 - this.armor);
    this.hp -= dd;
    this.hurtT = 0.15;
    if (dd >= 1) this.g.floatText(_v.set(this.pos.x, HEIGHT + 1.2, this.pos.z), `-${Math.round(dd)}`, '#ff9a4a', 13);
    if (this.hp <= 0) this.erupt();
  }

  erupt() {
    if (!this.alive) return;
    this.alive = false;
    this.boomT = 0.45;
    const g = this.g;
    g.taunts = (g.taunts || []).filter((x) => x !== this);
    g.floatText(_v.set(this.pos.x, HEIGHT + 1.4, this.pos.z), 'CRUMBLES', '#ffb040', 18);
  }

  /** Closest living undead within HUNT_R (prefers those close to the mage). */
  pickTarget() {
    const g = this.g, p = g.player.pos;
    let best = null, bs = Infinity;
    for (const e of g.enemies) {
      if (!e.alive || e.spawnT > 0) continue;
      const d = Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z);
      if (d > HUNT_R) continue;
      const score = d + Math.hypot(e.pos.x - p.x, e.pos.z - p.z) * 0.35 - (e.tauntBy === this ? 3 : 0);
      if (score < bs) { bs = score; best = e; }
    }
    return best;
  }

  update(dt) {
    const g = this.g;
    this.t += dt;
    lavaSkin.userData.u.uInvView.value.copy(g.camera.matrixWorld);

    if (this.boomT != null) return this.updateEruption(dt);
    if (this.t < 0) return true; // still waiting underground
    if (this.t - dt < 0) this.riseFx();
    if (this.t >= this.dur || g.state === 'dead') { this.erupt(); return true; }

    this.hp = Math.min(this.maxHp, this.hp + this.maxHp * this.regen * dt);
    this.hurtT -= dt;
    this.punchCd -= dt; this.slamCd -= dt;
    const rise = Math.min(1, this.t / 0.6);

    // ── decide: hunt, fight, or follow the mage ──
    let want = 0, speed = 0, tx = this.pos.x, tz = this.pos.z;
    if (!this.target?.alive || Math.random() < dt * 2) this.target = this.pickTarget();
    const e = this.target;
    if (e) {
      const d = Math.hypot(e.pos.x - this.pos.x, e.pos.z - this.pos.z);
      this.facingTo(e.pos.x, e.pos.z, dt);
      if (d > REACH + e.radius * 0.5 && !this.atk) { want = 2; speed = 6.2; tx = e.pos.x; tz = e.pos.z; }
      else if (!this.atk && rise >= 1) this.chooseAttack(d);
    } else {
      // formation around the mage
      const p = g.player.pos;
      const a = (this.index / MAX_GOLEMS) * Math.PI * 2 + 0.6;
      const fx = p.x + Math.cos(a) * 4.2, fz = p.z + Math.sin(a) * 4.2;
      const d = Math.hypot(fx - this.pos.x, fz - this.pos.z);
      if (d > 1) { want = d > 7 ? 2 : 1; speed = d > 7 ? 6.2 : 4; tx = fx; tz = fz; this.facingTo(fx, fz, dt); }
    }
    if (this.atk || rise < 1) { want = 0; speed = 0; }
    if (speed > 0) {
      const dx = tx - this.pos.x, dz = tz - this.pos.z, l = Math.hypot(dx, dz) || 1;
      this.pos.x += (dx / l) * speed * dt;
      this.pos.z += (dz / l) * speed * dt;
    }
    this.collide();

    // ── animation: idle / walk / run blend, attacks layered through the bones ──
    this.moveW += (want - this.moveW) * Math.min(1, dt * 6);
    const m = this.moveW;
    this.walk.weight = m < 1 ? 1 : 2 - m;
    this.run.weight = m < 1 ? 0 : m - 1;
    this.walk.timeScale = 0.2 + Math.min(1, m) * 0.9;
    this.run.timeScale = 1.05;
    this.mixer.update(dt);
    this.root.position.set(this.pos.x, -4 * Math.pow(1 - rise, 3), this.pos.z);
    this.root.rotation.y = this.facing;
    this.poseAttack(dt);
    this.root.updateMatrixWorld(true);
    this.effects(dt);
    return true;
  }

  facingTo(x, z, dt) {
    const want = Math.atan2(x - this.pos.x, z - this.pos.z);
    let d = want - this.facing;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    this.facing += Math.sign(d) * Math.min(Math.abs(d), dt * 7);
  }

  collide() {
    const g = this.g;
    for (const e of g.enemies) {
      if (!e.alive || e.spawnT > 0 || e.isBoss) continue;
      const dx = e.pos.x - this.pos.x, dz = e.pos.z - this.pos.z;
      const d = Math.hypot(dx, dz), min = this.radius + e.radius;
      if (d < min && d > 1e-3) { e.pos.x = this.pos.x + (dx / d) * min; e.pos.z = this.pos.z + (dz / d) * min; }
    }
    for (const o of g.taunts) {
      if (o === this) continue;
      const dx = this.pos.x - o.pos.x, dz = this.pos.z - o.pos.z;
      const d = Math.hypot(dx, dz), min = this.radius + o.radius;
      if (d < min && d > 1e-3) { this.pos.x += (dx / d) * (min - d) * 0.5; this.pos.z += (dz / d) * (min - d) * 0.5; }
    }
    const r = Math.hypot(this.pos.x, this.pos.z), maxR = 44;
    if (r > maxR) { this.pos.x *= maxR / r; this.pos.z *= maxR / r; }
  }

  chooseAttack(d) {
    const crowd = within(this.g, this.pos, 5.5).length;
    if (this.slamCd <= 0 && crowd >= 2) { this.atk = { kind: 'slam', t: 0, dur: 0.85, hitAt: 0.55, hit: false }; this.slamCd = 7; }
    else if (this.punchCd <= 0 && d < REACH + 1.5) { this.arm = 1 - this.arm; this.atk = { kind: 'punch', t: 0, dur: 0.5, hitAt: 0.28, hit: false }; this.punchCd = 1.1; }
  }

  /** Attack poses on top of the walk clip + their hit frames. */
  poseAttack(dt) {
    const a = this.atk;
    const b = this.bones;
    // flinch when struck
    if (this.hurtT > 0) { _ax.set(Math.cos(this.facing), 0, -Math.sin(this.facing)); swing(b.Spine, _ax, 0.08); }
    if (!a) return;
    a.t += dt;
    const k = a.t / a.dur;
    // the golem's right-hand axis in world space (rotating around it pitches limbs fwd/back)
    _ax.set(Math.cos(this.facing), 0, -Math.sin(this.facing));
    if (a.kind === 'punch') {
      // wind back, then drive the fist forward
      const wind = k < 0.45 ? Math.sin((k / 0.45) * Math.PI * 0.5) : Math.max(0, 1 - (k - 0.45) / 0.1);
      const drive = k < 0.45 ? 0 : Math.sin(Math.min(1, (k - 0.45) / 0.55) * Math.PI);
      const sh = this.arm ? b.RightArm : b.LeftArm;
      const fa = this.arm ? b.RightForeArm : b.LeftForeArm;
      swing(sh, _ax, 0.6 * wind - 1.5 * drive);
      swing(fa, _ax, -0.5 * wind - 0.3 * drive);
      swing(b.Spine01, _w.set(0, 1, 0), (this.arm ? 1 : -1) * (0.25 * wind - 0.4 * drive));
    } else {
      // raise both fists overhead, then slam the ground
      const up = k < 0.55 ? Math.sin((k / 0.55) * Math.PI * 0.5) : Math.max(0, 1 - (k - 0.55) / 0.12);
      const down = k < 0.55 ? 0 : Math.sin(Math.min(1, (k - 0.55) / 0.45) * Math.PI * 0.5) * (1 - Math.max(0, k - 0.8) / 0.2);
      for (const [sh, fa] of [[b.LeftArm, b.LeftForeArm], [b.RightArm, b.RightForeArm]]) {
        swing(sh, _ax, -2.6 * up - 1.2 * down);
        swing(fa, _ax, -0.4 * up);
      }
      swing(b.Spine, _ax, 0.25 * up - 0.45 * down);
      this.root.position.y -= down * 0.25;
    }
    if (!a.hit && a.t >= a.dur * a.hitAt) { a.hit = true; this.strike(a.kind); }
    if (a.t >= a.dur) this.atk = null;
  }

  strike(kind) {
    const g = this.g;
    const fwd = _v.set(Math.sin(this.facing), 0, Math.cos(this.facing));
    if (kind === 'punch') {
      const at = _w.copy(this.pos).addScaledVector(fwd, 2.2);
      fireBurst(g, at, 1, { smoke: false, light: true });
      g.aoe(at, 2.2, GOLEM_HIT, { ...this.base, knock: 4, heavy: true, noCrit: true, dir: fwd.clone() });
      g.shake = Math.min(1, g.shake + 0.12);
      g.sfx('golem_hit');
    } else {
      const at = _w.copy(this.pos).addScaledVector(fwd, 1.6);
      g.vfx.ring(at, HOT, 0.5, 7, 0.45);
      g.vfx.ring(at, FIRE, 0.5, 9, 0.7, 0.2);
      fireBurst(g, at, 2, { smoke: true });
      g.aoe(at, 4.5, GOLEM_HIT, { ...this.base, knock: 6, stun: 0.4, heavy: true, noCrit: true });
      g.shake = Math.min(1.4, g.shake + 0.4);
      g.hitstop(0.04);
      g.sfx('fire_golem');
    }
  }

  effects() {
    const g = this.g, b = this.bones;
    // burning fists, shoulders and a fire crest on the head
    for (const h of [b.LeftHand, b.RightHand]) {
      if (!h) continue;
      h.getWorldPosition(_v);
      if (Math.random() < 0.6) emit(g, 'stream', _v.x, _v.y, _v.z, Math.random() < 0.3 ? HOT : FIRE, 2.2, 0.5, 0.35, 1.4, 0.12);
    }
    if (b.Head) {
      b.Head.getWorldPosition(_v);
      if (Math.random() < 0.5) emit(g, 'stream', _v.x + (Math.random() - 0.5) * 0.5, _v.y + 0.4, _v.z + (Math.random() - 0.5) * 0.5, FIRE, 2, 0.45, 0.4, 2.2, 0.15);
    }
    if (Math.random() < 0.25) {
      const sh = Math.random() < 0.5 ? b.LeftArm : b.RightArm;
      sh?.getWorldPosition(_v);
      emit(g, 'stream', _v.x, _v.y + 0.2, _v.z, FIRE, 2.2, 0.6, 0.4, 1.8, 0.2);
    }
    // embers left in its footsteps while moving
    if (this.moveW > 0.5 && Math.random() < 0.4) emit(g, 'stream', this.pos.x + (Math.random() - 0.5), 0.1, this.pos.z + (Math.random() - 0.5), FIRE, 2.2, 0.5, 0.5, 1.2, 0.1);
    // eyes
    (b.headfront || b.Head)?.getWorldPosition(_v);
    this.eyes.position.copy(_v).addScaledVector(_w.set(Math.sin(this.facing), 0, Math.cos(this.facing)), 0.15);
    this.eyes.material.opacity = 0.75 + Math.sin(this.t * 7) * 0.25;
    // health bar over the head (fill shrinks toward the left, along the camera's right axis)
    const k = Math.max(0, this.hp / this.maxHp);
    const y = this.root.position.y + HEIGHT + 0.6;
    _w.setFromMatrixColumn(g.camera.matrixWorld, 0);
    this.bar.bg.position.set(this.pos.x, y, this.pos.z);
    this.bar.bg.scale.set(1.8, 0.16, 1);
    this.bar.fill.position.set(this.pos.x, y, this.pos.z).addScaledVector(_w, -0.88 * (1 - k));
    this.bar.fill.scale.set(Math.max(0.001, 1.76 * k), 0.11, 1);
    this.bar.fill.material.color.setHex(k > 0.5 ? 0xff9a2a : k > 0.25 ? 0xff5a1a : 0xff2a2a);
  }

  updateEruption(dt) {
    const g = this.g;
    this.boomT -= dt;
    const k = 1 - Math.max(0, this.boomT) / 0.45;
    this.mixer.update(dt * 0.3);
    this.root.position.set(this.pos.x + Math.sin(this.t * 70) * 0.06 * k, -k * 0.6, this.pos.z);
    this.eyes.scale.setScalar(0.9 + k * 4);
    this.bar.bg.visible = this.bar.fill.visible = false;
    for (let i = 0; i < 4; i++) emit(g, 'stream', this.pos.x + (Math.random() - 0.5) * 2, Math.random() * HEIGHT, this.pos.z + (Math.random() - 0.5) * 2, Math.random() < 0.5 ? HOT : FIRE, 3, 0.9, 0.4, 3, 0.3);
    if (this.boomT > 0) return true;
    fireBurst(g, _v.set(this.pos.x, 1.6, this.pos.z), 3);
    pillarFx(g.fx, this.pos, HOT, 3, 20, 0.9);
    g.shake = Math.min(1.8, g.shake + 0.9);
    g.hitstop(0.06);
    g.sfx('fire_ignite');
    return false;
  }

  dispose() {
    const g = this.g;
    this.alive = false;
    g.taunts = (g.taunts || []).filter((x) => x !== this);
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    g.scene.remove(this.root, this.eyes, this.bar.bg, this.bar.fill);
    this.eyes.material.dispose();
    this.bar.bg.material.dispose();
    this.bar.fill.material.dispose();
    this.model.traverse((o) => { if (o.isSkinnedMesh) o.skeleton.dispose(); });
  }
}

/** Cast: a whole squad of MAX_GOLEMS rises in a pentagon around the aim point; an existing squad erupts first. */
export function summonGolem(g, dmg, base, s) {
  for (const a of g.abilities.list) if (a instanceof FireGolem && a.alive) a.erupt();
  const c = g.clampedAim(12).setY(0);
  const face = Math.atan2(c.x - g.player.pos.x, c.z - g.player.pos.z);
  const R = 3.2;
  for (let i = 0; i < MAX_GOLEMS; i++) {
    const a = face + (i / MAX_GOLEMS) * Math.PI * 2;
    const pos = new THREE.Vector3(c.x + Math.sin(a) * R, 0, c.z + Math.cos(a) * R);
    g.abilities.add(new FireGolem(g, dmg, base, s, i, pos, i * 0.14));
  }
  g.vfx.ring(c, FIRE, 0.5, R * 3, 0.9, 0.1);
  g.sfx('fire_ignite');
  g.toast(`🗿 ${MAX_GOLEMS} Fire Golems rise`, 'good');
}
