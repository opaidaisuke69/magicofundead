import { useRef, useState, useCallback, useEffect } from 'react';
import { CAMPAIGN_LEVELS, levelInfo, BOSS_DEFS, ELEMENTS, DUNGEONS } from './data';
import { taskText } from './game/world/Dungeon';
import { loadProfile, saveProfile, newProfile, book } from './profile';

const spTotal = (p) => Object.values(p.grimoires).reduce((n, b) => n + b.sp, 0);
import Game from './components/Game';
import Grimoire from './components/Grimoire';
import Shop from './components/Shop';
import Character from './components/Character';
import { sfx } from './game/sfx';

function levelTag(mode, level) {
  const info = levelInfo(mode, level);
  if (info.boss) return { label: `BOSS: ${BOSS_DEFS[info.boss].name}`, cls: 'boss' };
  if (info.mini) return { label: `MINI-BOSS: ${BOSS_DEFS[info.mini].name}`, cls: 'mini' };
  if (info.dungeon) return { label: taskText(info), cls: '' };
  return { label: `${info.toKill} undead`, cls: '' };
}

function Embers() {
  return (
    <div className="embers">
      {Array.from({ length: 30 }, (_, i) => (
        <span key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i * 0.73) % 8}s`, animationDuration: `${6 + (i % 5)}s` }} />
      ))}
    </div>
  );
}

function HowTo({ onClose }) {
  return (
    <div className="modal-back" onClick={onClose}>
      <div className="howto panel" onClick={(e) => e.stopPropagation()}>
        <h2>How to Play</h2>
        <div className="howto-grid">
          <div><kbd>W A S D</kbd> Move</div>
          <div><kbd>Mouse</kbd> Aim</div>
          <div><kbd>Left Click</kbd> Cast primary spell (hold)</div>
          <div><kbd>1 – 8</kbd> Tap to cast a spell at the cursor (Right Click = slot 1)</div>
          <div><kbd>Space</kbd> / <kbd>Shift</kbd> Dash (5 mana, 0.5s cooldown)</div>
          <div><kbd>F</kbd> Grimoire Union when the gauge is full (Fire or Water grimoire), 60s: keys 1–8 become union skills. Fire: a burning phoenix with a flame-fist combo. Water: a Tidal Valkyrie in water armour with a sword-and-shield combo</div>
          <div><kbd>Q</kbd> Health potion · <kbd>E</kbd> Mana potion</div>
          <div><kbd>Esc</kbd> Pause · open Grimoire</div>
          <div><kbd>📱 Phone</kbd> Left thumb: joystick · Right: hold ATTACK, tap spells around it — aim locks onto the nearest foe</div>
        </div>
        <ul className="howto-list">
          <li><b>📖 Grimoires</b> hold a single element each — 20 exist, from Fire and Water to Time and Dream. You attack with your equipped grimoire: it floats before you and every spell pours out of its pages.</li>
          <li>Each grimoire has <b>12 pages</b>: a basic attack (hold Left Click for a 3-hit combo), 8 spells and 3 <b>ULTIMATES</b> at levels 10, 20 and 30.</li>
          <li>Grimoires level up as you banish the undead. Spend Skill Points to <b>rank up</b> spells. Get new grimoires in the Shop: <b>summon</b> them at random or buy them outright.</li>
          <li>The <b>Campaign</b> crosses 5 dungeons — Slime City, Goblin Forest, Volcanic Wasteland, Frozen Kingdom and the Undead Cemetery — 10 levels each. Every level is a map: you start at the rune circle and must reach the <b>portal</b> at the far end. The portal is sealed until you finish the level's <b>task</b> (banish monsters, collect relics or awaken shrines). Follow the golden arrow and the minimap.</li>
          <li>Each dungeon's <b>5th level</b> hides a <b>Mini-Boss</b> and its <b>10th level</b> a <b>Great Boss</b> in the portal room. Watch the red markings on the ground and dodge them! Higher levels mean bigger maps.</li>
          <li>Collect gold from fallen foes and spend it in the <b>Shop</b> between levels on permanent upgrades, potions and arcane items.</li>
          <li><b>Campaign</b> has {CAMPAIGN_LEVELS} levels. <b>Endless Mode</b> never stops; enemies get stronger every wave. How far can you go?</li>
        </ul>
        <button className="btn primary" onClick={onClose}>Got it</button>
      </div>
    </div>
  );
}

function Menu({ profile, onCampaign, onEndless, onOpen, onReset, onToggleMute, muted }) {
  const [pick, setPick] = useState(false);
  const [howto, setHowto] = useState(false);
  const next = profile.campaignCleared ? CAMPAIGN_LEVELS : profile.campaignLevel;
  return (
    <div className="menu">
      <Embers />
      <div className="menu-inner">
        <div className="logo">
          <div className="logo-sub">A Grimoire Shooter</div>
          <h1>Magic <span>of</span> Undead</h1>
          <div className="logo-line" />
        </div>
        <div className="menu-buttons">
          <button className="btn big primary" onClick={() => onCampaign(next)}>
            ⚔ {profile.campaignLevel > 1 ? 'Continue Campaign' : 'Begin Campaign'}
            <small>Level {next} / {CAMPAIGN_LEVELS}{profile.campaignCleared ? ' · Cleared ✓' : ''}</small>
          </button>
          <button className="btn big" onClick={() => setPick((v) => !v)}>
            🗺 Select Level <small>Replay any unlocked level</small>
          </button>
          {pick && (
            <div className="dungeon-pick">
              {DUNGEONS.map((d, di) => (
                <div key={d.id} className={`dungeon-row ${di * 10 + 1 > next ? 'locked' : ''}`}>
                  <div className="dungeon-head">
                    <span><b>{di + 1} · {d.name}</b> <small>{d.terrain} · Lv {di * 10 + 1}–{di * 10 + 10}</small></span>
                    <span className={`diff ${d.difficulty}`}>{d.difficulty}</span>
                  </div>
                  <div className="level-pick">
                    {Array.from({ length: 10 }, (_, i) => di * 10 + i + 1).map((lv) => {
                      const locked = lv > next;
                      const info = levelInfo('campaign', lv);
                      return (
                        <button key={lv} disabled={locked} className={`lv ${info.boss ? 'boss' : info.mini ? 'mini' : ''}`}
                          title={`Level ${lv} — ${levelTag('campaign', lv).label}`} onClick={() => onCampaign(lv)}>
                          {info.boss ? '☠' : info.mini ? '⚔' : lv}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
          <button className="btn big endless" onClick={onEndless}>
            ∞ Endless Mode <small>Best wave: {profile.endlessBest || '—'}</small>
          </button>
          <div className="menu-row">
            <button className="btn" onClick={() => onOpen('grimoire')}>📖 Grimoires{spTotal(profile) > 0 && <span className="sp-dot">✦{spTotal(profile)}</span>}</button>
            <button className="btn" onClick={() => onOpen('character')}>🧙 Character{profile.hero.points > 0 && <span className="sp-dot">✦{profile.hero.points}</span>}</button>
            <button className="btn" onClick={() => onOpen('shop')}>🕯️ Shop</button>
            <button className="btn" onClick={() => setHowto(true)}>❔ How to Play</button>
          </div>
        </div>
        <div className="menu-stats">
          <span>🧙 Lv {profile.hero.level}</span>
          <span>🪙 {profile.gold.toLocaleString()}</span>
          <span>{ELEMENTS[profile.active].icon} {ELEMENTS[profile.active].name} Grimoire Lv {book(profile).level}</span>
          <span>📚 {Object.keys(profile.grimoires).length}/{Object.keys(ELEMENTS).length} grimoires</span>
          <span>☠ {profile.stats.kills.toLocaleString()} banished</span>
          <span>👑 {profile.stats.bossKills} bosses</span>
        </div>
        <div className="menu-foot">
          <button className="link" onClick={onToggleMute}>{muted ? '🔇 Sound off' : '🔊 Sound on'}</button>
          <button className="link" onClick={onReset}>Reset save</button>
        </div>
      </div>
      {howto && <HowTo onClose={() => setHowto(false)} />}
    </div>
  );
}

function Sanctum({ profile, onChange, initialTab = 'shop', header, actions }) {
  const [tab, setTab] = useState(initialTab);
  return (
    <div className="sanctum">
      <Embers />
      <div className="sanctum-inner">
        {header}
        <div className="sanctum-tabs">
          <button className={`stab ${tab === 'shop' ? 'active' : ''}`} onClick={() => { sfx.play('click'); setTab('shop'); }}>🕯️ Shop</button>
          <button className={`stab ${tab === 'grimoire' ? 'active' : ''}`} onClick={() => { sfx.play('click'); setTab('grimoire'); }}>
            📖 Grimoires{spTotal(profile) > 0 && <span className="sp-dot">✦{spTotal(profile)}</span>}
          </button>
          <button className={`stab ${tab === 'character' ? 'active' : ''}`} onClick={() => { sfx.play('click'); setTab('character'); }}>
            🧙 Character{profile.hero.points > 0 && <span className="sp-dot">✦{profile.hero.points}</span>}
          </button>
          <div className="spacer" />
          {actions}
        </div>
        <div className="sanctum-body">
          {tab === 'shop' && <Shop profile={profile} onChange={onChange} />}
          {tab === 'grimoire' && <Grimoire profile={profile} onChange={onChange} onShop={() => setTab('shop')} />}
          {tab === 'character' && <Character profile={profile} onChange={onChange} />}
        </div>
      </div>
    </div>
  );
}

function StatsRow({ stats }) {
  if (!stats) return null;
  const m = Math.floor(stats.time / 60), s = Math.floor(stats.time % 60);
  return (
    <div className="result-stats">
      <div><b>{stats.kills}</b><span>Banished</span></div>
      <div><b>🪙 {stats.gold}</b><span>Gold</span></div>
      <div><b>{stats.xp}</b><span>Grimoire XP</span></div>
      <div><b>{m}:{String(s).padStart(2, '0')}</b><span>Time</span></div>
    </div>
  );
}

export default function App() {
  const [profile, setProfileState] = useState(loadProfile);
  const profileRef = useRef(profile);
  const [screen, setScreen] = useState('menu');
  const [run, setRun] = useState(null);
  const [result, setResult] = useState(null);
  const [muted, setMuted] = useState(!!profile.muted);

  useEffect(() => { sfx.setMuted(muted); }, [muted]);

  const commit = useCallback((next) => {
    profileRef.current = next;
    saveProfile(next);
    setProfileState(next);
  }, []);

  /** Synchronously mutate a copy of the profile, save it and re-render. */
  const update = useCallback((fn) => {
    const next = structuredClone(profileRef.current);
    fn(next);
    commit(next);
  }, [commit]);

  const startLevel = (mode, level) => {
    sfx.play('click');
    setRun({ mode, level, key: Date.now() });
    setScreen('game');
  };

  const onComplete = (p, stats) => {
    const next = structuredClone(p);
    const { mode, level } = run;
    let victory = false;
    if (mode === 'campaign') {
      if (level >= CAMPAIGN_LEVELS) { next.campaignCleared = true; victory = true; }
      next.campaignLevel = Math.min(CAMPAIGN_LEVELS, Math.max(next.campaignLevel, level + 1));
    } else {
      next.endlessBest = Math.max(next.endlessBest || 0, level);
    }
    commit(next);
    setResult({ stats, level, mode });
    setScreen(victory ? 'victory' : 'intermission');
  };

  const onDeath = (p, stats) => {
    const next = structuredClone(p);
    if (run.mode === 'endless') next.endlessBest = Math.max(next.endlessBest || 0, run.level - 1);
    commit(next);
    setResult({ stats, level: run.level, mode: run.mode });
    setScreen('gameover');
  };

  const onQuit = (p) => {
    commit(structuredClone(p));
    setScreen('menu');
  };

  if (screen === 'game' && run) {
    return <Game key={run.key} profile={profile} run={run} onComplete={onComplete} onDeath={onDeath} onQuit={onQuit} />;
  }

  if (screen === 'intermission' && run) {
    const nextLevel = run.level + 1;
    const tag = levelTag(run.mode, nextLevel);
    return (
      <Sanctum
        profile={profile}
        onChange={update}
        header={(
          <div className="result-head good">
            <h1>{run.mode === 'endless' ? `Wave ${run.level}` : `Level ${run.level}`} Cleared</h1>
            <StatsRow stats={result?.stats} />
          </div>
        )}
        actions={(
          <>
            <button className="btn" onClick={() => { sfx.play('click'); setScreen('menu'); }}>⟵ Menu</button>
            <button className={`btn primary next ${tag.cls}`} onClick={() => startLevel(run.mode, nextLevel)}>
              Next: {run.mode === 'endless' ? 'Wave' : 'Level'} {nextLevel} ▶<small>{tag.label}</small>
            </button>
          </>
        )}
      />
    );
  }

  if (screen === 'gameover' && run) {
    return (
      <Sanctum
        profile={profile}
        onChange={update}
        header={(
          <div className="result-head bad">
            <h1>You Have Fallen</h1>
            <div className="grim-sub">
              {run.mode === 'endless' ? `You survived to wave ${run.level}. Best: ${profile.endlessBest}.` : `The dead overwhelmed you on level ${run.level}. Your gold and grimoire progress are kept.`}
            </div>
            <StatsRow stats={result?.stats} />
          </div>
        )}
        actions={(
          <>
            <button className="btn" onClick={() => { sfx.play('click'); setScreen('menu'); }}>⟵ Menu</button>
            <button className="btn primary next" onClick={() => startLevel(run.mode, run.mode === 'endless' ? 1 : run.level)}>
              {run.mode === 'endless' ? '∞ New Endless Run' : `↻ Retry Level ${run.level}`}
            </button>
          </>
        )}
      />
    );
  }

  if (screen === 'victory') {
    return (
      <div className="menu victory">
        <Embers />
        <div className="menu-inner">
          <div className="logo">
            <div className="logo-sub">The Campaign is complete</div>
            <h1>Victory</h1>
            <div className="logo-line" />
          </div>
          <p className="victory-text">The Lich King is ash. From Slime City to the Undead Cemetery, five dungeons lie silent. Your grimoire hums with power — but the dead never truly rest. Endless Mode awaits.</p>
          <StatsRow stats={result?.stats} />
          <div className="menu-row">
            <button className="btn primary" onClick={() => startLevel('endless', 1)}>∞ Enter Endless Mode</button>
            <button className="btn" onClick={() => setScreen('menu')}>⟵ Menu</button>
          </div>
        </div>
      </div>
    );
  }

  if (screen === 'shop' || screen === 'grimoire' || screen === 'character') {
    return (
      <Sanctum
        profile={profile}
        onChange={update}
        initialTab={screen}
        header={<div className="result-head"><h1>The Sanctum</h1><div className="grim-sub">Prepare your spells and supplies</div></div>}
        actions={<button className="btn primary" onClick={() => { sfx.play('click'); setScreen('menu'); }}>⟵ Back to Menu</button>}
      />
    );
  }

  return (
    <Menu
      profile={profile}
      muted={muted}
      onCampaign={(lv) => startLevel('campaign', lv)}
      onEndless={() => startLevel('endless', 1)}
      onOpen={(s) => { sfx.play('click'); setScreen(s); }}
      onToggleMute={() => { const m = !muted; setMuted(m); update((p) => { p.muted = m; }); }}
      onReset={() => {
        if (window.confirm('Erase all progress (gold, grimoire, upgrades)? This cannot be undone.')) commit(newProfile());
      }}
    />
  );
}
