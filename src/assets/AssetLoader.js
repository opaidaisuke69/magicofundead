import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { ClipLibrary } from '../animation/ClipLibrary';

// Models are built by `npm run assets` (tools/build-assets.mjs) into public/models.
const BASE = import.meta.env.BASE_URL;
const MANIFEST = {
  characters: {
    mage: 'models/characters/mage.glb',
    rogue: 'models/characters/rogue.glb', // girl player body
    knight: 'models/characters/knight.glb', // Water Union: Tidal Valkyrie armour; Death Knight
    barbarian: 'models/characters/barbarian.glb', // goblin warriors, Goblin Chief, Frost Giant
    skeleton_minion: 'models/characters/skeleton_minion.glb',
    skeleton_warrior: 'models/characters/skeleton_warrior.glb',
    skeleton_rogue: 'models/characters/skeleton_rogue.glb',
    skeleton_mage: 'models/characters/skeleton_mage.glb',
    golem: 'models/characters/golem.glb', // Molten Vanguard summon (CC0 Grab3D stone golem)
  },
  weapons: {
    staff: 'models/weapons/Skeleton_Staff.glb',
    blade: 'models/weapons/Skeleton_Blade.glb',
    crossbow: 'models/weapons/Skeleton_Crossbow.glb',
    shield: 'models/weapons/Skeleton_Shield_Large_A.glb',
  },
  clips: 'models/animations/rig_clips.glb',
  // KayKit environment kits for the campaign dungeons (tools/build-env.mjs): one node per model
  env: {
    dungeon: 'models/env/dungeon.glb',
    halloween: 'models/env/halloween.glb',
    hexagon: 'models/env/hexagon.glb',
  },
};

let loader = null;
function getLoader() {
  if (loader) return loader;
  // three r187 bundles the Draco decoder (emitted as hashed assets); it is only fetched if a
  // Draco-compressed file is actually loaded. Our own models use Meshopt (smaller decoder).
  const draco = new DRACOLoader();
  loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  loader.setMeshoptDecoder(MeshoptDecoder);
  return loader;
}

/** Marks template resources so engine/level disposal never frees them. */
function markShared(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.userData.shared = true;
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.userData.shared = true; });
    if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; }
  });
}

function measureHeight(scene) {
  scene.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(scene, true);
  return box.max.y - box.min.y;
}

export const Assets = {
  ready: false,
  characters: {}, // name -> { scene, height }
  weapons: {},
  env: {}, // kit -> gltf scene (children = named models)
  clips: null, // ClipLibrary for the shared KayKit rig
  _promise: null,

  /** Loads everything once. `onProgress(0..1)`. */
  load(onProgress) {
    if (this._promise) return this._promise;
    const jobs = [
      ...Object.entries(MANIFEST.characters).map(([k, url]) => ['characters', k, url]),
      ...Object.entries(MANIFEST.weapons).map(([k, url]) => ['weapons', k, url]),
      ...Object.entries(MANIFEST.env).map(([k, url]) => ['env', k, url]),
      ['clips', 'rig', MANIFEST.clips],
    ];
    let done = 0;
    const gl = getLoader();
    this._promise = Promise.all(jobs.map(async ([kind, key, url]) => {
      const gltf = await gl.loadAsync(BASE + url);
      if (kind === 'clips') {
        this.clips = new ClipLibrary(gltf.animations);
      } else if (kind === 'env') {
        markShared(gltf.scene);
        this.env[key] = gltf.scene;
      } else {
        markShared(gltf.scene);
        this[kind][key] = { scene: gltf.scene, height: kind === 'characters' ? measureHeight(gltf.scene) : 0, animations: gltf.animations };
      }
      done++;
      onProgress?.(done / jobs.length);
    })).then(() => { this.ready = true; });
    return this._promise;
  },

  /** Deep clone of a rigged character (own skeleton, shared geometry). */
  character(name) {
    const t = this.characters[name];
    if (!t) throw new Error(`Unknown character ${name}`);
    const scene = SkeletonUtils.clone(t.scene);
    // SkeletonUtils.clone gives every SkinnedMesh its own Skeleton; meshes of one skin
    // (body + glowing eyes) share a single one again -> one bone update & bone texture.
    const shared = new Map();
    scene.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const key = o.skeleton.bones[0];
      const sk = shared.get(key);
      if (sk && sk.bones.length === o.skeleton.bones.length) o.bind(sk, o.bindMatrix);
      else shared.set(key, o.skeleton);
    });
    return { scene, height: t.height, animations: t.animations };
  },

  weapon(name) {
    return this.weapons[name].scene.clone(true);
  },
};
