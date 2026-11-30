import { createButton, createRankBadge, createWordmark } from '../components/index.js';
import { getRankMeta } from '../constants.js';
import { createBattlePassScreen } from './battlePass.js';
import { createLoadoutScreen } from './loadout.js';
import { createMainMenuScreen } from './mainMenu.js';
import { createModeSelectScreen } from './modeSelect.js';
import { createDeathScreen, createPauseScreen, createResultsScreen } from './overlays.js';
import { createProfileScreen } from './profile.js';
import { createQueueScreen } from './queue.js';
import { createRankedScreen } from './ranked.js';
import { createRoomsScreen } from './rooms.js';
import { createSettingsScreen } from './settings.js';
import { createShopScreen } from './shop.js';

const SCREEN_BREADCRUMBS = {
    menu: 'COMMAND HUB',
    modeSelect: 'GAMEMODE SELECT',
    rooms: 'CUSTOM ROOMS // CREATE & JOIN',
    queue: 'MATCHMAKING QUEUE',
    loadout: 'ARMORY // LOADOUT',
    profile: 'OPERATOR PROFILE',
    ranked: 'RANKED HUB',
    shop: 'PROTOTYPE SHOP',
    battlePass: 'BATTLE PASS',
    settings: 'SYSTEM SETTINGS',
    results: 'MATCH RESULTS'
};

const SUB_BACK_SCREENS = new Set(['modeSelect', 'rooms', 'loadout', 'profile', 'ranked', 'shop', 'battlePass', 'settings']);

export function mountScreenRouter(rootEl, store, bridge, simulator) {
    const layer = document.createElement('div');
    layer.id = 'ui-screen-layer';

    // Topbar shared across full-screen menus (hidden in playing / paused / dead)
    const topbar = document.createElement('header');
    topbar.className = 'ui-menu-topbar';
    topbar.addEventListener('mousedown', (e) => e.stopPropagation());

    const topLeft = document.createElement('div');
    topLeft.className = 'ui-menu-topbar__left';
    const wordmarkEl = createWordmark();
    wordmarkEl.style.cursor = 'pointer';
    wordmarkEl.addEventListener('click', () => {
        if (store.getState().screen !== 'menu') store.setScreen('menu');
    });
    const crumbEl = document.createElement('span');
    crumbEl.className = 'ui-menu-topbar__crumb';
    const topBackBtn = createButton({
        label: 'MAIN MENU',
        variant: 'ghost',
        icon: 'arrow-left',
        keyCap: 'ESC',
        onClick: () => store.setScreen('menu')
    });
    topBackBtn.classList.add('ui-top-back-btn');
    topBackBtn.buttonEl.style.minHeight = '32px';
    topLeft.append(wordmarkEl, crumbEl, topBackBtn);

    const topRight = document.createElement('div');
    topRight.className = 'ui-menu-topbar__right';

    const curWrap = document.createElement('span');
    curWrap.className = 'ui-menu-currency';
    const curVal = document.createElement('span');
    const curTag = document.createElement('span');
    curTag.className = 'ui-menu-currency__tag';
    curTag.textContent = 'CR';
    curWrap.append(curVal, curTag);

    const topRank = document.createElement('button');
    topRank.type = 'button';
    topRank.className = 'ui-menu-top-rank ui-menu-top-rank--btn';
    topRank.title = 'Open Ranked Leaderboard';
    topRank.setAttribute('aria-label', 'Open Ranked Leaderboard');
    topRank.addEventListener('click', () => {
        store.setScreen(store.getState().screen === 'ranked' ? 'menu' : 'ranked');
    });
    const topBadgeSlot = document.createElement('div');
    const topRankLabel = document.createElement('span');
    topRankLabel.className = 'ui-menu-top-rank__label';
    topRank.append(topBadgeSlot, topRankLabel);

    topRight.append(curWrap, topRank);
    topbar.append(topLeft, topRight);

    const screens = {
        menu: createMainMenuScreen(store, bridge, simulator),
        modeSelect: createModeSelectScreen(store, bridge, simulator),
        rooms: createRoomsScreen(store, bridge, simulator),
        queue: createQueueScreen(store, bridge, simulator),
        loadout: createLoadoutScreen(store),
        profile: createProfileScreen(store),
        ranked: createRankedScreen(store, simulator),
        shop: createShopScreen(store),
        battlePass: createBattlePassScreen(store),
        settings: createSettingsScreen(store, bridge),
        paused: createPauseScreen(store, bridge, simulator),
        dead: createDeathScreen(store, bridge, simulator),
        results: createResultsScreen(store, bridge, simulator)
    };

    layer.appendChild(topbar);
    Object.values(screens).forEach((scr) => layer.appendChild(scr.el));
    rootEl.appendChild(layer);

    let displayedCurrency = store.getState().currency || 0;
    let curAnimRaf = null;

    function syncCurrency(currency, prevCurrency = null) {
        if (curAnimRaf != null) {
            cancelAnimationFrame(curAnimRaf);
            curAnimRaf = null;
        }
        const target = Number(currency || 0);
        const reduced = Boolean(store.getState().settings?.reducedMotion)
            || (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

        if (prevCurrency == null || reduced || prevCurrency === target) {
            displayedCurrency = target;
            curVal.textContent = target.toLocaleString('en-US');
            return;
        }

        const from = Number(displayedCurrency);
        curWrap.classList.remove('ui-menu-currency--pop');
        void curWrap.offsetWidth;
        curWrap.classList.add('ui-menu-currency--pop');
        const start = performance.now();
        const dur = 320;
        const step = (now) => {
            const t = Math.min(1, (now - start) / dur);
            const eased = 1 - Math.pow(1 - t, 3);
            const val = Math.round(from + (target - from) * eased);
            displayedCurrency = val;
            curVal.textContent = val.toLocaleString('en-US');
            if (t < 1) curAnimRaf = requestAnimationFrame(step);
            else curAnimRaf = null;
        };
        curAnimRaf = requestAnimationFrame(step);
    }

    function syncTopRank(rank) {
        const meta = getRankMeta(rank.tier, rank.division);
        topBadgeSlot.textContent = '';
        topBadgeSlot.appendChild(createRankBadge({
            tier: rank.tier,
            division: rank.division,
            size: 26,
            showLabel: false
        }));
        topRankLabel.textContent = meta.fullLabel;
    }

    let currentActiveId = null;

    function syncScreen(screenId) {
        if (currentActiveId && screens[currentActiveId] && currentActiveId !== screenId) {
            screens[currentActiveId].onLeave?.();
        }
        currentActiveId = screenId;

        const isPlaying = screenId === 'playing';
        const isLegacyLoadout = screenId === 'loadout';
        const isLegacyShop = screenId === 'shop';
        layer.hidden = isPlaying || isLegacyLoadout || isLegacyShop;

        const showTopbar = Boolean(SCREEN_BREADCRUMBS[screenId]) && !isLegacyLoadout && !isLegacyShop;
        topbar.hidden = !showTopbar;
        if (showTopbar) {
            crumbEl.textContent = `// ${SCREEN_BREADCRUMBS[screenId]}`;
            topBackBtn.hidden = !SUB_BACK_SCREENS.has(screenId);
            topRank.classList.toggle('ui-menu-top-rank--active', screenId === 'ranked');
        }

        Object.entries(screens).forEach(([id, scr]) => {
            const active = id === screenId;
            scr.el.hidden = !active;
            scr.el.classList.remove('ui-screen-view--enter');
            if (active) {
                void scr.el.offsetWidth;
                scr.el.classList.add('ui-screen-view--enter');
                scr.onEnter?.();
            }
        });
    }

    const init = store.getState();
    syncCurrency(init.currency);
    syncTopRank(init.rank);
    syncScreen(init.screen);

    const unsubs = [
        store.subscribe('screen', syncScreen),
        store.subscribe('currency', (next, prev) => syncCurrency(next, prev)),
        store.subscribe('rank', syncTopRank)
    ];

    const onKeyDown = (e) => {
        if (e.repeat) return;
        if (document.querySelector('.ui-modal-backdrop--open')) return;
        const target = e.target;
        if (target?.closest?.('#ui-dev-panel')) return;

        const tag = target?.tagName;
        if ((tag === 'INPUT' && target.type !== 'range') || tag === 'TEXTAREA' || tag === 'SELECT') {
            return;
        }

        const s = store.getState();
        const active = screens[s.screen];
        if (active && typeof active.handleKey === 'function') {
            const handled = active.handleKey(e);
            if (handled) return;
        }

        if (s.screen === 'playing' && e.key === 'Escape' && !s.scoreboardOpen && !s.roundEnd) {
            e.preventDefault();
            store.setScreen('paused');
        }
    };
    document.addEventListener('keydown', onKeyDown);

    return {
        destroy() {
            document.removeEventListener('keydown', onKeyDown);
            unsubs.forEach((u) => u());
            Object.values(screens).forEach((scr) => scr.destroy?.());
            layer.remove();
        }
    };
}
