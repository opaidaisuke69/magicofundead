// ─────────────────────────────────────────────────────────────
//  Magic of Undead — game data (elements, grimoire spells,
//  enemies, bosses, shop, level scaling)
// ─────────────────────────────────────────────────────────────

export const ARENA_R = 38;
export const CAMPAIGN_LEVELS = 50;
export const MAX_GLEVEL = 30;
export const MAX_RANK = 5;

export {
  ELEMENTS, ELEMENT_ORDER, SKILLS, skillsOf, basicOf, RARITY, UNLOCKS, typeLabel,
  PULL_COST, PULL10_COST, MAX_STARS, PITY_LEGENDARY,
} from './grimoireData';

// ── ENEMIES ─────────────────────────────────────────
export const ENEMIES = {
  zombie: { name: 'Zombie', hp: 34, speed: 2.3, dmg: 10, radius: 0.6, xp: 5, gold: 3, ai: 'melee', minLevel: 1, weight: 5 },
  skeleton: { name: 'Skeleton', hp: 24, speed: 3.7, dmg: 8, radius: 0.5, xp: 5, gold: 3, ai: 'melee', minLevel: 1, weight: 4 },
  ghost: { name: 'Ghost', hp: 18, speed: 4.6, dmg: 7, radius: 0.5, xp: 6, gold: 4, ai: 'ghost', minLevel: 2, weight: 3 },
  archer: { name: 'Skeleton Archer', hp: 22, speed: 2.8, dmg: 9, radius: 0.5, xp: 7, gold: 5, ai: 'ranged', range: 11, fireRate: 2.2, projSpeed: 15, arrow: true, minLevel: 3, weight: 3 },
  ghoul: { name: 'Ghoul', hp: 110, speed: 2.1, dmg: 18, radius: 0.95, xp: 14, gold: 9, ai: 'melee', minLevel: 4, weight: 2 },
  bloat: { name: 'Plague Bloat', hp: 50, speed: 2.6, dmg: 28, radius: 0.9, xp: 10, gold: 6, ai: 'bomber', minLevel: 6, weight: 2 },
  necromancer: { name: 'Necromancer', hp: 70, speed: 2.2, dmg: 12, radius: 0.6, xp: 18, gold: 14, ai: 'necro', range: 13, fireRate: 2.8, projSpeed: 12, minLevel: 7, weight: 1 },

  // ── campaign dungeons (camp: true = never in the Endless roster) ──
  // `look` = character kind in game/characters.js (defaults to the enemy id)
  // 1 · Slime City
  slime_green: { camp: true, name: 'Green Slime', hp: 26, speed: 2.6, dmg: 8, radius: 0.65, xp: 4, gold: 3, ai: 'melee' },
  slime_blue: { camp: true, name: 'Blue Slime', hp: 20, speed: 4.3, dmg: 7, radius: 0.55, xp: 5, gold: 3, ai: 'melee' },
  slime_red: { camp: true, name: 'Red Slime', hp: 38, speed: 2.9, dmg: 24, radius: 0.75, xp: 8, gold: 5, ai: 'bomber', blast: 0xff5a2a },
  slime_poison: { camp: true, name: 'Poison Slime', hp: 30, speed: 2.4, dmg: 9, radius: 0.65, xp: 7, gold: 5, ai: 'ranged', range: 10, fireRate: 2.4, projSpeed: 11, projColor: 0x9aff3a },
  // 2 · Goblin Forest
  goblin_scout: { camp: true, name: 'Goblin Scout', hp: 24, speed: 4.4, dmg: 8, radius: 0.5, xp: 5, gold: 4, ai: 'melee' },
  goblin_archer: { camp: true, name: 'Goblin Archer', hp: 22, speed: 3.0, dmg: 9, radius: 0.5, xp: 7, gold: 5, ai: 'ranged', range: 12, fireRate: 2.1, projSpeed: 16, arrow: true },
  goblin_warrior: { camp: true, name: 'Goblin Warrior', hp: 85, speed: 2.5, dmg: 16, radius: 0.8, xp: 12, gold: 8, ai: 'melee' },
  goblin_shaman: { camp: true, name: 'Goblin Shaman', hp: 60, speed: 2.3, dmg: 11, radius: 0.55, xp: 15, gold: 12, ai: 'necro', range: 12, fireRate: 2.8, projSpeed: 12, projColor: 0x7aff5a, summon: 'goblin_scout' },
  // 3 · Volcanic Wasteland
  fire_imp: { camp: true, name: 'Fire Imp', hp: 20, speed: 4.8, dmg: 8, radius: 0.5, xp: 6, gold: 4, ai: 'ghost' },
  flame_hound: { camp: true, name: 'Flame Hound', hp: 36, speed: 5.2, dmg: 11, radius: 0.7, xp: 8, gold: 5, ai: 'melee' },
  lava_golem: { camp: true, name: 'Lava Golem', hp: 140, speed: 1.9, dmg: 22, radius: 1.1, xp: 16, gold: 10, ai: 'melee' },
  magma_serpent: { camp: true, name: 'Magma Serpent', hp: 60, speed: 2.4, dmg: 12, radius: 0.8, xp: 12, gold: 9, ai: 'ranged', range: 12, fireRate: 2.3, projSpeed: 13, projColor: 0xff6a1a },
  // 4 · Frozen Kingdom
  ice_wolf: { camp: true, name: 'Ice Wolf', hp: 40, speed: 5.4, dmg: 12, radius: 0.7, xp: 8, gold: 5, ai: 'melee' },
  frost_goblin: { camp: true, name: 'Frost Goblin', hp: 34, speed: 3.8, dmg: 11, radius: 0.5, xp: 7, gold: 5, ai: 'melee' },
  snow_golem: { camp: true, name: 'Snow Golem', hp: 150, speed: 1.9, dmg: 22, radius: 1.1, xp: 16, gold: 10, ai: 'melee' },
  ice_wraith: { camp: true, name: 'Ice Wraith', hp: 44, speed: 3.2, dmg: 11, radius: 0.55, xp: 12, gold: 9, ai: 'ranged', range: 12, fireRate: 2.4, projSpeed: 12, projColor: 0x9fe8ff, projSlow: 1.5 },
  // 5 · Undead Cemetery
  skel_warrior: { camp: true, look: 'skeleton', name: 'Skeleton Warrior', hp: 30, speed: 3.7, dmg: 10, radius: 0.5, xp: 6, gold: 4, ai: 'melee' },
  skel_archer: { camp: true, look: 'archer', name: 'Skeleton Archer', hp: 26, speed: 2.8, dmg: 10, radius: 0.5, xp: 8, gold: 5, ai: 'ranged', range: 11, fireRate: 2.2, projSpeed: 15, arrow: true },
  grave_zombie: { camp: true, look: 'zombie', name: 'Zombie', hp: 42, speed: 2.3, dmg: 12, radius: 0.6, xp: 6, gold: 4, ai: 'melee' },
  death_knight: { camp: true, name: 'Death Knight', hp: 130, speed: 2.7, dmg: 20, radius: 0.85, xp: 18, gold: 12, ai: 'melee' },
};

export const BOSS_DEFS = {
  bone_knight: { name: 'Bone Knight', title: 'Oathbreaker of the Crypt', hp: 800, dmg: 22, speed: 3.2, radius: 1.5, xp: 160, gold: 130, mini: true },
  banshee: { name: 'Wailing Banshee', title: 'Voice of the Drowned', hp: 700, dmg: 16, speed: 4, radius: 1.3, xp: 160, gold: 130, mini: true },
  lich_king: { name: 'The Lich King', title: 'Sovereign of Endless Night', hp: 2200, dmg: 20, speed: 2.6, radius: 1.6, xp: 520, gold: 420 },
  abomination: { name: 'Abomination', title: 'Stitched Horror of the Charnel Pit', hp: 2800, dmg: 30, speed: 2.4, radius: 2.4, xp: 520, gold: 420 },
  bone_dragon: { name: 'Dracolich', title: 'Wyrm of Bone and Ash', hp: 2600, dmg: 24, speed: 6, radius: 2.2, xp: 520, gold: 420 },

  // ── campaign dungeon bosses ──
  // brain = which boss AI drives it (game/bosses.js), look = character kind (default: the id),
  // minions = what it summons, colors = attack colours (projectiles / telegraphs)
  giant_slime: { name: 'Giant Slime', title: 'The Ooze That Ate the Mayor', hp: 700, dmg: 18, speed: 3.4, radius: 1.8, xp: 150, gold: 120, mini: true, brain: 'bone_knight', minions: ['slime_green'], colors: { shock: 0x7aff5a } },
  slime_king: { name: 'Slime King', title: 'Gelatinous Lord of Slime City', hp: 1700, dmg: 20, speed: 2.6, radius: 2.4, xp: 420, gold: 340, brain: 'abomination', minions: ['slime_red', 'slime_blue'], colors: { slam: 0x7aff5a, ring: 0x9aff3a, bile: 0x7aff3a } },
  goblin_chief: { name: 'Goblin Chief', title: 'Warlord of the Wooden Camps', hp: 850, dmg: 22, speed: 3.4, radius: 1.5, xp: 170, gold: 140, mini: true, brain: 'bone_knight', minions: ['goblin_scout'] },
  enraged_goblin: { name: 'Enraged Goblin', title: 'Fury of the Deep Forest', hp: 2100, dmg: 26, speed: 2.8, radius: 2.0, xp: 460, gold: 380, brain: 'abomination', minions: ['goblin_warrior', 'goblin_scout'], colors: { slam: 0xff7a2a, ring: 0xffb04a, bile: 0xc8ff4a } },
  inferno_dragon: { name: 'Inferno Dragon', title: 'Wyrm of the Lava Rivers', hp: 1000, dmg: 22, speed: 6, radius: 2.2, xp: 200, gold: 170, mini: true, brain: 'bone_dragon', minions: ['fire_imp'] },
  giant_blaze: { name: 'Giant Blaze', title: 'Heart of the Volcano', hp: 2500, dmg: 22, speed: 2.6, radius: 2.2, xp: 520, gold: 420, brain: 'lich_king', minions: ['fire_imp', 'flame_hound'], colors: { spiral: 0xff6a1a, fan: 0xffc04a, graves: 0xff4a1a } },
  frost_giant: { name: 'Frost Giant', title: 'Warden of the Frozen Pass', hp: 1150, dmg: 26, speed: 3.4, radius: 1.6, xp: 220, gold: 180, mini: true, brain: 'bone_knight', minions: ['frost_goblin'], colors: { shock: 0x9fe8ff } },
  colossal_yeti: { name: 'Colossal Yeti', title: 'King Beneath the Glacier', hp: 2900, dmg: 30, speed: 2.6, radius: 2.4, xp: 560, gold: 460, brain: 'abomination', minions: ['ice_wolf', 'snow_golem'], colors: { slam: 0x9fe8ff, ring: 0xbff4ff, bile: 0x7ad8ff } },
  hammer_knight: { name: 'Hammer Knight', title: 'Breaker of Tombs', hp: 1300, dmg: 28, speed: 3.4, radius: 1.5, xp: 240, gold: 200, mini: true, brain: 'bone_knight', minions: ['skel_warrior'] },
  // Lich King (lich_king above) is the final boss of the Undead Cemetery
};
export const MINI_ORDER = ['bone_knight', 'banshee'];
export const BOSS_ORDER = ['lich_king', 'abomination', 'bone_dragon'];

// ── WORLD THEMES (Endless Mode: change every 10 waves) ───────────
const THEMES = [
  { name: 'Forsaken Cemetery', fog: 0x120c1c, ground: ['#26281c', '#30331f', '#1d2016', '#3a3a26'], stone: 0x55546a, accent: 0x8a5cff, moon: 0x9aa6ff, sky: 0x5a5490, gnd: 0x1a1410, fire: 0x6aff8a },
  { name: 'Frozen Crypts', fog: 0x0a1424, ground: ['#28303c', '#323c4a', '#1e2530', '#3e4a58'], stone: 0x6a7890, accent: 0x5ac8ff, moon: 0xa8ccff, sky: 0x4a6a9a, gnd: 0x101820, fire: 0x5ac8ff },
  { name: 'Burning Necropolis', fog: 0x1e0a08, ground: ['#33201a', '#3d281e', '#281612', '#4a2a1a'], stone: 0x6a4a44, accent: 0xff5a2a, moon: 0xff9a7a, sky: 0x8a3a2a, gnd: 0x200a06, fire: 0xff7a2a },
];
export const themeFor = (level) => THEMES[Math.floor((level - 1) / 10) % THEMES.length];

// ── CAMPAIGN DUNGEONS (10 levels each; mini-boss on the 5th, boss on the 10th) ───────────
// Maps are generated per level (game/world/Dungeon.js): a start with the player's spawn, an end
// with a sealed portal, and a task that opens it. Higher levels = more rooms = bigger maps.
// pool: [enemy, weight, first level of the dungeon (1-10) it appears on]
export const DUNGEONS = [
  {
    id: 'slime_city', name: 'Slime City', terrain: 'Abandoned village, slime pools', difficulty: 'Beginner',
    pool: [['slime_green', 5, 1], ['slime_blue', 3, 1], ['slime_red', 2, 3], ['slime_poison', 2, 4]],
    mini: 'giant_slime', boss: 'slime_king',
    relic: { name: 'Slime Core', icon: '🟢', color: 0x7aff5a }, shrine: { name: 'Purifying Well', icon: '⛲' },
    theme: { name: 'Slime City', fog: 0x16201a, ground: ['#3a4a2a', '#45552e', '#2e3c22', '#566238'], stone: 0x7a7a6a, accent: 0x7aff5a, moon: 0xd8ffd0, sky: 0x7a9a8a, gnd: 0x1a2014, fire: 0xffb04a },
  },
  {
    id: 'goblin_forest', name: 'Goblin Forest', terrain: 'Dense forest, wooden camps', difficulty: 'Beginner',
    pool: [['goblin_scout', 5, 1], ['goblin_archer', 3, 2], ['goblin_warrior', 2, 3], ['goblin_shaman', 1, 4]],
    mini: 'goblin_chief', boss: 'enraged_goblin',
    relic: { name: 'War Totem', icon: '🪵', color: 0xffb04a }, shrine: { name: 'Elder Tree Rune', icon: '🌳' },
    theme: { name: 'Goblin Forest', fog: 0x0c1a10, ground: ['#24361c', '#2c4220', '#1c2a16', '#384a26'], stone: 0x6a6a5a, accent: 0xb0ff5a, moon: 0xc8f0b0, sky: 0x4a7a4a, gnd: 0x101a0c, fire: 0xff9a3a },
  },
  {
    id: 'volcanic_wasteland', name: 'Volcanic Wasteland', terrain: 'Lava rivers, volcanic caves', difficulty: 'Intermediate',
    pool: [['fire_imp', 4, 1], ['flame_hound', 4, 1], ['lava_golem', 2, 3], ['magma_serpent', 2, 4]],
    mini: 'inferno_dragon', boss: 'giant_blaze',
    relic: { name: 'Ember Crystal', icon: '🔥', color: 0xff7a2a }, shrine: { name: 'Obsidian Altar', icon: '🌋' },
    theme: { name: 'Volcanic Wasteland', fog: 0x200c06, ground: ['#2a1c18', '#33221c', '#1e1410', '#3e2a20'], stone: 0x4a3a36, accent: 0xff5a1a, moon: 0xffb08a, sky: 0x9a4a2a, gnd: 0x200806, fire: 0xff7a2a },
  },
  {
    id: 'frozen_kingdom', name: 'Frozen Kingdom', terrain: 'Snow mountains, frozen lakes', difficulty: 'Intermediate',
    pool: [['ice_wolf', 4, 1], ['frost_goblin', 4, 1], ['snow_golem', 2, 3], ['ice_wraith', 2, 4]],
    mini: 'frost_giant', boss: 'colossal_yeti',
    relic: { name: 'Frost Crystal', icon: '❄️', color: 0x9fe8ff }, shrine: { name: 'Ice Monolith', icon: '🧊' },
    theme: { name: 'Frozen Kingdom', fog: 0x1c2836, ground: ['#c8d4e0', '#d8e2ec', '#b0bece', '#e6eef6'], stone: 0x8a9ab0, accent: 0x7ad8ff, moon: 0xd8ecff, sky: 0x8ab0d8, gnd: 0x283848, fire: 0x7ad8ff },
  },
  {
    id: 'undead_cemetery', name: 'Undead Cemetery', terrain: 'Graveyard, ruined tombs', difficulty: 'Advanced',
    pool: [['skel_warrior', 4, 1], ['grave_zombie', 4, 1], ['skel_archer', 3, 2], ['death_knight', 2, 3]],
    mini: 'hammer_knight', boss: 'lich_king',
    relic: { name: 'Soul Urn', icon: '⚱️', color: 0xb08aff }, shrine: { name: 'Cursed Obelisk', icon: '🪦' },
    theme: { name: 'Undead Cemetery', fog: 0x120c1c, ground: ['#26281c', '#30331f', '#1d2016', '#3a3a26'], stone: 0x55546a, accent: 0x8a5cff, moon: 0x9aa6ff, sky: 0x5a5490, gnd: 0x1a1410, fire: 0x6aff8a },
  },
];
export const dungeonFor = (level) => DUNGEONS[Math.min(DUNGEONS.length - 1, Math.floor((level - 1) / 10))];

// Portal tasks for normal levels, by level within the dungeon (1-9; 5 is the mini-boss)
const TASK_ORDER = { 1: 'slay', 2: 'relics', 3: 'shrines', 4: 'slay', 6: 'relics', 7: 'shrines', 8: 'slay', 9: 'relics' };

function campaignInfo(level) {
  const d = dungeonFor(level);
  const di = DUNGEONS.indexOf(d);
  const li = ((level - 1) % 10) + 1;
  const L = level - 1;
  const boss = li === 10 ? d.boss : null;
  const mini = li === 5 ? d.mini : null;
  const bossLevel = !!(boss || mini);
  const task = bossLevel ? 'boss' : TASK_ORDER[li];
  const count = task === 'slay' ? Math.floor(14 + level * 1.7) : task === 'relics' ? 3 + Math.floor(level / 14) : task === 'shrines' ? 2 + Math.floor(level / 16) : 1;
  const hpScale = 1 + 0.12 * L;
  return {
    level, mode: 'campaign', boss, mini, bossLevel, hpScale, dmgScale: 1 + 0.055 * L, bossScale: hpScale,
    dungeon: d, dungeonIndex: di, li, task, taskCount: count,
    toKill: task === 'slay' ? count : 0,
    // map size grows with the level: 5 rooms on level 1 ... 22 on level 50
    rooms: 5 + Math.floor(level * 0.35),
    pool: d.pool.filter(([, , from]) => from <= li).map(([id, w]) => [id, w]),
    maxAlive: Math.min(8 + Math.floor(level * 0.5), 30),
    spawnInterval: Math.max(0.6, 2.2 - level * 0.03),
    theme: d.theme,
  };
}

export function levelInfo(mode, level) {
  if (mode !== 'endless') return campaignInfo(level);
  const L = level - 1;
  const boss = level % 10 === 0 ? BOSS_ORDER[(level / 10 - 1) % BOSS_ORDER.length] : null;
  const mini = !boss && level % 5 === 0 ? MINI_ORDER[Math.floor(level / 10) % MINI_ORDER.length] : null;
  const hpScale = 1 + 0.15 * L + 0.003 * L * L;
  const dmgScale = 1 + 0.07 * L;
  const bossScale = hpScale * (1 + 0.02 * L);
  const bossLevel = !!(boss || mini);
  return {
    level, mode, boss, mini, bossLevel, hpScale, dmgScale, bossScale,
    toKill: bossLevel ? 0 : Math.floor(14 + level * 2.6),
    maxAlive: bossLevel ? Math.min(4 + Math.floor(level / 4), 14) : Math.min(7 + Math.floor(level * 0.9), 40),
    spawnInterval: bossLevel ? Math.max(1.5, 4 - level * 0.06) : Math.max(0.3, 1.4 - level * 0.035),
    theme: themeFor(level),
  };
}

// ── SHOP ─────────────────────────────────────────────
export const UPGRADES = [
  { id: 'vitality', name: 'Vitality', icon: '❤️', desc: '+20 maximum health', max: 15, base: 80, growth: 1.35 },
  { id: 'mana', name: 'Mana Well', icon: '💧', desc: '+15 maximum mana', max: 12, base: 80, growth: 1.35 },
  { id: 'meditation', name: 'Meditation', icon: '🧘', desc: '+1.5 mana regeneration / sec', max: 10, base: 100, growth: 1.4 },
  { id: 'focus', name: 'Arcane Focus', icon: '🔮', desc: '+8% spell damage', max: 15, base: 120, growth: 1.4 },
  { id: 'haste', name: 'Quickened Chant', icon: '⏳', desc: '-4% spell cooldowns', max: 10, base: 150, growth: 1.45 },
  { id: 'swift', name: 'Swiftness', icon: '👢', desc: '+5% movement speed', max: 8, base: 90, growth: 1.4 },
  { id: 'armor', name: 'Warded Robes', icon: '🛡️', desc: '-4% damage taken', max: 10, base: 110, growth: 1.4 },
  { id: 'greed', name: "Gravedigger's Luck", icon: '💰', desc: '+10% gold found', max: 10, base: 100, growth: 1.45 },
  { id: 'magnet', name: 'Soul Magnet', icon: '🧲', desc: '+25% pickup radius', max: 6, base: 60, growth: 1.4 },
];

export const CONSUMABLES = [
  { id: 'hp', name: 'Health Potion', icon: '🧪', desc: 'Restores 50% health. Press Q in battle.', max: 5, price: () => 40 },
  { id: 'mp', name: 'Mana Potion', icon: '🫙', desc: 'Restores 60% mana. Press E in battle.', max: 5, price: () => 35 },
  { id: 'revive', name: 'Phoenix Feather', icon: '🪶', desc: 'Automatically revives you once at 50% health.', max: 1, price: () => 250 },
  { id: 'ink', name: 'Arcane Ink', icon: '🖋️', desc: 'Grants 40% of a level in XP to your equipped grimoire.', max: Infinity, price: (p) => 150 + p.grimoires[p.active].level * 25 },
  { id: 'tome', name: 'Forgotten Page', icon: '📜', desc: 'Grants +1 Skill Point to your equipped grimoire.', max: Infinity, price: (p) => 300 + (p.tomesBought || 0) * 75 },
];

export const upgradePrice = (u, rank) => Math.round(u.base * Math.pow(u.growth, rank));
