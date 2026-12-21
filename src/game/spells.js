import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);
const BARRAGE_SPREAD = 0.6; // half-angle of the fan (radians)
const BARRAGE_LIFE = 1.1;
/** How far from the aim point the first chain-lightning target may stand. */
export const CHAIN_PICK = 3.5;

/** Ground ranges for cursor-placed spells (shared with the aim indicator). */
export const CAST_RANGE = { meteor: 24, strike: 24, zone: 22, vortex: 20, rain: 22, turret: 10, ultimate: 20 };

/**
 * The footprint a skill will cover, for the hold-to-aim indicator:
 *  { lane: [length, width] }        a strip from the caster along the aim
 *  { cone: [radius, halfAngle] }    a fan from the caster
 *  { area: [range, radius] }        a circle at the cursor, clamped to range
 *  { self: radius }                 a circle around the caster
 *  { chain: radius }                a thin line to the cursor and the pick-up circle there
 */
export function aimShape(s) {
  if (s.aim) return s.aim;
  switch (s.type) {
    case 'projectile': return { lane: [Math.min(32, s.speed * (s.life || 1.5)), s.size * 2 + 0.5] };
    case 'barrage': return { cone: [s.speed * BARRAGE_LIFE, BARRAGE_SPREAD + 0.06] };
    case 'beam': return { lane: [s.length, s.width] };
    case 'wave': return { lane: [s.range, s.width] };
    case 'spikes': return { lane: [1.6 + (s.count - 1) * s.spacing + s.radius, s.radius * 2] };
    case 'chain': return { chain: CHAIN_PICK };
    case 'meteor': case 'strike': case 'vortex': case 'rain': return { area: [CAST_RANGE[s.type], s.radius] };
    case 'zone': return s.at === 'player' ? { self: s.radius } : { area: [CAST_RANGE.zone, s.radius] };
    case 'turret': return { area: [CAST_RANGE.turret, 1.3] };
    case 'nova': case 'orbit': case 'storm': case 'judgment': return { self: s.radius };
    case 'ultimate':
      if (s.style === 'cataclysm') return { area: [CAST_RANGE.ultimate, 12] };
      if (s.style === 'singularity') return { area: [CAST_RANGE.ultimate, 11] };
      if (s.style === 'annihilation') return { cone: [30, 1.3] };
      return { self: s.radius };
    default: return { self: 1.8 }; // shield, heal, time stop
  }
}

/**
 * Casts a grimoire spell. `g` is the Engine.
 * `mods` (combo finisher): { dmgMul, sizeMul, finisher } — bigger, harder-hitting, always explodes.
 */
export function castSkill(g, s, rank, mods = null) {
  const p = g.player;
  const rankMul = 1 + 0.2 * (rank - 1);
  const dmg = (s.dmg || 0) * rankMul * p.dmgMult * (mods?.dmgMul ?? 1);
  const dir = g.aimDir.clone();
  const origin = g.castOrigin(dir); // staff-tip socket
  const base = { element: s.element, burn: s.burn, scorch: s.scorch, shred: s.shred, slow: s.slow, stun: s.stun, freeze: s.freeze, knock: s.knock, leech: s.leech, heavy: !!mods?.finisher };
  if (s.custom) {
    // code-driven skills (Fire kit): ultimates skip the generic release flash
    if (!s.ult) g.onCast(s, mods);
    g.customCast(s, dmg, base, rank, mods);
    return;
  }
  if (s.type === 'ultimate') { g.abilities.ultimate(s, dmg); return; }
  g.onCast(s, mods);
  if (s.type === 'union') { s.cast(g, dmg, base); return; }
  // Grimoire Union: the basic attack becomes the union form's own combo
  if (s.basic && g.union?.active && g.union.def.basic) { g.union.def.basic(g, s, dmg, base, mods); return; }

  switch (s.type) {
    case 'projectile': {
      // basic-attack combo: hit 1 = one bolt, hit 2 = twin bolts, hit 3 = finisher (huge bolt + side bolts)
      const fin = !!mods?.finisher;
      // Grimoire Union: basic bolts are bigger, burn and always explode
      const U = g.union?.active;
      const shot = (d, mul = 1, size = 1) => g.spawnProjectile({
        ...base, basic: !!s.basic && mul >= 0.75, heavy: fin && mul === 1, pos: origin.clone(), dir: d, speed: s.speed * (fin ? 1.1 : 1), dmg: dmg * mul, size: s.size * (mods?.sizeMul ?? 1) * size * (U ? 1.45 : 1), burn: U ? Math.max(s.burn || 0, 8) : s.burn,
        knock: fin ? Math.max(s.knock || 0, 6) : s.knock,
        pierce: s.pierce || 0, explode: fin && mul === 1 ? Math.max(s.explode || 0, 2.6) : U ? Math.max(s.explode || 0, 1.6) : s.explode || 0, chain: s.chain || 0, homing: 0, life: s.life || 1.5,
      });
      const step = mods?.step ?? -1;
      if (step === 1 && s.basic) {
        shot(dir.clone().applyAxisAngle(UP, 0.09), 0.75);
        shot(dir.clone().applyAxisAngle(UP, -0.09), 0.75);
      } else if (fin && s.basic) {
        shot(dir);
        for (const a of [-0.32, -0.16, 0.16, 0.32]) shot(dir.clone().applyAxisAngle(UP, a), 0.45, 0.7);
        g.vfx.ring(g.player.pos, g.elementColor(s.element), 0.5, 3.2, 0.35);
      } else shot(dir);
      break;
    }

    case 'barrage': {
      const n = s.count;
      for (let i = 0; i < n; i++) {
        const a = (i / (n - 1) - 0.5) * BARRAGE_SPREAD * 2;
        const d = dir.clone().applyAxisAngle(UP, a);
        g.spawnProjectile({
          ...base, pos: origin.clone(), dir: d, speed: s.speed * (0.85 + Math.random() * 0.3), dmg,
          size: 0.4, explode: s.explode, pierce: s.pierce || 0, homing: 0, life: BARRAGE_LIFE,
        });
      }
      break;
    }

    case 'nova':
      g.nova(p.pos, s.radius, dmg, base);
      break;

    case 'meteor':
      g.addStrike({ ...base, pos: g.clampedAim(CAST_RANGE.meteor), radius: s.radius, delay: s.delay, dmg, kind: 'meteor' });
      break;

    case 'strike':
      g.addStrike({ ...base, pos: g.clampedAim(CAST_RANGE.strike), radius: s.radius, delay: s.delay, dmg, kind: 'thunder' });
      break;

    case 'beam': g.abilities.beam(s, dmg); break;
    case 'orbit': g.abilities.orbit(s, dmg); break;
    case 'wave': g.abilities.wave(s, dmg); break;
    case 'vortex': g.abilities.vortex(s, dmg); break;
    case 'rain': g.abilities.rain(s, dmg); break;
    case 'turret': g.abilities.turret(s, dmg); break;
    case 'timestop': g.abilities.timestop(s); break;

    case 'zone':
      g.addZone({
        ...base, pos: s.at === 'player' ? p.pos.clone() : g.clampedAim(CAST_RANGE.zone), radius: s.radius,
        dps: dmg, duration: s.duration, healPs: (s.healPs || 0) * rankMul,
      });
      break;

    case 'chain':
      g.chainLightning(origin, dmg, s.jumps + Math.floor((rank - 1) / 2), s.range, base);
      break;

    case 'storm':
      p.storm = { time: s.duration, tick: 0, dmg, interval: s.interval, radius: s.radius, ...base };
      break;

    case 'spikes':
      for (let i = 0; i < s.count; i++) {
        const pos = p.pos.clone().addScaledVector(dir, 1.6 + i * s.spacing);
        if (!g.insideArena(pos, 0.5)) break;
        g.addStrike({ ...base, pos, radius: s.radius, delay: 0.04 + i * 0.055, dmg, kind: 'spike', silent: i > 0 });
      }
      break;

    case 'shield':
      p.shield = { time: s.duration * rankMul, max: s.duration * rankMul, reduction: s.reduction };
      g.shieldFx(s.element);
      break;

    case 'heal':
      g.healPlayer(p.maxHp * s.heal * (1 + 0.1 * (rank - 1)), true);
      g.vfx.impact(s.element, p.pos, 1.6, { light: true });
      break;

    case 'judgment': {
      let n = 0;
      for (const e of g.enemies) {
        if (!e.alive || e.spawnT > 0) continue;
        if (e.pos.distanceTo(p.pos) > s.radius) continue;
        g.addStrike({ ...base, target: e, pos: e.pos.clone(), radius: 2, delay: 0.35 + Math.random() * 0.4, dmg, kind: 'judgment', silent: n > 0 });
        n++;
      }
      g.judgmentFx(s.element, s.radius);
      break;
    }
    default:
      break;
  }
}
