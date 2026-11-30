import { getGamemodeById } from './modes.js';
import { emitHF, hfState } from './store.js';

function normDeg(deg) {
    let d = deg % 360;
    if (d < 0) d += 360;
    return d;
}

function computeDamageSourceInfo(source) {
    if (!source) return null;
    if (source.isZone || source.isFallDamage || source.type === 'fall' || source.type === 'dot' || source.type === 'zone') {
        return null;
    }
    if (typeof source.angleDeg === 'number' && Number.isFinite(source.angleDeg)) {
        return { angleDeg: source.angleDeg, worldX: null, worldZ: null };
    }
    const pos = source.mesh?.position || source.bot?.mesh?.position || source.pos || source;
    const yawObj = typeof window !== 'undefined' ? window.yawObject : null;
    if (pos && typeof pos.x === 'number' && typeof pos.z === 'number' &&
        Number.isFinite(pos.x) && Number.isFinite(pos.z) && yawObj && yawObj.position) {
        const dx = pos.x - yawObj.position.x;
        const dz = pos.z - yawObj.position.z;
        const srcBearing = Math.atan2(dx, -dz);
        const yaw = yawObj.rotation?.y || 0;
        const forwardBearing = Math.atan2(-Math.sin(yaw), -Math.cos(yaw));
        let rel = srcBearing - forwardBearing;
        while (rel > Math.PI) rel -= Math.PI * 2;
        while (rel < -Math.PI) rel += Math.PI * 2;
        return { angleDeg: (rel * 180) / Math.PI, worldX: pos.x, worldZ: pos.z };
    }
    return null;
}

export function createEngineBridge(store) {
    const hfDrivers = new Set();
    let rafId = null;
    let lastRaf = 0;
    let lastSync = 0;
    let kfSeq = 1;
    let lastMenuScaleApplied = null;
    let bodySyncState = { hudVisible: null, hudPreview: null, skipLoader: null, v2Menus: false };
    let prevLiveDead = false;
    let prevPlayerDeployed = false;
    let prevPointerLocked = false;
    let suppressPauseUntil = 0;
    const NON_PLAYING_SCREENS = new Set([
        'menu', 'modeSelect', 'queue', 'rooms', 'results',
        'shop', 'profile', 'ranked', 'battlePass'
    ]);

    function syncBodyClasses(s) {
        if (typeof document === 'undefined' || !document.body) return;
        if (!bodySyncState.v2Menus) {
            bodySyncState.v2Menus = true;
            document.body.classList.add('ui-v2-menus');
        }
        if (bodySyncState.hudVisible !== s.hudVisible) {
            bodySyncState.hudVisible = s.hudVisible;
            document.body.classList.toggle('ui-v2-hud', Boolean(s.hudVisible));
        }
        if (bodySyncState.hudPreview !== s.hudPreview) {
            bodySyncState.hudPreview = s.hudPreview;
            document.body.classList.toggle('ui-hud-preview', Boolean(s.hudPreview));
        }
        const wantSkip = Boolean(s.skipLoader || s.hudPreview);
        if (bodySyncState.skipLoader !== wantSkip) {
            bodySyncState.skipLoader = wantSkip;
            document.body.classList.toggle('ui-skip-loader', wantSkip);
        }
    }

    function applyMenuResolution(isMenuOpen) {
        if (lastMenuScaleApplied === Boolean(isMenuOpen)) return;
        lastMenuScaleApplied = Boolean(isMenuOpen);
        const renderer = typeof window !== 'undefined' ? window.BRBridge?.renderer : null;
        if (!renderer) return;
        const rq = typeof window !== 'undefined' ? window.__renderQuality : null;
        const base = rq ? rq.base : Math.min(window.devicePixelRatio || 1, 1.5);
        const liveScale = rq ? rq.scale : 0.92;
        const targetPr = isMenuOpen
            ? Math.max(0.5, base * 0.62)
            : Math.max(0.5, base * liveScale);
        try {
            renderer.setPixelRatio(targetPr);
            renderer.setSize(window.innerWidth, window.innerHeight, false);
        } catch {
            /* ignore if canvas resized concurrently */
        }
    }

    function applySettingsToEngine(settings) {
        if (!settings || typeof window === 'undefined') return;
        if (window.gameSettings) {
            window.gameSettings.fov = settings.fov;
            window.gameSettings.sensitivity = settings.sensitivity;
            window.gameSettings.volume = settings.masterVolume;
            window.gameSettings.sfxVolume = settings.sfxVolume;
            window.gameSettings.renderDistance = settings.renderDistance;
        }
        if (typeof window.setMasterVolume === 'function') {
            try { window.setMasterVolume(settings.masterVolume); } catch { /* ignore */ }
        }
        if (typeof window.setSfxVolume === 'function') {
            try { window.setSfxVolume(settings.sfxVolume); } catch { /* ignore */ }
        }
        if (typeof window.applyRenderDistance === 'function') {
            try { window.applyRenderDistance(settings.renderDistance); } catch { /* ignore */ }
        } else if (window.camera && typeof window.camera.updateProjectionMatrix === 'function') {
            window.camera.fov = settings.fov;
            window.camera.far = settings.renderDistance || 260;
            window.camera.updateProjectionMatrix();
        }
        if (window.camera && typeof window.camera.updateProjectionMatrix === 'function') {
            window.camera.fov = settings.fov;
            window.camera.updateProjectionMatrix();
        }
        if (window.gunCamera && typeof window.gunCamera.updateProjectionMatrix === 'function') {
            window.gunCamera.fov = settings.fov;
            window.gunCamera.updateProjectionMatrix();
        }
        const overlay = document.getElementById('ui-root-overlay');
        if (overlay) {
            overlay.classList.toggle('ui-reduced-motion', Boolean(settings.reducedMotion));
        }
    }

    function releasePointerLock() {
        suppressPauseUntil = performance.now() + 400;
        try {
            const el = document.pointerLockElement || document.mozPointerLockElement || document.webkitPointerLockElement;
            if (el && typeof document.exitPointerLock === 'function') {
                document.exitPointerLock();
            }
        } catch {
            /* ignore */
        }
    }

    function enterMatch() {
        const s = store.getState();
        store.setState({
            queue: { ...s.queue, active: false, elapsedSeconds: 0 },
            killFeed: [],
            killStreak: 0,
            interactionPrompt: null
        });
        store.setScreen('playing');
        applyMenuResolution(false);

        const mode = s.mode || 'tdm';
        const brBridge = typeof window !== 'undefined' ? window.BRBridge : null;

        if (mode === 'heroic' && typeof window !== 'undefined' && window.Heroic && typeof window.Heroic.startMatch === 'function') {
            if (window.BR && typeof window.BR.teardownForTransition === 'function') {
                try { window.BR.teardownForTransition(); } catch { /* ignore */ }
            }
            window.Heroic.startMatch();
            return;
        }

        if (!brBridge || !brBridge.controls) return;

        if (mode === 'br') {
            if (window.Heroic && window.Heroic.active && typeof window.Heroic.exitMatch === 'function') {
                try { window.Heroic.exitMatch(false); } catch { /* ignore */ }
            }
            if (typeof window.setGameMode === 'function') {
                window.setGameMode('BATTLE_ROYALE', { skipMapLoad: true });
            }
            if (window.BR) window.BR.intentDeploy = true;
            const startBR = () => {
                if (window.BR && typeof window.BR.startMatch === 'function') {
                    window.BR.startMatch();
                } else {
                    const playBtn = document.getElementById('btn-play');
                    if (playBtn) { try { playBtn.click(); } catch { /* ignore */ } }
                }
            };
            if (window.currentMapKey !== 'citymap' && typeof window.loadMap === 'function') {
                store.setState({ statusBanner: { text: 'LOADING CITY MAP...', accent: true, ts: Date.now() } });
                window.loadMap('citymap', () => {
                    store.setState({ statusBanner: null });
                    if (store.getState().screen === 'playing') startBR();
                });
            } else {
                startBR();
            }
            return;
        }

        // Standard TDM / FFA live deployment via BRBridge.deployStandardMatch
        if (typeof brBridge.deployStandardMatch === 'function') {
            const modeMeta = getGamemodeById(mode);
            const fallbackMaps = (modeMeta?.featuredMaps || []).map((m) => m.id);
            const selectedPool = Array.isArray(s.selectedMapsByMode?.[mode]) && s.selectedMapsByMode[mode].length > 0
                ? s.selectedMapsByMode[mode]
                : fallbackMaps;
            const chosenMap = selectedPool.length > 0
                ? selectedPool[Math.floor(Math.random() * selectedPool.length)]
                : (mode === 'ffa' ? 'kitchen' : 'resoforge');

            if (window.currentMapKey !== chosenMap || !window.mapReady) {
                const mapLabel = (modeMeta?.featuredMaps || []).find((m) => m.id === chosenMap)?.name || chosenMap.toUpperCase();
                store.setState({ statusBanner: { text: `LOADING ${mapLabel}...`, accent: true, ts: Date.now() } });
            }
            brBridge.deployStandardMatch({ mode, mapId: chosenMap });
            return;
        }

        if (brBridge.controls && !brBridge.controls.isLocked) {
            try { brBridge.controls.lock(); } catch { /* ignore */ }
        }
    }

    function leaveMatch(nextScreen = 'menu') {
        releasePointerLock();
        const brBridge = typeof window !== 'undefined' ? window.BRBridge : null;
        if (brBridge && typeof brBridge.exitStandardMatch === 'function') {
            try { brBridge.exitStandardMatch(); } catch { /* ignore */ }
        } else if (typeof window !== 'undefined' && window.Heroic && window.Heroic.active && typeof window.Heroic.exitMatch === 'function') {
            try { window.Heroic.exitMatch(false); } catch { /* ignore */ }
        }
        prevLiveDead = false;
        prevPlayerDeployed = false;
        store.setState({ statusBanner: null, hudVisible: false });
        store.setScreen(nextScreen);
    }

    function resumeMatch() {
        suppressPauseUntil = performance.now() + 400;
        store.setScreen('playing');
        applyMenuResolution(false);
        const heroicCursorFree = Boolean(
            typeof window !== 'undefined'
            && window.Heroic
            && window.Heroic.active
            && window.Heroic.isCursorFree?.()
        );
        if (heroicCursorFree) {
            releasePointerLock();
            return;
        }
        if (typeof window !== 'undefined' && window.BR && window.BR.active && typeof window.BR.closePause === 'function') {
            try { window.BR.closePause(true); } catch { /* ignore */ }
            return;
        }
        const controls = typeof window !== 'undefined' ? window.BRBridge?.controls : null;
        if (controls && typeof controls.lock === 'function' && window.BRBridge?.playerHasDeployed) {
            try { controls.lock(); } catch { /* ignore */ }
        }
    }

    function onDocPointerLockChange() {
        const locked = Boolean(
            document.pointerLockElement
            || document.mozPointerLockElement
            || document.webkitPointerLockElement
        );
        const wasLocked = prevPointerLocked;
        prevPointerLocked = locked;
        store.setState({ pointerLocked: locked });
        if (wasLocked && !locked) {
            if (performance.now() < suppressPauseUntil) return;
            const s = store.getState();
            const isDeadLive = Boolean(
                typeof window !== 'undefined'
                && window.BRBridge
                && (window.BRBridge.isDead || (typeof window.BRBridge.health === 'number' && window.BRBridge.health <= 0))
            );
            const isBrLive = Boolean(typeof window !== 'undefined' && window.BR && window.BR.active);
            const isPostMatchLive = Boolean(typeof window !== 'undefined' && window.PostMatch && window.PostMatch.active);
            const isGunGameEnded = Boolean(typeof window !== 'undefined' && window.GunGame && window.GunGame.matchEnded);
            const inHeroicUiPhase = Boolean(
                typeof window !== 'undefined'
                && window.Heroic
                && window.Heroic.active
                && (window.Heroic.isCursorFree?.() || window.Heroic.isMovementLocked?.() || window.Heroic.pendingTradeCheck)
            );
            if (s.screen === 'playing' && !s.hudPreview && !isDeadLive && !isBrLive && !isPostMatchLive && !isGunGameEnded && !inHeroicUiPhase && window.BRBridge?.playerHasDeployed) {
                store.setScreen('paused');
            }
        }
    }

    function emit(eventName, payload = {}) {
        if (eventName === 'hitmarker') {
            const kind = payload.isHeadshot ? 'headshot' : (payload.isKill ? 'kill' : (payload.kind || 'normal'));
            hfState.hitMarker.kind = kind;
            hfState.hitMarker.intensity = 1.0;
            emitHF('hitmarker', hfState.hitMarker);
            return;
        }
        if (eventName === 'damage') {
            const info = computeDamageSourceInfo(payload.source || payload);
            if (!info) return;
            const dmgAmt = Math.max(1, Number(payload.amount) || 15);
            hfState.damageDir.angleDeg = info.angleDeg;
            hfState.damageDir.intensity = 1.0;
            if (!Array.isArray(hfState.damageArcs)) hfState.damageArcs = [];
            const existing = hfState.damageArcs.find((a) => Math.abs(a.angleDeg - info.angleDeg) < 22);
            if (existing) {
                existing.angleDeg = info.angleDeg;
                existing.worldX = info.worldX;
                existing.worldZ = info.worldZ;
                existing.intensity = 1.0;
                existing.amount = Math.max(existing.amount || 0, dmgAmt);
            } else {
                if (hfState.damageArcs.length >= 4) hfState.damageArcs.shift();
                hfState.damageArcs.push({
                    angleDeg: info.angleDeg,
                    worldX: info.worldX,
                    worldZ: info.worldZ,
                    intensity: 1.0,
                    amount: dmgAmt
                });
            }
            emitHF('damage', hfState.damageDir);
            return;
        }
        if (eventName === 'killfeed') {
            const now = Date.now();
            const killer = String(payload.killer || 'SYSTEM');
            const weapon = payload.weapon ? String(payload.weapon) : '';
            const victim = payload.victim ? String(payload.victim) : '';
            const opts = payload.opts || {};
            const myMpName = (typeof window !== 'undefined' && window.MP && window.MP.myName) ? String(window.MP.myName) : null;
            const isLocalKiller = killer === 'OPERATIVE' || killer === 'YOU' || killer === 'PHANTOM-1' || (myMpName && killer === myMpName) || Boolean(opts.isSelf);
            const entry = {
                id: `kf-live-${now}-${kfSeq++}`,
                killer,
                weapon,
                victim,
                headshot: Boolean(opts.isHeadshot),
                isSelf: isLocalKiller,
                ts: now
            };
            store.setState((s) => ({
                killFeed: [entry, ...s.killFeed].slice(0, 5)
            }));
        }
    }

    function registerHFDriver(fn) {
        hfDrivers.add(fn);
        return () => hfDrivers.delete(fn);
    }

    function syncLiveLowFreq() {
        const s = store.getState();
        syncBodyClasses(s);

        if (s.hudPreview) return;
        const brBridge = typeof window !== 'undefined' ? window.BRBridge : null;
        const isHeroicLive = Boolean(typeof window !== 'undefined' && window.Heroic && window.Heroic.active);
        const isBrLive = Boolean(typeof window !== 'undefined' && window.BR && window.BR.active);
        const isPostMatchActive = Boolean(typeof window !== 'undefined' && window.PostMatch && window.PostMatch.active);
        const isBrEnded = Boolean(isBrLive && (window.BR.state === 'ENDED' || window.BR.ui?.endOpen));
        const isGunGame = Boolean(typeof window !== 'undefined' && window.GunGame && (window.GunGame.active || window.GunGame.enabled));
        const liveDeployed = Boolean(brBridge && (brBridge.playerHasDeployed || (isBrLive && !isBrEnded)));

        if (!liveDeployed) {
            prevPlayerDeployed = false;
            prevLiveDead = false;
            if (s.hudVisible) {
                store.setState({ hudVisible: false });
            }
            return;
        }

        const isDeadLive = Boolean(brBridge.isDead);
        const engineMode = isHeroicLive
            ? 'heroic'
            : (isBrLive ? 'br' : (isGunGame ? 'gungame' : (window.currentV2SubMode === 'ffa' ? 'ffa' : (s.mode === 'ranked' ? 'ranked' : 'tdm'))));

        const freshDeploy = !prevPlayerDeployed;
        prevPlayerDeployed = true;

        if (!isPostMatchActive && !isBrEnded && (freshDeploy || NON_PLAYING_SCREENS.has(s.screen))) {
            if (s.screen !== 'playing') {
                store.setScreen('playing');
                applyMenuResolution(false);
            }
        }

        const curScreen = store.getState().screen;
        if (!isHeroicLive && !isBrLive && !isPostMatchActive) {
            if (isDeadLive && !prevLiveDead && (curScreen === 'playing' || curScreen === 'paused')) {
                prevLiveDead = true;
                store.setScreen('dead');
                releasePointerLock();
            } else if (!isDeadLive && prevLiveDead && curScreen === 'dead') {
                prevLiveDead = false;
                store.setScreen('playing');
            } else {
                prevLiveDead = isDeadLive;
            }
        } else {
            prevLiveDead = isDeadLive;
            if ((isBrLive || isPostMatchActive || isHeroicLive) && curScreen === 'dead') {
                store.setScreen('playing');
            }
            if (isPostMatchActive && curScreen === 'paused') {
                store.setScreen('playing');
            }
        }

        const screenAfter = store.getState().screen;
        const heroicPhase = isHeroicLive ? window.Heroic.state?.phase : '';
        const isHeroicCombatHud = isHeroicLive
            && (heroicPhase === 'COMBAT' || heroicPhase === 'OVERTIME' || heroicPhase === 'FINAL_COLLAPSE')
            && !window.Heroic.state?.playerMatch?.isBye;
        const nextHudVisible = Boolean(
            liveDeployed
            && !isDeadLive
            && !isPostMatchActive
            && !isBrEnded
            && (!isHeroicLive || isHeroicCombatHud)
            && (screenAfter === 'playing' || screenAfter === 'paused')
        );
        const nextLocked = Boolean(brBridge.controls && brBridge.controls.isLocked);
        const rawWeaponName = brBridge.currentWeaponName || brBridge.currentWeaponKey;
        const weaponKey = rawWeaponName ? String(rawWeaponName).toUpperCase() : s.weaponName;
        const nextFireMode = brBridge.currentFireMode
            ? String(brBridge.currentFireMode).toUpperCase()
            : ((typeof window !== 'undefined' && brBridge.currentWeaponKey && window.WEAPONS?.[brBridge.currentWeaponKey]?.availableModes?.[0])
                ? String(window.WEAPONS[brBridge.currentWeaponKey].availableModes[0]).toUpperCase()
                : s.fireMode);
        const nextMaxAmmo = typeof brBridge.maxAmmo === 'number' && brBridge.maxAmmo > 0 ? brBridge.maxAmmo : s.maxAmmo;
        const nextHealth = typeof brBridge.health === 'number' ? Math.max(0, Math.round(brBridge.health)) : s.health;
        const heroicStats = isHeroicLive && typeof window.Heroic.getPlayerStats === 'function' ? window.Heroic.getPlayerStats() : null;
        const nextMaxHealth = heroicStats ? heroicStats.maxHp : (typeof brBridge.maxPlayerHealth === 'number' ? brBridge.maxPlayerHealth : s.maxHealth);
        const nextArmor = isHeroicLive && typeof brBridge.getPlayerArmor === 'function' ? Math.max(0, Math.round(brBridge.getPlayerArmor())) : s.armor;
        const nextAmmo = typeof brBridge.ammoClip === 'number' ? Math.max(0, brBridge.ammoClip) : s.ammo;
        const nextReserve = typeof brBridge.ammoReserve === 'number' ? Math.max(0, brBridge.ammoReserve) : s.reserve;
        const nextReload = Boolean(brBridge.isReloading);
        const nextADS = Boolean(brBridge.isADS);

        const patch = {};
        if (s.mode !== engineMode) patch.mode = engineMode;
        const effectiveMode = patch.mode || s.mode;
        if (s.hudVisible !== nextHudVisible) patch.hudVisible = nextHudVisible;
        if (s.pointerLocked !== nextLocked) patch.pointerLocked = nextLocked;
        if (s.health !== nextHealth) patch.health = nextHealth;
        if (s.maxHealth !== nextMaxHealth) patch.maxHealth = nextMaxHealth;
        if (isHeroicLive && s.armor !== nextArmor) patch.armor = nextArmor;
        if (s.ammo !== nextAmmo) patch.ammo = nextAmmo;
        if (s.maxAmmo !== nextMaxAmmo) patch.maxAmmo = nextMaxAmmo;
        if (s.reserve !== nextReserve) patch.reserve = nextReserve;
        if (s.weaponName !== weaponKey) patch.weaponName = weaponKey;
        if (s.fireMode !== nextFireMode) patch.fireMode = nextFireMode;
        if (s.isReloading !== nextReload) patch.isReloading = nextReload;
        if (s.isADS !== nextADS) patch.isADS = nextADS;
        if (s.statusBanner && brBridge.playerHasDeployed && /^LOADING /i.test(s.statusBanner.text || '')) {
            patch.statusBanner = null;
        }
        if (Array.isArray(s.killFeed) && s.killFeed.length > 0) {
            const cutoff = Date.now() - 7500;
            const freshFeed = s.killFeed.filter((kf) => (kf.ts || 0) >= cutoff);
            if (freshFeed.length !== s.killFeed.length) {
                patch.killFeed = freshFeed;
            }
        }
        if (typeof brBridge.killStreak === 'number' && s.killStreak !== brBridge.killStreak) {
            patch.killStreak = brBridge.killStreak;
        }
        if (typeof brBridge.getUtilitySummary === 'function') {
            const nextUtils = brBridge.getUtilitySummary();
            const curUtils = s.utilities;
            const utilsChanged = !Array.isArray(curUtils)
                || curUtils.length !== nextUtils.length
                || nextUtils.some((u, i) => {
                    const prevU = curUtils[i];
                    return !prevU
                        || prevU.id !== u.id
                        || prevU.key !== u.key
                        || prevU.count !== u.count
                        || prevU.active !== u.active
                        || Math.abs((prevU.cooldownRatio || 0) - (u.cooldownRatio || 0)) > 0.02;
                });
            if (utilsChanged) patch.utilities = nextUtils;
        }

        // Sync live TDM / FFA / Ranked / GunGame scores, timer, and scoreboard from engine
        if (!isHeroicLive && (effectiveMode === 'tdm' || effectiveMode === 'ffa' || effectiveMode === 'ranked' || effectiveMode === 'gungame')) {
            const nextTimer = Math.max(0, Math.floor(brBridge.matchTimeSeconds || 0));
            if (s.timerSeconds !== nextTimer) patch.timerSeconds = nextTimer;

            const activeBots = Array.isArray(brBridge.bots)
                ? brBridge.bots.filter((b) => b && !b.brMode && (b.isRemote || brBridge.botsEnabled))
                : [];
            const myKills = brBridge.killCount || 0;
            const myDeaths = brBridge.deathCount || 0;
            const myScore = brBridge.playerScore || myKills * 100;
            const playerName = s.playerProfile?.name || 'OPERATIVE';

            if (effectiveMode === 'tdm' || effectiveMode === 'ranked') {
                const nextA = brBridge.teamScorePhantoms || 0;
                const nextB = brBridge.teamScoreGhosts || 0;
                const target = brBridge.maxTeamTickets || 1000;
                const curTdm = s.modeData?.tdm || {};
                if (curTdm.scoreAlpha !== nextA || curTdm.scoreBravo !== nextB || curTdm.targetScore !== target) {
                    patch.modeData = {
                        ...s.modeData,
                        tdm: { ...curTdm, scoreAlpha: nextA, scoreBravo: nextB, targetScore: target }
                    };
                }
            } else if (effectiveMode === 'ffa' || effectiveMode === 'gungame') {
                const ggActive = Boolean(typeof window !== 'undefined' && window.GunGame && window.GunGame.active);
                let leaderName = playerName;
                const myScoreVal = ggActive ? ((window.GunGame.tier || 0) + 1) : myKills;
                let leaderKills = myScoreVal;
                let higherCount = 0;
                activeBots.forEach((b) => {
                    const bk = ggActive ? ((b.ggTier || 0) + 1) : (b.kills || 0);
                    if (bk > leaderKills) {
                        leaderKills = bk;
                        leaderName = String(b.name || 'BOT').toUpperCase();
                    }
                    if (bk > myScoreVal) higherCount++;
                });
                const nextRank = 1 + higherCount;
                const nextTotal = Math.max(1, 1 + activeBots.length);
                const scoreCap = ggActive ? (window.GunGame.maxTier || 32) : undefined;
                const nextKey = ggActive && typeof window.GunGame.getNextWeaponKey === 'function'
                    ? window.GunGame.getNextWeaponKey()
                    : null;
                const nextWeapon = ggActive
                    ? (nextKey
                        ? (typeof window.GunGame.getShortName === 'function' ? window.GunGame.getShortName(nextKey) : String(nextKey).toUpperCase())
                        : 'FINAL')
                    : undefined;
                const curFfa = s.modeData?.ffa || {};
                if (curFfa.myKills !== myScoreVal || curFfa.rank !== nextRank || curFfa.totalPlayers !== nextTotal || curFfa.leaderName !== leaderName || curFfa.leaderKills !== leaderKills || curFfa.scoreCap !== scoreCap || curFfa.nextWeapon !== nextWeapon) {
                    patch.modeData = {
                        ...s.modeData,
                        ffa: { ...curFfa, myKills: myScoreVal, rank: nextRank, totalPlayers: nextTotal, leaderName, leaderKills, scoreCap, nextWeapon }
                    };
                }
            }

            if (s.scoreboardOpen) {
                const rows = [
                    { id: 'self', name: playerName, team: 'alpha', kills: myKills, deaths: myDeaths, assists: 0, score: myScore, ping: 12, isSelf: true, alive: !isDeadLive }
                ];
                activeBots.forEach((b, idx) => {
                    rows.push({
                        id: `bot-${idx}-${b.name || idx}`,
                        name: String(b.name || `BOT ${idx + 1}`).toUpperCase(),
                        team: 'bravo',
                        kills: b.kills || 0,
                        deaths: b.deaths || 0,
                        assists: 0,
                        score: b.score || (b.kills || 0) * 100,
                        ping: b.isRemote ? 28 : 0,
                        isSelf: false,
                        alive: b.state !== 'RAGDOLL' && !b.ragdolling
                    });
                });
                patch.scoreboard = rows;
            }
        }

        if (Object.keys(patch).length > 0) {
            store.setState(patch);
        }
    }

    function tickFrame(now) {
        rafId = requestAnimationFrame(tickFrame);
        if (!lastRaf) {
            lastRaf = now;
            return;
        }
        const dt = Math.min(0.05, Math.max(0.001, (now - lastRaf) / 1000));
        lastRaf = now;
        hfState.fps = Math.round(hfState.fps * 0.9 + (1 / dt) * 0.1);

        const s = store.getState();

        // Update high-frequency ephemeral state ONLY (never store.setState per frame)
        if (!s.hudPreview && typeof window !== 'undefined' && window.yawObject?.rotation) {
            hfState.headingDeg = normDeg((-window.yawObject.rotation.y * 180) / Math.PI);
        } else if (s.hudPreview) {
            hfState.headingDeg = normDeg(hfState.headingDeg + dt * 10);
        }

        const vel = typeof window !== 'undefined' ? window.velocity : null;
        const brBridgeHF = typeof window !== 'undefined' ? window.BRBridge : null;
        let targetSpread = 0;
        const dynSpreadOn = s.settings?.crosshair?.dynamicSpread !== false;
        if (!s.hudPreview && dynSpreadOn) {
            const moveSpread = vel ? Math.min(12, Math.hypot(vel.x || 0, vel.z || 0) * 0.8) : 0;
            const fireBloom = Number(brBridgeHF?.crosshairBloomPx || 0);
            targetSpread = (moveSpread + fireBloom) * (s.isADS ? 0.25 : 1);
        }
        hfState.crosshairSpread = dynSpreadOn
            ? (hfState.crosshairSpread + (targetSpread - hfState.crosshairSpread) * Math.min(1, dt * 12))
            : 0;
        const isBrHideCrosshair = Boolean(
            typeof window !== 'undefined'
            && window.BR
            && window.BR.active
            && (window.BR.state === 'PLANE' || window.BR.state === 'ENDED' || window.BR.ui?.inventoryOpen || window.BR.ui?.bigMapOpen || window.BR.ui?.pauseOpen)
        );
        hfState.crosshairHidden = Boolean(!s.hudPreview && (s.isADS || brBridgeHF?.isInspecting || brBridgeHF?.isScopeActive || isBrHideCrosshair));
        hfState.reloadProgress = Number(brBridgeHF?.reloadProgress || 0);

        if (hfState.hitMarker.intensity > 0) {
            const rate = hfState.hitMarker.kind === 'normal' ? 5.2 : 3.5;
            hfState.hitMarker.intensity = Math.max(0, hfState.hitMarker.intensity - dt * rate);
        }
        if (hfState.damageDir.intensity > 0) {
            hfState.damageDir.intensity = Math.max(0, hfState.damageDir.intensity - dt * 1.15);
        }
        if (Array.isArray(hfState.damageArcs) && hfState.damageArcs.length > 0) {
            const yawObj = typeof window !== 'undefined' ? window.yawObject : null;
            const yaw = yawObj?.rotation?.y || 0;
            const forwardBearing = Math.atan2(-Math.sin(yaw), -Math.cos(yaw));
            for (let i = hfState.damageArcs.length - 1; i >= 0; i--) {
                const arc = hfState.damageArcs[i];
                arc.intensity = Math.max(0, arc.intensity - dt * 0.95);
                if (arc.intensity <= 0.01) {
                    hfState.damageArcs.splice(i, 1);
                    continue;
                }
                if (typeof arc.worldX === 'number' && typeof arc.worldZ === 'number' && yawObj && yawObj.position) {
                    const dx = arc.worldX - yawObj.position.x;
                    const dz = arc.worldZ - yawObj.position.z;
                    const srcBearing = Math.atan2(dx, -dz);
                    let rel = srcBearing - forwardBearing;
                    while (rel > Math.PI) rel -= Math.PI * 2;
                    while (rel < -Math.PI) rel += Math.PI * 2;
                    arc.angleDeg = (rel * 180) / Math.PI;
                }
            }
        }

        hfDrivers.forEach((fn) => {
            try {
                fn(hfState, dt);
            } catch (err) {
                console.warn('[ui:bridge] HF driver error', err);
            }
        });

        if (now - lastSync >= 125) {
            lastSync = now;
            syncLiveLowFreq();
        }
    }

    let unsubSettings = null;
    let unsubScreen = null;

    function start() {
        const s = store.getState();
        syncBodyClasses(s);
        applySettingsToEngine(s.settings);
        applyMenuResolution(s.screen !== 'playing');

        if (!unsubSettings) {
            unsubSettings = store.subscribe('settings', (next) => applySettingsToEngine(next));
            unsubScreen = store.subscribe('screen', (nextScreen) => {
                syncBodyClasses(store.getState());
                applyMenuResolution(nextScreen !== 'playing');
                if (nextScreen !== 'playing') releasePointerLock();
            });
            prevPointerLocked = Boolean(
                document.pointerLockElement
                || document.mozPointerLockElement
                || document.webkitPointerLockElement
            );
            document.addEventListener('pointerlockchange', onDocPointerLockChange);
            document.addEventListener('mozpointerlockchange', onDocPointerLockChange);
            document.addEventListener('webkitpointerlockchange', onDocPointerLockChange);
        }

        if (rafId != null) return;
        lastRaf = performance.now();
        rafId = requestAnimationFrame(tickFrame);
    }

    function stop() {
        if (rafId != null) {
            cancelAnimationFrame(rafId);
            rafId = null;
        }
        if (unsubSettings) {
            unsubSettings();
            unsubSettings = null;
        }
        if (unsubScreen) {
            unsubScreen();
            unsubScreen = null;
        }
        document.removeEventListener('pointerlockchange', onDocPointerLockChange);
        document.removeEventListener('mozpointerlockchange', onDocPointerLockChange);
        document.removeEventListener('webkitpointerlockchange', onDocPointerLockChange);
    }

    const api = {
        emit,
        start,
        stop,
        registerHFDriver,
        applyMenuResolution,
        applySettingsToEngine,
        enterMatch,
        leaveMatch,
        resumeMatch,
        releasePointerLock,
        syncWeaponState: syncLiveLowFreq
    };
    if (typeof window !== 'undefined') {
        window.UIBridge = api;
    }
    return api;
}
