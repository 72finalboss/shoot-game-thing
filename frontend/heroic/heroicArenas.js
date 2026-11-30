/**
 * heroicArenas.js — 4 Real GLB 3D Maps for Heroic 1v1 Card Arena Mode (Y = 120)
 * Loads, scales, BVH-indexes, and dynamically probes walkable spawns/waypoints for:
 *   1. TDM COMPOUND       (tdm_v2)        — map/fps_tdm_map_version_2.glb
 *   2. ANCIENT BATHHOUSE  (bathhouse)     — map/ancient_bath_house_-_modular_set.glb
 *   3. LOW-POLY OUTPOST   (lowpoly_fps)   — map/low-poly_fps_map.glb
 *   4. CONCRETE YARD      (concrete_yard) — map/d597c240f2f44be8bb862169214fa4a9.glb
 */
(function () {
    'use strict';

    class HeroicArenaManager {
        constructor() {
            this.scene = null;
            this.collidableObjects = null;
            this._stashedBaseColliders = null;
            this._baseCollidersStashed = false;
            this.rootGroup = null;
            this.colliders = [];
            this.arenas = [];
            this.activeArena = null;
            this.mountedColliders = [];
            this.zoneMesh = null;
            this.captureRingMesh = null;
            this.captureFillMesh = null;
            this.radarPingMesh = null;
            this.radarPingInnerMesh = null;
            this.radarPingTimer = 0;
            this.built = false;
            this.onArenaReady = null;
            this._loader = null;
            this._preloadQueueRunning = false;
            this._raycaster = null;
        }

        _getLoader() {
            if (this._loader) return this._loader;
            if (typeof THREE === 'undefined' || !THREE.GLTFLoader) return null;
            const loader = new THREE.GLTFLoader();
            if (THREE.DRACOLoader) {
                try {
                    const draco = new THREE.DRACOLoader();
                    draco.setDecoderPath('draco/');
                    loader.setDRACOLoader(draco);
                } catch (e) { /* ignore */ }
            }
            if (typeof MeshoptDecoder !== 'undefined' && typeof loader.setMeshoptDecoder === 'function') {
                try { loader.setMeshoptDecoder(MeshoptDecoder); } catch (e) { /* ignore */ }
            }
            this._loader = loader;
            return loader;
        }

        _getRaycaster() {
            if (!this._raycaster && typeof THREE !== 'undefined') {
                this._raycaster = new THREE.Raycaster();
                this._raycaster.firstHitOnly = true;
            }
            return this._raycaster;
        }

        ensureBuilt(scene, collidableObjects) {
            if (this.built || !scene || typeof THREE === 'undefined') return;
            const data = window.HeroicData;
            if (!data) return;

            this.scene = scene;
            this.collidableObjects = Array.isArray(collidableObjects) ? collidableObjects : null;

            this.rootGroup = new THREE.Group();
            this.rootGroup.name = 'heroic-arenas-root';
            this.rootGroup.visible = false;

            const baseY = data.ARENA_BASE_Y || 120;

            data.MINI_ARENAS.forEach((spec) => {
                const slot = this._createArenaSlot(spec, baseY);
                this.rootGroup.add(slot.group);
                this.arenas.push(slot);
            });

            // Shared Overtime / Final Collapse Energy Zone Cylinder
            const zoneGeo = new THREE.CylinderGeometry(1, 1, 34, 64, 1, true);
            const zoneMat = new THREE.MeshBasicMaterial({
                color: 0x00ffc8,
                transparent: true,
                opacity: 0.22,
                side: THREE.DoubleSide,
                depthWrite: false
            });
            this.zoneMesh = new THREE.Mesh(zoneGeo, zoneMat);
            this.zoneMesh.visible = false;
            this.rootGroup.add(this.zoneMesh);

            // Shared Center Overtime Capture Point Ring
            const capR = data.HEROIC_CONFIG.CAPTURE_RADIUS || 8.2;
            const ringGeo = new THREE.RingGeometry(capR - 0.5, capR, 56);
            const ringMat = new THREE.MeshBasicMaterial({
                color: 0x00ffc8,
                transparent: true,
                opacity: 0.85,
                side: THREE.DoubleSide,
                depthWrite: false
            });
            this.captureRingMesh = new THREE.Mesh(ringGeo, ringMat);
            this.captureRingMesh.rotation.x = -Math.PI / 2;
            this.captureRingMesh.visible = false;
            this.rootGroup.add(this.captureRingMesh);

            const fillGeo = new THREE.CircleGeometry(capR - 0.5, 56);
            const fillMat = new THREE.MeshBasicMaterial({
                color: 0x00ffc8,
                transparent: true,
                opacity: 0.22,
                side: THREE.DoubleSide,
                depthWrite: false
            });
            this.captureFillMesh = new THREE.Mesh(fillGeo, fillMat);
            this.captureFillMesh.rotation.x = -Math.PI / 2;
            this.captureFillMesh.visible = false;
            this.rootGroup.add(this.captureFillMesh);

            // Shared Radar Ping Ring
            const pingR = data.HEROIC_CONFIG.RADAR_PING_RADIUS || 14.5;
            const pingGeo = new THREE.RingGeometry(pingR - 0.65, pingR, 56);
            const pingMat = new THREE.MeshBasicMaterial({
                color: 0xff5a5a,
                transparent: true,
                opacity: 0.85,
                side: THREE.DoubleSide,
                depthWrite: false
            });
            this.radarPingMesh = new THREE.Mesh(pingGeo, pingMat);
            this.radarPingMesh.rotation.x = -Math.PI / 2;
            this.radarPingMesh.visible = false;
            this.rootGroup.add(this.radarPingMesh);

            const beaconGeo = new THREE.CylinderGeometry(0.4, 0.4, 22, 12, 1, true);
            const beaconMat = new THREE.MeshBasicMaterial({
                color: 0xff5a5a,
                transparent: true,
                opacity: 0.35,
                side: THREE.DoubleSide,
                depthWrite: false
            });
            this.radarPingInnerMesh = new THREE.Mesh(beaconGeo, beaconMat);
            this.radarPingInnerMesh.visible = false;
            this.rootGroup.add(this.radarPingInnerMesh);

            scene.add(this.rootGroup);
            this.built = true;
        }

        _createArenaSlot(spec, baseY) {
            const group = new THREE.Group();
            group.name = `heroic-arena-${spec.id}`;
            group.visible = false;

            const cx = spec.offsetX || 0;
            const cz = spec.offsetZ || 0;
            const initialBounds = this._resolvePlayableBounds(spec, null, cx, cz);
            const spanX = Math.max(12, initialBounds.maxX - initialBounds.minX);
            const spanZ = Math.max(12, initialBounds.maxZ - initialBounds.minZ);
            const halfX = spanX * 0.5;
            const halfZ = spanZ * 0.5;
            const midX = (initialBounds.minX + initialBounds.maxX) * 0.5;
            const midZ = (initialBounds.minZ + initialBounds.maxZ) * 0.5;
            const center = new THREE.Vector3(midX, baseY, midZ);
            const spawnA = new THREE.Vector3(midX, baseY + 1.8, midZ + Math.min(20, halfZ * 0.45));
            const spawnB = new THREE.Vector3(midX, baseY, midZ - Math.min(20, halfZ * 0.45));

            // Temporary invisible safety pad so player never falls while GLB streams in
            const padGeo = new THREE.BoxGeometry(Math.max(90, spanX + 12), 1.0, Math.max(90, spanZ + 12));
            const padMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
            const fallbackFloor = new THREE.Mesh(padGeo, padMat);
            fallbackFloor.position.set(midX, baseY - 0.5, midZ);
            fallbackFloor.userData = { materialType: 'concrete', isHeroicFallback: true };
            fallbackFloor.updateMatrixWorld(true);
            group.add(fallbackFloor);

            const wpLimX = Math.round(halfX * 0.45);
            const wpLimZ = Math.round(halfZ * 0.45);
            const waypoints = [
                new THREE.Vector3(midX, baseY, midZ),
                new THREE.Vector3(midX + wpLimX, baseY, midZ),
                new THREE.Vector3(midX - wpLimX, baseY, midZ),
                new THREE.Vector3(midX, baseY, midZ + wpLimZ),
                new THREE.Vector3(midX, baseY, midZ - wpLimZ)
            ];

            return {
                spec,
                group,
                baseY,
                originX: cx,
                originZ: cz,
                loaded: false,
                loading: false,
                error: null,
                model: null,
                fallbackFloor,
                meshColliders: [],
                colliders: [fallbackFloor],
                grapplePoints: [
                    new THREE.Vector3(midX, baseY + 6.5, midZ),
                    new THREE.Vector3(midX + wpLimX, baseY + 6.5, midZ),
                    new THREE.Vector3(midX - wpLimX, baseY + 6.5, midZ)
                ],
                waypoints,
                center,
                spawnA,
                spawnB,
                spawnYawA: 0,
                spawnYawB: Math.PI,
                _lastPairIdx: -1,
                spawnPairs: [{
                    a: spawnA.clone().setY(baseY),
                    b: spawnB.clone(),
                    yawA: 0,
                    yawB: Math.PI
                }],
                floorY: baseY - 1.5,
                bounds: initialBounds,
                maxZoneRadius: Math.min(72, Math.hypot(spanX, spanZ) * 0.52)
            };
        }

        _unmountColliders() {
            if (!Array.isArray(this.collidableObjects) || !this.mountedColliders.length) {
                this.mountedColliders = [];
                this.colliders = [];
                return;
            }
            const mountedSet = new Set(this.mountedColliders);
            for (let i = this.collidableObjects.length - 1; i >= 0; i--) {
                if (mountedSet.has(this.collidableObjects[i])) {
                    this.collidableObjects.splice(i, 1);
                }
            }
            this.mountedColliders = [];
            this.colliders = [];
        }

        _mountArenaColliders(arena) {
            this._unmountColliders();
            this._stashBaseColliders();
            if (!arena || !Array.isArray(arena.colliders)) return;
            this.colliders = arena.colliders.slice();
            if (!Array.isArray(this.collidableObjects)) return;
            for (let i = 0; i < arena.colliders.length; i++) {
                const m = arena.colliders[i];
                this.collidableObjects.push(m);
                this.mountedColliders.push(m);
            }
        }

        _syncZoneAndCapturePosition(arena) {
            if (!arena) return;
            const c = arena.center;
            if (this.zoneMesh) {
                this.zoneMesh.position.set(c.x, c.y + 15, c.z);
            }
            if (this.captureRingMesh && this.captureFillMesh) {
                this.captureRingMesh.position.set(c.x, c.y + 0.14, c.z);
                this.captureFillMesh.position.set(c.x, c.y + 0.12, c.z);
            }
        }

        _loadArenaGlb(arena) {
            if (!arena || arena.loaded || arena.loading) return;
            const loader = this._getLoader();
            if (!loader || !arena.spec?.glbUrl) return;

            arena.loading = true;
            arena.error = null;
            const spec = arena.spec;
            const baseY = arena.baseY;

            loader.load(
                spec.glbUrl,
                (gltf) => {
                    try {
                        const model = gltf.scene || (gltf.scenes && gltf.scenes[0]);
                        if (!model) throw new Error('Empty GLTF scene');

                        // Hide reference dummy nodes (e.g. "Man 1.8m_4" in concrete_yard)
                        if (spec.hideNodeRegex) {
                            model.traverse((o) => {
                                if (o.name && spec.hideNodeRegex.test(o.name)) {
                                    o.visible = false;
                                }
                            });
                        }

                        const scale = spec.scale || 1.0;
                        model.scale.setScalar(scale);
                        model.updateMatrixWorld(true);

                        // Measure visible bounds for horizontal centering
                        const bb0 = new THREE.Box3();
                        const tmpB = new THREE.Box3();
                        model.traverse((o) => {
                            if (!o.isMesh || !o.geometry) return;
                            let vis = o.visible !== false;
                            let p = o.parent;
                            while (vis && p) {
                                if (p.visible === false) vis = false;
                                p = p.parent;
                            }
                            if (!vis) return;
                            if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
                            if (o.geometry.boundingBox && !o.geometry.boundingBox.isEmpty()) {
                                tmpB.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
                                bb0.union(tmpB);
                            }
                        });
                        if (bb0.isEmpty()) bb0.setFromObject(model);

                        const cx = spec.offsetX || 0;
                        const cz = spec.offsetZ || 0;
                        const midX = (bb0.min.x + bb0.max.x) * 0.5;
                        const midZ = (bb0.min.z + bb0.max.z) * 0.5;
                        model.position.set(
                            cx - midX,
                            baseY - (spec.floorOffsetY || 0) * scale,
                            cz - midZ
                        );
                        model.updateMatrixWorld(true);

                        const bb = new THREE.Box3();
                        const meshColliders = [];

                        model.traverse((o) => {
                            if (!o.isMesh || !o.geometry) return;
                            let vis = o.visible !== false;
                            let p = o.parent;
                            while (vis && p) {
                                if (p.visible === false) vis = false;
                                p = p.parent;
                            }
                            if (!vis) return;

                            if (!o.geometry.attributes.normal) {
                                try { o.geometry.computeVertexNormals(); } catch (e) { /* ignore */ }
                            }
                            if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
                            if (o.geometry.boundingBox && !o.geometry.boundingBox.isEmpty()) {
                                tmpB.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
                                bb.union(tmpB);
                            }

                            const mats = Array.isArray(o.material) ? o.material : [o.material];
                            mats.forEach((mat) => {
                                if (!mat) return;
                                mat.side = THREE.DoubleSide;
                                if (mat.map && typeof THREE.sRGBEncoding !== 'undefined') {
                                    mat.map.encoding = THREE.sRGBEncoding;
                                    mat.map.needsUpdate = true;
                                }
                                mat.needsUpdate = true;
                            });
                            o.castShadow = false;
                            o.receiveShadow = true;
                            o.frustumCulled = true;
                            o.userData = Object.assign(o.userData || {}, {
                                materialType: 'concrete',
                                heroicArenaId: spec.id
                            });

                            if (typeof o.geometry.computeBoundsTree === 'function' && !o.geometry.boundsTree) {
                                try { o.geometry.computeBoundsTree({ maxLeafTris: 10 }); } catch (e) { /* ignore */ }
                            }
                            meshColliders.push(o);
                        });

                        if (bb.isEmpty()) bb.setFromObject(model);

                        // Freeze static transforms for crisp FPS
                        model.traverse((o) => {
                            o.updateMatrixWorld(true);
                            o.matrixAutoUpdate = false;
                        });

                        // Tight invisible containment shell, cutout blockers & catch floor matching exact playable borders
                        const playableBounds = this._resolvePlayableBounds(spec, bb, cx, cz);
                        const pSpanX = Math.max(12, playableBounds.maxX - playableBounds.minX);
                        const pSpanZ = Math.max(12, playableBounds.maxZ - playableBounds.minZ);
                        const pMidX = (playableBounds.minX + playableBounds.maxX) * 0.5;
                        const pMidZ = (playableBounds.minZ + playableBounds.maxZ) * 0.5;
                        const wallH = Math.max(24, (bb.max.y - bb.min.y) + 12);
                        const wallY = bb.min.y + wallH * 0.5 - 1.0;
                        const invisMat = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
                        const extraColliders = [];

                        const addInvisBox = (x, y, z, w, h, d) => {
                            const geom = new THREE.BoxGeometry(w, h, d);
                            if (typeof geom.computeBoundsTree === 'function') {
                                geom.computeBoundsTree();
                            }
                            const m = new THREE.Mesh(geom, invisMat);
                            m.position.set(x, y, z);
                            m.updateMatrixWorld(true);
                            m.matrixAutoUpdate = false;
                            m.userData = { materialType: 'concrete', isHeroicBoundary: true };
                            arena.group.add(m);
                            extraColliders.push(m);
                        };
                        addInvisBox(pMidX, bb.min.y - 1.0, pMidZ, pSpanX + 6, 1.0, pSpanZ + 6);
                        addInvisBox(playableBounds.minX - 0.6, wallY, pMidZ, 1.2, wallH, pSpanZ + 4);
                        addInvisBox(playableBounds.maxX + 0.6, wallY, pMidZ, 1.2, wallH, pSpanZ + 4);
                        addInvisBox(pMidX, wallY, playableBounds.minZ - 0.6, pSpanX + 4, wallH, 1.2);
                        addInvisBox(pMidX, wallY, playableBounds.maxZ + 0.6, pSpanX + 4, wallH, 1.2);

                        const cutouts = Array.isArray(spec.voidCutouts) ? spec.voidCutouts : [];
                        for (let ci = 0; ci < cutouts.length; ci++) {
                            const c = cutouts[ci];
                            const cMinX = cx + c.minX;
                            const cMaxX = cx + c.maxX;
                            const cMinZ = cz + c.minZ;
                            const cMaxZ = cz + c.maxZ;
                            const cw = Math.max(0.5, cMaxX - cMinX);
                            const cd = Math.max(0.5, cMaxZ - cMinZ);
                            addInvisBox((cMinX + cMaxX) * 0.5, wallY, (cMinZ + cMaxZ) * 0.5, cw, wallH, cd);
                        }

                        // Remove temporary fallback floor and attach real GLB model
                        if (arena.fallbackFloor) {
                            arena.group.remove(arena.fallbackFloor);
                            arena.fallbackFloor = null;
                        }
                        arena.model = model;
                        arena.group.add(model);
                        arena.meshColliders = meshColliders;
                        arena.colliders = meshColliders.concat(extraColliders);
                        arena.bounds = playableBounds;
                        arena.floorY = Math.min(baseY - 1.2, bb.min.y - 0.25);
                        arena.maxZoneRadius = Math.min(72, Math.hypot(pSpanX, pSpanZ) * 0.52);

                        // Probe genuine walkable floor points, spawns, center, waypoints & grapple hooks
                        this._probeArenaGeometry(arena, bb, baseY);

                        arena.loaded = true;
                        arena.loading = false;

                        if (this.activeArena === arena && this.rootGroup && this.rootGroup.visible) {
                            this._mountArenaColliders(arena);
                            this._syncZoneAndCapturePosition(arena);
                            if (typeof this.onArenaReady === 'function') {
                                this.onArenaReady(arena);
                            }
                        }

                        // Warm-preload remaining 3 arenas in background so next rounds are instant
                        this._preloadNextArena();
                    } catch (err) {
                        console.error('[HeroicArenas] Failed to initialize GLB arena:', spec.id, err);
                        arena.loading = false;
                        arena.error = err;
                    }
                },
                undefined,
                (err) => {
                    console.error('[HeroicArenas] Failed to load GLB:', spec.glbUrl, err);
                    arena.loading = false;
                    arena.error = err;
                }
            );
        }

        _probeArenaGeometry(arena, bb, baseY) {
            const rc = this._getRaycaster();
            const meshes = arena.meshColliders;
            if (!rc || !meshes || !meshes.length) return;

            const b = arena.bounds || { minX: bb.min.x, maxX: bb.max.x, minZ: bb.min.z, maxZ: bb.max.z };
            const spanX = Math.max(8, b.maxX - b.minX);
            const spanZ = Math.max(8, b.maxZ - b.minZ);
            const midX = (b.minX + b.maxX) * 0.5;
            const midZ = (b.minZ + b.maxZ) * 0.5;
            const marginX = Math.min(2.5, spanX * 0.1);
            const marginZ = Math.min(2.5, spanZ * 0.1);
            const maxSpawnH = arena.spec.maxSpawnHeight || 4.5;

            const downDir = new THREE.Vector3(0, -1, 0);
            const upDir = new THREE.Vector3(0, 1, 0);
            const origin = new THREE.Vector3();
            const normalMat = new THREE.Matrix3();
            const worldNormal = new THREE.Vector3();
            const horizDirs = [];
            for (let i = 0; i < 8; i++) {
                const a = (i / 8) * Math.PI * 2;
                horizDirs.push(new THREE.Vector3(Math.cos(a), 0, Math.sin(a)));
            }

            const probeFloorAt = (gx, gz) => {
                // Probe from both upper courtyard height and lower indoor ceiling height
                const probeHeights = [baseY + maxSpawnH, baseY + 2.05];
                for (let hIdx = 0; hIdx < probeHeights.length; hIdx++) {
                    const startY = probeHeights[hIdx];
                    origin.set(gx, startY, gz);
                    rc.set(origin, downDir);
                    rc.near = 0.05;
                    rc.far = maxSpawnH + 6.0;
                    const hits = rc.intersectObjects(meshes, false);
                    if (!hits.length) continue;

                    const hit = hits[0];
                    const hitY = hit.point.y;
                    if (hitY < baseY - 2.5 || hitY > baseY + maxSpawnH - 0.4) continue;

                    // Verify walkable surface normal (upward-facing floor, not steep wall)
                    if (hit.face) {
                        normalMat.getNormalMatrix(hit.object.matrixWorld);
                        worldNormal.copy(hit.face.normal).applyMatrix3(normalMat).normalize();
                        if (Math.abs(worldNormal.y) < 0.72) continue;
                    }

                    // Headroom check: ensure at least 2.0m clear above floor
                    origin.set(gx, hitY + 0.25, gz);
                    rc.set(origin, upDir);
                    rc.near = 0.05;
                    rc.far = 2.05;
                    if (rc.intersectObjects(meshes, false).length > 0) continue;

                    // Horizontal clearance check at waist/chest height (8 directions)
                    let minClear = 8.0;
                    origin.set(gx, hitY + 1.05, gz);
                    rc.near = 0.05;
                    rc.far = 6.0;
                    for (let d = 0; d < horizDirs.length; d++) {
                        rc.set(origin, horizDirs[d]);
                        const hHits = rc.intersectObjects(meshes, false);
                        if (hHits.length > 0 && hHits[0].distance < minClear) {
                            minClear = hHits[0].distance;
                        }
                    }
                    if (minClear >= 1.15) {
                        return { x: gx, y: hitY, z: gz, minClear };
                    }
                }
                return null;
            };

            const gridCols = 14;
            const gridRows = 14;
            const usableX = Math.max(4, spanX - marginX * 2);
            const usableZ = Math.max(4, spanZ - marginZ * 2);
            const candidates = [];

            for (let ix = 0; ix <= gridCols; ix++) {
                const gx = b.minX + marginX + (usableX * ix) / gridCols;
                for (let iz = 0; iz <= gridRows; iz++) {
                    const gz = b.minZ + marginZ + (usableZ * iz) / gridRows;
                    if (!this.isPointInsidePlayable(arena, gx, gz, 1.0)) continue;
                    const res = probeFloorAt(gx, gz);
                    if (res) candidates.push(res);
                }
            }

            // Ensure playable center itself is probed directly too
            const directCenter = this.isPointInsidePlayable(arena, midX, midZ, 1.0)
                ? probeFloorAt(midX, midZ)
                : null;
            if (directCenter) candidates.push(directCenter);

            if (candidates.length >= 2) {
                // Center: walkable open floor closest to geometric center
                let bestCenter = candidates[0];
                let bestCenterScore = Infinity;
                for (let i = 0; i < candidates.length; i++) {
                    const c = candidates[i];
                    const distCenter = Math.hypot(c.x - midX, c.z - midZ);
                    const score = distCenter - Math.min(2.5, c.minClear) * 1.2;
                    if (score < bestCenterScore) {
                        bestCenterScore = score;
                        bestCenter = c;
                    }
                }
                arena.center.set(bestCenter.x, bestCenter.y, bestCenter.z);

                // Spawn pairs: up to 5 distinct well-spaced opposite pairs with cover between spawns
                const openCands = candidates.filter((c) => c.minClear >= 1.55);
                const spawnPool = openCands.length >= 2 ? openCands : candidates;
                const idealDist = Math.max(22, Math.min(58, Math.hypot(spanX, spanZ) * 0.52));

                const eyeFrom = new THREE.Vector3();
                const eyeTo = new THREE.Vector3();
                const sightDir = new THREE.Vector3();
                const scoredPairs = [];

                for (let i = 0; i < spawnPool.length; i++) {
                    const a = spawnPool[i];
                    for (let j = i + 1; j < spawnPool.length; j++) {
                        const b = spawnPool[j];
                        const dist = Math.hypot(a.x - b.x, a.z - b.z);
                        if (dist < 14) continue;
                        // Prefer well-spaced opposite points close to ideal 1v1 combat distance + cover between spawns
                        const distScore = 40 - Math.abs(dist - idealDist);
                        const clearScore = Math.min(4.0, a.minClear) + Math.min(4.0, b.minClear);
                        const midDist = Math.hypot(((a.x + b.x) * 0.5) - midX, ((a.z + b.z) * 0.5) - midZ);
                        let losPenalty = 0;
                        eyeFrom.set(a.x, a.y + 1.55, a.z);
                        eyeTo.set(b.x, b.y + 1.55, b.z);
                        const eyeDist = eyeFrom.distanceTo(eyeTo);
                        if (eyeDist > 0.5) {
                            sightDir.subVectors(eyeTo, eyeFrom).divideScalar(eyeDist);
                            rc.set(eyeFrom, sightDir);
                            rc.near = 0.25;
                            rc.far = Math.max(0.5, eyeDist - 0.5);
                            const sightHits = rc.intersectObjects(meshes, false);
                            if (sightHits.length === 0 || sightHits[0].distance >= eyeDist - 0.8) {
                                losPenalty = 18;
                            }
                        }
                        const score = distScore + clearScore * 3.0 - midDist * 0.25 - losPenalty;
                        scoredPairs.push({ a, b, score });
                    }
                }

                scoredPairs.sort((p1, p2) => p2.score - p1.score);
                const distinctPairs = [];
                for (let i = 0; i < scoredPairs.length && distinctPairs.length < 5; i++) {
                    const cand = scoredPairs[i];
                    const tooClose = distinctPairs.some((p) =>
                        (Math.hypot(cand.a.x - p.a.x, cand.a.z - p.a.z) < 6.0 && Math.hypot(cand.b.x - p.b.x, cand.b.z - p.b.z) < 6.0)
                        || (Math.hypot(cand.a.x - p.b.x, cand.a.z - p.b.z) < 6.0 && Math.hypot(cand.b.x - p.a.x, cand.b.z - p.a.z) < 6.0)
                    );
                    if (!tooClose) distinctPairs.push(cand);
                }

                if (distinctPairs.length > 0) {
                    arena.spawnPairs = distinctPairs.map(({ a, b }) => ({
                        a: new THREE.Vector3(a.x, a.y, a.z),
                        b: new THREE.Vector3(b.x, b.y, b.z),
                        yawA: Math.atan2(a.x - b.x, a.z - b.z),
                        yawB: Math.atan2(b.x - a.x, b.z - a.z)
                    }));
                    const first = arena.spawnPairs[0];
                    arena.spawnA.set(first.a.x, first.a.y + 1.75, first.a.z);
                    arena.spawnB.set(first.b.x, first.b.y, first.b.z);
                    arena.spawnYawA = first.yawA;
                    arena.spawnYawB = first.yawB;
                    arena._lastPairIdx = 0;
                } else {
                    const a = spawnPool[0];
                    const b = spawnPool[spawnPool.length - 1];
                    arena.spawnA.set(a.x, a.y + 1.75, a.z);
                    arena.spawnB.set(b.x, b.y, b.z);
                    arena.spawnYawA = Math.atan2(a.x - b.x, a.z - b.z);
                    arena.spawnYawB = Math.atan2(b.x - a.x, b.z - a.z);
                    arena.spawnPairs = [{
                        a: new THREE.Vector3(a.x, a.y, a.z),
                        b: new THREE.Vector3(b.x, b.y, b.z),
                        yawA: arena.spawnYawA,
                        yawB: arena.spawnYawB
                    }];
                    arena._lastPairIdx = 0;
                }

                // Distribute navigation waypoints across the arena (>= 5m spacing)
                const wps = [];
                const sorted = candidates.slice().sort((a, b) => b.minClear - a.minClear);
                for (let i = 0; i < sorted.length && wps.length < 36; i++) {
                    const c = sorted[i];
                    if (wps.every((w) => Math.hypot(w.x - c.x, w.z - c.z) >= 5.0)) {
                        wps.push(new THREE.Vector3(c.x, c.y, c.z));
                    }
                }
                if (wps.length > 0) arena.waypoints = wps;

                // Grapple anchors elevated above distributed walkable zones
                const grapples = [];
                const gStep = Math.max(1, Math.floor(wps.length / 8));
                for (let i = 0; i < wps.length && grapples.length < 10; i += gStep) {
                    const w = wps[i];
                    grapples.push(new THREE.Vector3(w.x, Math.min(bb.max.y - 0.4, w.y + 5.8), w.z));
                }
                if (grapples.length > 0) arena.grapplePoints = grapples;
            }
        }

        _preloadNextArena() {
            if (this._preloadQueueRunning) return;
            const next = this.arenas.find((a) => !a.loaded && !a.loading && !a.error);
            if (!next) return;
            this._preloadQueueRunning = true;
            setTimeout(() => {
                this._preloadQueueRunning = false;
                if (!next.loaded && !next.loading) {
                    this._loadArenaGlb(next);
                }
            }, 350);
        }

        _resolvePlayableBounds(spec, bb, cx, cz) {
            const pb = spec && spec.playableBoundsLocal;
            if (pb && Number.isFinite(pb.minX) && Number.isFinite(pb.maxX) && Number.isFinite(pb.minZ) && Number.isFinite(pb.maxZ)) {
                return {
                    minX: cx + pb.minX,
                    maxX: cx + pb.maxX,
                    minZ: cz + pb.minZ,
                    maxZ: cz + pb.maxZ
                };
            }
            const halfX = (spec && spec.sizeX ? spec.sizeX : (spec && spec.size ? spec.size : 68)) * 0.5;
            const halfZ = (spec && spec.sizeZ ? spec.sizeZ : (spec && spec.size ? spec.size : 68)) * 0.5;
            if (bb) {
                return {
                    minX: bb.min.x + 0.5,
                    maxX: bb.max.x - 0.5,
                    minZ: bb.min.z + 0.5,
                    maxZ: bb.max.z - 0.5
                };
            }
            return {
                minX: cx - halfX + 0.5,
                maxX: cx + halfX - 0.5,
                minZ: cz - halfZ + 0.5,
                maxZ: cz + halfZ - 0.5
            };
        }

        _getCutoutWorldRects(arena, margin = 0) {
            const cutouts = arena && arena.spec && Array.isArray(arena.spec.voidCutouts)
                ? arena.spec.voidCutouts
                : [];
            if (!cutouts.length) return [];
            const ox = typeof arena.originX === 'number'
                ? arena.originX
                : (arena.spec && typeof arena.spec.offsetX === 'number' ? arena.spec.offsetX : arena.center.x);
            const oz = typeof arena.originZ === 'number'
                ? arena.originZ
                : (arena.spec && typeof arena.spec.offsetZ === 'number' ? arena.spec.offsetZ : arena.center.z);
            const rects = [];
            for (let i = 0; i < cutouts.length; i++) {
                const c = cutouts[i];
                rects.push({
                    minX: ox + c.minX - margin,
                    maxX: ox + c.maxX + margin,
                    minZ: oz + c.minZ - margin,
                    maxZ: oz + c.maxZ + margin
                });
            }
            return rects;
        }

        isPointInsidePlayable(arena, x, z, margin = 0) {
            const a = arena || this.activeArena;
            if (!a || !a.bounds) return true;
            const b = a.bounds;
            const eps = 1e-4;
            if (x < b.minX + margin - eps || x > b.maxX - margin + eps ||
                z < b.minZ + margin - eps || z > b.maxZ - margin + eps) {
                return false;
            }
            const rects = this._getCutoutWorldRects(a, margin);
            for (let i = 0; i < rects.length; i++) {
                const r = rects[i];
                if (x > r.minX + eps && x < r.maxX - eps && z > r.minZ + eps && z < r.maxZ - eps) {
                    return false;
                }
            }
            return true;
        }

        clampPointToPlayable(pos, margin = 0.45, arena = null) {
            const a = arena || this.activeArena;
            if (!a || !a.bounds || !pos) return false;
            const b = a.bounds;
            const minX = b.minX + margin;
            const maxX = Math.max(minX, b.maxX - margin);
            const minZ = b.minZ + margin;
            const maxZ = Math.max(minZ, b.maxZ - margin);

            let px = Math.max(minX, Math.min(maxX, pos.x));
            let pz = Math.max(minZ, Math.min(maxZ, pos.z));
            let changed = (px !== pos.x || pz !== pos.z);

            const rects = this._getCutoutWorldRects(a, margin);
            if (rects.length && !this.isPointInsidePlayable(a, px, pz, margin)) {
                const xEdges = [];
                const zEdges = [];
                for (let i = 0; i < rects.length; i++) {
                    const r = rects[i];
                    xEdges.push(r.minX, r.maxX);
                    zEdges.push(r.minZ, r.maxZ);
                }
                let bestX = px;
                let bestZ = pz;
                let bestDistSq = Infinity;
                const consider = (kx, kz) => {
                    if (!this.isPointInsidePlayable(a, kx, kz, margin)) return;
                    const dx = kx - px;
                    const dz = kz - pz;
                    const d2 = dx * dx + dz * dz;
                    if (d2 < bestDistSq) {
                        bestDistSq = d2;
                        bestX = kx;
                        bestZ = kz;
                    }
                };
                for (let i = 0; i < xEdges.length; i++) consider(xEdges[i], pz);
                for (let j = 0; j < zEdges.length; j++) consider(px, zEdges[j]);
                for (let i = 0; i < xEdges.length; i++) {
                    for (let j = 0; j < zEdges.length; j++) {
                        consider(xEdges[i], zEdges[j]);
                    }
                }
                if (bestDistSq < Infinity) {
                    px = bestX;
                    pz = bestZ;
                    changed = true;
                } else if (a.center) {
                    px = Math.max(minX, Math.min(maxX, a.center.x));
                    pz = Math.max(minZ, Math.min(maxZ, a.center.z));
                    changed = true;
                }
            }

            pos.x = px;
            pos.z = pz;
            return changed;
        }

        _stashBaseColliders() {
            if (this._baseCollidersStashed || !Array.isArray(this.collidableObjects)) return;
            const mountedSet = new Set(this.mountedColliders);
            this._stashedBaseColliders = this.collidableObjects.filter((obj) => (
                !mountedSet.has(obj) && !(obj && obj.userData && (obj.userData.isHeroicBoundary || obj.userData.isHeroicFallback))
            ));
            this.collidableObjects.length = 0;
            this._baseCollidersStashed = true;
        }

        _restoreBaseColliders() {
            if (!this._baseCollidersStashed || !Array.isArray(this.collidableObjects)) return;
            const existing = new Set(this.collidableObjects);
            if (Array.isArray(this._stashedBaseColliders)) {
                for (let i = 0; i < this._stashedBaseColliders.length; i++) {
                    const obj = this._stashedBaseColliders[i];
                    if (obj && !existing.has(obj)) {
                        this.collidableObjects.push(obj);
                        existing.add(obj);
                    }
                }
            }
            this._stashedBaseColliders = null;
            this._baseCollidersStashed = false;
        }

        setVisible(visible) {
            const show = Boolean(visible);
            if (this.rootGroup) this.rootGroup.visible = show;
            if (!show) {
                this._unmountColliders();
                this._restoreBaseColliders();
            } else {
                this._stashBaseColliders();
                if (this.activeArena) {
                    this._mountArenaColliders(this.activeArena);
                }
            }
        }

        activateArena(arenaId) {
            const found = this.arenas.find((a) => a.spec.id === arenaId) || this.arenas[0];
            this.activeArena = found || null;
            if (!this.activeArena) return null;

            // Show ONLY the active GLB arena and mount ONLY its colliders
            this.arenas.forEach((a) => {
                if (a.group) a.group.visible = (a === this.activeArena);
            });
            if (this.rootGroup && this.rootGroup.visible) {
                this._mountArenaColliders(this.activeArena);
            }

            if (!this.activeArena.loaded && !this.activeArena.loading) {
                this._loadArenaGlb(this.activeArena);
            } else if (this.activeArena.loaded) {
                this._preloadNextArena();
            }

            this._syncZoneAndCapturePosition(this.activeArena);
            if (this.zoneMesh) this.zoneMesh.visible = false;
            if (this.captureRingMesh) this.captureRingMesh.visible = false;
            if (this.captureFillMesh) this.captureFillMesh.visible = false;
            if (this.radarPingMesh) this.radarPingMesh.visible = false;
            if (this.radarPingInnerMesh) this.radarPingInnerMesh.visible = false;
            this.radarPingTimer = 0;

            return this.activeArena;
        }

        getActiveColliders() {
            return this.activeArena ? this.activeArena.colliders : [];
        }

        sampleFloorY(x, fromY, z, fallbackY) {
            const arena = this.activeArena;
            const rc = this._getRaycaster();
            if (!arena || !arena.loaded || !rc || !arena.meshColliders.length) {
                return fallbackY !== undefined ? fallbackY : (arena ? arena.center.y : 120);
            }
            rc.set(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0));
            rc.near = 0.05;
            rc.far = 8.0;
            const hits = rc.intersectObjects(arena.meshColliders, false);
            if (hits.length > 0) return hits[0].point.y;
            return fallbackY !== undefined ? fallbackY : arena.center.y;
        }

        isHorizontalBlocked(origin, dir, maxDist) {
            const arena = this.activeArena;
            const rc = this._getRaycaster();
            if (!arena || !arena.loaded || !rc || !arena.meshColliders.length) return false;
            rc.set(origin, dir);
            rc.near = 0.05;
            rc.far = maxDist;
            return rc.intersectObjects(arena.meshColliders, false).length > 0;
        }

        rollRoundSpawns(arena = this.activeArena) {
            if (!arena) return null;
            const pairs = Array.isArray(arena.spawnPairs) && arena.spawnPairs.length > 0 ? arena.spawnPairs : null;
            if (pairs) {
                let idx = Math.floor(Math.random() * pairs.length);
                if (pairs.length > 1 && idx === arena._lastPairIdx) {
                    idx = (idx + 1 + Math.floor(Math.random() * (pairs.length - 1))) % pairs.length;
                }
                arena._lastPairIdx = idx;
                const pair = pairs[idx];
                const flip = Math.random() < 0.5;
                const pA = flip ? pair.b : pair.a;
                const pB = flip ? pair.a : pair.b;
                arena.spawnA.set(pA.x, pA.y + 1.75, pA.z);
                arena.spawnB.set(pB.x, pB.y, pB.z);
                arena.spawnYawA = Math.atan2(pA.x - pB.x, pA.z - pB.z);
                arena.spawnYawB = Math.atan2(pB.x - pA.x, pB.z - pA.z);
            }
            return {
                spawnA: arena.spawnA,
                spawnB: arena.spawnB,
                yawA: arena.spawnYawA,
                yawB: arena.spawnYawB
            };
        }

        traceThrowLanding(origin, flatDir, desiredDist, fallbackFloorY) {
            const arena = this.activeArena;
            const dir = flatDir.clone().setY(0);
            if (dir.lengthSq() < 0.0001) dir.set(0, 0, -1);
            dir.normalize();

            let moveDist = Math.max(0, desiredDist || 0);
            const rc = this._getRaycaster();
            if (arena && arena.loaded && rc && arena.meshColliders.length && moveDist > 0.2) {
                const probeOrigin = new THREE.Vector3(origin.x, origin.y + 0.2, origin.z);
                rc.set(probeOrigin, dir);
                rc.near = 0.05;
                rc.far = moveDist;
                const hits = rc.intersectObjects(arena.meshColliders, false);
                if (hits.length > 0) {
                    moveDist = Math.max(0.8, hits[0].distance - 0.85);
                }
            }

            const landed = new THREE.Vector3(
                origin.x + dir.x * moveDist,
                origin.y,
                origin.z + dir.z * moveDist
            );
            if (arena) {
                this.clampPointToPlayable(landed, 0.6, arena);
            }
            const defaultBaseY = (window.HeroicData && window.HeroicData.ARENA_BASE_Y) || 180;
            const baseFallback = fallbackFloorY !== undefined ? fallbackFloorY : (arena ? arena.center.y : defaultBaseY);
            const floorY = this.sampleFloorY(landed.x, origin.y + 3.5, landed.z, baseFallback);
            return new THREE.Vector3(landed.x, floorY, landed.z);
        }

        updateZoneVisual(active, radius, isFinalCollapse) {
            if (!this.zoneMesh || !this.activeArena) return;
            this.zoneMesh.visible = Boolean(active && radius > 0.15);
            if (this.zoneMesh.visible) {
                const r = Math.max(0.2, radius);
                this.zoneMesh.scale.set(r, 1, r);
                this.zoneMesh.material.color.setHex(isFinalCollapse ? 0xff3b4e : 0x00ffc8);
                this.zoneMesh.material.opacity = isFinalCollapse ? 0.34 : 0.22;
            }
        }

        updateCaptureVisual(active, progress, owner) {
            if (!this.captureRingMesh || !this.captureFillMesh) return;
            this.captureRingMesh.visible = Boolean(active);
            this.captureFillMesh.visible = Boolean(active && progress > 0.01);
            if (active) {
                const col = owner === 'opponent' ? 0xff4d4d : 0x00ffc8;
                this.captureRingMesh.material.color.setHex(col);
                this.captureFillMesh.material.color.setHex(col);
                const s = Math.max(0.05, Math.min(1, progress));
                this.captureFillMesh.scale.set(s, s, 1);
            }
        }

        triggerRadarPing(worldPos, durationSec = 2.0) {
            if (!this.radarPingMesh || !this.radarPingInnerMesh || !worldPos) return;
            const y = worldPos.y + 0.18;
            this.radarPingMesh.position.set(worldPos.x, y, worldPos.z);
            this.radarPingInnerMesh.position.set(worldPos.x, y + 11, worldPos.z);
            this.radarPingMesh.visible = true;
            this.radarPingInnerMesh.visible = true;
            this.radarPingTimer = durationSec;
        }

        tickVisuals(dt) {
            if (this.radarPingTimer > 0) {
                this.radarPingTimer = Math.max(0, this.radarPingTimer - dt);
                const pulse = 0.85 + 0.15 * Math.sin(performance.now() * 0.014);
                if (this.radarPingMesh) this.radarPingMesh.scale.set(pulse, pulse, 1);
                if (this.radarPingTimer <= 0) {
                    if (this.radarPingMesh) this.radarPingMesh.visible = false;
                    if (this.radarPingInnerMesh) this.radarPingInnerMesh.visible = false;
                }
            }
        }
    }

    window.HeroicArenas = new HeroicArenaManager();
})();
