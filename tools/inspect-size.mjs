import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
for (const file of process.argv.slice(2)) {
  const doc = await io.read(file);
  const r = doc.getRoot();
  const acc = r.listAccessors().map((a) => ({ n: a.getName(), b: a.getByteLength(), parents: a.listParents().map((p) => p.propertyType).join('/') }));
  const byType = {};
  for (const a of acc) byType[a.parents] = (byType[a.parents] || 0) + a.b;
  console.log(file, 'accessors', acc.length, byType, 'textures', r.listTextures().map((t) => t.getImage()?.byteLength));
  console.log('anims', r.listAnimations().length, 'meshes', r.listMeshes().map(m=>m.getName()+':'+m.listPrimitives().map(p=>p.getAttribute('POSITION').getCount()+'v,'+p.listTargets().length+'targets').join('|')).join(' '));
}
