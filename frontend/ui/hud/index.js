import { createKeyCap } from '../components/index.js';
import { getHudConfig } from '../hudConfig.js';
import { hfState } from '../store.js';

const COMPASS_POINTS = [
    'N', '015', '030', 'NE', '060', '075',
    'E', '105', '120', 'SE', '150', '165',
    'S', '195', '210', 'SW', '240', '255',
    'W', '285', '300', 'NW', '330', '345'
];
const MARK_WIDTH = 32; // px per 15 deg
const PX_PER_DEG = MARK_WIDTH / 15;
const CYCLE_PX = COMPASS_POINTS.length * MARK_WIDTH; // 768px per 360 deg

function formatTime(sec) {
    const clamped = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(clamped / 60);
    const s = clamped % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function mountHUD(rootEl, store, bridge) {
    const cleanups = [];
    const idleTimers = new Map();

    function bumpIdle(widgetEl, key) {
        if (!widgetEl) return;
        widgetEl.classList.remove('ui-hud-widget--idle');
        if (idleTimers.has(key)) clearTimeout(idleTimers.get(key));
        idleTimers.set(key, setTimeout(() => {
            if (widgetEl.classList.contains('ui-hud-low') || widgetEl.classList.contains('ui-ammo--reloading')) return;
            widgetEl.classList.add('ui-hud-widget--idle');
        }, 4500));
    }

    const layer = document.createElement('div');
    layer.className = 'ui-hud-layer';
    layer.id = 'ui-hud-layer';

    const scrimEl = document.createElement('div');
    scrimEl.className = 'ui-scrim';
    scrimEl.id = 'ui-root-scrim';

    const lowHpVigEl = document.createElement('div');
    lowHpVigEl.className = 'ui-low-hp-vignette';
    lowHpVigEl.id = 'ui-low-hp-vignette';

    // 1. Anchors
    const anchorTL = document.createElement('div');
    anchorTL.className = 'ui-hud-anchor ui-hud-anchor--tl';
    const anchorTC = document.createElement('div');
    anchorTC.className = 'ui-hud-anchor ui-hud-anchor--tc';
    const anchorTR = document.createElement('div');
    anchorTR.className = 'ui-hud-anchor ui-hud-anchor--tr';
    const anchorBL = document.createElement('div');
    anchorBL.className = 'ui-hud-anchor ui-hud-anchor--bl';
    const anchorBC = document.createElement('div');
    anchorBC.className = 'ui-hud-anchor ui-hud-anchor--bc';
    const anchorBR = document.createElement('div');
    anchorBR.className = 'ui-hud-anchor ui-hud-anchor--br';

    // 2. Real In-Game Minimap (reparented from #minimap in #hud into top-left V2 anchor)
    const minimapEl = document.createElement('div');
    minimapEl.className = 'ui-minimap-host ui-hud-widget';
    let liveMinimapEl = typeof document !== 'undefined' ? document.getElementById('minimap') : null;
    const origMinimapParent = liveMinimapEl ? liveMinimapEl.parentElement : null;
    const origMinimapNext = liveMinimapEl ? liveMinimapEl.nextSibling : null;
    if (!liveMinimapEl) {
        liveMinimapEl = document.createElement('div');
        liveMinimapEl.id = 'minimap';
        liveMinimapEl.innerHTML = `
            <canvas id="minimap-canvas"></canvas>
            <div class="move-cooldowns">
                <span id="cd-slide" class="ready">SLIDE READY</span>
                <span id="cd-dive" class="ready">DIVE READY</span>
            </div>
        `;
    }
    minimapEl.appendChild(liveMinimapEl);
    anchorTL.appendChild(minimapEl);

    // 3. Compass, Timer, Mode Widget & Status Banner (top-center)
    const compassEl = document.createElement('div');
    compassEl.className = 'ui-hud-chamfer ui-compass ui-hud-widget';
    const compassTape = document.createElement('div');
    compassTape.className = 'ui-compass__tape';
    // Duplicate cycle 3x so -360..720 wraps smoothly without jumps
    for (let rep = 0; rep < 3; rep++) {
        COMPASS_POINTS.forEach((lbl) => {
            const m = document.createElement('span');
            const isCard = lbl === 'N' || lbl === 'E' || lbl === 'S' || lbl === 'W';
            m.className = 'ui-compass__mark' + (isCard ? ' ui-compass__mark--cardinal' : '');
            m.textContent = lbl;
            compassTape.appendChild(m);
        });
    }
    const compassCaret = document.createElement('div');
    compassCaret.className = 'ui-compass__caret';
    const compassDeg = document.createElement('span');
    compassDeg.className = 'ui-compass__deg';
    compassEl.append(compassTape, compassCaret, compassDeg);

    const timerEl = document.createElement('div');
    timerEl.className = 'ui-hud-chamfer ui-timer';

    const modeWidgetEl = document.createElement('div');
    modeWidgetEl.className = 'ui-hud-chamfer ui-mode-widget';

    const streakEl = document.createElement('div');
    streakEl.className = 'ui-hud-chamfer ui-streak-pill';
    streakEl.hidden = true;

    const bannerEl = document.createElement('div');
    bannerEl.className = 'ui-hud-chamfer ui-status-banner';
    bannerEl.hidden = true;

    anchorTC.append(compassEl, timerEl, modeWidgetEl, streakEl, bannerEl);

    // 4. Kill Feed (top-right)
    const killFeedEl = document.createElement('div');
    killFeedEl.className = 'ui-killfeed';
    anchorTR.appendChild(killFeedEl);

    // 5. Health & Armor (bottom-left)
    const vitalsEl = document.createElement('div');
    vitalsEl.className = 'ui-hud-chamfer ui-vitals ui-hud-widget';
    const vMeta = document.createElement('div');
    vMeta.className = 'ui-vitals__meta';
    const vLabel = document.createElement('span');
    vLabel.className = 'ui-label';
    vLabel.textContent = 'HEALTH';
    const vArmorNum = document.createElement('span');
    vArmorNum.className = 'ui-vitals__armor-num';
    vArmorNum.hidden = true;
    vMeta.append(vLabel, vArmorNum);

    const vHpNum = document.createElement('div');
    vHpNum.className = 'ui-vitals__hp';

    const vBars = document.createElement('div');
    vBars.className = 'ui-vitals__bars';
    const hpTrack = document.createElement('div');
    hpTrack.className = 'ui-vitals__track';
    const hpGhost = document.createElement('div');
    hpGhost.className = 'ui-vitals__ghost';
    const hpFill = document.createElement('div');
    hpFill.className = 'ui-vitals__fill';
    hpTrack.append(hpGhost, hpFill);

    const armorTrack = document.createElement('div');
    armorTrack.className = 'ui-vitals__armor-track';
    armorTrack.hidden = true;
    const armorFill = document.createElement('div');
    armorFill.className = 'ui-vitals__armor-fill';
    armorTrack.appendChild(armorFill);

    vBars.append(hpTrack, armorTrack);
    vitalsEl.append(vMeta, vHpNum, vBars);
    anchorBL.appendChild(vitalsEl);

    // 6. Interaction Prompt (bottom-center)
    const interactEl = document.createElement('div');
    interactEl.className = 'ui-hud-chamfer ui-interact';
    interactEl.hidden = true;
    const interactKeyWrap = document.createElement('span');
    const interactLabel = document.createElement('span');
    interactEl.append(interactKeyWrap, interactLabel);
    anchorBC.appendChild(interactEl);

    // 7. Tactical Utility Strip + Ammo & Weapon (bottom-right)
    const utilStripEl = document.createElement('div');
    utilStripEl.className = 'ui-util-strip';
    utilStripEl.hidden = true;

    const ammoEl = document.createElement('div');
    ammoEl.className = 'ui-hud-chamfer ui-ammo ui-hud-widget';
    const aMeta = document.createElement('div');
    aMeta.className = 'ui-ammo__meta';
    const aWeapon = document.createElement('span');
    aWeapon.className = 'ui-label ui-ammo__weapon';
    const aMode = document.createElement('span');
    aMode.className = 'ui-ammo__mode';
    aMeta.append(aWeapon, aMode);

    const aCounts = document.createElement('div');
    aCounts.className = 'ui-ammo__counts';
    const aClip = document.createElement('span');
    aClip.className = 'ui-ammo__clip';
    const aSep = document.createElement('span');
    aSep.className = 'ui-ammo__sep';
    aSep.textContent = '/';
    const aReserve = document.createElement('span');
    aReserve.className = 'ui-ammo__reserve';
    aCounts.append(aClip, aSep, aReserve);

    const aTrack = document.createElement('div');
    aTrack.className = 'ui-ammo__track';
    const aFill = document.createElement('div');
    aFill.className = 'ui-ammo__fill';
    aTrack.appendChild(aFill);
    ammoEl.append(aMeta, aCounts, aTrack);
    anchorBR.append(utilStripEl, ammoEl);

    // 8. Center Reticle Cluster (Crosshair + HitMarker + DamageDir)
    const reticleLayer = document.createElement('div');
    reticleLayer.className = 'ui-reticle-layer';

    const crosshairEl = document.createElement('div');
    crosshairEl.className = 'ui-crosshair';
    crosshairEl.id = 'ui-crosshair';
    crosshairEl.innerHTML = `
        <span class="ui-ch-dot"></span>
        <span class="ui-ch-arm ui-ch-arm--top"></span>
        <span class="ui-ch-arm ui-ch-arm--bottom"></span>
        <span class="ui-ch-arm ui-ch-arm--left"></span>
        <span class="ui-ch-arm ui-ch-arm--right"></span>
        <span class="ui-ch-circle"></span>
    `;

    const hitMarkerEl = document.createElement('div');
    hitMarkerEl.className = 'ui-hitmarker';
    hitMarkerEl.id = 'ui-hitmarker';
    hitMarkerEl.innerHTML = `
        <span class="ui-hm-tick ui-hm-tick--tl"></span>
        <span class="ui-hm-tick ui-hm-tick--tr"></span>
        <span class="ui-hm-tick ui-hm-tick--bl"></span>
        <span class="ui-hm-tick ui-hm-tick--br"></span>
    `;

    const damageDirEl = document.createElement('div');
    damageDirEl.className = 'ui-damage-dir';
    damageDirEl.id = 'ui-damage-dir';
    const dmgSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    dmgSvg.setAttribute('viewBox', '0 0 180 180');
    dmgSvg.setAttribute('aria-hidden', 'true');
    const dmgArcEls = [];
    for (let i = 0; i < 4; i++) {
        const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
        g.setAttribute('opacity', '0');
        const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        path.setAttribute('d', 'M 54 18 A 76 76 0 0 1 126 18');
        path.setAttribute('fill', 'none');
        path.setAttribute('stroke', '#FF3B4E');
        path.setAttribute('stroke-width', '5');
        path.setAttribute('stroke-linecap', 'round');
        const arrow = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
        arrow.setAttribute('points', '90,4 96,15 84,15');
        arrow.setAttribute('fill', '#FF3B4E');
        g.append(path, arrow);
        dmgSvg.appendChild(g);
        dmgArcEls.push({ g, path });
    }
    damageDirEl.appendChild(dmgSvg);

    const reloadRingEl = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    reloadRingEl.setAttribute('class', 'ui-reload-ring');
    reloadRingEl.setAttribute('viewBox', '0 0 44 44');
    reloadRingEl.setAttribute('aria-hidden', 'true');
    const reloadTrack = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    reloadTrack.setAttribute('class', 'ui-reload-ring__track');
    reloadTrack.setAttribute('cx', '22'); reloadTrack.setAttribute('cy', '22'); reloadTrack.setAttribute('r', '18');
    const reloadProg = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    reloadProg.setAttribute('class', 'ui-reload-ring__prog');
    reloadProg.setAttribute('cx', '22'); reloadProg.setAttribute('cy', '22'); reloadProg.setAttribute('r', '18');
    reloadRingEl.append(reloadTrack, reloadProg);

    reticleLayer.append(damageDirEl, reloadRingEl, crosshairEl, hitMarkerEl);

    // 9. Scoreboard (hold TAB)
    const scoreboardWrap = document.createElement('div');
    scoreboardWrap.className = 'ui-scoreboard-wrap';
    scoreboardWrap.id = 'ui-scoreboard';
    scoreboardWrap.hidden = true;
    const scoreboardCard = document.createElement('div');
    scoreboardCard.className = 'ui-hud-chamfer ui-scoreboard';
    const sbInner = document.createElement('div');
    sbInner.className = 'ui-sb__inner';
    const sbHead = document.createElement('div');
    sbHead.className = 'ui-sb__head';
    const sbTitle = document.createElement('span');
    sbTitle.className = 'ui-label';
    sbTitle.style.color = 'var(--ink-primary)';
    const sbHint = document.createElement('div');
    sbHint.className = 'ui-row-hint';
    sbHint.style.display = 'inline-flex';
    sbHint.style.alignItems = 'center';
    sbHint.style.gap = '6px';
    const sbHintText = document.createElement('span');
    sbHintText.className = 'ui-label';
    sbHintText.textContent = 'HOLD TO VIEW';
    sbHint.append(createKeyCap('TAB'), sbHintText);
    sbHead.append(sbTitle, sbHint);

    const sbTable = document.createElement('div');
    sbTable.className = 'ui-sb__table';
    sbInner.append(sbHead, sbTable);
    scoreboardCard.appendChild(sbInner);
    scoreboardWrap.appendChild(scoreboardCard);

    layer.append(lowHpVigEl, anchorTL, anchorTC, anchorTR, anchorBL, anchorBC, anchorBR, reticleLayer, scoreboardWrap);
    rootEl.append(scrimEl, layer);

    // ---------- Widget Renderers (called ONLY when their slice changes) ----------
    function renderVisibility(visible) {
        layer.hidden = !visible;
        scrimEl.hidden = !visible;
        if (!visible) lowHpVigEl.classList.remove('active');
        if (visible) {
            bumpIdle(vitalsEl, 'vitals');
            bumpIdle(ammoEl, 'ammo');
            bumpIdle(compassEl, 'compass');
            bumpIdle(minimapEl, 'minimap');
        }
        store.incrementHudRenderCount();
    }

    function renderSettings(settings) {
        const hudScale = String(settings.hudScale ?? 1);
        const hudOpacity = String(settings.hudOpacity ?? 1);
        layer.style.setProperty('--hud-scale', hudScale);
        layer.style.setProperty('--hud-opacity', hudOpacity);
        if (typeof document !== 'undefined' && document.documentElement) {
            document.documentElement.style.setProperty('--hud-scale', hudScale);
            document.documentElement.style.setProperty('--hud-opacity', hudOpacity);
        }
        const ch = settings.crosshair || {};
        crosshairEl.dataset.shape = ch.shape || 'cross';
        crosshairEl.dataset.outline = String(ch.outline !== false);
        crosshairEl.dataset.dot = String(ch.centerDot !== false);
        crosshairEl.style.setProperty('--ch-color', ch.color || '#FFFFFF');
        crosshairEl.style.setProperty('--ch-size', `${ch.size ?? 7}px`);
        crosshairEl.style.setProperty('--ch-gap', `${ch.gap ?? 4}px`);
        crosshairEl.style.setProperty('--ch-thick', `${ch.thickness ?? 2}px`);
        crosshairEl.style.setProperty('--ch-opacity', String(ch.opacity ?? 0.92));
        store.incrementHudRenderCount();
    }

    let prevHpRatio = 1;
    function renderVitals(health, armor, maxHealth, maxArmor) {
        const clampedHp = Math.max(0, Math.round(health));
        const hpRatio = Math.max(0, Math.min(1, clampedHp / (maxHealth || 100)));
        vHpNum.textContent = String(clampedHp);
        hpFill.style.transform = `scaleX(${hpRatio.toFixed(3)})`;
        if (hpRatio > prevHpRatio) {
            hpGhost.style.transition = 'none';
            hpGhost.style.transform = `scaleX(${hpRatio.toFixed(3)})`;
            void hpGhost.offsetWidth;
            hpGhost.style.transition = '';
        } else {
            hpGhost.style.transform = `scaleX(${hpRatio.toFixed(3)})`;
        }
        prevHpRatio = hpRatio;
        vitalsEl.classList.toggle('ui-hud-warn', clampedHp > 30 && clampedHp <= 50);
        vitalsEl.classList.toggle('ui-hud-low', clampedHp <= 30);
        lowHpVigEl.classList.toggle('active', clampedHp > 0 && clampedHp <= 30 && !layer.hidden);

        const armVal = Math.max(0, Math.round(armor || 0));
        const armMax = Math.max(1, Math.round(maxArmor || 100));
        const showArmor = armVal > 0 || (maxArmor || 0) > 0;
        armorTrack.hidden = !showArmor;
        vArmorNum.hidden = !showArmor;
        if (showArmor) {
            vArmorNum.textContent = `ARM ${armVal}`;
            armorFill.style.transform = `scaleX(${Math.max(0, Math.min(1, armVal / armMax)).toFixed(3)})`;
        }

        bumpIdle(vitalsEl, 'vitals');
        store.incrementHudRenderCount();
    }

    function renderAmmo(ammo, maxAmmo, reserve, weaponName, fireMode, isReloading) {
        aWeapon.textContent = weaponName;
        aMode.textContent = isReloading ? 'RELOADING' : fireMode;
        aClip.textContent = String(ammo).padStart(2, '0');
        aReserve.textContent = String(reserve);
        ammoEl.classList.toggle('ui-ammo--reloading', Boolean(isReloading));
        const lowThreshold = Math.max(4, Math.floor((maxAmmo || 30) * 0.25));
        ammoEl.classList.toggle('ui-hud-low', ammo <= lowThreshold && !isReloading);
        if (!isReloading) {
            aFill.style.transformOrigin = 'right';
            const frac = Math.max(0, Math.min(1, ammo / (maxAmmo || 1)));
            aFill.style.transform = `scaleX(${frac})`;
        } else {
            aFill.style.transformOrigin = 'left';
        }
        bumpIdle(ammoEl, 'ammo');
        store.incrementHudRenderCount();
    }

    function renderUtilities(utilities) {
        const list = Array.isArray(utilities) ? utilities : [];
        if (list.length === 0) {
            utilStripEl.hidden = true;
            utilStripEl.textContent = '';
            return;
        }
        utilStripEl.hidden = false;
        utilStripEl.textContent = '';
        list.forEach((u) => {
            const slot = document.createElement('div');
            slot.className = 'ui-hud-chamfer ui-util-slot'
                + (u.active ? ' ui-util-slot--active' : '')
                + ((u.count || 0) <= 0 ? ' ui-util-slot--empty' : '');

            const k = document.createElement('span');
            k.className = 'ui-util-slot__key';
            k.textContent = String(u.key || '');

            const n = document.createElement('span');
            n.className = 'ui-util-slot__name';
            n.textContent = String(u.name || u.id || '');

            const c = document.createElement('span');
            c.className = 'ui-util-slot__count';
            c.textContent = `×${u.count ?? 0}`;

            const cd = document.createElement('span');
            cd.className = 'ui-util-slot__cd';
            const cdRatio = Math.max(0, Math.min(1, Number(u.cooldownRatio) || 0));
            cd.style.transform = `scaleX(${cdRatio.toFixed(3)})`;

            slot.append(k, n, c, cd);
            utilStripEl.appendChild(slot);
        });
        store.incrementHudRenderCount();
    }

    function renderStreak(killStreak) {
        const n = Math.max(0, Number(killStreak) || 0);
        if (n < 2) {
            streakEl.hidden = true;
            return;
        }
        streakEl.hidden = false;
        streakEl.classList.toggle('ui-streak-pill--hot', n >= 5);
        streakEl.textContent = `STREAK ${n}×`;
        store.incrementHudRenderCount();
    }

    function renderCrosshairVisibility(isHidden) {
        crosshairEl.classList.toggle('ui-crosshair--hidden', Boolean(isHidden));
    }

    function renderTimer(timerSeconds) {
        timerEl.textContent = formatTime(timerSeconds);
        timerEl.classList.toggle('ui-timer--urgent', timerSeconds > 0 && timerSeconds <= 10);
        store.incrementHudRenderCount();
    }

    function renderModeWidget(mode, modeData) {
        const cfg = getHudConfig(mode);
        modeWidgetEl.textContent = '';

        const md = modeData || {};
        if (cfg.modeWidget === 'teamScore') {
            const d = md.tdm || {};
            modeWidgetEl.innerHTML = `
                <span>ALPHA <strong class="ui-mode-widget__score">${d.scoreAlpha ?? 0}</strong></span>
                <span class="ui-mode-widget__div"></span>
                <span class="ui-mode-widget__muted">TDM // ${d.targetScore ?? 100}</span>
                <span class="ui-mode-widget__div"></span>
                <span><strong class="ui-mode-widget__score">${d.scoreBravo ?? 0}</strong> BRAVO</span>
            `;
        } else if (cfg.modeWidget === 'tacticalObj') {
            const d = md.tactical || {};
            const obj = d.bombState === 'planted' ? `PLANTED ${d.bombTimer}S` : `SITE ${d.site || 'A'}`;
            modeWidgetEl.innerHTML = `
                <span>ALPHA <strong class="ui-mode-widget__score">${d.scoreAlpha ?? 0}</strong></span>
                <span class="ui-mode-widget__div"></span>
                <span class="ui-mode-widget__muted">RND ${d.round ?? 1} · ${obj} · $${d.credits ?? 0}</span>
                <span class="ui-mode-widget__div"></span>
                <span><strong class="ui-mode-widget__score">${d.scoreBravo ?? 0}</strong> BRAVO</span>
            `;
        } else if (cfg.modeWidget === 'brStatus') {
            const d = md.br || {};
            modeWidgetEl.innerHTML = `
                <span>ALIVE <strong>${d.alive ?? 0}/${d.total ?? 24}</strong></span>
                <span class="ui-mode-widget__div"></span>
                <span class="ui-mode-widget__muted">ZONE ${d.zonePhase ?? 1} · ${formatTime(d.zoneTimer ?? 0)}</span>
                <span class="ui-mode-widget__div"></span>
                <span>KILLS <strong>${d.kills ?? 0}</strong></span>
            `;
        } else if (cfg.modeWidget === 'coopWave') {
            const d = md.coop || {};
            modeWidgetEl.innerHTML = `
                <span>WAVE <strong>${String(d.wave ?? 1).padStart(2, '0')}/${d.totalWaves ?? 10}</strong></span>
                <span class="ui-mode-widget__div"></span>
                <span class="ui-mode-widget__muted">HOSTILES ${d.enemiesRemaining ?? 0}</span>
                <span class="ui-mode-widget__div"></span>
                <span>CORE <strong>${d.objectiveHp ?? 100}%</strong></span>
            `;
        } else if (cfg.modeWidget === 'gunGame') {
            const d = md.ffa || {};
            const cap = d.scoreCap ?? 32;
            const nextLabel = d.nextWeapon ? `NEXT ${d.nextWeapon}` : 'FINAL';
            modeWidgetEl.innerHTML = `
                <span>TIER <strong>${d.myKills ?? 1}/${cap}</strong></span>
                <span class="ui-mode-widget__div"></span>
                <span class="ui-mode-widget__muted">#${d.rank ?? 1}/${d.totalPlayers ?? 12} · ${nextLabel}</span>
                <span class="ui-mode-widget__div"></span>
                <span>LEAD <strong>${d.leaderName ?? 'VORTEX'} ${d.leaderKills ?? 1}</strong></span>
            `;
        } else {
            const d = md.ffa || {};
            modeWidgetEl.innerHTML = `
                <span>RANK <strong>#${d.rank ?? 1}</strong>/${d.totalPlayers ?? 12}</span>
                <span class="ui-mode-widget__div"></span>
                <span class="ui-mode-widget__muted">YOU ${d.myKills ?? 0} · LEAD ${d.leaderName ?? 'VORTEX'} ${d.leaderKills ?? 0}</span>
            `;
        }
        bumpIdle(compassEl, 'compass');
        bumpIdle(minimapEl, 'minimap');
        store.incrementHudRenderCount();
    }

    const kfRowCache = new Map();
    function renderKillFeed(list) {
        const items = (list || []).slice(0, 5);
        const nextIds = new Set(items.map((it) => it.id));
        kfRowCache.forEach((node, id) => {
            if (!nextIds.has(id)) {
                node.remove();
                kfRowCache.delete(id);
            }
        });
        items.forEach((item) => {
            let row = kfRowCache.get(item.id);
            if (!row) {
                row = document.createElement('div');
                row.className = 'ui-hud-chamfer ui-kf-row ui-kf-row--enter' + (item.isSelf ? ' ui-kf-row--self' : '');
                const k = document.createElement('span');
                k.className = 'ui-kf-killer';
                k.textContent = item.isSelf ? `[ YOU ] ${item.killer}` : item.killer;
                row.appendChild(k);
                if (item.weapon || item.victim) {
                    const w = document.createElement('span');
                    w.className = 'ui-kf-weapon';
                    w.textContent = `[${item.weapon || 'KILL'}]`;
                    row.appendChild(w);
                    if (item.headshot) {
                        const hs = document.createElement('span');
                        hs.className = 'ui-kf-hs';
                        hs.textContent = 'HS';
                        row.appendChild(hs);
                    }
                    if (item.victim) {
                        const v = document.createElement('span');
                        v.className = 'ui-kf-victim';
                        v.textContent = item.victim;
                        row.appendChild(v);
                    }
                }
                kfRowCache.set(item.id, row);
            }
            killFeedEl.appendChild(row);
        });
        store.incrementHudRenderCount();
    }

    function renderInteraction(prompt) {
        if (!prompt) {
            interactEl.hidden = true;
            store.incrementHudRenderCount();
            return;
        }
        interactKeyWrap.textContent = '';
        interactKeyWrap.appendChild(createKeyCap(prompt.key || 'F'));
        interactLabel.textContent = prompt.label || 'INTERACT';
        interactEl.hidden = false;
        store.incrementHudRenderCount();
    }

    function renderBanner(banner) {
        if (!banner) {
            bannerEl.hidden = true;
            return;
        }
        bannerEl.textContent = banner.text || '';
        bannerEl.classList.toggle('ui-status-banner--accent', Boolean(banner.accent));
        bannerEl.hidden = false;
    }

    function renderScoreboard(open, mode, rows) {
        scoreboardWrap.hidden = !open;
        if (!open) {
            store.incrementHudRenderCount();
            return;
        }
        const cfg = getHudConfig(mode);
        sbTitle.textContent = `${cfg.label} // SCOREBOARD`;
        sbTable.textContent = '';

        const header = document.createElement('div');
        header.className = 'ui-sb__cols';
        header.innerHTML = '<span>OPERATIVE</span><span class="ui-sb__num">K</span><span class="ui-sb__num">D</span><span class="ui-sb__num">A</span><span class="ui-sb__num">SCORE</span><span class="ui-sb__num">PING</span>';
        sbTable.appendChild(header);

        const appendRows = (list) => {
            list.forEach((r) => {
                const rowEl = document.createElement('div');
                rowEl.className = 'ui-sb__row' + (r.isSelf ? ' ui-sb__row--self' : '');
                const nameSpan = document.createElement('span');
                nameSpan.textContent = r.isSelf ? `[ ${r.name} ]` : String(r.name || '');
                const makeNum = (val) => {
                    const sp = document.createElement('span');
                    sp.className = 'ui-sb__num';
                    sp.textContent = String(val);
                    return sp;
                };
                rowEl.append(
                    nameSpan,
                    makeNum(r.kills),
                    makeNum(r.deaths),
                    makeNum(r.assists),
                    makeNum(r.score),
                    makeNum(`${r.ping}MS`)
                );
                sbTable.appendChild(rowEl);
            });
        };

        if (cfg.teamBased) {
            const alpha = rows.filter((r) => r.team === 'alpha').sort((a, b) => b.score - a.score);
            const bravo = rows.filter((r) => r.team === 'bravo').sort((a, b) => b.score - a.score);
            const lA = document.createElement('div');
            lA.className = 'ui-sb__team-label';
            lA.textContent = 'ALPHA SQUAD';
            sbTable.appendChild(lA);
            appendRows(alpha);
            const div = document.createElement('div');
            div.className = 'ui-sb__divider';
            sbTable.appendChild(div);
            const lB = document.createElement('div');
            lB.className = 'ui-sb__team-label';
            lB.textContent = 'BRAVO SQUAD';
            sbTable.appendChild(lB);
            appendRows(bravo);
        } else {
            appendRows([...rows].sort((a, b) => b.score - a.score));
        }
        store.incrementHudRenderCount();
    }

    // ---------- Initial Paint + Selector Subscriptions ----------
    const init = store.getState();
    renderVisibility(init.hudVisible);
    renderSettings(init.settings);
    renderVitals(init.health, init.armor, init.maxHealth, init.maxArmor);
    renderAmmo(init.ammo, init.maxAmmo, init.reserve, init.weaponName, init.fireMode, init.isReloading);
    renderTimer(init.timerSeconds);
    renderModeWidget(init.mode, init.modeData);
    renderKillFeed(init.killFeed);
    renderInteraction(init.interactionPrompt);
    renderBanner(init.statusBanner);
    renderUtilities(init.utilities);
    renderStreak(init.killStreak);
    renderCrosshairVisibility(init.isADS);
    renderScoreboard(init.scoreboardOpen, init.mode, init.scoreboard);

    cleanups.push(
        store.subscribe((s) => s.hudVisible, renderVisibility),
        store.subscribe((s) => s.settings, renderSettings),
        store.subscribe((s) => s.isADS, renderCrosshairVisibility),
        store.subscribe((s) => s.utilities, renderUtilities),
        store.subscribe((s) => s.killStreak, renderStreak),
        store.subscribe(
            (s) => `${s.health}|${s.maxHealth}|${s.armor}|${s.maxArmor}`,
            () => {
                const s = store.getState();
                renderVitals(s.health, s.armor, s.maxHealth, s.maxArmor);
            }
        ),
        store.subscribe(
            (s) => `${s.ammo}|${s.maxAmmo}|${s.reserve}|${s.weaponName}|${s.fireMode}|${s.isReloading}`,
            () => {
                const s = store.getState();
                renderAmmo(s.ammo, s.maxAmmo, s.reserve, s.weaponName, s.fireMode, s.isReloading);
            }
        ),
        store.subscribe((s) => s.timerSeconds, renderTimer),
        store.subscribe(
            (s) => ({ mode: s.mode, modeData: s.modeData }),
            () => {
                const s = store.getState();
                renderModeWidget(s.mode, s.modeData);
            },
            (a, b) => a.mode === b.mode && a.modeData === b.modeData
        ),
        store.subscribe((s) => s.killFeed, renderKillFeed),
        store.subscribe((s) => s.interactionPrompt, renderInteraction),
        store.subscribe((s) => s.statusBanner, renderBanner),
        store.subscribe(
            (s) => ({ open: s.scoreboardOpen, mode: s.mode, rows: s.scoreboard }),
            () => {
                const s = store.getState();
                renderScoreboard(s.scoreboardOpen, s.mode, s.scoreboard);
            },
            (a, b) => a.open === b.open && a.mode === b.mode && a.rows === b.rows
        )
    );

    // ---------- Direct High-Frequency DOM Driver (ZERO store writes) ----------
    let lastCompassDeg = -999;
    let lastHitOpacity = -1;
    let lastDmgOpacity = -1;
    let lastSpreadPx = -1;

    cleanups.push(
        bridge.registerHFDriver((hf) => {
            const deg = Math.round(hf.headingDeg);
            if (deg !== lastCompassDeg) {
                lastCompassDeg = deg;
                const compassHalfW = (compassEl.clientWidth || 264) * 0.5;
                // Center North ('N' at index 0 of 2nd repetition = CYCLE_PX + MARK_WIDTH/2)
                const offset = -(CYCLE_PX + (MARK_WIDTH / 2) + (hf.headingDeg * PX_PER_DEG)) + compassHalfW;
                compassTape.style.transform = `translate3d(${offset.toFixed(1)}px, 0, 0)`;
                compassDeg.textContent = `${String(deg).padStart(3, '0')}°`;
            }

            const sp = Number(hf.crosshairSpread.toFixed(2));
            if (sp !== lastSpreadPx) {
                lastSpreadPx = sp;
                crosshairEl.style.setProperty('--ch-spread', `${sp}px`);
            }
            const wantHidden = Boolean(hf.crosshairHidden);
            if (crosshairEl.classList.contains('ui-crosshair--hidden') !== wantHidden) {
                crosshairEl.classList.toggle('ui-crosshair--hidden', wantHidden);
            }
            const reloadingNow = Boolean(store.getState().isReloading);
            if (reloadRingEl.classList.contains('active') !== reloadingNow) {
                reloadRingEl.classList.toggle('active', reloadingNow);
            }
            if (reloadingNow) {
                const rp = Math.max(0, Math.min(1, Number(hf.reloadProgress) || 0));
                aFill.style.transform = `scaleX(${rp.toFixed(3)})`;
                reloadProg.style.strokeDashoffset = (113.1 * (1 - rp)).toFixed(2);
            }

            const hmInt = Number(hf.hitMarker.intensity.toFixed(3));
            if (hmInt !== lastHitOpacity) {
                lastHitOpacity = hmInt;
                hitMarkerEl.style.opacity = String(hmInt);
                const scale = 1 + hmInt * 0.25;
                hitMarkerEl.style.transform = `translate(-50%, -50%) scale(${scale.toFixed(3)})`;
                hitMarkerEl.classList.toggle('ui-hm--kill', hf.hitMarker.kind === 'kill');
                hitMarkerEl.classList.toggle('ui-hm--headshot', hf.hitMarker.kind === 'headshot');
            }

            const arcs = Array.isArray(hf.damageArcs) ? hf.damageArcs : [];
            for (let i = 0; i < dmgArcEls.length; i++) {
                const slot = dmgArcEls[i];
                const arc = arcs[i];
                if (arc && arc.intensity > 0.01) {
                    slot.g.setAttribute('opacity', arc.intensity.toFixed(2));
                    slot.g.setAttribute('transform', `rotate(${arc.angleDeg.toFixed(1)}, 90, 90)`);
                    const sw = Math.min(8.5, 4.0 + (arc.amount || 15) * 0.08);
                    slot.path.setAttribute('stroke-width', sw.toFixed(1));
                } else {
                    slot.g.setAttribute('opacity', '0');
                }
            }
        })
    );

    // ---------- Hold TAB for Scoreboard ----------
    const onKeyDown = (e) => {
        if (e.code !== 'Tab') return;
        const s = store.getState();
        if (!s.hudVisible) return;
        const tag = e.target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        if (!s.scoreboardOpen) store.setState({ scoreboardOpen: true });
    };
    const onKeyUp = (e) => {
        if (e.code !== 'Tab') return;
        if (store.getState().scoreboardOpen) store.setState({ scoreboardOpen: false });
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp);
    cleanups.push(() => {
        document.removeEventListener('keydown', onKeyDown);
        document.removeEventListener('keyup', onKeyUp);
    });

    return {
        destroy() {
            idleTimers.forEach((t) => clearTimeout(t));
            idleTimers.clear();
            cleanups.forEach((fn) => fn());
            if (origMinimapParent && liveMinimapEl && liveMinimapEl.parentElement === minimapEl) {
                origMinimapParent.insertBefore(liveMinimapEl, origMinimapNext || null);
            }
            layer.remove();
            scrimEl.remove();
        }
    };
}
