const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const { RoomManager, cleanName, cleanRoom } = require('./roomManager');
const { HeroicRoomManager } = require('./heroicRoomManager');
const { createOriginChecker } = require('./corsPolicy');

const originChecker = createOriginChecker(process.env.ALLOWED_ORIGINS);

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: (origin, callback) => {
            if (originChecker.isAllowed(origin)) {
                return callback(null, true);
            }
            return callback(new Error('Origin not allowed by CORS'));
        },
        methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS']
    }
});

const FRONTEND_DIR = path.resolve(__dirname, '..', 'frontend');

// CORS middleware so separated frontend (Cloudflare Pages or localhost:8080) can call REST APIs cleanly
app.use((req, res, next) => {
    const reqOrigin = req.headers.origin;
    const allowHeader = originChecker.allowedHeaderFor(reqOrigin);
    if (allowHeader) {
        res.setHeader('Access-Control-Allow-Origin', allowHeader);
        if (!originChecker.allowAll) {
            res.setHeader('Vary', 'Origin');
        }
    } else if (originChecker.allowAll) {
        res.setHeader('Access-Control-Allow-Origin', '*');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
        return res.status(allowHeader || originChecker.allowAll ? 204 : 403).end();
    }
    next();
});

app.use(express.json());

/* ============================================================================
   MULTIPLAYER BACKEND SERVER
   - Room Management & Live Room Browser
   - Matchmaking & Quick-Match Placement
   - WebRTC Signalling (SDP/ICE) + Transparent Socket.IO Fallback Relay
   ============================================================================ */
const MAX_HEALTH = 100;
const MAX_DAMAGE_PER_HIT = 300;
const players = {};
const roomManager = new RoomManager();
const heroicRoomManager = new HeroicRoomManager(io);
const roomPostMatch = new Map();
const POST_MATCH_DURATION_MS = 30 * 1000;
const POST_MATCH_VOTED_DURATION_MS = 10 * 1000;
const POST_MATCH_VOTE_MAPS = ['city_1', 'arena', 'resoforge', 'warface', 'kitchen', 'residence'];

function shuffleServerArray(arr) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = out[i]; out[i] = out[j]; out[j] = tmp;
    }
    return out;
}

function generateServerVoteChoices(currentMap, currentMode) {
    const others = shuffleServerArray(POST_MATCH_VOTE_MAPS.filter((m) => m !== currentMap));
    const fallbackAll = shuffleServerArray(POST_MATCH_VOTE_MAPS);
    const used = new Set();
    const pick = () => {
        for (const m of [...others, ...fallbackAll]) {
            if (!used.has(m)) {
                used.add(m);
                return m;
            }
        }
        return 'city_1';
    };
    return shuffleServerArray([
        { map: pick(), mode: 'STANDARD' },
        { map: pick(), mode: 'GUN_GAME' },
        { map: 'citymap', mode: 'BATTLE_ROYALE' }
    ]);
}

function launchRoomMatch(roomCode, targetMode, targetMap, startedBy = 'HOST', data = {}) {
    const code = cleanRoom(roomCode);
    const room = roomManager.markMatchStarted(code, players);
    const effectiveMode = targetMode && ['BATTLE_ROYALE', 'STANDARD', 'GUN_GAME', 'HEROIC'].includes(String(targetMode).toUpperCase())
        ? String(targetMode).toUpperCase()
        : room.mode;
    room.mode = effectiveMode;
    room.map = effectiveMode === 'BATTLE_ROYALE'
        ? 'citymap'
        : (effectiveMode === 'HEROIC'
            ? 'heroic_arena'
            : ((targetMap && POST_MATCH_VOTE_MAPS.includes(targetMap)) || targetMap === 'range' ? targetMap : (room.map && room.map !== 'citymap' ? room.map : 'city_1')));

    if (effectiveMode === 'HEROIC') {
        const roomMembers = roomManager.getRoomPlayers(room.room, players);
        console.log(`[HEROIC-MP] Starting 12-player Heroic tournament in room [${room.room}] (${roomMembers.length} humans) initiated by ${startedBy}`);
        heroicRoomManager.startMatch(room.room, roomMembers, { feverEnabled: Boolean(data.feverEnabled) });
        io.to(room.room).emit('heroic_match_start', {
            room: room.room,
            mode: 'HEROIC',
            startedBy,
            map: 'heroic_arena',
            maxPlayers: 12,
            feverEnabled: Boolean(data.feverEnabled)
        });
    } else if (effectiveMode === 'STANDARD' || effectiveMode === 'GUN_GAME') {
        console.log(`[${effectiveMode}-MP] Starting match in room [${room.room}] on map [${room.map}] initiated by ${startedBy}`);
        io.to(room.room).emit('tdm_match_start', {
            room: room.room,
            mode: effectiveMode,
            startedBy,
            map: room.map,
            maxPlayers: room.maxPlayers,
            fillBots: room.fillBots
        });
    } else {
        const flightAng = typeof data.flightAng === 'number' ? data.flightAng : Math.random() * Math.PI * 2;
        const flightOffset = typeof data.flightOffset === 'number' ? data.flightOffset : (Math.random() - 0.5) * 120;
        const zoneOffX = typeof data.zoneOffX === 'number' ? data.zoneOffX : (Math.random() - 0.5) * 60;
        const zoneOffZ = typeof data.zoneOffZ === 'number' ? data.zoneOffZ : (Math.random() - 0.5) * 60;
        console.log(`[BR-MP] Starting ${room.maxPlayers}-survivor BR match in room [${room.room}] initiated by ${startedBy}`);
        io.to(room.room).emit('br_match_start', {
            room: room.room,
            startedBy,
            flightAng,
            flightOffset,
            zoneOffX,
            zoneOffZ,
            totalPlayers: room.maxPlayers,
            fillBots: room.fillBots
        });
    }

    broadcastLobby(room.room);
    broadcastRooms();
}

function tallyRoomPostMatchVotes(pm) {
    const counts = [0, 0, 0];
    pm.playerVotes.forEach((choiceIdx) => {
        if (choiceIdx >= 0 && choiceIdx < 3) counts[choiceIdx]++;
    });
    let bestIdx = 0;
    for (let i = 1; i < counts.length; i++) {
        if (counts[i] > counts[bestIdx]) bestIdx = i;
    }
    return { counts, totalVotes: pm.playerVotes.size, leadingIndex: bestIdx };
}

function clearRoomPostMatch(roomCode) {
    const code = cleanRoom(roomCode);
    const pm = roomPostMatch.get(code);
    if (!pm) return;
    if (pm.timer) clearTimeout(pm.timer);
    if (pm.launchTimer) clearTimeout(pm.launchTimer);
    roomPostMatch.delete(code);
}

function scheduleRoomPostMatchFinish(code, pm, delayMs) {
    if (!pm) return;
    if (pm.timer) clearTimeout(pm.timer);
    pm.timer = setTimeout(() => {
        const tally = tallyRoomPostMatchVotes(pm);
        const winner = pm.choices[tally.leadingIndex] || pm.choices[0];
        io.to(code).emit('postmatch_result', {
            room: code,
            winner,
            votes: tally.counts,
            winningIndex: tally.leadingIndex
        });
        pm.launchTimer = setTimeout(() => {
            clearRoomPostMatch(code);
            if (roomManager.getRoomPlayers(code, players).length > 0) {
                launchRoomMatch(code, winner.mode, winner.map, 'MAP VOTE');
            }
        }, 550);
    }, Math.max(0, delayMs));
}

function startRoomPostMatch(roomCode, summary = {}) {
    const code = cleanRoom(roomCode);
    if (roomPostMatch.has(code)) return roomPostMatch.get(code);

    const room = roomManager.ensureRoom(code);
    const members = roomManager.getRoomPlayers(code, players);
    const mode = summary.mode && ['BATTLE_ROYALE', 'STANDARD', 'GUN_GAME'].includes(String(summary.mode).toUpperCase())
        ? String(summary.mode).toUpperCase()
        : room.mode;
    const map = summary.map || room.map || (mode === 'BATTLE_ROYALE' ? 'citymap' : 'city_1');

    const serverScoreboard = members.map((m) => ({
        id: m.id,
        name: m.name,
        kills: m.kills || 0,
        deaths: m.deaths || 0,
        score: m.score || 0
    }));

    members.forEach((m) => {
        m.kills = 0;
        m.deaths = 0;
        m.score = 0;
        m.alive = false;
        m.health = MAX_HEALTH;
    });

    const choices = generateServerVoteChoices(map, mode);
    const endsAt = Date.now() + POST_MATCH_DURATION_MS;
    const pm = {
        room: code,
        mode,
        map,
        choices,
        playerVotes: new Map(),
        durationSec: Math.round(POST_MATCH_DURATION_MS / 1000),
        voteShortened: false,
        endsAt,
        timer: null,
        launchTimer: null
    };
    roomPostMatch.set(code, pm);
    scheduleRoomPostMatchFinish(code, pm, POST_MATCH_DURATION_MS);

    io.to(code).emit('postmatch_start', {
        room: code,
        mode,
        map,
        outcome: summary.outcome || 'MATCH COMPLETE',
        badge: summary.badge,
        title: summary.title,
        subtitle: summary.subtitle,
        sbMeta: summary.sbMeta,
        stats: summary.stats,
        choices,
        votes: [0, 0, 0],
        durationSec: Math.round(POST_MATCH_DURATION_MS / 1000),
        endsAt,
        serverScoreboard
    });

    return pm;
}

const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

function publicState(p) {
    return {
        id: p.id, name: p.name, room: p.room, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch,
        weapon: p.weapon, stance: p.stance, health: p.health, alive: p.alive,
        kills: p.kills, deaths: p.deaths, score: p.score, ready: Boolean(p.ready)
    };
}

function getRoomLobbyState(room) {
    return roomManager.getRoomState(room, players);
}

function getOnlinePlayersCount() {
    return Object.values(players).filter((p) => p && p.joined).length;
}

function broadcastLobby(room) {
    if (!room) return;
    const lobbyState = getRoomLobbyState(room);
    io.to(lobbyState.room).emit('lobby_update', lobbyState);
}

function broadcastRooms() {
    const rooms = roomManager.listRooms({}, players);
    io.emit('rooms_updated', {
        rooms,
        totalRooms: rooms.length,
        totalPlayersOnline: getOnlinePlayersCount(),
        queueSize: roomManager.getQueueStats().queueSize
    });
}

function leaveCurrentRoom(socket, p) {
    if (!p || !p.joined || !p.room) return null;
    const oldRoom = p.room;
    socket.leave(oldRoom);
    p.joined = false;
    p.alive = false;
    p.ready = false;
    p.room = '';
    socket.to(oldRoom).emit('player_left', socket.id);
    const pm = roomPostMatch.get(cleanRoom(oldRoom));
    if (pm) {
        pm.playerVotes.delete(socket.id);
        if (roomManager.getRoomPlayers(oldRoom, players).length === 0) {
            clearRoomPostMatch(oldRoom);
        } else {
            const tally = tallyRoomPostMatchVotes(pm);
            io.to(pm.room).emit('postmatch_vote_update', {
                room: pm.room,
                votes: tally.counts,
                totalVotes: tally.totalVotes,
                leadingIndex: tally.leadingIndex
            });
        }
    }
    roomManager.syncRoomPlayers(oldRoom, players);
    broadcastLobby(oldRoom);
    return oldRoom;
}

function joinSocketToRoom(socket, p, roomCode, roomOpts = null, updateIfEmpty = false) {
    const targetRoom = cleanRoom(roomCode);
    if (p.joined && p.room) {
        leaveCurrentRoom(socket, p);
    }

    const hadPlayersBefore = roomManager.getRoomPlayers(targetRoom, players).length > 0;
    roomManager.ensureRoom(
        targetRoom,
        roomOpts ? Object.assign({}, roomOpts, { hostId: hadPlayersBefore ? undefined : socket.id, hostName: p.name }) : {},
        updateIfEmpty && !hadPlayersBefore
    );

    p.joined = true;
    p.ready = false;
    p.alive = false;
    p.health = MAX_HEALTH;
    p.room = targetRoom;
    socket.join(targetRoom);

    roomManager.syncRoomPlayers(targetRoom, players);
    const roomMeta = getRoomLobbyState(targetRoom);

    const othersInRoom = Object.values(players)
        .filter((o) => o && o.joined && o.id !== socket.id && o.room === targetRoom)
        .map(publicState);

    socket.emit('welcome', {
        id: socket.id,
        name: p.name,
        room: targetRoom,
        roomMeta,
        players: othersInRoom
    });
    socket.to(targetRoom).emit('player_joined', publicState(p));
    broadcastLobby(targetRoom);
    broadcastRooms();

    console.log(`[MP] ${p.name} joined room [${targetRoom}] (${othersInRoom.length + 1} players in room)`);
    return roomMeta;
}

/* --- REST API Endpoints (Mounted before static middleware) --- */
app.get('/api/health', (req, res) => {
    const rooms = roomManager.listRooms({ includePrivate: true }, players);
    res.json({
        ok: true,
        uptime: process.uptime(),
        totalPlayers: getOnlinePlayersCount(),
        totalRooms: rooms.length,
        queueSize: roomManager.getQueueStats().queueSize
    });
});

app.get('/api/rooms', (req, res) => {
    const rooms = roomManager.listRooms(req.query || {}, players);
    res.json({
        ok: true,
        rooms,
        totalRooms: rooms.length,
        totalPlayersOnline: getOnlinePlayersCount(),
        queueSize: roomManager.getQueueStats().queueSize
    });
});

app.post('/api/rooms', (req, res) => {
    const body = req.body || {};
    const requestedCode = body.room ? cleanRoom(body.room) : roomManager._generateRoomCode(body.mode === 'STANDARD' ? 'TDM' : 'BR');
    roomManager.ensureRoom(requestedCode, {
        title: body.title,
        mode: body.mode,
        map: body.map,
        maxPlayers: body.maxPlayers,
        fillBots: body.fillBots,
        isPrivate: body.isPrivate,
        isCustom: true,
        isMatchmaking: false,
        hostName: body.hostName || body.name || 'HOST'
    }, true);
    const state = getRoomLobbyState(requestedCode);
    broadcastRooms();
    res.status(201).json({ ok: true, room: state });
});

app.post('/api/matchmake', (req, res) => {
    const body = req.body || {};
    const result = roomManager.findOrCreateMatchRoom({
        mode: body.mode,
        map: body.map,
        name: body.name
    }, players);
    const state = getRoomLobbyState(result.room.room);
    if (result.created) broadcastRooms();
    res.json({
        ok: true,
        matched: true,
        created: result.created,
        room: state
    });
});

app.get('/api/lobby', (req, res) => {
    const room = cleanRoom(req.query.room);
    res.json(getRoomLobbyState(room));
});

app.get('/api/players', (req, res) => {
    const active = Object.values(players)
        .filter((p) => p && p.joined)
        .map((p) => ({
            id: p.id,
            name: p.name,
            room: p.room,
            alive: p.alive,
            kills: p.kills,
            deaths: p.deaths,
            ready: Boolean(p.ready)
        }));
    res.json({ count: active.length, players: active });
});

function killPlayer(victim, killer, info = {}) {
    victim.alive = false;
    victim.health = 0;
    victim.deaths++;
    if (killer && killer !== victim) {
        killer.kills++;
        killer.score += 100 + (info.headshot ? 25 : 0);
    }
    const room = victim.room;
    const roomScores = Object.values(players)
        .filter((p) => p && p.joined && p.room === room)
        .map((p) => ({ id: p.id, kills: p.kills, deaths: p.deaths, score: p.score }));

    io.to(room).emit('player_killed', {
        victimId: victim.id, victimName: victim.name,
        killerId: killer ? killer.id : null, killerName: killer ? killer.name : 'ENV',
        weapon: info.weapon || (killer ? 'GUN' : 'HAZARD'),
        headshot: !!info.headshot, part: info.part || 'torso',
        impulse: info.impulse || null,
        scores: roomScores
    });
}

io.on('connection', (socket) => {
    console.log(`[NET] Player connected: ${socket.id}`);
    players[socket.id] = {
        id: socket.id, name: 'PLAYER', room: 'DEFAULT', joined: false, ready: false,
        x: 0, y: 0, z: 0, yaw: 0, pitch: 0, weapon: 'm4a1', stance: 'STAND',
        health: MAX_HEALTH, alive: false, kills: 0, deaths: 0, score: 0
    };

    socket.on('get_lobby', (data = {}) => {
        const p = players[socket.id];
        const room = cleanRoom((data && data.room) || (p && p.room));
        socket.emit('lobby_update', getRoomLobbyState(room));
    });

    socket.on('get_rooms', (filters = {}) => {
        const rooms = roomManager.listRooms(filters || {}, players);
        socket.emit('rooms_list', {
            rooms,
            totalRooms: rooms.length,
            totalPlayersOnline: getOnlinePlayersCount(),
            queueSize: roomManager.getQueueStats().queueSize
        });
    });

    socket.on('create_room', (data = {}) => {
        const p = players[socket.id];
        if (!p) return;
        p.name = cleanName(data.name) || p.name || ('PLAYER-' + socket.id.slice(0, 4).toUpperCase());
        const roomCode = data.room
            ? cleanRoom(data.room)
            : roomManager._generateRoomCode(data.mode === 'STANDARD' ? 'TDM' : (data.mode === 'GUN_GAME' ? 'GG' : (data.mode === 'HEROIC' ? 'HX' : 'BR')));

        const roomMeta = joinSocketToRoom(socket, p, roomCode, {
            title: data.title,
            mode: data.mode || 'BATTLE_ROYALE',
            map: data.map,
            maxPlayers: data.maxPlayers,
            fillBots: data.fillBots,
            isPrivate: data.isPrivate,
            isCustom: true,
            isMatchmaking: false
        }, true);

        socket.emit('room_created', roomMeta);
    });

    socket.on('join', (data = {}) => {
        const p = players[socket.id];
        if (!p) return;
        p.name = cleanName(data.name) || ('PLAYER-' + socket.id.slice(0, 4).toUpperCase());
        const targetRoom = cleanRoom(data.room);
        const hasRoomConfig = data.title !== undefined || data.mode !== undefined || data.map !== undefined || data.maxPlayers !== undefined || data.isPrivate !== undefined || data.fillBots !== undefined;
        joinSocketToRoom(socket, p, targetRoom, hasRoomConfig ? {
            title: data.title,
            mode: data.mode,
            map: data.map,
            maxPlayers: data.maxPlayers,
            fillBots: data.fillBots,
            isPrivate: data.isPrivate
        } : null, hasRoomConfig);
    });

    socket.on('leave_room', () => {
        const p = players[socket.id];
        if (!p) return;
        const oldRoom = leaveCurrentRoom(socket, p);
        if (oldRoom) {
            broadcastRooms();
            socket.emit('room_left', { room: oldRoom });
        }
    });

    socket.on('update_room_settings', (data = {}) => {
        const p = players[socket.id];
        if (!p || !p.joined || !p.room) return;
        const res = roomManager.updateRoomSettings(p.room, socket.id, data, players);
        if (!res.ok) {
            socket.emit('room_error', { message: res.error });
            return;
        }
        broadcastLobby(p.room);
        broadcastRooms();
    });

    socket.on('set_ready', (data = {}) => {
        const p = players[socket.id];
        if (!p || !p.joined || !p.room) return;
        p.ready = Boolean(data.ready);
        broadcastLobby(p.room);
    });

    socket.on('matchmake_start', (data = {}) => {
        const p = players[socket.id];
        if (!p) return;
        if (data.name) {
            p.name = cleanName(data.name) || p.name;
        } else if (!p.name || p.name === 'PLAYER') {
            p.name = 'PLAYER-' + socket.id.slice(0, 4).toUpperCase();
        }

        roomManager.dequeuePlayer(socket.id);
        if (p.joined && p.room) {
            leaveCurrentRoom(socket, p);
            broadcastRooms();
        }

        const mode = (data.mode && ['BATTLE_ROYALE', 'STANDARD', 'GUN_GAME', 'HEROIC'].includes(String(data.mode).toUpperCase()))
            ? String(data.mode).toUpperCase()
            : 'BATTLE_ROYALE';
        const map = data.map || (mode === 'BATTLE_ROYALE' ? 'citymap' : (mode === 'HEROIC' ? 'heroic_arena' : 'ANY'));
        const timeoutMs = typeof data.timeoutMs === 'number'
            ? Math.max(100, Math.min(60000, data.timeoutMs))
            : 30000;

        // Check 1: Join an existing open matchmaking / bot-free room with players
        const openRoom = roomManager.findOpenRoomForMatchmaking({ mode, map }, players);
        if (openRoom) {
            const roomMeta = joinSocketToRoom(socket, p, openRoom.room);
            socket.emit('matchmake_found', {
                created: false,
                autoDeploy: true,
                room: roomMeta
            });
            return;
        }

        // Check 2: Pair with another player currently waiting in the queue for the same mode
        const peerEntry = roomManager.findQueuedPeer(mode, map, socket.id);
        if (peerEntry) {
            const peerSocket = io.sockets.sockets.get(peerEntry.socketId);
            const peerPlayer = players[peerEntry.socketId];
            roomManager.dequeuePlayer(peerEntry.socketId);

            if (peerSocket && peerSocket.connected && peerPlayer) {
                const chosenMap = (map && map !== 'ANY') ? map : peerEntry.map;
                const newRoom = roomManager.createMatchmakingRoom({
                    mode,
                    map: chosenMap,
                    name: peerPlayer.name
                });
                joinSocketToRoom(peerSocket, peerPlayer, newRoom.room);
                joinSocketToRoom(socket, p, newRoom.room);
                const finalMeta = getRoomLobbyState(newRoom.room);

                peerSocket.emit('matchmake_found', {
                    created: true,
                    autoDeploy: true,
                    reason: 'paired',
                    room: finalMeta
                });
                socket.emit('matchmake_found', {
                    created: true,
                    autoDeploy: true,
                    reason: 'paired',
                    room: finalMeta
                });
                return;
            }
        }

        // Check 3: Wait in queue up to timeoutMs (default 30s), then auto-create a solo matchmaking room
        const entry = roomManager.enqueuePlayer(socket.id, {
            name: p.name,
            mode,
            map
        });

        socket.emit('matchmake_status', {
            state: 'SEARCHING',
            mode: entry.mode,
            map: entry.map,
            timeoutSec: Math.round(timeoutMs / 1000),
            queueSize: roomManager.getQueueStats().queueSize
        });
        broadcastRooms();

        entry.timer = setTimeout(() => {
            if (!roomManager.matchmakingQueue.has(socket.id)) return;
            roomManager.dequeuePlayer(socket.id);
            const currentP = players[socket.id];
            if (!currentP || !socket.connected) {
                broadcastRooms();
                return;
            }
            const createdRoom = roomManager.createMatchmakingRoom({
                mode: entry.mode,
                map: entry.map,
                name: currentP.name
            });
            const roomMeta = joinSocketToRoom(socket, currentP, createdRoom.room);
            socket.emit('matchmake_found', {
                created: true,
                autoDeploy: true,
                reason: 'timeout_created',
                room: roomMeta
            });
        }, timeoutMs);
    });

    socket.on('matchmake_cancel', () => {
        roomManager.dequeuePlayer(socket.id);
        socket.emit('matchmake_status', {
            state: 'CANCELLED',
            queueSize: roomManager.getQueueStats().queueSize
        });
        broadcastRooms();
    });

    function handleMatchStart(data = {}) {
        const p = players[socket.id];
        const roomCode = (p && p.room) || cleanRoom(data.room) || 'DEFAULT';
        const senderName = (p && p.name) || 'HOST';
        clearRoomPostMatch(roomCode);
        const room = roomManager.ensureRoom(roomCode);
        const effectiveMode = data.mode && ['BATTLE_ROYALE', 'STANDARD', 'GUN_GAME', 'HEROIC'].includes(String(data.mode).toUpperCase())
            ? String(data.mode).toUpperCase()
            : room.mode;
        launchRoomMatch(roomCode, effectiveMode, data.map || room.map, senderName, data);
    }

    socket.on('br_start_match', (data = {}) => handleMatchStart(Object.assign({}, data, { mode: 'BATTLE_ROYALE' })));
    socket.on('heroic_start_match', (data = {}) => handleMatchStart(Object.assign({}, data, { mode: 'HEROIC' })));
    socket.on('match_start', (data = {}) => handleMatchStart(data));

    socket.on('heroic_select_weapon', (data = {}) => {
        const p = players[socket.id];
        if (!p || !p.room) return;
        const res = heroicRoomManager.handleWeaponSelect(p.room, socket.id, data.weaponKey);
        if (!res.ok && res.error) socket.emit('room_error', { message: res.error });
    });

    socket.on('heroic_draft_pick', (data = {}) => {
        const p = players[socket.id];
        if (!p || !p.room) return;
        heroicRoomManager.handleDraftPick(p.room, socket.id, data.cardId);
    });

    socket.on('heroic_round_result', (data = {}) => {
        const p = players[socket.id];
        if (!p || !p.room) return;
        heroicRoomManager.handleRoundResult(p.room, data.winnerId, data.loserId);
    });

    socket.on('heroic_vote_event', (data = {}) => {
        const p = players[socket.id];
        if (!p || !p.room) return;
        heroicRoomManager.handleSpectatorVote(p.room, socket.id, data.eventId);
    });

    socket.on('heroic_advance_round', () => {
        const p = players[socket.id];
        if (!p || !p.room) return;
        heroicRoomManager.advanceRound(p.room);
    });

    socket.on('match_ended', (data = {}) => {
        const p = players[socket.id];
        if (!p || !p.joined || !p.room) return;
        startRoomPostMatch(p.room, data || {});
    });

    socket.on('postmatch_vote', (data = {}) => {
        const p = players[socket.id];
        if (!p || !p.joined || !p.room) return;
        const pm = roomPostMatch.get(cleanRoom(p.room));
        if (!pm) return;
        const idx = Number(data.choiceIndex);
        if (!Number.isInteger(idx) || idx < 0 || idx >= pm.choices.length) return;
        pm.playerVotes.set(socket.id, idx);
        if (!pm.voteShortened) {
            pm.voteShortened = true;
            const capEndsAt = Date.now() + POST_MATCH_VOTED_DURATION_MS;
            if (pm.endsAt > capEndsAt) {
                pm.endsAt = capEndsAt;
                pm.durationSec = Math.round(POST_MATCH_VOTED_DURATION_MS / 1000);
                scheduleRoomPostMatchFinish(pm.room, pm, Math.max(0, pm.endsAt - Date.now()));
            }
        }
        const tally = tallyRoomPostMatchVotes(pm);
        io.to(pm.room).emit('postmatch_vote_update', {
            room: pm.room,
            votes: tally.counts,
            totalVotes: tally.totalVotes,
            leadingIndex: tally.leadingIndex,
            endsAt: pm.endsAt,
            durationSec: pm.durationSec,
            voteShortened: pm.voteShortened
        });
    });

    /* --- WebRTC Signalling Exchange --- */
    socket.on('signal', (payload) => {
        if (!payload || !payload.to) return;
        io.to(payload.to).emit('signal', {
            from: socket.id,
            type: payload.type,
            data: payload.data
        });
    });

    /* --- Fallback Relay Listeners (Active if WebRTC is blocked/fails) --- */
    socket.on('state', (d = {}) => {
        const p = players[socket.id];
        if (!p || !p.joined) return;
        p.x = num(d.x, p.x); p.y = num(d.y, p.y); p.z = num(d.z, p.z);
        p.yaw = num(d.yaw, p.yaw); p.pitch = num(d.pitch, p.pitch);
        if (typeof d.weapon === 'string') p.weapon = d.weapon.slice(0, 24);
        if (typeof d.stance === 'string') p.stance = d.stance.slice(0, 12);

        socket.to(p.room).volatile.emit('player_state', {
            id: p.id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch, weapon: p.weapon, stance: p.stance
        });
    });

    socket.on('spawn', (d = {}) => {
        const p = players[socket.id];
        if (!p || !p.joined) return;
        p.alive = true; p.health = MAX_HEALTH;
        p.x = num(d.x, p.x); p.y = num(d.y, p.y); p.z = num(d.z, p.z);
        io.to(p.room).emit('player_spawned', publicState(p));
    });

    socket.on('shot', (d = {}) => {
        const p = players[socket.id];
        if (!p || !p.joined || !p.alive) return;
        socket.to(p.room).emit('player_shot', {
            id: p.id, ox: num(d.ox), oy: num(d.oy), oz: num(d.oz),
            dx: num(d.dx), dy: num(d.dy), dz: num(d.dz, -1),
            weapon: typeof d.weapon === 'string' ? d.weapon.slice(0, 24) : 'm4a1',
            suppressed: !!d.suppressed
        });
    });

    socket.on('utility_throw', (d = {}) => {
        const p = players[socket.id];
        if (!p || !p.joined || !p.alive) return;
        socket.to(p.room).emit('player_utility_throw', {
            id: p.id,
            utilityId: typeof d.utilityId === 'string' ? d.utilityId.slice(0, 24) : 'grenade',
            ox: num(d.ox), oy: num(d.oy), oz: num(d.oz),
            vx: num(d.vx), vy: num(d.vy), vz: num(d.vz),
            fuse: num(d.fuse, 2.6)
        });
    });

    socket.on('utility_deploy', (d = {}) => {
        const p = players[socket.id];
        if (!p || !p.joined || !p.alive) return;
        socket.to(p.room).emit('player_utility_deploy', {
            id: p.id,
            utilityId: typeof d.utilityId === 'string' ? d.utilityId.slice(0, 24) : 'ammobox',
            x: num(d.x), y: num(d.y), z: num(d.z)
        });
    });

    socket.on('utility_rpg', (d = {}) => {
        const p = players[socket.id];
        if (!p || !p.joined || !p.alive) return;
        socket.to(p.room).emit('player_utility_rpg', {
            id: p.id,
            ox: num(d.ox), oy: num(d.oy), oz: num(d.oz),
            dx: num(d.dx), dy: num(d.dy), dz: num(d.dz, -1),
            speed: num(d.speed, 42.0)
        });
    });

    socket.on('hit', (d = {}) => {
        const attacker = players[socket.id];
        const victim = players[d.targetId];
        if (!attacker || !victim || !attacker.joined || !victim.joined) return;
        if (!attacker.alive || !victim.alive || attacker === victim || attacker.room !== victim.room) return;

        const amount = Math.max(0, Math.min(MAX_DAMAGE_PER_HIT, Math.round(num(d.damage))));
        if (amount <= 0) return;
        victim.health = Math.max(0, victim.health - amount);
        const weapon = typeof d.weapon === 'string' ? d.weapon.slice(0, 32) : 'GUN';

        io.to(victim.id).emit('damaged', {
            amount, health: victim.health, attackerId: attacker.id, attackerName: attacker.name, weapon, headshot: !!d.headshot
        });
        io.to(attacker.room).emit('player_health', { id: victim.id, health: victim.health });

        if (victim.health <= 0) {
            killPlayer(victim, attacker, { weapon, headshot: !!d.headshot, part: d.part, impulse: d.impulse });
        }
    });

    socket.on('self_damage', (d = {}) => {
        const p = players[socket.id];
        if (!p || !p.joined || !p.alive) return;
        const amount = Math.max(0, Math.min(MAX_DAMAGE_PER_HIT, Math.round(num(d.amount))));
        if (amount <= 0 && typeof d.health !== 'number') return;
        if (typeof d.health === 'number' && Number.isFinite(d.health)) {
            p.health = Math.max(0, Math.min(MAX_HEALTH, Math.round(d.health)));
        } else {
            p.health = Math.max(0, p.health - amount);
        }

        io.to(p.room).emit('player_health', { id: p.id, health: p.health });
        if (p.health <= 0) killPlayer(p, null, { weapon: 'HAZARD' });
    });

    socket.on('player_killed', (d = {}) => {
        const p = players[socket.id];
        if (!p || !p.joined) return;
        socket.to(p.room).emit('player_killed', d);
    });

    socket.on('disconnect', () => {
        roomManager.dequeuePlayer(socket.id);
        const p = players[socket.id];
        if (p) {
            console.log(`[NET] Player left: ${p.name} (${socket.id})`);
            const room = p.room;
            const wasJoined = p.joined;
            delete players[socket.id];
            if (wasJoined && room) {
                socket.to(room).emit('player_left', socket.id);
                heroicRoomManager.handleDisconnect(cleanRoom(room), socket.id);
                const pm = roomPostMatch.get(cleanRoom(room));
                if (pm) {
                    pm.playerVotes.delete(socket.id);
                    if (roomManager.getRoomPlayers(room, players).length === 0) {
                        clearRoomPostMatch(room);
                    } else {
                        const tally = tallyRoomPostMatchVotes(pm);
                        io.to(pm.room).emit('postmatch_vote_update', {
                            room: pm.room,
                            votes: tally.counts,
                            totalVotes: tally.totalVotes,
                            leadingIndex: tally.leadingIndex
                        });
                    }
                }
                roomManager.syncRoomPlayers(room, players);
                broadcastLobby(room);
                broadcastRooms();
            }
        }
    });
});

/* --- Static Frontend Serving (Single-port convenience & harness compatibility) --- */
app.use((req, res, next) => {
    if (req.path === '/favicon.ico') {
        return res.status(204).end();
    }
    if (req.path === '/' || req.path.endsWith('.html') || req.path.endsWith('.js') || req.path.endsWith('.css') || req.path.startsWith('/map_previews/')) {
        res.setHeader('Cache-Control', 'no-cache, must-revalidate');
        res.setHeader('Pragma', 'no-cache');
    } else if (req.path.endsWith('.glb') || req.path.endsWith('.gltf') || req.path.endsWith('.bin') ||
               req.path.endsWith('.mp3') || req.path.endsWith('.wav') || req.path.endsWith('.png') ||
               req.path.endsWith('.jpg') || req.path.endsWith('.jpeg')) {
        res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    }
    next();
});

app.use((req, res, next) => {
    if (req.path.endsWith('.glb')) {
        const directPath = path.join(FRONTEND_DIR, req.path);
        if (!fs.existsSync(directPath)) {
            const mapSubpath = path.join(FRONTEND_DIR, 'map', path.basename(req.path));
            if (fs.existsSync(mapSubpath)) {
                return res.sendFile(mapSubpath);
            }
        }
    }
    next();
});

if (fs.existsSync(FRONTEND_DIR)) {
    app.use(express.static(FRONTEND_DIR, { etag: true, lastModified: true, maxAge: '1d' }));
}

// Reverse proxy / Cloudflare Tunnel keepalive configuration (prevents net::ERR_CONNECTION_RESET)
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;

const DEFAULT_PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 8000;

function startServer(port) {
    server.removeAllListeners('error');
    server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
            const nextPort = (port === 8000) ? 3000 : (port + 1);
            console.warn(`[SERVER] Port ${port} is in use. Trying port ${nextPort}...`);
            startServer(nextPort);
        } else {
            console.error('[SERVER] Server error:', err);
        }
    });
    server.listen(port, () => {
        console.log(`=================================================`);
        console.log(` Tactical FPS Backend Server running at:`);
        console.log(` http://localhost:${port}/`);
        console.log(`=================================================`);
    });
}

if (require.main === module) {
    startServer(DEFAULT_PORT);
}

module.exports = { app, server, io, roomManager, startServer };
