import * as THREE from 'three';
import { energyBeamMaterial } from '../shaders/EnergyMaterials';

// ── Shared geometry cache (never disposed) ─────────────
const geoCache = new Map();
export function G(kind, ...a) {
  const key = kind + ':' + a.join(',');
  let g = geoCache.get(key);
  if (!g) {
    switch (kind) {
      case 'box': g = new THREE.BoxGeometry(...a); break;
      case 'sphere': g = new THREE.SphereGeometry(...a); break;
      case 'cone': g = new THREE.ConeGeometry(...a); break;
      case 'cyl': g = new THREE.CylinderGeometry(...a); break;
      case 'torus': g = new THREE.TorusGeometry(...a); break;
      case 'ico': g = new THREE.IcosahedronGeometry(...a); break;
      case 'dodeca': g = new THREE.DodecahedronGeometry(...a); break;
      case 'oct': g = new THREE.OctahedronGeometry(...a); break;
      case 'ring': g = new THREE.RingGeometry(...a); break;
      case 'circle': g = new THREE.CircleGeometry(...a); break;
      case 'plane': g = new THREE.PlaneGeometry(...a); break;
      case 'rectz': // unit plane lying flat, extending from z=0 to z=1
        g = new THREE.PlaneGeometry(1, 1);
        g.rotateX(-Math.PI / 2);
        g.translate(0, 0, 0.5);
        break;
      default: throw new Error('unknown geo ' + kind);
    }
    g.userData.shared = true;
    geoCache.set(key, g);
  }
  return g;
}

// ── Glow sprite ────────────────────────────────────────
let glowTex;
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.8)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

const GLOW_HDR = 1.5;
const spriteMats = new Map();
export function glowMaterial(color, opacity = 1) {
  const key = color + '_' + opacity;
  let m = spriteMats.get(key);
  if (!m) {
    m = new THREE.SpriteMaterial({
      // HDR tint: the bright centre of every glow crosses the bloom threshold
      map: glowTexture(), color: new THREE.Color(color).multiplyScalar(GLOW_HDR), transparent: true, opacity,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    m.userData.shared = true;
    spriteMats.set(key, m);
  }
  return m;
}
export function makeGlow(color, scale, opacity = 1) {
  const s = new THREE.Sprite(glowMaterial(color, opacity));
  s.scale.set(scale, scale, 1);
  return s;
}

const basicCache = new Map();
/** Shared unlit material (for projectile cores, orbs). */
export function sharedBasic(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  let m = basicCache.get(key);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color, ...opts });
    m.userData.shared = true;
    basicCache.set(key, m);
  }
  return m;
}
const stdCache = new Map();
export function sharedStd(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  let m = stdCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true, ...opts });
    m.userData.shared = true;
    stdCache.set(key, m);
  }
  return m;
}

export function disposeObj(obj) {
  obj.traverse((o) => {
    if (o.material) {
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) if (!m.userData.shared) m.dispose();
    }
    if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
  });
}

// ── GPU particle system (single draw call) ─────────────
const VS = /* glsl */ `
  attribute float size;
  attribute float alpha;
  attribute vec3 pcolor;
  varying vec3 vColor;
  varying float vAlpha;
  uniform float uScale;
  void main() {
    vColor = pcolor;
    vAlpha = alpha;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = size * uScale / max(0.1, -mv.z);
    gl_Position = projectionMatrix * mv;
  }
`;
const FS = /* glsl */ `
  varying vec3 vColor;
  varying float vAlpha;
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c);
    if (d > 0.5) discard;
    float a = pow(1.0 - d * 2.0, 1.5);
    gl_FragColor = vec4(vColor, a * vAlpha);
  }
`;

const _col = new THREE.Color();

export class Particles {
  constructor(scene, max = 6000) {
    this.max = max;
    this.cursor = 0;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.vel = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.base = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    this.aPos = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.aCol = new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage);
    this.aSize = new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage);
    this.aAlpha = new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.aPos);
    geo.setAttribute('pcolor', this.aCol);
    geo.setAttribute('size', this.aSize);
    geo.setAttribute('alpha', this.aAlpha);
    this.geo = geo;
    this.uniforms = { uScale: { value: 600 } };
    this.mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader: VS, fragmentShader: FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(geo, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 10;
    scene.add(this.points);
  }

  spawn(x, y, z, vx, vy, vz, color, size, life, grav = 0, drag = 0) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const i3 = i * 3;
    this.pos[i3] = x; this.pos[i3 + 1] = y; this.pos[i3 + 2] = z;
    this.vel[i3] = vx; this.vel[i3 + 1] = vy; this.vel[i3 + 2] = vz;
    _col.set(color);
    this.col[i3] = _col.r; this.col[i3 + 1] = _col.g; this.col[i3 + 2] = _col.b;
    this.base[i] = size; this.size[i] = size;
    this.life[i] = life; this.maxLife[i] = life;
    this.grav[i] = grav; this.drag[i] = drag;
    this.alpha[i] = 1;
  }

  /** Burst of particles from a point. */
  burst(pos, color, count, o = {}) {
    const speed = o.speed ?? 5, size = o.size ?? 0.4, life = o.life ?? 0.6;
    const up = o.up ?? 0, grav = o.grav ?? 0, drag = o.drag ?? 1.5;
    const flat = o.flat ?? false, spread = o.spread ?? 0;
    const c = new THREE.Color(color);
    const c2 = o.color2 != null ? new THREE.Color(o.color2) : null;
    for (let n = 0; n < count; n++) {
      let dx = Math.random() * 2 - 1, dy = flat ? 0 : Math.random() * 2 - 1, dz = Math.random() * 2 - 1;
      const l = Math.hypot(dx, dy, dz) || 1;
      const s = speed * (0.35 + Math.random() * 0.65);
      dx = (dx / l) * s; dy = (dy / l) * s + up * (0.5 + Math.random() * 0.5); dz = (dz / l) * s;
      const cc = c2 && Math.random() < 0.5 ? c2 : c;
      _col.copy(cc).multiplyScalar(0.75 + Math.random() * 0.4);
      this.spawn(
        pos.x + (Math.random() - 0.5) * spread, pos.y + (Math.random() - 0.5) * spread * 0.3, pos.z + (Math.random() - 0.5) * spread,
        dx, dy, dz, _col.getHex(), size * (0.6 + Math.random() * 0.8), life * (0.6 + Math.random() * 0.7), grav, drag,
      );
    }
  }

  update(dt) {
    const { pos, vel, life, maxLife, grav, drag, alpha, size, base } = this;
    for (let i = 0; i < this.max; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) { alpha[i] = 0; size[i] = 0; continue; }
      const i3 = i * 3;
      vel[i3 + 1] -= grav[i] * dt;
      const d = Math.max(0, 1 - drag[i] * dt);
      vel[i3] *= d; vel[i3 + 1] *= d; vel[i3 + 2] *= d;
      pos[i3] += vel[i3] * dt; pos[i3 + 1] += vel[i3 + 1] * dt; pos[i3 + 2] += vel[i3 + 2] * dt;
      if (pos[i3 + 1] < 0.02) { pos[i3 + 1] = 0.02; vel[i3 + 1] *= -0.3; }
      const k = life[i] / maxLife[i];
      alpha[i] = Math.min(1, k * 1.6);
      size[i] = base[i] * (0.35 + 0.65 * k);
    }
    this.aPos.needsUpdate = true; this.aCol.needsUpdate = true;
    this.aSize.needsUpdate = true; this.aAlpha.needsUpdate = true;
  }

  dispose() {
    this.geo.dispose();
    this.mat.dispose();
  }
}

// ── Timed visual effects (rings, bolts, pillars…) ─────
export class Fx {
  constructor(scene) { this.scene = scene; this.list = []; }
  add(obj, life, update) {
    this.scene.add(obj);
    this.list.push({ obj, t: 0, life, update });
    update?.(obj, 0, 0);
    return obj;
  }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const f = this.list[i];
      f.t += dt;
      const k = Math.min(1, f.t / f.life);
      f.update?.(f.obj, k, dt);
      if (f.t >= f.life) {
        this.scene.remove(f.obj);
        disposeObj(f.obj);
        this.list.splice(i, 1);
      }
    }
  }
}

const addMat = (color, opacity = 1) => new THREE.MeshBasicMaterial({
  color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
});

export function ringFx(fx, pos, color, r0, r1, life = 0.45, y = 0.12, opacity = 0.9) {
  const m = new THREE.Mesh(G('ring', 0.82, 1, 64), addMat(color, opacity));
  m.rotation.x = -Math.PI / 2;
  m.position.set(pos.x, y, pos.z);
  fx.add(m, life, (o, k) => {
    const e = 1 - Math.pow(1 - k, 3);
    const r = r0 + (r1 - r0) * e;
    o.scale.set(r, r, r);
    o.material.opacity = opacity * (1 - k);
  });
}

export function discFx(fx, pos, color, r, life = 0.35, opacity = 0.6) {
  const m = new THREE.Mesh(G('circle', 1, 48), addMat(color, opacity));
  m.rotation.x = -Math.PI / 2;
  m.position.set(pos.x, 0.1, pos.z);
  m.scale.setScalar(r);
  fx.add(m, life, (o, k) => { o.material.opacity = opacity * (1 - k); });
}

export function flashFx(fx, pos, color, size, life = 0.3) {
  const mat = new THREE.SpriteMaterial({
    map: glowTexture(), color, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const s = new THREE.Sprite(mat);
  s.position.copy(pos);
  fx.add(s, life, (o, k) => {
    const sc = size * (0.6 + k * 0.8);
    o.scale.set(sc, sc, 1);
    o.material.opacity = 1 - k;
  });
}

export function pillarFx(fx, pos, color, radius, height, life = 0.6) {
  const grp = new THREE.Group();
  // outer: scrolling-noise beam shader; inner: hot white core (HDR -> blooms)
  const outer = new THREE.Mesh(G('cyl', 1, 1, 1, 24, 1, true), energyBeamMaterial({ color, streak: 0xffffff, intensity: 0.6, streakIntensity: 0.9 }));
  const inner = new THREE.Mesh(G('cyl', 1, 1, 1, 16, 1, true), addMat(new THREE.Color(0xffffff).multiplyScalar(1.1), 0.6));
  grp.add(outer, inner);
  grp.position.set(pos.x, height / 2, pos.z);
  fx.add(grp, life, (o, k) => {
    const w = k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85;
    outer.scale.set(radius * (0.4 + w * 0.6), height, radius * (0.4 + w * 0.6));
    inner.scale.set(radius * 0.35 * w, height, radius * 0.35 * w);
    outer.material.userData.uOpacity.value = w;
    inner.material.opacity = 0.85 * w;
  });
}

/** Jagged lightning bolt between two points. */
export function boltFx(fx, from, to, color, life = 0.22, width = 0.07) {
  const pts = [];
  const dist = from.distanceTo(to);
  const segs = Math.max(3, Math.ceil(dist / 1.1));
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const p = new THREE.Vector3().lerpVectors(from, to, t);
    if (i > 0 && i < segs) {
      const j = Math.min(1.2, dist * 0.08);
      p.x += (Math.random() - 0.5) * j; p.y += (Math.random() - 0.5) * j; p.z += (Math.random() - 0.5) * j;
    }
    pts.push(p);
  }
  const path = new THREE.CurvePath();
  for (let i = 0; i < pts.length - 1; i++) path.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
  const grp = new THREE.Group();
  const core = new THREE.Mesh(new THREE.TubeGeometry(path, segs * 2, width, 4, false), addMat(0xffffff, 1));
  const glow = new THREE.Mesh(new THREE.TubeGeometry(path, segs * 2, width * 3.5, 6, false), addMat(color, 0.45));
  grp.add(core, glow);
  fx.add(grp, life, (o, k) => {
    const f = (1 - k) * (0.6 + Math.random() * 0.4);
    core.material.opacity = f;
    glow.material.opacity = 0.45 * f;
  });
}

export function spikeFx(fx, pos, color, height = 2.2, life = 0.9) {
  const grp = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.9, flatShading: true, transparent: true });
  for (let i = 0; i < 3; i++) {
    const c = new THREE.Mesh(G('cone', 0.42, 1, 5), mat);
    c.position.set((Math.random() - 0.5) * 0.8, 0, (Math.random() - 0.5) * 0.8);
    c.rotation.set((Math.random() - 0.5) * 0.5, Math.random() * 3, (Math.random() - 0.5) * 0.5);
    c.userData.h = height * (0.6 + Math.random() * 0.5);
    c.castShadow = true;
    grp.add(c);
  }
  grp.position.set(pos.x, 0, pos.z);
  fx.add(grp, life, (o, k) => {
    const grow = k < 0.12 ? k / 0.12 : k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
    o.children.forEach((c) => {
      const h = c.userData.h * Math.max(0.01, grow);
      c.scale.set(1, h, 1);
      c.position.y = h / 2 - 0.1;
    });
    mat.opacity = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
  });
}
