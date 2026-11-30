import { createGlassPanel, createKeyCap, createSelect, createToggle } from './components/index.js';
import { hfState } from './store.js';

const MODE_OPTIONS = [
    { id: 'tdm', label: 'TDM' },
    { id: 'tactical', label: 'TACTICAL' },
    { id: 'br', label: 'BR' },
    { id: 'coop', label: 'CO-OP' },
    { id: 'ffa', label: 'FFA' },
    { id: 'gungame', label: 'GG' }
];

export function mountDevPanel(rootEl, store, simulator, bridge) {
    if (typeof window !== 'undefined' && window.__PROD__ === true) {
        return { destroy() {} };
    }

    const { el, body } = createGlassPanel({ chamfer: true, dense: true });
    el.className += ' ui-dev-panel';
    el.id = 'ui-dev-panel';
    el.hidden = !store.getState().devPanelOpen;

    // Prevent clicks in Dev Panel from bubbling into game.js mousedown shooting/pointerlock
    el.addEventListener('mousedown', (e) => e.stopPropagation());

    // Header
    const head = document.createElement('div');
    head.className = 'ui-dev__head';
    const title = document.createElement('span');
    title.className = 'ui-label';
    title.style.color = 'var(--ink-primary)';
    title.textContent = 'DEV // HUD DEBUGGER';
    head.append(title, createKeyCap('`'));

    // Toggles
    const togglePreview = createToggle({
        label: 'PREVIEW HUD',
        checked: store.getState().hudPreview,
        onChange: (checked) => {
            store.setState({
                hudPreview: checked,
                hudVisible: checked
            });
        }
    });
    const toggleSim = createToggle({
        label: 'MOCK LOOP (1HZ)',
        checked: store.getState().simRunning,
        onChange: (checked) => {
            if (checked) simulator.start();
            else simulator.stop();
        }
    });
    const toggleScore = createToggle({
        label: 'SCOREBOARD (TAB)',
        checked: store.getState().scoreboardOpen,
        onChange: (checked) => store.setState({ scoreboardOpen: checked })
    });

    // Screen Switcher
    const scrLabel = document.createElement('span');
    scrLabel.className = 'ui-label';
    scrLabel.textContent = 'SCREEN';
    const scrGrid = document.createElement('div');
    scrGrid.className = 'ui-dev__screens';
    const screenBtns = new Map();
    const SCREEN_OPTS = [
        { id: 'menu', label: 'MENU' },
        { id: 'modeSelect', label: 'MODE' },
        { id: 'queue', label: 'QUEUE' },
        { id: 'settings', label: 'SET' },
        { id: 'loadout', label: 'LOAD' },
        { id: 'ranked', label: 'RANK' },
        { id: 'shop', label: 'SHOP' },
        { id: 'battlePass', label: 'PASS' },
        { id: 'playing', label: 'PLAY' },
        { id: 'paused', label: 'PAUSE' },
        { id: 'dead', label: 'DEAD' },
        { id: 'results', label: 'RES' }
    ];
    SCREEN_OPTS.forEach((sc) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ui-dev__btn';
        b.textContent = sc.label;
        b.addEventListener('click', () => {
            if (sc.id === 'playing') {
                if (typeof window === 'undefined' || !window.BRBridge?.playerHasDeployed) simulator.start();
                bridge.enterMatch();
            } else {
                store.setScreen(sc.id);
            }
        });
        screenBtns.set(sc.id, b);
        scrGrid.appendChild(b);
    });

    // Mode Switcher
    const modeLabel = document.createElement('span');
    modeLabel.className = 'ui-label';
    modeLabel.textContent = 'GAMEMODE';
    const modeGrid = document.createElement('div');
    modeGrid.className = 'ui-dev__modes';
    const modeBtns = new Map();
    MODE_OPTIONS.forEach((m) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ui-dev__btn';
        b.textContent = m.label;
        b.addEventListener('click', () => simulator.switchMode(m.id));
        modeBtns.set(m.id, b);
        modeGrid.appendChild(b);
    });

    // Backdrop Selector for Contrast Verification
    const backdropSelect = createSelect({
        label: 'SCENE BACKDROP',
        options: [
            { value: 'live', label: 'LIVE 3D SCENE' },
            { value: 'bright', label: 'BRIGHT SKY (TEST)' },
            { value: 'dusk', label: 'DUSK SLATE (TEST)' },
            { value: 'desert', label: 'SUNLIT DESERT (TEST)' }
        ],
        value: store.getState().testBackdrop,
        onChange: (val) => store.setState({ testBackdrop: val })
    });

    // Currency Setter (updates real CaseSystem + UIStore credits)
    const curHead = document.createElement('div');
    curHead.className = 'ui-dev__cur-head';
    const curLabel = document.createElement('span');
    curLabel.className = 'ui-label';
    curLabel.textContent = 'CURRENCY (CR)';
    const curValEl = document.createElement('span');
    curValEl.className = 'ui-dev__cur-val';
    curHead.append(curLabel, curValEl);

    const curRow = document.createElement('div');
    curRow.className = 'ui-dev__cur-row';
    const curInput = document.createElement('input');
    curInput.type = 'number';
    curInput.min = '0';
    curInput.step = '100';
    curInput.className = 'ui-dev__cur-input';
    curInput.placeholder = 'Credits...';
    curInput.value = String(store.getState().currency || 0);
    const curSetBtn = document.createElement('button');
    curSetBtn.type = 'button';
    curSetBtn.className = 'ui-dev__btn ui-dev__cur-set';
    curSetBtn.textContent = 'SET CR';
    const applyCurrencyInput = () => {
        const val = Math.max(0, Math.floor(Number(curInput.value) || 0));
        store.setCurrency(val);
        curInput.value = String(val);
    };
    curSetBtn.addEventListener('click', applyCurrencyInput);
    curInput.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') applyCurrencyInput();
    });
    curRow.append(curInput, curSetBtn);

    const curPresets = document.createElement('div');
    curPresets.className = 'ui-dev__modes';
    [
        { label: '0', fn: () => store.setCurrency(0) },
        { label: '1K', fn: () => store.setCurrency(1000) },
        { label: '10K', fn: () => store.setCurrency(10000) },
        { label: '100K', fn: () => store.setCurrency(100000) },
        { label: '+1K', fn: () => store.setCurrency((store.getState().currency || 0) + 1000) }
    ].forEach((pr) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ui-dev__btn';
        b.textContent = pr.label;
        b.addEventListener('click', () => {
            pr.fn();
            curInput.value = String(store.getState().currency || 0);
        });
        curPresets.appendChild(b);
    });

    // Event Triggers Grid
    const evLabel = document.createElement('span');
    evLabel.className = 'ui-label';
    evLabel.textContent = 'EVENT TRIGGERS';
    const evGrid = document.createElement('div');
    evGrid.className = 'ui-dev__grid';

    const EVENTS = [
        { label: 'DAMAGE', fn: () => simulator.takeDamage(40) },
        { label: 'HEAL', fn: () => simulator.heal() },
        { label: 'FIRE', fn: () => simulator.fireShot() },
        { label: 'LOW AMMO', fn: () => simulator.triggerLowAmmo() },
        { label: 'RELOAD', fn: () => simulator.reload() },
        { label: 'HIT', fn: () => simulator.triggerHit('normal') },
        { label: 'HEADSHOT', fn: () => simulator.triggerHit('headshot') },
        { label: 'KILL', fn: () => simulator.triggerKill() },
        { label: 'INTERACT', fn: () => simulator.toggleInteraction() },
        { label: 'LAST 10S', fn: () => simulator.triggerLast10s() },
        { label: 'ROUND END', fn: () => simulator.triggerRoundEnd() },
        { label: 'PREVIEW TIER UP', fn: () => simulator.triggerRankUp() },
        { label: 'UNLOCK ITEM', fn: () => simulator.unlockItem() }
    ];
    EVENTS.forEach((ev) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ui-dev__btn';
        b.textContent = ev.label;
        b.addEventListener('click', ev.fn);
        evGrid.appendChild(b);
    });

    // Live Telemetry Footer (direct DOM update only when open, zero store writes)
    const telemetry = document.createElement('div');
    telemetry.className = 'ui-dev__telemetry';
    const writesEl = document.createElement('span');
    const fpsEl = document.createElement('span');
    telemetry.append(writesEl, fpsEl);

    body.append(
        head,
        togglePreview,
        toggleSim,
        toggleScore,
        scrLabel,
        scrGrid,
        modeLabel,
        modeGrid,
        curHead,
        curRow,
        curPresets,
        backdropSelect,
        evLabel,
        evGrid,
        telemetry
    );
    rootEl.appendChild(el);

    function syncCurrencyDisplay(amount) {
        const val = Math.max(0, Math.floor(Number(amount) || 0));
        curValEl.textContent = `${val.toLocaleString('en-US')} CR`;
        if (document.activeElement !== curInput) {
            curInput.value = String(val);
        }
    }
    syncCurrencyDisplay(store.getState().currency);

    function syncActiveMode(modeId) {
        modeBtns.forEach((btn, id) => {
            btn.classList.toggle('ui-dev__btn--active', id === modeId);
        });
    }
    syncActiveMode(store.getState().mode);

    function syncActiveScreen(screenId) {
        screenBtns.forEach((btn, id) => {
            btn.classList.toggle('ui-dev__btn--active', id === screenId);
        });
    }
    syncActiveScreen(store.getState().screen);

    let lastTelemetryDraw = 0;
    const unsubHF = bridge.registerHFDriver((hf) => {
        if (el.hidden) return;
        const now = performance.now();
        if (now - lastTelemetryDraw < 200) return;
        lastTelemetryDraw = now;
        writesEl.textContent = `HUD WRITES: ${store.getState().hudRenderCount}`;
        fpsEl.textContent = `HF ${hf.fps} FPS`;
    });

    const unsubs = [
        store.subscribe('devPanelOpen', (open) => {
            el.hidden = !open;
            if (open) {
                writesEl.textContent = `HUD WRITES: ${store.getState().hudRenderCount}`;
                fpsEl.textContent = `HF ${hfState.fps} FPS`;
            }
        }),
        store.subscribe('hudPreview', (v) => togglePreview.setChecked(v, false)),
        store.subscribe('simRunning', (v) => toggleSim.setChecked(v, false)),
        store.subscribe('scoreboardOpen', (v) => toggleScore.setChecked(v, false)),
        store.subscribe('mode', syncActiveMode),
        store.subscribe('screen', syncActiveScreen),
        store.subscribe('currency', syncCurrencyDisplay),
        store.subscribe('testBackdrop', (v) => backdropSelect.setValue(v, false))
    ];

    const onBackquote = (e) => {
        if (e.code !== 'Backquote' || e.repeat) return;
        const tag = e.target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        store.setState((s) => ({ devPanelOpen: !s.devPanelOpen }));
    };
    document.addEventListener('keydown', onBackquote);

    return {
        destroy() {
            document.removeEventListener('keydown', onBackquote);
            unsubHF();
            unsubs.forEach((u) => u());
            el.remove();
        }
    };
}
