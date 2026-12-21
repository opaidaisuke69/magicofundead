import * as THREE from 'three';
import { aimAreaMaterial, aimLaneMaterial } from '../shaders/AimMaterials';

/**
 * Hold-to-aim skill indicator: three pooled ground decals (range ring, area/cone, lane),
 * at most three draw calls and only while a skill key is held. No per-frame allocation.
 *
 * draw() takes a footprint from game/spells.js aimShape():
 *   lane  [length, width]      strip from the caster along the aim
 *   cone  [radius, halfAngle]  fan from the caster
 *   area  [range, radius]      circle at the (range-clamped) cursor + range ring around the caster
 *   self  radius               circle around the caster
 *   chain radius               thin line to the cursor + the target pick-up circle
 */
const GREY = new THREE.Color(0x8a8a96);
const _c = new THREE.Color();

function part(geo, mat, y) {
  const g = new THREE.Group();
  const m = new THREE.Mesh(geo, mat);
  m.rotation.x = Math.PI / 2; // local +y → world +z, so group.rotation.y = atan2(dir.x, dir.z) aims it
  m.frustumCulled = false;
  m.renderOrder = 2;
  g.add(m);
  g.position.y = y;
  g.visible = false;
  return { g, m, u: mat.userData.u };
}

export class AimIndicator {
  constructor(scene) {
    const disc = new THREE.CircleGeometry(1, 72);
    const strip = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
    this.range = part(disc, aimAreaMaterial(), 0.04);
    this.range.u.uFill.value = 0;
    this.range.u.uPulse.value = 0;
    this.area = part(disc, aimAreaMaterial(), 0.05);
    this.lane = part(strip, aimLaneMaterial(), 0.055);
    this.root = new THREE.Group();
    this.root.add(this.range.g, this.area.g, this.lane.g);
    scene.add(this.root);
    this.k = 0; // show-in ramp
    this.shown = false;
  }

  hide() {
    if (!this.shown) return;
    this.shown = false;
    this.k = 0;
    this.range.g.visible = this.area.g.visible = this.lane.g.visible = false;
  }

  draw(sh, color, ready, from, dir, target, dt) {
    this.shown = true;
    this.k = Math.min(1, this.k + dt * 9);
    const pop = 0.82 + 0.18 * (1 - (1 - this.k) ** 3);
    _c.set(color);
    if (!ready) _c.lerp(GREY, 0.7);
    const op = this.k * (ready ? 1 : 0.55);
    const yaw = Math.atan2(dir.x, dir.z);
    const { range, area, lane } = this;
    range.g.visible = area.g.visible = lane.g.visible = false;

    const showArea = (x, z, r, half = Math.PI) => {
      area.g.visible = true;
      area.g.position.set(x, area.g.position.y, z);
      area.g.rotation.y = yaw;
      area.m.scale.setScalar(r * pop);
      area.u.uRadius.value = r;
      area.u.uFill.value = 0.1 * Math.min(1, 7 / r); // screen-sized circles: rim only, no wash
      area.u.uHalf.value = half;
      area.u.uColor.value.copy(_c).multiplyScalar(1.5);
      area.u.uOpacity.value = op;
    };
    const showLane = (len, w) => {
      lane.g.visible = true;
      lane.g.position.set(from.x, lane.g.position.y, from.z);
      lane.g.rotation.y = yaw;
      lane.m.scale.set(w, Math.max(0.01, len * pop), 1);
      lane.u.uSize.value.set(w, len * pop);
      lane.u.uColor.value.copy(_c).multiplyScalar(1.5);
      lane.u.uOpacity.value = op;
    };

    if (sh.lane) showLane(sh.lane[0], sh.lane[1]);
    else if (sh.cone) showArea(from.x, from.z, sh.cone[0], sh.cone[1]);
    else if (sh.self) showArea(from.x, from.z, sh.self);
    else if (sh.chain) {
      showLane(Math.max(0.5, Math.hypot(target.x - from.x, target.z - from.z) - sh.chain * 0.3), 0.32);
      showArea(target.x, target.z, sh.chain);
    } else if (sh.area) {
      range.g.visible = true;
      range.g.position.set(from.x, range.g.position.y, from.z);
      range.m.scale.setScalar(sh.area[0]);
      range.u.uRadius.value = sh.area[0];
      range.u.uColor.value.copy(_c);
      range.u.uOpacity.value = op * 0.45;
      showArea(target.x, target.z, sh.area[1]);
    }
  }

  dispose() {
    this.root.removeFromParent();
    for (const p of [this.range, this.area, this.lane]) p.m.material.dispose();
    this.range.m.geometry.dispose();
    this.lane.m.geometry.dispose();
  }
}
