import { createButton, createGlassPanel } from '../components/index.js';

function prefersReducedMotion() {
    return typeof window !== 'undefined'
        && window.matchMedia
        && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function formatSec(sec) {
    return String(Math.max(0, Math.floor(sec || 0))).padStart(2, '0');
}

export function mountRoundEnd(rootEl, store, simulator) {
    const backdrop = document.createElement('div');
    backdrop.className = 'ui-round-end-backdrop';
    backdrop.id = 'ui-round-end';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-label', 'Round End Summary');
    backdrop.hidden = true;

    // Stop mousedown propagation so clicks never trigger game.js shooting or pointer lock
    backdrop.addEventListener('mousedown', (e) => e.stopPropagation());

    const { el: card, body } = createGlassPanel({ chamfer: true, dense: true });
    card.classList.add('ui-round-end');

    // 1. Header Strip
    const head = document.createElement('div');
    head.className = 'ui-re__head';
    const modeRoundEl = document.createElement('span');
    modeRoundEl.className = 'ui-label';
    modeRoundEl.style.color = 'var(--ink-primary)';
    const countdownEl = document.createElement('span');
    countdownEl.className = 'ui-re__countdown';
    head.append(modeRoundEl, countdownEl);

    // 2. Hero Outcome + Score
    const hero = document.createElement('div');
    hero.className = 'ui-re__hero';
    const outcomeCol = document.createElement('div');
    outcomeCol.className = 'ui-re__outcome-col';
    const outcomeEl = document.createElement('h2');
    outcomeEl.className = 'ui-re__outcome';
    const reasonEl = document.createElement('span');
    reasonEl.className = 'ui-label ui-re__reason';
    outcomeCol.append(outcomeEl, reasonEl);

    const scoreCol = document.createElement('div');
    scoreCol.className = 'ui-re__score-col';
    hero.append(outcomeCol, scoreCol);

    const hr1 = document.createElement('div');
    hr1.className = 'ui-hairline';

    // 3. 4-Column Stat Strip
    const statsGrid = document.createElement('div');
    statsGrid.className = 'ui-re__stats';

    function makeStatCell(labelText) {
        const cell = document.createElement('div');
        cell.className = 'ui-re__stat';
        const lbl = document.createElement('span');
        lbl.className = 'ui-label';
        lbl.textContent = labelText;
        const val = document.createElement('span');
        val.className = 'ui-re__stat-val';
        cell.append(lbl, val);
        return { cell, val };
    }

    const stKills = makeStatCell('ELIMINATIONS');
    const stKda = makeStatCell('K / D / A');
    const stScore = makeStatCell('SCORE');
    const stRank = makeStatCell('RANK DELTA');
    statsGrid.append(stKills.cell, stKda.cell, stScore.cell, stRank.cell);

    const hr2 = document.createElement('div');
    hr2.className = 'ui-hairline';

    // 4. MVP Strip
    const mvpRow = document.createElement('div');
    mvpRow.className = 'ui-re__mvp';
    const mvpLbl = document.createElement('span');
    mvpLbl.className = 'ui-label';
    mvpLbl.textContent = 'ROUND MVP';
    const mvpVal = document.createElement('span');
    mvpVal.className = 'ui-re__mvp-val';
    mvpRow.append(mvpLbl, mvpVal);

    // 5. Footer Actions
    const foot = document.createElement('div');
    foot.className = 'ui-re__foot';
    const dismissBtn = createButton({
        label: 'DISMISS',
        variant: 'ghost',
        keyCap: 'ESC',
        onClick: () => simulator.dismissRoundEnd()
    });
    const nextBtn = createButton({
        label: 'NEXT ROUND',
        variant: 'primary',
        icon: 'play',
        keyCap: 'ENTER',
        onClick: () => simulator.dismissRoundEnd()
    });
    foot.append(dismissBtn, nextBtn);

    body.append(head, hero, hr1, statsGrid, hr2, mvpRow, foot);
    backdrop.appendChild(card);
    rootEl.appendChild(backdrop);

    let activeRoundId = null;
    let countRafId = null;
    let rankFlashTimer = null;

    function stopAnimations() {
        if (countRafId != null) {
            cancelAnimationFrame(countRafId);
            countRafId = null;
        }
        if (rankFlashTimer != null) {
            clearTimeout(rankFlashTimer);
            rankFlashTimer = null;
        }
    }

    function runCountUp(targetScore, targetRankDelta) {
        stopAnimations();
        if (prefersReducedMotion()) {
            stScore.val.textContent = Number(targetScore || 0).toLocaleString('en-US');
            stRank.val.textContent = `+${targetRankDelta || 0} RP`;
            stRank.val.classList.remove('ui-re__stat-val--gain');
            return;
        }

        stRank.val.classList.add('ui-re__stat-val--gain');
        rankFlashTimer = setTimeout(() => {
            stRank.val.classList.remove('ui-re__stat-val--gain');
            rankFlashTimer = null;
        }, 1100);

        const start = performance.now();
        const duration = 400;
        const step = (now) => {
            const t = Math.min(1, (now - start) / duration);
            const eased = 1 - Math.pow(1 - t, 3);
            stScore.val.textContent = Math.round((targetScore || 0) * eased).toLocaleString('en-US');
            stRank.val.textContent = `+${Math.round((targetRankDelta || 0) * eased)} RP`;
            if (t < 1) {
                countRafId = requestAnimationFrame(step);
            } else {
                countRafId = null;
            }
        };
        countRafId = requestAnimationFrame(step);
    }

    function render(data) {
        if (!data) {
            if (activeRoundId !== null) {
                stopAnimations();
                activeRoundId = null;
                backdrop.hidden = true;
                card.classList.remove('ui-round-end--enter');
            }
            return;
        }

        countdownEl.textContent = `NEXT ROUND 00:${formatSec(data.nextRoundSeconds)}`;

        // Only update countdown text in-place when ticking on the same roundEnd event
        if (data.id === activeRoundId) return;
        activeRoundId = data.id;

        modeRoundEl.textContent = `${data.modeLabel} // ROUND ${data.roundNumber}`;
        outcomeEl.textContent = data.outcome || 'ROUND COMPLETE';
        reasonEl.textContent = data.reason || '';

        scoreCol.textContent = '';
        if (data.teamBased) {
            scoreCol.innerHTML = `
                <div class="ui-re__team">
                    <span class="ui-label">ALPHA</span>
                    <span class="ui-re__team-num">${data.scoreAlpha}</span>
                </div>
                <span class="ui-re__score-sep">—</span>
                <div class="ui-re__team">
                    <span class="ui-label">BRAVO</span>
                    <span class="ui-re__team-num">${data.scoreBravo}</span>
                </div>
            `;
        } else {
            const summary = document.createElement('span');
            summary.className = 'ui-re__solo-score';
            summary.textContent = data.soloSummary || data.modeLabel;
            scoreCol.appendChild(summary);
        }

        const st = data.stats || {};
        stKills.val.textContent = String(st.kills ?? 0);
        stKda.val.textContent = `${st.kills ?? 0} / ${st.deaths ?? 0} / ${st.assists ?? 0}`;

        const mvp = data.mvp || {};
        mvpVal.textContent = `[ ${mvp.name || 'OPERATIVE'} ]  ${mvp.kills ?? 0} K · ${Number(mvp.score ?? 0).toLocaleString('en-US')} PTS`;

        backdrop.hidden = false;
        card.classList.remove('ui-round-end--enter');
        void card.offsetWidth;
        card.classList.add('ui-round-end--enter');

        runCountUp(st.score ?? 0, data.rankDelta ?? 0);
        nextBtn.buttonEl.focus();
    }

    render(store.getState().roundEnd);
    const unsub = store.subscribe('roundEnd', render);

    const onKeyDown = (e) => {
        if (e.repeat) return;
        if (!store.getState().roundEnd) return;
        if (document.querySelector('.ui-modal-backdrop--open')) return;
        const tag = e.target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

        if (e.key === 'Escape' || e.key === 'Enter') {
            e.preventDefault();
            simulator.dismissRoundEnd();
        }
    };
    document.addEventListener('keydown', onKeyDown);

    return {
        destroy() {
            stopAnimations();
            unsub();
            document.removeEventListener('keydown', onKeyDown);
            backdrop.remove();
        }
    };
}
