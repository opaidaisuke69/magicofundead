import { ELEMENTS } from '../data';

const KEYS = ['LMB', '1', '2', '3', '4', '5', '6', '7', '8'];

/** Phone HUD: slim vitals + level (left), level / boss (centre), task (right). Nothing else. */
function MobileTop({ hud, hpPct, mpPct }) {
  const b = hud.boss;
  const t = hud.task;
  return (
    <>
      <div className="m-vitals">
        <div className="m-lv">Lv <b>{hud.hlevel}</b>{hud.hpoints > 0 && <span className="sp-dot">✦{hud.hpoints}</span>}</div>
        <div className="m-bars">
          <div className="bar hp"><div style={{ width: `${hpPct}%` }} /><span>{Math.ceil(hud.hp)}</span></div>
          <div className="bar mp"><div style={{ width: `${mpPct}%` }} /><span>{Math.floor(hud.mana)}</span></div>
        </div>
      </div>

      <div className="m-center">
        <div className="m-level">{hud.mode === 'endless' ? `Wave ${hud.level}` : `Level ${hud.level}`}</div>
        {b && (
          <div className={`m-boss ${b.phase2 ? 'enraged' : ''}`}>
            <div className="m-boss-name">{b.mini ? '⚔' : '☠'} {b.name}</div>
            <div className="bar boss"><div style={{ width: `${(b.hp / b.maxHp) * 100}%` }} /></div>
          </div>
        )}
      </div>

      {(t || !hud.bossLevel) && (
        <div className="m-task">
          {t ? (
            t.portal ? <div className="m-portal">✨ Portal open!</div> : (
              <>
                <div className="m-task-text">{t.text}</div>
                <div className="m-task-count">{t.icon} {t.cur}/{t.total}</div>
                <div className="bar tiny obj"><div style={{ width: `${Math.min(100, (t.cur / t.total) * 100)}%` }} /></div>
              </>
            )
          ) : (
            <>
              <div className="m-task-count">☠ {Math.min(hud.killed, hud.toKill)}/{hud.toKill}</div>
              <div className="bar tiny obj"><div style={{ width: `${Math.min(100, (hud.killed / hud.toKill) * 100)}%` }} /></div>
            </>
          )}
        </div>
      )}
    </>
  );
}

export default function HUD({ hud, toasts, banner, ult, touch, onPause, onFullscreen }) {
  if (!hud) return null;
  const hpPct = (hud.hp / hud.maxHp) * 100;
  const mpPct = (hud.mana / hud.maxMana) * 100;
  const xpPct = hud.glevel >= 30 ? 100 : (hud.xp / hud.xpNeed) * 100;

  return (
    <div className={`hud ${touch ? 'touch' : ''}`}>
      {touch && <MobileTop hud={hud} hpPct={hpPct} mpPct={mpPct} />}
      {!touch && <>
      {/* top-left: vitals */}
      <div className="hud-vitals panel">
        <div className="hud-hero">🧙 Lv <b>{hud.hlevel}</b>{hud.hpoints > 0 && <span className="sp-dot">✦{hud.hpoints}</span>}</div>
        <div className="vital">
          <span className="vl">❤</span>
          <div className="bar hp"><div style={{ width: `${hpPct}%` }} /><span>{Math.ceil(hud.hp)} / {hud.maxHp}</span></div>
        </div>
        <div className="vital">
          <span className="vl">✦</span>
          <div className="bar mp"><div style={{ width: `${mpPct}%` }} /><span>{Math.floor(hud.mana)} / {hud.maxMana}</span></div>
        </div>
        <div className="vital-row">
          {!touch && <span className="potion" title="Health potion (Q)">🧪 {hud.items.hp || 0}<kbd>Q</kbd></span>}
          {!touch && <span className="potion" title="Mana potion (E)">🫙 {hud.items.mp || 0}<kbd>E</kbd></span>}
          {hud.items.revive > 0 && <span className="potion" title="Phoenix Feather">🪶</span>}
          {!touch && <span className={`potion dash ${hud.dash > 0 ? 'cd' : ''}`} title="Dash (Space)">💨<kbd>SPC</kbd></span>}
          {hud.shield > 0 && <span className="potion buff">🛡️ {hud.shield.toFixed(0)}s</span>}
          {hud.storm > 0 && <span className="potion buff">🌪️ {hud.storm.toFixed(0)}s</span>}
          {hud.timeStop > 0 && <span className="potion buff">⏸️ {hud.timeStop.toFixed(1)}s</span>}
        </div>
      </div>

      {/* top-center: objective or boss */}
      <div className="hud-center">
        {hud.boss ? (
          <div className={`boss-bar ${hud.boss.mini ? 'mini' : ''} ${hud.boss.phase2 ? 'enraged' : ''}`}>
            <div className="boss-name">{hud.boss.mini ? '⚔' : '☠'} {hud.boss.name}</div>
            <div className="boss-title">{hud.boss.title}</div>
            <div className="bar boss"><div style={{ width: `${(hud.boss.hp / hud.boss.maxHp) * 100}%` }} /></div>
          </div>
        ) : (
          <div className="objective panel">
            <div className="obj-level">{hud.mode === 'endless' ? '∞ Wave' : 'Level'} {hud.level}</div>
            <div className="obj-sub">{hud.theme}</div>
            {hud.task ? (
              hud.task.portal ? (
                <div className="obj-portal">✨ Portal open — step through it!</div>
              ) : (
                <>
                  <div className="obj-task">{hud.task.text}</div>
                  <div className="bar tiny obj"><div style={{ width: `${Math.min(100, (hud.task.cur / hud.task.total) * 100)}%` }} /></div>
                  <div className="obj-count">{hud.task.icon} {hud.task.cur} / {hud.task.total} {hud.task.label}</div>
                </>
              )
            ) : !hud.bossLevel && (
              <>
                <div className="bar tiny obj"><div style={{ width: `${Math.min(100, (hud.killed / hud.toKill) * 100)}%` }} /></div>
                <div className="obj-count">☠ {Math.min(hud.killed, hud.toKill)} / {hud.toKill} banished</div>
              </>
            )}
          </div>
        )}
      </div>

      {/* top-right: grimoire & gold */}
      <div className="hud-right panel">
        <div className="gold">🪙 {hud.gold.toLocaleString()}</div>
        <div className="glevel" style={{ color: ELEMENTS[hud.element].css }}>{ELEMENTS[hud.element].icon} {ELEMENTS[hud.element].name} Lv <b>{hud.glevel}</b>{hud.stars > 1 && <span className="hud-stars">{'★'.repeat(hud.stars)}</span>}{hud.sp > 0 && <span className="sp-dot">✦{hud.sp}</span>}</div>
        <div className="bar xp tiny"><div style={{ width: `${xpPct}%` }} /></div>
        <div className="hint">ESC — pause &amp; grimoire</div>
      </div>
      </>}

      {touch && (
        <div className="hud-sysbtns">
          {/* onClick (not pointerdown): the menu must open only after the finger lifts, or the
              release lands on whatever pause-menu button appears under it */}
          {onFullscreen && <button className="sysbtn" onClick={onFullscreen} aria-label="Fullscreen">⛶</button>}
          <button className="sysbtn" onClick={onPause} aria-label="Pause">❚❚</button>
        </div>
      )}

      {/* bottom: Grimoire Union gauge / timer */}
      {hud.union && !touch && (
        <div className={`union-gauge ${hud.union.active ? 'active' : hud.union.gauge >= 1 ? 'ready' : ''}`}>
          <span className="union-icon">{hud.union.icon}</span>
          <div className="bar union"><div style={{ width: `${(hud.union.active ? hud.union.t / hud.union.dur : hud.union.gauge) * 100}%` }} /></div>
          <span className="union-text">
            {hud.union.active ? `${hud.union.name} · ${Math.ceil(hud.union.t)}s` : hud.union.gauge >= 1 ? <>UNION READY <kbd>F</kbd></> : `Union ${Math.floor(hud.union.gauge * 100)}%`}
          </span>
        </div>
      )}

      {/* bottom: spell bar (touch devices use the on-screen controls instead) */}
      {!touch && <div className="spellbar">
        {hud.slots.map((s, i) => (
          <div key={i} className={`slot ${s ? '' : 'empty'} ${s && !s.afford ? 'nomana' : ''} ${i === 0 ? 'primary' : ''} ${s?.ult ? 'ult' : ''} ${s?.ult && s.cd <= 0 && s.afford ? 'ready' : ''} ${s?.union ? 'union' : ''}`}
            style={s ? { '--el': ELEMENTS[s.element].css } : undefined} title={s ? s.name : 'Empty slot'}>
            <span className="slot-key">{KEYS[i]}</span>
            {s && (
              <>
                <span className="slot-icon">{s.icon}</span>
                {s.cd > 0 && (
                  <div className="slot-cd" style={{ height: `${(s.cd / s.total) * 100}%` }}>
                    {s.total > 1 && <span>{s.cd.toFixed(s.cd < 1 ? 1 : 0)}</span>}
                  </div>
                )}
                <span className="slot-mana">{s.mana}</span>
              </>
            )}
          </div>
        ))}
      </div>}

      <div className="toasts">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}
      </div>

      {ult && (
        <div key={ult.id} className="ult-splash" style={{ '--el': ult.css }}>
          <div className="ult-icon">{ult.icon}</div>
          <div className="ult-label">{ult.label || 'ULTIMATE'}</div>
          <div className="ult-name">{ult.name}</div>
        </div>
      )}

      {banner && (
        <div key={banner.id} className={`banner ${banner.kind}`}>
          <div className="banner-title">{banner.title}</div>
          <div className="banner-sub">{banner.sub}</div>
        </div>
      )}
    </div>
  );
}
