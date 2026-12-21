import * as THREE from 'three';
import { buildArena } from '../arena';
import { ARENA_R } from '../../data';

/** Endless Mode's round graveyard arena, behind the same "world" interface as Dungeon. */
export class ArenaWorld {
  constructor(g, theme) {
    this.g = g;
    const a = buildArena(g.scene, theme);
    this.braziers = a.braziers;
    this.runes = a.runes;
    this._dispose = a.dispose;
  }

  inside(pos, margin = 0) { return Math.hypot(pos.x, pos.z) < ARENA_R - margin; }

  clamp(pos, r) {
    const max = ARENA_R - Math.max(0.5, r + 0.45);
    const d = Math.hypot(pos.x, pos.z);
    if (d > max) { pos.x *= max / d; pos.z *= max / d; }
    return pos;
  }

  clampAim(v) {
    const d = Math.hypot(v.x, v.z);
    if (d > ARENA_R - 1) v.multiplyScalar((ARENA_R - 1) / d);
    return v;
  }

  spawnPoint(minDist = 15) {
    const p = this.g.player.pos;
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.sqrt(Math.random()) * (ARENA_R - 3);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (Math.hypot(x - p.x, z - p.z) >= minDist) return new THREE.Vector3(x, 0, z);
    }
    const a = Math.atan2(-p.z, -p.x);
    return new THREE.Vector3(Math.cos(a) * (ARENA_R - 3), 0, Math.sin(a) * (ARENA_R - 3));
  }

  update() {}

  dispose() { this._dispose(); }
}
