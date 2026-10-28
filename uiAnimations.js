/* ============================================================================
   uiAnimations.js — UI-ONLY cinematic animation controller for Phantom Forces.
   Purely presentational. Does not read or mutate gameplay state; it only
   observes the DOM that game.js/assetLoader.js already render and adds
   classes / animates numbers with CSS (no per-frame rAF loops).

   Responsibilities:
     1. Loading screen chrome: rotating flavor lines, uplink telemetry, clock.
     2. Loadout entrance choreography (staggered tabs / sidebar / list / viewport
        / stats card) and re-stagger on category / slot / attachment switches.
     3. Animated stat-bar sweeps and count-up numeric readouts.
     4. Damage-graph draw-in flourish + weapon-name glitch sync.
   ============================================================================ */
(function () {
    'use strict';

    var doc = document;
    var reduceMotion = false;
    try {
        reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) { /* older browsers: keep animations on */ }

    function byId(id) { return doc.getElementById(id); }

    /* =====================================================================
       1. LOADING SCREEN — rotating flavor status + telemetry chrome
       ===================================================================== */
    var FLAVOR_LINES = [
        'SYNCHRONIZING OPTICS',
        'CALIBRATING BALLISTICS',
        'ESTABLISHING UPLINK',
        'VERIFYING ARMORY MANIFESTS',
        'SPOOLING AUDIO SIGNATURES',
        'ALIGNING BALLISTIC SOLVER',
        'AUTHENTICATING OPERATOR PROFILE',
        'DEPLOYING COUNTERMEASURES'
    ];

    var loadingTimers = [];

    function startLoadingChrome() {
        var screen = byId('loading-screen');
        if (!screen) return;
        var flavor = byId('ld-flavor');
        var clock = byId('ld-clock');
        var sig = byId('ld-sig');
        var flavorIdx = 0;
        var tick = 0;

        if (flavor) {
            loadingTimers.push(window.setInterval(function () {
                flavorIdx = (flavorIdx + 1) % FLAVOR_LINES.length;
                flavor.textContent = FLAVOR_LINES[flavorIdx];
                flavor.classList.remove('pf-flavor-swap');
                void flavor.offsetWidth; // restart the CSS swap animation
                flavor.classList.add('pf-flavor-swap');
            }, 1900));
        }

        if (clock) {
            var pad = function (n) { return (n < 10 ? '0' : '') + n; };
            loadingTimers.push(window.setInterval(function () {
                var d = new Date();
                clock.textContent = pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
            }, 1000));
        }

        if (sig) {
            loadingTimers.push(window.setInterval(function () {
                tick++;
                var v = 98.4 + Math.sin(tick * 0.9) * 0.7 + Math.sin(tick * 2.7) * 0.22;
                sig.textContent = v.toFixed(1);
            }, 620));
        }
    }

    function stopLoadingChrome() {
        for (var i = 0; i < loadingTimers.length; i++) window.clearInterval(loadingTimers[i]);
        loadingTimers.length = 0;
    }

    startLoadingChrome();
    if (window.AssetLoader) {
        try { window.AssetLoader.onComplete(stopLoadingChrome); } catch (e) { /* ignore */ }
    }

    /* =====================================================================
       2. LOADOUT — entrance choreography & re-stagger
       ===================================================================== */
    var screen = byId('loadout-screen');
    var enterTimer = null;

    function screenVisible() {
        return !!screen && !screen.classList.contains('hidden');
    }

    function restartAnimClass(el, cls) {
        if (!el) return;
        el.classList.remove(cls);
        void el.offsetWidth; // force a reflow so the animation restarts
        el.classList.add(cls);
    }

    function staggerRows(container) {
        if (!container) return;
        var rows = container.children;
        var n = rows.length;
        var i;
        for (i = 0; i < n; i++) {
            if (rows[i] && rows[i].classList) rows[i].classList.remove('pf-row-in');
        }
        void container.offsetWidth; // one reflow for the whole batch
        var cap = Math.min(n, 18);
        for (i = 0; i < n; i++) {
            var row = rows[i];
            if (!row || !row.classList) continue;
            if (!row.classList.contains('pf-weapon-item') && !row.classList.contains('pf-attach-item')) continue;
            row.style.setProperty('--pf-i', String(Math.min(i, cap)));
            row.classList.add('pf-row-in');
        }
    }

    function animateStatBarsFromZero() {
        ['pf-bar-acc', 'pf-bar-hip', 'pf-bar-sight'].forEach(function (id) {
            var bar = byId(id);
            if (!bar || !bar.style.width) return;
            var target = bar.style.width;
            bar.style.transition = 'none';
            bar.style.width = '0%';
            void bar.offsetWidth; // flush the 0% state, then let the CSS transition play
            bar.style.transition = '';
            bar.style.width = target;
        });
    }

    function animateAttachSubtabs() {
        var panel = byId('pf-attach-config-panel');
        if (!panel || panel.classList.contains('hidden')) return;
        restartAnimClass(panel, 'pf-attach-in');
    }

    function syncNameGlitch() {
        var titleEl = byId('pf-card-title');
        if (!titleEl) return;
        var text = (titleEl.textContent || '').trim();
        if (titleEl.getAttribute('data-pf-text') === text) return;
        titleEl.setAttribute('data-pf-text', text);
        restartAnimClass(titleEl, 'pf-name-glitch');
    }

    function playEntrance() {
        if (!screenVisible() || reduceMotion) {
            if (reduceMotion) syncNameGlitch();
            return;
        }

        // 1. Restart the container-level staggered choreography.
        restartAnimClass(screen, 'pf-enter');

        // 2. Re-stagger whichever list is currently on screen.
        var attachPanel = byId('pf-attach-config-panel');
        if (attachPanel && !attachPanel.classList.contains('hidden')) {
            staggerRows(byId('pf-attach-item-list'));
            animateAttachSubtabs();
        } else {
            staggerRows(byId('pf-weapon-list'));
        }

        // 3. Bars grow from zero + graph/name flourishes.
        animateStatBarsFromZero();
        syncNameGlitch();

        // 4. Let the stats card land, then count the numeric readouts up.
        window.clearTimeout(enterTimer);
        enterTimer = window.setTimeout(function () {
            scanStatNumbers();
            lastFxSig = '';
            refreshDynamicFx();
        }, 340);

        // Drop the helper class once the entrance is done (keeps the tree clean).
        window.setTimeout(function () {
            if (screen) screen.classList.remove('pf-enter');
        }, 2200);
    }

    if (screen) {
        var wasVisible = screenVisible();
        new MutationObserver(function () {
            var visible = screenVisible();
            if (visible && !wasVisible) playEntrance();
            wasVisible = visible;
        }).observe(screen, { attributes: true, attributeFilter: ['class'] });
    }

    // Re-stagger weapon / attachment rows whenever game.js re-renders a list.
    function observeRowList(listEl) {
        if (!listEl) return;
        var rafPending = false;
        new MutationObserver(function () {
            if (!screenVisible() || rafPending) return;
            rafPending = true;
            window.requestAnimationFrame(function () {
                rafPending = false;
                if (!screenVisible()) return;
                staggerRows(listEl);
                if (listEl.id === 'pf-attach-item-list') {
                    scanStatNumbers();
                    lastFxSig = '';
                    refreshDynamicFx();
                }
            });
        }).observe(listEl, { childList: true });
    }
    observeRowList(byId('pf-weapon-list'));
    observeRowList(byId('pf-attach-item-list'));

    // Attachment config panel show/hide choreography.
    // NOTE: animateAttachSubtabs() adds/removes the 'pf-attach-in' class on this very
    // element, which re-triggers this observer. React only to the panel actually
    // appearing (hidden -> shown); otherwise the observer would restart the animation
    // forever and starve the main thread (the "attachments button freezes the game" bug).
    var attachPanelEl = byId('pf-attach-config-panel');
    if (attachPanelEl) {
        var attachWasHidden = attachPanelEl.classList.contains('hidden');
        new MutationObserver(function () {
            var hidden = attachPanelEl.classList.contains('hidden');
            if (!hidden && attachWasHidden && screenVisible()) animateAttachSubtabs();
            attachWasHidden = hidden;
        }).observe(attachPanelEl, { attributes: true, attributeFilter: ['class'] });
    }

    // Re-trigger the weapon-name glitch whenever the title text changes.
    var cardTitleEl = byId('pf-card-title');
    if (cardTitleEl) {
        new MutationObserver(syncNameGlitch).observe(cardTitleEl, {
            childList: true, characterData: true, subtree: true
        });
        syncNameGlitch();
    }

    /* =====================================================================
       3. STAT NUMERALS — count-up readouts (kills / ammo / RPM / velocity…)
       ===================================================================== */
    var NUM_IDS = [
        'pf-stat-kills',
        'pf-spec-ammo',
        'pf-spec-rpm',
        'pf-spec-velocity',
        'pf-spec-pen',
        'pf-graph-damage-max',
        'pf-graph-damage-min',
        'pf-dist-r0',
        'pf-dist-r1'
    ];

    var prevNums = new WeakMap();
    var countSeq = 0;

    function animateNumbers(el) {
        if (!el) return;
        if (el.getAttribute('data-pf-counting')) return; // our own frame writes
        var target = el.textContent;
        if (target === null || target === undefined) return;
        if (el.__pfTarget === target) return; // nothing new to animate

        var nums = target.match(/\d+(?:\.\d+)?/g);
        if (!nums) return;

        var targets = nums.map(Number);
        var prev = prevNums.get(el);
        if (!prev || prev.length !== targets.length) prev = targets.map(function () { return 0; });

        el.__pfTarget = target;
        el.setAttribute('data-pf-counting', '1');
        var seq = ++countSeq;
        el.__pfSeq = seq;

        var decimals = nums.map(function (s) {
            var dot = s.indexOf('.');
            return dot >= 0 ? s.length - dot - 1 : 0;
        });
        var startTime = null;
        var DURATION = 620;

        function frame(now) {
            if (el.__pfSeq !== seq) return; // superseded by a newer value
            if (startTime === null) startTime = now;
            var k = Math.min(1, (now - startTime) / DURATION);
            var eased = 1 - Math.pow(1 - k, 3); // easeOutCubic
            var out = '';
            var last = 0;
            var idx = 0;
            var re = /\d+(?:\.\d+)?/g;
            var m;
            while ((m = re.exec(target)) !== null) {
                out += target.slice(last, m.index);
                var v = prev[idx] + (targets[idx] - prev[idx]) * eased;
                out += decimals[idx] ? v.toFixed(decimals[idx]) : String(Math.round(v));
                last = m.index + m[0].length;
                idx++;
            }
            out += target.slice(last);
            el.textContent = out;
            if (k < 1) {
                window.requestAnimationFrame(frame);
            } else {
                el.textContent = target;
                prevNums.set(el, targets);
                el.removeAttribute('data-pf-counting');
            }
        }
        window.requestAnimationFrame(frame);
    }

    function scanStatNumbers() {
        for (var i = 0; i < NUM_IDS.length; i++) animateNumbers(byId(NUM_IDS[i]));
    }

    /* =====================================================================
       4. DYNAMIC FLOURISHES — bars sweep, damage graph redraw, card flash
       ===================================================================== */
    var lastFxSig = '';

    function pulseStatBars() {
        ['pf-bar-acc', 'pf-bar-hip', 'pf-bar-sight'].forEach(function (id) {
            var bar = byId(id);
            if (!bar || !bar.parentElement) return;
            bar.parentElement.classList.remove('pf-bar-active');
            void bar.parentElement.offsetWidth;
            bar.parentElement.classList.add('pf-bar-active');
        });
    }

    function flourishDamageGraph() {
        var graph = doc.querySelector('.pf-damage-graph-container');
        if (!graph) return;
        graph.classList.remove('pf-graph-redraw');
        void graph.offsetWidth;
        graph.classList.add('pf-graph-redraw');
    }

    function flashStatsCard() {
        var card = byId('pf-stats-card');
        if (!card) return;
        card.classList.remove('pf-card-flash');
        void card.offsetWidth;
        card.classList.add('pf-card-flash');
    }

    function refreshDynamicFx() {
        var sig = '';
        ['pf-bar-acc', 'pf-bar-hip', 'pf-bar-sight'].forEach(function (id) {
            var el = byId(id);
            sig += '|' + (el ? el.style.width : '');
        });
        var gmax = byId('pf-graph-damage-max');
        var gmin = byId('pf-graph-damage-min');
        sig += '|' + (gmax ? (gmax.__pfTarget || gmax.textContent) : '');
        sig += '|' + (gmin ? (gmin.__pfTarget || gmin.textContent) : '');
        if (sig === lastFxSig) return;
        lastFxSig = sig;
        pulseStatBars();
        flourishDamageGraph();
        flashStatsCard();
    }

    var statsCard = byId('pf-stats-card');
    if (statsCard) {
        var statsPending = false;
        new MutationObserver(function () {
            if (!screenVisible() || statsPending) return;
            statsPending = true;
            window.requestAnimationFrame(function () {
                statsPending = false;
                scanStatNumbers();
                refreshDynamicFx();
            });
        }).observe(statsCard, {
            childList: true,
            subtree: true,
            characterData: true,
            attributes: true,
            attributeFilter: ['style']
        });
    }

    // Expose a tiny read-only hook for manual/automated QA of the choreography.
    window.PFUIAnimations = {
        replayLoadoutEntrance: function () { if (screenVisible()) playEntrance(); },
        refreshStats: function () { scanStatNumbers(); refreshDynamicFx(); }
    };
})();
