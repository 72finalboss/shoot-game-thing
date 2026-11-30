/**
 * Selector-based vanilla store for low-frequency UI slices + direct high-frequency channel
 * (HF updates bypass setState so RAF ticks never re-render HUD widgets).
 */

export const SETTINGS_STORAGE_KEY = 'ui_system_settings_v1';
export const PROFILE_STORAGE_KEY = 'ui_operator_profile_v1';
export const BATTLEPASS_STORAGE_KEY = 'ui_battlepass_v2';

function loadRealCredits(fallback = 2450) {
    if (typeof window !== 'undefined' && window.CaseSystem && typeof window.CaseSystem.getCredits === 'function') {
        return Math.max(0, Math.floor(window.CaseSystem.getCredits()));
    }
    if (typeof localStorage !== 'undefined') {
        try {
            const raw = localStorage.getItem('pf_case_inventory_v1');
            if (raw) {
                const parsed = JSON.parse(raw);
                if (typeof parsed.credits === 'number') return Math.max(0, Math.floor(parsed.credits));
            }
        } catch { /* ignore */ }
    }
    return fallback;
}

function saveBattlePassProgress(bp) {
    if (typeof localStorage === 'undefined' || !bp) return;
    try {
        const snapshot = {
            level: bp.level,
            xp: bp.xp,
            hasPremium: Boolean(bp.hasPremium),
            claimedFree: (bp.tiers || []).filter((t) => t.claimedFree).map((t) => t.level),
            claimedPremium: (bp.tiers || []).filter((t) => t.claimedPremium).map((t) => t.level)
        };
        localStorage.setItem(BATTLEPASS_STORAGE_KEY, JSON.stringify(snapshot));
    } catch { /* ignore */ }
}

function loadBattlePassProgress() {
    if (typeof localStorage === 'undefined') return null;
    try {
        const raw = localStorage.getItem(BATTLEPASS_STORAGE_KEY);
        return raw ? JSON.parse(raw) : null;
    } catch {
        return null;
    }
}

export const DEFAULT_PLAYER_PROFILE = Object.freeze({
    name: 'OPERATIVE',
    totalMatches: 148,
    wins: 89,
    kills: 2412,
    deaths: 1310,
    headshotRate: 36,
    bestRank: { tier: 'diamond', division: 1 },
    favoriteMap: '',
    favoriteGuns: []
});

export function loadPlayerProfile() {
    if (typeof localStorage === 'undefined') {
        return {
            ...DEFAULT_PLAYER_PROFILE,
            bestRank: { ...DEFAULT_PLAYER_PROFILE.bestRank },
            favoriteGuns: []
        };
    }
    try {
        const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
        if (!raw) {
            return {
                ...DEFAULT_PLAYER_PROFILE,
                bestRank: { ...DEFAULT_PLAYER_PROFILE.bestRank },
                favoriteGuns: []
            };
        }
        const parsed = JSON.parse(raw);
        return {
            ...DEFAULT_PLAYER_PROFILE,
            ...parsed,
            bestRank: { ...DEFAULT_PLAYER_PROFILE.bestRank, ...(parsed.bestRank || {}) },
            favoriteMap: typeof parsed.favoriteMap === 'string' ? parsed.favoriteMap : '',
            favoriteGuns: Array.isArray(parsed.favoriteGuns) ? parsed.favoriteGuns.slice(0, 3) : []
        };
    } catch {
        return {
            ...DEFAULT_PLAYER_PROFILE,
            bestRank: { ...DEFAULT_PLAYER_PROFILE.bestRank },
            favoriteGuns: []
        };
    }
}

export function savePlayerProfile(profile) {
    if (typeof localStorage === 'undefined') return;
    try {
        localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
    } catch {
        /* ignore storage quota errors */
    }
}

export const DEFAULT_SETTINGS = Object.freeze({
    sensitivity: 1.0,
    fov: 84,
    masterVolume: 0.85,
    sfxVolume: 1.0,
    renderDistance: 260,
    hudScale: 1.0,
    hudOpacity: 1.0,
    reducedMotion: false,
    crosshair: {
        shape: 'cross',
        color: '#FFFFFF',
        size: 7,
        gap: 4,
        thickness: 2,
        centerDot: true,
        dynamicSpread: true,
        outline: true,
        opacity: 0.92
    },
    keybinds: {
        fire: 'Mouse0',
        ads: 'Mouse2',
        reload: 'KeyR',
        interact: 'KeyF',
        crouch: 'KeyC',
        sprint: 'ShiftLeft',
        jump: 'Space',
        scoreboard: 'Tab',
        pause: 'Escape'
    }
});

export function loadSettings() {
    if (typeof localStorage === 'undefined') return structuredCloneFallback(DEFAULT_SETTINGS);
    try {
        const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
        if (!raw) return structuredCloneFallback(DEFAULT_SETTINGS);
        const parsed = JSON.parse(raw);
        return {
            ...DEFAULT_SETTINGS,
            ...parsed,
            crosshair: { ...DEFAULT_SETTINGS.crosshair, ...(parsed.crosshair || {}) },
            keybinds: { ...DEFAULT_SETTINGS.keybinds, ...(parsed.keybinds || {}) }
        };
    } catch {
        return structuredCloneFallback(DEFAULT_SETTINGS);
    }
}

function saveSettings(settings) {
    if (typeof localStorage === 'undefined') return;
    try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
    } catch {
        /* ignore storage quota failures */
    }
}

function structuredCloneFallback(obj) {
    return JSON.parse(JSON.stringify(obj));
}

export const ATTACHMENT_OPTIONS = Object.freeze({
    optic: [
        { value: 'iron', label: 'IRON SIGHTS', deltas: { control: 0, mobility: 2, range: 0 } },
        { value: 'reflex', label: 'MICRO REFLEX', deltas: { control: 3, mobility: 0, range: 4 } },
        { value: 'holo', label: 'HOLOGRAPHIC PRO', deltas: { control: 6, mobility: -2, range: 8 } },
        { value: 'scope8x', label: 'VARIABLE 8X', deltas: { control: 4, mobility: -8, range: 22 } }
    ],
    muzzle: [
        { value: 'none', label: 'FACTORY CROWN', deltas: { damage: 0, control: 0, range: 0 } },
        { value: 'comp', label: 'MUZZLE BRAKE', deltas: { damage: 2, control: 8, range: -2 } },
        { value: 'supp', label: 'MONOLITH SUPPRESSOR', deltas: { damage: -2, control: 5, range: 10 } }
    ],
    mag: [
        { value: 'std', label: 'STANDARD MAG', deltas: { mobility: 0, fireRate: 0, clipDelta: 0 } },
        { value: 'ext', label: 'EXTENDED DRUM', deltas: { mobility: -7, fireRate: 0, clipDelta: 15 } },
        { value: 'fast', label: 'FAST MAG PULL', deltas: { mobility: 5, fireRate: 3, clipDelta: -5 } }
    ],
    grip: [
        { value: 'bare', label: 'FACTORY HANDGUARD', deltas: { control: 0, mobility: 0 } },
        { value: 'vert', label: 'ANGLED FOREGRIP', deltas: { control: 7, mobility: 3 } },
        { value: 'heavy', label: 'CARBON BIPOD', deltas: { control: 12, mobility: -5 } }
    ]
});

export function computeWeaponStats(weapon) {
    const base = { ...weapon.baseStats };
    const atts = weapon.attachments || {};
    let clipSize = weapon.clipSize || 30;
    Object.keys(ATTACHMENT_OPTIONS).forEach((slot) => {
        const list = ATTACHMENT_OPTIONS[slot];
        const found = list.find((o) => o.value === atts[slot]) || list[0];
        const d = found.deltas || {};
        Object.keys(d).forEach((stat) => {
            if (stat === 'clipDelta') clipSize = Math.max(5, clipSize + d[stat]);
            else base[stat] = Math.max(10, Math.min(100, (base[stat] || 0) + d[stat]));
        });
    });
    const deltas = {};
    Object.keys(weapon.baseStats).forEach((k) => {
        deltas[k] = base[k] - weapon.baseStats[k];
    });
    return { stats: base, deltas, clipSize };
}

function buildInitialLeaderboard() {
    return [
        { rank: 1, name: 'VORTEX', region: 'ASIA', tier: 7, division: 3, rp: 4120, wins: 84, losses: 19, kd: 3.42, isSelf: false },
        { rank: 2, name: 'SPECTRE', region: 'EU', tier: 7, division: 2, rp: 3890, wins: 79, losses: 24, kd: 3.18, isSelf: false },
        { rank: 3, name: 'KESTREL', region: 'ASIA', tier: 6, division: 3, rp: 3410, wins: 66, losses: 28, kd: 2.84, isSelf: false },
        { rank: 4, name: 'WARDEN', region: 'NA', tier: 6, division: 1, rp: 3125, wins: 58, losses: 29, kd: 2.61, isSelf: false },
        { rank: 5, name: 'CIPHER', region: 'EU', tier: 5, division: 3, rp: 2910, wins: 52, losses: 31, kd: 2.49, isSelf: false },
        { rank: 6, name: 'SABLE', region: 'NA', tier: 5, division: 2, rp: 2740, wins: 47, losses: 30, kd: 2.35, isSelf: false },
        { rank: 7, name: 'OPERATIVE', region: 'ASIA', tier: 4, division: 2, rp: 2264, wins: 18, losses: 10, kd: 2.41, isSelf: true },
        { rank: 8, name: 'TALON', region: 'EU', tier: 4, division: 2, rp: 2210, wins: 34, losses: 28, kd: 1.98, isSelf: false },
        { rank: 9, name: 'APEX-7', region: 'NA', tier: 4, division: 1, rp: 2045, wins: 29, losses: 26, kd: 1.84, isSelf: false },
        { rank: 10, name: 'DRIFT', region: 'ASIA', tier: 3, division: 3, rp: 1890, wins: 26, losses: 25, kd: 1.72, isSelf: false },
        { rank: 11, name: 'ECHO-9', region: 'EU', tier: 3, division: 2, rp: 1710, wins: 21, losses: 24, kd: 1.54, isSelf: false },
        { rank: 12, name: 'VECTOR', region: 'NA', tier: 2, division: 3, rp: 1440, wins: 15, losses: 21, kd: 1.38, isSelf: false }
    ];
}

function buildInitialShopItems() {
    return [
        { id: 'm4a1_graphite', name: 'M4A1 // GRAPHITE', subtitle: 'STANDARD ISSUE', weaponKey: 'm4a1', rarity: 1, price: 450, owned: true, equipped: false, desc: 'Matte bead-blasted receiver coating with anodized hardware.' },
        { id: 'beryl_monolith', name: 'BERYL // MONOLITH', subtitle: 'CHAMFER SERIES', weaponKey: 'beryl', rarity: 2, price: 900, owned: true, equipped: true, desc: 'Faceted low-poly shroud and reinforced structural sling lug.' },
        { id: 'dsr1_zerog', name: 'DSR-1 // ZERO-G', subtitle: 'MATTE TITANIUM', weaponKey: 'dsr1', rarity: 3, price: 1400, owned: false, equipped: false, desc: 'Precision-milled bullpup chassis in aerospace titanium coat.' },
        { id: 'an94_carbon', name: 'AN-94 // CARBON', subtitle: 'PROTO DIVISION', weaponKey: 'an94', rarity: 4, price: 1800, owned: false, equipped: false, desc: 'Prototype hyper-burst carbon laminate receiver and vented shroud.' },
        { id: 'vector_v0', name: 'VECTOR // VECTOR-0', subtitle: 'MONOCHROME SPEC', weaponKey: 'vector', rarity: 3, price: 1250, owned: false, equipped: false, desc: 'Counterbalanced Super-V housing finished in obsidian steel.' },
        { id: 'mp5sd_ghost', name: 'MP5SD // GHOSTLINE', subtitle: 'STEALTH FRAME', weaponKey: 'mp5sd', rarity: 2, price: 850, owned: false, equipped: false, desc: 'Whisper-ported integral suppressor sleeve with hairline indexing.' }
    ];
}

function buildInitialBattlePassTiers(saved = null) {
    // 20-Tier Season 01 Battle Pass — 100% real prizes wired to CaseSystem (real Credits, Cases, and Skins)
    const FREE_TRACK = {
        1:  { name: '250 CR',                    type: 'currency', amount: 250, rarity: 1, detail: '+250 Credits added to your balance' },
        2:  { name: 'G17 // URBAN DDPAT',        type: 'skin',     weaponKey: 'g17',   skinId: 'urban_ddpat',       caseRarity: 'blue',   rarity: 1, detail: 'Real G17 weapon skin unlocked in Loadout & Inventory' },
        3:  { name: 'FRACTURE CASE',             type: 'case',     caseId: 'fracture', count: 1, rarity: 2, detail: '+1 Fracture Case added to Shop/Inventory' },
        5:  { name: '350 CR',                    type: 'currency', amount: 350, rarity: 1, detail: '+350 Credits added to your balance' },
        7:  { name: 'MP5 // SAFARI MESH',        type: 'skin',     weaponKey: 'mp5',   skinId: 'safari_mesh',       caseRarity: 'blue',   rarity: 1, detail: 'Real MP5 weapon skin unlocked in Loadout & Inventory' },
        8:  { name: 'CHROMA CASE',               type: 'case',     caseId: 'chroma',   count: 1, rarity: 2, detail: '+1 Spec-Ops Chroma Case added to Shop/Inventory' },
        10: { name: '500 CR',                    type: 'currency', amount: 500, rarity: 2, detail: '+500 Credits added to your balance' },
        12: { name: 'M4A1 // EMERALD PINSTRIPE', type: 'skin',     weaponKey: 'm4a1',  skinId: 'emerald_pinstripe', caseRarity: 'purple', rarity: 2, detail: 'Real M4A1 Restricted skin unlocked in Loadout & Inventory' },
        14: { name: 'HEAVY ARSENAL CASE',        type: 'case',     caseId: 'arsenal',  count: 1, rarity: 3, detail: '+1 Heavy Arsenal Case added to Shop/Inventory' },
        15: { name: '750 CR',                    type: 'currency', amount: 750, rarity: 2, detail: '+750 Credits added to your balance' },
        17: { name: 'DEAGLE // COBALT QUARTZ',   type: 'skin',     weaponKey: 'deagle', skinId: 'cobalt_quartz',    caseRarity: 'purple', rarity: 2, detail: 'Real Desert Eagle skin unlocked in Loadout & Inventory' },
        19: { name: '2× FRACTURE CASE',          type: 'case',     caseId: 'fracture', count: 2, rarity: 3, detail: '+2 Fracture Cases added to Shop/Inventory' },
        20: { name: 'AKM // CARBON TECH',        type: 'skin',     weaponKey: 'akm',   skinId: 'carbon_tech',       caseRarity: 'purple', rarity: 3, detail: 'Real AKM Restricted skin unlocked in Loadout & Inventory' }
    };

    const PREM_TRACK = {
        1:  { name: '400 CR',                    type: 'currency', amount: 400, rarity: 1, detail: '+400 Credits added to your balance' },
        2:  { name: 'FAMAS // SAKURA BLOSSOM',   type: 'skin',     weaponKey: 'famas',   skinId: 'sakura_blossom',   caseRarity: 'pink',   rarity: 2, detail: 'Real FAMAS Classified skin unlocked in Loadout & Inventory' },
        3:  { name: 'CHROMA CASE',               type: 'case',     caseId: 'chroma',     count: 1, rarity: 2, detail: '+1 Spec-Ops Chroma Case added to Shop/Inventory' },
        4:  { name: 'AWP // VIOLET VOLT',        type: 'skin',     weaponKey: 'AWP',     skinId: 'violet_volt',      caseRarity: 'purple', rarity: 2, detail: 'Real AWP Restricted skin unlocked in Loadout & Inventory' },
        5:  { name: '500 CR',                    type: 'currency', amount: 500, rarity: 2, detail: '+500 Credits added to your balance' },
        6:  { name: '8-BIT BERYL CRATE',         type: 'case',     caseId: 'case_8bit_beryl', count: 1, rarity: 3, detail: '+1 Exclusive 8-Bit Beryl Crate added to Shop/Inventory' },
        7:  { name: 'SCAR-L // CYBER PULSE',     type: 'skin',     weaponKey: 'scarl',   skinId: 'cyber_pulse',      caseRarity: 'pink',   rarity: 3, detail: 'Real SCAR-L Classified skin unlocked in Loadout & Inventory' },
        8:  { name: 'HEAVY ARSENAL CASE',        type: 'case',     caseId: 'arsenal',    count: 1, rarity: 2, detail: '+1 Heavy Arsenal Case added to Shop/Inventory' },
        9:  { name: 'M4A1 // NEON RIDER',        type: 'skin',     weaponKey: 'm4a1',    skinId: 'neon_rider',       caseRarity: 'pink',   rarity: 3, detail: 'Real M4A1 Classified skin unlocked in Loadout & Inventory' },
        10: { name: '750 CR',                    type: 'currency', amount: 750, rarity: 3, detail: '+750 Credits added to your balance' },
        11: { name: 'P90 // NEON RIDER',         type: 'skin',     weaponKey: 'p90',     skinId: 'neon_rider',       caseRarity: 'pink',   rarity: 3, detail: 'Real FN P90 Classified skin unlocked in Loadout & Inventory' },
        12: { name: 'GLITCHPOP BERYL CRATE',     type: 'case',     caseId: 'case_glitchpop_beryl', count: 1, rarity: 3, detail: '+1 Exclusive Glitchpop Beryl Crate added to Shop/Inventory' },
        13: { name: 'DEAGLE // BLOODSPORT',      type: 'skin',     weaponKey: 'deagle',  skinId: 'bloodsport',       caseRarity: 'red',    rarity: 3, detail: 'Real Desert Eagle Covert skin unlocked in Loadout & Inventory' },
        14: { name: '2× HEAVY ARSENAL CASE',     type: 'case',     caseId: 'arsenal',    count: 2, rarity: 3, detail: '+2 Heavy Arsenal Cases added to Shop/Inventory' },
        15: { name: '1,000 CR',                  type: 'currency', amount: 1000, rarity: 3, detail: '+1,000 Credits added to your balance' },
        16: { name: 'AKM // ASIIMOV',            type: 'skin',     weaponKey: 'akm',     skinId: 'asiimov',          caseRarity: 'red',    rarity: 4, detail: 'Real AKM Covert skin unlocked in Loadout & Inventory' },
        17: { name: 'GODZILLA AWP CRATE',        type: 'case',     caseId: 'case_godzilla_awp', count: 1, rarity: 4, detail: '+1 Exclusive Godzilla AWP Crate added to Shop/Inventory' },
        18: { name: 'AWP // HYPER BEAST',        type: 'skin',     weaponKey: 'AWP',     skinId: 'hyper_beast',      caseRarity: 'red',    rarity: 4, detail: 'Real AWP Covert skin unlocked in Loadout & Inventory' },
        19: { name: 'M9 BAYONET // DOPPLER',     type: 'skin',     weaponKey: 'bayonet', skinId: 'doppler',          caseRarity: 'gold',   rarity: 4, detail: 'Real Rare Special Knife Skin unlocked in Loadout & Inventory' },
        20: { name: 'KARAMBIT // FADE',          type: 'skin',     weaponKey: 'karambit', skinId: 'fade',            caseRarity: 'gold',   rarity: 4, detail: 'Season Capstone ★ Rare Special Karambit unlocked in Loadout & Inventory' }
    };

    const claimedFreeSet = new Set(Array.isArray(saved?.claimedFree) ? saved.claimedFree : []);
    const claimedPremSet = new Set(Array.isArray(saved?.claimedPremium) ? saved.claimedPremium : []);
    const tiers = [];
    for (let lvl = 1; lvl <= 20; lvl++) {
        const f = FREE_TRACK[lvl] ? { id: `bp-free-${lvl}`, ...FREE_TRACK[lvl] } : null;
        const p = PREM_TRACK[lvl] ? { id: `bp-prem-${lvl}`, ...PREM_TRACK[lvl] } : null;
        tiers.push({
            level: lvl,
            xpRequired: 1000,
            freeReward: f,
            premiumReward: p,
            claimedFree: claimedFreeSet.has(lvl),
            claimedPremium: claimedPremSet.has(lvl)
        });
    }
    return tiers;
}

function buildInitialLoadout() {
    return {
        activeWeapon: 'an94',
        weapons: {
            an94: {
                key: 'an94', name: 'AN-94 ABAKAN', category: 'ASSAULT RIFLE', caliber: '5.45×39MM', fireMode: 'BURST', clipSize: 30,
                baseStats: { damage: 46, fireRate: 82, control: 72, mobility: 78, range: 74 },
                attachments: { optic: 'reflex', muzzle: 'comp', mag: 'std', grip: 'vert' }
            },
            dsr1: {
                key: 'dsr1', name: 'DSR-1 PRECISION', category: 'SNIPER RIFLE', caliber: '.338 LAPUA', fireMode: 'BOLT', clipSize: 5,
                baseStats: { damage: 92, fireRate: 22, control: 64, mobility: 54, range: 96 },
                attachments: { optic: 'scope8x', muzzle: 'supp', mag: 'std', grip: 'heavy' }
            },
            m4a1: {
                key: 'm4a1', name: 'M4A1 ASSAULT', category: 'CARBINE', caliber: '5.56×45MM', fireMode: 'AUTO', clipSize: 30,
                baseStats: { damage: 42, fireRate: 76, control: 78, mobility: 82, range: 68 },
                attachments: { optic: 'holo', muzzle: 'none', mag: 'std', grip: 'vert' }
            },
            beryl: {
                key: 'beryl', name: 'BERYL M762', category: 'ASSAULT RIFLE', caliber: '7.62×39MM', fireMode: 'AUTO', clipSize: 30,
                baseStats: { damage: 56, fireRate: 70, control: 58, mobility: 74, range: 70 },
                attachments: { optic: 'reflex', muzzle: 'comp', mag: 'ext', grip: 'vert' }
            },
            vector: {
                key: 'vector', name: 'KRISS VECTOR .45', category: 'SUBMACHINE GUN', caliber: '.45 ACP', fireMode: 'AUTO', clipSize: 25,
                baseStats: { damage: 34, fireRate: 96, control: 74, mobility: 92, range: 42 },
                attachments: { optic: 'reflex', muzzle: 'supp', mag: 'fast', grip: 'bare' }
            },
            mp5sd: {
                key: 'mp5sd', name: 'MP5SD INTEGRAL', category: 'SUBMACHINE GUN', caliber: '9×19MM', fireMode: 'AUTO', clipSize: 30,
                baseStats: { damage: 32, fireRate: 78, control: 86, mobility: 90, range: 48 },
                attachments: { optic: 'iron', muzzle: 'supp', mag: 'std', grip: 'vert' }
            },
            deagle: {
                key: 'deagle', name: 'DESERT EAGLE .50', category: 'SIDEARM', caliber: '.50 AE', fireMode: 'SEMI', clipSize: 7,
                baseStats: { damage: 74, fireRate: 34, control: 52, mobility: 96, range: 52 },
                attachments: { optic: 'iron', muzzle: 'none', mag: 'std', grip: 'bare' }
            }
        }
    };
}

function buildInitialScoreboard() {
    return [
        { id: 'p1', name: 'OPERATIVE', team: 'alpha', kills: 16, deaths: 5, assists: 4, score: 3420, ping: 18, isSelf: true, alive: true },
        { id: 'p2', name: 'KESTREL', team: 'alpha', kills: 14, deaths: 7, assists: 3, score: 2980, ping: 26, isSelf: false, alive: true },
        { id: 'p3', name: 'WARDEN', team: 'alpha', kills: 11, deaths: 8, assists: 6, score: 2510, ping: 34, isSelf: false, alive: true },
        { id: 'p4', name: 'SABLE', team: 'alpha', kills: 8, deaths: 9, assists: 5, score: 1940, ping: 42, isSelf: false, alive: false },
        { id: 'p5', name: 'CIPHER', team: 'alpha', kills: 6, deaths: 10, assists: 2, score: 1420, ping: 51, isSelf: false, alive: true },
        { id: 'p6', name: 'VORTEX', team: 'bravo', kills: 19, deaths: 6, assists: 2, score: 3780, ping: 21, isSelf: false, alive: true },
        { id: 'p7', name: 'SPECTRE', team: 'bravo', kills: 12, deaths: 9, assists: 4, score: 2690, ping: 29, isSelf: false, alive: true },
        { id: 'p8', name: 'TALON', team: 'bravo', kills: 9, deaths: 11, assists: 3, score: 2040, ping: 38, isSelf: false, alive: false },
        { id: 'p9', name: 'APEX-7', team: 'bravo', kills: 7, deaths: 12, assists: 4, score: 1680, ping: 44, isSelf: false, alive: true },
        { id: 'p10', name: 'DRIFT', team: 'bravo', kills: 4, deaths: 14, assists: 1, score: 990, ping: 63, isSelf: false, alive: false }
    ];
}

export function createInitialState() {
    const now = Date.now();
    return {
        screen: 'menu',
        prevScreen: 'menu',
        hudVisible: false,
        hudPreview: false,
        pointerLocked: false,
        skipLoader: false,
        mode: 'tdm',
        queueModeSelected: false,
        playMode: 'singleplayer',
        botsEnabled: (typeof localStorage !== 'undefined' && localStorage.getItem('pf_bots_enabled') !== null)
            ? localStorage.getItem('pf_bots_enabled') === 'true'
            : true,
        roomsInitialTab: 'join',

        selectedMapsByMode: {
            tdm: ['resoforge', 'city_1', 'arena', 'warface'],
            ffa: ['kitchen', 'resoforge', 'arena'],
            gungame: ['resoforge', 'city_1', 'arena', 'warface', 'kitchen'],
            br: ['citymap'],
            heroic: ['tdm_v2', 'bathhouse', 'lowpoly_fps', 'concrete_yard'],
            ranked: ['resoforge', 'city_1', 'arena', 'warface']
        },

        playerProfile: loadPlayerProfile(),

        queue: {
            active: false,
            elapsedSeconds: 0,
            estimatedSeconds: 18,
            region: 'AUTO · 24MS',
            status: 'SEARCHING FOR MATCH'
        },

        deathInfo: {
            killer: 'VORTEX',
            weapon: 'AN-94 ABAKAN',
            headshot: true,
            damage: 112,
            hits: 3,
            respawnSeconds: 5
        },

        matchResults: {
            outcome: 'VICTORY',
            modeLabel: 'TACTICAL BOMB',
            mapName: 'WARFACE DEPOT',
            scoreAlpha: 13,
            scoreBravo: 9,
            kills: 21,
            deaths: 8,
            assists: 5,
            accuracy: 34,
            score: 4860,
            xpDelta: 480,
            currencyDelta: 150,
            rankDelta: 28,
            promoted: true
        },

        health: 100,
        maxHealth: 100,
        armor: 50,
        maxArmor: 100,

        ammo: 30,
        maxAmmo: 30,
        reserve: 120,
        weaponName: 'AN-94 ABAKAN',
        fireMode: 'BURST',
        isReloading: false,
        reloadProgress: 0,
        isADS: false,

        timerSeconds: 135,
        killFeed: [
            { id: 'kf-init-1', killer: 'OPERATIVE', weapon: 'AN-94', victim: 'SPECTRE', headshot: true, isSelf: true, ts: now },
            { id: 'kf-init-2', killer: 'KESTREL', weapon: 'DSR-1', victim: 'TALON', headshot: false, isSelf: false, ts: now }
        ],
        interactionPrompt: null,
        utilities: [],
        killStreak: 0,
        scoreboardOpen: false,
        scoreboard: buildInitialScoreboard(),

        modeData: {
            tdm: { scoreAlpha: 48, scoreBravo: 43, targetScore: 100 },
            tactical: { scoreAlpha: 6, scoreBravo: 5, round: 12, bombState: 'idle', bombTimer: 40, site: 'A', credits: 3250 },
            br: { alive: 14, total: 24, kills: 3, zonePhase: 2, zoneTimer: 48 },
            coop: { wave: 4, totalWaves: 10, enemiesRemaining: 9, objectiveHp: 88 },
            ffa: { rank: 2, totalPlayers: 12, leaderName: 'VORTEX', leaderKills: 19, myKills: 16, targetKills: 30 }
        },

        rank: {
            tier: 4,
            division: 2,
            tierName: 'GOLD',
            points: 64,
            nextTierThreshold: 100,
            placementsCompleted: 5,
            placementsTotal: 5
        },
        rankedStats: {
            wins: 18,
            losses: 10,
            kd: 2.41,
            peakTier: 4,
            peakDivision: 3
        },
        leaderboard: buildInitialLeaderboard(),
        currency: loadRealCredits(0),
        shopItems: buildInitialShopItems(),
        battlePass: (() => {
            const savedBp = loadBattlePassProgress();
            return {
                level: typeof savedBp?.level === 'number' ? Math.max(1, Math.min(20, savedBp.level)) : 12,
                xp: typeof savedBp?.xp === 'number' ? savedBp.xp : 420,
                xpToNext: 1000,
                hasPremium: Boolean(savedBp?.hasPremium),
                unlockedItems: ['m4a1_graphite', 'beryl_monolith'],
                tiers: buildInitialBattlePassTiers(savedBp)
            };
        })(),
        loadout: buildInitialLoadout(),

        statusBanner: null,
        roundEnd: null,
        devPanelOpen: false,
        simRunning: false,
        testBackdrop: 'live',
        settings: loadSettings(),
        hudRenderCount: 0
    };
}

/**
 * Ephemeral high-frequency state updated directly in requestAnimationFrame without store writes.
 */
export const hfState = {
    headingDeg: 18,
    crosshairSpread: 0,
    crosshairHidden: false,
    reloadProgress: 0,
    damageDir: { angleDeg: 0, intensity: 0 },
    damageArcs: [],
    hitMarker: { kind: 'normal', intensity: 0 },
    radarPings: [
        { id: 'e1', angleRad: 0.65, dist: 0.46, kind: 'enemy' },
        { id: 'e2', angleRad: 2.35, dist: 0.68, kind: 'enemy' },
        { id: 'obj', angleRad: -0.92, dist: 0.42, kind: 'objective' }
    ],
    zoneRadius: 0.76,
    fps: 60
};

const hfListeners = new Set();

export function onHF(listener) {
    hfListeners.add(listener);
    return () => hfListeners.delete(listener);
}

export function emitHF(type, payload = null) {
    hfListeners.forEach((fn) => {
        try {
            fn(type, payload, hfState);
        } catch (err) {
            console.warn('[ui:hf] listener error', err);
        }
    });
}

export function createStore(initialState = createInitialState()) {
    let state = initialState;
    const subscribers = new Set();

    function getState() {
        return state;
    }

    function setState(partialOrFn) {
        const nextPartial = typeof partialOrFn === 'function' ? partialOrFn(state) : partialOrFn;
        if (!nextPartial || typeof nextPartial !== 'object') return state;

        let changed = false;
        const keys = Object.keys(nextPartial);
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (!Object.is(state[k], nextPartial[k])) {
                changed = true;
                break;
            }
        }
        if (!changed) return state;

        const prev = state;
        state = { ...prev, ...nextPartial };

        subscribers.forEach((entry) => {
            let nextSlice;
            let prevSlice;
            try {
                nextSlice = entry.selector(state);
                prevSlice = entry.prevSlice;
                if (!entry.equalityFn(nextSlice, prevSlice)) {
                    entry.prevSlice = nextSlice;
                    entry.listener(nextSlice, prevSlice, state);
                }
            } catch (err) {
                console.warn('[ui:store] subscriber error', err);
            }
        });
        return state;
    }

    function subscribe(selector, listener, equalityFn = Object.is) {
        const sel = typeof selector === 'function' ? selector : (s) => s[selector];
        const entry = {
            selector: sel,
            listener,
            equalityFn,
            prevSlice: sel(state)
        };
        subscribers.add(entry);
        return () => subscribers.delete(entry);
    }

    function updateSettings(partial) {
        const cur = state.settings;
        const nextSettings = {
            ...cur,
            ...partial,
            crosshair: partial.crosshair ? { ...cur.crosshair, ...partial.crosshair } : cur.crosshair,
            keybinds: partial.keybinds ? { ...cur.keybinds, ...partial.keybinds } : cur.keybinds
        };
        saveSettings(nextSettings);
        return setState({ settings: nextSettings });
    }

    function incrementHudRenderCount() {
        state = { ...state, hudRenderCount: state.hudRenderCount + 1 };
    }

    function setScreen(nextScreen) {
        const cur = state.screen;
        const inMatch = nextScreen === 'playing' || nextScreen === 'paused' || nextScreen === 'dead';
        return setState({
            prevScreen: cur !== nextScreen ? cur : state.prevScreen,
            screen: nextScreen,
            hudVisible: inMatch,
            scoreboardOpen: nextScreen === 'playing' ? state.scoreboardOpen : false,
            roundEnd: nextScreen === 'playing' ? state.roundEnd : null
        });
    }

    function resetSettings() {
        const fresh = structuredCloneFallback(DEFAULT_SETTINGS);
        saveSettings(fresh);
        return setState({ settings: fresh });
    }

    function purchaseShopItem(itemId) {
        let result = { ok: false, reason: 'NOT_FOUND' };
        setState((s) => {
            const item = s.shopItems.find((i) => i.id === itemId);
            if (!item || item.owned) {
                result = { ok: false, reason: 'ALREADY_OWNED' };
                return {};
            }
            if (s.currency < item.price) {
                result = { ok: false, reason: 'INSUFFICIENT_FUNDS' };
                return {};
            }
            const nextItems = s.shopItems.map((i) => ({
                ...i,
                owned: i.id === itemId ? true : i.owned,
                equipped: i.id === itemId
            }));
            result = { ok: true, item: { ...item, owned: true, equipped: true } };
            return {
                currency: s.currency - item.price,
                shopItems: nextItems
            };
        });
        return result;
    }

    function equipShopItem(itemId) {
        setState((s) => {
            const target = s.shopItems.find((i) => i.id === itemId && i.owned);
            if (!target) return {};
            return {
                shopItems: s.shopItems.map((i) => ({ ...i, equipped: i.id === itemId }))
            };
        });
    }

    function setCurrency(amount) {
        const next = Math.max(0, Math.floor(Number(amount) || 0));
        if (typeof window !== 'undefined' && window.CaseSystem && typeof window.CaseSystem.setCredits === 'function') {
            window.CaseSystem.setCredits(next);
        }
        setState({ currency: next });
        return next;
    }

    function claimBattlePassReward(level, track = 'free') {
        let claimed = null;
        let nextBpSnapshot = null;
        setState((s) => {
            const bp = s.battlePass;
            if (level > bp.level) return {};
            const tier = bp.tiers.find((t) => t.level === level);
            if (!tier) return {};
            if (track === 'premium') {
                if (!bp.hasPremium || tier.claimedPremium || !tier.premiumReward) return {};
                claimed = tier.premiumReward;
            } else {
                if (tier.claimedFree || !tier.freeReward) return {};
                claimed = tier.freeReward;
            }
            const nextTiers = bp.tiers.map((t) => {
                if (t.level !== level) return t;
                return track === 'premium'
                    ? { ...t, claimedPremium: true }
                    : { ...t, claimedFree: true };
            });
            nextBpSnapshot = { ...bp, tiers: nextTiers };
            const bonusCr = claimed.type === 'currency' ? (claimed.amount || 0) : 0;
            return {
                currency: s.currency + bonusCr,
                battlePass: nextBpSnapshot
            };
        });
        if (claimed && nextBpSnapshot) {
            saveBattlePassProgress(nextBpSnapshot);
            const cs = typeof window !== 'undefined' ? window.CaseSystem : null;
            if (cs) {
                if (claimed.type === 'currency' && typeof cs.addCredits === 'function') {
                    cs.addCredits(claimed.amount || 0, `BATTLE PASS TIER ${String(level).padStart(2, '0')}`);
                } else if (claimed.type === 'case' && typeof cs.grantCase === 'function') {
                    cs.grantCase(claimed.caseId || 'fracture', claimed.count || 1, `BATTLE PASS TIER ${String(level).padStart(2, '0')}`);
                } else if (claimed.type === 'skin' && typeof cs.grantSkin === 'function') {
                    cs.grantSkin(claimed.weaponKey, claimed.skinId, claimed.caseRarity || 'purple', `BATTLE PASS TIER ${String(level).padStart(2, '0')}`);
                }
            }
        }
        return claimed;
    }

    function upgradeBattlePass() {
        let ok = false;
        let nextBpSnapshot = null;
        setState((s) => {
            const liveCur = (typeof window !== 'undefined' && window.CaseSystem && typeof window.CaseSystem.getCredits === 'function')
                ? window.CaseSystem.getCredits()
                : s.currency;
            if (s.battlePass.hasPremium || liveCur < 1000) return {};
            ok = true;
            nextBpSnapshot = { ...s.battlePass, hasPremium: true };
            return {
                currency: liveCur - 1000,
                battlePass: nextBpSnapshot
            };
        });
        if (ok && nextBpSnapshot) {
            saveBattlePassProgress(nextBpSnapshot);
            if (typeof window !== 'undefined' && window.CaseSystem && typeof window.CaseSystem.addCredits === 'function') {
                window.CaseSystem.addCredits(-1000);
            }
        }
        return ok;
    }

    function advanceBattlePassTier() {
        let nextBpSnapshot = null;
        setState((s) => {
            nextBpSnapshot = {
                ...s.battlePass,
                level: Math.min(20, s.battlePass.level + 1),
                xp: 0
            };
            return { battlePass: nextBpSnapshot };
        });
        if (nextBpSnapshot) saveBattlePassProgress(nextBpSnapshot);
    }

    function setLoadoutWeapon(weaponKey) {
        setState((s) => {
            const w = s.loadout.weapons[weaponKey];
            if (!w) return {};
            const computed = computeWeaponStats(w);
            return {
                loadout: { ...s.loadout, activeWeapon: weaponKey },
                weaponName: w.name,
                fireMode: w.fireMode,
                maxAmmo: computed.clipSize,
                ammo: computed.clipSize,
                reserve: computed.clipSize * 4
            };
        });
    }

    function setLoadoutAttachment(weaponKey, slot, value) {
        setState((s) => {
            const w = s.loadout.weapons[weaponKey];
            if (!w) return {};
            const updatedWeapon = {
                ...w,
                attachments: { ...w.attachments, [slot]: value }
            };
            const nextLoadout = {
                ...s.loadout,
                weapons: { ...s.loadout.weapons, [weaponKey]: updatedWeapon }
            };
            if (s.loadout.activeWeapon === weaponKey) {
                const computed = computeWeaponStats(updatedWeapon);
                return {
                    loadout: nextLoadout,
                    maxAmmo: computed.clipSize,
                    ammo: Math.min(s.ammo, computed.clipSize)
                };
            }
            return { loadout: nextLoadout };
        });
    }

    function setPlayMode(playMode) {
        const next = playMode === 'multiplayer' ? 'multiplayer' : 'singleplayer';
        setState({ playMode: next });
        if (typeof document !== 'undefined') {
            const btn = document.getElementById(next === 'multiplayer' ? 'btn-mode-multi' : 'btn-mode-single');
            if (btn) {
                try { btn.click(); } catch { /* ignore */ }
            }
        }
        if (typeof window !== 'undefined' && window.MP) {
            window.MP.isMultiplayerSelected = next === 'multiplayer';
        }
    }

    function setBotsEnabled(enabled) {
        const next = Boolean(enabled);
        setState({ botsEnabled: next });
        if (typeof localStorage !== 'undefined') {
            try { localStorage.setItem('pf_bots_enabled', String(next)); } catch { /* ignore */ }
        }
        if (typeof window !== 'undefined' && window.BRBridge && typeof window.BRBridge.setBotsEnabled === 'function') {
            try { window.BRBridge.setBotsEnabled(next); } catch { /* ignore */ }
        }
    }

    function openRooms(tab = 'join') {
        setState({ roomsInitialTab: tab });
        setScreen('rooms');
    }

    function toggleQueueMap(modeId, mapId, fallbackMaps = []) {
        setState((s) => {
            const curList = Array.isArray(s.selectedMapsByMode?.[modeId])
                ? s.selectedMapsByMode[modeId]
                : [...fallbackMaps];
            const exists = curList.includes(mapId);
            // Always keep at least 1 map selected in the queue pool
            if (exists && curList.length <= 1) return {};
            const nextList = exists
                ? curList.filter((id) => id !== mapId)
                : [...curList, mapId];
            return {
                selectedMapsByMode: {
                    ...s.selectedMapsByMode,
                    [modeId]: nextList
                }
            };
        });
    }

    function updatePlayerProfile(patch) {
        setState((s) => {
            const next = {
                ...s.playerProfile,
                ...patch
            };
            if (typeof next.name === 'string') {
                next.name = next.name.trim().slice(0, 18).toUpperCase() || 'OPERATIVE';
            }
            if (Array.isArray(next.favoriteGuns)) {
                next.favoriteGuns = Array.from(new Set(next.favoriteGuns)).slice(0, 3);
            }
            savePlayerProfile(next);
            return { playerProfile: next };
        });
    }

    function applyBattlePassXp(bp, gainXp) {
        let level = Math.max(1, Math.min(20, bp?.level || 1));
        let xp = Math.max(0, (bp?.xp || 0) + Math.max(0, Math.round(gainXp || 0)));
        const xpToNext = bp?.xpToNext || 1000;
        while (level < 20 && xp >= xpToNext) {
            xp -= xpToNext;
            level += 1;
        }
        if (level >= 20) xp = Math.min(xp, xpToNext);
        return { ...bp, level, xp };
    }

    function recordLiveKill({ isHeadshot = false } = {}) {
        let nextProfile = null;
        let nextBp = null;
        setState((s) => {
            const cur = s.playerProfile || {};
            const prevKills = Math.max(0, cur.kills || 0);
            const prevHs = typeof cur.headshots === 'number'
                ? cur.headshots
                : Math.round((prevKills * (cur.headshotRate || 0)) / 100);
            const kills = prevKills + 1;
            const headshots = prevHs + (isHeadshot ? 1 : 0);
            const headshotRate = kills > 0 ? Math.round((headshots / kills) * 100) : 0;
            nextProfile = { ...cur, kills, headshots, headshotRate };
            nextBp = applyBattlePassXp(s.battlePass, 25 + (isHeadshot ? 10 : 0));
            return { playerProfile: nextProfile, battlePass: nextBp };
        });
        if (nextProfile) savePlayerProfile(nextProfile);
        if (nextBp) saveBattlePassProgress(nextBp);
    }

    function recordLiveDeath() {
        let nextProfile = null;
        setState((s) => {
            const cur = s.playerProfile || {};
            nextProfile = { ...cur, deaths: Math.max(0, cur.deaths || 0) + 1 };
            return { playerProfile: nextProfile };
        });
        if (nextProfile) savePlayerProfile(nextProfile);
    }

    function recordMatchCompleted({ won = false, kills = 0, deaths = 0, score = 0, modeLabel = 'TDM', mapName = '', scoreAlpha = 0, scoreBravo = 0 } = {}) {
        const xpDelta = won ? 180 : 90;
        const currencyDelta = won ? 150 : 60;
        let nextProfile = null;
        let nextBp = null;
        if (typeof window !== 'undefined' && window.CaseSystem && typeof window.CaseSystem.addCredits === 'function') {
            try { window.CaseSystem.addCredits(currencyDelta); } catch { /* ignore */ }
        }
        setState((s) => {
            const cur = s.playerProfile || {};
            nextProfile = {
                ...cur,
                totalMatches: Math.max(0, cur.totalMatches || 0) + 1,
                wins: Math.max(0, cur.wins || 0) + (won ? 1 : 0)
            };
            nextBp = applyBattlePassXp(s.battlePass, xpDelta);
            const liveCur = (typeof window !== 'undefined' && window.CaseSystem && typeof window.CaseSystem.getCredits === 'function')
                ? Math.max(0, Math.floor(window.CaseSystem.getCredits()))
                : (s.currency || 0) + currencyDelta;
            return {
                playerProfile: nextProfile,
                battlePass: nextBp,
                currency: liveCur,
                matchResults: {
                    ...(s.matchResults || {}),
                    outcome: won ? 'VICTORY' : 'DEFEAT',
                    modeLabel,
                    mapName: mapName || s.matchResults?.mapName || 'ARENA',
                    scoreAlpha,
                    scoreBravo,
                    kills,
                    deaths,
                    assists: 0,
                    accuracy: s.matchResults?.accuracy ?? 0,
                    score,
                    xpDelta,
                    currencyDelta,
                    rankDelta: won ? 24 : -8,
                    promoted: false
                }
            };
        });
        if (nextProfile) savePlayerProfile(nextProfile);
        if (nextBp) saveBattlePassProgress(nextBp);
    }

    return {
        getState,
        setState,
        subscribe,
        updateSettings,
        resetSettings,
        setScreen,
        purchaseShopItem,
        equipShopItem,
        setCurrency,
        claimBattlePassReward,
        upgradeBattlePass,
        advanceBattlePassTier,
        setLoadoutWeapon,
        setLoadoutAttachment,
        setPlayMode,
        setBotsEnabled,
        openRooms,
        toggleQueueMap,
        updatePlayerProfile,
        recordLiveKill,
        recordLiveDeath,
        recordMatchCompleted,
        incrementHudRenderCount
    };
}

export const uiStore = createStore();

if (typeof window !== 'undefined') {
    window.UIStore = uiStore;
}
