import { STATS, OUTFITS, heroXpNeed, heroBonus, allocate, resetStats, MAX_HERO_LEVEL, BASE_STAT } from '../hero';
import { sfx } from '../game/sfx';
import HeroPreview from './HeroPreview';

const pct = (v) => `${(v * 100).toFixed(1).replace(/\.0$/, '')}%`;

/** Character sheet: level, STR / INT / DEX allocation, boy / girl and outfit. */
export default function Character({ profile, onChange, live = false }) {
  const h = profile.hero;
  const b = heroBonus(h);
  const need = heroXpNeed(h.level);
  const set = (fn, sound = 'click') => { sfx.play(sound); onChange(fn); };

  const effects = {
    str: [`+${b.hp} max HP`, `-${pct(b.guard)} damage taken`],
    int: [`+${pct(b.spell)} spell damage`, `+${b.mana} max mana`, `+${b.regen.toFixed(1)} mana/s`],
    dex: [`+${pct(b.speed)} move speed`, `-${pct(b.cdr)} cooldowns`, `${pct(0.1 + b.crit)} crit chance`],
  };

  return (
    <div className="character">
      <div className="char-left">
        {!live ? <HeroPreview hero={h} element={profile.active} /> : <div className="hero-preview live-note">Change your look from the main menu.</div>}
        {!live && (
          <div className="char-look">
            <div className="look-row">
              <span className="look-label">Character</span>
              <div className="seg">
                {['boy', 'girl'].map((g) => (
                  <button key={g} className={h.gender === g ? 'on' : ''} onClick={() => set((p) => { p.hero.gender = g; })}>
                    {g === 'boy' ? '♂ Boy' : '♀ Girl'}
                  </button>
                ))}
              </div>
            </div>
            <div className="look-label">Outfit · {OUTFITS[h.outfit].name}</div>
            <div className="outfits">
              {OUTFITS.map((o, i) => (
                <button key={o.name} className={`outfit ${h.outfit === i ? 'on' : ''}`} title={o.name}
                  onClick={() => set((p) => { p.hero.outfit = i; })}>
                  <span style={{ background: o.robe || (h.gender === 'girl' ? '#1a8a5a' : '#5a4a9a') }} />
                  <span style={{ background: o.trim || (h.gender === 'girl' ? '#127a7a' : '#c8207a') }} />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      <div className="char-right">
        <div className="char-level">
          <div className="char-lv">Lv <b>{h.level}</b></div>
          <div className="char-xp">
            <div className="bar xp"><div style={{ width: `${h.level >= MAX_HERO_LEVEL ? 100 : (h.xp / need) * 100}%` }} /></div>
            <small>{h.level >= MAX_HERO_LEVEL ? 'Max level' : `${Math.floor(h.xp)} / ${need} XP · +3 stat points every level`}</small>
          </div>
        </div>
        <div className="char-points">
          {h.points > 0 ? <span className="sp-dot">✦ {h.points} point{h.points > 1 ? 's' : ''} to spend</span> : <span className="muted">No unspent points — level up by banishing the undead.</span>}
          <button className="mini" disabled={h.str + h.int + h.dex === BASE_STAT * 3} onClick={() => set((p) => resetStats(p))}>↺ Reset points</button>
        </div>
        {STATS.map((s) => (
          <div key={s.id} className={`stat-card ${s.id}`}>
            <div className="stat-head">
              <span className="stat-icon">{s.icon}</span>
              <span className="stat-name">{s.name}</span>
              <span className="stat-val">{h[s.id]}</span>
              <button className="mini" disabled={h.points < 1} onClick={() => set((p) => allocate(p, s.id, 1), 'levelup')}>+1</button>
              <button className="mini" disabled={h.points < 1} onClick={() => set((p) => allocate(p, s.id, Math.min(5, p.hero.points)), 'levelup')}>+5</button>
            </div>
            <div className="stat-desc">{s.desc}</div>
            <div className="stat-fx">{effects[s.id].map((t) => <span key={t}>{t}</span>)}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
