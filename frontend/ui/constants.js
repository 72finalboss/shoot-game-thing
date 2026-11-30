export const GAME_NAME = 'PHANTOM FORCES';

export const RANK_TIERS = Object.freeze([
    { tier: 1, name: 'IRON',     minPoints: 0,    maxPoints: 999,  divisions: 3 },
    { tier: 2, name: 'BRONZE',   minPoints: 1000, maxPoints: 1499, divisions: 3 },
    { tier: 3, name: 'SILVER',   minPoints: 1500, maxPoints: 1999, divisions: 3 },
    { tier: 4, name: 'GOLD',     minPoints: 2000, maxPoints: 2499, divisions: 3 },
    { tier: 5, name: 'PLATINUM', minPoints: 2500, maxPoints: 2999, divisions: 3 },
    { tier: 6, name: 'DIAMOND',  minPoints: 3000, maxPoints: 3499, divisions: 3 },
    { tier: 7, name: 'APEX',     minPoints: 3500, maxPoints: 4500, divisions: 3 }
]);

export const RARITY_TIERS = Object.freeze({
    1: { level: 1, name: 'STANDARD',  pips: 1, borderMode: 'hairline' },
    2: { level: 2, name: 'REFINED',   pips: 2, borderMode: 'ticks' },
    3: { level: 3, name: 'PRECISION', pips: 3, borderMode: 'double' },
    4: { level: 4, name: 'PROTOTYPE', pips: 4, borderMode: 'prototype' }
});

const ROMAN_DIV = ['I', 'II', 'III'];

export function getRankMeta(tier, division = 1) {
    const base = RANK_TIERS.find((r) => r.tier === tier) || RANK_TIERS[0];
    const divIdx = Math.max(0, Math.min(2, Number(division || 1) - 1));
    return {
        ...base,
        tierName: base.name,
        division: divIdx + 1,
        fullLabel: `${base.name} ${ROMAN_DIV[divIdx]}`
    };
}
