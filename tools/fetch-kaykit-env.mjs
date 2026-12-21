// Downloads the KayKit environment pieces the campaign dungeons use (all CC0, from
// github.com/KayKit-Game-Assets) into assets-src/kaykit-env/<kit>/.
// Run with:  node tools/fetch-kaykit-env.mjs     (then: npm run assets:env)
import { mkdirSync, existsSync, writeFileSync } from 'node:fs';

const RAW = 'https://raw.githubusercontent.com/KayKit-Game-Assets';
const OUT = 'assets-src/kaykit-env';

const KITS = {
  dungeon: {
    base: `${RAW}/KayKit-Dungeon-Remastered-1.0/main/addons/kaykit_dungeon_remastered/Assets/gltf`,
    ext: '.gltf.glb',
    license: `${RAW}/KayKit-Dungeon-Remastered-1.0/main/LICENSE.txt`,
    files: [
      'wall', 'wall_broken', 'wall_cracked', 'wall_arched', 'wall_corner', 'wall_pillar', 'wall_half',
      'pillar', 'pillar_decorated', 'column', 'torch_mounted', 'torch_lit', 'barrel_large', 'barrel_small',
      'barrel_small_stack', 'box_large', 'box_small', 'box_stacked', 'crates_stacked', 'rubble_large', 'rubble_half',
      'floor_tile_large', 'floor_tile_large_rocks', 'floor_dirt_large', 'floor_dirt_large_rocky',
      'banner_patternA_red', 'banner_patternB_green', 'banner_thin_white', 'sword_shield_broken', 'keg',
      'candle_triple', 'table_long_broken', 'trunk_large_A', 'barrier', 'barrier_column', 'coin_stack_large',
    ],
    glbOnly: ['chest', 'chest_gold'], // these two ship as plain .glb
  },
  halloween: {
    base: `${RAW}/KayKit-Halloween-Bits-1.0/main/addons/kaykit_halloween_bits/Assets/gltf`,
    ext: '.gltf',
    texture: 'halloweenbits_texture.png',
    license: `${RAW}/KayKit-Halloween-Bits-1.0/main/LICENSE.txt`,
    files: [
      'tree_dead_large', 'tree_dead_large_decorated', 'tree_dead_medium', 'tree_dead_small',
      'grave_A', 'grave_A_destroyed', 'grave_B', 'gravestone', 'gravemarker_A', 'gravemarker_B',
      'crypt', 'fence', 'fence_broken', 'fence_pillar', 'fence_pillar_broken', 'arch_gate', 'arch',
      'coffin', 'coffin_decorated', 'lantern_standing', 'post_lantern', 'post_skull', 'skull', 'skull_candle',
      'ribcage', 'bone_A', 'bone_B', 'bone_C', 'shrine', 'shrine_candles', 'pillar', 'candle_triple',
      'pumpkin_orange_jackolantern', 'bench', 'floor_dirt_grave', 'plaque_candles',
    ],
  },
  hexagon: {
    base: `${RAW}/KayKit-Medieval-Hexagon-Pack-1.0/main/addons/kaykit_medieval_hexagon_pack/Assets/gltf`,
    ext: '.gltf',
    texture: 'hexagons_medieval.png',
    license: `${RAW}/KayKit-Medieval-Hexagon-Pack-1.0/main/LICENSE.txt`,
    files: [
      'buildings/neutral/building_destroyed', 'buildings/neutral/building_scaffolding', 'buildings/neutral/building_dirt',
      'buildings/neutral/fence_wood_straight', 'buildings/neutral/fence_stone_straight', 'buildings/neutral/wall_straight',
      'buildings/red/building_home_A_red', 'buildings/red/building_home_B_red', 'buildings/red/building_tavern_red',
      'buildings/red/building_well_red', 'buildings/red/building_windmill_red', 'buildings/red/building_blacksmith_red',
      'buildings/red/building_tower_A_red', 'buildings/red/building_church_red',
      'decoration/nature/trees_A_large', 'decoration/nature/trees_A_medium', 'decoration/nature/trees_A_small',
      'decoration/nature/trees_B_large', 'decoration/nature/trees_B_medium', 'decoration/nature/trees_B_small',
      'decoration/nature/tree_single_A', 'decoration/nature/tree_single_B', 'decoration/nature/tree_single_A_cut',
      'decoration/nature/rock_single_A', 'decoration/nature/rock_single_B', 'decoration/nature/rock_single_C',
      'decoration/nature/rock_single_D', 'decoration/nature/rock_single_E',
      'decoration/nature/mountain_A', 'decoration/nature/mountain_B', 'decoration/nature/mountain_C',
      'decoration/nature/hill_single_A', 'decoration/nature/hill_single_B', 'decoration/nature/hills_A_trees',
      'decoration/nature/waterplant_A', 'decoration/nature/waterlily_A',
      'decoration/props/tent', 'decoration/props/weaponrack', 'decoration/props/target', 'decoration/props/flag_green',
      'decoration/props/flag_red', 'decoration/props/barrel', 'decoration/props/crate_A_big', 'decoration/props/crate_B_small',
      'decoration/props/sack', 'decoration/props/wheelbarrow', 'decoration/props/resource_lumber', 'decoration/props/pallet',
      'decoration/props/bucket_arrows', 'decoration/props/resource_stone',
    ],
  },
};

async function get(url, dest) {
  if (existsSync(dest)) return false;
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
  return true;
}

for (const [kit, k] of Object.entries(KITS)) {
  const dir = `${OUT}/${kit}`;
  mkdirSync(dir, { recursive: true });
  let n = 0;
  await get(k.license, `${dir}/LICENSE.txt`).catch(() => console.warn(`  (no license file for ${kit})`));
  for (const f of k.files) {
    const name = f.split('/').pop();
    if (k.ext === '.gltf') {
      const folder = f.includes('/') ? f.slice(0, f.lastIndexOf('/') + 1) : '';
      n += await get(`${k.base}/${f}.gltf`, `${dir}/${name}.gltf`);
      await get(`${k.base}/${f}.bin`, `${dir}/${name}.bin`);
      await get(`${k.base}/${folder}${k.texture}`, `${dir}/${k.texture}`);
    } else {
      n += await get(`${k.base}/${f}${k.ext}`, `${dir}/${name}.glb`);
    }
  }
  for (const f of k.glbOnly || []) n += await get(`${k.base}/${f}.glb`, `${dir}/${f}.glb`);
  console.log(`${kit}: ${n} new files`);
}
