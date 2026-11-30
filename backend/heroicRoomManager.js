/* ============================================================================
   HEROIC TOURNAMENT ROOM MANAGER (backend/heroicRoomManager.js)
   ----------------------------------------------------------------------------
   Server-authoritative 12-player 1v1 Roguelike Card Arena coordinator for
   multiplayer rooms (GDD v4.0 Section 3 & Section 7):
    - Authoritative Synced Tier Draft template & RNG seed per room
    - Soft-Swiss pairing & fair Bye rotation (hasReceivedBye)
    - Random weapon category per 1v1 pair & Weapon Lockout validation
    - Disconnect 20s forfeit + 2 consecutive AFK elimination rule
    - Spectator Environmental Event vote tallying
   ============================================================================ */
'use strict';

const WEAPON_CATEGORIES = ['AR_CARBINE', 'SMG', 'SNIPER_DMR', 'SHOTGUN', 'LMG', 'SIDEARM'];
const MINI_ARENA_IDS = ['tdm_v2', 'bathhouse', 'lowpoly_fps', 'concrete_yard'];
const ENV_EVENTS = ['fog', 'low_gravity', 'dusk', 'early_overtime', 'overcharge', 'high_stakes'];

const AI_NAMES = [
    'VORTEX', 'SPECTRE', 'KESTREL', 'WARDEN', 'CIPHER', 'SABLE',
    'TALON', 'APEX-7', 'DRIFT', 'ECHO-9', 'VECTOR', 'PHANTOM'
];

function getDraftTierTemplate(draftIndex) {
    if (draftIndex <= 0) return ['C', 'C', 'C'];
    if (draftIndex === 1) return ['C', 'C', 'R'];
    if (draftIndex === 2) return ['C', 'R', 'R'];
    if (draftIndex === 6 || draftIndex === 11 || (draftIndex > 11 && (draftIndex - 11) % 5 === 0)) {
        return ['H', 'H', 'H'];
    }
    if (draftIndex === 3 || draftIndex === 4 || draftIndex === 7 || draftIndex === 9) {
        return ['R', 'R', 'E'];
    }
    return ['R', 'E', 'E'];
}

class HeroicRoomManager {
    constructor(io) {
        this.io = io;
        this.matches = new Map(); // roomCode -> matchState
    }

    startMatch(roomCode, humanPlayers = [], opts = {}) {
        const competitors = [];
        humanPlayers.slice(0, 12).forEach((hp) => {
            competitors.push({
                id: hp.id,
                name: hp.name || 'OPERATIVE',
                isBot: false,
                lives: 5,
                maxLives: 5,
                alive: true,
                wins: 0,
                losses: 0,
                hasReceivedBye: false,
                recentOpponents: [],
                lockedWeaponKey: null,
                selectedWeapon: null,
                cards: [],
                rerolls: 1,
                lastLifeBonusUsed: false,
                pendingLastLifeBonus: false,
                afkStreak: 0,
                disconnectedAt: null
            });
        });

        let aiIdx = 0;
        while (competitors.length < 12) {
            competitors.push({
                id: `bot_${aiIdx + 1}`,
                name: AI_NAMES[aiIdx % AI_NAMES.length],
                isBot: true,
                lives: 5,
                maxLives: 5,
                alive: true,
                wins: 0,
                losses: 0,
                hasReceivedBye: false,
                recentOpponents: [],
                lockedWeaponKey: null,
                selectedWeapon: null,
                cards: [],
                rerolls: 1,
                lastLifeBonusUsed: false,
                pendingLastLifeBonus: false,
                afkStreak: 0,
                disconnectedAt: null
            });
            aiIdx += 1;
        }

        const match = {
            room: roomCode,
            round: 0,
            phase: 'DRAFT',
            draftIndex: 0,
            feverEnabled: Boolean(opts.feverEnabled),
            lastArenaId: null,
            activeArenaId: MINI_ARENA_IDS[0],
            lastByeId: null,
            byeCompetitorId: null,
            pairings: [],
            competitors,
            spectatorVotes: new Map(), // socketId -> eventId
            activeEnvEvent: null,
            startedAt: Date.now()
        };

        this.matches.set(roomCode, match);
        this.broadcastState(roomCode);
        return match;
    }

    getMatch(roomCode) {
        return this.matches.get(roomCode) || null;
    }

    endMatch(roomCode) {
        this.matches.delete(roomCode);
    }

    advanceRound(roomCode) {
        const m = this.matches.get(roomCode);
        if (!m) return null;

        const alive = m.competitors.filter((c) => c.alive);
        if (alive.length <= 1) {
            m.phase = 'GAME_OVER';
            this.broadcastState(roomCode);
            return m;
        }

        m.round += 1;
        m.draftIndex = m.round;
        // Tally spectator environmental event votes
        if (m.spectatorVotes.size > 0) {
            const counts = {};
            m.spectatorVotes.forEach((evId) => {
                if (ENV_EVENTS.includes(evId)) counts[evId] = (counts[evId] || 0) + 1;
            });
            const winner = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
            m.activeEnvEvent = winner ? winner[0] : null;
            m.spectatorVotes.clear();
        } else {
            m.activeEnvEvent = null;
        }

        // Pick non-repeating arena
        const arenaPool = MINI_ARENA_IDS.filter((id) => id !== m.lastArenaId);
        m.activeArenaId = arenaPool[Math.floor(Math.random() * arenaPool.length)];
        m.lastArenaId = m.activeArenaId;

        // Soft-Swiss pairing + fair Bye rotation
        let pool = alive.slice();
        let byeId = null;
        if (pool.length % 2 === 1 && pool.length > 1) {
            let eligible = pool.filter((c) => !c.hasReceivedBye);
            if (eligible.length === 0) {
                pool.forEach((c) => { c.hasReceivedBye = false; });
                eligible = pool.slice();
            }
            if (pool.length >= 3 && m.lastByeId) {
                const filtered = eligible.filter((c) => c.id !== m.lastByeId);
                if (filtered.length > 0) eligible = filtered;
            }
            const byeComp = eligible[Math.floor(Math.random() * eligible.length)];
            byeComp.hasReceivedBye = true;
            byeId = byeComp.id;
            m.lastByeId = byeId;
            pool = pool.filter((c) => c.id !== byeId);
        }

        pool.sort((a, b) => (b.lives - a.lives) || (Math.random() - 0.5));
        const allowRematch = alive.length <= 3;
        const used = new Set();
        const pairings = [];
        for (let i = 0; i < pool.length; i++) {
            const a = pool[i];
            if (used.has(a.id)) continue;
            let partner = null;
            for (let j = i + 1; j < pool.length; j++) {
                const b = pool[j];
                if (used.has(b.id)) continue;
                const recent = a.recentOpponents.includes(b.id) || b.recentOpponents.includes(a.id);
                if (!recent || allowRematch) { partner = b; break; }
            }
            if (!partner) {
                for (let j = i + 1; j < pool.length; j++) {
                    if (!used.has(pool[j].id)) { partner = pool[j]; break; }
                }
            }
            if (partner) {
                used.add(a.id);
                used.add(partner.id);
                a.recentOpponents = [partner.id, ...a.recentOpponents].slice(0, 2);
                partner.recentOpponents = [a.id, ...partner.recentOpponents].slice(0, 2);
                const cat = WEAPON_CATEGORIES[Math.floor(Math.random() * WEAPON_CATEGORIES.length)];
                pairings.push({ aId: a.id, bId: partner.id, categoryId: cat, winnerId: null });
            }
        }

        m.byeCompetitorId = byeId;
        m.pairings = pairings;
        m.phase = 'PREVIEW';
        this.broadcastState(roomCode);
        return m;
    }

    handleWeaponSelect(roomCode, socketId, weaponKey) {
        const m = this.matches.get(roomCode);
        if (!m) return { ok: false };
        const comp = m.competitors.find((c) => c.id === socketId);
        if (!comp) return { ok: false };
        if (comp.lockedWeaponKey && comp.lockedWeaponKey === weaponKey) {
            return { ok: false, error: 'Weapon is locked from previous round victory.' };
        }
        comp.selectedWeapon = weaponKey;
        this.broadcastState(roomCode);
        return { ok: true };
    }

    handleDraftPick(roomCode, socketId, cardId) {
        const m = this.matches.get(roomCode);
        if (!m) return { ok: false };
        const comp = m.competitors.find((c) => c.id === socketId);
        if (!comp || !cardId) return { ok: false };
        if (!comp.cards.includes(cardId)) comp.cards.push(cardId);
        this.broadcastState(roomCode);
        return { ok: true };
    }

    handleRoundResult(roomCode, winnerId, loserId) {
        const m = this.matches.get(roomCode);
        if (!m) return null;
        const lifeLoss = (m.feverEnabled && m.round >= 10) ? 2 : 1;
        const winner = m.competitors.find((c) => c.id === winnerId);
        const loser = m.competitors.find((c) => c.id === loserId);
        if (winner) {
            winner.wins += 1;
            winner.lockedWeaponKey = winner.selectedWeapon;
        }
        if (loser) {
            const prev = loser.lives;
            loser.losses += 1;
            loser.lockedWeaponKey = null;
            loser.lives = Math.max(0, loser.lives - lifeLoss);
            loser.rerolls = Math.min(3, loser.rerolls + 1);
            if (loser.lives === 1 && prev > 1 && !loser.lastLifeBonusUsed) {
                loser.lastLifeBonusUsed = true;
                loser.pendingLastLifeBonus = true;
            }
            if (loser.lives <= 0) loser.alive = false;
        }
        this.broadcastState(roomCode);
        return m;
    }

    handleSpectatorVote(roomCode, socketId, eventId) {
        const m = this.matches.get(roomCode);
        if (!m || !ENV_EVENTS.includes(eventId)) return false;
        m.spectatorVotes.set(socketId, eventId);
        this.broadcastState(roomCode);
        return true;
    }

    handleDisconnect(roomCode, socketId) {
        const m = this.matches.get(roomCode);
        if (!m) return;
        const comp = m.competitors.find((c) => c.id === socketId);
        if (!comp || !comp.alive) return;
        comp.disconnectedAt = Date.now();
        // GDD Section 3: >20s disconnect forfeits current round & loses 1 life; 2 AFK rounds eliminates
        setTimeout(() => {
            const live = this.matches.get(roomCode);
            if (!live) return;
            const c = live.competitors.find((x) => x.id === socketId);
            if (!c || !c.disconnectedAt || !c.alive) return;
            c.afkStreak += 1;
            c.lives = Math.max(0, c.lives - 1);
            if (c.lives <= 0 || c.afkStreak >= 2) {
                c.lives = 0;
                c.alive = false;
            }
            this.broadcastState(roomCode);
        }, 20000);
    }

    handleReconnect(roomCode, socketId) {
        const m = this.matches.get(roomCode);
        if (!m) return { ok: false, error: 'Match not found.' };
        const comp = m.competitors.find((c) => c.id === socketId);
        if (!comp) return { ok: false, error: 'Competitor not in match.' };
        comp.disconnectedAt = null;
        this.broadcastState(roomCode);
        return { ok: true, state: this.getSnapshot(roomCode) };
    }

    getSnapshot(roomCode) {
        const m = this.matches.get(roomCode);
        if (!m) return null;
        return {
            room: m.room,
            round: m.round,
            phase: m.phase,
            draftIndex: m.draftIndex,
            draftTemplate: getDraftTierTemplate(m.draftIndex),
            feverEnabled: m.feverEnabled,
            activeArenaId: m.activeArenaId,
            activeEnvEvent: m.activeEnvEvent,
            byeCompetitorId: m.byeCompetitorId,
            pairings: m.pairings,
            competitors: m.competitors.map((c) => ({
                id: c.id,
                name: c.name,
                isBot: c.isBot,
                lives: c.lives,
                maxLives: c.maxLives,
                alive: c.alive,
                wins: c.wins,
                losses: c.losses,
                lockedWeaponKey: c.lockedWeaponKey,
                selectedWeapon: c.selectedWeapon,
                cards: c.cards
            }))
        };
    }

    broadcastState(roomCode) {
        const snap = this.getSnapshot(roomCode);
        if (!snap || !this.io) return;
        this.io.to(roomCode).emit('heroic_state', snap);
    }
}

module.exports = { HeroicRoomManager, getDraftTierTemplate };
