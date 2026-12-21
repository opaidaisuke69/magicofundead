// ─────────────────────────────────────────────────────────────
//  Grimoires: 20 single-element spellbooks, 12 spells each.
//  A grimoire holds ONE element only. Spell order inside a book:
//  [basic attack, 8 spells, 3 overpowered ULTIMATES].
// ─────────────────────────────────────────────────────────────

export const RARITY = {
  common: { name: 'Common', css: '#b8c0cc', rate: 0.55, price: 1200, stars: '★' },
  rare: { name: 'Rare', css: '#5ab0ff', rate: 0.3, price: 3000, stars: '★★' },
  epic: { name: 'Epic', css: '#c07aff', rate: 0.12, price: 7000, stars: '★★★' },
  legendary: { name: 'Legendary', css: '#ffc83a', rate: 0.03, price: 15000, stars: '★★★★' },
};

/**
 * vfx: impact style used by vfx/SkillVFX.js
 * core: projectile body (orb | shard | rock | blade | drop | ring | cube)
 * sfx: cast sound from game/sfx.js
 */
const E = (name, page, color, icon, rarity, vfx, core, sfx, lore) => ({
  name, page, color, css: `#${color.toString(16).padStart(6, '0')}`, icon, rarity, vfx, core, sfx, lore,
});

export const ELEMENTS = {
  fire: E('Fire', 'Pyromancy', 0xff6a1f, '🔥', 'common', 'fire', 'orb', 'fire_cast', 'Burns everything. Damage over time.'),
  water: E('Water', 'Hydromancy', 0x2a9dff, '💧', 'common', 'liquid', 'drop', 'water_cast', 'Crushing waves and knockback.'),
  wind: E('Wind', 'Aeromancy', 0x8af5c8, '🌪️', 'common', 'gas', 'blade', 'dash', 'Fast, piercing blades and tornados.'),
  earth: E('Earth', 'Geomancy', 0xc8904e, '🪨', 'common', 'earth', 'rock', 'earth', 'Heavy hits that stun and repel.'),
  lightning: E('Lightning', 'Fulmination', 0xa98bff, '⚡', 'common', 'lightning', 'orb', 'lightning', 'Chains between foes and stuns.'),
  ice: E('Ice', 'Cryomancy', 0x7fe0ff, '❄️', 'common', 'ice', 'shard', 'ice', 'Slows, freezes and pierces.'),
  light: E('Light', 'Luxomancy', 0xffe28a, '✨', 'rare', 'holy', 'orb', 'holy', '+20% damage to the undead. Heals.'),
  dark: E('Dark', 'Umbramancy', 0x9a4aff, '🌑', 'rare', 'dark', 'orb', 'nova', 'Void rifts that drain and devour.'),
  poison: E('Poison', 'Toxicomancy', 0x9cff3a, '☠️', 'rare', 'gas', 'drop', 'fire', 'Toxins that melt health over time.'),
  plant: E('Plant', 'Floramancy', 0x4ad86a, '🌿', 'rare', 'nature', 'shard', 'earth', 'Thorns, roots and living turrets.'),
  steel: E('Steel', 'Ferromancy', 0xc8d4e0, '⚔️', 'rare', 'metal', 'blade', 'hit', 'Rains of blades and iron defense.'),
  crystal: E('Crystal', 'Crystallomancy', 0xff6ae0, '💎', 'rare', 'ice', 'shard', 'ice', 'Prisms that shatter and refract.'),
  sound: E('Sound', 'Sonomancy', 0x3affd8, '🎵', 'epic', 'pulse', 'ring', 'nova', 'Shockwaves that stun whole crowds.'),
  spatial: E('Spatial', 'Spatiomancy', 0x6a8aff, '🌀', 'epic', 'dark', 'cube', 'nova', 'Cuts and folds space itself.'),
  gravity: E('Gravity', 'Gravimancy', 0x7a4aff, '🪐', 'epic', 'dark', 'orb', 'earth', 'Pulls enemies together and crushes them.'),
  blood: E('Blood', 'Hemomancy', 0xe0203a, '🩸', 'epic', 'liquid', 'drop', 'hurt', 'Every hit steals life.'),
  mirror: E('Mirror', 'Catoptromancy', 0xe8f4ff, '🪞', 'epic', 'ice', 'shard', 'holy', 'Reflections, clones and shards.'),
  mercury: E('Mercury', 'Hydrargyromancy', 0xa8b8cc, '☿', 'epic', 'metal', 'drop', 'ice', 'Liquid metal that flows and cuts.'),
  time: E('Time', 'Chronomancy', 0xffc83a, '⏳', 'legendary', 'holy', 'ring', 'holy', 'Stops, slows and rewinds time.'),
  dream: E('Dream', 'Oneiromancy', 0xffa0f0, '🌙', 'legendary', 'holy', 'orb', 'holy', 'Sleep, nightmares and illusions.'),
};
export const ELEMENT_ORDER = Object.keys(ELEMENTS);

// ── spell archetypes: default stats (scaled up by unlock level) ──
const DEF = {
  projectile: { mana: 3, cd: 0.28, dmg: 18, speed: 26, size: 0.34, life: 1.5 },
  barrage: { mana: 30, cd: 10, dmg: 30, count: 9, speed: 18, explode: 1.6 },
  nova: { mana: 22, cd: 7, dmg: 48, radius: 6.5 },
  meteor: { mana: 35, cd: 9, dmg: 150, radius: 4.5, delay: 0.9 },
  strike: { mana: 22, cd: 4.5, dmg: 95, radius: 3.2, delay: 0.3 },
  zone: { mana: 40, cd: 14, dmg: 34, radius: 6, duration: 5, at: 'cursor' },
  chain: { mana: 30, cd: 7, dmg: 65, jumps: 7, range: 9 },
  storm: { mana: 55, cd: 22, dmg: 46, duration: 6, interval: 0.28, radius: 15 },
  spikes: { mana: 25, cd: 7, dmg: 62, count: 9, spacing: 1.6, radius: 1.6 },
  shield: { mana: 30, cd: 20, duration: 8, reduction: 0.6 },
  heal: { mana: 40, cd: 18, heal: 0.35 },
  judgment: { mana: 70, cd: 30, dmg: 200, radius: 30 },
  beam: { mana: 35, cd: 10, dmg: 120, duration: 1.6, length: 22, width: 1.3 },
  orbit: { mana: 35, cd: 16, dmg: 34, count: 5, radius: 3.2, duration: 8 },
  wave: { mana: 30, cd: 8, dmg: 80, width: 9, speed: 18, range: 26, knock: 6 },
  vortex: { mana: 45, cd: 16, dmg: 30, radius: 7, duration: 3.5, pull: 8, implode: 160 },
  rain: { mana: 45, cd: 15, dmg: 60, count: 26, radius: 9, duration: 2.6, drop: 2 },
  timestop: { mana: 60, cd: 40, duration: 4 },
  turret: { mana: 40, cd: 20, dmg: 24, duration: 10, rate: 0.32, range: 14 },
  ultimate: { mana: 90, cd: 60, dmg: 900, radius: 24 },
};

const TYPE_LABEL = {
  projectile: 'Basic Attack', barrage: 'Barrage', nova: 'Nova', meteor: 'Meteor', strike: 'Strike', zone: 'Field',
  chain: 'Chain', storm: 'Storm', spikes: 'Eruption', shield: 'Barrier', heal: 'Restoration', judgment: 'Judgment',
  beam: 'Beam', orbit: 'Orbit', wave: 'Wave', vortex: 'Vortex', rain: 'Rain', timestop: 'Time Stop',
  turret: 'Summon', ultimate: 'ULTIMATE',
};
export const typeLabel = (t) => TYPE_LABEL[t] || t;

/** Grimoire level needed for each page (index = position in the book). Ultimates at 10 / 20 / 30. */
export const UNLOCKS = [1, 2, 3, 5, 7, 9, 12, 15, 18, 10, 20, 30];

const ULT_DESC = {
  cataclysm: 'Channel, then drop a colossal mass on the cursor. Obliterates a huge area.',
  eruption: 'Rings of destruction burst outward from you, wave after wave, across the arena.',
  annihilation: 'Unleash a titanic beam that sweeps across the battlefield.',
  singularity: 'Open a singularity at the cursor that drags in every foe, then detonates.',
  apocalypse: 'The sky breaks open: a storm of strikes rains on every enemy for seconds.',
  judgment: 'Mark every enemy in sight, then annihilate them all at once.',
  stasis: 'Freeze the entire world in place, then shatter everything frozen.',
};

// [type, name, icon, overrides, desc] — 12 per element
const KITS = {
  fire: [
    // Reworked kit: every spell is code-driven (game/fire/fireKit.js). Scorch = stacking fire DoT.
    ['projectile', 'Sparkflick', '✨', { dmg: 30, speed: 42, size: 0.3, cd: 0.2, mana: 2, scorch: 1, life: 1.1 }, 'An instant crackling spark. Every hit adds a stack of Scorch (stacking burn). Spammable.'],
    ['custom', 'Cinderstep', '👣', { label: 'Dash', dmg: 90, mana: 12, cd: 3, scorch: 2, aim: { lane: [10, 2.6] }, anim: 'none' }, 'Burst forward through smoke and heat, scorching everything you pass. Clears slows and leaves a trail of embers that burns your chasers.'],
    ['custom', 'Ignition Pulse', '💥', { label: 'Detonation', dmg: 110, perStack: 70, mana: 14, cd: 4, aim: { area: [24, 6.5] }, anim: 'castShoot' }, 'Detonate every Scorch stack around the target. Each stack adds a burst of damage, and each stack consumed refunds mana.'],
    ['custom', 'Searing Arc', '🌙', { label: 'Crescent', dmg: 190, mana: 18, cd: 4.5, scorch: 2, shred: 0.25, knock: 5, aim: { cone: [12, 1.05] }, anim: 'combo2' }, 'A huge crescent of flame sweeps the cone ahead. Knocks back and sears armour: hit enemies take +25% damage for 6s.'],
    ['custom', 'Brimstone Cage', '⛓️', { label: 'Prison', dmg: 85, mana: 28, cd: 11, scorch: 1, duration: 3.5, aim: { area: [22, 6.5] }, anim: 'castLong' }, 'Volcanic rock bursts from the ground in a ring of fire. Enemies inside are trapped for 3.5s and burned, then the cage erupts.'],
    ['custom', 'Ashen Aegis', '🛡️', { label: 'Barrier', dmg: 160, mana: 26, cd: 14, duration: 9, aim: { self: 3.8 }, anim: 'castRaise' }, 'A shell of whirling cinders absorbs damage (45% max HP). Any undead that strikes you is blasted away in flame. Bursts when broken.'],
    ['custom', 'Hellfire Lance', '🔱', { label: 'Channel', dmg: 720, mana: 38, cd: 9, scorch: 3, aim: { lane: [46, 3] }, anim: 'none' }, 'Channel for 1.5s, then fire a white-hot lance that pierces everything in a line and ignores 40% resistance (bosses take extra).'],
    ['custom', 'Pyrebound Cyclone', '🌪️', { label: 'Cyclone', dmg: 60, mana: 40, cd: 13, scorch: 1, duration: 6, aim: { area: [20, 6.5] }, anim: 'castLong' }, 'A roving tornado of fire hunts the undead for 6s, pulling them in, interrupting attacks and burning them every tick.'],
    ['custom', 'Molten Vanguard', '🗿', { label: 'Summon', dmg: 20, mana: 100, cd: 100, duration: 30, aim: { area: [12, 6.4] }, anim: 'castRaise' }, 'Raise a squad of 5 fire golems (80 HP each) from the magma for 30s. They hunt the undead with punches and ground slams (20 damage per hit) and taunt nearby foes. Enemy claws, shots, blasts and bosses wear them down; they crumble when destroyed or when their 30s run out.'],
    ['ultimate', 'Sunfall Decree', '🌞', { custom: true, dmg: 2900, mana: 90, cd: 50, aim: { area: [24, 13] } }, 'Mark a huge zone: over 2.5s a miniature star falls on it. Catastrophic damage, blinds the survivors and leaves molten ground for 10s.'],
    ['ultimate', 'Throne of Cinders', '👑', { custom: true, dmg: 160, mana: 60, cd: 55, duration: 15, aim: { self: 9 } }, 'Become a blazing avatar for 15s inside a burning domain: cooldowns −40%, Fire spells cost 0 mana, +35% fire damage, and your summons burn twice as hard.'],
    ['ultimate', 'Ashen Oblivion', '🖤', { custom: true, dmg: 3200, mana: 100, cd: 70, aim: { area: [22, 9] } }, 'Black flame that deals TRUE damage through shields and immunities. Far stronger against wounded foes and executes the weak. Any kill resets your mana.'],
  ],
  water: [
    // Reworked kit: every spell but the dart is code-driven (game/water/waterKit.js).
    ['projectile', 'Ripple Dart', '💧', { dmg: 32, speed: 46, size: 0.3, cd: 0.22, mana: 2, pierce: 1, knock: 2.5, life: 1.1 }, 'A rapid, pressurized droplet that pierces one target for light damage and a little knockback. Spammable.'],
    ['custom', 'Dewdrop Veil', '🫧', { label: 'Barrier', dmg: 40, mana: 14, cd: 10, duration: 7, aim: { self: 1.6 }, anim: 'castRaise' }, 'A shimmering film of water absorbs a small amount of damage (22% max HP) for 7s, cleanses slows and puts out burning ground around you.'],
    ['custom', 'Splash Step', '👣', { label: 'Dash', dmg: 70, mana: 10, cd: 3, aim: { lane: [8.5, 2.4] }, anim: 'none' }, 'Dissolve into a burst of foam and glide forward, shoving foes aside. Leaves a slippery trail that slows your pursuers.'],
    ['custom', 'Riptide Lash', '🪢', { label: 'Whip', dmg: 150, mana: 16, cd: 4, aim: { cone: [11, 1.15] }, anim: 'combo2' }, 'A high-velocity whip of churning seawater sweeps a wide arc, slowing everything it hits and dragging distant enemies in toward you.'],
    ['custom', 'Tidal Surge', '🌊', { label: 'Wave', dmg: 200, mana: 22, cd: 6, aim: { lane: [24, 5] }, anim: 'castShoot' }, 'A waist-high crashing wave rolls forward in a line, staggering and shoving foes and washing away enemy ground hazards.'],
    ['custom', 'Brine Prison', '🔵', { label: 'Prison', dmg: 120, mana: 24, cd: 9, duration: 3, aim: { area: [22, 2.5] }, anim: 'castShoot' }, 'Seal the enemy nearest the cursor in a spinning sphere of pressurized saltwater: immobilized and crushed for 3s, then the prison bursts.'],
    ['custom', 'Maelstrom Spire', '🌀', { label: 'Vortex', dmg: 90, mana: 36, cd: 13, duration: 5, aim: { area: [22, 9] }, anim: 'castLong' }, 'A towering cyclone of spiralling water erupts at the target for 5s, dragging every nearby enemy into its eye, then collapses in a crushing splash.'],
    ['custom', 'Abyssal Lance', '🔱', { label: 'Lance', dmg: 520, mana: 34, cd: 8, shred: 0.35, aim: { lane: [40, 1.8] }, anim: 'none' }, 'Compress deep-sea water into a razor-thin spear that punches through every foe in a line and ignores 35% of their armour (bosses take extra).'],
    ['custom', 'Monsoon Aegis', '🌧️', { label: 'Dome', dmg: 120, mana: 40, cd: 22, duration: 8, aim: { self: 7 }, anim: 'castRaise' }, 'A swirling dome of torrential rain follows you for 8s: enemy shots that cross it are flung back as water, and you rapidly restore health and mana inside.'],
    ['ultimate', "Leviathan's Awakening", '🐉', { custom: true, dmg: 2800, mana: 90, cd: 50, aim: { area: [24, 11] } }, 'The ground splits across a massive zone and a colossal spectral serpent of dark ocean water breaches skyward: catastrophic damage, everything is launched airborne, then it crashes back down.'],
    ['ultimate', 'Hadal Domain', '🌑', { custom: true, dmg: 220, mana: 80, cd: 55, duration: 12, aim: { self: 24 } }, 'Flood the battlefield with the black, bone-crushing pressure of the deepest trench for 12s: enemies move and attack far slower while their life is drained into you.'],
    ['ultimate', 'Primordial Deluge', '🌊', { custom: true, dmg: 3000, mana: 100, cd: 75, duration: 20, aim: { self: 34 } }, 'Sky and sea converge on you: a blinding tide overwhelms every enemy on screen, then the battlefield stays flooded for 20s (+50% damage, -20% cooldowns).'],
  ],
  wind: [
    ['projectile', 'Wind Blade', '🍃', { pierce: 3, speed: 38, size: 0.3 }, 'Razor wind that slices through rows of foes.'],
    ['nova', 'Gale Burst', '💨', { knock: 10 }, 'A violent gust blasts enemies away.'],
    ['vortex', 'Cyclone', '🌪️', {}, 'A cyclone sucks enemies in and shreds them.'],
    ['barrage', 'Air Slash Fan', '🌬️', { explode: 0, pierce: 2, count: 11 }, 'A wide fan of wind blades.'],
    ['wave', 'Hurricane Wall', '🌀', { knock: 12 }, 'A wall of wind sweeps the arena.'],
    ['shield', 'Wind Veil', '🛡️', { reduction: 0.45, duration: 10 }, 'Swirling winds deflect attacks.'],
    ['beam', 'Vacuum Blade', '🗡️', { width: 0.9, dmg: 150 }, 'A thin line of vacuum cuts everything.'],
    ['rain', 'Sky Lances', '🪶', {}, 'Spears of compressed air fall from the sky.'],
    ['orbit', 'Zephyr Spirits', '🕊️', { count: 6 }, 'Wind spirits circle and cut.'],
    ['ultimate', "Heaven's Tempest", '🌪️', { style: 'singularity' }],
    ['ultimate', 'Thousand Wind Blades', '⚔️', { style: 'apocalypse' }],
    ['ultimate', 'Divine Gale', '☁️', { style: 'annihilation' }],
  ],
  earth: [
    ['projectile', 'Stone Bullet', '🪨', { dmg: 26, cd: 0.4, size: 0.42, speed: 24, knock: 7, stun: 0.2 }, 'A heavy boulder that smashes enemies backwards.'],
    ['spikes', 'Earthen Spikes', '⛰️', { stun: 0.7 }, 'Stone spikes burst from the ground toward the cursor.'],
    ['nova', 'Quake', '🌋', { stun: 2, knock: 6, radius: 8 }, 'Shatter the ground, stunning all around you.'],
    ['shield', 'Stone Skin', '🛡️', {}, 'Encase yourself in stone: 60% less damage.'],
    ['rain', 'Boulder Rain', '🪨', { stun: 0.4 }, 'Boulders crash down around the cursor.'],
    ['strike', "Titan's Fist", '👊', { radius: 4, stun: 1, delay: 0.45, dmg: 130 }, 'A giant stone fist slams the cursor.'],
    ['orbit', 'Rock Orbit', '🌑', {}, 'Boulders orbit you, crushing anything they touch.'],
    ['wave', 'Landslide', '⛰️', { knock: 9 }, 'A wave of rubble rolls forward.'],
    ['zone', 'Quicksand', '🏜️', { slow: 0.6 }, 'The ground swallows and slows the dead.'],
    ['ultimate', 'Continental Crush', '🌍', { style: 'cataclysm' }],
    ['ultimate', 'Tectonic Rupture', '🌋', { style: 'eruption' }],
    ['ultimate', "Gaia's Wrath", '🗿', { style: 'apocalypse' }],
  ],
  lightning: [
    ['projectile', 'Spark Bolt', '⚡', { dmg: 13, cd: 0.2, speed: 48, size: 0.24, chain: 2, stun: 0.1 }, 'A bolt that leaps to 2 more enemies.'],
    ['strike', 'Thunder Strike', '🌩️', { stun: 1 }, 'Lightning from the heavens smites the cursor.'],
    ['chain', 'Chain Lightning', '⛓️', { stun: 0.4 }, 'Lightning arcs between up to 7 enemies.'],
    ['storm', 'Tempest', '🌪️', {}, 'Become the eye of a storm for 6 seconds.'],
    ['beam', 'Plasma Ray', '🔷', { stun: 0.2 }, 'A ray of pure plasma.'],
    ['orbit', 'Ball Lightning', '🔮', { stun: 0.2 }, 'Crackling orbs circle you.'],
    ['zone', 'Static Field', '⚡', { stun: 0.15 }, 'An electrified field that keeps foes stunned.'],
    ['rain', 'Thunder Rain', '🌧️', { stun: 0.4 }, 'Countless bolts strike the area.'],
    ['nova', 'Voltage Nova', '💥', { stun: 1.2 }, 'Discharge everything at once around you.'],
    ['ultimate', "Thunder God's Verdict", '🌩️', { style: 'judgment' }],
    ['ultimate', 'Raijin Storm', '⚡', { style: 'apocalypse' }],
    ['ultimate', 'Railgun of the Gods', '🔱', { style: 'annihilation' }],
  ],
  ice: [
    ['projectile', 'Frost Shard', '🧊', { dmg: 14, cd: 0.22, speed: 36, size: 0.28, pierce: 2, slow: 0.4 }, 'A piercing icicle that chills its targets.'],
    ['nova', 'Frost Nova', '❄️', { freeze: 2.2, radius: 7.5 }, 'Flash-freeze every enemy around you.'],
    ['zone', 'Blizzard', '🌨️', { slow: 0.55 }, 'A freezing storm at the cursor.'],
    ['projectile', 'Glacial Spike', '🔱', { dmg: 160, mana: 40, cd: 8, speed: 24, size: 0.75, pierce: 99, slow: 0.6, life: 2 }, 'A colossal lance of ice that pierces every enemy in a line.'],
    ['rain', 'Icicle Rain', '🧊', { slow: 0.4 }, 'Icicles plunge from the sky.'],
    ['orbit', 'Frozen Orbit', '💠', { slow: 0.5 }, 'Ice crystals circle and chill.'],
    ['beam', 'Cryo Beam', '🥶', { slow: 0.6 }, 'A beam of absolute cold.'],
    ['wave', 'Avalanche', '🏔️', { freeze: 1 }, 'A wall of snow buries and freezes.'],
    ['shield', 'Ice Armor', '🛡️', {}, 'A shell of ice: 60% less damage.'],
    ['ultimate', 'Absolute Zero', '🥶', { style: 'stasis' }],
    ['ultimate', 'Glacier Fall', '🏔️', { style: 'cataclysm' }],
    ['ultimate', 'Eternal Winter', '❄️', { style: 'apocalypse' }],
  ],
  light: [
    ['projectile', 'Holy Bolt', '✨', { dmg: 24, cd: 0.3 }, 'A swift bolt of radiant light.'],
    ['nova', 'Radiant Burst', '🌟', { stun: 0.6 }, 'Blinding light bursts around you.'],
    ['zone', 'Sanctuary', '🕊️', { at: 'player', healPs: 8 }, 'Holy ground burns the undead and heals you.'],
    ['heal', 'Divine Mend', '💖', {}, 'Restore 35% of your health.'],
    ['beam', 'Holy Lance', '🔆', {}, 'A spear of pure light.'],
    ['orbit', 'Seraph Halo', '😇', {}, 'Angelic lights orbit you.'],
    ['strike', 'Smite', '⚡', { stun: 1 }, 'Heaven strikes the cursor.'],
    ['rain', 'Starfall', '🌠', {}, 'Stars fall on the dead.'],
    ['shield', 'Aegis', '🛡️', { reduction: 0.65 }, 'A divine shield: 65% less damage.'],
    ['ultimate', 'Judgment', '⚖️', { style: 'judgment' }],
    ['ultimate', "Heaven's Gate", '🌅', { style: 'annihilation' }],
    ['ultimate', 'Genesis Nova', '☀️', { style: 'eruption' }],
  ],
  dark: [
    ['projectile', 'Shadow Bolt', '🌑', { leech: 0.03 }, 'A bolt of shadow that drains life.'],
    ['nova', 'Umbral Burst', '🖤', { slow: 0.4 }, 'Darkness explodes outward.'],
    ['vortex', 'Void Rift', '🕳️', {}, 'A rift in the void devours enemies.'],
    ['spikes', 'Shadow Tendrils', '🦑', { stun: 0.6 }, 'Tendrils of shadow rise from the ground.'],
    ['zone', 'Night Veil', '🌒', { slow: 0.5 }, 'A patch of endless night.'],
    ['judgment', 'Soul Reap', '💀', { dmg: 120, radius: 14, leech: 0.05 }, 'Reap the souls of every nearby foe.'],
    ['beam', 'Abyss Ray', '🌘', {}, 'A beam from the abyss.'],
    ['orbit', 'Wraith Orbit', '👻', {}, 'Wraiths circle you.'],
    ['meteor', 'Dark Star', '🌑', {}, 'A dead star falls on the cursor.'],
    ['ultimate', 'Black Hole', '🕳️', { style: 'singularity' }],
    ['ultimate', 'Eternal Night', '🌑', { style: 'apocalypse' }],
    ['ultimate', 'Abyssal Annihilation', '👁️', { style: 'cataclysm' }],
  ],
  poison: [
    ['projectile', 'Venom Spit', '🧪', { burn: 5, explode: 1.4 }, 'A glob of venom that splashes and poisons.'],
    ['zone', 'Toxic Cloud', '☁️', { burn: 6 }, 'A cloud of poison at the cursor.'],
    ['rain', 'Acid Rain', '🌧️', { burn: 4 }, 'Corrosive rain.'],
    ['nova', 'Plague Nova', '☣️', { burn: 10 }, 'Release a burst of plague.'],
    ['barrage', 'Serpent Barrage', '🐍', { burn: 5 }, 'A fan of venomous serpents.'],
    ['wave', 'Miasma Wave', '🌫️', { burn: 8 }, 'A rolling wave of toxic fog.'],
    ['beam', 'Corrosive Beam', '🟢', { burn: 6 }, 'A beam of acid.'],
    ['orbit', 'Venom Orbs', '🫧', { burn: 6 }, 'Poison orbs circle you.'],
    ['heal', 'Antidote', '💚', { heal: 0.3 }, 'Purge toxins and heal 30%.'],
    ['ultimate', 'Pandemic', '☣️', { style: 'eruption' }],
    ['ultimate', "Hydra's Breath", '🐉', { style: 'annihilation' }],
    ['ultimate', 'Toxic Apocalypse', '☠️', { style: 'apocalypse' }],
  ],
  plant: [
    ['projectile', 'Thorn Shot', '🌵', { pierce: 1, burn: 3 }, 'Thorns that pierce and bleed.'],
    ['spikes', 'Bramble Spikes', '🌿', { slow: 0.5 }, 'Brambles erupt toward the cursor.'],
    ['nova', 'Spore Burst', '🍄', { stun: 0.8 }, 'Stunning spores explode around you.'],
    ['turret', 'Carnivorous Plant', '🪴', {}, 'Plant a man-eating flower that spits seeds.'],
    ['zone', 'Vine Prison', '🌱', { slow: 0.7 }, 'Vines entangle the dead.'],
    ['barrage', 'Leaf Storm', '🍃', { count: 12 }, 'A storm of razor leaves.'],
    ['heal', 'Photosynthesis', '🌻', {}, 'Absorb light and heal 35%.'],
    ['wave', 'Root Wave', '🌳', { stun: 0.8 }, 'Roots tear through the ground.'],
    ['rain', 'Seed Bombs', '🌰', {}, 'Exploding seeds rain down.'],
    ['ultimate', "World Tree's Wrath", '🌳', { style: 'eruption' }],
    ['ultimate', 'Jungle Apocalypse', '🌴', { style: 'apocalypse' }],
    ['ultimate', 'Blossom of Ruin', '🌸', { style: 'singularity' }],
  ],
  steel: [
    ['projectile', 'Steel Dagger', '🗡️', { dmg: 20, pierce: 2, speed: 40, size: 0.3 }, 'Thrown daggers that pierce.'],
    ['barrage', 'Blade Fan', '⚔️', { explode: 0, pierce: 3, count: 9 }, 'A fan of flying swords.'],
    ['rain', 'Sword Rain', '🗡️', {}, 'Swords fall from the sky.'],
    ['shield', 'Iron Maiden', '🛡️', { reduction: 0.7 }, 'Iron armor: 70% less damage.'],
    ['orbit', 'Spinning Blades', '🌀', { count: 6 }, 'Blades spin around you.'],
    ['strike', 'Guillotine', '🪓', { radius: 2.6, dmg: 150 }, 'A giant blade falls on the cursor.'],
    ['spikes', 'Spear Line', '🔱', {}, 'Spears burst from the ground.'],
    ['vortex', 'Steel Tornado', '🌪️', {}, 'A tornado of blades.'],
    ['turret', 'Ballista', '🏹', {}, 'Summon a ballista that fires bolts.'],
    ['ultimate', 'Excalibur Descent', '⚔️', { style: 'cataclysm' }],
    ['ultimate', 'Infinite Armory', '🗡️', { style: 'apocalypse' }],
    ['ultimate', 'Iron Storm', '⚙️', { style: 'singularity' }],
  ],
  crystal: [
    ['projectile', 'Crystal Shard', '💎', { pierce: 1, explode: 1.2 }, 'A shard that shatters on impact.'],
    ['nova', 'Prism Burst', '🔷', {}, 'Crystals explode around you.'],
    ['beam', 'Prism Ray', '🌈', {}, 'A refracted beam of light.'],
    ['spikes', 'Crystal Spikes', '💠', {}, 'Crystal spires burst from the ground.'],
    ['orbit', 'Crystal Orbit', '🔮', {}, 'Crystals orbit you.'],
    ['rain', 'Gem Rain', '💎', {}, 'Gems rain from the sky.'],
    ['shield', 'Crystal Fortress', '🛡️', {}, 'A crystal shell: 60% less damage.'],
    ['barrage', 'Refraction Barrage', '✨', {}, 'A fan of crystal shards.'],
    ['turret', 'Crystal Turret', '🔷', {}, 'A crystal that fires shards.'],
    ['ultimate', 'Diamond Cataclysm', '💎', { style: 'cataclysm' }],
    ['ultimate', 'Prismatic Annihilation', '🌈', { style: 'annihilation' }],
    ['ultimate', 'Crystal Apocalypse', '❄️', { style: 'eruption' }],
  ],
  sound: [
    ['projectile', 'Sonic Pulse', '🎵', { pierce: 3, knock: 2, speed: 34 }, 'A pulse of sound that passes through crowds.'],
    ['nova', 'Shockwave', '📢', { knock: 10, stun: 0.5 }, 'A deafening blast around you.'],
    ['beam', 'Resonance Ray', '🔊', { stun: 0.3 }, 'A focused beam of sound.'],
    ['shield', 'Sound Barrier', '🛡️', {}, 'Vibrations deflect 60% of damage.'],
    ['barrage', 'Echo Barrage', '🎶', {}, 'A fan of resonant echoes.'],
    ['wave', 'Sonic Boom', '💥', { stun: 0.6 }, 'A sonic boom sweeps forward.'],
    ['turret', 'Speaker Totem', '📯', {}, 'A totem blasts sound at enemies.'],
    ['strike', 'Bass Drop', '🥁', { radius: 4.5, stun: 1 }, 'A crushing bass hit at the cursor.'],
    ['zone', 'Siren Song', '🎼', { slow: 0.6 }, 'An entrancing song that slows foes.'],
    ['ultimate', 'Symphony of Destruction', '🎻', { style: 'eruption' }],
    ['ultimate', 'Requiem', '🎹', { style: 'judgment' }],
    ['ultimate', 'Big Bang Crescendo', '🔊', { style: 'annihilation' }],
  ],
  spatial: [
    ['projectile', 'Rift Bolt', '🌀', { pierce: 1, speed: 34 }, 'A bolt of folded space.'],
    ['beam', 'Space Cut', '✂️', { width: 0.8, duration: 0.6, dmg: 260 }, 'Slice space itself in a line.'],
    ['nova', 'Warp Nova', '🌌', { stun: 0.6 }, 'Space ripples around you.'],
    ['vortex', 'Dimensional Rift', '🕳️', {}, 'A rift pulls enemies into another dimension.'],
    ['barrage', 'Portal Barrage', '🚪', {}, 'Bolts erupt from portals.'],
    ['strike', 'Space Fold', '🔲', {}, 'Crush the space at the cursor.'],
    ['shield', 'Phase Shield', '🛡️', {}, 'Shift half out of reality: 60% less damage.'],
    ['rain', 'Starfield', '🌠', {}, 'Stars fall from a rift in the sky.'],
    ['orbit', 'Orbiting Rifts', '🪐', {}, 'Rifts circle you.'],
    ['ultimate', 'Dimension Collapse', '🌌', { style: 'singularity' }],
    ['ultimate', 'World Slash', '✂️', { style: 'annihilation' }],
    ['ultimate', 'Big Crunch', '🌀', { style: 'cataclysm' }],
  ],
  time: [
    ['projectile', 'Chrono Bolt', '⏳', { slow: 0.3 }, 'A bolt that slows time for its target.'],
    ['zone', 'Slow Field', '⌛', { slow: 0.8 }, 'Time nearly stops inside the field.'],
    ['heal', 'Rewind', '🔄', { heal: 0.4 }, 'Rewind your wounds: heal 40%.'],
    ['timestop', 'Time Stop', '⏸️', {}, 'Stop time for every enemy for 4 seconds.'],
    ['barrage', 'Clockwork Barrage', '⚙️', {}, 'A fan of clockwork gears.'],
    ['orbit', 'Hour Hands', '🕰️', {}, 'Clock hands sweep around you.'],
    ['nova', 'Entropy Burst', '⌚', { stun: 0.8 }, 'Accelerate decay around you.'],
    ['rain', 'Temporal Rain', '⏱️', {}, 'Moments fall like rain.'],
    ['beam', 'Chrono Beam', '🔆', { slow: 0.5 }, 'A beam that ages everything it touches.'],
    ['ultimate', 'The World Stops', '⏹️', { style: 'stasis' }],
    ['ultimate', 'Time Collapse', '⌛', { style: 'singularity' }],
    ['ultimate', 'End of Eternity', '♾️', { style: 'judgment' }],
  ],
  gravity: [
    ['projectile', 'Gravity Orb', '🟣', { explode: 1.6, stun: 0.1 }, 'A dense orb that crushes on impact.'],
    ['vortex', 'Gravity Well', '🕳️', {}, 'A well that pulls enemies together.'],
    ['strike', 'Crushing Force', '⬇️', { radius: 3.6, stun: 1 }, 'Gravity crushes the cursor area.'],
    ['nova', 'Repulse', '💫', { knock: 12 }, 'Push every enemy away from you.'],
    ['rain', 'Asteroid Rain', '☄️', {}, 'Asteroids rain down.'],
    ['meteor', 'Meteor Pull', '☄️', {}, 'Drag a meteor from orbit.'],
    ['orbit', 'Orbiting Moons', '🌑', {}, 'Moons orbit you.'],
    ['beam', 'Graviton Beam', '🟪', {}, 'A beam of crushing gravity.'],
    ['zone', 'Heavy Field', '🪐', { slow: 0.6 }, 'Gravity triples inside the field.'],
    ['ultimate', 'Event Horizon', '🕳️', { style: 'singularity' }],
    ['ultimate', 'Planet Fall', '🪐', { style: 'cataclysm' }],
    ['ultimate', 'Gravity Collapse', '🌌', { style: 'eruption' }],
  ],
  blood: [
    ['projectile', 'Blood Bolt', '🩸', { leech: 0.04 }, 'A bolt that heals you for part of its damage.'],
    ['nova', 'Crimson Nova', '💥', { leech: 0.05 }, 'Blood bursts outward and returns to you.'],
    ['spikes', 'Blood Spikes', '🔺', { leech: 0.03 }, 'Spikes of hardened blood.'],
    ['zone', 'Hemorrhage', '🩸', { burn: 6, leech: 0.02 }, 'A pool of blood that bleeds foes.'],
    ['beam', 'Sanguine Ray', '🔴', { leech: 0.04 }, 'A draining ray.'],
    ['orbit', 'Blood Orbit', '❤️', { leech: 0.04 }, 'Orbs of blood circle you.'],
    ['heal', 'Transfusion', '💉', {}, 'Heal 35% of your health.'],
    ['rain', 'Blood Rain', '🌧️', { leech: 0.02 }, 'Crimson rain.'],
    ['shield', 'Crimson Shield', '🛡️', {}, 'A shield of blood: 60% less damage.'],
    ['ultimate', 'Blood Moon', '🌕', { style: 'apocalypse', leech: 0.02 }],
    ['ultimate', 'Crimson Cataclysm', '🩸', { style: 'cataclysm', leech: 0.02 }],
    ['ultimate', 'Sea of Blood', '🌊', { style: 'eruption', leech: 0.02 }],
  ],
  mirror: [
    ['projectile', 'Mirror Shard', '🪞', { pierce: 2 }, 'A shard of mirror glass.'],
    ['shield', 'Reflect Shield', '🛡️', { reduction: 0.75 }, 'A mirror shell: 75% less damage.'],
    ['turret', 'Mirror Clone', '👥', {}, 'A reflection of you that casts with you.'],
    ['barrage', 'Kaleidoscope', '🔮', {}, 'A fan of mirrored reflections.'],
    ['beam', 'Refraction Beam', '🔆', {}, 'A beam bent through mirrors.'],
    ['nova', 'Shatter Nova', '💥', {}, 'Mirrors shatter around you.'],
    ['orbit', 'Mirror Orbit', '🪩', {}, 'Mirrors orbit you.'],
    ['rain', 'Glass Rain', '🔷', {}, 'Broken glass rains down.'],
    ['zone', 'Hall of Mirrors', '🏛️', { stun: 0.2 }, 'Enemies inside are lost in reflections.'],
    ['ultimate', 'Infinite Reflection', '♾️', { style: 'judgment' }],
    ['ultimate', 'Shattered World', '💔', { style: 'eruption' }],
    ['ultimate', 'Mirror Dimension', '🪞', { style: 'annihilation' }],
  ],
  mercury: [
    ['projectile', 'Quicksilver Bullet', '☿', { dmg: 20, speed: 44, pierce: 1 }, 'A bullet of liquid metal.'],
    ['beam', 'Mercury Whip', '〰️', { duration: 0.5, dmg: 240 }, 'A whip of liquid metal.'],
    ['spikes', 'Liquid Metal Spikes', '🔩', {}, 'Metal spikes burst from the ground.'],
    ['wave', 'Quicksilver Wave', '🌊', {}, 'A wave of liquid metal.'],
    ['orbit', 'Mercury Orbs', '🔘', {}, 'Liquid metal orbs circle you.'],
    ['rain', 'Metal Rain', '🌧️', {}, 'Molten metal falls.'],
    ['shield', 'Living Armor', '🛡️', {}, 'Liquid armor: 60% less damage.'],
    ['turret', 'Mercury Golem', '🤖', {}, 'A golem of metal fires at enemies.'],
    ['zone', 'Toxic Vapor', '☁️', { burn: 5 }, 'Poisonous mercury vapor.'],
    ['ultimate', 'Silver Tide', '🌊', { style: 'eruption' }],
    ['ultimate', 'Quicksilver Storm', '🌪️', { style: 'apocalypse' }],
    ['ultimate', "Alchemist's Ruin", '⚗️', { style: 'cataclysm' }],
  ],
  dream: [
    ['projectile', 'Dream Orb', '🌙', { slow: 0.2 }, 'A drowsy dream orb.'],
    ['zone', 'Lullaby', '💤', { stun: 0.4 }, 'Enemies inside fall asleep.'],
    ['nova', 'Nightmare Burst', '😱', { stun: 1.5 }, 'Terrify every nearby enemy.'],
    ['barrage', 'Phantom Barrage', '👻', {}, 'Phantoms hunt your foes.'],
    ['orbit', 'Dreamcatcher', '🕸️', {}, 'Dreamcatchers circle you.'],
    ['heal', 'Sweet Dreams', '💤', {}, 'Heal 35% of your health.'],
    ['rain', 'Starlight', '⭐', {}, 'Dream stars fall.'],
    ['beam', 'Illusion Beam', '🌈', {}, 'A beam of pure illusion.'],
    ['turret', 'Sleepwalker', '🛏️', {}, 'A sleepwalking spirit casts at foes.'],
    ['ultimate', 'Eternal Slumber', '😴', { style: 'stasis' }],
    ['ultimate', 'Nightmare Realm', '👁️', { style: 'singularity' }],
    ['ultimate', 'Dream Apocalypse', '🌌', { style: 'apocalypse' }],
  ],
};

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

function build() {
  const out = {};
  for (const [element, kit] of Object.entries(KITS)) {
    if (kit.length !== 12) throw new Error(`${element} grimoire must have 12 spells`);
    kit.forEach(([type, name, icon, o = {}, desc], i) => {
      const unlock = UNLOCKS[i];
      const def = DEF[type] || {};
      const scale = 1 + 0.045 * (unlock - 1);
      const s = { ...def, ...o };
      if (s.dmg && o.dmg == null) s.dmg = Math.round(def.dmg * scale);
      if (type === 'ultimate' && o.dmg == null) s.dmg = Math.round(def.dmg * (1 + 0.06 * (unlock - 1)));
      const id = `${element}_${slug(name)}`;
      out[id] = {
        id, element, name, icon, type, unlock, page: i, ult: type === 'ultimate', custom: type === 'custom' || !!o.custom,
        basic: i === 0,
        ...s,
        desc: desc || ULT_DESC[s.style],
      };
    });
  }
  return out;
}

export const SKILLS = build();

/** The 12 spells of one grimoire, in book order. */
export const skillsOf = (element) => Object.values(SKILLS).filter((s) => s.element === element).sort((a, b) => a.page - b.page);
export const basicOf = (element) => skillsOf(element)[0];

// ── Gacha ──
export const PULL_COST = 400;
export const PULL10_COST = 3600;
export const MAX_STARS = 5;
export const PITY_LEGENDARY = 50;
