import {
    createButton,
    createGlassPanel,
    createKeyCap,
    createSelect,
    createSlider,
    createTabs,
    createToggle
} from '../components/index.js';

const KEYBIND_DEFS = [
    { action: 'fire', label: 'PRIMARY FIRE' },
    { action: 'ads', label: 'AIM DOWN SIGHTS' },
    { action: 'reload', label: 'RELOAD WEAPON' },
    { action: 'interact', label: 'INTERACT / OBJECTIVE' },
    { action: 'crouch', label: 'CROUCH / SLIDE' },
    { action: 'sprint', label: 'TACTICAL SPRINT' },
    { action: 'jump', label: 'JUMP / MANTLE' },
    { action: 'scoreboard', label: 'SCOREBOARD' },
    { action: 'pause', label: 'PAUSE MENU' }
];

function formatKeyLabel(code) {
    if (!code) return '—';
    const map = {
        Mouse0: 'LMB',
        Mouse1: 'MMB',
        Mouse2: 'RMB',
        ShiftLeft: 'L-SHIFT',
        ShiftRight: 'R-SHIFT',
        ControlLeft: 'L-CTRL',
        ControlRight: 'R-CTRL',
        Space: 'SPACE',
        Tab: 'TAB',
        Escape: 'ESC'
    };
    if (map[code]) return map[code];
    if (code.startsWith('Key')) return code.slice(3).toUpperCase();
    if (code.startsWith('Digit')) return code.slice(5);
    return String(code).toUpperCase();
}

export function createSettingsScreen(store, bridge) {
    const el = document.createElement('div');
    el.className = 'ui-screen-view';
    el.id = 'ui-screen-settings';
    el.hidden = true;

    const shell = createGlassPanel({ chamfer: true, dense: true });
    shell.el.classList.add('ui-settings-shell');
    shell.el.addEventListener('mousedown', (e) => e.stopPropagation());

    const head = document.createElement('div');
    head.className = 'ui-settings-head';
    const title = document.createElement('span');
    title.className = 'ui-label';
    title.style.color = 'var(--ink-primary)';
    title.textContent = 'SYSTEM // SETTINGS';

    let activeTabId = 'controls';
    const panes = {};

    const tabs = createTabs({
        tabs: [
            { id: 'controls', label: 'CONTROLS' },
            { id: 'video', label: 'VIDEO' },
            { id: 'audio', label: 'AUDIO' },
            { id: 'gameplay', label: 'GAMEPLAY' }
        ],
        activeId: 'controls',
        onChange: (id) => {
            activeTabId = id;
            stopListening();
            Object.keys(panes).forEach((k) => {
                panes[k].hidden = k !== id;
            });
        }
    });
    head.append(title, tabs);

    const bodyWrap = document.createElement('div');
    bodyWrap.className = 'ui-settings-body';

    // ==================== CONTROLS PANE ====================
    const controlsPane = document.createElement('div');
    controlsPane.className = 'ui-settings-col';
    panes.controls = controlsPane;

    const sensSlider = createSlider({
        label: 'MOUSE SENSITIVITY',
        min: 0.2,
        max: 3.0,
        step: 0.05,
        value: store.getState().settings.sensitivity,
        unit: 'x',
        onChange: (v) => store.updateSettings({ sensitivity: v })
    });

    const kbTitle = document.createElement('span');
    kbTitle.className = 'ui-label';
    kbTitle.textContent = 'KEYBIND REMAPPING (CLICK ANY ACTION)';

    const kbList = document.createElement('div');
    kbList.className = 'ui-keybind-list';

    let listeningAction = null;
    let listenStartedAt = 0;
    const kbRowRefs = new Map();

    function stopListening() {
        if (!listeningAction) return;
        const prevAction = listeningAction;
        listeningAction = null;
        renderKeybindRow(prevAction);
    }

    function renderKeybindRow(action) {
        const ref = kbRowRefs.get(action);
        if (!ref) return;
        const code = store.getState().settings.keybinds?.[action];
        const isListening = listeningAction === action;
        ref.row.classList.toggle('ui-keybind-row--listening', isListening);
        ref.slot.textContent = '';
        if (isListening) {
            const msg = document.createElement('span');
            msg.className = 'ui-keybind-row__listen';
            msg.textContent = 'PRESS A KEY…';
            ref.slot.appendChild(msg);
        } else {
            ref.slot.appendChild(createKeyCap(formatKeyLabel(code)));
        }
    }

    function renderAllKeybinds() {
        KEYBIND_DEFS.forEach((def) => renderKeybindRow(def.action));
    }

    KEYBIND_DEFS.forEach((def) => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'ui-keybind-row';
        row.dataset.action = def.action;

        const lbl = document.createElement('span');
        lbl.className = 'ui-keybind-row__action';
        lbl.textContent = def.label;

        const slot = document.createElement('span');
        row.append(lbl, slot);

        row.addEventListener('click', (e) => {
            e.stopPropagation();
            if (listeningAction === def.action) {
                stopListening();
                return;
            }
            const prev = listeningAction;
            listeningAction = def.action;
            listenStartedAt = performance.now();
            if (prev) renderKeybindRow(prev);
            renderKeybindRow(def.action);
        });

        kbRowRefs.set(def.action, { row, slot });
        kbList.appendChild(row);
    });
    renderAllKeybinds();
    controlsPane.append(sensSlider, kbTitle, kbList);

    // ==================== VIDEO PANE ====================
    const videoPane = document.createElement('div');
    videoPane.className = 'ui-settings-grid';
    videoPane.hidden = true;
    panes.video = videoPane;

    const fovSlider = createSlider({
        label: 'FIELD OF VIEW',
        min: 65,
        max: 110,
        step: 1,
        value: store.getState().settings.fov,
        unit: '°',
        onChange: (v) => store.updateSettings({ fov: v })
    });
    const distSlider = createSlider({
        label: 'RENDER DISTANCE',
        min: 120,
        max: 400,
        step: 10,
        value: store.getState().settings.renderDistance,
        unit: 'M',
        onChange: (v) => store.updateSettings({ renderDistance: v })
    });
    const hudScaleSlider = createSlider({
        label: 'HUD SCALE',
        min: 80,
        max: 120,
        step: 5,
        value: Math.round((store.getState().settings.hudScale ?? 1) * 100),
        unit: '%',
        onChange: (v) => store.updateSettings({ hudScale: v / 100 })
    });
    const hudOpacitySlider = createSlider({
        label: 'HUD OPACITY',
        min: 50,
        max: 100,
        step: 5,
        value: Math.round((store.getState().settings.hudOpacity ?? 1) * 100),
        unit: '%',
        onChange: (v) => store.updateSettings({ hudOpacity: v / 100 })
    });
    const reducedMotionToggle = createToggle({
        label: 'REDUCED MOTION OVERRIDE',
        checked: Boolean(store.getState().settings.reducedMotion),
        onChange: (checked) => store.updateSettings({ reducedMotion: checked })
    });
    videoPane.append(fovSlider, distSlider, hudScaleSlider, hudOpacitySlider, reducedMotionToggle);

    // ==================== AUDIO PANE ====================
    const audioPane = document.createElement('div');
    audioPane.className = 'ui-settings-grid';
    audioPane.hidden = true;
    panes.audio = audioPane;

    const masterVolSlider = createSlider({
        label: 'MASTER VOLUME',
        min: 0,
        max: 100,
        step: 5,
        value: Math.round((store.getState().settings.masterVolume ?? 0.85) * 100),
        unit: '%',
        onChange: (v) => store.updateSettings({ masterVolume: v / 100 })
    });
    const sfxVolSlider = createSlider({
        label: 'SFX VOLUME',
        min: 0,
        max: 100,
        step: 5,
        value: Math.round((store.getState().settings.sfxVolume ?? 1.0) * 100),
        unit: '%',
        onChange: (v) => store.updateSettings({ sfxVolume: v / 100 })
    });
    audioPane.append(masterVolSlider, sfxVolSlider);

    // ==================== GAMEPLAY / CROSSHAIR CUSTOMIZER PANE ====================
    const gameplayPane = document.createElement('div');
    gameplayPane.className = 'ui-settings-grid';
    gameplayPane.hidden = true;
    panes.gameplay = gameplayPane;

    const chLeft = document.createElement('div');
    chLeft.className = 'ui-settings-col';

    const chRight = document.createElement('div');
    chRight.className = 'ui-settings-col';

    const previewLabel = document.createElement('span');
    previewLabel.className = 'ui-label';
    previewLabel.textContent = 'LIVE CROSSHAIR CONTRAST PREVIEW';

    const previewBox = document.createElement('div');
    previewBox.className = 'ui-ch-preview-box';
    const previewDark = document.createElement('div');
    previewDark.className = 'ui-ch-preview-box__dark';
    previewDark.innerHTML = '<span class="ui-ch-preview-tag">DUSK SLATE</span>';
    const previewBright = document.createElement('div');
    previewBright.className = 'ui-ch-preview-box__bright';
    previewBright.innerHTML = '<span class="ui-ch-preview-tag">BRIGHT SKY</span>';

    const previewReticle = document.createElement('div');
    previewReticle.className = 'ui-crosshair ui-ch-preview-reticle';
    previewReticle.id = 'ui-settings-crosshair-preview';
    previewReticle.innerHTML = `
        <span class="ui-ch-dot"></span>
        <span class="ui-ch-arm ui-ch-arm--top"></span>
        <span class="ui-ch-arm ui-ch-arm--bottom"></span>
        <span class="ui-ch-arm ui-ch-arm--left"></span>
        <span class="ui-ch-arm ui-ch-arm--right"></span>
        <span class="ui-ch-circle"></span>
    `;
    previewBox.append(previewDark, previewBright, previewReticle);

    const previewNote = document.createElement('span');
    previewNote.className = 'ui-label';
    previewNote.textContent = 'CHANGES PERSIST AUTOMATICALLY TO LOCALSTORAGE';
    chRight.append(previewLabel, previewBox, previewNote);

    const initCh = store.getState().settings.crosshair;
    const shapeSelect = createSelect({
        label: 'CROSSHAIR SHAPE',
        options: [
            { value: 'cross', label: 'CLASSIC CROSS' },
            { value: 't-cross', label: 'T-RETICLE' },
            { value: 'dot', label: 'CENTER DOT' },
            { value: 'circle', label: 'PRECISION CIRCLE' }
        ],
        value: initCh.shape,
        onChange: (shape) => store.updateSettings({ crosshair: { shape } })
    });
    const chSizeSlider = createSlider({
        label: 'RETICLE SIZE',
        min: 3,
        max: 16,
        step: 1,
        value: initCh.size,
        unit: 'PX',
        onChange: (size) => store.updateSettings({ crosshair: { size } })
    });
    const chGapSlider = createSlider({
        label: 'CENTER GAP',
        min: 0,
        max: 12,
        step: 1,
        value: initCh.gap,
        unit: 'PX',
        onChange: (gap) => store.updateSettings({ crosshair: { gap } })
    });
    const chThickSlider = createSlider({
        label: 'LINE THICKNESS',
        min: 1,
        max: 4,
        step: 1,
        value: initCh.thickness ?? 2,
        unit: 'PX',
        onChange: (thickness) => store.updateSettings({ crosshair: { thickness } })
    });
    const chOpacitySlider = createSlider({
        label: 'RETICLE OPACITY',
        min: 30,
        max: 100,
        step: 5,
        value: Math.round((initCh.opacity ?? 0.92) * 100),
        unit: '%',
        onChange: (v) => store.updateSettings({ crosshair: { opacity: v / 100 } })
    });
    const chColorSelect = createSelect({
        label: 'RETICLE COLOR',
        options: [
            { value: '#FFFFFF', label: 'PURE WHITE' },
            { value: '#00FFC8', label: 'TACTICAL CYAN' },
            { value: '#39FF14', label: 'NEON GREEN' },
            { value: '#FFC933', label: 'AMBER GOLD' },
            { value: '#FF3B4E', label: 'CRIMSON RED' }
        ],
        value: initCh.color || '#FFFFFF',
        onChange: (color) => store.updateSettings({ crosshair: { color } })
    });
    const chDotToggle = createToggle({
        label: 'CENTER DOT',
        checked: initCh.centerDot !== false,
        onChange: (centerDot) => store.updateSettings({ crosshair: { centerDot } })
    });
    const chDynamicToggle = createToggle({
        label: 'DYNAMIC SPREAD',
        checked: initCh.dynamicSpread !== false,
        onChange: (dynamicSpread) => store.updateSettings({ crosshair: { dynamicSpread } })
    });
    const chOutlineToggle = createToggle({
        label: 'DARK OUTLINE HALO',
        checked: initCh.outline !== false,
        onChange: (outline) => store.updateSettings({ crosshair: { outline } })
    });

    chLeft.append(shapeSelect, chColorSelect, chSizeSlider, chGapSlider, chThickSlider, chOpacitySlider, chDotToggle, chDynamicToggle, chOutlineToggle);
    gameplayPane.append(chLeft, chRight);

    bodyWrap.append(controlsPane, videoPane, audioPane, gameplayPane);

    // Footer
    function leaveSettings() {
        stopListening();
        const prev = store.getState().prevScreen;
        store.setScreen(prev === 'paused' ? 'paused' : 'menu');
    }

    const foot = document.createElement('div');
    foot.className = 'ui-settings-foot';
    const resetBtn = createButton({
        label: 'RESET DEFAULTS',
        variant: 'ghost',
        icon: 'sliders',
        onClick: () => {
            stopListening();
            store.resetSettings();
            syncAllControls(store.getState().settings);
        }
    });
    const backBtn = createButton({
        label: 'BACK',
        variant: 'primary',
        icon: 'arrow-left',
        keyCap: 'ESC',
        onClick: leaveSettings
    });
    foot.append(resetBtn, backBtn);

    shell.body.append(head, bodyWrap, foot);
    el.appendChild(shell.el);

    function syncPreview(ch) {
        previewReticle.dataset.shape = ch.shape || 'cross';
        previewReticle.dataset.outline = String(ch.outline !== false);
        previewReticle.dataset.dot = String(ch.centerDot !== false);
        previewReticle.style.setProperty('--ch-color', ch.color || '#FFFFFF');
        previewReticle.style.setProperty('--ch-size', `${ch.size ?? 7}px`);
        previewReticle.style.setProperty('--ch-gap', `${ch.gap ?? 4}px`);
        previewReticle.style.setProperty('--ch-thick', `${ch.thickness ?? 2}px`);
        previewReticle.style.setProperty('--ch-opacity', String(ch.opacity ?? 0.92));
    }

    function syncAllControls(s) {
        sensSlider.setValue(s.sensitivity);
        fovSlider.setValue(s.fov);
        distSlider.setValue(s.renderDistance);
        hudScaleSlider.setValue(Math.round((s.hudScale ?? 1) * 100));
        hudOpacitySlider.setValue(Math.round((s.hudOpacity ?? 1) * 100));
        reducedMotionToggle.setChecked(Boolean(s.reducedMotion), false);
        masterVolSlider.setValue(Math.round((s.masterVolume ?? 0.85) * 100));
        sfxVolSlider.setValue(Math.round((s.sfxVolume ?? 1) * 100));

        const ch = s.crosshair || {};
        shapeSelect.setValue(ch.shape || 'cross', false);
        chColorSelect.setValue(ch.color || '#FFFFFF', false);
        chSizeSlider.setValue(ch.size ?? 7);
        chGapSlider.setValue(ch.gap ?? 4);
        chThickSlider.setValue(ch.thickness ?? 2);
        chOpacitySlider.setValue(Math.round((ch.opacity ?? 0.92) * 100));
        chDotToggle.setChecked(ch.centerDot !== false, false);
        chDynamicToggle.setChecked(ch.dynamicSpread !== false, false);
        chOutlineToggle.setChecked(ch.outline !== false, false);

        renderAllKeybinds();
        syncPreview(ch);
    }

    syncPreview(initCh);
    const unsubSettings = store.subscribe('settings', (next) => {
        syncPreview(next.crosshair || {});
        renderAllKeybinds();
        bridge.applySettingsToEngine(next);
    });

    // Global capture listener while keybind listening is active
    const onCaptureMouse = (e) => {
        if (!listeningAction) return;
        if (performance.now() - listenStartedAt < 80) return;
        e.preventDefault();
        e.stopPropagation();
        const action = listeningAction;
        listeningAction = null;
        const code = `Mouse${e.button}`;
        store.updateSettings({ keybinds: { [action]: code } });
        renderKeybindRow(action);
    };
    window.addEventListener('mousedown', onCaptureMouse, true);

    return {
        el,
        isListening: () => Boolean(listeningAction),
        onEnter() {
            syncAllControls(store.getState().settings);
            tabs.setActive(activeTabId, true);
        },
        onLeave() {
            stopListening();
        },
        handleKey(e) {
            if (listeningAction) {
                e.preventDefault();
                e.stopPropagation();
                const action = listeningAction;
                listeningAction = null;
                if (e.key !== 'Escape' && e.code) {
                    store.updateSettings({ keybinds: { [action]: e.code } });
                }
                renderKeybindRow(action);
                return true;
            }
            if (e.key === 'Escape') {
                e.preventDefault();
                leaveSettings();
                return true;
            }
            return false;
        },
        destroy() {
            window.removeEventListener('mousedown', onCaptureMouse, true);
            unsubSettings();
            el.remove();
        }
    };
}
