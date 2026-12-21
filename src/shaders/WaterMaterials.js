import * as THREE from 'three';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';
import { globalUniforms, noiseTexture, hdr } from './common';

/*
 * Water-grimoire materials (three-custom-shader-material on top of three's own materials).
 *
 *  waterArmorMaterial – the Tidal Valkyrie's plate: deep-ocean steel with caustic light
 *                       flowing over it and a sea-foam fresnel rim. `uReveal` (0..1) makes the
 *                       armour form bottom-up from water (a glowing waterline) for the
 *                       transformation, and dissolve again for the outro. Supports skinning.
 *  waterFlowMaterial  – living water for spheres, funnels, domes, serpents and waves: flowing
 *                       noise bands along uv.y, foam crests, fresnel edge. Additive (glowing
 *                       water) or normal blending (dark abyssal water).
 *  waterArcMaterial   – a slash / whip crescent of water: white foam leading edge, translucent
 *                       blue body breaking into spray toward the inside.
 */

// rim uses three's own (skinned) vNormal / vViewPosition: the armour is re-bound to the player's
// skeleton, so the raw bind-pose attributes would point the wrong way.
const ARMOR_VERT = /* glsl */ `
  void main() {}
`;

const ARMOR_FRAG = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uNoise;
  uniform float uReveal;
  uniform float uFeet;
  uniform float uHead;
  uniform vec3 uSteel;
  uniform vec3 uCaustic;
  uniform vec3 uRimCol;
  uniform vec3 uEdge;
  uniform mat4 uInvView;
  void main() {
    vec3 wp = (uInvView * vec4(-vViewPosition, 1.0)).xyz;
    // formation front: rises from the feet with a rippling waterline
    float span = uHead - uFeet;
    float wob = texture2D(uNoise, vec2(wp.x * 0.8 + wp.z * 0.6 + uTime * 0.2, wp.y * 0.4)).g - 0.5;
    float front = uFeet - 0.3 + uReveal * (span + 0.6);
    float h = wp.y + wob * 0.3;
    if (h > front) discard;
    float edge = exp(-pow((h - front) * 10.0, 2.0)) * step(uReveal, 0.999);

    // caustics: two scrolling noise fields folded into thin bright lines
    vec2 q = vec2(wp.x * 1.6 + wp.z * 1.1, wp.y * 1.4 + uTime * 0.35);
    float n1 = texture2D(uNoise, q + vec2(uTime * 0.06, 0.0)).r;
    float n2 = texture2D(uNoise, q * 1.9 - vec2(0.0, uTime * 0.11)).g;
    float caustic = pow(1.0 - abs(n1 - n2) * 2.2, 9.0);
    float ndv = abs(dot(normalize(vNormal), normalize(vViewPosition)));
    float rim = pow(1.0 - ndv, 3.0);

    vec3 base = mix(uSteel, csm_DiffuseColor.rgb * uSteel * 2.2, 0.35);
    csm_DiffuseColor.rgb = base;
    csm_Emissive = uCaustic * caustic * (0.55 + 0.45 * sin(uTime * 3.0 + wp.y * 4.0))
                 + uRimCol * rim
                 + uEdge * edge * 4.0;
  }
`;

/** One per source material (keeps its map). Animate `userData.u.uReveal`; set uFeet / uHead / uInvView each frame. */
export function waterArmorMaterial(src) {
  const u = {
    uTime: globalUniforms.uTime,
    uNoise: { value: noiseTexture() },
    uReveal: { value: 0 },
    uFeet: { value: 0 },
    uHead: { value: 2.6 },
    uSteel: { value: new THREE.Color(0x1a4a8a) },
    uCaustic: { value: hdr(0x7ae8ff, 1.3) },
    uRimCol: { value: hdr(0xbaf4ff, 1.1) },
    uEdge: { value: hdr(0xe8fbff, 2.6) },
    uInvView: { value: new THREE.Matrix4() },
  };
  const m = new CustomShaderMaterial({
    baseMaterial: THREE.MeshStandardMaterial,
    vertexShader: ARMOR_VERT,
    fragmentShader: ARMOR_FRAG,
    uniforms: u,
    map: src.map,
    color: 0xffffff,
    roughness: 0.28,
    metalness: 0.65,
    side: src.side,
  });
  m.userData.u = u;
  return m;
}

const FLOW_VERT = /* glsl */ `
  varying vec2 vFUv;
  varying vec3 vFN;
  varying vec3 vFV;
  void main() {
    vFUv = uv;
    vec4 mvp = modelViewMatrix * vec4(position, 1.0);
    vFN = normalize(normalMatrix * normal);
    vFV = normalize(-mvp.xyz);
  }
`;

const FLOW_FRAG = /* glsl */ `
  uniform float uTime;
  uniform sampler2D uNoise;
  uniform vec3 uColor;
  uniform vec3 uFoam;
  uniform float uOpacity;
  uniform float uSpeed;
  uniform vec2 uTile;
  uniform float uFresnel;
  uniform float uDark;
  varying vec2 vFUv;
  varying vec3 vFN;
  varying vec3 vFV;
  void main() {
    vec2 q = vFUv * uTile;
    float n = texture2D(uNoise, vec2(q.x + uTime * uSpeed * 0.15, q.y - uTime * uSpeed)).r;
    float n2 = texture2D(uNoise, vec2(q.x * 2.1 - uTime * uSpeed * 0.2, q.y * 1.7 - uTime * uSpeed * 1.6)).g;
    float band = smoothstep(0.35, 0.8, n * 0.65 + n2 * 0.45);
    float foam = smoothstep(0.62, 0.78, n2 * 0.6 + n * 0.5);
    float ndv = abs(dot(normalize(vFN), normalize(vFV)));
    float rim = pow(1.0 - ndv, 2.5) * uFresnel;
    vec3 col = mix(uColor * 0.45, uColor, band);
    col = mix(col, uFoam, foam * 0.85);
    col += uFoam * rim * 0.6;
    float a = (0.25 + band * 0.55 + foam * 0.4 + rim * 0.5);
    // dark (abyssal) water keeps a low, inky colour but full alpha
    col = mix(col, col * 0.18, uDark);
    csm_DiffuseColor = vec4(col, clamp(a * uOpacity, 0.0, 1.0));
  }
`;

/**
 * Flowing water surface. `tile` = noise repetitions across (u, v); `speed` = flow along v.
 * additive=false + dark>0 for inky deep-sea water that darkens what is behind it.
 */
export function waterFlowMaterial({ color = 0x2a9dff, foam = 0xe8fbff, intensity = 1.4, foamIntensity = 1.8, opacity = 1, speed = 0.6, tile = [2, 2], fresnel = 1, dark = 0, additive = true, side = THREE.DoubleSide } = {}) {
  const u = {
    uTime: globalUniforms.uTime,
    uNoise: { value: noiseTexture() },
    uColor: { value: hdr(color, intensity) },
    uFoam: { value: hdr(foam, foamIntensity) },
    uOpacity: { value: opacity },
    uSpeed: { value: speed },
    uTile: { value: new THREE.Vector2(tile[0], tile[1]) },
    uFresnel: { value: fresnel },
    uDark: { value: dark },
  };
  const m = new CustomShaderMaterial({
    baseMaterial: THREE.MeshBasicMaterial,
    vertexShader: FLOW_VERT,
    fragmentShader: FLOW_FRAG,
    uniforms: u,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    side,
    toneMapped: false,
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
  uniform vec3 uFoam;
  uniform float uOpacity;
  uniform float uHalf;
  uniform float uInner;
  varying vec2 vAUv;
  void main() {
    vec2 c = vAUv - 0.5;
    float r = (length(c) * 2.0 - uInner) / (1.0 - uInner); // 0 inner .. 1 outer
    float a = atan(c.y, c.x);
    float da = abs(mod(a + 1.5707963 + 3.1415926, 6.2831853) - 3.1415926) / uHalf;
    float ends = 1.0 - smoothstep(0.6, 1.0, da);
    // water body thins into streaks of spray toward the inside
    float n = texture2D(uNoise, vec2(a * 2.3 - uTime * 0.7, r * 0.9 - uTime * 1.8)).r;
    float n2 = texture2D(uNoise, vec2(a * 6.1 + uTime * 0.4, r * 2.2 - uTime * 2.6)).g;
    float reach = 0.25 + 0.75 * (n * 0.6 + n2 * 0.4);
    float body = smoothstep(1.0 - reach, 1.0, r) * (1.0 - smoothstep(0.96, 1.0, r)) * ends;
    float crest = smoothstep(0.8, 0.97, r) * (1.0 - smoothstep(0.97, 1.0, r)) * ends;
    vec3 col = mix(uColor * 0.55, uColor, smoothstep(0.0, 0.6, body));
    col = mix(col, uFoam, clamp(crest * 1.3 + smoothstep(0.7, 0.95, n2) * body * 0.5, 0.0, 1.0));
    csm_DiffuseColor = vec4(col, clamp((body * 0.9 + crest) * uOpacity, 0.0, 1.0));
  }
`;

/** Use on a RingGeometry sector (inner `inner`, outer 1) spanning ±half around -Y. */
export function waterArcMaterial({ color = 0x2a9dff, foam = 0xe8fbff, intensity = 1.5, foamIntensity = 2.4, half = 1, inner = 0.5 } = {}) {
  const u = {
    uTime: globalUniforms.uTime,
    uNoise: { value: noiseTexture() },
    uColor: { value: hdr(color, intensity) },
    uFoam: { value: hdr(foam, foamIntensity) },
    uOpacity: { value: 1 },
    uHalf: { value: half },
    uInner: { value: inner },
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
    toneMapped: false,
  });
  m.userData.u = u;
  return m;
}
