import * as THREE from 'three';
import { G } from './fx';
import { energyDiscMaterial } from '../shaders/EnergyMaterials';
import { FIRE_UNION } from './fire/fireUnion';
import { WATER_UNION } from './water/waterUnion';

/*
 * GRIMOIRE UNION (Dive): the grimoire merges into the mage for 60 seconds.
 *   - a transformation sequence turns the mage into the element's form (def.intro)
 *   - the form is drawn every frame while it lasts (def.tick) and reverts at the end (def.outro)
 *   - big passive buffs + a damaging aura
 *   - keys 1–8 become eight union skills, the basic attack becomes the form's own combo (def.basic)
 * The Union gauge fills by banishing the undead; press F when it is full.
 * Fire (Phoenix Sovereign) and Water (Tidal Valkyrie) have union forms.
 */

export const UNION_KEY = 'f';
export const GAUGE_PER_KILL = 0.08;
export const GAUGE_PER_BOSS = 0.5;
const OUTRO = 0.6;

export const UNIONS = { fire: FIRE_UNION, water: WATER_UNION };

export class Union {
  constructor(g) {
    this.g = g;
    this.gauge = 0;
    this.active = false;
    this.t = 0;
    this.def = null;
    this.vis = null;
    this.tick = 0;
    this.emitAcc = 0;
    this.outroT = 0;
  }

  /** The equipped grimoire has a union form. */
  get available() { return !!UNIONS[this.g.profile.active]; }

  addGauge(k) {
    if (!this.available || this.active) return;
    const was = this.gauge >= 1;
    this.gauge = Math.min(1, this.gauge + k);
    if (!was && this.gauge >= 1) this.g.toast(`${UNIONS[this.g.profile.active].icon} Grimoire Union ready — press F`, 'boss');
  }

  modStats(st) {
    if (!this.active) return;
    const d = this.def;
    st.dmgMult *= d.dmgMul;
    st.speed *= d.speedMul;
    st.regen += d.regen;
    st.cdMult *= d.cdMul;
    if (d.armorMul) st.armor = (st.armor ?? 1) * d.armorMul;
  }

  /** Union skill replacing slots 1–8 while active. */
  skill(slot) { return this.active && slot >= 1 && slot <= this.def.skills.length ? this.def.skills[slot - 1] : null; }

  start() {
    const g = this.g, p = g.player;
    if (this.active || !this.available || this.gauge < 1) return false;
    if ((g.state !== 'playing' && g.state !== 'intro') || p.hp <= 0 || p.lockT > 0) return false;
    if (this.outroT > 0) this.finishOutro();
    const def = this.def = UNIONS[g.profile.active];
    this.active = true;
    this.t = def.duration + (def.introDur || 0);
    this.gauge = 0;
    for (const s of def.skills) p.cds[s.id] = 0;
    g.queuedCast = null;
    g.refreshGrimoire();
    p.mana = p.maxMana;
    this.baseLight = g.playerLight.intensity;

    // burning sigil under the feet (grows during the transformation)
    const mat = energyDiscMaterial({ color: def.color, edge: def.hot, intensity: 0.9, edgeIntensity: 2.4, spin: 0.5, speed: 0.8, opacity: 0.55 });
    const disc = new THREE.Mesh(G('circle', 1, 48), mat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.y = 0.06;
    disc.scale.setScalar(0.01);
    disc.renderOrder = 1;
    g.scene.add(disc);
    this.vis = { disc, mat };
    def.intro(g, this);
    return true;
  }

  end(quiet = false) {
    if (!this.active) return;
    const g = this.g, p = g.player;
    this.active = false;
    if (quiet) { this.finishOutro(); return; }
    this.outroT = OUTRO;
    this.def.outro(g, this);
    p.ch.extras.book?.emerge();
    g.refreshGrimoire();
    g.toast('The union fades — your grimoire returns to your hand.', 'info');
  }

  finishOutro() {
    const g = this.g, p = g.player;
    this.outroT = 0;
    if (this.vis) {
      g.scene.remove(this.vis.disc);
      this.vis.mat.dispose();
      this.vis = null;
    }
    this.def?.cleanup?.(g, this);
    this.form = null;
    if (p.burning?.reqs.has('union')) p.burning.release('union', 0.01);
    p.hover = 0;
    p.lift = 0;
    g.playerLight.intensity = this.baseLight ?? g.playerLight.intensity;
  }

  update(dt) {
    const g = this.g, p = g.player;
    if (!this.active) {
      if (this.outroT > 0) {
        this.outroT -= dt;
        const k = Math.max(0, this.outroT / OUTRO);
        this.def.tick(g, dt, this, k);
        if (this.vis) {
          this.vis.disc.position.set(p.pos.x, 0.06, p.pos.z);
          this.vis.mat.userData.uOpacity.value = 0.55 * k;
        }
        if (this.outroT <= 0) this.finishOutro();
      }
      return;
    }
    const d = this.def;
    if (g.state === 'dead' || p.hp <= 0) { this.end(); return; }
    this.t -= dt;
    if (this.t <= 0) { this.end(); return; }

    // burning aura
    this.tick -= dt;
    if (this.tick <= 0) {
      this.tick = 0.25;
      const r = d.aura.radius;
      for (const e of g.enemies) {
        if (!e.alive || e.spawnT > 0) continue;
        if (Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z) < r + e.radius) {
          g.damageEnemy(e, d.aura.dps * 0.25 * p.dmgMult, { element: d.element || 'fire', burn: d.aura.burn, slow: d.aura.slow, dot: true });
        }
      }
    }

    const fading = this.t < 3 ? 0.5 + 0.5 * Math.sin(this.t * 14) : 1;
    const { disc, mat } = this.vis;
    disc.position.set(p.pos.x, 0.06, p.pos.z);
    if (p.lockT <= 0) disc.scale.setScalar(d.aura.radius);
    mat.userData.uOpacity.value = 0.55 * fading;
    d.tick(g, dt, this, fading);
    g.playerLight.intensity = this.baseLight * (1 + 0.4 * fading);
  }

  /** HUD snapshot. */
  hud() {
    if (!this.available && !this.active) return null;
    const d = this.def && this.active ? this.def : UNIONS[this.g.profile.active];
    return { name: d.name, icon: d.icon, gauge: this.gauge, active: this.active, t: Math.min(d.duration, Math.max(0, this.t)), dur: d.duration };
  }

  dispose() { this.end(true); }
}
