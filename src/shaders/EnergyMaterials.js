import * as THREE from 'three';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';
import { globalUniforms, noiseTexture, hdr } from './common';

/*
 * VFX materials built with three-custom-shader-material (vanilla): small GLSL patches on top
 * of three's own materials, so fog / skinning / lighting keep working.
 *
 *  energyOrbMaterial  – fresnel rim + scrolling noise core (projectiles, orbs, shields)
 *  energyDiscMaterial – polar scrolling noise swirl with a bright rim (ground zones / sigils)
 *  energyBeamMaterial – vertical scrolling streaks on an open cylinder (pillars of light)
 *  ghostMaterial      – lit material with an animated fresnel rim (ghost / banshee skins)
 *
 * Colours are linear HDR: anything brighter than 1.0 crosses the bloom threshold, which is
 * what makes bloom selective (see vfx/PostFX.js).
 */

const VIEW_VARYINGS = /* glsl */ `
  varying vec3 vEN;
  varying vec3 vEV;
  varying vec2 vEUv;
`;
const VIEW_VERTEX = /* glsl */ `
  ${VIEW_VARYINGS}
  void main() {
    vec4 mvp = modelViewMatrix * vec4(position, 1.0);
    vEN = normalize(normalMatrix * normal);
    vEV = normalize(-mvp.xyz);
    vEUv = uv;
  }
`;

const ORB_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uCore;
  uniform sampler2D uNoise;
  uniform float uPower;
  uniform float uScroll;
  uniform float uOpacity;
  ${VIEW_VARYINGS}
  void main() {
    float ndv = abs(dot(normalize(vEN), normalize(vEV)));
    float rim = pow(1.0 - ndv, uPower);
    vec2 suv = vEUv * vec2(2.0, 1.0) + vec2(uTime * uScroll * 0.35, -uTime * uScroll);
    float n = texture2D(uNoise, suv).r;
    float n2 = texture2D(uNoise, suv * 1.7 + n * 0.3).g;
    float energy = n * 0.6 + n2 * 0.6;
    vec3 col = mix(uCore, uColor, clamp(rim * 1.5 + (1.0 - energy) * 0.5, 0.0, 1.0));
    col *= 0.7 + energy * 0.8;
    float a = clamp((0.45 + rim * 1.2 + energy * 0.3) * uOpacity, 0.0, 1.0);
    csm_DiffuseColor = vec4(col, a);
  }
`;

const orbCache = new Map();
/**
 * Shared (cached per parameter set, never disposed) unless `shared: false`, in which case the
 * caller owns it and can animate `material.userData.uOpacity.value`.
 */
export function energyOrbMaterial({ color, core = 0xffffff, intensity = 3, coreIntensity = 4, power = 2, scroll = 0.8, opacity = 1, side = THREE.FrontSide, shared = true } = {}) {
  const key = [color, core, intensity, coreIntensity, power, scroll, opacity, side].join('|');
  let m = shared ? orbCache.get(key) : null;
  if (m) return m;
  const uOpacity = { value: opacity };
  const uColor = { value: hdr(color, intensity) };
  m = new CustomShaderMaterial({
    baseMaterial: THREE.MeshBasicMaterial,
    vertexShader: VIEW_VERTEX,
    fragmentShader: ORB_FRAG,
    uniforms: {
      uTime: globalUniforms.uTime,
      uNoise: { value: noiseTexture() },
      uColor,
      uCore: { value: hdr(core, coreIntensity) },
      uPower: { value: power },
      uScroll: { value: scroll },
      uOpacity,
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side,
    fog: false,
  });
  m.userData.uOpacity = uOpacity;
  m.userData.uColor = uColor;
  m.userData.shared = shared;
  if (shared) orbCache.set(key, m);
  return m;
}

const DISC_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uEdge;
  uniform sampler2D uNoise;
  uniform float uSpin;
  uniform float uSpeed;
  uniform float uOpacity;
  ${VIEW_VARYINGS}
  void main() {
    vec2 p = vEUv - 0.5;
    float r = length(p) * 2.0;
    float ang = atan(p.y, p.x) / 6.2831853;
    vec2 suv = vec2(ang * 3.0 + uTime * uSpin, r * 1.2 - uTime * uSpeed);
    float n = texture2D(uNoise, suv).r;
    float n2 = texture2D(uNoise, suv * 2.3 + vec2(0.0, uTime * 0.2)).g;
    float swirl = smoothstep(0.35, 0.85, n * 0.7 + n2 * 0.5);
    float inside = 1.0 - smoothstep(0.92, 1.0, r);
    float edge = smoothstep(0.9, 0.965, r) * inside;
    float body = inside * (0.08 + swirl * 0.42);
    vec3 col = uColor * body + uEdge * edge * 2.0;
    csm_DiffuseColor = vec4(col, clamp(body + edge, 0.0, 1.0) * uOpacity);
  }
`;

/** Per-instance (owns its uOpacity): dispose with the effect. */
export function energyDiscMaterial({ color, edge = color, intensity = 1.6, edgeIntensity = 2.2, spin = 0.08, speed = 0.25, opacity = 1 } = {}) {
  const uOpacity = { value: opacity };
  const m = new CustomShaderMaterial({
    baseMaterial: THREE.MeshBasicMaterial,
    vertexShader: VIEW_VERTEX,
    fragmentShader: DISC_FRAG,
    uniforms: {
      uTime: globalUniforms.uTime,
      uNoise: { value: noiseTexture() },
      uColor: { value: hdr(color, intensity) },
      uEdge: { value: hdr(edge, edgeIntensity) },
      uSpin: { value: spin },
      uSpeed: { value: speed },
      uOpacity,
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  m.userData.uOpacity = uOpacity;
  return m;
}

const BEAM_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform vec3 uStreak;
  uniform sampler2D uNoise;
  uniform float uSpeed;
  uniform float uOpacity;
  ${VIEW_VARYINGS}
  void main() {
    vec2 suv = vec2(vEUv.x * 3.0, vEUv.y * 1.5 - uTime * uSpeed);
    float n = texture2D(uNoise, suv).r;
    float streak = pow(texture2D(uNoise, vec2(vEUv.x * 6.0, vEUv.y * 0.4 - uTime * uSpeed * 1.4)).b, 2.0);
    float fadeY = smoothstep(0.0, 0.06, vEUv.y) * (1.0 - smoothstep(0.55, 1.0, vEUv.y));
    float facing = abs(dot(normalize(vEN), normalize(vEV)));
    vec3 col = uColor * (0.5 + n) + uStreak * streak * 2.0;
    csm_DiffuseColor = vec4(col, clamp(fadeY * (0.3 + n * 0.5 + streak) * facing * uOpacity, 0.0, 1.0));
  }
`;

export function energyBeamMaterial({ color, streak = 0xffffff, intensity = 2, streakIntensity = 3, speed = 1.6, opacity = 1 } = {}) {
  const uOpacity = { value: opacity };
  const m = new CustomShaderMaterial({
    baseMaterial: THREE.MeshBasicMaterial,
    vertexShader: VIEW_VERTEX,
    fragmentShader: BEAM_FRAG,
    uniforms: {
      uTime: globalUniforms.uTime,
      uNoise: { value: noiseTexture() },
      uColor: { value: hdr(color, intensity) },
      uStreak: { value: hdr(streak, streakIntensity) },
      uSpeed: { value: speed },
      uOpacity,
    },
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  m.userData.uOpacity = uOpacity;
  return m;
}

const GHOST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uRim;
  uniform sampler2D uNoise;
  ${VIEW_VARYINGS}
  void main() {
    float ndv = abs(dot(normalize(vEN), normalize(vEV)));
    float rim = pow(1.0 - ndv, 2.2);
    float wisp = texture2D(uNoise, vEUv * 2.0 + vec2(0.0, -uTime * 0.4)).r;
    // 'emissive' already includes emissiveIntensity (and the hit-flash overrides)
    csm_Emissive = emissive + uRim * rim * (0.6 + wisp * 0.9);
  }
`;

/** Lit, translucent spirit skin with a flowing fresnel rim. Supports skinning. */
export function ghostMaterial({ map, color, emissive, opacity = 0.55, rim = 0x9fffff, rimIntensity = 2.2 }) {
  return new CustomShaderMaterial({
    baseMaterial: THREE.MeshStandardMaterial,
    vertexShader: VIEW_VERTEX,
    fragmentShader: GHOST_FRAG,
    uniforms: {
      uTime: globalUniforms.uTime,
      uNoise: { value: noiseTexture() },
      uRim: { value: hdr(rim, rimIntensity) },
    },
    map, color, emissive, emissiveIntensity: 1, roughness: 0.6,
    transparent: true, opacity, depthWrite: false,
  });
}
