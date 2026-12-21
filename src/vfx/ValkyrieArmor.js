import * as THREE from 'three';
import { Assets } from '../assets/AssetLoader';
import { waterArmorMaterial, waterFlowMaterial } from '../shaders/WaterMaterials';

/*
 * TIDAL VALKYRIE ARMOUR (Water Union).
 * KayKit's Knight (CC0, same rig as the player) is worn over the mage: its skinned body parts
 * are re-bound to the PLAYER's own skeleton (bones matched by name), its helmet / cape / sword /
 * shield are re-parented to the player's matching bones. So the player's animator, facing, lift
 * and hit reactions drive the armour for free (no second skeleton, no animation copying).
 *
 *   show(dur)  armour forms bottom-up out of water (waterArmorMaterial uReveal 0 -> 1);
 *              the mage's own meshes are hidden as it begins
 *   hide(dur)  the armour melts away top-down; the mage's meshes come back when it is gone
 *   update(dt, camera) every frame while it exists
 */

const ITEMS = [
  ['Knight_Helmet', 'head'],
  ['Knight_Cape', 'chest'],
  ['1H_Sword', 'handslotr'],
  ['Round_Shield', 'handslotl'],
];

export class ValkyrieArmor {
  constructor(ch, { exclude } = {}) {
    this.ch = ch;
    this.exclude = exclude || null;
    this.reveal = 0;
    this.target = 0;
    this.speed = 1;
    this.parts = [];
    this.mats = new Map();
    this.hidden = [];
    this.onHidden = null;

    const bones = new Map();
    ch.model.traverse((o) => { if (o.isBone) bones.set(o.name, o); });
    const { scene } = Assets.character('knight');
    scene.updateMatrixWorld(true);

    // where the player's own skinned body lives (armour body parts go next to it)
    let bodyParent = null;
    ch.model.traverse((o) => { if (!bodyParent && o.isSkinnedMesh && !this.isExcluded(o)) bodyParent = o.parent; });
    bodyParent ||= ch.model;

    scene.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const sk = o.skeleton;
      const nb = sk.bones.map((b) => bones.get(b.name));
      if (nb.some((b) => !b)) return;
      const skel = new THREE.Skeleton(nb, sk.boneInverses.map((m) => m.clone()));
      const mesh = new THREE.SkinnedMesh(o.geometry, this.armorMat(o.material));
      mesh.position.copy(o.position);
      mesh.quaternion.copy(o.quaternion);
      mesh.scale.copy(o.scale);
      mesh.bind(skel, o.bindMatrix.clone());
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.visible = false;
      bodyParent.add(mesh);
      this.parts.push(mesh);
    });

    for (const [name, boneName] of ITEMS) {
      const src = scene.getObjectByName(name);
      const bone = bones.get(boneName);
      if (!src || !bone) continue;
      const item = src.clone(true);
      item.traverse((m) => {
        if (!m.isMesh) return;
        m.material = this.armorMat(m.material);
        m.castShadow = true;
        m.frustumCulled = false;
      });
      item.visible = false;
      bone.add(item);
      this.parts.push(item);
      if (name === '1H_Sword') this.sword = item;
      if (name === 'Round_Shield') this.shield = item;
    }

    // the blade is sheathed in pressurized water (a glowing, flowing overlay)
    if (this.sword) {
      this.bladeMat = waterFlowMaterial({ color: 0x6ae0ff, foam: 0xe8fbff, intensity: 1.2, foamIntensity: 2.2, opacity: 0, speed: 2.5, tile: [1, 4], fresnel: 1.5 });
      this.blade = [];
      const meshes = [];
      this.sword.traverse((m) => { if (m.isMesh) meshes.push(m); }); // collect first: we add children below
      for (const m of meshes) {
        const o = new THREE.Mesh(m.geometry, this.bladeMat);
        o.scale.setScalar(1.12);
        o.renderOrder = 3;
        m.add(o);
        this.blade.push(o);
      }
    }
  }

  isExcluded(o) {
    if (!this.exclude) return false;
    for (let p = o; p; p = p.parent) if (p === this.exclude) return true;
    return false;
  }

  armorMat(src) {
    if (!this.mats.has(src)) this.mats.set(src, waterArmorMaterial(src));
    return this.mats.get(src);
  }

  /** Begin forming the armour over `dur` seconds. */
  show(dur = 0.8) {
    // the mage's own body / hat / gear vanish under the water
    if (!this.hidden.length) {
      this.ch.model.traverse((o) => {
        if (!o.isMesh || !o.visible || this.isExcluded(o) || this.parts.some((p) => p === o || isDescendant(o, p))) return;
        o.visible = false;
        this.hidden.push(o);
      });
    }
    for (const p of this.parts) p.visible = true;
    this.target = 1;
    this.speed = 1 / Math.max(0.01, dur);
  }

  /** Melt the armour away over `dur` seconds, then give the mage back. */
  hide(dur = 0.6, onHidden) {
    this.target = 0;
    this.speed = 1 / Math.max(0.01, dur);
    this.onHidden = onHidden || null;
  }

  get active() { return this.reveal > 0 || this.target > 0; }

  update(dt, camera) {
    const prev = this.reveal;
    this.reveal += Math.sign(this.target - this.reveal) * Math.min(Math.abs(this.target - this.reveal), dt * this.speed);
    const ch = this.ch;
    const feet = ch.group.position.y;
    for (const m of this.mats.values()) {
      const u = m.userData.u;
      u.uReveal.value = this.reveal;
      u.uFeet.value = feet;
      u.uHead.value = feet + ch.height + 0.35;
      u.uInvView.value.copy(camera.matrixWorld);
    }
    if (this.bladeMat) this.bladeMat.userData.u.uOpacity.value = Math.max(0, (this.reveal - 0.6) / 0.4) * 0.9;
    if (prev > 0 && this.reveal <= 0 && this.target <= 0) this.restore();
  }

  restore() {
    for (const p of this.parts) p.visible = false;
    for (const o of this.hidden) o.visible = true;
    this.hidden = [];
    const cb = this.onHidden;
    this.onHidden = null;
    cb?.();
  }

  dispose() {
    this.restore();
    for (const p of this.parts) {
      p.parent?.remove(p);
      if (p.isSkinnedMesh) p.skeleton.dispose();
    }
    for (const m of this.mats.values()) m.dispose();
    this.bladeMat?.dispose();
    this.parts = [];
    this.mats.clear();
  }
}

function isDescendant(o, root) {
  for (let p = o.parent; p; p = p.parent) if (p === root) return true;
  return false;
}
