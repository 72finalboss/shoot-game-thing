/* ============================================================================
   BR LOOT — world loot, backpack/inventory, ammo, armor, death crates, meds.
   Owner: loot-system. Public API: window.BRLoot (see scratch/br/CONTRACT.md).
   Loaded after brData.js / game.js, before brBots.js / battleRoyale.js.
   Classic script (no modules). All state lives on br.player / br.loot, which
   are owned by the Lead's core — this file only owns the loot module logic.
   ============================================================================ */
(function () {
    'use strict';

    const D = window.BRData;
    const THREE = window.THREE;
    if (!D || !THREE || !D.ITEM_CATALOG) {
        console.warn('[BRLoot] BRData/THREE unavailable — loot module disabled');
        window.BRLoot = window.BRLoot || { version: 'disabled' };
        return;
    }

    const CAT = D.ITEM_CATALOG;
    const RC = D.RARITY_COLORS || {};
    const CSS_RARITY = D.RARITY_CSS || {};

    /* ------------------------------------------------------------------ */
    /* Constants                                                           */
    /* ------------------------------------------------------------------ */
    const CAPACITY_BY_LEVEL = [80, 150, 220, 300];
    const NEAR_RADIUS = 2.8;             // getNearbyLoot radius (contract) (decreased from 4.2)
    const PICKUP_RANGE = 4.2;            // max distance pickup() accepts (decreased from 6.0)
    const MAX_WORLD_ITEMS = 1400;        // balanced world pickup cap across houses + streets
    const LOD_DIST = 42;                 // hide pickup meshes past this distance
    const LOD_SQ = LOD_DIST * LOD_DIST;
    const ANIM_DIST_SQ = 30 * 30;        // bob/spin only this close (rest frozen)
    const VIS_REFRESH = 0.25;            // LOD visibility recompute at 4 Hz
    const NEAR_REFRESH = 0.12;           // seconds between nearby list rebuilds
    const RARE_RING_RARITIES = { RARE: 1, EPIC: 1, LEGENDARY: 1 };
    const INTERIOR_POINTS_CAP = 750;     // max cached indoor spawn points (covers all houses)
    const INTERIOR_DOOR_LIMIT = 180;     // doors sampled per map
    const INTERIOR_MIN_POINTS = 60;      // below this the corridor/house scanner kicks in
    const DEFAULT_ATTACH = { scope: 'iron', muzzle: 'none', stock: 'standard', mag: 'standard', handle: 'none' };
    const ATTACH_PARTS = ['scope', 'muzzle', 'stock', 'mag', 'handle'];
    const BOOST_DRAIN = 0.55;            // boost meter units per second
    const BLOCKED_GAME_UTILS = ['medkit', 'syringe', 'golden_apple'];

    // Backpack item <-> game utilityCounts id mirror table.
    const UTIL_MIRROR = [
        { game: 'grenade', item: 'frag' },
        { game: 'smoke', item: 'smoke' },
        { game: 'molotov', item: 'molotov' },
        { game: 'flashbang', item: 'flashbang' },
        { game: 'ammobox', item: 'ammobox' },
        { game: 'jumppad', item: 'jumppad' }
    ];

    // Visual shape table per item type: geometry factory, rest height, spin flag.
    const TYPE_SHAPE = {
        weapon: { y: 0.22, rot: true },
        ammo: { y: 0.16, rot: true },
        backpack: { y: 0.26, rot: true },
        helmet: { y: 0.14, rot: true },
        vest: { y: 0.28, rot: true },
        medical: { y: 0.16, rot: true },
        boost: { y: 0.18, rot: true },
        utility: { y: 0.16, rot: true },
        attachment: { y: 0.13, rot: true },
        death_crate: { y: 0.28, rot: false }
    };

    /* ------------------------------------------------------------------ */
    /* Module state (closure-private)                                      */
    /* ------------------------------------------------------------------ */
    const S = {
        br: null,
        inited: false,
        uid: 0,
        time: 0,
        nearTimer: 0,
        nearStamp: 0,
        tmp: new THREE.Vector3(),
        down: new THREE.Vector3(0, -1, 0),
        ray: null,
        scene: null,
        geom: Object.create(null),        // cached shared geometries
        bodyMat: Object.create(null),     // type|rarity -> material
        ringMat: Object.create(null),     // rarity -> material
        crateMat: null,
        beamMat: null,
        smokeMat: null,
        weaponDefs: Object.create(null),  // synthetic catalog defs for guns
        weaponDefaults: Object.create(null), // pristine attachment defaults per weapon key
        attByPartKey: Object.create(null),   // "part|key" -> itemId
        mirror: Object.create(null),      // last utilityCounts values we pushed
        mirrorReady: false,
        blockedUtils: false,
        lastReserve: -1,
        lastReserveKey: '',
        boostHudTimer: 0,
        visTimer: 0,
        visibleCount: 0,
        draw: { ringCount: 0, lodUpdates: 0, animated: 0 },
        interior: { key: '', points: [], stats: { doors: 0, fromDoors: 0, fromBuildings: 0, ms: 0 } },
        bldBoxes: null,
        pendingWeaponUpgrades: [],
        stats: { clusters: 0, items: 0, skipped: 0, ms: 0, interiorItems: 0, interiorClusters: 0 },
        lootVision: false,
        glowMatCache: Object.create(null),
        glowGeoDiamond: null,
        glowGeoWire: null,
        glowGeoBeam: null,
        glowGeoBox: null
    };

    /* ------------------------------------------------------------------ */
    /* Small helpers                                                       */
    /* ------------------------------------------------------------------ */
    function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
    function randRange(a, b) { return a + Math.random() * (b - a); }
    function randInt(a, b) { return Math.floor(a + Math.random() * (b - a + 1)); }
    function pick(arr) { return arr[Math.floor(Math.random() * arr.length)]; }
    function round1(v) { return Math.round(v * 10) / 10; }

    function getScene() {
        const sc = window.scene || (window.BRBridge && window.BRBridge.scene) || S.scene;
        if (sc) S.scene = sc;
        return sc;
    }

    function getLoadouts() {
        const b = window.BRBridge;
        if (b && b.loadouts) return b.loadouts;
        return null;
    }
    function getAttachmentsTable() {
        const b = window.BRBridge;
        return (b && b.ATTACHMENTS) || null;
    }

    function getPlayerPos(br) {
        try {
            if (br && typeof br.getPlayerPos === 'function') {
                const p = br.getPlayerPos();
                if (p && typeof p.x === 'number') return p;
            }
        } catch (e) { /* fall through */ }
        try {
            if (window.controls && window.controls.getObject) return window.controls.getObject().position;
        } catch (e) { /* ignore */ }
        try { if (window.camera) return window.camera.position; } catch (e) { /* ignore */ }
        return null;
    }

    function isMeleeKey(key) {
        const w = window.WEAPONS && window.WEAPONS[key];
        return !!(w && w.type === 'MELEE');
    }

    function rarityOf(def) {
        return (def && def.rarity) || 'COMMON';
    }

    function rarityColor(def) {
        return RC[rarityOf(def)] || 0x9ca3af;
    }

    function toast(br, text, ms) {
        if (!br) return;
        try { if (typeof br.toast === 'function') br.toast(text, ms || 2200); } catch (e) { /* ignore */ }
    }

    function playPickupSound() {
        try { if (typeof window.playPickupSound === 'function') window.playPickupSound(); } catch (e) { /* ignore */ }
    }

    function audioPlay(name) {
        try { if (window.BRAudio) window.BRAudio.play(name); } catch (e) { /* ignore */ }
    }

    function getHealth() {
        try { if (window.BRBridge && typeof window.BRBridge.health === 'number') return window.BRBridge.health; } catch (e) { /* ignore */ }
        return (typeof window.health === 'number') ? window.health : 100;
    }
    function setHealth(v) {
        if (isPlayerDead() && v > 0) return;
        try { window.health = v; } catch (e) { /* ignore */ }
        try { if (window.BRBridge) window.BRBridge.health = v; } catch (e) { /* ignore */ }
    }
    function getMaxHealth() {
        try { if (window.BRBridge && typeof window.BRBridge.maxPlayerHealth === 'number') return window.BRBridge.maxPlayerHealth; } catch (e) { /* ignore */ }
        return 100;
    }
    function isPlayerDead() {
        try { if (window.BRBridge && typeof window.BRBridge.isDead === 'boolean') return window.BRBridge.isDead; } catch (e) { /* ignore */ }
        return !!window.isDead;
    }
    function refreshHealthHud() {
        try { if (typeof window.updateHealthHUD === 'function') window.updateHealthHUD(); } catch (e) { /* ignore */ }
    }
    function refreshAmmoHud() {
        try { if (typeof window.updateAmmoHUD === 'function') window.updateAmmoHUD(); } catch (e) { /* ignore */ }
    }
    function refreshUtilityHud() {
        try {
            const b = window.BRBridge;
            if (b && typeof b.updateUtilityHUD === 'function') { b.updateUtilityHUD(); return; }
            if (typeof window.updateUtilityHUD === 'function') window.updateUtilityHUD();
        } catch (e) { /* ignore */ }
    }

    /* ------------------------------------------------------------------ */
    /* Player / loot container plumbing                                    */
    /* ------------------------------------------------------------------ */
    function ensureLoot(br) {
        if (!br) return null;
        if (!br.loot || typeof br.loot !== 'object') br.loot = {};
        if (!Array.isArray(br.loot.items)) br.loot.items = [];
        if (!Array.isArray(br.loot.crates)) br.loot.crates = [];
        if (!Array.isArray(br.loot.nearby)) br.loot.nearby = [];
        if (!('openCrate' in br.loot)) br.loot.openCrate = null;
        return br.loot;
    }

    function ensurePlayer(br) {
        if (!br) return null;
        if (!br.player || typeof br.player !== 'object') br.player = {};
        const p = br.player;
        if (!p.items || typeof p.items !== 'object') p.items = {};
        if (!p.attachments || typeof p.attachments !== 'object') p.attachments = {};
        if (typeof p.backpackLevel !== 'number') p.backpackLevel = 0;
        if (typeof p.capacity !== 'number') p.capacity = CAPACITY_BY_LEVEL[p.backpackLevel] || 80;
        if (typeof p.usedWeight !== 'number') p.usedWeight = 0;
        if (typeof p.boostMeter !== 'number') p.boostMeter = 0;
        if (typeof p.boostSpeedMult !== 'number') p.boostSpeedMult = 1;
        if (!('helmet' in p)) p.helmet = null;
        if (!('vest' in p)) p.vest = null;
        return p;
    }

    /* ------------------------------------------------------------------ */
    /* Shared geometry / material caches + authentic 3D pickup meshes       */
    /* ------------------------------------------------------------------ */
    function geo(key, factory) {
        let g = S.geom[key];
        if (!g) { g = factory(); S.geom[key] = g; }
        return g;
    }
    function bodyGeometry(type) {
        switch (type) {
            case 'weapon': return geo('weapon', function () { return new THREE.BoxGeometry(0.92, 0.16, 0.16); });
            case 'ammo': return geo('ammo', function () { return new THREE.BoxGeometry(0.36, 0.24, 0.22); });
            case 'backpack': return geo('backpack', function () { return new THREE.BoxGeometry(0.42, 0.46, 0.28); });
            case 'helmet': return geo('helmet', function () { return new THREE.CylinderGeometry(0.2, 0.26, 0.22, 10); });
            case 'vest': return geo('vest', function () { return new THREE.BoxGeometry(0.44, 0.5, 0.18); });
            case 'boost': return geo('boost', function () { return new THREE.CylinderGeometry(0.09, 0.11, 0.3, 8); });
            case 'utility': return geo('utility', function () { return new THREE.SphereGeometry(0.15, 8, 6); });
            case 'attachment': return geo('attachment', function () { return new THREE.BoxGeometry(0.34, 0.09, 0.14); });
            case 'death_crate': return geo('crate', function () { return new THREE.BoxGeometry(0.85, 0.55, 0.85); });
            case 'medical': default: return geo('medical', function () { return new THREE.BoxGeometry(0.34, 0.24, 0.24); });
        }
    }
    function bodyMaterial(type, rarity) {
        const key = type + '|' + rarity;
        let m = S.bodyMat[key];
        if (!m) {
            const color = RC[rarity] || 0x9ca3af;
            m = new THREE.MeshStandardMaterial({
                color: color, metalness: 0.35, roughness: 0.5,
                emissive: color, emissiveIntensity: 0.16
            });
            S.bodyMat[key] = m;
        }
        return m;
    }
    function makeStdMat(color, roughness, metalness, emissive, emissiveIntensity) {
        const key = 'mat_' + color + '_' + (roughness || 0.5) + '_' + (metalness || 0.3) + '_' + (emissive || 0);
        let m = S.bodyMat[key];
        if (!m) {
            m = new THREE.MeshStandardMaterial({
                color: color,
                roughness: roughness !== undefined ? roughness : 0.5,
                metalness: metalness !== undefined ? metalness : 0.3,
                emissive: emissive || 0x000000,
                emissiveIntensity: emissiveIntensity || 0
            });
            S.bodyMat[key] = m;
        }
        return m;
    }
    function addPart(group, geometry, material, x, y, z, rx, ry, rz) {
        const mesh = new THREE.Mesh(geometry, material);
        if (x || y || z) mesh.position.set(x || 0, y || 0, z || 0);
        if (rx || ry || rz) mesh.rotation.set(rx || 0, ry || 0, rz || 0);
        mesh.castShadow = false;
        mesh.receiveShadow = false;
        group.add(mesh);
        return mesh;
    }
    function ringGeometry() {
        return geo('ring', function () { return new THREE.RingGeometry(0.24, 0.42, 14); });
    }
    function ringMaterial(rarity) {
        let m = S.ringMat[rarity];
        if (!m) {
            m = new THREE.MeshBasicMaterial({
                color: RC[rarity] || 0x9ca3af, transparent: true, opacity: 0.5,
                side: THREE.DoubleSide, depthWrite: false
            });
            S.ringMat[rarity] = m;
        }
        return m;
    }

    // Build authentic, lightweight 3D models for all loot items on the ground.
    // Clones real weapon GLB models from gunsLoad when available, uses utilitiesFX
    // models for utilities, and procedural composite models with shared geometries for gear.
    function buildItemModel3D(def) {
        const group = new THREE.Group();
        const type = def.type;
        const id = def.id;
        const rarity = rarityOf(def);
        const rColor = RC[rarity] || 0x9ca3af;

        // 1. WEAPON: Use real GLB model clone if available
        if (type === 'weapon') {
            let model = null;
            if (typeof window.buildAnyWeaponGlb === 'function') {
                const res = window.buildAnyWeaponGlb(id, {});
                if (res && res.node) model = res.node.clone(true);
            }
            if (!model && typeof window.buildMeleeGlb === 'function') {
                const m = window.buildMeleeGlb(id);
                if (m) model = m.clone(true);
            }
            if (model) {
                const b0 = new THREE.Box3().setFromObject(model);
                const size = b0.getSize(new THREE.Vector3());
                const maxDim = Math.max(size.x, size.y, size.z) || 1;
                let targetLen = 0.82;
                const w = window.WEAPONS && window.WEAPONS[id];
                if (w && w.type === 'SECONDARY') targetLen = 0.28;
                else if (w && w.type === 'MELEE') targetLen = 0.35;
                else if (id === 'm249' || id === 'bar' || id === 'barrett' || id === 'AWP') targetLen = 0.98;
                else if (id === 'rpg') targetLen = 1.05;
                model.scale.multiplyScalar(targetLen / maxDim);
                const b1 = new THREE.Box3().setFromObject(model);
                const center = b1.getCenter(new THREE.Vector3());
                model.position.sub(center);
                model.rotation.z = Math.PI * 0.04;
                group.add(model);
                group.userData.isGlbWeapon = true;
                return group;
            }
            // Procedural rifle / pistol fallback while GLBs are finishing load
            const darkMetal = makeStdMat(0x2d3748, 0.4, 0.7);
            const bodyMat = makeStdMat(rColor, 0.5, 0.4, rColor, 0.15);
            const w = window.WEAPONS && window.WEAPONS[id];
            const isPistol = (w && w.type === 'SECONDARY');
            if (isPistol) {
                addPart(group, geo('p_slide', () => new THREE.BoxGeometry(0.24, 0.065, 0.045)), darkMetal, 0, 0.04, 0);
                addPart(group, geo('p_frame', () => new THREE.BoxGeometry(0.18, 0.05, 0.04)), bodyMat, -0.01, 0, 0);
                addPart(group, geo('p_grip', () => new THREE.BoxGeometry(0.045, 0.12, 0.038)), darkMetal, -0.05, -0.06, 0, 0, 0, -0.25);
            } else {
                addPart(group, geo('w_recv', () => new THREE.BoxGeometry(0.32, 0.09, 0.06)), bodyMat, 0, 0.02, 0);
                addPart(group, geo('w_barr', () => new THREE.CylinderGeometry(0.016, 0.016, 0.38, 8)), darkMetal, 0.32, 0.03, 0, 0, 0, Math.PI / 2);
                addPart(group, geo('w_guard', () => new THREE.BoxGeometry(0.22, 0.06, 0.055)), darkMetal, 0.22, 0.028, 0);
                addPart(group, geo('w_mag', () => new THREE.BoxGeometry(0.055, 0.16, 0.04)), darkMetal, 0.04, -0.09, 0, 0, 0, -0.15);
                addPart(group, geo('w_grip', () => new THREE.BoxGeometry(0.045, 0.12, 0.038)), darkMetal, -0.08, -0.08, 0, 0, 0, -0.3);
                addPart(group, geo('w_stock', () => new THREE.BoxGeometry(0.22, 0.08, 0.045)), bodyMat, -0.24, 0.01, 0);
            }
            group.userData.needsGlbUpgrade = id;
            if (S.pendingWeaponUpgrades) S.pendingWeaponUpgrades.push({ group: group, itemId: id, rarity: rarity });
            return group;
        }

        // 2. UTILITY: Use utilitiesFX.buildUtilityMesh if available
        if (type === 'utility') {
            if (window.utilitiesFX && typeof window.utilitiesFX.buildUtilityMesh === 'function') {
                const u = window.utilitiesFX.buildUtilityMesh(def.utilId || id);
                if (u) {
                    const b0 = new THREE.Box3().setFromObject(u);
                    const size = b0.getSize(new THREE.Vector3());
                    const maxDim = Math.max(size.x, size.y, size.z) || 1;
                    u.scale.multiplyScalar(0.26 / maxDim);
                    const b1 = new THREE.Box3().setFromObject(u);
                    const center = b1.getCenter(new THREE.Vector3());
                    u.position.sub(center);
                    group.add(u);
                    return group;
                }
            }
        }

        // 3. MEDICAL & BOOSTS
        if (id === 'medkit') {
            if (window.utilitiesFX && typeof window.utilitiesFX.buildUtilityMesh === 'function') {
                const mk = window.utilitiesFX.buildUtilityMesh('medkit');
                if (mk) {
                    mk.scale.multiplyScalar(0.95);
                    group.add(mk);
                    return group;
                }
            }
            const shell = makeStdMat(0xf8fafc, 0.35, 0.2);
            const red = makeStdMat(0xdc2626, 0.4, 0.1, 0x991b1b, 0.3);
            const metal = makeStdMat(0x64748b, 0.3, 0.8);
            addPart(group, geo('mk_box', () => new THREE.BoxGeometry(0.30, 0.18, 0.14)), shell, 0, 0, 0);
            addPart(group, geo('mk_rim', () => new THREE.BoxGeometry(0.305, 0.02, 0.145)), metal, 0, 0, 0);
            addPart(group, geo('mk_c1', () => new THREE.BoxGeometry(0.035, 0.10, 0.005)), red, 0, 0, 0.072);
            addPart(group, geo('mk_c2', () => new THREE.BoxGeometry(0.10, 0.035, 0.005)), red, 0, 0, 0.072);
            addPart(group, geo('mk_hdl', () => new THREE.BoxGeometry(0.12, 0.025, 0.02)), metal, 0, 0.10, 0);
            return group;
        }
        if (id === 'firstaid') {
            const pouch = makeStdMat(0xb91c1c, 0.6, 0.2);
            const white = makeStdMat(0xf8fafc, 0.4, 0.1);
            const red = makeStdMat(0xdc2626, 0.3, 0.1, 0xef4444, 0.3);
            const metal = makeStdMat(0x475569, 0.4, 0.6);
            addPart(group, geo('fa_pouch', () => new THREE.BoxGeometry(0.24, 0.16, 0.12)), pouch, 0, 0, 0);
            addPart(group, geo('fa_sq', () => new THREE.BoxGeometry(0.08, 0.08, 0.005)), white, 0, 0, 0.062);
            addPart(group, geo('fa_c1', () => new THREE.BoxGeometry(0.02, 0.06, 0.008)), red, 0, 0, 0.064);
            addPart(group, geo('fa_c2', () => new THREE.BoxGeometry(0.06, 0.02, 0.008)), red, 0, 0, 0.064);
            addPart(group, geo('fa_zip', () => new THREE.BoxGeometry(0.245, 0.015, 0.125)), metal, 0, 0.05, 0);
            return group;
        }
        if (id === 'bandage') {
            const gauze = makeStdMat(0xf1f5f9, 0.7, 0.1);
            const green = makeStdMat(0x10b981, 0.4, 0.2, 0x059669, 0.25);
            const core = makeStdMat(0x64748b, 0.5, 0.3);
            addPart(group, geo('bnd_roll', () => new THREE.CylinderGeometry(0.065, 0.065, 0.12, 16)), gauze, 0, 0, 0);
            addPart(group, geo('bnd_seal', () => new THREE.CylinderGeometry(0.067, 0.067, 0.035, 16)), green, 0, 0, 0);
            addPart(group, geo('bnd_core', () => new THREE.CylinderGeometry(0.018, 0.018, 0.122, 12)), core, 0, 0, 0);
            return group;
        }
        if (id === 'energydrink') {
            const can = makeStdMat(0x0284c7, 0.25, 0.4, 0x0284c7, 0.2);
            const silver = makeStdMat(0xd1d5db, 0.2, 0.85);
            addPart(group, geo('ed_body', () => new THREE.CylinderGeometry(0.042, 0.042, 0.15, 16)), can, 0, 0, 0);
            addPart(group, geo('ed_top', () => new THREE.CylinderGeometry(0.038, 0.042, 0.012, 16)), silver, 0, 0.078, 0);
            addPart(group, geo('ed_btm', () => new THREE.CylinderGeometry(0.042, 0.038, 0.01, 16)), silver, 0, -0.078, 0);
            addPart(group, geo('ed_tab', () => new THREE.BoxGeometry(0.014, 0.004, 0.024)), silver, 0, 0.086, 0.01);
            return group;
        }
        if (id === 'painkiller') {
            const bottle = makeStdMat(0xd97706, 0.3, 0.2, 0xb45309, 0.2);
            const cap = makeStdMat(0xffffff, 0.3, 0.1);
            const label = makeStdMat(0xf8fafc, 0.8, 0.05);
            addPart(group, geo('pk_bot', () => new THREE.CylinderGeometry(0.045, 0.045, 0.13, 16)), bottle, 0, 0, 0);
            addPart(group, geo('pk_cap', () => new THREE.CylinderGeometry(0.049, 0.049, 0.024, 16)), cap, 0, 0.074, 0);
            addPart(group, geo('pk_lbl', () => new THREE.CylinderGeometry(0.046, 0.046, 0.075, 16, 1, false, 0, Math.PI * 1.3)), label, 0, -0.005, 0);
            return group;
        }

        // 4. HELMETS
        if (type === 'helmet') {
            const lvl = def.level || 1;
            const hColor = lvl === 1 ? 0x16a34a : (lvl === 2 ? 0x1e40af : 0x312e81);
            const shellMat = makeStdMat(hColor, 0.45, 0.35, hColor, 0.15);
            const dark = makeStdMat(0x1e293b, 0.5, 0.5);
            const visorMat = makeStdMat(0x0f172a, 0.15, 0.95);
            addPart(group, geo('hlm_dome' + lvl, () => new THREE.SphereGeometry(0.155 + lvl * 0.01, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.62)), shellMat, 0, 0.04, 0);
            if (lvl === 1) {
                addPart(group, geo('hlm_chin', () => new THREE.BoxGeometry(0.16, 0.045, 0.12)), shellMat, 0, -0.04, 0.07);
                addPart(group, geo('hlm_vis1', () => new THREE.CylinderGeometry(0.145, 0.145, 0.065, 14, 1, true, -Math.PI * 0.4, Math.PI * 0.8)), visorMat, 0, 0.02, 0);
            } else if (lvl === 2) {
                addPart(group, geo('hlm_rim', () => new THREE.TorusGeometry(0.15, 0.018, 6, 18)), dark, 0, -0.02, 0, Math.PI / 2, 0, 0);
                addPart(group, geo('hlm_nvg', () => new THREE.BoxGeometry(0.038, 0.038, 0.02)), dark, 0, 0.06, 0.155);
            } else {
                addPart(group, geo('hlm_shield', () => new THREE.BoxGeometry(0.20, 0.15, 0.025)), dark, 0, 0, 0.155, 0.1, 0, 0);
                addPart(group, geo('hlm_slit', () => new THREE.BoxGeometry(0.12, 0.016, 0.03)), visorMat, 0, 0.02, 0.158, 0.1, 0, 0);
                addPart(group, geo('hlm_ear', () => new THREE.CylinderGeometry(0.035, 0.035, 0.025, 10)), dark, 0.16, 0.02, 0, 0, 0, Math.PI / 2);
                addPart(group, geo('hlm_ear', () => new THREE.CylinderGeometry(0.035, 0.035, 0.025, 10)), dark, -0.16, 0.02, 0, 0, 0, Math.PI / 2);
            }
            return group;
        }

        // 5. VESTS
        if (type === 'vest') {
            const lvl = def.level || 1;
            const vColor = lvl === 1 ? 0x166534 : (lvl === 2 ? 0x1d4ed8 : 0x581c87);
            const vestMat = makeStdMat(vColor, 0.55, 0.25, vColor, 0.15);
            const darkMat = makeStdMat(0x1f2937, 0.5, 0.4);
            addPart(group, geo('v_plate' + lvl, () => new THREE.BoxGeometry(0.30 + lvl * 0.02, 0.36 + lvl * 0.02, 0.11 + lvl * 0.015)), vestMat, 0, 0, 0);
            addPart(group, geo('v_strL', () => new THREE.BoxGeometry(0.06, 0.06, 0.13)), darkMat, -0.09, 0.16, 0);
            addPart(group, geo('v_strR', () => new THREE.BoxGeometry(0.06, 0.06, 0.13)), darkMat, 0.09, 0.16, 0);
            if (lvl === 1) {
                addPart(group, geo('v_badge', () => new THREE.BoxGeometry(0.07, 0.035, 0.008)), makeStdMat(0xe2e8f0, 0.2, 0.8), 0, 0.06, 0.06);
            } else if (lvl === 2) {
                addPart(group, geo('v_pch', () => new THREE.BoxGeometry(0.075, 0.11, 0.04)), darkMat, -0.05, -0.04, 0.08);
                addPart(group, geo('v_pch', () => new THREE.BoxGeometry(0.075, 0.11, 0.04)), darkMat, 0.05, -0.04, 0.08);
            } else {
                addPart(group, geo('v_collar', () => new THREE.BoxGeometry(0.20, 0.07, 0.13)), darkMat, 0, 0.19, 0);
                addPart(group, geo('v_groin', () => new THREE.BoxGeometry(0.16, 0.09, 0.025)), darkMat, 0, -0.22, 0.04);
                addPart(group, geo('v_pldL', () => new THREE.SphereGeometry(0.07, 8, 6)), darkMat, -0.19, 0.14, 0);
                addPart(group, geo('v_pldR', () => new THREE.SphereGeometry(0.07, 8, 6)), darkMat, 0.19, 0.14, 0);
            }
            return group;
        }

        // 6. BACKPACKS
        if (type === 'backpack') {
            const lvl = def.level || 1;
            const bColor = lvl === 1 ? 0x15803d : (lvl === 2 ? 0x2563eb : 0x6b21a8);
            const bagMat = makeStdMat(bColor, 0.6, 0.2, bColor, 0.15);
            const dark = makeStdMat(0x1e293b, 0.5, 0.4);
            addPart(group, geo('bp_body' + lvl, () => new THREE.BoxGeometry(0.26 + lvl * 0.03, 0.34 + lvl * 0.04, 0.16 + lvl * 0.03)), bagMat, 0, 0, 0);
            addPart(group, geo('bp_front' + lvl, () => new THREE.BoxGeometry(0.20 + lvl * 0.02, 0.18 + lvl * 0.02, 0.065)), dark, 0, -0.04, 0.10 + lvl * 0.015);
            if (lvl >= 2) {
                addPart(group, geo('bp_sideL', () => new THREE.BoxGeometry(0.065, 0.18, 0.10)), dark, -0.16, -0.02, 0);
                addPart(group, geo('bp_sideR', () => new THREE.BoxGeometry(0.065, 0.18, 0.10)), dark, 0.16, -0.02, 0);
            }
            if (lvl >= 3) {
                addPart(group, geo('bp_flap', () => new THREE.BoxGeometry(0.36, 0.08, 0.25)), dark, 0, 0.20, 0);
                addPart(group, geo('bp_roll', () => new THREE.CylinderGeometry(0.06, 0.06, 0.36, 12)), makeStdMat(0x475569, 0.7, 0.1), 0, -0.21, 0, 0, 0, Math.PI / 2);
            }
            return group;
        }

        // 7. AMMO
        if (type === 'ammo') {
            const aColor = def.color || 0x22c55e;
            const crateMat = makeStdMat(aColor, 0.45, 0.35, aColor, 0.18);
            const metalMat = makeStdMat(0x334155, 0.4, 0.7);
            const brassMat = makeStdMat(0xd97706, 0.2, 0.85);
            addPart(group, geo('am_box', () => new THREE.BoxGeometry(0.26, 0.14, 0.18)), crateMat, 0, 0, 0);
            addPart(group, geo('am_lid', () => new THREE.BoxGeometry(0.268, 0.025, 0.188)), metalMat, 0, 0.075, 0);
            addPart(group, geo('am_latch', () => new THREE.BoxGeometry(0.04, 0.035, 0.015)), metalMat, 0, 0.04, 0.095);
            for (let i = 0; i < 3; i++) {
                addPart(group, geo('am_bullet', () => new THREE.CylinderGeometry(0.011, 0.013, 0.045, 8)), brassMat, -0.05 + i * 0.05, 0.095, 0);
            }
            return group;
        }

        // 8. ATTACHMENTS
        if (type === 'attachment') {
            const part = def.attachPart;
            const akey = def.attachKey;
            const dark = makeStdMat(0x1e293b, 0.35, 0.75);
            if (part === 'scope') {
                if (window.scopeTemplates && window.scopeTemplates[akey]) {
                    const sc = window.scopeTemplates[akey].clone(true);
                    sc.scale.multiplyScalar(0.8);
                    group.add(sc);
                    return group;
                }
                const lens = makeStdMat(0x38bdf8, 0.1, 0.9, 0x0284c7, 0.4);
                addPart(group, geo('att_sc_body', () => new THREE.CylinderGeometry(0.032, 0.042, 0.22, 14)), dark, 0, 0, 0, 0, 0, Math.PI / 2);
                addPart(group, geo('att_sc_lens', () => new THREE.CircleGeometry(0.038, 12)), lens, 0.111, 0, 0, 0, Math.PI / 2, 0);
                addPart(group, geo('att_sc_base', () => new THREE.BoxGeometry(0.08, 0.02, 0.04)), dark, 0, -0.04, 0);
                return group;
            }
            if (part === 'handle') {
                if (window.gripTemplates && window.gripTemplates[akey]) {
                    const gr = window.gripTemplates[akey].clone(true);
                    gr.scale.multiplyScalar(0.7);
                    group.add(gr);
                    return group;
                }
                addPart(group, geo('att_grp', () => new THREE.BoxGeometry(0.036, 0.12, 0.046)), dark, 0, 0, 0);
                addPart(group, geo('att_grp_top', () => new THREE.BoxGeometry(0.05, 0.018, 0.055)), dark, 0, 0.065, 0);
                return group;
            }
            if (part === 'muzzle') {
                addPart(group, geo('att_muz', () => new THREE.CylinderGeometry(0.024, 0.024, 0.16, 12)), dark, 0, 0, 0, 0, 0, Math.PI / 2);
                return group;
            }
            if (part === 'mag') {
                const isDrum = (akey === 'drum');
                if (isDrum) {
                    addPart(group, geo('att_drum', () => new THREE.CylinderGeometry(0.09, 0.09, 0.06, 16)), dark, 0, 0, 0, Math.PI / 2, 0, 0);
                } else {
                    addPart(group, geo('att_extmag', () => new THREE.BoxGeometry(0.045, 0.18, 0.035)), dark, 0, 0, 0, 0, 0, -0.15);
                }
                return group;
            }
            addPart(group, geo('att_gen', () => new THREE.BoxGeometry(0.24, 0.06, 0.08)), dark, 0, 0, 0);
            return group;
        }

        // Default fallback
        addPart(group, geo('def_box', () => new THREE.BoxGeometry(0.25, 0.20, 0.20)), makeStdMat(rColor, 0.5, 0.3), 0, 0, 0);
        return group;
    }

    // Geometry + materials are shared per (type, rarity), so pickups look like authentic
    // 3D models while remaining ultra-lightweight.
    function makeItemMesh(def, pos) {
        const type = TYPE_SHAPE[def.type] ? def.type : 'medical';
        const rarity = rarityOf(def);
        const sy = TYPE_SHAPE[type].y;
        const group = buildItemModel3D(def);
        group.position.set(pos.x, pos.y + sy, pos.z);
        if (RARE_RING_RARITIES[rarity]) {
            const ring = new THREE.Mesh(ringGeometry(), ringMaterial(rarity));
            ring.rotation.x = -Math.PI / 2;
            ring.position.y = 0.02 - sy;         // world-space 2cm above the floor
            ring.matrixAutoUpdate = false;
            ring.updateMatrix();
            group.add(ring);
            S.draw.ringCount++;
        }
        group.matrixAutoUpdate = false;           // static until the player is near
        group.updateMatrix();
        return group;
    }

    /* ------------------------------------------------------------------ */
    /* Loot Vision: Glowing See-Thru-Walls (ESP / X-Ray)                  */
    /* ------------------------------------------------------------------ */
    function getGlowMaterial(colorHex, wireframe, opacity) {
        const key = String(colorHex) + (wireframe ? '_wire' : '_solid') + '_' + (opacity || 0.95);
        if (!S.glowMatCache[key]) {
            S.glowMatCache[key] = new THREE.MeshBasicMaterial({
                color: colorHex,
                wireframe: !!wireframe,
                transparent: true,
                opacity: opacity || 0.95,
                depthTest: false,
                depthWrite: false,
                side: THREE.DoubleSide
            });
        }
        return S.glowMatCache[key];
    }

    function getXRayMeshMat(colorHex) {
        const key = 'xray_std_' + String(colorHex);
        if (!S.glowMatCache[key]) {
            S.glowMatCache[key] = new THREE.MeshStandardMaterial({
                color: colorHex,
                emissive: colorHex,
                emissiveIntensity: 0.78,
                roughness: 0.28,
                metalness: 0.25,
                transparent: true,
                opacity: 0.92,
                depthTest: false,
                depthWrite: false,
                side: THREE.DoubleSide
            });
        }
        return S.glowMatCache[key];
    }

    function applyMeshXRayGroup(rootGroup, colorHex, active) {
        if (!rootGroup) return;
        const xrayMat = active ? getXRayMeshMat(colorHex) : null;
        const ringMat = active ? getGlowMaterial(colorHex, false, 0.85) : null;
        rootGroup.renderOrder = active ? 9996 : 0;
        rootGroup.traverse(child => {
            if (!child.isMesh) return;
            if (active) {
                if (!child.userData._origMat) child.userData._origMat = child.material;
                if (child.userData._origRenderOrder === undefined) child.userData._origRenderOrder = child.renderOrder || 0;
                const isRing = (child.geometry && child.geometry.type === 'RingGeometry');
                child.material = isRing ? ringMat : xrayMat;
                child.renderOrder = isRing ? 9995 : 9996;
            } else {
                if (child.userData._origMat) {
                    child.material = child.userData._origMat;
                }
                child.renderOrder = child.userData._origRenderOrder || 0;
            }
        });
    }

    function applyItemXRay(it, active) {
        if (!it || !it.mesh) return;
        const want = !!active;
        if (it._xrayApplied === want && !it.mesh.userData.needsXRaySync) return;
        const rarity = rarityOf(it.def);
        const rColor = RC[rarity] || 0x38bdf8;
        applyMeshXRayGroup(it.mesh, rColor, want);
        delete it.mesh.userData.needsXRaySync;
        it._xrayApplied = want;
    }

    function applyCrateXRay(c, active) {
        if (!c || !c.mesh) return;
        const want = !!active;
        if (c._xrayApplied === want) return;
        const colorHex = c.isAirdrop ? 0xef4444 : 0xf59e0b;
        applyMeshXRayGroup(c.mesh, colorHex, want);
        c._xrayApplied = want;
    }

    function buildLootVisionGlow(it) {
        if (it._glowObj) return it._glowObj;
        const group = new THREE.Group();
        const rarity = rarityOf(it.def);
        const rColor = RC[rarity] || 0x38bdf8;

        if (!S.glowGeoDiamond) {
            S.glowGeoDiamond = new THREE.OctahedronGeometry(0.22, 0);
            S.glowGeoWire = new THREE.OctahedronGeometry(0.25, 0);
            S.glowGeoBeam = new THREE.CylinderGeometry(0.03, 0.08, 1.15, 6, 1, true);
        }

        // 1. Glowing floating diamond (rarity color) - visible through walls
        const diamond = new THREE.Mesh(S.glowGeoDiamond, getGlowMaterial(rColor, false, 0.92));
        diamond.position.y = 0.52;
        diamond.renderOrder = 9999;
        group.add(diamond);
        it._glowDiamond = diamond;

        // 2. Outer glowing wireframe
        const wire = new THREE.Mesh(S.glowGeoWire, getGlowMaterial(0xffffff, true, 0.85));
        wire.position.y = 0.52;
        wire.renderOrder = 10000;
        group.add(wire);
        it._glowWire = wire;

        // 3. Vertical luminous beam rising through walls
        const beam = new THREE.Mesh(S.glowGeoBeam, getGlowMaterial(rColor, false, 0.50));
        beam.position.y = 0.62;
        beam.renderOrder = 9998;
        group.add(beam);

        group.position.set(it.pos.x, it.pos.y, it.pos.z);
        group.renderOrder = 9999;
        group.visible = !!S.lootVision;
        group.matrixAutoUpdate = false;
        group.updateMatrix();
        group.updateMatrixWorld(true);
        const scene = getScene();
        if (scene) scene.add(group);
        it._glowObj = group;
        return group;
    }

    function buildCrateVisionGlow(c) {
        if (c._glowObj) return c._glowObj;
        const group = new THREE.Group();
        const colorHex = c.isAirdrop ? 0xef4444 : 0xf59e0b;
        if (!S.glowGeoBox) {
            S.glowGeoBox = new THREE.BoxGeometry(1.15, 1.15, 1.15);
        }

        const boxSolid = new THREE.Mesh(S.glowGeoBox, getGlowMaterial(colorHex, false, 0.42));
        boxSolid.position.y = 0.58;
        boxSolid.renderOrder = 9998;

        const boxWire = new THREE.Mesh(S.glowGeoBox, getGlowMaterial(0xffffff, true, 0.95));
        boxWire.position.y = 0.58;
        boxWire.renderOrder = 10000;

        group.add(boxSolid, boxWire);
        group.position.set(c.pos.x, c.pos.y, c.pos.z);
        group.renderOrder = 9999;
        group.visible = !!S.lootVision;
        group.matrixAutoUpdate = false;
        group.updateMatrix();
        group.updateMatrixWorld(true);
        const scene = getScene();
        if (scene) scene.add(group);
        c._glowObj = group;
        return group;
    }

    function updateLootVisionBadge(active) {
        if (typeof document === 'undefined') return;
        let el = document.getElementById('br-loot-vision-badge');
        if (!el && active) {
            el = document.createElement('div');
            el.id = 'br-loot-vision-badge';
            el.style.cssText = 'position:fixed;top:14px;right:18px;z-index:9999;padding:6px 14px;border-radius:6px;background:rgba(14,165,233,0.22);border:1.5px solid #38bdf8;color:#e0f2fe;font-family:monospace;font-size:12px;font-weight:700;letter-spacing:1.2px;box-shadow:0 0 14px rgba(56,189,248,0.45);pointer-events:none;text-transform:uppercase;';
            document.body.appendChild(el);
        }
        if (el) {
            el.textContent = 'LOOT VISION: ON [ALT+L]';
            el.style.display = active ? 'block' : 'none';
        }
    }

    function setLootVision(active) {
        S.lootVision = !!active;
        S.visTimer = VIS_REFRESH;
        const b = S.br || window.BR;
        const loot = b && b.loot;
        const pp = b ? getPlayerPos(b) : null;
        const MESH_VISION_SQ = 160 * 160;
        const GLOW_VISION_SQ = 420 * 420;
        if (loot && Array.isArray(loot.items)) {
            for (let i = 0; i < loot.items.length; i++) {
                const it = loot.items[i];
                if (S.lootVision) {
                    applyItemXRay(it, true);
                    if (!it._glowObj) buildLootVisionGlow(it);
                    let d2 = 0;
                    if (pp && it.pos) {
                        const dx = it.pos.x - pp.x, dy = it.pos.y - pp.y, dz = it.pos.z - pp.z;
                        d2 = dx * dx + dy * dy + dz * dz;
                    }
                    if (it._glowObj) it._glowObj.visible = (d2 < GLOW_VISION_SQ);
                    if (it.mesh) {
                        it.mesh.visible = (d2 < MESH_VISION_SQ);
                        if (it.mesh.visible) {
                            it.mesh.updateMatrix();
                            it.mesh.updateMatrixWorld(true);
                        }
                    }
                } else {
                    applyItemXRay(it, false);
                    if (it._glowObj) it._glowObj.visible = false;
                    if (it.mesh && pp && it.pos) {
                        const dx = it.pos.x - pp.x, dy = it.pos.y - pp.y, dz = it.pos.z - pp.z;
                        it.mesh.visible = (dx * dx + dy * dy + dz * dz) < LOD_SQ;
                    }
                }
            }
        }
        if (loot && Array.isArray(loot.crates)) {
            for (let i = 0; i < loot.crates.length; i++) {
                const c = loot.crates[i];
                if (S.lootVision) {
                    applyCrateXRay(c, true);
                    if (!c._glowObj) buildCrateVisionGlow(c);
                    if (c._glowObj) c._glowObj.visible = true;
                    if (c.mesh) c.mesh.visible = true;
                } else {
                    applyCrateXRay(c, false);
                    if (c._glowObj) c._glowObj.visible = false;
                }
            }
        }

        updateLootVisionBadge(S.lootVision);

        const msg = S.lootVision ? 'LOOT VISION: ON (SEE-THRU WALLS) · [ALT+L]' : 'LOOT VISION: OFF';
        if (b && typeof b.toast === 'function') b.toast(msg, S.lootVision ? 2600 : 1600);
        else toast(b, msg, S.lootVision ? 2600 : 1600);

        try {
            if (window.BRAudio && typeof window.BRAudio.play === 'function') window.BRAudio.play('ui_click');
        } catch (e) {}

        return S.lootVision;
    }

    function toggleLootVision() {
        return setLootVision(!S.lootVision);
    }

    /* ------------------------------------------------------------------ */
    /* Weapon metadata / synthetic catalog defs                            */
    /* ------------------------------------------------------------------ */
    function weaponDef(key) {
        let def = S.weaponDefs[key];
        if (!def) {
            const w = (window.WEAPONS && window.WEAPONS[key]) || {};
            def = {
                id: key,
                name: w.name || String(key).toUpperCase(),
                type: 'weapon',
                weight: 6.0,
                rarity: (D.WEAPON_TIER && D.WEAPON_TIER[key]) || 'COMMON',
                caliber: (D.WEAPON_CALIBER && D.WEAPON_CALIBER[key]) || null,
                icon: 'GUN',
                color: RC[(D.WEAPON_TIER && D.WEAPON_TIER[key]) || 'COMMON'] || 0x9ca3af
            };
            S.weaponDefs[key] = def;
        }
        return def;
    }

    function resolveDef(itemId) {
        if (!itemId) return null;
        if (CAT[itemId]) return CAT[itemId];
        if (typeof itemId === 'string' && itemId.startsWith('backpack_lv')) {
            const alias = 'bp_lv' + itemId.slice(11);
            if (CAT[alias]) return CAT[alias];
        }
        if (window.WEAPONS && window.WEAPONS[itemId]) return weaponDef(itemId);
        return null;
    }

    function captureWeaponDefaults() {
        const loadouts = getLoadouts();
        const keys = (window.WEAPONS && Object.keys(window.WEAPONS)) || [];
        S.savedStandardScopes = S.savedStandardScopes || {};
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            const l = loadouts && loadouts[key];
            if (l && l.scope) S.savedStandardScopes[key] = l.scope;
            S.weaponDefaults[key] = {
                scope: 'iron', // All guns when picked up in Battle Royale are equipped with iron sights by default
                muzzle: (l && l.muzzle) || DEFAULT_ATTACH.muzzle,
                stock: (l && l.stock) || DEFAULT_ATTACH.stock,
                mag: (l && l.mag) || DEFAULT_ATTACH.mag,
                handle: (l && l.handle) || DEFAULT_ATTACH.handle
            };
        }
        // Attachment item lookup: part|key -> item id.
        for (const id in CAT) {
            const def = CAT[id];
            if (def && def.type === 'attachment' && def.attachPart && def.attachKey) {
                S.attByPartKey[def.attachPart + '|' + def.attachKey] = id;
            }
        }
    }

    function defaultsFor(weaponKey) {
        const d = S.weaponDefaults[weaponKey] || DEFAULT_ATTACH;
        return { scope: 'iron', muzzle: d.muzzle, stock: d.stock, mag: d.mag, handle: d.handle };
    }

    function restoreLoadoutDefaults(weaponKey) {
        const loadouts = getLoadouts();
        if (!loadouts || !loadouts[weaponKey]) return;
        Object.assign(loadouts[weaponKey], defaultsFor(weaponKey));
    }

    function attachmentLabel(part, key) {
        const table = getAttachmentsTable();
        if (table && table[part] && table[part][key]) return table[part][key].name;
        return String(key || '').toUpperCase();
    }

    function getAttachmentsFor(br, weaponKey) {
        const p = ensurePlayer(br);
        if (!p || !weaponKey) return { scope: 'iron', muzzle: 'none', stock: 'standard', mag: 'standard', handle: 'none' };
        if (!p.attachments[weaponKey]) {
            p.attachments[weaponKey] = defaultsFor(weaponKey);
            p.attachments[weaponKey].scope = 'iron';
        }
        return p.attachments[weaponKey];
    }

    function applyAttachmentsToGame(br, weaponKey) {
        const loadouts = getLoadouts();
        if (!loadouts || !loadouts[weaponKey]) return;
        const atts = getAttachmentsFor(br, weaponKey);
        Object.assign(loadouts[weaponKey], {
            scope: atts.scope, muzzle: atts.muzzle, stock: atts.stock, mag: atts.mag, handle: atts.handle
        });
    }

    // Persist the live clip/reserve of the currently equipped slot so a forced
    // equipSlot() call does not restore stale values.
    function resyncActiveSlot() {
        try {
            const slots = window.spawnedSlots;
            const a = window.activeSlot;
            if (!slots || !a || !slots[a]) return;
            if (slots[a].key !== window.currentWeaponKey) return;
            if (typeof window.ammoClip === 'number') slots[a].clip = window.ammoClip;
            if (typeof window.ammoReserve === 'number') slots[a].reserve = window.ammoReserve;
        } catch (e) { /* ignore */ }
    }

    /* ------------------------------------------------------------------ */
    /* Floor resolution                                                    */
    /* ------------------------------------------------------------------ */
    function floorAt(x, z, fallbackY) {
        const objs = window.collidableObjects || (window.BRBridge && window.BRBridge.collidableObjects);
        if (!objs || !objs.length) return fallbackY;
        const isCity = (window.currentMapKey === 'citymap') || (window.BR && window.BR.map && window.BR.map.id === 'citymap');
        const refY = isFinite(fallbackY) ? fallbackY : (isCity ? 8.0 : 0);
        try {
            if (!S.ray) { S.ray = new THREE.Raycaster(); }
            S.ray.firstHitOnly = false;
            S.ray.near = 0;
            // Start 1.85m above refY (below ceilings, awnings, overhangs, and roofs)
            S.ray.far = 5.5;
            S.tmp.set(x, refY + 1.85, z);
            S.ray.set(S.tmp, S.down);
            const hits = S.ray.intersectObjects(objs, false);
            S.ray.firstHitOnly = true;
            if (hits && hits.length) {
                for (let i = 0; i < hits.length; i++) {
                    const h = hits[i];
                    if (!h || !h.point) continue;
                    if (isCity && h.object && h.object.userData && h.object.userData.isGroundPart) continue;
                    if (h.face && Math.abs(h.face.normal.y) < 0.45) continue;
                    if (isCity && h.point.y < 5.5) continue;
                    return h.point.y;
                }
            }
        } catch (e) { /* fall through */ }
        return NaN;
    }

    // Long downwards probe for crates (victims can die at parachute altitude).
    // Returns the hit Y, or null when nothing solid is below.
    function groundBelow(x, z, fromY) {
        const objs = window.collidableObjects || (window.BRBridge && window.BRBridge.collidableObjects);
        if (!objs || !objs.length) return null;
        const isCity = (window.currentMapKey === 'citymap') || (window.BR && window.BR.map && window.BR.map.id === 'citymap');
        try {
            if (!S.ray) { S.ray = new THREE.Raycaster(); }
            S.ray.firstHitOnly = false;
            S.ray.near = 0;
            S.ray.far = Math.max(120, (isFinite(fromY) ? fromY : 0) + 40);
            S.tmp.set(x, Math.max(fromY || 0, 0) + 2, z);
            S.ray.set(S.tmp, S.down);
            const hits = S.ray.intersectObjects(objs, false);
            S.ray.firstHitOnly = true;
            if (hits && hits.length) {
                for (let i = 0; i < hits.length; i++) {
                    const h = hits[i];
                    if (!h || !h.point) continue;
                    if (isCity && h.object && h.object.userData && h.object.userData.isGroundPart) continue;
                    if (h.face && Math.abs(h.face.normal.y) < 0.45) continue;
                    if (isCity && h.point.y < 5.5) continue;
                    return h.point.y;
                }
            }
        } catch (e) { /* ignore */ }
        return isCity ? 8.0 : null;
    }

    /* ------------------------------------------------------------------ */
    /* Interior (building) spawn points                                    */
    /* ------------------------------------------------------------------ */
    const UP = new THREE.Vector3(0, 1, 0);

    function getDoors() {
        const b = window.BRBridge;
        let list = null;
        if (b) {
            try { list = b.doors; } catch (e) { list = null; }
            if (!list) { try { list = b.activeDoors; } catch (e) { list = null; } }
        }
        if (!list) list = window.activeDoors;
        return (list && list.length) ? list : null;
    }

    function rayHitY(x, y, z, dir, far) {
        const objs = window.collidableObjects || (window.BRBridge && window.BRBridge.collidableObjects);
        if (!objs || !objs.length) return null;
        try {
            if (!S.ray) { S.ray = new THREE.Raycaster(); }
            S.ray.firstHitOnly = true;
            S.ray.near = 0;
            S.ray.far = far;
            S.tmp.set(x, y, z);
            S.ray.set(S.tmp, dir);
            const hits = S.ray.intersectObjects(objs, false);
            if (hits && hits.length) return hits[0].point.y;
        } catch (e) { /* ignore */ }
        return null;
    }

    // Downward probe from an arbitrary height; returns Y of a horizontal floor or null.
    function probeFloor(x, z, fromY, far) {
        const objs = window.collidableObjects || (window.BRBridge && window.BRBridge.collidableObjects);
        if (!objs || !objs.length) return null;
        const isCity = (window.currentMapKey === 'citymap') || (window.BR && window.BR.map && window.BR.map.id === 'citymap');
        try {
            if (!S.ray) { S.ray = new THREE.Raycaster(); }
            S.ray.firstHitOnly = false;
            S.ray.near = 0;
            S.ray.far = far || 12;
            S.tmp.set(x, fromY, z);
            S.ray.set(S.tmp, S.down);
            const hits = S.ray.intersectObjects(objs, false);
            S.ray.firstHitOnly = true;
            if (hits && hits.length) {
                for (let i = 0; i < hits.length; i++) {
                    const h = hits[i];
                    if (!h || !h.point) continue;
                    if (isCity && h.object && h.object.userData && h.object.userData.isGroundPart) continue;
                    if (h.face && Math.abs(h.face.normal.y) < 0.45) continue;
                    if (isCity && h.point.y < 5.5) continue;
                    return h.point.y;
                }
            }
        } catch (e) { /* ignore */ }
        return null;
    }

    // "Indoors" test: from floor+1.2 a ceiling/upper floor must be hit within 5m
    // at a distance greater than 1.2m (rejects open street + inside-wall points).
    function isIndoors(x, z, floorY) {
        if (!isFinite(floorY) || floorY < 5.5) return false;
        const startY = floorY + 1.2;
        const ceilY = rayHitY(x, startY, z, UP, 5);
        return ceilY !== null && (ceilY - startY) > 1.2;
    }

    function shuffleInPlace(arr) {
        for (let i = arr.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1));
            const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
        }
        return arr;
    }

    function interiorCacheKey() {
        const mapKey = window.currentMapKey || (window.BR && window.BR.map && window.BR.map.id) || 'unknown';
        let b = window.MAP_BOUNDS || (window.BRBridge && window.BRBridge.MAP_BOUNDS) || null;
        if (!b) {
            try { b = (window.BR && typeof window.BR.getMapBounds === 'function') ? window.BR.getMapBounds() : null; } catch (e) { b = null; }
        }
        const bounds = b ? [Math.round(b.minX), Math.round(b.maxX), Math.round(b.minZ), Math.round(b.maxZ)].join(':') : 'nobounds';
        const cols = (window.collidableObjects || (window.BRBridge && window.BRBridge.collidableObjects) || []).length;
        const doors = getDoors();
        return mapKey + '|' + bounds + '|c' + cols + '|d' + (doors ? doors.length : -1);
    }

    function collectDoorInteriorPoints(points, want, cfg) {
        const doors = getDoors();
        if (!doors || !doors.length) return 0;
        const radius = Math.max(2.4, (cfg.interiorRadius || 2.4)) + 2;   // entrance -> room depth
        const perDoor = clamp(cfg.interiorPerBuilding || 3, 1, 4);
        const order = shuffleInPlace(doors.map(function (d, i) { return i; }));
        const nDoors = Math.min(INTERIOR_DOOR_LIMIT, order.length);
        const before = points.length;
        for (let d = 0; d < nDoors && points.length < want; d++) {
            const door = doors[order[d]];
            if (!door || !isFinite(door.centerX) || !isFinite(door.centerZ)) continue;
            const spanX = Math.abs((door.maxX || 0) - (door.minX || 0));
            const spanZ = Math.abs((door.maxZ || 0) - (door.minZ || 0));
            const thinX = spanX <= spanZ;         // door plane normal on X when thin in X
            const baseY = isFinite(door.centerY) ? door.centerY : 1.5;
            let placed = 0;
            for (let a = 0; a < perDoor * 4 && placed < perDoor && points.length < want; a++) {
                const depth = randRange(1.0, radius);
                const side = Math.random() < 0.5 ? -1 : 1;
                const lateral = randRange(-1.1, 1.1);
                const px = thinX ? door.centerX + side * depth : door.centerX + lateral;
                const pz = thinX ? door.centerZ + lateral : door.centerZ + side * depth;
                const fy = probeFloor(px, pz, baseY + 1.8, 4.5);
                if (fy === null || fy < 5.5 || Math.abs(fy - baseY) > 2.2) continue;
                if (!isIndoors(px, pz, fy)) continue;
                points.push({ x: px, z: pz, y: fy, src: 'door' });
                placed++;
            }
        }
        return points.length - before;
    }

    function buildingBoxes() {
        const objs = (window.mapVisualMeshes && window.mapVisualMeshes.length)
            ? window.mapVisualMeshes
            : (window.collidableObjects || (window.BRBridge && window.BRBridge.collidableObjects) || []);
        if (S.bldBoxes && S.bldBoxes.n === objs.length) return S.bldBoxes.list;
        const list = [];
        const fallbackBox = new THREE.Box3();
        for (let i = 0; i < objs.length; i++) {
            const o = objs[i];
            if (!o) continue;
            let box = (o.userData && o.userData.worldBox) ? o.userData.worldBox : null;
            if (!box) {
                try { fallbackBox.setFromObject(o); box = fallbackBox; } catch (e) { continue; }
            }
            if (box.isEmpty()) continue;
            const w = box.max.x - box.min.x, h = box.max.y - box.min.y, d = box.max.z - box.min.z;
            const area = w * d;
            if (h < 3.0 || h > 40 || area < 24 || area > 2600) continue;
            if (w < 2.5 || d < 2.5) continue;
            list.push({ minX: box.min.x, maxX: box.max.x, minZ: box.min.z, maxZ: box.max.z, maxY: box.max.y, minY: box.min.y });
        }
        S.bldBoxes = { n: objs.length, list: list };
        return list;
    }

    // Side-clearance test used by the bbox fallback (rejects points inside walls):
    // at least 2 of 4 horizontal rays hit something within 2.4m at chest height.
    function hasWallsAround(x, z, floorY) {
        const dirs = [
            new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0),
            new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)
        ];
        let hits = 0;
        for (let i = 0; i < dirs.length; i++) {
            if (rayHitY(x, floorY + 0.9, z, dirs[i], 2.4) !== null) hits++;
        }
        return hits >= 2;
    }

    function collectBuildingInteriorPoints(points, want, cfg) {
        const boxes = buildingBoxes();
        if (!boxes.length) return 0;
        const before = points.length;
        const order = shuffleInPlace(boxes.map(function (b, i) { return i; }));
        const n = Math.min(90, order.length);
        for (let i = 0; i < n && points.length < want; i++) {
            const b = boxes[order[i]];
            const attempts = 3;
            for (let a = 0; a < attempts && points.length < want; a++) {
                const px = randRange(b.minX + 0.8, b.maxX - 0.8);
                const pz = randRange(b.minZ + 0.8, b.maxZ - 0.8);
                if (!isFinite(px) || !isFinite(pz)) continue;
                const fy = probeFloor(px, pz, 9.8, 4.5);
                if (fy === null || fy < 5.5 || fy > 16) continue;
                if (!isIndoors(px, pz, fy)) continue;
                if (!hasWallsAround(px, pz, fy)) continue;
                points.push({ x: px, z: pz, y: fy, src: 'building' });
                break;
            }
        }
        return points.length - before;
    }

    // Corridor & street house scanner: probes rooms in houses lining both sides of streets/waypoints.
    function collectCorridorInteriorPoints(points, want, cfg) {
        let wps = window.DEFAULT_WAYPOINTS;
        if (!wps || wps.length < 5) wps = fallbackWaypoints();
        if (!wps || !wps.length) return 0;
        const before = points.length;
        const offsets = [
            { dx: 5.5, dz: 0 }, { dx: -5.5, dz: 0 }, { dx: 0, dz: 5.5 }, { dx: 0, dz: -5.5 },
            { dx: 9.5, dz: 0 }, { dx: -9.5, dz: 0 }, { dx: 0, dz: 9.5 }, { dx: 0, dz: -9.5 },
            { dx: 13.5, dz: 0 }, { dx: -13.5, dz: 0 }, { dx: 0, dz: 13.5 }, { dx: 0, dz: -13.5 },
            { dx: 7.5, dz: 7.5 }, { dx: -7.5, dz: -7.5 }, { dx: 7.5, dz: -7.5 }, { dx: -7.5, dz: 7.5 }
        ];
        const cardinal = [
            new THREE.Vector3(1, 0, 0), new THREE.Vector3(-1, 0, 0),
            new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 0, -1)
        ];
        const yLayers = [0, 6, 12];
        const stride = wps.length > 350 ? 2 : 1;
        for (let i = 0; i < wps.length && points.length < want; i += stride) {
            const wp = wps[i];
            if (!wp) continue;
            for (let o = 0; o < offsets.length && points.length < want; o++) {
                const off = offsets[o];
                const px = wp.x + off.dx;
                const pz = wp.z + off.dz;
                for (let yl = 0; yl < yLayers.length; yl++) {
                    const baseY = (typeof wp.y === 'number' ? wp.y : 8) + yLayers[yl];
                    const fy = probeFloor(px, pz, baseY + 1.85, 3.8);
                    if (fy === null || fy < 5.5 || Math.abs(fy - baseY) > 1.8) continue;
                    if (!isIndoors(px, pz, fy)) continue;
                    let wallHit = false;
                    for (let c = 0; c < cardinal.length; c++) {
                        if (rayHitY(px, fy + 0.8, pz, cardinal[c], 0.42) !== null) { wallHit = true; break; }
                    }
                    if (wallHit) continue;
                    points.push({ x: px, z: pz, y: fy, src: 'house' });
                    break;
                }
            }
        }
        return points.length - before;
    }

    // Cached indoor spawn points per map (built once, reused across matches).
    function getInteriorPoints() {
        const cfg = D.CLUSTER_CONFIG || {};
        const want = INTERIOR_POINTS_CAP;
        const key = interiorCacheKey();
        if (S.interior.key === key) return S.interior.points;
        const t0 = performance.now();
        const points = [];
        const doors = getDoors();
        const fromDoors = collectDoorInteriorPoints(points, want, cfg);
        let fromBuildings = 0;
        if (points.length < INTERIOR_MIN_POINTS) {
            fromBuildings = collectBuildingInteriorPoints(points, want - points.length, cfg);
        }
        let fromCorridors = 0;
        if (points.length < Math.max(INTERIOR_MIN_POINTS, 180)) {
            fromCorridors = collectCorridorInteriorPoints(points, want - points.length, cfg);
        }
        // De-duplicate on a 1.6m grid and cap.
        const seen = Object.create(null);
        const unique = [];
        for (let i = 0; i < points.length && unique.length < want; i++) {
            const p = points[i];
            const cell = Math.floor(p.x / 1.6) + ',' + Math.floor(p.z / 1.6) + ',' + Math.floor(p.y / 1.5);
            if (seen[cell]) continue;
            seen[cell] = 1;
            unique.push(p);
        }
        S.interior = {
            key: key,
            points: unique,
            stats: {
                doors: doors ? doors.length : 0,
                fromDoors: fromDoors,
                fromBuildings: fromBuildings,
                fromCorridors: fromCorridors,
                points: unique.length,
                ms: Math.round(performance.now() - t0)
            }
        };
        console.log('[BRLoot] interior spawn points: ' + unique.length +
            ' (doors ' + (doors ? doors.length : 0) + ', doorPts ' + fromDoors +
            ', bldPts ' + fromBuildings + ', housePts ' + fromCorridors + ') in ' + S.interior.stats.ms + 'ms');
        return unique;
    }


    function dropPosition(br) {
        const pp = getPlayerPos(br) || new THREE.Vector3(0, 2, 0);
        let dx = 0, dz = -1;
        try {
            if (window.controls && window.controls.yawObject) {
                const yaw = window.controls.yawObject.rotation.y;
                dx = -Math.sin(yaw); dz = -Math.cos(yaw);
            }
        } catch (e) { /* ignore */ }
        const x = pp.x + dx * 1.25;
        const z = pp.z + dz * 1.25;
        const fallbackY = (typeof pp.y === 'number' ? pp.y - 1.55 : 0);
        const fy = floorAt(x, z, fallbackY);
        return new THREE.Vector3(x, fy + 0.01, z);
    }

    /* ------------------------------------------------------------------ */
    /* World item spawn / remove                                           */
    /* ------------------------------------------------------------------ */
    const MESH_FREE_SQ = (LOD_DIST * 1.5) * (LOD_DIST * 1.5);
    function ensureItemMesh(it) {
        if (it.mesh) return it.mesh;
        const scene = getScene();
        if (!scene || !it.def || !it.pos) return null;
        const mesh = makeItemMesh(it.def, it.pos);
        scene.add(mesh);
        it.mesh = mesh;
        it.group = mesh;
        it.dynamic = false;
        it._xrayApplied = false;
        mesh.visible = true;
        mesh.updateMatrix();
        mesh.updateMatrixWorld(true);
        return mesh;
    }
    function releaseItemMesh(it) {
        const mesh = it.mesh;
        if (!mesh) return;
        const scene = getScene();
        try { if (scene) scene.remove(mesh); } catch (e) { /* ignore */ }
        it.mesh = null;
        it.group = null;
        it.dynamic = false;
        it._xrayApplied = false;
    }

    function spawnWorldItem(br, spec) {
        if (!br) return null;
        const loot = ensureLoot(br);
        if (!loot) return null;
        const itemId = spec.id || spec.itemId;
        const def = resolveDef(itemId);
        if (!def) return null;
        if (loot.items.length >= MAX_WORLD_ITEMS) return null;
        const scene = getScene();
        if (!scene) return null;

        let pos;
        if (spec.pos && spec.pos.isVector3) pos = spec.pos.clone();
        else if (spec.pos) pos = new THREE.Vector3(spec.pos.x || 0, spec.pos.y || 0, spec.pos.z || 0);
        else pos = dropPosition(br);

        const count = Math.max(1, Math.floor(spec.count || 1));
        // Perf: meshes are built lazily (see ensureItemMesh) only when the player gets near; building
        // ~2800 models (incl. cloned weapon GLBs) up front is a large memory / scene-graph cost.
        const mesh = null;
        const shape = TYPE_SHAPE[def.type] || TYPE_SHAPE.medical;
        const spin = shape.rot !== false;

        const ref = {
            id: 'loot_' + (++S.uid),
            itemId: itemId,
            name: spec.name || def.name || itemId,
            type: def.type,
            count: count,
            rarity: rarityOf(def),
            pos: pos,
            baseY: pos.y,
            bodyY: shape.y,
            def: def,
            mesh: mesh,
            group: mesh,
            dynamic: false,
            rotSpeed: spin ? (0.45 + Math.random() * 0.5) : 0,
            bobPhase: Math.random() * Math.PI * 2,
            createdAt: performance.now()
        };
        if (S.lootVision) {
            buildLootVisionGlow(ref);
        }
        loot.items.push(ref);
        // Items dropped right next to the player appear immediately instead of waiting for the next LOD pass.
        try {
            const ppNow = getPlayerPos(br);
            if (ppNow) {
                const ex = pos.x - ppNow.x, ey = pos.y - ppNow.y, ez = pos.z - ppNow.z;
                if (ex * ex + ey * ey + ez * ez < 15 * 15) ensureItemMesh(ref);
            }
        } catch (e) { /* ignore */ }
        return ref;
    }

    function removeWorldRef(br, ref) {
        if (!br || !ref) return false;
        const loot = ensureLoot(br);
        const idx = loot.items.indexOf(ref);
        if (idx !== -1) loot.items.splice(idx, 1);
        try {
            const scene = getScene();
            if (ref.mesh && scene) scene.remove(ref.mesh);
            if (ref._glowObj && scene) scene.remove(ref._glowObj);
        } catch (e) { /* ignore */ }
        ref.removed = true;
        return idx !== -1;
    }

    /* ------------------------------------------------------------------ */
    /* Cluster planning + world generation                                 */
    /* ------------------------------------------------------------------ */
    function ammoCountFor(itemId) {
        const def = CAT[itemId];
        if (!def || def.type !== 'ammo') return 1;
        try { return Math.max(1, D.ammoPackSize(itemId)); } catch (e) { return 30; }
    }

    function rollWeaponSpec() {
        const row = D.weightedPick(D.LOOT_TABLES.weapons);
        if (!row || !row.key) return null;
        return { itemId: row.key, count: 1 };
    }

    function rollAmmoForWeapon(weaponKey) {
        const cal = D.WEAPON_CALIBER[weaponKey];
        const ammoId = cal ? D.itemForCaliber(cal) : null;
        if (!ammoId) return null;
        return { itemId: ammoId, count: ammoCountFor(ammoId) };
    }

    function rollLooseAmmo() {
        const row = D.weightedPick(D.LOOT_TABLES.ammoByCaliber);
        if (!row || !row.item) return null;
        return { itemId: row.item, count: ammoCountFor(row.item) };
    }

    function rollArmor() {
        const row = D.weightedPick(D.LOOT_TABLES.armor);
        return row && row.item ? { itemId: row.item, count: 1 } : null;
    }

    function rollBackpack() {
        const row = D.weightedPick(D.LOOT_TABLES.backpacks);
        return row && row.item ? { itemId: row.item, count: 1 } : null;
    }

    function rollMedical() {
        const row = D.weightedPick(D.LOOT_TABLES.medical);
        if (!row || !row.item) return null;
        const def = CAT[row.item] || {};
        let count = 1;
        if (row.item === 'bandage') count = randInt(2, 5);
        else if (row.item === 'energydrink') count = randInt(1, 2);
        return { itemId: row.item, count: count, def: def };
    }

    function rollAttachment() {
        const row = D.weightedPick(D.LOOT_TABLES.attachments);
        return row && row.item ? { itemId: row.item, count: 1 } : null;
    }

    function rollThrowable() {
        const row = D.weightedPick(D.LOOT_TABLES.throwables);
        return row && row.item ? { itemId: row.item, count: 1 } : null;
    }

    function fallbackItemSpec() {
        const a = Math.random() < 0.55 ? rollLooseAmmo() : null;
        if (a) return a;
        const m = rollMedical();
        if (m) return m;
        return { itemId: 'ammo_9mm', count: 20 };
    }

    function ensureItemCount(items, minItems, maxItems) {
        while (items.length < minItems) items.push(fallbackItemSpec());
        if (items.length > maxItems) items.length = maxItems;
        return items;
    }

    // One cluster: a gun (+ paired ammo) then optional loose rolls.
    function rollClusterItems(isInterior) {
        const cfg = D.CLUSTER_CONFIG || {};
        const items = [];
        const wpnChance = isInterior ? (cfg.interiorWeaponChance || 0.75) : (cfg.weaponChance !== undefined ? cfg.weaponChance : 0.45);
        const ammoChance = isInterior ? 0.75 : (cfg.ammoChance !== undefined ? cfg.ammoChance : 0.55);
        const armorChance = isInterior ? (cfg.interiorArmorChance || 0.50) : (cfg.armorChance !== undefined ? cfg.armorChance : 0.30);
        const backpackChance = isInterior ? 0.30 : (cfg.backpackChance !== undefined ? cfg.backpackChance : 0.16);
        const medChance = isInterior ? (cfg.interiorMedicalChance || 0.65) : (cfg.medicalChance !== undefined ? cfg.medicalChance : 0.42);
        const attChance = isInterior ? 0.40 : (cfg.attachmentChance !== undefined ? cfg.attachmentChance : 0.24);
        const throwChance = isInterior ? 0.35 : (cfg.throwableChance !== undefined ? cfg.throwableChance : 0.22);

        if (Math.random() < wpnChance) {
            const wpn = rollWeaponSpec();
            if (wpn) {
                items.push(wpn);
                const ammo = rollAmmoForWeapon(wpn.itemId);
                if (ammo) items.push(ammo);
            }
        }
        if (Math.random() < ammoChance) {
            const a = rollLooseAmmo(); if (a) items.push(a);
        }
        if (Math.random() < armorChance) {
            const a = rollArmor(); if (a) items.push(a);
        }
        if (Math.random() < backpackChance) {
            const b = rollBackpack(); if (b) items.push(b);
        }
        if (Math.random() < medChance) {
            const m = rollMedical(); if (m) items.push(m);
        }
        if (Math.random() < attChance) {
            const a = rollAttachment(); if (a) items.push(a);
        }
        if (Math.random() < throwChance) {
            const t = rollThrowable(); if (t) items.push(t);
        }
        if (items.length === 0) {
            const fb = Math.random() < 0.6 ? rollLooseAmmo() : rollMedical();
            if (fb) items.push(fb);
            else items.push({ itemId: 'bandage', count: 2 });
        }
        const minItems = isInterior ? Math.max(1, cfg.interiorItemsMin || 3) : Math.max(1, cfg.itemsPerClusterMin || 2);
        const maxItems = isInterior ? Math.max(minItems, cfg.interiorItemsMax || 6) : Math.max(minItems, cfg.itemsPerClusterMax || 5);
        ensureItemCount(items, minItems, maxItems);
        return items;
    }

    function pickHotWeapon() {
        const table = D.LOOT_TABLES.weapons.filter(function (row) {
            const tier = D.WEAPON_TIER && D.WEAPON_TIER[row.key];
            return row.key !== 'rpg' && (tier === 'RARE' || tier === 'EPIC' || tier === 'LEGENDARY');
        });
        const row = D.weightedPick(table.length ? table : D.LOOT_TABLES.weapons);
        return row && row.key ? row.key : 'm4a1';
    }

    function rollHotItems() {
        const items = [];
        const key = pickHotWeapon();
        items.push({ itemId: key, count: 1 });
        const ammo = rollAmmoForWeapon(key);
        if (ammo) { ammo.count = Math.max(30, ammo.count); items.push(ammo); }
        items.push({ itemId: Math.random() < 0.55 ? 'vest_lv3' : 'vest_lv2', count: 1 });
        items.push({ itemId: Math.random() < 0.5 ? 'helmet_lv3' : 'helmet_lv2', count: 1 });
        items.push({ itemId: Math.random() < 0.5 ? 'medkit' : 'firstaid', count: 1 });
        if (Math.random() < 0.6) {
            const att = rollAttachment();
            if (att) items.push(att);
        }
        return items;
    }

    function mapCenter() {
        let b = null;
        try { if (window.BR && typeof window.BR.getMapBounds === 'function') b = window.BR.getMapBounds(); } catch (e) { /* ignore */ }
        if (!b && window.BRBridge && window.BRBridge.MAP_BOUNDS) b = window.BRBridge.MAP_BOUNDS;
        if (!b && window.MAP_BOUNDS) b = window.MAP_BOUNDS;
        if (!b) return new THREE.Vector2(0, 0);
        return new THREE.Vector2((b.minX + b.maxX) / 2, (b.minZ + b.maxZ) / 2);
    }

    function fallbackWaypoints() {
        const out = [];
        const c = mapCenter();
        const step = 26;
        for (let x = -270; x <= 270; x += step) {
            for (let z = -300; z <= 300; z += step) {
                out.push(new THREE.Vector3(c.x + x, 0, c.y + z));
            }
        }
        return out;
    }

    function dist2ToCenter(pt, center) {
        const dx = pt.x - center.x, dz = pt.z - center.y;
        return dx * dx + dz * dz;
    }

    function planWorldLoot() {
        let wps = window.DEFAULT_WAYPOINTS;
        if (!wps || wps.length < 5) wps = fallbackWaypoints();
        const cfg = D.CLUSTER_CONFIG || {};
        const wanted = Math.max(80, cfg.clusters || 500);
        const minItems = Math.max(1, cfg.itemsPerClusterMin || 3);
        const maxItems = Math.max(minItems, cfg.itemsPerClusterMax || 7);
        const plans = [];
        const center = mapCenter();

        // ---- interior clusters: GUARANTEE EVERY HOUSE GETS LOOT ----
        let interiorClusters = 0;
        const ipoints = getInteriorPoints();
        if (ipoints.length) {
            interiorClusters = ipoints.length;
            // Every house gets its own rich interior loot bundle!
            for (let i = 0; i < ipoints.length; i++) {
                const pt = ipoints[i];
                const items = rollClusterItems(true);
                ensureItemCount(items, cfg.interiorItemsMin || 4, cfg.interiorItemsMax || 8);
                plans.push({ x: pt.x, z: pt.z, wpY: pt.y, interior: true, hot: false, items: items });
            }
            // 8 hot interior clusters near the map centre.
            const hotPts = ipoints.slice().sort(function (a, b) {
                return dist2ToCenter(a, center) - dist2ToCenter(b, center);
            }).slice(0, 8);
            for (let i = 0; i < hotPts.length; i++) {
                const pt = hotPts[i];
                plans.push({ x: pt.x, z: pt.z, wpY: pt.y, interior: true, hot: true, items: rollHotItems() });
            }
        }

        // ---- street clusters over the open waypoints (even index spreading) ----
        const streetCount = Math.max(30, Math.min(wps.length, wanted - Math.floor(interiorClusters * 0.4)));
        const streetRadius = Math.min(2.8, (cfg.radius || 3.5) * 0.75);
        for (let i = 0; i < streetCount; i++) {
            const wp = wps[Math.floor(i * wps.length / streetCount)];
            if (!wp) continue;
            const ang = Math.random() * Math.PI * 2;
            const rad = Math.random() * streetRadius;
            const items = rollClusterItems(false);
            ensureItemCount(items, minItems, maxItems);
            plans.push({
                x: wp.x + Math.cos(ang) * rad,
                z: wp.z + Math.sin(ang) * rad,
                wpY: (typeof wp.y === 'number' ? wp.y : 0),
                interior: false, hot: false, items: items
            });
        }

        // ---- 2 hot-loot clusters near the map centre on the street ----
        const sorted = wps.slice().sort(function (a, b) {
            return dist2ToCenter(a, center) - dist2ToCenter(b, center);
        });
        if (sorted.length) {
            plans.push({ x: sorted[0].x, z: sorted[0].z, wpY: sorted[0].y || 0, interior: false, hot: true, items: rollHotItems() });
            const second = sorted.find(function (wp) {
                const dx = wp.x - sorted[0].x, dz = wp.z - sorted[0].z;
                return dx * dx + dz * dz > 45 * 45;
            }) || sorted[Math.min(sorted.length - 1, 6)];
            if (second) plans.push({ x: second.x, z: second.z, wpY: second.y || 0, interior: false, hot: true, items: rollHotItems() });
        }

        // Keep every cluster meaningful while respecting the global item cap.
        // Trim from street clusters first so interior houses keep their rich bundles.
        let total = 0;
        for (let i = 0; i < plans.length; i++) total += plans[i].items.length;
        let guard = 0;
        // First pass: trim street clusters down to minItems
        while (total > MAX_WORLD_ITEMS - 10 && guard++ < 12000) {
            let reduced = false;
            for (let i = plans.length - 1; i >= 0 && total > MAX_WORLD_ITEMS - 10; i--) {
                if (!plans[i].interior && plans[i].items.length > minItems) {
                    plans[i].items.pop(); total--; reduced = true;
                }
            }
            if (!reduced) break;
        }
        // Second pass: if still over cap, trim street clusters to 1
        while (total > MAX_WORLD_ITEMS - 10 && guard++ < 12000) {
            let reduced = false;
            for (let i = plans.length - 1; i >= 0 && total > MAX_WORLD_ITEMS - 10; i--) {
                if (!plans[i].interior && plans[i].items.length > 1) {
                    plans[i].items.pop(); total--; reduced = true;
                }
            }
            if (!reduced) break;
        }
        // Third pass: only if necessary, trim interior clusters down to interiorItemsMin
        const inMin = cfg.interiorItemsMin || 4;
        while (total > MAX_WORLD_ITEMS - 10 && guard++ < 12000) {
            let reduced = false;
            for (let i = plans.length - 1; i >= 0 && total > MAX_WORLD_ITEMS - 10; i--) {
                if (plans[i].items.length > inMin) {
                    plans[i].items.pop(); total--; reduced = true;
                }
            }
            if (!reduced) break;
        }
        return plans;
    }

    const _scatterDir = new THREE.Vector3();
    function spawnWorldLootAll(br) {
        const cfg = D.CLUSTER_CONFIG || {};
        const plans = planWorldLoot();
        const t0 = performance.now();
        let spawned = 0, skipped = 0, interiorSpawned = 0, interiorPlans = 0;
        const loot = ensureLoot(br);
        for (let i = 0; i < plans.length; i++) {
            const plan = plans[i];
            if (plan.interior) interiorPlans++;
            const fy = floorAt(plan.x, plan.z, plan.wpY);
            if (!isFinite(fy) || fy < 5.5 || Math.abs(fy - plan.wpY) > 1.8) {
                skipped++;
                continue;
            }
            const placedInCluster = [];
            const count = plan.items.length;
            for (let j = 0; j < count; j++) {
                if (loot.items.length >= MAX_WORLD_ITEMS) break;
                const spec = plan.items[j];
                let px = plan.x, pz = plan.z, itemFy = fy;

                // Scatter loots nicely with radial offset on the SAME floor level
                const maxAttempts = plan.interior ? 3 : 4;
                let foundPos = false;
                for (let a = 0; a < maxAttempts; a++) {
                    const angle = (j / Math.max(1, count)) * Math.PI * 2 + (a * 0.9) + (Math.random() * 0.4 - 0.2);
                    const minR = plan.interior ? 0.8 : 1.4;
                    const maxR = plan.interior ? 2.2 : 3.6;
                    const dist = minR + (maxR - minR) * (0.35 + 0.65 * Math.random());
                    const candX = plan.x + Math.cos(angle) * dist;
                    const candZ = plan.z + Math.sin(angle) * dist;

                    const tooClose = placedInCluster.some(p => Math.hypot(p.x - candX, p.z - candZ) < 0.75);
                    if (tooClose && a < maxAttempts - 1) continue;

                    // Ensure scatter does not cross a wall or step off a building/platform
                    _scatterDir.set(candX - plan.x, 0, candZ - plan.z).normalize();
                    if (rayHitY(plan.x, fy + 0.55, plan.z, _scatterDir, dist + 0.2) !== null) continue;

                    const candFy = floorAt(candX, candZ, fy);
                    if (!isFinite(candFy) || Math.abs(candFy - fy) > 0.55) continue;

                    px = candX;
                    pz = candZ;
                    itemFy = candFy;
                    foundPos = true;
                    break;
                }

                if (!foundPos) {
                    const angle = (j / Math.max(1, count)) * Math.PI * 2;
                    const dist = 0.45 + (j % 4) * 0.18;
                    const candX = plan.x + Math.cos(angle) * dist;
                    const candZ = plan.z + Math.sin(angle) * dist;
                    _scatterDir.set(candX - plan.x, 0, candZ - plan.z).normalize();
                    const blocked = rayHitY(plan.x, fy + 0.55, plan.z, _scatterDir, dist + 0.15) !== null;
                    const candFy = blocked ? NaN : floorAt(candX, candZ, fy);
                    if (isFinite(candFy) && Math.abs(candFy - fy) <= 0.35) {
                        px = candX;
                        pz = candZ;
                        itemFy = candFy;
                    } else {
                        px = plan.x;
                        pz = plan.z;
                        itemFy = fy;
                    }
                }

                placedInCluster.push({ x: px, z: pz });
                const ref = spawnWorldItem(br, {
                    itemId: spec.itemId,
                    count: spec.count,
                    pos: new THREE.Vector3(px, itemFy + 0.01, pz)
                });
                if (ref) { spawned++; if (plan.interior) interiorSpawned++; }
            }
        }
        S.stats.clusters = plans.length;
        S.stats.items = spawned;
        S.stats.skipped = skipped;
        S.stats.ms = Math.round(performance.now() - t0);
        S.stats.interiorItems = interiorSpawned;
        S.stats.interiorClusters = interiorPlans;
        console.log('[BRLoot] world loot: ' + spawned + ' items in ' + plans.length +
            ' clusters (' + interiorSpawned + ' interior / ' + interiorPlans + ' interior clusters, ' +
            skipped + ' skipped) in ' + S.stats.ms + 'ms');
        return spawned;
    }

    /* ------------------------------------------------------------------ */
    /* Backpack helpers                                                    */
    /* ------------------------------------------------------------------ */
    function recalcWeight(br) {
        const p = ensurePlayer(br);
        let total = 0;
        for (const id in p.items) {
            const def = CAT[id];
            const count = p.items[id];
            if (def && count > 0) total += (def.weight || 0) * count;
        }
        p.usedWeight = round1(total);
        return p.usedWeight;
    }

    function capacityFor(level) {
        return CAPACITY_BY_LEVEL[level] || CAPACITY_BY_LEVEL[0];
    }

    function equipArmorItem(br, def) {
        const p = ensurePlayer(br);
        if (!p || !def) return { ok: false, reason: 'Unknown equipment' };
        if (def.type === 'helmet') {
            const cur = p.helmet;
            if (cur && cur.hp > 0 && cur.level > def.level) return { ok: false, reason: 'Already have a better helmet (Lv.' + cur.level + ')' };
            if (cur && cur.hp > 0) {
                spawnWorldItem(br, { itemId: 'helmet_lv' + cur.level, count: 1, pos: dropPosition(br) });
            }
            p.helmet = { level: def.level, hp: def.maxHp, maxHp: def.maxHp, reduction: def.reduction, name: def.name };
            return { ok: true, equipped: true, name: def.name };
        }
        if (def.type === 'vest') {
            const cur = p.vest;
            if (cur && cur.hp > 0 && cur.level > def.level) return { ok: false, reason: 'Already have a better vest (Lv.' + cur.level + ')' };
            if (cur && cur.hp > 0) {
                spawnWorldItem(br, { itemId: 'vest_lv' + cur.level, count: 1, pos: dropPosition(br) });
            }
            p.vest = { level: def.level, hp: def.maxHp, maxHp: def.maxHp, reduction: def.reduction, name: def.name };
            return { ok: true, equipped: true, name: def.name };
        }
        if (def.type === 'backpack') {
            const level = def.level || 1;
            const curLevel = p.backpackLevel || 0;
            if (level <= curLevel) return { ok: false, reason: 'Already have an equal or better backpack (Lv.' + curLevel + ')' };
            p.backpackLevel = level;
            p.capacity = def.capacity || capacityFor(level);
            p.backpackName = def.name;
            return { ok: true, equipped: true, name: def.name };
        }
        return { ok: false, reason: 'Not equipment' };
    }

    function addItemInternal(br, itemId, n) {
        const p = ensurePlayer(br);
        const def = resolveDef(itemId);
        if (!p || !def) return { ok: false, added: 0, reason: 'Unknown item' };
        const want = Math.max(1, Math.floor(n || 1));

        if (def.type === 'weapon') {
            const r = equipWeaponFromLoot(br, itemId);
            return { ok: !!r.ok, added: r.ok ? 1 : 0, reason: r.reason || '', equipped: !!r.ok };
        }
        if (def.type === 'helmet' || def.type === 'vest' || def.type === 'backpack') {
            const r = equipArmorItem(br, def);
            return { ok: !!r.ok, added: r.ok ? want : 0, reason: r.reason || '', equipped: !!r.ok };
        }

        const per = def.weight || 0;
        let addN = want;
        if (per > 0) {
            const free = p.capacity - p.usedWeight;
            const fit = Math.floor((free + 0.0001) / per);
            addN = Math.min(want, Math.max(0, fit));
            if (addN <= 0) return { ok: false, added: 0, reason: 'Backpack full' };
        }
        p.items[itemId] = (p.items[itemId] || 0) + addN;
        recalcWeight(br);
        return { ok: true, added: addN, reason: addN < want ? 'Backpack nearly full' : '' };
    }

    function removeItemInternal(br, itemId, n) {
        const p = ensurePlayer(br);
        if (!p) return { ok: false, removed: 0 };
        const have = p.items[itemId] || 0;
        const rem = Math.min(have, Math.max(0, Math.floor(n || 0)));
        if (rem <= 0) return { ok: false, removed: 0, reason: 'None in backpack' };
        p.items[itemId] = have - rem;
        if (p.items[itemId] <= 0) delete p.items[itemId];
        recalcWeight(br);
        return { ok: true, removed: rem };
    }

    /* ------------------------------------------------------------------ */
    /* Weapons                                                             */
    /* ------------------------------------------------------------------ */
    function syncSlotsReserve(br, weaponKey) {
        const reserve = getReserveForWeapon(br, weaponKey);
        try {
            if (window.spawnedSlots && window.activeSlot && window.spawnedSlots[window.activeSlot] &&
                window.spawnedSlots[window.activeSlot].key === weaponKey) {
                window.spawnedSlots[window.activeSlot].reserve = reserve;
            }
            if (window.currentWeaponKey === weaponKey) window.ammoReserve = reserve;
        } catch (e) { /* ignore */ }
        return reserve;
    }

    function dropGunToWorld(br, slotName) {
        const slots = window.spawnedSlots;
        if (!slots || !slots[slotName]) return null;
        const slot = slots[slotName];
        const key = slot.key;
        if (!key || isMeleeKey(key)) return null;
        const pos = dropPosition(br);
        spawnWorldItem(br, { itemId: key, count: 1, pos: pos.clone() });
        // Drop non-default attachments as separate pickups so they are not lost.
        const p = ensurePlayer(br);
        const atts = p && p.attachments ? p.attachments[key] : null;
        if (atts) {
            const defaults = defaultsFor(key);
            let k = 0;
            for (let i = 0; i < ATTACH_PARTS.length; i++) {
                const part = ATTACH_PARTS[i];
                const attKey = atts[part];
                if (!attKey || defaults[part] === attKey) continue;
                const itemId = S.attByPartKey[part + '|' + attKey];
                if (!itemId) continue;
                k++;
                spawnWorldItem(br, {
                    itemId: itemId, count: 1,
                    pos: new THREE.Vector3(pos.x + (k % 2 ? 0.5 : -0.5), pos.y, pos.z + 0.5)
                });
            }
            delete p.attachments[key];
        }
        restoreLoadoutDefaults(key);
        slots[slotName] = null;
        return key;
    }

    function dropWeaponSlot(br, slotName) {
        const slots = window.spawnedSlots;
        if (!slots || !slots[slotName]) return { ok: false, reason: 'Empty slot' };
        const key = slots[slotName].key;
        if (!key || isMeleeKey(key)) return { ok: false, reason: 'Cannot drop melee weapon' };
        const droppedKey = dropGunToWorld(br, slotName);
        if (!droppedKey) return { ok: false, reason: 'Failed to drop weapon' };
        if (window.activeSlot === slotName) {
            const nextSlot = slotName === 'primary' ? (slots.secondary ? 'secondary' : (slots.melee ? 'melee' : null)) : (slots.primary ? 'primary' : (slots.melee ? 'melee' : null));
            if (nextSlot && typeof window.equipSlot === 'function') {
                window.equipSlot(nextSlot, true);
            }
        }
        return { ok: true, dropped: droppedKey };
    }

    function unequipArmor(br, armorType) {
        const p = ensurePlayer(br);
        if (!p) return { ok: false, reason: 'No player' };
        if (armorType === 'helmet') {
            if (!p.helmet) return { ok: false, reason: 'No helmet equipped' };
            const lvl = p.helmet.level || 1;
            const itemId = 'helmet_lv' + lvl;
            p.helmet = null;
            spawnWorldItem(br, { itemId: itemId, count: 1, pos: dropPosition(br) });
            return { ok: true, unequipped: itemId };
        }
        if (armorType === 'vest') {
            if (!p.vest) return { ok: false, reason: 'No vest equipped' };
            const lvl = p.vest.level || 1;
            const itemId = 'vest_lv' + lvl;
            p.vest = null;
            spawnWorldItem(br, { itemId: itemId, count: 1, pos: dropPosition(br) });
            return { ok: true, unequipped: itemId };
        }
        if (armorType === 'backpack') {
            const curLvl = p.backpackLevel || 0;
            if (curLvl <= 0) return { ok: false, reason: 'No backpack equipped' };
            const baseCap = CAPACITY_BY_LEVEL[0] || 80;
            if (p.usedWeight > baseCap) {
                return { ok: false, reason: 'Backpack too full to unequip (drop items first)' };
            }
            const itemId = 'bp_lv' + curLvl;
            p.backpackLevel = 0;
            p.capacity = baseCap;
            p.backpackName = null;
            spawnWorldItem(br, { itemId: itemId, count: 1, pos: dropPosition(br) });
            return { ok: true, unequipped: itemId };
        }
        return { ok: false, reason: 'Invalid armor type' };
    }

    function swapWeaponSlots(br) {
        const slots = window.spawnedSlots;
        if (!slots) return { ok: false, reason: 'No weapon slots' };
        if (!slots.primary && !slots.secondary) return { ok: false, reason: 'No weapons to swap' };

        resyncActiveSlot();

        const tmp = slots.primary;
        slots.primary = slots.secondary;
        slots.secondary = tmp;

        const a = window.activeSlot;
        if (a === 'primary' || a === 'secondary') {
            if (slots[a] && typeof window.equipSlot === 'function') {
                window.equipSlot(a, true);
            } else if (slots[a === 'primary' ? 'secondary' : 'primary'] && typeof window.equipSlot === 'function') {
                window.equipSlot(a === 'primary' ? 'secondary' : 'primary', true);
            }
        }
        return { ok: true, swapped: true };
    }

    function equipWeaponFromLoot(br, weaponKey, targetSlot) {
        const W = window.WEAPONS;
        if (!W || !W[weaponKey]) return { ok: false, reason: 'Unknown weapon' };
        const w = W[weaponKey];
        const slots = window.spawnedSlots;
        if (!slots) return { ok: false, reason: 'No weapon slots' };
        ensurePlayer(br);

        if (w.type === 'MELEE') {
            if (slots.melee && slots.melee.key === weaponKey) return { ok: false, reason: 'Already equipped' };
            slots.melee = { key: weaponKey, clip: 0, reserve: 0, fireModeIndex: 0 };
            if (typeof window.equipSlot === 'function') window.equipSlot('melee', true);
            return { ok: true, slot: 'melee', name: w.name || weaponKey };
        }

        // --- 1 RPG LIMIT RULE ---
        // Player can only carry at most 1 RPG-7 launcher across all weapon slots.
        if (weaponKey === 'rpg') {
            const hasPrimaryRpg = slots.primary && slots.primary.key === 'rpg';
            const hasSecondaryRpg = slots.secondary && slots.secondary.key === 'rpg';

            let chosenSlot = (targetSlot === 'primary' || targetSlot === 'secondary') ? targetSlot : null;
            if (chosenSlot) {
                if (slots[chosenSlot] && slots[chosenSlot].key === 'rpg') {
                    return { ok: false, reason: 'Already equipped in this slot' };
                }
                const otherSlot = chosenSlot === 'primary' ? 'secondary' : 'primary';
                if (slots[otherSlot] && slots[otherSlot].key === 'rpg') {
                    return { ok: false, reason: 'Can only carry 1 RPG-7 Launcher' };
                }
            } else {
                if (hasPrimaryRpg || hasSecondaryRpg) {
                    return { ok: false, reason: 'Can only carry 1 RPG-7 Launcher' };
                }
            }
        }

        let slot = (targetSlot === 'primary' || targetSlot === 'secondary') ? targetSlot : null;
        if (slot) {
            if (slots[slot] && slots[slot].key === weaponKey) {
                return { ok: false, reason: 'Already equipped in this slot' };
            }
            const otherSlot = slot === 'primary' ? 'secondary' : 'primary';
            if (slots[otherSlot] && slots[otherSlot].key === weaponKey) {
                return swapWeaponSlots(br);
            }
        } else {
            if ((slots.primary && slots.primary.key === weaponKey) ||
                (slots.secondary && slots.secondary.key === weaponKey)) {
                return { ok: false, reason: 'Already equipped' };
            }
            if (!slots.primary) slot = 'primary';
            else if (!slots.secondary) slot = 'secondary';
            else slot = (window.activeSlot === 'secondary') ? 'secondary' : 'primary';
        }

        const activeSlot = window.activeSlot;
        if (slot !== activeSlot) resyncActiveSlot();
        if (slots[slot]) dropGunToWorld(br, slot);

        const initialClip = (weaponKey === 'rpg') ? 1 : 0;
        slots[slot] = { key: weaponKey, clip: initialClip, reserve: 0, fireModeIndex: 0 };
        const atts = getAttachmentsFor(br, weaponKey);
        if (!atts.scope) atts.scope = 'iron';
        applyAttachmentsToGame(br, weaponKey);
        if (typeof window.equipSlot === 'function') window.equipSlot(slot, true);
        slots[slot].reserve = getReserveForWeapon(br, weaponKey);
        try { if (window.currentWeaponKey === weaponKey) window.ammoReserve = slots[slot].reserve; } catch (e) { /* ignore */ }
        return { ok: true, slot: slot, name: w.name || weaponKey };
    }

    function dropItem(br, itemId, n) {
        const p = ensurePlayer(br);
        if (!p) return { ok: false, reason: 'No player' };
        if (itemId === 'primary' || itemId === 'secondary') {
            return dropWeaponSlot(br, itemId);
        }
        const def = resolveDef(itemId);
        if (!def) return { ok: false, reason: 'Unknown item' };
        if (def.type === 'weapon') {
            const slots = window.spawnedSlots;
            if (slots) {
                if (slots.primary && slots.primary.key === itemId) return dropWeaponSlot(br, 'primary');
                if (slots.secondary && slots.secondary.key === itemId) return dropWeaponSlot(br, 'secondary');
            }
            return { ok: false, reason: 'Weapon not equipped' };
        }
        if (def.type === 'helmet' || def.type === 'vest' || def.type === 'backpack') {
            return unequipArmor(br, def.type);
        }
        const have = p.items[itemId] || 0;
        if (have <= 0) return { ok: false, reason: 'None in backpack' };
        const amount = clamp(Math.floor(n || 1), 1, have);   // custom drop quantity
        const r = removeItemInternal(br, itemId, amount);
        if (!r.ok) return { ok: false, reason: r.reason };
        // ONE ground stack with the dropped count (30 ammo -> one stack of 30).
        const ref = spawnWorldItem(br, { itemId: itemId, count: r.removed, pos: dropPosition(br) });
        return { ok: true, removed: r.removed, itemId: itemId, spawned: !!ref };
    }

    /* ------------------------------------------------------------------ */
    /* Attachments                                                         */
    /* ------------------------------------------------------------------ */
    function activeWeaponKey() {
        try {
            const a = window.activeSlot;
            if (a === 'melee') return null;
            if (window.currentWeaponKey) return window.currentWeaponKey;
        } catch (e) { /* ignore */ }
        return null;
    }

    function attachCompatible(weaponKey, part) {
        const w = window.WEAPONS && window.WEAPONS[weaponKey];
        if (!w) return { ok: false, reason: 'No weapon equipped' };
        if (w.type === 'MELEE') return { ok: false, reason: 'Melee weapons take no attachments' };
        if ((part === 'stock' || part === 'handle') && w.type === 'SECONDARY') {
            return { ok: false, reason: 'Pistols have no ' + part + ' slot' };
        }
        return { ok: true };
    }

    function attachItem(br, itemId, targetWeaponKey) {
        const b = br || S.br || window.BR;
        const p = ensurePlayer(b);
        const def = CAT[itemId] || resolveDef(itemId);
        if (!p || !def || def.type !== 'attachment') return { ok: false, reason: 'Not an attachment' };
        
        let key = targetWeaponKey;
        if (!key) {
            key = activeWeaponKey();
            if (!key) {
                const slots = window.spawnedSlots || {};
                key = (slots.primary && slots.primary.key) || (slots.secondary && slots.secondary.key);
            }
        }
        if (!key) return { ok: false, reason: 'Equip a gun first' };
        
        const part = def.attachPart;
        const compat = attachCompatible(key, part);
        if (!compat.ok) return compat;
        
        const atts = getAttachmentsFor(b, key);
        if (atts[part] === def.attachKey) return { ok: false, reason: 'Already fitted' };

        // If an attachment is already fitted on this part, detach old attachment first
        const defaults = defaultsFor(key);
        const curAtt = atts[part];
        let replacedItemId = null;
        if (curAtt && curAtt !== defaults[part]) {
            replacedItemId = S.attByPartKey[part + '|' + curAtt];
            if (replacedItemId) {
                const addR = addItemInternal(b, replacedItemId, 1);
                if (!addR.ok) {
                    spawnWorldItem(b, { itemId: replacedItemId, count: 1, pos: dropPosition(b) });
                }
            }
        }

        atts[part] = def.attachKey;
        applyAttachmentsToGame(b, key);
        resyncActiveSlot();
        if (typeof window.equipSlot === 'function' && window.currentWeaponKey === key) {
            window.equipSlot(window.activeSlot, true);
        }
        if ((p.items[itemId] || 0) > 0) {
            removeItemInternal(b, itemId, 1);
        }
        return { ok: true, part: part, key: def.attachKey, weapon: key, name: def.name, replaced: replacedItemId };
    }

    function attachFromLoot(br, ref, targetWeaponKey) {
        const b = br || S.br || window.BR;
        if (!b || !ref) return { ok: false, reason: 'Nothing to attach' };
        const itemId = ref.itemId;
        const def = ref.def || resolveDef(itemId);
        if (!def || def.type !== 'attachment') return { ok: false, reason: 'Not an attachment' };
        
        const res = attachItem(b, itemId, targetWeaponKey);
        if (!res.ok) return res;

        // Item was successfully fitted, remove from world or crate
        if (ref.kind === 'crate_item') {
            const crate = ref.crate || findCrateById(b, ref.crateId);
            if (crate && crate.items && crate.items[itemId]) {
                crate.items[itemId]--;
                if (crate.items[itemId] <= 0) delete crate.items[itemId];
            }
        } else {
            if ((ref.count || 1) <= 1) {
                removeWorldRef(b, ref);
            } else {
                ref.count--;
            }
        }
        playPickupSound();
        return res;
    }

    function detachAttachment(br, weaponKey, part, dropToGround) {
        const b = br || S.br || window.BR;
        const p = ensurePlayer(b);
        if (!p || !weaponKey || !part) return { ok: false, reason: 'Invalid parameters' };
        const atts = p.attachments[weaponKey];
        if (!atts) return { ok: false, reason: 'No attachments for weapon' };
        const defaults = defaultsFor(weaponKey);
        const curAtt = atts[part];
        if (!curAtt || curAtt === defaults[part]) return { ok: false, reason: 'Default attachment cannot be detached' };
        const itemId = S.attByPartKey[part + '|' + curAtt];
        if (!itemId) return { ok: false, reason: 'Unknown attachment item' };
        atts[part] = defaults[part];
        applyAttachmentsToGame(b, weaponKey);
        resyncActiveSlot();
        if (typeof window.equipSlot === 'function' && window.currentWeaponKey === weaponKey) {
            window.equipSlot(window.activeSlot, true);
        }
        let dropped = false;
        if (dropToGround) {
            spawnWorldItem(b, { itemId: itemId, count: 1, pos: dropPosition(b) });
            dropped = true;
        } else {
            const addR = addItemInternal(b, itemId, 1);
            if (!addR.ok) {
                spawnWorldItem(b, { itemId: itemId, count: 1, pos: dropPosition(b) });
                dropped = true;
            }
        }
        const def = CAT[itemId] || resolveDef(itemId);
        return { ok: true, itemId: itemId, part: part, dropped: dropped, name: (def && def.name) || itemId };
    }

    function swapAttachments(br, wepKeyA, wepKeyB, partA, partB) {
        const b = br || S.br || window.BR;
        const p = ensurePlayer(b);
        if (!p || !wepKeyA || !wepKeyB) return { ok: false, reason: 'Invalid weapons' };
        if (wepKeyA === wepKeyB) return { ok: false, reason: 'Same weapon' };

        const part1 = partA;
        const part2 = partB || partA;

        const compat1 = attachCompatible(wepKeyB, part1);
        if (!compat1.ok) return { ok: false, reason: ((window.WEAPONS && window.WEAPONS[wepKeyB] && window.WEAPONS[wepKeyB].name) || wepKeyB).toUpperCase() + ' cannot take ' + part1 };

        const attsA = getAttachmentsFor(b, wepKeyA);
        const attsB = getAttachmentsFor(b, wepKeyB);
        const defaultsA = defaultsFor(wepKeyA);
        const defaultsB = defaultsFor(wepKeyB);

        const curAttA = attsA[part1];
        const curAttB = attsB[part2];

        const hasAttA = curAttA && curAttA !== defaultsA[part1];
        const hasAttB = curAttB && curAttB !== defaultsB[part2];

        if (!hasAttA && !hasAttB) {
            return { ok: false, reason: 'No attachment to move or swap' };
        }

        // If weapon B has an attachment, make sure weapon A is compatible with it
        if (hasAttB) {
            const compat2 = attachCompatible(wepKeyA, part2);
            if (!compat2.ok) return { ok: false, reason: ((window.WEAPONS && window.WEAPONS[wepKeyA] && window.WEAPONS[wepKeyA].name) || wepKeyA).toUpperCase() + ' cannot take ' + part2 };
        }

        // Swap or move attachment keys
        attsA[part1] = hasAttB ? curAttB : defaultsA[part1];
        attsB[part2] = hasAttA ? curAttA : defaultsB[part2];

        applyAttachmentsToGame(b, wepKeyA);
        applyAttachmentsToGame(b, wepKeyB);
        resyncActiveSlot();
        if (typeof window.equipSlot === 'function') {
            window.equipSlot(window.activeSlot, true);
        }

        const nameA = hasAttA ? curAttA.toUpperCase() : 'EMPTY';
        const nameB = hasAttB ? curAttB.toUpperCase() : 'EMPTY';
        const isTrueSwap = hasAttA && hasAttB;

        return {
            ok: true,
            swapped: isTrueSwap,
            weaponA: wepKeyA,
            weaponB: wepKeyB,
            part: part1,
            name: isTrueSwap ? `${nameA} ⇄ ${nameB}` : (hasAttA ? nameA : nameB),
            message: isTrueSwap ? `SWAPPED ${nameA} AND ${nameB}` : `MOVED ${hasAttA ? nameA : nameB} TO ${(hasAttA ? wepKeyB : wepKeyA).toUpperCase()}`
        };
    }

    /* ------------------------------------------------------------------ */
    /* Medical / boosts / casts                                            */
    /* ------------------------------------------------------------------ */
    function clearCast(br) {
        if (!br) return false;
        const had = !!br.medicalCast;
        br.medicalCast = null;
        br.medicalCastBar = null;
        return had;
    }

    function applyMedicalEffect(br, def) {
        if (isPlayerDead() || (br && br.state === 'ENDED')) return;
        const maxHp = getMaxHealth();
        let hp = getHealth();
        if (def.healTo) {
            const target = Math.min(maxHp, def.healTo);
            if (hp < target) setHealth(target);
        } else if (def.heal) {
            const cap = Math.min(maxHp, def.healCap || maxHp);
            if (hp < cap) setHealth(Math.min(cap, hp + def.heal));
        }
        refreshHealthHud();
    }

    function applyBoostEffect(br, def) {
        const p = ensurePlayer(br);
        p.boostMeter = clamp((p.boostMeter || 0) + (def.boost || 0), 0, 100);
        p.boostSpeedMult = 1 + 0.075 * (p.boostMeter / 100);
    }

    function useMedical(br, itemId) {
        const p = ensurePlayer(br);
        const def = CAT[itemId];
        if (!p || !def) return { ok: false, reason: 'Unknown item' };
        if (def.type !== 'medical' && def.type !== 'boost') return { ok: false, reason: 'Not a medical item' };
        if ((p.items[itemId] || 0) <= 0) return { ok: false, reason: 'None in backpack' };
        if (br.medicalCast) return { ok: false, reason: 'Already using an item' };

        const hp = getHealth();
        if (def.type === 'medical') {
            const cap = def.healTo || def.healCap || getMaxHealth();
            if (hp >= Math.min(getMaxHealth(), cap)) {
                return { ok: false, reason: def.healCap ? 'Health too high for ' + def.name : 'Health already high enough' };
            }
        } else if ((p.boostMeter || 0) >= 100) {
            return { ok: false, reason: 'Boost meter already full' };
        }

        const duration = Math.max(300, Math.round((def.useTime || 4) * 1000));
        const start = performance.now();
        const cast = {
            itemId: itemId,
            name: def.name,
            startTime: start,
            duration: duration,
            label: 'USING ' + def.name.toUpperCase(),
            onComplete: function () {
                if (def.type === 'medical') applyMedicalEffect(br, def);
                else applyBoostEffect(br, def);
            }
        };
        br.medicalCast = cast;
        br.medicalCastBar = {
            label: 'USING ' + def.name.toUpperCase(),
            itemId: itemId,
            start: start,
            end: start + duration,
            duration: duration,
            pct: 0
        };
        return { ok: true, duration: duration };
    }

    function interruptCast(br) {
        if (!br) return false;
        return clearCast(br);
    }

    function getCastInfo(br) {
        if (!br || !br.medicalCast) return { active: false, itemId: null, name: '', pct: 0 };
        const cast = br.medicalCast;
        const pct = clamp((performance.now() - cast.startTime) / (cast.duration || 1), 0, 1);
        const def = CAT[cast.itemId];
        return { active: true, itemId: cast.itemId, name: (def && def.name) || cast.itemId, pct: pct };
    }

    function updateCast(br) {
        const cast = br.medicalCast;
        if (!cast) {
            if (br.medicalCastBar) br.medicalCastBar = null;
            return;
        }
        if (isPlayerDead() || (br && (br.state === 'ENDED' || br.state === 'SPECTATING'))) {
            clearCast(br);
            return;
        }
        if ((window.BRBridge && window.BRBridge.isSprinting) || window.isMouseDown) {
            clearCast(br);
            toast(br, 'HEAL CANCELLED');
            return;
        }
        const pct = clamp((performance.now() - cast.startTime) / (cast.duration || 1), 0, 1);
        if (br.medicalCastBar) br.medicalCastBar.pct = pct;
        if (pct < 1) return;

        const itemId = cast.itemId;
        const onComplete = cast.onComplete;
        br.medicalCast = null;
        br.medicalCastBar = null;

        const p = ensurePlayer(br);
        if ((p.items[itemId] || 0) <= 0) {
            toast(br, 'Item no longer in backpack');
            return;
        }
        removeItemInternal(br, itemId, 1);
        try { if (typeof onComplete === 'function') onComplete(); } catch (e) { console.error('[BRLoot] cast complete error', e); }
        try { if (typeof br.onCastComplete === 'function') br.onCastComplete(itemId); } catch (e) { /* ignore */ }
        const def = CAT[itemId];
        audioPlay(def && def.type === 'boost' ? 'boost_use' : 'heal_done');
        if (typeof br.onCastComplete !== 'function') {
            toast(br, (def && def.name ? def.name.toUpperCase() + ' USED' : 'ITEM USED'));
        }
    }

    function updateBoost(br, dt) {
        const p = ensurePlayer(br);
        if (!p) return;
        const meter = p.boostMeter || 0;
        if (meter <= 0) {
            p.boostSpeedMult = 1;
            return;
        }
        p.boostMeter = Math.max(0, meter - BOOST_DRAIN * dt);
        p.boostSpeedMult = 1 + 0.075 * (p.boostMeter / 100);

        if (isPlayerDead()) return;
        const maxHp = getMaxHealth();
        const hp = getHealth();
        if (hp > 0 && hp < maxHp) {
            const rate = 0.8 + 1.6 * (p.boostMeter / 100);
            setHealth(Math.min(maxHp, hp + rate * dt));
            S.boostHudTimer += dt;
            if (S.boostHudTimer >= 0.25) {
                S.boostHudTimer = 0;
                refreshHealthHud();
            }
        }
    }

    /* ------------------------------------------------------------------ */
    /* Death crates                                                        */
    /* ------------------------------------------------------------------ */
    function normalizeItemsMap(map) {
        const out = {};
        if (!map) return out;
        if (Array.isArray(map)) {
            for (let i = 0; i < map.length; i++) {
                const e = map[i];
                if (!e) continue;
                if (typeof e === 'string') { out[e] = (out[e] || 0) + 1; continue; }
                const id = e.id || e.itemId || e.item;
                if (!id || typeof id !== 'string') continue;
                out[id] = (out[id] || 0) + (e.count || 1);
            }
        } else if (typeof map === 'object') {
            for (const k in map) {
                const v = map[k];
                if (typeof v === 'number' && v > 0) out[k] = (out[k] || 0) + v;
                else if (v && typeof v === 'object') {
                    const id = v.id || v.itemId || k;
                    if (typeof id === 'string') out[id] = (out[id] || 0) + (v.count || 1);
                }
            }
        }
        return out;
    }

    function createDeathCrate(br, pos, itemsMap, victimName) {
        if (!br || !pos) return null;
        const scene = getScene();
        if (!scene) return null;
        const group = new THREE.Group();
        group.position.copy(pos);
        // Victims can die mid-air (e.g. shot while parachuting) — drop the crate
        // onto the terrain below so it is always reachable.
        try {
            const gy = groundBelow(pos.x, pos.z, pos.y);
            if (gy !== null && gy > -5 && gy < pos.y + 0.5) group.position.y = gy;
            else if (group.position.y < -5 && gy !== null && gy > -5) group.position.y = gy;
        } catch (e) { /* keep raw position */ }

        if (!S.crateMat) {
            S.crateMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.6, roughness: 0.3 });
            S.beamMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.42, depthWrite: false });
            S.smokeMat = new THREE.MeshBasicMaterial({ color: 0xef4444, transparent: true, opacity: 0.28, depthWrite: false });
        }
        const box = new THREE.Mesh(bodyGeometry('death_crate'), S.crateMat);
        box.position.y = 0.28;
        group.add(box);

        const beam = new THREE.Mesh(geo('beam', function () {
            return new THREE.CylinderGeometry(0.05, 0.18, 3.4, 8, 1, true);
        }), S.beamMat);
        beam.position.y = 1.9;
        group.add(beam);

        const puffs = [];
        const puffGeo = geo('puff', function () { return new THREE.SphereGeometry(0.22, 6, 5); });
        for (let i = 0; i < 3; i++) {
            const puff = new THREE.Mesh(puffGeo, S.smokeMat);
            puff.position.set((Math.random() - 0.5) * 0.5, 0.4 + i * 0.35, (Math.random() - 0.5) * 0.5);
            puff.userData.phase = Math.random() * Math.PI * 2;
            group.add(puff);
            puffs.push(puff);
        }
        scene.add(group);

        const crate = {
            id: 'crate_' + (++S.uid),
            type: 'death_crate',
            victimName: victimName || 'SURVIVOR',
            pos: group.position.clone(),
            mesh: group,
            group: group,
            beam: beam,
            puffs: puffs,
            items: normalizeItemsMap(itemsMap),
            createdAt: performance.now()
        };
        ensureLoot(br).crates.push(crate);
        return crate;
    }

    function removeCrate(br, crate) {
        const loot = ensureLoot(br);
        const idx = loot.crates.indexOf(crate);
        if (idx !== -1) loot.crates.splice(idx, 1);
        if (loot.openCrate && loot.openCrate === crate) loot.openCrate = null;
        if (crate.airdropRef) {
            crate.airdropRef.state = 'OPENED';
            crate.airdropRef.openedAt = performance.now();
            try {
                if (Array.isArray(crate.airdropRef.smoke)) {
                    const scene = getScene();
                    crate.airdropRef.smoke.forEach(s => { if (s.mesh && scene) scene.remove(s.mesh); });
                    crate.airdropRef.smoke = [];
                }
            } catch (e) { /* ignore */ }
        }
        try {
            const scene = getScene();
            if (crate.mesh && scene) scene.remove(crate.mesh);
            if (crate._glowObj && scene) scene.remove(crate._glowObj);
        } catch (e) { /* ignore */ }
        return idx !== -1;
    }

    function findCrateById(br, crateId) {
        const loot = ensureLoot(br);
        if (!loot || !crateId) return null;
        for (let i = 0; i < loot.crates.length; i++) {
            if (loot.crates[i].id === crateId) return loot.crates[i];
        }
        return null;
    }

    // Open a death crate in the inventory: its stacks populate the vicinity column.
    function openCrate(br, crate) {
        const b = br || S.br;
        if (!b || !crate) return { ok: false, reason: 'No crate' };
        const loot = ensureLoot(b);
        if (loot.crates.indexOf(crate) === -1) return { ok: false, reason: 'Crate is gone' };
        const pp = getPlayerPos(b);
        if (pp && crate.pos && pp.distanceTo(crate.pos) > PICKUP_RANGE) return { ok: false, reason: 'Too far away' };
        loot.openCrate = crate;
        return { ok: true, crate: crate };
    }

    function closeCrate(br) {
        const b = br || S.br;
        const loot = b && ensureLoot(b);
        if (loot) loot.openCrate = null;
        return true;
    }

    function getOpenCrate(br) {
        const b = br || S.br;
        const loot = b && ensureLoot(b);
        const crate = loot && loot.openCrate;
        if (!crate) return null;
        if (loot.crates.indexOf(crate) === -1) { loot.openCrate = null; return null; }
        return crate;
    }

    function lootDeathCrate(br, crate) {
        const p = ensurePlayer(br);
        if (!p || !crate) return { ok: false, reason: 'Nothing to loot' };
        const pp = getPlayerPos(br);
        if (pp && crate.pos && pp.distanceTo(crate.pos) > PICKUP_RANGE) {
            return { ok: false, reason: 'Too far away' };
        }
        const items = crate.items || {};
        const kept = {};
        let taken = 0;
        for (const id in items) {
            const count = items[id];
            if (!count || count <= 0) continue;
            const def = resolveDef(id);
            if (!def) continue;
            if (def.type === 'weapon') {
                const r = equipWeaponFromLoot(br, id);
                if (r.ok) taken += 1;
                else kept[id] = count;
                continue;
            }
            if (def.type === 'helmet' || def.type === 'vest' || def.type === 'backpack') {
                const r = equipArmorItem(br, def);
                if (r.ok) taken += count;
                else kept[id] = count;
                continue;
            }
            const r = addItemInternal(br, id, count);
            if (r.ok) {
                taken += r.added;
                if (r.added < count) kept[id] = count - r.added;
            } else {
                kept[id] = count;
            }
        }
        const empty = Object.keys(kept).length === 0;
        if (empty) removeCrate(br, crate);
        else crate.items = kept;
        if (taken > 0) playPickupSound();
        return {
            ok: taken > 0,
            taken: taken,
            crateEmpty: empty,
            reason: taken > 0 ? '' : (empty ? 'CRATE EMPTY' : 'BACKPACK FULL')
        };
    }

    /* ------------------------------------------------------------------ */
    /* Ammo reserves                                                       */
    /* ------------------------------------------------------------------ */
    function getReserveForWeapon(br, weaponKey) {
        const p = ensurePlayer(br);
        if (!p || !weaponKey) return 0;
        const cal = D.WEAPON_CALIBER[weaponKey];
        if (!cal) return 0;
        let count = 0;
        for (const id in p.items) {
            const def = CAT[id];
            if (def && def.type === 'ammo' && def.caliber === cal) count += p.items[id];
        }
        return count;
    }

    function consumeAmmo(br, caliber, n) {
        const p = ensurePlayer(br);
        if (!p || !caliber || !n || n <= 0) return 0;
        let remaining = n;
        let consumed = 0;
        for (const id in p.items) {
            if (remaining <= 0) break;
            const def = CAT[id];
            if (!def || def.type !== 'ammo' || def.caliber !== caliber) continue;
            const qty = p.items[id];
            if (!qty || qty <= 0) continue;
            const take = Math.min(qty, remaining);
            p.items[id] = qty - take;
            if (p.items[id] <= 0) delete p.items[id];
            remaining -= take;
            consumed += take;
        }
        if (consumed > 0) recalcWeight(br);
        return consumed;
    }

    /* ------------------------------------------------------------------ */
    /* Utility mirroring (backpack <-> game utilityCounts)                 */
    /* ------------------------------------------------------------------ */
    function syncUtilityMirror(br) {
        const uc = window.utilityCounts;
        const p = ensurePlayer(br);
        if (!uc || !p) return false;
        let changed = false;
        const M = S.mirror;

        for (let i = 0; i < UTIL_MIRROR.length; i++) {
            const map = UTIL_MIRROR[i];
            const last = S.mirrorReady ? (M[map.game] || 0) : (uc[map.game] || 0);
            const cur = uc[map.game] || 0;
            if (S.mirrorReady && cur < last) {
                // The game consumed a utility (player threw/fired it) — take the
                // matching rounds out of the backpack so ammo is not duplicated.
                const diff = last - cur;
                const have = p.items[map.item] || 0;
                if (have > 0) removeItemInternal(br, map.item, Math.min(have, diff));
            }
            const after = p.items[map.item] || 0;
            if (uc[map.game] !== after) { uc[map.game] = after; changed = true; }
            M[map.game] = after;
        }
        if (S.blockedUtils) {
            for (let i = 0; i < BLOCKED_GAME_UTILS.length; i++) {
                const id = BLOCKED_GAME_UTILS[i];
                if (uc[id]) { uc[id] = 0; changed = true; }
            }
        }
        S.mirrorReady = true;
        if (changed) refreshUtilityHud();
        return changed;
    }

    /* ------------------------------------------------------------------ */
    /* Nearby loot                                                         */
    /* ------------------------------------------------------------------ */
    function computeNearby(br) {
        const loot = ensureLoot(br);
        if (!loot) return [];
        const list = loot.nearby;
        list.length = 0;
        const pp = getPlayerPos(br);
        if (!pp) return list;
        const r2 = NEAR_RADIUS * NEAR_RADIUS;
        const items = loot.items;
        for (let i = 0; i < items.length; i++) {
            const it = items[i];
            const dx = it.pos.x - pp.x, dy = it.pos.y - pp.y, dz = it.pos.z - pp.z;
            if (dx * dx + dy * dy + dz * dz <= r2) list.push(it);
        }
        // Death crates are surfaced separately by the core (F prompt "SEARCH
        // CRATE"), so they are intentionally not part of the world-loot list.
        S.nearStamp = performance.now();
        return list;
    }

    function getNearbyLoot(br) {
        const b = br || S.br;
        if (!b) return [];
        ensureLoot(b);
        const now = performance.now();
        if (!b.loot.nearby || now - S.nearStamp > 150) computeNearby(b);
        return b.loot.nearby || [];
    }

    /* ------------------------------------------------------------------ */
    /* Pickup                                                              */
    /* ------------------------------------------------------------------ */
    function canTakeDef(br, def) {
        const p = ensurePlayer(br);
        if (!p || !def) return false;
        if (def.type === 'helmet') return !p.helmet || (p.helmet.level || 0) <= def.level;
        if (def.type === 'vest') return !p.vest || (p.vest.level || 0) <= def.level;
        if (def.type === 'backpack') return (def.level || 1) > (p.backpackLevel || 0);
        if (def.type === 'weapon') {
            if (def.id === 'rpg') {
                const slots = window.spawnedSlots;
                if (slots && ((slots.primary && slots.primary.key === 'rpg') || (slots.secondary && slots.secondary.key === 'rpg'))) {
                    return false;
                }
            }
            return true;
        }
        if ((def.weight || 0) <= 0) return true;
        return (p.capacity - p.usedWeight) >= (def.weight || 0);
    }

    // Take one stack out of the currently open death crate (vicinity TAKE button).
    function pickupCrateItem(br, ref, targetSlot) {
        const b = br || S.br;
        const p = ensurePlayer(b);
        if (!p || !ref) return { ok: false, reason: 'Nothing to take' };
        const crate = ref.crate || findCrateById(b, ref.crateId);
        if (!crate) { closeCrate(b); return { ok: false, reason: 'Crate is gone' }; }
        const loot = ensureLoot(b);
        if (loot.crates.indexOf(crate) === -1) {
            if (loot.openCrate === crate) loot.openCrate = null;
            return { ok: false, reason: 'Crate is gone' };
        }
        const pp = getPlayerPos(b);
        if (pp && crate.pos && pp.distanceTo(crate.pos) > PICKUP_RANGE) return { ok: false, reason: 'Too far away' };

        const itemId = ref.itemId;
        const stack = (crate.items && crate.items[itemId]) || 0;
        if (stack <= 0) return { ok: false, reason: 'Nothing left' };
        const def = resolveDef(itemId);
        if (!def) { delete crate.items[itemId]; return { ok: false, reason: 'Unknown item' }; }
        const want = Math.min(stack, Math.max(1, Math.floor(ref.count || stack)));

        let added = 0, reason = '';
        if (def.type === 'weapon') {
            const r = equipWeaponFromLoot(b, itemId, targetSlot);
            added = r.ok ? 1 : 0;
            reason = r.reason || '';
        } else if (def.type === 'helmet' || def.type === 'vest' || def.type === 'backpack') {
            const r = equipArmorItem(b, def);
            added = r.ok ? 1 : 0;
            reason = r.reason || '';
        } else {
            const r = addItemInternal(b, itemId, want);
            added = r.added || 0;
            reason = r.reason || '';
        }
        if (added <= 0) return { ok: false, reason: reason || 'Cannot take' };

        const leftInStack = stack - added;
        if (leftInStack <= 0) delete crate.items[itemId];
        else crate.items[itemId] = leftInStack;
        const empty = Object.keys(crate.items).length === 0;
        if (empty) removeCrate(b, crate);   // also clears loot.openCrate
        playPickupSound();
        return {
            ok: true, added: added, left: Math.max(0, leftInStack), crateEmpty: empty,
            itemId: itemId, name: def.name || itemId, type: def.type
        };
    }

    function pickup(br, ref, targetSlot) {
        const b = br || S.br || window.BR;
        if (!b || !ref) return { ok: false, reason: 'Nothing to pick up' };
        const loot = ensureLoot(b);
        if (ref.kind === 'crate_item') return pickupCrateItem(b, ref, targetSlot);
        if (ref.type === 'death_crate' || ref.type === 'airdrop_crate' || ref.isCrate || loot.crates.indexOf(ref) !== -1) {
            // Opening the crate switches the inventory to its vicinity contents.
            const r = openCrate(b, ref);
            if (!r.ok) return r;
            const name = ref.isAirdrop ? 'Airdrop Crate' : (ref.victimName + "'s Crate");
            return { ok: true, opened: true, crate: ref, name: name };
        }
        if (loot.items.indexOf(ref) === -1) {
            const found = loot.items.find(it => it === ref || (it.itemId === ref.itemId && (!ref.pos || !it.pos || it.pos.distanceTo(ref.pos) < 0.6)));
            if (!found) return { ok: false, reason: 'Already taken' };
            ref = found;
        }
        const pp = getPlayerPos(b);
        if (pp && ref.pos && pp.distanceTo(ref.pos) > PICKUP_RANGE) return { ok: false, reason: 'Too far away' };
        const def = ref.def || resolveDef(ref.itemId);
        if (!def) return { ok: false, reason: 'Unknown item' };

        let result;
        if (def.type === 'weapon' || def.type === 'helmet' || def.type === 'vest' || def.type === 'backpack') {
            result = (def.type === 'weapon') ? equipWeaponFromLoot(b, ref.itemId, targetSlot) : equipArmorItem(b, def);
            result.added = result.ok ? 1 : 0;
        } else {
            result = addItemInternal(b, ref.itemId, ref.count || 1);
        }
        if (!result.ok) return { ok: false, reason: result.reason || 'Cannot pick up' };

        const takenCount = (def.type === 'weapon' || def.type === 'helmet' || def.type === 'vest' || def.type === 'backpack')
            ? 1 : (result.added || 0);
        if (takenCount >= (ref.count || 1)) {
            removeWorldRef(b, ref);
        } else {
            ref.count -= takenCount;
        }
        playPickupSound();
        return { ok: true, itemId: ref.itemId, name: result.name || ref.name || def.name, count: takenCount, type: def.type };
    }

    function botPickup(br, ref) {
        if (!br || !ref) return { ok: false, reason: 'Nothing to take' };
        const loot = ensureLoot(br);
        if (loot.items.indexOf(ref) === -1) return { ok: false, reason: 'Already taken' };
        removeWorldRef(br, ref);
        return { ok: true, itemId: ref.itemId, name: ref.name, type: ref.type, count: ref.count || 1 };
    }

    /* ------------------------------------------------------------------ */
    /* Inventory view model                                                */
    /* ------------------------------------------------------------------ */
    function slotVM(slotName) {
        const slots = window.spawnedSlots;
        if (!slots || !slots[slotName]) return null;
        const s = slots[slotName];
        const w = (window.WEAPONS && window.WEAPONS[s.key]) || null;
        const isActive = (window.activeSlot === slotName);
        let clip = s.clip, reserve = s.reserve;
        if (isActive && typeof window.ammoClip === 'number') {
            clip = window.ammoClip;
            reserve = getReserveForWeaponSafe(s.key);
        }
        return {
            key: s.key,
            name: w ? w.name : String(s.key || '').toUpperCase(),
            clip: clip || 0,
            reserve: reserve || 0,
            rarity: (D.WEAPON_TIER && D.WEAPON_TIER[s.key]) || 'COMMON',
            type: w ? w.type : 'PRIMARY',
            active: isActive
        };
    }
    function getReserveForWeaponSafe(key) {
        try { return getReserveForWeapon(S.br, key); } catch (e) { return 0; }
    }

    function getInventoryVM(br) {
        const b = br || S.br;
        if (!b) return { vicinity: [], backpack: [], equipment: {}, weight: { used: 0, capacity: 80, pct: 0 }, weapons: {}, attachments: [], boost: 0, openCrate: null };
        const p = ensurePlayer(b);
        const loot = ensureLoot(b);
        const vm = {
            vicinity: [],
            backpack: [],
            equipment: {
                helmet: p.helmet ? { level: p.helmet.level, hp: Math.round(p.helmet.hp), maxHp: p.helmet.maxHp, reduction: p.helmet.reduction, name: p.helmet.name || ('Helmet Lv.' + p.helmet.level) } : null,
                vest: p.vest ? { level: p.vest.level, hp: Math.round(p.vest.hp), maxHp: p.vest.maxHp, reduction: p.vest.reduction, name: p.vest.name || ('Vest Lv.' + p.vest.level) } : null,
                backpack: (p.backpackLevel || 0) > 0
                    ? { level: p.backpackLevel, capacity: p.capacity, hp: 0, maxHp: 0, name: p.backpackName || ('Backpack Lv.' + p.backpackLevel) }
                    : null
            },
            weight: {
                used: round1(p.usedWeight || 0),
                capacity: p.capacity,
                pct: Math.min(100, Math.round(((p.usedWeight || 0) / p.capacity) * 100))
            },
            weapons: {
                primary: slotVM('primary'),
                secondary: slotVM('secondary'),
                melee: slotVM('melee'),
                active: window.activeSlot || 'melee'
            },
            attachments: [],
            boost: Math.round(p.boostMeter || 0)
        };

        const near = getNearbyLoot(b);
        for (let i = 0; i < near.length; i++) {
            const ref = near[i];
            if (ref.type === 'death_crate') continue;   // crates are surfaced below
            const def = ref.def || resolveDef(ref.itemId);
            vm.vicinity.push({
                ref: ref,
                id: ref.itemId,
                itemId: ref.itemId,
                name: ref.name,
                type: ref.type,
                rarity: ref.rarity || (def && def.rarity) || 'COMMON',
                count: ref.count || 1,
                def: def || null,
                canTake: canTakeDef(b, def)
            });
        }

        // Death crate & airdrop crate integration: an open crate shows one vicinity row per stack;
        // otherwise nearby crates show as openable rows.
        const openCrateObj = getOpenCrate(b);
        vm.openCrate = openCrateObj ? {
            id: openCrateObj.id,
            crateId: openCrateObj.id,
            name: openCrateObj.isAirdrop ? 'AIRDROP' : (openCrateObj.victimName || 'SURVIVOR'),
            isAirdrop: !!openCrateObj.isAirdrop,
            itemCount: Object.keys(openCrateObj.items || {}).length
        } : null;
        if (openCrateObj) {
            const crateItems = openCrateObj.items || {};
            for (const itemId in crateItems) {
                const count = crateItems[itemId];
                if (!count || count <= 0) continue;
                const def = resolveDef(itemId);
                if (!def) continue;
                const rowRef = {
                    kind: 'crate_item',
                    crateId: openCrateObj.id,
                    crate: openCrateObj,
                    itemId: itemId,
                    count: count,
                    name: def.name || itemId,
                    def: def,
                    pos: openCrateObj.pos
                };
                vm.vicinity.push({
                    ref: rowRef,
                    id: itemId,
                    itemId: itemId,
                    name: def.name || itemId,
                    type: def.type,
                    rarity: def.rarity || 'COMMON',
                    count: count,
                    def: def,
                    canTake: canTakeDef(b, def),
                    isCrateItem: true,
                    crateId: openCrateObj.id,
                    crateName: openCrateObj.isAirdrop ? 'AIRDROP' : (openCrateObj.victimName || 'SURVIVOR')
                });
            }
        } else {
            const pp = getPlayerPos(b);
            for (let i = 0; i < loot.crates.length; i++) {
                const crate = loot.crates[i];
                if (!crate || !crate.pos) continue;
                if (pp && pp.distanceTo(crate.pos) > NEAR_RADIUS) continue;
                const stackCount = Object.keys(crate.items || {}).length;
                const isAirdrop = !!crate.isAirdrop;
                const crateTitle = isAirdrop ? 'Airdrop Crate' : ((crate.victimName || 'SURVIVOR') + "'s Crate");
                vm.vicinity.push({
                    ref: crate,
                    id: crate.id,
                    itemId: crate.id,
                    name: crateTitle,
                    type: isAirdrop ? 'airdrop_crate' : 'death_crate',
                    rarity: isAirdrop ? 'EPIC' : 'LEGENDARY',
                    count: stackCount,
                    def: null,
                    canTake: true,
                    isCrate: true,
                    isAirdrop: isAirdrop,
                    crateId: crate.id
                });
            }
        }

        for (const id in p.items) {
            const count = p.items[id];
            const def = CAT[id];
            if (!def || count <= 0) continue;
            vm.backpack.push({
                id: id,
                name: def.name,
                count: count,
                weight: def.weight || 0,
                totalWeight: round1((def.weight || 0) * count),
                rarity: def.rarity || 'COMMON',
                type: def.type,
                icon: def.icon || '',
                canUse: def.type === 'medical' || def.type === 'boost',
                canAttach: def.type === 'attachment',
                attachPart: def.attachPart || null,
                canDrop: true
            });
        }

        const key = activeWeaponKey();
        if (key) {
            const atts = getAttachmentsFor(b, key);
            for (let i = 0; i < ATTACH_PARTS.length; i++) {
                const part = ATTACH_PARTS[i];
                const attKey = atts[part] || (DEFAULT_ATTACH[part]);
                const noneKey = DEFAULT_ATTACH[part];
                vm.attachments.push({
                    part: part,
                    slot: attKey,
                    key: attKey,
                    noneKey: noneKey,
                    filled: attKey !== noneKey,
                    name: attachmentLabel(part, attKey)
                });
            }
            vm.activeWeaponKey = key;
        }
        return vm;
    }

    /* ------------------------------------------------------------------ */
    /* Match lifecycle + per-frame                                        */
    /* ------------------------------------------------------------------ */
    function resetPlayerForMatch(br) {
        const p = ensurePlayer(br);
        p.backpackLevel = 0;
        p.capacity = CAPACITY_BY_LEVEL[0];
        p.usedWeight = 0;
        p.items = {};
        p.helmet = null;
        p.vest = null;
        p.boostMeter = 0;
        p.boostSpeedMult = 1;
        p.attachments = {};
        p.backpackName = '';
        return p;
    }

    function clearAllLoot(br) {
        const b = br || S.br;
        if (!b) return;
        const loot = ensureLoot(b);
        const scene = getScene();
        for (let i = 0; i < loot.items.length; i++) {
            try { if (loot.items[i].mesh && scene) scene.remove(loot.items[i].mesh); } catch (e) { /* ignore */ }
            try { if (loot.items[i]._glowObj && scene) scene.remove(loot.items[i]._glowObj); } catch (e) { /* ignore */ }
        }
        loot.items.length = 0;
        for (let i = 0; i < loot.crates.length; i++) {
            try { if (loot.crates[i].mesh && scene) scene.remove(loot.crates[i].mesh); } catch (e) { /* ignore */ }
            try { if (loot.crates[i]._glowObj && scene) scene.remove(loot.crates[i]._glowObj); } catch (e) { /* ignore */ }
        }
        loot.crates.length = 0;
        loot.nearby.length = 0;
        loot.openCrate = null;
    }

    function resetLoadoutsAndAttachments(br) {
        const loadouts = getLoadouts();
        if (loadouts) {
            for (const key in S.weaponDefaults) {
                if (loadouts[key]) {
                    Object.assign(loadouts[key], S.weaponDefaults[key]);
                    loadouts[key].scope = 'iron';
                }
            }
        }
        const p = ensurePlayer(br);
        if (p) p.attachments = {};
    }

    function init(br) {
        if (br) S.br = br;
        ensureLoot(S.br);
        ensurePlayer(S.br);
        if (!S.inited) {
            captureWeaponDefaults();
            S.inited = true;
        }
        installAmmoBridges();
        try {
            if (br && typeof br.registerModule === 'function') br.registerModule('loot', BRLoot);
        } catch (e) { /* ignore */ }
        return BRLoot;
    }

    function installAmmoBridges() {
        // Fallbacks; the Lead's core overrides these with its own bridge (loads
        // after this file). They let the game's startReload()/shell reload pull
        // ammo from the BR backpack even before the core defines them.
        if (typeof window.getBackpackAmmoForWeapon !== 'function') {
            window.getBackpackAmmoForWeapon = function (weaponKey) {
                return BRLoot.getReserveForWeapon(S.br || window.BR, weaponKey);
            };
        }
        if (typeof window.consumeBackpackAmmoForWeapon !== 'function') {
            window.consumeBackpackAmmoForWeapon = function (weaponKey, amountNeeded) {
                const cal = D.WEAPON_CALIBER[weaponKey];
                return BRLoot.consumeAmmo(S.br || window.BR, cal, amountNeeded);
            };
        }
    }

    function onMatchStart(br) {
        if (br) S.br = br;
        const b = S.br || window.BR;
        if (!b) return 0;
        init(b);
        clearAllLoot(b);
        clearCast(b);
        resetPlayerForMatch(b);
        resetLoadoutsAndAttachments(b);
        S.mirror = Object.create(null);
        S.mirrorReady = false;
        S.blockedUtils = true;
        S.lastReserve = -1;
        S.lastReserveKey = '';
        S.time = 0;
        S.nearTimer = 0;
        S.nearStamp = 0;
        S.visTimer = VIS_REFRESH;   // first update() reveals nearby loot immediately
        S.visibleCount = 0;
        S.draw.ringCount = 0;
        const spawned = spawnWorldLootAll(b);
        syncUtilityMirror(b);
        return spawned;
    }

    function onMatchEnd(br) {
        const b = br || S.br;
        clearAllLoot(b);
        clearCast(b);
        S.blockedUtils = false;
        S.mirrorReady = false;
        S.mirror = Object.create(null);
        resetLoadoutsAndAttachments(b);
        const loadouts = getLoadouts();
        if (loadouts && S.savedStandardScopes) {
            for (const key in S.savedStandardScopes) {
                if (loadouts[key]) loadouts[key].scope = S.savedStandardScopes[key];
            }
        }
        return true;
    }

    let warnedNoPlayer = false;
    function update(br, dt) {
        const b = br || S.br;
        if (!b) return;
        const loot = b.loot;
        if (!loot || !Array.isArray(loot.items)) return;
        const step = Math.min(0.1, Math.max(0, dt || 0.016));
        S.time += step;
        const pp = getPlayerPos(b);
        if (!pp) return;

        const t = S.time;
        const items = loot.items;
        S.visTimer += step;
        const doVisibility = S.visTimer >= VIS_REFRESH;
        if (doVisibility) { S.visTimer = 0; S.draw.lodUpdates++; }
        const MESH_VISION_SQ = 160 * 160;
        const GLOW_VISION_SQ = 420 * 420;
        let visible = 0, animated = 0;
        let meshBudget = S.lootVision ? 60 : 24;   // max lazy mesh builds per LOD pass (avoids hitches)
        for (let i = 0; i < items.length; i++) {
            const it = items[i];
            let mesh = it.mesh;
            const dx = it.pos.x - pp.x, dy = it.pos.y - pp.y, dz = it.pos.z - pp.z;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (doVisibility) {
                const near = S.lootVision ? (d2 < MESH_VISION_SQ) : (d2 < LOD_SQ);
                if (!mesh) {
                    if (near && meshBudget > 0) { meshBudget--; mesh = ensureItemMesh(it); }
                } else if (!S.lootVision && d2 > MESH_FREE_SQ) {
                    releaseItemMesh(it);
                    mesh = null;
                } else if (mesh.visible !== near) {
                    mesh.visible = near;
                    if (near) {
                        mesh.updateMatrix();
                        mesh.updateMatrixWorld(true);
                    }
                }
            }

            if (S.lootVision) {
                if (!it._xrayApplied || (mesh && mesh.userData && mesh.userData.needsXRaySync)) applyItemXRay(it, true);
                const glowNear = d2 < GLOW_VISION_SQ;
                if (glowNear && !it._glowObj) buildLootVisionGlow(it);
                if (it._glowObj) {
                    if (it._glowObj.visible !== glowNear) it._glowObj.visible = glowNear;
                    if (glowNear && d2 < ANIM_DIST_SQ) {
                        if (it._glowDiamond) {
                            it._glowDiamond.rotation.y += step * 2.5;
                            it._glowDiamond.position.y = 0.52 + Math.sin(t * 3.5 + it.bobPhase) * 0.06;
                        }
                        if (it._glowWire && it._glowDiamond) {
                            it._glowWire.rotation.y = it._glowDiamond.rotation.y;
                            it._glowWire.position.y = it._glowDiamond.position.y;
                        }
                    }
                }
            } else {
                if (it._xrayApplied) applyItemXRay(it, false);
                if (it._glowObj && it._glowObj.visible) {
                    it._glowObj.visible = false;
                }
            }

            if (!mesh || !mesh.visible) continue;
            visible++;
            if (d2 < ANIM_DIST_SQ) {
                // Only animate what the player can actually see close up; the
                // rest keep a frozen matrix (no per-frame matrix updates).
                if (!it.dynamic) { it.dynamic = true; mesh.matrixAutoUpdate = true; }
                mesh.position.y = it.pos.y + it.bodyY + Math.sin(t * 2.2 + it.bobPhase) * 0.045;
                if (it.rotSpeed) mesh.rotation.y += step * it.rotSpeed;
                animated++;
            } else if (it.dynamic) {
                it.dynamic = false;
                mesh.updateMatrix();
                mesh.matrixAutoUpdate = false;
            }
        }
        S.visibleCount = visible;
        S.draw.animated = animated;
        const crates = loot.crates;
        for (let i = 0; i < crates.length; i++) {
            const c = crates[i];
            if (!c.mesh) continue;
            const dx = c.pos.x - pp.x, dz = c.pos.z - pp.z;
            const d2 = dx * dx + dz * dz;
            c.mesh.visible = S.lootVision ? true : (d2 < (LOD_DIST + 15) * (LOD_DIST + 15));
            if (S.lootVision) {
                if (!c._xrayApplied) applyCrateXRay(c, true);
                if (!c._glowObj) buildCrateVisionGlow(c);
                if (c._glowObj) c._glowObj.visible = true;
            } else {
                if (c._xrayApplied) applyCrateXRay(c, false);
                if (c._glowObj && c._glowObj.visible) c._glowObj.visible = false;
            }
            if (!c.mesh.visible && !S.lootVision) continue;
            if (c.beam) c.beam.rotation.y += step * 0.6;
            if (c.puffs) {
                for (let j = 0; j < c.puffs.length; j++) {
                    const puff = c.puffs[j];
                    const ph = puff.userData.phase || 0;
                    puff.position.y = 0.4 + ((t * 0.55 + ph) % 2.4) + j * 0.1;
                    const sc = 0.75 + 0.35 * Math.sin(t * 1.7 + ph);
                    puff.scale.setScalar(sc);
                }
            }
        }

        S.nearTimer += step;
        if (S.nearTimer >= NEAR_REFRESH) {
            S.nearTimer = 0;
            computeNearby(b);
        }

        // Upgrade any procedural fallback weapon pickups to GLB once loaded
        if (S.pendingWeaponUpgrades && S.pendingWeaponUpgrades.length > 0) {
            for (let u = S.pendingWeaponUpgrades.length - 1; u >= 0; u--) {
                const entry = S.pendingWeaponUpgrades[u];
                if (!entry.group || !entry.group.parent) {
                    S.pendingWeaponUpgrades.splice(u, 1);
                    continue;
                }
                if (typeof window.buildAnyWeaponGlb === 'function') {
                    const res = window.buildAnyWeaponGlb(entry.itemId, {});
                    if (res && res.node) {
                        const model = res.node.clone(true);
                        const b0 = new THREE.Box3().setFromObject(model);
                        const size = b0.getSize(new THREE.Vector3());
                        const maxDim = Math.max(size.x, size.y, size.z) || 1;
                        let targetLen = 0.82;
                        const w = window.WEAPONS && window.WEAPONS[entry.itemId];
                        if (w && w.type === 'SECONDARY') targetLen = 0.28;
                        else if (w && w.type === 'MELEE') targetLen = 0.35;
                        else if (entry.itemId === 'm249' || entry.itemId === 'bar' || entry.itemId === 'barrett' || entry.itemId === 'AWP') targetLen = 0.98;
                        else if (entry.itemId === 'rpg') targetLen = 1.05;
                        model.scale.multiplyScalar(targetLen / maxDim);
                        const b1 = new THREE.Box3().setFromObject(model);
                        const center = b1.getCenter(new THREE.Vector3());
                        model.position.sub(center);
                        model.rotation.z = Math.PI * 0.04;
                        for (let c = entry.group.children.length - 1; c >= 0; c--) {
                            const child = entry.group.children[c];
                            if (child.geometry && child.geometry.type === 'RingGeometry') continue;
                            entry.group.remove(child);
                        }
                        entry.group.add(model);
                        entry.group.userData.isGlbWeapon = true;
                        entry.group.userData.needsXRaySync = true;
                        delete entry.group.userData.needsGlbUpgrade;
                        entry.group.updateMatrix();
                        entry.group.updateMatrixWorld(true);
                        if (S.lootVision) {
                            applyMeshXRayGroup(entry.group, RC[entry.rarity] || 0x38bdf8, true);
                        }
                        S.pendingWeaponUpgrades.splice(u, 1);
                    }
                }
            }
        }

        updateCast(b);
        updateBoost(b, step);
        if (!warnedNoPlayer && !ensurePlayer(b)) { warnedNoPlayer = true; }
    }

    function applyToGame(br) {
        const b = br || S.br;
        if (!b) return;
        ensurePlayer(b);

        // 1. Ammo reserve readout for the current weapon (HUD churn avoided).
        try {
            const slots = window.spawnedSlots;
            const a = window.activeSlot;
            const key = window.currentWeaponKey;
            if (slots && a && slots[a] && key && slots[a].key === key) {
                const w = window.WEAPONS && window.WEAPONS[key];
                if (w && w.type !== 'MELEE') {
                    const reserve = getReserveForWeapon(b, key);
                    if (S.lastReserveKey !== key || S.lastReserve !== reserve) {
                        S.lastReserveKey = key;
                        S.lastReserve = reserve;
                        if (typeof window.ammoReserve !== 'number' || window.ammoReserve !== reserve) {
                            try { window.ammoReserve = reserve; } catch (e) { /* ignore */ }
                        }
                        if (slots[a].reserve !== reserve) slots[a].reserve = reserve;
                        refreshAmmoHud();
                    }
                }
            }
        } catch (e) { /* ignore */ }

        // 2. Throwables / rockets mirror (and detect host-game consumption).
        syncUtilityMirror(b);
    }

    /* ------------------------------------------------------------------ */
    /* Public API                                                          */
    /* ------------------------------------------------------------------ */
    const BRLoot = {
        version: 'br_v2-loot-1.1',

        init: init,
        onMatchStart: onMatchStart,
        onMatchEnd: onMatchEnd,

        update: update,
        applyToGame: applyToGame,

        getNearbyLoot: getNearbyLoot,
        pickup: pickup,
        botPickup: botPickup,

        addItem: function (br, itemId, n) { return addItemInternal(br || S.br, itemId, n); },
        removeItem: function (br, itemId, n) { return removeItemInternal(br || S.br, itemId, n); },
        dropItem: function (br, itemId, n) { return dropItem(br || S.br, itemId, n); },
        dropWeaponSlot: function (br, slotName) { return dropWeaponSlot(br || S.br, slotName); },
        unequipArmor: function (br, armorType) { return unequipArmor(br || S.br, armorType); },
        detachAttachment: function (br, weaponKey, part, dropToGround) { return detachAttachment(br || S.br, weaponKey, part, dropToGround); },
        isAttachment: function (id) { const def = CAT[id] || resolveDef(id); return !!(def && (def.type === 'attachment' || def.attachPart)); },
        getAttItemId: function (part, attKey) { return S.attByPartKey[part + '|' + attKey] || null; },

        getInventoryVM: getInventoryVM,

        equipWeaponFromLoot: function (br, weaponKey, targetSlot) { return equipWeaponFromLoot(br || S.br, weaponKey, targetSlot); },
        equipWeaponToSlot: function (br, weaponKey, targetSlot) { return equipWeaponFromLoot(br || S.br, weaponKey, targetSlot); },
        swapWeaponSlots: function (br) { return swapWeaponSlots(br || S.br); },
        pickup: function (br, ref, targetSlot) { return pickup(br || S.br, ref, targetSlot); },

        useMedical: function (br, itemId) { return useMedical(br || S.br, itemId); },
        interruptCast: interruptCast,
        getCastInfo: getCastInfo,

        createDeathCrate: createDeathCrate,
        lootDeathCrate: lootDeathCrate,
        openCrate: openCrate,
        closeCrate: closeCrate,
        getOpenCrate: getOpenCrate,
        removeCrate: removeCrate,

        getReserveForWeapon: getReserveForWeapon,
        consumeAmmo: consumeAmmo,

        getAttachmentsFor: getAttachmentsFor,
        attach: function (br, itemId, targetWeaponKey) { return attachItem(br || S.br, itemId, targetWeaponKey); },
        attachItem: function (br, itemId, targetWeaponKey) { return attachItem(br || S.br, itemId, targetWeaponKey); },
        attachFromLoot: function (br, ref, targetWeaponKey) { return attachFromLoot(br || S.br, ref, targetWeaponKey); },
        swapAttachments: function (br, wepKeyA, wepKeyB, partA, partB) { return swapAttachments(br || S.br, wepKeyA, wepKeyB, partA, partB); },

        // Convenience helpers used by core / airdrops / bots / QA.
        grantAirdropItem: function (br, itemId, count) {
            const b = br || S.br;
            const def = resolveDef(itemId);
            if (!def) return { ok: false, equipped: false, name: itemId };
            const r = addItemInternal(b, itemId, count || 1);
            return { ok: !!r.ok, equipped: !!r.equipped, name: def.name || itemId, added: r.added || 0, reason: r.reason || '' };
        },
        spawnWorldLoot: function (br, spec) {
            const b = br || S.br;
            if (!b || !spec) return null;
            return spawnWorldItem(b, {
                itemId: spec.id || spec.itemId,
                count: spec.count,
                pos: spec.pos || dropPosition(b),
                name: spec.name
            });
        },
        spawnLootAt: function (pos, spec) {
            const b = S.br || window.BR;
            if (!b || !spec) return null;
            return spawnWorldItem(b, {
                itemId: spec.id || spec.itemId,
                count: spec.count,
                pos: pos,
                name: spec.name
            });
        },
        addWorldLoot: function (spec) {
            const b = S.br || window.BR;
            if (!b || !spec) return null;
            return spawnWorldItem(b, {
                itemId: spec.id || spec.itemId,
                count: spec.count,
                pos: spec.pos || dropPosition(b),
                name: spec.name
            });
        },
        clearAllLoot: function (br) { clearAllLoot(br || S.br); },
        getTotalItemCount: function (br) {
            const b = br || S.br;
            if (!b || !b.loot) return 0;
            return (b.loot.items ? b.loot.items.length : 0);
        },
        getWeightCapacity: function (br) {
            const b = br || S.br;
            const p = b && ensurePlayer(b);
            return p ? p.capacity : CAPACITY_BY_LEVEL[0];
        },
        // Small read helpers for bots / UI.
        findNearestLoot: function (br, pos, maxDist) {
            const b = br || S.br;
            if (!b || !pos) return null;
            const items = ensureLoot(b).items;
            const lim = (maxDist || 10) * (maxDist || 10);
            let best = null, bestD = lim;
            for (let i = 0; i < items.length; i++) {
                const it = items[i];
                const dx = it.pos.x - pos.x, dz = it.pos.z - pos.z;
                const d = dx * dx + dz * dz;
                if (d < bestD) { bestD = d; best = it; }
            }
            return best;
        },
        getStats: function () { return Object.assign({}, S.stats); },
        // QA/perf helper: visible pickup mesh counts + scene cost estimate.
        drawStats: function () {
            const total = (S.br && S.br.loot && S.br.loot.items ? S.br.loot.items.length : 0);
            return {
                total: total,
                visible: S.visibleCount,
                animated: S.draw.animated,
                rings: S.draw.ringCount,
                lodRadius: LOD_DIST,
                animRadius: Math.sqrt(ANIM_DIST_SQ),
                lodUpdates: S.draw.lodUpdates,
                meshBudget: total + S.draw.ringCount,
                interiorItems: S.stats.interiorItems || 0,
                interiorClusters: S.stats.interiorClusters || 0,
                interiorPoints: S.interior.points.length,
                interiorDoors: S.interior.stats.doors || 0,
                clusters: S.stats.clusters || 0
            };
        },
        getInteriorStats: function () {
            return Object.assign({ points: S.interior.points.length, key: S.interior.key }, S.interior.stats);
        },
        toggleLootVision: toggleLootVision,
        setLootVision: setLootVision,
        isLootVision: function () { return !!S.lootVision; },
        _debug: { state: S, floorAt: floorAt, spawnClusterPlan: planWorldLoot, drawStats: null }
    };

    window.BRLoot = BRLoot;
    BRLoot._debug.drawStats = BRLoot.drawStats;

    // Register at parse time too when the core already exists (it normally loads
    // after this file, so this is just defensive).
    try {
        if (window.BR && typeof window.BR.registerModule === 'function') window.BR.registerModule('loot', BRLoot);
    } catch (e) { /* ignore */ }
})();
