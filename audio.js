/* audio.js — all game audio (pooled HTML5 audio + Web Audio UI feedback & suppressor sound mask) */

const AudioContextClass = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;
let masterGain = null;

const audioBufferCache = new Map();
const audioRawBufferCache = new Map();
let isDecodingRawBuffers = false;

function cacheRawAudioBuffer(src, arrayBuffer) {
    if (!src || !arrayBuffer) return;
    audioRawBufferCache.set(src, arrayBuffer);
    if (audioCtx && audioCtx.state !== 'closed' && !audioBufferCache.has(src)) {
        try {
            audioCtx.decodeAudioData(arrayBuffer.slice(0)).then(decoded => {
                audioBufferCache.set(src, decoded);
            }).catch(() => {});
        } catch (e) {}
    }
}

function decodeCachedRawBuffers() {
    if (!audioCtx || audioCtx.state === 'closed' || isDecodingRawBuffers) return;
    isDecodingRawBuffers = true;
    const promises = [];
    audioRawBufferCache.forEach((raw, src) => {
        if (!audioBufferCache.has(src)) {
            try {
                const p = audioCtx.decodeAudioData(raw.slice(0)).then(decoded => {
                    audioBufferCache.set(src, decoded);
                }).catch(() => {});
                promises.push(p);
            } catch (e) {}
        }
    });
    Promise.all(promises).finally(() => {
        isDecodingRawBuffers = false;
    });
}

function initAudioContext() {
    if (!audioCtx && AudioContextClass) {
        audioCtx = new AudioContextClass();
        masterGain = audioCtx.createGain();
        masterGain.gain.setValueAtTime(gameSettings.volume, audioCtx.currentTime);
        masterGain.connect(audioCtx.destination);
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    decodeCachedRawBuffers();
}

if (typeof window !== 'undefined') {
    const unlockAudio = () => {
        initAudioContext();
        if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    };
    ['click', 'keydown', 'mousedown', 'pointerdown', 'touchstart'].forEach(type => {
        window.addEventListener(type, unlockAudio, { passive: true });
    });
}

function setMasterVolume(vol) {
    gameSettings.volume = Math.max(0, Math.min(1, vol));
    if (masterGain && audioCtx) masterGain.gain.setValueAtTime(gameSettings.volume, audioCtx.currentTime);
}

function resolveWeaponKey(key) {
    if (!key) return (typeof currentWeaponKey !== 'undefined' ? currentWeaponKey : 'm4a1');
    const lower = String(key).toLowerCase();
    if (lower === 'glock') return 'g17';
    if (lower === 'mac10') return 'uzi';
    if (lower === 'shotgun') return 'toz34';
    return key;
}

/* ============================================================================
   SOUND ASSET PATHS — Insert / edit your sound file paths here
   ============================================================================ */
const SOUNDS = {
    // 1. Shoot sounds (by weapon key or soundProfile)
    shoot: {
        m4a1:      'sounds/shoot/m4a1_shoot.mp3',
        AWP:       'sounds/shoot/awp_shoot.mp3',
        mp5:       'sounds/shoot/mp5_shoot.mp3',
        mp5sd:     'sounds/shoot/mp5sd_shoot.mp3',
        svd:       'sounds/shoot/svd_shoot.mp3',
        toz34:     'sounds/shoot/shotgun_shoot.mp3',
        benellim4: 'sounds/shoot/shotgun_shoot2.mp3',
        m249:      'sounds/shoot/m249-shoot.mp3',
        g17:       'sounds/shoot/glock_shoot.mp3',
        uzi:       'sounds/shoot/mp5_shoot.mp3',
        revolver:  'sounds/shoot/revolver-shoot.mp3',

        // Aliases
        glock:     'sounds/shoot/glock_shoot.mp3',
        mac10:     'sounds/shoot/mp5_shoot.mp3',
        shotgun:   ['sounds/shoot/shotgun_shoot.mp3', 'sounds/shoot/shotgun_shoot2.mp3']
    },

    // Backward-compatible individual legacy keys
    shoot_m4:       'sounds/shoot/m4a1_shoot.mp3',
    shoot_awp:      'sounds/shoot/awp_shoot.mp3',
    shoot_mp5:      'sounds/shoot/mp5_shoot.mp3',
    shoot_mp5sd:    'sounds/shoot/mp5sd_shoot.mp3',
    shoot_svd:      'sounds/shoot/svd_shoot.mp3',
    shoot_shotgun:  'sounds/shoot/shotgun_shoot.mp3',
    shoot_m249:     'sounds/shoot/m249-shoot.mp3',
    shoot_g17:      'sounds/shoot/glock_shoot.mp3',
    shoot_revolver: 'sounds/shoot/revolver-shoot.mp3',

    // 2. Reload sounds (clip out, clip in, clip hit, and multi-stage reload sounds)
    reload: {
        // Default reload fallback paths
        clip_out: 'sounds/reload/m4a1_clipout.mp3',
        clip_in:  'sounds/reload/m4a1_clipin.mp3',
        clip_hit: 'sounds/reload/m4a1_cliphit.mp3',

        // Per-weapon reload sound overrides
        m4a1: {
            clip_out: 'sounds/reload/m4a1_clipout.mp3',
            clip_in:  'sounds/reload/m4a1_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        AWP: {
            clip_out: 'sounds/reload/awp_clipout.mp3',
            clip_in:  'sounds/reload/awp_clipin.mp3',
            clip_hit: 'sounds/reload/awp_cliphit.mp3'
        },
        mp5: {
            clip_out: 'sounds/reload/mp5_clipout.mp3',
            clip_in:  'sounds/reload/mp5_clipin.mp3',
            clip_hit: ''
        },
        mp5sd: {
            clip_out: 'sounds/reload/mp5sd_clipout.mp3',
            clip_in:  'sounds/reload/mp5sd_clipin.mp3',
            clip_hit: ''
        },
        svd: {
            clip_out: 'sounds/reload/svd_clipout.mp3',
            clip_in:  'sounds/reload/svd_clipin.mp3',
            clip_hit: ''
        },
        toz34: {
            clip_out: 'sounds/bolt-action/shotgun_pump.mp3',
            clip_in:  'sounds/reload/shotgun_insertshell.mp3',
            clip_hit: 'sounds/reload/shotgun_insertshell.mp3'
        },
        benellim4: {
            clip_out: 'sounds/bolt-action/shotgun_pump.mp3',
            clip_in:  'sounds/reload/shotgun_insertshell.mp3',
            clip_hit: 'sounds/reload/shotgun_insertshell.mp3'
        },
        m249: {
            cover_up:   'sounds/reload/m249_coverup.mp3',
            box_out:    'sounds/reload/m249_boxout.mp3',
            box_in:     'sounds/reload/m249_boxin.mp3',
            chain:      'sounds/reload/m249_chain.mp3',
            cover_down: 'sounds/reload/m249_coverdown.mp3',
            clip_out:   'sounds/reload/m249_boxout.mp3',
            clip_in:    'sounds/reload/m249_boxin.mp3',
            clip_hit:   ''
        },
        g17: {
            clip_out: 'sounds/reload/glock_clipout.mp3',
            clip_in:  'sounds/reload/glock_clipin.mp3',
            clip_hit: ''
        },
        glock: {
            clip_out: 'sounds/reload/glock_clipout.mp3',
            clip_in:  'sounds/reload/glock_clipin.mp3',
            clip_hit: ''
        },
        uzi: {
            clip_out: 'sounds/reload/mac10_clipout.mp3',
            clip_in:  'sounds/reload/mac10_clipin.mp3',
            clip_hit: ''
        },
        mac10: {
            clip_out: 'sounds/reload/mac10_clipout.mp3',
            clip_in:  'sounds/reload/mac10_clipin.mp3',
            clip_hit: ''
        },
        revolver: {
            clip_out: 'sounds/reload/revolver_clipout.mp3',
            clip_in:  'sounds/reload/revolver_clipin.mp3',
            clip_hit: ''
        }
    },

    // 3. Bolt / Slide sounds (backward, forward)
    bolt: {
        // Default bolt paths
        backward: 'sounds/bolt-action/awp_boltback.mp3',
        forward:  'sounds/bolt-action/awp_boltforward.mp3',

        // Per-weapon bolt / slide sound paths
        m4a1: {
            backward: 'sounds/bolt-action/m4a1_boltback.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        AWP: {
            backward: 'sounds/bolt-action/awp_boltback.mp3',
            forward:  'sounds/bolt-action/awp_boltforward.mp3'
        },
        mp5: {
            backward: 'sounds/bolt-action/mp5_slideback.mp3',
            forward:  'sounds/bolt-action/mp5_slideforward.mp3'
        },
        mp5sd: {
            backward: 'sounds/bolt-action/mp5sd_slideback.mp3',
            forward:  'sounds/bolt-action/mp5sd_slideforward.mp3'
        },
        svd: {
            backward: 'sounds/bolt-action/svd_boltback.mp3',
            forward:  'sounds/bolt-action/svd_boltforward.mp3'
        },
        toz34: {
            backward: 'sounds/bolt-action/shotgun_pump.mp3',
            forward:  'sounds/bolt-action/shotgun_pump2.mp3'
        },
        benellim4: {
            backward: 'sounds/bolt-action/shotgun_pump.mp3',
            forward:  'sounds/bolt-action/shotgun_pump2.mp3'
        },
        m249: {
            backward: 'sounds/bolt-action/m249_pump.mp3',
            forward:  ''
        },
        g17: {
            backward: 'sounds/bolt-action/glock_slideback.mp3',
            forward:  'sounds/bolt-action/glock_sliderelease.mp3'
        },
        glock: {
            backward: 'sounds/bolt-action/glock_slideback.mp3',
            forward:  'sounds/bolt-action/glock_sliderelease.mp3'
        },
        uzi: {
            backward: 'sounds/bolt-action/mac10_boltback.mp3',
            forward:  'sounds/bolt-action/mac10_boltforward.mp3'
        },
        mac10: {
            backward: 'sounds/bolt-action/mac10_boltback.mp3',
            forward:  'sounds/bolt-action/mac10_boltforward.mp3'
        },
        revolver: {
            backward: 'sounds/bolt-action/revolver_prepare.mp3',
            forward:  'sounds/bolt-action/revolver_hammer.mp3'
        }
    }
};

/* Exact animation keyframe timestamps (in seconds) for each weapon's reload */
const RELOAD_SOUND_TIMINGS = {
    // m4a1.glb (3.08s): mag out 0.04-0.63s, mag in 1.25-2.00s, bolt pull 2.54-2.92s, bolt release 2.92-3.08s
    m4a1: {
        clip_out:  0.18,
        clip_in:   1.72,
        clip_hit:  1.98,
        bolt_back: 2.62,
        bolt_fwd:  2.92
    },
    // mp5.glb (1.79s): mag out 0.04-0.50s, mag in 0.67-1.25s, slide pull 1.50-1.75s, slide release 1.75-1.79s
    mp5: {
        clip_out:  0.12,
        clip_in:   0.80,
        clip_hit:  1.20,
        bolt_back: 1.54,
        bolt_fwd:  1.74
    },
    mp5sd: {
        clip_out:  0.12,
        clip_in:   0.80,
        clip_hit:  1.20,
        bolt_back: 1.54,
        bolt_fwd:  1.74
    },
    // AWP.glb (2.50s): mag out 0.04-0.83s, mag in 1.33-2.25s, mag slap 2.29-2.50s
    AWP: {
        clip_out:  0.20,
        clip_in:   1.95,
        clip_hit:  2.29
    },
    // svd.glb (procDuration 2.42s): mag out 0.35s, mag in 1.25s, bolt rack 1.80-2.25s
    svd: {
        clip_out:  0.35,
        clip_in:   1.25,
        bolt_back: 1.80,
        bolt_fwd:  2.25
    },
    // toz34.glb (procDuration 2.1s): break open, insert 2 shells, snap shut
    toz34: {
        clip_out:  0.20,
        clip_in:   0.80,
        clip_hit:  1.25,
        bolt_fwd:  1.75
    },
    // benellim4.glb (3.25s animation): bolt open (0.15s), shell 1 chamber (1.10s), bolt fwd (2.00s), shell 2 tube (2.65s)
    benellim4: {
        bolt_back: 0.15,
        clip_in:   1.10,
        bolt_fwd:  2.00,
        clip_hit:  2.65
    },
    // m249.glb (5.25s animation): cover up -> box out -> box in -> chain belt -> cover down -> pump/rack
    m249: {
        cover_up:   0.30,
        box_out:    1.00,
        box_in:     1.90,
        chain:      2.70,
        cover_down: 3.80,
        bolt_back:  4.50
    },
    // g17.glb (2.25s animation): drop mag 0.15s, seat mag 0.88s, slide rack 1.65-2.05s
    g17: {
        clip_out:  0.15,
        clip_in:   0.88,
        bolt_back: 1.65,
        bolt_fwd:  2.05
    },
    glock: {
        clip_out:  0.15,
        clip_in:   0.88,
        bolt_back: 1.65,
        bolt_fwd:  2.05
    },
    // uzi.glb (procDuration 1.6s): drop mag 0.60s, seat mag 0.95s, bolt pull 1.28-1.44s
    uzi: {
        clip_out:  0.18,
        clip_in:   0.92,
        bolt_back: 1.28,
        bolt_fwd:  1.44
    },
    mac10: {
        clip_out:  0.18,
        clip_in:   0.92,
        bolt_back: 1.28,
        bolt_fwd:  1.44
    },
    // revolver (cooked duration 3.33s): open cylinder, insert speedloader shells, hammer cock
    revolver: {
        clip_out:  0.35,
        clip_in:   1.25,
        bolt_back: 2.50,
        bolt_fwd:  3.10
    }
};

/* --- Audio pool: prevents rapid fire from cutting the sound off --- */
const audioPool = {};
function getAudio(src, poolSize = 8) {
    if (!src) return null;
    if (!audioPool[src]) {
        audioPool[src] = [];
        for (let i = 0; i < poolSize; i++) {
            const a = new Audio(src);
            a.preload = 'auto';
            audioPool[src].push(a);
        }
    }
    const pool = audioPool[src];
    for (let a of pool) {
        if (a.paused || a.ended) { a.currentTime = 0; return a; }
    }
    // Round-robin / steal voice furthest along
    let best = pool[0];
    for (let a of pool) {
        if (a.currentTime > best.currentTime) best = a;
    }
    best.currentTime = 0;
    return best;
}

function playSound(src, baseVolume = 1.0) {
    if (!src) return;
    try {
        const a = getAudio(src);
        if (!a) return;
        a.volume = Math.max(0, Math.min(1, baseVolume * gameSettings.volume));
        a.play().catch(() => {});
    } catch (err) {}
}

function ensureSoundLoaded(src) {
    if (!src) return;
    getAudio(src);
    if (audioBufferCache.has(src)) return;
    if (audioRawBufferCache.has(src) && audioCtx && audioCtx.state !== 'closed') {
        try {
            audioCtx.decodeAudioData(audioRawBufferCache.get(src).slice(0)).then(decoded => {
                audioBufferCache.set(src, decoded);
            }).catch(() => {});
        } catch (e) {}
        return;
    }
    if (typeof fetch === 'function') {
        fetch(src)
            .then(res => {
                if (!res.ok) throw new Error('HTTP ' + res.status);
                return res.arrayBuffer();
            })
            .then(ab => cacheRawAudioBuffer(src, ab))
            .catch(() => {});
    }
}

function preloadWeaponSounds(weaponKey) {
    const w = resolveWeaponKey(weaponKey);
    const list = [];
    if (SOUNDS.shoot && SOUNDS.shoot[w]) {
        const s = SOUNDS.shoot[w];
        if (Array.isArray(s)) list.push(...s);
        else list.push(s);
    }
    if (SOUNDS.shoot && SOUNDS.shoot.mp5sd) list.push(SOUNDS.shoot.mp5sd);
    if (SOUNDS.reload && SOUNDS.reload[w]) {
        Object.values(SOUNDS.reload[w]).forEach(src => { if (src) list.push(src); });
    }
    if (SOUNDS.bolt && SOUNDS.bolt[w]) {
        Object.values(SOUNDS.bolt[w]).forEach(src => { if (src) list.push(src); });
    }
    list.forEach(src => ensureSoundLoaded(src));
}

/* ============================================================================
   SUPPRESSOR SOUND MASK ENGINE (Web Audio DSP Acoustic Modification)
   ============================================================================ */
const SUPPRESSOR_PROFILES = {
    // Caliber/Type: lpFreq (Hz), lpQ, hpFreq (Hz), decaySec (gate), volMult
    pistol:  { lpFreq: 960,  lpQ: 1.8, hpFreq: 160, decaySec: 0.13, volMult: 0.65 },
    smg:     { lpFreq: 1040, lpQ: 1.9, hpFreq: 150, decaySec: 0.14, volMult: 0.68 },
    rifle:   { lpFreq: 1220, lpQ: 2.1, hpFreq: 135, decaySec: 0.17, volMult: 0.72 },
    lmg:     { lpFreq: 1190, lpQ: 2.0, hpFreq: 130, decaySec: 0.18, volMult: 0.72 },
    sniper:  { lpFreq: 1340, lpQ: 2.3, hpFreq: 115, decaySec: 0.22, volMult: 0.78 },
    shotgun: { lpFreq: 1260, lpQ: 2.1, hpFreq: 110, decaySec: 0.20, volMult: 0.78 }
};

function getWeaponAcousticClass(weaponKey) {
    const w = resolveWeaponKey(weaponKey);
    if (w === 'g17' || w === 'glock') return 'pistol';
    if (w === 'mp5' || w === 'mp5sd' || w === 'uzi' || w === 'mac10') return 'smg';
    if (w === 'm4a1') return 'rifle';
    if (w === 'm249') return 'lmg';
    if (w === 'AWP' || w === 'svd' || w === 'revolver') return 'sniper';
    if (w === 'toz34' || w === 'benellim4' || w === 'shotgun') return 'shotgun';
    return 'rifle';
}

function getBaseWeaponVolume(key) {
    if (key === 'AWP' || key === 'toz34' || key === 'benellim4' || key === 'shotgun') return 0.88;
    if (key === 'g17' || key === 'glock') return 0.74;
    if (key === 'svd' || key === 'revolver') return 0.84;
    if (key === 'm249') return 0.82;
    return 0.80;
}

let _suppressorNoiseBuffer = null;
function getSuppressorNoiseBuffer(ctx) {
    if (_suppressorNoiseBuffer && _suppressorNoiseBuffer.sampleRate === ctx.sampleRate) {
        return _suppressorNoiseBuffer;
    }
    const len = Math.floor(ctx.sampleRate * 0.2);
    _suppressorNoiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = _suppressorNoiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return _suppressorNoiseBuffer;
}

/* Layer procedural gas puff & mechanical cycling click */
function playSuppressorTransient(now, targetOutput, scale = 1.0) {
    if (!audioCtx) return;
    const v = scale * (gameSettings.volume ?? 1);
    if (v <= 0.001) return;

    // 1. Gas baffle hiss/puff (pressurized expanding gas escaping baffles)
    try {
        const noiseSrc = audioCtx.createBufferSource();
        noiseSrc.buffer = getSuppressorNoiseBuffer(audioCtx);

        const bp = audioCtx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(950, now);
        bp.Q.setValueAtTime(1.5, now);

        const noiseGain = audioCtx.createGain();
        noiseGain.gain.setValueAtTime(0.0001, now);
        noiseGain.gain.exponentialRampToValueAtTime(0.38 * v, now + 0.004);
        noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.058);

        noiseSrc.connect(bp);
        bp.connect(noiseGain);
        noiseGain.connect(targetOutput);

        noiseSrc.start(now);
        noiseSrc.stop(now + 0.065);
    } catch (e) {}

    // 2. Crisp mechanical cycling click (bolt movement unmasked by gunfire)
    try {
        const osc = audioCtx.createOscillator();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1600, now);
        osc.frequency.exponentialRampToValueAtTime(620, now + 0.02);

        const oscGain = audioCtx.createGain();
        oscGain.gain.setValueAtTime(0.28 * v, now);
        oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.022);

        osc.connect(oscGain);
        oscGain.connect(targetOutput);

        osc.start(now);
        osc.stop(now + 0.025);
    } catch (e) {}
}

function playWebAudioGunshot(audioBuffer, weaponKey, isSuppressed, pan = 0, volMultiplier = 1.0) {
    if (!audioCtx) return false;
    if (audioCtx.state === 'suspended') {
        audioCtx.resume().catch(() => {});
    }
    const now = audioCtx.currentTime;
    const master = masterGain || audioCtx.destination;

    let targetOutput = master;
    if (pan !== 0 && audioCtx.createStereoPanner) {
        try {
            const panner = audioCtx.createStereoPanner();
            panner.pan.setValueAtTime(Math.max(-1, Math.min(1, pan)), now);
            panner.connect(master);
            targetOutput = panner;
        } catch (e) {
            targetOutput = master;
        }
    }

    const source = audioCtx.createBufferSource();
    source.buffer = audioBuffer;

    const baseVol = getBaseWeaponVolume(weaponKey);
    const effVol = Math.max(0, Math.min(1.5, baseVol * volMultiplier));

    if (isSuppressed) {
        const aClass = getWeaponAcousticClass(weaponKey);
        const prof = SUPPRESSOR_PROFILES[aClass] || SUPPRESSOR_PROFILES.rifle;
        const suppVol = effVol * prof.volMult;

        // 1. High-pass filter: strip booming concussive sub-bass rumble
        const hp = audioCtx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(prof.hpFreq, now);
        hp.Q.setValueAtTime(0.7, now);

        // 2. Low-pass filter (Sound Mask): aggressive cutoff of explosive crack + resonance in baffles
        const lp = audioCtx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(prof.lpFreq, now);
        lp.Q.setValueAtTime(prof.lpQ, now);

        // 3. Sound Mask Envelope (Decay Gate): cut off the long 2s reverb tail of the raw audio file
        const env = audioCtx.createGain();
        env.gain.setValueAtTime(suppVol, now);
        env.gain.exponentialRampToValueAtTime(Math.max(0.0001, suppVol * 0.28), now + 0.045);
        env.gain.exponentialRampToValueAtTime(0.0001, now + prof.decaySec);

        source.connect(hp);
        hp.connect(lp);
        lp.connect(env);
        env.connect(targetOutput);

        source.start(now);
        source.stop(now + prof.decaySec + 0.05);

        // 4. Layer synthetic gas puff and mechanical action click
        playSuppressorTransient(now, targetOutput, suppVol);
    } else {
        const gain = audioCtx.createGain();
        gain.gain.setValueAtTime(effVol, now);

        source.connect(gain);
        gain.connect(targetOutput);

        source.start(now);
    }
    return true;
}

/* --- 1. SHOOT --- */
function playGunshotSound(type = 'm4a1', isSuppressedOverride, pan = 0, volMultiplier = 1.0) {
    initAudioContext();
    const key = resolveWeaponKey(type || (typeof currentWeaponKey !== 'undefined' ? currentWeaponKey : 'm4a1'));
    const isSuppressed = (isSuppressedOverride !== undefined)
        ? !!isSuppressedOverride
        : (typeof currentLoadout !== 'undefined' && currentLoadout && currentLoadout.muzzle === 'suppressor');

    let src = null;
    if (isSuppressed && (key === 'mp5' || key === 'mp5sd')) {
        src = (SOUNDS.shoot && SOUNDS.shoot.mp5sd) || 'sounds/shoot/mp5sd_shoot.mp3';
    } else if (SOUNDS.shoot && SOUNDS.shoot[key]) {
        const val = SOUNDS.shoot[key];
        src = Array.isArray(val) ? val[Math.floor(Math.random() * val.length)] : val;
    } else {
        if (key === 'AWP') src = SOUNDS.shoot_awp;
        else if (key === 'mp5') src = SOUNDS.shoot_mp5;
        else src = SOUNDS.shoot_m4;
    }

    if (!src) return;

    // Check if decoded Web Audio buffer is available
    const buf = audioBufferCache.get(src);
    if (buf && playWebAudioGunshot(buf, key, isSuppressed, pan, volMultiplier)) {
        return;
    }

    // If buffer wasn't cached yet, queue fetch/decode for future shots
    ensureSoundLoaded(src);

    // HTML5 Audio fallback
    const baseVol = getBaseWeaponVolume(key);
    let vol = baseVol * volMultiplier;
    if (isSuppressed) {
        vol = (key === 'mp5' || key === 'mp5sd') ? vol * 0.72 : vol * 0.38;
        if (audioCtx && audioCtx.state !== 'closed') {
            const master = masterGain || audioCtx.destination;
            playSuppressorTransient(audioCtx.currentTime, master, vol);
        }
    }
    playSound(src, vol);
}

/* --- 2. RELOAD (clip_out, clip_in, clip_hit, multi-stage + bolt backward/forward) --- */
let _reloadSoundTimers = [];

function cancelReloadSounds() {
    while (_reloadSoundTimers.length) {
        clearTimeout(_reloadSoundTimers.pop());
    }
}

function getReloadSoundPath(stage, weaponKey) {
    const w = resolveWeaponKey(weaponKey);
    if (SOUNDS.reload && SOUNDS.reload[w] && SOUNDS.reload[w][stage] !== undefined) {
        return SOUNDS.reload[w][stage] || '';
    }
    return (SOUNDS.reload && SOUNDS.reload[stage]) || '';
}

function getBoltSoundPath(stage, weaponKey) {
    const w = resolveWeaponKey(weaponKey);
    if (SOUNDS.bolt && SOUNDS.bolt[w] && SOUNDS.bolt[w][stage] !== undefined) {
        return SOUNDS.bolt[w][stage] || '';
    }
    return (SOUNDS.bolt && SOUNDS.bolt[stage]) || '';
}

function playReloadClipOutSound(weaponKey) {
    const p = getReloadSoundPath('clip_out', weaponKey);
    if (p) playSound(p, 0.75);
}

function playReloadClipInSound(weaponKey) {
    const p = getReloadSoundPath('clip_in', weaponKey);
    if (p) playSound(p, 0.75);
}

function playReloadClipHitSound(weaponKey) {
    const p = getReloadSoundPath('clip_hit', weaponKey);
    if (p) playSound(p, 0.80);
}

function playBoltBackSound(weaponKey) {
    const p = getBoltSoundPath('backward', weaponKey);
    if (p) playSound(p, 0.75);
}

function playBoltForwardSound(weaponKey) {
    const p = getBoltSoundPath('forward', weaponKey);
    if (p) playSound(p, 0.75);
}

function playReloadSound(weaponKey, reloadMs = 2500) {
    cancelReloadSounds();
    const w = resolveWeaponKey(weaponKey);
    const t = RELOAD_SOUND_TIMINGS[w] || RELOAD_SOUND_TIMINGS.m4a1;
    const speed = (typeof weaponAnim !== 'undefined' && weaponAnim && (weaponAnim.timeScale || (weaponAnim.mixer && weaponAnim.mixer.timeScale))) || 1.0;
    const toMs = (sec) => Math.round((sec / speed) * 1000);

    // Standard reload stages
    if (t.clip_out != null) {
        _reloadSoundTimers.push(setTimeout(() => playReloadClipOutSound(w), toMs(t.clip_out)));
    }
    if (t.clip_in != null) {
        _reloadSoundTimers.push(setTimeout(() => playReloadClipInSound(w), toMs(t.clip_in)));
    }
    if (t.clip_hit != null) {
        _reloadSoundTimers.push(setTimeout(() => playReloadClipHitSound(w), toMs(t.clip_hit)));
    }
    if (t.bolt_back != null) {
        _reloadSoundTimers.push(setTimeout(() => playBoltBackSound(w), toMs(t.bolt_back)));
    }
    if (t.bolt_fwd != null) {
        _reloadSoundTimers.push(setTimeout(() => playBoltForwardSound(w), toMs(t.bolt_fwd)));
    }

    // Extended multi-stage reload support (e.g. m249: cover_up, box_out, box_in, chain, cover_down)
    const extraStages = ['cover_up', 'box_out', 'box_in', 'chain', 'cover_down'];
    extraStages.forEach((stage) => {
        if (t[stage] != null) {
            const path = getReloadSoundPath(stage, w);
            if (path) {
                _reloadSoundTimers.push(setTimeout(() => playSound(path, 0.78), toMs(t[stage])));
            }
        }
    });
}

/* --- 3. BOLT-ACTION --- */
function playBoltActionSound(weaponKey) {
    // Hook triggered when starting bolt action sequence (playBoltBackSound/playBoltForwardSound handled by sequence timer)
}

/* --- Hit feedback (synth = zero latency) --- */
function playHitmarkerSound() {
    try {
        initAudioContext(); if (!audioCtx) return;
        const osc = audioCtx.createOscillator(), gain = audioCtx.createGain(), now = audioCtx.currentTime;
        osc.type = 'sine'; osc.frequency.setValueAtTime(950, now);
        gain.gain.setValueAtTime(0.2, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
        osc.connect(gain); gain.connect(masterGain || audioCtx.destination);
        osc.start(now); osc.stop(now + 0.07);
    } catch (err) {}
}

function playHeadshotSound() {
    try {
        initAudioContext(); if (!audioCtx) return;
        const now = audioCtx.currentTime;
        const o1 = audioCtx.createOscillator(), g1 = audioCtx.createGain();
        o1.type = 'sine'; o1.frequency.setValueAtTime(2600, now);
        o1.frequency.exponentialRampToValueAtTime(1850, now + 0.16);
        g1.gain.setValueAtTime(0.5, now); g1.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        o1.connect(g1); g1.connect(masterGain || audioCtx.destination);
        o1.start(now); o1.stop(now + 0.16);
    } catch (err) {}
}

/* --- Asset Loader Integration: Preload all audio assets into browser cache --- */
function initAudioAssetsLoading() {
    if (typeof window === 'undefined' || !window.AssetLoader) return;

    const uniquePaths = new Set();
    const addPath = (p) => {
        if (typeof p === 'string' && p) uniquePaths.add(p);
        else if (Array.isArray(p)) p.forEach(addPath);
    };

    if (SOUNDS.shoot) Object.values(SOUNDS.shoot).forEach(addPath);
    if (SOUNDS.reload) {
        Object.values(SOUNDS.reload).forEach(v => {
            if (typeof v === 'string') addPath(v);
            else if (typeof v === 'object' && v) Object.values(v).forEach(addPath);
        });
    }
    if (SOUNDS.bolt) {
        Object.values(SOUNDS.bolt).forEach(v => {
            if (typeof v === 'string') addPath(v);
            else if (typeof v === 'object' && v) Object.values(v).forEach(addPath);
        });
    }

    // Register all sounds with AssetLoader
    uniquePaths.forEach(src => {
        const name = src.split('/').pop();
        window.AssetLoader.register('sounds', src, 'Sound: ' + name);
    });

    // Asynchronously preload each sound file
    uniquePaths.forEach(src => {
        const name = src.split('/').pop();
        if (typeof fetch === 'function') {
            fetch(src)
                .then(res => {
                    if (!res.ok) throw new Error('HTTP ' + res.status);
                    return res.arrayBuffer();
                })
                .then(ab => {
                    cacheRawAudioBuffer(src, ab);
                    getAudio(src);
                    window.AssetLoader.recordLoaded('sounds', src, 'Sound: ' + name, true);
                })
                .catch(() => {
                    // Fallback to HTML5 Audio element
                    try {
                        const a = new Audio();
                        a.preload = 'auto';
                        let done = false;
                        const finish = (ok) => {
                            if (done) return;
                            done = true;
                            getAudio(src);
                            window.AssetLoader.recordLoaded('sounds', src, 'Sound: ' + name, ok);
                        };
                        a.addEventListener('canplaythrough', () => finish(true), { once: true });
                        a.addEventListener('error', () => finish(false), { once: true });
                        a.src = src;
                        setTimeout(() => finish(true), 3500);
                    } catch (e) {
                        window.AssetLoader.recordLoaded('sounds', src, 'Sound: ' + name, false);
                    }
                });
        } else {
            getAudio(src);
            window.AssetLoader.recordLoaded('sounds', src, 'Sound: ' + name, true);
        }
    });
}

// Start loading audio assets
if (typeof window !== 'undefined') {
    if (document.readyState === 'loading') {
        window.addEventListener('DOMContentLoaded', initAudioAssetsLoading);
    } else {
        initAudioAssetsLoading();
    }
}
