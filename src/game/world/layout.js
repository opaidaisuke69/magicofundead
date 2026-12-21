// Dungeon layout generator: a grid of 4x4 m cells with rooms joined by corridors.
// A main route runs from the start room (player spawn) to the end room (portal / boss arena);
// side rooms branch off it, and a few extra links make loops so it is not a single line.
// Deterministic per seed, so a level always has the same map.

export const CELL = 4;

export function makeRng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (a0, b0) => a0 + next() * (b0 - a0),
    int: (a0, b0) => Math.floor(a0 + next() * (b0 - a0 + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    chance: (p) => next() < p,
  };
}

/**
 * opts: { seed, rooms, style: 'rect' | 'organic', roomMin, roomMax, endSize, corridor, loops }
 * Returns { W, H, grid (Uint8Array, 0 = blocked, 1 = room, 2 = corridor), roomId (Int16Array),
 *           rooms: [{ id, cx, cy, w, h, kind, depth }], start, end }
 */
export function generateLayout(opts) {
  const r = makeRng(opts.seed);
  const style = opts.style || 'rect';
  const nRooms = Math.max(3, opts.rooms);
  const nMain = Math.max(3, Math.round(nRooms * 0.62));
  const roomMin = opts.roomMin ?? 4, roomMax = opts.roomMax ?? 7;
  const rooms = [];
  const links = [];

  const overlaps = (cx, cy, w, h, pad = 2) => rooms.some((o) =>
    Math.abs(cx - o.cx) * 2 < w + o.w + pad * 2 && Math.abs(cy - o.cy) * 2 < h + o.h + pad * 2);

  const addRoom = (cx, cy, w, h, kind, depth) => {
    const room = { id: rooms.length, cx, cy, w, h, kind, depth };
    rooms.push(room);
    return room;
  };

  // place a room next to `from`, heading roughly along `dir`
  const placeNear = (from, dir, w, h, spread, gapMin, gapMax) => {
    for (let tries = 0; tries < 60; tries++) {
      const a = dir + r.range(-spread, spread) * (1 + tries / 30);
      const gap = r.range(gapMin, gapMax) + tries * 0.15;
      const dist = (Math.abs(Math.cos(a)) * (from.w + w) + Math.abs(Math.sin(a)) * (from.h + h)) / 2 + gap;
      const cx = Math.round(from.cx + Math.cos(a) * dist);
      const cy = Math.round(from.cy + Math.sin(a) * dist);
      if (!overlaps(cx, cy, w, h)) return { cx, cy, a };
    }
    return null;
  };

  const start = addRoom(0, 0, 5, 5, 'start', 0);
  let dir = r.range(0, Math.PI * 2);
  let prev = start;
  const main = [start];
  for (let k = 1; k < nMain; k++) {
    const last = k === nMain - 1;
    const w = last ? opts.endSize : r.int(roomMin, roomMax);
    const h = last ? opts.endSize : r.int(roomMin, roomMax);
    const spot = placeNear(prev, dir, w, h, 0.85, 3, 6);
    if (!spot) break;
    const room = addRoom(spot.cx, spot.cy, w, h, last ? 'end' : 'main', k);
    links.push([prev, room]);
    dir = dir * 0.55 + spot.a * 0.45 + r.range(-0.5, 0.5);
    prev = room;
    main.push(room);
  }
  // the last main room is always the end (even if placement ran out early)
  const end = main[main.length - 1];
  end.kind = 'end';

  // side rooms branch from main-route rooms (never from the end room)
  const branchFrom = main.filter((m) => m.kind !== 'end');
  for (let k = main.length; k < nRooms; k++) {
    const from = r.pick(branchFrom.concat(rooms.filter((x) => x.kind === 'side')));
    const w = r.int(roomMin, roomMax - 1), h = r.int(roomMin, roomMax - 1);
    const spot = placeNear(from, r.range(0, Math.PI * 2), w, h, 0.6, 3, 5);
    if (!spot) continue;
    const room = addRoom(spot.cx, spot.cy, w, h, 'side', from.depth + 1);
    links.push([from, room]);
  }
  // a few loops between close rooms (not into the end room, so the portal stays at the route's end)
  const loops = opts.loops ?? Math.floor(nRooms / 6);
  for (let k = 0; k < loops; k++) {
    const a = r.pick(rooms), cands = rooms.filter((b) => b !== a && b.kind !== 'end' && a.kind !== 'end'
      && !links.some(([x, y]) => (x === a && y === b) || (x === b && y === a))
      && Math.hypot(a.cx - b.cx, a.cy - b.cy) < (a.w + b.w) / 2 + 9);
    if (cands.length) links.push([a, r.pick(cands)]);
  }

  // ── rasterise ──
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const m of rooms) {
    minX = Math.min(minX, m.cx - m.w / 2); maxX = Math.max(maxX, m.cx + m.w / 2);
    minY = Math.min(minY, m.cy - m.h / 2); maxY = Math.max(maxY, m.cy + m.h / 2);
  }
  const PAD = 6;
  const ox = Math.floor(minX) - PAD, oy = Math.floor(minY) - PAD;
  const W = Math.ceil(maxX) - ox + PAD, H = Math.ceil(maxY) - oy + PAD;
  const grid = new Uint8Array(W * H);
  const roomId = new Int16Array(W * H).fill(-1);
  for (const m of rooms) { m.cx -= ox; m.cy -= oy; }

  const set = (x, y, v, id = -1) => {
    if (x < 2 || y < 2 || x >= W - 2 || y >= H - 2) return;
    const i = y * W + x;
    if (v === 1 || grid[i] === 0) grid[i] = v;
    if (id >= 0) roomId[i] = id;
  };

  for (const m of rooms) {
    const x0 = Math.round(m.cx - m.w / 2), y0 = Math.round(m.cy - m.h / 2);
    m.x0 = x0; m.y0 = y0; m.x1 = x0 + m.w - 1; m.y1 = y0 + m.h - 1;
    for (let y = y0; y < y0 + m.h; y++) {
      for (let x = x0; x < x0 + m.w; x++) {
        if (style === 'organic') {
          // rounded clearing with a ragged edge
          const nx = (x + 0.5 - m.cx) / (m.w / 2), ny = (y + 0.5 - m.cy) / (m.h / 2);
          const rr = nx * nx + ny * ny;
          if (rr > 1.15 + r.range(-0.25, 0.2)) continue;
        }
        set(x, y, 1, m.id);
      }
    }
    if (style === 'organic') {
      // knock a few bites out of / bumps into the edge
      for (let k = 0; k < Math.max(2, (m.w + m.h) / 3); k++) {
        const a = r.range(0, Math.PI * 2);
        const bx = Math.round(m.cx + Math.cos(a) * (m.w / 2 + 0.4)), by = Math.round(m.cy + Math.sin(a) * (m.h / 2 + 0.4));
        set(bx, by, 1, m.id);
      }
    }
  }

  // corridors: L-shaped, `corridor` cells wide; organic style wobbles a little
  const cw = opts.corridor ?? 2;
  const carve = (x, y) => {
    for (let dy = 0; dy < cw; dy++) for (let dx = 0; dx < cw; dx++) set(x + dx - (cw >> 1), y + dy - (cw >> 1), 2);
  };
  for (const [a, b] of links) {
    let x = Math.round(a.cx), y = Math.round(a.cy);
    const tx = Math.round(b.cx), ty = Math.round(b.cy);
    const xFirst = r.chance(0.5);
    let wob = 0;
    const stepX = () => { while (x !== tx) { x += Math.sign(tx - x); if (style === 'organic' && r.chance(0.15)) wob = Math.max(-1, Math.min(1, wob + (r.chance(0.5) ? 1 : -1))); carve(x, y + wob); } };
    const stepY = () => { while (y !== ty) { y += Math.sign(ty - y); if (style === 'organic' && r.chance(0.15)) wob = Math.max(-1, Math.min(1, wob + (r.chance(0.5) ? 1 : -1))); carve(x + wob, y); } };
    if (xFirst) { stepX(); wob = 0; stepY(); } else { stepY(); wob = 0; stepX(); }
  }

  // drop single blocked cells left inside open space (no pointless one-cell pillars)
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = y * W + x;
      if (grid[i]) continue;
      let open = 0;
      if (grid[i - 1]) open++; if (grid[i + 1]) open++; if (grid[i - W]) open++; if (grid[i + W]) open++;
      if (open >= 3) grid[i] = 2;
    }
  }

  return { W, H, grid, roomId, rooms, start, end, links, ox, oy, rng: r };
}
