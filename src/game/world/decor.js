// Per-dungeon look: which KayKit pieces line the walls, fill the rooms and dress the ground.
// Each recipe is called by Dungeon.js with a context:
//   ctx.add(kit, name, x, z, { rot, scale, color, y, tilt })  instanced KayKit model; anything
//                                taller than ~0.5 m gets colliders from its real footprint, props on
//                                the walkway are dropped, and scenery leaning into it is pushed back
//   ctx.obstacle(x, z, r)        extra round collider (for non-KayKit objects)
//   ctx.light(x, y, z, color, intensity)   flickering light source (pooled near the player)
//   ctx.pool(x, z, r, kind)      'slime' / 'lava' hazard pool,  ctx.lake(x, z, r)  frozen lake
//   ctx.crystal(x, z, s, color)  glowing crystal cluster,      ctx.campfire(x, z)
//   ctx.r                        seeded rng (deterministic per level)
// Kits: dungeon (KayKit Dungeon Remastered), halloween (Halloween Bits), hexagon (Medieval Hexagon).

const HEX = 5; // hexagon-pack models are miniatures (a house is ~1 unit tall)
const TAU = Math.PI * 2;

const pickW = (r, list) => {
  let t = 0;
  for (const [, w] of list) t += w;
  let x = r.next() * t;
  for (const [v, w] of list) { x -= w; if (x <= 0) return v; }
  return list[0][0];
};
const jitter = (r, a = 1) => r.range(-a, a);
/** rotation that lays a 4 m wide edge piece (fence / wall) along the edge facing `to` */
const edgeRot = (to) => (to.dx !== 0 ? Math.PI / 2 : 0);

// ═══════════════════ 1 · SLIME CITY ═══════════════════
const slimeCity = {
  style: 'rect', corridor: 2, roomMin: 5, roomMax: 8,
  weather: { hexagon: { tint: 0xc8c4b0 }, dungeon: { tint: 0xb8b8a8 }, halloween: { tint: 0xc0c0b0 } },
  ground: { base: ['#3d4c2a', '#46562e', '#334224', '#556236'], path: ['#5e4c34', '#6a573c', '#4e3e2a', '#7a6646'], edge: 0.55, room: 0.75, corridor: 1 },
  edgeTall(ctx, x, z, to) {
    const { r } = ctx;
    const k = r.next();
    if (k < 0.55) {
      const b = pickW(r, [['building_home_A_red', 5], ['building_home_B_red', 4], ['building_destroyed', 3], ['building_blacksmith_red', 2], ['building_scaffolding', 1], ['building_tower_A_red', 0.6], ['building_windmill_red', 0.4]]);
      ctx.add('hexagon', b, x + jitter(r, 0.6), z + jitter(r, 0.6), { rot: r.int(0, 5) * (TAU / 6), scale: HEX * r.range(1.05, 1.3), color: r.pick([0xd8d0c0, 0xc0c8b0, 0xb8b0a0, 0xa8b098]) });
    } else if (k < 0.8) {
      ctx.add('hexagon', r.pick(['trees_A_medium', 'trees_A_large', 'trees_B_medium']), x + jitter(r), z + jitter(r), { rot: r.range(0, TAU), scale: HEX * r.range(0.9, 1.15), color: 0xb8c0a0 });
    } else {
      ctx.add('halloween', r.pick(['tree_dead_large', 'tree_dead_medium']), x + jitter(r), z + jitter(r), { rot: r.range(0, TAU), scale: r.range(1.2, 1.6) });
    }
  },
  edgeLow(ctx, x, z, to) {
    const { r } = ctx;
    ctx.add('dungeon', 'barrier', x + to.dx * 1.6, z + to.dz * 1.6, { rot: edgeRot(to), color: 0xc8b8a0 });
    if (r.chance(0.4)) ctx.add('dungeon', r.pick(['barrel_small', 'box_small', 'barrel_large']), x + jitter(r, 1.4), z - to.dz * 0.6 + jitter(r, 0.5), { rot: r.range(0, TAU) });
  },
  deep(ctx, x, z) {
    const { r } = ctx;
    if (r.chance(0.35)) ctx.add('hexagon', r.pick(['building_home_A_red', 'building_home_B_red', 'building_destroyed']), x, z, { rot: r.int(0, 5) * (TAU / 6), scale: HEX * 1.2, color: 0xb8b0a0 });
    else if (r.chance(0.6)) ctx.add('hexagon', r.pick(['trees_A_large', 'trees_B_large']), x + jitter(r), z + jitter(r), { rot: r.range(0, TAU), scale: HEX * 1.2, color: 0xb0b898 });
  },
  room(ctx, room, ring) {
    const { r } = ctx;
    for (const c of ring) {
      if (!r.chance(0.3)) continue;
      const p = pickW(r, [['barrel_large', 2], ['barrel_small_stack', 2], ['box_large', 2], ['crates_stacked', 1.5], ['keg', 1], ['sack', 1.5], ['wheelbarrow', 1], ['resource_lumber', 1], ['crate_A_big', 1.5]]);
      const hex = ['sack', 'wheelbarrow', 'resource_lumber', 'crate_A_big'].includes(p);
      ctx.add(hex ? 'hexagon' : 'dungeon', p, c.x + jitter(r, 1.2), c.z + jitter(r, 1.2), { rot: r.range(0, TAU), scale: hex ? HEX * 1.1 : r.range(0.85, 1.1) });
    }
    if (room.kind !== 'start' && room.kind !== 'end' && ring.length > 6 && r.chance(0.5)) {
      const c = r.pick(ring);
      ctx.add('hexagon', 'building_well_red', c.x, c.z, { rot: r.range(0, TAU), scale: HEX * 1.1 });
    }
    // street lamps
    for (let i = 0; i < Math.min(2, ring.length); i++) {
      const c = r.pick(ring);
      ctx.add('halloween', 'post_lantern', c.x, c.z, { rot: r.range(0, TAU) });
      ctx.light(c.x, 3, c.z, 0xffc070, 26);
    }
    // slime pools (slow + poison)
    if (room.kind !== 'start') {
      const n = room.kind === 'end' ? 2 : r.int(1, 2);
      for (let i = 0; i < n; i++) ctx.pool(room.wx + jitter(r, room.ww * 0.3), room.wz + jitter(r, room.wh * 0.3), r.range(1.8, 3.2), 'slime');
    }
  },
  shrine: { kit: 'hexagon', name: 'building_well_red', scale: HEX * 1.2, color: 0xffffff, r: 1.6 },
};

// ═══════════════════ 2 · GOBLIN FOREST ═══════════════════
const goblinForest = {
  style: 'organic', corridor: 2, roomMin: 5, roomMax: 8,
  weather: { hexagon: { tint: 0xc8dcc0, top: 0x3a6a2a, topAmt: 0.15 }, dungeon: { tint: 0xa89070 }, halloween: { tint: 0x9a9a8a } },
  ground: { base: ['#22341a', '#2a3e1e', '#1a2a14', '#344826'], path: ['#4a3c26', '#56462e', '#3c3020', '#605034'], edge: 0.6, room: 0.3, corridor: 1 },
  edgeTall(ctx, x, z) {
    const { r } = ctx;
    if (r.chance(0.1)) ctx.add('hexagon', 'rock_single_E', x + jitter(r), z + jitter(r), { rot: r.range(0, TAU), scale: HEX * 2, color: 0xb0b0a0 });
    else ctx.add('hexagon', pickW(r, [['trees_A_large', 3], ['trees_B_large', 3], ['trees_A_medium', 2], ['trees_B_medium', 2], ['hills_A_trees', 1]]), x + jitter(r), z + jitter(r), { rot: r.range(0, TAU), scale: HEX * r.range(1.1, 1.4) });
  },
  edgeLow(ctx, x, z, to) {
    const { r } = ctx;
    const p = pickW(r, [['trees_A_small', 3], ['trees_B_small', 2], ['rock_single_C', 1.5], ['rock_single_D', 1.5], ['tree_single_A_cut', 1], ['hill_single_A', 1]]);
    const big = p.startsWith('rock') || p.includes('cut');
    ctx.add('hexagon', p, x + jitter(r, 0.8), z + 0.6 + jitter(r, 0.6), { rot: r.range(0, TAU), scale: HEX * (big ? r.range(1.4, 1.8) : r.range(0.75, 0.95)) });
  },
  deep(ctx, x, z) {
    const { r } = ctx;
    ctx.add('hexagon', r.pick(['trees_A_large', 'trees_B_large', 'trees_B_medium']), x + jitter(r, 1.4), z + jitter(r, 1.4), { rot: r.range(0, TAU), scale: HEX * r.range(1.2, 1.5) });
  },
  room(ctx, room, ring) {
    const { r } = ctx;
    const camp = room.kind !== 'start' && (room.kind === 'end' || r.chance(0.6));
    if (camp) {
      ctx.campfire(room.wx + jitter(r, 1), room.wz + jitter(r, 1));
      const tents = Math.min(ring.length, r.int(2, 3));
      for (let i = 0; i < tents; i++) {
        const c = ring.splice(r.int(0, ring.length - 1), 1)[0];
        if (!c) break;
        ctx.add('hexagon', 'tent', c.x, c.z, { rot: Math.atan2(room.wx - c.x, room.wz - c.z), scale: HEX * 1.25, color: r.pick([0xffffff, 0xd8c8a8, 0xb8c8a0]) });
      }
      for (const c of ring) {
        if (!r.chance(0.35)) continue;
        const p = pickW(r, [['weaponrack', 2], ['target', 1.5], ['flag_green', 1.5], ['resource_lumber', 1.5], ['bucket_arrows', 1], ['barrel', 1.5]]);
        ctx.add('hexagon', p, c.x + jitter(r, 1), c.z + jitter(r, 1), { rot: r.range(0, TAU), scale: HEX * (p === 'flag_green' ? 1.5 : 1.3) });
      }
    } else {
      for (const c of ring) {
        if (!r.chance(0.3)) continue;
        const p = r.pick(['trees_A_small', 'tree_single_A_cut', 'rock_single_B', 'resource_lumber']);
        ctx.add('hexagon', p, c.x + jitter(r, 1.2), c.z + jitter(r, 1.2), { rot: r.range(0, TAU), scale: HEX * (p === 'trees_A_small' ? 0.6 : 1.4) });
      }
    }
  },
  shrine: { kit: 'halloween', name: 'shrine', scale: 1.8, color: 0x9ae07a, r: 1 },
};

// ═══════════════════ 3 · VOLCANIC WASTELAND ═══════════════════
const volcanic = {
  style: 'organic', corridor: 2, roomMin: 5, roomMax: 8,
  isWallRoom: (room) => room.kind !== 'start' && room.id % 3 === 1, // volcanic caves
  wallTint: 0x6a5450,
  floor: 'floor_dirt_large_rocky',
  weather: { hexagon: { tint: 0x8e6c62, top: 0x3a2622, topAmt: 0.35 }, dungeon: { tint: 0x9a7e76, top: 0x3a2a26, topAmt: 0.3 }, halloween: { tint: 0x6a504a } },
  ground: { base: ['#2a1e1a', '#32241e', '#201612', '#3a2a22'], path: ['#463026', '#4e3628', '#3a281e', '#5a3e2c'], edge: 0.5, room: 0.35, corridor: 0.9, lava: 0xff5a14 },
  edgeTall(ctx, x, z) {
    const { r } = ctx;
    const k = r.next();
    if (k < 0.6) ctx.add('hexagon', r.pick(['mountain_A', 'mountain_B', 'mountain_C']), x + jitter(r), z + jitter(r), { rot: r.range(0, TAU), scale: HEX * r.range(1.0, 1.25) });
    else if (k < 0.85) ctx.add('hexagon', 'rock_single_E', x + jitter(r), z + jitter(r), { rot: r.range(0, TAU), scale: HEX * r.range(2.2, 2.8) });
    else ctx.add('dungeon', 'rubble_large', x, z, { rot: r.range(0, TAU), scale: r.range(0.7, 0.9) });
  },
  edgeLow(ctx, x, z) {
    const { r } = ctx;
    ctx.add('hexagon', r.pick(['rock_single_A', 'rock_single_B', 'rock_single_C', 'rock_single_D', 'hill_single_B']), x + jitter(r, 0.8), z + 0.6 + jitter(r, 0.6), { rot: r.range(0, TAU), scale: HEX * r.range(1.3, 1.9) });
  },
  deep(ctx, x, z, dist) {
    const { r } = ctx;
    if (dist <= 2 && r.chance(0.6)) ctx.add('hexagon', r.pick(['mountain_A', 'mountain_B', 'mountain_C']), x + jitter(r, 1.4), z + jitter(r, 1.4), { rot: r.range(0, TAU), scale: HEX * r.range(1.1, 1.4) });
  },
  // lava rivers wind through the blocked land between the paths (ground emissive channel)
  lavaAt: (i, j, dist) => dist >= 2 && (Math.abs(Math.sin(i * 0.33 + Math.sin(j * 0.21) * 2.2)) < 0.32 || dist >= 5),
  room(ctx, room, ring) {
    const { r } = ctx;
    for (const c of ring) {
      if (!r.chance(0.28)) continue;
      const k = r.next();
      if (k < 0.4) ctx.crystal(c.x + jitter(r), c.z + jitter(r), r.range(0.8, 1.3), 0xff6a1a);
      else if (k < 0.6) ctx.add('halloween', r.pick(['tree_dead_medium', 'tree_dead_small']), c.x, c.z, { rot: r.range(0, TAU), scale: r.range(1.1, 1.4) });
      else if (k < 0.8) ctx.add('halloween', r.pick(['skull', 'ribcage', 'bone_A', 'bone_C']), c.x + jitter(r), c.z + jitter(r), { rot: r.range(0, TAU), scale: r.range(1, 1.6), color: 0xd8c8b8 });
      else ctx.add('dungeon', 'rubble_half', c.x, c.z, { rot: r.range(0, TAU), scale: 0.5 });
    }
    if (room.kind !== 'start') {
      const n = room.kind === 'end' ? 1 : r.int(1, 2);
      for (let i = 0; i < n; i++) ctx.pool(room.wx + jitter(r, room.ww * 0.3), room.wz + jitter(r, room.wh * 0.3), r.range(1.6, 2.8), 'lava');
    }
  },
  wallRoom(ctx, room, ring) {
    const { r } = ctx;
    for (const c of ring) if (r.chance(0.2)) ctx.crystal(c.x + jitter(r), c.z + jitter(r), r.range(0.7, 1.1), 0xff6a1a);
  },
  shrine: { kit: 'halloween', name: 'shrine', scale: 1.8, color: 0x3a3030, r: 1 },
};

// ═══════════════════ 4 · FROZEN KINGDOM ═══════════════════
const frozen = {
  style: 'organic', corridor: 2, roomMin: 5, roomMax: 8,
  weather: {
    hexagon: { tint: 0xd8e4ee, top: 0xf2f7ff, topAmt: 0.92 },
    dungeon: { tint: 0xb8c8d8, top: 0xf2f7ff, topAmt: 0.8 },
    halloween: { tint: 0xc8d4e0, top: 0xf2f7ff, topAmt: 0.8 },
  },
  ground: { base: ['#dfe8f0', '#e8eef6', '#cfdae6', '#f2f6fa'], path: ['#a8b8c8', '#b4c2d2', '#9aaabc', '#c0ccd8'], edge: 0.82, room: 0.25, corridor: 0.85 },
  edgeTall(ctx, x, z) {
    const { r } = ctx;
    const k = r.next();
    if (k < 0.45) ctx.add('hexagon', r.pick(['mountain_A', 'mountain_B', 'mountain_C']), x + jitter(r), z + jitter(r), { rot: r.range(0, TAU), scale: HEX * r.range(1.05, 1.3) });
    else ctx.add('hexagon', r.pick(['trees_B_large', 'trees_B_medium', 'tree_single_B', 'trees_A_large']), x + jitter(r), z + jitter(r), { rot: r.range(0, TAU), scale: HEX * r.range(1.15, 1.45) });
  },
  edgeLow(ctx, x, z) {
    const { r } = ctx;
    if (r.chance(0.3)) ctx.crystal(x + jitter(r), z + 0.8, r.range(0.8, 1.2), 0x7ad8ff);
    else ctx.add('hexagon', r.pick(['rock_single_A', 'rock_single_C', 'rock_single_D', 'trees_B_small', 'hill_single_A']), x + jitter(r, 0.8), z + 0.6, { rot: r.range(0, TAU), scale: HEX * r.range(1.0, 1.6) });
  },
  deep(ctx, x, z, dist) {
    const { r } = ctx;
    if (r.chance(dist <= 2 ? 0.8 : 0.45)) ctx.add('hexagon', r.pick(['mountain_A', 'mountain_B', 'trees_B_large', 'trees_B_large']), x + jitter(r, 1.4), z + jitter(r, 1.4), { rot: r.range(0, TAU), scale: HEX * r.range(1.2, 1.5) });
  },
  room(ctx, room, ring) {
    const { r } = ctx;
    if (room.kind !== 'start' && r.chance(room.kind === 'end' ? 0.8 : 0.45)) {
      ctx.lake(room.wx + jitter(r, 2), room.wz + jitter(r, 2), Math.min(room.ww, room.wh) * r.range(0.22, 0.32));
    }
    for (const c of ring) {
      if (!r.chance(0.25)) continue;
      const k = r.next();
      if (k < 0.45) ctx.crystal(c.x + jitter(r), c.z + jitter(r), r.range(0.7, 1.3), 0x7ad8ff);
      else if (k < 0.75) ctx.add('dungeon', r.pick(['pillar', 'column', 'rubble_half']), c.x, c.z, { rot: r.int(0, 3) * (Math.PI / 2), scale: r.range(0.5, 0.8) });
      else ctx.add('hexagon', 'trees_B_small', c.x, c.z, { rot: r.range(0, TAU), scale: HEX * 0.7 });
    }
    if (ring.length) { const c = r.pick(ring); ctx.light(c.x, 2, c.z, 0x7ad8ff, 18); }
  },
  shrine: { kit: 'dungeon', name: 'pillar_decorated', scale: 1, color: 0xc8e8ff, r: 1.2 },
};

// ═══════════════════ 5 · UNDEAD CEMETERY ═══════════════════
const cemetery = {
  style: 'rect', corridor: 2, roomMin: 5, roomMax: 8,
  isWallRoom: (room) => room.kind === 'end' || (room.kind !== 'start' && room.id % 2 === 1), // ruined tombs
  wallTint: 0x8a849a,
  floor: 'floor_tile_large',
  weather: { dungeon: { tint: 0x9a94aa }, halloween: { tint: 0xc8c0d8 }, hexagon: { tint: 0x8a8a9a } },
  ground: { base: ['#24261c', '#2c2e1f', '#1c1e16', '#363626'], path: ['#3e3628', '#463c2c', '#342c20', '#524632'], edge: 0.5, room: 0.15, corridor: 0.9 },
  edgeTall(ctx, x, z, to) {
    const { r } = ctx;
    ctx.add('halloween', r.chance(0.2) ? 'fence_broken' : 'fence', x + to.dx * 1.75, z + to.dz * 1.75, { rot: edgeRot(to) });
    const k = r.next();
    if (k < 0.5) ctx.add('halloween', r.pick(['tree_dead_large', 'tree_dead_large_decorated', 'tree_dead_medium']), x - to.dx * 0.5 + jitter(r, 0.6), z - to.dz * 0.5 + jitter(r, 0.6), { rot: r.range(0, TAU), scale: r.range(1.3, 1.7) });
    else if (k < 0.62) ctx.add('halloween', 'crypt', x - to.dx * 1.5, z - to.dz * 1.5, { rot: Math.atan2(to.dx, to.dz), scale: 0.75 });
    else if (k < 0.8) ctx.add('halloween', r.pick(['grave_A', 'grave_B', 'gravestone']), x + jitter(r), z + jitter(r), { rot: r.range(-0.3, 0.3), scale: 1.2 });
  },
  edgeLow(ctx, x, z, to) {
    const { r } = ctx;
    ctx.add('halloween', r.chance(0.25) ? 'fence_broken' : 'fence', x + to.dx * 1.75, z + to.dz * 1.75, { rot: edgeRot(to) });
  },
  deep(ctx, x, z) {
    const { r } = ctx;
    const k = r.next();
    if (k < 0.35) ctx.add('halloween', r.pick(['tree_dead_large', 'tree_dead_medium']), x + jitter(r, 1.4), z + jitter(r, 1.4), { rot: r.range(0, TAU), scale: r.range(1.4, 1.9) });
    else if (k < 0.5) ctx.add('halloween', r.pick(['grave_A', 'grave_B', 'grave_A_destroyed', 'gravestone']), x + jitter(r), z + jitter(r), { rot: r.range(-0.3, 0.3), scale: 1.2 });
    else if (k < 0.55) ctx.add('halloween', 'crypt', x, z, { rot: r.int(0, 3) * (Math.PI / 2), scale: 0.8 });
  },
  room(ctx, room, ring) {
    const { r } = ctx;
    // graveyard: rows of graves around the edge, lanterns, bones
    for (const c of ring) {
      const k = r.next();
      if (k < 0.45) {
        ctx.add('halloween', pickW(r, [['grave_A', 3], ['grave_B', 3], ['gravestone', 2], ['grave_A_destroyed', 1.5], ['gravemarker_A', 1], ['gravemarker_B', 1]]), c.x + jitter(r, 0.8), c.z + jitter(r, 0.8), { rot: r.range(-0.25, 0.25), scale: 1.15 });
      } else if (k < 0.55) ctx.add('halloween', r.pick(['skull', 'bone_A', 'bone_B', 'ribcage']), c.x + jitter(r), c.z + jitter(r), { rot: r.range(0, TAU), scale: 1.3 });
      else if (k < 0.6) ctx.add('halloween', 'coffin', c.x, c.z, { rot: r.range(0, TAU) });
    }
    for (let i = 0; i < Math.min(2, ring.length); i++) {
      const c = r.pick(ring);
      if (r.chance(0.5)) { ctx.add('halloween', 'pumpkin_orange_jackolantern', c.x, c.z, { rot: r.range(0, TAU) }); ctx.light(c.x, 1, c.z, 0xff8a2a, 18); }
      else { ctx.add('halloween', 'lantern_standing', c.x, c.z, { rot: r.range(0, TAU), scale: 1.3 }); ctx.light(c.x, 1.2, c.z, 0x9aff8a, 18); }
    }
  },
  wallRoom(ctx, room, ring) {
    const { r } = ctx;
    for (const c of ring) {
      const k = r.next();
      if (k < 0.18) ctx.add('halloween', r.pick(['coffin', 'coffin_decorated']), c.x, c.z, { rot: r.int(0, 3) * (Math.PI / 2) });
      else if (k < 0.3) ctx.add('halloween', r.pick(['candle_triple', 'skull_candle']), c.x + jitter(r), c.z + jitter(r), { rot: r.range(0, TAU), scale: 1.4 });
      else if (k < 0.38) ctx.add('dungeon', 'pillar_decorated', c.x, c.z, { rot: r.int(0, 3) * (Math.PI / 2) });
      else if (k < 0.45) ctx.add('dungeon', r.pick(['sword_shield_broken', 'rubble_half', 'table_long_broken', 'chest']), c.x, c.z, { rot: r.range(0, TAU), scale: 0.6 });
    }
  },
  shrine: { kit: 'halloween', name: 'shrine_candles', scale: 2, color: 0xc8b8ff, r: 1 },
};

export const RECIPES = {
  slime_city: slimeCity,
  goblin_forest: goblinForest,
  volcanic_wasteland: volcanic,
  frozen_kingdom: frozen,
  undead_cemetery: cemetery,
};
