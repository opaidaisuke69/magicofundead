import * as THREE from 'three';
import { G, makeGlow } from '../fx';

// Procedural dungeon props that KayKit has no model for: hazard pools, frozen lakes, glowing
// crystals, campfires and the level portal. Shared time uniform is ticked by the world.
export const worldTime = { value: 0 };

const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.03; a *= 0.5; } return v; }
`;

/** Animated pool disc: 'lava' (molten, glowing crust) or 'slime' (bubbling green goo). */
export function poolMaterial(kind) {
  const lava = kind === 'lava';
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: worldTime,
      uA: { value: new THREE.Color(lava ? 0xffd04a : 0xb8ff6a) },
      uB: { value: new THREE.Color(lava ? 0xff3a0a : 0x2a8a1a) },
      uC: { value: new THREE.Color(lava ? 0x1a0804 : 0x0e2a0a) },
      uLava: { value: lava ? 1 : 0 },
    },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uLava; uniform vec3 uA, uB, uC; varying vec2 vUv;
      ${NOISE}
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float edge = 1.0 - smoothstep(0.78, 1.0, r + (noise(p * 4.0 + uTime * 0.2) - 0.5) * 0.18);
        if (edge <= 0.01) discard;
        float n = fbm(p * 3.0 + vec2(uTime * 0.15, -uTime * 0.1));
        float n2 = fbm(p * 6.0 - vec2(uTime * 0.25, uTime * 0.2));
        vec3 col;
        if (uLava > 0.5) {
          float crust = smoothstep(0.45, 0.62, n);
          col = mix(mix(uB, uA, smoothstep(0.3, 0.8, n2)) * 2.2, uC, crust * 0.85);
        } else {
          float bub = smoothstep(0.72, 0.8, n2) * (0.6 + 0.4 * sin(uTime * 3.0 + n * 20.0));
          col = mix(uC, uB, n) + uA * bub * 0.8;
          col += uA * 0.25 * smoothstep(0.6, 0.95, r) * edge;
        }
        gl_FragColor = vec4(col, edge * (uLava > 0.5 ? 1.0 : 0.88));
      }`,
  });
}

export function frozenLakeMaterial() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 128);
  g.addColorStop(0, '#9ad0f0');
  g.addColorStop(0.75, '#bfe4f8');
  g.addColorStop(1, '#eaf6ff');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 256, 256);
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  for (let i = 0; i < 16; i++) {
    ctx.lineWidth = 0.6 + Math.random() * 1.4;
    ctx.beginPath();
    let x = 128 + (Math.random() - 0.5) * 120, y = 128 + (Math.random() - 0.5) * 120;
    ctx.moveTo(x, y);
    for (let k = 0; k < 5; k++) { x += (Math.random() - 0.5) * 60; y += (Math.random() - 0.5) * 60; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.08, metalness: 0.15, emissive: 0x2a5a7a, emissiveIntensity: 0.35, transparent: true, opacity: 0.92 });
}

/** Cluster of glowing crystals (Ember / Frost crystals). Returns a Group. */
export function crystalCluster(color, scale, rnd = Math.random) {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.1, roughness: 0.25, flatShading: true });
  const n = 3 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const m = new THREE.Mesh(G('oct', 0.4, 0), mat);
    const h = 0.8 + rnd() * 1.4;
    m.scale.set(0.6 + rnd() * 0.4, h, 0.6 + rnd() * 0.4);
    const a = rnd() * Math.PI * 2, rr = i === 0 ? 0 : 0.35 + rnd() * 0.3;
    m.position.set(Math.cos(a) * rr, h * 0.32, Math.sin(a) * rr);
    m.rotation.set((rnd() - 0.5) * 0.6, rnd() * 3, (rnd() - 0.5) * 0.6);
    m.castShadow = true;
    g.add(m);
  }
  const glow = makeGlow(color, 2.4, 0.55);
  glow.position.y = 0.8;
  g.add(glow);
  g.scale.setScalar(scale);
  return g;
}

/** Log campfire (the flame itself is particles + a pooled light, see Dungeon.updateAmbient). */
export function campfire() {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a2e1a, roughness: 1, flatShading: true });
  const stone = new THREE.MeshStandardMaterial({ color: 0x6a6a62, roughness: 1, flatShading: true });
  for (let i = 0; i < 4; i++) {
    const l = new THREE.Mesh(G('cyl', 0.12, 0.14, 1.4, 6), wood);
    const pv = new THREE.Group();
    pv.rotation.y = (i / 4) * Math.PI * 2;
    l.rotation.set(-1.1, 0, 0);
    l.position.set(0, 0.3, 0.35);
    pv.add(l);
    g.add(pv);
  }
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    const s = new THREE.Mesh(G('dodeca', 0.22, 0), stone);
    s.position.set(Math.cos(a) * 0.95, 0.1, Math.sin(a) * 0.95);
    g.add(s);
  }
  const glow = makeGlow(0xff8a2a, 3.2, 0.9);
  glow.position.y = 0.6;
  g.add(glow);
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  return g;
}

/** Swirling portal disc: sealed (dim, grey runes) until `uOpen` animates to 1. */
export function portalMaterial(color) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: worldTime, uOpen: { value: 0 }, uColor: { value: new THREE.Color(color) } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uOpen; uniform vec3 uColor; varying vec2 vUv;
      ${NOISE}
      void main() {
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0) discard;
        float a = atan(p.y, p.x);
        float sw = fbm(vec2(a * 1.6 + r * 5.0 - uTime * 1.8, r * 3.0 - uTime * 0.6));
        float ring = smoothstep(0.75, 0.98, r) * (1.0 - smoothstep(0.98, 1.0, r));
        float core = (1.0 - smoothstep(0.0, 0.95, r)) * (0.35 + sw * 0.9);
        vec3 sealed = vec3(0.35, 0.32, 0.42) * (ring * 1.4 + sw * 0.12 * (1.0 - r));
        vec3 open = uColor * (core * 1.6 + ring * 2.0) + vec3(1.0) * pow(max(0.0, 1.0 - r * 1.6), 3.0) * 0.8;
        vec3 col = mix(sealed, open, uOpen);
        gl_FragColor = vec4(col, mix(0.55, 1.0, uOpen) * smoothstep(1.0, 0.92, r));
      }`,
  });
}
