import { createButton, createGlassPanel, createToggle } from '../components/index.js';
import { FEATURED_GAMEMODES, getGamemodeById } from '../modes.js';

const LOCAL_ROOMS_KEY = 'v2_custom_rooms_v1';

const SERVER_MODE_MAP = {
    tdm: 'STANDARD',
    ffa: 'STANDARD',
    gungame: 'GUN_GAME',
    ranked: 'STANDARD',
    br: 'BATTLE_ROYALE',
    heroic: 'HEROIC'
};

const MODE_FROM_SERVER = {
    STANDARD: 'tdm',
    GUN_GAME: 'gungame',
    BATTLE_ROYALE: 'br',
    HEROIC: 'heroic'
};

const MODE_PREFIX = {
    tdm: 'TDM',
    ffa: 'FFA',
    gungame: 'GG',
    ranked: 'RK',
    br: 'BR',
    heroic: 'HX'
};

function sanitizeCode(raw) {
    return String(raw || '')
        .toUpperCase()
        .replace(/[^A-Z0-9\-]/g, '')
        .slice(0, 18);
}

function generateRoomCode(modeId) {
    const prefix = MODE_PREFIX[modeId] || 'RM';
    const num = 100 + Math.floor(Math.random() * 900);
    return `${prefix}-${num}`;
}

function loadLocalRooms() {
    try {
        const raw = localStorage.getItem(LOCAL_ROOMS_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
}

function saveLocalRooms(rooms) {
    try {
        localStorage.setItem(LOCAL_ROOMS_KEY, JSON.stringify((rooms || []).slice(0, 24)));
    } catch { /* ignore quota */ }
}

function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => (
        { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]
    ));
}

export function createRoomsScreen(store, bridge, simulator) {
    const el = document.createElement('div');
    el.className = 'ui-screen-view ui-rooms-screen';
    el.id = 'ui-screen-rooms';
    el.hidden = true;

    const shell = createGlassPanel({ chamfer: true, dense: true });
    shell.el.classList.add('ui-rooms-shell');
    shell.el.addEventListener('mousedown', (e) => e.stopPropagation());

    // Header bar: Tabs (CREATE ROOM | JOIN ROOM | ACTIVE LOBBY) + Server Status Badge
    const header = document.createElement('div');
    header.className = 'ui-rooms-header';

    const tabsWrap = document.createElement('div');
    tabsWrap.className = 'ui-rooms-tabs';
    tabsWrap.setAttribute('role', 'tablist');

    const tabCreate = document.createElement('button');
    tabCreate.type = 'button';
    tabCreate.className = 'ui-rooms-tab';
    tabCreate.dataset.tab = 'create';
    tabCreate.textContent = 'CREATE ROOM';

    const tabJoin = document.createElement('button');
    tabJoin.type = 'button';
    tabJoin.className = 'ui-rooms-tab';
    tabJoin.dataset.tab = 'join';
    tabJoin.textContent = 'JOIN ROOM';

    const tabLobby = document.createElement('button');
    tabLobby.type = 'button';
    tabLobby.className = 'ui-rooms-tab';
    tabLobby.dataset.tab = 'lobby';
    tabLobby.textContent = 'ACTIVE LOBBY';
    tabLobby.hidden = true;

    tabsWrap.append(tabCreate, tabJoin, tabLobby);

    const statusBadge = document.createElement('span');
    statusBadge.className = 'ui-rooms-conn-badge';
    statusBadge.textContent = 'LOCAL ROOMS READY';

    header.append(tabsWrap, statusBadge);

    // Feedback message banner
    const toastEl = document.createElement('div');
    toastEl.className = 'ui-rooms-toast';
    toastEl.hidden = true;

    function showToast(msg, isError = false) {
        toastEl.textContent = msg;
        toastEl.classList.toggle('ui-rooms-toast--error', Boolean(isError));
        toastEl.hidden = false;
    }
    function clearToast() {
        toastEl.hidden = true;
    }

    // ==================== TAB 1: CREATE ROOM ====================
    const createPane = document.createElement('div');
    createPane.className = 'ui-rooms-pane';
    createPane.id = 'ui-rooms-pane-create';

    const createGrid = document.createElement('div');
    createGrid.className = 'ui-rooms-form-grid';

    const makeField = (labelText, controlEl) => {
        const box = document.createElement('div');
        box.className = 'ui-rooms-field';
        const lbl = document.createElement('label');
        lbl.className = 'ui-label';
        lbl.textContent = labelText;
        box.append(lbl, controlEl);
        return box;
    };

    const inputTitle = document.createElement('input');
    inputTitle.type = 'text';
    inputTitle.className = 'ui-rooms-input';
    inputTitle.id = 'ui-room-create-title';
    inputTitle.maxLength = 32;
    inputTitle.placeholder = 'E.G. OPERATIVE SQUAD';

    const inputCode = document.createElement('input');
    inputCode.type = 'text';
    inputCode.className = 'ui-rooms-input';
    inputCode.id = 'ui-room-create-code';
    inputCode.maxLength = 18;
    inputCode.placeholder = 'AUTO-GENERATED (E.G. HX-412)';

    const selectMode = document.createElement('select');
    selectMode.className = 'ui-rooms-select';
    selectMode.id = 'ui-room-create-mode';
    FEATURED_GAMEMODES.forEach((m) => {
        const opt = document.createElement('option');
        opt.value = m.id;
        opt.textContent = `${m.name} (${m.meta})`;
        selectMode.appendChild(opt);
    });

    const selectMap = document.createElement('select');
    selectMap.className = 'ui-rooms-select';
    selectMap.id = 'ui-room-create-map';

    const selectMax = document.createElement('select');
    selectMax.className = 'ui-rooms-select';
    selectMax.id = 'ui-room-create-max';
    [2, 4, 8, 12, 20].forEach((n) => {
        const opt = document.createElement('option');
        opt.value = String(n);
        opt.textContent = `${n} PLAYERS`;
        if (n === 12) opt.selected = true;
        selectMax.appendChild(opt);
    });

    let createFillBots = true;
    let createIsPrivate = false;
    const toggleBots = createToggle({
        label: 'FILL EMPTY SLOTS WITH AI BOTS',
        checked: true,
        onChange: (v) => { createFillBots = Boolean(v); }
    });
    const togglePrivate = createToggle({
        label: 'PRIVATE ROOM (CODE ONLY)',
        checked: false,
        onChange: (v) => { createIsPrivate = Boolean(v); }
    });

    const togglesCol = document.createElement('div');
    togglesCol.className = 'ui-rooms-toggles';
    togglesCol.append(toggleBots, togglePrivate);

    function syncCreateMapOptions() {
        const modeObj = getGamemodeById(selectMode.value);
        selectMap.textContent = '';
        if (modeObj.id === 'heroic') {
            const opt = document.createElement('option');
            opt.value = 'heroic_arena';
            opt.textContent = 'ALL 4 MAPS · RANDOM EVERY ROUND';
            selectMap.appendChild(opt);
            selectMap.disabled = true;
            selectMax.value = '12';
        } else {
            selectMap.disabled = false;
            modeObj.featuredMaps.forEach((mp) => {
                const opt = document.createElement('option');
                opt.value = mp.id;
                opt.textContent = `${mp.name} — ${mp.tag}`;
                selectMap.appendChild(opt);
            });
        }
    }
    selectMode.addEventListener('change', syncCreateMapOptions);

    createGrid.append(
        makeField('ROOM NAME', inputTitle),
        makeField('ROOM CODE (OPTIONAL)', inputCode),
        makeField('GAMEMODE', selectMode),
        makeField('MAP', selectMap),
        makeField('MAX PLAYERS', selectMax),
        makeField('LOBBY OPTIONS', togglesCol)
    );

    const createFooter = document.createElement('div');
    createFooter.className = 'ui-rooms-footer';
    const submitCreateBtn = createButton({
        label: 'CREATE ROOM',
        variant: 'primary',
        icon: 'plus',
        onClick: () => handleCreateRoom()
    });
    submitCreateBtn.buttonEl.id = 'ui-room-submit-create';
    createFooter.appendChild(submitCreateBtn);

    createPane.append(createGrid, createFooter);

    // ==================== TAB 2: JOIN ROOM ====================
    const joinPane = document.createElement('div');
    joinPane.className = 'ui-rooms-pane';
    joinPane.id = 'ui-rooms-pane-join';

    const joinCodeBar = document.createElement('div');
    joinCodeBar.className = 'ui-rooms-join-bar';
    const joinCodeInput = document.createElement('input');
    joinCodeInput.type = 'text';
    joinCodeInput.className = 'ui-rooms-input';
    joinCodeInput.id = 'ui-room-join-code-input';
    joinCodeInput.maxLength = 18;
    joinCodeInput.placeholder = 'ENTER ROOM CODE (E.G. HX-412)...';
    joinCodeInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            handleJoinByCode(joinCodeInput.value);
        }
    });

    const joinCodeBtn = createButton({
        label: 'JOIN BY CODE',
        variant: 'primary',
        icon: 'play',
        onClick: () => handleJoinByCode(joinCodeInput.value)
    });
    joinCodeBtn.buttonEl.id = 'ui-room-join-code-btn';
    joinCodeBar.append(joinCodeInput, joinCodeBtn);

    const filterBar = document.createElement('div');
    filterBar.className = 'ui-rooms-filter-bar';
    const filterTabs = document.createElement('div');
    filterTabs.className = 'ui-rooms-filter-pills';
    let filterMode = 'ALL';
    const filterButtons = ['ALL', 'tdm', 'ffa', 'br', 'heroic'].map((fid) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'ui-rooms-filter-pill' + (fid === 'ALL' ? ' ui-rooms-filter-pill--active' : '');
        b.textContent = fid === 'ALL' ? 'ALL MODES' : getGamemodeById(fid).shortName;
        b.addEventListener('click', () => {
            filterMode = fid;
            filterButtons.forEach((btn, idx) => {
                btn.classList.toggle('ui-rooms-filter-pill--active', ['ALL', 'tdm', 'ffa', 'br', 'heroic'][idx] === fid);
            });
            renderRoomList();
        });
        filterTabs.appendChild(b);
        return b;
    });

    const refreshBtn = createButton({
        label: 'REFRESH',
        variant: 'ghost',
        onClick: () => requestRoomList(true)
    });
    refreshBtn.buttonEl.style.minHeight = '32px';
    filterBar.append(filterTabs, refreshBtn);

    const roomsListWrap = document.createElement('div');
    roomsListWrap.className = 'ui-rooms-list';
    roomsListWrap.id = 'ui-rooms-browser-list';

    joinPane.append(joinCodeBar, filterBar, roomsListWrap);

    // ==================== TAB 3: ACTIVE LOBBY ====================
    const lobbyPane = document.createElement('div');
    lobbyPane.className = 'ui-rooms-pane';
    lobbyPane.id = 'ui-rooms-pane-lobby';

    // ==================== STATE & NETWORK BRIDGE ====================
    let activeTab = 'join';
    let activeRoom = null; // { room, title, modeId, map, maxPlayers, fillBots, isPrivate, hostName, isOnline, players: [{ id, name, ready, isHost }] }
    let serverRooms = [];
    let isReady = true;
    let mpBound = false;
    let wakeInFlight = null;

    function isServerConnected() {
        return Boolean(typeof window !== 'undefined' && window.MP && window.MP.signallingSocket && window.MP.signallingSocket.connected);
    }

    function getCallsign() {
        return (store.getState().playerProfile?.name || 'OPERATIVE').toUpperCase();
    }

    function syncConnectionBadge() {
        const online = isServerConnected();
        if (online) {
            statusBadge.textContent = 'ONLINE SERVER · CONNECTED';
        } else if (wakeInFlight) {
            statusBadge.textContent = 'WAKING ONLINE SERVER...';
        } else {
            statusBadge.textContent = 'LOCAL ROOMS · READY';
        }
        statusBadge.classList.toggle('ui-rooms-conn-badge--online', online);
    }

    function bindMultiplayerEvents() {
        if (mpBound || typeof window === 'undefined' || !window.MP?.signallingSocket) return;
        const sock = window.MP.signallingSocket;
        mpBound = true;
        sock.on('rooms_list', (payload = {}) => {
            serverRooms = Array.isArray(payload.rooms) ? payload.rooms : [];
            syncConnectionBadge();
            renderRoomList();
        });
        sock.on('room_created', (meta = {}) => {
            openActiveLobbyFromServer(meta);
        });
        sock.on('lobby_update', (meta = {}) => {
            if (activeRoom && meta.room && meta.room === activeRoom.room) {
                openActiveLobbyFromServer(meta);
            }
        });
        sock.on('room_error', (err = {}) => {
            if (store.getState().screen === 'rooms') {
                showToast(err.message || 'Room action failed.', true);
            }
        });
    }

    function openActiveLobbyFromServer(meta) {
        const modeId = MODE_FROM_SERVER[String(meta.mode || '').toUpperCase()] || store.getState().mode || 'tdm';
        activeRoom = {
            room: meta.room || 'ROOM',
            title: meta.title || `${meta.room || 'CUSTOM'} LOBBY`,
            modeId,
            map: meta.map || (modeId === 'heroic' ? 'heroic_arena' : 'city_1'),
            maxPlayers: Number(meta.maxPlayers || 12),
            fillBots: meta.fillBots !== false,
            isPrivate: Boolean(meta.isPrivate),
            hostName: meta.hostName || getCallsign(),
            isOnline: true,
            players: Array.isArray(meta.players) ? meta.players : [{ id: 'self', name: getCallsign(), ready: true, isHost: true }]
        };
        tabLobby.hidden = false;
        setActiveTab('lobby');
        renderLobby();
    }

    function setActiveTab(tab) {
        activeTab = (tab === 'lobby' && !activeRoom) ? 'join' : tab;
        clearToast();
        [tabCreate, tabJoin, tabLobby].forEach((t) => {
            const sel = t.dataset.tab === activeTab;
            t.classList.toggle('ui-rooms-tab--active', sel);
            t.setAttribute('aria-selected', String(sel));
        });
        createPane.hidden = activeTab !== 'create';
        joinPane.hidden = activeTab !== 'join';
        lobbyPane.hidden = activeTab !== 'lobby';
        if (activeTab === 'join') renderRoomList();
        if (activeTab === 'lobby') renderLobby();
    }

    tabCreate.addEventListener('click', () => setActiveTab('create'));
    tabJoin.addEventListener('click', () => setActiveTab('join'));
    tabLobby.addEventListener('click', () => setActiveTab('lobby'));

    function requestRoomList(showFeedback = false) {
        bindMultiplayerEvents();
        syncConnectionBadge();
        if (isServerConnected()) {
            try { window.MP.signallingSocket.emit('get_rooms', {}); } catch { /* ignore */ }
        } else if (typeof window !== 'undefined' && window.GAME_CONFIG?.isRemoteBackend?.() && typeof window.GAME_CONFIG.wakeBackend === 'function' && !wakeInFlight) {
            statusBadge.textContent = 'WAKING ONLINE SERVER...';
            wakeInFlight = window.GAME_CONFIG.wakeBackend({
                onProgress: (info) => {
                    if (isServerConnected()) return;
                    const msg = (info && info.message) ? info.message.toUpperCase() : 'WAKING ONLINE SERVER...';
                    statusBadge.textContent = msg;
                }
            }).then(() => {
                if (typeof window.MP?.ensureSocket === 'function') {
                    return window.MP.ensureSocket(getCallsign(), 'DEFAULT', false);
                }
                return null;
            }).then(() => {
                bindMultiplayerEvents();
                syncConnectionBadge();
                if (isServerConnected()) {
                    try { window.MP.signallingSocket.emit('get_rooms', {}); } catch { /* ignore */ }
                }
            }).catch(() => {
                syncConnectionBadge();
            }).finally(() => {
                wakeInFlight = null;
                syncConnectionBadge();
            });
        }
        renderRoomList();
        if (showFeedback) showToast('ROOM DIRECTORY REFRESHED.');
    }

    function handleCreateRoom() {
        clearToast();
        const modeId = selectMode.value || 'tdm';
        const callsign = getCallsign();
        const code = sanitizeCode(inputCode.value) || generateRoomCode(modeId);
        const title = (inputTitle.value.trim() || `${callsign} SQUAD`).toUpperCase().slice(0, 32);
        const map = modeId === 'heroic' ? 'heroic_arena' : (selectMap.value || 'city_1');
        const maxPlayers = Math.max(2, Math.min(20, Number(selectMax.value) || 12));

        const serverMode = SERVER_MODE_MAP[modeId] || 'STANDARD';
        if (isServerConnected() && window.MP && typeof window.MP.createRoom === 'function') {
            bindMultiplayerEvents();
            window.MP.createRoom({
                room: code,
                title,
                mode: serverMode,
                map,
                maxPlayers,
                fillBots: createFillBots,
                isPrivate: createIsPrivate
            });
            showToast(`CREATING ONLINE ROOM ${code}...`);
            return;
        }

        // Local / session room fallback (always works even when backend server is offline)
        const newRoom = {
            room: code,
            title,
            modeId,
            mode: serverMode,
            map,
            maxPlayers,
            fillBots: createFillBots,
            isPrivate: createIsPrivate,
            hostName: callsign,
            status: 'WAITING',
            count: 1,
            isOnline: false,
            createdAt: Date.now(),
            players: [
                { id: 'self', name: callsign, ready: true, isHost: true }
            ]
        };

        const locals = loadLocalRooms().filter((r) => r.room !== code);
        locals.unshift(newRoom);
        saveLocalRooms(locals);

        activeRoom = newRoom;
        isReady = true;
        tabLobby.hidden = false;
        setActiveTab('lobby');
        showToast(`ROOM ${code} CREATED · SHARE CODE TO INVITE PLAYERS.`);
    }

    function handleJoinByCode(rawCode) {
        clearToast();
        const code = sanitizeCode(rawCode);
        if (!code) {
            showToast('ENTER A VALID ROOM CODE TO JOIN.', true);
            return;
        }
        const callsign = getCallsign();

        if (isServerConnected() && window.MP && typeof window.MP.joinRoom === 'function') {
            bindMultiplayerEvents();
            window.MP.joinRoom(code);
            showToast(`JOINING ONLINE ROOM ${code}...`);
            return;
        }

        const locals = loadLocalRooms();
        let found = locals.find((r) => r.room === code);
        if (!found) {
            // Allow joining any entered code cleanly as a local room session
            const inferredMode = code.startsWith('HX') ? 'heroic' : (code.startsWith('BR') ? 'br' : (code.startsWith('FFA') ? 'ffa' : 'tdm'));
            found = {
                room: code,
                title: `${code} LOBBY`,
                modeId: inferredMode,
                mode: SERVER_MODE_MAP[inferredMode] || 'STANDARD',
                map: inferredMode === 'heroic' ? 'heroic_arena' : 'city_1',
                maxPlayers: 12,
                fillBots: true,
                isPrivate: false,
                hostName: 'REMOTE HOST',
                status: 'WAITING',
                count: 1,
                isOnline: false,
                createdAt: Date.now(),
                players: [
                    { id: 'host', name: 'HOST-ALPHA', ready: true, isHost: true }
                ]
            };
        }
        const players = Array.isArray(found.players) ? found.players.slice() : [];
        if (!players.some((p) => p.id === 'self' || p.name === callsign)) {
            players.push({ id: 'self', name: callsign, ready: true, isHost: false });
        }
        found.players = players;
        found.count = players.length;
        activeRoom = found;
        isReady = true;
        tabLobby.hidden = false;
        setActiveTab('lobby');
        showToast(`JOINED ROOM ${code}.`);
    }

    function handleStartRoomMatch() {
        if (!activeRoom) return;
        const modeId = activeRoom.modeId || 'tdm';
        const serverMode = SERVER_MODE_MAP[modeId] || 'STANDARD';

        if (activeRoom.isOnline && isServerConnected()) {
            const sock = window.MP.signallingSocket;
            if (modeId === 'heroic') {
                sock.emit('heroic_start_match', { room: activeRoom.room, mode: 'HEROIC' });
            } else {
                sock.emit('match_start', { room: activeRoom.room, mode: serverMode, map: activeRoom.map });
            }
            return;
        }

        // Launch match cleanly with room's chosen mode & bot setting
        simulator.switchMode(modeId);
        store.setBotsEnabled(activeRoom.fillBots !== false);
        if (typeof window === 'undefined' || !window.BRBridge?.playerHasDeployed) {
            simulator.start();
        }
        bridge.enterMatch();
    }

    function handleLeaveRoom() {
        if (activeRoom?.isOnline && isServerConnected()) {
            try { window.MP.signallingSocket.emit('leave_room'); } catch { /* ignore */ }
        }
        activeRoom = null;
        tabLobby.hidden = true;
        setActiveTab('join');
        showToast('LEFT ROOM.');
    }

    function renderRoomList() {
        const merged = [];
        const seen = new Set();

        serverRooms.forEach((r) => {
            if (!r || !r.room || r.isPrivate) return;
            const modeId = MODE_FROM_SERVER[String(r.mode || '').toUpperCase()] || 'tdm';
            seen.add(r.room);
            merged.push({ ...r, modeId, isOnline: true });
        });

        loadLocalRooms().forEach((r) => {
            if (!r || !r.room || r.isPrivate || seen.has(r.room)) return;
            seen.add(r.room);
            merged.push({ ...r, isOnline: false });
        });

        const filtered = filterMode === 'ALL'
            ? merged
            : merged.filter((r) => r.modeId === filterMode);

        roomsListWrap.textContent = '';
        if (filtered.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'ui-rooms-empty';
            empty.innerHTML = `
                <span>NO OPEN PUBLIC ROOMS FOUND FOR THIS FILTER.</span>
                <span style="color:var(--ink-muted);font-size:11px;">CREATE A NEW ROOM OR ENTER A ROOM CODE ABOVE TO JOIN DIRECTLY.</span>
            `;
            roomsListWrap.appendChild(empty);
            return;
        }

        filtered.forEach((rm) => {
            const modeObj = getGamemodeById(rm.modeId);
            const row = document.createElement('div');
            row.className = 'ui-rooms-item';
            const mapLabel = rm.modeId === 'heroic' ? 'ALL 4 MAPS (RANDOM)' : String(rm.map || 'ANY').toUpperCase();
            row.innerHTML = `
                <div class="ui-rooms-item__main">
                    <div class="ui-rooms-item__top">
                        <span class="ui-rooms-code-pill">${escapeHtml(rm.room)}</span>
                        <span class="ui-rooms-item__title">${escapeHtml(rm.title || rm.room)}</span>
                        <span class="ui-rooms-item__tag">${rm.isOnline ? 'ONLINE' : 'LOCAL'}</span>
                    </div>
                    <div class="ui-rooms-item__meta">
                        <span>${escapeHtml(modeObj.name)}</span>
                        <span>·</span>
                        <span>${escapeHtml(mapLabel)}</span>
                        <span>·</span>
                        <span>${rm.count || 1} / ${rm.maxPlayers || 12} PLAYERS</span>
                        <span>·</span>
                        <span>${rm.fillBots !== false ? 'BOTS ON' : 'BOTS OFF'}</span>
                    </div>
                </div>
            `;
            const joinBtn = createButton({
                label: 'JOIN',
                variant: 'primary',
                onClick: () => handleJoinByCode(rm.room)
            });
            joinBtn.buttonEl.style.minHeight = '34px';
            row.appendChild(joinBtn);
            roomsListWrap.appendChild(row);
        });
    }

    function renderLobby() {
        lobbyPane.textContent = '';
        if (!activeRoom) return;
        const modeObj = getGamemodeById(activeRoom.modeId);
        const mapLabel = activeRoom.modeId === 'heroic'
            ? 'ALL 4 THEMED MAPS · RANDOM EVERY ROUND'
            : String(activeRoom.map || 'ANY').toUpperCase();

        const topCard = document.createElement('div');
        topCard.className = 'ui-rooms-lobby-head';
        topCard.innerHTML = `
            <div>
                <div class="ui-label">${activeRoom.isOnline ? 'ONLINE MULTIPLAYER LOBBY' : 'CUSTOM ROOM LOBBY'}</div>
                <div class="ui-rooms-lobby-title">${escapeHtml(activeRoom.title)}</div>
                <div class="ui-rooms-item__meta" style="margin-top:6px;">
                    <span>${escapeHtml(modeObj.name)}</span>
                    <span>·</span>
                    <span>${escapeHtml(mapLabel)}</span>
                    <span>·</span>
                    <span>MAX ${activeRoom.maxPlayers}</span>
                    <span>·</span>
                    <span>${activeRoom.fillBots !== false ? 'AI BOTS: ON' : 'AI BOTS: OFF'}</span>
                    <span>·</span>
                    <span>${activeRoom.isPrivate ? 'PRIVATE' : 'PUBLIC'}</span>
                </div>
            </div>
            <div class="ui-rooms-code-box">
                <span class="ui-label">ROOM CODE</span>
                <span class="ui-rooms-code-big" id="ui-active-room-code">${escapeHtml(activeRoom.room)}</span>
            </div>
        `;

        const copyBtn = createButton({
            label: 'COPY CODE',
            variant: 'ghost',
            onClick: () => {
                try { navigator.clipboard?.writeText?.(activeRoom.room); } catch { /* ignore */ }
                showToast(`COPIED ROOM CODE: ${activeRoom.room}`);
            }
        });
        copyBtn.buttonEl.style.minHeight = '32px';
        topCard.querySelector('.ui-rooms-code-box')?.appendChild(copyBtn);

        const rosterEl = document.createElement('div');
        rosterEl.className = 'ui-rooms-roster';
        const rosterHead = document.createElement('div');
        rosterHead.className = 'ui-label';
        rosterHead.textContent = `OPERATIVES IN LOBBY (${(activeRoom.players || []).length} / ${activeRoom.maxPlayers})`;
        rosterEl.appendChild(rosterHead);

        (activeRoom.players || []).forEach((pl) => {
            const pRow = document.createElement('div');
            pRow.className = 'ui-rooms-player-row';
            pRow.innerHTML = `
                <span class="ui-rooms-player-name">${escapeHtml(pl.name)}${pl.isHost ? ' <span class="ui-rooms-host-tag">HOST</span>' : ''}</span>
                <span class="ui-rooms-ready-tag ${pl.ready ? 'ui-rooms-ready-tag--yes' : ''}">${pl.ready ? 'READY' : 'NOT READY'}</span>
            `;
            rosterEl.appendChild(pRow);
        });

        const foot = document.createElement('div');
        foot.className = 'ui-rooms-footer';

        const leaveBtn = createButton({
            label: 'LEAVE ROOM',
            variant: 'ghost',
            onClick: handleLeaveRoom
        });
        const readyBtn = createButton({
            label: isReady ? 'READY ✓' : 'SET READY',
            onClick: () => {
                isReady = !isReady;
                const me = (activeRoom.players || []).find((p) => p.id === 'self' || p.name === getCallsign());
                if (me) me.ready = isReady;
                if (activeRoom.isOnline && isServerConnected()) {
                    try { window.MP.signallingSocket.emit('set_ready', { ready: isReady }); } catch { /* ignore */ }
                }
                renderLobby();
            }
        });
        const startBtn = createButton({
            label: 'START MATCH',
            variant: 'primary',
            icon: 'play',
            onClick: handleStartRoomMatch
        });
        startBtn.buttonEl.id = 'ui-room-start-match-btn';

        foot.append(leaveBtn, readyBtn, startBtn);
        lobbyPane.append(topCard, rosterEl, foot);
    }

    shell.body.append(header, toastEl, createPane, joinPane, lobbyPane);
    el.appendChild(shell.el);

    syncCreateMapOptions();

    return {
        el,
        onEnter() {
            const s = store.getState();
            selectMode.value = s.mode || 'tdm';
            syncCreateMapOptions();
            if (!inputTitle.value) inputTitle.value = `${getCallsign()} SQUAD`;
            syncConnectionBadge();
            bindMultiplayerEvents();
            requestRoomList(false);
            const targetTab = activeRoom ? 'lobby' : (s.roomsInitialTab || 'join');
            setActiveTab(targetTab);
        },
        handleKey(e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                store.setScreen('menu');
                return true;
            }
            return false;
        },
        destroy() {}
    };
}
