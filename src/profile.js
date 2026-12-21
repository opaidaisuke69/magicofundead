import {
  SKILLS, ELEMENTS, ELEMENT_ORDER, RARITY, MAX_GLEVEL, MAX_RANK, CONSUMABLES, UPGRADES, upgradePrice, CAMPAIGN_LEVELS,
  skillsOf, basicOf, PULL_COST, PULL10_COST, MAX_STARS, PITY_LEGENDARY,
} from './data';
import { newHero, normalizeHero } from './hero';

const KEY = 'magic-of-undead-save-v2';
const OLD_KEY = 'magic-of-undead-save-v1';

/** A freshly acquired grimoire: level 1, basic attack equipped on LMB. */
export function newBook(element, level = 1) {
  return { level, xp: 0, sp: Math.max(0, level - 1), ranks: {}, stars: 1, loadout: [basicOf(element).id, ...Array(SKILL_SLOTS).fill(null)] };
}

/** Keys 1–8. Slot 0 is the basic attack (LMB). Slots 1–6 auto-fill with spells, 7–8 with ultimates. */
export const SKILL_SLOTS = 8;
const SPELL_AUTO = 6;

/** Older saves had 4 skill slots (ultimate on 4): widen to 8 and move that ultimate to slot 8. */
function widenLoadout(el, b) {
  // reworked kits (e.g. the new Fire grimoire): drop spells that no longer exist, refund their ranks
  for (const [id, r] of Object.entries(b.ranks || {})) {
    if (!SKILLS[id]) { b.sp = (b.sp || 0) + Math.max(0, r - 1); delete b.ranks[id]; }
  }
  if ((b.loadout || []).some((id) => id && !SKILLS[id])) {
    b.loadout = b.loadout.map((id) => (id && SKILLS[id] ? id : null));
    b.loadout[0] ||= basicOf(el).id;
    if (b.loadout.length >= SKILL_SLOTS + 1) return autoFill(el, b);
  }
  const lo = b.loadout || [basicOf(el).id];
  if (lo.length >= SKILL_SLOTS + 1) return b;
  const out = [lo[0] || basicOf(el).id, ...Array(SKILL_SLOTS).fill(null)];
  lo.slice(1).forEach((id, i) => {
    if (!id) return;
    if (SKILLS[id]?.ult && !out[SKILL_SLOTS]) out[SKILL_SLOTS] = id;
    else out[i + 1] = id;
  });
  b.loadout = out;
  return autoFill(el, b);
}

export function newProfile() {
  return {
    gold: 0,
    active: 'fire',
    grimoires: { fire: newBook('fire') },
    pulls: 0,
    pity: 0,
    upgrades: {},
    items: { hp: 2, mp: 1, revive: 0 },
    tomesBought: 0,
    campaignLevel: 1,
    campaignCleared: false,
    endlessBest: 0,
    stats: { kills: 0, bossKills: 0, deaths: 0 },
    muted: false,
    hero: newHero(),
  };
}

/** v1 had one mixed grimoire with 5 elements: keep its level on 5 separate single-element books. */
function migrateV1(old) {
  const p = newProfile();
  const lvl = Math.max(1, old.grimoire?.level || 1);
  for (const el of ['fire', 'ice', 'lightning', 'earth', 'light']) p.grimoires[el] = autoFill(el, newBook(el, lvl));
  p.active = 'fire';
  for (const k of ['gold', 'upgrades', 'items', 'tomesBought', 'campaignLevel', 'campaignCleared', 'endlessBest', 'stats', 'muted']) {
    if (old[k] !== undefined) p[k] = old[k];
  }
  p.migrated = true;
  return p;
}

export function loadProfile() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) {
      const old = localStorage.getItem(OLD_KEY);
      return old ? migrateV1(JSON.parse(old)) : newProfile();
    }
    const base = newProfile();
    const p = JSON.parse(raw);
    const out = {
      ...base, ...p,
      items: { ...base.items, ...p.items },
      stats: { ...base.stats, ...p.stats },
    };
    if (!out.grimoires || !Object.keys(out.grimoires).length) out.grimoires = base.grimoires;
    // the campaign grew from 30 to 50 levels: a save that had "cleared" it continues at the new levels
    if (out.campaignCleared && out.campaignLevel < CAMPAIGN_LEVELS) { out.campaignCleared = false; out.campaignLevel = Math.min(CAMPAIGN_LEVELS, out.campaignLevel + 1); }
    out.campaignLevel = Math.max(1, Math.min(CAMPAIGN_LEVELS, out.campaignLevel || 1));
    for (const el of Object.keys(out.grimoires)) if (!ELEMENTS[el]) delete out.grimoires[el];
    if (!out.grimoires[out.active]) out.active = Object.keys(out.grimoires)[0];
    for (const [el, b] of Object.entries(out.grimoires)) widenLoadout(el, b);
    out.hero = normalizeHero(p.hero);
    return out;
  } catch {
    return newProfile();
  }
}

export function saveProfile(p) {
  try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage full or blocked */ }
}

// ── grimoire helpers ──
export const book = (p, el = p.active) => p.grimoires[el];
export const owns = (p, el) => !!p.grimoires[el];
export const loadout = (p) => book(p).loadout;
export const xpNeed = (lvl) => Math.floor(40 * Math.pow(lvl, 1.3));
/** Each extra star: +10% damage with that grimoire. */
export const starMult = (b) => 1 + 0.1 * ((b?.stars || 1) - 1);
export const highestLevel = (p) => Math.max(...Object.values(p.grimoires).map((b) => b.level));

export const skillUnlocked = (p, id) => {
  const s = SKILLS[id];
  const b = s && p.grimoires[s.element];
  return !!b && b.level >= s.unlock;
};
export const skillRank = (p, id) => {
  const s = SKILLS[id];
  return (s && p.grimoires[s.element]?.ranks[id]) || 1;
};

/**
 * Equip newly learned spells: normal spells fill empty slots 1–6; slots 8 and 7 take the two
 * strongest learned ULTIMATES (a stronger one replaces a weaker ultimate there).
 */
function autoFill(el, b) {
  const lo = b.loadout;
  const learned = skillsOf(el).filter((s) => !s.basic && b.level >= s.unlock);
  for (const s of learned) {
    if (s.ult || lo.includes(s.id)) continue;
    const i = lo.findIndex((x, idx) => idx > 0 && idx <= SPELL_AUTO && !x);
    if (i > 0) lo[i] = s.id;
  }
  const ults = learned.filter((s) => s.ult).sort((a, c) => c.unlock - a.unlock).slice(0, 2);
  for (const u of ults) {
    if (lo.includes(u.id)) continue;
    let i = [SKILL_SLOTS, SKILL_SLOTS - 1].find((k) => !lo[k]);
    if (i === undefined) i = [SKILL_SLOTS, SKILL_SLOTS - 1].find((k) => SKILLS[lo[k]]?.ult && SKILLS[lo[k]].unlock < u.unlock);
    if (i !== undefined) lo[i] = u.id;
  }
  return b;
}

/**
 * Adds XP to the equipped grimoire. Books below your best grimoire's level learn 3× faster
 * (catch-up), so a new grimoire from the shop is usable quickly.
 */
export function addXp(p, amount, el = p.active) {
  const b = p.grimoires[el];
  const res = { levels: [], newSkills: [], element: el };
  if (!b || b.level >= MAX_GLEVEL) return res;
  const boost = b.level < highestLevel(p) ? 3 : 1;
  b.xp += amount * boost;
  while (b.level < MAX_GLEVEL && b.xp >= xpNeed(b.level)) {
    b.xp -= xpNeed(b.level);
    b.level += 1;
    b.sp += 1;
    res.levels.push(b.level);
    for (const s of skillsOf(el)) if (s.unlock === b.level) res.newSkills.push(s.id);
  }
  if (b.level >= MAX_GLEVEL) b.xp = 0;
  if (res.newSkills.length) autoFill(el, b);
  return res;
}

export function rankUp(p, id) {
  const s = SKILLS[id];
  const b = s && p.grimoires[s.element];
  const r = skillRank(p, id);
  if (!b || !skillUnlocked(p, id) || b.sp < 1 || r >= MAX_RANK) return false;
  b.sp -= 1;
  b.ranks[id] = r + 1;
  return true;
}

/** Slot 0 (LMB) is always the grimoire's basic attack; slots 1–8 take any other learned page. */
export function equip(p, id, slot) {
  const s = SKILLS[id];
  if (!s || slot < 1 || s.basic || !skillUnlocked(p, id)) return;
  const b = p.grimoires[s.element];
  const lo = b.loadout;
  const prev = lo.indexOf(id);
  if (prev === slot) return;
  if (prev >= 0) lo[prev] = lo[slot];
  lo[slot] = id;
}

export function unequip(p, slot, el = p.active) {
  if (slot === 0) return;
  p.grimoires[el].loadout[slot] = null;
}

export function setActive(p, el) {
  if (p.grimoires[el]) p.active = el;
}

// ── acquiring grimoires ──
/** New book, or a duplicate: +1 star (max 5), then XP and a gold refund once maxed. */
export function grantGrimoire(p, el) {
  const b = p.grimoires[el];
  if (!b) {
    p.grimoires[el] = newBook(el);
    return { element: el, isNew: true, stars: 1 };
  }
  if (b.stars < MAX_STARS) {
    b.stars += 1;
    return { element: el, isNew: false, stars: b.stars };
  }
  const refund = Math.round(RARITY[ELEMENTS[el].rarity].price * 0.1);
  p.gold += refund;
  addXp(p, xpNeed(b.level), el);
  return { element: el, isNew: false, stars: b.stars, refund };
}

export function buyGrimoire(p, el) {
  if (p.grimoires[el]) return null;
  const price = RARITY[ELEMENTS[el].rarity].price;
  if (p.gold < price) return null;
  p.gold -= price;
  return grantGrimoire(p, el);
}

const RARITY_ORDER = ['common', 'rare', 'epic', 'legendary'];
const byRarity = (r) => ELEMENT_ORDER.filter((el) => ELEMENTS[el].rarity === r);

function rollRarity(p, floor) {
  p.pity = (p.pity || 0) + 1;
  if (p.pity >= PITY_LEGENDARY) return 'legendary';
  let x = Math.random();
  let pick = 'common';
  for (const r of [...RARITY_ORDER].reverse()) {
    x -= RARITY[r].rate;
    if (x <= 0) { pick = r; break; }
  }
  if (floor && RARITY_ORDER.indexOf(pick) < RARITY_ORDER.indexOf(floor)) pick = floor;
  return pick;
}

/**
 * Gacha summon. n = 1 or 10. A 10-pull guarantees at least one Epic or better;
 * a Legendary is guaranteed every PITY_LEGENDARY pulls without one.
 */
export function summon(p, n) {
  const cost = n >= 10 ? PULL10_COST : PULL_COST * n;
  if (p.gold < cost) return null;
  p.gold -= cost;
  const out = [];
  for (let i = 0; i < n; i++) {
    const needEpic = n >= 10 && i === n - 1 && !out.some((r) => r.rarity === 'epic' || r.rarity === 'legendary');
    const rarity = rollRarity(p, needEpic ? 'epic' : null);
    if (rarity === 'legendary') p.pity = 0;
    const pool = byRarity(rarity);
    const el = pool[(Math.random() * pool.length) | 0];
    p.pulls = (p.pulls || 0) + 1;
    out.push({ ...grantGrimoire(p, el), rarity });
  }
  return out;
}

// ── Shop transactions ─────────────────────────────
export function buyUpgrade(p, id) {
  const u = UPGRADES.find((x) => x.id === id);
  const rank = p.upgrades[id] || 0;
  if (!u || rank >= u.max) return false;
  const price = upgradePrice(u, rank);
  if (p.gold < price) return false;
  p.gold -= price;
  p.upgrades[id] = rank + 1;
  return true;
}

export function consumableCount(p, id) {
  if (id === 'ink' || id === 'tome') return null;
  return p.items[id] || 0;
}

export function buyConsumable(p, id) {
  const c = CONSUMABLES.find((x) => x.id === id);
  if (!c) return null;
  const price = c.price(p);
  if (p.gold < price) return null;
  const have = consumableCount(p, id);
  if (have !== null && have >= c.max) return null;
  p.gold -= price;
  if (id === 'ink') return addXp(p, Math.ceil(xpNeed(book(p).level) * 0.4));
  if (id === 'tome') { p.tomesBought = (p.tomesBought || 0) + 1; book(p).sp += 1; return {}; }
  p.items[id] = (p.items[id] || 0) + 1;
  return {};
}
