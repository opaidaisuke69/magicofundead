// Offline asset pipeline (glTF-Transform):
//   assets-src/kaykit/*  ->  public/models/{characters,weapons,animations}
// - Characters: animations stripped (they share one rig), meshopt-compressed.
// - Animations: one shared clip library extracted from the skeleton rig.
// - Weapons: .gltf + .bin converted to single compressed .glb files.
// Run with:  npm run assets
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, resample, weld, meshopt, joinPrimitives, simplify, textureCompress } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { mkdirSync, statSync } from 'node:fs';

const SRC = 'assets-src/kaykit';
const OUT = 'public/models';

// Clips actually used by the game (keeps the shared library small).
const CLIPS = [
  'Idle', 'Idle_Combat', 'Walking_A', 'Walking_Backwards', 'Walking_D_Skeletons', 'Running_A', 'Running_C',
  'Running_Strafe_Left', 'Running_Strafe_Right',
  'Spellcast_Shoot', 'Spellcast_Raise', 'Spellcast_Long', 'Spellcast_Summon', 'Spellcasting', '1H_Ranged_Shoot',
  '1H_Melee_Attack_Chop', '1H_Melee_Attack_Slice_Diagonal', '1H_Melee_Attack_Jump_Chop', '2H_Melee_Attack_Chop',
  '2H_Melee_Attack_Spin', '2H_Melee_Attack_Spinning', '2H_Melee_Attack_Slice', 'Unarmed_Melee_Attack_Punch_A', 'Unarmed_Melee_Attack_Punch_B', 'Unarmed_Melee_Attack_Kick',
  'Jump_Full_Short', 'Jump_Idle', 'Jump_Start', 'Throw', 'Jump_Full_Long',
  '1H_Melee_Attack_Slice_Horizontal', '1H_Melee_Attack_Stab', '2H_Melee_Attack_Stab', '2H_Melee_Idle', 'Block_Attack', 'Taunt_Longer',
  '2H_Ranged_Shoot', '2H_Ranged_Aiming', 'Block', 'Block_Hit',
  'Hit_A', 'Hit_B', 'Death_A', 'Death_B', 'Death_C_Skeletons',
  'Dodge_Forward', 'Dodge_Backward', 'Dodge_Left', 'Dodge_Right', 'Jump_Land',
  'Skeletons_Awaken_Floor', 'Skeletons_Awaken_Standing', 'Spawn_Ground_Skeletons', 'Taunt', 'Cheer',
];

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await MeshoptEncoder.ready;
for (const d of ['characters', 'weapons', 'animations']) mkdirSync(`${OUT}/${d}`, { recursive: true });

// Remove data left orphaned after deleting animations (prune keeps Root-only accessors here).
function dropOrphans(doc) {
  const root = doc.getRoot();
  let n = 0;
  for (const a of root.listAccessors()) if (a.listParents().every((p) => p === root)) { a.dispose(); n++; }
  return n;
}
// Helper bones from the Blender IK setup: never weighted to vertices, safe to drop from clips.
const isHelperBone = (name) => /IK|control-/.test(name);

const kb = (f) => `${(statSync(f).size / 1024).toFixed(0)} KB`;

/**
 * KayKit characters ship as 6–9 skinned body-part nodes sharing one skin. Merge them into a
 * single skinned node (one primitive per material) before quantization, so each character
 * costs one skeleton / bone texture and 1–2 draw calls instead of one per body part.
 * (Skinned node transforms are identity, so primitives can be joined as-is.)
 */
function mergeSkinned(doc, name) {
  const root = doc.getRoot();
  const bySkin = new Map();
  for (const n of root.listNodes()) {
    if (!n.getMesh() || !n.getSkin()) continue;
    if (!bySkin.has(n.getSkin())) bySkin.set(n.getSkin(), []);
    bySkin.get(n.getSkin()).push(n);
  }
  let before = 0, after = 0;
  for (const [skin, nodes] of bySkin) {
    before += nodes.length;
    const groups = new Map();
    for (const n of nodes) {
      for (const prim of n.getMesh().listPrimitives()) {
        const sig = prim.listSemantics().sort().map((sem) => `${sem}:${prim.getAttribute(sem).getComponentType()}:${prim.getAttribute(sem).getNormalized()}`).join(',');
        const key = `${prim.getMaterial()?.getName()}|${prim.getMode()}|${sig}|${!!prim.getIndices()}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(prim);
      }
    }
    const mesh = doc.createMesh(`${name}_Body`);
    for (const prims of groups.values()) mesh.addPrimitive(prims.length > 1 ? joinPrimitives(prims) : prims[0].clone());
    const node = doc.createNode(`${name}_Body`).setMesh(mesh).setSkin(skin);
    const parent = nodes[0].getParentNode();
    if (parent) parent.addChild(node);
    else root.listScenes()[0].addChild(node);
    for (const n of nodes) { const m = n.getMesh(); n.dispose(); if (m.listParents().every((x) => x === root)) m.dispose(); }
    after += 1;
    console.log(`  merged ${nodes.length} skinned parts -> 1 node, ${mesh.listPrimitives().length} primitive(s)`);
  }
  return { before, after };
}
const compress = [dedup(), weld(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' })];

async function character(file, outName) {
  const doc = await io.read(`${SRC}/${file}`);
  for (const a of doc.getRoot().listAnimations()) {
    for (const s of a.listSamplers()) s.dispose();
    for (const c of a.listChannels()) c.dispose();
    a.dispose();
  }
  dropOrphans(doc);
  mergeSkinned(doc, outName);
  await doc.transform(...compress);
  const out = `${OUT}/characters/${outName}.glb`;
  await io.write(out, doc);
  console.log(`character ${outName.padEnd(16)} ${kb(`${SRC}/${file}`)} -> ${kb(out)}`);
}

/**
 * Molten Vanguard summon: Grab3D "Stone Golem" (CC0, assets-src/golem). The source is a
 * 300k-triangle AI-assisted scan, so it is decimated to ~7k triangles, its normal / metal maps
 * are dropped (the game paints it with the lava shader) and the colour map is shrunk to 512px.
 * Its own walk / run clips are kept.
 */
async function golem() {
  const src = 'assets-src/golem/stone-golem-rigged.glb';
  const doc = await io.read(src);
  for (const m of doc.getRoot().listMaterials()) {
    m.getNormalTexture()?.dispose();
    m.getMetallicRoughnessTexture()?.dispose();
    m.setDoubleSided(false);
  }
  await MeshoptSimplifier.ready;
  await doc.transform(
    weld(),
    simplify({ simplifier: MeshoptSimplifier, ratio: 0.025, error: 0.05 }),
    textureCompress({ encoder: sharp, targetFormat: 'jpeg', resize: [512, 512], quality: 82 }),
    resample({ tolerance: 0.0005 }),
    ...compress,
  );
  const tris = doc.getRoot().listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + (p.getIndices()?.getCount() ?? 0) / 3, 0);
  const out = `${OUT}/characters/golem.glb`;
  await io.write(out, doc);
  console.log(`character golem            ${kb(src)} -> ${kb(out)} (${tris} tris)`);
}

async function animations() {
  const doc = await io.read(`${SRC}/Skeleton_Minion.glb`);
  const root = doc.getRoot();
  const keep = new Set(CLIPS);
  for (const a of root.listAnimations()) {
    if (!keep.has(a.getName())) { a.listSamplers().forEach((x) => x.dispose()); a.listChannels().forEach((x) => x.dispose()); a.dispose(); continue; }
    for (const c of a.listChannels()) {
      const target = c.getTargetNode()?.getName() || '';
      if (isHelperBone(target) || c.getTargetPath() === 'scale') { c.getSampler()?.dispose(); c.dispose(); }
    }
  }
  const missing = CLIPS.filter((c) => !root.listAnimations().some((a) => a.getName() === c));
  if (missing.length) console.warn('missing clips:', missing);
  // keep the bone hierarchy (animation targets), drop all geometry & skins
  for (const n of root.listNodes()) { n.setMesh(null); n.setSkin(null); }
  for (const s of root.listSkins()) s.dispose();
  dropOrphans(doc);
  await doc.transform(resample({ tolerance: 0.0005 }), ...compress);
  const out = `${OUT}/animations/rig_clips.glb`;
  await io.write(out, doc);
  console.log(`animations ${root.listAnimations().length} clips -> ${kb(out)}`);
}

async function weapon(name) {
  const doc = await io.read(`${SRC}/weapons/${name}.gltf`);
  await doc.transform(...compress);
  const out = `${OUT}/weapons/${name}.glb`;
  await io.write(out, doc);
  console.log(`weapon    ${name.padEnd(24)} -> ${kb(out)}`);
}

// `npm run assets -- barbarian` rebuilds only the named outputs (others stay as they are).
const only = new Set(process.argv.slice(2));
const want = (name) => !only.size || only.has(name);
if (want('mage')) await character('Mage.glb', 'mage');
if (want('rogue')) await character('Rogue.glb', 'rogue'); // girl player body; goblin scouts / archers
if (want('knight')) await character('Knight.glb', 'knight'); // Water Union: Tidal Valkyrie armour; Death Knight
if (want('barbarian')) await character('Barbarian.glb', 'barbarian'); // goblin warriors, Goblin Chief, Frost Giant
if (want('golem')) await golem(); // Molten Vanguard summon (CC0 Grab3D stone golem)
if (want('skeleton_minion')) await character('Skeleton_Minion.glb', 'skeleton_minion');
if (want('skeleton_warrior')) await character('Skeleton_Warrior.glb', 'skeleton_warrior');
if (want('skeleton_rogue')) await character('Skeleton_Rogue.glb', 'skeleton_rogue');
if (want('skeleton_mage')) await character('Skeleton_Mage.glb', 'skeleton_mage');
if (want('animations')) await animations();
for (const w of ['Skeleton_Staff', 'Skeleton_Blade', 'Skeleton_Crossbow', 'Skeleton_Shield_Large_A']) if (want(w)) await weapon(w);
