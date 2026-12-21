import * as THREE from 'three';
import CustomShaderMaterial from 'three-custom-shader-material/vanilla';
import { globalUniforms } from './common';

/*
 * Ground decals for the hold-to-aim skill indicator.
 *
 *  aimAreaMaterial – disc or cone (uHalf < PI): soft fill, dashed rim that rotates, a pulse
 *                    ring sweeping outward. Also used, faint and fill-less, as the range ring.
 *  aimLaneMaterial – a strip from the caster (local y 0..1 along the aim): bright edges,
 *                    chevrons flowing toward the tip, a lit end cap.
 *
 * Additive, no depth write, drawn just above the floor. Colours are HDR so the rims bloom.
 */

const VARY = /* glsl */ `varying vec2 vAUv;`;
const VERT = /* glsl */ `
  ${VARY}
  void main() { vAUv = uv; }
`;

const AREA_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uHalf;
  uniform float uFill;
  uniform float uPulse;
  uniform float uRadius;
  ${VARY}
  void main() {
    vec2 p = (vAUv - 0.5) * 2.0;
    float r = length(p);
    if (r > 1.0) discard;
    float a = abs(atan(p.x, p.y));
    if (a > uHalf) discard;
    // rim: about 0.12 world units thick whatever the radius
    float w = 0.12 / uRadius;
    float rim = smoothstep(1.0 - w * 2.0, 1.0 - w * 0.6, r);
    // straight cone edges
    float side = uHalf < 3.1 ? 1.0 - smoothstep(0.0, w * 1.4, (uHalf - a) * r) : 0.0;
    float dash = 0.55 + 0.45 * step(0.45, fract(atan(p.y, p.x) / 6.2832 * max(18.0, uRadius * 5.0) - uTime * 0.5));
    float edge = max(rim * dash, side);
    float pulse = fract(uTime * 0.85);
    float pr = exp(-pow((r - pulse) * (4.0 + uRadius * 0.9), 2.0)) * (1.0 - pulse) * uPulse;
    float fill = uFill * (0.55 + 0.45 * smoothstep(0.2, 1.0, r));
    float alpha = (fill + edge * 0.9 + pr * 0.3) * uOpacity;
    csm_DiffuseColor = vec4(uColor * (0.5 + edge * 1.4 + pr * 0.6), alpha);
  }
`;

const LANE_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform vec2 uSize; // width, length in world units
  ${VARY}
  void main() {
    float across = (vAUv.x - 0.5) * uSize.x;
    float along = vAUv.y * uSize.y;
    float ex = abs(across) / (uSize.x * 0.5);
    float edge = smoothstep(1.0 - 0.24 / uSize.x * 2.0, 1.0 - 0.06 / uSize.x * 2.0, ex);
    float c = fract((along - abs(across) * 0.9) / 1.8 - uTime * 1.6);
    float chev = smoothstep(0.0, 0.07, c) * (1.0 - smoothstep(0.16, 0.3, c));
    float cap = smoothstep(uSize.y - 0.3, uSize.y - 0.1, along);
    float start = smoothstep(0.0, 1.2, along);
    float tip = smoothstep(uSize.y * 0.55, uSize.y, along);
    float alpha = (0.1 + 0.06 * tip + edge * 0.75 + chev * 0.38 + cap * 0.9) * start * uOpacity;
    csm_DiffuseColor = vec4(uColor * (0.5 + edge * 1.3 + chev * 0.8 + cap * 1.5), alpha);
  }
`;

function decal(frag, extra) {
  // the caller animates these objects directly (CSM keeps the references)
  const uniforms = { uTime: globalUniforms.uTime, uColor: { value: new THREE.Color() }, uOpacity: { value: 1 }, ...extra };
  const m = new CustomShaderMaterial({
    baseMaterial: THREE.MeshBasicMaterial,
    vertexShader: VERT,
    fragmentShader: frag,
    uniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    fog: false,
  });
  m.userData.u = uniforms;
  return m;
}

export const aimAreaMaterial = () => decal(AREA_FRAG, {
  uHalf: { value: Math.PI }, uFill: { value: 0.16 }, uPulse: { value: 1 }, uRadius: { value: 1 },
});

export const aimLaneMaterial = () => decal(LANE_FRAG, { uSize: { value: new THREE.Vector2(1, 1) } });
