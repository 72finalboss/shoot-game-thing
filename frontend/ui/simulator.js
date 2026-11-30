import { getRankMeta } from './constants.js';
import { getHudConfig } from './hudConfig.js';
import { emitHF, hfState } from './store.js';

const BOT_CALLSIGNS = ['SPECTRE', 'TALON', 'VORTEX', 'APEX-7', 'DRIFT', 'KESTREL', 'WARDEN', 'CIPHER'];
const BOT_WEAPONS = ['M4A1', 'AN-94', 'DSR-1', 'KRISS VECTOR', 'MP5SD', 'BERYL M762'];

function pick(list, idx) {
    return list[((idx % list.length) + list.length) % list.length];
}

export function createSimulator(store) {
    let intervalId = null;
    let reloadTimeoutId = null;
    let bannerTimeoutId = null;
    let tickCount = 0;
    let eventSeq = 1;

    function showBanner(text, accent = false, durationMs = 2600) {
        if (bannerTimeoutId) clearTimeout(bannerTimeoutId);
        store.setState({
            statusBanner: { text, accent: Boolean(accent), ts: Date.now() }
        });
        bannerTimeoutId = setTimeout(() => {
            store.setState({ statusBanner: null });
        }, durationMs);
    }

    function pushKillFeed({ killer, weapon, victim, headshot = false, isSelf = false }) {
        const now = Date.now();
        const entry = {
            id: `kf-${now}-${eventSeq++}`,
            killer,
            weapon,
            victim,
            headshot: Boolean(headshot),
            isSelf: Boolean(isSelf),
            ts: now
        };
        store.setState((s) => ({
            killFeed: [entry, ...s.killFeed].slice(0, 5)
        }));
    }

    function switchMode(modeId) {
        const cfg = getHudConfig(modeId);
        const promptByMode = {
            tactical: { key: 'F', label: 'PLANT CHARGE // SITE A' },
            br: { key: 'F', label: 'OPEN SUPPLY CRATE' },
            coop: { key: 'F', label: 'RESUPPLY AMMUNITION' },
            tdm: { key: 'F', label: 'PICK UP AN-94' },
            ffa: { key: 'F', label: 'PICK UP ARMOR PLATE' }
        };
        store.setState((s) => ({
            mode: cfg.id,
            timerSeconds: cfg.roundDurationSeconds,
            interactionPrompt: s.interactionPrompt ? (promptByMode[cfg.id] || s.interactionPrompt) : null
        }));
    }

    function takeDamage(amount = 24, angleDeg = null) {
        const angle = typeof angleDeg === 'number'
            ? angleDeg
            : (((eventSeq * 137) % 360) - 180);
        eventSeq++;

        store.setState((s) => {
            const absorbed = Math.min(s.armor, amount);
            const nextArmor = Math.max(0, s.armor - absorbed);
            const overflow = Math.max(0, amount - absorbed);
            const nextHealth = Math.max(0, s.health - overflow);
            return { armor: nextArmor, health: nextHealth };
        });

        hfState.damageDir.angleDeg = angle;
        hfState.damageDir.intensity = 1.0;
        emitHF('damage', { angleDeg: angle, amount });
    }

    function heal() {
        store.setState((s) => ({
            health: s.maxHealth,
            armor: Math.max(s.armor, 50)
        }));
    }

    function fireShot() {
        store.setState((s) => {
            if (s.isReloading || s.ammo <= 0) return s;
            return { ammo: Math.max(0, s.ammo - 1) };
        });
        hfState.crosshairSpread = Math.min(18, hfState.crosshairSpread + 7.5);
        emitHF('spread', { spread: hfState.crosshairSpread });
    }

    function triggerLowAmmo() {
        if (reloadTimeoutId) {
            clearTimeout(reloadTimeoutId);
            reloadTimeoutId = null;
        }
        store.setState({ ammo: 4, isReloading: false, reloadProgress: 0 });
    }

    function reload() {
        const cur = store.getState();
        if (cur.isReloading || cur.ammo >= cur.maxAmmo || cur.reserve <= 0) return;

        store.setState({ isReloading: true, reloadProgress: 0 });
        reloadTimeoutId = setTimeout(() => {
            reloadTimeoutId = null;
            store.setState((s) => {
                const needed = Math.max(0, s.maxAmmo - s.ammo);
                const take = Math.min(needed, s.reserve);
                return {
                    ammo: s.ammo + take,
                    reserve: Math.max(0, s.reserve - take),
                    isReloading: false,
                    reloadProgress: 1
                };
            });
        }, 1200);
    }

    function triggerHit(kind = 'normal') {
        const normalized = (kind === 'headshot' || kind === 'kill') ? kind : 'normal';
        hfState.hitMarker.kind = normalized;
        hfState.hitMarker.intensity = 1.0;
        emitHF('hitmarker', { kind: normalized });
    }

    function triggerKill() {
        const s = store.getState();
        const victim = pick(BOT_CALLSIGNS, eventSeq++);
        pushKillFeed({
            killer: 'OPERATIVE',
            weapon: s.weaponName.split(' ')[0],
            victim,
            headshot: eventSeq % 2 === 0,
            isSelf: true
        });

        store.setState((st) => {
            const nextBoard = st.scoreboard.map((row) => (
                row.isSelf
                    ? { ...row, kills: row.kills + 1, score: row.score + 120 }
                    : row
            ));
            const md = st.modeData;
            const nextModeData = { ...md };
            if (st.mode === 'tdm') {
                nextModeData.tdm = { ...md.tdm, scoreAlpha: md.tdm.scoreAlpha + 1 };
            } else if (st.mode === 'ffa') {
                nextModeData.ffa = { ...md.ffa, myKills: md.ffa.myKills + 1 };
            } else if (st.mode === 'coop') {
                nextModeData.coop = {
                    ...md.coop,
                    enemiesRemaining: Math.max(0, md.coop.enemiesRemaining - 1)
                };
            } else if (st.mode === 'br') {
                nextModeData.br = {
                    ...md.br,
                    kills: md.br.kills + 1,
                    alive: Math.max(1, md.br.alive - 1)
                };
            }
            return {
                scoreboard: nextBoard,
                modeData: nextModeData
            };
        });

        triggerHit('kill');
    }

    function toggleInteraction() {
        const s = store.getState();
        if (s.interactionPrompt) {
            store.setState({ interactionPrompt: null });
            return;
        }
        const labels = {
            tactical: 'PLANT CHARGE // SITE A',
            br: 'OPEN SUPPLY CRATE',
            coop: 'RESUPPLY AMMUNITION',
            tdm: 'PICK UP AN-94',
            ffa: 'EQUIP ARMOR PLATE'
        };
        store.setState({
            interactionPrompt: { key: 'F', label: labels[s.mode] || 'INTERACT' }
        });
    }

    function triggerLast10s() {
        store.setState((s) => ({
            timerSeconds: 10,
            modeData: {
                ...s.modeData,
                br: { ...s.modeData.br, zoneTimer: 10 }
            }
        }));
    }

    function triggerRoundEnd() {
        store.setState((s) => {
            const cfg = getHudConfig(s.mode);
            const md = s.modeData;
            let nextModeData = md;
            let outcome = 'ROUND VICTORY';
            let reason = 'OBJECTIVE SECURED // SITE A';
            let roundNumber = 1;
            let scoreAlpha = 0;
            let scoreBravo = 0;
            let soloSummary = '';

            if (s.mode === 'tactical') {
                scoreAlpha = md.tactical.scoreAlpha + 1;
                scoreBravo = md.tactical.scoreBravo;
                roundNumber = md.tactical.round;
                nextModeData = {
                    ...md,
                    tactical: {
                        ...md.tactical,
                        scoreAlpha,
                        round: md.tactical.round + 1,
                        bombState: 'idle'
                    }
                };
            } else if (s.mode === 'tdm') {
                scoreAlpha = md.tdm.scoreAlpha;
                scoreBravo = md.tdm.scoreBravo;
                outcome = scoreAlpha >= scoreBravo ? 'MATCH VICTORY' : 'ROUND COMPLETE';
                reason = `SCORE LIMIT CHECKPOINT // ${md.tdm.targetScore} TARGET`;
            } else if (s.mode === 'coop') {
                roundNumber = md.coop.wave;
                outcome = 'WAVE CLEARED';
                reason = `PERIMETER HELD // CORE INTEGRITY ${md.coop.objectiveHp}%`;
                soloSummary = `WAVE ${String(md.coop.wave).padStart(2, '0')} / ${md.coop.totalWaves}`;
                nextModeData = {
                    ...md,
                    coop: {
                        ...md.coop,
                        wave: Math.min(md.coop.totalWaves, md.coop.wave + 1),
                        enemiesRemaining: 12
                    }
                };
            } else if (s.mode === 'br') {
                roundNumber = md.br.zonePhase;
                outcome = md.br.alive <= 1 ? 'CHAMPION SQUAD' : 'MATCH COMPLETE';
                reason = `PLACEMENT #${md.br.alive} OF ${md.br.total} // ZONE PHASE ${md.br.zonePhase}`;
                soloSummary = `#${md.br.alive} ALIVE · ${md.br.kills} KILLS`;
            } else {
                outcome = 'MATCH COMPLETE';
                reason = `ELIMINATION RACE // LEAD ${md.ffa.leaderKills} KILLS`;
                soloSummary = `RANK #${md.ffa.rank} OF ${md.ffa.totalPlayers}`;
            }

            const sortedBoard = [...(s.scoreboard || [])].sort((a, b) => b.score - a.score);
            const selfRow = s.scoreboard.find((r) => r.isSelf);
            const mvpRow = sortedBoard[0];

            const roundEnd = {
                id: `re-${Date.now()}-${eventSeq++}`,
                mode: cfg.id,
                modeLabel: cfg.label,
                teamBased: cfg.teamBased,
                outcome,
                reason,
                roundNumber,
                scoreAlpha,
                scoreBravo,
                soloSummary,
                stats: {
                    kills: selfRow ? selfRow.kills : 16,
                    deaths: selfRow ? selfRow.deaths : 5,
                    assists: selfRow ? selfRow.assists : 4,
                    score: selfRow ? selfRow.score : 3420
                },
                mvp: {
                    name: mvpRow ? mvpRow.name : 'OPERATIVE',
                    kills: mvpRow ? mvpRow.kills : 19,
                    score: mvpRow ? mvpRow.score : 3780
                },
                xpDelta: 340,
                rankDelta: 24,
                nextRoundSeconds: 12
            };

            return {
                roundEnd,
                scoreboardOpen: false,
                modeData: nextModeData
            };
        });
    }

    function dismissRoundEnd() {
        store.setState((s) => {
            const cfg = getHudConfig(s.mode);
            return {
                roundEnd: null,
                timerSeconds: s.timerSeconds <= 0 ? cfg.roundDurationSeconds : s.timerSeconds
            };
        });
    }

    function triggerRankUp() {
        let nextLabel = '';
        store.setState((s) => {
            let tier = s.rank.tier;
            let division = s.rank.division + 1;
            if (division > 3) {
                division = 1;
                tier = tier >= 7 ? 1 : tier + 1;
            }
            const meta = getRankMeta(tier, division);
            nextLabel = meta.fullLabel;
            return {
                rank: {
                    ...s.rank,
                    tier,
                    division,
                    tierName: meta.tierName,
                    points: 18
                }
            };
        });
        showBanner(`RANK PROMOTION // ${nextLabel}`, true, 2600);
    }

    function unlockItem() {
        store.setState((s) => ({
            currency: s.currency + 250,
            battlePass: {
                ...s.battlePass,
                xp: s.battlePass.xp + 300,
                unlockedItems: s.battlePass.unlockedItems.includes('an94_carbon')
                    ? s.battlePass.unlockedItems
                    : [...s.battlePass.unlockedItems, 'an94_carbon']
            }
        }));
        showBanner('UNLOCKED // AN-94 CARBON PROTOTYPE', true, 2400);
    }

    function tick() {
        tickCount++;
        const now = Date.now();

        store.setState((s) => {
            const prunedFeed = s.killFeed.filter((item) => (now - item.ts) < 5000);
            const nextTimer = Math.max(0, s.timerSeconds - 1);
            const md = s.modeData;
            let nextModeData = md;

            if (s.mode === 'br') {
                const zt = md.br.zoneTimer > 1 ? md.br.zoneTimer - 1 : 45;
                const phase = md.br.zoneTimer <= 1 ? Math.min(5, md.br.zonePhase + 1) : md.br.zonePhase;
                nextModeData = { ...md, br: { ...md.br, zoneTimer: zt, zonePhase: phase } };
            } else if (s.mode === 'tactical' && md.tactical.bombState === 'planted') {
                nextModeData = {
                    ...md,
                    tactical: { ...md.tactical, bombTimer: Math.max(0, md.tactical.bombTimer - 1) }
                };
            }

            let nextRoundEnd = s.roundEnd;
            if (s.roundEnd) {
                const rem = s.roundEnd.nextRoundSeconds - 1;
                nextRoundEnd = rem > 0 ? { ...s.roundEnd, nextRoundSeconds: rem } : null;
            }

            return {
                timerSeconds: nextTimer,
                killFeed: prunedFeed.length !== s.killFeed.length ? prunedFeed : s.killFeed,
                modeData: nextModeData,
                roundEnd: nextRoundEnd
            };
        });

        if (tickCount % 6 === 0) {
            const k = pick(BOT_CALLSIGNS, eventSeq);
            const v = pick(BOT_CALLSIGNS, eventSeq + 3);
            const w = pick(BOT_WEAPONS, eventSeq + 1);
            eventSeq++;
            pushKillFeed({ killer: k, weapon: w, victim: v, headshot: tickCount % 12 === 0, isSelf: false });
        }
    }

    function start() {
        if (intervalId) return;
        intervalId = setInterval(tick, 1000);
        store.setState({ simRunning: true });
    }

    function stop() {
        if (intervalId) {
            clearInterval(intervalId);
            intervalId = null;
        }
        if (reloadTimeoutId) {
            clearTimeout(reloadTimeoutId);
            reloadTimeoutId = null;
        }
        store.setState({ simRunning: false, isReloading: false });
    }

    return {
        start,
        stop,
        isRunning: () => Boolean(intervalId),
        switchMode,
        takeDamage,
        heal,
        fireShot,
        reload,
        triggerLowAmmo,
        triggerHit,
        triggerKill,
        toggleInteraction,
        triggerLast10s,
        triggerRoundEnd,
        dismissRoundEnd,
        triggerRankUp,
        unlockItem
    };
}
