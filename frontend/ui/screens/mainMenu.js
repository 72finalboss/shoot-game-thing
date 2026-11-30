import {
    createButton,
    createGlassPanel,
    createKeyCap,
    createRankBadge
} from '../components/index.js';
import { getRankMeta } from '../constants.js';
import { getGamemodeById } from '../modes.js';

export function createMainMenuScreen(store, bridge, simulator) {
    const el = document.createElement('div');
    el.className = 'ui-screen-view ui-main-menu';
    el.id = 'ui-screen-menu';
    el.hidden = true;

    const rail = document.createElement('div');
    rail.className = 'ui-mm-rail';
    rail.addEventListener('mousedown', (e) => e.stopPropagation());

    const stack = document.createElement('div');
    stack.className = 'ui-mm-stack';

    function startQueue() {
        const cur = store.getState();
        if (!cur.queueModeSelected) return;
        if (cur.playMode !== 'multiplayer') {
            // Singleplayer deploys instantly without matchmaking queue
            if (typeof window === 'undefined' || !window.BRBridge) {
                simulator.start();
            } else {
                simulator.stop();
            }
            bridge.enterMatch();
            return;
        }
        store.setState({
            queue: { ...cur.queue, active: true, elapsedSeconds: 0, status: 'SEARCHING FOR MATCH' }
        });
        store.setScreen('queue');
    }

    const init = store.getState();
    const initMode = getGamemodeById(init.mode);
    const initRankMeta = getRankMeta(init.rank.tier, init.rank.division);

    const btnDeploy = createButton({
        label: 'DEPLOY',
        subtitle: `PLAY · ${initMode.name}`,
        variant: 'primary',
        size: 'lg',
        fullWidth: true,
        icon: 'play',
        keyCap: 'ENTER',
        onClick: startQueue
    });

    const btnMode = createButton({
        label: 'QUEUE MODE',
        subtitle: initMode.name,
        size: 'lg',
        fullWidth: true,
        icon: 'layers',
        keyCap: 'Q',
        onClick: () => store.setScreen('modeSelect')
    });

    const btnRooms = createButton({
        label: 'CUSTOM ROOMS',
        subtitle: 'CREATE / JOIN ROOM',
        size: 'lg',
        fullWidth: true,
        icon: 'users',
        keyCap: 'C',
        onClick: () => store.openRooms('join')
    });

    const initLoadoutWeapon = init.loadout?.weapons?.[init.loadout?.activeWeapon] || { name: 'AN-94 ABAKAN' };
    const btnLoadout = createButton({
        label: 'LOADOUT',
        subtitle: initLoadoutWeapon.name,
        size: 'lg',
        fullWidth: true,
        icon: 'crosshair',
        keyCap: 'L',
        onClick: () => store.setScreen('loadout')
    });

    const btnShop = createButton({
        label: 'SHOP',
        subtitle: 'CRATES & COLLECTIONS',
        size: 'lg',
        fullWidth: true,
        icon: 'shopping-bag',
        keyCap: 'B',
        onClick: () => store.setScreen('shop')
    });

    const btnPass = createButton({
        label: 'BATTLE PASS',
        subtitle: `TIER ${init.battlePass.level} · ${init.battlePass.xp} / ${init.battlePass.xpToNext} XP`,
        size: 'lg',
        fullWidth: true,
        icon: 'zap',
        keyCap: 'P',
        onClick: () => store.setScreen('battlePass')
    });

    const btnSettings = createButton({
        label: 'SETTINGS',
        subtitle: 'CONTROLS · VIDEO · AUDIO · HUD',
        size: 'lg',
        fullWidth: true,
        icon: 'settings',
        keyCap: 'O',
        onClick: () => store.setScreen('settings')
    });

    const divider = document.createElement('div');
    divider.className = 'ui-mm-divider';

    stack.append(btnDeploy, btnMode, btnRooms, divider, btnLoadout, btnShop, btnPass, btnSettings);

    // Bottom Operator Strip (clickable -> Operator Profile UI)
    const opPanel = createGlassPanel({ chamfer: true, compact: true });
    opPanel.el.classList.add('ui-mm-operator', 'ui-mm-operator--btn');
    opPanel.el.setAttribute('role', 'button');
    opPanel.el.setAttribute('tabindex', '0');
    opPanel.el.setAttribute('aria-label', 'Open Operator Profile');
    opPanel.el.addEventListener('click', () => store.setScreen('profile'));
    opPanel.el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            store.setScreen('profile');
        }
    });

    let badgeEl = createRankBadge({
        tier: init.rank.tier,
        division: init.rank.division,
        size: 36,
        showLabel: false
    });
    const opBadgeSlot = document.createElement('div');
    opBadgeSlot.appendChild(badgeEl);

    const opMeta = document.createElement('div');
    opMeta.className = 'ui-mm-op-meta';
    const opHead = document.createElement('div');
    opHead.className = 'ui-mm-op-head';
    const opName = document.createElement('span');
    opName.className = 'ui-mm-op-name';
    opName.textContent = init.playerProfile?.name || 'OPERATIVE';
    const opTier = document.createElement('span');
    opTier.className = 'ui-mm-op-tier';
    opHead.append(opName, opTier);

    const opTrack = document.createElement('div');
    opTrack.className = 'ui-mm-op-track';
    const opFill = document.createElement('div');
    opFill.className = 'ui-mm-op-fill';
    opTrack.appendChild(opFill);
    opMeta.append(opHead, opTrack);

    opPanel.body.append(opBadgeSlot, opMeta);
    rail.append(stack, opPanel.el);

    // Bottom-right subtle keycap guide
    const hints = document.createElement('div');
    hints.className = 'ui-mm-footer-hints';
    [
        ['ENTER', 'DEPLOY'],
        ['Q', 'MODE'],
        ['O', 'SETTINGS']
    ].forEach(([k, lbl]) => {
        const item = document.createElement('span');
        item.className = 'ui-mm-hint';
        const txt = document.createElement('span');
        txt.textContent = lbl;
        item.append(createKeyCap(k), txt);
        hints.appendChild(item);
    });

    el.append(rail, hints);

    function renderOperator(rank) {
        const meta = getRankMeta(rank.tier, rank.division);
        opBadgeSlot.textContent = '';
        badgeEl = createRankBadge({
            tier: rank.tier,
            division: rank.division,
            size: 36,
            showLabel: false
        });
        opBadgeSlot.appendChild(badgeEl);
        opTier.textContent = `${meta.fullLabel} · ${rank.points}/${rank.nextTierThreshold} RP`;
        const frac = Math.max(0, Math.min(1, rank.points / (rank.nextTierThreshold || 100)));
        opFill.style.transform = `scaleX(${frac})`;
    }

    function renderMode() {
        const s = store.getState();
        const mode = getGamemodeById(s.mode);
        const ready = Boolean(s.queueModeSelected);
        const pmTag = s.playMode === 'multiplayer' ? 'MULTIPLAYER' : 'VS BOTS';
        btnDeploy.buttonEl.disabled = !ready;
        btnDeploy.setSubtitle(ready ? `PLAY · ${mode.name}` : 'SELECT QUEUE MODE FIRST');
        btnMode.setSubtitle(ready ? `${mode.name} · ${pmTag}` : 'CHOOSE GAMEMODE TO UNLOCK DEPLOY');
    }

    function renderPass(bp) {
        btnPass.setSubtitle(`TIER ${bp.level} · ${bp.xp} / ${bp.xpToNext} XP`);
    }

    function renderLoadoutSummary(lo) {
        const w = lo?.weapons?.[lo?.activeWeapon];
        if (w) btnLoadout.setSubtitle(w.name);
    }

    renderOperator(init.rank);
    renderMode();
    renderPass(init.battlePass);
    renderLoadoutSummary(init.loadout);

    const unsubs = [
        store.subscribe('mode', renderMode),
        store.subscribe('playMode', renderMode),
        store.subscribe('queueModeSelected', renderMode),
        store.subscribe('rank', renderOperator),
        store.subscribe('battlePass', renderPass),
        store.subscribe('loadout', renderLoadoutSummary),
        store.subscribe('playerProfile', (p) => {
            if (p?.name) opName.textContent = p.name;
        })
    ];

    // Subtle mouse parallax (±6px, disabled under reduced motion or non-menu screens)
    const onMouseMove = (e) => {
        const s = store.getState();
        if (s.screen !== 'menu' || s.settings?.reducedMotion) return;
        if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const nx = ((e.clientX / (window.innerWidth || 1440)) - 0.5) * 2;
        const ny = ((e.clientY / (window.innerHeight || 900)) - 0.5) * 2;
        rail.style.setProperty('--px', `${(-nx * 6).toFixed(2)}px`);
        rail.style.setProperty('--py', `${(-ny * 4).toFixed(2)}px`);
    };
    window.addEventListener('mousemove', onMouseMove, { passive: true });

    return {
        el,
        onEnter() {
            rail.style.setProperty('--px', '0px');
            rail.style.setProperty('--py', '0px');
        },
        handleKey(e) {
            const key = e.key.toLowerCase();
            if (e.key === 'Enter') {
                const tag = document.activeElement?.tagName;
                if (tag === 'BUTTON' && document.activeElement !== btnDeploy.buttonEl) return false;
                if (!store.getState().queueModeSelected) return false;
                e.preventDefault();
                startQueue();
                return true;
            }
            if (key === 'q') {
                e.preventDefault();
                store.setScreen('modeSelect');
                return true;
            }
            if (key === 'c') {
                e.preventDefault();
                store.openRooms('join');
                return true;
            }
            if (key === 'o') {
                e.preventDefault();
                store.setScreen('settings');
                return true;
            }
            if (key === 'l') {
                e.preventDefault();
                store.setScreen('loadout');
                return true;
            }
            if (key === 'r') {
                e.preventDefault();
                store.setScreen('ranked');
                return true;
            }
            if (key === 'b') {
                e.preventDefault();
                store.setScreen('shop');
                return true;
            }
            if (key === 'p') {
                e.preventDefault();
                store.setScreen('battlePass');
                return true;
            }
            return false;
        },
        destroy() {
            window.removeEventListener('mousemove', onMouseMove);
            unsubs.forEach((u) => u());
            el.remove();
        }
    };
}
