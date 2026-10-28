const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

// Serve static project files
app.use(express.static(path.join(__dirname)));

/* ============================================================================
   MULTIPLAYER SERVER (Signalling for WebRTC P2P + Transparent Fallback Relay)
   - Serves as the signalling broker (room management & WebRTC SDP/ICE exchange).
   - Provides transparent fallback relaying for clients without WebRTC connectivity.
   ============================================================================ */
const MAX_HEALTH = 100;
const MAX_DAMAGE_PER_HIT = 300;
const players = {};

const num = (v, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const cleanName = (n) => String(n || '').replace(/[^\w\- ]/g, '').trim().slice(0, 16).toUpperCase();
const cleanRoom = (r) => String(r || '').replace(/[^\w\-]/g, '').trim().slice(0, 24).toUpperCase() || 'DEFAULT';

function publicState(p) {
    return {
        id: p.id, name: p.name, room: p.room, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch,
        weapon: p.weapon, stance: p.stance, health: p.health, alive: p.alive,
        kills: p.kills, deaths: p.deaths, score: p.score
    };
}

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
        .filter(p => p.joined && p.room === room)
        .map(p => ({ id: p.id, kills: p.kills, deaths: p.deaths, score: p.score }));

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
        id: socket.id, name: 'PLAYER', room: 'DEFAULT', joined: false,
        x: 0, y: 0, z: 0, yaw: 0, pitch: 0, weapon: 'm4a1', stance: 'STAND',
        health: MAX_HEALTH, alive: false, kills: 0, deaths: 0, score: 0
    };

    socket.on('join', (data = {}) => {
        const p = players[socket.id];
        if (!p || p.joined) return;
        p.joined = true;
        p.name = cleanName(data.name) || ('PLAYER-' + socket.id.slice(0, 4).toUpperCase());
        p.room = cleanRoom(data.room);

        socket.join(p.room);

        const othersInRoom = Object.values(players)
            .filter(o => o.joined && o.id !== socket.id && o.room === p.room)
            .map(publicState);

        socket.emit('welcome', { id: socket.id, name: p.name, room: p.room, players: othersInRoom });
        socket.to(p.room).emit('player_joined', publicState(p));
        console.log(`[MP] ${p.name} joined room [${p.room}] (${othersInRoom.length + 1} players in room)`);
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
        if (amount <= 0) return;
        p.health = Math.max(0, p.health - amount);

        socket.emit('damaged', { amount, health: p.health, attackerId: null, attackerName: 'ENV', weapon: 'HAZARD', headshot: false });
        io.to(p.room).emit('player_health', { id: p.id, health: p.health });
        if (p.health <= 0) killPlayer(p, null, { weapon: 'HAZARD' });
    });

    socket.on('player_killed', (d = {}) => {
        const p = players[socket.id];
        if (!p || !p.joined) return;
        socket.to(p.room).emit('player_killed', d);
    });

    socket.on('disconnect', () => {
        const p = players[socket.id];
        if (p) {
            console.log(`[NET] Player left: ${p.name} (${socket.id})`);
            socket.to(p.room).emit('player_left', socket.id);
            delete players[socket.id];
        }
    });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
    console.log(`Server is running at http://localhost:${PORT}`);
});
