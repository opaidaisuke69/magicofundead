import * as THREE from 'three';

/**
 * Uniforms shared by every VFX shader. One object, referenced (not copied) by each material,
 * so a single write per frame animates all of them.
 */
export const globalUniforms = {
  uTime: { value: 0 },
};

export function tickShaders(dt) {
  globalUniforms.uTime.value += dt;
}

/** Hash-based value noise on a periodic lattice, so the texture tiles seamlessly. */
function periodicNoise(size, period, seed) {
  const lat = new Float32Array(period * period);
  let s = seed;
  for (let i = 0; i < lat.length; i++) {
    s = (s * 16807) % 2147483647;
    lat[i] = s / 2147483647;
  }
  const out = new Float32Array(size * size);
  const smooth = (t) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * period, fy = (y / size) * period;
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = smooth(fx - x0), ty = smooth(fy - y0);
      const x1 = (x0 + 1) % period, y1 = (y0 + 1) % period;
      const a = lat[y0 * period + x0], b = lat[y0 * period + x1];
      const c = lat[y1 * period + x0], d = lat[y1 * period + x1];
      out[y * size + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return out;
}

let noiseTex = null;
/**
 * 128² tileable fBm noise. R = fBm (energy / flames), G = a second, offset field (distortion),
 * B = high-frequency sparkle. Built once, never disposed (userData.shared).
 */
export function noiseTexture() {
  if (noiseTex) return noiseTex;
  const N = 128;
  const octaves = [[4, 0.5], [8, 0.25], [16, 0.15], [32, 0.1]];
  const fbm = (seed) => {
    const acc = new Float32Array(N * N);
    octaves.forEach(([p, w], i) => {
      const n = periodicNoise(N, p, seed + i * 101);
      for (let k = 0; k < acc.length; k++) acc[k] += n[k] * w;
    });
    return acc;
  };
  const r = fbm(17), g = fbm(4242), b = periodicNoise(N, 64, 999);
  const data = new Uint8Array(N * N * 4);
  for (let k = 0; k < N * N; k++) {
    data[k * 4] = Math.min(255, r[k] * 255);
    data[k * 4 + 1] = Math.min(255, g[k] * 255);
    data[k * 4 + 2] = b[k] * 255;
    data[k * 4 + 3] = 255;
  }
  noiseTex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
  noiseTex.magFilter = THREE.LinearFilter;
  noiseTex.minFilter = THREE.LinearMipmapLinearFilter;
  noiseTex.generateMipmaps = true;
  noiseTex.needsUpdate = true;
  noiseTex.userData.shared = true;
  return noiseTex;
}

/** Linear HDR colour: values above 1 exceed the bloom threshold. */
export const hdr = (color, intensity) => new THREE.Color(color).multiplyScalar(intensity);
