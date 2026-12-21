import * as THREE from 'three';
import { G } from './fx';
import { ARENA_R } from '../data';

function groundTexture(theme) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = theme.ground[0];
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) {
    ctx.globalAlpha = 0.18 + Math.random() * 0.2;
    ctx.fillStyle = theme.ground[(Math.random() * theme.ground.length) | 0];
    const r = 2 + Math.random() * 14;
    ctx.beginPath();
    ctx.arc(Math.random() * 512, Math.random() * 512, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 0.5;
  ctx.strokeStyle = theme.ground[3];
  for (let i = 0; i < 700; i++) {
    const x = Math.random() * 512, y = Math.random() * 512;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - 0.5) * 6, y - 3 - Math.random() * 6);
    ctx.stroke();
  }
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = '#000';
  for (let i = 0; i < 40; i++) {
    ctx.beginPath();
    ctx.ellipse(Math.random() * 512, Math.random() * 512, 4 + Math.random() * 10, 3 + Math.random() * 6, Math.random() * 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export function buildArena(scene, theme) {
  const tex = groundTexture(theme);
  const stone = new THREE.MeshStandardMaterial({ color: theme.stone, roughness: 0.95, flatShading: true });
  const darkStone = new THREE.MeshStandardMaterial({ color: new THREE.Color(theme.stone).multiplyScalar(0.6), roughness: 1, flatShading: true });
  const wood = new THREE.MeshStandardMaterial({ color: 0x2a1e18, roughness: 1, flatShading: true });
  const iron = new THREE.MeshStandardMaterial({ color: 0x2a2a30, roughness: 0.6, metalness: 0.6 });
  const groundMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1 });
  const runeMat = new THREE.MeshBasicMaterial({ color: theme.accent, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });
  const mats = [stone, darkStone, wood, iron, groundMat, runeMat];

  const ground = new THREE.Mesh(new THREE.CircleGeometry(110, 64), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  // stone path around the arena edge
  const path = new THREE.Mesh(new THREE.RingGeometry(ARENA_R - 0.4, ARENA_R + 1.4, 96), darkStone);
  path.rotation.x = -Math.PI / 2;
  path.position.y = 0.02;
  path.receiveShadow = true;
  scene.add(path);

  // central summoning circle
  const runes = new THREE.Group();
  for (const [a, b] of [[5.6, 5.9], [7.2, 7.35], [3.2, 3.35]]) {
    const r = new THREE.Mesh(new THREE.RingGeometry(a, b, 72), runeMat);
    r.rotation.x = -Math.PI / 2;
    r.position.y = 0.03;
    runes.add(r);
  }
  for (let i = 0; i < 5; i++) {
    const a1 = (i / 5) * Math.PI * 2, a2 = ((i + 2) / 5) * Math.PI * 2;
    const x1 = Math.cos(a1) * 5.6, z1 = Math.sin(a1) * 5.6, x2 = Math.cos(a2) * 5.6, z2 = Math.sin(a2) * 5.6;
    const len = Math.hypot(x2 - x1, z2 - z1);
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(0.15, len), runeMat);
    bar.rotation.x = -Math.PI / 2;
    bar.rotation.z = -Math.atan2(z2 - z1, x2 - x1) + Math.PI / 2;
    bar.position.set((x1 + x2) / 2, 0.035, (z1 + z2) / 2);
    runes.add(bar);
  }
  scene.add(runes);

  // ring of broken pillars + iron fence
  const pillarCount = 40;
  for (let i = 0; i < pillarCount; i++) {
    const a = (i / pillarCount) * Math.PI * 2;
    const r = ARENA_R + 2.2;
    const h = i % 5 === 0 ? 4.5 : 1.4 + Math.random() * 1.6;
    const p = new THREE.Mesh(G('box', 1, 1, 1), stone);
    p.scale.set(1.0, h, 1.0);
    p.position.set(Math.cos(a) * r, h / 2, Math.sin(a) * r);
    p.rotation.y = -a + (Math.random() - 0.5) * 0.2;
    p.castShadow = true;
    p.receiveShadow = true;
    scene.add(p);
    if (i % 5 === 0) {
      const cap = new THREE.Mesh(G('cone', 0.8, 0.9, 4), darkStone);
      cap.position.set(p.position.x, h + 0.45, p.position.z);
      cap.rotation.y = Math.PI / 4 - a;
      scene.add(cap);
    }
    // fence bars between pillars
    for (let j = 1; j < 4; j++) {
      const b = a + (j / 4) * ((Math.PI * 2) / pillarCount);
      const bar = new THREE.Mesh(G('cyl', 0.04, 0.04, 1.8, 4), iron);
      bar.position.set(Math.cos(b) * r, 0.9, Math.sin(b) * r);
      scene.add(bar);
      const tip = new THREE.Mesh(G('cone', 0.08, 0.25, 4), iron);
      tip.position.set(bar.position.x, 1.9, bar.position.z);
      scene.add(tip);
    }
  }

  // gravestones (decorative)
  const rng = (a, b) => a + Math.random() * (b - a);
  for (let i = 0; i < 46; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = rng(9, ARENA_R - 3);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const g = new THREE.Group();
    const kind = Math.random();
    if (kind < 0.55) {
      const slab = new THREE.Mesh(G('box', 0.8, 1.0, 0.22), stone);
      slab.position.y = 0.5;
      const top = new THREE.Mesh(G('cyl', 0.4, 0.4, 0.22, 10, 1, false, 0, Math.PI), stone);
      top.rotation.set(Math.PI / 2, Math.PI / 2, 0);
      top.position.y = 1.0;
      g.add(slab, top);
    } else if (kind < 0.85) {
      const v = new THREE.Mesh(G('box', 0.2, 1.4, 0.2), darkStone);
      v.position.y = 0.7;
      const h = new THREE.Mesh(G('box', 0.8, 0.2, 0.2), darkStone);
      h.position.y = 1.0;
      g.add(v, h);
    } else {
      const slab = new THREE.Mesh(G('box', 1.0, 0.25, 2.0), darkStone);
      slab.position.y = 0.12;
      g.add(slab);
    }
    g.children.forEach((c) => { c.castShadow = true; c.receiveShadow = true; });
    g.position.set(x, 0, z);
    g.rotation.set((Math.random() - 0.5) * 0.25, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.2);
    scene.add(g);
  }

  // dead trees outside the arena
  for (let i = 0; i < 46; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = rng(ARENA_R + 6, ARENA_R + 34);
    const t = new THREE.Group();
    const h = rng(4, 8);
    const trunk = new THREE.Mesh(G('cyl', 0.18, 0.45, 1, 6), wood);
    trunk.scale.set(1, h, 1);
    trunk.position.y = h / 2;
    t.add(trunk);
    for (let j = 0; j < 4; j++) {
      const br = new THREE.Mesh(G('cyl', 0.05, 0.14, 1, 5), wood);
      const bl = rng(1.5, 3);
      br.scale.set(1, bl, 1);
      const by = h * rng(0.5, 0.95);
      const ba = Math.random() * Math.PI * 2;
      br.position.set(Math.cos(ba) * bl * 0.4, by + bl * 0.3, Math.sin(ba) * bl * 0.4);
      br.rotation.set(Math.sin(ba) * 0.9, 0, -Math.cos(ba) * 0.9);
      t.add(br);
    }
    t.children.forEach((c) => { c.castShadow = true; });
    t.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    t.rotation.y = Math.random() * 6;
    scene.add(t);
  }

  // rocks outside
  for (let i = 0; i < 30; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = rng(ARENA_R + 4, ARENA_R + 26);
    const rock = new THREE.Mesh(G('dodeca', 1, 0), darkStone);
    const s = rng(0.6, 2.2);
    rock.scale.set(s, s * 0.6, s);
    rock.position.set(Math.cos(a) * r, s * 0.2, Math.sin(a) * r);
    rock.rotation.set(Math.random(), Math.random(), Math.random());
    rock.castShadow = true;
    scene.add(rock);
  }

  // braziers
  const braziers = [];
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const r = ARENA_R - 3;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    const base = new THREE.Mesh(G('cyl', 0.25, 0.45, 1.4, 8), stone);
    base.position.set(x, 0.7, z);
    base.castShadow = true;
    const bowl = new THREE.Mesh(G('cyl', 0.8, 0.4, 0.45, 10), iron);
    bowl.position.set(x, 1.6, z);
    bowl.castShadow = true;
    scene.add(base, bowl);
    braziers.push(new THREE.Vector3(x, 1.9, z));
  }

  return {
    braziers,
    runes,
    dispose() {
      tex.dispose();
      mats.forEach((m) => m.dispose());
      ground.geometry.dispose();
      path.geometry.dispose();
      runes.children.forEach((c) => c.geometry.dispose());
    },
  };
}
