import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { Assets } from '../assets/AssetLoader';
import { createCharacter, disposeCharacter } from '../game/characters';
import { ELEMENTS } from '../data';

/**
 * Small turntable of the player model for the Character screen. Its own renderer, created on
 * mount and released (with its WebGL context) on unmount; only draws while on screen.
 */
export default function HeroPreview({ hero, element }) {
  const mountRef = useRef(null);
  const stage = useRef(null);
  const [ready, setReady] = useState(Assets.ready);

  useEffect(() => {
    if (!ready) Assets.load().then(() => setReady(true)).catch(() => {});
  }, [ready]);

  // renderer + scene (once)
  useEffect(() => {
    const el = mountRef.current;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    el.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    camera.position.set(0, 1.9, 7.2);
    camera.lookAt(0, 1.25, 0);
    scene.add(new THREE.HemisphereLight(0xcfd8ff, 0x2a1a30, 1.6));
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(2, 4, 3);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0xb48aff, 2.5);
    rim.position.set(-3, 2, -3);
    scene.add(rim);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1.3, 48), new THREE.MeshBasicMaterial({ color: 0xb48aff, transparent: true, opacity: 0.18 }));
    disc.rotation.x = -Math.PI / 2;
    scene.add(disc);
    const resize = () => {
      const w = el.clientWidth || 300, h = el.clientHeight || 400;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(el);
    const st = { renderer, scene, camera, ch: null, yaw: 0.5, drag: null, disc };
    stage.current = st;
    if (import.meta.env.DEV) window.__heroPreview = st;
    let last = performance.now(), raf = 0;
    const loop = (now) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (st.ch) {
        if (!st.drag && !st.hold) st.yaw += dt * 0.5;
        st.ch.group.rotation.y = st.yaw;
        st.ch.animator.update(dt);
        st.ch.extras.book?.update(dt);
      }
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(loop);
    const down = (e) => { st.drag = { x: e.clientX, yaw: st.yaw }; };
    const move = (e) => { if (st.drag) st.yaw = st.drag.yaw + (e.clientX - st.drag.x) * 0.012; };
    const up = () => { st.drag = null; };
    renderer.domElement.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (st.ch) disposeCharacter(st.ch);
      disc.geometry.dispose();
      disc.material.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
      stage.current = null;
    };
  }, []);

  // (re)build the model when the look changes
  const lookKey = `${hero.gender}|${hero.outfit}`;
  useEffect(() => {
    const st = stage.current;
    if (!ready || !st) return;
    if (st.ch) { st.scene.remove(st.ch.group); disposeCharacter(st.ch); }
    const ch = createCharacter('player', { hero });
    ch.animator.play('locomotion', { fade: 0 });
    ch.animator.setBlend({ Idle: 1, Running_A: 0, Walking_Backwards: 0, Running_Strafe_Left: 0, Running_Strafe_Right: 0 });
    ch.extras.book?.setElement(ELEMENTS[element]?.color ?? 0xff7a2a);
    st.scene.add(ch.group);
    st.ch = ch;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, lookKey]);

  useEffect(() => {
    stage.current?.ch?.extras.book?.setElement(ELEMENTS[element]?.color ?? 0xff7a2a);
    stage.current?.disc.material.color.setHex(ELEMENTS[element]?.color ?? 0xb48aff);
  }, [element, ready]);

  return (
    <div className="hero-preview" ref={mountRef}>
      {!ready && <div className="hero-preview-loading">Summoning…</div>}
      <div className="hero-preview-hint">drag to turn</div>
    </div>
  );
}
