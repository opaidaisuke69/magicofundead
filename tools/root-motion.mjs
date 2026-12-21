import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read('public/models/animations/rig_clips.glb');
for (const a of doc.getRoot().listAnimations()) {
  const out = [];
  for (const c of a.listChannels()) {
    const n = c.getTargetNode().getName();
    if (c.getTargetPath() !== 'translation' || !['root', 'hips'].includes(n)) continue;
    const arr = c.getSampler().getOutput().getArray();
    const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
    for (let i = 0; i < arr.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], arr[i + k]); mx[k] = Math.max(mx[k], arr[i + k]); }
    out.push(`${n}: x[${mn[0].toFixed(2)},${mx[0].toFixed(2)}] y[${mn[1].toFixed(2)},${mx[1].toFixed(2)}] z[${mn[2].toFixed(2)},${mx[2].toFixed(2)}]`);
  }
  console.log(a.getName().padEnd(30), out.join(' | '));
}
// rest positions
for (const n of doc.getRoot().listNodes()) if (['root','hips','head'].includes(n.getName())) console.log('rest', n.getName(), n.getTranslation().map(v=>v.toFixed(3)), n.getScale());
