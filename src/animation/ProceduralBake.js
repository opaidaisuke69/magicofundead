import * as THREE from 'three';
import { ClipLibrary } from './ClipLibrary';

/**
 * Turns code-driven animation functions into real AnimationClips so procedural models
 * (Plague Bloat, Abomination, Dracolich) use the same Animator / crossfade / event system
 * as rigged characters.
 *
 * `sample(model, t)` poses the model at time t. Every named node is sampled; only nodes
 * that actually move get tracks. Node names must be deterministic per model type, so clips
 * baked once can bind to every later instance.
 */
export function nameNodes(root, prefix = 'n') {
  let i = 0;
  root.traverse((o) => { if (!o.name) o.name = `${prefix}${i++}`; });
}

export function bakeClip(model, name, duration, sample, fps = 30) {
  const nodes = [];
  model.group.traverse((o) => { if (o !== model.group) nodes.push(o); });
  const rest = nodes.map((o) => ({ p: o.position.clone(), q: o.quaternion.clone(), s: o.scale.clone() }));
  const frames = Math.max(2, Math.round(duration * fps) + 1);
  const times = new Float32Array(frames);
  const data = nodes.map(() => ({ p: [], q: [], s: [] }));
  for (let f = 0; f < frames; f++) {
    const t = (f / (frames - 1)) * duration;
    times[f] = t;
    nodes.forEach((o, i) => { o.position.copy(rest[i].p); o.quaternion.copy(rest[i].q); o.scale.copy(rest[i].s); });
    sample(model, t);
    nodes.forEach((o, i) => {
      data[i].p.push(...o.position.toArray());
      data[i].q.push(...o.quaternion.toArray());
      data[i].s.push(...o.scale.toArray());
    });
  }
  nodes.forEach((o, i) => { o.position.copy(rest[i].p); o.quaternion.copy(rest[i].q); o.scale.copy(rest[i].s); });

  const varies = (arr, stride) => {
    for (let k = stride; k < arr.length; k++) if (Math.abs(arr[k] - arr[k % stride]) > 1e-4) return true;
    return false;
  };
  const tracks = [];
  nodes.forEach((o, i) => {
    const d = data[i];
    if (varies(d.q, 4)) tracks.push(new THREE.QuaternionKeyframeTrack(`${o.name}.quaternion`, times, d.q));
    if (varies(d.p, 3)) tracks.push(new THREE.VectorKeyframeTrack(`${o.name}.position`, times, d.p));
    if (varies(d.s, 3)) tracks.push(new THREE.VectorKeyframeTrack(`${o.name}.scale`, times, d.s));
  });
  return new THREE.AnimationClip(name, duration, tracks);
}

const cache = new Map();
/**
 * Bakes (once per model type) idle / walk / attack clips from a procedural model's
 * `anim(model, t, moving, attack01)` function. Returns a ClipLibrary.
 */
export function proceduralClips(type, makeModel, { loops = {}, attack = 0.7 } = {}) {
  if (cache.has(type)) return cache.get(type);
  const m = makeModel();
  nameNodes(m.group);
  const lib = new ClipLibrary([
    bakeClip(m, 'idle', loops.idle ?? Math.PI * 2, (mm, t) => mm.anim(mm, t, false, 0)),
    bakeClip(m, 'walk', loops.walk ?? Math.PI * 2, (mm, t) => mm.anim(mm, t, true, 0)),
    bakeClip(m, 'attack', attack, (mm, t) => mm.anim(mm, t, false, Math.sin((t / attack) * Math.PI))),
  ]);
  cache.set(type, lib);
  return lib;
}
