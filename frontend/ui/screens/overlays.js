import { createButton, createGlassPanel, createRankBadge } from '../components/index.js';
import { getRankMeta } from '../constants.js';
import { getGamemodeById } from '../modes.js';

function prefersReducedMotion() {
    return typeof window !== 'undefined'
        && window.matchMedia
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function createPauseScreen(store, bridge, simulator) {
    const el = document.createElement('div');
    el.className = 'ui-screen-view ui-pause-screen';
    el.id = 'ui-screen-pause';
    el.hidden = true;

    const card = createGlassPanel({ chamfer: true, dense: true });
    card.el.classList.add('ui-pause-card');
    card.el.addEventListener('mousedown', (e) => e.stopPropagation());

    const head = document.createElement('div');
    head.className = 'ui-ms-head';
    const title = document.createElement('span');
    title.className = 'ui-label';
    title.style.color = 'var(--ink-primary)';
    const modeLbl = document.createElement('span');
    modeLbl.className = 'ui-label';
    head.append(title, modeLbl);

    const actions = document.createElement('div');
    actions.className = 'ui-pause-actions';

    function doResume() {
        bridge.resumeMatch();
    }

    const resumeBtn = createButton({
        label: 'RESUME',
        variant: 'primary',
        fullWidth: true,
        icon: 'play',
        keyCap: 'ESC',
        onClick: doResume
    });
    const settingsBtn = createButton({
        label: 'SETTINGS',
        fullWidth: true,
        icon: 'settings',
        keyCap: 'O',
        onClick: () => store.setScreen('settings')
    });
    const loadoutBtn = createButton({
        label: 'LOADOUT',
        fullWidth: true,
        icon: 'crosshair',
        keyCap: 'L',
        onClick: () => store.setScreen('loadout')
    });
    const menuBtn = createButton({
        label: 'QUIT TO MAIN MENU',
        variant: 'ghost',
        fullWidth: true,
        icon: 'arrow-left',
        onClick: () => {
            simulator.stop();
            if (bridge && typeof bridge.leaveMatch === 'function') bridge.leaveMatch('menu');
            else store.setScreen('menu');
        }
    });
    actions.append(resumeBtn, settingsBtn, loadoutBtn, menuBtn);

    card.body.append(head, actions);

    // Click-anywhere-on-scene resume surface
    const resumeZone = document.createElement('div');
    resumeZone.className = 'ui-pause-resume-zone';
    resumeZone.setAttribute('role', 'button');
    resumeZone.setAttribute('tabindex', '0');
    resumeZone.setAttribute('aria-label', 'Click anywhere to resume');
    const pill = document.createElement('span');
    pill.className = 'ui-pause-resume-pill';
    pill.textContent = 'CLICK ANYWHERE TO RESUME';
    resumeZone.appendChild(pill);
    resumeZone.addEventListener('mousedown', (e) => e.stopPropagation());
    resumeZone.addEventListener('click', doResume);

    el.append(card.el, resumeZone);

    function syncTitle() {
        const mode = getGamemodeById(store.getState().mode);
        title.textContent = 'SESSION PAUSED';
        modeLbl.textContent = mode.shortName || mode.name;
    }
    syncTitle();
    const unsub = store.subscribe('mode', syncTitle);

    return {
        el,
        onEnter() {
            syncTitle();
            resumeBtn.buttonEl.focus();
        },
        handleKey(e) {
            const key = e.key.toLowerCase();
            if (e.key === 'Escape') {
                e.preventDefault();
                doResume();
                return true;
            }
            if (key === 'o') {
                e.preventDefault();
                store.setScreen('settings');
                return true;
            }
            if (key === 'l') {
                e.preventDefault();
                store.setScreen('loadout');
                return true;
            }
            return false;
        },
        destroy() {
            unsub();
            el.remove();
        }
    };
}

export function createDeathScreen(store, bridge, simulator) {
    const el = document.createElement('div');
    el.className = 'ui-screen-view ui-center-overlay';
    el.id = 'ui-screen-death';
    el.hidden = true;

    const card = createGlassPanel({ chamfer: true, dense: true });
    card.el.classList.add('ui-death-card');
    card.el.addEventListener('mousedown', (e) => e.stopPropagation());

    const head = document.createElement('div');
    head.className = 'ui-ms-head';
    const lbl = document.createElement('span');
    lbl.className = 'ui-label';
    lbl.textContent = 'SIGNAL LOST // COMBATANT DOWN';
    const timerTag = document.createElement('span');
    timerTag.className = 'ui-re__countdown';
    head.append(lbl, timerTag);

    const title = document.createElement('h2');
    title.className = 'ui-death__title';

    const hr = document.createElement('div');
    hr.className = 'ui-hairline';

    const meta = document.createElement('div');
    meta.className = 'ui-death__meta';

    function makeCell(label) {
        const box = document.createElement('div');
        box.className = 'ui-death__stat';
        const l = document.createElement('span');
        l.className = 'ui-label';
        l.textContent = label;
        const v = document.createElement('span');
        v.className = 'ui-death__val';
        box.append(l, v);
        return { box, v };
    }
    const cWeapon = makeCell('WEAPON');
    const cDamage = makeCell('LETHAL INCOMING');
    const cStatus = makeCell('DEPLOYMENT');
    meta.append(cWeapon.box, cDamage.box, cStatus.box);

    const foot = document.createElement('div');
    foot.className = 'ui-re__foot';
    const menuBtn = createButton({
        label: 'MAIN MENU',
        variant: 'ghost',
        keyCap: 'ESC',
        onClick: () => {
            stopCountdown();
            simulator.stop();
            if (bridge && typeof bridge.leaveMatch === 'function') bridge.leaveMatch('menu');
            else store.setScreen('menu');
        }
    });
    const redeployBtn = createButton({
        label: 'REDEPLOY NOW',
        variant: 'primary',
        icon: 'play',
        keyCap: 'ENTER',
        onClick: doRedeploy
    });
    foot.append(menuBtn, redeployBtn);

    card.body.append(head, title, hr, meta, foot);
    el.appendChild(card.el);

    let countdownId = null;
    let remaining = 5;

    function stopCountdown() {
        if (countdownId) {
            clearInterval(countdownId);
            countdownId = null;
        }
    }

    function doRedeploy() {
        stopCountdown();
        if (typeof window !== 'undefined' && typeof window.triggerRespawn === 'function' && window.BRBridge?.playerHasDeployed) {
            try { window.triggerRespawn(); } catch { /* ignore */ }
            bridge.resumeMatch();
            return;
        }
        simulator.heal();
        simulator.start();
        bridge.enterMatch();
    }

    function syncInfo() {
        const d = store.getState().deathInfo || {};
        title.textContent = `ELIMINATED BY ${d.killer || 'HOSTILE'}`;
        cWeapon.v.textContent = d.weapon || 'AN-94 ABAKAN';
        cDamage.v.textContent = `${d.damage ?? 100} DMG · ${d.hits ?? 3} HITS${d.headshot ? ' · HS' : ''}`;
        timerTag.textContent = `READY IN 00:0${Math.max(0, remaining)}`;
        cStatus.v.textContent = remaining > 0 ? `WAIT ${remaining}S` : 'READY TO DROP';
    }

    const unsub = store.subscribe('deathInfo', syncInfo);

    return {
        el,
        onEnter() {
            stopCountdown();
            remaining = store.getState().deathInfo?.respawnSeconds ?? 5;
            syncInfo();
            countdownId = setInterval(() => {
                remaining = Math.max(0, remaining - 1);
                syncInfo();
                if (remaining <= 0) stopCountdown();
            }, 1000);
        },
        onLeave() {
            stopCountdown();
        },
        handleKey(e) {
            if (e.key === 'Enter') {
                e.preventDefault();
                doRedeploy();
                return true;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                stopCountdown();
                simulator.stop();
                if (bridge && typeof bridge.leaveMatch === 'function') bridge.leaveMatch('menu');
                else store.setScreen('menu');
                return true;
            }
            return false;
        },
        destroy() {
            stopCountdown();
            unsub();
            el.remove();
        }
    };
}

export function createResultsScreen(store, bridge, simulator) {
    const el = document.createElement('div');
    el.className = 'ui-screen-view ui-center-overlay';
    el.id = 'ui-screen-results';
    el.hidden = true;

    const card = createGlassPanel({ chamfer: true, dense: true });
    card.el.classList.add('ui-results-card');
    card.el.addEventListener('mousedown', (e) => e.stopPropagation());

    const head = document.createElement('div');
    head.className = 'ui-ms-head';
    const matchTag = document.createElement('span');
    matchTag.className = 'ui-label';
    matchTag.style.color = 'var(--ink-primary)';
    const mapTag = document.createElement('span');
    mapTag.className = 'ui-label';
    head.append(matchTag, mapTag);

    const hero = document.createElement('div');
    hero.className = 'ui-results__hero';
    const outCol = document.createElement('div');
    outCol.className = 'ui-re__outcome-col';
    const outcomeEl = document.createElement('h2');
    outcomeEl.className = 'ui-re__outcome';
    const subEl = document.createElement('span');
    subEl.className = 'ui-label';
    outCol.append(outcomeEl, subEl);

    const scoreBox = document.createElement('div');
    scoreBox.className = 'ui-re__score-col';
    hero.append(outCol, scoreBox);

    const hr1 = document.createElement('div');
    hr1.className = 'ui-hairline';

    // Rank progression block with restrained tier-up morph
    const rankRow = document.createElement('div');
    rankRow.className = 'ui-results__rank-row';
    const badgeSlot = document.createElement('div');
    const progWrap = document.createElement('div');
    progWrap.className = 'ui-results__rank-progress';
    const progHead = document.createElement('div');
    progHead.className = 'ui-mm-op-head';
    const tierLbl = document.createElement('span');
    tierLbl.className = 'ui-mm-op-name';
    const deltaLbl = document.createElement('span');
    deltaLbl.className = 'ui-re__stat-val';
    progHead.append(tierLbl, deltaLbl);

    const barTrack = document.createElement('div');
    barTrack.className = 'ui-results__bar-track';
    const barFill = document.createElement('div');
    barFill.className = 'ui-results__bar-fill';
    barTrack.appendChild(barFill);

    const progFoot = document.createElement('div');
    progFoot.className = 'ui-mm-op-head';
    const rpValLbl = document.createElement('span');
    rpValLbl.className = 'ui-label';
    const xpValLbl = document.createElement('span');
    xpValLbl.className = 'ui-label';
    progFoot.append(rpValLbl, xpValLbl);

    progWrap.append(progHead, barTrack, progFoot);
    rankRow.append(badgeSlot, progWrap);

    const hr2 = document.createElement('div');
    hr2.className = 'ui-hairline';

    // Stats strip
    const statsGrid = document.createElement('div');
    statsGrid.className = 'ui-results__stats';
    function makeStat(lbl) {
        const box = document.createElement('div');
        box.className = 'ui-re__stat';
        const l = document.createElement('span');
        l.className = 'ui-label';
        l.textContent = lbl;
        const v = document.createElement('span');
        v.className = 'ui-re__stat-val';
        box.append(l, v);
        return { box, v };
    }
    const stKda = makeStat('K / D / A');
    const stAcc = makeStat('ACCURACY');
    const stScore = makeStat('MATCH SCORE');
    const stCred = makeStat('CREDITS EARNED');
    statsGrid.append(stKda.box, stAcc.box, stScore.box, stCred.box);

    const foot = document.createElement('div');
    foot.className = 'ui-results__foot';
    const menuBtn = createButton({
        label: 'MAIN MENU',
        variant: 'ghost',
        keyCap: 'ESC',
        onClick: () => store.setScreen('menu')
    });
    const playAgainBtn = createButton({
        label: 'PLAY AGAIN',
        variant: 'primary',
        icon: 'play',
        keyCap: 'ENTER',
        onClick: () => {
            if (store.getState().playMode !== 'multiplayer' && bridge && typeof bridge.enterMatch === 'function') {
                bridge.enterMatch();
                return;
            }
            store.setState((s) => ({
                queue: { ...s.queue, active: true, elapsedSeconds: 0 }
            }));
            store.setScreen('queue');
        }
    });
    foot.append(menuBtn, playAgainBtn);

    card.body.append(head, hero, hr1, rankRow, hr2, statsGrid, foot);
    el.appendChild(card.el);

    let animRaf = null;
    let badgeRef = null;

    function stopAnim() {
        if (animRaf != null) {
            cancelAnimationFrame(animRaf);
            animRaf = null;
        }
    }

    function renderResults() {
        stopAnim();
        const s = store.getState();
        const r = s.matchResults || {};
        const rank = s.rank;
        const meta = getRankMeta(rank.tier, rank.division);

        matchTag.textContent = `${r.modeLabel || 'TACTICAL BOMB'} // AFTER ACTION REPORT`;
        mapTag.textContent = r.mapName || 'WARFACE DEPOT';
        outcomeEl.textContent = r.outcome || 'VICTORY';
        subEl.textContent = `${meta.fullLabel} COMPETITIVE MATCH`;

        scoreBox.innerHTML = `
            <div class="ui-re__team"><span class="ui-label">ALPHA</span><span class="ui-re__team-num">${r.scoreAlpha ?? 13}</span></div>
            <span class="ui-re__score-sep">—</span>
            <div class="ui-re__team"><span class="ui-label">BRAVO</span><span class="ui-re__team-num">${r.scoreBravo ?? 9}</span></div>
        `;

        badgeSlot.textContent = '';
        badgeRef = createRankBadge({ tier: rank.tier, division: rank.division, size: 56, showLabel: false });
        badgeSlot.appendChild(badgeRef);

        tierLbl.textContent = meta.fullLabel;
        rpValLbl.textContent = `${rank.points} / ${rank.nextTierThreshold} RP`;
        stKda.v.textContent = `${r.kills ?? 0} / ${r.deaths ?? 0} / ${r.assists ?? 0}`;
        stAcc.v.textContent = `${r.accuracy ?? 0}%`;

        const frac = Math.max(0, Math.min(1, rank.points / (rank.nextTierThreshold || 100)));
        const reduced = Boolean(s.settings?.reducedMotion) || prefersReducedMotion();

        if (reduced) {
            barFill.style.transform = `scaleX(${frac})`;
            deltaLbl.textContent = `+${r.rankDelta ?? 0} RP`;
            xpValLbl.textContent = `+${r.xpDelta ?? 0} XP`;
            stScore.v.textContent = Number(r.score ?? 0).toLocaleString('en-US');
            stCred.v.textContent = `+${r.currencyDelta ?? 0} CR`;
            return;
        }

        barFill.style.transform = `scaleX(${Math.max(0, frac - 0.2)})`;
        requestAnimationFrame(() => {
            barFill.style.transform = `scaleX(${frac})`;
        });

        if (r.promoted && badgeRef) {
            setTimeout(() => badgeRef?.triggerTierUp(), 160);
        }

        const start = performance.now();
        const dur = 450;
        const step = (now) => {
            const p = Math.min(1, (now - start) / dur);
            const ease = 1 - Math.pow(1 - p, 3);
            deltaLbl.textContent = `+${Math.round((r.rankDelta ?? 0) * ease)} RP`;
            xpValLbl.textContent = `+${Math.round((r.xpDelta ?? 0) * ease)} XP`;
            stScore.v.textContent = Math.round((r.score ?? 0) * ease).toLocaleString('en-US');
            stCred.v.textContent = `+${Math.round((r.currencyDelta ?? 0) * ease)} CR`;
            if (p < 1) {
                animRaf = requestAnimationFrame(step);
            } else {
                animRaf = null;
            }
        };
        animRaf = requestAnimationFrame(step);
    }

    return {
        el,
        onEnter() {
            renderResults();
            playAgainBtn.buttonEl.focus();
        },
        onLeave() {
            stopAnim();
        },
        handleKey(e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                store.setScreen('menu');
                return true;
            }
            if (e.key === 'Enter' && document.activeElement !== menuBtn.buttonEl) {
                e.preventDefault();
                playAgainBtn.buttonEl.click();
                return true;
            }
            return false;
        },
        destroy() {
            stopAnim();
            el.remove();
        }
    };
}
