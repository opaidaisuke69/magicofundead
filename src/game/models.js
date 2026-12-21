import * as THREE from 'three';
import { G, makeGlow } from './fx';

// Low-poly procedural models (bloat, abomination, dracolich). Every model faces +Z.
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.05, flatShading: true, ...o });
const basic = (color, o = {}) => new THREE.MeshBasicMaterial({ color, ...o });

function add(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.rotation.set(rx, ry, rz);
  m.castShadow = true;
  parent.add(m);
  return m;
}
function pivot(parent, x = 0, y = 0, z = 0) {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  parent.add(g);
  return g;
}
function finish(m) {
  m.mats.forEach((mat) => { mat.userData.baseEmissive = mat.emissive.getHex(); });
  m.baseY = m.baseY || 0;
  m.scale = m.scale || 1;
  return m;
}

function walkAnim(m, t, moving, atk) {
  const P = m.parts;
  const s = moving ? Math.sin(t * 9) * 0.65 : Math.sin(t * 2) * 0.04;
  if (P.legL) { P.legL.rotation.x = s; P.legR.rotation.x = -s; }
  if (P.armL) {
    P.armL.rotation.x = m.armBase - s * 0.5;
    P.armR.rotation.x = m.armBase + s * 0.5 - atk * 1.9;
  }
  m.root.position.y = moving ? Math.abs(Math.sin(t * 9)) * 0.07 : 0;
}

function bloat() {
  const group = new THREE.Group();
  const root = pivot(group);
  const skin = std(0x8aa04a), sick = std(0x5a6a2a), pus = basic(0xb8ff4a);
  const belly = add(root, G('sphere', 0.85, 12, 10), skin, 0, 1.05, 0);
  add(root, G('sphere', 0.32, 8, 8), sick, 0, 2.0, 0.15);
  const eye = basic(0xfff04a);
  add(root, G('sphere', 0.06, 6, 6), eye, -0.11, 2.05, 0.43);
  add(root, G('sphere', 0.06, 6, 6), eye, 0.11, 2.05, 0.43);
  for (let i = 0; i < 7; i++) {
    const a = Math.random() * Math.PI * 2, b = Math.random() * 1.2 - 0.3;
    add(belly, G('sphere', 0.1 + Math.random() * 0.08, 6, 6), pus, Math.cos(a) * Math.cos(b) * 0.82, Math.sin(b) * 0.82, Math.sin(a) * Math.cos(b) * 0.82);
  }
  const legL = pivot(root, -0.35, 0.4, 0);
  add(legL, G('box', 0.25, 0.4, 0.25), sick, 0, -0.2, 0);
  const legR = pivot(root, 0.35, 0.4, 0);
  add(legR, G('box', 0.25, 0.4, 0.25), sick, 0, -0.2, 0);
  const armL = pivot(root, -0.85, 1.4, 0);
  add(armL, G('box', 0.16, 0.5, 0.16), skin, 0, -0.25, 0);
  const armR = pivot(root, 0.85, 1.4, 0);
  add(armR, G('box', 0.16, 0.5, 0.16), skin, 0, -0.25, 0);
  return finish({
    group, root, parts: { legL, legR, armL, armR, belly }, mats: [skin, sick], height: 2.3, armBase: -0.3,
    anim: (m, t, moving, atk) => {
      walkAnim(m, t * 0.7, moving, atk);
      const b = 1 + Math.sin(t * 4) * 0.04;
      m.parts.belly.scale.set(b, 1 / b, b);
      m.root.rotation.z = moving ? Math.sin(t * 6) * 0.12 : 0;
    },
  });
}

// ══════════════════ BOSSES ══════════════════
const ABOM_COLORS = { flesh: 0x9a7070, flesh2: 0x7a5050, stitch: 0x2a1a1a, bone: 0xd8d0b8, steel: 0x6a6a70, eye: 0xffe04a, scale: 1.45 };
function abomination(c = ABOM_COLORS) {
  const group = new THREE.Group();
  const root = pivot(group);
  const flesh = std(c.flesh), flesh2 = std(c.flesh2), stitch = std(c.stitch), bone = std(c.bone), steel = std(c.steel, { metalness: 0.7, roughness: 0.4 });
  const body = add(root, G('sphere', 1.3, 12, 10), flesh, 0, 1.9, 0);
  body.scale.set(1.15, 1, 1);
  add(root, G('sphere', 1.0, 12, 10), flesh2, 0, 1.4, 0.45);
  for (let i = 0; i < 5; i++) add(root, G('box', 0.08, 0.7, 0.08), stitch, -0.6 + i * 0.3, 1.9 + (i % 2) * 0.2, 1.2, 0.3, 0, 0.4);
  add(root, G('box', 1.3, 0.07, 0.07), stitch, 0, 2.6, 1.0, 0.4);
  const head = pivot(root, 0, 3.15, 0.4);
  add(head, G('sphere', 0.45, 8, 8), flesh2);
  const eye = basic(c.eye);
  add(head, G('sphere', 0.08, 6, 6), eye, -0.16, 0.08, 0.38);
  add(head, G('sphere', 0.08, 6, 6), eye, 0.16, 0.08, 0.38);
  add(head, G('sphere', 0.06, 6, 6), eye, 0.05, 0.25, 0.36);
  add(head, G('box', 0.3, 0.08, 0.1), basic(0x200808), 0, -0.15, 0.4);
  const armL = pivot(root, -1.35, 2.5, 0);
  add(armL, G('cyl', 0.38, 0.5, 1.8, 8), flesh, 0, -0.9, 0);
  add(armL, G('torus', 0.35, 0.07, 6, 10, Math.PI * 1.4), steel, 0, -2.05, 0.1, 0, Math.PI / 2);
  const armR = pivot(root, 1.35, 2.5, 0);
  add(armR, G('cyl', 0.38, 0.5, 1.8, 8), flesh, 0, -0.9, 0);
  add(armR, G('box', 0.12, 1.0, 0.8), steel, 0, -2.1, 0.3);
  const legL = pivot(root, -0.6, 0.8, 0);
  add(legL, G('cyl', 0.35, 0.3, 0.8, 8), flesh2, 0, -0.4, 0);
  const legR = pivot(root, 0.6, 0.8, 0);
  add(legR, G('cyl', 0.35, 0.3, 0.8, 8), flesh2, 0, -0.4, 0);
  for (let i = 0; i < 4; i++) add(root, G('cone', 0.1, 0.5, 4), bone, -0.6 + i * 0.4, 2.9, -0.9, -0.6);
  if (c.horns) for (const sx of [-1, 1]) add(head, G('cone', 0.12, 0.7, 5), bone, sx * 0.32, 0.35, 0, 0, 0, -sx * 0.7);
  group.scale.setScalar(c.scale);
  return finish({
    group, root, parts: { armL, armR, legL, legR, head }, mats: [flesh, flesh2, steel], height: 5.2 * (c.scale / 1.45), scale: c.scale, armBase: 0,
    anim: (m, t, moving, atk) => {
      walkAnim(m, t * 0.55, moving, 0);
      m.parts.armL.rotation.x = -atk * 2.4 + (moving ? Math.sin(t * 5) * 0.3 : 0);
      m.parts.armR.rotation.x = -atk * 2.4 - (moving ? Math.sin(t * 5) * 0.3 : 0);
      m.root.rotation.z = moving ? Math.sin(t * 5) * 0.06 : 0;
    },
  });
}

const DRAGON_COLORS = { bone: 0xd8ceb4, dark: 0x3a2a2a, membrane: 0x4a2a3a, eye: 0x7aff5a, glow: 0xff7a2a };
function boneDragon(c = DRAGON_COLORS) {
  const group = new THREE.Group();
  const root = pivot(group);
  const bone = std(c.bone, c.emissive ? { emissive: c.emissive, emissiveIntensity: 0.35 } : {}), dark = std(c.dark);
  const membrane = std(c.membrane, { transparent: true, opacity: 0.8, side: THREE.DoubleSide });
  const body = add(root, G('sphere', 0.9, 10, 8), bone, 0, 0, 0);
  body.scale.set(1, 0.8, 1.8);
  for (let i = 0; i < 4; i++) add(root, G('torus', 0.75, 0.06, 5, 10, Math.PI), dark, 0, 0, -0.9 + i * 0.5, 0, 0, Math.PI);
  const necks = [[0, 0.45, 1.6], [0, 0.85, 2.2], [0, 1.15, 2.75]];
  for (const [x, y, z] of necks) add(root, G('sphere', 0.33, 8, 6), bone, x, y, z);
  const head = pivot(root, 0, 1.25, 3.25);
  add(head, G('box', 0.6, 0.45, 0.95), bone, 0, 0, 0.2);
  const jaw = pivot(head, 0, -0.2, -0.15);
  add(jaw, G('box', 0.5, 0.15, 0.9), bone, 0, -0.05, 0.4);
  add(head, G('cone', 0.08, 0.7, 5), dark, -0.22, 0.35, -0.3, -1.0);
  add(head, G('cone', 0.08, 0.7, 5), dark, 0.22, 0.35, -0.3, -1.0);
  const eye = basic(c.eye);
  add(head, G('sphere', 0.08, 6, 6), eye, -0.2, 0.12, 0.5);
  add(head, G('sphere', 0.08, 6, 6), eye, 0.2, 0.12, 0.5);
  const gl = makeGlow(c.glow, 1.8, 0.7);
  gl.position.set(0, -0.1, 0.8);
  head.add(gl);
  const wings = [];
  for (const s of [-1, 1]) {
    const w = pivot(root, s * 0.6, 0.45, 0.3);
    add(w, G('box', 3.2, 0.12, 0.12), bone, s * 1.6, 0, 0);
    add(w, G('box', 0.08, 0.08, 1.8), bone, s * 1.2, 0, -0.9, 0, s * 0.3);
    add(w, G('box', 0.08, 0.08, 1.8), bone, s * 2.6, 0, -0.9, 0, s * 0.5);
    const mem = add(w, G('plane', 3.2, 1.9), membrane, s * 1.6, -0.02, -0.95, -Math.PI / 2);
    mem.castShadow = true;
    wings.push(w);
  }
  const tail = [];
  let parent = root;
  for (let i = 0; i < 5; i++) {
    const seg = pivot(parent, 0, 0, i === 0 ? -1.6 : -0.6);
    add(seg, G('sphere', 0.32 - i * 0.05, 6, 6), bone);
    add(seg, G('cone', 0.06, 0.3, 4), dark, 0, 0.3 - i * 0.04, 0);
    tail.push(seg);
    parent = seg;
  }
  for (const [x, z] of [[-0.5, 0.8], [0.5, 0.8], [-0.5, -0.8], [0.5, -0.8]]) add(root, G('box', 0.15, 0.7, 0.15), bone, x, -0.6, z);
  group.scale.setScalar(1.3);
  return finish({
    group, root, parts: { head, jaw, wings, tail }, mats: [bone, dark, membrane], height: 3.5, scale: 1.3, baseY: 0,
    anim: (m, t, moving, atk) => {
      const f = Math.sin(t * 4.5);
      m.parts.wings[0].rotation.z = f * 0.55;
      m.parts.wings[1].rotation.z = -f * 0.55;
      m.parts.tail.forEach((s, i) => { s.rotation.y = Math.sin(t * 2.5 - i * 0.6) * 0.25; });
      m.parts.jaw.rotation.x = 0.1 + atk * 0.6;
      m.root.position.y = Math.sin(t * 2) * 0.2;
    },
  });
}


// ══════════════════ CAMPAIGN MONSTERS ══════════════════
// Slimes: a squashy translucent blob with eyes. `size` scales the whole thing.
const SLIMES = {
  slime_green: { color: 0x5ad84a, core: 0x2a8a2a, size: 1 },
  slime_blue: { color: 0x4aa8ff, core: 0x1a5aaa, size: 0.85 },
  slime_red: { color: 0xff4a3a, core: 0x9a1a1a, size: 1.15, spikes: true },
  slime_poison: { color: 0xa64aff, core: 0x5a1a9a, size: 1, drip: 0x9aff3a },
  slime_giant: { color: 0x5ad84a, core: 0x2a7a2a, size: 2.8 },
  slime_king: { color: 0x3ac86a, core: 0x1a6a3a, size: 3.6, crown: true },
};
function slime(o) {
  const group = new THREE.Group();
  const root = pivot(group);
  const gel = std(o.color, { flatShading: false, roughness: 0.18, transparent: true, opacity: 0.84, emissive: o.color, emissiveIntensity: 0.18 });
  const core = std(o.core, { flatShading: false, roughness: 0.5 });
  const blob = pivot(root, 0, 0, 0);
  const body = add(blob, G('sphere', 0.7, 16, 12), gel, 0, 0.55, 0);
  body.scale.set(1, 0.8, 1);
  add(blob, G('sphere', 0.3, 10, 8), core, 0.1, 0.45, -0.1);
  const white = basic(0xffffff), black = basic(0x101010);
  for (const sx of [-1, 1]) {
    add(blob, G('sphere', 0.14, 10, 8), white, sx * 0.24, 0.78, 0.5);
    add(blob, G('sphere', 0.07, 8, 6), black, sx * 0.24, 0.78, 0.62);
  }
  add(blob, G('box', 0.26, 0.05, 0.05), black, 0, 0.56, 0.66);
  if (o.spikes) for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    add(blob, G('cone', 0.1, 0.35, 5), core, Math.cos(a) * 0.45, 0.95, Math.sin(a) * 0.45, Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
  }
  if (o.drip) for (let i = 0; i < 4; i++) add(blob, G('sphere', 0.08, 6, 6), basic(o.drip), (Math.random() - 0.5) * 0.9, 0.3 + Math.random() * 0.5, 0.45);
  if (o.crown) {
    const gold = std(0xe8b84a, { metalness: 0.8, roughness: 0.3, emissive: 0x3a2400 });
    const cr = pivot(blob, 0, 1.08, 0);
    add(cr, G('torus', 0.3, 0.05, 6, 16), gold, 0, 0, 0, Math.PI / 2);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; add(cr, G('cone', 0.07, 0.3, 4), gold, Math.cos(a) * 0.3, 0.15, Math.sin(a) * 0.3); }
    add(cr, G('oct', 0.08, 0), basic(0xff4a8a), 0, 0.05, 0.32);
  }
  group.scale.setScalar(o.size);
  return finish({
    group, root, parts: { blob, body }, mats: [gel, core], height: 1.15 * o.size, scale: o.size,
    anim: (m, t, moving, atk) => {
      const P = m.parts;
      const hop = moving ? Math.abs(Math.sin(t * 5)) : 0;
      const sq = moving ? Math.cos(t * 10) * 0.14 : Math.sin(t * 3) * 0.05;
      P.blob.scale.set(1 + sq - atk * 0.2, 1 - sq + atk * 0.45, 1 + sq - atk * 0.2);
      P.blob.position.y = hop * 0.35 + atk * 0.2;
      P.blob.position.z = atk * 0.35;
    },
  });
}

// Hounds / wolves: low quadruped with a long snout and a tail.
const HOUNDS = {
  flame_hound: { fur: 0x4a1a12, belly: 0x2a0a08, glow: 0xff7a2a, eye: 0xffd04a, size: 1 },
  ice_wolf: { fur: 0xd8e6f0, belly: 0x9ab0c4, glow: 0x7ad8ff, eye: 0x7ad8ff, size: 1.05 },
};
function hound(o) {
  const group = new THREE.Group();
  const root = pivot(group);
  const fur = std(o.fur), belly = std(o.belly), glow = basic(o.glow);
  const torso = pivot(root, 0, 0.95, 0);
  add(torso, G('box', 0.6, 0.55, 1.4), fur);
  add(torso, G('box', 0.5, 0.25, 1.1), belly, 0, -0.25, 0);
  const head = pivot(torso, 0, 0.25, 0.75);
  add(head, G('box', 0.45, 0.42, 0.5), fur, 0, 0, 0.1);
  add(head, G('box', 0.28, 0.24, 0.42), belly, 0, -0.07, 0.5);
  for (const sx of [-1, 1]) {
    add(head, G('cone', 0.09, 0.28, 4), fur, sx * 0.15, 0.3, 0.0);
    add(head, G('sphere', 0.05, 6, 6), basic(o.eye), sx * 0.13, 0.08, 0.36);
  }
  // fiery / icy mane
  for (let i = 0; i < 5; i++) add(torso, G('cone', 0.08, 0.35, 4), glow, 0, 0.35, 0.45 - i * 0.22, -0.5);
  const legs = [];
  for (const [x, z] of [[-0.22, 0.5], [0.22, 0.5], [-0.22, -0.5], [0.22, -0.5]]) {
    const l = pivot(root, x, 0.8, z);
    add(l, G('box', 0.16, 0.8, 0.18), fur, 0, -0.4, 0);
    legs.push(l);
  }
  const tail = pivot(torso, 0, 0.15, -0.7);
  add(tail, G('cone', 0.1, 0.7, 4), glow, 0, 0, -0.35, -Math.PI / 2 - 0.4);
  group.scale.setScalar(o.size);
  return finish({
    group, root, parts: { torso, head, legs, tail }, mats: [fur, belly], height: 1.5 * o.size, scale: o.size,
    anim: (m, t, moving, atk) => {
      const P = m.parts;
      const s = moving ? Math.sin(t * 12) : 0;
      P.legs[0].rotation.x = s * 0.8; P.legs[3].rotation.x = s * 0.8;
      P.legs[1].rotation.x = -s * 0.8; P.legs[2].rotation.x = -s * 0.8;
      P.torso.position.y = 0.95 + (moving ? Math.abs(Math.cos(t * 12)) * 0.08 : Math.sin(t * 2) * 0.02);
      P.torso.rotation.x = -atk * 0.35;
      P.head.rotation.x = -atk * 0.5 + (moving ? 0 : Math.sin(t * 1.5) * 0.06);
      P.tail.rotation.y = Math.sin(t * (moving ? 10 : 3)) * 0.4;
    },
  });
}

// Golems: chunky rock / snow bodies. `glow` adds emissive cracks.
const GOLEMS = {
  lava_golem: { rock: 0x2a2220, rock2: 0x3a2a24, glow: 0xff6a1a, size: 1.25 },
  snow_golem: { rock: 0xe8f0f6, rock2: 0xc8d8e6, glow: 0x7ad8ff, size: 1.3, snow: true },
  giant_blaze: { rock: 0x5a1a08, rock2: 0xff6a1a, glow: 0xffd04a, size: 2.6, blaze: true },
};
function golem(o) {
  const group = new THREE.Group();
  const root = pivot(group);
  const em = o.blaze ? { emissive: 0xff4a0a, emissiveIntensity: 0.9 } : {};
  const rock = std(o.rock, em), rock2 = std(o.rock2, o.blaze ? { emissive: 0xffa03a, emissiveIntensity: 1.2 } : {});
  const glow = basic(o.glow);
  const torso = pivot(root, 0, 1.55, 0);
  const chest = add(torso, G(o.snow ? 'sphere' : 'dodeca', 0.75, o.snow ? 12 : 0, o.snow ? 10 : undefined), rock);
  chest.scale.set(1.15, 1, 0.9);
  add(torso, G(o.snow ? 'sphere' : 'dodeca', 0.5, o.snow ? 10 : 0, o.snow ? 8 : undefined), rock2, 0, -0.55, 0.05);
  const head = pivot(torso, 0, 0.85, 0.15);
  add(head, G(o.snow ? 'sphere' : 'box', o.snow ? 0.38 : 0.55, o.snow ? 10 : 0.5, o.snow ? 8 : 0.5), rock2);
  for (const sx of [-1, 1]) add(head, G('box', 0.1, 0.06, 0.05), glow, sx * 0.14, 0.04, o.snow ? 0.36 : 0.27);
  if (!o.snow) for (let i = 0; i < 6; i++) add(torso, G('box', 0.06, 0.4 + Math.random() * 0.3, 0.04), glow, (Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 0.8, 0.62, 0, 0, (Math.random() - 0.5) * 1.2);
  if (o.blaze) for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    add(torso, G('cone', 0.16, 0.9, 5), glow, Math.cos(a) * 0.45, 0.9 + Math.random() * 0.3, Math.sin(a) * 0.35);
  }
  const arms = [];
  for (const sx of [-1, 1]) {
    const a = pivot(torso, sx * 0.95, 0.35, 0);
    add(a, G(o.snow ? 'sphere' : 'dodeca', 0.32, o.snow ? 8 : 0, o.snow ? 6 : undefined), rock2, 0, -0.1, 0);
    add(a, G('box', 0.42, 0.9, 0.42), rock, 0, -0.65, 0);
    add(a, G(o.snow ? 'sphere' : 'dodeca', 0.36, o.snow ? 8 : 0, o.snow ? 6 : undefined), rock2, 0, -1.2, 0.05);
    arms.push(a);
  }
  const legs = [];
  for (const sx of [-1, 1]) {
    const l = pivot(root, sx * 0.42, 0.85, 0);
    add(l, G('box', 0.42, 0.85, 0.46), rock, 0, -0.42, 0);
    legs.push(l);
  }
  group.scale.setScalar(o.size);
  return finish({
    group, root, parts: { torso, head, arms, legs }, mats: [rock, rock2], height: 2.6 * o.size, scale: o.size,
    anim: (m, t, moving, atk) => {
      const P = m.parts;
      const s = moving ? Math.sin(t * 5) * 0.45 : 0;
      P.legs[0].rotation.x = s; P.legs[1].rotation.x = -s;
      P.arms[0].rotation.x = -s * 0.6 - atk * 2.2; P.arms[1].rotation.x = s * 0.6 - atk * 2.2;
      P.torso.rotation.z = moving ? Math.sin(t * 5) * 0.06 : Math.sin(t * 1.4) * 0.02;
      P.torso.rotation.x = atk * 0.3;
      P.torso.position.y = 1.55 + (moving ? Math.abs(Math.cos(t * 5)) * 0.06 : 0);
    },
  });
}

// Magma Serpent: a coiled body rearing up, segment chain to a fanged head.
function serpent() {
  const group = new THREE.Group();
  const root = pivot(group);
  const scale = std(0x3a1208, { emissive: 0x5a1a00, emissiveIntensity: 0.4 }), belly = std(0xff7a2a, { emissive: 0xff5a0a, emissiveIntensity: 0.7 });
  const glow = basic(0xffd04a);
  // coil on the ground
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    add(root, G('sphere', 0.32, 8, 6), i % 2 ? scale : belly, Math.cos(a) * 0.6, 0.28, Math.sin(a) * 0.6 - 0.2);
  }
  const segs = [];
  let parent = root;
  for (let i = 0; i < 5; i++) {
    const sg = pivot(parent, 0, i === 0 ? 0.45 : 0.42, i === 0 ? 0.3 : 0.08);
    add(sg, G('sphere', 0.3 - i * 0.02, 8, 6), i % 2 ? scale : belly);
    segs.push(sg);
    parent = sg;
  }
  const head = pivot(parent, 0, 0.3, 0.2);
  add(head, G('box', 0.5, 0.3, 0.6), scale, 0, 0, 0.15);
  const jaw = pivot(head, 0, -0.12, -0.05);
  add(jaw, G('box', 0.42, 0.1, 0.5), belly, 0, -0.04, 0.25);
  for (const sx of [-1, 1]) {
    add(head, G('sphere', 0.06, 6, 6), glow, sx * 0.17, 0.1, 0.35);
    add(head, G('cone', 0.06, 0.4, 4), scale, sx * 0.18, 0.2, -0.15, -1.1);
  }
  const fl = makeGlow(0xff7a2a, 1.6, 0.7);
  fl.position.set(0, -0.05, 0.55);
  head.add(fl);
  group.scale.setScalar(1.2);
  return finish({
    group, root, parts: { segs, head, jaw }, mats: [scale, belly], height: 2.9, scale: 1.2,
    anim: (m, t, moving, atk) => {
      const P = m.parts;
      P.segs.forEach((sg, i) => {
        sg.rotation.z = Math.sin(t * (moving ? 6 : 2) - i * 0.7) * (moving ? 0.22 : 0.1);
        sg.rotation.x = -atk * 0.25;
      });
      P.head.rotation.x = atk * 0.4;
      P.jaw.rotation.x = 0.1 + atk * 0.7;
      m.root.rotation.y = moving ? Math.sin(t * 6) * 0.15 : 0;
    },
  });
}

/** Simple two-handed war hammer (Hammer Knight's weapon), handle along +Y. */
export function makeHammer() {
  const g = new THREE.Group();
  const wood = std(0x4a3020), steel = std(0x7a7a88, { metalness: 0.75, roughness: 0.35 }), rune = basic(0x8a5cff);
  add(g, G('cyl', 0.05, 0.06, 1.8, 6), wood, 0, 0.6, 0);
  add(g, G('box', 0.75, 0.38, 0.38), steel, 0, 1.5, 0);
  add(g, G('box', 0.06, 0.2, 0.4), rune, 0.38, 1.5, 0);
  add(g, G('box', 0.06, 0.2, 0.4), rune, -0.38, 1.5, 0);
  g.traverse((o) => { if (o.material) o.material.userData = { shared: false }; });
  return g;
}

const INFERNO = { bone: 0x8a2a14, dark: 0x2a0a06, membrane: 0xc0401a, eye: 0xffd04a, glow: 0xffa03a, emissive: 0x5a1000 };
const YETI = { flesh: 0xe6eef4, flesh2: 0xc6d4e2, stitch: 0x9ab0c8, bone: 0xf4f4f0, steel: 0x8ac8f0, eye: 0x5ad8ff, scale: 1.75, horns: true };

/**
 * Code-built monsters that have no rigged equivalent. They are animated through baked
 * AnimationClips (see animation/ProceduralBake.js), like the rigged characters.
 */
export function makeProceduralModel(kind) {
  switch (kind) {
    case 'bloat': return bloat();
    case 'abomination': return abomination();
    case 'bone_dragon': return boneDragon();
    case 'inferno_dragon': return boneDragon(INFERNO);
    case 'colossal_yeti': return abomination(YETI);
    case 'magma_serpent': return serpent();
    default:
      if (SLIMES[kind]) return slime(SLIMES[kind]);
      if (HOUNDS[kind]) return hound(HOUNDS[kind]);
      if (GOLEMS[kind]) return golem(GOLEMS[kind]);
      throw new Error(`No procedural model "${kind}"`);
  }
}
