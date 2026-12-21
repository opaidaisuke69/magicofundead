import * as THREE from 'three';
import { ENEMIES } from '../data';
import { createCharacter, disposeCharacter, isProcedural } from './characters';
import { Knockback } from '../animation/HitReaction';
import { socket } from '../animation/Sockets';
import { updateBoss } from './bosses';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();

export function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function pickEnemyType(level) {
  // Endless roster (campaign dungeon monsters have their own pools: data.js DUNGEONS)
  const pool = Object.entries(ENEMIES).filter(([, d]) => !d.camp && d.minLevel <= level);
  const total = pool.reduce((s, [, d]) => s + d.weight, 0);
  let r = Math.random() * total;
  for (const [id, d] of pool) {
    r -= d.weight;
    if (r <= 0) return id;
  }
  return pool[0][0];
}

export function findSpawnPoint(g, minDist = 15) {
  return g.world.spawnPoint(minDist);
}

export function baseEnemy(g, kind, pos, extra) {
  const ch = createCharacter(kind);
  const proc = isProcedural(kind);
  const e = {
    ch, group: ch.group, pos, proc, kind,
    atkCd: 0.8 + Math.random() * 1.2, summonCd: 5 + Math.random() * 3,
    slowT: 0, slowAmt: 0, stunT: 0, freezeT: 0, burnT: 0, burnDps: 0, burnTick: 0.5, burnEl: 'fire', burnColor: 0xff7a2a, staggerCd: 0,
    kb: new Knockback(), spawnT: 0.8, spawnDur: 0.8, spawnStarted: false, animT: Math.random() * 10,
    alive: true, face: Math.random() * 6.28, moving: false, yOff: 0, loopState: null,
    height: ch.height, seed: Math.random() * 10, strafe: Math.random() < 0.5 ? 1 : -1,
    last: pos.clone(), speedNow: 0,
    ...extra,
  };
  g.scene.add(e.group);
  e.group.position.set(pos.x, proc ? -2.5 : 0, pos.z);
  e.group.rotation.y = e.face;
  g.enemies.push(e);
  return e;
}

/** True while a one-shot action (attack, cast, stagger, spawn) is playing. */
export function busy(e) {
  const b = e.ch.animator.base;
  return !!b && b.def.loop === false && !b.ended;
}

/**
 * Plays an action state. `fireIn` (seconds) time-scales the clip so its first event lands
 * exactly then, and `onFire` runs on that frame (damage, projectiles, summons).
 * Procedural models fall back to their generic 'attack' clip.
 */
export function act(e, state, { fireIn, onFire, ...opts } = {}) {
  const an = e.ch.animator;
  if (!an.has(state)) state = 'attack';
  const def = an.states[state];
  if (!def) return false;
  const evName = def.events?.[0]?.name;
  if (fireIn && evName) opts.syncEvent = [evName, fireIn];
  if (onFire && evName) opts.onEvent = (n) => { if (n === evName) onFire(); };
  return an.play(state, { restart: true, ...opts });
}

/** World position of a bone socket (weapon muzzle / hand), or a fallback in front of the body. */
export function muzzle(e, name, out, fx = 0, fz = 0, y = 1.4) {
  const s = !e.proc && socket(e.ch.model, name);
  if (s) {
    s.getWorldPosition(out);
    out.y = Math.max(0.8, out.y);
    return out;
  }
  return out.set(e.pos.x + fx * 0.6, y, e.pos.z + fz * 0.6);
}

export function spawnEnemy(g, type, pos, opts = {}) {
  const def = ENEMIES[type];
  const info = g.info;
  const L = g.level - 1;
  pos = pos ? pos.clone() : findSpawnPoint(g);
  pos.y = 0;
  const e = baseEnemy(g, def.look || type, pos, {
    type, def, name: def.name, isBoss: false,
    hp: def.hp * info.hpScale, maxHp: def.hp * info.hpScale, dmg: def.dmg * info.dmgScale,
    speed: def.speed * (0.9 + Math.random() * 0.2) * (1 + Math.min(0.25, L * 0.008)),
    radius: def.radius, xp: def.xp * (1 + 0.06 * L), gold: def.gold * (1 + 0.07 * L), ai: def.ai,
    summoned: !!opts.summoned,
  });
  if (opts.instant) { e.spawnT = 0.35; e.spawnDur = 0.35; }
  _v.set(pos.x, 0.2, pos.z);
  g.particles.burst(_v, g.theme.accent, 16, { speed: 2.5, up: 4, size: 0.5, life: 0.9, grav: 2, spread: 1 });
  g.particles.burst(_v, 0x3a2a1a, 10, { speed: 3, up: 3, size: 0.35, life: 0.6, grav: 9, spread: 1 });
  return e;
}

// ── basic AIs ──────────────────────────────────────────
/** Energy colour of an enemy's strikes: its own (projectile) colour, else the dungeon's accent. */
export const strikeColor = (g, e) => e.def?.fxColor ?? e.def?.projColor ?? g.theme.accent;

/** Wind-up VFX for a melee swing landing in `dur` s (only near the player: it is all on screen). */
export function meleeWindup(g, e, dur) {
  if (Math.hypot(g.player.pos.x - e.pos.x, g.player.pos.z - e.pos.z) > 30) return;
  g.combatFx.windup(e, dur, strikeColor(g, e), (out) => muzzle(e, 'handslot.r', out, Math.sin(e.face), Math.cos(e.face), Math.max(0.8, e.height * 0.6)));
}

/** The swing itself: crescent ribbon across `reach` in front of the enemy. */
export function meleeSlash(g, e, reach) {
  if (Math.hypot(g.player.pos.x - e.pos.x, g.player.pos.z - e.pos.z) > 30) return;
  g.combatFx.slash(e, e.face, reach + 1.3, strikeColor(g, e));
}

// Melee damage lands on the attack clip's hit frame (with a reach re-check), not on decision.
function meleeAttack(g, e, dist) {
  const reach = e.radius + g.player.radius + 0.45;
  if (dist < reach && e.atkCd <= 0 && !busy(e)) {
    e.atkCd = 1.2 + Math.random() * 0.3;
    meleeWindup(g, e, 0.42);
    act(e, 'attack', {
      fireIn: 0.42,
      onFire: () => {
        if (!e.alive || g.state === 'dead') return;
        meleeSlash(g, e, reach);
        const d = Math.hypot(g.player.pos.x - e.pos.x, g.player.pos.z - e.pos.z);
        if (d < reach + 0.7) g.hurtPlayer(e.dmg, { from: e.pos, color: strikeColor(g, e) });
      },
    });
  }
  return reach;
}

const RANGED_VS_GOLEM = new Set(['ranged', 'necro', 'bomber']);

/** Taunted: every undead type rushes the sentinel and claws at it. */
function tauntedAI(g, e, dt, dist, nx, nz, spd) {
  const tg = e.tauntBy;
  const reach = e.radius + tg.radius + 0.4;
  e.face = Math.atan2(nx, nz);
  if (busy(e)) return;
  if (dist > reach * 0.9) {
    e.pos.x += nx * e.speed * spd * dt;
    e.pos.z += nz * e.speed * spd * dt;
    e.moving = true;
  } else if (e.atkCd <= 0) {
    e.atkCd = 1.1 + Math.random() * 0.3;
    meleeWindup(g, e, 0.4);
    act(e, 'attack', {
      fireIn: 0.4,
      onFire: () => {
        if (!e.alive || !tg.alive) return;
        meleeSlash(g, e, reach);
        if (Math.hypot(tg.pos.x - e.pos.x, tg.pos.z - e.pos.z) < reach + 0.8) tg.hurt(e.dmg, e);
      },
    });
  }
}

const AI = {
  melee(g, e, dt, dist, nx, nz, spd) {
    const reach = e.radius + g.player.radius + 0.45;
    e.face = Math.atan2(nx, nz);
    if (busy(e)) return;
    if (dist > reach * 0.85) {
      e.pos.x += nx * e.speed * spd * dt;
      e.pos.z += nz * e.speed * spd * dt;
      e.moving = true;
    }
    meleeAttack(g, e, dist);
  },

  ghost(g, e, dt, dist, nx, nz, spd) {
    const w = dist > 3 ? Math.sin(e.animT * 2.5 + e.seed) * 0.8 : 0;
    let mx = nx - nz * w, mz = nz + nx * w;
    const l = Math.hypot(mx, mz) || 1;
    mx /= l; mz /= l;
    if (dist > 1.1 && !busy(e)) {
      e.pos.x += mx * e.speed * spd * dt;
      e.pos.z += mz * e.speed * spd * dt;
      e.moving = true;
    }
    e.yOff = 0.35 + Math.sin(e.animT * 3) * 0.2;
    e.face = Math.atan2(nx, nz);
    meleeAttack(g, e, dist);
  },

  ranged(g, e, dt, dist, nx, nz, spd) {
    const R = e.def.range;
    let mx = 0, mz = 0;
    if (dist > R || e.los === false) { mx = nx; mz = nz; }
    else if (dist < R * 0.55) { mx = -nx; mz = -nz; }
    else { mx = -nz * e.strafe * 0.5; mz = nx * e.strafe * 0.5; if (Math.random() < dt * 0.4) e.strafe *= -1; }
    if ((mx || mz) && !busy(e)) {
      e.pos.x += mx * e.speed * spd * dt;
      e.pos.z += mz * e.speed * spd * dt;
      e.moving = true;
    }
    e.face = Math.atan2(nx, nz);
    if (e.atkCd <= 0 && dist < R + 5 && !busy(e) && e.los !== false) {
      e.atkCd = e.def.fireRate * (0.8 + Math.random() * 0.5);
      const arrow = !!e.def.arrow;
      act(e, 'shoot', {
        fireIn: arrow ? 0.3 : 0.4,
        onFire: () => {
          if (!e.alive || e.freezeT > 0) return;
          // aim at the player's position on the release frame, from the weapon socket
          const from = muzzle(e, 'handslot.r', _v2, nx, nz);
          const aim = e.tauntBy?.alive ? e.tauntBy.pos : g.player.pos;
          const dx = aim.x - from.x, dz = aim.z - from.z;
          const l = Math.hypot(dx, dz) || 1;
          g.spawnEProj({
            from, dir: new THREE.Vector3(dx / l, 0, dz / l),
            speed: e.def.projSpeed, dmg: e.dmg, color: arrow ? 0xd8e8c0 : e.def.projColor ?? 0x9b4dff, kind: arrow ? 'arrow' : 'orb', radius: arrow ? 0.3 : 0.4, slow: e.def.projSlow,
          });
        },
      });
    }
  },

  bomber(g, e, dt, dist, nx, nz, spd) {
    if (e.fuse != null) {
      e.fuse -= dt;
      const k = 1 + (0.9 - e.fuse) * 0.45;
      e.group.scale.setScalar(k);
      if (Math.floor(e.fuse * 14) % 2) e.ch.flash.flash(0xffffff, 0.05);
      if (e.fuse <= 0) {
        g.poisonBlast(e.pos, 3.4, e.dmg, e.def.blast);
        g.killEnemy(e, { exploded: true });
      }
      return;
    }
    if (dist > 1.5) {
      e.pos.x += nx * e.speed * spd * dt;
      e.pos.z += nz * e.speed * spd * dt;
      e.moving = true;
    }
    e.face = Math.atan2(nx, nz);
    if (dist < 2.6) { e.fuse = 0.9; g.sfx('telegraph'); }
  },

  necro(g, e, dt, dist, nx, nz, spd) {
    AI.ranged(g, e, dt, dist, nx, nz, spd);
    e.summonCd -= dt;
    if (e.summonCd <= 0) {
      e.summonCd = 8 + Math.random() * 3;
      if (g.enemies.length < g.info.maxAlive + 8) {
        act(e, 'summon', {
          fireIn: 0.55,
          onFire: () => {
            if (!e.alive) return;
            for (let i = 0; i < 2; i++) {
              const a = Math.random() * Math.PI * 2;
              const at = new THREE.Vector3(e.pos.x + Math.cos(a) * 2, 0, e.pos.z + Math.sin(a) * 2);
              spawnEnemy(g, e.def.summon || 'skeleton', g.world.clamp(at, 0.6), { instant: true, summoned: true });
            }
            g.particles.burst(muzzle(e, 'handslot.r', _v), e.def.projColor ?? 0x5aff7a, 30, { speed: 4, up: 3, size: 0.5, life: 0.8 });
          },
        });
      }
    }
  },
};

const MAX_CORPSES = 24;

/** Death: play the death clip (or topple procedural models), linger, sink, then free. */
export function startDeath(g, e, o = {}) {
  if (o.exploded) { removeEnemy(g, e); return; }
  e.corpseT = 0;
  e.ch.flash.setTint(null);
  e.ch.animator.freezeT = 0;
  e.ch.animator.mixer.timeScale = 1;
  if (!e.proc) {
    e.ch.animator.play('death', { fade: 0.08 });
    e.deathDur = e.ch.animator.clips.duration(e.ch.animator.states.death.clip) || 1;
  } else e.deathDur = 0.6;
  e.toppleDir = Math.random() < 0.5 ? -1 : 1;
  g.corpses.push(e);
  if (g.corpses.length > MAX_CORPSES) {
    const old = g.corpses.find((c) => c.corpseT < 50);
    if (old) old.corpseT = Math.max(old.corpseT, old.deathDur + 1.2);
  }
}

function removeEnemy(g, e) {
  g.scene.remove(e.group);
  disposeCharacter(e.ch);
}

const SINK = 1.0;
export function updateCorpses(g, dt) {
  if (!g.corpses.length) return;
  let any = false;
  for (const c of g.corpses) {
    c.corpseT += dt;
    if (!c.proc) c.ch.animator.update(dt);
    else {
      const k = Math.min(1, c.corpseT / c.deathDur);
      c.ch.body.rotation.z = c.toppleDir * k * k * (Math.PI / 2) * 0.9;
    }
    c.ch.flash.update(dt);
    c.kb.update(dt, c.pos);
    c.yOff += (0 - c.yOff) * Math.min(1, dt * 5);
    const hold = c.deathDur + 1.1;
    const sink = Math.max(0, c.corpseT - hold) / SINK;
    c.group.position.set(c.pos.x, c.yOff - sink * Math.max(1.2, c.height * 0.5), c.pos.z);
    if (sink >= 1) { removeEnemy(g, c); c.removed = true; any = true; }
  }
  if (any) g.corpses = g.corpses.filter((c) => !c.removed);
}

export function disposeAllCorpses(g) {
  for (const c of g.corpses) removeEnemy(g, c);
  g.corpses = [];
}

/** Loop state from movement / AI state; never interrupts a one-shot action. */
function driveAnimation(e) {
  const an = e.ch.animator;
  if (busy(e)) return;
  const want = e.loopState || (e.moving ? 'move' : 'idle');
  an.play(want);
  if (want === 'move' && e.ch.extras.moveRef) {
    an.setSpeed(Math.min(2.4, Math.max(0.6, e.speedNow / e.ch.extras.moveRef)));
  }
}

const _fwd = new THREE.Vector3();
const _st = new THREE.Vector3();
export function updateEnemies(g, dt) {
  const p = g.player;
  const ens = g.enemies;
  const playerDead = g.state === 'dead';

  for (const e of ens) {
    if (!e.alive) continue;
    e.animT += dt;
    if (e.spawnT > 0) {
      if (!e.spawnStarted) {
        e.spawnStarted = true;
        if (!e.proc) e.ch.animator.play('spawn', { duration: e.spawnDur, fade: 0 });
        else e.ch.animator.play('idle', { fade: 0 });
      }
      e.spawnT -= dt;
      const k = 1 - Math.max(0, e.spawnT) / e.spawnDur;
      const y = e.proc ? -(1 - k) * 2.5 : 0;
      e.group.position.set(e.pos.x, y + e.yOff * k, e.pos.z);
      e.group.rotation.y = e.face;
      e.ch.animator.update(dt);
      if (Math.random() < 0.35) g.particles.spawn(e.pos.x + (Math.random() - 0.5), 0.1, e.pos.z + (Math.random() - 0.5), (Math.random() - 0.5) * 2, 3, (Math.random() - 0.5) * 2, 0x4a3a2a, 0.35, 0.5, 9);
      if (e.spawnT <= 0 && !e.proc) e.ch.rig.pop(0.18);
      continue;
    }
    if (g.timeStopT > 0) { e.kb.update(dt, e.pos); continue; } // time stop: frozen in place
    // status effects
    if (e.burnT > 0) {
      e.burnT -= dt;
      e.burnTick -= dt;
      if (Math.random() < dt * 14) g.particles.spawn(e.pos.x + (Math.random() - 0.5) * e.radius, 0.5 + Math.random() * e.height * 0.7, e.pos.z + (Math.random() - 0.5) * e.radius, 0, 2.2, 0, e.burnColor, 0.45, 0.45);
      if (e.burnTick <= 0) {
        e.burnTick = 0.5;
        g.damageEnemy(e, e.burnDps * 0.5, { element: e.burnEl, dot: true });
        if (!e.alive) continue;
      }
      if (e.burnT <= 0) e.burnDps = 0;
    }
    if (e.scorch > 0) {
      // Scorch stacks: embers swarm the body, more stacks = more fire
      e.scorchT -= dt;
      e.scorchTick = (e.scorchTick ?? 0.5) - dt;
      if (Math.random() < dt * (5 + e.scorch * 2.5)) {
        const a = Math.random() * Math.PI * 2;
        g.particles.spawn(e.pos.x + Math.cos(a) * e.radius * 0.8, 0.3 + Math.random() * e.height * 0.8, e.pos.z + Math.sin(a) * e.radius * 0.8, -Math.cos(a) * 0.6, 2.6 + e.scorch * 0.15, -Math.sin(a) * 0.6, e.scorch >= 8 ? 0xffd27a : 0xff6a1a, 0.3 + e.scorch * 0.025, 0.5);
      }
      if (e.scorchTick <= 0) {
        e.scorchTick = 0.5;
        g.damageEnemy(e, e.scorchPow * e.scorch * 0.5, { element: 'fire', dot: true });
        if (!e.alive) continue;
      }
      if (e.scorchT <= 0) e.scorch = 0;
    }
    if (e.shredT > 0) e.shredT -= dt;
    e.stunT -= dt; e.freezeT -= dt; e.slowT -= dt; e.atkCd -= dt; e.staggerCd -= dt;
    const frozen = e.freezeT > 0;
    const stunned = frozen || e.stunT > 0;
    const spd = e.slowT > 0 ? 1 - e.slowAmt : 1;
    // Molten Vanguard golems are targets too: undead in their taunt range turn on the closest one;
    // bosses only when a golem is closer than the mage (and they re-think between attacks)
    let tg = e.tauntBy?.alive ? e.tauntBy : null;
    if (tg && e.isBoss && e.state === 'idle' && Math.random() < dt * 0.5) tg = null;
    if (!tg && g.taunts?.length) {
      let bd = e.isBoss ? Math.hypot(p.pos.x - e.pos.x, p.pos.z - e.pos.z) : Infinity;
      for (const t of g.taunts) {
        if (!t.alive || t.t < 0) continue;
        const d = Math.hypot(t.pos.x - e.pos.x, t.pos.z - e.pos.z);
        if (d < t.tauntR && d < bd) { bd = d; tg = t; }
      }
    }
    e.tauntBy = tg;
    const tp = e.tauntBy ? e.tauntBy.pos : p.pos;
    const dx = tp.x - e.pos.x, dz = tp.z - e.pos.z;
    const dist = Math.hypot(dx, dz) || 0.001;
    let nx = dx / dist, nz = dz / dist;
    // dungeon walls: follow the flow field round corners when the straight line is blocked
    e.los = true;
    if (g.world.steer && !e.tauntBy && !e.flying && g.world.steer(e.pos, tp, _st)) { nx = _st.x; nz = _st.z; e.los = false; }
    e.moving = false;
    if (!stunned && !playerDead) {
      if (e.isBoss) updateBoss(g, e, dt, dist, nx, nz, spd);
      // shooters keep their range and fire at the golem, bombers blow up on it, the rest claw it
      else if (e.tauntBy && !RANGED_VS_GOLEM.has(e.ai)) tauntedAI(g, e, dt, dist, nx, nz, spd);
      else AI[e.ai](g, e, dt, dist, nx, nz, spd);
    } else if (stunned && Math.random() < dt * 4 && !frozen) {
      g.particles.spawn(e.pos.x, e.height + 0.3, e.pos.z, (Math.random() - 0.5) * 2, 0.5, (Math.random() - 0.5) * 2, 0xfff07a, 0.3, 0.4);
    }
    e.kb.update(dt, e.pos);
  }

  // separation between enemies & from player
  const n = ens.length;
  for (let i = 0; i < n; i++) {
    const a = ens[i];
    if (!a.alive || a.spawnT > 0 || a.flying) continue;
    for (let j = i + 1; j < n; j++) {
      const b = ens[j];
      if (!b.alive || b.spawnT > 0 || b.flying) continue;
      const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
      const min = a.radius + b.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < min * min && d2 > 1e-6) {
        const d = Math.sqrt(d2);
        const push = (min - d) / d;
        const wa = a.isBoss ? 0 : b.isBoss ? 1 : 0.5;
        const wb = 1 - wa;
        a.pos.x -= dx * push * wa; a.pos.z -= dz * push * wa;
        b.pos.x += dx * push * wb; b.pos.z += dz * push * wb;
      }
    }
    // keep off the player
    const dx = a.pos.x - p.pos.x, dz = a.pos.z - p.pos.z;
    const min = a.radius + p.radius;
    const d2 = dx * dx + dz * dz;
    if (d2 < min * min && d2 > 1e-6 && g.state !== 'dead') {
      const d = Math.sqrt(d2);
      const push = (min - d) / d;
      if (a.isBoss) { p.pos.x -= dx * push; p.pos.z -= dz * push; }
      else { a.pos.x += dx * push; a.pos.z += dz * push; }
    }
  }

  // transforms & animation
  for (const e of ens) {
    if (!e.alive || e.spawnT > 0) continue;
    g.world.clamp(e.pos, Math.min(e.radius, 1.2));
    // measured ground speed (drives foot sync and lean)
    const vx = (e.pos.x - e.last.x) / Math.max(dt, 1e-4), vz = (e.pos.z - e.last.z) / Math.max(dt, 1e-4);
    e.last.copy(e.pos);
    e.speedNow += (Math.hypot(vx, vz) - e.speedNow) * Math.min(1, dt * 10);
    e.group.position.set(e.pos.x, e.yOff, e.pos.z);
    e.group.rotation.y = lerpAngle(e.group.rotation.y, e.face, Math.min(1, dt * 10));
    const ch = e.ch;
    const stopped = g.timeStopT > 0;
    const frozen = e.freezeT > 0 || stopped;
    if (!frozen) {
      driveAnimation(e);
      ch.animator.update(dt);
    }
    ch.flash.setTint(stopped ? 0x5a4a10 : frozen ? 0x3a8cff : e.burnT > 0 ? 0x6a1a00 : null);
    ch.flash.update(dt);
    const yaw = e.group.rotation.y;
    _fwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    const ref = Math.max(2, e.speed || 2);
    const fwd = e.moving ? (vx * _fwd.x + vz * _fwd.z) / ref : 0;
    ch.rig.update(dt, Math.max(-1, Math.min(1, fwd)) * (e.isBoss ? 0.5 : 1), 0);
  }

  if (ens.some((e) => !e.alive)) g.enemies = ens.filter((e) => e.alive);
}
