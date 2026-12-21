import { useState } from 'react';
import { ELEMENTS, ELEMENT_ORDER, SKILLS, RARITY, MAX_RANK, MAX_GLEVEL, MAX_STARS, skillsOf, typeLabel } from '../data';
import { xpNeed, skillRank, rankUp, equip, unequip, setActive, book, starMult } from '../profile';
import { sfx } from '../game/sfx';

const SLOT_LABELS = ['LMB', '1', '2', '3', '4', '5', '6', '7', '8'];

function statLine(s, rank) {
  const m = 1 + 0.2 * (rank - 1);
  const parts = [];
  if (s.dmg) parts.push(`${s.type === 'zone' || s.type === 'beam' ? 'DPS' : 'DMG'} ${Math.round(s.dmg * m)}`);
  if (s.heal) parts.push(`Heal ${Math.round(s.heal * 100 * (1 + 0.1 * (rank - 1)))}%`);
  if (s.duration && !s.ult) parts.push(`${(s.duration * (s.type === 'shield' ? m : 1)).toFixed(0)}s`);
  parts.push(`Mana ${s.mana}`);
  parts.push(`CD ${(s.cd * (1 - 0.06 * (rank - 1))).toFixed(s.cd < 1 ? 2 : 0)}s`);
  return parts.join(' · ');
}

const Stars = ({ n }) => (
  <span className="stars">{Array.from({ length: MAX_STARS }, (_, i) => <i key={i} className={i < n ? 'on' : ''}>★</i>)}</span>
);

/** The library: one single-element grimoire per element; pick one to equip and study its 12 pages. */
export default function Grimoire({ profile, onChange, onShop }) {
  const [view, setView] = useState(profile.active);
  const owned = (el) => !!profile.grimoires[el];
  const viewEl = owned(view) ? view : profile.active;
  const b = book(profile, viewEl);
  const E = ELEMENTS[viewEl];
  const need = xpNeed(b.level);
  const isActive = profile.active === viewEl;
  const count = Object.keys(profile.grimoires).length;

  const doEquip = (id, slot) => { sfx.play('click'); onChange((p) => equip(p, id, slot)); };
  const doRank = (id) => { sfx.play('levelup'); onChange((p) => rankUp(p, id)); };
  const doActive = () => { sfx.play('buy'); onChange((p) => setActive(p, viewEl)); };

  return (
    <div className="grimoire">
      <div className="grim-header">
        <div className="grim-title">
          <span className="grim-book">📚</span>
          <div>
            <h2>Grimoire Library</h2>
            <div className="grim-sub">Each grimoire holds a single element. Equip one to fight with it. {count}/{ELEMENT_ORDER.length} collected</div>
          </div>
        </div>
        {onShop && <button className="btn" onClick={onShop}>🎴 Summon grimoires</button>}
      </div>

      <div className="library">
        {ELEMENT_ORDER.map((el) => {
          const e = ELEMENTS[el];
          const has = owned(el);
          const bk = profile.grimoires[el];
          return (
            <button key={el} className={`lib-book ${has ? '' : 'missing'} ${viewEl === el ? 'sel' : ''} ${profile.active === el ? 'active' : ''} r-${e.rarity}`}
              style={{ '--el': e.css, '--rar': RARITY[e.rarity].css }}
              title={has ? `${e.name} Grimoire` : `${e.name} Grimoire — not owned (${RARITY[e.rarity].name})`}
              onClick={() => { if (has) { sfx.play('click'); setView(el); } }}>
              <span className="lb-icon">{has ? e.icon : '?'}</span>
              <span className="lb-name">{e.name}</span>
              {has ? <span className="lb-lv">Lv {bk.level}</span> : <span className="lb-lv">{RARITY[e.rarity].name}</span>}
              {has && bk.stars > 1 && <span className="lb-stars">{'★'.repeat(bk.stars)}</span>}
              {profile.active === el && <span className="lb-eq">EQUIPPED</span>}
              {has && bk.sp > 0 && <span className="lb-sp">✦{bk.sp}</span>}
            </button>
          );
        })}
      </div>

      <div className="grim-page" style={{ '--el': E.css, '--rar': RARITY[E.rarity].css }}>
        <div className="page-head">
          <div className="page-title">{E.icon} {E.name} Grimoire — <i>{E.page}</i></div>
          <span className="rarity-tag">{RARITY[E.rarity].name}</span>
          <Stars n={b.stars} />
          <span className="grim-sub">+{Math.round((starMult(b) - 1) * 100)}% damage · {E.lore}</span>
          <div className="spacer" />
          <div className="grim-level">
            <div className="grim-lv">Level <b>{b.level}</b>{b.level >= MAX_GLEVEL && ' (MAX)'}</div>
            <div className="bar xp"><div style={{ width: `${b.level >= MAX_GLEVEL ? 100 : (b.xp / need) * 100}%` }} /></div>
            <div className="grim-xp">{b.level >= MAX_GLEVEL ? 'Mastered' : `${Math.floor(b.xp)} / ${need} XP`}</div>
          </div>
          <div className={`sp-badge ${b.sp > 0 ? 'glow' : ''}`}>✦ {b.sp} SP</div>
          {isActive ? <span className="eq-badge">✔ Equipped</span> : <button className="btn primary" onClick={doActive}>Equip this grimoire</button>}
        </div>

        <div className="spell-grid">
          {skillsOf(viewEl).map((s) => {
            const unlocked = b.level >= s.unlock;
            const rank = skillRank(profile, s.id);
            const slot = b.loadout.indexOf(s.id);
            return (
              <div key={s.id} className={`spell-card ${unlocked ? '' : 'locked'} ${s.ult ? 'ult' : ''}`}>
                <div className="spell-top">
                  <div className="spell-icon">{unlocked ? s.icon : '🔒'}</div>
                  <div className="spell-info">
                    <div className="spell-name">{s.name}</div>
                    <div className="spell-req">{s.basic ? 'Basic Attack' : s.label || typeLabel(s.type)} · {unlocked ? `Rank ${rank}/${MAX_RANK}` : `Unlocks at Lv ${s.unlock}`}</div>
                  </div>
                  {slot >= 0 && <div className="spell-slot">{SLOT_LABELS[slot]}</div>}
                </div>
                <div className={`spell-desc ${unlocked ? '' : 'faded'}`}>{s.desc}</div>
                {unlocked && (
                  <>
                    <div className="spell-stats">{statLine(s, rank)}</div>
                    <div className="pips">{Array.from({ length: MAX_RANK }, (_, i) => <span key={i} className={i < rank ? 'on' : ''} />)}</div>
                    <div className="spell-actions">
                      <div className="equip-row">
                        {s.basic ? <span className="mini on">LMB</span> : SLOT_LABELS.slice(1).map((lab, k) => (
                          <button key={lab} className={`mini ${slot === k + 1 ? 'on' : ''}`} title={`Equip to ${lab}`}
                            onClick={() => doEquip(s.id, k + 1)}>{lab}</button>
                        ))}
                      </div>
                      <button className="mini rank" disabled={b.sp < 1 || rank >= MAX_RANK} onClick={() => doRank(s.id)}>
                        {rank >= MAX_RANK ? 'MAX' : '✦ Rank Up'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      <div className="loadout" style={{ '--el': E.css }}>
        <div className="loadout-label">{E.icon} {E.name} loadout</div>
        {b.loadout.map((id, i) => {
          const s = id && SKILLS[id];
          return (
            <div key={i} className={`load-slot ${s ? '' : 'empty'} ${s?.ult ? 'ult' : ''}`}>
              <span className="key">{SLOT_LABELS[i]}</span>
              <span className="ic">{s ? s.icon : '·'}</span>
              <span className="nm">{s ? s.name : 'Empty'}</span>
              {s && i > 0 && (
                <button className="x" title="Unequip" onClick={() => { sfx.play('click'); onChange((p) => unequip(p, i, viewEl)); }}>✕</button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
