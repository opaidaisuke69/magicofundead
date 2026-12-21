import * as THREE from 'three';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';
import { globalUniforms, noiseTexture, hdr } from './common';

/*
 * Fire-grimoire materials (three-custom-shader-material on top of three's own materials).
 *
 *  burningBodyMaterial – a character skin that ignites: a glowing edge sweeps up the body
 *                        (world-space height), turning clothes to charcoal laced with flowing
 *                        lava cracks and a flame-coloured fresnel rim. Supports skinning.
 *  flameArcMaterial    – crescent slash band (UV x along the arc, y across): flickering
 *                        flame tongues, white-hot leading edge, soft tail.
 *  blackFlameMaterial  – pitch-black flame for Ashen Oblivion (normal blending: it darkens),
 *                        with a smouldering crimson edge.
 */

const BODY_VERT = /* glsl */ `
  varying vec3 vBWorld;
  varying vec3 vBN;
  varying vec3 vBV;
  void main() {
    // world position is taken after skinning in the fragment (see vViewPosition); here we
    // only need a stable normal / view pair for the rim
    vec4 mvp = modelViewMatrix * vec4(position, 1.0);
    vBN = normalize(normalMatrix * normal);
    vBV = normalize(-mvp.xyz);
    vBWorld = (modelMatrix * vec4(position, 1.0)).xyz;
  }
`;

const BODY_FRAG = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uNoise;
  uniform float uBurn;    // 0..1: how far up the body the fire has spread
  uniform float uLevel;   // final strength of the burnt look (1 = union, <1 = lighter avatar)
  uniform float uSharp;   // lava vein thinness
  uniform float uFeet;
  uniform float uHead;
  uniform vec3 uLava;
  uniform vec3 uEdge;
  uniform vec3 uRimCol;
  uniform mat4 uInvView;
  varying vec3 vBWorld;
  varying vec3 vBN;
  varying vec3 vBV;
  void main() {
    // skinned world position (vViewPosition is computed after skinning by three)
    vec3 wp = (uInvView * vec4(-vViewPosition, 1.0)).xyz;
    float span = uHead - uFeet;
    float wob = texture2D(uNoise, vec2(wp.x * 0.7 + wp.z * 0.5, wp.y * 0.35 - uTime * 0.25)).g - 0.5;
    float front = uFeet - 0.35 + uBurn * (span + 0.7);
    float h = wp.y + wob * 0.35;
    float burned = smoothstep(front + 0.05, front - 0.12, h) * uLevel;
    float edge = exp(-pow((h - front) * 9.0, 2.0)) * step(0.001, uBurn) * step(uBurn, 0.999);

    // flowing lava veins
    vec2 q = vec2(wp.x * 1.3 + wp.z * 0.9, wp.y * 1.6 - uTime * 0.55);
    float n = texture2D(uNoise, q).r;
    float n2 = texture2D(uNoise, q * 2.3 + vec2(uTime * 0.07, 0.0)).r;
    float vein = pow(1.0 - abs(n * 2.0 - 1.0), uSharp) + pow(1.0 - abs(n2 * 2.0 - 1.0), uSharp * 1.4) * 0.5;
    float pulse = 0.75 + 0.25 * sin(uTime * 6.0 + wp.y * 3.0);
    float ndv = abs(dot(normalize(vBN), normalize(vBV)));
    float rim = pow(1.0 - ndv, 3.5);

    vec3 charred = csm_DiffuseColor.rgb * 0.1 + vec3(0.03, 0.012, 0.008);
    csm_DiffuseColor.rgb = mix(csm_DiffuseColor.rgb, charred, burned);
    vec3 glow = uLava * vein * pulse * 1.6 + uRimCol * rim * (0.5 + n2 * 0.7) + uLava * 0.05;
    csm_Emissive = emissive * (1.0 - burned) + glow * burned + uEdge * edge * 3.5;
  }
`;

/** One per source material (keeps its map / colour). Animate `userData.u.uBurn.value`. */
export function burningBodyMaterial(src, { level = 1 } = {}) {
  const u = {
    uTime: globalUniforms.uTime,
    uNoise: { value: noiseTexture() },
    uBurn: { value: 0 },
    uLevel: { value: level },
    uSharp: { value: 12 },
    uFeet: { value: 0 },
    uHead: { value: 2.6 },
    uLava: { value: hdr(0xff5a0a, 2.2) },
    uEdge: { value: hdr(0xffe0a0, 3) },
    uRimCol: { value: hdr(0xff7a1a, 1.4) },
    uInvView: { value: new THREE.Matrix4() },
  };
  const m = new CustomShaderMaterial({
    baseMaterial: THREE.MeshStandardMaterial,
    vertexShader: BODY_VERT,
    fragmentShader: BODY_FRAG,
    uniforms: u,
    map: src.map,
    color: src.color,
    emissive: src.emissive,
    emissiveIntensity: src.emissiveIntensity ?? 1,
    roughness: src.roughness ?? 0.8,
    metalness: src.metalness ?? 0,
    transparent: src.transparent,
    opacity: src.opacity,
  });
  m.userData.u = u;
  return m;
}

const ARC_VERT = /* glsl */ `
  varying vec2 vAUv;
  void main() { vAUv = uv; }
`;

const ARC_FRAG = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uNoise;
  uniform vec3 uColor;
  uniform vec3 uCore;
  uniform float uOpacity;
  uniform float uHalf;
  uniform float uInner;
  varying vec2 vAUv;
  void main() {
    // RingGeometry uv: the radius is the uv distance from the centre (outer edge = 1)
    vec2 c = vAUv - 0.5;
    float r = (length(c) * 2.0 - uInner) / (1.0 - uInner); // 0 inner .. 1 outer
    float a = atan(c.y, c.x);
    // 0 at the arc's middle (theta = -PI/2) .. 1 at its tips
    float da = abs(mod(a + 1.5707963 + 3.1415926, 6.2831853) - 3.1415926) / uHalf;
    float ends = 1.0 - smoothstep(0.7, 1.0, da);
    // flame tongues trail inward from the blazing outer edge, flickering along the arc
    float n = texture2D(uNoise, vec2(a * 1.9 + uTime * 0.5, r * 0.8 - uTime * 2.4)).r;
    float n2 = texture2D(uNoise, vec2(a * 4.7 - uTime * 0.9, r * 1.7 - uTime * 3.3)).g;
    float reach = 0.2 + 0.8 * (n * 0.65 + n2 * 0.35);
    float flame = smoothstep(1.0 - reach, 1.0, r) * (1.0 - smoothstep(0.95, 1.0, r)) * ends;
    float heat = flame * flame;
    vec3 deep = uColor * vec3(0.75, 0.32, 0.22);
    vec3 col = mix(deep, uColor, smoothstep(0.0, 0.55, flame));
    col = mix(col, uCore, smoothstep(0.55, 1.0, heat));
    csm_DiffuseColor = vec4(col, clamp(flame * 1.2 * uOpacity, 0.0, 1.0));
  }
`;

/** Use on a RingGeometry sector (inner `inner`, outer 1) spanning ±half around -Y. */
export function flameArcMaterial({ color = 0xff6a1a, core = 0xfff0c0, intensity = 1.6, coreIntensity = 2.6, half = 1, inner = 0.5 } = {}) {
  const u = {
    uHalf: { value: half >= 3.1 ? 100 : half },
    uInner: { value: inner },
    uTime: globalUniforms.uTime,
    uNoise: { value: noiseTexture() },
    uColor: { value: hdr(color, intensity) },
    uCore: { value: hdr(core, coreIntensity) },
    uOpacity: { value: 1 },
  };
  const m = new CustomShaderMaterial({
    baseMaterial: THREE.MeshBasicMaterial,
    vertexShader: ARC_VERT,
    fragmentShader: ARC_FRAG,
    uniforms: u,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  m.userData.u = u;
  return m;
}

const BLACK_VERT = /* glsl */ `
  varying vec2 vKUv;
  varying vec3 vKN;
  varying vec3 vKV;
  void main() {
    vec4 mvp = modelViewMatrix * vec4(position, 1.0);
    vKN = normalize(normalMatrix * normal);
    vKV = normalize(-mvp.xyz);
    vKUv = uv;
  }
`;

const BLACK_FRAG = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uNoise;
  uniform vec3 uEmber;
  uniform float uOpacity;
  varying vec2 vKUv;
  varying vec3 vKN;
  varying vec3 vKV;
  void main() {
    // licking tongues: black cores, burning crimson edges
    vec2 q = vec2(vKUv.x * 6.0, vKUv.y * 1.6 - uTime * 1.6);
    float n = texture2D(uNoise, q).r;
    float n2 = texture2D(uNoise, q * 2.3 + vec2(0.0, -uTime * 0.7)).g;
    float h = vKUv.y;
    float shape = n * 0.6 + n2 * 0.4 + (1.0 - h) * 0.85 - 0.62;
    float flame = smoothstep(0.0, 0.05, shape);
    float core = smoothstep(0.06, 0.22, shape);
    vec3 col = mix(uEmber, vec3(0.012, 0.002, 0.008), core);
    float top = 1.0 - smoothstep(0.82, 1.0, h);
    csm_DiffuseColor = vec4(col, clamp(flame * top * uOpacity, 0.0, 1.0));
  }
`;

export function blackFlameMaterial({ ember = 0xc0102a, intensity = 2.2 } = {}) {
  const u = {
    uTime: globalUniforms.uTime,
    uNoise: { value: noiseTexture() },
    uEmber: { value: hdr(ember, intensity) },
    uOpacity: { value: 1 },
  };
  const m = new CustomShaderMaterial({
    baseMaterial: THREE.MeshBasicMaterial,
    vertexShader: BLACK_VERT,
    fragmentShader: BLACK_FRAG,
    uniforms: u,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  m.userData.u = u;
  return m;
}
