import * as THREE from 'three';
import {
  BatchedRenderer, ParticleSystem, RenderMode, ConstantValue, IntervalValue, ConstantColor, Vector4,
  Vector3 as QVector3, SphereEmitter, PointEmitter, ColorOverLife, SizeOverLife, SpeedOverLife,
  Gradient, PiecewiseBezier, Bezier, ApplyForce, WidthOverLength,
} from 'three.quarks';
import { glowTexture } from '../game/fx';
import { QUALITY, pcount } from './Quality';
import { flareTexture, ringTexture } from './textures';

/*
 * GPU-batched particles (three.quarks). Every style below is ONE persistent world-space
 * system; effects call `burst()` which re-targets the system's generators (colour, speed,
 * size, life, radius) and spawns N particles at a world position. No systems or materials
 * are created during play, and all systems sharing a material/render mode draw in one call.
 *
 * Trails are a fixed pool of ribbon systems (RenderMode.Trail, followLocalOrigin) that
 * attach to a moving object, then detach and shrink away when it dies.
 */

const fade = (a0 = 1) => new Gradient([[new QVector3(1, 1, 1), 0], [new QVector3(1, 1, 1), 1]], [[a0, 0], [a0 * 0.8, 0.5], [0, 1]]);
const curve = (a, b, c, d) => new PiecewiseBezier([[new Bezier(a, b, c, d), 0]]);

function trailTexture() {
  const c = document.createElement('canvas');
  c.width = 64; c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.65)');
  g.addColorStop(0.5, 'rgba(255,255,255,1)');
  g.addColorStop(0.65, 'rgba(255,255,255,0.65)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const additive = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
const normal = (map) => new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, blending: THREE.NormalBlending, side: THREE.DoubleSide });

/** A recolourable burst style. */
class BurstStyle {
  constructor(batch, scene, params) {
    this.color = new Vector4(1, 1, 1, 1);
    this.speed = new IntervalValue(1, 2);
    this.size = new IntervalValue(0.2, 0.4);
    this.life = new IntervalValue(0.3, 0.6);
    this.shape = new SphereEmitter({ radius: 0.2, thickness: 1 });
    this.sys = new ParticleSystem({
      looping: true,
      duration: 1,
      worldSpace: true,
      emissionOverTime: new ConstantValue(0),
      startColor: new ConstantColor(this.color),
      startSpeed: this.speed,
      startSize: this.size,
      startLife: this.life,
      shape: this.shape,
      ...params,
    });
    batch.addSystem(this.sys);
    scene.add(this.sys.emitter);
  }
}

const _m = new THREE.Matrix4();
const _c = new THREE.Color();

export class ParticleFX {
  constructor(scene) {
    this.scene = scene;
    this.batch = new BatchedRenderer();
    scene.add(this.batch);
    const glow = glowTexture();
    this.mats = [additive(glow), normal(glow), additive(trailTexture()), additive(flareTexture()), additive(ringTexture())];
    const [addMat, normMat, trailMat, flareMat, shockMat] = this.mats;

    this.styles = {
      // comet tails: soft orbs left in place that shrink away (no ribbons, no wedges)
      stream: new BurstStyle(this.batch, scene, {
        material: addMat,
        behaviors: [new SpeedOverLife(curve(1, 0.5, 0.2, 0)), new SizeOverLife(curve(1, 0.8, 0.45, 0)), new ColorOverLife(fade())],
      }),
      // lens-flare stars (cast flashes, bolt hits)
      flare: new BurstStyle(this.batch, scene, {
        material: flareMat,
        startRotation: new IntervalValue(0, Math.PI * 2),
        behaviors: [new SizeOverLife(curve(0.35, 1.25, 1.05, 0.8)), new ColorOverLife(fade())],
      }),
      // camera-facing shock rings that blow outward
      shock: new BurstStyle(this.batch, scene, {
        material: shockMat,
        behaviors: [new SizeOverLife(curve(0.15, 0.75, 0.95, 1)), new ColorOverLife(fade())],
      }),
      // stretched hot sparks with gravity and drag
      sparks: new BurstStyle(this.batch, scene, {
        material: addMat,
        renderMode: RenderMode.StretchedBillBoard,
        rendererEmitterSettings: { speedFactor: 0.045, lengthFactor: 1 },
        behaviors: [
          new ApplyForce(new QVector3(0, -1, 0), new ConstantValue(10)),
          new SpeedOverLife(curve(1, 0.6, 0.35, 0.2)),
          new SizeOverLife(curve(1, 0.9, 0.5, 0)),
          new ColorOverLife(fade()),
        ],
      }),
      // weightless fast arcs (lightning crackle, holy rays)
      zaps: new BurstStyle(this.batch, scene, {
        material: addMat,
        renderMode: RenderMode.StretchedBillBoard,
        rendererEmitterSettings: { speedFactor: 0.06, lengthFactor: 1 },
        behaviors: [new SpeedOverLife(curve(1, 0.4, 0.15, 0.05)), new ColorOverLife(fade())],
      }),
      // expanding soft flash puffs (impact cores, muzzle flashes)
      flash: new BurstStyle(this.batch, scene, {
        material: addMat,
        behaviors: [new SizeOverLife(curve(0.5, 1.2, 1.4, 1.5)), new ColorOverLife(fade())],
      }),
      // floating motes / embers / snow (drift up, linger)
      motes: new BurstStyle(this.batch, scene, {
        material: addMat,
        behaviors: [
          new ApplyForce(new QVector3(0, 1, 0), new ConstantValue(2.2)),
          new SpeedOverLife(curve(1, 0.5, 0.3, 0.2)),
          new SizeOverLife(curve(0.6, 1, 0.8, 0)),
          new ColorOverLife(fade()),
        ],
      }),
      // smoke / dust / mist (alpha blended, rising, growing)
      smoke: new BurstStyle(this.batch, scene, {
        material: normMat,
        behaviors: [
          new ApplyForce(new QVector3(0, 1, 0), new ConstantValue(1.2)),
          new SpeedOverLife(curve(1, 0.3, 0.1, 0.05)),
          new SizeOverLife(curve(0.6, 1.3, 1.8, 2.1)),
          new ColorOverLife(fade(0.55)),
        ],
      }),
      // heavy debris / ice shards (falls hard)
      debris: new BurstStyle(this.batch, scene, {
        material: normMat,
        renderMode: RenderMode.StretchedBillBoard,
        rendererEmitterSettings: { speedFactor: 0.03, lengthFactor: 1.2 },
        behaviors: [new ApplyForce(new QVector3(0, -1, 0), new ConstantValue(24)), new ColorOverLife(fade())],
      }),
      // anticipation: particles pulled inward to a point
      gather: new BurstStyle(this.batch, scene, {
        material: addMat,
        behaviors: [new SizeOverLife(curve(0.3, 0.8, 1, 0.6)), new ColorOverLife(fade())],
      }),
    };

    // ── trail pool ──
    this.trails = [];
    this.trailTimers = [];
    for (let i = 0; i < QUALITY.trailPool; i++) {
      const color = new Vector4(1, 1, 1, 1);
      const width = new ConstantValue(0.5);
      const length = new ConstantValue(14);
      const sys = new ParticleSystem({
        looping: false,
        duration: 1000,
        worldSpace: true,
        startLife: new ConstantValue(1000),
        startSpeed: new ConstantValue(0),
        startSize: width,
        startColor: new ConstantColor(color),
        emissionOverTime: new ConstantValue(0),
        emissionBursts: [{ time: 0, count: new ConstantValue(1), cycle: 1, interval: 0.01, probability: 1 }],
        shape: new PointEmitter(),
        material: trailMat,
        renderMode: RenderMode.Trail,
        rendererEmitterSettings: { startLength: length, followLocalOrigin: true },
        behaviors: [new WidthOverLength(curve(0, 0.45, 0.85, 1))],
      });
      sys.stop();
      this.batch.addSystem(sys);
      scene.add(sys.emitter);
      this.trails.push({ sys, color, width, length, busy: false, owner: null });
    }
  }

  /**
   * Spawn `count` particles of a style at `pos`.
   * o: { color (hex), intensity (HDR multiplier), alpha, speed:[a,b], size:[a,b], life:[a,b], radius }
   */
  burst(style, pos, count, o = {}) {
    const st = this.styles[style];
    const n = pcount(count);
    const c = _c.set(o.color ?? 0xffffff);
    const k = o.intensity ?? 1;
    st.color.set(c.r * k, c.g * k, c.b * k, o.alpha ?? 1);
    const [s0, s1] = o.speed ?? [2, 5];
    st.speed.a = s0; st.speed.b = s1;
    const [z0, z1] = o.size ?? [0.2, 0.4];
    st.size.a = z0; st.size.b = z1;
    const [l0, l1] = o.life ?? [0.3, 0.6];
    st.life.a = l0; st.life.b = l1;
    st.shape.radius = o.radius ?? 0.2;
    _m.makeTranslation(pos.x, pos.y, pos.z);
    st.sys.spawn(n, st.sys.emissionState, _m);
  }

  /**
   * One particle, no budget scaling: for per-frame emitters that already space themselves.
   * Colour is pre-multiplied by `k` (HDR) - callers pass a THREE.Color to avoid hex parsing.
   */
  emit(style, x, y, z, color, k, size, life, speed = 0, radius = 0) {
    const st = this.styles[style];
    st.color.set(color.r * k, color.g * k, color.b * k, 1);
    st.speed.a = st.speed.b = speed;
    st.size.a = size * 0.85; st.size.b = size;
    st.life.a = life * 0.85; st.life.b = life;
    st.shape.radius = radius;
    _m.makeTranslation(x, y, z);
    st.sys.spawn(1, st.sys.emissionState, _m);
  }

  /** Attach a ribbon trail to a moving object. Returns a handle (or null if the pool is empty). */
  trail(obj, color, { width = 0.5, length = 14, intensity = 2.5 } = {}) {
    const t = this.trails.find((x) => !x.busy);
    if (!t) return null;
    const c = _c.set(color);
    t.color.set(c.r * intensity, c.g * intensity, c.b * intensity, 1);
    t.width.value = width;
    t.length.value = length;
    t.busy = true;
    t.owner = obj;
    obj.add(t.sys.emitter);
    t.sys.emitter.position.set(0, 0, 0);
    t.sys.restart();
    return t;
  }

  /** Detach: the ribbon stops at the last position and collapses, then returns to the pool. */
  endTrail(t) {
    if (!t || !t.owner) return;
    this.scene.attach(t.sys.emitter);
    t.owner = null;
    this.trailTimers.push({ t, left: 0.35 });
  }

  update(dt) {
    for (const t of this.trails) if (t.owner) t.sys.emitter.updateWorldMatrix(true, false);
    for (let i = this.trailTimers.length - 1; i >= 0; i--) {
      const tm = this.trailTimers[i];
      tm.left -= dt;
      if (tm.left <= 0) {
        tm.t.sys.stop();
        tm.t.busy = false;
        this.trailTimers.splice(i, 1);
      }
    }
    if (dt > 0) this.batch.update(dt);
  }

  dispose() {
    for (const st of Object.values(this.styles)) st.sys.dispose();
    for (const t of this.trails) t.sys.dispose();
    this.scene.remove(this.batch);
    this.batch.dispose?.();
    for (const m of this.mats) { if (m.map !== glowTexture()) m.map?.dispose(); m.dispose(); }
  }
}
