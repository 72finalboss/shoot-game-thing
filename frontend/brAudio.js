/* ============================================================================
   BR AUDIO — synthesized WebAudio sound design for the Battle Royale mode.
   Owner: presentation teammate. Classic script, loaded after brBots.js and
   before battleRoyale.js. No asset files: every sound is synthesized live.

   Public API (window.BRAudio):
     init()                — create/resume the shared AudioContext (user gesture)
     play(name, opts)      — fire a one-shot or start a loop; opts = {pos, volume,
                             rate, loop, stop}. Returns a handle or null.
     stop(name)            — fade/stop a loop (or one-shot) by name; stop() = all
     update(br, dt)         — per-frame: listener panning + loop gain shaping
     setVolume(v)          — manual master override 0..1
     setEnabled(b)         — global mute/unmute
     getState()             — {ready, playing:[names], enabled, volume}

   Every entry point is exception-safe: if the AudioContext is missing, blocked
   by autoplay policy, or the page has no audio device, calls simply no-op.
   The module owns ONE AudioContext and a small master chain; individual voices
   are disconnected and their nodes stopped as soon as they finish.
   ============================================================================ */
(function () {
    'use strict';

    var VERSION = '1.0.0';

    var LOOP_NAMES = {
        plane_loop: true,
        wind_loop: true,
        chute_loop: true,
        zone_hum: true
    };

    var SOUND_NAMES = [
        'plane_loop', 'wind_loop', 'chute_open', 'chute_loop', 'land',
        'zone_warning', 'zone_close', 'zone_hum', 'airdrop_plane', 'airdrop_land',
        'crate_open', 'pickup', 'med_use', 'boost_use', 'heal_done',
        'kill', 'death', 'victory', 'ui_click', 'ui_deny', 'armor_break'
    ];

    /* ------------------------------------------------------------------------
       Module state
       ------------------------------------------------------------------------ */
    var ctx = null;
    var master = null;          // master gain -> limiter -> destination
    var limiter = null;
    var ready = false;
    var enabled = true;
    var volumeOverride = null;  // setVolume() wins over gameSettings.volume
    var resolvedVolume = 1;
    var noiseBuffer = null;
    var active = {};            // name -> record (loops + in-flight one-shots)
    var resumeHooked = false;
    var updateClock = 0;

    /* ------------------------------------------------------------------------
       Small helpers
       ------------------------------------------------------------------------ */
    function clamp(v, lo, hi) {
        v = +v;
        if (!isFinite(v)) return lo;
        return v < lo ? lo : (v > hi ? hi : v);
    }

    function clamp01(v) { return clamp(v, 0, 1); }

    // gameSettings lives in game.js's global lexical scope (classic script).
    // typeof on a TDZ binding throws, so always guard inside try/catch.
    function gameVolume() {
        try {
            if (typeof gameSettings !== 'undefined' && gameSettings &&
                typeof gameSettings.volume === 'number') {
                return clamp01(gameSettings.volume);
            }
        } catch (e) { /* not loaded / TDZ */ }
        return 1;
    }

    function currentVolume() {
        return volumeOverride === null ? gameVolume() : volumeOverride;
    }

    function nowOffset(sec) {
        return ctx.currentTime + (sec || 0);
    }

    function isAudioUsable() {
        return !!(ready && ctx && master && enabled);
    }

    function safe(fn, fallback) {
        try { return fn(); } catch (e) { return fallback; }
    }

    /* ------------------------------------------------------------------------
       Master chain / context lifecycle
       ------------------------------------------------------------------------ */
    function buildNoiseBuffer() {
        safe(function () {
            var seconds = 2;
            var len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
            var buf = ctx.createBuffer(1, len, ctx.sampleRate);
            var data = buf.getChannelData(0);
            var last = 0;
            for (var i = 0; i < len; i++) {
                var white = Math.random() * 2 - 1;
                // Slight pink/brown tilt reads warmer than raw white noise.
                last = (last + 0.02 * white) / 1.02;
                data[i] = white * 0.75 + last * 2.4;
            }
            noiseBuffer = buf;
        });
    }

    function applyMasterVolume() {
        if (!ctx || !master) return;
        var target = enabled ? clamp01(resolvedVolume) * 0.85 : 0.0001;
        resolvedVolume = currentVolume();
        target = enabled ? clamp01(resolvedVolume) * 0.85 : 0.0001;
        safe(function () {
            master.gain.cancelScheduledValues(ctx.currentTime);
            master.gain.setTargetAtTime(target, ctx.currentTime, 0.03);
        });
    }

    function resumeContext() {
        if (!ctx) return;
        if (ctx.state === 'suspended') {
            safe(function () {
                var p = ctx.resume();
                if (p && typeof p.catch === 'function') p.catch(function () {});
            });
        }
    }

    function installResumeHooks() {
        if (resumeHooked) return;
        resumeHooked = true;
        var resume = function () { resumeContext(); };
        safe(function () {
            window.addEventListener('pointerdown', resume, { passive: true });
            window.addEventListener('keydown', resume, { passive: true });
            document.addEventListener('visibilitychange', resume);
        });
    }

    function init() {
        if (ready && ctx) {
            resumeContext();
            return ctx;
        }
        try {
            var AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return null;
            ctx = new AC();
            master = ctx.createGain();
            master.gain.value = 0.0001;
            try {
                limiter = ctx.createDynamicsCompressor();
                limiter.threshold.value = -14;
                limiter.knee.value = 18;
                limiter.ratio.value = 10;
                limiter.attack.value = 0.003;
                limiter.release.value = 0.22;
                master.connect(limiter);
                limiter.connect(ctx.destination);
            } catch (e) {
                master.connect(ctx.destination);
                limiter = null;
            }
            buildNoiseBuffer();
            ready = true;
            resolvedVolume = currentVolume();
            applyMasterVolume();
            installResumeHooks();
            resumeContext();
            return ctx;
        } catch (e) {
            ready = false;
            ctx = null;
            master = null;
            return null;
        }
    }

    /* ------------------------------------------------------------------------
       Voice construction primitives
       ------------------------------------------------------------------------ */
    function makePanner() {
        if (!ctx) return null;
        return safe(function () {
            if (typeof ctx.createStereoPanner === 'function') {
                var p = ctx.createStereoPanner();
                p.pan.value = 0;
                return p;
            }
            return null;
        }, null);
    }

    // Turn opts.pos ({x,y,z} or THREE.Vector3) into {pan, gain} relative to the
    // live first-person camera. Uses camera right basis; fallback centre/mono.
    function spatialise(pos) {
        var out = { pan: 0, gain: 1, distance: 0 };
        if (!pos) return out;
        var px = typeof pos.x === 'number' ? pos.x : null;
        var py = typeof pos.y === 'number' ? pos.y : 0;
        var pz = typeof pos.z === 'number' ? pos.z : null;
        if (px === null || pz === null) return out;
        try {
            var cam = window.camera;
            if (!cam || !cam.matrixWorld) return out;
            var m = cam.matrixWorld.elements;
            if (!m) return out;
            var cx = m[12], cy = m[13], cz = m[14];
            var dx = px - cx, dy = py - cy, dz = pz - cz;
            var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
            out.distance = dist;
            if (dist < 1.2) return out;
            // Camera right axis = matrixWorld column 0.
            var rx = m[0], ry = m[1], rz = m[2];
            var horiz = Math.sqrt(dx * dx + dz * dz) || 1;
            out.pan = clamp((dx * rx + dy * ry + dz * rz) / horiz, -1, 1);
            // Very gentle distance roll-off so airdrops still read at 100m+.
            out.gain = clamp(1 / (1 + dist * 0.012), 0.28, 1);
        } catch (e) { /* keep centre/mono */ }
        return out;
    }

    function newVoice(opts, loop) {
        var rec = {
            name: null,
            loop: !!loop,
            out: null,
            pan: null,
            sources: [],
            nodes: [],
            timer: null,
            dead: false,
            baseGain: 1,
            t0: nowOffset(0.005)
        };
        rec.out = ctx.createGain();
        rec.out.gain.value = loop ? 0.0001 : 1;
        rec.pan = makePanner();
        var spatial = spatialise(opts && opts.pos);
        var userVol = clamp01(opts && typeof opts.volume === 'number' ? opts.volume : 1);
        rec.baseGain = clamp01(spatial.gain * userVol);
        if (rec.pan) {
            rec.pan.pan.value = spatial.pan;
            rec.out.connect(rec.pan);
            rec.pan.connect(master);
            rec.nodes.push(rec.out, rec.pan);
        } else {
            rec.out.connect(master);
            rec.nodes.push(rec.out);
        }
        if (rec.loop) {
            rec.out.gain.setValueAtTime(0.0001, rec.t0);
            rec.out.gain.linearRampToValueAtTime(Math.max(0.0002, rec.baseGain), rec.t0 + 0.45);
        } else {
            rec.out.gain.value = rec.baseGain;
        }
        return rec;
    }

    function osc(rec, type, freq, t0, dur, peak, extra) {
        extra = extra || {};
        var o = ctx.createOscillator();
        var g = ctx.createGain();
        o.type = type || 'sine';
        var f0 = Math.max(16, freq);
        if (extra.freqEnd) {
            o.frequency.setValueAtTime(f0, t0);
            o.frequency.exponentialRampToValueAtTime(Math.max(16, extra.freqEnd), t0 + dur * 0.92);
        } else {
            o.frequency.setValueAtTime(f0, t0);
        }
        if (extra.detune) o.detune.value = extra.detune;
        var attack = extra.attack === undefined ? 0.006 : extra.attack;
        var release = extra.release === undefined ? Math.max(0.02, dur * 0.9) : extra.release;
        var p = Math.max(0.0001, peak);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(p, t0 + Math.min(attack, dur * 0.5));
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(0.03, attack + release));
        o.connect(g);
        g.connect(rec.out);
        o.start(t0);
        o.stop(t0 + dur + 0.05);
        rec.sources.push(o);
        rec.nodes.push(g);
        return o;
    }

    function noise(rec, dur, peak, filterType, freq, q, t0, rate) {
        if (!noiseBuffer) return null;
        var src = ctx.createBufferSource();
        src.buffer = noiseBuffer;
        src.loop = true;
        src.playbackRate.value = rate || 1;
        var g = ctx.createGain();
        var p = Math.max(0.0001, peak);
        g.gain.setValueAtTime(0.0001, t0);
        g.gain.linearRampToValueAtTime(p, t0 + Math.min(0.02, dur * 0.3));
        g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        var node = src;
        if (filterType) {
            var f = ctx.createBiquadFilter();
            f.type = filterType;
            f.frequency.value = freq || 1000;
            f.Q.value = q || 0.7;
            src.connect(f);
            node = f;
            rec.nodes.push(f);
        }
        node.connect(g);
        g.connect(rec.out);
        src.start(t0);
        src.stop(t0 + dur + 0.03);
        rec.sources.push(src);
        rec.nodes.push(g);
        return src;
    }

    function filterNode(rec, type, freq, q) {
        var f = ctx.createBiquadFilter();
        f.type = type;
        f.frequency.value = freq;
        f.Q.value = q === undefined ? 0.7 : q;
        rec.nodes.push(f);
        return f;
    }

    function lfo(rec, freq, depth, targetParam, t0) {
        var o = ctx.createOscillator();
        var g = ctx.createGain();
        o.type = 'sine';
        o.frequency.value = freq;
        g.gain.value = depth;
        o.connect(g);
        g.connect(targetParam);
        o.start(t0);
        rec.sources.push(o);
        rec.nodes.push(g);
        return o;
    }

    /* ------------------------------------------------------------------------
       Sound design
       ------------------------------------------------------------------------ */
    var BUILDERS = {

        /* --- loops ------------------------------------------------------- */
        plane_loop: function (opts) {
            var rec = newVoice(opts, true);
            var t = rec.t0;
            // Rumble bed: filtered noise...
            var bed = ctx.createBufferSource();
            bed.buffer = noiseBuffer;
            bed.loop = true;
            bed.playbackRate.value = 0.45;
            var bedFilter = filterNode(rec, 'lowpass', 380, 0.8);
            var bedGain = ctx.createGain();
            bedGain.gain.value = 0.10;
            bed.connect(bedFilter); bedFilter.connect(bedGain); bedGain.connect(rec.out);
            lfo(rec, 0.12, 90, bedFilter.frequency, t);
            bed.start(t);
            rec.sources.push(bed); rec.nodes.push(bedGain);

            // Twin detuned engines.
            var eFilter = filterNode(rec, 'lowpass', 210, 1.1);
            var eGain = ctx.createGain();
            eGain.gain.value = 0.055;
            eFilter.connect(eGain); eGain.connect(rec.out);
            var e1 = ctx.createOscillator(); e1.type = 'sawtooth'; e1.frequency.value = 55;
            var e2 = ctx.createOscillator(); e2.type = 'sawtooth'; e2.frequency.value = 55.8;
            e1.connect(eFilter); e2.connect(eFilter);
            e1.start(t); e2.start(t);
            rec.sources.push(e1, e2); rec.nodes.push(eFilter, eGain);
            rec.baseGain *= 0.9;
            return rec;
        },

        wind_loop: function (opts) {
            var rec = newVoice(opts, true);
            var t = rec.t0;
            var w = ctx.createBufferSource();
            w.buffer = noiseBuffer;
            w.loop = true;
            w.playbackRate.value = 0.9;
            var bp = filterNode(rec, 'bandpass', 720, 0.55);
            var hp = filterNode(rec, 'highpass', 260, 0.5);
            var g = ctx.createGain();
            g.gain.value = 0.14;
            w.connect(bp); bp.connect(hp); hp.connect(g); g.connect(rec.out);
            lfo(rec, 0.3, 140, bp.frequency, t);
            w.start(t);
            rec.sources.push(w); rec.nodes.push(g);
            return rec;
        },

        chute_loop: function (opts) {
            var rec = newVoice(opts, true);
            var t = rec.t0;
            var w = ctx.createBufferSource();
            w.buffer = noiseBuffer;
            w.loop = true;
            w.playbackRate.value = 0.55;
            var lp = filterNode(rec, 'lowpass', 520, 0.6);
            var g = ctx.createGain();
            g.gain.value = 0.13;
            w.connect(lp); lp.connect(g); g.connect(rec.out);
            lfo(rec, 3.6, 0.012, g.gain, t);
            w.start(t);
            rec.sources.push(w); rec.nodes.push(g);
            rec.baseGain *= 1.0;
            return rec;
        },

        zone_hum: function (opts) {
            var rec = newVoice(opts, true);
            var t = rec.t0;
            var lp = filterNode(rec, 'lowpass', 240, 1.4);
            var g = ctx.createGain();
            g.gain.value = 0.05;
            lp.connect(g); g.connect(rec.out);
            var s1 = ctx.createOscillator(); s1.type = 'sawtooth'; s1.frequency.value = 55;
            var s2 = ctx.createOscillator(); s2.type = 'sine'; s2.frequency.value = 110.5;
            var g2 = ctx.createGain(); g2.gain.value = 0.28;
            s1.connect(lp);
            s2.connect(g2); g2.connect(lp);
            s1.start(t); s2.start(t);
            lfo(rec, 0.22, 0.018, g.gain, t);
            rec.sources.push(s1, s2); rec.nodes.push(g, g2);
            rec.baseGain *= 0.85;
            return rec;
        },

        /* --- drop / landing ---------------------------------------------- */
        chute_open: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            // Fabric snap + air whoosh sweeping up and away.
            noise(rec, 0.72, 0.34, 'bandpass', 420, 0.7, t);
            var sweep = ctx.createBufferSource();
            sweep.buffer = noiseBuffer;
            sweep.loop = true;
            sweep.playbackRate.value = 1.1;
            var bp = filterNode(rec, 'bandpass', 300, 0.9);
            bp.frequency.setValueAtTime(300, t);
            bp.frequency.exponentialRampToValueAtTime(3200, t + 0.55);
            var sg = ctx.createGain();
            sg.gain.setValueAtTime(0.0001, t);
            sg.gain.linearRampToValueAtTime(0.20, t + 0.08);
            sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.7);
            sweep.connect(bp); bp.connect(sg); sg.connect(rec.out);
            sweep.start(t); sweep.stop(t + 0.75);
            rec.sources.push(sweep); rec.nodes.push(sg);
            osc(rec, 'sine', 92, t, 0.28, 0.16, { freqEnd: 58, attack: 0.01 });
            return rec;
        },

        land: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            noise(rec, 0.32, 0.30, 'lowpass', 520, 0.8, t);
            osc(rec, 'sine', 74, t, 0.34, 0.24, { freqEnd: 36, attack: 0.008 });
            osc(rec, 'triangle', 150, t, 0.12, 0.06, { freqEnd: 90 });
            return rec;
        },

        /* --- zone -------------------------------------------------------- */
        zone_warning: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            [0, 0.34, 0.68].forEach(function (d, i) {
                osc(rec, 'sine', 640 + i * 120, t + d, 0.20, 0.10, { attack: 0.01 });
                osc(rec, 'triangle', 320 + i * 60, t + d, 0.18, 0.04, { attack: 0.01 });
            });
            osc(rec, 'sawtooth', 82, t, 1.2, 0.04, { freqEnd: 70, attack: 0.2 });
            return rec;
        },

        zone_close: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            var w = ctx.createBufferSource();
            w.buffer = noiseBuffer;
            w.loop = true;
            w.playbackRate.value = 0.8;
            var bp = filterNode(rec, 'bandpass', 1500, 1.2);
            bp.frequency.setValueAtTime(1500, t);
            bp.frequency.exponentialRampToValueAtTime(110, t + 1.5);
            var g = ctx.createGain();
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(0.20, t + 0.16);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 1.7);
            w.connect(bp); bp.connect(g); g.connect(rec.out);
            w.start(t); w.stop(t + 1.8);
            rec.sources.push(w); rec.nodes.push(g);
            osc(rec, 'sawtooth', 128, t, 1.5, 0.075, { freqEnd: 46, attack: 0.12 });
            return rec;
        },

        /* --- airdrop ----------------------------------------------------- */
        airdrop_plane: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            var dur = 4.2;
            var lp = filterNode(rec, 'lowpass', 330, 0.9);
            var g = ctx.createGain();
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(0.085, t + 0.9);
            g.gain.setValueAtTime(0.085, t + dur - 1.0);
            g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
            lp.connect(g); g.connect(rec.out);
            var o1 = ctx.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 58;
            var o2 = ctx.createOscillator(); o2.type = 'sawtooth'; o2.frequency.value = 61.5;
            o1.connect(lp); o2.connect(lp);
            o1.start(t); o1.stop(t + dur + 0.05);
            o2.start(t); o2.stop(t + dur + 0.05);
            rec.sources.push(o1, o2); rec.nodes.push(g);
            var w = ctx.createBufferSource();
            w.buffer = noiseBuffer; w.loop = true; w.playbackRate.value = 0.6;
            var wg = ctx.createGain(); wg.gain.value = 0.035;
            var wlp = filterNode(rec, 'lowpass', 480, 0.7);
            w.connect(wlp); wlp.connect(wg); wg.connect(rec.out);
            w.start(t); w.stop(t + dur + 0.05);
            rec.sources.push(w); rec.nodes.push(wg);
            if (rec.pan) {
                safe(function () {
                    rec.pan.pan.setValueAtTime(-0.85, t);
                    rec.pan.pan.linearRampToValueAtTime(0.85, t + dur);
                });
            }
            return rec;
        },

        airdrop_land: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            noise(rec, 0.5, 0.22, 'lowpass', 340, 0.8, t);
            osc(rec, 'sine', 62, t, 0.55, 0.20, { freqEnd: 34, attack: 0.01 });
            osc(rec, 'triangle', 240, t + 0.02, 0.5, 0.05, { freqEnd: 180, attack: 0.01 });
            osc(rec, 'triangle', 480, t + 0.03, 0.35, 0.03, { freqEnd: 420, attack: 0.01 });
            return rec;
        },

        /* --- loot / healing --------------------------------------------- */
        crate_open: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            // Wooden creak then a soft latch pop.
            var creak = ctx.createBufferSource();
            creak.buffer = noiseBuffer; creak.loop = true; creak.playbackRate.value = 0.5;
            var bp = filterNode(rec, 'bandpass', 520, 4.0);
            bp.frequency.setValueAtTime(420, t);
            bp.frequency.exponentialRampToValueAtTime(900, t + 0.35);
            var g = ctx.createGain();
            g.gain.setValueAtTime(0.0001, t);
            g.gain.linearRampToValueAtTime(0.16, t + 0.05);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
            creak.connect(bp); bp.connect(g); g.connect(rec.out);
            creak.start(t); creak.stop(t + 0.45);
            rec.sources.push(creak); rec.nodes.push(g);
            noise(rec, 0.09, 0.16, 'bandpass', 1500, 1.2, t + 0.34);
            osc(rec, 'sine', 180, t + 0.34, 0.16, 0.06, { attack: 0.005 });
            return rec;
        },

        pickup: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            osc(rec, 'sine', 1180, t, 0.10, 0.10, { attack: 0.004, release: 0.09 });
            osc(rec, 'sine', 1560, t + 0.035, 0.12, 0.08, { attack: 0.004, release: 0.10 });
            noise(rec, 0.05, 0.05, 'highpass', 3000, 0.7, t);
            return rec;
        },

        med_use: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            noise(rec, 0.55, 0.055, 'highpass', 1900, 0.6, t);
            noise(rec, 0.3, 0.04, 'bandpass', 700, 0.9, t + 0.25);
            osc(rec, 'sine', 320, t + 0.12, 0.12, 0.045, { attack: 0.01 });
            osc(rec, 'sine', 320, t + 0.45, 0.12, 0.045, { attack: 0.01 });
            return rec;
        },

        boost_use: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            [440, 554.37, 659.25].forEach(function (f, i) {
                osc(rec, 'triangle', f, t + i * 0.11, 0.28, 0.075, { attack: 0.01, release: 0.24 });
            });
            noise(rec, 0.25, 0.03, 'highpass', 2200, 0.7, t + 0.05);
            return rec;
        },

        heal_done: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            osc(rec, 'sine', 880, t, 0.35, 0.09, { attack: 0.008, release: 0.3 });
            osc(rec, 'sine', 1318.5, t + 0.09, 0.4, 0.075, { attack: 0.008, release: 0.34 });
            osc(rec, 'triangle', 1760, t + 0.18, 0.22, 0.025, { attack: 0.01, release: 0.18 });
            return rec;
        },

        /* --- combat ------------------------------------------------------ */
        kill: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            noise(rec, 0.14, 0.16, 'lowpass', 1600, 0.8, t);
            osc(rec, 'sine', 150, t, 0.24, 0.22, { freqEnd: 62, attack: 0.005 });
            osc(rec, 'triangle', 1180, t + 0.01, 0.20, 0.055, { freqEnd: 900, attack: 0.004 });
            osc(rec, 'sine', 1760, t + 0.03, 0.14, 0.03, { attack: 0.004 });
            return rec;
        },

        death: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            osc(rec, 'sawtooth', 190, t, 1.8, 0.10, { freqEnd: 48, attack: 0.03 });
            var lp = filterNode(rec, 'lowpass', 500, 1.2);
            // low-passed noise sigh
            var w = ctx.createBufferSource();
            w.buffer = noiseBuffer; w.loop = true; w.playbackRate.value = 0.5;
            var wg = ctx.createGain();
            wg.gain.setValueAtTime(0.0001, t);
            wg.gain.linearRampToValueAtTime(0.10, t + 0.2);
            wg.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
            w.connect(lp); lp.connect(wg); wg.connect(rec.out);
            w.start(t); w.stop(t + 1.7);
            rec.sources.push(w); rec.nodes.push(wg);
            osc(rec, 'sine', 110, t, 1.4, 0.07, { freqEnd: 40, attack: 0.02 });
            return rec;
        },

        victory: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            var notes = [523.25, 659.25, 783.99, 1046.5];
            notes.forEach(function (f, i) {
                var d = i * 0.19;
                osc(rec, 'triangle', f, t + d, 1.4, 0.11, { attack: 0.012, release: 1.1 });
                osc(rec, 'sine', f * 2, t + d, 0.9, 0.035, { attack: 0.012, release: 0.7 });
            });
            // Warm chord bed under the fanfare.
            [261.63, 329.63, 392.0].forEach(function (f) {
                osc(rec, 'sine', f, t + 0.05, 2.6, 0.045, { attack: 0.25, release: 2.2 });
            });
            // Crowd-ish shimmer swell.
            noise(rec, 2.4, 0.05, 'bandpass', 900, 0.4, t + 0.1);
            [1567.98, 2093.0].forEach(function (f, i) {
                osc(rec, 'sine', f, t + 0.8 + i * 0.12, 1.2, 0.018, { attack: 0.3, release: 0.9 });
            });
            return rec;
        },

        /* --- UI ---------------------------------------------------------- */
        ui_click: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            osc(rec, 'square', 1700, t, 0.045, 0.035, { attack: 0.002, release: 0.035 });
            osc(rec, 'sine', 900, t, 0.05, 0.025, { attack: 0.002, release: 0.04 });
            return rec;
        },

        ui_deny: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            osc(rec, 'square', 150, t, 0.11, 0.05, { attack: 0.005, release: 0.1 });
            osc(rec, 'square', 118, t + 0.13, 0.15, 0.05, { attack: 0.005, release: 0.13 });
            return rec;
        },

        armor_break: function (opts) {
            var rec = newVoice(opts, false);
            var t = rec.t0;
            noise(rec, 0.22, 0.24, 'bandpass', 2800, 1.1, t);
            noise(rec, 0.30, 0.10, 'highpass', 1400, 0.7, t + 0.02);
            osc(rec, 'triangle', 1300, t + 0.01, 0.22, 0.06, { freqEnd: 640, attack: 0.003 });
            osc(rec, 'sine', 210, t, 0.26, 0.10, { freqEnd: 120, attack: 0.004 });
            return rec;
        }
    };

    /* ------------------------------------------------------------------------
       Record lifecycle
       ------------------------------------------------------------------------ */
    function cleanupRecord(rec) {
        if (!rec || rec.dead) return;
        rec.dead = true;
        if (rec.timer) { clearTimeout(rec.timer); rec.timer = null; }
        for (var i = 0; i < rec.sources.length; i++) {
            safe(function () { rec.sources[i].stop(); });
        }
        for (var j = 0; j < rec.nodes.length; j++) {
            safe(function () { rec.nodes[j].disconnect(); });
        }
        rec.sources.length = 0;
        rec.nodes.length = 0;
    }

    function registerRecord(name, rec) {
        rec.name = name;
        active[name] = rec;
        if (!rec.loop) {
            rec.timer = setTimeout(function () {
                if (active[name] === rec) delete active[name];
                cleanupRecord(rec);
            }, 5200);
        }
        return rec;
    }

    function stop(name) {
        if (!ready) return;
        var names;
        if (name === undefined || name === null) {
            names = Object.keys(active);
        } else {
            names = [String(name)];
        }
        for (var i = 0; i < names.length; i++) {
            var key = names[i];
            var rec = active[key];
            if (!rec) continue;
            delete active[key];
            if (rec.loop) {
                safe(function () {
                    var t = ctx.currentTime;
                    rec.out.gain.cancelScheduledValues(t);
                    rec.out.gain.setValueAtTime(Math.max(0.0001, rec.out.gain.value), t);
                    rec.out.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
                    for (var s = 0; s < rec.sources.length; s++) {
                        try { rec.sources[s].stop(t + 0.22); } catch (e) {}
                    }
                });
                (function (r) {
                    r.timer = setTimeout(function () { cleanupRecord(r); }, 320);
                })(rec);
            } else {
                cleanupRecord(rec);
            }
        }
    }

    /* ------------------------------------------------------------------------
       Public API
       ------------------------------------------------------------------------ */
    var BRAudio = {
        version: VERSION,

        init: function () {
            return init();
        },

        play: function (name, opts) {
            try {
                if (typeof name !== 'string' || !name) return null;
                opts = opts || {};
                if (opts.stop) { stop(name); return null; }
                if (!isAudioUsable()) {
                    // The core calls init() on deploy, but the first lifecycle
                    // loops (plane_loop) can be fired in the same tick just
                    // before that. Lazily boot only after the page has user
                    // activation; pre-gesture calls stay silent no-ops.
                    if (!ready) {
                        try {
                            if (navigator.userActivation && navigator.userActivation.hasBeenActive) init();
                        } catch (e) {}
                    }
                    if (!isAudioUsable()) return null;
                }
                var builder = BUILDERS[name];
                if (!builder) return null;
                if (LOOP_NAMES[name]) {
                    var existing = active[name];
                    if (existing && !existing.dead) {
                        // Idempotent: retune volume/pan instead of stacking.
                        if (opts.volume !== undefined) {
                            existing.baseGain = clamp01(opts.volume) * 0.9;
                        }
                        var sp = spatialise(opts.pos);
                        if (existing.pan) {
                            safe(function () {
                                existing.pan.pan.setTargetAtTime(sp.pan, ctx.currentTime, 0.08);
                            });
                        }
                        return existing.handle || null;
                    }
                }
                var rec = builder(opts);
                if (!rec) return null;
                rec.loop = !!rec.loop || !!LOOP_NAMES[name];
                registerRecord(name, rec);
                var handle = {
                    name: name,
                    stop: function () { stop(name); }
                };
                rec.handle = handle;
                return handle;
            } catch (e) {
                return null;
            }
        },

        stop: function (name) {
            try { stop(name); } catch (e) {}
        },

        update: function (br, dt) {
            try {
                if (!ready || !ctx) return;
                updateClock += (dt > 0 && dt < 1) ? dt : 0.016;
                if (updateClock < 0.1) return;
                updateClock = 0;

                // Follow the game's master volume slider unless manually set.
                if (volumeOverride === null) {
                    var gv = gameVolume();
                    if (Math.abs(gv - resolvedVolume) > 0.005) {
                        resolvedVolume = gv;
                        applyMasterVolume();
                    }
                }

                var state = br && br.state;
                var flight = br && br.flight;
                var wind = active.wind_loop;
                if (wind && !wind.dead) {
                    var target = 0.30;
                    if (state === 'FREEFALL') {
                        var vSpeed = flight && typeof flight.verticalSpeed === 'number' ? Math.abs(flight.verticalSpeed) : 0;
                        target = clamp(0.24 + (vSpeed / 55) * 0.16, 0.22, 0.42);
                    } else if (state === 'PARACHUTE') {
                        target = 0.18;
                    }
                    wind.baseGain = target;
                    safe(function () {
                        wind.out.gain.setTargetAtTime(target, ctx.currentTime, 0.25);
                    });
                }

                var hum = active.zone_hum;
                if (hum && !hum.dead) {
                    var outside = false;
                    try {
                        if (br && typeof br.isOutsideZone === 'function' && window.BR && typeof window.BR.getPlayerPos === 'function') {
                            outside = !!br.isOutsideZone(window.BR.getPlayerPos());
                        }
                    } catch (e) {}
                    var humTarget = outside ? 0.36 : 0.26;
                    safe(function () {
                        hum.out.gain.setTargetAtTime(humTarget, ctx.currentTime, 0.4);
                    });
                }
            } catch (e) { /* never throw from the frame loop */ }
        },

        setVolume: function (v) {
            volumeOverride = clamp01(v);
            applyMasterVolume();
        },

        setEnabled: function (b) {
            enabled = !!b;
            applyMasterVolume();
            if (!ready || !ctx) return;
            try {
                if (enabled) resumeContext();
                else if (ctx.state === 'running' && typeof ctx.suspend === 'function') {
                    var p = ctx.suspend();
                    if (p && typeof p.catch === 'function') p.catch(function () {});
                }
            } catch (e) {}
        },

        getState: function () {
            var playing = [];
            try {
                for (var k in active) {
                    if (Object.prototype.hasOwnProperty.call(active, k) && active[k] && !active[k].dead) {
                        playing.push(k);
                    }
                }
            } catch (e) {}
            return {
                ready: !!ready,
                playing: playing,
                enabled: !!enabled,
                volume: resolvedVolume
            };
        },

        // Debug/QA convenience (not part of the required contract).
        soundNames: SOUND_NAMES.slice(),
        isLoop: function (name) { return !!LOOP_NAMES[name]; }
    };

    window.BRAudio = BRAudio;
})();
