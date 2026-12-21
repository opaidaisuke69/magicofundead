import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const file of process.argv.slice(2)) {
  const doc = await io.read(file);
  const root = doc.getRoot();
  console.log('\n=====', file);
  console.log('meshes:', root.listMeshes().map((m) => m.getName()).join(', '));
  console.log('skins:', root.listSkins().map((s) => `${s.getName()}(${s.listJoints().length} joints)`).join(', '));
  const nodes = root.listNodes();
  const joints = new Set(root.listSkins().flatMap((s) => s.listJoints()));
  console.log('joints:', [...joints].map((n) => n.getName()).join(', '));
  console.log('non-joint nodes:', nodes.filter((n) => !joints.has(n)).map((n) => `${n.getName()}${n.getMesh() ? '[mesh]' : ''}`).join(', '));
  const anims = root.listAnimations();
  console.log(`animations (${anims.length}):`, anims.map((a) => {
    let max = 0;
    for (const s of a.listSamplers()) { const arr = s.getInput().getArray(); max = Math.max(max, arr[arr.length - 1]); }
    return `${a.getName()}:${max.toFixed(2)}`;
  }).join(', '));
  console.log('materials:', root.listMaterials().map((m) => m.getName()).join(', '), '| textures:', root.listTextures().map((t) => `${t.getName() || t.getURI()} ${t.getSize()}`).join(', '));
}
