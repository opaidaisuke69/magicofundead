import * as THREE from 'three';
import { BOSS_DEFS } from '../data';
import { spawnEnemy, findSpawnPoint, baseEnemy, act, meleeWindup, meleeSlash } from './enemies';

const _v = new THREE.Vector3();
const TAU = Math.PI * 2;

export function spawnBoss(g, id, at = null) {
  const def = BOSS_DEFS[id];
  const pos = at ? at.clone() : findSpawnPoint(g, 16);
  const brain = def.brain || id;
  const L = g.level - 1;
  const hp = def.hp * g.info.bossScale;
  const e = baseEnemy(g, def.look || id, pos, {
    type: id, bossId: id, brain, def, name: def.name, title: def.title, isBoss: true, mini: !!def.mini,
    hp, maxHp: hp, dmg: def.dmg * g.info.dmgScale, speed: def.speed, radius: def.radius,
    xp: def.xp * (1 + 0.05 * L), gold: def.gold * (1 + 0.06 * L),
    state: 'idle', st: 2.2, pattern: 0, phase2: false, flying: brain === 'bone_dragon', orbA: Math.random() * TAU, orbDir: 1,
  });
  e.spawnT = e.spawnDur = 1.6;
  _v.set(pos.x, 0.3, pos.z);
  g.particles.burst(_v, g.theme.accent, 120, { speed: 7, up: 6, size: 0.8, life: 1.4, grav: 2, spread: 3 });
  g.particles.burst(_v, 0x3a2a1a, 60, { speed: 6, up: 6, size: 0.5, life: 1, grav: 9, spread: 3 });
  g.ring(_v, g.theme.accent, 1, 9, 1.0);
  g.shake = 1;
  g.sfx('boss');
  g.cb.onBanner?.({ title: def.name, sub: def.title, kind: def.mini ? 'mini' : 'boss' });
  return e;
}

function moveToward(e, tx, tz, speed, dt) {
  const dx = tx - e.pos.x, dz = tz - e.pos.z;
  const d = Math.hypot(dx, dz);
  if (d < 0.05) return d;
  const s = Math.min(d, speed * dt);
  e.pos.x += (dx / d) * s;
  e.pos.z += (dz / d) * s;
  e.moving = true;
  return d;
}

function shootRing(g, e, n, speed, dmg, color, offset = 0, y = 1.5) {
  for (let i = 0; i < n; i++) {
    const a = offset + (i / n) * TAU;
    g.spawnEProj({ from: _v.set(e.pos.x, y, e.pos.z), dir: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), speed, dmg, color, radius: 0.45 });
  }
}

function shootFan(g, e, from, n, spread, speed, dmg, color) {
  const p = g.player.pos;
  const base = Math.atan2(p.z - from.z, p.x - from.x);
  for (let i = 0; i < n; i++) {
    const a = base + (n > 1 ? (i / (n - 1) - 0.5) * spread * (n - 1) : 0);
    g.spawnEProj({ from, dir: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), speed, dmg, color, radius: 0.45 });
  }
}

function summon(g, e, type, count, r = 3) {
  if (g.enemies.length > 22) return;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU + Math.random();
    const pos = new THREE.Vector3(e.pos.x + Math.cos(a) * r, 0, e.pos.z + Math.sin(a) * r);
    g.world.clamp(pos, 1.2);
    spawnEnemy(g, type, pos, { instant: true, summoned: true });
  }
  g.particles.burst(_v.set(e.pos.x, 1, e.pos.z), g.theme.accent, 50, { speed: 6, up: 3, size: 0.6, life: 1 });
}

function contact(g, e, dist, mult = 0.6) {
  // `dist` is to the boss's current target (may be a golem): measure the player separately
  if (Math.hypot(g.player.pos.x - e.pos.x, g.player.pos.z - e.pos.z) < e.radius + g.player.radius + 0.3 && e.atkCd <= 0) {
    e.atkCd = 1;
    g.hurtPlayer(e.dmg * mult, { from: e.pos });
  }
  // golems in the boss's way get trampled
  if (g.time >= (e.golemHitAt || 0) && g.hurtGolems(e.pos, e.radius + 0.3, e.dmg * mult)) e.golemHitAt = g.time + 1;
}

const BOSS_AI = {
  // ─────────────── MINI BOSS: BONE KNIGHT ───────────────
  bone_knight(g, e, dt, dist, nx, nz, spd) {
    const p = g.player;
    if (e.state === 'idle') {
      e.face = Math.atan2(nx, nz);
      if (dist > 2.8) { e.pos.x += nx * e.speed * spd * dt; e.pos.z += nz * e.speed * spd * dt; e.moving = true; }
      contact(g, e, dist);
      if (e.st <= 0) {
        if (dist < 5.5) {
          e.state = 'slam'; e.st = 0.95;
          // the jump-chop's impact frame lands exactly when the telegraphed hazard triggers
          meleeWindup(g, e, 0.85);
          act(e, 'slam', { fireIn: 0.85, onFire: () => { e.ch.rig.pop(-0.25); meleeSlash(g, e, 4); } });
          g.addHazard({ pos: e.pos.clone(), radius: 4.4, delay: 0.85, dmg: e.dmg * 1.2, effect: 'shock', heavy: true, color: e.def.colors?.shock });
        } else {
          e.state = 'windup'; e.st = 0.85;
          meleeWindup(g, e, 0.85);
          e.dashDir = new THREE.Vector3(nx, 0, nz);
          e.dashLen = Math.min(28, dist + 7);
          g.addHazard({ pos: e.pos.clone(), shape: 'rect', dir: e.dashDir.clone(), len: e.dashLen, width: 3, delay: 0.85, dmg: 0 });
        }
      }
    } else if (e.state === 'windup') {
      e.face = Math.atan2(e.dashDir.x, e.dashDir.z);
      if (e.st <= 0) { e.state = 'charge'; e.st = e.dashLen / 26; e.hitCharge = false; e.hitGolem = false; e.ch.rig.pop(0.2); meleeSlash(g, e, 3); }
    } else if (e.state === 'charge') {
      e.pos.addScaledVector(e.dashDir, 26 * dt);
      e.moving = true;
      if (Math.random() < 0.6) g.particles.burst(_v.set(e.pos.x, 0.3, e.pos.z), 0x6a5a4a, 2, { speed: 2, up: 2, size: 0.7, life: 0.6 });
      if (!e.hitCharge && Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z) < e.radius + p.radius + 0.5) { g.hurtPlayer(e.dmg * 1.4, { from: e.pos, heavy: true }); e.hitCharge = true; }
      if (!e.hitGolem && g.hurtGolems(e.pos, e.radius + 0.5, e.dmg * 1.4)) e.hitGolem = true;
      if (e.st <= 0 || !g.world.inside(e.pos, 1.5)) {
        e.ch.rig.pop(-0.2);
        e.state = 'idle';
        e.st = e.phase2 ? 1.5 : 2.4;
        g.shake += 0.3;
        if (e.phase2) g.addHazard({ pos: e.pos.clone(), radius: 4.2, delay: 0.35, dmg: e.dmg, effect: 'shock', color: e.def.colors?.shock });
      }
    } else if (e.state === 'slam') {
      if (e.st <= 0) { e.state = 'idle'; e.st = e.phase2 ? 1.1 : 1.9; }
    }
  },

  // ─────────────── MINI BOSS: BANSHEE ───────────────
  banshee(g, e, dt, dist, nx, nz, spd) {
    e.yOff = 0.6 + Math.sin(e.animT * 2) * 0.3;
    e.face = Math.atan2(nx, nz);
    if (e.state === 'idle') {
      let mx = 0, mz = 0;
      if (dist > 11) { mx = nx; mz = nz; } else if (dist < 7) { mx = -nx; mz = -nz; }
      mx += -nz * e.orbDir * 0.6; mz += nx * e.orbDir * 0.6;
      e.pos.x += mx * e.speed * spd * dt; e.pos.z += mz * e.speed * spd * dt;
      e.moving = true;
      if (Math.random() < dt * 0.3) e.orbDir *= -1;
      contact(g, e, dist);
      if (e.st <= 0) {
        const pat = e.pattern++ % 3;
        if (pat === 0) { e.state = 'ring'; e.st = 1.3; e.volleys = 3; e.volT = 0; }
        else if (pat === 1) {
          g.particles.burst(_v.set(e.pos.x, 2, e.pos.z), 0xd8fff0, 50, { speed: 5, size: 0.7, life: 0.8 });
          const a = Math.random() * TAU;
          e.pos.set(e.tgt.x + Math.cos(a) * 9, 0, e.tgt.z + Math.sin(a) * 9);
          g.world.clamp(e.pos, 2.5);
          g.particles.burst(_v.set(e.pos.x, 2, e.pos.z), 0xd8fff0, 50, { speed: 5, size: 0.7, life: 0.8 });
          e.state = 'fan'; e.st = 0.45;
          act(e, 'shoot', { fireIn: 0.45 });
        } else {
          e.state = 'wail'; e.st = 1.2;
          act(e, 'wail', { fireIn: 1.0 });
          g.addHazard({ pos: e.pos.clone(), radius: 7, delay: 1.0, dmg: e.dmg * 1.1, slow: 2.5, color: 0x9fe8ff, effect: 'shock' });
        }
      }
    } else if (e.state === 'ring') {
      e.volT -= dt;
      if (e.volT <= 0 && e.volleys > 0) {
        e.volleys--; e.volT = 0.4;
        act(e, 'shoot', { speed: 2.2 });
        shootRing(g, e, e.phase2 ? 18 : 13, 9, e.dmg * 0.7, 0xbff4ff, e.volleys * 0.21, 1.8);
        g.sfx('ice');
      }
      if (e.st <= 0) { e.state = 'idle'; e.st = e.phase2 ? 1.3 : 2.1; }
    } else if (e.state === 'fan') {
      if (e.st <= 0) {
        shootFan(g, e, _v.set(e.pos.x, 1.8, e.pos.z).clone(), e.phase2 ? 7 : 5, 0.16, 13, e.dmg * 0.8, 0xbff4ff);
        e.state = 'idle'; e.st = 1.6;
      }
    } else if (e.state === 'wail') {
      if (e.st <= 0) { e.state = 'idle'; e.st = 1.4; }
    }
  },

  // ─────────────── BOSS: LICH KING ───────────────
  lich_king(g, e, dt, dist, nx, nz, spd) {
    e.yOff = 0.4 + Math.sin(e.animT * 1.5) * 0.25;
    e.face = Math.atan2(nx, nz);
    if (e.state === 'idle') {
      let mx = 0, mz = 0;
      if (dist > 14) { mx = nx; mz = nz; } else if (dist < 9) { mx = -nx; mz = -nz; }
      mx += -nz * e.orbDir * 0.4; mz += nx * e.orbDir * 0.4;
      e.pos.x += mx * e.speed * spd * dt; e.pos.z += mz * e.speed * spd * dt;
      e.moving = mx !== 0 || mz !== 0;
      if (Math.random() < dt * 0.25) e.orbDir *= -1;
      contact(g, e, dist);
      if (e.st <= 0) {
        const pats = ['spiral', 'fan', 'graves', 'summon'];
        const pat = pats[e.pattern++ % pats.length];
        e.state = pat;
        if (pat === 'spiral') { e.st = e.phase2 ? 3.2 : 2.6; e.shotT = 0; e.spinA = Math.random() * TAU; }
        if (pat === 'fan') { e.st = 1.5; e.volleys = 3; e.volT = 0.1; }
        if (pat === 'graves') {
          e.st = 1.4;
          act(e, 'raise', { fireIn: 1.1 });
          const n = e.phase2 ? 9 : 6;
          for (let i = 0; i < n; i++) {
            const a = Math.random() * TAU, r = i === 0 ? 0 : 2.5 + Math.random() * 5.5;
            const pos = new THREE.Vector3(e.tgt.x + Math.cos(a) * r, 0, e.tgt.z + Math.sin(a) * r);
            g.addHazard({ pos, radius: 2.6, delay: 1.1 + i * 0.07, dmg: e.dmg * 1.2, color: e.def.colors?.graves ?? 0x9b4dff, effect: e.def.colors?.graves ? 'fire' : 'dark' });
          }
        }
        if (pat === 'summon') {
          e.st = 1.2;
          act(e, 'summon', {
            fireIn: 0.6,
            onFire: () => {
              if (!e.alive) return;
              summon(g, e, e.def.minions?.[0] ?? 'skeleton', e.phase2 ? 3 : 4);
              if (e.phase2) summon(g, e, e.def.minions?.[1] ?? 'ghoul', 1);
            },
          });
        }
      }
    } else if (e.state === 'spiral') {
      e.shotT -= dt;
      if (e.shotT <= 0) {
        e.shotT = 0.1;
        const arms = e.phase2 ? 4 : 3;
        for (let k = 0; k < arms; k++) {
          const a = e.spinA + (k / arms) * TAU;
          g.spawnEProj({ from: _v.set(e.pos.x, 2.2, e.pos.z), dir: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), speed: 10, dmg: e.dmg * 0.6, color: e.def.colors?.spiral ?? 0x8a5cff, radius: 0.45 });
        }
        e.spinA += 0.27;
      }
      if (e.st <= 0) { e.state = 'idle'; e.st = e.phase2 ? 1.0 : 1.7; }
    } else if (e.state === 'fan') {
      e.volT -= dt;
      if (e.volT <= 0 && e.volleys > 0) {
        e.volleys--; e.volT = 0.42;
        act(e, 'shoot', { speed: 2 });
        shootFan(g, e, _v.set(e.pos.x, 2.2, e.pos.z).clone(), e.phase2 ? 9 : 7, 0.13, 15, e.dmg * 0.7, e.def.colors?.fan ?? 0x5ad8ff);
        g.sfx('ice');
      }
      if (e.st <= 0) { e.state = 'idle'; e.st = e.phase2 ? 1.0 : 1.6; }
    } else if (e.st <= 0) {
      e.state = 'idle'; e.st = e.phase2 ? 1.0 : 1.6;
    }
  },

  // ─────────────── BOSS: ABOMINATION ───────────────
  abomination(g, e, dt, dist, nx, nz, spd) {
    if (e.state === 'idle') {
      e.face = Math.atan2(nx, nz);
      if (dist > 3) { e.pos.x += nx * e.speed * spd * dt; e.pos.z += nz * e.speed * spd * dt; e.moving = true; }
      contact(g, e, dist, 0.7);
      if (e.phase2) {
        e.summonCd -= dt;
        if (e.summonCd <= 0) { e.summonCd = 14; summon(g, e, e.def.minions?.[0] ?? 'bloat', 2, 4); }
      }
      if (e.st <= 0) {
        if (dist < 6.5) {
          e.state = 'slam'; e.st = 1.0;
          meleeWindup(g, e, 0.95);
          act(e, 'attack', { fireIn: 0.95, onFire: () => { e.ch.rig.pop(-0.3); meleeSlash(g, e, 4.5); } });
          g.addHazard({
            pos: e.pos.clone(), radius: 5.8, delay: 0.95, dmg: e.dmg * 1.2, effect: 'shock', color: e.def.colors?.slam ?? 0xff5a3a, heavy: true,
            onTrigger: () => shootRing(g, e, e.phase2 ? 20 : 14, 8, e.dmg * 0.5, e.def.colors?.ring ?? 0xb0ff6a, Math.random(), 0.8),
          });
        } else if (e.pattern++ % 2 === 0) {
          e.state = 'leap'; e.st = 1.25; e.leapT = 0; e.leapFrom = e.pos.clone(); e.leapTo = e.tgt.clone();
          e.ch.rig.pop(0.3);
          g.addHazard({
            pos: e.leapTo.clone(), radius: 4.8, delay: 1.25, dmg: e.dmg * 1.4, effect: 'shock', color: e.def.colors?.slam ?? 0xff5a3a, heavy: true,
            onTrigger: () => { if (e.phase2) shootRing(g, e, 12, 9, e.dmg * 0.5, e.def.colors?.ring ?? 0xb0ff6a, 0, 0.8); },
          });
        } else {
          e.state = 'bile'; e.st = 1.2;
          act(e, 'attack', { duration: 0.8 });
          const n = e.phase2 ? 6 : 4;
          for (let i = 0; i < n; i++) {
            const a = Math.random() * TAU, r = i === 0 ? 0 : 3 + Math.random() * 5;
            const pos = new THREE.Vector3(e.tgt.x + Math.cos(a) * r, 0, e.tgt.z + Math.sin(a) * r);
            g.addHazard({ pos, radius: 3, delay: 1.0 + i * 0.1, dmg: e.dmg * 0.8, color: e.def.colors?.bile ?? 0x7aff3a, effect: 'poison', linger: 4, lingerDps: e.dmg * 0.5, lob: e.pos.clone() });
          }
        }
      }
    } else if (e.state === 'leap') {
      e.leapT += dt;
      const k = Math.min(1, e.leapT / 1.25);
      e.pos.lerpVectors(e.leapFrom, e.leapTo, k);
      e.yOff = Math.sin(k * Math.PI) * 7;
      if (k >= 1) { e.yOff = 0; e.state = 'idle'; e.st = e.phase2 ? 1.2 : 2.0; e.ch.rig.pop(-0.35); }
    } else if (e.st <= 0) {
      e.state = 'idle'; e.st = e.phase2 ? 1.1 : 1.8;
    }
  },

  // ─────────────── BOSS: DRACOLICH ───────────────
  bone_dragon(g, e, dt, dist, nx, nz, spd) {
    const p = g.player;
    if (e.state === 'idle') {
      e.orbA += dt * 0.45 * e.orbDir;
      const tx = e.tgt.x + Math.cos(e.orbA) * 13, tz = e.tgt.z + Math.sin(e.orbA) * 13;
      moveToward(e, tx, tz, e.speed * spd, dt);
      e.yOff += ((3.2 + Math.sin(e.animT * 2) * 0.3) - e.yOff) * Math.min(1, dt * 3);
      e.face = Math.atan2(nx, nz);
      if (Math.random() < dt * 0.15) e.orbDir *= -1;
      if (e.st <= 0) {
        const pats = e.phase2 ? ['breath', 'dive', 'rain', 'summon'] : ['breath', 'dive', 'rain'];
        const pat = pats[e.pattern++ % pats.length];
        e.state = pat;
        if (pat === 'breath') { e.st = 2.0; e.shotT = 0.25; }
        if (pat === 'dive') {
          e.st = 0.9;
          e.dashDir = new THREE.Vector3(nx, 0, nz);
          e.dashLen = Math.min(32, dist + 10);
          g.addHazard({ pos: e.pos.clone(), shape: 'rect', dir: e.dashDir.clone(), len: e.dashLen, width: 3.6, delay: 0.9, dmg: 0 });
        }
        if (pat === 'rain') {
          e.st = 1.6;
          act(e, 'attack', { duration: 1.2 });
          const n = e.phase2 ? 12 : 8;
          for (let i = 0; i < n; i++) {
            const a = Math.random() * TAU, r = i === 0 ? 0 : 2 + Math.random() * 8;
            const pos = new THREE.Vector3(e.tgt.x + Math.cos(a) * r, 0, e.tgt.z + Math.sin(a) * r);
            g.addHazard({ pos, radius: 2.4, delay: 1.2 + i * 0.12, dmg: e.dmg, color: 0xff6a2a, effect: 'fire', meteor: true });
          }
        }
        if (pat === 'summon') { e.st = 1.0; summon(g, e, e.def.minions?.[0] ?? 'ghost', 4, 4); }
      }
    } else if (e.state === 'breath') {
      e.face = Math.atan2(nx, nz);
      e.shotT -= dt;
      if (e.shotT <= 0) {
        e.shotT = 0.06;
        const base = Math.atan2(nz, nx) + (Math.random() - 0.5) * 0.6;
        const head = _v.set(e.pos.x + nx * 4, 2.5, e.pos.z + nz * 4);
        g.spawnEProj({ from: head, dir: new THREE.Vector3(Math.cos(base), 0, Math.sin(base)), speed: 15, dmg: e.dmg * 0.4, color: 0xff7a2a, radius: 0.5, life: 2 });
        g.sfx('fire');
      }
      if (e.st <= 0) { e.state = 'idle'; e.st = e.phase2 ? 1.0 : 1.8; }
    } else if (e.state === 'dive') {
      e.face = Math.atan2(e.dashDir.x, e.dashDir.z);
      if (e.st <= 0) { e.state = 'swoop'; e.st = e.dashLen / 30; e.hitCharge = false; e.hitGolem = false; }
    } else if (e.state === 'swoop') {
      e.pos.addScaledVector(e.dashDir, 30 * dt);
      e.yOff += (0.8 - e.yOff) * Math.min(1, dt * 8);
      if (!e.hitCharge && Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z) < e.radius + p.radius + 0.6) { g.hurtPlayer(e.dmg * 1.3, { from: e.pos, heavy: true }); e.hitCharge = true; }
      if (!e.hitGolem && g.hurtGolems(e.pos, e.radius + 0.6, e.dmg * 1.3)) e.hitGolem = true;
      if (e.st <= 0 || !g.world.inside(e.pos, 1)) { e.state = 'idle'; e.st = e.phase2 ? 1.0 : 1.8; }
    } else if (e.st <= 0) {
      e.state = 'idle'; e.st = 1.5;
    }
  },
};

// AI state -> looping animation state (one-shots are triggered with act()).
const LOOP_ANIM = {
  bone_knight: { windup: 'windup', charge: 'charge' },
  lich_king: { spiral: 'channel' },
  abomination: { leap: 'attackLoop' },
  bone_dragon: { breath: 'attackLoop', swoop: 'attackLoop' },
};

export function updateBoss(g, e, dt, dist, nx, nz, spd) {
  e.st -= dt;
  // aim point for slams, leaps, meteors, teleports: a Molten Vanguard golem if it drew the boss, else the mage
  e.tgt = e.tauntBy?.alive ? e.tauntBy.pos : g.player.pos;
  BOSS_AI[e.brain](g, e, dt, dist, nx, nz, spd);
  const loop = LOOP_ANIM[e.brain]?.[e.state] ?? null;
  e.loopState = loop && e.ch.animator.has(loop) ? loop : null;
  if (!e.phase2 && e.hp < e.maxHp * 0.5) {
    e.phase2 = true;
    e.summonCd = 2;
    g.toast(`${e.name} is enraged!`, 'boss');
    g.particles.burst(_v.set(e.pos.x, 2, e.pos.z), 0xff2a2a, 80, { speed: 8, size: 0.7, life: 1 });
    g.ring(e.pos, 0xff2a2a, 1, 8, 0.8);
    g.shake = 0.8;
    g.sfx('boss');
    if (e.brain === 'bone_knight') summon(g, e, e.def.minions?.[0] ?? 'skeleton', 3);
    if (e.brain === 'banshee') summon(g, e, e.def.minions?.[0] ?? 'ghost', 3);
  }
}
