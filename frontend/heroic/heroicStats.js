/**
 * heroicStats.js — 8-Slot Deck Manager, Tag Synergy Evaluator, Hard-Cap Stat Pipeline,
 * and Synced Tier Draft Generator (GDD v4.0 Phase 2)
 */
(function () {
    'use strict';

    function createEmptyDeck() {
        return {
            activeSlots: [null, null], // [Q, E]
            heroicSlot: null,          // 1 Heroic card (tier 'H' & type 'P'; Heroic Actives go to activeSlots)
            passiveSlots: [],          // 5 passive slots (6 with Blood Pact)
            maxPassiveSlots: 5,
            excludeArmorCards: false,
            maverickCharges: 0
        };
    }

    function getAllCardIds(deck) {
        if (!deck) return [];
        const ids = [];
        if (Array.isArray(deck.activeSlots)) {
            deck.activeSlots.forEach((id) => { if (id) ids.push(id); });
        }
        if (deck.heroicSlot) ids.push(deck.heroicSlot);
        if (Array.isArray(deck.passiveSlots)) {
            deck.passiveSlots.forEach((id) => { if (id) ids.push(id); });
        }
        return ids;
    }

    function getAllCards(deck) {
        const byId = window.HeroicData?.CARD_BY_ID || {};
        return getAllCardIds(deck).map((id) => byId[id]).filter(Boolean);
    }

    function hasCard(deck, cardId) {
        return getAllCardIds(deck).includes(cardId);
    }

    function getCardSlotType(card) {
        if (!card) return 'passive';
        if (card.type === 'A') return 'active';
        if (card.tier === 'H') return 'heroic';
        return 'passive';
    }

    function getEquippedHeroicIds(deck) {
        if (!deck) return [];
        const byId = window.HeroicData?.CARD_BY_ID || {};
        const out = [];
        if (deck.heroicSlot) out.push(deck.heroicSlot);
        (deck.activeSlots || []).forEach((cid) => {
            if (cid && byId[cid]?.tier === 'H' && !out.includes(cid)) out.push(cid);
        });
        return out;
    }

    /**
     * Checks whether equipping `card` fits into an empty slot or requires overwriting an existing slot.
     */
    function inspectSlotFit(deck, card) {
        if (!deck || !card) return { ok: false, slotType: 'passive', needsOverwrite: false, existingIds: [] };
        if (card.flags?.instantReroll || card.flags?.instantConsume) {
            return {
                ok: true,
                slotType: 'instant',
                freeIndex: 0,
                needsOverwrite: false,
                existingIds: []
            };
        }
        if (card.tier === 'H') {
            const existingH = getEquippedHeroicIds(deck);
            if (existingH.length > 0) {
                return {
                    ok: true,
                    slotType: 'heroic',
                    freeIndex: -1,
                    needsOverwrite: true,
                    existingIds: existingH
                };
            }
        }
        const slotType = getCardSlotType(card);
        if (slotType === 'active') {
            const freeIdx = deck.activeSlots.findIndex((s) => !s);
            return {
                ok: true,
                slotType,
                freeIndex: freeIdx,
                needsOverwrite: freeIdx === -1,
                existingIds: deck.activeSlots.slice()
            };
        }
        if (slotType === 'heroic') {
            return {
                ok: true,
                slotType,
                freeIndex: deck.heroicSlot ? -1 : 0,
                needsOverwrite: Boolean(deck.heroicSlot),
                existingIds: deck.heroicSlot ? [deck.heroicSlot] : []
            };
        }
        const maxP = deck.maxPassiveSlots || 5;
        const hasRoom = deck.passiveSlots.length < maxP;
        return {
            ok: true,
            slotType: 'passive',
            freeIndex: hasRoom ? deck.passiveSlots.length : -1,
            needsOverwrite: !hasRoom,
            existingIds: deck.passiveSlots.slice()
        };
    }

    /**
     * Equips `cardId` into `deck`, optionally overwriting `overwriteIndex`.
     * Returns metadata about immediate meta effects (rerolls, bloodPact, maverick).
     */
    function equipCard(deck, cardId, overwriteIndex = -1) {
        const card = window.HeroicData?.CARD_BY_ID?.[cardId];
        if (!deck || !card) return { equipped: false };

        if (card.flags?.instantReroll || card.flags?.instantConsume) {
            return {
                equipped: true,
                slotType: 'instant',
                replacedId: null,
                grantRerolls: card.flags?.instantReroll || 1,
                triggerBloodPact: false,
                grantMaverick: false
            };
        }

        const slotType = getCardSlotType(card);
        let replacedId = null;

        if (card.tier === 'H') {
            const existingH = getEquippedHeroicIds(deck);
            if (existingH.length > 0) {
                const targetId = (overwriteIndex >= 0 && overwriteIndex < existingH.length)
                    ? existingH[overwriteIndex]
                    : existingH[0];
                replacedId = targetId;
                if (deck.heroicSlot === targetId) deck.heroicSlot = null;
                for (let ai = 0; ai < (deck.activeSlots || []).length; ai++) {
                    if (deck.activeSlots[ai] === targetId) deck.activeSlots[ai] = null;
                }
            }
        }

        if (slotType === 'active') {
            const freeIdx = deck.activeSlots.findIndex((s) => !s);
            if (freeIdx !== -1) {
                deck.activeSlots[freeIdx] = cardId;
            } else {
                const idx = (overwriteIndex === 0 || overwriteIndex === 1) ? overwriteIndex : 0;
                replacedId = replacedId || deck.activeSlots[idx];
                deck.activeSlots[idx] = cardId;
            }
        } else if (slotType === 'heroic') {
            replacedId = replacedId || deck.heroicSlot;
            deck.heroicSlot = cardId;
        } else {
            const maxP = deck.maxPassiveSlots || 5;
            if (deck.passiveSlots.length < maxP) {
                deck.passiveSlots.push(cardId);
            } else {
                const idx = (overwriteIndex >= 0 && overwriteIndex < deck.passiveSlots.length) ? overwriteIndex : 0;
                replacedId = deck.passiveSlots[idx];
                deck.passiveSlots[idx] = cardId;
            }
        }

        const effects = {
            equipped: true,
            slotType,
            replacedId,
            grantRerolls: card.flags?.instantReroll || 0,
            triggerBloodPact: Boolean(card.flags?.bloodPact),
            grantMaverick: Boolean(card.flags?.maverick)
        };

        if (card.flags?.glassCannon) {
            deck.excludeArmorCards = true;
        }
        if (card.flags?.bloodPact) {
            deck.maxPassiveSlots = 6;
        }
        if (card.flags?.maverick) {
            deck.maverickCharges = (deck.maverickCharges || 0) + 1;
        }

        return effects;
    }

    /**
     * Counts tags across all equipped cards and returns active Tag Synergies (Set Bonuses).
     */
    function computeSynergies(deck) {
        const cards = getAllCards(deck);
        const tagCounts = {};
        cards.forEach((c) => {
            if (!Array.isArray(c.tags)) return;
            c.tags.forEach((t) => {
                tagCounts[t] = (tagCounts[t] || 0) + 1;
            });
        });

        const distinctTagCount = Object.keys(tagCounts).length;
        const active = [];
        const activeIds = {};

        (window.HeroicData?.SYNERGIES || []).forEach((syn) => {
            if (syn.tag === 'DISTINCT') {
                if (distinctTagCount >= syn.minCount) {
                    active.push(syn);
                    activeIds[syn.id] = true;
                }
            } else if ((tagCounts[syn.tag] || 0) >= syn.minCount) {
                active.push(syn);
                activeIds[syn.id] = true;
            }
        });

        return { tagCounts, distinctTagCount, active, activeIds };
    }

    /**
     * Gunplay-First Hard-Cap Stat Pipeline:
     *   FinalStat = Clamp((Base + Flat) * (1 + sumPercent), Cap)
     */
    function computeStats(deck, ctx = {}) {
        const caps = window.HeroicData?.HARD_CAPS || {};
        const cards = getAllCards(deck);
        const synergies = computeSynergies(deck);
        const syn = synergies.activeIds;

        let damagePct = 0;
        let damageTakenPct = 0;
        let rpmPct = 0;
        let maxHpPct = 0;
        let armorFlat = 0;
        let moveSpeedPct = 0;
        let adsMovePct = 0;
        let recoilPct = 0;
        let moveSpreadPct = 0;
        let airSpreadPct = 0;
        let reloadSpeedPct = 0;
        let adsSpeedPct = 0;
        let drawSpeedPct = 0;
        let magSizePct = 0;
        let bulletSpeedPct = 0;
        let bulletDropPct = 0;
        let falloffRangePct = 0;
        let headshotDmgPct = 0;
        let limbDmgPct = 0;
        let longRangeDmgPct = 0;
        let sprintToFirePct = 0;
        let jumpHeightPct = 0;
        let hitboxPct = 0;
        let cooldownPct = 0;
        let elementalDurBonus = 0;
        let elementalIcdPct = 0;

        const flags = {};

        cards.forEach((card) => {
            const m = card.modifiers || {};
            if (m.damagePct) damagePct += m.damagePct;
            if (m.damageTakenPct) damageTakenPct += m.damageTakenPct;
            if (m.rpmPct) rpmPct += m.rpmPct;
            if (m.maxHpPct) maxHpPct += m.maxHpPct;
            if (m.armorFlat) armorFlat += m.armorFlat;
            if (m.moveSpeedPct) moveSpeedPct += m.moveSpeedPct;
            if (m.adsMovePct) adsMovePct += m.adsMovePct;
            if (m.recoilPct) recoilPct += m.recoilPct;
            if (m.moveSpreadPct) moveSpreadPct += m.moveSpreadPct;
            if (m.airSpreadPct) airSpreadPct += m.airSpreadPct;
            if (m.reloadSpeedPct) reloadSpeedPct += m.reloadSpeedPct;
            if (m.adsSpeedPct) adsSpeedPct += m.adsSpeedPct;
            if (m.drawSpeedPct) drawSpeedPct += m.drawSpeedPct;
            if (m.magSizePct) magSizePct += m.magSizePct;
            if (m.bulletSpeedPct) bulletSpeedPct += m.bulletSpeedPct;
            if (m.bulletDropPct) bulletDropPct += m.bulletDropPct;
            if (m.falloffRangePct) falloffRangePct += m.falloffRangePct;
            if (m.headshotDmgPct) headshotDmgPct += m.headshotDmgPct;
            if (m.limbDmgPct) limbDmgPct += m.limbDmgPct;
            if (m.longRangeDmgPct) longRangeDmgPct += m.longRangeDmgPct;
            if (m.sprintToFirePct) sprintToFirePct += m.sprintToFirePct;
            if (m.jumpHeightPct) jumpHeightPct += m.jumpHeightPct;
            if (m.hitboxPct) hitboxPct += m.hitboxPct;

            if (card.flags) {
                Object.keys(card.flags).forEach((k) => {
                    if (k === 'elemental') {
                        flags.elementals = flags.elementals || {};
                        flags.elementals[card.flags.elemental] = true;
                    } else if (card.flags[k]) {
                        flags[k] = card.flags[k];
                    }
                });
            }
        });

        // Tag Synergy Set Bonuses
        if (syn.GUN) rpmPct += 0.06;
        if (syn.MOBILITY) cooldownPct -= 0.10;
        if (syn.TACTICAL) flags.seeEnemyCooldowns = true;
        if (syn.DEFENSE) flags.elementalImmune = true;
        if (syn.ELEMENTAL) {
            elementalDurBonus += 0.8;
            elementalIcdPct -= 0.20;
        }
        const hpRatio = typeof ctx.hpRatio === 'number' ? ctx.hpRatio : 1.0;
        if (syn.RECKLESS && hpRatio < 0.50) {
            damagePct += 0.06;
            moveSpeedPct += 0.08;
            adsSpeedPct += 0.10;
        }
        if (syn.WELL_PREPARED) {
            moveSpeedPct += 0.02;
            rpmPct += 0.02;
            damagePct += 0.02;
            adsSpeedPct += 0.02;
            reloadSpeedPct += 0.02;
            magSizePct += 0.02;
            maxHpPct += 0.02;
            armorFlat += 2;
            recoilPct -= 0.02;
            hitboxPct -= 0.02;
            cooldownPct -= 0.02;
        }

        // Conditional runtime modifiers & Environmental Events
        if (ctx.envEventId === 'overcharge') {
            cooldownPct -= 0.25;
        } else if (ctx.envEventId === 'high_stakes') {
            moveSpeedPct += 0.10;
            reloadSpeedPct += 0.15;
        }
        if (flags.desperado && hpRatio < 0.35) {
            rpmPct += 0.12;
            moveSpeedPct += 0.05;
        }
        if (flags.avenger && ctx.isVsPreviousKiller) {
            damagePct += 0.08;
        }
        if (flags.gunslinger && ctx.usingPistol) {
            damagePct += 0.15;
            adsSpeedPct += 0.35;
            moveSpeedPct += 0.20;
            flags.infiniteMag = true;
        }
        if (ctx.bloodFrenzyActive) {
            damagePct += 0.03;
            rpmPct += 0.05;
            recoilPct -= 0.05;
            moveSpeedPct += 0.08;
            reloadSpeedPct += 0.10;
        }
        if (ctx.maverickActive) {
            maxHpPct -= 0.10;
        }

        // Temporary Active Speed Bursts & Elemental Debuffs (applied on top / clamped carefully)
        let tempSpeedBonus = 0;
        if (ctx.openingRushActive) tempSpeedBonus += 0.35;
        if (ctx.stealthCloakActive) tempSpeedBonus += 0.10;
        if (ctx.secondWindSpeedActive) tempSpeedBonus += 0.35;

        let slowFactor = 1.0;
        if (!flags.elementalImmune) {
            if (ctx.frostSlowActive) {
                slowFactor *= (1 - (ctx.frostSlowAmt || 0.12));
                reloadSpeedPct -= 0.15;
            }
            if (ctx.gravitySlowActive) {
                slowFactor *= 0.85;
                jumpHeightPct -= 0.30;
            }
            if (ctx.mineSlowActive) {
                slowFactor *= 0.75;
            }
        }

        // Apply GDD v4.0 Hard Caps (using HeroicData.HARD_CAPS keys)
        const clampedDamagePct   = Math.min(caps.damageBonusPct ?? 0.18, damagePct);
        const clampedRpmPct      = Math.min(caps.rpmBonusPct ?? 0.12, rpmPct);
        const clampedMaxHpPct    = Math.max(-0.45, Math.min(caps.maxHpBonusPct ?? 0.35, maxHpPct));
        const clampedArmorFlat   = Math.max(0, Math.min(caps.maxArmorFlat ?? 30, Math.round(armorFlat)));
        const clampedPassiveSpd  = Math.max(-0.25, Math.min(caps.moveSpeedBonusPct ?? 0.20, moveSpeedPct));
        const clampedRecoilPct   = Math.max(-(caps.recoilReductionPct ?? 0.45), recoilPct);
        const clampedReloadPct   = Math.max(-0.40, Math.min(caps.handlingBonusPct ?? 0.40, reloadSpeedPct));
        const clampedAdsPct      = Math.max(-0.30, Math.min(caps.handlingBonusPct ?? 0.40, adsSpeedPct));
        const clampedDrawPct     = Math.max(-0.30, Math.min(caps.handlingBonusPct ?? 0.40, drawSpeedPct));

        const maxHp = Math.max(55, Math.round(100 * (1 + clampedMaxHpPct)));
        // Passive speed capped at +20%, while temporary active bursts (Opening Rush / Second Wind) still feel snappy
        const moveSpeedMult = Math.max(0.55, (1 + clampedPassiveSpd + tempSpeedBonus) * slowFactor);
        const shieldDmgMult = ctx.energyShieldUp ? 0.75 : 1.0;

        return {
            maxHp,
            maxArmor: clampedArmorFlat,
            damageMult: Math.max(0.45, (1 + clampedDamagePct) * shieldDmgMult),
            damageTakenMult: Math.max(0.7, 1 + damageTakenPct),
            rpmMult: Math.max(0.7, 1 + clampedRpmPct),
            moveSpeedMult,
            adsMoveMult: Math.max(0.7, 1 + adsMovePct),
            recoilMult: Math.max(0.55, 1 + clampedRecoilPct),
            moveSpreadMult: Math.max(0.25, 1 + moveSpreadPct),
            airSpreadMult: Math.max(0.25, 1 + airSpreadPct),
            reloadSpeedMult: Math.max(0.55, 1 + clampedReloadPct),
            adsSpeedMult: Math.max(0.60, 1 + clampedAdsPct),
            drawSpeedMult: Math.max(0.60, 1 + clampedDrawPct),
            magSizeMult: Math.max(1.0, 1 + magSizePct),
            bulletSpeedMult: Math.max(0.7, 1 + bulletSpeedPct),
            bulletDropMult: Math.max(0.4, 1 + bulletDropPct),
            falloffRangeMult: Math.max(0.8, 1 + falloffRangePct),
            headshotDmgMult: Math.max(0.8, 1 + headshotDmgPct),
            limbDmgMult: Math.max(0.7, 1 + limbDmgPct),
            longRangeDmgMult: Math.max(0.75, 1 + longRangeDmgPct),
            sprintToFireMult: Math.max(0.4, 1 + sprintToFirePct),
            jumpHeightMult: Math.max(0.5, 1 + jumpHeightPct),
            hitboxScale: Math.max(0.75, Math.min(1.20, 1 + hitboxPct)),
            cooldownMult: Math.max(0.55, 1 + cooldownPct),
            elementalDurBonus,
            elementalIcdMult: Math.max(0.6, 1 + elementalIcdPct),
            healPerRoundCap: caps.healPerRoundCap ?? 60,
            dotPer5sCap: caps.dotDmgPer5s ?? 15,
            flags,
            synergies
        };
    }

    /**
     * Synced Tier Draft Generator (Section 3 of GDD v4.0)
     * - Everyone receives the same tier template for `draftIndex`
     * - Comeback (lost previous round) receives 4 choices instead of 3
     * - Never offers duplicates of already-owned cards
     * - Excludes Armor cards if Glass Cannon is owned
     * - Excludes Blood Pact if competitor has < 2 lives
     * - From Draft 3+, guarantees at least 1 card matching an owned Tag
     */
    function rollDraftChoices(competitor, draftIndex, opts = {}) {
        const data = window.HeroicData;
        if (!data || !Array.isArray(data.CARDS)) return [];

        const deck = competitor?.deck || createEmptyDeck();
        const ownedIds = new Set(getAllCardIds(deck));
        const isComeback = Boolean(opts.isComeback);
        const passiveOnly = Boolean(opts.passiveOnly);
        const excludeSet = new Set(opts.excludeIds || []);

        let template = (opts.overrideTemplate && opts.overrideTemplate.length)
            ? opts.overrideTemplate.slice()
            : data.getDraftTierTemplate(draftIndex).slice();

        if (isComeback && template.length === 3) {
            // 4th Comeback slot uses the highest rarity present in the round's template
            const rankOrder = { C: 1, R: 2, E: 3, H: 4 };
            const topTier = template.slice().sort((a, b) => (rankOrder[b] || 0) - (rankOrder[a] || 0))[0] || 'R';
            template.push(topTier);
        }

        const ownedTags = new Set();
        getAllCards(deck).forEach((c) => (c.tags || []).forEach((t) => ownedTags.add(t)));

        const hasHeroicAlready = getEquippedHeroicIds(deck).length > 0;
        const isEligible = (card, tier, pickedIds) => {
            if (tier && card.tier !== tier) return false;
            if (ownedIds.has(card.id) || pickedIds.has(card.id) || excludeSet.has(card.id)) return false;
            if (passiveOnly && (card.type !== 'P' || card.tier === 'H')) return false;
            if (hasHeroicAlready && card.tier === 'H' && tier !== 'H') return false;
            if (deck.excludeArmorCards && card.flags?.isArmorCard) return false;
            if (card.flags?.bloodPact && (competitor?.lives ?? 5) < 2) return false;
            return true;
        };

        const picked = [];
        const pickedIds = new Set();
        let hasTagMatch = false;

        template.forEach((tier, idx) => {
            let pool = data.CARDS.filter((c) => isEligible(c, tier, pickedIds));
            // Fallback if a tier pool is exhausted (e.g. player owns nearly all cards of that tier)
            if (pool.length === 0) {
                pool = data.CARDS.filter((c) => isEligible(c, null, pickedIds));
            }
            if (pool.length === 0) return;

            // From Draft 3+, guarantee at least 1 card shares a Tag with current build on the last slot if none yet
            const needTagGuarantee = draftIndex >= 3 && ownedTags.size > 0 && !hasTagMatch && idx === template.length - 1;
            if (needTagGuarantee) {
                const tagPool = pool.filter((c) => (c.tags || []).some((t) => ownedTags.has(t)));
                if (tagPool.length > 0) pool = tagPool;
            }

            const chosen = pool[Math.floor(Math.random() * pool.length)];
            if (chosen) {
                picked.push(chosen);
                pickedIds.add(chosen.id);
                if ((chosen.tags || []).some((t) => ownedTags.has(t))) {
                    hasTagMatch = true;
                }
            }
        });

        return picked;
    }

    window.HeroicStats = {
        createEmptyDeck,
        getAllCardIds,
        getAllCards,
        getEquippedHeroicIds,
        hasCard,
        getCardSlotType,
        inspectSlotFit,
        equipCard,
        computeSynergies,
        computeStats,
        rollDraftChoices
    };
})();
