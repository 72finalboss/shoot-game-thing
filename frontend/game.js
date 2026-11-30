/*
game.js
Three.js engine, player controls/physics, bots, weapon gameplay, and audio.
Depends on Three.js + GLTFLoader and loads after gunsLoad.js.
Features:
- Tactical Shooting Range Training Map
- Unobtrusive directional star muzzle flash
- Classic smooth lerp transition between running and walking
- Standing recovery after tactical slide
- Visible AWP Bolt-Action cycling animation
- Softened 6-DOF Spring Recoil, Wallbang Ballistics, Ledge Vaulting, Sniper Scope Breathing & Frag Grenades
- 1 Primary + 1 Secondary Weapon Loadout System
*/

/* Tactical Settings & Preference Management */
const defaultSettings = { fov: 78, volume: 1.0, sensitivity: 1.0, daylightCycle: true, renderDistance: 260 };
let gameSettings = Object.assign({}, defaultSettings, (typeof window !== 'undefined' && window.gameSettings) ? window.gameSettings : {});
try {
    const saved = localStorage.getItem('pf3d_settings');
    if (saved) {
        const parsed = JSON.parse(saved);
        if (typeof parsed.fov === 'number' && !isNaN(parsed.fov)) gameSettings.fov = parsed.fov;
        if (typeof parsed.volume === 'number' && !isNaN(parsed.volume)) gameSettings.volume = parsed.volume;
        if (typeof parsed.sensitivity === 'number' && !isNaN(parsed.sensitivity)) gameSettings.sensitivity = parsed.sensitivity;
        if (typeof parsed.daylightCycle === 'boolean') gameSettings.daylightCycle = parsed.daylightCycle;
        if (typeof parsed.renderDistance === 'number' && !isNaN(parsed.renderDistance)) {
            gameSettings.renderDistance = Math.max(60, Math.min(1000, parsed.renderDistance));
        }
    }
} catch (e) { }
if (typeof window !== 'undefined') {
    window.gameSettings = gameSettings;
}
if (typeof setMasterVolume === 'function') {
    try { setMasterVolume(gameSettings.volume); } catch (e) { }
}

function saveSettings() {
    try { localStorage.setItem('pf3d_settings', JSON.stringify(gameSettings)); } catch (e) { }
    if (typeof window !== 'undefined') {
        window.gameSettings = gameSettings;
    }
}

var MaterialResistance = (typeof window !== 'undefined' && window.MaterialResistance) ? window.MaterialResistance : Object.freeze({
    WOOD: 1.0,
    CONCRETE: 2.5,
    METAL: 3.0,
    GLASS: 0.2,
    DIRT: 1.2,
    DEFAULT: 1.0
});
if (typeof window !== 'undefined') window.MaterialResistance = MaterialResistance;

/* --- three-mesh-bvh accelerated raycasting registration --- */
if (typeof THREE !== 'undefined' && THREE.Triangle && !THREE.Triangle.getInterpolation) {
    THREE.Triangle.getInterpolation = function (point, p1, p2, p3, v1, v2, v3, target) {
        if (typeof THREE.Triangle.getUV === 'function') {
            return THREE.Triangle.getUV(point, p1, p2, p3, v1, v2, v3, target);
        }
        const _b = new THREE.Vector3();
        if (typeof THREE.Triangle.getBarycoord === 'function' && THREE.Triangle.getBarycoord(point, p1, p2, p3, _b)) {
            if (target) {
                target.setScalar(0);
                target.addScaledVector(v1, _b.x);
                target.addScaledVector(v2, _b.y);
                target.addScaledVector(v3, _b.z);
            }
            return target;
        }
        return target;
    };
}
if (typeof MeshBVHLib !== 'undefined' && typeof THREE !== 'undefined') {
    THREE.BufferGeometry.prototype.computeBoundsTree = MeshBVHLib.computeBoundsTree;
    THREE.BufferGeometry.prototype.disposeBoundsTree = MeshBVHLib.disposeBoundsTree;
    THREE.Mesh.prototype.raycast = MeshBVHLib.acceleratedRaycast;
    console.log('[BVH] three-mesh-bvh accelerated raycasting registered.');
}

/* ============================================================================
   1. PROCEDURAL SPRING PHYSICS ENGINE
   ============================================================================ */
const MAX_SUBSTEP_DT = 1 / 120;
const clamp = (v, lo, hi) => (v < lo ? lo : (v > hi ? hi : v));
const _spDisp = new THREE.Vector3();
const _spForce = new THREE.Vector3();
const _spDamp = new THREE.Vector3();
const _spAccel = new THREE.Vector3();

class SpringVector3 {
    constructor(stiffness = 150, damping = 18, mass = 1) {
        this.target = new THREE.Vector3();
        this.position = new THREE.Vector3();
        this.velocity = new THREE.Vector3();
        this.stiffness = stiffness;
        this.damping = damping;
        this.mass = Math.max(0.0001, mass);
    }
    shove(impulse) { this.velocity.addScaledVector(impulse, 1 / this.mass); }
    setTarget(target) { this.target.copy(target); }
    reset(state = new THREE.Vector3()) {
        this.target.copy(state);
        this.position.copy(state);
        this.velocity.set(0, 0, 0);
    }
    update(dt) {
        const clampedDt = Math.min(dt, 0.1);
        const steps = Math.max(1, Math.ceil(clampedDt / MAX_SUBSTEP_DT));
        const stepDt = clampedDt / steps;
        const invMass = 1 / this.mass;
        for (let i = 0; i < steps; i++) {
            _spDisp.subVectors(this.position, this.target);
            _spForce.copy(_spDisp).multiplyScalar(-this.stiffness);
            _spDamp.copy(this.velocity).multiplyScalar(-this.damping);
            _spAccel.addVectors(_spForce, _spDamp).multiplyScalar(invMass);
            this.velocity.addScaledVector(_spAccel, stepDt);
            this.position.addScaledVector(this.velocity, stepDt);
        }
        return this.position;
    }
}

class SpringScalar {
    constructor(stiffness = 180, damping = 22, mass = 1, initialValue = 0) {
        this.target = initialValue;
        this.position = initialValue;
        this.velocity = 0;
        this.stiffness = stiffness;
        this.damping = damping;
        this.mass = Math.max(0.0001, mass);
    }
    shove(impulse) { this.velocity += impulse / this.mass; }
    setTarget(target) { this.target = target; }
    reset(value = 0) {
        this.target = value;
        this.position = value;
        this.velocity = 0;
    }
    update(dt) {
        const clampedDt = Math.min(dt, 0.1);
        const steps = Math.max(1, Math.ceil(clampedDt / MAX_SUBSTEP_DT));
        const stepDt = clampedDt / steps;
        const invMass = 1 / this.mass;
        for (let i = 0; i < steps; i++) {
            const displacement = this.position - this.target;
            const force = -this.stiffness * displacement - this.damping * this.velocity;
            const acceleration = force * invMass;
            this.velocity += acceleration * stepDt;
            this.position += this.velocity * stepDt;
        }
        return this.position;
    }
}

/* --- Three.js Scene Setup --- */
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1e293b);
const initialRenderDist = gameSettings.renderDistance || 260;
scene.fog = new THREE.Fog(0x1e293b, initialRenderDist * 0.55, initialRenderDist);

const PLAYER_POV_LAYER = 0;
const GUN_VIEWMODEL_LAYER = 1;
const camera = new THREE.PerspectiveCamera(gameSettings.fov || 78, window.innerWidth / window.innerHeight, 0.02, initialRenderDist);
camera.layers.set(PLAYER_POV_LAYER);
const gunCamera = new THREE.PerspectiveCamera(gameSettings.fov || 78, window.innerWidth / window.innerHeight, 0.003, 25);
gunCamera.layers.set(GUN_VIEWMODEL_LAYER);
camera.add(gunCamera);
window.gunCamera = gunCamera;
window.PLAYER_POV_LAYER = PLAYER_POV_LAYER;
window.GUN_VIEWMODEL_LAYER = GUN_VIEWMODEL_LAYER;

const trackedSceneLights = new Set();
let gunLayerDirty = true;

function registerSceneLight(light) {
    if (!light || !light.layers) return light;
    light.layers.enable(PLAYER_POV_LAYER);
    light.layers.enable(GUN_VIEWMODEL_LAYER);
    trackedSceneLights.add(light);
    return light;
}
window.registerSceneLight = registerSceneLight;

function markGunLayerDirty() {
    gunLayerDirty = true;
}
window.markGunLayerDirty = markGunLayerDirty;

function assignGunViewmodelLayer(root) {
    if (!root || typeof root.traverse !== 'function') return;
    root.traverse((obj) => {
        if (obj && obj.layers) {
            if (obj.isLight) {
                registerSceneLight(obj);
            } else {
                obj.layers.set(GUN_VIEWMODEL_LAYER);
            }
        }
    });
}
window.assignGunViewmodelLayer = assignGunViewmodelLayer;

function applyRenderDistance(dist) {
    const d = Math.max(60, Math.min(1000, Number(dist) || 260));
    gameSettings.renderDistance = d;
    if (typeof camera !== 'undefined' && camera) {
        camera.far = d;
        camera.updateProjectionMatrix();
    }
    if (typeof scene !== 'undefined' && scene && scene.fog) {
        if (scene.fog.isFog) {
            scene.fog.near = d * 0.55;
            scene.fog.far = d;
        } else if (scene.fog.isFogExp2) {
            scene.fog.density = 2.0 / d;
        }
    }
    const slider = document.getElementById('setting-render-dist');
    const val = document.getElementById('val-setting-render-dist');
    if (slider && Number(slider.value) !== d) slider.value = d;
    if (val) val.innerText = `${d}m`;
    saveSettings();
}
window.applyRenderDistance = applyRenderDistance;
const renderer = new THREE.WebGLRenderer({ antialias: (window.devicePixelRatio || 1) < 1.5, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = false;
document.body.appendChild(renderer.domElement);

/* --- DYNAMIC RESOLUTION ------------------------------------------------------
   The 55 MB city map is fill-rate heavy on integrated GPUs / high-DPI screens.
   Trade pixels for frame rate automatically: measure FPS every ~2 s and scale the
   render resolution between 0.55x and 1.0x of a capped device pixel ratio. */
const RENDER_QUALITY = {
    enabled: true,
    base: Math.min(window.devicePixelRatio || 1, 1.5),
    scale: 0.92,
    min: 0.55,
    max: 1.0,
    frames: 0,
    windowStart: performance.now(),
    peakFps: 60,
    targetHz: 60
};
function applyRenderQuality() {
    const q = RENDER_QUALITY;
    const inBR = !!(window.BR && (window.BR.active || window.BR.enabled));
    // High-performance fill rate cap: on 120Hz/high-DPI monitors, maintain smooth rasterization
    const maxPr = inBR ? 1.25 : 1.5;
    const pr = Math.max(0.5, Math.min(maxPr, q.base * q.scale));
    try {
        const curPr = renderer.getPixelRatio();
        if (Math.abs(curPr - pr) > 0.02) {
            renderer.setPixelRatio(pr);
            renderer.setSize(window.innerWidth, window.innerHeight, false);
        }
    } catch (e) { /* ignore */ }
}
applyRenderQuality();
const BR_RENDER_DIST_CAP = 200;
function applyBrRenderCap() {
    const inBR = !!(window.BR && (window.BR.active || window.BR.enabled));
    const setting = gameSettings.renderDistance || 260;
    const want = inBR ? Math.min(setting, BR_RENDER_DIST_CAP) : setting;
    if (camera.far !== want) {
        camera.far = want; camera.updateProjectionMatrix();
        if (scene.fog && scene.fog.isFog) { scene.fog.near = want * 0.55; scene.fog.far = want; }
    }
}
function updateDynamicResolution() {
    const q = RENDER_QUALITY;
    applyBrRenderCap();
    const isLocked = typeof controls !== 'undefined' && controls && controls.isLocked;
    if (!q.enabled || document.hidden || !isLocked) { q.frames = 0; q.windowStart = performance.now(); return; }
    q.frames++;
    const nowMs = performance.now();
    const elapsed = nowMs - q.windowStart;
    const brHeavy = !!(window.BR && (window.BR.active || window.BR.enabled));
    if (elapsed < (brHeavy ? 1500 : 2000)) return;
    const fps = q.frames * 1000 / Math.max(1, elapsed);
    q.frames = 0;
    q.windowStart = nowMs;
    if (Number.isFinite(fps) && fps > 15 && fps <= 240) {
        q.peakFps = Math.max(q.peakFps || 60, fps);
    }
    q.targetHz = q.peakFps >= 130 ? 144 : (q.peakFps >= 105 ? 120 : (q.peakFps >= 78 ? 90 : 60));
    let next = q.scale;
    // Scale relative to observed display refresh rate so 60 Hz monitors never collapse to 0.55x.
    if (fps < q.targetHz * 0.72) next = q.scale - (brHeavy ? 0.10 : 0.08);
    else if (fps < q.targetHz * 0.85) next = q.scale - (brHeavy ? 0.05 : 0.04);
    else if (fps >= q.targetHz * 0.95 && q.scale < q.max) next = Math.min(q.max, q.scale + 0.05);
    next = Math.max(brHeavy ? 0.60 : q.min, Math.min(q.max, Math.round(next * 100) / 100));
    if (Math.abs(next - q.scale) >= 0.05) {
        q.scale = next;
        applyRenderQuality();
        console.info('[Perf] dynamic resolution scale ' + q.scale.toFixed(2) + ' (fps ' + fps.toFixed(0) + ', target ' + q.targetHz + 'Hz)');
    }
}
window.__renderQuality = RENDER_QUALITY;

const hemiLight = new THREE.HemisphereLight(0xffedd5, 0x334155, 0.72);
registerSceneLight(hemiLight);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xfffbeb, 1.35);
dirLight.position.set(38, 65, 28);
dirLight.castShadow = false;
registerSceneLight(dirLight);
scene.add(dirLight);

/* --- DAYLIGHT CYCLE SYSTEM --- */
let currentDayTime = 0.35; // 08:24 AM (bright crisp morning)
const DAY_CYCLE_DURATION = 480; // 8 minutes per complete 24h cycle
let celestialGroup = null;
let sunMesh = null;
let moonMesh = null;
let starPoints = null;
let starMat = null;
let trackedLampMaterials = [];
let _lastLampNightFactor = -1;

const DAY_KEYFRAMES = [
    { t: 0.00, sky: 0x030712, fog: 0x030712, sunCol: 0x93c5fd, sunInt: 0.36, hemiSky: 0x0f172a, hemiGnd: 0x020617, hemiInt: 0.28, stars: 1.0 },
    { t: 0.20, sky: 0x111827, fog: 0x111827, sunCol: 0x818cf8, sunInt: 0.32, hemiSky: 0x1e1b4b, hemiGnd: 0x090d16, hemiInt: 0.30, stars: 0.7 },
    { t: 0.25, sky: 0xb45309, fog: 0x9a3412, sunCol: 0xfb923c, sunInt: 0.95, hemiSky: 0xf472b6, hemiGnd: 0x431407, hemiInt: 0.55, stars: 0.0 },
    { t: 0.33, sky: 0x60a5fa, fog: 0x60a5fa, sunCol: 0xfef08a, sunInt: 1.25, hemiSky: 0xbae6fd, hemiGnd: 0x334155, hemiInt: 0.72, stars: 0.0 },
    { t: 0.50, sky: 0x38bdf8, fog: 0x38bdf8, sunCol: 0xfffbeb, sunInt: 1.40, hemiSky: 0xe0f2fe, hemiGnd: 0x475569, hemiInt: 0.80, stars: 0.0 },
    { t: 0.68, sky: 0x38bdf8, fog: 0x38bdf8, sunCol: 0xfef08a, sunInt: 1.25, hemiSky: 0xbae6fd, hemiGnd: 0x334155, hemiInt: 0.72, stars: 0.0 },
    { t: 0.75, sky: 0xc2410c, fog: 0x9a3412, sunCol: 0xf97316, sunInt: 0.95, hemiSky: 0xfb7185, hemiGnd: 0x431407, hemiInt: 0.55, stars: 0.0 },
    { t: 0.80, sky: 0x312e81, fog: 0x1e1b4b, sunCol: 0x818cf8, sunInt: 0.35, hemiSky: 0x1e1b4b, hemiGnd: 0x0f172a, hemiInt: 0.35, stars: 0.7 },
    { t: 0.88, sky: 0x090d16, fog: 0x090d16, sunCol: 0x93c5fd, sunInt: 0.36, hemiSky: 0x0f172a, hemiGnd: 0x020617, hemiInt: 0.28, stars: 1.0 },
    { t: 1.00, sky: 0x030712, fog: 0x030712, sunCol: 0x93c5fd, sunInt: 0.36, hemiSky: 0x0f172a, hemiGnd: 0x020617, hemiInt: 0.28, stars: 1.0 }
];

const _tmpColorSky0 = new THREE.Color();
const _tmpColorSky1 = new THREE.Color();
const _tmpColorFog0 = new THREE.Color();
const _tmpColorFog1 = new THREE.Color();
const _tmpColorSun0 = new THREE.Color();
const _tmpColorSun1 = new THREE.Color();
const _tmpColorHemiSky0 = new THREE.Color();
const _tmpColorHemiSky1 = new THREE.Color();
const _tmpColorHemiGnd0 = new THREE.Color();
const _tmpColorHemiGnd1 = new THREE.Color();

function initDaylightCycle() {
    celestialGroup = new THREE.Group();
    celestialGroup.name = 'celestial_group';

    // 1. Sun Sprite
    try {
        const sCanvas = document.createElement('canvas');
        sCanvas.width = 128; sCanvas.height = 128;
        const sCtx = sCanvas.getContext('2d');
        if (sCtx) {
            const sGrad = sCtx.createRadialGradient(64, 64, 0, 64, 64, 64);
            sGrad.addColorStop(0, '#ffffff');
            sGrad.addColorStop(0.25, '#fff6a9');
            sGrad.addColorStop(0.55, 'rgba(255, 170, 50, 0.45)');
            sGrad.addColorStop(1, 'rgba(255, 120, 20, 0)');
            sCtx.fillStyle = sGrad;
            sCtx.fillRect(0, 0, 128, 128);
            const sunTex = new THREE.CanvasTexture(sCanvas);
            const sunMat = new THREE.MeshBasicMaterial({ map: sunTex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
            sunMesh = new THREE.Mesh(new THREE.PlaneGeometry(55, 55), sunMat);
            celestialGroup.add(sunMesh);
        }
    } catch (e) { }

    // 2. Moon Sprite
    try {
        const mCanvas = document.createElement('canvas');
        mCanvas.width = 128; mCanvas.height = 128;
        const mCtx = mCanvas.getContext('2d');
        if (mCtx) {
            const mGrad = mCtx.createRadialGradient(64, 64, 0, 64, 64, 64);
            mGrad.addColorStop(0, '#ffffff');
            mGrad.addColorStop(0.35, '#dbeafe');
            mGrad.addColorStop(0.60, 'rgba(147, 197, 253, 0.4)');
            mGrad.addColorStop(1, 'rgba(59, 130, 246, 0)');
            mCtx.fillStyle = mGrad;
            mCtx.fillRect(0, 0, 128, 128);
            const moonTex = new THREE.CanvasTexture(mCanvas);
            const moonMat = new THREE.MeshBasicMaterial({ map: moonTex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
            moonMesh = new THREE.Mesh(new THREE.PlaneGeometry(42, 42), moonMat);
            celestialGroup.add(moonMesh);
        }
    } catch (e) { }

    // 3. Star Dome Field (1,200 stars)
    try {
        const starCount = 1200;
        const starGeo = new THREE.BufferGeometry();
        const starPos = new Float32Array(starCount * 3);
        const starCols = new Float32Array(starCount * 3);
        for (let i = 0; i < starCount; i++) {
            const u = Math.random();
            const v = Math.random();
            const theta = u * 2.0 * Math.PI;
            const phi = Math.acos(2.0 * v - 1.0);
            const r = 480;
            const sinPhi = Math.sin(phi);
            const y = Math.abs(Math.cos(phi)) * r + 20;
            const x = sinPhi * Math.cos(theta) * r;
            const z = sinPhi * Math.sin(theta) * r;
            starPos[i * 3] = x;
            starPos[i * 3 + 1] = y;
            starPos[i * 3 + 2] = z;

            const tint = Math.random();
            if (tint < 0.2) {
                starCols[i * 3] = 0.7; starCols[i * 3 + 1] = 0.85; starCols[i * 3 + 2] = 1.0;
            } else if (tint < 0.35) {
                starCols[i * 3] = 1.0; starCols[i * 3 + 1] = 0.92; starCols[i * 3 + 2] = 0.75;
            } else {
                starCols[i * 3] = 0.95; starCols[i * 3 + 1] = 0.95; starCols[i * 3 + 2] = 1.0;
            }
        }
        starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
        starGeo.setAttribute('color', new THREE.BufferAttribute(starCols, 3));
        starMat = new THREE.PointsMaterial({ size: 2.2, vertexColors: true, transparent: true, opacity: 0.0, depthWrite: false });
        starPoints = new THREE.Points(starGeo, starMat);
        celestialGroup.add(starPoints);
    } catch (e) { }

    scene.add(celestialGroup);
}

function updateDaylightCycle(delta) {
    const cycleEnabled = (gameSettings.daylightCycle !== false);
    if (cycleEnabled) {
        currentDayTime = (currentDayTime + delta / DAY_CYCLE_DURATION) % 1.0;
    } else {
        const targetTime = 0.45;
        const diff = targetTime - currentDayTime;
        if (Math.abs(diff) > 0.001) {
            currentDayTime += diff * Math.min(1.0, delta * 2.5);
        }
    }

    if (celestialGroup && camera) {
        celestialGroup.position.copy(camera.position);
    }

    const sunAngle = currentDayTime * Math.PI * 2.0 - Math.PI / 2.0;
    const orbitRadius = 400;
    const sunX = Math.cos(sunAngle) * orbitRadius;
    const sunY = Math.sin(sunAngle) * orbitRadius;
    const sunZ = Math.sin(sunAngle * 0.5) * (orbitRadius * 0.35);

    if (sunMesh && camera) {
        sunMesh.position.set(sunX, sunY, sunZ);
        sunMesh.lookAt(camera.position);
        sunMesh.visible = (sunY > -50);
    }
    if (moonMesh && camera) {
        moonMesh.position.set(-sunX, -sunY, -sunZ);
        moonMesh.lookAt(camera.position);
        moonMesh.visible = (-sunY > -50);
    }

    // Directional sunlight / moonlight
    if (sunY > -20) {
        dirLight.position.set(sunX * 0.2, Math.max(sunY * 0.2, 5), sunZ * 0.2);
    } else {
        dirLight.position.set(-sunX * 0.2, Math.max(-sunY * 0.2, 5), -sunZ * 0.2);
    }

    // Keyframe color blending
    let k0 = DAY_KEYFRAMES[0];
    let k1 = DAY_KEYFRAMES[1];
    for (let i = 0; i < DAY_KEYFRAMES.length - 1; i++) {
        if (currentDayTime >= DAY_KEYFRAMES[i].t && currentDayTime <= DAY_KEYFRAMES[i + 1].t) {
            k0 = DAY_KEYFRAMES[i];
            k1 = DAY_KEYFRAMES[i + 1];
            break;
        }
    }
    const span = k1.t - k0.t;
    const alpha = span > 0 ? (currentDayTime - k0.t) / span : 0;

    _tmpColorSky0.setHex(k0.sky); _tmpColorSky1.setHex(k1.sky);
    scene.background.copy(_tmpColorSky0).lerp(_tmpColorSky1, alpha);

    _tmpColorFog0.setHex(k0.fog); _tmpColorFog1.setHex(k1.fog);
    scene.fog.color.copy(_tmpColorFog0).lerp(_tmpColorFog1, alpha);

    _tmpColorSun0.setHex(k0.sunCol); _tmpColorSun1.setHex(k1.sunCol);
    dirLight.color.copy(_tmpColorSun0).lerp(_tmpColorSun1, alpha);
    dirLight.intensity = THREE.MathUtils.lerp(k0.sunInt, k1.sunInt, alpha);

    _tmpColorHemiSky0.setHex(k0.hemiSky); _tmpColorHemiSky1.setHex(k1.hemiSky);
    hemiLight.color.copy(_tmpColorHemiSky0).lerp(_tmpColorHemiSky1, alpha);

    _tmpColorHemiGnd0.setHex(k0.hemiGnd); _tmpColorHemiGnd1.setHex(k1.hemiGnd);
    hemiLight.groundColor.copy(_tmpColorHemiGnd0).lerp(_tmpColorHemiGnd1, alpha);
    hemiLight.intensity = THREE.MathUtils.lerp(k0.hemiInt, k1.hemiInt, alpha);

    if (starMat) {
        starMat.opacity = THREE.MathUtils.lerp(k0.stars, k1.stars, alpha);
    }

    // Streetlamp emissive activation at dusk / night
    const isNight = (currentDayTime < 0.25 || currentDayTime > 0.75);
    let nightFactor = 0;
    if (isNight) {
        nightFactor = (currentDayTime > 0.75) ? Math.min(1.0, (currentDayTime - 0.75) / 0.08) : Math.min(1.0, (0.25 - currentDayTime) / 0.08);
    }
    if (trackedLampMaterials.length > 0 && Math.abs(nightFactor - _lastLampNightFactor) > 0.002) {
        _lastLampNightFactor = nightFactor;
        for (let i = 0; i < trackedLampMaterials.length; i++) {
            const mat = trackedLampMaterials[i];
            if (mat && mat.emissive) {
                mat.emissive.setRGB(0.95 * nightFactor, 0.90 * nightFactor, 0.65 * nightFactor);
            }
        }
    }
}

function updateDaylightToggleUI() {
    const btn = document.getElementById('btn-setting-daylight');
    if (!btn) return;
    const isEnabled = (gameSettings.daylightCycle !== false);
    btn.innerText = isEnabled ? 'ENABLED' : 'DISABLED';
    btn.style.color = isEnabled ? '#4ade80' : '#ef4444';
}

initDaylightCycle();

const pitchObject = new THREE.Object3D();
pitchObject.add(camera);
const yawObject = new THREE.Object3D();
yawObject.position.set(0, -999, 0);
yawObject.rotation.y = 0;
yawObject.add(pitchObject);
scene.add(yawObject);

let baseYaw = 0;
let basePitch = 0;

const controls = {
    isLocked: false,
    pitchObject: pitchObject,
    yawObject: yawObject,
    getObject: () => yawObject,
    lock: function () {
        try {
            // Never lock the cursor during Heroic UI phases (Card Draft, Preview, Round End, Spectator, Bracket, Game Over)
            if (window.Heroic && window.Heroic.active && typeof window.Heroic.isCursorFree === 'function' && window.Heroic.isCursorFree()) {
                controls.unlock();
                return;
            }
            if (document.pointerLockElement || document.mozPointerLockElement || document.webkitPointerLockElement) {
                controls.isLocked = true;
                return;
            }
            const el = document.body;
            const req = el.requestPointerLock || el.mozRequestPointerLock || el.webkitRequestPointerLock;
            if (req) {
                const promise = req.call(el);
                if (promise && promise.catch) promise.catch((err) => { console.warn('[PointerLock] lock rejected:', err); });
            }
        } catch (e) { console.warn('[PointerLock] error:', e); }
    },
    unlock: function () {
        try {
            controls.isLocked = false;
            const doc = document;
            if (!(doc.pointerLockElement || doc.mozPointerLockElement || doc.webkitPointerLockElement)) return;
            const exit = doc.exitPointerLock || doc.mozExitPointerLock || doc.webkitExitPointerLock;
            if (exit) exit.call(doc);
        } catch (e) { }
    }
};

function onPointerLockChange() {
    const el = document.pointerLockElement || document.mozPointerLockElement || document.webkitPointerLockElement;
    controls.isLocked = !!el;
    // User gesture: (re)init the utilities FX layer once the player actually deploys.
    if (controls.isLocked && typeof initUtilitiesFX === 'function') initUtilitiesFX();
    const hud = document.getElementById('hud');
    const isPostMatch = Boolean(window.PostMatch && window.PostMatch.active);
    const isHeroicLive = Boolean(window.Heroic && window.Heroic.active);
    const isHeroicUiFree = Boolean(isHeroicLive && typeof window.Heroic.isCursorFree === 'function' && window.Heroic.isCursorFree());
    if (controls.isLocked) {
        if (isPostMatch || isHeroicUiFree) {
            try { controls.unlock(); } catch (e) {}
            return;
        }
        if (hud) hud.classList.remove('hidden');
        const lo = document.getElementById('loadout-screen'); if (lo) lo.classList.add('hidden');
    } else {
        window.isMouseDown = false;
        if ((!window.BR || !window.BR.active) && !isHeroicLive) {
            if (hud) hud.classList.add('hidden');
        }
    }
}
document.addEventListener('pointerlockchange', onPointerLockChange);
document.addEventListener('mozpointerlockchange', onPointerLockChange);
document.addEventListener('webkitpointerlockchange', onPointerLockChange);
document.addEventListener('pointerlockerror', (e) => console.warn('[PointerLock] error event:', e));

renderer.domElement.addEventListener('click', () => {
    if ((window.PostMatch && window.PostMatch.active) || tdmMatchEnded || (typeof GunGame !== 'undefined' && GunGame && GunGame.matchEnded)) return;
    if (window.Heroic && window.Heroic.active && typeof window.Heroic.isCursorFree === 'function' && window.Heroic.isCursorFree()) return;
    const canDeploy = (mapReady || window.mapReady) && (!window.AssetLoader || window.AssetLoader.isDone());
    const isBRAwaitingLock = window.BR && window.BR.active && window.BR.state !== 'ENDED' && !window.BR.ui?.inventoryOpen && !window.BR.ui?.bigMapOpen && !window.BR.ui?.pauseOpen;
    if (!controls.isLocked && !isDead && canDeploy && (playerHasDeployed || isBRAwaitingLock)) controls.lock();
});

/* ============================================================================
   2. WEAPONS, ATTACHMENTS & LOADOUT LOGIC
   ============================================================================ */
const FireMode = Object.freeze({ AUTO: 'AUTO', BURST: 'BURST', SEMI: 'SEMI', BOLT: 'BOLT' });

const WEAPONS = {
    m4a1: {
        name: 'M4A1 ASSAULT RIFLE',
        damage: 34, damage1: 20, range0: 24, range1: 92,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.00,
        fireRate: 780,
        availableModes: [FireMode.AUTO, FireMode.BURST, FireMode.SEMI],
        burstCount: 3, burstCooldown: 0.10,
        muzzleVelocity: 320,
        recoilClimb: 0.0080, recoilKickH: 0.0032,
        gunKickZ: 0.011, gunKickUp: 0.004,
        gunRotX: 0.009, gunRotY: 0.004, gunRotZ: 0.007,
        spreadBase: 3.8, spreadMax: 19,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'm4a1', color: 0x38bdf8
    },
    scarl: {
        name: 'SCAR-L ASSAULT RIFLE',
        damage: 34, damage1: 26, range0: 35, range1: 120,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 0.98,
        fireRate: 625,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 345,
        recoilClimb: 0.0060, recoilKickH: 0.0024,
        gunKickZ: 0.009, gunKickUp: 0.0032,
        gunRotX: 0.0072, gunRotY: 0.0030, gunRotZ: 0.0055,
        spreadBase: 3.2, spreadMax: 17,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'scarl', color: 0xeab308
    },
    akm: {
        name: 'AKM ASSAULT RIFLE',
        damage: 42, damage1: 30, range0: 30, range1: 112,
        headMult: 1.45, torsoMult: 1.0, moveSpeedMod: 0.97,
        fireRate: 600,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 315,
        recoilClimb: 0.0110, recoilKickH: 0.0045,
        gunKickZ: 0.0135, gunKickUp: 0.0052,
        gunRotX: 0.0125, gunRotY: 0.0048, gunRotZ: 0.0082,
        spreadBase: 4.2, spreadMax: 21,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'akm', color: 0xef4444
    },
    famas: {
        name: 'FAMAS F1 ASSAULT RIFLE',
        damage: 34, damage1: 20, range0: 20, range1: 88,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 0.99,
        fireRate: 860,
        availableModes: [FireMode.BURST, FireMode.AUTO, FireMode.SEMI],
        burstCount: 3, burstCooldown: 0.08,
        muzzleVelocity: 335,
        recoilClimb: 0.0092, recoilKickH: 0.0038,
        gunKickZ: 0.0105, gunKickUp: 0.0040,
        gunRotX: 0.0095, gunRotY: 0.0040, gunRotZ: 0.0070,
        spreadBase: 4.0, spreadMax: 20,
        maxClip: 25, reserve: 125,
        type: 'PRIMARY', soundProfile: 'famas', color: 0x60a5fa
    },
    aug: {
        name: 'AUG A3 ASSAULT RIFLE',
        damage: 34, damage1: 24, range0: 34, range1: 118,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 0.99,
        fireRate: 700,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 340,
        recoilClimb: 0.0058, recoilKickH: 0.0024,
        gunKickZ: 0.009, gunKickUp: 0.0030,
        gunRotX: 0.0068, gunRotY: 0.0028, gunRotZ: 0.0052,
        spreadBase: 3.0, spreadMax: 16,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'aug', color: 0x10b981
    },
    scarh: {
        name: 'SCAR-H BATTLE RIFLE',
        damage: 40, damage1: 31, range0: 38, range1: 132,
        headMult: 1.5, torsoMult: 1.05, moveSpeedMod: 0.95,
        fireRate: 625,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 365,
        recoilClimb: 0.0112, recoilKickH: 0.0044,
        gunKickZ: 0.0135, gunKickUp: 0.0048,
        gunRotX: 0.0118, gunRotY: 0.0048, gunRotZ: 0.0080,
        spreadBase: 3.4, spreadMax: 20,
        maxClip: 20, reserve: 100,
        type: 'PRIMARY', soundProfile: 'scarh', color: 0xeab308
    },
    AWP: {
        name: 'AWP SNIPER',
        damage: 86, damage1: 68, range0: 45, range1: 155,
        headMult: 3.0, torsoMult: 1.25, moveSpeedMod: 0.93,
        boltCycleDuration: 0.88,
        fireRate: 52,
        availableModes: [FireMode.BOLT],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 490,
        recoilClimb: 0.046, recoilKickH: 0.008,
        gunKickZ: 0.035, gunKickUp: 0.010,
        gunRotX: 0.050, gunRotY: 0.009, gunRotZ: 0.016,
        spreadBase: 26, spreadMax: 50,
        maxClip: 5, reserve: 25,
        type: 'PRIMARY', soundProfile: 'AWP', color: 0xf59e0b
    },
    barrett: {
        name: 'BARRETT M82 .50 BMG',
        damage: 92, damage1: 78, range0: 55, range1: 190,
        headMult: 3.0, torsoMult: 1.20, moveSpeedMod: 0.84,
        fireRate: 50,
        availableModes: [FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 530,
        recoilClimb: 0.095, recoilKickH: 0.018,
        gunKickZ: 0.068, gunKickUp: 0.024,
        gunRotX: 0.095, gunRotY: 0.018, gunRotZ: 0.030,
        spreadBase: 32, spreadMax: 58,
        maxClip: 10, reserve: 30,
        type: 'PRIMARY', soundProfile: 'barrett', color: 0xf43f5e
    },
    mp5: {
        name: 'MP5 SUBMACHINE GUN',
        damage: 34, damage1: 18, range0: 18, range1: 70,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.04,
        fireRate: 800,
        availableModes: [FireMode.AUTO, FireMode.BURST, FireMode.SEMI],
        burstCount: 3, burstCooldown: 0.09,
        muzzleVelocity: 280,
        recoilClimb: 0.0052, recoilKickH: 0.0032,
        gunKickZ: 0.008, gunKickUp: 0.0028,
        gunRotX: 0.0050, gunRotY: 0.0032, gunRotZ: 0.005,
        spreadBase: 3.6, spreadMax: 18,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'mp5', color: 0x10b981
    },
    mp5k: {
        name: 'MP5K COMPACT SMG',
        damage: 34, damage1: 16, range0: 14, range1: 58,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.06,
        fireRate: 900,
        availableModes: [FireMode.AUTO, FireMode.BURST, FireMode.SEMI],
        burstCount: 3, burstCooldown: 0.09,
        muzzleVelocity: 260,
        recoilClimb: 0.0062, recoilKickH: 0.0040,
        gunKickZ: 0.0085, gunKickUp: 0.003,
        gunRotX: 0.0056, gunRotY: 0.0038, gunRotZ: 0.0058,
        spreadBase: 4.2, spreadMax: 20,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'mp5k', color: 0x14b8a6
    },
    mp5sd: {
        name: 'MP5-SD SUPPRESSED SMG',
        damage: 34, damage1: 18, range0: 18, range1: 72,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.04,
        fireRate: 760,
        availableModes: [FireMode.AUTO, FireMode.BURST, FireMode.SEMI],
        burstCount: 3, burstCooldown: 0.09,
        muzzleVelocity: 260,
        recoilClimb: 0.0042, recoilKickH: 0.0026,
        gunKickZ: 0.007, gunKickUp: 0.0025,
        gunRotX: 0.0042, gunRotY: 0.0026, gunRotZ: 0.0045,
        spreadBase: 3.4, spreadMax: 17,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'mp5sd', color: 0x10b981
    },
    p90: {
        name: 'FN P90 SMG',
        damage: 28, damage1: 17, range0: 20, range1: 72,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.04,
        fireRate: 900,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 310,
        recoilClimb: 0.0046, recoilKickH: 0.0030,
        gunKickZ: 0.0075, gunKickUp: 0.0026,
        gunRotX: 0.0046, gunRotY: 0.0030, gunRotZ: 0.0048,
        spreadBase: 3.6, spreadMax: 18,
        maxClip: 50, reserve: 150,
        type: 'PRIMARY', soundProfile: 'p90', color: 0x06b6d4
    },
    ump45: {
        name: 'HK UMP-45 SMG',
        damage: 38, damage1: 20, range0: 20, range1: 72,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.04,
        fireRate: 625,
        availableModes: [FireMode.AUTO, FireMode.BURST, FireMode.SEMI],
        burstCount: 2, burstCooldown: 0.08,
        muzzleVelocity: 270,
        recoilClimb: 0.0058, recoilKickH: 0.0034,
        gunKickZ: 0.009, gunKickUp: 0.0032,
        gunRotX: 0.0062, gunRotY: 0.0036, gunRotZ: 0.0058,
        spreadBase: 3.8, spreadMax: 19,
        maxClip: 25, reserve: 125,
        type: 'PRIMARY', soundProfile: 'ump45', color: 0x8b5cf6
    },
    svd: {
        name: 'SVD DRAGUNOV DMR',
        damage: 60, damage1: 48, range0: 50, range1: 150,
        headMult: 2.0, torsoMult: 1.15, moveSpeedMod: 0.94,
        fireRate: 260,
        availableModes: [FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 450,
        recoilClimb: 0.026, recoilKickH: 0.0062,
        gunKickZ: 0.024, gunKickUp: 0.0075,
        gunRotX: 0.030, gunRotY: 0.0065, gunRotZ: 0.012,
        spreadBase: 9, spreadMax: 34,
        maxClip: 10, reserve: 50,
        type: 'PRIMARY', soundProfile: 'svd', color: 0xf97316
    },
    toz34: {
        name: 'TOZ-34 SHOTGUN',
        damage: 21, damage1: 10, range0: 16, range1: 46,
        headMult: 1.15, torsoMult: 1.0, moveSpeedMod: 1.01,
        pellets: 8, pelletSpread: 0.032,
        fireRate: 300,
        availableModes: [FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 250,
        recoilClimb: 0.036, recoilKickH: 0.0075,
        gunKickZ: 0.030, gunKickUp: 0.0095,
        gunRotX: 0.040, gunRotY: 0.0085, gunRotZ: 0.015,
        spreadBase: 12, spreadMax: 32,
        maxClip: 2, reserve: 24,
        type: 'PRIMARY', soundProfile: 'toz34', color: 0xeab308
    },
    benellim4: {
        name: 'BENELLI M4 SHOTGUN',
        damage: 16, damage1: 7, range0: 12, range1: 34,
        headMult: 1.15, torsoMult: 1.0, moveSpeedMod: 0.98,
        pellets: 8, pelletSpread: 0.048,
        fireRate: 210,
        availableModes: [FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 235,
        recoilClimb: 0.026, recoilKickH: 0.0065,
        gunKickZ: 0.024, gunKickUp: 0.008,
        gunRotX: 0.032, gunRotY: 0.0075, gunRotZ: 0.0125,
        spreadBase: 15, spreadMax: 36,
        maxClip: 7, reserve: 35,
        type: 'PRIMARY', soundProfile: 'benellim4', color: 0xef4444
    },
    spas12: {
        name: 'SPAS-12 SHOTGUN', killLabel: 'SPAS-12',
        damage: 18, damage1: 8, range0: 14, range1: 40,
        headMult: 1.15, torsoMult: 1.0, moveSpeedMod: 0.98,
        pellets: 8, pelletSpread: 0.038,
        fireRate: 165,
        availableModes: [FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 240,
        recoilClimb: 0.030, recoilKickH: 0.0068,
        gunKickZ: 0.026, gunKickUp: 0.0085,
        gunRotX: 0.035, gunRotY: 0.0075, gunRotZ: 0.0135,
        spreadBase: 14, spreadMax: 34,
        maxClip: 8, reserve: 32,
        type: 'PRIMARY', soundProfile: 'spas12', color: 0xdc2626
    },
    m249: {
        name: 'M249 SAW LMG',
        damage: 32, damage1: 22, range0: 30, range1: 108,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 0.89,
        fireRate: 800,
        availableModes: [FireMode.AUTO],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 320,
        recoilClimb: 0.0088, recoilKickH: 0.0044,
        gunKickZ: 0.013, gunKickUp: 0.0045,
        gunRotX: 0.011, gunRotY: 0.005, gunRotZ: 0.008,
        spreadBase: 6.5, spreadMax: 27,
        maxClip: 100, reserve: 200,
        type: 'PRIMARY', soundProfile: 'm249', color: 0xa855f7
    },
    bar: {
        name: 'BAR M1918', killLabel: 'BAR M1918',
        damage: 44, damage1: 34, range0: 38, range1: 125,
        headMult: 1.45, torsoMult: 1.05, moveSpeedMod: 0.94,
        fireRate: 520,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 350,
        recoilClimb: 0.0128, recoilKickH: 0.0048,
        gunKickZ: 0.0155, gunKickUp: 0.0052,
        gunRotX: 0.015, gunRotY: 0.0052, gunRotZ: 0.0088,
        spreadBase: 5.0, spreadMax: 23,
        maxClip: 20, reserve: 120,
        type: 'PRIMARY', soundProfile: 'bar', color: 0xb45309
    },
    thompson: {
        name: 'THOMPSON M1A1', killLabel: 'THOMPSON',
        damage: 36, damage1: 19, range0: 18, range1: 65,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.03,
        fireRate: 720,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 270,
        recoilClimb: 0.0068, recoilKickH: 0.0038,
        gunKickZ: 0.0095, gunKickUp: 0.0035,
        gunRotX: 0.0072, gunRotY: 0.0040, gunRotZ: 0.0062,
        spreadBase: 4.0, spreadMax: 20,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'thompson', color: 0xb45309
    },
    g3: {
        name: 'HK G3A3 BATTLE RIFLE', killLabel: 'HK G3',
        damage: 43, damage1: 34, range0: 42, range1: 138,
        headMult: 1.5, torsoMult: 1.05, moveSpeedMod: 0.94,
        fireRate: 550,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 370,
        recoilClimb: 0.0132, recoilKickH: 0.0052,
        gunKickZ: 0.015, gunKickUp: 0.0052,
        gunRotX: 0.0135, gunRotY: 0.0054, gunRotZ: 0.0088,
        spreadBase: 3.6, spreadMax: 22,
        maxClip: 20, reserve: 100,
        type: 'PRIMARY', soundProfile: 'g3', color: 0x64748b
    },
    m16: {
        name: 'M16A1 ASSAULT RIFLE', killLabel: 'M16A1',
        damage: 34, damage1: 20, range0: 22, range1: 95,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 0.99,
        fireRate: 820,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 345,
        recoilClimb: 0.0094, recoilKickH: 0.0036,
        gunKickZ: 0.011, gunKickUp: 0.0040,
        gunRotX: 0.0095, gunRotY: 0.0040, gunRotZ: 0.0068,
        spreadBase: 3.8, spreadMax: 20,
        maxClip: 20, reserve: 120,
        type: 'PRIMARY', soundProfile: 'm16', color: 0x3b82f6
    },
    mosin: {
        name: 'MOSIN-NAGANT M91/30', killLabel: 'MOSIN',
        damage: 78, damage1: 64, range0: 45, range1: 145,
        headMult: 3.0, torsoMult: 1.15, moveSpeedMod: 0.97,
        boltCycleDuration: 0.68,
        fireRate: 65,
        availableModes: [FireMode.BOLT],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 470,
        recoilClimb: 0.038, recoilKickH: 0.0070,
        gunKickZ: 0.030, gunKickUp: 0.0090,
        gunRotX: 0.042, gunRotY: 0.0080, gunRotZ: 0.014,
        spreadBase: 20, spreadMax: 42,
        maxClip: 5, reserve: 30,
        type: 'PRIMARY', soundProfile: 'mosin', color: 0x92400e
    },
    g36: {
        name: 'HK G36 ASSAULT RIFLE', killLabel: 'HK G36',
        damage: 34, damage1: 25, range0: 30, range1: 112,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 0.98,
        fireRate: 720,
        availableModes: [FireMode.AUTO, FireMode.BURST, FireMode.SEMI],
        burstCount: 2, burstCooldown: 0.09,
        muzzleVelocity: 335,
        recoilClimb: 0.0076, recoilKickH: 0.0032,
        gunKickZ: 0.010, gunKickUp: 0.0038,
        gunRotX: 0.0085, gunRotY: 0.0036, gunRotZ: 0.0065,
        spreadBase: 3.5, spreadMax: 18,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'g36', color: 0x10b981
    },
    rpd: {
        name: 'RPD LIGHT MACHINE GUN', killLabel: 'RPD',
        damage: 36, damage1: 24, range0: 30, range1: 110,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 0.90,
        fireRate: 650,
        availableModes: [FireMode.AUTO],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 315,
        recoilClimb: 0.0102, recoilKickH: 0.0046,
        gunKickZ: 0.014, gunKickUp: 0.0048,
        gunRotX: 0.012, gunRotY: 0.005, gunRotZ: 0.0082,
        spreadBase: 6.5, spreadMax: 26,
        maxClip: 100, reserve: 200,
        type: 'PRIMARY', soundProfile: 'rpd', color: 0xd97706
    },
    mk14: {
        name: 'MK 14 EBR DMR', killLabel: 'MK 14 EBR',
        damage: 48, damage1: 38, range0: 46, range1: 142,
        headMult: 1.75, torsoMult: 1.10, moveSpeedMod: 0.95,
        fireRate: 340,
        availableModes: [FireMode.SEMI, FireMode.AUTO],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 425,
        recoilClimb: 0.022, recoilKickH: 0.0058,
        gunKickZ: 0.021, gunKickUp: 0.0068,
        gunRotX: 0.026, gunRotY: 0.0062, gunRotZ: 0.0105,
        spreadBase: 6.8, spreadMax: 29,
        maxClip: 20, reserve: 80,
        type: 'PRIMARY', soundProfile: 'mk14', color: 0xf97316
    },
    pkm: {
        name: 'PKM GENERAL PURPOSE LMG', killLabel: 'PKM',
        damage: 40, damage1: 28, range0: 36, range1: 122,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 0.88,
        fireRate: 630,
        availableModes: [FireMode.AUTO],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 350,
        recoilClimb: 0.0128, recoilKickH: 0.0054,
        gunKickZ: 0.0155, gunKickUp: 0.0056,
        gunRotX: 0.0145, gunRotY: 0.0058, gunRotZ: 0.0092,
        spreadBase: 7.0, spreadMax: 28,
        maxClip: 100, reserve: 200,
        type: 'PRIMARY', soundProfile: 'pkm', color: 0xa855f7
    },
    lynx: {
        name: 'GM6 LYNX .50 BMG', killLabel: 'GM6 LYNX',
        damage: 90, damage1: 76, range0: 50, range1: 180,
        headMult: 3.0, torsoMult: 1.18, moveSpeedMod: 0.86,
        fireRate: 55,
        availableModes: [FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 520,
        recoilClimb: 0.090, recoilKickH: 0.017,
        gunKickZ: 0.064, gunKickUp: 0.022,
        gunRotX: 0.090, gunRotY: 0.017, gunRotZ: 0.028,
        spreadBase: 30, spreadMax: 56,
        maxClip: 5, reserve: 25,
        type: 'PRIMARY', soundProfile: 'lynx', color: 0xf43f5e
    },
    mcx: {
        name: 'SIG MCX SPEAR .277', shortName: 'MCX SPEAR', killLabel: 'SIG MCX SPEAR',
        damage: 38, damage1: 27, range0: 36, range1: 125,
        headMult: 1.5, torsoMult: 1.05, moveSpeedMod: 0.96,
        fireRate: 700,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 360,
        recoilClimb: 0.0098, recoilKickH: 0.0038,
        gunKickZ: 0.012, gunKickUp: 0.0044,
        gunRotX: 0.0105, gunRotY: 0.0042, gunRotZ: 0.0072,
        spreadBase: 3.6, spreadMax: 19,
        maxClip: 25, reserve: 125,
        type: 'PRIMARY', soundProfile: 'mcx', color: 0xf59e0b
    },
    marlin1895: {
        name: 'MARLIN 1895 .45-70', shortName: 'MARLIN 1895', killLabel: 'MARLIN 1895',
        damage: 85, damage1: 52, range0: 30, range1: 115,
        headMult: 3.0, torsoMult: 1.25, moveSpeedMod: 0.96,
        boltCycleDuration: 0.48,
        fireRate: 95,
        availableModes: [FireMode.BOLT],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 400,
        recoilClimb: 0.036, recoilKickH: 0.007,
        gunKickZ: 0.028, gunKickUp: 0.009,
        gunRotX: 0.042, gunRotY: 0.008, gunRotZ: 0.014,
        spreadBase: 14, spreadMax: 34,
        maxClip: 6, reserve: 36,
        type: 'PRIMARY', soundProfile: 'marlin1895', color: 0xb45309
    },
    aa12: {
        name: 'AA-12 AUTO SHOTGUN', shortName: 'AA-12', killLabel: 'AA-12',
        damage: 13, damage1: 5, range0: 8, range1: 26,
        headMult: 1.15, torsoMult: 1.0, moveSpeedMod: 0.94,
        pellets: 8, pelletSpread: 0.072,
        fireRate: 300,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 215,
        recoilClimb: 0.024, recoilKickH: 0.0070,
        gunKickZ: 0.024, gunKickUp: 0.0078,
        gunRotX: 0.028, gunRotY: 0.0072, gunRotZ: 0.012,
        spreadBase: 19, spreadMax: 40,
        maxClip: 20, reserve: 60,
        type: 'PRIMARY', soundProfile: 'aa12', color: 0xdc2626
    },
    ace32: {
        name: 'GALIL ACE 32', shortName: 'ACE 32', killLabel: 'ACE 32',
        damage: 39, damage1: 27, range0: 30, range1: 110,
        headMult: 1.45, torsoMult: 1.0, moveSpeedMod: 0.98,
        fireRate: 650,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 325,
        recoilClimb: 0.0098, recoilKickH: 0.0038,
        gunKickZ: 0.0125, gunKickUp: 0.0046,
        gunRotX: 0.0110, gunRotY: 0.0044, gunRotZ: 0.0075,
        spreadBase: 3.8, spreadMax: 20,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'ace32', color: 0xef4444
    },
    ak109: {
        name: 'AK-109 ASSAULT RIFLE', shortName: 'AK-109', killLabel: 'AK-109',
        damage: 37, damage1: 26, range0: 28, range1: 105,
        headMult: 1.45, torsoMult: 1.0, moveSpeedMod: 0.98,
        fireRate: 700,
        availableModes: [FireMode.AUTO, FireMode.BURST, FireMode.SEMI],
        burstCount: 3, burstCooldown: 0.09,
        muzzleVelocity: 325,
        recoilClimb: 0.0092, recoilKickH: 0.0036,
        gunKickZ: 0.0118, gunKickUp: 0.0042,
        gunRotX: 0.010, gunRotY: 0.0040, gunRotZ: 0.0070,
        spreadBase: 3.7, spreadMax: 19,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'ak109', color: 0xf97316
    },
    m200: {
        name: 'CHEYTAC M200 INTERVENTION', shortName: 'CHEYTAC M200', killLabel: 'CHEYTAC M200',
        damage: 90, damage1: 74, range0: 60, range1: 185,
        headMult: 3.0, torsoMult: 1.25, moveSpeedMod: 0.88,
        boltCycleDuration: 1.05,
        fireRate: 44,
        availableModes: [FireMode.BOLT],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 520,
        recoilClimb: 0.054, recoilKickH: 0.009,
        gunKickZ: 0.042, gunKickUp: 0.012,
        gunRotX: 0.058, gunRotY: 0.010, gunRotZ: 0.018,
        spreadBase: 28, spreadMax: 54,
        maxClip: 7, reserve: 28,
        type: 'PRIMARY', soundProfile: 'm200', color: 0xf59e0b
    },
    dp28: {
        name: 'DP-28 DEGTYARYOV LMG', shortName: 'DP-28', killLabel: 'DP-28',
        damage: 40, damage1: 29, range0: 36, range1: 120,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 0.92,
        fireRate: 580,
        availableModes: [FireMode.AUTO],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 345,
        recoilClimb: 0.0098, recoilKickH: 0.0042,
        gunKickZ: 0.013, gunKickUp: 0.0048,
        gunRotX: 0.0115, gunRotY: 0.0046, gunRotZ: 0.0078,
        spreadBase: 5.2, spreadMax: 23,
        maxClip: 47, reserve: 188,
        type: 'PRIMARY', soundProfile: 'dp28', color: 0xd97706
    },
    g36c: {
        name: 'HK G36C CARBINE', shortName: 'HK G36C', killLabel: 'HK G36C',
        damage: 34, damage1: 20, range0: 22, range1: 88,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.02,
        fireRate: 750,
        availableModes: [FireMode.AUTO, FireMode.BURST, FireMode.SEMI],
        burstCount: 2, burstCooldown: 0.09,
        muzzleVelocity: 315,
        recoilClimb: 0.0068, recoilKickH: 0.0029,
        gunKickZ: 0.0095, gunKickUp: 0.0034,
        gunRotX: 0.0078, gunRotY: 0.0032, gunRotZ: 0.0058,
        spreadBase: 3.4, spreadMax: 18,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'g36c', color: 0x10b981
    },
    groza1: {
        name: 'OTS-14 GROZA-1', shortName: 'GROZA-1', killLabel: 'GROZA-1',
        damage: 38, damage1: 25, range0: 24, range1: 95,
        headMult: 1.45, torsoMult: 1.0, moveSpeedMod: 1.01,
        fireRate: 700,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 315,
        recoilClimb: 0.0102, recoilKickH: 0.0042,
        gunKickZ: 0.0125, gunKickUp: 0.0048,
        gunRotX: 0.0115, gunRotY: 0.0046, gunRotZ: 0.0076,
        spreadBase: 4.0, spreadMax: 20,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'groza1', color: 0xef4444
    },
    groza4: {
        name: 'OTS-14 GROZA-4', shortName: 'GROZA-4', killLabel: 'GROZA-4',
        damage: 40, damage1: 24, range0: 22, range1: 85,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.02,
        fireRate: 700,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 270,
        recoilClimb: 0.0085, recoilKickH: 0.0035,
        gunKickZ: 0.011, gunKickUp: 0.0040,
        gunRotX: 0.0095, gunRotY: 0.0038, gunRotZ: 0.0065,
        spreadBase: 3.6, spreadMax: 18,
        maxClip: 20, reserve: 100,
        type: 'PRIMARY', soundProfile: 'groza4', color: 0x10b981
    },
    hcar: {
        name: 'OHIO ORDNANCE HCAR', shortName: 'HCAR', killLabel: 'HCAR',
        damage: 45, damage1: 35, range0: 42, range1: 140,
        headMult: 1.5, torsoMult: 1.05, moveSpeedMod: 0.92,
        fireRate: 480,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 375,
        recoilClimb: 0.0145, recoilKickH: 0.0055,
        gunKickZ: 0.0165, gunKickUp: 0.0058,
        gunRotX: 0.0155, gunRotY: 0.0058, gunRotZ: 0.0095,
        spreadBase: 4.5, spreadMax: 23,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'hcar', color: 0x64748b
    },
    hk33: {
        name: 'HK33 ASSAULT RIFLE', shortName: 'HK33', killLabel: 'HK33',
        damage: 35, damage1: 25, range0: 34, range1: 118,
        headMult: 1.45, torsoMult: 1.0, moveSpeedMod: 0.97,
        fireRate: 750,
        availableModes: [FireMode.AUTO, FireMode.BURST, FireMode.SEMI],
        burstCount: 3, burstCooldown: 0.09,
        muzzleVelocity: 340,
        recoilClimb: 0.0076, recoilKickH: 0.0031,
        gunKickZ: 0.0102, gunKickUp: 0.0036,
        gunRotX: 0.0084, gunRotY: 0.0036, gunRotZ: 0.0064,
        spreadBase: 3.4, spreadMax: 18,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'hk33', color: 0x38bdf8
    },
    honeybadger: {
        name: 'AAC HONEY BADGER', shortName: 'HONEY BADGER', killLabel: 'HONEY BADGER',
        damage: 34, damage1: 19, range0: 22, range1: 82,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.02,
        fireRate: 780,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 285,
        recoilClimb: 0.0074, recoilKickH: 0.0030,
        gunKickZ: 0.0095, gunKickUp: 0.0035,
        gunRotX: 0.0080, gunRotY: 0.0034, gunRotZ: 0.0060,
        spreadBase: 3.6, spreadMax: 18,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'honeybadger', color: 0xf59e0b
    },
    m14: {
        name: 'SPRINGFIELD M14', shortName: 'M14', killLabel: 'M14',
        damage: 46, damage1: 36, range0: 44, range1: 138,
        headMult: 1.70, torsoMult: 1.10, moveSpeedMod: 0.96,
        fireRate: 360,
        availableModes: [FireMode.SEMI, FireMode.AUTO],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 415,
        recoilClimb: 0.020, recoilKickH: 0.0055,
        gunKickZ: 0.020, gunKickUp: 0.0064,
        gunRotX: 0.024, gunRotY: 0.0058, gunRotZ: 0.010,
        spreadBase: 6.4, spreadMax: 28,
        maxClip: 20, reserve: 80,
        type: 'PRIMARY', soundProfile: 'm14', color: 0xb45309
    },
    m60: {
        name: 'M60 GENERAL PURPOSE LMG', shortName: 'M60', killLabel: 'M60',
        damage: 42, damage1: 30, range0: 38, range1: 128,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 0.87,
        fireRate: 550,
        availableModes: [FireMode.AUTO],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 355,
        recoilClimb: 0.0132, recoilKickH: 0.0055,
        gunKickZ: 0.016, gunKickUp: 0.0058,
        gunRotX: 0.015, gunRotY: 0.0058, gunRotZ: 0.0095,
        spreadBase: 7.2, spreadMax: 29,
        maxClip: 100, reserve: 200,
        type: 'PRIMARY', soundProfile: 'm60', color: 0xa855f7
    },
    mk47: {
        name: 'CMMG MK47 MUTANT', shortName: 'MK47 MUTANT', killLabel: 'MK47 MUTANT',
        damage: 41, damage1: 29, range0: 32, range1: 115,
        headMult: 1.45, torsoMult: 1.0, moveSpeedMod: 0.97,
        fireRate: 630,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 325,
        recoilClimb: 0.0112, recoilKickH: 0.0044,
        gunKickZ: 0.013, gunKickUp: 0.0048,
        gunRotX: 0.0118, gunRotY: 0.0046, gunRotZ: 0.0078,
        spreadBase: 3.9, spreadMax: 20,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'mk47', color: 0xef4444
    },
    sl8: {
        name: 'HK SL8 MARKSMAN', shortName: 'HK SL8', killLabel: 'HK SL8',
        damage: 48, damage1: 36, range0: 46, range1: 140,
        headMult: 1.80, torsoMult: 1.05, moveSpeedMod: 0.97,
        fireRate: 380,
        availableModes: [FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 410,
        recoilClimb: 0.0145, recoilKickH: 0.0040,
        gunKickZ: 0.016, gunKickUp: 0.0052,
        gunRotX: 0.018, gunRotY: 0.0046, gunRotZ: 0.0080,
        spreadBase: 5.5, spreadMax: 24,
        maxClip: 10, reserve: 60,
        type: 'PRIMARY', soundProfile: 'sl8', color: 0x10b981
    },
    trg42: {
        name: 'SAKO TRG-42 .338', shortName: 'TRG-42', killLabel: 'TRG-42',
        damage: 88, damage1: 70, range0: 50, range1: 165,
        headMult: 3.0, torsoMult: 1.25, moveSpeedMod: 0.92,
        boltCycleDuration: 0.92,
        fireRate: 50,
        availableModes: [FireMode.BOLT],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 500,
        recoilClimb: 0.048, recoilKickH: 0.0085,
        gunKickZ: 0.036, gunKickUp: 0.011,
        gunRotX: 0.052, gunRotY: 0.0095, gunRotZ: 0.017,
        spreadBase: 26, spreadMax: 50,
        maxClip: 5, reserve: 25,
        type: 'PRIMARY', soundProfile: 'trg42', color: 0xf59e0b
    },
    dsr1: {
        name: 'DSR-1 PRECISION .338', shortName: 'DSR-1', killLabel: 'DSR-1',
        damage: 88, damage1: 72, range0: 55, range1: 175,
        headMult: 3.0, torsoMult: 1.25, moveSpeedMod: 0.91,
        boltCycleDuration: 0.95,
        fireRate: 48,
        availableModes: [FireMode.BOLT],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 510,
        recoilClimb: 0.046, recoilKickH: 0.0080,
        gunKickZ: 0.035, gunKickUp: 0.010,
        gunRotX: 0.050, gunRotY: 0.0090, gunRotZ: 0.016,
        spreadBase: 25, spreadMax: 48,
        maxClip: 5, reserve: 25,
        type: 'PRIMARY', soundProfile: 'dsr1', color: 0xf59e0b
    },
    vector: {
        name: 'KRISS VECTOR .45', shortName: 'VECTOR', killLabel: 'KRISS VECTOR',
        damage: 31, damage1: 15, range0: 15, range1: 52,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.05,
        fireRate: 1200,
        availableModes: [FireMode.AUTO, FireMode.BURST, FireMode.SEMI],
        burstCount: 2, burstCooldown: 0.07,
        muzzleVelocity: 260,
        recoilClimb: 0.0056, recoilKickH: 0.0034,
        gunKickZ: 0.0075, gunKickUp: 0.0026,
        gunRotX: 0.0052, gunRotY: 0.0032, gunRotZ: 0.0050,
        spreadBase: 4.0, spreadMax: 20,
        maxClip: 25, reserve: 125,
        type: 'PRIMARY', soundProfile: 'vector', color: 0x06b6d4
    },
    fnfal: {
        name: 'FN FAL 50.00', shortName: 'FN FAL', killLabel: 'FN FAL',
        damage: 42, damage1: 30, range0: 36, range1: 128,
        headMult: 1.5, torsoMult: 1.10, moveSpeedMod: 0.94,
        fireRate: 650,
        availableModes: [FireMode.SEMI, FireMode.AUTO],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 380,
        recoilClimb: 0.0155, recoilKickH: 0.0055,
        gunKickZ: 0.017, gunKickUp: 0.0058,
        gunRotX: 0.018, gunRotY: 0.0058, gunRotZ: 0.0095,
        spreadBase: 5.0, spreadMax: 24,
        maxClip: 20, reserve: 100,
        type: 'PRIMARY', soundProfile: 'fnfal', color: 0xd97706
    },
    l34a1: {
        name: 'STERLING L34A1', shortName: 'L34A1', killLabel: 'L34A1',
        damage: 38, damage1: 21, range0: 22, range1: 78,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.05,
        fireRate: 560,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 270,
        recoilClimb: 0.0044, recoilKickH: 0.0026,
        gunKickZ: 0.0072, gunKickUp: 0.0024,
        gunRotX: 0.0046, gunRotY: 0.0026, gunRotZ: 0.0044,
        spreadBase: 3.2, spreadMax: 16,
        maxClip: 34, reserve: 136,
        type: 'PRIMARY', soundProfile: 'l34a1', color: 0x10b981
    },
    asval: {
        name: 'AS VAL SUPPRESSED AR', shortName: 'AS VAL', killLabel: 'AS VAL',
        damage: 34, damage1: 20, range0: 22, range1: 80,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.00,
        fireRate: 900,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 265,
        recoilClimb: 0.0095, recoilKickH: 0.0038,
        gunKickZ: 0.0105, gunKickUp: 0.0038,
        gunRotX: 0.0095, gunRotY: 0.0038, gunRotZ: 0.0066,
        spreadBase: 4.0, spreadMax: 20,
        maxClip: 20, reserve: 120,
        type: 'PRIMARY', soundProfile: 'asval', color: 0x10b981
    },
    vss: {
        name: 'VSS VINTOREZ DMR', shortName: 'VSS', killLabel: 'VSS VINTOREZ',
        damage: 48, damage1: 36, range0: 28, range1: 105,
        headMult: 1.75, torsoMult: 1.10, moveSpeedMod: 0.97,
        fireRate: 420,
        availableModes: [FireMode.SEMI, FireMode.AUTO],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 310,
        recoilClimb: 0.0165, recoilKickH: 0.0048,
        gunKickZ: 0.016, gunKickUp: 0.0054,
        gunRotX: 0.018, gunRotY: 0.0050, gunRotZ: 0.0085,
        spreadBase: 5.0, spreadMax: 23,
        maxClip: 10, reserve: 60,
        type: 'PRIMARY', soundProfile: 'vss', color: 0xf97316
    },
    sr3m: {
        name: 'SR-3M VIKHR', shortName: 'SR-3M', killLabel: 'SR-3M',
        damage: 34, damage1: 18, range0: 18, range1: 72,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.01,
        fireRate: 900,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 270,
        recoilClimb: 0.0115, recoilKickH: 0.0046,
        gunKickZ: 0.0115, gunKickUp: 0.0042,
        gunRotX: 0.0108, gunRotY: 0.0044, gunRotZ: 0.0074,
        spreadBase: 4.5, spreadMax: 22,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'sr3m', color: 0x38bdf8
    },
    beryl: {
        name: 'FB BERYL M762', shortName: 'BERYL M762', killLabel: 'BERYL M762',
        damage: 38, damage1: 26, range0: 26, range1: 102,
        headMult: 1.45, torsoMult: 1.0, moveSpeedMod: 0.98,
        fireRate: 700,
        availableModes: [FireMode.AUTO, FireMode.BURST, FireMode.SEMI],
        burstCount: 3, burstCooldown: 0.09,
        muzzleVelocity: 325,
        recoilClimb: 0.0108, recoilKickH: 0.0044,
        gunKickZ: 0.0128, gunKickUp: 0.0048,
        gunRotX: 0.0115, gunRotY: 0.0046, gunRotZ: 0.0078,
        spreadBase: 4.0, spreadMax: 21,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'beryl', color: 0xef4444
    },
    an94: {
        name: 'AN-94 ABAKAN', shortName: 'AN-94', killLabel: 'AN-94',
        damage: 32, damage1: 23, range0: 32, range1: 118,
        headMult: 1.45, torsoMult: 1.0, moveSpeedMod: 0.98,
        fireRate: 600, burstFireRate: 1800,
        availableModes: [FireMode.BURST, FireMode.AUTO, FireMode.SEMI],
        burstCount: 2, burstCooldown: 0.06,
        muzzleVelocity: 350,
        recoilClimb: 0.0058, recoilKickH: 0.0022,
        gunKickZ: 0.0085, gunKickUp: 0.0030,
        gunRotX: 0.0068, gunRotY: 0.0028, gunRotZ: 0.0050,
        spreadBase: 2.8, spreadMax: 15,
        maxClip: 30, reserve: 120,
        type: 'PRIMARY', soundProfile: 'an94', color: 0xef4444
    },
    g17: {
        name: 'G17 GEN 5 MOS',
        damage: 32, damage1: 19, range0: 16, range1: 58,
        headMult: 1.5, torsoMult: 1.0, moveSpeedMod: 1.08,
        fireRate: 540,
        availableModes: [FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 270,
        recoilClimb: 0.0085, recoilKickH: 0.0032,
        gunKickZ: 0.012, gunKickUp: 0.0045,
        gunRotX: 0.014, gunRotY: 0.0036, gunRotZ: 0.0065,
        spreadBase: 3.4, spreadMax: 16,
        maxClip: 17, reserve: 68,
        type: 'SECONDARY', soundProfile: 'g17', color: 0x38bdf8
    },
    uzi: {
        name: 'IMI UZI SMG',
        damage: 26, damage1: 15, range0: 15, range1: 54,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.06,
        fireRate: 850,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 245,
        recoilClimb: 0.0078, recoilKickH: 0.0052,
        gunKickZ: 0.0095, gunKickUp: 0.0038,
        gunRotX: 0.0080, gunRotY: 0.0048, gunRotZ: 0.0070,
        spreadBase: 5.5, spreadMax: 24,
        maxClip: 32, reserve: 96,
        type: 'SECONDARY', soundProfile: 'uzi', color: 0x22c55e
    },
    revolver: {
        name: 'MAGNUM REVOLVER',
        damage: 66, damage1: 40, range0: 22, range1: 78,
        headMult: 2.2, torsoMult: 1.05, moveSpeedMod: 1.06,
        fireRate: 200,
        availableModes: [FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 380,
        recoilClimb: 0.028, recoilKickH: 0.0065,
        gunKickZ: 0.028, gunKickUp: 0.011,
        gunRotX: 0.042, gunRotY: 0.0065, gunRotZ: 0.013,
        spreadBase: 3.2, spreadMax: 19,
        maxClip: 6, reserve: 36,
        type: 'SECONDARY', soundProfile: 'revolver', color: 0xf59e0b
    },
    deagle: {
        name: 'DESERT EAGLE .50 AE',
        damage: 58, damage1: 34, range0: 20, range1: 72,
        headMult: 2.0, torsoMult: 1.05, moveSpeedMod: 1.06,
        fireRate: 250,
        availableModes: [FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 385,
        recoilClimb: 0.025, recoilKickH: 0.0060,
        gunKickZ: 0.025, gunKickUp: 0.0095,
        gunRotX: 0.036, gunRotY: 0.0060, gunRotZ: 0.0115,
        spreadBase: 3.4, spreadMax: 19,
        maxClip: 7, reserve: 42,
        type: 'SECONDARY', soundProfile: 'deagle', color: 0xfbbf24
    },
    fiveseven: {
        name: 'FN FIVE-SEVEN',
        damage: 32, damage1: 22, range0: 24, range1: 78,
        headMult: 1.5, torsoMult: 1.0, moveSpeedMod: 1.08,
        fireRate: 540,
        availableModes: [FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 360,
        recoilClimb: 0.0068, recoilKickH: 0.0028,
        gunKickZ: 0.0095, gunKickUp: 0.0032,
        gunRotX: 0.011, gunRotY: 0.0032, gunRotZ: 0.0055,
        spreadBase: 2.6, spreadMax: 14,
        maxClip: 20, reserve: 60,
        type: 'SECONDARY', soundProfile: 'fiveseven', color: 0x38bdf8
    },
    m9: {
        name: 'BERETTA M9',
        damage: 34, damage1: 20, range0: 18, range1: 62,
        headMult: 1.5, torsoMult: 1.0, moveSpeedMod: 1.08,
        fireRate: 520,
        availableModes: [FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 320,
        recoilClimb: 0.0078, recoilKickH: 0.0030,
        gunKickZ: 0.0105, gunKickUp: 0.0038,
        gunRotX: 0.013, gunRotY: 0.0038, gunRotZ: 0.0065,
        spreadBase: 2.8, spreadMax: 15,
        maxClip: 15, reserve: 60,
        type: 'SECONDARY', soundProfile: 'm9', color: 0x64748b
    },
    m1911: {
        name: 'M1911 .45 ACP', killLabel: 'M1911',
        damage: 44, damage1: 24, range0: 16, range1: 60,
        headMult: 1.5, torsoMult: 1.05, moveSpeedMod: 1.08,
        fireRate: 420,
        availableModes: [FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 265,
        recoilClimb: 0.0135, recoilKickH: 0.0040,
        gunKickZ: 0.016, gunKickUp: 0.0062,
        gunRotX: 0.021, gunRotY: 0.0042, gunRotZ: 0.0078,
        spreadBase: 3.0, spreadMax: 16,
        maxClip: 8, reserve: 48,
        type: 'SECONDARY', soundProfile: 'm1911', color: 0xd97706
    },
    tec9: {
        name: 'TEC-9 MACHINE PISTOL',
        damage: 26, damage1: 14, range0: 14, range1: 50,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.07,
        fireRate: 750,
        availableModes: [FireMode.SEMI, FireMode.AUTO],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 280,
        recoilClimb: 0.0105, recoilKickH: 0.0050,
        gunKickZ: 0.0125, gunKickUp: 0.0048,
        gunRotX: 0.016, gunRotY: 0.0052, gunRotZ: 0.0085,
        spreadBase: 4.5, spreadMax: 22,
        maxClip: 24, reserve: 72,
        type: 'SECONDARY', soundProfile: 'tec9', color: 0xf59e0b
    },
    skorpion: {
        name: 'SKORPION VZ. 61',
        damage: 25, damage1: 14, range0: 14, range1: 50,
        headMult: 1.4, torsoMult: 1.0, moveSpeedMod: 1.07,
        fireRate: 850,
        availableModes: [FireMode.AUTO, FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 260,
        recoilClimb: 0.0080, recoilKickH: 0.0042,
        gunKickZ: 0.010, gunKickUp: 0.0038,
        gunRotX: 0.013, gunRotY: 0.0045, gunRotZ: 0.0075,
        spreadBase: 4.2, spreadMax: 21,
        maxClip: 20, reserve: 60,
        type: 'SECONDARY', soundProfile: 'skorpion', color: 0x64748b
    },
    rpg: {
        name: 'RPG-7 ROCKET LAUNCHER', killLabel: 'RPG',
        damage: 200, damage1: 200, range0: 40, range1: 120,
        headMult: 1.0, torsoMult: 1.0, moveSpeedMod: 0.85,
        fireRate: 30,
        availableModes: [FireMode.SEMI],
        burstCount: 1, burstCooldown: 0,
        muzzleVelocity: 42,
        recoilClimb: 0.055, recoilKickH: 0.012,
        gunKickZ: 0.045, gunKickUp: 0.018,
        gunRotX: 0.065, gunRotY: 0.012, gunRotZ: 0.020,
        spreadBase: 6, spreadMax: 24,
        maxClip: 1, reserve: 1,
        type: 'PRIMARY', soundProfile: 'rpg', color: 0xf97316
    }
};

/* Melee weapons: no ammo, attacked with LMB (slash) / RMB (stab). Equip with E or 3. */
WEAPONS.bayonet = {
    name: 'M9 BAYONET', killLabel: 'M9 BAYONET',
    damage: 55, damage1: 55, range0: 2, range1: 2,
    moveSpeedMod: 1.12,
    fireRate: 120,
    availableModes: ['MELEE'],
    burstCount: 1, burstCooldown: 0,
    muzzleVelocity: 0,
    recoilClimb: 0, recoilKickH: 0, gunKickZ: 0, gunKickUp: 0,
    gunRotX: 0, gunRotY: 0, gunRotZ: 0,
    spreadBase: 0, spreadMax: 0,
    maxClip: 0, reserve: 0,
    type: 'MELEE', soundProfile: 'bayonet', color: 0x94a3b8
};
WEAPONS.karambit = {
    name: 'KARAMBIT RUBY', killLabel: 'KARAMBIT',
    damage: 60, damage1: 60, range0: 2, range1: 2,
    moveSpeedMod: 1.12,
    fireRate: 135,
    availableModes: ['MELEE'],
    burstCount: 1, burstCooldown: 0,
    muzzleVelocity: 0,
    recoilClimb: 0, recoilKickH: 0, gunKickZ: 0, gunKickUp: 0,
    gunRotX: 0, gunRotY: 0, gunRotZ: 0,
    spreadBase: 0, spreadMax: 0,
    maxClip: 0, reserve: 0,
    type: 'MELEE', soundProfile: 'karambit', color: 0xe11d48
};

Object.defineProperty(WEAPONS, 'scar-h', { value: WEAPONS.scarh, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'five-seven', { value: WEAPONS.fiveseven, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'tec-9', { value: WEAPONS.tec9, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'ak47', { value: WEAPONS.akm, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'beretta', { value: WEAPONS.m9, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'magnum', { value: WEAPONS.revolver, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'bar_m1918', { value: WEAPONS.bar, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'barm1918', { value: WEAPONS.bar, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'mosin_nagant', { value: WEAPONS.mosin, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'm16a1', { value: WEAPONS.m16, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'm16a4', { value: WEAPONS.m16, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'mk14ebr', { value: WEAPONS.mk14, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'gm6', { value: WEAPONS.lynx, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'gm6_lynx', { value: WEAPONS.lynx, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'sig_mcx', { value: WEAPONS.mcx, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'mcx_spear', { value: WEAPONS.mcx, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'marlin', { value: WEAPONS.marlin1895, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'marlin_1895', { value: WEAPONS.marlin1895, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'marlin_1895_gbl', { value: WEAPONS.marlin1895, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'marlin_1895_sbl', { value: WEAPONS.marlin1895, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'aa-12', { value: WEAPONS.aa12, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'ace_32', { value: WEAPONS.ace32, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'ak-109', { value: WEAPONS.ak109, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'cheytac_m200', { value: WEAPONS.m200, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'cheytac', { value: WEAPONS.m200, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'dp-28', { value: WEAPONS.dp28, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'groza-1', { value: WEAPONS.groza1, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'groza', { value: WEAPONS.groza1, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'groza_4', { value: WEAPONS.groza4, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'groza-4', { value: WEAPONS.groza4, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'honey_badger', { value: WEAPONS.honeybadger, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'mk47_mutant', { value: WEAPONS.mk47, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'trg-42', { value: WEAPONS.trg42, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'dsr', { value: WEAPONS.dsr1, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'dsr-1', { value: WEAPONS.dsr1, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'dsr_1', { value: WEAPONS.dsr1, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'kriss_vector', { value: WEAPONS.vector, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'fn_fal', { value: WEAPONS.fnfal, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'fal', { value: WEAPONS.fnfal, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'sterling', { value: WEAPONS.l34a1, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'as_val', { value: WEAPONS.asval, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'as-val', { value: WEAPONS.asval, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'vss_vintorez', { value: WEAPONS.vss, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'sr-3m', { value: WEAPONS.sr3m, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'sr3_m', { value: WEAPONS.sr3m, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'beryl-m762', { value: WEAPONS.beryl, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'beryl_m762', { value: WEAPONS.beryl, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'm762', { value: WEAPONS.beryl, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'an-94', { value: WEAPONS.an94, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'an_94', { value: WEAPONS.an94, enumerable: false, configurable: true, writable: true });
Object.defineProperty(WEAPONS, 'abakan', { value: WEAPONS.an94, enumerable: false, configurable: true, writable: true });

const ATTACHMENTS = {
    scope: {
        iron: { name: 'Iron Sights (Fast ADS)', fovMultiplier: 0.75, useSniperOverlay: false, adsSpeedMod: 1.15 },
        reddot: { name: 'Coyote Red Dot Sight', fovMultiplier: 0.65, useSniperOverlay: false, adsSpeedMod: 1.05 },
        acog: { name: 'ACOG 4x Tactical Scope', fovMultiplier: 0.42, useSniperOverlay: false, recoilMod: 1.12, adsSpeedMod: 0.85 },
        sniper: { name: '8x High-Power Sniper Scope', fovMultiplier: 0.22, useSniperOverlay: true, recoilMod: 1.2, adsSpeedMod: 0.72 },
        pso1: { name: 'PSO-1 3x Scope (SVD/VSS)', fovMultiplier: 0.30, useSniperOverlay: true, recoilMod: 1.1, adsSpeedMod: 0.82 }
    },
    muzzle: {
        none: { name: 'Standard Flash Hider', recoilClimbMod: 1.0, recoilKickHMod: 1.0, velocityMod: 1.0, rangeMod: 1.0 },
        suppressor: { name: 'PBS Tactical Suppressor', recoilClimbMod: 0.90, recoilKickHMod: 0.90, velocityMod: 0.88, rangeMod: 0.88 },
        compensator: { name: 'Recoil Compensator', recoilClimbMod: 0.94, recoilKickHMod: 0.65, velocityMod: 1.0, rangeMod: 1.0 },
        brake: { name: 'Heavy Muzzle Brake', recoilClimbMod: 0.72, recoilKickHMod: 1.08, velocityMod: 1.0, rangeMod: 1.0 }
    },
    stock: {
        standard: { name: 'Default Stock', recoilClimbMod: 1.0, speedMod: 1.0, adsSpeedMod: 1.0 },
        removed:  { name: 'Remove Stock',  recoilClimbMod: 1.18, speedMod: 1.10, adsSpeedMod: 1.12 }
    },
    mag: {
        standard: { name: 'Standard Magazine', clipMod: 1.0, speedMod: 1.0, recoilClimbMod: 1.0, adsSpeedMod: 1.0 },
        extended: { name: 'Extended Mag (+50%)', clipMod: 1.5, speedMod: 0.96, recoilClimbMod: 1.04, adsSpeedMod: 0.94 },
        drum: { name: 'High-Cap Drum Mag (+100%)', clipMod: 2.0, speedMod: 0.90, recoilClimbMod: 1.10, adsSpeedMod: 0.82 }
    },
    handle: {
        none: { name: 'None (Standard Handguard)', recoilClimbMod: 1.0, recoilKickHMod: 1.0, adsSpeedMod: 1.0 },
        vertical: { name: 'Vertical Foregrip (-Recoil)', recoilClimbMod: 0.78, recoilKickHMod: 0.90, adsSpeedMod: 0.96 },
        angled: { name: 'Angled Grip (+ADS Speed)', recoilClimbMod: 0.88, recoilKickHMod: 0.86, adsSpeedMod: 1.22 },
        stubby: { name: 'Tactical Stubby Grip (+Stability)', recoilClimbMod: 0.84, recoilKickHMod: 0.78, adsSpeedMod: 1.0 },
        skeleton: { name: 'Skeleton Grip (+Handling)', recoilClimbMod: 0.90, recoilKickHMod: 0.85, adsSpeedMod: 1.15 },
        folding: { name: 'Folding Grip (-Recoil)', recoilClimbMod: 0.80, recoilKickHMod: 0.92, adsSpeedMod: 1.0 }
    }
};

// Normalize weapon class flags (bolt-action, heavy sniper, ADS speed multiplier) across all WEAPONS entries
(function initWeaponClassificationFlags() {
    const boltSet = new Set(['AWP', 'mosin', 'marlin1895', 'm200', 'trg42', 'dsr1']);
    const heavySniperSet = new Set(['AWP', 'barrett', 'lynx', 'm200', 'trg42', 'dsr1', 'mosin']);
    const smgSet = new Set(['mp5', 'mp5k', 'mp5sd', 'p90', 'ump45', 'vector', 'thompson', 'l34a1']);
    const lmgSet = new Set(['m249', 'pkm', 'rpd', 'm60', 'dp28']);
    const shotgunSet = new Set(['spas12', 'benellim4', 'aa12', 'toz34']);
    Object.keys(WEAPONS).forEach((k) => {
        const w = WEAPONS[k];
        if (!w || typeof w !== 'object') return;
        const hasBoltMode = Array.isArray(w.availableModes) && w.availableModes.includes(FireMode.BOLT);
        w.isBoltAction = Boolean(w.isBoltAction || hasBoltMode || boltSet.has(k));
        w.isHeavySniper = Boolean(w.isHeavySniper || heavySniperSet.has(k));
        if (typeof w.adsClassMult !== 'number') {
            if (w.type === 'SECONDARY' || smgSet.has(k)) w.adsClassMult = 1.20;
            else if (shotgunSet.has(k)) w.adsClassMult = 1.05;
            else if (lmgSet.has(k)) w.adsClassMult = 0.80;
            else if (w.isHeavySniper || k === 'svd' || k === 'vss' || k === 'sl8' || k === 'mk14') w.adsClassMult = 0.78;
            else w.adsClassMult = 1.0;
        }
    });
})();

function getCombinedAdsSpeedMult() {
    const w = currentWeapon || {};
    const lo = currentLoadout || {};
    const s = (ATTACHMENTS.scope[lo.scope]?.adsSpeedMod) || 1.0;
    const st = (ATTACHMENTS.stock[lo.stock]?.adsSpeedMod) || 1.0;
    const m = (ATTACHMENTS.mag[lo.mag]?.adsSpeedMod) || 1.0;
    const h = (ATTACHMENTS.handle[lo.handle]?.adsSpeedMod) || 1.0;
    const cls = w.adsClassMult || 1.0;
    const hx = (window.Heroic && window.Heroic.active && window.Heroic.getPlayerStats)
        ? (window.Heroic.getPlayerStats()?.adsSpeedMult || 1.0)
        : 1.0;
    return Math.max(0.45, Math.min(2.2, cls * s * st * m * h * hx));
}

const defaultLoadout = { scope: 'iron', muzzle: 'none', stock: 'standard', mag: 'standard', handle: 'none', skin: 'default' };

// Weapons with removable stock support (dedicated stock mesh hide and/or clean rear-stock geometry trim)
const REMOVABLE_STOCK_WEAPONS = {
    m4a1: true,
    akm: true,
    m16: true,
    m16a1: true,
    m16a4: true,
    g36: true,
    g36c: true,
    ace32: true,
    ace_32: true,
    ak109: true,
    'ak-109': true,
    mk47: true,
    mk47_mutant: true,
    asval: true,
    beryl: true,
    m762: true,
    sr3m: true,
    vector: true,
    mcx: true,
    sig_mcx: true,
    mcx_spear: true,
    hcar: true,
    mk14: true,
    mk14ebr: true,
    m249: true,
    mp5k: true,
    mp5sd: true,
    uzi: true,
    benellim4: true,
    spas12: true
};
function canWeaponChangeStock(wKey) {
    const key = String(wKey || '').trim();
    if (!key) return false;
    return Boolean(REMOVABLE_STOCK_WEAPONS[key] || REMOVABLE_STOCK_WEAPONS[key.toLowerCase()]);
}
if (typeof window !== 'undefined') window.canWeaponChangeStock = canWeaponChangeStock;
const loadouts = {
    m4a1:      { ...defaultLoadout, gun: 'm4a1' },
    scarl:     { ...defaultLoadout, gun: 'scarl' },
    scarh:     { ...defaultLoadout, gun: 'scarh' },
    akm:       { ...defaultLoadout, gun: 'akm' },
    famas:     { ...defaultLoadout, gun: 'famas' },
    aug:       { ...defaultLoadout, gun: 'aug' },
    AWP:       { ...defaultLoadout, gun: 'AWP', scope: 'sniper' },
    barrett:   { ...defaultLoadout, gun: 'barrett', scope: 'sniper' },
    mp5:       { ...defaultLoadout, gun: 'mp5' },
    mp5k:      { ...defaultLoadout, gun: 'mp5k' },
    mp5sd:     { ...defaultLoadout, gun: 'mp5sd', muzzle: 'none' },
    p90:       { ...defaultLoadout, gun: 'p90' },
    ump45:     { ...defaultLoadout, gun: 'ump45' },
    svd:       { ...defaultLoadout, gun: 'svd', scope: 'pso1' },
    toz34:     { ...defaultLoadout, gun: 'toz34' },
    benellim4: { ...defaultLoadout, gun: 'benellim4' },
    spas12:    { ...defaultLoadout, gun: 'spas12' },
    m249:      { ...defaultLoadout, gun: 'm249' },
    bar:       { ...defaultLoadout, gun: 'bar' },
    thompson:  { ...defaultLoadout, gun: 'thompson' },
    g3:        { ...defaultLoadout, gun: 'g3' },
    m16:       { ...defaultLoadout, gun: 'm16' },
    mosin:     { ...defaultLoadout, gun: 'mosin' },
    g36:       { ...defaultLoadout, gun: 'g36' },
    rpd:       { ...defaultLoadout, gun: 'rpd' },
    mk14:      { ...defaultLoadout, gun: 'mk14' },
    pkm:       { ...defaultLoadout, gun: 'pkm' },
    lynx:      { ...defaultLoadout, gun: 'lynx', scope: 'sniper' },
    mcx:       { ...defaultLoadout, gun: 'mcx' },
    marlin1895:{ ...defaultLoadout, gun: 'marlin1895' },
    aa12:      { ...defaultLoadout, gun: 'aa12' },
    ace32:     { ...defaultLoadout, gun: 'ace32' },
    ak109:     { ...defaultLoadout, gun: 'ak109' },
    m200:      { ...defaultLoadout, gun: 'm200', scope: 'sniper' },
    dp28:      { ...defaultLoadout, gun: 'dp28' },
    g36c:      { ...defaultLoadout, gun: 'g36c' },
    groza1:    { ...defaultLoadout, gun: 'groza1' },
    groza4:    { ...defaultLoadout, gun: 'groza4', muzzle: 'none' },
    hcar:      { ...defaultLoadout, gun: 'hcar' },
    hk33:      { ...defaultLoadout, gun: 'hk33' },
    honeybadger:{ ...defaultLoadout, gun: 'honeybadger', muzzle: 'none' },
    m14:       { ...defaultLoadout, gun: 'm14' },
    m60:       { ...defaultLoadout, gun: 'm60' },
    mk47:      { ...defaultLoadout, gun: 'mk47' },
    sl8:       { ...defaultLoadout, gun: 'sl8' },
    trg42:     { ...defaultLoadout, gun: 'trg42', scope: 'sniper' },
    dsr1:      { ...defaultLoadout, gun: 'dsr1', scope: 'sniper' },
    vector:    { ...defaultLoadout, gun: 'vector' },
    fnfal:     { ...defaultLoadout, gun: 'fnfal' },
    l34a1:     { ...defaultLoadout, gun: 'l34a1' },
    asval:     { ...defaultLoadout, gun: 'asval', muzzle: 'none' },
    vss:       { ...defaultLoadout, gun: 'vss', scope: 'pso1', muzzle: 'none' },
    sr3m:      { ...defaultLoadout, gun: 'sr3m', muzzle: 'none' },
    beryl:     { ...defaultLoadout, gun: 'beryl' },
    an94:      { ...defaultLoadout, gun: 'an94' },
    g17:       { ...defaultLoadout, gun: 'g17' },
    m1911:     { ...defaultLoadout, gun: 'm1911' },
    uzi:       { ...defaultLoadout, gun: 'uzi' },
    revolver:  { ...defaultLoadout, gun: 'revolver' },
    deagle:    { ...defaultLoadout, gun: 'deagle' },
    fiveseven: { ...defaultLoadout, gun: 'fiveseven' },
    m9:        { ...defaultLoadout, gun: 'm9' },
    tec9:      { ...defaultLoadout, gun: 'tec9' },
    skorpion:  { ...defaultLoadout, gun: 'skorpion' },
    rpg:       { ...defaultLoadout, gun: 'rpg' },
    bayonet:   { ...defaultLoadout, gun: 'bayonet' },
    karambit:  { ...defaultLoadout, gun: 'karambit' }
};

Object.defineProperty(loadouts, 'scar-h', { value: loadouts.scarh, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'five-seven', { value: loadouts.fiveseven, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'tec-9', { value: loadouts.tec9, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'ak47', { value: loadouts.akm, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'beretta', { value: loadouts.m9, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'magnum', { value: loadouts.revolver, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'bar_m1918', { value: loadouts.bar, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'barm1918', { value: loadouts.bar, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'mosin_nagant', { value: loadouts.mosin, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'm16a1', { value: loadouts.m16, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'm16a4', { value: loadouts.m16, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'mk14ebr', { value: loadouts.mk14, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'gm6', { value: loadouts.lynx, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'gm6_lynx', { value: loadouts.lynx, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'sig_mcx', { value: loadouts.mcx, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'mcx_spear', { value: loadouts.mcx, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'marlin', { value: loadouts.marlin1895, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'marlin_1895', { value: loadouts.marlin1895, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'marlin_1895_gbl', { value: loadouts.marlin1895, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'marlin_1895_sbl', { value: loadouts.marlin1895, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'aa-12', { value: loadouts.aa12, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'ace_32', { value: loadouts.ace32, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'ak-109', { value: loadouts.ak109, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'cheytac_m200', { value: loadouts.m200, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'cheytac', { value: loadouts.m200, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'dp-28', { value: loadouts.dp28, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'groza-1', { value: loadouts.groza1, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'groza', { value: loadouts.groza1, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'groza_4', { value: loadouts.groza4, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'groza-4', { value: loadouts.groza4, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'honey_badger', { value: loadouts.honeybadger, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'mk47_mutant', { value: loadouts.mk47, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'trg-42', { value: loadouts.trg42, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'dsr', { value: loadouts.dsr1, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'dsr-1', { value: loadouts.dsr1, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'dsr_1', { value: loadouts.dsr1, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'kriss_vector', { value: loadouts.vector, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'fn_fal', { value: loadouts.fnfal, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'fal', { value: loadouts.fnfal, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'sterling', { value: loadouts.l34a1, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'as_val', { value: loadouts.asval, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'as-val', { value: loadouts.asval, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'vss_vintorez', { value: loadouts.vss, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'sr-3m', { value: loadouts.sr3m, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'sr3_m', { value: loadouts.sr3m, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'beryl-m762', { value: loadouts.beryl, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'beryl_m762', { value: loadouts.beryl, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'm762', { value: loadouts.beryl, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'an-94', { value: loadouts.an94, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'an_94', { value: loadouts.an94, enumerable: false, configurable: true, writable: true });
Object.defineProperty(loadouts, 'abakan', { value: loadouts.an94, enumerable: false, configurable: true, writable: true });

/* 1 PRIMARY + 1 SECONDARY + 1 MELEE SPAWN LOADOUT STATE */
Object.keys(WEAPONS).forEach(k => {
    if ((WEAPONS[k].type === 'SECONDARY' || WEAPONS[k].type === 'UTILITY') && loadouts[k]) {
        loadouts[k].stock = 'standard';
        loadouts[k].handle = 'none';
    }
});
let selectedPrimaryKey = 'm4a1';
let selectedSecondaryKey = 'g17';
let selectedMeleeKey = 'bayonet';
let activeSlot = 'primary'; 
let spawnedSlots = {
    primary:   { key: 'm4a1', clip: 30, reserve: 120, fireModeIndex: 0 },
    secondary: { key: 'g17',  clip: 17, reserve: 68,  fireModeIndex: 0 },
    melee:     { key: 'bayonet', clip: 0, reserve: 0, fireModeIndex: 0 }
};

let currentWeaponKey = selectedPrimaryKey;
let currentWeapon = WEAPONS[currentWeaponKey];
let currentLoadout = loadouts[currentWeaponKey];
let ammoClip = currentWeapon.maxClip;
let ammoReserve = currentWeapon.reserve;
let currentFireModeIndex = 0;
let currentFireMode = currentWeapon.availableModes[0];
let burstShotsRemaining = 0;
let semiFiredThisPull = false;

/* --- Melee (M9 bayonet) State --- */
const MELEE_HIT_AT = 0.42; // fraction of the swing at which the blade connects
const MELEE_ATTACKS = {
    // arc = extra ray offsets (right, up) fanned around the crosshair so close targets are easy to hit
    slash: { duration: 0.50, damage: 55, range: 2.1, arc: [[0, 0], [-0.2, 0], [0.2, 0], [-0.38, 0], [0.38, 0], [0, 0.18], [0, -0.18]] },
    stab:  { duration: 0.72, damage: 90, range: 2.4, arc: [[0, 0], [-0.1, 0], [0.1, 0], [0, 0.1], [0, -0.1]] }
};
const meleeState = { active: false, type: 'slash', t: 0, hitDone: false, side: -1 };
const meleeOffset = { pos: new THREE.Vector3(), rot: new THREE.Vector3() };
const meleeRay = new THREE.Raycaster();

/* --- Weapon inspect (F) state --- */
const inspectState = { active: false, t: 0, weight: 0, clicked: false, melee: false, karambit: false };
const inspectOffset = { pos: new THREE.Vector3(), rot: new THREE.Vector3() };
const INSPECT_DURATION = { gun: 3.6, melee: 2.8, karambit: 3.35 };
/* Keyframes: [u, posX, posY, posZ, rotX, rotY, rotZ] - offsets from the normal hold (metres / radians).
   u runs 0..1 over the duration; poses are eased between keys, so each key is a place the weapon briefly settles. */
const INSPECT_FRAMES = {
    gun: [
        [0.00,  0.00,  0.00,  0.00,   0.00,  0.00,  0.00],
        [0.14, -0.10,  0.05,  0.07,   0.12,  0.50, -0.30],   // raise, turn to show the right side
        [0.40, -0.12,  0.07,  0.08,   0.22,  0.85, -0.50],   // tilt to look over the top
        [0.62, -0.06,  0.05,  0.07,   0.10, -0.55,  0.40],   // swing across to the left side
        [0.84, -0.05,  0.04,  0.05,   0.30, -0.15,  0.10],   // muzzle up, check the sights
        [1.00,  0.00,  0.00,  0.00,   0.00,  0.00,  0.00]
    ],
    melee: [
        [0.00,  0.00,  0.00,  0.00,   0.00,  0.00,  0.00],
        [0.20, -0.10,  0.10,  0.05,  -0.30,  0.30, -0.60],   // lift the blade
        [0.50, -0.08,  0.08,  0.02,  -0.55,  0.50, -2.80],   // flip it over
        [0.80, -0.06,  0.06,  0.02,  -0.40,  0.20, -5.40],   // finish the spin
        [1.00,  0.00,  0.00,  0.00,   0.00,  0.00, -6.2832]  // back in hand (same pose as rest, one full turn)
    ],
    // The karambit inspect motion lives in KARAMBIT_TRACKS.inspect (gunsLoad.js): ring position,
    // blade tip/face and the finger-ring spin are keyframed together, so no gun offset is added here.
    karambit: [
        [0.00,  0.00,  0.00,  0.00,   0.00,  0.00,  0.00],
        [1.00,  0.00,  0.00,  0.00,   0.00,  0.00,  0.00]
    ]
};
let lastGunSlot = 'primary';

/* --- Debug: deterministic viewmodel pose freeze (capture/QA tooling, no gameplay effect) ---
   window.setViewmodelFreeze({ mode:'idle' })
   window.setViewmodelFreeze({ mode:'melee', type:'slash'|'stab', side:1|-1, t:0..0.999 })
   window.setViewmodelFreeze({ mode:'inspect', t:0..0.999 })
   window.setViewmodelFreeze(null) to resume. While frozen, animate() feeds update*() a delta of 0,
   so the game keeps rendering the exact frame for screenshots. */
window.setViewmodelFreeze = function (cfg) {
    if (!cfg) { window.__viewmodelFreeze = null; return null; }
    window.__viewmodelFreeze = cfg;
    if (cfg.mode === 'melee') {
        meleeState.active = true;
        meleeState.type = cfg.type === 'stab' ? 'stab' : 'slash';
        meleeState.side = (cfg.side === undefined ? 1 : (cfg.side >= 0 ? 1 : -1));
        meleeState.t = Math.max(0, Math.min(0.999, cfg.t || 0));
        meleeState.hitDone = true;
        inspectState.active = false; inspectState.weight = 0;
    } else if (cfg.mode === 'inspect') {
        meleeState.active = false;
        inspectState.active = true;
        inspectState.t = Math.max(0, Math.min(0.999, cfg.t || 0));
        inspectState.weight = 1; inspectState.clicked = true;
        inspectState.melee = !!(currentWeapon && currentWeapon.type === 'MELEE');
        inspectState.karambit = (currentWeaponKey === 'karambit');
    } else {
        meleeState.active = false;
        cancelInspect(true);
    }
    return cfg;
};
window.isViewmodelFrozen = function () { return !!window.__viewmodelFreeze; };

/* --- AWP Visible Bolt-Action Cycling State --- */
var isBoltCycling = false;
let pendingBoltCycle = false;
let boltCycleTimer = 0;
const BOLT_CYCLE_DURATION = 0.95;
function getBoltCycleDuration() {
    if (currentWeapon && typeof currentWeapon.boltCycleDuration === 'number') {
        return currentWeapon.boltCycleDuration;
    }
    return currentWeaponKey === 'marlin1895' ? BOLT_CYCLE_DURATION * 0.5 : BOLT_CYCLE_DURATION;
}
let wasRMBHeldDuringBolt = false;

/* --- Spring Instances for Softened Recoil & Stance Height --- */
const adsSpring = new SpringScalar(240, 26, 1, 0);
const fovKickSpring = new SpringScalar(260, 22, 1, 0);
const recoilPosSpring = new SpringVector3(190, 16, 1);
const recoilRotSpring = new SpringVector3(175, 14, 1);
const cameraRecoilSpring = new SpringVector3(150, 18, 1);
const eyeHeightSpring = new SpringScalar(210, 24, 1, 1.6);

let recoilRecoverPitch = 0;
let recoilRecoverYaw = 0;
let coyoteTimer = 0;
let jumpBufferTimer = 0;
let stepDistAccum = 0;
let lastGroundSurface = 'concrete';

let mouseSwayX = 0; let mouseSwayY = 0; let targetMouseSwayX = 0; let targetMouseSwayY = 0;
let walkTime = 0; let landingDip = 0; let cameraRoll = 0;
let gunBasePosX = 0.2, gunBasePosY = -0.22, gunBasePosZ = -0.4;
let gunBaseRotX = 0, gunBaseRotY = 0, gunBaseRotZ = 0;

document.addEventListener('mousemove', (e) => {
    if (!controls.isLocked || isDead) return;
    const movementX = e.movementX || 0;
    const movementY = e.movementY || 0;
    const baseFov = Math.max(5, gameSettings.fov || 78);
    const curFov = Math.max(5, camera.fov || baseFov);
    const fovScale = Math.tan(THREE.MathUtils.degToRad(curFov * 0.5)) / Math.tan(THREE.MathUtils.degToRad(baseFov * 0.5));
    const adsMult = isADS ? (gameSettings.adsSensMult ?? 1.0) : 1.0;
    const sens = 0.002 * (gameSettings.sensitivity || 1.0) * fovScale * adsMult;
    baseYaw -= movementX * sens;
    basePitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, basePitch - movementY * sens));
    // Deduct manual downward recoil compensation so auto-recovery never dips aim below target
    if (movementY > 0 && recoilRecoverPitch > 0) {
        recoilRecoverPitch = Math.max(0, recoilRecoverPitch - movementY * sens);
    }
    targetMouseSwayX += movementX * 0.00025 * (gameSettings.sensitivity || 1.0) * fovScale;
    targetMouseSwayY += movementY * 0.00025 * (gameSettings.sensitivity || 1.0) * fovScale;
});
/* --- Map State & Waypoints --- */
let mapReady = false;
let MAP_IS_CUSTOM = false;
const MAP_BOUNDS = { minX: -32, maxX: 32, minZ: -38, maxZ: 78 };
const MAP_SPAWNS = [
    { pos: new THREE.Vector3(0, 1.6, -26), yaw: 0 },
    { pos: new THREE.Vector3(-5, 1.6, -26), yaw: 0 },
    { pos: new THREE.Vector3(5, 1.6, -26), yaw: 0 },
    { pos: new THREE.Vector3(-10, 1.6, -26), yaw: 0 },
    { pos: new THREE.Vector3(10, 1.6, -26), yaw: 0 }
];

const DEFAULT_WAYPOINTS = [
    new THREE.Vector3(-10, 0, -25),
    new THREE.Vector3(-5, 0, -25),
    new THREE.Vector3(0, 0, -25),
    new THREE.Vector3(5, 0, -25),
    new THREE.Vector3(10, 0, -25),
    new THREE.Vector3(18, 0, -5),
    new THREE.Vector3(18, 0, 10),
    new THREE.Vector3(0, 0, -5),
    new THREE.Vector3(0, 0, 15),
    new THREE.Vector3(0, 0, 35)
];
const NUKETOWN_WAYPOINTS = DEFAULT_WAYPOINTS;

/* --- Game State Variables --- */
let teamScorePhantoms = 0; 
let teamScoreGhosts = 0; 
let playerScore = 0;
let lastAttacker = null; 
let isADS = false; 
let adsStartTime = 0;
const SNIPER_SCOPE_DELAY_MS = 150;
let isSprinting = false; 
let playerStance = 'STAND';
let health = 100; 
let isReloading = false; 
let isDead = false;
let playerHasDeployed = false;
window.playerHasDeployed = false;
let respawnInterval = null; 

let lastShotTime = 0; 
let killCount = 0; 
let deathCount = 0;

/* --- Sliding & Vaulting State --- */
let isSliding = false; 
let slideTimer = 0; 
let slideCooldown = 0;
const SLIDE_DURATION = 0.72; 
const SLIDE_COOLDOWN = 5.0;          // seconds between slides (counted from when a slide ends)
const SLIDE_AIR_GRACE = 0.22;        // slide survives brief ground-probe misses (bumps, eye-height drop)
let slideAirTime = 0;
const slideVel = new THREE.Vector3();

/* --- Dolphin Dive State (sprint + prone key) --- */
let isDiving = false;
let diveAirTime = 0;
let diveCooldown = 0;
const DIVE_COOLDOWN = 5.0;
const DIVE_SPEED = 14.0;
const DIVE_UP_VEL = 6.5;
const diveVel = new THREE.Vector3();

let isVaulting = false; 
let vaultTimer = 0; 
const VAULT_DURATION = 0.32;
const vaultStartPos = new THREE.Vector3(); 
const vaultEndPos = new THREE.Vector3();
const vaultRay = new THREE.Raycaster();
vaultRay.firstHitOnly = true;

/* --- Sniper Breathing & Grenade State --- */
let breathTime = 0; 
let breathStamina = 1.0; 
let breathExhausted = false;
let isHoldingBreath = false; 
let prevBreathOffsetX = 0; 
let prevBreathOffsetY = 0;
const MAX_BREATH_DURATION = 4.0;

/* --- Tactical Utilities & Killstreak State ---
   Balance is data-driven: every gameplay number for the 9 tactical utilities is
   declared once in this table (frozen contract _tools/UTILITY_CONTRACT.md §4).
   The gameplay system reads UTILITIES[id]; do not hard-code these values
   elsewhere. Fields are a superset of the legacy shape so tooling keeps working:
   `damage`, `radius`, `duration`, `dps`, `healAmount`, `cooldown` (ms) etc. */
const UTILITIES = {
    grenade: {
        id: 'grenade',
        name: 'FRAG GRENADE',
        shortName: 'FRAG',
        keyLabel: '4',
        directCode: 'Digit4',
        type: 'EXPLOSIVE',
        maxCount: 3,
        cooldown: 900,
        fuse: 5.0,
        radius: 12.5,
        damage: 125,
        selfScale: 0.55,
        gravity: 18.5,
        restitution: 0.42,
        throwSpeed: 22,
        throwUp: 5.2,
        killLabel: 'FRAG',
        desc: 'High-explosive fragmentation grenade. Real bounce physics, 5.0s fuse (hold LMB + press R to cook), 12.5m lethal blast with line-of-sight falloff.',
        icon: ''
    },
    smoke: {
        id: 'smoke',
        name: 'SMOKE GRENADE',
        shortName: 'SMOKE',
        keyLabel: '5',
        directCode: 'Digit5',
        type: 'TACTICAL',
        maxCount: 2,
        cooldown: 1200,
        fuse: 1.6,
        radius: 13.0,
        duration: 16.0,
        growTime: 1.2,
        deployDelay: 0.35,
        gravity: 18.5,
        restitution: 0.42,
        throwSpeed: 22,
        throwUp: 5.2,
        desc: 'Deploys a volumetric smoke screen (13m) for 16s. Blocks bot line of sight once it billows out.',
        icon: ''
    },
    molotov: {
        id: 'molotov',
        name: 'MOLOTOV COCKTAIL',
        shortName: 'MOLOTOV',
        keyLabel: '6',
        directCode: 'Digit6',
        type: 'INCENDIARY',
        maxCount: 2,
        cooldown: 1200,
        fuse: 3.0,
        radius: 8.5,
        duration: 9.0,
        dps: 26,
        tickInterval: 0.25,
        scorchDuration: 20.0,
        contact: true,
        gravity: 18.5,
        restitution: 0.42,
        throwSpeed: 20,
        throwUp: 4.6,
        killLabel: 'MOLOTOV',
        desc: 'Shatters on first surface contact, spreading an 8.5m fire pool for 9s (26 dps). Scorch lingers 20s.',
        icon: ''
    },
    flashbang: {
        id: 'flashbang',
        name: 'TACTICAL FLASHBANG',
        shortName: 'FLASH',
        keyLabel: '7',
        directCode: 'Digit7',
        type: 'CONCUSSION',
        maxCount: 2,
        cooldown: 1500,
        fuse: 1.7,
        radius: 25.0,
        maxBlind: 4.0,
        whiteDuration: 4.0,
        fadeDuration: 1.2,
        gravity: 18.5,
        restitution: 0.42,
        throwSpeed: 22,
        throwUp: 5.0,
        desc: 'Magnesium flash that fully flashes the screen (white screen) for 4s. Stops bot return fire for up to 4s.',
        icon: ''
    },
    medkit: {
        id: 'medkit',
        name: 'TACTICAL MEDKIT',
        shortName: 'MEDKIT',
        keyLabel: '8',
        directCode: 'Digit8',
        type: 'MEDICAL',
        maxCount: 2,
        cooldown: 1000,
        healAmount: 50,
        useTime: 5.0,
        desc: 'Field trauma kit. 5.0s application restores +50 HP, clamped to the current health cap.',
        icon: ''
    },
    syringe: {
        id: 'syringe',
        name: 'ADRENALINE SYRINGE',
        shortName: 'STIM',
        keyLabel: '9',
        directCode: 'Digit9',
        type: 'STIMULANT',
        maxCount: 2,
        cooldown: 1500,
        duration: 12.0,
        speedMult: 1.35,
        reloadMult: 0.55,
        recoilMult: 0.50,
        fovKick: 5,
        useTime: 3.0,
        desc: 'Adrenaline stim (3.0s inject): +35% move speed, -45% reload time, -50% recoil for 12s. Re-use refreshes.',
        icon: ''
    },
    golden_apple: {
        id: 'golden_apple',
        name: 'GOLDEN APPLE',
        shortName: 'G-APPLE',
        keyLabel: '0',
        directCode: 'Digit0',
        type: 'ENCHANTED BUFF',
        maxCount: 2,
        cooldown: 2000,
        duration: 35.0,
        maxHpCap: 135,
        overhealAmount: 35,
        regenThreshold: 80,
        regenRate: 6.0,
        decayRate: 6.0,
        useTime: 3.0,
        desc: 'Enchanted golden apple (3.0s consume). Raises max HP to 135, +35 overheal, regenerates to 80 HP at 6/s.',
        icon: ''
    },
    ammobox: {
        id: 'ammobox',
        name: 'AMMO RESUPPLY BOX',
        shortName: 'AMMO',
        keyLabel: '-',
        directCode: 'Minus',
        altCode: 'KeyX',
        type: 'SUPPLY',
        maxCount: 2,
        cooldown: 1500,
        radius: 3.5,
        propDuration: 25.0,
        useTime: 0.45,
        desc: 'Deploys an ammo supply crate. Operators inside the 3.5m radius gradually replenish reserve ammo at 20% max reserve per second.',
        icon: ''
    },
    jumppad: {
        id: 'jumppad',
        name: 'TACTICAL JUMP PAD',
        shortName: 'JUMP PAD',
        keyLabel: 'J',
        directCode: 'KeyJ',
        altCode: 'Digit5',
        type: 'MOBILITY',
        maxCount: 2,
        cooldown: 2000,
        useTime: 0.40,
        propDuration: 60.0,
        radius: 1.5,
        boostVelocity: 26.0,
        desc: 'Pneumatic jump pad. Deploys onto ground; stepping onto it catapults the operator high into the air.',
        icon: ''
    },
    rpg: {
        id: 'rpg',
        name: 'RPG-7 ROCKET',
        shortName: 'RPG',
        keyLabel: '=',
        directCode: 'Equal',
        altCode: 'KeyH',
        type: 'HEAVY ORDNANCE',
        maxCount: 2,
        cooldown: 2000,
        equipTime: 2.0,
        velocity: 42.0,
        gravity: 2.5,
        radius: 16.0,
        damage: 200,
        selfScale: 0.5,
        armDistance: 3.0,
        killLabel: 'RPG',
        desc: 'Shoulder-fired rocket launcher. Hold, aim down sights (RMB), and fire (LMB) with backblast, smoke trail, and 16m blast (200 dmg) on impact.',
        icon: ''
    }
};

const GRENADE_IDS = ['grenade', 'smoke', 'molotov', 'flashbang'];
const EQUIPMENT_IDS = ['medkit', 'syringe', 'golden_apple', 'ammobox', 'jumppad', 'rpg'];

let selectedGrenadeKey = 'grenade';
let selectedEquipmentKey = 'medkit';

const utilityCounts = {
    grenade: UTILITIES.grenade.maxCount,
    smoke: 0,
    molotov: 0,
    flashbang: 0,
    medkit: UTILITIES.medkit.maxCount,
    syringe: 0,
    golden_apple: 0,
    ammobox: 0,
    jumppad: 0,
    rpg: 0
};

let activeUtilityId = 'grenade';

/* ============================================================================
   LOADOUT PRESETS (3 PRESETS) & INTERMISSION FLOW
   ============================================================================ */
const DEFAULT_PRESETS = [
    {
        id: 0,
        name: 'ASSAULT',
        tag: 'FRONTLINE COMBAT',
        primary: 'm4a1',
        secondary: 'g17',
        melee: 'bayonet',
        grenade: 'grenade',
        equipment: 'medkit',
        attachments: {
            m4a1: { scope: 'iron', muzzle: 'suppressor', stock: 'standard', mag: 'extended', handle: 'vertical' },
            g17: { scope: 'iron', muzzle: 'none', stock: 'standard', mag: 'extended', handle: 'none' }
        }
    },
    {
        id: 1,
        name: 'RECON',
        tag: 'LONG RANGE OVERWATCH',
        primary: 'AWP',
        secondary: 'deagle',
        melee: 'bayonet',
        grenade: 'smoke',
        equipment: 'ammobox',
        attachments: {
            AWP: { scope: 'sniper', muzzle: 'brake', stock: 'standard', mag: 'standard', handle: 'skeleton' },
            deagle: { scope: 'iron', muzzle: 'none', stock: 'standard', mag: 'standard', handle: 'none' }
        }
    },
    {
        id: 2,
        name: 'CQB',
        tag: 'CLOSE-QUARTERS BREACH',
        primary: 'mp5',
        secondary: 'tec9',
        melee: 'karambit',
        grenade: 'flashbang',
        equipment: 'syringe',
        attachments: {
            mp5: { scope: 'iron', muzzle: 'compensator', stock: 'standard', mag: 'extended', handle: 'angled' },
            tec9: { scope: 'iron', muzzle: 'none', stock: 'standard', mag: 'extended', handle: 'none' }
        }
    }
];

let loadoutPresets = [];
let activePresetIndex = 0;
let intermissionTimer = null;
let intermissionSecondsRemaining = 10;
let intermissionLastBeepSec = -1;

function sanitizePresetAttachments(p) {
    if (!p || !p.attachments) return false;
    let changed = false;
    for (const wKey in p.attachments) {
        const atts = p.attachments[wKey];
        if (!atts) continue;
        ['scope', 'muzzle', 'stock', 'mag', 'handle'].forEach(part => {
            const defKey = (part === 'scope' ? 'iron' : (part === 'stock' || part === 'mag' ? 'standard' : 'none'));
            if (part === 'stock' && atts[part] === 'folded' && canWeaponChangeStock(wKey)) {
                atts[part] = 'removed';
                changed = true;
            }
            if (part === 'stock' && !canWeaponChangeStock(wKey) && atts[part] !== 'standard') {
                atts[part] = 'standard';
                changed = true;
            }
            if (atts[part] && (!ATTACHMENTS[part] || !ATTACHMENTS[part][atts[part]])) {
                atts[part] = defKey;
                changed = true;
            }
        });
    }
    return changed;
}

function initLoadoutPresets() {
    try {
        const raw = localStorage.getItem('pf_loadout_presets_v1');
        if (raw) {
            loadoutPresets = JSON.parse(raw);
        }
    } catch (e) {
        console.warn('Could not parse saved presets:', e);
    }
    if (!Array.isArray(loadoutPresets) || loadoutPresets.length !== 3) {
        loadoutPresets = JSON.parse(JSON.stringify(DEFAULT_PRESETS));
    }
    let presetsChanged = false;
    loadoutPresets.forEach(p => {
        if (sanitizePresetAttachments(p)) presetsChanged = true;
    });
    if (presetsChanged) {
        try {
            localStorage.setItem('pf_loadout_presets_v1', JSON.stringify(loadoutPresets));
        } catch (e) {}
    }
    for (const wKey in loadouts) {
        const lo = loadouts[wKey];
        if (!lo) continue;
        ['scope', 'muzzle', 'stock', 'mag', 'handle'].forEach(part => {
            const defKey = (part === 'scope' ? 'iron' : (part === 'stock' || part === 'mag' ? 'standard' : 'none'));
            if (part === 'stock' && lo[part] === 'folded' && canWeaponChangeStock(wKey)) {
                lo[part] = 'removed';
            }
            if (part === 'stock' && !canWeaponChangeStock(wKey)) {
                lo[part] = 'standard';
            }
            if (lo[part] && (!ATTACHMENTS[part] || !ATTACHMENTS[part][lo[part]])) {
                lo[part] = defKey;
            }
        });
    }
    try {
        const savedIdx = parseInt(localStorage.getItem('pf_active_preset_index'), 10);
        if (!isNaN(savedIdx) && savedIdx >= 0 && savedIdx < 3) {
            activePresetIndex = savedIdx;
        }
    } catch (e) {}

    applyPreset(activePresetIndex, false);
    initPresetTopbarUI();
    if (typeof initIntermissionUI === 'function') initIntermissionUI();
}

function applyPreset(index, save = true) {
    if (index < 0 || index >= loadoutPresets.length) return;
    activePresetIndex = index;
    if (save) {
        try {
            localStorage.setItem('pf_active_preset_index', String(index));
        } catch (e) {}
    }
    const p = loadoutPresets[index];
    if (!p) return;

    if (p.primary && WEAPONS[p.primary]) selectedPrimaryKey = p.primary;
    if (p.secondary && WEAPONS[p.secondary]) selectedSecondaryKey = p.secondary;
    if (p.melee && WEAPONS[p.melee]) selectedMeleeKey = p.melee;
    if (p.grenade && UTILITIES[p.grenade]) selectedGrenadeKey = p.grenade;
    if (p.equipment && UTILITIES[p.equipment]) selectedEquipmentKey = p.equipment;

    // Apply attachments & skins
    if (p.attachments) {
        for (const wKey in p.attachments) {
            if (loadouts[wKey]) {
                const atts = p.attachments[wKey];
                ['scope', 'muzzle', 'stock', 'mag', 'handle'].forEach(part => {
                    const defKey = (part === 'scope' ? 'iron' : (part === 'stock' || part === 'mag' ? 'standard' : 'none'));
                    if (atts[part] && ATTACHMENTS[part] && ATTACHMENTS[part][atts[part]]) {
                        loadouts[wKey][part] = atts[part];
                    } else if (atts[part] != null) {
                        loadouts[wKey][part] = defKey;
                    }
                });
                if (typeof atts.skin === 'string' && atts.skin) {
                    loadouts[wKey].skin = atts.skin;
                }
            }
        }
    }
    if (p.skins && typeof p.skins === 'object') {
        for (const wKey in p.skins) {
            if (loadouts[wKey] && typeof p.skins[wKey] === 'string' && p.skins[wKey]) {
                loadouts[wKey].skin = p.skins[wKey];
            }
        }
    }

    // Ensure unowned skins (except active 1-match trials) revert safely to default
    if (window.CaseSystem && typeof window.CaseSystem.canEquipSkin === 'function') {
        for (const wKey in loadouts) {
            const sk = loadouts[wKey] && loadouts[wKey].skin;
            if (sk && sk !== 'default' && !window.CaseSystem.canEquipSkin(wKey, sk)) {
                loadouts[wKey].skin = 'default';
            }
        }
    }

    // Sync current slot weapon
    if (typeof pfCurrentSlot !== 'undefined') {
        if (pfCurrentSlot === 'primary') {
            currentWeaponKey = selectedPrimaryKey;
            if (typeof WEAPON_META !== 'undefined' && WEAPON_META[currentWeaponKey]?.category) {
                pfCurrentCategory = WEAPON_META[currentWeaponKey].category;
            }
        } else if (pfCurrentSlot === 'secondary') {
            currentWeaponKey = selectedSecondaryKey;
        } else if (pfCurrentSlot === 'melee') {
            currentWeaponKey = selectedMeleeKey || 'bayonet';
        } else if (pfCurrentSlot === 'grenade') {
            activeUtilityId = selectedGrenadeKey;
        } else if (pfCurrentSlot === 'equipment') {
            activeUtilityId = selectedEquipmentKey;
        }
    }
    currentWeapon = WEAPONS[currentWeaponKey];
    currentLoadout = loadouts[currentWeaponKey];
    if (typeof syncWeaponFireMode === 'function') syncWeaponFireMode(currentWeapon, 0);

    // Update UI elements
    updatePresetTabsUI();
    if (typeof refreshPfLoadoutUI === 'function') refreshPfLoadoutUI();
    if (typeof updateLoadoutViewer === 'function') updateLoadoutViewer();
    if (typeof updateLoadoutUI === 'function') updateLoadoutUI();
}

function saveActivePreset() {
    if (!loadoutPresets || !loadoutPresets[activePresetIndex]) return;
    const p = loadoutPresets[activePresetIndex];
    p.primary = selectedPrimaryKey;
    p.secondary = selectedSecondaryKey;
    p.melee = selectedMeleeKey;
    p.grenade = selectedGrenadeKey;
    p.equipment = selectedEquipmentKey;
    if (!p.attachments) p.attachments = {};
    if (loadouts[p.primary]) {
        p.attachments[p.primary] = {
            scope: loadouts[p.primary].scope,
            muzzle: loadouts[p.primary].muzzle,
            stock: loadouts[p.primary].stock,
            mag: loadouts[p.primary].mag,
            handle: loadouts[p.primary].handle,
            skin: loadouts[p.primary].skin || 'default'
        };
    }
    if (loadouts[p.secondary]) {
        p.attachments[p.secondary] = {
            scope: loadouts[p.secondary].scope,
            muzzle: loadouts[p.secondary].muzzle,
            stock: loadouts[p.secondary].stock,
            mag: loadouts[p.secondary].mag,
            handle: loadouts[p.secondary].handle,
            skin: loadouts[p.secondary].skin || 'default'
        };
    }
    const savedSkins = {};
    for (const wKey in loadouts) {
        if (loadouts[wKey] && loadouts[wKey].skin && loadouts[wKey].skin !== 'default') {
            savedSkins[wKey] = loadouts[wKey].skin;
        }
    }
    p.skins = savedSkins;
    try {
        localStorage.setItem('pf_loadout_presets_v1', JSON.stringify(loadoutPresets));
    } catch (e) {}
}

function initPresetTopbarUI() {
    const tabs = document.querySelectorAll('.pf-preset-tab');
    tabs.forEach(tab => {
        tab.addEventListener('click', (e) => {
            const idx = parseInt(e.currentTarget.getAttribute('data-preset'), 10);
            if (!isNaN(idx)) {
                if (typeof playUIClick === 'function') {
                    try { playUIClick(); } catch (err) {}
                }
                applyPreset(idx, true);
            }
        });
    });
    updatePresetTabsUI();
}

function updatePresetTabsUI() {
    document.querySelectorAll('.pf-preset-tab').forEach(tab => {
        const idx = parseInt(tab.getAttribute('data-preset'), 10);
        if (idx === activePresetIndex) {
            tab.classList.add('active');
        } else {
            tab.classList.remove('active');
        }
    });
}

function playPresetSelectSound() {
    try {
        if (typeof audioCtx === 'undefined' || !audioCtx) {
            if (typeof initAudioContext === 'function') initAudioContext();
        }
        if (!audioCtx) return;
        const ctx = audioCtx;
        const t0 = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(440, t0);
        osc.frequency.exponentialRampToValueAtTime(880, t0 + 0.08);
        const vol = (gameSettings.volume ?? 1) * 0.22;
        gain.gain.setValueAtTime(vol, t0);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.1);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + 0.11);
    } catch (e) {}
}

function playIntermissionBeep(finalDeploy = false) {
    try {
        if (typeof audioCtx === 'undefined' || !audioCtx) {
            if (typeof initAudioContext === 'function') initAudioContext();
        }
        if (!audioCtx) return;
        const ctx = audioCtx;
        const t0 = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = finalDeploy ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(finalDeploy ? 880 : 540, t0);
        if (finalDeploy) {
            osc.frequency.exponentialRampToValueAtTime(1320, t0 + 0.26);
        }
        const vol = (gameSettings.volume ?? 1) * 0.26;
        gain.gain.setValueAtTime(vol, t0);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + (finalDeploy ? 0.35 : 0.12));
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + (finalDeploy ? 0.36 : 0.13));
    } catch (e) {}
}

function getAliveEntityPositions(opts = {}) {
    const out = [];
    const forBot = Boolean(opts && opts.forBot);
    const botRef = (opts && opts.botRef) || null;
    if (forBot && !isDead && playerHasDeployed && controls && controls.getObject) {
        const pPos = controls.getObject().position;
        if (pPos && Number.isFinite(pPos.x) && Number.isFinite(pPos.z) && pPos.y > -200) {
            out.push(pPos.clone());
        }
    }
    if (typeof window !== 'undefined' && window.MP && window.MP.active && window.MP.remotes) {
        window.MP.remotes.forEach(rp => {
            if (!rp || rp.state === 'RAGDOLL' || !rp.mesh || !rp.mesh.visible) return;
            out.push(rp.mesh.position.clone());
        });
    }
    if (typeof bots !== 'undefined' && Array.isArray(bots)) {
        const allowAiBots = (typeof botsEnabled !== 'undefined' && botsEnabled);
        for (let i = 0; i < bots.length; i++) {
            const b = bots[i];
            if (!b || b === botRef || b.isRemote || b.brMode) continue;
            if (!forBot && !allowAiBots) continue;
            if (b.state === 'RAGDOLL' || b.health <= 0 || !b.mesh || !b.mesh.visible) continue;
            if (b.mesh.position.y <= -200) continue;
            out.push(b.mesh.position.clone());
        }
    }
    return out;
}

let _lastPlayerSpawnIdx = -1;
function pickBestSpawnPoint(opts = {}) {
    const forBot = Boolean(opts && opts.forBot);
    const fallbackY = (typeof currentMapConfig !== 'undefined' && currentMapConfig && typeof currentMapConfig.floorY === 'number')
        ? (currentMapConfig.floorY + 1.6)
        : 1.6;
    let pool = [];
    if (typeof MAP_SPAWNS !== 'undefined' && MAP_SPAWNS && MAP_SPAWNS.length > 0) {
        pool = MAP_SPAWNS.map((sp, idx) => ({ pos: sp.pos, yaw: sp.yaw || 0, idx }));
    } else if (typeof DEFAULT_WAYPOINTS !== 'undefined' && DEFAULT_WAYPOINTS && DEFAULT_WAYPOINTS.length > 0) {
        pool = DEFAULT_WAYPOINTS.map((wp, idx) => ({
            pos: new THREE.Vector3(wp.x, (wp.y || 0) + 1.6, wp.z),
            yaw: Math.random() * Math.PI * 2,
            idx
        }));
    } else {
        return { pos: new THREE.Vector3(0, fallbackY, 0), yaw: 0, minDist: Infinity };
    }

    const alivePositions = getAliveEntityPositions(opts);
    if (alivePositions.length === 0) {
        let candidates = pool;
        if (!forBot && pool.length > 1 && _lastPlayerSpawnIdx >= 0) {
            candidates = pool.filter(c => c.idx !== _lastPlayerSpawnIdx);
            if (!candidates.length) candidates = pool;
        }
        const pick = candidates[Math.floor(Math.random() * candidates.length)];
        if (!forBot) _lastPlayerSpawnIdx = pick.idx;
        return { pos: pick.pos.clone(), yaw: pick.yaw, minDist: Infinity };
    }

    const probePt = new THREE.Vector3();
    const aliveEye = new THREE.Vector3();
    const scored = pool.map(cand => {
        let minDist = Infinity;
        let sumDist = 0;
        let nearestPos = null;
        for (let i = 0; i < alivePositions.length; i++) {
            const ap = alivePositions[i];
            const d = Math.hypot(cand.pos.x - ap.x, cand.pos.z - ap.z);
            if (d < minDist) {
                minDist = d;
                nearestPos = ap;
            }
            sumDist += d;
        }
        const avgDist = sumDist / alivePositions.length;
        let losPenalty = 0;
        if (nearestPos && minDist < 34 && typeof checkBotLineOfSight === 'function') {
            probePt.set(cand.pos.x, cand.pos.y + 0.2, cand.pos.z);
            aliveEye.set(nearestPos.x, nearestPos.y + (forBot ? 0.2 : 1.5), nearestPos.z);
            try {
                if (checkBotLineOfSight(probePt, aliveEye).clear) losPenalty = 10;
            } catch (e) {}
        }
        let repeatPenalty = (!forBot && pool.length > 2 && cand.idx === _lastPlayerSpawnIdx) ? 4 : 0;
        const score = minDist - losPenalty - repeatPenalty + avgDist * 0.08;
        return { cand, minDist, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const bestMinDist = scored[0].minDist;
    const safeMinDist = bestMinDist >= 16 ? Math.max(12, bestMinDist * 0.72) : bestMinDist * 0.85;
    let safePool = scored.filter(s => s.minDist >= safeMinDist);
    if (safePool.length > 3) safePool = safePool.slice(0, 3);
    if (!safePool.length) safePool = [scored[0]];

    const chosen = safePool[Math.floor(Math.random() * safePool.length)];
    if (!forBot) _lastPlayerSpawnIdx = chosen.cand.idx;
    return { pos: chosen.cand.pos.clone(), yaw: chosen.cand.yaw, minDist: chosen.minDist };
}
window.pickBestSpawnPoint = pickBestSpawnPoint;

function spawnPlayer() {
    if (!window.BR || !window.BR.active) {
        const spawn = pickBestSpawnPoint({ forBot: false });
        if (controls && controls.getObject()) {
            controls.getObject().position.copy(spawn.pos);
            baseYaw = spawn.yaw;
            basePitch = 0;
            if (controls.yawObject) controls.yawObject.rotation.y = spawn.yaw;
            if (controls.pitchObject) controls.pitchObject.rotation.x = 0;
        }
    }
    if (typeof gunGroup !== 'undefined' && gunGroup) gunGroup.visible = true;
    health = 100;
    maxPlayerHealth = 100;
    isDead = false;
    updateHealthHUD();
    updateAmmoHUD();
}
window.spawnPlayer = spawnPlayer;

function resetMatchScoresAndTimer() {
    teamScorePhantoms = 0;
    teamScoreGhosts = 0;
    matchTimeSeconds = 5 * 60;
    tdmMatchEnded = false;
    killCount = 0;
    deathCount = 0;
    playerScore = 0;
    playerKillStreak = 0;
    utilityRegenTimes = 0;
    if (Array.isArray(bots)) {
        bots.forEach(b => {
            if (!b || b.isRemote || b.brMode) return;
            b.kills = 0;
            b.deaths = 0;
            b.score = 0;
            b.ggTier = 0;
        });
    }
    const feed = document.getElementById('kill-feed');
    if (feed) feed.innerHTML = '';
    if (typeof updateKDDisplay === 'function') updateKDDisplay();
    if (typeof updateKillstreakHUD === 'function') updateKillstreakHUD();
    if (typeof updateMatchStatusHUD === 'function') updateMatchStatusHUD();
    if (typeof updateMatchTimerHUD === 'function') updateMatchTimerHUD(0);
}
window.resetMatchScoresAndTimer = resetMatchScoresAndTimer;

function finishIntermissionAndDeploy() {
    if (intermissionTimer) {
        clearInterval(intermissionTimer);
        intermissionTimer = null;
    }
    const pmModal = document.getElementById('post-match-modal');
    if (pmModal) pmModal.classList.add('hidden');
    const ggModal = document.getElementById('gg-victory-modal');
    if (ggModal) ggModal.classList.add('hidden');
    const hud = document.getElementById('hud');
    if (hud) hud.classList.remove('hidden');
    if (typeof clearPfPreviewSkin === 'function') clearPfPreviewSkin();
    if (!playerHasDeployed) {
        resetMatchScoresAndTimer();
    }
    if (window.CaseSystem && typeof window.CaseSystem.onMatchStart === 'function') {
        try { window.CaseSystem.onMatchStart(); } catch (e) {}
    }

    playerHasDeployed = true;
    window.playerHasDeployed = true;
    if (typeof ensureSingleplayerBots === 'function' && !(window.MP && window.MP.active)) {
        ensureSingleplayerBots();
    }
    if (Array.isArray(bots)) {
        bots.forEach(b => {
            if (!b || b.isRemote || b.brMode) return;
            if (b.mesh) b.mesh.visible = botsEnabled;
            if (b.hpGroup) b.hpGroup.visible = botsEnabled;
        });
    }
    spawnPlayer();
    initSpawnLoadout();
    if (typeof updateMatchStatusHUD === 'function') updateMatchStatusHUD();
    if (typeof updateMatchTimerHUD === 'function') updateMatchTimerHUD(0);
    if (typeof window !== 'undefined' && window.UIBridge && typeof window.UIBridge.syncWeaponState === 'function') {
        window.UIBridge.syncWeaponState();
    }
    try { if (controls) controls.lock(); } catch (e) {}
}

function startDeploymentFlow() {
    if (window.PostMatch && window.PostMatch.active) return;
    if (window.AssetLoader && !window.AssetLoader.isDone()) {
        console.warn('[Deploy] Assets still loading...');
        return;
    }
    mapReady = true;
    window.mapReady = true;
    if (typeof initAudioContext === 'function') initAudioContext();

    if (isDead) {
        triggerRespawn();
        return;
    }

    if (playerHasDeployed) {
        controls.lock();
        return;
    }

    if (window.BR && window.BR.enabled) {
        if (typeof clearPfPreviewSkin === 'function') clearPfPreviewSkin();
        if (window.CaseSystem && typeof window.CaseSystem.onMatchStart === 'function') {
            try { window.CaseSystem.onMatchStart(); } catch (e) {}
        }
        initSpawnLoadout();
        playerHasDeployed = true;
        window.playerHasDeployed = true;
        controls.lock();
        return;
    }

    if (typeof clearPfPreviewSkin === 'function') clearPfPreviewSkin();
    finishIntermissionAndDeploy();
}

let isHoldingUtility = false;
const MAX_GRENADES = UTILITIES.grenade.maxCount;
let grenadeCount = utilityCounts.grenade;
let lastGrenadeTime = 0;
const GRENADE_COOLDOWN_MS = UTILITIES.grenade.cooldown;
const GRENADE_FUSE = UTILITIES.grenade.fuse;
const GRENADE_RADIUS = UTILITIES.grenade.radius;

let playerKillStreak = 0;
let utilityRegenTimes = 0; // 0: no regen yet, 1: at 5 kills, 2: at 10 kills. Max 2 regens!
let maxPlayerHealth = 100;
let adrenalineTimer = 0;
let goldenAppleTimer = 0;
let goldenAppleRegenActive = false;
let lastUtilityActionTime = 0;

/* Per-slot runtime cooldown state in ms (pauses with the game). */
const utilityCooldownRemaining = {};
const utilityCooldownTotal = {};
for (const _utilId in UTILITIES) {
    utilityCooldownRemaining[_utilId] = 0;
    utilityCooldownTotal[_utilId] = UTILITIES[_utilId].cooldown || 0;
}

const activeGrenades = [];
const activeExplosions = [];
const activeSmokes = [];
const activeFires = [];
const activeRockets = [];
const activeWorldProps = [];
const activeAmmoZones = [];
const activeJumpPads = [];

/* --- Movement / HUD State (restored) --- */
const moveState = { forward: false, backward: false, left: false, right: false };
const velocity = new THREE.Vector3();
const direction = new THREE.Vector3();
let canJump = false;
let isGrounded = true;
const clock = new THREE.Clock();
const SPRINT_FIRE_DELAY_MS = 160;
const SPRINT_RESUME_DELAY_MS = 400; // how long after the last shot before sprint can resume
let sprintFireReadyAt = 0;
let sprintResumeAt = 0;
let sprintCancelledByFire = false;
let shiftHeld = false;
let spaceHeld = false;
let crouchHeld = false;
let waterObjects = [];
let isInWater = false;
let isHeadSubmerged = false;
let waterSurfaceLevel = 0;
let wasInWater = false;
let queuedShot = false;
let lastHorizSpeed = 0;
let continuousShots = 0;
let crosshairSpread = 0;
const crosshairBloomSpring = new SpringScalar(340, 22, 1, 0);
let _tracerGeo = null;
let _tracerHeadMat = null;
const _tracerTrailMats = {};
let _hmTimeout = null;
let _hmScaleTimeout = null;
let matchTimeSeconds = 5 * 60;
const MAX_TEAM_TICKETS = 200;
const radialRay = new THREE.Raycaster();
radialRay.firstHitOnly = true;
const RADIAL_ANGLES = Array.from({ length: 16 }, (_, i) => i * Math.PI * 2 / 16);
const PLAYER_RADIUS = 0.45;

/* ============================================================================
   3. MAP / ENVIRONMENT LOGIC
   ============================================================================ */
const collidableObjects = [];
const arenaSize = 128;

function addMapBox(size, pos, rotY, colorHex, materialType = 'concrete', opacity = 1.0, roughness = 0.65, metalness = 0.15) {
    const mat = new THREE.MeshStandardMaterial({
        color: colorHex, roughness: materialType === 'glass' ? 0.12 : roughness,
        metalness: materialType === 'steel' ? 0.55 : metalness,
        transparent: opacity < 1.0, opacity: opacity
    });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), mat);
    mesh.position.set(...pos);
    if (rotY) mesh.rotation.y = rotY;
    mesh.userData = { materialType };
    scene.add(mesh);
    collidableObjects.push(mesh);
    return mesh;
}

let shootingRangeGroup = null;
const activeRangeTargets = [];

function playSteelGongSound(pitch = 1800) {
    if (typeof audioCtx === 'undefined' || !audioCtx) return;
    try {
        const now = audioCtx.currentTime;
        const vol = (typeof gameSettings !== 'undefined' && gameSettings.volume ? gameSettings.volume : 1.0) * 0.45;
        const osc1 = audioCtx.createOscillator();
        const gain1 = audioCtx.createGain();
        osc1.type = 'sine';
        osc1.frequency.setValueAtTime(pitch, now);
        osc1.frequency.exponentialRampToValueAtTime(pitch * 0.98, now + 0.55);
        gain1.gain.setValueAtTime(vol * 0.6, now);
        gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
        osc1.connect(gain1);
        gain1.connect(audioCtx.destination);
        osc1.start(now);
        osc1.stop(now + 0.65);

        const osc2 = audioCtx.createOscillator();
        const gain2 = audioCtx.createGain();
        osc2.type = 'triangle';
        osc2.frequency.setValueAtTime(pitch * 2.76, now);
        gain2.gain.setValueAtTime(vol * 0.35, now);
        gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.22);
        osc2.connect(gain2);
        gain2.connect(audioCtx.destination);
        osc2.start(now);
        osc2.stop(now + 0.25);
    } catch (e) {}
}

function createSilhouetteTarget(x, y, z, label = '') {
    const targetRoot = new THREE.Group();
    targetRoot.position.set(x, y, z);

    const baseMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8, metalness: 0.3 });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.9 });
    const baseMesh = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.08, 0.8), baseMat);
    baseMesh.position.set(0, 0.04, 0);
    targetRoot.add(baseMesh);

    const postMesh = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.1, 0.1), postMat);
    postMesh.position.set(0, 0.55, 0);
    targetRoot.add(postMesh);

    const pivot = new THREE.Group();
    pivot.position.set(0, 1.0, 0);
    targetRoot.add(pivot);

    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 384;
    const ctx = canvas.getContext('2d');
    if (ctx) {
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(0, 0, 256, 384);
        ctx.fillStyle = '#0f172a';
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(24, 20, 208, 344, 24);
        else ctx.rect(24, 20, 208, 344);
        ctx.fill();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 4;
        ctx.stroke();

        ctx.strokeStyle = '#0284c7';
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.ellipse(128, 192, 70, 110, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(128, 192, 40, 60, 0, 0, Math.PI * 2); ctx.stroke();
        
        ctx.fillStyle = '#ef4444';
        ctx.beginPath(); ctx.arc(128, 192, 16, 0, Math.PI * 2); ctx.fill();

        if (label) {
            ctx.fillStyle = '#facc15';
            ctx.font = 'bold 22px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(label, 128, 340);
        }
    }
    const tex = new THREE.CanvasTexture(canvas);
    const torsoMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.1 });
    const torsoMesh = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.88, 0.05), torsoMat);
    torsoMesh.position.set(0, 0.44, 0);
    pivot.add(torsoMesh);

    const headCanvas = document.createElement('canvas');
    headCanvas.width = 128; headCanvas.height = 128;
    const hctx = headCanvas.getContext('2d');
    if (hctx) {
        hctx.fillStyle = '#0f172a';
        hctx.fillRect(0, 0, 128, 128);
        hctx.strokeStyle = '#ef4444';
        hctx.lineWidth = 6;
        hctx.strokeRect(8, 8, 112, 112);
        hctx.fillStyle = '#ef4444';
        hctx.beginPath(); hctx.arc(64, 64, 22, 0, Math.PI * 2); hctx.fill();
        hctx.fillStyle = '#ffffff';
        hctx.font = 'bold 18px monospace';
        hctx.textAlign = 'center';
        hctx.fillText('HEAD', 64, 70);
    }
    const headTex = new THREE.CanvasTexture(headCanvas);
    const headMat = new THREE.MeshStandardMaterial({ map: headTex, roughness: 0.85 });
    const headMesh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.28, 0.05), headMat);
    headMesh.position.set(0, 0.98, 0);
    pivot.add(headMesh);

    const targetObj = {
        group: targetRoot,
        pivot,
        rotX: 0,
        rotVel: 0,
        onHit: (dmg, pt, isHead) => {
            targetObj.rotVel -= Math.min(22, dmg * (isHead ? 0.32 : 0.18));
        },
        update: (dt) => {
            const springForce = -targetObj.rotX * 55 - targetObj.rotVel * 7.5;
            targetObj.rotVel += springForce * dt;
            targetObj.rotX += targetObj.rotVel * dt;
            pivot.rotation.x = targetObj.rotX;
        }
    };

    torsoMesh.userData = {
        isRangeTarget: true,
        targetType: 'silhouette',
        hitZone: 'torso',
        materialType: 'wood',
        onHit: (dmg, pt, isHead) => targetObj.onHit(dmg, pt, isHead)
    };
    headMesh.userData = {
        isRangeTarget: true,
        targetType: 'silhouette',
        hitZone: 'head',
        isHead: true,
        materialType: 'wood',
        onHit: (dmg, pt, isHead) => targetObj.onHit(dmg, pt, isHead)
    };

    collidableObjects.push(torsoMesh, headMesh);
    if (shootingRangeGroup) shootingRangeGroup.add(targetRoot);
    activeRangeTargets.push(targetObj);
    return targetObj;
}

function createSteelGongTarget(x, y, z, diameter = 0.8, pitch = 1800, label = '') {
    const gongRoot = new THREE.Group();
    gongRoot.position.set(x, y, z);

    const steelMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.8, roughness: 0.35 });
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.7, roughness: 0.4 });

    const legH = 2.4;
    const leg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, legH), frameMat);
    leg1.position.set(-diameter * 0.9, legH / 2, -0.2);
    leg1.rotation.z = -0.15;
    gongRoot.add(leg1);

    const leg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, legH), frameMat);
    leg2.position.set(-diameter * 0.9, legH / 2, 0.2);
    leg2.rotation.z = -0.15;
    gongRoot.add(leg2);

    const leg3 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, legH), frameMat);
    leg3.position.set(diameter * 0.9, legH / 2, -0.2);
    leg3.rotation.z = 0.15;
    gongRoot.add(leg3);

    const leg4 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, legH), frameMat);
    leg4.position.set(diameter * 0.9, legH / 2, 0.2);
    leg4.rotation.z = 0.15;
    gongRoot.add(leg4);

    const crossbar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, diameter * 2.1), frameMat);
    crossbar.rotation.z = Math.PI / 2;
    crossbar.position.set(0, legH - 0.1, 0);
    gongRoot.add(crossbar);

    const pivot = new THREE.Group();
    pivot.position.set(0, legH - 0.1, 0);
    gongRoot.add(pivot);

    const chainMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.9, roughness: 0.3 });
    const chainH = 0.9;
    const chainSpacing = diameter * 0.35;
    [-chainSpacing, chainSpacing].forEach(cx => {
        const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, chainH), chainMat);
        chain.position.set(cx, -chainH / 2, 0);
        pivot.add(chain);
    });

    const canvas = document.createElement('canvas');
    canvas.width = 256; canvas.height = 256;
    const ctx = canvas.getContext('2d');
    if (ctx) {
        ctx.fillStyle = '#64748b';
        ctx.fillRect(0, 0, 256, 256);
        ctx.strokeStyle = '#facc15';
        ctx.lineWidth = 14;
        ctx.beginPath(); ctx.arc(128, 128, 115, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#0284c7';
        ctx.beginPath(); ctx.arc(128, 128, 70, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath(); ctx.arc(128, 128, 30, 0, Math.PI * 2); ctx.fill();
        if (label) {
            ctx.fillStyle = '#0f172a';
            ctx.font = 'bold 26px monospace';
            ctx.textAlign = 'center';
            ctx.fillText(label, 128, 136);
        }
    }
    const tex = new THREE.CanvasTexture(canvas);
    const gongMat = new THREE.MeshStandardMaterial({ map: tex, metalness: 0.85, roughness: 0.3 });
    const gongMesh = new THREE.Mesh(new THREE.CylinderGeometry(diameter / 2, diameter / 2, 0.06, 24), gongMat);
    gongMesh.rotation.x = Math.PI / 2;
    gongMesh.position.set(0, -chainH - diameter / 2 + 0.1, 0);
    pivot.add(gongMesh);

    const gongObj = {
        group: gongRoot,
        pivot,
        swingAngle: 0,
        swingVel: 0,
        onHit: (dmg, pt, isHead) => {
            gongObj.swingVel -= Math.min(24, dmg * 0.22);
        },
        update: (dt) => {
            const restoringForce = -Math.sin(gongObj.swingAngle) * 32 - gongObj.swingVel * 2.2;
            gongObj.swingVel += restoringForce * dt;
            gongObj.swingAngle += gongObj.swingVel * dt;
            pivot.rotation.x = gongObj.swingAngle;
        }
    };

    gongMesh.userData = {
        isRangeTarget: true,
        targetType: 'gong',
        hitZone: 'torso',
        gongPitch: pitch,
        materialType: 'steel',
        onHit: (dmg, pt, isHead) => gongObj.onHit(dmg, pt, isHead)
    };

    collidableObjects.push(gongMesh);
    if (shootingRangeGroup) shootingRangeGroup.add(gongRoot);
    activeRangeTargets.push(gongObj);
    return gongObj;
}

function createPlateRackTarget(startX, y, z, numPlates = 5) {
    const rackRoot = new THREE.Group();
    rackRoot.position.set(startX, y, z);

    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.8, roughness: 0.4 });
    const width = numPlates * 0.8 + 0.4;
    
    const beam = new THREE.Mesh(new THREE.BoxGeometry(width, 0.16, 0.25), frameMat);
    beam.position.set(width / 2 - 0.4, 0.9, 0);
    rackRoot.add(beam);

    const leg1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 0.12), frameMat);
    leg1.position.set(0, 0.45, 0);
    rackRoot.add(leg1);
    const leg2 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.9, 0.12), frameMat);
    leg2.position.set(width - 0.8, 0.45, 0);
    rackRoot.add(leg2);

    const plateMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, metalness: 0.8, roughness: 0.3 });

    for (let i = 0; i < numPlates; i++) {
        const plateX = i * 0.8;
        const pivot = new THREE.Group();
        pivot.position.set(plateX, 0.98, 0);
        rackRoot.add(pivot);

        const plateMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.04, 18), plateMat);
        plateMesh.rotation.x = Math.PI / 2;
        plateMesh.position.set(0, 0.22, 0);
        pivot.add(plateMesh);

        const plateObj = {
            pivot,
            isDown: false,
            resetTimer: 0,
            angle: 0,
            targetAngle: 0,
            onHit: () => {
                if (plateObj.isDown) return;
                plateObj.isDown = true;
                plateObj.targetAngle = -Math.PI / 2;
                plateObj.resetTimer = 4.0;
                playSteelGongSound(2200 + i * 150);
            },
            update: (dt) => {
                if (plateObj.isDown) {
                    plateObj.resetTimer -= dt;
                    if (plateObj.resetTimer <= 0) {
                        plateObj.isDown = false;
                        plateObj.targetAngle = 0;
                        playSteelGongSound(1400);
                    }
                }
                plateObj.angle = THREE.MathUtils.lerp(plateObj.angle, plateObj.targetAngle, Math.min(1, dt * 14));
                pivot.rotation.x = plateObj.angle;
            }
        };

        plateMesh.userData = {
            isRangeTarget: true,
            targetType: 'gong',
            hitZone: 'torso',
            gongPitch: 2200 + i * 150,
            materialType: 'steel',
            onHit: () => plateObj.onHit()
        };

        collidableObjects.push(plateMesh);
        activeRangeTargets.push(plateObj);
    }

    if (shootingRangeGroup) shootingRangeGroup.add(rackRoot);
}

function updateRangeTargets(dt) {
    if (activeRangeTargets.length === 0) return;
    for (let i = 0; i < activeRangeTargets.length; i++) {
        activeRangeTargets[i].update(dt);
    }
}

function buildShootingRangeMap() {
    clearCurrentCustomMap();
    shootingRangeGroup = new THREE.Group();
    scene.add(shootingRangeGroup);
    activeRangeTargets.length = 0;

    const addBox = (size, pos, rotY, colorHex, materialType = 'concrete', opacity = 1.0, roughness = 0.7, metalness = 0.2) => {
        const mat = new THREE.MeshStandardMaterial({
            color: colorHex,
            roughness: materialType === 'glass' ? 0.12 : roughness,
            metalness: materialType === 'steel' ? 0.65 : metalness,
            transparent: opacity < 1.0,
            opacity: opacity
        });
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), mat);
        mesh.position.set(...pos);
        if (rotY) mesh.rotation.y = rotY;
        mesh.userData = { materialType };
        shootingRangeGroup.add(mesh);
        collidableObjects.push(mesh);
        return mesh;
    };

    // 1. FLOOR & GROUNDS
    // Pavilion concrete floor (Z = -36 to -20, X = -28 to 28)
    const pavFloor = new THREE.Mesh(
        new THREE.PlaneGeometry(56, 18),
        new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.85 })
    );
    pavFloor.rotation.x = -Math.PI / 2;
    pavFloor.position.set(0, 0.01, -27);
    pavFloor.userData = { materialType: 'concrete' };
    shootingRangeGroup.add(pavFloor);
    collidableObjects.push(pavFloor);

    // Downrange sand/gravel field (Z = -20 to 74, X = -56 to 56)
    const rangeFloor = new THREE.Mesh(
        new THREE.PlaneGeometry(60, 96),
        new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.95 })
    );
    rangeFloor.rotation.x = -Math.PI / 2;
    rangeFloor.position.set(0, 0.005, 27);
    rangeFloor.userData = { materialType: 'dirt' };
    shootingRangeGroup.add(rangeFloor);
    collidableObjects.push(rangeFloor);

    // Center inspection concrete walkway (X = 0, Z = -20 to 68)
    const walkway = new THREE.Mesh(
        new THREE.PlaneGeometry(3.2, 88),
        new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.8 })
    );
    walkway.rotation.x = -Math.PI / 2;
    walkway.position.set(0, 0.012, 24);
    shootingRangeGroup.add(walkway);

    // Firing line yellow safety stripe across Z = -21.8
    const firingStripe = new THREE.Mesh(
        new THREE.PlaneGeometry(32, 0.35),
        new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.5 })
    );
    firingStripe.rotation.x = -Math.PI / 2;
    firingStripe.position.set(0, 0.02, -21.8);
    shootingRangeGroup.add(firingStripe);

    // 2. SAFETY PERIMETER WALLS & BERMS
    const wallH = 9.0;
    addBox([1.5, wallH, 114], [-29, wallH / 2, 19], 0, 0x475569, 'concrete');
    addBox([1.5, wallH, 114], [29, wallH / 2, 19], 0, 0x475569, 'concrete');
    addBox([58, wallH, 1.5], [0, wallH / 2, -36], 0, 0x334155, 'concrete');
    addBox([60, 14.0, 4.0], [0, 7.0, 74], 0, 0x1e293b, 'concrete');
    addBox([58, 6.0, 3.0], [0, 3.0, 71], 0, 0x78716c, 'dirt');

    // 3. COVERED FIRING PAVILION CANOPY (Z = -36 to -21)
    addBox([34, 0.35, 15], [0, 5.2, -28.5], 0, 0x0f172a, 'steel');
    addBox([35, 0.25, 15.6], [0, 5.45, -28.5], 0, 0x0284c7, 'steel');

    [-16, -9.6, -3.2, 3.2, 9.6, 16].forEach(px => {
        addBox([0.45, 5.2, 0.45], [px, 2.6, -21.8], 0, 0x334155, 'steel');
        addBox([0.45, 5.2, 0.45], [px, 2.6, -35.2], 0, 0x334155, 'steel');
    });

    [-15, -5, 5, 15].forEach(bz => {
        addBox([32, 1.2, 0.2], [0, 5.2, bz], 0, 0x1e293b, 'wood');
    });

    // 4. 6 FIRING STALLS (X = -12.5, -7.5, -2.5, 2.5, 7.5, 12.5)
    const stallXCoords = [-12.5, -7.5, -2.5, 2.5, 7.5, 12.5];
    stallXCoords.forEach((cx, idx) => {
        addBox([0.15, 2.2, 3.8], [cx - 2.4, 1.1, -23.9], 0, 0x475569, 'wood');
        if (idx === stallXCoords.length - 1) {
            addBox([0.15, 2.2, 3.8], [cx + 2.4, 1.1, -23.9], 0, 0x475569, 'wood');
        }

        addBox([2.2, 1.05, 0.85], [cx, 0.525, -22.4], 0, 0x1e293b, 'steel');
        addBox([0.5, 0.18, 0.3], [cx + 0.45, 1.14, -22.3], 0.15, 0x78716c, 'wood');
        addBox([0.55, 0.35, 0.35], [cx - 0.5, 0.18, -22.3], 0, 0x15803d, 'steel');

        try {
            const numCanvas = document.createElement('canvas');
            numCanvas.width = 128; numCanvas.height = 128;
            const nctx = numCanvas.getContext('2d');
            if (nctx) {
                nctx.fillStyle = '#0f172a'; nctx.fillRect(0, 0, 128, 128);
                nctx.strokeStyle = '#38bdf8'; nctx.lineWidth = 6; nctx.strokeRect(4, 4, 120, 120);
                nctx.fillStyle = '#facc15'; nctx.font = 'bold 64px sans-serif'; nctx.textAlign = 'center';
                nctx.fillText(String(idx + 1), 64, 88);
            }
            const numTex = new THREE.CanvasTexture(numCanvas);
            const numMat = new THREE.MeshBasicMaterial({ map: numTex });
            const numPlate = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.35, 0.04), numMat);
            numPlate.position.set(cx - 2.4, 1.9, -22.0);
            shootingRangeGroup.add(numPlate);
        } catch (e) {}
    });

    const distanceMeters = [
        { d: 10, z: -10, col: '#ef4444' },
        { d: 25, z: 3, col: '#facc15' },
        { d: 50, z: 28, col: '#38bdf8' },
        { d: 75, z: 53, col: '#a855f7' }
    ];
    distanceMeters.forEach(dm => {
        const markerLine = new THREE.Mesh(
            new THREE.PlaneGeometry(54, 0.22),
            new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 })
        );
        markerLine.rotation.x = -Math.PI / 2;
        markerLine.position.set(0, 0.015, dm.z);
        shootingRangeGroup.add(markerLine);

        [-24, 24].forEach(sx => {
            try {
                const dc = document.createElement('canvas');
                dc.width = 256; dc.height = 128;
                const dctx = dc.getContext('2d');
                if (dctx) {
                    dctx.fillStyle = '#0f172a'; dctx.fillRect(0, 0, 256, 128);
                    dctx.strokeStyle = dm.col; dctx.lineWidth = 8; dctx.strokeRect(6, 6, 244, 116);
                    dctx.fillStyle = dm.col; dctx.font = 'bold 58px monospace'; dctx.textAlign = 'center';
                    dctx.fillText(`${dm.d}M`, 128, 86);
                }
                const dt = new THREE.CanvasTexture(dc);
                const dSign = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.0, 0.2), new THREE.MeshBasicMaterial({ map: dt }));
                dSign.position.set(sx, 0.9, dm.z);
                shootingRangeGroup.add(dSign);
                collidableObjects.push(dSign);
            } catch (e) {}
        });
    });

    // 6. REACTIVE TARGETS DOWNRANGE
    createSilhouetteTarget(-7.5, 0, -10, '10M');
    createSilhouetteTarget(0, 0, -10, '10M');
    createSilhouetteTarget(7.5, 0, -10, '10M');

    createSilhouetteTarget(-12.5, 0, 3, '25M');
    createSilhouetteTarget(-5.0, 0, 3, '25M');
    createSteelGongTarget(0, 0, 3, 0.9, 1800, '25M');
    createSilhouetteTarget(5.0, 0, 3, '25M');
    createSilhouetteTarget(12.5, 0, 3, '25M');

    createPlateRackTarget(-16.0, 0, -2, 5);

    createSteelGongTarget(-10.0, 0, 28, 0.8, 1600, '50M');
    createSilhouetteTarget(-3.0, 0, 28, '50M');
    createSilhouetteTarget(3.0, 0, 28, '50M');
    createSteelGongTarget(10.0, 0, 28, 1.0, 1500, '50M');

    createSteelGongTarget(-8.0, 0, 53, 0.7, 1950, '75M');
    createSilhouetteTarget(0, 0, 53, '75M');
    createSteelGongTarget(8.0, 0, 53, 0.7, 2100, '75M');

    // 7. CQB DRILL BARRICADES & JUMP PAD OBSERVATION STATION
    addBox([0.15, 2.1, 2.4], [17, 1.05, -8], 0.25, 0x78350f, 'wood');
    addBox([0.15, 2.1, 2.4], [21, 1.05, -2], -0.2, 0x78350f, 'wood');
    addBox([0.9, 1.2, 0.9], [19, 0.6, -11], 0, 0x0284c7, 'steel');
    addBox([0.9, 1.2, 0.9], [22, 0.6, -10], 0, 0xef4444, 'steel');
    addBox([0.9, 1.2, 0.9], [17, 0.6, 5], 0.3, 0xfacc15, 'steel');

    const platH = 4.2;
    addBox([5.0, 0.25, 5.0], [21, platH, 8], 0, 0x334155, 'steel');
    addBox([5.0, 1.0, 0.1], [21, platH + 0.5, 5.5], 0, 0x64748b, 'steel');
    addBox([5.0, 1.0, 0.1], [21, platH + 0.5, 10.5], 0, 0x64748b, 'steel');
    addBox([0.1, 1.0, 5.0], [23.5, platH + 0.5, 8], 0, 0x64748b, 'steel');
    [[18.8, 5.8], [23.2, 5.8], [18.8, 10.2], [23.2, 10.2]].forEach(([sx, sz]) => {
        addBox([0.25, platH, 0.25], [sx, platH / 2, sz], 0, 0x1e293b, 'steel');
    });
    createSilhouetteTarget(21, platH + 0.12, 9, 'TOWER');

    try {
        const jpc = document.createElement('canvas');
        jpc.width = 256; jpc.height = 256;
        const jctx = jpc.getContext('2d');
        if (jctx) {
            jctx.fillStyle = '#0f172a'; jctx.fillRect(0, 0, 256, 256);
            jctx.strokeStyle = '#22d3ee'; jctx.lineWidth = 12; jctx.strokeRect(8, 8, 240, 240);
            jctx.fillStyle = '#22d3ee';
            jctx.beginPath();
            jctx.moveTo(128, 40); jctx.lineTo(210, 180); jctx.lineTo(160, 180); jctx.lineTo(160, 220);
            jctx.lineTo(96, 220); jctx.lineTo(96, 180); jctx.lineTo(46, 180); jctx.closePath();
            jctx.fill();
            jctx.fillStyle = '#facc15'; jctx.font = 'bold 22px monospace'; jctx.textAlign = 'center';
            jctx.fillText('JUMP PAD TEST', 128, 244);
        }
        const jpt = new THREE.CanvasTexture(jpc);
        const jpMark = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.4), new THREE.MeshBasicMaterial({ map: jpt }));
        jpMark.rotation.x = -Math.PI / 2;
        jpMark.position.set(21, 0.02, 3);
        shootingRangeGroup.add(jpMark);
    } catch (e) {}

    // 8. WAYPOINTS & SPAWNS
    MAP_BOUNDS.minX = -32;
    MAP_BOUNDS.maxX = 32;
    MAP_BOUNDS.minZ = -38;
    MAP_BOUNDS.maxZ = 78;

    MAP_SPAWNS.length = 0;
    MAP_SPAWNS.push(
        { pos: new THREE.Vector3(-20, 1.6, -28), yaw: -0.35 },
        { pos: new THREE.Vector3(0, 1.6, -28), yaw: 0 },
        { pos: new THREE.Vector3(20, 1.6, -28), yaw: 0.35 },
        { pos: new THREE.Vector3(-21, 1.6, -12), yaw: -0.6 },
        { pos: new THREE.Vector3(12, 1.6, -12), yaw: 0.4 },
        { pos: new THREE.Vector3(-21, 1.6, 8), yaw: -Math.PI / 2 },
        { pos: new THREE.Vector3(0, 1.6, 10), yaw: 0 },
        { pos: new THREE.Vector3(14, 1.6, 15), yaw: Math.PI / 2 },
        { pos: new THREE.Vector3(-21, 1.6, 22), yaw: -Math.PI * 0.7 },
        { pos: new THREE.Vector3(0, 1.6, 20), yaw: Math.PI },
        { pos: new THREE.Vector3(22, 1.6, 22), yaw: Math.PI * 0.7 },
        { pos: new THREE.Vector3(-20, 1.6, 40), yaw: -Math.PI * 0.8 },
        { pos: new THREE.Vector3(0, 1.6, 42), yaw: Math.PI },
        { pos: new THREE.Vector3(20, 1.6, 40), yaw: Math.PI * 0.8 },
        { pos: new THREE.Vector3(-16, 1.6, 60), yaw: Math.PI * 0.85 },
        { pos: new THREE.Vector3(16, 1.6, 60), yaw: -Math.PI * 0.85 }
    );

    DEFAULT_WAYPOINTS.length = 0;
    MAP_SPAWNS.forEach(sp => DEFAULT_WAYPOINTS.push(new THREE.Vector3(sp.pos.x, Math.max(0, sp.pos.y - 1.6), sp.pos.z)));

    if (playerHasDeployed) {
        const sp0 = (typeof pickBestSpawnPoint === 'function') ? pickBestSpawnPoint({ forBot: false }) : MAP_SPAWNS[0];
        yawObject.position.copy(sp0.pos);
        baseYaw = sp0.yaw; basePitch = 0;
        yawObject.rotation.y = sp0.yaw;
    
    } else {
        yawObject.position.set(0, -999, 0);
        if (typeof gunGroup !== 'undefined' && gunGroup) gunGroup.visible = false;
    }


    MAP_IS_CUSTOM = false;
}

const _groundMatCache = new Map();
function groundTileMaterial(mat, factor = 2, units = 8) {
    if (!mat) return mat;
    const key = mat.uuid + '|' + factor + '|' + units;
    if (!_groundMatCache.has(key)) {
        const m = mat.clone();
        m.polygonOffset = true; m.polygonOffsetFactor = factor; m.polygonOffsetUnits = units;
        _groundMatCache.set(key, m);
    }
    return _groundMatCache.get(key);
}

const _clearRay = new THREE.Raycaster();
_clearRay.firstHitOnly = true;
const _clearOrigin = new THREE.Vector3();
const _clearDir = new THREE.Vector3();
function probeOpenSpace(x, z, baseFloorY = 0, maxProbeH = 14, maxSpawnY = undefined, minClear = 0) {
    let minD = Infinity, bestD = 0, bestAng = 0;
    _clearRay.firstHitOnly = false;
    _clearOrigin.set(x, baseFloorY + maxProbeH, z);
    _clearDir.set(0, -1, 0);
    _clearRay.set(_clearOrigin, _clearDir);
    _clearRay.near = 0;
    _clearRay.far = maxProbeH + 14;
    const g = _clearRay.intersectObjects(collidableObjects, false);
    _clearRay.firstHitOnly = true;

    let chosenHit = null;
    const isCity = currentMapConfig && currentMapConfig.id === 'citymap';
    for (let i = 0; i < g.length; i++) {
        const hit = g[i];
        if (!hit || !hit.point) continue;
        if (hit.object && customMapBoundaryObjects.indexOf(hit.object) !== -1) continue;
        if (hit.face && Math.abs(hit.face.normal.y) < 0.45) continue;
        if (isCity) {
            if (hit.point.y < 5.5) continue;
            // Prefer street/plaza level (6m..10.5m) over awnings/overhangs/roofs above it
            if (hit.point.y >= 5.5 && hit.point.y <= 10.5) {
                chosenHit = hit;
                break;
            }
        } else if (maxSpawnY !== undefined && hit.point.y > maxSpawnY) {
            continue;
        }
        if (!chosenHit) chosenHit = hit;
    }
    if (!chosenHit && g.length > 0 && !isCity && maxSpawnY === undefined) chosenHit = g[0];

    const groundY = chosenHit ? chosenHit.point.y : baseFloorY;
    const grounded = Boolean(chosenHit);
    if (!grounded || (maxSpawnY !== undefined && groundY > maxSpawnY)) {
        return { minD: 0, bestD: 0, bestAng: 0, grounded: false, groundY };
    }

    // Verify vertical headroom (>= 1.85m) so players/bots never spawn inside low props/ceilings
    _clearOrigin.set(x, groundY + 0.35, z);
    _clearDir.set(0, 1, 0);
    _clearRay.set(_clearOrigin, _clearDir);
    _clearRay.near = 0.05;
    _clearRay.far = 1.9;
    const upHits = _clearRay.intersectObjects(collidableObjects, false);
    for (let i = 0; i < upHits.length; i++) {
        const u = upHits[i];
        if (!u || !u.object) continue;
        if (u.object.userData && (u.object.userData.isGroundPart || u.object.userData.isFoliage)) continue;
        if (customMapBoundaryObjects.indexOf(u.object) !== -1) continue;
        if (u.distance < 1.80) {
            return { minD: 0, bestD: 0, bestAng: 0, grounded: false, groundY };
        }
    }

    _clearOrigin.set(x, groundY + 1.0, z);
    for (let i = 0; i < 8; i++) {
        const ang = i * Math.PI / 4;
        _clearDir.set(Math.sin(ang), 0, Math.cos(ang));
        _clearRay.set(_clearOrigin, _clearDir);
        _clearRay.near = 0; _clearRay.far = 40;
        const h = _clearRay.intersectObjects(collidableObjects, false);
        const dist = h.length ? h[0].distance : 40;
        if (dist < minD) minD = dist;
        if (dist > bestD) { bestD = dist; bestAng = ang; }
        if (minClear > 0 && minD < minClear) break;
    }
    return { minD, bestD, bestAng, grounded, groundY };
}

/* --- Breakable Glass --- */
const GLASS_SHARD_MAX = 900;
const glassShardState = [];
let glassShardMesh = null, glassShardCursor = 0, glassLastSoundAt = 0;
const _gsDummy = new THREE.Object3D();
const _gsA = new THREE.Vector3(), _gsB = new THREE.Vector3(), _gsC = new THREE.Vector3();

function initGlassShards() {
    if (glassShardMesh) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0.55, 0, -0.5, -0.3, 0, 0.5, -0.3, 0]), 3));
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({
        color: 0xcfeeff, roughness: 0.08, metalness: 0.25, transparent: true, opacity: 0.7,
        side: THREE.DoubleSide, depthWrite: false
    });
    glassShardMesh = new THREE.InstancedMesh(geo, mat, GLASS_SHARD_MAX);
    glassShardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    glassShardMesh.frustumCulled = false;
    _gsDummy.scale.setScalar(0); _gsDummy.updateMatrix();
    for (let i = 0; i < GLASS_SHARD_MAX; i++) {
        glassShardMesh.setMatrixAt(i, _gsDummy.matrix);
        glassShardState.push({
            alive: false, pos: new THREE.Vector3(), vel: new THREE.Vector3(),
            rot: new THREE.Euler(), spin: new THREE.Vector3(), size: new THREE.Vector3(),
            age: 0, life: 1, floorY: 0, landed: false
        });
    }
    glassShardMesh.instanceMatrix.needsUpdate = true;
    scene.add(glassShardMesh);
}

function playGlassBreakSound(intensity = 1) {
    const now = performance.now();
    if (now - glassLastSoundAt < 50) return;
    glassLastSoundAt = now;
    try {
        if (typeof audioCtx === 'undefined' || !audioCtx) return;
        const ctx = audioCtx, t0 = ctx.currentTime, vol = (gameSettings.volume ?? 1) * Math.min(1, 0.45 + 0.2 * intensity);
        const len = Math.floor(ctx.sampleRate * 0.45);
        const buf = ctx.createBuffer(1, len, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) {
            const env = Math.exp(-i / (ctx.sampleRate * 0.07)) + 0.35 * Math.exp(-i / (ctx.sampleRate * 0.2)) * (Math.random() < 0.02 ? 1 : 0.15);
            data[i] = (Math.random() * 2 - 1) * env;
        }
        const noise = ctx.createBufferSource(); noise.buffer = buf;
        const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2200;
        const g = ctx.createGain(); g.gain.value = 0.55 * vol;
        noise.connect(hp); hp.connect(g); g.connect(ctx.destination);
        noise.start(t0);
        for (let k = 0; k < 4; k++) {
            const osc = ctx.createOscillator(), og = ctx.createGain();
            const st = t0 + 0.02 + Math.random() * 0.22;
            osc.type = 'sine'; osc.frequency.value = 2600 + Math.random() * 3800;
            og.gain.setValueAtTime(0.0001, st);
            og.gain.exponentialRampToValueAtTime(0.07 * vol, st + 0.004);
            og.gain.exponentialRampToValueAtTime(0.0001, st + 0.09);
            osc.connect(og); og.connect(ctx.destination);
            osc.start(st); osc.stop(st + 0.1);
        }
    } catch (e) {}
}

function prepareBreakableGlass(mesh) {
    const geo = mesh.geometry.clone(); mesh.geometry = geo;
    const pos = geo.attributes.position;
    if (!geo.index) {
        const seq = new Uint32Array(pos.count);
        for (let i = 0; i < seq.length; i++) seq[i] = i;
        geo.setIndex(new THREE.BufferAttribute(seq, 1));
    }
    const idx = geo.index.array;
    const triCount = Math.floor(idx.length / 3);
    geo.computeBoundingBox();
    const q = Math.max(1e-6, geo.boundingBox.getSize(new THREE.Vector3()).length() * 1e-5);

    const weld = new Map(), vid = new Int32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
        const key = Math.round(pos.getX(i)/q) + ',' + Math.round(pos.getY(i)/q) + ',' + Math.round(pos.getZ(i)/q);
        let id = weld.get(key);
        if (id === undefined) { id = weld.size; weld.set(key, id); }
        vid[i] = id;
    }
    const parent = new Int32Array(weld.size);
    for (let i = 0; i < parent.length; i++) parent[i] = i;
    const find = (x) => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
    for (let t = 0; t < triCount; t++) {
        const a = find(vid[idx[t * 3]]), b = find(vid[idx[t * 3 + 1]]), c = find(vid[idx[t * 3 + 2]]);
        parent[b] = a; parent[find(c)] = a;
    }
    const paneOfTri = new Int32Array(triCount), rootToPane = new Map(), panes = [];
    for (let t = 0; t < triCount; t++) {
        const r = find(vid[idx[t * 3]]);
        let p = rootToPane.get(r);
        if (p === undefined) { p = panes.length; rootToPane.set(r, p); panes.push({ tris: [], broken: false }); }
        paneOfTri[t] = p; panes[p].tris.push(t);
    }
    mesh.userData.glass = { paneOfTri, panes, alive: panes.length };
}

function removeGlassMeshIfEmpty(mesh) {
    if (mesh.userData.glass.alive > 0) return;
    mesh.visible = false;
    const i = collidableObjects.indexOf(mesh);
    if (i > 0) collidableObjects.splice(i, 1);
}

function spawnGlassShards(mesh, pane, dir, burst) {
    initGlassShards();
    const geo = mesh.geometry, pos = geo.attributes.position, idx = geo.index.array;
    mesh.updateWorldMatrix(true, false);
    const M = mesh.matrixWorld;
    const tris = []; let area = 0;
    const centre = new THREE.Vector3();
    for (const t of pane.tris) {
        const v = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(pos, idx[t * 3 + k]).applyMatrix4(M));
        const a = _gsA.subVectors(v[1], v[0]).cross(_gsB.subVectors(v[2], v[0])).length() * 0.5;
        area += a; tris.push({ v, a });
        centre.add(v[0]).add(v[1]).add(v[2]);
    }
    centre.divideScalar(Math.max(1, tris.length * 3));
    const n = THREE.MathUtils.clamp(Math.round(area * 7), 10, 42);
    const baseSize = THREE.MathUtils.clamp(Math.sqrt(area / n) * 1.5, 0.07, 0.34);
    for (let i = 0; i < n; i++) {
        let r = Math.random() * area, tri = tris[tris.length - 1];
        for (const T of tris) { if ((r -= T.a) <= 0) { tri = T; break; } }
        let u = Math.random(), w = Math.random();
        if (u + w > 1) { u = 1 - u; w = 1 - w; }
        const s = glassShardState[glassShardCursor];
        glassShardCursor = (glassShardCursor + 1) % GLASS_SHARD_MAX;
        s.alive = true; s.landed = false; s.age = 0; s.life = 2.6 + Math.random() * 2.4;
        s.pos.copy(tri.v[0]).addScaledVector(_gsA.subVectors(tri.v[1], tri.v[0]), u).addScaledVector(_gsB.subVectors(tri.v[2], tri.v[0]), w);
        const outward = _gsC.copy(s.pos).sub(burst || centre);
        if (outward.lengthSq() < 1e-6) outward.set(Math.random() - 0.5, 0, Math.random() - 0.5);
        outward.normalize();
        if (burst) s.vel.copy(outward).multiplyScalar(5 + Math.random() * 7);
        else s.vel.copy(dir).multiplyScalar(1.2 + Math.random() * 3.2).addScaledVector(outward, 0.4 + Math.random() * 1.2);
        s.vel.x += (Math.random() - 0.5) * 2.4; s.vel.z += (Math.random() - 0.5) * 2.4; s.vel.y += Math.random() * 1.8;
        s.spin.set((Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16, (Math.random() - 0.5) * 16);
        s.rot.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
        const k = baseSize * (0.5 + Math.random() * 0.9);
        s.size.set(k, k * (0.8 + Math.random() * 0.8), k);
        s.floorY = Math.min(s.pos.y - 0.05, 0.03);
    }
}

function updateGlassShards(dt) {
    if (!glassShardMesh) return;
    let any = false;
    for (let i = 0; i < GLASS_SHARD_MAX; i++) {
        const s = glassShardState[i];
        if (!s.alive) continue;
        any = true; s.age += dt;
        if (s.age >= s.life) {
            s.alive = false; _gsDummy.scale.setScalar(0); _gsDummy.updateMatrix();
            glassShardMesh.setMatrixAt(i, _gsDummy.matrix); continue;
        }
        if (!s.landed) {
            s.vel.y -= 14 * dt; s.pos.addScaledVector(s.vel, dt);
            s.rot.x += s.spin.x * dt; s.rot.y += s.spin.y * dt; s.rot.z += s.spin.z * dt;
            if (s.pos.y <= s.floorY) { s.pos.y = s.floorY + 0.01; s.landed = true; s.rot.x = Math.PI / 2; }
        }
        const fade = Math.min(1, (s.life - s.age) / 0.6);
        _gsDummy.position.copy(s.pos); _gsDummy.rotation.copy(s.rot); _gsDummy.scale.copy(s.size).multiplyScalar(fade);
        _gsDummy.updateMatrix(); glassShardMesh.setMatrixAt(i, _gsDummy.matrix);
    }
    if (any) glassShardMesh.instanceMatrix.needsUpdate = true;
}

function breakGlassPane(mesh, faceIndex, dir, burstCentre = null, silent = false) {
    const g = mesh.userData && mesh.userData.glass;
    if (!g || faceIndex === undefined || faceIndex === null) return false;
    const pid = g.paneOfTri[faceIndex];
    if (pid === undefined) return false;
    const pane = g.panes[pid];
    if (pane.broken) return false;
    pane.broken = true; g.alive--;
    spawnGlassShards(mesh, pane, dir || new THREE.Vector3(0, 0, 1), burstCentre);
    const index = mesh.geometry.index, arr = index.array;
    for (const t of pane.tris) { arr[t * 3] = arr[t * 3 + 1] = arr[t * 3 + 2] = 0; }
    index.needsUpdate = true;
    if (!silent) playGlassBreakSound(1);
    removeGlassMeshIfEmpty(mesh);
    return true;
}

function breakGlassInRadius(centre, radius) {
    let broken = 0; const world = new THREE.Vector3();
    collidableObjects.slice(1).forEach(mesh => {
        const g = mesh.userData && mesh.userData.glass;
        if (!g || g.alive === 0) return;
        if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
        const bs = mesh.geometry.boundingSphere;
        world.copy(bs.center).applyMatrix4(mesh.matrixWorld);
        const sc = mesh.matrixWorld.getMaxScaleOnAxis();
        if (world.distanceTo(centre) > radius + bs.radius * sc) return;
        const idx = mesh.geometry.index.array, pos = mesh.geometry.attributes.position;
        for (let p = 0; p < g.panes.length; p++) {
            const pane = g.panes[p]; if (pane.broken) continue;
            const t = pane.tris[0]; world.set(0, 0, 0);
            for (let k = 0; k < 3; k++) world.add(_gsA.fromBufferAttribute(pos, idx[t * 3 + k]));
            world.divideScalar(3).applyMatrix4(mesh.matrixWorld);
            if (world.distanceTo(centre) <= radius) {
                if (breakGlassPane(mesh, t, null, centre, true)) broken++;
            }
        }
    });
    if (broken > 0) playGlassBreakSound(3);
    return broken;
}

const TACTICAL_MAPS = {
    range: {
        id: 'range',
        name: 'Shooting Range',
        file: null,
        url: null,
        image: 'map_previews/range.jpg',
        icon: '🎯',
        tag: 'TRAINING FACILITY',
        desc: 'Tactical firing range with 6 firing stalls, distance lanes (10m - 75m), reactive silhouette and steel gong targets, and CQB drill barricades.',
        sizeLabel: 'BUILT-IN',
        scale: 1.0,
        floorY: 0.0,
        boundaryFloorY: -0.5,
        yOffset: 0,
        maxSpawnY: 3.0,
        standardAllowed: true,
        isProcedural: true
    },
    city_1: {
        id: 'city_1',
        name: 'Downtown City',
        file: 'map/low_poly_city.glb',
        url: 'map/low_poly_city.glb',
        image: 'map_previews/city_1.jpg',
        icon: '🏙️',
        tag: 'URBAN WARFARE',
        desc: 'Dense metropolitan avenues, skyscrapers, and storefronts with breakable glass.',
        sizeLabel: '1.8 MB (Optimized -92%)',
        scale: 1.5,
        floorY: -0.5,
        yOffset: 0,
        maxSpawnY: 1.5,
        maxProbeH: 8,
        minSpawnDist: 16,
        standardAllowed: true,
        waypointSource: 'Texture_Strada'
    },
    citymap: {
        id: 'citymap',
        name: 'City Map',
        file: 'map/citymap.glb',
        url: 'map/citymap.glb',
        image: 'map_previews/citymap.jpg',
        icon: '🏙️',
        tag: 'VOXEL METROPOLIS',
        desc: 'Expansive block-built city map with multi-story interiors, interactive doors, streets, and waterways.',
        sizeLabel: '17.0 MB (Meshopt)',
        scale: 1.0,
        floorY: 0.0,
        boundaryFloorY: -2.0,
        yOffset: 0,
        maxSpawnY: 24,
        standardAllowed: false,
        brExclusive: true,
        waypointSource: null
    },
    arena: {
        id: 'arena',
        name: 'Combat Arena',
        file: 'map/arena.glb',
        url: 'map/arena.glb',
        image: 'map_previews/arena.jpg',
        icon: '🏟️',
        tag: 'TACTICAL ARENA',
        desc: 'Massive tournament arena featuring multi-tier staging, elevated catwalks, and intense crossfire lanes.',
        sizeLabel: '43.0 MB',
        scale: 1.0,
        floorY: 0.0,
        boundaryFloorY: -0.5,
        yOffset: 0,
        maxSpawnY: 20,
        standardAllowed: true,
        waypointSource: null
    },
    resoforge: {
        id: 'resoforge',
        name: 'ResoForge TDM',
        file: 'map/lowpoly__fps__tdm__game__map_by_resoforge.glb',
        url: 'map/lowpoly__fps__tdm__game__map_by_resoforge.glb',
        image: 'map_previews/resoforge.jpg',
        icon: '📦',
        tag: 'TACTICAL WAREHOUSE (EXPANDED 2X)',
        desc: 'Twice as big! High-octane arena packed with shipping crates, barrels, and vantage perches.',
        sizeLabel: '3.4 MB',
        scale: 5.0,
        floorY: 0.0,
        boundaryFloorY: -0.5,
        yOffset: 0,
        maxSpawnY: 6.0,
        isDenseIndoor: true,
        minClear: 1.0,
        minSpawnDist: 16,
        standardAllowed: true,
        waypointSource: null
    },
    warface: {
        id: 'warface',
        name: 'Warface Depot',
        file: 'map/warface_pvp_map_fps.glb',
        url: 'map/warface_pvp_map_fps.glb',
        image: 'map_previews/warface.jpg',
        icon: '🪖',
        tag: 'PVP WARZONE',
        desc: 'Close-quarters military outpost with container chokepoints and perimeter combat sightlines.',
        sizeLabel: '371 KB',
        scale: 4.0,
        floorY: 0.0,
        boundaryFloorY: -0.5,
        yOffset: 0,
        maxSpawnY: 3.0,
        isDenseIndoor: true,
        minClear: 0.8,
        minSpawnDist: 14,
        standardAllowed: true,
        waypointSource: null
    },
    kitchen: {
        id: 'kitchen',
        name: 'Kitchen Arena',
        file: 'map/low_poly_kitchen_with_surprise.glb',
        url: 'map/low_poly_kitchen_with_surprise.glb',
        image: 'map_previews/kitchen.jpg',
        icon: '🍽️',
        tag: 'MACRO COMBAT',
        mutator: 'LOW GRAVITY & SUPER JUMP',
        desc: 'Giant kitchen arena! Low floaty gravity and super jump power: battle across floors, countertops, dining tables, and chairs.',
        sizeLabel: '1.1 MB (Optimized -96.5%)',
        scale: 0.85,
        floorY: 0.0,
        yOffset: 40.17,
        jumpVelocity: 36.0,
        gravityMultiplier: 0.35,
        airControlMod: 2.2,
        standardAllowed: true,
        waypointSource: null
    },
    residence: {
        id: 'residence',
        name: 'Sanzio Complex',
        file: 'map/sanzio_predio_humanizada.glb',
        url: 'map/sanzio_predio_humanizada.glb',
        image: 'map_previews/residence.jpg',
        icon: '🏢',
        tag: 'CQB RESIDENTIAL',
        desc: 'Expanded 2x multi-story apartment residence with spacious rooms, wide corridors, and balconies.',
        sizeLabel: '5.1 MB (Optimized -64.5%)',
        scale: 0.003,
        floorY: 0.0,
        boundaryFloorY: -0.5,
        yOffset: 0,
        maxSpawnY: 0.8,
        maxProbeH: 2.2,
        isDenseIndoor: true,
        minClear: 0.8,
        minSpawnDist: 10,
        standardAllowed: true,
        waypointSource: null
    }
};

let currentMapKey = (typeof localStorage !== 'undefined' && localStorage.getItem('pf_selected_map')) || 'city_1';
if (currentMapKey === 'citymap_new') currentMapKey = 'citymap';
const initialMode = (typeof localStorage !== 'undefined' && localStorage.getItem('pf_game_mode')) || 'STANDARD';
if (initialMode !== 'BATTLE_ROYALE') {
    if (currentMapKey === 'citymap' || !TACTICAL_MAPS[currentMapKey] || !TACTICAL_MAPS[currentMapKey].standardAllowed) {
        currentMapKey = 'city_1';
        try { localStorage.setItem('pf_selected_map', 'city_1'); } catch (e) {}
    }
} else {
    if (!TACTICAL_MAPS[currentMapKey]) currentMapKey = 'citymap';
}
let currentMapConfig = TACTICAL_MAPS[currentMapKey];
let currentCustomMapRoot = null;
let customMapBoundaryObjects = [];
let mapLoadingInProgress = false;

const _stdMatCache = new Map();
function toStandardMapMaterial(mat) {
    if (!mat) return mat;
    if (!mat.isMeshPhysicalMaterial && !mat.isMeshStandardMaterial) {
        mat.side = THREE.DoubleSide;
        if (mat.map && (mat.transparent || mat.alphaTest || mat.alphaMode === 'MASK')) {
            mat.alphaTest = 0.5;
            mat.depthWrite = true;
        }
        return mat;
    }
    if (!_stdMatCache.has(mat)) {
        // Perf: Lambert is much cheaper per fragment than PBR; roughness here was >= 0.55 / metalness <= 0.2 so specular was negligible.
        const _cutout = !!(mat.alphaTest || (mat.map && mat.transparent));
        const std = new THREE.MeshLambertMaterial({
            color: (mat.color && mat.color.convertLinearToSRGB ? mat.color.clone().convertLinearToSRGB() : (mat.color ? mat.color.clone() : new THREE.Color(0xffffff))),
            map: mat.map,
            side: THREE.DoubleSide,
            // Cutouts (alphaTest) go through the cheaper opaque pass instead of the sorted blended pass.
            transparent: !!mat.transparent && !(_cutout && (mat.opacity === undefined || mat.opacity >= 1)),
            opacity: mat.opacity !== undefined ? mat.opacity : 1.0,
            alphaTest: (mat.alphaTest || (mat.map && mat.transparent ? 0.5 : 0)),
            depthWrite: true
        });
        if (std.map) std.map.encoding = THREE.LinearEncoding;
        std.name = mat.name;
        _stdMatCache.set(mat, std);
    }
    const res = _stdMatCache.get(mat);
    if (res) res.side = THREE.DoubleSide;
    return res;
}

function classifyMapMaterial(meshName, matName) {
    const n = (meshName || '').toLowerCase();
    const m = (matName || '').toLowerCase();
    if (m.includes('water') || n.includes('water')) return 'water';
    if (matName === 'Vetro' || m.includes('glass') || m.includes('vetro') || n.includes('glass') || n.includes('window')) return 'glass';
    if (matName === 'Tubes__0' || /metal|steel|iron|pipe|tube|car|tire|camion|ruote|container|dumpster|oilbarrel|pole|bin|busstop|stop|fence|sign/.test(n) || /metal|steel|iron/.test(m)) return 'steel';
    if (/tree|pine|cespugli|bush|vas[oi]|vase|bench|sdraio|persiane|wood|legno|table|chair|sedia|ramoscello/.test(n) || /wood|legno/.test(m)) return 'wood';
    if (/^(tend[ae])|drywall|cartongesso|towel|shower/.test(n)) return 'drywall';
    if (/^(casa|condominio)|brick|matton|wall|muri|parede/.test(n)) return 'brick';
    return 'concrete';
}

function isWaterMaterial(meshName, matName) {
    const name = ((meshName || '') + ' ' + (matName || '')).toLowerCase();
    return /water(_still|_flow|_overlay)?\b/i.test(name) || name.includes('water');
}

function isFoliageMaterial(meshName, matName) {
    const name = ((meshName || '') + ' ' + (matName || '')).toLowerCase();
    if (/flower_pot/i.test(name)) return false;
    if (/(grass_block|coral_block|_block\b|podzol|dirt_path|_log|trunk|_planks|_slab|_stairs|wall|stone|brick|concrete)/i.test(name)) return false;
    if (/(stripped_.*(stem|log)|warped_stem|crimson_stem|mushroom_stem)/i.test(name)) return false;
    return /(leaves|leaf|sapling|bush|grass|seagrass|fern|flower|tulip|daisy|poppy|dandelion|orchid|allium|sunflower|lily|pad|waterlily|vine|mushroom|fungus|roots|sprout|crop|wheat|carrot|potato|beetroot|sugar_cane|cespugli|flora|plant|bluet|peony|lilac|rose|bamboo|cactus|pickle|coral|berry|stem|cocoa|kelp)/i.test(name);
}

const _atlasFoliageGridCache = new WeakMap();
function getAtlasFoliageGrid(img) {
    if (!img) return null;
    if (_atlasFoliageGridCache.has(img)) return _atlasFoliageGridCache.get(img);

    const imgW = img.width || 1024;
    const imgH = img.height || 1024;
    if (imgW <= 0 || imgH <= 0) {
        _atlasFoliageGridCache.set(img, null);
        return null;
    }

    let imgData = null;
    try {
        const canvas = document.createElement('canvas');
        canvas.width = imgW;
        canvas.height = imgH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return null;
        ctx.drawImage(img, 0, 0);
        imgData = ctx.getImageData(0, 0, imgW, imgH).data;
    } catch (e) {
        _atlasFoliageGridCache.set(img, null);
        return null;
    }
    if (!imgData) {
        _atlasFoliageGridCache.set(img, null);
        return null;
    }

    const cols = Math.floor(imgW / 16);
    const rows = Math.floor(imgH / 16);
    const grid = new Uint8Array(cols * rows);
    let foliageTiles = 0;

    for (let gy = 0; gy < rows; gy++) {
        for (let gx = 0; gx < cols; gx++) {
            let sumR = 0, sumG = 0, sumB = 0, count = 0, zeroA = 0;
            for (let py = 0; py < 16; py++) {
                for (let px = 0; px < 16; px++) {
                    const x = gx * 16 + px;
                    const y = gy * 16 + py;
                    const idx = (y * imgW + x) * 4;
                    const a = imgData[idx + 3];
                    if (a === 0) zeroA++;
                    if (a > 30) {
                        sumR += imgData[idx];
                        sumG += imgData[idx + 1];
                        sumB += imgData[idx + 2];
                        count++;
                    }
                }
            }
            if (count > 8) {
                const avgR = sumR / count;
                const avgG = sumG / count;
                const avgB = sumB / count;
                // Green foliage: green dominant over red and blue AND has alpha cutouts (Minecraft leaf textures)
                const isGreen = (avgG >= avgR * 0.90 && avgG >= avgB * 1.02 && avgG > 20);
                // Also dead bushes / twigs:
                const isDeadBush = (avgR >= avgG * 0.95 && avgR >= avgB * 1.2 && avgR < 150 && avgG < 140 && zeroA > 80);
                if ((isGreen || isDeadBush) && zeroA > 5) {
                    grid[gy * cols + gx] = 1;
                    foliageTiles++;
                }
            }
        }
    }

    const entry = foliageTiles > 0 ? { cols, rows, grid, foliageTiles } : null;
    _atlasFoliageGridCache.set(img, entry);
    return entry;
}

function buildAtlasCollisionMesh(mesh) {
    if (!mesh || !mesh.isMesh || !mesh.geometry) return null;
    const geom = mesh.geometry;
    if (!geom.attributes.position || !geom.attributes.uv || !geom.index) return null;
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!mat || !mat.map || !mat.map.image) return null;

    const cached = getAtlasFoliageGrid(mat.map.image);
    if (!cached) return null;
    const { cols, rows, grid } = cached;

    const srcIdx = geom.index.array;
    const triCount = geom.index.count / 3;
    const uv = geom.attributes.uv;
    const kept = new Uint32Array(srcIdx.length);
    let ptr = 0;
    let foliageTriCount = 0;

    for (let t = 0; t < triCount; t++) {
        const i0 = srcIdx[t * 3];
        const u = uv.getX(i0);
        const v = uv.getY(i0);
        const gx = Math.floor(Math.min(0.9999, Math.max(0, u)) * cols);
        const gy = Math.floor(Math.min(0.9999, Math.max(0, 1.0 - v)) * rows);

        if (grid[gy * cols + gx] === 1) {
            foliageTriCount++;
        } else {
            kept[ptr++] = srcIdx[t * 3];
            kept[ptr++] = srcIdx[t * 3 + 1];
            kept[ptr++] = srcIdx[t * 3 + 2];
        }
    }

    if (foliageTriCount === 0) return null;

    const colGeom = new THREE.BufferGeometry();
    colGeom.setAttribute('position', geom.attributes.position);
    colGeom.setIndex(new THREE.BufferAttribute(kept.subarray(0, ptr), 1));

    const colMesh = new THREE.Mesh(colGeom, mesh.material);
    colMesh.name = (mesh.name || 'mesh') + '_collision';
    colMesh.position.copy(mesh.position);
    colMesh.rotation.copy(mesh.rotation);
    colMesh.scale.copy(mesh.scale);
    colMesh.matrix.copy(mesh.matrix);
    colMesh.matrixWorld.copy(mesh.matrixWorld);
    colMesh.matrixAutoUpdate = false;
    colMesh.userData = Object.assign({}, mesh.userData, { isCollisionOnly: true });

    return colMesh;
}

function disposeObjectResources(root) {
    if (!root || typeof root.traverse !== 'function') return;
    const textures = new Set();
    const materials = new Set();
    const texSlots = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'bumpMap', 'alphaMap', 'envMap', 'specularMap', 'lightMap'];
    root.traverse((o) => {
        if (o.geometry && !(o.geometry.userData && o.geometry.userData._shared)) {
            if (typeof o.geometry.disposeBoundsTree === 'function') o.geometry.disposeBoundsTree();
            o.geometry.dispose();
        }
        if (o.material) {
            const mats = Array.isArray(o.material) ? o.material : [o.material];
            for (let i = 0; i < mats.length; i++) {
                const m = mats[i];
                if (!m || (m.userData && m.userData._shared)) continue;
                materials.add(m);
                for (let s = 0; s < texSlots.length; s++) {
                    const t = m[texSlots[s]];
                    if (t && !(t.userData && t.userData._shared)) textures.add(t);
                }
            }
        }
    });
    textures.forEach((t) => { try { t.dispose(); } catch (e) {} });
    materials.forEach((m) => { try { m.dispose(); } catch (e) {} });
}

function clearCurrentCustomMap() {
    waterObjects = [];
    isInWater = false;
    isHeadSubmerged = false;
    trackedLampMaterials = [];
    if (typeof clearDoorSystem === "function") clearDoorSystem();
    if (typeof miClearInteriors === "function") miClearInteriors();
    if (shootingRangeGroup) {
        scene.remove(shootingRangeGroup);
        disposeObjectResources(shootingRangeGroup);
        shootingRangeGroup = null;
    }
    activeRangeTargets.length = 0;
    if (currentCustomMapRoot) {
        scene.remove(currentCustomMapRoot);
        disposeObjectResources(currentCustomMapRoot);
        currentCustomMapRoot = null;
    }
    customMapBoundaryObjects.forEach(obj => {
        scene.remove(obj);
        disposeObjectResources(obj);
    });
    customMapBoundaryObjects = [];
    collidableObjects.forEach(obj => {
        if (obj && obj.userData && obj.userData.isCollisionOnly && obj.geometry && !(obj.geometry.userData && obj.geometry.userData._shared)) {
            if (typeof obj.geometry.disposeBoundsTree === 'function') obj.geometry.disposeBoundsTree();
            obj.geometry.dispose();
        }
    });
    collidableObjects.length = 0;
    if (typeof window !== 'undefined') window.mapVisualMeshes = [];
}

/* ============================================================================
   METROPOLIS BUILDING INTERIORS
   ----------------------------------------------------------------------------
   The Metropolis buildings are hollow shells: a raised ground slab, exterior
   walls, and an empty void all the way to the roof. There are no upper floors,
   no stairs, no furniture and no way in.

   This block retrofits a building with:
     - a doorway carved through an exterior wall (the shell triangles are tens
       of metres across, so the opening is cut by splitting them, not by
       deleting them)
     - a stone stoop from street level up to the ground slab
     - stacked floor slabs with a stairwell opening
     - switchback staircases whose risers stay far below the engine's 0.45 m
       radial-collision cut-off (there is no step-up logic: the ground probe is
       a single short downward ray, so every riser has to be shallow)
     - randomly generated low-poly furniture on every storey
     - baked lighting, so interiors are bright without adding dynamic lights

   All of it is merged into ONE vertex-coloured mesh tagged with a materialType
   and pushed into collidableObjects, so bullets, player collision, the ground
   probe, bot line-of-sight and the minimap all pick it up.
   ============================================================================ */
let customMapInteriorGroup = null;

const MI_FLOOR_Y = 0.15;          // existing ground slab height
const MI_STOREY = 3.5;            // floor-to-floor
const MI_SLAB_T = 0.30;
const MI_RISE = 0.22;             // riser height: must stay well under 0.45
const MI_TREAD = 0.58;            // tread must exceed PLAYER_RADIUS, or the step
                                  // above blocks the player via radial collision
const MI_DOOR_W = 2.4;
const MI_DOOR_H = 2.6;
const MI_AMBIENT = 0.34;          // baked lighting constants

const _miRay = new THREE.Raycaster();
_miRay.firstHitOnly = true;
const _miVA = new THREE.Vector3(), _miVB = new THREE.Vector3();
const _miUP = new THREE.Vector3(0, 1, 0);
const _miSun = new THREE.Vector3(0.42, 0.80, -0.43).normalize();

function miRng(seed) {
    let s = (seed >>> 0) || 1;
    return function () {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
    };
}

function miCast(ox, oy, oz, dx, dy, dz, far) {
    _miVA.set(dx, dy, dz).normalize();
    _miRay.set(_miVB.set(ox, oy, oz), _miVA);
    _miRay.near = 0;
    _miRay.far = far;
    const hits = _miRay.intersectObjects(collidableObjects, false);
    return hits.length ? hits[0] : null;
}

/* ---------------------------------------------------------------------------
   Geometry assembly with baked lighting.

   Each oriented box is turned into world-space vertices; every vertex then gets
   a colour from base colour * (ambient + wrapped sun + nearby ceiling lamps).
   The merged mesh uses MeshBasicMaterial, so rooms stay readable in a building
   whose roof blocks the map's directional light, at zero per-frame cost.
   --------------------------------------------------------------------------- */
function miMergeBoxes(entries, lampsByStorey) {
    const FLOATS = 108;                       // 36 non-indexed verts * xyz
    const n = entries.length;
    const pos = new Float32Array(n * FLOATS);
    const nrm = new Float32Array(n * FLOATS);
    const col = new Float32Array(n * FLOATS);
    const base = new THREE.Color();
    const mtx = new THREE.Matrix4();
    let o = 0;
    for (let i = 0; i < n; i++) {
        const e = entries[i];
        const g = new THREE.BoxGeometry(e.s[0], e.s[1], e.s[2]);
        mtx.makeRotationY(e.r || 0);
        mtx.setPosition(e.p[0], e.p[1], e.p[2]);
        g.applyMatrix4(mtx);
        const ng = g.toNonIndexed();
        g.dispose();
        const gp = ng.attributes.position.array;
        const gn = ng.attributes.normal.array;
        pos.set(gp, o);
        nrm.set(gn, o);
        base.setHex(e.c === undefined ? 0xffffff : e.c);
        const lamps = (lampsByStorey && e.sk !== undefined) ? lampsByStorey[e.sk] : null;
        for (let k = 0; k < FLOATS; k += 3) {
            const px = gp[k], py = gp[k + 1], pz = gp[k + 2];
            const nx = gn[k], ny = gn[k + 1], nz = gn[k + 2];
            // directional term: wrapped lambert so back faces are not pitch black
            const ndl = nx * _miSun.x + ny * _miSun.y + nz * _miSun.z;
            let l = MI_AMBIENT + 0.34 * (0.55 + 0.45 * ndl);
            // ceiling lamps
            if (lamps) {
                for (let q = 0; q < lamps.length; q++) {
                    const lp = lamps[q];
                    const dx = lp[0] - px, dy = lp[1] - py, dz = lp[2] - pz;
                    const d2 = dx * dx + dy * dy + dz * dz;
                    if (d2 > 260) continue;
                    const inv = 1 / Math.sqrt(d2 + 1e-4);
                    const nl = Math.abs(nx * dx * inv + ny * dy * inv + nz * dz * inv);
                    l += 0.46 * (0.30 + 0.70 * nl) / (1 + d2 * 0.055);
                }
            }
            if (l > 1.12) l = 1.12;
            col[o + k] = base.r * l;
            col[o + k + 1] = base.g * l;
            col[o + k + 2] = base.b * l;
        }
        o += FLOATS;
        ng.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.computeBoundingBox();
    out.computeBoundingSphere();
    return out;
}

function miAddSolid(name, geometry) {
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    mat.name = 'mi_interior';
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.name = name;
    mesh.userData = { materialType: 'concrete', miInterior: true };
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    if (!customMapInteriorGroup) {
        customMapInteriorGroup = new THREE.Group();
        customMapInteriorGroup.name = 'MetropolisInteriors';
        scene.add(customMapInteriorGroup);
    }
    customMapInteriorGroup.add(mesh);
    collidableObjects.push(mesh);
    if (typeof MeshBVHLib !== 'undefined') {
        try { geometry.computeBoundsTree({ maxLeafTris: 10 }); } catch (err) { }
    }
    return mesh;
}

function miClearInteriors() {
    if (!customMapInteriorGroup) return;
    scene.remove(customMapInteriorGroup);
    customMapInteriorGroup.traverse(o => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) o.material.dispose();
    });
    customMapInteriorGroup = null;
}

/* --------------------------------------------------------------------------
   Doorway carving
   -------------------------------------------------------------------------- */
function miSplitHalfPlane(poly, nx, ny, c) {
    const inside = [], outside = [];
    const n = poly.length;
    if (n === 0) return [inside, outside];
    for (let i = 0; i < n; i++) {
        const a = poly[i], b = poly[(i + 1) % n];
        const da = nx * a[0] + ny * a[1] - c;
        const db = nx * b[0] + ny * b[1] - c;
        if (da <= 0) inside.push(a);
        if (da >= 0) outside.push(a);
        if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
            const t = da / (da - db);
            const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            inside.push(p); outside.push(p);
        }
    }
    return [inside, outside];
}

/* Cut an axis aligned opening out of a wall mesh.
   centre  world point at the middle of the opening, on the wall plane
   normal  horizontal outward normal of the wall
   hw, hh  half width (along the wall) and half height (vertical) */
function miCarveOpening(mesh, centre, normal, hw, hh) {
    if (!mesh || !mesh.geometry) return false;
    const src = mesh.geometry;
    const geo = src.clone();             // the source geometry can be shared
    const posAttr = geo.attributes.position;
    if (!posAttr) { geo.dispose(); return false; }
    const idx = geo.index;
    const triCount = idx ? idx.count / 3 : posAttr.count / 3;
    const world = mesh.matrixWorld;
    const invWorld = new THREE.Matrix4().copy(world).invert();

    const uAxis = new THREE.Vector3().crossVectors(_miUP, normal).normalize();
    if (!isFinite(uAxis.x) || uAxis.lengthSq() < 1e-6) uAxis.set(1, 0, 0);
    // normals are computed in world space and must be brought back to local space
    const nrmMat = new THREE.Matrix3().getNormalMatrix(invWorld);
    const lNrm = new THREE.Vector3();
    const toLocalNormal = (nv) => lNrm.copy(nv).applyMatrix3(nrmMat).normalize();
    const halfPlanes = [[1, 0, hw], [-1, 0, hw], [0, 1, hh], [0, -1, hh]];

    const keptPos = [], keptNrm = [];
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
    // Kept triangles must go back into the geometry in LOCAL space; only the
    // classification maths runs in world space. Mixing the two silently corrupts
    // every untouched triangle as soon as the map root carries a transform.
    const la = new THREE.Vector3(), lb = new THREE.Vector3(), lc = new THREE.Vector3();
    const p = new THREE.Vector3();
    const nrm = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    let changed = false;

    const toLocal = (u, v) => {
        p.set(centre.x + uAxis.x * u, centre.y + v, centre.z + uAxis.z * u);
        p.applyMatrix4(invWorld);
        return [p.x, p.y, p.z];
    };
    const emit = (u0, v0, u1, v1, u2, v2, nv) => {
        const A = toLocal(u0, v0), B = toLocal(u1, v1), C = toLocal(u2, v2);
        keptPos.push(A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2]);
        const ln = toLocalNormal(nv);
        keptNrm.push(ln.x, ln.y, ln.z, ln.x, ln.y, ln.z, ln.x, ln.y, ln.z);
    };
    const keepTri = (qa, qb, qc, nv) => {
        // world -> local: undo the mesh's world matrix before storing
        la.copy(qa).applyMatrix4(invWorld);
        lb.copy(qb).applyMatrix4(invWorld);
        lc.copy(qc).applyMatrix4(invWorld);
        keptPos.push(la.x, la.y, la.z, lb.x, lb.y, lb.z, lc.x, lc.y, lc.z);
        const ln = toLocalNormal(nv);
        keptNrm.push(ln.x, ln.y, ln.z, ln.x, ln.y, ln.z, ln.x, ln.y, ln.z);
    };
    const to2 = (q) => [
        (q.x - centre.x) * uAxis.x + (q.z - centre.z) * uAxis.z,
        q.y - centre.y
    ];

    for (let t = 0; t < triCount; t++) {
        const ia = idx ? idx.getX(t * 3) : t * 3;
        const ib = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
        const ic = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        a.fromBufferAttribute(posAttr, ia).applyMatrix4(world);
        b.fromBufferAttribute(posAttr, ib).applyMatrix4(world);
        c.fromBufferAttribute(posAttr, ic).applyMatrix4(world);
        e1.subVectors(b, a); e2.subVectors(c, a);
        nrm.crossVectors(e1, e2).normalize();

        const da = (a.x - centre.x) * normal.x + (a.z - centre.z) * normal.z;
        const db = (b.x - centre.x) * normal.x + (b.z - centre.z) * normal.z;
        const dc = (c.x - centre.x) * normal.x + (c.z - centre.z) * normal.z;
        if (Math.abs(da) > 1.5 || Math.abs(db) > 1.5 || Math.abs(dc) > 1.5) { keepTri(a, b, c, nrm); continue; }

        let poly = [to2(a), to2(b), to2(c)];
        const us = [poly[0][0], poly[1][0], poly[2][0]];
        const vs = [poly[0][1], poly[1][1], poly[2][1]];
        if (Math.max(us[0], us[1], us[2]) < -hw || Math.min(us[0], us[1], us[2]) > hw ||
            Math.max(vs[0], vs[1], vs[2]) < -hh || Math.min(vs[0], vs[1], vs[2]) > hh) {
            keepTri(a, b, c, nrm); continue;
        }
        changed = true;
        for (let h = 0; h < 4; h++) {
            const split = miSplitHalfPlane(poly, halfPlanes[h][0], halfPlanes[h][1], halfPlanes[h][2]);
            const outside = split[1];
            for (let k = 1; k + 1 < outside.length; k++) {
                emit(outside[0][0], outside[0][1], outside[k][0], outside[k][1], outside[k + 1][0], outside[k + 1][1], nrm);
            }
            poly = split[0];
            if (poly.length < 3) break;
        }
        // whatever is left is inside the opening and is dropped
    }

    if (!changed) { geo.dispose(); return false; }
    const newGeo = new THREE.BufferGeometry();
    newGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(keptPos), 3));
    newGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(keptNrm), 3));
    newGeo.computeBoundingBox();
    newGeo.computeBoundingSphere();
    mesh.geometry = newGeo;
    if (typeof MeshBVHLib !== 'undefined') {
        try { newGeo.computeBoundsTree({ maxLeafTris: 10 }); } catch (err) { }
    }
    mesh.updateMatrixWorld(true);
    geo.dispose();
    return true;
}

/* --------------------------------------------------------------------------
   Furniture. Each generator returns boxes in local space: origin on the floor,
   +Z is the piece's "front", +X its width.
   -------------------------------------------------------------------------- */
const MI_WOOD = 0x9a6b3f, MI_WOOD_D = 0x6b4522, MI_METAL = 0xa8b4c2, MI_CLOTH = 0x6b7c93;
const MI_CLOTH2 = 0x9b2c2c, MI_CLOTH3 = 0x2f5aa8, MI_STONE = 0xb0b6bd, MI_DARK = 0x3b4654;

function miFurniture(type) {
    const b = [];
    const add = (w, h, d, x, y, z, c) => b.push({ s: [w, h, d], p: [x, y, z], c: c });
    switch (type) {
        case 'table':
            add(1.50, 0.09, 0.85, 0, 0.72, 0, MI_WOOD);
            for (const sx of [-0.62, 0.62]) for (const sz of [-0.32, 0.32]) add(0.09, 0.72, 0.09, sx, 0.36, sz, MI_WOOD_D);
            break;
        case 'chair':
            add(0.46, 0.07, 0.46, 0, 0.45, 0, MI_WOOD);
            add(0.46, 0.52, 0.07, 0, 0.72, -0.20, MI_WOOD);
            for (const sx of [-0.18, 0.18]) for (const sz of [-0.18, 0.18]) add(0.06, 0.45, 0.06, sx, 0.225, sz, MI_WOOD_D);
            break;
        case 'desk':
            add(1.80, 0.08, 0.75, 0, 0.74, 0, MI_WOOD_D);
            add(0.08, 0.74, 0.70, -0.84, 0.37, 0, MI_STONE);
            add(0.08, 0.74, 0.70, 0.84, 0.37, 0, MI_STONE);
            add(0.50, 0.32, 0.05, -0.35, 0.95, -0.05, MI_DARK);
            add(0.16, 0.12, 0.16, -0.35, 0.80, -0.02, MI_METAL);
            break;
        case 'bed':
            add(1.10, 0.28, 2.05, 0, 0.14, 0, MI_WOOD_D);
            add(1.02, 0.22, 1.95, 0, 0.39, 0, MI_CLOTH);
            add(0.80, 0.16, 0.34, 0, 0.55, -0.72, 0xe9eef5);
            add(1.06, 0.05, 1.10, 0, 0.52, 0.34, MI_CLOTH3);
            break;
        case 'shelf':
            for (const sx of [-0.45, 0.45]) add(0.06, 1.70, 0.85, sx, 0.85, 0, MI_WOOD_D);
            for (const sy of [0.20, 0.62, 1.04, 1.46]) add(0.90, 0.05, 0.85, 0, sy, 0, MI_WOOD);
            break;
        case 'crate':
            add(0.80, 0.80, 0.80, 0, 0.40, 0, MI_WOOD);
            add(0.84, 0.06, 0.84, 0, 0.42, 0, MI_WOOD_D);
            break;
        case 'locker':
            add(0.92, 1.90, 0.52, 0, 0.95, 0, MI_METAL);
            add(0.03, 1.80, 0.02, 0, 0.95, 0.27, MI_DARK);
            break;
        case 'counter':
            add(2.20, 0.92, 0.70, 0, 0.46, 0, MI_STONE);
            add(2.28, 0.06, 0.78, 0, 0.95, 0, MI_DARK);
            break;
        case 'bench':
            add(1.70, 0.08, 0.50, 0, 0.46, 0, MI_WOOD);
            add(1.70, 0.42, 0.08, 0, 0.70, -0.22, MI_WOOD);
            for (const sx of [-0.72, 0.72]) add(0.08, 0.46, 0.46, sx, 0.23, 0, MI_METAL);
            break;
        case 'plant':
            add(0.44, 0.42, 0.44, 0, 0.21, 0, 0xb45309);
            add(0.62, 0.62, 0.62, 0, 0.72, 0, 0x1c8a45);
            add(0.40, 0.40, 0.40, 0, 1.16, 0, 0x156b34);
            break;
        case 'cabinet':
            add(1.00, 1.20, 0.50, 0, 0.60, 0, MI_WOOD_D);
            add(0.96, 0.02, 0.03, 0, 0.62, 0.26, MI_DARK);
            break;
        case 'barrel':
            add(0.58, 0.86, 0.58, 0, 0.43, 0, 0x8a3412);
            add(0.62, 0.06, 0.62, 0, 0.30, 0, MI_DARK);
            add(0.62, 0.06, 0.62, 0, 0.62, 0, MI_DARK);
            break;
        case 'couch':
            add(2.00, 0.42, 0.85, 0, 0.21, 0, MI_CLOTH2);
            add(2.00, 0.50, 0.20, 0, 0.66, -0.33, MI_CLOTH2);
            for (const sx of [-0.92, 0.92]) add(0.18, 0.30, 0.85, sx, 0.57, 0, MI_CLOTH);
            break;
        case 'tv':
            add(1.10, 0.06, 0.45, 0, 0.42, 0, MI_WOOD_D);
            add(0.06, 0.40, 0.30, 0, 0.20, 0, MI_DARK);
            add(1.20, 0.68, 0.08, 0, 1.05, 0, 0x1b2230);
            break;
        case 'pallets':
            add(1.10, 0.14, 1.10, 0, 0.07, 0, MI_WOOD);
            add(1.10, 0.14, 1.10, 0, 0.21, 0, MI_WOOD_D);
            break;
    }
    return b;
}

const MI_FURNITURE_TYPES = ['table', 'chair', 'chair', 'desk', 'bed', 'shelf', 'crate', 'crate',
    'locker', 'counter', 'bench', 'plant', 'cabinet', 'barrel', 'couch', 'tv', 'pallets'];

/* --------------------------------------------------------------------------
   Layout + build
   -------------------------------------------------------------------------- */

/* Outward normal and along-wall axis for a named side. */
function miSideVectors(side) {
    switch (side) {
        case 'x-': return { outward: new THREE.Vector3(-1, 0, 0), along: 'z' };
        case 'x+': return { outward: new THREE.Vector3(1, 0, 0), along: 'z' };
        case 'z-': return { outward: new THREE.Vector3(0, 0, -1), along: 'x' };
        default: return { outward: new THREE.Vector3(0, 0, 1), along: 'x' };
    }
}


/* Build one building's interior. Returns a summary object for validation. */
function buildBuildingInterior(spec) {
    const B = spec.bounds;
    const floorY = spec.floorY;
    const storeys = spec.storeys | 0;              // upper floors above the ground floor
    const streetY = spec.streetY;
    // Risers per half flight. MI_RISE is a ceiling, so use the largest count that stays under it.
    const N = Math.max(1, Math.floor(MI_STOREY / 2 / MI_RISE));
    const rise = (MI_STOREY / 2) / N;
    const tread = MI_TREAD;
    const flightLen = N * tread;

    const W = B.x1 - B.x0;
    const D = B.z1 - B.z0;

    // Stair core hugs one side wall and runs along Z with a switchback.
    const stairW = spec.stairW || 1.9;
    const coreW = stairW * 2 + 0.32;
    const coreX = (spec.stairSide === 'x+') ? B.x1 - coreW / 2 - 0.22 : B.x0 + coreW / 2 + 0.22;
    const laneW = (coreW - 0.32) / 2;
    const laneAx = coreX - (laneW + 0.32) / 2;
    const laneBx = coreX + (laneW + 0.32) / 2;
    const ZA0 = B.z0 + 1.60;                 // foot of flight A (clear of the end wall)
    const ZB0 = ZA0 + flightLen;             // landing
    const landingD = 1.15;
    const ZB1 = ZB0 + landingD;
    const holeX0 = coreX - coreW / 2;
    const holeX1 = coreX + coreW / 2;
    const holeZ0 = ZA0 - 0.25;
    const holeZ1 = ZB1 + 0.25;

    /* The tower shell is not a plain box: it steps and tapers with height, so a
       single fixed rectangle would leave the shell poking through the interior.
       Probe the real inner faces at every storey and clamp that storey's room to
       them. Falls back to the nominal bounds where the shell is not hit. */
    const cx0 = (B.x0 + B.x1) / 2, cz0 = (B.z0 + B.z1) / 2;
    const probeStorey = (yy) => {
        const out = { x0: B.x0, x1: B.x1, z0: B.z0, z1: B.z1 };
        const margin = 0.22;
        const hwd = miCast(cx0, yy, cz0, -1, 0, 0, Math.abs(cx0 - B.x0) + 3);
        const hed = miCast(cx0, yy, cz0,  1, 0, 0, Math.abs(B.x1 - cx0) + 3);
        const hsd = miCast(cx0, yy, cz0, 0, 0, -1, Math.abs(cz0 - B.z0) + 3);
        const hnd = miCast(cx0, yy, cz0, 0, 0,  1, Math.abs(B.z1 - cz0) + 3);
        if (hwd) out.x0 = Math.max(B.x0, hwd.point.x + margin);
        if (hed) out.x1 = Math.min(B.x1, hed.point.x - margin);
        if (hsd) out.z0 = Math.max(B.z0, hsd.point.z + margin);
        if (hnd) out.z1 = Math.min(B.z1, hnd.point.z - margin);
        // never shrink below a usable room
        if (out.x1 - out.x0 < coreW + 2.2) { out.x0 = B.x0; out.x1 = B.x1; }
        if (out.z1 - out.z0 < flightLen + landingD + 3.0) { out.z0 = B.z0; out.z1 = B.z1; }
        return out;
    };

    const entries = [];
    const lampsByStorey = [];
    const summary = {
        name: spec.name, bounds: B, floors: [], stairs: [], doors: [],
        furniture: 0, riserH: +rise.toFixed(3), risersPerFlight: N,
        tread: tread, ceilingH: MI_STOREY
    };
    const E = (s, p, c, r, sk) => entries.push({ s: s, p: p, c: c, r: r, sk: sk });

    // Palette tuned to the map's own pale concrete / dark trim look.
    const C_FLOOR = 0xc3bdaf;
    const C_FLOOR2 = 0xaea89a;
    const C_STAIR = 0xa39c8e;
    const C_RAIL = 0x6f7885;
    const C_TRIM = 0x9d968a;
    const C_CEIL = 0x8e887c;
    const C_LAMP = 0xfff4d6;
    const C_NOSE = 0x5b5346;

    // ---- door openings -----------------------------------------------------
    // Each doorway is cut out of the wall liner and given a frame; the actual map
    // shell is opened separately by miCarveDoorway().
    let doorReserves = [];

    // ---- storeys -----------------------------------------------------------
    for (let k = 0; k <= storeys; k++) {
        const y = floorY + k * MI_STOREY;
        summary.floors.push(+y.toFixed(2));
        lampsByStorey.push([]);

        const isTop = (k === storeys);
        const lh = MI_STOREY - MI_SLAB_T;         // clear height under the next slab
        const lyc = y + lh / 2;
        // Room box for THIS storey, clamped to the shell's real inner faces. The
        // ground floor keeps the nominal box because the map's own partitions would
        // otherwise be mistaken for the shell.
        let RB = probeStorey(y + Math.min(1.7, lh * 0.5));
        if (k === 0) RB = { x0: B.x0, x1: B.x1, z0: B.z0, z1: B.z1 };
        const RW = RB.x1 - RB.x0, RD = RB.z1 - RB.z0;

        // ---- floor slab (storey above the ground floor) ----
        if (k >= 1) {
            const sl = y - MI_SLAB_T / 2;
            const zc = (RB.z0 + RB.z1) / 2;
            // west strip
            const wx1 = Math.max(RB.x0, holeX0);
            if (wx1 > RB.x0 + 0.001) E([wx1 - RB.x0, MI_SLAB_T, RD], [(RB.x0 + wx1) / 2, sl, zc], C_FLOOR2, 0, k);
            // east strip
            const ex0 = Math.min(RB.x1, holeX1);
            if (RB.x1 > ex0 + 0.001) E([RB.x1 - ex0, MI_SLAB_T, RD], [(ex0 + RB.x1) / 2, sl, zc], C_FLOOR2, 0, k);
            // middle strips north / south of the stairwell hole
            const mx0 = Math.max(RB.x0, holeX0), mx1 = Math.min(RB.x1, holeX1);
            if (mx1 > mx0 + 0.001) {
                if (holeZ0 > RB.z0 + 0.001) E([mx1 - mx0, MI_SLAB_T, holeZ0 - RB.z0], [(mx0 + mx1) / 2, sl, (RB.z0 + holeZ0) / 2], C_FLOOR2, 0, k);
                if (RB.z1 > holeZ1 + 0.001) E([mx1 - mx0, MI_SLAB_T, RB.z1 - holeZ1], [(mx0 + mx1) / 2, sl, (holeZ1 + RB.z1) / 2], C_FLOOR2, 0, k);
            }
        } else {
            // The map ships the ground slab in its own bright material; lay our own
            // floor finish over it so every storey reads the same.
            E([RW, 0.05, RD], [(RB.x0 + RB.x1) / 2, floorY + 0.025, (RB.z0 + RB.z1) / 2], C_FLOOR, 0, k);
        }

        // ---- wall liners ----
        // Thin panels just inside the shell so the room reads as finished and the
        // player cannot clip into the huge angular shell triangles.
        const lt = 0.14;
        const doorOnThisWall = (side) => spec.door && spec.door.side === side && k === 0;
        const wl = (side, thickness, wspan) => {
            // build a wall liner, omitting the doorway if it belongs to this wall
            if (!doorOnThisWall(side)) {
                if (wspan === 'z') {
                    E([thickness, lh, RD], [side === 'x-' ? RB.x0 + thickness / 2 : RB.x1 - thickness / 2, lyc, (RB.z0 + RB.z1) / 2], C_TRIM, 0, k);
                } else {
                    E([RW, lh, thickness], [(RB.x0 + RB.x1) / 2, lyc, side === 'z-' ? RB.z0 + thickness / 2 : RB.z1 - thickness / 2], C_TRIM, 0, k);
                }
                return;
            }
            // doorway: split the liner into left / right / lintel segments
            const d = spec.door;
            const hw = MI_DOOR_W / 2;
            const dh = MI_DOOR_H;
            if (wspan === 'z') {
                const x = side === 'x-' ? RB.x0 + thickness / 2 : RB.x1 - thickness / 2;
                const zc = d.centre[1];
                const a0 = RB.z0, a1 = zc - hw;
                const b0 = zc + hw, b1 = RB.z1;
                if (a1 > a0 + 0.001) E([thickness, lh, a1 - a0], [x, lyc, (a0 + a1) / 2], C_TRIM, 0, k);
                if (b1 > b0 + 0.001) E([thickness, lh, b1 - b0], [x, lyc, (b0 + b1) / 2], C_TRIM, 0, k);
                if (lh > dh) E([thickness, lh - dh, MI_DOOR_W], [x, y + dh + (lh - dh) / 2, zc], C_TRIM, 0, k);
            } else {
                const z = side === 'z-' ? RB.z0 + thickness / 2 : RB.z1 - thickness / 2;
                const xc = d.centre[0];
                const a0 = RB.x0, a1 = xc - hw;
                const b0 = xc + hw, b1 = RB.x1;
                if (a1 > a0 + 0.001) E([a1 - a0, lh, thickness], [(a0 + a1) / 2, lyc, z], C_TRIM, 0, k);
                if (b1 > b0 + 0.001) E([b1 - b0, lh, thickness], [(b0 + b1) / 2, lyc, z], C_TRIM, 0, k);
                if (lh > dh) E([MI_DOOR_W, lh - dh, thickness], [xc, y + dh + (lh - dh) / 2, z], C_TRIM, 0, k);
            }
        };
        wl('x-', lt, 'z');
        wl('x+', lt, 'z');
        wl('z-', lt, 'x');
        wl('z+', lt, 'x');

        // ---- ceiling panels + lamps ----
        if (!isTop) {
            const cy = y + MI_STOREY - MI_SLAB_T / 2;
            // a recessed light per bay keeps the room evenly lit
            const nx = Math.max(1, Math.floor(RW / 6)), nz = Math.max(1, Math.floor(RD / 6));
            for (let i = 0; i < nx; i++) {
                for (let j = 0; j < nz; j++) {
                    const lx = RB.x0 + RW * (i + 0.5) / nx;
                    const lz = RB.z0 + RD * (j + 0.5) / nz;
                    E([1.30, 0.10, 0.55], [lx, cy - 0.05, lz], C_LAMP, 0, k);
                    lampsByStorey[k].push([lx, cy - 0.55, lz]);
                }
            }
            // crown moulding around the ceiling edge
            E([RW, 0.12, 0.12], [(RB.x0 + RB.x1) / 2, cy - 0.10, RB.z0 + lt + 0.06], C_CEIL, 0, k);
            E([RW, 0.12, 0.12], [(RB.x0 + RB.x1) / 2, cy - 0.10, RB.z1 - lt - 0.06], C_CEIL, 0, k);
        } else {
            // top storey needs its own ceiling so the void above is closed off
            E([RW, MI_SLAB_T, RD], [(RB.x0 + RB.x1) / 2, y + MI_STOREY - MI_SLAB_T / 2, (RB.z0 + RB.z1) / 2], C_CEIL, 0, k);
            const nx = Math.max(1, Math.floor(RW / 6)), nz = Math.max(1, Math.floor(RD / 6));
            for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
                const lx = RB.x0 + RW * (i + 0.5) / nx, lz = RB.z0 + RD * (j + 0.5) / nz;
                E([1.30, 0.10, 0.55], [lx, y + MI_STOREY - MI_SLAB_T - 0.05, lz], C_LAMP, 0, k);
                lampsByStorey[k].push([lx, y + MI_STOREY - MI_SLAB_T - 0.55, lz]);
            }
        }

        // ---- staircase for this storey (climbs into storey k+1) ----
        if (k < storeys) {
            const baseY = y;
            // flight A climbs +Z along lane A
            for (let i = 0; i < N; i++) {
                const top = baseY + (i + 1) * rise;
                const zc = ZA0 + i * tread + tread / 2;
                E([laneW, top - baseY, tread + 0.01], [laneAx, baseY + (top - baseY) / 2, zc], C_STAIR, 0, k);
                // contrasting nosing so each step reads clearly
                E([laneW, 0.035, 0.055], [laneAx, top - 0.02, zc + tread / 2 - 0.03], C_NOSE, 0, k);
            }
            // landing
            const landingY = baseY + N * rise;
            E([coreW - 0.32, 0.16, landingD], [coreX, landingY - 0.08, ZB0 + landingD / 2], C_STAIR, 0, k);
            // flight B climbs -Z along lane B
            for (let i = 0; i < N; i++) {
                const top = landingY + (i + 1) * rise;
                const zc = ZB0 - i * tread - tread / 2;
                E([laneW, top - landingY, tread + 0.01], [laneBx, landingY + (top - landingY) / 2, zc], C_STAIR, 0, k);
                E([laneW, 0.035, 0.055], [laneBx, top - 0.02, zc - tread / 2 + 0.03], C_NOSE, 0, k);
            }
            // Inner guard rail between the two lanes. It must stop short of the
            // landing, otherwise it walls the player off from flight B.
            const railLen = flightLen - 0.45;
            if (railLen > 0.3) {
                E([0.10, 1.00, railLen], [coreX, baseY + 0.55 + MI_STOREY * 0.25, ZA0 + railLen / 2], C_RAIL, 0, k);
            }
            // open well on the far side: no rail needed where the landing is
            summary.stairs.push({
                storey: k, from: +baseY.toFixed(2), to: +(baseY + MI_STOREY).toFixed(2),
                risers: N * 2, riserH: +rise.toFixed(3),
                foot: [+laneAx.toFixed(2), +baseY.toFixed(2), +ZA0.toFixed(2)],
                top: [+laneBx.toFixed(2), +(baseY + MI_STOREY).toFixed(2), +(ZB0 - (N - 1) * tread).toFixed(2)]
            });
        }
    }

    // ---- furniture ---------------------------------------------------------
    const rng = miRng(spec.seed || 1234);
    const stairReserve = { x0: holeX0 - 1.0, x1: holeX1 + 1.0, z0: holeZ0 - 1.4, z1: holeZ1 + 1.4 };
    /* Reserve a clear corridor from the doorway into the room, not just a box
       around the door. Without the inward run, large room-scaled furniture gets
       placed right in front of the entrance and you walk into a table on the way
       in. */
    let doorReserve = null;
    if (spec.door) {
        const sv = miSideVectors(spec.door.side);
        const dcx = spec.door.centre[0], dcz = spec.door.centre[1];
        const inx = -sv.outward.x, inz = -sv.outward.z;   // pointing into the room
        const halfAcross = 2.6, runIn = 5.0;
        const x0 = Math.min(dcx - halfAcross, dcx + inx * runIn - halfAcross);
        const x1 = Math.max(dcx + halfAcross, dcx + inx * runIn + halfAcross);
        const z0 = Math.min(dcz - halfAcross, dcz + inz * runIn - halfAcross);
        const z1 = Math.max(dcz + halfAcross, dcz + inz * runIn + halfAcross);
        doorReserve = { x0: x0, x1: x1, z0: z0, z1: z1 };
    }

    for (let k = 0; k <= storeys; k++) {
        const y = floorY + k * MI_STOREY;
        // furniture must respect the same per-storey shell box as the room
        let FB = probeStorey(y + Math.min(1.7, MI_STOREY * 0.5));
        if (k === 0) FB = { x0: B.x0, x1: B.x1, z0: B.z0, z1: B.z1 };
        const FW = FB.x1 - FB.x0, FD = FB.z1 - FB.z0;
        /* Furniture is sized to the BUILDING, not to the player. A human-scale
           chair in a 20 x 19 m hall reads as a toy, so the pieces are scaled from
           the room itself:

             heightTerm - furniture should grow with the storey's headroom, so a
                          tall storey gets taller pieces (clearH / 2.75 m, ie. the
                          ratio against a normal residential ceiling)
             areaTerm   - a much wider floor also justifies larger furniture, but
                          only mildly, so a hall is not filled with giant sofas

           The result is then capped so the tallest piece still fits under the
           doorway head. Without that cap the biggest lockers end up taller than
           the door you walk in through, which looks wrong even though it fits
           under the ceiling. */
        const roomArea = FW * FD;
        const clearH = MI_STOREY - MI_SLAB_T;
        const TALLEST_PIECE = 1.90;                       // the locker
        const heightTerm = clearH / 2.75;
        const areaTerm = Math.min(1.35, Math.max(0.85, Math.sqrt(roomArea / 28)));
        const doorCap = (MI_DOOR_H * 0.92) / TALLEST_PIECE;
        const fScale = Math.max(0.75, Math.min(2.2, Math.min(heightTerm * areaTerm * 0.88, doorCap)));
        const placed = [];
        const inRoom = (cx, cz, hw, hd) => {
            const m = 0.30 + 0.25 * fScale;
            if (cx - hw < FB.x0 + m || cx + hw > FB.x1 - m) return false;
            if (cz - hd < FB.z0 + m || cz + hd > FB.z1 - m) return false;
            const r = { x0: cx - hw, x1: cx + hw, z0: cz - hd, z1: cz + hd };
            const ov = (a) => !(r.x1 < a.x0 || r.x0 > a.x1 || r.z1 < a.z0 || r.z0 > a.z1);
            if (ov(stairReserve)) return false;
            if (doorReserve && ov(doorReserve)) return false;
            for (let i = 0; i < placed.length; i++) if (ov(placed[i])) return false;
            return true;
        };
        // Piece count follows the floor area at a comfortable density: enough to
        // read as a furnished floor, not so many that you cannot walk through it.
        // Piece count follows the floor area at a comfortable density: roughly one
        // piece per 10 m^2, which reads as a furnished floor while still leaving
        // lanes to walk through.
        const want = Math.max(6, Math.min(60, Math.round(roomArea / 10)));
        let put = 0;
        for (let attempt = 0; attempt < 90 + want * 30 && put < want; attempt++) {
            const type = MI_FURNITURE_TYPES[Math.floor(rng() * MI_FURNITURE_TYPES.length)];
            const raw = miFurniture(type);
            if (!raw.length) continue;
            // apply the room-derived scale once, here
            const local = raw.map(q => ({
                s: [q.s[0] * fScale, q.s[1] * fScale, q.s[2] * fScale],
                p: [q.p[0] * fScale, q.p[1] * fScale, q.p[2] * fScale],
                c: q.c
            }));
            const rotY = [0, Math.PI / 2, Math.PI, -Math.PI / 2][Math.floor(rng() * 4)];
            const c = Math.cos(rotY), s = Math.sin(rotY);
            let hw = 0, hd = 0;
            for (let i = 0; i < local.length; i++) {
                const q = local[i];
                const ex = Math.abs(q.s[0] * c) + Math.abs(q.s[2] * s);
                const ez = Math.abs(q.s[0] * s) + Math.abs(q.s[2] * c);
                hw = Math.max(hw, Math.abs(q.p[0]) + ex / 2);
                hd = Math.max(hd, Math.abs(q.p[2]) + ez / 2);
            }
            // keep furniture clear of the walls by a scaled gap
            const gap = 0.18 + 0.16 * fScale;
            let cx, cz;
            if (rng() < 0.62) {
                // push against a wall
                const wall = Math.floor(rng() * 4);
                if (wall === 0) { cx = FB.x0 + hw + gap; cz = FB.z0 + hd + gap + rng() * Math.max(0.1, FD - 2 * hd - 2 * gap); }
                else if (wall === 1) { cx = FB.x1 - hw - gap; cz = FB.z0 + hd + gap + rng() * Math.max(0.1, FD - 2 * hd - 2 * gap); }
                else if (wall === 2) { cz = FB.z0 + hd + gap; cx = FB.x0 + hw + gap + rng() * Math.max(0.1, FW - 2 * hw - 2 * gap); }
                else { cz = FB.z1 - hd - gap; cx = FB.x0 + hw + gap + rng() * Math.max(0.1, FW - 2 * hw - 2 * gap); }
            } else {
                // free standing: stay inside THIS storey's shell, not the nominal one
                cx = FB.x0 + 0.5 + rng() * Math.max(0.1, FW - 1.0);
                cz = FB.z0 + 0.5 + rng() * Math.max(0.1, FD - 1.0);
            }
            if (!inRoom(cx, cz, hw, hd)) continue;
            let pieceMaxY = 0, pieceMinY = 1e9;
            for (let i = 0; i < local.length; i++) {
                const q = local[i];
                const wx = cx + q.p[0] * c - q.p[2] * s;
                const wz = cz + q.p[0] * s + q.p[2] * c;
                E(q.s, [wx, y + q.p[1], wz], q.c, rotY, k);
                const topY = y + q.p[1] + q.s[1] / 2;
                const botY = y + q.p[1] - q.s[1] / 2;
                if (topY > pieceMaxY) pieceMaxY = topY;
                if (botY < pieceMinY) pieceMinY = botY;
            }
            // record real placed extents so the build can be validated exactly
            const ext = summary.furnitureExt || (summary.furnitureExt = []);
            const e = ext[k] || (ext[k] = { maxY: -1e9, minY: 1e9, widest: 0, tallest: 0 });
            if (pieceMaxY > e.maxY) e.maxY = pieceMaxY;
            if (pieceMinY < e.minY) e.minY = pieceMinY;
            if (pieceMaxY - pieceMinY > e.tallest) e.tallest = pieceMaxY - pieceMinY;
            const spanW = Math.max(hw, hd) * 2;
            if (spanW > e.widest) e.widest = spanW;
            placed.push({ x0: cx - hw, x1: cx + hw, z0: cz - hd, z1: cz + hd });
            put++;                       // count real placements, not attempts
            summary.furniture++;
            (summary.floorItems || (summary.floorItems = []))[k] = (summary.floorItems[k] || 0) + 1;
            (summary.floorScale || (summary.floorScale = []))[k] = +fScale.toFixed(2);
            (summary.floorRooms || (summary.floorRooms = []))[k] = [+FW.toFixed(1), +FD.toFixed(1)];
        }
    }

    // ---- doorway frame + stoop --------------------------------------------
    // The opening itself is carved from the map shell by the caller; here we add
    // the jamb, lintel and the steps from street level up to the raised slab.
    if (spec.door) {
        const d = spec.door;
        const sv = miSideVectors(d.side);
        const n = sv.outward;
        const cx = d.centre[0], cz = d.centre[1];
        const hw = MI_DOOR_W / 2, dh = MI_DOOR_H;
        const fr = 0.16, C_FRAME = 0x8a8377;

        if (sv.along === 'z') {
            const x = cx + n.x * 0.06;
            E([fr, dh, 0.20], [x, floorY + dh / 2, cz - hw - 0.10], C_FRAME, 0, 0);
            E([fr, dh, 0.20], [x, floorY + dh / 2, cz + hw + 0.10], C_FRAME, 0, 0);
            E([fr, 0.22, MI_DOOR_W + 0.40], [x, floorY + dh + 0.11, cz], C_FRAME, 0, 0);
        } else {
            const z = cz + n.z * 0.06;
            E([0.20, dh, fr], [cx - hw - 0.10, floorY + dh / 2, z], C_FRAME, 0, 0);
            E([0.20, dh, fr], [cx + hw + 0.10, floorY + dh / 2, z], C_FRAME, 0, 0);
            E([MI_DOOR_W + 0.40, 0.22, fr], [cx, floorY + dh + 0.11, z], C_FRAME, 0, 0);
        }

        // Stoop: shallow steps from the street up to the ground slab.
        const drop = floorY - streetY;
        if (drop > 0.04) {
            const steps = Math.max(1, Math.ceil(drop / 0.26));
            const sh = drop / steps;
            for (let i = 0; i < steps; i++) {
                const yTop = streetY + (i + 1) * sh;
                const dist = (steps - i) * 0.38;
                const px = cx + n.x * dist, pz = cz + n.z * dist;
                if (sv.along === 'z') E([0.44, yTop - streetY, 1.50], [px, (streetY + yTop) / 2, pz], C_STAIR, 0, 0);
                else E([1.50, yTop - streetY, 0.44], [px, (streetY + yTop) / 2, pz], C_STAIR, 0, 0);
            }
            summary.stoopSteps = steps;
            summary.stoopRise = +sh.toFixed(3);
        }
        summary.door = { side: d.side, centre: [cx, cz], width: MI_DOOR_W, height: MI_DOOR_H };
    }

    const geo = miMergeBoxes(entries, lampsByStorey);
    const mesh = miAddSolid('mi:' + spec.name, geo);
    summary.mesh = mesh.name;
    summary.verts = geo.attributes.position.count;
    summary.boxes = entries.length;
    // Expose the stair-core geometry so validation tooling can drive a climb.
    window.__miGeom = {
        laneAx: laneAx, laneBx: laneBx, coreX: coreX, coreW: coreW, laneW: laneW,
        ZA0: ZA0, ZB0: ZB0, landingD: landingD, ZB1: ZB1,
        holeX0: holeX0, holeX1: holeX1, holeZ0: holeZ0, holeZ1: holeZ1,
        riserH: rise, rise: rise, tread: tread, risersPerFlight: N, storeyH: MI_STOREY
    };
    return summary;
}

/* ============================================================================
   Driver: which buildings get interiors, and where.
   Coordinates below are the probed inner wall faces of the Metropolis map
   (post-centering world space), so they are stable for this map only.
   ============================================================================ */

/* Carve a doorway through the map shell for the given side of a building. */
function miCarveDoorway(bounds, side, alongCoord, floorY) {
    // Cast from just inside the wall outward along the wall normal; the first hit
    // is the wall we want to open.
    const sv = miSideVectors(side);
    const n = sv.outward;
    const probeIn = 3.0;
    let ox, oz;
    if (sv.along === 'z') {
        ox = (side === 'x-') ? bounds.x0 + probeIn : bounds.x1 - probeIn;
        oz = alongCoord;
    } else {
        ox = alongCoord;
        oz = (side === 'z-') ? bounds.z0 + probeIn : bounds.z1 - probeIn;
    }
    const y = floorY + 1.2;
    const hit = miCast(ox, y, oz, n.x, 0, n.z, probeIn + 12);
    if (!hit) return null;

    const centre = new THREE.Vector3(
        hit.point.x + n.x * 0.01,
        floorY + MI_DOOR_H / 2,
        hit.point.z + n.z * 0.01
    );
    // The mesh may be shared; miCarveOpening clones the geometry first.
    const ok = miCarveOpening(hit.object, centre, n, MI_DOOR_W / 2, MI_DOOR_H / 2);
    return ok ? { mesh: hit.object, centre: centre, side: side, along: alongCoord } : null;
}

/* Build the Metropolis interiors. Currently one building, per the staged plan. */
function buildMapInteriors(cfg, mapBox) {
    if (!cfg || cfg.id !== 'city_2') return;

    const floorY = 0.15;
    const streetY = -0.91;              // probed street level outside the tower
    const bounds = { x0: -209.63, x1: -189.95, z0: -5.34, z1: 20.34 };

    // One doorway on the west face, roughly at the middle of the wall.
    const doorZ = 7.5;
    const carved = miCarveDoorway(bounds, 'x-', doorZ, floorY);

    // The tower is 48.19 m above its slab; keep a 3.1 m parapet of untouched
    // shell at the top and fill everything below with habitable storeys.
    const roofY = 48.19;
    const storeys = Math.max(1, Math.floor((roofY - 3.1 - floorY) / MI_STOREY) - 1);

    const summary = buildBuildingInterior({
        name: 'b118',
        floorY: floorY,
        streetY: streetY,
        bounds: bounds,
        storeys: storeys,
        stairSide: 'x-',
        seed: 20260101,
        door: carved ? { side: 'x-', centre: [carved.centre.x, carved.centre.z] } : null
    });

    window.__miSummary = summary;
    window.__miDoorway = carved ? { centre: [carved.centre.x, carved.centre.z], side: carved.side } : null;
    console.log('[mi] interior built:', JSON.stringify({
        floors: summary.floors, furniture: summary.furniture,
        verts: summary.verts, door: summary.door, stairs: summary.stairs
    }));
    return summary;
}


/* ============================================================================
   INTERACTIVE DOORS SYSTEM
   ----------------------------------------------------------------------------
   Minecraft-style interactive doors:
   - Identifies door instances from 16 bottom/top primitives across 8 wood/metal types:
     acacia, birch, crimson, dark oak, iron, jungle, oak, spruce.
   - Detects hinge axis and orientation (X-aligned or Z-aligned) via texture UVs.
   - Pressing 'E' opens or closes nearby doors with smooth 220ms swing animation.
   - Plays wood knock/creak audio or iron latch clank audio via playDoorSound.
   - Dynamically updates BufferGeometry positions and refits MeshBVH bounds tree
     so player and projectile collision updates instantly.
   ============================================================================ */

let activeDoors = [];
const doorSpatialGrid = new Map();
const DOOR_INTERACT_DISTANCE = 3.5;
const _doorCamDir = new THREE.Vector3();
const _doorCamPos = new THREE.Vector3();
const _doorRay = new THREE.Ray();
const _doorHitPt = new THREE.Vector3();

function clearDoorSystem() {
    activeDoors.forEach(d => {
        if (d.isOpen && !d.isAnimating) {
            const bPos = d.bMesh.geometry.attributes.position;
            for (let i = 0; i < d.bIndices.length; i++) {
                bPos.setXYZ(d.bIndices[i], d.origBPos[i * 3], d.origBPos[i * 3 + 1], d.origBPos[i * 3 + 2]);
            }
            bPos.needsUpdate = true;
            if (d.tMesh && d.tIndices.length > 0) {
                const tPos = d.tMesh.geometry.attributes.position;
                for (let i = 0; i < d.tIndices.length; i++) {
                    tPos.setXYZ(d.tIndices[i], d.origTPos[i * 3], d.origTPos[i * 3 + 1], d.origTPos[i * 3 + 2]);
                }
                tPos.needsUpdate = true;
            }
        }
    });
    activeDoors = [];
    doorSpatialGrid.clear();
    const promptEl = document.getElementById('door-prompt');
    if (promptEl) promptEl.classList.add('hidden');
}
const _doorWorldCorner = new THREE.Vector3();

/* three r128's BufferGeometry.toNonIndexed() assumes every attribute is a tightly
   packed BufferAttribute. Quantized/interleaved glTF geometry (KHR_mesh_quantization,
   EXT_meshopt_compression — what the city map uses) gets scrambled by that call, which
   teleports merged door meshes across the whole map. Flatten interleaved attributes
   into plain BufferAttributes first, and (optionally) bake the mesh's node transform
   into the geometry, then split into per-triangle vertices. */
function toDoorNonIndexedGeometry(geometry, bakeMatrix) {
    if (!geometry) return geometry;
    let hasInterleaved = false;
    for (const name in geometry.attributes) {
        if (geometry.attributes[name] && geometry.attributes[name].isInterleavedBufferAttribute) {
            hasInterleaved = true;
            break;
        }
    }
    if (!hasInterleaved && !bakeMatrix) return geometry.index ? geometry.toNonIndexed() : geometry;

    const src = new THREE.BufferGeometry();
    for (const name in geometry.attributes) {
        const attr = geometry.attributes[name];
        if (bakeMatrix) {
            // Float precision is required once the node scale/rotation is baked in,
            // otherwise quantized integer positions would be truncated to whole blocks.
            src.setAttribute(name, _doorAttrToFloat(attr));
        } else if (attr.isInterleavedBufferAttribute) {
            const itemSize = attr.itemSize;
            const arr = new attr.array.constructor(attr.count * itemSize);
            for (let i = 0; i < attr.count; i++) {
                const o = i * itemSize;
                arr[o] = attr.getX(i);
                if (itemSize > 1) arr[o + 1] = attr.getY(i);
                if (itemSize > 2) arr[o + 2] = attr.getZ(i);
                if (itemSize > 3) arr[o + 3] = attr.getW(i);
            }
            src.setAttribute(name, new THREE.BufferAttribute(arr, itemSize, attr.normalized));
        } else {
            src.setAttribute(name, attr);
        }
    }
    if (geometry.index) src.setIndex(geometry.index.clone());
    if (bakeMatrix) src.applyMatrix4(bakeMatrix);
    return src.index ? src.toNonIndexed() : src;
}

function _isNearlyIdentityMatrix(m) {
    const e = m.elements;
    for (let i = 0; i < 16; i++) {
        const want = (i % 5 === 0) ? 1 : 0;
        if (Math.abs(e[i] - want) > 1e-6) return false;
    }
    return true;
}

/* Convert a (possibly quantized/integer) BufferAttribute to a plain Float32 one. */
function _doorAttrToFloat(attr) {
    const itemSize = attr.itemSize;
    const arr = new Float32Array(attr.count * itemSize);
    const a = attr.array;
    const isFloatArray = (a instanceof Float32Array) || (a instanceof Float64Array);
    let scale = 1;
    if (attr.normalized && !isFloatArray) {
        if (a instanceof Int8Array) scale = 1 / 127;
        else if (a instanceof Uint8Array) scale = 1 / 255;
        else if (a instanceof Int16Array) scale = 1 / 32767;
        else if (a instanceof Uint16Array) scale = 1 / 65535;
    }
    for (let i = 0; i < attr.count; i++) {
        const o = i * itemSize;
        arr[o] = attr.getX(i) * scale;
        if (itemSize > 1) arr[o + 1] = attr.getY(i) * scale;
        if (itemSize > 2) arr[o + 2] = attr.getZ(i) * scale;
        if (itemSize > 3) arr[o + 3] = attr.getW(i) * scale;
    }
    return new THREE.BufferAttribute(arr, itemSize, false);
}

/* A glTF mesh can be split into several primitives that share the same door material
   (glTF-Transform does this when its vertex limit is hit). The door grouping code below
   expects one non-indexed geometry per door part, so concatenate the primitives again. */
function mergeDoorNonIndexedGeometries(geoms) {
    const list = geoms.filter(g => g && g.attributes && g.attributes.position);
    if (!list.length) return geoms[0] || new THREE.BufferGeometry();
    if (list.length === 1) return list[0];
    const names = [];
    Object.keys(list[0].attributes).forEach(name => {
        if (list.every(g => g.attributes[name])) names.push(name);
    });
    const merged = new THREE.BufferGeometry();
    names.forEach(name => {
        const itemSize = list[0].attributes[name].itemSize;
        let total = 0;
        list.forEach(g => { total += g.attributes[name].count; });
        const arr = new Float32Array(total * itemSize);
        let offset = 0;
        list.forEach(g => {
            const attr = g.attributes[name];
            for (let i = 0; i < attr.count; i++) {
                const o = (offset + i) * itemSize;
                arr[o] = attr.getX(i);
                if (itemSize > 1) arr[o + 1] = attr.getY(i);
                if (itemSize > 2) arr[o + 2] = attr.getZ(i);
                if (itemSize > 3) arr[o + 3] = attr.getW(i);
            }
            offset += attr.count;
        });
        merged.setAttribute(name, new THREE.BufferAttribute(arr, itemSize, false));
    });
    return merged;
}

function initDoorSystem(root) {
    clearDoorSystem();
    if (!root) return;

    // Only standard 2-part doors are interactive (trapdoors remain static map geometry)
    const doorTypes = ['acacia', 'birch', 'crimson', 'dark_oak', 'iron', 'jungle', 'oak', 'spruce', 'warped'];

    // A glTF mesh can be split into several primitives that all use the same door material,
    // so collect every mesh per door material (not just one).
    const bottomMeshes = {}, topMeshes = {};
    doorTypes.forEach(t => { bottomMeshes[t] = []; topMeshes[t] = []; });
    root.traverse(o => {
        if (o.isMesh && o.material && o.material.name) {
            doorTypes.forEach(t => {
                if (o.material.name === t + '_door_bottom') bottomMeshes[t].push(o);
                if (o.material.name === t + '_door_top') topMeshes[t].push(o);
            });
        }
    });
    const allDoorMeshes = [];
    doorTypes.forEach(t => { allDoorMeshes.push(...bottomMeshes[t], ...topMeshes[t]); });
    if (!allDoorMeshes.length) return;

    // Some glTF exports nest door meshes under transformed node groups (the city map uses
    // a 90°-about-X rotation and 1/16 scale on the door node). The door maths below assumes
    // a Y-up, unrotated frame, so bake the group→mesh transform into the geometry once,
    // re-parent the mesh to the map root with an identity transform, and leave its world
    // position unchanged. The door code then sees ordinary upright, block-sized geometry.
    root.updateMatrixWorld(true);
    const rootInverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const bakedMeshes = new Map();
    allDoorMeshes.forEach(mesh => {
        if (!mesh || !mesh.geometry || bakedMeshes.has(mesh)) return;
        const toRootLocal = new THREE.Matrix4().multiplyMatrices(rootInverse, mesh.matrixWorld);
        if (_isNearlyIdentityMatrix(toRootLocal)) return;
        bakedMeshes.set(mesh, toRootLocal.clone());
        root.add(mesh);
        mesh.position.set(0, 0, 0);
        mesh.quaternion.identity();
        mesh.scale.set(1, 1, 1);
        mesh.updateMatrix();
    });
    if (bakedMeshes.size) root.updateMatrixWorld(true);

    // Turn every door primitive into one non-indexed, root-local, Y-up geometry and merge
    // the primitives of each door part back together. Only a carrier mesh is kept in the
    // scene, so doors are not rendered twice.
    const doorPairs = {};
    const removedDoorMeshes = [];
    doorTypes.forEach(type => {
        const bottoms = bottomMeshes[type], tops = topMeshes[type];
        if (!bottoms.length || !tops.length) return;
        const bGeoms = bottoms.map(m => toDoorNonIndexedGeometry(m.geometry, bakedMeshes.get(m) || null));
        const tGeoms = tops.map(m => toDoorNonIndexedGeometry(m.geometry, bakedMeshes.get(m) || null));
        const bMesh = bottoms[0], tMesh = tops[0];
        bottoms.slice(1).forEach(m => { removedDoorMeshes.push(m); if (m.parent) m.parent.remove(m); if (m.geometry) m.geometry.dispose(); });
        tops.slice(1).forEach(m => { removedDoorMeshes.push(m); if (m.parent) m.parent.remove(m); if (m.geometry) m.geometry.dispose(); });
        bMesh.geometry = mergeDoorNonIndexedGeometries(bGeoms);
        tMesh.geometry = mergeDoorNonIndexedGeometries(tGeoms);
        root.add(bMesh); root.add(tMesh);
        [bMesh, tMesh].forEach(m => {
            m.position.set(0, 0, 0);
            m.quaternion.identity();
            m.scale.set(1, 1, 1);
            m.updateMatrix();
            m.userData = Object.assign(m.userData || {}, { isDoorMesh: true });
        });
        [bMesh, tMesh].forEach(m => {
            if (typeof MeshBVHLib !== 'undefined' && m.geometry && m.geometry.computeBoundsTree) {
                try { m.geometry.computeBoundsTree({ maxLeafTris: 10 }); } catch (err) {}
            }
        });
        doorPairs[type] = { bMesh, tMesh };
    });
    // Those merged-away meshes are invisible now, but they were still registered as
    // collidables; drop them so opened doors really stop blocking players and bullets.
    if (removedDoorMeshes.length && typeof collidableObjects !== 'undefined') {
        for (let i = collidableObjects.length - 1; i >= 0; i--) {
            if (removedDoorMeshes.indexOf(collidableObjects[i]) !== -1) collidableObjects.splice(i, 1);
        }
    }
    root.updateMatrixWorld(true);

    doorTypes.forEach(type => {
        const pair = doorPairs[type];
        if (!pair) return;
        const bMesh = pair.bMesh;
        const tMesh = pair.tMesh;
        if (!bMesh.geometry || !tMesh.geometry) return;

        const bPos = bMesh.geometry.attributes.position;
        const bUv = bMesh.geometry.attributes.uv;
        const tPos = tMesh.geometry.attributes.position;
        if (!bPos || !tPos || !bUv) return;

        const doorMap = new Map();

        // 1. Group bottom triangles by integer block grid coordinate with inward normal nudge
        for (let i = 0; i < bPos.count; i += 3) {
            const x0 = bPos.getX(i), y0 = bPos.getY(i), z0 = bPos.getZ(i);
            const x1 = bPos.getX(i + 1), y1 = bPos.getY(i + 1), z1 = bPos.getZ(i + 1);
            const x2 = bPos.getX(i + 2), y2 = bPos.getY(i + 2), z2 = bPos.getZ(i + 2);
            const cx = (x0 + x1 + x2) / 3, cy = (y0 + y1 + y2) / 3, cz = (z0 + z1 + z2) / 3;

            const ax = x1 - x0, ay = y1 - y0, az = z1 - z0;
            const bx_ = x2 - x0, by_ = y2 - y0, bz_ = z2 - z0;
            let nx = ay * bz_ - az * by_;
            let ny = az * bx_ - ax * bz_;
            let nz = ax * by_ - ay * bx_;
            const len = Math.hypot(nx, ny, nz);
            if (len > 1e-6) { nx /= len; ny /= len; nz /= len; } else { nx = 0; ny = 0; nz = 0; }

            const bx = Math.floor(cx - nx * 0.05);
            const by = Math.floor(cy - ny * 0.05);
            const bz = Math.floor(cz - nz * 0.05);
            const key = bx + '_' + by + '_' + bz;

            if (!doorMap.has(key)) {
                doorMap.set(key, {
                    key, bx, by, bz, type,
                    bIndices: [], tIndices: [],
                    minX: 1e9, maxX: -1e9, minY: 1e9, maxY: -1e9, minZ: 1e9, maxZ: -1e9,
                    uNearMin: 0, uNearMax: 0
                });
            }
            const d = doorMap.get(key);
            d.bIndices.push(i, i + 1, i + 2);
            const xs = [x0, x1, x2], ys = [y0, y1, y2], zs = [z0, z1, z2];
            for (let k = 0; k < 3; k++) {
                d.minX = Math.min(d.minX, xs[k]); d.maxX = Math.max(d.maxX, xs[k]);
                d.minY = Math.min(d.minY, ys[k]); d.maxY = Math.max(d.maxY, ys[k]);
                d.minZ = Math.min(d.minZ, zs[k]); d.maxZ = Math.max(d.maxZ, zs[k]);
            }
        }

        // 2. Group top triangles (top block is by + 1) with inward normal nudge
        for (let i = 0; i < tPos.count; i += 3) {
            const x0 = tPos.getX(i), y0 = tPos.getY(i), z0 = tPos.getZ(i);
            const x1 = tPos.getX(i + 1), y1 = tPos.getY(i + 1), z1 = tPos.getZ(i + 1);
            const x2 = tPos.getX(i + 2), y2 = tPos.getY(i + 2), z2 = tPos.getZ(i + 2);
            const cx = (x0 + x1 + x2) / 3, cy = (y0 + y1 + y2) / 3, cz = (z0 + z1 + z2) / 3;

            const ax = x1 - x0, ay = y1 - y0, az = z1 - z0;
            const bx_ = x2 - x0, by_ = y2 - y0, bz_ = z2 - z0;
            let nx = ay * bz_ - az * by_;
            let ny = az * bx_ - ax * bz_;
            let nz = ax * by_ - ay * bx_;
            const len = Math.hypot(nx, ny, nz);
            if (len > 1e-6) { nx /= len; ny /= len; nz /= len; } else { nx = 0; ny = 0; nz = 0; }

            const bx = Math.floor(cx - nx * 0.05);
            const by = Math.floor(cy - ny * 0.05) - 1;
            const bz = Math.floor(cz - nz * 0.05);
            const key = bx + '_' + by + '_' + bz;
            const d = doorMap.get(key);
            if (d) {
                d.tIndices.push(i, i + 1, i + 2);
                d.maxY = Math.max(d.maxY, y0, y1, y2);
            }
        }

        // 3. Detect alignment and UV hinge characteristics
        doorMap.forEach(d => {
            const spanX = d.maxX - d.minX;
            const spanZ = d.maxZ - d.minZ;
            d.isZAligned = spanZ > spanX;

            for (let k = 0; k < d.bIndices.length; k++) {
                const idx = d.bIndices[k];
                const u = bUv.getX(idx);
                if (u < 0.15) {
                    if (d.isZAligned) {
                        const z = bPos.getZ(idx);
                        if (Math.abs(z - d.minZ) < Math.abs(z - d.maxZ)) d.uNearMin++;
                        else d.uNearMax++;
                    } else {
                        const x = bPos.getX(idx);
                        if (Math.abs(x - d.minX) < Math.abs(x - d.maxX)) d.uNearMin++;
                        else d.uNearMax++;
                    }
                }
            }
        });

        // 4. Construct independent door instances with paired double-door hinges
        doorMap.forEach(d => {
            if (d.bIndices.length === 0) return;
            // Greedy-meshed exports sometimes merge coplanar faces of several adjacent door
            // leaves into one quad, so a "cell" can span more than one block. Swinging such a
            // chunk would drag neighbouring doors with it; better to leave those static.
            // The same goes for mangled partial groups left behind by that merge.
            if (Math.max(d.maxX - d.minX, d.maxZ - d.minZ) > 1.25) return;
            if (d.bIndices.length < 24) return;

            let hingeX, hingeZ, swingAngle;

            if (!d.isZAligned) {
                // Door spans X. Check left (bx - 1) and right (bx + 1)
                const hasRightNeighbor = doorMap.has((d.bx + 1) + '_' + d.by + '_' + d.bz);
                const hasLeftNeighbor = doorMap.has((d.bx - 1) + '_' + d.by + '_' + d.bz);

                hingeZ = (d.minZ + d.maxZ) / 2;
                if (hasRightNeighbor && !hasLeftNeighbor) {
                    // Left door of a double door: hinge on minX, swing into room
                    hingeX = d.minX;
                    swingAngle = -Math.PI / 2;
                } else if (hasLeftNeighbor && !hasRightNeighbor) {
                    // Right door of a double door: hinge on maxX, swing into room (opposite direction)
                    hingeX = d.maxX;
                    swingAngle = Math.PI / 2;
                } else {
                    // Standalone or ambiguous: use UV hinge
                    if (d.uNearMax > d.uNearMin) {
                        hingeX = d.maxX;
                        swingAngle = Math.PI / 2;
                    } else {
                        hingeX = d.minX;
                        swingAngle = -Math.PI / 2;
                    }
                }
            } else {
                // Door spans Z. Check front (bz + 1) and back (bz - 1)
                const hasFrontNeighbor = doorMap.has(d.bx + '_' + d.by + '_' + (d.bz + 1));
                const hasBackNeighbor = doorMap.has(d.bx + '_' + d.by + '_' + (d.bz - 1));

                hingeX = (d.minX + d.maxX) / 2;
                if (hasFrontNeighbor && !hasBackNeighbor) {
                    // First door of double door along Z: hinge on minZ
                    hingeZ = d.minZ;
                    swingAngle = Math.PI / 2;
                } else if (hasBackNeighbor && !hasFrontNeighbor) {
                    // Second door of double door along Z: hinge on maxZ, opposite swing
                    hingeZ = d.maxZ;
                    swingAngle = -Math.PI / 2;
                } else {
                    // Standalone or ambiguous: use UV hinge
                    if (d.uNearMax > d.uNearMin) {
                        hingeZ = d.maxZ;
                        swingAngle = -Math.PI / 2;
                    } else {
                        hingeZ = d.minZ;
                        swingAngle = Math.PI / 2;
                    }
                }
            }

            const origBPos = new Float32Array(d.bIndices.length * 3);
            for (let i = 0; i < d.bIndices.length; i++) {
                const idx = d.bIndices[i];
                origBPos[i * 3] = bPos.getX(idx);
                origBPos[i * 3 + 1] = bPos.getY(idx);
                origBPos[i * 3 + 2] = bPos.getZ(idx);
            }
            const origTPos = new Float32Array(d.tIndices.length * 3);
            for (let i = 0; i < d.tIndices.length; i++) {
                const idx = d.tIndices[i];
                origTPos[i * 3] = tPos.getX(idx);
                origTPos[i * 3 + 1] = tPos.getY(idx);
                origTPos[i * 3 + 2] = tPos.getZ(idx);
            }

            const fullMinY = d.minY;
            const fullMaxY = d.tIndices.length > 0 ? (d.minY + 2.0) : (d.maxY + 0.05);

            // Zero margin along door width so adjacent double doors NEVER overlap interaction boxes
            const marginX = d.isZAligned ? 0.12 : 0.0;
            const marginZ = d.isZAligned ? 0.0 : 0.12;

            const boxClosed = new THREE.Box3(
                new THREE.Vector3(d.minX - marginX, fullMinY - 0.05, d.minZ - marginZ),
                new THREE.Vector3(d.maxX + marginX, fullMaxY + 0.05, d.maxZ + marginZ)
            );
            const boxOpen = new THREE.Box3();
            const corners = [[d.minX, d.minZ], [d.maxX, d.minZ], [d.minX, d.maxZ], [d.maxX, d.maxZ]];
            corners.forEach(([x, z]) => {
                const rx = hingeX + (x - hingeX) * Math.cos(swingAngle) - (z - hingeZ) * Math.sin(swingAngle);
                const rz = hingeZ + (x - hingeX) * Math.sin(swingAngle) + (z - hingeZ) * Math.cos(swingAngle);
                boxOpen.expandByPoint(new THREE.Vector3(rx - marginX, fullMinY - 0.05, rz - marginZ));
                boxOpen.expandByPoint(new THREE.Vector3(rx + marginX, fullMaxY + 0.05, rz + marginZ));
            });

            // The geometry above is in mesh-local space, but interaction happens in world
            // space (the map root can be scaled/offset, and the door node transform was baked
            // into the geometry). Convert the door's interaction volumes once, here.
            const localToWorld = bMesh.matrixWorld;
            const centerWorld = new THREE.Vector3(
                (d.minX + d.maxX) / 2,
                (fullMinY + fullMaxY) / 2,
                (d.minZ + d.maxZ) / 2
            ).applyMatrix4(localToWorld);
            const toWorldBox = (localBox) => {
                const out = new THREE.Box3();
                for (let ci = 0; ci < 8; ci++) {
                    _doorWorldCorner.set(
                        (ci & 1) ? localBox.max.x : localBox.min.x,
                        (ci & 2) ? localBox.max.y : localBox.min.y,
                        (ci & 4) ? localBox.max.z : localBox.min.z
                    ).applyMatrix4(localToWorld);
                    out.expandByPoint(_doorWorldCorner);
                }
                return out;
            };

            const door = {
                id: activeDoors.length,
                key: d.key,
                type,
                isIron: type === 'iron',
                isTrapdoor: false,
                bMesh,
                tMesh,
                bIndices: d.bIndices,
                tIndices: d.tIndices,
                origBPos,
                origTPos,
                minX: d.minX, maxX: d.maxX, minY: fullMinY, maxY: fullMaxY, minZ: d.minZ, maxZ: d.maxZ,
                centerX: centerWorld.x,
                centerY: centerWorld.y,
                centerZ: centerWorld.z,
                hingeX, hingeZ,
                isZAligned: d.isZAligned,
                swingAngle,
                boxClosed: toWorldBox(boxClosed),
                boxOpen: toWorldBox(boxOpen),
                swingBox: toWorldBox(boxClosed).clone().union(toWorldBox(boxOpen)).expandByScalar(0.4),
                isOpen: false,
                isAnimating: false,
                animStartTime: 0,
                animDuration: 220,
                midRefitDone: false
            };

            activeDoors.push(door);
        });
    });
}

function getNearbyDoor(playerPos, cameraDir, maxDist = DOOR_INTERACT_DISTANCE) {
    if (!activeDoors.length) return null;
    camera.getWorldPosition(_doorCamPos);
    _doorRay.set(_doorCamPos, cameraDir);

    let bestDoor = null;
    let closestDist = maxDist;

    for (let i = 0; i < activeDoors.length; i++) {
        const door = activeDoors[i];
        const dx = door.centerX - _doorCamPos.x;
        const dz = door.centerZ - _doorCamPos.z;
        if (dx * dx + dz * dz > (maxDist + 2.0) * (maxDist + 2.0)) continue;
        if (Math.abs(door.centerY - _doorCamPos.y) > maxDist + 2.0) continue;

        const targetBox = door.isOpen ? door.boxOpen : door.boxClosed;
        if (_doorRay.intersectBox(targetBox, _doorHitPt)) {
            const hitDist = _doorCamPos.distanceTo(_doorHitPt);
            if (hitDist <= closestDist) {
                closestDist = hitDist;
                bestDoor = door;
            }
        }
    }
    return bestDoor;
}

function toggleDoor(door) {
    if (!door) return;
    door.isOpen = !door.isOpen;
    door.isAnimating = true;
    door.animStartTime = performance.now();
    door.animDuration = 220;
    door.midRefitDone = false;

    if (typeof playDoorSound === 'function') {
        playDoorSound(door.isIron, door.isOpen);
    }

    const promptText = document.getElementById('door-prompt-text');
    if (promptText) {
        promptText.textContent = door.isOpen ? 'Close Door' : 'Open Door';
    }
}

function interactWithDoor() {
    if (typeof isDead !== 'undefined' && isDead) return false;
    camera.getWorldDirection(_doorCamDir);
    const pos = (typeof controls !== 'undefined' && controls && controls.getObject) ? controls.getObject().position : yawObject.position;
    const door = getNearbyDoor(pos, _doorCamDir, DOOR_INTERACT_DISTANCE);
    if (door) {
        toggleDoor(door);
        return true;
    }
    return false;
}

function updateDoors(delta) {
    if (!activeDoors.length) return;
    const now = performance.now();

    for (let d = 0; d < activeDoors.length; d++) {
        const door = activeDoors[d];
        if (!door.isAnimating) continue;

        const elapsed = now - door.animStartTime;
        const rawT = Math.min(1.0, elapsed / door.animDuration);
        const t = rawT * (2.0 - rawT); // easeOutQuad
        const progress = door.isOpen ? t : (1.0 - t);
        const curAngle = door.swingAngle * progress;

        const cosA = Math.cos(curAngle);
        const sinA = Math.sin(curAngle);
        const hx = door.hingeX;
        const hz = door.hingeZ;

        const bPos = door.bMesh.geometry.attributes.position;
        for (let i = 0; i < door.bIndices.length; i++) {
            const idx = door.bIndices[i];
            const origX = door.origBPos[i * 3];
            const origY = door.origBPos[i * 3 + 1];
            const origZ = door.origBPos[i * 3 + 2];
            const dx = origX - hx;
            const dz = origZ - hz;
            bPos.setXYZ(idx, hx + dx * cosA - dz * sinA, origY, hz + dx * sinA + dz * cosA);
        }
        bPos.needsUpdate = true;

        if (door.tMesh && door.tIndices.length > 0) {
            const tPos = door.tMesh.geometry.attributes.position;
            for (let i = 0; i < door.tIndices.length; i++) {
                const idx = door.tIndices[i];
                const origX = door.origTPos[i * 3];
                const origY = door.origTPos[i * 3 + 1];
                const origZ = door.origTPos[i * 3 + 2];
                const dx = origX - hx;
                const dz = origZ - hz;
                tPos.setXYZ(idx, hx + dx * cosA - dz * sinA, origY, hz + dx * sinA + dz * cosA);
            }
            tPos.needsUpdate = true;
        }

        if (!door.midRefitDone && rawT >= 0.5) {
            door.midRefitDone = true;
            if (door.bMesh.geometry.boundsTree) door.bMesh.geometry.boundsTree.refit();
            if (door.tMesh && door.tMesh.geometry.boundsTree) door.tMesh.geometry.boundsTree.refit();
        }

        if (rawT >= 1.0) {
            door.isAnimating = false;
            if (!door.isOpen) {
                for (let i = 0; i < door.bIndices.length; i++) {
                    const idx = door.bIndices[i];
                    bPos.setXYZ(idx, door.origBPos[i * 3], door.origBPos[i * 3 + 1], door.origBPos[i * 3 + 2]);
                }
                bPos.needsUpdate = true;
                if (door.tMesh && door.tIndices.length > 0) {
                    const tPos = door.tMesh.geometry.attributes.position;
                    for (let i = 0; i < door.tIndices.length; i++) {
                        const idx = door.tIndices[i];
                        tPos.setXYZ(idx, door.origTPos[i * 3], door.origTPos[i * 3 + 1], door.origTPos[i * 3 + 2]);
                    }
                    tPos.needsUpdate = true;
                }
            }
            if (door.bMesh.geometry.boundsTree) door.bMesh.geometry.boundsTree.refit();
            if (door.tMesh && door.tMesh.geometry.boundsTree) door.tMesh.geometry.boundsTree.refit();
            door.bMesh.geometry.computeBoundingBox();
            if (door.tMesh) door.tMesh.geometry.computeBoundingBox();
        }
    }
}

function hasAnyAnimatingDoor() {
    for (let i = 0; i < activeDoors.length; i++) {
        if (activeDoors[i].isAnimating) return true;
    }
    return false;
}

function isAnimatingDoorHit(hit) {
    if (!hit || !hit.object || !activeDoors.length) return false;
    const obj = hit.object;
    if (!obj.userData || !obj.userData.isDoorMesh) return false;
    const pt = hit.point;
    if (!pt) return false;
    for (let i = 0; i < activeDoors.length; i++) {
        const d = activeDoors[i];
        if (d.isAnimating && (obj === d.bMesh || obj === d.tMesh)) {
            if (d.swingBox && d.swingBox.containsPoint(pt)) {
                return true;
            }
        }
    }
    return false;
}

let _lastDoorPromptCheck = 0;
let _lastV2DoorPrompt = null;
function setV2DoorPrompt(nextLabel) {
    if (_lastV2DoorPrompt === nextLabel) return;
    _lastV2DoorPrompt = nextLabel;
    if (typeof window !== 'undefined' && window.UIStore && typeof window.UIStore.setState === 'function') {
        window.UIStore.setState({
            interactionPrompt: nextLabel ? { key: 'E', label: nextLabel } : null
        });
    }
}
function updateDoorPrompt() {
    if (!controls.isLocked || isDead || !activeDoors.length) {
        setV2DoorPrompt(null);
        return;
    }

    const now = performance.now();
    if (now - _lastDoorPromptCheck < 60) return;
    _lastDoorPromptCheck = now;

    camera.getWorldDirection(_doorCamDir);
    const pos = (controls && controls.getObject) ? controls.getObject().position : yawObject.position;
    const door = getNearbyDoor(pos, _doorCamDir, DOOR_INTERACT_DISTANCE);
    if (door) {
        setV2DoorPrompt(door.isOpen ? 'CLOSE DOOR' : 'OPEN DOOR');
    } else {
        setV2DoorPrompt(null);
    }
}



const _mapNavCache = new Map();

function computeFastVertexNormals(geom) {
    if (!geom || !geom.attributes || !geom.attributes.position || geom.attributes.normal) return;
    const posAttr = geom.attributes.position;
    const vCount = posAttr.count;
    if (vCount <= 0) return;

    const acc = new Float32Array(vCount * 3);
    const isInterleaved = !!posAttr.isInterleavedBufferAttribute;
    const src = isInterleaved ? posAttr.data.array : posAttr.array;
    const stride = isInterleaved ? posAttr.data.stride : posAttr.itemSize;
    const off = isInterleaved ? posAttr.offset : 0;
    const idxAttr = geom.index;

    if (idxAttr) {
        const idx = idxAttr.array;
        const iCount = idxAttr.count;
        for (let i = 0; i < iCount; i += 3) {
            const a = idx[i], b = idx[i + 1], c = idx[i + 2];
            const ia = a * stride + off, ib = b * stride + off, ic = c * stride + off;
            const ax = src[ia], ay = src[ia + 1], az = src[ia + 2];
            const e1x = src[ib] - ax, e1y = src[ib + 1] - ay, e1z = src[ib + 2] - az;
            const e2x = src[ic] - ax, e2y = src[ic + 1] - ay, e2z = src[ic + 2] - az;
            const nx = e1y * e2z - e1z * e2y;
            const ny = e1z * e2x - e1x * e2z;
            const nz = e1x * e2y - e1y * e2x;
            const oa = a * 3, ob = b * 3, oc = c * 3;
            acc[oa] += nx; acc[oa + 1] += ny; acc[oa + 2] += nz;
            acc[ob] += nx; acc[ob + 1] += ny; acc[ob + 2] += nz;
            acc[oc] += nx; acc[oc + 1] += ny; acc[oc + 2] += nz;
        }
    } else {
        for (let i = 0; i < vCount; i += 3) {
            const ia = i * stride + off, ib = (i + 1) * stride + off, ic = (i + 2) * stride + off;
            const ax = src[ia], ay = src[ia + 1], az = src[ia + 2];
            const e1x = src[ib] - ax, e1y = src[ib + 1] - ay, e1z = src[ib + 2] - az;
            const e2x = src[ic] - ax, e2y = src[ic + 1] - ay, e2z = src[ic + 2] - az;
            const nx = e1y * e2z - e1z * e2y;
            const ny = e1z * e2x - e1x * e2z;
            const nz = e1x * e2y - e1y * e2x;
            const o = i * 3;
            acc[o] = acc[o + 3] = acc[o + 6] = nx;
            acc[o + 1] = acc[o + 4] = acc[o + 7] = ny;
            acc[o + 2] = acc[o + 5] = acc[o + 8] = nz;
        }
    }

    const nrm = new Int8Array(vCount * 3);
    for (let i = 0, n = vCount * 3; i < n; i += 3) {
        const nx = acc[i], ny = acc[i + 1], nz = acc[i + 2];
        const len = Math.sqrt(nx * nx + ny * ny + nz * nz);
        if (len > 1e-8) {
            const s = 127 / len;
            nrm[i]     = Math.round(nx * s);
            nrm[i + 1] = Math.round(ny * s);
            nrm[i + 2] = Math.round(nz * s);
        } else {
            nrm[i + 1] = 127;
        }
    }
    geom.setAttribute('normal', new THREE.BufferAttribute(nrm, 3, true));
}

function _attrLayoutKey(attr) {
    if (!attr) return 'none';
    if (attr.isInterleavedBufferAttribute) {
        const ib = attr.data;
        return 'I:' + ib.array.constructor.name + ':' + ib.stride + ':' + attr.offset + ':' + attr.itemSize + ':' + (attr.normalized ? 1 : 0);
    }
    return 'B:' + attr.array.constructor.name + ':' + attr.itemSize + ':' + (attr.normalized ? 1 : 0);
}

function _mergeSingleAttribute(list, attrName, totalVerts) {
    const firstAttr = list[0].geometry.attributes[attrName];
    if (firstAttr.isInterleavedBufferAttribute) {
        const ib0 = firstAttr.data;
        const stride = ib0.stride;
        const mergedRaw = new ib0.array.constructor(totalVerts * stride);
        let vertOffset = 0;
        for (let i = 0; i < list.length; i++) {
            const attr = list[i].geometry.attributes[attrName];
            const vCount = attr.count;
            const srcRaw = attr.data.array;
            const reqLen = vCount * stride;
            mergedRaw.set(srcRaw.length === reqLen ? srcRaw : srcRaw.subarray(0, reqLen), vertOffset * stride);
            vertOffset += vCount;
        }
        const newIb = new THREE.InterleavedBuffer(mergedRaw, stride);
        return new THREE.InterleavedBufferAttribute(newIb, firstAttr.itemSize, firstAttr.offset, firstAttr.normalized);
    } else {
        const itemSize = firstAttr.itemSize;
        const mergedRaw = new firstAttr.array.constructor(totalVerts * itemSize);
        let vertOffset = 0;
        for (let i = 0; i < list.length; i++) {
            const attr = list[i].geometry.attributes[attrName];
            const vCount = attr.count;
            const srcRaw = attr.array;
            const reqLen = vCount * itemSize;
            mergedRaw.set(srcRaw.length === reqLen ? srcRaw : srcRaw.subarray(0, reqLen), vertOffset * itemSize);
            vertOffset += vCount;
        }
        return new THREE.BufferAttribute(mergedRaw, itemSize, firstAttr.normalized);
    }
}

function mergeCompatibleStaticVisualMeshes(root) {
    const groups = new Map();
    const candidates = [];
    root.traverse(o => {
        if (!o.isMesh || !o.geometry || !o.material || Array.isArray(o.material)) return;
        if (o.userData && (o.userData.isDoorMesh || o.userData.glass || o.userData.isWater)) return;
        const g = o.geometry;
        const pos = g.attributes && g.attributes.position;
        const uv = g.attributes && g.attributes.uv;
        if (!g.index || !pos || !uv || g.attributes.normal) return;
        if (Object.keys(g.attributes).length !== 2) return;
        candidates.push(o);
    });

    for (let i = 0; i < candidates.length; i++) {
        const o = candidates[i];
        const g = o.geometry;
        const pos = g.attributes.position;
        const uv = g.attributes.uv;
        const me = o.matrixWorld.elements;
        let mKey = '';
        for (let k = 0; k < 16; k++) mKey += Math.round(me[k] * 1e5) + ',';
        const ud = o.userData || {};
        const sharedIb = (pos.isInterleavedBufferAttribute && uv.isInterleavedBufferAttribute && pos.data === uv.data) ? 1 : 0;
        const key = o.material.uuid + '|' + mKey + '|' +
            (ud.materialType || 'concrete') + ':' + (ud.isFoliage ? 1 : 0) + ':' + (ud.isAtlasCollisionSource ? 1 : 0) + ':' + sharedIb + '|' +
            _attrLayoutKey(pos) + '|' + _attrLayoutKey(uv);
        let list = groups.get(key);
        if (!list) {
            list = [];
            groups.set(key, list);
        }
        list.push(o);
    }

    groups.forEach(list => {
        if (list.length <= 1) return;
        let totalVerts = 0;
        let totalIndices = 0;
        for (let i = 0; i < list.length; i++) {
            const g = list[i].geometry;
            totalVerts += g.attributes.position.count;
            totalIndices += g.index.count;
        }
        if (totalVerts <= 0 || totalIndices < 3) return;

        const first = list[0];
        const p0 = first.geometry.attributes.position;
        const u0 = first.geometry.attributes.uv;
        const mergedIdx = (totalVerts > 65535) ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);
        const mergedLocalBox = new THREE.Box3();

        let vertOffset = 0;
        let idxOffset = 0;
        for (let i = 0; i < list.length; i++) {
            const m = list[i];
            const g = m.geometry;
            if (!g.boundingBox) g.computeBoundingBox();
            if (g.boundingBox && !g.boundingBox.isEmpty()) mergedLocalBox.union(g.boundingBox);

            const vCount = g.attributes.position.count;
            const srcIdx = g.index.array;
            const iCount = g.index.count;
            for (let j = 0; j < iCount; j++) {
                mergedIdx[idxOffset + j] = srcIdx[j] + vertOffset;
            }
            vertOffset += vCount;
            idxOffset += iCount;
        }

        const newGeom = new THREE.BufferGeometry();
        if (p0.isInterleavedBufferAttribute && u0.isInterleavedBufferAttribute && p0.data === u0.data) {
            const mergedPos = _mergeSingleAttribute(list, 'position', totalVerts);
            newGeom.setAttribute('position', mergedPos);
            newGeom.setAttribute('uv', new THREE.InterleavedBufferAttribute(mergedPos.data, u0.itemSize, u0.offset, u0.normalized));
        } else {
            newGeom.setAttribute('position', _mergeSingleAttribute(list, 'position', totalVerts));
            newGeom.setAttribute('uv', _mergeSingleAttribute(list, 'uv', totalVerts));
        }
        newGeom.setIndex(new THREE.BufferAttribute(mergedIdx, 1));
        if (!mergedLocalBox.isEmpty()) {
            newGeom.boundingBox = mergedLocalBox;
            newGeom.boundingSphere = new THREE.Sphere();
            mergedLocalBox.getBoundingSphere(newGeom.boundingSphere);
        }

        const oldFirstGeom = first.geometry;
        first.geometry = newGeom;
        if (oldFirstGeom) oldFirstGeom.dispose();
        if (newGeom.boundingBox) {
            first.userData.worldBox = newGeom.boundingBox.clone().applyMatrix4(first.matrixWorld);
        }

        for (let i = 1; i < list.length; i++) {
            const m = list[i];
            if (m.parent) m.parent.remove(m);
            if (m.geometry) m.geometry.dispose();
        }
    });
}

function buildUnifiedStaticCollider(targets, fallbackMat, matType, worldBounds) {
    let totalVerts = 0;
    let totalIndices = 0;
    const valid = [];
    for (let i = 0; i < targets.length; i++) {
        const m = targets[i];
        const g = m && m.geometry;
        if (!g || !g.attributes || !g.attributes.position) continue;
        const vCount = g.attributes.position.count;
        if (vCount <= 0) continue;
        const iCount = g.index ? g.index.count : vCount;
        if (iCount < 3) continue;
        valid.push(m);
        totalVerts += vCount;
        totalIndices += iCount;
    }
    if (!valid.length || totalVerts === 0 || totalIndices < 3) return null;

    const positions = new Float32Array(totalVerts * 3);
    const indices = (totalVerts > 65535) ? new Uint32Array(totalIndices) : new Uint16Array(totalIndices);
    let vertOffset = 0;
    let idxOffset = 0;

    for (let i = 0; i < valid.length; i++) {
        const m = valid[i];
        const g = m.geometry;
        const posAttr = g.attributes.position;
        const vCount = posAttr.count;
        const isInterleaved = !!posAttr.isInterleavedBufferAttribute;
        const src = isInterleaved ? posAttr.data.array : posAttr.array;
        const stride = isInterleaved ? posAttr.data.stride : posAttr.itemSize;
        const off = isInterleaved ? posAttr.offset : 0;

        let scale = 1;
        if (posAttr.normalized && !(src instanceof Float32Array) && !(src instanceof Float64Array)) {
            if (src instanceof Int8Array) scale = 1 / 127;
            else if (src instanceof Uint8Array) scale = 1 / 255;
            else if (src instanceof Int16Array) scale = 1 / 32767;
            else if (src instanceof Uint16Array) scale = 1 / 65535;
        }

        const me = m.matrixWorld.elements;
        const m00 = me[0] * scale, m01 = me[1] * scale, m02 = me[2] * scale;
        const m04 = me[4] * scale, m05 = me[5] * scale, m06 = me[6] * scale;
        const m08 = me[8] * scale, m09 = me[9] * scale, m10 = me[10] * scale;
        const m12 = me[12], m13 = me[13], m14 = me[14];

        for (let v = 0; v < vCount; v++) {
            const k = v * stride + off;
            const rx = src[k], ry = src[k + 1], rz = src[k + 2];
            const out = (vertOffset + v) * 3;
            positions[out]     = m00 * rx + m04 * ry + m08 * rz + m12;
            positions[out + 1] = m01 * rx + m05 * ry + m09 * rz + m13;
            positions[out + 2] = m02 * rx + m06 * ry + m10 * rz + m14;
        }

        const det = me[0] * (me[5] * me[10] - me[6] * me[9])
                  - me[1] * (me[4] * me[10] - me[6] * me[8])
                  + me[2] * (me[4] * me[9] - me[5] * me[8]);
        const flip = det < 0;

        if (g.index) {
            const srcIdx = g.index.array;
            const iCount = g.index.count;
            if (!flip) {
                for (let j = 0; j < iCount; j++) {
                    indices[idxOffset + j] = srcIdx[j] + vertOffset;
                }
            } else {
                for (let j = 0; j < iCount; j += 3) {
                    indices[idxOffset + j]     = srcIdx[j] + vertOffset;
                    indices[idxOffset + j + 1] = srcIdx[j + 2] + vertOffset;
                    indices[idxOffset + j + 2] = srcIdx[j + 1] + vertOffset;
                }
            }
            idxOffset += iCount;
        } else {
            if (!flip) {
                for (let j = 0; j < vCount; j++) {
                    indices[idxOffset + j] = vertOffset + j;
                }
            } else {
                for (let j = 0; j < vCount; j += 3) {
                    indices[idxOffset + j]     = vertOffset + j;
                    indices[idxOffset + j + 1] = vertOffset + j + 2;
                    indices[idxOffset + j + 2] = vertOffset + j + 1;
                }
            }
            idxOffset += vCount;
        }
        vertOffset += vCount;
    }

    const colGeom = new THREE.BufferGeometry();
    colGeom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    colGeom.setIndex(new THREE.BufferAttribute(indices, 1));
    if (worldBounds && !worldBounds.isEmpty()) {
        colGeom.boundingBox = worldBounds.clone();
        colGeom.boundingSphere = new THREE.Sphere();
        colGeom.boundingBox.getBoundingSphere(colGeom.boundingSphere);
    }
    if (typeof MeshBVHLib !== 'undefined' && colGeom.computeBoundsTree) {
        try {
            colGeom.computeBoundsTree({ maxLeafTris: 12, strategy: 0 });
            if (colGeom.boundsTree && colGeom.boundsTree.getBoundingBox) {
                colGeom.boundingBox = colGeom.boundsTree.getBoundingBox(new THREE.Box3());
                colGeom.boundingSphere = new THREE.Sphere();
                colGeom.boundingBox.getBoundingSphere(colGeom.boundingSphere);
            }
        } catch (err) { }
    }
    const colMesh = new THREE.Mesh(colGeom, fallbackMat);
    colMesh.name = 'unified_static_map_collider_' + (matType || 'concrete');
    colMesh.visible = false;
    colMesh.matrixAutoUpdate = false;
    colMesh.updateMatrix();
    colMesh.matrixWorld.identity();
    colMesh.userData = { materialType: matType || 'concrete', isCollisionOnly: true, isUnifiedStaticCollider: true };
    return colMesh;
}

function applyCustomMap(root, cfg) {
    clearCurrentCustomMap();
    currentCustomMapRoot = root;
    currentMapConfig = cfg;

    const S = cfg.scale;
    root.scale.setScalar(S);
    root.updateMatrixWorld(true);

    const meshes = [];
    root.traverse(o => { if (o.isMesh) meshes.push(o); });

    const all = new THREE.Box3();
    const tmpBox = new THREE.Box3();
    for (let i = 0; i < meshes.length; i++) {
        const geom = meshes[i].geometry;
        if (!geom) continue;
        if (!geom.boundingBox) geom.computeBoundingBox();
        if (geom.boundingBox && !geom.boundingBox.isEmpty()) {
            if (!geom.boundingSphere) {
                geom.boundingSphere = new THREE.Sphere();
                geom.boundingBox.getBoundingSphere(geom.boundingSphere);
            }
            tmpBox.copy(geom.boundingBox).applyMatrix4(meshes[i].matrixWorld);
            all.union(tmpBox);
        }
    }
    if (all.isEmpty()) all.setFromObject(root);

    const c = all.getCenter(new THREE.Vector3());
    const yOff = (cfg.yOffset || 0) * S;
    const shift = new THREE.Vector3(-c.x, yOff, -c.z);
    root.position.copy(shift);
    root.updateMatrixWorld(true);

    const bb = all.clone().translate(shift);
    MAP_BOUNDS.minX = bb.min.x; MAP_BOUNDS.maxX = bb.max.x;
    MAP_BOUNDS.minZ = bb.min.z; MAP_BOUNDS.maxZ = bb.max.z;

    const w = bb.max.x - bb.min.x + 40, dpt = bb.max.z - bb.min.z + 40;
    const cx = (bb.min.x + bb.max.x) / 2, cz = (bb.min.z + bb.max.z) / 2;

    // Invisible solid safety ground under the map to prevent falling through gaps without rendering/z-fighting
    const groundSpanX = Math.max(3200, (bb.max.x - bb.min.x) + 2400);
    const groundSpanZ = Math.max(3200, (bb.max.z - bb.min.z) + 2400);
    const groundY = (cfg.floorY !== undefined ? cfg.floorY : 0.0) - 0.15;
    const groundThick = 24.0; // 24m solid bedrock to prevent any physics tunneling
    const groundMat = new THREE.MeshBasicMaterial({
        color: 0x000000,
        side: THREE.DoubleSide,
        name: 'map_foundation_ground'
    });
    const mapGround = new THREE.Mesh(new THREE.BoxGeometry(groundSpanX, groundThick, groundSpanZ), groundMat);
    mapGround.position.set(cx, groundY - groundThick / 2, cz);
    mapGround.visible = false;
    mapGround.userData = { materialType: 'concrete', isGroundPart: true };
    if (typeof MeshBVHLib !== 'undefined' && mapGround.geometry && !mapGround.geometry.boundsTree) {
        try { mapGround.geometry.computeBoundsTree({ maxLeafTris: 10 }); } catch (e) { }
    }
    scene.add(mapGround);
    mapGround.updateMatrixWorld(true);
    collidableObjects.push(mapGround);
    customMapBoundaryObjects.push(mapGround);

    const floor = new THREE.Mesh(new THREE.PlaneGeometry(groundSpanX, groundSpanZ), new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(cx, cfg.boundaryFloorY !== undefined ? cfg.boundaryFloorY - 1.0 : -3.0, cz);
    floor.visible = false;
    floor.userData = { materialType: 'concrete' };
    if (typeof MeshBVHLib !== 'undefined' && floor.geometry && !floor.geometry.boundsTree) {
        try { floor.geometry.computeBoundsTree({ maxLeafTris: 10 }); } catch (e) { }
    }
    scene.add(floor);
    floor.updateMatrixWorld(true);
    collidableObjects.push(floor);
    customMapBoundaryObjects.push(floor);

    const wallMat = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
    const addWall = (sx, sz, px, pz) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(sx, 500, sz), wallMat);
        m.position.set(px, 240, pz);
        m.visible = false;
        m.userData = { materialType: 'concrete' };
        if (typeof MeshBVHLib !== 'undefined' && m.geometry && !m.geometry.boundsTree) {
            try { m.geometry.computeBoundsTree({ maxLeafTris: 10 }); } catch (e) { }
        }
        scene.add(m);
        m.updateMatrixWorld(true);
        collidableObjects.push(m);
        customMapBoundaryObjects.push(m);
    };
    addWall(w, 2, cx, bb.min.z - 1);
    addWall(w, 2, cx, bb.max.z + 1);
    addWall(2, dpt, bb.min.x - 1, cz);
    addWall(2, dpt, bb.max.x + 1, cz);
    root.updateMatrixWorld(true);
    const glass = new THREE.MeshStandardMaterial({ color: 0x9fd4ff, transparent: true, opacity: 0.35, roughness: 0.1, metalness: 0.1, side: THREE.DoubleSide });
    const roads = [];

    // Do not run cleanupDuplicateCitymapGeometry on citymap: the map model is already clean and valid,
    // and stripping triangles removes real walls, ceilings, and room blocks, creating open gaps.

    meshes.forEach(o => {
        const origMat = Array.isArray(o.material) ? o.material[0] : o.material;
        const matName = origMat && origMat.name;
        const wBox = (o.geometry && o.geometry.boundingBox && !o.geometry.boundingBox.isEmpty())
            ? o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld)
            : new THREE.Box3().setFromObject(o);

        if (isWaterMaterial(o.name, matName)) {
            const waterMat = new THREE.MeshStandardMaterial({
                color: new THREE.Color(0x1d2cc2),
                map: origMat && origMat.map ? origMat.map : null,
                transparent: true,
                opacity: 0.65,
                roughness: 0.15,
                metalness: 0.1,
                side: THREE.DoubleSide,
                depthWrite: false
            });
            waterMat.name = matName;
            o.material = waterMat;
            o.renderOrder = 2;
            o.userData = Object.assign(o.userData || {}, { materialType: 'water', isWater: true, worldBox: wBox });
            waterObjects.push(o);
            if (typeof MeshBVHLib !== 'undefined' && o.geometry && !o.geometry.boundsTree) {
                try {
                    o.geometry.computeBoundsTree({ maxLeafTris: 10 });
                } catch (err) { }
            }
        } else {
            const type = classifyMapMaterial(o.name, matName);
            const isGlassMat = (type === 'glass') || (matName && /glass/i.test(matName));
            if (isGlassMat) {
                const isStained = matName && /stained_glass/i.test(matName);
                if (origMat && origMat.map) {
                    const gMat = new THREE.MeshStandardMaterial({
                        map: origMat.map,
                        color: (origMat.color ? origMat.color.clone() : new THREE.Color(0xffffff)),
                        roughness: 0.1,
                        metalness: 0.05,
                        side: THREE.DoubleSide,
                        transparent: true,
                        opacity: isStained ? 0.85 : 0.75,
                        alphaTest: isStained ? 0.0 : 0.1,
                        depthWrite: !isStained
                    });
                    if (gMat.map) {
                        gMat.map.magFilter = THREE.NearestFilter;
                        gMat.map.minFilter = THREE.NearestMipmapLinearFilter;
                        gMat.map.encoding = THREE.sRGBEncoding;
                        gMat.map.needsUpdate = true;
                    }
                    gMat.name = matName;
                    o.material = gMat;
                } else {
                    glass.side = THREE.DoubleSide;
                    o.material = glass;
                }
                prepareBreakableGlass(o);
            } else {
                o.material = toStandardMapMaterial(origMat);
            }
            if (!isGlassMat && matName !== 'Tubes__0') {
                if (cfg.id === 'city_1') {
                    // Push underlying concrete pedestal back so road tiles render cleanly without z-fighting
                    if (/^Plane[\d.]*_Colore/i.test(o.name)) {
                        o.material = groundTileMaterial(o.material, 2, 8);
                    }
                } else if (cfg.id === 'resoforge') {
                    // Pull floor plane forward and push coplanar wall/box bases back to eliminate Y=0 z-fighting
                    if (o.name === 'Plane_0' || matName === 'plane') {
                        o.material = groundTileMaterial(o.material, -2, -4);
                    } else if (/^Plane[\d.]*_/.test(o.name) || matName === 'material_4') {
                        o.material = groundTileMaterial(o.material, 1, 4);
                    }
                } else if (/^Plane[\d.]*_/.test(o.name)) {
                    o.material = groundTileMaterial(o.material, 2, 8);
                }
            }
            if (o.material) {
                o.material.side = THREE.DoubleSide;
                if (!isGlassMat && o.material.map && (o.material.transparent || o.material.alphaTest)) {
                    o.material.alphaTest = 0.5;
                    o.material.depthWrite = true;
                    if (o.material.opacity >= 1) o.material.transparent = false;
                }
            }
            const isFoliage = isFoliageMaterial(o.name, matName);
            const isAtlasSource = Boolean(origMat && origMat.name === 'MC_material' && o.geometry && o.geometry.attributes.uv && origMat.map && origMat.map.image);
            o.userData = Object.assign(o.userData || {}, {
                materialType: type,
                isFoliage: isFoliage,
                isAtlasCollisionSource: isAtlasSource,
                origMatRef: origMat,
                worldBox: wBox
            });
            if (matName && /(sea_lantern|lantern|glowstone|redstone_lamp|torch|jack_o_lantern|light_block)/i.test(matName)) {
                if (o.material && !trackedLampMaterials.includes(o.material)) {
                    trackedLampMaterials.push(o.material);
                }
            }
            if (cfg.waypointSource && matName === cfg.waypointSource && wBox.max.y < 0.8) {
                roads.push(wBox.getCenter(new THREE.Vector3()));
            }
        }
    });

    // Initialize interactive doors BEFORE building static map colliders and merge compatible multi-primitive meshes
    if (typeof initDoorSystem === "function") {
        try { initDoorSystem(root); } catch (err) { console.warn("[doors] init failed", err); }
    }

    const preMergeVisualBoxStubs = [];
    root.traverse(o => {
        if (o.isMesh && o.userData && o.userData.worldBox && !o.userData.isWater && !o.userData.isFoliage) {
            preMergeVisualBoxStubs.push({ userData: { worldBox: o.userData.worldBox } });
        }
    });

    if (cfg.id !== 'city_2') {
        try { mergeCompatibleStaticVisualMeshes(root); } catch (err) { console.warn("[map] merge visual primitives failed", err); }
    }

    const staticColliderGroups = { concrete: [], wood: [], steel: [] };
    const extraCollisionMeshesToDispose = [];

    root.traverse(o => {
        if (!o.isMesh || !o.geometry) return;
        if (!o.geometry.attributes.normal) {
            try { computeFastVertexNormals(o.geometry); } catch (err) {
                try { o.geometry.computeVertexNormals(); } catch (e2) { }
            }
        }
        if (o.userData && (o.userData.isWater || o.userData.isFoliage)) return;

        if (cfg.id === 'city_2' || (o.userData && (o.userData.isDoorMesh || o.userData.glass))) {
            let colTarget = o;
            if (o.userData && o.userData.isAtlasCollisionSource) {
                const colMesh = buildAtlasCollisionMesh(o);
                if (colMesh) colTarget = colMesh;
            }
            collidableObjects.push(colTarget);
            if (typeof MeshBVHLib !== 'undefined' && colTarget.geometry && !colTarget.geometry.boundsTree) {
                try { colTarget.geometry.computeBoundsTree({ maxLeafTris: 10 }); } catch (err) { }
            }
        } else {
            let colTarget = o;
            if (o.userData && o.userData.isAtlasCollisionSource) {
                const colMesh = buildAtlasCollisionMesh(o);
                if (colMesh) {
                    colTarget = colMesh;
                    extraCollisionMeshesToDispose.push(colMesh);
                }
            }
            const rawType = (o.userData && o.userData.materialType) || 'concrete';
            const groupKey = (rawType === 'wood' || rawType === 'drywall') ? 'wood' : (rawType === 'steel' ? 'steel' : 'concrete');
            staticColliderGroups[groupKey].push(colTarget);
        }
    });

    if (cfg.id !== 'city_2') {
        ['concrete', 'wood', 'steel'].forEach(groupKey => {
            const list = staticColliderGroups[groupKey];
            if (!list.length) return;
            const unified = buildUnifiedStaticCollider(list, wallMat, groupKey, bb);
            if (unified) collidableObjects.push(unified);
        });
        for (let i = 0; i < extraCollisionMeshesToDispose.length; i++) {
            if (extraCollisionMeshesToDispose[i].geometry) extraCollisionMeshesToDispose[i].geometry.dispose();
        }
    }

    if (typeof window !== 'undefined') window.mapVisualMeshes = preMergeVisualBoxStubs;

    scene.add(root);
    root.traverse(o => { o.matrixAutoUpdate = false; });

    const spanX = bb.max.x - bb.min.x;
    const spanZ = bb.max.z - bb.min.z;
    const isDenseIndoor = cfg.isDenseIndoor || (cfg.id === 'residence') || (Math.hypot(spanX, spanZ) < 90);
    const baseFloorY = cfg.floorY || 0;

    const navCacheKey = cfg.id + ':v2';
    const cachedNav = _mapNavCache.get(navCacheKey);
    if (cachedNav && cachedNav.wps && cachedNav.wps.length > 0 && cachedNav.spawns && cachedNav.spawns.length > 0) {
        DEFAULT_WAYPOINTS.length = 0;
        cachedNav.wps.forEach(v => DEFAULT_WAYPOINTS.push(v.clone()));
        MAP_SPAWNS.length = 0;
        cachedNav.spawns.forEach(sp => MAP_SPAWNS.push({ pos: sp.pos.clone(), yaw: sp.yaw }));
    } else {
        const wps = [], spawnCands = [];

        // 1. Probe roads if configured
        roads.forEach(p => {
            const pr = probeOpenSpace(p.x, p.z, baseFloorY, cfg.maxProbeH || 14, cfg.maxSpawnY, 1.5);
            if (pr.grounded && pr.minD >= 1.5) {
                wps.push(new THREE.Vector3(p.x, pr.groundY, p.z));
                if (pr.minD >= 2.2) spawnCands.push({ x: p.x, y: pr.groundY, z: p.z, yaw: pr.bestAng + Math.PI, open: pr.bestD });
            }
        });

        // 2. Comprehensive grid search across all quadrants to ensure wide spawn distribution
        const step = cfg.gridStep || (isDenseIndoor ? Math.max(2.6, Math.min(4.5, Math.hypot(spanX, spanZ) / 14)) : Math.max(6, Math.min(14, Math.hypot(spanX, spanZ) / 28)));
        const margin = cfg.gridMargin !== undefined ? cfg.gridMargin : (isDenseIndoor ? 1.8 : step * 0.9);
        const minClear = cfg.minClear !== undefined ? cfg.minClear : (isDenseIndoor ? 0.8 : 1.6);
        const maxProbeH = cfg.maxProbeH || cfg.maxSpawnY || 14;
        for (let x = bb.min.x + margin; x <= bb.max.x - margin; x += step) {
            for (let z = bb.min.z + margin; z <= bb.max.z - margin; z += step) {
                const pr = probeOpenSpace(x, z, baseFloorY, maxProbeH, cfg.maxSpawnY, minClear);
                if (pr.grounded && pr.minD >= minClear) {
                    if (cfg.maxSpawnY !== undefined && pr.groundY > cfg.maxSpawnY) continue;
                    wps.push(new THREE.Vector3(x, pr.groundY, z));
                    if (pr.minD >= minClear * 1.1) {
                        const tooCloseExisting = spawnCands.some(c => Math.hypot(c.x - x, c.z - z) < 3.5);
                        if (!tooCloseExisting) {
                            spawnCands.push({ x, y: pr.groundY, z, yaw: pr.bestAng + Math.PI, open: pr.bestD });
                        }
                    }
                }
            }
        }

        if (wps.length === 0) {
            wps.push(new THREE.Vector3(0, baseFloorY, 0));
            spawnCands.push({ x: 0, y: baseFloorY, z: 0, yaw: 0, open: 20 });
        }

        DEFAULT_WAYPOINTS.length = 0;
        wps.forEach(v => DEFAULT_WAYPOINTS.push(v));

        spawnCands.sort((a, b) => b.open - a.open);
        MAP_SPAWNS.length = 0;
        const maxSpawns = 20;
        const minSpawnDist = cfg.minSpawnDist || (isDenseIndoor ? Math.max(6, Math.min(12, Math.hypot(spanX, spanZ) / 6)) : 16);
        spawnCands.forEach(sp => {
            if (MAP_SPAWNS.length < maxSpawns && MAP_SPAWNS.every(m => Math.hypot(m.pos.x - sp.x, m.pos.z - sp.z) >= minSpawnDist)) {
                MAP_SPAWNS.push({ pos: new THREE.Vector3(sp.x, sp.y + 1.6, sp.z), yaw: sp.yaw });
            }
        });
        if (MAP_SPAWNS.length < 12) {
            const relaxedDist = Math.max(5.5, minSpawnDist * 0.55);
            spawnCands.forEach(sp => {
                if (MAP_SPAWNS.length < 16 && MAP_SPAWNS.every(m => Math.hypot(m.pos.x - sp.x, m.pos.z - sp.z) >= relaxedDist)) {
                    MAP_SPAWNS.push({ pos: new THREE.Vector3(sp.x, sp.y + 1.6, sp.z), yaw: sp.yaw });
                }
            });
        }
        if (!MAP_SPAWNS.length) MAP_SPAWNS.push({ pos: new THREE.Vector3(wps[0].x, (wps[0].y || 0) + 1.6, wps[0].z), yaw: 0 });

        _mapNavCache.set(navCacheKey, {
            wps: DEFAULT_WAYPOINTS.map(v => v.clone()),
            spawns: MAP_SPAWNS.map(sp => ({ pos: sp.pos.clone(), yaw: sp.yaw }))
        });
    }
    MAP_IS_CUSTOM = true;

    // Retrofit building interiors for maps that ship as hollow shells.
    if (typeof buildMapInteriors === "function") {
        try { buildMapInteriors(cfg, bb); } catch (err) { console.warn("[mi] interior build failed", err); }
    }

    bots.forEach((b, i) => {
        if (b.isRemote) return;
        let spawnVec = null;
        if (MAP_SPAWNS.length > 0) {
            const sp = MAP_SPAWNS[Math.floor((i + 1) * MAP_SPAWNS.length / (bots.length + 1)) % MAP_SPAWNS.length];
            if (sp && sp.pos) spawnVec = new THREE.Vector3(sp.pos.x, Math.max(baseFloorY, sp.pos.y - 1.6), sp.pos.z);
        }
        const wp = spawnVec || DEFAULT_WAYPOINTS[Math.floor(i * DEFAULT_WAYPOINTS.length / bots.length)] || DEFAULT_WAYPOINTS[0];
        b.mesh.position.copy(wp);
        b.waypoints = [wp.clone(), b.getRandomTarget(), b.getRandomTarget()];
        b.currentWaypointIndex = 0;
        b.mesh.visible = botsEnabled;
        if (b.hpGroup) b.hpGroup.visible = botsEnabled;
    });

    if (playerHasDeployed) {
        const sp0 = (typeof pickBestSpawnPoint === 'function')
            ? pickBestSpawnPoint({ forBot: false })
            : ((MAP_SPAWNS && MAP_SPAWNS[0]) || { pos: new THREE.Vector3(0, 1.6, 0), yaw: 0 });
        yawObject.position.copy(sp0.pos);
    

        baseYaw = sp0.yaw; basePitch = 0;
        yawObject.rotation.y = sp0.yaw;
    } else {
        yawObject.position.set(0, -999, 0);
        if (typeof gunGroup !== 'undefined' && gunGroup) gunGroup.visible = false;
    }

    if (typeof buildMinimapLayer === 'function') buildMinimapLayer();
}

function createConfiguredGLTFLoader() {
    const loader = new THREE.GLTFLoader();
    if (THREE.DRACOLoader) {
        const dracoLoader = new THREE.DRACOLoader();
        dracoLoader.setDecoderPath('draco/');
        loader.setDRACOLoader(dracoLoader);
    }
    if (typeof MeshoptDecoder !== 'undefined' && loader.setMeshoptDecoder) loader.setMeshoptDecoder(MeshoptDecoder);
    return loader;
}

function loadMap(mapKey, onComplete = null) {
    const isBRBoot = Boolean((window.BR && window.BR.enabled) || (typeof localStorage !== 'undefined' && localStorage.getItem('pf_game_mode') === 'BATTLE_ROYALE'));
    if (!isBRBoot && mapKey === 'citymap') {
        console.warn('[map] City Map is not available in Standard mode. Redirecting to Downtown City.');
        mapKey = 'city_1';
    }
    const cfg = TACTICAL_MAPS[mapKey] || TACTICAL_MAPS.range || TACTICAL_MAPS.city_1;
    currentMapKey = cfg.id;
    window.currentMapKey = currentMapKey;
    mapLoadingInProgress = true;
    window.mapLoadingInProgress = true;
    mapReady = false;
    window.mapReady = false;
    if (typeof localStorage !== 'undefined') localStorage.setItem('pf_selected_map', currentMapKey);
    updateMainMenuBackground(currentMapKey);

    const assetKey = 'map_' + cfg.id;
    if (window.AssetLoader && !window.AssetLoader.isDone()) {
        window.AssetLoader.register('maps', assetKey, cfg.name);
    }

    const fallback = (why) => {
        console.warn('[map] ' + why + ' - falling back to built-in Shooting Range map.');
        buildShootingRangeMap();
        mapReady = true;
        window.mapReady = true;
        mapLoadingInProgress = false;
        window.mapLoadingInProgress = false;
        if (window.AssetLoader && !window.AssetLoader.isDone()) {
            window.AssetLoader.recordLoaded('maps', assetKey, 'Built-in Shooting Range', false);
        }
        if (onComplete) onComplete(false);
    };

    if (cfg.isProcedural || !cfg.url) {
        clearCurrentCustomMap();
        buildShootingRangeMap();
        mapReady = true;
        window.mapReady = true;
        mapLoadingInProgress = false;
        window.mapLoadingInProgress = false;
        if (window.AssetLoader && !window.AssetLoader.isDone()) {
            window.AssetLoader.recordLoaded('maps', assetKey, cfg.name, true);
        }
        console.log(`[map] Procedural tactical map loaded: ${cfg.name}`);
        if (onComplete) onComplete(true);
        return;
    }

    if (!THREE.GLTFLoader) { fallback('GLTFLoader missing'); return; }
    mapLoadingInProgress = true;
    window.mapLoadingInProgress = true;

    const mapUrl = (cfg.url && !cfg.url.startsWith('map/') && !cfg.url.startsWith('/') && !cfg.url.startsWith('http'))
        ? ('map/' + cfg.url)
        : cfg.url;

    let retriesLeft = 4;
    const doLoadMap = () => {
        const loader = createConfiguredGLTFLoader();
        loader.load(mapUrl, (gltf) => {
            try {
                applyCustomMap(gltf.scene, cfg);
                mapReady = true;
                window.mapReady = true;
                mapLoadingInProgress = false;
                window.mapLoadingInProgress = false;
                if (window.AssetLoader && !window.AssetLoader.isDone()) {
                    window.AssetLoader.recordLoaded('maps', assetKey, cfg.name, true);
                }
                console.log(`[map] Tactical map loaded: ${cfg.name} (${cfg.sizeLabel})`);
                if (onComplete) onComplete(true);
            } catch (err) {
                console.error('[map] Map setup failed:', err);
                clearCurrentCustomMap();
                mapLoadingInProgress = false;
                window.mapLoadingInProgress = false;
                fallback('map setup failed');
            }
        }, () => {}, (err) => {
            if (retriesLeft > 0) {
                const delayMs = [800, 1500, 2500, 3500][4 - retriesLeft] || 1200;
                console.warn(`[map] Network error loading ${mapUrl}, retrying in ${delayMs}ms (${retriesLeft} retries left)...`);
                retriesLeft--;
                setTimeout(doLoadMap, delayMs);
                return;
            }
            mapLoadingInProgress = false;
            window.mapLoadingInProgress = false;
            fallback('could not load ' + mapUrl);
        });
    };
    doLoadMap();
}

function updateMainMenuBackground() {}
window.updateMainMenuBackground = updateMainMenuBackground;

/* --- Weapon Construction, Muzzle Flash & Optics --- */
const gunGroup = new THREE.Group();
gunGroup.visible = false;
camera.add(gunGroup);
assignGunViewmodelLayer(gunGroup);

function initMap() {
    loadMap(currentMapKey);
}
initMap();

function buildSleekMuzzleFlash(muzzleY, muzzleZ, muzzleX = 0) {
    const muzzleFlashGroup = new THREE.Group();
    muzzleFlashGroup.name = 'muzzleFlash';
    muzzleFlashGroup.position.set(muzzleX, muzzleY, muzzleZ - 0.04);
    muzzleFlashGroup.visible = false;
    const spikeMat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false });
    const coreMat = new THREE.MeshBasicMaterial({ color: 0xfffbeb, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
    for (let i = 0; i < 4; i++) {
        const angle = (i * Math.PI) / 2 + Math.PI / 4;
        const spike = new THREE.Mesh(new THREE.ConeGeometry(0.009, 0.065, 5), spikeMat);
        spike.rotation.z = angle;
        spike.position.set(Math.cos(angle + Math.PI / 2) * 0.028, Math.sin(angle + Math.PI / 2) * 0.028, -0.02);
        muzzleFlashGroup.add(spike);
    }
    const forwardJet = new THREE.Mesh(new THREE.ConeGeometry(0.014, 0.09, 6), coreMat);
    forwardJet.rotation.x = -Math.PI / 2;
    forwardJet.position.set(0, 0, -0.045);
    muzzleFlashGroup.add(forwardJet);
    const fLight = new THREE.PointLight(0xffaa33, 0, 3.5, 2.0);
    fLight.name = 'muzzleLight';
    registerSceneLight(fLight);
    muzzleFlashGroup.add(fLight);
    return muzzleFlashGroup;
}

const MUZZLE_MODEL_DIR = 'models/attachments/muzzles/';
const MUZZLE_GLB = {
    m4a1:      { suppressor: { file: 'silencers/556_silence.glb',      length: 0.23,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/556_muzzle_brake.glb', length: 0.11,  y: 0, overlap: 0.010 } },
    scarl:     { suppressor: { file: 'silencers/556_silence.glb',      length: 0.23,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/556_muzzle_brake.glb', length: 0.11,  y: 0, overlap: 0.010 } },
    scarh:     { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.24,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    akm:       { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.24,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    famas:     { suppressor: { file: 'silencers/556_silence.glb',      length: 0.23,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/556_muzzle_brake.glb', length: 0.11,  y: 0, overlap: 0.010 } },
    aug:       { suppressor: { file: 'silencers/556_silence.glb',      length: 0.23,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/556_muzzle_brake.glb', length: 0.11,  y: 0, overlap: 0.010 } },
    mp5:       { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.235, y: 0, overlap: 0.020 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.10,  y: 0, overlap: 0.010 } },
    mp5k:      { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.235, y: 0, overlap: 0.000 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.10,  y: 0, overlap: 0.000 } },
    p90:       { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.22,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.10,  y: 0, overlap: 0.010 } },
    ump45:     { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.235, y: 0, overlap: 0.020 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.10,  y: 0, overlap: 0.010 } },
    svd:       { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.26,  y: 0, overlap: 0.020 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.12,  y: 0, overlap: 0.010 } },
    m249:      { suppressor: { file: 'silencers/556_silence.glb',      length: 0.24,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/556_muzzle_brake.glb', length: 0.12,  y: 0, overlap: 0.010 } },
    AWP:       { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.26,  y: 0, overlap: 0.020 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.12,  y: 0, overlap: 0.010 } },
    barrett:   { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.28,  y: 0, overlap: 0.020 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.14,  y: 0, overlap: 0.010 } },
    g17:       { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.18,  y: 0, overlap: 0.012 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.09,  y: 0, overlap: 0.010 } },
    deagle:    { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.19,  y: 0, overlap: 0.012 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.095, y: 0, overlap: 0.010 } },
    uzi:       { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.20,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.10,  y: 0, overlap: 0.010 } },
    revolver:  { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.18,  y: 0, overlap: 0.012 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.09,  y: 0, overlap: 0.010 } },
    fiveseven: { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.18,  y: 0, overlap: 0.012 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.09,  y: 0, overlap: 0.010 } },
    m9:        { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.18,  y: 0, overlap: 0.012 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.09,  y: 0, overlap: 0.010 } },
    tec9:      { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.20,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.10,  y: 0, overlap: 0.010 } },
    skorpion:  { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.20,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.10,  y: 0, overlap: 0.010 } },
    m1911:     { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.18,  y: 0, overlap: 0.012 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.09,  y: 0, overlap: 0.010 } },
    bar:       { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.24,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    thompson:  { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.23,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.10,  y: 0, overlap: 0.010 } },
    g3:        { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.24,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    m16:       { suppressor: { file: 'silencers/556_silence.glb',      length: 0.23,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/556_muzzle_brake.glb', length: 0.11,  y: 0, overlap: 0.010 } },
    mosin:     { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.25,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    g36:       { suppressor: { file: 'silencers/556_silence.glb',      length: 0.23,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/556_muzzle_brake.glb', length: 0.11,  y: 0, overlap: 0.010 } },
    rpd:       { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.24,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    mk14:      { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.24,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    pkm:       { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.25,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.12,  y: 0, overlap: 0.010 } },
    lynx:      { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.28,  y: 0, overlap: 0.020 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.14,  y: 0, overlap: 0.010 } },
    mcx:       { brake:      { file: 'muzzle brakes/556_muzzle_brake.glb', length: 0.11,  y: 0, overlap: 0.010 } },
    marlin1895:{ suppressor: { file: 'silencers/ak_silence.glb',       length: 0.24,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    aa12:      { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.24,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    ace32:     { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.23,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    ak109:     { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.23,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    m200:      { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.28,  y: 0, overlap: 0.020 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.14,  y: 0, overlap: 0.010 } },
    dp28:      { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.25,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.12,  y: 0, overlap: 0.010 } },
    g36c:      { suppressor: { file: 'silencers/556_silence.glb',      length: 0.22,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/556_muzzle_brake.glb', length: 0.11,  y: 0, overlap: 0.010 } },
    groza1:    { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.23,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    hcar:      { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.25,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.12,  y: 0, overlap: 0.010 } },
    hk33:      { suppressor: { file: 'silencers/556_silence.glb',      length: 0.23,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/556_muzzle_brake.glb', length: 0.11,  y: 0, overlap: 0.010 } },
    m14:       { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.24,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    m60:       { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.25,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.12,  y: 0, overlap: 0.010 } },
    mk47:      { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.23,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    sl8:       { suppressor: { file: 'silencers/556_silence.glb',      length: 0.24,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/556_muzzle_brake.glb', length: 0.11,  y: 0, overlap: 0.010 } },
    trg42:     { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.26,  y: 0, overlap: 0.020 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.13,  y: 0, overlap: 0.010 } },
    dsr1:      { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.26,  y: 0, overlap: 0.020 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.13,  y: 0, overlap: 0.010 } },
    vector:    { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.22,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.10,  y: 0, overlap: 0.010 } },
    fnfal:     { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.24,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    l34a1:     { suppressor: { file: 'silencers/smg_silence.glb',      length: 0.22,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/smg_muzzle_brake.glb', length: 0.10,  y: 0, overlap: 0.010 } },
    beryl:     { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.23,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } },
    an94:      { suppressor: { file: 'silencers/ak_silence.glb',       length: 0.23,  y: 0, overlap: 0.015 },
                 brake:      { file: 'muzzle brakes/ak_muzzle_brake.glb',  length: 0.11,  y: 0, overlap: 0.010 } }
};
const MUZZLE_AXIS = { m4a1: { x: 0, y: -0.0057 }, mp5: { x: 0.0044, y: 0.0651 }, mp5k: { x: 0.0085, y: 0.0463 }, mp5sd: null, scarl: { x: 0.0076, y: 0.0165 }, scarh: { x: 0.0000, y: 0.0313 }, akm: { x: -0.0101, y: 0.0660 }, famas: { x: 0.0000, y: 0.0266 }, aug: { x: 0, y: 0.0204 }, p90: { x: 0.0000, y: -0.0461 }, ump45: { x: 0.0059, y: 0.0384 }, svd: { x: -0.0161, y: 0.0635 }, m249: { x: -0.0141, y: -0.0320 }, bar: { x: -0.0240, y: 0.0751 }, barrett: { x: 0.0000, y: 0.0140 }, toz34: { x: 0.0000, y: 0.0754 }, thompson: { x: 0.0009, y: 0.0874 }, g3: { x: 0.0007, y: 0.0501 }, m16: { x: 0.0000, y: 0.0176 }, mosin: { x: -0.0112, y: 0.0763 }, g36: { x: -0.0027, y: 0.0374 }, rpd: { x: 0.0134, y: 0.0897 }, mk14: { x: -0.0097, y: 0.0822 }, pkm: { x: 0.0065, y: 0.0572 }, lynx: { x: -0.0027, y: 0.0653 }, mcx: { x: 0, y: 0.0718 }, marlin1895: { x: 0, y: 0.080 }, deagle: null, m1911: null, fiveseven: null, m9: null, tec9: { x: 0.0062, y: 0.030 }, skorpion: { x: 0, y: 0.028 }, rpg: null, AWP: null, revolver: { x: 0, y: 0.0317 }, asval: null, vss: null, sr3m: null, beryl: { x: 0.0000, y: 0.0676 }, dsr1: { x: 0.0000, y: 0.0860 }, an94: { x: 0.0000, y: 0.0701 } };
MUZZLE_AXIS['tec-9'] = MUZZLE_AXIS.tec9;
MUZZLE_AXIS['scar-h'] = MUZZLE_AXIS.scarh;
MUZZLE_AXIS['five-seven'] = MUZZLE_AXIS.fiveseven;
MUZZLE_AXIS['ak47'] = MUZZLE_AXIS.akm;
MUZZLE_AXIS['beretta'] = MUZZLE_AXIS.m9;
MUZZLE_AXIS['magnum'] = MUZZLE_AXIS.revolver;
MUZZLE_AXIS['bar_m1918'] = MUZZLE_AXIS.bar;
MUZZLE_AXIS['barm1918'] = MUZZLE_AXIS.bar;
MUZZLE_AXIS['mosin_nagant'] = MUZZLE_AXIS.mosin;
MUZZLE_AXIS['m16a1'] = MUZZLE_AXIS.m16;
MUZZLE_AXIS['m16a4'] = MUZZLE_AXIS.m16;
MUZZLE_AXIS['mk14ebr'] = MUZZLE_AXIS.mk14;
MUZZLE_AXIS['gm6'] = MUZZLE_AXIS.lynx;
MUZZLE_AXIS['gm6_lynx'] = MUZZLE_AXIS.lynx;
MUZZLE_AXIS['sig_mcx'] = MUZZLE_AXIS.mcx;
MUZZLE_AXIS['mcx_spear'] = MUZZLE_AXIS.mcx;
MUZZLE_AXIS['marlin'] = MUZZLE_AXIS.marlin1895;
MUZZLE_AXIS['marlin_1895'] = MUZZLE_AXIS.marlin1895;
MUZZLE_AXIS['marlin_1895_gbl'] = MUZZLE_AXIS.marlin1895;
MUZZLE_AXIS['marlin_1895_sbl'] = MUZZLE_AXIS.marlin1895;
MUZZLE_AXIS['dsr'] = MUZZLE_AXIS.dsr1;
MUZZLE_AXIS['dsr-1'] = MUZZLE_AXIS.dsr1;
MUZZLE_AXIS['dsr_1'] = MUZZLE_AXIS.dsr1;
MUZZLE_AXIS['an-94'] = MUZZLE_AXIS.an94;
MUZZLE_AXIS['an_94'] = MUZZLE_AXIS.an94;
MUZZLE_AXIS['abakan'] = MUZZLE_AXIS.an94;
const _muzzleAxisCache = {};
const muzzleTemplates = {};
const muzzleDeviceMat = new THREE.MeshStandardMaterial({ color: 0x1b2027, roughness: 0.38, metalness: 0.85, side: THREE.DoubleSide });
function buildMuzzleTemplate(gltfScene, cfg) {
    // The models are authored pointing along +X (rear cap at low X, bore end at high X).
    gltfScene.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(gltfScene);
    const size = bb.getSize(new THREE.Vector3()), c = bb.getCenter(new THREE.Vector3());
    gltfScene.traverse(o => { if (o.isMesh) { o.material = muzzleDeviceMat; o.castShadow = false; o.receiveShadow = false; } });
    // pivot at the rear-centre of the device, +X forward
    const inner = new THREE.Group();
    inner.add(gltfScene);
    gltfScene.position.set(-bb.min.x, -c.y, -c.z);
    // +X -> -Z (the gun's forward), then scale to the requested length
    const rot = new THREE.Group();
    rot.rotation.y = Math.PI / 2;
    rot.add(inner);
    const root = new THREE.Group();
    root.scale.setScalar(cfg.length / size.x);
    root.add(rot);
    root.userData.length = cfg.length;
    return root;
}
function loadMuzzleModels() {
    if (!THREE.GLTFLoader) { console.warn('[muzzle] GLTFLoader missing - using procedural muzzle devices'); return; }
    const loader = new THREE.GLTFLoader();
    Object.keys(MUZZLE_GLB).forEach(gun => Object.keys(MUZZLE_GLB[gun]).forEach(type => {
        const muzzleId = 'muzzle_' + gun + '_' + type;
        const muzzleName = 'Muzzle: ' + gun.toUpperCase() + ' ' + type.toUpperCase();
        if (window.AssetLoader) window.AssetLoader.register('models', muzzleId, muzzleName);

        const cfg = MUZZLE_GLB[gun][type];
        loader.load(MUZZLE_MODEL_DIR + cfg.file, (gltf) => {
            try {
                muzzleTemplates[gun + '/' + type] = buildMuzzleTemplate(gltf.scene, cfg);
                // refresh the gun in hand / loadout preview if it is showing this very device
                if (loadouts[gun] && loadouts[gun].muzzle === type) {
                    if (gun === currentWeaponKey) rebuildWeaponMesh();
                    if (typeof updateLoadoutViewer === 'function') updateLoadoutViewer();
                }
                if (window.AssetLoader) window.AssetLoader.recordLoaded('models', muzzleId, muzzleName, true);
            } catch (e) {
                console.warn('[muzzle] could not process ' + cfg.file, e);
                if (window.AssetLoader) window.AssetLoader.recordLoaded('models', muzzleId, muzzleName, false);
            }
        }, undefined, () => {
            console.warn('[muzzle] could not load ' + MUZZLE_MODEL_DIR + cfg.file + ' - using procedural ' + type);
            if (window.AssetLoader) window.AssetLoader.recordLoaded('models', muzzleId, muzzleName, false);
        });
    }));
}

function measureBarrelAxis(group, barrelTipZ) {
    group.updateMatrixWorld(true);
    const xs = [], ys = [], v = new THREE.Vector3();
    (function walk(o) {
        if (!o.visible) return;
        if (o.isMesh && o.geometry && o.geometry.attributes.position) {
            const pos = o.geometry.attributes.position;
            for (let i = 0; i < pos.count; i++) {
                v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
                if (v.z <= barrelTipZ + 0.07 && v.z >= barrelTipZ - 0.03 && Math.abs(v.x) < 0.05 && v.y > -0.10 && v.y < 0.12) { xs.push(v.x); ys.push(v.y); }
            }
        }
        o.children.forEach(walk);
    })(group);
    if (ys.length < 12) return null;
    const med = (a) => { a.sort((p, q) => p - q); return a[a.length >> 1]; };
    return { x: med(xs), y: med(ys) };
}
function makeMuzzleGlb(gunType, type, barrelTipZ, gunGroup) {
    const tpl = muzzleTemplates[gunType + '/' + type];
    if (!tpl) return null;
    const cfg = MUZZLE_GLB[gunType] && MUZZLE_GLB[gunType][type];
    if (!cfg) return null;
    let axis = MUZZLE_AXIS[gunType];
    if (!axis) {
        const key = gunType + '|' + barrelTipZ;
        if (_muzzleAxisCache[key] === undefined) {
            _muzzleAxisCache[key] = measureBarrelAxis(gunGroup, barrelTipZ);
            console.log('[muzzle] ' + gunType + ' barrel axis measured from the model: ' + (_muzzleAxisCache[key]
                ? 'x=' + _muzzleAxisCache[key].x.toFixed(4) + ' y=' + _muzzleAxisCache[key].y.toFixed(4)
                : 'not found, using y=0.02 (set MUZZLE_AXIS.' + gunType + ' by hand if it looks off)'));
        }
        axis = _muzzleAxisCache[key] || { x: 0, y: 0.02 };
    }
    const dev = tpl.clone(true);
    dev.name = 'muzzleDevice';
    dev.position.set(axis.x, axis.y + (cfg.y || 0), barrelTipZ + (cfg.overlap || 0));
    dev.userData.axisY = axis.y + (cfg.y || 0);
    return dev;
}

/* Where the underbarrel grip hangs, per weapon (game units, gun space).
   y = height of the rail the grip hangs from, z = centre of the grip's mounting plate (more negative = closer to the muzzle).
   Weapons not listed use the default (y -0.065, z -0.36). Nudge these numbers to fine-tune a gun. */
const GRIP_ANCHOR = {
    m4a1:      { x:  0.0000, y: -0.046, z: -0.300 },  // under the front third of the handguard
    scarl:     { x:  0.0076, y: -0.012, z: -0.420 },  // under the lower Picatinny rail
    scarh:     { x:  0.0000, y: -0.0161, z: -0.400 },  // under the lower Picatinny rail
    akm:       { x: -0.0101, y:  0.035, z: -0.540 },  // under the wooden lower handguard, clear of curved 30-round mag
    famas:     { x:  0.0000, y: -0.003, z: -0.500 },  // under the forward ribbed polymer forend
    aug:       { y: -0.015, z: -0.500 },  // under the forward receiver/rail where the folding grip was
    AWP:       { y:  0.013, z: -0.464 },  // under the chassis forend
    barrett:   { x:  0.0000, y: -0.0050, z: -0.600 },  // under the vented forend
    svd:       { x: -0.0050, y:  0.0650, z: -0.550 },  // under the wooden handguard
    m249:      { x: -0.0120, y: -0.0620, z: -0.580 },  // on lower handguard rail, in front of 200-round ammo box
    bar:       { x:  0.0000, y:  0.0100, z: -0.460 },  // under the wooden forend ahead of the 20-round box mag
    toz34:     { x:  0.0000, y:  0.0560, z: -0.460 }, // under the wooden forend, towards its front
    benellim4: { y: -0.003, z: -0.500 }, // under the pump forend (the skeleton grip's plate is wide, so keep it well inside the forend)
    spas12:    { x:  0.0000, y:  0.0050, z: -0.480 },
    mp5:       { x:  0.0044, y:  0.032, z: -0.520 },  // under the wide ribbed handguard, safely ahead of curved 9mm mag
    mp5k:      { x:  0.0085, y:  0.007, z: -0.485 }, // hangs from the underside of the barrel sleeve, ahead of the handguard and magwell
    mp5sd:     { x: -0.0014, y:  0.028, z: -0.500 },
    p90:       { x:  0.0000, y: -0.1650, z: -0.400 },
    ump45:     { x:  0.0059, y:  0.0109, z: -0.520 },
    thompson:  { x:  0.0009, y: -0.0220, z: -0.480 },
    g3:        { x:  0.0007, y:  0.0360, z: -0.500 },
    m16:       { x:  0.0000, y:  0.0300, z: -0.480 },
    mosin:     { x: -0.0112, y:  0.0280, z: -0.520 },
    g36:       { x: -0.0027, y:  0.0120, z: -0.460 },
    rpd:       { x:  0.0134, y:  0.0150, z: -0.500 },
    mk14:      { x: -0.0097, y:  0.0250, z: -0.500 },
    pkm:       { x:  0.0065, y:  0.0140, z: -0.540 },
    lynx:      { x: -0.0027, y:  0.0200, z: -0.560 },
    mcx:       { x:  0.0000, y:  0.0420, z: -0.606 },
    marlin1895:{ x:  0.0000, y:  0.0450, z: -0.660 },
    aa12:      { x:  0.0000, y:  0.0050, z: -0.520 },
    ace32:     { x:  0.0000, y:  0.0150, z: -0.480 },
    ak109:     { x:  0.0000, y:  0.0200, z: -0.520 },
    m200:      { x:  0.0000, y:  0.0150, z: -0.580 },
    dp28:      { x:  0.0000, y:  0.0150, z: -0.520 },
    g36c:      { x:  0.0000, y:  0.0120, z: -0.450 },
    groza1:    { x:  0.0000, y:  0.0100, z: -0.420 },
    groza4:    { x:  0.0000, y:  0.0100, z: -0.420 },
    hcar:      { x:  0.0000, y:  0.0120, z: -0.520 },
    hk33:      { x:  0.0000, y:  0.0150, z: -0.500 },
    honeybadger:{ x: 0.0000, y:  0.0150, z: -0.440 },
    m14:       { x:  0.0000, y:  0.0250, z: -0.520 },
    m60:       { x:  0.0000, y:  0.0100, z: -0.540 },
    mk47:      { x:  0.0000, y:  0.0150, z: -0.480 },
    sl8:       { x:  0.0000, y:  0.0150, z: -0.500 },
    trg42:     { x:  0.0000, y:  0.0200, z: -0.560 },
    dsr1:      { x:  0.0000, y:  0.0420, z: -0.760 },
    vector:    { x:  0.0000, y:  0.0100, z: -0.400 },
    fnfal:     { x:  0.0000, y:  0.0150, z: -0.520 },
    l34a1:     { x:  0.0000, y:  0.0250, z: -0.460 },
    asval:     { x:  0.0000, y:  0.0550, z: -0.560 },
    vss:       { x:  0.0000, y:  0.0500, z: -0.540 },
    sr3m:      { x:  0.0000, y:  0.0400, z: -0.580 },
    beryl:     { x:  0.0000, y:  0.0473, z: -0.620 },
    an94:      { x:  0.0000, y:  0.0235, z: -0.600 }
};
GRIP_ANCHOR['tec-9'] = GRIP_ANCHOR.tec9;
GRIP_ANCHOR['scar-h'] = GRIP_ANCHOR.scarh;
GRIP_ANCHOR['five-seven'] = GRIP_ANCHOR.fiveseven;
GRIP_ANCHOR['ak47'] = GRIP_ANCHOR.akm;
GRIP_ANCHOR['beretta'] = GRIP_ANCHOR.m9;
GRIP_ANCHOR['magnum'] = GRIP_ANCHOR.revolver;
GRIP_ANCHOR['bar_m1918'] = GRIP_ANCHOR.bar;
GRIP_ANCHOR['barm1918'] = GRIP_ANCHOR.bar;
GRIP_ANCHOR['mosin_nagant'] = GRIP_ANCHOR.mosin;
GRIP_ANCHOR['m16a1'] = GRIP_ANCHOR.m16;
GRIP_ANCHOR['m16a4'] = GRIP_ANCHOR.m16;
GRIP_ANCHOR['mk14ebr'] = GRIP_ANCHOR.mk14;
GRIP_ANCHOR['gm6'] = GRIP_ANCHOR.lynx;
GRIP_ANCHOR['gm6_lynx'] = GRIP_ANCHOR.lynx;
GRIP_ANCHOR['sig_mcx'] = GRIP_ANCHOR.mcx;
GRIP_ANCHOR['mcx_spear'] = GRIP_ANCHOR.mcx;
GRIP_ANCHOR['marlin'] = GRIP_ANCHOR.marlin1895;
GRIP_ANCHOR['marlin_1895'] = GRIP_ANCHOR.marlin1895;
GRIP_ANCHOR['marlin_1895_gbl'] = GRIP_ANCHOR.marlin1895;
GRIP_ANCHOR['marlin_1895_sbl'] = GRIP_ANCHOR.marlin1895;
GRIP_ANCHOR['fn_fal'] = GRIP_ANCHOR.fnfal;
GRIP_ANCHOR['fal'] = GRIP_ANCHOR.fnfal;
GRIP_ANCHOR['sterling'] = GRIP_ANCHOR.l34a1;
GRIP_ANCHOR['as_val'] = GRIP_ANCHOR.asval;
GRIP_ANCHOR['as-val'] = GRIP_ANCHOR.asval;
GRIP_ANCHOR['vss_vintorez'] = GRIP_ANCHOR.vss;
GRIP_ANCHOR['sr-3m'] = GRIP_ANCHOR.sr3m;
GRIP_ANCHOR['sr3_m'] = GRIP_ANCHOR.sr3m;
GRIP_ANCHOR['beryl-m762'] = GRIP_ANCHOR.beryl;
GRIP_ANCHOR['beryl_m762'] = GRIP_ANCHOR.beryl;
GRIP_ANCHOR['m762'] = GRIP_ANCHOR.beryl;
GRIP_ANCHOR['dsr'] = GRIP_ANCHOR.dsr1;
GRIP_ANCHOR['dsr-1'] = GRIP_ANCHOR.dsr1;
GRIP_ANCHOR['dsr_1'] = GRIP_ANCHOR.dsr1;
GRIP_ANCHOR['an-94'] = GRIP_ANCHOR.an94;
GRIP_ANCHOR['an_94'] = GRIP_ANCHOR.an94;
GRIP_ANCHOR['abakan'] = GRIP_ANCHOR.an94;

/* Weapons without a detachable box magazine cannot take the drum: it is not offered in the
   attachment UI for them (toz34 = break-action, benellim4/spas12 = tube, mosin = internal, revolver = cylinder, rpg = rocket, bayonet/karambit = melee). */
const NO_DETACHABLE_MAG = { toz34: true, benellim4: true, spas12: true, mosin: true, mosin_nagant: true, marlin1895: true, marlin: true, marlin_1895: true, marlin_1895_gbl: true, marlin_1895_sbl: true, revolver: true, rpg: true, bayonet: true, karambit: true };

/* Per-gun drum magwell overrides (game units, gun space): x/z = centre of the magwell mouth,
   y = height of its top rim. Everything else is derived from the gun model's own magazine nodes. */
const MAG_ANCHOR = {
    m249:  { x: 0.000, y: -0.058, z: -0.150 },  // belt-fed: no box-mag nodes in the model, seat the drum between the ammo box and the trigger group
    uzi:   { x: 0.000, y: -0.006, z: -0.190 },  // mag sits inside the pistol grip; the extracted mag group is too coarse to trust
    beryl: { x: 0.000, y:  0.035, z: -0.418 },
    dsr1:  { x: 0.000, y:  0.040, z: -0.260 },
    an94:  { x: 0.002, y:  0.038, z: -0.375 }
};
MAG_ANCHOR['dsr'] = MAG_ANCHOR.dsr1;
MAG_ANCHOR['dsr-1'] = MAG_ANCHOR.dsr1;
MAG_ANCHOR['dsr_1'] = MAG_ANCHOR.dsr1;
MAG_ANCHOR['an-94'] = MAG_ANCHOR.an94;
MAG_ANCHOR['an_94'] = MAG_ANCHOR.an94;
MAG_ANCHOR['abakan'] = MAG_ANCHOR.an94;

/* Insertion point for the drum, derived from the gun's own (normally invisible) magazine nodes.
   The GLB builders leave the reload clips at their end, where the full magazine is seated in the
   magwell, so the union box gives the magwell mouth: centre x/z + top y. */
function measureMagAnchor(glbBuild, gunGroup) {
    const anim = glbBuild && glbBuild.anim;
    if (!anim) return null;
    const nodes = (anim.fullMags && anim.fullMags.length) ? anim.fullMags : (anim.emptyMags || []);
    if (!nodes.length) return null;
    gunGroup.updateMatrixWorld(true);
    const box = new THREE.Box3();
    nodes.forEach((n) => {
        const b = new THREE.Box3().setFromObject(n);
        if (!b.isEmpty()) box.union(b);
    });
    if (box.isEmpty()) return null;
    return {
        x: (box.min.x + box.max.x) / 2,
        y: box.max.y,
        z: (box.min.z + box.max.z) / 2
    };
}

function createProceduralWeapon(gunType = currentWeaponKey, loadout = currentLoadout) {
    if (WEAPONS[gunType] && WEAPONS[gunType].type === 'MELEE' && typeof buildMeleeMesh === 'function') return buildMeleeMesh(gunType, loadout);
    // pistols, Uzi, and RPG cannot take stocks or underbarrel grips
    if (WEAPONS[gunType] && (WEAPONS[gunType].type === 'SECONDARY' || WEAPONS[gunType].type === 'UTILITY')) loadout = Object.assign({}, loadout, { stock: 'standard', handle: 'none' });
    const group = new THREE.Group();
    const gunmetalMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.45, metalness: 0.7 });
    const darkSteelMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.85 });
    const polymerMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.6, metalness: 0.2 });
    const factionMat = new THREE.MeshStandardMaterial({ color: WEAPONS[gunType]?.color || 0x38bdf8, metalness: 0.8, roughness: 0.35 });

    let barrelTipZ = -0.75; let railCenterZ = -0.06; let railY = 0.08;
    let stockStartZ = 0.30; let magY = -0.12; let magZ = -0.08;
    let handleX = 0; let handleY = -0.065; let handleZ = -0.36;

    const WEAPON_DIMS = {
        m4a1:      { barrelTipZ: loadout.muzzle === 'none' ? -0.67 : -0.63, railCenterZ: 0.0,   railY: loadout.scope !== 'iron' ? 0.05 : 0.104, adsY: M4A1_IRON_AIM_Y,      adsX: M4A1_ADS_X,      adsZ: M4A1_ADS_Z, hipZ: -0.48 },
        scarl:     { barrelTipZ: -0.72, railCenterZ: -0.22, railY: 0.065, adsY: SCARL_IRON_AIM_Y,     adsX: SCARL_ADS_X,     adsZ: SCARL_ADS_Z, hipZ: -0.28 },
        scarh:     { barrelTipZ: -0.74, railCenterZ: -0.22, railY: 0.0681, adsY: SCARH_IRON_AIM_Y,     adsX: SCARH_ADS_X,     adsZ: SCARH_ADS_Z, hipZ: -0.20 },
        akm:       { barrelTipZ: -0.78, railCenterZ: -0.235, railY: 0.0906, adsY: AKM_IRON_AIM_Y,       adsX: AKM_ADS_X,       adsZ: AKM_ADS_Z, hipZ: -0.28 },
        famas:     { barrelTipZ: -0.68, railCenterZ: -0.29, railY: 0.1250, adsY: FAMAS_IRON_AIM_Y,     adsX: FAMAS_ADS_X,     adsZ: FAMAS_ADS_Z },
        aug:       { barrelTipZ: -0.74, railCenterZ: -0.28, railY: 0.120, adsY: AUG_IRON_AIM_Y,       adsX: AUG_ADS_X,       adsZ: AUG_ADS_Z, hipZ: -0.22 },
        AWP:       { barrelTipZ: -1.10, railCenterZ: -0.10, railY: 0.095, adsY: AWP_IRON_AIM_Y,       adsX: AWP_ADS_X,       adsZ: AWP_ADS_Z },
        barrett:   { barrelTipZ: -1.25, railCenterZ: -0.390, railY: 0.0588, adsY: BARRETT_IRON_AIM_Y,   adsX: BARRETT_ADS_X,   adsZ: BARRETT_ADS_Z, hipZ: -0.20 },
        mp5:       { barrelTipZ: -0.58, railCenterZ: -0.28, railY: 0.0860, adsY: MP5_IRON_AIM_Y,       adsX: MP5_ADS_X,       adsZ: MP5_ADS_Z, hipZ: -0.28 },
        mp5k:      { barrelTipZ: -0.564, railCenterZ: -0.20, railY: 0.1041, adsY: MP5K_IRON_AIM_Y,      adsX: MP5K_ADS_X,      adsZ: MP5K_ADS_Z },
        mp5sd:     { barrelTipZ: -0.68, railCenterZ: -0.32, railY: 0.094, adsY: MP5SD_IRON_AIM_Y,     adsX: MP5SD_ADS_X,     adsZ: MP5SD_ADS_Z,     hipX: 0.18, hipY: -0.20, hipZ: -0.18 },
        p90:       { barrelTipZ: -0.52, railCenterZ: -0.400, railY: 0.1128, adsY: P90_IRON_AIM_Y,       adsX: P90_ADS_X,       adsZ: P90_ADS_Z },
        ump45:     { barrelTipZ: -0.65, railCenterZ: -0.365, railY: 0.0932, adsY: UMP45_IRON_AIM_Y,     adsX: UMP45_ADS_X,     adsZ: UMP45_ADS_Z, hipZ: -0.20 },
        svd:       { barrelTipZ: -1.05, railCenterZ: -0.25, railY: 0.0920, adsY: SVD_IRON_AIM_Y,       adsX: SVD_ADS_X,       adsZ: SVD_ADS_Z,       hipX: 0.18, hipY: -0.20, hipZ: -0.12, hipRotX: 0.035 },
        toz34:     { barrelTipZ: -0.95, railCenterZ: -0.350, railY: 0.0908, adsY: TOZ34_IRON_AIM_Y,     adsX: TOZ34_ADS_X,     adsZ: TOZ34_ADS_Z, hipZ: -0.22 },
        benellim4: { barrelTipZ: -0.88, railCenterZ: -0.08, railY: 0.090, adsY: BENELLIM4_IRON_AIM_Y, adsX: BENELLIM4_ADS_X, adsZ: BENELLIM4_ADS_Z, hipZ: -0.22 },
        spas12:    { barrelTipZ: -0.90, railCenterZ: -0.22, railY: 0.081, adsY: SPAS12_IRON_AIM_Y,    adsX: SPAS12_ADS_X,    adsZ: SPAS12_ADS_Z, hipX: 0.18, hipY: -0.19, hipZ: -0.10 },
        g17:       { barrelTipZ: -0.14, railCenterZ: -0.05, railY: 0.0375, adsY: G17_IRON_AIM_Y,       adsX: G17_ADS_X,       adsZ: G17_ADS_Z,       hipX: 0.18, hipY: -0.16, hipZ: -0.28 },
        deagle:    { barrelTipZ: -0.145, railCenterZ: -0.055, railY: 0.040, adsY: DEAGLE_IRON_AIM_Y,    adsX: DEAGLE_ADS_X,    adsZ: DEAGLE_ADS_Z,    hipX: 0.18, hipY: -0.16, hipZ: -0.28 },
        m1911:     { barrelTipZ: -0.140, railCenterZ: -0.050, railY: 0.038, adsY: M1911_IRON_AIM_Y,     adsX: M1911_ADS_X,     adsZ: M1911_ADS_Z,     hipX: 0.18, hipY: -0.17, hipZ: -0.34 },
        fiveseven: { barrelTipZ: -0.110, railCenterZ: -0.04, railY: 0.028, adsY: FIVESEVEN_IRON_AIM_Y, adsX: FIVESEVEN_ADS_X, adsZ: FIVESEVEN_ADS_Z, hipX: 0.18, hipY: -0.16, hipZ: -0.28 },
        m9:        { barrelTipZ: -0.14, railCenterZ: -0.05, railY: 0.0375, adsY: M9_IRON_AIM_Y,        adsX: M9_ADS_X,        adsZ: M9_ADS_Z,        hipX: 0.16, hipY: -0.15, hipZ: -0.20 },
        tec9:      { barrelTipZ: -0.115, railCenterZ: -0.04, railY: 0.030, adsY: TEC9_IRON_AIM_Y,      adsX: TEC9_ADS_X,      adsZ: TEC9_ADS_Z,      hipX: 0.18, hipY: -0.16, hipZ: -0.29 },
        skorpion:  { barrelTipZ: -0.16, railCenterZ: -0.06, railY: 0.040, adsY: SKORPION_IRON_AIM_Y,  adsX: SKORPION_ADS_X,  adsZ: SKORPION_ADS_Z,  hipX: 0.16, hipY: -0.15, hipZ: -0.22 },
        m249:      { barrelTipZ: -0.96, railCenterZ: -0.28, railY: 0.0415, adsY: M249_IRON_AIM_Y,      adsX: M249_ADS_X,      adsZ: M249_ADS_Z, hipZ: -0.28 },
        bar:       { barrelTipZ: -0.92, railCenterZ: -0.22, railY: 0.105, adsY: BAR_IRON_AIM_Y,       adsX: BAR_ADS_X,       adsZ: BAR_ADS_Z,  hipZ: -0.32 },
        thompson:  { barrelTipZ: -0.70, railCenterZ: -0.22, railY: 0.110, adsY: THOMPSON_IRON_AIM_Y,  adsX: THOMPSON_ADS_X,  adsZ: THOMPSON_ADS_Z, hipZ: -0.24 },
        g3:        { barrelTipZ: -0.82, railCenterZ: -0.26, railY: 0.084, adsY: G3_IRON_AIM_Y,        adsX: G3_ADS_X,        adsZ: G3_ADS_Z, hipZ: -0.24 },
        m16:       { barrelTipZ: -0.82, railCenterZ: -0.22, railY: 0.107, adsY: M16_IRON_AIM_Y,       adsX: M16_ADS_X,       adsZ: M16_ADS_Z, hipZ: -0.24 },
        mosin:     { barrelTipZ: -0.98, railCenterZ: -0.32, railY: 0.082, adsY: MOSIN_IRON_AIM_Y,     adsX: MOSIN_ADS_X,     adsZ: MOSIN_ADS_Z, hipZ: 0.06 },
        g36:       { barrelTipZ: -0.74, railCenterZ: -0.24, railY: 0.124, adsY: G36_IRON_AIM_Y,       adsX: G36_ADS_X,       adsZ: G36_ADS_Z, hipZ: -0.24 },
        rpd:       { barrelTipZ: -0.90, railCenterZ: -0.22, railY: 0.087, adsY: RPD_IRON_AIM_Y,       adsX: RPD_ADS_X,       adsZ: RPD_ADS_Z, hipZ: -0.24 },
        mk14:      { barrelTipZ: -0.82, railCenterZ: -0.336, railY: 0.109, adsY: MK14_IRON_AIM_Y,      adsX: MK14_ADS_X,      adsZ: MK14_ADS_Z, hipZ: -0.22 },
        pkm:       { barrelTipZ: -0.98, railCenterZ: -0.24, railY: 0.115, adsY: PKM_IRON_AIM_Y,       adsX: PKM_ADS_X,       adsZ: PKM_ADS_Z, hipZ: -0.24 },
        lynx:      { barrelTipZ: -1.05, railCenterZ: -0.40, railY: 0.120, adsY: LYNX_IRON_AIM_Y,      adsX: LYNX_ADS_X,      adsZ: LYNX_ADS_Z, hipZ: 0.02 },
        mcx:       { barrelTipZ: -0.78, railCenterZ: -0.36, railY: 0.1150, adsY: MCX_IRON_AIM_Y,       adsX: MCX_ADS_X,       adsZ: MCX_ADS_Z, hipZ: -0.06 },
        marlin1895:{ barrelTipZ: -0.94, railCenterZ: -0.42, railY: 0.0750, adsY: MARLIN1895_IRON_AIM_Y,adsX: MARLIN1895_ADS_X,adsZ: MARLIN1895_ADS_Z, hipZ: 0.02 },
        aa12:      { barrelTipZ: -0.96, railCenterZ: -0.52, railY: 0.0400, adsY: AA12_IRON_AIM_Y,      adsX: AA12_ADS_X,      adsZ: AA12_ADS_Z,      hipZ: -0.18 },
        ace32:     { barrelTipZ: -0.82, railCenterZ: -0.44, railY: 0.0969, adsY: ACE32_IRON_AIM_Y,     adsX: ACE32_ADS_X,     adsZ: ACE32_ADS_Z,     hipZ: -0.22 },
        ak109:     { barrelTipZ: -0.88, railCenterZ: -0.34, railY: 0.0939, adsY: AK109_IRON_AIM_Y,     adsX: AK109_ADS_X,     adsZ: AK109_ADS_Z,     hipZ: -0.22 },
        m200:      { barrelTipZ: -1.22, railCenterZ: -0.40, railY: 0.0552, adsY: M200_IRON_AIM_Y,      adsX: M200_ADS_X,      adsZ: M200_ADS_Z,      hipZ: -0.10 },
        dp28:      { barrelTipZ: -1.10, railCenterZ: -0.48, railY: 0.1110, adsY: DP28_IRON_AIM_Y,      adsX: DP28_ADS_X,      adsZ: DP28_ADS_Z,      hipZ: -0.20 },
        g36c:      { barrelTipZ: -0.72, railCenterZ: -0.34, railY: 0.1172, adsY: G36C_IRON_AIM_Y,      adsX: G36C_ADS_X,      adsZ: G36C_ADS_Z,      hipZ: -0.22 },
        groza1:    { barrelTipZ: -0.66, railCenterZ: -0.42, railY: 0.1280, adsY: GROZA1_IRON_AIM_Y,    adsX: GROZA1_ADS_X,    adsZ: GROZA1_ADS_Z,    hipZ: -0.20 },
        groza4:    { barrelTipZ: -0.72, railCenterZ: -0.34, railY: 0.1240, adsY: GROZA4_IRON_AIM_Y,    adsX: GROZA4_ADS_X,    adsZ: GROZA4_ADS_Z,    hipZ: -0.20 },
        hcar:      { barrelTipZ: -1.02, railCenterZ: -0.46, railY: 0.0740, adsY: HCAR_IRON_AIM_Y,      adsX: HCAR_ADS_X,      adsZ: HCAR_ADS_Z,      hipZ: -0.20 },
        hk33:      { barrelTipZ: -0.92, railCenterZ: -0.46, railY: 0.0935, adsY: HK33_IRON_AIM_Y,      adsX: HK33_ADS_X,      adsZ: HK33_ADS_Z,      hipZ: -0.22 },
        honeybadger:{ barrelTipZ: -0.68, railCenterZ: -0.34, railY: 0.0874, adsY: HONEYBADGER_IRON_AIM_Y, adsX: HONEYBADGER_ADS_X, adsZ: HONEYBADGER_ADS_Z, hipZ: -0.20 },
        m14:       { barrelTipZ: -1.04, railCenterZ: -0.52, railY: 0.0915, adsY: M14_IRON_AIM_Y,       adsX: M14_ADS_X,       adsZ: M14_ADS_Z,       hipZ: -0.18 },
        m60:       { barrelTipZ: -1.04, railCenterZ: -0.28, railY: 0.0880, adsY: M60_IRON_AIM_Y,       adsX: M60_ADS_X,       adsZ: M60_ADS_Z,       hipZ: -0.22 },
        mk47:      { barrelTipZ: -0.82, railCenterZ: -0.28, railY: 0.1150, adsY: MK47_IRON_AIM_Y,      adsX: MK47_ADS_X,      adsZ: MK47_ADS_Z,      hipZ: -0.22 },
        sl8:       { barrelTipZ: -0.98, railCenterZ: -0.50, railY: 0.0910, adsY: SL8_IRON_AIM_Y,       adsX: SL8_ADS_X,       adsZ: SL8_ADS_Z,       hipZ: -0.20 },
        trg42:     { barrelTipZ: -1.08, railCenterZ: -0.34, railY: 0.1150, adsY: TRG42_IRON_AIM_Y,     adsX: TRG42_ADS_X,     adsZ: TRG42_ADS_Z,     hipY: -0.20, hipZ: -0.08 },
        dsr1:      { barrelTipZ: -1.04, railCenterZ: -0.48, railY: 0.1150, stockStartZ: -0.18, adsY: DSR1_IRON_AIM_Y,      adsX: DSR1_ADS_X,      adsZ: DSR1_ADS_Z,      hipY: -0.20, hipZ: -0.08 },
        vector:    { barrelTipZ: -0.62, railCenterZ: -0.24, railY: 0.1150, adsY: VECTOR_IRON_AIM_Y,    adsX: VECTOR_ADS_X,    adsZ: VECTOR_ADS_Z,    hipZ: -0.22 },
        fnfal:     { barrelTipZ: -1.08, railCenterZ: -0.48, railY: 0.0975, adsY: FNFAL_IRON_AIM_Y,     adsX: FNFAL_ADS_X,     adsZ: FNFAL_ADS_Z,     hipZ: -0.18 },
        l34a1:     { barrelTipZ: -0.84, railCenterZ: -0.40, railY: 0.0918, adsY: L34A1_IRON_AIM_Y,     adsX: L34A1_ADS_X,     adsZ: L34A1_ADS_Z,     hipZ: -0.22 },
        asval:     { barrelTipZ: -0.88, railCenterZ: -0.40, railY: 0.1172, adsY: ASVAL_IRON_AIM_Y,     adsX: ASVAL_ADS_X,     adsZ: ASVAL_ADS_Z,     hipZ: -0.20 },
        vss:       { barrelTipZ: -0.89, railCenterZ: -0.40, railY: 0.1060, adsY: VSS_IRON_AIM_Y,       adsX: VSS_ADS_X,       adsZ: VSS_ADS_Z,       hipZ: -0.20 },
        sr3m:      { barrelTipZ: -0.96, railCenterZ: -0.40, railY: 0.1070, adsY: SR3M_IRON_AIM_Y,      adsX: SR3M_ADS_X,      adsZ: SR3M_ADS_Z,      hipZ: -0.20 },
        beryl:     { barrelTipZ: -0.94, railCenterZ: -0.35, railY: 0.1120, adsY: BERYL_IRON_AIM_Y,     adsX: BERYL_ADS_X,     adsZ: BERYL_ADS_Z,     hipZ: -0.22 },
        an94:      { barrelTipZ: -0.90, railCenterZ: -0.35, railY: 0.1067, adsY: AN94_IRON_AIM_Y,      adsX: AN94_ADS_X,      adsZ: AN94_ADS_Z,      hipZ: -0.22 },
        uzi:       { barrelTipZ: -0.17, railCenterZ: -0.05, railY: 0.0425, adsY: UZI_IRON_AIM_Y,       adsX: UZI_ADS_X,       adsZ: UZI_ADS_Z,       hipX: 0.18, hipY: -0.16, hipZ: -0.30 },
        revolver:  { barrelTipZ: -0.145, railCenterZ: -0.07, railY: 0.041, adsY: REVOLVER_IRON_AIM_Y, adsX: REVOLVER_ADS_X,  adsZ: REVOLVER_ADS_Z,  hipX: 0.16, hipY: -0.15, hipZ: -0.20 },
        rpg:       { barrelTipZ: -0.78, railCenterZ: -0.10, railY: 0.105, adsY: RPG_IRON_AIM_Y,       adsX: RPG_ADS_X,       adsZ: RPG_ADS_Z, hipZ: -0.36 }
    };
    WEAPON_DIMS['tec-9'] = WEAPON_DIMS.tec9;
    WEAPON_DIMS['scar-h'] = WEAPON_DIMS.scarh;
    WEAPON_DIMS['five-seven'] = WEAPON_DIMS.fiveseven;
    WEAPON_DIMS['ak47'] = WEAPON_DIMS.akm;
    WEAPON_DIMS['beretta'] = WEAPON_DIMS.m9;
    WEAPON_DIMS['magnum'] = WEAPON_DIMS.revolver;
    WEAPON_DIMS['bar_m1918'] = WEAPON_DIMS.bar;
    WEAPON_DIMS['barm1918'] = WEAPON_DIMS.bar;
    WEAPON_DIMS['mosin_nagant'] = WEAPON_DIMS.mosin;
    WEAPON_DIMS['m16a1'] = WEAPON_DIMS.m16;
    WEAPON_DIMS['m16a4'] = WEAPON_DIMS.m16;
    WEAPON_DIMS['mk14ebr'] = WEAPON_DIMS.mk14;
    WEAPON_DIMS['gm6'] = WEAPON_DIMS.lynx;
    WEAPON_DIMS['gm6_lynx'] = WEAPON_DIMS.lynx;
    WEAPON_DIMS['sig_mcx'] = WEAPON_DIMS.mcx;
    WEAPON_DIMS['mcx_spear'] = WEAPON_DIMS.mcx;
    WEAPON_DIMS['marlin'] = WEAPON_DIMS.marlin1895;
    WEAPON_DIMS['marlin_1895'] = WEAPON_DIMS.marlin1895;
    WEAPON_DIMS['marlin_1895_gbl'] = WEAPON_DIMS.marlin1895;
    WEAPON_DIMS['marlin_1895_sbl'] = WEAPON_DIMS.marlin1895;
    WEAPON_DIMS['aa-12'] = WEAPON_DIMS.aa12;
    WEAPON_DIMS['ace_32'] = WEAPON_DIMS.ace32;
    WEAPON_DIMS['ak-109'] = WEAPON_DIMS.ak109;
    WEAPON_DIMS['cheytac_m200'] = WEAPON_DIMS.m200;
    WEAPON_DIMS['cheytac'] = WEAPON_DIMS.m200;
    WEAPON_DIMS['dp-28'] = WEAPON_DIMS.dp28;
    WEAPON_DIMS['groza-1'] = WEAPON_DIMS.groza1;
    WEAPON_DIMS['groza'] = WEAPON_DIMS.groza1;
    WEAPON_DIMS['groza_4'] = WEAPON_DIMS.groza4;
    WEAPON_DIMS['groza-4'] = WEAPON_DIMS.groza4;
    WEAPON_DIMS['honey_badger'] = WEAPON_DIMS.honeybadger;
    WEAPON_DIMS['mk47_mutant'] = WEAPON_DIMS.mk47;
    WEAPON_DIMS['trg-42'] = WEAPON_DIMS.trg42;
    WEAPON_DIMS['dsr'] = WEAPON_DIMS.dsr1;
    WEAPON_DIMS['dsr-1'] = WEAPON_DIMS.dsr1;
    WEAPON_DIMS['dsr_1'] = WEAPON_DIMS.dsr1;
    WEAPON_DIMS['kriss_vector'] = WEAPON_DIMS.vector;
    WEAPON_DIMS['fn_fal'] = WEAPON_DIMS.fnfal;
    WEAPON_DIMS['fal'] = WEAPON_DIMS.fnfal;
    WEAPON_DIMS['sterling'] = WEAPON_DIMS.l34a1;
    WEAPON_DIMS['as_val'] = WEAPON_DIMS.asval;
    WEAPON_DIMS['as-val'] = WEAPON_DIMS.asval;
    WEAPON_DIMS['vss_vintorez'] = WEAPON_DIMS.vss;
    WEAPON_DIMS['sr-3m'] = WEAPON_DIMS.sr3m;
    WEAPON_DIMS['sr3_m'] = WEAPON_DIMS.sr3m;
    WEAPON_DIMS['beryl-m762'] = WEAPON_DIMS.beryl;
    WEAPON_DIMS['beryl_m762'] = WEAPON_DIMS.beryl;
    WEAPON_DIMS['m762'] = WEAPON_DIMS.beryl;
    WEAPON_DIMS['an-94'] = WEAPON_DIMS.an94;
    WEAPON_DIMS['an_94'] = WEAPON_DIMS.an94;
    WEAPON_DIMS['abakan'] = WEAPON_DIMS.an94;

    const dims = WEAPON_DIMS[gunType] || WEAPON_DIMS.m4a1;
    if (GRIP_ANCHOR[gunType]) {
        handleX = GRIP_ANCHOR[gunType].x || 0;
        handleY = GRIP_ANCHOR[gunType].y;
        handleZ = GRIP_ANCHOR[gunType].z;
    }
    const useGlb = typeof buildAnyWeaponGlb === 'function' && hasGlbTemplate(gunType);
    let glbBuild = null;

    if (useGlb) {
        glbBuild = buildAnyWeaponGlb(gunType, loadout);
        barrelTipZ = dims.barrelTipZ;
        railCenterZ = dims.railCenterZ;
        railY = dims.railY;
        group.add(glbBuild.node);
    } else {
        barrelTipZ = dims.barrelTipZ;
        railCenterZ = dims.railCenterZ;
        railY = dims.railY;
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.55), gunmetalMat);
        const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.40, 12), darkSteelMat);
        barrel.rotation.x = Math.PI / 2; barrel.position.set(0, 0.02, -0.45);
        group.add(body, barrel);
    }

    const muzzleType = loadout.muzzle || 'none';
    const hasBuiltInSuppressor = Boolean(glbBuild && glbBuild.node.userData.builtInSuppressor);
    const glbMuzzle = (!hasBuiltInSuppressor && typeof makeMuzzleGlb === 'function' && (muzzleType === 'suppressor' || muzzleType === 'brake')) ? makeMuzzleGlb(gunType, muzzleType, barrelTipZ, group) : null;
    const muzzleAxisX = MUZZLE_AXIS[gunType] ? MUZZLE_AXIS[gunType].x : 0;
    const muzzleAxisY = MUZZLE_AXIS[gunType] ? MUZZLE_AXIS[gunType].y : 0.02;
    let muzzleNode = null;
    if (glbMuzzle) {
        muzzleNode = glbMuzzle;
        group.add(glbMuzzle);
    } else if (muzzleType === 'suppressor' && !hasBuiltInSuppressor) {
        const can = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.28, 14), darkSteelMat);
        can.rotation.x = Math.PI / 2; can.position.set(muzzleAxisX, muzzleAxisY, barrelTipZ - 0.14);
        muzzleNode = can;
        group.add(can);
    } else if (muzzleType === 'compensator') {
        const comp = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.038, 0.10), factionMat);
        comp.position.set(muzzleAxisX, muzzleAxisY, barrelTipZ - 0.05);
        muzzleNode = comp;
        group.add(comp);
    } else if (muzzleType === 'brake') {
        const brake = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.024, 0.12, 8), darkSteelMat);
        brake.rotation.x = Math.PI / 2; brake.position.set(muzzleAxisX, muzzleAxisY, barrelTipZ - 0.06);
        muzzleNode = brake;
        group.add(brake);
    } else if (!useGlb) {
        const hider = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.018, 0.06, 8), darkSteelMat);
        hider.rotation.x = Math.PI / 2; hider.position.set(muzzleAxisX, muzzleAxisY, barrelTipZ - 0.03);
        muzzleNode = hider;
        group.add(hider);
    }

    const scopeType = loadout.scope || 'iron';
    const opticGroup = new THREE.Group(); opticGroup.name = 'optic';
    group.userData.adsAimY = railY + (scopeType === 'iron' ? 0.06 : 0.055);
    group.userData.scopeType = scopeType;
    group.userData.muzzleZ = barrelTipZ - (glbMuzzle ? glbMuzzle.userData.length : (hasBuiltInSuppressor ? 0.18 : (loadout.muzzle && loadout.muzzle !== 'none' ? 0.14 : 0)));
    group.userData.muzzleY = glbMuzzle ? glbMuzzle.userData.axisY : muzzleAxisY;
    group.userData.muzzleX = muzzleAxisX;

    if (useGlb) {
        if (scopeType === 'iron' || scopeType === 'pso1') {
            if (scopeType === 'pso1' && gunType === 'svd') {
                group.userData.adsAimY = (typeof SVD_PSO1_AIM_Y !== 'undefined') ? SVD_PSO1_AIM_Y : 0.1304;
                group.userData.adsX = (typeof SVD_PSO1_ADS_X !== 'undefined') ? SVD_PSO1_ADS_X : 0.0197;
                group.userData.adsZ = (typeof SVD_PSO1_ADS_Z !== 'undefined') ? SVD_PSO1_ADS_Z : -0.04;
            } else if (scopeType === 'pso1' && (gunType === 'vss' || gunType === 'vss_vintorez')) {
                group.userData.adsAimY = (typeof VSS_PSO1_AIM_Y !== 'undefined') ? VSS_PSO1_AIM_Y : 0.148;
                group.userData.adsX = (typeof VSS_PSO1_ADS_X !== 'undefined') ? VSS_PSO1_ADS_X : 0.004;
                group.userData.adsZ = (typeof VSS_PSO1_ADS_Z !== 'undefined') ? VSS_PSO1_ADS_Z : -0.04;
            } else {
                group.userData.adsAimY = (glbBuild && glbBuild.anim && typeof glbBuild.anim.adsYOverride === 'number') ? glbBuild.anim.adsYOverride : dims.adsY;
                group.userData.adsX = dims.adsX;
                group.userData.adsZ = dims.adsZ;
            }
        } else {
            group.userData.adsX = dims.adsX;
            group.userData.adsZ = dims.adsZ;
        }
        group.userData.hipZ = dims.hipZ;
        group.userData.hipX = dims.hipX;
        group.userData.hipY = dims.hipY;
        group.userData.hipRotX = dims.hipRotX;
        group.userData.railCenterZ = dims.railCenterZ;
    } else {
        group.userData.adsX = dims.adsX;
        group.userData.adsZ = dims.adsZ;
        group.userData.hipZ = dims.hipZ;
        group.userData.hipX = dims.hipX;
        group.userData.hipY = dims.hipY;
        group.userData.hipRotX = dims.hipRotX;
        group.userData.railCenterZ = dims.railCenterZ;
    }

    if (scopeType === 'reddot' || scopeType === 'acog' || scopeType === 'sniper') {
        const useBuiltInScope = scopeType === 'sniper' && glbBuild && glbBuild.anim.hasScope && glbBuild.anim.scopeShowOn === 'sniper';
        if (!useBuiltInScope) {
            const scopeBuild = buildScopeGlb(scopeType, railY, railCenterZ);
            if (scopeBuild) {
                opticGroup.add(scopeBuild.node);
                const opticOnRail = gunType === 'barrett' && (!glbBuild || !glbBuild.anim || !glbBuild.anim.skinId) && (scopeType === 'reddot' || scopeType === 'acog');
                if (opticOnRail) {
                    group.userData.opticOnRailAds = true;
                    group.userData.adsAimY = railY + (scopeType === 'reddot' ? 0.0658 : 0.0841);
                } else {
                    group.userData.adsAimY = scopeBuild.aimY;
                }
            }
        }
    } else if (scopeType === 'iron' && useGlb && typeof buildWeaponIronSightGlb === 'function') {
        const ironBuild = buildWeaponIronSightGlb(gunType);
        if (ironBuild) {
            group.userData.customIronSight = ironBuild.node;
            const attached = (typeof attachIronSightToGunNode === 'function' && glbBuild)
                ? attachIronSightToGunNode(gunType, group, glbBuild, ironBuild.node)
                : false;
            if (!attached) opticGroup.add(ironBuild.node);
        }
    } else if (!useGlb) {
        const rear = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.035, 0.02), darkSteelMat);
        rear.position.set(0, railY + 0.02, railCenterZ + 0.12);
        const front = new THREE.Mesh(new THREE.BoxGeometry(0.015, 0.04, 0.02), factionMat);
        front.position.set(0, railY + 0.02, barrelTipZ + 0.08);
        opticGroup.add(rear, front);
    }
    group.add(opticGroup);

    let stockNode = null;
    if (dims.stockStartZ !== undefined) stockStartZ = dims.stockStartZ;
    const stockType = (canWeaponChangeStock(gunType) && loadout.stock === 'removed') ? 'removed' : 'standard';
    if (!useGlb && stockType === 'standard') {
        const tubeGroup = new THREE.Group();
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.20, 10), darkSteelMat);
        tube.rotation.x = Math.PI / 2; tube.position.set(0, 0, stockStartZ + 0.10);
        const butt = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.15, 0.16), polymerMat);
        butt.position.set(0, -0.02, stockStartZ + 0.18); tubeGroup.add(tube, butt);
        group.add(tubeGroup);
        stockNode = tubeGroup;
    }

    const magType = loadout.mag || 'standard';
    const drumAllowed = magType === 'drum' && !NO_DETACHABLE_MAG[gunType];
    const magGroup = new THREE.Group(); magGroup.name = 'procmag';
    if (magType === 'extended') {
        if (gunType === 'dsr1' || gunType === 'dsr' || gunType === 'dsr-1' || gunType === 'dsr_1') {
            const dsrMagAnc = MAG_ANCHOR.dsr1;
            const mag = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.22, 0.095), darkSteelMat);
            mag.position.set(dsrMagAnc.x, dsrMagAnc.y - 0.11, dsrMagAnc.z);
            magGroup.add(mag);
        } else {
            const mag = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.35, 0.09), darkSteelMat);
            mag.position.set(0, magY - 0.06, magZ - 0.02); mag.rotation.x = 0.25; magGroup.add(mag);
        }
    } else if (drumAllowed) {
        // real drum model, seated on the magwell derived from the gun's own mag nodes (a few guns need an override)
        const anchor = MAG_ANCHOR[gunType] || measureMagAnchor(glbBuild, group);
        const drumGlb = (typeof buildMagGlb === 'function' && anchor) ? buildMagGlb('drum', anchor) : null;
        if (drumGlb) {
            magGroup.add(drumGlb);
        } else {
            // fallback used only until drum_mag.glb has loaded
            const neck = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.08, 0.07), darkSteelMat);
            neck.position.set(0, magY, magZ);
            const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.10, 0.09, 16), factionMat);
            drum.rotation.z = Math.PI / 2; drum.position.set(0, magY - 0.09, magZ - 0.02); magGroup.add(neck, drum);
        }
    } else if (!useGlb) {
        const mag = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.22, 0.085), polymerMat);
        mag.position.set(0, magY, magZ); mag.rotation.x = 0.2; magGroup.add(mag);
    }
    group.add(magGroup);

    let gripNode = null;
    const handleType = loadout.handle || 'none';
    if (!GRIP_ANCHOR[gunType]) handleZ = Math.max(handleZ, barrelTipZ + 0.18); // short guns (pistols, Uzi): keep the grip under the slide, not floating past the muzzle (guns with an explicit GRIP_ANCHOR are trusted as-is)
    // some models carry their own grip mesh (MP5 stubby): when that one is showing, don't add a second one
    const builtInGrip = glbBuild && glbBuild.node.userData.builtInGrip;
    const gripGlb = (typeof buildGripGlb === 'function' && handleType !== 'none' && handleType !== builtInGrip) ? buildGripGlb(handleType, handleY, handleZ, handleX) : null;
    const gripFallback = { skeleton: 'angled', folding: 'vertical' }[handleType] || handleType; // used only if a grip .glb is missing
    if (handleType !== 'none' && handleType === builtInGrip) {
        /* the model's own grip is already visible */
    } else if (gripGlb) {
        gripNode = gripGlb;
        group.add(gripGlb);
    } else if (gripFallback === 'vertical') {
        const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.020, 0.022, 0.16, 10), darkSteelMat);
        grip.position.set(handleX, handleY - 0.08, handleZ); group.add(grip);
        gripNode = grip;
    } else if (gripFallback === 'angled') {
        const grip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.07, 0.15), factionMat);
        grip.position.set(handleX, handleY - 0.03, handleZ); grip.rotation.x = -0.4; group.add(grip);
        gripNode = grip;
    } else if (gripFallback === 'stubby') {
        const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.018, 0.09, 10), polymerMat);
        grip.position.set(handleX, handleY - 0.045, handleZ); group.add(grip);
        gripNode = grip;
    } else if (!useGlb) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.015, 0.20), darkSteelMat);
        rail.position.set(handleX, handleY, handleZ); group.add(rail);
        gripNode = rail;
    }

    if (loadout && loadout.skin && loadout.skin !== 'default' && typeof window.applyWeaponSkinToModel === 'function') {
        if (loadout.skin === 'hackusation' || (window.CUSTOM_SKIN_FINISHES && window.CUSTOM_SKIN_FINISHES[loadout.skin])) {
            window.applyWeaponSkinToModel(group, gunType, loadout.skin);
        }
    }

    const muzzleFlashNode = buildSleekMuzzleFlash(group.userData.muzzleY, group.userData.muzzleZ, group.userData.muzzleX);
    group.add(muzzleFlashNode);

    const _magAnc = MAG_ANCHOR[gunType] || measureMagAnchor(glbBuild, group);
    group.userData.partAnchors = {
        muzzle: { x: MUZZLE_AXIS[gunType] ? MUZZLE_AXIS[gunType].x : 0, y: group.userData.muzzleY || (MUZZLE_AXIS[gunType] ? MUZZLE_AXIS[gunType].y : 0.02), z: (barrelTipZ + (group.userData.muzzleZ || barrelTipZ)) * 0.5 - 0.02 },
        scope:  { x: MUZZLE_AXIS[gunType] ? MUZZLE_AXIS[gunType].x : 0, y: railY + 0.035, z: railCenterZ },
        handle: { x: handleX, y: handleY - 0.04, z: handleZ },
        mag:    { x: _magAnc ? _magAnc.x : 0, y: (_magAnc ? _magAnc.y - 0.08 : magY - 0.05), z: (_magAnc ? _magAnc.z : (barrelTipZ * 0.24)) },
        stock:  { x: 0, y: 0.01, z: stockStartZ + 0.12 }
    };

    if (glbBuild && glbBuild.node) {
        group.updateMatrixWorld(true);
        const getAnchor = (typeof getGunAttachmentAnchor === 'function')
            ? getGunAttachmentAnchor
            : ((typeof window !== 'undefined' && typeof window.getGunAttachmentAnchor === 'function') ? window.getGunAttachmentAnchor : null);
        const bodyAnchor = getAnchor ? getAnchor(gunType, glbBuild, 'body') : glbBuild.node;
        const muzzleAnchor = (getAnchor ? getAnchor(gunType, glbBuild, 'muzzle') : null) || bodyAnchor;

        if (bodyAnchor && bodyAnchor !== group) {
            if (muzzleNode && muzzleNode.parent) {
                muzzleAnchor.attach(muzzleNode);
            }
            if (gripNode && gripNode.parent) {
                bodyAnchor.attach(gripNode);
            }
            if (stockNode && stockNode.parent) {
                bodyAnchor.attach(stockNode);
            }

            if (glbBuild.anim) {
                const bodyAnchorRef = new THREE.Object3D();
                bodyAnchorRef.name = 'bodyAnchorRef';
                group.add(bodyAnchorRef);
                group.updateMatrixWorld(true);
                bodyAnchor.attach(bodyAnchorRef);
                glbBuild.anim.bodyAnchorRef = bodyAnchorRef;

                if (muzzleAnchor === bodyAnchor) {
                    glbBuild.anim.muzzleAnchorRef = bodyAnchorRef;
                } else {
                    const muzzleAnchorRef = new THREE.Object3D();
                    muzzleAnchorRef.name = 'muzzleAnchorRef';
                    group.add(muzzleAnchorRef);
                    group.updateMatrixWorld(true);
                    muzzleAnchor.attach(muzzleAnchorRef);
                    glbBuild.anim.muzzleAnchorRef = muzzleAnchorRef;
                }
            }
        }
    }
    if (muzzleFlashNode) {
        muzzleFlashNode.userData.restPos = muzzleFlashNode.position.clone();
        muzzleFlashNode.userData.flashRollZ = 0;
    }

    if (glbBuild) { weaponAnim = glbBuild.anim; weaponAnim.procMag = weaponAnim.glbMag ? null : magGroup; }
    return group;
}

function rebuildWeaponMesh() {
    weaponAnim = null; gunGroup.clear();
    customGunMesh = createProceduralWeapon(currentWeaponKey, currentLoadout);
    gunGroup.add(customGunMesh);
    assignGunViewmodelLayer(gunGroup);
    gunLayerDirty = false;
    if (customGunMesh && customGunMesh.userData) {
        if (customGunMesh.userData.hipZ !== undefined) gunBasePosZ = customGunMesh.userData.hipZ;
        if (customGunMesh.userData.hipX !== undefined) gunBasePosX = customGunMesh.userData.hipX;
        if (customGunMesh.userData.hipY !== undefined) gunBasePosY = customGunMesh.userData.hipY;
        if (customGunMesh.userData.hipRotX !== undefined) gunBaseRotX = customGunMesh.userData.hipRotX;
    }
    if (currentWeaponKey === 'revolver' && typeof updateRevolverBulletsDisplay === 'function') {
        updateRevolverBulletsDisplay(weaponAnim, ammoClip);
    }
    if (currentWeaponKey === 'rpg' && weaponAnim && weaponAnim.fullMags) {
        const hasWarhead = ammoClip > 0 || (utilityCounts.rpg || 0) > 0;
        weaponAnim.fullMags.forEach(m => { if (m) m.visible = hasWarhead; });
    }
}
rebuildWeaponMesh();
if (typeof loadMuzzleModels === 'function') loadMuzzleModels();
gunGroup.position.set(0.2, -0.22, -0.4);
if (!playerHasDeployed) gunGroup.visible = false;

/* --- Combat Feedback --- */
let muzzleFlashTimer = 0; const MUZZLE_FLASH_DURATION = 0.035;
const MAX_DECALS = 48; let decalIndex = 0; const decalPool = [];
const MAX_SPARKS = 64; let sparkIndex = 0; const sparkPool = [];
const MAX_BLOOD = 32; let bloodIndex = 0; const bloodPool = [];

(function initFeedbackPools() {
    const decalGeo = new THREE.CircleGeometry(0.042, 10);
    const decalMat = new THREE.MeshBasicMaterial({ color: 0x090b10, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
    for (let i = 0; i < MAX_DECALS; i++) {
        const m = new THREE.Mesh(decalGeo, decalMat); m.visible = false; scene.add(m); decalPool.push(m);
    }
    const sparkGeo = new THREE.BoxGeometry(0.018, 0.018, 0.09);
    const sparkMat = new THREE.MeshBasicMaterial({ color: 0xffd966, blending: THREE.AdditiveBlending });
    for (let i = 0; i < MAX_SPARKS; i++) {
        const m = new THREE.Mesh(sparkGeo, sparkMat); m.visible = false; scene.add(m);
        sparkPool.push({ mesh: m, alive: false, age: 0, maxLife: 0.25, velocity: new THREE.Vector3() });
    }
    const bloodGeo = new THREE.SphereGeometry(0.026, 6, 6);
    const bloodMat = new THREE.MeshBasicMaterial({ color: 0x991b1b, transparent: true, opacity: 0.85, depthWrite: false });
    for (let i = 0; i < MAX_BLOOD; i++) {
        const m = new THREE.Mesh(bloodGeo, bloodMat); m.visible = false; scene.add(m);
        bloodPool.push({ mesh: m, alive: false, age: 0, maxLife: 0.24, velocity: new THREE.Vector3() });
    }
})();

function triggerMuzzleFlash() {
    if (!customGunMesh || currentLoadout.muzzle === 'suppressor') return;
    const mf = customGunMesh.getObjectByName('muzzleFlash'); if (!mf) return;
    muzzleFlashTimer = MUZZLE_FLASH_DURATION; mf.visible = true;
    const rollZ = Math.random() * Math.PI * 2;
    const baseScale = isADS ? 0.18 : (0.75 + Math.random() * 0.3);
    mf.scale.setScalar(baseScale);
    const restY = (customGunMesh.userData.muzzleY ?? 0.02) - (isADS ? 0.022 : 0);
    if (mf.userData.restPos) {
        mf.userData.restPos.y = restY;
        mf.userData.flashRollZ = rollZ;
        if (typeof syncAnchoredAttachments === 'function' && typeof weaponAnim !== 'undefined' && weaponAnim) {
            syncAnchoredAttachments(weaponAnim, customGunMesh);
        } else {
            mf.position.y = restY;
            mf.rotation.z = rollZ;
        }
    } else {
        mf.position.y = restY;
        mf.rotation.z = rollZ;
    }
    const l = mf.getObjectByName('muzzleLight'); if (l) l.intensity = isADS ? 0.8 : 3.2;
}

const _vfxTan = new THREE.Vector3();
const _vfxBitan = new THREE.Vector3();
const _vfxLook = new THREE.Vector3();

function triggerImpactVFX(point, normal, hitObj = null, skipPuff = false) {
    const isFlesh = Boolean(hitObj && (hitObj.userData?.botRef || hitObj.userData?.materialType === 'flesh'));
    _vfxTan.set(normal.y, -normal.x, normal.z);
    if (_vfxTan.lengthSq() < 0.001) _vfxTan.set(1, 0, 0);
    _vfxTan.normalize();
    _vfxBitan.crossVectors(normal, _vfxTan).normalize();

    if (isFlesh) {
        for (let i = 0; i < 5; i++) {
            const bp = bloodPool[bloodIndex]; bloodIndex = (bloodIndex + 1) % MAX_BLOOD;
            bp.alive = true; bp.age = 0; bp.maxLife = 0.16 + Math.random() * 0.12;
            bp.mesh.position.copy(point).addScaledVector(normal, 0.02);
            bp.mesh.scale.setScalar(0.8 + Math.random() * 0.6);
            bp.mesh.visible = true;
            const sA = (Math.random() - 0.5) * 1.6, sB = (Math.random() - 0.5) * 1.6, spd = 2.2 + Math.random() * 3.8;
            bp.velocity.copy(normal).addScaledVector(_vfxTan, sA).addScaledVector(_vfxBitan, sB).normalize().multiplyScalar(spd);
        }
        return;
    }

    const decal = decalPool[decalIndex]; decalIndex = (decalIndex + 1) % MAX_DECALS;
    _vfxLook.copy(point).add(normal);
    decal.position.copy(point).addScaledVector(normal, 0.005); decal.lookAt(_vfxLook); decal.visible = true;

    const surface = (typeof surfaceKindFromObject === 'function' && hitObj) ? surfaceKindFromObject(hitObj) : 'concrete';
    if (!skipPuff && window.UX && typeof window.UX.spawnImpactPuff === 'function') {
        try { window.UX.spawnImpactPuff(point, normal, { surface, speed: 0.75 }); } catch (e) {}
    }

    const sparkCount = (surface === 'metal' || surface === 'steel') ? 6 : 2;
    for (let i = 0; i < sparkCount; i++) {
        const sp = sparkPool[sparkIndex]; sparkIndex = (sparkIndex + 1) % MAX_SPARKS;
        sp.alive = true; sp.age = 0; sp.maxLife = 0.14 + Math.random() * 0.12;
        sp.mesh.position.copy(point).addScaledVector(normal, 0.02); sp.mesh.visible = true;
        const sA = (Math.random() - 0.5) * 1.4, sB = (Math.random() - 0.5) * 1.4, spd = 5.5 + Math.random() * 7.5;
        sp.velocity.copy(normal).addScaledVector(_vfxTan, sA).addScaledVector(_vfxBitan, sB).normalize().multiplyScalar(spd);
    }
}

function updateFeedbackPools(dt) {
    if (muzzleFlashTimer > 0) {
        muzzleFlashTimer -= dt;
        const mf = customGunMesh && customGunMesh.getObjectByName('muzzleFlash');
        if (mf) {
            const l = mf.getObjectByName('muzzleLight');
            if (muzzleFlashTimer <= 0) { mf.visible = false; if (l) l.intensity = 0; }
            else if (l) { l.intensity = (isADS ? 0.8 : 3.2) * (muzzleFlashTimer / MUZZLE_FLASH_DURATION); }
        }
    }
    for (let i = 0; i < MAX_SPARKS; i++) {
        const sp = sparkPool[i]; if (!sp.alive) continue;
        sp.age += dt;
        if (sp.age >= sp.maxLife) { sp.alive = false; sp.mesh.visible = false; continue; }
        sp.velocity.y -= 18.0 * dt; sp.mesh.position.addScaledVector(sp.velocity, dt);
        _vfxLook.copy(sp.mesh.position).add(sp.velocity);
        sp.mesh.lookAt(_vfxLook);
    }
    for (let i = 0; i < MAX_BLOOD; i++) {
        const bp = bloodPool[i]; if (!bp.alive) continue;
        bp.age += dt;
        if (bp.age >= bp.maxLife) { bp.alive = false; bp.mesh.visible = false; continue; }
        bp.velocity.y -= 9.5 * dt; bp.mesh.position.addScaledVector(bp.velocity, dt);
    }
    for (let i = 0; i < _laserPool.length; i++) {
        const slot = _laserPool[i];
        if (!slot.active) continue;
        slot.ttl -= dt;
        if (slot.ttl <= 0) {
            slot.active = false;
            slot.mesh.visible = false;
        }
    }
}

function playMechanicalClick(pitchHz = 820) {
    try {
        if (typeof audioCtx !== 'undefined' && audioCtx) {
            const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
            osc.type = 'square'; osc.frequency.setValueAtTime(pitchHz, audioCtx.currentTime);
            gain.gain.setValueAtTime(0.10 * (gameSettings.volume ?? 1), audioCtx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.022);
            osc.connect(gain); gain.connect(audioCtx.destination);
            osc.start(); osc.stop(audioCtx.currentTime + 0.025);
        }
    } catch (e) {}
}

/* --- Ballistics --- */
const activeProjectiles = [];
const ballisticsRay = new THREE.Raycaster();

function spawnBallisticProjectile({ origin, direction, weapon, colorHex, velocityMod = 1.0, rangeMod = 1.0, gravityMod = 1.0, heroicDmgMult = 1.0, longRangeDmgMult = 1.0, usedDevastating = false, bigBulletPrimaryHandled = false, skipPuff = false }) {
    const vel = direction.clone().normalize().multiplyScalar((weapon.muzzleVelocity || 320) * velocityMod);
    const trailAssets = typeof getTracerAssets === 'function' ? getTracerAssets(colorHex) : { geo: { trail: new THREE.CylinderGeometry(0.01,0.01,1), head: new THREE.BoxGeometry() }, trailMat: new THREE.MeshBasicMaterial(), headMat: new THREE.MeshBasicMaterial() };
    const group = new THREE.Group();
    const trail = new THREE.Mesh(trailAssets.geo.trail, trailAssets.trailMat); trail.frustumCulled = false; trail.scale.z = 0.001;
    const head = new THREE.Mesh(trailAssets.geo.head, trailAssets.headMat); head.frustumCulled = false; head.scale.z = 0.001;
    group.add(trail, head); group.position.copy(origin); group.lookAt(origin.clone().add(direction));
    scene.add(group);
    activeProjectiles.push({
        origin: origin.clone(), position: origin.clone(), velocity: vel, gravity: new THREE.Vector3(0, -9.81 * gravityMod, 0),
        age: 0, maxLifetime: 3.5, distanceTraveled: 0,
        damage0: weapon.damage, damage1: weapon.damage1 || Math.round(weapon.damage * 0.65),
        range0: (weapon.range0 || 30) * rangeMod, range1: (weapon.range1 || 105) * rangeMod,
        headMult: weapon.headMult || 1.4, torsoMult: weapon.torsoMult || 1.0,
        heroicDmgMult, longRangeDmgMult, usedDevastating, bigBulletPrimaryHandled, skipPuff,
        group, trail, head
    });
}

function computeBallisticDamage(proj, dist, hitZone) {
    let base;
    if (dist <= proj.range0) base = proj.damage0;
    else if (dist >= proj.range1) base = proj.damage1;
    else { const t = (dist - proj.range0) / Math.max(0.001, proj.range1 - proj.range0); base = THREE.MathUtils.lerp(proj.damage0, proj.damage1, t); }
    if (dist > proj.range0 && proj.longRangeDmgMult && proj.longRangeDmgMult !== 1.0) {
        base *= proj.longRangeDmgMult;
    }
    if (proj.heroicDmgMult && proj.heroicDmgMult !== 1.0) {
        base *= proj.heroicDmgMult;
    }
    const isBR = Boolean(window.BR && (window.BR.enabled || window.BR.active));
    const weaponHeadMult = proj.headMult || 1.4;
    const weaponTorsoMult = proj.torsoMult || 1.0;
    const headMult = isBR ? Math.min(2.4, Math.max(1.4, weaponHeadMult * 0.9)) : weaponHeadMult;
    const torsoMult = isBR ? Math.min(1.15, weaponTorsoMult) : weaponTorsoMult;
    const zoneMult = hitZone === 'head' ? headMult : (hitZone === 'torso' ? torsoMult : 0.85);
    const brMult = isBR ? 0.75 : 1.0;
    return Math.max(1, Math.round(base * zoneMult * brMult));
}

const _balNewPos = new THREE.Vector3();
const _balSegStart = new THREE.Vector3();
const _balDisp = new THREE.Vector3();
const _balRayDir = new THREE.Vector3();
const _balEntryPt = new THREE.Vector3();
const _balEntryNorm = new THREE.Vector3();
const _balDirNorm = new THREE.Vector3();
const _balLookTarget = new THREE.Vector3();
const _balTargets = [];

function updateBallistics(dt) {
    if (dt <= 0 || activeProjectiles.length === 0) return;
    const halfDtSq = 0.5 * dt * dt;
    const isBRMatch = !!(window.BR && (window.BR.enabled || window.BR.active));
    const isHeroicMatch = !!(window.Heroic && window.Heroic.active);
    _balTargets.length = 0;
    for (let i = 0; i < collidableObjects.length; i++) _balTargets.push(collidableObjects[i]);
    for (let i = 0; i < bots.length; i++) {
        const b = bots[i];
        if (isHeroicMatch ? b.heroicMode : (isBRMatch ? (b.isRemote || b.brMode) : (b.isRemote || b.brMode || botsEnabled))) {
            if (b.state !== 'RAGDOLL') {
                for (let j = 0; j < b.ragdollLinks.length; j++) _balTargets.push(b.ragdollLinks[j].mesh);
            }
        }
    }

    for (let i = activeProjectiles.length - 1; i >= 0; i--) {
        const proj = activeProjectiles[i];
        proj.age += dt;
        if (proj.age >= proj.maxLifetime) { scene.remove(proj.group); activeProjectiles.splice(i, 1); continue; }

        _balNewPos.copy(proj.position).addScaledVector(proj.velocity, dt).addScaledVector(proj.gravity, halfDtSq);
        _balSegStart.copy(proj.position);
        let destroyed = false;

        for (let step = 0; step < 3; step++) {
            _balDisp.subVectors(_balNewPos, _balSegStart);
            const remDist = _balDisp.length();
            if (remDist <= 1e-5) break;
            _balRayDir.copy(_balDisp).divideScalar(remDist);

            ballisticsRay.set(_balSegStart, _balRayDir); ballisticsRay.near = 0; ballisticsRay.far = remDist;
            const hits = ballisticsRay.intersectObjects(_balTargets, false);
            if (hits.length === 0) break;

            const hit = hits[0], hitObj = hit.object;
            _balEntryPt.copy(hit.point);
            if (hit.face) _balEntryNorm.copy(hit.face.normal).transformDirection(hitObj.matrixWorld).normalize();
            else _balEntryNorm.copy(_balRayDir).negate();
            const totalDist = proj.origin.distanceTo(_balEntryPt);
            const hitZone = hitObj.userData?.hitZone || 'surface';
            const dmg = computeBallisticDamage(proj, totalDist, hitZone);

            if (hitObj.userData?.glass !== undefined) {
                if (typeof breakGlassPane === 'function') breakGlassPane(hitObj, hit.faceIndex, _balRayDir);
                _balSegStart.copy(_balEntryPt).addScaledVector(_balRayDir, 0.02);
                continue;
            }

            const entryPtCopy = _balEntryPt.clone();
            const entryNormCopy = _balEntryNorm.clone();
            triggerImpactVFX(entryPtCopy, entryNormCopy, hitObj, Boolean(proj.skipPuff));
            if (hitObj.userData?.botRef) {
                if (!proj.bigBulletPrimaryHandled) {
                    hitObj.userData.botRef.takeDamage(dmg, hitZone === 'head', entryPtCopy, hitObj.userData.partName, proj.velocity, false, null, {
                        usedDevastating: Boolean(proj.usedDevastating)
                    });
                }
            } else if (hitObj.userData?.isRangeTarget) {
                const isHead = hitZone === 'head' || !!hitObj.userData.isHead;
                if (typeof showHitmarker === 'function') showHitmarker(isHead, false);
                if (hitObj.userData.targetType === 'gong') {
                    playSteelGongSound(hitObj.userData.gongPitch || 1800);
                } else if (isHead) {
                    if (typeof playHeadshotSound === 'function') playHeadshotSound();
                    else if (typeof playHitmarkerSound === 'function') playHitmarkerSound();
                } else {
                    if (typeof playHitmarkerSound === 'function') playHitmarkerSound();
                }
                if (typeof showDamagePopup === 'function') showDamagePopup(dmg, entryPtCopy, isHead);
                if (typeof hitObj.userData.onHit === 'function') {
                    hitObj.userData.onHit(dmg, entryPtCopy, isHead);
                }
            }
            destroyed = true;
            break;
        }

        if (destroyed) { scene.remove(proj.group); activeProjectiles.splice(i, 1); continue; }
        const stepDist = proj.position.distanceTo(_balNewPos);
        proj.position.copy(_balNewPos); proj.velocity.addScaledVector(proj.gravity, dt); proj.distanceTraveled += stepDist;
        _balDirNorm.copy(proj.velocity).normalize();
        _balLookTarget.copy(proj.position).add(_balDirNorm);
        proj.group.position.copy(proj.position); proj.group.lookAt(_balLookTarget);
        const trailLen = Math.min(3.5, proj.distanceTraveled);
        proj.trail.scale.z = Math.max(0.01, trailLen); proj.head.scale.z = 0.5;
    }
}

/* --- Bots --- */
// Uniform scale applied to every soldier body (AI bots and remote multiplayer players)
const BOT_SCALE = 2.0;

/* --- Bot Line of Sight, Wall Collision & Awareness Raycasters --- */
const _botLosRay = new THREE.Raycaster();
const _botMoveRay = new THREE.Raycaster();
_botMoveRay.firstHitOnly = true;
const _botGroundRay = new THREE.Raycaster();
_botGroundRay.firstHitOnly = true;
const _botEyePos = new THREE.Vector3();
const _botMuzzlePos = new THREE.Vector3();
const _botTargetPos = new THREE.Vector3();
const _botRayDir = new THREE.Vector3();
const _botRevDir = new THREE.Vector3();
const _botFleeDir = new THREE.Vector3();
const _botStepDir = new THREE.Vector3();
const _botLeftVec = new THREE.Vector3();
const _botProbeOrigin = new THREE.Vector3();
const _botHitNormal = new THREE.Vector3();
const _botNormalMat = new THREE.Matrix3();
const _botDownDir = new THREE.Vector3(0, -1, 0);
const _botUpDir = new THREE.Vector3(0, 1, 0);

/* Smoke LOS: uses the volume's grown gameplay radius (0 -> radius over growTime)
   plus a fade margin in its last second. Allocation-free (called per bot/frame). */
const _smokeSeg = new THREE.Vector3();
const _smokeDir = new THREE.Vector3();
const _smokeClosest = new THREE.Vector3();
function isLineBlockedBySmoke(p1, p2) {
    if (!activeSmokes || activeSmokes.length === 0) return false;
    _smokeSeg.subVectors(p2, p1);
    const segLen = _smokeSeg.length();
    if (segLen < 0.001) return false;
    _smokeDir.copy(_smokeSeg).divideScalar(segLen);

    for (let i = 0; i < activeSmokes.length; i++) {
        const s = activeSmokes[i];
        const grow = (s.growTime > 0) ? Math.min(1, s.age / s.growTime) : 1;
        let grownRadius = s.radius * grow;
        const fadeStart = (s.duration || 16) - 1.2;
        if (s.age > fadeStart) grownRadius *= Math.max(0.12, 1 - (s.age - fadeStart) / 1.2);
        if (grownRadius <= 0.05) continue;
        _smokeClosest.subVectors(s.pos, p1);
        const proj = THREE.MathUtils.clamp(_smokeClosest.dot(_smokeDir), 0, segLen);
        _smokeClosest.copy(p1).addScaledVector(_smokeDir, proj);
        if (_smokeClosest.distanceTo(s.pos) < grownRadius * 0.9) {
            return true;
        }
    }
    return false;
}

function _isSolidBotObstacle(obj) {
    if (!obj) return false;
    const ud = obj.userData;
    if (ud && (ud.isGlassBroken || ud.isFoliage || ud.isWater || ud.botRef)) return false;
    return true;
}

function checkBotLineOfSight(botOrigin, targetPos) {
    if (!botOrigin || !targetPos ||
        !Number.isFinite(botOrigin.x) || !Number.isFinite(botOrigin.y) || !Number.isFinite(botOrigin.z) ||
        !Number.isFinite(targetPos.x) || !Number.isFinite(targetPos.y) || !Number.isFinite(targetPos.z)) {
        return { clear: false, hit: null, dist: Infinity };
    }
    if (isLineBlockedBySmoke(botOrigin, targetPos)) {
        return { clear: false, hit: null, dist: 0, blockedBySmoke: true };
    }
    _botRayDir.subVectors(targetPos, botOrigin);
    const dist = _botRayDir.length();
    if (!Number.isFinite(dist)) return { clear: false, hit: null, dist: Infinity };
    if (dist < 0.08) return { clear: true, hit: null, dist };
    _botRayDir.divideScalar(dist);

    // Full sorted raycast (firstHitOnly = false) so a broken glass pane can NEVER mask a solid wall behind it
    _botLosRay.firstHitOnly = false;
    _botLosRay.set(botOrigin, _botRayDir);
    _botLosRay.near = 0.02;
    _botLosRay.far = Math.max(0.05, dist - 0.06);

    const hits = _botLosRay.intersectObjects(collidableObjects, false);
    for (let i = 0; i < hits.length; i++) {
        const hit = hits[i];
        if (!_isSolidBotObstacle(hit.object)) continue;
        return { clear: false, hit, dist };
    }

    // Reverse raycast (target -> bot) catches any single-sided/back-facing wall if bot muzzle is flush with cover
    _botRevDir.copy(_botRayDir).negate();
    _botLosRay.set(targetPos, _botRevDir);
    _botLosRay.near = 0.02;
    _botLosRay.far = Math.max(0.05, dist - 0.06);
    const revHits = _botLosRay.intersectObjects(collidableObjects, false);
    for (let i = 0; i < revHits.length; i++) {
        const hit = revHits[i];
        if (!_isSolidBotObstacle(hit.object)) continue;
        return { clear: false, hit, dist };
    }

    return { clear: true, hit: null, dist };
}

/* Shared solid-wall bot movement with multi-height capsule sweeps, smooth wall-sliding,
   step-up stairs/ramps, and gravity ground-following (used by TDM/FFA, BR, and Heroic bots). */
function moveBotWithCollision(bot, dx, dz, opts) {
    if (!bot || !bot.mesh) return { moved: false, blocked: false };
    const pos = bot.mesh.position;
    if (!Number.isFinite(dx) || !Number.isFinite(dz) ||
        !Number.isFinite(pos.x) || !Number.isFinite(pos.y) || !Number.isFinite(pos.z)) {
        return { moved: false, blocked: false };
    }
    const totalLen = Math.hypot(dx, dz);
    const bounds = (opts && opts.bounds) || MAP_BOUNDS;
    const snapGround = !(opts && opts.snapGround === false);
    const dt = (opts && typeof opts.dt === 'number' && Number.isFinite(opts.dt)) ? opts.dt : 0.016;
    const botScale = (bot.mesh.scale && bot.mesh.scale.y > 0.1) ? bot.mesh.scale.y : BOT_SCALE;
    const radius = Math.max(0.45, Math.min(0.72, 0.34 * botScale + 0.14));
    const probeHeights = [0.38 * botScale, 0.92 * botScale, 1.48 * botScale];
    const maxStepUp = Math.min(0.85, 0.42 * botScale + 0.28);
    const hasColliders = Array.isArray(collidableObjects) && collidableObjects.length > 0;

    const sweepBlocked = (ox, oy, oz, dirX, dirZ, moveDist) => {
        if (!hasColliders) return null;
        _botStepDir.set(dirX, 0, dirZ);
        _botLeftVec.set(-dirZ, 0, dirX);
        const checkFar = moveDist + radius;
        const offsets = [0, radius * 0.62, -radius * 0.62];
        let nearestHit = null;

        for (let h = 0; h < probeHeights.length; h++) {
            const py = oy + probeHeights[h];
            for (let s = 0; s < offsets.length; s++) {
                const side = offsets[s];
                _botProbeOrigin.set(ox + _botLeftVec.x * side, py, oz + _botLeftVec.z * side);
                _botMoveRay.set(_botProbeOrigin, _botStepDir);
                _botMoveRay.near = 0.02;
                _botMoveRay.far = checkFar;
                const hits = _botMoveRay.intersectObjects(collidableObjects, false);
                for (let i = 0; i < hits.length; i++) {
                    const hit = hits[i];
                    if (!_isSolidBotObstacle(hit.object)) continue;
                    // Ignore gently sloped walkable ramps at knee height
                    if (h === 0 && hit.face) {
                        _botNormalMat.getNormalMatrix(hit.object.matrixWorld);
                        _botHitNormal.copy(hit.face.normal).applyMatrix3(_botNormalMat).normalize();
                        if (Math.abs(_botHitNormal.y) > 0.68) continue;
                    }
                    if (!nearestHit || hit.distance < nearestHit.distance) {
                        nearestHit = hit;
                    }
                    break;
                }
            }
        }
        return nearestHit;
    };

    let anyBlocked = false;
    const startX = pos.x;
    const startZ = pos.z;

    if (totalLen > 0.0005) {
        const substeps = Math.max(1, Math.min(4, Math.ceil(totalLen / 0.35)));
        const stepX = dx / substeps;
        const stepZ = dz / substeps;

        for (let st = 0; st < substeps; st++) {
            const slen = Math.hypot(stepX, stepZ);
            if (slen < 0.0001) continue;
            const ux = stepX / slen;
            const uz = stepZ / slen;

            const hit = sweepBlocked(pos.x, pos.y, pos.z, ux, uz, slen);
            if (!hit) {
                pos.x += stepX;
                pos.z += stepZ;
            } else {
                anyBlocked = true;
                // Compute wall normal in XZ and slide smoothly along the wall tangent
                let nx = -ux, nz = -uz;
                if (hit.face && hit.object) {
                    _botNormalMat.getNormalMatrix(hit.object.matrixWorld);
                    _botHitNormal.copy(hit.face.normal).applyMatrix3(_botNormalMat).normalize();
                    const nl = Math.hypot(_botHitNormal.x, _botHitNormal.z);
                    if (nl > 0.05) {
                        nx = _botHitNormal.x / nl;
                        nz = _botHitNormal.z / nl;
                        if (nx * ux + nz * uz > 0) { nx = -nx; nz = -nz; }
                    }
                }
                const dot = stepX * nx + stepZ * nz;
                const slideX = stepX - dot * nx;
                const slideZ = stepZ - dot * nz;
                const slideLen = Math.hypot(slideX, slideZ);
                if (slideLen > 0.004) {
                    const sux = slideX / slideLen;
                    const suz = slideZ / slideLen;
                    if (!sweepBlocked(pos.x, pos.y, pos.z, sux, suz, slideLen)) {
                        pos.x += slideX;
                        pos.z += slideZ;
                    }
                }
            }
        }
    }

    // Gentle 4-way depenetration push-out so bot capsule never stays embedded inside a wall corner
    if (hasColliders) {
        const pushDirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const midY = pos.y + 0.92 * botScale;
        for (let d = 0; d < 4; d++) {
            const pdx = pushDirs[d][0], pdz = pushDirs[d][1];
            _botProbeOrigin.set(pos.x, midY, pos.z);
            _botStepDir.set(pdx, 0, pdz);
            _botMoveRay.set(_botProbeOrigin, _botStepDir);
            _botMoveRay.near = 0.01;
            _botMoveRay.far = radius * 0.85;
            const hits = _botMoveRay.intersectObjects(collidableObjects, false);
            for (let i = 0; i < hits.length; i++) {
                if (!_isSolidBotObstacle(hits[i].object)) continue;
                const pen = radius * 0.85 - hits[i].distance;
                if (pen > 0.01) {
                    pos.x -= pdx * pen;
                    pos.z -= pdz * pen;
                }
                break;
            }
        }
    }

    if (bounds && Number.isFinite(bounds.minX) && Number.isFinite(bounds.maxX) &&
        Number.isFinite(bounds.minZ) && Number.isFinite(bounds.maxZ)) {
        const margin = (opts && typeof opts.boundMargin === 'number' && Number.isFinite(opts.boundMargin)) ? opts.boundMargin : 1.0;
        pos.x = THREE.MathUtils.clamp(pos.x, bounds.minX + margin, bounds.maxX - margin);
        pos.z = THREE.MathUtils.clamp(pos.z, bounds.minZ + margin, bounds.maxZ - margin);
    }

    // Ground follow & step-up (with gravity for ledges; rejects stepping onto sheer walls)
    if (snapGround && hasColliders) {
        const minFloorY = (opts && typeof opts.minFloorY === 'number')
            ? opts.minFloorY
            : ((typeof currentMapConfig !== 'undefined' && currentMapConfig && typeof currentMapConfig.floorY === 'number') ? currentMapConfig.floorY : 0);
        _botProbeOrigin.set(pos.x, pos.y + maxStepUp + 0.25, pos.z);
        _botGroundRay.set(_botProbeOrigin, _botDownDir);
        _botGroundRay.near = 0.02;
        _botGroundRay.far = maxStepUp + 5.5;
        const gHits = _botGroundRay.intersectObjects(collidableObjects, false);
        let targetY = null;
        for (let i = 0; i < gHits.length; i++) {
            const h = gHits[i];
            if (!_isSolidBotObstacle(h.object)) continue;
            if (h.face) {
                _botNormalMat.getNormalMatrix(h.object.matrixWorld);
                _botHitNormal.copy(h.face.normal).applyMatrix3(_botNormalMat).normalize();
                if (Math.abs(_botHitNormal.y) < 0.62) continue;
            }
            targetY = h.point.y;
            break;
        }
        if (targetY !== null) {
            const diff = targetY - pos.y;
            if (diff > maxStepUp) {
                // Too tall to step up (wall ledge) — revert horizontal move
                pos.x = startX;
                pos.z = startZ;
                anyBlocked = true;
            } else if (diff >= -0.18) {
                // Smooth step up stairs/ramps or minor downward slope
                pos.y = targetY;
                bot._fallVy = 0;
            } else {
                // Smooth gravity descent off ledges
                bot._fallVy = Math.min(28, (bot._fallVy || 0) + 22 * dt);
                pos.y = Math.max(targetY, pos.y - bot._fallVy * dt);
                if (pos.y <= targetY + 0.01) bot._fallVy = 0;
            }
        } else if (pos.y < minFloorY) {
            pos.y = minFloorY;
            bot._fallVy = 0;
        }
    }

    const actualMoved = Math.hypot(pos.x - startX, pos.z - startZ);
    return { moved: actualMoved > 0.004, blocked: anyBlocked, dist: actualMoved };
}
if (typeof window !== 'undefined') {
    window.checkBotLineOfSight = checkBotLineOfSight;
    window.moveBotWithCollision = moveBotWithCollision;
}

/* --- Bot Toggle State --- */
let botsEnabled = (typeof localStorage !== 'undefined' && localStorage.getItem('pf_bots_enabled') !== null)
    ? localStorage.getItem('pf_bots_enabled') === 'true'
    : true;

function updateBotToggleUI() {
    const menuStatus = document.getElementById('menu-bots-status');
    if (menuStatus) {
        menuStatus.innerText = botsEnabled ? 'BOTS: ON' : 'BOTS: OFF';
        menuStatus.style.color = botsEnabled ? '#4ade80' : '#ef4444';
    }
    const settingsBtn = document.getElementById('btn-setting-bots');
    if (settingsBtn) {
        settingsBtn.innerText = botsEnabled ? 'ENABLED' : 'DISABLED';
        settingsBtn.style.color = botsEnabled ? '#4ade80' : '#ef4444';
        settingsBtn.style.borderColor = botsEnabled ? 'rgba(74, 222, 128, 0.4)' : 'rgba(239, 68, 68, 0.4)';
    }
}

function setBotsEnabled(enabled) {
    botsEnabled = !!enabled;
    if (typeof localStorage !== 'undefined') {
        localStorage.setItem('pf_bots_enabled', String(botsEnabled));
    }
    bots.forEach(bot => {
        if (bot && bot.mesh && !bot.isRemote && !bot.brMode) {
            bot.mesh.visible = botsEnabled;
            if (bot.hpGroup) bot.hpGroup.visible = botsEnabled;
        }
    });
    updateBotToggleUI();
}

function toggleBots() {
    setBotsEnabled(!botsEnabled);
}

/* --- Shared Tactical Operator Bot Materials --- */
let _botSharedMats = null;
function getBotSharedMaterials() {
    if (_botSharedMats) return _botSharedMats;
    _botSharedMats = {
        bduDark:    new THREE.MeshStandardMaterial({ color: 0x1e2530, roughness: 0.78, metalness: 0.12 }),
        bduPants:   new THREE.MeshStandardMaterial({ color: 0x252e3a, roughness: 0.82, metalness: 0.08 }),
        armorPlate: new THREE.MeshStandardMaterial({ color: 0x2f3a47, roughness: 0.52, metalness: 0.34 }),
        helmet:     new THREE.MeshStandardMaterial({ color: 0x1b232e, roughness: 0.42, metalness: 0.38 }),
        balaclava:  new THREE.MeshStandardMaterial({ color: 0x11161d, roughness: 0.90, metalness: 0.04 }),
        gearPouch:  new THREE.MeshStandardMaterial({ color: 0x3b4450, roughness: 0.72, metalness: 0.16 }),
        leather:    new THREE.MeshStandardMaterial({ color: 0x14181f, roughness: 0.68, metalness: 0.18 }),
        gunMetal:   new THREE.MeshStandardMaterial({ color: 0x1c232d, roughness: 0.36, metalness: 0.74 }),
        gunRail:    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.62 }),
        accentTrim: new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.40, metalness: 0.25, emissive: 0x7c2d12, emissiveIntensity: 0.25 }),
        visorGlow:  new THREE.MeshStandardMaterial({ color: 0x38bdf8, roughness: 0.12, metalness: 0.85, emissive: 0x0ea5e9, emissiveIntensity: 0.9 }),
        nvgLens:    new THREE.MeshBasicMaterial({ color: 0x00ffc8 }),
        opticDot:   new THREE.MeshBasicMaterial({ color: 0x22c55e })
    };
    return _botSharedMats;
}

const FFA_TARGET_KILLS = 30;
const _spatialVec = new THREE.Vector3();
const _spatialRight = new THREE.Vector3();
const _ffaBotEyeTmp = new THREE.Vector3();

function computeSpatialAudioParams(worldPos) {
    if (!worldPos || typeof camera === 'undefined' || !camera || !camera.position) {
        return { pan: 0, volMult: 1.0 };
    }
    _spatialVec.subVectors(worldPos, camera.position);
    const dist = _spatialVec.length();
    if (dist < 0.001) return { pan: 0, volMult: 1.0 };
    _spatialRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    const pan = Math.max(-1, Math.min(1, _spatialVec.dot(_spatialRight) / dist));
    const volMult = Math.max(0.12, Math.min(1.0, 1.0 - (dist - 4) / 55));
    return { pan, volMult };
}

class Bot {
    constructor(name, startPos) {
        this.name = name; this.kills = 0; this.deaths = 0; this.score = 0; this.maxHealth = 100; this.health = 100;
        this.state = 'PATROL'; this.mesh = new THREE.Group(); this.parts = {}; this.ragdollLinks = [];
        this.waypoints = [startPos.clone(), this.getRandomTarget(), this.getRandomTarget()];
        this.currentWaypointIndex = 0; this.patrolSpeed = 4.6; this.strafeSpeed = 5.8;
        this.walkCycle = Math.random() * Math.PI * 2; this.alertTimer = 0; this.strafeDirSign = 1;
        this.strafeSwitchTimer = 0; this.respawnTimer = 0; this.lastShotTime = 0;
        this.blindedTimer = 0; this.recoilKick = 0; this._stuckTimer = 0; this._fallVy = 0;
        this.weaponMesh = null; this.muzzleTip = null;
        // Battle Royale support (see battleRoyale.js / brBots.js): BR bots are routed to the BR
        // engine for update/damage/death, never respawn, and can be temporarily disabled.
        this.brMode = false;
        this.updateDisabled = false;
        this.brData = null;
        this.buildMesh(); this.mesh.scale.setScalar(BOT_SCALE); this.mesh.position.copy(startPos); scene.add(this.mesh);
    }
    buildMesh() {
        this.mesh.clear(); this.parts = {}; this.ragdollLinks = [];
        const M = getBotSharedMaterials();
        // Per-bot cloneable vest material so multiplayer.js can override remote team tint cleanly
        const torsoVestMat = new THREE.MeshStandardMaterial({ color: 0x2b3440, roughness: 0.50, metalness: 0.32 });

        const tagHitbox = (obj, partName, hitZone) => {
            obj.userData = { botRef: this, partName, hitZone, isHead: hitZone === 'head', materialType: 'flesh' };
            return obj;
        };
        const addSub = (parent, geo, mat, partName, hitZone, px, py, pz, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) => {
            const m = new THREE.Mesh(geo, mat);
            m.position.set(px, py, pz);
            if (rx || ry || rz) m.rotation.set(rx, ry, rz);
            if (sx !== 1 || sy !== 1 || sz !== 1) m.scale.set(sx, sy, sz);
            tagHitbox(m, partName, hitZone);
            parent.add(m);
            return m;
        };
        const createPart = (partName, geo, mat, hitZone, localOffset, pivotY = 0) => {
            const g = geo.clone(); if (pivotY !== 0) g.translate(0, pivotY, 0);
            const m = new THREE.Mesh(g, mat); m.position.copy(localOffset);
            tagHitbox(m, partName, hitZone);
            this.mesh.add(m); this.parts[partName] = m;
            this.ragdollLinks.push({ name: partName, mesh: m, defaultLocalPos: localOffset.clone(), velocity: new THREE.Vector3(), angularVelocity: new THREE.Vector3() });
            return m;
        };

        // 1. TORSO — Sculpted Ballistic Plate Carrier, MOLLE Pouches, Collar, Belt & Assault Pack
        const torso = createPart('torso', new THREE.BoxGeometry(0.42, 0.54, 0.23), torsoVestMat, 'torso', new THREE.Vector3(0, 1.07, 0));
        // Upper chest ceramic armor plate & beveled shoulder yoke
        addSub(torso, new THREE.BoxGeometry(0.36, 0.34, 0.055), M.armorPlate, 'torso', 'torso', 0, 0.06, 0.125);
        addSub(torso, new THREE.BoxGeometry(0.34, 0.36, 0.055), M.armorPlate, 'torso', 'torso', 0, 0.05, -0.125);
        addSub(torso, new THREE.BoxGeometry(0.44, 0.08, 0.25), M.armorPlate, 'torso', 'torso', 0, 0.24, 0);
        // High-readability tactical team trim stripes on chest & shoulders
        addSub(torso, new THREE.BoxGeometry(0.24, 0.032, 0.02), M.accentTrim, 'torso', 'torso', 0, 0.16, 0.156);
        addSub(torso, new THREE.BoxGeometry(0.10, 0.024, 0.255), M.accentTrim, 'torso', 'torso', -0.16, 0.275, 0);
        addSub(torso, new THREE.BoxGeometry(0.10, 0.024, 0.255), M.accentTrim, 'torso', 'torso',  0.16, 0.275, 0);
        // 3x Front MOLLE rifle magazine pouches
        for (let i = -1; i <= 1; i++) {
            addSub(torso, new THREE.BoxGeometry(0.085, 0.145, 0.055), M.gearPouch, 'torso', 'torso', i * 0.102, -0.11, 0.145);
            addSub(torso, new THREE.BoxGeometry(0.088, 0.032, 0.06), M.leather, 'torso', 'torso', i * 0.102, -0.05, 0.147);
        }
        // Radio unit + tactical whip antenna on left chest/back
        addSub(torso, new THREE.BoxGeometry(0.065, 0.12, 0.045), M.leather, 'torso', 'torso', -0.17, 0.10, 0.135);
        addSub(torso, new THREE.CylinderGeometry(0.006, 0.009, 0.26, 6), M.gunMetal, 'torso', 'torso', -0.18, 0.34, -0.11, -0.12, 0, 0.06);
        // Armored neck collar & cylindrical balaclava neck
        addSub(torso, new THREE.CylinderGeometry(0.105, 0.125, 0.075, 10), M.armorPlate, 'torso', 'torso', 0, 0.295, 0);
        addSub(torso, new THREE.CylinderGeometry(0.072, 0.082, 0.13, 10), M.balaclava, 'torso', 'torso', 0, 0.35, 0);
        // Utility belt, buckle, hip armor & pelvis block
        addSub(torso, new THREE.BoxGeometry(0.43, 0.085, 0.255), M.leather, 'torso', 'torso', 0, -0.25, 0);
        addSub(torso, new THREE.BoxGeometry(0.085, 0.068, 0.03), M.gunRail, 'torso', 'torso', 0, -0.25, 0.132);
        addSub(torso, new THREE.BoxGeometry(0.36, 0.11, 0.21), M.bduPants, 'torso', 'torso', 0, -0.32, 0);
        addSub(torso, new THREE.BoxGeometry(0.065, 0.12, 0.11), M.gearPouch, 'torso', 'torso', -0.22, -0.24, 0.01);
        addSub(torso, new THREE.BoxGeometry(0.065, 0.12, 0.11), M.gearPouch, 'torso', 'torso',  0.22, -0.24, 0.01);
        // Compact rear assault hydration pack
        addSub(torso, new THREE.BoxGeometry(0.27, 0.35, 0.12), M.bduDark, 'torso', 'torso', 0, 0.04, -0.185);
        addSub(torso, new THREE.BoxGeometry(0.22, 0.13, 0.05), M.gearPouch, 'torso', 'torso', 0, -0.07, -0.25);
        addSub(torso, new THREE.BoxGeometry(0.032, 0.36, 0.135), M.leather, 'torso', 'torso', -0.085, 0.04, -0.185);
        addSub(torso, new THREE.BoxGeometry(0.032, 0.36, 0.135), M.leather, 'torso', 'torso',  0.085, 0.04, -0.185);

        // 2. HEAD — Sculpted Balaclava, Ops-Core FAST Helmet, Glowing Tactical Visor, Comms & Dual NVGs
        const headMesh = createPart('head', new THREE.SphereGeometry(0.132, 14, 12), M.balaclava, 'head', new THREE.Vector3(0, 1.56, 0));
        headMesh.scale.set(0.96, 1.06, 1.02);
        // FAST ballistic helmet dome + rear nape guard + side ARC rails
        addSub(headMesh, new THREE.SphereGeometry(0.156, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.57), M.helmet, 'head', 'head', 0, 0.025, -0.008);
        addSub(headMesh, new THREE.BoxGeometry(0.25, 0.11, 0.11), M.helmet, 'head', 'head', 0, 0.01, -0.10);
        addSub(headMesh, new THREE.BoxGeometry(0.03, 0.045, 0.16), M.gunRail, 'head', 'head', -0.148, 0.045, -0.01);
        addSub(headMesh, new THREE.BoxGeometry(0.03, 0.045, 0.16), M.gunRail, 'head', 'head',  0.148, 0.045, -0.01);
        // Helmet counter-weight battery pack on rear
        addSub(headMesh, new THREE.BoxGeometry(0.10, 0.065, 0.045), M.gearPouch, 'head', 'head', 0, 0.035, -0.162);
        // Wrap-around armored tactical visor / goggles
        addSub(headMesh, new THREE.BoxGeometry(0.245, 0.088, 0.075), M.leather, 'head', 'head', 0, 0.018, 0.105);
        addSub(headMesh, new THREE.BoxGeometry(0.215, 0.058, 0.032), M.visorGlow, 'head', 'head', 0, 0.018, 0.134);
        // Lower half-face respirator mask
        addSub(headMesh, new THREE.BoxGeometry(0.13, 0.082, 0.065), M.armorPlate, 'head', 'head', 0, -0.065, 0.105);
        // Tactical comms headset earcups + boom mic
        addSub(headMesh, new THREE.CylinderGeometry(0.048, 0.048, 0.042, 10), M.leather, 'head', 'head', -0.142, -0.01, -0.01, 0, 0, Math.PI / 2);
        addSub(headMesh, new THREE.CylinderGeometry(0.048, 0.048, 0.042, 10), M.leather, 'head', 'head',  0.142, -0.01, -0.01, 0, 0, Math.PI / 2);
        addSub(headMesh, new THREE.BoxGeometry(0.018, 0.018, 0.11), M.gunMetal, 'head', 'head', -0.105, -0.062, 0.065, 0, 0.45, 0);
        // Forehead NVG shroud + dual-tube optics flipped up
        addSub(headMesh, new THREE.BoxGeometry(0.065, 0.055, 0.038), M.gunMetal, 'head', 'head', 0, 0.118, 0.135, -0.25, 0, 0);
        addSub(headMesh, new THREE.CylinderGeometry(0.021, 0.023, 0.085, 8), M.gunMetal, 'head', 'head', -0.034, 0.155, 0.155, Math.PI * 0.34, 0, 0);
        addSub(headMesh, new THREE.CylinderGeometry(0.021, 0.023, 0.085, 8), M.gunMetal, 'head', 'head',  0.034, 0.155, 0.155, Math.PI * 0.34, 0, 0);
        addSub(headMesh, new THREE.CylinderGeometry(0.015, 0.015, 0.01, 8), M.nvgLens, 'head', 'head', -0.034, 0.175, 0.194, Math.PI * 0.34, 0, 0);
        addSub(headMesh, new THREE.CylinderGeometry(0.015, 0.015, 0.01, 8), M.nvgLens, 'head', 'head',  0.034, 0.175, 0.194, Math.PI * 0.34, 0, 0);

        // 3. ARMS — Tapered Sleeves, Rounded Shoulder Pauldrons, Elbow Pads & Armored Gloves
        const buildArm = (partName, sideSign) => {
            const arm = createPart(partName, new THREE.CylinderGeometry(0.066, 0.056, 0.27, 10), M.bduDark, 'limbs', new THREE.Vector3(sideSign * 0.295, 1.32, 0), -0.14);
            // Rounded ballistic shoulder pauldron + team accent band
            addSub(arm, new THREE.SphereGeometry(0.092, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.65), M.armorPlate, partName, 'limbs', sideSign * 0.015, -0.035, 0, 0, 0, -sideSign * 0.25);
            addSub(arm, new THREE.BoxGeometry(0.026, 0.05, 0.11), M.accentTrim, partName, 'limbs', sideSign * 0.072, -0.07, 0);
            // Elbow armor shell + tapered forearm + armored tactical glove
            addSub(arm, new THREE.BoxGeometry(0.082, 0.082, 0.076), M.armorPlate, partName, 'limbs', 0, -0.275, -0.018);
            addSub(arm, new THREE.CylinderGeometry(0.054, 0.045, 0.22, 10), M.bduDark, partName, 'limbs', 0, -0.39, 0.015, -0.12, 0, 0);
            addSub(arm, new THREE.BoxGeometry(0.075, 0.095, 0.088), M.leather, partName, 'limbs', 0, -0.525, 0.032);
            return arm;
        };
        const leftArm = buildArm('leftArm', -1);
        const rightArm = buildArm('rightArm', 1);

        // Detailed Tactical Carbine Rifle attached to right hand (points along +Z when rightArm.rotation.x ~ -1.25)
        const weaponPivot = new THREE.Group();
        weaponPivot.position.set(-0.04, -0.50, 0.045);
        weaponPivot.rotation.set(Math.PI * 0.5, 0.08, 0);
        // Upper/lower receiver + top Picatinny rail
        addSub(weaponPivot, new THREE.BoxGeometry(0.062, 0.105, 0.34), M.gunMetal, 'rightArm', 'limbs', 0, 0.02, 0.14);
        addSub(weaponPivot, new THREE.BoxGeometry(0.038, 0.022, 0.46), M.gunRail, 'rightArm', 'limbs', 0, 0.082, 0.24);
        // M-LOK handguard + fluted barrel + tactical suppressor
        addSub(weaponPivot, new THREE.BoxGeometry(0.054, 0.072, 0.28), M.gunRail, 'rightArm', 'limbs', 0, 0.028, 0.44);
        addSub(weaponPivot, new THREE.CylinderGeometry(0.016, 0.018, 0.18, 8), M.gunMetal, 'rightArm', 'limbs', 0, 0.032, 0.64, Math.PI / 2, 0, 0);
        addSub(weaponPivot, new THREE.CylinderGeometry(0.025, 0.025, 0.18, 10), M.leather, 'rightArm', 'limbs', 0, 0.032, 0.78, Math.PI / 2, 0, 0);
        // Collapsible tactical stock + cheek rest
        addSub(weaponPivot, new THREE.CylinderGeometry(0.018, 0.018, 0.22, 8), M.gunMetal, 'rightArm', 'limbs', 0, 0.035, -0.12, Math.PI / 2, 0, 0);
        addSub(weaponPivot, new THREE.BoxGeometry(0.052, 0.125, 0.11), M.leather, 'rightArm', 'limbs', 0, 0.005, -0.22);
        // Pistol grip + angled curved magazine + vertical foregrip
        addSub(weaponPivot, new THREE.BoxGeometry(0.042, 0.125, 0.055), M.leather, 'rightArm', 'limbs', 0, -0.072, 0.035, 0.25, 0, 0);
        addSub(weaponPivot, new THREE.BoxGeometry(0.044, 0.175, 0.075), M.gunMetal, 'rightArm', 'limbs', 0, -0.10, 0.21, -0.16, 0, 0);
        addSub(weaponPivot, new THREE.BoxGeometry(0.034, 0.095, 0.038), M.leather, 'rightArm', 'limbs', 0, -0.048, 0.43);
        // Holographic optic + subtle green reticle glass
        addSub(weaponPivot, new THREE.BoxGeometry(0.054, 0.068, 0.095), M.leather, 'rightArm', 'limbs', 0, 0.122, 0.16);
        addSub(weaponPivot, new THREE.BoxGeometry(0.038, 0.042, 0.012), M.opticDot, 'rightArm', 'limbs', 0, 0.124, 0.205);
        // Muzzle tip anchor for exact world-space bullet/tracer/LOS origin
        const muzzleTip = new THREE.Object3D();
        muzzleTip.position.set(0, 0.032, 0.89);
        weaponPivot.add(muzzleTip);
        rightArm.add(weaponPivot);
        this.weaponMesh = weaponPivot;
        this.muzzleTip = muzzleTip;

        // Default tactical low-ready carry pose
        leftArm.rotation.x = -0.68;
        leftArm.rotation.y = 0.24;
        rightArm.rotation.x = -0.82;

        // 4. LEGS — Tapered Thighs, Drop-Leg Holster / Mag Rig, Hard Knee Pads, Calves & Sculpted Combat Boots
        const buildLeg = (partName, sideSign) => {
            const leg = createPart(partName, new THREE.CylinderGeometry(0.090, 0.074, 0.36, 10), M.bduPants, 'limbs', new THREE.Vector3(sideSign * 0.132, 0.76, 0), -0.18);
            // Thigh gear (drop-leg holster on right thigh, mag pouch rig on left thigh)
            addSub(leg, new THREE.BoxGeometry(0.055, 0.15, 0.105), sideSign > 0 ? M.leather : M.gearPouch, partName, 'limbs', sideSign * 0.088, -0.16, 0.01);
            addSub(leg, new THREE.CylinderGeometry(0.089, 0.086, 0.025, 10), M.leather, partName, 'limbs', 0, -0.13, 0);
            addSub(leg, new THREE.CylinderGeometry(0.084, 0.081, 0.025, 10), M.leather, partName, 'limbs', 0, -0.21, 0);
            // Hard-shell molded knee pad
            addSub(leg, new THREE.BoxGeometry(0.115, 0.115, 0.068), M.armorPlate, partName, 'limbs', 0, -0.375, 0.056);
            // Tapered shin/calf
            addSub(leg, new THREE.CylinderGeometry(0.072, 0.058, 0.27, 10), M.bduPants, partName, 'limbs', 0, -0.515, -0.005);
            // Heavy combat boot (ankle collar + toe cap + thick rubber tread sole flush at y = 0)
            addSub(leg, new THREE.CylinderGeometry(0.066, 0.068, 0.11, 10), M.leather, partName, 'limbs', 0, -0.665, 0);
            addSub(leg, new THREE.BoxGeometry(0.125, 0.088, 0.235), M.leather, partName, 'limbs', 0, -0.715, 0.048);
            addSub(leg, new THREE.BoxGeometry(0.132, 0.028, 0.245), M.balaclava, partName, 'limbs', 0, -0.746, 0.048);
            return leg;
        };
        buildLeg('leftLeg', -1);
        buildLeg('rightLeg', 1);

        // Tactical floating HP bar
        this.hpGroup = new THREE.Group(); this.hpGroup.position.set(0, 1.98, 0);
        const hpBg = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.08), new THREE.MeshBasicMaterial({ color: 0x0f172a, side: THREE.DoubleSide }));
        this.hpFill = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.06), new THREE.MeshBasicMaterial({ color: 0x10b981, side: THREE.DoubleSide }));
        this.hpFill.position.z = 0.002; this.hpGroup.add(hpBg, this.hpFill); this.mesh.add(this.hpGroup);
    }
    setWeaponVisible(visible) {
        if (this.weaponMesh) this.weaponMesh.visible = Boolean(visible);
    }
    getEyeWorldPos(out) {
        const s = (this.mesh && this.mesh.scale && this.mesh.scale.y > 0.1) ? this.mesh.scale.y : BOT_SCALE;
        return out.set(this.mesh.position.x, this.mesh.position.y + 1.50 * s, this.mesh.position.z);
    }
    getMuzzleWorldPos(out) {
        if (this.mesh && !Number.isFinite(this.mesh.rotation.y)) this.mesh.rotation.y = 0;
        const s = (this.mesh && this.mesh.scale && Number.isFinite(this.mesh.scale.y) && this.mesh.scale.y > 0.1) ? this.mesh.scale.y : BOT_SCALE;
        if (this.muzzleTip && this.weaponMesh && this.weaponMesh.visible) {
            this.mesh.updateMatrixWorld(true);
            this.muzzleTip.getWorldPosition(out);
            if (Number.isFinite(out.x) && Number.isFinite(out.y) && Number.isFinite(out.z)) {
                return out;
            }
        }
        return out.set(this.mesh.position.x, this.mesh.position.y + 1.32 * s, this.mesh.position.z);
    }
    getRandomTarget() {
        let pool = DEFAULT_WAYPOINTS;
        if (MAP_IS_CUSTOM && this.mesh) {
            const near = pool.filter(w => w.distanceTo(this.mesh.position) < 45);
            if (near.length > 1) pool = near;
        }
        const pick = pool[Math.floor(Math.random() * pool.length)];
        return pick.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, 0, (Math.random() - 0.5) * 4));
    }
    update(delta, playerPos) {
        if (this.heroicMode) {
            if (window.Heroic && typeof window.Heroic.updateBot === 'function') window.Heroic.updateBot(this, delta, playerPos);
            return;
        }
        if (this.brMode) {
            if (window.BR && typeof window.BR.updateBot === 'function') window.BR.updateBot(this, delta, playerPos);
            return;
        }
        if (this.updateDisabled) return;
        const dt = Number.isFinite(delta) ? Math.min(Math.max(delta, 0), 0.05) : 0.016;
        if (!playerPos || !Number.isFinite(playerPos.x) || !Number.isFinite(playerPos.y) || !Number.isFinite(playerPos.z)) return;
        if (!Number.isFinite(this.mesh.position.x) || !Number.isFinite(this.mesh.position.y) || !Number.isFinite(this.mesh.position.z)) {
            this.respawn();
            return;
        }
        if (!Number.isFinite(this.mesh.rotation.y)) this.mesh.rotation.y = 0;
        const s = (this.mesh.scale && Number.isFinite(this.mesh.scale.y) && this.mesh.scale.y > 0.1) ? this.mesh.scale.y : BOT_SCALE;
        if (this.hpGroup.visible) this.hpGroup.lookAt(playerPos.x, this.mesh.position.y + 1.98 * s, playerPos.z);
        if (this.recoilKick > 0) this.recoilKick = Math.max(0, this.recoilKick - dt * 6.5);

        if (this.state === 'RAGDOLL') {
            this.respawnTimer -= dt; if (this.respawnTimer <= 0) { this.respawn(); return; }
            for (const link of this.ragdollLinks) {
                link.velocity.y -= 21.0 * dt; link.mesh.position.addScaledVector(link.velocity, dt);
                link.mesh.rotation.x += link.angularVelocity.x * dt; link.mesh.rotation.y += link.angularVelocity.y * dt; link.mesh.rotation.z += link.angularVelocity.z * dt;
                const groundY = this.mesh.position.y + 0.14 * s;
                if (link.mesh.position.y < groundY) {
                    link.mesh.position.y = groundY; if (link.velocity.y < 0) link.velocity.y = -link.velocity.y * 0.32;
                    const damp = Math.max(0, 1 - 6.5 * dt); link.velocity.x *= damp; link.velocity.z *= damp; link.angularVelocity.multiplyScalar(damp);
                }
            } return;
        }
        if (this.blindedTimer > 0) {
            this.blindedTimer = Math.max(0, this.blindedTimer - dt);
            // Flashbang disorientation: stumble with solid wall collision, no aiming or firing.
            this.flinchTimer = (this.flinchTimer || 0) + dt;
            this.strafeSwitchTimer -= dt;
            if (this.strafeSwitchTimer <= 0) {
                this.strafeDirSign = Math.random() < 0.5 ? -1 : 1;
                this.strafeSwitchTimer = 0.35 + Math.random() * 0.45;
            }
            const sx = (Math.sin(this.flinchTimer * 4.3) * 2.2 + Math.cos(this.mesh.rotation.y) * this.strafeDirSign * 1.4) * dt;
            const sz = (Math.cos(this.flinchTimer * 3.1) * 2.2 - Math.sin(this.mesh.rotation.y) * this.strafeDirSign * 1.4) * dt;
            moveBotWithCollision(this, sx, sz, { dt, bounds: MAP_BOUNDS });
            this.mesh.rotation.y += Math.sin(this.flinchTimer * 9) * dt * 1.8;
            this.parts.leftArm.rotation.x = -1.65 + Math.sin(this.flinchTimer * 13) * 0.25;
            this.parts.rightArm.rotation.x = -0.65 - Math.sin(this.flinchTimer * 11) * 0.25;
            return;
        }
        let moveSpeed = 0; const distToPlayer = this.mesh.position.distanceTo(playerPos);
        const playerAlive = (typeof isDead === 'undefined' || !isDead);
        this._losTimer = (this._losTimer || 0) - dt;
        const losDue = this._losTimer <= 0;
        if (losDue) {
            this._losTimer = 0.18 + Math.random() * 0.08;
            this._cachedHasLosToPlayer = (playerAlive && distToPlayer < 45 && !(this.blindedTimer > 0)) ? this.hasLineOfSight(playerPos) : false;
        }
        const hasLosToPlayer = (playerAlive && distToPlayer < 45 && !(this.blindedTimer > 0)) ? Boolean(this._cachedHasLosToPlayer) : false;

        // Determine active combat target: in FFA, bots target whichever visible combatant (player or rival bot) is closest
        let activeTargetPos = playerPos;
        let hasLos = hasLosToPlayer;
        let activeDist = distToPlayer;
        let targetBot = null;
        const isFfaMode = (typeof window !== 'undefined' && window.currentV2SubMode === 'ffa');
        if (isFfaMode && Array.isArray(bots) && !(this.blindedTimer > 0)) {
            if (losDue) {
                let bestDist = hasLosToPlayer ? distToPlayer : 38;
                // Collect up to 2 nearest rival candidates before running LOS raycasts
                let c1 = null, d1 = bestDist, c2 = null, d2 = bestDist;
                for (let i = 0; i < bots.length; i++) {
                    const other = bots[i];
                    if (!other || other === this || other.brMode || other.heroicMode || other.updateDisabled || other.state === 'RAGDOLL') continue;
                    if (other.mesh && !other.mesh.visible) continue;
                    const d = this.mesh.position.distanceTo(other.mesh.position);
                    if (d < d1) { c2 = c1; d2 = d1; c1 = other; d1 = d; }
                    else if (d < d2) { c2 = other; d2 = d; }
                }
                const cands = c2 ? [c1, c2] : (c1 ? [c1] : []);
                for (let k = 0; k < cands.length; k++) {
                    const cand = cands[k];
                    cand.getEyeWorldPos(_ffaBotEyeTmp);
                    if (this.hasLineOfSight(_ffaBotEyeTmp)) {
                        targetBot = cand;
                        bestDist = cand === c1 ? d1 : d2;
                        break;
                    }
                }
                this._cachedTargetBot = targetBot;
                this._cachedTargetBotDist = bestDist;
            } else {
                const prevBot = this._cachedTargetBot;
                if (prevBot && prevBot.state !== 'RAGDOLL' && prevBot.mesh && prevBot.mesh.visible) {
                    const d = this.mesh.position.distanceTo(prevBot.mesh.position);
                    if (d < 40) { targetBot = prevBot; activeDist = d; }
                }
            }
            if (targetBot) {
                activeTargetPos = targetBot.mesh.position;
                activeDist = this._cachedTargetBotDist || this.mesh.position.distanceTo(activeTargetPos);
                hasLos = true;
                this._combatTargetBot = targetBot;
            } else if (this._combatTargetBot && (this._combatTargetBot.state === 'RAGDOLL' || !this._combatTargetBot.mesh || !this._combatTargetBot.mesh.visible)) {
                this._combatTargetBot = null;
            }
        } else {
            this._combatTargetBot = null;
        }

        // Flee state: an explosive threat is burning nearby (grenade fuse / rocket / fire).
        if (this.state === 'FLEE') {
            this.threatTimer = (this.threatTimer || 0) - dt;
            const threat = this._threatPos;
            let fleeLen = 0;
            if (threat) {
                _botFleeDir.set(this.mesh.position.x - threat.x, 0, this.mesh.position.z - threat.z);
                fleeLen = _botFleeDir.length();
                if (fleeLen > 0.001) {
                    _botFleeDir.divideScalar(fleeLen);
                    const sp = Math.min(7.0, this.patrolSpeed * 1.45);
                    const res = moveBotWithCollision(this, _botFleeDir.x * sp * dt, _botFleeDir.z * sp * dt, { dt, bounds: MAP_BOUNDS });
                    this.mesh.rotation.y = Math.atan2(_botFleeDir.x, _botFleeDir.z);
                    moveSpeed = res.moved ? sp : 0;
                }
            }
            if (!threat || this.threatTimer <= 0 || fleeLen > 20) this.state = 'PATROL';
            if (this.state === 'FLEE') {
                this._animateRig(dt, moveSpeed, false);
                return;
            }
        }

        if (this.state === 'PATROL') {
            const wp = this.waypoints[this.currentWaypointIndex];
            const toWP = new THREE.Vector3().subVectors(wp, this.mesh.position); toWP.y = 0; const d = toWP.length();
            if (!Number.isFinite(d) || d < 1.35) {
                this.currentWaypointIndex = (this.currentWaypointIndex + 1) % this.waypoints.length;
                this.waypoints[this.currentWaypointIndex] = this.getRandomTarget();
                this._stuckTimer = 0;
            } else {
                toWP.divideScalar(d);
                const res = moveBotWithCollision(this, toWP.x * this.patrolSpeed * dt, toWP.z * this.patrolSpeed * dt, { dt, bounds: MAP_BOUNDS });
                this.mesh.rotation.y = Math.atan2(toWP.x, toWP.z);
                moveSpeed = res.moved ? this.patrolSpeed : 0;
                if (res.blocked && !res.moved) {
                    this._stuckTimer += dt;
                    if (this._stuckTimer > 0.25) {
                        this._stuckTimer = 0;
                        this.waypoints[this.currentWaypointIndex] = this.getRandomTarget();
                    }
                } else {
                    this._stuckTimer = Math.max(0, this._stuckTimer - dt * 2);
                }
            }
            if (activeDist < 32 && hasLos) { this.state = 'ALERT_STRAFE'; this.alertTimer = 5.0; }
        } else if (this.state === 'ALERT_STRAFE') {
            this.alertTimer -= dt; this.strafeSwitchTimer -= dt;
            if (hasLos) this.alertTimer = 5.0; // maintain alertness while target is directly visible
            if (this.strafeSwitchTimer <= 0) { this.strafeDirSign *= -1; this.strafeSwitchTimer = 0.65 + Math.random() * 0.65; }
            const lookPos = targetBot ? targetBot.mesh.position : (this._combatTargetBot ? this._combatTargetBot.mesh.position : activeTargetPos);
            const toPlayer = new THREE.Vector3().subVectors(lookPos, this.mesh.position); toPlayer.y = 0;
            if (toPlayer.lengthSq() > 0.001) {
                toPlayer.normalize(); this.mesh.rotation.y = Math.atan2(toPlayer.x, toPlayer.z);
                const strafeDir = new THREE.Vector3(-toPlayer.z * this.strafeDirSign, 0, toPlayer.x * this.strafeDirSign);
                const res = moveBotWithCollision(this, strafeDir.x * this.strafeSpeed * dt, strafeDir.z * this.strafeSpeed * dt, { dt, bounds: MAP_BOUNDS });
                moveSpeed = res.moved ? this.strafeSpeed : 0;
                if (res.blocked) {
                    // Bounce strafe direction cleanly off walls instead of pressing into them
                    this.strafeDirSign *= -1;
                    this.strafeSwitchTimer = 0.55 + Math.random() * 0.45;
                }
            }
            if (this.alertTimer <= 0 || (activeDist > 34 && !hasLos)) this.state = 'PATROL';
        }

        const isAiming = (this.state === 'ALERT_STRAFE' && hasLos);
        this._animateRig(dt, moveSpeed, isAiming);

        // ONLY shoot if within combat range AND line-of-sight is completely unobstructed by walls
        if (activeDist < 36 && hasLos) {
            const now = performance.now();
            if (now - this.lastShotTime > 1250) {
                if (targetBot) this.shootAtBot(targetBot);
                else if (playerAlive) this.shootAtPlayer(playerPos);
                this.lastShotTime = now;
            }
        }
    }
    _animateRig(dt, moveSpeed, isAiming) {
        if (moveSpeed > 0.12) {
            this.walkCycle += dt * moveSpeed * 2.2;
            const swing = Math.sin(this.walkCycle) * 0.58;
            this.parts.leftLeg.rotation.x = swing;
            this.parts.rightLeg.rotation.x = -swing;
            if (isAiming) {
                this.parts.leftArm.rotation.x = -1.16 + swing * 0.06;
                this.parts.leftArm.rotation.y = 0.34;
                this.parts.rightArm.rotation.x = -1.28 - this.recoilKick * 0.22 - swing * 0.04;
            } else {
                this.parts.leftArm.rotation.x = -0.74 - swing * 0.16;
                this.parts.leftArm.rotation.y = 0.26;
                this.parts.rightArm.rotation.x = -0.84 + swing * 0.14;
            }
        } else {
            const k = Math.min(1, dt * 10);
            this.parts.leftLeg.rotation.x += (0 - this.parts.leftLeg.rotation.x) * k;
            this.parts.rightLeg.rotation.x += (0 - this.parts.rightLeg.rotation.x) * k;
            if (isAiming) {
                this.parts.leftArm.rotation.x = -1.18;
                this.parts.leftArm.rotation.y = 0.34;
                this.parts.rightArm.rotation.x = -1.28 - this.recoilKick * 0.22;
            } else {
                this.parts.leftArm.rotation.x += (-0.68 - this.parts.leftArm.rotation.x) * k;
                this.parts.leftArm.rotation.y = 0.24;
                this.parts.rightArm.rotation.x += (-0.82 - this.parts.rightArm.rotation.x) * k;
            }
        }
    }
    hasLineOfSight(playerPos) {
        this.getEyeWorldPos(_botEyePos);
        if (!checkBotLineOfSight(_botEyePos, playerPos).clear) return false;
        this.getMuzzleWorldPos(_botMuzzlePos);
        return checkBotLineOfSight(_botMuzzlePos, playerPos).clear;
    }
    shootAtPlayer(playerPos) {
        if (this.blindedTimer > 0) return; // Disoriented by flashbang
        this.getEyeWorldPos(_botEyePos);
        this.getMuzzleWorldPos(_botMuzzlePos);
        _botTargetPos.copy(playerPos).add(new THREE.Vector3(
            (Math.random() - 0.5) * 0.35,
            -0.15 + (Math.random() - 0.5) * 0.25,
            (Math.random() - 0.5) * 0.35
        ));

        // Strict Dual-Point Raycast: BOTH eye and rifle muzzle must have unobstructed LOS
        const eyeLos = checkBotLineOfSight(_botEyePos, _botTargetPos);
        if (!eyeLos.clear) return;
        const muzzleLos = checkBotLineOfSight(_botMuzzlePos, _botTargetPos);
        if (!muzzleLos.clear) return;

        // Direct clear line of sight from actual rifle barrel
        this.recoilKick = 1.0;
        const spatial = computeSpatialAudioParams(_botMuzzlePos);
        if (typeof playGunshotSound === 'function') playGunshotSound(this.weapon || 'mp5', false, spatial.pan, spatial.volMult);
        createLaserBeam(_botMuzzlePos.clone(), _botTargetPos.clone(), 0xf97316);
        if (Math.random() < 0.28) {
            damagePlayer(10, this);
        }
    }
    shootAtBot(targetBot) {
        if (!targetBot || targetBot.state === 'RAGDOLL' || this.blindedTimer > 0) return;
        this.getEyeWorldPos(_botEyePos);
        this.getMuzzleWorldPos(_botMuzzlePos);
        targetBot.getEyeWorldPos(_botTargetPos);
        _botTargetPos.y -= 0.28;
        _botTargetPos.x += (Math.random() - 0.5) * 0.35;
        _botTargetPos.z += (Math.random() - 0.5) * 0.35;

        const eyeLos = checkBotLineOfSight(_botEyePos, _botTargetPos);
        if (!eyeLos.clear) return;
        const muzzleLos = checkBotLineOfSight(_botMuzzlePos, _botTargetPos);
        if (!muzzleLos.clear) return;

        this.recoilKick = 1.0;
        const spatial = computeSpatialAudioParams(_botMuzzlePos);
        if (typeof playGunshotSound === 'function') playGunshotSound(this.weapon || 'mp5', false, spatial.pan, spatial.volMult);
        createLaserBeam(_botMuzzlePos.clone(), _botTargetPos.clone(), 0xf97316);
        if (Math.random() < 0.32) {
            targetBot.takeBotDamage(14 + Math.floor(Math.random() * 5), this);
        }
    }
    takeBotDamage(amount, attackerBot = null) {
        if (this.state === 'RAGDOLL' || this.brMode || this.heroicMode) return;
        this.health = Math.max(0, this.health - amount);
        const hpRatio = this.health / this.maxHealth;
        this.hpFill.scale.x = Math.max(0.001, hpRatio); this.hpFill.position.x = -0.32 * (1 - hpRatio);
        this.hpFill.material.color.setHex(hpRatio > 0.4 ? 0x10b981 : 0xef4444);
        this.state = 'ALERT_STRAFE'; this.alertTimer = 6.0;
        if (attackerBot && attackerBot.mesh) {
            this._combatTargetBot = attackerBot;
            const dx = attackerBot.mesh.position.x - this.mesh.position.x;
            const dz = attackerBot.mesh.position.z - this.mesh.position.z;
            if (dx * dx + dz * dz > 0.001) this.mesh.rotation.y = Math.atan2(dx, dz);
        }
        if (this.health <= 0) {
            this.triggerRagdoll('torso', false, new THREE.Vector3(0, 2, -16));
            this.deaths++;
            if (attackerBot) {
                attackerBot.kills++;
                attackerBot.score += 100;
            }
            addKillFeedEntry(attackerBot ? attackerBot.name : 'BOT', (attackerBot && attackerBot.weapon) || 'MP5', this.name, { isHeadshot: false, isEnemyKill: true });
            if (typeof checkFFAMatchEnd === 'function') checkFFAMatchEnd();
        }
    }
    onExplosiveThreat(pos) {
        if (this.state === 'RAGDOLL') return;
        if (!this._threatPos) this._threatPos = new THREE.Vector3();
        this._threatPos.copy(pos);
        this.threatTimer = 1.5;
        this.state = 'FLEE';
        this.alertTimer = 0;
    }
    blind(duration) {
        if (this.state === 'RAGDOLL') return;
        const d = Math.max(0, duration || 0);
        if (d <= 0) return;
        this.blindedTimer = Math.max(this.blindedTimer || 0, d);
        this.flinchTimer = 0;
        this.state = 'ALERT_STRAFE';
        this.alertTimer = Math.max(this.alertTimer || 0, d);
    }
    takeDamage(amount, isHeadshot = false, hitPoint = null, struckPartName = 'torso', impactVel = null, _unused = false, killLabel = null, heroicOpts = null) {
        if (this.state === 'RAGDOLL') return;
        if (this.heroicMode) {
            if (window.Heroic && typeof window.Heroic.onBotDamaged === 'function') {
                return window.Heroic.onBotDamaged(this, amount, isHeadshot, hitPoint, struckPartName, killLabel, heroicOpts || {});
            }
            return;
        }
        if (this.brMode) {
            // Battle Royale: BRBots owns BR bot health, armor, death crates and kill attribution.
            if (window.BR && typeof window.BR.onBotDamaged === 'function') {
                return window.BR.onBotDamaged(this, amount, isHeadshot, hitPoint, struckPartName, killLabel);
            }
            return;
        }
        this.health = Math.max(0, this.health - amount);
        const hpRatio = this.health / this.maxHealth;
        this.hpFill.scale.x = Math.max(0.001, hpRatio); this.hpFill.position.x = -0.32 * (1 - hpRatio);
        this.hpFill.material.color.setHex(hpRatio > 0.4 ? 0x10b981 : 0xef4444);
        const killed = this.health <= 0;
        if (isHeadshot && typeof playHeadshotSound === 'function') playHeadshotSound(); 
        else if (typeof playHitmarkerSound === 'function') playHitmarkerSound();
        showHitmarker(isHeadshot, killed);
        if (hitPoint) showDamagePopup(amount, hitPoint, isHeadshot);
        this.state = 'ALERT_STRAFE'; this.alertTimer = 6.0;
        if (!killed && typeof controls !== 'undefined' && controls && typeof controls.getObject === 'function') {
            const pPos = controls.getObject().position;
            const dx = pPos.x - this.mesh.position.x;
            const dz = pPos.z - this.mesh.position.z;
            if (dx * dx + dz * dz > 0.001) this.mesh.rotation.y = Math.atan2(dx, dz);
            this._combatTargetBot = null;
        }
        if (killed) {
            this.triggerRagdoll(struckPartName, isHeadshot, impactVel || new THREE.Vector3(0, 2, -20));
            this.deaths++; playerScore += (isHeadshot ? 125 : 100);
            teamScorePhantoms += 10; killCount++; updateMatchStatusHUD(); updateKDDisplay(); triggerXPFeed({ isHeadshot });
            if (typeof onPlayerKillStreak === 'function') onPlayerKillStreak(isHeadshot);
            const wLabel = killLabel || currentWeapon.killLabel || currentWeaponKey.toUpperCase();
            addKillFeedEntry('PHANTOM-1', wLabel, this.name, { isHeadshot, isEnemyKill: false, isSelf: true });
            if (typeof window !== 'undefined' && window.UIStore && typeof window.UIStore.recordLiveKill === 'function') {
                window.UIStore.recordLiveKill({ isHeadshot });
            }
            if (window.GunGame && window.GunGame.enabled && window.GunGame.active) {
                window.GunGame.onPlayerKill(this.name, isHeadshot, wLabel);
            }
            if (window.BR && window.BR.active && typeof window.onPlayerKilledBot === 'function') {
                window.onPlayerKilledBot(this, isHeadshot);
            }
            if (typeof window !== 'undefined' && window.currentV2SubMode === 'ffa' && typeof checkFFAMatchEnd === 'function') {
                checkFFAMatchEnd();
            }
        }
    }
    triggerRagdoll(struckPartName, isHeadshot, impactVelocity) {
        this.state = 'RAGDOLL'; this.respawnTimer = 3.6; this.hpGroup.visible = false;
        const scale = isHeadshot ? 0.022 : 0.015;
        for (const link of this.ragdollLinks) {
            scene.attach(link.mesh);
            const isStruck = link.name === struckPartName; const mult = isStruck ? 1.65 : 0.75;
            link.velocity.set(
                impactVelocity.x * scale * mult + (Math.random() - 0.5) * 2.2,
                Math.max(2.4, impactVelocity.y * scale + (isStruck ? 4.2 : 2.0)),
                impactVelocity.z * scale * mult + (Math.random() - 0.5) * 2.2
            );
            link.angularVelocity.set((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14, (Math.random() - 0.5) * 14);
        }
    }
    respawn() {
        if (this.brMode) return; // BR bots stay eliminated
        this.state = 'PATROL'; this.health = this.maxHealth; this.hpFill.scale.x = 1; this.hpFill.position.x = 0;
        this.hpFill.material.color.setHex(0x10b981); this.hpGroup.visible = true;
        if (!this.isRemote && typeof pickBestSpawnPoint === 'function') {
            const sp = pickBestSpawnPoint({ forBot: true, botRef: this });
            const baseFloorY = (typeof currentMapConfig !== 'undefined' && currentMapConfig && typeof currentMapConfig.floorY === 'number') ? currentMapConfig.floorY : 0;
            const spawnY = Math.max(baseFloorY, sp.pos.y - 1.6);
            this.mesh.position.set(sp.pos.x, spawnY, sp.pos.z);
        } else {
            this.mesh.position.copy(this.getRandomTarget());
        }
        this.mesh.rotation.set(0, 0, 0);
        this.recoilKick = 0;
        this._stuckTimer = 0;
        this._fallVy = 0;
        for (const link of this.ragdollLinks) {
            this.mesh.add(link.mesh); link.mesh.position.copy(link.defaultLocalPos); link.mesh.rotation.set(0, 0, 0);
            if (link.name === 'head') link.mesh.scale.set(0.96, 1.06, 1.02);
            else link.mesh.scale.set(1, 1, 1);
            link.velocity.set(0, 0, 0); link.angularVelocity.set(0, 0, 0);
        }
        if (this.parts.leftArm) { this.parts.leftArm.rotation.set(-0.68, 0.24, 0); }
        if (this.parts.rightArm) { this.parts.rightArm.rotation.set(-0.82, 0, 0); }
    }
}
const bots = []; const botNames = ['GHOST-ALPHA', 'GHOST-BRAVO', 'GHOST-CHARLIE', 'GHOST-DELTA'];
botNames.forEach((name, i) => bots.push(new Bot(name, DEFAULT_WAYPOINTS[i % DEFAULT_WAYPOINTS.length])));
setBotsEnabled(botsEnabled);

function ensureSingleplayerBots() {
    if (window.BR && window.BR.enabled) return;
    const hasAiBots = bots.some(b => b && !b.isRemote && !b.brMode);
    if (!hasAiBots) {
        const baseFloorY = (typeof currentMapConfig !== 'undefined' && currentMapConfig && typeof currentMapConfig.floorY === 'number') ? currentMapConfig.floorY : 0;
        botNames.forEach((name, i) => {
            const sp = (typeof pickBestSpawnPoint === 'function') ? pickBestSpawnPoint({ forBot: true }) : null;
            const startPos = sp
                ? new THREE.Vector3(sp.pos.x, Math.max(baseFloorY, sp.pos.y - 1.6), sp.pos.z)
                : DEFAULT_WAYPOINTS[i % DEFAULT_WAYPOINTS.length];
            bots.push(new Bot(name, startPos));
        });
    }
    setBotsEnabled(botsEnabled);
}
window.ensureSingleplayerBots = ensureSingleplayerBots;

/* --- Primary/Secondary Loadout Selection & Execution --- */
function getMaxClipFor(weaponKey) {
    const w = WEAPONS[weaponKey];
    const l = (typeof GunGame !== 'undefined' && GunGame && GunGame.enabled && GunGame.active)
        ? getGunGameLoadoutFor(weaponKey)
        : loadouts[weaponKey];
    const magMod = (l && ATTACHMENTS.mag[l.mag] && ATTACHMENTS.mag[l.mag].clipMod) || 1.0;
    const hxMagMod = (window.Heroic && window.Heroic.active && window.Heroic.getPlayerStats)
        ? (window.Heroic.getPlayerStats()?.magSizeMult || 1.0)
        : 1.0;
    return Math.max(1, Math.round(w.maxClip * magMod * hxMagMod));
}

/* ============================================================================
   GUN GAME MODE (32-Point Weapon Progression -> Karambit Finish, Iron Sights / Sniper Scopes Only)
   ============================================================================ */
const GUN_GAME_MAX_POINTS = 32;
const GUN_GAME_LADDER = [
    'g17', 'fiveseven', 'deagle', 'revolver',
    'uzi', 'mp5', 'l34a1', 'vector', 'p90',
    'toz34', 'benellim4', 'aa12',
    'm4a1', 'scarl', 'akm', 'beryl', 'ace32', 'ak109', 'mk47', 'sr3m', 'asval',
    'fnfal', 'scarh',
    'dp28', 'm60',
    'sl8',
    'dsr1', 'trg42', 'm200', 'AWP', 'barrett',
    'karambit'
].slice(0, GUN_GAME_MAX_POINTS);

function isGunGameSniperWeapon(wKey) {
    return wKey === 'AWP' || wKey === 'barrett' || wKey === 'lynx' || wKey === 'm200' || wKey === 'trg42' || wKey === 'dsr1' || wKey === 'mosin';
}

function getGunGameLoadoutFor(wKey) {
    const base = loadouts[wKey] || defaultLoadout;
    return {
        gun: wKey,
        scope: isGunGameSniperWeapon(wKey) ? 'sniper' : 'iron',
        muzzle: 'none',
        stock: 'standard',
        mag: 'standard',
        handle: 'none',
        skin: base.skin || 'default'
    };
}

const GUN_GAME_SHORT_NAMES = {
    g17: 'G17', m1911: 'M1911', fiveseven: '5-7', deagle: 'DEAGLE', revolver: 'MAGNUM',
    uzi: 'UZI', mp5: 'MP5', p90: 'P90', thompson: 'THOMPSON', vector: 'VECTOR', l34a1: 'L34A1', toz34: 'TOZ-34', benellim4: 'BENELLI M4', spas12: 'SPAS-12', aa12: 'AA-12',
    m4a1: 'M4A1', m16: 'M16A1', scarl: 'SCAR-L', g36: 'HK G36', g36c: 'HK G36C', akm: 'AKM', ak109: 'AK-109', beryl: 'BERYL M762', an94: 'AN-94', ace32: 'ACE 32', mk47: 'MK47 MUTANT', groza1: 'GROZA-1', groza4: 'GROZA-4', hk33: 'HK33', honeybadger: 'HONEY BADGER', asval: 'AS VAL', sr3m: 'SR-3M', aug: 'AUG A3', scarh: 'SCAR-H', g3: 'HK G3', fnfal: 'FN FAL', hcar: 'HCAR', bar: 'BAR M1918',
    rpd: 'RPD', pkm: 'PKM', dp28: 'DP-28', m60: 'M60', svd: 'SVD DMR', vss: 'VSS', mk14: 'MK 14 EBR', m14: 'M14', sl8: 'HK SL8', AWP: 'AWP', barrett: 'BARRETT M82', mosin: 'MOSIN', lynx: 'GM6 LYNX', m200: 'CHEYTAC M200', trg42: 'TRG-42', dsr1: 'DSR-1', karambit: 'KARAMBIT'
};

const GunGame = {
    enabled: (typeof localStorage !== 'undefined' && localStorage.getItem('pf_game_mode') === 'GUN_GAME'),
    active: false,
    tier: 0,
    maxTier: Math.min(GUN_GAME_MAX_POINTS, GUN_GAME_LADDER.length),
    ladder: GUN_GAME_LADDER,
    getLoadoutFor: getGunGameLoadoutFor,
    matchEnded: false,
    winnerName: null,
    matchStartTime: 0,
    leaderName: 'PHANTOM-1',
    leaderTier: 0,

    getWeaponAt(tierIdx) {
        return GUN_GAME_LADDER[Math.max(0, Math.min(GUN_GAME_LADDER.length - 1, tierIdx | 0))];
    },
    getShortName(wKey) {
        return GUN_GAME_SHORT_NAMES[wKey] || String(wKey || '').toUpperCase();
    },
    getCurrentWeaponKey() {
        return this.getWeaponAt(this.tier);
    },
    getNextWeaponKey() {
        if (this.tier >= this.maxTier - 1) return null;
        return this.getWeaponAt(this.tier + 1);
    },
    getRequiredSlot() {
        const w = WEAPONS[this.getCurrentWeaponKey()];
        return (w && w.type === 'MELEE') ? 'melee' : 'primary';
    },

    syncBodyClass() {
        try {
            document.body.classList.toggle('gun-game-active', Boolean(this.enabled));
        } catch (e) {}
    },

    startMatch() {
        if (!this.enabled) return;
        this.active = true;
        this.tier = 0;
        this.matchEnded = false;
        this.winnerName = null;
        this.matchStartTime = performance.now();
        this.leaderName = (window.MP && window.MP.active && window.MP.myName) ? window.MP.myName : 'PHANTOM-1';
        this.leaderTier = 0;
        killCount = 0;
        deathCount = 0;
        playerScore = 0;
        playerKillStreak = 0;
        matchTimeSeconds = 5 * 60;
        tdmMatchEnded = false;
        if (Array.isArray(bots)) {
            bots.forEach(b => {
                if (!b) return;
                b.ggTier = 0;
                if (!b.isRemote) {
                    b.kills = 0;
                    b.deaths = 0;
                    b.score = 0;
                }
            });
        }
        const vicModal = document.getElementById('gg-victory-modal');
        if (vicModal) vicModal.classList.add('hidden');
        this.syncBodyClass();
        this.equipCurrentTierWeapon();
        updateKDDisplay();
        updateMatchStatusHUD();
        const startName = this.getShortName(this.getCurrentWeaponKey());
        if (typeof showUtilityToast === 'function') {
            showUtilityToast(`GUN GAME · TIER 1/${this.maxTier}: ${startName}`, 'buff', 2400);
        }
    },

    equipCurrentTierWeapon() {
        if (!this.enabled || !this.active) return;
        const wKey = this.getCurrentWeaponKey();
        const w = WEAPONS[wKey] || WEAPONS.g17;
        if (typeof cancelReload === 'function') cancelReload();
        isBoltCycling = false; pendingBoltCycle = false; boltCycleTimer = 0;
        if (typeof isHoldingUtility !== 'undefined' && isHoldingUtility) {
            isHoldingUtility = false;
            if (typeof hideUtilityViewmodel === 'function') hideUtilityViewmodel();
        }
        if (typeof restockAllUtilities === 'function') restockAllUtilities();

        if (w.type === 'MELEE') {
            spawnedSlots.primary = null;
            spawnedSlots.secondary = null;
            spawnedSlots.melee = { key: wKey, clip: 0, reserve: 0, fireModeIndex: 0 };
            equipSlot('melee', true);
        } else {
            const clip = getMaxClipFor(wKey);
            const reserve = Math.max((w.reserve || 60) * 2, clip * 6);
            spawnedSlots.primary = { key: wKey, clip: clip, reserve: reserve, fireModeIndex: 0 };
            spawnedSlots.secondary = null;
            spawnedSlots.melee = { key: 'bayonet', clip: 0, reserve: 0, fireModeIndex: 0 };
            equipSlot('primary', true);
        }
        updateMatchStatusHUD();
    },

    onPlayerKill(victimName, isHeadshot, weaponLabel) {
        if (!this.enabled || !this.active || this.matchEnded) return;
        if (this.tier >= this.maxTier - 1) {
            const myName = (window.MP && window.MP.active && window.MP.myName) ? window.MP.myName : 'PHANTOM-1';
            this.triggerVictory(myName);
            return;
        }
        this.tier++;
        const myName = (window.MP && window.MP.active && window.MP.myName) ? window.MP.myName : 'PHANTOM-1';
        if (this.tier >= this.leaderTier) {
            this.leaderTier = this.tier;
            this.leaderName = myName;
        }
        this.equipCurrentTierWeapon();
        if (typeof playKillstreakSound === 'function') {
            try { playKillstreakSound(this.tier >= this.maxTier - 1 ? 2 : 1); } catch (e) {}
        }
        const curShort = this.getShortName(this.getCurrentWeaponKey());
        const isFinal = (this.tier === this.maxTier - 1);
        if (typeof triggerKillstreakBanner === 'function') {
            triggerKillstreakBanner(
                this.tier + 1,
                isFinal ? `FINAL TIER (${this.maxTier}/${this.maxTier}) · ${curShort} KILL TO WIN!` : `TIER ${this.tier + 1}/${this.maxTier} · EQUIPPED ${curShort}`
            );
        }
        if (typeof showUtilityToast === 'function') {
            showUtilityToast(isFinal ? `FINAL TIER! ${curShort} KILL TO WIN!` : `ADVANCE TO TIER ${this.tier + 1}/${this.maxTier}: ${curShort}`, 'buff', 2200);
        }
        updateMatchStatusHUD();
    },

    onBotKill(botObj) {
        if (!this.enabled || !this.active || this.matchEnded || !botObj) return;
        botObj.ggTier = (botObj.ggTier || 0) + 1;
        if (botObj.ggTier > this.leaderTier) {
            this.leaderTier = Math.min(this.maxTier - 1, botObj.ggTier);
            this.leaderName = botObj.name || 'GHOST';
        }
        updateMatchStatusHUD();
        if (botObj.ggTier >= this.maxTier) {
            this.triggerVictory(botObj.name || 'GHOST-ALPHA');
        }
    },

    ensureVictoryModal() {
        let modal = document.getElementById('gg-victory-modal');
        if (modal) return modal;
        modal = document.createElement('div');
        modal.id = 'gg-victory-modal';
        modal.className = 'br-end-modal hidden';
        modal.innerHTML = `
            <div class="br-end-card victory">
                <div class="br-end-badge" id="gg-vic-badge">GUN GAME · MATCH COMPLETE</div>
                <h1 class="br-vic-h1" id="gg-vic-title">VICTORY!</h1>
                <div class="br-sb-sub" id="gg-vic-winner" style="color:#e2e8f0;font-weight:700;letter-spacing:0.14em;font-size:14px;">WINNER: PHANTOM-1</div>
                <div class="br-end-stats">
                    <div class="br-stat-box"><span class="br-sb-label">YOUR TIER</span><span id="gg-vic-tier" class="br-sb-val">${this.maxTier}/${this.maxTier}</span></div>
                    <div class="br-stat-box"><span class="br-sb-label">KILLS</span><span id="gg-vic-kills" class="br-sb-val">0</span></div>
                    <div class="br-stat-box"><span class="br-sb-label">K / D</span><span id="gg-vic-kd" class="br-sb-val">0.00</span></div>
                    <div class="br-stat-box"><span class="br-sb-label">TIME</span><span id="gg-vic-time" class="br-sb-val">0m 0s</span></div>
                </div>
                <div class="br-end-actions">
                    <button id="btn-gg-vic-again" class="br-btn primary" type="button">PLAY AGAIN</button>
                    <button id="btn-gg-vic-menu" class="br-btn" type="button">MAIN MENU</button>
                </div>
            </div>
        `;
        document.body.appendChild(modal);
        const againBtn = document.getElementById('btn-gg-vic-again');
        if (againBtn) againBtn.addEventListener('click', () => this.restartMatch());
        const menuBtn = document.getElementById('btn-gg-vic-menu');
        if (menuBtn) menuBtn.addEventListener('click', () => this.quitToMenu());
        return modal;
    },

    triggerVictory(winnerName, opts = {}) {
        if (!this.enabled || this.matchEnded) return;
        this.matchEnded = true;
        const timedOut = Boolean(opts && opts.timedOut);
        this.winnerName = winnerName || 'PHANTOM-1';
        const myName = (window.MP && window.MP.active && window.MP.myName) ? window.MP.myName : 'PHANTOM-1';
        const isLocalWin = (this.winnerName === myName || this.winnerName === 'PHANTOM-1');
        if (isLocalWin && !timedOut) {
            this.tier = this.maxTier - 1;
            this.leaderTier = this.maxTier - 1;
            this.leaderName = myName;
        }

        if (typeof respawnInterval !== 'undefined' && respawnInterval) {
            clearInterval(respawnInterval);
            respawnInterval = null;
        }
        if (isLocalWin && typeof window.playVictorySound === 'function') {
            try { window.playVictorySound(); } catch (e) {}
        }
        if (window.CaseSystem && typeof window.CaseSystem.onMatchEnd === 'function') {
            try { window.CaseSystem.onMatchEnd({ won: isLocalWin, mode: 'GG' }); } catch (e) {}
        }

        const sec = Math.max(0, Math.round((performance.now() - (this.matchStartTime || performance.now())) / 1000));
        const timeStr = `${Math.floor(sec / 60)}m ${sec % 60}s`;
        const playerTierDisp = isLocalWin && !timedOut ? this.maxTier : Math.min(this.maxTier, (this.tier || 0) + 1);
        const kdStr = (killCount / Math.max(1, deathCount)).toFixed(2);

        if (window.PostMatch && typeof window.PostMatch.triggerMatchEnd === 'function') {
            window.PostMatch.triggerMatchEnd({
                mode: 'GUN_GAME',
                outcome: isLocalWin ? 'VICTORY' : 'DEFEAT',
                badge: isLocalWin ? 'GUN GAME · ARSENAL MASTERED' : (timedOut ? 'GUN GAME · TIME EXPIRED' : 'GUN GAME · MATCH COMPLETE'),
                title: isLocalWin ? 'VICTORY!' : 'DEFEAT',
                subtitle: timedOut
                    ? `CHAMPION: ${this.winnerName} · TIME LIMIT REACHED`
                    : `CHAMPION: ${this.winnerName} (COMPLETED TIER ${this.maxTier}/${this.maxTier})`,
                sbMeta: `MAX TIER ${this.maxTier} · LEADER ${this.winnerName}`,
                stats: [
                    { label: 'YOUR TIER', val: `${playerTierDisp}/${this.maxTier}` },
                    { label: 'YOUR KILLS', val: String(killCount) },
                    { label: 'YOUR K / D', val: kdStr },
                    { label: 'DURATION', val: timeStr }
                ]
            });
            return;
        }

        const modal = this.ensureVictoryModal();
        const titleEl = document.getElementById('gg-vic-title');
        const winnerEl = document.getElementById('gg-vic-winner');
        const badgeEl = document.getElementById('gg-vic-badge');
        const tierEl = document.getElementById('gg-vic-tier');
        const killsEl = document.getElementById('gg-vic-kills');
        const kdEl = document.getElementById('gg-vic-kd');
        const timeEl = document.getElementById('gg-vic-time');

        if (badgeEl) badgeEl.innerText = isLocalWin ? 'GUN GAME · ARSENAL MASTERED' : 'GUN GAME · MATCH COMPLETE';
        if (titleEl) titleEl.innerText = isLocalWin ? 'VICTORY!' : 'DEFEAT';
        if (winnerEl) winnerEl.innerText = `CHAMPION: ${this.winnerName} (COMPLETED TIER ${this.maxTier}/${this.maxTier})`;
        if (tierEl) tierEl.innerText = `${playerTierDisp}/${this.maxTier}`;
        if (killsEl) killsEl.innerText = String(killCount);
        if (kdEl) kdEl.innerText = kdStr;
        if (timeEl) timeEl.innerText = timeStr;
        modal.classList.remove('hidden');
        try { if (controls && controls.isLocked) controls.unlock(); } catch (e) {}
    },

    restartMatch() {
        const modal = document.getElementById('gg-victory-modal');
        if (modal) modal.classList.add('hidden');
        if (!this.enabled) {
            if (window.CaseSystem && typeof window.CaseSystem.onMatchStart === 'function') {
                try { window.CaseSystem.onMatchStart(); } catch (e) {}
            }
            teamScorePhantoms = 0; teamScoreGhosts = 0;
            matchTimeSeconds = 5 * 60; tdmMatchEnded = false;
            isDead = false; health = 100; maxPlayerHealth = 100;
            playerHasDeployed = true; window.playerHasDeployed = true;
            spawnPlayer();
            updateMatchStatusHUD();
            const hud = document.getElementById('hud');
            if (hud) hud.classList.remove('hidden');
            try { if (controls) controls.lock(); } catch (e) {}
            return;
        }
        if (window.CaseSystem && typeof window.CaseSystem.onMatchStart === 'function') {
            try { window.CaseSystem.onMatchStart(); } catch (e) {}
        }
        isDead = false; health = 100; maxPlayerHealth = 100;
        playerHasDeployed = true;
        window.playerHasDeployed = true;
        spawnPlayer();
        this.startMatch();
        if (typeof ensureSingleplayerBots === 'function' && !(window.MP && window.MP.active)) {
            ensureSingleplayerBots();
            bots.forEach(b => {
                if (b && !b.isRemote && !b.brMode) {
                    b.ggTier = 0;
                    b.respawn();
                }
            });
        }
        const hud = document.getElementById('hud');
        if (hud) hud.classList.remove('hidden');
        try { if (controls) controls.lock(); } catch (e) {}
    },

    quitToMenu() {
        this.active = false;
        this.matchEnded = false;
        this.tier = 0;
        tdmMatchEnded = false;
        if (currentWeaponKey && loadouts[currentWeaponKey]) {
            currentLoadout = loadouts[currentWeaponKey];
        }
        const modal = document.getElementById('gg-victory-modal');
        if (modal) modal.classList.add('hidden');
        returnToMainMenuFromDeath();
    }
};
if (typeof window !== 'undefined') window.GunGame = GunGame;

function initSpawnLoadout() {
    if (window.BR && window.BR.enabled) {
        // Battle Royale: every deployment starts with melee only - loot supplies everything else.
        spawnedSlots.primary = null;
        spawnedSlots.secondary = null;
        spawnedSlots.melee = { key: selectedMeleeKey || 'bayonet', clip: 0, reserve: 0, fireModeIndex: 0 };
        equipSlot('melee', true);
        if (typeof updateUtilityHUD === 'function') updateUtilityHUD();
        if (typeof window.BR.startMatch === 'function' && window.BR.intentDeploy) {
            window.BR.intentDeploy = false;
            if (window.MP && window.MP.isMultiplayerSelected && window.MP.signallingSocket && window.MP.signallingSocket.connected) {
                window.MP.startBRMatch();
                return;
            }
            window.BR.startMatch();
        }
        return;
    }
    if (GunGame.enabled && (GunGame.active || playerHasDeployed)) {
        if (!GunGame.active) {
            GunGame.startMatch();
        } else {
            GunGame.equipCurrentTierWeapon();
        }
        return;
    }
    const pMax = getMaxClipFor(selectedPrimaryKey); const pWep = WEAPONS[selectedPrimaryKey];
    const sMax = getMaxClipFor(selectedSecondaryKey); const sWep = WEAPONS[selectedSecondaryKey];
    spawnedSlots.primary = { key: selectedPrimaryKey, clip: pMax, reserve: pWep.reserve, fireModeIndex: 0 };
    spawnedSlots.secondary = { key: selectedSecondaryKey, clip: sMax, reserve: sWep.reserve, fireModeIndex: 0 };
    spawnedSlots.melee = { key: selectedMeleeKey || 'bayonet', clip: 0, reserve: 0, fireModeIndex: 0 };
    equipSlot('primary', true);
    if (typeof restockAllUtilities === 'function') restockAllUtilities();
    if (typeof updateUtilityHUD === 'function') updateUtilityHUD();
}

function syncWeaponFireMode(weaponObj, preferredIndex = 0) {
    const w = weaponObj || currentWeapon;
    if (!w) return;
    if (w.type === 'MELEE') {
        currentFireModeIndex = 0;
        currentFireMode = 'MELEE';
        burstShotsRemaining = 0;
        return;
    }
    const modes = (Array.isArray(w.availableModes) && w.availableModes.length > 0)
        ? w.availableModes
        : [FireMode.AUTO];
    const idx = (typeof preferredIndex === 'number' && preferredIndex >= 0 && preferredIndex < modes.length)
        ? preferredIndex
        : 0;
    currentFireModeIndex = idx;
    currentFireMode = modes[idx];
    burstShotsRemaining = 0;
}

function getResolvedDisplayFireMode() {
    if (typeof isHoldingUtility !== 'undefined' && isHoldingUtility && typeof activeUtilityId !== 'undefined') {
        if (activeUtilityId === 'rpg') return FireMode.SEMI;
        return 'UTILITY';
    }
    if (!currentWeapon) return FireMode.AUTO;
    if (currentWeapon.type === 'MELEE') return 'MELEE';
    const modes = (Array.isArray(currentWeapon.availableModes) && currentWeapon.availableModes.length > 0)
        ? currentWeapon.availableModes
        : [FireMode.AUTO];
    if (!modes.includes(currentFireMode)) {
        currentFireModeIndex = 0;
        currentFireMode = modes[0];
    }
    return currentFireMode;
}

function getHeroicEyeScale() {
    return (window.Heroic && window.Heroic.active && window.Heroic.getPlayerStats)
        ? (window.Heroic.getPlayerStats()?.hitboxScale || 1.0)
        : 1.0;
}

function equipSlot(slotName, force = false) {
    if (slotName !== 'primary' && slotName !== 'secondary' && slotName !== 'melee') return;
    if (window.Heroic && window.Heroic.active && slotName === 'secondary') return;
    if (!force && GunGame.enabled && GunGame.active) {
        const reqSlot = GunGame.getRequiredSlot();
        if (slotName !== reqSlot) slotName = reqSlot;
    }
    if (!spawnedSlots || !spawnedSlots[slotName]) return;
    if (isHoldingUtility) {
        if (typeof grenadeCookState !== 'undefined' && grenadeCookState.pinPulled) {
            releaseFragThrow(true);
        } else if (typeof cancelFragReady === 'function') {
            cancelFragReady();
        }
        isHoldingUtility = false;
        hideUtilityViewmodel();
        force = true;
    }
    if (isReloading) cancelReload(); // switching weapons immediately cancels reload for all guns
    if (!force && slotName === activeSlot && currentWeaponKey === spawnedSlots[slotName].key) return;

    if (!force && spawnedSlots[activeSlot] && spawnedSlots[activeSlot].key === currentWeaponKey) {
        spawnedSlots[activeSlot].clip = ammoClip;
        spawnedSlots[activeSlot].reserve = ammoReserve;
        spawnedSlots[activeSlot].fireModeIndex = currentFireModeIndex;
    }

    isBoltCycling = false; pendingBoltCycle = false; boltCycleTimer = 0;
    if (typeof cancelReloadSounds === 'function') cancelReloadSounds();
    meleeState.active = false; cancelInspect(true);
    if (slotName !== 'melee') lastGunSlot = slotName;
    activeSlot = slotName; const slotData = spawnedSlots[slotName];
    currentWeaponKey = slotData.key; currentWeapon = WEAPONS[currentWeaponKey];
    currentLoadout = (GunGame.enabled && GunGame.active) ? getGunGameLoadoutFor(currentWeaponKey) : loadouts[currentWeaponKey];
    if (typeof preloadWeaponSounds === 'function') preloadWeaponSounds(currentWeapon.soundProfile || currentWeaponKey);
    syncWeaponFireMode(currentWeapon, slotData.fireModeIndex || 0);
    slotData.fireModeIndex = currentFireModeIndex;

    ammoClip = slotData.clip; ammoReserve = slotData.reserve;

    try { rebuildWeaponMesh(); } catch (err) { console.error('[weapon] could not build', err); }
    isADS = false; adsSpring.reset(0); recoilRecoverPitch = 0; recoilRecoverYaw = 0;
    gunGroup.visible = Boolean(playerHasDeployed); document.getElementById('sniper-scope').style.opacity = '0';
    const hxDrawMult = (window.Heroic && window.Heroic.active && window.Heroic.getPlayerStats)
        ? (window.Heroic.getPlayerStats()?.drawSpeedMult || 1.0)
        : 1.0;
    const drawScale = 1 / Math.max(0.6, hxDrawMult);
    recoilPosSpring.shove(new THREE.Vector3(0, -1.1 * drawScale, 0.35 * drawScale));
    recoilRotSpring.shove(new THREE.Vector3(-2.4 * drawScale, 0, 1.2 * drawScale));
    updateLoadoutUI();
}

function selectLoadoutWeapon(weaponKey) {
    const w = WEAPONS[weaponKey]; if (!w) return;
    if (typeof clearPfPreviewSkin === 'function' && currentWeaponKey !== weaponKey) clearPfPreviewSkin();
    if (w.type === 'MELEE') {
        selectedMeleeKey = weaponKey;
        pfCurrentSlot = 'melee';
        spawnedSlots.melee = { key: selectedMeleeKey, clip: 0, reserve: 0, fireModeIndex: 0 };
        currentWeaponKey = weaponKey; currentWeapon = w; currentLoadout = loadouts[weaponKey];
        syncWeaponFireMode(w, 0);
        updateLoadoutUI(); updateLoadoutViewer();
        if (typeof refreshPfLoadoutUI === 'function') refreshPfLoadoutUI();
        if (typeof saveActivePreset === 'function') saveActivePreset();
        return;
    }
    if (w.type === 'SECONDARY') {
        selectedSecondaryKey = weaponKey;
        pfCurrentSlot = 'secondary';
    } else {
        selectedPrimaryKey = weaponKey;
        pfCurrentSlot = 'primary';
        if (typeof WEAPON_META !== 'undefined' && WEAPON_META[weaponKey]?.category) {
            pfCurrentCategory = WEAPON_META[weaponKey].category;
        }
    }
    currentWeaponKey = weaponKey; currentWeapon = w; currentLoadout = loadouts[weaponKey];
    initSpawnLoadout();
    currentWeaponKey = weaponKey; currentWeapon = w; currentLoadout = loadouts[weaponKey];
    syncWeaponFireMode(w, 0);
    updateLoadoutUI(); updateLoadoutViewer();
    if (typeof refreshPfLoadoutUI === 'function') refreshPfLoadoutUI();
    if (typeof saveActivePreset === 'function') saveActivePreset();
}

function updateLoadoutUI() {
    const weapon = WEAPONS[currentWeaponKey];
    if (weapon && weapon.type === 'SECONDARY') {
        currentLoadout.stock = 'standard';
        currentLoadout.handle = 'none';
    }
    if (currentLoadout && !canWeaponChangeStock(currentWeaponKey)) {
        currentLoadout.stock = 'standard';
    }
    if (currentWeaponKey !== 'svd' && currentWeaponKey !== 'vss' && currentLoadout && currentLoadout.scope === 'pso1') {
        currentLoadout.scope = 'iron';
    }

    const nameEl = document.getElementById('weapon-name-hud');
    const slotTag = activeSlot === 'melee' ? '[MEL] ' : (activeSlot === 'secondary' ? '[SEC] ' : '[PRI] ');
    const isSupp = currentLoadout && currentLoadout.muzzle === 'suppressor';
    const suppTag = isSupp ? '<span class="supp-hud-chip" style="color:#38bdf8;font-size:11px;font-weight:800;letter-spacing:0.06em;margin-left:7px;background:rgba(56,189,248,0.14);border:1px solid rgba(56,189,248,0.32);padding:1px 5px;border-radius:3px;">SILENCED</span>' : '';
    if (nameEl && weapon) nameEl.innerHTML = '<em class="slot-chip">' + slotTag.replace(/[\[\] ]/g, '') + '</em>' + weapon.name + suppTag;

    renderLoadoutInfo(weapon);
    updateAmmoHUD(); updateFiremodeHUD(); updateGrenadeHUD();
}

/* ============================================================================
   MELEE COMBAT
   ============================================================================ */
function playMeleeSwingSound(heavy = false) {
    try {
        if (typeof audioCtx === 'undefined' || !audioCtx) return;
        const ctx = audioCtx, t0 = ctx.currentTime + (heavy ? 0.16 : 0.12), dur = heavy ? 0.2 : 0.26;
        const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
        const src = ctx.createBufferSource(); src.buffer = buf;
        const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2;
        bp.frequency.setValueAtTime(heavy ? 900 : 650, t0); bp.frequency.exponentialRampToValueAtTime(heavy ? 3200 : 2400, t0 + dur * 0.6);
        const g = ctx.createGain(), vol = 0.22 * (gameSettings.volume ?? 1);
        g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol), t0 + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        src.connect(bp); bp.connect(g); g.connect(ctx.destination); src.start(t0);
    } catch (err) { /* audio is optional */ }
}

function playMeleeHitSound(metal = false) {
    try {
        if (typeof audioCtx === 'undefined' || !audioCtx) return;
        const ctx = audioCtx, t0 = ctx.currentTime, vol = (gameSettings.volume ?? 1);
        const osc = ctx.createOscillator(), g = ctx.createGain();
        osc.type = metal ? 'triangle' : 'sine';
        osc.frequency.setValueAtTime(metal ? 1900 : 170, t0);
        osc.frequency.exponentialRampToValueAtTime(metal ? 1100 : 70, t0 + 0.12);
        g.gain.setValueAtTime(Math.max(0.0002, (metal ? 0.12 : 0.28) * vol), t0);
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + (metal ? 0.14 : 0.16));
        osc.connect(g); g.connect(ctx.destination); osc.start(t0); osc.stop(t0 + 0.18);
    } catch (err) { /* audio is optional */ }
}

function meleeAttack(type = 'slash') {
    if (isUtilityViewmodelBusy()) return; // cannot melee while applying a utility
    if (isDead || meleeState.active || !currentWeapon || currentWeapon.type !== 'MELEE') return;
    const def = MELEE_ATTACKS[type]; if (!def) return;
    meleeState.active = true; meleeState.type = type; meleeState.t = 0; meleeState.hitDone = false;
    if (type === 'slash') meleeState.side *= -1; // alternate right-to-left / left-to-right
    if (isSprinting) { isSprinting = false; sprintCancelledByFire = true; }
    sprintResumeAt = performance.now() + def.duration * 1000 + SPRINT_RESUME_DELAY_MS * 0.5;
    isADS = false;
    playMeleeSwingSound(type === 'stab');
    if (currentWeaponKey === 'karambit' && typeof recoilRotSpring !== 'undefined' && typeof recoilPosSpring !== 'undefined') {
        if (type === 'stab') {
            recoilPosSpring.shove(new THREE.Vector3(0, 0.08, -0.22));
            recoilRotSpring.shove(new THREE.Vector3(-0.32, 0.14, -0.24));
        } else {
            const s = meleeState.side || 1;
            recoilPosSpring.shove(new THREE.Vector3(-0.08 * s, 0.04, -0.10));
            recoilRotSpring.shove(new THREE.Vector3(-0.12, 0.22 * s, -0.18 * s));
        }
    }
}

function resolveMeleeHit(def, type) {
    camera.updateMatrixWorld(true);
    const origin = new THREE.Vector3(); camera.getWorldPosition(origin);
    const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize();
    const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1).normalize();

    const isBRMatch = !!(window.BR && (window.BR.enabled || window.BR.active));
    const botParts = [];
    bots.forEach(b => {
        if (isBRMatch ? (b.isRemote || b.brMode) : (b.isRemote || b.brMode || botsEnabled)) {
            if (b.state !== 'RAGDOLL') b.ragdollLinks.forEach(l => botParts.push(l.mesh));
        }
    });

    // a wall in front of the blade stops the hit
    meleeRay.near = 0; meleeRay.far = def.range; meleeRay.set(origin, fwd);
    const wallHit = meleeRay.intersectObjects(collidableObjects, false)[0] || null;

    let best = null;
    for (const [ox, oy] of def.arc) {
        const dir = fwd.clone().addScaledVector(right, ox).addScaledVector(up, oy).normalize();
        meleeRay.near = 0; meleeRay.far = def.range; meleeRay.set(origin, dir);
        const hit = meleeRay.intersectObjects(botParts, false)[0];
        if (hit && (!best || hit.distance < best.distance)) best = hit;
    }
    if (best && wallHit && wallHit.distance < best.distance - 0.05) best = null;

    if (best) {
        const obj = best.object, bot = obj.userData && obj.userData.botRef;
        if (bot) {
            const head = obj.userData.hitZone === 'head';
            const dmg = Math.round(def.damage * (head ? 1.5 : 1));
            triggerImpactVFX(best.point, fwd.clone().negate());
            bot.takeDamage(dmg, head, best.point, obj.userData.partName, fwd.clone().multiplyScalar(type === 'stab' ? 30 : 22), false);
            playMeleeHitSound(false);
            recoilPosSpring.shove(new THREE.Vector3(0, 0, 0.5));
            recoilRotSpring.shove(new THREE.Vector3(-0.5, 0.15, 0.25));
        }
    } else if (wallHit) {
        const n = wallHit.face ? wallHit.face.normal.clone().transformDirection(wallHit.object.matrixWorld).normalize() : fwd.clone().negate();
        triggerImpactVFX(wallHit.point, n);
        playMeleeHitSound(true);
        recoilRotSpring.shove(new THREE.Vector3(-0.3, 0, 0.2));
    }
}

function updateMelee(delta) {
    meleeOffset.pos.set(0, 0, 0); meleeOffset.rot.set(0, 0, 0);
    if (!meleeState.active) {
        if (typeof updateMeleePose === 'function') updateMeleePose();
        return;
    }
    if (!currentWeapon || currentWeapon.type !== 'MELEE') {
        meleeState.active = false;
        if (typeof updateMeleePose === 'function') updateMeleePose();
        return;
    }
    const def = MELEE_ATTACKS[meleeState.type];
    meleeState.t += delta / def.duration;
    const t = meleeState.t;
    if (!meleeState.hitDone && t >= MELEE_HIT_AT) { meleeState.hitDone = true; resolveMeleeHit(def, meleeState.type); }
    if (t >= 1) {
        meleeState.active = false;
        if (typeof updateMeleePose === 'function') updateMeleePose();
        return;
    }

    const sm = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
    if (currentWeaponKey === 'karambit') {
        // The karambit viewmodel is animated entirely by KARAMBIT_TRACKS in gunsLoad.js
        // (ring position + blade tip/face keyframes), so nothing is layered on gunGroup here.
    } else if (meleeState.type === 'slash') {
        const s = meleeState.side;
        // u: 0 -> -1 (wind-up to one side) -> +1 (sweep across) -> 0 (recover)
        let u;
        if (t < 0.28) u = -sm(t / 0.28);
        else if (t < 0.55) u = -1 + 2 * sm((t - 0.28) / 0.27);
        else u = 1 - sm((t - 0.55) / 0.45);
        meleeOffset.pos.set(-0.30 * u * s, 0.05 * u * u, -0.10 * (1 - u * u));
        meleeOffset.rot.set(-0.25 * (1 - u * u), 0.8 * u * s, -0.6 * u * s);
    } else {
        const pull = sm(t / 0.30), thrust = sm((t - 0.30) / 0.14), ret = sm((t - 0.50) / 0.50);
        const a = pull * (1 - thrust) * (1 - ret); // drawn back
        const b = thrust * (1 - ret);              // fully extended
        meleeOffset.pos.set(-0.04 * a, 0.05 * a - 0.02 * b, 0.16 * a - 0.42 * b);
        meleeOffset.rot.set(0.55 * a - 0.10 * b, 0.12 * b, 0);
    }
    if (typeof updateMeleePose === 'function') updateMeleePose();
}

/* ============================================================================
   SHELL-BY-SHELL RELOAD (tube-fed shotguns: Benelli M4)
   Shells are loaded one at a time; firing (or switching weapon) interrupts the
   reload and keeps every shell loaded so far.
   ============================================================================ */
const SHELL_RELOAD_WEAPONS = {
    // Tube-fed shotguns reload one shell at a time.
    //   openMs     - bolt opens first (gun "opens up" for loading)
    //   perShellMs - interval between two shells; each tick adds exactly one shell to the HUD
    //   pumpMs     - bolt closes / first round is chambered when loading stops (full or dry)
    benellim4: { openMs: 240, perShellMs: 430, pumpMs: 360 },
    spas12:    { openMs: 240, perShellMs: 420, pumpMs: 360 },
    mosin:     { openMs: 520, perShellMs: 680, visDur: 0.56, pumpMs: 520, insertFrom: 'top', shellType: 'rifle' },
    marlin1895:{ openMs: 220, perShellMs: 480, visDur: 0.38, pumpMs: 220, insertFrom: 'side', shellType: 'rifle' }
};
SHELL_RELOAD_WEAPONS.mosin_nagant = SHELL_RELOAD_WEAPONS.mosin;
['marlin', 'marlin_1895', 'marlin_1895_gbl', 'marlin_1895_sbl', 'marlin1895gbl', 'marlin1895sbl'].forEach(k => {
    SHELL_RELOAD_WEAPONS[k] = SHELL_RELOAD_WEAPONS.marlin1895;
});
var shellReload = {
    active: false, timer: null, boltTimer: null, cfg: null, pump: false, boltOpen: false
};
var reloadTimers = [];
let reloadStartTime = 0;
let reloadDurationMs = 1500;

/* --- Visible shell/cartridge that travels into the loading port (one mesh, re-used) --- */
// Fallback ports in gunGroup-local metres; live values are derived from the loaded GLB nodes.
const SHELL_LOAD_PORT = new THREE.Vector3(-0.0065, -0.0195, -0.2424);
const SPAS12_LOAD_PORT = new THREE.Vector3(-0.0037, 0.0220, -0.3525);
const MOSIN_LOAD_PORT = new THREE.Vector3(-0.0112, 0.0710, -0.3810);
const MARLIN1895_LOAD_PORT = new THREE.Vector3(0.0180, -0.0220, -0.2500);
const shellInsertVisual = {
    group: null, shotgunGroup: null, rifleGroup: null, active: false, t: 0, dur: 0.34, mode: 'bottom',
    start: new THREE.Vector3(), ctrl: new THREE.Vector3(), target: new THREE.Vector3()
};
const _shellVisPos = new THREE.Vector3();
const _shellVisWorld = new THREE.Vector3();

function resolveShellLoadPort() {
    const a = weaponAnim;
    if (a && a.key === 'benellim4') {
        if (!a.loadPort && typeof computeBenellim4LoadPort === 'function') {
            try { a.loadPort = computeBenellim4LoadPort(a); } catch (err) { a.loadPort = null; }
        }
        if (a.loadPort) return a.loadPort;
    }
    if (a && a.key === 'spas12') {
        if (!a.loadPort && typeof computeSpas12LoadPort === 'function') {
            try { a.loadPort = computeSpas12LoadPort(a); } catch (err) { a.loadPort = null; }
        }
        return a.loadPort || SPAS12_LOAD_PORT;
    }
    if (a && a.key === 'mosin') {
        if (!a.loadPort && typeof computeMosinLoadPort === 'function') {
            try { a.loadPort = computeMosinLoadPort(a); } catch (err) { a.loadPort = null; }
        }
        return a.loadPort || MOSIN_LOAD_PORT;
    }
    if (a && a.key === 'marlin1895') {
        if (!a.loadPort && typeof computeMarlin1895LoadPort === 'function') {
            try { a.loadPort = computeMarlin1895LoadPort(a); } catch (err) { a.loadPort = null; }
        }
        return a.loadPort || MARLIN1895_LOAD_PORT;
    }
    return SHELL_LOAD_PORT;
}

function buildReloadShellVisual(type = 'shotgun') {
    if (!shellInsertVisual.group || shellInsertVisual.group.parent !== gunGroup) {
        const g = new THREE.Group();
        g.visible = false;
        g.scale.setScalar(0.5);
        const hullMat = new THREE.MeshStandardMaterial({ color: 0xb0161b, roughness: 0.44, metalness: 0.18, emissive: 0x5c0a0e });
        const brassMat = new THREE.MeshStandardMaterial({ color: 0xd9a63c, roughness: 0.30, metalness: 0.85, emissive: 0x4a3308 });
        const copperMat = new THREE.MeshStandardMaterial({ color: 0xc27038, roughness: 0.28, metalness: 0.88, emissive: 0x3b1c07 });

        const sg = new THREE.Group();
        const hull = new THREE.Mesh(new THREE.CylinderGeometry(0.0160, 0.0160, 0.055, 12), hullMat);
        hull.rotation.x = Math.PI / 2; hull.position.z = 0.017;
        const crimp = new THREE.Mesh(new THREE.CylinderGeometry(0.0130, 0.0160, 0.011, 12), hullMat);
        crimp.rotation.x = Math.PI / 2; crimp.position.z = 0.050;
        const brass = new THREE.Mesh(new THREE.CylinderGeometry(0.0170, 0.0170, 0.028, 12), brassMat);
        brass.rotation.x = Math.PI / 2; brass.position.z = -0.025;
        const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.0185, 0.0185, 0.005, 12), brassMat);
        rim.rotation.x = Math.PI / 2; rim.position.z = -0.041;
        sg.add(hull, crimp, brass, rim);

        const rg = new THREE.Group();
        const rRim = new THREE.Mesh(new THREE.CylinderGeometry(0.0115, 0.0115, 0.004, 12), brassMat);
        rRim.rotation.x = Math.PI / 2; rRim.position.z = -0.042;
        const rCase = new THREE.Mesh(new THREE.CylinderGeometry(0.0082, 0.0102, 0.052, 12), brassMat);
        rCase.rotation.x = Math.PI / 2; rCase.position.z = -0.014;
        const rTip = new THREE.Mesh(new THREE.ConeGeometry(0.0076, 0.028, 12), copperMat);
        rTip.rotation.x = Math.PI / 2; rTip.position.z = 0.026;
        rg.add(rRim, rCase, rTip);

        g.add(sg, rg);
        gunGroup.add(g);
        shellInsertVisual.group = g;
        shellInsertVisual.shotgunGroup = sg;
        shellInsertVisual.rifleGroup = rg;
    }
    const isRifle = type === 'rifle';
    if (shellInsertVisual.shotgunGroup) shellInsertVisual.shotgunGroup.visible = !isRifle;
    if (shellInsertVisual.rifleGroup) shellInsertVisual.rifleGroup.visible = isRifle;
    return shellInsertVisual.group;
}

function orientShellInsertVisual(g, pos, e, mode, target) {
    gunGroup.updateWorldMatrix(true, false);
    if (mode === 'top') {
        // Keep top-loaded rifle rounds nearly horizontal along the barrel (-Z) rather than pointing straight down at the hole.
        const pitchDown = 0.32 - 0.16 * e;
        const yawIn = -0.14 * (1 - e);
        _shellVisWorld.set(Math.sin(yawIn), -Math.sin(pitchDown), -Math.cos(pitchDown)).add(pos);
    } else {
        _shellVisWorld.copy(target);
    }
    gunGroup.localToWorld(_shellVisWorld);
    g.lookAt(_shellVisWorld);
}

function beginShellInsertVisual() {
    const cfg = shellReload.cfg || {};
    const g = buildReloadShellVisual(cfg.shellType || 'shotgun');
    const p = resolveShellLoadPort();
    const mode = cfg.insertFrom || 'bottom';
    shellInsertVisual.mode = mode;
    shellInsertVisual.dur = cfg.visDur || 0.34;
    g.scale.setScalar(mode === 'side' ? 0.65 : 0.5);
    if (mode === 'top') {
        // Top-loading bolt rifle (Mosin-Nagant): lower round smoothly from above-right into open breech.
        shellInsertVisual.start.set(p.x + 0.045, p.y + 0.088, p.z + 0.015);
        shellInsertVisual.ctrl.set(p.x + 0.022, p.y + 0.048, p.z + 0.008);
    } else if (mode === 'side') {
        // Side-gate lever rifle (Marlin 1895): slide round forward-left into the right-side loading gate.
        shellInsertVisual.start.set(p.x + 0.068, p.y - 0.012, p.z + 0.038);
        shellInsertVisual.ctrl.set(p.x + 0.032, p.y - 0.005, p.z + 0.018);
    } else {
        // Shotgun underside reload: cant RIGHT so straight-down screen-relative is (-sin(rz), -cos(rz)).
        const rz = (typeof recoilRotSpring !== 'undefined' && Math.abs(recoilRotSpring.target.z) > 0.1)
            ? recoilRotSpring.target.z : -0.52;
        const downX = -Math.sin(rz), downY = -Math.cos(rz);
        shellInsertVisual.start.set(
            p.x + downX * 0.115,
            p.y + downY * 0.115,
            p.z + 0.060            // slightly toward the camera so the shell passes in front of the trigger guard
        );
        shellInsertVisual.ctrl.set(
            p.x + downX * 0.050,
            p.y + downY * 0.050,
            p.z + 0.032
        );
    }
    shellInsertVisual.target.copy(p);
    shellInsertVisual.t = 0;
    shellInsertVisual.active = true;
    g.visible = true;
    g.position.copy(shellInsertVisual.start);
    orientShellInsertVisual(g, shellInsertVisual.start, 0, mode, p);
}

function hideShellInsertVisual() {
    shellInsertVisual.active = false;
    if (shellInsertVisual.group) shellInsertVisual.group.visible = false;
}

function updateShellReloadVisual(delta) {
    const v = shellInsertVisual;
    if (!v.active || !v.group) return;
    v.t = Math.min(1, v.t + delta / v.dur);
    const t = v.t;
    const e = t * t * (3 - 2 * t); // ease in/out
    const a = (1 - e) * (1 - e), b = 2 * (1 - e) * e, c = e * e;
    _shellVisPos.copy(v.start).multiplyScalar(a).addScaledVector(v.ctrl, b).addScaledVector(v.target, c);
    v.group.position.copy(_shellVisPos);
    orientShellInsertVisual(v.group, _shellVisPos, e, v.mode, v.target);
    if (t >= 0.92) hideShellInsertVisual(); // vanished into the port
}

/* --- Sequential control of the Benelli's four one-shot GLB clips --- */
function shellReloadAnimStart(cfg) {
    const a = weaponAnim;
    if (!a) return;
    if (a.key === 'mosin') {
        a.reloading = false;
        a.mosinShellPhase = 'open';
        a.mosinShellTimer = 0;
        a.mosinShellDur = Math.max(0.06, cfg.openMs / 1000);
        shellReload.boltOpen = true;
        return;
    }
    if (a.key === 'marlin1895') {
        a.reloading = false;
        a.marlinShellPhase = 'open';
        a.marlinShellTimer = 0;
        a.marlinShellDur = Math.max(0.06, cfg.openMs / 1000);
        shellReload.boltOpen = true;
        return;
    }
    if (a.key !== 'benellim4') return;
    a.shellMode = { active: true };
    a.reloading = false;
    if (a.shell1) a.shell1.visible = false;
    if (a.shell2) a.shell2.visible = false;
    // carrier + spent-case clips rest at their end pose until the closing pump
    [a.carrierClip, a.caseClip].forEach((clip) => {
        if (!clip) return;
        clip.reset(); clip.timeScale = 1; clip.paused = true;
        clip.time = clip.getClip().duration; clip.play();
    });
    const bolt = a.boltClip;
    if (bolt) {
        bolt.reset(); bolt.paused = false; bolt.clampWhenFinished = true; bolt.play();
        bolt.timeScale = 0.52 / Math.max(0.06, cfg.openMs / 1000);
        shellReload.boltOpen = true;
        clearTimeout(shellReload.boltTimer);
        shellReload.boltTimer = setTimeout(() => {
            if (!shellReload.active || !bolt) return;
            bolt.paused = true; bolt.time = 0.55; bolt.timeScale = 1; // hold the bolt back while loading
        }, cfg.openMs + 30);
    }
    if (a.mixer) a.mixer.update(0);
}

function shellReloadAnimClose(cfg) {
    const a = weaponAnim;
    if (!a) return;
    if (a.key === 'mosin') {
        clearTimeout(shellReload.boltTimer);
        shellReload.boltOpen = false;
        a.mosinShellPhase = 'close';
        a.mosinShellTimer = 0;
        a.mosinShellDur = Math.max(0.06, cfg.pumpMs / 1000);
        return;
    }
    if (a.key === 'marlin1895') {
        clearTimeout(shellReload.boltTimer);
        shellReload.boltOpen = false;
        a.marlinShellPhase = 'close';
        a.marlinShellTimer = 0;
        a.marlinShellDur = Math.max(0.06, cfg.pumpMs / 1000);
        return;
    }
    if (a.key !== 'benellim4') return;
    clearTimeout(shellReload.boltTimer);
    shellReload.boltOpen = false;
    const pumpSec = Math.max(0.06, cfg.pumpMs / 1000);
    const bolt = a.boltClip;
    if (bolt) {
        bolt.paused = false; bolt.timeScale = 0.56 / pumpSec;
        bolt.time = 1.44; bolt.play();
    }
    const carrier = a.carrierClip;
    if (carrier) {
        carrier.paused = false; carrier.timeScale = 0.75 / pumpSec;
        carrier.time = 2.50; carrier.play();
    }
}

function cancelReload() {
    if (!isReloading && (!shellReload || !shellReload.active)) return;

    // 1. Cancel shell-by-shell reload if active (Benelli M4 keeps all shells inserted so far)
    if (typeof shellReload !== 'undefined' && shellReload.active) {
        clearTimeout(shellReload.timer);
        clearTimeout(shellReload.boltTimer);
        shellReload.timer = null;
        shellReload.boltTimer = null;
        shellReload.active = false;
    }
    if (typeof shellReload === 'object' && shellReload) shellReload.boltOpen = false;
    if (typeof hideShellInsertVisual === 'function') hideShellInsertVisual();

    // 2. Clear all standard magazine reload timers
    while (reloadTimers.length) {
        clearTimeout(reloadTimers.pop());
    }

    // 3. Mark reloading as false
    isReloading = false;

    // 4. Cancel reload animation in gunsLoad.js
    if (typeof stopReloadAnimation === 'function') {
        stopReloadAnimation();
    } else if (typeof weaponAnim !== 'undefined' && weaponAnim) {
        weaponAnim.reloading = false;
        weaponAnim.procReload = false;
        if (weaponAnim.actions) {
            weaponAnim.actions.forEach(a => {
                a.time = a.getClip().duration;
                a.clampWhenFinished = true;
                a.paused = false;
                a.play();
            });
            if (weaponAnim.mixer) weaponAnim.mixer.update(0);
        }
    }

    // 5. Cancel audio reload sequence timers
    if (typeof cancelReloadSounds === 'function') {
        cancelReloadSounds();
    }

    // 6. Reset recoil springs smoothly to rest
    recoilPosSpring.setTarget(new THREE.Vector3(0, 0, 0));
    recoilRotSpring.setTarget(new THREE.Vector3(0, 0, 0));

    // 7. Update HUD
    const clipEl = document.getElementById('ammo-clip');
    if (clipEl) clipEl.classList.remove('ammo-reloading');
    updateAmmoHUD();
    if (currentWeaponKey === 'revolver' && typeof updateRevolverBulletsDisplay === 'function') {
        updateRevolverBulletsDisplay(weaponAnim, ammoClip);
    }
    if (currentWeaponKey === 'rpg' && weaponAnim && weaponAnim.fullMags) {
        const hasWarhead = ammoClip > 0 || (utilityCounts.rpg || 0) > 0;
        weaponAnim.fullMags.forEach(m => { if (m) m.visible = hasWarhead; });
    }
}
var cancelShellReload = cancelReload;

function startShellReload(cfg) {
    if (isUtilityViewmodelBusy()) return; // utility in hand: don't start a reload
    const targetCapacity = getMaxClipFor(currentWeaponKey);
    if (ammoClip >= targetCapacity || ammoReserve <= 0 || isReloading || isBoltCycling || isDead) return;

    while (reloadTimers.length) clearTimeout(reloadTimers.pop());
    pendingBoltCycle = false; isReloading = true; isADS = false; burstShotsRemaining = 0;
    gunGroup.visible = true; document.getElementById('sniper-scope').style.opacity = '0';
    shellReload.active = true; shellReload.cfg = cfg; shellReload.pump = ammoClip <= 0; // empty gun pumps first
    shellReload.boltOpen = false;
    const clipEl = document.getElementById('ammo-clip');
    if (clipEl) clipEl.classList.remove('ammo-low', 'ammo-reloading');
    updateAmmoHUD(); // shellReload.active makes the HUD show the live count

    if (cfg.insertFrom === 'top') {
        // Gentle tilt so the open Mosin breech faces toward the player camera while rounds drop in.
        recoilPosSpring.setTarget(new THREE.Vector3(-0.030, -0.055, 0.040));
        recoilRotSpring.setTarget(new THREE.Vector3(0.14, -0.18, 0.18));
    } else if (cfg.insertFrom === 'side') {
        // Left cant & yaw so the Marlin's right-side King loading gate sits clearly in view while cartridges feed in.
        recoilPosSpring.setTarget(new THREE.Vector3(-0.025, -0.030, 0.070));
        recoilRotSpring.setTarget(new THREE.Vector3(0.12, 0.22, 0.28));
    } else {
        // RIGHT cant for the whole reload: rotation.z < 0 == top of gun leans screen-right.
        // The gun is rolled right so the underside loading port faces the camera while loading.
        recoilPosSpring.setTarget(new THREE.Vector3(-0.035, -0.075, 0.035));
        recoilRotSpring.setTarget(new THREE.Vector3(0.24, 0.10, -0.52));
    }

    shellReloadAnimStart(cfg);
    if (cfg.insertFrom === 'top' && typeof playReloadClipOutSound === 'function') {
        playReloadClipOutSound(currentWeaponKey);
    } else if (typeof playBoltBackSound === 'function') {
        playBoltBackSound(currentWeaponKey);
    }

    const insertOne = () => {
        if (!shellReload.active) return;
        if (isDead || ammoClip >= targetCapacity || ammoReserve <= 0) return finishShellReload();
        if (window.BR && window.BR.active && typeof window.consumeBackpackAmmoForWeapon === 'function') {
            const consumed = window.consumeBackpackAmmoForWeapon(currentWeaponKey, 1);
            if (consumed <= 0) return finishShellReload();
            ammoClip++;
            ammoReserve = window.getBackpackAmmoForWeapon(currentWeaponKey);
        } else {
            ammoClip++; ammoReserve--;
        }
        if (spawnedSlots[activeSlot] && spawnedSlots[activeSlot].key === currentWeaponKey) {
            spawnedSlots[activeSlot].clip = ammoClip; spawnedSlots[activeSlot].reserve = ammoReserve;
        }
        beginShellInsertVisual(); // brass shell travels UP from below into the underside loading port
        if (typeof playReloadClipInSound === 'function') playReloadClipInSound(currentWeaponKey);
        else if (typeof playSound === 'function' && typeof SOUNDS !== 'undefined') playSound(SOUNDS.reload.benellim4.clip_in, 0.75);
        recoilPosSpring.shove(new THREE.Vector3(-0.015, 0.085, -0.045)); // small nudge per shell
        recoilRotSpring.shove(cfg.insertFrom === 'side' ? new THREE.Vector3(-0.08, 0.04, 0.14) : new THREE.Vector3(-0.10, 0.03, -0.22)); // stays canted toward port
        updateAmmoHUD();
        const ammoBox = document.getElementById('ammo-display-box');
        if (ammoBox) { ammoBox.classList.add('ammo-replenish'); setTimeout(() => ammoBox.classList.remove('ammo-replenish'), 120); }
        const adrMod = getAdrenalineMultiplier('reload');
        if (ammoClip >= targetCapacity || ammoReserve <= 0) shellReload.timer = setTimeout(finishShellReload, Math.max(160, cfg.perShellMs * 0.8 * adrMod));
        else shellReload.timer = setTimeout(insertOne, cfg.perShellMs * adrMod);
    };
    const adrOpenMod = getAdrenalineMultiplier('reload');
    const shellsNeeded = Math.max(1, targetCapacity - ammoClip);
    reloadStartTime = performance.now();
    reloadDurationMs = Math.max(300, (cfg.openMs + shellsNeeded * cfg.perShellMs + (cfg.pumpMs || 320)) * adrOpenMod);
    shellReload.timer = setTimeout(insertOne, cfg.openMs * adrOpenMod);
}

function finishShellReload() {
    if (!shellReload.active) return;
    const cfg = shellReload.cfg || SHELL_RELOAD_WEAPONS.benellim4 || { pumpMs: 360 };
    hideShellInsertVisual();
    shellReloadAnimClose(cfg); // bolt runs forward, carrier lifts the first shell into the chamber
    if (currentWeaponKey === 'mosin' && typeof playSound === 'function' && typeof SOUNDS !== 'undefined' && SOUNDS.bolt?.awp?.forward) {
        playSound(SOUNDS.bolt.awp.forward, 0.72);
    } else if ((currentWeaponKey === 'marlin1895' || (typeof resolveWeaponKey === 'function' && resolveWeaponKey(currentWeaponKey) === 'marlin1895')) && typeof playBoltBackSound === 'function') {
        playBoltBackSound(currentWeaponKey);
    } else if (typeof playBoltForwardSound === 'function') {
        playBoltForwardSound(currentWeaponKey);
    }
    recoilPosSpring.shove(new THREE.Vector3(-0.01, -0.10, 0.055));
    recoilRotSpring.shove(cfg.insertFrom === 'side' ? new THREE.Vector3(0.10, 0.04, 0.12) : new THREE.Vector3(0.12, -0.04, -0.18));
    const done = () => {
        if (!shellReload.active) return;
        clearTimeout(shellReload.boltTimer);
        shellReload.active = false; shellReload.timer = null; shellReload.boltTimer = null;
        shellReload.boltOpen = false;
        isReloading = false;
        recoilPosSpring.setTarget(new THREE.Vector3(0, 0, 0));
        recoilRotSpring.setTarget(new THREE.Vector3(0, 0, 0));
        if (typeof stopReloadAnimation === 'function') stopReloadAnimation();
        const clipEl = document.getElementById('ammo-clip'); if (clipEl) clipEl.classList.remove('ammo-reloading');
        updateAmmoHUD();
    };
    const adrPumpMod = getAdrenalineMultiplier('reload');
    shellReload.timer = setTimeout(done, cfg.pumpMs * adrPumpMod);
}

function startReload() {
    if (isUtilityViewmodelBusy()) return; // utility in hand: don't start a reload
    if (window.BR && window.BR.active && typeof window.getBackpackAmmoForWeapon === 'function') {
        ammoReserve = window.getBackpackAmmoForWeapon(currentWeaponKey);
        if (spawnedSlots[activeSlot]) spawnedSlots[activeSlot].reserve = ammoReserve;
    }
    if (SHELL_RELOAD_WEAPONS[currentWeaponKey]) { startShellReload(SHELL_RELOAD_WEAPONS[currentWeaponKey]); return; }
    const targetCapacity = getMaxClipFor(currentWeaponKey);
    if (ammoClip >= targetCapacity || ammoReserve <= 0 || isReloading || isBoltCycling) return;

    while (reloadTimers.length) clearTimeout(reloadTimers.pop());

    pendingBoltCycle = false; isReloading = true; isADS = false; burstShotsRemaining = 0;
    gunGroup.visible = true; document.getElementById('sniper-scope').style.opacity = '0';
    const clipEl = document.getElementById('ammo-clip');
    if (clipEl) { clipEl.classList.remove('ammo-low'); clipEl.classList.add('ammo-reloading'); clipEl.innerText = 'RLD'; }

    const baseReloadMs = (typeof playReloadAnimation === 'function') ? playReloadAnimation() : 1400;
    const hxReloadMult = (window.Heroic && window.Heroic.active && window.Heroic.getPlayerStats)
        ? (window.Heroic.getPlayerStats()?.reloadSpeedMult || 1.0)
        : 1.0;
    const reloadMs = (baseReloadMs * getAdrenalineMultiplier('reload')) / Math.max(0.5, hxReloadMult);
    reloadStartTime = performance.now();
    reloadDurationMs = Math.max(250, reloadMs);
    if (typeof playReloadSound === 'function') playReloadSound(currentWeapon.soundProfile || currentWeaponKey, reloadMs, baseReloadMs);

    reloadTimers.push(setTimeout(() => {
        if (!isReloading) return;
        const needed = targetCapacity - ammoClip;
        let added = Math.min(needed, ammoReserve);
        if (window.BR && window.BR.active && typeof window.consumeBackpackAmmoForWeapon === 'function') {
            added = window.consumeBackpackAmmoForWeapon(currentWeaponKey, needed);
            ammoClip += added;
            ammoReserve = window.getBackpackAmmoForWeapon(currentWeaponKey);
        } else {
            ammoClip += added; ammoReserve -= added;
        }
        if (window.Heroic && window.Heroic.active && window.HeroicSkills) {
            window.HeroicSkills.onPlayerReload(window.Heroic.getPlayerStats());
        }
        if (spawnedSlots[activeSlot] && spawnedSlots[activeSlot].key === currentWeaponKey) {
            spawnedSlots[activeSlot].clip = ammoClip; spawnedSlots[activeSlot].reserve = ammoReserve;
        }
        isReloading = false; updateAmmoHUD();
        if (typeof cancelReloadSounds === 'function') cancelReloadSounds();
        if (typeof stopReloadAnimation === 'function') stopReloadAnimation();
        const ammoBox = document.getElementById('ammo-display-box');
        if (ammoBox) { ammoBox.classList.add('ammo-replenish'); setTimeout(() => ammoBox.classList.remove('ammo-replenish'), 160); }
        if (currentWeaponKey === 'rpg' && weaponAnim && weaponAnim.fullMags) {
            weaponAnim.fullMags.forEach(m => { if (m) m.visible = (ammoClip > 0); });
        }
        if (currentWeapon.isBoltAction && !isDead) startBoltActionSequence(false);
    }, reloadMs));
}

let _lastDryFireAt = 0;
function shoot() {
    if (isHoldingUtility || isUtilityViewmodelBusy()) return; // utility in hand: cannot fire gun or melee
    if (window.Heroic && window.Heroic.active && window.HeroicSkills && window.HeroicSkills.isPlayerWeaponsHolstered()) return;
    if (currentWeapon.type === 'MELEE') { meleeAttack('slash'); return; }
    if (isReloading) {
        if (ammoClip > 0 && !isDead) {
            cancelReload(); // firing immediately interrupts reload for all weapons
        } else {
            return;
        }
    }
    if (ammoClip <= 0) {
        const tNow = performance.now();
        if (!isDead && !isBoltCycling && tNow - _lastDryFireAt > 220) {
            _lastDryFireAt = tNow;
            if (typeof playMechanicalClick === 'function') playMechanicalClick(360);
        }
        return;
    }
    if (isReloading || isDead || isBoltCycling || pendingBoltCycle) return;
    const now = performance.now();
    const hxStats = (window.Heroic && window.Heroic.active && window.Heroic.getPlayerStats) ? window.Heroic.getPlayerStats() : null;
    if (isSprinting && !isSliding && lastHorizSpeed > 2) {
        isSprinting = false; sprintCancelledByFire = true;
        sprintFireReadyAt = now + SPRINT_FIRE_DELAY_MS * (hxStats ? hxStats.sprintToFireMult : 1.0);
        sprintResumeAt = now + SPRINT_RESUME_DELAY_MS;
    }
    if (now < sprintFireReadyAt) return;
    const activeRpm = ((currentFireMode === FireMode.BURST && currentWeapon.burstFireRate && burstShotsRemaining > 0 && burstShotsRemaining < (currentWeapon.burstCount || 2))
        ? currentWeapon.burstFireRate
        : currentWeapon.fireRate) * (hxStats ? hxStats.rpmMult : 1.0);
    const fireInterval = 60000 / activeRpm;
    if (now - lastShotTime < fireInterval) return;

    executeShot();
}

function executeShot() {
    if (isDead || isReloading) return;
    const now = performance.now();
    lastShotTime = now;
    sprintResumeAt = now + SPRINT_RESUME_DELAY_MS;
    const hxStats = (window.Heroic && window.Heroic.active && window.Heroic.getPlayerStats) ? window.Heroic.getPlayerStats() : null;
    const isHeroicFinalRounds = Boolean(hxStats && hxStats.flags && hxStats.flags.finalRound && ammoClip <= 3);
    const isMuzzleSuppressed = Boolean(
        (currentLoadout && currentLoadout.muzzle === 'suppressor')
        || currentWeaponKey === 'mp5sd' || currentWeaponKey === 'asval' || currentWeaponKey === 'vss'
    );
    const hxShotMeta = (window.Heroic && window.Heroic.active && window.HeroicSkills)
        ? window.HeroicSkills.onPlayerShoot(hxStats, currentWeapon, controls?.getObject?.()?.position, isMuzzleSuppressed)
        : { usedBigBullet: false, usedDevastating: false };
    if (!(hxStats && hxStats.flags && hxStats.flags.infiniteMag)) {
        ammoClip--;
    }
    let bigBulletPrimaryHandled = false;
    if (hxShotMeta.usedBigBullet && window.Heroic && window.Heroic.opponentBot && window.Heroic.opponentBot.health > 0) {
        // Big Bullet: pierces all walls along camera aim ray at 70% damage
        const bot = window.Heroic.opponentBot;
        if (bot.mesh) {
            const camDir = new THREE.Vector3();
            camera.getWorldDirection(camDir);
            const ray = new THREE.Raycaster(camera.getWorldPosition(new THREE.Vector3()), camDir, 0.2, 80);
            const botHits = ray.intersectObject(bot.mesh, true);
            if (botHits.length > 0) {
                const hit = botHits[0];
                const isHead = Boolean(hit.object && /head/i.test(hit.object.name || ''));
                const baseDmg = (currentWeapon.damage || 28) * (isHead ? 1.5 : 1.0) * (isHeroicFinalRounds ? 1.20 : 1.0);
                window.Heroic.onBotDamaged(bot, baseDmg, isHead, hit.point, hit.object?.name || 'torso', 'BIG BULLET', {
                    isWallbang: true,
                    usedDevastating: hxShotMeta.usedDevastating
                });
                bigBulletPrimaryHandled = true;
            }
        }
    }
    if (spawnedSlots[activeSlot] && spawnedSlots[activeSlot].key === currentWeaponKey) {
        spawnedSlots[activeSlot].clip = ammoClip;
    }
    semiFiredThisPull = true;
    if (currentFireMode === FireMode.BURST && burstShotsRemaining > 0) burstShotsRemaining--;

    updateAmmoHUD();
    if (currentWeaponKey === 'revolver' && typeof updateRevolverBulletsDisplay === 'function') {
        updateRevolverBulletsDisplay(weaponAnim, ammoClip);
    }
    if (ammoClip <= 0) {
        burstShotsRemaining = 0;
        if (!currentWeapon.isBoltAction) setTimeout(() => { if (ammoClip <= 0 && ammoReserve > 0 && !isReloading) startReload(); }, 300);
    }

    if (typeof playGunshotSound === 'function') playGunshotSound(currentWeapon.soundProfile || currentWeaponKey);
    triggerMuzzleFlash();

    if (currentWeapon.isBoltAction) {
        if (isADS) pendingBoltCycle = true;
        else { if (typeof playBoltActionSound === 'function') playBoltActionSound(); startBoltActionSequence(); }
    } else if (currentWeaponKey !== 'revolver' && currentWeaponKey !== 'rpg') {
        if (currentWeaponKey === 'lynx' && typeof triggerLynxBarrelRecoil === 'function') triggerLynxBarrelRecoil();
        if (typeof ejectShell === 'function') ejectShell();
    }

    if (currentWeaponKey === 'rpg') {
        if (weaponAnim && weaponAnim.fullMags) {
            weaponAnim.fullMags.forEach(m => { if (m) m.visible = false; });
        }
        launchRpgRocket();
        return;
    }

    const muzzle = ATTACHMENTS.muzzle[currentLoadout.muzzle] || ATTACHMENTS.muzzle.none;
    const stock = ATTACHMENTS.stock[currentLoadout.stock] || ATTACHMENTS.stock.standard;
    const handle = ATTACHMENTS.handle[currentLoadout.handle] || ATTACHMENTS.handle.none;
    const mag = ATTACHMENTS.mag[currentLoadout.mag] || ATTACHMENTS.mag.standard;
    const adrRecoilMod = getAdrenalineMultiplier('recoil');
    const hxRecoilMod = hxStats ? (hxStats.recoilMult || 1.0) : 1.0;
    const totalClimbMod = (muzzle.recoilClimbMod || 1.0) * (stock.recoilClimbMod || 1.0) * (handle.recoilClimbMod || 1.0) * (mag.recoilClimbMod || 1.0) * adrRecoilMod * hxRecoilMod;
    const totalKickHMod = (muzzle.recoilKickHMod || 1.0) * (handle.recoilKickHMod || 1.0) * adrRecoilMod * hxRecoilMod;

    continuousShots++;
    const sprayFactor = Math.min(1.45, 1.0 + (continuousShots * 0.022));
    const stanceMultiplier = playerStance === 'CROUCH' ? 0.72 : (playerStance === 'PRONE' ? 0.50 : 1.0);
    const adsReduction = isADS ? 0.55 : 1.0;
    const scopeRecoil = (ATTACHMENTS.scope[currentLoadout.scope] || ATTACHMENTS.scope.iron).recoilMod || 1.0;

    controls.pitchObject.rotation.x = THREE.MathUtils.clamp(
        basePitch + cameraRecoilSpring.position.x + prevBreathOffsetY,
        -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01
    );
    controls.yawObject.rotation.y = baseYaw + cameraRecoilSpring.position.y + prevBreathOffsetX;
    camera.updateMatrixWorld(true); gunGroup.updateMatrixWorld(true);

    const isAug3xScope = ((currentWeaponKey === 'aug' || currentWeaponKey === 'g36') && (currentLoadout.scope === 'iron' || !currentLoadout.scope));
    const isSniperOverlay = ATTACHMENTS.scope[currentLoadout.scope]?.useSniperOverlay || isAug3xScope;
    const effectiveScopeDelay = SNIPER_SCOPE_DELAY_MS / getCombinedAdsSpeedMult();
    const scopeActiveNow = isADS && !isBoltCycling && isSniperOverlay && (performance.now() - adsStartTime) >= effectiveScopeDelay;
    const adsSightLock = isADS ? 0.35 : 1.0;

    const camQuat = camera.getWorldQuaternion(new THREE.Quaternion());
    const sightPitchOffset = scopeActiveNow ? 0 : (recoilRotSpring.position.x * (isADS ? adsSightLock : 0.35));
    const sightYawOffset = scopeActiveNow ? 0 : (recoilRotSpring.position.y * (isADS ? adsSightLock : 0.35));
    const sightRecoilEuler = new THREE.Euler(sightPitchOffset, sightYawOffset, 0, 'YXZ');
    const sightQuat = camQuat.clone().multiply(new THREE.Quaternion().setFromEuler(sightRecoilEuler));

    const airAdsPenalty = (isADS && (!isGrounded || isSliding)) ? (currentWeapon.isHeavySniper ? 0.032 : 0.010) : 0;
    let spreadRad = isADS ? airAdsPenalty : ((currentWeapon.spreadBase || 4) * 0.0020 + crosshairSpread * 0.0026);
    const isHeavySniper = Boolean(currentWeapon.isHeavySniper);
    if (isHeavySniper && !wasRMBHeldDuringBolt && !isADS) {
        const movePenalty = lastHorizSpeed > 1.0 ? 0.08 : 0;
        const baseNoScope = currentWeaponKey === 'mosin' ? 0.11 : 0.16;
        spreadRad = (baseNoScope + movePenalty + (crosshairSpread * 0.004)) * 2;
    }
    if (hxStats) {
        if (lastHorizSpeed > 0.6) spreadRad *= (hxStats.moveSpreadMult || 1.0);
        if (!isGrounded || isSliding) spreadRad *= (hxStats.airSpreadMult || 1.0);
        if (window.HeroicSkills && window.HeroicSkills.isSecondJumpAirborne) {
            spreadRad = Math.max(spreadRad, 0.015) * 1.30; // Double Jump 2nd-jump +30% spread
        }
    }

    const fireDir = new THREE.Vector3(0, 0, -1).applyQuaternion(sightQuat);
    const camRight = new THREE.Vector3(1, 0, 0).applyQuaternion(sightQuat);
    const camUp = new THREE.Vector3(0, 1, 0).applyQuaternion(sightQuat);

    const muzzlePos = getMuzzleWorldPos();
    const camOrigin = camera.getWorldPosition(new THREE.Vector3());
    const isBRMatch = !!(window.BR && (window.BR.enabled || window.BR.active));
    const isHeroicMatch = !!(window.Heroic && window.Heroic.active);
    const botParts = [];
    bots.forEach(b => {
        if (isHeroicMatch ? b.heroicMode : (isBRMatch ? (b.isRemote || b.brMode) : (b.isRemote || b.brMode || botsEnabled))) {
            if (b.state !== 'RAGDOLL') b.ragdollLinks.forEach(l => botParts.push(l.mesh));
        }
    });
    ballisticsRay.set(camOrigin, fireDir);
    ballisticsRay.near = 0.1; ballisticsRay.far = 250;
    const aimHits = ballisticsRay.intersectObjects([...collidableObjects, ...botParts], false);
    const targetPoint = (aimHits.length > 0 && aimHits[0].distance > 1.2) ? aimHits[0].point.clone() : camOrigin.clone().addScaledVector(fireDir, 120);

    const spawnOrigin = isADS ? camOrigin.clone().addScaledVector(fireDir, 0.65).addScaledVector(camUp, -0.005) : muzzlePos;
    const convergedDir = isADS ? fireDir.clone() : targetPoint.sub(spawnOrigin).normalize();

    // Shotgun Buckshot vs Single Projectile
    const pelletCount = currentWeapon.pellets || 1;
    const muzzleVelMod = (muzzle.velocityMod || 1.0) * (hxStats ? (hxStats.bulletSpeedMult || 1.0) : 1.0);
    const muzzleRangeMod = (muzzle.rangeMod || 1.0) * (hxStats ? (hxStats.falloffRangeMult || 1.0) : 1.0);
    const hxGravityMod = hxStats ? (hxStats.bulletDropMult || 1.0) : 1.0;
    const hxProjDmgMult = isHeroicFinalRounds ? 1.20 : 1.0;
    const hxLongRangeMult = hxStats ? (hxStats.longRangeDmgMult || 1.0) : 1.0;
    for (let p = 0; p < pelletCount; p++) {
        let pelletDir = convergedDir.clone();
        if (pelletCount > 1 || spreadRad > 0) {
            const pAngle = Math.random() * Math.PI * 2;
            const pRadius = Math.sqrt(Math.random()) * (pelletCount > 1 ? (currentWeapon.pelletSpread || 0.04) * (isADS ? 0.85 : 1.55) : spreadRad);
            pelletDir.addScaledVector(camRight, Math.cos(pAngle) * pRadius).addScaledVector(camUp, Math.sin(pAngle) * pRadius).normalize();
        }
        spawnBallisticProjectile({
            origin: spawnOrigin, direction: pelletDir, weapon: currentWeapon, colorHex: currentWeapon.color,
            velocityMod: muzzleVelMod, rangeMod: muzzleRangeMod, gravityMod: hxGravityMod,
            heroicDmgMult: hxProjDmgMult, longRangeDmgMult: hxLongRangeMult,
            usedDevastating: Boolean(hxShotMeta && hxShotMeta.usedDevastating && p === 0),
            bigBulletPrimaryHandled: Boolean(bigBulletPrimaryHandled && p === 0),
            skipPuff: (pelletCount > 1 && (p % 2 === 1))
        });
    }
    if (window.MP && window.MP.active) window.MP.onLocalShot(spawnOrigin, convergedDir, currentWeaponKey, currentLoadout && currentLoadout.muzzle === 'suppressor');

    const posKickZ = currentWeapon.gunKickZ * 38.0 * (isADS ? 0.72 : 1.0) * scopeRecoil;
    const posKickY = (currentWeapon.gunKickUp || 0.003) * 28.0 * adsReduction;
    const posKickX = (Math.random() - 0.5) * 2 * currentWeapon.recoilKickH * 24.0 * totalKickHMod * adsReduction;

    const pitchScale = currentWeapon.isHeavySniper ? 44.0 : (currentWeaponKey === 'toz34' ? 82.0 : 62.0);
    const rotPitch = currentWeapon.gunRotX * pitchScale * totalClimbMod * sprayFactor * stanceMultiplier * (isADS ? 0.68 : 1.0) * scopeRecoil;
    const rotYaw = (Math.random() - 0.5) * 2 * (currentWeapon.gunRotY || 0.004) * 52.0 * totalKickHMod * (isADS ? 0.60 : 1.0);
    const rotRoll = (Math.random() - 0.5) * 2 * (currentWeapon.gunRotZ || 0.006) * 62.0 * (isADS ? 0.55 : 1.0);

    recoilPosSpring.shove(new THREE.Vector3(posKickX, posKickY, posKickZ));
    recoilRotSpring.shove(new THREE.Vector3(rotPitch, rotYaw, rotRoll));

    // Learnable S-curve pattern after shot 4 with mild organic variance + auto-recovery tracking
    const patternBias = continuousShots <= 3 ? 0 : Math.sin((continuousShots - 3) * 0.52) * 0.55;
    const randBias = (Math.random() - 0.5) * (continuousShots <= 3 ? 0.65 : 0.45);
    const climb = currentWeapon.recoilClimb * 1.45 * totalClimbMod * sprayFactor * stanceMultiplier * (isADS ? 0.85 : 1.0) * scopeRecoil;
    const horiz = (patternBias + randBias) * currentWeapon.recoilKickH * 1.35 * totalKickHMod * sprayFactor * stanceMultiplier;
    basePitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, basePitch + climb));
    baseYaw += horiz;
    recoilRecoverPitch = Math.min(0.28, recoilRecoverPitch + climb);
    recoilRecoverYaw = THREE.MathUtils.clamp(recoilRecoverYaw + horiz, -0.18, 0.18);

    const camFollow = isADS ? 0.72 : 0.55;
    cameraRecoilSpring.shove(new THREE.Vector3(rotPitch * camFollow, rotYaw * camFollow, rotRoll * 0.25));

    const baseFovPunch = currentWeapon.isHeavySniper ? 1.55 : ((currentWeapon.pellets || 1) > 1 ? 1.35 : Math.min(1.0, (currentWeapon.damage || 28) * 0.012));
    fovKickSpring.shove(baseFovPunch * (isADS ? 0.5 : 1.0));

    crosshairSpread = Math.min(28, crosshairSpread + (currentWeapon.isHeavySniper ? 18 : 4.2) * totalClimbMod);
    crosshairBloomSpring.shove(currentWeapon.isHeavySniper ? 210 : 95);
}

function triggerRespawn() {
    if (window.BR && window.BR.active && !window.BR.intentDeploy) return;
    if (typeof respawnInterval !== 'undefined' && respawnInterval) {
        clearInterval(respawnInterval);
        respawnInterval = null;
    }
    _recentIncomingHits = [];
    adsSpring.reset(0); fovKickSpring.reset(0);
    recoilRecoverPitch = 0; recoilRecoverYaw = 0;
    coyoteTimer = 0; jumpBufferTimer = 0; stepDistAccum = 0;
    isDead = false; playerHasDeployed = true; window.playerHasDeployed = true; health = 100; maxPlayerHealth = 100;
    playerKillStreak = 0;
    utilityRegenTimes = 0;
    adrenalineTimer = 0;
    goldenAppleTimer = 0;
    goldenAppleRegenActive = false;
    resetUtilityRuntimeState(); // UX.reset(), clears active arrays, buffs, cooldowns, overlays
    restockAllUtilities();
    updateKillstreakHUD();
    initSpawnLoadout();
    grenadeCount = utilityCounts[selectedGrenadeKey] || 0; updateGrenadeHUD();
    breathStamina = 1.0; breathExhausted = false;
    isSliding = false; isDiving = false; isVaulting = false; isBoltCycling = false; pendingBoltCycle = false; playerStance = 'STAND';
    slideCooldown = 0; diveCooldown = 0;
    eyeHeightSpring.reset(1.6);
    updateHealthHUD(); updateAmmoHUD();
    if (!window.BR || !window.BR.active) {
        const spawn = (typeof pickBestSpawnPoint === 'function')
            ? pickBestSpawnPoint({ forBot: false })
            : MAP_SPAWNS[Math.floor(Math.random() * MAP_SPAWNS.length)];
        if (spawn && spawn.pos) {
            controls.getObject().position.copy(spawn.pos);
            baseYaw = spawn.yaw; basePitch = 0;
        }
    }
    isADS = false; gunGroup.visible = Boolean(playerHasDeployed); document.getElementById('sniper-scope').style.opacity = '0';
    if (window.MP && window.MP.active) window.MP.onLocalRespawn();
    controls.lock();
}

function toggleStandardInventory(force) {
    let modal = document.getElementById('br-inventory-screen');
    if (!modal && window.PUBGInventory) {
        window.PUBGInventory.buildDOM(window.BR, toggleStandardInventory);
        modal = document.getElementById('br-inventory-screen');
    }
    if (!modal) return;
    const isCurrentlyOpen = !modal.classList.contains('hidden');
    const open = (force === undefined) ? !isCurrentlyOpen : !!force;
    if (open) {
        modal.classList.remove('hidden');
        if (window.PUBGInventory) window.PUBGInventory.refresh(true, window.BR);
        try { if (controls && controls.isLocked) controls.unlock(); } catch (e) {}
    } else {
        modal.classList.add('hidden');
        try { if (controls && !controls.isLocked) controls.lock(); } catch (e) {}
    }
}
window.toggleStandardInventory = toggleStandardInventory;

/* --- Keyboard & Mouse Inputs --- */
window.addEventListener('keydown', (e) => {
    // PUBG Backpack / Inventory screen toggle
    const _invModal = document.getElementById('br-inventory-screen');
    const _isInvOpen = _invModal && !_invModal.classList.contains('hidden');
    if (_isInvOpen) {
        if (e.code === 'Tab' || e.code === 'KeyI' || e.code === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            if (window.BR && window.BR.active && typeof toggleInventory === 'function') {
                toggleInventory(false);
            } else if (typeof toggleStandardInventory === 'function') {
                toggleStandardInventory(false);
            } else {
                _invModal.classList.add('hidden');
                try { if (controls && !controls.isLocked) controls.lock(); } catch (err) {}
            }
            return;
        }
    }
    if (window.PostMatch && window.PostMatch.active) {
        if (e.code === 'Digit1' || e.code === 'Numpad1') {
            e.preventDefault();
            window.PostMatch.castVote(0);
            return;
        }
        if (e.code === 'Digit2' || e.code === 'Numpad2') {
            e.preventDefault();
            window.PostMatch.castVote(1);
            return;
        }
        if (e.code === 'Digit3' || e.code === 'Numpad3') {
            e.preventDefault();
            window.PostMatch.castVote(2);
            return;
        }
        if (e.code === 'Tab') e.preventDefault();
        return;
    }
    if (isDead) {
        return;
    }

    if (e.code === 'KeyK' && playerHasDeployed && !isDead && !(window.BR && window.BR.active)) {
        const ae = document.activeElement;
        const isTyping = ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName);
        const modalOpen = ['loadout-screen', 'case-modal', 'post-match-modal']
            .some(id => {
                const m = document.getElementById(id);
                return m && !m.classList.contains('hidden');
            });
        if (!isTyping && !modalOpen) {
            simulateEnemyKill();
            return;
        }
    }

    if (!controls.isLocked) {
        return;
    }
    
    // Slot 1 = Primary, Slot 2 = Secondary, Q = Quick Swap (overridden by Active Skill 1 in Heroic)
    if (e.code === 'Digit1') { equipSlot('primary'); return; }
    if (e.code === 'Digit2') { equipSlot('secondary'); return; }
    if (e.code === 'KeyQ') {
        if (window.Heroic && window.Heroic.active) {
            if (typeof window.Heroic.triggerActiveSlot === 'function') window.Heroic.triggerActiveSlot('Q');
            return;
        }
        if (isHoldingUtility) { equipSlot(lastGunSlot || 'primary', true); return; }
        equipSlot(activeSlot === 'melee' ? lastGunSlot : (activeSlot === 'primary' ? 'secondary' : 'primary'));
        return;
    }
    if (e.code === 'Digit3') { equipSlot('melee'); return; }
    if (e.code === 'KeyE') {
        if (window.Heroic && window.Heroic.active) {
            if (typeof window.Heroic.triggerActiveSlot === 'function') window.Heroic.triggerActiveSlot('E');
            return;
        }
        if (typeof interactWithDoor === 'function') {
            interactWithDoor();
        }
        return;
    }
    
    // Tactical Utilities & Hotkeys (Slot 4 = Grenade, Slot 5 = Equipment)
    if (e.code === 'KeyG') {
        if (isHoldingUtility && activeUtilityId === 'grenade' && grenadeCookState.holding) {
            if (!e.repeat) releaseFragThrow();
            return;
        }
        if (!isHoldingUtility) {
            selectOrUseUtility(selectedGrenadeKey);
        } else {
            useActiveUtility();
        }
        return;
    }
    if (e.code === 'Digit4') { selectOrUseUtility(selectedGrenadeKey); return; }
    if (e.code === 'Digit5') { selectOrUseUtility(selectedEquipmentKey); return; }
    if (e.code === 'Digit6') {
        if (selectedGrenadeKey === 'molotov' || selectedEquipmentKey === 'molotov') selectOrUseUtility('molotov');
        else showUtilityToast('MOLOTOV NOT EQUIPPED IN LOADOUT', 'warn', 1200);
        return;
    }
    if (e.code === 'Digit7') {
        if (selectedGrenadeKey === 'flashbang' || selectedEquipmentKey === 'flashbang') selectOrUseUtility('flashbang');
        else showUtilityToast('FLASHBANG NOT EQUIPPED IN LOADOUT', 'warn', 1200);
        return;
    }
    if (e.code === 'Digit8') {
        if (selectedGrenadeKey === 'medkit' || selectedEquipmentKey === 'medkit') selectOrUseUtility('medkit');
        else showUtilityToast('MEDKIT NOT EQUIPPED IN LOADOUT', 'warn', 1200);
        return;
    }
    if (e.code === 'Digit9') {
        if (selectedGrenadeKey === 'syringe' || selectedEquipmentKey === 'syringe') selectOrUseUtility('syringe');
        else showUtilityToast('SYRINGE NOT EQUIPPED IN LOADOUT', 'warn', 1200);
        return;
    }
    if (e.code === 'Digit0') {
        if (selectedGrenadeKey === 'golden_apple' || selectedEquipmentKey === 'golden_apple') selectOrUseUtility('golden_apple');
        else showUtilityToast('GOLDEN APPLE NOT EQUIPPED IN LOADOUT', 'warn', 1200);
        return;
    }
    if (e.code === 'Minus' || e.code === 'KeyX') {
        if (selectedGrenadeKey === 'ammobox' || selectedEquipmentKey === 'ammobox') selectOrUseUtility('ammobox');
        else showUtilityToast('AMMO BOX NOT EQUIPPED IN LOADOUT', 'warn', 1200);
        return;
    }
    if (e.code === 'KeyJ') {
        if (selectedGrenadeKey === 'jumppad' || selectedEquipmentKey === 'jumppad') selectOrUseUtility('jumppad');
        else showUtilityToast('JUMP PAD NOT EQUIPPED IN LOADOUT', 'warn', 1200);
        return;
    }
    if (e.code === 'Equal' || e.code === 'KeyH') {
        if (window.BR && window.BR.active) {
            const slots = window.spawnedSlots || {};
            if (slots.primary && slots.primary.key === 'rpg') { equipSlot('primary'); return; }
            if (slots.secondary && slots.secondary.key === 'rpg') { equipSlot('secondary'); return; }
        }
        if (selectedGrenadeKey === 'rpg' || selectedEquipmentKey === 'rpg') selectOrUseUtility('rpg');
        else showUtilityToast('RPG NOT EQUIPPED IN LOADOUT', 'warn', 1200);
        return;
    }
    if (e.code === 'BracketLeft') { cycleUtility(-1); return; }
    if (e.code === 'BracketRight') { cycleUtility(1); return; }

    if (e.code === 'KeyV') { if (!isHoldingUtility) cycleFireMode(); return; }
    if (e.code === 'KeyF') {
        if (window.BR && window.BR.active && typeof window.BR.tryDeployManualParachute === 'function') {
            if (window.BR.tryDeployManualParachute()) return;
        }
        if (!e.repeat && (!isHoldingUtility || activeUtilityId === 'rpg')) startInspect();
        return;
    }
    if (e.code === 'KeyK') { simulateEnemyKill(); return; }

    switch (e.code) {
        case 'KeyW': moveState.forward = true; break;
        case 'KeyS': moveState.backward = true; break;
        case 'KeyA': moveState.left = true; break;
        case 'KeyD': moveState.right = true; break;
        case 'ShiftLeft':
            shiftHeld = true; sprintCancelledByFire = false;
            crouchHeld = true;
            if (!isADS && playerStance === 'STAND' && !isSliding && !isVaulting && !isInWater) {
                isSprinting = true;
                if (!isHoldingUtility || activeUtilityId === 'rpg') gunGroup.visible = true;
                document.getElementById('sniper-scope').style.opacity = '0';
            } break;
        case 'KeyC': case 'ControlLeft':
            crouchHeld = true;
            if (isInWater) break;
            // Ignore OS key auto-repeat: holding the key used to fire a 2nd keydown that cancelled the slide.
            if (e.repeat || !isGrounded || isVaulting || isDiving) break;
            const isMoving = moveState.forward || moveState.backward || moveState.left || moveState.right;
            if ((shiftHeld || isSprinting) && isMoving && !isSliding && slideCooldown <= 0 && playerStance !== 'PRONE') {
                startSlide(); break;
            }
            if (isSliding) { endSlide(); }
            else { playerStance = playerStance === 'CROUCH' ? 'STAND' : 'CROUCH'; }
            if (playerStance !== 'STAND') isSprinting = false;
            eyeHeightSpring.setTarget((playerStance === 'CROUCH' ? 1.0 : 1.6) * getHeroicEyeScale());
            break;
        case 'KeyZ': {
            if (e.repeat || isVaulting || isDiving) break;
            const isMovingZ = moveState.forward || moveState.backward || moveState.left || moveState.right;
            const hxMoonDive = Boolean(!isGrounded && window.Heroic && window.Heroic.active && window.Heroic.getPlayerStats?.()?.flags?.moonGravity);
            // Dolphin dive: sprinting (or sliding) + prone key launches you forward and lands you prone (or midair with Moon Gravity).
            if ((isGrounded || hxMoonDive) && (isSprinting || shiftHeld || isSliding || hxMoonDive) && isMovingZ && (diveCooldown <= 0 || hxMoonDive) && playerStance !== 'PRONE') {
                startDive(); break;
            }
            if (!isGrounded) break;
            if (isSliding) endSlide();
            playerStance = playerStance === 'PRONE' ? 'STAND' : 'PRONE';
            if (playerStance !== 'STAND') isSprinting = false;
            eyeHeightSpring.setTarget((playerStance === 'PRONE' ? 0.45 : 1.6) * getHeroicEyeScale());
            break;
        }
        case 'Space':
            spaceHeld = true;
            if (isInWater) break;
            if (isDiving) break;
            if (tryInitiateVault()) break;
            if (canJump && (isGrounded || coyoteTimer > 0) && !isVaulting) {
                if (isSliding) { endSlide(); velocity.x *= 1.08; velocity.z *= 1.08; }
                playerStance = 'STAND'; eyeHeightSpring.setTarget(1.6 * getHeroicEyeScale());
                const hxJumpMult = (window.Heroic && window.Heroic.active && window.Heroic.getPlayerStats)
                    ? (window.Heroic.getPlayerStats()?.jumpHeightMult || 1.0)
                    : 1.0;
                const baseJv = (currentMapConfig && currentMapConfig.jumpVelocity) ? currentMapConfig.jumpVelocity : (isSprinting || shiftHeld ? 12.5 : 11.0);
                velocity.y = baseJv * Math.sqrt(Math.max(0.4, hxJumpMult));
                canJump = false; isGrounded = false; coyoteTimer = 0; jumpBufferTimer = 0; landingDip = -0.12;
                if (window.HeroicSkills) { window.HeroicSkills.airJumpsUsed = 0; window.HeroicSkills.isSecondJumpAirborne = false; }
            } else if (!isGrounded && !isVaulting && window.Heroic && window.Heroic.active && window.HeroicSkills &&
                       window.Heroic.getPlayerStats?.()?.flags?.doubleJump && window.HeroicSkills.airJumpsUsed < 1 && !window.HeroicSkills.isMobilityLocked()) {
                const hxStats = window.Heroic.getPlayerStats();
                window.HeroicSkills.airJumpsUsed += 1;
                window.HeroicSkills.isSecondJumpAirborne = true;
                velocity.y = 11.0 * Math.sqrt(0.70 * Math.max(0.4, hxStats.jumpHeightMult || 1.0));
                landingDip = -0.06;
            } else if (!isGrounded && !isVaulting) {
                jumpBufferTimer = 0.12;
            } break;
        case 'KeyB':
            if (!e.repeat) toggleBots();
            break;
        case 'KeyR':
            if (isHoldingUtility && activeUtilityId === 'grenade') {
                if (!e.repeat) pullFragPin();
            } else if (!isHoldingUtility) {
                startReload();
            }
            break;
    }
});

window.addEventListener('keyup', (e) => {
    switch (e.code) {
        case 'KeyW': moveState.forward = false; break;
        case 'KeyS': moveState.backward = false; break;
        case 'KeyA': moveState.left = false; break;
        case 'KeyD': moveState.right = false; break;
        case 'Space': spaceHeld = false; break;
        case 'KeyC': case 'ControlLeft': crouchHeld = false; break;
        case 'ShiftLeft': isSprinting = false; shiftHeld = false; sprintCancelledByFire = false; crouchHeld = false; break;
    }
});
window.addEventListener('mousedown', (e) => {
    if (window.BR && window.BR.isPlayerSpectating && window.BR.isPlayerSpectating()) return;
    if (!controls.isLocked) return;
    if (e.button === 0) {
        if (isHoldingUtility) {
            if (activeUtilityId === 'grenade') {
                if (grenadeCookState.pinPulled && !grenadeCookState.lmbHeld) {
                    releaseFragThrow();
                } else if (!grenadeCookState.holding && !isUtilityViewmodelBusy()) {
                    beginFragReady(true);
                }
                return;
            }
            if (!isUtilityViewmodelBusy()) {
                useUtility(activeUtilityId);
            }
            return;
        }
        window.isMouseDown = true; semiFiredThisPull = false;
        if (currentFireMode === FireMode.BURST && burstShotsRemaining === 0 && ammoClip > 0) {
            burstShotsRemaining = Math.min(currentWeapon.burstCount || 3, ammoClip);
        }
        shoot();
        if (currentWeaponKey === 'AWP' && performance.now() < sprintFireReadyAt) queuedShot = true;
    }
    if (e.button === 2) {
        if (isHoldingUtility && activeUtilityId === 'grenade') {
            if (grenadeCookState.holding || !isUtilityViewmodelBusy()) {
                grenadeCookState.underhand = !grenadeCookState.underhand;
                updateGrenadeCookHUD();
                if (!grenadeCookState.holding) {
                    showUtilityToast(`FRAG THROW: ${grenadeCookState.underhand ? 'UNDERHAND (SHORT)' : 'OVERHAND (FULL)'}`, 'info', 1000);
                }
            }
            return;
        }
        if (isHoldingUtility && activeUtilityId !== 'rpg') return;
        if (currentWeapon.type === 'MELEE') { meleeAttack('stab'); return; }
        wasRMBHeldDuringBolt = true;
        if (isReloading && ammoClip > 0 && !(isHoldingUtility && activeUtilityId === 'rpg')) cancelReload(); // ADS cancels reload if there's ammo in clip
        if (!isBoltCycling && !isReloading) {
            isADS = true; isSprinting = false; adsStartTime = performance.now();
            document.getElementById('sniper-scope').style.opacity = '0'; gunGroup.visible = true;
        }
    }
});
window.addEventListener('mouseup', (e) => {
    if (e.button === 0) {
        window.isMouseDown = false; semiFiredThisPull = false;
        if (grenadeCookState.lmbHeld) {
            grenadeCookState.lmbHeld = false;
            if (grenadeCookState.holding) {
                releaseFragThrow();
            }
        }
    }
    if (e.button === 2) {
        if (isHoldingUtility && activeUtilityId !== 'rpg') return;
        wasRMBHeldDuringBolt = false; isADS = false;
        document.getElementById('sniper-scope').style.opacity = '0'; gunGroup.visible = true;
        if (pendingBoltCycle && (currentWeaponKey === 'AWP' || currentWeaponKey === 'mosin' || currentWeaponKey === 'marlin1895' || currentWeaponKey === 'm200' || currentWeaponKey === 'trg42' || currentWeaponKey === 'dsr1') && !isReloading && !isDead) {
            pendingBoltCycle = false;
            if (typeof playBoltActionSound === 'function') playBoltActionSound();
            startBoltActionSequence();
        }
        if (shiftHeld && playerStance === 'STAND' && !isSliding && !isVaulting && !isBoltCycling) {
            if (performance.now() >= sprintResumeAt) isSprinting = true;
            else sprintCancelledByFire = true; // let the update loop resume sprint once the post-shot delay has passed
        }
    }
});
window.addEventListener('wheel', (e) => {
    if (!controls.isLocked || isDead) return;
    if (Math.abs(e.deltaY) > 0) {
        if (isHoldingUtility) {
            equipSlot(lastGunSlot || 'primary', true);
        } else {
            equipSlot(activeSlot === 'melee' ? lastGunSlot : (activeSlot === 'primary' ? 'secondary' : 'primary'));
        }
    }
});
window.addEventListener('blur', () => {
    window.isMouseDown = false; wasRMBHeldDuringBolt = false; shiftHeld = false; sprintCancelledByFire = false; queuedShot = false;
    moveState.forward = false; moveState.backward = false; moveState.left = false; moveState.right = false; isSprinting = false;
    if (typeof grenadeCookState !== 'undefined' && grenadeCookState.holding) {
        grenadeCookState.lmbHeld = false;
        if (grenadeCookState.pinPulled) releaseFragThrow();
        else cancelFragReady();
    }
});
window.addEventListener('contextmenu', e => e.preventDefault());
window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
    gunCamera.aspect = camera.aspect; gunCamera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    if (typeof applyRenderQuality === 'function') applyRenderQuality();
    if (typeof resizeLoadoutViewer === 'function') resizeLoadoutViewer();
});

/* --- Loadout 3D Viewer (restored) --- */
const loadoutScene = new THREE.Scene();
loadoutScene.background = null;
const loadoutCamera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
loadoutCamera.position.set(0, 0.2, 1.2); loadoutCamera.lookAt(0, 0, 0);
const loadoutRenderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
loadoutRenderer.setClearColor(0x000000, 0);
loadoutRenderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
{ const host = document.getElementById('loadout-viewer'); if (host) host.appendChild(loadoutRenderer.domElement); }
const loadoutLight = new THREE.DirectionalLight(0xffffff, 1.5);
loadoutLight.position.set(2, 5, 3); loadoutScene.add(loadoutLight);
loadoutScene.add(new THREE.AmbientLight(0xffffff, 0.8));
const loadoutGunGroup = new THREE.Group(); loadoutScene.add(loadoutGunGroup);
loadoutGunGroup.rotation.order = 'YXZ';

function resizeLoadoutViewer() {
    const container = document.getElementById('loadout-viewer');
    if (container && container.clientWidth > 0 && container.clientHeight > 0) {
        const w = container.clientWidth; const h = container.clientHeight;
        loadoutRenderer.setSize(w, h); loadoutCamera.aspect = w / h; loadoutCamera.updateProjectionMatrix();
    }
}

const LOADOUT_VIEW_DEFAULT = { yaw: 1.46, pitch: 0.04, panX: 0, panY: 0.01, zoom: 1.06 };
const loadoutView = { ...LOADOUT_VIEW_DEFAULT };
const loadoutTargetView = { ...LOADOUT_VIEW_DEFAULT };
let loadoutViewLerpActive = false;
let loadoutAutoRotate = false;
let loadoutDrag = null;
let loadoutPreviewGun = null;
let loadoutPartAnchorsGroup = {};
let loadoutPartAnchorsLocal = {};

function applyLoadoutView() {
    loadoutGunGroup.rotation.set(loadoutView.pitch, loadoutView.yaw, 0);
    loadoutGunGroup.position.set(loadoutView.panX, loadoutView.panY, 0);
    loadoutGunGroup.scale.setScalar(loadoutView.zoom);

    const centerEl = document.getElementById('pf-loadout-center');
    if (centerEl && centerEl.hasAttribute('data-skin-theme')) {
        const tx = (loadoutView.yaw * -52) + (loadoutView.panX * 48);
        const ty = (loadoutView.pitch * 44) + (loadoutView.panY * -48);
        // Keep scale >= 1.0 so the anchored ::before layer never shrinks inside the viewport while zooming out
        const bgScale = Math.max(1.0, Math.min(1.85, 1 + (loadoutView.zoom - 1) * 0.45));
        centerEl.style.setProperty('--bg-tx', `${tx.toFixed(1)}px`);
        centerEl.style.setProperty('--bg-ty', `${ty.toFixed(1)}px`);
        centerEl.style.setProperty('--bg-scale', bgScale.toFixed(4));
    }
}

(function initLoadoutViewerControls() {
    const el = loadoutRenderer.domElement;
    el.addEventListener('pointerdown', (e) => {
        el.setPointerCapture(e.pointerId);
        loadoutDrag = { x: e.clientX, y: e.clientY, mode: (e.button === 2 || e.shiftKey) ? 'pan' : 'rotate' };
        loadoutAutoRotate = false;
        loadoutViewLerpActive = false;
    });
    el.addEventListener('pointermove', (e) => {
        if (!loadoutDrag) return;
        const dx = e.clientX - loadoutDrag.x, dy = e.clientY - loadoutDrag.y;
        loadoutDrag.x = e.clientX; loadoutDrag.y = e.clientY;
        if (loadoutDrag.mode === 'pan') {
            const h = 2 * loadoutCamera.position.z * Math.tan(THREE.MathUtils.degToRad(loadoutCamera.fov / 2));
            const k = h / Math.max(1, el.clientHeight);
            loadoutView.panX += dx * k; loadoutView.panY -= dy * k;
        } else {
            loadoutView.yaw += dx * 0.01;
            loadoutView.pitch = Math.max(-1.2, Math.min(1.2, loadoutView.pitch + dy * 0.01));
        }
    });
    const endDrag = () => { loadoutDrag = null; };
    el.addEventListener('pointerup', endDrag);
    el.addEventListener('pointercancel', endDrag);
    el.addEventListener('wheel', (e) => {
        e.preventDefault();
        loadoutAutoRotate = false;
        loadoutViewLerpActive = false;
        loadoutView.zoom = Math.max(0.4, Math.min(3.5, loadoutView.zoom * Math.exp(-e.deltaY * 0.001)));
    }, { passive: false });
    el.addEventListener('dblclick', () => {
        if (typeof pfGunsmithFocusPart !== 'undefined' && pfGunsmithFocusPart) {
            if (typeof focusCameraOnGunsmithPart === 'function') focusCameraOnGunsmithPart(pfGunsmithFocusPart);
        } else {
            Object.assign(loadoutTargetView, LOADOUT_VIEW_DEFAULT);
            loadoutViewLerpActive = true;
            loadoutAutoRotate = false;
        }
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
})();

function updateLoadoutViewer() {
    loadoutGunGroup.clear();
    loadoutGunGroup.rotation.set(0, 0, 0); loadoutGunGroup.position.set(0, 0, 0); loadoutGunGroup.scale.setScalar(1);
    loadoutPreviewGun = null;
    loadoutPartAnchorsGroup = {};
    loadoutPartAnchorsLocal = {};

    if (pfCurrentSlot === 'grenade' || pfCurrentSlot === 'equipment') {
        const targetUtilId = (pfCurrentSlot === 'grenade') ? selectedGrenadeKey : (pfCurrentSlot === 'equipment' ? selectedEquipmentKey : activeUtilityId);
        if (targetUtilId === 'rpg') {
            const savedAnim = weaponAnim;
            let rpgGun = null;
            try { rpgGun = createProceduralWeapon('rpg', loadouts.rpg); }
            catch (err) { console.error('[loadout viewer] could not build RPG', err); }
            weaponAnim = savedAnim;
            if (rpgGun) {
                loadoutGunGroup.add(rpgGun);
                loadoutGunGroup.updateMatrixWorld(true);
                const box = new THREE.Box3().setFromObject(rpgGun);
                const center = box.getCenter(new THREE.Vector3());
                const size = box.getSize(new THREE.Vector3());
                const fit = 0.82 / Math.max(size.x, size.y, size.z, 0.0001);
                rpgGun.scale.setScalar(fit);
                rpgGun.position.copy(center).multiplyScalar(-fit);
                applyLoadoutView();
                resizeLoadoutViewer();
                return;
            }
        }
        const utilMesh = createUtilityMesh(targetUtilId);
        if (utilMesh) {
            loadoutGunGroup.add(utilMesh);
            loadoutGunGroup.updateMatrixWorld(true);
            const box = new THREE.Box3().setFromObject(utilMesh);
            const center = box.getCenter(new THREE.Vector3());
            const size = box.getSize(new THREE.Vector3());
            const fit = 0.55 / Math.max(size.x, size.y, size.z, 0.0001);
            utilMesh.scale.setScalar(fit);
            utilMesh.position.copy(center).multiplyScalar(-fit);
            applyLoadoutView();
            resizeLoadoutViewer();
            return;
        }
    }

    const savedAnim = weaponAnim;
    let tempGun = null;
    const isSkinPreviewing = (typeof pfCurrentSlot !== 'undefined' && pfCurrentSlot === 'skins' && typeof pfPreviewSkin !== 'undefined' && pfPreviewSkin && pfPreviewSkin.weaponKey === currentWeaponKey);
    const viewerLoadout = isSkinPreviewing ? Object.assign({}, currentLoadout, { skin: pfPreviewSkin.skinId }) : currentLoadout;
    try { tempGun = createProceduralWeapon(currentWeaponKey, viewerLoadout); }
    catch (err) { console.error('[loadout viewer] could not build weapon', err); }
    weaponAnim = savedAnim;
    if (!tempGun) {
        if (typeof updatePfSkinPreviewMask === 'function') updatePfSkinPreviewMask();
        return;
    }
    tempGun.position.set(0, 0, 0); tempGun.rotation.set(0, 0, 0); tempGun.scale.setScalar(1);
    // The in-game gun gets its per-gun optic offset (SCOPE_TUNE) every frame via applyScopeTune();
    // the preview gun never did, so scopes sat at the raw rail position for every gun without a lucky fit.
    try {
        const opticNode = tempGun.getObjectByName('optic');
        const tuneKey = (viewerLoadout.gun || currentWeaponKey) + ':' + (viewerLoadout.scope || 'iron');
        const hip = (typeof SCOPE_TUNE !== 'undefined') ? SCOPE_TUNE[tuneKey] : null;
        if (opticNode && hip) opticNode.position.set(hip.x, hip.y, hip.z);
    } catch (err) { /* preview-only, never block the viewer */ }
    loadoutGunGroup.add(tempGun);
    loadoutGunGroup.updateMatrixWorld(true);

    // Compute accurate weapon bounding box from visible meshes only, ignoring invisible reload / shell / empty mag nodes
    // and rejecting tiny disconnected 3-vertex rig artifacts that some skinned exports leave far behind the stock.
    const box = new THREE.Box3(), bodyBox = new THREE.Box3(), coreBox = new THREE.Box3(), _bMesh = new THREE.Box3();
    const boxEntries = [];
    tempGun.updateMatrixWorld(true);
    tempGun.traverse(o => {
        let vis = o.visible, isFlash = (o.name === 'muzzleFlash'), isAttach = false;
        let p = o.parent;
        while (p && p !== tempGun) {
            if (!p.visible) { vis = false; break; }
            if (p.name === 'muzzleFlash') isFlash = true;
            if (p.name === 'optic' || p.name === 'muzzleDevice' || p.name === 'attachedGrip' || p.name === 'procmag') isAttach = true;
            p = p.parent;
        }
        if (!vis || isFlash) return;
        if (o.isMesh && o.geometry && !o.isSkinnedMesh) {
            if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
            _bMesh.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
            const sz = _bMesh.getSize(new THREE.Vector3());
            const vc = o.geometry.attributes && o.geometry.attributes.position ? o.geometry.attributes.position.count : 0;
            boxEntries.push({ b: _bMesh.clone(), isAttach, isCore: vc > 12 || Math.max(sz.x, sz.y, sz.z) >= 0.08 });
        } else if (o.isSkinnedMesh && o.skeleton && o.geometry && o.geometry.attributes.position) {
            o.skeleton.update();
            const pos = o.geometry.attributes.position;
            const step = Math.max(1, Math.floor(pos.count / 200));
            _bMesh.makeEmpty();
            const _v = new THREE.Vector3();
            for (let i = 0; i < pos.count; i += step) {
                _v.fromBufferAttribute(pos, i);
                if (typeof o.boneTransform === 'function') o.boneTransform(i, _v);
                _v.applyMatrix4(o.matrixWorld);
                _bMesh.expandByPoint(_v);
            }
            if (!_bMesh.isEmpty()) {
                const sz = _bMesh.getSize(new THREE.Vector3());
                boxEntries.push({ b: _bMesh.clone(), isAttach, isCore: pos.count > 12 || Math.max(sz.x, sz.y, sz.z) >= 0.08 });
            }
        }
    });
    const bodyEntries = boxEntries.filter(e => !e.isAttach);
    if (bodyEntries.length > 0) {
        bodyEntries.forEach(e => { if (e.isCore) coreBox.union(e.b); });
        if (coreBox.isEmpty()) bodyEntries.forEach(e => coreBox.union(e.b));
    }
    if (!coreBox.isEmpty()) {
        const coreNear = coreBox.clone().expandByScalar(0.06);
        boxEntries.forEach(e => {
            if ((!e.isAttach && e.isCore) || coreNear.intersectsBox(e.b)) {
                box.union(e.b);
                if (!e.isAttach) bodyBox.union(e.b);
            }
        });
    }
    if (box.isEmpty()) {
        if (typeof computeWeaponRenderBox === 'function') box.copy(computeWeaponRenderBox(tempGun));
        else box.setFromObject(tempGun);
    }
    if (bodyBox.isEmpty()) bodyBox.copy(box);
    const center = box.getCenter(new THREE.Vector3()); const size = box.getSize(new THREE.Vector3());
    const bodyCenter = bodyBox.getCenter(new THREE.Vector3()); const bodySize = bodyBox.getSize(new THREE.Vector3());

    // Measure accurate local part anchors from the unscaled weapon bounding box and attachment nodes
    const rawAnchors = Object.assign({}, tempGun.userData.partAnchors || {});
    rawAnchors.stock = {
        x: 0,
        y: bodyCenter.y + bodySize.y * 0.04,
        z: bodyBox.max.z - Math.max(0.05, bodySize.z * 0.12)
    };
    rawAnchors.muzzle = {
        x: (tempGun.userData && tempGun.userData.partAnchors && tempGun.userData.partAnchors.muzzle) ? tempGun.userData.partAnchors.muzzle.x : 0,
        y: (tempGun.userData && tempGun.userData.muzzleY !== undefined) ? tempGun.userData.muzzleY : (center.y + size.y * 0.12),
        z: (tempGun.userData && tempGun.userData.muzzleZ !== undefined) ? tempGun.userData.muzzleZ : (box.min.z + Math.min(0.09, size.z * 0.10))
    };
    try {
        const opticNode = tempGun.getObjectByName('optic');
        const sightTarget = (opticNode && opticNode.children && opticNode.children.length > 0)
            ? opticNode
            : (tempGun.userData && tempGun.userData.customIronSight);
        if (sightTarget) {
            const ob = new THREE.Box3().setFromObject(sightTarget);
            if (!ob.isEmpty()) {
                const oc = ob.getCenter(new THREE.Vector3());
                rawAnchors.scope = { x: oc.x, y: oc.y, z: oc.z };
            }
        }
        const muzzleNode = tempGun.getObjectByName('muzzleDevice');
        if (muzzleNode && muzzleNode.children && muzzleNode.children.length > 0) {
            const mb = new THREE.Box3().setFromObject(muzzleNode);
            if (!mb.isEmpty()) {
                const mc = mb.getCenter(new THREE.Vector3());
                rawAnchors.muzzle = { x: mc.x, y: mc.y, z: mc.z };
            }
        }
        const gripNode = tempGun.getObjectByName('attachedGrip') || tempGun.getObjectByName('handle');
        if (gripNode && gripNode.children && gripNode.children.length > 0) {
            const gb = new THREE.Box3().setFromObject(gripNode);
            if (!gb.isEmpty()) {
                const gc = gb.getCenter(new THREE.Vector3());
                rawAnchors.handle = { x: gc.x, y: gc.y, z: gc.z };
            }
        }
    } catch (e) {}

    const fit = 0.8 / Math.max(size.x, size.y, size.z, 0.0001);
    tempGun.scale.setScalar(fit);
    tempGun.position.copy(center).multiplyScalar(-fit);
    loadoutPreviewGun = tempGun;

    Object.keys(rawAnchors).forEach(k => {
        const a = rawAnchors[k];
        loadoutPartAnchorsLocal[k] = new THREE.Vector3(a.x, a.y, a.z);
        loadoutPartAnchorsGroup[k] = new THREE.Vector3(a.x, a.y, a.z).multiplyScalar(fit).add(tempGun.position);
    });

    if (typeof pfGunsmithFocusPart !== 'undefined' && pfGunsmithFocusPart && typeof focusCameraOnGunsmithPart === 'function') {
        focusCameraOnGunsmithPart(pfGunsmithFocusPart, false);
    }

    applyLoadoutView();
    resizeLoadoutViewer();
    if (typeof updatePfSkinPreviewMask === 'function') updatePfSkinPreviewMask();
}

let _loadoutViewerRafId = 0;
function startLoadoutViewerLoop() {
    if (_loadoutViewerRafId) return;
    const step = () => {
        _loadoutViewerRafId = 0;
        const screen = document.getElementById('loadout-screen');
        if (!screen || screen.classList.contains('hidden')) return;
        animateLoadoutViewer();
        _loadoutViewerRafId = requestAnimationFrame(step);
    };
    _loadoutViewerRafId = requestAnimationFrame(step);
}
function stopLoadoutViewerLoop() {
    if (_loadoutViewerRafId) {
        cancelAnimationFrame(_loadoutViewerRafId);
        _loadoutViewerRafId = 0;
    }
}

function animateLoadoutViewer() {
    if (typeof window.updateHackusationSkinColor === 'function') window.updateHackusationSkinColor();
    const screen = document.getElementById('loadout-screen');
    if (screen && !screen.classList.contains('hidden')) {
        const container = document.getElementById('loadout-viewer');
        if (container && container.clientWidth > 0 && container.clientHeight > 0) {
            const w = container.clientWidth; const h = container.clientHeight;
            const curW = loadoutRenderer.domElement.clientWidth;
            const curH = loadoutRenderer.domElement.clientHeight;
            if (curW !== w || curH !== h) {
                resizeLoadoutViewer();
            }
        }
        if (loadoutViewLerpActive && !loadoutDrag) {
            const alpha = 0.16;
            loadoutView.yaw += (loadoutTargetView.yaw - loadoutView.yaw) * alpha;
            loadoutView.pitch += (loadoutTargetView.pitch - loadoutView.pitch) * alpha;
            loadoutView.panX += (loadoutTargetView.panX - loadoutView.panX) * alpha;
            loadoutView.panY += (loadoutTargetView.panY - loadoutView.panY) * alpha;
            loadoutView.zoom += (loadoutTargetView.zoom - loadoutView.zoom) * alpha;
            const err = Math.abs(loadoutTargetView.yaw - loadoutView.yaw) +
                        Math.abs(loadoutTargetView.pitch - loadoutView.pitch) +
                        Math.abs(loadoutTargetView.panX - loadoutView.panX) +
                        Math.abs(loadoutTargetView.panY - loadoutView.panY) +
                        Math.abs(loadoutTargetView.zoom - loadoutView.zoom);
            if (err < 0.0015) {
                Object.assign(loadoutView, loadoutTargetView);
                loadoutViewLerpActive = false;
            }
        } else if (loadoutAutoRotate && !loadoutDrag) {
            loadoutView.yaw += 0.005;
        }
        applyLoadoutView();
        loadoutRenderer.render(loadoutScene, loadoutCamera);
        if (typeof updateGunsmithConnectorLines === 'function') {
            updateGunsmithConnectorLines();
        }
    }
}

function getDeployButtonText() {
    if (playerHasDeployed) return 'RESUME';
    return (window.MP && window.MP.isMultiplayerSelected) ? 'FIND MATCH' : 'DEPLOY';
}
window.getDeployButtonText = getDeployButtonText;

function openLoadoutScreen() {
    const lo = document.getElementById('loadout-screen');
    if (lo) lo.classList.remove('hidden');
    requestAnimationFrame(() => {
        resizeLoadoutViewer();
        if (typeof refreshPfLoadoutUI === 'function') refreshPfLoadoutUI();
        updateLoadoutViewer();
        startLoadoutViewerLoop();
    });
}
function closeLoadoutScreen() {
    stopLoadoutViewerLoop();
    if (typeof clearPfPreviewSkin === 'function') clearPfPreviewSkin();
    const lo = document.getElementById('loadout-screen');
    if (lo) lo.classList.add('hidden');
    const isBrActive = Boolean(window.BR && window.BR.active);
    const isGunGameActive = Boolean(typeof GunGame !== 'undefined' && GunGame && GunGame.enabled && GunGame.active);
    const isHeroicActive = Boolean(window.Heroic && window.Heroic.active);
    if (playerHasDeployed && !isBrActive && !isGunGameActive && !isHeroicActive && typeof equipSlot === 'function') {
        const targetSlot = (pfCurrentSlot === 'secondary' || pfCurrentSlot === 'melee' || pfCurrentSlot === 'primary')
            ? pfCurrentSlot
            : (activeSlot || 'primary');
        equipSlot(targetSlot, true);
    }
}
const btnBackLoadout = document.getElementById('btn-back-loadout');
if (btnBackLoadout) {
    btnBackLoadout.addEventListener('click', closeLoadoutScreen);
}

/* ======== Restored gameplay / HUD functions ======== */
function tryInitiateVault() {
    if (isVaulting || isSliding || isDiving) return false;
    const playerObj = controls.getObject();
    const footY = playerObj.position.y - eyeHeightSpring.position;
    const forward = new THREE.Vector3(-Math.sin(baseYaw), 0, -Math.cos(baseYaw)).normalize();

    const lowOrigin = new THREE.Vector3(playerObj.position.x, footY + 0.55, playerObj.position.z);
    vaultRay.set(lowOrigin, forward);
    vaultRay.near = 0;
    vaultRay.far = 1.65;
    const lowHits = vaultRay.intersectObjects(collidableObjects, false);
    if (lowHits.length === 0) return false;
    const obsHit = lowHits[0];

    const highOrigin = new THREE.Vector3(playerObj.position.x, footY + 1.65, playerObj.position.z);
    vaultRay.set(highOrigin, forward);
    vaultRay.far = obsHit.distance + 0.65;
    if (vaultRay.intersectObjects(collidableObjects, false).length > 0) return false;

    const reach = obsHit.distance + 0.55;
    const ledgeProbe = new THREE.Vector3(
        playerObj.position.x + forward.x * reach,
        footY + 1.7,
        playerObj.position.z + forward.z * reach
    );
    vaultRay.set(ledgeProbe, new THREE.Vector3(0, -1, 0));
    vaultRay.far = 1.6;
    const topHits = vaultRay.intersectObjects(collidableObjects, false);
    if (topHits.length === 0) return false;

    const ledgeY = topHits[0].point.y;
    const heightDiff = ledgeY - footY;
    if (heightDiff < 0.4 || heightDiff > 1.45) return false;

    isVaulting = true;
    vaultTimer = 0;
    playerStance = 'VAULT';
    eyeHeightSpring.setTarget(1.6);
    vaultStartPos.copy(playerObj.position);
    vaultEndPos.set(ledgeProbe.x, ledgeY + 1.62, ledgeProbe.z);

    eyeHeightSpring.shove(-1.8);
    landingDip = -0.10;
    return true;
}

/* ==========================================================================
   TACTICAL UTILITIES SYSTEM v2 (GRENADE, SMOKE, MOLOTOV, FLASHBANG, MEDKIT,
   ADRENALINE SYRINGE, GOLDEN APPLE, AMMO BOX, RPG) & KILLSTREAK REGEN
   --------------------------------------------------------------------------
   Presentation + audio are delegated to window.UX (utilitiesFX.js; frozen API
   in _tools/UTILITY_CONTRACT.md §3). This module owns: balance config, runtime
   cooldown state, the unified use pipeline + first-person utility viewmodel,
   real throwable physics, LOS-aware blast damage, smoke/fire volumes, buffs,
   ammo resupply, bot threat reactions, HUD state and the __utilTest hook.
   ========================================================================== */

/* ------------------------------------------------------------------------- */
/* UX bridge (utilitiesFX.js is a classic script loaded before game.js)       */
/* ------------------------------------------------------------------------- */
function uxAPI() { return (typeof window.UX !== 'undefined' && window.UX) ? window.UX : null; }

function uxAudioPlay(name, opts) {
    const u = uxAPI();
    if (!u || !u.audio || typeof u.audio.play !== 'function') return;
    try { u.audio.play(name, opts); } catch (e) { /* audio must never break gameplay */ }
}
function uxAudioLoop(name, opts) {
    const u = uxAPI();
    if (!u || !u.audio || typeof u.audio.loop !== 'function') return null;
    try { return u.audio.loop(name, opts) || null; } catch (e) { return null; }
}
function uxHandleStop(handle, fade) {
    if (!handle) return;
    try { handle.stop(fade === undefined ? 0.2 : fade); } catch (e) {}
}
function uxHandleDispose(handle) {
    if (!handle) return;
    try { handle.dispose(); } catch (e) {}
}
function uxDisposeObject(obj) {
    if (!obj) return;
    const u = uxAPI();
    if (u && typeof u.disposeObject === 'function') {
        try { u.disposeObject(obj); return; } catch (e) {}
    }
    try { if (obj.parent) obj.parent.remove(obj); } catch (e) {}
}

let utilitiesFXInitialized = false;
function initUtilitiesFX() {
    if (typeof UX === 'undefined' || !UX) return; // utilitiesFX.js is loaded before game.js
    try { UX.init({ scene: scene, camera: camera, renderer: renderer, quality: 'high' }); } catch (e) {}
    try { if (UX.audio && typeof UX.audio.init === 'function') UX.audio.init(); } catch (e) {}
    if (!utilitiesFXInitialized) {
        utilitiesFXInitialized = true;
        try { if (typeof UX.preloadUtilityModels === 'function') UX.preloadUtilityModels(); } catch (e) {}
    }
}
try { initUtilitiesFX(); } catch (e) {}

/* ------------------------------------------------------------------------- */
/* Shared math / raycast scratch (no per-frame allocations)                   */
/* ------------------------------------------------------------------------- */
const utilRay = new THREE.Raycaster();
utilRay.firstHitOnly = true;
const _uDown = new THREE.Vector3(0, -1, 0);
const _uUp = new THREE.Vector3(0, 1, 0);
const _uV1 = new THREE.Vector3();
const _uV2 = new THREE.Vector3();
const _uV3 = new THREE.Vector3();
const _uV4 = new THREE.Vector3();
const _uV5 = new THREE.Vector3();
const _uV6 = new THREE.Vector3();
const _uV7 = new THREE.Vector3();
const _uV8 = new THREE.Vector3();
const _uV9 = new THREE.Vector3();
const _uV10 = new THREE.Vector3();
const _uV11 = new THREE.Vector3();
const _uV12 = new THREE.Vector3();
const _uQuat = new THREE.Quaternion();
const _uRayFrom = new THREE.Vector3();

/* ------------------------------------------------------------------------- */
/* DOM helpers (HUD is owned by the HUD teammate: null-guard everything)      */
/* ------------------------------------------------------------------------- */
const _hudElCache = Object.create(null);
function hudEl(id) {
    const cached = _hudElCache[id];
    if (cached && cached.isConnected) return cached;
    const el = (typeof document !== 'undefined') ? document.getElementById(id) : null;
    if (el) _hudElCache[id] = el;
    return el;
}
function setOverlayOpacity(id, value) {
    const el = hudEl(id);
    if (!el) return;
    const v = Math.max(0, Math.min(1, value || 0)).toFixed(3);
    // Compare against the real inline style, never a private cache: other code
    // paths (respawn/clear/external) may write el.style.opacity directly and a
    // stale cache would then keep the overlay frozen at the old value forever.
    if (el.style.opacity !== v) el.style.opacity = v;
}

/* ------------------------------------------------------------------------- */
/* First-person utility viewmodel (item in hand, bottom-right)                */
/* ------------------------------------------------------------------------- */
const utilityViewGroup = new THREE.Group();
utilityViewGroup.position.set(0.33, -0.34, -0.62);
utilityViewGroup.rotation.set(0.12, -0.38, 0.10);
utilityViewGroup.visible = false;
camera.add(utilityViewGroup);
assignGunViewmodelLayer(utilityViewGroup);

const utilityView = {
    active: false,
    id: null,
    mode: '',
    t: 0,
    duration: 0,
    releaseAt: -1,
    released: false,
    onRelease: null,
    onEnd: null,
    mesh: null,
    /* Named sub-part refs + their rest transforms, cached once per animation. */
    parts: null
};
/* 0..1 — drives the weapon-lowering hook in the main render loop. */
let utilityGunLower = 0;

function fallbackUtilityMesh(id) {
    const g = new THREE.Group();
    const colors = { grenade: 0x15803d, smoke: 0x64748b, molotov: 0x78350f, flashbang: 0x0284c7, medkit: 0xf8fafc, syringe: 0x06b6d4, golden_apple: 0xfacc15, ammobox: 0x3f6212, jumppad: 0x0284c7, rpg: 0x334155 };
    try {
        const mat = new THREE.MeshStandardMaterial({ color: colors[id] || 0x94a3b8, roughness: 0.45, metalness: 0.35 });
        g.add(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.16), mat));
    } catch (e) {}
    return g;
}

function buildUtilityMesh(id) {
    const u = uxAPI();
    if (u && typeof u.buildUtilityMesh === 'function') {
        try {
            const m = u.buildUtilityMesh(id);
            if (m) return m;
        } catch (e) {}
    }
    return fallbackUtilityMesh(id);
}
/* Legacy name kept: the loadout 3D viewer (and any older tooling) calls it. */
function createUtilityMesh(id) { return buildUtilityMesh(id); }

/* First-person viewmodel framing.
   Every utility model is normalised to a consistent APPARENT size: the item's
   screen height is ~11-14% of the viewport at the 0.62m viewmodel plane
   (FOV 78 => the visible height at 0.62m is ~1.0m, so target mesh height
   0.11-0.14m). `maxDim` additionally caps very long items (RPG tube) so they
   never stretch across the screen. Offsets keep the item bottom-right, clear of
   the crosshair and the weapon panel. Values derived from a Box3 probe of the
   real UX.buildUtilityMesh() outputs. */
const UTILITY_VIEWMODEL_TUNE = {
    grenade: { height: 0.099, maxDim: 0.20, x: 0.00, y: -0.010, z: 0.00, rx: 0.10, ry: 0.00, rz: 0.00 },
    smoke: { height: 0.087, maxDim: 0.22, x: 0.00, y: 0.005, z: 0.00, rx: 0.06, ry: 0.20, rz: -0.12 },
    molotov: { height: 0.098, maxDim: 0.24, x: 0.00, y: 0.010, z: 0.00, rx: 0.02, ry: 0.26, rz: -0.16 },
    flashbang: { height: 0.088, maxDim: 0.22, x: 0.00, y: 0.000, z: 0.00, rx: 0.05, ry: 0.18, rz: -0.14 },
    medkit: { height: 0.079, maxDim: 0.26, x: -0.005, y: -0.010, z: 0.00, rx: -0.04, ry: 0.30, rz: 0.08 },
    syringe: { height: 0.114, maxDim: 0.26, x: 0.005, y: 0.005, z: 0.00, rx: 0.05, ry: 0.15, rz: -0.52 },
    golden_apple: { height: 0.099, maxDim: 0.20, x: 0.00, y: 0.000, z: 0.00, rx: 0.06, ry: 0.22, rz: 0.00 },
    ammobox: { height: 0.069, maxDim: 0.28, x: -0.005, y: -0.012, z: 0.00, rx: -0.02, ry: 0.26, rz: 0.05 },
    jumppad: { height: 0.075, maxDim: 0.28, x: -0.010, y: -0.015, z: 0.00, rx: 0.25, ry: 0.35, rz: 0.05 },
    rpg: { height: 0.068, maxDim: 0.34, x: -0.02, y: 0.010, z: 0.02, rx: 0.02, ry: 1.12, rz: 0.14 }
};

function fitUtilityViewmodel(mesh, id) {
    if (!mesh) return;
    const tune = UTILITY_VIEWMODEL_TUNE[id] || { height: 0.12, maxDim: 0.22 };
    try {
        mesh.updateMatrixWorld(true);
        let box = new THREE.Box3().setFromObject(mesh);
        if (!box.isEmpty()) {
            const size = box.getSize(new THREE.Vector3());
            let scale = tune.height / Math.max(0.0001, size.y);
            if (tune.maxDim > 0) {
                const maxDim = Math.max(size.x, size.y, size.z);
                scale = Math.min(scale, tune.maxDim / Math.max(0.0001, maxDim));
            }
            mesh.scale.multiplyScalar(scale);
            mesh.updateMatrixWorld(true);
            box = new THREE.Box3().setFromObject(mesh);
            const center = box.getCenter(new THREE.Vector3());
            mesh.position.sub(center); // pivot on the item centre
        }
        mesh.position.x += tune.x || 0;
        mesh.position.y += tune.y || 0;
        mesh.position.z += tune.z || 0;
        mesh.rotation.set(tune.rx || 0, tune.ry || 0, tune.rz || 0);
    } catch (e) { /* presentation must never break gameplay */ }
}

/* ============================================================================
   PUBG-STYLE FRAG GRENADE COOKING STATE & HELPERS
   ============================================================================ */
const grenadeCookState = {
    holding: false,
    lmbHeld: false,
    pinPulled: false,
    underhand: false,
    elapsed: 0,
    totalFuse: UTILITIES.grenade.fuse || 5.0,
    beepTimer: 0.45
};

function updateGrenadeCookHUD() {
    const box = document.getElementById('frag-cook-hud');
    const lbl = document.getElementById('frag-cook-label');
    const fill = document.getElementById('frag-cook-fill');
    if (!box || !lbl || !fill) return;
    if (!grenadeCookState.holding || isDead || !isHoldingUtility || activeUtilityId !== 'grenade') {
        box.classList.add('hidden');
        return;
    }
    box.classList.remove('hidden');
    const modeTxt = grenadeCookState.underhand ? 'UNDERHAND' : 'OVERHAND';
    if (grenadeCookState.pinPulled) {
        const rem = Math.max(0, grenadeCookState.totalFuse - grenadeCookState.elapsed);
        const frac = Math.max(0, Math.min(1, rem / Math.max(0.01, grenadeCookState.totalFuse)));
        lbl.textContent = `COOKING (${modeTxt}) — ${rem.toFixed(1)}s · RELEASE [LMB] TO THROW`;
        lbl.style.color = rem <= 1.5 ? '#fca5a5' : '#fde68a';
        fill.style.transform = `scaleX(${frac.toFixed(3)})`;
        fill.style.background = rem <= 1.5 ? '#ef4444' : '#f59e0b';
    } else {
        lbl.textContent = `FRAG READY (${modeTxt}) — [R] PULL PIN TO COOK · [RMB] MODE`;
        lbl.style.color = '#f8fafc';
        fill.style.transform = 'scaleX(1)';
        fill.style.background = '#38bdf8';
    }
}

function resetGrenadeCookState() {
    grenadeCookState.holding = false;
    grenadeCookState.lmbHeld = false;
    grenadeCookState.pinPulled = false;
    grenadeCookState.elapsed = 0;
    grenadeCookState.totalFuse = UTILITIES.grenade.fuse || 5.0;
    grenadeCookState.beepTimer = 0.45;
    updateGrenadeCookHUD();
}

function beginFragReady(fromLmb = false) {
    if (isDead || !controls.isLocked || !isHoldingUtility || activeUtilityId !== 'grenade') return false;
    const count = utilityCounts.grenade || 0;
    if (count <= 0) {
        uxAudioPlay('ui_deny', { gain: 0.8 });
        showUtilityToast(`NO FRAG GRENADE LEFT - ALL UTILITIES REGEN AT 5 / 10 KILLSTREAK`, 'deny');
        return false;
    }
    if (isUtilityOnCooldown('grenade')) {
        uxAudioPlay('ui_deny', { gain: 0.6 });
        const info = getUtilityCooldownInfo('grenade');
        showUtilityToast(`FRAG RECHARGING ${(info.remainingMs / 1000).toFixed(1)}s`, 'warn', 1200);
        return false;
    }
    if (isUtilityViewmodelBusy() && utilityView.mode !== 'cook_ready' && utilityView.mode !== 'cooking') return false;
    if (!utilityView.active || utilityView.id !== 'grenade') showUtilityIdleViewmodel('grenade');
    grenadeCookState.holding = true;
    grenadeCookState.lmbHeld = !!fromLmb;
    grenadeCookState.pinPulled = false;
    grenadeCookState.elapsed = 0;
    grenadeCookState.totalFuse = UTILITIES.grenade.fuse || 5.0;
    grenadeCookState.beepTimer = 0.45;
    utilityView.mode = 'cook_ready';
    utilityView.t = 0;
    utilityView.duration = 999999;
    updateGrenadeCookHUD();
    return true;
}

function pullFragPin() {
    if (isDead || !controls.isLocked || !isHoldingUtility || activeUtilityId !== 'grenade') return false;
    if (grenadeCookState.pinPulled) return true;
    if (!grenadeCookState.holding) {
        if (!beginFragReady(false)) return false;
    }
    grenadeCookState.pinPulled = true;
    grenadeCookState.elapsed = 0;
    grenadeCookState.totalFuse = UTILITIES.grenade.fuse || 5.0;
    grenadeCookState.beepTimer = 0.42;
    utilityView.mode = 'cooking';
    utilityView.t = 0;
    if (typeof playUtilitySound === 'function') playUtilitySound('frag_pin', 0.92);
    updateGrenadeCookHUD();
    return true;
}

function cancelFragReady() {
    if (!grenadeCookState.holding || grenadeCookState.pinPulled) return false;
    resetGrenadeCookState();
    if (isHoldingUtility && activeUtilityId === 'grenade' && !isDead) {
        showUtilityIdleViewmodel('grenade');
    }
    return true;
}

function releaseFragThrow(immediateSpawn = false) {
    if (!grenadeCookState.holding) return false;
    const count = utilityCounts.grenade || 0;
    const wasPinPulled = grenadeCookState.pinPulled;
    const cookedElapsed = wasPinPulled ? grenadeCookState.elapsed : 0;
    const underhand = !!grenadeCookState.underhand;
    resetGrenadeCookState();
    if (count <= 0) return false;

    if (typeof isReloading !== 'undefined' && isReloading) { try { cancelReload(); } catch (e) {} }
    try { cancelInspect(true); } catch (e) {}
    window.isMouseDown = false;

    utilityCounts.grenade = count - 1;
    lastUtilityActionTime = performance.now();
    startUtilityCooldown('grenade');
    updateUtilityHUD();

    if (!wasPinPulled && typeof playUtilitySound === 'function') {
        playUtilitySound('frag_pin', 0.85);
    }
    if (immediateSpawn) {
        spawnThrowable('grenade', cookedElapsed, { underhand });
    } else {
        startUtilityViewmodel('grenade', 'throw', 0.30, 0.08, () => spawnThrowable('grenade', cookedElapsed, { underhand }), null);
    }
    return true;
}

function hideUtilityViewmodel() {
    if (utilityView.mesh) {
        uxDisposeObject(utilityView.mesh);
        try { utilityViewGroup.remove(utilityView.mesh); } catch (e) {}
        utilityView.mesh = null;
    }
    utilityView.active = false;
    utilityView.id = null;
    utilityView.mode = '';
    utilityView.t = 0;
    utilityView.onRelease = null;
    utilityView.onEnd = null;
    utilityView.parts = null;
    utilityViewGroup.visible = false;
    updateGrenadeCookHUD();
}

/* A queued utility effect must never be lost when a second utility interrupts the
   first item's animation (e.g. two different buff keys in the same frame). Run any
   pending release/apply callback once before replacing the viewmodel. */
function flushPendingUtilityAction() {
    if (!utilityView.active) return;
    const pendingRelease = utilityView.onRelease;
    const pendingEnd = utilityView.onEnd;
    utilityView.onRelease = null;
    utilityView.onEnd = null;
    if (pendingRelease) { try { pendingRelease(); } catch (e) {} }
    if (pendingEnd) { try { pendingEnd(); } catch (e) {} }
}

function showUtilityIdleViewmodel(id) {
    flushPendingUtilityAction();
    hideUtilityViewmodel();
    const mesh = buildUtilityMesh(id);
    if (mesh) {
        try {
            fitUtilityViewmodel(mesh, id);
            utilityViewGroup.add(mesh);
            assignGunViewmodelLayer(utilityViewGroup);
        } catch (e) {}
    }
    utilityViewGroup.visible = true;
    gunGroup.visible = false;
    utilityView.active = true;
    utilityView.id = id;
    utilityView.mode = 'idle';
    utilityView.t = 0;
    utilityView.duration = 999999;
    utilityView.releaseAt = -1;
    utilityView.released = false;
    utilityView.onRelease = null;
    utilityView.onEnd = null;
    utilityView.mesh = mesh;
}

function startUtilityViewmodel(id, mode, duration, releaseAt, onRelease, onEnd) {
    flushPendingUtilityAction();
    hideUtilityViewmodel();
    const mesh = buildUtilityMesh(id);
    if (mesh) {
        try {
            fitUtilityViewmodel(mesh, id);
            utilityViewGroup.add(mesh);
            assignGunViewmodelLayer(utilityViewGroup);
        } catch (e) {}
    }
    utilityViewGroup.visible = true;
    gunGroup.visible = false;
    utilityView.active = true;
    utilityView.id = id;
    utilityView.mode = mode;
    utilityView.t = 0;
    utilityView.duration = Math.max(0.05, duration);
    utilityView.releaseAt = (typeof releaseAt === 'number') ? releaseAt : -1;
    utilityView.released = false;
    utilityView.onRelease = onRelease || null;
    utilityView.onEnd = onEnd || null;
    utilityView.mesh = mesh;
}

/* Cache the named viewmodel sub-parts once per utility animation: the inject/eat
   phases run every frame and should never traverse the model or allocate.
   Every part is optional — a model without named parts still animates as a whole. */
function getUtilityViewParts() {
    if (utilityView.parts) return utilityView.parts;
    const cache = {
        plunger: null, plungerY: 0,
        fluid: null, fluidY: 0, fluidScaleY: 1, fluidHeight: 0.15,
        appleBody: null, stem: null, leaf: null, eatNodes: null,
        meshScaleX: 1, meshScaleY: 1, meshScaleZ: 1,
        jabbed: false
    };
    const mesh = utilityView.mesh;
    if (mesh) {
        cache.meshScaleX = mesh.scale.x;
        cache.meshScaleY = mesh.scale.y;
        cache.meshScaleZ = mesh.scale.z;
        try {
            if (typeof mesh.getObjectByName === 'function') {
                cache.plunger = mesh.getObjectByName('plunger') || null;
                cache.fluid = mesh.getObjectByName('fluid') || null;
                cache.appleBody = mesh.getObjectByName('appleBody') || null;
                cache.stem = mesh.getObjectByName('stem') || null;
                cache.leaf = mesh.getObjectByName('leaf') || null;
            }
            if (cache.plunger) cache.plungerY = cache.plunger.position.y;
            if (cache.fluid) {
                cache.fluidY = cache.fluid.position.y;
                cache.fluidScaleY = cache.fluid.scale.y || 1;
                const params = cache.fluid.geometry && cache.fluid.geometry.parameters;
                if (params && isFinite(params.height) && params.height > 0.0001) cache.fluidHeight = params.height;
            }
            // The whole fruit must shrink as it is bitten: scale the body plus the
            // small unnamed top bump together (stem/leaf are hidden instead), and
            // pull their offsets in so the fruit stays one solid piece.
            if (cache.appleBody && mesh.children) {
                const nodes = [];
                for (let i = 0; i < mesh.children.length; i++) {
                    const c = mesh.children[i];
                    if (!c || c === cache.stem || c === cache.leaf) continue;
                    nodes.push({
                        obj: c,
                        x: c.scale.x, y: c.scale.y, z: c.scale.z,
                        px: c.position.x, py: c.position.y, pz: c.position.z
                    });
                }
                if (nodes.length) cache.eatNodes = nodes;
            }
        } catch (e) { /* presentation must never break gameplay */ }
    }
    utilityView.parts = cache;
    return cache;
}

function updateUtilityViewmodel(dt) {
    const isRpgGun = isHoldingUtility && activeUtilityId === 'rpg';
    utilityGunLower = THREE.MathUtils.lerp(utilityGunLower, ((utilityView.active || isHoldingUtility) && !isRpgGun) ? 1 : 0, Math.min(1, dt > 0 ? dt * 12 : 0.5));
    if (isHoldingUtility && !isRpgGun) gunGroup.visible = false;
    if (!utilityView.active) return;
    utilityView.t += dt;
    const p = Math.min(1, utilityView.t / Math.max(0.0001, utilityView.duration));
    if (!utilityView.released && utilityView.releaseAt >= 0 && utilityView.t >= utilityView.releaseAt) {
        utilityView.released = true;
        const cb = utilityView.onRelease;
        utilityView.onRelease = null;
        try { if (cb) cb(); } catch (e) {}
    }
    const g = utilityViewGroup;
    if (utilityView.mode === 'idle') {
        const time = performance.now() * 0.001;
        const breathY = Math.sin(time * 2.2) * 0.003;
        const breathX = Math.cos(time * 1.1) * 0.0015;
        const speed = (typeof lastHorizSpeed === 'number') ? lastHorizSpeed : 0;
        const walkFreq = (typeof isSprinting !== 'undefined' && isSprinting) ? 12 : 7.5;
        const walkBobAmp = Math.min(0.022, speed * 0.003);
        const walkBobY = Math.sin(time * walkFreq) * walkBobAmp;
        const walkBobX = Math.cos(time * (walkFreq * 0.5)) * walkBobAmp * 0.7;
        const swayRoll = Math.cos(time * (walkFreq * 0.5)) * walkBobAmp * 1.2;

        const isRpg = utilityView.id === 'rpg';
        const baseX = isRpg ? 0.24 : 0.29;
        const baseY = isRpg ? -0.27 : -0.32;
        const baseZ = isRpg ? -0.52 : -0.58;
        const baseRx = isRpg ? 0.04 : 0.10;
        const baseRy = isRpg ? -0.28 : -0.34;
        const baseRz = isRpg ? 0.04 : 0.08;

        g.position.set(
            baseX + breathX + walkBobX,
            baseY + breathY + Math.abs(walkBobY) * 0.45,
            baseZ
        );
        g.rotation.set(
            baseRx + breathY * 1.8,
            baseRy + breathX * 1.2,
            baseRz + swayRoll
        );
        g.visible = true;
    } else if (utilityView.mode === 'cook_ready' || utilityView.mode === 'cooking') {
        const pullT = Math.min(1, utilityView.t / 0.16);
        const pe = pullT * pullT * (3 - 2 * pullT);
        let shakeX = 0, shakeY = 0;
        if (utilityView.mode === 'cooking' && grenadeCookState.pinPulled) {
            grenadeCookState.elapsed += dt;
            const rem = grenadeCookState.totalFuse - grenadeCookState.elapsed;
            if (rem <= 0) {
                // Overcooked in hand: detonate at player position!
                const detPos = camera.getWorldPosition(_uV1).clone();
                const count = utilityCounts.grenade || 0;
                resetGrenadeCookState();
                utilityCounts.grenade = Math.max(0, count - 1);
                lastUtilityActionTime = performance.now();
                startUtilityCooldown('grenade');
                updateUtilityHUD();
                hideUtilityViewmodel();
                detonateGrenade(detPos);
                if (!isDead) {
                    if ((utilityCounts.grenade || 0) > 0) showUtilityIdleViewmodel('grenade');
                    else { isHoldingUtility = false; equipSlot(lastGunSlot || 'primary', true); }
                }
                return;
            }
            grenadeCookState.beepTimer -= dt;
            if (grenadeCookState.beepTimer <= 0 && rem > 0.04) {
                grenadeCookState.beepTimer = THREE.MathUtils.clamp(rem * 0.25, 0.08, 0.50);
                uxAudioPlay('grenade_fuse', { pos: camera.position, gain: 0.75 });
            }
            if (rem < 1.8) {
                const intensity = (1.8 - rem) / 1.8;
                shakeX = (Math.random() - 0.5) * 0.008 * intensity;
                shakeY = (Math.random() - 0.5) * 0.008 * intensity;
            }
            updateGrenadeCookHUD();
        }
        const under = grenadeCookState.underhand ? 1 : 0;
        g.position.set(
            0.29 + 0.07 * pe + shakeX,
            -0.32 + (under ? -0.05 : 0.11) * pe + shakeY,
            -0.58 + 0.13 * pe
        );
        g.rotation.set(
            0.10 + (under ? -0.45 : 0.38) * pe,
            -0.34 + 0.18 * pe,
            0.08 + 0.34 * pe
        );
        g.visible = true;
    } else if (utilityView.mode === 'throw') {
        const drawIn = Math.min(1, p / 0.3);
        const windup = Math.min(1, Math.max(0, (p - 0.10) / 0.42));
        const release = Math.min(1, Math.max(0, (p - 0.5) / 0.5));
        g.position.set(
            0.36 - release * 0.26,
            -0.34 + drawIn * 0.10 + Math.sin(windup * Math.PI) * 0.05 - release * 0.32,
            -0.62 + windup * 0.14 + release * 0.24
        );
        g.rotation.set(0.12 - release * 1.15, -0.38 + windup * 0.18, 0.10 + windup * 0.35);
        g.visible = release < 0.96;
    } else if (utilityView.mode === 'apply') {
        const bob = Math.sin(utilityView.t * 14) * 0.012;
        g.position.set(0.18, -0.24 + bob, -0.50);
        g.rotation.set(0.02, -0.22, 0.05 + Math.sin(utilityView.t * 11) * 0.05);
        g.visible = true;
    } else if (utilityView.mode === 'inject') {
        /* Stim syringe: raise it, jab it home (one camera flinch at the jab edge),
           press the plunger in while the fluid drains, then withdraw. */
        const parts = getUtilityViewParts();
        const approach = Math.min(1, p / 0.30);
        const ae = approach * approach * (3 - 2 * approach);
        const jabIn = Math.min(1, Math.max(0, (p - 0.30) / 0.15));
        // The plunger starts travelling as soon as the needle is going in (0.32)
        // and is fully depressed at 0.80, so the drain reads while the arm is out.
        const injectT = Math.min(1, Math.max(0, (p - 0.32) / 0.48));
        const withdraw = Math.min(1, Math.max(0, (p - 0.80) / 0.20));
        if (jabIn > 0 && !parts.jabbed) {
            parts.jabbed = true;
            cameraRecoilSpring.shove(new THREE.Vector3(0.20, (Math.random() - 0.5) * 0.08, (Math.random() - 0.5) * 0.06));
        }
        // Rest -> ready (raise toward the off-hand), then a quick shove home.
        const restX = 0.29, restY = -0.32, restZ = -0.58;
        const readyX = 0.10, readyY = -0.21, readyZ = -0.40;
        const jabX = 0.00, jabY = -0.19, jabZ = -0.34;
        const tremor = Math.sin(utilityView.t * 40) * 0.0018 * injectT * (1 - withdraw);
        g.position.set(
            restX + (readyX - restX) * ae + (jabX - readyX) * jabIn + (restX - jabX) * withdraw * 0.75 + tremor,
            restY + (readyY - restY) * ae + (jabY - readyY) * jabIn + (restY - jabY) * withdraw * 0.75,
            restZ + (readyZ - restZ) * ae + (jabZ - readyZ) * jabIn + (restZ - jabZ) * withdraw * 0.75
        );
        g.rotation.set(
            0.12 - 0.98 * ae + 0.10 * withdraw,
            -0.38 + 0.22 * ae,
            0.10 - 1.60 * ae - 0.30 * withdraw
        );
        g.visible = true;
        // Plunger pushed down (toward the needle) and the fluid column draining.
        if (parts.plunger) parts.plunger.position.y = parts.plungerY - 0.055 * injectT;
        if (parts.fluid) {
            const fs = 1 - 0.65 * injectT;
            const h = parts.fluidHeight;
            // Keep the fluid's bottom pinned while the top follows the plunger.
            parts.fluid.scale.y = parts.fluidScaleY * fs;
            parts.fluid.position.y = parts.fluidY + (parts.fluidScaleY - parts.fluidScaleY * fs) * h * 0.5;
        }
    } else if (utilityView.mode === 'eat') {
        /* Golden apple: raise to the mouth, tilt in, take three visible bites
           (stem/leaf gone after the first), then it is finished by p=1. */
        const parts = getUtilityViewParts();
        const approach = Math.min(1, p / 0.30);
        const ae = approach * approach * (3 - 2 * approach);
        let bites = 0;
        let jolt = 0;
        for (let i = 0; i < 3; i++) {
            const biteAt = 0.30 + i * 0.20;
            if (p >= biteAt) {
                bites++;
                const since = (p - biteAt) / 0.06;
                if (since < 1) {
                    const j = Math.sin(since * Math.PI);
                    if (j > jolt) jolt = j;
                }
            }
        }
        const vanish = Math.min(1, Math.max(0, (p - 0.82) / 0.18));
        const biteScale = Math.pow(0.78, bites) * (1 - 0.9 * vanish);
        if (parts.stem) parts.stem.visible = (bites === 0);
        if (parts.leaf) parts.leaf.visible = (bites === 0);
        if (parts.eatNodes) {
            const sy = biteScale * (1 - 0.14 * jolt);
            const sxz = biteScale * (1 + 0.08 * jolt);
            for (let i = 0; i < parts.eatNodes.length; i++) {
                const n = parts.eatNodes[i];
                n.obj.scale.set(n.x * sxz, n.y * sy, n.z * sxz);
                n.obj.position.set(n.px * sxz, n.py * sy, n.pz * sxz);
            }
        } else if (utilityView.mesh) {
            // Unnamed model: shrink the whole item stepwise so the bites still read.
            const sy = biteScale * (1 - 0.14 * jolt);
            const sxz = biteScale * (1 + 0.08 * jolt);
            utilityView.mesh.scale.set(parts.meshScaleX * sxz, parts.meshScaleY * sy, parts.meshScaleZ * sxz);
        }
        g.position.set(
            0.30 + (0.05 - 0.30) * ae + 0.02 * jolt + 0.10 * vanish,
            -0.32 + (-0.18 + 0.32) * ae + Math.sin(p * Math.PI) * 0.015 - 0.10 * vanish,
            -0.58 + (-0.34 + 0.58) * ae + 0.04 * jolt + 0.02 * vanish
        );
        g.rotation.set(
            0.12 + (0.62 - 0.12) * ae - 0.10 * jolt,
            -0.38 + (-0.05 + 0.38) * ae + 0.06 * jolt,
            0.10 + (-0.42 - 0.10) * ae + 0.08 * jolt
        );
        g.visible = (vanish < 0.96);
    } else if (utilityView.mode === 'equip') {
        const kickPoint = (utilityView.releaseAt > 0 && utilityView.duration > 0)
            ? (utilityView.releaseAt / utilityView.duration)
            : 0.85;
        const raise = Math.min(1, p / kickPoint);
        const kick = p > kickPoint ? (p - kickPoint) / Math.max(0.001, 1 - kickPoint) : 0;
        g.position.set(0.30 - raise * 0.10, -0.55 + raise * 0.34 - kick * 0.18, -0.55 - raise * 0.24 + kick * 0.26);
        g.rotation.set(0.28 - raise * 0.24 - kick * 0.55, -0.42 + raise * 0.30, 0.12 - raise * 0.08);
        g.visible = true;
    } else if (utilityView.mode === 'toss') {
        const windup = Math.min(1, Math.max(0, (p - 0.05) / 0.5));
        const release = Math.min(1, Math.max(0, (p - 0.42) / 0.58));
        g.position.set(0.34 - release * 0.18, -0.40 + windup * 0.14 - release * 0.22, -0.58 + release * 0.20);
        g.rotation.set(0.15 - release * 0.8, -0.36 + windup * 0.12, 0.10 + windup * 0.28);
        g.visible = release < 0.96;
    } else {
        g.position.set(0.33, -0.34, -0.62);
        g.rotation.set(0.12, -0.38, 0.10);
        g.visible = true;
    }
    if (p >= 1 && utilityView.mode !== 'idle') {
        const cb = utilityView.onEnd;
        const endId = utilityView.id;
        hideUtilityViewmodel();
        try { if (cb) cb(); } catch (e) {}
        if (isHoldingUtility && !isDead) {
            if ((utilityCounts[endId] || 0) > 0) {
                showUtilityIdleViewmodel(endId);
            } else {
                isHoldingUtility = false;
                equipSlot(lastGunSlot || 'primary', true);
                showUtilityToast(`OUT OF ${UTILITIES[endId]?.name || 'UTILITY'} - RETURNING TO WEAPON`, 'info', 1600);
            }
        }
    }
}

function isUtilityViewmodelBusy() { return utilityView.active && utilityView.mode !== 'idle'; }

/* ------------------------------------------------------------------------- */
/* Cooldown state / config helpers                                           */
/* ------------------------------------------------------------------------- */
function getUtilityCooldownInfo(id) {
    const totalMs = (UTILITIES[id] && UTILITIES[id].cooldown) || 0;
    const remainingMs = Math.max(0, utilityCooldownRemaining[id] || 0);
    return {
        remainingMs: remainingMs,
        totalMs: totalMs,
        ratio: totalMs > 0 ? Math.min(1, remainingMs / totalMs) : 0
    };
}
function isUtilityOnCooldown(id) { return (utilityCooldownRemaining[id] || 0) > 0; }
function startUtilityCooldown(id) {
    const u = UTILITIES[id];
    if (!u) return;
    utilityCooldownRemaining[id] = u.cooldown || 0;
    utilityCooldownTotal[id] = u.cooldown || 0;
}

function getAdrenalineMultiplier(kind) {
    const active = adrenalineTimer > 0;
    const u = UTILITIES.syringe;
    switch (kind) {
        case 'speed': return active ? (u.speedMult || 1.35) : 1;
        case 'reload': return active ? (u.reloadMult || 0.55) : 1;
        case 'recoil': return active ? (u.recoilMult || 0.5) : 1;
        default: return 1;
    }
}

/* ------------------------------------------------------------------------- */
/* Toast / popup feedback                                                    */
/* ------------------------------------------------------------------------- */
let _utilityToastTimer = null;
function showUtilityToast(text, tone, duration) {
    const el = hudEl('utility-toast');
    if (el) {
        if (el.textContent !== text) el.textContent = text;
        el.dataset.tone = tone || 'info';
        el.classList.add('show');
        if (_utilityToastTimer) clearTimeout(_utilityToastTimer);
        _utilityToastTimer = setTimeout(() => {
            el.classList.remove('show');
            _utilityToastTimer = null;
        }, duration || 1400);
        return;
    }
    showDamagePopupText(text, tone === 'deny' ? '#ff3b3b' : (tone === 'buff' ? '#22d3ee' : '#ffc933'));
}

function showDamagePopupText(text, color = '#ffc933') {
    const container = hudEl('popups-container');
    if (!container) return;
    const popup = document.createElement('div');
    popup.className = 'damage-popup';
    popup.innerText = text;
    popup.style.color = color;
    popup.style.left = '50%';
    popup.style.top = '62%';
    popup.style.transform = 'translate(-50%, -50%)';
    container.appendChild(popup);
    setTimeout(() => { try { popup.remove(); } catch (e) {} }, 1300);
}

/* ------------------------------------------------------------------------- */
/* HUD: utility dock (static HTML owned by HUD; never rebuilt per update)    */
/* ------------------------------------------------------------------------- */
let _dockListenerBound = false;

function bindUtilityDock() {
    const dock = hudEl('utility-dock');
    if (!dock || _dockListenerBound) return;
    _dockListenerBound = true;
    dock.addEventListener('click', (e) => {
        const slot = e.target && e.target.closest ? e.target.closest('.utility-slot') : null;
        if (!slot) return;
        const id = slot.getAttribute('data-utility');
        if (id && UTILITIES[id]) {
            if (controls.isLocked && !isDead) equipUtility(id, true);
            else selectUtility(id, false);
        }
    });
}

function ensureUtilityDockSlots() {
    // The dock is static HTML owned by the HUD teammate: never rebuild innerHTML.
    const dock = hudEl('utility-dock');
    if (!dock) return null;
    bindUtilityDock();
    return dock.querySelectorAll('.utility-slot');
}

function updateUtilityHUD() {
    const activeKey = (activeUtilityId === selectedEquipmentKey) ? selectedEquipmentKey : selectedGrenadeKey;
    const util = UTILITIES[activeUtilityId] || UTILITIES[activeKey] || UTILITIES.grenade;
    const curCount = utilityCounts[activeUtilityId] ?? 0;

    const slotKeyLabel = (activeUtilityId === selectedEquipmentKey) ? '5' : '4';
    const keyEl = hudEl('active-utility-key');
    if (keyEl && keyEl.textContent !== slotKeyLabel) keyEl.textContent = slotKeyLabel;

    const iconEl = hudEl('active-utility-icon');
    if (iconEl) {
        if (iconEl.dataset.utility !== activeUtilityId) iconEl.dataset.utility = activeUtilityId;
        if (iconEl.textContent) iconEl.textContent = '';
    }

    const countEl = hudEl('grenade-count');
    if (countEl) {
        const txt = String(curCount);
        if (countEl.textContent !== txt) countEl.textContent = txt;
    }

    const pipsContainer = hudEl('grenade-pips');
    if (pipsContainer) {
        const total = util.maxCount || 1;
        const active = Math.max(0, Math.min(total, curCount));
        if (pipsContainer.childElementCount !== total) {
            pipsContainer.innerHTML = '';
            for (let i = 0; i < total; i++) {
                const pip = document.createElement('span');
                pip.className = 'grenade-pip';
                pipsContainer.appendChild(pip);
            }
        }
        for (let i = 0; i < pipsContainer.children.length; i++) {
            pipsContainer.children[i].classList.toggle('active', i < active);
        }
    }

    const nameEl = hudEl('util-detail-name');
    if (nameEl && nameEl.textContent !== util.name) nameEl.textContent = util.name;
    const descEl = hudEl('util-detail-desc');
    if (descEl && descEl.textContent !== util.desc) descEl.textContent = util.desc;

    const slots = ensureUtilityDockSlots();
    if (slots) {
        for (let i = 0; i < slots.length; i++) {
            const slot = slots[i];
            const id = slot.getAttribute('data-utility');
            const u = UTILITIES[id];
            if (!u) continue;
            const isEquippedInLoadout = (id === selectedGrenadeKey || id === selectedEquipmentKey);
            slot.classList.toggle('not-in-loadout', !isEquippedInLoadout);
            if (!isEquippedInLoadout) continue;

            const isGrenade = (id === selectedGrenadeKey);
            const slotKey = isGrenade ? '4' : '5';

            const count = utilityCounts[id] ?? 0;
            slot.classList.toggle('active', id === activeUtilityId);
            slot.classList.toggle('empty', count <= 0);
            const cdInfo = getUtilityCooldownInfo(id);
            slot.classList.toggle('on-cooldown', cdInfo.ratio > 0.0005);
            const cdEl = slot.querySelector('.us-cd');
            if (cdEl) cdEl.style.setProperty('--cd', cdInfo.ratio.toFixed(3));
            slot.style.setProperty('--cd', cdInfo.ratio.toFixed(3));
            const keyEl2 = slot.querySelector('.us-key');
            if (keyEl2 && keyEl2.textContent !== slotKey) keyEl2.textContent = slotKey;
            const countEl2 = slot.querySelector('.us-count');
            if (countEl2 && countEl2.textContent !== String(count)) countEl2.textContent = String(count);
            const title = `${u.name} [${slotKey}] - ${u.desc}`;
            if (slot.title !== title) slot.title = title;
        }
    }

    const telemetry = hudEl('active-utility-telemetry');
    if (telemetry) {
        const title = `${util.name} [${slotKeyLabel}] - ${curCount} / ${util.maxCount}`;
        if (telemetry.title !== title) telemetry.title = title;
    }

    // Keep legacy grenadeCount synced.
    grenadeCount = utilityCounts[selectedGrenadeKey] ?? 0;
    if (isHoldingUtility) updateHeldUtilityHUD();
}

function updateGrenadeHUD() { updateUtilityHUD(); }

/* Cheap per-frame cooldown sweep update (only writes when the ratio changes). */
function updateCooldownHUD() {
    const dock = hudEl('utility-dock');
    if (!dock) return;
    const slots = dock.querySelectorAll('.utility-slot');
    for (let i = 0; i < slots.length; i++) {
        const slot = slots[i];
        const id = slot.getAttribute('data-utility');
        if (!id || !UTILITIES[id]) continue;
        const info = getUtilityCooldownInfo(id);
        const ratioStr = info.ratio.toFixed(3);
        const cdEl = slot.querySelector('.us-cd');
        // Read the live style (not a cache) so external writes can never desync us.
        if (cdEl && cdEl.style.getPropertyValue('--cd') !== ratioStr) cdEl.style.setProperty('--cd', ratioStr);
        if (slot.style.getPropertyValue('--cd') !== ratioStr) slot.style.setProperty('--cd', ratioStr);
        slot.classList.toggle('on-cooldown', info.ratio > 0.0005);
    }
}

/* Buff bar (#buff-adrenaline / #buff-golden-apple). */
const _buffEls = { resolved: false, ad: null, adFill: null, adVal: null, gp: null, gpFill: null, gpVal: null };
function getBuffEls() {
    if (_buffEls.resolved && (!_buffEls.ad || _buffEls.ad.isConnected)) return _buffEls;
    _buffEls.ad = hudEl('buff-adrenaline');
    _buffEls.gp = hudEl('buff-golden-apple');
    _buffEls.adFill = _buffEls.ad ? _buffEls.ad.querySelector('.buff-fill') : null;
    _buffEls.gpFill = _buffEls.gp ? _buffEls.gp.querySelector('.buff-fill') : null;
    _buffEls.adVal = (_buffEls.ad && _buffEls.ad.querySelector('.buff-val')) || hudEl('buff-adrenaline-timer');
    _buffEls.gpVal = (_buffEls.gp && _buffEls.gp.querySelector('.buff-val')) || hudEl('buff-gapple-val');
    _buffEls.resolved = true;
    return _buffEls;
}
function updateBuffHUD() {
    const els = getBuffEls();
    const adActive = adrenalineTimer > 0;
    const adExp = adActive && adrenalineTimer < 3;
    if (els.ad) {
        els.ad.classList.toggle('hidden', !adActive);
        els.ad.classList.toggle('buff-expiring', adExp);
        if (els.adFill) els.adFill.style.setProperty('--p', adActive ? Math.min(1, adrenalineTimer / (UTILITIES.syringe.duration || 12)).toFixed(3) : '0');
        const txt = adActive ? `${adrenalineTimer.toFixed(1)}s` : '';
        if (els.adVal && els.adVal.textContent !== txt) els.adVal.textContent = txt;
    }
    const gpActive = goldenAppleTimer > 0;
    const gpExp = gpActive && goldenAppleTimer < 3;
    if (els.gp) {
        els.gp.classList.toggle('hidden', !gpActive);
        els.gp.classList.toggle('buff-expiring', gpExp);
        if (els.gpFill) els.gpFill.style.setProperty('--p', gpActive ? Math.min(1, goldenAppleTimer / (UTILITIES.golden_apple.duration || 35)).toFixed(3) : '0');
        const txt = gpActive ? `${Math.round(health)} HP` : '';
        if (els.gpVal && els.gpVal.textContent !== txt) els.gpVal.textContent = txt;
    }
}

/* ------------------------------------------------------------------------- */
/* Utility selection & equip viewmodel                                       */
/* ------------------------------------------------------------------------- */
function updateHeldUtilityHUD() {
    if (!isHoldingUtility) return;
    const nameEl = document.getElementById('weapon-name-hud');
    const u = UTILITIES[activeUtilityId];
    if (nameEl && u) {
        nameEl.innerHTML = '<em class="slot-chip" style="background:#f59e0b;color:#111;font-weight:900;">UTIL</em>' + u.name;
    }
    updateAmmoHUD();
    if (activeUtilityId === 'rpg') updateFiremodeHUD();
}

function equipUtility(id, notify = true) {
    const u = UTILITIES[id];
    if (!u) return;
    if (typeof grenadeCookState !== 'undefined' && grenadeCookState.pinPulled) {
        releaseFragThrow(true);
    } else if (typeof cancelFragReady === 'function') {
        cancelFragReady();
    }
    const count = utilityCounts[id] || 0;
    if (count <= 0) {
        uxAudioPlay('ui_deny', { gain: 0.8 });
        showUtilityToast(`NO ${u.name} LEFT - ALL UTILITIES REGEN AT 5 / 10 KILLSTREAK`, 'deny');
        return;
    }
    if (typeof isReloading !== 'undefined' && isReloading) { try { cancelReload(); } catch (e) {} }
    if (isADS) { isADS = false; adsStartTime = 0; const scope = hudEl('sniper-scope'); if (scope) scope.style.opacity = '0'; }
    try { cancelInspect(true); } catch (e) {}
    window.isMouseDown = false;

    activeUtilityId = id;
    isHoldingUtility = true;

    if (id === 'rpg') {
        hideUtilityViewmodel();
        utilityGunLower = 0;
        currentWeaponKey = 'rpg';
        currentWeapon = WEAPONS.rpg;
        currentLoadout = loadouts.rpg;
        currentFireModeIndex = 0;
        currentFireMode = FireMode.SEMI;
        if (typeof preloadWeaponSounds === 'function') preloadWeaponSounds('rpg');
        try { rebuildWeaponMesh(); } catch (err) { console.error('[rpg] could not build', err); }
        gunGroup.visible = true;
        recoilPosSpring.shove(new THREE.Vector3(0, -1.1, 0.35));
        recoilRotSpring.shove(new THREE.Vector3(-2.4, 0, 1.2));
    } else {
        gunGroup.visible = false;
        showUtilityIdleViewmodel(id);
    }

    updateUtilityHUD();
    updateHeldUtilityHUD();
    uxAudioPlay('select', { gain: 0.7 });
    if (notify) {
        const actionVerb = id === 'rpg'
            ? 'AIM [RMB] & FIRE [LMB]'
            : (id === 'grenade'
                ? 'READY [LMB] · COOK [R] · UNDERHAND [RMB]'
                : ((id === 'medkit' || id === 'syringe' || id === 'golden_apple') ? 'APPLY' : 'USE'));
        showUtilityToast(`${u.name} EQUIPPED [${u.keyLabel}] - ${id === 'grenade' ? actionVerb : 'PRESS [LMB] OR [G] TO ' + actionVerb}`, 'info', 2000);
    }
}

function selectUtility(id, notify = true) {
    if (!UTILITIES[id]) return;
    if (controls.isLocked && !isDead) {
        equipUtility(id, notify);
    } else {
        uxAudioPlay('select', { gain: 0.7 });
        if (activeUtilityId !== id) {
            activeUtilityId = id;
            updateUtilityHUD();
        }
        if (notify) showUtilityToast(`${UTILITIES[id].name} EQUIPPED [${UTILITIES[id].keyLabel}] - PRESS [G] TO USE`, 'info', 1400);
    }
}

function cycleUtility(dir = 1) {
    const available = [selectedGrenadeKey, selectedEquipmentKey].filter(Boolean);
    if (available.length === 0) return;
    let idx = available.indexOf(activeUtilityId);
    if (idx === -1) idx = 0;
    idx = (idx + dir + available.length) % available.length;
    equipUtility(available[idx], true);
}

function selectOrUseUtility(id) {
    if (window.Heroic && window.Heroic.active) return; // Heroic uses Q/E card actives only (no TDM medkits/grenades)
    if (isHoldingUtility && activeUtilityId === id) {
        if (!isUtilityViewmodelBusy()) {
            useUtility(id);
        }
        return;
    }
    equipUtility(id, true);
}

function useActiveUtility() {
    if (window.Heroic && window.Heroic.active) return;
    if (!isHoldingUtility) {
        equipUtility(activeUtilityId, true);
    } else if (!isUtilityViewmodelBusy()) {
        useUtility(activeUtilityId);
    }
}

/* ------------------------------------------------------------------------- */
/* Unified use pipeline                                                      */
/* ------------------------------------------------------------------------- */
function useUtility(id, opts) {
    if (window.Heroic && window.Heroic.active) return false;
    opts = opts || {};
    if (isDead) return false;
    const u = UTILITIES[id];
    if (!u) return false;
    if (!controls.isLocked && !opts.force) return false;

    const count = utilityCounts[id] || 0;
    if (count <= 0) {
        uxAudioPlay('ui_deny', { gain: 0.8 });
        showUtilityToast(`NO ${u.name} LEFT - ALL UTILITIES REGEN AT 5 / 10 KILLSTREAK`, 'deny');
        return false;
    }
    if (!opts.ignoreCooldown && isUtilityOnCooldown(id)) {
        uxAudioPlay('ui_deny', { gain: 0.6 });
        const info = getUtilityCooldownInfo(id);
        showUtilityToast(`${u.shortName} RECHARGING ${(info.remainingMs / 1000).toFixed(1)}s`, 'warn', 1200);
        return false;
    }
    if (!opts.force && isUtilityViewmodelBusy()) return false; // action animation still playing
    if (id === 'medkit' && health >= maxPlayerHealth) {
        uxAudioPlay('empty', { gain: 0.6 });
        showUtilityToast(`HEALTH FULL (${Math.round(health)} / ${maxPlayerHealth})`, 'info', 1400);
        return false;
    }

    // Cancel weapon states that the utility animation replaces (never break them).
    if (typeof isReloading !== 'undefined' && isReloading) { try { cancelReload(); } catch (e) {} }
    if (isADS && id !== 'rpg') { isADS = false; adsStartTime = 0; const scope = hudEl('sniper-scope'); if (scope) scope.style.opacity = '0'; }
    try { cancelInspect(true); } catch (e) {}
    window.isMouseDown = false;

    utilityCounts[id] = count - 1;
    lastUtilityActionTime = performance.now();
    startUtilityCooldown(id);
    updateUtilityHUD();

    switch (id) {
        case 'grenade':
            if (typeof playUtilitySound === 'function') playUtilitySound('frag_pin', 0.85);
            startUtilityViewmodel(id, 'throw', 0.42, 0.17, () => spawnThrowable(id, 0), null);
            break;
        case 'smoke':
        case 'molotov':
        case 'flashbang':
            startUtilityViewmodel(id, 'throw', 0.42, 0.17, () => spawnThrowable(id), null);
            break;
        case 'medkit':
            showUtilityToast('APPLYING MEDKIT (5.0s)...', 'info', 5000);
            startUtilityViewmodel(id, 'apply', u.useTime || 5.0, -1, null, () => applyMedkit());
            break;
        case 'syringe':
            showUtilityToast('INJECTING STIM (3.0s)...', 'info', 3000);
            startUtilityViewmodel(id, 'inject', u.useTime || 3.0, -1, null, () => applyAdrenaline());
            break;
        case 'golden_apple':
            showUtilityToast('CONSUMING GOLDEN APPLE (3.0s)...', 'info', 3000);
            startUtilityViewmodel(id, 'eat', u.useTime || 3.0, -1, null, () => applyGoldenApple());
            break;
        case 'ammobox':
            startUtilityViewmodel(id, 'toss', u.useTime || 0.45, 0.20, () => beginAmmoRefill(), null);
            break;
        case 'jumppad':
            startUtilityViewmodel(id, 'toss', u.useTime || 0.40, 0.18, () => deployJumpPad(), null);
            break;
        case 'rpg':
            if (isHoldingUtility && activeUtilityId === 'rpg' && currentWeaponKey === 'rpg') {
                triggerMuzzleFlash();
                if (typeof playGunshotSound === 'function') playGunshotSound('rpg');
                if (weaponAnim && weaponAnim.fullMags) {
                    weaponAnim.fullMags.forEach(m => { if (m) m.visible = false; });
                }
            }
            launchRpgRocket();
            if (isHoldingUtility && activeUtilityId === 'rpg' && !isDead) {
                if ((utilityCounts.rpg || 0) > 0) {
                    isADS = false;
                    const rMs = (typeof playReloadAnimation === 'function') ? playReloadAnimation() : 1800;
                    if (typeof playReloadSound === 'function') playReloadSound('rpg', rMs);
                } else {
                    setTimeout(() => {
                        if (isHoldingUtility && activeUtilityId === 'rpg' && (utilityCounts.rpg || 0) <= 0 && !isDead) {
                            isHoldingUtility = false;
                            equipSlot(lastGunSlot || 'primary', true);
                            showUtilityToast('OUT OF RPG-7 - RETURNING TO WEAPON', 'info', 1600);
                        }
                    }, 650);
                }
            }
            break;
        default:
            break;
    }
    return true;
}

/* Legacy alias: throws the active frag directly. */
function throwGrenade() { useUtility('grenade'); }

/* ------------------------------------------------------------------------- */
/* Throwable physics                                                         */
/* ------------------------------------------------------------------------- */
function utilityFloorY(x, z, fromY) {
    const fallback = (typeof currentMapConfig !== 'undefined' && currentMapConfig && currentMapConfig.floorY !== undefined)
        ? currentMapConfig.floorY : 0;
    // Probe downward from just above the caller's height so roofs above the
    // object can never be mistaken for the floor underneath it.
    const startY = (typeof fromY === 'number' && isFinite(fromY)) ? (fromY + 0.05) : (fallback + 10);
    _uRayFrom.set(x, startY, z);
    utilRay.set(_uRayFrom, _uDown);
    utilRay.near = 0;
    utilRay.far = 40;
    const hits = utilRay.intersectObjects(collidableObjects, false);
    for (let i = 0; i < hits.length; i++) {
        if (hits[i].face) return hits[i].point.y;
    }
    return fallback;
}

function hasClearLine(from, to) {
    _uV11.subVectors(to, from);
    const dist = _uV11.length();
    if (dist < 0.08) return true;
    _uV11.divideScalar(dist);
    utilRay.set(from, _uV11);
    utilRay.near = 0.05;
    utilRay.far = Math.max(0.1, dist - 0.3);
    const hits = utilRay.intersectObjects(collidableObjects, false);
    for (let i = 0; i < hits.length; i++) {
        const h = hits[i];
        if (h.object && h.object.userData && h.object.userData.isGlassBroken) continue;
        return false;
    }
    return true;
}

function surfaceKindFromObject(obj) {
    const type = (obj && obj.userData && obj.userData.materialType) ? obj.userData.materialType : 'concrete';
    switch (type) {
        case 'water': return 'water';
        case 'steel': return 'metal';
        case 'wood':
        case 'drywall': return 'wood';
        case 'glass': return 'concrete';
        default: return 'concrete';
    }
}

function getPlayerWorldVelocity(target) {
    target.set(-velocity.x, 0, velocity.z);
    if (typeof yawObject !== 'undefined' && yawObject) target.applyAxisAngle(_uUp, yawObject.rotation.y);
    return target;
}

function notifyBotsOfThreat(pos, radius) {
    for (let i = 0; i < bots.length; i++) {
        const bot = bots[i];
        if (!bot || !bot.mesh) continue;
        if (!bot.isRemote && !bot.brMode && !botsEnabled) continue;
        if (bot.state === 'RAGDOLL') continue;
        if (bot.mesh.position.distanceTo(pos) <= radius) {
            try { if (typeof bot.onExplosiveThreat === 'function') bot.onExplosiveThreat(pos); } catch (e) {}
        }
    }
}

function spawnThrowable(id, cookedElapsed = 0, throwOpts = null) {
    const u = UTILITIES[id];
    if (!u) return;
    const mesh = buildUtilityMesh(id);
    const startPos = camera.getWorldPosition(_uV1);
    const forward = _uV2.set(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(_uQuat));
    startPos.addScaledVector(forward, 0.7);
    startPos.y -= 0.12;
    if (mesh) {
        mesh.position.copy(startPos);
        scene.add(mesh);
    }
    const playerVel = getPlayerWorldVelocity(_uV3).multiplyScalar(0.35);
    const isUnderhand = Boolean(throwOpts && throwOpts.underhand);
    const speedMag = isUnderhand ? ((u.throwSpeed || 22) * 0.50) : (u.throwSpeed || 22);
    const upBoost = isUnderhand ? ((u.throwUp || 5.2) * 0.48) : (u.throwUp || 5.2);
    // NOTE: clone — _uV2 is shared scratch and is reused later this frame.
    const throwVel = forward.clone().multiplyScalar(speedMag);
    throwVel.y += upBoost;
    throwVel.add(playerVel);

    const baseFuse = (id === 'molotov') ? 3.0 : (u.fuse || 2.6);
    const remFuse = Math.max(0.05, baseFuse - (cookedElapsed || 0));

    const entry = {
        id: id,
        mesh: mesh,
        vel: throwVel,
        age: 0,
        fuse: remFuse,
        landedAt: -1,
        resting: false,
        bounces: 0,
        beepTimer: Math.min(0.42, remFuse * 0.35),
        threatTimer: 0.05,
        spin: new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9),
        led: null,
        trail: null
    };
    if (mesh) {
        try {
            const ledColor = (id === 'smoke') ? 0x22c55e : (id === 'flashbang' ? 0x38bdf8 : 0xef4444);
            const led = new THREE.PointLight(ledColor, 0, 2.4);
            registerSceneLight(led);
            mesh.add(led);
            entry.led = led;
        } catch (e) {}
        const fx = uxAPI();
        if (fx && typeof fx.spawnThrowTrail === 'function') {
            try { entry.trail = fx.spawnThrowTrail(mesh, id) || null; } catch (e) { entry.trail = null; }
        }
    }
    activeGrenades.push(entry);
    if (id === 'grenade' && typeof playUtilitySound === 'function' && playUtilitySound('frag_throw', 0.92)) {
        // Played dedicated frag_throw.mp3
    } else {
        uxAudioPlay('throw', { pos: startPos });
    }
    cameraRecoilSpring.shove(new THREE.Vector3(-0.07, (Math.random() - 0.5) * 0.03, 0));
    // Bots near the predicted arc get spooked early.
    notifyBotsOfThreat(startPos, (u.radius || 8) * 1.1);

    if (typeof window.MP !== 'undefined' && window.MP && window.MP.active && typeof window.MP.onLocalThrowable === 'function') {
        window.MP.onLocalThrowable(id, startPos, throwVel, entry.fuse);
    }
}

function spawnRemoteThrowable(id, startPos, throwVel, fuse, ownerId) {
    const u = UTILITIES[id];
    if (!u) return;
    const mesh = buildUtilityMesh(id);
    if (mesh) {
        mesh.position.copy(startPos);
        scene.add(mesh);
    }

    const entry = {
        id: id,
        ownerId: ownerId,
        mesh: mesh,
        vel: throwVel.clone(),
        age: 0,
        fuse: fuse || ((id === 'molotov') ? 3.0 : (u.fuse || 2.6)),
        landedAt: -1,
        resting: false,
        bounces: 0,
        beepTimer: 0.42,
        threatTimer: 0.05,
        spin: new THREE.Vector3((Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9, (Math.random() - 0.5) * 9),
        led: null,
        trail: null
    };
    if (mesh) {
        try {
            const ledColor = (id === 'smoke') ? 0x22c55e : (id === 'flashbang' ? 0x38bdf8 : 0xef4444);
            const led = new THREE.PointLight(ledColor, 0, 2.4);
            registerSceneLight(led);
            mesh.add(led);
            entry.led = led;
        } catch (e) {}
        const fx = uxAPI();
        if (fx && typeof fx.spawnThrowTrail === 'function') {
            try { entry.trail = fx.spawnThrowTrail(mesh, id) || null; } catch (e) { entry.trail = null; }
        }
    }
    activeGrenades.push(entry);
    uxAudioPlay('throw', { pos: startPos });
    notifyBotsOfThreat(startPos, (u.radius || 8) * 1.1);
}

window.onRemoteThrowable = function(d) {
    if (!d || d.id === (window.MP && window.MP.myId)) return;
    spawnRemoteThrowable(
        d.utilityId,
        new THREE.Vector3(d.ox, d.oy, d.oz),
        new THREE.Vector3(d.vx, d.vy, d.vz),
        d.fuse,
        d.id
    );
};

function removeThrowableAt(index, silent) {
    const g = activeGrenades[index];
    if (!g) return;
    uxHandleStop(g.trail, 0.15);
    if (g.led && g.mesh) { try { g.mesh.remove(g.led); } catch (e) {} }
    if (g.mesh) uxDisposeObject(g.mesh);
    activeGrenades.splice(index, 1);
    if (!silent) { /* detonation already handled by caller */ }
}

function handleThrowableBounce(g, point, normal, impactSpeed, obj) {
    const surface = obj ? surfaceKindFromObject(obj) : 'ground';
    uxAudioPlay('bounce', { pos: point, material: surface, gain: Math.min(1, 0.35 + impactSpeed / 14) });
    const fx = uxAPI();
    if (fx && typeof fx.spawnImpactPuff === 'function' && impactSpeed > 2.0) {
        try { fx.spawnImpactPuff(point, normal, { surface: surface, speed: impactSpeed }); } catch (e) {}
    }
}

function detonateThrowableEntry(g) {
    const id = g.id;
    const detPos = new THREE.Vector3(g.mesh ? g.mesh.position.x : 0, g.mesh ? g.mesh.position.y : 0, g.mesh ? g.mesh.position.z : 0);
    if (id === 'smoke') detonateSmoke(detPos);
    else if (id === 'flashbang') detonateFlashbang(detPos);
    else if (id === 'molotov') detonateMolotov(detPos, g.ownerId);
    else detonateGrenade(detPos, g.ownerId);
}

function updateThrowables(dt) {
    for (let i = activeGrenades.length - 1; i >= 0; i--) {
        const g = activeGrenades[i];
        if (!g || !g.mesh) { activeGrenades.splice(i, 1); continue; }
        const u = UTILITIES[g.id] || UTILITIES.grenade;
        g.age += dt;

        // Fuse beeps accelerate as the timer runs down; LED blinks with them.
        if (g.id === 'grenade' || g.id === 'flashbang') {
            g.beepTimer -= dt;
            if (g.beepTimer <= 0 && g.age < g.fuse - 0.04) {
                const remaining = Math.max(0.04, g.fuse - g.age);
                g.beepTimer = THREE.MathUtils.clamp(remaining * 0.3, 0.06, 0.5);
                uxAudioPlay('grenade_fuse', { pos: g.mesh.position, gain: 0.7 });
                if (g.led) g.led.intensity = 1.0;
            }
        }
        if (g.led && g.led.intensity > 0) g.led.intensity = Math.max(0, g.led.intensity - dt * 3.5);

        // Threats keep bots moving away while the fuse burns.
        g.threatTimer -= dt;
        if (g.threatTimer <= 0) {
            g.threatTimer = 0.28;
            if (g.id !== 'smoke') notifyBotsOfThreat(g.mesh.position, (u.radius || 8) * 1.35);
        }

        // --- integrate + collide (ray sweep per frame) ---
        g.vel.y -= (u.gravity || 18.5) * dt;
        const speed = g.vel.length();
        if (speed > 0.0001 && !g.resting) {
            _uV1.copy(g.vel).multiplyScalar(dt);
            const stepLen = _uV1.length();
            if (stepLen > 0.00001) {
                _uV2.copy(_uV1).divideScalar(stepLen);
                utilRay.set(g.mesh.position, _uV2);
                utilRay.near = 0;
                utilRay.far = stepLen + 0.16;
                const hits = utilRay.intersectObjects(collidableObjects, false);
                let hit = null;
                for (let h = 0; h < hits.length; h++) {
                    const cand = hits[h];
                    if (cand.distance <= 0.02) continue;
                    if (cand.object && cand.object.userData && cand.object.userData.isGlassBroken) continue;
                    if (!cand.face) continue;
                    hit = cand;
                    break;
                }
                if (hit) {
                    const normal = _uV3.copy(hit.face.normal).transformDirection(hit.object.matrixWorld).normalize();
                    if (g.id === 'molotov') {
                        detonateMolotov(_uV4.copy(hit.point));
                        removeThrowableAt(i, true);
                        continue;
                    }
                    const vn = g.vel.dot(normal);
                    if (vn < 0) {
                        if (Math.abs(vn) < 1.4 && normal.y > 0.6) {
                            // Settle on a floor-like surface instead of jittering.
                            g.mesh.position.copy(hit.point).addScaledVector(normal, 0.16);
                            g.vel.y = 0;
                            const damp = Math.max(0, 1 - 7 * dt);
                            g.vel.x *= damp;
                            g.vel.z *= damp;
                            g.spin.multiplyScalar(Math.max(0, 1 - 4 * dt));
                            if (g.id === 'smoke' && g.landedAt < 0) g.landedAt = g.age;
                            if (g.vel.x * g.vel.x + g.vel.z * g.vel.z < 0.02) g.resting = true;
                        } else {
                            g.vel.addScaledVector(normal, -(1 + (u.restitution || 0.42)) * vn);
                            // tangential friction so it settles instead of sliding forever
                            const vn2 = g.vel.dot(normal);
                            _uV5.copy(normal).multiplyScalar(vn2);
                            _uV6.copy(g.vel).sub(_uV5).multiplyScalar(0.74);
                            g.vel.copy(_uV5).add(_uV6);
                            g.mesh.position.copy(hit.point).addScaledVector(normal, 0.16);
                            const impactSpeed = Math.abs(vn);
                            handleThrowableBounce(g, hit.point, normal, impactSpeed, hit.object);
                            g.spin.multiplyScalar(0.8);
                            g.bounces++;
                        }
                    } else {
                        g.mesh.position.copy(hit.point).addScaledVector(normal, 0.16);
                    }
                    if (g.id === 'smoke' && g.landedAt < 0 && g.vel.length() < 2.4) g.landedAt = g.age;
                } else {
                    g.mesh.position.addScaledVector(g.vel, dt);
                }
            }
        } else {
            g.mesh.position.addScaledVector(g.vel, dt);
        }

        // Floor clamp / roll.
        const floorY = utilityFloorY(g.mesh.position.x, g.mesh.position.z, g.mesh.position.y) + 0.13;
        if (g.mesh.position.y <= floorY) {
            g.mesh.position.y = floorY;
            if (g.id === 'molotov') {
                detonateMolotov(_uV4.copy(g.mesh.position), g.ownerId);
                removeThrowableAt(i, true);
                continue;
            }
            const impactSpeed = -g.vel.y;
            if (impactSpeed > 1.4) {
                g.vel.y = -g.vel.y * (u.restitution || 0.42);
                g.vel.x *= 0.74;
                g.vel.z *= 0.74;
                if (impactSpeed > 1.8) {
                    _uV7.copy(g.mesh.position);
                    _uV7.y -= 0.1;
                    handleThrowableBounce(g, _uV7, _uUp, impactSpeed, null);
                }
            } else {
                g.vel.y = 0;
                const damp = Math.max(0, 1 - 7 * dt);
                g.vel.x *= damp;
                g.vel.z *= damp;
                g.spin.multiplyScalar(Math.max(0, 1 - 4 * dt));
                if (g.id === 'smoke' && g.landedAt < 0) g.landedAt = g.age;
                if (g.vel.x * g.vel.x + g.vel.z * g.vel.z < 0.02) g.resting = true;
            }
        }

        // Spin.
        g.mesh.rotation.x += g.spin.x * dt;
        g.mesh.rotation.y += g.spin.y * dt;
        g.mesh.rotation.z += g.spin.z * dt;

        // --- fuse / deploy ---
        const deployDelay = (u.deployDelay || 0.35);
        const smokeReady = (g.id === 'smoke' && g.landedAt >= 0 && g.age >= Math.min(g.fuse, g.landedAt + deployDelay));
        if (g.age >= g.fuse || smokeReady) {
            detonateThrowableEntry(g);
            removeThrowableAt(i, true);
        }
    }
}

/* ------------------------------------------------------------------------- */
/* Detonations / blast damage                                                */
/* ------------------------------------------------------------------------- */
function pushExplosionRecord(kind, pos, radius) {
    activeExplosions.push({ kind: kind, pos: pos.clone(), radius: radius, age: 0, duration: 0.6 });
    if (activeExplosions.length > 8) activeExplosions.shift();
}

function applyBlastShake(blastPos, falloff, kindPos) {
    const camPos = camera.getWorldPosition(_uV8);
    _uV9.copy(blastPos).sub(camPos);
    const right = _uV10.set(1, 0, 0).applyQuaternion(camera.getWorldQuaternion(_uQuat));
    const side = _uV9.dot(right) >= 0 ? 1 : -1;
    const mag = ((kindPos === 'rpg') ? 1.15 : 0.62) * Math.min(1.4, (falloff || 0) + 0.25);
    cameraRecoilSpring.shove(new THREE.Vector3(
        (Math.random() - 0.5) * 0.5 * mag,
        (Math.random() - 0.5) * 0.3 * mag,
        side * 0.3 * mag
    ));
}

function applyBlastDamage(blastPos, radius, maxDmg, selfScale, killLabel, kind, armed, ownerId) {
    const isRemoteExplosion = ownerId && typeof window.MP !== 'undefined' && window.MP && window.MP.active && String(ownerId) !== String(window.MP.myId);
    if (!isRemoteExplosion) {
        const botChest = _uV5;
        const blastVel = _uV6;
        for (let i = 0; i < bots.length; i++) {
            const bot = bots[i];
            if (!bot || !bot.mesh) continue;
            if (!bot.isRemote && !bot.brMode && !botsEnabled) continue;
            if (bot.state === 'RAGDOLL') continue;
            botChest.set(bot.mesh.position.x, bot.mesh.position.y + 1.0 * BOT_SCALE, bot.mesh.position.z);
            const dist = botChest.distanceTo(blastPos);
            if (dist > radius) continue;
            if (!hasClearLine(blastPos, botChest)) continue; // walls block the blast
            const falloff = Math.pow(1 - dist / radius, 1.1);
            const dmg = Math.round(maxDmg * falloff);
            if (dmg <= 0) continue;
            blastVel.copy(botChest).sub(blastPos);
            if (blastVel.lengthSq() < 0.0001) blastVel.set(0, 1, 0);
            blastVel.normalize();
            blastVel.multiplyScalar((kind === 'rpg' ? 42 : 30) * Math.max(0.35, falloff));
            blastVel.y = Math.max(blastVel.y, 2.5);
            bot.takeDamage(dmg, false, botChest, 'torso', blastVel, false, killLabel);
            if (bot.state !== 'RAGDOLL') {
                _uV7.copy(blastVel).normalize();
                bot.mesh.position.addScaledVector(_uV7, falloff * 0.6);
                try { if (typeof bot.onExplosiveThreat === 'function') bot.onExplosiveThreat(blastPos); } catch (e) {}
            }
        }
    }

    // Player self-damage: LOS reduces it, distance falloff scales it.
    const playerPos = camera.getWorldPosition(_uV8);
    const pdist = playerPos.distanceTo(blastPos);
    if (pdist <= radius) {
        const falloff = Math.pow(1 - pdist / radius, 1.1);
        const blocked = !hasClearLine(blastPos, playerPos);
        if (armed !== false && !isRemoteExplosion) {
            const selfDmg = Math.round(maxDmg * falloff * selfScale * (blocked ? 0.25 : 1));
            if (selfDmg > 0) {
                uxAudioPlay('blast_hit', { pos: blastPos, gain: Math.min(1, 0.4 + falloff) });
                damagePlayer(selfDmg, null);
                // Damage-confirmation flinch: a small, short camera nudge so the
                // player feels the frag connect. Much softer than the RPG launch /
                // backblast kick (which shoves ~0.7 rad/s), and never applied when
                // the blast was blocked by geometry or dealt no damage.
                if (kind === 'frag' && !blocked) {
                    const flinchMag = Math.min(0.45, 0.34 + 0.14 * Math.min(1, falloff || 0));
                    const flinchAng = Math.random() * Math.PI * 2;
                    const flinchUp = 0.35 + Math.random() * 0.35;
                    const flinchHoriz = Math.sqrt(Math.max(0.0001, 1 - flinchUp * flinchUp));
                    cameraRecoilSpring.shove(new THREE.Vector3(
                        Math.cos(flinchAng) * flinchHoriz * flinchMag,
                        flinchUp * flinchMag,
                        Math.sin(flinchAng) * flinchHoriz * flinchMag
                    ));
                }
            }
        }
        applyBlastShake(blastPos, falloff, kind);
    } else if (pdist <= radius * 1.6) {
        applyBlastShake(blastPos, 0.16, kind);
    }
}

function detonateGrenade(pos, ownerId) {
    const u = UTILITIES.grenade;
    const p = new THREE.Vector3(pos.x, pos.y, pos.z);
    uxAudioPlay('explosion', { pos: p });
    if (typeof playUtilityDetonateSound === 'function') playUtilityDetonateSound('grenade_detonate', p);
    const fx = uxAPI();
    if (fx && typeof fx.spawnExplosion === 'function') { try { fx.spawnExplosion(p, { kind: 'frag', radius: u.radius }); } catch (e) {} }
    try { breakGlassInRadius(p, u.radius); } catch (e) {}
    pushExplosionRecord('frag', p, u.radius);
    applyBlastDamage(p, u.radius, u.damage, u.selfScale, 'FRAG', 'frag', true, ownerId);
    notifyBotsOfThreat(p, u.radius * 1.1);
}

function detonateRpg(pos, opts) {
    opts = opts || {};
    const u = UTILITIES.rpg;
    const p = new THREE.Vector3(pos.x, pos.y, pos.z);
    uxAudioPlay('explosion_rpg', { pos: p });
    if (typeof playUtilityDetonateSound === 'function') playUtilityDetonateSound('rpg_hit', p);
    const fx = uxAPI();
    if (fx && typeof fx.spawnExplosion === 'function') { try { fx.spawnExplosion(p, { kind: 'rpg', radius: u.radius }); } catch (e) {} }
    try { breakGlassInRadius(p, u.radius); } catch (e) {}
    pushExplosionRecord('rpg', p, u.radius);
    applyBlastDamage(p, u.radius, u.damage, u.selfScale, 'RPG', 'rpg', opts.armed !== false, opts.ownerId);
    notifyBotsOfThreat(p, u.radius * 1.3);
}

function detonateSmoke(pos) {
    const u = UTILITIES.smoke;
    const p = new THREE.Vector3(pos.x, pos.y, pos.z);
    uxAudioPlay('smoke_pop', { pos: p });
    if (typeof playUtilityDetonateSound === 'function') playUtilityDetonateSound('smoke_explode', p);
    const fx = uxAPI();
    let vol = null;
    if (fx && typeof fx.spawnSmoke === 'function') { try { vol = fx.spawnSmoke(p, { radius: u.radius, duration: u.duration }); } catch (e) { vol = null; } }
    if (fx && typeof fx.spawnExtractSmoke === 'function') { try { fx.spawnExtractSmoke(p); } catch (e) {} }
    activeSmokes.push({
        pos: p.clone(),
        radius: u.radius,
        duration: u.duration,
        growTime: u.growTime || 1.2,
        age: 0,
        vol: vol
    });
}

function createScorchDecal(radius) {
    try {
        const geo = new THREE.CircleGeometry(radius * 0.92, 20);
        const mat = new THREE.MeshBasicMaterial({ color: 0x0b0f14, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
        const mesh = new THREE.Mesh(geo, mat);
        mesh.rotation.x = -Math.PI / 2;
        return mesh;
    } catch (e) { return null; }
}

function detonateMolotov(pos, ownerId) {
    const u = UTILITIES.molotov;
    const groundY = utilityFloorY(pos.x, pos.z, pos.y) + 0.08;
    const p = new THREE.Vector3(pos.x, groundY, pos.z);
    uxAudioPlay('glass_break', { pos: p });
    uxAudioPlay('fire_ignite', { pos: p });
    if (typeof playUtilityDetonateSound === 'function') playUtilityDetonateSound('molotov_hit', p);
    try { breakGlassInRadius(p, u.radius); } catch (e) {}
    const fx = uxAPI();
    let vol = null;
    if (fx && typeof fx.spawnFire === 'function') { try { vol = fx.spawnFire(p, { radius: u.radius, duration: u.duration }); } catch (e) { vol = null; } }
    const scorch = createScorchDecal(u.radius);
    if (scorch) {
        scorch.position.copy(p);
        scorch.position.y += 0.02;
        scene.add(scorch);
        activeWorldProps.push({ kind: 'scorch', mesh: scorch, age: 0, maxAge: u.scorchDuration || 20 });
    }
    activeFires.push({
        pos: p.clone(),
        ownerId: ownerId,
        radius: u.radius,
        duration: u.duration,
        age: 0,
        vol: vol,
        lastTick: 0,
        tickInterval: u.tickInterval || 0.25,
        dps: u.dps || 26,
        threatTimer: 0,
        firstTick: true,
        playerInside: false
    });
    notifyBotsOfThreat(p, u.radius * 1.6);
}

/* Flashbang: blind duration is a function of distance, view angle and LOS.
   Fully flashes the screen (white screen) for 4s on direct/effective flash,
   followed by a smooth ramp-down fade. */
function computeBlindDuration(eyePos, eyeForward, flashPos, radius, maxBlind) {
    const dist = eyePos.distanceTo(flashPos);
    if (dist > radius) return 0;
    if (!hasClearLine(flashPos, eyePos)) return 0;
    _uV11.copy(flashPos).sub(eyePos).normalize();
    const dot = eyeForward.dot(_uV11);
    const distFactor = Math.pow(Math.max(0, 1 - dist / radius), 0.7);
    const angleFactor = THREE.MathUtils.clamp((dot + 0.2) / 1.2, 0, 1);
    let intensity = distFactor * Math.pow(angleFactor, 1.25);
    if (dist < 4.5) intensity = Math.max(intensity, 0.85);
    if (dot > 0.1 && dist < radius * 0.8) intensity = 1.0;
    const holdDuration = (UTILITIES.flashbang && UTILITIES.flashbang.whiteDuration) || 4.0;
    const fadeDuration = (UTILITIES.flashbang && UTILITIES.flashbang.fadeDuration) || 1.2;
    return (holdDuration + fadeDuration) * intensity;
}

let playerFlashTimer = 0;
let playerFlashPeak = 0;
let tinnitusHandle = null;

function startTinnitus() {
    if (tinnitusHandle) return;
    tinnitusHandle = uxAudioLoop('tinnitus', { gain: 0.45 });
}
function stopTinnitus(fade) {
    if (!tinnitusHandle) return;
    uxHandleStop(tinnitusHandle, fade === undefined ? 0.5 : fade);
    tinnitusHandle = null;
}

function detonateFlashbang(pos) {
    const u = UTILITIES.flashbang;
    const p = new THREE.Vector3(pos.x, pos.y, pos.z);
    uxAudioPlay('flashbang', { pos: p });
    try { breakGlassInRadius(p, u.radius * 0.7); } catch (e) {}
    const fx = uxAPI();
    if (fx && typeof fx.spawnFlash === 'function') { try { fx.spawnFlash(p, { radius: u.radius }); } catch (e) {} }

    // --- player ---
    const camPos = camera.getWorldPosition(_uV1);
    const camForward = _uV2.set(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(_uQuat));
    const blind = computeBlindDuration(camPos, camForward, p, u.radius, u.maxBlind);
    if (blind > 0.12) {
        playerFlashTimer = Math.max(playerFlashTimer, blind);
        playerFlashPeak = Math.max(playerFlashPeak, blind);
        setOverlayOpacity('flashbang-overlay', 1);
        startTinnitus();
        showUtilityToast('FLASHED', 'warn', 900);
    }

    // --- bots ---
    const botEye = _uV3;
    const botForward = _uV4;
    const dirToFlash = _uV5;
    const botMaxBlind = 5.2;
    for (let i = 0; i < bots.length; i++) {
        const bot = bots[i];
        if (!bot || !bot.mesh) continue;
        if (!bot.isRemote && !bot.brMode && !bot.heroicMode && !botsEnabled) continue;
        if (bot.state === 'RAGDOLL') continue;
        botEye.set(bot.mesh.position.x, bot.mesh.position.y + 1.45 * BOT_SCALE, bot.mesh.position.z);
        const dist = botEye.distanceTo(p);
        if (dist > u.radius) continue;
        const los = hasClearLine(p, botEye);
        const losFactor = los ? 1.0 : 0.45;
        botForward.set(Math.sin(bot.mesh.rotation.y), 0, Math.cos(bot.mesh.rotation.y));
        dirToFlash.copy(p).sub(botEye).normalize();
        const facingDot = botForward.dot(dirToFlash);
        const distFactor = Math.pow(Math.max(0, 1 - dist / u.radius), 0.8);
        const angleFactor = THREE.MathUtils.clamp((facingDot + 0.25) / 1.25, 0, 1);
        let dur = botMaxBlind * distFactor * (0.35 + 0.65 * angleFactor) * losFactor;
        if (dist < 5) dur = Math.max(dur, botMaxBlind * 0.85 * losFactor);
        if (dur > 0.12) {
            try { if (typeof bot.blind === 'function') bot.blind(dur); } catch (e) {}
            if (bot.heroicMode && window.HeroicSkills) {
                window.HeroicSkills.botBlindUntil = Math.max(window.HeroicSkills.botBlindUntil || 0, (window.HeroicSkills.now || 0) + dur);
            }
        }
    }

    // Nearby bots panic from the bang even if not fully blinded.
    notifyBotsOfThreat(p, u.radius * 1.1);
}

/* ------------------------------------------------------------------------- */
/* Non-throwable utilities                                                   */
/* ------------------------------------------------------------------------- */
let healFlashTimer = 0;
let adrenalineAuraHandle = null;
let goldenAuraHandle = null;

function applyMedkit() {
    if (isDead) return;
    const u = UTILITIES.medkit;
    const before = health;
    health = Math.min(maxPlayerHealth, health + (u.healAmount || 50));
    const healed = Math.round(health - before);
    updateHealthHUD();
    if (healed > 0) {
        healFlashTimer = 0.35;
        showUtilityToast(`+${healed} HP RESTORED`, 'buff', 1400);
        const fx = uxAPI();
        if (fx && typeof fx.spawnHealBurst === 'function') {
            try {
                _uV1.copy(controls.getObject().position);
                _uV1.y += 1.0;
                fx.spawnHealBurst(_uV1);
            } catch (e) {}
        }
        uxAudioPlay('medkit', { gain: 1 });
    } else {
        showUtilityToast('HEALTH FULL', 'info', 1200);
    }
}

function applyAdrenaline() {
    if (isDead) return;
    const u = UTILITIES.syringe;
    adrenalineTimer = u.duration || 12;
    updateBuffHUD();
    showUtilityToast('ADRENALINE RUSH - 12s', 'buff', 1600);
    uxAudioPlay('syringe', { gain: 1 });
    if (!adrenalineAuraHandle) {
        const fx = uxAPI();
        if (fx && typeof fx.spawnAdrenalineAura === 'function') {
            try { adrenalineAuraHandle = fx.spawnAdrenalineAura(controls.getObject()) || null; } catch (e) { adrenalineAuraHandle = null; }
        }
    }
}

function applyGoldenApple() {
    if (isDead) return;
    const u = UTILITIES.golden_apple;
    maxPlayerHealth = u.maxHpCap || 135;
    goldenAppleTimer = u.duration || 35;
    goldenAppleRegenActive = true;
    health = Math.min(maxPlayerHealth, health + (u.overhealAmount || 35));
    updateHealthHUD();
    updateBuffHUD();
    showUtilityToast('GOLDEN APPLE - MAX 135 HP', 'buff', 1800);
    uxAudioPlay('golden_apple', { gain: 1 });
    uxHandleStop(goldenAuraHandle, 0.3);
    goldenAuraHandle = null;
    const fx = uxAPI();
    if (fx && typeof fx.spawnGoldenAura === 'function') {
        try { goldenAuraHandle = fx.spawnGoldenAura(controls.getObject()) || null; } catch (e) { goldenAuraHandle = null; }
    }
}

const ammoRefillQueue = [];

function refillGunSlot(slotName) {
    const slot = spawnedSlots[slotName];
    if (!slot) return false;
    const w = WEAPONS[slot.key];
    if (!w) return false;
    const maxClip = getMaxClipFor(slot.key);
    slot.clip = maxClip;
    slot.reserve = w.reserve;
    if (activeSlot === slotName && currentWeaponKey === slot.key) {
        ammoClip = maxClip;
        ammoReserve = w.reserve;
        updateAmmoHUD();
    }
    const ammoBoxEl = hudEl('ammo-display-box');
    if (ammoBoxEl) {
        ammoBoxEl.classList.add('ammo-replenish');
        setTimeout(() => { try { ammoBoxEl.classList.remove('ammo-replenish'); } catch (e) {} }, 220);
    }
    uxAudioPlay('ammo_refill', { gain: 0.9 });
    return true;
}

function spawnAmmoCrateAt(cratePos) {
    const u = UTILITIES.ammobox;
    uxAudioPlay('ammo_box', { pos: cratePos, gain: 1 });
    const fx = uxAPI();
    if (fx && typeof fx.spawnAmmoCrate === 'function') { try { fx.spawnAmmoCrate(cratePos.clone()); } catch (e) {} }

    let ringMesh = null;
    try {
        const ringRadius = u.radius || 3.5;
        const ringGeom = new THREE.RingGeometry(ringRadius - 0.08, ringRadius, 48);
        ringGeom.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.5,
            depthWrite: false
        });
        ringMesh = new THREE.Mesh(ringGeom, ringMat);
        ringMesh.position.set(cratePos.x, cratePos.y - 0.14, cratePos.z);
        scene.add(ringMesh);
    } catch (e) {}

    activeAmmoZones.push({
        pos: cratePos.clone(),
        radius: u.radius || 3.5,
        age: 0,
        maxAge: u.propDuration || 25,
        tickTimer: 0,
        ringMesh: ringMesh
    });
}

function beginAmmoRefill() {
    const playerPos = controls.getObject().position;
    const forward = _uV1.set(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(_uQuat));
    forward.y = 0;
    if (forward.lengthSq() < 0.001) forward.set(0, 0, -1);
    forward.normalize();
    const cratePos = _uV2.set(playerPos.x + forward.x * 1.35, 0, playerPos.z + forward.z * 1.35);
    cratePos.y = utilityFloorY(cratePos.x, cratePos.z, playerPos.y) + 0.16;

    spawnAmmoCrateAt(cratePos);
    showUtilityToast('AMMO CRATE DEPLOYED', 'resupply', 1100);

    if (typeof window.MP !== 'undefined' && window.MP && window.MP.active && typeof window.MP.onLocalDeploy === 'function') {
        window.MP.onLocalDeploy('ammobox', cratePos);
    }
}

function spawnJumpPadAt(padPos) {
    const u = UTILITIES.jumppad;
    uxAudioPlay('deploy_pad', { pos: padPos, gain: 1 }) || uxAudioPlay('ui_confirm', { gain: 0.8 });
    const padMesh = buildUtilityMesh('jumppad') || fallbackUtilityMesh('jumppad');
    if (padMesh) {
        padMesh.scale.set(3.0, 3.0, 3.0);
        padMesh.position.copy(padPos);
        scene.add(padMesh);
    }

    let glowRing = null;
    try {
        const ringGeom = new THREE.RingGeometry(0.85, 1.15, 36);
        ringGeom.rotateX(-Math.PI / 2);
        const ringMat = new THREE.MeshBasicMaterial({
            color: 0x38bdf8,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.55,
            depthWrite: false
        });
        glowRing = new THREE.Mesh(ringGeom, ringMat);
        glowRing.position.set(padPos.x, padPos.y + 0.02, padPos.z);
        scene.add(glowRing);
    } catch (e) {}

    activeJumpPads.push({
        pos: padPos.clone(),
        mesh: padMesh,
        glowRing: glowRing,
        radius: u.radius || 1.5,
        boostVelocity: u.boostVelocity || 26.0,
        age: 0,
        maxAge: u.propDuration || 60.0,
        lastLaunchTime: 0
    });
}

function deployJumpPad() {
    const playerPos = controls.getObject().position;
    const forward = _uV1.set(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(_uQuat));
    forward.y = 0;
    if (forward.lengthSq() < 0.001) forward.set(0, 0, -1);
    forward.normalize();
    const padPos = _uV2.set(playerPos.x + forward.x * 1.5, 0, playerPos.z + forward.z * 1.5);
    padPos.y = utilityFloorY(padPos.x, padPos.z, playerPos.y) + 0.04;

    spawnJumpPadAt(padPos);
    showUtilityToast('JUMP PAD DEPLOYED', 'buff', 1600);

    if (typeof window.MP !== 'undefined' && window.MP && window.MP.active && typeof window.MP.onLocalDeploy === 'function') {
        window.MP.onLocalDeploy('jumppad', padPos);
    }
}

function onRemoteDeployUtility(d) {
    if (!d || !d.utilityId) return;
    const pos = new THREE.Vector3(d.x, d.y, d.z);
    if (d.utilityId === 'ammobox') {
        spawnAmmoCrateAt(pos);
    } else if (d.utilityId === 'jumppad') {
        spawnJumpPadAt(pos);
    }
}
window.onRemoteDeployUtility = onRemoteDeployUtility;

function launchRpgRocket() {
    const u = UTILITIES.rpg;
    if (isDead) return;
    const camPos = new THREE.Vector3();
    camera.getWorldPosition(camPos);
    const forward = new THREE.Vector3();
    camera.getWorldDirection(forward);
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.getWorldQuaternion(new THREE.Quaternion()));

    // Backblast: dust/impact puff behind the shooter + launch audio + recoil.
    const backPos = new THREE.Vector3(camPos.x - forward.x * 1.0, camPos.y - 0.35, camPos.z - forward.z * 1.0);
    const fx = uxAPI();
    if (fx && typeof fx.spawnImpactPuff === 'function') {
        try { fx.spawnImpactPuff(backPos, new THREE.Vector3(-forward.x, 0.15, -forward.z), { surface: 'concrete', speed: 7 }); } catch (e) {}
    }
    if (fx && typeof fx.spawnExtractSmoke === 'function') { try { fx.spawnExtractSmoke(backPos); } catch (e) {} }
    uxAudioPlay('rpg_launch', { pos: camPos, gain: 1 });

    cameraRecoilSpring.shove(new THREE.Vector3(0.55, (Math.random() - 0.5) * 0.3, 0.5));
    recoilRotSpring.shove(new THREE.Vector3(-1.25, 0.3, -0.55));
    recoilPosSpring.shove(new THREE.Vector3(0, -0.32, 0.42));
    applyBlastShake(backPos, 0.5, 'frag');

    // Projectile model: prefer the actual GLB missile (FX extracts the 'missile'
    // node in the held-weapon frame, nose local -Z). It is a fresh deep-cloned
    // group, so uxDisposeObject() in removeRocketAt can free it safely. Wrap it in
    // a Y-rotated group so the nose points local +Z, which is what lookAt aims at
    // the target; the wrapper itself is the rocket mesh (position/lookAt/cleanup).
    // Fall back to the old whole-launcher mesh when the extractor is unavailable.
    let mesh = null;
    let missile = null;
    try {
        if (typeof window.buildRpgMissileMesh === 'function') missile = window.buildRpgMissileMesh();
        else if (typeof buildRpgMissileMesh === 'function') missile = buildRpgMissileMesh();
    } catch (e) { missile = null; }
    if (missile) {
        try {
            const corrected = new THREE.Group();
            corrected.rotation.y = Math.PI; // nose -Z (held frame) -> +Z (lookAt forward)
            corrected.add(missile);
            mesh = new THREE.Group();
            mesh.add(corrected);
        } catch (e) {
            try { uxDisposeObject(missile); } catch (e2) {}
            mesh = null;
        }
    }
    if (!mesh) {
        mesh = buildUtilityMesh('rpg');
    }
    const startPos = new THREE.Vector3(camPos.x + forward.x * 0.85 + right.x * 0.2, camPos.y - 0.14 + forward.y * 0.85, camPos.z + forward.z * 0.85 + right.z * 0.2);
    if (mesh) {
        mesh.position.copy(startPos);
        mesh.lookAt(startPos.clone().add(forward));
        scene.add(mesh);
    }
    const rocket = {
        mesh: mesh,
        vel: forward.clone().multiplyScalar(u.velocity || 42),
        age: 0,
        traveled: 0,
        gravity: u.gravity || 2.5,
        threatTimer: 0.1,
        trail: null,
        flight: null
    };
    if (mesh) {
        if (fx && typeof fx.spawnRocketTrail === 'function') {
            try { rocket.trail = fx.spawnRocketTrail(mesh) || null; } catch (e) { rocket.trail = null; }
        }
        rocket.flight = uxAudioLoop('rocket_flight', { pos: startPos, gain: 0.8 });
    }
    activeRockets.push(rocket);
    notifyBotsOfThreat(startPos, u.radius * 1.1);

    if (typeof window.MP !== 'undefined' && window.MP && window.MP.active && typeof window.MP.onLocalRpg === 'function') {
        window.MP.onLocalRpg(startPos, forward, u.velocity || 42);
    }
}

function spawnRemoteRpg(startPos, forward, speed, ownerId) {
    const u = UTILITIES.rpg;
    const fx = uxAPI();
    const backPos = new THREE.Vector3(startPos.x - forward.x * 1.0, startPos.y - 0.35, startPos.z - forward.z * 1.0);
    if (fx && typeof fx.spawnImpactPuff === 'function') {
        try { fx.spawnImpactPuff(backPos, new THREE.Vector3(-forward.x, 0.15, -forward.z), { surface: 'concrete', speed: 7 }); } catch (e) {}
    }
    if (fx && typeof fx.spawnExtractSmoke === 'function') { try { fx.spawnExtractSmoke(backPos); } catch (e) {} }
    uxAudioPlay('rpg_launch', { pos: startPos, gain: 1 });

    let mesh = null;
    let missile = null;
    try {
        if (typeof window.buildRpgMissileMesh === 'function') missile = window.buildRpgMissileMesh();
        else if (typeof buildRpgMissileMesh === 'function') missile = buildRpgMissileMesh();
    } catch (e) { missile = null; }
    if (missile) {
        try {
            const corrected = new THREE.Group();
            corrected.rotation.y = Math.PI;
            corrected.add(missile);
            mesh = new THREE.Group();
            mesh.add(corrected);
        } catch (e) {
            try { uxDisposeObject(missile); } catch (e2) {}
            mesh = null;
        }
    }
    if (!mesh) {
        mesh = buildUtilityMesh('rpg');
    }
    if (mesh) {
        mesh.position.copy(startPos);
        mesh.lookAt(startPos.clone().add(forward));
        scene.add(mesh);
    }
    const rocket = {
        mesh: mesh,
        ownerId: ownerId,
        vel: forward.clone().multiplyScalar(speed || u.velocity || 42),
        age: 0,
        traveled: 0,
        gravity: u.gravity || 2.5,
        threatTimer: 0.1,
        trail: null,
        flight: null
    };
    if (mesh) {
        if (fx && typeof fx.spawnRocketTrail === 'function') {
            try { rocket.trail = fx.spawnRocketTrail(mesh) || null; } catch (e) { rocket.trail = null; }
        }
        rocket.flight = uxAudioLoop('rocket_flight', { pos: startPos, gain: 0.8 });
    }
    activeRockets.push(rocket);
    notifyBotsOfThreat(startPos, u.radius * 1.1);
}

window.onRemoteRpg = function(d) {
    if (!d || d.id === (window.MP && window.MP.myId)) return;
    spawnRemoteRpg(new THREE.Vector3(d.ox, d.oy, d.oz), new THREE.Vector3(d.dx, d.dy, d.dz), d.speed, d.id);
};

function removeRocketAt(index, detPos, armed) {
    const r = activeRockets[index];
    if (!r) return;
    uxHandleStop(r.trail, 0.2);
    uxHandleStop(r.flight, 0.15);
    if (r.mesh) uxDisposeObject(r.mesh);
    const ownerId = r.ownerId;
    activeRockets.splice(index, 1);
    detonateRpg(detPos, { armed: armed !== false, ownerId: ownerId });
}

function updateRockets(dt) {
    for (let i = activeRockets.length - 1; i >= 0; i--) {
        const r = activeRockets[i];
        if (!r || !r.mesh) { activeRockets.splice(i, 1); continue; }
        r.age += dt;
        r.vel.y -= (r.gravity || 2.5) * dt;
        const speed = r.vel.length();
        if (speed < 0.01) { removeRocketAt(i, r.mesh.position.clone(), false); continue; }

        _uV1.copy(r.vel).multiplyScalar(dt);
        const stepLen = _uV1.length();
        _uV2.copy(_uV1).divideScalar(stepLen);

        // World / ground sweep.
        utilRay.set(r.mesh.position, _uV2);
        utilRay.near = 0;
        utilRay.far = stepLen + 0.35;
        const hits = utilRay.intersectObjects(collidableObjects, false);
        let detPos = null;
        for (let h = 0; h < hits.length; h++) {
            if (hits[h].face) { detPos = hits[h].point.clone(); break; }
        }

        // Bot sweep: 3 vertical spheres per bot approximate the body capsule.
        if (!detPos) {
            for (let b = 0; b < bots.length; b++) {
                const bot = bots[b];
                if (!bot || !bot.mesh) continue;
                if (!bot.isRemote && !bot.brMode && !botsEnabled) continue;
                if (bot.state === 'RAGDOLL') continue;
                const bx = bot.mesh.position.x, by = bot.mesh.position.y, bz = bot.mesh.position.z;
                for (let s = 0; s < 3; s++) {
                    _uV3.set(bx, by + (0.55 + s * 0.5) * BOT_SCALE, bz);
                    const t = THREE.MathUtils.clamp(_uV4.copy(_uV3).sub(r.mesh.position).dot(_uV2), 0, stepLen);
                    _uV5.copy(r.mesh.position).addScaledVector(_uV2, t);
                    if (_uV5.distanceToSquared(_uV3) < 1.44) { detPos = _uV5.clone(); break; }
                }
                if (detPos) break;
            }
        }

        // Ground guard.
        if (!detPos) {
            const floor = utilityFloorY(r.mesh.position.x, r.mesh.position.z, r.mesh.position.y) + 0.15;
            if (r.mesh.position.y + _uV1.y <= floor) {
                detPos = _uV6.copy(r.mesh.position).addScaledVector(_uV2, stepLen);
                detPos.y = floor;
                detPos = detPos.clone();
            }
        }

        if (!detPos) {
            r.mesh.position.addScaledVector(_uV1, 1);
            _uV6.copy(r.mesh.position).add(r.vel);
            r.mesh.lookAt(_uV6);
            r.traveled += stepLen;
            r.threatTimer -= dt;
            if (r.threatTimer <= 0) {
                r.threatTimer = 0.2;
                notifyBotsOfThreat(r.mesh.position, UTILITIES.rpg.radius * 1.1);
            }
            if (r.traveled > 450 || r.age > 6) detPos = r.mesh.position.clone();
        }

        if (detPos) {
            const armed = r.traveled >= (UTILITIES.rpg.armDistance || 3.0);
            removeRocketAt(i, detPos, armed);
        }
    }
}

/* ------------------------------------------------------------------------- */
/* Per-frame simulation (called once from animate via updateGrenades)         */
/* ------------------------------------------------------------------------- */
let _utilityTestSimUntil = 0;
function utilitiesPaused() {
    if (isDead) return true;
    if (typeof window.MP !== 'undefined' && window.MP && window.MP.active) return false;
    if (performance.now() < _utilityTestSimUntil) return false;
    if (playerHasDeployed || (window.BR && window.BR.active)) return false;
    return !controls.isLocked;
}

function updateExplosionRecords(dt) {
    for (let i = activeExplosions.length - 1; i >= 0; i--) {
        const ex = activeExplosions[i];
        ex.age += dt;
        if (ex.age >= ex.duration) activeExplosions.splice(i, 1);
    }
}

function updateSmokeVolumes(dt) {
    for (let i = activeSmokes.length - 1; i >= 0; i--) {
        const sm = activeSmokes[i];
        sm.age += dt;
        if (sm.vol && typeof sm.vol.opacity === 'number') sm.opacity = sm.vol.opacity;
        if (sm.age >= sm.duration) {
            if (sm.vol) { try { sm.vol.dispose(); } catch (e) {} }
            sm.vol = null;
            activeSmokes.splice(i, 1);
        }
    }
}

function updateFireVolumes(dt) {
    for (let i = activeFires.length - 1; i >= 0; i--) {
        const f = activeFires[i];
        f.age += dt;
        f.lastTick += dt;
        const tickRate = f.tickInterval || 0.25;
        if (f.lastTick >= tickRate) {
            f.lastTick = Math.max(0, f.lastTick - tickRate);
            const tickDmg = (f.dps || 26) * tickRate;
            // First ignition tick is a MOLOTOV kill; sustained burn ticks are FIRE.
            const tickKillLabel = f.firstTick ? 'MOLOTOV' : 'FIRE';
            f.firstTick = false;
            const camPos = camera.getWorldPosition(_uV8);
            const pdx = camPos.x - f.pos.x;
            const pdz = camPos.z - f.pos.z;
            f.playerInside = (pdx * pdx + pdz * pdz) <= f.radius * f.radius && Math.abs(camPos.y - f.pos.y) < 2.5;
            if (f.playerInside) damagePlayer(tickDmg, null);

            if (!(f.ownerId && typeof window.MP !== 'undefined' && window.MP && window.MP.active && String(f.ownerId) !== String(window.MP.myId))) {
                for (let b = 0; b < bots.length; b++) {
                    const bot = bots[b];
                    if (!bot || !bot.mesh) continue;
                    if (!bot.isRemote && !bot.brMode && !botsEnabled) continue;
                    if (bot.state === 'RAGDOLL') continue;
                    const bdx = bot.mesh.position.x - f.pos.x;
                    const bdz = bot.mesh.position.z - f.pos.z;
                    if (bdx * bdx + bdz * bdz <= f.radius * f.radius && Math.abs(bot.mesh.position.y - f.pos.y) < 2.5) {
                        _uV7.set(bot.mesh.position.x, bot.mesh.position.y + 1.0 * BOT_SCALE, bot.mesh.position.z);
                        _uV9.set(0, 2.5, 0);
                        bot.takeDamage(tickDmg, false, _uV7, 'torso', _uV9, false, tickKillLabel);
                        try { if (typeof bot.onExplosiveThreat === 'function') bot.onExplosiveThreat(f.pos); } catch (e) {}
                    }
                }
            }
        }
        f.threatTimer = (f.threatTimer || 0) - dt;
        if (f.threatTimer <= 0) {
            f.threatTimer = 0.6;
            notifyBotsOfThreat(f.pos, f.radius * 1.6);
        }
        if (f.age >= f.duration) {
            if (f.vol) { try { f.vol.dispose(); } catch (e) {} }
            f.vol = null;
            activeFires.splice(i, 1);
        }
    }
}

function updateFlashTimer(dt) {
    if (playerFlashTimer <= 0) return;
    playerFlashTimer = Math.max(0, playerFlashTimer - dt);
    if (playerFlashTimer <= 0) stopTinnitus(0.5);
}

function updateAdrenalineTimer(dt) {
    if (adrenalineTimer <= 0) return;
    adrenalineTimer = Math.max(0, adrenalineTimer - dt);
    if (adrenalineTimer <= 0) {
        adrenalineTimer = 0;
        uxHandleStop(adrenalineAuraHandle, 0.3);
        adrenalineAuraHandle = null;
        showUtilityToast('ADRENALINE FADED', 'info', 1200);
    }
}

function updateGoldenAppleTimer(dt) {
    if (isDead) return;
    if (goldenAppleTimer > 0) {
        goldenAppleTimer = Math.max(0, goldenAppleTimer - dt);
        if (goldenAppleRegenActive && health < (UTILITIES.golden_apple.regenThreshold || 80)) {
            health = Math.min(UTILITIES.golden_apple.regenThreshold || 80, health + (UTILITIES.golden_apple.regenRate || 6) * dt);
            updateHealthHUD();
        }
        if (goldenAppleTimer <= 0) {
            goldenAppleRegenActive = false;
            uxHandleStop(goldenAuraHandle, 0.4);
            goldenAuraHandle = null;
            showUtilityToast('GOLDEN APPLE EXPIRED', 'warn', 1400);
        }
    }
    // Overheal always decays back to 100 and the cap never sticks above 100.
    if (goldenAppleTimer <= 0 && maxPlayerHealth > 100) {
        if (health > 100) health = Math.max(100, health - (UTILITIES.golden_apple.decayRate || 6) * dt);
        if (health <= 100) health = Math.min(health, 100);
        if (health <= 100) maxPlayerHealth = 100;
        updateHealthHUD();
    }
}

function updateWorldProps(dt) {
    for (let i = activeWorldProps.length - 1; i >= 0; i--) {
        const wp = activeWorldProps[i];
        wp.age += dt;
        if (wp.mesh && wp.kind === 'scorch' && wp.mesh.material) {
            const fade = Math.min(1, Math.max(0, (wp.maxAge - wp.age) / 4));
            wp.mesh.material.opacity = 0.55 * fade;
        }
        if (wp.age >= wp.maxAge) {
            if (wp.mesh) uxDisposeObject(wp.mesh);
            activeWorldProps.splice(i, 1);
        }
    }
}

function updateAmmoRefills(dt) {
    // Process gradual ammo zone refills
    for (let i = activeAmmoZones.length - 1; i >= 0; i--) {
        const zone = activeAmmoZones[i];
        zone.age += dt;
        if (zone.ringMesh) {
            const fade = Math.min(1, Math.max(0, (zone.maxAge - zone.age) / 2));
            zone.ringMesh.material.opacity = (0.35 + Math.sin(zone.age * 4.0) * 0.18) * fade;
        }

        if (zone.age >= zone.maxAge) {
            if (zone.ringMesh) uxDisposeObject(zone.ringMesh);
            activeAmmoZones.splice(i, 1);
            continue;
        }

        const playerPos = controls.getObject().position;
        const distXZ = Math.hypot(playerPos.x - zone.pos.x, playerPos.z - zone.pos.z);
        const diffY = Math.abs(playerPos.y - zone.pos.y);
        const isInside = !isDead && (distXZ <= zone.radius) && (diffY <= 2.8);

        if (isInside) {
            zone.tickTimer += dt;
            if (zone.tickTimer >= 1.0) {
                zone.tickTimer -= 1.0;
                let refilledAny = false;
                const slotsToCheck = ['primary', 'secondary'];
                for (const slotKey of slotsToCheck) {
                    const slot = spawnedSlots[slotKey];
                    if (!slot) continue;
                    const w = WEAPONS[slot.key];
                    if (!w || !w.reserve) continue;
                    const maxReserve = w.reserve;
                    if (slot.reserve < maxReserve) {
                        const tickRefill = Math.max(1, Math.round(maxReserve * 0.20));
                        slot.reserve = Math.min(maxReserve, (slot.reserve || 0) + tickRefill);
                        refilledAny = true;
                        if (activeSlot === slotKey && currentWeaponKey === slot.key) {
                            ammoReserve = slot.reserve;
                        }
                    }
                }
                if (refilledAny) {
                    updateAmmoHUD();
                    const ammoBoxEl = hudEl('ammo-display-box');
                    if (ammoBoxEl) {
                        ammoBoxEl.classList.add('ammo-replenish');
                        setTimeout(() => { try { ammoBoxEl.classList.remove('ammo-replenish'); } catch (e) {} }, 220);
                    }
                    uxAudioPlay('ammo_refill', { gain: 0.7 });
                    showUtilityToast('+20% AMMO', 'resupply', 700);
                }
            }
        }
    }

    // Legacy queue processor
    for (let i = ammoRefillQueue.length - 1; i >= 0; i--) {
        const task = ammoRefillQueue[i];
        task.delay -= dt;
        if (task.delay <= 0) {
            ammoRefillQueue.splice(i, 1);
            refillGunSlot(task.slot);
        }
    }
}

function updateJumpPads(dt) {
    for (let i = activeJumpPads.length - 1; i >= 0; i--) {
        const pad = activeJumpPads[i];
        pad.age += dt;
        if (pad.glowRing) {
            const fade = Math.min(1, Math.max(0, (pad.maxAge - pad.age) / 2));
            pad.glowRing.material.opacity = (0.45 + Math.sin(pad.age * 6.0) * 0.22) * fade;
        }

        if (pad.age >= pad.maxAge) {
            if (pad.mesh) uxDisposeObject(pad.mesh);
            if (pad.glowRing) uxDisposeObject(pad.glowRing);
            activeJumpPads.splice(i, 1);
            continue;
        }

        const playerPos = controls.getObject().position;
        const curEyeH = (playerStance === 'CROUCH') ? 1.0 : (playerStance === 'PRONE' ? 0.45 : 1.6);
        const feetY = playerPos.y - curEyeH;
        const distXZ = Math.hypot(playerPos.x - pad.pos.x, playerPos.z - pad.pos.z);
        const diffY = feetY - pad.pos.y;

        if (!isDead && distXZ <= pad.radius && diffY >= -0.4 && diffY <= 1.2) {
            const now = performance.now();
            if (now - pad.lastLaunchTime > 400) {
                pad.lastLaunchTime = now;
                velocity.y = pad.boostVelocity;
                canJump = false;
                isGrounded = false;
                landingDip = -0.25;
                cameraRecoilSpring.shove(new THREE.Vector3(-0.4, 0, 0));
                if (Math.hypot(velocity.x, velocity.z) > 0.1) {
                    velocity.x *= 1.25;
                    velocity.z *= 1.25;
                }
                uxAudioPlay('jump', { gain: 1.2 }) || uxAudioPlay('ui_confirm', { gain: 1.0 });
                const fx = uxAPI();
                if (fx && typeof fx.spawnImpactPuff === 'function') {
                    try { fx.spawnImpactPuff(pad.pos, new THREE.Vector3(0, 1, 0), { surface: 'concrete', speed: 12 }); } catch (e) {}
                }
                if (pad.mesh) {
                    pad.mesh.scale.set(3.0, 1.6, 3.0);
                    setTimeout(() => { try { pad.mesh.scale.set(3.0, 3.0, 3.0); } catch (e) {} }, 160);
                }
                showUtilityToast('JUMP BOOST!', 'buff', 1000);
            }
        }
    }
}

function updateUtilityOverlays(dt) {
    // Flashbang white-out: fully white screen for 4s, then smooth ramp-down fade.
    if (playerFlashTimer > 0) {
        const fadeDur = (UTILITIES.flashbang && UTILITIES.flashbang.fadeDuration) || 1.2;
        if (playerFlashTimer > fadeDur) {
            setOverlayOpacity('flashbang-overlay', 1);
        } else {
            const k = Math.min(1, playerFlashTimer / fadeDur);
            setOverlayOpacity('flashbang-overlay', Math.pow(k, 0.7));
        }
    } else {
        setOverlayOpacity('flashbang-overlay', 0);
    }

    // Smoke fog when the player stands inside a cloud.
    let smokeAlpha = 0;
    if (activeSmokes.length) {
        const camPos = camera.getWorldPosition(_uV8);
        for (let i = 0; i < activeSmokes.length; i++) {
            const s = activeSmokes[i];
            const grow = s.growTime > 0 ? Math.min(1, s.age / s.growTime) : 1;
            const r = s.radius * grow;
            if (r > 0.2 && camPos.distanceTo(s.pos) < r * 0.92) { smokeAlpha = 0.98; break; }
        }
    }
    setOverlayOpacity('smoke-overlay', smokeAlpha);

    // Fire proximity.
    let fireAlpha = 0;
    if (activeFires.length) {
        const camPos = camera.getWorldPosition(_uV8);
        for (let i = 0; i < activeFires.length; i++) {
            const f = activeFires[i];
            const dx = camPos.x - f.pos.x;
            const dz = camPos.z - f.pos.z;
            const d = Math.sqrt(dx * dx + dz * dz);
            if (d < f.radius * 1.2 && Math.abs(camPos.y - f.pos.y) < 2.8) {
                fireAlpha = Math.max(fireAlpha, 0.18 + 0.72 * (1 - d / (f.radius * 1.2)));
            }
        }
    }
    setOverlayOpacity('fire-overlay', Math.min(0.82, fireAlpha));

    // Adrenaline cyan pulse.
    let adrAlpha = 0;
    if (adrenalineTimer > 0) {
        const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.006);
        adrAlpha = 0.20 + 0.14 * pulse;
        if (adrenalineTimer < 1.2) adrAlpha *= Math.max(0, adrenalineTimer / 1.2);
    }
    setOverlayOpacity('adrenaline-overlay', adrAlpha);

    // Golden apple gold shimmer.
    let goldAlpha = 0;
    if (goldenAppleTimer > 0) {
        goldAlpha = 0.26 + 0.08 * Math.sin(performance.now() * 0.004);
        if (goldenAppleTimer < 1.5) goldAlpha *= Math.max(0, goldenAppleTimer / 1.5);
    }
    setOverlayOpacity('golden-apple-overlay', goldAlpha);

    // Heal flash.
    if (healFlashTimer > 0) {
        healFlashTimer = Math.max(0, healFlashTimer - dt);
        setOverlayOpacity('heal-flash', Math.min(0.35, healFlashTimer * 1.3));
    } else {
        setOverlayOpacity('heal-flash', 0);
    }
}

let _utilityHudAccum = 0;
/* Ambient loops are shared so the audio budget stays at <= 3 utility loops. */
let smokeHissHandle = null;
let fireCrackleHandle = null;
function syncAmbientUtilityLoops() {
    if (activeSmokes.length > 0) {
        if (!smokeHissHandle) smokeHissHandle = uxAudioLoop('smoke_hiss', { gain: 0.5 });
    } else if (smokeHissHandle) {
        uxHandleStop(smokeHissHandle, 0.5);
        smokeHissHandle = null;
    }
    if (activeFires.length > 0) {
        if (!fireCrackleHandle) fireCrackleHandle = uxAudioLoop('fire_crackle', { gain: 0.6 });
    } else if (fireCrackleHandle) {
        uxHandleStop(fireCrackleHandle, 0.5);
        fireCrackleHandle = null;
    }
    if (typeof syncMolotovBurningAudio === 'function') {
        syncMolotovBurningAudio(activeFires.length > 0);
    }
}
function updateUtilities(delta) {
    const u = uxAPI();
    const paused = utilitiesPaused();
    const dt = paused ? 0 : Math.max(0, Math.min(delta, 0.1));

    // UX advances once per frame; passing 0 freezes effects while paused.
    if (u && typeof u.update === 'function') { try { u.update(dt); } catch (e) {} }

    // FX-accumulated screen-shake impulse (explosions etc. from UX).
    if (u && typeof u.consumeShake === 'function') {
        let shake = 0;
        try { shake = u.consumeShake() || 0; } catch (e) { shake = 0; }
        if (shake > 0.0005) {
            cameraRecoilSpring.shove(new THREE.Vector3(
                (Math.random() - 0.5) * shake,
                (Math.random() - 0.5) * shake * 0.6,
                (Math.random() - 0.5) * shake * 0.4
            ));
        }
    }

    updateUtilityViewmodel(dt);
    if (dt <= 0) return;

    // Cooldowns (pause with the game).
    let cooldownEnded = false;
    for (const id in utilityCooldownRemaining) {
        if (utilityCooldownRemaining[id] > 0) {
            utilityCooldownRemaining[id] = Math.max(0, utilityCooldownRemaining[id] - dt * 1000);
            if (utilityCooldownRemaining[id] === 0) cooldownEnded = true;
        }
    }
    if (cooldownEnded) updateUtilityHUD();

    updateThrowables(dt);
    updateRockets(dt);
    updateExplosionRecords(dt);
    updateSmokeVolumes(dt);
    updateFireVolumes(dt);
    updateFlashTimer(dt);
    updateAdrenalineTimer(dt);
    updateGoldenAppleTimer(dt);
    updateWorldProps(dt);
    updateAmmoRefills(dt);
    updateJumpPads(dt);
    updateUtilityOverlays(dt);
    updateBuffHUD();
    syncAmbientUtilityLoops();

    _utilityHudAccum += dt;
    if (_utilityHudAccum >= 0.08) {
        _utilityHudAccum = 0;
        updateCooldownHUD();
    }
}

function updateGrenades(delta) {
    updateUtilities(delta);
}

/* ------------------------------------------------------------------------- */
/* Killstreak sound (kept for onPlayerKillStreak)                            */
/* ------------------------------------------------------------------------- */
function playKillstreakSound(tier = 1) {
    try {
        if (typeof audioCtx === 'undefined' || !audioCtx) return;
        const ctx = audioCtx;
        const notes = tier === 1 ? [261.63, 329.63, 392.00, 523.25] : [392.00, 523.25, 659.25, 783.99];
        notes.forEach((freq, idx) => {
            const t = ctx.currentTime + idx * 0.11;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = tier === 1 ? 'triangle' : 'sawtooth';
            osc.frequency.setValueAtTime(freq, t);
            gain.gain.setValueAtTime(0.35 * (gameSettings.volume ?? 1), t);
            gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
            osc.connect(gain); gain.connect(ctx.destination);
            osc.start(t); osc.stop(t + 0.45);
        });
    } catch (e) {}
}

/* ------------------------------------------------------------------------- */
/* Respawn / cleanup                                                         */
/* ------------------------------------------------------------------------- */
function clearUtilityOverlays() {
    setOverlayOpacity('flashbang-overlay', 0);
    setOverlayOpacity('smoke-overlay', 0);
    setOverlayOpacity('fire-overlay', 0);
    setOverlayOpacity('adrenaline-overlay', 0);
    setOverlayOpacity('golden-apple-overlay', 0);
    setOverlayOpacity('heal-flash', 0);
}

function resetUtilityRuntimeState() {
    isHoldingUtility = false;
    hideUtilityViewmodel();
    const u = uxAPI();
    try { if (u && typeof u.reset === 'function') u.reset(); } catch (e) {}

    stopTinnitus(0.1);
    uxHandleStop(smokeHissHandle, 0.05);
    uxHandleStop(fireCrackleHandle, 0.05);
    smokeHissHandle = null;
    fireCrackleHandle = null;
    if (typeof syncMolotovBurningAudio === 'function') syncMolotovBurningAudio(false);
    if (typeof UX !== 'undefined' && UX.audio && typeof UX.audio.stopAll === 'function') {
        try { UX.audio.stopAll(); } catch (e) {}
    }
    uxHandleDispose(adrenalineAuraHandle);
    uxHandleDispose(goldenAuraHandle);
    adrenalineAuraHandle = null;
    goldenAuraHandle = null;

    for (let i = activeGrenades.length - 1; i >= 0; i--) {
        const g = activeGrenades[i];
        uxHandleStop(g.trail, 0.05);
        if (g.led && g.mesh) { try { g.mesh.remove(g.led); } catch (e) {} }
        if (g.mesh) uxDisposeObject(g.mesh);
    }
    activeGrenades.length = 0;
    for (let i = activeRockets.length - 1; i >= 0; i--) {
        const r = activeRockets[i];
        uxHandleStop(r.trail, 0.05);
        uxHandleStop(r.flight, 0.05);
        if (r.mesh) uxDisposeObject(r.mesh);
    }
    activeRockets.length = 0;
    activeSmokes.length = 0;
    activeFires.length = 0;
    activeExplosions.length = 0;
    for (let i = activeWorldProps.length - 1; i >= 0; i--) {
        const wp = activeWorldProps[i];
        if (wp && wp.mesh) uxDisposeObject(wp.mesh);
    }
    activeWorldProps.length = 0;
    ammoRefillQueue.length = 0;
    for (let i = activeAmmoZones.length - 1; i >= 0; i--) {
        const z = activeAmmoZones[i];
        if (z.ringMesh) uxDisposeObject(z.ringMesh);
    }
    activeAmmoZones.length = 0;
    for (let i = activeJumpPads.length - 1; i >= 0; i--) {
        const p = activeJumpPads[i];
        if (p.mesh) uxDisposeObject(p.mesh);
        if (p.glowRing) uxDisposeObject(p.glowRing);
    }
    activeJumpPads.length = 0;

    playerFlashTimer = 0;
    playerFlashPeak = 0;
    adrenalineTimer = 0;
    goldenAppleTimer = 0;
    goldenAppleRegenActive = false;
    maxPlayerHealth = 100;
    healFlashTimer = 0;
    for (const id in utilityCooldownRemaining) utilityCooldownRemaining[id] = 0;

    hideUtilityViewmodel();
    utilityGunLower = 0;
    clearUtilityOverlays();
    updateUtilityHUD();
    updateBuffHUD();
}

/* ------------------------------------------------------------------------- */
/* Test hook (frozen contract §4)                                            */
/* ------------------------------------------------------------------------- */
function _utilTestBumpSim() {
    _utilityTestSimUntil = performance.now() + 8000;
}

function __utilState() {
    const u = uxAPI();
    let fxStat = null;
    if (u && typeof u.getStat === 'function') {
        try { fxStat = u.getStat(); } catch (e) { fxStat = null; }
    }
    return {
        counts: Object.assign({}, utilityCounts),
        activeId: activeUtilityId,
        grenades: activeGrenades.length,
        smokes: activeSmokes.length,
        fires: activeFires.length,
        rockets: activeRockets.length,
        explosions: activeExplosions.length,
        adrenaline: +adrenalineTimer.toFixed(2),
        gapple: +goldenAppleTimer.toFixed(2),
        flash: +playerFlashTimer.toFixed(2),
        health: Math.round(health * 10) / 10,
        maxHealth: maxPlayerHealth,
        fx: fxStat
    };
}

function __utilUse(id) {
    _utilTestBumpSim();
    const ok = useUtility(id, { ignoreCooldown: true, force: true });
    return !!ok;
}

function __utilDetonate(id, dist) {
    _utilTestBumpSim();
    const d = (typeof dist === 'number' && isFinite(dist)) ? dist : 6;
    const camPos = camera.getWorldPosition(_uV1);
    const forward = _uV2.set(0, 0, -1).applyQuaternion(camera.getWorldQuaternion(_uQuat));
    const pos = new THREE.Vector3(
        camPos.x + forward.x * d,
        0,
        camPos.z + forward.z * d
    );
    pos.y = utilityFloorY(pos.x, pos.z, camPos.y) + 0.15;
    switch (id) {
        case 'grenade': detonateGrenade(pos); break;
        case 'smoke': detonateSmoke(pos); break;
        case 'molotov': detonateMolotov(pos); break;
        case 'flashbang': detonateFlashbang(pos); break;
        case 'rpg': detonateRpg(pos, { armed: d >= (UTILITIES.rpg.armDistance || 3.0) }); break;
        default: __utilUse(id); break;
    }
    return { ok: true, id: id, pos: [+pos.x.toFixed(2), +pos.y.toFixed(2), +pos.z.toFixed(2)] };
}

function __utilSetHealth(hp) {
    const value = Number(hp);
    if (!isFinite(value)) return health;
    health = Math.max(0, Math.min(maxPlayerHealth, value));
    updateHealthHUD();
    return health;
}

function __utilBotPositions() {
    const out = [];
    for (let i = 0; i < bots.length; i++) {
        const bot = bots[i];
        if (!bot || !bot.mesh) continue;
        if (bot.state === 'RAGDOLL') continue;
        if (!bot.isRemote && !bot.brMode && !botsEnabled) continue;
        out.push([+bot.mesh.position.x.toFixed(2), +bot.mesh.position.y.toFixed(2), +bot.mesh.position.z.toFixed(2)]);
    }
    return out;
}

function __utilKillAllBots() {
    for (let i = 0; i < bots.length; i++) {
        const bot = bots[i];
        if (!bot || bot.state === 'RAGDOLL') continue;
        try { bot.takeDamage(9999, false, null, 'torso', null, false, 'FRAG'); } catch (e) {}
    }
    return bots.length;
}

function __utilHudSnapshot() {
    const dock = hudEl('utility-dock');
    return {
        dockCount: dock ? dock.querySelectorAll('.utility-slot').length : 0,
        activeId: activeUtilityId,
        counts: Object.assign({}, utilityCounts),
        buffs: { adrenaline: +adrenalineTimer.toFixed(2), gapple: +goldenAppleTimer.toFixed(2) },
        hp: Math.round(health * 10) / 10,
        maxHp: maxPlayerHealth
    };
}

window.__utilTest = {
    state: __utilState,
    use: __utilUse,
    detonate: __utilDetonate,
    setHealth: __utilSetHealth,
    restock: function restock() { _utilTestBumpSim(); restockAllUtilities(); return Object.assign({}, utilityCounts); },
    botPositions: __utilBotPositions,
    killAllBots: __utilKillAllBots,
    hudSnapshot: __utilHudSnapshot
};


function getMaxClip() { return getMaxClipFor(currentWeaponKey); }

function updateAmmoHUD() {
    const clipEl = document.getElementById('ammo-clip');
    const resEl = document.getElementById('ammo-reserve');
    if (isHoldingUtility) {
        const u = UTILITIES[activeUtilityId];
        const count = utilityCounts[activeUtilityId] || 0;
        if (clipEl) {
            clipEl.innerText = count;
            clipEl.classList.remove('ammo-reloading');
            clipEl.classList.toggle('ammo-low', count <= 0);
        }
        if (resEl) resEl.innerText = u ? `MAX ${u.maxCount}` : '--';
        return;
    }
    if (currentWeapon && currentWeapon.type === 'MELEE') {
        if (clipEl) { clipEl.innerText = '--'; clipEl.classList.remove('ammo-low', 'ammo-reloading'); }
        if (resEl) resEl.innerText = '--';
        return;
    }
    if (clipEl && (!isReloading || shellReload.active)) {
        clipEl.innerText = ammoClip;
        clipEl.classList.remove('ammo-reloading');
        clipEl.classList.toggle('ammo-low', ammoClip <= Math.max(1, Math.floor(getMaxClip() * 0.25)));
    }
    if (resEl) resEl.innerText = ammoReserve;
}

function updateFiremodeHUD() {
    const displayMode = getResolvedDisplayFireMode();
    const fmEl = document.getElementById('firemode-hud');
    if (fmEl) {
        fmEl.innerText = displayMode;
    }
    const strip = document.getElementById('firemode-strip');
    if (strip) {
        const modes = (currentWeapon && currentWeapon.type === 'MELEE')
            ? ['MELEE']
            : ((currentWeapon && Array.isArray(currentWeapon.availableModes) && currentWeapon.availableModes.length > 0)
                ? currentWeapon.availableModes
                : [FireMode.AUTO]);
        strip.innerHTML = '';
        modes.forEach(m => {
            const pill = document.createElement('span');
            pill.className = 'fm-pill' + (m === displayMode ? ' active' : '');
            pill.dataset.mode = m;
            pill.innerText = m;
            strip.appendChild(pill);
        });
    }
    if (typeof window !== 'undefined' && window.UIBridge && typeof window.UIBridge.syncWeaponState === 'function') {
        window.UIBridge.syncWeaponState();
    }
}

function cycleFireMode() {
    if (!currentWeapon || currentWeapon.type === 'MELEE') return;
    const modes = (Array.isArray(currentWeapon.availableModes) && currentWeapon.availableModes.length > 0)
        ? currentWeapon.availableModes
        : [FireMode.AUTO];
    if (modes.length <= 1) return;
    currentFireModeIndex = (currentFireModeIndex + 1) % modes.length;
    currentFireMode = modes[currentFireModeIndex];
    if (spawnedSlots[activeSlot] && spawnedSlots[activeSlot].key === currentWeaponKey) {
        spawnedSlots[activeSlot].fireModeIndex = currentFireModeIndex;
    }
    burstShotsRemaining = 0;
    recoilRotSpring.shove(new THREE.Vector3(0.12, 0.1, -0.55));
    playMechanicalClick(980);
    updateFiremodeHUD();
}

/* ============================================================================
   WEAPON INSPECT (F): a procedural hold-and-turn animation layered on the normal weapon pose.
   Any action (fire, aim, reload, sprint, slide, switch, melee, grenade, death) cancels it.
   ============================================================================ */
const inspectEase = (x) => x * x * (3 - 2 * x);

function canInspect() {
    return !!currentWeapon && !isDead && !isReloading && !isADS && !isSprinting && !isSliding && !isVaulting
        && !isBoltCycling && !meleeState.active && !window.isMouseDown;
}

function startInspect() {
    if (isUtilityViewmodelBusy()) return; // utility animation owns the first-person hands
    if (!controls.isLocked || !canInspect()) return;
    if (inspectState.active) {
        if (currentWeaponKey === 'karambit' && inspectState.karambit && inspectState.t >= 0.30) {
            inspectState.t = 0.04; inspectState.weight = 1; inspectState.clicked = false;
            playMechanicalClick(540);
        }
        return;
    }
    inspectState.active = true; inspectState.t = 0; inspectState.weight = 1; inspectState.clicked = false;
    inspectState.melee = currentWeapon.type === 'MELEE';
    inspectState.karambit = (currentWeaponKey === 'karambit');
    playMechanicalClick(540);
}

function cancelInspect(hard) {
    inspectState.active = false;
    if (hard) inspectState.weight = 0;
}

function updateInspect(delta) {
    inspectOffset.pos.set(0, 0, 0); inspectOffset.rot.set(0, 0, 0);
    const kind = inspectState.melee ? (inspectState.karambit ? 'karambit' : 'melee') : 'gun';
    if (inspectState.active) {
        if (!canInspect()) cancelInspect(false);
        else {
            inspectState.t += delta / INSPECT_DURATION[kind];
            const clickAt = inspectState.karambit ? 0.57 : 0.4;
            if (!inspectState.clicked && inspectState.t > clickAt) {
                inspectState.clicked = true;
                playMechanicalClick(inspectState.karambit ? 860 : 700);
            }
            if (inspectState.t >= 1) cancelInspect(true);
        }
    }
    if (!inspectState.active) inspectState.weight = Math.max(0, inspectState.weight - delta * 7); // quick ease-out when interrupted
    if (inspectState.weight > 0) {
        const frames = INSPECT_FRAMES[kind], u = Math.min(inspectState.t, 1);
        let i = 0; while (i < frames.length - 2 && u > frames[i + 1][0]) i++;
        const a = frames[i], b = frames[i + 1];
        const k = inspectEase(THREE.MathUtils.clamp((u - a[0]) / (b[0] - a[0]), 0, 1));
        const f = (n) => (a[n] + (b[n] - a[n]) * k) * inspectState.weight;
        inspectOffset.pos.set(f(1), f(2), f(3)); inspectOffset.rot.set(f(4), f(5), f(6));
    }
    if (customGunMesh && customGunMesh.userData && customGunMesh.userData.isKarambit && typeof updateMeleePose === 'function') {
        updateMeleePose();
    }
}

function triggerAutoReload() { if (ammoClip <= 0 && ammoReserve > 0 && !isReloading) startReload(); }

let _lastCrosshairOffset = -1;
function updateCrosshairVisuals() {
    const top = hudEl('ch-top'); const bottom = hudEl('ch-bottom');
    const left = hudEl('ch-left'); const right = hudEl('ch-right');
    const sniperHipOffset = (currentWeapon && currentWeapon.isHeavySniper && !isADS) ? 40 : 0;
    const bloomPx = Math.max(0, crosshairSpread * 1.70 + crosshairBloomSpring.position * 2);
    const offset = Number((14 + sniperHipOffset + bloomPx).toFixed(2));
    if (offset === _lastCrosshairOffset) return;
    _lastCrosshairOffset = offset;
    if (top) top.style.transform = `translate3d(0, -${offset}px, 0)`;
    if (bottom) bottom.style.transform = `translate3d(0, ${offset}px, 0)`;
    if (left) left.style.transform = `translate3d(-${offset}px, 0, 0)`;
    if (right) right.style.transform = `translate3d(${offset}px, 0, 0)`;
}

const MAX_LASER_BEAMS = 24;
const _laserPool = [];
let _laserGeom = null;
let _laserIndex = 0;
const _laserMid = new THREE.Vector3();

function createLaserBeam(from, to, colorHex = 0x38bdf8) {
    if (!from || !to) return;
    if (!Number.isFinite(from.x) || !Number.isFinite(from.y) || !Number.isFinite(from.z) ||
        !Number.isFinite(to.x) || !Number.isFinite(to.y) || !Number.isFinite(to.z)) return;
    const distance = from.distanceTo(to);
    if (!Number.isFinite(distance) || distance < 0.01 || distance > 2000) return;
    if (!_laserGeom) {
        _laserGeom = new THREE.CylinderGeometry(0.02, 0.02, 1, 6);
        _laserGeom.rotateX(Math.PI / 2);
        for (let i = 0; i < MAX_LASER_BEAMS; i++) {
            const mat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
            const mesh = new THREE.Mesh(_laserGeom, mat);
            mesh.visible = false;
            mesh.frustumCulled = false;
            scene.add(mesh);
            _laserPool.push({ mesh, mat, active: false, ttl: 0 });
        }
    }
    const slot = _laserPool[_laserIndex];
    _laserIndex = (_laserIndex + 1) % MAX_LASER_BEAMS;
    slot.mat.color.setHex(colorHex);
    slot.mesh.position.copy(from).add(to).multiplyScalar(0.5);
    slot.mesh.lookAt(to);
    slot.mesh.scale.set(1, 1, distance);
    slot.mesh.visible = true;
    slot.active = true;
    slot.ttl = 0.055;
}

function getTracerAssets(colorHex) {
    if (!_tracerGeo) {
        const trail = new THREE.CylinderGeometry(0.014, 0.014, 1, 6, 1, true); trail.rotateX(Math.PI / 2); trail.translate(0, 0, -0.5);
        const head = new THREE.CylinderGeometry(0.022, 0.022, 1, 8); head.rotateX(Math.PI / 2); head.translate(0, 0, -0.5);
        _tracerGeo = { trail, head };
        _tracerHeadMat = new THREE.MeshBasicMaterial({ color: 0xfff1b8 });
    }
    if (!_tracerTrailMats[colorHex]) {
        _tracerTrailMats[colorHex] = new THREE.ShaderMaterial({
            uniforms: { color: { value: new THREE.Color(colorHex) } },
            vertexShader: 'varying float vA; void main() { vA = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
            fragmentShader: 'uniform vec3 color; varying float vA; void main() { float a = pow(clamp(vA, 0.0, 1.0), 2.0); gl_FragColor = vec4(color * (0.7 + a), a); }',
            transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide
        });
    }
    return { geo: _tracerGeo, headMat: _tracerHeadMat, trailMat: _tracerTrailMats[colorHex] };
}

function getMuzzleWorldPos() {
    const out = new THREE.Vector3();
    camera.updateMatrixWorld(true);
    gunGroup.updateMatrixWorld(true);
    if (customGunMesh) {
        const mf = customGunMesh.getObjectByName('muzzleFlash');
        if (mf) {
            return mf.getWorldPosition(out);
        }
        const ud = customGunMesh.userData;
        if (ud && ud.muzzleZ != null) {
            return customGunMesh.localToWorld(out.set(ud.muzzleX ?? 0, ud.muzzleY ?? 0.02, ud.muzzleZ));
        }
    }
    return gunGroup.getWorldPosition(out);
}

function showHitmarker(isHeadshot = false, isKill = false) {
    if (isKill && typeof playKillConfirmSound === 'function') playKillConfirmSound(isHeadshot);
    if (window.UIBridge && window.UIBridge.emit) window.UIBridge.emit('hitmarker', { isHeadshot: !!isHeadshot, isKill: !!isKill });
    const hm = document.getElementById('hitmarker');
    if (!hm) return;
    if (_hmTimeout) clearTimeout(_hmTimeout);
    if (_hmScaleTimeout) clearTimeout(_hmScaleTimeout);

    // Colour states: body = white, headshot (incl. headshot kill) = amber, other kill = crimson
    hm.classList.toggle('hm-headshot', isHeadshot);
    hm.classList.toggle('hm-kill', isKill && !isHeadshot);
    hm.style.opacity = '1';

    const pop = isHeadshot || isKill;
    if (pop) {
        const s0 = (isHeadshot && isKill) ? 1.3 : 1.2;
        hm.style.transform = `translate3d(0, 0, 0) scale3d(${s0}, ${s0}, 1)`;
        _hmScaleTimeout = setTimeout(() => {
            hm.style.transform = 'translate3d(0, 0, 0) scale3d(1, 1, 1)';
        }, 55);
    } else {
        hm.style.transform = 'translate3d(0, 0, 0) scale3d(1, 1, 1)';
    }

    const duration = pop ? 140 : 100;
    _hmTimeout = setTimeout(() => {
        hm.style.opacity = '0';
        hm.style.transform = 'translate3d(0, 0, 0) scale3d(1, 1, 1)';
    }, duration);
}

function triggerXPFeed({ isHeadshot = false } = {}) {
    const container = document.getElementById('xp-feed');
    if (!container) return;

    const pushRow = (text, cls) => {
        const row = document.createElement('div');
        row.className = `xp-entry ${cls}`;
        row.innerText = text;
        container.appendChild(row);
        setTimeout(() => row.remove(), 1200);
    };

    pushRow('+ 100 ENEMY KILLED', 'xp-kill');
    if (isHeadshot) {
        pushRow('+ 25 HEADSHOT BONUS', 'xp-bonus');
    }
}

function showKillNotification(txt) {
    const isHS = typeof txt === 'string' && txt.includes('HEADSHOT');
    triggerXPFeed({ isHeadshot: isHS });
}

let _activeDamagePopup = null;
function showDamagePopup(amt, worldPos, isHeadshot = false) {
    const screenPos = worldPos.clone().project(camera);
    if (screenPos.z > 1) return;
    const x = (screenPos.x * 0.5 + 0.5) * window.innerWidth;
    const y = (-(screenPos.y * 0.5) + 0.5) * window.innerHeight;
    const now = performance.now();
    // Coalesce same-frame / 35ms shotgun pellet popups within ~48px into one summed number
    if (_activeDamagePopup && (now - _activeDamagePopup.ts) < 35 &&
        Math.abs(_activeDamagePopup.x - x) < 48 && Math.abs(_activeDamagePopup.y - y) < 48 &&
        _activeDamagePopup.el && _activeDamagePopup.el.isConnected) {
        _activeDamagePopup.sum += amt;
        _activeDamagePopup.hs = _activeDamagePopup.hs || isHeadshot;
        _activeDamagePopup.el.textContent = `-${_activeDamagePopup.sum}`;
        if (_activeDamagePopup.hs) _activeDamagePopup.el.className = 'damage-popup damage-popup--crit';
        return;
    }
    const container = hudEl('popups-container');
    if (!container) return;
    const popup = document.createElement('div');
    popup.className = isHeadshot ? 'damage-popup damage-popup--crit' : 'damage-popup';
    popup.textContent = `-${amt}`;
    popup.style.left = `${x}px`; popup.style.top = `${y}px`;
    container.appendChild(popup);
    _activeDamagePopup = { el: popup, sum: amt, hs: isHeadshot, x, y, ts: now };
    setTimeout(() => {
        if (_activeDamagePopup && _activeDamagePopup.el === popup) _activeDamagePopup = null;
        popup.remove();
    }, 620);
}

function startBoltActionSequence(shouldEject = true) {
    pendingBoltCycle = false;
    isBoltCycling = true;
    boltCycleTimer = 0;
    wasRMBHeldDuringBolt = isADS;

    // Briefly exit sniper scope overlay so the player can see the physical bolt-action animation
    const isAug3xScope = ((currentWeaponKey === 'aug' || currentWeaponKey === 'g36') && (currentLoadout.scope === 'iron' || !currentLoadout.scope));
    const isSniperOverlay = ATTACHMENTS.scope[currentLoadout.scope]?.useSniperOverlay || isAug3xScope;
    if (isADS && isSniperOverlay) {
        isADS = false;
        const scopeEl = document.getElementById('sniper-scope');
        if (scopeEl) {
            scopeEl.style.opacity = '0';
            scopeEl.classList.remove('scope-aug');
        }
        gunGroup.visible = true;
    }

    const cycleDur = getBoltCycleDuration();
    const scale = cycleDur / BOLT_CYCLE_DURATION;

    if (ammoClip <= 0) {
        setTimeout(() => triggerAutoReload(), Math.round(980 * scale));
    }

    const isDsr = currentWeaponKey === 'dsr1' || currentWeaponKey === 'dsr' || currentWeaponKey === 'dsr-1' || currentWeaponKey === 'dsr_1';
    const isSmoothBolt = isDsr || currentWeaponKey === 'trg42' || currentWeaponKey === 'm200';
    // Mechanical spring impulses synchronized with bolt pull & bolt lock
    setTimeout(() => {
        if (!isBoltCycling) return;
        if (isDsr) {
            recoilPosSpring.shove(new THREE.Vector3(-0.008, -0.006, 0.04));
            recoilRotSpring.shove(new THREE.Vector3(0.04, -0.05, -0.12));
        } else if (isSmoothBolt) {
            recoilPosSpring.shove(new THREE.Vector3(-0.012, -0.010, 0.08));
            recoilRotSpring.shove(new THREE.Vector3(0.08, -0.10, -0.35));
        } else {
            recoilPosSpring.shove(new THREE.Vector3(-0.04, -0.05, 0.28));
            recoilRotSpring.shove(new THREE.Vector3(0.35, -0.25, -1.35));
        }
        if (shouldEject) ejectShell();
        const profile = (typeof currentWeapon !== 'undefined' && currentWeapon && currentWeapon.soundProfile) ? currentWeapon.soundProfile : (typeof currentWeaponKey !== 'undefined' ? currentWeaponKey : 'AWP');
        if (typeof playBoltBackSound === 'function') playBoltBackSound(profile);
        playMechanicalClick(620);
    }, Math.round(240 * scale));

    setTimeout(() => {
        if (!isBoltCycling) return;
        if (isDsr) {
            recoilPosSpring.shove(new THREE.Vector3(0.006, 0.008, -0.035));
            recoilRotSpring.shove(new THREE.Vector3(-0.03, 0.04, 0.10));
        } else if (isSmoothBolt) {
            recoilPosSpring.shove(new THREE.Vector3(0.010, 0.012, -0.07));
            recoilRotSpring.shove(new THREE.Vector3(-0.07, 0.08, 0.30));
        } else {
            recoilPosSpring.shove(new THREE.Vector3(0.03, 0.06, -0.24));
            recoilRotSpring.shove(new THREE.Vector3(-0.30, 0.20, 1.15));
        }
        const profile = (typeof currentWeapon !== 'undefined' && currentWeapon && currentWeapon.soundProfile) ? currentWeapon.soundProfile : (typeof currentWeaponKey !== 'undefined' ? currentWeaponKey : 'AWP');
        if (typeof playBoltForwardSound === 'function') playBoltForwardSound(profile);
        playMechanicalClick(890);
    }, Math.round(620 * scale));
}

function updateHealthHUD() {}

function restockAllUtilities() {
    for (const id in UTILITIES) {
        utilityCounts[id] = 0;
    }
    if (typeof GunGame !== 'undefined' && GunGame && GunGame.enabled && GunGame.active) {
        grenadeCount = 0;
        updateGrenadeHUD();
        updateUtilityHUD();
        return;
    }
    if (selectedGrenadeKey && UTILITIES[selectedGrenadeKey]) {
        utilityCounts[selectedGrenadeKey] = UTILITIES[selectedGrenadeKey].maxCount;
    }
    if (selectedEquipmentKey && UTILITIES[selectedEquipmentKey]) {
        utilityCounts[selectedEquipmentKey] = UTILITIES[selectedEquipmentKey].maxCount;
    }
    activeUtilityId = selectedGrenadeKey || 'grenade';
    grenadeCount = utilityCounts[selectedGrenadeKey] || 0;
    updateGrenadeHUD();
    updateUtilityHUD();
}

function updateKillstreakHUD() {}

function triggerKillstreakBanner(streak, text) {
    const banner = document.getElementById('killstreak-banner');
    const title = document.getElementById('ks-title');
    const sub = document.getElementById('ks-sub');
    if (!banner || !title || !sub) return;
    title.innerText = `${streak} KILLSTREAK!`;
    sub.innerText = text;
    banner.classList.remove('hidden');
    clearTimeout(banner._ksTimer);
    banner._ksTimer = setTimeout(() => {
        banner.classList.add('hidden');
    }, 2200);
}

function onPlayerKillStreak(isHeadshot = false) {
    playerKillStreak++;
    updateKillstreakHUD();

    // 1st regen: at 5 killstreak
    if (playerKillStreak >= 5 && utilityRegenTimes === 0) {
        utilityRegenTimes = 1;
        restockAllUtilities();
        triggerKillstreakBanner(5, "ALL UTILITIES REPLENISHED (1/2)");
        playKillstreakSound(1);
    }
    // 2nd regen: costs 10 killstreak. Doesn't regen for the third time!
    else if (playerKillStreak >= 10 && utilityRegenTimes === 1) {
        utilityRegenTimes = 2;
        restockAllUtilities();
        triggerKillstreakBanner(10, "ALL UTILITIES REPLENISHED (2/2 - FINAL)");
        playKillstreakSound(2);
    }
}

function updateMatchStatusHUD() {
    if (typeof GunGame !== 'undefined' && GunGame) GunGame.syncBodyClass();
    if (!(typeof GunGame !== 'undefined' && GunGame && GunGame.enabled)) {
        checkTDMMatchEnd();
    }
}
window.updateMatchStatusHUD = updateMatchStatusHUD;

let tdmMatchEnded = false;

/* ============================================================================
   POST-MATCH 30s FINAL SCOREBOARD & 3-CHOICE NEXT MAP + MODE VOTING SYSTEM
   ============================================================================ */
const POST_MATCH_DURATION_SEC = 30;
const POST_MATCH_VOTED_DURATION_SEC = 10;
const POST_MATCH_VOTE_MAPS = ['city_1', 'arena', 'resoforge', 'warface', 'kitchen', 'residence'];
const POST_MATCH_MODE_META = {
    STANDARD: { mode: 'STANDARD', label: 'TEAM DEATHMATCH', short: 'TDM', css: 'standard' },
    GUN_GAME: { mode: 'GUN_GAME', label: 'GUN GAME', short: 'GUN GAME', css: 'gun_game' },
    BATTLE_ROYALE: { mode: 'BATTLE_ROYALE', label: 'BATTLE ROYALE', short: 'BR', css: 'battle_royale' }
};

function escapePmHtml(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, c => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    })[c]);
}

function shufflePmArray(arr) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = out[i]; out[i] = out[j]; out[j] = tmp;
    }
    return out;
}

function buildPostMatchChoiceDescriptor(mapKey, modeKey) {
    const mode = POST_MATCH_MODE_META[modeKey] ? modeKey : 'STANDARD';
    let safeMap = mapKey;
    if (mode === 'BATTLE_ROYALE') {
        safeMap = 'citymap';
    } else if (!TACTICAL_MAPS[safeMap] || !TACTICAL_MAPS[safeMap].standardAllowed || safeMap === 'citymap') {
        safeMap = 'city_1';
    }
    const cfg = TACTICAL_MAPS[safeMap] || TACTICAL_MAPS.city_1 || {};
    const mMeta = POST_MATCH_MODE_META[mode];
    return {
        map: safeMap,
        mode: mode,
        mapName: cfg.name || safeMap.toUpperCase(),
        mapTag: cfg.tag || (mode === 'BATTLE_ROYALE' ? 'VOXEL METROPOLIS' : 'TACTICAL ARENA'),
        image: cfg.image || `map_previews/${safeMap}.jpg`,
        modeLabel: mMeta.label,
        modeShort: mMeta.short,
        modeCss: mMeta.css
    };
}

function generatePostMatchVoteChoices(curMap, curMode) {
    const normMode = POST_MATCH_MODE_META[curMode] ? curMode : 'STANDARD';
    const others = shufflePmArray(POST_MATCH_VOTE_MAPS.filter(m => m !== curMap));
    const fallbackAll = shufflePmArray(POST_MATCH_VOTE_MAPS);
    const pickMap = (idx, avoidSet) => {
        const pool = [...others, ...fallbackAll];
        for (const m of pool) {
            if (!avoidSet.has(m)) {
                avoidSet.add(m);
                return m;
            }
        }
        return pool[idx % pool.length] || 'city_1';
    };

    const usedMaps = new Set();
    const rawPicks = [];
    if (normMode === 'BATTLE_ROYALE') {
        rawPicks.push({ map: pickMap(0, usedMaps), mode: 'STANDARD' });
        rawPicks.push({ map: pickMap(1, usedMaps), mode: 'GUN_GAME' });
        rawPicks.push({ map: 'citymap', mode: 'BATTLE_ROYALE' });
    } else if (normMode === 'GUN_GAME') {
        rawPicks.push({ map: pickMap(0, usedMaps), mode: 'STANDARD' });
        rawPicks.push({ map: pickMap(1, usedMaps), mode: 'GUN_GAME' });
        rawPicks.push({ map: 'citymap', mode: 'BATTLE_ROYALE' });
    } else {
        rawPicks.push({ map: pickMap(0, usedMaps), mode: 'STANDARD' });
        rawPicks.push({ map: pickMap(1, usedMaps), mode: 'GUN_GAME' });
        rawPicks.push({ map: 'citymap', mode: 'BATTLE_ROYALE' });
    }

    // Ensure 3 distinct (map, mode) combinations and avoid repeating current combo if possible
    const shuffled = shufflePmArray(rawPicks);
    return shuffled.slice(0, 3).map(p => buildPostMatchChoiceDescriptor(p.map, p.mode));
}

function collectMatchScoreboardRows(mode, serverRows = null) {
    const normMode = POST_MATCH_MODE_META[mode] ? mode : 'STANDARD';
    const mpActive = Boolean(window.MP && window.MP.active);
    const myName = (mpActive && window.MP.myName) ? window.MP.myName : 'PHANTOM-1';
    const myId = (mpActive && window.MP.myId) ? String(window.MP.myId) : null;
    const rows = [];

    if (Array.isArray(serverRows) && serverRows.length > 0 && mpActive) {
        serverRows.forEach(r => {
            const k = Number(r.kills) || 0;
            const d = Number(r.deaths) || 0;
            const sc = Number(r.score) || (k * 100);
            const isMe = myId ? (String(r.id) === myId) : (r.name === myName);
            rows.push({
                name: r.name || 'OPERATOR',
                faction: r.faction || (normMode === 'GUN_GAME' ? `TIER ${Math.min(32, k + 1)}` : (normMode === 'BATTLE_ROYALE' ? 'SURVIVOR' : 'FFA')),
                factionCss: r.factionCss || (normMode === 'GUN_GAME' ? 'ffa' : (normMode === 'BATTLE_ROYALE' ? 'br' : (isMe ? 'phantoms' : 'ghosts'))),
                kills: k,
                deaths: d,
                kd: (k / Math.max(1, d)).toFixed(2),
                score: sc,
                tier: Number(r.tier) || k,
                placement: Number(r.placement) || 0,
                isMe
            });
        });
    } else if (normMode === 'BATTLE_ROYALE' && window.BR) {
        const br = window.BR;
        const myKills = Number(br.playerKills) || 0;
        const myDeaths = isDead ? 1 : 0;
        const myPlace = br.placement || (isDead ? br.totalPlayers : 1);
        const myScore = Math.round((br.damageDealt || 0) + myKills * 150 + Math.max(0, 21 - myPlace) * 25);
        rows.push({
            name: myName,
            faction: myPlace === 1 && !isDead ? 'CHAMPION' : `#${myPlace}`,
            factionCss: myPlace === 1 && !isDead ? 'br' : 'dead',
            kills: myKills,
            deaths: myDeaths,
            kd: `${Math.round(br.damageDealt || 0)} DMG`,
            score: myScore,
            placement: myPlace,
            isMe: true
        });
        if (mpActive && window.MP.remotes) {
            window.MP.remotes.forEach(rp => {
                if (!rp) return;
                const alive = rp.state !== 'RAGDOLL' && rp.health > 0;
                const k = rp.kills || 0;
                const d = rp.deaths || 0;
                rows.push({
                    name: rp.name || 'SURVIVOR',
                    faction: alive ? 'ALIVE' : 'ELIM',
                    factionCss: alive ? 'br' : 'dead',
                    kills: k,
                    deaths: d,
                    kd: (k / Math.max(1, d)).toFixed(2),
                    score: rp.score || k * 150,
                    placement: alive ? 2 : 99,
                    isMe: false
                });
            });
        }
        const brBotsList = (br.bots && Array.isArray(br.bots.list)) ? br.bots.list : [];
        brBotsList.forEach(b => {
            if (!b) return;
            const bd = b.brData || {};
            const dead = Boolean(bd.dead || b.state === 'RAGDOLL');
            const bk = Number(bd.kills || b.kills || 0);
            const bdth = dead ? 1 : 0;
            rows.push({
                name: b.name || 'SURVIVOR',
                faction: dead ? 'ELIM' : 'ALIVE',
                factionCss: dead ? 'dead' : 'br',
                kills: bk,
                deaths: bdth,
                kd: (bk / Math.max(1, bdth)).toFixed(2),
                score: bk * 150 + (dead ? 0 : 300),
                placement: dead ? 99 : 2,
                isMe: false
            });
        });
    } else {
        const isGG = (normMode === 'GUN_GAME');
        const ggObj = (typeof GunGame !== 'undefined' && GunGame) ? GunGame : null;
        const myTierVal = isGG && ggObj ? Math.min(ggObj.maxTier, (ggObj.tier || 0) + 1) : 0;
        const myFaction = isGG ? `TIER ${myTierVal}` : (mpActive ? 'FFA' : 'PHANTOMS');
        const myCss = isGG ? 'ffa' : 'phantoms';
        rows.push({
            name: myName,
            faction: myFaction,
            factionCss: myCss,
            kills: killCount || 0,
            deaths: deathCount || 0,
            kd: ((killCount || 0) / Math.max(1, deathCount || 0)).toFixed(2),
            score: isGG ? myTierVal : (playerScore || 0),
            tier: myTierVal,
            isMe: true
        });
        if (mpActive && window.MP.remotes) {
            window.MP.remotes.forEach(rp => {
                if (!rp) return;
                const rk = rp.kills || 0;
                const rd = rp.deaths || 0;
                const rTier = isGG && ggObj ? Math.min(ggObj.maxTier, rk + 1) : 0;
                rows.push({
                    name: rp.name || 'OPERATOR',
                    faction: isGG ? `TIER ${rTier}` : 'FFA',
                    factionCss: isGG ? 'ffa' : 'ghosts',
                    kills: rk,
                    deaths: rd,
                    kd: (rk / Math.max(1, rd)).toFixed(2),
                    score: isGG ? rTier : (rp.score || rk * 100),
                    tier: rTier,
                    isMe: false
                });
            });
        } else if (Array.isArray(bots)) {
            bots.forEach(b => {
                if (!b || b.isRemote || b.brMode) return;
                const bk = b.kills || 0;
                const bdth = b.deaths || 0;
                const bTier = isGG && ggObj ? Math.min(ggObj.maxTier, (b.ggTier || 0) + 1) : 0;
                rows.push({
                    name: b.name || 'GHOST',
                    faction: isGG ? `TIER ${bTier}` : 'GHOSTS',
                    factionCss: isGG ? 'ffa' : 'ghosts',
                    kills: bk,
                    deaths: bdth,
                    kd: (bk / Math.max(1, bdth)).toFixed(2),
                    score: isGG ? bTier : (b.score || 0),
                    tier: bTier,
                    isMe: false
                });
            });
        }
    }

    rows.sort((a, b) => {
        if (normMode === 'BATTLE_ROYALE') {
            return (a.placement || 99) - (b.placement || 99) || b.kills - a.kills || b.score - a.score;
        }
        if (normMode === 'GUN_GAME') {
            return (b.tier || 0) - (a.tier || 0) || b.kills - a.kills || a.deaths - b.deaths;
        }
        return b.score - a.score || b.kills - a.kills || a.deaths - b.deaths;
    });
    if (rows.length > 0) rows[0].isMvp = true;
    return rows;
}

const PostMatch = {
    active: false,
    launching: false,
    mode: 'STANDARD',
    choices: [],
    votes: [0, 0, 0],
    myVote: -1,
    durationSec: POST_MATCH_DURATION_SEC,
    endsAt: 0,
    voteShortened: false,
    timerId: null,
    serverFallbackId: null,
    isServerDriven: false,
    eventsBound: false,
    lastPayload: null,

    bindEvents() {
        if (this.eventsBound) return;
        this.eventsBound = true;
        const skipBtn = document.getElementById('btn-pm-skip');
        if (skipBtn) {
            skipBtn.addEventListener('click', () => {
                if (!this.active || this.launching || this.isServerDriven) return;
                if (typeof playUIClick === 'function') { try { playUIClick(); } catch (e) {} }
                this.launchWinningChoice();
            });
        }
        const menuBtn = document.getElementById('btn-pm-menu');
        if (menuBtn) {
            menuBtn.addEventListener('click', () => {
                if (typeof playUIClick === 'function') { try { playUIClick(); } catch (e) {} }
                this.quitToMenu();
            });
        }
        const spectateBtn = document.getElementById('btn-pm-spectate');
        if (spectateBtn) {
            spectateBtn.addEventListener('click', () => {
                if (!this.active || this.launching) return;
                if (typeof playUIClick === 'function') { try { playUIClick(); } catch (e) {} }
                this.closeForExternalLaunch();
                if (window.BR && typeof window.BR.enterSpectatorMode === 'function') {
                    window.BR.enterSpectatorMode();
                }
            });
        }
    },

    triggerMatchEnd(payload = {}) {
        const mode = POST_MATCH_MODE_META[payload.mode] ? payload.mode : 'STANDARD';
        const fullPayload = Object.assign({}, payload, {
            mode,
            map: payload.map || currentMapKey || 'city_1',
            durationSec: payload.durationSec || POST_MATCH_DURATION_SEC,
            choices: Array.isArray(payload.choices) && payload.choices.length === 3
                ? payload.choices.map(c => buildPostMatchChoiceDescriptor(c.map, c.mode))
                : generatePostMatchVoteChoices(currentMapKey, mode),
            serverScoreboard: collectMatchScoreboardRows(mode)
        });
        this.lastPayload = fullPayload;

        if (window.MP && window.MP.active && window.MP.signallingSocket && window.MP.signallingSocket.connected && !payload.fromServer) {
            if (typeof window.MP.reportMatchEnd === 'function') {
                window.MP.reportMatchEnd(fullPayload);
            }
            if (this.serverFallbackId) clearTimeout(this.serverFallbackId);
            this.serverFallbackId = setTimeout(() => {
                this.serverFallbackId = null;
                if (!this.active) this.open(fullPayload);
            }, 650);
            return;
        }
        this.open(fullPayload);
    },

    openFromServer(data = {}) {
        if (this.serverFallbackId) {
            clearTimeout(this.serverFallbackId);
            this.serverFallbackId = null;
        }
        const summary = Object.assign({}, this.lastPayload || {}, data, { fromServer: true });
        this.open(summary);
    },

    open(payload = {}) {
        if (this.active && !payload.fromServer) return;
        this.bindEvents();
        this.clearTimers();

        this.active = true;
        this.launching = false;
        this.voteShortened = Boolean(payload.voteShortened);
        this.mode = POST_MATCH_MODE_META[payload.mode] ? payload.mode : 'STANDARD';
        this.isServerDriven = Boolean(payload.fromServer);
        this.durationSec = Math.max(5, Number(payload.durationSec) || POST_MATCH_DURATION_SEC);
        this.endsAt = Number(payload.endsAt) > Date.now()
            ? Number(payload.endsAt)
            : (Date.now() + this.durationSec * 1000);
        const rawChoices = Array.isArray(payload.choices) && payload.choices.length === 3
            ? payload.choices
            : generatePostMatchVoteChoices(currentMapKey, this.mode);
        this.choices = rawChoices.map(c => buildPostMatchChoiceDescriptor(c.map, c.mode));
        this.votes = Array.isArray(payload.votes) && payload.votes.length === 3
            ? payload.votes.map(v => Math.max(0, Number(v) || 0))
            : [0, 0, 0];
        this.myVote = (typeof payload.myVote === 'number' && payload.myVote >= 0 && payload.myVote < 3) ? payload.myVote : -1;

        if (typeof respawnInterval !== 'undefined' && respawnInterval) {
            clearInterval(respawnInterval);
            respawnInterval = null;
        }
        window.isMouseDown = false;
        isADS = false;
        if (typeof gunGroup !== 'undefined' && gunGroup) gunGroup.visible = false;
        const sniperScope = document.getElementById('sniper-scope');
        if (sniperScope) sniperScope.style.opacity = '0';

        [
            'hud', 'gg-victory-modal', 'br-victory-modal', 'br-gameover-modal',
            'br-inventory-screen', 'br-bigmap-screen'
        ].forEach(id => {
            const el = document.getElementById(id);
            if (el) el.classList.add('hidden');
        });

        const labelEl = document.getElementById('pm-timer-label');
        const hintEl = document.getElementById('pm-timer-hint');
        const timerBoxEl = document.getElementById('pm-timer-box');
        if (labelEl) labelEl.innerText = 'NEXT MATCH IN';
        if (hintEl) hintEl.innerText = 'VOTE FOR THE NEXT MAP & MODE';
        if (timerBoxEl) timerBoxEl.classList.remove('urgent');

        this.renderSummary(payload);
        this.renderScoreboard(payload.serverScoreboard);
        this.renderVoteCards();
        this.updateCountdownUI();

        const skipBtn = document.getElementById('btn-pm-skip');
        if (skipBtn) {
            const mpConnected = Boolean(window.MP && window.MP.active);
            skipBtn.classList.toggle('hidden', this.isServerDriven || mpConnected);
            skipBtn.disabled = false;
        }
        const spectateBtn = document.getElementById('btn-pm-spectate');
        if (spectateBtn) {
            const canSpectate = this.mode === 'BATTLE_ROYALE' && Boolean(payload.canSpectate) && !(window.MP && window.MP.active);
            spectateBtn.classList.toggle('hidden', !canSpectate);
            spectateBtn.disabled = false;
        }

        const modal = document.getElementById('post-match-modal');
        if (modal) modal.classList.remove('hidden');
        try { if (controls && controls.isLocked) controls.unlock(); } catch (e) {}

        this.timerId = setInterval(() => this.onTick(), 200);
    },

    renderSummary(payload = {}) {
        const shell = document.getElementById('pm-shell');
        const outcome = String(payload.outcome || 'VICTORY').toUpperCase();
        if (shell) {
            shell.classList.remove('pm-victory', 'pm-defeat', 'pm-draw');
            if (outcome === 'DEFEAT') shell.classList.add('pm-defeat');
            else if (outcome === 'DRAW') shell.classList.add('pm-draw');
            else shell.classList.add('pm-victory');
        }
        const badgeEl = document.getElementById('pm-mode-badge');
        const titleEl = document.getElementById('pm-outcome-title');
        const subEl = document.getElementById('pm-outcome-sub');
        const metaEl = document.getElementById('pm-sb-meta');
        const mapCfg = TACTICAL_MAPS[payload.map || currentMapKey] || TACTICAL_MAPS[currentMapKey] || {};
        const modeLabel = (POST_MATCH_MODE_META[this.mode] && POST_MATCH_MODE_META[this.mode].label) || 'MATCH';

        if (badgeEl) badgeEl.innerText = payload.badge || `${modeLabel} · MATCH COMPLETE`;
        if (titleEl) titleEl.innerText = payload.title || outcome;
        if (subEl) subEl.innerText = payload.subtitle || `${mapCfg.name ? mapCfg.name.toUpperCase() : 'ARENA'} · MATCH ENDED`;
        if (metaEl) metaEl.innerText = payload.sbMeta || modeLabel;

        const killerCard = document.getElementById('pm-br-killer-card');
        if (killerCard) {
            const ki = (this.mode === 'BATTLE_ROYALE' && payload.killerInfo) ? payload.killerInfo : null;
            if (ki) {
                killerCard.classList.remove('hidden');
                const kName = document.getElementById('pm-br-killer-name');
                const kMeta = document.getElementById('pm-br-killer-meta');
                if (kName) kName.innerText = String(ki.name || 'HOSTILE').toUpperCase();
                const parts = [];
                if (ki.weapon) parts.push(String(ki.weapon).toUpperCase());
                if (ki.headshot) parts.push('HEADSHOT');
                if (typeof ki.hp === 'number') parts.push('HP ' + Math.max(0, Math.round(ki.hp)));
                if (ki.armor) parts.push(ki.armor);
                if (kMeta) kMeta.innerText = parts.join(' · ') || 'ELIMINATION';
            } else {
                killerCard.classList.add('hidden');
            }
        }

        const stats = Array.isArray(payload.stats) && payload.stats.length >= 4
            ? payload.stats
            : [
                { label: 'PHANTOMS / GHOSTS', val: `${teamScorePhantoms} - ${teamScoreGhosts}` },
                { label: 'YOUR KILLS', val: String(killCount) },
                { label: 'YOUR K / D', val: (killCount / Math.max(1, deathCount)).toFixed(2) },
                { label: 'SCORE', val: String(playerScore) }
            ];
        for (let i = 0; i < 4; i++) {
            const st = stats[i] || { label: '-', val: '-' };
            const lEl = document.getElementById(`pm-stat-${i + 1}-lbl`);
            const vEl = document.getElementById(`pm-stat-${i + 1}-val`);
            if (lEl) lEl.innerText = st.label;
            if (vEl) vEl.innerText = st.val;
        }
    },

    renderScoreboard(serverRows = null) {
        const head = document.getElementById('pm-sb-head');
        const body = document.getElementById('pm-sb-body');
        if (!body) return;
        const rows = collectMatchScoreboardRows(this.mode, serverRows);
        if (head) {
            if (this.mode === 'BATTLE_ROYALE') {
                head.innerHTML = '<tr><th>#</th><th>OPERATOR</th><th>STATUS</th><th>K</th><th>D</th><th>DMG / KD</th><th>PTS</th></tr>';
            } else if (this.mode === 'GUN_GAME') {
                head.innerHTML = '<tr><th>#</th><th>OPERATOR</th><th>TIER</th><th>K</th><th>D</th><th>K/D</th><th>STAGE</th></tr>';
            } else {
                head.innerHTML = '<tr><th>#</th><th>OPERATOR</th><th>FACTION</th><th>K</th><th>D</th><th>K/D</th><th>SCORE</th></tr>';
            }
        }
        body.innerHTML = rows.map((r, i) => {
            const badges = [];
            if (r.isMe) badges.push('<span class="pm-pill-you">YOU</span>');
            if (r.isMvp) badges.push('<span class="pm-pill-mvp">MVP</span>');
            const rowCls = r.isMe ? ' class="pm-row-me"' : '';
            const facCls = `pm-fac-pill pm-fac-${escapePmHtml(r.factionCss || 'ghosts')}`;
            return `<tr${rowCls}><td>${i + 1}</td><td><span class="pm-op-cell">${escapePmHtml(r.name)}${badges.join('')}</span></td><td><span class="${facCls}">${escapePmHtml(r.faction)}</span></td><td>${r.kills}</td><td>${r.deaths}</td><td>${escapePmHtml(r.kd)}</td><td>${r.score}</td></tr>`;
        }).join('');
    },

    getWinningIndex() {
        let bestIdx = 0;
        let bestVotes = -1;
        for (let i = 0; i < this.choices.length; i++) {
            const v = Number(this.votes[i]) || 0;
            if (v > bestVotes) {
                bestVotes = v;
                bestIdx = i;
            } else if (v === bestVotes && i === this.myVote) {
                bestIdx = i;
            }
        }
        return bestIdx;
    },

    renderVoteCards() {
        const grid = document.getElementById('pm-vote-grid');
        if (!grid) return;
        const totalVotes = this.votes.reduce((s, n) => s + (Number(n) || 0), 0);
        const leadIdx = totalVotes > 0 ? this.getWinningIndex() : -1;

        grid.innerHTML = '';
        this.choices.forEach((choice, idx) => {
            const count = Number(this.votes[idx]) || 0;
            const pct = totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
            const isVoted = (this.myVote === idx);
            const isLeading = (totalVotes > 0 && idx === leadIdx);

            const card = document.createElement('button');
            card.type = 'button';
            card.className = 'pm-vote-card' + (isVoted ? ' voted' : '') + (isLeading ? ' leading' : '');
            card.setAttribute('data-vote-idx', String(idx));
            if (this.launching && idx === this.getWinningIndex()) card.classList.add('winner-locked');

            const tagsHtml = [];
            if (isVoted) tagsHtml.push('<span class="pm-status-tag your-vote">YOUR VOTE</span>');
            if (isLeading) tagsHtml.push('<span class="pm-status-tag is-leading">LEADING</span>');

            card.innerHTML = `
                <div class="pm-vote-bg" style="background-image: url('${escapePmHtml(choice.image)}');"></div>
                <div class="pm-vote-scrim"></div>
                <div class="pm-vote-top">
                    <div class="pm-vote-badges">
                        <span class="pm-key-chip">${idx + 1}</span>
                        <span class="pm-mode-pill pm-mode-${escapePmHtml(choice.modeCss)}">${escapePmHtml(choice.modeLabel)}</span>
                    </div>
                    <div class="pm-vote-status">${tagsHtml.join('')}</div>
                </div>
                <div class="pm-vote-mid">
                    <div class="pm-vote-map-name">${escapePmHtml(choice.mapName)}</div>
                    <div class="pm-vote-map-tag">${escapePmHtml(choice.mapTag)}</div>
                </div>
                <div class="pm-vote-bottom">
                    <div class="pm-vote-bar-track"><div class="pm-vote-bar-fill" style="width:${pct}%"></div></div>
                    <span class="pm-vote-count">${count} VOTE${count === 1 ? '' : 'S'} · ${pct}%</span>
                </div>
            `;
            card.addEventListener('click', () => this.castVote(idx));
            grid.appendChild(card);
        });

        const leadEl = document.getElementById('pm-leading-readout');
        if (leadEl) {
            const winChoice = this.choices[leadIdx >= 0 ? leadIdx : 0];
            if (totalVotes === 0) {
                leadEl.innerText = `NO VOTES YET · DEFAULT NEXT: ${winChoice ? winChoice.mapName.toUpperCase() + ' (' + winChoice.modeLabel + ')' : '—'}`;
            } else {
                leadEl.innerText = `LEADING NEXT MATCH: ${winChoice.mapName.toUpperCase()} · ${winChoice.modeLabel} (${this.votes[leadIdx]} VOTE${this.votes[leadIdx] === 1 ? '' : 'S'})`;
            }
        }
    },

    shortenTimerOnVote(targetEndsAt = null, durationSec = POST_MATCH_VOTED_DURATION_SEC) {
        this.voteShortened = true;
        const capEndsAt = (typeof targetEndsAt === 'number' && targetEndsAt > 0)
            ? targetEndsAt
            : (Date.now() + POST_MATCH_VOTED_DURATION_SEC * 1000);
        if (this.endsAt > capEndsAt) {
            this.endsAt = capEndsAt;
            this.durationSec = Math.max(1, Number(durationSec) || POST_MATCH_VOTED_DURATION_SEC);
            const hintEl = document.getElementById('pm-timer-hint');
            if (hintEl) hintEl.innerText = 'VOTE CAST · LAUNCHING IN 10s (SWITCH ANYTIME)';
            this.updateCountdownUI();
        }
    },

    castVote(choiceIndex) {
        if (!this.active || this.launching) return;
        const idx = Number(choiceIndex);
        if (!Number.isInteger(idx) || idx < 0 || idx >= this.choices.length) return;
        if (typeof playUIClick === 'function') { try { playUIClick(); } catch (e) {} }

        if (this.isServerDriven && window.MP && typeof window.MP.castPostMatchVote === 'function') {
            this.myVote = idx;
            window.MP.castPostMatchVote(idx);
            this.renderVoteCards();
            return;
        }

        if (this.myVote >= 0 && this.myVote < this.votes.length) {
            this.votes[this.myVote] = Math.max(0, (this.votes[this.myVote] || 0) - 1);
        }
        this.myVote = idx;
        this.votes[idx] = (this.votes[idx] || 0) + 1;
        if (!this.voteShortened) {
            this.shortenTimerOnVote();
        }
        this.renderVoteCards();
    },

    applyServerVoteUpdate(data = {}) {
        if (!this.active) return;
        if (Array.isArray(data.votes) && data.votes.length === 3) {
            this.votes = data.votes.map(v => Math.max(0, Number(v) || 0));
        }
        if (typeof data.endsAt === 'number' && data.endsAt > 0 && data.endsAt < this.endsAt) {
            this.shortenTimerOnVote(data.endsAt, data.durationSec || POST_MATCH_VOTED_DURATION_SEC);
        }
        this.renderVoteCards();
    },

    applyServerResult(data = {}) {
        if (!this.active) return;
        this.launching = true;
        if (Array.isArray(data.votes) && data.votes.length === 3) {
            this.votes = data.votes.map(v => Math.max(0, Number(v) || 0));
        }
        const labelEl = document.getElementById('pm-timer-label');
        const secEl = document.getElementById('pm-timer-sec');
        const hintEl = document.getElementById('pm-timer-hint');
        if (labelEl) labelEl.innerText = 'LAUNCHING';
        if (secEl) secEl.innerText = '0s';
        if (hintEl && data.winner) {
            const winDesc = buildPostMatchChoiceDescriptor(data.winner.map, data.winner.mode);
            hintEl.innerText = `DEPLOYING ${winDesc.mapName.toUpperCase()} (${winDesc.modeLabel})`;
        }
        this.renderVoteCards();
    },

    updateCountdownUI() {
        const remMs = Math.max(0, this.endsAt - Date.now());
        const remSec = Math.ceil(remMs / 1000);
        const pct = Math.max(0, Math.min(100, (remMs / (this.durationSec * 1000)) * 100));
        const boxEl = document.getElementById('pm-timer-box');
        const secEl = document.getElementById('pm-timer-sec');
        const fillEl = document.getElementById('pm-timer-fill');
        if (secEl) secEl.innerText = `${remSec}s`;
        if (fillEl) fillEl.style.width = `${pct.toFixed(1)}%`;
        if (boxEl) boxEl.classList.toggle('urgent', remSec <= 5);
        return remSec;
    },

    onTick() {
        if (!this.active || this.launching) return;
        const remSec = this.updateCountdownUI();
        if (remSec <= 0 && !this.isServerDriven) {
            this.launchWinningChoice();
        }
    },

    launchWinningChoice() {
        if (!this.active || this.launching) return;
        this.launching = true;
        const winIdx = this.getWinningIndex();
        const winner = this.choices[winIdx] || buildPostMatchChoiceDescriptor('city_1', 'STANDARD');
        const labelEl = document.getElementById('pm-timer-label');
        const secEl = document.getElementById('pm-timer-sec');
        const hintEl = document.getElementById('pm-timer-hint');
        const skipBtn = document.getElementById('btn-pm-skip');
        if (labelEl) labelEl.innerText = 'NEXT MATCH';
        if (secEl) secEl.innerText = 'GO';
        if (hintEl) hintEl.innerText = `LOADING ${winner.mapName.toUpperCase()} (${winner.modeLabel})...`;
        if (skipBtn) skipBtn.disabled = true;
        this.renderVoteCards();

        setTimeout(() => {
            if (!this.active) return;
            this.transitionToNextMatch(winner.map, winner.mode);
        }, 420);
    },

    clearTimers() {
        if (this.timerId) {
            clearInterval(this.timerId);
            this.timerId = null;
        }
        if (this.serverFallbackId) {
            clearTimeout(this.serverFallbackId);
            this.serverFallbackId = null;
        }
    },

    closeForExternalLaunch() {
        this.clearTimers();
        this.active = false;
        this.launching = false;
        const modal = document.getElementById('post-match-modal');
        if (modal) modal.classList.add('hidden');
    },

    transitionToNextMatch(nextMap, nextMode, opts = {}) {
        const desc = buildPostMatchChoiceDescriptor(nextMap, nextMode);
        this.closeForExternalLaunch();

        if (window.BR && typeof window.BR.teardownForTransition === 'function') {
            try { window.BR.teardownForTransition(); } catch (e) { console.warn('[PostMatch] BR teardown:', e); }
        }
        if (typeof GunGame !== 'undefined' && GunGame) {
            GunGame.active = false;
            GunGame.matchEnded = false;
            GunGame.tier = 0;
        }

        isDead = false;
        health = 100;
        maxPlayerHealth = 100;
        isADS = false;
        isReloading = false;
        isSliding = false;
        isDiving = false;
        isVaulting = false;
        isBoltCycling = false;
        pendingBoltCycle = false;
        adrenalineTimer = 0;
        goldenAppleTimer = 0;
        goldenAppleRegenActive = false;
        if (typeof resetUtilityRuntimeState === 'function') resetUtilityRuntimeState();
        if (typeof restockAllUtilities === 'function') restockAllUtilities();

        resetMatchScoresAndTimer();
        playerHasDeployed = false;
        window.playerHasDeployed = false;

        if (typeof window.setGameMode === 'function') {
            window.setGameMode(desc.mode, { skipMapLoad: true });
        }

        if (desc.mode === 'BATTLE_ROYALE') {
            if (typeof bots !== 'undefined' && Array.isArray(bots)) {
                bots.forEach(b => {
                    if (b && !b.isRemote && !b.brMode) {
                        if (b.mesh) b.mesh.visible = false;
                        if (b.hpGroup) b.hpGroup.visible = false;
                    }
                });
            }
            if (window.BR && typeof window.BR.startMatch === 'function') {
                window.BR.startMatch(opts.brOpts || {});
            }
            return;
        }

        const deployNext = () => {
            if (typeof ensureSingleplayerBots === 'function' && !(window.MP && window.MP.active)) {
                ensureSingleplayerBots();
            }
            if (typeof bots !== 'undefined' && Array.isArray(bots)) {
                bots.forEach(b => {
                    if (!b || b.isRemote || b.brMode) return;
                    b.kills = 0;
                    b.deaths = 0;
                    b.score = 0;
                    b.ggTier = 0;
                    if (typeof b.respawn === 'function') b.respawn();
                    if (b.mesh) b.mesh.visible = botsEnabled;
                    if (b.hpGroup) b.hpGroup.visible = botsEnabled;
                });
            }
            finishIntermissionAndDeploy();
            if (typeof updateMatchStatusHUD === 'function') updateMatchStatusHUD();
            if (typeof updateMatchTimerHUD === 'function') updateMatchTimerHUD(0);
            if (typeof showUtilityToast === 'function') {
                showUtilityToast(`NEXT MATCH: ${desc.mapName.toUpperCase()} · ${desc.modeLabel}`, 'buff', 2600);
                setTimeout(() => {
                    if (playerHasDeployed && !controls.isLocked && !(window.PostMatch && window.PostMatch.active)) {
                        showUtilityToast('NEXT MATCH LIVE · CLICK SCREEN TO AIM', 'info', 2800);
                    }
                }, 250);
            }
        };

        if (currentMapKey !== desc.map && typeof loadMap === 'function') {
            if (typeof showUtilityToast === 'function') {
                showUtilityToast(`LOADING ${desc.mapName.toUpperCase()}...`, 'info', 2500);
            }
            loadMap(desc.map, () => deployNext());
        } else {
            deployNext();
        }
    },

    quitToMenu() {
        this.closeForExternalLaunch();
        if (window.BR && (window.BR.active || window.BR.enabled) && typeof window.BR.quitToMenu === 'function') {
            window.BR.quitToMenu();
            return;
        }
        if (typeof GunGame !== 'undefined' && GunGame) {
            GunGame.active = false;
            GunGame.matchEnded = false;
            GunGame.tier = 0;
        }
        resetMatchScoresAndTimer();
        returnToMainMenuFromDeath();
    }
};
if (typeof window !== 'undefined') {
    window.PostMatch = PostMatch;
    window.generatePostMatchVoteChoices = generatePostMatchVoteChoices;
    window.collectMatchScoreboardRows = collectMatchScoreboardRows;
}

function checkFFAMatchEnd() {
    if (!playerHasDeployed || tdmMatchEnded) return;
    if ((typeof GunGame !== 'undefined' && GunGame && GunGame.enabled) || (window.BR && window.BR.active)) return;
    if (window.currentV2SubMode !== 'ffa') return;

    const activeBots = Array.isArray(bots) ? bots.filter(b => b && !b.isRemote && !b.brMode && !b.heroicMode) : [];
    let topBot = null;
    for (const b of activeBots) {
        if (!topBot || (b.kills || 0) > (topBot.kills || 0)) topBot = b;
    }
    const topBotKills = topBot ? (topBot.kills || 0) : 0;
    const targetReached = killCount >= FFA_TARGET_KILLS || topBotKills >= FFA_TARGET_KILLS;
    if (!targetReached && matchTimeSeconds > 0) return;

    tdmMatchEnded = true;
    const higherBots = activeBots.filter(b => (b.kills || 0) > killCount).length;
    const playerWon = higherBots === 0 && (killCount >= topBotKills);
    const leaderName = playerWon ? 'PHANTOM-1' : ((topBot && topBot.name) || 'GHOST');
    const leaderKills = Math.max(killCount, topBotKills);
    const elapsed = Math.max(0, 5 * 60 - Math.round(matchTimeSeconds));
    const timeStr = `${Math.floor(elapsed / 60)}m ${elapsed % 60}s`;
    const kdStr = (killCount / Math.max(1, deathCount)).toFixed(2);
    const outcome = playerWon ? 'VICTORY' : 'DEFEAT';
    const mapLabel = (TACTICAL_MAPS[currentMapKey] && TACTICAL_MAPS[currentMapKey].name) || currentMapKey || 'ARENA';

    if (playerWon && typeof window.playVictorySound === 'function') {
        try { window.playVictorySound(); } catch (e) {}
    }
    if (window.CaseSystem && typeof window.CaseSystem.onMatchEnd === 'function') {
        try { window.CaseSystem.onMatchEnd({ won: playerWon, mode: 'FFA' }); } catch (e) {}
    }
    if (typeof window !== 'undefined' && window.UIStore && typeof window.UIStore.recordMatchCompleted === 'function') {
        window.UIStore.recordMatchCompleted({
            won: playerWon,
            kills: killCount,
            deaths: deathCount,
            score: playerScore,
            modeLabel: 'FREE-FOR-ALL',
            mapName: mapLabel.toUpperCase(),
            scoreAlpha: killCount,
            scoreBravo: topBotKills
        });
    }

    PostMatch.triggerMatchEnd({
        mode: 'STANDARD',
        outcome,
        badge: matchTimeSeconds <= 0 ? 'FREE-FOR-ALL · TIME EXPIRED' : `FREE-FOR-ALL · ${FFA_TARGET_KILLS} KILLS REACHED`,
        title: outcome,
        subtitle: `${leaderName} LEADS (${leaderKills} KILLS) · RANK #${1 + higherBots}`,
        sbMeta: `YOUR KILLS ${killCount} · LEADER ${leaderName} (${leaderKills})`,
        stats: [
            { label: 'PLACEMENT', val: `#${1 + higherBots} / ${1 + activeBots.length}` },
            { label: 'YOUR KILLS', val: String(killCount) },
            { label: 'YOUR K / D', val: kdStr },
            { label: 'DURATION', val: timeStr }
        ]
    });
}
window.checkFFAMatchEnd = checkFFAMatchEnd;

function checkTDMMatchEnd() {
    if (!playerHasDeployed || tdmMatchEnded) return;
    if ((typeof GunGame !== 'undefined' && GunGame && GunGame.enabled) || (window.BR && window.BR.active)) return;
    if (window.currentV2SubMode === 'ffa') {
        checkFFAMatchEnd();
        return;
    }
    if (teamScorePhantoms < MAX_TEAM_TICKETS && teamScoreGhosts < MAX_TEAM_TICKETS && matchTimeSeconds > 0) return;

    tdmMatchEnded = true;
    const isDraw = (teamScorePhantoms === teamScoreGhosts);
    const phantomsWon = teamScorePhantoms > teamScoreGhosts;
    const elapsed = Math.max(0, 5 * 60 - Math.round(matchTimeSeconds));
    const timeStr = `${Math.floor(elapsed / 60)}m ${elapsed % 60}s`;
    const kdStr = (killCount / Math.max(1, deathCount)).toFixed(2);
    const outcome = isDraw ? 'DRAW' : (phantomsWon ? 'VICTORY' : 'DEFEAT');
    const winText = isDraw
        ? `DRAW MATCH (${teamScorePhantoms} - ${teamScoreGhosts})`
        : `${phantomsWon ? 'PHANTOMS' : 'GHOSTS'} WIN (${teamScorePhantoms} - ${teamScoreGhosts})`;
    const mapLabel = (TACTICAL_MAPS[currentMapKey] && TACTICAL_MAPS[currentMapKey].name) || currentMapKey || 'ARENA';

    if (phantomsWon && typeof window.playVictorySound === 'function') {
        try { window.playVictorySound(); } catch (e) {}
    }
    if (window.CaseSystem && typeof window.CaseSystem.onMatchEnd === 'function') {
        try { window.CaseSystem.onMatchEnd({ won: phantomsWon, mode: 'TDM' }); } catch (e) {}
    }
    if (typeof window !== 'undefined' && window.UIStore && typeof window.UIStore.recordMatchCompleted === 'function') {
        window.UIStore.recordMatchCompleted({
            won: phantomsWon,
            kills: killCount,
            deaths: deathCount,
            score: playerScore,
            modeLabel: 'TEAM DEATHMATCH',
            mapName: mapLabel.toUpperCase(),
            scoreAlpha: teamScorePhantoms,
            scoreBravo: teamScoreGhosts
        });
    }

    PostMatch.triggerMatchEnd({
        mode: 'STANDARD',
        outcome,
        badge: matchTimeSeconds <= 0 ? 'TEAM DEATHMATCH · TIME EXPIRED' : 'TEAM DEATHMATCH · SCORE LIMIT REACHED',
        title: outcome,
        subtitle: winText,
        sbMeta: `PHANTOMS ${teamScorePhantoms} · GHOSTS ${teamScoreGhosts}`,
        stats: [
            { label: 'FINAL SCORE', val: `${teamScorePhantoms} - ${teamScoreGhosts}` },
            { label: 'YOUR KILLS', val: String(killCount) },
            { label: 'YOUR K / D', val: kdStr },
            { label: 'DURATION', val: timeStr }
        ]
    });
}
window.checkTDMMatchEnd = checkTDMMatchEnd;

function updateMatchTimerHUD(dt) {
    if (playerHasDeployed && matchTimeSeconds > 0 && !(window.PostMatch && window.PostMatch.active)) {
        matchTimeSeconds = Math.max(0, matchTimeSeconds - dt);
        if (matchTimeSeconds <= 0) {
            if (typeof GunGame !== 'undefined' && GunGame && GunGame.enabled && GunGame.active && !GunGame.matchEnded) {
                const rows = collectMatchScoreboardRows('GUN_GAME');
                const topName = (rows[0] && rows[0].name) || GunGame.leaderName || 'PHANTOM-1';
                GunGame.triggerVictory(topName, { timedOut: true });
            } else {
                checkTDMMatchEnd();
            }
        }
    }
}

function simulateEnemyKill() {
    if ((window.PostMatch && window.PostMatch.active) || tdmMatchEnded || (typeof GunGame !== 'undefined' && GunGame && GunGame.matchEnded)) return;
    playHeadshotSound();
    showHitmarker(true, true);
    crosshairBloomSpring.shove(85);
    killCount++;
    playerScore += 125;
    teamScorePhantoms += 10;
    updateMatchStatusHUD();
    updateKDDisplay();
    triggerXPFeed({ isHeadshot: true });
    if (typeof onPlayerKillStreak === 'function') onPlayerKillStreak(true);
    const victimName = botNames[(killCount - 1) % botNames.length] || 'GHOST-ACTUAL';
    const wLabel = currentWeapon.killLabel || currentWeaponKey.toUpperCase();
    addKillFeedEntry('PHANTOM-1', wLabel, victimName, { isHeadshot: true, isEnemyKill: false, isSelf: true });
    if (GunGame.enabled && GunGame.active) {
        GunGame.onPlayerKill(victimName, true, wLabel);
    }
}

let _recentIncomingHits = [];

function damagePlayer(amount, source = null) {
    if (isDead || (window.PostMatch && window.PostMatch.active) || tdmMatchEnded || (typeof GunGame !== 'undefined' && GunGame && GunGame.matchEnded)) return;
    if (window.UIBridge && window.UIBridge.emit) window.UIBridge.emit('damage', { amount, source });
    // Test-only god mode used by the BR verification harness (never set during normal play).
    if (window.BR && window.BR.testNoDamage) return;
    const mpActive = !!(window.MP && window.MP.active);
    if (source) lastAttacker = source;
    if (window.BR && (window.BR.active || window.BR.enabled) && window.BR.player && !(source && source.ignoreArmor)) {
        // PUBG armor model: helmets only protect the head, vests only protect the body.
        // Both lose durability as they absorb damage and break when depleted.
        let reduction = 0;
        const isHead = !!(source && source.headshot);
        if (isHead) {
            if (window.BR.player.helmet) {
                reduction += (window.BR.player.helmet.reduction || 0.3);
                window.BR.player.helmet.hp = Math.max(0, window.BR.player.helmet.hp - amount * 0.7);
                if (window.BR.player.helmet.hp <= 0) {
                    window.BR.player.helmet = null;
                    if (window.BRAudio) window.BRAudio.play('armor_break');
                }
            }
        } else if (window.BR.player.vest) {
            reduction += (window.BR.player.vest.reduction || 0.2);
            window.BR.player.vest.hp = Math.max(0, window.BR.player.vest.hp - amount * 0.5);
            if (window.BR.player.vest.hp <= 0) {
                window.BR.player.vest = null;
                if (window.BRAudio) window.BRAudio.play('armor_break');
            }
        }
        amount = Math.max(1, Math.round(amount * (1 - Math.min(0.75, reduction))));
    }
    if (window.Heroic && window.Heroic.active && typeof window.Heroic.onPlayerIncomingDamage === 'function') {
        const hxRes = window.Heroic.onPlayerIncomingDamage(amount, source);
        if (hxRes && hxRes.prevented) {
            updateHealthHUD();
            return;
        }
        if (hxRes && typeof hxRes.finalAmount === 'number') {
            amount = hxRes.finalAmount;
        }
        if (!(source && source.ignoreArmor) && (window.Heroic._playerArmor || 0) > 0 && amount > 0) {
            const absorbed = Math.min(window.Heroic._playerArmor, amount);
            window.Heroic._playerArmor = Math.max(0, window.Heroic._playerArmor - absorbed);
            amount = Math.max(0, amount - absorbed);
        }
    }
    const hitNow = performance.now();
    _recentIncomingHits = _recentIncomingHits.filter(h => (hitNow - h.ts) <= 4500);
    const atkName = source
        ? (source.isFallDamage ? 'GRAVITY' : (source.name || source.killerName || 'HOSTILE'))
        : 'HAZARD';
    const atkWeapon = source
        ? (source.isFallDamage ? 'FALL DAMAGE' : String(source.weapon || 'MP5').toUpperCase())
        : 'HAZARD';
    _recentIncomingHits.push({
        attacker: atkName,
        weapon: atkWeapon,
        amount: Math.max(0, Math.round(amount)),
        headshot: Boolean(source && source.headshot),
        ts: hitNow
    });
    health = Math.max(0, health - amount);
    updateHealthHUD();
    // Sync post-armor health to multiplayer server without waiting for a stale echo that could revive the player.
    if (mpActive && !(source && source.fromServer)) {
        window.MP.reportSelfDamage(amount, health);
    }
    if (window.BR && (window.BR.active || window.BR.enabled)) {
        if (typeof window.BR.onPlayerDamaged === 'function') window.BR.onPlayerDamaged(amount, source);
        if (typeof window.BR.updateHUD === 'function') window.BR.updateHUD(0, true);
    }
    const flash = document.getElementById('hit-flash');
    if (flash) {
        flash.style.opacity = '1';
        setTimeout(() => { flash.style.opacity = '0'; }, 110);
    }
    if (amount > 0 && !(source && (source.isFallDamage || source.isZone))) {
        const flinchScale = isADS ? 0.35 : 1.0;
        const flinchPitch = THREE.MathUtils.clamp(amount * 0.0022, 0.015, 0.09) * flinchScale;
        const flinchYaw = (Math.random() - 0.5) * flinchPitch * 0.8;
        cameraRecoilSpring.shove(new THREE.Vector3(flinchPitch, flinchYaw, (Math.random() - 0.5) * flinchPitch * 0.6));
    }
    if (health <= 0 && !isDead) {
        isDead = true; deathCount++;
        const dKiller = lastAttacker
            ? (lastAttacker.isFallDamage ? 'GRAVITY' : String(lastAttacker.name || 'HOSTILE').toUpperCase())
            : 'HAZARD';
        const dWeapon = lastAttacker
            ? (lastAttacker.isFallDamage ? 'FALL DAMAGE' : String(lastAttacker.weapon || 'MP5').toUpperCase())
            : 'HAZARD';
        const matchingHits = _recentIncomingHits.filter(h => String(h.attacker || '').toUpperCase() === dKiller);
        const hitsPool = matchingHits.length ? matchingHits : _recentIncomingHits;
        const dDamage = Math.max(1, hitsPool.reduce((sum, h) => sum + (h.amount || 0), 0));
        const dHits = Math.max(1, hitsPool.length);
        const dHeadshot = hitsPool.some(h => h.headshot);
        if (typeof window !== 'undefined' && window.UIStore) {
            window.UIStore.setState({
                deathInfo: { killer: dKiller, weapon: dWeapon, headshot: dHeadshot, damage: dDamage, hits: dHits, respawnSeconds: 5 }
            });
            if (typeof window.UIStore.recordLiveDeath === 'function') window.UIStore.recordLiveDeath();
        }
        goldenAppleTimer = 0; goldenAppleRegenActive = false; adrenalineTimer = 0;
        if (window.BR && window.BR.player) window.BR.player.boostMeter = 0;
        if (window.BRLoot && typeof window.BRLoot.interruptCast === 'function') {
            try { window.BRLoot.interruptCast(window.BR); } catch (e) {}
        }
        if (typeof grenadeCookState !== 'undefined' && grenadeCookState.pinPulled) {
            try {
                const dropElapsed = grenadeCookState.elapsed;
                resetGrenadeCookState();
                utilityCounts.grenade = Math.max(0, (utilityCounts.grenade || 0) - 1);
                spawnThrowable('grenade', dropElapsed, { underhand: true });
            } catch (e) {}
        } else if (typeof resetGrenadeCookState === 'function') {
            resetGrenadeCookState();
        }
        isHoldingUtility = false;
        hideUtilityViewmodel();
        playerKillStreak = 0;
        updateKillstreakHUD();
        if (typeof cancelShellReload === 'function') cancelShellReload();
        if (typeof cancelReloadSounds === 'function') cancelReloadSounds();
        isSliding = false; isDiving = false; isVaulting = false; isBoltCycling = false; pendingBoltCycle = false;
        if (mpActive) {
            // Kill feed + scores are broadcast by the server to every client
            lastAttacker = null;
        } else if (lastAttacker) {
            lastAttacker.kills++; lastAttacker.score += 100; teamScoreGhosts += 10;
            updateMatchStatusHUD();
            if (lastAttacker.isFallDamage) {
                addKillFeedEntry('GRAVITY', 'FALL DAMAGE', 'PHANTOM-1', { isHeadshot: false, isEnemyKill: true });
            } else {
                addKillFeedEntry(lastAttacker.name, lastAttacker.weapon || 'MP5', 'PHANTOM-1', { isHeadshot: dHeadshot, isEnemyKill: true });
                if (typeof GunGame !== 'undefined' && GunGame.enabled && GunGame.active && !lastAttacker.isRemote) {
                    GunGame.onBotKill(lastAttacker);
                    if (GunGame.matchEnded) {
                        lastAttacker = null;
                        updateKDDisplay();
                        return;
                    }
                }
            }
            lastAttacker = null;
        } else {
            addKillFeedEntry('ENV', 'HAZARD', 'PHANTOM-1', { isHeadshot: false, isEnemyKill: true });
        }
        if (window.Heroic && window.Heroic.active && typeof window.Heroic.onPlayerDied === 'function') {
            window.Heroic.onPlayerDied();
            controls.unlock();
            return;
        }
        if (window.BR && window.BR.active && typeof window.onPlayerDiedInBR === 'function') {
            window.onPlayerDiedInBR();
            controls.unlock();
            return;
        }
        if ((window.PostMatch && window.PostMatch.active) || tdmMatchEnded || (typeof GunGame !== 'undefined' && GunGame && GunGame.matchEnded)) {
            controls.unlock();
            return;
        }
        if (typeof window !== 'undefined' && window.UIStore && typeof window.UIStore.setScreen === 'function') {
            const curScr = window.UIStore.getState?.()?.screen;
            if (curScr === 'playing' || curScr === 'paused') {
                window.UIStore.setScreen('dead');
            }
        }
        controls.unlock();
    }
}

function returnToMainMenuFromDeath() {
    if (respawnInterval) {
        clearInterval(respawnInterval);
        respawnInterval = null;
    }

    isDead = false;
    playerHasDeployed = false;
    window.playerHasDeployed = false;
    if (window.CaseSystem && typeof window.CaseSystem.expireTrialSkins === 'function') {
        try { window.CaseSystem.expireTrialSkins(true); } catch (e) {}
    }
    health = 100;
    maxPlayerHealth = 100;
    playerKillStreak = 0;
    utilityRegenTimes = 0;
    adrenalineTimer = 0;
    goldenAppleTimer = 0;
    goldenAppleRegenActive = false;
    resetUtilityRuntimeState();
    restockAllUtilities();

    if (controls && controls.getObject()) {
        controls.getObject().position.set(0, -999, 0);
    }
    basePitch = 0;

    isADS = false;
    if (typeof gunGroup !== 'undefined') gunGroup.visible = false;
    const sniperScope = document.getElementById('sniper-scope');
    if (sniperScope) sniperScope.style.opacity = '0';

    const hud = document.getElementById('hud');
    if (hud) hud.classList.add('hidden');

    if (controls && controls.isLocked) {
        controls.unlock();
    }
}

function addKillFeedEntry(killerOrMsg, weaponName = null, victim = null, opts = {}) {
    if (window.UIBridge && window.UIBridge.emit) window.UIBridge.emit('killfeed', { killer: killerOrMsg, weapon: weaponName, victim, opts });
    const feed = document.getElementById('kill-feed');
    if (!feed) return;
    const row = document.createElement('div');
    row.className = 'kf-row' + (opts.isEnemyKill ? ' kf-enemy' : '');

    if (weaponName && victim) {
        const kSpan = document.createElement('span');
        kSpan.className = 'kf-killer';
        kSpan.innerText = killerOrMsg;

        const wSpan = document.createElement('span');
        wSpan.className = 'kf-weapon' + (opts.isHeadshot ? ' kf-hs' : '');
        wSpan.innerText = opts.isHeadshot ? `${weaponName} ⌖` : weaponName;

        const vSpan = document.createElement('span');
        vSpan.className = 'kf-victim';
        vSpan.innerText = victim;

        row.append(kSpan, wSpan, vSpan);
    } else {
        const kSpan = document.createElement('span');
        kSpan.className = 'kf-killer';
        kSpan.innerText = killerOrMsg;
        row.appendChild(kSpan);
    }

    feed.appendChild(row);
    while (feed.children.length > 5) {
        feed.removeChild(feed.firstChild);
    }
    setTimeout(() => row.classList.add('kf-out'), 2750);
    setTimeout(() => row.remove(), 3000);
}

function updateKDDisplay() {}

function startSlide() {
    isSliding = true;
    isSprinting = false;
    slideTimer = SLIDE_DURATION;
    slideAirTime = 0;
    playerStance = 'SLIDE';
    eyeHeightSpring.setTarget(0.68);

    let fwd = Number(moveState.forward) - Number(moveState.backward);
    let right = Number(moveState.right) - Number(moveState.left);
    if (fwd === 0 && right === 0) fwd = 1;
    const len = Math.hypot(fwd, right) || 1;
    const slidePower = (window.BR && window.BR.active) ? 8.0 : 24.0;
    slideVel.set(-(right / len) * slidePower, 0, -(fwd / len) * slidePower);
    landingDip = -0.10;
    playSlideSound();
}

/* Ends a slide (naturally or cancelled) and starts the 5 s slide cooldown. */
function endSlide(resumeSprint = false) {
    if (!isSliding) return;
    isSliding = false;
    slideCooldown = SLIDE_COOLDOWN;
    playerStance = 'STAND';
    eyeHeightSpring.setTarget(1.6);
    if (resumeSprint && shiftHeld && !isADS) isSprinting = true;
}

/* Dolphin dive: launch forward + up from a sprint, land prone. */
function startDive() {
    const carry = isSliding ? Math.hypot(velocity.x, velocity.z) : 0;
    if (isSliding) endSlide();
    isDiving = true;
    isSprinting = false;
    diveAirTime = 0;
    playerStance = 'DIVE';
    eyeHeightSpring.setTarget(0.45);

    let fwd = Number(moveState.forward) - Number(moveState.backward);
    let right = Number(moveState.right) - Number(moveState.left);
    if (fwd === 0 && right === 0) fwd = 1;
    const len = Math.hypot(fwd, right) || 1;
    const baseDive = (window.BR && window.BR.active) ? 7.5 : DIVE_SPEED;
    const speed = Math.max(baseDive, Math.min(carry, baseDive * 1.25));
    diveVel.set(-(right / len) * speed, 0, -(fwd / len) * speed);
    velocity.set(diveVel.x, DIVE_UP_VEL, diveVel.z);
    isGrounded = false; canJump = false;
    landingDip = -0.06;
    playSlideSound(0.6);
}

function landDive() {
    isDiving = false;
    diveCooldown = DIVE_COOLDOWN;
    playerStance = 'PRONE';
    eyeHeightSpring.setTarget(0.45);
    // keep a bit of momentum so the landing skids instead of stopping dead
    velocity.x = diveVel.x * 0.45; velocity.z = diveVel.z * 0.45;
    landingDip = -0.2;
    cameraRecoilSpring.shove(new THREE.Vector3(0.05, 0, 0));
    playLandSound(1.2);
}

/* ============================================================================
   FOOTSTEP / MOVEMENT AUDIO (procedural, no extra assets)
   ============================================================================ */
let _noiseBuf = null;
function _getNoiseBuffer(ctx) {
    if (_noiseBuf && _noiseBuf.sampleRate === ctx.sampleRate) return _noiseBuf;
    const len = Math.floor(ctx.sampleRate * 0.6);
    _noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = _noiseBuf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return _noiseBuf;
}
function _sfxOut(ctx, pan) {
    const dest = (typeof masterGain !== 'undefined' && masterGain) ? masterGain : ctx.destination;
    if (pan && ctx.createStereoPanner) {
        const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(dest); return p;
    }
    return dest;
}
function _sfxVolScale() {
    // masterGain already applies the volume setting; only scale manually when routing to destination
    return (typeof masterGain !== 'undefined' && masterGain) ? 1 : (gameSettings.volume ?? 1);
}

/* vol: 0..1 loudness, pan: -1 (left) .. 1 (right), surface: 'concrete'|'wood'|'metal'|'dirt'|'water' */
function playFootstep(vol = 0.4, pan = 0, surface = 'concrete') {
    if (typeof audioCtx === 'undefined' || !audioCtx || vol <= 0.005) return;
    const ctx = audioCtx, t0 = ctx.currentTime, v = vol * _sfxVolScale();
    const out = _sfxOut(ctx, pan);
    let bpFreq = 520 + Math.random() * 380;
    let bpQ = 0.9;
    let heelStart = 95 + Math.random() * 20;
    if (surface === 'metal' || surface === 'steel') { bpFreq = 1150 + Math.random() * 450; bpQ = 2.6; heelStart = 180 + Math.random() * 30; }
    else if (surface === 'wood') { bpFreq = 360 + Math.random() * 220; bpQ = 1.4; heelStart = 125 + Math.random() * 25; }
    else if (surface === 'dirt' || surface === 'grass') { bpFreq = 410 + Math.random() * 240; bpQ = 0.65; heelStart = 75 + Math.random() * 15; }
    else if (surface === 'water') { bpFreq = 780 + Math.random() * 420; bpQ = 0.55; heelStart = 110; }
    // scuff: short filtered noise burst
    const src = ctx.createBufferSource(); src.buffer = _getNoiseBuffer(ctx);
    src.playbackRate.value = 0.85 + Math.random() * 0.3;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.value = bpFreq; bp.Q.value = bpQ;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.55 * v, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.11);
    src.connect(bp); bp.connect(g); g.connect(out);
    src.start(t0, Math.random() * 0.4); src.stop(t0 + 0.13);
    // heel thump: low sine drop
    const osc = ctx.createOscillator(); osc.type = 'sine';
    osc.frequency.setValueAtTime(heelStart, t0);
    osc.frequency.exponentialRampToValueAtTime(45, t0 + 0.07);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.5 * v, t0);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.08);
    osc.connect(og); og.connect(out);
    osc.start(t0); osc.stop(t0 + 0.09);
}
function playLandSound(intensity = 1) {
    playFootstep(Math.min(1, 0.45 * intensity));
    setTimeout(() => playFootstep(Math.min(1, 0.3 * intensity)), 35);
}
function playWaterSplashSound(vol = 0.5) {
    if (typeof audioCtx === 'undefined' || !audioCtx || vol <= 0.005) return;
    const ctx = audioCtx, t0 = ctx.currentTime, v = vol * _sfxVolScale();
    const out = _sfxOut(ctx, 0);
    const src = ctx.createBufferSource(); src.buffer = _getNoiseBuffer(ctx);
    src.playbackRate.value = 1.1 + Math.random() * 0.3;
    const bp = ctx.createBiquadFilter(); bp.type = 'lowpass';
    bp.frequency.setValueAtTime(1400, t0);
    bp.frequency.exponentialRampToValueAtTime(320, t0 + 0.25);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.6 * v, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);
    src.connect(bp); bp.connect(g); g.connect(out);
    src.start(t0, Math.random() * 0.4); src.stop(t0 + 0.3);
}
function playSlideSound(vol = 1) {
    if (typeof audioCtx === 'undefined' || !audioCtx) return;
    const ctx = audioCtx, t0 = ctx.currentTime, v = 0.35 * vol * _sfxVolScale();
    const src = ctx.createBufferSource(); src.buffer = _getNoiseBuffer(ctx);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1800, t0); lp.frequency.exponentialRampToValueAtTime(400, t0 + 0.55);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(v, t0 + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.58);
    src.connect(lp); lp.connect(g); g.connect(_sfxOut(ctx, 0));
    src.start(t0); src.stop(t0 + 0.6);
}
window.playFootstep = playFootstep;

let _footstepSide = 0;
function updateFootsteps(horizSpeed, moving, delta = 0.016) {
    if (!moving) {
        stepDistAccum = 0;
        return;
    }
    const strideMeters = isSprinting ? 2.15 : (playerStance === 'CROUCH' ? 1.25 : 1.65);
    stepDistAccum += Math.max(0, horizSpeed) * Math.max(0, delta);
    if (stepDistAccum >= strideMeters) {
        stepDistAccum %= strideMeters;
        _footstepSide = 1 - _footstepSide;
        let vol = isSprinting ? 0.55 : 0.36;
        if (playerStance === 'CROUCH') vol = 0.14;
        else if (playerStance === 'PRONE') vol = 0.06;
        if (isADS) vol *= 0.7;
        vol *= Math.min(1, 0.5 + horizSpeed / 10);
        playFootstep(vol, (_footstepSide ? 0.12 : -0.12), lastGroundSurface);
    }
}

/* ============================================================================
   MINIMAP (rotating, player-centred radar drawn on a 2D canvas)
   ============================================================================ */
const MINIMAP_RANGE = 38;      // metres from centre to edge
const MINIMAP_SHOW_ENEMIES = true;
const minimap = { canvas: null, ctx: null, layer: null, layerCount: -1, layerBuiltAt: 0, lastDraw: 0, size: 0 };

function buildMinimapLayer() {
    if (currentMapKey === 'citymap' && window.BR && window.BR.ui && window.BR.ui.aerialCanvas) {
        minimap.layer = window.BR.ui.aerialCanvas;
        minimap.layerCount = collidableObjects.length;
        minimap.layerBuiltAt = performance.now();
        return;
    }
    const PPM = 4; // pixels per metre in the cached layer
    const w = Math.max(1, Math.ceil((MAP_BOUNDS.maxX - MAP_BOUNDS.minX) * PPM));
    const h = Math.max(1, Math.ceil((MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ) * PPM));
    const layer = minimap.layer || document.createElement('canvas');
    layer.width = w; layer.height = h;
    const c = layer.getContext('2d');
    c.clearRect(0, 0, w, h);
    c.fillStyle = 'rgba(30, 41, 59, 0.55)'; c.fillRect(0, 0, w, h);
    const box = new THREE.Box3();
    const mapArea = (MAP_BOUNDS.maxX - MAP_BOUNDS.minX) * (MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ);
    const rects = [];
    const srcList = (typeof window !== 'undefined' && window.mapVisualMeshes && window.mapVisualMeshes.length)
        ? window.mapVisualMeshes
        : collidableObjects;
    for (let i = 0; i < srcList.length; i++) {
        const o = srcList[i];
        if (!o || (srcList === collidableObjects && i === 0)) continue; // index 0 is the ground plane
        if (o.userData && o.userData.isGroundPart) continue;
        const b = (o.userData && o.userData.worldBox) ? o.userData.worldBox : box.setFromObject(o);
        if (!b || b.isEmpty()) continue;
        const bw = b.max.x - b.min.x, bd = b.max.z - b.min.z, bh = b.max.y - b.min.y;
        if (bw * bd > mapArea * 0.4 || bh < 0.25) continue; // skip floors / terrain slabs
        rects.push([b.min.x, b.min.z, bw, bd, b.max.y]);
    }
    rects.sort((a, b) => a[4] - b[4]); // draw tall objects on top
    for (const [x, z, bw, bd, top] of rects) {
        const t = Math.min(1, top / 8);
        const l = Math.round(70 + t * 110);
        c.fillStyle = `rgba(${l}, ${l + 8}, ${l + 22}, 0.92)`;
        c.fillRect((x - MAP_BOUNDS.minX) * PPM, (z - MAP_BOUNDS.minZ) * PPM, Math.max(1, bw * PPM), Math.max(1, bd * PPM));
    }
    c.strokeStyle = 'rgba(148, 163, 184, 0.6)'; c.lineWidth = 3; c.strokeRect(1.5, 1.5, w - 3, h - 3);
    minimap.layer = layer; minimap.layerCount = collidableObjects.length; minimap.layerBuiltAt = performance.now();
}

function updateMinimap() {
    if (!minimap.canvas) {
        minimap.canvas = document.getElementById('minimap-canvas');
        if (!minimap.canvas) return;
        minimap.ctx = minimap.canvas.getContext('2d');
    }
    const now = performance.now();
    if (now - minimap.lastDraw < 33) return; // ~30 Hz is plenty
    minimap.lastDraw = now;

    const cv = minimap.canvas, ctx = minimap.ctx;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssSize = cv.clientWidth || 170;
    if (minimap.size !== cssSize * dpr) { minimap.size = cssSize * dpr; cv.width = cv.height = minimap.size; }
    if ((minimap.layerCount !== collidableObjects.length && now - minimap.layerBuiltAt > 1500) || !minimap.layer) buildMinimapLayer();

    const S = minimap.size, R = S / 2, scale = R / MINIMAP_RANGE;
    const p = controls.getObject().position, yaw = controls.yawObject.rotation.y;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, S, S);
    ctx.save();
    ctx.beginPath(); ctx.arc(R, R, R - 1, 0, Math.PI * 2); ctx.clip();
    ctx.fillStyle = 'rgba(8, 11, 16, 0.80)'; ctx.fillRect(0, 0, S, S);

    // world -> minimap: centre on player, rotate so view direction points up
    ctx.translate(R, R); ctx.rotate(yaw); ctx.scale(scale, scale); ctx.translate(-p.x, -p.z);
    if (minimap.layer) ctx.drawImage(minimap.layer, MAP_BOUNDS.minX, MAP_BOUNDS.minZ, MAP_BOUNDS.maxX - MAP_BOUNDS.minX, MAP_BOUNDS.maxZ - MAP_BOUNDS.minZ);

    const offRangeBlips = [];
    if (MINIMAP_SHOW_ENEMIES && typeof bots !== 'undefined') {
        const dotR = 3.2 * dpr / scale;
        for (const b of bots) {
            if (!b || !b.mesh || !b.mesh.visible || b.state === 'RAGDOLL' || b.ragdolling) continue;
            if (!b.isRemote && !botsEnabled) continue;
            const bp = b.mesh.position;
            const dx = bp.x - p.x, dz = bp.z - p.z;
            const d2 = dx * dx + dz * dz;
            if (d2 > MINIMAP_RANGE * MINIMAP_RANGE) {
                if (d2 <= 65 * 65) offRangeBlips.push({ dx, dz, color: b.netTarget ? '#f97316' : '#FF3B4E' });
                continue;
            }
            ctx.fillStyle = b.netTarget ? '#f97316' : '#FF3B4E'; // orange = remote player, crimson = AI bot
            ctx.beginPath(); ctx.arc(bp.x, bp.z, dotR, 0, Math.PI * 2); ctx.fill();
        }
    }
    if (typeof window.drawMinimapCircles === 'function') window.drawMinimapCircles(ctx, scale, p.x, p.z);
    ctx.restore();

    // concentric range rings (15m / 30m) + clamped off-range hostile triangles + view cone + player chevron
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)'; ctx.lineWidth = 1 * dpr;
    ctx.beginPath(); ctx.arc(R, R, 15 * scale, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(R, R, 30 * scale, 0, Math.PI * 2); ctx.stroke();

    const cosY = Math.cos(yaw), sinY = Math.sin(yaw);
    for (let i = 0; i < offRangeBlips.length; i++) {
        const bl = offRangeBlips[i];
        const rx = bl.dx * cosY - bl.dz * sinY;
        const rz = bl.dx * sinY + bl.dz * cosY;
        const ang = Math.atan2(rx, -rz);
        const rimR = R - 6 * dpr;
        const bx = R + Math.sin(ang) * rimR, by = R - Math.cos(ang) * rimR;
        ctx.save();
        ctx.translate(bx, by); ctx.rotate(ang);
        ctx.fillStyle = bl.color;
        ctx.beginPath();
        ctx.moveTo(0, -3.5 * dpr); ctx.lineTo(3 * dpr, 2.5 * dpr); ctx.lineTo(-3 * dpr, 2.5 * dpr);
        ctx.closePath(); ctx.fill();
        ctx.restore();
    }

    const fovHalf = THREE.MathUtils.degToRad((camera.fov * camera.aspect) / 2);
    const g = ctx.createRadialGradient(R, R, 0, R, R, R * 0.7);
    g.addColorStop(0, 'rgba(0, 255, 200, 0.24)'); g.addColorStop(1, 'rgba(0, 255, 200, 0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.moveTo(R, R); ctx.arc(R, R, R * 0.7, -Math.PI / 2 - Math.min(fovHalf, 1.2), -Math.PI / 2 + Math.min(fovHalf, 1.2)); ctx.closePath(); ctx.fill();
    const a = 7 * dpr;
    ctx.fillStyle = '#00FFC8'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath(); ctx.moveTo(R, R - a); ctx.lineTo(R + a * 0.7, R + a * 0.7); ctx.lineTo(R, R + a * 0.3); ctx.lineTo(R - a * 0.7, R + a * 0.7); ctx.closePath();
    ctx.fill(); ctx.stroke();

    // cardinal markers on the rim (N bright, E/S/W muted)
    const cardinals = [
        { lbl: 'N', ang: 0, color: '#00FFC8' },
        { lbl: 'E', ang: Math.PI * 0.5, color: 'rgba(255,255,255,0.48)' },
        { lbl: 'S', ang: Math.PI, color: 'rgba(255,255,255,0.48)' },
        { lbl: 'W', ang: -Math.PI * 0.5, color: 'rgba(255,255,255,0.48)' }
    ];
    ctx.font = `700 ${9 * dpr}px monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i < cardinals.length; i++) {
        const c = cardinals[i];
        const aRim = yaw + c.ang;
        const nx = R + Math.sin(aRim) * (R - 9 * dpr), ny = R - Math.cos(aRim) * (R - 9 * dpr);
        ctx.fillStyle = c.color; ctx.fillText(c.lbl, nx, ny);
    }
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.20)'; ctx.lineWidth = 1.5 * dpr;
    ctx.beginPath(); ctx.arc(R, R, R - dpr, 0, Math.PI * 2); ctx.stroke();

    // movement ability cooldowns with recharge fill
    const setCd = (id, label, cd, maxCd) => {
        const el = document.getElementById(id); if (!el) return;
        const txt = cd > 0 ? `${label} ${cd.toFixed(1)}s` : `${label} READY`;
        if (el.textContent !== txt) el.textContent = txt;
        el.classList.toggle('ready', cd <= 0);
        const fill = cd <= 0 ? 1 : Math.max(0, Math.min(1, 1 - (cd / Math.max(0.1, maxCd))));
        el.style.setProperty('--cd-fill', fill.toFixed(2));
    };
    setCd('cd-slide', 'SLIDE', isSliding ? SLIDE_COOLDOWN : slideCooldown, SLIDE_COOLDOWN);
    setCd('cd-dive', 'DIVE', isDiving ? DIVE_COOLDOWN : diveCooldown, DIVE_COOLDOWN);
}

const _waterRayDown = new THREE.Raycaster();
_waterRayDown.firstHitOnly = true;
const _waterRayUp = new THREE.Raycaster();
_waterRayUp.firstHitOnly = true;
const _dirWaterDown = new THREE.Vector3(0, -1, 0);
const _dirWaterUp = new THREE.Vector3(0, 1, 0);
const _waterOrigin = new THREE.Vector3();

function checkWaterStatus(playerObj, curEyeH) {
    if (!waterObjects || waterObjects.length === 0) {
        return { inWater: false, headSubmerged: false, surfaceY: 0 };
    }

    const eyeY = playerObj.position.y;
    const footY = eyeY - curEyeH;

    // 1. Ray downwards from slightly above eyes down past feet
    _waterOrigin.set(playerObj.position.x, eyeY + 0.5, playerObj.position.z);
    _waterRayDown.set(_waterOrigin, _dirWaterDown);
    _waterRayDown.near = 0;
    _waterRayDown.far = curEyeH + 0.8;
    const hitsDown = _waterRayDown.intersectObjects(waterObjects, false);

    if (hitsDown.length > 0) {
        const surfY = hitsDown[0].point.y;
        if (surfY >= footY - 0.15) {
            return {
                inWater: true,
                headSubmerged: eyeY < surfY - 0.05,
                surfaceY: surfY
            };
        }
    }

    // 2. If head is submerged deep underwater, cast ray upwards from eye level
    _waterOrigin.set(playerObj.position.x, eyeY, playerObj.position.z);
    _waterRayUp.set(_waterOrigin, _dirWaterUp);
    _waterRayUp.near = 0;
    _waterRayUp.far = 18.0;
    const hitsUp = _waterRayUp.intersectObjects(waterObjects, false);

    if (hitsUp.length > 0) {
        const surfY = hitsUp[0].point.y;
        const ceilHits = _waterRayUp.intersectObjects(collidableObjects, false);
        if (ceilHits.length === 0 || ceilHits[0].distance > hitsUp[0].distance) {
            return {
                inWater: true,
                headSubmerged: true,
                surfaceY: surfY
            };
        }
    }

    return { inWater: false, headSubmerged: false, surfaceY: 0 };
}

/* ============================================================================
   ROBUST STEP-UP STAIR CLIMBING & CONTINUOUS COLLISION SYSTEM
   ============================================================================ */
const PLAYER_MAX_STEP_HEIGHT = 0.50; // Maximum step/stair height player can smoothly climb (handles 0.20m to 0.50m)
const _groundWorldNormal = new THREE.Vector3();
const _radialNormal = new THREE.Vector3();
const _ceilingNormal = new THREE.Vector3();

function isWalkableFloorNormal(hit) {
    if (!hit || !hit.face) return true;
    if (hit.object && hit.object.matrixWorld) {
        _groundWorldNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
        return Math.abs(_groundWorldNormal.y) >= 0.50; // surfaces tilted up to ~60 deg from vertical are walkable (both front & back winding)
    }
    return Math.abs(hit.face.normal.y) >= 0.50;
}

const _radialOrigin = new THREE.Vector3();
const _radialDir = new THREE.Vector3();
const _radialHeights = [];
let _radialFrame = 0;

// High-performance 8-angle octagonal cylinder (standard FPS collision geometry)
const RADIAL_COLLISION_ANGLES = [0, 0.785398, 1.570796, 2.356194, 3.141593, 3.926991, 4.712389, 5.497787];

function resolveRadialCollisions(playerObj, curEyeH) {
    _radialFrame = (_radialFrame + 1) | 0;
    const idle = isGrounded && !isSliding && !isDiving && (velocity.x * velocity.x + velocity.z * velocity.z) < 0.01;
    if (idle && (_radialFrame & 3) !== 0) return;

    const footY = playerObj.position.y - curEyeH;
    const checkHeights = _radialHeights;
    checkHeights.length = 0;

    // Check 2 strategic heights:
    // 1. Waist: footY + PLAYER_MAX_STEP_HEIGHT + 0.10 (strictly clears stair risers/steps)
    checkHeights.push(footY + PLAYER_MAX_STEP_HEIGHT + 0.10);
    // 2. Chest/shoulders:
    checkHeights.push(footY + Math.max(PLAYER_MAX_STEP_HEIGHT + 0.35, curEyeH * 0.72));

    const animatingDoorActive = hasAnyAnimatingDoor();
    radialRay.firstHitOnly = !animatingDoorActive;

    // Pass 1: standard radial check
    let anyPushed = false;
    for (let h = 0; h < checkHeights.length; h++) {
        _radialOrigin.set(playerObj.position.x, checkHeights[h], playerObj.position.z);
        for (let i = 0; i < RADIAL_COLLISION_ANGLES.length; i++) {
            const ang = RADIAL_COLLISION_ANGLES[i];
            _radialDir.set(Math.sin(ang), 0, Math.cos(ang));
            radialRay.set(_radialOrigin, _radialDir);
            radialRay.near = 0.01;
            radialRay.far = PLAYER_RADIUS;
            const hits = radialRay.intersectObjects(collidableObjects, false);
            if (hits && hits.length > 0) {
                let hit = null;
                for (let k = 0; k < hits.length; k++) {
                    const cand = hits[k];
                    if (cand.object && cand.object.userData && cand.object.userData.isGroundPart) continue;
                    if (isAnimatingDoorHit(cand)) continue;
                    hit = cand;
                    break;
                }
                if (!hit) continue;
                if (hit.face) {
                    let ny = hit.face.normal.y;
                    if (hit.object && hit.object.matrixWorld) {
                        _radialNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
                        ny = _radialNormal.y;
                    }
                    if (Math.abs(ny) > 0.72) continue; // ignore horizontal planes
                }
                const pen = PLAYER_RADIUS - hit.distance;
                if (pen > 0.001) {
                    playerObj.position.addScaledVector(_radialDir, -pen);
                    anyPushed = true;
                }
            }
        }
    }

    // Pass 2: only if a wall actually pushed the player in Pass 1 (relaxation)
    if (anyPushed) {
        for (let h = 0; h < checkHeights.length; h++) {
            _radialOrigin.set(playerObj.position.x, checkHeights[h], playerObj.position.z);
            for (let i = 0; i < RADIAL_COLLISION_ANGLES.length; i++) {
                const ang = RADIAL_COLLISION_ANGLES[i];
                _radialDir.set(Math.sin(ang), 0, Math.cos(ang));
                radialRay.set(_radialOrigin, _radialDir);
                radialRay.near = 0.01;
                radialRay.far = PLAYER_RADIUS;
                const hits = radialRay.intersectObjects(collidableObjects, false);
                if (hits && hits.length > 0) {
                    let hit = null;
                    for (let k = 0; k < hits.length; k++) {
                        const cand = hits[k];
                        if (cand.object && cand.object.userData && cand.object.userData.isGroundPart) continue;
                        if (isAnimatingDoorHit(cand)) continue;
                        hit = cand;
                        break;
                    }
                    if (!hit) continue;
                    if (hit.face) {
                        let ny = hit.face.normal.y;
                        if (hit.object && hit.object.matrixWorld) {
                            _radialNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
                            ny = _radialNormal.y;
                        }
                        if (Math.abs(ny) > 0.72) continue;
                    }
                    const pen = PLAYER_RADIUS - hit.distance;
                    if (pen > 0.001) {
                        playerObj.position.addScaledVector(_radialDir, -pen);
                    }
                }
            }
        }
    }
}

const _ceilingRay = new THREE.Raycaster();
_ceilingRay.firstHitOnly = true;
const _ceilingUp = new THREE.Vector3(0, 1, 0);
const _ceilingProbe = new THREE.Vector3();
const PLAYER_HEAD_OFFSET = 0.20;
const CEILING_OFFSETS = [
    [0, 0],
    [0.22, 0],
    [-0.22, 0],
    [0, 0.22],
    [0, -0.22]
];

function resolveCeilingCollision(playerObj, curEyeH, upwardMove) {
    if (!collidableObjects || !collidableObjects.length) return false;
    const curEyeY = playerObj.position.y;
    const maxProbe = PLAYER_HEAD_OFFSET + Math.max(0, upwardMove) + 0.15;
    let lowestCeilingY = 1e9;
    let hitFound = false;

    for (let i = 0; i < CEILING_OFFSETS.length; i++) {
        const off = CEILING_OFFSETS[i];
        _ceilingProbe.set(playerObj.position.x + off[0], curEyeY, playerObj.position.z + off[1]);
        _ceilingRay.set(_ceilingProbe, _ceilingUp);
        _ceilingRay.near = 0.01;
        _ceilingRay.far = maxProbe;

        _ceilingRay.firstHitOnly = !hasAnyAnimatingDoor();
        const hits = _ceilingRay.intersectObjects(collidableObjects, false);
        if (hits && hits.length > 0) {
            let hit = null;
            for (let k = 0; k < hits.length; k++) {
                const cand = hits[k];
                if (cand.object && cand.object.userData && cand.object.userData.isGroundPart) continue;
                if (isAnimatingDoorHit(cand)) continue;
                hit = cand;
                break;
            }
            if (!hit) continue;
            if (hit.face) {
                let ny = hit.face.normal.y;
                if (hit.object && hit.object.matrixWorld) {
                    _ceilingNormal.copy(hit.face.normal).transformDirection(hit.object.matrixWorld);
                    ny = _ceilingNormal.y;
                }
                if (ny > 0.40) continue;
            }
            const hitY = hit.point.y;
            if (hitY < lowestCeilingY) {
                lowestCeilingY = hitY;
                hitFound = true;
            }
        }
    }

    if (hitFound) {
        const maxAllowedEyeY = lowestCeilingY - PLAYER_HEAD_OFFSET;
        if (playerObj.position.y + upwardMove >= maxAllowedEyeY) {
            playerObj.position.y = Math.min(playerObj.position.y + upwardMove, maxAllowedEyeY);
            if (velocity.y > 0) velocity.y = 0;
            return true;
        }
    }
    return false;
}

/* --- Continuous Collision Detection (CCD) Ground Probe & Stair Step-Up/Down --- */
const _groundRay = new THREE.Raycaster();
_groundRay.firstHitOnly = false;
const _groundDown = new THREE.Vector3(0, -1, 0);
const _groundProbe = new THREE.Vector3();
const GROUND_OFFSETS = [
    [0, 0],
    [0.20, 0],
    [-0.20, 0],
    [0, 0.20],
    [0, -0.20]
];

function resolveGroundCollision(playerObj, curEyeH, downwardMove) {
    const curFeetY = playerObj.position.y - curEyeH;
    const isHeroicGround = !!(window.Heroic && window.Heroic.active && typeof window.Heroic.getArenaFloorY === 'function');
    const heroicFloorY = isHeroicGround ? window.Heroic.getArenaFloorY() : null;
    const baseFloorY = (typeof heroicFloorY === 'number')
        ? heroicFloorY
        : ((currentMapConfig && currentMapConfig.floorY !== undefined) ? currentMapConfig.floorY : 0.0);

    if (!collidableObjects || !collidableObjects.length) {
        if (curFeetY - downwardMove <= baseFloorY) {
            playerObj.position.y = baseFloorY + curEyeH;
            return { landed: true, floorY: baseFloorY, hitFound: true };
        }
        playerObj.position.y -= downwardMove;
        return { landed: false, floorY: baseFloorY, hitFound: false };
    }

    const probeUpMargin = PLAYER_MAX_STEP_HEIGHT + 0.04;
    const extraDown = isGrounded ? (PLAYER_MAX_STEP_HEIGHT + 0.25) : 0.40;
    const probeRayLen = probeUpMargin + downwardMove + extraDown;
    let highestFloorY = -1e9;
    let hitFound = false;

    _groundRay.firstHitOnly = false;

    // Fast path: probe center first
    for (let i = 0; i < GROUND_OFFSETS.length; i++) {
        const off = GROUND_OFFSETS[i];
        _groundProbe.set(playerObj.position.x + off[0], curFeetY + probeUpMargin, playerObj.position.z + off[1]);
        _groundRay.set(_groundProbe, _groundDown);
        _groundRay.near = 0.0;
        _groundRay.far = probeRayLen;

        const hits = _groundRay.intersectObjects(collidableObjects, false);
        if (hits && hits.length > 0) {
            for (let k = 0; k < hits.length; k++) {
                const hit = hits[k];
                if (isAnimatingDoorHit(hit)) continue;
                const hitPtY = hit.point.y;
                if (hitPtY > curFeetY + PLAYER_MAX_STEP_HEIGHT + 0.02) continue;
                if (!isWalkableFloorNormal(hit)) continue;

                if (hitPtY > highestFloorY) {
                    highestFloorY = hitPtY;
                    hitFound = true;
                    if (hit.object && typeof surfaceKindFromObject === 'function') {
                        lastGroundSurface = surfaceKindFromObject(hit.object);
                    }
                }
            }
        }
        // If center probe hit solid ground within 0.06m of feet and player is grounded, skip corner probes
        if (i === 0 && hitFound && isGrounded && Math.abs(curFeetY - highestFloorY) < 0.06 && velocity.y <= 0) {
            break;
        }
    }

    if (baseFloorY > highestFloorY) {
        highestFloorY = baseFloorY;
        hitFound = true;
    }

    const targetFeetY = curFeetY - downwardMove;

    // 1. Step-Up onto stairs / blocks:
    if (hitFound && highestFloorY > curFeetY && (highestFloorY - curFeetY) <= PLAYER_MAX_STEP_HEIGHT) {
        playerObj.position.y = highestFloorY + curEyeH;
        return { landed: true, floorY: highestFloorY, hitFound: true };
    }

    // 2. Normal landing / flat ground:
    if (hitFound && targetFeetY <= highestFloorY + 0.05) {
        playerObj.position.y = highestFloorY + curEyeH;
        return { landed: true, floorY: highestFloorY, hitFound: true };
    }

    // 3. Step-Down snap (walking down stairs):
    if (hitFound && isGrounded && velocity.y <= 0 && (curFeetY - highestFloorY) <= (PLAYER_MAX_STEP_HEIGHT + 0.15)) {
        playerObj.position.y = highestFloorY + curEyeH;
        return { landed: true, floorY: highestFloorY, hitFound: true };
    }

    // 4. Airborne / Free falling:
    playerObj.position.y -= downwardMove;
    return { landed: false, floorY: (hitFound ? highestFloorY : baseFloorY), hitFound: hitFound };
}

/* --- Main Logic Loop --- */
const ADS_CLOSER_EXCLUDED_WEAPONS = new Set(['m4a1', 'mp5k', 'AWP', 'barrett', 'svd', 'mosin', 'lynx', 'm200', 'trg42', 'dsr1']);
function renderSceneWithGunLayer() {
    if (gunLayerDirty) {
        assignGunViewmodelLayer(gunGroup);
        if (typeof utilityViewGroup !== 'undefined' && utilityViewGroup) {
            assignGunViewmodelLayer(utilityViewGroup);
        }
        gunLayerDirty = false;
    }

    // Pass 1: Render Layer 0 (Player POV & World)
    camera.layers.set(PLAYER_POV_LAYER);
    renderer.autoClear = true;
    renderer.render(scene, camera);

    // Sync gunCamera FOV smoothly via adsSpring
    const hasOptic = currentLoadout && currentLoadout.scope && currentLoadout.scope !== 'none' && currentLoadout.scope !== 'iron';
    const useCloserIronSightZoom = !hasOptic && !ADS_CLOSER_EXCLUDED_WEAPONS.has(currentWeaponKey);
    const isMeleeEquipped = currentWeapon && currentWeapon.type === 'MELEE';
    const adsT = THREE.MathUtils.clamp(adsSpring.position, 0, 1);
    const targetGunFov = isMeleeEquipped
        ? Math.min(camera.fov, 76)
        : (useCloserIronSightZoom ? THREE.MathUtils.lerp(camera.fov, camera.fov * 0.72, adsT) : camera.fov);
    if (Math.abs(gunCamera.fov - targetGunFov) > 0.01 || Math.abs(gunCamera.aspect - camera.aspect) > 0.0001) {
        gunCamera.fov = targetGunFov;
        gunCamera.aspect = camera.aspect;
        gunCamera.updateProjectionMatrix();
    }

    // Pass 2: Clear depth buffer and render Layer 1 (Gun Viewmodel) on top of Player POV
    const prevBg = scene.background;
    const prevFog = scene.fog;
    scene.background = null;
    scene.fog = null;
    renderer.autoClear = false;
    renderer.clearDepth();
    renderer.render(scene, gunCamera);
    scene.background = prevBg;
    scene.fog = prevFog;
    renderer.autoClear = true;
}
window.renderSceneWithGunLayer = renderSceneWithGunLayer;

function animate() {
    requestAnimationFrame(animate);
    if (typeof window.updateHackusationSkinColor === 'function') window.updateHackusationSkinColor();
    if (window.BR && window.BR.state === 'LOADING') {
        clock.getDelta();
        return;
    }
    if (!playerHasDeployed && !(window.BR && window.BR.active) && !(window.Heroic && window.Heroic.active)) {
        clock.getDelta();
        return;
    }
    const rawDelta = Math.min(clock.getDelta(), 0.1);
    const delta = window.__viewmodelFreeze ? 0 : rawDelta; // debug pose freeze: keep rendering the same frame
    updateBallistics(delta);
    updateFeedbackPools(delta);
    updateGlassShards(delta);
    updateGrenades(delta);
    if (typeof updateRangeTargets === 'function') updateRangeTargets(delta);
    if (typeof updateWeaponAnim === 'function') updateWeaponAnim(delta);
    updateShellReloadVisual(delta);
    updateMelee(delta);
    updateInspect(delta);
    if (typeof updateDoors === 'function') updateDoors(delta);
    if (typeof updateDaylightCycle === 'function') updateDaylightCycle(delta);
    if (typeof window.updateBattleRoyale === 'function') {
        try { window.updateBattleRoyale(delta); } catch (e) { console.error('[BR] Update error:', e); }
    }
    if (window.Heroic && window.Heroic.active && typeof window.Heroic.update === 'function') {
        try { window.Heroic.update(delta); } catch (e) { console.error('[Heroic] Update error:', e); }
    }

    const postMatchFreeze = Boolean((window.PostMatch && window.PostMatch.active) || tdmMatchEnded || (typeof GunGame !== 'undefined' && GunGame && GunGame.matchEnded));
    if (playerHasDeployed && !postMatchFreeze && !(window.BR && window.BR.active) && !(window.Heroic && window.Heroic.active)) {
        updateMatchTimerHUD(delta);
    }
    const heroicLocked = Boolean(window.Heroic && window.Heroic.active && typeof window.Heroic.isMovementLocked === 'function' && window.Heroic.isMovementLocked());
    const matchActive = !postMatchFreeze && ((playerHasDeployed && !isDead) || (window.BR && window.BR.active && window.BR.state !== 'ENDED') || (window.Heroic && window.Heroic.active));

    if (matchActive) {
        if (!controls.isLocked || heroicLocked) {
            // When paused or in Heroic Preview/Draft/RoundEnd, lock movement & fire input cleanly.
            moveState.forward = false;
            moveState.backward = false;
            moveState.left = false;
            moveState.right = false;
            window.isMouseDown = false;
            isADS = false;
        }

        // Battle Royale spectator camera: follow alive survivors smoothly while the match continues.
        if (window.BR && typeof window.BR.isPlayerSpectating === 'function' && window.BR.isPlayerSpectating()) {
            window.BR.updateSpectator(delta);
            bots.forEach(bot => {
                if (bot.isRemote || bot.brMode) bot.update(delta, controls.getObject().position);
            });
            updateMinimap();
            updateDynamicResolution();
            renderSceneWithGunLayer();
            return;
        }
        // Battle Royale flight phase: the BR engine owns player motion (plane / freefall / parachute).
        // Normal player physics, weapons and collisions are bypassed while in the air.
        if (window.BR && typeof window.BR.isPlayerInFlight === 'function' && window.BR.isPlayerInFlight()) {
            window.BR.updatePlayerFlight(delta);
            bots.forEach(bot => {
                if (bot.isRemote || bot.brMode) bot.update(delta, controls.getObject().position);
            });
            updateMinimap();
            updateDynamicResolution();
            renderSceneWithGunLayer();
            return;
        }
        if (controls.isLocked) {
            if (typeof updateDoorPrompt === 'function') updateDoorPrompt();
            if (slideCooldown > 0 && !isSliding) slideCooldown = Math.max(0, slideCooldown - delta);
            if (diveCooldown > 0 && !isDiving) diveCooldown = Math.max(0, diveCooldown - delta);

            if (currentFireMode === FireMode.AUTO && window.isMouseDown) shoot();
            else if (currentFireMode === FireMode.BURST && burstShotsRemaining > 0) shoot();
            if (queuedShot && performance.now() >= sprintFireReadyAt) { queuedShot = false; if (currentWeapon && currentWeapon.isBoltAction) shoot(); }
            if (sprintCancelledByFire && shiftHeld && !isSprinting && !isSliding && !isVaulting && !window.isMouseDown && !queuedShot && !isADS && playerStance === 'STAND' && performance.now() >= sprintFireReadyAt && performance.now() >= sprintResumeAt) {
                isSprinting = true; sprintCancelledByFire = false;
            }
        }

        if (pendingBoltCycle && !isADS && currentWeapon && currentWeapon.isBoltAction && !isReloading && !isDead && !isBoltCycling) {
            pendingBoltCycle = false;
            if (typeof playBoltActionSound === 'function') playBoltActionSound();
            startBoltActionSequence();
        }

        let boltOffsetX = 0, boltOffsetY = 0, boltOffsetZ = 0;
        let boltRotX = 0, boltRotY = 0, boltRotZ = 0;
        if (isBoltCycling) {
            boltCycleTimer += delta;
            const p = Math.min(1, boltCycleTimer / getBoltCycleDuration());
            const env = Math.sin(p * Math.PI);
            const pullBack = p > 0.22 && p < 0.78 ? Math.sin(((p - 0.22) / 0.56) * Math.PI) : 0;
            const isDsr = currentWeaponKey === 'dsr1' || currentWeaponKey === 'dsr' || currentWeaponKey === 'dsr-1' || currentWeaponKey === 'dsr_1';
            if (isDsr) {
                boltOffsetX = -0.015 * env; boltOffsetY = -0.004 * env + 0.004 * pullBack; boltOffsetZ = 0.015 * pullBack;
                boltRotZ = -0.08 * env; boltRotX = 0.04 * env + 0.02 * pullBack; boltRotY = 0.08 * env;
            } else if (currentWeaponKey === 'trg42' || currentWeaponKey === 'm200') {
                boltOffsetX = -0.025 * env; boltOffsetY = -0.005 * env + 0.006 * pullBack; boltOffsetZ = 0.02 * pullBack;
                boltRotZ = 0.22 * env; boltRotX = 0.06 * env + 0.04 * pullBack; boltRotY = 0.20 * env;
            } else {
                boltOffsetX = -0.055 * env; boltOffsetY = -0.035 * env + 0.02 * pullBack; boltOffsetZ = 0.085 * pullBack;
                boltRotZ = -0.42 * env; boltRotX = 0.18 * env + 0.12 * pullBack; boltRotY = 0.10 * env;
            }
            const boltNode = customGunMesh && (currentWeaponKey === 'AWP'
                ? (customGunMesh.getObjectByName('Object_26') || customGunMesh.getObjectByName('object_26'))
                : null);
            if (boltNode) {
                const boltLift = p < 0.10 ? 0 : p < 0.24 ? (p - 0.10) / 0.14 : p < 0.76 ? 1 : p < 0.90 ? 1 - (p - 0.76) / 0.14 : 0;
                boltNode.rotation.y = -boltLift * 1.05; boltNode.position.y = -pullBack * 7.5;
            }
            if (p >= 1) {
                isBoltCycling = false;
                if (boltNode) {
                    boltNode.rotation.y = 0; boltNode.position.y = 0;
                }
                if (wasRMBHeldDuringBolt && !isReloading && !isDead) { isADS = true; adsStartTime = performance.now(); }
            }
        }

        const swayFollow = isADS ? 36 : 18;
        const swayDecay = isADS ? 48 : 22;
        mouseSwayX = THREE.MathUtils.lerp(mouseSwayX, targetMouseSwayX, Math.min(1, delta * swayFollow));
        mouseSwayY = THREE.MathUtils.lerp(mouseSwayY, targetMouseSwayY, Math.min(1, delta * swayFollow));
        targetMouseSwayX = THREE.MathUtils.lerp(targetMouseSwayX, 0, Math.min(1, delta * swayDecay));
        targetMouseSwayY = THREE.MathUtils.lerp(targetMouseSwayY, 0, Math.min(1, delta * swayDecay));

        const horizSpeed = Math.sqrt(velocity.x * velocity.x + velocity.z * velocity.z);
        lastHorizSpeed = horizSpeed;
        const hxFrameStats = (window.Heroic && window.Heroic.active && window.Heroic.getPlayerStats) ? window.Heroic.getPlayerStats() : null;
        const hxGhostSilent = Boolean(hxFrameStats && hxFrameStats.flags && hxFrameStats.flags.ghost);
        if (horizSpeed > 0.5 && isGrounded && !isSliding && !isVaulting && !isDiving) {
            walkTime += delta * (isSprinting ? 15 : 9);
            if (!hxGhostSilent) updateFootsteps(horizSpeed, true, delta);
        } else {
            walkTime = THREE.MathUtils.lerp(walkTime, 0, delta * 5);
            updateFootsteps(horizSpeed, false, delta);
        }

        const adsBobK = isADS ? 0.04 : 1.0;
        const bobX = Math.sin(walkTime) * (isSprinting ? 0.022 : 0.011) * adsBobK;
        const bobY = Math.cos(walkTime * 2) * (isSprinting ? 0.018 : 0.008) * adsBobK;
        const sprintCarryAngle = (isSprinting && horizSpeed > 2 && !isADS && !isBoltCycling) ? Math.PI / 7 : 0;
        const sprintCarryX = (isSprinting && horizSpeed > 2 && !isADS && !isBoltCycling) ? 0.05 : 0;
        const slideGunTiltZ = ((isSliding || isDiving) && !isADS) ? 0.32 : 0;
        const slideGunOffsetY = ((isSliding || isDiving) && !isADS) ? -0.05 : 0;

        // Faster recoil spring recovery while aiming down sights
        const adsRecStep = isADS ? delta * 1.95 : delta;
        const recoilPos = recoilPosSpring.update(adsRecStep);
        const recoilRot = recoilRotSpring.update(adsRecStep);
        const camRecoil = cameraRecoilSpring.update(isADS ? delta * 1.45 : delta);

        const adsK = isADS ? 0.12 : 1.0;
        const adsTuneData = customGunMesh && customGunMesh.userData ? customGunMesh.userData : {};
        const adsAimY = adsTuneData.adsAimY ?? 0.10;
        const adsX = isADS ? (adsTuneData.adsX ?? 0) : 0;
        const adsZ = isADS ? (adsTuneData.adsZ ?? -0.12) : -0.25;
        const hipX = adsTuneData.hipX ?? 0.2;
        const hipY = adsTuneData.hipY ?? -0.22;
        const hipZ = adsTuneData.hipZ ?? -0.4;
        const hipRotX = isADS ? 0 : (adsTuneData.hipRotX ?? 0);
        const adsSightLock = isADS ? 0.24 : 1.0;

        // Rocket launcher reload pose: dip and cant the launcher while the fresh missile is slid
        // into the tube (weaponAnim.pose is the 0 -> 1 -> 0 reload envelope computed in gunsLoad).
        const rpgReloadPose = (currentWeaponKey === 'rpg' && weaponAnim && typeof weaponAnim.pose === 'number') ? weaponAnim.pose : 0;

        const targetBaseX = (isADS ? adsX : hipX) + sprintCarryX + boltOffsetX + bobX - mouseSwayX * adsK - rpgReloadPose * 0.03;
        const targetBaseY = (isADS ? -adsAimY : hipY) + landingDip * (isADS ? 0.25 : 1.0) + slideGunOffsetY + boltOffsetY + bobY - mouseSwayY * adsK - rpgReloadPose * 0.07;
        const targetBaseZ = (isADS ? adsZ : hipZ) + boltOffsetZ + rpgReloadPose * 0.05;

        const targetRotX = mouseSwayY * 1.5 * adsK + Math.cos(walkTime * 2) * 0.02 * adsBobK + sprintCarryAngle + boltRotX + rpgReloadPose * 0.16 + hipRotX;
        const targetRotY = mouseSwayX * 1.5 * adsK + Math.sin(walkTime) * 0.03 * adsBobK - sprintCarryAngle * 0.6 + boltRotY - rpgReloadPose * 0.10;
        const targetRotZ = -bobX * 1.5 - mouseSwayX * 2.2 * adsK + cameraRoll * 0.8 * adsK + slideGunTiltZ + boltRotZ + rpgReloadPose * 0.24;

        const adsSpeedMult = getCombinedAdsSpeedMult();
        adsSpring.setTarget(isADS && !isBoltCycling ? 1 : 0);
        adsSpring.update(delta * adsSpeedMult);
        const fovKickVal = fovKickSpring.update(delta);

        const gunLerp = Math.min(1, delta * (isADS ? 30 : 14) * adsSpeedMult);
        const gunLerpZ = Math.min(1, delta * (isADS ? 34 : 16) * adsSpeedMult);
        gunBasePosX = THREE.MathUtils.lerp(gunBasePosX, targetBaseX, gunLerp);
        gunBasePosY = THREE.MathUtils.lerp(gunBasePosY, targetBaseY, gunLerp);
        gunBasePosZ = THREE.MathUtils.lerp(gunBasePosZ, targetBaseZ, gunLerpZ);
        gunBaseRotX = THREE.MathUtils.lerp(gunBaseRotX, targetRotX, gunLerpZ);
        gunBaseRotY = THREE.MathUtils.lerp(gunBaseRotY, targetRotY, gunLerp);
        gunBaseRotZ = THREE.MathUtils.lerp(gunBaseRotZ, targetRotZ, gunLerp);

        const recRotX = recoilRot.x * adsSightLock;
        const recRotY = recoilRot.y * adsSightLock;
        const recRotZ = recoilRot.z * (isADS ? 0.55 : 1.0);
        const recPosZ = recoilPos.z * (isADS ? 0.75 : 1.0);
        const recoilOffsetX = isADS ? (gunBasePosZ * recRotY) : recoilPos.x;
        const recoilOffsetY = isADS ? (-gunBasePosZ * recRotX) : (recoilPos.y + recoilRot.x * 0.03);

        const utilLower = utilityGunLower;
        gunGroup.position.set(
            gunBasePosX + recoilOffsetX + meleeOffset.pos.x + inspectOffset.pos.x - utilLower * 0.12,
            gunBasePosY + recoilOffsetY + meleeOffset.pos.y + inspectOffset.pos.y - utilLower * 0.42,
            gunBasePosZ + recPosZ + meleeOffset.pos.z + inspectOffset.pos.z + utilLower * 0.18
        );
        gunGroup.rotation.set(
            gunBaseRotX + recRotX + meleeOffset.rot.x + inspectOffset.rot.x + utilLower * 0.42,
            gunBaseRotY + recRotY + meleeOffset.rot.y + inspectOffset.rot.y + utilLower * 0.22,
            gunBaseRotZ + recRotZ + meleeOffset.rot.z + inspectOffset.rot.z + utilLower * 0.16
        );

        landingDip = THREE.MathUtils.lerp(landingDip, 0, delta * 8);
        const targetRoll = isSliding ? -0.075 : (-direction.x * (isSprinting ? 0.04 : 0.02));
        cameraRoll = THREE.MathUtils.lerp(cameraRoll, targetRoll, delta * 8);
        camera.rotation.z = cameraRoll + camRecoil.z;

        const isAug3xScope = ((currentWeaponKey === 'aug' || currentWeaponKey === 'g36') && (currentLoadout.scope === 'iron' || !currentLoadout.scope));
        const isSniperOverlay = ATTACHMENTS.scope[currentLoadout.scope]?.useSniperOverlay || isAug3xScope;
        const effectiveScopeDelay = SNIPER_SCOPE_DELAY_MS / adsSpeedMult;
        const scopeActive = isADS && !isBoltCycling && isSniperOverlay && (performance.now() - adsStartTime) >= effectiveScopeDelay;
        const scopeEl = hudEl('sniper-scope');
        const scopeLens = scopeEl ? (scopeEl._lensEl || (scopeEl._lensEl = scopeEl.querySelector('.scope-lens'))) : null;
        const breathBar = hudEl('breath-bar');
        const breathPrompt = hudEl('breath-prompt');

        if (scopeActive) {
            gunGroup.visible = false;
            if (scopeEl) {
                if (scopeEl._lastOp !== '1') { scopeEl.style.opacity = '1'; scopeEl._lastOp = '1'; }
                if (isAug3xScope) {
                    if (!scopeEl._isAug) { scopeEl.classList.add('scope-aug'); scopeEl._isAug = true; }
                    const topLbl = scopeEl._augTopLbl || (scopeEl._augTopLbl = scopeEl.querySelector('.aug-label-top'));
                    const wantTxt = currentWeaponKey === 'g36' ? 'HENSOLDT ZF 3.0X · 5.56 NATO' : 'STEYR OPTIC 3.0X · 5.56 NATO';
                    if (topLbl && topLbl.textContent !== wantTxt) topLbl.textContent = wantTxt;
                } else if (scopeEl._isAug) {
                    scopeEl.classList.remove('scope-aug');
                    scopeEl._isAug = false;
                }
            }
            if (shiftHeld && !breathExhausted && breathStamina > 0) {
                isHoldingBreath = true; breathStamina = Math.max(0, breathStamina - delta / MAX_BREATH_DURATION);
                if (breathStamina <= 0) { breathExhausted = true; isHoldingBreath = false; }
            } else {
                isHoldingBreath = false; breathStamina = Math.min(1.0, breathStamina + delta * 0.45);
                if (breathExhausted && breathStamina >= 0.35) breathExhausted = false;
            }
            const breathFreq = breathExhausted ? 3.8 : 1.65;
            const breathAmp = isHoldingBreath ? 0.0002 : (breathExhausted ? 0.0085 : 0.0038);
            if (!isHoldingBreath) breathTime += delta * breathFreq;
            const targetBreathX = Math.sin(breathTime) * breathAmp;
            const targetBreathY = Math.cos(breathTime * 2) * breathAmp * 0.85;
            prevBreathOffsetX = THREE.MathUtils.lerp(prevBreathOffsetX, targetBreathX, delta * 8);
            prevBreathOffsetY = THREE.MathUtils.lerp(prevBreathOffsetY, targetBreathY, delta * 8);
            if (scopeLens) {
                const pxX = prevBreathOffsetX * 2600, pxY = -prevBreathOffsetY * 2600;
                const breathScale = 1 + Math.sin(breathTime * 2) * (isHoldingBreath ? 0.001 : 0.012);
                const tf = `translate(${pxX.toFixed(1)}px, ${pxY.toFixed(1)}px) scale(${breathScale.toFixed(4)})`;
                if (scopeLens._lastTf !== tf) { scopeLens.style.transform = tf; scopeLens._lastTf = tf; }
            }
            if (breathBar) {
                const bw = `${Math.round(breathStamina * 100)}%`;
                const bg = breathExhausted ? '#ef4444' : (isHoldingBreath ? '#22c55e' : '#38bdf8');
                if (breathBar._lastW !== bw) { breathBar.style.width = bw; breathBar._lastW = bw; }
                if (breathBar._lastBg !== bg) { breathBar.style.background = bg; breathBar._lastBg = bg; }
            }
            if (breathPrompt) {
                const bt = breathExhausted ? 'CATCHING BREATH...' : (isHoldingBreath ? 'STEADYING AIM' : '[SHIFT] HOLD BREATH');
                if (breathPrompt.textContent !== bt) breathPrompt.textContent = bt;
            }
        } else {
            gunGroup.visible = !isHoldingUtility || activeUtilityId === 'rpg';
            if (scopeEl) {
                if (scopeEl._lastOp !== '0') { scopeEl.style.opacity = '0'; scopeEl._lastOp = '0'; }
                if (scopeEl._isAug) { scopeEl.classList.remove('scope-aug'); scopeEl._isAug = false; }
            }
            isHoldingBreath = false; prevBreathOffsetX = 0; prevBreathOffsetY = 0;
            breathStamina = Math.min(1.0, breathStamina + delta * 0.55);
            if (breathExhausted && breathStamina >= 0.35) breathExhausted = false;
            if (scopeLens && scopeLens._lastTf !== 'translate(0px, 0px) scale(1)') {
                scopeLens.style.transform = 'translate(0px, 0px) scale(1)';
                scopeLens._lastTf = 'translate(0px, 0px) scale(1)';
            }
        }

        const nowMs = performance.now();
        if (nowMs - lastShotTime > 120 && (Math.abs(recoilRecoverPitch) > 1e-4 || Math.abs(recoilRecoverYaw) > 1e-4)) {
            const recDecay = Math.exp(-9.5 * delta);
            const nextPitchRec = recoilRecoverPitch * recDecay;
            const nextYawRec = recoilRecoverYaw * recDecay;
            basePitch = THREE.MathUtils.clamp(basePitch - (recoilRecoverPitch - nextPitchRec), -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
            baseYaw -= (recoilRecoverYaw - nextYawRec);
            recoilRecoverPitch = Math.abs(nextPitchRec) < 1e-4 ? 0 : nextPitchRec;
            recoilRecoverYaw = Math.abs(nextYawRec) < 1e-4 ? 0 : nextYawRec;
        }

        controls.pitchObject.rotation.x = THREE.MathUtils.clamp(basePitch + camRecoil.x + prevBreathOffsetY, -Math.PI / 2 + 0.01, Math.PI / 2 - 0.01);
        controls.yawObject.rotation.y = baseYaw + camRecoil.y + prevBreathOffsetX;

        const baseFOV = gameSettings.fov || 78; let targetFOV = baseFOV;
        const scopeConfig = ATTACHMENTS.scope[currentLoadout.scope] || ATTACHMENTS.scope.iron;
        if (isADS && !isBoltCycling) {
            const mult = isAug3xScope ? 0.44 : (scopeConfig.fovMultiplier || 0.7);
            targetFOV = baseFOV * mult * (isHoldingBreath ? 0.92 : 1.0);
        } else if (isSliding || isDiving) targetFOV = baseFOV + 14;
        else if (isSprinting && horizSpeed > 2) targetFOV = baseFOV + 12;
        else if (adrenalineTimer > 0) targetFOV = baseFOV + (UTILITIES.syringe.fovKick || 5) * (0.75 + 0.25 * Math.sin(nowMs * 0.008));
        targetFOV += fovKickVal;
        { const nf = THREE.MathUtils.lerp(camera.fov, targetFOV, Math.min(1, delta * 10 * adsSpeedMult)); if (Math.abs(nf - camera.fov) > 0.005) { camera.fov = nf; camera.updateProjectionMatrix(); } }

        const ch = hudEl('crosshair');
        if (ch) {
            const isPlane = window.BR && window.BR.active && window.BR.state === 'PLANE';
            const isBrOverlay = window.BR && window.BR.active && (window.BR.ui?.inventoryOpen || window.BR.ui?.bigMapOpen || window.BR.ui?.pauseOpen);
            const chOp = (isADS || inspectState.weight > 0.05 || isPlane || isBrOverlay) ? '0' : '1';
            if (ch._lastOp !== chOp) { ch.style.opacity = chOp; ch._lastOp = chOp; }
        }
        crosshairBloomSpring.update(delta); updateCrosshairVisuals();
        const stanceSpreadMult = playerStance === 'CROUCH' ? 0.7 : (playerStance === 'PRONE' ? 0.5 : 1.0);
        const moveSpreadFloor = (horizSpeed * 0.55 * stanceSpreadMult) + (!isGrounded ? 7.5 : 0);
        crosshairSpread = THREE.MathUtils.lerp(crosshairSpread, moveSpreadFloor, Math.min(1, delta * 10));
        const curFireInt = 60000 / Math.max(30, (currentWeapon && currentWeapon.fireRate) || 600);
        if (!window.isMouseDown || (nowMs - lastShotTime > curFireInt * 1.45)) continuousShots = Math.max(0, continuousShots - delta * 40);

        const playerObj = controls.getObject();
        const prevEyeH = eyeHeightSpring.position;
        const curEyeH = eyeHeightSpring.update(delta);
        // Keep the feet planted when eye height changes (slide/crouch/prone). Previously the camera stayed
        // high while the eye height dropped, the ground probe lost the floor and the slide got cancelled.
        if (isGrounded && !isVaulting) playerObj.position.y += curEyeH - prevEyeH;

        const waterStatus = checkWaterStatus(playerObj, curEyeH);
        isInWater = waterStatus.inWater;
        isHeadSubmerged = waterStatus.headSubmerged;
        waterSurfaceLevel = waterStatus.surfaceY;

        if (isInWater && !wasInWater && Math.abs(velocity.y) > 1.5) {
            playWaterSplashSound(Math.min(1, Math.abs(velocity.y) / 6.0));
        }
        wasInWater = isInWater;

        const underwaterEl = hudEl('underwater-overlay');
        if (underwaterEl) {
            const uwOp = isHeadSubmerged ? '1' : '0';
            if (underwaterEl._lastOp !== uwOp) { underwaterEl.style.opacity = uwOp; underwaterEl._lastOp = uwOp; }
        }

        if (isVaulting) {
            vaultTimer += delta;
            const t = Math.min(1, vaultTimer / VAULT_DURATION);
            const smoothT = t * t * (3 - 2 * t);
            playerObj.position.lerpVectors(vaultStartPos, vaultEndPos, smoothT);
            playerObj.position.y += Math.sin(t * Math.PI) * 0.25;
            resolveCeilingCollision(playerObj, curEyeH, 0);
            if (t >= 1) { isVaulting = false; playerStance = 'STAND'; isGrounded = true; velocity.set(0, 0, 0); }
        } else if (isInWater) {
            if (isSliding) endSlide(true);
            if (isDiving) landDive();

            const swimSpeed = ((isSprinting || shiftHeld) ? 6.5 : 4.2) * 0.125;
            const stockSpeedMod = ATTACHMENTS.stock[currentLoadout.stock]?.speedMod || 1.0;
            const magSpeedMod = ATTACHMENTS.mag[currentLoadout.mag]?.speedMod || 1.0;
            const wepSpeedMod = (currentWeapon && currentWeapon.moveSpeedMod) || 1.0;
            const adrSpeedMod = getAdrenalineMultiplier('speed');
            const baseSpeed = swimSpeed * stockSpeedMod * magSpeedMod * wepSpeedMod * (isADS ? 0.65 : 1.0) * adrSpeedMod;

            // Water horizontal drag
            const horizDrag = Math.exp(-6.0 * delta);
            velocity.x *= horizDrag;
            velocity.z *= horizDrag;

            direction.z = Number(moveState.forward) - Number(moveState.backward);
            direction.x = Number(moveState.right) - Number(moveState.left);
            direction.normalize();

            if (moveState.forward || moveState.backward) velocity.z -= direction.z * baseSpeed * 32.0 * delta;
            if (moveState.left || moveState.right) velocity.x -= direction.x * baseSpeed * 32.0 * delta;

            // Water vertical movement (downward drag is reduced so sinking is 3x faster)
            const vertDrag = velocity.y < 0 ? Math.exp(-3.33 * delta) : Math.exp(-5.0 * delta);
            velocity.y *= vertDrag;

            let vertPush = 0;
            if (spaceHeld) vertPush += 1.0;
            if (crouchHeld) vertPush -= 1.0;

            // 3D camera look direction swimming on W/S
            const camDir = camera.getWorldDirection(new THREE.Vector3());
            if (moveState.forward) {
                vertPush += camDir.y * 0.95;
            } else if (moveState.backward) {
                vertPush -= camDir.y * 0.5;
            }

            if (vertPush !== 0) {
                // Sinking & swimming vertical speed halved
                const accel = vertPush < 0 ? (15.0 * 0.375) : (15.0 * 0.125);
                velocity.y += vertPush * accel * delta;
                const minVy = -4.5 * 0.375;
                const maxVy = 4.5 * 0.125;
                velocity.y = Math.max(minVy, Math.min(maxVy, velocity.y));
            } else {
                // When submerged and idle: sink naturally 3x faster towards canal bed
                if (isHeadSubmerged) {
                    velocity.y -= 3.0 * delta;
                    velocity.y = Math.max(-4.5 * 0.75, velocity.y);
                } else {
                    // Bobbing at water surface
                    const eyeY = playerObj.position.y;
                    const targetEyeY = waterSurfaceLevel + 0.15;
                    const diff = targetEyeY - eyeY;
                    velocity.y += diff * 5.0 * delta;
                }
            }

            // Breach jump: when near surface and holding space, leap out of water!
            if (spaceHeld && playerObj.position.y >= waterSurfaceLevel - 0.45) {
                velocity.y = Math.max(velocity.y, 7.8);
            }

            playerObj.translateX(-velocity.x * delta);
            playerObj.translateZ(velocity.z * delta);
            if (velocity.y < 0) {
                const downward = -velocity.y * delta;
                const gRes = resolveGroundCollision(playerObj, curEyeH, downward);
                if (gRes.landed) {
                    velocity.y = 0;
                }
            } else {
                playerObj.position.y += velocity.y * delta;
            }

            resolveCeilingCollision(playerObj, curEyeH, velocity.y > 0 ? velocity.y * delta : 0);
            resolveRadialCollisions(playerObj, curEyeH);

            isGrounded = false;
            canJump = true;
        } else {
            const baseGravMult = (currentMapConfig && currentMapConfig.gravityMultiplier !== undefined) ? currentMapConfig.gravityMultiplier : 1.0;
            const hxGravMult = (window.Heroic && window.Heroic.active && typeof window.Heroic.getGravityMultiplier === 'function') ? window.Heroic.getGravityMultiplier() : 1.0;
            const gravMult = baseGravMult * hxGravMult;
            const curGravity = 9.8 * 3.2 * gravMult;
            if (isSliding) {
                slideTimer -= delta;
                const slideDecay = Math.max(0.25, slideTimer / SLIDE_DURATION);
                velocity.x = slideVel.x * slideDecay; velocity.z = slideVel.z * slideDecay; velocity.y -= curGravity * delta;
                slideAirTime = isGrounded ? 0 : slideAirTime + delta;
                if (slideTimer <= 0 || slideAirTime > SLIDE_AIR_GRACE) endSlide(true);
            } else if (isDiving) {
                diveAirTime += delta;
                const drag = Math.max(0.6, 1 - diveAirTime * 0.35);
                velocity.x = diveVel.x * drag; velocity.z = diveVel.z * drag; velocity.y -= curGravity * delta;
            } else {
                const fric = isGrounded ? 10.0 : 1.6;
                const damp = Math.exp(-fric * delta);
                velocity.x *= damp; velocity.z *= damp; velocity.y -= curGravity * delta;
                direction.z = Number(moveState.forward) - Number(moveState.backward);
                direction.x = Number(moveState.right) - Number(moveState.left);
                if (window.Heroic && window.Heroic.active && window.HeroicSkills && window.HeroicSkills.isMovementInverted()) {
                    direction.x = -direction.x;
                    direction.z = -direction.z;
                }
                direction.normalize();
                const stockSpeedMod = ATTACHMENTS.stock[currentLoadout.stock]?.speedMod || 1.0;
                const magSpeedMod = ATTACHMENTS.mag[currentLoadout.mag]?.speedMod || 1.0;
                const wepSpeedMod = (currentWeapon && currentWeapon.moveSpeedMod) || 1.0;
                let stanceSpeed;
                if (window.BR && window.BR.active) {
                    // Realistic PUBG tactical movement speeds
                    stanceSpeed = isSprinting ? 64.0 : (playerStance === 'CROUCH' ? 28.0 : (playerStance === 'PRONE' ? 14.0 : 44.0));
                    let brWeightMod = 1.0;
                    if (currentWeapon && currentWeapon.type === 'MELEE') brWeightMod = 1.05;
                    else if ((currentWeapon && currentWeapon.isHeavySniper) || currentWeaponKey === 'm249' || currentWeaponKey === 'rpd' || currentWeaponKey === 'pkm' || currentWeaponKey === 'dp28' || currentWeaponKey === 'm60' || currentWeaponKey === 'rpg') brWeightMod = 0.90;
                    else if (currentWeapon && currentWeapon.type === 'SECONDARY') brWeightMod = 1.02;
                    const boostMult = (window.BR.player && window.BR.player.boostSpeedMult) ? window.BR.player.boostSpeedMult : 1.0;
                    stanceSpeed *= brWeightMod * boostMult;
                } else {
                    stanceSpeed = (isSprinting ? 115.0 : (playerStance === 'CROUCH' ? 28.0 : (playerStance === 'PRONE' ? 14.0 : 62.0))) * wepSpeedMod;
                }
                const adrSpeedMod = getAdrenalineMultiplier('speed');
                const hxStatsMove = (window.Heroic && window.Heroic.active && window.Heroic.getPlayerStats) ? window.Heroic.getPlayerStats() : null;
                const hxMoveMod = hxStatsMove ? (hxStatsMove.moveSpeedMult || 1.0) : 1.0;
                const hxAdsMoveMod = (isADS && hxStatsMove) ? (hxStatsMove.adsMoveMult || 1.0) : 1.0;
                const effectiveWepSpeed = (hxStatsMove && hxStatsMove.flags && hxStatsMove.flags.lightStep && wepSpeedMod > 0) ? (1.0 / wepSpeedMod) : 1.0;
                const baseSpeed = stanceSpeed * effectiveWepSpeed * stockSpeedMod * magSpeedMod * (isADS ? (typeof ADS_MOVE_MULT === 'number' ? ADS_MOVE_MULT : 0.7) * hxAdsMoveMod : 1) * adrSpeedMod * hxMoveMod;
                const accelScale = isGrounded ? ((1 - damp) / (10.0 * Math.max(1e-4, delta))) : (0.16 * (1 - damp) / (1.6 * Math.max(1e-4, delta)));
                if (window.BR && window.BR.parachuting && window.BR.parachuting.active) {
                    velocity.x = 0;
                    velocity.z = 0;
                } else {
                    if (moveState.forward || moveState.backward) velocity.z -= direction.z * baseSpeed * accelScale * delta;
                    if (moveState.left || moveState.right) velocity.x -= direction.x * baseSpeed * accelScale * delta;
                }
                if (!isGrounded && currentMapConfig && currentMapConfig.airControlMod) {
                    const airMod = currentMapConfig.airControlMod;
                    if (moveState.forward || moveState.backward) velocity.z -= direction.z * baseSpeed * delta * airMod;
                    if (moveState.left || moveState.right) velocity.x -= direction.x * baseSpeed * delta * airMod;
                }
            }
            if (coyoteTimer > 0) coyoteTimer = Math.max(0, coyoteTimer - delta);
            if (jumpBufferTimer > 0) jumpBufferTimer = Math.max(0, jumpBufferTimer - delta);
            playerObj.translateX(-velocity.x * delta);
            playerObj.translateZ(velocity.z * delta);

            // Terminal velocity cap to prevent infinite acceleration tunneling (65 m/s ≈ 234 km/h)
            const MAX_TERMINAL_SPEED = 65.0;
            if (velocity.y < -MAX_TERMINAL_SPEED) velocity.y = -MAX_TERMINAL_SPEED;

            const wasAirborne = !isGrounded;
            const fallSpeed = -velocity.y; // Record fall speed BEFORE landing zeroing for accurate uncapped fall damage

            if (velocity.y > 0) {
                const upwardMove = velocity.y * delta;
                const hitCeil = resolveCeilingCollision(playerObj, curEyeH, upwardMove);
                if (!hitCeil) {
                    playerObj.position.y += upwardMove;
                }
                isGrounded = false;
            } else {
                const totalDownward = Math.max(0, -velocity.y * delta);
                // Continuous Collision Detection (CCD) with sub-stepping for fast vertical descents
                const maxStep = 0.50; // max 50cm per physics micro-step
                const numSteps = Math.min(8, Math.max(1, Math.ceil(totalDownward / maxStep)));
                const stepMove = totalDownward / numSteps;
                let landed = false;
                for (let s = 0; s < numSteps; s++) {
                    const stepRes = resolveGroundCollision(playerObj, curEyeH, stepMove);
                    if (stepRes.landed) {
                        landed = true;
                        break;
                    }
                }
                if (landed) {
                    if (!isGrounded) {
                        landingDip = -THREE.MathUtils.clamp(fallSpeed * 0.012, 0.04, 0.22);
                        if (fallSpeed > 10 && !isDiving) {
                            cameraRecoilSpring.shove(new THREE.Vector3(THREE.MathUtils.clamp((fallSpeed - 9) * 0.011, 0, 0.14), 0, 0));
                        }
                        isGrounded = true;
                    }
                    coyoteTimer = 0.11;
                    velocity.y = 0;
                    canJump = true;
                    if (window.HeroicSkills) { window.HeroicSkills.airJumpsUsed = 0; window.HeroicSkills.isSecondJumpAirborne = false; }
                    resolveCeilingCollision(playerObj, curEyeH, 0);
                    if (jumpBufferTimer > 0 && !isVaulting && !isDiving && !isInWater) {
                        jumpBufferTimer = 0;
                        const hxJumpMult = (window.Heroic && window.Heroic.active && window.Heroic.getPlayerStats)
                            ? (window.Heroic.getPlayerStats()?.jumpHeightMult || 1.0)
                            : 1.0;
                        const baseJv = (currentMapConfig && currentMapConfig.jumpVelocity) ? currentMapConfig.jumpVelocity : (isSprinting || shiftHeld ? 12.5 : 11.0);
                        velocity.y = baseJv * Math.sqrt(Math.max(0.4, hxJumpMult));
                        canJump = false; isGrounded = false; coyoteTimer = 0; landingDip = -0.10;
                    }
                } else {
                    if (isGrounded) coyoteTimer = 0.11;
                    isGrounded = false;
                }
            }
            resolveRadialCollisions(playerObj, curEyeH);

            // Absolute impenetrable safety boundary floor to guarantee player never falls out of the map
            const isHeroicMatch = !!(window.Heroic && window.Heroic.active);
            const minBoundaryFloor = isHeroicMatch && typeof window.Heroic.getArenaFloorY === 'function'
                ? window.Heroic.getArenaFloorY()
                : (currentMapConfig ? (currentMapConfig.boundaryFloorY !== undefined ? currentMapConfig.boundaryFloorY : -2.0) : -2.0);
            if (!isInWater && playerObj.position.y < minBoundaryFloor + curEyeH) {
                playerObj.position.y = minBoundaryFloor + curEyeH;
                velocity.y = 0;
                isGrounded = true;
                canJump = true;
            }
            if (wasAirborne && isGrounded) {
                if (isDiving && diveAirTime > 0.08) landDive();
                else if (fallSpeed > 4 && !isDiving) playLandSound(Math.min(2, fallSpeed / 9));
                // Fall damage:
                // Safe speed threshold scaled 1.5x by height (15.0 * sqrt(1.5) ≈ 18.37 m/s).
                // Uncapped fall damage: drops from extreme heights deal full scaling damage without capping.
                const FALL_DAMAGE_SAFE_SPEED = 18.37;  // m/s — free fall below this (1.5x minimum required height)
                const FALL_DAMAGE_HP_PER_SPEED = 2.2;  // HP per m/s above the safe speed
                const isParachuting = window.BR && window.BR.flight && (window.BR.flight.phase === 'PARACHUTE' || window.BR.flight.chuteDeployed || (window.BR.parachuting && window.BR.parachuting.deployed));
                const isBRMode = !!(window.BR && (window.BR.enabled || window.BR.active));
                if (isBRMode && !isParachuting && fallSpeed > FALL_DAMAGE_SAFE_SPEED) {
                    const dmg = Math.round((fallSpeed - FALL_DAMAGE_SAFE_SPEED) * FALL_DAMAGE_HP_PER_SPEED);
                    if (dmg > 0) {
                        landingDip = -clamp(0.12 + (fallSpeed / 45), 0.14, 0.42);
                        cameraRecoilSpring.shove(new THREE.Vector3(clamp(dmg * 0.012, 0.10, 0.42), 0, 0));
                        damagePlayer(dmg, { type: 'fall', ignoreArmor: true, isFallDamage: true, name: 'GRAVITY' });
                        if (window.BRAudio) window.BRAudio.play('hit_body');
                        if (dmg >= 20 && typeof playDamageSound === 'function') playDamageSound();
                    }
                }
            }
        }
        const isHeroicActive = !!(window.Heroic && window.Heroic.active);
        const clampedHeroic = isHeroicActive && window.HeroicArenas && typeof window.HeroicArenas.clampPointToPlayable === 'function'
            ? (window.HeroicArenas.clampPointToPlayable(playerObj.position, 0.45), true)
            : false;
        if (!clampedHeroic) {
            const heroicBounds = isHeroicActive && typeof window.Heroic.getActiveArenaBounds === 'function'
                ? window.Heroic.getActiveArenaBounds()
                : null;
            if (heroicBounds) {
                playerObj.position.x = Math.max(heroicBounds.minX, Math.min(heroicBounds.maxX, playerObj.position.x));
                playerObj.position.z = Math.max(heroicBounds.minZ, Math.min(heroicBounds.maxZ, playerObj.position.z));
            } else {
                const edge = MAP_IS_CUSTOM ? 0.5 : -2;
                playerObj.position.x = Math.max(MAP_BOUNDS.minX + edge, Math.min(MAP_BOUNDS.maxX - edge, playerObj.position.x));
                playerObj.position.z = Math.max(MAP_BOUNDS.minZ + edge, Math.min(MAP_BOUNDS.maxZ - edge, playerObj.position.z));
            }
        }
        const isBRMatch = !!(window.BR && (window.BR.enabled || window.BR.active));
        bots.forEach(bot => {
            if (isHeroicActive) {
                if (bot.heroicMode) bot.update(delta, playerObj.position);
            } else if (isBRMatch ? (bot.isRemote || bot.brMode) : (bot.isRemote || bot.brMode || botsEnabled)) {
                bot.update(delta, playerObj.position);
            }
        });
        updateMinimap();
    }
    updateDynamicResolution();
    renderSceneWithGunLayer();
}

window.onload = () => {
    if (typeof updateMainMenuBackground === 'function') updateMainMenuBackground();
    const fovEl = document.getElementById('setting-fov');
    if (fovEl) {
        fovEl.value = gameSettings.fov; document.getElementById('val-setting-fov').innerText = `${gameSettings.fov}°`;
        document.getElementById('setting-volume').value = Math.round(gameSettings.volume * 100);
        document.getElementById('val-setting-volume').innerText = `${Math.round(gameSettings.volume * 100)}%`;
        document.getElementById('setting-sens').value = gameSettings.sensitivity;
        document.getElementById('val-setting-sens').innerText = `${gameSettings.sensitivity.toFixed(2)}x`;
    }
    const renderDistEl = document.getElementById('setting-render-dist');
    if (renderDistEl) {
        const curDist = gameSettings.renderDistance || 260;
        renderDistEl.value = curDist;
        const valEl = document.getElementById('val-setting-render-dist');
        if (valEl) valEl.innerText = `${curDist}m`;
        applyRenderDistance(curDist);
    }
    updateLoadoutUI();
    updateHealthHUD();
    updateMatchStatusHUD();
    updateBotToggleUI();
    updateDaylightToggleUI();
    animate();
};

/* ============================================================================
   AUTHENTIC PHANTOM FORCES LOADOUT SYSTEM & CANVAS DAMAGE GRAPH (Image 3 inspired)
   ============================================================================ */
let pfCurrentCategory = 'AR';
let pfCurrentSlot = 'primary';
let pfCurrentAttachPart = 'scope';

const WEAPON_META = {
    m4a1:      { caliber: '5.56x45mm NATO',      category: 'CARBINE', kills: 342 },
    scarl:     { caliber: '5.56x45mm NATO',      category: 'AR',      kills: 285 },
    scarh:     { caliber: '7.62x51mm NATO',      category: 'BR',      kills: 320 },
    akm:       { caliber: '7.62x39mm Soviet',    category: 'AR',      kills: 390 },
    famas:     { caliber: '5.56x45mm NATO',      category: 'AR',      kills: 310 },
    aug:       { caliber: '5.56x45mm NATO',      category: 'AR',      kills: 260 },
    mp5:       { caliber: '9x19mm Parabellum',   category: 'SMG',     kills: 230 },
    mp5k:      { caliber: '9x19mm Parabellum',   category: 'SMG',     kills: 184 },
    mp5sd:     { caliber: '9x19mm Subsonic',     category: 'SMG',     kills: 210 },
    p90:       { caliber: '5.7x28mm FN',         category: 'SMG',     kills: 245 },
    ump45:     { caliber: '.45 ACP',             category: 'SMG',     kills: 195 },
    toz34:     { caliber: '12 Gauge Double',     category: 'SG',      kills: 96  },
    benellim4: { caliber: '12 Gauge Semi-Auto',  category: 'SG',      kills: 128 },
    spas12:    { caliber: '12 Gauge Dual-Mode',  category: 'SG',      kills: 162 },
    m249:      { caliber: '5.56x45mm Belt',      category: 'LMG',     kills: 215 },
    bar:       { caliber: '.30-06 Springfield',  category: 'LMG',     kills: 198 },
    rpd:       { caliber: '7.62x39mm Soviet',    category: 'LMG',     kills: 174 },
    pkm:       { caliber: '7.62x54mmR',          category: 'LMG',     kills: 230 },
    thompson:  { caliber: '.45 ACP',             category: 'SMG',     kills: 185 },
    g3:        { caliber: '7.62x51mm NATO',      category: 'BR',      kills: 265 },
    m16:       { caliber: '5.56x45mm NATO',      category: 'AR',      kills: 315 },
    g36:       { caliber: '5.56x45mm NATO',      category: 'AR',      kills: 248 },
    svd:       { caliber: '7.62x54mmR',          category: 'DMR',     kills: 167 },
    mk14:      { caliber: '7.62x51mm NATO',      category: 'DMR',     kills: 210 },
    AWP:       { caliber: '.338 Lapua Magnum',   category: 'SR',      kills: 412 },
    barrett:   { caliber: '.50 BMG (12.7x99mm)', category: 'SR',      kills: 510 },
    mosin:     { caliber: '7.62x54mmR',          category: 'SR',      kills: 295 },
    lynx:      { caliber: '.50 BMG (12.7x99mm)', category: 'SR',      kills: 360 },
    mcx:       { caliber: '6.8x51mm (.277 Fury)',category: 'BR',      kills: 290 },
    marlin1895:{ caliber: '.45-70 Government',    category: 'SR',      kills: 195 },
    aa12:      { caliber: '12 Gauge Full-Auto',   category: 'SG',      kills: 185 },
    ace32:     { caliber: '7.62x39mm Soviet',     category: 'AR',      kills: 240 },
    ak109:     { caliber: '7.62x39mm Soviet',     category: 'AR',      kills: 275 },
    m200:      { caliber: '.408 CheyTac',         category: 'SR',      kills: 440 },
    dp28:      { caliber: '7.62x54mmR',           category: 'LMG',     kills: 210 },
    g36c:      { caliber: '5.56x45mm NATO',       category: 'CARBINE', kills: 265 },
    groza1:    { caliber: '7.62x39mm Soviet',     category: 'CARBINE', kills: 255 },
    groza4:    { caliber: '9x39mm Subsonic',      category: 'CARBINE', kills: 280 },
    hcar:      { caliber: '.30-06 Springfield',   category: 'BR',      kills: 220 },
    hk33:      { caliber: '5.56x45mm NATO',       category: 'BR',      kills: 230 },
    honeybadger:{ caliber: '.300 Blackout',       category: 'CARBINE', kills: 305 },
    m14:       { caliber: '7.62x51mm NATO',       category: 'DMR',     kills: 235 },
    m60:       { caliber: '7.62x51mm NATO',       category: 'LMG',     kills: 260 },
    mk47:      { caliber: '7.62x39mm Soviet',     category: 'AR',      kills: 270 },
    sl8:       { caliber: '5.56x45mm NATO',       category: 'DMR',     kills: 190 },
    trg42:     { caliber: '.338 Lapua Magnum',    category: 'SR',      kills: 350 },
    dsr1:      { caliber: '.338 Lapua Magnum',    category: 'SR',      kills: 380 },
    vector:    { caliber: '.45 ACP',              category: 'SMG',     kills: 315 },
    fnfal:     { caliber: '7.62x51mm NATO',       category: 'BR',      kills: 295 },
    l34a1:     { caliber: '9x19mm Parabellum',    category: 'SMG',     kills: 175 },
    asval:     { caliber: '9x39mm Subsonic',      category: 'AR',      kills: 335 },
    vss:       { caliber: '9x39mm Subsonic',      category: 'DMR',     kills: 245 },
    sr3m:      { caliber: '9x39mm Subsonic',      category: 'CARBINE', kills: 265 },
    beryl:     { caliber: '7.62x39mm Soviet',     category: 'AR',      kills: 280 },
    an94:      { caliber: '5.45x39mm Soviet',     category: 'AR',      kills: 250 },
    g17:       { caliber: '9x19mm Parabellum',   category: 'PISTOL',  kills: 88  },
    m1911:     { caliber: '.45 ACP',             category: 'PISTOL',  kills: 145 },
    uzi:       { caliber: '9x19mm Parabellum',   category: 'PISTOL',  kills: 153 },
    revolver:  { caliber: '.44 Magnum',          category: 'PISTOL',  kills: 142 },
    deagle:    { caliber: '.50 Action Express',  category: 'PISTOL',  kills: 276 },
    fiveseven: { caliber: '5.7x28mm FN',         category: 'PISTOL',  kills: 110 },
    m9:        { caliber: '9x19mm Parabellum',   category: 'PISTOL',  kills: 95  },
    tec9:      { caliber: '9x19mm Parabellum',   category: 'PISTOL',  kills: 135 },
    skorpion:  { caliber: '.32 ACP (7.65mm)',    category: 'PISTOL',  kills: 120 },
    bayonet:   { caliber: 'High-Carbon Steel',   category: 'MELEE',   kills: 47  },
    karambit:  { caliber: 'Ruby Doppler Steel',  category: 'MELEE',   kills: 125 },
    rpg:       { caliber: '85mm PG-7VL HEAT',    category: 'UTILITY', kills: 95  }
};

function drawDamageGraph(w) {
    const canvas = document.getElementById('pf-damage-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    ctx.clearRect(0, 0, width, height);

    const dmgMax = w.damage || 34;
    const dmgMin = w.damage1 || Math.round(dmgMax * 0.65);
    const r0 = w.range0 || 30;
    const r1 = Math.max(r0 + 10, w.range1 || 105);
    const maxDist = Math.max(150, Math.round(r1 * 1.35));

    // Update text labels
    const maxEl = document.getElementById('pf-graph-damage-max');
    if (maxEl) maxEl.innerText = dmgMax.toFixed(2);
    const minEl = document.getElementById('pf-graph-damage-min');
    if (minEl) minEl.innerText = dmgMin.toFixed(2);
    const r0El = document.getElementById('pf-dist-r0');
    if (r0El) r0El.innerText = `${Math.round(r0)}m`;
    const r1El = document.getElementById('pf-dist-r1');
    if (r1El) r1El.innerText = `${Math.round(r1)}m`;

    // Draw background grid
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 0; x <= width; x += width / 5) {
        ctx.moveTo(x, 0); ctx.lineTo(x, height);
    }
    for (let y = 0; y <= height; y += height / 3) {
        ctx.moveTo(0, y); ctx.lineTo(width, y);
    }
    ctx.stroke();

    // Coordinate mapping
    const padT = 12, padB = 8, padL = 8, padR = 8;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const topDmg = Math.max(100, Math.ceil(dmgMax / 10) * 10);

    const scaleY = (dmg) => padT + (1 - (dmg / topDmg)) * plotH;
    const scaleX = (dist) => padL + (Math.min(dist, maxDist) / maxDist) * plotW;

    const p0 = { x: scaleX(0), y: scaleY(dmgMax) };
    const p1 = { x: scaleX(r0), y: scaleY(dmgMax) };
    const p2 = { x: scaleX(r1), y: scaleY(dmgMin) };
    const p3 = { x: scaleX(maxDist), y: scaleY(dmgMin) };

    // Fill underneath the drop-off curve
    const grad = ctx.createLinearGradient(0, padT, 0, height);
    grad.addColorStop(0, 'rgba(0, 255, 200, 0.28)');
    grad.addColorStop(1, 'rgba(0, 255, 200, 0.02)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(p0.x, height);
    ctx.lineTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.lineTo(p3.x, height);
    ctx.closePath();
    ctx.fill();

    // Accent neon damage line
    ctx.strokeStyle = '#00FFC8';
    ctx.lineWidth = 2.2;
    ctx.shadowColor = 'rgba(0, 255, 200, 0.55)';
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.moveTo(p0.x, p0.y);
    ctx.lineTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.lineTo(p3.x, p3.y);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Knee points
    ctx.fillStyle = '#ffffff';
    [p1, p2].forEach(p => {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 2.8, 0, Math.PI * 2);
        ctx.fill();
    });
}

function renderLoadoutInfo(w) {
    if (!w) w = WEAPONS[currentWeaponKey];
    if (!w) return;
    const meta = WEAPON_META[currentWeaponKey] || { caliber: 'Standard', kills: 100 };
    const lo = currentLoadout || loadouts[currentWeaponKey] || {};

    const set = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.innerText = text;
    };

    set('pf-card-title', w.shortName || w.name.split(' ')[0]);
    set('pf-stat-kills', `${meta.kills || 100}`);
    set('pf-stat-optics', (ATTACHMENTS.scope[lo.scope]?.name || 'IRON SIGHTS').toUpperCase());
    set('pf-stat-barrel', (ATTACHMENTS.muzzle[lo.muzzle]?.name || 'STANDARD FLASH HIDER').toUpperCase());
    set('pf-stat-other', (ATTACHMENTS.stock[lo.stock]?.name || 'STANDARD STOCK').toUpperCase());
    set('pf-stat-ammo', (ATTACHMENTS.mag[lo.mag]?.name || 'DEFAULT').toUpperCase());

    // Accuracy calculation
    const accPct = Math.max(25, Math.min(96, Math.round(95 - (w.spreadBase || 4) * 2.2 - (w.recoilClimb || 0) * 600)));
    const hipPct = Math.max(20, Math.min(94, Math.round(92 - (w.spreadMax || 20) * 1.5)));
    const sightPct = Math.max(35, Math.min(98, Math.round(98 - (w.spreadBase || 4) * 1.4)));

    const barAcc = document.getElementById('pf-bar-acc');
    if (barAcc) barAcc.style.width = accPct + '%';
    const barHip = document.getElementById('pf-bar-hip');
    if (barHip) barHip.style.width = hipPct + '%';
    const barSight = document.getElementById('pf-bar-sight');
    if (barSight) barSight.style.width = sightPct + '%';

    // Specs
    const clipCap = getMaxClipFor ? getMaxClipFor(currentWeaponKey) : w.maxClip;
    set('pf-spec-ammo', `${clipCap} / ${w.reserve}`);
    set('pf-spec-rpm', `${w.fireRate} RPM`);
    const availModes = (Array.isArray(w.availableModes) && w.availableModes.length > 0) ? w.availableModes : ['AUTO'];
    const activeDisplayMode = availModes.includes(currentFireMode) ? currentFireMode : availModes[0];
    set('pf-spec-modes', availModes.map(m => m === activeDisplayMode ? `[ ${m} ]` : m).join(' | '));
    set('pf-spec-velocity', `${Math.round((w.muzzleVelocity || 280) * 8.2)} studs/s`);
    set('pf-spec-pen', `${w.range0 || 30}m - ${w.range1 || 100}m`);

    // Draw Drop-off graph
    drawDamageGraph(w);
}

let pfGunsmithFocusPart = null;
let pfHoveredGunsmithPart = null;

const GUNSMITH_PART_META = {
    muzzle: { label: 'Muzzle',      header: 'MUZZLE',      defaultKey: 'none',     zoomCfg: { yaw: 1.08, pitch: 0.09,  zoom: 2.40, screenX: 0.12, screenY: 0.06 } },
    scope:  { label: 'Optic',       header: 'OPTIC',       defaultKey: 'iron',     zoomCfg: { yaw: 0.96, pitch: 0.16,  zoom: 2.55, screenX: 0.14, screenY: 0.08 } },
    stock:  { label: 'Stock',       header: 'STOCK',       defaultKey: 'standard', zoomCfg: { yaw: 1.18, pitch: 0.09,  zoom: 2.25, screenX: 0.12, screenY: 0.08 } },
    handle: { label: 'Underbarrel', header: 'UNDERBARREL', defaultKey: 'none',     zoomCfg: { yaw: 1.12, pitch: -0.05, zoom: 2.50, screenX: 0.14, screenY: 0.08 } },
    mag:    { label: 'Magazine',    header: 'MAGAZINE',    defaultKey: 'standard', zoomCfg: { yaw: 1.10, pitch: 0.04,  zoom: 2.30, screenX: 0.14, screenY: 0.09 } }
};

const GUNSMITH_CATEGORY_LABELS = {
    AR: 'ASSAULT RIFLE',
    CARBINE: 'CARBINE',
    SMG: 'SUBMACHINE GUN',
    BR: 'BATTLE RIFLE',
    DMR: 'MARKSMAN RIFLE',
    LMG: 'LIGHT MACHINE GUN',
    SR: 'SNIPER RIFLE',
    SG: 'SHOTGUN',
    PISTOL: 'HANDGUN / SIDEARM',
    MELEE: 'MELEE WEAPON'
};

const GUNSMITH_ATTACHMENT_DETAILS = {
    scope: {
        iron:   { short: 'IRON SIGHTS',     mfg: 'FACTORY ISSUE',     desc: 'Standard factory-calibrated metallic aperture sights. Zero weight penalty for maximum handling speed.', pros: ['+ Fastest Aim Down Sight Speed', '+ Unobstructed Peripheral View'], cons: ['- No Optical Magnification'], deltas: { acc: 0, rec: 0, mob: 0, hnd: 0, rng: 0 } },
        reddot: { short: 'SZ REFLEX RED DOT', mfg: 'TEMPUS ARMAMENT', desc: 'Precision reflex optic with a tight sight picture, ultra-thin housing, and clean 2 MOA red dot reticle.', pros: ['+ Precision Sight Picture', '+ 1.35x Optical Clarity', '+ Clean Target Tracking'], cons: ['- Aim Down Sight Speed'], deltas: { acc: 7, rec: 2, mob: -1, hnd: -3, rng: 4 } },
        acog:   { short: 'ACOG 4X SCOPE',   mfg: 'FORGE TAC OPTICS',  desc: 'Fixed 4.0x magnification combat prism optic with illuminated ballistic drop chevron for mid-range engagements.', pros: ['+ 4.0x Magnification Zoom', '+ Mid-Range Target Acquisition'], cons: ['- Aim Down Sight Speed', '- +12% Visual Recoil Climb'], deltas: { acc: 13, rec: -6, mob: -3, hnd: -6, rng: 11 } },
        sniper: { short: '8X SNIPER SCOPE', mfg: 'SCHMIDT & BENDER',  desc: 'High-power 8.0x variable ballistic telescope with mil-dot stadia lines and breath stabilization support.', pros: ['+ 8.0x Long-Range Zoom', '+ Ballistic Mil-Dot Reticle', '+ Extreme Distance Precision'], cons: ['- Heavy Optic Weight', '- Slower ADS & Handling Speed'], deltas: { acc: 18, rec: -9, mob: -5, hnd: -10, rng: 18 } },
        pso1:   { short: 'PSO-1 3X SCOPE',  mfg: 'NPZ OPTICS',        desc: 'Authentic Soviet dovetail marksman scope with illuminated rangefinding chevron reticle.', pros: ['+ Marksman Magnification', '+ Integrated Rangefinder Reticle'], cons: ['- Aim Down Sight Speed', '- Slight Recoil Penalty'], deltas: { acc: 14, rec: -5, mob: -3, hnd: -5, rng: 13 } }
    },
    muzzle: {
        none:        { short: 'FLASH HIDER',      mfg: 'FACTORY ISSUE',      desc: 'Standard threaded birdcage flash suppressor. Disperses muzzle gases with zero added barrel weight.', pros: ['+ No Weight or Handling Penalty'], cons: ['- Standard Muzzle Signature'], deltas: { acc: 0, rec: 0, mob: 0, hnd: 0, rng: 0 } },
        suppressor:  { short: 'HARBINGER D20',    mfg: 'KASTOVIA SYNDICATE', desc: 'Monolithic multi-baffle sound suppressor. Masks acoustic report, eliminates muzzle flash, and dampens vertical climb.', pros: ['+ Sound Suppression', '+ +22% Vertical Recoil Control', '+ +18% Horizontal Stability'], cons: ['- Aim Down Sight Speed', '- Aim Walking Steadiness'], deltas: { acc: 7, rec: 15, mob: -3, hnd: -4, rng: 6 } },
        compensator: { short: 'COMPENSATOR',      mfg: 'ZLR TACTICAL',       desc: 'Precision-machined side gas ports counter horizontal barrel drift during sustained automatic fire.', pros: ['+ +35% Horizontal Recoil Control', '+ +8% Vertical Recoil Control'], cons: ['- Louder Muzzle Blast', '- Aim Down Sight Speed'], deltas: { acc: 8, rec: 16, mob: -2, hnd: -3, rng: 0 } },
        brake:       { short: 'HEAVY MUZZLE BRAKE', mfg: 'FORGE TAC',        desc: 'Dual-chamber heavy baffle brake that vents propellant gases upward to aggressively eliminate vertical climb.', pros: ['+ +30% Vertical Recoil Control', '+ Faster Recoil Centering'], cons: ['- +5% Horizontal Recoil Drift', '- Handling Speed'], deltas: { acc: 5, rec: 15, mob: -2, hnd: -4, rng: 0 } }
    },
    handle: {
        none:     { short: 'STANDARD HANDGUARD', mfg: 'FACTORY ISSUE',    desc: 'Factory lower handguard rail with no underbarrel grip attached for lightest front-end weight.', pros: ['+ Maximum Mobility & Handling'], cons: ['- Base Recoil Pattern'], deltas: { acc: 0, rec: 0, mob: 0, hnd: 0, rng: 0 } },
        vertical: { short: 'MERC FOREGRIP',      mfg: 'MERC DEFENSE',     desc: 'Extended vertical polymer foregrip providing strong downward leverage against vertical muzzle climb.', pros: ['+ +25% Vertical Recoil Control', '+ +12% Horizontal Stability', '+ Hipfire Accuracy'], cons: ['- Aim Walking Movement Speed', '- Slight ADS Penalty'], deltas: { acc: 6, rec: 18, mob: -3, hnd: -2, rng: 0 } },
        angled:   { short: 'PHASE-3 GRIP',       mfg: 'PHASE-3 TACTICAL', desc: 'Low-profile angled foregrip promoting an ergonomic wrist angle for faster sight alignment and stability.', pros: ['+ Aim Down Sight Speed', '+ +15% Horizontal Recoil Control', '+ +12% Vertical Control'], cons: ['- Less Vertical Damping Than Merc Grip'], deltas: { acc: 7, rec: 12, mob: 2, hnd: 8, rng: 0 } },
        stubby:   { short: 'BRUEN STUBBY GRIP',  mfg: 'BRUEN OPS',        desc: 'Compact short-profile foregrip engineered to lock down side-to-side weapon bounce during sustained fire.', pros: ['+ +25% Horizontal Recoil Control', '+ +18% Vertical Recoil Control'], cons: ['- Minor Sprint-to-Fire Penalty'], deltas: { acc: 9, rec: 16, mob: -1, hnd: 3, rng: 0 } },
        skeleton: { short: 'XTEN SKELETON GRIP', mfg: 'XTEN ARMORY',      desc: 'CNC-milled skeletonized aluminum foregrip combining ultralight handling with crisp recoil control.', pros: ['+ +20% Horizontal Recoil Control', '+ +14% Vertical Recoil Control', '+ Handling Speed'], cons: ['- Less Mass Damping on Heavy Calibers'], deltas: { acc: 6, rec: 13, mob: 3, hnd: 7, rng: 0 } },
        folding:  { short: 'FSS FOLDING GRIP',   mfg: 'FSS TACTICAL',     desc: 'Hinged tactical foregrip with textured rubberized ribs for dependable vertical muzzle control.', pros: ['+ +22% Vertical Recoil Control', '+ +10% Horizontal Control'], cons: ['- Slight Aim Down Sight Penalty'], deltas: { acc: 5, rec: 15, mob: -1, hnd: 2, rng: 0 } }
    },
    stock: {
        standard: { short: 'DEFAULT STOCK',  mfg: 'FACTORY ISSUE', desc: 'Factory-fitted shoulder buttstock offering balanced firing stability and recoil control.', pros: ['+ Balanced Recoil & Mobility'], cons: ['- Standard Handling Speed'], deltas: { acc: 0, rec: 0, mob: 0, hnd: 0, rng: 0 } },
        removed:  { short: 'REMOVE STOCK',   mfg: 'CQB CUSTOM',    desc: 'Removes the shoulder buttstock completely for maximum run-and-gun speed and faster ADS in close quarters.', pros: ['+ +10% Movement Speed', '+ Fastest Sprint-to-Fire & ADS'], cons: ['- +18% Vertical Recoil Climb', '- Reduced Aiming Stability'], deltas: { acc: -6, rec: -12, mob: 22, hnd: 18, rng: 0 } }
    },
    mag: {
        standard: { short: 'STANDARD MAG',     mfg: 'FACTORY ISSUE',     desc: 'Standard capacity factory box magazine for reliable feeding and fast reload speed.', pros: ['+ Fast Reload Speed', '+ No Weight Penalty'], cons: ['- Base Magazine Capacity'], deltas: { acc: 0, rec: 0, mob: 0, hnd: 0, rng: 0 } },
        extended: { short: 'EXTENDED MAG',     mfg: 'MAGPUL INDUSTRIES', desc: 'Extended-length tactical magazine with high-tension follower spring, boosting capacity by +50%.', pros: ['+ +50% Magazine Ammo Capacity', '+ Fewer Combat Reloads'], cons: ['- Slightly Heavier Carry Weight'], deltas: { acc: 0, rec: 0, mob: -3, hnd: -3, rng: 0 } },
        drum:     { short: 'HIGH-CAP DRUM',    mfg: 'BETA COMPANY',      desc: 'High-capacity rotary drum magazine that doubles ammunition capacity (+100%) for sustained suppressive fire.', pros: ['+ +100% Double Ammo Capacity', '+ Maximum Sustained Firepower'], cons: ['- Reduced Mobility & Handling'], deltas: { acc: 0, rec: -2, mob: -8, hnd: -7, rng: 0 } }
    }
};

function getGunsmithAttachmentSvg(part, optKey, isCardMode) {
    const defKey = GUNSMITH_PART_META[part]?.defaultKey;
    if (optKey === defKey) {
        if (isCardMode) {
            return `<svg viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"><path d="M11 11l18 18M29 11L11 29"/></svg>`;
        }
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`;
    }

    if (part === 'scope') {
        if (optKey === 'reddot') {
            return `<svg viewBox="0 0 80 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="16" y="34" width="48" height="6" rx="1" fill="currentColor" fill-opacity="0.25"/>
                <path d="M22 34V16c0-3 3-5 7-5h18c4 0 7 2 7 5v18" fill="currentColor" fill-opacity="0.18"/>
                <circle cx="38" cy="22" r="3" fill="#4ade80" stroke="none"/>
                <path d="M28 40v3M52 40v3"/>
            </svg>`;
        }
        if (optKey === 'acog') {
            return `<svg viewBox="0 0 80 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="20" y="35" width="40" height="5" rx="1" fill="currentColor" fill-opacity="0.25"/>
                <path d="M14 18h14l8-4h18l12 3v14l-12 3H36l-8-4H14z" fill="currentColor" fill-opacity="0.22"/>
                <path d="M28 14h24v-3H28z"/>
                <path d="M26 35v-5M54 35v-5"/>
            </svg>`;
        }
        if (optKey === 'sniper' || optKey === 'pso1') {
            return `<svg viewBox="0 0 80 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M6 20h16l6-3h24l8-4h14v18H60l-8-4H28l-6-3H6z" fill="currentColor" fill-opacity="0.22"/>
                <rect x="36" y="9" width="8" height="4" rx="1" fill="currentColor"/>
                <path d="M24 30v9M54 30v9M18 39h44"/>
            </svg>`;
        }
    }

    if (part === 'muzzle') {
        if (optKey === 'suppressor') {
            return `<svg viewBox="0 0 80 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="8" y="16" width="56" height="16" rx="2" fill="currentColor" fill-opacity="0.28"/>
                <rect x="64" y="19" width="9" height="10" rx="1" fill="currentColor" fill-opacity="0.4"/>
                <path d="M18 16v16M28 16v16M38 16v16M48 16v16"/>
            </svg>`;
        }
        if (optKey === 'compensator') {
            return `<svg viewBox="0 0 80 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="16" y="15" width="44" height="18" rx="2" fill="currentColor" fill-opacity="0.25"/>
                <rect x="60" y="19" width="10" height="10" fill="currentColor" fill-opacity="0.4"/>
                <rect x="23" y="19" width="6" height="10" rx="1"/>
                <rect x="35" y="19" width="6" height="10" rx="1"/>
                <rect x="47" y="19" width="6" height="10" rx="1"/>
            </svg>`;
        }
        if (optKey === 'brake') {
            return `<svg viewBox="0 0 80 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M14 14h42l6 5v10l-6 5H14l4-10z" fill="currentColor" fill-opacity="0.26"/>
                <path d="M26 14v20M40 14v20M62 19h8v10h-8"/>
            </svg>`;
        }
    }

    if (part === 'handle') {
        if (optKey === 'angled' || optKey === 'skeleton') {
            return `<svg viewBox="0 0 80 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="14" y="10" width="52" height="6" rx="1" fill="currentColor" fill-opacity="0.3"/>
                <path d="M18 16l22 24h10l12-24z" fill="currentColor" fill-opacity="0.2"/>
                <path d="M32 20l10 12h6l5-12z"/>
            </svg>`;
        }
        if (optKey === 'stubby') {
            return `<svg viewBox="0 0 80 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="22" y="8" width="36" height="6" rx="1" fill="currentColor" fill-opacity="0.3"/>
                <path d="M31 14h18l-2 22a4 4 0 0 1-4 3h-6a4 4 0 0 1-4-3z" fill="currentColor" fill-opacity="0.24"/>
                <path d="M32 21h16M33 27h14"/>
            </svg>`;
        }
        return `<svg viewBox="0 0 80 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <rect x="22" y="6" width="36" height="6" rx="1" fill="currentColor" fill-opacity="0.3"/>
            <path d="M33 12h14l-1 27a3 3 0 0 1-3 3h-6a3 3 0 0 1-3-3z" fill="currentColor" fill-opacity="0.24"/>
            <path d="M34 19h12M34 25h12M34 31h12"/>
        </svg>`;
    }

    if (part === 'stock') {
        if (optKey === 'removed') {
            return `<svg viewBox="0 0 80 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="20" y="13" width="18" height="22" rx="2" fill="currentColor" fill-opacity="0.26"/>
                <circle cx="42" cy="24" r="4"/>
                <path d="M51 16l14 16M65 16L51 32" stroke-opacity="0.8"/>
            </svg>`;
        }
        return `<svg viewBox="0 0 80 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 15h52v25H44l-18-11H12z" fill="currentColor" fill-opacity="0.25"/>
            <rect x="28" y="11" width="22" height="4" rx="1" fill="currentColor"/>
        </svg>`;
    }

    if (part === 'mag') {
        if (optKey === 'drum') {
            return `<svg viewBox="0 0 80 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <rect x="33" y="4" width="14" height="10" fill="currentColor" fill-opacity="0.3"/>
                <circle cx="40" cy="28" r="15" fill="currentColor" fill-opacity="0.24"/>
                <circle cx="40" cy="28" r="5"/>
            </svg>`;
        }
        return `<svg viewBox="0 0 80 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M32 6h16c1 14 4 26 8 36l-15 3c-5-11-8-23-9-39z" fill="currentColor" fill-opacity="0.25"/>
            <path d="M36 16h11M38 24h11M40 32h11"/>
        </svg>`;
    }

    return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/></svg>`;
}

function getAvailableGunsmithPartsForWeapon(wKey) {
    const key = wKey || currentWeaponKey;
    const w = WEAPONS[key];
    if (!w || w.type === 'MELEE') return [];
    const allowStock = canWeaponChangeStock(key);
    if (key === 'mp5sd' || key === 'groza4' || key === 'honeybadger' || key === 'asval' || key === 'vss' || key === 'sr3m') {
        return allowStock ? ['scope', 'stock', 'handle', 'mag'] : ['scope', 'handle', 'mag'];
    }
    if (w.type === 'SECONDARY') return ['muzzle', 'scope', 'mag'];
    return allowStock ? ['muzzle', 'scope', 'stock', 'handle', 'mag'] : ['muzzle', 'scope', 'handle', 'mag'];
}

function focusCameraOnGunsmithPart(part, animate = true) {
    const meta = GUNSMITH_PART_META[part];
    if (!meta) return;
    const cfg = meta.zoomCfg;
    const aGroup = (loadoutPartAnchorsGroup && loadoutPartAnchorsGroup[part])
        ? loadoutPartAnchorsGroup[part].clone()
        : new THREE.Vector3(0, 0, 0);

    const rot = aGroup.clone().multiplyScalar(cfg.zoom).applyEuler(new THREE.Euler(cfg.pitch, cfg.yaw, 0, 'YXZ'));
    const dist = Math.max(0.25, loadoutCamera.position.z - rot.z);
    const halfH = dist * Math.tan(THREE.MathUtils.degToRad(loadoutCamera.fov / 2));
    const halfW = halfH * (loadoutCamera.aspect || 1.6);

    const desiredX = cfg.screenX * halfW;
    const desiredY = loadoutCamera.position.y * (rot.z / loadoutCamera.position.z) + cfg.screenY * halfH;

    loadoutTargetView.yaw = cfg.yaw;
    loadoutTargetView.pitch = cfg.pitch;
    loadoutTargetView.zoom = cfg.zoom;
    loadoutTargetView.panX = desiredX - rot.x;
    loadoutTargetView.panY = desiredY - rot.y;

    loadoutAutoRotate = false;
    if (animate) {
        loadoutViewLerpActive = true;
    } else {
        Object.assign(loadoutView, loadoutTargetView);
        loadoutViewLerpActive = false;
    }
}

function openGunsmithPart(part) {
    if (part === 'muzzle' && (currentWeaponKey === 'mp5sd' || currentWeaponKey === 'groza4' || currentWeaponKey === 'honeybadger' || currentWeaponKey === 'asval' || currentWeaponKey === 'vss' || currentWeaponKey === 'sr3m')) return;
    const parts = getAvailableGunsmithPartsForWeapon(currentWeaponKey);
    if (!parts.includes(part)) return;

    pfGunsmithFocusPart = part;
    pfCurrentAttachPart = part;
    pfHoveredGunsmithPart = null;

    const screen = document.getElementById('loadout-screen');
    const overviewEl = document.getElementById('pf-gunsmith-overview');
    const focusEl = document.getElementById('pf-gunsmith-focus');
    if (screen) screen.classList.add('gs-focus-mode');
    if (overviewEl) overviewEl.classList.add('hidden');
    if (focusEl) focusEl.classList.remove('hidden');

    if (typeof playUIClick === 'function') {
        try { playUIClick(); } catch (e) {}
    }

    resizeLoadoutViewer();
    focusCameraOnGunsmithPart(part, true);
    renderGunsmithFocusUI(part);
                if (typeof saveActivePreset === 'function') saveActivePreset();
}

function closeGunsmithPart() {
    if (!pfGunsmithFocusPart) return;
    pfGunsmithFocusPart = null;
    pfHoveredGunsmithPart = null;

    const screen = document.getElementById('loadout-screen');
    const overviewEl = document.getElementById('pf-gunsmith-overview');
    const focusEl = document.getElementById('pf-gunsmith-focus');
    if (screen) screen.classList.remove('gs-focus-mode');
    if (focusEl) focusEl.classList.add('hidden');
    if (overviewEl && (pfCurrentSlot === 'primary' || pfCurrentSlot === 'secondary')) {
        overviewEl.classList.remove('hidden');
    }

    resizeLoadoutViewer();
    Object.assign(loadoutTargetView, LOADOUT_VIEW_DEFAULT);
    loadoutViewLerpActive = true;
    loadoutAutoRotate = false;

    renderGunsmithOverviewUI();
    renderLoadoutInfo(WEAPONS[currentWeaponKey]);
}

const _gsWorldPt = new THREE.Vector3();
const _gsLineNodes = new Map();
function updateGunsmithConnectorLines() {
    const svg = document.getElementById('pf-gs-lines-svg');
    const overviewEl = document.getElementById('pf-gunsmith-overview');
    const nodesLayer = document.getElementById('pf-gs-nodes-layer');
    const centerEl = document.getElementById('pf-loadout-center');
    if (!svg || !overviewEl || !nodesLayer || !centerEl) return;
    if (overviewEl.classList.contains('hidden') || pfGunsmithFocusPart) {
        if (svg.style.display !== 'none') svg.style.display = 'none';
        return;
    }
    if (svg.style.display === 'none') svg.style.display = '';
    if (!loadoutPreviewGun || !loadoutPartAnchorsLocal) return;

    const w = centerEl.clientWidth;
    const h = centerEl.clientHeight;
    if (w <= 0 || h <= 0) return;

    const vb = `0 0 ${w} ${h}`;
    if (svg._lastVb !== vb) { svg.setAttribute('viewBox', vb); svg._lastVb = vb; }

    loadoutGunGroup.updateMatrixWorld(true);
    const lo = currentLoadout || loadouts[currentWeaponKey] || {};
    const parts = getAvailableGunsmithPartsForWeapon(currentWeaponKey);
    const activeSet = new Set(parts);
    const centerRect = centerEl.getBoundingClientRect();

    _gsLineNodes.forEach((entry, k) => {
        if (!activeSet.has(k)) {
            entry.poly.style.display = 'none';
            entry.dot.style.display = 'none';
        }
    });

    for (let i = 0; i < parts.length; i++) {
        const part = parts[i];
        const nodeEl = nodesLayer.querySelector(`.pf-gs-node[data-part="${part}"]`);
        const localAnchor = loadoutPartAnchorsLocal[part];
        if (!nodeEl || !localAnchor) continue;

        _gsWorldPt.copy(localAnchor);
        loadoutPreviewGun.localToWorld(_gsWorldPt);
        _gsWorldPt.project(loadoutCamera);

        const ax = (_gsWorldPt.x * 0.5 + 0.5) * w;
        const ay = (-_gsWorldPt.y * 0.5 + 0.5) * h;

        const nodeRect = nodeEl.getBoundingClientRect();
        const nx = (nodeRect.left - centerRect.left) + nodeRect.width * 0.5;
        const ny = (nodeRect.top - centerRect.top) + nodeRect.height * 0.5;

        let bx = nx;
        let by = ny;
        if (Math.abs(ax - nx) > nodeRect.width * 0.35) {
            bx = ax > nx ? (nodeRect.right - centerRect.left) : (nodeRect.left - centerRect.left);
        } else {
            by = ay > ny ? (nodeRect.bottom - centerRect.top) : (nodeRect.top - centerRect.top);
        }

        const midX = bx + (ax - bx) * 0.55;
        const midY = by;

        const defKey = GUNSMITH_PART_META[part]?.defaultKey;
        const isEquipped = lo[part] && lo[part] !== defKey;
        const isHovered = pfHoveredGunsmithPart === part;
        const stateCls = `${isEquipped ? 'equipped' : ''} ${isHovered ? 'hovered' : ''}`.trim();

        let entry = _gsLineNodes.get(part);
        if (!entry) {
            const ns = 'http://www.w3.org/2000/svg';
            const poly = document.createElementNS(ns, 'polyline');
            const dot = document.createElementNS(ns, 'circle');
            svg.appendChild(poly);
            svg.appendChild(dot);
            entry = { poly, dot };
            _gsLineNodes.set(part, entry);
        }
        entry.poly.style.display = '';
        entry.dot.style.display = '';
        const polyCls = `pf-gs-line ${stateCls}`.trim();
        const dotCls = `pf-gs-anchor-dot ${stateCls}`.trim();
        if (entry.poly._cls !== polyCls) { entry.poly.setAttribute('class', polyCls); entry.poly._cls = polyCls; }
        if (entry.dot._cls !== dotCls) { entry.dot.setAttribute('class', dotCls); entry.dot._cls = dotCls; }
        const pts = `${bx.toFixed(1)},${by.toFixed(1)} ${midX.toFixed(1)},${midY.toFixed(1)} ${ax.toFixed(1)},${ay.toFixed(1)}`;
        if (entry.poly._pts !== pts) { entry.poly.setAttribute('points', pts); entry.poly._pts = pts; }
        const cx = ax.toFixed(1), cy = ay.toFixed(1), r = isHovered ? '5.2' : '4';
        if (entry.dot._cx !== cx) { entry.dot.setAttribute('cx', cx); entry.dot._cx = cx; }
        if (entry.dot._cy !== cy) { entry.dot.setAttribute('cy', cy); entry.dot._cy = cy; }
        if (entry.dot._r !== r) { entry.dot.setAttribute('r', r); entry.dot._r = r; }
    }
}

function renderGunsmithOverviewUI() {
    const overviewEl = document.getElementById('pf-gunsmith-overview');
    const nodesLayer = document.getElementById('pf-gs-nodes-layer');
    if (!overviewEl || !nodesLayer) return;

    const isGunSlot = (pfCurrentSlot === 'primary' || pfCurrentSlot === 'secondary');
    if (!isGunSlot || pfGunsmithFocusPart) {
        overviewEl.classList.add('hidden');
        return;
    }
    overviewEl.classList.remove('hidden');

    const w = WEAPONS[currentWeaponKey];
    const meta = WEAPON_META[currentWeaponKey] || { caliber: 'Standard', category: 'AR' };
    const lo = currentLoadout || loadouts[currentWeaponKey] || {};

    const catEl = document.getElementById('pf-gs-weapon-cat');
    if (catEl) catEl.textContent = GUNSMITH_CATEGORY_LABELS[meta.category] || 'TACTICAL FIREARM';
    const titleEl = document.getElementById('pf-gs-weapon-title');
    if (titleEl && w) titleEl.textContent = w.shortName || w.name.split(' ')[0];
    const calEl = document.getElementById('pf-gs-weapon-caliber');
    if (calEl) calEl.textContent = `LEVEL 20 / 20 • ${meta.caliber}`;

    const parts = getAvailableGunsmithPartsForWeapon(currentWeaponKey);
    nodesLayer.innerHTML = '';

    let modCount = 0;
    parts.forEach(part => {
        const partMeta = GUNSMITH_PART_META[part];
        if (!partMeta) return;
        let curVal = lo[part] || partMeta.defaultKey;
        if (!ATTACHMENTS[part] || !ATTACHMENTS[part][curVal]) {
            curVal = partMeta.defaultKey;
            lo[part] = curVal;
        }
        const isEquipped = curVal !== partMeta.defaultKey;
        if (isEquipped) modCount++;

        const attDetail = GUNSMITH_ATTACHMENT_DETAILS[part]?.[curVal];
        let attName = attDetail ? attDetail.short : (ATTACHMENTS[part]?.[curVal]?.name || partMeta.label);
        if ((currentWeaponKey === 'aug' || currentWeaponKey === 'g36') && part === 'scope' && curVal === 'iron') {
            attName = currentWeaponKey === 'g36' ? 'G36 3.0X SCOPE' : 'AUG 3.0X SCOPE';
        }

        const node = document.createElement('div');
        node.className = `pf-gs-node ${isEquipped ? 'is-equipped' : 'is-default'}`;
        node.setAttribute('data-part', part);

        const svgIcon = getGunsmithAttachmentSvg(part, curVal, false);
        const topText = isEquipped ? attName : partMeta.label;
        const subText = isEquipped ? partMeta.label : attName;

        node.innerHTML = `
            <div class="pf-gs-node-icon">${svgIcon}</div>
            <div class="pf-gs-node-text">
                <span class="pf-gs-node-title">${topText}</span>
                <span class="pf-gs-node-sub">${subText}</span>
            </div>
        `;

        node.addEventListener('mouseenter', () => { pfHoveredGunsmithPart = part; });
        node.addEventListener('mouseleave', () => { if (pfHoveredGunsmithPart === part) pfHoveredGunsmithPart = null; });
        node.addEventListener('click', (e) => {
            e.stopPropagation();
            openGunsmithPart(part);
        });

        nodesLayer.appendChild(node);
    });

    const pipsEl = document.getElementById('pf-gs-mod-pips');
    const numEl = document.getElementById('pf-gs-mod-num');
    const resetBtn = document.getElementById('pf-gs-reset-btn');
    const totalSlots = parts.length;
    if (pipsEl) {
        let pipsHtml = '';
        for (let i = 0; i < totalSlots; i++) {
            pipsHtml += `<span class="pf-gs-pip ${i < modCount ? 'filled' : ''}"></span>`;
        }
        pipsEl.innerHTML = pipsHtml;
    }
    if (numEl) numEl.textContent = `${modCount}/${totalSlots}`;
    if (resetBtn) {
        resetBtn.classList.toggle('hidden', modCount === 0);
    }
}

function updateGunsmithFocusDetailPanel(part, previewOptKey) {
    const partMeta = GUNSMITH_PART_META[part];
    const lo = currentLoadout || loadouts[currentWeaponKey] || {};
    let optKey = previewOptKey || lo[part] || partMeta?.defaultKey;
    if (!ATTACHMENTS[part] || !ATTACHMENTS[part][optKey]) {
        optKey = partMeta?.defaultKey;
    }
    let detail = (currentWeaponKey === 'aug' && part === 'scope' && optKey === 'iron') ? {
        short: 'AUG 3.0X INTEGRATED SCOPE',
        mfg: 'STEYR ARMS AUSTRIA',
        desc: 'Factory-integrated 3.0x telescopic optic housed inside the upper receiver carrying handle. Features the classic 300m range donut-and-dot reticle with zero rail obstruction.',
        pros: ['+ 3.0x Optical Magnification Zoom', '+ Iconic Donut-of-Death Circle Reticle', '+ High-Clarity Austrian Glass Optics'],
        cons: ['- Aim Down Sight Speed', '- Constricted Peripheral Sight Picture'],
        deltas: { acc: 10, rec: 4, mob: -1, hnd: -2, rng: 12 }
    } : (currentWeaponKey === 'g36' && part === 'scope' && optKey === 'iron') ? {
        short: 'G36 3.0X INTEGRATED SCOPE',
        mfg: 'HENSOLDT AG GERMANY',
        desc: 'Factory-integrated 3.0x telescopic sight built directly into the HK G36 carry handle bridge. Delivers crisp medium-to-long range target acquisition with zero rail clutter.',
        pros: ['+ 3.0x Optical Magnification Zoom', '+ Integrated Carry-Handle Glass Optic', '+ Clear BDC Reticle for 5.56 NATO'],
        cons: ['- Aim Down Sight Speed', '- Constricted Peripheral Sight Picture'],
        deltas: { acc: 10, rec: 4, mob: -1, hnd: -2, rng: 12 }
    } : (GUNSMITH_ATTACHMENT_DETAILS[part]?.[optKey] || {
        short: (ATTACHMENTS[part]?.[optKey]?.name || optKey).toUpperCase(),
        mfg: 'PHANTOM ARMAMENT',
        desc: 'Tactical weapon modification.',
        pros: [],
        cons: [],
        deltas: { acc: 0, rec: 0, mob: 0, hnd: 0, rng: 0 }
    });

    const catNameEl = document.getElementById('pf-gs-focus-cat-name');
    if (catNameEl && partMeta) catNameEl.textContent = partMeta.header;

    const titleEl = document.getElementById('pf-gs-focus-title');
    if (titleEl) titleEl.textContent = detail.short;

    const mfgEl = document.getElementById('pf-gs-focus-mfg');
    if (mfgEl) mfgEl.textContent = detail.mfg;

    const descEl = document.getElementById('pf-gs-focus-desc');
    if (descEl) descEl.textContent = detail.desc;

    const prosEl = document.getElementById('pf-gs-pros-list');
    if (prosEl) {
        prosEl.innerHTML = (detail.pros && detail.pros.length)
            ? detail.pros.map(p => `<li>${p}</li>`).join('')
            : `<li class="pf-gs-pc-neutral">None</li>`;
    }

    const consEl = document.getElementById('pf-gs-cons-list');
    if (consEl) {
        consEl.innerHTML = (detail.cons && detail.cons.length)
            ? detail.cons.map(c => `<li>${c}</li>`).join('')
            : `<li class="pf-gs-pc-neutral">No Cons</li>`;
    }

    const w = WEAPONS[currentWeaponKey] || WEAPONS.m4a1;
    const baseDmg = Math.max(18, Math.min(96, Math.round((w.damage || 34) * 0.85)));
    const baseRpm = Math.max(15, Math.min(96, Math.round(((w.fireRate || 600) / 1000) * 90)));
    const baseRng = Math.max(22, Math.min(95, Math.round((w.range1 || 100) * 0.65)));
    const baseAcc = Math.max(25, Math.min(92, Math.round(92 - (w.spreadBase || 4) * 2.2)));
    const baseRec = Math.max(25, Math.min(90, Math.round(88 - (w.recoilClimb || 0.03) * 750)));
    const baseMob = w.type === 'SECONDARY' ? 84 : (w.fireRate > 750 ? 74 : 64);
    const baseHnd = w.type === 'SECONDARY' ? 86 : 68;

    const d = detail.deltas || {};
    const setBar = (key, baseVal, deltaVal) => {
        const baseEl = document.getElementById(`gs-bar-${key}`);
        const deltaEl = document.getElementById(`gs-delta-${key}`);
        if (!baseEl || !deltaEl) return;
        const clampedBase = Math.max(10, Math.min(95, baseVal));
        if (!deltaVal) {
            baseEl.style.width = `${clampedBase}%`;
            deltaEl.style.width = '0%';
            deltaEl.className = 'pf-gs-sbar-delta';
        } else if (deltaVal > 0) {
            baseEl.style.width = `${clampedBase}%`;
            const wDelta = Math.min(98 - clampedBase, deltaVal);
            deltaEl.style.left = `${clampedBase}%`;
            deltaEl.style.width = `${Math.max(0, wDelta)}%`;
            deltaEl.className = 'pf-gs-sbar-delta pos';
        } else {
            const newVal = Math.max(8, clampedBase + deltaVal);
            baseEl.style.width = `${newVal}%`;
            deltaEl.style.left = `${newVal}%`;
            deltaEl.style.width = `${clampedBase - newVal}%`;
            deltaEl.className = 'pf-gs-sbar-delta neg';
        }
    };

    setBar('dmg', baseDmg, d.dmg || 0);
    setBar('rpm', baseRpm, d.rpm || 0);
    setBar('rng', baseRng, d.rng || 0);
    setBar('acc', baseAcc, d.acc || 0);
    setBar('rec', baseRec, d.rec || 0);
    setBar('mob', baseMob, d.mob || 0);
    setBar('hnd', baseHnd, d.hnd || 0);

    const simMag = part === 'mag' ? optKey : (lo.mag || 'standard');
    const magMod = (ATTACHMENTS.mag[simMag] && ATTACHMENTS.mag[simMag].clipMod) || 1.0;
    const rounds = Math.round((w.maxClip || 30) * magMod);
    const roundsEl = document.getElementById('gs-val-rounds');
    if (roundsEl) roundsEl.textContent = String(rounds);
    const resEl = document.getElementById('gs-val-reserve');
    if (resEl) resEl.textContent = String(w.reserve || 120);
}

function renderGunsmithFocusUI(part) {
    const trayEl = document.getElementById('pf-gs-cards-tray');
    const partTabsEl = document.getElementById('pf-gs-focus-part-tabs');
    if (!trayEl) return;

    const availParts = getAvailableGunsmithPartsForWeapon(currentWeaponKey);
    if (partTabsEl) {
        partTabsEl.innerHTML = '';
        availParts.forEach(pKey => {
            const pMeta = GUNSMITH_PART_META[pKey];
            const pill = document.createElement('button');
            pill.type = 'button';
            pill.className = `pf-gs-part-pill ${pKey === part ? 'active' : ''}`;
            pill.textContent = pMeta ? pMeta.header : pKey.toUpperCase();
            pill.addEventListener('click', () => {
                if (pKey !== pfGunsmithFocusPart) openGunsmithPart(pKey);
            });
            partTabsEl.appendChild(pill);
        });
    }

    const options = ATTACHMENTS[part] || {};
    const lo = currentLoadout || loadouts[currentWeaponKey] || {};
    const defKey = GUNSMITH_PART_META[part]?.defaultKey;
    let curVal = lo[part] || defKey;
    if (!ATTACHMENTS[part] || !ATTACHMENTS[part][curVal]) {
        curVal = defKey;
        lo[part] = defKey;
    }

    trayEl.innerHTML = '';
    const isSvd = currentWeaponKey === 'svd' || currentWeaponKey === 'vss';
    const isPistol = WEAPONS[currentWeaponKey]?.type === 'SECONDARY';

    Object.keys(options).forEach(optKey => {
        if (part === 'scope' && optKey === 'pso1' && !isSvd) return;
        if (isPistol && (part === 'stock' || part === 'handle') && optKey !== 'standard' && optKey !== 'none') return;
        if (part === 'stock' && optKey !== 'standard' && !canWeaponChangeStock(currentWeaponKey)) return;
        if (part === 'mag' && optKey === 'drum' && NO_DETACHABLE_MAG[currentWeaponKey]) return;

        const isSelected = (curVal === optKey);
        const isNoneCard = (optKey === defKey);
        const detail = ((currentWeaponKey === 'aug' || currentWeaponKey === 'g36') && part === 'scope' && optKey === 'iron')
            ? { short: currentWeaponKey === 'g36' ? 'G36 3.0X SCOPE' : 'AUG 3.0X SCOPE' }
            : GUNSMITH_ATTACHMENT_DETAILS[part]?.[optKey];
        const cardTitle = detail ? detail.short : options[optKey].name;

        const card = document.createElement('div');
        card.className = `pf-gs-card ${isSelected ? 'active' : ''} ${isNoneCard ? 'is-none-card' : ''}`;
        card.setAttribute('data-opt', optKey);
        card.innerHTML = `
            <div class="pf-gs-card-icon">${getGunsmithAttachmentSvg(part, optKey, true)}</div>
            <div class="pf-gs-card-name">${cardTitle}</div>
            <div class="pf-gs-card-foot">
                <span class="pf-gs-card-foot-dot"></span>
                <span>${isSelected ? 'EQUIPPED' : 'EQUIP'}</span>
            </div>
        `;

        card.addEventListener('mouseenter', () => {
            updateGunsmithFocusDetailPanel(part, optKey);
        });
        card.addEventListener('mouseleave', () => {
            updateGunsmithFocusDetailPanel(part, currentLoadout ? currentLoadout[part] : curVal);
        });
        card.addEventListener('click', () => {
            if (currentLoadout) {
                currentLoadout[part] = optKey;
                if (typeof playUIClick === 'function') {
                    try { playUIClick(); } catch (e) {}
                }
                rebuildWeaponMesh();
                updateLoadoutViewer();
                renderLoadoutInfo(WEAPONS[currentWeaponKey]);
                renderGunsmithFocusUI(part);
            }
        });

        trayEl.appendChild(card);
    });

    updateGunsmithFocusDetailPanel(part, curVal);
}

function refreshPfLoadoutUI() {
    // 1. Update Category tabs (AR, SMG, BR, DMR, LMG, SR, SG)
    const classTabs = document.getElementById('pf-class-tabs');
    if (classTabs) {
        classTabs.style.visibility = (pfCurrentSlot === 'primary') ? 'visible' : 'hidden';
    }
    document.querySelectorAll('.pf-class-tab').forEach(tab => {
        const cat = tab.getAttribute('data-cat') || tab.getAttribute('data-class');
        tab.classList.toggle('active', cat === pfCurrentCategory);
    });

    // 2. Update Slot sidebar
    document.querySelectorAll('.pf-slot-btn').forEach(btn => {
        btn.classList.toggle('active', btn.getAttribute('data-slot') === pfCurrentSlot);
    });

    if (pfCurrentSlot !== 'primary' && pfCurrentSlot !== 'secondary' && pfGunsmithFocusPart) {
        closeGunsmithPart();
    }

    const weaponListEl = document.getElementById('pf-weapon-list');
    const attachPanel = document.getElementById('pf-attach-config-panel');
    if (weaponListEl) weaponListEl.classList.remove('hidden');
    if (attachPanel) attachPanel.classList.add('hidden');
    renderPfWeaponListUI();

    if (pfCurrentSlot === 'grenade') {
        renderLoadoutUtilityInfo(UTILITIES[selectedGrenadeKey]);
    } else if (pfCurrentSlot === 'equipment') {
        renderLoadoutUtilityInfo(UTILITIES[selectedEquipmentKey]);
    } else {
        renderLoadoutInfo(WEAPONS[currentWeaponKey]);
    }
    if (typeof updateLoadoutViewer === 'function') updateLoadoutViewer();

    if (pfGunsmithFocusPart) {
        renderGunsmithFocusUI(pfGunsmithFocusPart);
    } else {
        renderGunsmithOverviewUI();
    }
}

function renderPfUtilityListUI(listEl, slotType = 'grenade') {
    listEl.innerHTML = '';
    const container = document.createElement('div');
    container.className = 'pf-utility-grid';

    const ids = (slotType === 'equipment') ? EQUIPMENT_IDS : GRENADE_IDS;
    const equippedId = (slotType === 'equipment') ? selectedEquipmentKey : selectedGrenadeKey;
    const focusedId = (activeUtilityId && ids.includes(activeUtilityId)) ? activeUtilityId : equippedId;

    ids.forEach(id => {
        const u = UTILITIES[id];
        if (!u) return;
        const isEquipped = (id === equippedId);
        const isFocused = (id === focusedId);
        const card = document.createElement('div');
        card.className = `pf-utility-card ${isEquipped ? 'active' : ''} ${isFocused ? 'selected' : ''}`;
        card.setAttribute('data-utility', id);
        card.innerHTML = `
            <div class="pf-u-left">
                <span class="pf-u-icon" aria-hidden="true"></span>
                <div class="pf-u-info">
                    <span class="pf-u-name">${u.name}</span>
                    <span class="pf-u-type">${u.type} &middot; MAX ${u.maxCount}</span>
                </div>
            </div>
            <div class="pf-u-right">
                <span class="pf-item-badge ${isEquipped ? 'pf-badge-equipped' : ''}">${isEquipped ? 'EQUIPPED' : 'SELECT'}</span>
            </div>
        `;
        card.addEventListener('click', () => {
            if (slotType === 'equipment') {
                selectedEquipmentKey = id;
            } else {
                selectedGrenadeKey = id;
            }
            activeUtilityId = id;
            if (typeof uxAudioPlay === 'function') {
                try { uxAudioPlay('select', { gain: 0.7 }); } catch (e) {}
            }
            if (typeof saveActivePreset === 'function') saveActivePreset();
            renderPfUtilityListUI(listEl, slotType);
            renderLoadoutUtilityInfo(u);
            if (typeof updateLoadoutViewer === 'function') updateLoadoutViewer();
        });
        container.appendChild(card);
    });

    listEl.appendChild(container);
    const activeU = UTILITIES[focusedId] || UTILITIES[equippedId] || UTILITIES[ids[0]];
    if (activeU) renderLoadoutUtilityInfo(activeU);
}

function renderLoadoutUtilityInfo(u) {
    if (!u) return;
    const set = (id, text) => {
        const el = document.getElementById(id);
        if (el) el.innerText = text;
    };

    const isGrenade = GRENADE_IDS.includes(u.id);
    const slotKeyLabel = isGrenade ? '4 / G' : '5';

    set('pf-card-title', u.shortName || u.name.split(' ')[0]);
    set('pf-stat-kills', `${playerKillStreak} STREAK`);
    set('pf-stat-optics', `SLOT: [${slotKeyLabel}]`);
    set('pf-stat-barrel', `TYPE: ${u.type}`);
    set('pf-stat-other', `REGEN: 5 / 10 STREAK`);
    set('pf-stat-ammo', `CAPACITY: ${u.maxCount}`);

    const barAcc = document.getElementById('pf-bar-acc');
    if (barAcc) barAcc.style.width = '95%';
    const barHip = document.getElementById('pf-bar-hip');
    if (barHip) barHip.style.width = '85%';
    const barSight = document.getElementById('pf-bar-sight');
    if (barSight) barSight.style.width = '90%';

    set('pf-spec-ammo', `${utilityCounts[u.id] ?? u.maxCount} / ${u.maxCount}`);
    set('pf-spec-rpm', `CD: ${((u.cooldown || 800) / 1000).toFixed(1)}s`);
    set('pf-spec-modes', u.desc);
    set('pf-spec-velocity', u.radius ? `RADIUS ${u.radius}m` : (u.duration ? `DUR ${u.duration}s` : 'INSTANT'));
    set('pf-spec-pen', u.damage ? `${u.damage} DMG` : (u.healAmount ? `+${u.healAmount} HP` : 'TACTICAL'));
}

let pfPreviewSkin = null;

function getActiveDisplayedLoadoutSkinId() {
    if (pfCurrentSlot === 'skins' && pfPreviewSkin && pfPreviewSkin.weaponKey === currentWeaponKey && pfPreviewSkin.skinId) {
        return pfPreviewSkin.skinId;
    }
    const lo = (typeof loadouts !== 'undefined' && loadouts[currentWeaponKey]) ? loadouts[currentWeaponKey] : null;
    return (lo && lo.skin) ? lo.skin : 'default';
}

function updateLoadoutSkinBackdrop() {
    const screen = document.getElementById('loadout-screen');
    const center = document.getElementById('pf-loadout-center');
    const skinId = getActiveDisplayedLoadoutSkinId();
    const isThemed = Boolean(
        skinId && skinId !== 'default' && (
            typeof window.hasCustomSkinBackground === 'function'
                ? window.hasCustomSkinBackground(skinId)
                : skinId === 'hackusation'
        )
    );
    const theme = (isThemed && typeof window.getSkinTheme === 'function') ? window.getSkinTheme(skinId) : null;
    [screen, center].forEach((el) => {
        if (!el) return;
        if (isThemed && theme) {
            el.setAttribute('data-skin-theme', theme.themeKey || skinId);
            el.style.setProperty('--skin-accent', theme.accent);
            el.style.setProperty('--skin-accent-2', theme.accent2);
            el.style.setProperty('--skin-bg-dark', theme.bgDark);
        } else {
            el.removeAttribute('data-skin-theme');
            el.style.removeProperty('--skin-accent');
            el.style.removeProperty('--skin-accent-2');
            el.style.removeProperty('--skin-bg-dark');
        }
    });
}

function clearPfPreviewSkin() {
    pfPreviewSkin = null;
    updatePfSkinPreviewMask();
    updateLoadoutSkinBackdrop();
}

function updatePfSkinPreviewMask() {
    updateLoadoutSkinBackdrop();
    const mask = document.getElementById('pf-skin-preview-mask');
    if (!mask) return;
    const showMask = Boolean(pfCurrentSlot === 'skins' && pfPreviewSkin && pfPreviewSkin.weaponKey === currentWeaponKey);
    mask.classList.toggle('hidden', !showMask);
    if (!showMask) return;
    const w = WEAPONS[currentWeaponKey];
    const wName = w ? (w.shortName || w.name) : currentWeaponKey.toUpperCase();
    const isAvailToday = !(pfPreviewSkin.caseId && window.CaseSystem && typeof window.CaseSystem.isExclusiveCrateAvailableToday === 'function')
        || window.CaseSystem.isExclusiveCrateAvailableToday(pfPreviewSkin.caseId);
    const rot = (window.CaseSystem && typeof window.CaseSystem.getDailyRotationState === 'function')
        ? window.CaseSystem.getDailyRotationState()
        : null;
    const waitDays = (!isAvailToday && rot && typeof rot.daysUntil === 'function') ? rot.daysUntil(pfPreviewSkin.caseId) : 0;

    const subEl = document.getElementById('pf-preview-sub');
    if (subEl) {
        if (pfPreviewSkin.caseName && !isAvailToday) {
            subEl.textContent = `LOCKED SKIN (${wName} | ${pfPreviewSkin.skinName}) — ${pfPreviewSkin.caseName.toUpperCase()} ROTATES BACK IN ${waitDays}D`;
        } else {
            subEl.textContent = pfPreviewSkin.caseName
                ? `LOCKED SKIN (${wName} | ${pfPreviewSkin.skinName}) — DROPS ONLY IN ${pfPreviewSkin.caseName.toUpperCase()}`
                : `LOCKED SKIN (${wName} | ${pfPreviewSkin.skinName}) — NOT OBTAINED`;
        }
    }
    const caseBtn = document.getElementById('pf-goto-skin-case-btn');
    if (caseBtn) {
        caseBtn.classList.toggle('hidden', !pfPreviewSkin.caseId);
        if (pfPreviewSkin.caseId) {
            if (!isAvailToday) {
                caseBtn.textContent = `ROTATES IN ${waitDays}D · VIEW TODAY'S CRATE`;
            } else {
                caseBtn.textContent = pfPreviewSkin.caseName ? `OPEN ${pfPreviewSkin.caseName.toUpperCase()}` : 'OPEN EXCLUSIVE CRATE';
            }
        }
    }
}

let _pfAdTimerId = null;
function closeRewardedSkinAd() {
    if (_pfAdTimerId) { clearInterval(_pfAdTimerId); _pfAdTimerId = null; }
    const modal = document.getElementById('pf-ad-modal');
    if (modal) modal.classList.add('hidden');
}

function openRewardedSkinAd(weaponKey, skinId, skinName) {
    const modal = document.getElementById('pf-ad-modal');
    if (!modal) return;
    if (_pfAdTimerId) { clearInterval(_pfAdTimerId); _pfAdTimerId = null; }

    const w = WEAPONS[weaponKey];
    const wName = w ? (w.shortName || w.name) : weaponKey.toUpperCase();
    const titleEl = document.getElementById('pf-ad-skin-title');
    const timerEl = document.getElementById('pf-ad-timer-text');
    const fillEl = document.getElementById('pf-ad-progress-fill');
    const statusEl = document.getElementById('pf-ad-status');
    const claimBtn = document.getElementById('pf-ad-claim-btn');

    if (titleEl) titleEl.textContent = `${wName} | ${skinName || skinId.toUpperCase()}`;
    if (timerEl) timerEl.textContent = '5s';
    if (fillEl) fillEl.style.width = '0%';
    if (statusEl) statusEl.textContent = 'Playing advertisement...';
    if (claimBtn) {
        claimBtn.disabled = true;
        claimBtn.textContent = 'WAIT 5s...';
        claimBtn.onclick = null;
    }

    modal.classList.remove('hidden');
    const TOTAL_MS = 5000;
    const t0 = performance.now();
    _pfAdTimerId = setInterval(() => {
        const elapsed = performance.now() - t0;
        const pct = Math.min(100, (elapsed / TOTAL_MS) * 100);
        const remSec = Math.max(0, Math.ceil((TOTAL_MS - elapsed) / 1000));
        if (fillEl) fillEl.style.width = `${pct.toFixed(1)}%`;
        if (elapsed >= TOTAL_MS) {
            clearInterval(_pfAdTimerId);
            _pfAdTimerId = null;
            if (timerEl) timerEl.textContent = '✓';
            if (statusEl) statusEl.textContent = 'Ad complete! Reward ready to claim.';
            if (claimBtn) {
                claimBtn.disabled = false;
                claimBtn.textContent = 'CLAIM & EQUIP (1 MATCH)';
                claimBtn.onclick = () => {
                    const prevSkin = loadouts[weaponKey] ? loadouts[weaponKey].skin : 'default';
                    if (window.CaseSystem && typeof window.CaseSystem.grantTrialSkin === 'function') {
                        window.CaseSystem.grantTrialSkin(weaponKey, skinId, prevSkin);
                    } else if (loadouts[weaponKey]) {
                        loadouts[weaponKey].skin = skinId;
                    }
                    pfPreviewSkin = null;
                    closeRewardedSkinAd();
                    if (typeof rebuildWeaponMesh === 'function') rebuildWeaponMesh();
                    if (typeof updateLoadoutViewer === 'function') updateLoadoutViewer();
                    if (typeof refreshPfLoadoutUI === 'function') refreshPfLoadoutUI();
                };
            }
        } else {
            if (timerEl) timerEl.textContent = `${remSec}s`;
            if (claimBtn) claimBtn.textContent = `WAIT ${remSec}s...`;
        }
    }, 60);
}

window.openLoadoutSkinPreview = function(weaponKey, skinId) {
    if (window.UIStore && typeof window.UIStore.setScreen === 'function') {
        window.UIStore.setScreen('loadout');
    }
    const ls = document.getElementById('loadout-screen');
    if (ls) ls.classList.remove('hidden');
    if (weaponKey && WEAPONS[weaponKey]) {
        selectLoadoutWeapon(weaponKey);
    }
    pfCurrentSlot = 'skins';
    if (skinId && window.CaseSystem && typeof window.CaseSystem.canEquipSkin === 'function' && window.CaseSystem.canEquipSkin(weaponKey, skinId)) {
        if (loadouts[weaponKey]) loadouts[weaponKey].skin = skinId;
        pfPreviewSkin = null;
    } else if (skinId) {
        const meta = (typeof window.getSkinMeta === 'function') ? window.getSkinMeta(skinId) : null;
        const cDef = (meta && meta.caseId && window.CaseSystem && typeof window.CaseSystem.getCaseById === 'function')
            ? window.CaseSystem.getCaseById(meta.caseId)
            : null;
        pfPreviewSkin = {
            weaponKey,
            skinId,
            caseId: meta ? meta.caseId : null,
            caseName: cDef ? cDef.name : '',
            skinName: meta ? meta.name : skinId.toUpperCase()
        };
    }
    requestAnimationFrame(() => {
        resizeLoadoutViewer();
        if (typeof refreshPfLoadoutUI === 'function') refreshPfLoadoutUI();
        updateLoadoutViewer();
    });
};

function renderPfSkinListUI(listEl) {
    if (!WEAPONS[currentWeaponKey]) currentWeaponKey = selectedPrimaryKey;
    const weapon = WEAPONS[currentWeaponKey];
    const lo = loadouts[currentWeaponKey] || (loadouts[currentWeaponKey] = { ...defaultLoadout, gun: currentWeaponKey });
    if (!lo.skin) lo.skin = 'default';

    const skins = (typeof window.getWeaponSkins === 'function')
        ? window.getWeaponSkins(currentWeaponKey)
        : [{ id: 'default', name: 'DEFAULT', owned: true, locked: false }];

    // Sanitize equipped skin if unowned & not on active 1-match trial
    if (window.CaseSystem && typeof window.CaseSystem.canEquipSkin === 'function' && lo.skin !== 'default' && !window.CaseSystem.canEquipSkin(currentWeaponKey, lo.skin)) {
        lo.skin = 'default';
    }
    const activeSkin = skins.some(s => s.id === lo.skin && !s.locked) ? lo.skin : 'default';

    if (pfPreviewSkin && pfPreviewSkin.weaponKey === currentWeaponKey) {
        const previewEntry = skins.find(s => s.id === pfPreviewSkin.skinId);
        if (!previewEntry || !previewEntry.locked) pfPreviewSkin = null;
    } else if (pfPreviewSkin && pfPreviewSkin.weaponKey !== currentWeaponKey) {
        pfPreviewSkin = null;
    }

    const skinnedWeapons = (typeof window.getWeaponsWithSkins === 'function')
        ? window.getWeaponsWithSkins().filter(k => WEAPONS[k])
        : [];
    const quickTargets = Array.from(new Set([selectedPrimaryKey, selectedSecondaryKey, ...skinnedWeapons].filter(k => k && WEAPONS[k])));

    listEl.innerHTML = '';

    const header = document.createElement('div');
    header.style.cssText = 'flex-shrink:0;padding:8px 10px 8px;border-bottom:1px solid rgba(255,255,255,0.08);margin-bottom:6px;';
    const titleDiv = document.createElement('div');
    titleDiv.style.cssText = 'font-family:var(--display);font-weight:800;font-size:13px;letter-spacing:0.06em;color:#38bdf8;margin-bottom:6px;';
    titleDiv.textContent = `${weapon ? weapon.name : currentWeaponKey.toUpperCase()} // ALL SKINS`;
    header.appendChild(titleDiv);

    if (quickTargets.length > 0) {
        const pillsRow = document.createElement('div');
        pillsRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px;max-height:118px;overflow-y:auto;padding-right:2px;';
        const dailyCase = (window.CaseSystem && typeof window.CaseSystem.getDailyExclusiveCase === 'function')
            ? window.CaseSystem.getDailyExclusiveCase()
            : null;
        quickTargets.forEach(wKey => {
            const wSkins = (typeof window.getWeaponSkins === 'function') ? window.getWeaponSkins(wKey) : [];
            const exclSkin = wSkins.find((s) => s && s.isModelSkin) || wSkins.find((s) => s && s.rarity === 'gold');
            const exclTheme = (exclSkin && typeof window.getSkinTheme === 'function') ? window.getSkinTheme(exclSkin.id) : null;
            const isDailyWeapon = Boolean(dailyCase && dailyCase.featuredWeaponKey === wKey);
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = `pf-subtab ${wKey === currentWeaponKey ? 'active' : ''} ${exclTheme ? 'pf-weapon-pill-excl' : ''} ${isDailyWeapon ? 'pf-weapon-pill-daily' : ''}`;
            if (exclTheme) {
                btn.style.setProperty('--pill-accent', exclTheme.accent);
                btn.style.setProperty('--pill-accent-2', exclTheme.accent2);
            }
            const count = wSkins.length || 1;
            btn.textContent = count > 1 ? `${wKey.toUpperCase()} (${count})` : wKey.toUpperCase();
            if (isDailyWeapon) btn.title = `Today's Rotating Exclusive Crate: ${dailyCase.name}`;
            btn.addEventListener('click', () => {
                if (typeof playUIClick === 'function') {
                    try { playUIClick(); } catch (e) {}
                }
                clearPfPreviewSkin();
                selectLoadoutWeapon(wKey);
                pfCurrentSlot = 'skins';
                refreshPfLoadoutUI();
            });
            pillsRow.appendChild(btn);
        });
        header.appendChild(pillsRow);
    }
    listEl.appendChild(header);

    skins.forEach(skin => {
        const locked = Boolean(skin.locked);
        const trialActive = Boolean(skin.trialActive);
        const isEquipped = !locked && (skin.id === activeSkin);
        const isPreviewing = Boolean(pfPreviewSkin && pfPreviewSkin.weaponKey === currentWeaponKey && pfPreviewSkin.skinId === skin.id);
        const meta = (typeof window.getSkinMeta === 'function') ? window.getSkinMeta(skin.id) : null;
        const theme = (typeof window.getSkinTheme === 'function') ? window.getSkinTheme(skin.id) : null;
        const rarityKey = (skin.rarity || (meta && meta.rarity) || (skin.id === 'default' ? 'stock' : 'classified')).toLowerCase();
        const rarityLabelMap = {
            stock: 'FACTORY FINISH',
            wireframe: 'WIREFRAME FINISH',
            blue: 'MIL-SPEC GRADE',
            purple: 'RESTRICTED GRADE',
            pink: 'CLASSIFIED GRADE',
            red: 'COVERT GRADE',
            gold: skin.isModelSkin ? '★ EXCLUSIVE 3D SKIN' : '★ RARE SPECIAL ITEM'
        };
        const gradeLabel = skin.id === 'default'
            ? 'FACTORY FINISH'
            : (skin.id === 'hackusation'
                ? 'WIREFRAME FINISH'
                : (rarityLabelMap[rarityKey] || 'STANDARD GRADE'));

        let badgeClass = '';
        let badgeText = 'SELECT';
        if (isEquipped && trialActive) { badgeClass = 'pf-badge-trial'; badgeText = 'TRIAL (1 MATCH)'; }
        else if (isEquipped) { badgeClass = 'pf-badge-equipped'; badgeText = 'EQUIPPED'; }
        else if (trialActive) { badgeClass = 'pf-badge-trial'; badgeText = 'TRIAL READY'; }
        else if (isPreviewing) { badgeClass = 'pf-badge-preview'; badgeText = 'PREVIEWING'; }
        else if (locked) { badgeClass = 'pf-badge-locked'; badgeText = 'LOCKED'; }

        const row = document.createElement('div');
        row.className = `pf-weapon-item pf-skin-colored pf-skin-rarity-${rarityKey} ${(isEquipped || isPreviewing) ? 'active' : ''} ${locked ? 'pf-skin-locked' : ''} ${skin.isModelSkin ? 'pf-skin-exclusive' : ''}`;
        row.setAttribute('data-skin', skin.id);
        if (theme) {
            row.setAttribute('data-skin-theme', theme.themeKey || skin.id);
            row.style.setProperty('--skin-accent', theme.accent);
            row.style.setProperty('--skin-accent-2', theme.accent2);
            row.style.setProperty('--skin-bg-dark', theme.bgDark);
            row.style.setProperty('--skin-text', theme.textLight);
        }
        row.innerHTML = `
            <div class="pf-item-info pf-skin-row-info">
                <div class="pf-skin-title-line">
                    <span class="pf-skin-swatch" aria-hidden="true"></span>
                    <span class="pf-item-name">${skin.name}</span>
                </div>
                ${!locked ? `<span class="pf-item-meta">${gradeLabel}</span>` : ''}
            </div>
            <span class="pf-item-badge ${badgeClass}">${badgeText}</span>
        `;
        row.addEventListener('click', () => {
            if (typeof uxAudioPlay === 'function') {
                try { uxAudioPlay('select', { gain: 0.7 }); } catch (e) {}
            } else if (typeof playUIClick === 'function') {
                try { playUIClick(); } catch (e) {}
            }
            if (skin.isModelSkin && typeof window.ensureModelSkinLoaded === 'function') {
                window.ensureModelSkinLoaded(skin.id);
            }
            if (!locked) {
                clearPfPreviewSkin();
                lo.skin = skin.id;
                currentLoadout = lo;
                if (typeof saveActivePreset === 'function' && !trialActive) saveActivePreset();
                rebuildWeaponMesh();
                updateLoadoutViewer();
                refreshPfLoadoutUI();
            } else {
                pfPreviewSkin = {
                    weaponKey: currentWeaponKey,
                    skinId: skin.id,
                    caseId: skin.caseId || (meta && meta.caseId) || null,
                    caseName: skin.caseName || '',
                    skinName: skin.name
                };
                updateLoadoutViewer();
                renderPfSkinListUI(listEl);
            }
        });
        listEl.appendChild(row);
    });

    updatePfSkinPreviewMask();

    if (skins.length <= 2) {
        const note = document.createElement('div');
        note.style.cssText = 'padding:14px 10px;color:rgba(255,255,255,0.45);font-family:var(--display);font-size:12px;letter-spacing:0.04em;';
        note.textContent = skinnedWeapons.length
            ? `No custom skins for this weapon yet. Select BERYL, ACE32, AWP, AKM, SCARL, BARRETT or others above.`
            : 'No additional skin variants found in this weapon model.';
        listEl.appendChild(note);
    }
}

function renderPfWeaponListUI() {
    const listEl = document.getElementById('pf-weapon-list');
    if (!listEl) return;

    let targetType = 'PRIMARY';
    if (pfCurrentSlot === 'secondary') targetType = 'SECONDARY';
    else if (pfCurrentSlot === 'melee') targetType = 'MELEE';
    else if (pfCurrentSlot === 'grenade') {
        renderPfUtilityListUI(listEl, 'grenade');
        return;
    } else if (pfCurrentSlot === 'equipment') {
        renderPfUtilityListUI(listEl, 'equipment');
        return;
    } else if (pfCurrentSlot === 'skins') {
        renderPfSkinListUI(listEl);
        return;
    }

    // Determine candidate weapons
    let filtered = [];
    if (targetType === 'PRIMARY') {
        filtered = Object.keys(WEAPONS).filter(k => WEAPONS[k].type === 'PRIMARY' && WEAPON_META[k]?.category === pfCurrentCategory);
    } else {
        filtered = Object.keys(WEAPONS).filter(k => WEAPONS[k].type === targetType);
    }

    listEl.innerHTML = '';
    if (filtered.length === 0) {
        const catName = pfCurrentCategory === 'BR' ? 'BATTLE RIFLES' : (pfCurrentCategory === 'CARBINE' ? 'CARBINES' : `${pfCurrentCategory} WEAPONS`);
        listEl.innerHTML = `<div style="padding:28px 20px;color:rgba(255,255,255,0.45);font-family:var(--display);font-size:14px;letter-spacing:0.04em;">NO ${catName} CURRENTLY AVAILABLE IN ARSENAL</div>`;
        return;
    }

    filtered.forEach(key => {
        if (key === 'scar-h' || key === 'five-seven' || key === 'tec-9') return;
        const w = WEAPONS[key];
        const meta = WEAPON_META[key] || { caliber: 'Standard' };
        const isCurrent = (key === currentWeaponKey);
        const isEquipped = (targetType === 'PRIMARY' && key === selectedPrimaryKey) ||
                           (targetType === 'SECONDARY' && key === selectedSecondaryKey) ||
                           (targetType === 'MELEE' && key === selectedMeleeKey);

        const displayNameMap = {
            barrett: 'BARRETT M82',
            famas: 'FAMAS F1',
            deagle: 'DESERT EAGLE',
            karambit: 'KARAMBIT',
            bayonet: 'M9 BAYONET',
            scarh: 'SCAR-H',
            aug: 'AUG A3',
            p90: 'FN P90',
            ump45: 'HK UMP-45',
            mp5sd: 'MP5-SD',
            fiveseven: 'FIVE-SEVEN',
            m9: 'BERETTA M9',
            tec9: 'TEC-9',
            skorpion: 'SKORPION',
            thompson: 'THOMPSON M1A1',
            g3: 'HK G3A3',
            m16: 'M16A1',
            mosin: 'MOSIN-NAGANT',
            g36: 'HK G36',
            rpd: 'RPD',
            mk14: 'MK 14 EBR',
            pkm: 'PKM',
            lynx: 'GM6 LYNX',
            mcx: 'SIG MCX SPEAR',
            marlin1895: 'MARLIN 1895',
            aa12: 'AA-12',
            ace32: 'ACE 32',
            ak109: 'AK-109',
            m200: 'CHEYTAC M200',
            dp28: 'DP-28',
            g36c: 'HK G36C',
            groza1: 'GROZA-1',
            groza4: 'GROZA-4',
            hcar: 'HCAR',
            hk33: 'HK33',
            honeybadger: 'HONEY BADGER',
            m14: 'M14',
            m60: 'M60',
            mk47: 'MK47 MUTANT',
            sl8: 'HK SL8',
            trg42: 'TRG-42',
            dsr1: 'DSR-1',
            vector: 'KRISS VECTOR',
            fnfal: 'FN FAL',
            l34a1: 'STERLING L34A1',
            asval: 'AS VAL',
            vss: 'VSS VINTOREZ',
            sr3m: 'SR-3M VIKHR',
            beryl: 'FB BERYL M762',
            an94: 'AN-94 ABAKAN'
        };
        const displayName = displayNameMap[key] || w.name.split(' ')[0];
        const modeTxt = w.type === 'MELEE'
            ? 'MELEE'
            : ((Array.isArray(w.availableModes) && w.availableModes.length > 0) ? w.availableModes[0] : 'AUTO');
        const specHtml = w.type === 'MELEE'
            ? `<span>DMG <b>${Math.round(w.damage || 55)}</b></span><span>SPD <b>${Math.round((w.moveSpeedMod || 1.1) * 100)}%</b></span>`
            : `<span>DMG <b>${Math.round(w.damage || 30)}</b></span><span>RPM <b>${Math.round(w.fireRate || 600)}</b></span><span>MAG <b>${w.maxClip || 30}</b></span>`;
        const row = document.createElement('div');
        row.className = `pf-weapon-item ${isCurrent ? 'active' : ''}${isEquipped ? ' is-equipped' : ''}`;
        row.setAttribute('data-weapon', key);
        row.innerHTML = `
            <div class="pf-item-info">
                <div class="pf-item-head">
                    <span class="pf-item-name">${displayName}</span>
                    <span class="pf-item-mode">${modeTxt}</span>
                </div>
                <div class="pf-item-sub">
                    <span class="pf-item-meta">${meta.caliber}</span>
                    <span class="pf-item-specs">${specHtml}</span>
                </div>
            </div>
            <span class="pf-item-badge ${isEquipped ? 'pf-badge-equipped' : ''}">${isEquipped ? '<i class="pf-eq-dot" aria-hidden="true"></i>EQUIPPED' : 'SELECT'}</span>
        `;
        row.addEventListener('click', () => {
            selectLoadoutWeapon(key);
            refreshPfLoadoutUI();
        });
        listEl.appendChild(row);
    });
}

function initPfLoadoutUI() {
    // Top category tabs (AR, SMG, BR, DMR, LMG, SR, SG)
    document.querySelectorAll('.pf-class-tab').forEach(tab => {
        tab.addEventListener('click', (e) => {
            const cat = e.currentTarget.getAttribute('data-cat') || e.currentTarget.getAttribute('data-class');
            if (cat) {
                if (typeof clearPfPreviewSkin === 'function') clearPfPreviewSkin();
                pfCurrentCategory = cat;
                pfCurrentSlot = 'primary';
                const wepsInCat = Object.keys(WEAPONS).filter(k => WEAPONS[k].type === 'PRIMARY' && WEAPON_META[k]?.category === cat);
                if (wepsInCat.length > 0) {
                    if (!wepsInCat.includes(currentWeaponKey)) {
                        selectLoadoutWeapon(wepsInCat[0]);
                    }
                }
                refreshPfLoadoutUI();
            }
        });
    });

    // Left Slot sidebar
    document.querySelectorAll('.pf-slot-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            pfCurrentSlot = e.currentTarget.getAttribute('data-slot');
            if (pfCurrentSlot !== 'skins') clearPfPreviewSkin();
            if (pfCurrentSlot === 'primary') {
                currentWeaponKey = selectedPrimaryKey;
                if (WEAPON_META[currentWeaponKey]?.category) {
                    pfCurrentCategory = WEAPON_META[currentWeaponKey].category;
                }
            } else if (pfCurrentSlot === 'secondary') {
                currentWeaponKey = selectedSecondaryKey;
            } else if (pfCurrentSlot === 'melee') {
                currentWeaponKey = selectedMeleeKey || 'bayonet';
            } else if (pfCurrentSlot === 'grenade') {
                activeUtilityId = selectedGrenadeKey;
            } else if (pfCurrentSlot === 'equipment') {
                activeUtilityId = selectedEquipmentKey;
            } else if (pfCurrentSlot === 'skins') {
                if (!WEAPONS[currentWeaponKey]) currentWeaponKey = selectedPrimaryKey;
            }
            currentWeapon = WEAPONS[currentWeaponKey];
            currentLoadout = loadouts[currentWeaponKey];
            syncWeaponFireMode(currentWeapon, 0);
            updateLoadoutViewer();
            refreshPfLoadoutUI();
        });
    });

    // Skin Preview Mask & Rewarded Ad Trial Buttons
    const watchAdBtn = document.getElementById('pf-watch-ad-trial-btn');
    if (watchAdBtn) {
        watchAdBtn.addEventListener('click', () => {
            if (!pfPreviewSkin) return;
            openRewardedSkinAd(pfPreviewSkin.weaponKey, pfPreviewSkin.skinId, pfPreviewSkin.skinName);
        });
    }
    const gotoCaseBtn = document.getElementById('pf-goto-skin-case-btn');
    if (gotoCaseBtn) {
        gotoCaseBtn.addEventListener('click', () => {
            if (!pfPreviewSkin || !pfPreviewSkin.caseId) return;
            const cId = pfPreviewSkin.caseId;
            const cDef = (window.CaseSystem && typeof window.CaseSystem.getCaseById === 'function')
                ? window.CaseSystem.getCaseById(cId) : null;
            const isAvailToday = !(window.CaseSystem && typeof window.CaseSystem.isExclusiveCrateAvailableToday === 'function')
                || window.CaseSystem.isExclusiveCrateAvailableToday(cId);
            const ls = document.getElementById('loadout-screen');
            if (ls) ls.classList.add('hidden');
            if (window.UIStore && typeof window.UIStore.setScreen === 'function') {
                window.UIStore.setScreen('shop');
            }
            if (window.CaseSystem && typeof window.CaseSystem.openModal === 'function') {
                if (cDef && cDef.isExclusiveSkinCase) {
                    const targetCase = isAvailToday ? cId : window.CaseSystem.getDailyExclusiveCase().id;
                    window.CaseSystem.openModal('skin_case:' + targetCase);
                } else {
                    window.CaseSystem.openModal('shop');
                }
            }
        });
    }
    const exitPrevBtn = document.getElementById('pf-exit-preview-btn');
    if (exitPrevBtn) {
        exitPrevBtn.addEventListener('click', () => {
            clearPfPreviewSkin();
            updateLoadoutViewer();
            refreshPfLoadoutUI();
        });
    }
    const adCancelBtn = document.getElementById('pf-ad-cancel-btn');
    if (adCancelBtn) {
        adCancelBtn.addEventListener('click', closeRewardedSkinAd);
    }

    // Gunsmith Focus Mode Back Button (< BUILD WEAPON)
    const gsBackBtn = document.getElementById('pf-gs-back-btn');
    if (gsBackBtn) {
        gsBackBtn.addEventListener('click', () => {
            if (typeof playUIClick === 'function') {
                try { playUIClick(); } catch (e) {}
            }
            closeGunsmithPart();
        });
    }

    // Gunsmith Reset to Stock Button
    const gsResetBtn = document.getElementById('pf-gs-reset-btn');
    if (gsResetBtn) {
        gsResetBtn.addEventListener('click', () => {
                if (typeof saveActivePreset === 'function') saveActivePreset();
            if (currentLoadout) {
                const avail = getAvailableGunsmithPartsForWeapon(currentWeaponKey);
                avail.forEach(p => {
                    if (GUNSMITH_PART_META[p]) currentLoadout[p] = GUNSMITH_PART_META[p].defaultKey;
                });
                if (typeof playUIClick === 'function') {
                    try { playUIClick(); } catch (e) {}
                }
                rebuildWeaponMesh();
                updateLoadoutViewer();
                refreshPfLoadoutUI();
            }
        });
    }

    // Escape key exits Gunsmith Focus Mode back to Overview
    window.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && pfGunsmithFocusPart) {
            const screen = document.getElementById('loadout-screen');
            if (screen && !screen.classList.contains('hidden')) {
                e.preventDefault();
                e.stopPropagation();
                closeGunsmithPart();
            }
        }
    });

    refreshPfLoadoutUI();
}

/* --- Finalize Asset Registration with AssetLoader --- */
if (typeof window !== 'undefined' && window.AssetLoader) {
    window.AssetLoader.onComplete(() => {
        mapReady = true;
        window.mapReady = true;
    });
    window.AssetLoader.markRegistrationComplete();
}
window.addEventListener('DOMContentLoaded', () => {
    initPfLoadoutUI();
    initLoadoutPresets();
    if (window.AssetLoader) window.AssetLoader.markRegistrationComplete();
});

if (typeof window !== 'undefined') {
    window.UTILITIES = UTILITIES;
    window.utilityCounts = utilityCounts;
    window.useUtility = useUtility;
    window.activeAmmoZones = activeAmmoZones;
    window.activeJumpPads = activeJumpPads;
    window.deployJumpPad = deployJumpPad;
    window.beginAmmoRefill = beginAmmoRefill;
    window.velocity = velocity;
    window.controls = controls;
    window.updateJumpPads = updateJumpPads;
    window.updateAmmoRefills = updateAmmoRefills;
    window.updateAmmoHUD = updateAmmoHUD;
    window.scene = scene;
    window.collidableObjects = collidableObjects;
    window.slideVel = slideVel;
    window.startSlide = startSlide;
    window.camera = camera;
    window.loadMap = loadMap;
    window.TACTICAL_MAPS = TACTICAL_MAPS;
    window.moveState = moveState;
    window.getMaxClipFor = getMaxClipFor;
    window.damagePlayer = damagePlayer;
    window.addKillFeedEntry = addKillFeedEntry;
    Object.defineProperty(window, 'selectedMeleeKey', {
        get: () => selectedMeleeKey,
        set: (v) => { selectedMeleeKey = v; }
    });
    window.playLandingSound = function() {
        if (typeof playSound === 'function' && typeof SOUNDS !== 'undefined' && SOUNDS.step) {
            try { playSound(SOUNDS.step[0], 0.9, 0.85); } catch (e) {}
        }
    };
    window.playPickupSound = function() {
        if (typeof uxAudioPlay === 'function') {
            try { uxAudioPlay('select', { gain: 0.8 }); return; } catch (e) {}
        }
    };
    window.playVictorySound = function() {
        if (typeof uxAudioPlay === 'function') {
            try { uxAudioPlay('fanfare', { gain: 1.0 }); } catch (e) {}
        }
    };
    window.spawnedSlots = spawnedSlots;
    window.WEAPONS = WEAPONS;
    window.equipSlot = equipSlot;
    window.initSpawnLoadout = initSpawnLoadout;
    window.startReload = startReload;
    Object.defineProperty(window, 'currentWeaponKey', {
        get: () => currentWeaponKey,
        set: (v) => { currentWeaponKey = v; }
    });
    Object.defineProperty(window, 'currentWeapon', {
        get: () => currentWeapon,
        set: (v) => { currentWeapon = v; }
    });
    Object.defineProperty(window, 'activeSlot', {
        get: () => activeSlot,
        set: (v) => { activeSlot = v; }
    });
    Object.defineProperty(window, 'ammoClip', {
        get: () => ammoClip,
        set: (v) => { ammoClip = v; }
    });
    Object.defineProperty(window, 'isReloading', {
        get: () => isReloading,
        set: (v) => { isReloading = v; }
    });
    window.buildShootingRangeMap = buildShootingRangeMap;
    window.activeRangeTargets = activeRangeTargets;
    window.activeGrenades = activeGrenades;
    window.activeRockets = activeRockets;
    window.activeSmokes = activeSmokes;
    window.activeFires = activeFires;
    window.activeWorldProps = activeWorldProps;
    window.activeExplosions = activeExplosions;
    window.spawnThrowable = spawnThrowable;
    window.spawnRemoteThrowable = spawnRemoteThrowable;
    window.spawnAmmoCrateAt = spawnAmmoCrateAt;
    window.spawnJumpPadAt = spawnJumpPadAt;
    window.launchRpgRocket = launchRpgRocket;
    window.spawnRemoteRpg = spawnRemoteRpg;
    window.DEFAULT_WAYPOINTS = DEFAULT_WAYPOINTS;
    window.yawObject = yawObject;
    window.pitchObject = pitchObject;
    window.shoot = shoot;
    Object.defineProperty(window, 'shootingRangeGroup', {
        get: () => shootingRangeGroup,
        set: (v) => { shootingRangeGroup = v; }
    });
    Object.defineProperty(window, 'currentMapKey', {
        get: () => currentMapKey,
        set: (v) => { currentMapKey = v; }
    });
    Object.defineProperty(window, 'selectedEquipmentKey', {
        get: () => selectedEquipmentKey,
        set: (v) => { selectedEquipmentKey = v; }
    });
    Object.defineProperty(window, 'selectedGrenadeKey', {
        get: () => selectedGrenadeKey,
        set: (v) => { selectedGrenadeKey = v; }
    });
    Object.defineProperty(window, 'ammoReserve', {
        get: () => ammoReserve,
        set: (v) => { ammoReserve = v; }
    });
    Object.defineProperty(window, 'isGrounded', {
        get: () => isGrounded,
        set: (v) => { isGrounded = v; }
    });
    Object.defineProperty(window, 'canJump', {
        get: () => canJump,
        set: (v) => { canJump = v; }
    });
    Object.defineProperty(window, 'health', {
        get: () => health,
        set: (v) => { health = v; }
    });
    Object.defineProperty(window, 'isDead', {
        get: () => isDead,
        set: (v) => { isDead = v; }
    });
    Object.defineProperty(window, 'playerHasDeployed', {
        get: () => playerHasDeployed,
        set: (v) => { playerHasDeployed = !!v; }
    });

    /* ------------------------------------------------------------------------
       BATTLE ROYALE BRIDGE
       The BR engine (battleRoyale.js + brLoot.js + brBots.js) is a separate
       classic script that needs read/write access to a few module-scope values
       and the real Bot class. Keep this surface small and documented.
       ------------------------------------------------------------------------ */
    window.WEAPONS = WEAPONS;
    window.BRBridge = {
        version: 'br_v2',
        BotClass: Bot,
        bots: bots,
        renderer: renderer,
        minimap: minimap,
        buildMinimapLayer: buildMinimapLayer,
        get doors() { return activeDoors; },
        MAP_BOUNDS: MAP_BOUNDS,
        MAP_SPAWNS: MAP_SPAWNS,
        DEFAULT_WAYPOINTS: DEFAULT_WAYPOINTS,
        ATTACHMENTS: ATTACHMENTS,
        loadouts: loadouts,
        UTILITIES: UTILITIES,
        scene: scene,
        camera: camera,
        controls: controls,
        collidableObjects: collidableObjects,
        utilityCounts: utilityCounts,
        updateHealthHUD: updateHealthHUD,
        updateAmmoHUD: updateAmmoHUD,
        updateUtilityHUD: updateUtilityHUD,
        addKillFeedEntry: addKillFeedEntry,
        damagePlayer: damagePlayer,
        showHitmarker: showHitmarker,
        showDamagePopup: showDamagePopup,
        createLaserBeam: createLaserBeam,
        triggerImpactVFX: triggerImpactVFX,
        checkBotLineOfSight: checkBotLineOfSight,
        moveBotWithCollision: moveBotWithCollision,
        playGunshotSound: (typeof playGunshotSound === 'function') ? playGunshotSound : null,
        triggerRespawn: triggerRespawn,
        restockAllUtilities: restockAllUtilities,
        resetUtilityRuntimeState: resetUtilityRuntimeState,
        hideUtilityViewmodel: hideUtilityViewmodel,
        isUtilityViewmodelBusy: (typeof isUtilityViewmodelBusy === 'function') ? isUtilityViewmodelBusy : null,
        get mapIsCustom() { return MAP_IS_CUSTOM; },
        get mapConfig() { return currentMapConfig; },
        get mapKey() { return currentMapKey; },
        get baseYaw() { return baseYaw; },
        set baseYaw(v) { baseYaw = v; },
        get basePitch() { return basePitch; },
        set basePitch(v) { basePitch = v; },
        get gunGroup() { return gunGroup; },
        get maxPlayerHealth() { return maxPlayerHealth; },
        get playerStance() { return playerStance; },
        get moveState() { return moveState; },
        get isADS() { return isADS; },
        get isSliding() { return isSliding; },
        get isGrounded() { return isGrounded; },
        set isGrounded(v) { isGrounded = v; },
        get isSprinting() { return isSprinting; },
        get isHoldingUtility() { return isHoldingUtility; },
        get activeUtilityId() { return activeUtilityId; },
        get killCount() { return killCount; },
        get deathCount() { return deathCount; },
        get playerScore() { return playerScore; },
        get teamScorePhantoms() { return typeof teamScorePhantoms === 'number' ? teamScorePhantoms : 0; },
        get teamScoreGhosts() { return typeof teamScoreGhosts === 'number' ? teamScoreGhosts : 0; },
        get maxTeamTickets() { return typeof MAX_TEAM_TICKETS === 'number' ? MAX_TEAM_TICKETS : 1000; },
        get matchTimeSeconds() { return typeof matchTimeSeconds === 'number' ? matchTimeSeconds : 0; },
        get health() { return health; },
        set health(v) { health = v; },
        get isDead() { return isDead; },
        set isDead(v) { isDead = v; },
        get ammoClip() { return ammoClip; },
        set ammoClip(v) { ammoClip = v; },
        get ammoReserve() { return ammoReserve; },
        set ammoReserve(v) { ammoReserve = v; },
        get currentWeaponKey() { return currentWeaponKey; },
        get currentWeaponName() { return (currentWeapon && currentWeapon.name) ? currentWeapon.name : currentWeaponKey; },
        get currentFireMode() { return getResolvedDisplayFireMode(); },
        get availableFireModes() {
            if (!currentWeapon) return [FireMode.AUTO];
            if (currentWeapon.type === 'MELEE') return ['MELEE'];
            return (Array.isArray(currentWeapon.availableModes) && currentWeapon.availableModes.length > 0)
                ? currentWeapon.availableModes.slice()
                : [FireMode.AUTO];
        },
        get maxAmmo() {
            if (!currentWeapon || currentWeapon.type === 'MELEE') return 0;
            return (typeof getMaxClipFor === 'function' && currentWeaponKey)
                ? getMaxClipFor(currentWeaponKey)
                : (currentWeapon.maxClip || 30);
        },
        get currentLoadout() { return currentLoadout; },
        get spawnedSlots() { return spawnedSlots; },
        get activeSlot() { return activeSlot; },
        get isReloading() { return isReloading; },
        get reloadProgress() {
            if (!isReloading) return 0;
            if (typeof shellReload !== 'undefined' && shellReload && shellReload.active) {
                const cap = (typeof getMaxClipFor === 'function' && currentWeaponKey) ? getMaxClipFor(currentWeaponKey) : 8;
                return Math.max(0, Math.min(1, ammoClip / Math.max(1, cap)));
            }
            return Math.max(0, Math.min(1, (performance.now() - reloadStartTime) / Math.max(250, reloadDurationMs)));
        },
        get crosshairBloomPx() {
            return Math.max(0, (crosshairSpread || 0) * 1.4 + (crosshairBloomSpring?.position || 0) * 1.6);
        },
        get isInspecting() {
            return Boolean(typeof inspectState !== 'undefined' && inspectState && inspectState.weight > 0.05);
        },
        get isScopeActive() {
            const el = document.getElementById('sniper-scope');
            return Boolean(el && el.style.opacity === '1');
        },
        get killStreak() { return playerKillStreak || 0; },
        getUtilitySummary() {
            const ids = [selectedGrenadeKey, selectedEquipmentKey].filter((id, idx, arr) => id && UTILITIES[id] && arr.indexOf(id) === idx);
            return ids.map((id) => {
                const u = UTILITIES[id];
                const cd = (typeof getUtilityCooldownInfo === 'function') ? getUtilityCooldownInfo(id) : { ratio: 0 };
                return {
                    id,
                    key: id === selectedEquipmentKey ? '5' : '4',
                    name: u.shortName || u.name || id,
                    count: utilityCounts[id] ?? 0,
                    max: u.maxCount || 1,
                    active: id === activeUtilityId,
                    cooldownRatio: cd.ratio || 0
                };
            });
        },
        get isGrounded() { return isGrounded; },
        set isGrounded(v) { isGrounded = v; },
        get moveState() { return moveState; },
        get playerHasDeployed() { return playerHasDeployed; },
        set playerHasDeployed(v) { playerHasDeployed = !!v; },
        setControlsLocked(v) { controls.isLocked = !!v; },
        teleportPlayer(x, y, z, yawRad = 0) {
            if (controls && typeof controls.getObject === 'function') {
                controls.getObject().position.set(x, y, z);
            }
            if (controls && controls.yawObject) controls.yawObject.rotation.y = yawRad;
            if (controls && controls.pitchObject) controls.pitchObject.rotation.x = 0;
            if (typeof velocity !== 'undefined' && velocity && velocity.set) velocity.set(0, 0, 0);
            baseYaw = yawRad;
            basePitch = 0;
            isSliding = false; isDiving = false; isVaulting = false;
            playerStance = 'STAND';
            if (typeof eyeHeightSpring !== 'undefined' && eyeHeightSpring) {
                eyeHeightSpring.setTarget(1.6 * getHeroicEyeScale());
            }
        },
        get ATTACHMENTS() { return ATTACHMENTS; },
        isLineBlockedBySmoke(p1, p2) {
            return (typeof isLineBlockedBySmoke === 'function') ? isLineBlockedBySmoke(p1, p2) : false;
        },
        throwHeroicUtility(id) {
            if (!id || typeof spawnThrowable !== 'function' || !UTILITIES[id]) return false;
            try {
                spawnThrowable(id, 0);
                return true;
            } catch (e) {
                console.error('[Heroic] throwHeroicUtility error:', e);
                return false;
            }
        },
        clearHeroicThrowables() {
            try {
                if (typeof resetUtilityRuntimeState === 'function') resetUtilityRuntimeState();
            } catch (e) {}
        },
        GUNSMITH_ATTACHMENT_DETAILS: GUNSMITH_ATTACHMENT_DETAILS,
        GUNSMITH_PART_META: GUNSMITH_PART_META,
        getGunsmithAttachmentSvg: getGunsmithAttachmentSvg,
        getAvailableGunsmithPartsForWeapon: getAvailableGunsmithPartsForWeapon,
        getMaxClipFor: (typeof getMaxClipFor === 'function') ? getMaxClipFor : null,
        getHeroicAttachments() {
            const l = (currentWeaponKey && loadouts[currentWeaponKey]) ? loadouts[currentWeaponKey] : defaultLoadout;
            return {
                scope: l.scope || 'iron',
                muzzle: l.muzzle || 'none',
                stock: canWeaponChangeStock(currentWeaponKey) ? (l.stock || 'standard') : 'standard',
                handle: l.handle || 'none',
                mag: l.mag || 'standard'
            };
        },
        canWeaponChangeStock: canWeaponChangeStock,
        setHeroicAttachment(slot, val) {
            if (!currentWeaponKey || !ATTACHMENTS[slot] || !ATTACHMENTS[slot][val]) return false;
            const allowedParts = getAvailableGunsmithPartsForWeapon(currentWeaponKey);
            if (!allowedParts.includes(slot)) return false;
            if (slot === 'stock' && val !== 'standard' && !canWeaponChangeStock(currentWeaponKey)) return false;
            if (slot === 'scope' && val === 'pso1' && currentWeaponKey !== 'svd' && currentWeaponKey !== 'vss') return false;
            if (!loadouts[currentWeaponKey]) loadouts[currentWeaponKey] = { ...defaultLoadout, gun: currentWeaponKey };
            loadouts[currentWeaponKey][slot] = val;
            currentLoadout = loadouts[currentWeaponKey];
            if (slot === 'mag') {
                const clipCap = typeof getMaxClipFor === 'function' ? getMaxClipFor(currentWeaponKey) : (currentWeapon?.maxClip || 30);
                const mult = (window.Heroic && window.Heroic.active && typeof window.Heroic.getPlayerStats === 'function')
                    ? (window.Heroic.getPlayerStats()?.magSizeMult || 1.0)
                    : 1.0;
                const finalCap = Math.max(1, Math.round(clipCap * mult));
                ammoClip = finalCap;
                ammoReserve = finalCap * 5;
                if (typeof spawnedSlots !== 'undefined' && spawnedSlots.primary) {
                    spawnedSlots.primary.clip = finalCap;
                    spawnedSlots.primary.ammo = finalCap;
                    spawnedSlots.primary.reserve = finalCap * 5;
                }
            }
            if (typeof rebuildWeaponMesh === 'function') rebuildWeaponMesh();
            if (typeof updateAmmoHUD === 'function') updateAmmoHUD();
            if (typeof window !== 'undefined' && window.UIBridge && typeof window.UIBridge.syncWeaponState === 'function') {
                window.UIBridge.syncWeaponState();
            }
            return true;
        },
        get botsEnabled() { return botsEnabled; },
        setBotsEnabled(v) { if (typeof setBotsEnabled === 'function') setBotsEnabled(!!v); },
        getPlayerHealth() { return health; },
        setPlayerHealth(v) {
            const hxMax = (window.Heroic && window.Heroic.active && window.Heroic.getPlayerStats) ? (window.Heroic.getPlayerStats()?.maxHp || maxPlayerHealth) : maxPlayerHealth;
            health = Math.max(0, Math.min(hxMax, Math.round(v)));
            updateHealthHUD();
        },
        getPlayerArmor() { return (window.Heroic && typeof window.Heroic._playerArmor === 'number') ? window.Heroic._playerArmor : 0; },
        setPlayerArmor(v) {
            if (window.Heroic) window.Heroic._playerArmor = Math.max(0, Math.min(30, Math.round(v)));
        },
        equipHeroicWeapon(weaponKey, magMult = 1.0) {
            if (!weaponKey || !WEAPONS[weaponKey]) return false;
            selectedPrimaryKey = weaponKey;
            currentWeaponKey = weaponKey;
            currentWeapon = WEAPONS[weaponKey];
            if (!loadouts[weaponKey]) loadouts[weaponKey] = { ...defaultLoadout, gun: weaponKey };
            if (!canWeaponChangeStock(weaponKey)) loadouts[weaponKey].stock = 'standard';
            if (weaponKey !== 'svd' && weaponKey !== 'vss' && loadouts[weaponKey].scope === 'pso1') loadouts[weaponKey].scope = 'iron';
            if (currentWeapon.type === 'SECONDARY') {
                loadouts[weaponKey].stock = 'standard';
                loadouts[weaponKey].handle = 'none';
            }
            currentLoadout = loadouts[weaponKey];
            activeSlot = 'primary';
            syncWeaponFireMode(currentWeapon, 0);
            const clipCap = typeof getMaxClipFor === 'function'
                ? getMaxClipFor(weaponKey)
                : Math.max(1, Math.round((currentWeapon.maxClip || 30) * (Number(magMult) || 1.0)));
            if (typeof spawnedSlots !== 'undefined') {
                spawnedSlots.primary = {
                    key: weaponKey,
                    ammo: clipCap,
                    clip: clipCap,
                    reserve: clipCap * 5,
                    fireModeIndex: currentFireModeIndex
                };
                spawnedSlots.secondary = null;
                spawnedSlots.melee = { key: selectedMeleeKey || 'bayonet', clip: 0, reserve: 0, fireModeIndex: 0 };
            }
            ammoClip = clipCap;
            ammoReserve = clipCap * 5;
            isReloading = false;
            isHoldingUtility = false;
            if (typeof rebuildWeaponMesh === 'function') rebuildWeaponMesh();
            if (typeof gunGroup !== 'undefined' && gunGroup) gunGroup.visible = true;
            if (typeof updateAmmoHUD === 'function') updateAmmoHUD();
            if (typeof updateFiremodeHUD === 'function') updateFiremodeHUD();
            return true;
        },
        deployStandardMatch(opts = {}) {
            const isGunGameMode = opts.mode === 'gungame' || opts.mode === 'GUN_GAME';
            const subMode = (opts.mode === 'ffa' || isGunGameMode) ? 'ffa' : 'tdm';
            window.currentV2SubMode = subMode;

            // Cleanly tear down Heroic or BR if previously active
            if (window.Heroic && window.Heroic.active && typeof window.Heroic.exitMatch === 'function') {
                try { window.Heroic.exitMatch(false); } catch (e) {}
            }
            if (window.BR && typeof window.BR.teardownForTransition === 'function') {
                try { window.BR.teardownForTransition(); } catch (e) {}
            }
            if (typeof GunGame !== 'undefined' && GunGame) {
                GunGame.active = false;
                GunGame.enabled = false;
                GunGame.matchEnded = false;
                if (typeof GunGame.syncBodyClass === 'function') GunGame.syncBodyClass();
            }
            if (typeof GunGame !== 'undefined' && GunGame) {
                GunGame.enabled = isGunGameMode;
                GunGame.active = false;
                GunGame.matchEnded = false;
                GunGame.tier = 0;
                if (typeof GunGame.syncBodyClass === 'function') GunGame.syncBodyClass();
            }
            if (typeof window.setGameMode === 'function') {
                window.setGameMode(isGunGameMode ? 'GUN_GAME' : 'STANDARD', { skipMapLoad: true });
            }
            if (typeof initAudioContext === 'function') {
                try { initAudioContext(); } catch (e) {}
            }

            isDead = false;
            _recentIncomingHits = [];
            health = 100;
            maxPlayerHealth = 100;
            isADS = false;
            isReloading = false;
            isSliding = false;
            isDiving = false;
            isVaulting = false;
            playerHasDeployed = false;
            window.playerHasDeployed = false;
            resetMatchScoresAndTimer();
            if (typeof resetUtilityRuntimeState === 'function') resetUtilityRuntimeState();
            if (typeof restockAllUtilities === 'function') restockAllUtilities();

            const fallbackMap = opts.mode === 'ffa' ? 'kitchen' : 'resoforge';
            const requestedMap = (opts.mapId && TACTICAL_MAPS[opts.mapId]) ? opts.mapId : fallbackMap;
            const doDeployNow = () => {
                // Make sure BR-hidden bots are restored and freshly respawned on the loaded map
                if (typeof ensureSingleplayerBots === 'function' && !(window.MP && window.MP.active)) {
                    ensureSingleplayerBots();
                }
                if (Array.isArray(bots)) {
                    bots.forEach(b => {
                        if (!b || b.isRemote || b.brMode) return;
                        b.kills = 0; b.deaths = 0; b.score = 0;
                        b.heroicFrozen = false;
                        if (typeof b.respawn === 'function') b.respawn();
                        if (b.mesh) b.mesh.visible = botsEnabled;
                        if (b.hpGroup) b.hpGroup.visible = botsEnabled;
                    });
                }
                finishIntermissionAndDeploy();
            };

            if (currentMapKey !== requestedMap || !mapReady) {
                loadMap(requestedMap, () => {
                    // Only deploy if player is still in playing screen (did not cancel back to menu while loading)
                    const curScr = window.UIStore?.getState?.()?.screen;
                    if (!curScr || curScr === 'playing') {
                        doDeployNow();
                    }
                });
            } else {
                doDeployNow();
            }
            return true;
        },
        exitStandardMatch() {
            if (intermissionTimer) {
                clearInterval(intermissionTimer);
                intermissionTimer = null;
            }
            if (window.Heroic && window.Heroic.active && typeof window.Heroic.exitMatch === 'function') {
                try { window.Heroic.exitMatch(false); } catch (e) {}
            }
            if (window.BR && typeof window.BR.teardownForTransition === 'function') {
                try { window.BR.teardownForTransition(); } catch (e) {}
            }
            if (typeof GunGame !== 'undefined' && GunGame) {
                GunGame.active = false;
                GunGame.enabled = false;
                GunGame.matchEnded = false;
                if (typeof GunGame.syncBodyClass === 'function') GunGame.syncBodyClass();
            }
            playerHasDeployed = false;
            window.playerHasDeployed = false;
            isDead = false;
            isADS = false;
            window.isMouseDown = false;
            moveState.forward = false; moveState.backward = false;
            moveState.left = false; moveState.right = false;
            if (typeof gunGroup !== 'undefined' && gunGroup) gunGroup.visible = false;
            if (typeof resetUtilityRuntimeState === 'function') resetUtilityRuntimeState();
            return true;
        },
        clearMovementInput() {
            window.isMouseDown = false;
            moveState.forward = false; moveState.backward = false;
            moveState.left = false; moveState.right = false;
        },
        openLoadoutScreen,
        closeLoadoutScreen
    };
    window.triggerRespawn = triggerRespawn;
    window.restockAllUtilities = restockAllUtilities;
    window.resetUtilityRuntimeState = resetUtilityRuntimeState;
}

