import { useEffect, useRef, useState, useCallback } from 'react';
import { Engine } from '../game/Engine';
import { Assets } from '../assets/AssetLoader';
import HUD from './HUD';
import TouchControls from './TouchControls';
import Grimoire from './Grimoire';
import Character from './Character';
import { sfx } from '../game/sfx';
import { GRAPHICS, PRESETS, setGraphics, presetKey } from '../vfx/Quality';

let toastId = 0;

const coarse = () => typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
const canFullscreen = () => typeof document !== 'undefined' && !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);

/** Phones/tablets: fullscreen + landscape lock where the browser allows it (Android Chrome). */
async function goFullscreen() {
  const el = document.documentElement;
  try {
    if (!document.fullscreenElement) await (el.requestFullscreen?.({ navigationUI: 'hide' }) ?? el.webkitRequestFullscreen?.());
    await screen.orientation?.lock?.('landscape');
  } catch { /* not allowed here (iOS Safari): play in the browser */ }
}

function useTouchMode() {
  const [touch, setTouch] = useState(coarse);
  useEffect(() => {
    // a touchscreen laptop starts in mouse mode and switches on its first real touch
    const on = (e) => { if (e.pointerType === 'touch') setTouch(true); };
    window.addEventListener('pointerdown', on, true);
    return () => window.removeEventListener('pointerdown', on, true);
  }, []);
  return touch;
}

function usePortrait() {
  const q = () => typeof window !== 'undefined' && window.innerHeight > window.innerWidth;
  const [p, setP] = useState(q);
  useEffect(() => {
    const on = () => setP(q());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return p;
}

export default function Game({ profile, run, onComplete, onDeath, onQuit }) {
  const mountRef = useRef(null);
  const engineRef = useRef(null);
  const [hud, setHud] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [banner, setBanner] = useState(null);
  const [ult, setUlt] = useState(null);
  const [paused, setPaused] = useState(false);
  const [pauseTab, setPauseTab] = useState('grimoire');
  const [confirmQuit, setConfirmQuit] = useState(false);
  const pausedAt = useRef(0);
  const [, force] = useState(0);
  const [ready, setReady] = useState(Assets.ready);
  const [progress, setProgress] = useState(0);
  const [loadError, setLoadError] = useState(null);
  const touch = useTouchMode();
  const portrait = usePortrait();
  const [portraitOk, setPortraitOk] = useState(false);
  const cbRef = useRef({ onComplete, onDeath });
  cbRef.current = { onComplete, onDeath };

  useEffect(() => {
    if (ready) return;
    let live = true;
    Assets.load((k) => live && setProgress(k))
      .then(() => live && setReady(true))
      .catch((err) => { console.error(err); if (live) setLoadError(String(err.message || err)); });
    return () => { live = false; };
  }, [ready]);

  useEffect(() => {
    if (!ready) return undefined;
    const engine = new Engine(mountRef.current, {
      profile: structuredClone(profile),
      mode: run.mode,
      level: run.level,
      cb: {
        onHud: setHud,
        onToast: (text, kind) => {
          const id = ++toastId;
          setToasts((t) => [...t.slice(-4), { id, text, kind }]);
          setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
        },
        onBanner: (b) => {
          const id = ++toastId;
          setBanner({ ...b, id });
          setTimeout(() => setBanner((cur) => (cur && cur.id === id ? null : cur)), 3200);
        },
        onUltimate: (u) => {
          const id = ++toastId;
          setUlt({ ...u, id });
          setTimeout(() => setUlt((cur) => (cur && cur.id === id ? null : cur)), 2000);
        },
        onPauseToggle: () => setPaused((v) => !v),
        onGraphics: () => force((n) => n + 1),
        onComplete: (p, stats) => cbRef.current.onComplete(p, stats),
        onDeath: (p, stats) => cbRef.current.onDeath(p, stats),
      },
    });
    engineRef.current = engine;
    return () => { engine.dispose(); engineRef.current = null; };
    // a new engine per level (run.key)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run.key, ready]);

  useEffect(() => {
    engineRef.current?.setPaused(paused);
    pausedAt.current = performance.now();
    setConfirmQuit(false);
  }, [paused]);
  // ignore taps for a moment after the pause menu opens (a stray release must not hit a button)
  const settled = () => performance.now() - pausedAt.current > 400;
  useEffect(() => { if (touch && engineRef.current) engineRef.current.autoAim = true; }, [touch, ready, run.key]);

  const changeLive = useCallback((fn) => {
    const e = engineRef.current;
    if (!e) return;
    fn(e.profile);
    e.refreshGrimoire();
    e.pushHud();
    force((n) => n + 1);
  }, []);

  return (
    <div className={`game-root ${touch ? 'touch' : ''}`}>
      <div className="game-mount" ref={mountRef} />
      {!ready && (
        <div className="loading-screen">
          <div className="loading-title">{loadError ? 'The summoning failed' : 'Summoning the dead…'}</div>
          {loadError ? <div className="loading-error">{loadError}</div> : (
            <div className="loading-bar"><div style={{ width: `${Math.round(progress * 100)}%` }} /></div>
          )}
        </div>
      )}
      <HUD hud={hud} toasts={toasts} banner={banner} ult={ult} touch={touch}
        onPause={() => { sfx.play('click'); setPaused(true); }}
        onFullscreen={touch && canFullscreen() ? goFullscreen : null} />
      {touch && ready && !paused && hud && hud.state !== 'dead' && <TouchControls engineRef={engineRef} hud={hud} />}
      {touch && portrait && !portraitOk && ready && (
        <div className="rotate-hint">
          <div className="rotate-phone">📱</div>
          <div className="rotate-title">Turn your phone sideways</div>
          <div className="rotate-sub">Magic of Undead plays best in landscape.</div>
          <div className="rotate-actions">
            {canFullscreen() && <button className="btn primary" onClick={goFullscreen}>⛶ Fullscreen landscape</button>}
            <button className="btn" onClick={() => setPortraitOk(true)}>Play in portrait</button>
          </div>
        </div>
      )}
      {paused && engineRef.current && (
        <div className="modal-back">
          <div className="pause-panel">
            <div className="pause-head">
              <h1>Paused</h1>
              <div className="pause-actions">
                <button className="btn primary" onClick={() => { if (!settled()) return; sfx.play('click'); setPaused(false); }}>▶ Resume</button>
                <button className="btn" onClick={() => { const m = !sfx.isMuted(); sfx.setMuted(m); force((n) => n + 1); }}>
                  {sfx.isMuted() ? '🔇 Sound off' : '🔊 Sound on'}
                </button>
                <button className="btn danger" onClick={() => {
                  if (!settled()) return;
                  sfx.play('click');
                  if (!confirmQuit) { setConfirmQuit(true); setTimeout(() => setConfirmQuit(false), 3000); return; }
                  onQuit(engineRef.current.profile);
                }}>{confirmQuit ? '⚠ Tap again to abandon' : '⟵ Abandon level'}</button>
              </div>
            </div>
            <div className="gfx-row">
              <span className="gfx-label">Graphics</span>
              <div className="seg">
                {[['auto', { label: 'Auto' }], ...Object.entries(PRESETS)].map(([k, pr]) => (
                  <button key={k} className={GRAPHICS.preset === k ? 'on' : ''}
                    onClick={() => { sfx.play('click'); setGraphics({ preset: k }); engineRef.current?.applyGraphics(); force((n) => n + 1); }}>
                    {pr.label}
                  </button>
                ))}
              </div>
              <button className={`mini ${GRAPHICS.showFps ? 'on' : ''}`}
                onClick={() => { setGraphics({ showFps: !GRAPHICS.showFps }); engineRef.current?.pushHud(); force((n) => n + 1); }}>
                FPS {GRAPHICS.showFps ? 'on' : 'off'}
              </button>
              <span className="gfx-hint">{{
                auto: `Picks for your device · now ${PRESETS[presetKey()].label}`,
                clear: 'Sharpest image',
                balanced: 'Sharp + smoother',
                performance: 'Smoother, for older phones',
                low: 'Low-end phones: no shadows / glow, steady 60 fps',
              }[GRAPHICS.preset]}</span>
            </div>
            <div className="sanctum-tabs">
              <button className={`stab ${pauseTab === 'grimoire' ? 'active' : ''}`} onClick={() => setPauseTab('grimoire')}>📖 Grimoire</button>
              <button className={`stab ${pauseTab === 'character' ? 'active' : ''}`} onClick={() => setPauseTab('character')}>
                🧙 Character{engineRef.current.profile.hero.points > 0 && <span className="sp-dot">✦{engineRef.current.profile.hero.points}</span>}
              </button>
            </div>
            {pauseTab === 'grimoire'
              ? <Grimoire profile={engineRef.current.profile} onChange={changeLive} />
              : <Character profile={engineRef.current.profile} onChange={changeLive} live />}
          </div>
        </div>
      )}
    </div>
  );
}
