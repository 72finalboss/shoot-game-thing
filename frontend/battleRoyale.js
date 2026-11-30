/* ============================================================================
   BATTLE ROYALE - CORE ENGINE (br_v2)
   ----------------------------------------------------------------------------
   PUBG-style battle royale for Phantom Forces.

   Match flow:  CARGO PLANE  ->  FREEFALL  ->  PARACHUTE  ->  PLAYING  ->  ENDED
   Systems:     loot/inventory (brLoot.js), AI opponents (brBots.js),
                blue-zone phases, airdrops, big map, HUD, meds/boosts, stats.

   Owned by the Lead. Module APIs are documented in scratch/br/CONTRACT.md.
   ============================================================================ */
(function () {
    'use strict';

    const D = window.BRData || {};
    const Vector3 = THREE.Vector3;
    const Vector2 = THREE.Vector2;

    /* =====================================================================
       0. SMALL UTILITIES
       ===================================================================== */
    const now = () => performance.now();
    const clamp = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));
    const lerp = (a, b, t) => a + (b - a) * t;
    const dist2D = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
    const isFiniteNum = (n) => typeof n === 'number' && Number.isFinite(n);

    function fmtClock(sec) {
        sec = Math.max(0, Math.ceil(sec));
        const m = Math.floor(sec / 60), s = sec % 60;
        return String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
    }
    function el(tag, cls, id, html) {
        const node = document.createElement(tag);
        if (cls) node.className = cls;
        if (id) node.id = id;
        if (html != null) node.innerHTML = html;
        return node;
    }
    function setText(id, text) {
        const n = document.getElementById(id);
        if (n && n.textContent !== String(text)) n.textContent = text;
    }
    function setHTML(id, html) {
        const n = document.getElementById(id);
        if (n && n.innerHTML !== html) n.innerHTML = html;
    }
    function show(node) { if (node) node.classList.remove('hidden'); }
    function hide(node) { if (node) node.classList.add('hidden'); }
    function audio(name, opts) {
        try { if (window.BRAudio && typeof window.BRAudio.play === 'function') window.BRAudio.play(name, opts); } catch (e) {}
    }
    function moduleApi(name) { return window[name] || null; }

    /* =====================================================================
       1. CORE STATE
       ===================================================================== */
    const BR = {
        version: 'br_v2',
        enabled: false,
        active: false,
        intentDeploy: false,          // set by deploy/respawn intent; read by game.js initSpawnLoadout
        state: 'IDLE',                // IDLE | PLANE | FREEFALL | PARACHUTE | PLAYING | ENDED
        totalPlayers: 20,
        aliveCount: 20,
        playerKills: 0,
        damageDealt: 0,
        placement: 0,
        matchStartTime: 0,

        player: {
            health: 100, boostMeter: 0,
            helmet: null, vest: null,
            backpackLevel: 0, capacity: 80, usedWeight: 0,
            items: {}, attachments: {},
            boostSpeedMult: 1
        },

        plane: {
            active: false,
            start: new Vector3(), end: new Vector3(), position: new Vector3(),
            direction: new Vector3(0, 0, -1), speed: 42,
            progress: 0, startedAt: 0, duration: 1, mesh: null
        },

        flight: {
            active: false, phase: 'PLANE',
            altitude: 0, groundY: 0,
            velocity: new Vector3(),
            chuteDeployed: false,
            startedAt: 0
        },
        // Legacy compatibility: game.js reads window.BR.parachuting.active in a couple of places.
        parachuting: { active: false, deployed: false },

        zone: {
            phase: 0, radius: 300, center: new Vector2(0, 0),
            nextCenter: new Vector2(0, 0), nextRadius: 215,
            timer: 70, shrinking: false, dps: 1,
            lastTick: 0, mesh: null, ring: null, started: false
        },

        loot: { items: [], crates: [], nearby: [] },   // owned by brLoot.js
        bots: { list: [], alive: 19 },                 // owned by brBots.js
        airdrops: [],
        marker: null,
        gunshotBlips: [],
        lastKiller: null,
        spectate: { active: false, targetIdx: 0, yawOffset: 0, pitch: 0.25, camPos: new Vector3() },

        ui: {
            inventoryOpen: false, bigMapOpen: false, pauseOpen: false,
            toastTimer: null, hudAccum: 0, compassAccum: 0,
            bigMapLayer: null, bigMapKey: '', lastInvRefresh: 0,
            _bigMapTransform: null
        },

        modules: {},
        map: { bounds: { minX: -275, maxX: 275, minZ: -305, maxZ: 305 }, center: new Vector2(0, 0), waypoints: [] },
        stats: { survivalTime: 0, damageTaken: 0, looted: 0, shots: 0 },
        cast: null,             // mirror of BRLoot cast for the HUD
        matchStats: { kills: 0, damage: 0, placement: 0, time: 0, damageTaken: 0 }
    };
    window.BR = BR;

    BR.toast = function (text, ms) { toast(text, ms); };
    BR.getPlayerPos = function () {
        if (window.controls && window.controls.getObject) return window.controls.getObject().position;
        return new Vector3();
    };
    BR.getZone = function () {
        const z = BR.zone;
        return {
            phase: z.phase, radius: z.radius, center: z.center.clone(),
            nextCenter: z.nextCenter.clone(), nextRadius: z.nextRadius,
            dps: z.dps, shrinking: z.shrinking, timer: z.timer
        };
    };
    BR.isOutsideZone = function (pos) {
        const p = pos || BR.getPlayerPos();
        return dist2D(p.x, p.z, BR.zone.center.x, BR.zone.center.y) > BR.zone.radius;
    };
    BR.getMapBounds = function () { return Object.assign({}, BR.map.bounds); };
    BR.getWaypoints = function () { return BR.map.waypoints; };
    BR.trackPlayerDamage = function (amount) {
        if (!isFiniteNum(amount) || amount <= 0) return;
        BR.damageDealt += amount;
    };

    /* =====================================================================
       2. MAP / WAYPOINT HELPERS
       ===================================================================== */
    function refreshMapData() {
        const bridge = window.BRBridge;
        if (bridge && bridge.MAP_BOUNDS) {
            const b = bridge.MAP_BOUNDS;
            BR.map.bounds = { minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };
        }
        BR.map.center.set((BR.map.bounds.minX + BR.map.bounds.maxX) / 2, (BR.map.bounds.minZ + BR.map.bounds.maxZ) / 2);
        const wps = (window.DEFAULT_WAYPOINTS && window.DEFAULT_WAYPOINTS.length)
            ? window.DEFAULT_WAYPOINTS.filter(p => p && isFiniteNum(p.x) && isFiniteNum(p.z))
            : [];
        BR.map.waypoints = wps.length ? wps : [new Vector3(BR.map.center.x, 0, BR.map.center.y)];
        return BR.map;
    }

    function randomWaypointInsideZone() {
        const z = BR.zone;
        const wps = BR.map.waypoints.filter(w => dist2D(w.x, w.z, z.center.x, z.center.y) < z.radius * 0.9);
        const pool = wps.length ? wps : BR.map.waypoints;
        return pool[Math.floor(Math.random() * pool.length)].clone();
    }

    BR.pickWaypoint = function (opts) {
        opts = opts || {};
        const z = BR.zone;
        let pool = BR.map.waypoints;
        if (opts.insideZoneOnly) {
            const inside = pool.filter(w => dist2D(w.x, w.z, z.center.x, z.center.y) < Math.max(15, z.radius * 0.92));
            if (inside.length) pool = inside;
        }
        if (opts.near) {
            const near = pool
                .filter(w => dist2D(w.x, w.z, opts.near.x, opts.near.z) <= (opts.maxDist || 60))
                .sort((a, b) => dist2D(a.x, a.z, opts.near.x, opts.near.z) - dist2D(b.x, b.z, opts.near.x, opts.near.z));
            if (near.length) pool = near.slice(0, Math.min(24, near.length));
        }
        return pool[Math.floor(Math.random() * pool.length)].clone();
    };

    // Raycast straight down to the world surface below a point. Returns the hit Y
    // (falls back to the map floor when the ray misses, e.g. over void).
    const _downRay = new THREE.Raycaster();
    const _downDir = new Vector3(0, -1, 0);
    const _downOrigin = new Vector3();
    const _flightWallRay = new THREE.Raycaster();
    const _flightWallOrigin = new Vector3();
    const _flightWallDir = new Vector3();
    const _hitWorldNormal = new Vector3();
    const _normalMat3 = new THREE.Matrix3();

    function groundHeightAt(x, z, fromY) {
        if (!window.collidableObjects) return 0;
        const cfg = window.BRBridge && window.BRBridge.mapConfig;
        const isCity = (window.currentMapKey === 'citymap') || (cfg && cfg.id === 'citymap');
        const minValidY = isCity ? 5.5 : -9999;

        _downRay.firstHitOnly = false;
        const startY = (typeof fromY === 'number' && isFinite(fromY)) ? fromY : 350;
        _downOrigin.set(x, startY, z);
        _downRay.set(_downOrigin, _downDir);
        _downRay.near = 0;
        _downRay.far = 1000;
        let hits = [];
        try { hits = _downRay.intersectObjects(window.collidableObjects, false); } catch (e) { hits = []; }
        _downRay.firstHitOnly = true;

        for (let i = 0; i < hits.length; i++) {
            const h = hits[i];
            if (!h || !h.point) continue;
            if (h.object && h.object.userData && h.object.userData.isGroundPart && isCity) continue;
            if (h.face && Math.abs(h.face.normal.y) < 0.35) continue;
            if (h.point.y >= minValidY) return h.point.y;
        }

        // If probing from a low height on citymap missed the street (or hit the hollow basement at y=0),
        // re-probe from above street/building level so callers never fall into the y=0 void below the map.
        if (isCity && startY < 30) {
            _downRay.firstHitOnly = false;
            _downOrigin.set(x, 260, z);
            _downRay.set(_downOrigin, _downDir);
            let skyHits = [];
            try { skyHits = _downRay.intersectObjects(window.collidableObjects, false); } catch (e) { skyHits = []; }
            _downRay.firstHitOnly = true;
            for (let i = 0; i < skyHits.length; i++) {
                const h = skyHits[i];
                if (!h || !h.point) continue;
                if (h.face && Math.abs(h.face.normal.y) < 0.35) continue;
                if (h.point.y >= 5.5 && h.point.y <= 11.5) return h.point.y;
            }
            return 8.0;
        }

        if (isCity) return 8.0;
        return (cfg && isFiniteNum(cfg.floorY)) ? cfg.floorY : 0;
    }
    BR.groundHeightAt = groundHeightAt;

    // Player-relative ground probe: starts at waist/knee height (eyeY - 1.0, i.e. 0.6m above feet)
    // and filters for horizontal walkable surfaces so roofs, overhangs, awnings, or upper stairs
    // above the player's head/torso never snap the player upward onto a roof when landing on stairs.
    function playerGroundHeightAt(x, z, eyeY) {
        const cfg = window.BRBridge && window.BRBridge.mapConfig;
        const isCity = (window.currentMapKey === 'citymap') || (cfg && cfg.id === 'citymap');
        const floorY = isCity ? 8.0 : ((cfg && isFiniteNum(cfg.floorY)) ? cfg.floorY : 0);
        if (!window.collidableObjects) return floorY;
        const feetY = (typeof eyeY === 'number' && isFinite(eyeY)) ? (eyeY - 1.6) : 350;
        const startY = feetY + 0.65;
        _downRay.firstHitOnly = false;
        _downOrigin.set(x, startY, z);
        _downRay.set(_downOrigin, _downDir);
        _downRay.near = 0;
        _downRay.far = 1000;
        let hits = [];
        try { hits = _downRay.intersectObjects(window.collidableObjects, false); } catch (e) { hits = []; }
        _downRay.firstHitOnly = true;
        for (let i = 0; i < hits.length; i++) {
            const h = hits[i];
            if (!h || !h.point) continue;
            if (h.point.y > startY + 0.05) continue;
            if (isCity && h.point.y < 5.5) continue;
            if (h.face && h.object) {
                try {
                    _normalMat3.getNormalMatrix(h.object.matrixWorld);
                    _hitWorldNormal.copy(h.face.normal).applyMatrix3(_normalMat3).normalize();
                    if (Math.abs(_hitWorldNormal.y) < 0.35) continue; // ignore vertical walls
                } catch (e) {}
            }
            return h.point.y;
        }
        return floorY;
    }
    BR.playerGroundHeightAt = playerGroundHeightAt;

    // Prevent horizontal flight/glide motion from clipping through building walls under a roof.
    function moveFlightHorizontally(yawObj, dx, dz) {
        const stepDist = Math.hypot(dx, dz);
        if (stepDist < 1e-4 || !window.collidableObjects) {
            yawObj.position.x += dx;
            yawObj.position.z += dz;
            return;
        }
        const playerRadius = 0.52;
        _flightWallDir.set(dx / stepDist, 0, dz / stepDist);
        // Probe at lower-torso height and head height so neither feet nor head clip into walls/roofs
        const probeOffsets = [-1.0, -0.15];
        let allowedDist = stepDist;
        _flightWallRay.firstHitOnly = true;
        _flightWallRay.near = 0;
        _flightWallRay.far = stepDist + playerRadius;
        for (let p = 0; p < probeOffsets.length; p++) {
            _flightWallOrigin.set(yawObj.position.x, yawObj.position.y + probeOffsets[p], yawObj.position.z);
            _flightWallRay.set(_flightWallOrigin, _flightWallDir);
            let hits = [];
            try { hits = _flightWallRay.intersectObjects(window.collidableObjects, false); } catch (e) { hits = []; }
            if (hits.length && hits[0].distance < allowedDist + playerRadius) {
                let isWall = true;
                if (hits[0].face && hits[0].object) {
                    try {
                        _normalMat3.getNormalMatrix(hits[0].object.matrixWorld);
                        _hitWorldNormal.copy(hits[0].face.normal).applyMatrix3(_normalMat3).normalize();
                        if (_hitWorldNormal.y > 0.65) isWall = false; // walkable slope/stair step
                    } catch (e) {}
                }
                if (isWall) {
                    allowedDist = Math.min(allowedDist, Math.max(0, hits[0].distance - playerRadius));
                }
            }
        }
        const ratio = allowedDist / stepDist;
        yawObj.position.x += dx * ratio;
        yawObj.position.z += dz * ratio;
    }

    /* =====================================================================
       3. HUD / UI CONSTRUCTION
       ===================================================================== */
    function buildHUD() {
        if (document.getElementById('br-hud-root')) return;
        const root = el('div', 'br-hud-root hidden', 'br-hud-root');
        root.innerHTML = `
            <!-- top-right match status -->
            <div id="br-status-widget" class="br-status-widget">
                <div class="br-stat-pill"><span class="br-stat-label">ALIVE</span><span id="br-alive-count" class="br-stat-val">20</span></div>
                <div class="br-stat-pill"><span class="br-stat-label">KILLS</span><span id="br-kills-count" class="br-stat-val">0</span></div>
                <div class="br-stat-pill"><span class="br-stat-label">DMG</span><span id="br-damage-count" class="br-stat-val">0</span></div>
            </div>

            <!-- top-center compass -->
            <div id="br-compass" class="br-compass">
                <canvas id="br-compass-ticks" width="520" height="34"></canvas>
                <div id="br-compass-deg" class="br-compass-deg">000&deg;</div>
            </div>

            <!-- zone phase widget -->
            <div id="br-zone-widget" class="br-zone-widget">
                <div class="br-zone-head"><span id="br-zone-phase">PHASE 1</span><span id="br-zone-status">NEXT ZONE</span></div>
                <div id="br-zone-timer" class="br-zone-timer">01:10</div>
                <div id="br-zone-nextbar" class="br-zone-nextbar"><div id="br-zone-nextfill" class="br-zone-nextfill"></div></div>
            </div>

            <!-- plane / freefall / parachute -->
            <div id="br-flight-hud" class="br-flight-hud hidden">
                <div class="br-flight-head"><span id="br-flight-title">CARGO PLANE</span><span id="br-flight-hint">[F] JUMP</span></div>
                <div class="br-flight-stats">
                    <span>ALT <b id="br-flight-alt">0 m</b></span>
                    <span>SPD <b id="br-flight-speed">0 m/s</b></span>
                </div>
                <div id="br-flight-progress" class="br-flight-progress"><div id="br-flight-progress-fill"></div></div>
            </div>

            <!-- bottom-left armor / boost -->
            <div id="br-armor-widget" class="br-armor-widget">
                <div id="br-helmet-chip" class="br-armor-chip"><span class="br-armor-icon">H</span><span class="br-armor-lvl">0</span><div class="br-armor-hpbar"><div class="br-armor-hpfill"></div></div></div>
                <div id="br-vest-chip" class="br-armor-chip"><span class="br-armor-icon">V</span><span class="br-armor-lvl">0</span><div class="br-armor-hpbar"><div class="br-armor-hpfill"></div></div></div>
                <div id="br-backpack-chip" class="br-armor-chip"><span class="br-armor-icon">BP</span><span class="br-armor-lvl">0</span><span class="br-backpack-cap">80</span></div>
            </div>
            <div id="br-boost-widget" class="br-boost-widget">
                <div class="br-boost-head"><span>BOOST</span><span id="br-boost-value">0</span></div>
                <div class="br-boost-track">
                    <div id="br-boost-fill" class="br-boost-fill"></div>
                    <span class="br-boost-seg" style="left:25%"></span>
                    <span class="br-boost-seg" style="left:50%"></span>
                    <span class="br-boost-seg" style="left:75%"></span>
                </div>
                <div class="br-quickuse-row">
                    <span id="br-quick-heal" class="br-quick-pill">[H] MED <b>0</b></span>
                    <span id="br-quick-boost" class="br-quick-pill">[J] BOOST <b>0</b></span>
                </div>
            </div>

            <!-- interaction prompt -->
            <div id="br-prompt" class="br-prompt hidden"><span class="br-key-pill">F</span><span id="br-prompt-text">PICK UP</span></div>

            <!-- medical cast bar -->
            <div id="br-cast-bar" class="br-cast-bar hidden">
                <div id="br-cast-text" class="br-cast-text">USING BANDAGE</div>
                <div class="br-cast-track"><div id="br-cast-fill" class="br-cast-fill"></div></div>
            </div>

            <!-- notifications -->
            <div id="br-toast-stack" class="br-toast-stack"><div id="br-toast" class="br-toast hidden"></div></div>

            <!-- damage / zone feedback -->
            <div id="br-zone-vignette" class="br-zone-vignette"></div>
            <div id="br-damage-flash" class="br-damage-flash"></div>
            <div id="br-hit-direction" class="br-hit-direction"><div class="br-hit-arrow"></div></div>
            <div id="br-eliminated-banner" class="br-eliminated-banner hidden">
                <span class="br-elim-killer">HOSTILE</span><span class="br-elim-mid">ELIMINATED</span><span class="br-elim-victim">TARGET</span>
            </div>
            <div id="br-spectate-hint" class="br-spectate-hint hidden"></div>
        `;
        document.body.appendChild(root);
    }

    function buildInventoryDOM() {
        if (window.PUBGInventory && typeof window.PUBGInventory.buildDOM === 'function') {
            window.PUBGInventory.buildDOM(BR, toggleInventory);
        }
    }

    function buildBigMapDOM() {
        if (document.getElementById('br-bigmap-screen')) return;
        const modal = el('div', 'br-bigmap-screen hidden', 'br-bigmap-screen');
        modal.innerHTML = `
            <div class="br-map-head">
                <div class="br-map-title">
                    <span class="br-map-tag">TACTICAL MAP</span>
                    <span id="br-bigmap-phase" class="br-map-phase">PHASE 1</span>
                </div>
                <div class="br-map-stats">
                    <span>ALIVE <b id="br-bigmap-alive">20</b></span>
                    <span>KILLS <b id="br-bigmap-kills">0</b></span>
                </div>
                <div id="br-bigmap-hint" class="br-map-hint">[LMB] PING &bull; [RMB] CLEAR &bull; [M] CLOSE</div>
            </div>
            <div class="br-map-container">
                <canvas id="br-bigmap-canvas"></canvas>
                <div id="br-bigmap-close" class="br-map-close">CLOSE</div>
            </div>
        `;
        const close = modal.querySelector('#br-bigmap-close');
        close.addEventListener('click', () => toggleBigMap(false));
        const mapCanvas = modal.querySelector('#br-bigmap-canvas');
        if (mapCanvas) {
            mapCanvas.addEventListener('click', (e) => {
                const tf = BR.ui._bigMapTransform;
                if (!tf || !BR.active) return;
                const rect = mapCanvas.getBoundingClientRect();
                const lx = e.clientX - rect.left;
                const ly = e.clientY - rect.top;
                const wx = clamp(tf.minX + (lx - tf.ox) / tf.scale, tf.minX, tf.maxX);
                const wz = clamp(tf.minZ + (ly - tf.oy) / tf.scale, tf.minZ, tf.maxZ);
                BR.marker = { x: wx, z: wz };
                drawBigMap();
                drawCompass();
                toast('WAYPOINT MARKED', 1400);
            });
            mapCanvas.addEventListener('contextmenu', (e) => {
                e.preventDefault();
                if (BR.marker) {
                    BR.marker = null;
                    drawBigMap();
                    drawCompass();
                    toast('WAYPOINT CLEARED', 1200);
                }
            });
        }
        document.body.appendChild(modal);
    }

    /* =====================================================================
       3B. BATTLE ROYALE LOADING SCREEN (Tactical Map Preview Infiltration)
       ===================================================================== */
    function buildLoadingDOM() {
        if (document.getElementById('br-loading-screen')) return;
        const screen = el('div', 'br-loading-screen hidden', 'br-loading-screen');
        screen.innerHTML = `
            <div class="br-loading-backdrop"></div>
            <div class="br-loading-overlay"></div>
            <div class="br-loading-scanlines"></div>

            <div class="br-loading-frame" aria-hidden="true">
                <div class="br-lf-tag br-lf-tl">PHANTOM FORCES // BATTLE ROYALE</div>
                <div class="br-lf-tag br-lf-tr">TACTICAL INFILTRATION // AIR DROP</div>
                <div class="br-lf-tag br-lf-bl">LOCATION: CITY MAP // METROPOLIS SECTOR</div>
                <div class="br-lf-tag br-lf-br">20 OPERATORS // LAST SURVIVOR STANDING</div>
            </div>

            <div class="br-loading-center">
                <div class="br-loading-badge">BATTLE ROYALE</div>
                <h1 id="br-loading-map-title" class="br-loading-title">CITY MAP</h1>
                <div class="br-loading-sub">AIRSPACE CLEARED &bull; PREPARE FOR CARGO DROP</div>
                <div class="br-loading-meta">
                    <span class="br-meta-chip">20 SURVIVORS</span>
                    <span class="br-meta-chip">IRON SIGHTS DEFAULT</span>
                    <span class="br-meta-chip">SHRINKING BLUE ZONE</span>
                </div>
            </div>

            <div class="br-loading-bottom">
                <div class="br-loading-tip-box">
                    <span class="br-tip-label">INTEL</span>
                    <span id="br-loading-tip" class="br-tip-text">All looted weapons come equipped with iron sights by default. Search buildings and crates for optics and attachments.</span>
                </div>
                <div class="br-loading-bar-wrapper">
                    <div class="br-loading-bar-head">
                        <span id="br-loading-status" class="br-loading-status">CALIBRATING TACTICAL AIRSPACE...</span>
                        <span id="br-loading-pct" class="br-loading-pct">0%</span>
                    </div>
                    <div class="br-loading-track">
                        <div id="br-loading-fill" class="br-loading-fill"></div>
                    </div>
                </div>
            </div>
        `;
        document.body.appendChild(screen);
    }

    function showBRLoadingScreen() {
        buildLoadingDOM();
        const screen = document.getElementById('br-loading-screen');
        if (!screen) return;
        const backdrop = screen.querySelector('.br-loading-backdrop') || screen;
        const mapKey = 'citymap';
        const mapCfg = (window.TACTICAL_MAPS && window.TACTICAL_MAPS[mapKey]) || null;
        const imgUrl = (mapCfg && mapCfg.image) ? mapCfg.image : 'map_previews/citymap.jpg';
        backdrop.style.backgroundImage = 'url("' + imgUrl + '")';

        const titleEl = document.getElementById('br-loading-map-title');
        if (titleEl && mapCfg && mapCfg.name) titleEl.textContent = mapCfg.name.toUpperCase();

        const tips = [
            "All weapons picked up come with iron sights by default. Optics can be found in loot caches.",
            "Press [F] to jump from the cargo plane when passing over your desired drop zone.",
            "Backpacks expand your inventory capacity: Level 1 (120), Level 2 (160), Level 3 (200).",
            "The Blue Zone deals ramping damage over 6 shrinking phases. Stay inside the white safe circle.",
            "Headshots deal 1.8x damage. In Battle Royale, weapon damage is heightened for high lethality.",
            "Listen closely for footsteps, doors opening, and distant gunshots to track hostile survivors.",
            "Press [TAB] or [I] to open your Survivor Inventory and equip optics, armor, and manage backpack loot."
        ];
        const tipEl = document.getElementById('br-loading-tip');
        if (tipEl) tipEl.textContent = tips[Math.floor(Math.random() * tips.length)];

        setBRLoadingProgress(8, 'CONNECTING TO TACTICAL AIRSPACE...');
        screen.classList.remove('fade-out');
        screen.classList.remove('hidden');
        hide(document.getElementById('main-menu'));
    }

    function setBRLoadingProgress(pct, statusText) {
        const fill = document.getElementById('br-loading-fill');
        const pctEl = document.getElementById('br-loading-pct');
        const statusEl = document.getElementById('br-loading-status');
        const clamped = Math.max(0, Math.min(100, Math.round(pct)));
        if (fill) fill.style.width = clamped + '%';
        if (pctEl) pctEl.textContent = clamped + '%';
        if (statusEl && statusText) statusEl.textContent = statusText;
    }

    function hideBRLoadingScreen(onComplete) {
        const screen = document.getElementById('br-loading-screen');
        if (!screen || screen.classList.contains('hidden')) {
            if (onComplete) onComplete();
            return;
        }
        screen.classList.add('fade-out');
        setTimeout(() => {
            hide(screen);
            screen.classList.remove('fade-out');
            if (onComplete) onComplete();
        }, 380);
    }

    /* =====================================================================
       4. GAME MODE SELECTION
       ===================================================================== */
    const VALID_MODES = ['STANDARD', 'GUN_GAME', 'BATTLE_ROYALE'];

    function setGameMode(mode, opts = {}) {
        const normMode = VALID_MODES.includes(mode) ? mode : 'STANDARD';
        const skipMapLoad = Boolean(opts && opts.skipMapLoad);
        if (typeof window !== 'undefined') window.currentGameMode = normMode;
        BR.enabled = (normMode === 'BATTLE_ROYALE');
        if (typeof window !== 'undefined' && window.GunGame) {
            window.GunGame.enabled = (normMode === 'GUN_GAME');
            if (!window.GunGame.enabled) window.GunGame.active = false;
            if (typeof window.GunGame.syncBodyClass === 'function') window.GunGame.syncBodyClass();
        }

        if (BR.enabled) {
            if (!skipMapLoad && window.loadMap && window.currentMapKey !== 'citymap') window.loadMap('citymap');
        } else {
            // City Map is not available in Standard/Gun Game mode; fallback to Downtown City
            if (!skipMapLoad && (window.currentMapKey === 'citymap' || (window.TACTICAL_MAPS && !window.TACTICAL_MAPS[window.currentMapKey]?.standardAllowed))) {
                if (window.loadMap) window.loadMap('city_1');
            }
        }
        if (typeof window !== 'undefined') {
            window.playerHasDeployed = false;
        }
        try { localStorage.setItem('pf_game_mode', normMode); } catch (e) {}
        try { document.body.classList.toggle('br-mode-selected', BR.enabled); } catch (e) {}
        if (typeof window !== 'undefined' && typeof window.updateMatchStatusHUD === 'function') {
            window.updateMatchStatusHUD();
        }
    }

    function initModeSelector() {
        let saved = 'STANDARD';
        try { saved = localStorage.getItem('pf_game_mode') || 'STANDARD'; } catch (e) {}
        setGameMode(saved);
    }

    /* =====================================================================
       5. MATCH LIFECYCLE
       ===================================================================== */
    function setBodyBRMode(on) {
        try { document.body.classList.toggle('br-mode', !!on); } catch (e) {}
    }

    function resetPlayerForMatch() {
        const bridge = window.BRBridge;
        BR.player.health = 100;
        BR.player.boostMeter = 0;
        BR.player.boostSpeedMult = 1;
        BR.player.helmet = null;
        BR.player.vest = null;
        BR.player.backpackLevel = 0;
        BR.player.capacity = 80;
        BR.player.usedWeight = 0;
        BR.player.items = {};
        BR.player.attachments = {};
        BR.playerKills = 0;
        BR.damageDealt = 0;
        BR.placement = 0;
        BR.stats = { survivalTime: 0, damageTaken: 0, looted: 0, shots: 0 };

        // Strip the host game loadout back to melee only and clear utilities.
        if (bridge) {
            try {
                if (bridge.spawnedSlots) {
                    bridge.spawnedSlots.primary = null;
                    bridge.spawnedSlots.secondary = null;
                    if (!bridge.spawnedSlots.melee) {
                        bridge.spawnedSlots.melee = { key: window.selectedMeleeKey || 'bayonet', clip: 0, reserve: 0, fireModeIndex: 0 };
                    } else {
                        bridge.spawnedSlots.melee.clip = 0;
                        bridge.spawnedSlots.melee.reserve = 0;
                    }
                }
                if (window.equipSlot) window.equipSlot('melee', true);
                if (bridge.utilityCounts) {
                    for (const k of Object.keys(bridge.utilityCounts)) bridge.utilityCounts[k] = 0;
                }
                if (bridge.updateUtilityHUD) bridge.updateUtilityHUD();
                window.health = 100;
                window.isDead = false;
                window.ammoClip = 0;
                window.ammoReserve = 0;
                if (bridge.updateHealthHUD) bridge.updateHealthHUD();
                if (bridge.updateAmmoHUD) bridge.updateAmmoHUD();
            } catch (e) { console.warn('[BR] loadout reset failed', e); }
        }
    }

    function bestEffort(fnName, api, arg) {
        try {
            const m = moduleApi(api);
            if (m && typeof m[fnName] === 'function') return m[fnName](arg);
        } catch (e) { console.warn('[BR] ' + api + '.' + fnName + ' failed', e); }
        return null;
    }

    function startMatch(opts = {}) {
        if (!BR.enabled) return;
        if (BR.active && BR.state !== 'ENDED' && BR.state !== 'IDLE' && BR.state !== 'LOADING') {
            // Already in a match: ignore duplicate deploy calls.
            return;
        }
        console.log('[BR] Match starting...');
        BR.active = true;
        BR.state = 'LOADING';
        BR.fillBots = (opts && opts.fillBots !== undefined) ? Boolean(opts.fillBots) : true;
        BR.hadHumanOpponents = Boolean(window.MP && window.MP.remotes && window.MP.remotes.size > 0);
        window.playerHasDeployed = true;
        const baseHud = document.getElementById('hud');
        if (baseHud) baseHud.classList.remove('hidden');

        hide(document.getElementById('br-inventory-screen'));
        hide(document.getElementById('br-bigmap-screen'));
        hide(document.getElementById('br-victory-modal'));
        hide(document.getElementById('br-gameover-modal'));

        showBRLoadingScreen();

        if (opts && opts.instant) {
            _runMatchStartSync(opts);
            return;
        }

        const nextTick = (fn) => new Promise(resolve => {
            requestAnimationFrame(() => {
                setTimeout(() => {
                    try { if (fn) fn(); } catch (e) { console.error('[BR] loading step error:', e); }
                    resolve();
                }, 8);
            });
        });

        (async () => {
            setBRLoadingProgress(18, 'INITIALIZING TACTICAL MAP & BOUNDS...');
            await nextTick(() => {
                destroyMatchEntities();
                resetPlayerForMatch();
            });

            // Ensure citymap is requested if not already loading or loaded
            if (window.currentMapKey !== 'citymap') {
                if (typeof window.loadMap === 'function') window.loadMap('citymap');
            }

            // If map is still streaming in, wait for it
            if (window.currentMapKey !== 'citymap' || window.mapLoadingInProgress || !window.mapReady) {
                setBRLoadingProgress(32, 'STREAMING MAP GEOMETRY & COLLIDERS...');
                let waited = 0;
                while ((window.currentMapKey !== 'citymap' || window.mapLoadingInProgress || !window.mapReady) && waited < 600) {
                    await new Promise(r => setTimeout(r, 100));
                    waited++;
                }
            }

            // Once the map is fully loaded, recompute bounds & collidable objects
            await nextTick(() => {
                refreshMapData();
            });

            setBRLoadingProgress(48, 'DISTRIBUTING WORLD LOOT & SIGHTS...');
            await nextTick(() => {
                bestEffort('onMatchStart', 'BRLoot', BR);
        if (window.CaseSystem && typeof window.CaseSystem.onMatchStart === 'function') {
            try { window.CaseSystem.onMatchStart(); } catch (e) {}
        }
            });

            if (BR.fillBots !== false) {
                setBRLoadingProgress(76, 'INFILTRATING 20 SURVIVOR COMBATANTS...');
                await nextTick(() => {
                    bestEffort('onMatchStart', 'BRBots', BR);
                });
            } else {
                setBRLoadingProgress(76, 'INITIALIZING PVP SURVIVOR DROP (NO AI BOTS)...');
                BR.bots.list = [];
                BR.bots.alive = 0;
            }

            setBRLoadingProgress(94, 'CALIBRATING AIR CORRIDOR & BLUE ZONE...');
            await nextTick(() => {
                initZone(opts.zoneData);
                resetAirdrops();
                scheduleAerialCapture();
            });

            setBRLoadingProgress(100, 'AIRBORNE CONFIRMED — PREPARE TO JUMP');
            await new Promise(r => setTimeout(r, 40));

            BR.matchStartTime = now();
            const remoteCount = (window.MP && window.MP.remotes) ? window.MP.remotes.size : 0;
            BR.totalPlayers = (BR.fillBots === false) ? Math.max(1, 1 + remoteCount) : (opts.totalPlayers || 20);
            BR.placement = 0;
            BR.playerKills = 0;
            BR.damageDealt = 0;
            BR.ui.inventoryOpen = false;
            BR.ui.bigMapOpen = false;
            BR.ui.pauseOpen = false;
            BR.cast = null;

            // Activate Cargo Plane Flight Phase (synchronized in multiplayer if provided)
            beginPlanePhase(opts.flightData);

            setBodyBRMode(true);
            const hud = document.getElementById('br-hud-root');
            show(hud);
            showFlightHUD(true);
            toast('CARGO PLANE INBOUND - PRESS [F], [SPACE] OR [CLICK] TO JUMP', 3800);
            audio('plane_loop');
            try { if (window.BRAudio && window.BRAudio.init) window.BRAudio.init(); } catch (e) {}
            recomputeAlive();
            updateHUD(true);
            BR.intentDeploy = false;
            console.log('[BR] Match started: cargo plane active, ' + BR.aliveCount + ' survivors airborne.');

            hideBRLoadingScreen(() => {
                const bHud = document.getElementById('hud');
                if (bHud) bHud.classList.remove('hidden');
                if (window.controls && typeof window.controls.lock === 'function') {
                    try { window.controls.lock(); } catch (e) {}
                }
                applyFlightCamera();
            });
        })();
    }

    function _runMatchStartSync(opts = {}) {
        destroyMatchEntities();
        refreshMapData();
        scheduleAerialCapture();

        BR.active = true;
        BR.fillBots = (opts && opts.fillBots !== undefined) ? Boolean(opts.fillBots) : true;
        BR.hadHumanOpponents = Boolean(window.MP && window.MP.remotes && window.MP.remotes.size > 0);
        window.playerHasDeployed = true;
        const bHud = document.getElementById('hud');
        if (bHud) bHud.classList.remove('hidden');
        BR.matchStartTime = now();
        const syncRemoteCount = (window.MP && window.MP.remotes) ? window.MP.remotes.size : 0;
        BR.totalPlayers = (BR.fillBots === false) ? Math.max(1, 1 + syncRemoteCount) : (opts.totalPlayers || 20);
        BR.placement = 0;
        BR.playerKills = 0;
        BR.damageDealt = 0;
        BR.ui.inventoryOpen = false;
        BR.ui.bigMapOpen = false;
        BR.ui.pauseOpen = false;
        BR.cast = null;

        resetPlayerForMatch();
        bestEffort('onMatchStart', 'BRLoot', BR);
        if (window.CaseSystem && typeof window.CaseSystem.onMatchStart === 'function') {
            try { window.CaseSystem.onMatchStart(); } catch (e) {}
        }
        if (BR.fillBots !== false) {
            bestEffort('onMatchStart', 'BRBots', BR);
        } else {
            BR.bots.list = [];
            BR.bots.alive = 0;
        }
        initZone(opts.zoneData);
        resetAirdrops();
        beginPlanePhase(opts.flightData);

        setBodyBRMode(true);
        // Ensure standard deathmatch bots are silenced & hidden in BR mode
        if (window.bots && Array.isArray(window.bots)) {
            window.bots.forEach(b => {
                if (b && !b.brMode && !b.isRemote) {
                    if (b.mesh) b.mesh.visible = false;
                    if (b.hpGroup) b.hpGroup.visible = false;
                }
            });
        }
        const hud = document.getElementById('br-hud-root');
        show(hud);
        showFlightHUD(true);
        toast('CARGO PLANE INBOUND - PRESS [F], [SPACE] OR [CLICK] TO JUMP', 3800);
        audio('plane_loop');
        try { if (window.BRAudio && window.BRAudio.init) window.BRAudio.init(); } catch (e) {}
        recomputeAlive();
        updateHUD(true);
        BR.intentDeploy = false;
        hideBRLoadingScreen();
    }

    function destroyMatchEntities() {
        stopFlightLoops();
        bestEffort('onMatchEnd', 'BRLoot', BR);
        bestEffort('onMatchEnd', 'BRBots', BR);
        // plane
        if (BR.plane.mesh && window.scene) { window.scene.remove(BR.plane.mesh); }
        BR.plane.mesh = null;
        BR.plane.active = false;
        // zone mesh stays cached but hidden
        if (BR.zone.mesh) BR.zone.mesh.visible = false;
        if (BR.zone.ring) BR.zone.ring.visible = false;
        // airdrops
        BR.airdrops.forEach(a => removeAirdrop(a));
        BR.airdrops.length = 0;
        BR.marker = null;
        BR.gunshotBlips = [];
        BR.lastKiller = null;
        if (BR.spectate) { BR.spectate.active = false; BR.spectate.targetIdx = 0; }
        // clear any leftover death crates / loot is handled by BRLoot.onMatchEnd
        BR.loot.items = [];
        BR.loot.crates = [];
        BR.loot.nearby = [];
        BR.bots.list = [];
        BR.bots.alive = 0;
    }

    function cleanupMatchUI() {
        removePlayerChute();
        hide(document.getElementById('br-hud-root'));
        hide(document.getElementById('br-loading-screen'));
        hide(document.getElementById('br-inventory-screen'));
        hide(document.getElementById('br-bigmap-screen'));
        hide(document.getElementById('br-victory-modal'));
        hide(document.getElementById('br-gameover-modal'));
        hide(document.getElementById('br-flight-hud'));
        hide(document.getElementById('br-prompt'));
        hide(document.getElementById('br-cast-bar'));
        hide(document.getElementById('br-eliminated-banner'));
        hide(document.getElementById('br-spectate-hint'));
        setBodyBRMode(false);
        showFlightHUD(false);
        musicLoopsOff();
    }

    function musicLoopsOff() {
        ['plane_loop', 'wind_loop', 'chute_loop', 'zone_hum'].forEach(n => { try { window.BRAudio && window.BRAudio.stop && window.BRAudio.stop(n); } catch (e) {} });
    }
    function stopFlightLoops() {
        ['plane_loop', 'wind_loop', 'chute_loop'].forEach(n => { try { window.BRAudio && window.BRAudio.stop && window.BRAudio.stop(n); } catch (e) {} });
    }

    function teardownForTransition() {
        BR.active = false;
        BR.state = 'IDLE';
        BR.parachuting.active = false;
        BR.marker = null;
        BR.gunshotBlips = [];
        BR.lastKiller = null;
        if (BR.spectate) BR.spectate.active = false;
        destroyMatchEntities();
        cleanupMatchUI();
        try { if (window.BRTest) window.BRTest._resetRuntime(); } catch (e) {}
        try {
            if (window.isDead) { window.isDead = false; window.health = 100; }
            window.playerHasDeployed = false;
            if (window.BRBridge && window.BRBridge.gunGroup) {
                window.BRBridge.gunGroup.visible = false;
            }
        } catch (e) {}
    }

    function quitToMenu() {
        BR.active = false;
        BR.state = 'IDLE';
        BR.parachuting.active = false;
        BR.marker = null;
        BR.gunshotBlips = [];
        BR.lastKiller = null;
        if (BR.spectate) BR.spectate.active = false;
        destroyMatchEntities();
        cleanupMatchUI();
        if (window.CaseSystem && typeof window.CaseSystem.expireTrialSkins === 'function') {
            try { window.CaseSystem.expireTrialSkins(true); } catch (e) {}
        }
        try { if (window.BRTest) window.BRTest._resetRuntime(); } catch (e) {}
        // Make sure the player can deploy again from a clean state.
        try {
            if (window.isDead) { window.isDead = false; window.health = 100; }
            if (window.controls) window.controls.unlock();
            window.playerHasDeployed = false;
            if (window.controls && window.controls.getObject()) {
                window.controls.getObject().position.set(0, -999, 0);
            }
            if (window.BRBridge && window.BRBridge.gunGroup) {
                window.BRBridge.gunGroup.visible = false;
            }
        } catch (e) {}
        if (document.getElementById('hud')) document.getElementById('hud').classList.add('hidden');
        try { window.UIStore?.setScreen('menu'); } catch (e) {}
        console.log('[BR] Returned to menu.');
    }

    function restartMatch() {
        BR.active = false;
        BR.state = 'IDLE';
        destroyMatchEntities();
        cleanupMatchUI();
        const bridge = window.BRBridge;
        if (bridge && typeof bridge.triggerRespawn === 'function') {
            BR.intentDeploy = true;
            try { bridge.triggerRespawn(); } catch (e) { console.error('[BR] restart failed', e); BR.intentDeploy = true; startMatch(); }
        } else {
            startMatch();
        }
    }

    /* =====================================================================
       6. CARGO PLANE / FREEFALL / PARACHUTE
       ===================================================================== */
    const PLANE_ALTITUDE = 240; // 1.5x higher for jumping (was 160)
    const PLANE_SPEED = 43;
    const FREEFALL_TERMINAL = 42;
    const PARACHUTE_SPEED = 7.6;

    const _flightDir = new Vector3();
    const _flightFwd = new Vector3();
    const _flightRight = new Vector3();
    const _flightTmp = new Vector3();
    const _flightEuler = new THREE.Euler(0, 0, 0, 'YXZ');

    function buildPlaneMesh() {
        const group = new THREE.Group();
        const hull = new THREE.MeshStandardMaterial({ color: 0x39455a, roughness: 0.55, metalness: 0.35 });
        const dark = new THREE.MeshStandardMaterial({ color: 0x212a3a, roughness: 0.7, metalness: 0.25 });
        const glass = new THREE.MeshStandardMaterial({ color: 0x9fd4ff, roughness: 0.1, metalness: 0.4, transparent: true, opacity: 0.7 });
        const fuselage = new THREE.Mesh(new THREE.BoxGeometry(3.0, 3.0, 17), hull);
        group.add(fuselage);
        const nose = new THREE.Mesh(new THREE.ConeGeometry(1.55, 4.4, 8), hull);
        nose.rotation.x = -Math.PI / 2;
        nose.position.set(0, 0.2, -10.4);
        group.add(nose);
        const cockpit = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.1, 1.6), glass);
        cockpit.position.set(0, 1.15, -9.2);
        group.add(cockpit);
        const wing = new THREE.Mesh(new THREE.BoxGeometry(28, 0.42, 4.2), hull);
        wing.position.set(0, 0.35, -0.6);
        group.add(wing);
        const wingStripe = new THREE.Mesh(new THREE.BoxGeometry(28.2, 0.05, 0.55), dark);
        wingStripe.position.set(0, 0.58, -0.6);
        group.add(wingStripe);
        const tailWing = new THREE.Mesh(new THREE.BoxGeometry(11, 0.3, 3.0), hull);
        tailWing.position.set(0, 0.5, 7.3);
        group.add(tailWing);
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.4, 3.2), hull);
        fin.position.set(0, 2.3, 7.6);
        group.add(fin);
        for (const side of [-1, 1]) {
            const engine = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.8, 3.2, 10), dark);
            engine.rotation.x = Math.PI / 2;
            engine.position.set(side * 5.6, -0.55, 1.4);
            group.add(engine);
            const prop = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.4, 0.12), dark);
            prop.position.set(side * 5.6, -0.55, -0.3);
            group.add(prop);
        }
        group.traverse(o => { if (o.isMesh) o.frustumCulled = false; });
        return group;
    }

    function beginPlanePhase(flightData) {
        const bounds = BR.map.bounds;
        const ang = (flightData && typeof flightData.ang === 'number') ? flightData.ang : (Math.random() * Math.PI * 2);
        _flightDir.set(Math.cos(ang), 0, Math.sin(ang)).normalize();
        // Offset the flight line from the map centre a little so drops spread out.
        const perp = new Vector3(-_flightDir.z, 0, _flightDir.x);
        const offset = (flightData && typeof flightData.offset === 'number') ? flightData.offset : ((Math.random() - 0.5) * 120);
        const cx = BR.map.center.x + perp.x * offset;
        const cz = BR.map.center.y + perp.z * offset;
        const halfSpan = Math.max(bounds.maxX - bounds.minX, bounds.maxZ - bounds.minZ) / 2 + 170;
        BR.plane.start.set(cx - _flightDir.x * halfSpan, PLANE_ALTITUDE, cz - _flightDir.z * halfSpan);
        BR.plane.end.set(cx + _flightDir.x * halfSpan, PLANE_ALTITUDE, cz + _flightDir.z * halfSpan);
        BR.plane.direction.copy(_flightDir);
        BR.plane.position.copy(BR.plane.start);
        BR.plane.speed = PLANE_SPEED;
        BR.plane.duration = BR.plane.start.distanceTo(BR.plane.end) / PLANE_SPEED;
        BR.plane.progress = 0;
        BR.plane.startedAt = now();
        BR.plane.active = true;

        if (!BR.plane.mesh) { BR.plane.mesh = buildPlaneMesh(); window.scene.add(BR.plane.mesh); }
        BR.plane.mesh.visible = true;
        syncPlaneMesh();

        BR.flight.active = true;
        BR.flight.phase = 'PLANE';
        BR.flight.chuteDeployed = false;
        BR.flight.startedAt = now();
        BR.state = 'PLANE';
        BR.parachuting.active = true;
        BR.parachuting.deployed = false;

        // Face the player along the flight path; mouse look still works.
        const bridge = window.BRBridge;
        if (bridge) {
            bridge.baseYaw = Math.atan2(-_flightDir.x, -_flightDir.z);
            bridge.basePitch = -0.06;
        }
        if (bridge && bridge.gunGroup) bridge.gunGroup.visible = false;
        applyFlightCamera();
    }

    function syncPlaneMesh() {
        if (!BR.plane.mesh) return;
        BR.plane.mesh.position.copy(BR.plane.position);
        BR.plane.mesh.rotation.y = Math.atan2(-BR.plane.direction.x, -BR.plane.direction.z);
    }

    function applyFlightCamera() {
        const bridge = window.BRBridge;
        if (!bridge || !window.controls) return;
        const yawObj = window.controls.getObject();
        const baseYaw = bridge.baseYaw, basePitch = bridge.basePitch;
        if (BR.flight.phase === 'PLANE') {
            // Cinematic chase framing: behind, above and slightly right of the cargo plane.
            const rightX = -BR.plane.direction.z, rightZ = BR.plane.direction.x;
            _flightTmp.copy(BR.plane.position)
                .addScaledVector(BR.plane.direction, -30)
                .addScaledVector(new Vector3(rightX, 0, rightZ), 9);
            _flightTmp.y += 9;
            yawObj.position.copy(_flightTmp);
        }
        yawObj.rotation.y = baseYaw;
        if (window.controls.pitchObject) window.controls.pitchObject.rotation.x = clamp(basePitch, -1.45, 1.45);
    }

    function isPlayerInFlight() {
        return !!(BR.active && BR.flight.active && (BR.state === 'PLANE' || BR.state === 'FREEFALL' || BR.state === 'PARACHUTE'));
    }

    function jumpFromPlane() {
        if (BR.state !== 'PLANE') return false;
        if (window.controls && !window.controls.isLocked) {
            try { window.controls.lock(); } catch (e) {}
        }
        BR.state = 'FREEFALL';
        BR.flight.phase = 'FREEFALL';
        BR.flight.startedAt = now();
        BR.flight.chuteDeployed = false;
        const bridge = window.BRBridge;
        if (!bridge || !window.controls) return false;
        const yawObj = window.controls.getObject();
        yawObj.position.copy(BR.plane.position);
        yawObj.position.y -= 3.5;
        yawObj.position.addScaledVector(BR.plane.direction, -6);
        BR.flight._jumpStartY = yawObj.position.y;
        BR.flight._airbornePeakY = yawObj.position.y;
        BR.flight.altitude = Math.max(0, yawObj.position.y - playerGroundHeightAt(yawObj.position.x, yawObj.position.z, yawObj.position.y));
        _flightDir.copy(BR.plane.direction);
        BR.flight.velocity.set(_flightDir.x * 20, -14, _flightDir.z * 20);
        stopFlightLoops();
        audio('wind_loop');
        toast('FREEFALL - LOOK DOWN TO DIVE FASTER', 2600);
        return true;
    }

    let playerChuteMesh = null;
    let _chuteBank = 0;
    let _chutePitch = 0;

    function buildPlayerChute() {
        if (!window.controls || playerChuteMesh) return;
        const yawObj = window.controls.getObject();
        const group = new THREE.Group();

        // Authentic ram-air tactical rectangular airfoil canopy
        const orangeMat = new THREE.MeshStandardMaterial({
            color: 0xf97316, roughness: 0.65, metalness: 0.1, side: THREE.DoubleSide, emissive: 0xc2410c, emissiveIntensity: 0.25
        });
        const darkMat = new THREE.MeshStandardMaterial({
            color: 0x1e293b, roughness: 0.8, metalness: 0.2, side: THREE.DoubleSide
        });
        const whiteMat = new THREE.MeshStandardMaterial({
            color: 0xf8fafc, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide
        });

        // 7 arched ram-air cells spanning 6.2 meters
        const numCells = 7;
        const totalSpan = 6.2;
        const chord = 2.5; // front to back
        const cellW = totalSpan / numCells;
        // Elevated canopy further away from player POV (7.6m overhead instead of 3.2m)
        const CHUTE_BASE_Y = 7.6;

        for (let i = 0; i < numCells; i++) {
            const cx = -totalSpan / 2 + cellW * (i + 0.5);
            // Parabolic arch: higher in the middle, curving down at wing tips
            const archY = CHUTE_BASE_Y - Math.pow(cx / (totalSpan * 0.55), 2) * 0.65;
            const mat = (i === 0 || i === numCells - 1) ? darkMat : (i % 2 === 1 ? orangeMat : whiteMat);
            const cellGeom = new THREE.BoxGeometry(cellW * 0.94, 0.22, chord);
            const cellMesh = new THREE.Mesh(cellGeom, mat);
            cellMesh.position.set(cx, archY, 0);
            // Angle cells slightly along the arch curve
            cellMesh.rotation.z = -(cx / (totalSpan * 0.5)) * 0.18;
            group.add(cellMesh);

            // Front intake air scoop
            const intakeGeom = new THREE.BoxGeometry(cellW * 0.88, 0.12, 0.15);
            const intakeMesh = new THREE.Mesh(intakeGeom, darkMat);
            intakeMesh.position.set(cx, archY - 0.04, -chord * 0.48);
            group.add(intakeMesh);
        }

        // Braided high-tensile suspension lines converging to left & right harness risers
        const lineMat = new THREE.LineBasicMaterial({ color: 0xe2e8f0, transparent: true, opacity: 0.65 });
        const leftRiser = new THREE.Vector3(-0.45, 0.4, 0);
        const rightRiser = new THREE.Vector3(0.45, 0.4, 0);

        // Attachment points across the canopy (leading and trailing edges)
        const lineCols = [-2.8, -1.8, -0.9, 0, 0.9, 1.8, 2.8];
        for (let i = 0; i < lineCols.length; i++) {
            const lx = lineCols[i];
            const ly = CHUTE_BASE_Y - Math.pow(lx / (totalSpan * 0.55), 2) * 0.65 - 0.1;
            const riser = lx < 0 ? leftRiser : (lx > 0 ? rightRiser : (i % 2 === 0 ? leftRiser : rightRiser));

            // Leading line
            const geo1 = new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(lx, ly, -chord * 0.45), riser
            ]);
            group.add(new THREE.Line(geo1, lineMat));

            // Trailing line
            const geo2 = new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(lx, ly, chord * 0.45), riser
            ]);
            group.add(new THREE.Line(geo2, lineMat));
        }

        // Pilot drogue chute trailing behind
        const drogue = new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.45, 8, 1, true), orangeMat);
        drogue.rotation.x = Math.PI / 2;
        drogue.position.set(0, CHUTE_BASE_Y + 0.25, chord * 0.75 + 0.6);
        group.add(drogue);
        const drogueLine = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, CHUTE_BASE_Y, chord * 0.45), new THREE.Vector3(0, CHUTE_BASE_Y + 0.25, chord * 0.75 + 0.4)]),
            lineMat
        );
        group.add(drogueLine);

        group.traverse(o => { o.frustumCulled = false; });
        yawObj.add(group);
        playerChuteMesh = group;
        _chuteBank = 0;
        _chutePitch = 0;
    }

    function removePlayerChute() {
        if (!playerChuteMesh) return;
        if (playerChuteMesh.parent) playerChuteMesh.parent.remove(playerChuteMesh);
        playerChuteMesh.traverse(o => { if (o.geometry) o.geometry.dispose(); });
        playerChuteMesh = null;
        if (window.camera) {
            window.camera.position.set(0, 0, 0);
            window.camera.rotation.x = 0;
        }
    }

    const MIN_FREEFALL_DROP_FOR_CHUTE = 14.0; // meters fallen after jumping from plane before manual chute deploy (slightly reduced from 18.0)
    const MIN_PLAYING_FALL_FOR_CHUTE = 7.5;   // meters fallen while airborne in PLAYING before redeploy prompt (slightly reduced from 10.0)

    function deployParachute(forceAuto) {
        if (BR.state !== 'FREEFALL' && BR.state !== 'PLAYING') return false;
        if (!forceAuto && BR.state === 'FREEFALL') {
            const yawObj = window.controls ? window.controls.getObject() : null;
            const startY = (BR.flight && typeof BR.flight._jumpStartY === 'number') ? BR.flight._jumpStartY : PLANE_ALTITUDE;
            const fallen = yawObj ? (startY - yawObj.position.y) : MIN_FREEFALL_DROP_FOR_CHUTE;
            const gy = yawObj ? playerGroundHeightAt(yawObj.position.x, yawObj.position.z, yawObj.position.y) : 0;
            const alt = yawObj ? (yawObj.position.y - gy) : 999;
            if (fallen < MIN_FREEFALL_DROP_FOR_CHUTE && alt > 90) {
                return false;
            }
        }
        if (window.controls && !window.controls.isLocked && !BR.ui.pauseOpen && !BR.ui.inventoryOpen && !BR.ui.bigMapOpen) {
            try { window.controls.lock(); } catch (e) {}
        }
        BR.state = 'PARACHUTE';
        BR.flight.active = true;
        BR.flight.phase = 'PARACHUTE';
        BR.flight.chuteDeployed = true;
        BR.flight.chuteDeployTime = now();
        BR.flight.velocity.y = 0;
        BR.parachuting.active = true;
        BR.parachuting.deployed = true;
        if (window.BRBridge && window.BRBridge.gunGroup) window.BRBridge.gunGroup.visible = false;
        buildPlayerChute();
        try { window.BRAudio && window.BRAudio.stop && window.BRAudio.stop('wind_loop'); } catch (e) {}
        audio('chute_open');
        audio('chute_loop');
        showFlightHUD(true);
        toast('PARACHUTE DEPLOYED - STEER WITH WASD', 2800);
        return true;
    }

    function cutParachute() {
        return false;
    }

    function canManualDeployParachute() {
        if (!BR.active) return false;
        if (BR.state !== 'PLAYING') return false;
        const bridge = window.BRBridge;
        const isGrounded = (bridge && bridge.isGrounded !== undefined) ? bridge.isGrounded : window.isGrounded;
        if (isGrounded) return false;
        const yawObj = window.controls ? window.controls.getObject() : null;
        if (!yawObj) return false;
        const peakY = (BR.flight && typeof BR.flight._airbornePeakY === 'number') ? BR.flight._airbornePeakY : yawObj.position.y;
        const fallenDist = peakY - yawObj.position.y;
        if (fallenDist < MIN_PLAYING_FALL_FOR_CHUTE) return false;
        const gy = playerGroundHeightAt(yawObj.position.x, yawObj.position.z, yawObj.position.y);
        const altitude = yawObj.position.y - gy;
        const vy = (window.velocity && typeof window.velocity.y === 'number') ? window.velocity.y : (BR.flight ? BR.flight.velocity.y : 0);
        return altitude > 6.0 && vy < -6.5;
    }

    function deployManualParachute() {
        if (!canManualDeployParachute()) return false;
        BR.state = 'PARACHUTE';
        BR.flight.active = true;
        BR.flight.phase = 'PARACHUTE';
        BR.flight.chuteDeployed = true;
        BR.flight.chuteDeployTime = now();
        BR.parachuting.active = true;
        BR.parachuting.deployed = true;
        if (window.BRBridge && window.BRBridge.gunGroup) window.BRBridge.gunGroup.visible = false;
        const yawObj = window.controls.getObject();
        const bridge = window.BRBridge;
        const yaw = bridge ? bridge.baseYaw : (yawObj ? yawObj.rotation.y : 0);
        const fwdX = -Math.sin(yaw);
        const fwdZ = -Math.cos(yaw);
        const curVx = (window.velocity && window.velocity.x) || 0;
        const curVz = (window.velocity && window.velocity.z) || 0;
        const curSpd = Math.hypot(curVx, curVz);
        const hSpd = Math.max(9, Math.min(18, curSpd));
        BR.flight.velocity.set(fwdX * hSpd, 0, fwdZ * hSpd);
        if (window.velocity) window.velocity.set(0, 0, 0);
        buildPlayerChute();
        audio('chute_open');
        audio('chute_loop');
        showFlightHUD(true);
        toast('PARACHUTE DEPLOYED - STEER WITH WASD', 2800);
        return true;
    }
    BR.canManualDeployParachute = canManualDeployParachute;
    BR.deployManualParachute = deployManualParachute;
    BR.tryDeployManualParachute = function () {
        if (canManualDeployParachute()) return deployManualParachute();
        return false;
    };

    function landFromFlight() {
        const bridge = window.BRBridge;
        const yawObj = window.controls.getObject();
        const groundY = playerGroundHeightAt(yawObj.position.x, yawObj.position.z, yawObj.position.y);
        yawObj.position.y = groundY + 1.6;
        BR.flight._airbornePeakY = yawObj.position.y;
        removePlayerChute();
        BR.flight.active = false;
        BR.flight.phase = 'LANDED';
        BR.flight.chuteDeployed = false;
        BR.parachuting.active = false;
        BR.parachuting.deployed = false;
        BR.state = 'PLAYING';
        BR.plane.active = false;
        if (BR.plane.mesh) BR.plane.mesh.visible = false;
        try {
            window.velocity && window.velocity.set(0, 0, 0);
            if (bridge) {
                bridge.basePitch = 0;
                if (bridge.gunGroup) bridge.gunGroup.visible = true;
            }
        } catch (e) {}
        stopFlightLoops();
        if (window.camera) {
            window.camera.position.set(0, 0, 0);
            window.camera.rotation.x = 0;
        }
        audio('land');
        if (window.playLandingSound) { try { window.playLandingSound(); } catch (e) {} }
        showFlightHUD(false);
        toast('TOUCHDOWN - LOOT UP AND GET TO THE ZONE', 3200);
        updateHUD(true);
    }

    function updatePlayerFlight(delta) {
        if (!BR.flight.active || !window.controls) return;
        if (BR.ui.pauseOpen) return; // ESC pause freezes the drop as well
        const bridge = window.BRBridge;
        const yawObj = window.controls.getObject();
        const dt = Math.min(delta, 0.1);

        if (BR.state === 'PLANE') {
            const elapsed = (now() - BR.plane.startedAt) / 1000;
            const t = clamp(elapsed / BR.plane.duration, 0, 1);
            BR.plane.progress = t;
            BR.plane.position.lerpVectors(BR.plane.start, BR.plane.end, t);
            syncPlaneMesh();
            applyFlightCamera();
            if (t >= 0.985) jumpFromPlane();
            return;
        }

        // Freefall / parachute share steering.
        const yaw = bridge ? bridge.baseYaw : 0;
        const pitch = bridge ? bridge.basePitch : 0;
        _flightFwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
        _flightRight.set(Math.cos(yaw), 0, -Math.sin(yaw));

        let steerX = 0, steerZ = 0;
        let forwardInput = 0;
        let rightInput = 0;
        if (window.moveState) {
            forwardInput = Number(!!window.moveState.forward) - Number(!!window.moveState.backward);
            rightInput = Number(!!window.moveState.right) - Number(!!window.moveState.left);
            steerX = _flightFwd.x * forwardInput + _flightRight.x * rightInput;
            steerZ = _flightFwd.z * forwardInput + _flightRight.z * rightInput;
            const len = Math.hypot(steerX, steerZ);
            if (len > 1) { steerX /= len; steerZ /= len; }
        }

        let groundY = playerGroundHeightAt(yawObj.position.x, yawObj.position.z, yawObj.position.y);

        if (BR.state === 'FREEFALL') {
            // Pitch down = dive faster (PUBG-style). Pitch up = glide slower.
            const dive = clamp(-pitch * 1.35, -0.5, 1);
            const targetVy = -FREEFALL_TERMINAL * (0.62 + 0.55 * dive);
            BR.flight.velocity.y = lerp(BR.flight.velocity.y, clamp(targetVy, -62, -20), dt * 2.2);
            BR.flight.velocity.x = lerp(BR.flight.velocity.x, steerX * 26, dt * 1.6);
            BR.flight.velocity.z = lerp(BR.flight.velocity.z, steerZ * 26, dt * 1.6);
            moveFlightHorizontally(yawObj, BR.flight.velocity.x * dt, BR.flight.velocity.z * dt);
            groundY = playerGroundHeightAt(yawObj.position.x, yawObj.position.z, yawObj.position.y);
            const nextFreefallY = yawObj.position.y + BR.flight.velocity.y * dt;
            if (nextFreefallY - groundY <= 1.68) {
                yawObj.position.y = groundY + 1.6;
                landFromFlight();
                return;
            }
            yawObj.position.y = nextFreefallY;
            BR.flight.altitude = Math.max(0, groundY ? yawObj.position.y - groundY : yawObj.position.y);
            if (BR.flight.altitude <= 85) deployParachute(true);
        } else if (BR.state === 'PARACHUTE') {
            // Enhanced Parachute Flight Physics:
            // W = dive glide (17.5 m/s h-speed, -9.2 m/s descent)
            // S = flare braking (4.5 m/s h-speed, -3.8 m/s descent)
            // Neutral = standard glide (11.5 m/s h-speed, -5.6 m/s descent)
            let targetSpeed = 11.5;
            let targetVy = -PARACHUTE_SPEED;
            let targetPitch = 0;
            let targetBank = 0;

            if (forwardInput > 0) {
                targetSpeed = 17.5;
                targetVy = -9.2;
                targetPitch = 0.24;
            } else if (forwardInput < 0) {
                targetSpeed = 4.5;
                targetVy = -3.8;
                targetPitch = -0.18;
            }

            if (rightInput > 0) {
                targetBank = -0.30; // bank right
            } else if (rightInput < 0) {
                targetBank = 0.30;  // bank left
            }

            _chuteBank = lerp(_chuteBank, targetBank, dt * 5.5);
            _chutePitch = lerp(_chutePitch, targetPitch, dt * 4.5);

            // Apply steering direction or default glide forward
            let hx = steerX * targetSpeed;
            let hz = steerZ * targetSpeed;
            if (Math.hypot(steerX, steerZ) < 0.1) {
                hx = _flightFwd.x * (targetSpeed * 0.7);
                hz = _flightFwd.z * (targetSpeed * 0.7);
            }

            BR.flight.velocity.x = lerp(BR.flight.velocity.x, hx, dt * 3.2);
            BR.flight.velocity.z = lerp(BR.flight.velocity.z, hz, dt * 3.2);
            // Gradual descent acceleration from 0 when parachute opens
            const chuteOpenElapsed = Math.max(0, (now() - (BR.flight.chuteDeployTime || now())) / 1000);
            const rampProgress = clamp(chuteOpenElapsed / 2.6, 0, 1);
            const rampEased = rampProgress * rampProgress * (3 - 2 * rampProgress);
            const effectiveTargetVy = targetVy * rampEased;

            BR.flight.velocity.y = lerp(BR.flight.velocity.y, effectiveTargetVy, dt * 2.8);

            moveFlightHorizontally(yawObj, BR.flight.velocity.x * dt, BR.flight.velocity.z * dt);
            groundY = playerGroundHeightAt(yawObj.position.x, yawObj.position.z, yawObj.position.y);
            const nextChuteY = yawObj.position.y + BR.flight.velocity.y * dt;
            if (nextChuteY - groundY <= 1.68) {
                yawObj.position.y = groundY + 1.6;
                landFromFlight();
                return;
            }
            yawObj.position.y = nextChuteY;
            BR.flight.altitude = Math.max(0, groundY ? yawObj.position.y - groundY : yawObj.position.y);
            BR.parachuting.altitude = BR.flight.altitude;

            // Update canopy mesh banking and pitching
            if (playerChuteMesh) {
                playerChuteMesh.rotation.z = _chuteBank;
                playerChuteMesh.rotation.x = _chutePitch;
            }

            // Smooth third-person chase camera during parachute flight (unobstructed wide POV)
            if (window.camera) {
                window.camera.position.set(0, 1.35, 3.8);
                window.camera.rotation.x = -0.14;
            }
        }

        // Clamp to map bounds so a drop can never leave the playable area.
        const b = BR.map.bounds;
        yawObj.position.x = clamp(yawObj.position.x, b.minX + 2, b.maxX - 2);
        yawObj.position.z = clamp(yawObj.position.z, b.minZ + 2, b.maxZ - 2);

        if (BR.state !== 'PLANE') {
            yawObj.rotation.y = bridge ? bridge.baseYaw : 0;
            if (window.controls.pitchObject && BR.state !== 'PARACHUTE') {
                window.controls.pitchObject.rotation.x = clamp(bridge ? bridge.basePitch : 0, -1.45, 1.45);
            }
        }

        if (yawObj.position.y - groundY <= 1.68) landFromFlight();
    }

    function showFlightHUD(visible) {
        const hud = document.getElementById('br-flight-hud');
        if (!hud) return;
        if (visible) hud.classList.remove('hidden'); else hud.classList.add('hidden');
    }

    function updateFlightHUD() {
        const hud = document.getElementById('br-flight-hud');
        if (!hud) return;
        const active = isPlayerInFlight();
        hud.classList.toggle('hidden', !active);
        if (!active) return;
        hud.classList.toggle('plane', BR.state === 'PLANE');
        hud.classList.toggle('freefall', BR.state === 'FREEFALL');
        hud.classList.toggle('parachute', BR.state === 'PARACHUTE');
        const yawObj = window.controls ? window.controls.getObject() : null;
        let altitude = BR.flight.altitude || 0;
        if (yawObj && BR.state !== 'PLANE') {
            const gy = playerGroundHeightAt(yawObj.position.x, yawObj.position.z, yawObj.position.y);
            altitude = Math.max(0, yawObj.position.y - gy);
        }
        const speed = Math.abs(BR.flight.velocity.y);
        if (BR.state === 'PLANE') {
            setText('br-flight-title', 'CARGO PLANE');
            setText('br-flight-hint', '[F] / [SPACE] / [CLICK] JUMP');
            setText('br-flight-alt', Math.round(BR.plane.position.y) + ' m');
            setText('br-flight-speed', Math.round(BR.plane.speed * 3.6) + ' km/h');
            const fill = document.getElementById('br-flight-progress-fill');
            if (fill) fill.style.width = Math.round(BR.plane.progress * 100) + '%';
        } else if (BR.state === 'FREEFALL') {
            const startY = (BR.flight && typeof BR.flight._jumpStartY === 'number') ? BR.flight._jumpStartY : PLANE_ALTITUDE;
            const fallen = yawObj ? (startY - yawObj.position.y) : MIN_FREEFALL_DROP_FOR_CHUTE;
            const canDeployNow = (fallen >= MIN_FREEFALL_DROP_FOR_CHUTE || altitude <= 90);
            setText('br-flight-title', 'FREEFALL');
            setText('br-flight-hint', canDeployNow ? '[F] DEPLOY PARACHUTE' : 'FREEFALLING...');
            setText('br-flight-alt', Math.round(altitude) + ' m');
            setText('br-flight-speed', Math.round(speed * 3.6) + ' km/h');
        } else {
            setText('br-flight-title', 'PARACHUTE');
            setText('br-flight-hint', 'WASD: STEER / DIVE / BRAKE');
            setText('br-flight-alt', Math.round(altitude) + ' m');
            setText('br-flight-speed', Math.round(speed * 3.6) + ' km/h');
        }
    }

    /* =====================================================================
       7. BLUE ZONE (PLAYZONE) SYSTEM
       ===================================================================== */
    const ZONE_HEIGHT = 240;
    const ZONE_IDLE_COLOR = 0x22d3ee;
    const ZONE_CLOSE_COLOR = 0x67e8f9;
    const ZONE_FINAL_COLOR = 0x60a5fa;

    function initZoneMesh() {
        if (BR.zone.mesh) return;
        if (!window.scene) return;
        const geom = new THREE.CylinderGeometry(1, 1, 1, 96, 1, true);
        const mat = new THREE.MeshBasicMaterial({
            color: ZONE_IDLE_COLOR, transparent: true, opacity: 0.10,
            side: THREE.DoubleSide, depthWrite: false
        });
        const mesh = new THREE.Mesh(geom, mat);
        mesh.scale.set(ZONE_INITIAL(), ZONE_HEIGHT, ZONE_INITIAL());
        mesh.position.y = ZONE_HEIGHT / 2;
        mesh.visible = false;
        window.scene.add(mesh);
        BR.zone.mesh = mesh;

        const ring = new THREE.Mesh(
            new THREE.RingGeometry(0.975, 1.0, 128),
            new THREE.MeshBasicMaterial({ color: ZONE_IDLE_COLOR, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false })
        );
        ring.rotation.x = -Math.PI / 2;
        const cfg = window.BRBridge && window.BRBridge.mapConfig;
        ring.position.y = ((cfg && isFiniteNum(cfg.floorY)) ? cfg.floorY : 8.0) + 0.12;
        ring.visible = false;
        window.scene.add(ring);
        BR.zone.ring = ring;
        BR.zone._ringCachedX = 1e9;
        BR.zone._ringCachedZ = 1e9;
        BR.zone._ringGroundY = ring.position.y;
    }
    function ZONE_INITIAL() { return (D.ZONE_INITIAL_RADIUS || 300); }

    function computeNextZoneTarget() {
        const z = BR.zone;
        const phaseCfg = D.ZONE_PHASES[Math.min(z.phase, D.ZONE_PHASES.length - 1)];
        const nextRadius = phaseCfg.radius;
        const maxOffset = Math.max(0, (z.radius - nextRadius) * 0.72);
        const ang = Math.random() * Math.PI * 2;
        const dist = Math.random() * maxOffset;
        const cx = z.center.x + Math.cos(ang) * dist;
        const cz = z.center.y + Math.sin(ang) * dist;
        const b = BR.map.bounds;
        const margin = Math.min(nextRadius * 0.25, 30);
        z.nextCenter.set(
            clamp(cx, b.minX + margin, b.maxX - margin),
            clamp(cz, b.minZ + margin, b.maxZ - margin)
        );
        z.nextRadius = nextRadius;
    }

    function initZone(zoneData) {
        initZoneMesh();
        const z = BR.zone;
        const phases = D.ZONE_PHASES;
        const offset = D.ZONE_CENTER_MAX_OFFSET || 30;
        z.phase = 0;
        const ox = (zoneData && typeof zoneData.offX === 'number') ? zoneData.offX : (Math.random() - 0.5) * offset * 2;
        const oz = (zoneData && typeof zoneData.offZ === 'number') ? zoneData.offZ : (Math.random() - 0.5) * offset * 2;
        z.center.set(
            BR.map.center.x + ox,
            BR.map.center.y + oz
        );
        z.radius = ZONE_INITIAL();
        z.shrinkStartRadius = z.radius;
        z.shrinkStartCenter = z.center.clone();
        z.timer = phases[0].waitTime;
        z.shrinking = false;
        z.dps = phases[0].dps;
        z.started = true;
        z.lastTick = 0;
        z.warned = false;
        z.closed = false;
        computeNextZoneTarget();
        if (z.mesh) z.mesh.visible = true;
        if (z.ring) z.ring.visible = true;
        updateZoneVisuals(0);
    }

    function updateZone(dt) {
        if (!BR.active || !BR.zone.started) return;
        const z = BR.zone;
        const phases = D.ZONE_PHASES;
        if (z.closed) { applyZoneDamagePlayer(); return; }

        const cfg = phases[Math.min(z.phase, phases.length - 1)];
        z.dps = cfg.dps;
        z.timer -= dt;

        if (!z.shrinking) {
            if (!z.warned && z.timer <= 10 && z.timer > 0) {
                z.warned = true;
                toast('BLUE ZONE CLOSING IN ' + Math.ceil(z.timer) + 's', 2600);
                audio('zone_warning');
            }
            if (z.timer <= 0) {
                z.shrinking = true;
                z.timer = cfg.shrinkTime;
                z.shrinkStartRadius = z.radius;
                z.shrinkStartCenter = z.center.clone();
                audio('zone_close');
                toast('THE BLUE ZONE IS CLOSING - MOVE!', 3000);
            }
        } else {
            const progress = clamp(1 - (z.timer / cfg.shrinkTime), 0, 1);
            z.radius = lerp(z.shrinkStartRadius, z.nextRadius, progress);
            z.center.lerpVectors(z.shrinkStartCenter, z.nextCenter, progress);
            if (z.timer <= 0) {
                z.radius = z.nextRadius;
                z.center.copy(z.nextCenter);
                if (z.phase < phases.length - 1) {
                    z.phase++;
                    z.timer = phases[z.phase].waitTime;
                    z.shrinking = false;
                    z.warned = false;
                    computeNextZoneTarget();
                    toast('SAFE ZONE UPDATED - PHASE ' + (z.phase + 1), 2600);
                } else {
                    z.closed = true;
                    z.shrinking = false;
                    z.radius = Math.max(0, z.radius);
                    toast('FINAL ZONE - NOWHERE TO HIDE', 3000);
                }
            }
        }
        updateZoneVisuals(dt);
        applyZoneDamagePlayer();
    }

    let _zoneOutsidePrev = false;
    function applyZoneDamagePlayer() {
        if (!BR.active || BR.state === 'ENDED' || window.isDead) return;
        if (isPlayerInFlight()) {
            const v = document.getElementById('br-zone-vignette');
            if (v) { v.classList.remove('active'); v.style.opacity = '0'; }
            _zoneOutsidePrev = false;
            return;
        }
        const outside = BR.isOutsideZone();
        const vig = document.getElementById('br-zone-vignette');
        if (vig) {
            vig.classList.toggle('active', outside);
            vig.style.opacity = outside ? '1' : '0';
        }
        if (outside && !_zoneOutsidePrev) audio('zone_hum');
        if (!outside && _zoneOutsidePrev) { try { window.BRAudio && window.BRAudio.stop && window.BRAudio.stop('zone_hum'); } catch (e) {} }
        _zoneOutsidePrev = outside;
        const t = now();
        if (outside && t - BR.zone.lastTick >= 1000) {
            BR.zone.lastTick = t;
            const dmg = Math.max(1, Math.round(BR.zone.dps));
            if (typeof window.damagePlayer === 'function') {
                window.damagePlayer(dmg, { name: 'BLUE ZONE', weapon: 'HAZARD', ignoreArmor: true, isZone: true });
            }
        }
    }

    function updateZoneVisuals(dt) {
        const z = BR.zone;
        if (z.mesh) {
            z.mesh.position.x = z.center.x;
            z.mesh.position.z = z.center.y;
            const r = Math.max(0.4, z.radius);
            z.mesh.scale.set(r, ZONE_HEIGHT, r);
            const mat = z.mesh.material;
            if (mat) {
                const finalPhase = z.phase >= (D.ZONE_PHASES.length - 1) && (z.shrinking || z.closed);
                mat.color.setHex(finalPhase ? ZONE_FINAL_COLOR : (z.shrinking ? ZONE_CLOSE_COLOR : ZONE_IDLE_COLOR));
                const pulse = 0.085 + Math.abs(Math.sin(now() * 0.0016)) * 0.035;
                mat.opacity = z.shrinking ? pulse + 0.03 : pulse;
            }
        }
        if (z.ring) {
            z.ring.position.x = z.center.x;
            z.ring.position.z = z.center.y;
            if (typeof z._ringCachedX !== 'number' || dist2D(z.center.x, z.center.y, z._ringCachedX, z._ringCachedZ) > 4) {
                z._ringCachedX = z.center.x;
                z._ringCachedZ = z.center.y;
                const cfg = window.BRBridge && window.BRBridge.mapConfig;
                const baseFloor = (cfg && isFiniteNum(cfg.floorY)) ? cfg.floorY : 8.0;
                const gy = groundHeightAt(z.center.x, z.center.y, 120);
                z._ringGroundY = Math.max(baseFloor, isFiniteNum(gy) ? gy : baseFloor) + 0.12;
            }
            z.ring.position.y = z._ringGroundY;
            const r = Math.max(0.4, z.radius);
            z.ring.scale.set(r, r, 1);
            if (z.ring.material) {
                z.ring.material.color.setHex(z.shrinking ? ZONE_CLOSE_COLOR : ZONE_IDLE_COLOR);
                z.ring.material.opacity = 0.35 + Math.abs(Math.sin(now() * 0.0022)) * 0.25;
            }
        }
    }

    function drawMinimapCircles(ctx, scale, px, pz) {
        if (!BR.active || !BR.zone.started) return;
        const z = BR.zone;
        // Next safe zone (white dashed)
        ctx.save();
        ctx.strokeStyle = 'rgba(255,255,255,0.92)';
        ctx.lineWidth = Math.max(1.2, 2.4 / Math.max(scale, 0.001));
        ctx.setLineDash([5 / Math.max(scale, 0.001), 5 / Math.max(scale, 0.001)]);
        ctx.beginPath();
        ctx.arc(z.nextCenter.x, z.nextCenter.y, Math.max(0.5, z.nextRadius), 0, Math.PI * 2);
        ctx.stroke();
        // Current blue zone
        ctx.strokeStyle = 'rgba(34,211,238,0.95)';
        ctx.lineWidth = Math.max(1.6, 3.0 / Math.max(scale, 0.001));
        ctx.beginPath();
        ctx.arc(z.center.x, z.center.y, Math.max(0.5, z.radius), 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
        // Airdrops
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        BR.airdrops.forEach(a => {
            if (a.state === 'OPENED') return;
            const p = a.cratePos;
            const r = 3.0 * dpr / Math.max(scale, 0.001);
            ctx.save();
            ctx.fillStyle = '#f59e0b';
            ctx.strokeStyle = '#7c2d12';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(p.x, p.z, Math.max(2, r), 0, Math.PI * 2);
            ctx.fill(); ctx.stroke();
            ctx.restore();
        });
        if (BR.marker) {
            const mr = Math.max(3, 4.2 * dpr / Math.max(scale, 0.001));
            ctx.save();
            ctx.translate(BR.marker.x, BR.marker.z);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = '#00FFC8';
            ctx.strokeStyle = '#041218';
            ctx.lineWidth = Math.max(1.2, 1.8 / Math.max(scale, 0.001));
            ctx.fillRect(-mr * 0.75, -mr * 0.75, mr * 1.5, mr * 1.5);
            ctx.strokeRect(-mr * 0.75, -mr * 0.75, mr * 1.5, mr * 1.5);
            ctx.restore();
        }
    }

    /* =====================================================================
       8. AIRDROPS
       ===================================================================== */
    const AIRDROP_CRATE_ALTITUDE = (D.AIRDROPS && D.AIRDROPS.planeAltitude) || 225;
    const _airdropTmp = new Vector3();

    function resetAirdrops() {
        BR.airdrops.forEach(a => {
            removeAirdrop(a);
            if (a.crateObj && BR.loot && Array.isArray(BR.loot.crates)) {
                const idx = BR.loot.crates.indexOf(a.crateObj);
                if (idx !== -1) BR.loot.crates.splice(idx, 1);
            }
        });
        BR.airdrops.length = 0;
        BR.airdropState = {
            nextAt: (D.AIRDROPS ? D.AIRDROPS.firstAt : 110),
            dropped: 0,
            max: (D.AIRDROPS ? D.AIRDROPS.maxDrops : 3),
            interval: (D.AIRDROPS ? D.AIRDROPS.interval : 95)
        };
    }

    function buildCrateMesh() {
        const group = new THREE.Group();
        const crate = new THREE.Mesh(
            new THREE.BoxGeometry(1.6, 1.1, 1.6),
            new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.55, metalness: 0.55 })
        );
        crate.position.y = 0.6;
        group.add(crate);
        const trim = new THREE.Mesh(
            new THREE.BoxGeometry(1.66, 0.12, 1.66),
            new THREE.MeshStandardMaterial({ color: 0xf59e0b, emissive: 0x7c2d12, roughness: 0.4, metalness: 0.7 })
        );
        trim.position.y = 1.13;
        group.add(trim);
        for (const s of [-1, 1]) {
            const strap = new THREE.Mesh(
                new THREE.BoxGeometry(0.12, 1.14, 1.66),
                new THREE.MeshStandardMaterial({ color: 0xb45309, roughness: 0.6 })
            );
            strap.position.set(s * 0.6, 0.6, 0);
            group.add(strap);
        }
        return group;
    }

    function buildCrateChute() {
        const group = new THREE.Group();
        const canopy = new THREE.Mesh(
            new THREE.ConeGeometry(1.9, 1.3, 12, 1, true),
            new THREE.MeshStandardMaterial({ color: 0xd6d3d1, roughness: 0.9, side: THREE.DoubleSide })
        );
        canopy.position.y = 3.4;
        group.add(canopy);
        const lineMat = new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.7 });
        for (let i = 0; i < 4; i++) {
            const ang = i * Math.PI / 2;
            const pts = [new Vector3(Math.cos(ang) * 1.7, 3.0, Math.sin(ang) * 1.7), new Vector3(0, 1.35, 0)];
            const geo = new THREE.BufferGeometry().setFromPoints(pts);
            group.add(new THREE.Line(geo, lineMat));
        }
        return group;
    }

    function buildAirdropItems() {
        const items = [];
        const cfg = D.AIRDROPS || {};
        const rollWeapon = () => {
            const row = (cfg.contents || []).find(r => r.kind === 'weapon');
            if (!row) return null;
            const weights = row.keys.map((k, i) => (row.weightBias && row.weightBias[i]) || 1);
            let total = weights.reduce((a, b) => a + b, 0);
            let x = Math.random() * total;
            for (let i = 0; i < row.keys.length; i++) { x -= weights[i]; if (x <= 0) return row.keys[i]; }
            return row.keys[0];
        };
        const weapon = rollWeapon();
        if (weapon) {
            items.push({ itemId: weapon, count: 1, kind: 'weapon', key: weapon });
            const cal = D.caliberForWeapon(weapon);
            const ammoId = D.itemForCaliber(cal);
            if (ammoId) items.push({ itemId: ammoId, count: cal === 'Rocket' ? 1 : 60, kind: 'ammo' });
        }
        items.push({ itemId: 'vest_lv3', count: 1, kind: 'armor' });
        items.push({ itemId: 'helmet_lv3', count: 1, kind: 'armor' });
        items.push({ itemId: 'medkit', count: 1, kind: 'medical' });
        items.push({ itemId: 'firstaid', count: 1, kind: 'medical' });
        items.push({ itemId: 'frag', count: 2, kind: 'utility' });
        items.push({ itemId: 'smoke', count: 2, kind: 'utility' });
        const attachPool = (cfg.contents || []).find(r => r.kind === 'attachment');
        if (attachPool) {
            const pick = attachPool.items[Math.floor(Math.random() * attachPool.items.length)];
            items.push({ itemId: pick, count: 1, kind: 'attachment' });
        }
        return items;
    }

    function spawnAirdrop() {
        const z = BR.zone;
        const ang = Math.random() * Math.PI * 2;
        const dist = Math.random() * Math.max(10, z.radius * 0.55);
        const drop = new Vector3(
            clamp(z.center.x + Math.cos(ang) * dist, BR.map.bounds.minX + 10, BR.map.bounds.maxX - 10),
            0,
            clamp(z.center.y + Math.sin(ang) * dist, BR.map.bounds.minZ + 10, BR.map.bounds.maxZ - 10)
        );
        drop.y = groundHeightAt(drop.x, drop.z, 260);

        const planeDir = new Vector3(Math.cos(Math.random() * Math.PI * 2), 0, Math.sin(Math.random() * Math.PI * 2)).normalize();
        const span = Math.max(BR.map.bounds.maxX - BR.map.bounds.minX, BR.map.bounds.maxZ - BR.map.bounds.minZ) / 2 + 120;
        const planeMesh = buildPlaneMesh();
        planeMesh.scale.setScalar(0.8);
        planeMesh.visible = true;
        window.scene.add(planeMesh);

        const airdrop = {
            id: 'airdrop_' + Math.random().toString(36).slice(2, 8),
            state: 'FALL',
            dropPos: drop,
            cratePos: new Vector3(drop.x, AIRDROP_CRATE_ALTITUDE, drop.z),
            groundY: drop.y,
            crateMesh: buildCrateMesh(),
            chuteMesh: buildCrateChute(),
            smoke: [],
            smokeAge: 0,
            plane: {
                mesh: planeMesh,
                start: drop.clone().addScaledVector(planeDir, -span),
                end: drop.clone().addScaledVector(planeDir, span),
                direction: planeDir,
                position: drop.clone().addScaledVector(planeDir, -span),
                t: 0,
                duration: (2 * span) / ((D.AIRDROPS && D.AIRDROPS.planeSpeed) || 46),
                released: false
            },
            landedAt: 0,
            items: buildAirdropItems()
        };
        airdrop.plane.start.y = (D.AIRDROPS && D.AIRDROPS.planeAltitude) || 150;
        airdrop.plane.end.y = airdrop.plane.start.y;
        airdrop.plane.position.copy(airdrop.plane.start);
        airdrop.crateMesh.position.copy(airdrop.cratePos);
        airdrop.crateMesh.visible = false;
        airdrop.crateMesh.add(airdrop.chuteMesh);
        window.scene.add(airdrop.crateMesh);
        BR.airdrops.push(airdrop);
        toast('AIRDROP INCOMING - WATCH THE SKY', 3200);
        audio('airdrop_plane');
        console.log('[BR] Airdrop inbound at', drop.x.toFixed(1), drop.z.toFixed(1));
    }

    function updateAirdrops(dt) {
        if (!BR.active || BR.state === 'ENDED') return;
        const airdropCfg = D.AIRDROPS || {};
        const elapsed = (now() - BR.matchStartTime) / 1000;
        const st = BR.airdropState;
        if (st && st.dropped < st.max && elapsed >= st.nextAt && (BR.state === 'PLAYING' || BR.state === 'PARACHUTE')) {
            st.dropped++;
            st.nextAt += st.interval;
            spawnAirdrop();
        }
        for (let i = BR.airdrops.length - 1; i >= 0; i--) {
            const a = BR.airdrops[i];
            updateAirdrop(a, dt);
            if (a.state === 'OPENED' && now() - a.openedAt > 4000) {
                removeAirdrop(a);
                BR.airdrops.splice(i, 1);
            }
        }
    }

    function updateAirdrop(a, dt) {
        if (a.state === 'OPENED') {
            if (a.smoke && a.smoke.length) {
                a.smoke.forEach(s => { if (s.mesh && window.scene) window.scene.remove(s.mesh); });
                a.smoke = [];
            }
            return;
        }
        const plane = a.plane;
        if (plane && plane.mesh) {
            if (plane.t < 1) {
                plane.t = clamp(plane.t + dt / Math.max(0.1, plane.duration), 0, 1);
                plane.position.lerpVectors(plane.start, plane.end, plane.t);
                plane.mesh.position.copy(plane.position);
                plane.mesh.rotation.y = Math.atan2(-plane.direction.x, -plane.direction.z);
                if (!plane.released && plane.t >= 0.5) {
                    plane.released = true;
                    a.cratePos.set(a.dropPos.x, plane.position.y, a.dropPos.z);
                    if (a.crateMesh) {
                        a.crateMesh.position.copy(a.cratePos);
                        a.crateMesh.visible = true;
                    }
                }
            } else {
                plane.released = true;
                if (a.crateMesh && a.state === 'FALL') a.crateMesh.visible = true;
                window.scene.remove(plane.mesh);
                plane.mesh = null;
            }
        } else if (plane && !plane.released) {
            plane.released = true;
            if (a.crateMesh) a.crateMesh.visible = true;
        }
        if (a.state === 'FALL' && (!plane || plane.released)) {
            a.cratePos.y -= ((D.AIRDROPS && D.AIRDROPS.fallSpeed) || 12) * dt;
            a.crateMesh.position.copy(a.cratePos);
            if (a.cratePos.y <= a.groundY) {
                a.cratePos.y = a.groundY;
                a.crateMesh.position.copy(a.cratePos);
                if (a.chuteMesh) { a.crateMesh.remove(a.chuteMesh); a.chuteMesh = null; }
                a.state = 'LANDED';
                a.landedAt = now();
                spawnAirdropSmoke(a);

                // Register landed airdrop as an airdrop crate in BR.loot.crates
                const itemsMap = {};
                (a.items || []).forEach(it => {
                    const id = it.itemId || it.key;
                    if (id) itemsMap[id] = (itemsMap[id] || 0) + (it.count || 1);
                });
                const crate = {
                    id: a.id,
                    type: 'airdrop_crate',
                    isAirdrop: true,
                    victimName: 'AIRDROP',
                    pos: a.cratePos.clone(),
                    mesh: a.crateMesh,
                    group: a.crateMesh,
                    items: itemsMap,
                    airdropRef: a,
                    createdAt: performance.now()
                };
                a.crateObj = crate;
                if (!BR.loot.crates) BR.loot.crates = [];
                BR.loot.crates.push(crate);

                toast('AIRDROP HAS LANDED - MARKED ON YOUR MAP', 3200);
                audio('airdrop_land', { pos: a.cratePos.clone() });
                console.log('[BR] Airdrop landed with', Object.keys(itemsMap).length, 'items');
            }
        } else if (a.state === 'LANDED') {
            a.smokeAge += dt;
            const maxSmoke = (D.AIRDROPS && D.AIRDROPS.smokeTime) || 40;
            const fadeEnv = a.smokeAge > maxSmoke ? Math.max(0, 1 - (a.smokeAge - maxSmoke) / 3.0) : 1.0;
            if (fadeEnv <= 0) {
                if (a.smoke && a.smoke.length) {
                    a.smoke.forEach(s => { if (s.mesh && window.scene) window.scene.remove(s.mesh); });
                    a.smoke = [];
                }
            } else {
                a.smoke.forEach((s) => {
                    s.mesh.position.y = a.cratePos.y + 1.2 + ((s.basey + a.smokeAge * s.riseSpeed) % 5.2);
                    s.mesh.scale.setScalar(s.baseScale + (a.smokeAge * 0.05) % 1.2);
                    const relH = (s.mesh.position.y - a.cratePos.y - 1.2) / 5.6;
                    s.mesh.material.opacity = Math.max(0, 0.32 * fadeEnv * (1 - relH));
                    s.mesh.rotation.y += dt * 0.4;
                });
            }
        }
    }

    function spawnAirdropSmoke(a) {
        const mat = () => new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.28, depthWrite: false });
        for (let i = 0; i < 7; i++) {
            const s = new THREE.Mesh(new THREE.SphereGeometry(0.55, 8, 6), mat());
            s.userData.props = { i };
            s.position.set(a.cratePos.x + (Math.random() - 0.5) * 1.2, a.cratePos.y + 1.2 + Math.random() * 1.5, a.cratePos.z + (Math.random() - 0.5) * 1.2);
            window.scene.add(s);
            a.smoke.push({ mesh: s, basey: Math.random() * 2, riseSpeed: 0.5 + Math.random() * 0.5, baseScale: 0.8 + Math.random() * 0.6 });
        }
    }

    function removeAirdrop(a) {
        if (a.plane && a.plane.mesh && window.scene) window.scene.remove(a.plane.mesh);
        a.plane = null;
        if (a.crateMesh && window.scene) window.scene.remove(a.crateMesh);
        a.crateMesh = null;
        if (a.crateObj) {
            const loot = window.BRLoot;
            if (loot && typeof loot.removeCrate === 'function') {
                loot.removeCrate(BR, a.crateObj);
            } else if (BR.loot && Array.isArray(BR.loot.crates)) {
                const idx = BR.loot.crates.indexOf(a.crateObj);
                if (idx !== -1) BR.loot.crates.splice(idx, 1);
            }
            a.crateObj = null;
        }
        (a.smoke || []).forEach(s => { if (s.mesh && window.scene) window.scene.remove(s.mesh); });
        a.smoke = [];
    }

    function openAirdrop(a) {
        if (!a || a.state !== 'LANDED') return false;
        const loot = window.BRLoot;
        if (a.crateObj && loot && typeof loot.openCrate === 'function') {
            const opened = loot.openCrate(BR, a.crateObj);
            if (opened && opened.ok !== false) {
                audio('crate_open', { pos: a.cratePos.clone() });
                toggleInventory(true);
                toast('SEARCHING AIRDROP CRATE', 2000);
                refreshInventory(true);
                return true;
            }
        }
        // Fallback: direct grant
        a.state = 'OPENED';
        a.openedAt = now();
        let granted = 0;
        a.items.forEach(it => {
            let res = null;
            if (it.kind === 'weapon') {
                res = loot && loot.equipWeaponFromLoot ? loot.equipWeaponFromLoot(BR, it.key) : null;
            } else if (loot && typeof loot.grantAirdropItem === 'function') {
                res = loot.grantAirdropItem(BR, it.itemId, it.count);
            } else if (loot && typeof loot.addItem === 'function') {
                res = loot.addItem(BR, it.itemId, it.count);
            }
            if (res && res.ok !== false) granted++;
        });
        BR.stats.looted += granted;
        toast('AIRDROP LOOTED - ' + granted + ' ITEMS', 2800);
        audio('crate_open', { pos: a.cratePos.clone() });
        return true;
    }

    /* =====================================================================
       9. PROXIMITY INTERACTION (F)
       ===================================================================== */
    const INTERACT_RANGE = 2.8; // decreased from 4.2 to match NEAR_RADIUS contract
    BR._interact = null;
    let _lastInteractTick = 0;

    function updateInteractions(dt) {
        const prompt = document.getElementById('br-prompt');
        if (!BR.active || BR.state === 'ENDED' || isPlayerInFlight() || BR.ui.inventoryOpen || BR.ui.bigMapOpen || BR.ui.pauseOpen) {
            hide(prompt);
            BR._interact = null;
            return;
        }

        // Priority 0: High fall manual parachute deployment prompt
        if (canManualDeployParachute()) {
            BR._interact = { kind: 'deploy_chute', label: 'DEPLOY PARACHUTE' };
            show(prompt);
            setText('br-prompt-text', 'DEPLOY PARACHUTE');
            return;
        }

        const playerPos = BR.getPlayerPos();
        const loot = window.BRLoot;
        let best = null;
        let bestDist = INTERACT_RANGE;

        // 1) World loot
        let nearby = [];
        try { if (loot && typeof loot.getNearbyLoot === 'function') nearby = loot.getNearbyLoot(BR) || []; } catch (e) {}
        nearby.forEach(ref => {
            if (!ref || !ref.pos) return;
            const d = playerPos.distanceTo(ref.pos);
            if (d < bestDist) { bestDist = d; best = { kind: 'loot', ref, label: 'PICK UP ' + (ref.name || ref.itemId || 'ITEM') + (ref.count > 1 ? ' (' + ref.count + ')' : '') }; }
        });

        // 2) Death crates & airdrop crates
        (BR.loot.crates || []).forEach(crate => {
            if (!crate || !crate.pos) return;
            const d = playerPos.distanceTo(crate.pos);
            if (d < bestDist) {
                bestDist = d;
                const label = crate.isAirdrop ? 'SEARCH AIRDROP CRATE' : ('SEARCH ' + (crate.victimName || 'SURVIVOR') + "'S CRATE");
                best = { kind: 'crate', ref: crate, label: label };
            }
        });

        // 3) Landed airdrops (fallback)
        BR.airdrops.forEach(a => {
            if (a.state !== 'LANDED') return;
            if (a.crateObj && (BR.loot.crates || []).indexOf(a.crateObj) !== -1) return;
            const d = playerPos.distanceTo(a.cratePos);
            if (d < bestDist) { bestDist = d; best = { kind: 'airdrop', ref: a, label: 'SEARCH AIRDROP CRATE' }; }
        });

        BR._interact = best;
        if (best) {
            show(prompt);
            setText('br-prompt-text', best.label);
        } else {
            hide(prompt);
        }
    }

    function handleInteractKey() {
        const it = BR._interact;
        if (canManualDeployParachute()) {
            return deployManualParachute();
        }
        if (!it) return false;
        if (it.kind === 'deploy_chute') {
            return deployManualParachute();
        }
        const loot = window.BRLoot;
        try {
            if (it.kind === 'loot' && loot && loot.pickup) {
                const res = loot.pickup(BR, it.ref);
                if (res && res.ok === false) { toast(res.reason || 'CANNOT PICK UP', 1800); audio('ui_deny'); return true; }
                audio('pickup');
                BR.stats.looted++;
                refreshInventory(true);
                updateHUD(0, true);
                return true;
            }
            if (it.kind === 'crate' && loot) {
                // Open the crate as an inventory "vicinity" source so the player can
                // choose which of the items to take (PUBG death-crate / airdrop looting).
                let opened = null;
                if (typeof loot.openCrate === 'function') {
                    try { opened = loot.openCrate(BR, it.ref); } catch (e) { opened = null; }
                }
                if (opened && opened.ok !== false) {
                    audio('crate_open', { pos: it.ref.pos.clone() });
                    toggleInventory(true);
                    const isAirdrop = it.ref.isAirdrop;
                    toast(isAirdrop ? 'SEARCHING AIRDROP CRATE' : ('SEARCHING ' + (it.ref.victimName || 'SURVIVOR') + "'S CRATE"), 2000);
                    refreshInventory(true);
                    return true;
                }
                // Fallback (older loot module): take everything at once.
                if (loot.lootDeathCrate) {
                    const res = loot.lootDeathCrate(BR, it.ref);
                    if (res && res.ok === false) { toast(res.reason || 'CRATE EMPTY', 1600); return true; }
                    audio('crate_open', { pos: it.ref.pos.clone() });
                    BR.stats.looted++;
                    refreshInventory(true);
                    return true;
                }
            }
            if (it.kind === 'airdrop') {
                const crate = it.ref.crateObj;
                if (crate && loot && typeof loot.openCrate === 'function') {
                    const opened = loot.openCrate(BR, crate);
                    if (opened && opened.ok !== false) {
                        audio('crate_open', { pos: it.ref.cratePos.clone() });
                        toggleInventory(true);
                        toast('SEARCHING AIRDROP CRATE', 2000);
                        refreshInventory(true);
                        return true;
                    }
                }
                openAirdrop(it.ref);
                return true;
            }
        } catch (e) { console.warn('[BR] interaction failed', e); }
        return false;
    }

    /* =====================================================================
       10. INVENTORY SCREEN
       ===================================================================== */
    const _invRefs = { ground: [], pack: [] };
    let _invLastRender = 0;

    function toggleInventory(force, resumeLock) {
        if (!BR.active || BR.state === 'ENDED') return;
        const open = (force === undefined) ? !BR.ui.inventoryOpen : !!force;
        if (open === BR.ui.inventoryOpen) return;
        BR.ui.inventoryOpen = open;
        const modal = document.getElementById('br-inventory-screen');
        if (open) {
            toggleBigMap(false, false);
            togglePause(false);
            show(modal);
            refreshInventory(true);
            try { if (window.controls && document.pointerLockElement) window.controls.unlock(); } catch (e) {}
            hide(document.getElementById('main-menu'));
            audio('ui_click');
        } else {
            hide(modal);
            try { if (window.BRLoot && typeof window.BRLoot.closeCrate === 'function') window.BRLoot.closeCrate(BR); } catch (e) {}
            if (resumeLock !== false && BR.active && BR.state !== 'ENDED' && !BR.ui.pauseOpen && !BR.ui.bigMapOpen) {
                try { if (window.controls) window.controls.lock(); } catch (e) {}
            }
        }
    }

    function rarityCss(item) {
        const r = (item && item.rarity) || 'COMMON';
        return (D.RARITY_CSS && D.RARITY_CSS[r]) || '#9ca3af';
    }
    function itemIcon(item) {
        if (item && item.icon) return item.icon;
        const t = item && item.type;
        if (t === 'weapon') return 'GUN';
        if (t === 'ammo') return 'AMMO';
        if (t === 'medical') return 'MED';
        if (t === 'boost') return 'BST';
        if (t === 'attachment') return 'ATT';
        if (t === 'utility') return 'UTL';
        if (t === 'vest') return 'VST';
        if (t === 'helmet') return 'HLM';
        if (t === 'backpack') return 'BAG';
        return 'ITM';
    }

    const _invDropQty = Object.create(null);
    let _isDragging = false;
    let _dragPayload = null;

    function itemRowHTML(item, sub, actionsHTML, dragAttrs) {
        const color = rarityCss(item);
        const rarity = (item && item.rarity) || 'COMMON';
        return '<div class="br-item-row" data-rarity="' + rarity + '" style="--br-rarity:' + color + '" ' + (dragAttrs || '') + '>' +
            '<span class="br-row-icon" style="color:' + color + '">' + itemIcon(item) + '</span>' +
            '<div class="br-row-info"><div class="br-row-name">' + (item && item.name ? item.name : 'ITEM') + '</div>' +
            '<div class="br-row-sub">' + sub + '</div></div>' +
            '<div class="br-row-actions">' + (actionsHTML || '') + '</div></div>';
    }

    function removeAllDropHovers() {
        document.querySelectorAll('.br-drop-hover').forEach(el => el.classList.remove('br-drop-hover'));
    }

    function refreshInventory(force) {
        if (!BR.ui.inventoryOpen) return;
        if (window.PUBGInventory && typeof window.PUBGInventory.refresh === 'function') {
            window.PUBGInventory.refresh(force, BR);
            return;
        }
        const t = now();
        if (!force && t - _invLastRender < 120) return;
        _invLastRender = t;
        const loot = window.BRLoot;
        let vm = null;
        try { vm = loot && loot.getInventoryVM ? loot.getInventoryVM(BR) : null; } catch (e) { console.warn('[BR] inventory vm failed', e); }
        if (!vm) vm = { vicinity: [], backpack: [], equipment: {}, weight: { used: 0, capacity: 80, pct: 0 }, weapons: {}, attachments: [] };

        const groundList = document.getElementById('br-ground-list');
        const packList = document.getElementById('br-pack-list');
        const activeEl = document.activeElement;
        const isEditingPack = activeEl && (activeEl.tagName === 'INPUT' || (packList && packList.contains(activeEl)));

        // Vicinity (world loot, or an opened death crate's contents)
        if (groundList) {
            const rows = (vm.vicinity || []);
            const openCrate = vm.openCrate || null;
            _invRefs.ground = rows.map(r => r.ref);
            let html = '';
            if (openCrate) {
                const isAirdrop = openCrate.isAirdrop || (openCrate.name && String(openCrate.name).toUpperCase().includes('AIRDROP'));
                const crateTitle = isAirdrop ? 'AIRDROP CRATE' : (String(openCrate.name || 'SURVIVOR').toUpperCase() + "&#39;S CRATE");
                html += '<div class="br-crate-head"><span class="br-crate-title">' +
                    crateTitle + "</span>" +
                    '<button class="br-take-all-btn">TAKE ALL</button></div>';
            }
            if (!rows.length) {
                html += '<div class="br-empty-notice">' + (openCrate ? 'Crate is empty' : 'No items in the vicinity') + '</div>';
            } else {
                html += rows.map((r, i) => {
                    const item = r.def || r.item || { name: r.name, type: r.type, rarity: r.rarity, icon: r.icon };
                    const sub = [item.type || r.type, r.count > 1 ? 'x' + r.count : '', r.isCrateItem ? 'CRATE' : ''].filter(Boolean).join(' · ');
                    const disabled = (r.canTake === false) ? ' disabled' : '';
                    const dragAttr = 'draggable="true" data-source="vicinity" data-i="' + i + '"';
                    return itemRowHTML(item, sub, '<button class="br-take-btn" data-i="' + i + '"' + disabled + '>TAKE</button>', dragAttr);
                }).join('');
            }
            groundList.innerHTML = html;

            groundList.querySelectorAll('.br-take-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    if (btn.disabled) return;
                    const ref = _invRefs.ground[Number(btn.dataset.i)];
                    if (!ref) return;
                    const res = loot && loot.pickup ? loot.pickup(BR, ref) : { ok: false };
                    if (res && res.ok === false) { toast(res.reason || 'CANNOT PICK UP', 1600); return; }
                    audio('pickup');
                    BR.stats.looted += (res && res.added) || 1;
                    if (res && res.crateEmpty) {
                        const isAirdrop = openCrate && (openCrate.isAirdrop || (openCrate.name && String(openCrate.name).toUpperCase().includes('AIRDROP')));
                        toast(isAirdrop ? 'AIRDROP EMPTIED' : 'CRATE EMPTIED', 1600);
                        toggleInventory(false);
                    } else refreshInventory(true);
                });
            });

            // Drag support on vicinity rows
            groundList.querySelectorAll('.br-item-row[draggable]').forEach(row => {
                row.addEventListener('dragstart', (e) => {
                    const idx = Number(row.dataset.i);
                    const ref = _invRefs.ground[idx];
                    _isDragging = true;
                    _dragPayload = { source: 'vicinity', ref: ref, idx: idx };
                    try { e.dataTransfer.setData('text/plain', JSON.stringify({ source: 'vicinity' })); } catch (err) {}
                    row.classList.add('dragging');
                });
                row.addEventListener('dragend', () => {
                    _isDragging = false;
                    _dragPayload = null;
                    row.classList.remove('dragging');
                    removeAllDropHovers();
                });
            });

            const takeAll = groundList.querySelector('.br-take-all-btn');
            if (takeAll) {
                takeAll.addEventListener('click', () => {
                    const crate = (BR.loot.crates || []).find(c => c.id === openCrate.id) || null;
                    if (!crate || !loot || !loot.lootDeathCrate) { toast('CRATE GONE', 1500); toggleInventory(false); return; }
                    const res = loot.lootDeathCrate(BR, crate);
                    if (res && res.crateEmpty) {
                        BR.stats.looted += (res.taken) || 0;
                        if (res.taken) audio('crate_open', { pos: crate.pos.clone() });
                        const isAirdrop = crate.isAirdrop || (openCrate && (openCrate.isAirdrop || (openCrate.name && String(openCrate.name).toUpperCase().includes('AIRDROP'))));
                        toast(res.taken ? ('TOOK ' + res.taken + ' ITEMS') : (isAirdrop ? 'AIRDROP EMPTY' : 'CRATE EMPTY'), 1600);
                        toggleInventory(false);
                        return;
                    }
                    if (res && res.ok === false) { toast(res.reason || 'BACKPACK FULL', 1800); refreshInventory(true); return; }
                    audio('crate_open', { pos: crate.pos.clone() });
                    BR.stats.looted += (res && res.taken) || 0;
                    toast('TOOK ' + ((res && res.taken) || 0) + ' ITEMS', 1800);
                    refreshInventory(true);
                });
            }

            // Ground list is a drop target for dropping backpack items, weapons, or gear
            const vicinityCol = groundList.closest('.br-col-vicinity') || groundList;
            vicinityCol.ondragover = (e) => {
                if (_dragPayload && _dragPayload.source !== 'vicinity') {
                    e.preventDefault();
                    vicinityCol.classList.add('br-drop-hover');
                }
            };
            vicinityCol.ondragleave = (e) => {
                if (e.relatedTarget && vicinityCol.contains(e.relatedTarget)) return;
                vicinityCol.classList.remove('br-drop-hover');
            };
            vicinityCol.ondrop = (e) => {
                e.preventDefault();
                vicinityCol.classList.remove('br-drop-hover');
                if (!_dragPayload) return;
                if (_dragPayload.source === 'backpack') {
                    const id = _dragPayload.id;
                    const qty = _invDropQty[id] || 1;
                    const res = loot && loot.dropItem ? loot.dropItem(BR, id, qty) : { ok: false };
                    if (res && res.ok) {
                        audio('ui_click');
                        toast('DROPPED ' + (res.removed || qty) + ' × ' + String(id).toUpperCase(), 1600);
                    } else if (res && res.reason) toast(res.reason, 1600);
                    refreshInventory(true);
                } else if (_dragPayload.source === 'weapon') {
                    const res = loot && loot.dropWeaponSlot ? loot.dropWeaponSlot(BR, _dragPayload.slot) : { ok: false };
                    if (res && res.ok) {
                        audio('ui_click');
                        toast('DROPPED ' + String(res.dropped || _dragPayload.key || 'WEAPON').toUpperCase(), 1600);
                    } else if (res && res.reason) toast(res.reason, 1600);
                    refreshInventory(true);
                } else if (_dragPayload.source === 'gear') {
                    const res = loot && loot.unequipArmor ? loot.unequipArmor(BR, _dragPayload.gearType) : { ok: false };
                    if (res && res.ok) {
                        audio('ui_click');
                        toast('UNEQUIPPED ' + String(res.unequipped || _dragPayload.gearType).toUpperCase(), 1600);
                    } else if (res && res.reason) toast(res.reason, 1600);
                    refreshInventory(true);
                }
            };
        }

        // Backpack: only re-render DOM if user is not actively typing or dragging
        if (packList && (force || (!isEditingPack && !_isDragging))) {
            const rows = (vm.backpack || []);
            _invRefs.pack = rows.map(r => r.id);
            let itemsHTML = '';
            if (!rows.length) itemsHTML = '<div class="br-empty-notice">Backpack is empty</div>';
            else {
                itemsHTML = rows.map((r, i) => {
                    const item = r.def || r.item || { name: r.name, type: r.type, rarity: r.rarity, icon: r.icon, weight: r.weight };
                    const sub = [r.type || item.type, 'x' + (r.count || 1), ((r.weight || item.weight || 0) * (r.count || 1)).toFixed(1) + ' cap'].filter(Boolean).join(' · ');
                    let acts = '';
                    if (r.canUse) acts += '<button class="br-use-btn" data-i="' + i + '">USE</button>';
                    if (r.canAttach) acts += '<button class="br-attach-btn" data-i="' + i + '">ATTACH</button>';
                    const maxDrop = Math.max(1, r.count || 1);
                    const curVal = _invDropQty[r.id] !== undefined ? Math.max(1, Math.min(maxDrop, _invDropQty[r.id])) : 1;
                    _invDropQty[r.id] = curVal;

                    if (maxDrop > 1) {
                        acts += '<div class="br-qty-control" data-id="' + r.id + '" data-max="' + maxDrop + '">' +
                            '<button class="br-qty-step" data-action="dec" title="-1 / -10">&minus;</button>' +
                            '<input class="br-drop-qty" type="number" min="1" max="' + maxDrop + '" value="' + curVal + '" title="Amount to drop">' +
                            '<button class="br-qty-step" data-action="inc" title="+1 / +10">&plus;</button>' +
                            '<button class="br-qty-quick" data-action="half" title="Drop half (&frac12;);">&frac12;</button>' +
                            '<button class="br-qty-quick" data-action="all" title="Drop all">ALL</button>' +
                            '</div>';
                    }
                    acts += '<button class="br-drop-btn" data-i="' + i + '" data-id="' + r.id + '">DROP</button>';
                    const dragAttr = 'draggable="true" data-source="backpack" data-id="' + r.id + '" data-i="' + i + '"';
                    return itemRowHTML(item, sub, acts, dragAttr);
                }).join('');
            }

            // Category placeholders for utilities and equipments in backpack
            const hasUtilItem = rows.some(r => r.type === 'utility' || ['frag', 'smoke', 'molotov', 'flashbang'].includes(r.id));
            const hasEquipItem = rows.some(r => r.type === 'medical' || r.type === 'boost' || ['medkit', 'firstaid', 'bandage', 'ammobox', 'jumppad', 'ammo_rocket'].includes(r.id));
            let placeholdersHTML = '';
            if (!hasUtilItem) {
                placeholdersHTML += '<div class="br-pack-placeholder br-ph-utility">' +
                    '<div class="br-ph-icon">💣</div>' +
                    '<div class="br-ph-info">' +
                        '<span class="br-ph-title">UTILITY SLOT &mdash; [EMPTY]</span>' +
                        '<span class="br-ph-sub">No throwables in backpack (Frag / Smoke / Molotov / Flashbang)</span>' +
                    '</div>' +
                '</div>';
            }
            if (!hasEquipItem) {
                placeholdersHTML += '<div class="br-pack-placeholder br-ph-equipment">' +
                    '<div class="br-ph-icon">🧰</div>' +
                    '<div class="br-ph-info">' +
                        '<span class="br-ph-title">EQUIPMENT &amp; MEDICAL &mdash; [EMPTY]</span>' +
                        '<span class="br-ph-sub">No equipment or medical supplies in backpack</span>' +
                    '</div>' +
                '</div>';
            }
            const capLeft = (vm.weight ? (vm.weight.capacity - vm.weight.used) : 80);
            const emptySlotsCount = Math.max(1, Math.min(3, Math.floor(capLeft / 20)));
            for (let s = 0; s < emptySlotsCount; s++) {
                placeholdersHTML += '<div class="br-pack-empty-slot"><span class="br-pes-tag">[ AVAILABLE BACKPACK STORAGE SLOT ]</span></div>';
            }
            packList.innerHTML = (rows.length ? itemsHTML : '') + placeholdersHTML;

            if (rows.length) {

                // Helper to trigger drop
                const doDrop = (id, rowEl) => {
                    const qtyInput = rowEl ? rowEl.querySelector('.br-drop-qty') : null;
                    let qty = qtyInput ? parseInt(qtyInput.value, 10) : (_invDropQty[id] || 1);
                    if (!isFinite(qty)) qty = 1;
                    const maxQty = qtyInput ? Math.max(1, parseInt(qtyInput.max, 10) || 1) : 1;
                    qty = Math.max(1, Math.min(maxQty, qty));
                    _invDropQty[id] = qty;
                    const res = (loot && loot.dropItem) ? loot.dropItem(BR, id, qty) : { ok: false };
                    if (res && res.ok) {
                        const dropped = res.removed || qty;
                        audio('ui_click');
                        toast('DROPPED ' + dropped + ' × ' + String(id).toUpperCase(), 1600);
                    } else if (res && res.reason) toast(res.reason, 1600);
                    refreshInventory(true);
                };

                // Quantity control buttons (- / + / ½ / ALL)
                packList.querySelectorAll('.br-qty-control').forEach(ctrl => {
                    const id = ctrl.dataset.id;
                    const maxDrop = parseInt(ctrl.dataset.max, 10) || 1;
                    const input = ctrl.querySelector('.br-drop-qty');
                    ctrl.querySelectorAll('button').forEach(b => {
                        b.addEventListener('click', (e) => {
                            e.stopPropagation();
                            let val = parseInt(input.value, 10) || 1;
                            const act = b.dataset.action;
                            if (act === 'dec') {
                                const step = e.shiftKey ? 10 : 1;
                                val = Math.max(1, val - step);
                            } else if (act === 'inc') {
                                const step = e.shiftKey ? 10 : 1;
                                val = Math.min(maxDrop, val + step);
                            } else if (act === 'half') {
                                val = Math.max(1, Math.floor(maxDrop / 2));
                            } else if (act === 'all') {
                                val = maxDrop;
                            }
                            input.value = val;
                            _invDropQty[id] = val;
                        });
                    });
                    if (input) {
                        input.addEventListener('input', () => {
                            let val = parseInt(input.value, 10);
                            if (isFinite(val)) {
                                val = Math.max(1, Math.min(maxDrop, val));
                                _invDropQty[id] = val;
                            }
                        });
                        input.addEventListener('keydown', (e) => {
                            e.stopPropagation();
                            if (e.code === 'Enter') {
                                const row = ctrl.closest('.br-item-row');
                                doDrop(id, row);
                            }
                        });
                        input.addEventListener('keyup', (e) => e.stopPropagation());
                        input.addEventListener('keypress', (e) => e.stopPropagation());
                    }
                });

                packList.querySelectorAll('.br-use-btn').forEach(btn => btn.addEventListener('click', () => {
                    const id = _invRefs.pack[Number(btn.dataset.i)];
                    const res = loot && loot.useMedical ? loot.useMedical(BR, id) : { ok: false };
                    if (res && res.ok === false) {
                        toast(res.reason || 'CANNOT USE', 1600);
                        refreshInventory(true);
                        return;
                    }
                    toggleInventory(false);
                    toast('USING ' + String(id).replace(/_/g, ' ').toUpperCase() + '...', 1800);
                }));

                packList.querySelectorAll('.br-attach-btn').forEach(btn => btn.addEventListener('click', () => {
                    const id = _invRefs.pack[Number(btn.dataset.i)];
                    const res = loot && loot.attach ? loot.attach(BR, id) : { ok: false };
                    if (res && res.ok === false) toast(res.reason || 'CANNOT ATTACH', 1600);
                    else audio('ui_click');
                    refreshInventory(true);
                }));

                packList.querySelectorAll('.br-drop-btn').forEach(btn => btn.addEventListener('click', () => {
                    const id = btn.dataset.id || _invRefs.pack[Number(btn.dataset.i)];
                    const row = btn.closest('.br-item-row');
                    doDrop(id, row);
                }));

                // Drag support on backpack rows
                packList.querySelectorAll('.br-item-row[draggable]').forEach(row => {
                    row.addEventListener('dragstart', (e) => {
                        const id = row.dataset.id;
                        _isDragging = true;
                        _dragPayload = { source: 'backpack', id: id };
                        try { e.dataTransfer.setData('text/plain', JSON.stringify({ source: 'backpack', id: id })); } catch (err) {}
                        row.classList.add('dragging');
                    });
                    row.addEventListener('dragend', () => {
                        _isDragging = false;
                        _dragPayload = null;
                        row.classList.remove('dragging');
                        removeAllDropHovers();
                    });
                });
            }

            // Backpack list is a drop target for picking up from vicinity
            const packCol = packList.closest('.br-col-pack') || packList;
            packCol.ondragover = (e) => {
                if (_dragPayload && _dragPayload.source === 'vicinity') {
                    e.preventDefault();
                    packCol.classList.add('br-drop-hover');
                }
            };
            packCol.ondragleave = (e) => {
                if (e.relatedTarget && packCol.contains(e.relatedTarget)) return;
                packCol.classList.remove('br-drop-hover');
            };
            packCol.ondrop = (e) => {
                e.preventDefault();
                packCol.classList.remove('br-drop-hover');
                if (!_dragPayload || _dragPayload.source !== 'vicinity') return;
                const ref = _dragPayload.ref;
                if (!ref) return;
                const res = loot && loot.pickup ? loot.pickup(BR, ref) : { ok: false };
                if (res && res.ok === false) { toast(res.reason || 'BACKPACK FULL', 1600); return; }
                audio('pickup');
                BR.stats.looted += (res && res.added) || 1;
                refreshInventory(true);
            };
        }

        // Capacity
        const capFill = document.getElementById('br-cap-fill');
        const capText = document.getElementById('br-cap-text');
        const w = vm.weight || { used: 0, capacity: 80, pct: 0 };
        if (capFill) {
            capFill.style.width = Math.min(100, Math.round(w.pct || 0)) + '%';
            capFill.style.background = (w.pct || 0) > 92 ? '#FF3B4E' : ((w.pct || 0) > 75 ? 'rgba(255,255,255,0.68)' : '#00FFC8');
        }
        if (capText) setText('br-cap-text', Math.round(w.used || 0) + ' / ' + Math.round(w.capacity || 80) + ' cap');

        // Equipment cards
        const eq = vm.equipment || {};
        renderGearCard('br-eq-helmet', eq.helmet, 'HELMET', 'H', '#00FFC8');
        renderGearCard('br-eq-vest', eq.vest, 'VEST', 'V', '#FFFFFF');
        renderGearCard('br-eq-backpack', eq.backpack, 'BACKPACK', 'BP', 'rgba(255,255,255,0.68)');
        renderTacticalSlots();

        // Weapon slots
        renderWeaponSlots(vm.weapons || {});
        renderAttachments(vm.attachments || []);
    }

    function renderTacticalSlots() {
        const utilNode = document.getElementById('br-slot-utility');
        const equipNode = document.getElementById('br-slot-equipment');
        if (!utilNode || !equipNode) return;

        const pItems = (BR.player && BR.player.items) || {};
        const uCounts = window.utilityCounts || {};

        // --- 1. Tactical Utility Slot [4] ---
        const utilKeys = ['frag', 'smoke', 'molotov', 'flashbang'];
        const utilNames = { frag: 'FRAG GRENADE', smoke: 'SMOKE GRENADE', molotov: 'MOLOTOV', flashbang: 'FLASHBANG' };
        const utilIcons = { frag: '💣', smoke: '💨', molotov: '🔥', flashbang: '⚡' };
        const utilGameMap = { frag: 'grenade', smoke: 'smoke', molotov: 'molotov', flashbang: 'flashbang' };

        let activeUtil = null;
        let activeUtilCount = 0;
        const selGk = window.selectedGrenadeKey;
        if (selGk) {
            const mappedItem = (selGk === 'grenade') ? 'frag' : selGk;
            const count = (uCounts[selGk] || 0) + (pItems[mappedItem] || 0);
            if (count > 0 && utilKeys.includes(mappedItem)) {
                activeUtil = mappedItem;
                activeUtilCount = count;
            }
        }
        if (!activeUtil) {
            for (let i = 0; i < utilKeys.length; i++) {
                const k = utilKeys[i];
                const c = (pItems[k] || 0) + (uCounts[utilGameMap[k]] || 0);
                if (c > 0) {
                    activeUtil = k;
                    activeUtilCount = c;
                    break;
                }
            }
        }

        if (activeUtil && activeUtilCount > 0) {
            utilNode.classList.remove('empty');
            utilNode.setAttribute('draggable', 'true');
            utilNode.dataset.tacticalType = 'utility';
            utilNode.dataset.itemId = activeUtil;
            utilNode.innerHTML = '<div class="br-gear-icon" style="color:#ef4444">' + (utilIcons[activeUtil] || '💣') + '</div>' +
                '<div class="br-gear-tag">[4] ' + (utilNames[activeUtil] || activeUtil.toUpperCase()) + '</div>' +
                '<div class="br-gear-sub">Count: x' + activeUtilCount + ' &middot; Slot 4 Ready</div>' +
                '<button class="br-gear-drop-btn" data-util="' + activeUtil + '" title="Drop ' + activeUtil + '">DROP</button>';
            const dropBtn = utilNode.querySelector('.br-gear-drop-btn');
            if (dropBtn) {
                dropBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const loot = window.BRLoot;
                    if (loot && loot.dropItem) loot.dropItem(BR, activeUtil, 1);
                    refreshInventory(true);
                });
            }
            utilNode.ondragstart = (e) => {
                _isDragging = true;
                _dragPayload = { source: 'backpack', id: activeUtil };
                try { e.dataTransfer.setData('text/plain', JSON.stringify(_dragPayload)); } catch (err) {}
                utilNode.classList.add('dragging');
            };
            utilNode.ondragend = () => {
                _isDragging = false;
                _dragPayload = null;
                utilNode.classList.remove('dragging');
                removeAllDropHovers();
            };
        } else {
            utilNode.classList.add('empty');
            utilNode.removeAttribute('draggable');
            utilNode.innerHTML = '<div class="br-gear-icon" style="color:rgba(148,163,184,0.4)">💣</div>' +
                '<div class="br-gear-tag">[4] UTILITY (EMPTY)</div>' +
                '<div class="br-gear-sub">NO UTILITY EQUIPPED &middot; Pick up Frag / Smoke / Molotov</div>';
        }

        // --- 2. Tactical Equipment Slot [5] ---
        const equipKeys = ['medkit', 'firstaid', 'bandage', 'ammobox', 'jumppad', 'energydrink', 'painkiller'];
        const equipNames = {
            medkit: 'MED KIT',
            firstaid: 'FIRST AID KIT',
            bandage: 'BANDAGE',
            ammobox: 'AMMO BOX',
            jumppad: 'JUMP PAD',
            ammo_rocket: 'RPG ROCKET',
            energydrink: 'ENERGY DRINK',
            painkiller: 'PAINKILLERS'
        };
        const equipIcons = {
            medkit: '🧰',
            firstaid: '🩹',
            bandage: '🩹',
            ammobox: '📦',
            jumppad: '🌀',
            ammo_rocket: '🚀',
            energydrink: '🥤',
            painkiller: '💊'
        };
        const equipGameMap = {
            medkit: 'medkit',
            firstaid: 'medkit',
            bandage: 'medkit',
            ammobox: 'ammobox',
            jumppad: 'jumppad',
            ammo_rocket: 'rpg'
        };

        let activeEquip = null;
        let activeEquipCount = 0;
        const selEq = window.selectedEquipmentKey;
        if (selEq) {
            const mappedEq = (selEq === 'rpg') ? 'ammo_rocket' : selEq;
            const count = (uCounts[selEq] || 0) + (pItems[mappedEq] || 0);
            if (count > 0 && equipKeys.includes(mappedEq)) {
                activeEquip = mappedEq;
                activeEquipCount = count;
            }
        }
        if (!activeEquip) {
            for (let i = 0; i < equipKeys.length; i++) {
                const k = equipKeys[i];
                const gameKey = equipGameMap[k] || k;
                const c = (pItems[k] || 0) + (uCounts[gameKey] || 0);
                if (c > 0) {
                    activeEquip = k;
                    activeEquipCount = c;
                    break;
                }
            }
        }

        if (activeEquip && activeEquipCount > 0) {
            equipNode.classList.remove('empty');
            equipNode.setAttribute('draggable', 'true');
            equipNode.dataset.tacticalType = 'equipment';
            equipNode.dataset.itemId = activeEquip;
            equipNode.innerHTML = '<div class="br-gear-icon" style="color:#06b6d4">' + (equipIcons[activeEquip] || '🧰') + '</div>' +
                '<div class="br-gear-tag">[5] ' + (equipNames[activeEquip] || activeEquip.toUpperCase()) + '</div>' +
                '<div class="br-gear-sub">Count: x' + activeEquipCount + ' &middot; Slot 5 Ready</div>' +
                '<button class="br-gear-drop-btn" data-equip="' + activeEquip + '" title="Drop ' + activeEquip + '">DROP</button>';
            const dropBtn = equipNode.querySelector('.br-gear-drop-btn');
            if (dropBtn) {
                dropBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const loot = window.BRLoot;
                    if (loot && loot.dropItem) loot.dropItem(BR, activeEquip, 1);
                    refreshInventory(true);
                });
            }
            equipNode.ondragstart = (e) => {
                _isDragging = true;
                _dragPayload = { source: 'backpack', id: activeEquip };
                try { e.dataTransfer.setData('text/plain', JSON.stringify(_dragPayload)); } catch (err) {}
                equipNode.classList.add('dragging');
            };
            equipNode.ondragend = () => {
                _isDragging = false;
                _dragPayload = null;
                equipNode.classList.remove('dragging');
                removeAllDropHovers();
            };
        } else {
            equipNode.classList.add('empty');
            equipNode.removeAttribute('draggable');
            equipNode.innerHTML = '<div class="br-gear-icon" style="color:rgba(148,163,184,0.4)">🧰</div>' +
                '<div class="br-gear-tag">[5] EQUIPMENT (EMPTY)</div>' +
                '<div class="br-gear-sub">NO EQUIPMENT EQUIPPED &middot; Pick up Medkit / Jump Pad / Ammo Box</div>';
        }
    }

    function renderGearCard(id, gear, label, icon, color) {
        const node = document.getElementById(id);
        if (!node) return;
        const gearType = (label === 'BACKPACK' || (gear && gear.maxHp == null && gear.capacity != null)) ? 'backpack' : label.toLowerCase();
        if (!gear) {
            node.innerHTML = '<div class="br-gear-icon" style="color:' + color + '">' + icon + '</div><div class="br-gear-tag">NO ' + label + '</div>';
            node.classList.add('empty');
            node.removeAttribute('draggable');
            node.ondragover = (e) => {
                if (_dragPayload && (_dragPayload.source === 'vicinity' || _dragPayload.source === 'backpack')) {
                    e.preventDefault(); node.classList.add('br-drop-hover');
                }
            };
            node.ondragleave = () => node.classList.remove('br-drop-hover');
            node.ondrop = (e) => {
                e.preventDefault(); node.classList.remove('br-drop-hover');
                if (!_dragPayload) return;
                const loot = window.BRLoot;
                if (_dragPayload.source === 'vicinity' && _dragPayload.ref) {
                    loot && loot.pickup && loot.pickup(BR, _dragPayload.ref);
                }
                refreshInventory(true);
            };
            return;
        }
        node.classList.remove('empty');
        node.setAttribute('draggable', 'true');
        node.dataset.gearType = gearType;

        node.ondragstart = (e) => {
            _isDragging = true;
            _dragPayload = { source: 'gear', gearType: gearType };
            try { e.dataTransfer.setData('text/plain', JSON.stringify(_dragPayload)); } catch (err) {}
            node.classList.add('dragging');
        };
        node.ondragend = () => {
            _isDragging = false;
            _dragPayload = null;
            node.classList.remove('dragging');
            removeAllDropHovers();
        };

        const isBackpack = (gearType === 'backpack');
        if (isBackpack) {
            const used = Math.round(BR.player.usedWeight || 0);
            const cap = Math.round(gear.capacity || BR.player.capacity || 80);
            const pct = Math.round(Math.min(1, used / Math.max(1, cap)) * 100);
            node.innerHTML = '<div class="br-gear-icon" style="color:' + color + '">' + icon + '</div>' +
                '<div class="br-gear-tag">BACKPACK LV.' + (gear.level || 0) + '</div>' +
                '<div class="br-gear-sub">' + used + ' / ' + cap + ' capacity</div>' +
                '<div class="br-gear-hpbar"><div class="br-gear-hpfill" style="width:' + pct + '%"></div></div>' +
                (gear.level > 0 ? '<button class="br-gear-drop-btn" data-gear="backpack" title="Unequip backpack">DROP</button>' : '');
        } else {
            const hp = Math.max(0, Math.round(gear.hp || 0));
            const maxHp = Math.max(1, Math.round(gear.maxHp || 1));
            const pct = Math.round((hp / maxHp) * 100);
            node.innerHTML = '<div class="br-gear-icon" style="color:' + color + '">' + icon + '</div>' +
                '<div class="br-gear-tag">' + label + ' LV.' + (gear.level || 1) + '</div>' +
                '<div class="br-gear-sub">' + hp + '/' + maxHp + ' · -' + Math.round((gear.reduction || 0) * 100) + '%</div>' +
                '<div class="br-gear-hpbar"><div class="br-gear-hpfill" style="width:' + pct + '%"></div></div>' +
                '<button class="br-gear-drop-btn" data-gear="' + gearType + '" title="Unequip ' + label + '">DROP</button>';
        }

        const dropBtn = node.querySelector('.br-gear-drop-btn');
        if (dropBtn) {
            dropBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                const loot = window.BRLoot;
                const res = loot && loot.unequipArmor ? loot.unequipArmor(BR, gearType) : { ok: false };
                if (res && res.ok) {
                    audio('ui_click');
                    toast('UNEQUIPPED ' + String(res.unequipped || gearType).toUpperCase(), 1600);
                } else if (res && res.reason) toast(res.reason, 1600);
                refreshInventory(true);
            });
        }
    }

    function renderWeaponSlots(weapons) {
        const box = document.getElementById('br-weapon-slots');
        if (!box) return;
        const slots = ['primary', 'secondary', 'melee'];
        const labels = { primary: 'PRIMARY', secondary: 'SECONDARY', melee: 'MELEE' };
        const active = (window.BRBridge && window.BRBridge.activeSlot) || 'primary';
        box.innerHTML = slots.map(slot => {
            const w = weapons[slot];
            const isActive = slot === active;
            let name = 'EMPTY', ammo = '';
            if (w) {
                name = w.name || (w.key || '').toUpperCase();
                if (slot !== 'melee') ammo = (w.clip != null ? w.clip : 0) + ' / ' + (w.reserve != null ? w.reserve : 0);
                else ammo = 'READY';
            }
            const isMelee = (slot === 'melee');
            const canDrop = w && !isMelee;
            return '<div class="br-weapon-slot' + (isActive ? ' active' : '') + (w ? '' : ' empty') + '" data-slot="' + slot + '" ' + (canDrop ? 'draggable="true"' : '') + '>' +
                '<div class="br-ws-tag">' + labels[slot] + '</div>' +
                '<div class="br-ws-name">' + name + '</div>' +
                '<div class="br-ws-ammo">' + ammo + '</div>' +
                (canDrop ? '<button class="br-ws-drop-btn" data-slot="' + slot + '" title="Drop ' + name + '">DROP</button>' : '') +
                '</div>';
        }).join('');

        box.querySelectorAll('.br-weapon-slot').forEach(node => {
            const slot = node.dataset.slot;

            // Click slot to switch weapon
            node.addEventListener('click', (e) => {
                if (e.target.classList.contains('br-ws-drop-btn')) return;
                if (!window.BRBridge || !window.BRBridge.spawnedSlots || !window.BRBridge.spawnedSlots[slot]) { toast('SLOT EMPTY', 1400); return; }
                try { window.equipSlot(slot, true); audio('ui_click'); } catch (err) {}
                refreshInventory(true);
            });

            // Drop button on weapon slot
            const dropBtn = node.querySelector('.br-ws-drop-btn');
            if (dropBtn) {
                dropBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const loot = window.BRLoot;
                    const res = loot && loot.dropWeaponSlot ? loot.dropWeaponSlot(BR, slot) : { ok: false };
                    if (res && res.ok) {
                        audio('ui_click');
                        toast('DROPPED ' + String(res.dropped || 'WEAPON').toUpperCase(), 1600);
                    } else if (res && res.reason) toast(res.reason, 1600);
                    refreshInventory(true);
                });
            }

            // Drag weapon slot to ground
            if (node.getAttribute('draggable') === 'true') {
                node.addEventListener('dragstart', (e) => {
                    _isDragging = true;
                    _dragPayload = { source: 'weapon', slot: slot };
                    try { e.dataTransfer.setData('text/plain', JSON.stringify(_dragPayload)); } catch (err) {}
                    node.classList.add('dragging');
                });
                node.addEventListener('dragend', () => {
                    _isDragging = false;
                    _dragPayload = null;
                    node.classList.remove('dragging');
                    removeAllDropHovers();
                });
            }

            // Accept weapon or attachment drops onto this slot
            node.ondragover = (e) => {
                if (_dragPayload && (_dragPayload.source === 'vicinity' || _dragPayload.source === 'backpack')) {
                    e.preventDefault();
                    node.classList.add('br-drop-hover');
                }
            };
            node.ondragleave = () => node.classList.remove('br-drop-hover');
            node.ondrop = (e) => {
                e.preventDefault();
                node.classList.remove('br-drop-hover');
                if (!_dragPayload) return;
                const loot = window.BRLoot;
                if (_dragPayload.source === 'vicinity') {
                    if (_dragPayload.ref) loot && loot.pickup && loot.pickup(BR, _dragPayload.ref);
                } else if (_dragPayload.source === 'backpack') {
                    const id = _dragPayload.id;
                    const def = loot && loot.getItemDef ? loot.getItemDef(id) : null;
                    if (def && def.type === 'weapon') {
                        loot.equipWeaponFromLoot(BR, id);
                    } else if (def && def.type === 'attachment') {
                        loot.attach(BR, id);
                    }
                }
                refreshInventory(true);
            };
        });
    }

    function renderAttachments(list) {
        const box = document.getElementById('br-attach-list');
        if (!box) return;
        if (!list.length) { box.innerHTML = '<div class="br-empty-notice">No weapon equipped</div>'; return; }
        box.innerHTML = list.map(a => '<div class="br-attach-row' + (a.key && a.key !== a.noneKey ? ' filled' : '') + '">' +
            '<span class="br-attach-slot">' + (a.part || '').toUpperCase() + '</span>' +
            '<span class="br-attach-name">' + (a.name || 'NONE') + '</span></div>').join('');
    }

    /* =====================================================================
       11. BIG MAP (M)
       ===================================================================== */
    function toggleBigMap(force, resumeLock) {
        if (!BR.active || BR.state === 'ENDED') return;
        const open = (force === undefined) ? !BR.ui.bigMapOpen : !!force;
        if (open === BR.ui.bigMapOpen) return;
        BR.ui.bigMapOpen = open;
        const modal = document.getElementById('br-bigmap-screen');
        if (open) {
            toggleInventory(false, false);
            togglePause(false);
            show(modal);
            ensureBigMapLayer();
            drawBigMap();
            try { if (window.controls && document.pointerLockElement) window.controls.unlock(); } catch (e) {}
            hide(document.getElementById('main-menu'));
            audio('ui_click');
        } else {
            hide(modal);
            if (resumeLock !== false && BR.active && BR.state !== 'ENDED' && !BR.ui.pauseOpen && !BR.ui.inventoryOpen) {
                try { if (window.controls) window.controls.lock(); } catch (e) {}
            }
        }
    }

    /* Defer the aerial capture so deploying does not freeze for a render-target readback. */
    function scheduleAerialCapture() {
        if (BR.ui.aerialPending) return;
        const b = BR.map.bounds;
        const key = [b.minX, b.maxX, b.minZ, b.maxZ].join(',');
        if (BR.ui.aerialCanvas && BR.ui.aerialKey === key) return;
        BR.ui.aerialPending = true;
        const run = () => {
            BR.ui.aerialPending = false;
            try { captureAerialMap(); } catch (e) { console.warn('[BR] aerial map failed', e); }
        };
        // Two rAF ticks + a short timeout: let the plane phase render first.
        if (window.requestAnimationFrame) {
            requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(run, 120)));
        } else {
            setTimeout(run, 300);
        }
    }

    /* Render a one-off top-down aerial image of the static world for the big map and
       the minimap. This gives a real city chart (roads/buildings) instead of the blocky
       collidable-box approximation. Captured before loot/bots spawn so it stays clean. */
    function captureAerialMap() {
        const bridge = window.BRBridge;
        const renderer = bridge && bridge.renderer;
        if (!renderer || !window.scene) return null;
        const b = BR.map.bounds;
        const key = [b.minX, b.maxX, b.minZ, b.maxZ].join(',');
        if (BR.ui.aerialCanvas && BR.ui.aerialKey === key) return BR.ui.aerialCanvas;
        const w = b.maxX - b.minX, h = b.maxZ - b.minZ;
        if (!(w > 1 && h > 1)) return null;
        const cw = Math.min(768, Math.max(480, Math.round(window.innerWidth || 768)));
        const ch = Math.max(64, Math.round(cw * h / w));
        const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h / 2, -h / 2, 1, 700);
        cam.position.set((b.minX + b.maxX) / 2, 420, (b.minZ + b.maxZ) / 2);
        cam.up.set(0, 0, -1);
        cam.lookAt(cam.position.x, 0, cam.position.z);
        cam.updateMatrixWorld(true);

        const hidden = [];
        const hideObj = (o) => { if (o && o.visible) { o.visible = false; hidden.push(o); } };
        hideObj(BR.zone.mesh); hideObj(BR.zone.ring); hideObj(BR.plane.mesh);
        (BR.loot.items || []).forEach(l => hideObj(l.mesh));
        (BR.loot.crates || []).forEach(c => hideObj(c.mesh));
        (BR.bots.list || []).forEach(bot => hideObj(bot.mesh));
        (BR.airdrops || []).forEach(a => { hideObj(a.crateMesh); if (a.plane) hideObj(a.plane.mesh); });
        if (bridge.gunGroup) hideObj(bridge.gunGroup);
        const prevFog = window.scene.fog;
        window.scene.fog = null;

        const prevTarget = renderer.getRenderTarget();
        const prevClear = renderer.getClearColor(new THREE.Color());
        const prevAlpha = renderer.getClearAlpha();
        let canvas = null;
        try {
            const rt = new THREE.WebGLRenderTarget(cw, ch, { format: THREE.RGBAFormat });
            renderer.setRenderTarget(rt);
            renderer.setClearColor(0x0b1220, 1);
            renderer.clear();
            renderer.render(window.scene, cam);
            const pixels = new Uint8Array(cw * ch * 4);
            renderer.readRenderTargetPixels(rt, 0, 0, cw, ch, pixels);
            rt.dispose();
            renderer.setRenderTarget(prevTarget);
            renderer.setClearColor(prevClear, prevAlpha);

            canvas = document.createElement('canvas');
            canvas.width = cw; canvas.height = ch;
            const ctx = canvas.getContext('2d');
            const img = ctx.createImageData(cw, ch);
            for (let y = 0; y < ch; y++) {
                const src = (ch - 1 - y) * cw * 4;
                img.data.set(pixels.subarray(src, src + cw * 4), y * cw * 4);
            }
            ctx.putImageData(img, 0, 0);
            const grad = ctx.createRadialGradient(cw / 2, ch / 2, Math.min(cw, ch) * 0.32, cw / 2, ch / 2, Math.max(cw, ch) * 0.72);
            grad.addColorStop(0, 'rgba(8,14,26,0)');
            grad.addColorStop(1, 'rgba(4,8,16,0.5)');
            ctx.fillStyle = grad; ctx.fillRect(0, 0, cw, ch);
            ctx.fillStyle = 'rgba(56,189,248,0.045)'; ctx.fillRect(0, 0, cw, ch);
        } catch (e) {
            console.warn('[BR] aerial map capture failed', e);
            canvas = null;
        } finally {
            hidden.forEach(o => { o.visible = true; });
            window.scene.fog = prevFog;
            try { renderer.setRenderTarget(prevTarget); } catch (e) {}
        }
        if (canvas) {
            BR.ui.aerialCanvas = canvas;
            BR.ui.aerialKey = key;
            try {
                const mm = window.BRBridge && window.BRBridge.minimap;
                if (mm) {
                    mm.layer = canvas;
                    mm.layerCount = (window.collidableObjects || []).length;
                    mm.layerBuiltAt = performance.now();
                }
            } catch (e) {}
        }
        return canvas;
    }

    function ensureBigMapLayer() {
        const b = BR.map.bounds;
        const key = [b.minX, b.maxX, b.minZ, b.maxZ, (window.collidableObjects || []).length].join(',');
        if (BR.ui.bigMapLayer && BR.ui.bigMapKey === key) return;
        // Prefer the real aerial render; fall back to the blocky collidable-box chart.
        const aerial = captureAerialMap();
        if (aerial) {
            BR.ui.bigMapLayer = aerial;
            BR.ui.bigMapKey = key;
            return;
        }
        const ppm = 2.2;
        const w = Math.max(1, Math.ceil((b.maxX - b.minX) * ppm));
        const h = Math.max(1, Math.ceil((b.maxZ - b.minZ) * ppm));
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const c = canvas.getContext('2d');
        c.fillStyle = '#0b1220';
        c.fillRect(0, 0, w, h);
        const fallbackBox = new THREE.Box3();
        const mapArea = (b.maxX - b.minX) * (b.maxZ - b.minZ);
        const rects = [];
        const cols = (window.mapVisualMeshes && window.mapVisualMeshes.length)
            ? window.mapVisualMeshes
            : (window.collidableObjects || []);
        for (let i = 0; i < cols.length; i++) {
            const o = cols[i];
            if (!o || i === 0) continue;
            let box = (o.userData && o.userData.worldBox) ? o.userData.worldBox : null;
            if (!box) {
                try { fallbackBox.setFromObject(o); box = fallbackBox; } catch (e) { continue; }
            }
            if (box.isEmpty()) continue;
            const bw = box.max.x - box.min.x, bd = box.max.z - box.min.z, bh = box.max.y - box.min.y;
            if (bw * bd > mapArea * 0.4 || bh < 0.3) continue;
            rects.push([box.min.x, box.min.z, bw, bd, box.max.y]);
        }
        rects.sort((a, b2) => a[4] - b2[4]);
        for (const [x, z, bw, bd, top] of rects) {
            const t = Math.min(1, top / 10);
            const l = Math.round(46 + t * 120);
            c.fillStyle = 'rgba(' + l + ',' + (l + 8) + ',' + (l + 22) + ',0.95)';
            c.fillRect((x - b.minX) * ppm, (z - b.minZ) * ppm, Math.max(1, bw * ppm), Math.max(1, bd * ppm));
        }
        // Grid lines every 50m
        c.strokeStyle = 'rgba(148,163,184,0.12)';
        c.lineWidth = 1;
        for (let x = Math.ceil(b.minX / 50) * 50; x <= b.maxX; x += 50) {
            c.beginPath(); c.moveTo((x - b.minX) * ppm, 0); c.lineTo((x - b.minX) * ppm, h); c.stroke();
        }
        for (let z = Math.ceil(b.minZ / 50) * 50; z <= b.maxZ; z += 50) {
            c.beginPath(); c.moveTo(0, (z - b.minZ) * ppm); c.lineTo(w, (z - b.minZ) * ppm); c.stroke();
        }
        BR.ui.bigMapLayer = canvas;
        BR.ui.bigMapKey = key;
    }

    function drawBigMap() {
        const canvas = document.getElementById('br-bigmap-canvas');
        if (!canvas) return;
        const layer = BR.ui.bigMapLayer;
        const stage = canvas.parentElement;
        const size = Math.max(280, Math.min((window.innerWidth || 1600) * 0.66, (window.innerHeight || 900) * 0.78));
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.style.width = size + 'px';
        canvas.style.height = size + 'px';
        canvas.width = Math.round(size * dpr);
        canvas.height = Math.round(size * dpr);
        const ctx = canvas.getContext('2d');
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, size, size);
        const b = BR.map.bounds;
        const worldW = b.maxX - b.minX, worldH = b.maxZ - b.minZ;
        const scale = size / Math.max(worldW, worldH);
        const ox = (size - worldW * scale) / 2, oy = (size - worldH * scale) / 2;
        const toX = (x) => ox + (x - b.minX) * scale;
        const toY = (z) => oy + (z - b.minZ) * scale;
        BR.ui._bigMapTransform = { ox, oy, scale, minX: b.minX, maxX: b.maxX, minZ: b.minZ, maxZ: b.maxZ };

        ctx.fillStyle = '#070b14';
        ctx.fillRect(0, 0, size, size);
        if (layer) ctx.drawImage(layer, ox, oy, worldW * scale, worldH * scale);

        // Zone circles
        const z = BR.zone;
        if (BR.zone.started) {
            ctx.save();
            ctx.strokeStyle = '#22d3ee';
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.arc(toX(z.center.x), toY(z.center.y), Math.max(1, z.radius * scale), 0, Math.PI * 2);
            ctx.stroke();
            if (!z.closed) {
                ctx.strokeStyle = 'rgba(255,255,255,0.9)';
                ctx.lineWidth = 1.6;
                ctx.setLineDash([6, 6]);
                ctx.beginPath();
                ctx.arc(toX(z.nextCenter.x), toY(z.nextCenter.y), Math.max(1, z.nextRadius * scale), 0, Math.PI * 2);
                ctx.stroke();
                ctx.setLineDash([]);
            }
            ctx.restore();
        }

        // Airdrops
        BR.airdrops.forEach(a => {
            if (a.state === 'OPENED') return;
            const x = toX(a.cratePos.x), y = toY(a.cratePos.z);
            ctx.save();
            ctx.fillStyle = '#f59e0b';
            ctx.strokeStyle = '#7c2d12';
            ctx.lineWidth = 1.5;
            ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            ctx.restore();
        });

        // Plane route + live plane icon + waypoint marker + player arrow
        const p = BR.getPlayerPos();
        if (BR.plane && BR.plane.active) {
            ctx.save();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.72)';
            ctx.lineWidth = 2;
            ctx.setLineDash([8, 6]);
            ctx.beginPath();
            ctx.moveTo(toX(BR.plane.start.x), toY(BR.plane.start.z));
            ctx.lineTo(toX(BR.plane.end.x), toY(BR.plane.end.z));
            ctx.stroke();
            ctx.setLineDash([]);
            const plX = toX(BR.plane.position.x), plY = toY(BR.plane.position.z);
            const pAng = Math.atan2(BR.plane.direction.x, -BR.plane.direction.z);
            ctx.translate(plX, plY);
            ctx.rotate(pAng);
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.moveTo(0, -10); ctx.lineTo(4, -2); ctx.lineTo(12, 2); ctx.lineTo(4, 4);
            ctx.lineTo(2, 10); ctx.lineTo(-2, 10); ctx.lineTo(-4, 4); ctx.lineTo(-12, 2); ctx.lineTo(-4, -2);
            ctx.closePath();
            ctx.fill(); ctx.stroke();
            ctx.restore();
        }
        if (BR.marker) {
            const mx = toX(BR.marker.x), my = toY(BR.marker.z);
            const distM = Math.round(dist2D(p.x, p.z, BR.marker.x, BR.marker.z));
            ctx.save();
            ctx.translate(mx, my);
            ctx.rotate(Math.PI / 4);
            ctx.fillStyle = '#00FFC8';
            ctx.strokeStyle = '#041218';
            ctx.lineWidth = 2;
            ctx.fillRect(-6, -6, 12, 12);
            ctx.strokeRect(-6, -6, 12, 12);
            ctx.restore();
            ctx.save();
            ctx.fillStyle = '#00FFC8';
            ctx.font = '700 10px "JetBrains Mono", "Inter", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(distM + 'm', mx, my + 16);
            ctx.restore();
        }
        const px = toX(p.x), py = toY(p.z);
        const bridge = window.BRBridge;
        const yaw = bridge ? bridge.baseYaw : 0;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(-yaw);
        ctx.fillStyle = '#facc15';
        ctx.strokeStyle = '#000';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(0, -9); ctx.lineTo(7, 7); ctx.lineTo(0, 3); ctx.lineTo(-7, 7); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.restore();

        // Labels
        ctx.save();
        ctx.fillStyle = 'rgba(226,232,240,0.75)';
        ctx.font = '700 11px "Segoe UI", sans-serif';
        ctx.textAlign = 'left'; ctx.textBaseline = 'top';
        ctx.fillText('N', toX(b.minX) + 6, toY(b.minZ) + 6);
        ctx.restore();

        setText('br-bigmap-phase', 'PHASE ' + Math.min(D.ZONE_PHASES.length, z.phase + 1) + (z.shrinking ? ' · CLOSING' : ''));
        setText('br-bigmap-alive', BR.aliveCount);
        setText('br-bigmap-kills', BR.playerKills);
    }

    /* =====================================================================
       12. PAUSE MENU
       ===================================================================== */
    function togglePause(force) {
        if (!BR.active || BR.state === 'ENDED') return;
        const open = (force === undefined) ? !BR.ui.pauseOpen : !!force;
        if (open === BR.ui.pauseOpen) return;
        BR.ui.pauseOpen = open;
        if (open) {
            BR.ui._pauseOpenedAt = now();
            toggleInventory(false, false);
            toggleBigMap(false, false);
            try { if (window.controls && document.pointerLockElement) window.controls.unlock(); } catch (e) {}
            try { window.UIStore?.setScreen('paused'); } catch (e) {}
        } else {
            BR.ui._pauseClosedAt = now();
            try {
                const s = window.UIStore?.getState?.();
                if (s && s.screen === 'paused') window.UIStore.setScreen('playing');
            } catch (e) {}
        }
    }
    function openPause() { if (!BR.ui.pauseOpen) togglePause(true); }
    function closePause(resume) {
        BR.ui._pauseClosedAt = now();
        togglePause(false);
        if (resume && BR.active && BR.state !== 'ENDED') {
            try { if (window.controls && !document.pointerLockElement) window.controls.lock(); } catch (e) {}
        }
    }

    /* =====================================================================
       13. HUD RENDERING
       ===================================================================== */
    const COMPASS_RANGE = 100; // degrees visible either side
    let _hudLastCompass = 0;
    let _hitDirTimer = null;

    let _hudLastUpdate = 0;
    function updateHUD(dt, force) {
        if (!BR.active) return;
        // Perf: the HUD does ~25 DOM lookups/writes; ~12 Hz is visually identical.
        const _hudNow = now();
        if (!force && _hudNow - _hudLastUpdate < 80) return;
        _hudLastUpdate = _hudNow;
        setText('br-alive-count', BR.aliveCount);
        setText('br-kills-count', BR.playerKills);
        setText('br-damage-count', Math.round(BR.damageDealt));

        // Zone widget
        const zw = document.getElementById('br-zone-widget');
        const z = BR.zone;
        const phases = D.ZONE_PHASES;
        if (zw) {
            const isFinal = z.phase >= phases.length - 1 && (z.shrinking || z.closed);
            zw.classList.toggle('waiting', !z.shrinking && !isFinal);
            zw.classList.toggle('shrinking', !!z.shrinking);
            zw.classList.toggle('final', !!isFinal);
            zw.dataset.phase = String(Math.min(phases.length, z.phase + 1));
        }
        const phaseLabel = z.closed ? 'FINAL ZONE' : ('PHASE ' + Math.min(phases.length, z.phase + 1));
        setText('br-zone-phase', phaseLabel);
        setText('br-zone-status', z.closed ? 'ZONE CLOSED' : (z.shrinking ? 'BLUE ZONE CLOSING' : 'NEXT ZONE IN'));
        setText('br-zone-timer', z.closed ? '00:00' : fmtClock(z.timer));
        const nextFill = document.getElementById('br-zone-nextfill');
        if (nextFill) {
            const cfg = phases[Math.min(z.phase, phases.length - 1)];
            const pct = z.closed ? 100 : (z.shrinking ? (1 - clamp(z.timer / Math.max(1, cfg.shrinkTime), 0, 1)) : (1 - clamp(z.timer / Math.max(1, cfg.waitTime), 0, 1))) * 100;
            nextFill.style.width = clamp(pct, 0, 100).toFixed(1) + '%';
        }
        const zDistEl = document.getElementById('br-zone-dist');
        if (zDistEl) {
            const pos = BR.getPlayerPos();
            const dFromCenter = dist2D(pos.x, pos.z, z.center.x, z.center.y);
            const outsideCur = dFromCenter > z.radius;
            const dToSafe = dist2D(pos.x, pos.z, z.nextCenter.x, z.nextCenter.y) - z.nextRadius;
            if (outsideCur) {
                zDistEl.textContent = 'OUTSIDE ZONE · ' + Math.max(1, Math.round(dFromCenter - z.radius)) + 'm';
                zDistEl.classList.add('danger');
                zDistEl.classList.remove('warn');
            } else if (!z.closed && dToSafe > 2) {
                zDistEl.textContent = Math.round(dToSafe) + 'm TO NEXT SAFE';
                zDistEl.classList.add('warn');
                zDistEl.classList.remove('danger');
            } else {
                zDistEl.textContent = 'IN SAFE ZONE';
                zDistEl.classList.remove('danger', 'warn');
            }
        }

        // Armor / boost / backpack chips
        const p = BR.player;
        updateArmorChip('br-vest-chip', p.vest, 'V');
        updateArmorChip('br-helmet-chip', p.helmet, 'H');
        const bpChip = document.getElementById('br-backpack-chip');
        if (bpChip) {
            bpChip.classList.toggle('empty', !p.backpackLevel);
            const lvl = bpChip.querySelector('.br-armor-lvl');
            if (lvl) lvl.textContent = String(p.backpackLevel || 0);
            const cap = bpChip.querySelector('.br-backpack-cap');
            if (cap) cap.textContent = Math.round(p.usedWeight || 0) + '/' + (p.capacity || 80);
        }
        const boostFill = document.getElementById('br-boost-fill');
        if (boostFill) boostFill.style.width = clamp(p.boostMeter || 0, 0, 100) + '%';
        setText('br-boost-value', Math.round(p.boostMeter || 0));
        const qHeal = document.getElementById('br-quick-heal');
        if (qHeal) {
            const items = p.items || {};
            const medCnt = (items.medkit || 0) + (items.firstaid || 0) + (items.bandage || 0);
            const b = qHeal.querySelector('b');
            if (b) b.textContent = String(medCnt);
            qHeal.classList.toggle('empty', medCnt <= 0);
        }
        const qBoost = document.getElementById('br-quick-boost');
        if (qBoost) {
            const items = p.items || {};
            const boostCnt = (items.painkiller || 0) + (items.energydrink || 0);
            const b = qBoost.querySelector('b');
            if (b) b.textContent = String(boostCnt);
            qBoost.classList.toggle('empty', boostCnt <= 0);
        }

        // Flight HUD
        updateFlightHUD();

        // Cast bar
        updateCastHUD();

        // Compass (throttled)
        if (force || now() - _hudLastCompass > 70) { _hudLastCompass = now(); drawCompass(); }

        // Big map live update
        if (BR.ui.bigMapOpen && (force || now() - (BR.ui._lastBigMap || 0) > 140)) {
            BR.ui._lastBigMap = now();
            drawBigMap();
        }
        if (BR.ui.inventoryOpen && now() - _invLastRender > 380) refreshInventory(false);
    }

    function updateArmorChip(id, gear, fallbackIcon) {
        const chip = document.getElementById(id);
        if (!chip) return;
        chip.classList.toggle('empty', !gear);
        const lvl = chip.querySelector('.br-armor-lvl');
        if (lvl) lvl.textContent = gear ? String(gear.level || 1) : '0';
        const fill = chip.querySelector('.br-armor-hpfill');
        if (fill) fill.style.width = gear ? Math.round((Math.max(0, gear.hp || 0) / Math.max(1, gear.maxHp || 1)) * 100) + '%' : '0%';
    }

    function updateCastHUD() {
        const bar = document.getElementById('br-cast-bar');
        if (!bar) return;
        const loot = window.BRLoot;
        let info = null;
        try { if (loot && typeof loot.getCastInfo === 'function') info = loot.getCastInfo(BR); } catch (e) {}
        if (!info && BR.medicalCast) {
            const elapsed = now() - BR.medicalCast.startTime;
            const dur = BR.medicalCast.duration || 1;
            info = { active: elapsed < dur, itemId: BR.medicalCast.itemId, name: BR.medicalCast.name, pct: clamp(elapsed / dur, 0, 1) };
        }
        if (info && info.active) {
            show(bar);
            const fill = document.getElementById('br-cast-fill');
            if (fill) fill.style.width = Math.round((info.pct || 0) * 100) + '%';
            setText('br-cast-text', 'USING ' + String(info.name || info.itemId || 'ITEM').toUpperCase());
        } else {
            hide(bar);
        }
    }

    function drawCompass() {
        const canvas = document.getElementById('br-compass-ticks');
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const W = canvas.width, H = canvas.height, cx = W / 2;
        ctx.clearRect(0, 0, W, H);
        const bridge = window.BRBridge;
        const yaw = bridge ? bridge.baseYaw : 0;
        let bearing = ((-yaw * 180 / Math.PI) % 360 + 360) % 360;
        const pxPerDeg = W / (COMPASS_RANGE * 2);
        const cardinal = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const start = Math.floor(bearing - COMPASS_RANGE);
        const end = Math.ceil(bearing + COMPASS_RANGE);
        for (let deg = start; deg <= end; deg++) {
            const norm = ((deg % 360) + 360) % 360;
            const x = cx + (deg - bearing) * pxPerDeg;
            if (x < -20 || x > W + 20) continue;
            const major = norm % 45 === 0;
            const mid = norm % 15 === 0;
            ctx.strokeStyle = major ? 'rgba(255,255,255,0.92)' : (mid ? 'rgba(255,255,255,0.48)' : 'rgba(255,255,255,0.22)');
            ctx.lineWidth = major ? 2 : 1;
            ctx.beginPath();
            ctx.moveTo(x, H - (major ? 13 : 7));
            ctx.lineTo(x, H - 2);
            ctx.stroke();
            if (major) {
                ctx.fillStyle = (norm === 0 || norm === 90 || norm === 180 || norm === 270) ? '#00FFC8' : 'rgba(255,255,255,0.88)';
                ctx.font = '700 12px "JetBrains Mono", "Inter", sans-serif';
                ctx.fillText(cardinal[norm] || String(norm), x, 9);
                if (norm % 90 !== 0) {
                    ctx.fillStyle = 'rgba(255,255,255,0.52)';
                    ctx.font = '600 9px "JetBrains Mono", "Inter", sans-serif';
                    ctx.fillText(String(norm), x, 22);
                }
            }
        }
        // Player waypoint marker + directional gunshot blips on compass
        const pPos = BR.getPlayerPos();
        if (BR.marker) {
            const dx = BR.marker.x - pPos.x;
            const dz = BR.marker.z - pPos.z;
            const wBearing = ((Math.atan2(dx, -dz) * 180 / Math.PI) % 360 + 360) % 360;
            let diff = wBearing - bearing;
            while (diff > 180) diff -= 360;
            while (diff < -180) diff += 360;
            if (Math.abs(diff) <= COMPASS_RANGE) {
                const mx = cx + diff * pxPerDeg;
                ctx.fillStyle = '#00FFC8';
                ctx.strokeStyle = '#041218';
                ctx.lineWidth = 1.5;
                ctx.beginPath();
                ctx.moveTo(mx, 2); ctx.lineTo(mx + 5, 8); ctx.lineTo(mx, 14); ctx.lineTo(mx - 5, 8); ctx.closePath();
                ctx.fill(); ctx.stroke();
            }
        }
        const tNow = now();
        if (Array.isArray(BR.gunshotBlips) && BR.gunshotBlips.length) {
            for (let i = BR.gunshotBlips.length - 1; i >= 0; i--) {
                const bl = BR.gunshotBlips[i];
                const age = tNow - bl.time;
                if (age >= 1800) { BR.gunshotBlips.splice(i, 1); continue; }
                const dx = bl.x - pPos.x;
                const dz = bl.z - pPos.z;
                const wBearing = ((Math.atan2(dx, -dz) * 180 / Math.PI) % 360 + 360) % 360;
                let diff = wBearing - bearing;
                while (diff > 180) diff -= 360;
                while (diff < -180) diff += 360;
                if (Math.abs(diff) <= COMPASS_RANGE) {
                    const bx = cx + diff * pxPerDeg;
                    const alpha = Math.max(0.1, 1 - age / 1800);
                    ctx.fillStyle = 'rgba(255, 68, 84, ' + alpha.toFixed(2) + ')';
                    ctx.beginPath();
                    ctx.moveTo(bx, 2); ctx.lineTo(bx + 4, 10); ctx.lineTo(bx - 4, 10); ctx.closePath();
                    ctx.fill();
                }
            }
        }
        // center caret
        ctx.fillStyle = '#00FFC8';
        ctx.beginPath(); ctx.moveTo(cx, H); ctx.lineTo(cx - 4, H - 6); ctx.lineTo(cx + 4, H - 6); ctx.closePath(); ctx.fill();
        setText('br-compass-deg', String(Math.round(bearing)).padStart(3, '0') + '°');
    }

    BR.reportGunshot = function (pos, isSuppressed) {
        if (!BR.active || !pos || isSuppressed) return;
        const pPos = BR.getPlayerPos();
        if (dist2D(pPos.x, pPos.z, pos.x, pos.z) > 90) return;
        if (!Array.isArray(BR.gunshotBlips)) BR.gunshotBlips = [];
        BR.gunshotBlips.push({ x: pos.x, z: pos.z, time: now() });
        if (BR.gunshotBlips.length > 6) BR.gunshotBlips.shift();
    };

    function toast(text, ms) {
        const node = document.getElementById('br-toast');
        if (!node) return;
        node.textContent = text;
        node.classList.remove('hidden');
        if (BR.ui.toastTimer) clearTimeout(BR.ui.toastTimer);
        BR.ui.toastTimer = setTimeout(() => node.classList.add('hidden'), ms || 2600);
    }

    function damageFlash() {
        const f = document.getElementById('br-damage-flash');
        if (!f) return;
        f.classList.remove('active');
        void f.offsetWidth;
        f.classList.add('active');
    }

    function showHitDirection(source) {
        if (typeof window !== 'undefined' && window.UIBridge && window.UIStore) {
            const node = document.getElementById('br-hit-direction');
            if (node) hide(node);
            return;
        }
        let angle = null;
        const pos = (source && source.bot && source.bot.mesh) ? source.bot.mesh.position
            : (source && source.pos) ? source.pos
                : null;
        if (pos) {
            const p = BR.getPlayerPos();
            const bridge = window.BRBridge;
            const yaw = bridge ? bridge.baseYaw : 0;
            const dx = pos.x - p.x, dz = pos.z - p.z;
            // World bearing of the source relative to player facing.
            const srcBearing = Math.atan2(dx, -dz);
            const forwardBearing = Math.atan2(-Math.sin(yaw), -Math.cos(yaw));
            let rel = srcBearing - forwardBearing;
            while (rel > Math.PI) rel -= Math.PI * 2;
            while (rel < -Math.PI) rel += Math.PI * 2;
            angle = rel * 180 / Math.PI;
        }
        const node = document.getElementById('br-hit-direction');
        if (!node) return;
        if (angle == null) { hide(node); return; }
        const arrow = node.querySelector('.br-hit-arrow');
        if (arrow) arrow.style.transform = 'translate(-50%,-50%) rotate(' + angle.toFixed(0) + 'deg)';
        node.classList.remove('hidden', 'active');
        void node.offsetWidth;
        node.classList.add('active');
        node.style.opacity = '1';
        if (_hitDirTimer) clearTimeout(_hitDirTimer);
        _hitDirTimer = setTimeout(() => {
            node.style.opacity = '0';
            node.classList.remove('active');
        }, 700);
    }

    function showEliminationBanner(killer, victim, isPlayerKill) {
        const el2 = document.getElementById('br-eliminated-banner');
        if (!el2) return;
        el2.querySelector('.br-elim-killer').textContent = killer || 'HOSTILE';
        el2.querySelector('.br-elim-victim').textContent = victim || 'TARGET';
        el2.classList.toggle('player-kill', !!isPlayerKill);
        el2.classList.remove('hidden');
        if (BR.ui._elimTimer) clearTimeout(BR.ui._elimTimer);
        BR.ui._elimTimer = setTimeout(() => el2.classList.add('hidden'), 2800);
    }

    /* =====================================================================
       14. DAMAGE, ELIMINATION, VICTORY / DEFEAT
       ===================================================================== */
    function aliveBotCount() {
        try {
            const api = moduleApi('BRBots');
            if (api && typeof api.getAliveCount === 'function') return Math.max(0, api.getAliveCount(BR) | 0);
        } catch (e) {}
        return Math.max(0, BR.bots.alive | 0);
    }

    function recomputeAlive() {
        const bots = aliveBotCount();
        BR.bots.alive = bots;
        // The player counts as alive unless the host game marked them dead. On victory the state is
        // ENDED while the player is still standing, so the ALIVE counter must show 1 (not 0).
        const playerAlive = !window.isDead ? 1 : 0;
        let remotesAlive = 0;
        if (window.MP && window.MP.active && window.MP.remotes) {
            if (window.MP.remotes.size > 0) BR.hadHumanOpponents = true;
            window.MP.remotes.forEach(r => {
                if (r && r.state !== 'RAGDOLL' && r.health > 0) remotesAlive++;
            });
        }
        BR.aliveCount = bots + playerAlive + remotesAlive;
        if (BR.fillBots === false) {
            BR.totalPlayers = Math.max(BR.totalPlayers || 1, BR.aliveCount);
        }
        return BR.aliveCount;
    }

    BR.onPlayerDamaged = function (amount, source) {
        if (!BR.active || BR.state === 'ENDED' || BR.state === 'SPECTATING') return;
        BR.stats.damageTaken += Math.max(0, amount || 0);
        if (source && !source.isZone && (source.bot || source.name)) {
            const b = source.bot || null;
            const bd = b && b.brData ? b.brData : null;
            const armorParts = [];
            if (bd && bd.helmet) armorParts.push('H' + (bd.helmet.level || 1));
            if (bd && bd.vest) armorParts.push('V' + (bd.vest.level || 1));
            BR.lastKiller = {
                name: source.name || (b && b.name) || 'HOSTILE',
                weapon: source.weapon || (bd && bd.weapon) || 'RIFLE',
                headshot: !!source.headshot,
                bot: b,
                hp: b ? Math.max(0, Math.round(b.health || 0)) : null,
                armor: armorParts.join(' / ')
            };
        }
        BR.player.health = window.health;
        damageFlash();
        showHitDirection(source || null);
        updateHUD(0, true);
        if (BR.ui && BR.ui.inventoryOpen && typeof refreshInventory === 'function') {
            refreshInventory(true);
        }
        if (!(source && source.isZone) && window.BRLoot && typeof window.BRLoot.interruptCast === 'function') {
            try { window.BRLoot.interruptCast(BR); } catch (e) {}
        }
    };
    BR.updateHUD = updateHUD;

    function onPlayerDiedInBR() {
        if (!BR.active || BR.state === 'ENDED' || BR.state === 'SPECTATING') return;
        const bots = aliveBotCount();
        let remotesAlive = 0;
        if (window.MP && window.MP.active && window.MP.remotes) {
            window.MP.remotes.forEach(r => {
                if (r && r.state !== 'RAGDOLL' && r.health > 0) remotesAlive++;
            });
        }
        BR.state = 'ENDED';
        toggleInventory(false, false);
        toggleBigMap(false, false);
        if (BR.ui) {
            BR.ui.pauseOpen = false;
            BR.ui._pauseClosedAt = now();
        }
        try {
            const st = window.UIStore?.getState?.();
            if (st && st.screen === 'paused') window.UIStore.setScreen('playing');
        } catch (e) {}
        BR.placement = Math.max(1, bots + remotesAlive + 1);
        BR.matchStats = {
            kills: BR.playerKills,
            damage: Math.round(BR.damageDealt),
            placement: BR.placement,
            time: Math.round((now() - BR.matchStartTime) / 1000),
            damageTaken: Math.round(BR.stats.damageTaken)
        };
        if (BR.lastKiller && BR.lastKiller.bot) {
            const kb = BR.lastKiller.bot;
            const kbd = kb.brData || {};
            const armorParts = [];
            if (kbd.helmet) armorParts.push('H' + (kbd.helmet.level || 1));
            if (kbd.vest) armorParts.push('V' + (kbd.vest.level || 1));
            BR.lastKiller.hp = Math.max(0, Math.round(kb.health || 0));
            BR.lastKiller.armor = armorParts.join(' / ');
        }
        try { window.BRAudio && window.BRAudio.stop && window.BRAudio.stop('zone_hum'); } catch (e) {}
        stopFlightLoops();
        audio('death');
        if (typeof window.playDeathSound === 'function') { try { window.playDeathSound(); } catch (e) {} }
        if (window.CaseSystem && typeof window.CaseSystem.onMatchEnd === 'function') {
            try { window.CaseSystem.onMatchEnd({ won: false, mode: 'BR' }); } catch (e) {}
        }
        hide(document.getElementById('br-prompt'));
        hide(document.getElementById('br-cast-bar'));
        showFlightHUD(false);
        recomputeAlive();
        updateHUD(0, true);
        if (window.PostMatch && typeof window.PostMatch.triggerMatchEnd === 'function') {
            const killerSub = BR.lastKiller
                ? ('ELIMINATED BY ' + String(BR.lastKiller.name).toUpperCase() + ' (' + String(BR.lastKiller.weapon || 'RIFLE').toUpperCase() + (BR.lastKiller.headshot ? ' · HEADSHOT' : '') + ')')
                : 'BETTER LUCK NEXT DROP · CITY MAP';
            window.PostMatch.triggerMatchEnd({
                mode: 'BATTLE_ROYALE',
                map: 'citymap',
                outcome: 'DEFEAT',
                badge: `BATTLE ROYALE · ELIMINATED (#${BR.placement} / ${BR.totalPlayers})`,
                title: `#${BR.placement} / ${BR.totalPlayers}`,
                subtitle: killerSub,
                killerInfo: BR.lastKiller ? {
                    name: BR.lastKiller.name,
                    weapon: BR.lastKiller.weapon,
                    headshot: BR.lastKiller.headshot,
                    hp: BR.lastKiller.hp,
                    armor: BR.lastKiller.armor
                } : null,
                canSpectate: bots > 0,
                sbMeta: `${BR.totalPlayers} SURVIVORS · CITY MAP`,
                stats: [
                    { label: 'PLACEMENT', val: `#${BR.placement} / ${BR.totalPlayers}` },
                    { label: 'KILLS', val: String(BR.matchStats.kills) },
                    { label: 'DAMAGE DEALT', val: String(BR.matchStats.damage) },
                    { label: 'SURVIVED', val: Math.floor(BR.matchStats.time / 60) + 'm ' + (BR.matchStats.time % 60) + 's' }
                ]
            });
            console.log('[BR] Player eliminated - placement #' + BR.placement);
            return;
        }
        const def = document.getElementById('br-gameover-modal');
        if (def) {
            setText('br-rank-display', '#' + BR.placement + ' / ' + BR.totalPlayers);
            setText('br-go-kills', BR.matchStats.kills);
            setText('br-go-damage', BR.matchStats.damage);
            setText('br-go-time', Math.floor(BR.matchStats.time / 60) + 'm ' + (BR.matchStats.time % 60) + 's');
            setText('br-go-taken', BR.matchStats.damageTaken);
            show(def);
        }
        try { if (window.controls) window.controls.unlock(); } catch (e) {}
        hide(document.getElementById('main-menu'));
        console.log('[BR] Player eliminated - placement #' + BR.placement);
    }

    function triggerVictory() {
        if (!BR.active || BR.state === 'ENDED') return;
        BR.state = 'ENDED';
        if (BR.spectate) BR.spectate.active = false;
        hide(document.getElementById('br-spectate-hint'));
        toggleInventory(false, false);
        toggleBigMap(false, false);
        BR.placement = 1;
        BR.matchStats = {
            kills: BR.playerKills,
            damage: Math.round(BR.damageDealt),
            placement: 1,
            time: Math.round((now() - BR.matchStartTime) / 1000),
            damageTaken: Math.round(BR.stats.damageTaken)
        };
        try { window.BRAudio && window.BRAudio.stop && window.BRAudio.stop('zone_hum'); } catch (e) {}
        stopFlightLoops();
        audio('victory');
        if (typeof window.playVictorySound === 'function') { try { window.playVictorySound(); } catch (e) {} }
        if (window.CaseSystem && typeof window.CaseSystem.onMatchEnd === 'function') {
            try { window.CaseSystem.onMatchEnd({ won: true, mode: 'BR' }); } catch (e) {}
        }
        hide(document.getElementById('br-prompt'));
        hide(document.getElementById('br-cast-bar'));
        showFlightHUD(false);
        recomputeAlive();
        updateHUD(0, true);
        if (window.PostMatch && typeof window.PostMatch.triggerMatchEnd === 'function') {
            window.PostMatch.triggerMatchEnd({
                mode: 'BATTLE_ROYALE',
                map: 'citymap',
                outcome: 'VICTORY',
                badge: `#1 / ${BR.totalPlayers} · CHAMPION`,
                title: 'WINNER WINNER CHICKEN DINNER!',
                subtitle: 'LAST SURVIVOR STANDING · CITY MAP',
                sbMeta: `${BR.totalPlayers} SURVIVORS · CITY MAP`,
                stats: [
                    { label: 'PLACEMENT', val: '#1' },
                    { label: 'KILLS', val: String(BR.matchStats.kills) },
                    { label: 'DAMAGE DEALT', val: String(BR.matchStats.damage) },
                    { label: 'SURVIVED', val: Math.floor(BR.matchStats.time / 60) + 'm ' + (BR.matchStats.time % 60) + 's' }
                ]
            });
            console.log('[BR] WINNER WINNER CHICKEN DINNER!');
            return;
        }
        const vic = document.getElementById('br-victory-modal');
        if (vic) {
            setText('br-vic-kills', BR.matchStats.kills);
            setText('br-vic-damage', BR.matchStats.damage);
            setText('br-vic-time', Math.floor(BR.matchStats.time / 60) + 'm ' + (BR.matchStats.time % 60) + 's');
            setText('br-vic-placement', '#1');
            show(vic);
        }
        try { if (window.controls) window.controls.unlock(); } catch (e) {}
        hide(document.getElementById('main-menu'));
        console.log('[BR] WINNER WINNER CHICKEN DINNER!');
    }

    function getAliveSpectateList() {
        return (BR.bots.list || []).filter(b => b && !b.isDead && b.state !== 'RAGDOLL' && b.health > 0 && b.mesh);
    }

    function renderSpectateHint(bot) {
        const hint = document.getElementById('br-spectate-hint');
        if (!hint) return;
        if (!bot) { hide(hint); return; }
        const bd = bot.brData || {};
        const wep = String(bd.weapon || 'RIFLE').toUpperCase();
        const hp = Math.max(0, Math.round(bot.health || 0));
        hint.textContent = 'SPECTATING: ' + (bot.name || 'SURVIVOR') + ' · HP ' + hp + ' · ' + wep + ' · KILLS ' + (bot.kills || 0) + '   |   [LMB/RMB] CYCLE · [ESC] MENU';
        show(hint);
    }

    function enterSpectatorMode() {
        const alive = getAliveSpectateList();
        if (!BR.active || !alive.length) return false;
        BR.state = 'SPECTATING';
        BR.spectate.active = true;
        let startIdx = 0;
        if (BR.lastKiller && BR.lastKiller.bot) {
            const kIdx = alive.indexOf(BR.lastKiller.bot);
            if (kIdx !== -1) startIdx = kIdx;
        }
        BR.spectate.targetIdx = startIdx;
        const target = alive[startIdx];
        if (target && target.mesh) {
            BR.spectate.camPos.copy(target.mesh.position).add(new Vector3(0, 3.2, 5.2));
        }
        const baseHud = document.getElementById('hud');
        if (baseHud) baseHud.classList.remove('hidden');
        const brHud = document.getElementById('br-hud-root');
        if (brHud) show(brHud);
        const bridge = window.BRBridge;
        if (bridge && bridge.gunGroup) bridge.gunGroup.visible = false;
        try { if (window.controls && !document.pointerLockElement) window.controls.lock(); } catch (e) {}
        renderSpectateHint(target);
        return true;
    }

    function cycleSpectateTarget(dir) {
        const alive = getAliveSpectateList();
        if (!alive.length) { exitSpectatorMode(); return null; }
        const step = dir < 0 ? -1 : 1;
        BR.spectate.targetIdx = ((BR.spectate.targetIdx + step) % alive.length + alive.length) % alive.length;
        const target = alive[BR.spectate.targetIdx];
        renderSpectateHint(target);
        return target;
    }

    function exitSpectatorMode() {
        if (!BR.spectate || !BR.spectate.active) return;
        BR.spectate.active = false;
        BR.state = 'ENDED';
        hide(document.getElementById('br-spectate-hint'));
        try { if (window.controls && document.pointerLockElement) window.controls.unlock(); } catch (e) {}
        quitToMenu();
    }

    function isPlayerSpectating() {
        return Boolean(BR.active && BR.state === 'SPECTATING' && BR.spectate && BR.spectate.active);
    }

    function updateSpectator(dt) {
        if (!isPlayerSpectating()) return;
        const alive = getAliveSpectateList();
        if (!alive.length) {
            exitSpectatorMode();
            return;
        }
        if (BR.spectate.targetIdx >= alive.length) BR.spectate.targetIdx = 0;
        const bot = alive[BR.spectate.targetIdx];
        const bridge = window.BRBridge;
        if (bot && bot.mesh && window.controls && window.controls.getObject) {
            const yawObj = window.controls.getObject();
            const yaw = (bridge ? bridge.baseYaw : 0) + (BR.spectate.yawOffset || 0);
            const pitch = clamp(bridge ? bridge.basePitch : -0.22, -1.1, 0.35);
            const dist = 4.8;
            const horiz = dist * Math.cos(pitch);
            const desiredX = bot.mesh.position.x + Math.sin(yaw) * horiz;
            const desiredZ = bot.mesh.position.z + Math.cos(yaw) * horiz;
            const desiredY = Math.max(bot.mesh.position.y + 1.4, bot.mesh.position.y + 2.4 - Math.sin(pitch) * dist);
            const lerpK = Math.min(1, (dt || 0.016) * 10);
            BR.spectate.camPos.x += (desiredX - BR.spectate.camPos.x) * lerpK;
            BR.spectate.camPos.y += (desiredY - BR.spectate.camPos.y) * lerpK;
            BR.spectate.camPos.z += (desiredZ - BR.spectate.camPos.z) * lerpK;
            yawObj.position.copy(BR.spectate.camPos);
            yawObj.rotation.y = yaw;
            if (bridge && bridge.gunGroup) bridge.gunGroup.visible = false;
        }
        if (now() % 400 < 40) renderSpectateHint(bot);
    }

    BR.notifyElimination = function (payload) {
        if (!BR.active || BR.state === 'ENDED') return;
        const p = payload || {};
        const victimName = p.victimName || 'SURVIVOR';
        const killerName = p.killerName || 'ENV';
        const weapon = String(p.weapon || 'HAZARD').toUpperCase();
        const isPlayerKill = /^(YOU|PHANTOM-1)$/.test(killerName) || (window.MP && killerName === window.MP.myName);
        // Death crate with the victim's loot.
        if (p.victimPos && window.BRLoot && typeof window.BRLoot.createDeathCrate === 'function') {
            try { window.BRLoot.createDeathCrate(BR, p.victimPos.clone ? p.victimPos.clone() : p.victimPos, p.items || {}, victimName); } catch (e) { console.warn('[BR] crate failed', e); }
        }
        if (typeof window.addKillFeedEntry === 'function') {
            try { window.addKillFeedEntry(killerName, weapon, victimName, { isHeadshot: !!p.isHeadshot, isEnemyKill: !isPlayerKill, isSelf: isPlayerKill }); } catch (e) {}
        }
        if (isPlayerKill) {
            BR.playerKills++;
            audio('kill');
        }
        if (isPlayerKill || p.isPlayerVictim) {
            showEliminationBanner(killerName, victimName, isPlayerKill);
        }
        recomputeAlive();
        updateHUD(0, true);
        // Only declare victory when the match had opponents (bots or human peers)
        if (!window.isDead && BR.state !== 'SPECTATING' && BR.aliveCount <= 1 && ((BR.bots.list || []).length >= 1 || BR.hadHumanOpponents)) triggerVictory();
    };

    /* =====================================================================
       15. HOST GAME DELEGATION HOOKS
       ===================================================================== */
    BR.updateBot = function (bot, dt, playerPos) {
        if (!BR.active) return;
        if (BR.state === 'ENDED') return;
        const api = moduleApi('BRBots');
        if (api && typeof api.updateBot === 'function') {
            try { api.updateBot(BR, bot, dt, playerPos); } catch (e) { console.warn('[BR] bot update failed', e); }
        }
    };

    BR.onBotDamaged = function (bot, amount, isHeadshot, hitPoint, partName, killLabel) {
        if (!BR.active || BR.state === 'ENDED') return false;
        const api = moduleApi('BRBots');
        if (api && typeof api.onBotDamaged === 'function') {
            try { return api.onBotDamaged(BR, bot, amount, isHeadshot, hitPoint, partName, killLabel); } catch (e) { console.warn('[BR] bot damage failed', e); return false; }
        }
        return false;
    };

    BR.tryBotLoot = function (bot, ref) {
        if (!BR.active) return { ok: false };
        const loot = window.BRLoot;
        try {
            if (loot && typeof loot.botPickup === 'function') return loot.botPickup(BR, ref);
            if (loot && typeof loot.pickup === 'function') {
                const res = loot.pickup(BR, ref);
                return res || { ok: false };
            }
        } catch (e) { console.warn('[BR] bot loot failed', e); }
        return { ok: false };
    };

    /* =====================================================================
       16. MAIN FRAME UPDATE
       ===================================================================== */
    function update(delta) {
        if (!BR.active) return;
        const dt = Math.min(Math.max(delta || 0.016, 0), 0.1);
        const paused = false; // Match keeps going in real-time even when pause or map UI is open

        if (BR.state === 'ENDED') {
            updateHUD(dt);
            return;
        }

        if (BR.state !== 'PLANE' && BR.state !== 'FREEFALL' && BR.state !== 'PARACHUTE') {
            // Track airborne peak Y in PLAYING so manual parachute redeploy requires falling a real height.
            const bridge = window.BRBridge;
            const yawObj = window.controls ? window.controls.getObject() : null;
            if (yawObj && BR.flight) {
                const isGrounded = (bridge && bridge.isGrounded !== undefined) ? bridge.isGrounded : window.isGrounded;
                if (isGrounded || typeof BR.flight._airbornePeakY !== 'number' || yawObj.position.y > BR.flight._airbornePeakY) {
                    BR.flight._airbornePeakY = yawObj.position.y;
                }
            }
            // Regular gameplay systems. (Flight motion is stepped by the host game loop branch.)
            updateZone(dt);
            if (!paused) {
                updateAirdrops(dt);
                const botsApi = moduleApi('BRBots');
                if (botsApi && typeof botsApi.update === 'function') {
                    try { botsApi.update(BR, dt); } catch (e) { console.warn('[BR] bots update failed', e); }
                }
                const lootApi = window.BRLoot;
                if (lootApi && typeof lootApi.update === 'function') {
                    try { lootApi.update(BR, dt); } catch (e) { console.warn('[BR] loot update failed', e); }
                }
                if (lootApi && typeof lootApi.applyToGame === 'function') {
                    try { lootApi.applyToGame(BR); } catch (e) {}
                }
                const _nowInteract = now();
                if (_nowInteract - _lastInteractTick >= 60) {
                    _lastInteractTick = _nowInteract;
                    try { updateInteractions(dt); } catch (e) { console.warn('[BR] updateInteractions error:', e); }
                }
            }
            recomputeAlive();
            if (!window.isDead && BR.state !== 'SPECTATING' && BR.aliveCount <= 1 && ((BR.bots.list || []).length >= 1 || BR.hadHumanOpponents)) triggerVictory();
        } else {
            // Flight: keep the zone clock running, keep bots dropping, update the HUD.
            updateZone(dt);
            const botsApi = moduleApi('BRBots');
            if (botsApi && typeof botsApi.update === 'function') {
                try { botsApi.update(BR, dt); } catch (e) {}
            }
        }

        BR.stats.survivalTime = (now() - BR.matchStartTime) / 1000;
        BR.player.health = window.health;
        if (window.BRAudio && typeof window.BRAudio.update === 'function') {
            try { window.BRAudio.update(BR, dt); } catch (e) {}
        }
        updateHUD(dt);
    }

    /* =====================================================================
       17. INPUT & POINTER LOCK HANDLING
       ===================================================================== */
    function stopEvent(e) {
        try { e.preventDefault(); e.stopImmediatePropagation(); } catch (err) {}
    }

    function pickQuickMedicalId(type) {
        const items = (BR.player && BR.player.items) || {};
        if (type === 'heal') {
            const hp = typeof window.health === 'number' ? window.health : 100;
            if (hp < 75 && (items.firstaid || 0) > 0) return 'firstaid';
            if ((items.medkit || 0) > 0 && hp < 95) return 'medkit';
            if ((items.bandage || 0) > 0 && hp < 75) return 'bandage';
            if ((items.firstaid || 0) > 0) return 'firstaid';
            if ((items.medkit || 0) > 0) return 'medkit';
            if ((items.bandage || 0) > 0) return 'bandage';
            return null;
        }
        if ((items.painkiller || 0) > 0) return 'painkiller';
        if ((items.energydrink || 0) > 0) return 'energydrink';
        return null;
    }

    function triggerQuickMedical(type) {
        const loot = window.BRLoot;
        if (!loot || typeof loot.useMedical !== 'function') return;
        const id = pickQuickMedicalId(type);
        if (!id) {
            toast(type === 'heal' ? 'NO HEALS IN BACKPACK' : 'NO BOOSTS IN BACKPACK', 1600);
            return;
        }
        const res = loot.useMedical(BR, id);
        if (res && !res.ok && res.reason) {
            toast(String(res.reason).toUpperCase(), 1600);
        }
    }

    function initInput() {
        let altKeyHeld = false;
        window.addEventListener('blur', () => { altKeyHeld = false; });
        window.addEventListener('keyup', (e) => {
            if (e.code === 'AltLeft' || e.code === 'AltRight' || e.key === 'Alt') {
                altKeyHeld = false;
                if (BR.active) {
                    try { e.preventDefault(); } catch (err) {}
                }
            }
        }, true);

        window.addEventListener('keydown', (e) => {
            const code = e.code;
            const keyLower = (e.key || '').toLowerCase();
            if (code === 'AltLeft' || code === 'AltRight' || e.key === 'Alt') {
                altKeyHeld = true;
                if (BR.active) {
                    try { e.preventDefault(); } catch (err) {}
                }
            }

            // Loot vision toggle keybind combination: Alt+L or Alt+X (or Ctrl+Shift+L)
            const isLootVisionKey = (code === 'KeyL' || code === 'KeyX' || keyLower === 'l' || keyLower === 'x');
            if (!e.repeat && isLootVisionKey && ((e.altKey || altKeyHeld) || (e.ctrlKey && e.shiftKey))) {
                if (BR.active || BR.enabled) {
                    stopEvent(e);
                    if (window.BRLoot && typeof window.BRLoot.toggleLootVision === 'function') {
                        window.BRLoot.toggleLootVision();
                    }
                    return;
                }
            }

            if (!BR.active) return;

            // --- Overlay navigation takes priority ---
            if (BR.ui.inventoryOpen || BR.ui.bigMapOpen || BR.ui.pauseOpen) {
                if (e.repeat) { stopEvent(e); return; }
                if (code === 'Tab' || code === 'KeyI') {
                    stopEvent(e);
                    if (BR.ui.inventoryOpen) toggleInventory(false); else toggleInventory(true);
                    return;
                }
                if (code === 'KeyM') {
                    stopEvent(e);
                    if (BR.ui.bigMapOpen) toggleBigMap(false); else toggleBigMap(true);
                    return;
                }
                if (code === 'Escape') {
                    stopEvent(e);
                    if (BR.ui.inventoryOpen) toggleInventory(false);
                    else if (BR.ui.bigMapOpen) toggleBigMap(false);
                    else if (now() - (BR.ui._pauseOpenedAt || 0) >= 250) closePause(true);
                    return;
                }
                return;
            }

            if (BR.state === 'SPECTATING') {
                if (code === 'Escape') {
                    stopEvent(e);
                    exitSpectatorMode();
                } else if (code === 'ArrowRight' || code === 'KeyD') {
                    stopEvent(e);
                    cycleSpectateTarget(1);
                } else if (code === 'ArrowLeft' || code === 'KeyA') {
                    stopEvent(e);
                    cycleSpectateTarget(-1);
                }
                return;
            }

            if (BR.state === 'PLANE') {
                if (code === 'KeyM') { stopEvent(e); toggleBigMap(true); return; }
                if (code === 'KeyF' || code === 'Space' || code === 'KeyE' || code === 'Enter') {
                    stopEvent(e);
                    jumpFromPlane();
                    return;
                }
            }
            if (BR.state === 'FREEFALL' || BR.state === 'PARACHUTE') {
                if (code === 'KeyM') { stopEvent(e); toggleBigMap(true); return; }
                if (BR.state === 'FREEFALL' && (code === 'KeyF' || code === 'Space')) {
                    stopEvent(e);
                    deployParachute();
                    return;
                }
            }
            if (BR.state === 'PLAYING') {
                if (code === 'KeyF' && canManualDeployParachute()) {
                    stopEvent(e);
                    deployManualParachute();
                    return;
                }
                if (code === 'Tab' || code === 'KeyI') { stopEvent(e); toggleInventory(true); return; }
                if (code === 'KeyM') { stopEvent(e); toggleBigMap(true); return; }
                if (code === 'KeyH') { stopEvent(e); triggerQuickMedical('heal'); return; }
                if (code === 'KeyJ') { stopEvent(e); triggerQuickMedical('boost'); return; }
                if (code === 'KeyF') {
                    if (handleInteractKey()) { stopEvent(e); return; }
                    return; // fall through to the host game's inspect
                }
                if (code === 'Escape') {
                    stopEvent(e);
                    if (!e.repeat && now() - (BR.ui._pauseClosedAt || 0) >= 250) togglePause(true);
                    return;
                }
            }
            if (code === 'Escape' && (BR.state === 'PLANE' || BR.state === 'FREEFALL' || BR.state === 'PARACHUTE')) {
                stopEvent(e);
                if (!e.repeat && now() - (BR.ui._pauseClosedAt || 0) >= 250) togglePause(true);
                return;
            }
        }, true);

        let _wasPointerLocked = !!document.pointerLockElement;
        document.addEventListener('pointerlockchange', () => {
            const locked = !!document.pointerLockElement;
            const wasLocked = _wasPointerLocked;
            _wasPointerLocked = locked;
            if (!BR.active) return;
            if (!locked) {
                const canPause = (BR.state === 'PLAYING' || BR.state === 'PLANE' || BR.state === 'FREEFALL' || BR.state === 'PARACHUTE');
                const recentlyClosed = (now() - (BR.ui._pauseClosedAt || 0)) < 450;
                const isDeadNow = Boolean((window.BRBridge && window.BRBridge.isDead) || (BR.player && BR.player.hp <= 0));
                const isPostMatch = Boolean(window.PostMatch && window.PostMatch.active);
                if (wasLocked && !recentlyClosed && canPause && !isDeadNow && !isPostMatch && !BR.ui.inventoryOpen && !BR.ui.bigMapOpen && !BR.ui.pauseOpen) {
                    togglePause(true);
                }
            } else {
                if (BR.ui.pauseOpen) {
                    BR.ui._pauseClosedAt = now();
                    BR.ui.pauseOpen = false;
                    try {
                        const s = window.UIStore?.getState?.();
                        if (s && s.screen === 'paused') window.UIStore.setScreen('playing');
                    } catch (e) {}
                }
            }
        });

        window.addEventListener('mousedown', (e) => {
            if (!BR.enabled || !BR.active) return;
            if (BR.ui && (BR.ui.inventoryOpen || BR.ui.bigMapOpen || BR.ui.pauseOpen)) return;
            if (BR.state === 'SPECTATING') {
                stopEvent(e);
                cycleSpectateTarget(e.button === 2 ? -1 : 1);
                return;
            }
            if (BR.state === 'PLANE') {
                jumpFromPlane();
            }
        }, true);

        window.addEventListener('click', (e) => {
            if (!BR.enabled || !BR.active || BR.state === 'ENDED') return;
            if (window.PostMatch && window.PostMatch.active) return;
            if (BR.ui && (BR.ui.inventoryOpen || BR.ui.bigMapOpen || BR.ui.pauseOpen)) return;
            if (e && e.target && e.target.closest && e.target.closest('#br-inventory-screen, #br-bigmap-screen, #br-gameover-modal, #br-victory-modal, #post-match-modal, #ui-screen-layer, #ui-dev-panel')) return;
            if (window.controls && !window.controls.isLocked && !document.pointerLockElement) {
                try { window.controls.lock(); } catch (err) {}
            }
        });

        window.addEventListener('resize', () => {
            if (BR.ui.bigMapOpen) drawBigMap();
        });
    }

    /* =====================================================================
       18. DEBUG / TEST API (used by the QA harness)
       ===================================================================== */
    window.BRTest = {
        startMatch,
        snapshot() {
            const p = BR.player;
            const slots = {};
            const sp = (window.BRBridge && window.BRBridge.spawnedSlots) || {};
            ['primary', 'secondary', 'melee'].forEach(k => {
                slots[k] = sp[k] ? { key: sp[k].key, clip: sp[k].clip, reserve: sp[k].reserve } : null;
            });
            return {
                version: BR.version,
                enabled: BR.enabled, active: BR.active, state: BR.state,
                aliveCount: BR.aliveCount, totalPlayers: BR.totalPlayers,
                playerKills: BR.playerKills, damageDealt: Math.round(BR.damageDealt),
                placement: BR.placement,
                flight: { active: BR.flight.active, phase: BR.flight.phase, altitude: Math.round(BR.flight.altitude || 0) },
                plane: { active: BR.plane.active, progress: Number(BR.plane.progress.toFixed(3)) },
                zone: { phase: BR.zone.phase, radius: Math.round(BR.zone.radius), timer: Math.round(BR.zone.timer), shrinking: BR.zone.shrinking, dps: BR.zone.dps, center: [Math.round(BR.zone.center.x), Math.round(BR.zone.center.y)] },
                player: {
                    health: Math.round(window.health), isDead: !!window.isDead,
                    boost: Math.round(p.boostMeter || 0),
                    vest: p.vest ? { level: p.vest.level, hp: Math.round(p.vest.hp) } : null,
                    helmet: p.helmet ? { level: p.helmet.level, hp: Math.round(p.helmet.hp) } : null,
                    backpackLevel: p.backpackLevel, capacity: p.capacity,
                    usedWeight: Math.round(p.usedWeight * 10) / 10,
                    items: Object.assign({}, p.items), slots
                },
                loot: {
                    world: BR.loot.items.length, crates: BR.loot.crates.length,
                    nearby: (BR.loot.nearby || []).length
                },
                bots: (() => {
                    const list = (BR.bots.list || []);
                    return {
                        alive: aliveBotCount(),
                        total: list.length,
                        visible: list.filter(b => b && b.mesh && b.mesh.visible).length,
                        states: list.slice(0, 25).map(b => b && b.brData ? b.brData.state : '?'),
                        positions: list.slice(0, 25).map(b => b && b.mesh ? [Math.round(b.mesh.position.x), Math.round(b.mesh.position.y), Math.round(b.mesh.position.z)] : null)
                    };
                })(),
                airdrops: BR.airdrops.map(a => ({ state: a.state, pos: [Math.round(a.cratePos.x), Math.round(a.cratePos.z)] })),
                ui: {
                    inventoryOpen: BR.ui.inventoryOpen, bigMapOpen: BR.ui.bigMapOpen, pauseOpen: BR.ui.pauseOpen,
                    hudVisible: !!(document.getElementById('br-hud-root') && !document.getElementById('br-hud-root').classList.contains('hidden')),
                    victoryVisible: !!(document.getElementById('br-victory-modal') && !document.getElementById('br-victory-modal').classList.contains('hidden')),
                    defeatVisible: !!(document.getElementById('br-gameover-modal') && !document.getElementById('br-gameover-modal').classList.contains('hidden'))
                },
                stats: { survivalTime: Math.round((now() - BR.matchStartTime) / 1000), damageTaken: Math.round(BR.stats.damageTaken) }
            };
        },
        skipPlane() { if (BR.state === 'PLANE') jumpFromPlane(); if (BR.state === 'FREEFALL') deployParachute(); return BR.state; },
        forceLand() {
            if (!window.controls) return false;
            removePlayerChute();
            BR.flight.active = false;
            BR.flight.phase = 'LANDED';
            BR.state = 'PLAYING';
            BR.plane.active = false;
            if (BR.plane.mesh) BR.plane.mesh.visible = false;
            BR.parachuting.active = false;
            const wp = BR.map.waypoints[Math.floor(BR.map.waypoints.length / 2)] || new Vector3(BR.map.center.x, 0, BR.map.center.y);
            const gy = groundHeightAt(wp.x, wp.z, 260);
            window.controls.getObject().position.set(wp.x, gy + 1.6, wp.z);
            if (window.BRBridge) { window.BRBridge.basePitch = 0; if (window.BRBridge.gunGroup) window.BRBridge.gunGroup.visible = true; }
            stopFlightLoops();
            showFlightHUD(false);
            try { if (window.velocity) window.velocity.set(0, 0, 0); } catch (e) {}
            return true;
        },
        setPlayerPos(x, z) {
            if (!window.controls) return false;
            const gy = groundHeightAt(x, z, 260);
            window.controls.getObject().position.set(x, gy + 1.6, z);
            return true;
        },
        giveItem(itemId, n) {
            const loot = window.BRLoot;
            if (!loot || !loot.addItem) return { ok: false };
            return loot.addItem(BR, itemId, n || 1);
        },
        giveWeapon(key) {
            const loot = window.BRLoot;
            if (!loot || !loot.equipWeaponFromLoot) return { ok: false };
            return loot.equipWeaponFromLoot(BR, key);
        },
        killBot(i) {
            const api = moduleApi('BRBots');
            const list = (api && api.getBots) ? api.getBots(BR) : BR.bots.list;
            const bot = list[i || 0];
            if (!bot) return false;
            return BR.onBotDamaged(bot, 9999, false, null, 'torso', 'TEST');
        },
        killAllBots() {
            const api = moduleApi('BRBots');
            const list = (api && api.getBots) ? api.getBots(BR) : BR.bots.list;
            list.slice().forEach(bot => { try { BR.onBotDamaged(bot, 9999, false, null, 'torso', 'TEST'); } catch (e) {} });
            recomputeAlive();
            return BR.aliveCount;
        },
        damageSelf(n) {
            if (typeof window.damagePlayer === 'function') { window.damagePlayer(n, { name: 'TEST', weapon: 'TEST' }); return true; }
            return false;
        },
        forceZonePhase(n) {
            BR.zone.phase = clamp(n | 0, 0, (D.ZONE_PHASES.length - 1));
            BR.zone.timer = 0.2;
            BR.zone.shrinking = false;
            computeNextZoneTarget();
            return BR.zone.phase;
        },
        shrinkZoneNow() { if (!BR.zone.shrinking) BR.zone.timer = Math.min(BR.zone.timer, 0.2); return true; },
        airdropNow() { spawnAirdrop(); return BR.airdrops.length; },
        interact() { return handleInteractKey(); },
        heal(n) {
            window.health = clamp(Number(n) || 100, 1, 100);
            if (window.BRBridge && window.BRBridge.updateHealthHUD) window.BRBridge.updateHealthHUD();
            return window.health;
        },
        // QA: place a BR bot directly in front of the player with a verified clear line of sight.
        placeBotInFront(index, distance) {
            const bridge = window.BRBridge;
            if (!bridge || !window.controls) return { ok: false };
            const list = (window.BRBridge.bots || []).filter(b => b && b.brMode && b.mesh && !(b.brData && b.brData.dead));
            const bot = list[(index | 0) % Math.max(1, list.length)];
            if (!bot) return { ok: false, why: 'no bot' };
            const p = window.controls.getObject().position;
            const dist = Number(distance) || 8;
            const yaw = bridge.baseYaw || 0;
            const dirs = [[0, -1], [0, 1], [1, 0], [-1, 0], [0.7, -0.7], [-0.7, -0.7], [0.7, 0.7], [-0.7, 0.7]];
            const eye = _flightTmp.set(p.x, p.y, p.z);
            for (let i = 0; i < dirs.length; i++) {
                const dx = dirs[i][0], dz = dirs[i][1];
                const tx = p.x + dx * dist, tz = p.z + dz * dist;
                const gy = groundHeightAt(tx, tz, 260);
                const torsoY = gy + 2.16; // BOT_SCALE (2.0) * torso local offset (1.08)
                const target = new Vector3(tx, torsoY, tz);
                let clear = true;
                try { if (typeof window.checkBotLineOfSight === 'function') clear = window.checkBotLineOfSight(new Vector3(p.x, p.y, p.z), target).clear; } catch (e) { clear = true; }
                if (!clear) continue;
                bot.mesh.position.set(tx, gy, tz);
                bot.mesh.visible = true;
                if (bot.brData) {
                    bot.brData.dead = false; bot.brData.health = 100; bot.brData.state = 'WAIT';
                    bot.brData.jumpAtSec = 1e9; bot.brData.aiTimer = 1e9; bot.brData.groundY = gy;
                    bot.brData.hasGun = false; bot.brData.targetRef = null; bot.brData.inCombat = false;
                }
                bot.health = 100;
                const yawTo = Math.atan2(-(tx - p.x), -(tz - p.z));
                const pitchTo = Math.atan2(torsoY - p.y, Math.hypot(tx - p.x, tz - p.z));
                bridge.baseYaw = yawTo; bridge.basePitch = pitchTo;
                return { ok: true, name: bot.name, dist, botPos: [tx, gy, tz], torsoY, yaw: yawTo, pitch: pitchTo };
            }
            return { ok: false, why: 'no clear LOS direction' };
        },
        aimAtBot(name) {
            const bridge = window.BRBridge;
            if (!bridge || !window.controls) return null;
            const bot = (window.BRBridge.bots || []).find(b => b && b.name === name);
            if (!bot) return null;
            const p = window.controls.getObject().position;
            const t = bot.mesh.position;
            const scale = bot.mesh.scale.y || 2;
            bridge.baseYaw = Math.atan2(-(t.x - p.x), -(t.z - p.z));
            bridge.basePitch = Math.atan2((t.y + 1.08 * scale) - p.y, Math.hypot(t.x - p.x, t.z - p.z));
            return { yaw: bridge.baseYaw, pitch: bridge.basePitch };
        },
        godMode(on) {
            BR.testNoDamage = !!on;
            if (!on) { window.health = Math.max(1, window.health); }
            return BR.testNoDamage;
        },
        win() { triggerVictory(); return BR.state; },
        setStats(kills, damage) {
            if (isFinite(kills)) BR.playerKills = Math.max(0, kills | 0);
            if (isFinite(damage)) BR.damageDealt = Math.max(0, Number(damage));
            return { kills: BR.playerKills, damage: BR.damageDealt };
        },
        openAirdropNearest() {
            let best = null, bestD = Infinity;
            const p = BR.getPlayerPos();
            BR.airdrops.forEach(a => {
                if (a.state !== 'LANDED') return;
                const d = p.distanceTo(a.cratePos);
                if (d < bestD) { bestD = d; best = a; }
            });
            if (!best) return { ok: false, why: 'no landed airdrop' };
            return { ok: openAirdrop(best), dist: bestD };
        },
        // QA: teleport next to the nearest death crate and open it as inventory-vicinity loot.
        openCrateNearest() {
            const p = BR.getPlayerPos();
            const crates = (BR.loot.crates || []).slice().sort((a, b) => p.distanceTo(a.pos) - p.distanceTo(b.pos));
            const crate = crates[0];
            if (!crate) return { ok: false, why: 'no crates' };
            if (window.controls) window.controls.getObject().position.set(crate.pos.x, crate.pos.y + 1.6, crate.pos.z + 1.0);
            let res = null;
            try { res = window.BRLoot && window.BRLoot.openCrate ? window.BRLoot.openCrate(BR, crate) : null; } catch (e) { res = { ok: false, err: String(e) }; }
            if (!res || res.ok === false) return { ok: false, res, why: 'openCrate unavailable' };
            toggleInventory(true);
            return { ok: true, crateId: crate.id, victim: crate.victimName, items: Object.assign({}, crate.items) };
        },
        takeAllCrate() {
            const vm = window.BRLoot && window.BRLoot.getInventoryVM ? window.BRLoot.getInventoryVM(BR) : null;
            const open = (vm && vm.openCrate) || (window.BRLoot && window.BRLoot.getOpenCrate ? window.BRLoot.getOpenCrate(BR) : null);
            if (!open) return { ok: false, why: 'no open crate' };
            const crate = (BR.loot.crates || []).find(c => c.id === open.id);
            if (!crate) return { ok: false, why: 'crate gone' };
            const res = window.BRLoot.lootDeathCrate(BR, crate);
            refreshInventory(true);
            return res || { ok: false };
        },
        dropItem(itemId, n) {
            const loot = window.BRLoot;
            if (!loot || !loot.dropItem) return { ok: false };
            return loot.dropItem(BR, itemId, n || 1);
        },
        getRenderQuality() { try { return Object.assign({}, window.__renderQuality || {}); } catch (e) { return null; } },
        getPrompt() {
            const p = document.getElementById('br-prompt');
            return { visible: !!(p && !p.classList.contains('hidden')), text: (document.getElementById('br-prompt-text') || {}).textContent || '' };
        },
        killFeedRows() { return document.querySelectorAll('#kill-feed .kf-row').length; },
        aim(yaw, pitch) {
            if (window.BRBridge) { window.BRBridge.baseYaw = yaw; window.BRBridge.basePitch = pitch; }
            return { yaw: window.BRBridge ? window.BRBridge.baseYaw : null, pitch: window.BRBridge ? window.BRBridge.basePitch : null };
        },
        step(seconds) {
            const dt = 0.1;
            const steps = Math.max(1, Math.min(600, Math.round((seconds || 1) / dt)));
            for (let i = 0; i < steps; i++) {
                try { update(dt); } catch (e) {}
                try {
                    const list = (window.BRBridge && window.BRBridge.bots) || [];
                    const pos = window.controls ? window.controls.getObject().position : new Vector3();
                    list.forEach(b => { if (b && b.brMode) b.update(dt, pos); });
                } catch (e) {}
            }
            return steps;
        },
        openInventory() { toggleInventory(true); return BR.ui.inventoryOpen; },
        closeInventory() { toggleInventory(false); return BR.ui.inventoryOpen; },
        openBigMap() { toggleBigMap(true); return BR.ui.bigMapOpen; },
        closeBigMap() { toggleBigMap(false); return BR.ui.bigMapOpen; },
        openPause() { togglePause(true); return BR.ui.pauseOpen; },
        closePause(resume) { closePause(resume !== false); return BR.ui.pauseOpen; },
        // Headless testing only: lower the drawing-buffer resolution to keep SwiftShader runs usable.
        setRenderScale(scale) {
            const r = window.BRBridge && window.BRBridge.renderer;
            if (!r) return false;
            const f = clamp(Number(scale) || 1, 0.2, 2);
            try {
                r.setPixelRatio(f);
                r.setSize(Math.max(320, Math.round((window.innerWidth || 1280) * f)), Math.max(200, Math.round((window.innerHeight || 720) * f)), false);
                return true;
            } catch (e) { return false; }
        },
        _resetRuntime() {
            BR.flight.active = false;
            BR.plane.active = false;
            _zoneOutsidePrev = false;
        }
    };

    /* =====================================================================
       19. INITIALISATION & EXPORTS
       ===================================================================== */
    function init() {
        try {
            buildHUD();
            buildInventoryDOM();
            buildBigMapDOM();
            buildLoadingDOM();
            initModeSelector();
            initInput();
            refreshMapData();
            initZoneMesh();
            const loot = window.BRLoot;
            if (loot && typeof loot.init === 'function') {
                try { loot.init(BR); } catch (e) { console.warn('[BR] loot init failed', e); }
            }
            const botsApi = window.BRBots;
            if (botsApi && typeof botsApi.init === 'function') {
                try { botsApi.init(BR); } catch (e) { console.warn('[BR] bots init failed', e); }
            }
            console.log('[BR] br_v2 engine initialised (' + (BR.map.waypoints.length) + ' waypoints cached lazily)');
        } catch (e) {
            console.error('[BR] init failed', e);
        }
    }

    // Public exports consumed by game.js and the modules.
    window.startBRMatch = startMatch;
    window.initBattleRoyale = init;
    window.setGameMode = setGameMode;
    window.updateBattleRoyale = update;
    // Flight hooks read by game.js animate(): the BR engine owns player motion while airborne.
    BR.isPlayerInFlight = isPlayerInFlight;
    BR.updatePlayerFlight = updatePlayerFlight;
    BR.isPlayerSpectating = isPlayerSpectating;
    BR.updateSpectator = updateSpectator;
    BR.enterSpectatorMode = enterSpectatorMode;
    BR.cycleSpectateTarget = cycleSpectateTarget;
    BR.exitSpectatorMode = exitSpectatorMode;
    BR.toggleInventory = toggleInventory;
    BR.jumpFromPlane = jumpFromPlane;
    BR.deployParachute = deployParachute;
    window.drawMinimapCircles = drawMinimapCircles;
    window.onPlayerDiedInBR = onPlayerDiedInBR;
    window.onPlayerKilledBot = function (bot, isHeadshot) {
        try { return BR.onBotDamaged(bot, 0, !!isHeadshot, null, 'torso', null); } catch (e) { return false; }
    };
    window.getBackpackAmmoForWeapon = function (weaponKey) {
        try {
            const loot = window.BRLoot;
            if (loot && typeof loot.getReserveForWeapon === 'function') return loot.getReserveForWeapon(BR, weaponKey) | 0;
        } catch (e) {}
        return 0;
    };
    window.consumeBackpackAmmoForWeapon = function (weaponKey, amount) {
        try {
            const cal = D.caliberForWeapon ? D.caliberForWeapon(weaponKey) : null;
            const loot = window.BRLoot;
            if (cal && loot && typeof loot.consumeAmmo === 'function') return loot.consumeAmmo(BR, cal, amount) | 0;
        } catch (e) {}
        return 0;
    };
    BR.refreshInventory = refreshInventory;
    BR.updateHUD = updateHUD;
    BR.startMatch = startMatch;
    BR.teardownForTransition = teardownForTransition;
    BR.quitToMenu = quitToMenu;
    BR.restartMatch = restartMatch;

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();