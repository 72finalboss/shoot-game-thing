/* ============================================================================
   MULTIPLAYER CLIENT & TACTICAL HUB
   (Room Browser + Matchmaking + WebRTC P2P + Socket.IO Signalling/Fallback)
   ----------------------------------------------------------------------------
   - Connects to the separated Multiplayer Backend via window.GAME_CONFIG.
   - Provides:
     * Live Room Browser with search, mode/map/status filters & room creation
     * Matchmaking Queue / Quick Match with automatic room assignment
     * Room Lobby with Host settings, Ready toggle & synchronized match start
     * WebRTC DataChannel P2P gameplay + transparent Socket.IO relay fallback
   ============================================================================ */
(function () {
    const SEND_INTERVAL_MS = 50;           // 20 Hz state updates
    const REMOTE_COLOR = 0x3b82f6;         // enemy operators are tinted blue
    const TRACER_COLOR = 0x60a5fa;

    const MAP_LABELS = {
        citymap: 'City Map (BR)',
        city_1: 'Downtown City',
        resoforge: 'ResoForge TDM',
        arena: 'Combat Arena',
        warface: 'Warface Depot',
        kitchen: 'Kitchen Arena',
        residence: 'Sanzio Complex',
        range: 'Shooting Range'
    };

    const MP = {
        active: false,
        isMultiplayerSelected: false,
        signallingSocket: null,
        myId: null,
        myName: '',
        room: 'DEFAULT',
        roomMeta: null,
        remotes: new Map(),               // id -> RemotePlayer
        aliveSent: false,
        myReady: false,
        myStats: { kills: 0, deaths: 0, score: 0 },
        currentTab: 'browser',
        roomsCache: [],
        matchmaking: {
            active: false,
            startedAt: 0,
            timerId: null,
            mode: 'BATTLE_ROYALE',
            timeoutSec: 30
        }
    };
    window.MP = MP;

    // Global PeerManager reference (initialized on welcome)
    let peerMgr = null;
    let connectPromise = null;

    const $ = (id) => document.getElementById(id);
    const escapeHtml = (s) => String(s || '').replace(/[<>&"']/g, (c) => ({
        '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;'
    })[c]);

    const getBackendUrl = () => (window.GAME_CONFIG ? window.GAME_CONFIG.getBackendUrl() : window.location.origin);
    const apiUrl = (p) => (window.GAME_CONFIG ? window.GAME_CONFIG.apiUrl(p) : p);
    const getMapLabel = (mapKey) => MAP_LABELS[mapKey] || String(mapKey || 'UNKNOWN').toUpperCase();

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

    function updateTelemetryCounts(stats = {}) {
        const roomsEl = $('mp-stat-rooms');
        const onlineEl = $('mp-stat-online');
        const queueEl = $('mp-stat-queue');
        if (roomsEl && typeof stats.totalRooms === 'number') roomsEl.innerText = String(stats.totalRooms);
        if (onlineEl && typeof stats.totalPlayersOnline === 'number') onlineEl.innerText = String(stats.totalPlayersOnline);
        if (queueEl && typeof stats.queueSize === 'number') queueEl.innerText = String(stats.queueSize);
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
            this.throwAnimTimer = 0;
            if (this.parts.torso) this.parts.torso.material = new THREE.MeshStandardMaterial({ color: REMOTE_COLOR, roughness: 0.45 });
            this.addNameTag(this.name);
            this.setHealth(typeof info.health === 'number' ? info.health : this.maxHealth);
            if (info.alive) this.spawnAt(info); else this.hide();
        }

        triggerThrow() {
            this.throwAnimTimer = 0.45;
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
        takeDamage(amount, isHeadshot = false, hitPoint = null, struckPartName = 'torso', impactVel = null, _unused = false, killLabel = null) {
            if (this.state === 'RAGDOLL' || !MP.active || isDead) return;
            const killed = amount >= this.health;
            if (isHeadshot && typeof playHeadshotSound === 'function') playHeadshotSound();
            else if (typeof playHitmarkerSound === 'function') playHitmarkerSound();
            showHitmarker(isHeadshot, killed);
            if (hitPoint) showDamagePopup(amount, hitPoint, isHeadshot);

            this.setHealth(this.health - amount);
            const label = killLabel || currentWeapon.killLabel || currentWeaponKey.toUpperCase();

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
                this.respawnTimer = 1e9;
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
                this.parts.leftArm.rotation.x = -swing * 0.75;
                if (this.throwAnimTimer <= 0) this.parts.rightArm.rotation.x = swing * 0.75;
            } else {
                this.parts.leftLeg.rotation.x *= 0.8; this.parts.rightLeg.rotation.x *= 0.8;
                this.parts.leftArm.rotation.x *= 0.8;
                if (this.throwAnimTimer <= 0) this.parts.rightArm.rotation.x *= 0.8;
            }
            if (this.throwAnimTimer > 0) {
                this.throwAnimTimer -= dt;
                if (this.parts.rightArm) {
                    this.parts.rightArm.rotation.x = -Math.PI * 0.7 * (this.throwAnimTimer / 0.45);
                }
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
        if (typeof bots === 'undefined') return;
        for (let i = bots.length - 1; i >= 0; i--) {
            const b = bots[i];
            if (b.isRemote || b.brMode) continue;
            scene.remove(b.mesh);
            b.ragdollLinks.forEach(l => { if (l.mesh.parent) l.mesh.parent.remove(l.mesh); });
            bots.splice(i, 1);
        }
    }

    /* --- Spawning --- */
    function pickSpawnPoint() {
        if (typeof window.pickBestSpawnPoint === 'function') {
            const best = window.pickBestSpawnPoint({ forBot: false });
            if (best && best.pos) return best;
        }
        const useWaypoints = MAP_SPAWNS.length < 4 && NUKETOWN_WAYPOINTS.length > 0;
        if (useWaypoints) {
            const wp = NUKETOWN_WAYPOINTS[Math.floor(Math.random() * NUKETOWN_WAYPOINTS.length)];
            return { pos: new THREE.Vector3(wp.x, wp.y + eyeHeightSpring.position, wp.z), yaw: Math.random() * Math.PI * 2 };
        }
        return MAP_SPAWNS[Math.floor(Math.random() * MAP_SPAWNS.length)];
    }

    function sendSpawn() {
        const p = controls.getObject().position;
        if (!window.BR || !window.BR.active) {
            const sp = pickSpawnPoint();
            if (sp) { p.copy(sp.pos); baseYaw = sp.yaw; basePitch = 0; }
        }
        const eyeH = (window.eyeHeightSpring && typeof window.eyeHeightSpring.position === 'number') ? window.eyeHeightSpring.position : 1.6;
        const payload = {
            id: MP.myId,
            name: MP.myName,
            x: p.x,
            y: p.y - eyeH,
            z: p.z,
            yaw: controls.getObject().rotation.y
        };

        if (peerMgr && peerMgr.hasOpenPeers()) {
            peerMgr.send({ type: 'spawn', data: payload });
        }
        if (MP.signallingSocket && MP.signallingSocket.connected) {
            MP.signallingSocket.emit('spawn', payload);
        }
        MP.aliveSent = true;
    }

    MP.onLocalRespawn = function () {
        MP.aliveSent = false;
    };

    MP.reportSelfDamage = function (amount, currentHealth) {
        if (!MP.aliveSent) return;
        const payload = {
            victimId: MP.myId,
            amount: amount,
            health: (typeof currentHealth === 'number' && Number.isFinite(currentHealth)) ? currentHealth : health
        };
        if (peerMgr && peerMgr.hasOpenPeers()) {
            peerMgr.send({ type: 'self_damage', data: payload });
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

    MP.onLocalThrowable = function (utilityId, origin, velocity, fuse) {
        if (!MP.active) return;
        const payload = {
            id: MP.myId,
            utilityId: utilityId,
            ox: origin.x, oy: origin.y, oz: origin.z,
            vx: velocity.x, vy: velocity.y, vz: velocity.z,
            fuse: fuse || 2.6
        };
        let sentP2P = false;
        if (peerMgr && peerMgr.hasOpenPeers()) {
            sentP2P = peerMgr.send({ type: 'utility_throw', data: payload });
        }
        if (MP.signallingSocket && MP.signallingSocket.connected) {
            MP.signallingSocket.emit('utility_throw', payload);
        }
    };

    MP.onLocalDeploy = function (utilityId, pos) {
        if (!MP.active) return;
        const payload = {
            id: MP.myId,
            utilityId: utilityId,
            x: pos.x, y: pos.y, z: pos.z
        };
        let sentP2P = false;
        if (peerMgr && peerMgr.hasOpenPeers()) {
            sentP2P = peerMgr.send({ type: 'utility_deploy', data: payload });
        }
        if (MP.signallingSocket && MP.signallingSocket.connected) {
            MP.signallingSocket.emit('utility_deploy', payload);
        }
    };

    MP.onLocalRpg = function (origin, forward, speed) {
        if (!MP.active) return;
        const payload = {
            id: MP.myId,
            ox: origin.x, oy: origin.y, oz: origin.z,
            dx: forward.x, dy: forward.y, dz: forward.z,
            speed: speed || 42.0
        };
        let sentP2P = false;
        if (peerMgr && peerMgr.hasOpenPeers()) {
            sentP2P = peerMgr.send({ type: 'utility_rpg', data: payload });
        }
        if (MP.signallingSocket && MP.signallingSocket.connected) {
            MP.signallingSocket.emit('utility_rpg', payload);
        }
    };

    /* --- Remote shot FX: tracer + distance-attenuated gunshot --- */
    const shotRay = new THREE.Raycaster();
    function onRemoteShot(d) {
        if (!d || d.id === MP.myId) return;
        if (!Number.isFinite(d.ox) || !Number.isFinite(d.oy) || !Number.isFinite(d.oz) ||
            !Number.isFinite(d.dx) || !Number.isFinite(d.dy) || !Number.isFinite(d.dz)) return;
        const from = new THREE.Vector3(d.ox, d.oy, d.oz);
        const dir = new THREE.Vector3(d.dx, d.dy, d.dz);
        if (dir.lengthSq() <= 1e-6) return;
        dir.normalize();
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

    /* --- Unified Kill / Death Handler --- */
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
            if (typeof triggerXPFeed === 'function') triggerXPFeed({ isHeadshot: !!d.headshot });
            if (window.CaseSystem && typeof window.CaseSystem.onKill === 'function') {
                try { window.CaseSystem.onKill({ isHeadshot: !!d.headshot, isOnlinePlayer: true }); } catch (e) {}
            }
            if (typeof onPlayerKillStreak === 'function') onPlayerKillStreak(!!d.headshot);
            if (window.GunGame && window.GunGame.enabled && window.GunGame.active && typeof window.GunGame.onPlayerKill === 'function') {
                const victimRp = d.victimId ? MP.remotes.get(String(d.victimId)) : null;
                const victimLabel = d.victimName || (victimRp && victimRp.name) || 'ENEMY';
                window.GunGame.onPlayerKill(victimLabel, !!d.headshot, d.weapon || '');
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

        if (window.GunGame && window.GunGame.enabled && window.GunGame.active) {
            let topName = window.GunGame.leaderName || (MP.myName || 'YOU');
            let topTier = Math.max(window.GunGame.tier || 0, window.GunGame.leaderTier || 0);
            MP.remotes.forEach((rp) => {
                const rTier = Math.min(window.GunGame.maxTier - 1, rp.kills || 0);
                if (rTier > topTier) {
                    topTier = rTier;
                    topName = rp.name || 'PLAYER';
                }
                if ((rp.kills || 0) >= window.GunGame.maxTier && !window.GunGame.matchEnded && typeof window.GunGame.triggerVictory === 'function') {
                    topTier = window.GunGame.maxTier - 1;
                    topName = rp.name || 'PLAYER';
                    window.GunGame.leaderTier = topTier;
                    window.GunGame.leaderName = topName;
                    window.GunGame.triggerVictory(topName);
                }
            });
            window.GunGame.leaderTier = topTier;
            window.GunGame.leaderName = topName;
        }

        updateKDDisplay();
        if (typeof window.updateMatchStatusHUD === 'function') window.updateMatchStatusHUD();
        else updateMatchStatusHUD();
        const killerName = d.killerId === MP.myId ? MP.myName : (d.killerName || 'OPERATOR');
        const victimName = isMe ? MP.myName : (d.victimName || 'OPERATOR');
        addKillFeedEntry(killerName, d.weapon || 'GUN', victimName, { isHeadshot: !!d.headshot, isEnemyKill: isMe, isSelf: d.killerId === MP.myId });
        renderScoreboard();

        if (window.BR && window.BR.active && typeof window.BR.notifyElimination === 'function') {
            const victimRp = MP.remotes.get(String(d.victimId));
            const victimPos = victimRp ? (victimRp.mesh ? victimRp.mesh.position.clone() : null) : (isMe && window.controls && window.controls.getObject ? window.controls.getObject().position.clone() : null);
            window.BR.notifyElimination({
                victimName: victimName,
                killerName: killerName,
                weapon: d.weapon || 'GUN',
                isHeadshot: !!d.headshot,
                victimPos: victimPos
            });
        }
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
            case 'utility_throw': {
                const throwerId = String(msg.data.id || fromId);
                const rp = MP.remotes.get(throwerId);
                if (rp && typeof rp.triggerThrow === 'function') rp.triggerThrow();
                if (typeof window.onRemoteThrowable === 'function') window.onRemoteThrowable(msg.data);
                break;
            }
            case 'utility_deploy': {
                if (typeof window.onRemoteDeployUtility === 'function') window.onRemoteDeployUtility(msg.data);
                break;
            }
            case 'utility_rpg': {
                if (typeof window.onRemoteRpg === 'function') window.onRemoteRpg(msg.data);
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
            const safe = escapeHtml(r.name);
            return `<tr${r.me ? ' style="color:var(--hazard)"' : ''}><td>${i + 1}</td><td>${safe}</td><td>FFA</td><td>${r.kills}</td><td>${r.deaths}</td><td>${kd}</td><td>${r.score}</td></tr>`;
        }).join('');
        const lp = $('lb-team-phantoms'), lg = $('lb-team-ghosts');
        if (lp) lp.innerText = MP.remotes.size + 1;
        if (lg) lg.innerText = 'FFA';
        updateNetworkStatus();
    }

    /* --- Callsign & Room Helpers --- */
    function getDesiredCallsign() {
        const lobbyName = $('mp-lobby-name');
        const mainName = $('mp-name');
        const raw = (lobbyName && lobbyName.value.trim())
            || (mainName && mainName.value.trim())
            || MP.myName
            || localStorage.getItem('mpName')
            || ('OPERATOR-' + Math.floor(1000 + Math.random() * 9000));
        const clean = raw.toUpperCase().slice(0, 16);
        try { localStorage.setItem('mpName', clean); } catch (e) {}
        if (lobbyName && !lobbyName.value.trim()) lobbyName.value = clean;
        if (mainName && !mainName.value.trim()) mainName.value = clean;
        return clean;
    }

    function getDesiredRoomCode() {
        const lobbyRoom = $('mp-lobby-room');
        const mainRoom = $('mp-room');
        const raw = (lobbyRoom && lobbyRoom.value.trim())
            || (mainRoom && mainRoom.value.trim())
            || MP.room
            || localStorage.getItem('mpRoom')
            || 'DEFAULT';
        const clean = raw.toUpperCase().replace(/[^\w\-]/g, '').slice(0, 24) || 'DEFAULT';
        try { localStorage.setItem('mpRoom', clean); } catch (e) {}
        return clean;
    }

    /* --- Connection logic (Signalling + P2P Mesh + Hub Events) --- */
    function ensureSocket(initialName, initialRoom, autoJoin = true) {
        if (MP.signallingSocket) {
            if (autoJoin && !MP.active) {
                const name = (initialName || getDesiredCallsign()).trim();
                const room = (initialRoom || getDesiredRoomCode()).trim().toUpperCase() || 'DEFAULT';
                if (MP.signallingSocket.connected) {
                    MP.signallingSocket.emit('join', { name, room });
                } else {
                    MP.signallingSocket.once('connect', () => {
                        if (MP.isMultiplayerSelected && !MP.active) {
                            MP.signallingSocket.emit('join', { name, room });
                        }
                    });
                }
            }
            return Promise.resolve(MP.signallingSocket);
        }
        if (connectPromise) return connectPromise;

        const onWakeProgress = (info) => {
            const msg = (info && info.message) ? info.message : 'Waking multiplayer server...';
            setStatus(msg);
            updateLobbyConn('connecting', msg.toUpperCase());
        };

        const loader = (window.GAME_CONFIG && typeof window.GAME_CONFIG.ensureSocketIO === 'function')
            ? window.GAME_CONFIG.ensureSocketIO({ onProgress: onWakeProgress })
            : (typeof io === 'function' ? Promise.resolve(io) : Promise.reject(new Error('Socket.IO unavailable')));

        connectPromise = loader.then((ioFn) => {
            if (MP.signallingSocket) return MP.signallingSocket;
            if (typeof ioFn !== 'function') throw new Error('Socket.IO unavailable');

            const name = (initialName || getDesiredCallsign()).trim();
            const room = (initialRoom || getDesiredRoomCode()).trim().toUpperCase() || 'DEFAULT';

            setStatus(`Connecting to ${getBackendUrl()}...`);
            updateLobbyConn('connecting', `CONNECTING TO SERVER...`);

            const socket = ioFn(getBackendUrl(), { reconnection: true });
            MP.signallingSocket = socket;

            if (autoJoin) {
                socket.emit('join', { name, room });
            }

            socket.on('connect', () => {
                console.log('[NET] Signalling socket connected to', getBackendUrl());
                updateLobbyConn(true, MP.active ? `ONLINE · ROOM [${MP.room || room}]` : 'ONLINE · CONNECTED');
                if (!MP.active && !MP.matchmaking.active && MP.isMultiplayerSelected) {
                    setStatus('Multiplayer ready — click FIND MATCH or open ROOM BROWSER.');
                }
                refreshRooms();
            });

            socket.on('welcome', (d) => {
                if (!MP.isMultiplayerSelected) {
                    socket.emit('leave_room');
                    return;
                }
                MP.myId = String(d.id);
                MP.myName = d.name;
                MP.room = d.room || room;
                MP.roomMeta = d.roomMeta || null;
                MP.active = true;
                MP.aliveSent = false;
                MP.myReady = false;

                try { localStorage.setItem('mpRoom', MP.room); } catch (e) {}
                const lr = $('mp-lobby-room'); if (lr) lr.value = MP.room;
                const mr = $('mp-room'); if (mr) mr.value = MP.room;

                removeAIBots();
                MP.remotes.forEach((_, id) => removeRemote(id));
                (d.players || []).forEach(addRemote);

                if (peerMgr) {
                    peerMgr.closeAll();
                    peerMgr = null;
                }
                if (typeof PeerManager === 'function') {
                    peerMgr = new PeerManager(MP.myId, socket);
                    peerMgr.onMessage = (msg, fromId) => handleP2PMessage(msg, fromId);
                    peerMgr.onPeerOpen = () => updateNetworkStatus();
                    peerMgr.onPeerClose = () => updateNetworkStatus();

                    (d.players || []).forEach((p) => {
                        if (String(p.id) !== String(MP.myId)) {
                            peerMgr.connectTo(p.id);
                        }
                    });
                }

                killCount = 0; deathCount = 0; playerScore = 0; teamScorePhantoms = 0; teamScoreGhosts = 0;
                updateKDDisplay(); updateMatchStatusHUD();
                document.body.classList.add('mp-mode');
                setStatus(`Connected as ${d.name} in [${MP.room}] · ${(d.players || []).length + 1} online.`);
                renderScoreboard();
                renderLobbyModal(d.roomMeta || { room: MP.room, players: d.players || [] });
                addKillFeedEntry(`${d.name} joined [${MP.room}]`);
                updateNetworkStatus();
            });

            socket.on('player_joined', (info) => {
                addRemote(info);
                renderScoreboard();
                addKillFeedEntry(`${info.name} joined`);
                if (peerMgr && String(info.id) !== String(MP.myId)) {
                    peerMgr.connectTo(info.id);
                }
                if (socket && socket.connected) {
                    socket.emit('get_lobby', { room: MP.room });
                }
            });

            socket.on('player_left', (id) => {
                const rp = MP.remotes.get(String(id));
                if (rp) addKillFeedEntry(`${rp.name} left`);
                removeRemote(id);
                if (peerMgr) peerMgr.removePeer(id);
                renderScoreboard();
                if (socket && socket.connected) {
                    socket.emit('get_lobby', { room: MP.room });
                }
            });

            socket.on('lobby_update', (d) => {
                MP.roomMeta = d;
                renderLobbyModal(d);
            });

            socket.on('rooms_list', (payload = {}) => {
                MP.roomsCache = Array.isArray(payload.rooms) ? payload.rooms : [];
                updateTelemetryCounts(payload);
                renderRoomBrowser(MP.roomsCache, false);
            });

            socket.on('rooms_updated', (payload = {}) => {
                MP.roomsCache = Array.isArray(payload.rooms) ? payload.rooms : [];
                updateTelemetryCounts(payload);
                renderRoomBrowser(MP.roomsCache, true);
            });

            socket.on('room_created', (roomMeta) => {
                closeCreateRoomModal();
                MP.roomMeta = roomMeta;
                renderLobbyModal(roomMeta);
                switchTab('lobby');
                if (typeof toast === 'function') {
                    toast(`CREATED ROOM [${roomMeta.room}]`, 2400);
                }
            });

            socket.on('room_error', (err = {}) => {
                const msg = err.message || 'Room action failed';
                setStatus(msg, true);
                if (typeof toast === 'function') toast(msg, 2600);
            });

            socket.on('matchmake_status', (st = {}) => {
                updateTelemetryCounts(st);
                if (st.state === 'SEARCHING') {
                    const sec = Math.floor((Date.now() - (MP.matchmaking.startedAt || Date.now())) / 1000);
                    const totalSec = st.timeoutSec || MP.matchmaking.timeoutSec || 30;
                    const modeLabel = st.mode === 'GUN_GAME' ? 'GUN GAME' : (st.mode === 'STANDARD' ? 'TDM' : 'BR');
                    setStatus(`Matchmaking (${modeLabel}): searching for open lobby... (${sec}s / ${totalSec}s)`);
                } else if (st.state === 'CANCELLED') {
                    setMatchmakingUI(false);
                    setStatus('Matchmaking cancelled.');
                }
            });

            socket.on('matchmake_found', (d = {}) => {
                const roomMeta = d.room || {};
                const code = roomMeta.room || MP.room;
                setMatchmakingUI(false);
                if (roomMeta.room) {
                    MP.room = roomMeta.room;
                    MP.roomMeta = roomMeta;
                }
                setStatus(d.created
                    ? `No open lobby found within 30s — created PvP room [${code}]. Deploying...`
                    : `Match found! Joined room [${code}]. Deploying...`);
                closeLobbyModal();
                deployFromMatchmaking(roomMeta);
            });

            socket.on('br_match_start', (d) => {
                console.log('[MP] Received br_match_start:', d);
                if (window.PostMatch && typeof window.PostMatch.closeForExternalLaunch === 'function') {
                    window.PostMatch.closeForExternalLaunch();
                }
                closeLobbyModal();
                const mm = $('main-menu'); if (mm) mm.classList.add('hidden');
                if (window.setGameMode && (!window.BR || !window.BR.enabled)) {
                    window.setGameMode('BATTLE_ROYALE', { skipMapLoad: true });
                }
                if (typeof toast === 'function') {
                    toast(`DEPLOYING ${d.totalPlayers || 20}-SURVIVOR MATCH (HOST: ${d.startedBy || 'LEADER'})`, 3600);
                }
                if (window.BR && typeof window.BR.startMatch === 'function') {
                    window.BR.startMatch({
                        fillBots: d.fillBots,
                        totalPlayers: d.totalPlayers,
                        flightData: { ang: d.flightAng, offset: d.flightOffset },
                        zoneData: { offX: d.zoneOffX, offZ: d.zoneOffZ }
                    });
                }
            });

            socket.on('heroic_match_start', (d = {}) => {
                console.log('[MP] Received heroic_match_start:', d);
                if (window.PostMatch && typeof window.PostMatch.closeForExternalLaunch === 'function') {
                    window.PostMatch.closeForExternalLaunch();
                }
                closeLobbyModal();
                const mm = $('main-menu'); if (mm) mm.classList.add('hidden');
                if (window.Heroic && typeof window.Heroic.startMatch === 'function') {
                    window.Heroic.startMatch({ feverEnabled: Boolean(d.feverEnabled), mpRoom: d.room || null });
                }
            });

            socket.on('heroic_state', (serverState) => {
                if (window.Heroic) window.Heroic.lastServerState = serverState;
            });

            socket.on('tdm_match_start', (d = {}) => {
                console.log('[MP] Received tdm_match_start:', d);
                if (window.PostMatch && typeof window.PostMatch.closeForExternalLaunch === 'function') {
                    window.PostMatch.closeForExternalLaunch();
                }
                if (window.BR && typeof window.BR.teardownForTransition === 'function') {
                    try { window.BR.teardownForTransition(); } catch (e) {}
                }
                closeLobbyModal();
                const mm = $('main-menu'); if (mm) mm.classList.add('hidden');
                const targetMode = d.mode === 'GUN_GAME' ? 'GUN_GAME' : 'STANDARD';
                window.playerHasDeployed = false;
                MP.remotes.forEach((rp) => {
                    if (!rp) return;
                    rp.kills = 0;
                    rp.deaths = 0;
                    rp.score = 0;
                });
                if (typeof window.resetMatchScoresAndTimer === 'function') {
                    window.resetMatchScoresAndTimer();
                }
                if (window.setGameMode) {
                    window.setGameMode(targetMode, { skipMapLoad: true });
                }
                if (targetMode === 'GUN_GAME' && window.GunGame) {
                    window.GunGame.active = false;
                    window.GunGame.matchEnded = false;
                    window.GunGame.tier = 0;
                }
                const targetMap = (d.map && d.map !== 'citymap') ? d.map : 'city_1';
                const deploy = () => {
                    if (typeof window.finishIntermissionAndDeploy === 'function') {
                        window.finishIntermissionAndDeploy();
                    } else {
                        if (typeof window.spawnPlayer === 'function') window.spawnPlayer();
                        if (typeof window.initSpawnLoadout === 'function') window.initSpawnLoadout();
                        window.playerHasDeployed = true;
                        if (window.controls && typeof window.controls.lock === 'function') {
                            try { window.controls.lock(); } catch (e) {}
                        }
                    }
                    const hud = $('hud'); if (hud) hud.classList.remove('hidden');
                    if (typeof toast === 'function') {
                        const prefix = targetMode === 'GUN_GAME' ? 'GUN GAME · ' : '';
                        toast(`${prefix}DEPLOYING ON ${getMapLabel(targetMap)} (HOST: ${d.startedBy || 'LEADER'})`, 3400);
                    }
                };
                if (targetMap && window.currentMapKey !== targetMap && typeof window.loadMap === 'function') {
                    window.loadMap(targetMap, deploy);
                } else {
                    deploy();
                }
            });

            socket.on('postmatch_start', (d) => {
                if (window.PostMatch && typeof window.PostMatch.openFromServer === 'function') {
                    window.PostMatch.openFromServer(d);
                }
            });

            socket.on('postmatch_vote_update', (d) => {
                if (window.PostMatch && typeof window.PostMatch.applyServerVoteUpdate === 'function') {
                    window.PostMatch.applyServerVoteUpdate(d);
                }
            });

            socket.on('postmatch_result', (d) => {
                if (window.PostMatch && typeof window.PostMatch.applyServerResult === 'function') {
                    window.PostMatch.applyServerResult(d);
                }
            });

            /* --- Fallback listeners (Active when operating in server relay mode) --- */
            socket.on('player_state', (s) => {
                if (peerMgr && peerMgr.hasPeer(s.id)) return;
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
                if (peerMgr && peerMgr.hasPeer(d.id)) return;
                onRemoteShot(d);
            });

            socket.on('player_utility_throw', (d) => {
                if (peerMgr && peerMgr.hasPeer(d.id)) return;
                const rp = MP.remotes.get(String(d.id));
                if (rp && typeof rp.triggerThrow === 'function') rp.triggerThrow();
                if (typeof window.onRemoteThrowable === 'function') window.onRemoteThrowable(d);
            });

            socket.on('player_utility_deploy', (d) => {
                if (peerMgr && peerMgr.hasPeer(d.id)) return;
                if (typeof window.onRemoteDeployUtility === 'function') window.onRemoteDeployUtility(d);
            });

            socket.on('player_utility_rpg', (d) => {
                if (peerMgr && peerMgr.hasPeer(d.id)) return;
                if (typeof window.onRemoteRpg === 'function') window.onRemoteRpg(d);
            });

            socket.on('damaged', (d) => {
                if (isDead || !d || !d.attackerId) return;
                const attacker = MP.remotes.get(String(d.attackerId));
                if (attacker) lastAttacker = attacker;
                damagePlayer(d.amount, { fromServer: true, name: d.attackerName, headshot: !!d.headshot, kills: 0, score: 0 });
            });

            socket.on('player_killed', (d) => {
                handlePlayerKilled(d);
            });

            socket.on('disconnect', () => {
                setStatus('Disconnected from server - reconnecting...', true);
                updateLobbyConn(false, 'DISCONNECTED FROM SERVER');
                MP.aliveSent = false;
                MP.remotes.forEach((_, id) => removeRemote(id));
                if (peerMgr) peerMgr.closeAll();
            });

            socket.on('connect_error', () => {
                setStatus(`Cannot reach multiplayer server at ${getBackendUrl()}`, true);
                updateLobbyConn(false, 'CANNOT REACH MULTIPLAYER SERVER');
            });

            return socket;
        }).catch((err) => {
            connectPromise = null;
            const isRemote = Boolean(window.GAME_CONFIG && typeof window.GAME_CONFIG.isRemoteBackend === 'function' && window.GAME_CONFIG.isRemoteBackend());
            const offlineMsg = isRemote
                ? 'Multiplayer server is still waking up or unreachable — please retry in a few seconds.'
                : 'Backend server offline - run "npm start" to enable multiplayer.';
            setStatus(offlineMsg, true);
            updateLobbyConn(false, isRemote ? 'SERVER WAKING / OFFLINE' : 'BACKEND OFFLINE');
            throw err;
        });

        return connectPromise;
    }

    function connect(customName, customRoom) {
        return ensureSocket(customName, customRoom, true).catch(() => null);
    }

    /* ============================================================================
       TACTICAL MULTIPLAYER HUB: TABS, ROOM BROWSER, MATCHMAKING, ROOM LOBBY
       ============================================================================ */
    function updateLobbyConn(status, text) {
        const badge = $('mp-lobby-conn-status');
        const txtEl = $('mp-conn-text');
        if (badge) {
            const dot = badge.querySelector('.mp-status-dot');
            if (dot) {
                dot.className = 'mp-status-dot ' + (status === true ? 'online' : (status === 'connecting' ? 'connecting' : ''));
            }
        }
        if (txtEl && text) txtEl.innerText = text;
    }

    function switchTab(tab) {
        const valid = ['browser', 'lobby'].includes(tab) ? tab : 'browser';
        MP.currentTab = valid;

        const tabs = [
            { id: 'mp-nav-browser', key: 'browser', view: 'mp-view-browser' },
            { id: 'mp-nav-lobby', key: 'lobby', view: 'mp-view-lobby' }
        ];
        tabs.forEach((t) => {
            const btn = $(t.id);
            const view = $(t.view);
            if (btn) btn.classList.toggle('active', t.key === valid);
            if (view) view.classList.toggle('hidden', t.key !== valid);
        });

        const readyBtn = $('btn-mp-lobby-ready');
        const startBtn = $('btn-mp-lobby-start');
        if (readyBtn) readyBtn.classList.toggle('hidden', valid !== 'lobby');
        if (startBtn) startBtn.classList.toggle('hidden', valid !== 'lobby');

        if (valid === 'browser') {
            refreshRooms();
        } else if (valid === 'lobby') {
            if (MP.signallingSocket && MP.signallingSocket.connected) {
                MP.signallingSocket.emit('get_lobby', { room: MP.room });
            } else {
                renderLobbyModal(MP.roomMeta || { room: MP.room, players: [] });
            }
        }
    }

    function getBrowserFilters() {
        return {
            search: ($('mp-browser-search') && $('mp-browser-search').value.trim()) || '',
            mode: ($('mp-browser-mode') && $('mp-browser-mode').value) || 'ALL',
            map: ($('mp-browser-map') && $('mp-browser-map').value) || 'ALL',
            status: ($('mp-browser-status') && $('mp-browser-status').value) || 'ALL',
            hideFull: Boolean($('mp-browser-hide-full') && $('mp-browser-hide-full').checked)
        };
    }

    function filterRoomsLocal(rooms, filters) {
        const list = Array.isArray(rooms) ? rooms : [];
        const f = filters || getBrowserFilters();
        const q = (f.search || '').toLowerCase();
        return list.filter((r) => {
            if (f.mode && f.mode !== 'ALL' && r.mode !== f.mode) return false;
            if (f.map && f.map !== 'ALL' && r.map !== f.map) return false;
            if (f.status && f.status !== 'ALL' && r.status !== f.status) return false;
            if (f.hideFull && r.count >= r.maxPlayers) return false;
            if (q) {
                const hay = `${r.room} ${r.title} ${r.hostName} ${r.map} ${r.mode}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }

    function renderRoomBrowser(rooms, applyLocalFilter = true) {
        const tbody = $('mp-browser-tbody');
        if (!tbody) return;
        const filtered = applyLocalFilter ? filterRoomsLocal(rooms, getBrowserFilters()) : (rooms || []);

        if (!filtered.length) {
            tbody.innerHTML = `
                <tr>
                    <td colspan="7" class="mp-browser-empty">
                        No matching rooms found. Adjust your filters, click <b>+ CREATE ROOM</b>, or start <b>⚡ QUICK MATCH</b>.
                    </td>
                </tr>
            `;
            return;
        }

        tbody.innerHTML = filtered.map((r) => {
            const isCurrent = MP.active && String(r.room) === String(MP.room);
            const isFull = r.count >= r.maxPlayers;
            const modeClass = r.mode === 'GUN_GAME' ? 'gg' : (r.mode === 'STANDARD' ? 'tdm' : 'br');
            const modeLabel = r.mode === 'GUN_GAME' ? 'GUN GAME' : (r.mode === 'STANDARD' ? 'STANDARD TDM' : 'BATTLE ROYALE');
            const statusClass = isFull ? 'full' : (r.status === 'IN_PROGRESS' ? 'in-match' : 'ready');
            const statusLabel = isFull ? 'FULL' : (r.status === 'IN_PROGRESS' ? 'IN PROGRESS' : 'WAITING');
            const botText = r.fillBots && r.bots > 0 ? `+${r.bots} AI` : 'PVP ONLY';
            const actionLabel = isCurrent ? 'IN LOBBY' : (isFull ? 'FULL' : 'JOIN');
            const actionDisabled = (!isCurrent && isFull) ? 'disabled' : '';

            return `
                <tr class="${isCurrent ? 'is-me' : ''}" data-room="${escapeHtml(r.room)}">
                    <td><span class="mp-room-code-pill">${escapeHtml(r.room)}</span></td>
                    <td>
                        <div class="mp-room-title-cell">${escapeHtml(r.title || r.room)}</div>
                        <div class="mp-room-host-sub">HOST: ${escapeHtml(r.hostName || 'SYSTEM')}</div>
                    </td>
                    <td><span class="mp-mode-pill ${modeClass}">${modeLabel}</span></td>
                    <td>${escapeHtml(getMapLabel(r.map))}</td>
                    <td>
                        <b>${r.count} / ${r.maxPlayers}</b>
                        <span class="mp-bot-chip">${botText}</span>
                    </td>
                    <td><span class="mp-status-pill ${statusClass}">${statusLabel}</span></td>
                    <td>
                        <button class="pf-btn-cyan small mp-join-room-btn" data-room="${escapeHtml(r.room)}" type="button" ${actionDisabled}>${actionLabel}</button>
                    </td>
                </tr>
            `;
        }).join('');

        tbody.querySelectorAll('.mp-join-room-btn').forEach((btn) => {
            btn.addEventListener('click', () => {
                const targetRoom = btn.getAttribute('data-room');
                if (!targetRoom) return;
                joinRoom(targetRoom);
            });
        });
    }

    function refreshRooms() {
        const filters = getBrowserFilters();
        if (MP.signallingSocket && MP.signallingSocket.connected) {
            MP.signallingSocket.emit('get_rooms', filters);
            return;
        }
        const qs = new URLSearchParams();
        if (filters.search) qs.set('search', filters.search);
        if (filters.mode && filters.mode !== 'ALL') qs.set('mode', filters.mode);
        if (filters.map && filters.map !== 'ALL') qs.set('map', filters.map);
        if (filters.status && filters.status !== 'ALL') qs.set('status', filters.status);
        if (filters.hideFull) qs.set('hideFull', 'true');

        fetch(apiUrl('/api/rooms?' + qs.toString()))
            .then((r) => r.json())
            .then((d) => {
                if (d && Array.isArray(d.rooms)) {
                    MP.roomsCache = d.rooms;
                    updateTelemetryCounts(d);
                    renderRoomBrowser(d.rooms, false);
                }
            })
            .catch(() => {
                renderRoomBrowser([], false);
            });
    }

    function joinRoom(roomCode, extraOpts = null) {
        const name = getDesiredCallsign();
        const room = String(roomCode || getDesiredRoomCode()).trim().toUpperCase().replace(/[^\w\-]/g, '').slice(0, 24) || 'DEFAULT';

        try { localStorage.setItem('mpRoom', room); } catch (e) {}
        const lr = $('mp-lobby-room'); if (lr) lr.value = room;
        const mr = $('mp-room'); if (mr) mr.value = room;

        ensureSocket(name, room, false).then((socket) => {
            if (!socket) return;
            updateLobbyConn('connecting', `JOINING ROOM [${room}]...`);
            socket.emit('join', Object.assign({ name, room }, extraOpts || {}));
            switchTab('lobby');
        }).catch(() => {});
    }

    function openCreateRoomModal() {
        const modal = $('mp-create-modal');
        if (!modal) return;
        modal.classList.remove('hidden');
        const defaultMode = window.currentGameMode || ((window.BR && window.BR.enabled) ? 'BATTLE_ROYALE' : ((window.GunGame && window.GunGame.enabled) ? 'GUN_GAME' : 'STANDARD'));
        const modeEl = $('mp-create-mode');
        if (modeEl) modeEl.value = defaultMode;
        syncModeMapSelect('mp-create-mode', 'mp-create-map', 'mp-create-max');
    }

    function closeCreateRoomModal() {
        const modal = $('mp-create-modal');
        if (modal) modal.classList.add('hidden');
    }

    function syncModeMapSelect(modeElId, mapElId, maxElId) {
        const modeEl = $(modeElId);
        const mapEl = $(mapElId);
        const maxEl = maxElId ? $(maxElId) : null;
        if (!modeEl || !mapEl) return;

        const isBR = modeEl.value === 'BATTLE_ROYALE';
        const cityOpt = mapEl.querySelector('option[value="citymap"]');
        Array.from(mapEl.options).forEach((opt) => {
            if (opt.value === 'ANY') {
                opt.disabled = false;
                return;
            }
            if (isBR) {
                opt.disabled = opt.value !== 'citymap';
            } else {
                opt.disabled = opt.value === 'citymap';
            }
        });

        if (isBR) {
            if (mapEl.value !== 'ANY') mapEl.value = 'citymap';
            if (maxEl && (!maxEl.dataset.userTouched)) maxEl.value = '20';
        } else {
            if (mapEl.value === 'citymap') mapEl.value = 'city_1';
            if (cityOpt) cityOpt.disabled = true;
            if (maxEl && (!maxEl.dataset.userTouched)) maxEl.value = '12';
        }
    }

    function createRoom(customOpts = null) {
        const name = getDesiredCallsign();
        const opts = customOpts || {
            title: ($('mp-create-title') && $('mp-create-title').value.trim()) || `${name} SQUAD`,
            room: ($('mp-create-code') && $('mp-create-code').value.trim().toUpperCase()) || '',
            mode: ($('mp-create-mode') && $('mp-create-mode').value) || 'BATTLE_ROYALE',
            map: ($('mp-create-map') && $('mp-create-map').value) || 'citymap',
            maxPlayers: Number(($('mp-create-max') && $('mp-create-max').value) || 20),
            isPrivate: Boolean($('mp-create-private') && $('mp-create-private').checked),
            fillBots: ($('mp-create-bots') ? $('mp-create-bots').checked : true)
        };

        ensureSocket(name, opts.room || 'DEFAULT', false).then((socket) => {
            if (!socket) return;
            socket.emit('create_room', Object.assign({ name }, opts));
        }).catch(() => {});
    }

    /* --- Matchmaking --- */
    function formatTimer(ms) {
        const sec = Math.max(0, Math.floor(ms / 1000));
        const m = String(Math.floor(sec / 60)).padStart(2, '0');
        const s = String(sec % 60).padStart(2, '0');
        return `${m}:${s}`;
    }

    function setMatchmakingUI(searching) {
        MP.matchmaking.active = !!searching;
        const playBtn = $('btn-play');

        if (MP.matchmaking.timerId) {
            clearInterval(MP.matchmaking.timerId);
            MP.matchmaking.timerId = null;
        }

        if (searching) {
            MP.matchmaking.startedAt = Date.now();
            const totalSec = MP.matchmaking.timeoutSec || 30;
            const modeLabel = MP.matchmaking.mode === 'GUN_GAME' ? 'GUN GAME' : (MP.matchmaking.mode === 'STANDARD' ? 'TDM' : 'BR');
            const tick = () => {
                const elapsedMs = Date.now() - MP.matchmaking.startedAt;
                const sec = Math.floor(elapsedMs / 1000);
                if (playBtn) {
                    playBtn.innerText = `SEARCHING... ${formatTimer(elapsedMs)} (CANCEL)`;
                    playBtn.classList.add('mp-searching');
                    playBtn.classList.remove('mp-find-match-mode');
                }
                setStatus(`Matchmaking (${modeLabel}): searching for open lobby... (${sec}s / ${totalSec}s)`);
            };
            tick();
            MP.matchmaking.timerId = setInterval(tick, 250);
        } else {
            if (playBtn) {
                playBtn.classList.remove('mp-searching');
                const assetsReady = !window.AssetLoader || !window.AssetLoader.isDone || window.AssetLoader.isDone();
                if (assetsReady) {
                    playBtn.innerText = typeof window.getDeployButtonText === 'function'
                        ? window.getDeployButtonText()
                        : (MP.isMultiplayerSelected ? 'FIND MATCH' : 'DEPLOY');
                }
                playBtn.classList.toggle('mp-find-match-mode', MP.isMultiplayerSelected && !window.playerHasDeployed);
            }
        }
    }

    function deployFromMatchmaking(roomMeta = {}) {
        closeLobbyModal();
        const mm = $('main-menu'); if (mm) mm.classList.add('hidden');
        const mode = roomMeta.mode || (window.currentGameMode || ((window.BR && window.BR.enabled) ? 'BATTLE_ROYALE' : ((window.GunGame && window.GunGame.enabled) ? 'GUN_GAME' : 'STANDARD')));

        if (mode === 'STANDARD' || mode === 'GUN_GAME') {
            if (window.setGameMode) {
                window.setGameMode(mode);
            }
            if (mode === 'GUN_GAME' && window.GunGame) {
                window.GunGame.active = false;
            }
            removeAIBots();
            const targetMap = (roomMeta.map && roomMeta.map !== 'citymap') ? roomMeta.map : 'city_1';
            const deploy = () => {
                if (typeof window.finishIntermissionAndDeploy === 'function') {
                    window.finishIntermissionAndDeploy();
                } else {
                    if (typeof window.spawnPlayer === 'function') window.spawnPlayer();
                    if (typeof window.initSpawnLoadout === 'function') window.initSpawnLoadout();
                    window.playerHasDeployed = true;
                    if (window.controls && typeof window.controls.lock === 'function') {
                        try { window.controls.lock(); } catch (e) {}
                    }
                }
                const hud = $('hud'); if (hud) hud.classList.remove('hidden');
                if (typeof toast === 'function') {
                    const tag = mode === 'GUN_GAME' ? 'GUN GAME · ' : '';
                    toast(`MATCH FOUND · ${tag}DEPLOYED ON ${getMapLabel(targetMap)} [${roomMeta.room || MP.room}]`, 3400);
                }
            };
            if (targetMap && window.currentMapKey !== targetMap && typeof window.loadMap === 'function') {
                window.loadMap(targetMap, deploy);
            } else {
                deploy();
            }
        } else {
            if (window.setGameMode && (!window.BR || !window.BR.enabled)) {
                window.setGameMode('BATTLE_ROYALE');
            }
            if (typeof toast === 'function') {
                toast(`DEPLOYING PVP BR MATCH [${roomMeta.room || MP.room}] (NO AI BOTS)`, 3600);
            }
            if (window.BR && typeof window.BR.startMatch === 'function') {
                const mp = roomMeta.matchParams || null;
                window.BR.startMatch({
                    fillBots: false,
                    totalPlayers: roomMeta.maxPlayers || 20,
                    flightData: mp ? { ang: mp.flightAng, offset: mp.flightOffset } : undefined,
                    zoneData: mp ? { offX: mp.zoneOffX, offZ: mp.zoneOffZ } : undefined
                });
            }
        }
    }

    function startMatchmaking(opts = {}) {
        const name = getDesiredCallsign();
        const defaultMode = window.currentGameMode || ((window.BR && window.BR.enabled) ? 'BATTLE_ROYALE' : ((window.GunGame && window.GunGame.enabled) ? 'GUN_GAME' : 'STANDARD'));
        const mode = opts.mode || defaultMode;
        const map = opts.map || (mode === 'BATTLE_ROYALE' ? 'citymap' : (window.currentMapKey || 'ANY'));
        const timeoutMs = typeof opts.timeoutMs === 'number' ? opts.timeoutMs : 30000;

        MP.matchmaking.mode = mode;
        MP.matchmaking.timeoutSec = Math.round(timeoutMs / 1000);
        setMatchmakingUI(true);

        ensureSocket(name, MP.room, false).then((socket) => {
            if (!socket) return;
            socket.emit('matchmake_start', { name, mode, map, timeoutMs });
        }).catch(() => {
            setMatchmakingUI(false);
            setStatus('Backend offline - start the backend server to use matchmaking.', true);
        });
    }

    function cancelMatchmaking() {
        setMatchmakingUI(false);
        setStatus('Matchmaking cancelled.');
        if (MP.signallingSocket && MP.signallingSocket.connected) {
            MP.signallingSocket.emit('matchmake_cancel');
        }
    }

    /* --- Room Lobby & Settings --- */
    function renderLobbyModal(data) {
        const d = data || {};
        const room = d.room || MP.room || 'DEFAULT';
        const mode = d.mode || (window.currentGameMode || ((window.BR && window.BR.enabled) ? 'BATTLE_ROYALE' : ((window.GunGame && window.GunGame.enabled) ? 'GUN_GAME' : 'STANDARD')));
        const map = d.map || (mode === 'BATTLE_ROYALE' ? 'citymap' : (window.currentMapKey || 'city_1'));
        const maxPlayers = d.maxPlayers || 20;
        const fillBots = d.fillBots !== undefined ? Boolean(d.fillBots) : true;
        const rawPlayers = d.players || [];
        const isConnected = !!(MP.signallingSocket && MP.signallingSocket.connected);

        let displayPlayers = [...rawPlayers];
        const myName = MP.myName || ($('mp-lobby-name') && $('mp-lobby-name').value.trim()) || localStorage.getItem('mpName') || 'OPERATOR';
        const hasMe = displayPlayers.some(p => (MP.myId && p.id === MP.myId) || (p.name === myName));
        if (!hasMe) {
            displayPlayers.unshift({
                id: MP.myId || 'local',
                name: myName,
                alive: false,
                ready: MP.myReady,
                isHost: displayPlayers.length === 0
            });
        }

        const meEntry = displayPlayers.find((p, idx) => (MP.myId && p.id === MP.myId) || p.id === 'local' || p.name === myName) || displayPlayers[0];
        const isLocalHost = Boolean(
            (d.hostId && MP.myId && d.hostId === MP.myId) ||
            (meEntry && meEntry.isHost) ||
            displayPlayers.length <= 1
        );
        if (meEntry && typeof meEntry.ready === 'boolean') {
            MP.myReady = meEntry.ready;
        }

        const humanCount = displayPlayers.length;
        const botsCount = fillBots ? Math.max(0, maxPlayers - humanCount) : 0;

        const countHumansEl = $('mp-count-humans');
        if (countHumansEl) countHumansEl.innerText = `${humanCount} / ${maxPlayers}`;

        const countBotsEl = $('mp-count-bots');
        if (countBotsEl) countBotsEl.innerText = fillBots ? `${botsCount} BOTS` : 'DISABLED';

        const countTotalEl = $('mp-count-total');
        if (countTotalEl) countTotalEl.innerText = `${maxPlayers} ${mode === 'BATTLE_ROYALE' ? 'SURVIVORS' : 'SLOTS'}`;

        const statusEl = $('mp-lobby-match-status');
        if (statusEl) {
            statusEl.innerText = !isConnected
                ? 'OFFLINE (SOLO + BOTS)'
                : (d.status === 'IN_PROGRESS' ? 'IN PROGRESS' : 'READY TO DEPLOY');
        }

        updateLobbyConn(isConnected, isConnected ? `ONLINE · ROOM [${room}]` : 'OFFLINE (CLICK SWITCH ROOM TO RETRY)');

        // Populate Room Settings strip
        const titleInput = $('mp-room-title-input');
        const modeSelect = $('mp-room-mode-select');
        const mapSelect = $('mp-room-map-select');
        const maxSelect = $('mp-room-max-select');
        const privSelect = $('mp-room-private-toggle');
        const botsSelect = $('mp-room-bots-toggle');

        if (titleInput && document.activeElement !== titleInput) {
            titleInput.value = d.title || `${room} LOBBY`;
        }
        if (modeSelect) modeSelect.value = mode;
        if (mapSelect) {
            syncModeMapSelect('mp-room-mode-select', 'mp-room-map-select');
            mapSelect.value = map;
        }
        if (maxSelect) maxSelect.value = String(maxPlayers);
        if (privSelect) privSelect.value = String(Boolean(d.isPrivate));
        if (botsSelect) botsSelect.value = String(fillBots);

        [titleInput, modeSelect, mapSelect, maxSelect, privSelect, botsSelect].forEach((el) => {
            if (el) el.disabled = !isLocalHost || !isConnected;
        });

        const readyBtn = $('btn-mp-lobby-ready');
        if (readyBtn) {
            readyBtn.innerText = MP.myReady ? 'UNREADY' : 'READY UP';
            readyBtn.classList.toggle('is-ready', MP.myReady);
        }

        const startBtn = $('btn-mp-lobby-start');
        if (startBtn) {
            startBtn.innerText = mode === 'GUN_GAME'
                ? 'DEPLOY / START GUN GAME'
                : (mode === 'STANDARD' ? 'DEPLOY / START TDM' : 'DEPLOY / START BR');
        }

        const tbody = $('mp-lobby-roster-body');
        if (tbody) {
            let html = '';
            displayPlayers.forEach((p, idx) => {
                const isMe = (p.id === MP.myId) || (p.id === 'local') || (p.name === myName);
                const isHost = (p.isHost === true) || (d.hostId && p.id === d.hostId) || idx === 0;
                const roleClass = isHost ? 'host' : 'operator';
                const roleText = isHost ? 'HOST' : 'OPERATOR';
                const safeName = escapeHtml(p.name || 'OPERATOR');
                const linkType = isMe ? 'LOCAL' : (peerMgr && peerMgr.hasPeer(p.id) ? 'P2P' : 'RELAY');
                const pillClass = d.status === 'IN_PROGRESS' ? 'in-match' : (p.ready ? 'ready' : 'waiting');
                const pillText = d.status === 'IN_PROGRESS' ? 'IN MATCH' : (p.ready ? 'READY' : 'STANDBY');

                html += `
                    <tr class="${isMe ? 'is-me' : ''}">
                        <td>${idx + 1}</td>
                        <td>${safeName} ${isMe ? '<b style="color:#f59e0b; margin-left:6px;">(YOU)</b>' : ''}</td>
                        <td><span class="mp-role-pill ${roleClass}">${roleText}</span></td>
                        <td><span class="mp-status-pill ${pillClass}">${pillText}</span></td>
                        <td>${linkType}</td>
                    </tr>
                `;
            });

            if (botsCount > 0) {
                html += `
                    <tr class="is-bot">
                        <td>+</td>
                        <td>🤖 ${botsCount} COMBAT AI SURVIVOR BOTS</td>
                        <td><span class="mp-role-pill bot">AI BOTS</span></td>
                        <td><span class="mp-status-pill in-match">AUTO-FILL AT LAUNCH</span></td>
                        <td>BUILT-IN</td>
                    </tr>
                `;
            }
            tbody.innerHTML = html;
        }
    }

    function sendRoomSettingsUpdate() {
        if (!MP.signallingSocket || !MP.signallingSocket.connected) return;
        const payload = {
            title: ($('mp-room-title-input') && $('mp-room-title-input').value.trim()) || undefined,
            mode: ($('mp-room-mode-select') && $('mp-room-mode-select').value) || undefined,
            map: ($('mp-room-map-select') && $('mp-room-map-select').value) || undefined,
            maxPlayers: Number(($('mp-room-max-select') && $('mp-room-max-select').value) || 20),
            isPrivate: ($('mp-room-private-toggle') && $('mp-room-private-toggle').value === 'true'),
            fillBots: ($('mp-room-bots-toggle') && $('mp-room-bots-toggle').value !== 'false')
        };
        MP.signallingSocket.emit('update_room_settings', payload);
    }

    function toggleReady() {
        MP.myReady = !MP.myReady;
        if (MP.signallingSocket && MP.signallingSocket.connected) {
            MP.signallingSocket.emit('set_ready', { ready: MP.myReady });
        }
        renderLobbyModal(MP.roomMeta || { room: MP.room, players: [] });
    }

    function setPlayMode(isMulti) {
        MP.isMultiplayerSelected = Boolean(isMulti);

        const singleBtn = $('btn-mode-single');
        const multiBtn = $('btn-mode-multi');
        if (singleBtn) singleBtn.classList.toggle('active', !MP.isMultiplayerSelected);
        if (multiBtn) multiBtn.classList.toggle('active', MP.isMultiplayerSelected);

        document.body.classList.toggle('mp-selected', MP.isMultiplayerSelected);

        if (MP.isMultiplayerSelected) {
            const savedName = getDesiredCallsign();
            const savedRoom = getDesiredRoomCode();
            ensureSocket(savedName, savedRoom, false).catch(() => null);
        } else {
            if (MP.matchmaking.active) cancelMatchmaking();
            if (MP.signallingSocket && MP.signallingSocket.connected) {
                MP.signallingSocket.emit('leave_room');
            }
            MP.remotes.forEach((_, id) => removeRemote(id));
            if (peerMgr) peerMgr.closeAll();
            MP.active = false;
            MP.aliveSent = false;
            document.body.classList.remove('mp-mode');
            if (typeof window.ensureSingleplayerBots === 'function') {
                window.ensureSingleplayerBots();
            }
        }
    }

    function triggerQuickMatchFromDeploy(opts = {}) {
        if (MP.matchmaking.active) {
            cancelMatchmaking();
            return;
        }
        if (!MP.isMultiplayerSelected) {
            setPlayMode(true);
        }
        const activeMode = window.currentGameMode || ((window.BR && window.BR.enabled) ? 'BATTLE_ROYALE' : ((window.GunGame && window.GunGame.enabled) ? 'GUN_GAME' : 'STANDARD'));
        const mode = opts.mode || activeMode;
        const map = opts.map || (mode === 'BATTLE_ROYALE' ? 'citymap' : (window.currentMapKey || 'ANY'));
        startMatchmaking(Object.assign({ mode, map }, opts));
    }

    function openLobbyModal(initialTab = 'browser') {
        const modal = $('mp-lobby-screen');
        if (!modal) return;
        if (!MP.isMultiplayerSelected) {
            setPlayMode(true);
        }
        modal.classList.remove('hidden');

        const nameInput = $('mp-lobby-name');
        const roomInput = $('mp-lobby-room');
        const savedName = getDesiredCallsign();
        const savedRoom = getDesiredRoomCode();

        if (nameInput) nameInput.value = savedName;
        if (roomInput) roomInput.value = savedRoom;

        ensureSocket(savedName, savedRoom, false).then((socket) => {
            if (socket && socket.connected && MP.active) {
                socket.emit('get_lobby', { room: MP.room });
            }
        }).catch(() => {});

        switchTab(initialTab || 'browser');
    }

    function closeLobbyModal() {
        closeCreateRoomModal();
        const modal = $('mp-lobby-screen');
        if (modal) modal.classList.add('hidden');
    }

    function switchRoom() {
        const name = getDesiredCallsign();
        const room = getDesiredRoomCode();
        joinRoom(room);
    }

    function startMatch() {
        const metaMode = (MP.roomMeta && MP.roomMeta.mode)
            || ($('mp-room-mode-select') && $('mp-room-mode-select').value)
            || (window.currentGameMode || ((window.BR && window.BR.enabled) ? 'BATTLE_ROYALE' : ((window.GunGame && window.GunGame.enabled) ? 'GUN_GAME' : 'STANDARD')));

        if (MP.signallingSocket && MP.signallingSocket.connected) {
            if (metaMode === 'STANDARD' || metaMode === 'GUN_GAME') {
                MP.signallingSocket.emit('match_start', {
                    room: MP.room,
                    mode: metaMode
                });
            } else {
                MP.signallingSocket.emit('br_start_match', {
                    room: MP.room,
                    mode: 'BATTLE_ROYALE',
                    flightAng: Math.random() * Math.PI * 2,
                    flightOffset: (Math.random() - 0.5) * 120,
                    zoneOffX: (Math.random() - 0.5) * 60,
                    zoneOffZ: (Math.random() - 0.5) * 60
                });
            }
        } else {
            closeLobbyModal();
            if (metaMode === 'STANDARD' || metaMode === 'GUN_GAME') {
                if (window.setGameMode) {
                    window.setGameMode(metaMode);
                }
                if (metaMode === 'GUN_GAME' && window.GunGame) {
                    window.GunGame.active = false;
                }
                if (typeof window.startDeploymentFlow === 'function') window.startDeploymentFlow();
            } else {
                if (window.setGameMode && (!window.BR || !window.BR.enabled)) {
                    window.setGameMode('BATTLE_ROYALE');
                }
                if (window.BR && typeof window.BR.startMatch === 'function') {
                    window.BR.startMatch();
                }
            }
        }
    }

    MP.setPlayMode = setPlayMode;
    MP.ensureSocket = ensureSocket;
    MP.triggerQuickMatchFromDeploy = triggerQuickMatchFromDeploy;
    MP.openLobby = openLobbyModal;
    MP.closeLobby = closeLobbyModal;
    MP.switchTab = switchTab;
    MP.refreshRooms = refreshRooms;
    MP.createRoom = createRoom;
    MP.joinRoom = joinRoom;
    MP.startMatchmaking = startMatchmaking;
    MP.cancelMatchmaking = cancelMatchmaking;
    MP.toggleReady = toggleReady;
    MP.updateRoomSettings = sendRoomSettingsUpdate;
    MP.startMatch = startMatch;
    MP.startBRMatch = startMatch;
    MP.reportMatchEnd = function (summary = {}) {
        if (!MP.signallingSocket || !MP.signallingSocket.connected) return false;
        MP.signallingSocket.emit('match_ended', {
            room: MP.room,
            mode: summary.mode,
            map: summary.map,
            outcome: summary.outcome,
            badge: summary.badge,
            title: summary.title,
            subtitle: summary.subtitle,
            sbMeta: summary.sbMeta,
            stats: summary.stats
        });
        return true;
    };
    MP.castPostMatchVote = function (choiceIndex) {
        if (!MP.signallingSocket || !MP.signallingSocket.connected) return false;
        MP.signallingSocket.emit('postmatch_vote', {
            room: MP.room,
            choiceIndex: Number(choiceIndex)
        });
        return true;
    };

    /* --- Local state broadcast (20 Hz) --- */
    setInterval(() => {
        if (!MP.active) return;
        if (isDead || !controls.isLocked) return;
        if (window.BR && window.BR.active && window.BR.state === 'ENDED') return;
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
    function stopKeyProp(el, onEnter) {
        if (!el) return;
        el.addEventListener('keydown', (e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && typeof onEnter === 'function') onEnter();
        });
        el.addEventListener('keyup', (e) => e.stopPropagation());
    }

    function initUI() {
        const nameInput = $('mp-name');
        if (nameInput) {
            nameInput.value = localStorage.getItem('mpName') || '';
            stopKeyProp(nameInput, () => openLobbyModal('browser'));
        }
        const roomInput = $('mp-room');
        if (roomInput) {
            roomInput.value = localStorage.getItem('mpRoom') || '';
            stopKeyProp(roomInput, () => openLobbyModal('browser'));
        }

        const btn = $('btn-multiplayer');
        if (btn) btn.addEventListener('click', () => openLobbyModal('browser'));

        const quickBtnMain = $('btn-quick-match');
        if (quickBtnMain) quickBtnMain.addEventListener('click', () => {
            openLobbyModal('matchmaking');
            startMatchmaking();
        });

        const quickBtnHub = $('btn-mp-quick-match');
        if (quickBtnHub) quickBtnHub.addEventListener('click', () => {
            switchTab('matchmaking');
            startMatchmaking();
        });

        // Default to Singleplayer on startup (no auto multiplayer room join)
        setPlayMode(false);
    }

    if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', initUI);
    else initUI();
})();
