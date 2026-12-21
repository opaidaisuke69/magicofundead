import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const file of process.argv.slice(2)) {
  const doc = await io.read(file);
  const root = doc.getRoot();
  const parentOf = new Map();
  for (const n of root.listNodes()) for (const c of n.listChildren()) parentOf.set(c, n);
  console.log('\n==', file.split('/').pop(), '| anims', root.listAnimations().length, '| tris', root.listMeshes().reduce((s, m) => s + m.listPrimitives().reduce((a, p) => a + (p.getIndices()?.getCount() || 0) / 3, 0), 0));
  for (const n of root.listNodes()) if (n.getMesh()) {
    const skinned = !!n.getSkin();
    console.log(`  ${n.getName()} parent=${parentOf.get(n)?.getName()} skinned=${skinned} t=${n.getTranslation().map(v=>v.toFixed(2))} s=${n.getScale().map(v=>v.toFixed(2))}`);
  }
}
