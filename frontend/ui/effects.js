/**
 * effects.js — Tactical UI Canvas Particle & Motion FX Layer
 * Renders ambient floating cyan/white data motes, subtle vector filaments,
 * cursor drift sparks, hover edge sparks, click shockwave rings + spark bursts,
 * and screen-transition scanline sweeps across all V2 menu screens.
 * Automatically pauses during active gameplay (screen === 'playing') and
 * respects both settings.reducedMotion and OS prefers-reduced-motion.
 */

export function mountUIEffects(overlayEl, store) {
    if (typeof document === 'undefined' || !overlayEl) {
        return { triggerBurst() {}, triggerScreenSweep() {}, destroy() {} };
    }

    const canvas = document.createElement('canvas');
    canvas.id = 'ui-fx-canvas';
    canvas.className = 'ui-fx-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    overlayEl.appendChild(canvas);

    const ctx = canvas.getContext('2d');
    if (!ctx) {
        canvas.remove();
        return { triggerBurst() {}, triggerScreenSweep() {}, destroy() {} };
    }

    const AMBIENT_COUNT = 46;
    const LINK_DIST = 112;
    const LINK_DIST_SQ = LINK_DIST * LINK_DIST;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId = null;
    let lastTs = 0;
    let active = false;
    let pointerX = -9999;
    let pointerY = -9999;
    let prevPointerX = -9999;
    let prevPointerY = -9999;
    let trailCooldown = 0;

    const ambient = [];
    const sparks = [];
    const rings = [];
    const sweeps = [];

    function isReducedMotion() {
        const s = store?.getState?.();
        if (s?.settings?.reducedMotion) return true;
        return Boolean(typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    }

    function shouldRender() {
        const s = store?.getState?.();
        if (!s) return false;
        // Run on all menu & overlay screens; pause during live gameplay for 0% combat overhead
        const scr = s.screen;
        if (scr === 'playing') return false;
        return !isReducedMotion();
    }

    function resize() {
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        width = Math.max(320, window.innerWidth || 1440);
        height = Math.max(240, window.innerHeight || 900);
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function makeAmbientMote(randomY = true) {
        const isCyan = Math.random() < 0.62;
        const isDiamond = Math.random() < 0.38;
        return {
            x: Math.random() * (width || 1440),
            y: randomY ? Math.random() * (height || 900) : (height || 900) + 12 + Math.random() * 40,
            vx: (Math.random() - 0.5) * 14,
            vy: -(9 + Math.random() * 20),
            size: isDiamond ? (1.8 + Math.random() * 2.2) : (1.1 + Math.random() * 1.9),
            alpha: 0.16 + Math.random() * 0.38,
            phase: Math.random() * Math.PI * 2,
            phaseSpeed: 1.2 + Math.random() * 1.8,
            isCyan,
            isDiamond
        };
    }

    function seedAmbient() {
        ambient.length = 0;
        for (let i = 0; i < AMBIENT_COUNT; i++) {
            ambient.push(makeAmbientMote(true));
        }
    }

    function spawnSparks(x, y, count = 12, { primary = false, spread = Math.PI * 2, baseAngle = 0, speedMin = 65, speedMax = 210 } = {}) {
        if (!active) return;
        const maxPool = 140;
        for (let i = 0; i < count; i++) {
            if (sparks.length >= maxPool) sparks.shift();
            const angle = baseAngle + (Math.random() - 0.5) * spread;
            const speed = speedMin + Math.random() * (speedMax - speedMin);
            const isCyan = primary ? (Math.random() < 0.58) : (Math.random() < 0.72);
            sparks.push({
                x: x + (Math.random() - 0.5) * 6,
                y: y + (Math.random() - 0.5) * 6,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                drag: 0.90 + Math.random() * 0.05,
                life: 0,
                maxLife: 0.30 + Math.random() * 0.28,
                size: primary ? (1.8 + Math.random() * 2.4) : (1.3 + Math.random() * 1.9),
                isCyan,
                isStreak: Math.random() < 0.55
            });
        }
    }

    function spawnRing(x, y, primary = false) {
        if (!active) return;
        if (rings.length >= 16) rings.shift();
        rings.push({
            x,
            y,
            radius: 6,
            maxRadius: primary ? 78 : 54,
            life: 0,
            maxLife: primary ? 0.42 : 0.32,
            primary
        });
    }

    function triggerBurst(x, y, primary = false) {
        if (!active) return;
        spawnRing(x, y, primary);
        spawnSparks(x, y, primary ? 16 : 10, {
            primary,
            speedMin: primary ? 90 : 65,
            speedMax: primary ? 260 : 185
        });
    }

    function triggerScreenSweep() {
        if (!active) return;
        if (sweeps.length >= 3) sweeps.shift();
        sweeps.push({
            x: -140,
            speed: Math.max(1600, width * 2.2),
            width: 160,
            alpha: 0.22
        });
        // Subtle celebratory telemetry motes drifting in from the left edge
        for (let i = 0; i < 8; i++) {
            spawnSparks(width * 0.14 + Math.random() * (width * 0.22), Math.random() * height, 1, {
                primary: false,
                baseAngle: 0,
                spread: 0.65,
                speedMin: 40,
                speedMax: 120
            });
        }
    }

    function drawDiamond(x, y, r) {
        ctx.beginPath();
        ctx.moveTo(x, y - r);
        ctx.lineTo(x + r, y);
        ctx.lineTo(x, y + r);
        ctx.lineTo(x - r, y);
        ctx.closePath();
        ctx.fill();
    }

    function frame(ts) {
        if (!active) {
            rafId = null;
            return;
        }
        const dt = lastTs ? Math.min(0.05, (ts - lastTs) * 0.001) : 0.016;
        lastTs = ts;
        if (trailCooldown > 0) trailCooldown -= dt;

        ctx.clearRect(0, 0, width, height);

        // 1. Ambient drifting tactical motes + gentle mouse repulsion
        for (let i = 0; i < ambient.length; i++) {
            const p = ambient[i];
            p.phase += p.phaseSpeed * dt;
            const driftX = Math.sin(p.phase * 0.7) * 6;
            p.x += (p.vx + driftX) * dt;
            p.y += p.vy * dt;

            // Soft cursor turbulence
            const dx = p.x - pointerX;
            const dy = p.y - pointerY;
            const d2 = dx * dx + dy * dy;
            if (d2 < 14400 && d2 > 1) {
                const d = Math.sqrt(d2);
                const push = ((120 - d) / 120) * 34 * dt;
                p.x += (dx / d) * push;
                p.y += (dy / d) * push;
            }

            if (p.y < -20) {
                ambient[i] = makeAmbientMote(false);
                continue;
            }
            if (p.x < -24) p.x = width + 20;
            else if (p.x > width + 24) p.x = -20;

            const pulse = 0.65 + 0.35 * Math.sin(p.phase);
            const a = p.alpha * pulse;
            ctx.fillStyle = p.isCyan ? `rgba(0, 255, 200, ${a.toFixed(3)})` : `rgba(255, 255, 255, ${(a * 0.85).toFixed(3)})`;
            if (p.isDiamond) {
                drawDiamond(p.x, p.y, p.size);
            } else {
                ctx.beginPath();
                ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
                ctx.fill();
            }
        }

        // 2. Subtle tactical telemetry link lines between nearby cyan motes
        ctx.lineWidth = 0.75;
        for (let i = 0; i < ambient.length; i++) {
            const a = ambient[i];
            if (!a.isCyan) continue;
            for (let j = i + 1; j < ambient.length; j++) {
                const b = ambient[j];
                if (!b.isCyan) continue;
                const dx = a.x - b.x;
                const dy = a.y - b.y;
                const d2 = dx * dx + dy * dy;
                if (d2 < LINK_DIST_SQ) {
                    const strength = (1 - Math.sqrt(d2) / LINK_DIST) * 0.11;
                    ctx.strokeStyle = `rgba(0, 255, 200, ${strength.toFixed(3)})`;
                    ctx.beginPath();
                    ctx.moveTo(a.x, a.y);
                    ctx.lineTo(b.x, b.y);
                    ctx.stroke();
                }
            }
        }

        // 3. Screen-transition horizontal cyan-white light sweep
        for (let i = sweeps.length - 1; i >= 0; i--) {
            const sw = sweeps[i];
            sw.x += sw.speed * dt;
            const grad = ctx.createLinearGradient(sw.x - sw.width, 0, sw.x + 24, 0);
            grad.addColorStop(0, 'rgba(0, 255, 200, 0)');
            grad.addColorStop(0.75, `rgba(0, 255, 200, ${(sw.alpha * 0.55).toFixed(3)})`);
            grad.addColorStop(0.95, `rgba(255, 255, 255, ${sw.alpha.toFixed(3)})`);
            grad.addColorStop(1, 'rgba(255, 255, 255, 0)');
            ctx.fillStyle = grad;
            ctx.fillRect(sw.x - sw.width, 0, sw.width + 24, height);
            if (sw.x - sw.width > width + 40) sweeps.splice(i, 1);
        }

        // 4. Expanding click shockwave rings (tactile white/cyan)
        for (let i = rings.length - 1; i >= 0; i--) {
            const r = rings[i];
            r.life += dt;
            const t = Math.min(1, r.life / r.maxLife);
            const eased = 1 - Math.pow(1 - t, 3);
            const curR = 6 + (r.maxRadius - 6) * eased;
            const alpha = (1 - t) * (r.primary ? 0.65 : 0.45);
            ctx.strokeStyle = r.primary
                ? `rgba(255, 255, 255, ${alpha.toFixed(3)})`
                : `rgba(0, 255, 200, ${alpha.toFixed(3)})`;
            ctx.lineWidth = (1 - t) * (r.primary ? 2.2 : 1.6) + 0.4;
            ctx.beginPath();
            ctx.arc(r.x, r.y, curR, 0, Math.PI * 2);
            ctx.stroke();

            if (r.primary && t < 0.75) {
                const innerR = curR * 0.62;
                ctx.strokeStyle = `rgba(0, 255, 200, ${(alpha * 0.7).toFixed(3)})`;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.arc(r.x, r.y, innerR, 0, Math.PI * 2);
                ctx.stroke();
            }

            if (r.life >= r.maxLife) rings.splice(i, 1);
        }

        // 5. Directional sparks (click bursts, hover edge sparks, cursor micro-trail)
        for (let i = sparks.length - 1; i >= 0; i--) {
            const sp = sparks[i];
            sp.life += dt;
            if (sp.life >= sp.maxLife) {
                sparks.splice(i, 1);
                continue;
            }
            const t = sp.life / sp.maxLife;
            const prevX = sp.x;
            const prevY = sp.y;
            sp.vx *= Math.pow(sp.drag, dt * 60);
            sp.vy *= Math.pow(sp.drag, dt * 60);
            sp.vy += 18 * dt;
            sp.x += sp.vx * dt;
            sp.y += sp.vy * dt;

            const alpha = (1 - t) * (1 - t * 0.35);
            const col = sp.isCyan
                ? `rgba(0, 255, 200, ${alpha.toFixed(3)})`
                : `rgba(255, 255, 255, ${alpha.toFixed(3)})`;

            if (sp.isStreak) {
                ctx.strokeStyle = col;
                ctx.lineWidth = Math.max(0.8, sp.size * (1 - t * 0.5));
                ctx.beginPath();
                ctx.moveTo(prevX, prevY);
                ctx.lineTo(sp.x, sp.y);
                ctx.stroke();
            } else {
                ctx.fillStyle = col;
                drawDiamond(sp.x, sp.y, sp.size * (1 - t * 0.45));
            }
        }

        rafId = requestAnimationFrame(frame);
    }

    function syncActiveState() {
        const next = shouldRender();
        if (next === active) return;
        active = next;
        canvas.hidden = !active;
        if (active) {
            resize();
            if (!ambient.length) seedAmbient();
            lastTs = 0;
            if (!rafId) rafId = requestAnimationFrame(frame);
        } else {
            if (rafId) {
                cancelAnimationFrame(rafId);
                rafId = null;
            }
            sparks.length = 0;
            rings.length = 0;
            sweeps.length = 0;
            ctx.clearRect(0, 0, width, height);
        }
    }

    const INTERACTIVE_SELECTOR = [
        '.ui-btn',
        '.ui-mm-operator--btn',
        '.ui-ms-mode-row',
        '.ui-ms-map-row',
        '.ui-ms-playmode__btn',
        '.ui-rooms-tab',
        '.ui-rooms-filter',
        '.ui-menu-top-rank--btn',
        '.ui-toggle',
        '.cs2-item-tile',
        '.hx-action-btn'
    ].join(', ');

    const onPointerDown = (e) => {
        if (!active) return;
        const target = e.target?.closest?.(INTERACTIVE_SELECTOR);
        if (!target || target.disabled) return;
        const isPrimary = target.classList.contains('ui-btn--primary') || target.classList.contains('hx-action-btn--primary');
        triggerBurst(e.clientX, e.clientY, isPrimary);
    };

    const onPointerOver = (e) => {
        if (!active) return;
        const target = e.target?.closest?.('.ui-btn, .ui-ms-mode-row, .ui-rooms-tab');
        if (!target || target.disabled) return;
        if (e.relatedTarget && target.contains(e.relatedTarget)) return;
        const rect = target.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
            // Emit 4 subtle cyan edge sparks drifting off the glowing left bar
            spawnSparks(rect.left + 4, rect.top + rect.height * 0.5, 4, {
                primary: false,
                baseAngle: 0,
                spread: 1.4,
                speedMin: 28,
                speedMax: 85
            });
        }
    };

    const onPointerMove = (e) => {
        if (!active) return;
        prevPointerX = pointerX;
        prevPointerY = pointerY;
        pointerX = e.clientX;
        pointerY = e.clientY;
        if (prevPointerX > -1000 && trailCooldown <= 0) {
            const speed = Math.hypot(pointerX - prevPointerX, pointerY - prevPointerY);
            if (speed > 26) {
                trailCooldown = 0.045;
                spawnSparks(pointerX, pointerY, 1, {
                    primary: false,
                    baseAngle: Math.atan2(pointerY - prevPointerY, pointerX - prevPointerX) + Math.PI,
                    spread: 1.2,
                    speedMin: 18,
                    speedMax: 52
                });
            }
        }
    };

    const onPointerLeave = () => {
        pointerX = -9999;
        pointerY = -9999;
    };

    resize();
    seedAmbient();
    syncActiveState();

    window.addEventListener('resize', resize, { passive: true });
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('pointerover', onPointerOver, true);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });

    let prevScreen = store?.getState?.().screen || 'menu';
    const unsubs = [];
    if (store?.subscribe) {
        unsubs.push(store.subscribe('screen', (nextScreen) => {
            syncActiveState();
            if (active && nextScreen !== prevScreen && nextScreen !== 'playing') {
                triggerScreenSweep();
            }
            prevScreen = nextScreen;
        }));
        unsubs.push(store.subscribe('settings', syncActiveState));
    }

    return {
        triggerBurst,
        triggerScreenSweep,
        destroy() {
            active = false;
            if (rafId) cancelAnimationFrame(rafId);
            window.removeEventListener('resize', resize);
            document.removeEventListener('pointerdown', onPointerDown, true);
            document.removeEventListener('pointerover', onPointerOver, true);
            window.removeEventListener('pointermove', onPointerMove);
            window.removeEventListener('pointerleave', onPointerLeave);
            unsubs.forEach((u) => u());
            canvas.remove();
        }
    };
}
