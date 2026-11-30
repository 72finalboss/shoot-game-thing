/**
 * heroicData.js — Core configuration, weapon categories, 6 mini-arena layouts,
 * tournament roster, hard caps, and synced tier draft schedule for Heroic (GDD v4.0).
 */
(function () {
    'use strict';

    const HEROIC_CONFIG = Object.freeze({
        MAX_PLAYERS: 12,
        STARTING_LIVES: 5,
        FEVER_START_ROUND: 10,
        FEVER_LIFE_LOSS: 2,
        PHASE_DURATIONS: Object.freeze({
            DRAFT_0: 18,
            PREVIEW: 15,
            COMBAT: 75,
            OVERTIME: 30,
            FINAL_COLLAPSE: 15,
            ROUND_END: 3.5,
            DRAFT: 18
        }),
        ACTIVE_LOCK_SECONDS: 5,
        WORLD_UNITS_PER_METER: 2.4, // 3 * 0.8 scale -> crisp tactical distances
        RADAR_PING_START_SEC: 25,
        RADAR_PING_INTERVAL_SEC: 15,
        RADAR_PING_DURATION_SEC: 2,
        RADAR_PING_RADIUS: 14.5,    // 6m * 2.4
        CAPTURE_RADIUS: 8.2,        // 3.4m * 2.4
        CAPTURE_HOLD_SECONDS: 3.0,
        ZONE_OVERTIME_DPS: 8,
        ZONE_COLLAPSE_DPS: 22,
        MAX_REROLLS: 3,
        STARTING_REROLLS: 1,
        SLOTS: Object.freeze({
            ACTIVE: 2,
            HEROIC: 1,
            PASSIVE_BASE: 5,
            PASSIVE_MAX: 6
        })
    });

    const HARD_CAPS = Object.freeze({
        damageBonusPct: 0.18,       // +18% max outgoing damage
        rpmBonusPct: 0.12,          // +12% max fire rate
        dotDmgPer5s: 15,            // 15 dmg / 5s DoT & proc cap
        maxHpBonusPct: 0.35,        // +35% max HP
        maxArmorFlat: 30,           // +30 max armor
        moveSpeedBonusPct: 0.20,    // +20% move speed
        recoilReductionPct: 0.45,   // -45% max recoil reduction
        handlingBonusPct: 0.40,     // +40% reload / ADS / draw speed
        healPerRoundCap: 60         // 60 HP/round max healing from cards
    });

    // Weapon categories randomly assigned per 1v1 pair during the 10s Preview phase
    const WEAPON_CATEGORIES = Object.freeze([
        {
            id: 'AR_CARBINE',
            label: 'ASSAULT / CARBINE',
            weapons: ['an94', 'm4a1', 'beryl', 'akm', 'scarl', 'aug', 'famas', 'g36', 'ace32', 'asval']
        },
        {
            id: 'SMG',
            label: 'SMG / PDW',
            weapons: ['vector', 'mp5sd', 'mp5', 'p90', 'ump45', 'mp5k', 'thompson']
        },
        {
            id: 'SNIPER_DMR',
            label: 'SNIPER / DMR',
            weapons: ['dsr1', 'AWP', 'barrett', 'mosin', 'm200', 'trg42', 'mk14', 'vss']
        },
        {
            id: 'SHOTGUN',
            label: 'SHOTGUN',
            weapons: ['spas12', 'benellim4', 'aa12']
        },
        {
            id: 'LMG',
            label: 'LMG / HEAVY',
            weapons: ['m249', 'pkm', 'rpd', 'm60', 'dp28']
        },
        {
            id: 'SIDEARM',
            label: 'SIDEARM',
            weapons: ['deagle', 'g17', 'm1911', 'fiveseven', 'm9', 'revolver']
        }
    ]);

    // 4 Real GLB 3D Maps for Heroic Mode (elevated plane Y = 180, well clear of base maps)
    const ARENA_BASE_Y = 180;
    const MINI_ARENAS = Object.freeze([
        {
            id: 'tdm_v2',
            name: 'TDM COMPOUND',
            style: 'TDM_V2',
            styleLabel: 'MULTI-TIER ARENA',
            glbUrl: 'map/fps_tdm_map_version_2.glb',
            scale: 1.0,
            floorOffsetY: 0,
            maxSpawnHeight: 5.5,
            size: 82,
            sizeX: 82,
            sizeZ: 62,
            offsetX: -420,
            offsetZ: -420,
            playableBoundsLocal: Object.freeze({ minX: -40.5, maxX: 40.5, minZ: -30.5, maxZ: 30.5 }),
            voidCutouts: Object.freeze([]),
            accentHex: 0x00ffc8
        },
        {
            id: 'bathhouse',
            name: 'ANCIENT BATHHOUSE',
            style: 'BATHHOUSE',
            styleLabel: 'MARBLE COURTYARD',
            glbUrl: 'map/ancient_bath_house_-_modular_set.glb',
            scale: 240.0,
            floorOffsetY: 0,
            maxSpawnHeight: 4.5,
            size: 66,
            sizeX: 40,
            sizeZ: 66.4,
            offsetX: 420,
            offsetZ: -420,
            playableBoundsLocal: Object.freeze({ minX: -26.0, maxX: 14.0, minZ: -33.2, maxZ: 33.2 }),
            voidCutouts: Object.freeze([
                Object.freeze({ minX: -7.2, maxX: 14.4, minZ: 25.6, maxZ: 33.6 })
            ]),
            accentHex: 0xf59e0b
        },
        {
            id: 'lowpoly_fps',
            name: 'LOW-POLY OUTPOST',
            style: 'LOWPOLY_FPS',
            styleLabel: 'TACTICAL COMPOUND',
            glbUrl: 'map/low-poly_fps_map.glb',
            scale: 1.1,
            floorOffsetY: -0.02,
            maxSpawnHeight: 4.5,
            size: 196,
            sizeX: 196.3,
            sizeZ: 68.4,
            offsetX: -420,
            offsetZ: 420,
            playableBoundsLocal: Object.freeze({ minX: -52.0, maxX: 52.0, minZ: -30.0, maxZ: 30.0 }),
            voidCutouts: Object.freeze([]),
            accentHex: 0x38bdf8
        },
        {
            id: 'concrete_yard',
            name: 'CONCRETE YARD',
            style: 'CONCRETE_YARD',
            styleLabel: 'INDUSTRIAL CQB',
            glbUrl: 'map/d597c240f2f44be8bb862169214fa4a9.glb',
            scale: 1.15,
            floorOffsetY: 0,
            maxSpawnHeight: 3.8,
            hideNodeRegex: /man\s*1\.8m/i,
            size: 68,
            sizeX: 48.4,
            sizeZ: 68.5,
            offsetX: 420,
            offsetZ: 420,
            playableBoundsLocal: Object.freeze({ minX: -24.2, maxX: 24.2, minZ: -34.2, maxZ: 34.3 }),
            voidCutouts: Object.freeze([
                Object.freeze({ minX: -3.4, maxX: 24.8, minZ: -35.0, maxZ: -28.0 }),
                Object.freeze({ minX: 17.2, maxX: 24.8, minZ: -28.0, maxZ: 16.0 }),
                Object.freeze({ minX: -24.8, maxX: -3.8, minZ: 16.0, maxZ: 24.0 }),
                Object.freeze({ minX: -24.8, maxX: 3.2, minZ: 24.0, maxZ: 35.0 })
            ]),
            accentHex: 0x00ffc8
        }
    ]);

    // 11 AI Competitors (Player + 11 Bots = 12-player tournament)
    const AI_COMPETITORS = Object.freeze([
        { id: 'bot_1',  name: 'VORTEX',  skill: 0.78, style: 'AGGRESSIVE' },
        { id: 'bot_2',  name: 'SPECTRE', skill: 0.74, style: 'TACTICAL' },
        { id: 'bot_3',  name: 'KESTREL', skill: 0.71, style: 'PRECISION' },
        { id: 'bot_4',  name: 'WARDEN',  skill: 0.68, style: 'DEFENSIVE' },
        { id: 'bot_5',  name: 'CIPHER',  skill: 0.65, style: 'TACTICAL' },
        { id: 'bot_6',  name: 'SABLE',   skill: 0.62, style: 'AGGRESSIVE' },
        { id: 'bot_7',  name: 'TALON',   skill: 0.60, style: 'PRECISION' },
        { id: 'bot_8',  name: 'APEX-7',  skill: 0.58, style: 'AGGRESSIVE' },
        { id: 'bot_9',  name: 'DRIFT',   skill: 0.54, style: 'MOBILITY' },
        { id: 'bot_10', name: 'ECHO-9',  skill: 0.50, style: 'DEFENSIVE' },
        { id: 'bot_11', name: 'VECTOR',  skill: 0.46, style: 'MOBILITY' }
    ]);

    // Synced Tier Draft Schedule (Section 3 of GDD)
    function getDraftTierTemplate(draftIndex) {
        if (draftIndex <= 0) return ['C', 'C', 'C'];
        if (draftIndex === 1) return ['C', 'C', 'R'];
        if (draftIndex === 2) return ['C', 'R', 'R'];
        if (draftIndex === 6 || draftIndex === 11 || (draftIndex > 11 && (draftIndex - 11) % 5 === 0)) {
            return ['H', 'H', 'H'];
        }
        if (draftIndex === 3 || draftIndex === 4 || draftIndex === 7 || draftIndex === 9) {
            return ['R', 'R', 'E'];
        }
        return ['R', 'E', 'E'];
    }

    const TIERS = Object.freeze({
        C: { id: 'C', label: 'COMMON', color: '#9BA6B2' },
        R: { id: 'R', label: 'RARE',   color: '#4DA6FF' },
        E: { id: 'E', label: 'EPIC',   color: '#C07CFF' },
        H: { id: 'H', label: 'HEROIC', color: '#00FFC8' }
    });

    const TAGS = Object.freeze({
        GUN:       { id: 'GUN',       label: 'FIREPOWER', color: '#F59E0B' },
        MOBILITY:  { id: 'MOBILITY',  label: 'MOBILITY',  color: '#38BDF8' },
        TACTICAL:  { id: 'TACTICAL',  label: 'TACTICAL',  color: '#A78BFA' },
        DEFENSE:   { id: 'DEFENSE',   label: 'DEFENSE',   color: '#34D399' },
        HEAL:      { id: 'HEAL',      label: 'RECOVERY',  color: '#4ADE80' },
        ELEMENTAL: { id: 'ELEMENTAL', label: 'ELEMENTAL', color: '#FB7185' },
        RECKLESS:  { id: 'RECKLESS',  label: 'RECKLESS',  color: '#F87171' },
        META:      { id: 'META',      label: 'META',      color: '#00FFC8' }
    });

    const SYNERGIES = Object.freeze([
        { id: 'GUN',       tag: 'GUN',       minCount: 3, name: 'GUNSLINGER CADENCE',  desc: '+6% Fire Rate (RPM).' },
        { id: 'MOBILITY',  tag: 'MOBILITY',  minCount: 3, name: 'MOMENTUM FLOW',       desc: '-10% Active Skill Cooldowns.' },
        { id: 'TACTICAL',  tag: 'TACTICAL',  minCount: 3, name: 'INTEL OVERWATCH',     desc: 'Reveals opponent Active Skill cooldowns during combat.' },
        { id: 'DEFENSE',   tag: 'DEFENSE',   minCount: 3, name: 'AEGIS INSULATION',    desc: 'Immune to all Elemental Rounds status effects.' },
        { id: 'ELEMENTAL', tag: 'ELEMENTAL', minCount: 3, name: 'CATALYST RESONANCE',  desc: '+0.8s elemental duration and -20% elemental ICD.' },
        { id: 'RECKLESS',  tag: 'RECKLESS',  minCount: 3, name: 'ADRENALINE SURGE',    desc: 'Below 50% HP: +6% damage, +8% move speed, +10% ADS speed.' },
        { id: 'WELL_PREPARED', tag: 'DISTINCT', minCount: 6, name: 'WELL-PREPARED',    desc: '6 distinct tags: +2% all positive stats; -2% recoil, hitbox & cooldowns.' }
    ]);

    // Complete 58-Card Catalog (GDD v4.0 — English Localization)
    // tier: 'C' | 'R' | 'E' | 'H', type: 'P' (Passive) | 'A' (Active)
    const CARDS = Object.freeze([
        // ==================== SYSTEM 1: FIREPOWER (12) ====================
        {
            id: 'quick_hands', name: 'QUICK HANDS', tier: 'C', type: 'P', system: 'FIREPOWER',
            tags: ['GUN'],
            desc: '+25% reload speed and weapon draw speed.',
            modifiers: { reloadSpeedPct: 0.25, drawSpeedPct: 0.25 }
        },
        {
            id: 'extended_mag', name: 'EXTENDED MAG', tier: 'C', type: 'P', system: 'FIREPOWER',
            tags: ['GUN'],
            desc: '+30% magazine capacity.',
            modifiers: { magSizePct: 0.30 }
        },
        {
            id: 'stabilized_barrel', name: 'STABILIZED BARREL', tier: 'C', type: 'P', system: 'FIREPOWER',
            tags: ['GUN'],
            desc: '-20% vertical recoil, -25% movement spread.',
            modifiers: { recoilPct: -0.20, moveSpreadPct: -0.25 }
        },
        {
            id: 'hawk_eye', name: 'HAWK EYE', tier: 'C', type: 'P', system: 'FIREPOWER',
            tags: ['GUN'],
            desc: '+20% ADS speed; reveals enemy health bar on crosshair hover.',
            modifiers: { adsSpeedPct: 0.20 },
            flags: { hawkEye: true }
        },
        {
            id: 'high_velocity', name: 'HIGH VELOCITY', tier: 'R', type: 'P', system: 'FIREPOWER',
            tags: ['GUN'],
            desc: '+30% projectile velocity, -25% bullet drop.',
            modifiers: { bulletSpeedPct: 0.30, bulletDropPct: -0.25 }
        },
        {
            id: 'long_barrel', name: 'LONG BARREL', tier: 'R', type: 'P', system: 'FIREPOWER',
            tags: ['GUN'],
            desc: '+20% damage falloff start distance.',
            modifiers: { falloffRangePct: 0.20 }
        },
        {
            id: 'hollow_point', name: 'HOLLOW POINT', tier: 'R', type: 'P', system: 'FIREPOWER',
            tags: ['GUN', 'RECKLESS'],
            desc: '+10% headshot damage, -10% limb damage.',
            modifiers: { headshotDmgPct: 0.10, limbDmgPct: -0.10 }
        },
        {
            id: 'final_round', name: 'FINAL ROUND', tier: 'R', type: 'P', system: 'FIREPOWER',
            tags: ['GUN', 'RECKLESS'],
            desc: 'Last 3 rounds in magazine deal +20% damage; loud shot reveals position.',
            flags: { finalRound: true }
        },
        {
            id: 'suppressor', name: 'SUPPRESSOR', tier: 'R', type: 'P', system: 'FIREPOWER',
            tags: ['GUN'],
            desc: 'Quiet gunfire, hidden from Radar Ping while firing; -8% long-range damage.',
            modifiers: { longRangeDmgPct: -0.08 },
            flags: { suppressed: true }
        },
        {
            id: 'overclocked_barrel', name: 'OVERCLOCKED BARREL', tier: 'E', type: 'P', system: 'FIREPOWER',
            tags: ['GUN', 'RECKLESS'],
            desc: '+10% fire rate (RPM), +20% vertical recoil.',
            modifiers: { rpmPct: 0.10, recoilPct: 0.20 }
        },
        {
            id: 'devastating_shot', name: 'DEVASTATING SHOT', tier: 'H', type: 'P', system: 'FIREPOWER',
            tags: ['GUN'],
            desc: 'First shot after each reload deals +35% damage (max +15 dmg; never 1-shots from 100 HP).',
            flags: { devastatingShot: true }
        },
        {
            id: 'big_bullet', name: 'BIG BULLET', tier: 'H', type: 'P', system: 'FIREPOWER',
            tags: ['GUN'],
            desc: 'First 10% of round\'s 1st magazine (min 1, 5% LMG) pierces all walls at 70% damage until spent or reloaded.',
            flags: { bigBullet: true }
        },

        // ==================== SYSTEM 2: MOBILITY (9) ====================
        {
            id: 'wind_boots', name: 'WIND BOOTS', tier: 'C', type: 'P', system: 'MOBILITY',
            tags: ['MOBILITY'],
            desc: '+8% sprint and walk movement speed.',
            modifiers: { moveSpeedPct: 0.08 }
        },
        {
            id: 'snap_fire', name: 'SNAP FIRE', tier: 'C', type: 'P', system: 'MOBILITY',
            tags: ['MOBILITY'],
            desc: '-40% sprint-to-fire delay.',
            modifiers: { sprintToFirePct: -0.40 }
        },
        {
            id: 'opening_rush', name: 'OPENING RUSH', tier: 'C', type: 'A', system: 'MOBILITY',
            tags: ['MOBILITY'],
            cooldown: 14,
            desc: 'Activate for +35% sprint speed for 2s (CD 14s).',
            flags: { activeSkill: 'opening_rush' }
        },
        {
            id: 'light_step', name: 'LIGHT STEP', tier: 'R', type: 'P', system: 'MOBILITY',
            tags: ['MOBILITY'],
            desc: 'Knife-tier movement speed with any weapon; +10% ADS movement speed.',
            modifiers: { adsMovePct: 0.10, moveSpeedPct: 0.05 },
            flags: { lightStep: true }
        },
        {
            id: 'airborne_marksman', name: 'AIRBORNE MARKSMAN', tier: 'R', type: 'P', system: 'MOBILITY',
            tags: ['MOBILITY'],
            desc: '-50% weapon spread while jumping, falling, or sliding.',
            modifiers: { airSpreadPct: -0.50 }
        },
        {
            id: 'shadow_dash', name: 'SHADOW DASH', tier: 'R', type: 'A', system: 'MOBILITY',
            tags: ['MOBILITY'],
            cooldown: 9,
            desc: 'Dash 5m in your movement direction (CD 9s, not invulnerable).',
            flags: { activeSkill: 'shadow_dash' }
        },
        {
            id: 'double_jump', name: 'DOUBLE JUMP', tier: 'E', type: 'P', system: 'MOBILITY',
            tags: ['MOBILITY'],
            desc: 'Gain 1 extra mid-air jump (70% height); firing during 2nd jump adds +30% spread.',
            flags: { doubleJump: true }
        },
        {
            id: 'grapple_hook', name: 'GRAPPLE HOOK', tier: 'E', type: 'A', system: 'MOBILITY',
            tags: ['MOBILITY'],
            cooldown: 14,
            desc: 'Grapple to walls or anchors within 15m (CD 14s; disabled while ADS).',
            flags: { activeSkill: 'grapple_hook' }
        },
        {
            id: 'moon_gravity', name: 'MOON GRAVITY', tier: 'H', type: 'P', system: 'MOBILITY',
            tags: ['MOBILITY', 'RECKLESS'],
            desc: '1.8x jump height, no jump cooldown, mid-air dolphin dive; take +10% damage while airborne.',
            modifiers: { jumpHeightPct: 0.80 },
            flags: { moonGravity: true }
        },

        // ==================== SYSTEM 3: TACTICAL & UTILITY (11) ====================
        {
            id: 'tactical_smoke', name: 'TACTICAL SMOKE', tier: 'C', type: 'A', system: 'TACTICAL',
            tags: ['TACTICAL'],
            cooldown: 3, charges: 2,
            desc: 'Start each round with 2 Smoke Grenades that block vision.',
            flags: { activeSkill: 'tactical_smoke' }
        },
        {
            id: 'flashbang', name: 'FLASHBANG', tier: 'C', type: 'A', system: 'TACTICAL',
            tags: ['TACTICAL'],
            cooldown: 3, charges: 2,
            desc: 'Start each round with 2 Flashbangs that blind enemies.',
            flags: { activeSkill: 'flashbang' }
        },
        {
            id: 'tagging_rounds', name: 'TAGGING ROUNDS', tier: 'R', type: 'P', system: 'TACTICAL',
            tags: ['TACTICAL'],
            desc: 'Bullet hits highlight enemy through walls for 1s.',
            flags: { taggingRounds: true }
        },
        {
            id: 'sonar_pulse', name: 'SONAR PULSE', tier: 'R', type: 'A', system: 'TACTICAL',
            tags: ['TACTICAL'],
            cooldown: 20,
            desc: 'Reveal opponent through walls for 2.5s (0.5s ticks; opponent hears ping; CD 20s).',
            flags: { activeSkill: 'sonar_pulse' }
        },
        {
            id: 'proximity_mine', name: 'PROXIMITY MINE', tier: 'R', type: 'A', system: 'TACTICAL',
            tags: ['TACTICAL'],
            cooldown: 15,
            desc: 'Deploy a near-invisible beeping mine: 30 dmg + 25% slow for 2s (CD 15s).',
            flags: { activeSkill: 'proximity_mine' }
        },
        {
            id: 'corner_frag', name: 'CORNER FRAG', tier: 'R', type: 'A', system: 'TACTICAL',
            tags: ['TACTICAL'],
            cooldown: 30,
            desc: 'Throw a tactical frag grenade capped at 50 max damage (CD 30s).',
            flags: { activeSkill: 'corner_frag' }
        },
        {
            id: 'ghost_step', name: 'GHOST', tier: 'E', type: 'P', system: 'TACTICAL',
            tags: ['TACTICAL'],
            desc: 'Silent footsteps, +5% movement speed, immune to enemy scans and Radar Ping.',
            modifiers: { moveSpeedPct: 0.05 },
            flags: { ghost: true }
        },
        {
            id: 'holo_decoy', name: 'HOLO DECOY', tier: 'E', type: 'A', system: 'TACTICAL',
            tags: ['TACTICAL'],
            cooldown: 35,
            desc: 'Send a hologram forward for 5s; if shot, reveals & flashes attacker 1s (CD 35s).',
            flags: { activeSkill: 'holo_decoy' }
        },
        {
            id: 'stealth_cloak', name: 'STEALTH CLOAK', tier: 'E', type: 'A', system: 'TACTICAL',
            tags: ['TACTICAL'],
            cooldown: 22,
            desc: '75% invisibility for 4s + 10% sprint speed; shooting or taking damage breaks cloak (CD 22s).',
            flags: { activeSkill: 'stealth_cloak' }
        },
        {
            id: 'scramble_grenade', name: 'SCRAMBLER GRENADE', tier: 'E', type: 'A', system: 'TACTICAL',
            tags: ['TACTICAL'],
            cooldown: 40,
            desc: 'Creates a 3m disruption zone for 2s that inverts enemy movement controls (CD 40s).',
            flags: { activeSkill: 'scramble_grenade' }
        },
        {
            id: 'time_rewind', name: 'TIME REWIND', tier: 'H', type: 'A', system: 'TACTICAL',
            tags: ['TACTICAL'],
            cooldown: 999, charges: 1,
            desc: 'Rewind position and HP to 3s ago (1/round; opponent sees ghost echo).',
            flags: { activeSkill: 'time_rewind' }
        },

        // ==================== SYSTEM 4: SURVIVAL & HEALING (7) ====================
        {
            id: 'reactive_armor', name: 'REACTIVE ARMOR', tier: 'C', type: 'P', system: 'SURVIVAL',
            tags: ['DEFENSE'],
            desc: '+25 Armor (absorbs damage before HP), refreshed every round.',
            modifiers: { armorFlat: 25 },
            flags: { isArmorCard: true }
        },
        {
            id: 'regeneration', name: 'REGENERATION', tier: 'R', type: 'P', system: 'SURVIVAL',
            tags: ['HEAL'],
            desc: 'Regenerate 4 HP/s after 5s out of combat (max 35 HP/round).',
            flags: { regeneration: true }
        },
        {
            id: 'vampirism', name: 'VAMPIRISM', tier: 'R', type: 'P', system: 'SURVIVAL',
            tags: ['HEAL'],
            desc: 'Heal for 15% of bullet damage dealt to enemy (max 30 HP/round).',
            flags: { vampirism: true }
        },
        {
            id: 'eternal_armor', name: 'ETERNAL ARMOR', tier: 'C', type: 'P', system: 'SURVIVAL',
            tags: ['DEFENSE'],
            desc: '+10 Armor; regenerates 1 Armor/s after 7s without taking any damage.',
            modifiers: { armorFlat: 10 },
            flags: { isArmorCard: true, eternalArmor: true }
        },
        {
            id: 'emergency_stim', name: 'EMERGENCY STIM', tier: 'R', type: 'A', system: 'SURVIVAL',
            tags: ['HEAL'],
            cooldown: 25,
            desc: 'Heal 35 HP over 2.5s; interrupted if hit by enemy damage (CD 25s).',
            flags: { activeSkill: 'emergency_stim' }
        },
        {
            id: 'energy_shield', name: 'ENERGY SHIELD', tier: 'E', type: 'A', system: 'SURVIVAL',
            tags: ['DEFENSE'],
            cooldown: 28,
            desc: 'Deploy a 120 HP frontal shield for 3.5s; your shots through it deal -25% dmg (CD 28s).',
            flags: { activeSkill: 'energy_shield', isArmorCard: true }
        },
        {
            id: 'second_wind', name: 'SECOND WIND', tier: 'H', type: 'P', system: 'SURVIVAL',
            tags: ['DEFENSE'],
            desc: 'First lethal hit each round keeps you at 1 HP with 1.5s invulnerability & +35% speed for 2s (weapons holstered).',
            flags: { secondWind: true }
        },

        // ==================== SYSTEM 5: ELEMENTAL ROUNDS (6) ====================
        {
            id: 'burn_rounds', name: 'INCENDIARY ROUNDS', tier: 'R', type: 'P', system: 'ELEMENTAL',
            tags: ['ELEMENTAL'],
            icd: 0,
            desc: 'Burn 2 dmg/s for 3s (6 dmg, non-stacking) & -50% enemy card healing during burn + 5s after.',
            flags: { elemental: 'burn' }
        },
        {
            id: 'frost_rounds', name: 'CRYO ROUNDS', tier: 'R', type: 'P', system: 'ELEMENTAL',
            tags: ['ELEMENTAL'],
            icd: 3.0,
            desc: 'Hits slow move speed 12% and reload speed 15% for 1.5s (3s ICD).',
            flags: { elemental: 'frost' }
        },
        {
            id: 'venom_rounds', name: 'VENOM ROUNDS', tier: 'R', type: 'P', system: 'ELEMENTAL',
            tags: ['ELEMENTAL'],
            icd: 0,
            desc: 'Poison 2 dmg/s for 3s, stacks up to 2x (4 dmg/s); bypasses Armor straight to HP.',
            flags: { elemental: 'venom' }
        },
        {
            id: 'shock_rounds', name: 'SHOCK ROUNDS', tier: 'E', type: 'P', system: 'ELEMENTAL',
            tags: ['ELEMENTAL'],
            icd: 4.0,
            desc: 'Every 5th consecutive hit deals +6 bonus dmg (4s ICD) and glitches enemy HUD 0.8s.',
            flags: { elemental: 'shock' }
        },
        {
            id: 'gravity_rounds', name: 'GRAVITY ROUNDS', tier: 'E', type: 'A', system: 'ELEMENTAL',
            tags: ['ELEMENTAL'],
            cooldown: 16, icd: 5.0,
            desc: 'For 2s, hits cut enemy jump 30%, speed 15%, and lock Dash/Double Jump/Grapple 1.5s (5s ICD, CD 16s).',
            flags: { activeSkill: 'gravity_rounds', elemental: 'gravity' }
        },
        {
            id: 'elemental_prism', name: 'ELEMENTAL PRISM', tier: 'H', type: 'P', system: 'ELEMENTAL',
            tags: ['ELEMENTAL'],
            icd: 0.5,
            desc: 'Random 5% of magazine triggers a boosted single-target proc: Burn 8 dmg, Frost 20% slow, Shock 8 dmg, or Venom 8 dmg.',
            flags: { elemental: 'prism' }
        },

        // ==================== SYSTEM 6: TRADE-OFF & EXOTIC (8) ====================
        {
            id: 'double_edged', name: 'DOUBLE-EDGED BLADE', tier: 'C', type: 'P', system: 'EXOTIC',
            tags: ['RECKLESS'],
            desc: '+7% damage dealt, +10% damage taken.',
            modifiers: { damagePct: 0.07, damageTakenPct: 0.10 }
        },
        {
            id: 'desperado', name: 'DESPERATE MEASURES', tier: 'R', type: 'P', system: 'EXOTIC',
            tags: ['RECKLESS'],
            desc: 'Below 35% HP: +12% fire rate (RPM), +5% movement speed.',
            flags: { desperado: true }
        },
        {
            id: 'glass_cannon', name: 'GLASS CANNON', tier: 'E', type: 'P', system: 'EXOTIC',
            tags: ['RECKLESS'],
            desc: '-25% max HP, +15% damage dealt; Armor cards excluded from future drafts.',
            modifiers: { maxHpPct: -0.25, damagePct: 0.15 },
            flags: { glassCannon: true }
        },
        {
            id: 'blood_frenzy', name: 'BLOOD FRENZY', tier: 'E', type: 'A', system: 'EXOTIC',
            tags: ['RECKLESS'],
            cooldown: 2,
            desc: 'Activate for the round: drain 2 HP/s (stops at 10 HP) for +3% dmg, +5% RPM, -5% recoil, +8% speed, +10% reload.',
            flags: { activeSkill: 'blood_frenzy' }
        },
        {
            id: 'tiny_frame', name: 'TINY FRAME', tier: 'H', type: 'P', system: 'EXOTIC',
            tags: ['RECKLESS'],
            desc: '-20% character scale & hitbox, +10% move speed, -20% max HP.',
            modifiers: { hitboxPct: -0.20, moveSpeedPct: 0.10, maxHpPct: -0.20 }
        },
        {
            id: 'giant_frame', name: 'COLOSSUS', tier: 'H', type: 'P', system: 'EXOTIC',
            tags: ['DEFENSE'],
            desc: '+35% max HP, +15% character scale & hitbox, -15% move speed.',
            modifiers: { maxHpPct: 0.35, hitboxPct: 0.15, moveSpeedPct: -0.15 }
        },
        {
            id: 'spatial_swap', name: 'SPATIAL SWAP', tier: 'H', type: 'A', system: 'EXOTIC',
            tags: ['TACTICAL'],
            cooldown: 999, charges: 1,
            desc: 'Aim at visible opponent; after 0.8s warning telegraph, swap positions (1/round).',
            flags: { activeSkill: 'spatial_swap' }
        },
        {
            id: 'gunslinger', name: 'GUNSLINGER', tier: 'H', type: 'P', system: 'EXOTIC',
            tags: ['GUN', 'RECKLESS'],
            desc: 'Sidearms only: +15% damage, +35% ADS speed, +20% move speed, infinite magazine (no reload).',
            flags: { gunslinger: true }
        },

        // ==================== SYSTEM 7: META-HEROIC (5) ====================
        {
            id: 'card_shuffle', name: 'CARD SHUFFLE', tier: 'C', type: 'P', system: 'META',
            tags: ['META'],
            desc: 'Immediately gain +1 Reroll (max 3).',
            flags: { instantReroll: 1 }
        },
        {
            id: 'avenger', name: 'AVENGER', tier: 'R', type: 'P', system: 'META',
            tags: ['RECKLESS'],
            desc: '+8% damage against any opponent who previously defeated you.',
            flags: { avenger: true }
        },
        {
            id: 'suppression', name: 'SUPPRESSION', tier: 'E', type: 'P', system: 'META',
            tags: ['TACTICAL'],
            desc: 'During Preview, locks 1 opponent Active Skill for the first 15s of the round.',
            flags: { suppression: true }
        },
        {
            id: 'blood_pact', name: 'BLOOD PACT', tier: 'H', type: 'P', system: 'META',
            tags: ['META', 'RECKLESS'],
            desc: 'Requires >=2 lives. Sacrifice 1 life now: unlock 6th Passive slot, draft 1 bonus Passive immediately, +5% max HP.',
            modifiers: { maxHpPct: 0.05 },
            flags: { bloodPact: true }
        },
        {
            id: 'maverick', name: 'MAVERICK', tier: 'H', type: 'P', system: 'META',
            tags: ['META'],
            desc: '-10% max HP on activation round; choose ANY weapon from any category for 1 round (activate on demand during Preview).',
            flags: { maverick: true }
        }
    ]);

    const CARD_BY_ID = Object.freeze(
        CARDS.reduce((acc, c) => {
            acc[c.id] = c;
            return acc;
        }, {})
    );

    const ENVIRONMENTAL_EVENTS = Object.freeze([
        { id: 'fog',            name: 'LIGHT FOG',        desc: 'Reduced mid-range visibility across all mini-arenas.' },
        { id: 'low_gravity',    name: '70% GRAVITY',      desc: 'Jump height and airtime increased by 30%.' },
        { id: 'dusk',           name: 'DUSK LIGHTING',    desc: 'Dimmed tactical lighting across arenas.' },
        { id: 'early_overtime', name: 'EARLY OVERTIME',   desc: 'Energy zone begins collapsing at 40s instead of 75s.' },
        { id: 'overcharge',     name: 'OVERCHARGED CORES', desc: '-25% Active Skill cooldowns for all duelists this round.' },
        { id: 'high_stakes',    name: 'BLOODSPORT ARENA', desc: '+10% movement speed & +15% reload speed for all duelists.' }
    ]);

    window.HeroicData = {
        HEROIC_CONFIG,
        HARD_CAPS,
        WEAPON_CATEGORIES,
        ARENA_BASE_Y,
        MINI_ARENAS,
        AI_COMPETITORS,
        TIERS,
        TAGS,
        SYNERGIES,
        CARDS,
        CARD_BY_ID,
        ENVIRONMENTAL_EVENTS,
        getDraftTierTemplate
    };
})();
