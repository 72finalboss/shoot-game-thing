import { createEngineBridge } from './bridge.js';
import { mountDevPanel } from './devPanel.js';
import { mountUIEffects } from './effects.js';
import { mountHUD } from './hud/index.js';
import { mountRoundEnd } from './hud/roundEnd.js';
import { mountScreenRouter } from './screens/router.js';
import { createSimulator } from './simulator.js';
import { uiStore } from './store.js';

const TEST_BACKDROPS = {
    dusk: `
        <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
            <rect width="1440" height="900" fill="#131926"/>
            <polygon points="0,0 1440,0 1440,520 0,460" fill="#1b2436"/>
            <polygon points="0,420 260,260 520,450 220,580" fill="#233047"/>
            <polygon points="260,260 620,210 520,450" fill="#2b3a55"/>
            <polygon points="520,450 620,210 940,340 780,520" fill="#1f2a3d"/>
            <polygon points="620,210 1080,170 940,340" fill="#31425f"/>
            <polygon points="940,340 1080,170 1440,290 1240,490" fill="#26334a"/>
            <polygon points="0,560 380,470 740,620 420,900 0,900" fill="#151c29"/>
            <polygon points="380,470 860,440 740,620" fill="#1d2738"/>
            <polygon points="740,620 860,440 1240,490 1090,740" fill="#192231"/>
            <polygon points="1090,740 1240,490 1440,540 1440,900 920,900" fill="#111622"/>
            <polygon points="420,900 740,620 1090,740 920,900" fill="#171f2e"/>
        </svg>`,
    bright: `
        <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
            <rect width="1440" height="900" fill="#8ee3ff"/>
            <polygon points="0,0 760,0 520,310 0,270" fill="#b4f0ff"/>
            <polygon points="760,0 1440,0 1440,330 980,260" fill="#6fd6fa"/>
            <polygon points="0,420 310,240 610,410 340,560" fill="#67d49e"/>
            <polygon points="310,240 740,210 610,410" fill="#89e6b2"/>
            <polygon points="610,410 740,210 1110,330 880,520" fill="#52c18c"/>
            <polygon points="740,210 1240,180 1440,340 1110,330" fill="#7ce0a8"/>
            <polygon points="0,560 440,450 820,620 460,900 0,900" fill="#3da876"/>
            <polygon points="440,450 920,460 820,620" fill="#62cf97"/>
            <polygon points="820,620 920,460 1440,410 1440,900 960,900" fill="#47b884"/>
            <polygon points="460,900 820,620 960,900" fill="#379a6b"/>
        </svg>`,
    desert: `
        <svg viewBox="0 0 1440 900" preserveAspectRatio="xMidYMid slice">
            <rect width="1440" height="900" fill="#ffd18a"/>
            <polygon points="0,0 920,0 640,300 0,250" fill="#ffe4b5"/>
            <polygon points="920,0 1440,0 1440,320 1050,270" fill="#ffbf69"/>
            <polygon points="0,430 340,250 650,420 290,560" fill="#e68a5c"/>
            <polygon points="340,250 790,220 650,420" fill="#f5a273"/>
            <polygon points="650,420 790,220 1190,340 940,520" fill="#d97548"/>
            <polygon points="790,220 1440,260 1190,340" fill="#ef9666"/>
            <polygon points="0,560 480,470 860,640 480,900 0,900" fill="#c7643b"/>
            <polygon points="480,470 960,470 860,640" fill="#df7c50"/>
            <polygon points="860,640 960,470 1440,430 1440,900 990,900" fill="#b85630"/>
            <polygon points="480,900 860,640 990,900" fill="#aa4c28"/>
        </svg>`
};

function bootUI() {
    if (typeof document === 'undefined' || !document.body) return;
    if (document.getElementById('ui-root-overlay')) return;

    const overlay = document.createElement('div');
    overlay.id = 'ui-root-overlay';
    overlay.className = 'ui-root';

    const testBackdropEl = document.createElement('div');
    testBackdropEl.id = 'ui-test-backdrop';
    testBackdropEl.className = 'ui-test-backdrop';
    testBackdropEl.hidden = true;
    overlay.appendChild(testBackdropEl);

    document.body.appendChild(overlay);

    const bridge = createEngineBridge(uiStore);
    const simulator = createSimulator(uiStore);
    const effects = mountUIEffects(overlay, uiStore);
    const hud = mountHUD(overlay, uiStore, bridge);
    const roundEnd = mountRoundEnd(overlay, uiStore, simulator);
    const router = mountScreenRouter(overlay, uiStore, bridge, simulator);
    const devPanel = mountDevPanel(overlay, uiStore, simulator, bridge);

    function applyBackdrop(key) {
        const svg = TEST_BACKDROPS[key];
        if (!svg) {
            testBackdropEl.hidden = true;
            testBackdropEl.textContent = '';
            return;
        }
        testBackdropEl.innerHTML = svg;
        testBackdropEl.hidden = false;
    }
    applyBackdrop(uiStore.getState().testBackdrop);
    uiStore.subscribe('testBackdrop', applyBackdrop);

    bridge.start();

    const params = new URLSearchParams(window.location.search);
    const screenParam = params.get('screen');
    const validScreens = new Set([
        'menu', 'modeSelect', 'queue', 'loadout', 'profile', 'ranked', 'shop', 'battlePass',
        'settings', 'playing', 'paused', 'dead', 'results'
    ]);

    if (params.get('hud') === '1') {
        uiStore.setState({ screen: 'playing', hudPreview: true, hudVisible: true, skipLoader: true });
        document.body.classList.add('ui-hud-preview', 'ui-v2-hud', 'ui-skip-loader', 'ui-v2-menus');
        simulator.start();
    } else if (params.get('menu') === '1' || (screenParam && validScreens.has(screenParam))) {
        const target = (screenParam && validScreens.has(screenParam)) ? screenParam : 'menu';
        uiStore.setState({ skipLoader: true });
        uiStore.setScreen(target);
        if (target === 'playing' || target === 'paused' || target === 'dead') {
            simulator.start();
        }
    }
    if (params.get('dev') === '1' && window.__PROD__ !== true) {
        uiStore.setState({ devPanelOpen: true });
    }
    const reqBackdrop = params.get('backdrop');
    if (reqBackdrop && TEST_BACKDROPS[reqBackdrop]) {
        uiStore.setState({ testBackdrop: reqBackdrop });
    }
    if (params.get('loading') === '1') {
        const ls = document.getElementById('loading-screen');
        if (ls) {
            uiStore.setState({ skipLoader: false });
            document.body.classList.remove('ui-skip-loader');
            ls.classList.remove('hidden', 'exiting', 'fade-out');
            ls.classList.add('ui-loader--hold');
            ls.style.display = 'block';
            ls.style.opacity = '1';
            const bar = document.getElementById('loading-bar');
            const pct = document.getElementById('loading-percent');
            const st = document.getElementById('ld-state');
            if (bar) bar.style.width = '68%';
            if (pct) pct.textContent = '68%';
            if (st) st.textContent = 'ACQUIRING ASSETS';
        }
    }

    window.UI = {
        store: uiStore,
        bridge,
        simulator,
        effects,
        hud,
        roundEnd,
        router,
        devPanel
    };
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootUI, { once: true });
} else {
    bootUI();
}
