import * as THREE from 'three';
import { G, makeGlow } from './fx';
import { gsap } from '../vfx/VfxClock';

/*
 * The player's weapon: a living grimoire held open in the mage's left hand (mounted on the
 * hand socket, so it follows every animation), with a rotating sigil above its pages.
 * Casting flips pages, punches the book forward and flares the sigil; an ultimate tears the
 * book out of the hand, lifts it overhead, enlarges it and spins it, then it flies back.
 *
 * Hierarchy (book-local: spine along Z, pages spread along X, face = +Y):
 *   root (hand pivot / overhead)  ->  hover (bob / punch / spin)  ->  tilt  ->  halves, pages, sigil, orb
 */
const W = 0.5, H = 0.66, T = 0.035; // half-book width, height, cover thickness
// held pose (relative to the character's yaw): pages up, tipped back toward the reader
const HOLD_TILT = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -0.5);
const HOLD_LIFT = new THREE.Vector3(0.06, 0.1, 0.1); // world-ish offset above the palm (char space)
const _qp = new THREE.Quaternion();
const _qa = new THREE.Quaternion();
const _off = new THREE.Vector3();
const _sp = new THREE.Vector3();

let sigilTex = null;
function sigilTexture() {
  if (sigilTex) return sigilTex;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  x.translate(128, 128);
  x.strokeStyle = '#fff';
  x.lineWidth = 6;
  x.beginPath(); x.arc(0, 0, 118, 0, Math.PI * 2); x.stroke();
  x.lineWidth = 3;
  x.beginPath(); x.arc(0, 0, 100, 0, Math.PI * 2); x.stroke();
  x.beginPath(); x.arc(0, 0, 46, 0, Math.PI * 2); x.stroke();
  // hexagram
  for (let k = 0; k < 2; k++) {
    x.beginPath();
    for (let i = 0; i <= 3; i++) {
      const a = (i / 3) * Math.PI * 2 + k * Math.PI / 3 - Math.PI / 2;
      const px = Math.cos(a) * 100, py = Math.sin(a) * 100;
      if (i === 0) x.moveTo(px, py); else x.lineTo(px, py);
    }
    x.stroke();
  }
  // rune ticks between the rings
  x.lineWidth = 4;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r0 = 104, r1 = i % 3 === 0 ? 116 : 110;
    x.beginPath(); x.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); x.lineTo(Math.cos(a) * r1, Math.sin(a) * r1); x.stroke();
  }
  sigilTex = new THREE.CanvasTexture(c);
  sigilTex.colorSpace = THREE.SRGBColorSpace;
  sigilTex.userData.shared = true;
  return sigilTex;
}
export { sigilTexture };

export class GrimoireBook {
  constructor(color = 0xff6a1f) {
    this.root = new THREE.Group();
    this.hover = new THREE.Group();
    this.tilt = new THREE.Group();
    this.root.add(this.hover);
    this.hover.add(this.tilt);
    this.tilt.rotation.x = -0.55; // face tipped back toward the reader

    this.coverMat = new THREE.MeshStandardMaterial({ color: 0x3a1a10, roughness: 0.55, metalness: 0.15, emissive: 0x000000 });
    this.trimMat = new THREE.MeshStandardMaterial({ color: 0xd8b04a, roughness: 0.3, metalness: 0.85, emissive: 0x2a1800 });
    this.pageMat = new THREE.MeshStandardMaterial({ color: 0xf2e6c8, roughness: 0.9, emissive: 0x1a1208 });
    this.runeMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    this.sigilMat = new THREE.MeshBasicMaterial({ map: sigilTexture(), color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });

    // two hinged halves (cover + page block), spine at x = 0
    this.halves = [-1, 1].map((side) => {
      const pivot = new THREE.Group();
      const cover = new THREE.Mesh(G('box', W, T, H), this.coverMat);
      cover.position.set(side * W / 2, 0, 0);
      const pages = new THREE.Mesh(G('box', W * 0.94, 0.07, H * 0.94), this.pageMat);
      pages.position.set(side * W * 0.48, T / 2 + 0.035, 0);
      // gold corner caps
      for (const z of [-1, 1]) {
        const cap = new THREE.Mesh(G('box', 0.09, T * 1.4, 0.09), this.trimMat);
        cap.position.set(side * (W - 0.05), 0, z * (H / 2 - 0.05));
        pivot.add(cap);
      }
      // glowing rune strip printed on the page
      const rune = new THREE.Mesh(G('plane', 1, 1), this.runeMat);
      rune.rotation.x = -Math.PI / 2;
      rune.scale.set(W * 0.6, H * 0.06, 1);
      rune.position.set(side * W * 0.48, T / 2 + 0.072, -H * 0.18);
      const rune2 = rune.clone();
      rune2.position.z = H * 0.02;
      rune2.scale.x = W * 0.5;
      pivot.add(cover, pages, rune, rune2);
      this.tilt.add(pivot);
      return { pivot, side };
    });
    const spine = new THREE.Mesh(G('cyl', 0.05, 0.05, H, 8), this.coverMat);
    spine.rotation.x = Math.PI / 2;
    spine.position.y = -0.01;
    this.tilt.add(spine);
    // gem on the (closed) front cover
    this.gem = new THREE.Mesh(G('oct', 0.07, 0), this.runeMat);
    this.gem.position.set(W / 2, -T, 0);
    this.halves[1].pivot.add(this.gem);

    // loose pages that flip on every cast
    this.flips = [];
    for (let i = 0; i < 3; i++) {
      const pivot = new THREE.Group();
      const leaf = new THREE.Mesh(G('box', W * 0.9, 0.006, H * 0.9), this.pageMat);
      leaf.position.x = W * 0.46;
      pivot.add(leaf);
      pivot.position.y = T / 2 + 0.075 + i * 0.004;
      pivot.visible = false;
      this.tilt.add(pivot);
      this.flips.push({ pivot, t: 1 });
    }
    this.flipNext = 0;

    // hovering sigil + the casting orb above the pages
    this.sigil = new THREE.Mesh(G('plane', 1, 1), this.sigilMat);
    this.sigil.rotation.x = -Math.PI / 2;
    this.sigil.position.y = 0.16;
    this.sigil.scale.setScalar(0.9);
    this.tilt.add(this.sigil);
    this.orbMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.orb = new THREE.Mesh(G('ico', 0.09, 1), this.orbMat);
    this.orb.position.y = 0.42;
    this.tilt.add(this.orb);
    this.orbGlow = makeGlow(color, 0.9, 0.9);
    this.orbGlow.position.y = 0.42;
    this.tilt.add(this.orbGlow);
    this.root.traverse((o) => { if (o.isMesh) o.castShadow = o.material === this.coverMat || o.material === this.pageMat; });

    this.open = 0.85;
    this.openTarget = 0.85;
    this.flare = 0;
    this.lift = { y: 0, s: 1, spin: 0 };
    this.punch = 0;
    this.home = null; // hand pivot the book rests in (see mount)
    this.away = null; // object the book flies to during an ultimate (the character root)
    this.t = Math.random() * 10;
    this.setElement(color);
  }

  /** Recolour the book for a grimoire element: dyed leather, glowing runes and sigil. */
  setElement(color) {
    const c = new THREE.Color(color);
    this.color = c.clone();
    this.coverMat.color.copy(c).multiplyScalar(0.28).offsetHSL(0, -0.05, 0.02);
    this.coverMat.emissive.copy(c).multiplyScalar(0.05);
    this.runeMat.color.copy(c).multiplyScalar(2.2);
    this.sigilMat.color.copy(c).multiplyScalar(1.6);
    this.orbMat.color.copy(c).multiplyScalar(3);
  }

  /**
   * Hold the book: `pivot` is a node on the hand socket (already oriented so book-local +Y
   * is the page face); `away` is where it flies for ultimates.
   */
  mount(pivot, away) {
    this.home = pivot;
    this.away = away;
    this.tilt.rotation.x = 0;
    pivot.add(this.root);
  }

  /** Normal cast: snap open, flip a page, flare the sigil. power ~1 (basic) … 2 (finisher). */
  cast(power = 1) {
    this.flare = Math.min(2.5, this.flare + power);
    this.punch = Math.min(1.4, this.punch + 0.5 + power * 0.35);
    if (power >= 2) {
      gsap.killTweensOf(this.lift, 'spin');
      gsap.fromTo(this.lift, { spin: 0 }, { spin: Math.PI * 2, duration: 0.42, ease: 'power3.out' });
    }
    this.open = Math.min(1.08, this.open + 0.15 * power);
    const f = this.flips[this.flipNext];
    this.flipNext = (this.flipNext + 1) % this.flips.length;
    f.t = 0;
    f.pivot.visible = true;
  }

  /** Grimoire Union: the book spins and shrinks into the caster, then hides. */
  dive() {
    const r = this.root;
    gsap.killTweensOf(r.scale);
    this.cast(2);
    gsap.to(r.scale, { x: 0.01, y: 0.01, z: 0.01, duration: 0.35, ease: 'back.in(2.2)', onComplete: () => { r.visible = false; } });
  }

  /** Union over: the book pops back into the hand. */
  emerge() {
    const r = this.root;
    gsap.killTweensOf(r.scale);
    r.visible = true;
    r.scale.setScalar(0.01);
    gsap.to(r.scale, { x: 1, y: 1, z: 1, duration: 0.45, ease: 'back.out(2)' });
    this.cast(1.4);
  }

  /** Ultimate: rise overhead, grow, spin pages for `dur` seconds, then settle back. */
  ultimate(dur) {
    gsap.killTweensOf(this.lift);
    this.flare = 3;
    if (!this.home || this.root.parent !== this.home) {
      gsap.timeline()
        .to(this.lift, { y: 2.1, s: 2.3, duration: 0.45, ease: 'back.out(1.6)' })
        .to(this.lift, { spin: Math.PI * 4, duration: dur, ease: 'power2.inOut' }, 0)
        .to(this.lift, { y: 0, s: 1, duration: 0.6, ease: 'power3.inOut' }, dur)
        .set(this.lift, { spin: 0 });
      return;
    }
    // leave the hand (keeping the world transform), rise overhead face-up, spin, return
    const r = this.root;
    gsap.killTweensOf([r.position, r.scale, this.fly ?? {}]);
    this.away.attach(r);
    const q0 = r.quaternion.clone();
    const q1 = new THREE.Quaternion();
    this.fly = { k: 0 };
    gsap.timeline()
      .to(r.position, { x: 0, y: 3.3, z: 0.35, duration: 0.45, ease: 'back.out(1.4)' }, 0)
      .to(r.scale, { x: 2.4, y: 2.4, z: 2.4, duration: 0.45, ease: 'back.out(1.6)' }, 0)
      .to(this.fly, { k: 1, duration: 0.4, ease: 'power2.out', onUpdate: () => r.quaternion.slerpQuaternions(q0, q1, this.fly.k) }, 0)
      .to(this.lift, { spin: Math.PI * 4, duration: dur, ease: 'power2.inOut' }, 0)
      // fly back down: tween in character space toward the palm, then re-seat in the hand
      .add(() => {
        const from = r.position.clone();
        const back = { k: 0 };
        gsap.to(r.scale, { x: 1, y: 1, z: 1, duration: 0.45, ease: 'power3.in' });
        gsap.to(back, {
          k: 1, duration: 0.45, ease: 'power3.in',
          onUpdate: () => {
            this.home.getWorldPosition(_off);
            this.away.worldToLocal(_off);
            r.position.lerpVectors(from, _off, back.k);
          },
          onComplete: () => { this.home.attach(r); r.scale.setScalar(1); },
        });
      }, dur)
      .set(this.lift, { spin: 0 }, dur + 0.5);
  }

  /**
   * Held: the hand socket drives the position, but the orientation is set in character
   * space so the book always lies open toward the reader whatever the arm is doing.
   */
  holdPose() {
    const r = this.root;
    if (!this.home || r.parent !== this.home) return;
    this.home.updateWorldMatrix(true, false);
    this.home.matrixWorld.decompose(_off, _qp, _sp);
    this.away.getWorldQuaternion(_qa);
    _qa.multiply(HOLD_TILT);
    _qp.invert();
    r.quaternion.copy(_qp).multiply(_qa);
    // lift above the palm: char-space offset -> socket-local units
    _off.copy(HOLD_LIFT).applyQuaternion(this.away.getWorldQuaternion(_qa)).applyQuaternion(_qp).divideScalar(_sp.x || 1);
    r.position.copy(_off);
  }

  update(dt) {
    this.t += dt;
    this.holdPose();
    const t = this.t;
    // held: hovers a hair above the palm; a cast punches it up off the hand and swells it
    this.punch = Math.max(0, this.punch - dt * 5);
    const bob = this.home ? 0.025 : 0.06;
    this.hover.position.y = Math.sin(t * 2.1) * bob + this.lift.y + 0.05 + this.punch * 0.12;
    this.hover.rotation.z = Math.sin(t * 1.3) * 0.05;
    this.hover.rotation.y = this.lift.spin + Math.sin(t * 0.9) * 0.08;
    this.hover.scale.setScalar(this.lift.s * (1 + this.punch * 0.18));
    // open/close spring toward the resting pose
    this.open += (this.openTarget - this.open) * Math.min(1, dt * 6);
    const ang = (1 - this.open) * 1.3;
    this.halves[0].pivot.rotation.z = -ang;
    this.halves[1].pivot.rotation.z = ang;
    // page flips: rotate a leaf from the right half over the spine to the left
    for (const f of this.flips) {
      if (f.t >= 1) continue;
      f.t = Math.min(1, f.t + dt * 3.2);
      const e = 1 - Math.pow(1 - f.t, 3);
      f.pivot.rotation.z = e * Math.PI;
      f.pivot.position.y = T / 2 + 0.075 + Math.sin(e * Math.PI) * 0.06;
      if (f.t >= 1) f.pivot.visible = false;
    }
    this.flare = Math.max(0, this.flare - dt * 2.2);
    this.sigil.rotation.z += dt * (0.6 + this.flare * 3);
    this.sigil.scale.setScalar(0.85 + this.flare * 0.35 + Math.sin(t * 3) * 0.03);
    this.sigilMat.opacity = Math.min(1, 0.55 + this.flare * 0.3);
    this.orbGlow.scale.setScalar(0.8 + this.flare * 0.7 + Math.sin(t * 6) * 0.06);
    this.orb.scale.setScalar(0.9 + this.flare * 0.4);
    this.runeMat.opacity = Math.min(1, 0.65 + this.flare * 0.2) * (0.85 + Math.sin(t * 4) * 0.15);
  }

  dispose() {
    gsap.killTweensOf([this.lift, this.root.position, this.root.scale, this.fly ?? {}]);
    for (const m of [this.coverMat, this.trimMat, this.pageMat, this.runeMat, this.sigilMat, this.orbMat]) m.dispose();
  }
}
