import * as THREE from 'three';
import { Assets } from '../assets/AssetLoader';
import { Animator } from '../animation/Animator';
import { ProceduralRig } from '../animation/Procedural';
import { HitFlash } from '../animation/HitReaction';
import { attach, hideNodes, socket } from '../animation/Sockets';
import { proceduralClips, nameNodes } from '../animation/ProceduralBake';
import { makeGlow, G } from './fx';
import { makeProceduralModel, makeHammer } from './models';
import { ghostMaterial } from '../shaders/EnergyMaterials';
import { GrimoireBook } from './GrimoireBook';
import { applyHeroLook } from './HeroLook';

// ── shared state sets for the KayKit rig ───────────────────────────────
function humanoid({
  idle = 'Idle', move = 'Walking_A', attack = '1H_Melee_Attack_Chop', attackAt = 0.42,
  hit = 'Hit_B', death = 'Death_C_Skeletons', spawn = 'Skeletons_Awaken_Standing', extra = {},
} = {}) {
  return {
    idle: { clip: idle, fade: 0.25 },
    move: { clip: move, fade: 0.2 },
    attack: { clip: attack, loop: false, fade: 0.08, endAt: 0.85, events: [{ at: attackAt, name: 'hit' }], next: 'idle' },
    hit: { clip: hit, loop: false, fade: 0.05, speed: 1.5, endAt: 0.8, next: 'idle', fullBody: true },
    death: { clip: death, loop: false, fade: 0.08, fullBody: true },
    spawn: { clip: spawn, loop: false, fade: 0, next: 'idle' },
    ...extra,
  };
}

const cast = (clip, at, o = {}) => ({ clip, loop: false, fade: 0.1, endAt: 0.8, events: [{ at, name: 'release' }], next: 'idle', ...o });

/**
 * Rigged looks. moveRef = world units/sec the move clip covers at speed 1 (for foot sync).
 */
const RIGGED = {
  player: {
    model: 'mage', height: 2.5, hide: ['Spellbook_open', 'Spellbook', '1H_Wand', '2H_Staff'], moveRef: 5.2,
    states: {
      locomotion: { clips: ['Idle', 'Running_A', 'Walking_Backwards', 'Running_Strafe_Left', 'Running_Strafe_Right'], fade: 0.15 },
      dodgeF: { clip: 'Dodge_Forward', loop: false, fade: 0.05, next: 'locomotion', fullBody: true },
      dodgeB: { clip: 'Dodge_Backward', loop: false, fade: 0.05, next: 'locomotion', fullBody: true },
      dodgeL: { clip: 'Dodge_Left', loop: false, fade: 0.05, next: 'locomotion', fullBody: true },
      dodgeR: { clip: 'Dodge_Right', loop: false, fade: 0.05, next: 'locomotion', fullBody: true },
      stagger: { clip: 'Hit_B', loop: false, fade: 0.05, speed: 1.3, endAt: 0.85, next: 'locomotion', fullBody: true },
      death: { clip: 'Death_A', loop: false, fade: 0.08, fullBody: true },
      victory: { clip: 'Cheer', fade: 0.3, fullBody: true },
      // upper-body layer (plays over running legs)
      combo1: { layer: 'upper', clip: 'Spellcast_Shoot', loop: false, fade: 0.05, endAt: 0.72, events: [{ at: 0.3, name: 'release', flush: true }] },
      // basic attack: palm push -> palm strike -> raised-hand finisher (left hand keeps the book)
      combo2: { layer: 'upper', clip: 'Unarmed_Melee_Attack_Punch_A', loop: false, fade: 0.05, endAt: 0.62, events: [{ at: 0.34, name: 'release', flush: true }] },
      combo3: { layer: 'upper', clip: 'Spellcast_Raise', loop: false, fade: 0.05, endAt: 0.68, events: [{ at: 0.4, name: 'release', flush: true }] },
      castShoot: { layer: 'upper', clip: 'Spellcast_Shoot', loop: false, fade: 0.06, endAt: 0.75, events: [{ at: 0.32, name: 'release', flush: true }] },
      castRaise: { layer: 'upper', clip: 'Spellcast_Raise', loop: false, fade: 0.08, endAt: 0.7, events: [{ at: 0.42, name: 'release', flush: true }] },
      castLong: { layer: 'upper', clip: 'Spellcast_Long', loop: false, fade: 0.08, endAt: 0.55, events: [{ at: 0.36, name: 'release', flush: true }] },
      flinch: { layer: 'upper', clip: 'Hit_A', loop: false, fade: 0.04, speed: 1.4, endAt: 0.8 },
      channel: { layer: 'upper', clip: 'Spellcasting', fade: 0.12 },
      // Fire Union: flame-fist combo (punch, cross, whirling finisher) + transformation / leap
      ucombo1: { layer: 'upper', clip: 'Unarmed_Melee_Attack_Punch_A', loop: false, fade: 0.04, endAt: 0.62, events: [{ at: 0.32, name: 'release', flush: true }] },
      ucombo2: { layer: 'upper', clip: 'Unarmed_Melee_Attack_Punch_B', loop: false, fade: 0.04, endAt: 0.62, events: [{ at: 0.34, name: 'release', flush: true }] },
      ucombo3: { layer: 'upper', clip: '2H_Melee_Attack_Spin', loop: false, fade: 0.05, endAt: 0.72, events: [{ at: 0.42, name: 'release', flush: true }] },
      transform: { clip: 'Spellcasting', fade: 0.25, fullBody: true },
      // Water Union (Tidal Valkyrie): sword-and-shield melee
      vcombo1: { layer: 'upper', clip: '1H_Melee_Attack_Slice_Diagonal', loop: false, fade: 0.04, endAt: 0.7, events: [{ at: 0.36, name: 'release', flush: true }] },
      vcombo2: { layer: 'upper', clip: '1H_Melee_Attack_Slice_Horizontal', loop: false, fade: 0.04, endAt: 0.7, events: [{ at: 0.36, name: 'release', flush: true }] },
      vcombo3: { layer: 'upper', clip: '2H_Melee_Attack_Chop', loop: false, fade: 0.05, endAt: 0.75, events: [{ at: 0.45, name: 'release', flush: true }] },
      vslash: { layer: 'upper', clip: '2H_Melee_Attack_Slice', loop: false, fade: 0.05, endAt: 0.8 },
      vstab: { layer: 'upper', clip: '1H_Melee_Attack_Stab', loop: false, fade: 0.04, endAt: 0.8 },
      vthrust: { layer: 'upper', clip: '2H_Melee_Attack_Stab', loop: false, fade: 0.05, endAt: 0.8 },
      vspin: { clip: '2H_Melee_Attack_Spinning', fade: 0.08, fullBody: true },
      vspin1: { layer: 'upper', clip: '2H_Melee_Attack_Spin', loop: false, fade: 0.04, endAt: 0.8 },
      vjump: { clip: '1H_Melee_Attack_Jump_Chop', loop: false, fade: 0.06, fullBody: true, next: 'locomotion' },
      vchop: { clip: '2H_Melee_Attack_Chop', loop: false, fade: 0.06, fullBody: true, next: 'locomotion' },
      vleap: { clip: 'Jump_Full_Long', loop: false, fade: 0.06, fullBody: true, next: 'locomotion' },
      vblock: { layer: 'upper', clip: 'Block', loop: false, fade: 0.06, endAt: 0.9 },
      vraise: { clip: 'Cheer', loop: false, fade: 0.1, fullBody: true, next: 'locomotion' },
      leap: { clip: 'Jump_Full_Short', loop: false, fade: 0.08, fullBody: true, next: 'locomotion' },
    },
  },
  zombie: {
    model: 'skeleton_minion', height: 2.15, tint: 0x9cd07a, moveRef: 1.5,
    states: humanoid({ move: 'Walking_D_Skeletons', attack: 'Unarmed_Melee_Attack_Punch_A', attackAt: 0.3, death: 'Death_A' }),
  },
  skeleton: {
    model: 'skeleton_minion', height: 2.2, weapons: { 'handslot.r': 'blade' }, moveRef: 4.6,
    states: humanoid({ move: 'Running_C', attack: '1H_Melee_Attack_Chop', attackAt: 0.42 }),
  },
  archer: {
    model: 'skeleton_rogue', height: 2.2, weapons: { 'handslot.r': 'crossbow' }, moveRef: 1.6,
    states: humanoid({ idle: '2H_Ranged_Aiming', extra: { shoot: cast('2H_Ranged_Shoot', 0.12, { endAt: 0.7 }) } }),
  },
  ghost: {
    model: 'skeleton_mage', height: 2.1, ghost: { color: 0x9fe8ff, emissive: 0x2a8ab0, opacity: 0.5 }, moveRef: 3,
    states: humanoid({ idle: 'Spellcasting', move: 'Spellcasting', attack: '1H_Melee_Attack_Slice_Diagonal', attackAt: 0.4, death: 'Death_A' }),
  },
  ghoul: {
    model: 'skeleton_warrior', height: 2.9, tint: 0xb8a0e0, hide: ['Skeleton_Warrior_Helmet'], moveRef: 1.6,
    states: humanoid({ move: 'Walking_D_Skeletons', attack: '2H_Melee_Attack_Chop', attackAt: 0.45, death: 'Death_B' }),
  },
  necromancer: {
    model: 'skeleton_mage', height: 2.4, tint: 0xa8ffb8, weapons: { 'handslot.r': 'staff' }, staffGlow: 0x5aff7a, moveRef: 1.6,
    states: humanoid({
      extra: {
        shoot: cast('Spellcast_Shoot', 0.35),
        summon: { clip: 'Spellcast_Summon', loop: false, speed: 2.4, fade: 0.1, endAt: 0.7, events: [{ at: 0.45, name: 'summon' }], next: 'idle' },
      },
    }),
  },
  // ── bosses ──
  bone_knight: {
    model: 'skeleton_warrior', height: 4.4, weapons: { 'handslot.r': 'blade', 'handslot.l': 'shield' }, moveRef: 1.6,
    states: humanoid({
      idle: 'Idle_Combat', spawn: 'Spawn_Ground_Skeletons',
      extra: {
        windup: { clip: 'Block', fade: 0.1 },
        charge: { clip: 'Running_A', speed: 1.7, fade: 0.08 },
        slam: { clip: '1H_Melee_Attack_Jump_Chop', loop: false, fade: 0.08, events: [{ at: 0.58, name: 'impact' }], next: 'idle' },
        taunt: { clip: 'Taunt', loop: false, fade: 0.1, next: 'idle' },
      },
    }),
  },
  banshee: {
    model: 'skeleton_mage', height: 4.6, ghost: { color: 0xd8fff0, emissive: 0x3a9a8a, opacity: 0.55 }, hide: ['Skeleton_Mage_Hat'], moveRef: 3,
    states: humanoid({
      idle: 'Spellcasting', move: 'Spellcasting', death: 'Death_A', spawn: 'Skeletons_Awaken_Standing',
      extra: { shoot: cast('Spellcast_Shoot', 0.35), wail: cast('Spellcast_Raise', 0.45, { speed: 1.6 }) },
    }),
  },
  lich_king: {
    model: 'skeleton_mage', height: 5.0, tint: 0xd0b8ff, weapons: { 'handslot.r': 'staff' }, staffGlow: 0x5ad8ff, crown: true, hide: ['Skeleton_Mage_Hat'], moveRef: 1.6,
    states: humanoid({
      idle: 'Idle_Combat', death: 'Death_C_Skeletons', spawn: 'Spawn_Ground_Skeletons',
      extra: {
        channel: { clip: 'Spellcasting', fade: 0.15 },
        shoot: cast('Spellcast_Shoot', 0.35),
        raise: cast('Spellcast_Raise', 0.45, { speed: 1.5 }),
        summon: { clip: 'Spellcast_Summon', loop: false, speed: 3, fade: 0.1, endAt: 0.7, events: [{ at: 0.45, name: 'summon' }], next: 'idle' },
      },
    }),
  },
};

// ── campaign dungeon looks (KayKit Adventurers / Skeletons rigs, tinted) ──
const ROGUE_GEAR = ['Knife_Offhand', '1H_Crossbow', '2H_Crossbow', 'Knife', 'Throwable'];
const BARB_GEAR = ['1H_Axe_Offhand', 'Barbarian_Round_Shield', '1H_Axe', '2H_Axe', 'Mug'];
const KNIGHT_GEAR = ['1H_Sword_Offhand', 'Badge_Shield', 'Rectangle_Shield', 'Round_Shield', 'Spike_Shield', '1H_Sword', '2H_Sword'];
const keep = (all, ...k) => all.filter((n) => !k.includes(n));
// boss state set for the bone_knight brain (windup / charge / slam / taunt)
const knightBrain = (o = {}) => humanoid({
  idle: 'Idle_Combat', spawn: 'Jump_Land', ...o,
  extra: {
    windup: { clip: 'Block', fade: 0.1 },
    charge: { clip: 'Running_A', speed: 1.7, fade: 0.08 },
    slam: { clip: '1H_Melee_Attack_Jump_Chop', loop: false, fade: 0.08, events: [{ at: 0.58, name: 'impact' }], next: 'idle' },
    taunt: { clip: 'Taunt', loop: false, fade: 0.1, next: 'idle' },
    ...o.extra,
  },
});
Object.assign(RIGGED, {
  goblin_scout: {
    model: 'rogue', height: 1.75, tint: 0x8adf6a, hide: keep(ROGUE_GEAR, 'Knife'), moveRef: 4.6,
    states: humanoid({ move: 'Running_A', attack: '1H_Melee_Attack_Stab', attackAt: 0.4, death: 'Death_A', spawn: 'Jump_Land' }),
  },
  goblin_archer: {
    model: 'rogue', height: 1.8, tint: 0x9ae07a, hide: keep(ROGUE_GEAR, '1H_Crossbow'), moveRef: 4.6,
    states: humanoid({ move: 'Running_A', death: 'Death_A', spawn: 'Jump_Land', extra: { shoot: cast('1H_Ranged_Shoot', 0.25, { endAt: 0.75 }) } }),
  },
  goblin_warrior: {
    model: 'barbarian', height: 2.4, tint: 0x9adf7a, hide: keep(BARB_GEAR, '1H_Axe'), moveRef: 4.6,
    states: humanoid({ move: 'Running_A', attack: '1H_Melee_Attack_Chop', attackAt: 0.42, death: 'Death_B', spawn: 'Jump_Land' }),
  },
  goblin_shaman: {
    model: 'mage', height: 2.0, tint: 0x9aef8a, hide: ['Spellbook_open', 'Spellbook', '1H_Wand'], moveRef: 1.6,
    states: humanoid({
      death: 'Death_A', spawn: 'Jump_Land',
      extra: {
        shoot: cast('Spellcast_Shoot', 0.35),
        summon: { clip: 'Spellcast_Summon', loop: false, speed: 2.4, fade: 0.1, endAt: 0.7, events: [{ at: 0.45, name: 'summon' }], next: 'idle' },
      },
    }),
  },
  goblin_chief: { model: 'barbarian', height: 3.9, tint: 0x7acf5a, hide: keep(BARB_GEAR, '1H_Axe', 'Barbarian_Round_Shield'), moveRef: 1.6, states: knightBrain() },
  enraged_goblin: {
    model: 'barbarian', height: 5.4, tint: 0xd8805a, hide: keep(BARB_GEAR, '2H_Axe'), moveRef: 1.6,
    states: humanoid({ idle: 'Idle_Combat', move: 'Running_A', attack: '2H_Melee_Attack_Chop', attackAt: 0.5, death: 'Death_B', spawn: 'Jump_Land', extra: { attackLoop: { clip: '2H_Melee_Attack_Spinning', fade: 0.1 } } }),
  },
  fire_imp: {
    model: 'skeleton_minion', height: 1.6, ghost: { color: 0xffa05a, emissive: 0xff3a00, opacity: 0.8 }, moveRef: 3,
    states: humanoid({ idle: 'Spellcasting', move: 'Running_C', attack: 'Unarmed_Melee_Attack_Punch_A', attackAt: 0.3, death: 'Death_A' }),
  },
  frost_goblin: {
    model: 'rogue', height: 1.85, tint: 0x9ad8ff, hide: keep(ROGUE_GEAR, 'Knife', 'Knife_Offhand'), moveRef: 4.6,
    states: humanoid({ move: 'Running_A', attack: '1H_Melee_Attack_Slice_Diagonal', attackAt: 0.4, death: 'Death_A', spawn: 'Jump_Land' }),
  },
  ice_wraith: {
    model: 'skeleton_mage', height: 2.3, ghost: { color: 0xcff4ff, emissive: 0x3a8aff, opacity: 0.55 }, hide: ['Skeleton_Mage_Hat'], moveRef: 3,
    states: humanoid({ idle: 'Spellcasting', move: 'Spellcasting', death: 'Death_A', extra: { shoot: cast('Spellcast_Shoot', 0.35) } }),
  },
  frost_giant: { model: 'barbarian', height: 4.8, tint: 0xb8dcff, hide: keep(BARB_GEAR, '1H_Axe', 'Barbarian_Round_Shield'), moveRef: 1.6, states: knightBrain() },
  death_knight: {
    model: 'knight', height: 2.6, tint: 0x6a5a7a, hide: keep(KNIGHT_GEAR, '1H_Sword', 'Spike_Shield'), moveRef: 4.6,
    states: humanoid({ move: 'Walking_A', attack: '1H_Melee_Attack_Slice_Diagonal', attackAt: 0.42, death: 'Death_B', spawn: 'Spawn_Ground_Skeletons' }),
  },
  hammer_knight: {
    model: 'skeleton_warrior', height: 4.4, tint: 0x9a9ab8, hammer: true, moveRef: 1.6,
    states: knightBrain({ spawn: 'Spawn_Ground_Skeletons', attack: '2H_Melee_Attack_Chop', attackAt: 0.5 }),
  },
});

// Girl player: KayKit's Rogue body (same rig and clips as the mage), her weapons hidden.
RIGGED.player_girl = {
  ...RIGGED.player,
  model: 'rogue',
  hide: ['Knife_Offhand', '1H_Crossbow', '2H_Crossbow', 'Knife', 'Throwable'],
};

// Procedural (code-built) models, animated by baked clips.
const PROCEDURAL = {
  // loop lengths chosen so the sine-based motions complete whole cycles (seamless loops)
  bloat: { make: () => makeProceduralModel('bloat'), loops: { idle: Math.PI * 1.5, walk: Math.PI }, attack: 0.6 },
  abomination: { make: () => makeProceduralModel('abomination'), loops: { idle: (Math.PI * 2) / 1.1, walk: Math.PI * 2 }, attack: 0.9 },
  bone_dragon: { make: () => makeProceduralModel('bone_dragon'), loops: { idle: Math.PI * 4, walk: Math.PI * 4 }, attack: 0.8 },
};
// campaign monsters (game/models.js); loop lengths complete whole sine cycles
for (const k of ['slime_green', 'slime_blue', 'slime_red', 'slime_poison', 'slime_giant', 'slime_king']) {
  PROCEDURAL[k] = { make: () => makeProceduralModel(k), loops: { idle: (Math.PI * 2) / 3, walk: Math.PI / 5 * 2 }, attack: 0.5 };
}
for (const k of ['flame_hound', 'ice_wolf']) PROCEDURAL[k] = { make: () => makeProceduralModel(k), loops: { idle: Math.PI * 4 / 3, walk: (Math.PI * 2) / 6 }, attack: 0.45 };
for (const k of ['lava_golem', 'snow_golem', 'giant_blaze']) PROCEDURAL[k] = { make: () => makeProceduralModel(k), loops: { idle: (Math.PI * 2) / 0.7, walk: (Math.PI * 2) / 2.5 }, attack: 0.8 };
PROCEDURAL.magma_serpent = { make: () => makeProceduralModel('magma_serpent'), loops: { idle: Math.PI, walk: Math.PI / 3 }, attack: 0.6 };
PROCEDURAL.inferno_dragon = { make: () => makeProceduralModel('inferno_dragon'), loops: { idle: Math.PI * 4, walk: Math.PI * 4 }, attack: 0.8 };
PROCEDURAL.colossal_yeti = { make: () => makeProceduralModel('colossal_yeti'), loops: { idle: (Math.PI * 2) / 1.1, walk: Math.PI * 2 }, attack: 0.9 };
PROCEDURAL.giant_slime = PROCEDURAL.slime_giant;
const PROCEDURAL_STATES = {
  idle: { clip: 'idle', fade: 0.25 },
  move: { clip: 'walk', fade: 0.2 },
  attack: { clip: 'attack', loop: false, fade: 0.08, events: [{ at: 0.5, name: 'hit' }], next: 'idle' },
  attackLoop: { clip: 'attack', fade: 0.1 },
  // spawn / hit / death are handled procedurally (rise, flinch, topple)
};

export const isProcedural = (kind) => !!PROCEDURAL[kind];

function prepMaterials(scene, look) {
  const map = new Map();
  const flashMats = [];
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.material;
    let m = map.get(src);
    if (!m) {
      const glow = /glow/i.test(src.name);
      if (look.ghost && !glow) {
        // spirit skin: lit, translucent, with an animated fresnel rim (CSM)
        m = ghostMaterial({ map: src.map, color: look.ghost.color, emissive: look.ghost.emissive, opacity: look.ghost.opacity });
      } else {
        m = src.clone();
        if (look.tint && !glow) m.color.multiply(new THREE.Color(look.tint));
      }
      if (glow) { m.emissive?.set(look.ghost ? 0x9fffff : 0xff4a2a); m.emissiveIntensity = 2; m.toneMapped = false; }
      m.userData = { shared: false };
      map.set(src, m);
      if (!glow) flashMats.push(m);
    }
    o.material = m;
    if (look.ghost) o.castShadow = false;
  });
  return flashMats;
}

function crown(scale) {
  const g = new THREE.Group();
  const gold = new THREE.MeshStandardMaterial({ color: 0xd4a84a, metalness: 0.8, roughness: 0.3, emissive: 0x3a2400 });
  const band = new THREE.Mesh(G('torus', 0.3, 0.05, 6, 16), gold);
  band.rotation.x = Math.PI / 2;
  g.add(band);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const c = new THREE.Mesh(G('cone', 0.06, 0.32, 4), gold);
    c.position.set(Math.cos(a) * 0.3, 0.17, Math.sin(a) * 0.3);
    g.add(c);
  }
  const gem = new THREE.Mesh(G('oct', 0.08, 0), new THREE.MeshBasicMaterial({ color: 0x5ad8ff }));
  gem.position.set(0, 0.05, 0.32);
  g.add(gem);
  g.scale.setScalar(scale);
  return g;
}

const _m4 = new THREE.Matrix4();
/** Far end of a weapon along its longest axis, in the weapon's own space (for staff-tip orbs). */
function weaponTip(obj) {
  obj.updateWorldMatrix(true, true);
  const inv = _m4.copy(obj.matrixWorld).invert();
  const box = new THREE.Box3();
  const m = new THREE.Matrix4();
  obj.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.computeBoundingBox();
    box.union(o.geometry.boundingBox.clone().applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld)));
  });
  const size = box.getSize(new THREE.Vector3());
  const c = box.getCenter(new THREE.Vector3());
  const axis = size.x > size.y && size.x > size.z ? 'x' : size.z > size.y ? 'z' : 'y';
  c[axis] = box.max[axis];
  return c;
}

/** Rotation (about X) from the rig's spellbook-mesh frame to GrimoireBook's face-up frame. */
const BOOK_FACE = Math.PI / 2;

/**
 * Builds a character instance:
 *   group (position + yaw)  ->  body (lean / squash)  ->  model (animated)
 */
export function createCharacter(kind, opts = {}) {
  const group = new THREE.Group();
  const body = new THREE.Group();
  group.add(body);
  let model, animator, mats, height, extras = {};

  if (PROCEDURAL[kind]) {
    const p = PROCEDURAL[kind];
    const lib = proceduralClips(kind, p.make, p);
    const m = p.make();
    nameNodes(m.group);
    model = m.group;
    body.add(model);
    animator = new Animator(model, lib, PROCEDURAL_STATES);
    mats = m.mats;
    height = m.height;
    extras.procedural = m;
  } else {
    const look = kind === 'player' && opts.hero?.gender === 'girl' ? RIGGED.player_girl : RIGGED[kind];
    const inst = Assets.character(look.model);
    model = inst.scene;
    const s = look.height / inst.height;
    model.scale.setScalar(s);
    body.add(model);
    mats = prepMaterials(model, look);
    if (look.hide) hideNodes(model, look.hide);
    if (kind === 'player') applyHeroLook(model, mats, opts.hero, look.model);
    for (const [sock, w] of Object.entries(look.weapons || {})) {
      const obj = attach(model, sock, Assets.weapon(w));
      if (obj && look.staffGlow && w === 'staff') {
        const tip = weaponTip(obj);
        const glow = makeGlow(look.staffGlow, 1.2, 0.9);
        glow.position.copy(tip);
        obj.add(glow);
      }
    }
    if (look.crown) attach(model, 'head', crown(1.85), { position: [0, 0.5, 0] });
    if (look.hammer) attach(model, 'handslot.r', makeHammer(), { position: [0, -0.2, 0] });
    animator = new Animator(model, Assets.clips, look.states, { layered: kind === 'player' });
    height = look.height;
    extras.moveRef = look.moveRef;
    if (kind === 'player') {
      // the weapon is a grimoire held open in the left hand (no staff, no wand). The pivot
      // copies the transform of the rig's own (hidden) open spellbook, then turns our
      // book's page face (+Y) onto that mesh's face axis.
      const book = new GrimoireBook();
      const pivot = new THREE.Group();
      pivot.position.set(0, 0.169, 0);
      pivot.rotation.set(-Math.PI / 2, 0, -Math.PI);
      const face = new THREE.Group();
      face.rotation.x = BOOK_FACE;
      face.scale.setScalar(1.3);
      pivot.add(face);
      if (!attach(model, 'handslot.l', pivot)) { pivot.position.set(0.62, 1.85, 0.5); group.add(pivot); }
      book.mount(face, group);
      // the left arm keeps the book up in front of the chest (KayKit's book-reading pose)
      animator.holdPose('Spellcasting', ['upperarml', 'lowerarml', 'wristl', 'handl', 'handslotl'], 0.2);
      extras.book = book; extras.orb = book.orb; extras.orbMat = book.orbMat; extras.orbGlow = book.orbGlow; extras.modelScale = s;
    }
  }

  const ch = {
    kind, group, body, model, animator, mats, height, extras,
    rig: new ProceduralRig(body),
    flash: new HitFlash(mats),
  };
  return ch;
}

/** Frees per-instance GPU resources (materials, skeleton bone textures). Geometry is shared. */
export function disposeCharacter(ch) {
  ch.animator.dispose();
  ch.extras.book?.dispose();
  ch.group.traverse((o) => {
    if (o.isSkinnedMesh) o.skeleton?.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { if (!m.userData.shared) m.dispose(); });
    if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
  });
}
