/**
 * Featured gamemode definitions and mode-to-map curation built from existing maps in game.js.
 */

export const FEATURED_GAMEMODES = Object.freeze([
    {
        id: 'tdm',
        name: 'TEAM DEATHMATCH',
        shortName: 'TDM',
        meta: '6V6 · 100 KILLS',
        summary: 'Two squads clash in fast-paced respawn firefights. First team to reach the elimination limit takes the match.',
        featuredMaps: [
            { id: 'resoforge', name: 'RESOFORGE TDM', tag: 'TACTICAL WAREHOUSE' },
            { id: 'city_1', name: 'DOWNTOWN CITY', tag: 'URBAN WARFARE' },
            { id: 'arena', name: 'COMBAT ARENA', tag: 'TACTICAL ARENA' },
            { id: 'warface', name: 'WARFACE DEPOT', tag: 'PVP WARZONE' }
        ]
    },
    {
        id: 'ffa',
        name: 'FREE-FOR-ALL',
        shortName: 'FFA',
        meta: '12 PLAYERS · SOLO',
        summary: 'No teams, no alliances. Every contact is hostile — chain eliminations to top the solo leaderboard.',
        featuredMaps: [
            { id: 'kitchen', name: 'KITCHEN ARENA', tag: 'MACRO COMBAT · LOW GRAVITY' },
            { id: 'resoforge', name: 'RESOFORGE TDM', tag: 'TACTICAL WAREHOUSE' },
            { id: 'arena', name: 'COMBAT ARENA', tag: 'TACTICAL ARENA' }
        ]
    },
    {
        id: 'gungame',
        name: 'GUN GAME',
        shortName: 'GUN GAME',
        meta: '32 TIERS · KARAMBIT FINISH',
        summary: 'Every elimination advances you through a 32-weapon progression ladder. Reach the final Karambit tier and score a melee kill to win.',
        featuredMaps: [
            { id: 'resoforge', name: 'RESOFORGE TDM', tag: 'TACTICAL WAREHOUSE' },
            { id: 'city_1', name: 'DOWNTOWN CITY', tag: 'URBAN WARFARE' },
            { id: 'arena', name: 'COMBAT ARENA', tag: 'TACTICAL ARENA' },
            { id: 'warface', name: 'WARFACE DEPOT', tag: 'PVP WARZONE' },
            { id: 'kitchen', name: 'KITCHEN ARENA', tag: 'MACRO COMBAT · LOW GRAVITY' }
        ]
    },
    {
        id: 'br',
        name: 'BATTLE ROYALE',
        shortName: 'BR',
        meta: '24 PLAYERS · SHRINKING ZONE',
        summary: 'Drop in, scavenge weapons and armor, and outlast every squad as the safe zone collapses.',
        featuredMaps: [
            { id: 'citymap', name: 'CITY MAP', tag: 'VOXEL METROPOLIS · BR EXCLUSIVE' }
        ]
    },
    {
        id: 'heroic',
        name: 'HEROIC',
        shortName: 'HEROIC',
        meta: '12 PLAYERS · 1V1 CARD ARENA',
        summary: '12-player Swiss 1v1 tournament with 5 lives, Gunplay-First roguelike card drafts, random weapon classes per duel, and zero passive healing.',
        featuredMaps: [
            { id: 'tdm_v2', name: 'TDM COMPOUND', tag: 'MULTI-TIER ARENA' },
            { id: 'bathhouse', name: 'ANCIENT BATHHOUSE', tag: 'MARBLE COURTYARD' },
            { id: 'lowpoly_fps', name: 'LOW-POLY OUTPOST', tag: 'TACTICAL COMPOUND' },
            { id: 'concrete_yard', name: 'CONCRETE YARD', tag: 'INDUSTRIAL CQB' }
        ]
    },
    {
        id: 'ranked',
        name: 'RANKED',
        shortName: 'RANKED',
        meta: 'COMPETITIVE · RP MATCHMAKING',
        summary: 'Competitive matchmaking for Season 01 Rank Points. Every elimination and victory impacts your division standing.',
        featuredMaps: [
            { id: 'resoforge', name: 'RESOFORGE TDM', tag: 'TACTICAL WAREHOUSE' },
            { id: 'city_1', name: 'DOWNTOWN CITY', tag: 'URBAN WARFARE' },
            { id: 'arena', name: 'COMBAT ARENA', tag: 'TACTICAL ARENA' },
            { id: 'warface', name: 'WARFACE DEPOT', tag: 'PVP WARZONE' }
        ]
    }
]);

export function getGamemodeById(id) {
    return FEATURED_GAMEMODES.find((m) => m.id === id) || FEATURED_GAMEMODES[0];
}
