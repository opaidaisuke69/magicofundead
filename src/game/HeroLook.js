import * as THREE from 'three';
import { OUTFITS } from '../hero';

/*
 * The player's look: outfit = recoloured palette texture (boy = KayKit Mage, girl = KayKit Rogue).
 *
 * KayKit characters share one palette atlas (flat gradient swatches), so an outfit is a copy
 * of that atlas where the robe swatches (violet) and trim swatches (magenta) take new hues
 * while keeping their shading. Skin, hair and leather swatches are untouched.
 * Built once per outfit and cached (userData.shared: never disposed with a character).
 */

const cache = new Map();

function rgbToHsl(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const l = (mx + mn) / 2;
  if (mx === mn) return [0, 0, l];
  const d = mx - mn;
  const s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
  let h;
  if (mx === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (mx === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h * 60, s, l];
}

const hue2 = (p, q, t) => {
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
};
function hslToRgb(h, s, l) {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const k = h / 360;
  return [hue2(p, q, k + 1 / 3), hue2(p, q, k), hue2(p, q, k - 1 / 3)];
}

/**
 * Which palette swatches are clothing, per body: hue range (degrees), minimum saturation, and
 * the swatch's mid-tone lightness (so its shading maps onto the new colour).
 */
const MASKS = {
  mage: { robe: { h: [225, 290], s: 0.12, ref: 0.33 }, trim: { h: [300, 345], s: 0.35, ref: 0.42 } }, // violet robe + hat, magenta cape
  rogue: { robe: { h: [135, 172], s: 0.3, ref: 0.33 }, trim: { h: [172, 200], s: 0.3, ref: 0.3 } }, // green tunic, teal cloak
};
const inRange = (m, h, s) => s > m.s && h >= m.h[0] && h <= m.h[1];

export function outfitTexture(src, index, body = 'mage') {
  const o = OUTFITS[index];
  const mask = MASKS[body] || MASKS.mage;
  if (!o || !o.robe || !src?.image) return src;
  const key = `${src.uuid}|${index}`;
  if (cache.has(key)) return cache.get(key);
  const img = src.image;
  const N = Math.min(512, img.width || 512);
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const x = c.getContext('2d', { willReadFrequently: true });
  // glTF textures are not flipped: draw as-is so UVs keep matching
  x.drawImage(img, 0, 0, N, N);
  const data = x.getImageData(0, 0, N, N);
  const d = data.data;
  // canvas pixels are sRGB: take the target colours in sRGB too (THREE.Color would be linear)
  const robeS = rgbToHsl(...hexRgb(o.robe)), trimS = rgbToHsl(...hexRgb(o.trim));
  for (let i = 0; i < d.length; i += 4) {
    const [h, s, l] = rgbToHsl(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255);
    let tgt = null, ref = 0;
    if (inRange(mask.robe, h, s)) { tgt = robeS; ref = mask.robe.ref; }
    else if (inRange(mask.trim, h, s)) { tgt = trimS; ref = mask.trim.ref; }
    if (!tgt) continue;
    const nl = Math.min(0.95, Math.max(0.03, tgt[2] * (l / ref)));
    const ns = Math.min(1, tgt[1] * (0.75 + 0.25 * s));
    const [r, g, b] = hslToRgb(tgt[0], ns, nl);
    d[i] = r * 255; d[i + 1] = g * 255; d[i + 2] = b * 255;
  }
  x.putImageData(data, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.flipY = src.flipY;
  t.colorSpace = src.colorSpace;
  t.wrapS = src.wrapS; t.wrapT = src.wrapT;
  t.magFilter = src.magFilter; t.minFilter = src.minFilter;
  t.userData.shared = true;
  cache.set(key, t);
  return t;
}

function hexRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * Applies outfit + gender to a freshly created player character.
 * `mats` are the character's own (cloned) materials from prepMaterials.
 */
export function applyHeroLook(model, mats, hero, body = 'mage') {
  if (!hero) return;
  for (const m of mats) {
    if (!m.map) continue;
    m.userData.baseMap ||= m.map;
    m.map = outfitTexture(m.userData.baseMap, hero.outfit, body);
    m.needsUpdate = true;
  }
}
