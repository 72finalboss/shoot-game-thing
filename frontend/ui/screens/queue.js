import { createButton, createGlassPanel } from '../components/index.js';
import { getGamemodeById } from '../modes.js';

function formatMMSS(sec) {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function createQueueScreen(store, bridge, simulator) {
    const el = document.createElement('div');
    el.className = 'ui-screen-view ui-queue-screen';
    el.id = 'ui-screen-queue';
    el.hidden = true;

    const card = createGlassPanel({ chamfer: true, dense: true });
    card.el.classList.add('ui-queue-card');
    card.el.addEventListener('mousedown', (e) => e.stopPropagation());

    const head = document.createElement('div');
    head.className = 'ui-queue__head';
    const statusLbl = document.createElement('span');
    statusLbl.className = 'ui-label';
    statusLbl.style.color = 'var(--ink-primary)';
    statusLbl.textContent = 'MATCHMAKING // SEARCHING';
    const modeTag = document.createElement('span');
    modeTag.className = 'ui-label';
    head.append(statusLbl, modeTag);

    const timerRow = document.createElement('div');
    timerRow.className = 'ui-queue__timer-row';
    const elapsedEl = document.createElement('span');
    elapsedEl.className = 'ui-queue__elapsed';
    elapsedEl.textContent = '00:00';

    const metaCol = document.createElement('div');
    metaCol.className = 'ui-queue__meta';
    const estEl = document.createElement('span');
    const regEl = document.createElement('span');
    metaCol.append(estEl, regEl);
    timerRow.append(elapsedEl, metaCol);

    const mapsSummaryEl = document.createElement('div');
    mapsSummaryEl.className = 'ui-queue__maps';

    const scanTrack = document.createElement('div');
    scanTrack.className = 'ui-queue__scan-track';
    const scanBar = document.createElement('div');
    scanBar.className = 'ui-queue__scan-bar';
    scanTrack.appendChild(scanBar);

    let tickId = null;

    function stopQueueTimer() {
        if (tickId) {
            clearInterval(tickId);
            tickId = null;
        }
    }

    function cancelQueue() {
        stopQueueTimer();
        store.setState((s) => ({ queue: { ...s.queue, active: false, elapsedSeconds: 0 } }));
        store.setScreen('menu');
    }

    function deployNow() {
        stopQueueTimer();
        if (typeof window === 'undefined' || !window.BRBridge) {
            simulator.start();
        } else {
            simulator.stop();
        }
        bridge.enterMatch();
    }

    const foot = document.createElement('div');
    foot.className = 'ui-queue__foot';
    const cancelBtn = createButton({
        label: 'CANCEL',
        variant: 'ghost',
        keyCap: 'ESC',
        onClick: cancelQueue
    });
    const deployBtn = createButton({
        label: 'DEPLOY NOW',
        variant: 'primary',
        icon: 'play',
        keyCap: 'ENTER',
        onClick: deployNow
    });
    foot.append(cancelBtn, deployBtn);

    card.body.append(head, timerRow, mapsSummaryEl, scanTrack, foot);
    el.appendChild(card.el);

    function syncView() {
        const s = store.getState();
        const mode = getGamemodeById(s.mode);
        const pmTag = s.playMode === 'multiplayer' ? 'MULTIPLAYER' : 'VS BOTS';
        const queuedIds = s.selectedMapsByMode?.[mode.id] || mode.featuredMaps.map((m) => m.id);
        const queuedNames = mode.featuredMaps
            .filter((m) => queuedIds.includes(m.id))
            .map((m) => m.name);
        statusLbl.textContent = mode.id === 'ranked' ? 'MATCHMAKING // RANKED' : `MATCHMAKING // ${pmTag}`;
        modeTag.textContent = mode.name;
        elapsedEl.textContent = formatMMSS(s.queue.elapsedSeconds);
        estEl.textContent = `EST ${formatMMSS(s.queue.estimatedSeconds)}`;
        regEl.textContent = s.playMode === 'multiplayer' ? (s.queue.region || 'AUTO · 24MS') : 'LOCAL · BOTS';
        mapsSummaryEl.textContent = `MAPS (${queuedNames.length}): ${queuedNames.join(' · ')}`;
    }

    const unsubs = [
        store.subscribe('mode', syncView),
        store.subscribe('playMode', syncView),
        store.subscribe('queue', syncView),
        store.subscribe('selectedMapsByMode', syncView)
    ];

    return {
        el,
        onEnter() {
            stopQueueTimer();
            store.setState((s) => ({
                queue: { ...s.queue, active: true, elapsedSeconds: 0 }
            }));
            syncView();
            tickId = setInterval(() => {
                if (store.getState().screen !== 'queue') {
                    stopQueueTimer();
                    return;
                }
                store.setState((s) => ({
                    queue: { ...s.queue, elapsedSeconds: s.queue.elapsedSeconds + 1 }
                }));
            }, 1000);
            deployBtn.buttonEl.focus();
        },
        onLeave() {
            stopQueueTimer();
        },
        handleKey(e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                cancelQueue();
                return true;
            }
            if (e.key === 'Enter' && document.activeElement !== cancelBtn.buttonEl) {
                e.preventDefault();
                deployNow();
                return true;
            }
            return false;
        },
        destroy() {
            stopQueueTimer();
            unsubs.forEach((u) => u());
            el.remove();
        }
    };
}
