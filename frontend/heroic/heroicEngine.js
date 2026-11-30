/**
 * heroicEngine.js — Complete 12-Player 1v1 Roguelike Card Arena Engine (GDD v4.0 Phases 1–4)
 *
 * State Machine:
 *   IDLE -> DRAFT (Draft 0: 15s) -> [PREVIEW (10s) -> COMBAT (75s / 40s) -> OVERTIME (30s)
 *   -> FINAL_COLLAPSE (15s) -> ROUND_END (3s) -> DRAFT (15s + Last Life / Blood Pact bonus)]
 *   -> SPECTATOR (optional Env Event Voting) -> GAME_OVER
 */
(function () {
    'use strict';

    class HeroicEngine {
        constructor() {
            this.enabled = false;
            this.active = false;
            this.listeners = new Set();
            this.state = this._createEmptyState();
            this.opponentBot = null;
            this.hiddenBaseBots = [];
            this.playerRoundDamage = 0;
            this.opponentRoundDamage = 0;
            this.pendingTradeCheck = null;
            this.zoneTickAccum = 0;
            this.radarPingAccum = 0;
            this.combatElapsed = 0;
            this.reachedOvertimeThisRound = false;
            this.captureProgress = 0;
            this.captureOwner = null;
            this.botDecisionTimer = 0;
            this.botTargetPos = null;
            this.botSkillCheckAccum = 0;
            this.cachedPlayerStats = null;
            this.cachedOppStats = null;
            this.skillBannerTimer = 0;
            this.savedSceneFog = null;
            this.savedAmbientIntensity = null;
            this.spectatorSimTimer = 0;
            this.queuedDrafts = []; // queue of { draftIndex, isComeback, passiveOnly, bonusReason }
        }

        _createEmptyState() {
            return {
                phase: 'IDLE', // IDLE | DRAFT | PREVIEW | COMBAT | OVERTIME | FINAL_COLLAPSE | ROUND_END | SPECTATOR | GAME_OVER
                round: 0,
                draftIndex: 0,
                phaseTimer: 0,
                phaseDuration: 0,
                feverEnabled: false,
                feverActive: false,
                competitors: [],
                pairings: [],
                byeCompetitorId: null,
                lastByeCompetitorId: null,
                activeArenaId: null,
                activeArenaName: '',
                activeArenaStyle: '',
                lastArenaId: null,
                activeEnvEvent: null,        // { id, name, desc }
                nextEnvEvent: null,
                spectatorVoteOptions: [],    // 3 random env events to vote on
                spectatorVotedId: null,
                spectatorWatchPair: null,    // { aName, bName, aLives, bLives }
                playerMatch: null,
                draft: null,                 // { draftIndex, choices, isComeback, bonusReason, rerolls, maxRerolls, pendingOverwrite }
                activeSlots: [null, null],   // live status for Q / E HUD dock
                activeSynergies: [],
                tagCounts: {},
                playerStatuses: { playerBuffs: [], playerDebuffs: [], botDebuffs: [] },
                opponentVitals: { visible: false, hp: 100, maxHp: 100, armor: 0, maxArmor: 0, debuffs: [] },
                skillBanner: '',
                activeSkillsLocked: false,
                radarPingActive: false,
                radarNextPingIn: 0,
                zoneActive: false,
                zoneRadius: 0,
                zoneMaxRadius: 25,
                captureActive: false,
                captureProgress: 0,
                captureOwner: null,
                roundOutcome: null,
                playerPlacement: null,
                lastLifeBonusArmed: false,
                opponentCooldownsHint: null, // populated when player has TACTICAL x3 synergy
                telemetry: {
                    roundsPlayed: 0,
                    overtimeRounds: 0,
                    first5sDeaths: 0
                }
            };
        }

        subscribe(fn) {
            this.listeners.add(fn);
            try { fn(this.state); } catch (e) { console.error('[Heroic] listener error:', e); }
            return () => this.listeners.delete(fn);
        }

        _emit() {
            this.listeners.forEach((fn) => {
                try { fn(this.state); } catch (e) { console.error('[Heroic] listener error:', e); }
            });
        }

        _getBridge() {
            return (typeof window !== 'undefined' && window.BRBridge) ? window.BRBridge : null;
        }

        _getAvailableWeaponsForCategory(catObj) {
            const weaponsMap = (typeof window !== 'undefined' && window.WEAPONS) ? window.WEAPONS : null;
            if (!catObj) return ['an94', 'm4a1'];
            if (!weaponsMap) return catObj.weapons.slice();
            const valid = catObj.weapons.filter((k) => Boolean(weaponsMap[k]));
            return valid.length > 0 ? valid : catObj.weapons.slice();
        }

        _getAllAvailableWeapons() {
            const cats = window.HeroicData?.WEAPON_CATEGORIES || [];
            const all = [];
            cats.forEach((c) => {
                this._getAvailableWeaponsForCategory(c).forEach((w) => {
                    if (!all.includes(w)) all.push(w);
                });
            });
            return all;
        }

        _getPlayerDisplayName() {
            try {
                const name = window.UIStore?.getState?.().playerProfile?.name;
                if (name) return String(name).toUpperCase();
            } catch { /* ignore */ }
            return 'OPERATIVE';
        }

        setFeverEnabled(enabled) {
            this.state.feverEnabled = Boolean(enabled);
            const cfg = window.HeroicData?.HEROIC_CONFIG;
            if (cfg) {
                this.state.feverActive = Boolean(this.state.feverEnabled && this.state.round >= cfg.FEVER_START_ROUND);
            }
            this._emit();
        }

        startMatch(opts = {}) {
            const data = window.HeroicData;
            const statsApi = window.HeroicStats;
            const bridge = this._getBridge();
            if (!data || !statsApi) {
                console.error('[Heroic] HeroicData or HeroicStats not loaded.');
                return false;
            }

            if (window.BR && window.BR.active && typeof window.BR.exitMatch === 'function') {
                try { window.BR.exitMatch(); } catch (e) {}
            }

            this.enabled = true;
            this.active = true;
            this.queuedDrafts = [];
            this.state = this._createEmptyState();
            this.state.feverEnabled = Boolean(opts.feverEnabled);

            if (window.HeroicTelemetry) {
                window.HeroicTelemetry.recordMatchStart();
            }
            if (window.CaseSystem && typeof window.CaseSystem.onMatchStart === 'function') {
                try { window.CaseSystem.onMatchStart(); } catch (e) {}
            }

            // Initialize 4 GLB Heroic arenas on Y = 120 and hook live spawn snap when a GLB finishes streaming
            if (window.HeroicArenas && bridge && bridge.scene) {
                window.HeroicArenas.ensureBuilt(bridge.scene, bridge.collidableObjects);
                window.HeroicArenas.onArenaReady = (loadedArena) => {
                    if (!this.active || window.HeroicArenas.activeArena !== loadedArena) return;
                    const br = this._getBridge();
                    window.HeroicArenas.rollRoundSpawns(loadedArena);
                    this.state.zoneMaxRadius = loadedArena.maxZoneRadius;
                    if (!this.state.zoneActive) this.state.zoneRadius = loadedArena.maxZoneRadius;
                    if (br && typeof br.teleportPlayer === 'function' && (this.state.phase === 'DRAFT' || this.state.phase === 'PREVIEW' || (this.state.phase === 'COMBAT' && this.combatElapsed < 1.5))) {
                        br.teleportPlayer(loadedArena.spawnA.x, loadedArena.spawnA.y, loadedArena.spawnA.z, loadedArena.spawnYawA || 0);
                    }
                    if (this.opponentBot && this.opponentBot.mesh && (this.state.phase === 'PREVIEW' || (this.state.phase === 'COMBAT' && this.combatElapsed < 1.5))) {
                        this.opponentBot.mesh.position.copy(loadedArena.spawnB);
                        this.opponentBot.waypoints = loadedArena.waypoints.slice();
                        this.opponentBot.mesh.lookAt(loadedArena.center.x, loadedArena.spawnB.y, loadedArena.center.z);
                        this.botTargetPos = loadedArena.center.clone();
                    }
                };
                window.HeroicArenas.setVisible(true);
            }

            this._stashBaseBots();
            if (window.HeroicSkills) window.HeroicSkills.resetRoundState();

            const startLives = data.HEROIC_CONFIG.STARTING_LIVES;
            const makeComp = (base) => Object.assign({
                lives: startLives,
                maxLives: startLives,
                alive: true,
                eliminatedRound: null,
                wins: 0,
                losses: 0,
                totalDamage: 0,
                hasReceivedBye: false,
                wasByeLastRound: false,
                recentOpponents: [],
                lockedWeaponKey: null,
                lastLifeBonusUsed: false,
                pendingLastLifeBonus: false,
                lastRoundLost: false,
                rerolls: data.HEROIC_CONFIG.STARTING_REROLLS || 1,
                killedByIds: [],
                deck: statsApi.createEmptyDeck(),
                cards: [],
                lastMaxHp: 100
            }, base);

            const roster = [
                makeComp({
                    id: 'player',
                    name: this._getPlayerDisplayName(),
                    isPlayer: true,
                    skill: 0.72
                })
            ];

            data.AI_COMPETITORS.forEach((ai) => {
                roster.push(makeComp({
                    id: ai.id,
                    name: ai.name,
                    isPlayer: false,
                    skill: ai.skill,
                    style: ai.style
                }));
            });

            this.state.competitors = roster;
            this._refreshPlayerStatsAndDeckView();

            // Activate a random initial GLB arena for 3D backdrop during Draft 0
            if (window.HeroicArenas) {
                const initSpec = data.MINI_ARENAS[Math.floor(Math.random() * data.MINI_ARENAS.length)] || data.MINI_ARENAS[0];
                const initArena = window.HeroicArenas.activateArena(initSpec.id);
                if (initArena && bridge && typeof bridge.teleportPlayer === 'function') {
                    bridge.teleportPlayer(initArena.spawnA.x, initArena.spawnA.y, initArena.spawnA.z, initArena.spawnYawA || 0);
                }
            }

            if (bridge) {
                bridge.playerHasDeployed = true;
                bridge.isDead = false;
                if (typeof window !== 'undefined') window.playerHasDeployed = true;
                try { bridge.controls?.unlock?.(); } catch (e) {}
            }
            if (window.UIStore) {
                window.UIStore.setState({
                    mode: 'heroic',
                    screen: 'playing',
                    hudVisible: true,
                    hudPreview: false
                });
            }

            if (opts.skipDraft0) {
                this._startNextRound();
            } else {
                // GDD State Machine starts with DRAFT_0 (Common x3, 15s)
                this._beginDraftQueue([{ draftIndex: 0, isComeback: false, passiveOnly: false, bonusReason: 'DRAFT 0 // OPENING BUILD' }]);
            }
            return true;
        }

        exitMatch(returnToMenu = true) {
            this.active = false;
            this.enabled = false;
            this.pendingTradeCheck = null;
            this.queuedDrafts = [];
            this._clearEnvEventVisuals();
            this._removeOpponentBot();
            this._restoreBaseBots();
            if (window.HeroicSkills) window.HeroicSkills.resetRoundState();
            const bridgePre = this._getBridge();
            if (bridgePre && typeof bridgePre.clearHeroicThrowables === 'function') bridgePre.clearHeroicThrowables();
            if (window.HeroicArenas) window.HeroicArenas.setVisible(false);
            this.state = this._createEmptyState();
            this._emit();

            const bridge = this._getBridge();
            if (bridge) {
                bridge.playerHasDeployed = false;
                bridge.isDead = false;
                if (typeof window !== 'undefined') window.playerHasDeployed = false;
                try { bridge.controls?.unlock?.(); } catch (e) {}
            }
            if (returnToMenu && window.UIStore) {
                window.UIStore.setState({ hudVisible: false });
                window.UIStore.setScreen('menu');
            }
        }

        _stashBaseBots() {
            const bridge = this._getBridge();
            if (!bridge || !Array.isArray(bridge.bots)) return;
            this.hiddenBaseBots = [];
            bridge.bots.forEach((b) => {
                if (!b || b.heroicMode) return;
                this.hiddenBaseBots.push({ bot: b, prevDisabled: b.updateDisabled, prevVisible: b.mesh ? b.mesh.visible : true });
                b.updateDisabled = true;
                if (b.mesh) b.mesh.visible = false;
            });
        }

        _restoreBaseBots() {
            this.hiddenBaseBots.forEach(({ bot, prevDisabled, prevVisible }) => {
                if (!bot) return;
                bot.updateDisabled = prevDisabled;
                if (bot.mesh) bot.mesh.visible = prevVisible;
            });
            this.hiddenBaseBots = [];
        }

        _removeOpponentBot() {
            const bridge = this._getBridge();
            if (!this.opponentBot) return;
            try {
                if (this.opponentBot.mesh && bridge && bridge.scene) {
                    bridge.scene.remove(this.opponentBot.mesh);
                }
                if (bridge && Array.isArray(bridge.bots)) {
                    const idx = bridge.bots.indexOf(this.opponentBot);
                    if (idx >= 0) bridge.bots.splice(idx, 1);
                }
            } catch (e) { /* ignore */ }
            this.opponentBot = null;
        }

        _spawnOpponentBot(opponentComp, arena, weaponKey) {
            this._removeOpponentBot();
            const bridge = this._getBridge();
            if (!bridge || !bridge.BotClass || !arena) return null;

            const oppStats = window.HeroicStats.computeStats(opponentComp.deck, {
                envEventId: this.state.activeEnvEvent?.id || null
            });
            this.cachedOppStats = oppStats;

            const wSpec = (typeof window !== 'undefined' && window.WEAPONS) ? (window.WEAPONS[weaponKey] || {}) : {};
            const baseClip = wSpec.maxClip || 30;
            const oppClipCap = Math.max(1, Math.round(baseClip * (oppStats.magSizeMult || 1.0)));

            const spawnPos = arena.spawnB.clone();
            const bot = new bridge.BotClass(opponentComp.name, spawnPos);
            bot.heroicMode = true;
            bot.heroicFrozen = true;
            bot.heroicSkill = opponentComp.skill || 0.6;
            bot.heroicStyle = opponentComp.style || 'TACTICAL';
            bot.heroicWeaponKey = weaponKey;
            bot.weapon = String(weaponKey || 'M4A1').toUpperCase();
            bot.heroicClip = oppClipCap;
            bot.heroicMaxClip = oppClipCap;
            bot.heroicReloadUntil = 0;
            bot.heroicTelegraphUntil = 0;
            bot.heroicTelegraphOrigin = null;
            bot.maxHealth = oppStats.maxHp || 100;
            bot.health = bot.maxHealth;
            bot.heroicMaxArmor = oppStats.maxArmor || 0;
            bot.heroicArmor = oppStats.maxArmor || 0;
            bot.state = 'PATROL';
            bot.waypoints = arena.waypoints.slice();
            bot.mesh.position.copy(spawnPos);
            bot.mesh.scale.setScalar(oppStats.hitboxScale || 1.0);
            bot.mesh.lookAt(arena.center.x, spawnPos.y, arena.center.z);
            if (bot.hpGroup) bot.hpGroup.visible = true;
            if (bot.hpFill) {
                bot.hpFill.scale.x = 1;
                bot.hpFill.position.x = 0;
                bot.hpFill.material.color.setHex(0x10b981);
            }
            if (Array.isArray(bridge.bots)) bridge.bots.push(bot);
            this.opponentBot = bot;
            this.botTargetPos = arena.center.clone();
            return bot;
        }

        _getCompetitor(id) {
            return this.state.competitors.find((c) => c.id === id) || null;
        }

        _getAliveCompetitors() {
            return this.state.competitors.filter((c) => c.alive);
        }

        _refreshPlayerStatsAndDeckView() {
            const player = this._getCompetitor('player');
            const opp = this.state.playerMatch?.opponentId ? this._getCompetitor(this.state.playerMatch.opponentId) : null;
            const bridge = this._getBridge();
            if (!player || !window.HeroicStats) return null;

            const ctx = window.HeroicSkills ? window.HeroicSkills.getPlayerRuntimeContext(bridge, player, opp) : {};
            const stats = window.HeroicStats.computeStats(player.deck, ctx);
            player.lastMaxHp = stats.maxHp;
            player.cards = window.HeroicStats.getAllCardIds(player.deck);
            this.cachedPlayerStats = stats;

            this.state.activeSynergies = stats.synergies.active.slice();
            this.state.tagCounts = Object.assign({}, stats.synergies.tagCounts);

            // Sync live Active Slot dock view (Q = index 0, E = index 1)
            const byId = window.HeroicData?.CARD_BY_ID || {};
            const skills = window.HeroicSkills;
            this.state.activeSlots = [0, 1].map((idx) => {
                const cid = player.deck.activeSlots[idx];
                const card = cid ? byId[cid] : null;
                const cd = skills ? skills.slotCooldowns[idx] : 0;
                const charges = skills ? skills.slotCharges[idx] : null;
                const suppressed = skills ? (skills.now < skills.slotSuppressedUntil[idx]) : false;
                const suppressedSec = skills ? Math.max(0, skills.slotSuppressedUntil[idx] - skills.now) : 0;
                return {
                    key: idx === 0 ? 'Q' : 'E',
                    cardId: cid || null,
                    name: card ? card.name : 'EMPTY',
                    tier: card ? card.tier : null,
                    cooldown: cd,
                    maxCooldown: card ? (card.cooldown || 15) * (stats.cooldownMult || 1) : 0,
                    charges,
                    suppressed,
                    suppressedSec,
                    locked: Boolean(this.state.activeSkillsLocked)
                };
            });

            // Tactical x3 synergy: display live opponent active cooldowns/suppression/charges
            if (stats.flags.seeEnemyCooldowns && opp && opp.deck) {
                this.state.opponentCooldownsHint = opp.deck.activeSlots
                    .map((cid, idx) => {
                        if (!cid) return null;
                        const c = byId[cid];
                        if (!c) return null;
                        const oCd = skills ? (skills.oppState?.slotCooldowns?.[idx] || 0) : 0;
                        const oSup = skills ? Math.max(0, (skills.oppState?.slotSuppressedUntil?.[idx] || 0) - skills.now) : 0;
                        const oChg = skills ? skills.oppState?.slotCharges?.[idx] : null;
                        let statusText = 'READY';
                        if (oSup > 0) statusText = `SUPP ${Math.ceil(oSup)}S`;
                        else if (oChg !== null && oChg <= 0) statusText = 'USED';
                        else if (oCd > 0) statusText = `${oCd.toFixed(1)}S CD`;
                        return { name: c.name, cd: c.cooldown || 15, statusText };
                    })
                    .filter(Boolean);
            } else {
                this.state.opponentCooldownsHint = null;
            }

            if (skills && typeof skills.getLiveStatusBadges === 'function') {
                this.state.playerStatuses = skills.getLiveStatusBadges(stats, bridge);
            }
            const bot = this.opponentBot;
            if (bot) {
                const recentHit = (performance.now() - (bot.heroicLastHitAt || 0)) < 2500;
                const vis = Boolean(bot.hpGroup?.visible || recentHit || (skills && skills.isBotRevealed() && !this.cachedOppStats?.flags?.ghost));
                this.state.opponentVitals = {
                    visible: vis,
                    hp: Math.max(0, Math.round(bot.health || 0)),
                    maxHp: Math.max(1, Math.round(bot.maxHealth || 100)),
                    armor: Math.max(0, Math.round(bot.heroicArmor || 0)),
                    maxArmor: Math.max(0, Math.round(bot.heroicMaxArmor || this.cachedOppStats?.maxArmor || 0)),
                    debuffs: this.state.playerStatuses?.botDebuffs || []
                };
            } else {
                this.state.opponentVitals = { visible: false, hp: 100, maxHp: 100, armor: 0, maxArmor: 0, debuffs: [] };
            }

            return stats;
        }

        getPlayerStats() {
            if (!this.active) return null;
            if (!this.cachedPlayerStats) this._refreshPlayerStatsAndDeckView();
            return this.cachedPlayerStats;
        }

        getOpponentStats() {
            if (!this.active) return null;
            return this.cachedOppStats;
        }

        // ==================== DRAFT PHASE (15s, Synced Tier, Comeback, Reroll, Overwrite, Last Life) ====================
        _beginDraftQueue(draftSpecs) {
            this.queuedDrafts = draftSpecs.slice();
            // AI competitors draft 1 card per normal draft step
            const primary = this.queuedDrafts[0];
            if (primary && !primary.passiveOnly) {
                this._runAIDrafts(primary.draftIndex);
            }
            this._openNextQueuedDraft();
        }

        _scoreAICard(comp, card) {
            if (!card) return -999;
            const tierScores = { C: 10, R: 22, E: 36, H: 58 };
            let score = tierScores[card.tier] || 10;
            const syn = window.HeroicStats.computeSynergies(comp.deck);
            const curTags = syn.tagCounts || {};
            const styleTags = {
                AGGRESSIVE: ['GUN', 'RECKLESS'],
                TACTICAL: ['TACTICAL', 'ELEMENTAL'],
                PRECISION: ['GUN', 'TACTICAL'],
                DEFENSIVE: ['DEFENSE', 'HEAL'],
                MOBILITY: ['MOBILITY']
            }[comp.style || 'TACTICAL'] || [];

            (card.tags || []).forEach((t) => {
                const count = curTags[t] || 0;
                if (count === 2) score += 18;
                else if (count === 1) score += 9;
                else if (count === 0 && syn.distinctTagCount < 6) score += 4;
                if (styleTags.includes(t)) score += 8;
            });

            if (card.flags?.bloodPact && (comp.lives <= 2 || this.state.round >= 8)) {
                score -= 120;
            }
            if (card.type === 'A' && (comp.deck?.activeSlots || []).every(Boolean)) {
                score -= 6;
            }
            return score;
        }

        _runAIDrafts(draftIndex) {
            const statsApi = window.HeroicStats;
            const byId = window.HeroicData?.CARD_BY_ID || {};
            const maxRerolls = window.HeroicData?.HEROIC_CONFIG?.MAX_REROLLS || 3;
            if (!statsApi) return;
            this.state.competitors.forEach((comp) => {
                if (comp.isPlayer || !comp.alive) return;
                const doDraft = (isBonus, draftOpts = {}) => {
                    let choices = statsApi.rollDraftChoices(comp, draftIndex, {
                        isComeback: !isBonus && comp.lastRoundLost,
                        passiveOnly: Boolean(draftOpts.passiveOnly)
                    });
                    if (choices.length === 0) return;
                    let scored = choices.map((c) => ({ card: c, score: this._scoreAICard(comp, c) }))
                        .sort((a, b) => b.score - a.score);

                    if (!isBonus && comp.rerolls >= 2 && scored[0].score < 24) {
                        comp.rerolls -= 1;
                        const excludeIds = choices.map((c) => c.id);
                        const rerolled = statsApi.rollDraftChoices(comp, draftIndex, {
                            isComeback: comp.lastRoundLost,
                            passiveOnly: Boolean(draftOpts.passiveOnly),
                            excludeIds
                        });
                        if (rerolled.length > 0) {
                            choices = rerolled;
                            scored = choices.map((c) => ({ card: c, score: this._scoreAICard(comp, c) }))
                                .sort((a, b) => b.score - a.score);
                        }
                    }

                    const best = scored[0];
                    if (!best || !best.card) return;
                    const fit = statsApi.inspectSlotFit(comp.deck, best.card);
                    let owIdx = -1;
                    if (fit.needsOverwrite) {
                        let weakestIdx = 0;
                        let weakestScore = Infinity;
                        (fit.existingIds || []).forEach((eid, idx) => {
                            const ec = byId[eid];
                            const eScore = ec ? this._scoreAICard(comp, ec) : 0;
                            if (eScore < weakestScore) {
                                weakestScore = eScore;
                                weakestIdx = idx;
                            }
                        });
                        if (best.score <= weakestScore + 4) {
                            comp.rerolls = Math.min(maxRerolls, (comp.rerolls || 0) + 1);
                            return;
                        }
                        owIdx = weakestIdx;
                    }

                    const res = statsApi.equipCard(comp.deck, best.card.id, owIdx);
                    if (res.equipped && window.HeroicTelemetry && typeof window.HeroicTelemetry.recordBotDraftPick === 'function') {
                        window.HeroicTelemetry.recordBotDraftPick(choices.map((c) => c.id), best.card.id);
                    }
                    if (res.grantRerolls > 0) {
                        comp.rerolls = Math.min(maxRerolls, (comp.rerolls || 0) + res.grantRerolls);
                    }
                    if (res.triggerBloodPact && comp.lives >= 2) {
                        comp.lives -= 1;
                        doDraft(true, { passiveOnly: true });
                    }
                    comp.cards = statsApi.getAllCardIds(comp.deck);
                };
                doDraft(false);
                if (comp.pendingLastLifeBonus) {
                    comp.pendingLastLifeBonus = false;
                    doDraft(true);
                }
            });
        }

        _openNextQueuedDraft() {
            const player = this._getCompetitor('player');
            const cfg = window.HeroicData.HEROIC_CONFIG;
            if (!player || !player.alive) {
                this._enterSpectatorOrFinish();
                return;
            }
            if (this.queuedDrafts.length === 0) {
                this.state.draft = null;
                this._startNextRound();
                return;
            }

            const spec = this.queuedDrafts.shift();
            this.state.draftIndex = spec.draftIndex;
            const choices = window.HeroicStats.rollDraftChoices(player, spec.draftIndex, {
                isComeback: spec.isComeback,
                passiveOnly: spec.passiveOnly
            });

            if (choices.length === 0) {
                this._openNextQueuedDraft();
                return;
            }

            this.state.draft = {
                draftIndex: spec.draftIndex,
                choices,
                isComeback: Boolean(spec.isComeback),
                passiveOnly: Boolean(spec.passiveOnly),
                bonusReason: spec.bonusReason || null,
                rerolls: player.rerolls,
                maxRerolls: cfg.MAX_REROLLS || 3,
                pendingOverwrite: null
            };
            this._refreshPlayerStatsAndDeckView();
            this._enterPhase('DRAFT', cfg.PHASE_DURATIONS.DRAFT);
        }

        rerollDraft() {
            if (!this.active || this.state.phase !== 'DRAFT' || !this.state.draft) return false;
            const player = this._getCompetitor('player');
            if (!player || player.rerolls <= 0) return false;

            player.rerolls -= 1;
            const currentIds = this.state.draft.choices.map((c) => c.id);
            const nextChoices = window.HeroicStats.rollDraftChoices(player, this.state.draft.draftIndex, {
                isComeback: this.state.draft.isComeback,
                passiveOnly: this.state.draft.passiveOnly,
                excludeIds: currentIds
            });
            this.state.draft.choices = nextChoices.length > 0 ? nextChoices : this.state.draft.choices;
            this.state.draft.rerolls = player.rerolls;
            this.state.draft.pendingOverwrite = null;
            this._emit();
            return true;
        }

        skipDraft() {
            if (!this.active || this.state.phase !== 'DRAFT' || !this.state.draft) return false;
            const player = this._getCompetitor('player');
            const maxRerolls = window.HeroicData.HEROIC_CONFIG.MAX_REROLLS || 3;
            if (player) {
                player.rerolls = Math.min(maxRerolls, player.rerolls + 1);
            }
            if (window.HeroicTelemetry) {
                window.HeroicTelemetry.recordDraftOffer(this.state.draft.choices.map((c) => c.id), null);
            }
            this.state.draft = null;
            this._openNextQueuedDraft();
            return true;
        }

        cancelOverwrite() {
            if (!this.state.draft) return;
            this.state.draft.pendingOverwrite = null;
            this._emit();
        }

        pickDraftCard(cardId, overwriteIndex = -1) {
            if (!this.active || this.state.phase !== 'DRAFT' || !this.state.draft) return false;
            const player = this._getCompetitor('player');
            const card = window.HeroicData?.CARD_BY_ID?.[cardId];
            if (!player || !card) return false;

            const fit = window.HeroicStats.inspectSlotFit(player.deck, card);
            if (fit.needsOverwrite && overwriteIndex < 0) {
                this.state.draft.pendingOverwrite = {
                    cardId,
                    cardName: card.name,
                    slotType: fit.slotType,
                    existingIds: fit.existingIds
                };
                this._emit();
                return true;
            }

            const offeredIds = this.state.draft.choices.map((c) => c.id);
            const res = window.HeroicStats.equipCard(player.deck, cardId, overwriteIndex);
            if (!res.equipped) return false;

            if (window.HeroicTelemetry) {
                window.HeroicTelemetry.recordDraftOffer(offeredIds, cardId);
            }

            const maxRerolls = window.HeroicData.HEROIC_CONFIG.MAX_REROLLS || 3;
            if (res.grantRerolls > 0) {
                player.rerolls = Math.min(maxRerolls, player.rerolls + res.grantRerolls);
            }

            // Blood Pact: immediately sacrifice 1 life (>=2 lives) and queue 1 bonus Passive draft immediately
            if (res.triggerBloodPact && player.lives >= 2) {
                const armedLastLife = this._applyLifeLoss(player, 1);
                this.queuedDrafts.unshift({
                    draftIndex: this.state.draftIndex,
                    isComeback: false,
                    passiveOnly: true,
                    bonusReason: 'BLOOD PACT // 6TH PASSIVE SLOT'
                });
                if (armedLastLife && player.pendingLastLifeBonus) {
                    player.pendingLastLifeBonus = false;
                    this.queuedDrafts.push({
                        draftIndex: this.state.draftIndex,
                        isComeback: false,
                        passiveOnly: false,
                        bonusReason: 'LAST LIFE BONUS DRAFT'
                    });
                }
            }

            this._refreshPlayerStatsAndDeckView();
            this.state.draft = null;
            this._openNextQueuedDraft();
            return true;
        }

        // ==================== ENVIRONMENTAL EVENTS & SPECTATOR VOTING (Phase 4) ====================
        _applyEnvEventVisuals(envEvent) {
            this._clearEnvEventVisuals();
            const bridge = this._getBridge();
            const scene = bridge?.scene;
            if (!scene || !envEvent) return;

            this.savedSceneFog = scene.fog || null;
            if (envEvent.id === 'fog' && typeof THREE !== 'undefined') {
                scene.fog = new THREE.FogExp2(0x18212d, 0.032);
            } else if (envEvent.id === 'dusk' && typeof THREE !== 'undefined') {
                scene.fog = new THREE.FogExp2(0x090d14, 0.022);
                scene.traverse((obj) => {
                    if (obj.isAmbientLight && this.savedAmbientIntensity === null) {
                        this.savedAmbientIntensity = obj.intensity;
                        obj.intensity = Math.max(0.25, obj.intensity * 0.55);
                    }
                });
            }
        }

        _clearEnvEventVisuals() {
            const bridge = this._getBridge();
            const scene = bridge?.scene;
            if (!scene) return;
            if (this.savedSceneFog !== null) {
                scene.fog = this.savedSceneFog;
                this.savedSceneFog = null;
            }
            if (this.savedAmbientIntensity !== null) {
                scene.traverse((obj) => {
                    if (obj.isAmbientLight) obj.intensity = this.savedAmbientIntensity;
                });
                this.savedAmbientIntensity = null;
            }
        }

        getGravityMultiplier() {
            if (!this.active) return 1.0;
            return this.state.activeEnvEvent?.id === 'low_gravity' ? 0.70 : 1.0;
        }

        voteEnvironmentalEvent(eventId) {
            const isByeCombat = this.state.phase === 'COMBAT' && Boolean(this.state.playerMatch?.isBye);
            if (!this.active || (this.state.phase !== 'SPECTATOR' && !isByeCombat)) return false;
            const found = (this.state.spectatorVoteOptions || []).find((e) => e.id === eventId);
            if (!found) return false;
            this.state.spectatorVotedId = found.id;
            this.state.nextEnvEvent = found;
            this._emit();
            return true;
        }

        skipByeWarmup() {
            if (!this.active || this.state.phase !== 'COMBAT' || !this.state.playerMatch?.isBye) return;
            this._resolvePlayerRound(true, 'BYE ROUND');
        }

        setAttachment(slot, val) {
            if (!this.active || this.state.phase !== 'PREVIEW') return false;
            const bridge = this._getBridge();
            if (!bridge || typeof bridge.setHeroicAttachment !== 'function') return false;
            const ok = bridge.setHeroicAttachment(slot, val);
            if (ok && this.state.playerMatch) {
                this.state.playerMatch.attachments = bridge.getHeroicAttachments ? bridge.getHeroicAttachments() : null;
                this._emit();
            }
            return ok;
        }

        advanceSpectatorRound() {
            if (!this.active || this.state.phase !== 'SPECTATOR') return;
            const alive = this._getAliveCompetitors();
            if (alive.length <= 1) {
                this._finishTournament();
                return;
            }
            const cfg = window.HeroicData.HEROIC_CONFIG;
            this.state.round += 1;
            this.state.feverActive = Boolean(this.state.feverEnabled && this.state.round >= cfg.FEVER_START_ROUND);
            this.state.activeEnvEvent = this.state.nextEnvEvent || null;
            this._applyEnvEventVisuals(this.state.activeEnvEvent);

            const lifeLoss = this.state.feverActive ? cfg.FEVER_LIFE_LOSS : 1;
            const { pairings } = this._buildSwissPairings();
            this._simulateBackgroundPairings(lifeLoss);
            this._runAIDrafts(this.state.round);

            const remAlive = this._getAliveCompetitors();
            if (remAlive.length <= 1) {
                this._finishTournament();
                return;
            }
            // Prepare next Spectator vote options
            this._prepareSpectatorVote(pairings);
            this.state.phaseTimer = 8.0;
            this._emit();
        }

        _prepareSpectatorVote(pairings) {
            const allEvents = window.HeroicData.ENVIRONMENTAL_EVENTS.slice();
            for (let i = allEvents.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1));
                [allEvents[i], allEvents[j]] = [allEvents[j], allEvents[i]];
            }
            this.state.spectatorVoteOptions = allEvents.slice(0, 3);
            this.state.spectatorVotedId = null;
            this.state.nextEnvEvent = this.state.spectatorVoteOptions[0] || null;
            const topPair = (pairings || [])[0];
            if (topPair) {
                const a = this._getCompetitor(topPair.aId);
                const b = this._getCompetitor(topPair.bId);
                this.state.spectatorWatchPair = a && b
                    ? { aName: a.name, bName: b.name, aLives: a.lives, bLives: b.lives }
                    : null;
            }
        }

        _enterSpectatorOrFinish() {
            const alive = this._getAliveCompetitors();
            const player = this._getCompetitor('player');
            if (alive.length <= 1 || (player && player.alive)) {
                this._finishTournament();
                return;
            }
            // Eliminated player enters Spectator Mode with Environmental Event Voting (can click Finish/Leave anytime)
            this._removeOpponentBot();
            this._prepareSpectatorVote(this.state.pairings);
            this._enterPhase('SPECTATOR', 8.0);
        }

        // ==================== ROUND PROGRESSION & SWISS PAIRING ====================
        _pickArena() {
            const arenas = window.HeroicData.MINI_ARENAS;
            const candidates = arenas.filter((a) => a.id !== this.state.lastArenaId);
            const pool = candidates.length > 0 ? candidates : arenas;
            const chosen = pool[Math.floor(Math.random() * pool.length)];
            this.state.lastArenaId = chosen.id;
            return chosen;
        }

        _buildSwissPairings() {
            const alive = this._getAliveCompetitors();
            let pool = alive.slice();
            let byeId = null;

            if (pool.length % 2 === 1 && pool.length > 1) {
                let eligible = pool.filter((c) => !c.hasReceivedBye);
                if (eligible.length === 0) {
                    pool.forEach((c) => { c.hasReceivedBye = false; });
                    eligible = pool.slice();
                }
                if (pool.length >= 3 && this.state.lastByeCompetitorId) {
                    const filtered = eligible.filter((c) => c.id !== this.state.lastByeCompetitorId);
                    if (filtered.length > 0) eligible = filtered;
                }
                const byeComp = eligible[Math.floor(Math.random() * eligible.length)];
                byeComp.hasReceivedBye = true;
                byeId = byeComp.id;
                this.state.lastByeCompetitorId = byeId;
                pool = pool.filter((c) => c.id !== byeId);
            }

            pool.sort((a, b) => (b.lives - a.lives) || (Math.random() - 0.5));
            const allowRematch = alive.length <= 3;
            const pairings = [];
            const used = new Set();

            for (let i = 0; i < pool.length; i++) {
                const a = pool[i];
                if (used.has(a.id)) continue;
                let partnerIdx = -1;
                for (let j = i + 1; j < pool.length; j++) {
                    const b = pool[j];
                    if (used.has(b.id)) continue;
                    const recent = a.recentOpponents.includes(b.id) || b.recentOpponents.includes(a.id);
                    if (!recent || allowRematch) {
                        partnerIdx = j;
                        break;
                    }
                }
                if (partnerIdx === -1) {
                    for (let j = i + 1; j < pool.length; j++) {
                        if (!used.has(pool[j].id)) {
                            partnerIdx = j;
                            break;
                        }
                    }
                }
                if (partnerIdx !== -1) {
                    const b = pool[partnerIdx];
                    used.add(a.id);
                    used.add(b.id);
                    a.recentOpponents = [b.id, ...a.recentOpponents].slice(0, 2);
                    b.recentOpponents = [a.id, ...b.recentOpponents].slice(0, 2);
                    pairings.push({ aId: a.id, bId: b.id, winnerId: null });
                }
            }

            this.state.byeCompetitorId = byeId;
            this.state.pairings = pairings;
            return { pairings, byeId };
        }

        _startNextRound() {
            const alive = this._getAliveCompetitors();
            const player = this._getCompetitor('player');

            if (alive.length <= 1) {
                this._finishTournament();
                return;
            }
            if (!player || !player.alive) {
                this._enterSpectatorOrFinish();
                return;
            }

            const cfg = window.HeroicData.HEROIC_CONFIG;
            this.state.round += 1;
            this.state.feverActive = Boolean(this.state.feverEnabled && this.state.round >= cfg.FEVER_START_ROUND);
            this.state.roundOutcome = null;
            this.state.activeSkillsLocked = false;
            this.state.skillBanner = '';
            this.skillBannerTimer = 0;
            this.playerRoundDamage = 0;
            this.opponentRoundDamage = 0;
            this.pendingTradeCheck = null;
            this.captureProgress = 0;
            this.captureOwner = null;
            this.combatElapsed = 0;
            this.reachedOvertimeThisRound = false;
            this.radarPingAccum = 0;
            this.zoneTickAccum = 0;

            // Apply queued Environmental Event (if voted by spectators)
            this.state.activeEnvEvent = this.state.nextEnvEvent || null;
            this.state.nextEnvEvent = null;
            this._applyEnvEventVisuals(this.state.activeEnvEvent);

            const { pairings, byeId } = this._buildSwissPairings();
            const arenaSpec = this._pickArena();
            const arena = window.HeroicArenas ? window.HeroicArenas.activateArena(arenaSpec.id) : null;
            if (arena && window.HeroicArenas && typeof window.HeroicArenas.rollRoundSpawns === 'function') {
                window.HeroicArenas.rollRoundSpawns(arena);
            }
            this.state.activeArenaId = arenaSpec.id;
            this.state.activeArenaName = arenaSpec.name;
            this.state.activeArenaStyle = arenaSpec.styleLabel;
            this.state.zoneMaxRadius = arena ? arena.maxZoneRadius : 25;
            this.state.zoneRadius = this.state.zoneMaxRadius;
            this.state.zoneActive = false;
            this.state.captureActive = false;
            this.state.captureProgress = 0;
            this.state.captureOwner = null;
            this.state.radarPingActive = false;
            this.state.radarNextPingIn = cfg.RADAR_PING_START_SEC;

            // Random weapon category for this pair (Gunslinger overrides to SIDEARM)
            const cats = window.HeroicData.WEAPON_CATEGORIES;
            let cat = cats[Math.floor(Math.random() * cats.length)];
            const sidearmCat = cats.find((c) => c.id === 'SIDEARM') || cat;
            if (window.HeroicStats?.hasCard(player.deck, 'gunslinger')) {
                cat = sidearmCat;
            }
            const weapons = this._getAvailableWeaponsForCategory(cat);

            const isBye = byeId === 'player';
            let opponentId = null;
            if (!isBye) {
                const pair = pairings.find((p) => p.aId === 'player' || p.bId === 'player');
                opponentId = pair ? (pair.aId === 'player' ? pair.bId : pair.aId) : null;
            }
            const opponentComp = opponentId ? this._getCompetitor(opponentId) : null;

            const lockedWep = player.lockedWeaponKey;
            const selectable = weapons.filter((w) => w !== lockedWep);
            const defaultWeapon = (selectable.length > 0 ? selectable[0] : weapons[0]) || 'an94';

            const oppSourcePool = (opponentComp && window.HeroicStats?.hasCard(opponentComp.deck, 'gunslinger'))
                ? this._getAvailableWeaponsForCategory(sidearmCat)
                : weapons;
            const oppWeapons = oppSourcePool.filter((w) => !opponentComp || w !== opponentComp.lockedWeaponKey);
            const oppCandList = oppWeapons.length > 0 ? oppWeapons : oppSourcePool;
            const wTable = window.WEAPONS || {};
            const oppStyle = opponentComp?.style || 'TACTICAL';
            let oppWeapon = oppCandList[0] || 'm4a1';
            let bestWScore = -Infinity;
            oppCandList.forEach((wKey) => {
                const ws = wTable[wKey] || {};
                const dpsScore = (ws.damage || 25) * ((ws.fireRate || 600) / 600) * (ws.pellets || 1);
                let styleBonus = 0;
                if (oppStyle === 'AGGRESSIVE' && ((ws.fireRate || 0) >= 700 || (ws.pellets || 1) > 1)) styleBonus += 18;
                if (oppStyle === 'SNIPER' && (ws.isBoltAction || (ws.damage || 0) >= 60)) styleBonus += 24;
                const sc = dpsScore + styleBonus + Math.random() * 14;
                if (sc > bestWScore) { bestWScore = sc; oppWeapon = wKey; }
            });

            const oppSynergies = opponentComp ? window.HeroicStats.computeSynergies(opponentComp.deck).active : [];

            this.state.playerMatch = {
                isBye,
                opponentId,
                opponentName: opponentComp ? opponentComp.name : 'BYE // WARM-UP',
                opponentLives: opponentComp ? opponentComp.lives : 0,
                opponentCards: opponentComp ? opponentComp.cards.slice() : [],
                opponentSynergies: oppSynergies,
                opponentWeapon: oppWeapon,
                categoryId: cat.id,
                categoryLabel: cat.label,
                weapons,
                selectedWeapon: defaultWeapon,
                lockedWeapon: lockedWep,
                maverickActive: false,
                maverickAvailable: (player.deck?.maverickCharges || 0) > 0
            };

            const playerStats = this._refreshPlayerStatsAndDeckView();
            const oppStatsPre = opponentComp
                ? window.HeroicStats.computeStats(opponentComp.deck, { envEventId: this.state.activeEnvEvent?.id || null })
                : null;
            const weaponSpec = window.WEAPONS?.[defaultWeapon] || null;
            if (window.HeroicSkills) {
                window.HeroicSkills.initForRound(player, opponentComp, weaponSpec, playerStats, oppStatsPre);
            }
            this._refreshPlayerStatsAndDeckView();

            // Apply round start Max HP & Armor (zero natural HP regen!) and teleport to spawnA
            const bridge = this._getBridge();
            this.state.phase = 'PREVIEW';
            if (bridge) {
                if (typeof bridge.clearHeroicThrowables === 'function') bridge.clearHeroicThrowables();
                bridge.isDead = false;
                const startHp = playerStats?.maxHp || 100;
                const startArmor = playerStats?.maxArmor || 0;
                if (typeof bridge.setPlayerHealth === 'function') bridge.setPlayerHealth(startHp);
                else bridge.health = startHp;
                if (typeof bridge.setPlayerArmor === 'function') bridge.setPlayerArmor(startArmor);
                if (typeof bridge.updateHealthHUD === 'function') bridge.updateHealthHUD();
                if (typeof bridge.equipHeroicWeapon === 'function') {
                    bridge.equipHeroicWeapon(defaultWeapon, playerStats?.magSizeMult || 1.0);
                }
                if (arena && typeof bridge.teleportPlayer === 'function') {
                    bridge.teleportPlayer(arena.spawnA.x, arena.spawnA.y, arena.spawnA.z, arena.spawnYawA || 0);
                }
                try { bridge.controls?.unlock?.(); } catch (e) {}
            }

            const isBotsOn = (window.UIStore?.getState?.().botsEnabled !== false)
                && (bridge ? bridge.botsEnabled !== false : true);
            if (!isBye && isBotsOn && opponentComp && arena) {
                this._spawnOpponentBot(opponentComp, arena, oppWeapon);
            } else {
                this._removeOpponentBot();
            }

            this._enterPhase('PREVIEW', cfg.PHASE_DURATIONS.PREVIEW);
        }

        _enterPhase(phaseName, durationSec) {
            this.state.phase = phaseName;
            this.state.phaseDuration = durationSec;
            this.state.phaseTimer = durationSec;

            const bridge = this._getBridge();
            if (phaseName === 'PREVIEW' || phaseName === 'DRAFT' || phaseName === 'SPECTATOR' || phaseName === 'ROUND_END' || phaseName === 'GAME_OVER') {
                this.state.activeSkillsLocked = false;
                if (bridge) bridge.clearMovementInput?.();
                this._ensureCursorUnlocked();
                if (phaseName === 'ROUND_END') {
                    if (this.opponentBot) this.opponentBot.heroicFrozen = true;
                    if (window.HeroicArenas) {
                        window.HeroicArenas.updateZoneVisual(false, 0, false);
                        window.HeroicArenas.updateCaptureVisual(false, 0, null);
                    }
                }
            } else if (phaseName === 'COMBAT') {
                this.combatElapsed = 0;
                this.radarPingAccum = 0;
                this.state.activeSkillsLocked = true;
                // Early Overtime event starts zone at 40s instead of 75s
                if (this.state.activeEnvEvent?.id === 'early_overtime') {
                    this.state.phaseDuration = 40;
                    this.state.phaseTimer = 40;
                }
                if (this.opponentBot) this.opponentBot.heroicFrozen = false;
                if (this.state.playerMatch?.isBye) {
                    this._prepareSpectatorVote(this.state.pairings);
                    this.state.phaseDuration = 10;
                    this.state.phaseTimer = 10;
                    this._ensureCursorUnlocked();
                } else if (bridge) {
                    try { bridge.controls?.lock?.(); } catch (e) {}
                }
            } else if (phaseName === 'OVERTIME') {
                this.reachedOvertimeThisRound = true;
                this.state.zoneActive = true;
                this.state.captureActive = true;
                this.state.zoneRadius = this.state.zoneMaxRadius;
                if (window.HeroicArenas) {
                    window.HeroicArenas.updateZoneVisual(true, this.state.zoneRadius, false);
                    window.HeroicArenas.updateCaptureVisual(true, 0, null);
                }
            } else if (phaseName === 'FINAL_COLLAPSE') {
                this.state.zoneActive = true;
                this.state.captureActive = true;
                if (window.HeroicArenas) {
                    window.HeroicArenas.updateZoneVisual(true, this.state.zoneRadius, true);
                }
            }

            this._refreshPlayerStatsAndDeckView();
            this._emit();
        }

        // ==================== PREVIEW WEAPON & MAVERICK WILDCARD ====================
        selectWeapon(weaponKey) {
            if (!this.active || this.state.phase !== 'PREVIEW' || !this.state.playerMatch) return false;
            const pm = this.state.playerMatch;
            if (!pm.weapons.includes(weaponKey)) return false;
            if (!pm.maverickActive && pm.lockedWeapon && weaponKey === pm.lockedWeapon) return false;
            pm.selectedWeapon = weaponKey;
            const stats = this._refreshPlayerStatsAndDeckView();
            const bridge = this._getBridge();
            if (bridge && typeof bridge.equipHeroicWeapon === 'function') {
                bridge.equipHeroicWeapon(weaponKey, stats?.magSizeMult || 1.0);
            }
            if (window.HeroicSkills && window.WEAPONS?.[weaponKey]) {
                const player = this._getCompetitor('player');
                const opp = pm.opponentId ? this._getCompetitor(pm.opponentId) : null;
                window.HeroicSkills.initForRound(player, opp, window.WEAPONS[weaponKey], stats, this.cachedOppStats);
            }
            this._emit();
            return true;
        }

        activateMaverickWildcard() {
            if (!this.active || this.state.phase !== 'PREVIEW' || !this.state.playerMatch) return false;
            const player = this._getCompetitor('player');
            const pm = this.state.playerMatch;
            if (!player || !player.deck || (player.deck.maverickCharges || 0) <= 0 || pm.maverickActive) return false;

            player.deck.maverickCharges -= 1;
            pm.maverickActive = true;
            pm.maverickAvailable = false;
            pm.categoryLabel = 'MAVERICK // ALL WEAPONS UNLOCKED';
            pm.weapons = this._getAllAvailableWeapons();
            const updatedStats = this._refreshPlayerStatsAndDeckView();
            const bridge = this._getBridge();
            if (bridge && updatedStats && typeof bridge.setPlayerHealth === 'function') {
                const curHp = typeof bridge.getPlayerHealth === 'function' ? bridge.getPlayerHealth() : 100;
                if (curHp > updatedStats.maxHp) bridge.setPlayerHealth(updatedStats.maxHp);
            }
            this._emit();
            return true;
        }

        readyFromPreview() {
            if (!this.active || this.state.phase !== 'PREVIEW') return;
            this._enterPhase('COMBAT', window.HeroicData.HEROIC_CONFIG.PHASE_DURATIONS.COMBAT);
        }

        // ==================== ACTIVE SKILLS (Q / E) ====================
        triggerActiveSlot(key) {
            if (!this.active || !window.HeroicSkills) return false;
            if (this.state.phase !== 'COMBAT' && this.state.phase !== 'OVERTIME' && this.state.phase !== 'FINAL_COLLAPSE') {
                return false;
            }
            const slotIdx = (key === 'E' || key === 1) ? 1 : 0;
            const stats = this._refreshPlayerStatsAndDeckView();
            const res = window.HeroicSkills.triggerSlot(slotIdx, this, this._getBridge(), stats);
            if (res.ok) {
                this.state.skillBanner = res.banner || 'ACTIVE SKILL TRIGGERED';
                this.skillBannerTimer = 2.2;
            } else if (res.reason && res.reason !== 'EMPTY') {
                const msgMap = {
                    LOCKED_5S: 'ACTIVE SKILLS LOCKED (FIRST 5S)',
                    SUPPRESSED: 'SKILL SUPPRESSED BY OPPONENT',
                    ON_COOLDOWN: 'SKILL ON COOLDOWN',
                    NO_CHARGES: 'NO CHARGES REMAINING',
                    GRAVITY_LOCKED: 'MOBILITY LOCKED BY GRAVITY ROUNDS',
                    NO_ADS: 'EXIT ADS TO USE GRAPPLE HOOK',
                    NO_TARGET_15M: 'NO GRAPPLE SURFACE WITHIN 15M',
                    AIM_AT_ENEMY: 'AIM AT OPPONENT TO SPATIAL SWAP',
                    NO_HISTORY: 'REWIND SNAPSHOT NOT READY'
                };
                this.state.skillBanner = msgMap[res.reason] || res.reason;
                this.skillBannerTimer = 1.6;
            }
            this._refreshPlayerStatsAndDeckView();
            this._emit();
            return res.ok;
        }

        applySkillDamageToBot(dmg, label, opts = {}) {
            if (!this.active || !this.opponentBot || this.opponentBot.health <= 0 || dmg <= 0) return;
            this.onBotDamaged(this.opponentBot, dmg, false, this.opponentBot.mesh?.position?.clone?.(), 'torso', label || 'SKILL', { isSkill: true, ignoreArmor: Boolean(opts.ignoreArmor) });
        }

        isMovementLocked() {
            if (!this.active) return false;
            return this.state.phase === 'PREVIEW'
                || this.state.phase === 'ROUND_END'
                || this.state.phase === 'DRAFT'
                || this.state.phase === 'SPECTATOR'
                || this.state.phase === 'GAME_OVER';
        }

        isCursorFree() {
            if (!this.active) return false;
            const bracketOpen = Boolean(window.HeroicOverlay && window.HeroicOverlay.bracketOpen);
            return this.isMovementLocked() || bracketOpen || Boolean(this.pendingTradeCheck);
        }

        _ensureCursorUnlocked() {
            const bridge = this._getBridge();
            try { bridge?.controls?.unlock?.(); } catch (e) {}
            try {
                const doc = document;
                if (doc.pointerLockElement || doc.mozPointerLockElement || doc.webkitPointerLockElement) {
                    const exit = doc.exitPointerLock || doc.mozExitPointerLock || doc.webkitExitPointerLock;
                    if (exit) exit.call(doc);
                }
            } catch (e) {}
            if (bridge && bridge.controls) bridge.controls.isLocked = false;
        }

        isActiveSkillLocked() {
            return Boolean(
                this.active && (
                    (this.state.phase !== 'COMBAT' && this.state.phase !== 'OVERTIME' && this.state.phase !== 'FINAL_COLLAPSE')
                    || this.state.activeSkillsLocked
                )
            );
        }

        // ==================== MAIN TICK ====================
        update(dt) {
            if (!this.active) return;
            // Enforce free cursor continuously during Draft, Preview, Round End, Spectator, Game Over & Bracket modal
            if (this.isCursorFree()) {
                const lockedEl = document.pointerLockElement || document.mozPointerLockElement || document.webkitPointerLockElement;
                if (lockedEl || this._getBridge()?.controls?.isLocked) {
                    this._ensureCursorUnlocked();
                }
            }
            const step = Math.min(dt, 0.05);
            const cfg = window.HeroicData.HEROIC_CONFIG;

            if (window.HeroicArenas) window.HeroicArenas.tickVisuals(step);

            if (this.skillBannerTimer > 0) {
                this.skillBannerTimer = Math.max(0, this.skillBannerTimer - step);
                if (this.skillBannerTimer <= 0) this.state.skillBanner = '';
            }

            // Same-frame simultaneous-death tiebreaker
            if (this.pendingTradeCheck) {
                this.pendingTradeCheck.frames -= 1;
                if (this.pendingTradeCheck.frames <= 0) {
                    const info = this.pendingTradeCheck;
                    this.pendingTradeCheck = null;
                    if (info.bothDead) {
                        const playerWon = this.playerRoundDamage >= this.opponentRoundDamage;
                        this._resolvePlayerRound(playerWon, 'DAMAGE TIEBREAKER');
                    } else if (info.playerDead) {
                        this._resolvePlayerRound(false, info.reason || 'ELIMINATED');
                    } else if (info.opponentDead) {
                        this._resolvePlayerRound(true, info.reason || 'ELIMINATION');
                    }
                    return;
                }
            }

            if (this.state.phase === 'GAME_OVER' || this.state.phase === 'IDLE') return;

            this.state.phaseTimer = Math.max(0, this.state.phaseTimer - step);

            if (this.state.phase === 'DRAFT') {
                if (this.state.phaseTimer <= 0 && this.state.draft) {
                    // GDD: auto-pick a random displayed card on timer expiration
                    const choices = this.state.draft.choices || [];
                    if (choices.length > 0) {
                        const pick = choices[Math.floor(Math.random() * choices.length)];
                        this.pickDraftCard(pick.id, 0);
                    } else {
                        this._openNextQueuedDraft();
                    }
                    return;
                }
            } else if (this.state.phase === 'SPECTATOR') {
                if (this.state.phaseTimer <= 0) {
                    this.advanceSpectatorRound();
                    return;
                }
            } else if (this.state.phase === 'PREVIEW') {
                const arena = window.HeroicArenas?.activeArena;
                const bridge = this._getBridge();
                if (arena && bridge?.controls) {
                    const pos = bridge.controls.getObject().position;
                    pos.set(arena.spawnA.x, arena.spawnA.y, arena.spawnA.z);
                }
                if (this.state.phaseTimer <= 0) {
                    this._enterPhase('COMBAT', cfg.PHASE_DURATIONS.COMBAT);
                    return;
                }
            } else if (this.state.phase === 'COMBAT' || this.state.phase === 'OVERTIME' || this.state.phase === 'FINAL_COLLAPSE') {
                const stats = this._refreshPlayerStatsAndDeckView();
                if (window.HeroicSkills) {
                    window.HeroicSkills.update(step, this, this._getBridge(), stats, this.cachedOppStats);
                }

                if (this.state.phase === 'COMBAT') {
                    if (this.state.playerMatch?.isBye) {
                        if (this.state.phaseTimer <= 0) {
                            this._resolvePlayerRound(true, 'BYE ROUND');
                            return;
                        }
                        this._emit();
                        return;
                    }

                    this.combatElapsed += step;
                    const shouldLockActives = this.combatElapsed < cfg.ACTIVE_LOCK_SECONDS;
                    if (this.state.activeSkillsLocked !== shouldLockActives) {
                        this.state.activeSkillsLocked = shouldLockActives;
                    }

                    if (this.combatElapsed >= cfg.RADAR_PING_START_SEC) {
                        const sinceStart = this.combatElapsed - cfg.RADAR_PING_START_SEC;
                        const cyclePos = sinceStart % cfg.RADAR_PING_INTERVAL_SEC;
                        this.state.radarNextPingIn = Math.max(0, cfg.RADAR_PING_INTERVAL_SEC - cyclePos);
                        const cycleIdx = Math.floor(sinceStart / cfg.RADAR_PING_INTERVAL_SEC) + 1;
                        if (cycleIdx > this.radarPingAccum) {
                            this.radarPingAccum = cycleIdx;
                            this._triggerRadarPing();
                        }
                    } else {
                        this.state.radarNextPingIn = Math.max(0, cfg.RADAR_PING_START_SEC - this.combatElapsed);
                    }
                    this.state.radarPingActive = Boolean(window.HeroicArenas && window.HeroicArenas.radarPingTimer > 0);

                    if (this.state.phaseTimer <= 0) {
                        this.state.telemetry.overtimeRounds += 1;
                        this._enterPhase('OVERTIME', cfg.PHASE_DURATIONS.OVERTIME);
                        return;
                    }
                } else if (this.state.phase === 'OVERTIME') {
                    this.combatElapsed += step;
                    const frac = 1 - (this.state.phaseTimer / Math.max(1, cfg.PHASE_DURATIONS.OVERTIME));
                    const collapseStartR = 4.2 * (cfg.WORLD_UNITS_PER_METER || 3);
                    this.state.zoneRadius = this.state.zoneMaxRadius + (collapseStartR - this.state.zoneMaxRadius) * frac;
                    if (window.HeroicArenas) {
                        window.HeroicArenas.updateZoneVisual(true, this.state.zoneRadius, false);
                    }
                    this._tickZoneAndCapture(step, cfg.ZONE_OVERTIME_DPS);
                    if (this.state.phase !== 'OVERTIME') return;
                    if (this.state.phaseTimer <= 0) {
                        this._enterPhase('FINAL_COLLAPSE', cfg.PHASE_DURATIONS.FINAL_COLLAPSE);
                        return;
                    }
                } else if (this.state.phase === 'FINAL_COLLAPSE') {
                    this.combatElapsed += step;
                    const frac = 1 - (this.state.phaseTimer / Math.max(1, cfg.PHASE_DURATIONS.FINAL_COLLAPSE));
                    const collapseStartR = 4.2 * (cfg.WORLD_UNITS_PER_METER || 3);
                    this.state.zoneRadius = Math.max(0, collapseStartR * (1 - frac));
                    if (window.HeroicArenas) {
                        window.HeroicArenas.updateZoneVisual(true, this.state.zoneRadius, true);
                    }
                    this._tickZoneAndCapture(step, cfg.ZONE_COLLAPSE_DPS);
                    if (this.state.phase !== 'FINAL_COLLAPSE') return;
                    if (this.state.phaseTimer <= 0) {
                        this._applyZoneDamage(120, 120);
                        return;
                    }
                }
            } else if (this.state.phase === 'ROUND_END') {
                if (this.state.phaseTimer <= 0) {
                    this._afterRoundEnd();
                    return;
                }
            }

            this._emit();
        }

        _afterRoundEnd() {
            const alive = this._getAliveCompetitors();
            const player = this._getCompetitor('player');
            if (alive.length <= 1) {
                this._finishTournament();
                return;
            }
            if (!player || !player.alive) {
                this._enterSpectatorOrFinish();
                return;
            }

            // Build Draft Queue: standard post-round draft (+ Comeback 4th card on loss) + Last Life Bonus Draft if armed!
            const queue = [{
                draftIndex: this.state.round,
                isComeback: Boolean(player.lastRoundLost),
                passiveOnly: false,
                bonusReason: player.lastRoundLost ? 'COMEBACK DRAFT // 4 CHOICES + 1 REROLL' : null
            }];
            if (player.pendingLastLifeBonus) {
                player.pendingLastLifeBonus = false;
                this.state.lastLifeBonusArmed = false;
                queue.push({
                    draftIndex: this.state.round,
                    isComeback: false,
                    passiveOnly: false,
                    bonusReason: 'LAST LIFE BONUS // EXTRA CARD DRAFT'
                });
            }
            this._beginDraftQueue(queue);
        }

        _triggerRadarPing() {
            if (!this.opponentBot || !this.opponentBot.mesh || !window.HeroicArenas) return;
            // Ghost card blocks radar ping scan
            if (this.cachedOppStats?.flags?.ghost) return;
            window.HeroicArenas.triggerRadarPing(this.opponentBot.mesh.position, window.HeroicData.HEROIC_CONFIG.RADAR_PING_DURATION_SEC);
            this.state.radarPingActive = true;
        }

        _tickZoneAndCapture(dt, dps) {
            const arena = window.HeroicArenas?.activeArena;
            const bridge = this._getBridge();
            if (!arena || !bridge?.controls) return;

            const pPos = bridge.controls.getObject().position;
            const pDist = Math.hypot(pPos.x - arena.center.x, pPos.z - arena.center.z);
            const bPos = this.opponentBot?.mesh?.position;
            const bDist = bPos ? Math.hypot(bPos.x - arena.center.x, bPos.z - arena.center.z) : 999;

            this.zoneTickAccum += dt;
            if (this.zoneTickAccum >= 0.5) {
                const ticks = Math.floor(this.zoneTickAccum / 0.5);
                this.zoneTickAccum -= ticks * 0.5;
                const dmg = Math.round(dps * 0.5 * ticks);
                const pOut = pDist > this.state.zoneRadius;
                const bOut = bPos && this.opponentBot.health > 0 && bDist > this.state.zoneRadius;
                if (pOut || bOut) {
                    this._applyZoneDamage(pOut ? dmg : 0, bOut ? dmg : 0);
                    if (this.state.phase === 'ROUND_END' || this.pendingTradeCheck) return;
                }
            }

            const capR = window.HeroicData.HEROIC_CONFIG.CAPTURE_RADIUS;
            const holdSec = window.HeroicData.HEROIC_CONFIG.CAPTURE_HOLD_SECONDS;
            const pIn = pDist <= capR;
            const bIn = bPos && this.opponentBot.health > 0 && bDist <= capR;

            if (pIn && !bIn) {
                if (this.captureOwner !== 'player') {
                    this.captureOwner = 'player';
                    this.captureProgress = 0;
                }
                this.captureProgress = Math.min(1, this.captureProgress + dt / holdSec);
                if (this.captureProgress >= 1) {
                    this._resolvePlayerRound(true, 'OBJECTIVE CAPTURED');
                    return;
                }
            } else if (bIn && !pIn) {
                if (this.captureOwner !== 'opponent') {
                    this.captureOwner = 'opponent';
                    this.captureProgress = 0;
                }
                this.captureProgress = Math.min(1, this.captureProgress + dt / holdSec);
                if (this.captureProgress >= 1) {
                    this._resolvePlayerRound(false, 'OBJECTIVE LOST');
                    return;
                }
            } else if (!pIn && !bIn) {
                this.captureProgress = Math.max(0, this.captureProgress - dt * 0.4);
                if (this.captureProgress <= 0) this.captureOwner = null;
            }

            this.state.captureProgress = this.captureProgress;
            this.state.captureOwner = this.captureOwner;
            if (window.HeroicArenas) {
                window.HeroicArenas.updateCaptureVisual(true, this.captureProgress, this.captureOwner);
            }
        }

        _applyZoneDamage(playerDmg, botDmg) {
            const bridge = this._getBridge();
            if (botDmg > 0 && this.opponentBot && this.opponentBot.health > 0) {
                this.opponentBot.health = Math.max(0, this.opponentBot.health - botDmg);
                const r = this.opponentBot.health / Math.max(1, this.opponentBot.maxHealth);
                if (this.opponentBot.hpFill) {
                    this.opponentBot.hpFill.scale.x = Math.max(0.001, r);
                    this.opponentBot.hpFill.position.x = -0.32 * (1 - r);
                }
                if (this.opponentBot.health <= 0) {
                    this._queueDeath('opponent', 'FINAL COLLAPSE');
                }
            }
            if (playerDmg > 0 && bridge && typeof bridge.damagePlayer === 'function') {
                bridge.damagePlayer(playerDmg, { type: 'zone', ignoreArmor: true, name: 'ENERGY ZONE', weapon: 'ZONE' });
            }
        }

        _queueDeath(who, reason) {
            if (this.state.phase === 'ROUND_END' || this.state.phase === 'GAME_OVER' || this.state.phase === 'SPECTATOR') return;
            if (!this.pendingTradeCheck) {
                this.pendingTradeCheck = { frames: 2, playerDead: false, opponentDead: false, bothDead: false, reason };
            }
            if (who === 'player') this.pendingTradeCheck.playerDead = true;
            if (who === 'opponent') this.pendingTradeCheck.opponentDead = true;
            this.pendingTradeCheck.bothDead = this.pendingTradeCheck.playerDead && this.pendingTradeCheck.opponentDead;
        }

        onPlayerIncomingDamage(rawAmount, sourceInfo) {
            if (!this.active || !window.HeroicSkills) return { finalAmount: rawAmount, prevented: false };
            const stats = this.getPlayerStats();
            const res = window.HeroicSkills.onPlayerIncomingDamage(rawAmount, sourceInfo, this._getBridge(), stats);
            if (res.secondWindTriggered) {
                this.state.skillBanner = 'SECOND WIND · 1 HP GRACE (1.5S INVULN)';
                this.skillBannerTimer = 2.0;
                this._emit();
            }
            return res;
        }

        onPlayerDied() {
            if (!this.active) return;
            if (this.combatElapsed <= 5) {
                this.state.telemetry.first5sDeaths += 1;
            }
            this._queueDeath('player', 'ELIMINATED');
        }

        onBotDamaged(bot, amount, isHeadshot, hitPoint, struckPartName, killLabel, opts = {}) {
            if (!this.active || bot !== this.opponentBot) return;
            if (this.state.phase !== 'COMBAT' && this.state.phase !== 'OVERTIME' && this.state.phase !== 'FINAL_COLLAPSE') return;
            if (bot.health <= 0) return;

            const bridge = this._getBridge();
            const stats = this.getPlayerStats();
            const oppStats = this.cachedOppStats;
            const skills = window.HeroicSkills;

            if (!opts.isSkill && skills && skills.isBotInvulnerable()) {
                return;
            }
            if (skills && skills.oppState) {
                skills.oppState.lastDamageTakenTime = skills.now;
                if (!opts.isSkill) {
                    skills.oppState.stealthCloakUntil = 0;
                    skills.oppState.stimUntil = 0;
                    skills.oppState.stimRemainingHeal = 0;
                }
            }

            let effAmount = amount;
            if (!opts.isSkill && stats) {
                effAmount *= (stats.damageMult || 1.0);
                if (isHeadshot && stats.headshotDmgMult) effAmount *= stats.headshotDmgMult;
                if (!isHeadshot && struckPartName && /leg|arm|limb/i.test(struckPartName) && stats.limbDmgMult) {
                    effAmount *= stats.limbDmgMult;
                }
                if (opts.isWallbang) effAmount *= 0.70;
                if (opts.usedDevastating) {
                    const bonus = Math.min(15, effAmount * 0.35);
                    effAmount += bonus;
                    // GDD: never 1-shots a full HP opponent
                    if (bot.health >= (bot.maxHealth || 100) && effAmount >= bot.health) {
                        effAmount = bot.health - 1;
                    }
                }
            }
            // Opponent damageTakenMult (e.g. Double-Edged Blade)
            if (oppStats?.damageTakenMult) effAmount *= oppStats.damageTakenMult;

            // Opponent Energy Shield absorbs incoming projectile damage
            if (!opts.ignoreArmor && !opts.isSkill && skills?.oppState && skills.now < skills.oppState.energyShieldUntil && skills.oppState.energyShieldHp > 0) {
                const absShield = Math.min(skills.oppState.energyShieldHp, effAmount);
                skills.oppState.energyShieldHp -= absShield;
                effAmount -= absShield;
                if (skills.oppState.energyShieldHp <= 0 && skills.oppShieldMesh) {
                    skills.oppShieldMesh.visible = false;
                }
                if (effAmount <= 0) {
                    if (bridge && typeof bridge.showHitmarker === 'function') bridge.showHitmarker(false, false);
                    return;
                }
            }

            // Opponent Armor absorption unless Venom / ignoreArmor
            let finalHpDmg = Math.max(1, Math.round(effAmount));
            if (!opts.ignoreArmor && bot.heroicArmor > 0) {
                const abs = Math.min(bot.heroicArmor, finalHpDmg);
                bot.heroicArmor -= abs;
                finalHpDmg -= abs;
            }

            // Opponent Second Wind: first lethal hit leaves bot at 1 HP + 1.5s invuln + +35% speed burst
            if (oppStats?.flags?.secondWind && skills?.oppState && !skills.oppState.secondWindUsed && !opts.ignoreArmor && finalHpDmg >= bot.health) {
                skills.oppState.secondWindUsed = true;
                skills.oppState.secondWindInvulnUntil = skills.now + 1.5;
                skills.oppState.secondWindSpeedUntil = skills.now + 2.0;
                bot.heroicArmor = 0;
                bot.health = 1;
                bot.heroicLastHitAt = performance.now();
                this.state.skillBanner = `${bot.name}: SECOND WIND · 1 HP INVULN!`;
                this.skillBannerTimer = 2.0;
                const rSw = 1 / Math.max(1, bot.maxHealth);
                if (bot.hpFill) {
                    bot.hpFill.scale.x = Math.max(0.001, rSw);
                    bot.hpFill.position.x = -0.32 * (1 - rSw);
                    bot.hpFill.material.color.setHex(0xef4444);
                }
                if (bridge && typeof bridge.showHitmarker === 'function') bridge.showHitmarker(isHeadshot, false);
                return;
            }

            const dealt = Math.min(bot.health, finalHpDmg);
            bot.health = Math.max(0, bot.health - dealt);
            bot.heroicLastHitAt = performance.now();
            const totalRecorded = Math.max(1, Math.round(effAmount));
            this.playerRoundDamage += totalRecorded;
            const playerComp = this._getCompetitor('player');
            if (playerComp) playerComp.totalDamage += totalRecorded;

            // Bullet hit hooks: Elemental Rounds, Vampirism, Tagging Rounds
            if (!opts.isSkill && skills && dealt > 0) {
                skills.onPlayerBulletHitBot(totalRecorded, this, bridge, stats, oppStats);
            }

            const hpRatio = bot.health / Math.max(1, bot.maxHealth);
            if (bot.hpFill) {
                bot.hpFill.scale.x = Math.max(0.001, hpRatio);
                bot.hpFill.position.x = -0.32 * (1 - hpRatio);
                bot.hpFill.material.color.setHex(hpRatio > 0.4 ? 0x10b981 : 0xef4444);
            }
            const killed = bot.health <= 0;
            if (bridge && typeof bridge.showHitmarker === 'function') bridge.showHitmarker(isHeadshot, killed);
            if (hitPoint && bridge && typeof bridge.showDamagePopup === 'function') bridge.showDamagePopup(totalRecorded, hitPoint, isHeadshot);
            if (killed) {
                if (typeof bot.triggerRagdoll === 'function') {
                    bot.triggerRagdoll(struckPartName || 'torso', isHeadshot, new THREE.Vector3(0, 2, -18));
                }
                if (bridge && typeof bridge.addKillFeedEntry === 'function') {
                    bridge.addKillFeedEntry(this._getPlayerDisplayName(), killLabel || this.state.playerMatch?.selectedWeapon?.toUpperCase() || 'RIFLE', bot.name, { isHeadshot, isEnemyKill: false });
                }
                this._queueDeath('opponent', 'ELIMINATION');
            }
        }

        updateBot(bot, dt, playerPos) {
            if (!this.active || bot !== this.opponentBot || bot.heroicFrozen) return;
            if (bot.health <= 0 || bot.state === 'RAGDOLL') return;
            const arena = window.HeroicArenas?.activeArena;
            const bridge = this._getBridge();
            if (!arena || !playerPos) return;

            const step = Math.min(dt, 0.05);
            const skills = window.HeroicSkills;
            const playerComp = this._getCompetitor('player');
            const oppComp = this.state.playerMatch?.opponentId ? this._getCompetitor(this.state.playerMatch.opponentId) : null;
            const pStats = this.getPlayerStats();
            if (oppComp && skills && typeof skills.getOppRuntimeContext === 'function') {
                this.cachedOppStats = window.HeroicStats.computeStats(oppComp.deck, skills.getOppRuntimeContext(bot, oppComp, playerComp));
            }
            const oppStats = this.cachedOppStats;

            if (bot.hpGroup) {
                let showHp = (performance.now() - (bot.heroicLastHitAt || 0)) < 2500 || (skills && skills.isBotRevealed() && !oppStats?.flags?.ghost);
                if (!showHp && pStats?.flags?.hawkEye && bridge?.camera) {
                    const fwd = new THREE.Vector3();
                    bridge.camera.getWorldDirection(fwd);
                    const toBot = bot.mesh.position.clone().add(new THREE.Vector3(0, 1.2, 0)).sub(playerPos).normalize();
                    if (fwd.dot(toBot) >= 0.96) showHp = true;
                }
                bot.hpGroup.visible = Boolean(showHp);
                if (bot.hpGroup.visible) {
                    bot.hpGroup.lookAt(playerPos.x, bot.mesh.position.y + 1.98, playerPos.z);
                }
            }

            const pos = bot.mesh.position;
            const toPlayer = new THREE.Vector3(playerPos.x - pos.x, 0, playerPos.z - pos.z);
            const dist = toPlayer.length();

            const blinded = skills ? skills.isBotBlinded() : false;
            const playerCloaked = skills ? (skills.isPlayerCloaked() && dist > 4.5) : false;
            const slowFactor = skills ? skills.getBotSlowFactor() : 1.0;

            // Classify opponent weapon archetype
            const wKey = bot.heroicWeaponKey || 'm4a1';
            const wSpec = (typeof window !== 'undefined' && window.WEAPONS) ? (window.WEAPONS[wKey] || {}) : {};
            const isSniper = ['dsr1', 'AWP', 'barrett', 'mosin', 'm200', 'trg42', 'mk14', 'vss'].includes(wKey);
            const isHeavyBolt = ['dsr1', 'AWP', 'barrett', 'mosin', 'm200', 'trg42'].includes(wKey);
            const isShotgun = ['spas12', 'benellim4', 'aa12'].includes(wKey);
            const isSmg = ['vector', 'mp5sd', 'mp5', 'p90', 'ump45', 'mp5k', 'thompson'].includes(wKey);
            const isLmg = ['m249', 'pkm', 'rpd', 'm60', 'dp28'].includes(wKey);
            const isSidearm = ['deagle', 'g17', 'm1911', 'fiveseven', 'm9', 'revolver'].includes(wKey);
            const archetype = isSniper ? 'SNIPER' : (isShotgun ? 'SHOTGUN' : (isSmg ? 'SMG' : (isLmg ? 'LMG' : (isSidearm ? 'SIDEARM' : 'AR'))));

            const now = performance.now();
            const isReloadingBot = bot.heroicReloadUntil > now;
            if (!isReloadingBot && bot.heroicReloadUntil > 0 && (bot.heroicClip || 0) <= 0) {
                bot.heroicReloadUntil = 0;
                bot.heroicClip = bot.heroicMaxClip || wSpec.maxClip || 30;
                if (oppStats?.flags?.devastatingShot && skills?.oppState) {
                    skills.oppState.devastatingShotReady = true;
                }
            }

            const heardLoudShot = Boolean(skills && skills.now < skills.playerLoudShotUntil && skills.playerLastShotPos && !playerCloaked);
            const ringSafeR = Math.max(2, (this.state.zoneRadius || 10) * 0.72);
            const botCenterDist = this.state.zoneActive ? Math.hypot(pos.x - arena.center.x, pos.z - arena.center.z) : 0;
            const needRingContest = Boolean(this.state.zoneActive && botCenterDist > ringSafeR);
            this.botDecisionTimer -= step;
            if (needRingContest || this.botDecisionTimer <= 0 || !this.botTargetPos) {
                this.botDecisionTimer = archetype === 'SHOTGUN' ? (0.48 + Math.random() * 0.45) : (0.65 + Math.random() * 0.65);
                if (this.state.zoneActive) {
                    const contestR = Math.max(1.2, (this.state.zoneRadius || 10) * 0.40);
                    const ang = Math.random() * Math.PI * 2;
                    const rr = Math.sqrt(Math.random()) * contestR;
                    this.botTargetPos = arena.center.clone().add(new THREE.Vector3(Math.cos(ang) * rr, 0, Math.sin(ang) * rr));
                } else if (blinded || playerCloaked) {
                    this.botTargetPos = pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 20, 0, (Math.random() - 0.5) * 20));
                } else if (heardLoudShot && dist > 22) {
                    this.botTargetPos = skills.playerLastShotPos.clone().setY(arena.center.y);
                } else if (archetype === 'SHOTGUN') {
                    // Close distance rapidly while weaving diagonally
                    const approachDir = toPlayer.lengthSq() > 0.1 ? toPlayer.clone().normalize() : new THREE.Vector3(0, 0, 1);
                    const perp = new THREE.Vector3(-approachDir.z, 0, approachDir.x);
                    const side = (Math.random() < 0.5 ? 1 : -1) * (dist > 14 ? 4.5 : 8.5);
                    this.botTargetPos = pos.clone().addScaledVector(approachDir, Math.min(18, Math.max(4, dist - 7))).addScaledVector(perp, side);
                } else if (archetype === 'SNIPER') {
                    // Hold long angles / kite back if rushed
                    const awayDir = toPlayer.lengthSq() > 0.1 ? toPlayer.clone().normalize().negate() : new THREE.Vector3(0, 0, -1);
                    const perp = new THREE.Vector3(-awayDir.z, 0, awayDir.x);
                    const side = (Math.random() < 0.5 ? 1 : -1) * (7 + Math.random() * 7);
                    if (dist < 16) {
                        this.botTargetPos = pos.clone().addScaledVector(awayDir, 12).addScaledVector(perp, side);
                    } else {
                        this.botTargetPos = pos.clone().addScaledVector(perp, side);
                    }
                } else {
                    const idealMax = archetype === 'SMG' || archetype === 'SIDEARM' ? 24 : 32;
                    const idealMin = archetype === 'SMG' || archetype === 'SIDEARM' ? 9 : 14;
                    const perp = new THREE.Vector3(-toPlayer.z, 0, toPlayer.x).normalize();
                    const side = Math.random() < 0.5 ? 1 : -1;
                    if (dist > idealMax) {
                        this.botTargetPos = playerPos.clone().setY(arena.center.y).addScaledVector(perp, side * 5);
                    } else if (dist < idealMin) {
                        const away = toPlayer.clone().normalize().negate();
                        this.botTargetPos = pos.clone().addScaledVector(away, 8).addScaledVector(perp, side * 7);
                    } else {
                        this.botTargetPos = pos.clone().addScaledVector(perp, side * (8 + Math.random() * 10));
                    }
                }
            }

            const moveDir = new THREE.Vector3(this.botTargetPos.x - pos.x, 0, this.botTargetPos.z - pos.z);
            let movedSpeed = 0;
            if (moveDir.lengthSq() > 0.6) {
                moveDir.normalize();
                const speed = 7.8 * slowFactor * (oppStats?.moveSpeedMult || 1.0);
                const b = arena.bounds || {
                    minX: arena.center.x - 30,
                    maxX: arena.center.x + 30,
                    minZ: arena.center.z - 30,
                    maxZ: arena.center.z + 30
                };
                const moveFn = (bridge && typeof bridge.moveBotWithCollision === 'function')
                    ? bridge.moveBotWithCollision
                    : (typeof window.moveBotWithCollision === 'function' ? window.moveBotWithCollision : null);
                if (moveFn) {
                    const res = moveFn(bot, moveDir.x * speed * step, moveDir.z * speed * step, {
                        dt: step,
                        bounds: b,
                        boundMargin: 1.1,
                        minFloorY: typeof arena.floorY === 'number' ? arena.floorY : (arena.center.y - 1.2)
                    });
                    movedSpeed = res.moved ? speed : 0;
                    if (res.blocked && !res.moved) {
                        if (Array.isArray(arena.waypoints) && arena.waypoints.length > 0) {
                            this.botTargetPos = arena.waypoints[Math.floor(Math.random() * arena.waypoints.length)].clone();
                        } else {
                            this.botTargetPos = arena.center.clone();
                        }
                        this.botDecisionTimer = 0.45 + Math.random() * 0.45;
                    }
                } else {
                    const probeOrigin = new THREE.Vector3(pos.x, pos.y + 1.0, pos.z);
                    const blocked = window.HeroicArenas?.isHorizontalBlocked?.(probeOrigin, moveDir, 1.35);
                    if (blocked) {
                        if (Array.isArray(arena.waypoints) && arena.waypoints.length > 0) {
                            this.botTargetPos = arena.waypoints[Math.floor(Math.random() * arena.waypoints.length)].clone();
                        } else {
                            this.botTargetPos = arena.center.clone();
                        }
                        this.botDecisionTimer = 0.5 + Math.random() * 0.5;
                    } else {
                        pos.x = Math.max(b.minX + 1.2, Math.min(b.maxX - 1.2, pos.x + moveDir.x * speed * step));
                        pos.z = Math.max(b.minZ + 1.2, Math.min(b.maxZ - 1.2, pos.z + moveDir.z * speed * step));
                        movedSpeed = speed;
                        const sampledY = window.HeroicArenas?.sampleFloorY?.(pos.x, pos.y + 1.4, pos.z, pos.y);
                        if (typeof sampledY === 'number' && Math.abs(sampledY - pos.y) <= 2.2) {
                            pos.y = sampledY;
                        }
                    }
                }
            }
            if (window.HeroicArenas && typeof window.HeroicArenas.clampPointToPlayable === 'function') {
                window.HeroicArenas.clampPointToPlayable(pos, 0.6, arena);
            }

            if (dist > 0.1 && !blinded && !playerCloaked) {
                bot.mesh.rotation.y = Math.atan2(toPlayer.x, toPlayer.z);
            }

            // Strict dual-point LOS check (eye AND rifle muzzle must be clear)
            const eyeOrigin = (typeof bot.getEyeWorldPos === 'function')
                ? bot.getEyeWorldPos(new THREE.Vector3())
                : new THREE.Vector3(pos.x, pos.y + 1.5, pos.z);
            const muzzleOrigin = (typeof bot.getMuzzleWorldPos === 'function')
                ? bot.getMuzzleWorldPos(new THREE.Vector3())
                : new THREE.Vector3(pos.x, pos.y + 1.35, pos.z);
            const smokeBlocked = skills ? skills.isLineBlockedBySmoke(eyeOrigin, playerPos) : false;
            let hasLOS = false;
            if (!blinded && !playerCloaked && !smokeBlocked && dist < 138) {
                if (bridge && typeof bridge.checkBotLineOfSight === 'function') {
                    const eyeRes = bridge.checkBotLineOfSight(eyeOrigin, playerPos);
                    if (eyeRes && eyeRes.clear) {
                        const muzRes = bridge.checkBotLineOfSight(muzzleOrigin, playerPos);
                        hasLOS = Boolean(muzRes && muzRes.clear);
                    }
                } else {
                    hasLOS = dist < 72;
                }
            }

            // Opponent AI Active Skill triggers (after 5s lock, checked ~0.45s)
            this.botSkillCheckAccum -= step;
            if (this.botSkillCheckAccum <= 0 && skills && typeof skills.tryBotUseActiveSkill === 'function' && oppComp && !blinded) {
                this.botSkillCheckAccum = 0.45;
                skills.tryBotUseActiveSkill(bot, playerPos, dist, hasLOS, this, bridge, oppComp, oppStats);
            }

            // Animate articulated legs, rifle aim stance, and recoil recovery
            if (bot.recoilKick > 0) bot.recoilKick = Math.max(0, bot.recoilKick - step * 6.5);
            if (typeof bot._animateRig === 'function') {
                bot._animateRig(step, movedSpeed, hasLOS && !isReloadingBot);
            }

            // Reloading bots cannot fire
            if (isReloadingBot) return;

            // Weapon-faithful fire rate & heavy sniper 0.35s laser telegraph
            const oppRpmMult = oppStats?.rpmMult || 1.0;
            const baseIntervalByArchetype = {
                SMG: 260,
                AR: 340,
                LMG: 300,
                SIDEARM: 380,
                SHOTGUN: 720,
                SNIPER: isHeavyBolt ? 1550 : 620
            }[archetype] || 360;
            const skillBias = Math.round((bot.heroicSkill || 0.6) * (isHeavyBolt ? 240 : 120));
            const fireIntervalMs = Math.max(180, (baseIntervalByArchetype - skillBias) / oppRpmMult);

            if (hasLOS && !isReloadingBot && now - (bot.lastShotTime || 0) >= fireIntervalMs) {
                // Heavy bolt-action snipers telegraph briefly (0.35s) before firing so high-damage shots feel fair
                if (isHeavyBolt && (!bot.heroicTelegraphUntil || now > bot.heroicTelegraphUntil + 450)) {
                    bot.heroicTelegraphUntil = now + 340;
                    if (bridge && typeof bridge.createLaserBeam === 'function') {
                        bridge.createLaserBeam(muzzleOrigin.clone(), playerPos.clone(), 0xff2244);
                    }
                    return;
                }
                if (isHeavyBolt && now < bot.heroicTelegraphUntil) {
                    return;
                }
                bot.heroicTelegraphUntil = 0;

                bot.lastShotTime = now;
                bot.recoilKick = 1.0;

                // Magazine tracking + realistic reload window
                if (typeof bot.heroicClip === 'number' && !oppStats?.flags?.infiniteMag) {
                    bot.heroicClip -= 1;
                    if (bot.heroicClip <= 0) {
                        const reloadBaseMs = isLmg ? 2400 : (isSniper ? 2100 : 1550);
                        bot.heroicReloadUntil = now + reloadBaseMs / Math.max(0.55, oppStats?.reloadSpeedMult || 1.0);
                    }
                }

                // If Holo Decoy is nearby and visible, bot may shoot decoy and get revealed/flashed 1s
                if (skills && skills.decoys.length > 0 && Math.random() < 0.45) {
                    const d = skills.decoys[0];
                    const decoyLos = !bridge?.checkBotLineOfSight || bridge.checkBotLineOfSight(muzzleOrigin, d.mesh.position)?.clear;
                    if (decoyLos) {
                        if (bridge && typeof bridge.createLaserBeam === 'function') {
                            bridge.createLaserBeam(muzzleOrigin.clone(), d.mesh.position.clone(), 0xff5a5a);
                        }
                        skills.tagRevealUntil = Math.max(skills.tagRevealUntil, skills.now + 1.2);
                        skills.botBlindUntil = Math.max(skills.botBlindUntil, skills.now + 1.0);
                        this.state.skillBanner = 'HOLO DECOY TRIGGERED · OPPONENT REVEALED';
                        this.skillBannerTimer = 1.8;
                        return;
                    }
                }

                const hitboxScale = pStats?.hitboxScale || 1.0;
                const playerEvasive = Boolean(bridge?.isSliding || !bridge?.isGrounded);
                const distMeters = dist / (window.HeroicData?.HEROIC_CONFIG?.WORLD_UNITS_PER_METER || 2.4);
                const baseHit = (bot.heroicSkill || 0.6) * (archetype === 'SNIPER' ? 0.62 : 0.66) - distMeters * (archetype === 'SNIPER' ? 0.002 : 0.009);
                const hitChance = Math.max(0.12, Math.min(0.64, baseHit * hitboxScale * (playerEvasive ? 0.80 : 1.0)));

                if (bridge && typeof bridge.createLaserBeam === 'function') {
                    const aimEnd = playerPos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.55, (Math.random() - 0.5) * 0.35, (Math.random() - 0.5) * 0.55));
                    bridge.createLaserBeam(muzzleOrigin.clone(), aimEnd, isHeavyBolt ? 0xf59e0b : 0xff5a5a);
                }

                if (Math.random() < hitChance && bridge && typeof bridge.damagePlayer === 'function') {
                    let rawDmg;
                    if (archetype === 'SHOTGUN') {
                        rawDmg = distMeters <= 12 ? (18 + Math.floor(Math.random() * 14)) : (distMeters <= 22 ? (10 + Math.floor(Math.random() * 8)) : 5);
                    } else if (isHeavyBolt) {
                        rawDmg = 36 + Math.floor(Math.random() * 14);
                    } else if (archetype === 'SNIPER') {
                        rawDmg = 18 + Math.floor(Math.random() * 7);
                    } else if (archetype === 'SMG') {
                        rawDmg = 7 + Math.floor(Math.random() * 4);
                    } else {
                        rawDmg = 10 + Math.floor(Math.random() * 5);
                    }
                    rawDmg = Math.round(rawDmg * (oppStats?.damageMult || 1.0));
                    if (skills?.oppState?.devastatingShotReady) {
                        skills.oppState.devastatingShotReady = false;
                        rawDmg += Math.min(15, Math.round(rawDmg * 0.35));
                    }
                    this.opponentRoundDamage += rawDmg;
                    bridge.damagePlayer(rawDmg, { name: bot.name, weapon: bot.weapon || 'RIFLE', x: pos.x, z: pos.z });
                    if (skills && typeof skills.onBotBulletHitPlayer === 'function') {
                        skills.onBotBulletHitPlayer(rawDmg, this, bridge, pStats, oppStats);
                    }
                }
            }
        }

        _resolvePlayerRound(playerWon, reason) {
            if (this.state.phase === 'ROUND_END' || this.state.phase === 'GAME_OVER' || this.state.phase === 'SPECTATOR') return;

            const cfg = window.HeroicData.HEROIC_CONFIG;
            const lifeLoss = this.state.feverActive ? cfg.FEVER_LIFE_LOSS : 1;
            const player = this._getCompetitor('player');
            const pm = this.state.playerMatch;
            const opp = pm && pm.opponentId ? this._getCompetitor(pm.opponentId) : null;

            this.state.telemetry.roundsPlayed += 1;

            // Record telemetry for this round
            if (window.HeroicTelemetry && !pm?.isBye) {
                window.HeroicTelemetry.recordRoundEnd({
                    reachedOvertime: this.reachedOvertimeThisRound,
                    combatDurationSec: this.combatElapsed,
                    playerWon,
                    playerCardIds: player ? player.cards : [],
                    wasPostBye: Boolean(player?.wasByeLastRound)
                });
            }

            let lastLifeArmed = false;

            if (pm?.isBye) {
                player.wins += 1;
                player.lockedWeaponKey = null;
                player.lastRoundLost = false;
                player.wasByeLastRound = true;
            } else if (playerWon) {
                player.wins += 1;
                player.lockedWeaponKey = pm.selectedWeapon;
                player.lastRoundLost = false;
                player.wasByeLastRound = false;
                if (opp) {
                    opp.losses += 1;
                    opp.lockedWeaponKey = null;
                    opp.lastRoundLost = true;
                    opp.rerolls = Math.min(cfg.MAX_REROLLS || 3, opp.rerolls + 1);
                    this._applyLifeLoss(opp, lifeLoss);
                }
            } else {
                player.losses += 1;
                player.lockedWeaponKey = null;
                player.lastRoundLost = true;
                player.wasByeLastRound = false;
                // Comeback: losing a round grants +1 Reroll (max 3) and 4 choices in next Draft!
                player.rerolls = Math.min(cfg.MAX_REROLLS || 3, player.rerolls + 1);
                if (opp && !player.killedByIds.includes(opp.id)) {
                    player.killedByIds.push(opp.id); // tracks Avenger targets
                }
                lastLifeArmed = this._applyLifeLoss(player, lifeLoss);
                if (opp) {
                    opp.wins += 1;
                    opp.lockedWeaponKey = pm.opponentWeapon;
                    opp.lastRoundLost = false;
                }
            }

            this._simulateBackgroundPairings(lifeLoss);

            this.state.roundOutcome = {
                won: playerWon,
                isBye: Boolean(pm?.isBye),
                reason,
                livesLost: playerWon ? 0 : lifeLoss,
                lastLifeArmed,
                comebackGranted: !playerWon && !pm?.isBye,
                playerDmg: this.playerRoundDamage,
                opponentDmg: this.opponentRoundDamage,
                lockedNextWeapon: player.lockedWeaponKey
            };
            this.state.lastLifeBonusArmed = Boolean(player.pendingLastLifeBonus);

            this._enterPhase('ROUND_END', cfg.PHASE_DURATIONS.ROUND_END);
        }

        _applyLifeLoss(comp, amount) {
            const prevLives = comp.lives;
            comp.lives = Math.max(0, comp.lives - amount);
            let triggeredLastLife = false;
            if (comp.lives === 1 && prevLives > 1 && !comp.lastLifeBonusUsed) {
                comp.lastLifeBonusUsed = true;
                comp.pendingLastLifeBonus = true;
                triggeredLastLife = true;
            }
            if (comp.lives <= 0) {
                comp.alive = false;
                comp.eliminatedRound = this.state.round;
            }
            return triggeredLastLife;
        }

        _computeBotPower(comp, opp) {
            const byId = window.HeroicData?.CARD_BY_ID || {};
            const tierPts = { C: 0.02, R: 0.04, E: 0.07, H: 0.11 };
            let cardSum = 0;
            (comp.cards || []).forEach((cid) => {
                const c = byId[cid];
                if (c) cardSum += tierPts[c.tier] || 0.02;
            });
            const syn = window.HeroicStats.computeSynergies(comp.deck);
            const synPts = (syn.active?.length || 0) * 0.06;
            const avengerPt = (opp && Array.isArray(comp.killedByIds) && comp.killedByIds.includes(opp.id) && window.HeroicStats.hasCard(comp.deck, 'avenger')) ? 0.05 : 0;
            const focusPt = comp.lastRoundLost ? 0.04 : 0;
            return (comp.skill || 0.5) + cardSum + synPts + avengerPt + focusPt;
        }

        _simulateBackgroundPairings(lifeLoss) {
            const maxRerolls = window.HeroicData.HEROIC_CONFIG.MAX_REROLLS || 3;
            this.state.pairings.forEach((pair) => {
                if (pair.aId === 'player' || pair.bId === 'player') return;
                const a = this._getCompetitor(pair.aId);
                const b = this._getCompetitor(pair.bId);
                if (!a || !b || !a.alive || !b.alive) return;
                const aPow = this._computeBotPower(a, b);
                const bPow = this._computeBotPower(b, a);
                const aProb = 0.5 + (aPow - bPow) * 0.58;
                const aWins = Math.random() < Math.max(0.18, Math.min(0.82, aProb));
                const winner = aWins ? a : b;
                const loser = aWins ? b : a;
                pair.winnerId = winner.id;
                winner.wins += 1;
                winner.lastRoundLost = false;
                winner.totalDamage += 100 + Math.floor(Math.random() * 35);
                loser.losses += 1;
                loser.lastRoundLost = true;
                loser.lockedWeaponKey = null;
                if (!loser.killedByIds.includes(winner.id)) loser.killedByIds.push(winner.id);
                loser.rerolls = Math.min(maxRerolls, loser.rerolls + 1);
                loser.totalDamage += 30 + Math.floor(Math.random() * 65);
                this._applyLifeLoss(loser, lifeLoss);
            });
        }

        _finishTournament() {
            this._removeOpponentBot();
            this._clearEnvEventVisuals();
            const ranked = this.state.competitors.slice().sort((a, b) => {
                if (a.alive !== b.alive) return a.alive ? -1 : 1;
                if (a.lives !== b.lives) return b.lives - a.lives;
                if ((a.eliminatedRound || 999) !== (b.eliminatedRound || 999)) {
                    return (b.eliminatedRound || 999) - (a.eliminatedRound || 999);
                }
                return b.wins - a.wins;
            });
            const pIdx = ranked.findIndex((c) => c.id === 'player');
            this.state.playerPlacement = pIdx >= 0 ? pIdx + 1 : ranked.length;
            this.state.competitors = ranked;
            this.state.phase = 'GAME_OVER';
            this.state.phaseTimer = 0;

            if (window.CaseSystem && typeof window.CaseSystem.onMatchEnd === 'function') {
                try { window.CaseSystem.onMatchEnd({ won: this.state.playerPlacement <= 3, mode: 'HEROIC' }); } catch (e) {}
            }
            if (this.state.playerPlacement === 1 && typeof window.playVictorySound === 'function') {
                try { window.playVictorySound(); } catch (e) {}
            }

            const bridge = this._getBridge();
            if (bridge) {
                try { bridge.controls?.unlock?.(); } catch (e) {}
            }
            this._emit();
        }

        // Spatial bounds helpers for game.js player movement/floor safety
        getArenaFloorY() {
            const arena = window.HeroicArenas?.activeArena;
            if (arena && typeof arena.floorY === 'number') return arena.floorY;
            if (arena && arena.center) return arena.center.y - 1.2;
            return (window.HeroicData?.ARENA_BASE_Y || 120) - 1.2;
        }

        getActiveArenaBounds() {
            const arena = window.HeroicArenas?.activeArena;
            if (!arena) return null;
            if (arena.bounds) return arena.bounds;
            if (!arena.center || !arena.spec) return null;
            const half = (arena.spec.size || 46) / 2 - 0.6;
            return {
                minX: arena.center.x - half,
                maxX: arena.center.x + half,
                minZ: arena.center.z - half,
                maxZ: arena.center.z + half
            };
        }

        // Verification & dev helper methods
        skipPhase() {
            if (!this.active) return;
            this.state.phaseTimer = 0.01;
        }

        forceWinRound() {
            if (!this.active) return;
            this._resolvePlayerRound(true, 'ELIMINATION');
        }

        forceLoseRound() {
            if (!this.active) return;
            this._resolvePlayerRound(false, 'ELIMINATED');
        }

        finishFromSpectator() {
            if (!this.active || this.state.phase !== 'SPECTATOR') return;
            this._finishTournament();
        }
    }

    window.Heroic = new HeroicEngine();
})();
