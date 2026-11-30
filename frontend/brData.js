/* ============================================================================
   BR DATA — static tables for the Battle Royale rebuild
   Classic script (no modules). Loaded before brLoot.js / brBots.js / core.
   Exposes window.BRData. Owned by the Lead. Do not edit without coordinating.
   ============================================================================ */
(function () {
    'use strict';

    const RARITY = Object.freeze({
        COMMON: 'COMMON',
        UNCOMMON: 'UNCOMMON',
        RARE: 'RARE',
        EPIC: 'EPIC',
        LEGENDARY: 'LEGENDARY'
    });

    // Numeric colors for THREE + CSS colors for DOM.
    const RARITY_COLORS = Object.freeze({
        COMMON: 0x9ca3af,
        UNCOMMON: 0x22c55e,
        RARE: 0x3b82f6,
        EPIC: 0xa855f7,
        LEGENDARY: 0xf59e0b
    });
    const RARITY_CSS = Object.freeze({
        COMMON: '#9ca3af',
        UNCOMMON: '#22c55e',
        RARE: '#3b82f6',
        EPIC: '#a855f7',
        LEGENDARY: '#f59e0b'
    });

    // Weapon -> ammo caliber. Keep in sync with game.js WEAPONS keys.
    const WEAPON_CALIBER = Object.freeze({
        m4a1: '5.56mm', scarl: '5.56mm', aug: '5.56mm', famas: '5.56mm', m249: '5.56mm', m16: '5.56mm', g36: '5.56mm', g36c: '5.56mm', mcx: '5.56mm', hk33: '5.56mm', honeybadger: '5.56mm', sl8: '5.56mm', an94: '5.56mm',
        akm: '7.62mm', scarh: '7.62mm', svd: '7.62mm', bar: '7.62mm', g3: '7.62mm', mosin: '7.62mm', rpd: '7.62mm', mk14: '7.62mm', pkm: '7.62mm', marlin1895: '7.62mm', ace32: '7.62mm', ak109: '7.62mm', beryl: '7.62mm', dp28: '7.62mm', groza1: '7.62mm', groza4: '7.62mm', hcar: '7.62mm', m14: '7.62mm', m60: '7.62mm', mk47: '7.62mm', fnfal: '7.62mm', asval: '7.62mm', vss: '7.62mm', sr3m: '7.62mm',
        mp5: '9mm', mp5k: '9mm', mp5sd: '9mm', l34a1: '9mm', p90: '9mm', uzi: '9mm',
        g17: '9mm', m9: '9mm', fiveseven: '9mm', tec9: '9mm', skorpion: '9mm',
        benellim4: '12Gauge', spas12: '12Gauge', toz34: '12Gauge', aa12: '12Gauge',
        AWP: '300Mag', barrett: '300Mag', lynx: '300Mag', m200: '300Mag', trg42: '300Mag', dsr1: '300Mag',
        ump45: '45ACP', m1911: '45ACP', thompson: '45ACP', vector: '45ACP',
        deagle: '50AE', revolver: '357Mag',
        rpg: 'Rocket',
        bayonet: null, karambit: null
    });

    const WEAPON_TIER = Object.freeze({
        g17: RARITY.COMMON, m9: RARITY.COMMON, m1911: RARITY.COMMON, fiveseven: RARITY.COMMON, tec9: RARITY.COMMON,
        revolver: RARITY.COMMON, skorpion: RARITY.COMMON, uzi: RARITY.COMMON, toz34: RARITY.COMMON,
        mp5: RARITY.UNCOMMON, p90: RARITY.UNCOMMON, ump45: RARITY.UNCOMMON, thompson: RARITY.UNCOMMON, mp5k: RARITY.UNCOMMON, l34a1: RARITY.UNCOMMON,
        benellim4: RARITY.UNCOMMON, m4a1: RARITY.UNCOMMON, m16: RARITY.UNCOMMON, scarl: RARITY.UNCOMMON, akm: RARITY.UNCOMMON, g36c: RARITY.UNCOMMON, hk33: RARITY.UNCOMMON,
        famas: RARITY.RARE, aug: RARITY.RARE, g36: RARITY.RARE, mcx: RARITY.RARE, scarh: RARITY.RARE, g3: RARITY.RARE, fnfal: RARITY.RARE, m249: RARITY.RARE, bar: RARITY.RARE, rpd: RARITY.RARE, spas12: RARITY.RARE,
        aa12: RARITY.RARE, ace32: RARITY.RARE, ak109: RARITY.RARE, beryl: RARITY.RARE, an94: RARITY.RARE, asval: RARITY.RARE, sr3m: RARITY.RARE, dp28: RARITY.RARE, groza1: RARITY.RARE, honeybadger: RARITY.RARE, m14: RARITY.RARE, mk47: RARITY.RARE, sl8: RARITY.RARE, vector: RARITY.RARE,
        svd: RARITY.RARE, mosin: RARITY.RARE, marlin1895: RARITY.RARE, deagle: RARITY.RARE,
        mk14: RARITY.EPIC, vss: RARITY.EPIC, pkm: RARITY.EPIC, AWP: RARITY.EPIC, barrett: RARITY.EPIC, lynx: RARITY.EPIC, m200: RARITY.EPIC, trg42: RARITY.EPIC, dsr1: RARITY.EPIC, groza4: RARITY.EPIC, hcar: RARITY.EPIC, m60: RARITY.EPIC,
        rpg: RARITY.LEGENDARY
    });

    /* ------------------------------------------------------------------ */
    /* Item catalog                                                        */
    /* ------------------------------------------------------------------ */
    function ammo(id, name, caliber, weight, stackSize, color, rarity) {
        return { id, name, type: 'ammo', caliber, weight, stackSize, color, rarity, icon: 'BR' };
    }

    const ITEM_CATALOG = Object.create(null);
    function add(def) { ITEM_CATALOG[def.id] = def; return def; }

    // --- Ammo (weight per round) ---
    add(ammo('ammo_556', '5.56mm Ammo', '5.56mm', 0.5, 30, 0x22c55e, RARITY.COMMON));
    add(ammo('ammo_762', '7.62mm Ammo', '7.62mm', 0.7, 30, 0xef4444, RARITY.COMMON));
    add(ammo('ammo_9mm', '9mm Ammo', '9mm', 0.35, 45, 0xf59e0b, RARITY.COMMON));
    add(ammo('ammo_12g', '12 Gauge Shells', '12Gauge', 1.0, 10, 0x3b82f6, RARITY.UNCOMMON));
    add(ammo('ammo_45acp', '.45 ACP Ammo', '45ACP', 0.45, 30, 0xec4899, RARITY.COMMON));
    add(ammo('ammo_300mag', '.300 Magnum', '300Mag', 1.2, 10, 0xa855f7, RARITY.RARE));
    add(ammo('ammo_50ae', '.50 AE Ammo', '50AE', 0.8, 14, 0xe11d48, RARITY.RARE));
    add(ammo('ammo_357', '.357 Magnum', '357Mag', 0.8, 14, 0xf97316, RARITY.UNCOMMON));
    add(ammo('ammo_rocket', 'RPG Rocket', 'Rocket', 6.0, 2, 0xf97316, RARITY.LEGENDARY));

    // --- Backpacks ---
    add({ id: 'bp_lv1', name: 'Backpack (Lv.1)', type: 'backpack', level: 1, capacity: 150, weight: 0, color: 0x22c55e, rarity: RARITY.UNCOMMON, icon: 'BP1' });
    add({ id: 'bp_lv2', name: 'Backpack (Lv.2)', type: 'backpack', level: 2, capacity: 220, weight: 0, color: 0x3b82f6, rarity: RARITY.RARE, icon: 'BP2' });
    add({ id: 'bp_lv3', name: 'Backpack (Lv.3)', type: 'backpack', level: 3, capacity: 300, weight: 0, color: 0xa855f7, rarity: RARITY.EPIC, icon: 'BP3' });

    // --- Helmets ---
    add({ id: 'helmet_lv1', name: 'Motorcycle Helmet (Lv.1)', type: 'helmet', level: 1, maxHp: 80, reduction: 0.15, weight: 0, color: 0x22c55e, rarity: RARITY.COMMON, icon: 'H1' });
    add({ id: 'helmet_lv2', name: 'Military Helmet (Lv.2)', type: 'helmet', level: 2, maxHp: 150, reduction: 0.30, weight: 0, color: 0x3b82f6, rarity: RARITY.UNCOMMON, icon: 'H2' });
    add({ id: 'helmet_lv3', name: 'Spetsnaz Helmet (Lv.3)', type: 'helmet', level: 3, maxHp: 230, reduction: 0.45, weight: 0, color: 0xa855f7, rarity: RARITY.RARE, icon: 'H3' });

    // --- Vests ---
    add({ id: 'vest_lv1', name: 'Police Vest (Lv.1)', type: 'vest', level: 1, maxHp: 120, reduction: 0.15, weight: 0, color: 0x22c55e, rarity: RARITY.COMMON, icon: 'V1' });
    add({ id: 'vest_lv2', name: 'Military Vest (Lv.2)', type: 'vest', level: 2, maxHp: 200, reduction: 0.30, weight: 0, color: 0x3b82f6, rarity: RARITY.UNCOMMON, icon: 'V2' });
    add({ id: 'vest_lv3', name: 'Spetsnaz Vest (Lv.3)', type: 'vest', level: 3, maxHp: 280, reduction: 0.45, weight: 0, color: 0xa855f7, rarity: RARITY.RARE, icon: 'V3' });

    // --- Medical / boosts (PUBG-inspired) ---
    add({ id: 'bandage', name: 'Bandage', type: 'medical', heal: 15, healCap: 75, useTime: 4.0, weight: 2.0, color: 0x10b981, rarity: RARITY.COMMON, icon: 'BND' });
    add({ id: 'firstaid', name: 'First Aid Kit', type: 'medical', healTo: 75, useTime: 6.0, weight: 8.0, color: 0x06b6d4, rarity: RARITY.UNCOMMON, icon: 'FAK' });
    add({ id: 'medkit', name: 'Med Kit', type: 'medical', healTo: 100, useTime: 8.0, weight: 16.0, color: 0x3b82f6, rarity: RARITY.RARE, icon: 'MED' });
    add({ id: 'energydrink', name: 'Energy Drink', type: 'boost', boost: 40, useTime: 4.0, weight: 3.5, color: 0xf59e0b, rarity: RARITY.COMMON, icon: 'ED' });
    add({ id: 'painkiller', name: 'Painkillers', type: 'boost', boost: 60, useTime: 6.0, weight: 5.5, color: 0xf97316, rarity: RARITY.UNCOMMON, icon: 'PK' });

    // --- Throwables (utilId maps to game.js UTILITIES) ---
    add({ id: 'frag', name: 'Frag Grenade', type: 'utility', utilId: 'grenade', weight: 12.0, color: 0xef4444, rarity: RARITY.UNCOMMON, icon: 'FRG' });
    add({ id: 'smoke', name: 'Smoke Grenade', type: 'utility', utilId: 'smoke', weight: 10.0, color: 0x94a3b8, rarity: RARITY.UNCOMMON, icon: 'SMK' });
    add({ id: 'molotov', name: 'Molotov', type: 'utility', utilId: 'molotov', weight: 12.0, color: 0xf97316, rarity: RARITY.UNCOMMON, icon: 'MOL' });
    add({ id: 'flashbang', name: 'Flashbang', type: 'utility', utilId: 'flashbang', weight: 10.0, color: 0x38bdf8, rarity: RARITY.UNCOMMON, icon: 'FLS' });
    add({ id: 'jumppad', name: 'Jump Pad', type: 'utility', utilId: 'jumppad', weight: 15.0, color: 0x00bcd4, rarity: RARITY.RARE, icon: 'JMP' });
    add({ id: 'ammobox', name: 'Ammo Box', type: 'utility', utilId: 'ammobox', weight: 15.0, color: 0x10b981, rarity: RARITY.RARE, icon: 'AMO' });

    // --- Attachments (attachPart + attachKey map to game.js ATTACHMENTS) ---
    function att(id, name, part, key, weight, rarity, icon) {
        return add({ id, name, type: 'attachment', attachPart: part, attachKey: key, weight, color: RARITY_COLORS[rarity], rarity, icon });
    }
    att('att_reddot', 'Coyote Red Dot', 'scope', 'reddot', 2.0, RARITY.UNCOMMON, 'RD');
    att('att_acog', 'ACOG 4x Scope', 'scope', 'acog', 4.0, RARITY.RARE, 'ACOG');
    att('att_sniper', '8x Sniper Scope', 'scope', 'sniper', 5.0, RARITY.EPIC, '8X');
    att('att_suppressor', 'PBS Suppressor', 'muzzle', 'suppressor', 4.0, RARITY.RARE, 'SUP');
    att('att_compensator', 'Recoil Compensator', 'muzzle', 'compensator', 3.0, RARITY.UNCOMMON, 'CMP');
    att('att_brake', 'Heavy Muzzle Brake', 'muzzle', 'brake', 3.0, RARITY.RARE, 'BRK');
    att('att_vertical', 'Vertical Foregrip', 'handle', 'vertical', 2.5, RARITY.UNCOMMON, 'VFG');
    att('att_angled', 'Angled Grip', 'handle', 'angled', 2.5, RARITY.UNCOMMON, 'AFG');
    att('att_stubby', 'Tactical Stubby Grip', 'handle', 'stubby', 2.5, RARITY.RARE, 'STB');
    att('att_extmag', 'Extended Mag', 'mag', 'extended', 3.0, RARITY.UNCOMMON, 'EXT');
    att('att_drum', 'Drum Magazine', 'mag', 'drum', 6.0, RARITY.EPIC, 'DRM');
    att('att_skeletal', 'Skeletal Stock', 'stock', 'skeletal', 2.5, RARITY.UNCOMMON, 'SKL');
    att('att_heavy', 'Heavy Sniper Stock', 'stock', 'heavy', 4.0, RARITY.RARE, 'HVY');
    att('att_folded', 'Folded Stock', 'stock', 'folded', 2.0, RARITY.COMMON, 'FLD');

    /* ------------------------------------------------------------------ */
    /* Loot tables — rows are { key, weight } or { item, weight }           */
    /* ------------------------------------------------------------------ */
    const LOOT_TABLES = {
        // World weapon drops (key = game.js WEAPONS key)
        weapons: [
            { key: 'g17', weight: 16 }, { key: 'm9', weight: 8 }, { key: 'm1911', weight: 10 }, { key: 'fiveseven', weight: 6 },
            { key: 'tec9', weight: 6 }, { key: 'revolver', weight: 5 }, { key: 'skorpion', weight: 5 },
            { key: 'uzi', weight: 9 }, { key: 'toz34', weight: 8 }, { key: 'mp5', weight: 12 },
            { key: 'p90', weight: 6 }, { key: 'ump45', weight: 6 }, { key: 'thompson', weight: 5 }, { key: 'mp5k', weight: 4 }, { key: 'l34a1', weight: 4 }, { key: 'vector', weight: 4 },
            { key: 'benellim4', weight: 6 }, { key: 'spas12', weight: 5 }, { key: 'aa12', weight: 3 }, { key: 'm4a1', weight: 10 }, { key: 'm16', weight: 8 }, { key: 'scarl', weight: 8 },
            { key: 'akm', weight: 9 }, { key: 'ace32', weight: 4 }, { key: 'ak109', weight: 4 }, { key: 'beryl', weight: 4 }, { key: 'an94', weight: 4 }, { key: 'mk47', weight: 4 }, { key: 'famas', weight: 4 }, { key: 'aug', weight: 4 }, { key: 'g36', weight: 4 }, { key: 'g36c', weight: 4 }, { key: 'hk33', weight: 4 }, { key: 'honeybadger', weight: 3 }, { key: 'asval', weight: 3 }, { key: 'sr3m', weight: 3 }, { key: 'groza1', weight: 3 }, { key: 'groza4', weight: 2 }, { key: 'mcx', weight: 4 },
            { key: 'scarh', weight: 3 }, { key: 'g3', weight: 3 }, { key: 'fnfal', weight: 3 }, { key: 'hcar', weight: 2 }, { key: 'bar', weight: 3 }, { key: 'rpd', weight: 2 }, { key: 'dp28', weight: 2 }, { key: 'm60', weight: 2 }, { key: 'svd', weight: 3 }, { key: 'vss', weight: 2 }, { key: 'mk14', weight: 2 }, { key: 'm14', weight: 3 }, { key: 'sl8', weight: 3 },
            { key: 'mosin', weight: 3 }, { key: 'marlin1895', weight: 3 }, { key: 'deagle', weight: 3 }, { key: 'm200', weight: 1 }, { key: 'trg42', weight: 1 }, { key: 'dsr1', weight: 1 }
        ],
        // ammoId per caliber
        ammoByCaliber: [
            { key: '5.56mm', item: 'ammo_556', weight: 30 },
            { key: '7.62mm', item: 'ammo_762', weight: 24 },
            { key: '9mm', item: 'ammo_9mm', weight: 30 },
            { key: '12Gauge', item: 'ammo_12g', weight: 8 },
            { key: '45ACP', item: 'ammo_45acp', weight: 4 },
            { key: '300Mag', item: 'ammo_300mag', weight: 2 },
            { key: '50AE', item: 'ammo_50ae', weight: 1 },
            { key: '357Mag', item: 'ammo_357', weight: 1 },
            { key: 'Rocket', item: 'ammo_rocket', weight: 1 }
        ],
        medical: [
            { item: 'bandage', weight: 30 }, { item: 'firstaid', weight: 18 },
            { item: 'medkit', weight: 7 }, { item: 'energydrink', weight: 18 },
            { item: 'painkiller', weight: 12 }
        ],
        armor: [
            { item: 'vest_lv1', weight: 26 }, { item: 'vest_lv2', weight: 15 },
            { item: 'vest_lv3', weight: 5 }, { item: 'helmet_lv1', weight: 26 },
            { item: 'helmet_lv2', weight: 13 }, { item: 'helmet_lv3', weight: 4 }
        ],
        backpacks: [
            { item: 'bp_lv1', weight: 20 }, { item: 'bp_lv2', weight: 11 }, { item: 'bp_lv3', weight: 4 }
        ],
        attachments: [
            { item: 'att_reddot', weight: 16 }, { item: 'att_acog', weight: 9 },
            { item: 'att_sniper', weight: 3 }, { item: 'att_suppressor', weight: 7 },
            { item: 'att_compensator', weight: 9 }, { item: 'att_brake', weight: 5 },
            { item: 'att_vertical', weight: 8 }, { item: 'att_angled', weight: 6 },
            { item: 'att_stubby', weight: 4 }, { item: 'att_extmag', weight: 9 },
            { item: 'att_drum', weight: 3 }, { item: 'att_skeletal', weight: 5 },
            { item: 'att_heavy', weight: 4 }, { item: 'att_folded', weight: 5 }
        ],
        throwables: [
            { item: 'frag', weight: 30 }, { item: 'smoke', weight: 24 },
            { item: 'molotov', weight: 14 }, { item: 'flashbang', weight: 14 },
            { item: 'jumppad', weight: 5 }, { item: 'ammobox', weight: 5 }
        ]
    };

    // Per-cluster spawn probabilities. Loot-system reads these.
    // Loots are scattered smoothly across spaces rather than bunched densely in 1 spot.
    const CLUSTER_CONFIG = {
        clusters: 320,          // balanced cluster density across map and houses
        itemsPerClusterMin: 1,  // scattered counts per spot
        itemsPerClusterMax: 3,
        radius: 6.0,            // scatter radius inside a cluster
        interiorShare: 0.85,    // heavily prioritised indoors
        interiorPerBuilding: 6, // max interior points sampled per door/building
        interiorRadius: 3.8,    // object scatter radius for indoor clusters
        weaponChance: 0.85,     // cluster spawns a gun
        pairedAmmoChance: 1.0,  // gun cluster always spawns its paired ammo
        ammoChance: 0.80,       // loose ammo roll
        armorChance: 0.60,      // vest or helmet
        backpackChance: 0.40,
        medicalChance: 0.65,
        attachmentChance: 0.45,
        throwableChance: 0.40,
        // Interior drop rate tuning (houses get clean, well-spaced loot)
        interiorItemsMin: 2,
        interiorItemsMax: 3,
        interiorWeaponChance: 0.95,
        interiorArmorChance: 0.75,
        interiorMedicalChance: 0.80
    };

    /* ------------------------------------------------------------------ */
    /* Blue zone phases — tuned for a 550m x 610m map, ~7-9 min match      */
    /* ------------------------------------------------------------------ */
    const ZONE_PHASES = [
        { phase: 1, waitTime: 60, shrinkTime: 45, radius: 215, dps: 1 },
        { phase: 2, waitTime: 45, shrinkTime: 40, radius: 150, dps: 2 },
        { phase: 3, waitTime: 40, shrinkTime: 40, radius: 100, dps: 4 },
        { phase: 4, waitTime: 32, shrinkTime: 35, radius: 65, dps: 7 },
        { phase: 5, waitTime: 26, shrinkTime: 30, radius: 40, dps: 10 },
        { phase: 6, waitTime: 20, shrinkTime: 25, radius: 22, dps: 14 },
        { phase: 7, waitTime: 16, shrinkTime: 20, radius: 10, dps: 18 },
        { phase: 8, waitTime: 12, shrinkTime: 16, radius: 0, dps: 25 }
    ];
    const ZONE_INITIAL_RADIUS = 300;
    const ZONE_CENTER_MAX_OFFSET = 40; // initial circle center offset from map centre

    /* ------------------------------------------------------------------ */
    /* Airdrops                                                            */
    /* ------------------------------------------------------------------ */
    const AIRDROPS = {
        firstAt: 75,           // seconds after match start
        interval: 95,          // seconds between drops
        maxDrops: 3,
        planeAltitude: 225, // 1.5x (was 150)
        planeSpeed: 46,
        fallSpeed: 12,
        smokeTime: 40,
        contents: [
            // guaranteed rolls, one of each category
            { kind: 'weapon', keys: ['AWP', 'barrett', 'lynx', 'm249', 'pkm', 'mk14', 'aug'], weightBias: [4, 2, 2, 4, 3, 3, 5] },
            { kind: 'armor', items: ['vest_lv3', 'helmet_lv3'] },
            { kind: 'attachment', items: ['att_sniper', 'att_acog', 'att_suppressor', 'att_drum'] },
            { kind: 'medical', items: ['medkit', 'firstaid'] },
            { kind: 'ammo', items: ['ammo_300mag', 'ammo_556', 'ammo_762'] }
        ]
    };

    /* ------------------------------------------------------------------ */
    /* Bots                                                               */
    /* ------------------------------------------------------------------ */
    const BOT_NAMES = [
        'VIPER-07', 'KAIJU-02', 'NOMAD-11', 'RAVEN-04', 'STRIKER-09', 'WRAITH-03',
        'TITAN-05', 'CINDER-12', 'PHANTOM-08', 'HUNTER-06', 'SABER-10', 'BLAZE-15',
        'NIGHTHAWK-14', 'RONIN-17', 'VALKYRIE-18', 'STORM-13', 'COBRA-16', 'REAPER-01',
        'FALCON-19'
    ];

    // Bots drop in staggered waves so the plane phase feels alive.
    const BOT_DROP = {
        jumpWindowStart: 1.5,   // seconds after plane starts
        jumpWindowEnd: 14.0,
        planeAltitude: 222, // 1.5x (was 148)
        freefallSpeed: 26,
        chuteAltitude: 85,
        chuteSpeed: 8,
        chuteSteerSpeed: 9,
        lootTimeMin: 8,         // seconds spent scavenging before hunting
        lootTimeMax: 26
    };

    const BOT_COMBAT = {
        detectionRange: 48,
        engageRangeMin: 4,
        engageRangeMax: 40,
        fovDegrees: 150,
        reactionMin: 0.45,
        reactionMax: 1.15,
        burstMin: 3, burstMax: 7,
        burstIntervalMin: 0.11, burstIntervalMax: 0.16,
        reloadTime: 2.4,
        accuracyNear: 0.62,     // hit chance at 5-12m
        accuracyMid: 0.42,      // 12-25m
        accuracyFar: 0.24,      // 25-45m
        headshotChance: 0.10,
        damageAr: 17, damageSmg: 13, damageSniper: 55, damageShotgun: 34, damagePistol: 12,
        moveSpeed: 4.4,
        sprintSpeed: 6.4,
        aimSpeed: 3.2,
        losRange: 50
    };

    // Bot loadout tables: when a bot "loots", it rolls a weapon + armor.
    const BOT_LOADOUTS = {
        weapons: [
            { key: 'g17', weight: 20 }, { key: 'mp5', weight: 16 }, { key: 'uzi', weight: 10 }, { key: 'l34a1', weight: 5 }, { key: 'thompson', weight: 6 },
            { key: 'm4a1', weight: 14 }, { key: 'm16', weight: 8 }, { key: 'akm', weight: 12 }, { key: 'scarl', weight: 10 }, { key: 'g36', weight: 6 }, { key: 'g36c', weight: 5 }, { key: 'hk33', weight: 4 }, { key: 'ace32', weight: 4 }, { key: 'ak109', weight: 4 }, { key: 'beryl', weight: 4 }, { key: 'an94', weight: 4 }, { key: 'mk47', weight: 4 }, { key: 'groza1', weight: 3 }, { key: 'honeybadger', weight: 3 }, { key: 'asval', weight: 3 }, { key: 'sr3m', weight: 3 }, { key: 'g3', weight: 4 }, { key: 'fnfal', weight: 3 }, { key: 'hcar', weight: 2 },
            { key: 'p90', weight: 6 }, { key: 'vector', weight: 5 }, { key: 'benellim4', weight: 7 }, { key: 'aa12', weight: 3 }, { key: 'svd', weight: 4 }, { key: 'vss', weight: 2 }, { key: 'mk14', weight: 3 }, { key: 'm14', weight: 3 }, { key: 'sl8', weight: 3 }, { key: 'mosin', weight: 3 },
            { key: 'aug', weight: 4 }, { key: 'm249', weight: 2 }, { key: 'rpd', weight: 2 }, { key: 'dp28', weight: 2 }, { key: 'm60', weight: 2 }, { key: 'AWP', weight: 2 }, { key: 'm200', weight: 1 }, { key: 'trg42', weight: 1 }, { key: 'dsr1', weight: 1 }
        ],
        armor: [
            { item: 'vest_lv1', weight: 24 }, { item: 'vest_lv2', weight: 12 }, { item: 'vest_lv3', weight: 4 },
            { item: 'helmet_lv1', weight: 22 }, { item: 'helmet_lv2', weight: 10 }, { item: 'helmet_lv3', weight: 3 }
        ],
        backpacks: [{ item: 'bp_lv1', weight: 16 }, { item: 'bp_lv2', weight: 8 }, { item: 'bp_lv3', weight: 3 }],
        meds: [{ item: 'bandage', weight: 40 }, { item: 'firstaid', weight: 22 }, { item: 'energydrink', weight: 18 }]
    };

    /* ------------------------------------------------------------------ */
    /* Helpers                                                             */
    /* ------------------------------------------------------------------ */
    function weightedPick(table, rng) {
        const r = (typeof rng === 'function' ? rng() : Math.random());
        let total = 0;
        for (let i = 0; i < table.length; i++) total += (table[i].weight || 1);
        if (total <= 0) return table[0] || null;
        let x = r * total;
        for (let i = 0; i < table.length; i++) {
            x -= (table[i].weight || 1);
            if (x <= 0) return table[i];
        }
        return table[table.length - 1];
    }

    function randRange(a, b) { return a + Math.random() * (b - a); }
    function randInt(a, b) { return Math.floor(randRange(a, b + 1)); }
    function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

    function caliberForWeapon(key) { return WEAPON_CALIBER[key] || null; }
    function tierForWeapon(key) { return WEAPON_TIER[key] || RARITY.COMMON; }
    function itemForCaliber(cal) {
        const row = LOOT_TABLES.ammoByCaliber.find(r => r.key === cal);
        return row ? row.item : null;
    }
    function rarityCss(r) { return RARITY_CSS[r] || RARITY_CSS.COMMON; }
    function stackFor(itemId) { const it = ITEM_CATALOG[itemId]; return (it && it.stackSize) || 1; }
    function ammoPackSize(itemId) {
        const it = ITEM_CATALOG[itemId];
        if (!it || it.type !== 'ammo') return 30;
        if (it.caliber === '12Gauge') return randInt(5, 10);
        if (it.caliber === '300Mag' || it.caliber === '50AE' || it.caliber === '357Mag') return randInt(5, 10);
        if (it.caliber === 'Rocket') return 1;
        return randInt(20, 40);
    }

    window.BRData = {
        RARITY, RARITY_COLORS, RARITY_CSS,
        WEAPON_CALIBER, WEAPON_TIER,
        ITEM_CATALOG, LOOT_TABLES, CLUSTER_CONFIG,
        ZONE_PHASES, ZONE_INITIAL_RADIUS, ZONE_CENTER_MAX_OFFSET,
        AIRDROPS, BOT_NAMES, BOT_DROP, BOT_COMBAT, BOT_LOADOUTS,
        weightedPick, randRange, randInt, clamp,
        caliberForWeapon, tierForWeapon, itemForCaliber, rarityCss, stackFor, ammoPackSize
    };
})();
