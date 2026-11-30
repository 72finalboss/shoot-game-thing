/* ============================================================================
   CENTRAL ASSET CDN ROUTING (assetBase.js)
   ----------------------------------------------------------------------------
   Rewrites relative requests for heavy static assets (map/, models/, sounds/,
   draco/) to an external object-storage origin (e.g. Cloudflare R2) when an
   asset base URL is configured. Complete no-op during local development.
   ============================================================================ */
(function (global) {
    'use strict';

    const STORAGE_KEY = 'pf_asset_base_url';
    const ASSET_PREFIX_RE = /^(map|models|sounds|draco)\//i;
    const SCHEME_OR_PROTO_RE = /^(?:[a-z][a-z0-9+\-.]*:|\/\/)/i;

    function normalizeBaseUrl(raw) {
        if (!raw || typeof raw !== 'string') return '';
        let trimmed = raw.trim().replace(/\/+$/, '');
        if (!trimmed) return '';
        if (!/^https?:\/\//i.test(trimmed)) return '';
        return trimmed;
    }

    function readQueryAssetBase() {
        try {
            const params = new URLSearchParams(global.location.search || '');
            const val = params.get('assets') || params.get('assetBase') || '';
            return normalizeBaseUrl(val);
        } catch (e) {
            return '';
        }
    }

    function readStoredAssetBase() {
        try {
            return normalizeBaseUrl(global.localStorage.getItem(STORAGE_KEY) || '');
        } catch (e) {
            return '';
        }
    }

    function resolveAssetBaseUrl() {
        const fromQuery = readQueryAssetBase();
        if (fromQuery) return fromQuery;

        const fromStorage = readStoredAssetBase();
        if (fromStorage) return fromStorage;

        const deployCfg = global.PF_DEPLOY_CONFIG;
        const fromDeployCfg = deployCfg ? normalizeBaseUrl(deployCfg.assetBaseUrl) : '';
        if (fromDeployCfg) return fromDeployCfg;

        return normalizeBaseUrl(global.ASSET_BASE_URL || '');
    }

    const assetBaseUrl = resolveAssetBaseUrl();
    global.PF_ASSET_BASE_URL = assetBaseUrl;

    function extractRelativeAssetPath(url) {
        if (!url || typeof url !== 'string') return null;

        let candidate = url;
        const origin = global.location && global.location.origin;
        if (origin && origin !== 'null' && candidate.indexOf(origin + '/') === 0) {
            candidate = candidate.slice(origin.length + 1);
        } else if (SCHEME_OR_PROTO_RE.test(candidate)) {
            return null;
        }

        const cleaned = candidate.replace(/^(?:\.\/|\/)+/, '');
        return ASSET_PREFIX_RE.test(cleaned) ? cleaned : null;
    }

    function resolveAssetUrl(url) {
        if (!assetBaseUrl) return url;
        const relPath = extractRelativeAssetPath(url);
        if (!relPath) return url;
        return assetBaseUrl + '/' + relPath;
    }

    global.resolveAssetUrl = resolveAssetUrl;

    // Complete no-op when running locally without an external asset CDN
    if (!assetBaseUrl) return;

    // 1. Wrap window.fetch
    if (typeof global.fetch === 'function' && !global.fetch.__pfAssetPatched) {
        const origFetch = global.fetch.bind(global);
        const patchedFetch = function (input, init) {
            if (typeof input === 'string') {
                const rewritten = resolveAssetUrl(input);
                return origFetch(rewritten, init);
            }
            if (typeof global.URL === 'function' && input instanceof global.URL) {
                const rewritten = resolveAssetUrl(input.href);
                return origFetch(rewritten !== input.href ? rewritten : input, init);
            }
            if (typeof global.Request === 'function' && input instanceof global.Request) {
                const rewritten = resolveAssetUrl(input.url);
                if (rewritten !== input.url) {
                    return origFetch(new global.Request(rewritten, input), init);
                }
            }
            return origFetch(input, init);
        };
        patchedFetch.__pfAssetPatched = true;
        global.fetch = patchedFetch;
    }

    // 2. Wrap XMLHttpRequest.prototype.open (used by Three.js FileLoader / GLTFLoader / DRACOLoader)
    if (global.XMLHttpRequest && global.XMLHttpRequest.prototype && !global.XMLHttpRequest.prototype.open.__pfAssetPatched) {
        const origOpen = global.XMLHttpRequest.prototype.open;
        const patchedOpen = function (method, url) {
            const args = Array.prototype.slice.call(arguments);
            if (typeof url === 'string') {
                args[1] = resolveAssetUrl(url);
            } else if (typeof global.URL === 'function' && url instanceof global.URL) {
                const rewritten = resolveAssetUrl(url.href);
                if (rewritten !== url.href) args[1] = rewritten;
            }
            return origOpen.apply(this, args);
        };
        patchedOpen.__pfAssetPatched = true;
        global.XMLHttpRequest.prototype.open = patchedOpen;
    }

    // 3. Hook Three.js DefaultLoadingManager so GLTFLoader/TextureLoader resolve sub-resources & workers cleanly
    if (global.THREE && global.THREE.DefaultLoadingManager && typeof global.THREE.DefaultLoadingManager.setURLModifier === 'function') {
        global.THREE.DefaultLoadingManager.setURLModifier(function (url) {
            return resolveAssetUrl(url);
        });
    }

    // 4. Patch HTMLMediaElement.prototype.src and window.Audio (used for new Audio(src) in audio.js)
    const mediaSrcDesc = global.HTMLMediaElement && global.HTMLMediaElement.prototype
        ? Object.getOwnPropertyDescriptor(global.HTMLMediaElement.prototype, 'src')
        : null;
    if (mediaSrcDesc && typeof mediaSrcDesc.set === 'function' && !mediaSrcDesc.set.__pfAssetPatched) {
        const origSet = mediaSrcDesc.set;
        const patchedSet = function (value) {
            const rewritten = typeof value === 'string' ? resolveAssetUrl(value) : value;
            if (typeof value === 'string' && rewritten !== value && !this.crossOrigin) {
                try { this.crossOrigin = 'anonymous'; } catch (e) { /* ignore */ }
            }
            return origSet.call(this, rewritten);
        };
        patchedSet.__pfAssetPatched = true;
        Object.defineProperty(global.HTMLMediaElement.prototype, 'src', {
            configurable: mediaSrcDesc.configurable,
            enumerable: mediaSrcDesc.enumerable,
            get: mediaSrcDesc.get,
            set: patchedSet
        });
    }

    if (typeof global.Audio === 'function' && !global.Audio.__pfAssetPatched) {
        const OrigAudio = global.Audio;
        const PatchedAudio = function (src) {
            if (typeof src === 'string') {
                const rewritten = resolveAssetUrl(src);
                const el = new OrigAudio();
                if (rewritten !== src && !el.crossOrigin) {
                    try { el.crossOrigin = 'anonymous'; } catch (e) { /* ignore */ }
                }
                el.src = rewritten;
                return el;
            }
            return arguments.length ? new OrigAudio(src) : new OrigAudio();
        };
        PatchedAudio.prototype = OrigAudio.prototype;
        PatchedAudio.__pfAssetPatched = true;
        global.Audio = PatchedAudio;
    }
})(typeof window !== 'undefined' ? window : globalThis);
