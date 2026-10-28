/* ============================================================================
   MULTIPLAYER CLIENT (Free-For-All Deathmatch over WebRTC P2P + Socket.io Signalling/Fallback)
   ----------------------------------------------------------------------------
   - WebRTC DataChannels are primary for low-latency peer-to-peer gameplay:
     * Player movements, stance, yaw/pitch (20 Hz)
     * Bullet shots & tracers
     * Hit registration & damage
     * Spawns & death events
   - Socket.io serves as:
     * Signalling hub for WebRTC SDP offers/answers & ICE candidates
     * Room management & lobby discovery
     * Transparent fallback relay if WebRTC is blocked or fails
   ============================================================================ */
(function () {
    const SEND_INTERVAL_MS = 50;           // 20 Hz state updates
    const REMOTE_COLOR = 0x3b82f6;         // enemy operators are tinted blue
    const TRACER_COLOR = 0x60a5fa;

    const MP = {
        active: false,
        signallingSocket: null,
        myId: null,
        myName: '',
        room: 'DEFAULT',
        remotes: new Map(),               // id -> RemotePlayer
        aliveSent: false,
        myStats: { kills: 0, deaths: 0, score: 0 }
    };
    window.MP = MP;

    // Global PeerManager reference (initialized on welcome)
    let peerMgr = null;

    const $ = (id) => document.getElementById(id);
    const setStatus = (txt, isError = false) => {
        const el = $('mp-status');
        if (el) { el.innerText = txt; el.classList.toggle('mp-error', !!isError); }
    };

    function updateNetworkStatus() {
        const hudCount = $('mp-hud');
        if (hudCount && MP.active) {
            const p2pActive = peerMgr && peerMgr.hasOpenPeers();
            const openPeers = peerMgr ? peerMgr.openCount() : 0;
            const mode = p2pActive ? `P2P [${openPeers} PEER${openPeers === 1 ? '' : 'S'}]` : 'SERVER RELAY';
            hudCount.innerText = `MULTIPLAYER · ${mode} · ROOM: ${MP.room} · ${MP.remotes.size + 1} ONLINE · HOLD TAB`;
        }
    }

    /* --- Remote player avatar (visual representation of other operators) --- */
    class RemotePlayer extends Bot {
        constructor(info) {
            super(info.name || 'PLAYER', new THREE.Vector3(info.x || 0, info.y || 0, info.z || 0));
            this.isRemote = true;
            this.netId = String(info.id);
            this.netTarget = new THREE.Vector3(info.x || 0, info.y || 0, info.z || 0);
            this.netYaw = info.yaw || 0;
            this.weaponKey = info.weapon || 'm4a1';
            this.stance = info.stance || 'STAND';
            this.kills = info.kills || 0;
            this.deaths = info.deaths || 0;
            this.score = info.score || 0;
            this.ragdolling = false;
            if (this.parts.torso) this.parts.torso.material = new THREE.MeshStandardMaterial({ color: REMOTE_COLOR, roughness: 0.45 });
            this.addNameTag(this.name);
            this.setHealth(typeof info.health === 'number' ? info.health : this.maxHealth);
            if (info.alive) this.spawnAt(info); else this.hide();
        }

        addNameTag(name) {
            const c = document.createElement('canvas'); c.width = 256; c.height = 64;
            const g = c.getContext('2d');
            g.font = 'bold 34px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle';
            g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.strokeText(name, 128, 32);
            g.fillStyle = '#e0f2fe'; g.fillText(name, 128, 32);
            const tex = new THREE.CanvasTexture(c);
            const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
            spr.scale.set(0.9, 0.225, 1); spr.position.set(0, 0.16, 0); spr.renderOrder = 999;
            this.hpGroup.add(spr);
        }

        setHealth(h) {
            this.health = Math.max(0, Math.min(this.maxHealth, h));
            const r = this.health / this.maxHealth;
            this.hpFill.scale.x = Math.max(0.001, r);
            this.hpFill.position.x = -0.32 * (1 - r);
            this.hpFill.material.color.setHex(r > 0.4 ? 0x10b981 : 0xef4444);
        }

        hide() {
            this.state = 'RAGDOLL';
            this.ragdolling = false;
            this.mesh.visible = false;
        }

        spawnAt(info) {
            if (this.state === 'RAGDOLL') Bot.prototype.respawn.call(this);
            this.ragdolling = false;
            this.state = 'ACTIVE';
            this.mesh.visible = true;
            this.setHealth(this.maxHealth);
            this.netTarget.set(info.x || 0, info.y || 0, info.z || 0);
            this.mesh.position.copy(this.netTarget);
            this.netYaw = info.yaw || 0;
            this.mesh.rotation.set(0, this.netYaw + Math.PI, 0);
        }

        die(d) {
            if (this.state === 'RAGDOLL') return;
            this.setHealth(0);
            const imp = d && d.impulse ? new THREE.Vector3(d.impulse.x || 0, d.impulse.y || 0, d.impulse.z || 0) : new THREE.Vector3(0, 2, -20);
            const part = (d && d.part && this.parts[d.part]) ? d.part : 'torso';
            this.triggerRagdoll(part, !!(d && d.headshot), imp);
            this.ragdolling = true;
        }

        // Local shooter damaged this remote avatar
        takeDamage(amount, isHeadshot = false, hitPoint = null, struckPartName = 'torso', impactVel = null, isWallbang = false) {
            if (this.state === 'RAGDOLL' || !MP.active || isDead) return;
            const killed = amount >= this.health;
            if (isHeadshot && typeof playHeadshotSound === 'function') playHeadshotSound();
            else if (typeof playHitmarkerSound === 'function') playHitmarkerSound();
            showHitmarker(isHeadshot, killed);
            if (hitPoint) showDamagePopup(amount, hitPoint, isHeadshot, isWallbang);

            this.setHealth(this.health - amount);
            const label = (currentWeapon.killLabel || currentWeaponKey.toUpperCase()) + (isWallbang ? ' [WB]' : '');

            const payload = {
                targetId: this.netId,
                attackerId: MP.myId,
                attackerName: MP.myName,
                damage: amount,
                headshot: !!isHeadshot,
                part: struckPartName,
                weapon: label,
                impulse: impactVel ? { x: impactVel.x, y: impactVel.y, z: impactVel.z } : null
            };

            // Send via P2P if connected; otherwise transparently use server socket relay
            let sentP2P = false;
            if (peerMgr && peerMgr.hasOpenPeers()) {
                sentP2P = peerMgr.send({ type: 'hit', data: payload });
            }
            if (!sentP2P && MP.signallingSocket && MP.signallingSocket.connected) {
                MP.signallingSocket.emit('hit', payload);
            }
        }

        // AI disabled: remote avatars are driven by netUpdate()
        update() { }

        netUpdate(dt, camPos) {
            if (this.ragdolling) {
                this.respawnTimer = 1e9; // never auto-respawn; wait for spawn packet
                Bot.prototype.update.call(this, dt, camPos);
                return;
            }
            if (!this.mesh.visible) return;
            const prevX = this.mesh.position.x, prevZ = this.mesh.position.z;
            const k = 1 - Math.exp(-14 * dt);
            this.mesh.position.lerp(this.netTarget, k);
            const want = this.netYaw + Math.PI;
            let diff = want - this.mesh.rotation.y;
            diff = Math.atan2(Math.sin(diff), Math.cos(diff));
            this.mesh.rotation.y += diff * k;
            const speed = Math.hypot(this.mesh.position.x - prevX, this.mesh.position.z - prevZ) / Math.max(dt, 1e-4);
            if (speed > 0.4) {
                const prevPhase = Math.floor(this.walkCycle / Math.PI);
                this.walkCycle += dt * Math.min(speed, 9) * 2.4 / BOT_SCALE;
                // Remote footsteps: distance-attenuated + stereo-panned so you can hear players approach
                if (Math.floor(this.walkCycle / Math.PI) > prevPhase && typeof window.playFootstep === 'function') {
                    const dist = camPos.distanceTo(this.mesh.position);
                    const FOOTSTEP_RANGE = 32;
                    if (dist < FOOTSTEP_RANGE && this.stance !== 'PRONE' && this.stance !== 'SLIDE' && this.stance !== 'DIVE') {
                        let vol = (speed > 7 ? 0.6 : 0.38) * (this.stance === 'CROUCH' ? 0.3 : 1);
                        vol *= Math.pow(1 - dist / FOOTSTEP_RANGE, 1.6);
                        const local = this.mesh.position.clone().applyMatrix4(camera.matrixWorldInverse);
                        window.playFootstep(vol, Math.max(-1, Math.min(1, local.x / Math.max(dist, 1))) * 0.85);
                    }
                }
                const swing = Math.sin(this.walkCycle) * 0.62;
                this.parts.leftLeg.rotation.x = swing; this.parts.rightLeg.rotation.x = -swing;
                this.parts.leftArm.rotation.x = -swing * 0.75; this.parts.rightArm.rotation.x = swing * 0.75;
            } else {
                this.parts.leftLeg.rotation.x *= 0.8; this.parts.rightLeg.rotation.x *= 0.8;
                this.parts.leftArm.rotation.x *= 0.8; this.parts.rightArm.rotation.x *= 0.8;
            }
            if (this.hpGroup.visible) this.hpGroup.lookAt(camPos.x, this.mesh.position.y + 1.98 * BOT_SCALE, camPos.z);
        }

        dispose() {
            scene.remove(this.mesh);
            this.ragdollLinks.forEach(l => { if (l.mesh.parent) l.mesh.parent.remove(l.mesh); });
            const i = bots.indexOf(this); if (i >= 0) bots.splice(i, 1);
        }
    }

    function addRemote(info) {
        if (!info || String(info.id) === String(MP.myId) || MP.remotes.has(String(info.id))) {
            return MP.remotes.get(info && String(info.id));
        }
        const rp = new RemotePlayer(info);
        MP.remotes.set(String(info.id), rp);
        bots.push(rp);
        updateNetworkStatus();
        return rp;
    }

    function removeRemote(id) {
        const idStr = String(id);
        const rp = MP.remotes.get(idStr);
        if (!rp) return;
        rp.dispose();
        MP.remotes.delete(idStr);
        updateNetworkStatus();
    }

    function removeAIBots() {
        for (let i = bots.length - 1; i >= 0; i--) {
            const b = bots[i];
            if (b.isRemote) continue;
            scene.remove(b.mesh);
            b.ragdollLinks.forEach(l => { if (l.mesh.parent) l.mesh.parent.remove(l.mesh); });
            bots.splice(i, 1);
        }
    }

    /* --- Spawning --- */
    function pickSpawnPoint() {
        const useWaypoints = MAP_SPAWNS.length < 4 && NUKETOWN_WAYPOINTS.length > 0;
        if (useWaypoints) {
            const wp = NUKETOWN_WAYPOINTS[Math.floor(Math.random() * NUKETOWN_WAYPOINTS.length)];
            return { pos: new THREE.Vector3(wp.x, wp.y + eyeHeightSpring.position, wp.z), yaw: Math.random() * Math.PI * 2 };
        }
        return MAP_SPAWNS[Math.floor(Math.random() * MAP_SPAWNS.length)];
    }

    function sendSpawn() {
        const p = controls.getObject().position;
        const sp = pickSpawnPoint();
        if (sp) { p.copy(sp.pos); baseYaw = sp.yaw; basePitch = 0; }
        const payload = {
            id: MP.myId,
            name: MP.myName,
            x: p.x,
            y: p.y - eyeHeightSpring.position,
            z: p.z,
            yaw: controls.getObject().rotation.y
        };

        let sentP2P = false;
        if (peerMgr && peerMgr.hasOpenPeers()) {
            sentP2P = peerMgr.send({ type: 'spawn', data: payload });
        }
        if (MP.signallingSocket && MP.signallingSocket.connected) {
            MP.signallingSocket.emit('spawn', payload);
        }
        MP.aliveSent = true;
    }

    MP.onLocalRespawn = function () {
        MP.aliveSent = false;
    };

    MP.reportSelfDamage = function (amount) {
        if (!MP.aliveSent) return;
        const payload = {
            victimId: MP.myId,
            amount: amount
        };
        let sentP2P = false;
        if (peerMgr && peerMgr.hasOpenPeers()) {
            peerMgr.send({ type: 'self_damage', data: payload });
            sentP2P = true;
        }
        if (MP.signallingSocket && MP.signallingSocket.connected) {
            MP.signallingSocket.emit('self_damage', payload);
        }
    };

    MP.onLocalShot = function (origin, dir, weaponKey, suppressed) {
        if (!MP.active) return;
        const payload = {
            id: MP.myId,
            ox: origin.x, oy: origin.y, oz: origin.z,
            dx: dir.x, dy: dir.y, dz: dir.z,
            weapon: weaponKey,
            suppressed: !!suppressed
        };
        let sentP2P = false;
        if (peerMgr && peerMgr.hasOpenPeers()) {
            sentP2P = peerMgr.send({ type: 'shot', data: payload });
        }
        if (!sentP2P && MP.signallingSocket && MP.signallingSocket.connected) {
            MP.signallingSocket.emit('shot', payload);
        }
    };

    /* --- Remote shot FX: tracer + distance-attenuated gunshot --- */
    const shotRay = new THREE.Raycaster();
    function onRemoteShot(d) {
        if (!d || d.id === MP.myId) return;
        const from = new THREE.Vector3(d.ox, d.oy, d.oz);
        const dir = new THREE.Vector3(d.dx, d.dy, d.dz).normalize();
        shotRay.set(from, dir); shotRay.near = 0.1; shotRay.far = 200;
        const hit = shotRay.intersectObjects(collidableObjects, false)[0];
        const to = hit ? hit.point : from.clone().addScaledVector(dir, 120);
        if (typeof createLaserBeam === 'function') createLaserBeam(from, to, TRACER_COLOR);
        try {
            const camPos = camera.getWorldPosition(new THREE.Vector3());
            const dist = camPos.distanceTo(from);
            const isSupp = !!d.suppressed;
            const maxRange = isSupp ? 44 : 140;
            if (dist < maxRange) {
                const falloff = isSupp
                    ? Math.pow(Math.max(0, 1 - dist / maxRange), 1.8)
                    : Math.max(0, 1 - dist / maxRange);
                if (falloff > 0.015) {
                    let pan = 0;
                    if (camera) {
                        const local = from.clone().applyMatrix4(camera.matrixWorldInverse);
                        pan = Math.max(-1, Math.min(1, local.x / Math.max(dist, 1))) * 0.85;
                    }
                    if (typeof playGunshotSound === 'function') {
                        playGunshotSound(d.weapon, isSupp, pan, falloff);
                    }
                }
            }
        } catch (e) { }
    }

    /* --- Unified Kill / Death Handler (used by both P2P and Socket fallback) --- */
    function handlePlayerKilled(d) {
        if (!d) return;
        const isMe = d.victimId === MP.myId;
        const iKilled = d.killerId === MP.myId && !isMe;

        if (!isMe) {
            const rp = MP.remotes.get(String(d.victimId));
            if (rp) {
                rp.die(d);
                rp.deaths++;
            }
        } else {
            MP.aliveSent = false;
        }

        if (iKilled) {
            killCount++;
            playerScore += 100 + (d.headshot ? 25 : 0);
            teamScorePhantoms += 10;
            if (typeof triggerXPFeed === 'function') {
                triggerXPFeed({ isHeadshot: !!d.headshot, isWallbang: /[WB]/.test(d.weapon || '') });
            }
            if (typeof onPlayerKillStreak === 'function') {
                onPlayerKillStreak(!!d.headshot, /[WB]/.test(d.weapon || ''));
            }
        } else if (d.killerId && d.killerId !== MP.myId) {
            const killerRp = MP.remotes.get(String(d.killerId));
            if (killerRp) {
                killerRp.kills++;
                killerRp.score += 100 + (d.headshot ? 25 : 0);
            }
        }

        if (isMe && d.killerId) teamScoreGhosts += 10;

        (d.scores || []).forEach(s => {
            const rp = MP.remotes.get(String(s.id));
            if (rp) { rp.kills = s.kills; rp.deaths = s.deaths; rp.score = s.score; }
            if (String(s.id) === String(MP.myId)) { killCount = s.kills; deathCount = s.deaths; playerScore = s.score; }
        });

        updateKDDisplay();
        updateMatchStatusHUD();
        const killerName = d.killerId === MP.myId ? MP.myName : (d.killerName || 'OPERATOR');
        const victimName = isMe ? MP.myName : (d.victimName || 'OPERATOR');
        addKillFeedEntry(killerName, d.weapon || 'GUN', victimName, { isHeadshot: !!d.headshot, isEnemyKill: isMe });
        renderScoreboard();
    }

    /* --- Incoming P2P message handler --- */
    function handleP2PMessage(msg, fromId) {
        if (!msg || !msg.type || !msg.data) return;
        switch (msg.type) {
            case 'spawn': {
                const id = String(msg.data.id || fromId);
                if (id === String(MP.myId)) break;
                const rp = MP.remotes.get(id) || addRemote(msg.data);
                if (rp) rp.spawnAt(msg.data);
                break;
            }
            case 'state': {
                const id = String(msg.data.id || fromId);
                if (id === String(MP.myId)) break;
                const rp = MP.remotes.get(id);
                if (rp) {
                    rp.netTarget.set(msg.data.x, msg.data.y, msg.data.z);
                    rp.netYaw = msg.data.yaw;
                    rp.weaponKey = msg.data.weapon;
                    rp.stance = msg.data.stance;
                }
                break;
            }
            case 'shot': {
                onRemoteShot(msg.data);
                break;
            }
            case 'hit': {
                const targetId = String(msg.data.targetId);
                if (targetId === String(MP.myId)) {
                    // Local player was shot by a peer
                    if (isDead) break;
                    const attacker = MP.remotes.get(String(fromId));
                    const attackerName = msg.data.attackerName || (attacker ? attacker.name : 'ENEMY');
                    damagePlayer(msg.data.damage, { fromServer: true, name: attackerName, kills: 0, score: 0 });

                    if (health <= 0) {
                        const killPayload = {
                            victimId: MP.myId,
                            victimName: MP.myName,
                            killerId: fromId,
                            killerName: attackerName,
                            weapon: msg.data.weapon || 'GUN',
                            headshot: !!msg.data.headshot,
                            part: msg.data.part || 'torso',
                            impulse: msg.data.impulse || null
                        };
                        if (peerMgr && peerMgr.hasOpenPeers()) {
                            peerMgr.send({ type: 'player_killed', data: killPayload });
                        }
                        if (MP.signallingSocket && MP.signallingSocket.connected) {
                            MP.signallingSocket.emit('player_killed', killPayload);
                        }
                        handlePlayerKilled(killPayload);
                    }
                } else {
                    // Third-party observed a hit on another remote player
                    const rp = MP.remotes.get(targetId);
                    if (rp && rp.state !== 'RAGDOLL') {
                        rp.setHealth(rp.health - msg.data.damage);
                    }
                }
                break;
            }
            case 'self_damage': {
                const victimId = String(msg.data.victimId || fromId);
                if (victimId !== String(MP.myId)) {
                    const rp = MP.remotes.get(victimId);
                    if (rp && rp.state !== 'RAGDOLL') {
                        rp.setHealth(rp.health - msg.data.amount);
                    }
                }
                break;
            }
            case 'player_killed': {
                handlePlayerKilled(msg.data);
                break;
            }
            default:
                break;
        }
    }

    /* --- Scoreboard (hold Tab) --- */
    function renderScoreboard() {
        const body = $('lb-body'); if (!body) return;
        const rows = [{ name: MP.myName + ' (YOU)', kills: killCount, deaths: deathCount, score: playerScore, me: true }];
        MP.remotes.forEach(r => rows.push({ name: r.name, kills: r.kills, deaths: r.deaths, score: r.score }));
        rows.sort((a, b) => b.score - a.score || b.kills - a.kills);
        body.innerHTML = rows.map((r, i) => {
            const kd = (r.kills / Math.max(1, r.deaths)).toFixed(2);
            const safe = String(r.name).replace(/[<>\&\"]/g, '');
            return `<tr${r.me ? ' style="color:var(--hazard)"' : ''}><td>${i + 1}</td><td>${safe}</td><td>FFA</td><td>${r.kills}</td><td>${r.deaths}</td><td>${kd}</td><td>${r.score}</td></tr>`;
        }).join('');
        const lp = $('lb-team-phantoms'), lg = $('lb-team-ghosts');
        if (lp) lp.innerText = MP.remotes.size + 1;
        if (lg) lg.innerText = 'FFA';
        updateNetworkStatus();
    }

    window.addEventListener('keydown', (e) => {
        if (!MP.active || e.code !== 'Tab') return;
        e.preventDefault(); renderScoreboard();
        const lb = $('leaderboard'); if (lb) lb.classList.remove('hidden');
    });
    window.addEventListener('keyup', (e) => {
        if (!MP.active || e.code !== 'Tab') return;
        e.preventDefault();
        const lb = $('leaderboard'); if (lb) lb.classList.add('hidden');
    });

    /* --- Connection logic (Signalling + P2P Mesh) --- */
    function connect() {
        if (MP.signallingSocket) return;
        if (typeof io !== 'function') {
            setStatus('Server not found. Run "npm install" then "npm start" and open http://localhost:3000', true);
            return;
        }
        const nameInput = $('mp-name');
        const roomInput = $('mp-room');
        const name = ((nameInput && nameInput.value) || localStorage.getItem('mpName') || '').trim();
        const room = ((roomInput && roomInput.value) || localStorage.getItem('mpRoom') || 'DEFAULT').trim().toUpperCase() || 'DEFAULT';

        if (name) localStorage.setItem('mpName', name);
        if (room) localStorage.setItem('mpRoom', room);

        setStatus(`Connecting to room [${room}]...`);
        const btn = $('btn-multiplayer'); if (btn) btn.disabled = true;

        const socket = io({ reconnection: true });
        MP.signallingSocket = socket;

        socket.emit('join', { name, room });

        socket.on('connect', () => {
            console.log('[NET] Signalling socket connected');
        });

        socket.on('welcome', (d) => {
            MP.myId = String(d.id);
            MP.myName = d.name;
            MP.room = d.room || room;
            MP.active = true;
            MP.aliveSent = false;

            removeAIBots();
            MP.remotes.forEach((_, id) => removeRemote(id));
            d.players.forEach(addRemote);

            // Initialize PeerManager with WebRTC support
            if (typeof PeerManager === 'function') {
                peerMgr = new PeerManager(MP.myId, socket);
                peerMgr.onMessage = (msg, fromId) => handleP2PMessage(msg, fromId);
                peerMgr.onPeerOpen = () => updateNetworkStatus();
                peerMgr.onPeerClose = () => updateNetworkStatus();

                // Connect to existing peers in room
                d.players.forEach((p) => {
                    if (String(p.id) !== String(MP.myId)) {
                        peerMgr.connectTo(p.id);
                    }
                });
            } else {
                console.warn('[P2P] PeerManager class not loaded; operating in server relay mode');
            }

            killCount = 0; deathCount = 0; playerScore = 0; teamScorePhantoms = 0; teamScoreGhosts = 0;
            updateKDDisplay(); updateMatchStatusHUD();
            document.body.classList.add('mp-mode');
            if (btn) { btn.innerText = 'Online'; btn.disabled = true; }
            setStatus(`Connected as ${d.name} in [${MP.room}] · ${d.players.length + 1} online.`);
            renderScoreboard();
            addKillFeedEntry(`${d.name} joined the match`);
            updateNetworkStatus();
        });

        socket.on('player_joined', (info) => {
            addRemote(info);
            renderScoreboard();
            addKillFeedEntry(`${info.name} joined`);
            if (peerMgr && String(info.id) !== String(MP.myId)) {
                peerMgr.connectTo(info.id);
            }
        });

        socket.on('player_left', (id) => {
            const rp = MP.remotes.get(String(id));
            if (rp) addKillFeedEntry(`${rp.name} left`);
            removeRemote(id);
            if (peerMgr) peerMgr.removePeer(id);
            renderScoreboard();
        });

        /* --- Fallback listeners (Active when operating in server relay mode) --- */
        socket.on('player_state', (s) => {
            if (peerMgr && peerMgr.hasPeer(s.id)) return; // Ignore relay state if P2P is active for this peer
            const rp = MP.remotes.get(String(s.id)); if (!rp) return;
            rp.netTarget.set(s.x, s.y, s.z); rp.netYaw = s.yaw; rp.weaponKey = s.weapon; rp.stance = s.stance;
        });

        socket.on('player_spawned', (info) => {
            if (String(info.id) === String(MP.myId)) return;
            const rp = MP.remotes.get(String(info.id)) || addRemote(info);
            if (rp) rp.spawnAt(info);
        });

        socket.on('player_health', (d) => {
            const rp = MP.remotes.get(String(d.id));
            if (rp && rp.state !== 'RAGDOLL') rp.setHealth(d.health);
        });

        socket.on('player_shot', (d) => {
            if (peerMgr && peerMgr.hasPeer(d.id)) return; // Handled directly via P2P
            onRemoteShot(d);
        });

        socket.on('damaged', (d) => {
            // Relayed damage event from server
            if (isDead) return;
            const attacker = d.attackerId ? MP.remotes.get(String(d.attackerId)) : null;
            if (attacker) lastAttacker = attacker;
            health = d.health + d.amount;
            damagePlayer(d.amount, { fromServer: true, name: d.attackerName, kills: 0, score: 0 });
        });

        socket.on('player_killed', (d) => {
            handlePlayerKilled(d);
        });

        socket.on('disconnect', () => {
            setStatus('Disconnected from server - reconnecting...', true);
            MP.aliveSent = false;
            MP.remotes.forEach((_, id) => removeRemote(id));
            if (peerMgr) peerMgr.closeAll();
        });

        socket.on('connect_error', () => {
            setStatus('Cannot reach multiplayer server.', true);
        });
    }

    /* --- Local state broadcast (20 Hz) --- */
    setInterval(() => {
        if (!MP.active) return;
        if (isDead || !controls.isLocked) return;
        if (!MP.aliveSent) { sendSpawn(); return; }

        const p = controls.getObject().position;
        const payload = {
            id: MP.myId,
            x: p.x,
            y: p.y - eyeHeightSpring.position,
            z: p.z,
            yaw: controls.getObject().rotation.y,
            pitch: basePitch,
            weapon: currentWeaponKey,
            stance: playerStance
        };

        let sentP2P = false;
        if (peerMgr && peerMgr.hasOpenPeers()) {
            sentP2P = peerMgr.send({ type: 'state', data: payload });
        }
        if (!sentP2P && MP.signallingSocket && MP.signallingSocket.connected) {
            MP.signallingSocket.volatile.emit('state', payload);
        }
    }, SEND_INTERVAL_MS);

    /* --- Remote interpolation loop --- */
    let last = performance.now();
    const camPos = new THREE.Vector3();
    (function loop() {
        const now = performance.now();
        const dt = Math.min(0.05, (now - last) / 1000); last = now;
        if (MP.active && MP.remotes.size) {
            camera.getWorldPosition(camPos);
            MP.remotes.forEach(r => r.netUpdate(dt, camPos));
        }
        requestAnimationFrame(loop);
    })();

    /* --- UI Wiring --- */
    function initUI() {
        const nameInput = $('mp-name');
        if (nameInput) {
            nameInput.value = localStorage.getItem('mpName') || '';
            nameInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') connect(); });
            nameInput.addEventListener('keyup', (e) => e.stopPropagation());
        }
        const roomInput = $('mp-room');
        if (roomInput) {
            roomInput.value = localStorage.getItem('mpRoom') || '';
            roomInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') connect(); });
            roomInput.addEventListener('keyup', (e) => e.stopPropagation());
        }
        const btn = $('btn-multiplayer');
        if (btn) btn.addEventListener('click', connect);

        if (typeof io !== 'function') {
            setStatus('Offline - start the game with "npm start" to enable multiplayer.');
        }
    }

    if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', initUI);
    else initUI();
})();
