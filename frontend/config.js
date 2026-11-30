/* ============================================================================
   FRONTEND RUNTIME CONFIGURATION (config.js)
   ----------------------------------------------------------------------------
   Resolves the Multiplayer Backend API & Socket.IO server URL cleanly whether
   the frontend is served standalone (e.g. http://localhost:8080) or directly
   by the backend server (e.g. http://localhost:8000).
   ============================================================================ */
(function (global) {
    'use strict';

    const STORAGE_KEY = 'pf_backend_url';
    let _socketPromise = null;
    let _wakePromise = null;
    const _wakeListeners = new Set();

    function normalizeUrl(url) {
        if (!url || typeof url !== 'string') return '';
        let trimmed = url.trim().replace(/\/+$/, '');
        if (!trimmed) return '';
        if (!/^https?:\/\//i.test(trimmed)) {
            trimmed = 'http://' + trimmed;
        }
        return trimmed;
    }

    function readQueryBackend() {
        try {
            const params = new URLSearchParams(global.location.search || '');
            return normalizeUrl(params.get('backend') || params.get('server') || '');
        } catch (e) {
            return '';
        }
    }

    function readStoredBackend() {
        try {
            return normalizeUrl(global.localStorage.getItem(STORAGE_KEY) || '');
        } catch (e) {
            return '';
        }
    }

    function resolveBackendUrl() {
        // 1. Explicit URL query param (?backend=... or ?server=...)
        const fromQuery = readQueryBackend();
        if (fromQuery) return fromQuery;

        // 2. User-saved custom backend URL in localStorage
        const fromStorage = readStoredBackend();
        if (fromStorage) return fromStorage;

        // 3a. Global override (if injected before config.js)
        const fromGlobal = normalizeUrl(global.BACKEND_URL || '');
        if (fromGlobal) return fromGlobal;

        // 3b. Build-time deploy config (deploy-config.js / Cloudflare Pages env vars)
        const deployCfg = global.PF_DEPLOY_CONFIG;
        const fromDeployCfg = deployCfg ? normalizeUrl(deployCfg.backendUrl) : '';
        if (fromDeployCfg) return fromDeployCfg;

        // 4. Auto-detection based on origin & standalone frontend flag
        const loc = global.location || {};
        const proto = (loc.protocol === 'https:') ? 'https:' : 'http:';
        const host = loc.hostname || 'localhost';
        const port = String(loc.port || '');

        if (loc.protocol === 'file:') {
            return 'http://localhost:8000';
        }

        if (global.__PF_STANDALONE_FRONTEND__ || port === '8080' || port === '5173' || port === '4173' || port === '3001') {
            return `${proto}//${host}:8000`;
        }

        if (loc.origin && loc.origin !== 'null') {
            return normalizeUrl(loc.origin);
        }

        return 'http://localhost:8000';
    }

    function isLocalHostName(hostname) {
        const h = String(hostname || '').toLowerCase();
        return h === 'localhost' || h === '127.0.0.1' || h === '[::1]';
    }

    function sleep(ms) {
        return new Promise((resolve) => setTimeout(resolve, ms));
    }

    function fetchWithTimeout(url, timeoutMs) {
        if (typeof global.fetch !== 'function') {
            return Promise.reject(new Error('fetch unavailable'));
        }
        if (typeof global.AbortController === 'function') {
            const ctrl = new global.AbortController();
            const timer = setTimeout(() => ctrl.abort(), timeoutMs);
            return global.fetch(url, {
                method: 'GET',
                mode: 'cors',
                cache: 'no-store',
                signal: ctrl.signal
            }).finally(() => clearTimeout(timer));
        }
        return global.fetch(url, { method: 'GET', mode: 'cors', cache: 'no-store' });
    }

    function loadSocketScriptOnce(src) {
        return new Promise((resolve, reject) => {
            const existing = document.querySelector('script[data-pf-socketio="1"]');
            if (existing) {
                if (typeof global.io === 'function') {
                    resolve(global.io);
                    return;
                }
                if (existing.dataset.pfFailed === '1') {
                    existing.remove();
                } else {
                    existing.addEventListener('load', () => {
                        if (typeof global.io === 'function') {
                            resolve(global.io);
                        } else {
                            existing.remove();
                            reject(new Error('Socket.IO script loaded but window.io is missing'));
                        }
                    }, { once: true });
                    existing.addEventListener('error', () => {
                        existing.dataset.pfFailed = '1';
                        existing.remove();
                        reject(new Error('Failed to load Socket.IO client from ' + src));
                    }, { once: true });
                    return;
                }
            }

            const script = document.createElement('script');
            script.src = src;
            script.async = true;
            script.dataset.pfSocketio = '1';
            script.onload = () => {
                if (typeof global.io === 'function') {
                    resolve(global.io);
                } else {
                    script.dataset.pfFailed = '1';
                    script.remove();
                    reject(new Error('Socket.IO script loaded but window.io is missing'));
                }
            };
            script.onerror = () => {
                script.dataset.pfFailed = '1';
                script.remove();
                reject(new Error('Failed to load Socket.IO client from ' + src));
            };
            (document.head || document.body || document.documentElement).appendChild(script);
        });
    }

    const GAME_CONFIG = {
        getBackendUrl() {
            return resolveBackendUrl();
        },

        isRemoteBackend() {
            const base = this.getBackendUrl();
            if (!base) return false;
            try {
                const u = new URL(base);
                const loc = global.location || {};
                if (loc.origin && loc.origin !== 'null' && u.origin !== loc.origin && !isLocalHostName(u.hostname)) {
                    return true;
                }
                return !isLocalHostName(u.hostname);
            } catch (e) {
                return false;
            }
        },

        getAssetBaseUrl() {
            if (typeof global.PF_ASSET_BASE_URL === 'string' && global.PF_ASSET_BASE_URL) {
                return global.PF_ASSET_BASE_URL;
            }
            const deployCfg = global.PF_DEPLOY_CONFIG;
            return deployCfg ? normalizeUrl(deployCfg.assetBaseUrl || '') : '';
        },

        assetUrl(relPath) {
            if (typeof global.resolveAssetUrl === 'function') {
                return global.resolveAssetUrl(relPath);
            }
            return relPath;
        },

        setBackendUrl(url) {
            const normalized = normalizeUrl(url);
            try {
                if (normalized) {
                    global.localStorage.setItem(STORAGE_KEY, normalized);
                } else {
                    global.localStorage.removeItem(STORAGE_KEY);
                }
            } catch (e) { /* storage unavailable */ }
            _socketPromise = null;
            _wakePromise = null;
            return this.getBackendUrl();
        },

        apiUrl(endpointPath) {
            const base = this.getBackendUrl();
            const path = String(endpointPath || '');
            if (!path) return base;
            return base + (path.startsWith('/') ? path : '/' + path);
        },

        wakeBackend(options) {
            const opts = options || {};
            const maxWaitMs = Number.isFinite(opts.maxWaitMs) ? opts.maxWaitMs : 45000;
            const pollIntervalMs = Number.isFinite(opts.pollIntervalMs) ? opts.pollIntervalMs : 2500;
            const fetchTimeoutMs = Number.isFinite(opts.fetchTimeoutMs) ? opts.fetchTimeoutMs : 5000;
            const onProgress = typeof opts.onProgress === 'function' ? opts.onProgress : null;

            if (onProgress) _wakeListeners.add(onProgress);
            if (_wakePromise) return _wakePromise;

            const healthUrl = this.apiUrl('/api/health');
            const startedAt = Date.now();

            const emitProgress = (payload) => {
                _wakeListeners.forEach((fn) => {
                    try { fn(payload); } catch (e) { /* ignore listener errors */ }
                });
            };

            _wakePromise = (async () => {
                let attempt = 0;
                while (true) {
                    attempt += 1;
                    const elapsedMs = Date.now() - startedAt;
                    try {
                        const res = await fetchWithTimeout(healthUrl, fetchTimeoutMs);
                        if (res && res.ok) {
                            return { ok: true, elapsedMs: Date.now() - startedAt, attempts: attempt };
                        }
                    } catch (e) {
                        // Continue retrying while cold-starting
                    }

                    const nowElapsed = Date.now() - startedAt;
                    if (nowElapsed >= maxWaitMs) {
                        throw new Error('Multiplayer server did not respond in time');
                    }

                    const sec = Math.max(1, Math.round(nowElapsed / 1000));
                    emitProgress({
                        attempt,
                        elapsedMs: nowElapsed,
                        maxWaitMs,
                        message: `Waking multiplayer server... (${sec}s)`
                    });

                    await sleep(Math.min(pollIntervalMs, Math.max(100, maxWaitMs - nowElapsed)));
                }
            })().finally(() => {
                _wakePromise = null;
                _wakeListeners.clear();
            });

            return _wakePromise;
        },

        ensureSocketIO(options) {
            const opts = options || {};
            if (typeof global.io === 'function') {
                return Promise.resolve(global.io);
            }
            if (_socketPromise) return _socketPromise;

            const src = this.apiUrl('/socket.io/socket.io.js');
            const allowWakeRetry = opts.wakeOnFail !== false;

            _socketPromise = loadSocketScriptOnce(src).catch((err) => {
                if (!allowWakeRetry) {
                    _socketPromise = null;
                    throw err;
                }
                return this.wakeBackend({
                    maxWaitMs: opts.maxWaitMs,
                    pollIntervalMs: opts.pollIntervalMs,
                    onProgress: opts.onProgress
                }).then(() => loadSocketScriptOnce(src));
            }).catch((err) => {
                _socketPromise = null;
                throw err;
            });

            return _socketPromise;
        }
    };

    global.GAME_CONFIG = GAME_CONFIG;

    // Non-blocking background pre-warm for cloud backends (e.g. Render free tier)
    if (typeof global.addEventListener === 'function' && GAME_CONFIG.isRemoteBackend()) {
        global.addEventListener('load', () => {
            setTimeout(() => {
                fetchWithTimeout(GAME_CONFIG.apiUrl('/api/health'), 5000).catch(() => {});
            }, 1200);
        }, { once: true });
    }
})(typeof window !== 'undefined' ? window : globalThis);
