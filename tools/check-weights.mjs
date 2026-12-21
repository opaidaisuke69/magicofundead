import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
for (const f of process.argv.slice(2)) {
  const doc = await io.read(f);
  const used = new Set();
  for (const n of doc.getRoot().listNodes()) {
    const skin = n.getSkin(); if (!skin || !n.getMesh()) continue;
    const joints = skin.listJoints();
    for (const p of n.getMesh().listPrimitives()) {
      const J = p.getAttribute('JOINTS_0'), W = p.getAttribute('WEIGHTS_0');
      const j = [], w = [];
      for (let i = 0; i < J.getCount(); i++) { J.getElement(i, j); W.getElement(i, w); for (let k = 0; k < 4; k++) if (w[k] > 0.001) used.add(joints[j[k]].getName()); }
    }
  }
  console.log(f.split('/').pop(), [...used].join(', '));
}
