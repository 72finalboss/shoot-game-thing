/* ============================================================================
   ROOM & MATCHMAKING MANAGER (backend/roomManager.js)
   ----------------------------------------------------------------------------
   Manages multiplayer room lifecycle, room settings, lobby rosters, public
   room browsing filters/sorting, and quick-match / matchmaking placement.
   ============================================================================ */
'use strict';

const VALID_MODES = ['BATTLE_ROYALE', 'STANDARD', 'GUN_GAME', 'HEROIC'];
const VALID_MAPS = [
    'citymap',
    'heroic_arena',
    'city_1',
    'arena',
    'resoforge',
    'warface',
    'kitchen',
    'residence',
    'range'
];

const ROOM_IDLE_GRACE_MS = 60 * 1000;

const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

function cleanName(n) {
    return String(n || '')
        .replace(/[^\w\- ]/g, '')
        .trim()
        .slice(0, 16)
        .toUpperCase();
}

function cleanRoom(r) {
    return String(r || '')
        .replace(/[^\w\-]/g, '')
        .trim()
        .slice(0, 24)
        .toUpperCase() || 'DEFAULT';
}

function cleanTitle(t, fallback = 'TACTICAL LOBBY') {
    const cleaned = String(t || '')
        .replace(/[^\w\- \.\[\]\/]/g, '')
        .trim()
        .slice(0, 32)
        .toUpperCase();
    return cleaned || fallback;
}

function normalizeMode(mode, fallback = 'BATTLE_ROYALE') {
    const m = String(mode || '').trim().toUpperCase();
    return VALID_MODES.includes(m) ? m : fallback;
}

function normalizeMap(map, mode) {
    if (mode === 'BATTLE_ROYALE') return 'citymap';
    if (mode === 'HEROIC') return 'heroic_arena';
    const raw = String(map || '').trim();
    if (raw === 'ANY') return 'ANY';
    if (VALID_MAPS.includes(raw) && raw !== 'citymap' && raw !== 'heroic_arena') return raw;
    return 'city_1';
}

class RoomManager {
    constructor() {
        this.rooms = new Map();
        this.matchmakingQueue = new Map(); // socketId -> { socketId, name, mode, map, joinedAt, timer }
        this._seqCounter = 100;
    }

    _generateRoomCode(prefix = 'RM') {
        for (let i = 0; i < 50; i++) {
            this._seqCounter = (this._seqCounter + 1) % 9000;
            const candidate = `${prefix}-${100 + this._seqCounter}`;
            if (!this.rooms.has(candidate)) return candidate;
        }
        return `${prefix}-${Date.now().toString(36).toUpperCase().slice(-5)}`;
    }

    ensureRoom(roomCode, opts = {}, updateIfEmpty = false) {
        const code = cleanRoom(roomCode);
        const now = Date.now();
        let existing = this.rooms.get(code);

        if (!existing) {
            const mode = normalizeMode(opts.mode, 'BATTLE_ROYALE');
            const map = normalizeMap(opts.map, mode);
            const maxPlayers = clamp(Math.round(num(Number(opts.maxPlayers), mode === 'BATTLE_ROYALE' ? 20 : 12)), 2, 20);
            const isMatchmaking = Boolean(opts.isMatchmaking);
            const isCustom = opts.isCustom !== undefined ? Boolean(opts.isCustom) : !isMatchmaking;
            existing = {
                room: code,
                title: cleanTitle(opts.title, `${code} LOBBY`),
                mode,
                map: map === 'ANY' ? 'city_1' : map,
                maxPlayers,
                fillBots: isMatchmaking ? false : (opts.fillBots !== undefined ? Boolean(opts.fillBots) : true),
                isPrivate: Boolean(opts.isPrivate),
                isCustom,
                isMatchmaking,
                status: (opts.status === 'IN_PROGRESS') ? 'IN_PROGRESS' : 'WAITING',
                hostId: opts.hostId || null,
                hostName: cleanName(opts.hostName) || 'SYSTEM',
                matchParams: opts.matchParams || null,
                createdAt: now,
                startedAt: opts.status === 'IN_PROGRESS' ? now : null,
                updatedAt: now,
                emptiedAt: now
            };
            this.rooms.set(code, existing);
            return existing;
        }

        if (updateIfEmpty) {
            const hasExplicitMode = opts.mode !== undefined;
            const nextMode = hasExplicitMode ? normalizeMode(opts.mode, existing.mode) : existing.mode;
            existing.mode = nextMode;
            if (opts.map !== undefined || hasExplicitMode) {
                const nextMap = normalizeMap(opts.map !== undefined ? opts.map : existing.map, nextMode);
                existing.map = nextMap === 'ANY' ? 'city_1' : nextMap;
            }
            if (opts.title !== undefined) existing.title = cleanTitle(opts.title, existing.title);
            if (opts.maxPlayers !== undefined) {
                existing.maxPlayers = clamp(Math.round(num(Number(opts.maxPlayers), existing.maxPlayers)), 2, 20);
            }
            if (opts.isMatchmaking !== undefined) existing.isMatchmaking = Boolean(opts.isMatchmaking);
            if (opts.isCustom !== undefined) existing.isCustom = Boolean(opts.isCustom);
            if (opts.fillBots !== undefined) existing.fillBots = existing.isMatchmaking ? false : Boolean(opts.fillBots);
            if (existing.isMatchmaking) existing.fillBots = false;
            if (opts.isPrivate !== undefined) existing.isPrivate = Boolean(opts.isPrivate);
            if (opts.status === 'WAITING' || opts.status === 'IN_PROGRESS') {
                existing.status = opts.status;
                if (existing.status === 'IN_PROGRESS' && !existing.startedAt) existing.startedAt = now;
            }
            if (opts.matchParams !== undefined) existing.matchParams = opts.matchParams;
            if (opts.hostId) existing.hostId = opts.hostId;
            if (opts.hostName) existing.hostName = cleanName(opts.hostName) || existing.hostName;
            existing.updatedAt = now;
        }

        return existing;
    }

    getRoomPlayers(roomCode, playersMap) {
        const code = cleanRoom(roomCode);
        if (!playersMap) return [];
        return Object.values(playersMap).filter((p) => p && p.joined && p.room === code);
    }

    syncRoomPlayers(roomCode, playersMap) {
        const code = cleanRoom(roomCode);
        const room = this.rooms.get(code);
        if (!room) return null;

        const members = this.getRoomPlayers(code, playersMap);
        const now = Date.now();

        if (members.length === 0) {
            room.hostId = null;
            room.hostName = 'SYSTEM';
            room.status = 'WAITING';
            room.startedAt = null;
            if (!room.emptiedAt) room.emptiedAt = now;
            room.updatedAt = now;
            return room;
        }

        room.emptiedAt = null;
        const currentHost = members.find((m) => m.id === room.hostId);
        if (!currentHost) {
            room.hostId = members[0].id;
            room.hostName = members[0].name;
        } else {
            room.hostName = currentHost.name;
        }
        room.updatedAt = now;
        return room;
    }

    pruneIdleRooms(playersMap) {
        const now = Date.now();
        for (const [code, room] of this.rooms.entries()) {
            const members = this.getRoomPlayers(code, playersMap);
            if (members.length === 0) {
                const emptySince = room.emptiedAt || room.createdAt || now;
                const grace = room.isMatchmaking ? 10000 : ROOM_IDLE_GRACE_MS;
                if (now - emptySince > grace) {
                    this.rooms.delete(code);
                }
            }
        }
    }

    updateRoomSettings(roomCode, requesterId, settings = {}, playersMap = null) {
        const code = cleanRoom(roomCode);
        const room = this.ensureRoom(code);
        if (playersMap) this.syncRoomPlayers(code, playersMap);

        if (room.hostId && requesterId && room.hostId !== requesterId) {
            return { ok: false, error: 'Only the room host can update room settings.' };
        }

        const nextMode = settings.mode !== undefined
            ? normalizeMode(settings.mode, room.mode)
            : room.mode;

        room.mode = nextMode;
        if (nextMode === 'BATTLE_ROYALE') {
            room.map = 'citymap';
        } else if (nextMode === 'HEROIC') {
            room.map = 'heroic_arena';
        } else if (settings.map !== undefined || settings.mode !== undefined) {
            const candidateMap = normalizeMap(settings.map !== undefined ? settings.map : room.map, nextMode);
            room.map = candidateMap === 'ANY' ? 'city_1' : candidateMap;
        }

        if (settings.title !== undefined) {
            room.title = cleanTitle(settings.title, room.title);
        }
        if (settings.maxPlayers !== undefined) {
            const memberCount = playersMap ? this.getRoomPlayers(code, playersMap).length : 1;
            const requestedMax = clamp(Math.round(num(Number(settings.maxPlayers), room.maxPlayers)), 2, 20);
            room.maxPlayers = Math.max(requestedMax, Math.min(20, memberCount));
        }
        if (settings.fillBots !== undefined) {
            room.fillBots = Boolean(settings.fillBots);
        }
        if (settings.isPrivate !== undefined) {
            room.isPrivate = Boolean(settings.isPrivate);
        }
        if (settings.status === 'WAITING' || settings.status === 'IN_PROGRESS') {
            room.status = settings.status;
            room.startedAt = room.status === 'IN_PROGRESS' ? (room.startedAt || Date.now()) : null;
        }

        room.updatedAt = Date.now();
        return { ok: true, room };
    }

    markMatchStarted(roomCode, playersMap) {
        const code = cleanRoom(roomCode);
        const room = this.ensureRoom(code);
        room.status = 'IN_PROGRESS';
        room.startedAt = Date.now();
        room.updatedAt = Date.now();
        if (playersMap) this.syncRoomPlayers(code, playersMap);
        return room;
    }

    getRoomState(roomCode, playersMap) {
        const code = cleanRoom(roomCode);
        const room = this.rooms.get(code);
        if (!room) {
            return {
                room: code,
                title: `${code} LOBBY`,
                mode: 'BATTLE_ROYALE',
                map: 'citymap',
                status: 'WAITING',
                isPrivate: false,
                fillBots: false,
                isCustom: false,
                isMatchmaking: false,
                hostId: null,
                hostName: 'SYSTEM',
                matchParams: null,
                count: 0,
                maxPlayers: 20,
                bots: 0,
                createdAt: Date.now(),
                startedAt: null,
                updatedAt: Date.now(),
                players: []
            };
        }
        this.syncRoomPlayers(code, playersMap);

        const members = this.getRoomPlayers(code, playersMap);
        const mappedPlayers = members.map((p, idx) => ({
            id: p.id,
            name: p.name,
            alive: Boolean(p.alive),
            health: num(p.health, 100),
            score: num(p.score, 0),
            kills: num(p.kills, 0),
            deaths: num(p.deaths, 0),
            ready: Boolean(p.ready),
            isHost: room.hostId ? (p.id === room.hostId) : idx === 0
        }));

        const count = mappedPlayers.length;
        const maxPlayers = room.maxPlayers || 20;
        const fillBots = room.isMatchmaking ? false : Boolean(room.fillBots);
        const bots = fillBots ? Math.max(0, maxPlayers - count) : 0;

        return {
            room: room.room,
            title: room.title,
            mode: room.mode,
            map: room.map,
            status: room.status,
            isPrivate: room.isPrivate,
            fillBots,
            isCustom: Boolean(room.isCustom),
            isMatchmaking: Boolean(room.isMatchmaking),
            hostId: room.hostId,
            hostName: room.hostName,
            matchParams: room.matchParams || null,
            count,
            maxPlayers,
            bots,
            createdAt: room.createdAt,
            startedAt: room.startedAt,
            updatedAt: room.updatedAt,
            players: mappedPlayers
        };
    }

    listRooms(filters = {}, playersMap = {}) {
        this.pruneIdleRooms(playersMap);

        const includePrivate = filters.includePrivate === true || filters.includePrivate === 'true' || filters.includePrivate === '1';
        const modeFilter = filters.mode && filters.mode !== 'ALL' ? normalizeMode(filters.mode, '') : '';
        const mapFilter = filters.map && filters.map !== 'ALL' ? String(filters.map).trim() : '';
        const statusFilter = filters.status && filters.status !== 'ALL' ? String(filters.status).trim().toUpperCase() : '';
        const hideFull = filters.hideFull === true || filters.hideFull === 'true' || filters.hideFull === '1';
        const search = String(filters.search || '').trim().toLowerCase();

        const results = [];
        for (const room of this.rooms.values()) {
            const state = this.getRoomState(room.room, playersMap);
            if (!includePrivate && state.isPrivate) continue;
            if (modeFilter && state.mode !== modeFilter) continue;
            if (mapFilter && state.map !== mapFilter) continue;
            if (statusFilter && state.status !== statusFilter) continue;
            if (hideFull && state.count >= state.maxPlayers) continue;

            if (search) {
                const hay = `${state.room} ${state.title} ${state.hostName} ${state.map} ${state.mode}`.toLowerCase();
                if (!hay.includes(search)) continue;
            }

            results.push({
                room: state.room,
                title: state.title,
                mode: state.mode,
                map: state.map,
                status: state.status,
                isPrivate: state.isPrivate,
                fillBots: state.fillBots,
                hostName: state.hostName,
                count: state.count,
                maxPlayers: state.maxPlayers,
                bots: state.bots,
                createdAt: state.createdAt,
                updatedAt: state.updatedAt
            });
        }

        // Sort: WAITING with humans -> IN_PROGRESS with humans -> empty WAITING -> updatedAt desc
        results.sort((a, b) => {
            const rank = (r) => {
                if (r.status === 'WAITING' && r.count > 0) return 0;
                if (r.status === 'IN_PROGRESS' && r.count > 0) return 1;
                if (r.status === 'WAITING') return 2;
                return 3;
            };
            const ra = rank(a);
            const rb = rank(b);
            if (ra !== rb) return ra - rb;
            if (b.count !== a.count) return b.count - a.count;
            return b.updatedAt - a.updatedAt;
        });

        return results;
    }

    enqueuePlayer(socketId, opts = {}) {
        const id = String(socketId);
        this.dequeuePlayer(id);
        const mode = normalizeMode(opts.mode, 'BATTLE_ROYALE');
        const map = normalizeMap(opts.map || 'ANY', mode);
        const entry = {
            socketId: id,
            name: cleanName(opts.name) || 'OPERATOR',
            mode,
            map,
            joinedAt: Date.now(),
            timer: null
        };
        this.matchmakingQueue.set(id, entry);
        return entry;
    }

    dequeuePlayer(socketId) {
        const id = String(socketId);
        const entry = this.matchmakingQueue.get(id);
        if (entry && entry.timer) {
            clearTimeout(entry.timer);
            entry.timer = null;
        }
        return this.matchmakingQueue.delete(id);
    }

    getQueueStats() {
        return {
            queueSize: this.matchmakingQueue.size
        };
    }

    findQueuedPeer(mode, map, excludeSocketId) {
        const targetMode = normalizeMode(mode, 'BATTLE_ROYALE');
        const targetMap = normalizeMap(map || 'ANY', targetMode);
        const excl = String(excludeSocketId || '');
        for (const entry of this.matchmakingQueue.values()) {
            if (entry.socketId === excl) continue;
            if (entry.mode !== targetMode) continue;
            if (targetMap !== 'ANY' && entry.map !== 'ANY' && entry.map !== targetMap) continue;
            return entry;
        }
        return null;
    }

    findOpenRoomForMatchmaking(opts = {}, playersMap = {}) {
        this.pruneIdleRooms(playersMap);

        const targetMode = normalizeMode(opts.mode, 'BATTLE_ROYALE');
        const rawMap = opts.map ? String(opts.map).trim() : 'ANY';
        const targetMap = targetMode === 'BATTLE_ROYALE'
            ? 'citymap'
            : (rawMap && rawMap !== 'ANY' && VALID_MAPS.includes(rawMap) && rawMap !== 'citymap' ? rawMap : 'ANY');

        const candidates = [];
        for (const room of this.rooms.values()) {
            const state = this.getRoomState(room.room, playersMap);
            if (state.isPrivate) continue;
            if (state.fillBots) continue; // Matchmaking never joins bot-autofill rooms
            if (state.mode !== targetMode) continue;
            if (targetMap !== 'ANY' && state.map !== targetMap) continue;
            if (state.count <= 0 || state.count >= state.maxPlayers) continue;
            if (!state.isMatchmaking && state.status !== 'WAITING') continue;
            candidates.push({ room, state });
        }

        if (!candidates.length) return null;

        candidates.sort((a, b) => {
            if (a.state.isMatchmaking !== b.state.isMatchmaking) {
                return a.state.isMatchmaking ? -1 : 1;
            }
            if (b.state.count !== a.state.count) {
                return b.state.count - a.state.count;
            }
            return b.state.updatedAt - a.state.updatedAt;
        });

        return candidates[0].room;
    }

    createMatchmakingRoom(opts = {}) {
        const targetMode = normalizeMode(opts.mode, 'BATTLE_ROYALE');
        const rawMap = opts.map ? String(opts.map).trim() : 'ANY';
        const resolvedMap = targetMode === 'BATTLE_ROYALE'
            ? 'citymap'
            : (rawMap && rawMap !== 'ANY' && VALID_MAPS.includes(rawMap) && rawMap !== 'citymap' ? rawMap : 'city_1');

        const prefix = targetMode === 'BATTLE_ROYALE' ? 'BR' : (targetMode === 'GUN_GAME' ? 'GG' : 'TDM');
        const code = this._generateRoomCode(prefix);

        return this.ensureRoom(code, {
            title: targetMode === 'BATTLE_ROYALE' ? 'BR MATCHMAKING' : (targetMode === 'GUN_GAME' ? 'GUN GAME MATCHMAKING' : 'TDM MATCHMAKING'),
            mode: targetMode,
            map: resolvedMap,
            maxPlayers: targetMode === 'BATTLE_ROYALE' ? 20 : 12,
            fillBots: false,
            isPrivate: false,
            isCustom: false,
            isMatchmaking: true,
            status: 'IN_PROGRESS',
            hostName: cleanName(opts.name) || 'MATCHMAKER',
            matchParams: {
                flightAng: Math.random() * Math.PI * 2,
                flightOffset: (Math.random() - 0.5) * 120,
                zoneOffX: (Math.random() - 0.5) * 60,
                zoneOffZ: (Math.random() - 0.5) * 60
            }
        }, true);
    }

    findOrCreateMatchRoom(opts = {}, playersMap = {}) {
        const existing = this.findOpenRoomForMatchmaking(opts, playersMap);
        if (existing) {
            return { room: existing, created: false };
        }
        const createdRoom = this.createMatchmakingRoom(opts);
        return { room: createdRoom, created: true };
    }
}

module.exports = {
    RoomManager,
    VALID_MODES,
    VALID_MAPS,
    cleanName,
    cleanRoom,
    cleanTitle
};
