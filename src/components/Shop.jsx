import { useState } from 'react';
import {
  UPGRADES, CONSUMABLES, upgradePrice, ELEMENTS, ELEMENT_ORDER, RARITY, PULL_COST, PULL10_COST, PITY_LEGENDARY, MAX_STARS,
} from '../data';
import { buyUpgrade, buyConsumable, consumableCount, summon, buyGrimoire } from '../profile';
import { sfx } from '../game/sfx';

/** Card-flip reveal of summon results. */
function SummonReveal({ results, onClose }) {
  const best = results.some((r) => r.rarity === 'legendary') ? 'legendary' : results.some((r) => r.rarity === 'epic') ? 'epic' : 'rare';
  return (
    <div className="modal-back" onClick={onClose}>
      <div className={`summon-reveal best-${best}`} onClick={(e) => e.stopPropagation()}>
        <h2>✦ Summoning Complete ✦</h2>
        <div className={`summon-cards n${results.length}`}>
          {results.map((r, i) => {
            const e = ELEMENTS[r.element];
            return (
              <div key={i} className={`summon-card r-${r.rarity}`} style={{ '--el': e.css, '--rar': RARITY[r.rarity].css, animationDelay: `${i * 0.12}s` }}>
                <div className="sc-inner" style={{ animationDelay: `${0.3 + i * 0.12}s` }}>
                  <div className="sc-back">📖</div>
                  <div className="sc-front">
                    <div className="sc-rarity">{RARITY[r.rarity].name}</div>
                    <div className="sc-icon">{e.icon}</div>
                    <div className="sc-name">{e.name}</div>
                    <div className="sc-tag">{r.isNew ? 'NEW GRIMOIRE!' : r.refund ? `MAX ★ · +${r.refund}🪙 & XP` : `★ ${r.stars}/${MAX_STARS}`}</div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <button className="btn primary" onClick={onClose}>Collect</button>
      </div>
    </div>
  );
}

export default function Shop({ profile, onChange }) {
  const [reveal, setReveal] = useState(null);
  const buyU = (id) => {
    let ok = false;
    onChange((p) => { ok = buyUpgrade(p, id); });
    sfx.play(ok ? 'buy' : 'click');
  };
  const buyC = (id) => {
    let res = null;
    onChange((p) => { res = buyConsumable(p, id); });
    sfx.play(res ? (res.levels?.length ? 'levelup' : 'buy') : 'click');
  };
  const pull = (n) => {
    let res = null;
    onChange((p) => { res = summon(p, n); });
    if (res) { sfx.play('levelup'); setReveal(res); } else sfx.play('click');
  };
  const buyG = (el) => {
    let res = null;
    onChange((p) => { res = buyGrimoire(p, el); });
    if (res) { sfx.play('levelup'); setReveal([{ ...res, rarity: ELEMENTS[el].rarity }]); } else sfx.play('click');
  };

  return (
    <div className="shop">
      <div className="shop-header">
        <div>
          <h2>🕯️ The Gravekeeper&apos;s Emporium</h2>
          <div className="grim-sub">&quot;Gold from the dead buys power for the living.&quot;</div>
        </div>
        <div className="gold-big">🪙 {profile.gold.toLocaleString()}</div>
      </div>

      <h3 className="shop-sec">🎴 Grimoire Summoning</h3>
      <div className="summon-banner">
        <div className="sb-text">
          <div className="sb-title">Summon a random grimoire</div>
          <div className="grim-sub">
            Common {Math.round(RARITY.common.rate * 100)}% · Rare {Math.round(RARITY.rare.rate * 100)}% · Epic {Math.round(RARITY.epic.rate * 100)}% · Legendary {Math.round(RARITY.legendary.rate * 100)}%.
            {' '}Duplicates add a ★ (+10% damage, max {MAX_STARS}). 10× summons guarantee an Epic or better.
          </div>
          <div className="sb-pity">Legendary guaranteed in <b>{Math.max(1, PITY_LEGENDARY - (profile.pity || 0))}</b> summons</div>
        </div>
        <div className="sb-buttons">
          <button className="btn summon" disabled={profile.gold < PULL_COST} onClick={() => pull(1)}>Summon ×1<small>🪙 {PULL_COST}</small></button>
          <button className="btn summon x10" disabled={profile.gold < PULL10_COST} onClick={() => pull(10)}>Summon ×10<small>🪙 {PULL10_COST}</small></button>
        </div>
      </div>

      <h3 className="shop-sec">📚 Grimoire Market</h3>
      <div className="market">
        {ELEMENT_ORDER.map((el) => {
          const e = ELEMENTS[el];
          const r = RARITY[e.rarity];
          const bk = profile.grimoires[el];
          return (
            <div key={el} className={`market-book r-${e.rarity} ${bk ? 'owned' : ''}`} style={{ '--el': e.css, '--rar': r.css }}>
              <div className="mb-icon">{e.icon}</div>
              <div className="mb-body">
                <div className="mb-name">{e.name}</div>
                <div className="mb-rar">{r.name}</div>
                <div className="mb-lore">{e.lore}</div>
              </div>
              {bk ? <span className="mb-owned">Owned {'★'.repeat(bk.stars)}</span> : (
                <button className="buy" disabled={profile.gold < r.price} onClick={() => buyG(el)}>🪙 {r.price.toLocaleString()}</button>
              )}
            </div>
          );
        })}
      </div>

      <h3 className="shop-sec">Permanent Enchantments</h3>
      <div className="shop-grid">
        {UPGRADES.map((u) => {
          const rank = profile.upgrades[u.id] || 0;
          const maxed = rank >= u.max;
          const price = upgradePrice(u, rank);
          const afford = profile.gold >= price;
          return (
            <div key={u.id} className={`shop-item ${maxed ? 'maxed' : ''}`}>
              <div className="si-icon">{u.icon}</div>
              <div className="si-body">
                <div className="si-name">{u.name}</div>
                <div className="si-desc">{u.desc}</div>
                <div className="si-rank">
                  <div className="bar tiny"><div style={{ width: `${(rank / u.max) * 100}%` }} /></div>
                  <span>{rank}/{u.max}</span>
                </div>
              </div>
              <button className="buy" disabled={maxed || !afford} onClick={() => buyU(u.id)}>
                {maxed ? 'MAX' : `🪙 ${price}`}
              </button>
            </div>
          );
        })}
      </div>

      <h3 className="shop-sec">Supplies &amp; Arcana</h3>
      <div className="shop-grid">
        {CONSUMABLES.map((c) => {
          const have = consumableCount(profile, c.id);
          const price = c.price(profile);
          const full = have !== null && have >= c.max;
          return (
            <div key={c.id} className={`shop-item ${full ? 'maxed' : ''}`}>
              <div className="si-icon">{c.icon}</div>
              <div className="si-body">
                <div className="si-name">{c.name}</div>
                <div className="si-desc">{c.desc}</div>
                {have !== null && <div className="si-have">Carrying {have}/{c.max}</div>}
              </div>
              <button className="buy" disabled={full || profile.gold < price} onClick={() => buyC(c.id)}>
                {full ? 'FULL' : `🪙 ${price}`}
              </button>
            </div>
          );
        })}
      </div>
      {reveal && <SummonReveal results={reveal} onClose={() => { sfx.play('click'); setReveal(null); }} />}
    </div>
  );
}
