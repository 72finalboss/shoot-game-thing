import { createButton, createGlassPanel, createRankBadge, createSelect } from '../components/index.js';
import { getRankMeta } from '../constants.js';

export function createRankedScreen(store, simulator) {
    const el = document.createElement('div');
    el.className = 'ui-screen-view ui-phase5-wrap';
    el.id = 'ui-screen-ranked';
    el.hidden = true;

    const grid = document.createElement('div');
    grid.className = 'ui-ranked-grid';

    // ==================== LEFT PROFILE PANEL ====================
    const profilePanel = createGlassPanel({ chamfer: true, dense: true });
    profilePanel.el.classList.add('ui-ranked-profile');
    profilePanel.el.addEventListener('mousedown', (e) => e.stopPropagation());

    const profHead = document.createElement('div');
    profHead.className = 'ui-ms-head';
    const profTitle = document.createElement('span');
    profTitle.className = 'ui-label';
    profTitle.style.color = 'var(--ink-primary)';
    profTitle.textContent = 'COMPETITIVE // STANDING';
    const divSeason = document.createElement('span');
    divSeason.className = 'ui-label';
    divSeason.textContent = 'SEASON 01';
    profHead.append(profTitle, divSeason);

    const hero = document.createElement('div');
    hero.className = 'ui-ranked-hero';
    const badgeSlot = document.createElement('div');
    const heroInfo = document.createElement('div');
    heroInfo.className = 'ui-ranked-hero__info';
    const tierTitle = document.createElement('span');
    tierTitle.className = 'ui-ranked-tier-title';
    const rpText = document.createElement('span');
    rpText.className = 'ui-label ui-mono';
    const barTrack = document.createElement('div');
    barTrack.className = 'ui-ranked-bar-track';
    const barFill = document.createElement('div');
    barFill.className = 'ui-ranked-bar-fill';
    barTrack.appendChild(barFill);
    heroInfo.append(tierTitle, rpText, barTrack);
    hero.append(badgeSlot, heroInfo);

    const placeRow = document.createElement('div');
    placeRow.className = 'ui-placement-row';
    const placeLbl = document.createElement('span');
    placeLbl.className = 'ui-label';
    const dotsWrap = document.createElement('div');
    dotsWrap.className = 'ui-placement-dots';
    placeRow.append(placeLbl, dotsWrap);

    const hr = document.createElement('div');
    hr.className = 'ui-hairline';

    const statsGrid = document.createElement('div');
    statsGrid.className = 'ui-ranked-stats';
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
    const stWinRate = makeStat('WIN RATE');
    const stKd = makeStat('K / D RATIO');
    const stPeak = makeStat('SEASON PEAK');
    const stMatches = makeStat('MATCHES');
    statsGrid.append(stWinRate.box, stKd.box, stPeak.box, stMatches.box);

    let badgeRef = null;
    let prevRankKey = null;
    const foot = document.createElement('div');
    foot.className = 'ui-ranked-foot';

    function queueRanked() {
        simulator.switchMode('ranked');
        store.setState((s) => ({
            queueModeSelected: true,
            queue: { ...s.queue, active: true, elapsedSeconds: 0, status: 'RANKED MATCHMAKING' }
        }));
        store.setScreen('queue');
    }

    const queueBtn = createButton({
        label: 'QUEUE RANKED',
        variant: 'primary',
        size: 'lg',
        fullWidth: true,
        icon: 'play',
        keyCap: 'ENTER',
        onClick: queueRanked
    });
    foot.append(queueBtn);

    profilePanel.body.append(profHead, hero, placeRow, hr, statsGrid, foot);

    // ==================== RIGHT LEADERBOARD PANEL ====================
    const lbPanel = createGlassPanel({ chamfer: true, dense: true });
    lbPanel.el.classList.add('ui-ranked-lb');
    lbPanel.el.addEventListener('mousedown', (e) => e.stopPropagation());

    const lbControls = document.createElement('div');
    lbControls.className = 'ui-lb-controls';
    const lbTitle = document.createElement('span');
    lbTitle.className = 'ui-label';
    lbTitle.style.color = 'var(--ink-primary)';
    lbTitle.textContent = 'REGIONAL LEADERBOARD';

    const filtersWrap = document.createElement('div');
    filtersWrap.className = 'ui-lb-filters';

    let searchQuery = '';
    let regionFilter = 'ALL';

    const searchInput = document.createElement('input');
    searchInput.type = 'text';
    searchInput.className = 'ui-lb-search';
    searchInput.placeholder = 'SEARCH OPERATIVE...';
    searchInput.setAttribute('aria-label', 'Search Leaderboard');
    searchInput.addEventListener('input', () => {
        searchQuery = searchInput.value.trim().toUpperCase();
        renderLeaderboard();
    });

    const regionSelect = createSelect({
        options: [
            { value: 'ALL', label: 'ALL REGIONS' },
            { value: 'ASIA', label: 'REGION // ASIA' },
            { value: 'EU', label: 'REGION // EU' },
            { value: 'NA', label: 'REGION // NA' }
        ],
        value: 'ALL',
        onChange: (v) => {
            regionFilter = v;
            renderLeaderboard();
        }
    });
    regionSelect.style.width = '184px';
    filtersWrap.append(searchInput, regionSelect);
    lbControls.append(lbTitle, filtersWrap);

    const colHead = document.createElement('div');
    colHead.className = 'ui-lb-cols';
    colHead.innerHTML = '<span>#</span><span>OPERATIVE</span><span>REG</span><span>STANDING</span><span class="ui-lb-num">RP</span><span class="ui-lb-num">W / L</span><span class="ui-lb-num">K/D</span>';

    const lbRowsEl = document.createElement('div');
    lbRowsEl.className = 'ui-lb-rows';

    const lbPinnedEl = document.createElement('div');
    lbPinnedEl.className = 'ui-lb-pinned';

    lbPanel.body.append(lbControls, colHead, lbRowsEl, lbPinnedEl);

    grid.append(profilePanel.el, lbPanel.el);
    el.appendChild(grid);

    function buildRowEl(entry) {
        const row = document.createElement('div');
        row.className = 'ui-lb-row' + (entry.isSelf ? ' ui-lb-row--self' : '');
        const meta = getRankMeta(entry.tier, entry.division);
        row.innerHTML = `
            <span>#${String(entry.rank).padStart(2, '0')}</span>
            <span>${entry.isSelf ? `[ ${entry.name} ]` : entry.name}</span>
            <span>${entry.region}</span>
            <span>${meta.fullLabel}</span>
            <span class="ui-lb-num">${entry.rp.toLocaleString('en-US')}</span>
            <span class="ui-lb-num">${entry.wins}/${entry.losses}</span>
            <span class="ui-lb-num">${entry.kd.toFixed(2)}</span>
        `;
        return row;
    }

    function renderProfile() {
        const s = store.getState();
        const r = s.rank;
        const st = s.rankedStats || {};
        const meta = getRankMeta(r.tier, r.division);
        const peakMeta = getRankMeta(st.peakTier || r.tier, st.peakDivision || r.division);

        badgeSlot.textContent = '';
        badgeRef = createRankBadge({ tier: r.tier, division: r.division, size: 72, showLabel: false });
        badgeSlot.appendChild(badgeRef);
        const nextRankKey = `${r.tier}:${r.division}`;
        if (prevRankKey !== null && prevRankKey !== nextRankKey) {
            setTimeout(() => badgeRef?.triggerTierUp(), 30);
        }
        prevRankKey = nextRankKey;

        tierTitle.textContent = meta.fullLabel;
        rpText.textContent = `${r.points} / ${r.nextTierThreshold} RP TO NEXT DIV`;
        barFill.style.transform = `scaleX(${Math.max(0, Math.min(1, r.points / (r.nextTierThreshold || 100)))})`;

        const done = r.placementsCompleted ?? 5;
        const total = r.placementsTotal ?? 5;
        placeLbl.textContent = `${done}/${total} PLACEMENTS`;
        dotsWrap.textContent = '';
        for (let i = 0; i < total; i++) {
            const dot = document.createElement('span');
            dot.className = 'ui-placement-dot' + (i < done ? ' ui-placement-dot--done' : '');
            dotsWrap.appendChild(dot);
        }

        const totalGames = (st.wins || 0) + (st.losses || 0);
        const wr = totalGames > 0 ? Math.round(((st.wins || 0) / totalGames) * 100) : 0;
        stWinRate.v.textContent = `${wr}%`;
        stKd.v.textContent = (st.kd || 0).toFixed(2);
        stPeak.v.textContent = peakMeta.fullLabel;
        stMatches.v.textContent = `${st.wins || 0}W · ${st.losses || 0}L`;
    }

    function renderLeaderboard() {
        const rows = store.getState().leaderboard || [];
        const filtered = rows.filter((r) => {
            if (regionFilter !== 'ALL' && r.region !== regionFilter) return false;
            if (searchQuery && !r.name.toUpperCase().includes(searchQuery)) return false;
            return true;
        });

        lbRowsEl.textContent = '';
        if (filtered.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'ui-lb-row';
            empty.style.gridColumn = '1 / -1';
            empty.textContent = 'NO OPERATIVES MATCH FILTER';
            lbRowsEl.appendChild(empty);
        } else {
            filtered.forEach((entry) => lbRowsEl.appendChild(buildRowEl(entry)));
        }

        const selfEntry = rows.find((r) => r.isSelf);
        lbPinnedEl.textContent = '';
        if (selfEntry) lbPinnedEl.appendChild(buildRowEl(selfEntry));
    }

    renderProfile();
    renderLeaderboard();

    const unsubs = [
        store.subscribe('rank', renderProfile),
        store.subscribe('leaderboard', renderLeaderboard)
    ];

    return {
        el,
        onEnter() {
            renderProfile();
            renderLeaderboard();
        },
        handleKey(e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                store.setScreen('menu');
                return true;
            }
            if (e.key === 'Enter' && document.activeElement !== searchInput) {
                e.preventDefault();
                queueRanked();
                return true;
            }
            return false;
        },
        destroy() {
            unsubs.forEach((u) => u());
            el.remove();
        }
    };
}
