/**
 * heroicSkills.js — Active Skill Executor (Q/E), Elemental Rounds + ICD + 15 dmg/5s Cap,
 * Bidirectional Opponent Active/Elemental/Survival Runtime & Status Badges (GDD v4.0)
 */
(function () {
    'use strict';

    class HeroicSkillRuntime {
        constructor() {
            this.fxGroup = null;
            this.fxItems = [];      // temporary 3D meshes { mesh, ttl, update }
            this.mines = [];        // deployed player proximity mines
            this.oppMines = [];     // deployed bot proximity mines
            this.smokes = [];       // active smoke spheres (block bot LOS)
            this.decoys = [];       // active holo decoys
            this.scrambleZones = [];
            this.shieldMesh = null;
            this.oppShieldMesh = null;
            this.rewindEchoMesh = null;
            this.grappleLine = null;
            this.swapLine = null;
            this.wallhackMarker = null;
            this.resetRoundState();
        }

        _emptyDebuffs() {
            return {
                burnUntil: 0,
                burnDmgPerSec: 2,
                burnAccum: 0,
                antiHealUntil: 0,
                frostUntil: 0,
                frostSlowAmt: 0.12,
                frostIcdUntil: 0,
                venomUntil: 0,
                venomStacks: 0,
                venomAccum: 0,
                shockIcdUntil: 0,
                gravityUntil: 0,
                gravityIcdUntil: 0,
                prismIcdUntil: 0,
                mineSlowUntil: 0,
                dotWindow: []
            };
        }

        _emptyOppState() {
            return {
                slotCooldowns: [0, 0],
                slotCharges: [null, null],
                slotSuppressedUntil: [0, 0],
                openingRushUntil: 0,
                stealthCloakUntil: 0,
                gravityRoundsUntil: 0,
                energyShieldUntil: 0,
                energyShieldHp: 0,
                stimUntil: 0,
                stimRemainingHeal: 0,
                bloodFrenzyActive: false,
                bloodFrenzyAccum: 0,
                secondWindUsed: false,
                secondWindInvulnUntil: 0,
                secondWindSpeedUntil: 0,
                roundHealTotal: 0,
                regenHealTotal: 0,
                vampHealTotal: 0,
                lastDamageTakenTime: -99,
                regenAccum: 0,
                eternalArmorAccum: 0,
                consecutiveHits: 0,
                devastatingShotReady: false,
                swapPendingUntil: 0,
                rewindHistory: [],
                rewindSampleAccum: 0
            };
        }

        resetRoundState() {
            this.now = 0;
            this.slotCooldowns = [0, 0];
            this.slotCharges = [null, null];
            this.slotSuppressedUntil = [0, 0];

            // Player active buffs & timers
            this.openingRushUntil = 0;
            this.stealthCloakUntil = 0;
            this.gravityRoundsUntil = 0;
            this.bloodFrenzyActive = false;
            this.bloodFrenzyAccum = 0;
            this.energyShieldUntil = 0;
            this.energyShieldHp = 0;
            this.stimUntil = 0;
            this.stimRemainingHeal = 0;
            this.sonarRevealUntil = 0;
            this.tagRevealUntil = 0;
            this.hudGlitchUntil = 0;
            this.scrambleInvertUntil = 0;

            // Grapple flight state
            this.grappleActive = false;
            this.grappleTarget = null;
            this.grappleLine = null;

            // Spatial swap telegraph
            this.swapPendingUntil = 0;
            this.swapLine = null;

            // Time Rewind 3.5s history buffer
            this.rewindHistory = [];
            this.rewindSampleAccum = 0;

            // Second Wind & healing/regen caps
            this.secondWindUsed = false;
            this.secondWindInvulnUntil = 0;
            this.secondWindSpeedUntil = 0;
            this.roundHealTotal = 0;
            this.regenHealTotal = 0;
            this.vampHealTotal = 0;
            this.lastDamageTakenTime = -99;
            this.regenAccum = 0;
            this.eternalArmorAccum = 0;

            // Weapon-specific Heroic states
            this.devastatingShotReady = false;
            this.bigBulletRemaining = 0;
            this.bigBulletActive = false;
            this.airJumpsUsed = 0;
            this.isSecondJumpAirborne = false;
            this.consecutiveHits = 0;
            this._currentShotId = 0;
            this._lastHitShotId = -1;
            this.shotsSinceLastHit = 0;
            this.playerLoudShotUntil = 0;
            this.playerLastShotPos = null;
            this.botBlindUntil = 0;

            this.botDebuffs = this._emptyDebuffs();
            this.playerDebuffs = this._emptyDebuffs();
            this.oppState = this._emptyOppState();

            this.clearFX();
        }

        _ensureFxGroup(scene) {
            if (!scene || typeof THREE === 'undefined') return null;
            if (!this.fxGroup) {
                this.fxGroup = new THREE.Group();
                this.fxGroup.name = 'heroic-skill-fx';
                scene.add(this.fxGroup);
            } else if (!this.fxGroup.parent) {
                scene.add(this.fxGroup);
            }
            return this.fxGroup;
        }

        clearFX() {
            if (this.fxGroup) {
                while (this.fxGroup.children.length > 0) {
                    const c = this.fxGroup.children[0];
                    this.fxGroup.remove(c);
                    try {
                        if (c.geometry) c.geometry.dispose();
                        if (c.material) {
                            if (Array.isArray(c.material)) c.material.forEach((m) => m.dispose());
                            else c.material.dispose();
                        }
                    } catch (e) {}
                }
            }
            this.fxItems = [];
            this.mines = [];
            this.oppMines = [];
            this.smokes = [];
            this.decoys = [];
            this.scrambleZones = [];
            this.shieldMesh = null;
            this.oppShieldMesh = null;
            this.rewindEchoMesh = null;
            this.grappleLine = null;
            this.swapLine = null;
            this.wallhackMarker = null;
        }

        initForRound(playerComp, opponentComp, weaponSpec, stats, oppStats = null) {
            this.resetRoundState();
            const byId = window.HeroicData?.CARD_BY_ID || {};
            const deck = playerComp?.deck;

            if (deck && Array.isArray(deck.activeSlots)) {
                deck.activeSlots.forEach((cid, idx) => {
                    const card = cid ? byId[cid] : null;
                    this.slotCooldowns[idx] = 0;
                    this.slotCharges[idx] = (card && typeof card.charges === 'number') ? card.charges : null;
                });
            }

            // Initialize opponent Active Skill slots & Devastating Shot
            const oppDeck = opponentComp?.deck;
            if (oppDeck && Array.isArray(oppDeck.activeSlots)) {
                oppDeck.activeSlots.forEach((cid, idx) => {
                    const card = cid ? byId[cid] : null;
                    this.oppState.slotCooldowns[idx] = 0;
                    this.oppState.slotCharges[idx] = (card && typeof card.charges === 'number') ? card.charges : null;
                });
            }
            this.oppState.devastatingShotReady = Boolean(oppStats?.flags?.devastatingShot);

            // Bidirectional Suppression:
            // Opponent's Suppression locks 1 player active slot for 15s
            if (oppDeck && window.HeroicStats?.hasCard(oppDeck, 'suppression')) {
                const filledIdx = (deck?.activeSlots || []).findIndex(Boolean);
                if (filledIdx >= 0) {
                    this.slotSuppressedUntil[filledIdx] = 15.0;
                }
            }
            // Player's Suppression locks 1 opponent active slot for 15s
            if (deck && window.HeroicStats?.hasCard(deck, 'suppression')) {
                const oppFilledIdx = (oppDeck?.activeSlots || []).findIndex(Boolean);
                if (oppFilledIdx >= 0) {
                    this.oppState.slotSuppressedUntil[oppFilledIdx] = 15.0;
                }
            }

            // Devastating Shot starts armed cleanly for opening round shot & re-arms on reload
            if (stats?.flags?.devastatingShot) {
                this.devastatingShotReady = true;
            }

            // Big Bullet: first 10% of round's 1st magazine (min 1, 5% for LMG)
            if (stats?.flags?.bigBullet && weaponSpec) {
                const baseMag = weaponSpec.magSize || weaponSpec.maxClip || 30;
                const isLmg = (weaponSpec.category === 'lmg') || (baseMag >= 60);
                const pct = isLmg ? 0.05 : 0.10;
                this.bigBulletRemaining = Math.max(1, Math.ceil(baseMag * pct));
                this.bigBulletActive = true;
            }
        }

        getPlayerRuntimeContext(bridge, playerComp, opponentComp) {
            const hp = bridge && typeof bridge.getPlayerHealth === 'function' ? bridge.getPlayerHealth() : 100;
            const maxHp = playerComp?.lastMaxHp || 100;
            const hpRatio = maxHp > 0 ? (hp / maxHp) : 1;
            const selWeapon = window.Heroic?.state?.playerMatch?.selectedWeapon || '';
            const sidearmList = window.HeroicData?.WEAPON_CATEGORIES?.find((c) => c.id === 'SIDEARM')?.weapons || [];
            const usingPistol = sidearmList.includes(selWeapon);
            const isVsPreviousKiller = Boolean(
                opponentComp && Array.isArray(playerComp?.killedByIds) && playerComp.killedByIds.includes(opponentComp.id)
            );

            return {
                hpRatio,
                isVsPreviousKiller,
                usingPistol,
                maverickActive: Boolean(window.Heroic?.state?.playerMatch?.maverickActive),
                envEventId: window.Heroic?.state?.activeEnvEvent?.id || null,
                bloodFrenzyActive: this.bloodFrenzyActive,
                energyShieldUp: this.now < this.energyShieldUntil && this.energyShieldHp > 0,
                openingRushActive: this.now < this.openingRushUntil,
                stealthCloakActive: this.now < this.stealthCloakUntil,
                secondWindSpeedActive: this.now < this.secondWindSpeedUntil,
                frostSlowActive: this.now < this.playerDebuffs.frostUntil,
                frostSlowAmt: this.playerDebuffs.frostSlowAmt,
                gravitySlowActive: this.now < this.playerDebuffs.gravityUntil,
                mineSlowActive: this.now < this.playerDebuffs.mineSlowUntil
            };
        }

        getOppRuntimeContext(bot, oppComp, playerComp) {
            const hp = bot ? Math.max(0, bot.health) : 100;
            const maxHp = bot?.maxHealth || oppComp?.lastMaxHp || 100;
            const hpRatio = maxHp > 0 ? (hp / maxHp) : 1;
            const oppWeapon = window.Heroic?.state?.playerMatch?.opponentWeapon || '';
            const sidearmList = window.HeroicData?.WEAPON_CATEGORIES?.find((c) => c.id === 'SIDEARM')?.weapons || [];
            const usingPistol = sidearmList.includes(oppWeapon);
            const isVsPreviousKiller = Boolean(
                playerComp && Array.isArray(oppComp?.killedByIds) && oppComp.killedByIds.includes(playerComp.id)
            );
            const o = this.oppState;
            return {
                hpRatio,
                isVsPreviousKiller,
                usingPistol,
                maverickActive: Boolean(window.Heroic?.state?.playerMatch?.maverickActive),
                envEventId: window.Heroic?.state?.activeEnvEvent?.id || null,
                bloodFrenzyActive: o.bloodFrenzyActive,
                energyShieldUp: this.now < o.energyShieldUntil && o.energyShieldHp > 0,
                openingRushActive: this.now < o.openingRushUntil,
                stealthCloakActive: this.now < o.stealthCloakUntil,
                secondWindSpeedActive: this.now < o.secondWindSpeedUntil,
                frostSlowActive: this.now < this.botDebuffs.frostUntil,
                frostSlowAmt: this.botDebuffs.frostSlowAmt,
                gravitySlowActive: this.now < this.botDebuffs.gravityUntil,
                mineSlowActive: this.now < this.botDebuffs.mineSlowUntil
            };
        }

        isPlayerInvulnerable() { return this.now < this.secondWindInvulnUntil; }
        isPlayerWeaponsHolstered() { return this.now < this.secondWindInvulnUntil; }
        isPlayerCloaked() { return this.now < this.stealthCloakUntil; }
        isMovementInverted() { return this.now < this.scrambleInvertUntil; }
        isMobilityLocked() { return this.now < this.playerDebuffs.gravityUntil; }
        isBotBlinded() { return this.now < this.botBlindUntil; }
        isBotRevealed() { return (this.now < this.sonarRevealUntil) || (this.now < this.tagRevealUntil); }
        isBotCloaked() { return this.now < this.oppState.stealthCloakUntil; }
        isBotInvulnerable() { return this.now < this.oppState.secondWindInvulnUntil; }

        getBotSlowFactor() {
            let f = 1.0;
            if (this.now < this.botDebuffs.frostUntil) f *= (1 - (this.botDebuffs.frostSlowAmt || 0.12));
            if (this.now < this.botDebuffs.gravityUntil) f *= 0.85;
            if (this.now < this.botDebuffs.mineSlowUntil) f *= 0.75;
            return f;
        }

        isLineBlockedBySmoke(posA, posB) {
            if (!posA || !posB) return false;
            if (window.BRBridge && typeof window.BRBridge.isLineBlockedBySmoke === 'function') {
                if (window.BRBridge.isLineBlockedBySmoke(posA, posB)) return true;
            }
            if (this.smokes.length === 0) return false;
            for (let i = 0; i < this.smokes.length; i++) {
                const s = this.smokes[i];
                const dx = posB.x - posA.x;
                const dz = posB.z - posA.z;
                const lenSq = dx * dx + dz * dz || 1;
                const t = Math.max(0, Math.min(1, ((s.pos.x - posA.x) * dx + (s.pos.z - posA.z) * dz) / lenSq));
                const px = posA.x + dx * t;
                const pz = posA.z + dz * t;
                const distSq = (px - s.pos.x) ** 2 + (pz - s.pos.z) ** 2;
                if (distSq <= s.radius * s.radius) return true;
            }
            return false;
        }

        _applyCappedDot(debuffs, rawDmg, cap = 15) {
            const cutoff = this.now - 5.0;
            debuffs.dotWindow = debuffs.dotWindow.filter((e) => e.t >= cutoff);
            const used = debuffs.dotWindow.reduce((sum, e) => sum + e.dmg, 0);
            const allowed = Math.max(0, Math.min(rawDmg, cap - used));
            if (allowed > 0) {
                debuffs.dotWindow.push({ t: this.now, dmg: allowed });
            }
            return allowed;
        }

        healPlayerFromCard(amount, sourceTag, bridge, stats) {
            if (!bridge || amount <= 0) return 0;
            const globalCap = stats?.healPerRoundCap ?? 60;
            let eff = amount;
            if (this.now < this.playerDebuffs.antiHealUntil) {
                eff *= 0.50;
            }
            if (sourceTag === 'regen') {
                eff = Math.min(eff, Math.max(0, 35 - this.regenHealTotal));
            } else if (sourceTag === 'vamp') {
                eff = Math.min(eff, Math.max(0, 30 - this.vampHealTotal));
            }
            eff = Math.min(eff, Math.max(0, globalCap - this.roundHealTotal));
            if (eff <= 0.05) return 0;

            const curHp = typeof bridge.getPlayerHealth === 'function' ? bridge.getPlayerHealth() : 100;
            const maxHp = stats?.maxHp || 100;
            const nextHp = Math.min(maxHp, curHp + eff);
            const actual = Math.max(0, nextHp - curHp);
            if (actual > 0 && typeof bridge.setPlayerHealth === 'function') {
                bridge.setPlayerHealth(nextHp);
                this.roundHealTotal += actual;
                if (sourceTag === 'regen') this.regenHealTotal += actual;
                if (sourceTag === 'vamp') this.vampHealTotal += actual;
            }
            return actual;
        }

        healBotFromCard(bot, amount, sourceTag, oppStats) {
            if (!bot || bot.health <= 0 || amount <= 0) return 0;
            const o = this.oppState;
            const globalCap = oppStats?.healPerRoundCap ?? 60;
            let eff = amount;
            if (this.now < this.botDebuffs.antiHealUntil) {
                eff *= 0.50;
            }
            if (sourceTag === 'regen') {
                eff = Math.min(eff, Math.max(0, 35 - o.regenHealTotal));
            } else if (sourceTag === 'vamp') {
                eff = Math.min(eff, Math.max(0, 30 - o.vampHealTotal));
            }
            eff = Math.min(eff, Math.max(0, globalCap - o.roundHealTotal));
            if (eff <= 0.05) return 0;

            const maxHp = bot.maxHealth || oppStats?.maxHp || 100;
            const prevHp = bot.health;
            bot.health = Math.min(maxHp, prevHp + eff);
            const actual = Math.max(0, bot.health - prevHp);
            if (actual > 0) {
                o.roundHealTotal += actual;
                if (sourceTag === 'regen') o.regenHealTotal += actual;
                if (sourceTag === 'vamp') o.vampHealTotal += actual;
                if (bot.hpFill) {
                    const r = bot.health / Math.max(1, maxHp);
                    bot.hpFill.scale.x = Math.max(0.001, r);
                    bot.hpFill.position.x = -0.32 * (1 - r);
                    bot.hpFill.material.color.setHex(r > 0.4 ? 0x10b981 : 0xef4444);
                }
            }
            return actual;
        }

        // ==================== TRIGGER ACTIVE SKILL (Q / E) ====================
        triggerSlot(slotIndex, engine, bridge, stats) {
            const player = engine._getCompetitor('player');
            const deck = player?.deck;
            if (!deck) return { ok: false, reason: 'NO_DECK' };

            const cardId = deck.activeSlots[slotIndex];
            if (!cardId) return { ok: false, reason: 'EMPTY' };

            const card = window.HeroicData?.CARD_BY_ID?.[cardId];
            if (!card) return { ok: false, reason: 'UNKNOWN_CARD' };

            if (engine.state.activeSkillsLocked) {
                return { ok: false, reason: 'LOCKED_5S' };
            }
            if (this.now < this.slotSuppressedUntil[slotIndex]) {
                return { ok: false, reason: 'SUPPRESSED' };
            }
            if (this.slotCooldowns[slotIndex] > 0) {
                return { ok: false, reason: 'ON_COOLDOWN' };
            }
            if (this.slotCharges[slotIndex] !== null && this.slotCharges[slotIndex] <= 0) {
                return { ok: false, reason: 'NO_CHARGES' };
            }
            if ((cardId === 'shadow_dash' || cardId === 'grapple_hook') && this.isMobilityLocked()) {
                return { ok: false, reason: 'GRAVITY_LOCKED' };
            }

            const result = this._executeActiveSkill(cardId, engine, bridge, stats);
            if (!result.ok) return result;

            const baseCd = card.cooldown || 15;
            this.slotCooldowns[slotIndex] = baseCd * (stats?.cooldownMult || 1.0);
            if (this.slotCharges[slotIndex] !== null) {
                this.slotCharges[slotIndex] = Math.max(0, this.slotCharges[slotIndex] - 1);
            }
            return { ok: true, cardId, banner: result.banner || `${card.name} ACTIVATED` };
        }

        _sampleSurface(x, y, z, fallbackY) {
            if (window.HeroicArenas && typeof window.HeroicArenas.sampleFloorY === 'function') {
                return window.HeroicArenas.sampleFloorY(x, y, z, fallbackY);
            }
            return fallbackY;
        }

        _traceLanding(origin, dir, dist, fallbackY) {
            if (window.HeroicArenas && typeof window.HeroicArenas.traceThrowLanding === 'function') {
                return window.HeroicArenas.traceThrowLanding(origin, dir, dist, fallbackY);
            }
            const out = origin.clone().addScaledVector(dir, dist);
            out.y = fallbackY;
            return out;
        }

        _executeActiveSkill(cardId, engine, bridge, stats) {
            const scene = bridge?.scene;
            const playerObj = bridge?.controls?.getObject?.();
            const camera = bridge?.camera;
            const bot = engine.opponentBot;
            const fxGroup = this._ensureFxGroup(scene);

            const forward = new THREE.Vector3(0, 0, -1);
            if (camera) camera.getWorldDirection(forward);
            const flatFwd = new THREE.Vector3(forward.x, 0, forward.z).normalize();
            if (flatFwd.lengthSq() < 0.001) flatFwd.set(0, 0, -1);
            const flatRight = new THREE.Vector3(-flatFwd.z, 0, flatFwd.x).normalize();

            switch (cardId) {
                case 'opening_rush':
                    this.openingRushUntil = this.now + 2.0;
                    return { ok: true, banner: 'OPENING RUSH · +35% SPEED (2S)' };

                case 'shadow_dash': {
                    if (!playerObj) return { ok: false };
                    const ms = bridge?.moveState;
                    const moveDir = new THREE.Vector3(0, 0, 0);
                    if (ms) {
                        if (ms.forward) moveDir.add(flatFwd);
                        if (ms.backward) moveDir.sub(flatFwd);
                        if (ms.right) moveDir.add(flatRight);
                        if (ms.left) moveDir.sub(flatRight);
                    }
                    if (moveDir.lengthSq() < 0.001) moveDir.copy(flatFwd);
                    else moveDir.normalize();

                    const scale = window.HeroicData?.HEROIC_CONFIG?.WORLD_UNITS_PER_METER || 2.4;
                    const dashDist = 5.0 * scale;
                    const baseFloor = engine.getArenaFloorY();
                    const land = this._traceLanding(playerObj.position, moveDir, dashDist, playerObj.position.y - 1.6);
                    playerObj.position.set(land.x, Math.max(baseFloor + 1.6, land.y + 1.65), land.z);
                    this._spawnRingPulse(fxGroup, new THREE.Vector3(land.x, land.y + 0.14, land.z), 0x38bdf8, 4.5, 0.35);
                    return { ok: true, banner: 'SHADOW DASH · 5M BLINK' };
                }

                case 'grapple_hook': {
                    if (!playerObj || !camera) return { ok: false };
                    if (window.isADS) return { ok: false, reason: 'NO_ADS' };
                    const scale = window.HeroicData?.HEROIC_CONFIG?.WORLD_UNITS_PER_METER || 2.4;
                    const maxRange = 15.0 * scale;
                    const arena = window.HeroicArenas?.activeArena;
                    let targetPt = null;
                    if (arena && Array.isArray(arena.grapplePoints)) {
                        let bestScore = -Infinity;
                        arena.grapplePoints.forEach((pt) => {
                            const toPt = pt.clone().sub(playerObj.position);
                            const dist = toPt.length();
                            if (dist > 4.0 && dist <= maxRange + 2.0) {
                                const dot = toPt.clone().normalize().dot(forward);
                                if (dot > 0.55 && dot > bestScore) {
                                    bestScore = dot;
                                    targetPt = pt.clone();
                                }
                            }
                        });
                    }
                    if (!targetPt && arena) {
                        const ray = new THREE.Raycaster(playerObj.position.clone(), forward.clone().normalize(), 2.0, maxRange);
                        const hits = ray.intersectObjects(arena.colliders || [], false);
                        if (hits.length > 0) {
                            targetPt = hits[0].point.clone().add(new THREE.Vector3(0, 1.8, 0));
                        }
                    }
                    if (!targetPt) return { ok: false, reason: 'NO_TARGET_15M' };
                    this.grappleActive = true;
                    this.grappleTarget = targetPt;
                    this._spawnBeam(fxGroup, playerObj.position.clone(), targetPt, 0x00ffc8, 0.45);
                    return { ok: true, banner: 'GRAPPLE HOOK ENGAGED' };
                }

                case 'tactical_smoke': {
                    if (bridge && typeof bridge.throwHeroicUtility === 'function' && bridge.throwHeroicUtility('smoke')) {
                        return { ok: true, banner: 'SMOKE GRENADE THROWN' };
                    }
                    return { ok: false };
                }

                case 'flashbang': {
                    if (bridge && typeof bridge.throwHeroicUtility === 'function' && bridge.throwHeroicUtility('flashbang')) {
                        return { ok: true, banner: 'FLASHBANG THROWN' };
                    }
                    return { ok: false };
                }

                case 'sonar_pulse': {
                    this.sonarRevealUntil = this.now + 2.5;
                    if (playerObj && fxGroup) {
                        const fy = this._sampleSurface(playerObj.position.x, playerObj.position.y + 0.5, playerObj.position.z, engine.getArenaFloorY());
                        this._spawnRingPulse(fxGroup, new THREE.Vector3(playerObj.position.x, fy + 0.16, playerObj.position.z), 0x00ffc8, 54.0, 0.5);
                    }
                    if (window.HeroicOverlay && typeof window.HeroicOverlay.playPing === 'function') {
                        window.HeroicOverlay.playPing();
                    }
                    return { ok: true, banner: 'SONAR PULSE · TARGET SCANNED (2.5S)' };
                }

                case 'proximity_mine': {
                    if (!playerObj || !fxGroup) return { ok: false };
                    const pos = playerObj.position.clone();
                    pos.y = this._sampleSurface(pos.x, pos.y + 0.5, pos.z, engine.getArenaFloorY()) + 0.08;
                    const mineMat = new THREE.MeshBasicMaterial({ color: 0xff5a5a, transparent: true, opacity: 0.12 });
                    const mineMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.52, 0.16, 12), mineMat);
                    mineMesh.position.copy(pos);
                    fxGroup.add(mineMesh);
                    this.mines.push({ pos, mesh: mineMesh, armedAt: this.now + 0.5, active: true });
                    return { ok: true, banner: 'PROXIMITY MINE ARMED' };
                }

                case 'corner_frag': {
                    if (!playerObj || !fxGroup) return { ok: false };
                    const dest = this._traceLanding(playerObj.position, flatFwd, 24.0, engine.getArenaFloorY());
                    dest.y += 0.35;
                    const orb = new THREE.Mesh(
                        new THREE.SphereGeometry(0.24, 10, 8),
                        new THREE.MeshBasicMaterial({ color: 0xff8844 })
                    );
                    orb.position.copy(playerObj.position);
                    fxGroup.add(orb);
                    const startPos = playerObj.position.clone();
                    const totalT = 0.75;
                    this.fxItems.push({
                        mesh: orb,
                        ttl: totalT,
                        elapsed: 0,
                        update: (dt, item) => {
                            item.elapsed += dt;
                            const u = Math.min(1, item.elapsed / totalT);
                            orb.position.lerpVectors(startPos, dest, u);
                            orb.position.y += Math.sin(u * Math.PI) * 4.5;
                            if (u >= 1 && !item.exploded) {
                                item.exploded = true;
                                this._spawnRingPulse(fxGroup, dest, 0xff6633, 14.0, 0.45);
                                if (bot && bot.mesh && bot.health > 0) {
                                    const d = bot.mesh.position.distanceTo(dest);
                                    if (d <= 14.0) {
                                        const dmg = Math.min(50, Math.round(50 * (1 - d / 17.0)));
                                        if (dmg > 0) engine.applySkillDamageToBot(dmg, 'CORNER FRAG');
                                    }
                                }
                            }
                        }
                    });
                    return { ok: true, banner: 'CORNER FRAG LAUNCHED (MAX 50 DMG)' };
                }

                case 'holo_decoy': {
                    if (!playerObj || !fxGroup) return { ok: false };
                    const fy = this._sampleSurface(playerObj.position.x, playerObj.position.y + 0.5, playerObj.position.z, engine.getArenaFloorY());
                    const decoyMat = new THREE.MeshBasicMaterial({ color: 0x00ffc8, transparent: true, opacity: 0.55, wireframe: true });
                    const decoyMesh = new THREE.Mesh(new THREE.BoxGeometry(0.9, 2.2, 0.6), decoyMat);
                    decoyMesh.position.set(playerObj.position.x, fy + 1.1, playerObj.position.z);
                    fxGroup.add(decoyMesh);
                    this.decoys.push({ mesh: decoyMesh, dir: flatFwd.clone(), ttl: 5.0, triggered: false });
                    return { ok: true, banner: 'HOLO DECOY DEPLOYED (5S)' };
                }

                case 'stealth_cloak':
                    this.stealthCloakUntil = this.now + 4.0;
                    return { ok: true, banner: 'STEALTH CLOAK · 75% INVISIBLE (4S)' };

                case 'scramble_grenade': {
                    if (!playerObj || !fxGroup) return { ok: false };
                    const scale = window.HeroicData?.HEROIC_CONFIG?.WORLD_UNITS_PER_METER || 2.4;
                    const rad = 3.0 * scale;
                    const dest = this._traceLanding(playerObj.position, flatFwd, 22.0, engine.getArenaFloorY());
                    dest.y += 1.2;
                    const sphere = new THREE.Mesh(
                        new THREE.SphereGeometry(rad, 16, 12),
                        new THREE.MeshBasicMaterial({ color: 0xc07cff, transparent: true, opacity: 0.28, wireframe: true })
                    );
                    sphere.position.copy(dest);
                    fxGroup.add(sphere);
                    this.scrambleZones.push({ pos: dest, radius: rad, ttl: 2.5, mesh: sphere, target: 'bot' });
                    this.fxItems.push({ mesh: sphere, ttl: 2.5 });
                    return { ok: true, banner: 'SCRAMBLER ZONE DEPLOYED (2.5S)' };
                }

                case 'time_rewind': {
                    if (!playerObj || this.rewindHistory.length === 0) return { ok: false, reason: 'NO_HISTORY' };
                    const targetTime = this.now - 3.0;
                    let sample = this.rewindHistory[0];
                    for (let i = 0; i < this.rewindHistory.length; i++) {
                        if (this.rewindHistory[i].t <= targetTime) sample = this.rewindHistory[i];
                    }
                    if (fxGroup) {
                        this._spawnRingPulse(fxGroup, sample.pos.clone().setY(sample.pos.y - 1.4), 0x00ffc8, 3.2, 0.6);
                    }
                    playerObj.position.copy(sample.pos);
                    if (typeof bridge.setPlayerHealth === 'function') {
                        const curHp = typeof bridge.getPlayerHealth === 'function' ? bridge.getPlayerHealth() : 100;
                        bridge.setPlayerHealth(Math.max(curHp, sample.hp));
                    }
                    return { ok: true, banner: 'TIME REWIND · -3S SNAPSHOT RESTORED' };
                }

                case 'emergency_stim':
                    this.stimUntil = this.now + 2.5;
                    this.stimRemainingHeal = 35;
                    return { ok: true, banner: 'EMERGENCY STIM · +35 HP OVER 2.5S' };

                case 'energy_shield': {
                    this.energyShieldUntil = this.now + 3.5;
                    this.energyShieldHp = 120;
                    if (fxGroup && playerObj) {
                        if (this.shieldMesh) fxGroup.remove(this.shieldMesh);
                        const mat = new THREE.MeshBasicMaterial({ color: 0x00ffc8, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false });
                        this.shieldMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.9), mat);
                        fxGroup.add(this.shieldMesh);
                    }
                    return { ok: true, banner: 'ENERGY SHIELD · 120 HP (3.5S)' };
                }

                case 'gravity_rounds':
                    this.gravityRoundsUntil = this.now + 2.0;
                    return { ok: true, banner: 'GRAVITY ROUNDS ACTIVE (2S)' };

                case 'blood_frenzy':
                    this.bloodFrenzyActive = !this.bloodFrenzyActive;
                    return {
                        ok: true,
                        banner: this.bloodFrenzyActive
                            ? 'BLOOD FRENZY ON · -2 HP/S FOR COMBAT BUFF'
                            : 'BLOOD FRENZY PAUSED'
                    };

                case 'spatial_swap': {
                    if (!bot || !bot.mesh || bot.health <= 0 || !playerObj) return { ok: false, reason: 'NO_TARGET' };
                    const toBot = bot.mesh.position.clone().sub(playerObj.position).normalize();
                    if (toBot.dot(forward) < 0.72) return { ok: false, reason: 'AIM_AT_ENEMY' };
                    this.swapPendingUntil = this.now + 0.8;
                    if (fxGroup) {
                        this._spawnBeam(fxGroup, playerObj.position.clone(), bot.mesh.position.clone().add(new THREE.Vector3(0, 1.1, 0)), 0xc07cff, 0.8);
                    }
                    return { ok: true, banner: 'SPATIAL SWAP TELEGRAPH (0.8S)...' };
                }

                default:
                    return { ok: false, reason: 'UNSUPPORTED' };
            }
        }

        // ==================== OPPONENT AI ACTIVE SKILLS ====================
        tryBotUseActiveSkill(bot, playerPos, dist, hasLOS, engine, bridge, oppComp, oppStats) {
            if (!bot || bot.health <= 0 || !oppComp?.deck || engine.state.activeSkillsLocked) return false;
            const slots = oppComp.deck.activeSlots || [];
            const fxGroup = this._ensureFxGroup(bridge?.scene);
            const pos = bot.mesh.position;
            const hpRatio = bot.health / Math.max(1, bot.maxHealth || 100);
            const toPlayer = new THREE.Vector3(playerPos.x - pos.x, 0, playerPos.z - pos.z);
            const fwd = toPlayer.lengthSq() > 0.01 ? toPlayer.clone().normalize() : new THREE.Vector3(0, 0, 1);

            for (let idx = 0; idx < 2; idx++) {
                const cardId = slots[idx];
                if (!cardId) continue;
                const card = window.HeroicData?.CARD_BY_ID?.[cardId];
                if (!card) continue;
                if (this.now < this.oppState.slotSuppressedUntil[idx]) continue;
                if (this.oppState.slotCooldowns[idx] > 0) continue;
                if (this.oppState.slotCharges[idx] !== null && this.oppState.slotCharges[idx] <= 0) continue;

                let usedBanner = null;
                switch (cardId) {
                    case 'opening_rush':
                        if (dist > 14) {
                            this.oppState.openingRushUntil = this.now + 2.0;
                            usedBanner = `${bot.name}: OPENING RUSH`;
                        }
                        break;
                    case 'shadow_dash':
                        if (hasLOS || hpRatio < 0.65) {
                            const scale = window.HeroicData?.HEROIC_CONFIG?.WORLD_UNITS_PER_METER || 2.4;
                            const perp = new THREE.Vector3(-fwd.z, 0, fwd.x).multiplyScalar(Math.random() < 0.5 ? 1 : -1);
                            const dashDir = hpRatio < 0.45 ? perp.sub(fwd.clone().multiplyScalar(0.4)).normalize() : perp;
                            const land = this._traceLanding(pos, dashDir, 5.0 * scale, engine.getArenaFloorY());
                            pos.set(land.x, land.y, land.z);
                            this._spawnRingPulse(fxGroup, pos.clone().setY(pos.y + 0.14), 0xff5a5a, 4.2, 0.35);
                            usedBanner = `${bot.name}: SHADOW DASH`;
                        }
                        break;
                    case 'emergency_stim':
                        if (hpRatio < 0.68 && (this.now - this.oppState.lastDamageTakenTime) >= 1.2) {
                            this.oppState.stimUntil = this.now + 2.5;
                            this.oppState.stimRemainingHeal = 35;
                            usedBanner = `${bot.name}: EMERGENCY STIM`;
                        }
                        break;
                    case 'energy_shield':
                        if (hasLOS && dist < 35) {
                            this.oppState.energyShieldUntil = this.now + 3.5;
                            this.oppState.energyShieldHp = 120;
                            if (fxGroup) {
                                if (this.oppShieldMesh) fxGroup.remove(this.oppShieldMesh);
                                const mat = new THREE.MeshBasicMaterial({ color: 0xff5a5a, transparent: true, opacity: 0.24, side: THREE.DoubleSide, depthWrite: false });
                                this.oppShieldMesh = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 1.9), mat);
                                fxGroup.add(this.oppShieldMesh);
                            }
                            usedBanner = `${bot.name}: ENERGY SHIELD`;
                        }
                        break;
                    case 'stealth_cloak':
                        if (!hasLOS || hpRatio < 0.55) {
                            this.oppState.stealthCloakUntil = this.now + 4.0;
                            usedBanner = `${bot.name}: STEALTH CLOAK`;
                        }
                        break;
                    case 'gravity_rounds':
                        if (hasLOS) {
                            this.oppState.gravityRoundsUntil = this.now + 2.0;
                            usedBanner = `${bot.name}: GRAVITY ROUNDS`;
                        }
                        break;
                    case 'blood_frenzy':
                        if (!this.oppState.bloodFrenzyActive && hpRatio > 0.55) {
                            this.oppState.bloodFrenzyActive = true;
                            usedBanner = `${bot.name}: BLOOD FRENZY`;
                        }
                        break;
                    case 'sonar_pulse':
                        this._spawnRingPulse(fxGroup, pos.clone().setY(pos.y + 0.2), 0xff5a5a, 46.0, 0.5);
                        if (window.HeroicOverlay && typeof window.HeroicOverlay.playPing === 'function') {
                            window.HeroicOverlay.playPing();
                        }
                        usedBanner = `${bot.name}: SONAR PULSE PINGED YOU`;
                        break;
                    case 'corner_frag':
                        if (dist <= 28 && fxGroup) {
                            const dest = this._traceLanding(pos, fwd, Math.min(24, dist), engine.getArenaFloorY());
                            dest.y += 0.35;
                            const orb = new THREE.Mesh(
                                new THREE.SphereGeometry(0.22, 10, 8),
                                new THREE.MeshBasicMaterial({ color: 0xff4444 })
                            );
                            orb.position.set(pos.x, pos.y + 1.4, pos.z);
                            fxGroup.add(orb);
                            const startPos = orb.position.clone();
                            const totalT = 0.85;
                            this.fxItems.push({
                                mesh: orb,
                                ttl: totalT,
                                elapsed: 0,
                                update: (dt, item) => {
                                    item.elapsed += dt;
                                    const u = Math.min(1, item.elapsed / totalT);
                                    orb.position.lerpVectors(startPos, dest, u);
                                    orb.position.y += Math.sin(u * Math.PI) * 4.2;
                                    if (u >= 1 && !item.exploded) {
                                        item.exploded = true;
                                        this._spawnRingPulse(fxGroup, dest, 0xff4444, 13.0, 0.45);
                                        const pObj = bridge?.controls?.getObject?.();
                                        if (pObj && bridge && typeof bridge.damagePlayer === 'function') {
                                            const d = pObj.position.distanceTo(dest);
                                            if (d <= 13.0) {
                                                const dmg = Math.min(45, Math.round(45 * (1 - d / 15.0)));
                                                if (dmg > 0) bridge.damagePlayer(dmg, { name: bot.name, weapon: 'CORNER FRAG', x: dest.x, z: dest.z });
                                            }
                                        }
                                    }
                                }
                            });
                            usedBanner = `${bot.name}: CORNER FRAG INCOMING`;
                        }
                        break;
                    case 'scramble_grenade':
                        if (dist <= 24 && fxGroup) {
                            const scale = window.HeroicData?.HEROIC_CONFIG?.WORLD_UNITS_PER_METER || 2.4;
                            const rad = 3.0 * scale;
                            const dest = this._traceLanding(pos, fwd, Math.min(22, dist), engine.getArenaFloorY());
                            dest.y += 1.2;
                            const sphere = new THREE.Mesh(
                                new THREE.SphereGeometry(rad, 14, 10),
                                new THREE.MeshBasicMaterial({ color: 0xff5a5a, transparent: true, opacity: 0.25, wireframe: true })
                            );
                            sphere.position.copy(dest);
                            fxGroup.add(sphere);
                            this.scrambleZones.push({ pos: dest, radius: rad, ttl: 2.5, mesh: sphere, target: 'player' });
                            this.fxItems.push({ mesh: sphere, ttl: 2.5 });
                            usedBanner = `${bot.name}: SCRAMBLER DEPLOYED`;
                        }
                        break;
                    case 'proximity_mine':
                        if (fxGroup) {
                            const mPos = new THREE.Vector3(pos.x, this._sampleSurface(pos.x, pos.y + 0.5, pos.z, engine.getArenaFloorY()) + 0.08, pos.z);
                            const mineMesh = new THREE.Mesh(
                                new THREE.CylinderGeometry(0.42, 0.52, 0.16, 12),
                                new THREE.MeshBasicMaterial({ color: 0xff8844, transparent: true, opacity: 0.12 })
                            );
                            mineMesh.position.copy(mPos);
                            fxGroup.add(mineMesh);
                            this.oppMines.push({ pos: mPos, mesh: mineMesh, armedAt: this.now + 0.6, active: true, _lastBeepAt: -99 });
                            usedBanner = `${bot.name}: PROXIMITY MINE ARMED`;
                        }
                        break;
                    case 'tactical_smoke':
                        if (fxGroup && (!hasLOS || hpRatio < 0.65)) {
                            const smokeDest = this._traceLanding(pos, fwd, Math.min(14, dist * 0.5), engine.getArenaFloorY());
                            smokeDest.y += 1.6;
                            const sMesh = new THREE.Mesh(
                                new THREE.SphereGeometry(5.2, 14, 10),
                                new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.52, depthWrite: false })
                            );
                            sMesh.position.copy(smokeDest);
                            fxGroup.add(sMesh);
                            this.smokes.push({ pos: smokeDest, radius: 5.2, ttl: 4.5 });
                            this.fxItems.push({ mesh: sMesh, ttl: 4.5 });
                            usedBanner = `${bot.name}: TACTICAL SMOKE`;
                        }
                        break;
                    case 'flashbang':
                        if (fxGroup && hasLOS && dist <= 28) {
                            const dest = this._traceLanding(pos, fwd, Math.min(20, dist), engine.getArenaFloorY());
                            dest.y += 1.0;
                            this._spawnRingPulse(fxGroup, dest, 0xffffff, 12.0, 0.35);
                            this.hudGlitchUntil = Math.max(this.hudGlitchUntil, this.now + 1.2);
                            if (bridge && typeof bridge.triggerFlashbang === 'function') {
                                try { bridge.triggerFlashbang(dest, 0.85); } catch (e) {}
                            }
                            usedBanner = `${bot.name}: FLASHBANG INCOMING`;
                        }
                        break;
                    case 'holo_decoy':
                        if (fxGroup && (hasLOS || dist < 35)) {
                            const fy = this._sampleSurface(pos.x, pos.y + 0.5, pos.z, engine.getArenaFloorY());
                            const decoyMesh = new THREE.Mesh(
                                new THREE.BoxGeometry(0.9, 2.2, 0.6),
                                new THREE.MeshBasicMaterial({ color: 0xff5a5a, transparent: true, opacity: 0.48, wireframe: true })
                            );
                            decoyMesh.position.set(pos.x, fy + 1.1, pos.z);
                            fxGroup.add(decoyMesh);
                            const flankDir = new THREE.Vector3(-fwd.z, 0, fwd.x).multiplyScalar(Math.random() < 0.5 ? 1 : -1).add(fwd.clone().multiplyScalar(0.5)).normalize();
                            this.decoys.push({ mesh: decoyMesh, dir: flankDir, ttl: 4.5, triggered: false, fromBot: true });
                            usedBanner = `${bot.name}: HOLO DECOY`;
                        }
                        break;
                    case 'grapple_hook':
                        if (fxGroup && hasLOS && dist > 18) {
                            const scale = window.HeroicData?.HEROIC_CONFIG?.WORLD_UNITS_PER_METER || 2.4;
                            const land = this._traceLanding(pos, fwd, Math.min(14, 5.5 * scale), engine.getArenaFloorY());
                            this._spawnBeam(fxGroup, pos.clone().add(new THREE.Vector3(0, 1.3, 0)), land.clone().add(new THREE.Vector3(0, 1.0, 0)), 0xff5a5a, 0.35);
                            pos.set(land.x, land.y, land.z);
                            usedBanner = `${bot.name}: GRAPPLE HOOK`;
                        }
                        break;
                    case 'spatial_swap':
                        if (fxGroup && hasLOS && dist > 10 && hpRatio < 0.45 && this.oppState.swapPendingUntil <= 0) {
                            this.oppState.swapPendingUntil = this.now + 0.8;
                            if (playerPos) {
                                this._spawnBeam(fxGroup, pos.clone().add(new THREE.Vector3(0, 1.2, 0)), playerPos.clone(), 0xff5a5a, 0.8);
                            }
                            usedBanner = `${bot.name}: SPATIAL SWAP TELEGRAPH!`;
                        }
                        break;
                    case 'time_rewind':
                        if (hpRatio < 0.35 && this.oppState.rewindHistory.length > 0) {
                            const targetTime = this.now - 3.0;
                            let sample = this.oppState.rewindHistory[0];
                            for (let r = 0; r < this.oppState.rewindHistory.length; r++) {
                                if (this.oppState.rewindHistory[r].t <= targetTime) sample = this.oppState.rewindHistory[r];
                            }
                            if (sample.hp > bot.health + 15) {
                                this._spawnRingPulse(fxGroup, pos.clone().setY(pos.y + 0.2), 0xff5a5a, 3.2, 0.55);
                                pos.copy(sample.pos);
                                bot.health = Math.max(bot.health, sample.hp);
                                usedBanner = `${bot.name}: TIME REWIND`;
                            }
                        }
                        break;
                    default:
                        break;
                }

                if (usedBanner) {
                    const baseCd = card.cooldown || 15;
                    this.oppState.slotCooldowns[idx] = baseCd * (oppStats?.cooldownMult || 1.0);
                    if (this.oppState.slotCharges[idx] !== null) {
                        this.oppState.slotCharges[idx] = Math.max(0, this.oppState.slotCharges[idx] - 1);
                    }
                    engine.state.skillBanner = usedBanner;
                    engine.skillBannerTimer = 1.8;
                    return true;
                }
            }
            return false;
        }

        _spawnRingPulse(fxGroup, pos, hexColor, maxRadius, duration) {
            if (!fxGroup || typeof THREE === 'undefined') return;
            const ring = new THREE.Mesh(
                new THREE.RingGeometry(0.4, 0.7, 28),
                new THREE.MeshBasicMaterial({ color: hexColor, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false })
            );
            ring.rotation.x = -Math.PI / 2;
            ring.position.copy(pos);
            fxGroup.add(ring);
            this.fxItems.push({
                mesh: ring,
                ttl: duration,
                elapsed: 0,
                update: (dt, item) => {
                    item.elapsed += dt;
                    const u = Math.min(1, item.elapsed / duration);
                    const s = 1 + u * maxRadius;
                    ring.scale.set(s, s, 1);
                    ring.material.opacity = Math.max(0, 0.8 * (1 - u));
                }
            });
        }

        _spawnBeam(fxGroup, a, b, hexColor, duration) {
            if (!fxGroup || typeof THREE === 'undefined') return;
            const geo = new THREE.BufferGeometry().setFromPoints([a, b]);
            const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: hexColor, transparent: true, opacity: 0.9 }));
            fxGroup.add(line);
            this.fxItems.push({ mesh: line, ttl: duration });
        }

        // ==================== COMBAT HOOKS ====================
        onPlayerShoot(stats, weaponSpec, playerPos = null, isMuzzleSuppressed = false) {
            this._currentShotId += 1;
            this.shotsSinceLastHit += 1;
            if (this.shotsSinceLastHit > 1) {
                this.consecutiveHits = 0; // Shock Rounds requires consecutive hits
            }
            if (this.now < this.stealthCloakUntil) {
                this.stealthCloakUntil = 0;
            }
            if (!stats?.flags?.suppressed && !isMuzzleSuppressed) {
                this.playerLoudShotUntil = Math.max(
                    this.playerLoudShotUntil,
                    this.now + (stats?.flags?.finalRound ? 4.5 : 2.2)
                );
                if (playerPos && playerPos.clone) {
                    this.playerLastShotPos = playerPos.clone();
                }
            }
            const usedBigBullet = this.bigBulletActive && this.bigBulletRemaining > 0;
            if (usedBigBullet) {
                this.bigBulletRemaining -= 1;
                if (this.bigBulletRemaining <= 0) this.bigBulletActive = false;
            }
            const usedDevastating = this.devastatingShotReady;
            if (usedDevastating) this.devastatingShotReady = false;
            return { usedBigBullet, usedDevastating };
        }

        onPlayerReload(stats) {
            this.bigBulletActive = false;
            this.bigBulletRemaining = 0;
            if (stats?.flags?.devastatingShot) {
                this.devastatingShotReady = true;
            }
        }

        onPlayerBulletHitBot(dmgDealt, engine, bridge, stats, oppStats) {
            if (!engine || !engine.opponentBot || dmgDealt <= 0) return;
            this.shotsSinceLastHit = 0;

            if (stats?.flags?.vampirism) {
                this.healPlayerFromCard(dmgDealt * 0.15, 'vamp', bridge, stats);
            }
            if (stats?.flags?.taggingRounds && !oppStats?.flags?.ghost) {
                this.tagRevealUntil = Math.max(this.tagRevealUntil, this.now + 1.0);
            }
            if (oppStats?.flags?.elementalImmune) return;

            const elems = stats?.flags?.elementals || {};
            const durBonus = stats?.elementalDurBonus || 0;
            const icdMult = stats?.elementalIcdMult || 1.0;
            const dotCap = stats?.dotPer5sCap ?? 15;

            if (elems.burn) {
                this.botDebuffs.burnUntil = this.now + 3.0 + durBonus;
                this.botDebuffs.burnDmgPerSec = 2;
                this.botDebuffs.antiHealUntil = this.botDebuffs.burnUntil + 5.0;
            }
            if (elems.frost && this.now >= this.botDebuffs.frostIcdUntil) {
                this.botDebuffs.frostUntil = this.now + 1.5 + durBonus;
                this.botDebuffs.frostSlowAmt = 0.12;
                this.botDebuffs.frostIcdUntil = this.now + 3.0 * icdMult;
            }
            if (elems.venom) {
                this.botDebuffs.venomUntil = this.now + 3.0 + durBonus;
                this.botDebuffs.venomStacks = Math.min(2, (this.botDebuffs.venomStacks || 0) + 1);
            }
            if (elems.shock) {
                if (this._lastHitShotId !== this._currentShotId) {
                    this._lastHitShotId = this._currentShotId;
                    this.consecutiveHits += 1;
                    if (this.consecutiveHits >= 5 && this.now >= this.botDebuffs.shockIcdUntil) {
                        this.consecutiveHits = 0;
                        this.botDebuffs.shockIcdUntil = this.now + 4.0 * icdMult;
                        const allowed = this._applyCappedDot(this.botDebuffs, 6, dotCap);
                        if (allowed > 0) engine.applySkillDamageToBot(allowed, 'SHOCK PROC');
                    }
                }
            }
            if (this.now < this.gravityRoundsUntil && this.now >= this.botDebuffs.gravityIcdUntil) {
                this.botDebuffs.gravityUntil = this.now + 1.5 + durBonus;
                this.botDebuffs.gravityIcdUntil = this.now + 5.0 * icdMult;
            }
            if (elems.prism && this.now >= this.botDebuffs.prismIcdUntil && Math.random() < 0.05) {
                this.botDebuffs.prismIcdUntil = this.now + 0.5 * icdMult;
                const roll = Math.floor(Math.random() * 4);
                if (roll === 0) {
                    const allowed = this._applyCappedDot(this.botDebuffs, 8, dotCap);
                    if (allowed > 0) engine.applySkillDamageToBot(allowed, 'PRISM BURN');
                    this.botDebuffs.antiHealUntil = this.now + 8.0;
                } else if (roll === 1) {
                    this.botDebuffs.frostUntil = this.now + 2.0 + durBonus;
                    this.botDebuffs.frostSlowAmt = 0.20;
                } else if (roll === 2) {
                    const allowed = this._applyCappedDot(this.botDebuffs, 8, dotCap);
                    if (allowed > 0) engine.applySkillDamageToBot(allowed, 'PRISM SHOCK');
                } else {
                    const allowed = this._applyCappedDot(this.botDebuffs, 8, dotCap);
                    if (allowed > 0) engine.applySkillDamageToBot(allowed, 'PRISM VENOM', { ignoreArmor: true });
                }
            }
        }

        onBotBulletHitPlayer(dmgDealt, engine, bridge, stats, oppStats) {
            if (!engine || !engine.opponentBot || dmgDealt <= 0) return;
            const bot = engine.opponentBot;
            if (oppStats?.flags?.vampirism) {
                this.healBotFromCard(bot, dmgDealt * 0.15, 'vamp', oppStats);
            }
            if (stats?.flags?.elementalImmune) return;

            const elems = oppStats?.flags?.elementals || {};
            const durBonus = oppStats?.elementalDurBonus || 0;
            const icdMult = oppStats?.elementalIcdMult || 1.0;
            const dotCap = oppStats?.dotPer5sCap ?? 15;

            if (elems.burn) {
                this.playerDebuffs.burnUntil = this.now + 3.0 + durBonus;
                this.playerDebuffs.burnDmgPerSec = 2;
                this.playerDebuffs.antiHealUntil = this.playerDebuffs.burnUntil + 5.0;
            }
            if (elems.frost && this.now >= this.playerDebuffs.frostIcdUntil) {
                this.playerDebuffs.frostUntil = this.now + 1.5 + durBonus;
                this.playerDebuffs.frostSlowAmt = 0.12;
                this.playerDebuffs.frostIcdUntil = this.now + 3.0 * icdMult;
            }
            if (elems.venom) {
                this.playerDebuffs.venomUntil = this.now + 3.0 + durBonus;
                this.playerDebuffs.venomStacks = Math.min(2, (this.playerDebuffs.venomStacks || 0) + 1);
            }
            if (elems.shock) {
                this.oppState.consecutiveHits += 1;
                if (this.oppState.consecutiveHits >= 5 && this.now >= this.playerDebuffs.shockIcdUntil) {
                    this.oppState.consecutiveHits = 0;
                    this.playerDebuffs.shockIcdUntil = this.now + 4.0 * icdMult;
                    const allowed = this._applyCappedDot(this.playerDebuffs, 6, dotCap);
                    this.hudGlitchUntil = Math.max(this.hudGlitchUntil, this.now + 0.8);
                    if (allowed > 0 && bridge && typeof bridge.damagePlayer === 'function') {
                        bridge.damagePlayer(allowed, { type: 'dot', name: bot.name, weapon: 'SHOCK ROUNDS' });
                    }
                }
            }
            if (this.now < this.oppState.gravityRoundsUntil && this.now >= this.playerDebuffs.gravityIcdUntil) {
                this.playerDebuffs.gravityUntil = this.now + 1.5 + durBonus;
                this.playerDebuffs.gravityIcdUntil = this.now + 5.0 * icdMult;
            }
            if (elems.prism && this.now >= this.playerDebuffs.prismIcdUntil && Math.random() < 0.05) {
                this.playerDebuffs.prismIcdUntil = this.now + 0.5 * icdMult;
                const roll = Math.floor(Math.random() * 4);
                if (roll === 0 || roll === 2 || roll === 3) {
                    const allowed = this._applyCappedDot(this.playerDebuffs, 8, dotCap);
                    if (roll === 0) this.playerDebuffs.antiHealUntil = this.now + 8.0;
                    if (roll === 2) this.hudGlitchUntil = Math.max(this.hudGlitchUntil, this.now + 0.8);
                    if (allowed > 0 && bridge && typeof bridge.damagePlayer === 'function') {
                        bridge.damagePlayer(allowed, { type: 'dot', ignoreArmor: roll === 3, name: bot.name, weapon: 'PRISM' });
                    }
                } else {
                    this.playerDebuffs.frostUntil = this.now + 2.0 + durBonus;
                    this.playerDebuffs.frostSlowAmt = 0.20;
                }
            }
        }

        onPlayerIncomingDamage(rawAmount, sourceInfo, bridge, stats) {
            if (rawAmount <= 0) return { finalAmount: 0, prevented: false };

            if (this.isPlayerInvulnerable() && sourceInfo?.type !== 'zone') {
                return { finalAmount: 0, prevented: true };
            }

            if (sourceInfo?.type !== 'dot') {
                this.lastDamageTakenTime = this.now;
            }

            if (sourceInfo?.type !== 'self' && sourceInfo?.type !== 'dot') {
                this.stealthCloakUntil = 0;
                this.stimUntil = 0;
                this.stimRemainingHeal = 0;
            }

            let dmg = rawAmount * (stats?.damageTakenMult || 1.0);

            if (stats?.flags?.moonGravity && bridge && bridge.isGrounded === false) {
                dmg *= 1.10;
            }

            if (this.now < this.energyShieldUntil && this.energyShieldHp > 0 && sourceInfo?.type !== 'zone' && sourceInfo?.type !== 'self' && sourceInfo?.type !== 'dot') {
                const absorbed = Math.min(this.energyShieldHp, dmg);
                this.energyShieldHp -= absorbed;
                dmg -= absorbed;
                if (this.energyShieldHp <= 0 && this.shieldMesh) {
                    this.shieldMesh.visible = false;
                }
                if (dmg <= 0) return { finalAmount: 0, prevented: true };
            }

            const curHp = typeof bridge?.getPlayerHealth === 'function' ? bridge.getPlayerHealth() : 100;
            const curArmor = typeof bridge?.getPlayerArmor === 'function' ? bridge.getPlayerArmor() : 0;
            const totalEffHp = sourceInfo?.ignoreArmor ? curHp : (curHp + curArmor);
            if (stats?.flags?.secondWind && !this.secondWindUsed && dmg >= totalEffHp && sourceInfo?.type !== 'self') {
                this.secondWindUsed = true;
                this.secondWindInvulnUntil = this.now + 1.5;
                this.secondWindSpeedUntil = this.now + 2.0;
                if (typeof bridge.setPlayerArmor === 'function') bridge.setPlayerArmor(0);
                if (typeof bridge.setPlayerHealth === 'function') bridge.setPlayerHealth(1);
                return { finalAmount: 0, prevented: true, secondWindTriggered: true };
            }

            return { finalAmount: dmg, prevented: false };
        }

        getLiveStatusBadges(stats, bridge) {
            const playerBuffs = [];
            const playerDebuffs = [];
            const botDebuffs = [];

            const armor = typeof bridge?.getPlayerArmor === 'function' ? Math.round(bridge.getPlayerArmor()) : 0;
            const maxArmor = stats?.maxArmor || 0;
            if (maxArmor > 0 || armor > 0) {
                playerBuffs.push({ id: 'armor', label: `ARMOR ${armor}/${Math.max(armor, maxArmor)}`, kind: 'armor' });
            }
            if (this.now < this.energyShieldUntil && this.energyShieldHp > 0) {
                playerBuffs.push({ id: 'shield', label: `SHIELD ${Math.round(this.energyShieldHp)}`, kind: 'shield' });
            }
            if (this.now < this.secondWindInvulnUntil) {
                playerBuffs.push({ id: 'sw_inv', label: `SECOND WIND INVULN ${(this.secondWindInvulnUntil - this.now).toFixed(1)}S`, kind: 'accent' });
            } else if (stats?.flags?.secondWind && !this.secondWindUsed) {
                playerBuffs.push({ id: 'sw_ready', label: 'SECOND WIND READY', kind: 'buff' });
            }
            if (this.devastatingShotReady) {
                playerBuffs.push({ id: 'devastating', label: 'DEVASTATING READY', kind: 'accent' });
            }
            if (this.bigBulletActive && this.bigBulletRemaining > 0) {
                playerBuffs.push({ id: 'bigbullet', label: `PIERCE x${this.bigBulletRemaining}`, kind: 'accent' });
            }
            if (this.now < this.openingRushUntil) {
                playerBuffs.push({ id: 'rush', label: `RUSH ${(this.openingRushUntil - this.now).toFixed(1)}S`, kind: 'buff' });
            }
            if (this.now < this.stealthCloakUntil) {
                playerBuffs.push({ id: 'cloak', label: `CLOAKED ${(this.stealthCloakUntil - this.now).toFixed(1)}S`, kind: 'buff' });
            }
            if (this.now < this.stimUntil) {
                playerBuffs.push({ id: 'stim', label: `STIM ${(this.stimUntil - this.now).toFixed(1)}S`, kind: 'heal' });
            }
            if (this.now < this.gravityRoundsUntil) {
                playerBuffs.push({ id: 'grav', label: `GRAV ROUNDS ${(this.gravityRoundsUntil - this.now).toFixed(1)}S`, kind: 'buff' });
            }
            if (this.bloodFrenzyActive) {
                playerBuffs.push({ id: 'frenzy', label: 'BLOOD FRENZY', kind: 'warn' });
            }

            if (this.now < this.playerDebuffs.burnUntil) playerDebuffs.push('BURN');
            else if (this.now < this.playerDebuffs.antiHealUntil) playerDebuffs.push('ANTI-HEAL');
            if (this.now < this.playerDebuffs.frostUntil) playerDebuffs.push('CRYO SLOW');
            if (this.now < this.playerDebuffs.venomUntil) playerDebuffs.push(`VENOM x${this.playerDebuffs.venomStacks || 1}`);
            if (this.now < this.playerDebuffs.gravityUntil) playerDebuffs.push('GRAVITY LOCK');
            if (this.now < this.playerDebuffs.mineSlowUntil) playerDebuffs.push('MINE SLOW');
            if (this.now < this.scrambleInvertUntil) playerDebuffs.push('SCRAMBLED');

            if (this.now < this.botDebuffs.burnUntil) botDebuffs.push('BURN');
            if (this.now < this.botDebuffs.frostUntil) botDebuffs.push('CRYO');
            if (this.now < this.botDebuffs.venomUntil) botDebuffs.push(`VENOM x${this.botDebuffs.venomStacks || 1}`);
            if (this.now < this.botDebuffs.gravityUntil) botDebuffs.push('GRAV LOCK');
            if (this.now < this.oppState.energyShieldUntil && this.oppState.energyShieldHp > 0) botDebuffs.push('SHIELD');
            if (this.now < this.oppState.stealthCloakUntil) botDebuffs.push('CLOAK');

            return { playerBuffs, playerDebuffs, botDebuffs };
        }

        // ==================== PER-FRAME TICK ====================
        update(dt, engine, bridge, stats, oppStats) {
            this.now += dt;

            for (let i = 0; i < 2; i++) {
                if (this.slotCooldowns[i] > 0) this.slotCooldowns[i] = Math.max(0, this.slotCooldowns[i] - dt);
                if (this.oppState.slotCooldowns[i] > 0) this.oppState.slotCooldowns[i] = Math.max(0, this.oppState.slotCooldowns[i] - dt);
            }

            const playerObj = bridge?.controls?.getObject?.();
            const camera = bridge?.camera;
            const bot = engine.opponentBot;

            // 1. Time Rewind ring buffers (player + opponent) + visible anchor echo
            this.rewindSampleAccum += dt;
            if (this.rewindSampleAccum >= 0.25 && playerObj) {
                this.rewindSampleAccum = 0;
                const hp = typeof bridge.getPlayerHealth === 'function' ? bridge.getPlayerHealth() : 100;
                this.rewindHistory.push({ t: this.now, pos: playerObj.position.clone(), hp });
                while (this.rewindHistory.length > 18) this.rewindHistory.shift();
            }
            const playerDeck = engine._getCompetitor?.('player')?.deck;
            const hasRewind = Boolean(window.HeroicStats?.hasCard?.(playerDeck, 'time_rewind'));
            if (hasRewind && this.rewindHistory.length > 0 && this.fxGroup) {
                const tTarget = this.now - 3.0;
                let anchor = this.rewindHistory[0];
                for (let ri = 0; ri < this.rewindHistory.length; ri++) {
                    if (this.rewindHistory[ri].t <= tTarget) anchor = this.rewindHistory[ri];
                }
                if (!this.rewindEchoMesh) {
                    this.rewindEchoMesh = new THREE.Mesh(
                        new THREE.BoxGeometry(0.8, 1.9, 0.5),
                        new THREE.MeshBasicMaterial({ color: 0x00ffc8, transparent: true, opacity: 0.24, wireframe: true, depthWrite: false })
                    );
                    this.fxGroup.add(this.rewindEchoMesh);
                }
                this.rewindEchoMesh.visible = true;
                this.rewindEchoMesh.position.set(anchor.pos.x, anchor.pos.y - 0.65, anchor.pos.z);
                this.rewindEchoMesh.rotation.y += dt * 1.6;
            } else if (this.rewindEchoMesh) {
                this.rewindEchoMesh.visible = false;
            }
            if (bot && bot.mesh && bot.health > 0) {
                this.oppState.rewindSampleAccum += dt;
                if (this.oppState.rewindSampleAccum >= 0.25) {
                    this.oppState.rewindSampleAccum = 0;
                    this.oppState.rewindHistory.push({ t: this.now, pos: bot.mesh.position.clone(), hp: bot.health });
                    while (this.oppState.rewindHistory.length > 18) this.oppState.rewindHistory.shift();
                }
            }

            // 2. Grapple Hook flight pull
            if (this.grappleActive && this.grappleTarget && playerObj) {
                const toT = this.grappleTarget.clone().sub(playerObj.position);
                const dist = toT.length();
                if (dist <= 2.2) {
                    this.grappleActive = false;
                    this.grappleTarget = null;
                } else {
                    const step = Math.min(dist, 52.0 * dt);
                    playerObj.position.addScaledVector(toT.normalize(), step);
                }
            }

            // 3. Spatial Swap delayed execution (floor-safe at both spots)
            const doSwap = (this.swapPendingUntil > 0 && this.now >= this.swapPendingUntil)
                || (this.oppState.swapPendingUntil > 0 && this.now >= this.oppState.swapPendingUntil);
            if (this.swapPendingUntil > 0 && this.now >= this.swapPendingUntil) this.swapPendingUntil = 0;
            if (this.oppState.swapPendingUntil > 0 && this.now >= this.oppState.swapPendingUntil) this.oppState.swapPendingUntil = 0;
            if (doSwap) {
                if (playerObj && bot && bot.mesh && bot.health > 0) {
                    const pPos = playerObj.position.clone();
                    const bPos = bot.mesh.position.clone();
                    const fallbackFloor = engine.getArenaFloorY();
                    const pFloor = this._sampleSurface(pPos.x, pPos.y + 0.6, pPos.z, fallbackFloor);
                    const bFloor = this._sampleSurface(bPos.x, bPos.y + 1.4, bPos.z, bPos.y);
                    playerObj.position.set(bPos.x, Math.max(fallbackFloor + 1.6, bFloor + 1.68), bPos.z);
                    bot.mesh.position.set(pPos.x, pFloor, pPos.z);
                }
            }

            // 4. Energy Shield visual follow (Player + Opponent)
            if (this.shieldMesh) {
                const up = this.now < this.energyShieldUntil && this.energyShieldHp > 0;
                this.shieldMesh.visible = up;
                if (up && playerObj && camera) {
                    const fwd = new THREE.Vector3(0, 0, -1);
                    camera.getWorldDirection(fwd);
                    fwd.y = 0;
                    if (fwd.lengthSq() > 0.001) fwd.normalize();
                    this.shieldMesh.position.copy(playerObj.position).addScaledVector(fwd, 1.55);
                    this.shieldMesh.position.y -= 0.25;
                    this.shieldMesh.lookAt(playerObj.position.x, this.shieldMesh.position.y, playerObj.position.z);
                }
            }
            if (this.oppShieldMesh) {
                const up = Boolean(bot && bot.mesh && bot.health > 0 && this.now < this.oppState.energyShieldUntil && this.oppState.energyShieldHp > 0);
                this.oppShieldMesh.visible = up;
                if (up) {
                    const yaw = bot.mesh.rotation.y || 0;
                    const fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
                    this.oppShieldMesh.position.copy(bot.mesh.position).addScaledVector(fwd, 1.1).add(new THREE.Vector3(0, 1.15, 0));
                    this.oppShieldMesh.lookAt(bot.mesh.position.x + fwd.x * 5, this.oppShieldMesh.position.y, bot.mesh.position.z + fwd.z * 5);
                }
            }

            // Opponent Stealth Cloak visual translucency on bot materials
            if (bot && bot.mesh) {
                const cloaked = this.isBotCloaked() && bot.health > 0;
                if (bot._heroicCloakedVisual !== cloaked) {
                    bot._heroicCloakedVisual = cloaked;
                    bot.mesh.traverse((o) => {
                        if (o.isMesh && o.material && !Array.isArray(o.material)) {
                            o.material.transparent = cloaked;
                            o.material.opacity = cloaked ? 0.24 : 1.0;
                            o.material.needsUpdate = true;
                        }
                    });
                }
            }

            // 5. Emergency Stim HoT (Player + Opponent)
            if (this.now < this.stimUntil && this.stimRemainingHeal > 0) {
                const tickHeal = Math.min(this.stimRemainingHeal, 14.0 * dt);
                this.stimRemainingHeal -= tickHeal;
                this.healPlayerFromCard(tickHeal, 'stim', bridge, stats);
            }
            if (bot && bot.health > 0 && this.now < this.oppState.stimUntil && this.oppState.stimRemainingHeal > 0) {
                const tickHeal = Math.min(this.oppState.stimRemainingHeal, 14.0 * dt);
                this.oppState.stimRemainingHeal -= tickHeal;
                this.healBotFromCard(bot, tickHeal, 'stim', oppStats);
            }

            // 6. Regeneration passive (Player + Opponent)
            if (stats?.flags?.regeneration && (this.now - this.lastDamageTakenTime) >= 5.0) {
                this.regenAccum += dt;
                if (this.regenAccum >= 0.5) {
                    this.regenAccum -= 0.5;
                    this.healPlayerFromCard(2.0, 'regen', bridge, stats);
                }
            }
            if (bot && bot.health > 0 && oppStats?.flags?.regeneration && (this.now - this.oppState.lastDamageTakenTime) >= 5.0) {
                this.oppState.regenAccum += dt;
                if (this.oppState.regenAccum >= 0.5) {
                    this.oppState.regenAccum -= 0.5;
                    this.healBotFromCard(bot, 2.0, 'regen', oppStats);
                }
            }

            // 7. Eternal Armor passive (+1 Armor/s after 7s out of combat)
            if (stats?.flags?.eternalArmor && (this.now - this.lastDamageTakenTime) >= 7.0) {
                this.eternalArmorAccum += dt;
                if (this.eternalArmorAccum >= 1.0) {
                    this.eternalArmorAccum -= 1.0;
                    const curA = typeof bridge?.getPlayerArmor === 'function' ? bridge.getPlayerArmor() : 0;
                    if (curA < (stats.maxArmor || 10) && typeof bridge.setPlayerArmor === 'function') {
                        bridge.setPlayerArmor(Math.min(stats.maxArmor || 10, curA + 1));
                    }
                }
            }
            if (bot && bot.health > 0 && oppStats?.flags?.eternalArmor && (this.now - this.oppState.lastDamageTakenTime) >= 7.0) {
                this.oppState.eternalArmorAccum += dt;
                if (this.oppState.eternalArmorAccum >= 1.0) {
                    this.oppState.eternalArmorAccum -= 1.0;
                    const maxA = oppStats.maxArmor || 10;
                    if ((bot.heroicArmor || 0) < maxA) {
                        bot.heroicArmor = Math.min(maxA, (bot.heroicArmor || 0) + 1);
                    }
                }
            }

            // 8. Blood Frenzy HP drain (Player + Opponent)
            if (this.bloodFrenzyActive) {
                this.bloodFrenzyAccum += dt;
                if (this.bloodFrenzyAccum >= 0.5) {
                    this.bloodFrenzyAccum -= 0.5;
                    const curHp = typeof bridge?.getPlayerHealth === 'function' ? bridge.getPlayerHealth() : 100;
                    if (curHp > 10 && typeof bridge.setPlayerHealth === 'function') {
                        bridge.setPlayerHealth(Math.max(10, curHp - 1));
                    }
                }
            }
            if (bot && bot.health > 10 && this.oppState.bloodFrenzyActive) {
                this.oppState.bloodFrenzyAccum += dt;
                if (this.oppState.bloodFrenzyAccum >= 0.5) {
                    this.oppState.bloodFrenzyAccum -= 0.5;
                    bot.health = Math.max(10, bot.health - 1);
                }
            }

            // 9. Proximity Mines trigger & translucent pulse (Player mines vs Bot, Bot mines vs Player)
            for (let i = this.mines.length - 1; i >= 0; i--) {
                const m = this.mines[i];
                if (!m.active) continue;
                if (m.mesh?.material) m.mesh.material.opacity = 0.10 + 0.04 * Math.sin(this.now * 6.5);
                if (this.now < m.armedAt) continue;
                if (bot && bot.mesh && bot.health > 0) {
                    const hd = Math.hypot(bot.mesh.position.x - m.pos.x, bot.mesh.position.z - m.pos.z);
                    if (hd <= 5.2 && Math.abs(bot.mesh.position.y - m.pos.y) <= 2.6) {
                        m.active = false;
                        if (m.mesh && this.fxGroup) this.fxGroup.remove(m.mesh);
                        this._spawnRingPulse(this.fxGroup, m.pos, 0xff5a5a, 6.5, 0.4);
                        engine.applySkillDamageToBot(30, 'PROXIMITY MINE');
                        if (!oppStats?.flags?.elementalImmune) {
                            this.botDebuffs.mineSlowUntil = this.now + 2.0;
                        }
                        this.mines.splice(i, 1);
                    }
                }
            }
            for (let i = this.oppMines.length - 1; i >= 0; i--) {
                const m = this.oppMines[i];
                if (!m.active) continue;
                if (m.mesh?.material) m.mesh.material.opacity = 0.10 + 0.04 * Math.sin(this.now * 6.5);
                if (this.now < m.armedAt) continue;
                if (playerObj && bridge && typeof bridge.damagePlayer === 'function') {
                    const hd = Math.hypot(playerObj.position.x - m.pos.x, playerObj.position.z - m.pos.z);
                    if (hd <= 8.5 && hd > 5.2 && (this.now - (m._lastBeepAt || -99)) >= 0.65) {
                        m._lastBeepAt = this.now;
                        if (window.HeroicOverlay && typeof window.HeroicOverlay.playPing === 'function') {
                            window.HeroicOverlay.playPing();
                        }
                    }
                    if (hd <= 5.2 && Math.abs(playerObj.position.y - m.pos.y) <= 3.0) {
                        m.active = false;
                        if (m.mesh && this.fxGroup) this.fxGroup.remove(m.mesh);
                        this._spawnRingPulse(this.fxGroup, m.pos, 0xff8844, 6.5, 0.4);
                        bridge.damagePlayer(30, { name: bot?.name || 'OPPONENT', weapon: 'PROXIMITY MINE', x: m.pos.x, z: m.pos.z });
                        if (!stats?.flags?.elementalImmune) {
                            this.playerDebuffs.mineSlowUntil = this.now + 2.0;
                        }
                        this.oppMines.splice(i, 1);
                    }
                }
            }

            // 10. Holo Decoys runner update (follow floor, stop on wall collision)
            const bounds = engine.getActiveArenaBounds();
            for (let i = this.decoys.length - 1; i >= 0; i--) {
                const d = this.decoys[i];
                d.ttl -= dt;
                if (!d.stopped) {
                    const wallBlocked = Boolean(window.HeroicArenas?.isHorizontalBlocked?.(d.mesh.position, d.dir, 1.15));
                    if (wallBlocked) {
                        d.stopped = true;
                    } else {
                        d.mesh.position.addScaledVector(d.dir, 11.0 * dt);
                    }
                }
                if (bounds) {
                    d.mesh.position.x = Math.max(bounds.minX, Math.min(bounds.maxX, d.mesh.position.x));
                    d.mesh.position.z = Math.max(bounds.minZ, Math.min(bounds.maxZ, d.mesh.position.z));
                }
                const fy = this._sampleSurface(d.mesh.position.x, d.mesh.position.y + 1.2, d.mesh.position.z, d.mesh.position.y - 1.1);
                d.mesh.position.y = fy + 1.1;
                if (d.ttl <= 0) {
                    if (this.fxGroup) this.fxGroup.remove(d.mesh);
                    this.decoys.splice(i, 1);
                }
            }

            // 11. Smokes & Scramble Zones lifetime
            for (let i = this.smokes.length - 1; i >= 0; i--) {
                this.smokes[i].ttl -= dt;
                if (this.smokes[i].ttl <= 0) this.smokes.splice(i, 1);
            }
            for (let i = this.scrambleZones.length - 1; i >= 0; i--) {
                const z = this.scrambleZones[i];
                z.ttl -= dt;
                if (z.target === 'player') {
                    if (playerObj && playerObj.position.distanceTo(z.pos) <= z.radius) {
                        this.scrambleInvertUntil = Math.max(this.scrambleInvertUntil, this.now + 0.45);
                    }
                } else {
                    if (bot && bot.mesh && bot.mesh.position.distanceTo(z.pos) <= z.radius) {
                        this.botBlindUntil = Math.max(this.botBlindUntil, this.now + 0.4);
                    }
                }
                if (z.ttl <= 0) this.scrambleZones.splice(i, 1);
            }

            // 12A. Opponent Bot Elemental DoTs (Burn & Venom, capped at 15 dmg / 5s)
            if (bot && bot.health > 0) {
                const dotCap = stats?.dotPer5sCap ?? 15;
                if (this.now < this.botDebuffs.burnUntil) {
                    this.botDebuffs.burnAccum += dt;
                    if (this.botDebuffs.burnAccum >= 1.0) {
                        this.botDebuffs.burnAccum -= 1.0;
                        const dmg = this._applyCappedDot(this.botDebuffs, this.botDebuffs.burnDmgPerSec || 2, dotCap);
                        if (dmg > 0) engine.applySkillDamageToBot(dmg, 'BURN');
                    }
                }
                if (this.now < this.botDebuffs.venomUntil) {
                    this.botDebuffs.venomAccum += dt;
                    if (this.botDebuffs.venomAccum >= 1.0) {
                        this.botDebuffs.venomAccum -= 1.0;
                        const dmg = this._applyCappedDot(this.botDebuffs, 2 * (this.botDebuffs.venomStacks || 1), dotCap);
                        if (dmg > 0) engine.applySkillDamageToBot(dmg, 'VENOM', { ignoreArmor: true });
                    }
                } else {
                    this.botDebuffs.venomStacks = 0;
                }
            }

            // 12B. Player Elemental DoTs (Burn & Venom, capped at 15 dmg / 5s)
            if (!stats?.flags?.elementalImmune && bridge && typeof bridge.damagePlayer === 'function') {
                const dotCap = oppStats?.dotPer5sCap ?? 15;
                if (this.now < this.playerDebuffs.burnUntil) {
                    this.playerDebuffs.burnAccum += dt;
                    if (this.playerDebuffs.burnAccum >= 1.0) {
                        this.playerDebuffs.burnAccum -= 1.0;
                        const dmg = this._applyCappedDot(this.playerDebuffs, this.playerDebuffs.burnDmgPerSec || 2, dotCap);
                        if (dmg > 0) bridge.damagePlayer(dmg, { type: 'dot', name: bot?.name || 'OPPONENT', weapon: 'BURN' });
                    }
                }
                if (this.now < this.playerDebuffs.venomUntil) {
                    this.playerDebuffs.venomAccum += dt;
                    if (this.playerDebuffs.venomAccum >= 1.0) {
                        this.playerDebuffs.venomAccum -= 1.0;
                        const dmg = this._applyCappedDot(this.playerDebuffs, 2 * (this.playerDebuffs.venomStacks || 1), dotCap);
                        if (dmg > 0) bridge.damagePlayer(dmg, { type: 'dot', ignoreArmor: true, name: bot?.name || 'OPPONENT', weapon: 'VENOM' });
                    }
                } else {
                    this.playerDebuffs.venomStacks = 0;
                }
            }

            // 13. Sonar / Tagging wallhack beacon above bot
            if (bot && bot.mesh && bot.health > 0 && this.isBotRevealed() && !oppStats?.flags?.ghost) {
                const fxGroup = this._ensureFxGroup(bridge?.scene);
                if (fxGroup && !this.wallhackMarker) {
                    const mat = new THREE.MeshBasicMaterial({ color: 0xff5a5a, wireframe: true, depthTest: false, transparent: true, opacity: 0.85 });
                    this.wallhackMarker = new THREE.Mesh(new THREE.BoxGeometry(0.95, 2.0, 0.95), mat);
                    this.wallhackMarker.renderOrder = 999;
                    fxGroup.add(this.wallhackMarker);
                }
                if (this.wallhackMarker) {
                    this.wallhackMarker.visible = true;
                    this.wallhackMarker.position.set(bot.mesh.position.x, bot.mesh.position.y + 1.0, bot.mesh.position.z);
                }
            } else if (this.wallhackMarker) {
                this.wallhackMarker.visible = false;
            }

            // 14. Generic temporary FX meshes
            for (let i = this.fxItems.length - 1; i >= 0; i--) {
                const item = this.fxItems[i];
                item.ttl -= dt;
                if (typeof item.update === 'function') item.update(dt, item);
                if (item.ttl <= 0) {
                    if (item.mesh && this.fxGroup) this.fxGroup.remove(item.mesh);
                    this.fxItems.splice(i, 1);
                }
            }
        }
    }

    window.HeroicSkills = new HeroicSkillRuntime();
})();
