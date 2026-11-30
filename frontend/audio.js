/* audio.js — all game audio (pooled HTML5 audio + Web Audio UI feedback & suppressor sound mask) */

const AudioContextClass = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;
let masterGain = null;

const audioBufferCache = new Map();
const audioRawBufferCache = new Map();
let isDecodingRawBuffers = false;
const AUDIO_DECODE_CONCURRENCY = 4;

function isPriorityAudioSrc(src) {
    if (!src) return false;
    const wk = (typeof window !== 'undefined' && window.currentWeaponKey) ? String(window.currentWeaponKey).toLowerCase() : 'm4a1';
    if (src.toLowerCase().includes('/' + wk + '_') || src.toLowerCase().includes('/' + wk + '.')) return true;
    return /hit|headshot|footstep|reload|click|ui|dry|empty|impact/i.test(src);
}

function cacheRawAudioBuffer(src, arrayBuffer) {
    if (!src || !arrayBuffer) return;
    if (audioBufferCache.has(src)) return;
    audioRawBufferCache.set(src, arrayBuffer);
    if (audioCtx && audioCtx.state === 'running' && !isDecodingRawBuffers && isPriorityAudioSrc(src)) {
        try {
            audioCtx.decodeAudioData(arrayBuffer.slice(0)).then(decoded => {
                audioBufferCache.set(src, decoded);
                audioRawBufferCache.delete(src);
            }).catch(() => {});
        } catch (e) {}
    }
}

function decodeCachedRawBuffers() {
    if (!audioCtx || audioCtx.state === 'closed' || isDecodingRawBuffers) return;
    if (audioRawBufferCache.size === 0) return;
    isDecodingRawBuffers = true;

    const entries = [];
    audioRawBufferCache.forEach((raw, src) => {
        if (audioBufferCache.has(src)) {
            audioRawBufferCache.delete(src);
        } else {
            entries.push([src, raw]);
        }
    });
    if (entries.length === 0) {
        isDecodingRawBuffers = false;
        return;
    }
    // Decode equipped weapon and core combat SFX first, then background sounds in small batches.
    entries.sort((a, b) => (isPriorityAudioSrc(b[0]) ? 1 : 0) - (isPriorityAudioSrc(a[0]) ? 1 : 0));

    let cursor = 0;
    const scheduleNext = (fn) => {
        if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 60 });
        else setTimeout(fn, 16);
    };

    const runBatch = () => {
        if (!audioCtx || audioCtx.state === 'closed') {
            isDecodingRawBuffers = false;
            return;
        }
        const batch = entries.slice(cursor, cursor + AUDIO_DECODE_CONCURRENCY);
        cursor += AUDIO_DECODE_CONCURRENCY;
        if (batch.length === 0) {
            isDecodingRawBuffers = false;
            return;
        }
        const promises = batch.map(([src, raw]) => {
            if (audioBufferCache.has(src)) {
                audioRawBufferCache.delete(src);
                return Promise.resolve();
            }
            try {
                return audioCtx.decodeAudioData(raw.slice(0)).then(decoded => {
                    audioBufferCache.set(src, decoded);
                    audioRawBufferCache.delete(src);
                }).catch(() => {
                    audioRawBufferCache.delete(src);
                });
            } catch (e) {
                audioRawBufferCache.delete(src);
                return Promise.resolve();
            }
        });
        Promise.all(promises).finally(() => {
            if (cursor < entries.length) scheduleNext(runBatch);
            else isDecodingRawBuffers = false;
        });
    };
    runBatch();
}

function getAudioMasterVolume() {
    try {
        if (typeof window !== 'undefined' && window.gameSettings && typeof window.gameSettings.volume === 'number') {
            return Math.max(0, Math.min(1, window.gameSettings.volume));
        }
        if (typeof localStorage !== 'undefined') {
            const saved = localStorage.getItem('pf3d_settings');
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed && typeof parsed.volume === 'number') {
                    return Math.max(0, Math.min(1, parsed.volume));
                }
            }
        }
    } catch (e) {}
    return 1.0;
}

function initAudioContext() {
    if (!audioCtx && AudioContextClass) {
        audioCtx = new AudioContextClass();
        masterGain = audioCtx.createGain();
        masterGain.gain.setValueAtTime(getAudioMasterVolume(), audioCtx.currentTime);
        masterGain.connect(audioCtx.destination);
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    decodeCachedRawBuffers();
}

if (typeof window !== 'undefined') {
    const unlockEvents = ['click', 'keydown', 'mousedown', 'pointerdown', 'touchstart'];
    const detachUnlock = () => {
        unlockEvents.forEach(type => window.removeEventListener(type, unlockAudio));
    };
    const unlockAudio = () => {
        initAudioContext();
        if (audioCtx && audioCtx.state === 'suspended') {
            audioCtx.resume().then(() => {
                if (audioCtx && audioCtx.state === 'running') {
                    detachUnlock();
                    decodeCachedRawBuffers();
                }
            }).catch(() => {});
        } else if (audioCtx && audioCtx.state === 'running') {
            detachUnlock();
        }
    };
    unlockEvents.forEach(type => {
        window.addEventListener(type, unlockAudio, { passive: true });
    });
}

function setMasterVolume(vol) {
    const clamped = Math.max(0, Math.min(1, vol));
    try {
        if (typeof window !== 'undefined' && window.gameSettings) {
            window.gameSettings.volume = clamped;
        }
    } catch (e) {}
    if (masterGain && audioCtx) masterGain.gain.setValueAtTime(clamped, audioCtx.currentTime);
}

function getAudioSfxVolume() {
    try {
        if (typeof window !== 'undefined' && window.gameSettings && typeof window.gameSettings.sfxVolume === 'number') {
            return Math.max(0, Math.min(1, window.gameSettings.sfxVolume));
        }
    } catch (e) {}
    return 1.0;
}

function setSfxVolume(vol) {
    const clamped = Math.max(0, Math.min(1, Number(vol)));
    if (!Number.isFinite(clamped)) return;
    try {
        if (typeof window !== 'undefined' && window.gameSettings) {
            window.gameSettings.sfxVolume = clamped;
        }
    } catch (e) {}
}

if (typeof window !== 'undefined') {
    window.setMasterVolume = setMasterVolume;
    window.setSfxVolume = setSfxVolume;
}

function resolveWeaponKey(key) {
    if (!key) return (typeof currentWeaponKey !== 'undefined' ? currentWeaponKey : 'm4a1');
    const lower = String(key).toLowerCase().trim();
    if (lower === 'glock') return 'g17';
    if (lower === 'mac10') return 'uzi';
    if (lower === 'shotgun') return 'toz34';
    if (lower === 'scar-h' || lower === 'scar_h') return 'scarh';
    if (lower === 'five-seven' || lower === '57') return 'fiveseven';
    if (lower === 'tec-9') return 'tec9';
    if (lower === 'barretta' || lower === 'beretta') return 'm9';
    if (lower === 'bar_m1918' || lower === 'barm1918' || lower === 'bar-m1918') return 'bar';
    if (lower === 'colt45' || lower === 'm1911a1') return 'm1911';
    if (lower === 'spas-12') return 'spas12';
    if (lower === 'mosin_nagant' || lower === 'mosin-nagant') return 'mosin';
    if (lower === 'thompson_m1a1' || lower === 'm1a1') return 'thompson';
    if (lower === 'g3a3') return 'g3';
    if (lower === 'm16a1' || lower === 'm16a4' || lower === 'm16a2') return 'm16';
    if (lower === 'g36k') return 'g36';
    if (lower === 'g36-c' || lower === 'g36_c') return 'g36c';
    if (lower === 'aa-12' || lower === 'aa_12') return 'aa12';
    if (lower === 'ace_32' || lower === 'ace-32' || lower === 'galil_ace32') return 'ace32';
    if (lower === 'ak-109' || lower === 'ak_109') return 'ak109';
    if (lower === 'cheytac_m200' || lower === 'cheytac' || lower === 'cheytac-m200' || lower === 'intervention') return 'm200';
    if (lower === 'dp-28' || lower === 'dp_28') return 'dp28';
    if (lower === 'groza-1' || lower === 'groza_1' || lower === 'groza') return 'groza1';
    if (lower === 'groza_4' || lower === 'groza-4') return 'groza4';
    if (lower === 'honey_badger' || lower === 'honey-badger') return 'honeybadger';
    if (lower === 'mk47_mutant' || lower === 'mk47-mutant' || lower === 'mutant') return 'mk47';
    if (lower === 'trg-42' || lower === 'trg_42') return 'trg42';
    if (lower === 'dsr-1' || lower === 'dsr_1' || lower === 'dsr') return 'dsr1';
    if (lower === 'kriss_vector' || lower === 'kriss-vector') return 'vector';
    if (lower === 'fn_fal' || lower === 'fn-fal' || lower === 'fal') return 'fnfal';
    if (lower === 'sterling' || lower === 'l34a1_sterling') return 'l34a1';
    if (lower === 'as_val' || lower === 'as-val') return 'asval';
    if (lower === 'vss_vintorez' || lower === 'vss-vintorez') return 'vss';
    if (lower === 'sr-3m' || lower === 'sr3_m') return 'sr3m';
    if (lower === 'beryl-m762' || lower === 'beryl_m762' || lower === 'm762') return 'beryl';
    if (lower === 'an-94' || lower === 'an_94' || lower === 'abakan') return 'an94';
    if (lower === 'mk14ebr' || lower === 'mk14_ebr') return 'mk14';
    if (lower === 'gm6' || lower === 'gm6_lynx' || lower === 'lynx50') return 'lynx';
    if (lower === 'sig_mcx' || lower === 'mcx_spear') return 'mcx';
    if (lower === 'marlin' || lower === 'marlin_1895' || lower === 'marlin_1895_gbl' || lower === 'marlin_1895_sbl' || lower === 'marlin1895gbl' || lower === 'marlin1895sbl') return 'marlin1895';
    return key;
}

/* ============================================================================
   SOUND ASSET PATHS — Insert / edit your sound file paths here
   ============================================================================ */
const SOUNDS = {
    // 1. Shoot sounds (by weapon key or soundProfile)
    shoot: {
        m4a1:      'sounds/shoot/m4a1_shoot.mp3',
        scarl:     'sounds/shoot/m4a1_shoot.mp3',
        scarh:     'sounds/shoot/scarh_shoot.mp3',
        akm:       'sounds/shoot/ak47_shoot.mp3',
        famas:     'sounds/shoot/famas_shoot.mp3',
        aug:       'sounds/shoot/aug_shoot.mp3',
        AWP:       'sounds/shoot/awp_shoot.mp3',
        barrett:   'sounds/shoot/barrett_shoot.mp3',
        mp5:       'sounds/shoot/mp5_shoot.mp3',
        mp5k:      'sounds/shoot/mp5_shoot.mp3',
        mp5sd:     'sounds/shoot/mp5sd_shoot.mp3',
        p90:       'sounds/shoot/p90_shoot.mp3',
        ump45:     'sounds/shoot/ump45_shoot.mp3',
        svd:       'sounds/shoot/svd_shoot.mp3',
        toz34:     'sounds/shoot/shotgun_shoot.mp3',
        benellim4: 'sounds/shoot/shotgun_shoot2.mp3',
        spas12:    'sounds/shoot/spas12_shoot.mp3',
        m249:      'sounds/shoot/m249-shoot.mp3',
        bar:       'sounds/shoot/bar_shoot.mp3',
        rpd:       'sounds/shoot/rpd_shoot.mp3',
        pkm:       'sounds/shoot/pkm_shoot.mp3',
        thompson:  'sounds/shoot/thompson_shoot.mp3',
        g3:        'sounds/shoot/g3_shoot.mp3',
        m16:       'sounds/shoot/m4a1_shoot.mp3',
        mosin:     'sounds/shoot/mosin_shoot.mp3',
        g36:       'sounds/shoot/g36_shoot.mp3',
        mk14:      'sounds/shoot/mk14_shoot.mp3',
        lynx:      'sounds/shoot/barrett_shoot.mp3',
        mcx:       'sounds/shoot/mcx_shoot.mp3',
        marlin1895:'sounds/shoot/model_shoot.mp3',
        aa12:      'sounds/shoot/spas12_shoot.mp3',
        ace32:     'sounds/shoot/ace32_shoot.mp3',
        ak109:     'sounds/shoot/ak109_shoot.mp3',
        m200:      'sounds/shoot/dsr_shoot.mp3',
        dp28:      'sounds/dp28_shoot.mp3',
        g36c:      'sounds/shoot/g36_shoot.mp3',
        groza1:    'sounds/groza_shoot.mp3',
        groza4:    'sounds/groza_shoot.mp3',
        hcar:      'sounds/shoot/bar_shoot.mp3',
        hk33:      'sounds/shoot/hk33_shoot.mp3',
        honeybadger:'sounds/scx_shoot.mp3',
        m14:       'sounds/shoot/mk14_shoot.mp3',
        m60:       'sounds/shoot/pkm_shoot.mp3',
        mk47:      'sounds/shoot/scarh_shoot.mp3',
        sl8:       'sounds/scout_shoot.mp3',
        trg42:     'sounds/shoot/trg_shoot.mp3',
        dsr1:      'sounds/shoot/dsr_shoot.mp3',
        vector:    'sounds/shoot/vector_shoot.mp3',
        fnfal:     'sounds/shoot/fal_shoot.mp3',
        l34a1:     'sounds/shoot/l34a1_shoot.mp3',
        asval:     'sounds/shoot/asval_shoot.mp3',
        vss:       'sounds/shoot/vss_shoot.mp3',
        sr3m:      'sounds/shoot/sr3m_shoot.mp3',
        beryl:     'sounds/shoot/ak47_shoot.mp3',
        an94:      'sounds/shoot/ak109_shoot.mp3',
        g17:       'sounds/shoot/glock_shoot.mp3',
        m1911:     'sounds/shoot/m1911_shoot.mp3',
        fiveseven: 'sounds/shoot/fiveseven_shoot.mp3',
        m9:        'sounds/shoot/barretta_shoot.mp3',
        tec9:      'sounds/shoot/tec9_shoot.mp3',
        skorpion:  'sounds/shoot/skorpion_shoot.mp3',
        uzi:       'sounds/shoot/mp5_shoot.mp3',
        revolver:  'sounds/shoot/revolver-shoot.mp3',
        deagle:    'sounds/shoot/deagle_shoot.mp3',
        rpg:       'sounds/shoot/awp_shoot.mp3',

        // Aliases
        glock:        'sounds/shoot/glock_shoot.mp3',
        mac10:        'sounds/shoot/mp5_shoot.mp3',
        barretta:     'sounds/shoot/barretta_shoot.mp3',
        'scar-h':     'sounds/shoot/scarh_shoot.mp3',
        bar_m1918:    'sounds/shoot/bar_shoot.mp3',
        barm1918:     'sounds/shoot/bar_shoot.mp3',
        'five-seven': 'sounds/shoot/fiveseven_shoot.mp3',
        'tec-9':      'sounds/shoot/tec9_shoot.mp3',
        mosin_nagant: 'sounds/shoot/mosin_shoot.mp3',
        m16a1:        'sounds/shoot/m4a1_shoot.mp3',
        m16a4:        'sounds/shoot/m4a1_shoot.mp3',
        'aa-12':      'sounds/shoot/spas12_shoot.mp3',
        ace_32:       'sounds/shoot/ace32_shoot.mp3',
        'ak-109':     'sounds/shoot/ak109_shoot.mp3',
        cheytac_m200: 'sounds/shoot/dsr_shoot.mp3',
        'dp-28':      'sounds/dp28_shoot.mp3',
        'groza-1':    'sounds/groza_shoot.mp3',
        groza_4:      'sounds/groza_shoot.mp3',
        honey_badger: 'sounds/scx_shoot.mp3',
        mk47_mutant:  'sounds/shoot/scarh_shoot.mp3',
        'trg-42':     'sounds/shoot/trg_shoot.mp3',
        dsr:          'sounds/shoot/dsr_shoot.mp3',
        'dsr-1':      'sounds/shoot/dsr_shoot.mp3',
        dsr_1:        'sounds/shoot/dsr_shoot.mp3',
        fn_fal:       'sounds/shoot/fal_shoot.mp3',
        fal:          'sounds/shoot/fal_shoot.mp3',
        sterling:     'sounds/shoot/l34a1_shoot.mp3',
        as_val:       'sounds/shoot/asval_shoot.mp3',
        'as-val':     'sounds/shoot/asval_shoot.mp3',
        vss_vintorez: 'sounds/shoot/vss_shoot.mp3',
        'sr-3m':      'sounds/shoot/sr3m_shoot.mp3',
        sr3_m:        'sounds/shoot/sr3m_shoot.mp3',
        mk14ebr:      'sounds/shoot/mk14_shoot.mp3',
        gm6:          'sounds/shoot/barrett_shoot.mp3',
        gm6_lynx:     'sounds/shoot/barrett_shoot.mp3',
        'an-94':      'sounds/shoot/ak109_shoot.mp3',
        an_94:        'sounds/shoot/ak109_shoot.mp3',
        abakan:       'sounds/shoot/ak109_shoot.mp3',
        shotgun:      ['sounds/shoot/shotgun_shoot.mp3', 'sounds/shoot/shotgun_shoot2.mp3']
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
        scarl: {
            clip_out: 'sounds/reload/m4a1_clipout.mp3',
            clip_in:  'sounds/reload/m4a1_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        scarh: {
            clip_out: 'sounds/reload/m4a1_clipout.mp3',
            clip_in:  'sounds/reload/m4a1_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        akm: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: ''
        },
        famas: {
            clip_out: 'sounds/reload/famas_clipout.mp3',
            clip_in:  'sounds/reload/famas_clipin.mp3',
            clip_hit: 'sounds/reload/famas_cliphit.mp3'
        },
        aug: {
            clip_out: 'sounds/reload/aug_clipout.mp3',
            clip_in:  'sounds/reload/aug_clipin.mp3',
            clip_hit: 'sounds/reload/aug_cliphit.mp3'
        },
        p90: {
            clip_out: 'sounds/reload/p90_clipout.mp3',
            clip_in:  'sounds/reload/p90_clipin.mp3',
            clip_hit: 'sounds/reload/p90_cliphit.mp3'
        },
        ump45: {
            clip_out: 'sounds/reload/ump45_clipout.mp3',
            clip_in:  'sounds/reload/ump45_clipin.mp3',
            clip_hit: ''
        },
        rpg: {
            clip_out: 'sounds/bolt-action/shotgun_pump.mp3',
            clip_in:  'sounds/reload/awp_clipin.mp3',
            clip_hit: 'sounds/reload/awp_cliphit.mp3'
        },
        AWP: {
            clip_out: 'sounds/reload/awp_clipout.mp3',
            clip_in:  'sounds/reload/awp_clipin.mp3',
            clip_hit: 'sounds/reload/awp_cliphit.mp3'
        },
        barrett: {
            clip_out: 'sounds/reload/awp_clipout.mp3',
            clip_in:  'sounds/reload/awp_clipin.mp3',
            clip_hit: 'sounds/reload/awp_cliphit.mp3'
        },
        mp5: {
            clip_out: 'sounds/reload/mp5_clipout.mp3',
            clip_in:  'sounds/reload/mp5_clipin.mp3',
            clip_hit: ''
        },
        mp5k: {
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
        fiveseven: {
            clip_out: 'sounds/reload/fiveseven_clipout.mp3',
            clip_in:  'sounds/reload/fiveseven_clipin.mp3',
            clip_hit: ''
        },
        m9: {
            clip_out: 'sounds/reload/barretta_clipout.mp3',
            clip_in:  'sounds/reload/barretta_clipin.mp3',
            clip_hit: ''
        },
        tec9: {
            clip_out: 'sounds/reload/tec9_clipout.mp3',
            clip_in:  'sounds/reload/tec9_clipin.mp3',
            clip_hit: ''
        },
        skorpion: {
            clip_out: 'sounds/reload/tec9_clipout.mp3',
            clip_in:  'sounds/reload/tec9_clipin.mp3',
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
        },
        deagle: {
            clip_out: 'sounds/reload/de_clipout.mp3',
            clip_in:  'sounds/reload/de_clipin.mp3',
            clip_hit: ''
        },
        m1911: {
            clip_out: 'sounds/reload/glock_clipout.mp3',
            clip_in:  'sounds/reload/glock_clipin.mp3',
            clip_hit: ''
        },
        spas12: {
            clip_out: 'sounds/bolt-action/shotgun_pump.mp3',
            clip_in:  'sounds/reload/shotgun_insertshell.mp3',
            clip_hit: 'sounds/reload/shotgun_insertshell.mp3'
        },
        bar: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        thompson: {
            clip_out: 'sounds/reload/ump45_clipout.mp3',
            clip_in:  'sounds/reload/ump45_clipin.mp3',
            clip_hit: ''
        },
        g3: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        m16: {
            clip_out: 'sounds/reload/m4a1_clipout.mp3',
            clip_in:  'sounds/reload/m4a1_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        mosin: {
            clip_out: 'sounds/reload/mosin_boltpull_before_reload.mp3',
            clip_in:  'sounds/reload/revolver_clipin.mp3',
            clip_hit: ''
        },
        g36: {
            clip_out: 'sounds/reload/aug_clipout.mp3',
            clip_in:  'sounds/reload/aug_clipin.mp3',
            clip_hit: 'sounds/reload/aug_cliphit.mp3'
        },
        rpd: {
            cover_up:   'sounds/reload/m249_coverup.mp3',
            box_out:    'sounds/reload/m249_boxout.mp3',
            box_in:     'sounds/reload/m249_boxin.mp3',
            chain:      'sounds/reload/m249_chain.mp3',
            cover_down: 'sounds/reload/m249_coverdown.mp3',
            clip_out:   'sounds/reload/m249_boxout.mp3',
            clip_in:    'sounds/reload/m249_boxin.mp3',
            clip_hit:   ''
        },
        mk14: {
            clip_out: 'sounds/reload/m4a1_clipout.mp3',
            clip_in:  'sounds/reload/m4a1_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        pkm: {
            cover_up: 'sounds/reload/m249_coverup.mp3',
            clip_out: 'sounds/reload/dp28_reload.mp3',
            clip_in:  'sounds/reload/m249_chain.mp3',
            clip_hit: 'sounds/reload/m249_coverdown.mp3'
        },
        lynx: {
            clip_out: 'sounds/reload/awp_clipout.mp3',
            clip_in:  'sounds/reload/awp_clipin.mp3',
            clip_hit: 'sounds/reload/awp_cliphit.mp3'
        },
        mcx: {
            clip_out: 'sounds/reload/m4a1_clipout.mp3',
            clip_in:  'sounds/reload/m4a1_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        marlin1895: {
            clip_out: 'sounds/bolt-action/scout_cycle.mp3',
            clip_in:  'sounds/reload/shotgun_insertshell.mp3',
            clip_hit: 'sounds/bolt-action/scout_cycle.mp3'
        },
        aa12: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        ace32: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        ak109: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: ''
        },
        m200: {
            clip_out: 'sounds/reload/awp_clipout.mp3',
            clip_in:  'sounds/reload/awp_clipin.mp3',
            clip_hit: 'sounds/reload/awp_cliphit.mp3'
        },
        dp28: {
            clip_out: 'sounds/reload/dp28_reload.mp3',
            clip_in:  '',
            clip_hit: ''
        },
        g36c: {
            clip_out: 'sounds/reload/aug_clipout.mp3',
            clip_in:  'sounds/reload/aug_clipin.mp3',
            clip_hit: 'sounds/reload/aug_cliphit.mp3'
        },
        groza1: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: ''
        },
        groza4: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: ''
        },
        hcar: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        hk33: {
            clip_out: 'sounds/reload/mp5_clipout.mp3',
            clip_in:  'sounds/reload/mp5_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        honeybadger: {
            clip_out: 'sounds/reload/m4a1_clipout.mp3',
            clip_in:  'sounds/reload/m4a1_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        m14: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        m60: {
            cover_up:   'sounds/reload/m249_coverup.mp3',
            box_out:    'sounds/reload/m249_boxout.mp3',
            box_in:     'sounds/reload/m249_boxin.mp3',
            chain:      'sounds/reload/m249_chain.mp3',
            cover_down: 'sounds/reload/m249_coverdown.mp3',
            clip_out:   'sounds/reload/m249_boxout.mp3',
            clip_in:    'sounds/reload/m249_boxin.mp3',
            clip_hit:   ''
        },
        mk47: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        sl8: {
            clip_out: 'sounds/reload/aug_clipout.mp3',
            clip_in:  'sounds/reload/aug_clipin.mp3',
            clip_hit: 'sounds/reload/aug_cliphit.mp3'
        },
        trg42: {
            clip_out: 'sounds/reload/awp_clipout.mp3',
            clip_in:  'sounds/reload/awp_clipin.mp3',
            clip_hit: 'sounds/reload/awp_cliphit.mp3'
        },
        dsr1: {
            clip_out: 'sounds/reload/awp_clipout.mp3',
            clip_in:  'sounds/reload/awp_clipin.mp3',
            clip_hit: 'sounds/reload/awp_cliphit.mp3'
        },
        vector: {
            clip_out: 'sounds/reload/ump45_clipout.mp3',
            clip_in:  'sounds/reload/ump45_clipin.mp3',
            clip_hit: 'sounds/reload/p90_cliphit.mp3'
        },
        fnfal: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        l34a1: {
            clip_out: 'sounds/reload/mp5_clipout.mp3',
            clip_in:  'sounds/reload/mp5_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        asval: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        vss: {
            clip_out: 'sounds/reload/svd_clipout.mp3',
            clip_in:  'sounds/reload/svd_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        sr3m: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        beryl: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
        },
        an94: {
            clip_out: 'sounds/reload/ak47_clipout.mp3',
            clip_in:  'sounds/reload/ak47_clipin.mp3',
            clip_hit: 'sounds/reload/m4a1_cliphit.mp3'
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
        scarl: {
            backward: 'sounds/bolt-action/m4a1_boltback.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        scarh: {
            backward: 'sounds/bolt-action/m4a1_boltback.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        akm: {
            backward: 'sounds/bolt-action/ak47_boltpull.mp3',
            forward:  ''
        },
        famas: {
            backward: 'sounds/bolt-action/famas_boltback.mp3',
            forward:  'sounds/bolt-action/famas_boltforward.mp3'
        },
        aug: {
            backward: 'sounds/bolt-action/aug_boltpull.mp3',
            forward:  'sounds/bolt-action/aug_boltrelease.mp3'
        },
        p90: {
            backward: 'sounds/bolt-action/p90_boltback.mp3',
            forward:  'sounds/bolt-action/p90_boltforward.mp3'
        },
        ump45: {
            backward: 'sounds/bolt-action/ump45_boltback.mp3',
            forward:  'sounds/bolt-action/ump45_boltforward.mp3'
        },
        rpg: {
            backward: 'sounds/bolt-action/awp_boltback.mp3',
            forward:  'sounds/bolt-action/awp_boltforward.mp3'
        },
        AWP: {
            backward: 'sounds/bolt-action/awp_boltback.mp3',
            forward:  'sounds/bolt-action/awp_boltforward.mp3'
        },
        barrett: {
            backward: 'sounds/bolt-action/awp_boltback.mp3',
            forward:  'sounds/bolt-action/awp_boltforward.mp3'
        },
        mp5: {
            backward: 'sounds/bolt-action/mp5_slideback.mp3',
            forward:  'sounds/bolt-action/mp5_slideforward.mp3'
        },
        mp5k: {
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
        fiveseven: {
            backward: 'sounds/bolt-action/fiveseven_slideback.mp3',
            forward:  'sounds/bolt-action/fiveseven_sliderelease.mp3'
        },
        m9: {
            backward: 'sounds/bolt-action/barretta_slide.mp3',
            forward:  ''
        },
        tec9: {
            backward: 'sounds/bolt-action/tec9_boltpull.mp3',
            forward:  'sounds/bolt-action/tec9_boltrelease.mp3'
        },
        skorpion: {
            backward: 'sounds/bolt-action/tec9_boltpull.mp3',
            forward:  'sounds/bolt-action/tec9_boltrelease.mp3'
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
        },
        deagle: {
            backward: 'sounds/bolt-action/de_slideback.mp3',
            forward:  'sounds/bolt-action/de_slideforward.mp3'
        },
        m1911: {
            backward: 'sounds/bolt-action/glock_slideback.mp3',
            forward:  'sounds/bolt-action/glock_sliderelease.mp3'
        },
        spas12: {
            backward: 'sounds/bolt-action/shotgun_pump.mp3',
            forward:  'sounds/bolt-action/shotgun_pump2.mp3'
        },
        bar: {
            backward: 'sounds/bolt-action/ak47_boltpull.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        thompson: {
            backward: 'sounds/bolt-action/ump45_boltback.mp3',
            forward:  'sounds/bolt-action/ump45_boltforward.mp3'
        },
        g3: {
            backward: 'sounds/bolt-action/mp5_slideback.mp3',
            forward:  'sounds/bolt-action/mp5_slideforward.mp3'
        },
        m16: {
            backward: 'sounds/bolt-action/m4a1_boltback.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        mosin: {
            backward: 'sounds/bolt-action/mosin_boltcycle.mp3',
            forward:  ''
        },
        g36: {
            backward: 'sounds/bolt-action/aug_boltpull.mp3',
            forward:  'sounds/bolt-action/aug_boltrelease.mp3'
        },
        rpd: {
            backward: 'sounds/bolt-action/m249_pump.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        mk14: {
            backward: 'sounds/bolt-action/m4a1_boltback.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        pkm: {
            backward: 'sounds/bolt-action/ak47_boltpull.mp3',
            forward:  ''
        },
        lynx: {
            backward: 'sounds/bolt-action/awp_boltback.mp3',
            forward:  'sounds/bolt-action/awp_boltforward.mp3'
        },
        mcx: {
            backward: 'sounds/bolt-action/m4a1_boltback.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        marlin1895: {
            backward: 'sounds/bolt-action/scout_cycle.mp3',
            forward:  ''
        },
        aa12: {
            backward: 'sounds/bolt-action/m4a1_boltback.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        ace32: {
            backward: 'sounds/bolt-action/ak47_boltpull.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        ak109: {
            backward: 'sounds/bolt-action/ak47_boltpull.mp3',
            forward:  ''
        },
        m200: {
            backward: 'sounds/bolt-action/awp_boltback.mp3',
            forward:  'sounds/bolt-action/awp_boltforward.mp3'
        },
        dp28: {
            backward: '',
            forward:  ''
        },
        g36c: {
            backward: 'sounds/bolt-action/aug_boltpull.mp3',
            forward:  'sounds/bolt-action/aug_boltrelease.mp3'
        },
        groza1: {
            backward: 'sounds/bolt-action/ak47_boltpull.mp3',
            forward:  ''
        },
        groza4: {
            backward: 'sounds/bolt-action/ak47_boltpull.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        hcar: {
            backward: 'sounds/bolt-action/ak47_boltpull.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        hk33: {
            backward: 'sounds/bolt-action/mp5_slideback.mp3',
            forward:  'sounds/bolt-action/mp5_slideforward.mp3'
        },
        honeybadger: {
            backward: 'sounds/bolt-action/m4a1_boltback.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        m14: {
            backward: 'sounds/bolt-action/m4a1_boltback.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        m60: {
            backward: 'sounds/bolt-action/m249_pump.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        mk47: {
            backward: 'sounds/bolt-action/m4a1_boltback.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        sl8: {
            backward: 'sounds/bolt-action/aug_boltpull.mp3',
            forward:  'sounds/bolt-action/aug_boltrelease.mp3'
        },
        trg42: {
            backward: 'sounds/bolt-action/awp_boltback.mp3',
            forward:  'sounds/bolt-action/awp_boltforward.mp3'
        },
        dsr1: {
            backward: 'sounds/bolt-action/awp_boltback.mp3',
            forward:  'sounds/bolt-action/awp_boltforward.mp3'
        },
        vector: {
            backward: 'sounds/bolt-action/ump45_boltback.mp3',
            forward:  'sounds/bolt-action/ump45_boltforward.mp3'
        },
        fnfal: {
            backward: 'sounds/bolt-action/m4a1_boltback.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        l34a1: {
            backward: 'sounds/bolt-action/mp5sd_slideback.mp3',
            forward:  'sounds/bolt-action/mp5sd_slideforward.mp3'
        },
        asval: {
            backward: 'sounds/bolt-action/ak47_boltpull.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        vss: {
            backward: 'sounds/bolt-action/svd_boltback.mp3',
            forward:  'sounds/bolt-action/svd_boltforward.mp3'
        },
        sr3m: {
            backward: 'sounds/bolt-action/ak47_boltpull.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        beryl: {
            backward: 'sounds/bolt-action/ak47_boltpull.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        },
        an94: {
            backward: 'sounds/bolt-action/ak47_boltpull.mp3',
            forward:  'sounds/bolt-action/m4a1_boltforward.mp3'
        }
    },

    // 4. Utility sounds
    utilities: {
        grenade_detonate: 'sounds/grenade_detonate.mp3',
        frag_pin:         'sounds/frag_pin.mp3',
        frag_throw:       'sounds/frag_throw.mp3',
        smoke_explode:    'sounds/smoke_explode.mp3',
        molotov_hit:      'sounds/molotov_hit.mp3',
        molotov_burning:  'sounds/molotov_burning.mp3',
        rpg_hit:          'sounds/rpg_hit.mp3',
        empty_mag:        'sounds/empty_mag.mp3'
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
    // scar-l.glb (procDuration 1.9s): mag out 0.20s, mag in 1.05s, bolt rack 1.56-1.80s
    scarl: {
        clip_out:  0.20,
        clip_in:   1.05,
        clip_hit:  1.25,
        bolt_back: 1.56,
        bolt_fwd:  1.80
    },
    // akm.glb (2.083s): mag out 0.12s, mag in 0.85s, bolt rack 1.58-2.00s
    akm: {
        clip_out:  0.12,
        clip_in:   0.88,
        bolt_back: 1.62,
        bolt_fwd:  1.96
    },
    // famas.glb (procDuration 1.95s): mag out 0.20s, mag in 1.05s, bolt rack 1.58-1.84s
    famas: {
        clip_out:  0.20,
        clip_in:   1.05,
        clip_hit:  1.25,
        bolt_back: 1.58,
        bolt_fwd:  1.84
    },
    // rpg.glb (procDuration 1.80s): seat warhead
    rpg: {
        clip_out:  0.15,
        clip_in:   0.95,
        clip_hit:  1.35
    },
    // mp5.glb (1.50s): mag out 0.10-0.50s, mag in 0.85-1.35s
    mp5: {
        clip_out:  0.10,
        clip_in:   0.88,
        bolt_back: 1.25,
        bolt_fwd:  1.42
    },
    // mp5k.glb (1.79s): mag out 0.04-0.50s, mag in 0.67-1.25s, slide pull 1.50-1.75s, slide release 1.75-1.79s
    mp5k: {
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
    // barrett.glb (3.667s): mag out 0.75-1.54s, mag in 1.70-1.88s, bolt rack 2.58-3.04s
    barrett: {
        clip_out:  0.78,
        clip_in:   1.85,
        clip_hit:  2.05,
        bolt_back: 2.58,
        bolt_fwd:  3.02
    },
    // deagle.glb (2.00s): mag out 0.12-0.50s, mag in 0.78-1.20s, slide rack 1.46-1.95s
    deagle: {
        clip_out:  0.14,
        clip_in:   0.85,
        bolt_back: 1.50,
        bolt_fwd:  1.88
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
    },
    aug: {
        clip_out:  0.16,
        clip_in:   0.95,
        clip_hit:  1.25,
        bolt_back: 1.60,
        bolt_fwd:  1.88
    },
    scarh: {
        clip_out:  0.20,
        clip_in:   1.05,
        clip_hit:  1.25,
        bolt_back: 1.56,
        bolt_fwd:  1.80
    },
    p90: {
        clip_out:  0.18,
        clip_in:   0.98,
        clip_hit:  1.25,
        bolt_back: 1.55,
        bolt_fwd:  1.80
    },
    ump45: {
        clip_out:  0.15,
        clip_in:   0.90,
        bolt_back: 1.35,
        bolt_fwd:  1.62
    },
    fiveseven: {
        clip_out:  0.15,
        clip_in:   0.85,
        bolt_back: 1.30,
        bolt_fwd:  1.55
    },
    m9: {
        clip_out:  0.15,
        clip_in:   0.85,
        bolt_back: 1.35
    },
    tec9: {
        clip_out:  0.15,
        clip_in:   0.80,
        bolt_back: 1.25,
        bolt_fwd:  1.48
    },
    skorpion: {
        clip_out:  0.15,
        clip_in:   0.80,
        bolt_back: 1.22,
        bolt_fwd:  1.45
    },
    m1911: {
        clip_out:  0.14,
        clip_in:   0.88,
        bolt_back: 1.48,
        bolt_fwd:  1.78
    },
    spas12: {
        bolt_back: 0.15,
        clip_in:   0.90,
        bolt_fwd:  1.90
    },
    bar: {
        clip_out:  0.22,
        clip_in:   1.15,
        clip_hit:  1.40,
        bolt_back: 1.75,
        bolt_fwd:  2.02
    },
    thompson: {
        clip_out:  0.18,
        clip_in:   0.95,
        bolt_back: 1.48,
        bolt_fwd:  1.80
    },
    g3: {
        clip_out:  0.15,
        clip_in:   0.92,
        clip_hit:  1.22,
        bolt_back: 1.55,
        bolt_fwd:  1.88
    },
    m16: {
        clip_out:  0.20,
        clip_in:   1.15,
        clip_hit:  1.58,
        bolt_back: 1.90,
        bolt_fwd:  2.15
    },
    mosin: {
        clip_out:  0.05,
        clip_in:   0.45
    },
    g36: {
        clip_out:  0.18,
        clip_in:   1.02,
        clip_hit:  1.32,
        bolt_back: 1.85,
        bolt_fwd:  2.18
    },
    rpd: {
        bolt_back:  0.42,
        cover_up:   0.85,
        box_out:    1.80,
        box_in:     2.75,
        chain:      3.35,
        cover_down: 4.10,
        bolt_fwd:   4.65
    },
    mk14: {
        clip_out:  0.16,
        clip_in:   0.95,
        clip_hit:  1.22,
        bolt_back: 1.55,
        bolt_fwd:  1.84
    },
    pkm: {
        cover_up:  0.50,
        clip_out:  1.45,
        clip_in:   3.75,
        clip_hit:  4.35,
        bolt_back: 5.05
    },
    lynx: {
        clip_out:  0.45,
        clip_in:   1.85,
        clip_hit:  2.25,
        bolt_back: 2.55,
        bolt_fwd:  3.05
    },
    mcx: {
        clip_out:  0.12,
        clip_in:   1.05,
        clip_hit:  1.32,
        bolt_back: 1.54,
        bolt_fwd:  1.82
    },
    marlin1895: {
        clip_out:  0.15,
        clip_in:   0.55,
        clip_hit:  0.92
    },
    aa12: {
        bolt_back: 1.15,
        clip_out:  2.35,
        clip_in:   3.65,
        clip_hit:  3.90,
        bolt_fwd:  4.65
    },
    ace32: {
        clip_out:  1.08,
        clip_in:   3.85,
        clip_hit:  4.05,
        bolt_back: 4.70,
        bolt_fwd:  5.08
    },
    ak109: {
        clip_out:  0.32,
        clip_in:   1.32,
        bolt_back: 2.02,
        bolt_fwd:  2.26
    },
    m200: {
        bolt_back: 1.15,
        clip_out:  2.45,
        clip_in:   3.75,
        clip_hit:  3.98,
        bolt_fwd:  4.55
    },
    dp28: {
        clip_out:  0.05
    },
    g36c: {
        clip_out:  0.78,
        clip_in:   2.68,
        clip_hit:  2.88,
        bolt_back: 3.30,
        bolt_fwd:  3.82
    },
    groza1: {
        clip_out:  0.48,
        clip_in:   1.15,
        bolt_back: 1.82,
        bolt_fwd:  2.18
    },
    groza4: {
        clip_out:  0.80,
        clip_in:   2.68,
        clip_hit:  2.86,
        bolt_back: 3.45,
        bolt_fwd:  3.85
    },
    hcar: {
        clip_out:  0.45,
        clip_in:   1.00,
        clip_hit:  1.15,
        bolt_back: 1.65,
        bolt_fwd:  1.95
    },
    hk33: {
        clip_out:  1.05,
        clip_in:   3.92,
        clip_hit:  4.10,
        bolt_back: 4.55,
        bolt_fwd:  5.25
    },
    honeybadger: {
        clip_out:  0.18,
        clip_in:   1.25,
        clip_hit:  1.40,
        bolt_back: 1.76,
        bolt_fwd:  1.98
    },
    m14: {
        clip_out:  0.55,
        clip_in:   1.38,
        clip_hit:  1.56,
        bolt_back: 2.14,
        bolt_fwd:  2.50
    },
    m60: {
        cover_up:   0.42,
        box_out:    1.15,
        box_in:     2.45,
        chain:      2.85,
        cover_down: 3.55,
        bolt_back:  4.02,
        bolt_fwd:   4.35
    },
    mk47: {
        clip_out:  1.50,
        clip_in:   3.40,
        clip_hit:  3.72,
        bolt_back: 4.78,
        bolt_fwd:  5.18
    },
    sl8: {
        clip_out:  0.92,
        clip_in:   1.58,
        clip_hit:  1.75,
        bolt_back: 2.75,
        bolt_fwd:  3.20
    },
    trg42: {
        clip_out:  0.55,
        clip_in:   1.38,
        clip_hit:  1.55,
        bolt_back: 2.29,
        bolt_fwd:  2.72
    },
    dsr1: {
        clip_out:  0.85,
        clip_in:   3.40,
        clip_hit:  4.02,
        bolt_back: 5.00,
        bolt_fwd:  5.85
    },
    vector: {
        clip_out:  0.92,
        clip_in:   1.58,
        clip_hit:  1.75,
        bolt_back: 2.64,
        bolt_fwd:  3.00
    },
    fnfal: {
        clip_out:  0.70,
        clip_in:   1.85,
        clip_hit:  2.15,
        bolt_back: 2.58,
        bolt_fwd:  3.10
    },
    l34a1: {
        clip_out:  0.70,
        clip_in:   1.85,
        clip_hit:  2.15,
        bolt_back: 2.55,
        bolt_fwd:  3.12
    },
    asval: {
        clip_out:  0.78,
        clip_in:   2.65,
        clip_hit:  2.90,
        bolt_back: 3.48,
        bolt_fwd:  3.92
    },
    vss: {
        clip_out:  0.78,
        clip_in:   2.65,
        clip_hit:  2.90,
        bolt_back: 3.48,
        bolt_fwd:  3.92
    },
    sr3m: {
        clip_out:  0.78,
        clip_in:   2.65,
        clip_hit:  2.90,
        bolt_back: 3.48,
        bolt_fwd:  3.92
    },
    beryl: {
        clip_out:  0.96,
        clip_in:   1.92,
        clip_hit:  2.05,
        bolt_back: 2.42,
        bolt_fwd:  2.95
    },
    an94: {
        clip_out:  0.80,
        clip_in:   2.50,
        clip_hit:  2.88,
        bolt_back: 3.48,
        bolt_fwd:  3.96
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

function playSound(src, baseVolume = 1.0, pitch = 1.0) {
    if (!src) return;
    try {
        const a = getAudio(src);
        if (!a) return;
        a.volume = Math.max(0, Math.min(1, baseVolume * getAudioMasterVolume() * getAudioSfxVolume()));
        if (pitch !== 1.0) {
            a.playbackRate = pitch;
            if ('preservesPitch' in a) a.preservesPitch = false;
            if ('webkitPreservesPitch' in a) a.webkitPreservesPitch = false;
            if ('mozPreservesPitch' in a) a.mozPreservesPitch = false;
        } else if (a.playbackRate !== 1.0) {
            a.playbackRate = 1.0;
        }
        a.play().catch(() => {});
    } catch (err) {}
}

function ensureSoundLoaded(src) {
    if (!src) return;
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
    // Caliber/Type: lpFreq (Hz), lpQ, hpFreq (Hz), decaySec (gate), volMult, pitch
    pistol:  { lpFreq: 960,  lpQ: 1.8, hpFreq: 160, decaySec: 0.13, volMult: 2.60, pitch: 1.12 },
    smg:     { lpFreq: 1040, lpQ: 1.9, hpFreq: 150, decaySec: 0.14, volMult: 2.72, pitch: 1.12 },
    rifle:   { lpFreq: 1220, lpQ: 2.1, hpFreq: 135, decaySec: 0.17, volMult: 2.88, pitch: 1.12 },
    lmg:     { lpFreq: 1190, lpQ: 2.0, hpFreq: 130, decaySec: 0.18, volMult: 2.88, pitch: 1.12 },
    sniper:  { lpFreq: 1340, lpQ: 2.3, hpFreq: 115, decaySec: 0.22, volMult: 3.12, pitch: 1.12 },
    shotgun: { lpFreq: 1260, lpQ: 2.1, hpFreq: 110, decaySec: 0.20, volMult: 3.12, pitch: 1.12 }
};

function getWeaponAcousticClass(weaponKey) {
    const w = resolveWeaponKey(weaponKey);
    if (w === 'g17' || w === 'glock' || w === 'fiveseven' || w === 'm9' || w === 'tec9' || w === 'skorpion' || w === 'deagle' || w === 'm1911') return 'pistol';
    if (w === 'mp5' || w === 'mp5k' || w === 'mp5sd' || w === 'uzi' || w === 'mac10' || w === 'p90' || w === 'ump45' || w === 'thompson' || w === 'vector' || w === 'l34a1') return 'smg';
    if (w === 'm4a1' || w === 'scarl' || w === 'scarh' || w === 'akm' || w === 'famas' || w === 'aug' || w === 'bar' || w === 'g3' || w === 'm16' || w === 'g36' || w === 'g36c' || w === 'mk14' || w === 'ace32' || w === 'ak109' || w === 'groza1' || w === 'groza4' || w === 'hcar' || w === 'hk33' || w === 'honeybadger' || w === 'm14' || w === 'mk47' || w === 'sl8' || w === 'fnfal' || w === 'asval' || w === 'vss' || w === 'sr3m' || w === 'beryl') return 'rifle';
    if (w === 'm249' || w === 'rpd' || w === 'pkm' || w === 'dp28' || w === 'm60') return 'lmg';
    if (w === 'AWP' || w === 'barrett' || w === 'svd' || w === 'mosin' || w === 'lynx' || w === 'marlin1895' || w === 'm200' || w === 'trg42' || w === 'dsr1' || w === 'revolver' || w === 'rpg') return 'sniper';
    if (w === 'toz34' || w === 'benellim4' || w === 'spas12' || w === 'aa12' || w === 'shotgun') return 'shotgun';
    return 'rifle';
}

function getBaseWeaponVolume(key) {
    const w = resolveWeaponKey(key);
    if (w === 'AWP' || w === 'barrett' || w === 'mosin' || w === 'lynx' || w === 'marlin1895' || w === 'm200' || w === 'trg42' || w === 'dsr1' || w === 'rpg' || w === 'toz34' || w === 'benellim4' || w === 'spas12' || w === 'aa12' || w === 'shotgun') return 0.88;
    if (w === 'g17' || w === 'glock' || w === 'fiveseven') return 0.74;
    if (w === 'svd' || w === 'revolver' || w === 'deagle' || w === 'akm' || w === 'scarh' || w === 'ump45' || w === 'bar' || w === 'g3' || w === 'fnfal' || w === 'mk14' || w === 'pkm' || w === 'dp28' || w === 'm60' || w === 'hcar' || w === 'm14' || w === 'mk47' || w === 'ace32' || w === 'ak109' || w === 'groza1' || w === 'beryl') return 0.84;
    if (w === 'm249' || w === 'rpd' || w === 'scarl' || w === 'famas' || w === 'aug' || w === 'g36' || w === 'g36c' || w === 'mcx' || w === 'hk33' || w === 'sl8') return 0.82;
    if (w === 'm9' || w === 'tec9' || w === 'skorpion' || w === 'm1911' || w === 'groza4' || w === 'honeybadger' || w === 'vector' || w === 'asval' || w === 'vss' || w === 'sr3m') return 0.78;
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
function playSuppressorTransient(now, targetOutput, scale = 1.0, pitch = 1.12) {
    if (!audioCtx) return;
    const v = scale * getAudioMasterVolume();
    if (v <= 0.001) return;

    // 1. Gas baffle hiss/puff (pressurized expanding gas escaping baffles)
    try {
        const noiseSrc = audioCtx.createBufferSource();
        noiseSrc.buffer = getSuppressorNoiseBuffer(audioCtx);
        if (noiseSrc.playbackRate) {
            noiseSrc.playbackRate.setValueAtTime(pitch, now);
            noiseSrc.playbackRate.value = pitch;
        }

        const bp = audioCtx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(950 * pitch, now);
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
        osc.frequency.setValueAtTime(1600 * pitch, now);
        osc.frequency.exponentialRampToValueAtTime(620 * pitch, now + 0.02);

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
    const effVol = Math.max(0, Math.min(1.5, baseVol * volMultiplier * getAudioSfxVolume()));

    if (isSuppressed) {
        const aClass = getWeaponAcousticClass(weaponKey);
        const prof = SUPPRESSOR_PROFILES[aClass] || SUPPRESSOR_PROFILES.rifle;
        const suppVol = effVol * prof.volMult;
        const suppPitch = prof.pitch || 1.12;

        if (source.playbackRate) {
            source.playbackRate.setValueAtTime(suppPitch, now);
            source.playbackRate.value = suppPitch;
        }

        // 1. High-pass filter: strip booming concussive sub-bass rumble
        const hp = audioCtx.createBiquadFilter();
        hp.type = 'highpass';
        hp.frequency.setValueAtTime(prof.hpFreq, now);
        hp.Q.setValueAtTime(0.7, now);

        // 2. Low-pass filter (Sound Mask): aggressive cutoff of explosive crack + resonance in baffles
        const lp = audioCtx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.setValueAtTime(prof.lpFreq * suppPitch, now);
        lp.Q.setValueAtTime(prof.lpQ, now);

        // 3. Sound Mask Envelope (Decay Gate): cut off the long 2s reverb tail of the raw audio file
        const env = audioCtx.createGain();
        env.gain.setValueAtTime(suppVol, now);
        env.gain.exponentialRampToValueAtTime(Math.max(0.0001, suppVol * 0.28), now + 0.045);
        env.gain.exponentialRampToValueAtTime(0.0001, now + (prof.decaySec / suppPitch));

        source.connect(hp);
        hp.connect(lp);
        lp.connect(env);
        env.connect(targetOutput);

        source.start(now);
        source.stop(now + (prof.decaySec / suppPitch) + 0.05);

        // 4. Layer synthetic gas puff and mechanical action click
        playSuppressorTransient(now, targetOutput, suppVol, suppPitch);
    } else {
        const gain = audioCtx.createGain();
        const jitterPitch = 0.975 + Math.random() * 0.05;
        const jitterVol = effVol * (0.96 + Math.random() * 0.08);
        if (source.playbackRate) {
            source.playbackRate.setValueAtTime(jitterPitch, now);
        }
        gain.gain.setValueAtTime(jitterVol, now);

        source.connect(gain);
        gain.connect(targetOutput);

        source.start(now);

        // Low-mag metallic tail cue for local player's last 15% of magazine
        try {
            if (pan === 0 && typeof window.ammoClip === 'number' && window.currentWeapon && window.currentWeapon.maxClip >= 8) {
                const ratio = window.ammoClip / window.currentWeapon.maxClip;
                if (ratio > 0 && ratio <= 0.15) {
                    const tailOsc = audioCtx.createOscillator();
                    const tailGain = audioCtx.createGain();
                    tailOsc.type = 'triangle';
                    tailOsc.frequency.setValueAtTime(2400, now + 0.012);
                    tailOsc.frequency.exponentialRampToValueAtTime(1100, now + 0.045);
                    tailGain.gain.setValueAtTime(0.06 * getAudioSfxVolume(), now + 0.012);
                    tailGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.048);
                    tailOsc.connect(tailGain);
                    tailGain.connect(targetOutput);
                    tailOsc.start(now + 0.012);
                    tailOsc.stop(now + 0.052);
                }
            }
        } catch (e) {}
    }
    return true;
}

/* --- 1. SHOOT --- */
function playGunshotSound(type = 'm4a1', isSuppressedOverride, pan = 0, volMultiplier = 1.0) {
    initAudioContext();
    const key = resolveWeaponKey(type || (typeof currentWeaponKey !== 'undefined' ? currentWeaponKey : 'm4a1'));
    const isSuppressed = (isSuppressedOverride !== undefined)
        ? !!isSuppressedOverride
        : (key === 'mp5sd' || key === 'groza4' || key === 'honeybadger' || key === 'asval' || key === 'vss' || key === 'sr3m' || (typeof currentLoadout !== 'undefined' && currentLoadout && currentLoadout.muzzle === 'suppressor'));

    let src = null;
    if (isSuppressed && (key === 'mp5' || key === 'mp5k' || key === 'mp5sd')) {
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
    let vol = baseVol * volMultiplier * getAudioSfxVolume();
    let pitch = 1.0;
    if (isSuppressed) {
        const aClass = getWeaponAcousticClass(key);
        const prof = SUPPRESSOR_PROFILES[aClass] || SUPPRESSOR_PROFILES.rifle;
        pitch = prof.pitch || 1.12;
        vol = ((key === 'mp5' || key === 'mp5k' || key === 'mp5sd') ? vol * 0.72 : vol * 0.38) * 4;
        if (audioCtx && audioCtx.state !== 'closed') {
            const master = masterGain || audioCtx.destination;
            playSuppressorTransient(audioCtx.currentTime, master, vol, pitch);
        }
    }
    playSound(src, vol, pitch);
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

function playReloadSound(weaponKey, reloadMs = 2500, baseReloadMs = null) {
    cancelReloadSounds();
    const w = resolveWeaponKey(weaponKey);
    const t = RELOAD_SOUND_TIMINGS[w] || RELOAD_SOUND_TIMINGS.m4a1;
    const anim = typeof weaponAnim !== 'undefined' ? weaponAnim : null;

    const animSpeed = (anim && ((anim.mixer && anim.mixer.timeScale) || anim.reloadSpeed || anim.timeScale)) || null;
    const speed = animSpeed || 1.0;
    const ratio = (typeof baseReloadMs === 'number' && baseReloadMs > 0 && typeof reloadMs === 'number' && reloadMs > 0)
        ? (reloadMs / baseReloadMs)
        : (1.0 / speed);
    const toMs = (sec) => Math.max(0, Math.round(sec * ratio * 1000));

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
let _lastHitSfxAt = 0;
let _lastHeadSfxAt = 0;
let _lastKillSfxAt = 0;

function playHitmarkerSound() {
    try {
        const tNow = performance.now();
        if (tNow - _lastHitSfxAt < 20) return;
        _lastHitSfxAt = tNow;
        initAudioContext(); if (!audioCtx) return;
        const sfx = getAudioSfxVolume();
        if (sfx <= 0.001) return;
        const osc = audioCtx.createOscillator(), gain = audioCtx.createGain(), now = audioCtx.currentTime;
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1080, now);
        osc.frequency.exponentialRampToValueAtTime(640, now + 0.045);
        gain.gain.setValueAtTime(0.22 * sfx, now); gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
        osc.connect(gain); gain.connect(masterGain || audioCtx.destination);
        osc.start(now); osc.stop(now + 0.07);
    } catch (err) {}
}

function playHeadshotSound() {
    try {
        const tNow = performance.now();
        if (tNow - _lastHeadSfxAt < 20) return;
        _lastHeadSfxAt = tNow;
        initAudioContext(); if (!audioCtx) return;
        const sfx = getAudioSfxVolume();
        if (sfx <= 0.001) return;
        const now = audioCtx.currentTime;
        const o1 = audioCtx.createOscillator(), g1 = audioCtx.createGain();
        o1.type = 'sine'; o1.frequency.setValueAtTime(2600, now);
        o1.frequency.exponentialRampToValueAtTime(1850, now + 0.14);
        g1.gain.setValueAtTime(0.45 * sfx, now); g1.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        o1.connect(g1); g1.connect(masterGain || audioCtx.destination);
        o1.start(now); o1.stop(now + 0.16);
        // Crisp metallic dink transient
        const o2 = audioCtx.createOscillator(), g2 = audioCtx.createGain();
        o2.type = 'triangle'; o2.frequency.setValueAtTime(4200, now);
        o2.frequency.exponentialRampToValueAtTime(2900, now + 0.045);
        g2.gain.setValueAtTime(0.25 * sfx, now); g2.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
        o2.connect(g2); g2.connect(masterGain || audioCtx.destination);
        o2.start(now); o2.stop(now + 0.055);
    } catch (err) {}
}

function playKillConfirmSound(isHeadshot = false) {
    try {
        const tNow = performance.now();
        if (tNow - _lastKillSfxAt < 40) return;
        _lastKillSfxAt = tNow;
        initAudioContext(); if (!audioCtx) return;
        const sfx = getAudioSfxVolume();
        if (sfx <= 0.001) return;
        const now = audioCtx.currentTime;
        // Low punch
        const thump = audioCtx.createOscillator(), tg = audioCtx.createGain();
        thump.type = 'sine';
        thump.frequency.setValueAtTime(175, now);
        thump.frequency.exponentialRampToValueAtTime(58, now + 0.11);
        tg.gain.setValueAtTime(0.28 * sfx, now);
        tg.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        thump.connect(tg); tg.connect(masterGain || audioCtx.destination);
        thump.start(now); thump.stop(now + 0.13);
        // Crisp two-step confirm chime
        const chime = audioCtx.createOscillator(), cg = audioCtx.createGain();
        chime.type = 'sine';
        chime.frequency.setValueAtTime(isHeadshot ? 1560 : 1240, now);
        chime.frequency.setValueAtTime(isHeadshot ? 2080 : 1660, now + 0.045);
        cg.gain.setValueAtTime(0.20 * sfx, now);
        cg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        chime.connect(cg); cg.connect(masterGain || audioCtx.destination);
        chime.start(now); chime.stop(now + 0.17);
    } catch (err) {}
}
if (typeof window !== 'undefined') window.playKillConfirmSound = playKillConfirmSound;

/* --- Utility sounds helper functions --- */
function playUtilitySound(kind, vol = 0.88) {
    const src = SOUNDS.utilities && SOUNDS.utilities[kind];
    if (!src) return false;
    initAudioContext();
    playSound(src, vol);
    return true;
}

function playUtilityDetonateSound(kind, pos) {
    const src = SOUNDS.utilities && SOUNDS.utilities[kind];
    if (!src) return;
    let vol = 0.95;
    if (pos && typeof camera !== 'undefined' && camera && camera.position) {
        const d = camera.position.distanceTo(pos);
        vol = Math.max(0.15, Math.min(1.0, 1.0 - (d / 65)));
    }
    playSound(src, vol);
}

let _molotovLoopAudio = null;
function syncMolotovBurningAudio(hasFires) {
    if (hasFires) {
        if (!_molotovLoopAudio && SOUNDS.utilities && SOUNDS.utilities.molotov_burning) {
            _molotovLoopAudio = new Audio(SOUNDS.utilities.molotov_burning);
            _molotovLoopAudio.loop = true;
        }
        if (_molotovLoopAudio) {
            _molotovLoopAudio.volume = Math.max(0, Math.min(1, 0.75 * getAudioMasterVolume()));
            if (_molotovLoopAudio.paused) {
                _molotovLoopAudio.play().catch(() => {});
            }
        }
    } else {
        if (_molotovLoopAudio && !_molotovLoopAudio.paused) {
            _molotovLoopAudio.pause();
            _molotovLoopAudio.currentTime = 0;
        }
    }
}

function playDoorSound(isIron = false, isOpen = true) {
    if (!audioCtx && typeof initAudioContext === 'function') initAudioContext();
    if (!audioCtx) return;
    const sfx = getAudioSfxVolume();
    if (sfx <= 0.001) return;
    try {
        const now = audioCtx.currentTime;
        const out = masterGain || audioCtx.destination;
        if (isIron) {
            const osc = audioCtx.createOscillator();
            const oscGain = audioCtx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(isOpen ? 650 : 500, now);
            osc.frequency.exponentialRampToValueAtTime(isOpen ? 1200 : 350, now + 0.12);
            oscGain.gain.setValueAtTime(0.35 * sfx, now);
            oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
            osc.connect(oscGain);
            oscGain.connect(out);
            osc.start(now);
            osc.stop(now + 0.16);

            const osc2 = audioCtx.createOscillator();
            const osc2Gain = audioCtx.createGain();
            osc2.type = 'square';
            osc2.frequency.setValueAtTime(isOpen ? 1400 : 900, now);
            osc2.frequency.exponentialRampToValueAtTime(isOpen ? 800 : 400, now + 0.1);
            osc2Gain.gain.setValueAtTime(0.2 * sfx, now);
            osc2Gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
            osc2.connect(osc2Gain);
            osc2Gain.connect(out);
            osc2.start(now);
            osc2.stop(now + 0.13);
        } else {
            const osc = audioCtx.createOscillator();
            const gain = audioCtx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(isOpen ? 190 : 150, now);
            osc.frequency.exponentialRampToValueAtTime(isOpen ? 100 : 75, now + 0.13);
            gain.gain.setValueAtTime(0.4 * sfx, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
            osc.connect(gain);
            gain.connect(out);
            osc.start(now);
            osc.stop(now + 0.15);

            const osc2 = audioCtx.createOscillator();
            const gain2 = audioCtx.createGain();
            osc2.type = 'triangle';
            osc2.frequency.setValueAtTime(isOpen ? 360 : 270, now);
            osc2.frequency.exponentialRampToValueAtTime(110, now + 0.05);
            gain2.gain.setValueAtTime(0.3 * sfx, now);
            gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
            osc2.connect(gain2);
            gain2.connect(out);
            osc2.start(now);
            osc2.stop(now + 0.07);
        }
    } catch (e) { }
}
if (typeof window !== 'undefined') {
    window.playDoorSound = playDoorSound;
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
    if (SOUNDS.utilities) {
        Object.values(SOUNDS.utilities).forEach(addPath);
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
