import * as THREE from 'three';
import { gsap } from './VfxClock';
import { ELEMENT_VFX } from './SkillVFX';
import { MOBILE } from './Quality';

/**
 * Melee combat VFX in three phases, on top of the shared particle styles (ParticleFX):
 *
 *   1. wind-up    – energy spirals in to the weapon hand, the body glows (HitFlash.charge),
 *                   pebbles lift off the ground around the attacker's feet
 *   2. execution  – a jagged crescent ribbon with a white-hot core and neon edge sweeps
 *                   across the swing, followed by two fading afterimages and speed streaks
 *   3. impact     – white core flash, sparks, energy burst, radial shock rings, debris,
 *                   embers that thin into wisps of smoke, and a glowing scorch mark that
 *                   cools on the ground
 *
 * Everything is pooled and created up front: no geometry, material or shader is built in
 * the middle of a fight.
 */
const SLASHES = MOBILE ? 10 : 18;
const PEBBLES = MOBILE ? 48 : 96;
const SCORCH = MOBILE ? 12 : 24;
const TAU = Math.PI * 2;

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _c = new THREE.Color();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const easeOutExpo = (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t));

// ── crescent slash ───────────────────────────────────────────────────
const SLASH_VERT = /* glsl */ `
  varying vec3 vP;
  void main() {
    vP = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const SLASH_FRAG = /* glsl */ `
  uniform vec3 uCore;
  uniform vec3 uEdge;
  uniform float uHead;
  uniform float uFade;
  uniform float uArc;
  uniform float uSeed;
  varying vec3 vP;
  void main() {
    float r = length(vP.xz);
    float u = atan(vP.x, vP.z) / uArc + 0.5;          // 0..1 along the swing, 0.5 = straight ahead
    if (u < 0.0 || u > 1.0) discard;
    float v = (r - 0.3) / 0.7;                           // 0 inner rim .. 1 outer rim
    float w = sin(3.14159 * u);                          // crescent: thick mid-swing, pointed ends
    float jag = (sin(u * 61.0 + uSeed) * 0.55 + sin(u * 149.0 + uSeed * 2.3) * 0.45) * 0.1 * w;
    float outer = 0.6 + 0.42 * w + jag;
    float inner = 0.6 - 0.58 * w;
    if (v > outer || v < inner) discard;
    float t = (v - inner) / max(outer - inner, 1e-3);   // 0..1 across the blade
    float along = uHead - u;                             // > 0 behind the leading edge
    if (along < 0.0) discard;
    float tail = exp(-along * 2.6);
    float core = smoothstep(0.4, 0.78, t) * (1.0 - smoothstep(0.9, 1.0, t));
    vec3 col = mix(uEdge, uCore, core * core);
    float a = smoothstep(0.0, 0.22, t) * (1.0 - smoothstep(0.94, 1.0, t)) * tail * uFade;
    gl_FragColor = vec4(col * (1.6 + 3.6 * core) * a, a);
  }`;

function slashGeometry() {
  const g = new THREE.RingGeometry(0.3, 1, 56, 5);
  g.rotateX(-Math.PI / 2); // lie in XZ, forward = +Z
  return g;
}

// ── scorch decal texture: charred disc with a hot rim ─────────────────
function scorchTextures() {
  const mk = (draw) => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    draw(c.getContext('2d'));
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
  const blotch = (ctx, fill) => {
    // irregular burn: overlapping soft blobs
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * TAU, d = Math.random() * 34;
      const x = 64 + Math.cos(a) * d, y = 64 + Math.sin(a) * d, r = 12 + Math.random() * 22;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      fill(g);
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
    }
  };
  const dark = mk((ctx) => blotch(ctx, (g) => { g.addColorStop(0, 'rgba(10,6,4,0.55)'); g.addColorStop(1, 'rgba(10,6,4,0)'); }));
  const glow = mk((ctx) => {
    blotch(ctx, (g) => { g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.65, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)'); });
    // ember flecks
    for (let i = 0; i < 40; i++) {
      const a = Math.random() * TAU, d = 10 + Math.random() * 44;
      ctx.fillStyle = `rgba(255,255,255,${0.4 + Math.random() * 0.6})`;
      ctx.fillRect(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 2, 2);
    }
  });
  return { dark, glow };
}

export class CombatFX {
  /** vfx: the engine's SkillVFX (particles, impact lights, rings, camera shake). */
  constructor(scene, vfx) {
    this.scene = scene;
    this.vfx = vfx;
    this.p = vfx.particles;
    this.time = 0;
    this.scorchAt = -1;

    // crescent slashes
    const geo = slashGeometry();
    this.slashGeo = geo;
    this.slashes = [];
    for (let i = 0; i < SLASHES; i++) {
      const mat = new THREE.ShaderMaterial({
        vertexShader: SLASH_VERT, fragmentShader: SLASH_FRAG,
        uniforms: {
          uCore: { value: new THREE.Color() }, uEdge: { value: new THREE.Color() },
          uHead: { value: 0 }, uFade: { value: 0 }, uArc: { value: 2.4 }, uSeed: { value: 0 },
        },
        // drawn over bodies: at close range the swing passes through the target, and from the
        // top-down camera a depth-tested ribbon would be hidden behind it
        transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 20;
      scene.add(mesh);
      this.slashes.push({ mesh, mat, t: 0, delay: 0, dur: 0, busy: false, k: 1 });
    }

    // levitating pebbles (wind-up)
    const pebMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, flatShading: true });
    this.pebMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.14, 0), pebMat, PEBBLES);
    this.pebMesh.frustumCulled = false;
    this.pebMesh.castShadow = false;
    this.pebbles = [];
    for (let i = 0; i < PEBBLES; i++) {
      this.pebbles.push({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, h: 0, t: 0, rise: 0.4, spin: 0, s: 1, owner: null, falling: false });
      this.pebMesh.setMatrixAt(i, _m.makeScale(0, 0, 0));
      this.pebMesh.setColorAt(i, _c.setHex(0x7a6a5a));
    }
    scene.add(this.pebMesh);

    // scorch decals
    const tex = scorchTextures();
    this.scorchTex = tex;
    this.scorchGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
    this.scorches = [];
    for (let i = 0; i < SCORCH; i++) {
      const dark = new THREE.Mesh(this.scorchGeo, new THREE.MeshBasicMaterial({ map: tex.dark, transparent: true, depthWrite: false, opacity: 0 }));
      const glow = new THREE.Mesh(this.scorchGeo, new THREE.MeshBasicMaterial({ map: tex.glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, toneMapped: false }));
      dark.renderOrder = 2; glow.renderOrder = 3;
      dark.visible = glow.visible = false;
      scene.add(dark, glow);
      this.scorches.push({ dark, glow, t: 0, life: 0, busy: false });
    }

    this.windups = []; // { e, t, dur, color, acc, ang, peb: [] }
  }

  colorsFor(element, fallback = 0xff8a3a) {
    const fx = ELEMENT_VFX[element];
    return fx ? { core: fx.core, main: fx.main, motes: fx.motes, smoke: fx.smoke ?? 0x2a2420 } : { core: 0xffffff, main: fallback, motes: fallback, smoke: 0x2a2420 };
  }

  // ═══════════════════ 1 · WIND-UP ═══════════════════
  /**
   * The attacker gathers energy for `dur` seconds. hand(out) returns the weapon hand's world
   * position each frame. Released by slash() or when the time runs out.
   */
  windup(e, dur, color, hand) {
    this.cancelWindup(e);
    e.ch.flash.charge(color, dur);
    // spiral arms run hotter than the body glow so they read against it
    const w = { e, t: 0, dur, color: new THREE.Color(color), hot: new THREE.Color(color).lerp(_c.set(0xffffff), 0.45), acc: 0, ang: Math.random() * TAU, hand, peb: [] };
    // 3-5 pebbles lift around the feet
    const n = MOBILE ? 2 : 3 + ((Math.random() * 3) | 0);
    for (let k = 0; k < n; k++) {
      const i = this.pebbles.findIndex((p) => !p.on);
      if (i < 0) break;
      const p = this.pebbles[i];
      const a = Math.random() * TAU, d = e.radius + 0.3 + Math.random() * 0.7;
      Object.assign(p, {
        on: true, falling: false, owner: w, t: 0, rise: dur * (0.6 + Math.random() * 0.4),
        x: e.pos.x + Math.cos(a) * d, y: 0.05, z: e.pos.z + Math.sin(a) * d,
        h: 0.35 + Math.random() * 0.8, spin: Math.random() * TAU, s: 0.6 + Math.random() * 0.9,
      });
      this.pebMesh.setColorAt(i, _c.setHex(0x6a5e52).lerp(w.color, 0.15));
      w.peb.push(i);
    }
    if (this.pebMesh.instanceColor) this.pebMesh.instanceColor.needsUpdate = true;
    this.windups.push(w);
    return w;
  }

  cancelWindup(e) {
    const i = this.windups.findIndex((w) => w.e === e);
    if (i < 0) return;
    this.dropPebbles(this.windups[i], 0);
    this.windups.splice(i, 1);
    e.ch.flash.release();
  }

  dropPebbles(w, fling) {
    for (const i of w.peb) {
      const p = this.pebbles[i];
      if (!p.on || p.owner !== w) continue;
      p.falling = true;
      p.owner = null;
      const dx = p.x - w.e.pos.x, dz = p.z - w.e.pos.z, l = Math.hypot(dx, dz) || 1;
      p.vx = (dx / l) * fling * (0.6 + Math.random());
      p.vz = (dz / l) * fling * (0.6 + Math.random());
      p.vy = fling * 0.6 + Math.random();
    }
    w.peb = [];
  }

  // ═══════════════════ 2 · EXECUTION ═══════════════════
  /**
   * Crescent swing in front of `e` (facing `face`, radius `reach`), in `color`.
   * Afterimages trail the main ribbon; streaks sell the speed.
   */
  slash(e, face, reach, color, o = {}) {
    const w = this.windups.find((x) => x.e === e);
    if (w) { this.dropPebbles(w, 2.2); this.windups.splice(this.windups.indexOf(w), 1); }
    e.ch.flash.release();
    const y = o.y ?? Math.max(0.7, e.height * 0.5) + (e.yOff || 0);
    const tilt = (Math.random() - 0.5) * 0.7;
    const flip = Math.random() < 0.5 ? -1 : 1;
    const arc = o.arc ?? 2.8;
    const seed = Math.random() * 100;
    const k = o.scale ?? 1;
    this.spawnSlash(e.pos, y, face, tilt, flip, reach * k, arc, color, seed, 0, 1);
    this.spawnSlash(e.pos, y, face - flip * 0.22, tilt, flip, reach * k * 0.94, arc, color, seed + 7, 0.035, 0.5);
    this.spawnSlash(e.pos, y, face - flip * 0.42, tilt, flip, reach * k * 0.88, arc, color, seed + 13, 0.07, 0.25);
    // speed streaks along the swing (motion blur)
    const fx = Math.sin(face), fz = Math.cos(face);
    _v.set(e.pos.x + fx * reach * 0.7, y, e.pos.z + fz * reach * 0.7);
    this.p.burst('zaps', _v, 6, { color, intensity: 3, speed: [9, 15], size: [0.04, 0.08], life: [0.06, 0.12], radius: reach * 0.35 });
    this.p.burst('flash', _v, 1, { color: 0xffffff, intensity: 2.2, size: [0.5, 0.7], life: [0.06, 0.08], speed: [0, 0] });
  }

  spawnSlash(pos, y, face, tilt, flip, reach, arc, color, seed, delay, k) {
    const s = this.slashes.find((x) => !x.busy);
    if (!s) return;
    s.busy = true;
    s.t = -delay;
    s.dur = 0.34;
    s.k = k;
    const { mesh, mat } = s;
    mesh.position.set(pos.x, y, pos.z);
    mesh.rotation.set(0, face, tilt * flip, 'YXZ');
    mesh.scale.set(reach * flip, reach, reach);
    mat.uniforms.uEdge.value.set(color).multiplyScalar(3);
    mat.uniforms.uCore.value.set(0xffffff).lerp(_c.set(color), 0.12);
    mat.uniforms.uArc.value = arc;
    mat.uniforms.uSeed.value = seed;
    mat.uniforms.uHead.value = 0;
    mat.uniforms.uFade.value = 0;
    mesh.visible = false;
  }

  // ═══════════════════ 3 · IMPACT ═══════════════════
  /**
   * Impact on a body. at: hit point (chest height). dir: push direction (unit, XZ).
   * tier: 'light' | 'heavy' | 'kill'. colors: { core, main, motes, smoke }.
   */
  impact(at, dir, tier, colors, o = {}) {
    const p = this.p;
    const heavy = tier !== 'light';
    const s = tier === 'kill' ? 1.4 : heavy ? 1.15 : 0.65;
    // single-frame white-hot flash + element bloom
    p.burst('flash', at, 1, { color: 0xffffff, intensity: 4.5, size: [0.9 * s, 1.1 * s], life: [0.05, 0.07], speed: [0, 0] });
    p.burst('flash', at, 1, { color: colors.main, intensity: 2.6, size: [1.5 * s, 1.9 * s], life: [0.14, 0.2], speed: [0, 0] });
    // sparks spray out of the exit side
    _v.copy(at).addScaledVector(dir, 0.35);
    p.burst('sparks', _v, heavy ? 16 : 6, { color: colors.main, intensity: 3.2, speed: [5, heavy ? 12 : 8], size: [0.05, 0.1], life: [0.15, heavy ? 0.45 : 0.3], radius: 0.15 });
    p.burst('sparks', _v, heavy ? 6 : 2, { color: 0xffffff, intensity: 3.5, speed: [7, 14], size: [0.04, 0.07], life: [0.08, 0.18], radius: 0.1 });
    if (!heavy && !o.crit) return;

    // energy burst + radial shockwaves (camera-facing ring and a ground ring)
    p.burst('flare', at, 1, { color: colors.main, intensity: 2.6, size: [2.2 * s, 2.6 * s], life: [0.12, 0.16], speed: [0, 0] });
    p.burst('shock', at, 1, { color: colors.core, intensity: 2.4, size: [2.4 * s, 2.8 * s], life: [0.22, 0.28], speed: [0, 0] });
    if (heavy) {
      this.vfx.ring(_v.set(at.x, 0, at.z), colors.main, 0.3, 2.6 * s, 0.36, 0.1);
      // flying debris + embers, thinning into smoke
      _v.set(at.x, 0.4, at.z);
      p.burst('debris', _v, 8, { color: o.ground ?? 0x5a4a3a, intensity: 0.9, speed: [4, 8], size: [0.08, 0.18], life: [0.45, 0.8], radius: 0.4 });
      p.burst('motes', at, MOBILE ? 4 : 9, { color: colors.motes, intensity: 2.6, speed: [1.2, 3.5], size: [0.08, 0.16], life: [0.6, 1.1], radius: 0.4 });
      const sx = at.x, sy = at.y, sz = at.z, smoke = colors.smoke;
      gsap.delayedCall(0.28, () => {
        p.burst('smoke', _v2.set(sx, sy + 0.4, sz), MOBILE ? 2 : 4, { color: smoke, alpha: 0.4, speed: [0.4, 1.1], size: [0.6, 1.1], life: [0.9, 1.5], radius: 0.5 });
      });
      this.scorch(at.x, at.z, tier === 'kill' ? 1.25 : 1, colors.main);
    }
    if (tier === 'kill') this.vfx.lights.flash(at, colors.main, { intensity: 40, distance: 6, duration: 0.3, y: 0 });
  }

  /** Glowing burn on the ground that cools and fades (rate-limited, oldest slot reused). */
  scorch(x, z, size, color) {
    if (this.time - this.scorchAt < 0.05) return;
    this.scorchAt = this.time;
    let s = this.scorches.find((x) => !x.busy);
    if (!s) s = this.scorches.reduce((a, b) => (b.t > a.t ? b : a));
    s.busy = true;
    s.t = 0;
    s.life = 4.5;
    const r = size * (0.8 + Math.random() * 0.4);
    const rot = Math.random() * TAU;
    const y = 0.035 + (this.scorches.indexOf(s) % 8) * 0.002; // no z-fighting between overlaps
    for (const m of [s.dark, s.glow]) {
      m.position.set(x, y, z);
      m.rotation.y = rot;
      m.scale.setScalar(r);
      m.visible = true;
    }
    s.glow.material.color.set(color).multiplyScalar(2.2);
    s.glow.position.y += 0.001;
  }

  // ═══════════════════ frame ═══════════════════
  update(dt) {
    this.time += dt;
    const p = this.p;

    // wind-ups: energy spirals in to the hand
    for (let i = this.windups.length - 1; i >= 0; i--) {
      const w = this.windups[i];
      w.t += dt;
      if (!w.e.alive || w.t > w.dur + 0.15) { this.dropPebbles(w, 0); this.windups.splice(i, 1); if (w.e.alive) w.e.ch.flash.release(); continue; }
      w.acc += dt;
      if (w.acc < 1 / 40) continue;
      w.acc = 0;
      const k = Math.min(1, w.t / w.dur);
      w.hand(_v);
      w.ang += 0.55;
      const rad = 0.15 + (1 - k) * 1.0;
      for (const off of [0, TAU / 3, (2 * TAU) / 3]) {
        const a = w.ang + off;
        p.emit('stream', _v.x + Math.cos(a) * rad, _v.y + Math.sin(a * 0.5) * 0.25 * (1 - k), _v.z + Math.sin(a) * rad, w.hot, 3.2, 0.2 + 0.14 * k, 0.22);
      }
      if (k > 0.5) p.emit('flash', _v.x, _v.y, _v.z, w.hot, 1.4 + 1.8 * k, 0.4 + 0.5 * k, 0.06);
    }

    // slashes
    for (const s of this.slashes) {
      if (!s.busy) continue;
      s.t += dt;
      if (s.t < 0) continue;
      s.mesh.visible = true;
      const u = s.mat.uniforms;
      u.uHead.value = 1.35 * easeOutExpo(Math.min(1, s.t / 0.1));
      u.uFade.value = s.k * (s.t < 0.1 ? 1 : Math.max(0, 1 - (s.t - 0.1) / (s.dur - 0.1)) ** 1.6);
      if (s.t >= s.dur) { s.busy = false; s.mesh.visible = false; }
    }

    // pebbles
    let dirty = false;
    for (let i = 0; i < this.pebbles.length; i++) {
      const b = this.pebbles[i];
      if (!b.on) continue;
      dirty = true;
      b.t += dt;
      b.spin += dt * (b.falling ? 9 : 2.5);
      if (b.falling) {
        b.vy -= 18 * dt;
        b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        if (b.y < 0.04) {
          b.y = 0.04;
          if (Math.abs(b.vy) < 1.2) b.on = false;
          b.vy *= -0.3; b.vx *= 0.5; b.vz *= 0.5;
        }
      } else {
        const k = easeOutExpo(Math.min(1, b.t / b.rise));
        b.y = 0.05 + b.h * k + Math.sin(b.t * 6 + b.spin) * 0.05 * k;
      }
      _e.set(b.spin, b.spin * 0.7, 0);
      _q.setFromEuler(_e);
      _s.setScalar(b.on ? b.s : 0);
      this.pebMesh.setMatrixAt(i, _m.compose(_v.set(b.x, b.y, b.z), _q, _s));
    }
    if (dirty) this.pebMesh.instanceMatrix.needsUpdate = true;

    // scorch marks: the hot rim cools fast, the char fades slowly
    for (const s of this.scorches) {
      if (!s.busy) continue;
      s.t += dt;
      s.glow.material.opacity = Math.max(0, 1 - s.t / 0.9) ** 1.5;
      s.dark.material.opacity = Math.min(1, s.t / 0.08) * Math.min(1, (s.life - s.t) / 1.6);
      if (s.t >= s.life) { s.busy = false; s.dark.visible = s.glow.visible = false; }
    }
  }

  dispose() {
    for (const s of this.slashes) { this.scene.remove(s.mesh); s.mat.dispose(); }
    this.slashGeo.dispose();
    this.scene.remove(this.pebMesh);
    this.pebMesh.geometry.dispose();
    this.pebMesh.material.dispose();
    this.pebMesh.dispose();
    for (const s of this.scorches) {
      this.scene.remove(s.dark, s.glow);
      s.dark.material.dispose(); s.glow.material.dispose();
    }
    this.scorchGeo.dispose();
    this.scorchTex.dark.dispose(); this.scorchTex.glow.dispose();
    this.windups = [];
  }
}
