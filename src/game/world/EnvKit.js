import * as THREE from 'three';
import { Assets } from '../../assets/AssetLoader';

/**
 * Instanced placement of KayKit environment models (public/models/env/<kit>.glb, built by
 * tools/build-env.mjs). Every placement of a model shares one InstancedMesh per sub-mesh, so a
 * whole dungeon costs one draw call per distinct model.
 *
 * Each kit's material is cloned once per world with a "weather" shader: a multiply tint, and a
 * colour that settles on upward-facing surfaces (snow in the Frozen Kingdom, ash in the
 * Volcanic Wasteland, moss in the forest).
 */
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const _e = new THREE.Euler();
const _c = new THREE.Color();

const templates = new Map(); // "kit/name" -> [{ geometry, material, matrix }]

function template(kit, name) {
  const key = `${kit}/${name}`;
  if (templates.has(key)) return templates.get(key);
  const scene = Assets.env[kit];
  const node = scene?.getObjectByName(`env_${name}`);
  if (!node) { console.warn(`EnvKit: no model "${key}"`); templates.set(key, null); return null; }
  node.updateWorldMatrix(true, true);
  const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
  const parts = [];
  node.traverse((o) => {
    if (!o.isMesh) return;
    parts.push({ geometry: o.geometry, material: o.material, matrix: new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld) });
  });
  templates.set(key, parts);
  return parts;
}

/** Height of a model (local units), for stacking / scaling decisions. */
export function modelBox(kit, name) {
  const parts = template(kit, name);
  const box = new THREE.Box3();
  if (!parts) return box;
  for (const p of parts) {
    if (!p.geometry.boundingBox) p.geometry.computeBoundingBox();
    box.union(p.geometry.boundingBox.clone().applyMatrix4(p.matrix));
  }
  return box;
}

function weatherMaterial(src, w) {
  const m = src.clone();
  m.userData = { shared: false };
  m.flatShading = false;
  const u = {
    uTint: { value: new THREE.Color(w.tint ?? 0xffffff) },
    uTop: { value: new THREE.Color(w.top ?? 0xffffff) },
    uTopAmt: { value: w.topAmt ?? 0 },
  };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vUpW;')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        #ifdef USE_INSTANCING
          vUpW = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal).y;
        #else
          vUpW = normalize(mat3(modelMatrix) * objectNormal).y;
        #endif`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vUpW;\nuniform vec3 uTint; uniform vec3 uTop; uniform float uTopAmt;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb *= uTint;
        diffuseColor.rgb = mix(diffuseColor.rgb, uTop, uTopAmt * smoothstep(0.35, 0.75, vUpW));`);
  };
  m.customProgramCacheKey = () => 'envWeather';
  return m;
}

export class EnvBuilder {
  /** weather: { [kit]: { tint, top, topAmt } } */
  constructor(scene, weather = {}) {
    this.scene = scene;
    this.weather = weather;
    this.mats = new Map(); // source material -> weather clone (per kit)
    this.batches = new Map(); // "kit/name" -> { parts, items: [{matrix, color}] }
    this.meshes = [];
  }

  material(kit, src) {
    const key = `${kit}|${src.uuid}`;
    if (!this.mats.has(key)) this.mats.set(key, weatherMaterial(src, this.weather[kit] || {}));
    return this.mats.get(key);
  }

  /**
   * Places a model. o: { rot (y radians), scale (number or [x,y,z]), color (hex tint per instance),
   * tilt ([x,z] radians), y }
   */
  add(kit, name, x, z, o = {}) {
    const key = `${kit}/${name}`;
    let b = this.batches.get(key);
    if (!b) {
      const parts = template(kit, name);
      if (!parts) return false;
      b = { kit, parts, items: [] };
      this.batches.set(key, b);
    }
    const s = o.scale ?? 1;
    if (Array.isArray(s)) _s.set(s[0], s[1], s[2]); else _s.setScalar(s);
    _e.set(o.tilt?.[0] || 0, o.rot || 0, o.tilt?.[1] || 0, 'YXZ');
    _q.setFromEuler(_e);
    _p.set(x, o.y || 0, z);
    b.items.push({ matrix: new THREE.Matrix4().compose(_p, _q, _s), color: o.color ?? 0xffffff });
    return true;
  }

  /**
   * Creates the InstancedMeshes and adds them to the scene. Placements are split into square
   * chunks (one InstancedMesh per model part per chunk) so frustum culling, for the camera and
   * for the shadow pass, skips the parts of a big dungeon that are off screen.
   */
  build(chunk = 40) {
    for (const b of this.batches.values()) {
      const groups = new Map();
      for (const it of b.items) {
        const e = it.matrix.elements;
        const key = `${Math.floor(e[12] / chunk)},${Math.floor(e[14] / chunk)}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(it);
      }
      for (const items of groups.values()) this.buildGroup(b, items);
    }
    return this;
  }

  buildGroup(b, items) {
    for (const part of b.parts) {
      const im = new THREE.InstancedMesh(part.geometry, this.material(b.kit, part.material), items.length);
      items.forEach((it, i) => {
        im.setMatrixAt(i, _m.multiplyMatrices(it.matrix, part.matrix));
        im.setColorAt(i, _c.setHex(it.color));
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.castShadow = true;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      im.userData.envBatch = true;
      this.scene.add(im);
      this.meshes.push(im);
    }
  }

  dispose() {
    for (const im of this.meshes) { this.scene.remove(im); im.dispose(); }
    for (const m of this.mats.values()) m.dispose();
    this.meshes = [];
  }
}
