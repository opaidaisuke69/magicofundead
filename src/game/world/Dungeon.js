import * as THREE from 'three';
import { generateLayout, CELL } from './layout';
import { RECIPES } from './decor';
import { EnvBuilder, modelBox } from './EnvKit';
import { poolMaterial, frozenLakeMaterial, crystalCluster, campfire, portalMaterial, worldTime } from './props';
import { G, makeGlow, pillarFx, ringFx } from '../fx';
import { spawnEnemy } from '../enemies';
import { spawnBoss } from '../bosses';
import { BOSS_DEFS } from '../../data';

/**
 * A campaign level: a generated dungeon map (see layout.js) dressed with KayKit pieces by the
 * dungeon's recipe (decor.js). The player spawns in the start room; the end room holds a sealed
 * portal. Completing the level's task (slay / relics / shrines / boss) opens it, and stepping
 * into the open portal clears the level.
 *
 * Also the "world" the Engine asks about space: inside / clamp / clampAim / spawnPoint / steer.
 */
const PAD = 0.45; // walls sit on cell edges: blocked cells collide this much bigger
const LIGHTS = 4; // pooled point lights, moved to the light sources nearest the player
const MAP_PX = 4; // minimap pixels per cell
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const N8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const _v = new THREE.Vector3();
const _c = new THREE.Color();

const TASK_TEXT = {
  slay: (n) => `Banish ${n} monsters`,
  relics: (n, d) => `Collect ${n} ${d.relic.name}s`,
  shrines: (n, d) => `Activate ${n} ${d.shrine.name}s`,
  boss: (n, d, info) => `Defeat ${BOSS_DEFS[info.boss || info.mini]?.name || (info.boss ? 'the boss' : 'the mini-boss')}`,
};
export const taskText = (info) => `${TASK_TEXT[info.task](info.taskCount, info.dungeon, info)} to open the portal`;

function noiseTexture(colors, size = 256, blobs = 2200) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.fillStyle = colors[0];
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < blobs; i++) {
    ctx.globalAlpha = 0.15 + Math.random() * 0.25;
    ctx.fillStyle = colors[(Math.random() * colors.length) | 0];
    const r = 1.5 + Math.random() * 9;
    const x = Math.random() * size, y = Math.random() * size;
    // draw wrapped so the texture tiles seamlessly
    for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) {
      if (x + ox < -r || x + ox > size + r || y + oy < -r || y + oy > size + r) continue;
      ctx.beginPath();
      ctx.arc(x + ox, y + oy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class Dungeon {
  constructor(g, info) {
    this.g = g;
    this.info = info;
    this.def = info.dungeon;
    this.isDungeon = true;
    const recipe = (this.recipe = RECIPES[this.def.id]);
    const L = generateLayout({
      seed: 7919 * info.level + 104729,
      rooms: info.rooms,
      style: recipe.style,
      roomMin: recipe.roomMin + (info.dungeonIndex >= 3 ? 1 : 0),
      roomMax: recipe.roomMax + (info.dungeonIndex >= 2 ? 1 : 0),
      endSize: info.boss ? 12 : info.mini ? 10 : 7,
      corridor: recipe.corridor,
    });
    this.L = L;
    this.W = L.W; this.H = L.H; this.grid = L.grid; this.roomId = L.roomId; this.rooms = L.rooms;
    this.r = L.rng;
    this.offX = (L.start.x0 + L.start.w / 2) * CELL;
    this.offZ = (L.start.y0 + L.start.h / 2) * CELL;
    for (const m of this.rooms) {
      m.wx = (m.x0 + m.w / 2) * CELL - this.offX;
      m.wz = (m.y0 + m.h / 2) * CELL - this.offZ;
      m.ww = m.w * CELL; m.wh = m.h * CELL;
      m.radius = Math.min(m.ww, m.wh) / 2;
    }
    this.start = L.start; this.end = L.end;
    this.scene = g.scene;
    this.objects = []; // owned meshes (disposed with the world)
    this.obstacles = [];
    this.obGrid = new Map();
    this.boxCache = new Map();
    this.sources = []; // light sources { x, y, z, color, base, phase, kind }
    this.pools = [];
    this.reserved = [];
    this.braziers = []; // (Engine compat: its own brazier lights are not used here)
    this.complete = false;
    this.portalOpen = false;
    this.bossSpawned = false;
    this.mapT = 0;
    this.lightT = 0;
    this.hazardT = 0;
    this.trickleT = 3;

    this.computeDistances();
    this.flow = new Uint16Array(this.W * this.H);
    this.flowCell = -1;
    this.openCells = [];
    for (let i = 0; i < this.grid.length; i++) if (this.grid[i]) this.openCells.push(i);

    this.env = new EnvBuilder(this.scene, recipe.weather);
    this.ctx = this.makeCtx();
    this.placeObjectives();
    this.computeLanes();
    this.buildGround();
    this.buildEdges();
    this.buildRooms();
    this.buildStart();
    this.buildPortal();
    this.planPacks();
    this.env.build();
    this.buildLights();
    this.buildGuide();
    this.buildMinimap();
  }

  // ════════════════════ GRID / SPACE ════════════════════
  cellOf(x, z) { return [Math.floor((x + this.offX) / CELL), Math.floor((z + this.offZ) / CELL)]; }
  cx(i) { return (i + 0.5) * CELL - this.offX; }
  cz(j) { return (j + 0.5) * CELL - this.offZ; }
  openCell(i, j) { return i >= 0 && j >= 0 && i < this.W && j < this.H && this.grid[j * this.W + i] > 0; }
  isOpen(x, z) { const [i, j] = this.cellOf(x, z); return this.openCell(i, j); }

  /** Distance (in cells, 4-neighbour) from every blocked cell to the nearest open one. */
  computeDistances() {
    const { W, H, grid } = this;
    const dist = new Uint8Array(W * H).fill(255);
    const q = [];
    for (let i = 0; i < W * H; i++) if (grid[i]) { dist[i] = 0; q.push(i); }
    for (let h = 0; h < q.length; h++) {
      const c = q[h], x = c % W, y = (c / W) | 0;
      if (dist[c] >= 8) continue;
      for (const [dx, dy] of N4) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (dist[n] !== 255) continue;
        dist[n] = dist[c] + 1;
        q.push(n);
      }
    }
    this.dist = dist;
  }

  /**
   * The walkway: cells on the shortest routes between linked rooms (centre to centre) and on
   * to the portal. Nothing solid is placed on them, and the ground draws them as a path.
   */
  computeLanes() {
    const { W, H, grid } = this;
    const lane = (this.lane = new Uint8Array(W * H));
    const prev = new Int32Array(W * H);
    const centre = (m) => (this.openCell(m.cx, m.cy) ? [m.cx, m.cy] : this.nearestOpen(m.cx, m.cy));
    const route = ([ai, aj], [bi, bj]) => {
      prev.fill(-1);
      const s0 = aj * W + ai, goal = bj * W + bi;
      prev[s0] = s0;
      const q = [s0];
      for (let h = 0; h < q.length && prev[goal] < 0; h++) {
        const c = q[h], x = c % W, y = (c / W) | 0;
        for (const [dx, dy] of N4) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const n = ny * W + nx;
          if (!grid[n] || prev[n] >= 0) continue;
          prev[n] = c;
          q.push(n);
        }
      }
      if (prev[goal] < 0) return;
      for (let c = goal; ; c = prev[c]) { lane[c] = 1; if (c === s0) break; }
    };
    for (const [a, b] of this.L.links) route(centre(a), centre(b));
    route(centre(this.end), this.cellOf(this.portalPos.x, this.portalPos.z));
  }

  laneAt(x, z) { const [i, j] = this.cellOf(x, z); return this.openCell(i, j) && this.lane[j * this.W + i] === 1; }

  /** Does a circle reach into the walkway (the middle of a lane cell)? */
  hitsLane(x, z, r) {
    const [i0, j0] = this.cellOf(x - r - CELL, z - r - CELL), [i1, j1] = this.cellOf(x + r + CELL, z + r + CELL);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (!this.openCell(i, j) || !this.lane[j * this.W + i]) continue;
      if (Math.hypot(this.cx(i) - x, this.cz(j) - z) < r + 1.3) return true;
    }
    return false;
  }

  /** How far a point is from walkable ground (0 when on it). Blocked cells collide PAD wider. */
  walkDist(x, z, max = 8) {
    if (this.isOpen(x, z)) return 0;
    const [i0, j0] = this.cellOf(x - max, z - max), [i1, j1] = this.cellOf(x + max, z + max);
    let best = max + PAD;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      if (!this.openCell(i, j)) continue;
      const x0 = i * CELL - this.offX, z0 = j * CELL - this.offZ;
      const dx = Math.max(x0 - x, 0, x - x0 - CELL), dz = Math.max(z0 - z, 0, z - z0 - CELL);
      best = Math.min(best, Math.hypot(dx, dz) + PAD);
    }
    return best;
  }

  /**
   * Ground footprint of a placed model as circles (one for compact props, a row along the long
   * side for fences and walls), from its bounding box, rotation and scale. h = height.
   */
  footprint(kit, name, o = {}) {
    const key = `${kit}/${name}`;
    let b = this.boxCache.get(key);
    if (!b) { b = modelBox(kit, name); this.boxCache.set(key, b); }
    if (b.isEmpty()) return null;
    const sc = o.scale ?? 1;
    const [sx, sy, sz] = Array.isArray(sc) ? sc : [sc, sc, sc];
    const ex = (b.max.x - b.min.x) * sx, ez = (b.max.z - b.min.z) * sz;
    const mx = ((b.max.x + b.min.x) / 2) * sx, mz = ((b.max.z + b.min.z) / 2) * sz;
    const rot = o.rot || 0, c = Math.cos(rot), s = Math.sin(rot);
    const toWorld = (lx, lz) => [lx * c + lz * s, -lx * s + lz * c];
    const long = Math.max(ex, ez), short = Math.min(ex, ez);
    const circles = [];
    if (long / Math.max(short, 0.6) < 1.8) {
      const [ox, oz] = toWorld(mx, mz);
      circles.push({ ox, oz, r: 0.5 * long * 0.82 });
    } else {
      const r = Math.max(0.3, short * 0.5);
      const n = Math.min(8, Math.max(2, Math.ceil((long - 2 * r) / (r * 1.6)) + 1));
      for (let k = 0; k < n; k++) {
        const t = -long / 2 + r + ((long - 2 * r) * k) / (n - 1);
        const [ox, oz] = ex >= ez ? toWorld(mx + t, mz) : toWorld(mx, mz + t);
        circles.push({ ox, oz, r });
      }
    }
    return { circles, h: b.max.y * sy };
  }

  /**
   * Places a KayKit prop so what looks solid is solid, and walkways stay clear:
   * - low props (bones, tiles, rubble) are walked over;
   * - props in open ground get colliders where they really stand, and are dropped if they
   *   would sit on the walkway;
   * - scenery on the blocked land that leans into a walkway is pushed back (or shrunk) until
   *   it intrudes at most ~1 m, and that part gets a collider.
   */
  placeProp(kit, name, x, z, o = {}) {
    const fp = this.footprint(kit, name, o);
    if (!fp) return false;
    if (fp.h < 0.5) return this.env.add(kit, name, x, z, o);
    const worst = (px, pz, k = 1) => {
      let w = -Infinity;
      for (const c of fp.circles) w = Math.max(w, c.r * k - this.walkDist(px + c.ox * k, pz + c.oz * k));
      return w;
    };
    if (this.isOpen(x + fp.circles[0].ox, z + fp.circles[0].oz)) {
      for (const c of fp.circles) if (this.hitsLane(x + c.ox, z + c.oz, c.r)) return false;
      if (!this.env.add(kit, name, x, z, o)) return false;
      for (const c of fp.circles) this.addObstacle(x + c.ox, z + c.oz, c.r * 0.9);
      return true;
    }
    let px = x, pz = z, w = worst(px, pz);
    if (w > 0.2) {
      // try sliding it back from the walkway
      for (const d of [1, 2, 3]) {
        for (let a = 0; a < 8; a++) {
          const qx = x + Math.cos((a / 8) * Math.PI * 2) * d, qz = z + Math.sin((a / 8) * Math.PI * 2) * d;
          const qw = worst(qx, qz);
          if (qw < w) { w = qw; px = qx; pz = qz; }
        }
        if (w <= 0.2) break;
      }
    }
    let k = 1;
    if (w > 1) {
      // still too big for the space it has: shrink it to fit
      let lo = 0.35, hi = 1;
      for (let it = 0; it < 6; it++) { const mid = (lo + hi) / 2; if (worst(px, pz, mid) > 1) hi = mid; else lo = mid; }
      k = lo;
      if (k < 0.45) return false;
      w = worst(px, pz, k);
    }
    const sc = o.scale ?? 1;
    const opts = k === 1 ? o : { ...o, scale: Array.isArray(sc) ? sc.map((v) => v * k) : sc * k };
    if (!this.env.add(kit, name, px, pz, opts)) return false;
    if (w > 0.2) {
      for (const c of fp.circles) {
        const cx = px + c.ox * k, cz = pz + c.oz * k, r = c.r * k;
        if (r - this.walkDist(cx, cz) > 0.2) this.addObstacle(cx, cz, r * 0.9);
      }
    }
    return true;
  }

  /** BFS distance field over open cells from cell (ti, tj). */
  field(ti, tj, out = new Uint16Array(this.W * this.H)) {
    const { W, H, grid } = this;
    out.fill(65535);
    if (!this.openCell(ti, tj)) return out;
    const q = [tj * W + ti];
    out[q[0]] = 0;
    for (let h = 0; h < q.length; h++) {
      const c = q[h], x = c % W, y = (c / W) | 0;
      for (const [dx, dy] of N4) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const n = ny * W + nx;
        if (!grid[n] || out[n] !== 65535) continue;
        out[n] = out[c] + 1;
        q.push(n);
      }
    }
    return out;
  }

  inside(pos, margin = 0) {
    if (!this.isOpen(pos.x, pos.z)) return false;
    if (margin <= 0) return true;
    return this.isOpen(pos.x + margin, pos.z) && this.isOpen(pos.x - margin, pos.z) && this.isOpen(pos.x, pos.z + margin) && this.isOpen(pos.x, pos.z - margin);
  }

  nearestOpen(i, j) {
    for (let r = 1; r < 12; r++) {
      for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        if (this.openCell(i + dx, j + dy)) return [i + dx, j + dy];
      }
    }
    return [this.start.x0 + 2, this.start.y0 + 2];
  }

  /** Pushes a circle (radius r) out of walls and props. Mutates pos. */
  clamp(pos, r) {
    let [ci, cj] = this.cellOf(pos.x, pos.z);
    if (!this.openCell(ci, cj)) {
      const [ni, nj] = this.nearestOpen(ci, cj);
      // move to the closest point of the nearest open cell
      const x0 = ni * CELL - this.offX, z0 = nj * CELL - this.offZ;
      pos.x = Math.min(x0 + CELL - PAD - r, Math.max(x0 + PAD + r, pos.x));
      pos.z = Math.min(z0 + CELL - PAD - r, Math.max(z0 + PAD + r, pos.z));
      ci = ni; cj = nj;
    }
    for (const [di, dj] of N8) {
      const bi = ci + di, bj = cj + dj;
      if (this.openCell(bi, bj)) continue;
      const x0 = bi * CELL - this.offX - PAD, x1 = x0 + CELL + PAD * 2;
      const z0 = bj * CELL - this.offZ - PAD, z1 = z0 + CELL + PAD * 2;
      const qx = Math.max(x0, Math.min(x1, pos.x)), qz = Math.max(z0, Math.min(z1, pos.z));
      const dx = pos.x - qx, dz = pos.z - qz;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-8) {
        const d = Math.sqrt(d2);
        pos.x += (dx / d) * (r - d);
        pos.z += (dz / d) * (r - d);
      } else if (Math.abs(di) >= Math.abs(dj)) pos.x = di > 0 ? x0 - r : x1 + r;
      else pos.z = dj > 0 ? z0 - r : z1 + r;
    }
    const list = this.obGrid.get(cj * this.W + ci);
    if (list) {
      for (const o of list) {
        const dx = pos.x - o.x, dz = pos.z - o.z;
        const min = o.r + r;
        const d2 = dx * dx + dz * dz;
        if (d2 < min * min) {
          const d = Math.sqrt(d2) || 1e-3;
          pos.x = o.x + (dx / d) * min;
          pos.z = o.z + (dz / d) * min;
        }
      }
    }
    return pos;
  }

  /** Ground-targeted spell aim: pulled back toward the caster until it lands on open ground. */
  clampAim(v, from) {
    for (let k = 0; k < 12 && !this.isOpen(v.x, v.z); k++) v.lerp(from, 0.2);
    if (!this.isOpen(v.x, v.z)) v.copy(from);
    v.y = 0;
    return v;
  }

  /** Random open point `minDist`..`maxDist` from the player (enemy trickle spawns). */
  spawnPoint(minDist = 14, maxDist = 26) {
    const p = this.g.player.pos;
    for (let k = 0; k < 40; k++) {
      const a = Math.random() * Math.PI * 2, d = minDist + Math.random() * (maxDist - minDist);
      const x = p.x + Math.cos(a) * d, z = p.z + Math.sin(a) * d;
      if (this.inside(_v.set(x, 0, z), 1.2) && !this.nearPortalStart(x, z)) return new THREE.Vector3(x, 0, z);
    }
    for (let k = 0; k < 40; k++) {
      const c = this.openCells[(Math.random() * this.openCells.length) | 0];
      const x = this.cx(c % this.W), z = this.cz((c / this.W) | 0);
      const d = Math.hypot(x - p.x, z - p.z);
      if (d >= minDist && d < maxDist * 1.6) return new THREE.Vector3(x, 0, z);
    }
    return new THREE.Vector3(p.x + minDist, 0, p.z);
  }

  nearPortalStart(x, z) {
    return Math.hypot(x, z) < 8 || (this.portal && Math.hypot(x - this.portal.pos.x, z - this.portal.pos.z) < 5);
  }

  /** Grid line-of-sight (DDA through cells). */
  los(a, b) {
    let [i, j] = this.cellOf(a.x, a.z);
    const [ti, tj] = this.cellOf(b.x, b.z);
    const dx = b.x - a.x, dz = b.z - a.z;
    const sx = Math.sign(dx), sz = Math.sign(dz);
    const tdx = sx ? CELL / Math.abs(dx) : Infinity, tdz = sz ? CELL / Math.abs(dz) : Infinity;
    const fx = (a.x + this.offX) / CELL - i, fz = (a.z + this.offZ) / CELL - j;
    let tmx = sx > 0 ? (1 - fx) * tdx : sx < 0 ? fx * tdx : Infinity;
    let tmz = sz > 0 ? (1 - fz) * tdz : sz < 0 ? fz * tdz : Infinity;
    for (let k = 0; k < 64; k++) {
      if (i === ti && j === tj) return true;
      if (tmx < tmz) { tmx += tdx; i += sx; } else { tmz += tdz; j += sz; }
      if (!this.openCell(i, j)) return false;
    }
    return false;
  }

  /**
   * Path steering toward the player: when walls block the straight line, returns the direction
   * along the flow field (out.x, out.z) and true. Otherwise false (walk straight).
   */
  steer(pos, target, out) {
    if (this.los(pos, target)) return false;
    const [ci, cj] = this.cellOf(pos.x, pos.z);
    const W = this.W;
    let best = this.flow[cj * W + ci], bi = -1, bj = -1;
    for (const [dx, dy] of N8) {
      const ni = ci + dx, nj = cj + dy;
      if (!this.openCell(ni, nj)) continue;
      if (dx && dy && (!this.openCell(ci + dx, cj) || !this.openCell(ci, cj + dy))) continue; // no corner cutting
      const f = this.flow[nj * W + ni] + (dx && dy ? 0.4 : 0);
      if (f < best) { best = f; bi = ni; bj = nj; }
    }
    if (bi < 0) return false;
    out.set(this.cx(bi) - pos.x, 0, this.cz(bj) - pos.z);
    const l = out.length() || 1;
    out.multiplyScalar(1 / l);
    return true;
  }

  // ════════════════════ BUILD ════════════════════
  makeCtx() {
    const self = this;
    return {
      r: this.r,
      info: this.info,
      add: (kit, name, x, z, o) => this.placeProp(kit, name, x, z, o),
      obstacle: (x, z, r) => this.addObstacle(x, z, r),
      light: (x, y, z, color, base) => this.sources.push({ x, y, z, color, base, phase: Math.random() * 10, kind: 'lamp' }),
      pool(x, z, r, kind) {
        // hazards step aside from the walkway when they can, else they are left out
        if (self.hitsLane(x, z, r - 0.8)) {
          const spot = self.offLane(x, z, r - 0.8, 7);
          if (!spot) return;
          [x, z] = spot;
        }
        if (!self.inside(_v.set(x, 0, z), r * 0.6) || self.reserved.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r + 1)) return;
        const m = new THREE.Mesh(G('circle', 1, 40), poolMaterial(kind));
        m.rotation.x = -Math.PI / 2;
        m.position.set(x, 0.04, z);
        m.scale.setScalar(r);
        m.renderOrder = 1;
        self.add(m);
        self.pools.push({ x, z, r, kind });
        if (kind === 'lava') self.sources.push({ x, y: 1, z, color: 0xff5a1a, base: 22 + r * 4, phase: Math.random() * 10, kind: 'lava', r });
      },
      lake(x, z, r) {
        if (self.reserved.some((p) => Math.hypot(p.x - x, p.z - z) < p.r + r * 0.5)) return;
        const m = new THREE.Mesh(G('circle', 1, 48), frozenLakeMaterial());
        m.rotation.x = -Math.PI / 2;
        m.position.set(x, 0.03, z);
        m.scale.setScalar(r);
        m.receiveShadow = true;
        self.add(m);
      },
      crystal(x, z, s, color) {
        if (!self.isOpen(x, z) && self.dist[self.cellIndex(x, z)] > 1) return;
        if (self.isOpen(x, z) && self.hitsLane(x, z, 0.6 * s)) return;
        const c = crystalCluster(color, s, self.r.next);
        c.position.set(x, 0, z);
        c.rotation.y = self.r.range(0, Math.PI * 2);
        self.add(c);
        if (self.isOpen(x, z)) self.addObstacle(x, z, 0.6 * s);
      },
      campfire(x, z) {
        if (self.hitsLane(x, z, 1.6)) {
          const spot = self.offLane(x, z, 1.6, 6);
          if (!spot) return;
          [x, z] = spot;
        }
        const f = campfire();
        f.position.set(x, 0, z);
        self.add(f);
        self.addObstacle(x, z, 1.0);
        self.sources.push({ x, y: 1.2, z, color: 0xff8a3a, base: 34, phase: Math.random() * 10, kind: 'fire' });
      },
    };
  }

  /** Nearest point (searching outward up to `reach` m) where a circle stays off the walkway. */
  offLane(x, z, r, reach) {
    for (let d = 1.5; d <= reach; d += 1.5) {
      for (let a = 0; a < 12; a++) {
        const qx = x + Math.cos((a / 12) * Math.PI * 2) * d, qz = z + Math.sin((a / 12) * Math.PI * 2) * d;
        if (this.inside(_v.set(qx, 0, qz), Math.max(1, r)) && !this.hitsLane(qx, qz, r)) return [qx, qz];
      }
    }
    return null;
  }

  cellIndex(x, z) { const [i, j] = this.cellOf(x, z); return Math.max(0, Math.min(this.W * this.H - 1, j * this.W + i)); }

  add(obj) { this.scene.add(obj); this.objects.push(obj); return obj; }

  addObstacle(x, z, r) {
    const o = { x, z, r };
    this.obstacles.push(o);
    // register in every cell the collider (plus a mover's radius) can touch
    const [i0, j0] = this.cellOf(x - r - 2.5, z - r - 2.5), [i1, j1] = this.cellOf(x + r + 2.5, z + r + 2.5);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * this.W + i;
      if (!this.obGrid.has(k)) this.obGrid.set(k, []);
      this.obGrid.get(k).push(o);
    }
  }

  buildGround() {
    const { W, H, grid, dist } = this;
    const gnd = this.recipe.ground;
    const PX = 8;
    const raw = document.createElement('canvas');
    raw.width = W * PX; raw.height = H * PX;
    const rc = raw.getContext('2d');
    rc.fillStyle = '#000';
    rc.fillRect(0, 0, raw.width, raw.height);
    const lava = this.recipe.lavaAt;
    for (let j = 0; j < H; j++) {
      for (let i = 0; i < W; i++) {
        const k = j * W + i;
        const v = grid[k];
        const R = v === 2 ? gnd.corridor : v === 1 ? (this.lane[k] ? Math.max(gnd.room, gnd.corridor * 0.9) : gnd.room) : 0;
        const Gc = v ? 0 : Math.min(1, dist[k] / 2) * gnd.edge;
        const B = !v && lava && lava(i, j, dist[k]) ? 1 : 0;
        rc.fillStyle = `rgb(${(R * 255) | 0},${(Gc * 255) | 0},${B * 255})`;
        rc.fillRect(i * PX, j * PX, PX, PX);
      }
    }
    const mask = document.createElement('canvas');
    mask.width = raw.width; mask.height = raw.height;
    const mc = mask.getContext('2d');
    mc.filter = 'blur(5px)';
    mc.drawImage(raw, 0, 0);
    const maskTex = new THREE.CanvasTexture(mask);
    maskTex.colorSpace = THREE.NoColorSpace;
    this.maskTex = maskTex;

    const base = noiseTexture(gnd.base);
    const path = noiseTexture(gnd.path, 256, 2600);
    const sizeX = W * CELL, sizeZ = H * CELL;
    base.repeat.set(sizeX / 9, sizeZ / 9);
    path.repeat.copy(base.repeat);
    this.groundTex = [base, path];
    const mat = new THREE.MeshStandardMaterial({ map: base, roughness: 1 });
    const u = {
      uMask: { value: maskTex },
      uPath: { value: path },
      uLava: { value: new THREE.Color(gnd.lava ?? 0x000000) },
      uTime: worldTime,
    };
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vMaskUv;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMaskUv = uv;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vMaskUv;\nuniform sampler2D uMask; uniform sampler2D uPath; uniform vec3 uLava; uniform float uTime;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec4 mk = texture2D(uMask, vMaskUv);
          vec3 pathC = texture2D(uPath, vMapUv).rgb;
          diffuseColor.rgb = mix(diffuseColor.rgb, pathC, mk.r);
          diffuseColor.rgb *= 1.0 - mk.g;
          diffuseColor.rgb *= 1.0 - mk.b * 0.8;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          float lv = mk.b * (0.6 + 0.4 * sin(uTime * 1.6 + vMaskUv.x * 70.0 + sin(vMaskUv.y * 50.0 + uTime) * 2.0));
          totalEmissiveRadiance += uLava * lv * 2.2;`);
    };
    mat.customProgramCacheKey = () => 'dungeonGround';
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(sizeX, sizeZ), mat);
    ground.rotation.x = -Math.PI / 2;
    ground.position.set(sizeX / 2 - this.offX, 0, sizeZ / 2 - this.offZ);
    ground.receiveShadow = true;
    this.add(ground);
  }

  /** Is the open cell (i, j) part of a walled room (tomb / cave)? */
  wallCell(i, j) {
    if (!this.recipe.isWallRoom) return false;
    const id = this.roomId[j * this.W + i];
    return id >= 0 && this.grid[j * this.W + i] === 1 && this.recipe.isWallRoom(this.rooms[id]);
  }

  buildEdges() {
    const { W, H, dist, ctx, recipe } = this;
    const wallTint = recipe.wallTint ?? 0xffffff;
    for (let j = 1; j < H - 1; j++) {
      for (let i = 1; i < W - 1; i++) {
        const k = j * W + i;
        if (this.grid[k]) continue;
        const d = dist[k];
        const x = this.cx(i), z = this.cz(j);
        if (d === 1) {
          let outdoor = null, low = false, walled = false;
          for (const [dx, dy] of N4) {
            if (!this.openCell(i + dx, j + dy)) continue;
            const to = { dx, dz: dy };
            if (this.wallCell(i + dx, j + dy)) {
              walled = true;
              this.placeWall(x, z, to, wallTint);
            } else {
              if (dy === -1) low = true; // open ground to the north: this cell is between camera and player
              if (!outdoor || dy === -1) outdoor = to;
            }
          }
          if (outdoor && !walled) (low ? recipe.edgeLow : recipe.edgeTall).call(recipe, ctx, x, z, outdoor);
        } else if (d <= 3) {
          // a tall prop two cells south of open ground would hide the player: skip it
          if (d === 2 && (this.openCell(i, j - 2) || this.openCell(i - 1, j - 2) || this.openCell(i + 1, j - 2))) continue;
          recipe.deep.call(recipe, ctx, x + this.r.range(-0.5, 0.5), z + this.r.range(-0.5, 0.5), d);
        }
      }
    }
    // pillars on the corners of walled rooms
    if (recipe.isWallRoom) {
      for (let j = 1; j < H; j++) {
        for (let i = 1; i < W; i++) {
          const cells = [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]];
          let walls = 0, blocked = 0, openSouth = false;
          for (const [a, b] of cells) {
            if (!this.openCell(a, b)) blocked++;
            else if (this.wallCell(a, b)) { walls++; if (b === j - 1) openSouth = true; }
          }
          if (!walls || !blocked || blocked === 2 && walls === 2 && this.straightEdge(cells)) continue;
          const lowOnly = !cells.some(([a, b]) => b === j && this.wallCell(a, b)) && openSouth;
          this.env.add('dungeon', 'pillar', i * CELL - this.offX, j * CELL - this.offZ, { scale: [0.7, lowOnly ? 0.36 : 1.02, 0.7], color: wallTint });
        }
      }
    }
  }

  /** For a 2x2 corner block with two open + two blocked cells: are they split by a straight edge? */
  straightEdge(cells) {
    const o = cells.map(([a, b]) => this.openCell(a, b));
    return (o[0] === o[1] && o[2] === o[3]) || (o[0] === o[2] && o[1] === o[3]);
  }

  placeWall(x, z, to, tint) {
    const r = this.r;
    const wx = x + to.dx * (CELL / 2), wz = z + to.dz * (CELL / 2);
    const rot = to.dx !== 0 ? Math.PI / 2 : 0;
    const south = to.dz === -1;
    const k = r.next();
    const name = k < 0.12 ? 'wall_cracked' : k < 0.18 ? 'wall_broken' : 'wall';
    this.env.add('dungeon', south ? 'wall' : name, wx, wz, { rot, scale: south ? [1, 0.34, 1] : 1, color: tint });
    if (!south && r.chance(0.3)) {
      const tx = wx + to.dx * 0.5, tz = wz + to.dz * 0.5;
      this.env.add('dungeon', 'torch_mounted', tx, tz, { rot: Math.atan2(to.dx, to.dz), y: 2.2 });
      this.sources.push({ x: tx + to.dx * 0.6, y: 2.8, z: tz + to.dz * 0.6, color: 0xff9a4a, base: 24, phase: Math.random() * 10, kind: 'torch' });
    }
  }

  /** Cells of a room on its rim (next to its edge) but not in a doorway, as world points. */
  ringOf(room) {
    const out = [];
    const { W } = this;
    for (let y = room.y0; y <= room.y1; y++) {
      for (let x = room.x0; x <= room.x1; x++) {
        const k = y * W + x;
        if (this.roomId[k] !== room.id || this.grid[k] !== 1) continue;
        let edge = false, door = false;
        for (const [dx, dy] of N8) {
          const n = (y + dy) * W + (x + dx);
          if (!this.grid[n]) edge = true;
          else if (this.grid[n] === 2 || this.roomId[n] !== room.id) door = true;
        }
        const px = this.cx(x), pz = this.cz(y);
        if (!edge || door || this.lane[k]) continue;
        if (this.reserved.some((p) => Math.hypot(p.x - px, p.z - pz) < p.r + 2)) continue;
        out.push({ x: px, z: pz, i: x, j: y });
      }
    }
    return out;
  }

  buildRooms() {
    const { recipe, ctx } = this;
    for (const room of this.rooms) {
      const ring = this.ringOf(room);
      if (recipe.isWallRoom?.(room)) {
        for (let y = room.y0; y <= room.y1; y++) for (let x = room.x0; x <= room.x1; x++) {
          const k = y * this.W + x;
          if (this.roomId[k] === room.id && this.grid[k] === 1) this.env.add('dungeon', recipe.floor, this.cx(x), this.cz(y), { rot: this.r.int(0, 3) * (Math.PI / 2), color: recipe.wallTint });
        }
        recipe.wallRoom?.(ctx, room, ring);
      } else {
        recipe.room(ctx, room, room.kind === 'start' ? ring.filter(() => this.r.chance(0.5)) : ring);
      }
    }
  }

  buildStart() {
    const accent = this.info.theme.accent;
    const runeMat = new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.3, blending: THREE.AdditiveBlending, depthWrite: false });
    const runes = new THREE.Group();
    for (const [a, b] of [[3.2, 3.4], [4.2, 4.32], [1.8, 1.92]]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(a, b, 64), runeMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = 0.05;
      runes.add(ring);
    }
    for (let i = 0; i < 5; i++) {
      const a1 = (i / 5) * Math.PI * 2, a2 = ((i + 2) / 5) * Math.PI * 2;
      const x1 = Math.cos(a1) * 3.2, z1 = Math.sin(a1) * 3.2, x2 = Math.cos(a2) * 3.2, z2 = Math.sin(a2) * 3.2;
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.1, Math.hypot(x2 - x1, z2 - z1)), runeMat);
      bar.rotation.x = -Math.PI / 2;
      bar.rotation.z = -Math.atan2(z2 - z1, x2 - x1) + Math.PI / 2;
      bar.position.set((x1 + x2) / 2, 0.055, (z1 + z2) / 2);
      runes.add(bar);
    }
    this.runes = this.add(runes);
    // two braziers flank the spawn
    const stone = new THREE.MeshStandardMaterial({ color: this.info.theme.stone, roughness: 0.95, flatShading: true });
    const iron = new THREE.MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.6, metalness: 0.6 });
    for (const sx of [-1, 1]) {
      const x = sx * 5.2, z = -1.5;
      const b = new THREE.Group();
      const base = new THREE.Mesh(G('cyl', 0.25, 0.45, 1.4, 8), stone);
      base.position.y = 0.7;
      const bowl = new THREE.Mesh(G('cyl', 0.8, 0.4, 0.45, 10), iron);
      bowl.position.y = 1.6;
      b.add(base, bowl);
      b.traverse((o) => { o.castShadow = true; });
      b.position.set(x, 0, z);
      this.add(b);
      this.addObstacle(x, z, 0.6);
      this.sources.push({ x, y: 2.3, z, color: this.info.theme.fire, base: 34, phase: sx, kind: 'brazier' });
    }
  }

  // ── objectives ──
  placeObjectives() {
    const info = this.info;
    // portal spot: the far side of the end room, facing the way the player comes in
    const end = this.end;
    const link = this.L.links.find(([a, b]) => b === end);
    const from = link ? link[0] : this.start;
    const dx = end.wx - from.wx, dz = end.wz - from.wz;
    const l = Math.hypot(dx, dz) || 1;
    const far = info.bossLevel ? end.radius * 0.55 : end.radius * 0.35;
    let px = end.wx + (dx / l) * far, pz = end.wz + (dz / l) * far;
    if (!this.inside(_v.set(px, 0, pz), 3)) { px = end.wx; pz = end.wz; }
    this.portalPos = new THREE.Vector3(px, 0, pz);
    this.reserved.push({ x: px, z: pz, r: 4 }, { x: 0, z: 0, r: 6 });

    this.relics = [];
    this.shrines = [];
    if (info.task === 'relics' || info.task === 'shrines') {
      const cands = this.rooms.filter((m) => m.kind !== 'start' && m.kind !== 'end')
        .sort((a, b) => (b.kind === 'side') - (a.kind === 'side') || b.depth - a.depth);
      // spread them: take every other candidate first
      const order = cands.filter((_, i) => i % 2 === 0).concat(cands.filter((_, i) => i % 2 === 1));
      const n = Math.min(info.taskCount, order.length + 1);
      for (let k = 0; k < n; k++) {
        const room = order[k] || this.end;
        const x = room === this.end ? end.wx - (dx / l) * end.radius * 0.3 : room.wx;
        const z = room === this.end ? end.wz - (dz / l) * end.radius * 0.3 : room.wz;
        this.reserved.push({ x, z, r: info.task === 'shrines' ? 5 : 3 });
        if (info.task === 'relics') this.relics.push({ x, z, room, taken: false });
        else this.shrines.push({ x, z, room, t: 0, done: false, ambushed: false });
      }
      info.taskCount = n; // small maps may hold fewer
    }
  }

  buildObjectiveMeshes() {
    const d = this.def;
    for (const rl of this.relics) {
      this.env.add('dungeon', 'column', rl.x, rl.z, { scale: [1.1, 0.9, 1.1], color: 0xb8b0c0 });
      this.addObstacle(rl.x, rl.z, 0.55);
      const gem = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: d.relic.color, emissive: d.relic.color, emissiveIntensity: 1.6, roughness: 0.2, flatShading: true });
      const core = new THREE.Mesh(G('oct', 0.42, 0), mat);
      core.scale.y = 1.5;
      core.castShadow = true;
      gem.add(core, makeGlow(d.relic.color, 3.2, 0.85));
      gem.position.set(rl.x, 2.3, rl.z);
      rl.mesh = this.add(gem);
      rl.ring = this.add(this.groundRing(rl.x, rl.z, 1.4, 1.6, d.relic.color, 0.5));
    }
    const s = this.recipe.shrine;
    for (const sh of this.shrines) {
      this.env.add(s.kit, s.name, sh.x, sh.z, { scale: s.scale, color: s.color });
      this.addObstacle(sh.x, sh.z, s.r);
      sh.outline = this.add(this.groundRing(sh.x, sh.z, 3.9, 4.15, this.info.theme.accent, 0.55));
      const fill = new THREE.Mesh(G('circle', 1, 48), new THREE.MeshBasicMaterial({ color: this.info.theme.accent, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
      fill.rotation.x = -Math.PI / 2;
      fill.position.set(sh.x, 0.07, sh.z);
      fill.scale.setScalar(0.001);
      sh.fill = this.add(fill);
    }
  }

  groundRing(x, z, r0, r1, color, opacity) {
    const m = new THREE.Mesh(new THREE.RingGeometry(r0, r1, 64), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x, 0.06, z);
    return m;
  }

  buildPortal() {
    this.buildObjectiveMeshes();
    const p = this.portalPos;
    const color = this.info.theme.accent;
    const grp = new THREE.Group();
    grp.position.copy(p);
    // ring of standing stones
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const x = p.x + Math.cos(a) * 3.3, z = p.z + Math.sin(a) * 3.3;
      this.env.add('dungeon', 'column', x, z, { scale: [1.3, 1.9, 1.3], rot: a, color: 0xa8a0b8 });
      this.addObstacle(x, z, 0.55);
    }
    const disc = new THREE.Mesh(new THREE.CircleGeometry(2.1, 48), portalMaterial(color));
    disc.position.y = 2.5;
    grp.add(disc);
    const runeMat = new THREE.MeshBasicMaterial({ color: 0x7a7a8a, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
    const floor = new THREE.Mesh(new THREE.RingGeometry(2.4, 2.7, 64), runeMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.06;
    grp.add(floor);
    const glow = makeGlow(color, 7, 0);
    glow.position.y = 2.5;
    grp.add(glow);
    this.add(grp);
    this.portal = { pos: p, grp, disc, floor, runeMat, glow, open: 0 };
    this.portalLight = new THREE.PointLight(color, 0, 18, 1.6);
    this.portalLight.position.set(p.x, 3, p.z);
    this.add(this.portalLight);
  }

  openPortal() {
    if (this.portalOpen) return;
    this.portalOpen = true;
    const g = this.g;
    g.toast('✨ The portal is open — step through it!', 'good');
    g.cb.onBanner?.({ title: 'Portal Open', sub: 'Reach the portal to leave the level', kind: 'clear' });
    g.sfx('levelup');
    pillarFx(g.fx, this.portalPos, this.info.theme.accent, 2.2, 18, 1.4);
    ringFx(g.fx, this.portalPos, this.info.theme.accent, 1, 7, 0.9);
    this.portal.runeMat.color.setHex(this.info.theme.accent);
  }

  // ── enemies: packs that wake when the player comes near a room ──
  planPacks() {
    const info = this.info;
    for (const room of this.rooms) {
      if (room.kind === 'start') { room.pack = 0; continue; }
      let n = 2 + Math.floor(info.level / 9) + (room.kind === 'side' ? 1 : 0) + Math.floor((room.w * room.h) / 30);
      if (this.relics.some((r) => r.room === room)) n += 2; // relic guardians
      if (room.kind === 'end') n = info.bossLevel ? 0 : n + 2;
      room.pack = Math.min(n, 12);
      room.woke = false;
    }
  }

  pickType() {
    const pool = this.info.pool;
    let t = 0;
    for (const [, w] of pool) t += w;
    let x = Math.random() * t;
    for (const [id, w] of pool) { x -= w; if (x <= 0) return id; }
    return pool[0][0];
  }

  roomPoint(room, minFromPlayer = 6) {
    const p = this.g.player.pos;
    for (let k = 0; k < 30; k++) {
      const x = room.x0 + Math.floor(Math.random() * room.w), y = room.y0 + Math.floor(Math.random() * room.h);
      const kk = y * this.W + x;
      if (!this.grid[kk] || this.roomId[kk] !== room.id) continue;
      const wx = this.cx(x) + (Math.random() - 0.5) * 2, wz = this.cz(y) + (Math.random() - 0.5) * 2;
      if (Math.hypot(wx - p.x, wz - p.z) < minFromPlayer) continue;
      return new THREE.Vector3(wx, 0, wz);
    }
    return null;
  }

  aliveCount() {
    let n = 0;
    for (const e of this.g.enemies) if (!e.isBoss) n++;
    return n;
  }

  /** Engine.updateSpawning delegates here in campaign levels. */
  updateSpawning(dt) {
    const g = this.g, info = this.info, p = g.player.pos;
    // wake room packs
    for (const room of this.rooms) {
      if (!room.pack || room.woke) continue;
      if (Math.hypot(room.wx - p.x, room.wz - p.z) > room.radius + 14) continue;
      room.woke = true;
      for (let k = 0; k < room.pack; k++) {
        const at = this.roomPoint(room);
        if (at) spawnEnemy(g, this.pickType(), at);
      }
    }
    // boss: wakes when the player walks into the end room
    if (info.bossLevel && !this.bossSpawned) {
      const [i, j] = this.cellOf(p.x, p.z);
      const inEnd = this.roomId[j * this.W + i] === this.end.id || Math.hypot(this.end.wx - p.x, this.end.wz - p.z) < this.end.radius - 3;
      if (inEnd) {
        this.bossSpawned = true;
        g.bossSpawned = true;
        const dx = this.end.wx - p.x, dz = this.end.wz - p.z, l = Math.hypot(dx, dz) || 1;
        const at = new THREE.Vector3(this.end.wx + (dx / l) * this.end.radius * 0.3, 0, this.end.wz + (dz / l) * this.end.radius * 0.3);
        this.clamp(at, 2.5);
        g.boss = spawnBoss(g, info.boss || info.mini, at);
      }
    }
    // trickle: keeps up the pressure (and the count for slay tasks)
    this.trickleT -= dt;
    if (this.trickleT > 0) return;
    const alive = this.aliveCount();
    if (info.task === 'slay') {
      const need = info.taskCount - g.killed - alive;
      this.trickleT = info.spawnInterval * (0.6 + Math.random() * 0.8);
      if (need <= 0 || alive >= info.maxAlive) return;
      const group = Math.random() < 0.3 ? Math.min(3, need) : 1;
      for (let k = 0; k < group; k++) spawnEnemy(g, this.pickType(), this.spawnPoint(13, 24));
    } else if (info.bossLevel) {
      this.trickleT = 7;
      if (this.bossSpawned && g.boss?.alive && alive < 3) spawnEnemy(g, this.pickType(), this.spawnPoint(10, 18));
    } else {
      this.trickleT = info.spawnInterval * 3.5;
      if (alive < info.maxAlive * 0.35 && !this.portalOpen) spawnEnemy(g, this.pickType(), this.spawnPoint(14, 24));
    }
  }

  // ════════════════════ PER FRAME ════════════════════
  update(dt) {
    const g = this.g;
    worldTime.value += dt;
    const p = g.player.pos;
    // flow field toward the player (recomputed when the player changes cell)
    const [pi, pj] = this.cellOf(p.x, p.z);
    const pc = pj * this.W + pi;
    if (pc !== this.flowCell && this.openCell(pi, pj)) { this.flowCell = pc; this.field(pi, pj, this.flow); }

    this.updateTask(dt);
    this.updatePortal(dt);
    this.updateHazards(dt);
    this.updateLights(dt);
    this.updateGuide(dt);
    this.mapT -= dt;
    if (this.mapT <= 0) { this.mapT = 0.1; this.drawMinimap(); }
  }

  get taskDone() {
    const info = this.info, g = this.g;
    if (info.task === 'slay') return g.killed >= info.taskCount;
    if (info.task === 'relics') return this.relics.every((r) => r.taken);
    if (info.task === 'shrines') return this.shrines.every((s) => s.done);
    if (info.task === 'boss') return this.bossSpawned && g.boss && !g.boss.alive;
    return true;
  }

  updateTask(dt) {
    const g = this.g, p = g.player.pos;
    if (g.state !== 'playing') return;
    const color = this.def.relic.color;
    for (const rl of this.relics) {
      if (rl.taken) continue;
      rl.mesh.rotation.y += dt * 1.6;
      rl.mesh.position.y = 2.3 + Math.sin(worldTime.value * 2 + rl.x) * 0.18;
      if (Math.random() < dt * 8) g.particles.spawn(rl.x + (Math.random() - 0.5), 1.6, rl.z + (Math.random() - 0.5), 0, 1.4, 0, color, 0.35, 0.8);
      if (Math.hypot(p.x - rl.x, p.z - rl.z) < 1.9) {
        rl.taken = true;
        rl.mesh.visible = false;
        rl.ring.visible = false;
        const got = this.relics.filter((r) => r.taken).length;
        g.toast(`${this.def.relic.icon} ${this.def.relic.name} ${got} / ${this.relics.length}`, 'good');
        g.particles.burst(_v.set(rl.x, 2, rl.z), color, 50, { speed: 5, up: 3, size: 0.6, life: 0.9 });
        ringFx(g.fx, rl, color, 0.5, 4, 0.5);
        g.sfx('levelup');
      }
    }
    for (const sh of this.shrines) {
      if (sh.done) continue;
      const inside = Math.hypot(p.x - sh.x, p.z - sh.z) < 4;
      if (inside) {
        sh.t = Math.min(1, sh.t + dt / 4);
        if (!sh.ambushed) {
          sh.ambushed = true;
          g.toast(`${this.def.shrine.icon} Hold the ${this.def.shrine.name}… they are coming!`, 'boss');
          const n = 2 + Math.floor(this.info.level / 10);
          for (let k = 0; k < n; k++) {
            const a = Math.random() * Math.PI * 2;
            const at = new THREE.Vector3(sh.x + Math.cos(a) * 9, 0, sh.z + Math.sin(a) * 9);
            this.clamp(at, 1);
            spawnEnemy(g, this.pickType(), at);
          }
        }
        if (Math.random() < dt * 20) {
          const a = Math.random() * Math.PI * 2;
          g.particles.spawn(sh.x + Math.cos(a) * 4, 0.2, sh.z + Math.sin(a) * 4, -Math.cos(a) * 2, 1.5, -Math.sin(a) * 2, this.info.theme.accent, 0.4, 1);
        }
      } else sh.t = Math.max(0, sh.t - dt / 10);
      sh.fill.scale.setScalar(Math.max(0.001, sh.t * 3.9));
      if (sh.t >= 1) {
        sh.done = true;
        sh.outline.material.color.setHex(0xffe28a);
        sh.fill.material.color.setHex(0xffe28a);
        const n = this.shrines.filter((s) => s.done).length;
        g.toast(`${this.def.shrine.icon} ${this.def.shrine.name} ${n} / ${this.shrines.length} awakened`, 'good');
        pillarFx(g.fx, _v.set(sh.x, 0, sh.z), 0xffe28a, 1.6, 14, 1.0);
        g.sfx('levelup');
      }
    }
    if (!this.portalOpen && this.taskDone) this.openPortal();
  }

  updatePortal(dt) {
    const g = this.g, P = this.portal, p = g.player.pos;
    P.open += ((this.portalOpen ? 1 : 0) - P.open) * Math.min(1, dt * 1.5);
    P.disc.material.uniforms.uOpen.value = P.open;
    P.disc.scale.setScalar(0.75 + P.open * 0.25);
    // the disc turns to face the camera
    P.disc.rotation.y = Math.atan2(g.camera.position.x - P.pos.x, g.camera.position.z - P.pos.z);
    P.glow.material.opacity = P.open * 0.8;
    this.portalLight.intensity = P.open * (40 + Math.sin(worldTime.value * 4) * 6);
    if (P.open > 0.3 && Math.random() < dt * 30) {
      const a = Math.random() * Math.PI * 2;
      g.particles.spawn(P.pos.x + Math.cos(a) * 2.4, 0.2, P.pos.z + Math.sin(a) * 2.4, -Math.cos(a) * 1.2, 2 + Math.random() * 2, -Math.sin(a) * 1.2, this.info.theme.accent, 0.4, 1.1);
    }
    if (this.portalOpen && !this.complete && g.state === 'playing' && Math.hypot(p.x - P.pos.x, p.z - P.pos.z) < 2.3) {
      this.complete = true;
      g.particles.burst(_v.set(P.pos.x, 1.5, P.pos.z), this.info.theme.accent, 90, { speed: 6, up: 4, size: 0.7, life: 1.2 });
    }
  }

  updateHazards(dt) {
    const g = this.g, pl = g.player, p = pl.pos;
    this.hazardT -= dt;
    for (const h of this.pools) {
      const d = Math.hypot(p.x - h.x, p.z - h.z);
      if (h.kind === 'lava' && d < h.r + 12 && Math.random() < dt * 6) g.particles.spawn(h.x + (Math.random() - 0.5) * h.r * 1.4, 0.2, h.z + (Math.random() - 0.5) * h.r * 1.4, 0, 2 + Math.random() * 2, 0, 0xff7a2a, 0.35, 0.9, -1);
      if (h.kind === 'slime' && d < h.r + 12 && Math.random() < dt * 3) g.particles.spawn(h.x + (Math.random() - 0.5) * h.r * 1.2, 0.1, h.z + (Math.random() - 0.5) * h.r * 1.2, 0, 0.8, 0, 0x9aff5a, 0.3, 0.7);
      if (d > h.r * 0.92 || g.state !== 'playing' || pl.lift > 0.5) continue;
      if (h.kind === 'slime') pl.slowT = Math.max(pl.slowT, 0.3);
      if (this.hazardT <= 0) {
        const dmg = (h.kind === 'lava' ? 7 : 3) * this.info.dmgScale;
        g.hurtPlayer(dmg, { dot: true });
        g.particles.burst(_v.set(p.x, 0.6, p.z), h.kind === 'lava' ? 0xff7a2a : 0x9aff3a, 8, { speed: 2, up: 3, size: 0.4, life: 0.5 });
      }
    }
    if (this.hazardT <= 0) this.hazardT = 0.5;
  }

  buildLights() {
    this.lights = [];
    for (let i = 0; i < LIGHTS; i++) {
      const l = new THREE.PointLight(0xffffff, 0, 20, 1.6);
      this.add(l);
      this.lights.push(l);
    }
    this.lightAssign = [];
  }

  updateLights(dt) {
    const g = this.g, p = g.player.pos, t = worldTime.value;
    this.lightT -= dt;
    if (this.lightT <= 0) {
      this.lightT = 0.3;
      const near = this.sources.map((s) => [s, (s.x - p.x) ** 2 + (s.z - p.z) ** 2]).filter(([, d]) => d < 34 * 34).sort((a, b) => a[1] - b[1]).slice(0, LIGHTS);
      this.lightAssign = near.map(([s]) => s);
      this.lights.forEach((l, i) => {
        const s = this.lightAssign[i];
        if (s) { l.color.setHex(s.color); l.position.set(s.x, s.y, s.z); } else l.intensity = 0;
      });
    }
    this.lightAssign.forEach((s, i) => {
      const fl = s.kind === 'lava' ? Math.sin(t * 2 + s.phase) * 0.15 : Math.sin(t * 13 + s.phase * 3) * 0.12 + Math.random() * 0.1;
      this.lights[i].intensity = s.base * (1 + fl);
      // flames / embers rising off the sources near the player
      if ((s.kind === 'fire' || s.kind === 'brazier') && Math.random() < dt * 22) g.particles.spawn(s.x + (Math.random() - 0.5) * 0.6, s.y - 0.4, s.z + (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.4, 2.4 + Math.random() * 1.4, (Math.random() - 0.5) * 0.4, s.kind === 'fire' ? 0xff8a2a : this.info.theme.fire, 0.75, 0.7);
      if (s.kind === 'torch' && Math.random() < dt * 8) g.particles.spawn(s.x, s.y - 0.3, s.z, 0, 1.4, 0, 0xffa04a, 0.35, 0.45);
    });
  }

  // ── guide arrow: points along the path to the next objective ──
  buildGuide() {
    const shape = new THREE.Shape();
    shape.moveTo(0, 0.9); shape.lineTo(0.55, 0.1); shape.lineTo(0.2, 0.1); shape.lineTo(0.2, -0.6);
    shape.lineTo(-0.2, -0.6); shape.lineTo(-0.2, 0.1); shape.lineTo(-0.55, 0.1); shape.closePath();
    const m = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshBasicMaterial({ color: 0xffe28a, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    const holder = new THREE.Group();
    holder.add(m);
    holder.position.y = 0.08;
    this.arrow = this.add(holder);
    this.arrowMat = m.material;
    this.fields = new Map();
  }

  guideField(x, z) {
    const [i, j] = this.cellOf(x, z);
    const key = j * this.W + i;
    if (!this.fields.has(key)) {
      const [oi, oj] = this.openCell(i, j) ? [i, j] : this.nearestOpen(i, j);
      this.fields.set(key, this.field(oi, oj));
    }
    return this.fields.get(key);
  }

  /** Where the player should head next: { x, z } or null. */
  guideTarget() {
    const g = this.g, p = g.player.pos;
    if (this.portalOpen) return this.portalPos;
    const [pi, pj] = this.cellOf(p.x, p.z);
    const pk = pj * this.W + pi;
    const nearest = (list) => {
      let best = null, bd = Infinity;
      for (const o of list) {
        const d = this.guideField(o.x, o.z)[pk];
        if (d < bd) { bd = d; best = o; }
      }
      return best;
    };
    if (this.info.task === 'relics') return nearest(this.relics.filter((r) => !r.taken));
    if (this.info.task === 'shrines') return nearest(this.shrines.filter((s) => !s.done));
    if (this.info.task === 'boss') return this.bossSpawned ? null : { x: this.end.wx, z: this.end.wz };
    // slay: head deeper toward the portal room (rooms on the way wake up)
    return this.g.killed >= this.info.taskCount ? this.portalPos : { x: this.end.wx, z: this.end.wz };
  }

  updateGuide(dt) {
    const g = this.g, p = g.player.pos;
    const tgt = g.state === 'playing' ? this.guideTarget() : null;
    const dTarget = tgt ? Math.hypot(tgt.x - p.x, tgt.z - p.z) : 0;
    this.guideTo = tgt;
    if (!tgt || dTarget < 7) { this.arrow.visible = false; return; }
    const f = this.guideField(tgt.x, tgt.z);
    let [ci, cj] = this.cellOf(p.x, p.z);
    // walk 3 cells down the field
    for (let s = 0; s < 3; s++) {
      let best = f[cj * this.W + ci], bi = ci, bj = cj;
      for (const [dx, dy] of N4) {
        const ni = ci + dx, nj = cj + dy;
        if (!this.openCell(ni, nj)) continue;
        if (f[nj * this.W + ni] < best) { best = f[nj * this.W + ni]; bi = ni; bj = nj; }
      }
      ci = bi; cj = bj;
    }
    let dx = this.cx(ci) - p.x, dz = this.cz(cj) - p.z;
    if (Math.hypot(dx, dz) < 0.5) { dx = tgt.x - p.x; dz = tgt.z - p.z; }
    const a = Math.atan2(dx, dz);
    const cur = this.arrow.rotation.y;
    let d = ((a + Math.PI - cur) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; // shortest turn
    this.arrow.rotation.y = cur + d * Math.min(1, dt * 8);
    // the arrow mesh points along +Y of its shape = -Z after lying flat: turn by PI
    this.arrow.children[0].rotation.z = Math.PI;
    const ra = this.arrow.rotation.y;
    this.arrow.position.set(p.x + Math.sin(ra) * 2.4, 0.08, p.z + Math.cos(ra) * 2.4);
    this.arrow.visible = true;
    this.arrowMat.opacity = 0.35 + Math.sin(worldTime.value * 5) * 0.2;
    this.arrowMat.color.setHex(this.portalOpen ? this.info.theme.accent : 0xffe28a);
  }

  // ── minimap (fog of war: revealed around the player) ──
  buildMinimap() {
    const { W, H } = this;
    const map = document.createElement('canvas');
    map.width = W * MAP_PX; map.height = H * MAP_PX;
    const mc = map.getContext('2d');
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const v = this.grid[j * W + i];
      if (!v) continue;
      mc.fillStyle = v === 1 ? (this.wallCell(i, j) ? '#8a86a0' : '#a8a28a') : '#6e6a5e';
      mc.fillRect(i * MAP_PX, j * MAP_PX, MAP_PX, MAP_PX);
    }
    for (const pl of this.pools) {
      mc.fillStyle = pl.kind === 'lava' ? '#ff6a2a' : '#6ad84a';
      mc.beginPath();
      mc.arc((pl.x + this.offX) / CELL * MAP_PX, (pl.z + this.offZ) / CELL * MAP_PX, (pl.r / CELL) * MAP_PX, 0, Math.PI * 2);
      mc.fill();
    }
    this.mapImg = map;
    this.seen = document.createElement('canvas');
    this.seen.width = map.width; this.seen.height = map.height;
    this.seenCtx = this.seen.getContext('2d');
    this.seenCell = -1;
    const c = document.createElement('canvas');
    c.className = 'minimap';
    c.width = c.height = 176;
    this.g.overlay.appendChild(c);
    this.mini = c;
    this.miniCtx = c.getContext('2d');
  }

  drawMinimap() {
    const g = this.g, p = g.player.pos;
    const [pi, pj] = this.cellOf(p.x, p.z);
    const pk = pj * this.W + pi;
    if (pk !== this.seenCell) {
      this.seenCell = pk;
      const s = this.seenCtx;
      s.save();
      s.beginPath();
      s.arc((pi + 0.5) * MAP_PX, (pj + 0.5) * MAP_PX, 8 * MAP_PX, 0, Math.PI * 2);
      s.clip();
      s.drawImage(this.mapImg, 0, 0);
      s.restore();
    }
    const ctx = this.miniCtx, S = 176;
    const toMap = (x, z) => [((x + this.offX) / CELL) * MAP_PX, ((z + this.offZ) / CELL) * MAP_PX];
    const [mx, mz] = toMap(p.x, p.z);
    const ox = S / 2 - mx, oz = S / 2 - mz;
    ctx.clearRect(0, 0, S, S);
    ctx.fillStyle = 'rgba(8,6,14,0.72)';
    ctx.fillRect(0, 0, S, S);
    ctx.drawImage(this.seen, ox, oz);
    const dot = (x, z, color, r, shape) => {
      let [a, b] = toMap(x, z);
      a += ox; b += oz;
      const clampd = a < 6 || b < 6 || a > S - 6 || b > S - 6;
      a = Math.max(6, Math.min(S - 6, a)); b = Math.max(6, Math.min(S - 6, b));
      ctx.fillStyle = color;
      ctx.beginPath();
      if (shape === 'diamond') { ctx.moveTo(a, b - r); ctx.lineTo(a + r, b); ctx.lineTo(a, b + r); ctx.lineTo(a - r, b); ctx.closePath(); }
      else ctx.arc(a, b, clampd ? r * 0.8 : r, 0, Math.PI * 2);
      ctx.fill();
    };
    const css = (hex) => `#${hex.toString(16).padStart(6, '0')}`;
    for (const e of g.enemies) {
      if (!e.alive || Math.abs(e.pos.x - p.x) > 22 * 4 || Math.abs(e.pos.z - p.z) > 22 * 4) continue;
      const [a, b] = toMap(e.pos.x, e.pos.z);
      if (a + ox < 0 || b + oz < 0 || a + ox > S || b + oz > S) continue;
      dot(e.pos.x, e.pos.z, e.isBoss ? '#ff3a3a' : '#ff6a5a', e.isBoss ? 5 : 2.2);
    }
    for (const rl of this.relics) if (!rl.taken) dot(rl.x, rl.z, css(this.def.relic.color), 5, 'diamond');
    for (const sh of this.shrines) dot(sh.x, sh.z, sh.done ? '#ffe28a' : css(this.info.theme.accent), 4.5);
    if (this.info.bossLevel && !this.bossSpawned) dot(this.end.wx, this.end.wz, '#ff3a3a', 5);
    dot(this.portalPos.x, this.portalPos.z, this.portalOpen ? '#ffffff' : '#7a7a8a', 6);
    if (this.portalOpen) dot(this.portalPos.x, this.portalPos.z, css(this.info.theme.accent), 4);
    // player
    const a = Math.atan2(g.aimDir.x, g.aimDir.z);
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.rotate(-a + Math.PI);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -6); ctx.lineTo(4.5, 5); ctx.lineTo(0, 2.5); ctx.lineTo(-4.5, 5); ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // ── HUD ──
  hudTask() {
    const info = this.info, d = this.def, g = this.g;
    let cur = 0, total = info.taskCount, icon = '☠', label = '';
    if (info.task === 'slay') { cur = Math.min(g.killed, total); label = 'monsters banished'; }
    if (info.task === 'relics') { cur = this.relics.filter((r) => r.taken).length; icon = d.relic.icon; label = `${d.relic.name}s`; }
    if (info.task === 'shrines') {
      cur = this.shrines.filter((s) => s.done).length; icon = d.shrine.icon; label = `${d.shrine.name}s`;
      const act = this.shrines.find((s) => !s.done && s.t > 0);
      if (act) label += ` · ${Math.round(act.t * 100)}%`;
    }
    if (info.task === 'boss') { cur = this.taskDone ? 1 : 0; total = 1; icon = '👑'; label = this.taskDone ? 'boss defeated' : this.bossSpawned ? `slay ${BOSS_DEFS[info.boss || info.mini]?.name || 'the boss'}` : 'find the boss'; }
    return { icon, cur, total, label, text: taskText(info), portal: this.portalOpen, dungeon: d.name };
  }

  dispose() {
    for (const o of this.objects) {
      this.scene.remove(o);
      o.traverse?.((c) => {
        if (c.geometry && !c.geometry.userData.shared) c.geometry.dispose();
        if (c.material && !c.material.userData?.shared) { c.material.map?.dispose(); c.material.dispose(); }
      });
    }
    this.env.dispose();
    this.maskTex?.dispose();
    this.groundTex?.forEach((t) => t.dispose());
    this.mini?.remove();
  }
}
