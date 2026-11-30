/* ============================================================================
   BR BOTS — 19 visible AI opponents for the PUBG-style Battle Royale mode.
   They parachute out of the plane, loot, rotate with the blue zone, fight the
   player AND each other, react to being shot and die permanently.

   Public API (see scratch/br/CONTRACT.md §BRBots):
     BRBots.init(br)
     BRBots.onMatchStart(br)
     BRBots.onMatchEnd(br)
     BRBots.update(br, dt)                 // called by core, once per frame
     BRBots.updateBot(br, bot, dt, playerPos) // host-loop hook (de-duped)
     BRBots.onBotDamaged(br, bot, amount, isHeadshot, hitPoint, partName, killLabel)
     BRBots.applyZoneDamage(br, dt)
     BRBots.getAliveCount(br) / getBots(br) / enemyName(bot)
     BRBots.testKillAll(br) / testKill(br, index)   // QA helpers (normal damage path)

   Owned by the bot-ai teammate. Do not edit other game files from here.
   Loaded after brData.js/brLoot.js, before battleRoyale.js.
   ============================================================================ */
(function () {
    'use strict';

    const THREE = window.THREE;
    const D = window.BRData || {};

    if (!THREE) {
        window.BRBots = { version: '0.0.0-no-three', init() {}, onMatchStart() {}, onMatchEnd() {}, update() {}, updateBot() {}, onBotDamaged() { return false; }, getAliveCount() { return 0; }, getBots() { return []; }, enemyName(b) { return (b && b.name) || 'HOSTILE'; } };
        return;
    }

    /* ------------------------------------------------------------------ */
    /* Static tuning (read from BRData, with defensive fallbacks)          */
    /* ------------------------------------------------------------------ */
    const BOT_DROP = D.BOT_DROP || {
        jumpWindowStart: 1.5, jumpWindowEnd: 14.0, planeAltitude: 222,
        freefallSpeed: 26, chuteAltitude: 85, chuteSpeed: 8, chuteSteerSpeed: 9,
        lootTimeMin: 8, lootTimeMax: 26
    };
    const COMBAT = D.BOT_COMBAT || {
        detectionRange: 48, engageRangeMin: 4, engageRangeMax: 40, fovDegrees: 150,
        reactionMin: 0.45, reactionMax: 1.15, burstMin: 3, burstMax: 7,
        burstIntervalMin: 0.11, burstIntervalMax: 0.16, reloadTime: 2.4,
        accuracyNear: 0.62, accuracyMid: 0.42, accuracyFar: 0.24, headshotChance: 0.10,
        damageAr: 17, damageSmg: 13, damageSniper: 55, damageShotgun: 34, damagePistol: 12,
        moveSpeed: 4.4, sprintSpeed: 6.4, aimSpeed: 3.2, losRange: 50
    };
    const BOT_NAMES = (D.BOT_NAMES && D.BOT_NAMES.length) ? D.BOT_NAMES : [
        'VIPER-07', 'KAIJU-02', 'NOMAD-11', 'RAVEN-04', 'STRIKER-09', 'WRAITH-03',
        'TITAN-05', 'CINDER-12', 'PHANTOM-08', 'HUNTER-06', 'SABER-10', 'BLAZE-15',
        'NIGHTHAWK-14', 'RONIN-17', 'VALKYRIE-18', 'STORM-13', 'COBRA-16', 'REAPER-01', 'FALCON-19'
    ];
    const BOT_LOADOUTS = D.BOT_LOADOUTS || {
        weapons: [{ key: 'g17', weight: 20 }, { key: 'mp5', weight: 16 }, { key: 'm4a1', weight: 14 }, { key: 'akm', weight: 12 }],
        armor: [{ item: 'vest_lv1', weight: 24 }, { item: 'vest_lv2', weight: 12 }, { item: 'helmet_lv1', weight: 22 }, { item: 'helmet_lv2', weight: 10 }]
    };

    const PLAYER_NAME = 'PHANTOM-1';
    const ZONE_KILLER = 'BLUE ZONE';
    const CULL_HP_BAR_DIST_SQ = 30 * 30;   // hp bars only for recently damaged bots this close
    const CLEANUP_DELAY_MS = 6000;
    const LOD_FAR_DIST_SQ = 120 * 120;     // >120m from player: cheap 2Hz AI, no combat/LOS/wall rays
    const MAX_DROP_REACH = 175;            // horizontal distance a bot can cover while descending

    /* ------------------------------------------------------------------ */
    /* Small helpers                                                      */
    /* ------------------------------------------------------------------ */
    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
    function randRange(a, b) { return a + Math.random() * (b - a); }
    function randInt(a, b) { return Math.floor(a + Math.random() * (b - a + 1)); }
    function lerpAngle(a, b, t) {
        let d = ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
        return a + d * t;
    }
    function angleDelta(a, b) {
        return ((b - a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
    }
    function dist2D(ax, az, bx, bz) { return Math.hypot(ax - bx, az - bz); }
    function isNum(v) { return typeof v === 'number' && isFinite(v); }
    function posOf(ref) {
        if (!ref) return null;
        if (ref.pos && isNum(ref.pos.x)) return ref.pos;
        if (ref.position && isNum(ref.position.x)) return ref.position;
        if (ref.mesh && ref.mesh.position && isNum(ref.mesh.position.x)) return ref.mesh.position;
        return null;
    }

    function weaponData(key) {
        const table = window.WEAPONS || null;
        return (table && table[key]) || null;
    }
    function isWeaponKey(key) { return !!(key && weaponData(key)); }

    function weaponCategory(key) {
        if (!key) return 'ar';
        if (key === 'AWP' || key === 'barrett' || key === 'svd' || key === 'vss' || key === 'mosin' || key === 'lynx' || key === 'mk14' || key === 'm200' || key === 'trg42' || key === 'dsr1' || key === 'm14' || key === 'sl8') return 'sniper';
        if (key === 'benellim4' || key === 'spas12' || key === 'toz34' || key === 'aa12') return 'shotgun';
        if (key === 'mp5' || key === 'mp5k' || key === 'mp5sd' || key === 'l34a1' || key === 'p90' || key === 'uzi' || key === 'ump45' || key === 'thompson' || key === 'skorpion' || key === 'tec9' || key === 'vector') return 'smg';
        if (key === 'g17' || key === 'm9' || key === 'm1911' || key === 'fiveseven' || key === 'deagle' || key === 'revolver') return 'pistol';
        return 'ar';
    }
    function weaponTier(key) {
        if (!key) return 0;
        const cat = weaponCategory(key);
        if (cat === 'pistol') return key === 'deagle' ? 2 : 1;
        if (cat === 'shotgun') return key === 'aa12' ? 3 : 2;
        if (cat === 'smg') return (key === 'p90' || key === 'vector') ? 3 : 2;
        if (cat === 'sniper') return (key === 'AWP' || key === 'barrett' || key === 'lynx' || key === 'm200' || key === 'mk14') ? 4 : 3;
        if (key === 'm249' || key === 'pkm' || key === 'm60' || key === 'aug' || key === 'groza1') return 4;
        return 3;
    }

    function pickWeighted(table) {
        if (!table || !table.length) return null;
        if (typeof D.weightedPick === 'function') return D.weightedPick(table);
        let total = 0;
        for (let i = 0; i < table.length; i++) total += table[i].weight || 1;
        let x = Math.random() * total;
        for (let i = 0; i < table.length; i++) { x -= table[i].weight || 1; if (x <= 0) return table[i]; }
        return table[table.length - 1];
    }

    /* ------------------------------------------------------------------ */
    /* Shared low-poly assets (created once, meshes per bot are cheap)    */
    /* ------------------------------------------------------------------ */
    const GUN_GEO = {
        body: new THREE.BoxGeometry(0.09, 0.12, 0.60),
        barrel: new THREE.BoxGeometry(0.045, 0.045, 0.40),
        grip: new THREE.BoxGeometry(0.06, 0.18, 0.09),
        mag: new THREE.BoxGeometry(0.055, 0.20, 0.08),
        stock: new THREE.BoxGeometry(0.07, 0.10, 0.24)
    };
    const GUN_MAT = {
        metal: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.5, metalness: 0.6 }),
        dark: new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.75, metalness: 0.25 })
    };
    const CHUTE_GEO = {
        canopy: new THREE.ConeGeometry(1.05, 0.44, 8, 1, true),
        lines: null
    };
    const CHUTE_MAT = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.9, metalness: 0.0, side: THREE.DoubleSide });
    (function buildChuteLineGeometry() {
        const rim = [];
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            rim.push([Math.cos(a) * 1.0, 2.55, Math.sin(a) * 1.0]);
        }
        const verts = [];
        for (let i = 0; i < rim.length; i++) {
            verts.push(0.15, 1.42, 0.10, rim[i][0], rim[i][1], rim[i][2]);
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
        CHUTE_GEO.lines = g;
    })();

    /* ------------------------------------------------------------------ */
    /* Module state                                                       */
    /* ------------------------------------------------------------------ */
    const ST = {
        br: null,
        inited: false,
        bots: [],            // live list (also br.bots.list)
        tdmBots: [],
        frame: 0,
        simTime: 0,           // accumulated simulated seconds (diagnostics only)
        matchStartMs: 0,
        alive: 0,
        zoneDt: 0,
        farDuelDt: 0,
        clusters: null,
        planeInfo: null,
        lastSoundAt: 0,
        driverActive: false,
        driverRAF: 0,
        lastUpdateAt: 0,
        externalUpdateAt: 0,
        driverStepAt: 0,
        // Per-frame caches (rebuilt when frameStamp !== frame) — avoids
        // re-allocating zone/bounds objects for every bot every frame.
        frameStamp: -1,
        frameZone: null,
        frameBounds: null,
        framePlayer: null,
        frameCamPos: null,
        // Render / audio budgets
        tracerResetAt: 0,
        tracerCount: 0,
        perf: { frames: 0, aiTicks: 0, losRays: 0, wallRays: 0, shots: 0, tracerSkips: 0, avgMs: 0, maxMs: 0, lastMs: 0 },
        stats: { killsByPlayer: 0, killsByBots: 0, killsByZone: 0 }
    };

    /* Shared scratch (single-threaded; never used re-entrantly across calls
       that can call back into this module synchronously). */
    const _wallRay = new THREE.Raycaster();
    _wallRay.firstHitOnly = true;
    const _wallOrigin = new THREE.Vector3();
    const _wallDir = new THREE.Vector3();
    const _sv1 = new THREE.Vector3();
    const _sv2 = new THREE.Vector3();
    const _sv3 = new THREE.Vector3();
    const _planeTmp = new THREE.Vector3();
    const _acqEye = new THREE.Vector3();
    const _acqPos = new THREE.Vector3();
    const _acqBest = new THREE.Vector3();
    const _soundDir = new THREE.Vector3();

    /* ------------------------------------------------------------------ */
    /* BRBots singleton                                                   */
    /* ------------------------------------------------------------------ */
    const BRBots = {
        version: '1.0.0',

        /* -------------------------------------------------------------- */
        /* Lifecycle                                                      */
        /* -------------------------------------------------------------- */
        init(br) {
            if (br) ST.br = br;
            if (ST.inited) return;
            ST.inited = true;
            try {
                if (br && typeof br.registerModule === 'function') br.registerModule('bots', BRBots);
            } catch (e) { /* non-fatal */ }
        },

        onMatchStart(br) {
            if (br) ST.br = br;
            br = br || ST.br;
            const BotClass = (window.BRBridge && window.BRBridge.BotClass) || null;
            if (!BotClass) {
                console.warn('[BRBots] BRBridge.BotClass missing — BR bots disabled this match');
                return;
            }
            this._destroyAllBots(br);
            this._hideTdmBots();

            ST.frame = 0;
            ST.simTime = 0;
            ST.zoneDt = 0;
            ST.lastSoundAt = 0;
            ST.stats = { killsByPlayer: 0, killsByBots: 0, killsByZone: 0 };
            ST.perf = { frames: 0, aiTicks: 0, losRays: 0, wallRays: 0, shots: 0, tracerSkips: 0, avgMs: 0, maxMs: 0, lastMs: 0 };
            ST.frameStamp = -1;
            ST.bots = [];
            ST.matchStartMs = performance.now();
            ST.lastUpdateAt = ST.matchStartMs;

            const totalPlayers = (br && isNum(br.totalPlayers) && br.totalPlayers > 1) ? br.totalPlayers : 20;
            const humanCount = 1 + (window.MP && window.MP.active && window.MP.remotes ? window.MP.remotes.size : 0);
            const count = Math.max(0, totalPlayers - humanCount);

            if (br) {
                br.bots = br.bots || {};
                br.bots.list = ST.bots;
            }

            // Landing clusters / jump times are computed on the first frame after
            // the core has initialised the zone + plane for THIS match (they are
            // stale at onMatchStart time because startMatch() runs the zone/plane
            // setup after the modules).
            ST.clusters = null;
            ST.planeInfo = null;
            const baseMs = this._jumpBaseMs(br);
            const winStart = isNum(BOT_DROP.jumpWindowStart) ? BOT_DROP.jumpWindowStart : 1.5;
            const winEnd = isNum(BOT_DROP.jumpWindowEnd) ? BOT_DROP.jumpWindowEnd : 14;
            const gameBots = (window.BRBridge && window.BRBridge.bots) || null;
            const scene = this._scene();

            for (let i = 0; i < count; i++) {
                const name = BOT_NAMES[i % BOT_NAMES.length];
                const staging = new THREE.Vector3(0, -60, 0);
                const bot = new BotClass(name, staging);
                bot.brMode = true;
                bot.updateDisabled = false;
                bot.state = 'PATROL';
                bot.mesh.visible = false;
                if (typeof bot.setWeaponVisible === 'function') bot.setWeaponVisible(false);
                if (bot.hpGroup) bot.hpGroup.visible = false;

                const bd = {
                    index: i,
                    state: 'WAIT',              // WAIT|FREEFALL|CHUTE|LOOT|PATROL|HUNT|DEAD
                    dead: false,
                    cleaned: false,
                    health: 100,
                    maxHealth: 100,
                    vest: null,
                    helmet: null,
                    backpackLevel: 0,
                    weapon: null,
                    hasGun: false,
                    magSize: 0,
                    ammoLoaded: 0,
                    ammoReserve: 0,
                    ammoItemId: null,
                    soundProfile: 'mp5',
                    reloadTimer: 0,
                    fireCd: 0,
                    burstRemaining: 0,
                    burstPause: 0,
                    reactionTimer: 0,
                    aimYaw: Math.random() * Math.PI * 2,
                    yaw: 0,
                    jumpAtMs: 0,      // legacy/debug only
                    jumpAtSec: 0,     // seconds of simulated match time until this bot jumps
                    jumpStaggerSec: 0,
                    landCluster: null,
                    jumpedAt: 0,
                    landedAt: 0,
                    landing: new THREE.Vector3(),
                    groundY: 0,
                    altitude: 0,
                    chuteAt: isNum(BOT_DROP.chuteAltitude) ? BOT_DROP.chuteAltitude : 85,
                    chuteMesh: null,
                    gunMesh: null,
                    aiTimer: Math.random() * 0.1,
                    aiJitter: Math.random() * 0.02,
                    aiAccum: 0,
                    meds: [],
                    healTimer: 0,
                    checkedAirdrops: {},
                    losTimer: Math.random() * 0.2,
                    losClear: false,
                    lastSeenAt: -9999,
                    targetRef: null,
                    targetType: null,
                    targetPos: new THREE.Vector3(),
                    inCombat: false,
                    strafeDir: Math.random() < 0.5 ? -1 : 1,
                    strafeTimer: randRange(0.4, 1.1),
                    alertTimer: 0,
                    lastDamageTime: -9999,
                    lastAttacker: null,
                    investigate: new THREE.Vector3(),
                    investigateTimer: 0,
                    lootTimer: 0,
                    lootDuration: 0,
                    lootDone: false,
                    lootTarget: null,
                    lootSearchTimer: 0,
                    lootPickups: 0,
                    waypoint: new THREE.Vector3(),
                    hasWaypoint: false,
                    waypointTimer: 0,
                    moveGoal: null,
                    detour: new THREE.Vector3(),
                    avoidGoal: new THREE.Vector3(),
                    sprint: false,
                    zoneTarget: null,
                    stuckTimer: 0,
                    avoidCooldown: 0,
                    deathAt: 0,
                    cleanupAt: 0,
                    killedBy: null,
                    weaponUsed: null,
                    _incoming: null,
                    _lastStepFrame: -1,
                    _v1: new THREE.Vector3(),
                    _v2: new THREE.Vector3(),
                    _v3: new THREE.Vector3()
                };
                bot.brData = bd;

                // Staggered jump window; the exact time is refined on the first
                // frame once the live plane + zone are known (see _ensureClusters).
                const t00 = count > 1 ? (i / (count - 1)) : 0.5;
                const staggerSec = clamp(winStart + t00 * (winEnd - winStart) + randRange(-0.4, 0.4), winStart, winEnd);
                bd.jumpStaggerSec = staggerSec;
                bd.jumpAtSec = staggerSec;
                bd.jumpAtMs = baseMs + staggerSec * 1000;

                ST.bots.push(bot);
                // Needed so the player's hitscan / melee / explosives can hit BR bots.
                if (gameBots && gameBots.indexOf(bot) === -1) gameBots.push(bot);
                if (scene && bot.mesh.parent !== scene) scene.add(bot.mesh);
            }

            ST.alive = count;
            this._syncAlive(br);
            this._startDriver();
        },

        onMatchEnd(br) {
            br = br || ST.br;
            this._destroyAllBots(br);
            this._restoreTdmBots();
            if (br) {
                br.bots = br.bots || {};
                br.bots.list = ST.bots;
                br.bots.alive = 0;
            }
            ST.alive = 0;
        },

        /* -------------------------------------------------------------- */
        /* Per-frame driver (core calls this once per frame)              */
        /* -------------------------------------------------------------- */
        update(br, dt) {
            // Remember that an external driver is active so the fallback RAF
            // watchdog (used by standalone tests) stays out of the way.
            ST.externalUpdateAt = performance.now();
            ST.driverStepAt = ST.externalUpdateAt;
            this._updateInternal(br, dt);
        },

        _updateInternal(br, dt) {
            br = br || ST.br;
            if (br) ST.br = br;
            const t0 = performance.now();
            ST.lastUpdateAt = t0;
            if (!ST.bots.length) return;
            if (!isNum(dt)) dt = 1 / 60;
            dt = clamp(dt, 0, 0.1);
            ST.frame++;
            ST.simTime += dt;

            const camera = this._camera();
            const camPos = (camera && camera.position) ? camera.position : null;
            const playerPos = this._getPlayerPos(br);
            // One zone/bounds fetch per frame, shared by every bot.
            ST.frameStamp = ST.frame;
            ST.frameZone = this._getZone(br);
            ST.frameBounds = this._getMapBounds(br);
            ST.framePlayer = playerPos;
            ST.frameCamPos = camPos;
            const matchActive = !br || br.active !== false;
            // Deferred until the core has initialised this match's zone + plane.
            if (matchActive && !ST.clusters) this._ensureClusters(br);

            for (let i = 0; i < ST.bots.length; i++) {
                const bot = ST.bots[i];
                const bd = bot.brData;
                if (!bd) continue;
                if (bd.dead) {
                    if (!bd.cleaned) this._stepRagdoll(bot, dt);
                    this._maybeCleanupDead(bot);
                    continue;
                }
                if (!matchActive) continue;
                this._stepBot(br, bot, dt, playerPos, camPos);
                bd._lastStepFrame = ST.frame;
            }

            if (matchActive && br) {
                if (!(br.bots && br.bots.zoneDamageByCore)) {
                    ST.zoneDt += dt;
                    if (ST.zoneDt >= 0.25) {
                        this.applyZoneDamage(br, ST.zoneDt);
                        ST.zoneDt = 0;
                    }
                }
                ST.farDuelDt += dt;
                if (ST.farDuelDt >= 2.0) {
                    ST.farDuelDt = 0;
                    this._stepFarDuels(br);
                }
            }

            const perf = ST.perf;
            const ms = performance.now() - t0;
            perf.frames++;
            perf.lastMs = ms;
            perf.avgMs = perf.avgMs * 0.95 + ms * 0.05;
            if (ms > perf.maxMs) perf.maxMs = ms;
        },

        /* Raycast-free ~0.5 Hz offscreen duels between distant landed bots so alive count evolves naturally. */
        _stepFarDuels(br) {
            if (!ST.bots || ST.bots.length < 2) return;
            for (let i = 0; i < ST.bots.length; i++) {
                const a = ST.bots[i];
                const ad = a && a.brData;
                if (!ad || ad.dead || !ad.lodFar || !ad.hasGun || ad.inCombat) continue;
                if (ad.state === 'WAIT' || ad.state === 'FREEFALL' || ad.state === 'CHUTE') continue;
                for (let j = i + 1; j < ST.bots.length; j++) {
                    const b = ST.bots[j];
                    const bd = b && b.brData;
                    if (!bd || bd.dead || !bd.lodFar || !bd.hasGun || bd.inCombat) continue;
                    if (bd.state === 'WAIT' || bd.state === 'FREEFALL' || bd.state === 'CHUTE') continue;
                    const dx = a.mesh.position.x - b.mesh.position.x;
                    const dz = a.mesh.position.z - b.mesh.position.z;
                    if (dx * dx + dz * dz > 3600) continue; // within 60m
                    if (Math.random() > 0.22) break;
                    const scoreA = weaponTier(ad.weapon) * 14 + (ad.vest ? ad.vest.level * 12 : 0) + (a.health || 50) * 0.5 + Math.random() * 25;
                    const scoreB = weaponTier(bd.weapon) * 14 + (bd.vest ? bd.vest.level * 12 : 0) + (b.health || 50) * 0.5 + Math.random() * 25;
                    const winner = scoreA >= scoreB ? a : b;
                    const loser = scoreA >= scoreB ? b : a;
                    const wd = winner.brData;
                    const dmg = Math.max(18, Math.round(randRange(22, 48)));
                    loser.health = Math.max(0, (loser.health || 100) - dmg);
                    if (loser.brData) loser.brData.health = loser.health;
                    if (loser.health <= 0) {
                        winner.kills = (winner.kills || 0) + 1;
                        this._killBot(br, loser, {
                            kind: 'bot',
                            killerName: winner.name,
                            weapon: wd.weapon || 'AR',
                            isHeadshot: Math.random() < 0.18
                        });
                    }
                    break;
                }
            }
        },

        /* Host-loop hook. De-duped against update() with a frame stamp so a
           bot is never stepped twice in the same rendered frame. */
        updateBot(br, bot, dt, playerPos) {
            br = br || ST.br;
            if (br) ST.br = br;
            if (!bot || !bot.brData || bot.brData.dead) return;
            const bd = bot.brData;
            if (bd._lastStepFrame === ST.frame) return;   // already stepped by update()
            if (!isNum(dt)) dt = 1 / 60;
            dt = clamp(dt, 0, 0.1);
            if (ST.frameStamp !== ST.frame) {
                // No update() this frame: rebuild the shared per-frame caches.
                ST.frameStamp = ST.frame;
                ST.frameZone = this._getZone(br);
                ST.frameBounds = this._getMapBounds(br);
                ST.framePlayer = playerPos || this._getPlayerPos(br);
                ST.frameCamPos = (this._camera() || {}).position || null;
            }
            this._stepBot(br, bot, dt, ST.framePlayer, ST.frameCamPos);
            bd._lastStepFrame = ST.frame;
        },

        /* -------------------------------------------------------------- */
        /* Damage / death                                                 */
        /* -------------------------------------------------------------- */
        onBotDamaged(br, bot, amount, isHeadshot, hitPoint, partName, killLabel) {
            br = br || ST.br;
            const bd = bot && bot.brData;
            if (!bd || bd.dead) return true;
            amount = Math.max(0, Number(amount) || 0);
            if (amount <= 0) return true;
            const now = performance.now();

            // Resolve attacker: bot-vs-bot and zone hits set a synchronous marker
            // right before takeDamage(); anything else is the player.
            let incoming = bd._incoming;
            bd._incoming = null;
            if (incoming && (now - (incoming.at || 0)) > 500) incoming = null;
            let kind = 'player';
            let killerName = PLAYER_NAME;
            let weaponLabel = killLabel || this._playerWeaponLabel();
            if (incoming) {
                if (incoming.type === 'bot') { kind = 'bot'; killerName = incoming.killerName || 'HOSTILE'; weaponLabel = incoming.weapon || 'AR'; }
                else if (incoming.type === 'zone') { kind = 'zone'; killerName = ZONE_KILLER; weaponLabel = 'ZONE'; }
                else if (incoming.type === 'player') { kind = 'player'; killerName = PLAYER_NAME; weaponLabel = incoming.weapon || weaponLabel; }
            }

            // Armor model (helmets protect the head, vests protect the body).
            let dmg = amount;
            if (isHeadshot) {
                if (bd.helmet) {
                    dmg = Math.max(1, Math.round(dmg * (1 - (bd.helmet.reduction || 0))));
                    bd.helmet.hp = Math.max(0, bd.helmet.hp - amount * 0.7);
                    if (bd.helmet.hp <= 0) bd.helmet = null;
                }
            } else if (bd.vest) {
                dmg = Math.max(1, Math.round(dmg * (1 - (bd.vest.reduction || 0))));
                bd.vest.hp = Math.max(0, bd.vest.hp - amount * 0.5);
                if (bd.vest.hp <= 0) bd.vest = null;
            }

            bd.health = Math.max(0, bd.health - dmg);
            bd.lastDamageTime = now;
            bd.lastAttacker = { kind, name: killerName, weapon: weaponLabel, at: now };

            // React: turn toward the shooter, investigate, halve reaction delay.
            if (kind !== 'zone') {
                bd.alertTimer = 6;
                bd.reactionTimer = Math.max(0, (bd.reactionTimer || 0) * 0.5);
                bd.strafeDir = Math.random() < 0.5 ? -1 : 1;
                bd.strafeTimer = randRange(0.3, 0.7);
                if (kind === 'bot' && incoming && incoming.pos) {
                    bd.investigate.copy(incoming.pos);
                    bd.investigateTimer = 4.5;
                } else if (kind === 'player') {
                    const pp = this._getPlayerPos(br);
                    if (pp) { bd.investigate.copy(pp); bd.investigateTimer = 3.5; }
                }
                if (bd.state === 'LOOT' || bd.state === 'PATROL') {
                    if (bd.hasGun) bd.state = 'HUNT';
                }
            }

            this._updateHpBar(bot, now, (this._camera() || {}).position || null);

            // Player feedback: hitmarker + damage number + sounds, only for player damage.
            if (kind === 'player') {
                try { if (br && typeof br.trackPlayerDamage === 'function') br.trackPlayerDamage(dmg); } catch (e) { }
                try {
                    if (typeof window.showHitmarker === 'function') window.showHitmarker(!!isHeadshot, bd.health <= 0);
                } catch (e) { }
                try {
                    if (hitPoint && typeof window.showDamagePopup === 'function') window.showDamagePopup(Math.round(dmg), hitPoint, !!isHeadshot);
                } catch (e) { }
                try {
                    if (isHeadshot && typeof window.playHeadshotSound === 'function') window.playHeadshotSound();
                    else if (typeof window.playHitmarkerSound === 'function') window.playHitmarkerSound();
                } catch (e) { }
            }

            if (bd.health <= 0) {
                this._killBot(br, bot, {
                    killerName, weapon: weaponLabel, isHeadshot: !!isHeadshot, hitPoint,
                    partName: partName || 'torso', kind
                });
            }
            return true;
        },

        /* Blue-zone damage (core may also do this; opt out with
           br.bots.zoneDamageByCore = true). Armor is ignored. */
        applyZoneDamage(br, dt) {
            br = br || ST.br;
            if (!br || !isNum(dt) || dt <= 0) return;
            const zone = (ST.frameStamp === ST.frame && ST.frameZone) ? ST.frameZone : this._getZone(br);
            if (!zone || !zone.center || !isNum(zone.radius)) return;
            const dps = isNum(zone.dps) ? zone.dps : 1;
            const cx = zone.center.x, cz = zone.center.y;
            const now = performance.now();
            for (let i = 0; i < ST.bots.length; i++) {
                const bot = ST.bots[i];
                const bd = bot.brData;
                if (!bd || bd.dead) continue;
                if (bd.state === 'WAIT' || bd.state === 'FREEFALL' || bd.state === 'CHUTE') continue;
                const p = bot.mesh.position;
                if (dist2D(p.x, p.z, cx, cz) <= zone.radius) continue;
                const dmg = dps * dt;
                bd.health = Math.max(0, bd.health - dmg);
                bd.lastDamageTime = now;
                bd.lastAttacker = { kind: 'zone', name: ZONE_KILLER, weapon: 'ZONE', at: now };
                this._updateHpBar(bot, now, (this._camera() || {}).position || null);
                if (bd.health <= 0) {
                    this._killBot(br, bot, { killerName: ZONE_KILLER, weapon: 'ZONE', isHeadshot: false, kind: 'zone' });
                }
            }
        },

        /* QA helpers — kill through the normal damage path so attribution,
           ragdolls, crates and victory checks all run for real. */
        testKill(br, index) {
            br = br || ST.br;
            const list = this.getBots(br);
            const start = Number(index) || 0;
            // If the requested slot is already dead (e.g. QA loops killBot(0)),
            // fall through to the next living bot so the helper stays useful.
            let bot = null;
            for (let k = 0; k < list.length; k++) {
                const cand = list[(start + k) % list.length];
                if (cand && cand.brData && !cand.brData.dead) { bot = cand; break; }
            }
            if (!bot) return false;
            const point = bot.mesh ? bot.mesh.position.clone() : null;
            try {
                bot.takeDamage(9999, false, point, 'torso', new THREE.Vector3(0, 2, -12));
            } catch (e) {
                this.onBotDamaged(br, bot, 9999, false, point, 'torso', null);
            }
            return true;
        },

        testKillAll(br) {
            br = br || ST.br;
            let killed = 0;
            for (let i = 0; i < ST.bots.length; i++) {
                const bot = ST.bots[i];
                if (!bot || !bot.brData || bot.brData.dead) continue;
                if (this.testKill(br, i)) killed++;
            }
            return killed;
        },

        /* -------------------------------------------------------------- */
        /* Queries                                                        */
        /* -------------------------------------------------------------- */
        getAliveCount(br) {
            let n = 0;
            for (let i = 0; i < ST.bots.length; i++) {
                const bd = ST.bots[i].brData;
                if (bd && !bd.dead) n++;
            }
            return n;
        },

        getBots(br) {
            if (br && br.bots && Array.isArray(br.bots.list) && br.bots.list === ST.bots) return ST.bots;
            return ST.bots;
        },

        enemyName(bot) { return (bot && bot.name) || 'HOSTILE'; },

        /* Extra introspection for QA/debug panels (harmless). */
        stats(br) {
            const byState = {};
            let armed = 0, healthSum = 0, alive = 0;
            for (let i = 0; i < ST.bots.length; i++) {
                const bot = ST.bots[i], bd = bot.brData;
                if (!bd) continue;
                byState[bd.state] = (byState[bd.state] || 0) + 1;
                if (!bd.dead) { alive++; healthSum += bd.health; if (bd.hasGun) armed++; }
            }
            return {
                total: ST.bots.length, alive, armed,
                avgHealth: alive ? Math.round(healthSum / alive) : 0,
                byState,
                kills: Object.assign({}, ST.stats),
                perf: Object.assign({}, ST.perf)
            };
        },

        /* -------------------------------------------------------------- */
        /* Bot lifecycle helpers                                          */
        /* -------------------------------------------------------------- */
        _scene() { return (window.BRBridge && window.BRBridge.scene) || window.scene || null; },
        _camera() { return (window.BRBridge && window.BRBridge.camera) || window.camera || null; },

        _jumpBaseMs(br) {
            const plane = br && br.plane;
            if (plane && isNum(plane.startedAt)) return plane.startedAt;
            if (br && isNum(br.matchStartTime)) return br.matchStartTime;
            return ST.matchStartMs;
        },

        _getPlayerPos(br) {
            try {
                if (br && typeof br.getPlayerPos === 'function') {
                    const p = br.getPlayerPos();
                    if (p && isNum(p.x)) return p;
                }
            } catch (e) { }
            const c = window.controls;
            if (c && typeof c.getObject === 'function') return c.getObject().position;
            return null;
        },

        _getZone(br) {
            try {
                if (br && typeof br.getZone === 'function') {
                    const z = br.getZone();
                    if (z) return z;
                }
            } catch (e) { }
            return (br && br.zone) || null;
        },

        _getMapBounds(br) {
            try {
                if (br && typeof br.getMapBounds === 'function') {
                    const b = br.getMapBounds();
                    if (b && isNum(b.minX)) return b;
                }
            } catch (e) { }
            if (window.BRBridge && window.BRBridge.MAP_BOUNDS) return window.BRBridge.MAP_BOUNDS;
            if (window.MAP_BOUNDS) return window.MAP_BOUNDS;
            return { minX: -32, maxX: 32, minZ: -38, maxZ: 78 };
        },

        _pickWaypoint(br, opts) {
            try {
                if (br && typeof br.pickWaypoint === 'function') {
                    const p = br.pickWaypoint(opts || {});
                    if (p && isNum(p.x) && isNum(p.z)) return new THREE.Vector3(p.x, isNum(p.y) ? p.y : 0, p.z);
                }
            } catch (e) { }
            let wps = null;
            try {
                if (br && typeof br.getWaypoints === 'function') wps = br.getWaypoints();
            } catch (e) { }
            if (!wps || !wps.length) wps = window.DEFAULT_WAYPOINTS || null;
            if (!wps || !wps.length) return this._randomPoint(br);
            const wp = wps[Math.floor(Math.random() * wps.length)];
            if (!wp) return this._randomPoint(br);
            return new THREE.Vector3(wp.x, isNum(wp.y) ? wp.y : 0, wp.z);
        },

        _randomPoint(br) {
            const b = this._getMapBounds(br);
            return new THREE.Vector3(
                randRange(b.minX + 12, b.maxX - 12),
                0,
                randRange(b.minZ + 12, b.maxZ - 12)
            );
        },

        /* Samples landing clusters spread across the CURRENT SAFE ZONE.
           Each cluster is constrained to its own angular sector and must be
           >=25m from the others, so 19 bots never pile into one corner. */
        _pickLandingClusters(br, n) {
            const out = [];
            const bounds = this._getMapBounds(br);
            const zone = this._getZone(br);
            const center = (zone && zone.center && isNum(zone.center.x))
                ? { x: zone.center.x, z: zone.center.y }
                : { x: (bounds.minX + bounds.maxX) / 2, z: (bounds.minZ + bounds.maxZ) / 2 };
            const radius = (zone && isNum(zone.radius) && zone.radius > 30)
                ? zone.radius
                : Math.min(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) * 0.5;
            const wps = this._waypoints(br);
            const sepSq = 25 * 25;

            for (let i = 0; i < n; i++) {
                const baseAng = (i / n) * Math.PI * 2;
                const sectorHalf = Math.PI / n;
                let chosen = null;
                for (let attempt = 0; attempt < 20 && !chosen; attempt++) {
                    let cx, cz, wp = null;
                    if (wps.length) {
                        wp = wps[Math.floor(Math.random() * wps.length)];
                        if (!wp) continue;
                        cx = wp.x; cz = wp.z;
                    } else {
                        const a = baseAng + randRange(-sectorHalf, sectorHalf) * 0.8;
                        const r = radius * randRange(0.25, 0.7);
                        cx = center.x + Math.cos(a) * r;
                        cz = center.z + Math.sin(a) * r;
                    }
                    // Keep the cluster inside the zone and inside its own sector.
                    const dx = cx - center.x, dz = cz - center.z;
                    const d = Math.hypot(dx, dz);
                    if (d > radius * 0.85) continue;
                    if (Math.abs(angleDelta(baseAng, Math.atan2(dz, dx))) > sectorHalf) continue;
                    // Pairwise separation.
                    let ok = true;
                    for (let k = 0; k < out.length; k++) {
                        const q = out[k];
                        const ddx = cx - q.x, ddz = cz - q.z;
                        if (ddx * ddx + ddz * ddz < sepSq) { ok = false; break; }
                    }
                    if (!ok) continue;
                    chosen = new THREE.Vector3(cx, isNum(wp && wp.y) ? wp.y : 0, cz);
                }
                if (!chosen) {
                    // Deterministic fallback: stratified point on a ring inside the zone.
                    const a = baseAng + randRange(-sectorHalf, sectorHalf) * 0.5;
                    const r = radius * randRange(0.3, 0.65);
                    chosen = new THREE.Vector3(
                        clamp(center.x + Math.cos(a) * r, bounds.minX + 10, bounds.maxX - 10),
                        0,
                        clamp(center.z + Math.sin(a) * r, bounds.minZ + 10, bounds.maxZ - 10)
                    );
                }
                out.push(chosen);
            }
            return out;
        },

        /* Deferred to the first frame of a match, once the core has created this
           match's zone + plane (they are stale during onMatchStart because
           startMatch() sets them up after calling the modules). Assigns each bot
           a landing cluster spread across the zone and refines its jump moment so
           the plane is roughly over that cluster when it jumps. */
        _ensureClusters(br) {
            const clusters = this._pickLandingClusters(br, 5);
            ST.clusters = clusters;

            const plane = br && br.plane;
            let planeInfo = null;
            if (plane && plane.start && plane.end && isNum(plane.start.x) && isNum(plane.end.x)) {
                let durSec = isNum(plane.duration) ? plane.duration : 0;
                if (durSec > 400) durSec /= 1000; // tolerate ms vs seconds
                const dx = plane.end.x - plane.start.x;
                const dz = plane.end.z - plane.start.z;
                const len2 = dx * dx + dz * dz;
                if (durSec > 0 && len2 > 1) planeInfo = { sx: plane.start.x, sz: plane.start.z, dx: dx, dz: dz, len2: len2, durSec: durSec };
            }
            ST.planeInfo = planeInfo;

            const winStart = isNum(BOT_DROP.jumpWindowStart) ? BOT_DROP.jumpWindowStart : 1.5;
            const winEnd = isNum(BOT_DROP.jumpWindowEnd) ? BOT_DROP.jumpWindowEnd : 14;
            for (let i = 0; i < ST.bots.length; i++) {
                const bd = ST.bots[i].brData;
                if (!bd) continue;
                bd.landCluster = clusters[i % clusters.length];
                let jumpSec = bd.jumpStaggerSec || winStart;
                if (planeInfo && bd.landCluster) {
                    const frac = clamp(
                        ((bd.landCluster.x - planeInfo.sx) * planeInfo.dx + (bd.landCluster.z - planeInfo.sz) * planeInfo.dz) / planeInfo.len2,
                        0, 1
                    );
                    jumpSec = clamp(
                        0.6 * (frac * planeInfo.durSec - 1.2) + 0.4 * (bd.jumpStaggerSec || winStart) + randRange(-0.4, 0.4),
                        winStart, winEnd
                    );
                }
                bd.jumpAtSec = jumpSec;
                bd.jumpAtMs = ST.matchStartMs + jumpSec * 1000;
            }
        },

        _waypoints(br) {
            let wps = null;
            try {
                if (br && typeof br.getWaypoints === 'function') wps = br.getWaypoints();
            } catch (e) { }
            if (!wps || !wps.length) wps = window.DEFAULT_WAYPOINTS || [];
            return wps;
        },

        _groundY(br, x, z, fromY) {
            const isCity = (window.currentMapKey === 'citymap') || (br && br.map && br.map.id === 'citymap');
            try {
                if (br && typeof br.groundHeightAt === 'function') {
                    const startY = (typeof fromY === 'number' && isFinite(fromY)) ? fromY : 350;
                    const y = br.groundHeightAt(x, z, startY);
                    if (isNum(y)) return isCity ? Math.max(5.8, y) : y;
                }
            } catch (e) { }
            if (isCity) return 8.0;
            const bridge = window.BRBridge;
            if (bridge && bridge.mapConfig && isNum(bridge.mapConfig.floorY)) return bridge.mapConfig.floorY;
            return 0;
        },

        /* Terrain follow & gravity: bots step up stairs/ramps and fall if walking off edges */
        _snapGround(br, bot, bd, dt) {
            const pos = bot.mesh.position;
            if (!isNum(bd.fallVy)) bd.fallVy = 0;
            const isCity = (window.currentMapKey === 'citymap') || (br && br.map && br.map.id === 'citymap');
            const minFloorY = isCity ? 5.8 : ((window.BRBridge && window.BRBridge.mapConfig && isNum(window.BRBridge.mapConfig.floorY)) ? window.BRBridge.mapConfig.floorY : 0);

            bd.groundTimer = (isNum(bd.groundTimer) ? bd.groundTimer : 0) - dt;
            if (bd.groundTimer <= 0 || !isNum(bd.targetGroundY)) {
                bd.groundTimer = 0.08 + (bd.aiJitter || 0) * 0.04;
                const probeStartY = isCity ? Math.max(pos.y + 1.8, 9.8) : (pos.y + 1.8);
                const gy = this._groundY(br, pos.x, pos.z, probeStartY);
                if (isNum(gy)) {
                    bd.targetGroundY = Math.max(minFloorY, gy);
                }
            }

            const groundY = Math.max(minFloorY, isNum(bd.targetGroundY) ? bd.targetGroundY : (isNum(bd.groundY) ? bd.groundY : pos.y));

            if (pos.y > groundY + 0.08) {
                // In air: apply gravity
                bd.fallVy += 24.0 * dt;
                bd.fallVy = Math.min(bd.fallVy, 35.0);
                pos.y -= bd.fallVy * dt;
                if (pos.y <= groundY) {
                    pos.y = groundY;
                    bd.groundY = groundY;
                    bd.fallVy = 0;
                }
            } else {
                // On or below ground surface
                const stepUp = groundY - pos.y;
                if (stepUp <= 1.65 || pos.y < minFloorY + 0.2) {
                    pos.y = groundY;
                    bd.groundY = groundY;
                    bd.fallVy = 0;
                } else {
                    // Wall or high cliff in front: don't snap up onto it
                    bd.groundY = Math.max(minFloorY, pos.y);
                    bd.fallVy = 0;
                }
            }

            // Fallback map floor clamp to prevent falling into the void or below street level
            if (pos.y < minFloorY) {
                pos.y = isCity ? 8.0 : minFloorY;
                bd.groundY = pos.y;
                bd.targetGroundY = pos.y;
                bd.fallVy = 0;
            }
        },

        _planePosAt(br) {
            const plane = br && br.plane;
            if (plane) {
                // Live plane position is authoritative (core steps it with the
                // same delta the bots receive).
                if (plane.position && isNum(plane.position.x)) {
                    return _planeTmp.set(plane.position.x, 0, plane.position.z);
                }
                if (plane.start && plane.end && isNum(plane.start.x) && isNum(plane.end.x)) {
                    const t = clamp(isNum(plane.progress) ? plane.progress : 0, 0, 1);
                    return _planeTmp.set(
                        plane.start.x + (plane.end.x - plane.start.x) * t, 0,
                        plane.start.z + (plane.end.z - plane.start.z) * t
                    );
                }
            }
            const rp = this._randomPoint(br);
            return _planeTmp.copy(rp);
        },

        _hideTdmBots() {
            ST.tdmBots = [];
            const arr = (window.BRBridge && window.BRBridge.bots) || null;
            if (!arr) return;
            for (let i = 0; i < arr.length; i++) {
                const b = arr[i];
                if (!b || b.brMode || b.isRemote) continue;
                b.updateDisabled = true;
                if (b.mesh) b.mesh.visible = false;
                if (b.hpGroup) b.hpGroup.visible = false;
                ST.tdmBots.push(b);
            }
        },

        _restoreTdmBots() {
            for (let i = 0; i < ST.tdmBots.length; i++) {
                const b = ST.tdmBots[i];
                if (!b) continue;
                b.updateDisabled = false;
                if (b.mesh) b.mesh.visible = true;
                if (b.hpGroup) b.hpGroup.visible = true;
            }
            ST.tdmBots = [];
        },

        _destroyAllBots(br) {
            const scene = this._scene();
            const gameBots = (window.BRBridge && window.BRBridge.bots) || null;
            for (let i = 0; i < ST.bots.length; i++) {
                const bot = ST.bots[i];
                if (!bot) continue;
                if (scene && bot.mesh && bot.mesh.parent === scene) scene.remove(bot.mesh);
                if (bot.ragdollLinks) {
                    for (let k = 0; k < bot.ragdollLinks.length; k++) {
                        const m = bot.ragdollLinks[k].mesh;
                        if (m && m.parent) m.parent.remove(m);
                    }
                }
                if (gameBots) {
                    const idx = gameBots.indexOf(bot);
                    if (idx !== -1) gameBots.splice(idx, 1);
                }
                bot.brData = null;
                bot.updateDisabled = true;
            }
            ST.bots = [];
            ST.clusters = null;
            ST.planeInfo = null;
            ST.driverActive = false;
            if (ST.driverRAF) { try { cancelAnimationFrame(ST.driverRAF); } catch (e) { } ST.driverRAF = 0; }
            if (br) {
                br.bots = br.bots || {};
                br.bots.list = ST.bots;
                br.bots.alive = 0;
            }
            ST.alive = 0;
        },

        /* Fallback driver for standalone tests / if the core ever fails to call
           update(): drives the module only when no external update() has
           happened recently. In the real game the core calls update() every
           frame, so this never runs. */
        _startDriver() {
            if (ST.driverActive) return;
            ST.driverActive = true;
            ST.driverStepAt = performance.now();
            ST.externalUpdateAt = 0;
            const self = this;
            const tick = function () {
                if (!ST.driverActive) return;
                ST.driverRAF = requestAnimationFrame(tick);
                const br = ST.br;
                if (!br || !ST.bots.length) return;
                const now = performance.now();
                if (now - ST.externalUpdateAt > 150) {
                    const dt = clamp((now - ST.driverStepAt) / 1000, 0.001, 0.05);
                    ST.driverStepAt = now;
                    self._updateInternal(br, dt);
                }
            };
            ST.driverRAF = requestAnimationFrame(tick);
        },

        _syncAlive(br) {
            ST.alive = this.getAliveCount(br);
            if (br && br.bots) br.bots.alive = ST.alive;
        },

        _playerWeaponLabel() {
            try {
                const key = window.BRBridge && window.BRBridge.currentWeaponKey;
                if (key) return String(key).toUpperCase();
            } catch (e) { }
            return 'AR';
        },

        /* -------------------------------------------------------------- */
        /* Per-bot stepping                                               */
        /* -------------------------------------------------------------- */
        _stepBot(br, bot, dt, playerPos, camPos) {
            const bd = bot.brData;
            if (!bd || !bot.mesh) return;
            // integrate blinding / explosive-flee timers from game.js hooks
            if (bot.blindedTimer > 0) bot.blindedTimer = Math.max(0, bot.blindedTimer - dt);
            if (bot.threatTimer > 0) bot.threatTimer = Math.max(0, bot.threatTimer - dt);

            switch (bd.state) {
                case 'WAIT': this._stepWait(br, bot, dt); return;
                case 'FREEFALL':
                case 'CHUTE': this._stepDescent(br, bot, dt); return;
                case 'DEAD': return;
                default: break;
            }
            this._stepLanded(br, bot, dt, playerPos, camPos);
        },

        _stepWait(br, bot, dt) {
            const bd = bot.brData;
            bd.aiTimer -= dt;
            if (bd.aiTimer > 0) return;
            bd.aiTimer = 0.1 + bd.aiJitter;
            // Sim-time based so the drop stays consistent with the core's plane
            // progress no matter what the frame rate is.
            if (ST.simTime >= bd.jumpAtSec) this._beginJump(br, bot);
        },

        _beginJump(br, bot) {
            const bd = bot.brData;
            const base = this._planePosAt(br);
            const alt = (isNum(BOT_DROP.planeAltitude) ? BOT_DROP.planeAltitude : 222) + randRange(0, 8);
            const b = this._getMapBounds(br);

            // Landing: cluster + small jitter, re-validated against the live zone.
            const cluster = bd.landCluster
                || (ST.clusters && ST.clusters[(bd.index || 0) % ST.clusters.length])
                || this._randomPoint(br);
            const landing = bd._v1.copy(cluster);
            landing.x += randRange(-10, 10);
            landing.z += randRange(-10, 10);
            landing.x = clamp(landing.x, b.minX + 3, b.maxX - 3);
            landing.z = clamp(landing.z, b.minZ + 3, b.maxZ - 3);
            const zone = this._getZone(br);
            if (zone && zone.center && isNum(zone.radius)) {
                const dz = dist2D(landing.x, landing.z, zone.center.x, zone.center.y);
                if (dz > zone.radius * 0.94) {
                    const wp = this._pickWaypoint(br, { insideZoneOnly: true });
                    landing.copy(wp);
                }
            }
            bd.landing.copy(landing);
            bd.groundY = this._groundY(br, landing.x, landing.z);

            // Spawn point: under the plane where possible, shifted toward the
            // landing target when the plane is too far away to glide there.
            let sx = base.x, sz = base.z;
            const ldx = landing.x - sx, ldz = landing.z - sz;
            const ldist = Math.hypot(ldx, ldz);
            if (ldist > MAX_DROP_REACH) {
                const k = (ldist - MAX_DROP_REACH) / ldist;
                sx += ldx * k;
                sz += ldz * k;
            }
            bot.mesh.position.set(sx + randRange(-6, 6), alt, sz + randRange(-6, 6));
            bot.mesh.visible = true;
            if (bot.hpGroup) bot.hpGroup.visible = false;
            bd.altitude = alt;
            bd.aimYaw = Math.atan2(bd.landing.x - bot.mesh.position.x, bd.landing.z - bot.mesh.position.z);
            bot.mesh.rotation.y = bd.aimYaw;
            bot.mesh.rotation.x = 0;
            bot.mesh.rotation.z = 0;
            bd.state = 'FREEFALL';
            bd.aiTimer = 0;
            bd.yaw = bd.aimYaw;
            bd.jumpedAt = performance.now();
            bd.jumpSim = ST.simTime;
            this._animateFlight(bot, bd);
        },

        _stepDescent(br, bot, dt) {
            const bd = bot.brData;
            const pos = bot.mesh.position;
            const isChute = bd.state === 'CHUTE';

            // Horizontal steering toward the landing point (fast in freefall,
            // slower under canopy — tuned so a bot lands within ~10s).
            const dx = bd.landing.x - pos.x;
            const dz = bd.landing.z - pos.z;
            const d = Math.hypot(dx, dz);
            const steer = isChute
                ? Math.max(15, (isNum(BOT_DROP.chuteSteerSpeed) ? BOT_DROP.chuteSteerSpeed : 9) * 1.7)
                : 34;
            if (d > 0.6) {
                const step = Math.min(d, steer * dt);
                pos.x += (dx / d) * step;
                pos.z += (dz / d) * step;
                const wantYaw = Math.atan2(dx, dz);
                bd.aimYaw = lerpAngle(bd.aimYaw, wantYaw, 1 - Math.exp(-5 * dt));
                bot.mesh.rotation.y = bd.aimYaw;
            }

            // Vertical descent: move world pos.y downwards
            const vSpeed = isChute
                ? Math.max(3.5, (isNum(BOT_DROP.chuteSpeed) ? BOT_DROP.chuteSpeed : 8) * 1.35)
                : (isNum(BOT_DROP.freefallSpeed) ? BOT_DROP.freefallSpeed : 26) * 1.1;
            pos.y -= vSpeed * dt;

            // Probe actual ground surface directly beneath the descending bot (throttled to ~5Hz / 2m drift unless close to landing)
            bd._descentGroundTimer = (bd._descentGroundTimer || 0) - dt;
            const movedSq = (bd._lastGroundX !== undefined)
                ? ((pos.x - bd._lastGroundX) * (pos.x - bd._lastGroundX) + (pos.z - bd._lastGroundZ) * (pos.z - bd._lastGroundZ))
                : 999;
            if (bd._descentGroundTimer <= 0 || movedSq > 4.0 || (bd.altitude !== undefined && bd.altitude < 14)) {
                bd._descentGroundTimer = 0.2;
                bd._lastGroundX = pos.x;
                bd._lastGroundZ = pos.z;
                bd.groundY = this._groundY(br, pos.x, pos.z, Math.max(pos.y + 4.0, 260));
            }
            const curGroundY = (typeof bd.groundY === 'number') ? bd.groundY : this._groundY(br, pos.x, pos.z, Math.max(pos.y + 4.0, 260));
            bd.groundY = curGroundY;
            bd.altitude = Math.max(0, pos.y - curGroundY);

            // Deploy the canopy when altitude is within threshold
            if (!isChute && bd.altitude <= bd.chuteAt) {
                bd.state = 'CHUTE';
                this._attachChute(bot);
            }

            // Land cleanly when reaching surface
            if (pos.y <= curGroundY + 0.35 || bd.altitude <= 0.4) {
                pos.y = curGroundY;
                bd.groundY = curGroundY;
                bd.targetGroundY = curGroundY;
                bd.altitude = 0;
                bd.fallVy = 0;
                this._removeChute(bot);
                this._onLanded(br, bot);
                return;
            }

            this._animateFlight(bot, bd);
        },

        _onLanded(br, bot) {
            const bd = bot.brData;
            bd.state = 'LOOT';
            bd.health = bd.maxHealth;
            bd.landedAt = performance.now();
            bd.landSim = ST.simTime;
            bd.lootDuration = randRange(
                isNum(BOT_DROP.lootTimeMin) ? BOT_DROP.lootTimeMin : 8,
                isNum(BOT_DROP.lootTimeMax) ? BOT_DROP.lootTimeMax : 26
            );
            bd.lootTimer = bd.lootDuration;
            bd.lootDone = false;
            bd.lootTarget = null;
            bd.lootSearchTimer = 0.1;
            bd.groundY = bot.mesh.position.y;
            bd.targetGroundY = bot.mesh.position.y;
            bd.fallVy = 0;
            bd.waypointTimer = 0;
            bd.hasWaypoint = false;
            bd.stuckTimer = 0;
            if (bot.mesh) {
                bot.mesh.rotation.x = 0;
                bot.mesh.rotation.z = 0;
            }
            this._animateIdle(bot, bd);
        },

        /* -------------------------------------------------------------- */
        /* Landed AI                                                      */
        /* -------------------------------------------------------------- */
        _stepLanded(br, bot, dt, playerPos, camPos) {
            const bd = bot.brData;
            const now = performance.now();

            this._updateHpBar(bot, now, camPos);

            // Distance LOD: bots far from the player only run cheap 2Hz zone /
            // patrol AI (no combat targeting, no LOS, no wall raycasts).
            const ppos = playerPos || ST.framePlayer;
            if (ppos) {
                const ddx = ppos.x - bot.mesh.position.x;
                const ddz = ppos.z - bot.mesh.position.z;
                bd.lodFar = (ddx * ddx + ddz * ddz) > LOD_FAR_DIST_SQ;
            } else {
                bd.lodFar = false;
            }

            // Blinded (flashbang): stumble blindly, no looting/aiming.
            if (bot.blindedTimer > 0) {
                this._stepBlinded(bot, bd, dt);
                return;
            }

            // Flee burning/explosive threat set by game.js onExplosiveThreat().
            if (bot.state === 'FLEE' && bot.threatTimer > 0 && bot._threatPos) {
                const away = bd._v1.set(bot.mesh.position.x - bot._threatPos.x, 0, bot.mesh.position.z - bot._threatPos.z);
                const len = away.length() || 1;
                away.divideScalar(len);
                this._moveDir(bot, bd, dt, away.x, away.z, (COMBAT.sprintSpeed || 6.4), true);
                bd.inCombat = false;
                bd.targetRef = null;
                if (len > 22) bot.state = bd.hasGun ? 'PATROL' : 'LOOT';
                return;
            }
            if (bot.state === 'FLEE') bot.state = bd.hasGun ? 'PATROL' : 'LOOT';

            // AI decision tick: ~10 Hz near the player, ~2 Hz far away.
            bd.aiAccum = (bd.aiAccum || 0) + dt;
            bd.aiTimer -= dt;
            if (bd.aiTimer <= 0) {
                const aiDt = Math.max(0.05, bd.aiAccum);
                bd.aiAccum = 0;
                bd.aiTimer = bd.lodFar ? (0.5 + Math.random() * 0.15) : (0.1 + bd.aiJitter);
                ST.perf.aiTicks++;
                this._decideLanded(br, bot, bd, playerPos, now, aiDt);
            }

            // Per-frame combat & weapon firing tick
            this._stepCombat(br, bot, bd, dt, now);

            // Per-frame movement / animation.
            this._applyMovement(br, bot, bd, dt);
        },

        _stepBlinded(bot, bd, dt) {
            const t = (bot.flinchTimer || 0) + dt;
            bot.flinchTimer = t;
            const dirx = Math.sin(t * 4.3), dirz = Math.cos(t * 3.1);
            this._moveDir(bot, bd, dt, dirx, dirz, 2.2, true);
            bot.mesh.rotation.y += Math.sin(t * 9) * dt * 1.8;
            bd.inCombat = false;
            bd.targetRef = null;
            if (Math.random() < dt * 0.5) bd.aimYaw = bot.mesh.rotation.y;
        },

        _decideLanded(br, bot, bd, playerPos, now, aiDt) {
            const pos = bot.mesh.position;
            const stepDt = (typeof aiDt === 'number' && aiDt > 0) ? aiDt : 0.1;
            if (bd.alertTimer > 0) bd.alertTimer = Math.max(0, bd.alertTimer - stepDt);
            if (bd.investigateTimer > 0) bd.investigateTimer = Math.max(0, bd.investigateTimer - stepDt);

            // --- 1. Blue zone rotation has priority (including proactive next-zone rotation) ---
            const zone = ST.frameZone || this._getZone(br);
            let zoneGoal = null;
            if (zone && zone.center && isNum(zone.radius)) {
                const d = dist2D(pos.x, pos.z, zone.center.x, zone.center.y);
                const useNext = !zone.closed && zone.nextCenter && isNum(zone.nextCenter.x) && isNum(zone.nextRadius) && zone.nextRadius > 0;
                const dNext = useNext ? dist2D(pos.x, pos.z, zone.nextCenter.x, zone.nextCenter.y) : 0;
                const proactiveRotate = useNext && (zone.shrinking || (isNum(zone.timer) && zone.timer < 20)) && (dNext > zone.nextRadius * 0.92);
                if (d > zone.radius * 0.88 || proactiveRotate) {
                    if (!bd.zoneTarget) {
                        const cx = useNext ? zone.nextCenter.x : zone.center.x;
                        const cz = useNext ? zone.nextCenter.y : zone.center.y;
                        const rr = Math.max(0.5, (useNext ? zone.nextRadius : zone.radius) * 0.55) * Math.sqrt(Math.random());
                        const ang = Math.random() * Math.PI * 2;
                        bd.zoneTarget = new THREE.Vector3(cx + Math.cos(ang) * rr, bd.groundY, cz + Math.sin(ang) * rr);
                    }
                    zoneGoal = bd.zoneTarget;
                } else if (bd.zoneTarget) {
                    bd.zoneTarget = null;
                }
            }

            // --- 2. Target acquisition / combat --------------------------
            // Unarmed bots cannot fight: they keep looting until they find a gun.
            const canFight = bd.hasGun && !bd.lodFar && ((bd.state !== 'LOOT') || bd.alertTimer > 0 || (bd.lootTimer < bd.lootDuration * 0.3));
            if (canFight) {
                bd.losTimer -= stepDt;
                const losDue = bd.losTimer <= 0;
                if (losDue) bd.losTimer = 0.22 + Math.random() * 0.06;   // ~4.5Hz staggered LOS
                this._acquireTarget(br, bot, bd, playerPos, losDue, now);
            } else {
                bd.inCombat = false;
                bd.targetRef = null;
                bd.targetType = null;
            }

            // --- 2B. Out-of-sight healing when injured --------------------
            if (!bd.inCombat && !bd.losClear && bd.healTimer <= 0 && bot.health > 0 && bot.health < 55 && bd.meds && bd.meds.length > 0 && !zoneGoal) {
                bd.healTimer = 3.0;
                bd.state = 'HEAL';
                bot.state = 'HEAL';
                bd.moveGoal = null;
                bd.sprint = false;
                return;
            }
            if (bd.healTimer > 0) {
                bd.moveGoal = null;
                bd.sprint = false;
                return;
            }

            // --- 3. Loot phase (timer keeps running even during a firefight so
            //        every bot reliably arms itself; the loadout roll guarantees
            //        a weapon once the loot window ends). ----------------------
            if (!bd.lootDone) {
                bd.lootTimer -= stepDt;
                if (bd.state === 'LOOT' && !bd.inCombat) {
                    if (bd.lootTarget) {
                        const lp = posOf(bd.lootTarget);
                        const present = this._lootStillPresent(br, bd.lootTarget);
                        if (!lp || !present) bd.lootTarget = null;
                        else if (dist2D(pos.x, pos.z, lp.x, lp.z) < 1.6) {
                            this._tryLoot(br, bot, bd);
                            bd.lootTarget = null;
                            bd.lootSearchTimer = 0.25;
                        }
                    }
                    if (!bd.lootTarget) {
                        bd.lootSearchTimer -= stepDt;
                        if (bd.lootSearchTimer <= 0) {
                            bd.lootTarget = this._nearestLoot(br, pos, 48);
                            bd.lootSearchTimer = randRange(0.5, 0.9);
                        }
                    }
                }
                if (bd.lootTimer <= 0 || (bd.hasGun && bd.lootPickups >= 2 && bd.lootTimer < bd.lootDuration * 0.4)) {
                    this._endLoot(br, bot, bd);
                }
            }

            // --- 3B. Landed airdrop investigation within 90m --------------
            if (!zoneGoal && !bd.inCombat && bd.investigateTimer <= 0 && br && Array.isArray(br.airdrops)) {
                for (let i = 0; i < br.airdrops.length; i++) {
                    const a = br.airdrops[i];
                    if (!a || a.state !== 'LANDED' || !a.cratePos) continue;
                    if (bd.checkedAirdrops && bd.checkedAirdrops[a.id]) continue;
                    if (dist2D(pos.x, pos.z, a.cratePos.x, a.cratePos.z) <= 90) {
                        if (!bd.checkedAirdrops) bd.checkedAirdrops = {};
                        bd.checkedAirdrops[a.id] = true;
                        bd.investigate.set(a.cratePos.x, bd.groundY, a.cratePos.z);
                        bd.investigateTimer = 8.0;
                        bd.alertTimer = Math.max(bd.alertTimer, 4.0);
                        break;
                    }
                }
            }

            // --- 4. Movement goal ----------------------------------------
            if (bd.inCombat) {
                bd.moveGoal = null;
                bd.sprint = false;
                return;
            }
            let desiredGoal = null;
            let sprint = false;
            if (zoneGoal) {
                desiredGoal = zoneGoal;
                sprint = true;
            } else if (bd.investigateTimer > 0 && bd.alertTimer > 0) {
                desiredGoal = bd.investigate;
                sprint = true;
            } else if (bd.state === 'LOOT' && bd.lootTarget) {
                desiredGoal = posOf(bd.lootTarget);
            }
            if (!desiredGoal) {
                this._patrolGoal(br, bot, bd, now, stepDt);
                desiredGoal = bd.waypoint;
            }
            bd.sprint = sprint;
            bd.moveGoal = this._wallSafeGoal(br, bot, bd, desiredGoal);
        },

        _patrolGoal(br, bot, bd, now, aiDt) {
            const pos = bot.mesh.position;
            bd.waypointTimer -= (typeof aiDt === 'number' && aiDt > 0) ? aiDt : 0.1;
            const need = !bd.hasWaypoint || bd.waypointTimer <= 0 || dist2D(pos.x, pos.z, bd.waypoint.x, bd.waypoint.z) < 1.8;
            if (need) {
                const wp = this._pickWaypoint(br, { near: pos, maxDist: 60, insideZoneOnly: true });
                bd.waypoint.copy(wp);
                bd.hasWaypoint = true;
                bd.waypointTimer = randRange(7, 15);
            }
            bd.sprint = false;
        },

        _endLoot(br, bot, bd) {
            bd.lootDone = true;
            bd.lootTarget = null;
            bd.lootTimer = 0;
            if (!bd.hasGun) {
                // Guaranteed loadout roll so every bot ends up armed.
                const row = pickWeighted(BOT_LOADOUTS.weapons);
                const key = row && (row.key || row.item);
                if (key) this._equipWeapon(bot, key);
            }
            if (!bd.meds || bd.meds.length === 0) {
                bd.meds = ['firstaid', 'bandage'];
            }
            this._rollArmor(bot, bd);
            bd.state = 'PATROL';
            bd.hasWaypoint = false;
            bd.waypointTimer = 0;
        },

        _rollArmor(bot, bd) {
            if (!bd.vest && Math.random() < 0.7) {
                const row = pickWeighted((BOT_LOADOUTS.armor || []).filter(r => String(r.item).indexOf('vest') === 0));
                if (row) this._equipArmor(bd, row.item);
            }
            if (!bd.helmet && Math.random() < 0.55) {
                const row = pickWeighted((BOT_LOADOUTS.armor || []).filter(r => String(r.item).indexOf('helmet') === 0));
                if (row) this._equipArmor(bd, row.item);
            }
        },

        /* -------------------------------------------------------------- */
        /* Loot                                                           */
        /* -------------------------------------------------------------- */
        _lootArray(br) {
            if (br && br.loot && Array.isArray(br.loot.items)) return br.loot.items;
            if (br && Array.isArray(br.lootPickups)) return br.lootPickups; // legacy core shape
            return null;
        },

        _lootStillPresent(br, ref) {
            const arr = this._lootArray(br);
            if (!arr) return true; // cannot verify -> assume present
            return arr.indexOf(ref) !== -1;
        },

        _nearestLoot(br, pos, maxDist) {
            const arr = this._lootArray(br);
            if (!arr || !arr.length) return null;
            let best = null;
            let bestD2 = maxDist * maxDist;
            for (let i = 0; i < arr.length; i++) {
                const ref = arr[i];
                if (!ref || ref.taken) continue;
                const p = posOf(ref);
                if (!p) continue;
                const dx = p.x - pos.x, dz = p.z - pos.z;
                const d2 = dx * dx + dz * dz;
                if (d2 < bestD2) { bestD2 = d2; best = ref; }
            }
            return best;
        },

        _tryLoot(br, bot, bd) {
            const ref = bd.lootTarget;
            if (!ref) return;
            let res = null;
            try {
                if (br && typeof br.tryBotLoot === 'function') res = br.tryBotLoot(bot, ref);
            } catch (e) { res = null; }
            if (!res || res.ok === false) {
                try {
                    if (window.BRLoot && typeof window.BRLoot.botPickup === 'function') res = window.BRLoot.botPickup(br, ref);
                } catch (e) { res = null; }
            }
            if (!res || res.ok === false) res = this._consumeLootRefFallback(br, ref);
            if (!res || res.ok === false) {
                bd.lootSearchTimer = 0.4;
                return;
            }
            const itemId = res.itemId || (ref && ref.itemId) || null;
            this._applyLoot(bot, bd, itemId, res, ref);
            bd.lootPickups++;
        },

        _consumeLootRefFallback(br, ref) {
            try {
                const arr = this._lootArray(br);
                if (!arr) return null;
                const idx = arr.indexOf(ref);
                if (idx === -1) return null;
                arr.splice(idx, 1);
                const mesh = ref && ref.mesh;
                if (mesh && mesh.parent) mesh.parent.remove(mesh);
                return { ok: true, itemId: ref.itemId, count: ref.count, def: ref.def };
            } catch (e) { return null; }
        },

        _applyLoot(bot, bd, itemId, res, ref) {
            if (!itemId) return;
            const def = (res && res.def) || (ref && ref.def) || (D.ITEM_CATALOG && D.ITEM_CATALOG[itemId]) || null;
            const count = (res && res.count) || (ref && ref.count) || 1;

            // Weapon (world gun keys are game weapon keys, not catalog ids)
            if (isWeaponKey(itemId)) {
                if (!bd.hasGun || weaponTier(itemId) > weaponTier(bd.weapon)) this._equipWeapon(bot, itemId);
                else bd.ammoReserve += Math.round(this._magSizeFor(itemId) * 2);
                return;
            }
            if (isWeaponKey(ref && ref.weaponKey)) {
                if (!bd.hasGun || weaponTier(ref.weaponKey) > weaponTier(bd.weapon)) this._equipWeapon(bot, ref.weaponKey);
                return;
            }

            const type = (def && def.type) || (res && res.type) || '';
            if (type === 'ammo') {
                const add = count > 1 ? count : (def && def.stackSize) || (typeof D.ammoPackSize === 'function' ? D.ammoPackSize(itemId) : 20);
                bd.ammoReserve += add;
                return;
            }
            if (type === 'vest' || type === 'helmet') { this._equipArmor(bd, itemId, def); return; }
            if (type === 'backpack') { bd.backpackLevel = Math.max(bd.backpackLevel, (def && def.level) || 1); return; }
            if ((type === 'medical' || type === 'boost') && bd.meds && bd.meds.length < 4) {
                bd.meds.push(itemId);
            }
        },

        _magSizeFor(key) {
            const w = weaponData(key);
            return (w && w.maxClip) || 30;
        },

        _equipWeapon(bot, key) {
            const bd = bot.brData;
            const w = weaponData(key);
            if (!w) return false;
            bd.weapon = key;
            bd.hasGun = true;
            bd.magSize = w.maxClip || 30;
            bd.ammoLoaded = bd.magSize;
            bd.soundProfile = w.soundProfile || key;
            const caliber = D.WEAPON_CALIBER && D.WEAPON_CALIBER[key];
            const ammoId = (caliber && typeof D.itemForCaliber === 'function') ? D.itemForCaliber(caliber) : null;
            bd.ammoItemId = ammoId;
            bd.ammoReserve = Math.max(bd.magSize * 2, (ammoId && typeof D.ammoPackSize === 'function') ? D.ammoPackSize(ammoId) * 2 : bd.magSize * 2);
            bd.reloadTimer = 0;
            this._attachGun(bot);
            return true;
        },

        _equipArmor(bd, itemId, def) {
            if (!def) def = (D.ITEM_CATALOG && D.ITEM_CATALOG[itemId]) || null;
            if (!def || !def.level) return;
            const isVest = def.type === 'vest';
            const cur = isVest ? bd.vest : bd.helmet;
            if (cur && cur.level >= def.level) return;
            const armor = {
                itemId,
                level: def.level,
                hp: def.maxHp || 100,
                maxHp: def.maxHp || 100,
                reduction: def.reduction || 0.15
            };
            if (isVest) bd.vest = armor;
            else bd.helmet = armor;
        },

        /* -------------------------------------------------------------- */
        /* Combat                                                         */
        /* -------------------------------------------------------------- */
        _acquireTarget(br, bot, bd, playerPos, losDue, now) {
            const pos = bot.mesh.position;
            const scaleY = bot.mesh.scale.y || 2;
            const eyeY = pos.y + 1.45 * scaleY;
            const det = isNum(COMBAT.detectionRange) ? COMBAT.detectionRange : 48;
            const det2 = det * det;
            const fwdX = Math.sin(bd.aimYaw), fwdZ = Math.cos(bd.aimYaw);
            const fovCos = Math.cos(((isNum(COMBAT.fovDegrees) ? COMBAT.fovDegrees : 150) * 0.5) * Math.PI / 180);
            const aware = bd.alertTimer > 0 || (now - bd.lastDamageTime) < 6000;

            let bestRef = null;
            let bestType = null;
            let bestD2 = Infinity;

            // Player candidate
            if (playerPos && !window.isDead) {
                const dx = playerPos.x - pos.x, dz = playerPos.z - pos.z;
                const dy = playerPos.y - eyeY;
                const d2 = dx * dx + dz * dz + dy * dy;
                if (d2 < det2 && d2 < bestD2) {
                    const dh = Math.hypot(dx, dz) || 1;
                    const dot = (fwdX * dx + fwdZ * dz) / dh;
                    if (dot >= fovCos || aware || d2 < 100) {
                        bestRef = null; bestType = 'player'; bestD2 = d2;
                        _acqBest.set(playerPos.x, playerPos.y - 0.28, playerPos.z);
                    }
                }
            }
            // Remote human players candidate
            if (window.MP && window.MP.active && window.MP.remotes) {
                window.MP.remotes.forEach(rp => {
                    if (!rp || rp.state === 'RAGDOLL' || rp.health <= 0) return;
                    const rpos = rp.mesh.position;
                    const dx = rpos.x - pos.x, dz = rpos.z - pos.z;
                    const d2 = dx * dx + dz * dz;
                    if (d2 >= det2 || d2 >= bestD2) return;
                    const dh = Math.sqrt(d2) || 1;
                    const dot = (fwdX * dx + fwdZ * dz) / dh;
                    if (dot < fovCos && !aware && d2 > 100) return;
                    bestRef = rp; bestType = 'remote'; bestD2 = d2;
                    _acqBest.set(rpos.x, rpos.y + 1.15 * (rp.mesh.scale.y || 2), rpos.z);
                });
            }

            // Other bots
            for (let i = 0; i < ST.bots.length; i++) {
                const other = ST.bots[i];
                if (other === bot) continue;
                const od = other.brData;
                if (!od || od.dead) continue;
                if (od.state === 'WAIT' || od.state === 'FREEFALL' || od.state === 'CHUTE') continue;
                const op = other.mesh.position;
                const dx = op.x - pos.x, dz = op.z - pos.z;
                const d2 = dx * dx + dz * dz;
                if (d2 >= det2 || d2 >= bestD2) continue;
                const dh = Math.sqrt(d2) || 1;
                const dot = (fwdX * dx + fwdZ * dz) / dh;
                if (dot < fovCos && !aware && d2 > 100) continue;
                bestRef = other; bestType = 'bot'; bestD2 = d2;
                _acqBest.set(op.x, op.y + 1.15 * (other.mesh.scale.y || 2), op.z);
            }

            const eye = _acqEye.set(pos.x, eyeY, pos.z);
            let clear = false;
            if (bestType) {
                if (losDue) {
                    let los = null;
                    try {
                        if (typeof window.checkBotLineOfSight === 'function') los = window.checkBotLineOfSight(eye, _acqBest);
                    } catch (e) { los = null; }
                    ST.perf.losRays++;
                    clear = !los || los.clear !== false;
                    bd.losClear = clear;
                    if (clear) bd.lastSeenAt = now;
                } else {
                    // keep previous LOS state for the same target
                    clear = bd.losClear;
                }
                const sameTarget = (bd.targetType === bestType) && (bestType === 'player' || bd.targetRef === bestRef);
                if (!clear && !(sameTarget && (now - bd.lastSeenAt) < 2200)) {
                    bestType = null;
                    bestRef = null;
                }
            }

            if (bestType) {
                const changed = (bd.targetType !== bestType) || (bestType !== 'player' && bd.targetRef !== bestRef);
                if (changed) {
                    bd.reactionTimer = randRange(
                        isNum(COMBAT.reactionMin) ? COMBAT.reactionMin : 0.45,
                        isNum(COMBAT.reactionMax) ? COMBAT.reactionMax : 1.15
                    );
                    bd.burstRemaining = 0;
                    bd.burstPause = 0;
                    bd.fireCd = 0;
                }
                bd.targetType = bestType;
                bd.targetRef = (bestType === 'bot' || bestType === 'remote') ? bestRef : null;
                if (clear || losDue) bd.targetPos.copy(_acqBest);
                bd.inCombat = true;
                bd.state = 'HUNT';
                return true;
            }

            // Keep a recently-seen target for a moment even if currently out of FOV.
            if (bd.targetType && (now - bd.lastSeenAt) < 2200) {
                const tgt = bd.targetType === 'player'
                    ? ((!window.isDead && playerPos) ? playerPos : null)
                    : (bd.targetRef ? bd.targetRef.mesh.position : null);
                if (tgt) {
                    const d2 = (tgt.x - pos.x) * (tgt.x - pos.x) + (tgt.z - pos.z) * (tgt.z - pos.z);
                    if (d2 < det2 * 1.2) {
                        const ty = bd.targetType === 'player' ? -0.25 : 1.15 * ((bd.targetRef && bd.targetRef.mesh && bd.targetRef.mesh.scale.y) || 2);
                        bd.targetPos.set(tgt.x, tgt.y + ty, tgt.z);
                        bd.inCombat = true;
                        bd.state = 'HUNT';
                        return true;
                    }
                }
            }
            bd.inCombat = false;
            bd.targetRef = null;
            bd.targetType = null;
            if (bd.state === 'HUNT') bd.state = bd.hasGun ? 'PATROL' : 'LOOT';
            return false;
        },

        /* Computes weapon-specific burst and firing intervals matching true weapon fireRate */
        _weaponFireProfile(key) {
            const w = weaponData(key);
            const cat = weaponCategory(key);
            let rpm = (w && typeof w.fireRate === 'number' && w.fireRate > 0) ? w.fireRate : null;
            if (!rpm) {
                if (cat === 'sniper') rpm = 50;
                else if (cat === 'shotgun') rpm = 200;
                else if (cat === 'pistol') rpm = 320;
                else if (cat === 'smg') rpm = 750;
                else rpm = 650;
            }
            const interval = 60 / rpm;

            if (key === 'AWP') {
                return {
                    interval: Math.max(1.15, interval), // ~1.3s bolt action delay
                    burstMin: 1,
                    burstMax: 1,
                    pauseMin: 0.8,
                    pauseMax: 1.5
                };
            }
            if (key === 'barrett') {
                return {
                    interval: Math.max(0.8, interval), // ~0.83s heavy semi-auto
                    burstMin: 1,
                    burstMax: 1,
                    pauseMin: 0.6,
                    pauseMax: 1.1
                };
            }
            if (key === 'svd') {
                return {
                    interval: Math.max(0.22, interval), // ~0.23s semi-auto DMR
                    burstMin: 1,
                    burstMax: 2,
                    pauseMin: 0.35,
                    pauseMax: 0.70
                };
            }
            if (cat === 'shotgun') {
                return {
                    interval: Math.max(0.35, interval), // ~0.3-0.4s pump / semi
                    burstMin: 1,
                    burstMax: (key === 'toz34' ? 2 : 2),
                    pauseMin: 0.50,
                    pauseMax: 0.90
                };
            }
            if (cat === 'pistol') {
                return {
                    interval: Math.max(0.18, interval),
                    burstMin: 1,
                    burstMax: (key === 'revolver' ? 1 : (key === 'deagle' ? 2 : 3)),
                    pauseMin: (key === 'revolver' ? 0.45 : (key === 'deagle' ? 0.35 : 0.25)),
                    pauseMax: (key === 'revolver' ? 0.80 : (key === 'deagle' ? 0.65 : 0.55))
                };
            }
            if (key === 'famas') {
                // Signature 3-round burst at 900 RPM
                return {
                    interval: interval, // ~0.067s
                    burstMin: 3,
                    burstMax: 3,
                    pauseMin: 0.16,
                    pauseMax: 0.32
                };
            }
            if (key === 'm249') {
                return {
                    interval: interval, // ~0.080s
                    burstMin: 8,
                    burstMax: 16,
                    pauseMin: 0.30,
                    pauseMax: 0.60
                };
            }
            if (cat === 'smg') {
                return {
                    interval: interval, // ~0.067s - 0.080s (800-900 RPM!)
                    burstMin: 4,
                    burstMax: 9,
                    pauseMin: 0.18,
                    pauseMax: 0.40
                };
            }
            // Standard assault rifles (m4a1, scarl, scarh, akm, aug)
            return {
                interval: interval, // ~0.075s - 0.10s (600-800 RPM!)
                burstMin: 3,
                burstMax: 7,
                pauseMin: 0.22,
                pauseMax: 0.48
            };
        },

        _stepCombat(br, bot, bd, dt, now) {
            // Active heal channel (interrupted if spotted/combat begins)
            if (bd.healTimer > 0) {
                if (bd.inCombat || bd.losClear) {
                    bd.healTimer = 0;
                } else {
                    bd.healTimer -= dt;
                    if (bd.healTimer <= 0) {
                        bd.healTimer = 0;
                        const usedId = (bd.meds && bd.meds.shift()) || 'bandage';
                        const gain = (usedId === 'medkit' || usedId === 'firstaid') ? 60 : 30;
                        bot.health = Math.min(bot.maxHealth || 100, (bot.health || 0) + gain);
                        bd.health = bot.health;
                        bd.state = 'PATROL';
                        bot.state = 'PATROL';
                    }
                    return;
                }
            }
            // Step reload and firing timers with real frame delta dt
            if (bd.reloadTimer > 0) {
                bd.reloadTimer -= dt;
                if (bd.reloadTimer <= 0) this._finishReload(bd);
            }
            if (bd.reactionTimer > 0) bd.reactionTimer = Math.max(0, bd.reactionTimer - dt);
            if (bd.burstPause > 0) bd.burstPause = Math.max(0, bd.burstPause - dt);
            if (bd.fireCd > 0) bd.fireCd = Math.max(0, bd.fireCd - dt);

            if (!bd.inCombat || !bd.hasGun || bd.lodFar || !bd.targetPos) return;

            // Target lost / out of sight check — NEVER fire while target is occluded behind a wall
            if (!bd.losClear) {
                if (now - bd.lastSeenAt > 2800) {
                    bd.inCombat = false;
                    bd.targetRef = null;
                    bd.targetType = null;
                    bd.investigate.copy(bd.targetPos);
                    bd.investigateTimer = randRange(2.5, 4.5);
                    bot.state = 'PATROL';
                }
                return;
            }

            // Reload trigger
            if (bd.ammoLoaded <= 0) {
                if (bd.reloadTimer <= 0 && bd.ammoReserve > 0) this._startReload(bd);
                return;
            }
            if (bd.reloadTimer > 0 || bd.reactionTimer > 0 || bd.burstPause > 0 || bd.fireCd > 0) return;

            const pos = bot.mesh.position;
            const dist = Math.hypot(bd.targetPos.x - pos.x, bd.targetPos.z - pos.z);

            // Aim alignment check: bot must be facing roughly towards target
            const desiredYaw = Math.atan2(bd.targetPos.x - pos.x, bd.targetPos.z - pos.z);
            const err = Math.abs(angleDelta(bd.aimYaw, desiredYaw));
            const tolerance = dist < 8 ? 0.42 : (dist < 20 ? 0.28 : 0.20);
            if (err > tolerance) return;

            // Weapon-specific burst profile
            const prof = this._weaponFireProfile(bd.weapon);
            if (bd.burstRemaining <= 0) {
                bd.burstRemaining = randInt(prof.burstMin, prof.burstMax);
            }

            this._doShot(br, bot, bd, dist);
            bd.ammoLoaded--;
            bd.burstRemaining--;
            bd.fireCd = prof.interval * randRange(0.92, 1.08);

            if (bd.burstRemaining <= 0) {
                bd.burstPause = randRange(prof.pauseMin, prof.pauseMax);
                bd.burstRemaining = 0;
            }
            if (bd.ammoLoaded <= 0 && bd.ammoReserve > 0) {
                this._startReload(bd);
            }
        },

        _combatTick(br, bot, bd, now) {
            this._stepCombat(br, bot, bd, 0.1, now);
        },

        _startReload(bd) {
            if (bd.reloadTimer > 0) return;
            if (bd.ammoReserve <= 0) return;
            bd.reloadTimer = isNum(COMBAT.reloadTime) ? COMBAT.reloadTime : 2.4;
            bd.burstRemaining = 0;
            bd.fireCd = 0;
        },

        _finishReload(bd) {
            const need = Math.max(0, bd.magSize - bd.ammoLoaded);
            const take = Math.min(need, bd.ammoReserve);
            bd.ammoLoaded += take;
            bd.ammoReserve -= take;
            bd.reloadTimer = 0;
            if (bd.ammoLoaded <= 0) bd.burstPause = 1.2;
        },

        _doShot(br, bot, bd, dist) {
            const tgt = bd.targetRef;
            const type = bd.targetType;
            const pos = bot.mesh.position;
            const scaleY = bot.mesh.scale.y || 2;

            // Muzzle world position from the attached gun.
            const muz = (typeof bot.getMuzzleWorldPos === 'function')
                ? bot.getMuzzleWorldPos(_sv1)
                : bot.mesh.localToWorld(_sv1.set(0.30, 1.30, 0.52));

            const tp = bd.targetPos;
            if (!tp || !Number.isFinite(tp.x) || !Number.isFinite(tp.y) || !Number.isFinite(tp.z) ||
                !muz || !Number.isFinite(muz.x) || !Number.isFinite(muz.y) || !Number.isFinite(muz.z)) {
                return;
            }
            // Live strict LOS verification at fire time so BR bots NEVER shoot through walls
            if (typeof window.checkBotLineOfSight === 'function') {
                const liveLos = window.checkBotLineOfSight(muz, tp);
                if (!liveLos || !liveLos.clear) {
                    bd.losClear = false;
                    return;
                }
            }
            bot.recoilKick = 1.0;
            const hitChance = this._hitChance(dist, bd.weapon, type);
            const hit = Math.random() < hitChance;
            const head = hit && Math.random() < (isNum(COMBAT.headshotChance) ? COMBAT.headshotChance : 0.10);

            const end = _sv2.set(tp.x, tp.y + 0.15, tp.z);
            if (hit) {
                end.x += randRange(-0.12, 0.12);
                end.y += randRange(-0.1, 0.2);
                end.z += randRange(-0.12, 0.12);
            } else {
                const off = randRange(0.55, 2.0);
                const a = Math.random() * Math.PI * 2;
                end.x += Math.cos(a) * off;
                end.z += Math.sin(a) * off;
                end.y += randRange(-0.25, 0.8);
            }

            ST.perf.shots++;
            if (this._allowTracer(performance.now())) {
                try { if (typeof window.createLaserBeam === 'function') window.createLaserBeam(muz, end, 0xff7a1a); } catch (e) { }
            }
            this._playShotSound(br, bot, bd);
            if (br && typeof br.reportGunshot === 'function') br.reportGunshot(pos, false);

            if (!hit) return;
            const dmg = this._botDamageFor(bd.weapon, dist, head);

            if (type === 'player') {
                try {
                    if (typeof window.damagePlayer === 'function' && !window.isDead) {
                        window.damagePlayer(dmg, { name: bot.name, bot: bot, weapon: bd.weapon, headshot: head });
                    }
                } catch (e) { }
                return;
            }
            if (type === 'remote' && tgt) {
                try {
                    if (typeof tgt.takeDamage === 'function') {
                        tgt.takeDamage(dmg, head, end.clone(), head ? 'head' : 'torso', null, false, bd.weapon || 'BOT');
                    }
                } catch (e) { }
                return;
            }
            if (tgt && tgt.brData && !tgt.brData.dead) {
                const impact = _sv3.subVectors(end, muz).normalize().multiplyScalar(26);
                tgt.brData._incoming = {
                    type: 'bot',
                    killerName: bot.name,
                    weapon: bd.weapon || 'AR',
                    pos: pos.clone(),
                    at: performance.now()
                };
                try {
                    tgt.takeDamage(dmg, head, end.clone(), head ? 'head' : 'torso', impact.clone());
                } catch (e) { tgt.brData._incoming = null; }
            }
        },

        /* Caps tracer beam creation (~16/s) so a bot firefight cannot churn
           geometry/materials every shot. Damage + audio are unaffected. */
        _allowTracer(now) {
            if (now - ST.tracerResetAt > 1000) { ST.tracerResetAt = now; ST.tracerCount = 0; }
            if (ST.tracerCount >= 16) { ST.perf.tracerSkips++; return false; }
            ST.tracerCount++;
            return true;
        },

        _hitChance(dist, weaponKey, targetType) {
            const cat = weaponCategory(weaponKey);
            let c;
            if (dist <= 12) c = isNum(COMBAT.accuracyNear) ? COMBAT.accuracyNear : 0.62;
            else if (dist <= 25) c = isNum(COMBAT.accuracyMid) ? COMBAT.accuracyMid : 0.42;
            else c = isNum(COMBAT.accuracyFar) ? COMBAT.accuracyFar : 0.24;
            if (cat === 'sniper') c += 0.12;
            else if (cat === 'shotgun') c += dist < 12 ? 0.24 : -0.12;
            else if (cat === 'pistol') c -= 0.05;
            else if (cat === 'smg') c += dist < 20 ? 0.05 : -0.04;
            if (targetType === 'player' && window.BRBridge) {
                if (window.BRBridge.isGrounded === false) c *= 0.72;
                if (window.BRBridge.isSprinting || window.BRBridge.isSliding) c *= 0.82;
            }
            return clamp(c, 0.08, 0.85);
        },

        _botDamageFor(weaponKey, dist, head) {
            const cat = weaponCategory(weaponKey);
            let d = cat === 'sniper' ? (COMBAT.damageSniper || 55)
                : cat === 'shotgun' ? (COMBAT.damageShotgun || 34)
                    : cat === 'smg' ? (COMBAT.damageSmg || 13)
                        : cat === 'pistol' ? (COMBAT.damagePistol || 12)
                            : (COMBAT.damageAr || 17);
            if (head) d *= 1.8;
            if (dist > 30) d *= 0.85;
            d *= 0.75; // 0.75x gun damage in Battle Royale mode
            return Math.max(4, Math.round(d));
        },

        _playShotSound(br, bot, bd) {
            const now = performance.now();
            if (now - ST.lastSoundAt < 45) return;
            const fn = window.playGunshotSound;
            if (typeof fn !== 'function') return;
            const cam = this._camera();
            if (!cam || !cam.position) return;
            const bp = bot.mesh.position;
            const dx = bp.x - cam.position.x;
            const dy = bp.y - cam.position.y;
            const dz = bp.z - cam.position.z;
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            if (dist > 160) return;
            let pan = 0;
            try {
                cam.getWorldDirection(_soundDir);
                const dh = Math.hypot(dx, dz) || 1;
                // right vector = (-dir.z, 0, dir.x)
                pan = clamp((-_soundDir.z * (dx / dh) + _soundDir.x * (dz / dh)), -1, 1);
            } catch (e) { pan = 0; }
            const vol = clamp(1.1 - dist / 150, 0.06, 1) * 0.55;
            ST.lastSoundAt = now;
            try { fn(bd.soundProfile || bd.weapon || 'mp5', false, pan, vol); } catch (e) { }
        },

        /* -------------------------------------------------------------- */
        /* Movement / animation                                           */
        /* -------------------------------------------------------------- */
        _applyMovement(br, bot, bd, dt) {
            const pos = bot.mesh.position;
            let movedSpeed = 0;

            const b = ST.frameBounds || this._getMapBounds(br);
            const moveFn = (typeof window.moveBotWithCollision === 'function') ? window.moveBotWithCollision : null;
            let blockedByWall = false;

            if (bd.inCombat && bd.targetPos) {
                // Face target, strafe around it, keep a sane engagement distance.
                const dx = bd.targetPos.x - pos.x;
                const dz = bd.targetPos.z - pos.z;
                const d = Math.hypot(dx, dz) || 1;
                const desiredYaw = Math.atan2(dx, dz);
                bd.aimYaw = lerpAngle(bd.aimYaw, desiredYaw, 1 - Math.exp(-(COMBAT.aimSpeed || 3.2) * 1.7 * dt));
                bot.mesh.rotation.y = bd.aimYaw;

                const ux = dx / d, uz = dz / d;
                let along = 0;
                const minR = isNum(COMBAT.engageRangeMin) ? COMBAT.engageRangeMin : 4;
                const maxR = isNum(COMBAT.engageRangeMax) ? COMBAT.engageRangeMax : 40;
                if (bd.reloadTimer > 0 || (bot.health || 100) < 35) along = -0.85;
                else if (d < minR + 2) along = -0.9;
                else if (d > Math.min(24, maxR)) along = 0.85;

                let mx = -uz * bd.strafeDir + ux * along;
                let mz = ux * bd.strafeDir + uz * along;
                const ml = Math.hypot(mx, mz);
                if (ml > 0.001) {
                    mx /= ml; mz /= ml;
                    const sp = (isNum(COMBAT.moveSpeed) ? COMBAT.moveSpeed : 4.4) * 0.72;
                    if (moveFn && !bd.lodFar) {
                        const res = moveFn(bot, mx * sp * dt, mz * sp * dt, { dt, bounds: b, snapGround: false });
                        movedSpeed = res.moved ? sp : 0;
                        blockedByWall = res.blocked;
                        if (res.blocked) bd.strafeDir *= -1;
                    } else {
                        pos.x += mx * sp * dt;
                        pos.z += mz * sp * dt;
                        movedSpeed = sp;
                    }
                }
                bd.strafeTimer -= dt;
                if (bd.strafeTimer <= 0) {
                    bd.strafeDir *= -1;
                    bd.strafeTimer = randRange(0.7, 1.4);
                }
            } else if (bd.moveGoal) {
                const goal = bd.moveGoal;
                const dx = goal.x - pos.x;
                const dz = goal.z - pos.z;
                const d = Math.hypot(dx, dz);
                if (d > 0.55) {
                    const sp = bd.sprint
                        ? (isNum(COMBAT.sprintSpeed) ? COMBAT.sprintSpeed : 6.4)
                        : (isNum(COMBAT.moveSpeed) ? COMBAT.moveSpeed : 4.4);
                    const step = Math.min(d, sp * dt);
                    const ux = dx / d, uz = dz / d;
                    if (moveFn && !bd.lodFar) {
                        const res = moveFn(bot, ux * step, uz * step, { dt, bounds: b, snapGround: false });
                        movedSpeed = res.moved ? (res.dist / Math.max(dt, 0.0001)) : 0;
                        blockedByWall = res.blocked;
                    } else {
                        pos.x += ux * step;
                        pos.z += uz * step;
                        movedSpeed = step / Math.max(dt, 0.0001);
                    }
                    const desiredYaw = Math.atan2(ux, uz);
                    bd.aimYaw = lerpAngle(bd.aimYaw, desiredYaw, 1 - Math.exp(-7 * dt));
                    bot.mesh.rotation.y = bd.aimYaw;
                }
            }

            // Map bounds clamp (never leave the map).
            pos.x = clamp(pos.x, b.minX + 1, b.maxX - 1);
            pos.z = clamp(pos.z, b.minZ + 1, b.maxZ - 1);
            this._snapGround(br, bot, bd, dt);

            // Stuck detection: nudge to a fresh goal if we cannot make progress.
            if (movedSpeed > 0.15 && !blockedByWall) bd.stuckTimer = 0;
            else if (bd.moveGoal || bd.inCombat) {
                bd.stuckTimer += dt;
                if (bd.stuckTimer > 1.0) {
                    bd.stuckTimer = 0;
                    bd.hasWaypoint = false;
                    bd.waypointTimer = 0;
                    bd.strafeDir *= -1;
                    bd.moveGoal = this._randomPointNear(br, pos, 14);
                }
            }

            this._animateWalk(bot, bd, dt, movedSpeed);
        },

        _moveDir(bot, bd, dt, ux, uz, speed, faceMovement) {
            const br = ST.br;
            const pos = bot.mesh.position;
            const l = Math.hypot(ux, uz) || 1;
            const b = ST.frameBounds || this._getMapBounds(br);
            const moveFn = (typeof window.moveBotWithCollision === 'function') ? window.moveBotWithCollision : null;
            if (moveFn && !bd.lodFar) {
                moveFn(bot, (ux / l) * speed * dt, (uz / l) * speed * dt, { dt, bounds: b, snapGround: false });
            } else {
                pos.x += (ux / l) * speed * dt;
                pos.z += (uz / l) * speed * dt;
            }
            pos.x = clamp(pos.x, b.minX + 1, b.maxX - 1);
            pos.z = clamp(pos.z, b.minZ + 1, b.maxZ - 1);
            this._snapGround(br, bot, bd, dt);
            const desiredYaw = Math.atan2(ux / l, uz / l);
            bd.aimYaw = lerpAngle(bd.aimYaw, desiredYaw, 1 - Math.exp(-8 * dt));
            if (faceMovement) bot.mesh.rotation.y = bd.aimYaw;
            this._animateWalk(bot, bd, dt, speed);
        },

        _randomPointNear(br, pos, radius) {
            const b = this._getMapBounds(br);
            const a = Math.random() * Math.PI * 2;
            const r = randRange(radius * 0.4, radius);
            return new THREE.Vector3(
                clamp(pos.x + Math.cos(a) * r, b.minX + 1.5, b.maxX - 1.5),
                pos.y,
                clamp(pos.z + Math.sin(a) * r, b.minZ + 1.5, b.maxZ - 1.5)
            );
        },

        /* Forward raycast (1.45m) against world collidables. If a wall is in the
           way, returns a temporary detour point ~9m to either side; the real
           goal (loot/zone/waypoint) is never mutated. */
        _wallSafeGoal(br, bot, bd, goal) {
            if (!goal) return null;
            const pos = bot.mesh.position;
            const now = performance.now();
            if (now < bd.avoidCooldown && bd.avoidGoal) return bd.avoidGoal;
            const collidables = window.collidableObjects || (window.BRBridge && window.BRBridge.collidableObjects);
            if (!collidables || !collidables.length) return goal;
            const dx = goal.x - pos.x;
            const dz = goal.z - pos.z;
            const d = Math.hypot(dx, dz);
            if (d < 0.6) return goal;
            const ux = dx / d, uz = dz / d;
            _wallOrigin.set(pos.x, pos.y + 0.9, pos.z);
            _wallDir.set(ux, 0, uz);
            _wallRay.set(_wallOrigin, _wallDir);
            _wallRay.near = 0;
            _wallRay.far = Math.min(1.45, d);
            let hits = null;
            try { hits = _wallRay.intersectObjects(collidables, false); } catch (e) { hits = null; }
            ST.perf.wallRays++;
            if (!hits || !hits.length) return goal;
            // Test deterministic angled rays (+55°, -55°, +90°, -90°) to commit to a clear side
            const testAngles = [0.96, -0.96, 1.57, -1.57];
            let chosenNx = -uz * (bd.strafeDir || 1), chosenNz = ux * (bd.strafeDir || 1);
            for (let t = 0; t < testAngles.length; t++) {
                const ang = testAngles[t];
                const c = Math.cos(ang), s = Math.sin(ang);
                const nx = ux * c - uz * s;
                const nz = ux * s + uz * c;
                _wallDir.set(nx, 0, nz);
                _wallRay.set(_wallOrigin, _wallDir);
                _wallRay.far = 2.6;
                let h = null;
                try { h = _wallRay.intersectObjects(collidables, false); } catch (e) { h = null; }
                ST.perf.wallRays++;
                if (!h || !h.length) { chosenNx = nx; chosenNz = nz; break; }
            }
            const b = ST.frameBounds || this._getMapBounds(br);
            bd.avoidCooldown = now + 700;
            bd.detour = bd.detour || new THREE.Vector3();
            bd.detour.set(
                clamp(pos.x + chosenNx * 9, b.minX + 1.5, b.maxX - 1.5),
                pos.y,
                clamp(pos.z + chosenNz * 9, b.minZ + 1.5, b.maxZ - 1.5)
            );
            bd.avoidGoal = bd.avoidGoal || new THREE.Vector3();
            bd.avoidGoal.copy(bd.detour);
            return bd.avoidGoal;
        },

        _animateWalk(bot, bd, dt, speed) {
            const parts = bot.parts;
            if (!parts || !parts.leftLeg) return;
            const aiming = bd.inCombat;
            if (speed > 0.2) {
                bd.walkCycle += dt * speed * 2.4;
                const swing = Math.sin(bd.walkCycle) * 0.62;
                parts.leftLeg.rotation.x = swing;
                parts.rightLeg.rotation.x = -swing;
                if (aiming) {
                    parts.leftArm.rotation.x = -1.18 + swing * 0.08;
                    parts.rightArm.rotation.x = -1.28 - swing * 0.05;
                } else {
                    parts.leftArm.rotation.x = -swing * 0.75;
                    parts.rightArm.rotation.x = swing * 0.75;
                }
            } else {
                const k = Math.min(1, dt * 10);
                parts.leftLeg.rotation.x += (0 - parts.leftLeg.rotation.x) * k;
                parts.rightLeg.rotation.x += (0 - parts.rightLeg.rotation.x) * k;
                if (aiming) {
                    parts.leftArm.rotation.x = -1.18;
                    parts.rightArm.rotation.x = -1.28;
                } else {
                    parts.leftArm.rotation.x += (0 - parts.leftArm.rotation.x) * k;
                    parts.rightArm.rotation.x += (0 - parts.rightArm.rotation.x) * k;
                }
            }
        },

        _animateIdle(bot, bd) {
            const parts = bot.parts;
            if (!parts) return;
            if (parts.leftLeg) { parts.leftLeg.rotation.x = 0; parts.rightLeg.rotation.x = 0; }
            if (parts.leftArm) { parts.leftArm.rotation.x = 0; parts.rightArm.rotation.x = 0; }
            if (bot.mesh) { bot.mesh.rotation.x = 0; bot.mesh.rotation.z = 0; }
        },

        _animateFlight(bot, bd) {
            const parts = bot.parts;
            if (!parts || !parts.leftArm) return;
            const t = performance.now() * 0.001;
            parts.leftArm.rotation.x = -2.2 + Math.sin(t * 2.2) * 0.1;
            parts.rightArm.rotation.x = -2.2 + Math.cos(t * 2.2) * 0.1;
            parts.leftLeg.rotation.x = 0.25 + Math.sin(t * 1.7) * 0.1;
            parts.rightLeg.rotation.x = 0.25 - Math.sin(t * 1.7) * 0.1;
        },

        /* -------------------------------------------------------------- */
        /* Attachments (gun / parachute) & HP bars                        */
        /* -------------------------------------------------------------- */
        _attachGun(bot) {
            const bd = bot.brData;
            if (!bd || bd.gunMesh) return;
            if (typeof bot.setWeaponVisible === 'function' && bot.weaponMesh) {
                bot.setWeaponVisible(true);
                bd.gunMesh = bot.weaponMesh;
                return;
            }
            const g = new THREE.Group();
            const body = new THREE.Mesh(GUN_GEO.body, GUN_MAT.metal); body.position.set(0, 0, 0.22);
            const barrel = new THREE.Mesh(GUN_GEO.barrel, GUN_MAT.dark); barrel.position.set(0, 0.02, 0.62);
            const grip = new THREE.Mesh(GUN_GEO.grip, GUN_MAT.dark); grip.position.set(0, -0.13, 0.06);
            const mag = new THREE.Mesh(GUN_GEO.mag, GUN_MAT.metal); mag.position.set(0, -0.16, 0.24);
            const stock = new THREE.Mesh(GUN_GEO.stock, GUN_MAT.dark); stock.position.set(0, -0.01, -0.14);
            g.add(body, barrel, grip, mag, stock);
            g.position.set(0.30, 1.30, 0.16);
            bot.mesh.add(g);
            bd.gunMesh = g;
        },

        _removeGun(bot) {
            const bd = bot.brData;
            if (!bd || !bd.gunMesh) return;
            if (bot.weaponMesh && bd.gunMesh === bot.weaponMesh) {
                if (typeof bot.setWeaponVisible === 'function') bot.setWeaponVisible(false);
                bd.gunMesh = null;
                return;
            }
            if (bd.gunMesh.parent) bd.gunMesh.parent.remove(bd.gunMesh);
            bd.gunMesh = null;
        },

        _attachChute(bot) {
            const bd = bot.brData;
            if (!bd || bd.chuteMesh) return;
            const g = new THREE.Group();
            const canopy = new THREE.Mesh(CHUTE_GEO.canopy, CHUTE_MAT);
            canopy.position.set(0, 2.82, 0);
            const lines = new THREE.LineSegments(CHUTE_GEO.lines, new THREE.LineBasicMaterial({ color: 0x94a3b8 }));
            g.add(canopy, lines);
            bot.mesh.add(g);
            bd.chuteMesh = g;
        },

        _removeChute(bot) {
            const bd = bot.brData;
            if (!bd || !bd.chuteMesh) return;
            if (bd.chuteMesh.parent) bd.chuteMesh.parent.remove(bd.chuteMesh);
            bd.chuteMesh = null;
        },

        _updateHpBar(bot, now, camPos) {
            if (!bot.hpGroup) return;
            const bd = bot.brData;
            if (!bd || bd.dead) { bot.hpGroup.visible = false; return; }
            const damagedRecently = (now - bd.lastDamageTime) < 7000;
            let inRange = false;
            if (camPos) {
                const dx = bot.mesh.position.x - camPos.x;
                const dy = bot.mesh.position.y - camPos.y;
                const dz = bot.mesh.position.z - camPos.z;
                inRange = (dx * dx + dy * dy + dz * dz) < CULL_HP_BAR_DIST_SQ;
            }
            const show = damagedRecently && inRange && bot.mesh.visible;
            bot.hpGroup.visible = show;
            if (!show) return;
            const ratio = clamp(bd.health / bd.maxHealth, 0, 1);
            if (bot.hpFill) {
                bot.hpFill.scale.x = Math.max(0.001, ratio);
                bot.hpFill.position.x = -0.32 * (1 - ratio);
                try { bot.hpFill.material.color.setHex(ratio > 0.4 ? 0x10b981 : 0xef4444); } catch (e) { }
            }
            if (camPos) {
                try {
                    bot.hpGroup.lookAt(camPos.x, bot.mesh.position.y + 1.98 * (bot.mesh.scale.y || 2), camPos.z);
                } catch (e) { }
            }
        },

        /* -------------------------------------------------------------- */
        /* Death / ragdoll / cleanup                                      */
        /* -------------------------------------------------------------- */
        _killBot(br, bot, opts) {
            const bd = bot.brData;
            if (!bd || bd.dead) return;
            opts = opts || {};
            const now = performance.now();
            bd.dead = true;
            bd.state = 'DEAD';
            bd.health = 0;
            bd.deathAt = now;
            bd.cleanupAt = now + CLEANUP_DELAY_MS;
            bd.killedBy = opts.killerName || 'ENV';
            bd.weaponUsed = opts.weapon || 'AR';
            bd.inCombat = false;
            bd.targetRef = null;
            bd.targetType = null;
            bd.moveGoal = null;
            bd.chuteMesh && this._removeChute(bot);

            if (bot.hpGroup) bot.hpGroup.visible = false;

            // Loot the corpse will contain (core builds the death crate).
            const items = {};
            if (bd.weapon) items[bd.weapon] = 1;
            const totalAmmo = Math.round((bd.ammoReserve || 0) + (bd.ammoLoaded || 0));
            if (bd.ammoItemId && totalAmmo > 0) items[bd.ammoItemId] = totalAmmo;
            if (bd.vest && (bd.vest.hp === undefined || bd.vest.hp > 0)) items[bd.vest.itemId] = 1;
            if (bd.helmet && (bd.helmet.hp === undefined || bd.helmet.hp > 0)) items[bd.helmet.itemId] = 1;
            if (Array.isArray(bd.meds)) {
                for (let mi = 0; mi < bd.meds.length; mi++) {
                    const mid = bd.meds[mi];
                    if (mid) items[mid] = (items[mid] || 0) + 1;
                }
            }

            const victimPos = bot.mesh.position.clone();

            // Ragdoll: the game's brMode update path never runs ragdoll physics,
            // so we trigger it here and settle it ourselves in _stepRagdoll().
            try {
                const impact = new THREE.Vector3(
                    randRange(-8, 8),
                    randRange(2, 6),
                    randRange(-8, 8)
                );
                bot.triggerRagdoll(opts.partName || 'torso', !!opts.isHeadshot, impact);
            } catch (e) { }
            this._removeGun(bot);

            // Exactly one elimination notification per bot.
            try {
                if (br && typeof br.notifyElimination === 'function') {
                    br.notifyElimination({
                        victimName: bot.name,
                        victimPos: victimPos,
                        killerName: opts.killerName || 'ENV',
                        weapon: opts.weapon || 'AR',
                        items: items,
                        isPlayerVictim: false
                    });
                }
            } catch (e) { }

            if (opts.kind === 'zone') ST.stats.killsByZone++;
            else if (opts.kind === 'bot') ST.stats.killsByBots++;
            else ST.stats.killsByPlayer++;

            this._syncAlive(br);
        },

        _stepRagdoll(bot, dt) {
            if (bot.state !== 'RAGDOLL') return;
            const scaleY = bot.mesh.scale.y || 2;
            const groundY = bot.mesh.position.y + 0.14 * scaleY;
            const links = bot.ragdollLinks;
            if (!links) return;
            for (let i = 0; i < links.length; i++) {
                const link = links[i];
                if (!link || !link.mesh) continue;
                link.velocity.y -= 21.0 * dt;
                link.mesh.position.addScaledVector(link.velocity, dt);
                link.mesh.rotation.x += link.angularVelocity.x * dt;
                link.mesh.rotation.y += link.angularVelocity.y * dt;
                link.mesh.rotation.z += link.angularVelocity.z * dt;
                if (link.mesh.position.y < groundY) {
                    link.mesh.position.y = groundY;
                    if (link.velocity.y < 0) link.velocity.y = -link.velocity.y * 0.32;
                    const damp = Math.max(0, 1 - 6.5 * dt);
                    link.velocity.x *= damp;
                    link.velocity.z *= damp;
                    link.angularVelocity.multiplyScalar(damp);
                }
            }
        },

        _maybeCleanupDead(bot) {
            const bd = bot.brData;
            if (!bd || !bd.dead || bd.cleaned) return;
            if (performance.now() < bd.cleanupAt) return;
            bd.cleaned = true;
            const scene = this._scene();
            if (bot.mesh) {
                bot.mesh.visible = false;
                if (scene && bot.mesh.parent === scene) scene.remove(bot.mesh);
            }
            if (bot.ragdollLinks) {
                for (let i = 0; i < bot.ragdollLinks.length; i++) {
                    const m = bot.ragdollLinks[i].mesh;
                    if (m && m.parent) m.parent.remove(m);
                }
            }
            this._removeGun(bot);
            this._removeChute(bot);
            const gameBots = (window.BRBridge && window.BRBridge.bots) || null;
            if (gameBots) {
                const idx = gameBots.indexOf(bot);
                if (idx !== -1) gameBots.splice(idx, 1);
            }
        }
    };

    window.BRBots = BRBots;
})();
