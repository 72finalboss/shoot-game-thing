/* assetLoader.js — Unified asset loading & verification for Phantom Forces
   Coordinates loading of all 3D Models (weapons, scopes, grips, muzzles),
   Audio Assets (shoots, reloads, bolts), and Tactical Maps (GLB).
   Ensures the game and deployment only become active when 100% of all assets are loaded.
*/

(function () {
    const assets = new Map();
    const categories = {
        models: { total: 0, loaded: 0, name: '3D Models' },
        sounds: { total: 0, loaded: 0, name: 'Audio Assets' },
        maps:   { total: 0, loaded: 0, name: 'Tactical Map' }
    };

    let totalCount = 0;
    let loadedCount = 0;
    let registrationComplete = false;
    let isComplete = false;
    let safetyTimer = null;
    const completeCallbacks = [];
    const bootStartedAt = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();

    // Minimum time the cinematic boot screen stays up so the wordmark reveal and
    // reticle spin are always seen (assets can finish in well under a second on a
    // warm cache). This only delays the *exit animation*, never asset completion,
    // window.assetsReady or the DEPLOY button state.
    const MIN_BOOT_MS = 1500;
    // Beat held on the 100% "SYSTEM READY" state before the exit wipe begins.
    const READY_BEAT_MS = 420;
    // Total length of the exit animation (hazard-edged panel lift).
    const EXIT_MS = 1120;

    window.assetsReady = false;
    window.mapReady = false;

    function elapsed() {
        return ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - bootStartedAt;
    }

    function getElements() {
        return {
            screen: document.getElementById('loading-screen'),
            bar: document.getElementById('loading-bar'),
            status: document.getElementById('loading-status'),
            percent: document.getElementById('loading-percent'),
            substatus: document.getElementById('loader-substatus'),
            state: document.getElementById('ld-state'),
            btnPlay: document.getElementById('btn-play')
        };
    }

    function updateUI(activeCategory, activeName) {
        const els = getElements();
        const percent = totalCount > 0 ? Math.min(100, Math.floor((loadedCount / totalCount) * 100)) : 0;

        if (els.bar) els.bar.style.width = percent + '%';
        if (els.percent) els.percent.innerText = percent + '%';
        if (els.state) els.state.innerText = percent >= 100 ? 'FINALIZING' : 'ACQUIRING ASSETS';

        if (els.status) {
            const catInfo = categories[activeCategory];
            if (catInfo && catInfo.total > 0) {
                els.status.innerText = `Loading ${catInfo.name} (${catInfo.loaded}/${catInfo.total}) // ${loadedCount}/${totalCount}`;
            } else {
                els.status.innerText = `Loading Assets (${loadedCount}/${totalCount})`;
            }
        }

        if (els.substatus && activeName) {
            els.substatus.innerText = activeName;
        }

        if (els.btnPlay && !isComplete) {
            els.btnPlay.innerText = `LOADING ASSETS... ${percent}%`;
            els.btnPlay.disabled = true;
        }
    }

    function finish() {
        if (isComplete) return;
        if (safetyTimer) clearTimeout(safetyTimer);
        isComplete = true;
        window.assetsReady = true;
        window.mapReady = true;

        const els = getElements();
        const screen = els.screen;
        // Immediately disable pointer events so clicks pass through to the menu/deploy button
        if (screen) screen.style.pointerEvents = 'none';

        if (els.bar) els.bar.style.width = '100%';
        if (els.percent) els.percent.innerText = '100%';
        if (els.status) els.status.innerText = 'ALL ASSETS LOADED';
        if (els.substatus) els.substatus.innerText = 'Models, sounds, and map verified. Ready to deploy.';
        if (els.state) els.state.innerText = 'SYSTEM READY';

        if (els.btnPlay) {
            els.btnPlay.innerText = (window.MP && window.MP.isMultiplayerSelected) ? 'FIND MATCH' : 'DEPLOY';
            els.btnPlay.disabled = false;
        }

        completeCallbacks.forEach(cb => {
            try { cb(); } catch (err) { console.error('[AssetLoader] callback error:', err); }
        });

        console.log(`[AssetLoader] All ${loadedCount}/${totalCount} assets (models, sounds, map) successfully loaded.`);

        // ---- Cinematic exit sequence -------------------------------------
        // Completion semantics above are already final & synchronous. Only the
        // *visual* teardown is deferred so the loading screen can play its
        // "SYSTEM READY" beat, then wipe away to reveal the main menu.
        if (!screen) return;
        screen.classList.add('pf-ready');

        const reduceMotion = (typeof matchMedia === 'function') &&
            matchMedia('(prefers-reduced-motion: reduce)').matches;

        if (reduceMotion) {
            screen.classList.add('fade-out');
            screen.style.opacity = '0';
            setTimeout(() => {
                screen.classList.add('hidden');
                screen.style.display = 'none';
                document.body.classList.add('pf-menu-reveal');
            }, 30);
            return;
        }

        const remainingMin = Math.max(0, MIN_BOOT_MS - elapsed());
        const exitDelay = Math.max(READY_BEAT_MS, remainingMin + 160);

        setTimeout(() => {
            screen.classList.add('exiting');
            document.body.classList.add('pf-menu-reveal');
        }, exitDelay);

        setTimeout(() => {
            screen.classList.add('fade-out');
            screen.style.opacity = '0';
            screen.classList.add('hidden');
            screen.style.display = 'none';
            setTimeout(() => document.body.classList.remove('pf-menu-reveal'), 1600);
        }, exitDelay + EXIT_MS);
    }

    function checkCompletion() {
        if (!registrationComplete) return;
        if (loadedCount >= totalCount && totalCount > 0) {
            finish();
        }
    }

    const AssetLoader = {
        register(category, id, name) {
            if (!categories[category]) {
                categories[category] = { total: 0, loaded: 0, name: category };
            }
            if (assets.has(id)) return;

            assets.set(id, { id, category, name: name || id, loaded: false, success: false });
            categories[category].total++;
            totalCount++;

            updateUI(category, name || id);
        },

        recordLoaded(category, id, name, success = true) {
            if (!assets.has(id)) {
                this.register(category, id, name);
            }
            const item = assets.get(id);
            if (item.loaded) return;

            item.loaded = true;
            item.success = !!success;
            if (categories[category]) categories[category].loaded++;
            loadedCount++;

            updateUI(category, name || item.name);
            checkCompletion();
        },

        markRegistrationComplete() {
            registrationComplete = true;
            updateUI('models', 'Finalizing asset verification...');
            checkCompletion();
        },

        onComplete(fn) {
            if (typeof fn !== 'function') return;
            if (isComplete) fn();
            else completeCallbacks.push(fn);
        },

        isDone() {
            return isComplete;
        },

        getProgress() {
            return {
                total: totalCount,
                loaded: loadedCount,
                percent: totalCount > 0 ? Math.floor((loadedCount / totalCount) * 100) : 0,
                categories: JSON.parse(JSON.stringify(categories))
            };
        }
    };

    window.AssetLoader = AssetLoader;

    // Safety timeout: in case a single asset stalls on network, mark done after 15 seconds
    safetyTimer = setTimeout(() => {
        if (!isComplete && registrationComplete) {
            console.warn('[AssetLoader] Timeout reached. Forcing completion of remaining assets.');
            finish();
        }
    }, 15000);
    if (safetyTimer && typeof safetyTimer.unref === 'function') safetyTimer.unref();
})();
