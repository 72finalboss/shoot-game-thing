import {
    createButton,
    createGlassPanel,
    createRankBadge
} from '../components/index.js';
import { getRankMeta } from '../constants.js';

const PROFILE_MAPS = Object.freeze([
    { id: 'resoforge', name: 'RESOFORGE TDM', tag: 'TACTICAL WAREHOUSE' },
    { id: 'city_1', name: 'DOWNTOWN CITY', tag: 'URBAN WARFARE' },
    { id: 'arena', name: 'COMBAT ARENA', tag: 'TACTICAL ARENA' },
    { id: 'warface', name: 'WARFACE DEPOT', tag: 'PVP WARZONE' },
    { id: 'residence', name: 'SANZIO COMPLEX', tag: 'CQB RESIDENTIAL' },
    { id: 'citymap', name: 'CITY MAP', tag: 'VOXEL METROPOLIS' },
    { id: 'kitchen', name: 'KITCHEN ARENA', tag: 'LOW GRAVITY' },
    { id: 'range', name: 'SHOOTING RANGE', tag: 'TRAINING FACILITY' }
]);

const FALLBACK_GUNS = Object.freeze([
    { id: 'an94', name: 'AN-94 ABAKAN', cls: 'AR' },
    { id: 'dsr1', name: 'DSR-1 PRECISION', cls: 'SR' },
    { id: 'm4a1', name: 'M4A1 ASSAULT', cls: 'CARBINE' },
    { id: 'beryl', name: 'FB BERYL M762', cls: 'AR' },
    { id: 'vector', name: 'KRISS VECTOR', cls: 'SMG' },
    { id: 'mp5sd', name: 'MP5-SD', cls: 'SMG' },
    { id: 'awp', name: 'AWP', cls: 'SR' },
    { id: 'barrett', name: 'BARRETT M82', cls: 'SR' },
    { id: 'akm', name: 'AKM', cls: 'AR' },
    { id: 'scarl', name: 'SCAR-L', cls: 'AR' },
    { id: 'scarh', name: 'SCAR-H', cls: 'BR' },
    { id: 'aug', name: 'AUG A3', cls: 'AR' },
    { id: 'famas', name: 'FAMAS F1', cls: 'AR' },
    { id: 'g36', name: 'HK G36', cls: 'AR' },
    { id: 'ace32', name: 'ACE 32', cls: 'AR' },
    { id: 'asval', name: 'AS VAL', cls: 'AR' },
    { id: 'p90', name: 'FN P90', cls: 'SMG' },
    { id: 'ump45', name: 'HK UMP-45', cls: 'SMG' },
    { id: 'deagle', name: 'DESERT EAGLE', cls: 'PISTOL' },
    { id: 'karambit', name: 'KARAMBIT', cls: 'MELEE' }
]);

const SEARCH_DEBOUNCE_MS = 2000;

function getAllGunsCatalog() {
    const map = new Map();
    FALLBACK_GUNS.forEach((g) => map.set(g.id.toLowerCase(), g));
    if (typeof window !== 'undefined' && window.WEAPONS) {
        Object.entries(window.WEAPONS).forEach(([k, w]) => {
            if (!w || !w.name) return;
            const key = k.toLowerCase();
            if (!map.has(key)) {
                map.set(key, {
                    id: key,
                    name: String(w.name).toUpperCase(),
                    cls: String(w.type || 'WEAPON').toUpperCase()
                });
            }
        });
    }
    return Array.from(map.values());
}

export function createProfileScreen(store) {
    const el = document.createElement('div');
    el.className = 'ui-screen-view ui-phase5-wrap';
    el.id = 'ui-screen-profile';
    el.hidden = true;

    const grid = document.createElement('div');
    grid.className = 'ui-profile-grid';

    // ==================== LEFT COLUMN: OPERATOR DOSSIER ====================
    const leftPanel = createGlassPanel({ chamfer: true, dense: true });
    leftPanel.el.classList.add('ui-profile-panel');
    leftPanel.el.addEventListener('mousedown', (e) => e.stopPropagation());

    const leftKicker = document.createElement('span');
    leftKicker.className = 'ui-label';
    leftKicker.style.color = 'var(--ink-primary)';
    leftKicker.textContent = 'OPERATOR DOSSIER // SERVICE RECORD';

    // Editable Callsign
    const nameGroup = document.createElement('div');
    nameGroup.className = 'ui-profile-name-row';
    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.maxLength = 18;
    nameInput.className = 'ui-profile-name-input';
    nameInput.setAttribute('aria-label', 'Operator Callsign');

    const saveNameBtn = createButton({
        label: 'SAVE NAME',
        variant: 'ghost',
        icon: 'check',
        onClick: () => {
            store.updatePlayerProfile({ name: nameInput.value });
            flashSaved('CALLSIGN UPDATED');
        }
    });
    saveNameBtn.buttonEl.style.minHeight = '36px';
    nameInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            store.updatePlayerProfile({ name: nameInput.value });
            nameInput.blur();
            flashSaved('CALLSIGN UPDATED');
        }
    });
    nameGroup.append(nameInput, saveNameBtn);

    // Current Rank + Best Rank Achieved side-by-side
    const ranksGrid = document.createElement('div');
    ranksGrid.className = 'ui-profile-ranks-grid';

    const curRankBox = document.createElement('div');
    curRankBox.className = 'ui-profile-rank-box';
    const rankBadgeSlot = document.createElement('div');
    const rankMetaCol = document.createElement('div');
    rankMetaCol.className = 'ui-profile-rank-meta';
    const curRankTag = document.createElement('span');
    curRankTag.className = 'ui-label';
    curRankTag.textContent = 'CURRENT RANK';
    const rankLabelEl = document.createElement('span');
    rankLabelEl.className = 'ui-profile-rank-title';
    const rankRpEl = document.createElement('span');
    rankRpEl.className = 'ui-label';
    const rankTrack = document.createElement('div');
    rankTrack.className = 'ui-profile-rp-track';
    const rankFill = document.createElement('div');
    rankFill.className = 'ui-profile-rp-fill';
    rankTrack.appendChild(rankFill);
    rankMetaCol.append(curRankTag, rankLabelEl, rankRpEl, rankTrack);
    curRankBox.append(rankBadgeSlot, rankMetaCol);

    const bestRankBox = document.createElement('div');
    bestRankBox.className = 'ui-profile-rank-box';
    const bestBadgeSlot = document.createElement('div');
    const bestMetaCol = document.createElement('div');
    bestMetaCol.className = 'ui-profile-rank-meta';
    const bestRankTag = document.createElement('span');
    bestRankTag.className = 'ui-label';
    bestRankTag.textContent = 'BEST RANK ACHIEVED';
    const bestRankLabelEl = document.createElement('span');
    bestRankLabelEl.className = 'ui-profile-rank-title';
    const bestRankSubEl = document.createElement('span');
    bestRankSubEl.className = 'ui-label';
    bestRankSubEl.textContent = 'CAREER PEAK';
    bestMetaCol.append(bestRankTag, bestRankLabelEl, bestRankSubEl);
    bestRankBox.append(bestBadgeSlot, bestMetaCol);

    ranksGrid.append(curRankBox, bestRankBox);

    // Combat Stats Grid
    const statsGrid = document.createElement('div');
    statsGrid.className = 'ui-profile-stats';

    function makeStatCell(labelText) {
        const cell = document.createElement('div');
        cell.className = 'ui-profile-stat';
        const lbl = document.createElement('span');
        lbl.className = 'ui-label';
        lbl.textContent = labelText;
        const val = document.createElement('span');
        val.className = 'ui-profile-stat__val';
        cell.append(lbl, val);
        return { cell, val };
    }

    const stMatches = makeStatCell('TOTAL MATCHES PLAYED');
    const stKD = makeStatCell('AVG K/D RATIO');
    const stWinRate = makeStatCell('WIN RATE');
    const stKills = makeStatCell('ELIMINATIONS');
    statsGrid.append(stMatches.cell, stKD.cell, stWinRate.cell, stKills.cell);

    // Active Favorites Summary Strip
    const sigBox = document.createElement('div');
    sigBox.className = 'ui-profile-signature';
    const sigMapRow = document.createElement('div');
    sigMapRow.className = 'ui-profile-sig-row';
    const sigMapLbl = document.createElement('span');
    sigMapLbl.className = 'ui-label';
    sigMapLbl.textContent = 'FAVORITE MAP';
    const sigMapVal = document.createElement('span');
    sigMapVal.className = 'ui-profile-sig-val';
    sigMapRow.append(sigMapLbl, sigMapVal);

    const sigGunsRow = document.createElement('div');
    sigGunsRow.className = 'ui-profile-sig-row';
    const sigGunsLbl = document.createElement('span');
    sigGunsLbl.className = 'ui-label';
    sigGunsLbl.textContent = 'FAVORITE GUNS';
    const sigGunsVal = document.createElement('span');
    sigGunsVal.className = 'ui-profile-sig-val';
    sigGunsRow.append(sigGunsLbl, sigGunsVal);

    const savedNote = document.createElement('div');
    savedNote.className = 'ui-shop-status';

    sigBox.append(sigMapRow, sigGunsRow, savedNote);
    leftPanel.body.append(leftKicker, nameGroup, ranksGrid, statsGrid, sigBox);

    // ==================== RIGHT COLUMN: SEARCH-TO-SET FAVORITES ====================
    const rightPanel = createGlassPanel({ chamfer: true, dense: true });
    rightPanel.el.classList.add('ui-profile-panel');
    rightPanel.el.addEventListener('mousedown', (e) => e.stopPropagation());

    // --- Favorite Map Search Section ---
    const mapHead = document.createElement('div');
    mapHead.className = 'ui-profile-sec-head';
    const mapTitle = document.createElement('span');
    mapTitle.className = 'ui-label';
    mapTitle.style.color = 'var(--ink-primary)';
    mapTitle.textContent = 'SET FAVORITE MAP';
    const mapStatus = document.createElement('span');
    mapStatus.className = 'ui-label';
    mapStatus.textContent = 'SEARCH TO SELECT';
    mapHead.append(mapTitle, mapStatus);

    const mapSelectedWrap = document.createElement('div');
    mapSelectedWrap.className = 'ui-profile-selected-row';

    const mapSearchInput = document.createElement('input');
    mapSearchInput.type = 'search';
    mapSearchInput.className = 'ui-profile-search-input';
    mapSearchInput.placeholder = 'SEARCH MAP NAME (DISPLAYS 2S AFTER TYPING)...';
    mapSearchInput.setAttribute('aria-label', 'Search Favorite Map');

    const mapResults = document.createElement('div');
    mapResults.className = 'ui-profile-search-results';

    // --- Favorite Guns Search Section ---
    const gunHead = document.createElement('div');
    gunHead.className = 'ui-profile-sec-head';
    const gunTitle = document.createElement('span');
    gunTitle.className = 'ui-label';
    gunTitle.style.color = 'var(--ink-primary)';
    gunTitle.textContent = 'SET FAVORITE GUNS';
    const gunCountEl = document.createElement('span');
    gunCountEl.className = 'ui-label';
    gunHead.append(gunTitle, gunCountEl);

    const gunSelectedWrap = document.createElement('div');
    gunSelectedWrap.className = 'ui-profile-selected-row';

    const gunSearchInput = document.createElement('input');
    gunSearchInput.type = 'search';
    gunSearchInput.className = 'ui-profile-search-input';
    gunSearchInput.placeholder = 'SEARCH WEAPON NAME (DISPLAYS 2S AFTER TYPING)...';
    gunSearchInput.setAttribute('aria-label', 'Search Favorite Guns');

    const gunResults = document.createElement('div');
    gunResults.className = 'ui-profile-search-results';

    rightPanel.body.append(
        mapHead, mapSelectedWrap, mapSearchInput, mapResults,
        gunHead, gunSelectedWrap, gunSearchInput, gunResults
    );

    grid.append(leftPanel.el, rightPanel.el);
    el.appendChild(grid);

    let savedTimer = null;
    let mapSearchTimer = null;
    let gunSearchTimer = null;
    let activeMapQuery = '';
    let activeGunQuery = '';
    let mapQueryReady = false;
    let gunQueryReady = false;

    function flashSaved(msg) {
        if (savedTimer) clearTimeout(savedTimer);
        savedNote.textContent = msg;
        savedTimer = setTimeout(() => {
            savedNote.textContent = '';
        }, 2200);
    }

    function renderMapResults() {
        const p = store.getState().playerProfile;
        mapResults.textContent = '';

        if (!activeMapQuery) {
            const empty = document.createElement('div');
            empty.className = 'ui-profile-empty';
            empty.textContent = 'TYPE A MAP NAME ABOVE TO SEARCH.';
            mapResults.appendChild(empty);
            mapStatus.textContent = 'SEARCH TO SELECT';
            return;
        }
        if (!mapQueryReady) {
            const wait = document.createElement('div');
            wait.className = 'ui-profile-empty';
            wait.textContent = 'HOLDING 2.0S BEFORE DISPLAYING MATCHES...';
            mapResults.appendChild(wait);
            mapStatus.textContent = 'WAIT 2.0S...';
            return;
        }

        const q = activeMapQuery.toLowerCase();
        const matches = PROFILE_MAPS.filter((m) => m.name.toLowerCase().includes(q) || m.tag.toLowerCase().includes(q) || m.id.toLowerCase().includes(q));
        mapStatus.textContent = `${matches.length} MATCH${matches.length === 1 ? '' : 'ES'}`;

        if (matches.length === 0) {
            const none = document.createElement('div');
            none.className = 'ui-profile-empty';
            none.textContent = 'NO MAPS MATCH YOUR SEARCH.';
            mapResults.appendChild(none);
            return;
        }

        const gridWrap = document.createElement('div');
        gridWrap.className = 'ui-profile-chip-grid ui-profile-chip-grid--maps';
        matches.forEach((mp) => {
            const active = mp.id === p.favoriteMap;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `ui-profile-chip${active ? ' ui-profile-chip--active' : ''}`;
            btn.dataset.mapId = mp.id;
            const n = document.createElement('span');
            n.className = 'ui-profile-chip__name';
            n.textContent = mp.name;
            const t = document.createElement('span');
            t.className = 'ui-profile-chip__sub';
            t.textContent = active ? '★ FAVORITE' : mp.tag;
            btn.append(n, t);
            btn.addEventListener('click', () => {
                store.updatePlayerProfile({ favoriteMap: mp.id });
                flashSaved(`FAVORITE MAP // ${mp.name}`);
            });
            gridWrap.appendChild(btn);
        });
        mapResults.appendChild(gridWrap);
    }

    function renderGunResults() {
        const p = store.getState().playerProfile;
        const curGuns = Array.isArray(p.favoriteGuns) ? p.favoriteGuns : [];
        gunResults.textContent = '';

        if (!activeGunQuery) {
            const empty = document.createElement('div');
            empty.className = 'ui-profile-empty';
            empty.textContent = 'TYPE A WEAPON NAME ABOVE TO SEARCH.';
            gunResults.appendChild(empty);
            return;
        }
        if (!gunQueryReady) {
            const wait = document.createElement('div');
            wait.className = 'ui-profile-empty';
            wait.textContent = 'HOLDING 2.0S BEFORE DISPLAYING MATCHES...';
            gunResults.appendChild(wait);
            return;
        }

        const q = activeGunQuery.toLowerCase();
        const catalog = getAllGunsCatalog();
        const matches = catalog.filter((g) => g.name.toLowerCase().includes(q) || g.id.toLowerCase().includes(q) || g.cls.toLowerCase().includes(q));

        if (matches.length === 0) {
            const none = document.createElement('div');
            none.className = 'ui-profile-empty';
            none.textContent = 'NO WEAPONS MATCH YOUR SEARCH.';
            gunResults.appendChild(none);
            return;
        }

        const gridWrap = document.createElement('div');
        gridWrap.className = 'ui-profile-chip-grid ui-profile-chip-grid--guns';
        matches.slice(0, 9).forEach((gun) => {
            const active = curGuns.includes(gun.id);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `ui-profile-chip${active ? ' ui-profile-chip--active' : ''}`;
            btn.dataset.gunId = gun.id;
            const n = document.createElement('span');
            n.className = 'ui-profile-chip__name';
            n.textContent = gun.name;
            const t = document.createElement('span');
            t.className = 'ui-profile-chip__sub';
            t.textContent = active ? '★ FAVORITE' : gun.cls;
            btn.append(n, t);
            btn.addEventListener('click', () => {
                let next;
                if (active) {
                    next = curGuns.filter((id) => id !== gun.id);
                } else if (curGuns.length >= 3) {
                    next = [...curGuns.slice(1), gun.id];
                } else {
                    next = [...curGuns, gun.id];
                }
                store.updatePlayerProfile({ favoriteGuns: next });
                flashSaved('FAVORITE GUNS UPDATED');
            });
            gridWrap.appendChild(btn);
        });
        gunResults.appendChild(gridWrap);
    }

    mapSearchInput.addEventListener('input', () => {
        if (mapSearchTimer) clearTimeout(mapSearchTimer);
        activeMapQuery = mapSearchInput.value.trim();
        mapQueryReady = false;
        renderMapResults();
        if (!activeMapQuery) return;
        mapSearchTimer = setTimeout(() => {
            mapQueryReady = true;
            renderMapResults();
        }, SEARCH_DEBOUNCE_MS);
    });

    gunSearchInput.addEventListener('input', () => {
        if (gunSearchTimer) clearTimeout(gunSearchTimer);
        activeGunQuery = gunSearchInput.value.trim();
        gunQueryReady = false;
        renderGunResults();
        if (!activeGunQuery) return;
        gunSearchTimer = setTimeout(() => {
            gunQueryReady = true;
            renderGunResults();
        }, SEARCH_DEBOUNCE_MS);
    });

    function render() {
        const s = store.getState();
        const p = s.playerProfile;
        const rank = s.rank;
        const curMeta = getRankMeta(rank.tier, rank.division);
        const bestRank = p.bestRank || { tier: 'diamond', division: 1 };
        const bestMeta = getRankMeta(bestRank.tier, bestRank.division);

        if (document.activeElement !== nameInput) {
            nameInput.value = p.name;
        }

        // Current Rank
        rankBadgeSlot.textContent = '';
        rankBadgeSlot.appendChild(createRankBadge({
            tier: rank.tier,
            division: rank.division,
            size: 46,
            showLabel: false
        }));
        rankLabelEl.textContent = curMeta.fullLabel;
        rankRpEl.textContent = `${rank.points} / ${rank.nextTierThreshold} RP`;
        const frac = Math.max(0, Math.min(1, rank.points / (rank.nextTierThreshold || 100)));
        rankFill.style.transform = `scaleX(${frac})`;

        // Best Rank Achieved
        bestBadgeSlot.textContent = '';
        bestBadgeSlot.appendChild(createRankBadge({
            tier: bestRank.tier,
            division: bestRank.division,
            size: 46,
            showLabel: false
        }));
        bestRankLabelEl.textContent = bestMeta.fullLabel;

        // Combat stats
        const kd = p.deaths > 0 ? (p.kills / p.deaths).toFixed(2) : p.kills.toFixed(2);
        const winPct = p.totalMatches > 0 ? ((p.wins / p.totalMatches) * 100).toFixed(1) : '0.0';
        stMatches.val.textContent = String(p.totalMatches);
        stKD.val.textContent = kd;
        stWinRate.val.textContent = `${winPct}%`;
        stKills.val.textContent = p.kills.toLocaleString('en-US');

        // Pinned Favorite Map
        const favMapObj = PROFILE_MAPS.find((m) => m.id === p.favoriteMap);
        sigMapVal.textContent = favMapObj ? favMapObj.name : 'NOT SET';
        mapSelectedWrap.textContent = '';
        if (favMapObj) {
            const pill = document.createElement('button');
            pill.type = 'button';
            pill.className = 'ui-profile-pill';
            pill.textContent = `★ ${favMapObj.name} ×`;
            pill.title = 'Remove Favorite Map';
            pill.addEventListener('click', () => {
                store.updatePlayerProfile({ favoriteMap: '' });
                flashSaved('FAVORITE MAP CLEARED');
            });
            mapSelectedWrap.appendChild(pill);
        } else {
            const none = document.createElement('span');
            none.className = 'ui-profile-none';
            none.textContent = 'NO FAVORITE MAP PINNED';
            mapSelectedWrap.appendChild(none);
        }

        // Pinned Favorite Guns
        const catalog = getAllGunsCatalog();
        const curGuns = Array.isArray(p.favoriteGuns) ? p.favoriteGuns : [];
        const favGunObjs = curGuns.map((id) => catalog.find((g) => g.id === id) || { id, name: id.toUpperCase() });
        sigGunsVal.textContent = favGunObjs.length > 0 ? favGunObjs.map((g) => g.name).join(' · ') : 'NOT SET';
        gunCountEl.textContent = `${curGuns.length} / 3 SELECTED`;

        gunSelectedWrap.textContent = '';
        if (favGunObjs.length > 0) {
            favGunObjs.forEach((gun) => {
                const pill = document.createElement('button');
                pill.type = 'button';
                pill.className = 'ui-profile-pill';
                pill.textContent = `★ ${gun.name} ×`;
                pill.title = `Remove ${gun.name}`;
                pill.addEventListener('click', () => {
                    store.updatePlayerProfile({ favoriteGuns: curGuns.filter((id) => id !== gun.id) });
                    flashSaved(`REMOVED // ${gun.name}`);
                });
                gunSelectedWrap.appendChild(pill);
            });
        } else {
            const none = document.createElement('span');
            none.className = 'ui-profile-none';
            none.textContent = 'NO FAVORITE GUNS PINNED';
            gunSelectedWrap.appendChild(none);
        }

        renderMapResults();
        renderGunResults();
    }

    const unsubs = [
        store.subscribe('playerProfile', render),
        store.subscribe('rank', render)
    ];

    render();

    return {
        el,
        onEnter() {
            render();
        },
        onLeave() {
            if (mapSearchTimer) clearTimeout(mapSearchTimer);
            if (gunSearchTimer) clearTimeout(gunSearchTimer);
        },
        handleKey(e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                store.setScreen('menu');
                return true;
            }
            return false;
        },
        destroy() {
            if (savedTimer) clearTimeout(savedTimer);
            if (mapSearchTimer) clearTimeout(mapSearchTimer);
            if (gunSearchTimer) clearTimeout(gunSearchTimer);
            unsubs.forEach((u) => u());
            el.remove();
        }
    };
}
