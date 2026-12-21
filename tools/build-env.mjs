// Packs the KayKit environment kits (assets-src/kaykit-env/<kit>) into one compressed .glb
// per kit: public/models/env/<kit>.glb. Every source model becomes one top-level node named
// "env_" + its file name (e.g. "env_wall", "env_grave_A"), placed at the origin. The game
// instances them by name (src/game/world/EnvKit.js). All pieces of a kit share one texture atlas,
// so after dedup each kit is one material.
// Run with:  npm run assets:env
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, weld, meshopt, mergeDocuments, unpartition } from '@gltf-transform/functions';
import { MeshoptEncoder } from 'meshoptimizer';
import { readdirSync, mkdirSync, statSync } from 'node:fs';

const SRC = 'assets-src/kaykit-env';
const OUT = 'public/models/env';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
await MeshoptEncoder.ready;
mkdirSync(OUT, { recursive: true });

const kb = (f) => `${(statSync(f).size / 1024).toFixed(0)} KB`;

for (const kit of readdirSync(SRC)) {
  const dir = `${SRC}/${kit}`;
  if (!statSync(dir).isDirectory()) continue;
  const files = readdirSync(dir).filter((f) => /\.(gltf|glb)$/.test(f)).sort();
  if (!files.length) continue;
  const doc = await io.read(`${dir}/${files[0]}`);
  const root = doc.getRoot();
  const main = root.listScenes()[0];
  // first file: wrap its scene into a named node
  // wrapper nodes are named "env_<file>": unique, so three's GLTFLoader keeps the name as-is
  // (it renames duplicates, and the source files reuse their file name inside)
  const wrap = (scene, name) => {
    const n = doc.createNode(`env_${name}`);
    for (const c of scene.listChildren()) { scene.removeChild(c); n.addChild(c); }
    main.addChild(n);
  };
  const firstName = files[0].replace(/\.gltf\.glb$|\.glb$|\.gltf$/, '');
  {
    const kids = main.listChildren();
    const n = doc.createNode(`env_${firstName}`);
    for (const c of kids) { main.removeChild(c); n.addChild(c); }
    main.addChild(n);
  }
  for (const f of files.slice(1)) {
    const src = await io.read(`${dir}/${f}`);
    const map = mergeDocuments(doc, src);
    const scene = map.get(src.getRoot().listScenes()[0]);
    wrap(scene, f.replace(/\.gltf\.glb$|\.glb$|\.gltf$/, ''));
    scene.dispose();
  }
  for (const s of root.listScenes()) if (s !== main) s.dispose();
  root.setDefaultScene(main);
  for (const a of root.listAnimations()) a.dispose();
  await doc.transform(unpartition(), dedup(), weld(), prune(), meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
  const out = `${OUT}/${kit}.glb`;
  await io.write(out, doc);
  console.log(`${kit.padEnd(10)} ${files.length} models, ${root.listMaterials().length} material(s), ${root.listTextures().length} texture(s) -> ${kb(out)}`);
}
