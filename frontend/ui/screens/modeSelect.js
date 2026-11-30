import { createButton, createGlassPanel, createListRow, createToggle } from '../components/index.js';
import { FEATURED_GAMEMODES, getGamemodeById } from '../modes.js';

export function createModeSelectScreen(store, bridge, simulator) {
    const el = document.createElement('div');
    el.className = 'ui-screen-view ui-ms-screen';
    el.id = 'ui-screen-mode-select';
    el.hidden = true;

    // LEFT COLUMN: Gamemodes list only
    const leftPanel = createGlassPanel({ chamfer: true, dense: true });
    leftPanel.el.classList.add('ui-ms-panel');
    leftPanel.el.addEventListener('mousedown', (e) => e.stopPropagation());

    const head = document.createElement('div');
    head.className = 'ui-ms-head';
    const title = document.createElement('span');
    title.className = 'ui-label';
    title.style.color = 'var(--ink-primary)';
    title.textContent = 'QUEUE // SELECT GAMEMODE';
    const backBtn = createButton({
        label: 'BACK',
        variant: 'ghost',
        icon: 'arrow-left',
        keyCap: 'ESC',
        onClick: () => store.setScreen('menu')
    });
    backBtn.buttonEl.style.minHeight = '32px';
    head.append(title, backBtn);

    let pendingModeId = store.getState().mode || 'tdm';

    // Play Mode switcher: Singleplayer (vs Bots) vs Multiplayer
    const playModeBar = document.createElement('div');
    playModeBar.className = 'ui-ms-playmode';
    playModeBar.setAttribute('role', 'tablist');
    playModeBar.setAttribute('aria-label', 'Play Mode');

    const btnSingle = document.createElement('button');
    btnSingle.type = 'button';
    btnSingle.className = 'ui-ms-playmode__btn';
    btnSingle.dataset.playMode = 'singleplayer';
    btnSingle.setAttribute('role', 'tab');
    btnSingle.textContent = 'SINGLEPLAYER (VS BOTS)';

    const btnMulti = document.createElement('button');
    btnMulti.type = 'button';
    btnMulti.className = 'ui-ms-playmode__btn';
    btnMulti.dataset.playMode = 'multiplayer';
    btnMulti.setAttribute('role', 'tab');
    btnMulti.textContent = 'MULTIPLAYER';

    btnSingle.addEventListener('click', () => store.setPlayMode('singleplayer'));
    btnMulti.addEventListener('click', () => store.setPlayMode('multiplayer'));
    playModeBar.append(btnSingle, btnMulti);

    // Singleplayer AI Bots ON/OFF switch
    const botsRow = document.createElement('div');
    botsRow.className = 'ui-ms-bots-row';
    const botsToggle = createToggle({
        label: 'AI BOTS (SINGLEPLAYER)',
        checked: store.getState().botsEnabled !== false,
        onChange: (checked) => store.setBotsEnabled(checked)
    });
    const botsBadge = document.createElement('span');
    botsBadge.className = 'ui-ms-bots-badge';
    botsRow.append(botsToggle, botsBadge);

    const listEl = document.createElement('div');
    listEl.className = 'ui-ms-list';
    listEl.setAttribute('role', 'listbox');
    listEl.setAttribute('aria-label', 'Featured Gamemodes');

    const modeRows = FEATURED_GAMEMODES.map((m, idx) => {
        const row = createListRow({
            title: m.name,
            value: m.meta,
            keyCap: String(idx + 1),
            selected: m.id === pendingModeId,
            onClick: () => {
                selectMode(m.id);
                simulator.switchMode(m.id);
                store.setState({ queueModeSelected: true });
            }
        });
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', String(m.id === pendingModeId));
        listEl.appendChild(row);
        return row;
    });

    leftPanel.body.append(head, playModeBar, botsRow, listEl);

    // RIGHT AREA: Selected gamemode overview, featured maps, and actions
    const rightCol = document.createElement('div');
    rightCol.className = 'ui-ms-right';

    const detailPanel = createGlassPanel({ chamfer: true, dense: true });
    detailPanel.el.classList.add('ui-ms-detail-panel');
    detailPanel.el.addEventListener('mousedown', (e) => e.stopPropagation());

    const dTag = document.createElement('span');
    dTag.className = 'ui-label';
    dTag.textContent = 'GAMEMODE BRIEFING';

    const dHead = document.createElement('div');
    dHead.className = 'ui-ms-detail__head';
    const dTitle = document.createElement('span');
    dTitle.className = 'ui-ms-detail__title';
    const dMeta = document.createElement('span');
    dMeta.className = 'ui-ms-detail__meta';
    dHead.append(dTitle, dMeta);

    const dBrief = document.createElement('p');
    dBrief.className = 'ui-ms-detail__brief';

    const mapsHead = document.createElement('div');
    mapsHead.className = 'ui-ms-maps-head';
    const mapsLabel = document.createElement('span');
    mapsLabel.className = 'ui-label';
    mapsLabel.textContent = 'FEATURED MAPS';
    const mapsCount = document.createElement('span');
    mapsCount.className = 'ui-ms-detail__meta';
    mapsHead.append(mapsLabel, mapsCount);

    const mapListEl = document.createElement('div');
    mapListEl.className = 'ui-ms-maps';

    function confirmMode() {
        simulator.switchMode(pendingModeId);
        store.setState({ queueModeSelected: true });
        store.setScreen('menu');
    }

    function confirmAndQueue() {
        simulator.switchMode(pendingModeId);
        store.setState({ queueModeSelected: true });
        const cur = store.getState();
        if (cur.playMode !== 'multiplayer') {
            // Singleplayer deploys instantly without matchmaking queue
            if (typeof window === 'undefined' || !window.BRBridge) {
                simulator.start();
            } else {
                simulator.stop();
            }
            if (bridge && typeof bridge.enterMatch === 'function') {
                bridge.enterMatch();
            }
            return;
        }
        store.setState({
            queue: {
                ...cur.queue,
                active: true,
                elapsedSeconds: 0,
                status: pendingModeId === 'ranked' ? 'RANKED MATCHMAKING' : 'SEARCHING FOR MATCH'
            }
        });
        store.setScreen('queue');
    }

    const actionsRow = document.createElement('div');
    actionsRow.className = 'ui-ms-actions';
    const confirmBtn = createButton({
        label: 'CONFIRM MODE',
        fullWidth: true,
        icon: 'check',
        keyCap: 'ENTER',
        onClick: confirmMode
    });
    const queueBtn = createButton({
        label: 'QUEUE MATCH',
        variant: 'primary',
        fullWidth: true,
        icon: 'play',
        keyCap: 'Q',
        onClick: confirmAndQueue
    });
    actionsRow.append(confirmBtn, queueBtn);

    // Quick Create / Join Room buttons (visible in Multiplayer mode)
    const roomsRow = document.createElement('div');
    roomsRow.className = 'ui-ms-actions ui-ms-rooms-row';
    const createRoomBtn = createButton({
        label: 'CREATE ROOM',
        fullWidth: true,
        icon: 'plus',
        onClick: () => {
            simulator.switchMode(pendingModeId);
            store.openRooms('create');
        }
    });
    const joinRoomBtn = createButton({
        label: 'JOIN ROOM',
        fullWidth: true,
        icon: 'users',
        onClick: () => {
            simulator.switchMode(pendingModeId);
            store.openRooms('join');
        }
    });
    roomsRow.append(createRoomBtn, joinRoomBtn);

    detailPanel.body.append(dTag, dHead, dBrief, mapsHead, mapListEl, actionsRow, roomsRow);
    rightCol.appendChild(detailPanel.el);

    // Left + Middle Map Preview overlay (shown after 3s continuous hover on a featured map)
    const mapPreviewEl = document.createElement('div');
    mapPreviewEl.className = 'ui-ms-map-preview';
    mapPreviewEl.hidden = true;
    mapPreviewEl.setAttribute('aria-hidden', 'true');
    const previewImg = document.createElement('img');
    previewImg.className = 'ui-ms-map-preview__img';
    previewImg.alt = '';
    const previewCaption = document.createElement('div');
    previewCaption.className = 'ui-ms-map-preview__caption';
    const previewTitle = document.createElement('span');
    previewTitle.className = 'ui-ms-map-preview__title';
    const previewTag = document.createElement('span');
    previewTag.className = 'ui-ms-map-preview__tag';
    previewCaption.append(previewTitle, previewTag);
    mapPreviewEl.append(previewImg, previewCaption);

    el.append(leftPanel.el, rightCol, mapPreviewEl);

    let hoverTimer = null;
    let hoveredRowEl = null;

    function clearMapPreview() {
        if (hoverTimer) {
            clearTimeout(hoverTimer);
            hoverTimer = null;
        }
        if (hoveredRowEl) {
            hoveredRowEl.classList.remove('ui-ms-map-row--hovering');
            hoveredRowEl = null;
        }
        mapPreviewEl.hidden = true;
        mapPreviewEl.classList.remove('ui-ms-map-preview--visible');
    }

    function showMapPreview(mp) {
        previewImg.src = `map_previews/${mp.id}.jpg`;
        previewImg.alt = mp.name;
        previewTitle.textContent = `MAP PREVIEW // ${mp.name}`;
        previewTag.textContent = mp.tag;
        mapPreviewEl.hidden = false;
        void mapPreviewEl.offsetWidth;
        mapPreviewEl.classList.add('ui-ms-map-preview--visible');
    }

    function renderMaps(mode) {
        clearMapPreview();
        const isHeroicAllRandom = mode.id === 'heroic';
        const stateMaps = store.getState().selectedMapsByMode?.[mode.id];
        const allIds = mode.featuredMaps.map((mp) => mp.id);
        const queuedIds = isHeroicAllRandom
            ? allIds
            : (Array.isArray(stateMaps) && stateMaps.length > 0 ? stateMaps : allIds);

        mapsCount.textContent = isHeroicAllRandom
            ? `ALL ${mode.featuredMaps.length} INCLUDED · RANDOM EVERY ROUND`
            : `${queuedIds.length} / ${mode.featuredMaps.length} QUEUED`;
        mapListEl.textContent = '';

        mode.featuredMaps.forEach((mp) => {
            const checked = isHeroicAllRandom || queuedIds.includes(mp.id);
            const r = document.createElement('button');
            r.type = 'button';
            r.className = `ui-ms-map-row${checked ? ' ui-ms-map-row--selected' : ''}${isHeroicAllRandom ? ' ui-ms-map-row--locked' : ''}`;
            r.setAttribute('role', 'checkbox');
            r.setAttribute('aria-checked', String(checked));
            if (isHeroicAllRandom) r.setAttribute('aria-disabled', 'true');
            r.dataset.mapId = mp.id;

            const left = document.createElement('span');
            left.className = 'ui-ms-map-row__left';
            const box = document.createElement('span');
            box.className = 'ui-ms-map-row__check';
            box.textContent = checked ? '[×]' : '[ ]';
            const n = document.createElement('span');
            n.className = 'ui-ms-map-row__name';
            n.textContent = mp.name;
            left.append(box, n);

            const t = document.createElement('span');
            t.className = 'ui-ms-map-row__tag';
            t.textContent = isHeroicAllRandom ? `${mp.tag} · RANDOM` : mp.tag;

            const prog = document.createElement('span');
            prog.className = 'ui-ms-map-row__progress';
            prog.setAttribute('aria-hidden', 'true');

            r.append(left, t, prog);
            r.addEventListener('click', () => {
                if (isHeroicAllRandom) return; // All 4 Heroic maps are always in the random rotation
                store.toggleQueueMap(mode.id, mp.id, allIds);
                renderMaps(mode);
            });
            r.addEventListener('mouseenter', () => {
                clearMapPreview();
                hoveredRowEl = r;
                r.classList.add('ui-ms-map-row--hovering');
                hoverTimer = setTimeout(() => {
                    showMapPreview(mp);
                }, 3000);
            });
            r.addEventListener('mouseleave', () => {
                clearMapPreview();
            });
            mapListEl.appendChild(r);
        });
    }

    function syncQueueButtonLabel(pm = store.getState().playMode) {
        if (typeof queueBtn.setLabel !== 'function') return;
        const isMulti = pm === 'multiplayer';
        queueBtn.setLabel(isMulti ? (pendingModeId === 'ranked' ? 'QUEUE RANKED' : 'QUEUE MATCH') : 'DEPLOY NOW');
    }

    function selectMode(modeId) {
        const mode = getGamemodeById(modeId);
        pendingModeId = mode.id;
        FEATURED_GAMEMODES.forEach((m, i) => {
            const sel = m.id === mode.id;
            modeRows[i].setSelected(sel);
            modeRows[i].setAttribute('aria-selected', String(sel));
        });
        dTitle.textContent = mode.name;
        dMeta.textContent = mode.meta;
        dBrief.textContent = mode.summary;
        syncQueueButtonLabel();
        renderMaps(mode);
    }

    function updateBriefingTag() {
        const isMulti = (store.getState().playMode || 'singleplayer') === 'multiplayer';
        const botsOn = store.getState().botsEnabled !== false;
        dTag.textContent = isMulti
            ? 'GAMEMODE BRIEFING // MULTIPLAYER · ONLINE'
            : (botsOn
                ? 'GAMEMODE BRIEFING // SINGLEPLAYER · VS BOTS'
                : 'GAMEMODE BRIEFING // SINGLEPLAYER · SOLO (NO BOTS)');
    }

    function syncBotsState(enabled) {
        const on = enabled !== false;
        if (typeof botsToggle.setChecked === 'function') botsToggle.setChecked(on, false);
        botsBadge.textContent = on ? 'ON' : 'OFF';
        botsBadge.classList.toggle('ui-ms-bots-badge--off', !on);
        updateBriefingTag();
    }

    function syncPlayMode(pm) {
        const isMulti = pm === 'multiplayer';
        btnSingle.classList.toggle('ui-ms-playmode__btn--active', !isMulti);
        btnMulti.classList.toggle('ui-ms-playmode__btn--active', isMulti);
        btnSingle.setAttribute('aria-selected', String(!isMulti));
        btnMulti.setAttribute('aria-selected', String(isMulti));
        botsRow.hidden = isMulti;
        roomsRow.hidden = !isMulti;
        updateBriefingTag();
        syncQueueButtonLabel(pm);
    }

    const unsubPlayMode = store.subscribe('playMode', syncPlayMode);
    const unsubBots = store.subscribe('botsEnabled', syncBotsState);
    syncPlayMode(store.getState().playMode || 'singleplayer');
    syncBotsState(store.getState().botsEnabled !== false);
    selectMode(pendingModeId);

    return {
        el,
        onEnter() {
            clearMapPreview();
            syncPlayMode(store.getState().playMode || 'singleplayer');
            syncBotsState(store.getState().botsEnabled !== false);
            selectMode(store.getState().mode || 'tdm');
            const idx = Math.max(0, FEATURED_GAMEMODES.findIndex((m) => m.id === pendingModeId));
            modeRows[idx]?.focus();
        },
        onLeave() {
            clearMapPreview();
        },
        handleKey(e) {
            const key = e.key.toLowerCase();
            if (e.key === 'Escape') {
                e.preventDefault();
                store.setScreen('menu');
                return true;
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const curIdx = Math.max(0, FEATURED_GAMEMODES.findIndex((m) => m.id === pendingModeId));
                const step = e.key === 'ArrowDown' ? 1 : -1;
                const nextIdx = (curIdx + step + FEATURED_GAMEMODES.length) % FEATURED_GAMEMODES.length;
                selectMode(FEATURED_GAMEMODES[nextIdx].id);
                modeRows[nextIdx]?.focus();
                return true;
            }
            if (/^[1-9]$/.test(e.key)) {
                const idx = Number(e.key) - 1;
                if (FEATURED_GAMEMODES[idx]) {
                    selectMode(FEATURED_GAMEMODES[idx].id);
                    simulator.switchMode(FEATURED_GAMEMODES[idx].id);
                    store.setState({ queueModeSelected: true });
                    modeRows[idx]?.focus();
                }
                return true;
            }
            if (key === 'q') {
                e.preventDefault();
                confirmAndQueue();
                return true;
            }
            if (e.key === 'Enter' && document.activeElement !== backBtn.buttonEl && document.activeElement !== queueBtn.buttonEl) {
                e.preventDefault();
                confirmMode();
                return true;
            }
            return false;
        },
        destroy() {
            clearMapPreview();
            unsubPlayMode();
            unsubBots();
            el.remove();
        }
    };
}
