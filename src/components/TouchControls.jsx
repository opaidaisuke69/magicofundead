import { useEffect, useRef, useState } from 'react';
import { ELEMENTS } from '../data';

/*
 * On-screen controls for phones / tablets.
 *  bottom-left : fixed joystick; potions + Grimoire Union in a small row above it
 *  bottom-right: ATTACK (hold = basic combo), DASH right under it, and 4 skills in an arc
 *                around ATTACK. The ⇅ button scrolls the arc to skills 5-8 and back.
 * Skills: tap = cast where the mage faces (the joystick direction).
 *         press + drag = aim (the footprint shows on the ground), release = cast there;
 *         release over the ✕ that appears while aiming to cancel.
 */

const STICK_R = 50; // px: knob travel
const DEAD = 0.18;

const ATTACK = { x: 84, y: 128 }; // attack-button centre, measured from the bottom-right corner
const DASH = { x: 84, y: 42 };
const ARC_R = 90;
const ARC_ANGLES = [195, 155, 115, 75]; // 0° = right, 90° = up
const PAGE_BTN = [232, 92]; // angle, radius
const STICK = { x: 104, y: 98 }; // joystick centre, from the bottom-left corner
const UTIL_Y = 212; // potions / union row (bottom-left)
const AIM_R = 72; // px of drag for full range
const AIM_DEAD = 12; // px before a press turns into an aim
const CANCEL = { x: 150, y: 300 }; // cancel spot shown while aiming

const vibrate = (ms) => { try { navigator.vibrate?.(ms); } catch { /* unsupported */ } };
const arcPos = (a, r) => {
  const rad = (a * Math.PI) / 180;
  return { '--x': ATTACK.x - Math.cos(rad) * r, '--y': ATTACK.y + Math.sin(rad) * r };
};

function useLayoutScale() {
  const calc = () => {
    const h = window.innerHeight, w = window.innerWidth;
    if (h > w) return { s: Math.max(0.75, Math.min(1.05, w / 410)), portrait: true };
    // landscape phones are ~360-430 px tall
    return { s: Math.max(0.72, Math.min(1.15, Math.min(h / 420, w / 760))), portrait: false };
  };
  const [s, setS] = useState(calc);
  useEffect(() => {
    const on = () => setS(calc());
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => { window.removeEventListener('resize', on); window.removeEventListener('orientationchange', on); };
  }, []);
  return s;
}

/** Press feedback without a React render. */
const press = (el, on) => el?.classList.toggle('pressed', on);
const capture = (el, id) => { try { el.setPointerCapture(id); } catch { /* pointer already gone */ } };

export default function TouchControls({ engineRef, hud }) {
  const { s: scale, portrait } = useLayoutScale();
  const [page, setPage] = useState(0);
  const baseRef = useRef(null);
  const knobRef = useRef(null);
  const stick = useRef({ id: null });
  const attackId = useRef(null);
  const aim = useRef(null); // { id, slot, cx, cy, el }
  const cancelRef = useRef(null);
  const [aimingSlot, setAimingSlot] = useState(0);

  // ── joystick (fixed base: the thumb drags the knob from the base centre) ──
  const stickCentre = () => {
    const r = baseRef.current.getBoundingClientRect();
    return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 };
  };
  const stickUpdate = (e) => {
    const { cx, cy } = stick.current;
    const R = STICK_R * scale;
    let dx = e.clientX - cx, dy = e.clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > R) { dx *= R / d; dy *= R / d; }
    knobRef.current.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    if (Math.hypot(dx, dy) / R < DEAD) engineRef.current?.setStick(0, 0);
    else engineRef.current?.setStick(dx / R, dy / R);
  };
  const stickDown = (e) => {
    if (stick.current.id !== null) return;
    e.preventDefault();
    capture(e.currentTarget, e.pointerId);
    stick.current = { id: e.pointerId, ...stickCentre() };
    baseRef.current.classList.add('active');
    stickUpdate(e);
  };
  const stickMove = (e) => {
    if (e.pointerId !== stick.current.id) return;
    e.preventDefault();
    stickUpdate(e);
  };
  const stickUp = (e) => {
    if (e.pointerId !== stick.current.id) return;
    stick.current.id = null;
    baseRef.current.classList.remove('active');
    knobRef.current.style.transform = 'translate(-50%, -50%)';
    engineRef.current?.setStick(0, 0);
  };

  // ── attack (hold) ──
  const attackDown = (e) => {
    e.preventDefault();
    capture(e.currentTarget, e.pointerId);
    attackId.current = e.pointerId;
    press(e.currentTarget, true);
    engineRef.current?.setAttack(true);
    vibrate(8);
  };
  const attackUp = (e) => {
    if (e.pointerId !== attackId.current) return;
    attackId.current = null;
    press(e.currentTarget, false);
    engineRef.current?.setAttack(false);
  };

  // ── tap buttons ──
  const tap = (fn, buzz = 12) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    press(e.currentTarget, true);
    const el = e.currentTarget;
    setTimeout(() => press(el, false), 110);
    vibrate(buzz);
    const eng = engineRef.current;
    if (eng) fn(eng);
  };

  // ── skills: press, optionally drag to aim, release to cast ──
  const skillDown = (slot) => (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (aim.current) return; // one aimed skill at a time
    const el = e.currentTarget;
    capture(el, e.pointerId);
    const r = el.getBoundingClientRect();
    aim.current = { id: e.pointerId, slot, cx: r.left + r.width / 2, cy: r.top + r.height / 2, el, moved: false };
    press(el, true);
    vibrate(10);
    engineRef.current?.beginTouchAim(slot);
  };
  const overCancel = (x, y) => {
    const c = cancelRef.current?.getBoundingClientRect();
    if (!c) return false;
    const pad = 10;
    return x > c.left - pad && x < c.right + pad && y > c.top - pad && y < c.bottom + pad;
  };
  const skillMove = (e) => {
    const a = aim.current;
    if (!a || e.pointerId !== a.id) return;
    e.preventDefault();
    const dx = e.clientX - a.cx, dy = e.clientY - a.cy;
    const d = Math.hypot(dx, dy);
    if (!a.moved && d < AIM_DEAD * scale) return;
    if (!a.moved) { a.moved = true; setAimingSlot(a.slot); }
    const cancel = overCancel(e.clientX, e.clientY);
    cancelRef.current?.classList.toggle('hot', cancel);
    engineRef.current?.setTouchAim(dx, dy, Math.min(1, d / (AIM_R * scale)), cancel);
  };
  const skillUp = (e) => {
    const a = aim.current;
    if (!a || e.pointerId !== a.id) return;
    aim.current = null;
    press(a.el, false);
    setAimingSlot(0);
    engineRef.current?.endTouchAim(e.type !== 'pointercancel');
  };

  // release everything if the controls unmount mid-press (pause, level end)
  useEffect(() => () => {
    engineRef.current?.setStick(0, 0);
    engineRef.current?.setAttack(false);
    engineRef.current?.endTouchAim(false);
  }, [engineRef]);

  if (!hud) return null;
  const primary = hud.slots[0];
  const u = hud.union;
  const unionReady = u && !u.active && u.gauge >= 1;
  const hasPage2 = hud.slots.slice(5, 9).some(Boolean);
  const pg = hasPage2 ? page : 0;
  const flip = () => { if (aim.current) return; setPage((p) => 1 - p); vibrate(10); };

  const skillBtn = (i) => {
    const slot = pg * 4 + i + 1;
    const s = hud.slots[slot];
    const pos = arcPos(ARC_ANGLES[i], ARC_R);
    if (!s) return <div key={`e${slot}`} className="tbtn skill blank" style={pos} />;
    const cdPct = s.cd > 0 ? (s.cd / s.total) * 100 : 0;
    const ready = s.cd <= 0 && s.afford;
    return (
      <button key={slot}
        className={`tbtn skill ${s.ult ? 'ult' : ''} ${s.union ? 'union' : ''} ${ready ? 'ready' : ''} ${!s.afford ? 'nomana' : ''}`}
        style={{ ...pos, '--el': ELEMENTS[s.element].css, '--cd': `${cdPct}%` }}
        onPointerDown={skillDown(slot)} onPointerMove={skillMove} onPointerUp={skillUp} onPointerCancel={skillUp}>
        <span className="tb-icon">{s.icon}</span>
        {s.cd > 0 && <span className="tb-cd">{s.total > 1 ? s.cd.toFixed(s.cd < 1 ? 1 : 0) : ''}</span>}
        <span className="tb-key">{slot}</span>
      </button>
    );
  };

  return (
    <div className={`touch-ui ${portrait ? 'portrait' : ''}`} style={{ '--ts': scale }} onContextMenu={(e) => e.preventDefault()}>
      {/* ── left: fixed joystick + potions / union ── */}
      <div className="stick-zone" style={{ '--sx': STICK.x, '--sy': STICK.y }}
        onPointerDown={stickDown} onPointerMove={stickMove} onPointerUp={stickUp} onPointerCancel={stickUp}>
        <div className="stick-base" ref={baseRef}>
          <div className="stick-knob" ref={knobRef} />
        </div>
      </div>

      <div className="tleft" style={{ '--uy': UTIL_Y }}>
        <button className={`tpot ${hud.items.hp ? '' : 'off'}`} onPointerDown={tap((eng) => eng.usePotion('hp'))}>
          <span>🧪</span><b>{hud.items.hp || 0}</b>
        </button>
        <button className={`tpot ${hud.items.mp ? '' : 'off'}`} onPointerDown={tap((eng) => eng.usePotion('mp'))}>
          <span>🫙</span><b>{hud.items.mp || 0}</b>
        </button>
        {u && (
          <button className={`tpot unionbtn ${unionReady ? 'ready' : ''} ${u.active ? 'active' : ''}`}
            style={{ '--fill': `${(u.active ? u.t / u.dur : u.gauge) * 100}%` }}
            onPointerDown={tap((eng) => eng.union.start(), 30)}>
            <span>{u.icon}</span>
            <b>{u.active ? `${Math.ceil(u.t)}s` : unionReady ? 'GO' : `${Math.floor(u.gauge * 100)}%`}</b>
          </button>
        )}
      </div>

      {/* ── right: attack, 4 skills, page scroll, dash underneath ── */}
      <div className="tcluster">
        {[0, 1, 2, 3].map(skillBtn)}

        {aimingSlot > 0 && (
          <div className="tcancel" ref={cancelRef} style={{ '--x': CANCEL.x, '--y': CANCEL.y }}>✕<small>cancel</small></div>
        )}

        {hasPage2 && (
          <button className="tbtn pagebtn" style={arcPos(...PAGE_BTN)} onPointerDown={tap(flip, 10)} aria-label="More skills">
            <span className="tb-pg">⇅</span>
            <span className="tb-dots"><i className={pg === 0 ? 'on' : ''} /><i className={pg === 1 ? 'on' : ''} /></span>
          </button>
        )}

        <button className={`tbtn attack ${primary ? '' : 'empty'}`}
          style={{ '--x': ATTACK.x, '--y': ATTACK.y, '--el': primary ? ELEMENTS[primary.element].css : '#888' }}
          onPointerDown={attackDown} onPointerUp={attackUp} onPointerCancel={attackUp}>
          <span className="tb-icon">{primary?.icon || '✦'}</span>
        </button>

        <button className={`tbtn dash ${hud.dash > 0 ? 'cooling' : ''}`} style={{ '--x': DASH.x, '--y': DASH.y }}
          onPointerDown={tap((eng) => eng.dash(), 15)}>
          <span className="tb-icon">💨</span>
        </button>
      </div>
    </div>
  );
}
