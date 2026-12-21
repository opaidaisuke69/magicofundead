import * as THREE from 'three';
import { SKILLS, ELEMENTS, levelInfo } from '../data';
import { addXp, skillRank, skillUnlocked, xpNeed, book, loadout, starMult } from '../profile';
import { heroBonus, addHeroXp, heroXpNeed } from '../hero';
import { Abilities, elementBody } from './abilities';
import {
  G, Particles, Fx, makeGlow, sharedBasic, sharedStd, disposeObj,
  ringFx, discFx, flashFx, pillarFx, boltFx, spikeFx,
} from './fx';
import { ArenaWorld } from './world/ArenaWorld';
import { Dungeon, taskText } from './world/Dungeon';
import { castSkill, aimShape, CHAIN_PICK } from './spells';
import { spawnEnemy, updateEnemies, pickEnemyType, lerpAngle, startDeath, updateCorpses, disposeAllCorpses, act } from './enemies';
import { createCharacter, disposeCharacter } from './characters';
import { ComboSystem } from '../animation/ComboSystem';
import { hitTier, Knockback } from '../animation/HitReaction';
import { PostFX } from '../vfx/PostFX';
import { SkillVFX } from '../vfx/SkillVFX';
import { CombatFX } from '../vfx/CombatFX';
import { AimIndicator } from '../vfx/AimIndicator';
import { MOBILE, GRAPHICS, preset, autoStepDown } from '../vfx/Quality';
import { FrameGovernor } from '../vfx/FrameGovernor';
import { Union, UNION_KEY, GAUGE_PER_KILL, GAUGE_PER_BOSS } from './union';
import { CUSTOM_CASTS } from './fire/fireKit';
import { WATER_CASTS } from './water/waterKit';
import { BurningBody } from '../vfx/BurningBody';
import { installGsap, tickVfx, killAllTweens } from '../vfx/VfxClock';
import { tickShaders } from '../shaders/common';
import { energyOrbMaterial, energyDiscMaterial } from '../shaders/EnergyMaterials';
import { spawnBoss } from './bosses';
import { sfx } from './sfx';

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const CAM_OFFSET = new THREE.Vector3(0, 22, 14.5);
const DASH_CD = 0.5;
const DASH_MANA = 5;
const TOUCH_AIM_DIST = 7; // touch aim: aim point this far ahead of the mage
const CAST_BUFFER = 0.35; // s a tapped skill waits for a cast lock / cooldown to end

// One renderer reused across levels (avoids leaking WebGL contexts).
let sharedRenderer = null;
function getRenderer() {
  if (!sharedRenderer) {
    // no canvas MSAA: everything renders through the post-processing composer, which does its
    // own (preset-controlled) multisampling. The pixel ratio is set by the FrameGovernor.
    sharedRenderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    sharedRenderer.setPixelRatio(Math.min(window.devicePixelRatio, preset().maxDpr));
    sharedRenderer.shadowMap.enabled = true;
    sharedRenderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoft was removed in r187
    sharedRenderer.outputColorSpace = THREE.SRGBColorSpace;
    sharedRenderer.toneMapping = THREE.ACESFilmicToneMapping;
    sharedRenderer.toneMappingExposure = 1.15;
  }
  return sharedRenderer;
}


// Upper-body cast animation per spell type, and how long after the key press the spell releases.
const CAST_ANIM = {
  projectile: 'castShoot', barrage: 'castShoot', chain: 'castShoot',
  nova: 'castRaise', shield: 'castRaise', heal: 'castRaise', storm: 'castRaise', judgment: 'castRaise',
  meteor: 'castLong', strike: 'castLong', zone: 'castLong', spikes: 'castLong',
  beam: 'castShoot', wave: 'castShoot', orbit: 'castRaise', vortex: 'castLong', rain: 'castRaise',
  turret: 'castRaise', timestop: 'castRaise', ultimate: 'castLong',
};
const DIRECTIONAL = new Set(['projectile', 'barrage', 'chain', 'beam', 'wave']);
const CAST_FIRE = { castShoot: 0.1, castRaise: 0.18, castLong: 0.2 };
// Primary-skill combo: quick, quick, heavy finisher.
const COMBO_FIRE = [0.08, 0.08, 0.2];
const COMBO_CD = [0.85, 0.85, 1.6];
const FINISHER = { dmgMul: 1.8, sizeMul: 1.55, finisher: true };
const DODGE_TIME = 0.3;

export class Engine {
  constructor(container, { profile, mode, level, cb }) {
    this.container = container;
    this.profile = profile;
    this.mode = mode;
    this.level = level;
    this.cb = cb;
    this.info = levelInfo(mode, level);
    this.theme = this.info.theme;

    this.renderer = getRenderer();
    this.canvas = this.renderer.domElement;
    this.canvas.className = 'game-canvas';
    container.appendChild(this.canvas);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(this.theme.fog);
    this.scene.fog = new THREE.FogExp2(this.theme.fog, 0.016);
    this.camera = new THREE.PerspectiveCamera(46, 1, 0.5, 220);

    this.particles = new Particles(this.scene, 6000);
    this.fx = new Fx(this.scene);
    installGsap();
    this.post = new PostFX(this.renderer, this.scene, this.camera);
    this.vfx = new SkillVFX(this.scene);
    this.combatFx = new CombatFX(this.scene, this.vfx);
    this.aimFx = new AimIndicator(this.scene);
    this.abilities = new Abilities(this);
    this.union = new Union(this);
    this.timeStopT = 0;
    this.camZoom = 1;
    this.camZoomTarget = 1;
    this.slowHold = 0;
    this.slowScale = 1;
    this.createOverlay();
    // campaign: a generated dungeon with a portal task; Endless: the round arena
    this.world = this.info.dungeon ? new Dungeon(this, this.info) : new ArenaWorld(this, this.theme);
    this.arena = this.world;
    if (this.world.isDungeon) this.scene.fog.density = 0.014;
    this.setupLights();

    this.enemies = [];
    this.corpses = [];
    this.projectiles = [];
    this.eprojectiles = [];
    this.hazards = [];
    this.strikes = [];
    this.zones = [];
    this.pickups = [];
    this.texts = [];

    this.time = 0;
    this.killed = 0;
    this.spawned = 0;
    this.spawnTimer = 1.0;
    this.boss = null;
    this.bossSpawned = false;
    this.state = 'intro';
    this.stateT = 0;
    this.paused = false;
    this.shake = 0;
    this.hurtFlash = 0;
    this.hudT = 0;
    this.timeScale = 1;
    this.hitstopT = 0;
    this.lastHitstop = -9;
    this.lastNoMana = -9;
    this.reported = false;
    this.stats = { kills: 0, gold: 0, xp: 0, bossKills: 0, time: 0, levelsGained: 0 };

    this.aimPoint = new THREE.Vector3(0, 0, -6);
    this.aimDir = new THREE.Vector3(0, 0, -1);
    this.mouse = new THREE.Vector2(0, -0.3);
    this.mouseDown = false;
    this.touchAttack = false; // on-screen attack button held
    this.stick = { x: 0, y: 0 }; // on-screen joystick (screen space, -1..1)
    this.autoAim = MOBILE; // touch play: spells go where the mage faces
    this.aimTarget = null;
    this.touchFacing = new THREE.Vector3(0, 0, -1); // touch aim direction (joystick)
    this.touchAim = null; // { slot, x, z, mag, moved, cancel, dist } while a skill button is dragged
    this.aimHold = null; // { dist, t }: an aimed skill keeps its landing distance through its cast
    this.queuedCast = null; // { slot, t }: a tap that landed during a cast lock is retried briefly
    this.keys = new Set();
    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    this.createPlayer();
    this.bindInput();
    // render resolution + frame pacing (adaptive on phones: holds 60-120 fps)
    this.gov = new FrameGovernor({
      adaptive: MOBILE,
      onDpr: (d) => {
        if (Math.abs(this.renderer.getPixelRatio() - d) < 0.001) return;
        this.renderer.setPixelRatio(d);
        if (this.w) this.resize();
      },
      // auto graphics: even 60 fps at the lowest resolution fails -> one preset lighter
      onStruggle: () => {
        if (!autoStepDown()) return;
        this.applyGraphics(false);
        this.cb.onGraphics?.();
      },
    });
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(container);

    this.camTarget = new THREE.Vector3();
    this.camera.position.copy(CAM_OFFSET);
    this.camera.lookAt(0, 0, 0);

    if (import.meta.env.DEV) window.__engine = this;
    this.last = performance.now();
    this.loop = this.loop.bind(this);
    this.raf = requestAnimationFrame(this.loop);

    const info = this.info;
    const sub = info.dungeon ? taskText(info) : info.boss ? '⚠ A great evil awakens' : info.mini ? '⚠ A champion of the dead approaches' : `Banish ${info.toKill} undead`;
    this.cb.onBanner?.({ title: `${this.mode === 'endless' ? 'Wave' : 'Level'} ${level}`, sub: `${this.theme.name} — ${sub}`, kind: info.bossLevel ? (info.boss ? 'boss' : 'mini') : 'level' });
  }

  // ════════════════════ SETUP ════════════════════
  setupLights() {
    const t = this.theme;
    this.scene.add(new THREE.HemisphereLight(t.sky, t.gnd, 1.1));
    this.scene.add(new THREE.AmbientLight(0x404060, 0.6));
    const moon = new THREE.DirectionalLight(t.moon, 2.0);
    moon.castShadow = preset().shadow > 0;
    moon.shadow.mapSize.setScalar(preset().shadow || 1024);
    const sc = moon.shadow.camera;
    sc.left = -28; sc.right = 28; sc.top = 28; sc.bottom = -28; sc.near = 1; sc.far = 90;
    moon.shadow.bias = -0.0006;
    moon.shadow.normalBias = 0.02;
    this.scene.add(moon, moon.target);
    this.moon = moon;

    this.playerLight = new THREE.PointLight(0xff8a4a, 30, 16, 1.6);
    this.scene.add(this.playerLight);

    // the Fast preset skips brazier point lights (each costs on every lit pixel)
    this.brazierLights = (preset().sceneLights ? this.arena.braziers : []).map((p) => {
      const l = new THREE.PointLight(t.fire, 45, 22, 1.6);
      l.position.copy(p).add(new THREE.Vector3(0, 0.8, 0));
      this.scene.add(l);
      return l;
    });
  }

  createPlayer() {
    const ch = createCharacter('player', { hero: this.profile.hero });
    this.scene.add(ch.group);
    ch.animator.play('locomotion', { fade: 0 });
    const p = {
      ch,
      combo: new ComboSystem({ steps: ['combo1', 'combo2', 'combo3'], buffer: 0.18, reset: 0.6 }),
      kb: new Knockback(),
      blend: { Idle: 1, Running_A: 0, Walking_Backwards: 0, Running_Strafe_Left: 0, Running_Strafe_Right: 0 },
      moveAmt: 0, lf: 0, ls: 0, staggerT: 0, castPulse: 0,
      pos: new THREE.Vector3(0, 0, 0),
      ...this.playerStats(),
      radius: 0.55,
      iframes: 0, hurtT: 0, dashCd: 0, dashTime: 0, dashDir: new THREE.Vector3(0, 0, -1),
      shield: null, storm: null, potionCd: 0, facing: Math.PI, slowT: 0,
      lift: 0, lockT: 0, castLockT: 0, aegis: null,
      cds: {}, moving: false, orbColor: ELEMENTS[this.profile.active].color,
    };
    ch.extras.book?.setElement(p.orbColor);
    // burning-body skin swap (Throne of Cinders, Fire Union); the held book is left alone
    p.burning = new BurningBody(ch, { exclude: ch.extras.book?.root });
    p.hp = p.maxHp;
    p.mana = p.maxMana;
    this.player = p;

    // aim reticle
    const ret = new THREE.Group();
    const rm = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false });
    const r1 = new THREE.Mesh(G('ring', 0.55, 0.68, 32), rm);
    r1.rotation.x = -Math.PI / 2;
    const r2 = new THREE.Mesh(G('ring', 0.05, 0.14, 12), rm);
    r2.rotation.x = -Math.PI / 2;
    ret.add(r1, r2);
    ret.position.y = 0.06;
    this.reticle = ret;
    this.reticleMat = rm;
    this.scene.add(ret);

    // shield bubble
    // fresnel energy shell: bright rim, nearly clear centre, scrolling noise
    const sm = energyOrbMaterial({ color: 0xffffff, core: 0x404040, intensity: 2.4, coreIntensity: 0.25, power: 2.6, scroll: 0.25, opacity: 0.6, shared: false });
    this.shieldMesh = new THREE.Mesh(G('sphere', 1.5, 32, 20), sm);
    this.shieldMesh.visible = false;
    this.scene.add(this.shieldMesh);
  }

  createOverlay() {
    this.overlay = document.createElement('div');
    this.overlay.className = 'engine-overlay';
    this.textLayer = document.createElement('div');
    this.textLayer.className = 'dmg-layer';
    this.vignette = document.createElement('div');
    this.vignette.className = 'hurt-vignette';
    this.ultVeil = document.createElement('div');
    this.ultVeil.className = 'ult-veil';
    // FPS badge: plain DOM updated by the render loop (no React), shown when enabled in pause
    this.fpsEl = document.createElement('div');
    this.fpsEl.className = 'fps-meter';
    this.fpsEl.style.display = 'none';
    this.fpsT = 0;
    this.overlay.append(this.ultVeil, this.vignette, this.textLayer, this.fpsEl);
    this.container.appendChild(this.overlay);
  }

  bindInput() {
    this.onKeyDown = (e) => {
      const k = e.key.toLowerCase();
      if (k === ' ' || k.startsWith('arrow')) e.preventDefault();
      if (k === 'escape' || k === 'p' || k === 'tab') {
        e.preventDefault();
        if (!e.repeat && this.state !== 'dead' && this.state !== 'cleared') this.cb.onPauseToggle?.();
        return;
      }
      if (this.paused) return;
      this.keys.add(k);
      if (e.repeat) return;
      if (k.length === 1 && k >= '1' && k <= '8') this.quickCast(+k);
      if (k === ' ' || k === 'shift') this.dash();
      if (k === 'q') this.usePotion('hp');
      if (k === 'e') this.usePotion('mp');
      if (k === UNION_KEY) this.union.start();
    };
    this.onKeyUp = (e) => {
      const k = e.key.toLowerCase();
      this.keys.delete(k);
    };
    this.onMouseMove = (e) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      this.autoAim = false;
      const r = this.canvas.getBoundingClientRect();
      this.mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };
    this.onMouseDown = (e) => {
      if (this.paused) return;
      if (e.button === 0) this.mouseDown = true;
      if (e.button === 2) this.quickCast(1);
    };
    this.onMouseUp = (e) => {
      if (e.button === 0) this.mouseDown = false;
    };
    this.onContext = (e) => e.preventDefault();
    this.onBlur = () => { this.keys.clear(); this.mouseDown = false; this.touchAttack = false; this.stick.x = this.stick.y = 0; };
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('pointermove', this.onMouseMove);
    this.canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    this.canvas.addEventListener('contextmenu', this.onContext);
    window.addEventListener('blur', this.onBlur);
  }

  // ── on-screen (touch) controls ──
  /** Joystick in screen space: x right, y down, magnitude 0..1. */
  setStick(x, y) { this.autoAim = true; this.stick.x = x; this.stick.y = y; }
  setAttack(v) { if (v) this.autoAim = true; this.touchAttack = !!v; }

  // ── touch skill aiming: press a skill button, drag to aim, release to cast ──
  beginTouchAim(slot) {
    this.autoAim = true;
    if (this.paused || this.state === 'dead' || !this.slotSkill(slot)) { this.touchAim = null; return; }
    this.touchAim = { slot, x: this.touchFacing.x, z: this.touchFacing.z, mag: 0.6, moved: false, cancel: false, dist: TOUCH_AIM_DIST };
  }
  /** Drag vector in screen space (x right, y down), magnitude 0..1; `cancel` while over the cancel zone. */
  setTouchAim(x, y, mag, cancel) {
    const a = this.touchAim;
    if (!a) return;
    const l = Math.hypot(x, y);
    if (l > 0.001) { a.x = x / l; a.z = y / l; }
    a.mag = mag; a.moved = true; a.cancel = !!cancel;
  }
  /** Release: casts at the aimed spot (or where the mage faces after a plain tap). */
  endTouchAim(cast = true) {
    const a = this.touchAim;
    this.touchAim = null;
    if (!a) return;
    if (a.moved && !a.cancel) {
      this.touchFacing.set(a.x, 0, a.z);
      this.aimHold = { dist: a.dist, t: 0.9 };
    }
    if (cast && !a.cancel) this.quickCast(a.slot);
  }

  resize() {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.w = w; this.h = h;
    this.post.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const fov = (this.camera.fov * Math.PI) / 180;
    this.particles.uniforms.uScale.value = (h * this.renderer.getPixelRatio()) / (2 * Math.tan(fov / 2));
  }

  updateFpsBadge(now) {
    this.fpsT = now;
    const el = this.fpsEl;
    if (!GRAPHICS.showFps) { if (el.style.display !== 'none') el.style.display = 'none'; return; }
    el.style.display = '';
    const g = this.gov, f = Math.round(g.fps);
    el.className = `fps-meter ${f >= g.target * 0.9 ? 'good' : f >= 40 ? 'ok' : 'bad'}`;
    el.textContent = `${f} FPS · ${preset().label} · ${g.dpr.toFixed(2)}x`;
  }

  /** Applies a changed graphics preset live (MSAA, bloom, shadows, resolution range). */
  applyGraphics(retryHighRate = true) {
    const pr = preset();
    const maxSamples = this.renderer.capabilities.maxSamples || 0;
    this.post.composer.multisampling = Math.min(pr.msaa, maxSamples);
    const wantBloom = pr.bloom !== false;
    if (wantBloom !== !!this.post.bloom) this.post.setBloom(pr.bloomResolution, wantBloom);
    else if (this.post.bloom?.resolution) this.post.bloom.resolution.scale = pr.bloomResolution;
    // shadows: Low-end turns the moon's shadow off entirely (big win on weak GPUs)
    this.moon.castShadow = pr.shadow > 0;
    if (pr.shadow > 0 && this.moon.shadow.mapSize.x !== pr.shadow) {
      this.moon.shadow.mapSize.setScalar(pr.shadow);
      this.moon.shadow.map?.dispose();
      this.moon.shadow.map = null;
    }
    if (retryHighRate) this.gov.retryHighRate();
    this.gov.reset();
    this.resize();
  }

  setPaused(v) {
    this.paused = v;
    this.keys.clear();
    this.mouseDown = false;
    this.touchAttack = false;
    this.stick.x = this.stick.y = 0;
    this.queuedCast = null;
    this.touchAim = null;
    this.last = performance.now();
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('pointermove', this.onMouseMove);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('contextmenu', this.onContext);
    window.removeEventListener('blur', this.onBlur);
    this.ro.disconnect();
    this.player.burning?.dispose();
    disposeCharacter(this.player.ch);
    for (const e of this.enemies) disposeCharacter(e.ch);
    disposeAllCorpses(this);
    for (const pr of this.projectiles) this.vfx.boltEnd(pr.bolt);
    this.abilities.dispose();
    this.union.dispose();
    this.aimFx.dispose();
    this.canvasFilter('');
    this.combatFx.dispose();
    this.vfx.dispose();
    this.post.dispose();
    killAllTweens();
    this.scene.traverse((o) => {
      if (o === this.particles.points) return;
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) if (!m.userData.shared) m.dispose();
      }
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
    });
    this.particles.dispose();
    this.arena.dispose();
    this.renderer.renderLists.dispose();
    if (this.canvas.parentNode === this.container) this.container.removeChild(this.canvas);
    this.overlay.remove();
  }

  // ════════════════════ HELPERS ════════════════════
  sfx(name, opt) { sfx.play(name, opt); }

  /** Brief global freeze on heavy impacts (real-time seconds, rate limited). */
  hitstop(sec) {
    if (this.time - this.lastHitstop < 0.3) return;
    this.lastHitstop = this.time;
    this.hitstopT = Math.max(this.hitstopT, sec);
  }

  /** Cinematic: hold the world at `scale` speed for `sec` real seconds and pull the camera back. */
  cinematic(sec, scale, zoom = 1) {
    this.slowHold = Math.max(this.slowHold, sec);
    this.slowScale = scale;
    this.timeScale = Math.min(this.timeScale, scale);
    this.camZoomTarget = zoom;
  }

  /** Coloured edge veil over the screen during ultimates (css colour or null). */
  veil(css, opacity) {
    if (css) this.ultVeil.style.background = `radial-gradient(ellipse at 50% 55%, transparent 35%, ${css}40 70%, #000000c0 100%)`;
    this.ultVeil.style.opacity = String(opacity);
  }

  canvasFilter(f) { this.canvas.style.filter = f; }

  elementColor(el) { return ELEMENTS[el]?.color ?? 0xffffff; }

  /** The equipped grimoire changed (pause menu): recolour the book and reapply its star bonus. */
  /** Shop upgrades + character stats (STR / INT / DEX) + grimoire stars. */
  playerStats() {
    const u = (k) => this.profile.upgrades[k] || 0;
    const hb = heroBonus(this.profile.hero);
    const st = {
      maxHp: Math.round(100 + 20 * u('vitality') + hb.hp),
      maxMana: Math.round(100 + 15 * u('mana') + hb.mana),
      regen: 10 + 1.5 * u('meditation') + hb.regen,
      dmgMult: (1 + 0.08 * u('focus') + hb.spell) * starMult(book(this.profile)),
      cdMult: (1 - 0.04 * u('haste')) * (1 - hb.cdr),
      speed: 7.5 * (1 + 0.05 * u('swift')) * (1 + hb.speed),
      armor: (1 - 0.04 * u('armor')) * (1 - hb.guard),
      crit: 0.1 + hb.crit,
      goldMult: 1 + 0.1 * u('greed'),
      magnet: 3.5 * (1 + 0.25 * u('magnet')),
    };
    this.union?.modStats(st); // Grimoire Union buff
    this.avatar?.modStats(st); // Throne of Cinders
    this.flood?.modStats(st); // Primordial Deluge: flooded terrain
    return st;
  }

  /** Re-applies stats after a grimoire swap or stat points spent mid-level (keeps hp / mana ratios). */
  refreshGrimoire() {
    const p = this.player;
    const hpK = p.hp / p.maxHp, mpK = p.mana / p.maxMana;
    Object.assign(p, this.playerStats());
    if (p.hp > 0) p.hp = Math.max(1, hpK * p.maxHp);
    p.mana = mpK * p.maxMana;
    p.orbColor = this.elementColor(this.profile.active);
    p.ch.extras.book?.setElement(p.orbColor);
  }

  /** Where spells leave the player: the grimoire's orb, kept at a sane height. */
  castOrigin(dir) {
    const p = this.player;
    const orb = p.ch.extras.orb;
    if (!orb) return new THREE.Vector3(p.pos.x + dir.x * 0.9, 1.5, p.pos.z + dir.z * 0.9);
    const o = orb.getWorldPosition(new THREE.Vector3());
    // never spawn behind the caster: project onto the aim line, at least 0.6 forward
    const fwd = (o.x - p.pos.x) * dir.x + (o.z - p.pos.z) * dir.z;
    if (fwd < 0.6) { o.x += dir.x * (0.6 - fwd); o.z += dir.z * (0.6 - fwd); }
    o.y = Math.min(2.2, Math.max(1.1, o.y));
    return o;
  }
  toast(text, kind = 'info') { this.cb.onToast?.(text, kind); }
  ring(pos, color, r0, r1, life = 0.45) { ringFx(this.fx, pos, color, r0, r1, life); }

  insideArena(pos, margin = 0) { return this.world.inside(pos, margin); }

  clampedAim(range) {
    const p = this.player.pos;
    const v = new THREE.Vector3(this.aimPoint.x - p.x, 0, this.aimPoint.z - p.z);
    if (v.length() > range) v.setLength(range);
    v.add(p);
    v.y = 0;
    return this.world.clampAim(v, p);
  }

  floatText(pos, text, color = '#fff', size = 16) {
    let el;
    if (this.texts.length > 70) {
      el = this.texts.shift().el;
    } else {
      el = document.createElement('div');
      el.className = 'dmg';
      this.textLayer.appendChild(el);
    }
    el.textContent = text;
    el.style.color = color;
    el.style.fontSize = size + 'px';
    el.style.opacity = '1';
    this.texts.push({ el, pos: new THREE.Vector3(pos.x + (Math.random() - 0.5) * 0.8, pos.y, pos.z + (Math.random() - 0.5) * 0.4), t: 0, life: 0.9, vy: 2.6 });
  }

  // ════════════════════ MAIN LOOP ════════════════════
  loop(now) {
    this.raf = requestAnimationFrame(this.loop);
    if (!this.gov.frame(now)) return; // frame cap (steady 60 on a 120 Hz screen after a fallback)
    if (now - this.fpsT > 500) this.updateFpsBadge(now);
    // rAF timestamps can precede a performance.now() taken in an event handler (resume): clamp at 0
    const raw = Math.max(0, Math.min((now - this.last) / 1000, 0.05));
    this.last = now;
    if (!this.paused) {
      this.timeScale += (1 - this.timeScale) * Math.min(1, raw * 1.5);
      if (this.slowHold > 0) { this.slowHold -= raw; this.timeScale = Math.min(this.timeScale, this.slowScale); }
      let ts = this.timeScale;
      if (this.hitstopT > 0) { this.hitstopT -= raw; ts *= 0.03; } // global hitstop: world nearly frozen
      this.update(raw * ts, raw);
    }
    this.post.render(raw);
  }

  update(dt, rawDt) {
    this.time += dt;
    this.stateT += dt;
    if (this.state === 'playing') this.stats.time += dt;
    if (this.state === 'intro' && this.stateT > 1.2) { this.state = 'playing'; this.stateT = 0; }

    this.updateAim();
    this.updatePlayer(dt);
    this.updateAimIndicator(rawDt);
    this.updateSpawning(dt);
    updateEnemies(this, dt);
    updateCorpses(this, dt);
    this.updateProjectiles(dt);
    if (this.timeStopT <= 0) {
      this.updateEProjectiles(dt);
      this.updateHazards(dt);
    }
    this.updateStrikes(dt);
    this.updateZones(dt);
    this.abilities.update(dt, rawDt);
    this.union.update(dt);
    if (this.timeStopT > 0) this.timeStopT -= dt;
    this.updatePickups(dt);
    this.updateAmbient(dt);
    this.particles.update(dt);
    this.fx.update(dt);
    tickShaders(dt);
    tickVfx(dt);
    this.vfx.update(dt);
    this.combatFx.update(dt);
    this.updateCamera(rawDt);
    this.updateTexts(rawDt);
    this.checkLevelState();

    this.hudT -= rawDt;
    if (this.hudT <= 0) { this.hudT = 0.08; this.pushHud(); }
  }

  updateAim() {
    const p = this.player.pos;
    if (this.autoAim) this.updateAutoAim();
    else {
      this.aimTarget = null;
      this.raycaster.setFromCamera(this.mouse, this.camera);
      if (this.raycaster.ray.intersectPlane(this.groundPlane, _v1)) this.aimPoint.copy(_v1);
    }
    this.aimDir.set(this.aimPoint.x - p.x, 0, this.aimPoint.z - p.z);
    if (this.aimDir.lengthSq() < 0.01) this.aimDir.set(0, 0, -1);
    this.aimDir.normalize();
    this.reticle.position.set(this.aimPoint.x, 0.06, this.aimPoint.z);
    this.reticle.rotation.y += 0.02;
  }

  /**
   * Touch aim: spells fly where the mage faces. Facing follows the joystick and stays put
   * when the stick is released (no auto-targeting).
   */
  updateAutoAim() {
    const p = this.player.pos;
    const st = this.stick;
    this.aimTarget = null;
    const a = this.touchAim;
    if (a && a.moved) {
      // dragging a skill button: aim where the drag points; area skills land at drag distance
      const s = this.slotSkill(a.slot);
      const sh = s && aimShape(s);
      a.dist = sh?.area ? Math.max(1.5, a.mag * sh.area[0]) : TOUCH_AIM_DIST;
      this.aimPoint.set(p.x + a.x * a.dist, 0, p.z + a.z * a.dist);
      return;
    }
    if (st.x || st.y) this.touchFacing.set(st.x, 0, st.y).normalize();
    const dist = this.aimHold && this.aimHold.t > 0 ? this.aimHold.dist : TOUCH_AIM_DIST;
    this.aimPoint.set(p.x + this.touchFacing.x * dist, 0, p.z + this.touchFacing.z * dist);
  }

  // ════════════════════ PLAYER ════════════════════
  updatePlayer(dt) {
    const p = this.player;
    const ch = p.ch;
    const an = ch.animator;
    const k = this.keys;
    if (this.state === 'dead') {
      an.update(dt);
      ch.flash.update(dt);
      ch.rig.update(dt, 0, 0);
      this.playerLight.intensity *= 0.97;
      return;
    }

    let mx = (k.has('d') || k.has('arrowright') ? 1 : 0) - (k.has('a') || k.has('arrowleft') ? 1 : 0);
    let mz = (k.has('s') || k.has('arrowdown') ? 1 : 0) - (k.has('w') || k.has('arrowup') ? 1 : 0);
    if (!mx && !mz && (this.stick.x || this.stick.y)) { mx = this.stick.x; mz = this.stick.y; }
    const len = Math.hypot(mx, mz);
    if (len > 0) { mx /= len; mz /= len; }
    p.moving = len > 0;
    p.slowT -= dt;
    p.staggerT -= dt;
    const spd = p.speed * (p.slowT > 0 ? 0.55 : 1) * (p.staggerT > 0 ? 0.3 : 1);

    p.lockT -= dt; p.castLockT -= dt;
    if (p.lockT > 0) {
      // rooted (transformation, leaps): scripted motion only
    } else if (p.dashTime > 0) {
      p.dashTime -= dt;
      p.pos.x += p.dashDir.x * 28 * dt;
      p.pos.z += p.dashDir.z * 28 * dt;
      this.particles.burst(_v1.set(p.pos.x, 1.2, p.pos.z), p.orbColor, 4, { speed: 1.5, size: 0.6, life: 0.4, spread: 0.6 });
    } else if (len > 0) {
      p.pos.x += mx * spd * dt;
      p.pos.z += mz * spd * dt;
    }
    p.kb.update(dt, p.pos);
    this.world.clamp(p.pos, p.radius);
    if (len > 0) (p.lastMove ||= new THREE.Vector3()).set(mx, 0, mz);

    p.dashCd -= dt; p.iframes -= dt; p.hurtT -= dt; p.potionCd -= dt;
    p.castPulse = Math.max(0, p.castPulse - dt * 4);
    p.mana = Math.min(p.maxMana, p.mana + p.regen * dt);
    for (const id in p.cds) p.cds[id] -= dt;

    if ((this.state === 'playing' || this.state === 'intro') && p.staggerT <= 0 && p.lockT <= 0 && p.castLockT <= 0) {
      if (this.mouseDown || this.touchAttack) p.combo.press(this.time);
      this.pollCombo();
      const q = this.queuedCast;
      if (q) {
        if (this.time - q.t > CAST_BUFFER) this.queuedCast = null;
        else if (this.tryCast(q.slot, true)) this.queuedCast = null;
      }
    }

    if (p.shield) {
      p.shield.time -= dt;
      this.shieldMesh.visible = true;
      this.shieldMesh.position.set(p.pos.x, 1.3, p.pos.z);
      this.shieldMesh.rotation.y += dt * 1.5;
      this.shieldMesh.material.userData.uOpacity.value = 0.6 + Math.sin(this.time * 8) * 0.1 + (p.shield.time < 1.5 ? Math.sin(this.time * 30) * 0.25 : 0);
      if (p.shield.time <= 0) { p.shield = null; this.shieldMesh.visible = false; }
    }
    if (p.storm) this.updateStorm(dt);

    // ── character: facing, directional locomotion blend, lean ──
    ch.group.position.set(p.pos.x, p.lift + (p.hover || 0), p.pos.z);
    const target = Math.atan2(this.aimDir.x, this.aimDir.z);
    p.facing = lerpAngle(p.facing, target, Math.min(1, dt * 18));
    ch.group.rotation.y = p.facing;
    const sf = Math.sin(p.facing), cf = Math.cos(p.facing);
    const movingNow = p.moving && p.dashTime <= 0;
    // movement direction in the character's frame: lf = forward, ls = right
    const lf = movingNow ? mx * sf + mz * cf : 0;
    const ls = movingNow ? -mx * cf + mz * sf : 0;
    const kk = Math.min(1, dt * 12);
    p.lf += (lf - p.lf) * kk;
    p.ls += (ls - p.ls) * kk;
    p.moveAmt += ((movingNow ? 1 : 0) - p.moveAmt) * kk;
    if (an.state === 'victory' && p.moving) an.play('locomotion');
    if (an.state === 'locomotion') {
      const sum = Math.abs(p.lf) + Math.abs(p.ls) || 1;
      const w = p.blend, mv = p.moveAmt;
      w.Idle = 1 - mv;
      w.Running_A = (mv * Math.max(0, p.lf)) / sum;
      w.Walking_Backwards = (mv * Math.max(0, -p.lf)) / sum;
      w.Running_Strafe_Right = (mv * Math.max(0, p.ls)) / sum;
      w.Running_Strafe_Left = (mv * Math.max(0, -p.ls)) / sum;
      an.setBlend(w);
      an.setSpeed(1 + mv * (spd / ch.extras.moveRef - 1));
    }
    an.update(dt);
    ch.rig.update(dt, p.lf * p.moveAmt * (spd / 7.5), p.ls * p.moveAmt * 0.8);
    ch.flash.update(dt);
    p.burning.update(dt, this.camera);

    ch.extras.book?.update(dt);

    this.playerLight.position.set(p.pos.x, 3, p.pos.z);
    this.playerLight.color.setHex(p.orbColor);
    this.moon.position.set(p.pos.x + 14, 28, p.pos.z + 10);
    this.moon.target.position.set(p.pos.x, 0, p.pos.z);
  }

  onCast(s, mods) {
    const p = this.player;
    const c = ELEMENTS[s.element].color;
    p.castPulse = 1;
    p.orbColor = c;
    const ex = p.ch.extras;
    ex.book?.cast(mods?.finisher ? 2 : s.basic ? 0.7 : 1.4);
    this.reticleMat.color.setHex(c);
    this.sfx(ELEMENTS[s.element].sfx);
    // execution phase starts: release flash at the staff socket
    if (ex.orb) this.vfx.muzzle(s.element, ex.orb.getWorldPosition(_v2), mods?.finisher ? 1.8 : 1);
    if (DIRECTIONAL.has(s.type)) {
      const o = this.castOrigin(this.aimDir).addScaledVector(this.aimDir, 0.35);
      if (mods?.finisher) {
        this.vfx.castCircle(s.element, o, this.aimDir, 3.4, 0.6, 1);
        this.vfx.castCircle(s.element, o.addScaledVector(this.aimDir, 0.5), this.aimDir, 2, 0.5, -1.6);
      } else {
        this.vfx.castCircle(s.element, o, this.aimDir, s.basic ? 1.6 + (mods?.step === 1 ? 0.4 : 0) : 2.2, s.basic ? 0.32 : 0.45, mods?.step === 1 ? -1 : 1);
      }
    }
  }

  /** Cooldown + mana gate (shows the "not enough mana" hint, rate limited). */
  canCast(id, s) {
    const p = this.player;
    if ((p.cds[id] || 0) > 0) return false;
    if (p.mana < this.manaCost(s)) {
      if (this.time - this.lastNoMana > 1.2) {
        this.lastNoMana = this.time;
        this.floatText(_v1.set(p.pos.x, 2.8, p.pos.z), 'Not enough mana', '#7fb0ff', 14);
      }
      return false;
    }
    return true;
  }

  /** Mana a cast costs right now (Throne of Cinders: fire spells are free). */
  manaCost(s) { return this.avatar?.freeMana && s.element === 'fire' ? 0 : s.mana; }

  /** Skills whose behaviour lives in code (game/fire/fireKit.js, game/water/waterKit.js). */
  customCast(s, dmg, base, rank, mods) {
    const f = CUSTOM_CASTS[s.id] || WATER_CASTS[s.id];
    if (f) f(this, dmg, base, { rank, s, mods });
  }

  slotSkill(slot) {
    const u = this.union?.skill(slot);
    if (u) return u;
    const id = loadout(this.profile)[slot];
    if (!id) return null;
    const s = SKILLS[id];
    if (!s || s.element !== this.profile.active || !skillUnlocked(this.profile, id)) return null;
    return s;
  }

  /** Primary skill (LMB) runs through the combo chain: buffered input, 3rd hit is a finisher. */
  pollCombo() {
    const s = this.slotSkill(0);
    if (!s) return;
    const step = this.player.combo.poll(this.time, () => this.canCast(s.id, s));
    if (step >= 0) this.beginCast(s, step);
  }

  /** Casts slot's skill now; returns true when it went off. `quiet` skips the no-mana hint. */
  tryCast(slot, quiet = false) {
    const s = this.slotSkill(slot);
    const p = this.player;
    if (!s || p.lockT > 0 || p.castLockT > 0 || p.staggerT > 0) return false;
    if (s.ult && this.abilities.ulting) return false;
    if (quiet ? (p.cds[s.id] || 0) > 0 || p.mana < this.manaCost(s) : !this.canCast(s.id, s)) return false;
    this.beginCast(s, -1);
    return true;
  }

  // ── tap to cast: a key / button press fires the skill at once at the current aim ──
  quickCast(slot) {
    if (this.paused || (this.state !== 'playing' && this.state !== 'intro') || !this.slotSkill(slot)) return;
    if (!this.tryCast(slot)) {
      // pressed mid-cast: keep the tap for a moment so fast tapping never drops a spell
      const p = this.player;
      const s = this.slotSkill(slot);
      if (p.castLockT > 0 || p.lockT > 0 || p.staggerT > 0 || (p.cds[s.id] || 0) < CAST_BUFFER) this.queuedCast = { slot, t: this.time };
    }
  }

  updateAimIndicator(dt) {
    if (this.aimHold && (this.aimHold.t -= dt) <= 0) this.aimHold = null;
    const a = this.touchAim;
    const s = a && a.moved && this.state !== 'dead' && this.slotSkill(a.slot);
    if (s) {
      // touch drag-aim: show the skill's footprint (red-ish "not ready" while over cancel)
      const p = this.player;
      const ready = !a.cancel && (p.cds[s.id] || 0) <= 0 && p.mana >= this.manaCost(s) && !(s.ult && this.abilities.ulting);
      const sh = aimShape(s);
      const target = sh.area ? this.clampedAim(sh.area[0]) : this.aimPoint;
      this.aimFx.draw(sh, this.elementColor(s.element), ready, p.pos, this.aimDir, target, dt);
      this.reticle.visible = !sh.area && !sh.chain;
      return;
    }
    this.aimFx.hide();
    // mouse: the reticle follows the cursor; touch: it sits ahead of the mage, where spells go
    this.reticle.visible = this.state !== 'dead';
  }

  /**
   * Pays the cost now, plays the upper-body cast animation, and releases the spell on the
   * animation's 'release' frame (time-scaled so it lands `fireIn` seconds after the press).
   */
  beginCast(s, step) {
    const p = this.player;
    const id = s.id;
    const cost = this.manaCost(s);
    p.mana -= cost;
    const rank = skillRank(this.profile, id);
    let cd = s.cd * p.cdMult * (1 - 0.06 * (rank - 1));
    if (step >= 0) cd *= COMBO_CD[step];
    p.cds[id] = cd;
    if (s.ult) {
      if (this.abilities.ulting) { p.mana += cost; p.cds[id] = 0; return; }
      p.ch.animator.playUpper('castRaise', { duration: 1.6 });
      castSkill(this, s, rank, null);
      return;
    }
    const anim = step >= 0 ? `${this.union?.active ? this.union.def.comboAnim || 'ucombo' : 'combo'}${step + 1}` : s.anim || CAST_ANIM[s.type] || 'castShoot';
    // skills that drive their own motion (dashes, channels) release at once
    if (anim === 'none') { castSkill(this, s, rank, null); return; }
    const fireIn = step >= 0 ? COMBO_FIRE[step] : CAST_FIRE[anim] ?? COMBO_FIRE[1];
    const mods = step === 2 ? { ...FINISHER, step } : step >= 0 ? { step } : null;
    // anticipation phase: energy gathers at the staff tip until the release frame
    this.vfx.charge(s.element, p.ch.extras.orb, fireIn);
    p.ch.animator.playUpper(anim, {
      syncEvent: ['release', fireIn],
      onEvent: (n) => {
        if (n === 'release') {
          if (step >= 0) p.combo.openWindow();
          if (this.state === 'playing' || this.state === 'intro') {
            castSkill(this, s, rank, mods);
            if (mods?.finisher) { p.ch.rig.pop(-0.12); this.shake = Math.min(1.2, this.shake + 0.15); }
          }
        } else if (n === 'end' && step >= 0) p.combo.stepEnded(this.time);
      },
    });
  }

  dash() {
    const p = this.player;
    if (p.dashCd > 0 || p.lockT > 0 || this.state === 'dead') return;
    if (p.mana < DASH_MANA) {
      if (this.time - this.lastNoMana > 1.2) {
        this.lastNoMana = this.time;
        this.floatText(_v1.set(p.pos.x, 2.8, p.pos.z), 'Not enough mana', '#7fb0ff', 14);
      }
      return;
    }
    p.mana -= DASH_MANA;
    const dir = p.moving && p.lastMove ? p.lastMove.clone() : this.aimDir.clone();
    p.dashDir.copy(dir);
    p.dashTime = 0.18;
    p.dashCd = DASH_CD;
    p.iframes = 0.22; // short: dashes are cheap now (0.5s cooldown)
    p.staggerT = 0;
    // directional dodge clip relative to where the mage is facing
    const sf = Math.sin(p.facing), cf = Math.cos(p.facing);
    const f = dir.x * sf + dir.z * cf, rt = -dir.x * cf + dir.z * sf;
    const clip = Math.abs(f) >= Math.abs(rt) ? (f >= 0 ? 'dodgeF' : 'dodgeB') : rt >= 0 ? 'dodgeR' : 'dodgeL';
    p.ch.animator.play(clip, { restart: true, duration: DODGE_TIME });
    p.ch.rig.pop(-0.2);
    this.sfx('dash');
    this.particles.burst(_v1.set(p.pos.x, 0.5, p.pos.z), p.orbColor, 20, { speed: 4, size: 0.5, life: 0.5, flat: true });
  }

  usePotion(kind) {
    const p = this.player;
    const items = this.profile.items;
    if (p.potionCd > 0 || !items[kind] || this.state === 'dead') return;
    if (kind === 'hp' && p.hp >= p.maxHp) return;
    if (kind === 'mp' && p.mana >= p.maxMana) return;
    items[kind] -= 1;
    p.potionCd = 0.8;
    if (kind === 'hp') this.healPlayer(p.maxHp * 0.5, true);
    else {
      const amt = p.maxMana * 0.6;
      p.mana = Math.min(p.maxMana, p.mana + amt);
      this.floatText(_v1.set(p.pos.x, 2.8, p.pos.z), `+${Math.round(amt)} MP`, '#6ab8ff', 18);
      this.particles.burst(_v1.set(p.pos.x, 1.2, p.pos.z), 0x4a9aff, 30, { speed: 3, up: 3, size: 0.5, life: 0.8 });
      this.sfx('pickup');
    }
  }

  healPlayer(amount, big = false) {
    const p = this.player;
    const before = p.hp;
    p.hp = Math.min(p.maxHp, p.hp + amount);
    const got = Math.round(p.hp - before);
    if (got > 0 && (big || got >= 3)) this.floatText(_v1.set(p.pos.x, 2.8, p.pos.z), `+${got}`, '#6aff8a', big ? 20 : 14);
    if (big) {
      this.particles.burst(_v1.set(p.pos.x, 1.2, p.pos.z), 0x6aff8a, 40, { speed: 3, up: 4, size: 0.5, life: 1 });
      this.ring(p.pos, 0x6aff8a, 0.5, 3, 0.6);
      this.sfx('pickup');
    }
  }

  hurtPlayer(dmg, opts = {}) {
    const p = this.player;
    if (this.state !== 'playing' && this.state !== 'intro') return;
    if (!opts.dot && (p.iframes > 0 || p.dashTime > 0)) return;
    let d = dmg * p.armor;
    if (p.shield) d *= 1 - p.shield.reduction;
    if (p.aegis) {
      d = p.aegis.absorb(d, opts);
      if (d <= 0) return;
    }
    p.hp -= d;
    if (!opts.dot) {
      p.iframes = 0.35;
      p.hurtT = 0.35;
      this.shake = Math.min(1.2, this.shake + 0.3);
      this.hurtFlash = 1;
      this.sfx('hurt');
      this.particles.burst(_v1.set(p.pos.x, 1.3, p.pos.z), 0xff2a2a, 12, { speed: 4, size: 0.4, life: 0.4 });
      this.reactPlayer(d, opts);
    }
    this.floatText(_v1.set(p.pos.x, 2.6, p.pos.z), `-${Math.max(1, Math.round(d))}`, '#ff5a5a', opts.dot ? 13 : 18);
    if (p.hp <= 0) {
      if ((this.profile.items.revive || 0) > 0) {
        this.profile.items.revive -= 1;
        p.hp = p.maxHp * 0.5;
        p.iframes = 2;
        this.toast('🪶 The Phoenix Feather burns — you rise again!', 'good');
        this.nova(p.pos, 9, 0, { element: 'fire', knock: 8, stun: 1.5 });
        pillarFx(this.fx, p.pos, 0xff9a3a, 2, 14, 1.2);
        this.sfx('levelup');
      } else {
        this.die();
      }
    }
  }

  /** Player hit reaction: red flash, directional flinch + knockback; heavy hits stagger. */
  reactPlayer(d, opts) {
    const p = this.player;
    const ch = p.ch;
    const heavy = opts.heavy || d >= p.maxHp * 0.15;
    ch.flash.flash(0xff2a2a, 0.2);
    if (opts.from) {
      _v2.set(p.pos.x - opts.from.x, 0, p.pos.z - opts.from.z);
      if (_v2.lengthSq() < 1e-4) _v2.copy(this.aimDir).negate();
      _v2.normalize();
      p.kb.apply(_v2, heavy ? 1.5 : 0.45, heavy ? 0.3 : 0.16);
      this.vfx.shake.kick(_v2, heavy ? 0.45 : 0.15);
      // the strike's energy bursts off the player (sparks, burst, rings; heavy: scorch + embers)
      const col = opts.color ?? 0xff4a3a;
      this.combatFx.impact(_v1.set(p.pos.x, 1.2, p.pos.z), _v2, heavy ? 'heavy' : 'light', { core: 0xffffff, main: col, motes: col, smoke: 0x2a2020 }, { ground: this.theme.stone });
      const sf = Math.sin(p.facing), cf = Math.cos(p.facing);
      ch.rig.flinch(_v2.x * cf - _v2.z * sf, _v2.x * sf + _v2.z * cf, heavy ? 1.3 : 0.7);
    }
    if (heavy && p.hp > 0) {
      ch.animator.play('stagger', { restart: true });
      p.staggerT = 0.28;
      this.hitstop(0.06);
    } else if (!ch.animator.upperState) {
      ch.animator.playUpper('flinch');
    }
  }

  die() {
    const p = this.player;
    p.hp = 0;
    p.ch.animator.play('death', { fade: 0.1 });
    this.state = 'dead';
    this.stateT = 0;
    this.mouseDown = false;
    this.profile.stats.deaths = (this.profile.stats.deaths || 0) + 1;
    this.shieldMesh.visible = false;
    this.particles.burst(_v1.set(p.pos.x, 1.2, p.pos.z), 0x8a5cff, 80, { speed: 5, up: 3, size: 0.6, life: 1.4 });
    this.sfx('death');
    this.timeScale = 0.3;
  }

  // ════════════════════ SPAWNING / LEVEL FLOW ════════════════════
  updateSpawning(dt) {
    if (this.state !== 'playing') return;
    if (this.world.updateSpawning) { this.world.updateSpawning(dt); return; }
    const info = this.info;
    if (info.bossLevel && !this.bossSpawned && this.stateT > 1.0) {
      this.bossSpawned = true;
      this.boss = spawnBoss(this, info.boss || info.mini);
      this.spawnTimer = 6;
    }
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    let alive = 0;
    for (const e of this.enemies) if (!e.isBoss) alive++;
    const canSpawn = info.bossLevel ? this.bossSpawned && this.boss?.alive : this.spawned < info.toKill;
    if (!canSpawn || alive >= info.maxAlive) { this.spawnTimer = 0.3; return; }
    this.spawnTimer = info.spawnInterval * (0.6 + Math.random() * 0.8);
    const group = !info.bossLevel && Math.random() < 0.25 ? 3 : 1;
    const type = pickEnemyType(this.level);
    for (let i = 0; i < group; i++) {
      if (!info.bossLevel && this.spawned >= info.toKill) break;
      spawnEnemy(this, i === 0 ? type : pickEnemyType(this.level));
      if (!info.bossLevel) this.spawned++;
    }
  }

  checkLevelState() {
    const info = this.info;
    if (this.state === 'playing') {
      const done = this.world.isDungeon ? this.world.complete : info.bossLevel ? this.bossSpawned && this.boss && !this.boss.alive : this.killed >= info.toKill;
      if (done) this.levelClear();
    } else if (this.state === 'cleared') {
      if (this.stateT > 3.2 && !this.reported) {
        this.reported = true;
        this.pushHud();
        this.cb.onComplete?.(this.profile, this.stats);
      }
    } else if (this.state === 'dead') {
      if (this.stateT > 1.0 && !this.reported) {
        this.reported = true;
        this.pushHud();
        this.cb.onDeath?.(this.profile, this.stats);
      }
    }
  }

  levelClear() {
    this.state = 'cleared';
    this.stateT = 0;
    for (const e of [...this.enemies]) if (e.alive) this.killEnemy(e, { purge: true });
    for (const ep of this.eprojectiles) this.scene.remove(ep.mesh);
    this.eprojectiles = [];
    for (const h of this.hazards) { this.scene.remove(h.mesh); disposeObj(h.mesh); }
    this.hazards = [];
    const bonusGold = Math.round((20 + this.level * 8) * this.player.goldMult);
    const bonusXp = Math.round(15 + this.level * 10);
    this.profile.gold += bonusGold;
    this.stats.gold += bonusGold;
    this.gainXp(bonusXp);
    this.player.hp = this.player.maxHp;
    this.toast(`Level cleared! +${bonusGold} gold, +${bonusXp} grimoire XP`, 'good');
    this.cb.onBanner?.({ title: 'Victory', sub: this.world.isDungeon ? `${this.info.dungeon.name} · level ${this.level} cleared` : 'The dead rest… for now', kind: 'clear' });
    this.sfx('victory');
    pillarFx(this.fx, this.player.pos, 0xffe28a, 2.5, 20, 1.5);
    this.player.ch.animator.play('victory');
    this.player.vanish = this.world.isDungeon ? 0.001 : 0; // steps into the portal
  }

  // ════════════════════ COMBAT ════════════════════
  damageEnemy(e, dmg, o = {}) {
    if (!e.alive) return;
    let d = dmg;
    let crit = false;
    if (!o.dot && !o.noCrit && Math.random() < this.player.crit) { d *= 1.75; crit = true; }
    if (o.element === 'light') d *= 1.2; // light vs the undead
    if (this.timeStopT > 0) d *= 1.25; // frozen in time: defenceless
    if (e.shredT > 0) d *= 1 + e.shred; // Searing Arc: seared armour
    e.hp -= d;
    if (o.leech && this.state !== 'dead') {
      const p = this.player;
      p.hp = Math.min(p.maxHp, p.hp + d * o.leech);
    }
    const color = crit ? '#ffd84a' : o.dot ? (ELEMENTS[o.element]?.css ?? '#b0d8ff') : '#ffffff';
    if (d >= 1) this.floatText(_v1.set(e.pos.x, e.height + e.yOff + 0.3, e.pos.z), crit ? `${Math.round(d)}!` : `${Math.round(d)}`, color, crit ? 22 : o.dot ? 12 : 16);
    if (o.burn) {
      e.burnT = 3;
      e.burnDps = Math.max(e.burnDps, o.burn * this.player.dmgMult * (e.isBoss ? 2 : 1));
      e.burnEl = o.element;
      e.burnColor = this.elementColor(o.element);
    }
    if (o.scorch) {
      // Scorch: stacking fire DoT (max 12), detonated by Ignition Pulse
      e.scorch = Math.min(12, (e.scorch || 0) + o.scorch);
      e.scorchT = 6;
      e.scorchPow = Math.max(e.scorchT > 0 ? e.scorchPow || 0 : 0, 7 * this.player.dmgMult * (e.isBoss ? 2 : 1));
    }
    if (o.shred) { e.shred = Math.max(e.shredT > 0 ? e.shred : 0, o.shred); e.shredT = Math.max(e.shredT || 0, 6); }
    if (o.slow) {
      const prev = e.slowT > 0 ? e.slowAmt : 0;
      e.slowT = 2;
      e.slowAmt = Math.max(prev, e.isBoss ? Math.min(0.35, o.slow) : o.slow);
    }
    if (o.freeze) {
      if (e.isBoss) { e.slowT = o.freeze; e.slowAmt = 0.4; }
      else e.freezeT = Math.max(e.freezeT, o.freeze);
    }
    if (o.stun) {
      const st = e.isBoss ? Math.min(0.4, o.stun * 0.25) : o.stun;
      e.stunT = Math.max(e.stunT, st);
    }
    if (o.knock && o.dir) e.kb.apply(o.dir, o.knock * 0.15 * (e.isBoss ? 0.1 : 1));
    if (!o.dot) {
      this.sfx(o.element === 'fire' ? 'fire_hit' : o.element === 'water' ? 'water_hit' : 'hit');
      this.reactEnemy(e, d, o, crit);
    }
    if (e.hp <= 0) this.killEnemy(e);
  }

  /** Tiered hit reaction: flash + flinch + per-character hitstop; heavy hits stagger and freeze the world briefly. */
  reactEnemy(e, d, o, crit) {
    const ch = e.ch;
    const p = this.player;
    ch.flash.flash(crit ? 0xffe08a : 0xffffff, 0.13);
    const heavy = hitTier(d, e.maxHp, o) === 'heavy' || (crit && d >= e.maxHp * 0.15);
    const dir = o.dir ? _v2.copy(o.dir) : _v2.set(e.pos.x - p.pos.x, 0, e.pos.z - p.pos.z);
    dir.y = 0;
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1);
    dir.normalize();
    const yaw = e.group.rotation.y;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    ch.rig.flinch(dir.x * cy - dir.z * sy, dir.x * sy + dir.z * cy, (heavy ? 1.4 : 0.7) * (e.isBoss ? 0.35 : 1));
    ch.animator.freeze(heavy ? 0.09 : 0.045);
    this.hitFx(e, dir, e.hp <= 0 ? 'kill' : heavy ? 'heavy' : 'light', o, crit);
    if (e.hp <= 0) { e.kb.apply(dir, e.isBoss ? 0.2 : heavy ? 1.3 : 0.7, 0.3); return; }
    if (!heavy) {
      // light hits still snap the body back a little (a crit: a split-second freeze)
      if (!e.isBoss && !o.knock) e.kb.apply(dir, 0.22, 0.12);
      if (crit) this.hitstop(0.03);
      return;
    }
    this.hitstop(o.heavy ? 0.075 : 0.05);
    if (!e.isBoss && !e.proc && e.staggerCd <= 0 && e.spawnT <= 0) {
      act(e, 'hit');
      this.combatFx.cancelWindup(e); // staggered out of the swing
      e.stunT = Math.max(e.stunT, 0.3);
      e.staggerCd = 0.7;
      if (!o.knock) e.kb.apply(dir, 0.8, 0.24);
    } else if (!e.isBoss && !o.knock) e.kb.apply(dir, 0.45, 0.2);
  }

  /** Impact VFX on an enemy body: sparks, burst, shock rings, debris, embers, scorch (see CombatFX). */
  hitFx(e, dir, tier, o, crit) {
    // many hits on one body in a burst (multi-hit spells): only the first gets the full show
    if (tier === 'light' && this.time - (e.fxAt ?? -1) < 0.07) return;
    e.fxAt = this.time;
    const colors = this.combatFx.colorsFor(o.element, this.theme.accent);
    _v1.set(e.pos.x, Math.max(0.6, e.height * 0.55) + e.yOff, e.pos.z);
    this.combatFx.impact(_v1, dir, tier, colors, { crit, ground: this.theme.stone });
  }

  aoe(center, radius, dmg, o = {}) {
    let hits = 0;
    for (const e of this.enemies) {
      if (!e.alive || e.spawnT > 0) continue;
      const dx = e.pos.x - center.x, dz = e.pos.z - center.z;
      const d = Math.hypot(dx, dz);
      if (d < radius + e.radius) {
        const dir = d > 0.01 ? new THREE.Vector3(dx / d, 0, dz / d) : new THREE.Vector3(1, 0, 0);
        if (dmg > 0) this.damageEnemy(e, dmg, { ...o, dir });
        else {
          if (o.stun) e.stunT = Math.max(e.stunT, e.isBoss ? 0.3 : o.stun);
          if (o.knock) e.kb.apply(dir, o.knock * 0.15 * (e.isBoss ? 0.1 : 1));
        }
        hits++;
      }
    }
    return hits;
  }

  nova(center, radius, dmg, o) {
    const color = ELEMENTS[o.element].color;
    const c = _v2.set(center.x, 0.3, center.z).clone();
    this.vfx.ring(c, color, 0.5, radius * 1.05, 0.5);
    this.vfx.ring(c, 0xffffff, 0.3, radius * 0.8, 0.35, 0.15);
    this.vfx.impact(o.element, c, Math.min(2.2, radius * 0.35), { ring: false });
    for (let i = 0; i < 60; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = radius * (1.6 + Math.random() * 1.2);
      this.particles.spawn(c.x, 0.4 + Math.random() * 0.6, c.z, Math.cos(a) * s, Math.random() * 2, Math.sin(a) * s, color, 0.5 + Math.random() * 0.4, 0.45, 0, 2.5);
    }
    const st = ELEMENTS[o.element]?.vfx;
    if (st === 'earth' || st === 'nature') spikeFx(this.fx, c, color, 1.6, 0.7);
    if (dmg > 0 || o.knock || o.stun) this.aoe(center, radius, dmg, o);
    this.shake = Math.min(1.2, this.shake + 0.35);
    this.sfx('nova');
  }

  explosion(pos, radius, dmg, o, exclude) {
    this.vfx.impact(o.element, pos, radius * (o.heavy ? 0.9 : 0.6));
    if (o.heavy) this.shake = Math.min(1.2, this.shake + 0.25);
    for (const e of this.enemies) {
      if (!e.alive || e === exclude || e.spawnT > 0) continue;
      const d = Math.hypot(e.pos.x - pos.x, e.pos.z - pos.z);
      if (d < radius + e.radius) this.damageEnemy(e, dmg, { element: o.element, burn: o.burn, leech: o.leech, slow: o.slow });
    }
  }

  killEnemy(e, o = {}) {
    if (!e.alive) return;
    e.alive = false;
    startDeath(this, e, o);
    const c = _v1.set(e.pos.x, 1 + e.yOff, e.pos.z);
    if (!o.exploded) {
      this.particles.burst(c, 0xd8d0b8, 10, { speed: 5, up: 3, size: 0.4, life: 0.8, grav: 12 });
      this.vfx.soul(e.pos, this.theme.accent, e.isBoss);
    }
    if (e.type === 'bloat' && !o.exploded) {
      this.particles.burst(c, 0x9aff3a, 40, { speed: 6, size: 0.6, life: 0.7 });
    }
    this.sfx('kill');
    this.killed++;
    this.stats.kills++;
    this.profile.stats.kills = (this.profile.stats.kills || 0) + 1;
    this.gainXp(e.xp);
    this.union.addGauge(e.isBoss ? GAUGE_PER_BOSS : GAUGE_PER_KILL);
    // drops
    const gold = e.gold * this.player.goldMult;
    const coins = Math.min(e.isBoss ? 30 : 6, Math.max(1, Math.ceil(gold / (e.isBoss ? 15 : 4))));
    for (let i = 0; i < coins; i++) this.spawnPickup('gold', e.pos, gold / coins);
    if (!e.isBoss && !o.purge) {
      if (Math.random() < 0.05) this.spawnPickup('hp', e.pos, 0);
      if (Math.random() < 0.06) this.spawnPickup('mp', e.pos, 0);
    }
    if (e.isBoss) this.onBossDefeated(e);
  }

  onBossDefeated(e) {
    const c = _v1.set(e.pos.x, 2, e.pos.z).clone();
    this.particles.burst(c, this.theme.accent, 200, { speed: 12, up: 4, size: 0.9, life: 1.8, spread: 2 });
    this.particles.burst(c, 0xffe28a, 120, { speed: 8, up: 8, size: 0.7, life: 2, grav: 3 });
    pillarFx(this.fx, c, 0xffe28a, 3, 30, 2);
    this.ring(c, 0xffffff, 1, 16, 1.2);
    this.shake = 1.5;
    this.timeScale = 0.15;
    this.stats.bossKills++;
    this.profile.stats.bossKills = (this.profile.stats.bossKills || 0) + 1;
    this.spawnPickup('hp', e.pos, 0);
    this.spawnPickup('mp', e.pos, 0);
    this.toast(`☠ ${e.name} has been banished!`, 'boss');
    this.sfx('explode');
  }

  gainXp(amount) {
    const amt = Math.round(amount);
    this.stats.xp += amt;
    const res = addXp(this.profile, amt);
    const hl = addHeroXp(this.profile, amt);
    if (hl.length) {
      this.toast(`⬆ Character level ${hl[hl.length - 1]}! +${hl.length * 3} stat points (STR / INT / DEX)`, 'level');
      this.stats.heroLevels = (this.stats.heroLevels || 0) + hl.length;
    }
    if (res.levels.length) {
      const lv = res.levels[res.levels.length - 1];
      this.stats.levelsGained += res.levels.length;
      this.toast(`📖 ${ELEMENTS[res.element].name} Grimoire reached level ${lv}! +${res.levels.length} skill point${res.levels.length > 1 ? 's' : ''}`, 'level');
      for (const id of res.newSkills) {
        const s = SKILLS[id];
        const slot = loadout(this.profile).indexOf(id);
        this.toast(`${s.icon} ${s.ult ? 'ULTIMATE' : 'New spell'} learned: ${s.name}${slot > 0 ? ` (key ${slot})` : ''}`, s.ult ? 'boss' : 'spell');
      }
      const p = this.player;
      p.mana = p.maxMana;
      this.healPlayer(p.maxHp * 0.2);
      if (this.state !== 'dead') {
        pillarFx(this.fx, p.pos, 0xb48aff, 1.6, 12, 1.2);
        this.particles.burst(_v1.set(p.pos.x, 1, p.pos.z), 0xb48aff, 60, { speed: 3, up: 6, size: 0.6, life: 1.2 });
      }
      this.sfx('levelup');
    }
  }

  // ── player projectiles ──
  spawnProjectile(o) {
    const color = ELEMENTS[o.element].color;
    const grp = new THREE.Group();
    let core;
    // execution phase: fresnel / scrolling-noise energy core + ribbon trail
    core = elementBody(o.element, o.size * 1.15);
    if (core.userData.kind === 'rock') core.traverse((m) => { m.castShadow = true; });
    grp.add(core);
    grp.position.copy(o.pos);
    const vel = o.dir.clone().multiplyScalar(o.speed);
    grp.lookAt(_v1.copy(o.pos).add(vel));
    this.scene.add(grp);
    // halo + lens flare head, comet-stream tail (pooled; replaces the old ribbon trail)
    const bolt = this.vfx.boltStart(o.element, o.pos, o.size, { basic: !!o.basic, heavy: !!o.heavy || o.size > 0.6 });
    this.projectiles.push({ ...o, mesh: grp, core, vel, t: 0, hit: new Set(), color, bolt });
  }

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.t += dt;
      const pos = pr.mesh.position;
      if (pr.homing && pr.t > (pr.delayHoming || 0)) {
        let best = null, bd = 16 * 16;
        for (const e of this.enemies) {
          if (!e.alive || e.spawnT > 0 || pr.hit.has(e)) continue;
          const d = (e.pos.x - pos.x) ** 2 + (e.pos.z - pos.z) ** 2;
          if (d < bd) { bd = d; best = e; }
        }
        if (best) {
          _v1.set(best.pos.x - pos.x, 0, best.pos.z - pos.z).normalize().multiplyScalar(pr.speed);
          pr.vel.lerp(_v1, Math.min(1, pr.homing * dt));
          pr.vel.setLength(pr.speed);
        }
      }
      pos.addScaledVector(pr.vel, dt);
      const kind = pr.core.userData.kind;
      if (kind === 'rock' || kind === 'cube') pr.core.rotation.x += dt * 12;
      else if (kind === 'ring') pr.core.rotation.z += dt * 10;
      else if (kind === 'blade') pr.core.rotation.y += dt * 30;
      if (kind === 'shard' || kind === 'drop' || kind === 'blade') pr.mesh.lookAt(_v1.copy(pos).add(pr.vel));
      this.vfx.boltMove(pr.bolt, pos, pr.vel, dt);
      let dead = pr.t > pr.life || !this.insideArena(pos, -4);
      if (!dead) {
        for (const e of this.enemies) {
          if (!e.alive || e.spawnT > 0 || pr.hit.has(e)) continue;
          const dx = e.pos.x - pos.x, dz = e.pos.z - pos.z;
          const rr = e.radius + pr.size + 0.2;
          if (dx * dx + dz * dz > rr * rr) continue;
          pr.hit.add(e);
          const dir = pr.vel.clone().normalize();
          this.damageEnemy(e, pr.dmg, { element: pr.element, burn: pr.burn, scorch: pr.scorch, shred: pr.shred, slow: pr.slow, stun: pr.stun, freeze: pr.freeze, knock: pr.knock, heavy: pr.heavy, leech: pr.leech, dir });
          // impact phase (explosions do their own, bigger impact)
          if (pr.explode) this.explosion(pos.clone(), pr.explode, pr.dmg * 0.5, pr, e);
          else this.vfx.impact(pr.element, pos, Math.max(0.5, pr.size * 1.6), { ring: false });
          this.vfx.boltHit(pr.element, pos, pr.size);
          if (pr.chain > 0) {
            let next = null, bd = 9 * 9;
            for (const e2 of this.enemies) {
              if (!e2.alive || e2.spawnT > 0 || pr.hit.has(e2)) continue;
              const d = (e2.pos.x - pos.x) ** 2 + (e2.pos.z - pos.z) ** 2;
              if (d < bd) { bd = d; next = e2; }
            }
            if (next) {
              pr.chain--;
              const to = new THREE.Vector3(next.pos.x, 1.4, next.pos.z);
              boltFx(this.fx, pos.clone(), to, pr.color, 0.15, 0.04);
              pr.vel.set(next.pos.x - pos.x, 0, next.pos.z - pos.z).setLength(pr.speed);
              pr.t = Math.min(pr.t, pr.life - 0.5);
              break;
            }
            dead = true;
          } else if (pr.pierce > 0) {
            pr.pierce--;
          } else {
            dead = true;
          }
          if (dead) break;
        }
      }
      if (dead) {
        this.vfx.boltEnd(pr.bolt);
        this.scene.remove(pr.mesh);
        this.projectiles.splice(i, 1);
      }
    }
  }

  chainLightning(origin, dmg, jumps, range, o) {
    // the first target must stand where the player aimed (no auto-targeting)
    let first = null, bd = (CHAIN_PICK + 0.6) ** 2;
    if (this.autoAim) {
      // touch: the nearest foe inside a cone in front of the mage
      const p = this.player.pos, f = this.aimDir;
      bd = range * range * 1.5;
      for (const e of this.enemies) {
        if (!e.alive || e.spawnT > 0) continue;
        const dx = e.pos.x - p.x, dz = e.pos.z - p.z, d = dx * dx + dz * dz;
        if (d < bd && (dx * f.x + dz * f.z) > Math.sqrt(d) * 0.8) { bd = d; first = e; }
      }
    } else for (const e of this.enemies) {
      if (!e.alive || e.spawnT > 0) continue;
      const d = (e.pos.x - this.aimPoint.x) ** 2 + (e.pos.z - this.aimPoint.z) ** 2;
      if (d < bd) { bd = d; first = e; }
    }
    if (!first) {
      boltFx(this.fx, origin, _v1.set(this.aimPoint.x, 0.2, this.aimPoint.z).clone(), this.elementColor(o.element), 0.25);
      return;
    }
    const hit = new Set();
    let from = origin.clone();
    let cur = first;
    for (let i = 0; i < jumps && cur; i++) {
      const to = new THREE.Vector3(cur.pos.x, 1.3 + cur.yOff, cur.pos.z);
      boltFx(this.fx, from, to, this.elementColor(o.element), 0.3, 0.06);
      this.vfx.impact(o.element, to, 0.7, { ring: false });
      hit.add(cur);
      this.damageEnemy(cur, dmg * Math.pow(0.92, i), o);
      from = to;
      let next = null, nd = range * range;
      for (const e of this.enemies) {
        if (!e.alive || e.spawnT > 0 || hit.has(e)) continue;
        const d = (e.pos.x - to.x) ** 2 + (e.pos.z - to.z) ** 2;
        if (d < nd) { nd = d; next = e; }
      }
      cur = next;
    }
    this.sfx('thunder');
  }

  /** A strike from the sky in the element's look: lightning bolts, or a pillar of energy. */
  skyStrike(pos, dmg, radius, o, { light = true, quiet = false } = {}) {
    const bottom = new THREE.Vector3(pos.x, 0.1, pos.z);
    const col = this.elementColor(o.element);
    const style = ELEMENTS[o.element]?.vfx;
    if (style === 'lightning') {
      const top = new THREE.Vector3(pos.x + (Math.random() - 0.5) * 3, 16, pos.z + (Math.random() - 0.5) * 3);
      boltFx(this.fx, top, bottom, col, 0.25, 0.09);
    } else {
      pillarFx(this.fx, bottom, col, Math.max(0.6, radius * 0.45), 18, 0.45);
      if (style === 'earth' || style === 'nature' || style === 'metal') spikeFx(this.fx, bottom, col, 1.8, 0.6);
    }
    this.vfx.impact(o.element, bottom, Math.max(1, radius * 0.7), { light, ring: !quiet });
    this.aoe(pos, radius, dmg, o);
    if (!quiet) this.sfx(style === 'lightning' ? 'thunder' : 'explode');
  }

  lightningStrike(pos, dmg, radius, o) { this.skyStrike(pos, dmg, radius, o); }

  updateStorm(dt) {
    const p = this.player;
    const s = p.storm;
    s.time -= dt;
    s.tick -= dt;
    if (Math.random() < dt * 30) {
      const a = Math.random() * Math.PI * 2, r = 1 + Math.random() * 2.5;
      this.particles.spawn(p.pos.x + Math.cos(a) * r, 0.5 + Math.random() * 2.5, p.pos.z + Math.sin(a) * r, -Math.sin(a) * 6, 1, Math.cos(a) * 6, this.elementColor(s.element), 0.4, 0.4);
    }
    if (s.tick <= 0) {
      s.tick = s.interval;
      const cands = this.enemies.filter((e) => e.alive && e.spawnT <= 0 && e.pos.distanceTo(p.pos) < s.radius);
      let pos;
      if (cands.length) {
        const e = cands[(Math.random() * cands.length) | 0];
        pos = e.pos.clone();
      } else {
        const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 8;
        pos = new THREE.Vector3(p.pos.x + Math.cos(a) * r, 0, p.pos.z + Math.sin(a) * r);
      }
      this.skyStrike(pos, s.dmg, 1.8, { element: s.element, stun: s.stun ?? 0.3, burn: s.burn, slow: s.slow, leech: s.leech }, { light: Math.random() < 0.3 });
    }
    if (s.time <= 0) p.storm = null;
  }

  // ── delayed player strikes (meteor, thunder, spikes, judgment) ──
  addStrike(o) {
    const color = ELEMENTS[o.element].color;
    const grp = new THREE.Group();
    // telegraph sigil: swirling scrolling-noise disc that brightens as the strike lands
    const rm = energyDiscMaterial({ color, edge: 0xffffff, intensity: 0.55, edgeIntensity: 1.5, spin: 0.25, speed: 0.6, opacity: 0.3 });
    const ring = new THREE.Mesh(G('circle', 1, 48), rm);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.07;
    ring.scale.setScalar(o.radius);
    grp.add(ring);
    let meteor = null;
    if (o.kind === 'meteor') {
      meteor = new THREE.Group();
      const body = o.element === 'fire'
        ? new THREE.Mesh(G('dodeca', 1.1, 0), sharedStd(0x4a2010, { emissive: 0xff4a10, emissiveIntensity: 2.6 }))
        : elementBody(o.element, 1.4);
      meteor.add(body, makeGlow(color, 6, 1));
      this.scene.add(meteor);
      meteor.userData.trail = this.vfx.trail(meteor, o.element, 2.2, 22);
    }
    grp.position.set(o.pos.x, 0, o.pos.z);
    this.scene.add(grp);
    this.strikes.push({ ...o, mesh: grp, ring, meteor, t: 0, color, start: new THREE.Vector3(o.pos.x - 6, 22, o.pos.z - 8) });
  }

  updateStrikes(dt) {
    for (let i = this.strikes.length - 1; i >= 0; i--) {
      const s = this.strikes[i];
      s.t += dt;
      if (s.target && s.target.alive) { s.pos.copy(s.target.pos); s.mesh.position.set(s.pos.x, 0, s.pos.z); }
      const k = Math.min(1, s.t / s.delay);
      s.ring.material.userData.uOpacity.value = 0.25 + 0.75 * k * k;
      s.ring.rotation.z += dt * 2;
      if (s.meteor) {
        const mp = _v1.lerpVectors(s.start, _v2.set(s.pos.x, 0.5, s.pos.z), k * k);
        s.meteor.position.copy(mp);
        s.meteor.rotation.x += dt * 5;
        for (let n = 0; n < 2; n++) this.particles.spawn(mp.x + (Math.random() - 0.5), mp.y + (Math.random() - 0.5), mp.z + (Math.random() - 0.5), (Math.random() - 0.5) * 2, 2, (Math.random() - 0.5) * 2, s.color, 1.1, 0.5);
      }
      if (s.kind === 'judgment' && Math.random() < 0.5) {
        this.particles.spawn(s.pos.x + (Math.random() - 0.5) * 2, 8 * (1 - k) + 0.5, s.pos.z + (Math.random() - 0.5) * 2, 0, -6, 0, s.color, 0.5, 0.4);
      }
      if (s.t < s.delay) continue;
      // trigger
      const c = new THREE.Vector3(s.pos.x, 0.3, s.pos.z);
      const o = { element: s.element, burn: s.burn, stun: s.stun, slow: s.slow, freeze: s.freeze, knock: s.knock, leech: s.leech };
      if (s.kind === 'meteor') {
        this.particles.burst(c, s.color, 50, { speed: 14, up: 5, size: 0.8, life: 0.8, color2: 0xffffff, grav: 6 });
        this.vfx.impact(s.element, c, s.radius * 0.9);
        this.vfx.ring(c, s.color, 0.5, s.radius * 1.5, 0.6);
        discFx(this.fx, c, s.color, s.radius, 0.6, 0.5);
        this.shake = Math.min(1.5, this.shake + 0.6);
        this.sfx('explode');
        this.aoe(s.pos, s.radius, s.dmg, { ...o, knock: 4 });
      } else if (s.kind === 'thunder') {
        this.skyStrike(s.pos, s.dmg, s.radius, o);
        this.shake = Math.min(1.2, this.shake + 0.35);
      } else if (s.kind === 'spike') {
        spikeFx(this.fx, c, s.element === 'earth' ? 0x8a6a4a : s.color, 2.4, 0.9);
        this.vfx.impact(s.element, c, 0.9, { ring: false, light: !s.silent });
        this.aoe(s.pos, s.radius, s.dmg, { ...o, knock: 2 });
        if (!s.silent) this.sfx(ELEMENTS[s.element].sfx);
        this.shake = Math.min(1, this.shake + 0.08);
      } else if (s.kind === 'judgment') {
        pillarFx(this.fx, c, s.color, 1.6, 22, 0.8);
        this.vfx.impact(s.element, c, 1.3, { light: !s.silent });
        this.aoe(s.pos, s.radius, s.dmg, o);
        if (!s.silent) this.sfx(ELEMENTS[s.element].sfx);
        this.shake = Math.min(1.2, this.shake + 0.15);
      }
      this.scene.remove(s.mesh);
      disposeObj(s.mesh);
      if (s.meteor) { this.vfx.endTrail(s.meteor.userData.trail); this.scene.remove(s.meteor); }
      this.strikes.splice(i, 1);
    }
  }

  judgmentFx(el = 'light', radius = 30) {
    const p = this.player.pos;
    const c = this.elementColor(el);
    pillarFx(this.fx, p, c, 2.5, 30, 1.0);
    this.ring(p, c, 1, radius, 1.0);
    this.particles.burst(_v1.set(p.x, 2, p.z), c, 80, { speed: 10, size: 0.7, life: 1 });
    this.sfx(ELEMENTS[el].sfx);
  }

  shieldFx(el = 'earth') {
    const p = this.player.pos;
    const c = this.elementColor(el);
    this.shieldMesh.material.userData.uColor.value.set(c).multiplyScalar(2.4);
    this.particles.burst(_v1.set(p.x, 1, p.z), c, 40, { speed: 4, up: 2, size: 0.6, life: 0.6 });
    this.ring(p, c, 0.3, 2.5, 0.5);
    this.sfx(ELEMENTS[el].sfx);
  }

  // ── persistent zones (blizzard, sanctuary) ──
  addZone(o) {
    const color = ELEMENTS[o.element].color;
    const grp = new THREE.Group();
    const calm = !!o.healPs;
    const dm = energyDiscMaterial({ color, edge: 0xffffff, intensity: 0.42, edgeIntensity: 1.3, spin: calm ? 0.05 : 0.15, speed: calm ? -0.2 : 0.35, opacity: 0 });
    const disc = new THREE.Mesh(G('circle', 1, 48), dm);
    disc.rotation.x = -Math.PI / 2;
    disc.scale.setScalar(o.radius);
    disc.position.y = 0.05;
    const ring = disc;
    grp.add(disc);
    grp.position.set(o.pos.x, 0, o.pos.z);
    this.scene.add(grp);
    this.zones.push({ ...o, mesh: grp, disc, ring, t: 0, tick: 0, color });
    this.sfx(ELEMENTS[o.element].sfx);
  }

  updateZones(dt) {
    const p = this.player;
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i];
      z.t += dt;
      z.tick -= dt;
      const fadeIn = Math.min(1, z.t / 0.3), fadeOut = Math.min(1, (z.duration - z.t) / 0.5);
      const f = Math.max(0, Math.min(fadeIn, fadeOut));
      z.disc.material.userData.uOpacity.value = f;
      const falls = z.element === 'ice' || z.element === 'water' || z.element === 'crystal';
      const n = falls ? 6 : 3;
      for (let k = 0; k < n; k++) {
        const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * z.radius;
        if (falls) this.particles.spawn(z.pos.x + Math.cos(a) * r, 5 + Math.random() * 2, z.pos.z + Math.sin(a) * r, 3, -9, 1, Math.random() < 0.5 ? 0xffffff : z.color, 0.35, 0.7);
        else this.particles.spawn(z.pos.x + Math.cos(a) * r, 0.2, z.pos.z + Math.sin(a) * r, 0, 2.5 + Math.random() * 2, 0, z.color, 0.45, 1);
      }
      if (z.tick <= 0) {
        z.tick = 0.5;
        this.aoe(z.pos, z.radius, z.dps * 0.5, { element: z.element, slow: z.slow, stun: z.stun, burn: z.burn, leech: z.leech, dot: true });
        if (z.healPs && Math.hypot(p.pos.x - z.pos.x, p.pos.z - z.pos.z) < z.radius && this.state !== 'dead') this.healPlayer(z.healPs * 0.5);
      }
      if (z.t >= z.duration) {
        this.scene.remove(z.mesh);
        disposeObj(z.mesh);
        this.zones.splice(i, 1);
      }
    }
  }

  // ── enemy projectiles ──
  spawnEProj(o) {
    const grp = new THREE.Group();
    if (o.kind === 'arrow') {
      const a = new THREE.Mesh(G('box', 0.06, 0.06, 0.9), sharedBasic(0xe8e0c8));
      grp.add(a, makeGlow(0xd8ffb0, 1.0, 0.6));
    } else {
      grp.add(new THREE.Mesh(G('sphere', 1, 12, 8), energyOrbMaterial({ color: o.color, core: 0xffffff, intensity: 2.6, scroll: 1.6 })));
      grp.children[0].scale.setScalar((o.radius || 0.4) * 0.6);
      grp.add(makeGlow(o.color, (o.radius || 0.4) * 5, 1));
    }
    grp.position.copy(o.from);
    const vel = o.dir.clone().setLength(o.speed);
    grp.lookAt(_v1.copy(o.from).add(vel));
    this.scene.add(grp);
    this.eprojectiles.push({ mesh: grp, vel, dmg: o.dmg, radius: o.radius || 0.4, life: o.life || 4, color: o.color, slow: o.slow });
  }

  updateEProjectiles(dt) {
    const p = this.player;
    for (let i = this.eprojectiles.length - 1; i >= 0; i--) {
      const ep = this.eprojectiles[i];
      ep.life -= dt;
      const pos = ep.mesh.position;
      pos.addScaledVector(ep.vel, dt);
      if (Math.random() < 0.5) this.particles.spawn(pos.x, pos.y, pos.z, 0, 0, 0, ep.color, ep.radius * 1.6, 0.25);
      let dead = ep.life <= 0 || !this.insideArena(pos, -3);
      if (!dead && this.state !== 'dead') {
        const dx = pos.x - p.pos.x, dz = pos.z - p.pos.z;
        const rr = ep.radius + p.radius * 0.8;
        if (dx * dx + dz * dz < rr * rr) {
          if (p.dashTime <= 0) {
            this.hurtPlayer(ep.dmg, { from: pos });
            if (ep.slow) p.slowT = ep.slow;
            this.particles.burst(pos, ep.color, 10, { speed: 4, size: 0.4, life: 0.3 });
            dead = true;
          }
        }
        // golems block enemy shots
        if (!dead && this.hurtGolems(pos, ep.radius, ep.dmg)) {
          this.particles.burst(pos, ep.color, 10, { speed: 4, size: 0.4, life: 0.3 });
          dead = true;
        }
      }
      if (dead) {
        this.scene.remove(ep.mesh);
        this.eprojectiles.splice(i, 1);
      }
    }
  }

  // ── enemy telegraphed hazards ──
  addHazard(o) {
    const color = o.color ?? 0xff3040;
    const grp = new THREE.Group();
    const fm = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide });
    const om = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide });
    let fill, outline;
    if (o.shape === 'rect') {
      outline = new THREE.Mesh(G('rectz'), om);
      outline.scale.set(o.width, 1, o.len);
      om.opacity = 0.18;
      fill = new THREE.Mesh(G('rectz'), fm);
      fill.scale.set(o.width, 1, 0.001);
      grp.rotation.y = Math.atan2(o.dir.x, o.dir.z);
    } else {
      outline = new THREE.Mesh(G('ring', 0.92, 1, 48), om);
      outline.rotation.x = -Math.PI / 2;
      outline.scale.setScalar(o.radius);
      fill = new THREE.Mesh(G('circle', 1, 48), fm);
      fill.rotation.x = -Math.PI / 2;
      fill.scale.setScalar(0.001);
    }
    grp.add(outline, fill);
    grp.position.set(o.pos.x, 0.06, o.pos.z);
    this.scene.add(grp);
    let proj = null;
    if (o.meteor || o.lob) {
      proj = new THREE.Group();
      const core = new THREE.Mesh(G('sphere', 0.5, 8, 6), sharedBasic(o.meteor ? 0xffc080 : 0xc8ff8a));
      proj.add(core, makeGlow(color, 3.5, 1));
      this.scene.add(proj);
    }
    this.hazards.push({ ...o, color, mesh: grp, fill, outline, proj, t: 0, fired: false, start: o.lob ? o.lob.clone().setY(3) : new THREE.Vector3(o.pos.x + 5, 20, o.pos.z + 3) });
    this.sfx('telegraph');
  }

  playerInHazard(h) {
    const p = this.player.pos;
    if (h.shape === 'rect') {
      const dx = p.x - h.pos.x, dz = p.z - h.pos.z;
      const along = dx * h.dir.x + dz * h.dir.z;
      const perp = Math.abs(dx * h.dir.z - dz * h.dir.x);
      return along >= 0 && along <= h.len && perp <= h.width / 2 + this.player.radius;
    }
    return Math.hypot(p.x - h.pos.x, p.z - h.pos.z) < h.radius + this.player.radius * 0.5;
  }

  updateHazards(dt) {
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.t += dt;
      if (!h.fired) {
        const k = Math.min(1, h.t / h.delay);
        if (h.shape === 'rect') h.fill.scale.set(h.width, 1, Math.max(0.001, h.len * k));
        else h.fill.scale.setScalar(Math.max(0.001, h.radius * k));
        h.outline.material.opacity = (h.shape === 'rect' ? 0.15 : 0.5) + Math.sin(h.t * 20) * 0.15;
        if (h.proj) {
          const target = _v2.set(h.pos.x, 0.4, h.pos.z);
          const pp = _v1.lerpVectors(h.start, target, h.lob ? k : k * k);
          if (h.lob) pp.y += Math.sin(k * Math.PI) * 6;
          h.proj.position.copy(pp);
          this.particles.spawn(pp.x, pp.y, pp.z, 0, 1, 0, h.color, 0.8, 0.4);
        }
        if (h.t >= h.delay) {
          h.fired = true;
          if (h.proj) { this.scene.remove(h.proj); h.proj = null; }
          const c = _v1.set(h.pos.x, 0.3, h.pos.z).clone();
          if (h.dmg > 0 && this.playerInHazard(h)) {
            this.hurtPlayer(h.dmg, { from: h.pos, heavy: h.heavy || h.radius > 4 });
            if (h.slow) this.player.slowT = h.slow;
          }
          if (h.dmg > 0 && h.shape !== 'rect') this.hurtGolems(h.pos, h.radius, h.dmg);
          if (h.shape !== 'rect') {
            const fxColor = h.effect === 'dark' ? 0x9b4dff : h.effect === 'poison' ? 0x7aff3a : h.effect === 'fire' ? 0xff6a2a : h.color;
            ringFx(this.fx, c, fxColor, h.radius * 0.3, h.radius * 1.1, 0.4);
            this.particles.burst(c, fxColor, Math.round(10 + h.radius * 8), { speed: h.radius * 2.5, up: h.effect === 'dark' ? 8 : 3, size: 0.6, life: 0.6, grav: 4 });
            if (h.effect === 'shock') this.particles.burst(c, 0x5a4a3a, 20, { speed: h.radius * 2, up: 5, size: 0.5, life: 0.7, grav: 14 });
            this.shake = Math.min(1.2, this.shake + (h.radius > 4 ? 0.4 : 0.15));
            this.sfx(h.effect === 'fire' || h.effect === 'shock' ? 'explode' : 'hit');
          }
          h.onTrigger?.();
          if (h.linger) {
            h.lingerT = h.linger;
            h.tick = 0.5;
            h.fill.scale.setScalar(h.radius);
            h.fill.material.opacity = 0.35;
          } else {
            this.scene.remove(h.mesh);
            disposeObj(h.mesh);
            this.hazards.splice(i, 1);
          }
        }
      } else if (h.linger) {
        h.lingerT -= dt;
        h.tick -= dt;
        h.fill.material.opacity = 0.3 * Math.min(1, h.lingerT) + Math.sin(h.t * 6) * 0.04;
        h.outline.material.opacity = 0.4 * Math.min(1, h.lingerT);
        if (Math.random() < dt * 12) {
          const a = Math.random() * Math.PI * 2, r = Math.random() * h.radius;
          this.particles.spawn(h.pos.x + Math.cos(a) * r, 0.1, h.pos.z + Math.sin(a) * r, 0, 1.5, 0, h.color, 0.5, 0.8);
        }
        if (h.tick <= 0) {
          h.tick = 0.5;
          if (this.playerInHazard(h)) this.hurtPlayer(h.lingerDps * 0.5, { dot: true });
        }
        if (h.lingerT <= 0) {
          this.scene.remove(h.mesh);
          disposeObj(h.mesh);
          this.hazards.splice(i, 1);
        }
      }
    }
  }

  /** Molten Vanguard golems caught in an enemy attack (circle at pos). Returns how many were hit. */
  hurtGolems(pos, radius, dmg) {
    let n = 0;
    for (const t of this.taunts || []) {
      if (!t.alive || !t.hurt) continue;
      if (Math.hypot(t.pos.x - pos.x, t.pos.z - pos.z) < radius + t.radius) { t.hurt(dmg); n++; }
    }
    return n;
  }

  poisonBlast(pos, radius, dmg, color = 0x9aff3a) {
    const c = _v1.set(pos.x, 0.8, pos.z).clone();
    this.particles.burst(c, color, 70, { speed: radius * 3, up: 2, size: 0.7, life: 0.8, color2: 0x4a8a1a });
    ringFx(this.fx, c, color, 0.5, radius, 0.4);
    this.shake = Math.min(1.2, this.shake + 0.3);
    this.sfx('explode');
    if (Math.hypot(this.player.pos.x - pos.x, this.player.pos.z - pos.z) < radius + this.player.radius) this.hurtPlayer(dmg, { from: pos, heavy: true });
    this.hurtGolems(pos, radius, dmg);
  }

  // ── pickups ──
  spawnPickup(kind, pos, value) {
    let mesh;
    if (kind === 'gold') {
      mesh = new THREE.Group();
      const coin = new THREE.Mesh(G('cyl', 0.2, 0.2, 0.06, 10), sharedStd(0xffcc33, { emissive: 0x7a5200, metalness: 0.8, roughness: 0.3 }));
      coin.rotation.x = Math.PI / 2;
      mesh.add(coin, makeGlow(0xffcc33, 0.9, 0.5));
    } else {
      const color = kind === 'hp' ? 0xff3a5a : 0x3a8aff;
      mesh = new THREE.Group();
      mesh.add(new THREE.Mesh(G('sphere', 0.25, 10, 8), sharedBasic(color)), makeGlow(color, 1.8, 0.9));
    }
    const a = Math.random() * Math.PI * 2, s = 2 + Math.random() * 4;
    const pk = {
      kind, value, mesh, t: 0, landed: false, homing: false,
      pos: new THREE.Vector3(pos.x, 1.2, pos.z),
      vel: new THREE.Vector3(Math.cos(a) * s, 6 + Math.random() * 4, Math.sin(a) * s),
    };
    mesh.position.copy(pk.pos);
    this.scene.add(mesh);
    this.pickups.push(pk);
  }

  updatePickups(dt) {
    const p = this.player;
    const vacuum = this.state === 'cleared' && this.stateT > 0.6;
    for (let i = this.pickups.length - 1; i >= 0; i--) {
      const pk = this.pickups[i];
      pk.t += dt;
      if (!pk.homing) {
        if (!pk.landed) {
          pk.vel.y -= 25 * dt;
          pk.pos.addScaledVector(pk.vel, dt);
          if (pk.pos.y <= 0.35) { pk.pos.y = 0.35; pk.landed = true; }
        }
        const d = Math.hypot(pk.pos.x - p.pos.x, pk.pos.z - p.pos.z);
        if (this.state !== 'dead' && pk.t > 0.35 && (d < p.magnet || vacuum)) pk.homing = true;
        pk.mesh.position.set(pk.pos.x, pk.pos.y + (pk.landed ? Math.sin(this.time * 4 + i) * 0.1 : 0), pk.pos.z);
      } else {
        const sp = 12 + pk.t * 8;
        _v1.set(p.pos.x - pk.pos.x, 1.0 - pk.pos.y, p.pos.z - pk.pos.z);
        const d = _v1.length();
        if (d < 0.7) {
          this.collect(pk);
          this.scene.remove(pk.mesh);
          this.pickups.splice(i, 1);
          continue;
        }
        pk.pos.addScaledVector(_v1.normalize(), Math.min(d, sp * dt));
        pk.mesh.position.copy(pk.pos);
      }
      pk.mesh.rotation.y += dt * 4;
      if (pk.t > 30 && !pk.homing) { this.scene.remove(pk.mesh); this.pickups.splice(i, 1); }
    }
  }

  collect(pk) {
    const p = this.player;
    if (pk.kind === 'gold') {
      const v = Math.max(1, Math.round(pk.value));
      this.profile.gold += v;
      this.stats.gold += v;
      this.sfx('coin');
    } else if (pk.kind === 'hp') {
      this.healPlayer(p.maxHp * 0.15, false);
      this.sfx('pickup');
    } else {
      p.mana = Math.min(p.maxMana, p.mana + p.maxMana * 0.3);
      this.sfx('pickup');
    }
    this.particles.burst(_v1.set(p.pos.x, 1, p.pos.z), pk.kind === 'gold' ? 0xffcc33 : pk.kind === 'hp' ? 0xff3a5a : 0x3a8aff, 4, { speed: 2, size: 0.3, life: 0.3 });
  }

  // ── ambient ──
  updateAmbient(dt) {
    for (let i = 0; i < this.arena.braziers.length; i++) {
      const b = this.arena.braziers[i];
      if (Math.random() < dt * 25) this.particles.spawn(b.x + (Math.random() - 0.5) * 0.8, b.y, b.z + (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.5, 2.5 + Math.random() * 1.5, (Math.random() - 0.5) * 0.5, this.theme.fire, 0.8, 0.7);
      if (this.brazierLights[i]) this.brazierLights[i].intensity = 40 + Math.sin(this.time * 13 + i * 3) * 6 + Math.random() * 5;
    }
    // drifting soul wisps
    if (Math.random() < dt * 6) {
      const p = this.player.pos;
      this.particles.spawn(p.x + (Math.random() - 0.5) * 40, 0.3, p.z + (Math.random() - 0.5) * 30, (Math.random() - 0.5) * 0.5, 0.6 + Math.random() * 0.6, (Math.random() - 0.5) * 0.5, this.theme.accent, 0.35, 3.5);
    }
    this.arena.runes.rotation.y += dt * 0.05;
    this.world.update(dt);
    // walking into the portal: the mage shrinks away into it
    const p = this.player;
    if (p.vanish > 0) {
      p.vanish = Math.min(1, p.vanish + dt * 0.9);
      const k = p.vanish;
      p.ch.group.scale.setScalar(Math.max(0.001, 1 - k * k));
      p.lift = k * 1.5;
      if (Math.random() < 0.6) this.particles.spawn(p.pos.x + (Math.random() - 0.5), 0.5 + Math.random() * 2, p.pos.z + (Math.random() - 0.5), 0, 2, 0, this.theme.accent, 0.5, 0.8);
    }
  }

  updateCamera(dt) {
    const p = this.player.pos;
    // follows the mage up when lifted (union transformation, leaps)
    const look = _v1.set(p.x + this.aimDir.x * 2.2, this.player.lift * 0.6, p.z + this.aimDir.z * 1.6);
    this.camTarget.lerp(look, 1 - Math.exp(-7 * dt));
    this.camZoom += (this.camZoomTarget - this.camZoom) * Math.min(1, dt * 3);
    this.camera.position.copy(this.camTarget).addScaledVector(CAM_OFFSET, this.camZoom);
    this.camera.position.add(this.vfx.shake.update(dt, this.shake));
    this.shake = Math.max(0, this.shake - dt * 2.5);
    this.camera.lookAt(this.camTarget);
    // hurt vignette
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.5);
    const low = this.player.hp / this.player.maxHp < 0.3 && this.state !== 'dead' ? 0.35 + Math.sin(this.time * 6) * 0.15 : 0;
    this.vignette.style.opacity = String(Math.max(this.hurtFlash, low));
  }

  updateTexts(dt) {
    for (let i = this.texts.length - 1; i >= 0; i--) {
      const t = this.texts[i];
      t.t += dt;
      if (t.t >= t.life) {
        t.el.remove();
        this.texts.splice(i, 1);
        continue;
      }
      t.pos.y += t.vy * dt;
      t.vy *= 0.94;
      const v = _v2.copy(t.pos).project(this.camera);
      const x = (v.x * 0.5 + 0.5) * this.w;
      const y = (-v.y * 0.5 + 0.5) * this.h;
      const sc = t.t < 0.1 ? 0.6 + t.t * 5 : 1;
      t.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${sc})`;
      t.el.style.opacity = String(1 - Math.max(0, (t.t - 0.5) / 0.4));
    }
  }

  // ════════════════════ HUD ════════════════════
  pushHud() {
    const p = this.player;
    const pr = this.profile;
    const g = book(pr);
    const slots = loadout(pr).map((lid, i) => {
      const s = this.union.skill(i) || (lid && SKILLS[lid]);
      if (!s) return null;
      const id = s.id;
      const rank = skillRank(pr, id);
      const total = s.cd * p.cdMult * (1 - 0.06 * (rank - 1));
      return { id, name: s.name, icon: s.icon, element: s.element, ult: s.ult, union: !!s.union, cd: Math.max(0, p.cds[id] || 0), total, mana: s.mana, afford: p.mana >= s.mana, rank };
    });
    const b = this.boss;
    this.cb.onHud?.({
      hp: Math.max(0, p.hp), maxHp: p.maxHp, mana: p.mana, maxMana: p.maxMana,
      hlevel: pr.hero.level, hxp: pr.hero.xp, hxpNeed: heroXpNeed(pr.hero.level), hpoints: pr.hero.points,
      gold: pr.gold, glevel: g.level, xp: g.xp, xpNeed: xpNeed(g.level), sp: g.sp, element: pr.active, stars: g.stars,
      level: this.level, mode: this.mode, killed: this.killed, toKill: this.info.toKill,
      bossLevel: this.info.bossLevel,
      task: this.world.hudTask?.() ?? null,
      boss: b && b.alive ? { name: b.name, title: b.title, hp: b.hp, maxHp: b.maxHp, mini: b.mini, phase2: b.phase2 } : null,
      slots, union: this.union.hud(), items: { ...pr.items }, dash: Math.max(0, p.dashCd) / DASH_CD,
      shield: p.shield ? p.shield.time : 0, storm: p.storm ? p.storm.time : 0, timeStop: Math.max(0, this.timeStopT),
      theme: this.theme.name, state: this.state,
    });
  }
}
