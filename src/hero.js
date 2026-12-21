/**
 * The mage's own progression, separate from grimoire levels:
 *   character level (XP from every kill), 3 free stat points per level,
 *   STR / INT / DEX (30 each at level 1), and the look (boy / girl, 10 outfits).
 */

export const BASE_STAT = 30;
export const POINTS_PER_LEVEL = 3;
export const MAX_HERO_LEVEL = 100;
export const STATS = [
  { id: 'str', name: 'Strength', short: 'STR', icon: '💪', desc: '+5 max health, -0.2% damage taken per point' },
  { id: 'int', name: 'Intelligence', short: 'INT', icon: '🧠', desc: '+1.5% spell damage, +2 max mana, +0.1 mana/s per point' },
  { id: 'dex', name: 'Dexterity', short: 'DEX', icon: '🏹', desc: '+0.5% move speed, -0.4% cooldowns, +0.3% crit per point' },
];

/** Main cloth and trim colours. 0 keeps the model's own colours (mage violet / rogue green). */
export const OUTFITS = [
  { name: 'Classic', robe: null, trim: null },
  { name: 'Ember Crimson', robe: '#b0262c', trim: '#f2a23a' },
  { name: 'Frost Sapphire', robe: '#2a5cc8', trim: '#9fe6ff' },
  { name: 'Verdant Druid', robe: '#2f8a3c', trim: '#d6c24a' },
  { name: 'Midnight Shade', robe: '#262a3a', trim: '#8a5cff' },
  { name: 'Sunlit Saint', robe: '#efe6d2', trim: '#e0b23a' },
  { name: 'Rose Witch', robe: '#d0508c', trim: '#ffd0e8' },
  { name: 'Abyssal Teal', robe: '#127a78', trim: '#ff7a4a' },
  { name: 'Royal Gold', robe: '#c08a1e', trim: '#6a1a8a' },
  { name: 'Blood Moon', robe: '#5a0e1a', trim: '#e8e8f0' },
];

export function newHero() {
  return { level: 1, xp: 0, points: 0, str: BASE_STAT, int: BASE_STAT, dex: BASE_STAT, gender: 'boy', outfit: 0 };
}

/** Fills in a missing / partial hero on older saves. */
export function normalizeHero(h) {
  const out = { ...newHero(), ...(h || {}) };
  out.outfit = Math.max(0, Math.min(OUTFITS.length - 1, out.outfit | 0));
  delete out.hair;
  if (out.gender !== 'girl') out.gender = 'boy';
  return out;
}

export const heroXpNeed = (lvl) => Math.floor(55 * Math.pow(lvl, 1.35));

/** Adds character XP; returns the levels reached. Each level grants POINTS_PER_LEVEL stat points. */
export function addHeroXp(p, amount) {
  const h = p.hero;
  const levels = [];
  if (h.level >= MAX_HERO_LEVEL) return levels;
  h.xp += amount;
  while (h.level < MAX_HERO_LEVEL && h.xp >= heroXpNeed(h.level)) {
    h.xp -= heroXpNeed(h.level);
    h.level += 1;
    h.points += POINTS_PER_LEVEL;
    levels.push(h.level);
  }
  if (h.level >= MAX_HERO_LEVEL) h.xp = 0;
  return levels;
}

export function allocate(p, stat, n = 1) {
  const h = p.hero;
  const k = Math.min(n, h.points);
  if (k <= 0 || !STATS.some((s) => s.id === stat)) return false;
  h[stat] += k;
  h.points -= k;
  return true;
}

/** Returns every spent point (free respec). */
export function resetStats(p) {
  const h = p.hero;
  h.points += h.str + h.int + h.dex - BASE_STAT * 3;
  h.str = h.int = h.dex = BASE_STAT;
}

/** Combat bonuses from the stats above their level-1 values. */
export function heroBonus(h) {
  const s = h.str - BASE_STAT, i = h.int - BASE_STAT, d = h.dex - BASE_STAT;
  return {
    hp: s * 5,
    guard: Math.min(0.35, s * 0.002), // fraction of damage blocked
    spell: i * 0.015, // added to the damage multiplier
    mana: i * 2,
    regen: i * 0.1,
    speed: Math.min(0.6, d * 0.005),
    cdr: Math.min(0.4, d * 0.004),
    crit: Math.min(0.5, d * 0.003),
  };
}
