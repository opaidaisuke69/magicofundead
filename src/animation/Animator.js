import * as THREE from 'three';

/**
 * Animation state machine on top of THREE.AnimationMixer.
 *
 * State definition:
 *   {
 *     clip: 'Idle'                 single clip, or
 *     clips: ['Idle', 'Run', ...]  a blend space (weights via setBlend)
 *     layer: 'base' | 'upper'      upper = spine/arms only, plays over base locomotion
 *     loop: true                   false = play once
 *     speed: 1                     clip time scale
 *     fade: 0.2                    crossfade seconds when entering
 *     endAt: 1                     normalized time where a one-shot counts as finished
 *     events: [{ at: 0.4, name: 'hit', flush: false }]  normalized time; flush = still fire if interrupted
 *     next: 'idle'                 state to enter when a one-shot ends (base layer)
 *     fullBody: false              entering it cancels the upper layer
 *   }
 *
 * Layering (layered: true) uses masked clip variants: while an upper-body action plays
 * with weight w, each base clip fades from its full version to its legs-only twin
 * (kept time-synced), so the legs keep running while the arms cast.
 *
 * All timing is driven by update(dt) with game time, so pause / slow-mo / hitstop apply.
 */
export class Animator {
  constructor(root, clips, states, { layered = false } = {}) {
    this.root = root;
    this.clips = clips;
    this.states = states;
    this.layered = layered;
    this.mixer = new THREE.AnimationMixer(root);
    this.actions = new Map();
    this.base = null;
    this.upper = null;
    this.wu = 0; // upper layer weight
    this.upperFade = 0.1;
    this.freezeT = 0;
    this.onEvent = null; // (eventName, stateName) => void
    this.hold = null;    // pinned bone pose (e.g. the arm that carries the grimoire)
    this.holdW = 0;
  }

  /**
   * Pin some bones (e.g. the left arm) to a pose sampled from a clip, over whatever plays.
   * Applied after the mixer each frame; fades out during full-body states (dodge, death…).
   */
  holdPose(clipName, boneNames, t = 0) {
    const clip = this.clips.get(clipName);
    this.hold = [];
    for (const n of boneNames) {
      const b = this.root.getObjectByName(n);
      const tr = clip.tracks.find((x) => x.name === `${n}.quaternion`);
      if (!b || !tr) continue;
      const q = new THREE.Quaternion().fromArray(tr.createInterpolant().evaluate(Math.min(t, clip.duration)));
      this.hold.push({ b, q });
    }
    this.holdW = 1;
  }

  has(name) { return !!this.states[name]; }
  get state() { return this.base?.name ?? null; }
  get upperState() { return this.upper && !this.upper.ended ? this.upper.name : null; }

  _action(clipName, mask) {
    const key = `${clipName}|${mask}`;
    let a = this.actions.get(key);
    if (!a) {
      a = this.mixer.clipAction(this.clips.get(clipName, mask));
      this.actions.set(key, a);
    }
    return a;
  }

  _timeScale(def, opts, clipName) {
    const dur = this.clips.duration(clipName);
    let ts = (def.speed ?? 1) * (opts.speed ?? 1);
    if (opts.duration) ts = (dur * (def.endAt ?? 1)) / opts.duration;
    if (opts.syncEvent) {
      // scale so the named event happens exactly `seconds` from now (frame-accurate sync with gameplay)
      const [evName, seconds] = opts.syncEvent;
      const ev = def.events?.find((e) => e.name === evName);
      if (ev && seconds > 0) ts = (ev.at * dur) / seconds;
    }
    return ts;
  }

  _start(a, def, ts) {
    a.reset();
    a.setLoop(def.loop === false ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
    a.clampWhenFinished = true;
    a.timeScale = ts;
    a.weight = 1;
    a.play();
  }

  /** Enter a state. Returns false if unknown. */
  play(name, opts = {}) {
    const def = this.states[name];
    if (!def) return false;
    if (def.layer === 'upper') return this.playUpper(name, opts);
    if (this.base && this.base.name === name && !opts.restart) {
      if (opts.onEvent) this.base.opts.onEvent = opts.onEvent;
      return true;
    }
    if (def.fullBody) this.stopUpper();
    this._flush(this.base);

    const fade = opts.fade ?? def.fade ?? 0.2;
    const names = def.clips || [def.clip];
    const ts = this._timeScale(def, opts, names[0]);
    const lead = this.clips.duration(names[0]) || 1;
    const entries = names.map((c, i) => ({
      clip: c,
      a: this._action(c, 'full'),
      twin: this.layered ? this._action(c, 'lower') : null,
      w: def.clips ? (i === 0 ? 1 : 0) : 1,
      ratio: this.clips.duration(c) / lead, // blend clips advance in phase (normalized time)
    }));
    const prev = this.base;
    const reused = new Set(entries.flatMap((e) => [e.a, e.twin]));
    for (const e of entries) {
      this._start(e.a, def, ts * e.ratio);
      if (e.twin) this._start(e.twin, def, ts * e.ratio);
    }
    if (prev && fade > 0) {
      const single = !def.clips && !prev.def.clips && prev.entries[0].a !== entries[0].a;
      if (single) {
        prev.entries[0].a.crossFadeTo(entries[0].a, fade, false);
        if (prev.entries[0].twin) prev.entries[0].twin.crossFadeTo(entries[0].twin, fade, false);
      } else {
        for (const pe of prev.entries) for (const old of [pe.a, pe.twin]) if (old && !reused.has(old)) old.fadeOut(fade);
        for (const e of entries) { e.a.fadeIn(fade); e.twin?.fadeIn(fade); }
      }
    } else if (prev) {
      for (const pe of prev.entries) for (const old of [pe.a, pe.twin]) if (old && !reused.has(old)) old.stop();
    }
    this.base = { name, def, entries, opts, fired: new Set(), ended: false };
    return true;
  }

  /** Play an upper-body action over the current base state. */
  playUpper(name, opts = {}) {
    const def = this.states[name];
    if (!def) return false;
    if (!this.layered) {
      // single-layer characters: play full body, then return to the previous base state
      const back = this.base?.def.layer !== 'upper' ? this.base?.name : null;
      return this.play(name, { ...opts, restart: true, next: opts.next ?? back });
    }
    const prev = this.upper;
    this._flush(prev);
    const a = this._action(def.clip, 'upper');
    const ts = this._timeScale(def, opts, def.clip);
    this._start(a, def, ts);
    if (prev && !prev.ended && prev.a !== a) prev.a.crossFadeTo(a, opts.fade ?? def.fade ?? 0.08, false);
    else if (prev && prev.a !== a) prev.a.stop();
    this.upper = { name, def, a, opts, fired: new Set(), ended: false };
    return true;
  }

  /** Fade out the upper layer (fires pending flush events, e.g. a spell release). */
  stopUpper() {
    if (!this.upper || this.upper.ended) return;
    this._flush(this.upper);
    this.upper.ended = true;
  }

  /** Weights for a blend-space base state, e.g. { Idle: 0.2, Running_A: 0.8 }. */
  setBlend(weights) {
    if (!this.base?.def.clips) return;
    for (const e of this.base.entries) e.w = weights[e.clip] ?? 0;
  }

  /** Time scale for the current base state (e.g. match locomotion speed). */
  setSpeed(ts) {
    if (!this.base) return;
    for (const e of this.base.entries) {
      e.a.timeScale = ts * e.ratio;
      if (e.twin) e.twin.timeScale = ts * e.ratio;
    }
  }

  /** Hitstop: freeze this character's pose for `sec` of game time. */
  freeze(sec) {
    this.freezeT = Math.max(this.freezeT, sec);
    this.mixer.timeScale = 0;
  }

  _flush(st) {
    if (!st || st.ended) return;
    for (const ev of st.def.events || []) {
      if (ev.flush && !st.fired.has(ev.name)) { st.fired.add(ev.name); this._emit(st, ev.name); }
    }
  }

  _emit(st, evName) {
    st.opts.onEvent?.(evName, st.name);
    this.onEvent?.(evName, st.name);
  }

  _lead(st) { return st.entries ? st.entries[0].a : st.a; }

  _events(st, t0) {
    if (!st || st.ended) return;
    const a = this._lead(st);
    const dur = a.getClip().duration;
    const t1 = a.time;
    const once = st.def.loop === false;
    const wrapped = !once && t1 < t0;
    for (const ev of st.def.events || []) {
      const at = ev.at * dur;
      let hit;
      if (once) hit = at <= t1 && !st.fired.has(ev.name);
      else hit = wrapped ? at > t0 || at <= t1 : at > t0 && at <= t1;
      if (hit) { st.fired.add(ev.name); this._emit(st, ev.name); }
    }
    if (once && t1 >= dur * (st.def.endAt ?? 1) - 1e-4) {
      st.ended = true;
      this._emit(st, 'end');
      if (st === this.base) {
        const next = st.opts.next ?? st.def.next;
        if (next && this.base === st) this.play(next, { fade: st.def.exitFade ?? 0.2 });
      }
    }
  }

  update(dt) {
    if (!(dt > 0)) return; // negative/zero steps would rewind one-shots (three pauses them at t=0)
    if (this.freezeT > 0) {
      this.freezeT -= dt;
      if (this.freezeT > 0) return;
      this.mixer.timeScale = 1;
    }
    // upper layer weight
    if (this.layered) {
      const target = this.upper && !this.upper.ended ? 1 : 0;
      const step = dt / this.upperFade;
      if (target > this.wu) this.wu = Math.min(1, this.wu + step);
      else if (target < this.wu) this.wu = Math.max(0, this.wu - step);
      if (this.upper && this.upper.ended && this.wu === 0) { this.upper.a.stop(); this.upper = null; }
    }
    const wu = this.layered ? this.wu : 0;
    if (this.base) {
      // keep blend clips phase-locked to the lead clip
      if (this.base.def.clips) {
        const lead = this.base.entries[0];
        const ld = lead.a.getClip().duration;
        for (let i = 1; i < this.base.entries.length; i++) {
          const e = this.base.entries[i];
          e.a.time = (lead.a.time / ld) * e.a.getClip().duration;
        }
      }
      for (const e of this.base.entries) {
        e.a.weight = e.w * (1 - wu);
        if (e.twin) { e.twin.weight = e.w * wu; e.twin.time = e.a.time; }
      }
    }
    if (this.upper) this.upper.a.weight = wu;

    const bt0 = this.base ? this._lead(this.base).time : 0;
    const ut0 = this.upper ? this.upper.a.time : 0;
    this.mixer.update(dt);
    if (this.hold) {
      const target = this.base?.def.fullBody || this.holdOff ? 0 : 1; // holdOff: e.g. the Water Valkyrie's shield arm
      this.holdW += Math.max(-dt * 8, Math.min(dt * 8, target - this.holdW));
      if (this.holdW > 0) for (const h of this.hold) h.b.quaternion.slerp(h.q, this.holdW);
    }
    const up = this.upper;
    this._events(this.base, bt0);
    if (up && up === this.upper) this._events(up, ut0);
  }

  dispose() {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.root);
  }
}
