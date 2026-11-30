/* ============================================================================
   utilitiesFX.js — Tactical utilities presentation layer (visual + audio)
   ----------------------------------------------------------------------------
   Owner: "FX" teammate. Public API is FROZEN by _tools/UTILITY_CONTRACT.md §3.
   Classic script (no build step). Runs BEFORE game.js, so it must not touch
   game globals at load time; it reads them at call time with typeof guards:
   scene, camera, renderer, audioCtx, masterGain, gameSettings, collidableObjects.

   MODEL HOOK — user will supply real models later:
     models/utilities/manifest.json
       { "grenade": "grenade.glb", "smoke": "smoke.glb", "molotov": "molotov.glb",
         "flashbang": "flashbang.glb", "medkit": "medkit.glb",
         "syringe": "syringe.glb", "golden_apple": "golden_apple.glb",
         "ammobox": "ammobox.glb", "rpg": "rpg.glb" }
     Keys are utility ids, values are GLB file names inside models/utilities/.
     Any key may be omitted (procedural fallback). Missing manifest / 404 /
     load error = silent procedural fallback (no console errors, no rejected
     promise). UX.preloadUtilityModels() fetches the manifest and preloads the
     GLBs; UX.buildUtilityMesh(id) returns a normalised clone of the loaded
     model (origin at item centre, ~0.2-0.6 m across), or a high-quality
     procedural mesh when no model is available. GLTFLoader + DRACOLoader are
     used when present.

   VISUALS
     - Procedural canvas particle atlases (additive + normal blend) generated
       once: soft smoke puffs, billowing puff, flames, fireball, spark streaks,
       glow, embers, flare star, shockwave ring, dust, debris, splinters,
       glass shards, heal cross.
     - Pooled instanced-billboard particle system: 2 draw calls for ALL
       particles, hard cap 900 sprites, auto quality scaling, zero per-frame
       allocations in the simulation loop.
     - Explosions: flash core, fireball, airborne + ground shockwave rings,
       spark streaks, debris, lingering smoke, dynamic light, camera shake.
     - Smoke volumes: billowing ground-hugging puffs, grow-in/fade-out,
       gameplay-friendly handle semantics.
     - Fire pools: scorch decal, animated flames, embers, smoke, flickering
       light; scorch lingers after the fire gameplay volume ends.
     - Flashbang, surface impact puffs, throw/rocket trails, golden/adrenaline
       auras, heal burst, ammo crate beacon, extract dust.

   AUDIO
     - Layered procedural Web Audio synthesis for every required sound name
       (see AUDIO_NAMES below), master compressor, distance attenuation,
       stereo pan, low-pass distance muffling, randomized pitch, attack ramps
       (click-free), node cleanup, <=8 one-shot voices + <=3 loops, cached
       noise buffers.

   ROBUSTNESS
     - Every entry point is try/catch-guarded: presentation must never break
       gameplay. UX.init/update/reset/consumeShake/getStat are cheap.
     - UX.reset() disposes every live effect, particle, decal and audio node;
       UX.getStat() returns {live:0, particles:0, volumes:0} after effects end.
   ============================================================================ */
(function () {
    'use strict';

    const VERSION = '2.0.0';

    const UTIL_IDS = ['grenade', 'smoke', 'molotov', 'flashbang', 'medkit', 'syringe', 'golden_apple', 'ammobox', 'jumppad', 'rpg'];
    const MODEL_MANIFEST_URL = 'models/utilities/manifest.json';
    const MODEL_DIR = 'models/utilities/';

    /* Utility model target sizes (max dimension, metres). */
    const MODEL_SIZE = {
        grenade: 0.20, smoke: 0.24, molotov: 0.27, flashbang: 0.22,
        medkit: 0.36, syringe: 0.30, golden_apple: 0.25, ammobox: 0.38, jumppad: 0.38, rpg: 0.64
    };

    /* ------------------------------------------------------------------ */
    /* Quality profiles (hard caps from contract §6)                       */
    /* ------------------------------------------------------------------ */
    const QUALITY_PROFILES = {
        low: {
            particles: 550, smoke: 4, fire: 3, explosions: 3, decals: 12,
            smokeInitial: 80, smokeRate: 0.035, smokePuffSize: 1.85,
            explosionScale: 0.62, auraRate: 0.11, maxTrails: 3
        },
        medium: {
            particles: 850, smoke: 6, fire: 4, explosions: 4, decals: 18,
            smokeInitial: 110, smokeRate: 0.025, smokePuffSize: 2.1,
            explosionScale: 0.82, auraRate: 0.09, maxTrails: 4
        },
        high: {
            particles: 1100, smoke: 6, fire: 4, explosions: 4, decals: 20,
            smokeInitial: 140, smokeRate: 0.018, smokePuffSize: 2.3,
            explosionScale: 1.0, auraRate: 0.08, maxTrails: 4
        }
    };

    let qualityMode = 'auto';
    let quality = 'high';
    let prof = QUALITY_PROFILES.high;

    /* ------------------------------------------------------------------ */
    /* Module state                                                        */
    /* ------------------------------------------------------------------ */
    let scene = null;
    let camera = null;
    let renderer = null;
    let initialized = false;
    let attachedScene = null;

    const live = [];                       // active effect records
    let smokeCount = 0, fireCount = 0, explosionCount = 0;
    let auraCount = 0, trailCount = 0;
    let shakeAccum = 0;

    let _perfAccum = 0, _perfFrames = 0, _perfTimer = 0, _upgradeTimer = 0;

    const MAX_PARTICLES = 1200; // baseline 900 capacity pool
    const pPool = [];
    const pFree = [];
    const pActive = [];

    const TEX = { add: null, normal: null, scorch: null, ring: null };
    const CELL_U = [], CELL_V = [];        // per-cell UV offsets (both atlases)
    const NCELL_U = [], NCELL_V = [];

    const addBatch = { mesh: null, geo: null, mat: null, count: 0 };
    const nrmBatch = { mesh: null, geo: null, mat: null, count: 0 };

    const lightPool = [];

    /* Scratch objects — never allocate in per-frame paths. */
    const _v1 = new THREE.Vector3();
    const _v2 = new THREE.Vector3();
    const _v3 = new THREE.Vector3();
    const _camPos = new THREE.Vector3();
    const _right = new THREE.Vector3();
    const _up = new THREE.Vector3(0, 1, 0);
    const _q1 = new THREE.Quaternion();
    const _m1 = new THREE.Matrix4();

    /* ------------------------------------------------------------------ */
    /* Small maths helpers                                                 */
    /* ------------------------------------------------------------------ */
    function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
    function clampN(v, a, b) { return v < a ? a : (v > b ? b : v); }
    function lerpN(a, b, t) { return a + (b - a) * t; }
    function randR(a, b) { return a + Math.random() * (b - a); }
    function randS() { return Math.random() * 2 - 1; }

    /* ------------------------------------------------------------------ */
    /* PROCDURAL CANVAS TEXTURES                                          */
    /* ------------------------------------------------------------------ */
    /* Atlas layout: 4x4 cells of 128px on a 512px canvas. Additive atlas
       holds luminous sprites; normal atlas holds matte smoke/dust/debris.
       Cell indices are exposed as CELL.* / NCELL.* below. */
    const CELL = {
        glow: 0, flame: 1, fireball: 2, spark: 3, dot: 4, ember: 5,
        star: 6, ring: 7, wisp: 8, gold: 9, cyan: 10, flash: 11,
        softGlow: 12, ringSoft: 13, spark2: 14, hot: 15
    };
    const NCELL = {
        puff: 0, billow: 1, dust: 2, debris: 3, splinter: 4, glass: 5,
        heal: 6, chip: 7, dirt: 8, wisp: 9, puffTiny: 10, dot: 11,
        puffDark: 12, sparkDust: 13, splat: 14, emberDust: 15
    };

    function _rgba(r, g, b, a) {
        return 'rgba(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ',' + a + ')';
    }

    function _radial(ctx, x, y, r, stops) {
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        for (let i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
        return g;
    }

    function _blob(ctx, x, y, r, alpha) {
        const g = _radial(ctx, x, y, r, [
            [0, _rgba(255, 255, 255, Math.min(1, alpha * 1.0))],
            [0.52, _rgba(255, 255, 255, Math.min(1, alpha * 0.92))],
            [0.82, _rgba(255, 255, 255, alpha * 0.45)],
            [1, _rgba(255, 255, 255, 0)]
        ]);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
    }

    function _drawCell(ctx, canvasSize, cellIndex, fn) {
        const cell = canvasSize / 4;
        const cx = (cellIndex % 4) * cell;
        const cy = ((cellIndex / 4) | 0) * cell;
        ctx.save();
        ctx.beginPath();
        ctx.rect(cx, cy, cell, cell);
        ctx.clip();
        ctx.translate(cx, cy);
        fn(ctx, cell);
        ctx.restore();
    }

    /* --- additive atlas cells ---------------------------------------- */
    function dGlow(ctx, s) {
        const c = s / 2;
        ctx.fillStyle = _radial(ctx, c, c, s * 0.5, [
            [0, _rgba(255, 255, 255, 1)],
            [0.16, _rgba(255, 255, 255, 0.92)],
            [0.42, _rgba(255, 255, 255, 0.38)],
            [0.72, _rgba(255, 255, 255, 0.09)],
            [1, _rgba(255, 255, 255, 0)]
        ]);
        ctx.fillRect(0, 0, s, s);
    }

    function dSoftGlow(ctx, s) {
        const c = s / 2;
        ctx.fillStyle = _radial(ctx, c, c, s * 0.5, [
            [0, _rgba(255, 255, 255, 0.55)],
            [0.3, _rgba(255, 255, 255, 0.3)],
            [0.62, _rgba(255, 255, 255, 0.1)],
            [1, _rgba(255, 255, 255, 0)]
        ]);
        ctx.fillRect(0, 0, s, s);
    }

    function dFlame(ctx, s) {
        ctx.save();
        ctx.translate(s * 0.5, s * 0.52);

        // 1. Organic outer flame silhouette with multiple licking tendrils
        ctx.beginPath();
        ctx.moveTo(-s * 0.22, s * 0.40);
        ctx.bezierCurveTo(-s * 0.38, s * 0.18, -s * 0.32, -s * 0.05, -s * 0.18, -s * 0.16);
        ctx.bezierCurveTo(-s * 0.12, -s * 0.08, -s * 0.18, -s * 0.28, -s * 0.05, -s * 0.46);
        ctx.bezierCurveTo(-s * 0.01, -s * 0.48, s * 0.04, -s * 0.48, s * 0.07, -s * 0.42);
        ctx.bezierCurveTo(s * 0.14, -s * 0.32, s * 0.26, -s * 0.22, s * 0.22, -s * 0.08);
        ctx.bezierCurveTo(s * 0.35, s * 0.08, s * 0.30, s * 0.26, s * 0.20, s * 0.40);
        ctx.bezierCurveTo(s * 0.10, s * 0.45, -s * 0.10, s * 0.45, -s * 0.22, s * 0.40);
        ctx.closePath();

        // Fill with vertical multi-stop incandescent gradient
        const gOuter = ctx.createLinearGradient(0, -s * 0.48, 0, s * 0.45);
        gOuter.addColorStop(0, _rgba(255, 255, 255, 0));
        gOuter.addColorStop(0.12, _rgba(255, 235, 180, 0.45));
        gOuter.addColorStop(0.35, _rgba(255, 195, 120, 0.85));
        gOuter.addColorStop(0.65, _rgba(255, 150, 60, 0.95));
        gOuter.addColorStop(0.88, _rgba(255, 100, 20, 0.70));
        gOuter.addColorStop(1, _rgba(255, 50, 0, 0));
        ctx.fillStyle = gOuter;
        ctx.fill();

        // 2. High-intensity incandescent inner flame core
        ctx.beginPath();
        ctx.moveTo(-s * 0.11, s * 0.36);
        ctx.bezierCurveTo(-s * 0.18, s * 0.12, -s * 0.14, -s * 0.12, -s * 0.02, -s * 0.35);
        ctx.bezierCurveTo(0.0, -s * 0.38, s * 0.03, -s * 0.38, s * 0.05, -s * 0.32);
        ctx.bezierCurveTo(s * 0.10, -s * 0.14, s * 0.16, s * 0.10, s * 0.11, s * 0.36);
        ctx.closePath();
        const gCore = ctx.createLinearGradient(0, -s * 0.38, 0, s * 0.36);
        gCore.addColorStop(0, _rgba(255, 255, 255, 0));
        gCore.addColorStop(0.25, _rgba(255, 255, 250, 0.85));
        gCore.addColorStop(0.60, _rgba(255, 255, 220, 0.95));
        gCore.addColorStop(0.85, _rgba(255, 220, 140, 0.75));
        gCore.addColorStop(1, _rgba(255, 180, 50, 0));
        ctx.fillStyle = gCore;
        ctx.fill();

        // 3. Ultra-hot luminous combustion root at the base
        ctx.fillStyle = _radial(ctx, 0, s * 0.18, s * 0.22, [
            [0, _rgba(255, 255, 255, 1.0)],
            [0.35, _rgba(255, 255, 240, 0.85)],
            [0.65, _rgba(255, 220, 150, 0.45)],
            [1, _rgba(255, 150, 50, 0)]
        ]);
        ctx.fillRect(-s * 0.35, -s * 0.1, s * 0.7, s * 0.6);

        // 4. Subtle turbulence cutouts along tendril folds for organic wispy texture
        ctx.globalCompositeOperation = 'destination-out';
        _blob(ctx, -s * 0.16, -s * 0.02, s * 0.045, 0.55);
        _blob(ctx, s * 0.14, -s * 0.12, s * 0.040, 0.60);
        _blob(ctx, s * 0.08, s * 0.14, s * 0.035, 0.45);
        ctx.globalCompositeOperation = 'source-over';

        ctx.restore();
    }

    function dFireball(ctx, s) {
        const c = s / 2;
        ctx.fillStyle = _radial(ctx, c, c, s * 0.5, [
            [0, _rgba(255, 255, 255, 1)],
            [0.24, _rgba(255, 255, 255, 0.95)],
            [0.5, _rgba(255, 255, 255, 0.55)],
            [0.78, _rgba(255, 255, 255, 0.16)],
            [1, _rgba(255, 255, 255, 0)]
        ]);
        ctx.fillRect(0, 0, s, s);
        ctx.globalCompositeOperation = 'destination-out';
        for (let i = 0; i < 7; i++) {
            const a = Math.random() * Math.PI * 2;
            const d = randR(s * 0.18, s * 0.38);
            _blob(ctx, c + Math.cos(a) * d, c + Math.sin(a) * d, randR(s * 0.05, s * 0.12), 0.65);
        }
        ctx.globalCompositeOperation = 'source-over';
    }

    function dSpark(ctx, s) {
        const cy = s / 2;
        ctx.save();
        ctx.shadowColor = _rgba(255, 255, 255, 0.9);
        ctx.shadowBlur = s * 0.09;
        const g = ctx.createLinearGradient(s * 0.08, 0, s * 0.92, 0);
        g.addColorStop(0, _rgba(255, 255, 255, 0));
        g.addColorStop(0.28, _rgba(255, 255, 255, 0.5));
        g.addColorStop(0.5, _rgba(255, 255, 255, 1));
        g.addColorStop(0.72, _rgba(255, 255, 255, 0.5));
        g.addColorStop(1, _rgba(255, 255, 255, 0));
        ctx.strokeStyle = g;
        ctx.lineCap = 'round';
        ctx.lineWidth = s * 0.045;
        ctx.beginPath();
        ctx.moveTo(s * 0.08, cy);
        ctx.lineTo(s * 0.92, cy);
        ctx.stroke();
        ctx.lineWidth = s * 0.016;
        ctx.strokeStyle = _rgba(255, 255, 255, 1);
        ctx.beginPath();
        ctx.moveTo(s * 0.2, cy);
        ctx.lineTo(s * 0.8, cy);
        ctx.stroke();
        ctx.restore();
    }

    function dSpark2(ctx, s) {
        const cy = s / 2;
        ctx.save();
        ctx.translate(s / 2, cy);
        ctx.rotate(-0.5);
        ctx.shadowColor = _rgba(255, 255, 255, 0.8);
        ctx.shadowBlur = s * 0.08;
        const g = ctx.createLinearGradient(-s * 0.45, 0, s * 0.45, 0);
        g.addColorStop(0, _rgba(255, 255, 255, 0));
        g.addColorStop(0.5, _rgba(255, 255, 255, 1));
        g.addColorStop(1, _rgba(255, 255, 255, 0));
        ctx.strokeStyle = g;
        ctx.lineCap = 'round';
        ctx.lineWidth = s * 0.04;
        ctx.beginPath();
        ctx.moveTo(-s * 0.45, 0);
        ctx.lineTo(s * 0.45, 0);
        ctx.stroke();
        ctx.restore();
    }

    function dDot(ctx, s) {
        const c = s / 2;
        ctx.fillStyle = _radial(ctx, c, c, s * 0.18, [
            [0, _rgba(255, 255, 255, 1)],
            [0.4, _rgba(255, 255, 255, 0.85)],
            [0.72, _rgba(255, 255, 255, 0.22)],
            [1, _rgba(255, 255, 255, 0)]
        ]);
        ctx.fillRect(0, 0, s, s);
    }

    function dEmber(ctx, s) {
        const c = s / 2;
        ctx.fillStyle = _radial(ctx, c, c, s * 0.3, [
            [0, _rgba(255, 255, 255, 0.35)],
            [0.5, _rgba(255, 255, 255, 0.12)],
            [1, _rgba(255, 255, 255, 0)]
        ]);
        ctx.fillRect(0, 0, s, s);
        ctx.fillStyle = _radial(ctx, c, c, s * 0.075, [
            [0, _rgba(255, 255, 255, 1)],
            [0.55, _rgba(255, 255, 255, 0.8)],
            [1, _rgba(255, 255, 255, 0)]
        ]);
        ctx.fillRect(0, 0, s, s);
    }

    function dStar(ctx, s) {
        const c = s / 2;
        ctx.save();
        ctx.translate(c, c);
        ctx.shadowColor = _rgba(255, 255, 255, 0.95);
        ctx.shadowBlur = s * 0.07;
        for (let i = 0; i < 4; i++) {
            ctx.rotate(Math.PI / 2);
            const g = ctx.createLinearGradient(0, 0, 0, -s * 0.46);
            g.addColorStop(0, _rgba(255, 255, 255, 0.95));
            g.addColorStop(0.5, _rgba(255, 255, 255, 0.32));
            g.addColorStop(1, _rgba(255, 255, 255, 0));
            ctx.fillStyle = g;
            ctx.beginPath();
            ctx.moveTo(-s * 0.03, 0);
            ctx.lineTo(0, -s * 0.46);
            ctx.lineTo(s * 0.03, 0);
            ctx.closePath();
            ctx.fill();
        }
        ctx.fillStyle = _radial(ctx, 0, 0, s * 0.13, [
            [0, _rgba(255, 255, 255, 1)],
            [0.45, _rgba(255, 255, 255, 0.8)],
            [1, _rgba(255, 255, 255, 0)]
        ]);
        ctx.beginPath(); ctx.arc(0, 0, s * 0.13, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
    }

    function dRing(ctx, s, soft) {
        const c = s / 2;
        ctx.save();
        ctx.shadowColor = _rgba(255, 255, 255, 0.9);
        ctx.shadowBlur = s * 0.06;
        ctx.strokeStyle = _rgba(255, 255, 255, soft ? 0.65 : 0.95);
        ctx.lineWidth = s * (soft ? 0.055 : 0.03);
        ctx.beginPath();
        ctx.arc(c, c, s * 0.41, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
    }

    function dWisp(ctx, s) {
        ctx.save();
        for (let i = 0; i < 5; i++) {
            const x = s * (0.32 + 0.36 * Math.random());
            const y = s * (0.28 + 0.5 * (i / 5));
            _blob(ctx, x, y, s * randR(0.1, 0.2), 0.2);
        }
        ctx.restore();
    }

    function dGold(ctx, s) {
        const c = s / 2;
        ctx.save();
        ctx.shadowColor = _rgba(255, 250, 220, 0.9);
        ctx.shadowBlur = s * 0.05;
        for (let i = 0; i < 4; i++) {
            ctx.save();
            ctx.translate(c, c);
            ctx.rotate(i * Math.PI / 2 + Math.PI / 4);
            const g = ctx.createLinearGradient(0, 0, 0, -s * 0.3);
            g.addColorStop(0, _rgba(255, 252, 235, 0.95));
            g.addColorStop(1, _rgba(255, 250, 220, 0));
            ctx.fillStyle = g;
            ctx.beginPath(); ctx.moveTo(-s * 0.014, 0); ctx.lineTo(0, -s * 0.3); ctx.lineTo(s * 0.014, 0); ctx.fill();
            ctx.restore();
        }
        ctx.fillStyle = _radial(ctx, c, c, s * 0.11, [
            [0, _rgba(255, 253, 240, 1)],
            [0.5, _rgba(255, 248, 205, 0.85)],
            [1, _rgba(255, 244, 180, 0)]
        ]);
        ctx.fillRect(0, 0, s, s);
        ctx.restore();
    }

    function dCyan(ctx, s) {
        const c = s / 2;
        ctx.save();
        ctx.shadowColor = _rgba(200, 255, 255, 0.9);
        ctx.shadowBlur = s * 0.06;
        const g = ctx.createLinearGradient(0, c - s * 0.3, 0, c + s * 0.3);
        g.addColorStop(0, _rgba(235, 255, 255, 0));
        g.addColorStop(0.5, _rgba(235, 255, 255, 0.9));
        g.addColorStop(1, _rgba(235, 255, 255, 0));
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.ellipse(c, c, s * 0.06, s * 0.32, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = _radial(ctx, c, c, s * 0.1, [
            [0, _rgba(240, 255, 255, 1)],
            [0.5, _rgba(220, 255, 255, 0.6)],
            [1, _rgba(210, 250, 255, 0)]
        ]);
        ctx.fillRect(0, 0, s, s);
        ctx.restore();
    }

    function dFlash(ctx, s) {
        const c = s / 2;
        ctx.fillStyle = _radial(ctx, c, c, s * 0.5, [
            [0, _rgba(255, 255, 255, 1)],
            [0.18, _rgba(255, 255, 255, 1)],
            [0.38, _rgba(255, 255, 255, 0.62)],
            [0.66, _rgba(255, 255, 255, 0.16)],
            [1, _rgba(255, 255, 255, 0)]
        ]);
        ctx.fillRect(0, 0, s, s);
        ctx.save();
        ctx.translate(c, c);
        ctx.shadowColor = _rgba(255, 255, 255, 1);
        ctx.shadowBlur = s * 0.1;
        ctx.strokeStyle = _rgba(255, 255, 255, 0.9);
        ctx.lineWidth = s * 0.02;
        for (let i = 0; i < 6; i++) {
            ctx.rotate(Math.PI / 3);
            ctx.beginPath();
            ctx.moveTo(0, s * 0.1);
            ctx.lineTo(0, s * 0.48);
            ctx.stroke();
        }
        ctx.restore();
    }

    function dHot(ctx, s) {
        const c = s / 2;
        ctx.fillStyle = _radial(ctx, c, c, s * 0.44, [
            [0, _rgba(255, 255, 255, 1)],
            [0.3, _rgba(255, 255, 255, 0.9)],
            [0.62, _rgba(255, 255, 255, 0.3)],
            [1, _rgba(255, 255, 255, 0)]
        ]);
        ctx.fillRect(0, 0, s, s);
    }

    /* --- normal-blend atlas cells ------------------------------------ */
    function dPuff(ctx, s, lobes, spread, alpha, ragged) {
        const c = s / 2;
        for (let i = 0; i < lobes; i++) {
            const a = (i / lobes) * Math.PI * 2 + Math.random() * 0.7;
            const d = randR(0, s * spread);
            _blob(ctx, c + Math.cos(a) * d, c + Math.sin(a) * d, randR(s * 0.14, s * 0.28), alpha);
        }
        _blob(ctx, c, c, s * randR(0.24, 0.32), Math.min(1, alpha * 1.15));
        if (ragged) {
            ctx.globalCompositeOperation = 'destination-out';
            for (let i = 0; i < 4; i++) {
                const a = Math.random() * Math.PI * 2;
                const d = randR(s * 0.18, s * 0.34);
                _blob(ctx, c + Math.cos(a) * d, c + Math.sin(a) * d, randR(s * 0.03, s * 0.06), 0.35);
            }
            ctx.globalCompositeOperation = 'source-over';
        }
    }

    function dPuffDark(ctx, s) {
        const c = s / 2;
        for (let i = 0; i < 8; i++) {
            const a = Math.random() * Math.PI * 2;
            const d = randR(0, s * 0.26);
            _blob(ctx, c + Math.cos(a) * d, c + Math.sin(a) * d, randR(s * 0.16, s * 0.27), 0.3);
        }
    }

    function dDebris(ctx, s) {
        const c = s / 2;
        ctx.save();
        ctx.translate(c, c);
        ctx.rotate(Math.random() * Math.PI * 2);
        const pts = 6 + (Math.random() * 3 | 0);
        ctx.beginPath();
        for (let i = 0; i < pts; i++) {
            const a = (i / pts) * Math.PI * 2;
            const r = s * randR(0.16, 0.3);
            const x = Math.cos(a) * r, y = Math.sin(a) * r * 0.8;
            if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
        }
        ctx.closePath();
        const g = ctx.createLinearGradient(-s * 0.2, -s * 0.2, s * 0.2, s * 0.2);
        g.addColorStop(0, _rgba(205, 205, 205, 1));
        g.addColorStop(0.55, _rgba(120, 120, 120, 1));
        g.addColorStop(1, _rgba(55, 55, 55, 1));
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = _rgba(235, 235, 235, 0.75);
        ctx.lineWidth = s * 0.012;
        ctx.stroke();
        ctx.restore();
    }

    function dSplinter(ctx, s) {
        const c = s / 2;
        ctx.save();
        ctx.translate(c, c);
        ctx.rotate(Math.random() * Math.PI * 2);
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.34);
        ctx.lineTo(s * 0.055, s * 0.16);
        ctx.lineTo(0, s * 0.34);
        ctx.lineTo(-s * 0.05, s * 0.1);
        ctx.closePath();
        const g = ctx.createLinearGradient(-s * 0.06, 0, s * 0.06, 0);
        g.addColorStop(0, _rgba(220, 210, 190, 1));
        g.addColorStop(0.5, _rgba(160, 140, 110, 1));
        g.addColorStop(1, _rgba(90, 72, 50, 1));
        ctx.fillStyle = g;
        ctx.fill();
        ctx.restore();
    }

    function dGlass(ctx, s) {
        const c = s / 2;
        ctx.save();
        ctx.translate(c, c);
        ctx.rotate(Math.random() * Math.PI * 2);
        ctx.beginPath();
        ctx.moveTo(-s * 0.22, -s * 0.18);
        ctx.lineTo(s * 0.24, -s * 0.05);
        ctx.lineTo(s * 0.05, s * 0.24);
        ctx.closePath();
        const g = ctx.createLinearGradient(-s * 0.2, -s * 0.2, s * 0.2, s * 0.2);
        g.addColorStop(0, _rgba(240, 255, 255, 0.85));
        g.addColorStop(0.5, _rgba(190, 225, 235, 0.45));
        g.addColorStop(1, _rgba(255, 255, 255, 0.9));
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = _rgba(255, 255, 255, 0.95);
        ctx.lineWidth = s * 0.012;
        ctx.stroke();
        ctx.restore();
    }

    function dHealCross(ctx, s) {
        const c = s / 2;
        ctx.save();
        ctx.shadowColor = _rgba(220, 255, 235, 0.95);
        ctx.shadowBlur = s * 0.08;
        ctx.fillStyle = _rgba(245, 255, 250, 0.98);
        const w = s * 0.13, h = s * 0.42;
        ctx.beginPath();
        if (ctx.roundRect) { ctx.roundRect(c - w / 2, c - h / 2, w, h, w * 0.35); } else { ctx.rect(c - w / 2, c - h / 2, w, h); }
        ctx.fill();
        ctx.beginPath();
        if (ctx.roundRect) { ctx.roundRect(c - h / 2, c - w / 2, h, w, w * 0.35); } else { ctx.rect(c - h / 2, c - w / 2, h, w); }
        ctx.fill();
        ctx.restore();
    }

    function dChip(ctx, s) {
        const c = s / 2;
        ctx.save();
        ctx.translate(c, c);
        ctx.rotate(Math.random() * Math.PI * 2);
        ctx.beginPath();
        ctx.moveTo(-s * 0.14, 0);
        ctx.lineTo(-s * 0.03, -s * 0.1);
        ctx.lineTo(s * 0.13, -s * 0.02);
        ctx.lineTo(s * 0.04, s * 0.11);
        ctx.closePath();
        const g = ctx.createLinearGradient(-s * 0.1, -s * 0.1, s * 0.1, s * 0.1);
        g.addColorStop(0, _rgba(210, 205, 195, 1));
        g.addColorStop(1, _rgba(95, 90, 82, 1));
        ctx.fillStyle = g;
        ctx.fill();
        ctx.restore();
    }

    function buildTextures() {
        if (typeof document === 'undefined') return;
        const S = 512;
        const addCv = document.createElement('canvas');
        addCv.width = addCv.height = S;
        const ac = addCv.getContext('2d');
        const nrmCv = document.createElement('canvas');
        nrmCv.width = nrmCv.height = S;
        const nc = nrmCv.getContext('2d');

        _drawCell(ac, S, CELL.glow, dGlow);
        _drawCell(ac, S, CELL.softGlow, dSoftGlow);
        _drawCell(ac, S, CELL.flame, dFlame);
        _drawCell(ac, S, CELL.fireball, dFireball);
        _drawCell(ac, S, CELL.spark, dSpark);
        _drawCell(ac, S, CELL.spark2, dSpark2);
        _drawCell(ac, S, CELL.dot, dDot);
        _drawCell(ac, S, CELL.ember, dEmber);
        _drawCell(ac, S, CELL.star, dStar);
        _drawCell(ac, S, CELL.ring, function (c, s) { dRing(c, s, false); });
        _drawCell(ac, S, CELL.ringSoft, function (c, s) { dRing(c, s, true); });
        _drawCell(ac, S, CELL.wisp, dWisp);
        _drawCell(ac, S, CELL.gold, dGold);
        _drawCell(ac, S, CELL.cyan, dCyan);
        _drawCell(ac, S, CELL.flash, dFlash);
        _drawCell(ac, S, CELL.hot, dHot);

        _drawCell(nc, S, NCELL.puff, function (c, s) { dPuff(c, s, 16, 0.24, 0.90, false); });
        _drawCell(nc, S, NCELL.billow, function (c, s) { dPuff(c, s, 20, 0.30, 0.95, true); });
        _drawCell(nc, S, NCELL.dust, function (c, s) { dPuff(c, s, 8, 0.22, 0.2, false); });
        _drawCell(nc, S, NCELL.debris, dDebris);
        _drawCell(nc, S, NCELL.splinter, dSplinter);
        _drawCell(nc, S, NCELL.glass, dGlass);
        _drawCell(nc, S, NCELL.heal, dHealCross);
        _drawCell(nc, S, NCELL.chip, dChip);
        _drawCell(nc, S, NCELL.dirt, function (c, s) { dPuff(c, s, 7, 0.17, 0.34, false); });
        _drawCell(nc, S, NCELL.wisp, function (c, s) { dPuff(c, s, 6, 0.14, 0.22, false); });
        _drawCell(nc, S, NCELL.puffTiny, function (c, s) { dPuff(c, s, 5, 0.1, 0.3, false); });
        _drawCell(nc, S, NCELL.puffDark, dPuffDark);
        _drawCell(nc, S, NCELL.splat, function (c, s) { dPuff(c, s, 12, 0.3, 0.18, true); });
        _drawCell(nc, S, NCELL.emberDust, function (c, s) { dPuff(c, s, 6, 0.14, 0.28, false); });

        const addTex = new THREE.CanvasTexture(addCv);
        addTex.magFilter = THREE.LinearFilter;
        addTex.minFilter = THREE.LinearFilter;
        addTex.generateMipmaps = false;
        addTex.needsUpdate = true;
        TEX.add = addTex;

        const nrmTex = new THREE.CanvasTexture(nrmCv);
        nrmTex.magFilter = THREE.LinearFilter;
        nrmTex.minFilter = THREE.LinearFilter;
        nrmTex.generateMipmaps = false;
        nrmTex.needsUpdate = true;
        TEX.normal = nrmTex;

        // Per-cell UV offsets. CanvasTexture has flipY=true => canvas row 0 maps
        // to UV v=1..0.75, so cell v offset = 1 - (row+1)*0.25.
        for (let i = 0; i < 16; i++) {
            const col = i % 4, row = (i / 4) | 0;
            CELL_U[i] = col * 0.25;
            CELL_V[i] = 1 - (row + 1) * 0.25;
            NCELL_U[i] = CELL_U[i];
            NCELL_V[i] = CELL_V[i];
        }

        buildScorchTexture();
        buildRingTexture();
    }

    /* Soft-edged shockwave ring texture (used flat on the ground). */
    function buildRingTexture() {
        if (typeof document === 'undefined') return;
        const S = 256;
        const cv = document.createElement('canvas');
        cv.width = cv.height = S;
        const c = cv.getContext('2d');
        const cx = S / 2, cy = S / 2;
        c.fillStyle = _radial(c, cx, cy, S / 2, [
            [0, _rgba(255, 255, 255, 0)],
            [0.62, _rgba(255, 255, 255, 0)],
            [0.7, _rgba(255, 255, 255, 0.05)],
            [0.75, _rgba(255, 255, 255, 0.32)],
            [0.8, _rgba(255, 255, 255, 0.62)],
            [0.845, _rgba(255, 255, 255, 0.7)],
            [0.88, _rgba(255, 255, 255, 0.26)],
            [0.93, _rgba(255, 255, 255, 0.03)],
            [1, _rgba(255, 255, 255, 0)]
        ]);
        c.fillRect(0, 0, S, S);
        const tex = new THREE.CanvasTexture(cv);
        tex.magFilter = THREE.LinearFilter;
        tex.minFilter = THREE.LinearFilter;
        tex.generateMipmaps = false;
        tex.needsUpdate = true;
        TEX.ring = tex;
    }

    function buildScorchTexture() {
        if (typeof document === 'undefined') return;
        const S = 256;
        const cv = document.createElement('canvas');
        cv.width = cv.height = S;
        const c = cv.getContext('2d');
        const cx = S / 2, cy = S / 2;
        c.fillStyle = _radial(c, cx, cy, S * 0.5, [
            [0, 'rgba(8,8,9,0.92)'],
            [0.42, 'rgba(12,12,14,0.86)'],
            [0.7, 'rgba(18,18,20,0.5)'],
            [0.9, 'rgba(24,24,26,0.12)'],
            [1, 'rgba(30,30,32,0)']
        ]);
        c.fillRect(0, 0, S, S);
        // Ragged burnt edge.
        for (let i = 0; i < 46; i++) {
            const a = Math.random() * Math.PI * 2;
            const d = randR(S * 0.28, S * 0.49);
            const r = randR(S * 0.02, S * 0.075);
            c.fillStyle = 'rgba(10,10,12,' + randR(0.08, 0.3).toFixed(3) + ')';
            c.beginPath();
            c.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r, 0, Math.PI * 2);
            c.fill();
        }
        // Ash speckles + a couple of scorched spokes.
        for (let i = 0; i < 60; i++) {
            const a = Math.random() * Math.PI * 2;
            const d = Math.sqrt(Math.random()) * S * 0.44;
            c.fillStyle = Math.random() < 0.5 ? 'rgba(45,45,48,' + randR(0.06, 0.2).toFixed(3) + ')' : 'rgba(0,0,0,' + randR(0.1, 0.4).toFixed(3) + ')';
            c.beginPath();
            c.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, randR(0.6, 2.4), 0, Math.PI * 2);
            c.fill();
        }
        const tex = new THREE.CanvasTexture(cv);
        tex.magFilter = THREE.LinearFilter;
        tex.minFilter = THREE.LinearFilter;
        tex.generateMipmaps = false;
        tex.needsUpdate = true;
        TEX.scorch = tex;
    }

    /* ------------------------------------------------------------------ */
    /* INSTANCED SPRITE BATCHES                                            */
    /* ------------------------------------------------------------------ */
    const PARTICLE_VERT = [
        'attribute vec3 aPos;',
        'attribute vec2 aSize;',
        'attribute float aRot;',
        'attribute vec3 aColor;',
        'attribute float aAlpha;',
        'attribute vec2 aCell;',
        'uniform vec2 uCellSize;',
        'varying vec2 vUv;',
        'varying vec3 vColor;',
        'varying float vAlpha;',
        'void main() {',
        '  vec4 mv = modelViewMatrix * vec4(aPos, 1.0);',
        '  float cs = cos(aRot);',
        '  float sn = sin(aRot);',
        '  vec2 q = position.xy * aSize;',
        '  mv.xy += vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs);',
        '  gl_Position = projectionMatrix * mv;',
        '  vUv = uv * uCellSize + aCell;',
        '  vColor = aColor;',
        '  vAlpha = aAlpha;',
        '}'
    ].join('\n');

    const PARTICLE_FRAG = [
        'uniform sampler2D uMap;',
        'varying vec2 vUv;',
        'varying vec3 vColor;',
        'varying float vAlpha;',
        'void main() {',
        '  vec4 t = texture2D(uMap, vUv);',
        '  float a = t.a * vAlpha;',
        '  if (a < 0.003) discard;',
        '  gl_FragColor = vec4(vColor * t.rgb, a);',
        '}'
    ].join('\n');

    function makeBatch(atlas, additive) {
        const geo = new THREE.InstancedBufferGeometry();
        const corners = new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]);
        const uvs = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]);
        geo.setAttribute('position', new THREE.BufferAttribute(corners, 3));
        geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
        geo.setIndex([0, 1, 2, 0, 2, 3]);

        const posArr = new Float32Array(MAX_PARTICLES * 3);
        const sizeArr = new Float32Array(MAX_PARTICLES * 2);
        const rotArr = new Float32Array(MAX_PARTICLES);
        const colArr = new Float32Array(MAX_PARTICLES * 3);
        const alphaArr = new Float32Array(MAX_PARTICLES);
        const cellArr = new Float32Array(MAX_PARTICLES * 2);

        const aPos = new THREE.InstancedBufferAttribute(posArr, 3).setUsage(THREE.DynamicDrawUsage);
        const aSize = new THREE.InstancedBufferAttribute(sizeArr, 2).setUsage(THREE.DynamicDrawUsage);
        const aRot = new THREE.InstancedBufferAttribute(rotArr, 1).setUsage(THREE.DynamicDrawUsage);
        const aColor = new THREE.InstancedBufferAttribute(colArr, 3).setUsage(THREE.DynamicDrawUsage);
        const aAlpha = new THREE.InstancedBufferAttribute(alphaArr, 1).setUsage(THREE.DynamicDrawUsage);
        const aCell = new THREE.InstancedBufferAttribute(cellArr, 2).setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute('aPos', aPos);
        geo.setAttribute('aSize', aSize);
        geo.setAttribute('aRot', aRot);
        geo.setAttribute('aColor', aColor);
        geo.setAttribute('aAlpha', aAlpha);
        geo.setAttribute('aCell', aCell);
        geo.instanceCount = 0;

        const mat = new THREE.ShaderMaterial({
            uniforms: {
                uMap: { value: atlas },
                uCellSize: { value: new THREE.Vector2(0.25, 0.25) }
            },
            vertexShader: PARTICLE_VERT,
            fragmentShader: PARTICLE_FRAG,
            transparent: true,
            depthWrite: false,
            depthTest: true,
            blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
            side: THREE.DoubleSide
        });
        mat.name = additive ? 'UX_ParticleAdditive' : 'UX_ParticleNormal';

        const mesh = new THREE.Mesh(geo, mat);
        mesh.name = mat.name;
        mesh.frustumCulled = false;
        mesh.matrixAutoUpdate = false;
        mesh.renderOrder = additive ? 22 : 20;
        mesh.visible = false;

        return {
            mesh, geo, mat, count: 0,
            pos: posArr, size: sizeArr, rot: rotArr, col: colArr, alpha: alphaArr, cell: cellArr,
            aPos, aSize, aRot, aColor, aAlpha, aCell
        };
    }

    function buildBatches() {
        if (!scene || typeof THREE === 'undefined') return;
        if (!addBatch.mesh) {
            const a = makeBatch(TEX.add, true);
            addBatch.mesh = a.mesh; addBatch.geo = a.geo; addBatch.mat = a.mat;
            addBatch.pos = a.pos; addBatch.size = a.size; addBatch.rot = a.rot;
            addBatch.col = a.col; addBatch.alpha = a.alpha; addBatch.cell = a.cell;
            addBatch.aPos = a.aPos; addBatch.aSize = a.aSize; addBatch.aRot = a.aRot;
            addBatch.aColor = a.aColor; addBatch.aAlpha = a.aAlpha; addBatch.aCell = a.aCell;
            scene.add(addBatch.mesh);

            const n = makeBatch(TEX.normal, false);
            nrmBatch.mesh = n.mesh; nrmBatch.geo = n.geo; nrmBatch.mat = n.mat;
            nrmBatch.pos = n.pos; nrmBatch.size = n.size; nrmBatch.rot = n.rot;
            nrmBatch.col = n.col; nrmBatch.alpha = n.alpha; nrmBatch.cell = n.cell;
            nrmBatch.aPos = n.aPos; nrmBatch.aSize = n.aSize; nrmBatch.aRot = n.aRot;
            nrmBatch.aColor = n.aColor; nrmBatch.aAlpha = n.aAlpha; nrmBatch.aCell = n.aCell;
            scene.add(nrmBatch.mesh);
        } else {
            if (addBatch.mesh.parent !== scene) scene.add(addBatch.mesh);
            if (nrmBatch.mesh.parent !== scene) scene.add(nrmBatch.mesh);
        }
        attachedScene = scene;
    }

    function buildLightPool() {
        if (!scene || typeof THREE === 'undefined') return;
        if (lightPool.length) {
            for (let i = 0; i < lightPool.length; i++) {
                if (lightPool[i].light.parent !== scene) scene.add(lightPool[i].light);
            }
            return;
        }
        for (let i = 0; i < 3; i++) {
            const l = new THREE.PointLight(0xffffff, 0, 14, 2);
            l.layers.enable(typeof window !== 'undefined' && typeof window.PLAYER_POV_LAYER === 'number' ? window.PLAYER_POV_LAYER : 0);
            l.layers.enable(typeof window !== 'undefined' && typeof window.GUN_VIEWMODEL_LAYER === 'number' ? window.GUN_VIEWMODEL_LAYER : 1);
            if (typeof window !== 'undefined' && typeof window.registerSceneLight === 'function') window.registerSceneLight(l);
            l.position.set(0, -200 - i * 2, 0);
            l.name = 'UX_light_' + i;
            scene.add(l);
            lightPool.push({ light: l, owner: null });
        }
    }

    function acquireLight(color, distance) {
        for (let i = 0; i < lightPool.length; i++) {
            const slot = lightPool[i];
            if (!slot.owner) {
                slot.owner = true;
                slot.light.color.setHex(color);
                slot.light.distance = distance || 14;
                slot.light.intensity = 0;
                return slot;
            }
        }
        return null;
    }

    function releaseLight(slot) {
        if (!slot) return;
        slot.owner = null;
        slot.light.intensity = 0;
        slot.light.position.set(0, -200, 0);
    }

    /* ------------------------------------------------------------------ */
    /* PARTICLE POOL                                                       */
    /* ------------------------------------------------------------------ */
    const PD = {
        x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, grav: 0, drag: 0,
        life: 1, s0: 0.1, s1: 0.1, aspect: 1, rot: 0, rotVel: 0,
        r: 1, gg: 1, bb: 1, r2: 1, gg2: 1, bb2: 1,
        cu: 0, cv: 0, batch: 0, orient: 0, alpha0: 1,
        fadeIn: 0, fadePow: 1, owner: null
    };

    function pReset() {
        PD.x = 0; PD.y = 0; PD.z = 0; PD.vx = 0; PD.vy = 0; PD.vz = 0;
        PD.grav = 0; PD.drag = 0; PD.life = 1;
        PD.s0 = 0.1; PD.s1 = 0.1; PD.aspect = 1; PD.rot = 0; PD.rotVel = 0;
        PD.r = 1; PD.gg = 1; PD.bb = 1; PD.r2 = 1; PD.gg2 = 1; PD.bb2 = 1;
        PD.cu = 0; PD.cv = 0; PD.batch = 0; PD.orient = 0; PD.alpha0 = 1;
        PD.fadeIn = 0; PD.fadePow = 1; PD.owner = null;
    }

    function initParticlePool() {
        if (pPool.length) return;
        for (let i = 0; i < MAX_PARTICLES; i++) {
            pPool.push({
                x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, grav: 0, drag: 0,
                life: 0, maxLife: 1, s0: 0.1, s1: 0.1, aspect: 1,
                rot: 0, rotVel: 0, r: 1, gg: 1, bb: 1, r2: 1, gg2: 1, bb2: 1,
                cu: 0, cv: 0, batch: 0, orient: 0, alpha0: 1,
                fadeIn: 0, fadePow: 1, owner: null, opK: 1
            });
        }
        for (let i = 0; i < MAX_PARTICLES; i++) pFree.push(pPool[i]);
    }

    function emitParticle() {
        if (pActive.length >= prof.particles || pFree.length === 0) return null;
        const p = pFree.pop();
        p.x = PD.x; p.y = PD.y; p.z = PD.z;
        p.vx = PD.vx; p.vy = PD.vy; p.vz = PD.vz;
        p.grav = PD.grav; p.drag = PD.drag;
        p.life = 0; p.maxLife = Math.max(0.02, PD.life);
        p.s0 = PD.s0; p.s1 = PD.s1; p.aspect = PD.aspect;
        p.rot = PD.rot; p.rotVel = PD.rotVel;
        p.r = PD.r; p.gg = PD.gg; p.bb = PD.bb;
        p.r2 = PD.r2; p.gg2 = PD.gg2; p.bb2 = PD.bb2;
        p.cu = PD.cu; p.cv = PD.cv;
        p.batch = PD.batch; p.orient = PD.orient;
        p.alpha0 = PD.alpha0; p.fadeIn = PD.fadeIn; p.fadePow = PD.fadePow;
        p.owner = PD.owner;
        /* Seed owner opacity high enough that fade-in/alpha curves cannot kill a
           just-spawned puff on its first frame (volume opacity starts at 0). */
        p.opK = PD.owner ? Math.max(0.25, (PD.owner.opacity === undefined ? 1 : PD.owner.opacity)) : 1;
        pActive.push(p);
        return p;
    }

    function killParticlesOf(owner) {
        if (!owner) return;
        for (let i = 0; i < pActive.length; i++) {
            const p = pActive[i];
            if (p.owner === owner) {
                const remain = p.maxLife - p.life;
                if (remain > 0.45) p.maxLife = p.life + 0.45;
                /* Keep the owner reference: the dead flag drives its opacity to 0,
                   so the puffs fade out instead of popping. */
            }
        }
    }

    /* Spawn helper pack — sets pooled scratch PD then emits. No allocations. */
    function emitSmokePuff(x, y, z, vx, vy, vz, life, s0, s1, shade, alpha, owner, fadeIn, cell) {
        pReset();
        PD.x = x; PD.y = y; PD.z = z;
        PD.vx = vx; PD.vy = vy; PD.vz = vz;
        PD.grav = -0.15;
        PD.drag = 0.85;
        PD.life = life; PD.s0 = s0; PD.s1 = s1;
        /* Dense, tactical grey smoke */
        PD.r = shade * 0.95; PD.gg = shade * 0.98; PD.bb = shade * 1.02;
        PD.r2 = shade * 0.88; PD.gg2 = shade * 0.90; PD.bb2 = shade * 0.94;
        PD.alpha0 = Math.min(1, alpha * 1.05); PD.fadeIn = fadeIn; PD.fadePow = 1.05;
        PD.rot = Math.random() * Math.PI * 2; PD.rotVel = randR(-0.12, 0.12);
        PD.aspect = randR(0.92, 1.15);
        PD.batch = 1;
        PD.cu = NCELL_U[cell === undefined ? NCELL.puff : cell];
        PD.cv = NCELL_V[cell === undefined ? NCELL.puff : cell];
        PD.owner = owner || null;
        return emitParticle();
    }

    function emitFlame(x, y, z, vx, vy, vz, life, s0, s1, alpha, hot) {
        pReset();
        PD.x = x; PD.y = y; PD.z = z;
        PD.vx = vx; PD.vy = vy; PD.vz = vz;
        PD.grav = -1.4; PD.drag = 1.1;
        PD.life = life; PD.s0 = s0; PD.s1 = s1 * 0.85;
        /* Bright additive fire: incandescent white-gold cores transition to deep orange & fiery ember soot */
        PD.r = hot ? 1.28 : 1.14; PD.gg = hot ? 1.10 : 0.64; PD.bb = hot ? 0.76 : 0.14;
        PD.r2 = 0.94; PD.gg2 = 0.20; PD.bb2 = 0.01;
        PD.alpha0 = alpha; PD.fadeIn = 0.04; PD.fadePow = 1.25;
        /* Flames stay upright with natural heat-waver sway */
        PD.rot = randR(-0.12, 0.12); PD.rotVel = randR(-0.35, 0.35);
        PD.aspect = randR(0.48, 0.72);
        PD.batch = 0;
        PD.cu = CELL_U[CELL.flame];
        PD.cv = CELL_V[CELL.flame];
        return emitParticle();
    }

    function emitSpark(x, y, z, vx, vy, vz, life, width, alpha, col) {
        pReset();
        PD.x = x; PD.y = y; PD.z = z;
        PD.vx = vx; PD.vy = vy; PD.vz = vz;
        PD.grav = 9.5; PD.drag = 0.35;
        PD.life = life; PD.s0 = width; PD.s1 = width * 0.25;
        PD.aspect = 2.6;
        PD.r = col ? col[0] : 1; PD.gg = col ? col[1] : 0.92; PD.bb = col ? col[2] : 0.6;
        PD.r2 = 1; PD.gg2 = 0.35; PD.bb2 = 0.08;
        PD.alpha0 = alpha; PD.fadePow = 1.1;
        PD.batch = 0; PD.orient = 1;
        PD.cu = CELL_U[CELL.spark2]; PD.cv = CELL_V[CELL.spark2];
        return emitParticle();
    }

    function emitEmber(x, y, z, vx, vy, vz, life, size, alpha) {
        pReset();
        PD.x = x; PD.y = y; PD.z = z;
        PD.vx = vx; PD.vy = vy; PD.vz = vz;
        PD.grav = 2.4; PD.drag = 0.5;
        PD.life = life; PD.s0 = size; PD.s1 = size * 0.4;
        PD.r = 1; PD.gg = 0.72; PD.bb = 0.24;
        PD.r2 = 0.9; PD.gg2 = 0.16; PD.bb2 = 0.02;
        PD.alpha0 = alpha; PD.fadePow = 1.3;
        PD.batch = 0;
        PD.cu = CELL_U[CELL.ember]; PD.cv = CELL_V[CELL.ember];
        return emitParticle();
    }

    function emitGlow(x, y, z, life, s0, s1, r, gg, bb, alpha, cell) {
        pReset();
        PD.x = x; PD.y = y; PD.z = z;
        PD.life = life; PD.s0 = s0; PD.s1 = s1;
        PD.r = r; PD.gg = gg; PD.bb = bb;
        PD.r2 = r * 0.8; PD.gg2 = gg * 0.4; PD.bb2 = bb * 0.15;
        PD.alpha0 = alpha; PD.fadePow = 1.4;
        PD.batch = 0;
        const c = cell === undefined ? CELL.glow : cell;
        PD.cu = CELL_U[c]; PD.cv = CELL_V[c];
        return emitParticle();
    }

    function emitDebris(x, y, z, vx, vy, vz, life, size, shade, cell) {
        pReset();
        PD.x = x; PD.y = y; PD.z = z;
        PD.vx = vx; PD.vy = vy; PD.vz = vz;
        PD.grav = 12.5; PD.drag = 0.25;
        PD.life = life; PD.s0 = size; PD.s1 = size;
        PD.r = shade; PD.gg = shade; PD.bb = shade * 0.95;
        PD.r2 = shade * 0.8; PD.gg2 = shade * 0.8; PD.bb2 = shade * 0.75;
        PD.alpha0 = 1; PD.fadePow = 0.5;
        PD.rot = Math.random() * Math.PI * 2; PD.rotVel = randR(-9, 9);
        PD.batch = 1;
        const c = cell === undefined ? NCELL.debris : cell;
        PD.cu = NCELL_U[c]; PD.cv = NCELL_V[c];
        return emitParticle();
    }

    function emitNormalSprite(x, y, z, life, s0, s1, r, gg, bb, alpha, cell, fadeIn) {
        pReset();
        PD.x = x; PD.y = y; PD.z = z;
        PD.life = life; PD.s0 = s0; PD.s1 = s1;
        PD.r = r; PD.gg = gg; PD.bb = bb;
        PD.alpha0 = alpha; PD.fadeIn = fadeIn || 0; PD.fadePow = 1.2;
        PD.rot = Math.random() * Math.PI * 2;
        PD.batch = 1;
        PD.cu = NCELL_U[cell]; PD.cv = NCELL_V[cell];
        return emitParticle();
    }

    /* ------------------------------------------------------------------ */
    /* PARTICLE SIMULATION — zero allocation hot loop                      */
    /* ------------------------------------------------------------------ */
    function updateParticles(dt) {
        if (!addBatch.mesh || pActive.length === 0) {
            if (addBatch.geo) addBatch.geo.instanceCount = 0;
            if (nrmBatch.geo) nrmBatch.geo.instanceCount = 0;
            addBatch.mesh.visible = false;
            nrmBatch.mesh.visible = false;
            return;
        }
        addBatch.count = 0;
        nrmBatch.count = 0;

        const active = pActive;
        const inv = camera ? camera.matrixWorldInverse.elements : null;

        for (let i = active.length - 1; i >= 0; i--) {
            const p = active[i];
            p.life += dt;
            if (p.life >= p.maxLife) {
                active[i] = active[active.length - 1];
                active.pop();
                p.owner = null;
                pFree.push(p);
                continue;
            }
            const t = p.life / p.maxLife;

            p.vy -= p.grav * dt;
            const d = 1 - p.drag * dt;
            if (d < 0) { p.vx = 0; p.vy = 0; p.vz = 0; }
            else { p.vx *= d; p.vy *= d; p.vz *= d; }
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.z += p.vz * dt;

            if (p.orient) {
                if (inv) {
                    const vx = inv[0] * p.vx + inv[4] * p.vy + inv[8] * p.vz;
                    const vy = inv[1] * p.vx + inv[5] * p.vy + inv[9] * p.vz;
                    p.rot = Math.atan2(vy, vx);
                }
            } else {
                p.rot += p.rotVel * dt;
            }

            let alpha = p.alpha0;
            if (p.fadeIn > 0) {
                const fi = p.life / p.fadeIn;
                alpha *= fi > 1 ? 1 : fi;
            }
            alpha *= Math.pow(1 - t, p.fadePow);

            if (p.owner) {
                const o = p.owner;
                const target = o._dead ? 0 : (o.opacity === undefined ? 1 : o.opacity);
                p.opK += (target - p.opK) * Math.min(1, dt * 9);
                alpha *= p.opK;
            }
            if (alpha <= 0.0008) {
                active[i] = active[active.length - 1];
                active.pop();
                p.owner = null;
                pFree.push(p);
                continue;
            }

            const size = p.s0 + (p.s1 - p.s0) * t;
            const r = p.r + (p.r2 - p.r) * t;
            const g = p.gg + (p.gg2 - p.gg) * t;
            const b = p.bb + (p.bb2 - p.bb) * t;

            const batch = p.batch ? nrmBatch : addBatch;
            const k = batch.count;
            if (k >= MAX_PARTICLES) continue;
            batch.count = k + 1;
            batch.pos[k * 3] = p.x; batch.pos[k * 3 + 1] = p.y; batch.pos[k * 3 + 2] = p.z;
            batch.size[k * 2] = size * p.aspect; batch.size[k * 2 + 1] = size;
            batch.rot[k] = p.rot;
            batch.col[k * 3] = r; batch.col[k * 3 + 1] = g; batch.col[k * 3 + 2] = b;
            batch.alpha[k] = alpha;
            batch.cell[k * 2] = p.cu; batch.cell[k * 2 + 1] = p.cv;
        }

        flushBatch(addBatch);
        flushBatch(nrmBatch);
    }

    /* Upload only the live slice of each instanced attribute. Supports both the
       r128 `updateRange` API (game runtime) and the newer addUpdateRange(). */
    function markAttrDirty(attr, count, itemSize) {
        if (!attr) return;
        const total = count * itemSize;
        if (typeof attr.addUpdateRange === 'function') {
            if (typeof attr.clearUpdateRanges === 'function') attr.clearUpdateRanges();
            attr.addUpdateRange(0, total);
        } else if (attr.updateRange) {
            attr.updateRange.offset = 0;
            attr.updateRange.count = total;
        }
        attr.needsUpdate = true;
    }

    function flushBatch(b) {
        const n = b.count;
        b.mesh.visible = n > 0;
        if (b.geo.instanceCount !== n) b.geo.instanceCount = n;
        if (n === 0) return;
        markAttrDirty(b.aPos, n, 3);
        markAttrDirty(b.aSize, n, 2);
        markAttrDirty(b.aRot, n, 1);
        markAttrDirty(b.aColor, n, 3);
        markAttrDirty(b.aAlpha, n, 1);
        markAttrDirty(b.aCell, n, 2);
    }
    /* ------------------------------------------------------------------ */
    /* EFFECT RECORD HELPERS                                               */
    /* ------------------------------------------------------------------ */
    function addEffect(rec) { live.push(rec); return rec; }

    function killEffect(rec) {
        if (!rec || rec._dead) return;
        rec._dead = true;
        try { if (rec.dispose) rec.dispose(); } catch (e) { /* never break the frame */ }
        const idx = live.indexOf(rec);
        if (idx !== -1) {
            live[idx] = live[live.length - 1];
            live.pop();
        }
    }

    function oldestOfKind(kind) {
        for (let i = 0; i < live.length; i++) {
            if (!live[i]._dead && live[i].kind === kind) return live[i];
        }
        return null;
    }

    function capKind(kind, cap) {
        let n = 0;
        for (let i = 0; i < live.length; i++) if (!live[i]._dead && live[i].kind === kind) n++;
        while (n >= cap) {
            const old = oldestOfKind(kind);
            if (!old) break;
            killEffect(old);
            n--;
        }
    }

    const _down = new THREE.Vector3(0, -1, 0);
    const _planeZ = new THREE.Vector3(0, 0, 1);   // PlaneGeometry / RingGeometry face +Z
    let _groundRay = null;
    let _decalGeo = null;
    let _ringGeo = null;

    function groundPointAt(pos, out, maxDist) {
        if (!pos || !out) return false;
        if (typeof collidableObjects === 'undefined' || !collidableObjects || collidableObjects.length === 0) return false;
        if (typeof THREE === 'undefined') return false;
        if (!_groundRay) _groundRay = new THREE.Raycaster();
        _v1.set(pos.x, pos.y + 0.25, pos.z);
        _groundRay.set(_v1, _down);
        _groundRay.near = 0;
        _groundRay.far = maxDist || 8;
        try {
            const hits = _groundRay.intersectObjects(collidableObjects, false);
            if (hits.length > 0) {
                out.copy(hits[0].point);
                return true;
            }
        } catch (e) { /* collidable set may change mid-frame */ }
        return false;
    }

    function ensureSharedGeometries() {
        if (!_decalGeo) _decalGeo = new THREE.PlaneGeometry(1, 1);
        if (!_ringGeo) _ringGeo = new THREE.RingGeometry(0.95, 1, 64, 1);
    }

    function disposeObjectTree(obj) {
        if (!obj) return;
        try {
            if (obj.parent) obj.parent.remove(obj);
            obj.traverse(function (o) {
                if (o.geometry && o.geometry !== _decalGeo && o.geometry !== _ringGeo) {
                    try { o.geometry.dispose(); } catch (e) {}
                }
                if (o.material) {
                    if (Array.isArray(o.material)) {
                        for (let i = 0; i < o.material.length; i++) { try { o.material[i].dispose(); } catch (e) {} }
                    } else {
                        try { o.material.dispose(); } catch (e) {}
                    }
                }
            });
        } catch (e) {}
    }

    /* ------------------------------------------------------------------ */
    /* DECALS & SHOCKWAVE RINGS                                            */
    /* ------------------------------------------------------------------ */
    /* Scorch decals live in their own persistent group: they linger for the
       visual requirement but are tracked out of band, so getStat().live reaches
       0 as soon as the active effect (fire/explosion) has finished. */
    const decals = [];
    let decalGroup = null;

    function ensureDecalGroup() {
        if (!scene) return null;
        if (!decalGroup) decalGroup = new THREE.Group();
        decalGroup.name = 'UX_decals';
        if (decalGroup.parent !== scene) scene.add(decalGroup);
        return decalGroup;
    }

    function killDecal(rec) {
        if (!rec || rec._dead) return;
        rec._dead = true;
        try { if (rec.dispose) rec.dispose(); } catch (e) {}
        const idx = decals.indexOf(rec);
        if (idx !== -1) { decals[idx] = decals[decals.length - 1]; decals.pop(); }
    }

    function updateDecals(dt) {
        for (let i = decals.length - 1; i >= 0; i--) {
            const rec = decals[i];
            if (!rec || rec._dead) continue;
            rec.age += dt;
            try { if (rec.tick) rec.tick(dt); } catch (e) { killDecal(rec); continue; }
            if (rec.age >= rec.duration) killDecal(rec);
        }
    }

    function spawnScorchDecal(pos, normal, size, duration, opacity) {
        if (!scene || !pos || !TEX.scorch || typeof THREE === 'undefined') return null;
        ensureSharedGeometries();
        const group = ensureDecalGroup();
        if (!group) return null;
        while (decals.length >= prof.decals) killDecal(decals[0]);
        const mat = new THREE.MeshBasicMaterial({
            map: TEX.scorch, transparent: true, opacity: 0, depthWrite: false,
            polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
            side: THREE.DoubleSide, color: 0xffffff
        });
        const mesh = new THREE.Mesh(_decalGeo, mat);
        mesh.position.copy(pos);
        mesh.position.addScaledVector(normal || _up, 0.022);
        if (normal) {
            _q1.setFromUnitVectors(_planeZ, normal);
            mesh.quaternion.copy(_q1);
        } else {
            mesh.rotation.x = -Math.PI / 2;
        }
        mesh.rotateZ(Math.random() * Math.PI * 2);
        mesh.scale.setScalar(Math.max(0.4, size));
        mesh.renderOrder = 2;
        group.add(mesh);

        const maxOpacity = opacity === undefined ? 0.85 : opacity;
        const rec = {
            kind: 'decal', age: 0, duration: Math.max(0.5, duration), mesh: mesh, mat: mat,
            tick: function (dt) {
                const t = this.age / this.duration;
                let o = maxOpacity;
                if (this.age < 0.35) o *= this.age / 0.35;
                if (t > 0.6) o *= Math.pow(1 - (t - 0.6) / 0.4, 1.4);
                mat.opacity = o;
            },
            dispose: function () {
                try { group.remove(mesh); } catch (e) {}
                mat.dispose();
                mat = null;
                mesh = null;
            }
        };
        decals.push(rec);
        return rec;
    }

    function spawnShockRing(pos, normal, radius, color, duration, thickness) {
        if (!scene || !pos || !TEX.ring) return null;
        ensureSharedGeometries();
        const mat = new THREE.MeshBasicMaterial({
            map: TEX.ring, color: color || 0xffa040, transparent: true, opacity: 0.5,
            side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending,
            polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3
        });
        const mesh = new THREE.Mesh(_decalGeo, mat);
        mesh.position.copy(pos);
        if (normal) {
            _q1.setFromUnitVectors(_planeZ, normal);
            mesh.quaternion.copy(_q1);
        } else {
            mesh.rotation.x = -Math.PI / 2;
        }
        mesh.scale.setScalar(0.2);
        mesh.renderOrder = 4;
        scene.add(mesh);
        const dur = Math.max(0.15, duration || 0.5);
        const rec = {
            kind: 'ring', age: 0, duration: dur,
            tick: function () {
                const t = clamp01(this.age / this.duration);
                const e = 1 - Math.pow(1 - t, 2.2);
                mesh.scale.setScalar(Math.max(0.2, 2.5 * (radius || 6) * e));
                mat.opacity = 0.5 * Math.pow(1 - t, 1.7);
            },
            dispose: function () {
                try { scene.remove(mesh); } catch (e) {}
                mat.dispose();
            }
        };
        rec.tick();
        addEffect(rec);
        return rec;
    }

    /* ------------------------------------------------------------------ */
    /* UTILITY MODEL FACTORY (GLB manifest hook + procedural fallback)     */
    /* ------------------------------------------------------------------ */
    const modelCache = new Map();       // id -> loaded GLB prototype Object3D
    const meshProtoCache = new Map();   // id -> procedural prototype Object3D
    let preloadPromise = null;
    let manifestState = 'idle';         // idle | loading | done

    function stdMat(color, metalness, roughness, opts) {
        const m = new THREE.MeshStandardMaterial({
            color: color,
            metalness: metalness === undefined ? 0.35 : metalness,
            roughness: roughness === undefined ? 0.55 : roughness
        });
        if (opts) {
            if (opts.emissive !== undefined) { m.emissive = new THREE.Color(opts.emissive); m.emissiveIntensity = opts.emissiveIntensity || 1; }
            if (opts.transparent) { m.transparent = true; m.opacity = opts.opacity === undefined ? 0.7 : opts.opacity; }
            if (opts.flatShading) m.flatShading = true;
        }
        return m;
    }

    function addMesh(group, geo, mat, x, y, z, rx, ry, rz) {
        const m = new THREE.Mesh(geo, mat);
        if (x || y || z) m.position.set(x || 0, y || 0, z || 0);
        if (rx || ry || rz) m.rotation.set(rx || 0, ry || 0, rz || 0);
        group.add(m);
        return m;
    }

    function buildProceduralUtility(id) {
        const g = new THREE.Group();
        switch (id) {
            case 'grenade': {
                const body = stdMat(0x3f6b3a, 0.45, 0.42);
                const dark = stdMat(0x24352a, 0.5, 0.5);
                const metal = stdMat(0x6b7280, 0.85, 0.3);
                const red = stdMat(0xb23a2a, 0.15, 0.55);
                addMesh(g, new THREE.SphereGeometry(0.082, 16, 14), body, 0, 0, 0).scale.set(1, 1.22, 1);
                // segmented fragmentation shell
                for (let i = 0; i < 4; i++) {
                    addMesh(g, new THREE.TorusGeometry(0.0825, 0.006, 6, 18), dark, 0, -0.055 + i * 0.037, 0, Math.PI / 2, 0, 0);
                }
                addMesh(g, new THREE.CylinderGeometry(0.0835, 0.0835, 0.016, 18), red, 0, 0.024, 0);
                addMesh(g, new THREE.CylinderGeometry(0.034, 0.05, 0.045, 12), metal, 0, 0.108, 0);
                addMesh(g, new THREE.TorusGeometry(0.019, 0.0055, 6, 14), metal, 0.02, 0.118, 0.028, 0.5, 0.4, 0);
                // safety lever
                addMesh(g, new THREE.BoxGeometry(0.021, 0.118, 0.028), metal, 0, 0.05, 0.076, 0.18, 0, 0);
                addMesh(g, new THREE.BoxGeometry(0.028, 0.016, 0.014), metal, 0, 0.11, 0.07, 0.6, 0, 0);
                break;
            }
            case 'smoke': {
                const shell = stdMat(0x5c6b78, 0.4, 0.48);
                const band = stdMat(0x2fa060, 0.1, 0.55);
                const metal = stdMat(0x9aa4af, 0.85, 0.28);
                const dark = stdMat(0x2a323a, 0.6, 0.5);
                addMesh(g, new THREE.CylinderGeometry(0.062, 0.062, 0.19, 18), shell, 0, 0, 0);
                addMesh(g, new THREE.CylinderGeometry(0.0635, 0.0635, 0.032, 18), band, 0, 0.022, 0);
                addMesh(g, new THREE.CylinderGeometry(0.0635, 0.0635, 0.028, 18), band, 0, -0.05, 0);
                addMesh(g, new THREE.CylinderGeometry(0.046, 0.056, 0.038, 14), metal, 0, 0.113, 0);
                addMesh(g, new THREE.CylinderGeometry(0.058, 0.058, 0.018, 18), dark, 0, -0.104, 0);
                for (let i = 0; i < 6; i++) {
                    const a = (i / 6) * Math.PI * 2;
                    addMesh(g, new THREE.BoxGeometry(0.006, 0.016, 0.012), dark, Math.cos(a) * 0.058, 0.088, Math.sin(a) * 0.058, 0, -a, 0);
                }
                break;
            }
            case 'molotov': {
                const glass = stdMat(0x7f3f16, 0.2, 0.14, { transparent: true, opacity: 0.85 });
                const liquid = stdMat(0xc2761c, 0.05, 0.3, { emissive: 0x351501, emissiveIntensity: 0.5 });
                const rag = stdMat(0xd8d2c2, 0.05, 0.9);
                const flame = stdMat(0xffa023, 0, 0.4, { emissive: 0xff7a00, emissiveIntensity: 2.2 });
                addMesh(g, new THREE.CylinderGeometry(0.052, 0.058, 0.16, 16), glass, 0, -0.02, 0);
                addMesh(g, new THREE.SphereGeometry(0.052, 14, 10), glass, 0, 0.056, 0).scale.set(1, 0.7, 1);
                addMesh(g, new THREE.CylinderGeometry(0.048, 0.052, 0.1, 14), liquid, 0, -0.035, 0);
                addMesh(g, new THREE.CylinderGeometry(0.018, 0.032, 0.075, 12), glass, 0, 0.115, 0);
                addMesh(g, new THREE.CylinderGeometry(0.019, 0.021, 0.03, 10), stdMat(0x9a7a55, 0.05, 0.9), 0, 0.158, 0);
                addMesh(g, new THREE.BoxGeometry(0.012, 0.07, 0.012), rag, 0.012, 0.19, 0, 0.2, 0, -0.22);
                addMesh(g, new THREE.ConeGeometry(0.022, 0.062, 8), flame, 0.016, 0.235, 0, 0.06, 0, -0.15);
                break;
            }
            case 'flashbang': {
                const steel = stdMat(0x9aa4af, 0.88, 0.24);
                const blue = stdMat(0x2b7fb8, 0.25, 0.42);
                const dark = stdMat(0x252c35, 0.55, 0.5);
                addMesh(g, new THREE.CylinderGeometry(0.056, 0.056, 0.165, 18), steel, 0, 0, 0);
                addMesh(g, new THREE.CylinderGeometry(0.058, 0.058, 0.028, 18), blue, 0, 0.028, 0);
                addMesh(g, new THREE.CylinderGeometry(0.058, 0.058, 0.014, 18), dark, 0, 0.088, 0);
                addMesh(g, new THREE.CylinderGeometry(0.058, 0.058, 0.014, 18), dark, 0, -0.088, 0);
                for (let i = 0; i < 4; i++) {
                    const a = (i / 4) * Math.PI * 2;
                    addMesh(g, new THREE.BoxGeometry(0.014, 0.13, 0.012), steel, Math.cos(a) * 0.058, 0.02, Math.sin(a) * 0.058, 0, -a, 0);
                }
                addMesh(g, new THREE.BoxGeometry(0.016, 0.1, 0.026), steel, 0, 0.05, 0.068, 0.14, 0, 0);
                addMesh(g, new THREE.TorusGeometry(0.016, 0.005, 6, 12), steel, 0, 0.09, 0.062, 0.5, 0, 0);
                break;
            }
            case 'medkit': {
                const shell = stdMat(0xe8edf1, 0.12, 0.42);
                const red = stdMat(0xc23b34, 0.08, 0.45);
                const metal = stdMat(0x4a5560, 0.7, 0.35);
                addMesh(g, new THREE.BoxGeometry(0.3, 0.17, 0.11), shell, 0, 0, 0);
                addMesh(g, new THREE.BoxGeometry(0.302, 0.02, 0.112), metal, 0, 0.086, 0);
                addMesh(g, new THREE.BoxGeometry(0.302, 0.02, 0.112), metal, 0, -0.086, 0);
                // cross on both large faces
                addMesh(g, new THREE.BoxGeometry(0.035, 0.105, 0.008), red, 0, 0, 0.058);
                addMesh(g, new THREE.BoxGeometry(0.105, 0.035, 0.008), red, 0, 0, 0.058);
                addMesh(g, new THREE.BoxGeometry(0.035, 0.105, 0.008), red, 0, 0, -0.058);
                addMesh(g, new THREE.BoxGeometry(0.105, 0.035, 0.008), red, 0, 0, -0.058);
                addMesh(g, new THREE.BoxGeometry(0.13, 0.024, 0.018), metal, 0, 0.099, 0);
                addMesh(g, new THREE.BoxGeometry(0.032, 0.05, 0.024), metal, 0, 0.11, 0);
                addMesh(g, new THREE.BoxGeometry(0.02, 0.02, 0.014), metal, 0.135, 0.02, 0.056);
                break;
            }
            case 'syringe': {
                const glass = stdMat(0x79d8e8, 0.15, 0.12, { transparent: true, opacity: 0.55 });
                const fluid = stdMat(0x22c9d8, 0.05, 0.25, { emissive: 0x0c5a63, emissiveIntensity: 0.8 });
                const metal = stdMat(0x9aa4af, 0.9, 0.22);
                const dark = stdMat(0x39434d, 0.5, 0.45);
                addMesh(g, new THREE.CylinderGeometry(0.026, 0.026, 0.185, 14), glass, 0, 0, 0);
                addMesh(g, new THREE.CylinderGeometry(0.021, 0.021, 0.15, 12), fluid, 0, -0.012, 0).name = 'fluid';
                // Plunger assembly (ring + rod + thumb flange) grouped so the viewmodel can animate it.
                const plunger = new THREE.Group();
                plunger.name = 'plunger';
                g.add(plunger);
                addMesh(plunger, new THREE.CylinderGeometry(0.03, 0.03, 0.012, 14), metal, 0, 0.096, 0);
                addMesh(plunger, new THREE.CylinderGeometry(0.008, 0.008, 0.085, 8), metal, 0, 0.143, 0);
                addMesh(plunger, new THREE.BoxGeometry(0.052, 0.008, 0.052), metal, 0, 0.188, 0);
                addMesh(g, new THREE.CylinderGeometry(0.012, 0.008, 0.022, 10), dark, 0, -0.104, 0);
                addMesh(g, new THREE.CylinderGeometry(0.0022, 0.0008, 0.085, 6), metal, 0, -0.157, 0);
                break;
            }
            case 'golden_apple': {
                const gold = new THREE.MeshStandardMaterial({ color: 0xf2c53d, metalness: 0.92, roughness: 0.18, emissive: 0x6b4a05, emissiveIntensity: 0.55 });
                const stemMat = stdMat(0x6a4a22, 0.05, 0.85);
                const leafMat = stdMat(0x3f9a4a, 0.05, 0.55);
                const apple = addMesh(g, new THREE.SphereGeometry(0.105, 18, 14), gold, 0, 0, 0);
                apple.name = 'appleBody';
                apple.scale.set(1, 0.96, 1);
                addMesh(g, new THREE.SphereGeometry(0.037, 10, 8), gold, 0, 0.098, 0).scale.set(1.25, 0.55, 1.25);
                addMesh(g, new THREE.CylinderGeometry(0.005, 0.008, 0.055, 7), stemMat, 0.006, 0.135, 0, 0, 0, 0.18).name = 'stem';
                addMesh(g, new THREE.BoxGeometry(0.045, 0.006, 0.024), leafMat, 0.033, 0.14, 0, 0, 0.3, -0.5).name = 'leaf';
                break;
            }
            case 'ammobox': {
                const olive = stdMat(0x4d5e2c, 0.25, 0.55);
                const dark = stdMat(0x2b3322, 0.35, 0.55);
                const metal = stdMat(0x5d6670, 0.8, 0.3);
                const brass = stdMat(0xb98a3a, 0.9, 0.28);
                addMesh(g, new THREE.BoxGeometry(0.32, 0.17, 0.17), olive, 0, 0, 0);
                addMesh(g, new THREE.BoxGeometry(0.325, 0.028, 0.175), dark, 0, 0.088, 0);
                addMesh(g, new THREE.BoxGeometry(0.026, 0.032, 0.02), metal, -0.13, 0.1, 0.05);
                addMesh(g, new THREE.BoxGeometry(0.026, 0.032, 0.02), metal, 0.13, 0.1, 0.05);
                addMesh(g, new THREE.BoxGeometry(0.026, 0.032, 0.02), metal, -0.13, 0.1, -0.05);
                addMesh(g, new THREE.BoxGeometry(0.026, 0.032, 0.02), metal, 0.13, 0.1, -0.05);
                addMesh(g, new THREE.BoxGeometry(0.15, 0.024, 0.02), metal, 0, 0.104, 0);
                addMesh(g, new THREE.BoxGeometry(0.24, 0.02, 0.008), stdMat(0xd8b13c, 0.3, 0.4, { emissive: 0x3a2a02, emissiveIntensity: 0.4 }), 0, 0.02, 0.086);
                for (let i = 0; i < 3; i++) {
                    addMesh(g, new THREE.CylinderGeometry(0.014, 0.014, 0.05, 10), brass, -0.06 + i * 0.06, 0.115, 0, Math.PI / 2, 0, 0);
                }
                break;
            }
            case 'jumppad': {
                const baseMat = stdMat(0x1e293b, 0.4, 0.7);
                const ringMat = stdMat(0x0284c7, 0.2, 0.8, { emissive: 0x0284c7, emissiveIntensity: 0.5 });
                const padMat = stdMat(0x0f172a, 0.5, 0.6);
                const chevronMat = stdMat(0x38bdf8, 0.1, 0.9, { emissive: 0x38bdf8, emissiveIntensity: 1.2 });
                const warningMat = stdMat(0xfacc15, 0.3, 0.4);
                addMesh(g, new THREE.CylinderGeometry(0.24, 0.26, 0.035, 16), baseMat, 0, 0.018, 0);
                addMesh(g, new THREE.CylinderGeometry(0.23, 0.23, 0.012, 16), ringMat, 0, 0.038, 0);
                addMesh(g, new THREE.CylinderGeometry(0.18, 0.18, 0.02, 16), padMat, 0, 0.042, 0);
                for (let i = 0; i < 4; i++) {
                    const ang = (i * Math.PI) / 2 + Math.PI / 4;
                    addMesh(g, new THREE.BoxGeometry(0.045, 0.045, 0.045), warningMat, Math.cos(ang) * 0.22, 0.022, Math.sin(ang) * 0.22);
                }
                addMesh(g, new THREE.BoxGeometry(0.022, 0.008, 0.12), chevronMat, 0, 0.052, 0);
                addMesh(g, new THREE.BoxGeometry(0.020, 0.008, 0.06), chevronMat, -0.035, 0.052, -0.02, 0, -Math.PI / 4, 0);
                addMesh(g, new THREE.BoxGeometry(0.020, 0.008, 0.06), chevronMat, 0.035, 0.052, -0.02, 0, Math.PI / 4, 0);
                break;
            }
            case 'rpg':
            default: {
                const tube = stdMat(0x3d4a44, 0.5, 0.45);
                const green = stdMat(0x3f6b3a, 0.35, 0.45);
                const metal = stdMat(0x77808a, 0.85, 0.28);
                const dark = stdMat(0x222a30, 0.4, 0.55);
                const tip = stdMat(0x8a5a2a, 0.7, 0.35);
                // launcher tube
                addMesh(g, new THREE.CylinderGeometry(0.046, 0.05, 0.42, 18), tube, 0, 0, 0.1, Math.PI / 2, 0, 0);
                addMesh(g, new THREE.CylinderGeometry(0.058, 0.058, 0.03, 18), dark, 0, 0, 0.3, Math.PI / 2, 0, 0);
                addMesh(g, new THREE.CylinderGeometry(0.058, 0.058, 0.03, 18), dark, 0, 0, -0.1, Math.PI / 2, 0, 0);
                addMesh(g, new THREE.BoxGeometry(0.05, 0.075, 0.035), dark, 0, -0.06, 0.12);
                addMesh(g, new THREE.BoxGeometry(0.03, 0.06, 0.03), dark, 0, 0.06, 0.05);
                addMesh(g, new THREE.BoxGeometry(0.022, 0.022, 0.11), metal, 0.058, 0.03, 0.04);
                // warhead
                const cone = addMesh(g, new THREE.ConeGeometry(0.072, 0.2, 18), green, 0, 0, -0.25, -Math.PI / 2, 0, 0);
                addMesh(g, new THREE.CylinderGeometry(0.014, 0.03, 0.06, 12), tip, 0, 0, -0.375, -Math.PI / 2, 0, 0);
                addMesh(g, new THREE.CylinderGeometry(0.048, 0.048, 0.05, 18), dark, 0, 0, -0.135, Math.PI / 2, 0, 0);
                for (let i = 0; i < 4; i++) {
                    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
                    const fin = addMesh(g, new THREE.BoxGeometry(0.006, 0.075, 0.1), metal, Math.cos(a) * 0.055, Math.sin(a) * 0.055, 0.29, 0, 0, a);
                }
                break;
            }
        }
        return g;
    }

    function deepCloneForUse(src) {
        const clone = src.clone(true);
        clone.traverse(function (o) {
            if (o.geometry) {
                try { o.geometry = o.geometry.clone(); } catch (e) {}
            }
            if (o.material) {
                if (Array.isArray(o.material)) {
                    o.material = o.material.map(function (m) { try { return m.clone(); } catch (e) { return m; } });
                } else {
                    try { o.material = o.material.clone(); } catch (e) {}
                }
            }
        });
        return clone;
    }

    function normaliseModel(obj, targetSize) {
        try {
            obj.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(obj);
            if (box.isEmpty()) return obj;
            _v1.set(0, 0, 0);
            box.getSize(_v1);
            const maxDim = Math.max(_v1.x, _v1.y, _v1.z) || 1;
            const s = (targetSize || 0.34) / maxDim;
            obj.scale.multiplyScalar(s);
            obj.updateMatrixWorld(true);
            const box2 = new THREE.Box3().setFromObject(obj);
            box2.getCenter(_v2);
            obj.position.sub(_v2);
            return obj;
        } catch (e) {
            return obj;
        }
    }

    function buildUtilityMesh(id) {
        try {
            if (typeof THREE === 'undefined') return null;
            let out = null;
            const loaded = modelCache.get(id);
            if (loaded) out = deepCloneForUse(loaded);
            else {
                let proto = meshProtoCache.get(id);
                if (!proto) {
                    proto = buildProceduralUtility(id);
                    meshProtoCache.set(id, proto);
                }
                out = deepCloneForUse(proto);
            }
            out = normaliseModel(out, MODEL_SIZE[id] || 0.34);
            out.userData.uxId = id;
            out.userData.uxProcedural = !loaded;
            return out;
        } catch (e) {
            try { return new THREE.Group(); } catch (e2) { return null; }
        }
    }

    function preloadUtilityModels() {
        if (preloadPromise) return preloadPromise;
        preloadPromise = new Promise(function (resolve) {
            const loaded = [];
            const missing = UTIL_IDS.slice();
            const finish = function () { manifestState = 'done'; resolve({ loaded: loaded.slice(), missing: missing.slice() }); };
            let done = false;
            const timeout = setTimeout(function () {
                if (!done) { done = true; finish(); }
            }, 9000);
            try {
                if (typeof fetch !== 'function' || typeof THREE === 'undefined' || !THREE.GLTFLoader) {
                    clearTimeout(timeout);
                    done = true;
                    finish();
                    return;
                }
                manifestState = 'loading';
                fetch(MODEL_MANIFEST_URL, { cache: 'no-store' })
                    .then(function (r) { return r && r.ok ? r.json() : null; })
                    .then(function (manifest) {
                        if (done) return;
                        if (!manifest || typeof manifest !== 'object') {
                            clearTimeout(timeout); done = true; finish(); return;
                        }
                        const loader = new THREE.GLTFLoader();
                        if (THREE.DRACOLoader && loader.setDRACOLoader) {
                            try {
                                const draco = new THREE.DRACOLoader();
                                draco.setDecoderPath('draco/');
                                loader.setDRACOLoader(draco);
                            } catch (e) {}
                        }
                        const ids = UTIL_IDS.filter(function (id) { return !!manifest[id]; });
                        // `missing` starts as every utility; entries present in the
                        // manifest are removed here and re-added only if their GLB fails.
                        for (let i = 0; i < ids.length; i++) {
                            const idx = missing.indexOf(ids[i]);
                            if (idx !== -1) missing.splice(idx, 1);
                        }
                        let pending = ids.length;
                        if (pending === 0) { clearTimeout(timeout); done = true; finish(); return; }
                        ids.forEach(function (id) {
                            try {
                                const relPath = String(manifest[id] || '').replace(/^models\/utilities\//, '');
                                loader.load(MODEL_DIR + relPath, function (gltf) {
                                    if (gltf && gltf.scene) {
                                        modelCache.set(id, gltf.scene);
                                        loaded.push(id);
                                    } else {
                                        missing.push(id);
                                    }
                                    if (--pending === 0 && !done) { done = true; clearTimeout(timeout); finish(); }
                                }, undefined, function () {
                                    missing.push(id);
                                    if (--pending === 0 && !done) { done = true; clearTimeout(timeout); finish(); }
                                });
                            } catch (e) {
                                missing.push(id);
                                if (--pending === 0 && !done) { done = true; clearTimeout(timeout); finish(); }
                            }
                        });
                    })
                    .catch(function () {
                        if (!done) { done = true; clearTimeout(timeout); finish(); }
                    });
            } catch (e) {
                if (!done) { done = true; clearTimeout(timeout); finish(); }
            }
        });
        return preloadPromise;
    }

    /* ------------------------------------------------------------------ */
    /* VOLUMES: SMOKE + FIRE                                               */
    /* ------------------------------------------------------------------ */
    function dummyVolume(kind, pos, opts) {
        opts = opts || {};
        return {
            kind: kind, pos: (pos && pos.clone) ? pos.clone() : new THREE.Vector3(),
            radius: opts.radius || 6, currentRadius: 0,
            duration: opts.duration || 15, age: 0, opacity: 0, strength: 0,
            isBlocking: function () { return kind === 'smoke'; },
            dispose: function () { this._dead = true; }
        };
    }

    function makeVolume(kind, pos, opts) {
        if (!scene || !pos || typeof THREE === 'undefined') return dummyVolume(kind, pos, opts);
        try { pos = pos.clone(); } catch (e) { return dummyVolume(kind, pos, opts); }
        opts = opts || {};
        const radius = Math.max(0.8, Number(opts.radius) || (kind === 'smoke' ? 13 : 5));
        const duration = Math.max(0.5, Number(opts.duration) || (kind === 'smoke' ? 16 : 9));
        const isSmoke = kind === 'smoke';
        capKind(kind, isSmoke ? prof.smoke : prof.fire);

        const rec = {
            kind: kind, age: 0, duration: duration, opacity: 0, strength: 0,
            radius: radius, _isVol: true
        };
        const handle = {
            kind: kind, pos: pos.clone(), radius: radius, currentRadius: 0,
            duration: duration, age: 0, opacity: 0, strength: 0,
            isBlocking: function () {
                return kind === 'smoke' && this.age > 0.3 && this.age < this.duration - 1.1 && this.opacity > 0.2;
            },
            dispose: function () { killEffect(rec); }
        };
        rec.handle = handle;
        handle._rec = rec;

        if (isSmoke) {
            smokeCount++;
            const radScale = Math.max(0.78, radius / 6.5);
            // Ultra-dense volumetric smoke dome: large overlapping billboards fill
            // from center outwards immediately so it acts as a solid, opaque screen.
            const init = prof.smokeInitial;
            for (let i = 0; i < init; i++) {
                const a = Math.random() * Math.PI * 2;
                const rn = Math.sqrt(Math.random());
                const rr = rn * radius * randR(0.05, 0.92);
                const h = 0.35 + (1 - rn * 0.35) * randR(0.8, 3.8) * radScale;
                const size = randR(3.2, 5.5) * radScale * prof.smokePuffSize;
                emitSmokePuff(pos.x + Math.cos(a) * rr, pos.y + h, pos.z + Math.sin(a) * rr,
                    Math.cos(a) * randR(0.06, 0.32), randR(0.03, 0.18), Math.sin(a) * randR(0.06, 0.32),
                    randR(4.5, 7.5), size * randR(0.9, 1.1), size * randR(1.3, 1.8),
                    randR(0.72, 0.86), randR(0.92, 1.0), rec, 0.18,
                    i % 3 === 0 ? NCELL.billow : NCELL.puff);
            }
            // Dense low skirt and core base that completely hides ground and obstacles
            const skirt = Math.max(16, Math.round(init * 0.45));
            for (let i = 0; i < skirt; i++) {
                const a = Math.random() * Math.PI * 2;
                const rr = radius * randR(0.05, 0.85);
                const size = randR(4.0, 6.5) * radScale * prof.smokePuffSize;
                emitSmokePuff(pos.x + Math.cos(a) * rr, pos.y + randR(0.12, 0.8), pos.z + Math.sin(a) * rr,
                    Math.cos(a) * randR(0.1, 0.4), randR(0.02, 0.15), Math.sin(a) * randR(0.1, 0.4),
                    randR(3.8, 6.5), size, size * randR(1.2, 1.6),
                    randR(0.74, 0.88), randR(0.94, 1.0), rec, 0.15,
                    i % 2 ? NCELL.billow : NCELL.puff);
            }
            rec.tick = function (dt) {
                if (rec._dead) return;
                const a = rec.age;
                const grow = clamp01(a / 0.9);
                rec.strength = grow;
                const fadeOut = Math.max(0, Math.min(1, (rec.duration - a) / 2.0));
                rec.opacity = clamp01(a / 0.35) * fadeOut;
                handle.age = a;
                handle.opacity = rec.opacity;
                handle.strength = grow;
                handle.currentRadius = radius * (0.45 + 0.55 * grow);
                if (a >= rec.duration) { killEffect(rec); return; }
                rec._acc = (rec._acc || 0) + dt;
                const interval = prof.smokeRate;
                let emitN = 0;
                while (rec._acc >= interval && emitN < 6) {
                    rec._acc -= interval;
                    emitN++;
                    const ang = Math.random() * Math.PI * 2;
                    const rr = Math.sqrt(Math.random()) * radius * (0.10 + 0.78 * grow);
                    const size = randR(3.0, 5.0) * radScale * prof.smokePuffSize;
                    emitSmokePuff(pos.x + Math.cos(ang) * rr, pos.y + randR(0.25, 0.8 + 3.0 * grow), pos.z + Math.sin(ang) * rr,
                        Math.cos(ang) * randR(0.08, 0.4), randR(0.04, 0.25), Math.sin(ang) * randR(0.08, 0.4),
                        randR(3.5, 6.0), size * 0.85, size * randR(1.3, 1.8),
                        randR(0.72, 0.88), randR(0.92, 1.0), rec, 0.22,
                        Math.random() < 0.4 ? NCELL.billow : NCELL.puff);
                }
            };
            rec.dispose = function () {
                smokeCount = Math.max(0, smokeCount - 1);
                handle._disposed = true;
                killParticlesOf(rec);
            };
        } else {
            fireCount++;
            // Ground point for the pool (fall back to the given position).
            const ground = new THREE.Vector3();
            const hasGround = groundPointAt(pos, ground, 6);
            const gy = hasGround ? ground.y : Math.max(0, pos.y - 0.05);
            const radScale = Math.max(0.75, radius / 5);
            rec.groundY = gy;
            rec.fx = pos.x; rec.fz = pos.z;

            // Soft translucent scorch decal (never a hard black disc).
            spawnScorchDecal(
                hasGround ? ground : pos, _up,
                Math.max(2.8, radius * 1.12), Math.max(20, duration + 11), 0.45
            );

            // Initial shatter burst: flash, liquid splash, and flying burning sparks
            emitGlow(rec.fx, gy + 0.3, rec.fz, 0.22, 1.4 * radScale, 5.0 * radScale, 1, 0.92, 0.58, 0.85, CELL.flash);
            for (let i = 0; i < 28; i++) {
                const sa = Math.random() * Math.PI * 2;
                const spd = randR(2.5, 9.5) * radScale;
                emitSpark(rec.fx, gy + 0.08, rec.fz, Math.cos(sa) * spd, randR(1.2, 5.2), Math.sin(sa) * spd, randR(0.35, 0.85), randR(0.12, 0.24), 0.96);
            }
            for (let i = 0; i < 14; i++) {
                const a = Math.random() * Math.PI * 2;
                const r = Math.sqrt(Math.random()) * radius * 0.75;
                emitGlow(rec.fx + Math.cos(a) * r, gy + 0.04, rec.fz + Math.sin(a) * r, randR(0.4, 0.7), randR(1.2, 2.5) * radScale, randR(2.0, 3.8) * radScale, 1, 0.65, 0.18, 0.6, CELL.fireball);
            }

            const slot = acquireLight(0xff7a18, Math.max(12, radius * 1.6));
            rec.light = slot;
            rec.emberAcc = 0; rec.smokeAcc = 0; rec.flameAcc = 0; rec.glowAcc = 0;

            rec.tick = function (dt) {
                if (rec._dead) return;
                const a = rec.age;
                const grow = clamp01(a / 0.35);
                const fadeOut = Math.max(0, Math.min(1, (rec.duration - a) / 0.8));
                rec.opacity = grow * fadeOut;
                rec.strength = grow;
                handle.age = a;
                handle.opacity = rec.opacity;
                handle.strength = grow;
                handle.currentRadius = radius * (0.55 + 0.45 * grow);
                if (a >= rec.duration) { killEffect(rec); return; }

                // Dense multi-tier fire bed across the enlarged AOE
                rec.flameAcc += dt;
                let flameN = 0;
                while (rec.flameAcc >= 0.005 && flameN < 60) {
                    rec.flameAcc -= 0.005; flameN++;
                    const ang = Math.random() * Math.PI * 2;
                    const rr = Math.sqrt(Math.random()) * radius * 0.94;
                    const px = rec.fx + Math.cos(ang) * rr;
                    const pz = rec.fz + Math.sin(ang) * rr;
                    const hScale = randR(0.85, 1.45) * radScale;
                    const isCore = rr < radius * 0.45;
                    const rnd = Math.random();
                    if (rnd < 0.40) {
                        // Low, hot carpet flame creeping across liquid fuel bed
                        emitFlame(px, gy + 0.02, pz, randR(-0.25, 0.25), randR(0.35, 1.1), randR(-0.25, 0.25),
                            randR(0.28, 0.52), randR(0.7, 1.3) * hScale * grow, randR(0.65, 1.2) * hScale,
                            0.98 * rec.opacity, true);
                    } else if (rnd < 0.85) {
                        // Upward-licking turbulent flame tongues
                        emitFlame(px, gy + 0.05, pz, randR(-0.4, 0.4), randR(1.6, 3.8), randR(-0.4, 0.4),
                            randR(0.38, 0.80), randR(0.6, 1.1) * hScale * grow, randR(1.2, 2.2) * hScale,
                            0.90 * rec.opacity, isCore || Math.random() < 0.55);
                    } else {
                        // Tall soaring licks that swirl upwards
                        emitFlame(px, gy + 0.08, pz, randR(-0.5, 0.5), randR(2.4, 4.6), randR(-0.5, 0.5),
                            randR(0.45, 0.90), randR(0.8, 1.3) * hScale * grow, randR(1.8, 2.9) * hScale,
                            0.82 * rec.opacity, false);
                    }
                }
                // Towering incandescent central fire vortex
                if (Math.random() < 0.38) {
                    emitFlame(rec.fx + randS() * (radius * 0.25), gy + 0.04, rec.fz + randS() * (radius * 0.25),
                        randR(-0.2, 0.2), randR(2.2, 4.2), randR(-0.2, 0.2),
                        randR(0.45, 0.85), randR(1.0, 1.7) * radScale * grow, randR(2.4, 4.2) * radScale,
                        0.98 * rec.opacity, true);
                }
                // Liquid pool boiling glow bed
                rec.bedAcc = (rec.bedAcc || 0) + dt;
                while (rec.bedAcc >= 0.04) {
                    rec.bedAcc -= 0.04;
                    const ang = Math.random() * Math.PI * 2;
                    const rr = Math.sqrt(Math.random()) * radius * 0.88;
                    emitGlow(rec.fx + Math.cos(ang) * rr, gy + randR(0.08, 0.4), rec.fz + Math.sin(ang) * rr,
                        randR(0.28, 0.55), randR(1.2, 2.4) * radScale, randR(1.8, 3.2) * radScale,
                        1, 0.55, 0.14, randR(0.32, 0.55) * rec.opacity, CELL.fireball);
                }
                // Warm radiant ambient glow
                rec.glowAcc += dt;
                while (rec.glowAcc >= 0.035) {
                    rec.glowAcc -= 0.035;
                    const ang = Math.random() * Math.PI * 2;
                    const rr = Math.sqrt(Math.random()) * radius * 0.75;
                    emitGlow(rec.fx + Math.cos(ang) * rr, gy + randR(0.4, 1.2), rec.fz + Math.sin(ang) * rr,
                        randR(0.32, 0.56), randR(3.8, 6.2) * radScale, randR(5.5, 8.5) * radScale,
                        1, 0.46, 0.12, randR(0.16, 0.26) * rec.opacity, CELL.softGlow);
                }
                // Floating fiery embers and sparks rising in thermal updrafts
                rec.emberAcc += dt;
                while (rec.emberAcc >= 0.025) {
                    rec.emberAcc -= 0.025;
                    const ang = Math.random() * Math.PI * 2;
                    const rr = Math.sqrt(Math.random()) * radius * 0.92;
                    emitEmber(rec.fx + Math.cos(ang) * rr, gy + randR(0.15, 0.8), rec.fz + Math.sin(ang) * rr,
                        randR(-1.2, 1.2), randR(2.4, 5.6), randR(-1.2, 1.2),
                        randR(1.2, 2.6), randR(0.09, 0.19), 0.98);
                }
                // Heavy black/dark soot billow column rising above flames
                rec.smokeAcc += dt;
                while (rec.smokeAcc >= 0.045) {
                    rec.smokeAcc -= 0.045;
                    const ang = Math.random() * Math.PI * 2;
                    const rr = Math.sqrt(Math.random()) * radius * 0.78;
                    const smokeKind = Math.random() < 0.65 ? NCELL.billow : NCELL.puffDark;
                    emitSmokePuff(rec.fx + Math.cos(ang) * rr, gy + randR(1.1, 2.4), rec.fz + Math.sin(ang) * rr,
                        randR(-0.35, 0.35), randR(0.9, 2.4), randR(-0.35, 0.35),
                        randR(1.8, 3.2), randR(1.2, 2.2) * radScale, randR(3.2, 5.2) * radScale,
                        randR(0.38, 0.54), 0.28, rec, 0.35, smokeKind);
                }
                // Photorealistic organic light flicker
                if (rec.light) {
                    const l = rec.light.light;
                    l.position.set(rec.fx, gy + 1.2, rec.fz);
                    l.intensity = rec.opacity * (3.0 + Math.sin(a * 21.3) * 0.55 + Math.sin(a * 9.1) * 0.38 + Math.random() * 0.3);
                }
            };
            rec.dispose = function () {
                fireCount = Math.max(0, fireCount - 1);
                handle._disposed = true;
                if (rec.light) { releaseLight(rec.light); rec.light = null; }
                killParticlesOf(rec);
            };
        }

        rec.tick = rec.tick.bind(rec);
        addEffect(rec);
        return handle;
    }

    function spawnSmoke(pos, opts) { return makeVolume('smoke', pos, opts); }
    function spawnFire(pos, opts) { return makeVolume('fire', pos, opts); }

    /* ------------------------------------------------------------------ */
    /* EXPLOSIONS                                                          */
    /* ------------------------------------------------------------------ */
    function spawnExplosion(pos, opts) {
        if (!scene || !pos || typeof THREE === 'undefined') return;
        try {
            opts = opts || {};
            try { pos = pos.clone(); } catch (e) { return; }
            const kind = opts.kind === 'rpg' ? 'rpg' : 'frag';
            const rpg = kind === 'rpg';
            const q = prof.explosionScale;
            // Frag grenades get twice the VISUAL footprint of the RPG blast; the RPG path
            // keeps its old numbers (all three multipliers are 1 when kind === 'rpg').
            const fragScale = rpg ? 1 : 2;     // fireball/flame/smoke sizes & spreads, ring radii, scorch, light reach
            const fragSpeed = rpg ? 1 : 1.28;  // sparks/debris travel further to fill the bigger blast (not 2x)
            const fragCount = rpg ? 1 : 1.35;  // modest density bump only; particle pool caps still hold
            capKind('explosion', prof.explosions);

            const ground = _v3;
            const hasGround = groundPointAt(pos, ground, 10);
            const gy = hasGround ? ground.y : Math.max(0, pos.y - 0.1);

            const slot = acquireLight(rpg ? 0xffb066 : 0xffc880, (rpg ? 15 : 10) * fragScale);
            shakeAccum = Math.min(3, shakeAccum + (rpg ? 1.75 : 1.0));

            // Flash core.
            emitGlow(pos.x, pos.y, pos.z, 0.16, 1.4 * q * fragScale, 6.5 * q * fragScale, 1, 0.98, 0.9, 1, CELL.hot);
            emitGlow(pos.x, pos.y, pos.z, 0.24, 2.2 * q * fragScale, 9.5 * q * fragScale, 1, 0.75, 0.35, 0.8, CELL.glow);
            emitGlow(pos.x, pos.y, pos.z, 0.3, 0.8 * q * fragScale, 5.0 * q * fragScale, 1, 0.95, 0.78, 0.95, CELL.star);
            emitGlow(pos.x, pos.y, pos.z, 0.5, 0.5 * q * fragScale, 14 * q * fragScale, 1, 0.55, 0.18, 0.5, CELL.ring);

            // Fireball mass: round additive blobs (no petal-like rotation) + upright flames.
            const fireN = Math.round((rpg ? 13 : 9) * q * fragCount);
            for (let i = 0; i < fireN; i++) {
                const a = Math.random() * Math.PI * 2;
                const rr = Math.sqrt(Math.random()) * (rpg ? 1.4 : 0.9) * fragScale;
                const hotCore = i % 4 === 0;
                emitGlow(pos.x + Math.cos(a) * rr, pos.y + randR(-0.25, 1.1) * fragScale, pos.z + Math.sin(a) * rr,
                    randR(0.7, 1.25), randR(1.2, 2.4) * (rpg ? 1.4 : 1) * fragScale, randR(4.0, 7.0) * (rpg ? 1.5 : 1) * fragScale,
                    1, hotCore ? 0.85 : 0.68, hotCore ? 0.55 : 0.32, hotCore ? randR(0.75, 0.9) : randR(0.5, 0.72),
                    hotCore ? CELL.hot : CELL.fireball);
            }
            emitGlow(pos.x, pos.y + 0.4 * fragScale, pos.z, 0.5, 1.6 * (rpg ? 1.3 : 1) * fragScale, 9.0 * (rpg ? 1.4 : 1) * fragScale,
                1, 0.88, 0.62, 0.7, CELL.hot);
            const flameN = Math.round((rpg ? 12 : 8) * q * fragCount);
            for (let i = 0; i < flameN; i++) {
                const a = Math.random() * Math.PI * 2;
                const rr = Math.sqrt(Math.random()) * (rpg ? 1.4 : 0.9) * fragScale;
                emitFlame(pos.x + Math.cos(a) * rr, pos.y + randR(-0.1, 0.8) * fragScale, pos.z + Math.sin(a) * rr,
                    Math.cos(a) * randR(0.3, 1.6) * fragScale, randR(2.2, 4.5), Math.sin(a) * randR(0.3, 1.6) * fragScale,
                    randR(0.45, 0.8), randR(0.7, 1.4) * (rpg ? 1.3 : 1) * fragScale, randR(1.3, 2.3) * (rpg ? 1.4 : 1) * fragScale,
                    0.88, Math.random() < 0.5);
            }

            // Spark streaks.
            const sparkN = Math.round((rpg ? 52 : 36) * q * fragCount);
            for (let i = 0; i < sparkN; i++) {
                const a = Math.random() * Math.PI * 2;
                const el = randR(0.05, 1.0);
                const sp = randR(6, 22) * (rpg ? 1.35 : 1) * fragSpeed;
                const hor = Math.sqrt(Math.max(0, 1 - el * el));
                emitSpark(pos.x, pos.y + 0.15, pos.z,
                    Math.cos(a) * hor * sp, el * sp, Math.sin(a) * hor * sp,
                    randR(0.45, 1.15), randR(0.08, 0.18), 1,
                    Math.random() < 0.35 ? [1, 0.94, 0.72] : [1, 0.62, 0.2]);
            }

            // Chunks of debris.
            const debrisN = Math.round((rpg ? 24 : 15) * q * fragCount);
            for (let i = 0; i < debrisN; i++) {
                const a = Math.random() * Math.PI * 2;
                const el = randR(0.15, 1.0);
                const sp = randR(5, 17) * (rpg ? 1.4 : 1) * fragSpeed;
                const hor = Math.sqrt(Math.max(0, 1 - el * el));
                const shade = randR(0.22, 0.55);
                emitDebris(pos.x, pos.y + 0.1, pos.z,
                    Math.cos(a) * hor * sp, el * sp + 1.5, Math.sin(a) * hor * sp,
                    randR(1.1, 2.0), randR(0.06, 0.16), shade,
                    Math.random() < 0.3 ? NCELL.chip : NCELL.debris);
            }

            // Lingering smoke plume.
            const smokeN = Math.round((rpg ? 18 : 14) * q * fragCount);
            for (let i = 0; i < smokeN; i++) {
                const a = Math.random() * Math.PI * 2;
                const rr = Math.sqrt(Math.random()) * (rpg ? 2.8 : 2.0) * fragScale;
                const px = pos.x + Math.cos(a) * rr;
                const pz = pos.z + Math.sin(a) * rr;
                const py = Math.max(gy + 0.3, pos.y) + randR(0.3, 2.4) * fragScale;
                emitSmokePuff(px, py, pz,
                    Math.cos(a) * randR(0.2, 1.0) * fragScale, randR(0.5, 1.8), Math.sin(a) * randR(0.2, 1.0) * fragScale,
                    randR(1.2, 2.0), randR(1.8, 3.0) * (rpg ? 1.25 : 1) * fragScale, randR(4.0, 6.0) * (rpg ? 1.3 : 1) * fragScale,
                    randR(0.30, 0.42), 0.5, null, 0.08,
                    Math.random() < 0.4 ? NCELL.billow : NCELL.puff);
            }

            // Ground shockwave + scorch. Rings are soft-textured and short-lived so
            // they read as a blast wave, never a hard gold line at the horizon.
            if (hasGround) {
                _v1.copy(ground); _v1.y += 0.03;
                spawnShockRing(_v1, _up, (rpg ? 13 : 8) * q * fragScale, 0xffb060, 0.34, 0.12);
                spawnShockRing(_v1, _up, (rpg ? 17 : 11) * q * fragScale, 0xffe2b8, 0.48, 0.08);
                spawnScorchDecal(ground, _up, (rpg ? 6.5 : 4.2) * q * fragScale, 16, 0.45);
            } else {
                _v1.copy(pos);
                spawnShockRing(_v1, _up, (rpg ? 13 : 8) * q * fragScale, 0xffb060, 0.34, 0.1);
            }

            const duration = rpg ? 2.5 : 2.2;
            const peakLight = rpg ? 5.0 : 3.6;
            const rec = {
                kind: 'explosion', age: 0, duration: duration, light: slot, lightReleased: false,
                tick: function (dt) {
                    if (rec._dead) return;
                    if (rec.light && !rec.lightReleased) {
                        const t = clamp01(rec.age / 0.38);
                        const l = rec.light.light;
                        l.position.set(pos.x, pos.y + 0.7, pos.z);
                        l.intensity = peakLight * Math.pow(1 - t, 2.2) * (0.9 + Math.random() * 0.2);
                        if (t >= 1) { releaseLight(rec.light); rec.light = null; rec.lightReleased = true; }
                    }
                    if (rec.age >= rec.duration) killEffect(rec);
                },
                dispose: function () {
                    if (rec.light) { releaseLight(rec.light); rec.light = null; }
                }
            };
            addEffect(rec);
        } catch (e) { /* presentation only */ }
    }

    function spawnFlash(pos, opts) {
        if (!scene || !pos || typeof THREE === 'undefined') return;
        try {
            opts = opts || {};
            try { pos = pos.clone(); } catch (e) { return; }
            const radius = Math.max(1, Number(opts.radius) || 25);
            const slot = acquireLight(0xffffff, 24);
            shakeAccum = Math.min(3, shakeAccum + 0.55);

            emitGlow(pos.x, pos.y, pos.z, 0.14, 1.0, 10.0, 1, 1, 1, 1, CELL.flash);
            emitGlow(pos.x, pos.y, pos.z, 0.2, 0.8, 16.0, 1, 1, 1, 0.9, CELL.star);
            emitGlow(pos.x, pos.y, pos.z, 0.34, 1.4, 22.0, 1, 0.98, 0.94, 0.55, CELL.ringSoft);
            emitGlow(pos.x, pos.y, pos.z, 0.42, 1.2, 5.0, 1, 1, 1, 0.65, CELL.hot);
            const n = Math.round(18 * prof.explosionScale) + 6;
            for (let i = 0; i < n; i++) {
                const a = Math.random() * Math.PI * 2;
                const el = randR(-0.2, 1);
                const sp = randR(4, 14);
                const hor = Math.sqrt(Math.max(0, 1 - el * el));
                emitSpark(pos.x, pos.y, pos.z,
                    Math.cos(a) * hor * sp, el * sp, Math.sin(a) * hor * sp,
                    randR(0.2, 0.5), randR(0.05, 0.12), 0.9, [1, 1, 0.95]);
            }
            const rec = {
                kind: 'flash', age: 0, duration: 1.0, light: slot, lightReleased: false,
                tick: function () {
                    if (rec.light && !rec.lightReleased) {
                        const t = clamp01(rec.age / 0.3);
                        const l = rec.light.light;
                        l.position.set(pos.x, pos.y, pos.z);
                        l.intensity = 30 * Math.pow(1 - t, 2);
                        if (t >= 1) { releaseLight(rec.light); rec.light = null; rec.lightReleased = true; }
                    }
                    if (rec.age >= rec.duration) killEffect(rec);
                },
                dispose: function () {
                    if (rec.light) { releaseLight(rec.light); rec.light = null; }
                }
            };
            addEffect(rec);
        } catch (e) {}
    }

    /* ------------------------------------------------------------------ */
    /* SURFACE IMPACT PUFFS                                                */
    /* ------------------------------------------------------------------ */
    function spawnImpactPuff(pos, normal, opts) {
        if (!scene || !pos || typeof THREE === 'undefined') return;
        try {
            opts = opts || {};
            const surface = opts.surface || 'concrete';
            const speed = clampN(Number(opts.speed) || 1, 0.25, 3.5);
            _v1.copy(normal || _up).normalize();
            const nx = _v1.x, ny = _v1.y, nz = _v1.z;
            const ox = pos.x + nx * 0.03, oy = pos.y + ny * 0.03, oz = pos.z + nz * 0.03;

            let shade, cellA, cellB, sparky;
            if (surface === 'metal') { shade = 0.62; cellA = NCELL.puffTiny; cellB = NCELL.chip; sparky = true; }
            else if (surface === 'wood') { shade = 0.42; cellA = NCELL.dust; cellB = NCELL.splinter; sparky = false; }
            else if (surface === 'ground') { shade = 0.4; cellA = NCELL.dirt; cellB = NCELL.chip; sparky = false; }
            else { shade = 0.66; cellA = NCELL.dust; cellB = NCELL.chip; sparky = false; }

            const puffN = Math.round((4 + Math.random() * 4) * (0.6 + speed * 0.5));
            for (let i = 0; i < puffN; i++) {
                const sx = randS(), sy = randS(), sz = randS();
                const side = randR(0.4, 2.2) * speed;
                const p = emitNormalSprite(
                    ox + nx * randR(0, 0.15), oy + ny * randR(0, 0.15), oz + nz * randR(0, 0.15),
                    randR(0.35, 0.8), randR(0.12, 0.26), randR(0.5, 1.2),
                    shade, shade * (surface === 'wood' ? 0.86 : 0.98), shade * (surface === 'wood' ? 0.7 : 1),
                    randR(0.35, 0.62), cellA, 0.06
                );
                if (p) {
                    p.vx = nx * side * 0.6 + sx * side;
                    p.vy = ny * side * 0.6 + sy * side * 0.7 + 0.4;
                    p.vz = nz * side * 0.6 + sz * side;
                }
            }
            const debrisN = Math.round(3 + speed * 2.5);
            for (let i = 0; i < debrisN; i++) {
                const sx = randS(), sy = randS(), sz = randS();
                const sp = randR(1.4, 4.2) * speed;
                emitDebris(ox, oy, oz,
                    nx * sp * 0.7 + sx * sp, ny * sp * 0.7 + Math.abs(sy) * sp * 0.8 + 0.8, nz * sp * 0.7 + sz * sp,
                    randR(0.6, 1.1), randR(0.03, 0.07), randR(0.22, 0.5), cellB);
            }
            if (sparky) {
                const sn = Math.round(6 + speed * 4);
                for (let i = 0; i < sn; i++) {
                    const sx = randS(), sy = randS(), sz = randS();
                    const sp = randR(2.5, 8) * speed;
                    emitSpark(ox, oy, oz,
                        nx * sp * 0.7 + sx * sp, ny * sp * 0.7 + Math.abs(sy) * sp, nz * sp * 0.7 + sz * sp,
                        randR(0.18, 0.5), randR(0.04, 0.09), 1, [1, 0.86, 0.5]);
                }
            }
            const rec = {
                kind: 'impact', age: 0, duration: 1.1,
                tick: function () { if (rec.age >= rec.duration) killEffect(rec); },
                dispose: function () {}
            };
            addEffect(rec);
        } catch (e) {}
    }

    /* ------------------------------------------------------------------ */
    /* TRAILS (throwables + rockets)                                       */
    /* ------------------------------------------------------------------ */
    function dummyTrailHandle() {
        return { stop: function () {}, dispose: function () {}, setPosition: function () {} };
    }

    function spawnThrowTrail(object3D, id) {
        if (!scene || !object3D || typeof THREE === 'undefined') return dummyTrailHandle();
        try {
            capKind('trail', Math.max(2, prof.maxTrails));
            trailCount++;
            const fiery = id === 'molotov';
            const white = id === 'smoke' || id === 'flashbang';
            const rec = {
                kind: 'trail', target: object3D, id: id, age: 0, duration: 1e9,
                stopped: false, stopAt: 0, smokeAcc: 0, sparkAcc: 0, stoppedTimer: 0,
                tick: function (dt) {
                    if (!rec.target || !rec.target.parent) { killEffect(rec); return; }
                    rec.target.getWorldPosition(_v1);
                    rec.smokeAcc += dt;
                    rec.sparkAcc += dt;
                    const interval = fiery ? 0.028 : 0.05;
                    while (rec.smokeAcc >= interval) {
                        rec.smokeAcc -= interval;
                        if (fiery) {
                            emitFlame(_v1.x + randS() * 0.03, _v1.y + randS() * 0.03, _v1.z + randS() * 0.03,
                                randS() * 0.2, randR(0.2, 0.7), randS() * 0.2,
                                randR(0.18, 0.32), randR(0.1, 0.18), randR(0.14, 0.24), 0.8, true);
                        } else {
                            emitSmokePuff(_v1.x + randS() * 0.04, _v1.y + randS() * 0.04, _v1.z + randS() * 0.04,
                                randS() * 0.12, randR(0.02, 0.2), randS() * 0.12,
                                randR(0.45, 0.8), randR(0.08, 0.15), randR(0.3, 0.55),
                                white ? 0.72 : 0.58, fiery ? 0.3 : 0.26, null, 0.05, NCELL.puffTiny);
                        }
                    }
                    if (rec.sparkAcc >= (fiery ? 0.05 : 0.13)) {
                        rec.sparkAcc = 0;
                        if (fiery) {
                            emitEmber(_v1.x, _v1.y, _v1.z, randS() * 0.4, randR(0.4, 1.2), randS() * 0.4,
                                randR(0.3, 0.6), randR(0.03, 0.06), 0.85);
                            emitSpark(_v1.x, _v1.y, _v1.z, randS() * 0.5, randR(0.3, 1.0), randS() * 0.5,
                                randR(0.15, 0.3), randR(0.03, 0.06), 0.8, [1, 0.6, 0.15]);
                        } else {
                            emitSpark(_v1.x, _v1.y, _v1.z, randS() * 0.5, randR(0.2, 1.2), randS() * 0.5,
                                randR(0.12, 0.26), randR(0.02, 0.05), 0.7, [1, 0.8, 0.4]);
                        }
                    }
                },
                dispose: function () {
                    trailCount = Math.max(0, trailCount - 1);
                    rec.target = null;
                }
            };
            addEffect(rec);
            return {
                stop: function () { rec.stopped = true; killEffect(rec); },
                dispose: function () { killEffect(rec); }
            };
        } catch (e) {
            return dummyTrailHandle();
        }
    }

    function spawnRocketTrail(object3D) {
        if (!scene || !object3D || typeof THREE === 'undefined') return dummyTrailHandle();
        try {
            capKind('trail', Math.max(2, prof.maxTrails));
            trailCount++;
            const rec = {
                kind: 'trail', target: object3D, age: 0, duration: 1e9,
                stopped: false, stoppedTimer: 0, smokeAcc: 0, hotAcc: 0, sparkAcc: 0,
                px: 0, py: 0, pz: 0, hasPrev: false,
                tick: function (dt) {
                    if (!rec.target || !rec.target.parent) { killEffect(rec); return; }
                    rec.target.getWorldPosition(_v1);
                    let dx = 0, dy = 0, dz = 0;
                    if (rec.hasPrev) {
                        dx = _v1.x - rec.px; dy = _v1.y - rec.py; dz = _v1.z - rec.pz;
                    }
                    rec.px = _v1.x; rec.py = _v1.y; rec.pz = _v1.z; rec.hasPrev = true;
                    const bx = _v1.x - dx * 1.2, by = _v1.y - dy * 1.2, bz = _v1.z - dz * 1.2;

                    rec.hotAcc += dt;
                    while (rec.hotAcc >= 0.012) {
                        rec.hotAcc -= 0.012;
                        emitGlow(bx + randS() * 0.05, by + randS() * 0.05, bz + randS() * 0.05,
                            randR(0.09, 0.17), randR(0.22, 0.4), randR(0.5, 0.95),
                            1, 0.9, 0.72, 0.95, Math.random() < 0.4 ? CELL.hot : CELL.flame);
                    }
                    rec.smokeAcc += dt;
                    while (rec.smokeAcc >= 0.026) {
                        rec.smokeAcc -= 0.026;
                        emitSmokePuff(bx + randS() * 0.06, by + randS() * 0.06, bz + randS() * 0.06,
                            randS() * 0.25, randR(0.05, 0.4), randS() * 0.25,
                            randR(0.7, 1.3), randR(0.24, 0.45), randR(0.85, 1.5),
                            randR(0.42, 0.62), 0.4, null, 0.05, NCELL.puff);
                    }
                    rec.sparkAcc += dt;
                    while (rec.sparkAcc >= 0.05) {
                        rec.sparkAcc -= 0.05;
                        emitSpark(bx, by, bz, randS() * 1.4, randR(-1.2, 0.6), randS() * 1.4,
                            randR(0.18, 0.4), randR(0.03, 0.07), 0.85, [1, 0.7, 0.25]);
                    }
                },
                dispose: function () {
                    trailCount = Math.max(0, trailCount - 1);
                    rec.target = null;
                }
            };
            addEffect(rec);
            return {
                stop: function () { rec.stopped = true; killEffect(rec); },
                dispose: function () { killEffect(rec); }
            };
        } catch (e) {
            return dummyTrailHandle();
        }
    }

    /* ------------------------------------------------------------------ */
    /* AURAS (golden apple / adrenaline)                                   */
    /* ------------------------------------------------------------------ */
    function spawnAura(object3D, color, gold) {
        if (!scene || !object3D || typeof THREE === 'undefined') return { stop: function () {}, dispose: function () {} };
        try {
            capKind('aura', 6);
            auraCount++;
            /* Targets may be a camera (eye height) or a player/root object at foot
               height — lift the aura to chest level for foot-origin targets. */
            const eyeLike = !!(object3D.isCamera || object3D.isPerspectiveCamera);
            const rec = {
                kind: 'aura', target: object3D, age: 0, duration: 1e9,
                stopped: false, stoppedTimer: 0, acc: 0, ringAcc: 0,
                tick: function (dt) {
                    if (!rec.target || !rec.target.parent) { killEffect(rec); return; }
                    rec.target.getWorldPosition(_v1);
                    const auraY = eyeLike ? _v1.y - 0.5 : _v1.y + 0.85;
                    rec.acc += dt;
                    const interval = prof.auraRate;
                    while (rec.acc >= interval) {
                        rec.acc -= interval;
                        const a = Math.random() * Math.PI * 2;
                        const rr = randR(0.22, 0.44);
                        const px = _v1.x + Math.cos(a) * rr;
                        const pz = _v1.z + Math.sin(a) * rr;
                        const py = auraY + randR(-0.3, 0.45);
                        if (gold) {
                            emitGlow(px, py, pz, randR(0.5, 1.0), randR(0.16, 0.3), randR(0.05, 0.1),
                                1, 0.84, 0.4, randR(0.75, 0.95), CELL.gold);
                            if (Math.random() < 0.3) {
                                emitGlow(px, py, pz, randR(0.4, 0.7), randR(0.1, 0.18), 0.03, 1, 0.78, 0.22, 0.7, CELL.star);
                            }
                        } else {
                            const tang = a + Math.PI / 2;
                            const sp = randR(0.8, 1.6);
                            const p = emitGlow(px, py + randR(0, 0.25), pz, randR(0.3, 0.6), randR(0.14, 0.26), randR(0.03, 0.07),
                                0.5, 0.96, 1, randR(0.6, 0.85), CELL.cyan);
                            if (p) {
                                p.vx = Math.cos(tang) * sp;
                                p.vy = randR(0.15, 0.55);
                                p.vz = Math.sin(tang) * sp;
                                p.drag = 0.9;
                            }
                        }
                    }
                    rec.ringAcc += dt;
                    if (rec.ringAcc >= 1.1) {
                        rec.ringAcc = 0;
                        emitGlow(_v1.x, _v1.y + (eyeLike ? -0.9 : 0.03), _v1.z, 0.6, 0.4, 1.4,
                            gold ? 1 : 0.4, gold ? 0.85 : 0.95, gold ? 0.35 : 1, gold ? 0.3 : 0.22, CELL.ringSoft);
                    }
                },
                dispose: function () {
                    auraCount = Math.max(0, auraCount - 1);
                    rec.target = null;
                }
            };
            addEffect(rec);
            return {
                stop: function () { rec.stopped = true; killEffect(rec); },
                dispose: function () { killEffect(rec); }
            };
        } catch (e) {
            return { stop: function () {}, dispose: function () {} };
        }
    }

    function spawnGoldenAura(object3D) { return spawnAura(object3D, 0xf2c53d, true); }
    function spawnAdrenalineAura(object3D) { return spawnAura(object3D, 0x36e0ff, false); }

    /* ------------------------------------------------------------------ */
    /* WORLD PROPS / SMALL BURSTS                                          */
    /* ------------------------------------------------------------------ */
    function spawnAmmoCrate(pos) {
        if (!scene || !pos || typeof THREE === 'undefined') return;
        try {
            try { pos = pos.clone(); } catch (e) { return; }
            const root = new THREE.Group();
            const crate = buildUtilityMesh('ammobox');
            if (crate) { crate.scale.multiplyScalar(1.35); root.add(crate); }
            root.position.copy(pos);
            root.position.y += 0.19;
            const baseY = root.position.y;
            scene.add(root);

            const slot = acquireLight(0x59d1ff, 8);
            const rec = {
                kind: 'crate', age: 0, duration: 25, root: root, light: slot,
                opacity: 1, beaconAcc: 0, ringAcc: 0,
                tick: function (dt) {
                    if (rec.age >= rec.duration) { killEffect(rec); return; }
                    root.position.y = baseY + Math.sin(rec.age * 2.1) * 0.035;
                    root.rotation.y += dt * 0.55;
                    rec.beaconAcc += dt;
                    while (rec.beaconAcc >= 0.055) {
                        rec.beaconAcc -= 0.055;
                        emitGlow(
                            pos.x + randS() * 0.18, root.position.y + randR(0.05, 0.35) + Math.random() * 0.9, pos.z + randS() * 0.18,
                            randR(0.55, 0.95), randR(0.28, 0.55), randR(0.16, 0.3),
                            0.35, 0.85, 1, 0.42, CELL.softGlow
                        );
                    }
                    rec.ringAcc += dt;
                    if (rec.ringAcc >= 0.9) {
                        rec.ringAcc = 0;
                        emitGlow(pos.x, pos.y + 0.03, pos.z, 0.7, 0.3, 2.1, 0.35, 0.85, 1, 0.4, CELL.ringSoft);
                    }
                    if (rec.light) {
                        const l = rec.light.light;
                        l.position.set(pos.x, root.position.y + 0.5, pos.z);
                        l.intensity = 1.6 + Math.sin(rec.age * 4.2) * 0.5;
                    }
                },
                dispose: function () {
                    if (rec.light) { releaseLight(rec.light); rec.light = null; }
                    disposeObjectTree(root);
                }
            };
            addEffect(rec);
        } catch (e) {}
    }

    function spawnHealBurst(pos) {
        if (!scene || !pos || typeof THREE === 'undefined') return;
        try {
            try { pos = pos.clone(); } catch (e) { return; }
            const slot = acquireLight(0x7dffc0, 8);
            emitGlow(pos.x, pos.y + 0.1, pos.z, 0.5, 0.4, 2.6, 0.35, 1, 0.62, 0.75, CELL.softGlow);
            emitGlow(pos.x, pos.y + 0.1, pos.z, 0.7, 0.6, 3.4, 0.5, 1, 0.7, 0.4, CELL.ringSoft);
            for (let i = 0; i < 10; i++) {
                const a = Math.random() * Math.PI * 2;
                const rr = randR(0.15, 0.55);
                emitGlow(pos.x + Math.cos(a) * rr, pos.y + randR(-0.2, 0.5), pos.z + Math.sin(a) * rr,
                    randR(0.5, 1.0), randR(0.07, 0.15), randR(0.02, 0.05), 0.5, 1, 0.7, 0.9,
                    Math.random() < 0.5 ? CELL.gold : CELL.dot);
            }
            for (let i = 0; i < 8; i++) {
                const a = Math.random() * Math.PI * 2;
                const rr = randR(0.1, 0.5);
                const p = emitNormalSprite(pos.x + Math.cos(a) * rr, pos.y + randR(-0.3, 0.2), pos.z + Math.sin(a) * rr,
                    randR(0.6, 1.0), 0.12, 0.32, 0.55, 1, 0.7, 0.8, NCELL.heal, 0.1);
                if (p) { p.vy = randR(0.4, 1.3); p.vx = Math.cos(a) * 0.2; p.vz = Math.sin(a) * 0.2; }
            }
            const rec = {
                kind: 'heal', age: 0, duration: 1.2, light: slot, released: false,
                tick: function () {
                    if (rec.light) {
                        const t = clamp01(rec.age / 0.4);
                        rec.light.light.position.set(pos.x, pos.y + 0.4, pos.z);
                        rec.light.light.intensity = 3.0 * Math.pow(1 - t, 2);
                        if (t >= 1) { releaseLight(rec.light); rec.light = null; }
                    }
                    if (rec.age >= rec.duration) killEffect(rec);
                },
                dispose: function () { if (rec.light) { releaseLight(rec.light); rec.light = null; } }
            };
            addEffect(rec);
        } catch (e) {}
    }

    function spawnExtractSmoke(pos) {
        if (!scene || !pos || typeof THREE === 'undefined') return;
        try {
            for (let i = 0; i < 14; i++) {
                const a = Math.random() * Math.PI * 2;
                const rr = Math.sqrt(Math.random()) * 1.1;
                emitSmokePuff(pos.x + Math.cos(a) * rr, pos.y + randR(0.05, 0.6), pos.z + Math.sin(a) * rr,
                    Math.cos(a) * randR(0.2, 1.0), randR(0.1, 0.6), Math.sin(a) * randR(0.2, 1.0),
                    randR(0.7, 1.4), randR(0.18, 0.4), randR(0.7, 1.5),
                    randR(0.5, 0.7), 0.42, null, 0.1, i % 2 ? NCELL.dust : NCELL.puff);
            }
            const rec = {
                kind: 'extract', age: 0, duration: 1.6,
                tick: function () { if (rec.age >= rec.duration) killEffect(rec); },
                dispose: function () {}
            };
            addEffect(rec);
        } catch (e) {}
    }

    function disposeObject(obj) {
        try { disposeObjectTree(obj); } catch (e) {}
    }
    /* ------------------------------------------------------------------ */
    /* AUDIO — layered procedural Web Audio                                */
    /* ------------------------------------------------------------------ */
    const AUDIO_NAMES = [
        'select', 'throw', 'bounce', 'grenade_fuse', 'explosion', 'explosion_rpg',
        'rpg_launch', 'rocket_flight', 'smoke_pop', 'smoke_hiss', 'glass_break',
        'fire_ignite', 'fire_crackle', 'flashbang', 'tinnitus', 'medkit', 'syringe',
        'golden_apple', 'ammo_box', 'ammo_refill', 'blast_hit', 'empty', 'ui_deny'
    ];
    const MAX_VOICES = 8;
    const MAX_LOOPS = 3;

    let ownAudioCtx = null;
    const AG = { ctx: null, comp: null, out: null, manualVol: 1 };
    const voices = [];
    const loops = [];
    const endingLoops = [];
    const audioCache = new WeakMap();
    const _sp = { att: 1, pan: 0, lp: 18000 };

    function getGameVolume() {
        try {
            if (typeof gameSettings !== 'undefined' && gameSettings && typeof gameSettings.volume === 'number') {
                return clampN(gameSettings.volume, 0, 1);
            }
        } catch (e) {}
        return 1;
    }

    function safeAudioCtx() {
        try {
            if (typeof audioCtx !== 'undefined' && audioCtx && audioCtx.state !== 'closed') return audioCtx;
        } catch (e) {}
        try {
            if (typeof initAudioContext === 'function') initAudioContext();
            if (typeof audioCtx !== 'undefined' && audioCtx && audioCtx.state !== 'closed') return audioCtx;
        } catch (e) {}
        try {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (AC) {
                if (!ownAudioCtx || ownAudioCtx.state === 'closed') ownAudioCtx = new AC();
                return ownAudioCtx;
            }
        } catch (e) {}
        return null;
    }

    function ensureAudioGraph() {
        const ctx = safeAudioCtx();
        if (!ctx) return null;
        try {
            let expectedOut = ctx.destination;
            try {
                if (typeof masterGain !== 'undefined' && masterGain) expectedOut = masterGain;
            } catch (e) {}
            if (AG.ctx !== ctx || !AG.comp) {
                AG.ctx = ctx;
                AG.comp = null;
                const comp = ctx.createDynamicsCompressor();
                comp.threshold.value = -20;
                comp.knee.value = 26;
                comp.ratio.value = 5;
                comp.attack.value = 0.004;
                comp.release.value = 0.24;
                AG.comp = comp;
                AG.out = null;
            }
            if (AG.out !== expectedOut) {
                try { AG.comp.disconnect(); } catch (e) {}
                try { AG.comp.connect(expectedOut); } catch (e) {}
                AG.out = expectedOut;
                AG.manualVol = (expectedOut === ctx.destination) ? getGameVolume() : 1;
            }
            if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
            return AG;
        } catch (e) {
            return null;
        }
    }

    function spatialTo(pos) {
        _sp.att = 1;
        _sp.pan = 0;
        _sp.lp = 18000;
        if (!pos || !camera) return;
        try {
            camera.getWorldPosition(_camPos);
            const dx = pos.x - _camPos.x;
            const dy = pos.y - _camPos.y;
            const dz = pos.z - _camPos.z;
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            _sp.att = clampN(1 / (1 + Math.max(0, dist - 2.5) * 0.115), 0.035, 1);
            _sp.lp = clampN(18000 - dist * 330, 1500, 18000);
            if (dist > 0.35) {
                const e = camera.matrixWorld.elements;
                const rz = (dx * e[0] + dy * e[1] + dz * e[2]) / dist;
                _sp.pan = clampN(rz * 0.85, -0.9, 0.9);
            }
        } catch (e) {}
    }

    function audioBuffers(ctx) {
        let cache = audioCache.get(ctx);
        if (cache) return cache;
        cache = {};
        try {
            const sr = ctx.sampleRate;
            const whiteLen = Math.floor(sr * 2);
            const white = ctx.createBuffer(1, whiteLen, sr);
            const wd = white.getChannelData(0);
            for (let i = 0; i < whiteLen; i++) wd[i] = Math.random() * 2 - 1;
            cache.white = white;

            const crLen = Math.floor(sr * 1.6);
            const crackle = ctx.createBuffer(1, crLen, sr);
            const cd = crackle.getChannelData(0);
            for (let i = 0; i < crLen; i++) cd[i] = (Math.random() * 2 - 1) * 0.012;
            for (let p = 0; p < 110; p++) {
                const at = Math.floor(Math.random() * (crLen - 400));
                const popLen = 60 + Math.floor(Math.random() * 260);
                const amp = Math.random() * 0.9 * (0.2 + Math.random() * 0.8);
                for (let i = 0; i < popLen; i++) {
                    const decay = Math.exp(-i / (popLen * 0.24));
                    cd[at + i] += (Math.random() * 2 - 1) * amp * decay;
                }
            }
            for (let i = 0; i < crLen; i++) {
                const v = cd[i];
                cd[i] = v < -1 ? -1 : (v > 1 ? 1 : v);
            }
            cache.crackle = crackle;
        } catch (e) {
            cache.white = null;
            cache.crackle = null;
        }
        audioCache.set(ctx, cache);
        return cache;
    }

    function beginVoice(opts) {
        const g = ensureAudioGraph();
        if (!g) return null;
        if (voices.length >= MAX_VOICES) return null;
        try {
            const ctx = g.ctx;
            const delay = Math.max(0, Number(opts && opts.delay) || 0);
            const t = ctx.currentTime + delay;
            const gainOpt = clampN(Number(opts && opts.gain !== undefined ? opts.gain : 1), 0.0001, 4);
            spatialTo(opts && opts.pos);
            const target = Math.max(0.0002, _sp.att * gainOpt * AG.manualVol);

            const mix = ctx.createGain();
            mix.gain.setValueAtTime(0.0001, t);
            mix.gain.linearRampToValueAtTime(target, t + 0.008);

            let panner = null;
            if (ctx.createStereoPanner && Math.abs(_sp.pan) > 0.01) {
                try {
                    panner = ctx.createStereoPanner();
                    panner.pan.setValueAtTime(_sp.pan, t);
                    mix.connect(panner);
                } catch (e) { panner = null; }
            }
            let filter = null;
            try {
                filter = ctx.createBiquadFilter();
                filter.type = 'lowpass';
                filter.frequency.setValueAtTime(_sp.lp, t);
                filter.Q.value = 0.35;
            } catch (e) { filter = null; }

            let node = panner || mix;
            if (filter) { node.connect(filter); node = filter; }
            node.connect(g.comp);

            const v = {
                ctx: ctx, t: t, mix: mix, panner: panner, filter: filter,
                chain: [mix, panner, filter], sources: [], pending: 0, dead: false
            };
            voices.push(v);
            return v;
        } catch (e) {
            return null;
        }
    }

    function endVoice(v) {
        if (!v || v.dead) return;
        v.dead = true;
        for (let i = 0; i < v.chain.length; i++) {
            if (v.chain[i]) { try { v.chain[i].disconnect(); } catch (e) {} }
        }
        for (let i = 0; i < v.sources.length; i++) { try { v.sources[i].stop(); } catch (e) {} }
        const idx = voices.indexOf(v);
        if (idx !== -1) { voices[idx] = voices[voices.length - 1]; voices.pop(); }
    }

    function attachSource(v, src, nodes) {
        v.sources.push(src);
        v.pending++;
        src.onended = function () {
            try { src.disconnect(); } catch (e) {}
            if (nodes) for (let i = 0; i < nodes.length; i++) { try { nodes[i].disconnect(); } catch (e) {} }
            v.pending--;
            if (v.pending <= 0) endVoice(v);
        };
    }

    function vOsc(v, type, f0, f1, tOff, dur, peak, attack) {
        try {
            const ctx = v.ctx, t = v.t + (tOff || 0);
            if (dur <= 0) return;
            const osc = ctx.createOscillator();
            osc.type = type || 'sine';
            osc.frequency.setValueAtTime(Math.max(4, f0), t);
            if (f1 && f1 !== f0) osc.frequency.exponentialRampToValueAtTime(Math.max(4, f1), t + dur);
            const gn = ctx.createGain();
            const a = attack === undefined ? 0.006 : attack;
            gn.gain.setValueAtTime(0.0001, t);
            gn.gain.linearRampToValueAtTime(Math.max(0.0002, peak), t + a);
            gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            osc.connect(gn);
            gn.connect(v.mix);
            osc.start(t);
            osc.stop(t + dur + 0.02);
            attachSource(v, osc, [gn]);
        } catch (e) {}
    }

    function vNoise(v, buf, tOff, dur, peak, ftype, f0, f1, q, attack) {
        try {
            if (!buf) return;
            const ctx = v.ctx, t = v.t + (tOff || 0);
            if (dur <= 0) return;
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.loop = dur > buf.duration;
            const filt = ctx.createBiquadFilter();
            filt.type = ftype || 'lowpass';
            filt.frequency.setValueAtTime(Math.max(20, f0 || 1200), t);
            if (f1 && f1 !== f0) filt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
            filt.Q.value = q === undefined ? 0.7 : q;
            const gn = ctx.createGain();
            const a = attack === undefined ? 0.005 : attack;
            gn.gain.setValueAtTime(0.0001, t);
            gn.gain.linearRampToValueAtTime(Math.max(0.0002, peak), t + a);
            gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            src.connect(filt);
            filt.connect(gn);
            gn.connect(v.mix);
            src.start(t);
            src.stop(t + dur + 0.02);
            attachSource(v, src, [filt, gn]);
        } catch (e) {}
    }

    function pitch(opts, base) {
        const r = opts && typeof opts.rate === 'number' ? clampN(opts.rate, 0.5, 2) : 1;
        return base * r;
    }

    /* --- individual sound designs ------------------------------------ */
    function sfxSelect(v, opts, buf) {
        vOsc(v, 'sine', pitch(opts, 1180), pitch(opts, 1560), 0, 0.07, 0.16, 0.004);
        vOsc(v, 'sine', pitch(opts, 2360), pitch(opts, 2100), 0, 0.045, 0.06, 0.003);
        vNoise(v, buf.white, 0, 0.02, 0.05, 'highpass', 4200, 4200, 0.7, 0.002);
    }

    function sfxThrow(v, opts, buf) {
        const r = opts && opts.rate ? clampN(opts.rate, 0.7, 1.4) : 1;
        vNoise(v, buf.white, 0, 0.2, 0.24, 'bandpass', 620 * r, 1900 * r, 1.1, 0.02);
        vOsc(v, 'sine', 175 * r, 92 * r, 0, 0.16, 0.28, 0.004);
        vNoise(v, buf.white, 0.01, 0.11, 0.14, 'lowpass', 420, 180, 0.6, 0.006);
        vOsc(v, 'triangle', 420 * r, 300 * r, 0.02, 0.09, 0.05, 0.003);
    }

    function sfxBounce(v, opts, buf) {
        const material = (opts && opts.material) || 'concrete';
        const r = pitch(opts, 1) * randR(0.9, 1.12);
        const lvl = randR(0.85, 1.15);
        if (material === 'metal') {
            vOsc(v, 'triangle', 1500 * r, 940 * r, 0, 0.09, 0.3 * lvl, 0.002);
            vOsc(v, 'sine', 2650 * r, 2200 * r, 0.004, 0.06, 0.13 * lvl, 0.002);
            vNoise(v, buf.white, 0, 0.05, 0.22 * lvl, 'highpass', 3200, 3200, 0.8, 0.002);
        } else if (material === 'wood') {
            vOsc(v, 'triangle', 430 * r, 250 * r, 0, 0.13, 0.32 * lvl, 0.003);
            vNoise(v, buf.white, 0, 0.09, 0.2 * lvl, 'bandpass', 900 * r, 620 * r, 1.4, 0.003);
        } else if (material === 'ground' || material === 'dirt') {
            vNoise(v, buf.white, 0, 0.15, 0.34 * lvl, 'lowpass', 420, 160, 0.6, 0.004);
            vOsc(v, 'sine', 88 * r, 60 * r, 0, 0.13, 0.2 * lvl, 0.004);
        } else {
            vNoise(v, buf.white, 0, 0.12, 0.38 * lvl, 'lowpass', 780, 260, 0.7, 0.003);
            vOsc(v, 'sine', 132 * r, 84 * r, 0, 0.1, 0.22 * lvl, 0.003);
        }
    }

    function sfxGrenadeFuse(v, opts, buf) {
        const r = pitch(opts, 1) * randR(0.97, 1.05);
        vOsc(v, 'square', 2100 * r, 1980 * r, 0, 0.055, 0.1, 0.002);
        vOsc(v, 'sine', 1050 * r, 1050 * r, 0, 0.045, 0.06, 0.002);
        vNoise(v, buf.white, 0, 0.07, 0.07, 'highpass', 4600, 4600, 0.8, 0.002);
    }

    function sfxExplosion(v, opts, buf, big) {
        const r = opts && opts.rate ? clampN(opts.rate, 0.8, 1.25) : randR(0.94, 1.06);
        // sub kick
        vOsc(v, 'sine', (big ? 105 : 120) * r, (big ? 26 : 32) * r, 0, big ? 1.15 : 0.85, big ? 1.0 : 0.8, 0.003);
        // body noise
        vNoise(v, buf.white, 0, big ? 1.9 : 1.35, big ? 0.95 : 0.75, 'lowpass', (big ? 1500 : 1000) * r, (big ? 45 : 65) * r, 0.9, 0.004);
        // low thump layer
        vNoise(v, buf.white, 0.015, big ? 0.75 : 0.55, big ? 0.5 : 0.38, 'lowpass', 320, 110, 0.7, 0.008);
        // crackle transients
        for (let i = 0; i < (big ? 7 : 5); i++) {
            vNoise(v, buf.white, randR(0.01, 0.28), randR(0.02, 0.05), randR(0.18, 0.36),
                'highpass', randR(900, 3600), randR(1400, 5200), 0.8, 0.0015);
        }
        // debris / metal ring tail
        vOsc(v, 'triangle', 820 * r, 300 * r, randR(0.12, 0.22), 0.5, 0.09, 0.01);
        if (big) {
            vNoise(v, buf.white, 0.1, 2.0, 0.45, 'lowpass', 220, 55, 0.8, 0.06);
            vOsc(v, 'sine', 48, 30, 0.05, 1.6, 0.45, 0.02);
        }
    }

    function sfxRpgLaunch(v, opts, buf) {
        const r = pitch(opts, 1);
        vNoise(v, buf.white, 0, 0.5, 0.5, 'bandpass', 300 * r, 1250 * r, 0.9, 0.01);
        vOsc(v, 'sawtooth', 210 * r, 48 * r, 0, 0.32, 0.5, 0.003);
        vNoise(v, buf.white, 0.02, 0.18, 0.4, 'lowpass', 1600, 500, 0.7, 0.004);
        vOsc(v, 'square', 1180 * r, 900 * r, 0.04, 0.035, 0.12, 0.002);
        vNoise(v, buf.white, 0.05, 0.85, 0.2, 'bandpass', 700, 2400, 1.2, 0.09);
    }

    function sfxSmokePop(v, opts, buf) {
        const r = pitch(opts, 1);
        vNoise(v, buf.white, 0, 0.1, 0.55, 'bandpass', 1100 * r, 700 * r, 1.4, 0.002);
        vOsc(v, 'sine', 210 * r, 76 * r, 0, 0.14, 0.3, 0.003);
        // hiss tail
        vNoise(v, buf.white, 0.02, 0.7, 0.16, 'highpass', 1800 * r, 2600 * r, 0.8, 0.1);
    }

    function sfxGlassBreak(v, opts, buf) {
        const n = 4 + (Math.random() * 3 | 0);
        for (let i = 0; i < n; i++) {
            const off = randR(0, 0.16);
            vNoise(v, buf.white, off, randR(0.02, 0.06), randR(0.16, 0.32), 'highpass', randR(2400, 5200), randR(3600, 7000), 0.9, 0.0015);
        }
        const tinkles = [3300, 2740, 4120, 2980];
        for (let i = 0; i < 4; i++) {
            vOsc(v, 'sine', tinkles[i] * randR(0.96, 1.04), tinkles[i] * 0.94, randR(0.02, 0.2), randR(0.06, 0.14), randR(0.05, 0.11), 0.002);
        }
        vOsc(v, 'sine', 130, 74, 0, 0.12, 0.22, 0.003);
        vNoise(v, buf.white, 0, 0.1, 0.24, 'lowpass', 700, 200, 0.7, 0.002);
    }

    function sfxFireIgnite(v, opts, buf) {
        const r = pitch(opts, 1);
        vNoise(v, buf.white, 0, 0.55, 0.5, 'bandpass', 380 * r, 1550 * r, 1.1, 0.05);
        vNoise(v, buf.white, 0, 0.42, 0.34, 'lowpass', 320, 140, 0.7, 0.02);
        for (let i = 0; i < 6; i++) {
            vNoise(v, buf.white, randR(0.02, 0.35), randR(0.02, 0.06), randR(0.12, 0.3), 'highpass', randR(1200, 3000), randR(1800, 4200), 0.9, 0.001);
        }
        vOsc(v, 'sine', 92, 54, 0, 0.45, 0.16, 0.04);
    }

    function sfxFlashbang(v, opts, buf) {
        const r = pitch(opts, 1);
        // enormous transient
        vNoise(v, buf.white, 0, 0.28, 1.0, 'lowpass', 6800 * r, 900 * r, 0.8, 0.0015);
        vOsc(v, 'sine', 190 * r, 36 * r, 0, 0.45, 0.8, 0.002);
        vNoise(v, buf.white, 0.002, 0.12, 0.7, 'highpass', 5200, 3800, 0.7, 0.001);
        // ringing
        vOsc(v, 'sine', 3420 * r, 3380 * r, 0.01, 1.15, 0.16, 0.006);
        vOsc(v, 'sine', 5140 * r, 5080 * r, 0.01, 0.7, 0.05, 0.006);
        // room slap-back
        vNoise(v, buf.white, 0.22, 0.35, 0.16, 'bandpass', 1500, 900, 1.0, 0.01);
        vOsc(v, 'sine', 1450 * r, 1300 * r, 0.24, 0.4, 0.05, 0.02);
    }

    function sfxMedkit(v, opts, buf) {
        vNoise(v, buf.white, 0, 0.28, 0.24, 'bandpass', 2100, 1500, 1.3, 0.01);
        vNoise(v, buf.white, 0.18, 0.16, 0.18, 'bandpass', 2600, 2000, 1.4, 0.01);
        vNoise(v, buf.white, 0.05, 0.09, 0.1, 'highpass', 4200, 4200, 0.8, 0.01);
        vOsc(v, 'sine', 587.33, 587.33, 0.1, 0.22, 0.14, 0.01);
        vOsc(v, 'sine', 880, 880, 0.22, 0.34, 0.13, 0.01);
        vOsc(v, 'triangle', 1174.66, 1174.66, 0.3, 0.28, 0.05, 0.01);
    }

    function sfxSyringe(v, opts, buf) {
        vOsc(v, 'square', 1860, 1520, 0, 0.04, 0.16, 0.002);
        vNoise(v, buf.white, 0.02, 0.3, 0.16, 'highpass', 3200, 2600, 0.8, 0.02);
        vNoise(v, buf.white, 0.05, 0.12, 0.08, 'bandpass', 1800, 1200, 1.2, 0.02);
        vOsc(v, 'sine', 62, 44, 0.18, 0.17, 0.5, 0.006);
        vOsc(v, 'sine', 52, 38, 0.4, 0.18, 0.4, 0.006);
        vOsc(v, 'sawtooth', 900, 190, 0.02, 0.14, 0.06, 0.003);
    }

    function sfxGoldenApple(v, opts, buf) {
        // crisp bite
        vNoise(v, buf.white, 0, 0.12, 0.32, 'bandpass', 720, 1400, 1.3, 0.003);
        vNoise(v, buf.white, 0.07, 0.1, 0.22, 'bandpass', 900, 500, 1.4, 0.003);
        // celestial arpeggio
        const notes = [523.25, 659.25, 783.99, 1046.5];
        for (let i = 0; i < notes.length; i++) {
            vOsc(v, 'sine', notes[i], notes[i], 0.1 + i * 0.085, 0.5, 0.11, 0.008);
            vOsc(v, 'triangle', notes[i] * 2, notes[i] * 2, 0.1 + i * 0.085, 0.28, 0.028, 0.008);
        }
        vNoise(v, buf.white, 0.12, 0.65, 0.07, 'highpass', 5200, 6400, 0.8, 0.1);
        vOsc(v, 'sine', 130.81, 130.81, 0.15, 0.7, 0.1, 0.02);
    }

    function sfxAmmoBox(v, opts, buf) {
        vOsc(v, 'square', 158, 56, 0, 0.13, 0.34, 0.002);
        vNoise(v, buf.white, 0, 0.16, 0.28, 'lowpass', 620, 240, 0.7, 0.003);
        vNoise(v, buf.white, 0.02, 0.06, 0.14, 'highpass', 2600, 2600, 0.8, 0.002);
        const clinks = [1180, 1460, 1880];
        for (let i = 0; i < 3; i++) {
            vOsc(v, 'triangle', clinks[i] * randR(0.97, 1.03), clinks[i] * 0.95, 0.09 + i * 0.085, 0.08, 0.1, 0.002);
        }
    }

    function sfxAmmoRefill(v, opts, buf) {
        vOsc(v, 'square', 980, 760, 0, 0.035, 0.16, 0.002);
        vOsc(v, 'triangle', 2650, 2400, 0.02, 0.06, 0.09, 0.002);
        vNoise(v, buf.white, 0, 0.05, 0.1, 'highpass', 3400, 3400, 0.8, 0.002);
        vOsc(v, 'square', 840, 700, 0.13, 0.03, 0.12, 0.002);
    }

    function sfxBlastHit(v, opts, buf) {
        vNoise(v, buf.white, 0, 0.22, 0.7, 'lowpass', 620, 170, 0.7, 0.003);
        vOsc(v, 'sine', 74, 42, 0, 0.28, 0.55, 0.004);
        vNoise(v, buf.white, 0.01, 0.05, 0.3, 'highpass', 2400, 1800, 0.8, 0.002);
        vOsc(v, 'sine', 168, 96, 0.02, 0.16, 0.2, 0.003);
    }

    function sfxEmpty(v, opts, buf) {
        vOsc(v, 'square', 1250, 980, 0, 0.025, 0.16, 0.001);
        vNoise(v, buf.white, 0, 0.025, 0.12, 'highpass', 3000, 3000, 0.9, 0.001);
    }

    function sfxUiDeny(v, opts, buf) {
        vOsc(v, 'square', 232, 196, 0, 0.09, 0.16, 0.003);
        vOsc(v, 'square', 186, 150, 0.1, 0.12, 0.14, 0.003);
        vNoise(v, buf.white, 0, 0.03, 0.06, 'lowpass', 900, 600, 0.8, 0.002);
    }

    const SFX = {
        select: sfxSelect, throw: sfxThrow, bounce: sfxBounce,
        grenade_fuse: sfxGrenadeFuse,
        explosion: function (v, o, b) { sfxExplosion(v, o, b, false); },
        explosion_rpg: function (v, o, b) { sfxExplosion(v, o, b, true); },
        rpg_launch: sfxRpgLaunch, smoke_pop: sfxSmokePop, glass_break: sfxGlassBreak,
        fire_ignite: sfxFireIgnite, flashbang: sfxFlashbang, medkit: sfxMedkit,
        syringe: sfxSyringe, golden_apple: sfxGoldenApple, ammo_box: sfxAmmoBox,
        ammo_refill: sfxAmmoRefill, blast_hit: sfxBlastHit, empty: sfxEmpty, ui_deny: sfxUiDeny
    };

    function playSound(name, opts) {
        try {
            if (!name) return;
            opts = opts || {};
            const fn = SFX[name];
            if (!fn) return;
            if (getGameVolume() <= 0.0001) return;
            const v = beginVoice(opts);
            if (!v) return;
            const buffers = audioBuffers(v.ctx);
            fn(v, opts, buffers);
            if (v.pending === 0) endVoice(v);
        } catch (e) {
            try { /* drop the voice safely */ } catch (e2) {}
        }
    }

    function dummyLoopHandle() {
        return { stop: function () {}, setPosition: function () {}, setGain: function () {} };
    }

    function buildLoopSources(rec) {
        const ctx = rec.ctx, t = rec.t, name = rec.name;
        const add = function (src, nodes, gain) {
            const gn = ctx.createGain();
            gn.gain.setValueAtTime(0.0001, t);
            gn.gain.linearRampToValueAtTime(Math.max(0.0002, gain), t + rec.fadeIn);
            src.connect(gn);
            gn.connect(rec.mix);
            src.start(t);
            rec.sources.push(src);
            rec.nodes.push(gn);
            if (nodes) for (let i = 0; i < nodes.length; i++) rec.nodes.push(nodes[i]);
            return gn;
        };
        const noiseSrc = function (buf) {
            const s = ctx.createBufferSource();
            s.buffer = buf;
            s.loop = true;
            return s;
        };
        try {
            if (name === 'rocket_flight') {
                const b = audioBuffers(ctx);
                const src = noiseSrc(b.white);
                const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 720; bp.Q.value = 0.9;
                src.connect(bp);
                add(src, [bp], 0.42);
                const o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 86;
                const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420;
                o1.connect(lp);
                add(o1, [lp], 0.16);
                const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = 43;
                add(o2, null, 0.2);
                // slight pitch wobble
                const lfo = ctx.createOscillator(); lfo.type = 'sine'; lfo.frequency.value = 7.2;
                const lfoGain = ctx.createGain(); lfoGain.gain.value = 26;
                lfo.connect(lfoGain); lfoGain.connect(o1.frequency);
                add(lfo, [lfoGain], 0.0002);
            } else if (name === 'smoke_hiss') {
                const b = audioBuffers(ctx);
                const src = noiseSrc(b.white);
                const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1700; hp.Q.value = 0.6;
                src.connect(hp);
                add(src, [hp], 0.26);
                const src2 = noiseSrc(b.white);
                const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3000; bp.Q.value = 0.9;
                src2.connect(bp);
                add(src2, [bp], 0.15);
                const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 96;
                add(o, null, 0.05);
            } else if (name === 'fire_crackle') {
                const b = audioBuffers(ctx);
                const src = noiseSrc(b.crackle);
                const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 700;
                src.connect(hp);
                add(src, [hp], 0.5);
                const src2 = noiseSrc(b.white);
                const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 320; lp.Q.value = 0.8;
                src2.connect(lp);
                add(src2, [lp], 0.16);
                const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = 58;
                add(o, null, 0.08);
            } else if (name === 'tinnitus') {
                const o1 = ctx.createOscillator(); o1.type = 'sine'; o1.frequency.value = 3120;
                add(o1, null, 0.1);
                const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = 3125.5;
                add(o2, null, 0.075);
                const o3 = ctx.createOscillator(); o3.type = 'sine'; o3.frequency.value = 6320;
                add(o3, null, 0.02);
            }
        } catch (e) {}
    }

    function startLoop(name, opts) {
        const g = ensureAudioGraph();
        if (!g) return dummyLoopHandle();
        try {
            opts = opts || {};
            if (!LOOP_NAMES[name]) return dummyLoopHandle();
            while (loops.length >= MAX_LOOPS) stopLoopRecord(loops[0], 0.12);
            const ctx = g.ctx;
            const t = ctx.currentTime + 0.01;
            spatialTo(opts.pos);
            const gainOpt = clampN(Number(opts.gain !== undefined ? opts.gain : 1), 0.0001, 3);
            const mix = ctx.createGain();
            const target = Math.max(0.0002, _sp.att * gainOpt * AG.manualVol);
            mix.gain.setValueAtTime(0.0001, t);
            mix.gain.linearRampToValueAtTime(target, t + 0.2);
            let node = mix;
            let panner = null, filter = null;
            if (ctx.createStereoPanner) {
                try {
                    panner = ctx.createStereoPanner();
                    panner.pan.setValueAtTime(_sp.pan, t);
                    mix.connect(panner);
                    node = panner;
                } catch (e) { panner = null; }
            }
            try {
                filter = ctx.createBiquadFilter();
                filter.type = 'lowpass';
                filter.frequency.setValueAtTime(_sp.lp, t);
                node.connect(filter);
                node = filter;
            } catch (e) { filter = null; }
            node.connect(g.comp);

            const rec = {
                name: name, ctx: ctx, t: t, mix: mix, panner: panner, filter: filter,
                sources: [], nodes: [], fadeIn: 0.25, baseGain: gainOpt,
                pos: opts.pos ? opts.pos.clone() : null, stopped: false, stopAt: 0, fade: 0,
                manualVol: AG.manualVol
            };
            buildLoopSources(rec);
            loops.push(rec);
            return {
                stop: function (fade) { stopLoopRecord(rec, fade === undefined ? 0.28 : fade); },
                setPosition: function (pos) {
                    if (!pos) return;
                    if (!rec.pos) rec.pos = pos.clone(); else rec.pos.copy(pos);
                    rec.hasPos = true;
                },
                setGain: function (gg) {
                    rec.baseGain = clampN(Number(gg) || 0, 0, 3);
                    rec.needsGainRefresh = true;
                }
            };
        } catch (e) {
            return dummyLoopHandle();
        }
    }

    const LOOP_NAMES = { rocket_flight: 1, smoke_hiss: 1, fire_crackle: 1, tinnitus: 1 };

    function detachLoop(rec) {
        const idx = loops.indexOf(rec);
        if (idx !== -1) { loops[idx] = loops[loops.length - 1]; loops.pop(); }
        if (endingLoops.indexOf(rec) === -1) endingLoops.push(rec);
    }

    function stopLoopRecord(rec, fade) {
        if (!rec || rec.stopped) return;
        rec.stopped = true;
        rec.fade = Math.max(0.02, fade || 0.25);
        const ctx = rec.ctx;
        rec.stopAt = ctx.currentTime;
        try {
            const now = ctx.currentTime;
            const cur = Math.max(0.0001, rec.mix.gain.value);
            rec.mix.gain.cancelScheduledValues(now);
            rec.mix.gain.setValueAtTime(cur, now);
            rec.mix.gain.linearRampToValueAtTime(0.0001, now + rec.fade);
            for (let i = 0; i < rec.sources.length; i++) {
                try { rec.sources[i].stop(now + rec.fade + 0.05); } catch (e) {}
            }
        } catch (e) {}
        detachLoop(rec);
        // Safety net independent of the game update loop: prune/disconnect even if
        // UX.update pauses (death/menu) so audioVoices always returns to 0.
        rec.cleanupTimer = setTimeout(function () {
            if (!rec._cleaned) removeEndingLoop(rec);
        }, Math.ceil((rec.fade + 0.35) * 1000));
    }

    function disconnectLoop(rec) {
        if (!rec || rec._cleaned) return;
        rec._cleaned = true;
        for (let j = 0; j < rec.sources.length; j++) { try { rec.sources[j].stop(); } catch (e) {} try { rec.sources[j].disconnect(); } catch (e) {} }
        for (let j = 0; j < rec.nodes.length; j++) { try { rec.nodes[j].disconnect(); } catch (e) {} }
        try { rec.mix.disconnect(); } catch (e) {}
        if (rec.panner) { try { rec.panner.disconnect(); } catch (e) {} }
        if (rec.filter) { try { rec.filter.disconnect(); } catch (e) {} }
    }

    function removeEndingLoop(rec) {
        if (!rec) return;
        const idx = endingLoops.indexOf(rec);
        if (idx !== -1) { endingLoops[idx] = endingLoops[endingLoops.length - 1]; endingLoops.pop(); }
        if (rec.cleanupTimer) { try { clearTimeout(rec.cleanupTimer); } catch (e) {} rec.cleanupTimer = null; }
        disconnectLoop(rec);
    }

    function pruneLoops() {
        for (let i = endingLoops.length - 1; i >= 0; i--) {
            const rec = endingLoops[i];
            try {
                if (rec.ctx.currentTime >= rec.stopAt + rec.fade + 0.12) {
                    removeEndingLoop(rec);
                }
            } catch (e) {
                removeEndingLoop(rec);
            }
        }
    }

    let _audioPanTimer = 0;
    function updateAudio(dt) {
        _audioPanTimer += dt;
        if (_audioPanTimer < 0.1) return;
        _audioPanTimer = 0;
        for (let i = 0; i < loops.length; i++) {
            const rec = loops[i];
            if (rec.stopped) continue;
            try {
                if (!rec.pos) continue;
                spatialTo(rec.pos);
                const now = rec.ctx.currentTime;
                if (rec.panner) rec.panner.pan.setTargetAtTime(_sp.pan, now, 0.12);
                if (rec.filter) rec.filter.frequency.setTargetAtTime(_sp.lp, now, 0.15);
                const target = Math.max(0.0002, _sp.att * rec.baseGain * rec.manualVol);
                rec.mix.gain.setTargetAtTime(target, now, 0.12);
            } catch (e) {}
        }
        pruneLoops();
    }

    function audioStopAll(immediate) {
        for (let i = voices.length - 1; i >= 0; i--) {
            const v = voices[i];
            try {
                const now = v.ctx.currentTime;
                if (immediate) {
                    endVoice(v);
                } else {
                    v.mix.gain.cancelScheduledValues(now);
                    v.mix.gain.setValueAtTime(Math.max(0.0001, v.mix.gain.value), now);
                    v.mix.gain.linearRampToValueAtTime(0.0001, now + 0.03);
                    for (let j = 0; j < v.sources.length; j++) { try { v.sources[j].stop(now + 0.04); } catch (e) {} }
                    setTimeout(function () { endVoice(v); }, 80);
                }
            } catch (e) { endVoice(v); }
        }
        for (let i = loops.length - 1; i >= 0; i--) {
            const rec = loops[i];
            if (immediate) {
                disconnectLoop(rec);
                loops.splice(i, 1);
            } else {
                stopLoopRecord(rec, 0.2);
            }
        }
        if (immediate) {
            for (let i = endingLoops.length - 1; i >= 0; i--) removeEndingLoop(endingLoops[i]);
        }
    }

    const audioPublic = {
        init: function () {
            try { ensureAudioGraph(); } catch (e) {}
        },
        play: function (name, opts) { playSound(name, opts); },
        loop: function (name, opts) {
            try { return startLoop(name, opts); } catch (e) { return dummyLoopHandle(); }
        },
        stopAll: function () { try { audioStopAll(false); } catch (e) {} },
        names: AUDIO_NAMES
    };
    /* ------------------------------------------------------------------ */
    /* LIFECYCLE / API                                                     */
    /* ------------------------------------------------------------------ */
    function ensureCore() {
        if (!scene || typeof THREE === 'undefined') return false;
        if (!initialized) {
            buildTextures();
            initParticlePool();
            initialized = true;
        }
        buildBatches();
        buildLightPool();
        ensureDecalGroup();
        return true;
    }

    function init(opts) {
        try {
            opts = opts || {};
            if (opts.scene) scene = opts.scene;
            if (opts.camera) camera = opts.camera;
            if (opts.renderer) renderer = opts.renderer;
            if (opts.quality) setQuality(opts.quality);
            if (!scene) return;
            ensureCore();
        } catch (e) { /* presentation must never break gameplay */ }
    }

    function setQuality(q) {
        try {
            if (q === 'auto') { qualityMode = 'auto'; return; }
            if (q !== 'low' && q !== 'medium' && q !== 'high') return;
            quality = q;
            prof = QUALITY_PROFILES[q];
            qualityMode = 'manual';
            // Hard-trim particle budget if it shrank.
            while (pActive.length > prof.particles) {
                const p = pActive[pActive.length - 1];
                pActive.pop();
                p.owner = null;
                pFree.push(p);
            }
            while (smokeCount > prof.smoke) {
                const old = oldestOfKind('smoke');
                if (!old) break;
                killEffect(old);
            }
            while (fireCount > prof.fire) {
                const old = oldestOfKind('fire');
                if (!old) break;
                killEffect(old);
            }
        } catch (e) {}
    }

    function update(dt) {
        if (!initialized) return;
        try {
            const d = Math.min(0.09, Math.max(0, Number(dt) || 0));
            if (d <= 0) return;
            updateEffects(d);
            updateDecals(d);
            updateParticles(d);
            updateAudio(d);
            shakeAccum *= Math.max(0, 1 - 6.5 * d);
            if (shakeAccum < 0.002) shakeAccum = 0;
            autoQuality(d);
        } catch (e) { /* keep the game running */ }
    }

    function updateEffects(dt) {
        for (let i = live.length - 1; i >= 0; i--) {
            const rec = live[i];
            if (!rec || rec._dead) continue;
            rec.age += dt;
            try {
                if (rec.tick) rec.tick(dt);
            } catch (e) {
                killEffect(rec);
                continue;
            }
            if (!rec._dead && rec.age >= rec.duration) killEffect(rec);
        }
    }

    function autoQuality(d) {
        if (qualityMode !== 'auto') return;
        _perfAccum += d;
        _perfFrames++;
        _perfTimer += d;
        if (_perfTimer < 1.4) return;
        const avg = _perfAccum / Math.max(1, _perfFrames);
        _perfAccum = 0; _perfFrames = 0; _perfTimer = 0;
        const measured = avg > 0.055 ? avg : Math.max(avg, 0);
        if (measured > 0.027 && quality !== 'low') {
            setQuality(quality === 'high' ? 'medium' : 'low');
            qualityMode = 'auto';
            _upgradeTimer = 0;
        } else if (measured < 0.0145 && quality !== 'high') {
            _upgradeTimer += 1.4;
            if (_upgradeTimer >= 7) {
                setQuality(quality === 'low' ? 'medium' : 'high');
                qualityMode = 'auto';
                _upgradeTimer = 0;
            }
        } else {
            _upgradeTimer = 0;
        }
    }

    function reset() {
        try {
            for (let i = live.length - 1; i >= 0; i--) {
                const rec = live[i];
                if (!rec) continue;
                rec._dead = true;
                try { if (rec.dispose) rec.dispose(); } catch (e) {}
            }
            live.length = 0;
            for (let i = decals.length - 1; i >= 0; i--) killDecal(decals[i]);
            decals.length = 0;
            for (let i = 0; i < pActive.length; i++) {
                pActive[i].owner = null;
                pFree.push(pActive[i]);
            }
            pActive.length = 0;
            smokeCount = 0; fireCount = 0; explosionCount = 0;
            auraCount = 0; trailCount = 0;
            shakeAccum = 0;
            for (let i = 0; i < lightPool.length; i++) releaseLight(lightPool[i]);
            if (addBatch.mesh) { addBatch.mesh.visible = false; if (addBatch.geo) addBatch.geo.instanceCount = 0; addBatch.count = 0; }
            if (nrmBatch.mesh) { nrmBatch.mesh.visible = false; if (nrmBatch.geo) nrmBatch.geo.instanceCount = 0; nrmBatch.count = 0; }
            audioStopAll(true);
            _perfAccum = 0; _perfFrames = 0; _perfTimer = 0; _upgradeTimer = 0;
        } catch (e) {}
    }

    function getStat() {
        try {
            return {
                live: live.length,
                particles: pActive.length,
                volumes: smokeCount + fireCount,
                audioVoices: voices.length + loops.length + endingLoops.length
            };
        } catch (e) {
            return { live: 0, particles: 0, volumes: 0, audioVoices: 0 };
        }
    }

    function consumeShake() {
        try {
            const v = shakeAccum;
            shakeAccum = 0;
            return v;
        } catch (e) {
            return 0;
        }
    }

    /* ------------------------------------------------------------------ */
    /* PUBLIC API (frozen by contract §3)                                  */
    /* ------------------------------------------------------------------ */
    const UX = {
        version: VERSION,
        init: init,
        update: update,
        reset: reset,
        setQuality: setQuality,
        buildUtilityMesh: buildUtilityMesh,
        preloadUtilityModels: preloadUtilityModels,
        spawnExplosion: spawnExplosion,
        spawnSmoke: spawnSmoke,
        spawnFire: spawnFire,
        spawnFlash: spawnFlash,
        spawnImpactPuff: spawnImpactPuff,
        spawnThrowTrail: spawnThrowTrail,
        spawnRocketTrail: spawnRocketTrail,
        spawnAmmoCrate: spawnAmmoCrate,
        spawnGoldenAura: spawnGoldenAura,
        spawnAdrenalineAura: spawnAdrenalineAura,
        spawnHealBurst: spawnHealBurst,
        spawnExtractSmoke: spawnExtractSmoke,
        disposeObject: disposeObject,
        getStat: getStat,
        consumeShake: consumeShake
    };
    UX.audio = audioPublic;

    window.UX = UX;
})();
