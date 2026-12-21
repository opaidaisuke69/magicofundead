import * as THREE from 'three';

/* Procedural alpha textures shared by the VFX modules (created once, never disposed per level). */

function canvasTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.userData.shared = true;
  return t;
}

let ringTex = null;
/** Soft shock-ring: bright thin edge, faint inner wash. */
export function ringTexture() {
  return ringTex ??= canvasTex(128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,255,255,0)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.08)');
    g.addColorStop(0.86, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.92, 'rgba(255,255,255,1)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
}

let flareTex = null;
/** Lens-flare star: hot round core with four long thin rays and four short diagonal ones. */
export function flareTexture() {
  return flareTex ??= canvasTex(256, (ctx, s) => {
    const h = s / 2;
    ctx.globalCompositeOperation = 'lighter';
    const core = ctx.createRadialGradient(h, h, 0, h, h, h * 0.42);
    core.addColorStop(0, 'rgba(255,255,255,1)');
    core.addColorStop(0.25, 'rgba(255,255,255,0.75)');
    core.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = core;
    ctx.fillRect(0, 0, s, s);
    const ray = (angle, len, w, a) => {
      ctx.save();
      ctx.translate(h, h);
      ctx.rotate(angle);
      const g = ctx.createLinearGradient(-len, 0, len, 0);
      g.addColorStop(0, 'rgba(255,255,255,0)');
      g.addColorStop(0.5, `rgba(255,255,255,${a})`);
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(-len, 0); ctx.quadraticCurveTo(0, -w, len, 0); ctx.quadraticCurveTo(0, w, -len, 0);
      ctx.fill();
      ctx.restore();
    };
    ray(0, h, 7, 1); ray(Math.PI / 2, h, 7, 1);
    ray(Math.PI / 4, h * 0.55, 4, 0.6); ray(-Math.PI / 4, h * 0.55, 4, 0.6);
  });
}
