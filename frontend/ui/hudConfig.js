/**
 * Config-driven multi-mode HUD registry.
 * Adding a new mode requires only a new entry in MODE_HUD_CONFIG — no custom HUD components.
 */

export const CORE_HUD_WIDGETS = Object.freeze([
    'crosshair',
    'hitMarker',
    'damageDir',
    'healthArmor',
    'ammoWeapon',
    'timer',
    'killFeed',
    'interaction',
    'compass',
    'minimap'
]);

const STANDARD_ANCHORS = Object.freeze({
    healthArmor: 'bottom-left',
    ammoWeapon: 'bottom-right',
    timer: 'top-center',
    compass: 'top-center',
    killFeed: 'top-right',
    minimap: 'top-left',
    interaction: 'bottom-center',
    modeWidget: 'top-center'
});

export const MODE_HUD_CONFIG = Object.freeze({
    tdm: {
        id: 'tdm',
        label: 'TEAM DEATHMATCH',
        shortLabel: 'TDM',
        widgets: CORE_HUD_WIDGETS,
        modeWidget: 'teamScore',
        anchors: STANDARD_ANCHORS,
        showZoneOnRadar: false,
        teamBased: true,
        roundDurationSeconds: 600
    },
    tactical: {
        id: 'tactical',
        label: 'TACTICAL BOMB',
        shortLabel: 'TACTICAL',
        widgets: CORE_HUD_WIDGETS,
        modeWidget: 'tacticalObj',
        anchors: STANDARD_ANCHORS,
        showZoneOnRadar: false,
        teamBased: true,
        roundDurationSeconds: 135
    },
    br: {
        id: 'br',
        label: 'BATTLE ROYALE',
        shortLabel: 'BR',
        widgets: CORE_HUD_WIDGETS,
        modeWidget: 'brStatus',
        anchors: STANDARD_ANCHORS,
        showZoneOnRadar: true,
        teamBased: false,
        roundDurationSeconds: 48
    },
    coop: {
        id: 'coop',
        label: 'CO-OP SURVIVAL',
        shortLabel: 'CO-OP',
        widgets: CORE_HUD_WIDGETS,
        modeWidget: 'coopWave',
        anchors: STANDARD_ANCHORS,
        showZoneOnRadar: false,
        teamBased: false,
        roundDurationSeconds: 240
    },
    ffa: {
        id: 'ffa',
        label: 'FREE-FOR-ALL',
        shortLabel: 'FFA',
        widgets: CORE_HUD_WIDGETS,
        modeWidget: 'ffaRankings',
        anchors: STANDARD_ANCHORS,
        showZoneOnRadar: false,
        teamBased: false,
        roundDurationSeconds: 420
    },
    heroic: {
        id: 'heroic',
        label: 'HEROIC',
        shortLabel: 'HEROIC',
        widgets: CORE_HUD_WIDGETS,
        modeWidget: 'coopWave',
        anchors: STANDARD_ANCHORS,
        showZoneOnRadar: false,
        teamBased: false,
        roundDurationSeconds: 300
    },
    ranked: {
        id: 'ranked',
        label: 'RANKED',
        shortLabel: 'RANKED',
        widgets: CORE_HUD_WIDGETS,
        modeWidget: 'teamScore',
        anchors: STANDARD_ANCHORS,
        showZoneOnRadar: false,
        teamBased: true,
        roundDurationSeconds: 600
    },
    gungame: {
        id: 'gungame',
        label: 'GUN GAME',
        shortLabel: 'GG',
        widgets: CORE_HUD_WIDGETS,
        modeWidget: 'gunGame',
        anchors: STANDARD_ANCHORS,
        showZoneOnRadar: false,
        teamBased: false,
        roundDurationSeconds: 300
    }
});

export function getHudConfig(modeId) {
    return MODE_HUD_CONFIG[modeId] || MODE_HUD_CONFIG.tdm;
}
