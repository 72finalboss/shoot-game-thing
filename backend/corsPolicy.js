'use strict';

/**
 * Compiles an exact or wildcard origin pattern (e.g. `https://*.pages.dev`,
 * `http://localhost:*`) into a safe predicate anchored at both ends.
 */
function compilePattern(rawPattern) {
    const pattern = String(rawPattern || '').trim().replace(/\/+$/, '');
    if (!pattern) return null;
    if (pattern === '*') return () => true;

    if (!pattern.includes('*')) {
        return (origin) => origin === pattern;
    }

    // Escape regex chars except '*', then expand '*' across subdomain/port chars only (never '/', '@', ':')
    const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[a-zA-Z0-9.-]+');
    const regex = new RegExp('^' + escaped + '$');
    return (origin) => regex.test(origin);
}

/**
 * Creates a CORS origin checker from a comma-separated `ALLOWED_ORIGINS` string.
 * Empty or '*' allows any origin (default for friction-free local development).
 */
function createOriginChecker(rawAllowedOrigins) {
    const raw = String(rawAllowedOrigins || '').trim();
    if (!raw || raw === '*') {
        return {
            allowAll: true,
            isAllowed: () => true,
            allowedHeaderFor: () => '*'
        };
    }

    const matchers = raw
        .split(',')
        .map(compilePattern)
        .filter(Boolean);

    if (matchers.length === 0) {
        return {
            allowAll: true,
            isAllowed: () => true,
            allowedHeaderFor: () => '*'
        };
    }

    function isAllowed(origin) {
        // Non-browser / server-to-server / health check calls have no Origin header
        if (!origin) return true;
        const normalized = String(origin).trim().replace(/\/+$/, '');
        return matchers.some((fn) => fn(normalized));
    }

    function allowedHeaderFor(origin) {
        if (!origin) return null;
        return isAllowed(origin) ? origin : null;
    }

    return {
        allowAll: false,
        isAllowed,
        allowedHeaderFor
    };
}

module.exports = { createOriginChecker };
