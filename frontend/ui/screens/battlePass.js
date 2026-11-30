import { createButton, createGlassPanel, createModal } from '../components/index.js';

export function createBattlePassScreen(store) {
    const el = document.createElement('div');
    el.className = 'ui-screen-view ui-phase5-wrap';
    el.id = 'ui-screen-battlepass';
    el.hidden = true;

    const shell = createGlassPanel({ chamfer: true, dense: true });
    shell.el.classList.add('ui-bp-shell');
    shell.el.addEventListener('mousedown', (e) => e.stopPropagation());

    // Header
    const head = document.createElement('div');
    head.className = 'ui-bp-head';

    const seasonCol = document.createElement('div');
    seasonCol.className = 'ui-bp-season';
    const seasonTitle = document.createElement('span');
    seasonTitle.className = 'ui-label';
    seasonTitle.style.color = 'var(--ink-primary)';
    const xpRow = document.createElement('div');
    xpRow.className = 'ui-bp-xp-row';
    const xpTrack = document.createElement('div');
    xpTrack.className = 'ui-bp-xp-track';
    const xpFill = document.createElement('div');
    xpFill.className = 'ui-bp-xp-fill';
    xpTrack.appendChild(xpFill);
    const xpText = document.createElement('span');
    xpText.className = 'ui-label ui-mono';
    xpRow.append(xpTrack, xpText);
    seasonCol.append(seasonTitle, xpRow);

    const actionsCol = document.createElement('div');
    actionsCol.className = 'ui-bp-actions';
    const addTierBtn = createButton({
        label: '+1 TIER',
        variant: 'ghost',
        icon: 'zap',
        onClick: () => store.advanceBattlePassTier()
    });
    const premBtnSlot = document.createElement('div');
    actionsCol.append(addTierBtn, premBtnSlot);
    head.append(seasonCol, actionsCol);

    // Track Scroll Controls
    const trackBar = document.createElement('div');
    trackBar.className = 'ui-bp-track-bar';
    const trackInfo = document.createElement('span');
    trackInfo.className = 'ui-label';
    trackInfo.textContent = '20-TIER TRACK // FREE (TOP) · PREMIUM (BOTTOM)';
    const scrollCtrls = document.createElement('div');
    scrollCtrls.className = 'ui-bp-scroll-controls';
    const leftBtn = createButton({
        label: 'PREV',
        variant: 'ghost',
        icon: 'arrow-left',
        onClick: () => trackEl.scrollBy({ left: -320, behavior: 'smooth' })
    });
    const rightBtn = createButton({
        label: 'NEXT',
        variant: 'ghost',
        icon: 'chevron-right',
        onClick: () => trackEl.scrollBy({ left: 320, behavior: 'smooth' })
    });
    scrollCtrls.append(leftBtn, rightBtn);
    trackBar.append(trackInfo, scrollCtrls);

    // Horizontal Scrollable 20-Tier Track
    const trackEl = document.createElement('div');
    trackEl.className = 'ui-bp-track';
    trackEl.addEventListener('wheel', (e) => {
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.preventDefault();
            trackEl.scrollLeft += e.deltaY;
        }
    }, { passive: false });

    // Bottom Inspection & Claim Footer
    const foot = document.createElement('div');
    foot.className = 'ui-bp-foot';
    const footDetail = document.createElement('span');
    footDetail.className = 'ui-label ui-mono';
    const footActionSlot = document.createElement('div');
    foot.append(footDetail, footActionSlot);

    shell.body.append(head, trackBar, trackEl, foot);
    el.appendChild(shell.el);

    let selectedTier = 1;
    let selectedTrack = 'free';
    let statusMsg = '';
    let lastClaimedReward = null;

    function confirmUpgrade() {
        const cur = store.getState().currency;
        const modal = createModal({
            title: 'UPGRADE PASS // SEASON 01 PREMIUM',
            content: `Unlock all 20 Premium track rewards (real Credits, Exclusive Crates & Weapon/Knife Skins) for 1,000 CR? Balance ${cur.toLocaleString('en-US')} CR -> ${(cur - 1000).toLocaleString('en-US')} CR.`,
            actions: [
                { label: 'CANCEL', variant: 'ghost', keyCap: 'ESC' },
                {
                    label: 'CONFIRM',
                    variant: 'primary',
                    keyCap: 'ENTER',
                    onClick: () => {
                        if (store.upgradeBattlePass()) {
                            statusMsg = 'PREMIUM PASS UNLOCKED — CLAIM YOUR REAL REWARDS BELOW';
                            render();
                        }
                    }
                }
            ]
        });
        modal.open();
    }

    function claim(level, track) {
        const res = store.claimBattlePassReward(level, track);
        if (res) {
            lastClaimedReward = res;
            if (res.type === 'currency') {
                statusMsg = `CLAIMED TIER ${String(level).padStart(2, '0')} // +${(res.amount || 0).toLocaleString('en-US')} CR ADDED TO BALANCE`;
            } else if (res.type === 'case') {
                statusMsg = `CLAIMED TIER ${String(level).padStart(2, '0')} // ${res.name} ADDED TO SHOP CASES`;
            } else if (res.type === 'skin') {
                statusMsg = `CLAIMED TIER ${String(level).padStart(2, '0')} // ${res.name} UNLOCKED IN INVENTORY & LOADOUT`;
            } else {
                statusMsg = `CLAIMED TIER ${String(level).padStart(2, '0')} // ${res.name}`;
            }
            render();
        }
    }

    function makeSlotButton(tier, track) {
        const reward = track === 'free' ? tier.freeReward : tier.premiumReward;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ui-bp-slot';

        if (!reward) {
            btn.classList.add('ui-bp-slot--empty');
            btn.disabled = true;
            btn.innerHTML = '<span class="ui-bp-slot__top">FREE · EMPTY</span><span class="ui-bp-slot__state">—</span>';
            return btn;
        }

        const bp = store.getState().battlePass;
        const unlocked = tier.level <= bp.level;
        const claimed = track === 'free' ? tier.claimedFree : tier.claimedPremium;
        const needPrem = track === 'premium' && !bp.hasPremium;
        const claimable = unlocked && !claimed && !needPrem;

        if (!unlocked || needPrem) btn.classList.add('ui-bp-slot--locked');
        if (claimable) btn.classList.add('ui-bp-slot--claimable');
        if (selectedTier === tier.level && selectedTrack === track) btn.classList.add('ui-bp-slot--selected');

        const stateText = claimed
            ? '✓ IN INVENTORY'
            : !unlocked
                ? 'LOCKED'
                : needPrem
                    ? 'PREMIUM REQ'
                    : 'CLICK TO CLAIM';

        const typeBadge = reward.type === 'currency'
            ? 'CREDITS'
            : (reward.type === 'case' ? 'CASE' : 'SKIN');

        btn.title = reward.detail || reward.name;
        btn.innerHTML = `
            <span class="ui-bp-slot__top">
                <span>${track === 'free' ? 'FREE' : 'PREM'} · ${typeBadge}</span>
                <span>T${reward.rarity || 1}</span>
            </span>
            <span class="ui-bp-slot__name">${reward.name}</span>
            <span class="ui-bp-slot__state">${stateText}</span>
        `;

        btn.addEventListener('click', () => {
            selectedTier = tier.level;
            selectedTrack = track;
            if (claimable) claim(tier.level, track);
            else {
                statusMsg = '';
                lastClaimedReward = null;
                render();
            }
        });
        return btn;
    }

    function render() {
        const s = store.getState();
        const bp = s.battlePass;

        seasonTitle.textContent = `SEASON 01 // MONOLITH · TIER ${String(bp.level).padStart(2, '0')} / 20`;
        xpText.textContent = `${bp.xp} / ${bp.xpToNext} XP`;
        xpFill.style.transform = `scaleX(${Math.max(0, Math.min(1, bp.xp / (bp.xpToNext || 1000)))})`;

        premBtnSlot.textContent = '';
        if (bp.hasPremium) {
            premBtnSlot.appendChild(createButton({
                label: 'PREMIUM ACTIVE',
                icon: 'check',
                disabled: true
            }));
        } else {
            const canAfford = s.currency >= 1000;
            premBtnSlot.appendChild(createButton({
                label: 'UNLOCK PREMIUM · 1,000 CR',
                variant: 'primary',
                icon: canAfford ? 'zap' : 'lock',
                disabled: !canAfford,
                onClick: confirmUpgrade
            }));
        }

        trackEl.textContent = '';
        (bp.tiers || []).forEach((tier) => {
            const col = document.createElement('div');
            col.className = 'ui-bp-col';

            const freeSlot = makeSlotButton(tier, 'free');
            const spine = document.createElement('div');
            spine.className = 'ui-bp-spine' + (tier.level <= bp.level ? ' ui-bp-spine--reached' : '');
            const node = document.createElement('span');
            node.className = 'ui-bp-tier-node';
            node.textContent = String(tier.level).padStart(2, '0');
            spine.appendChild(node);
            const premSlot = makeSlotButton(tier, 'premium');

            col.append(freeSlot, spine, premSlot);
            trackEl.appendChild(col);
        });

        const curTierObj = bp.tiers.find((t) => t.level === selectedTier) || bp.tiers[0];
        const selReward = selectedTrack === 'free' ? curTierObj?.freeReward : curTierObj?.premiumReward;
        const canClaimSel = Boolean(
            curTierObj && selReward
            && curTierObj.level <= bp.level
            && (selectedTrack === 'free' ? !curTierObj.claimedFree : (bp.hasPremium && !curTierObj.claimedPremium))
        );

        footDetail.textContent = statusMsg || (
            selReward
                ? `TIER ${String(selectedTier).padStart(2, '0')} [${selectedTrack.toUpperCase()}] // ${selReward.name}${selReward.detail ? ` — ${selReward.detail}` : ''}`
                : `TIER ${String(selectedTier).padStart(2, '0')} // NO FREE REWARD`
        );

        footActionSlot.textContent = '';
        if (canClaimSel) {
            footActionSlot.appendChild(createButton({
                label: 'CLAIM REWARD',
                variant: 'primary',
                icon: 'check',
                keyCap: 'ENTER',
                onClick: () => claim(selectedTier, selectedTrack)
            }));
        } else if (lastClaimedReward?.type === 'case') {
            footActionSlot.appendChild(createButton({
                label: 'OPEN IN SHOP',
                variant: 'primary',
                icon: 'bag',
                onClick: () => store.setScreen('shop')
            }));
        } else if (lastClaimedReward?.type === 'skin') {
            footActionSlot.appendChild(createButton({
                label: 'EQUIP IN LOADOUT',
                variant: 'primary',
                icon: 'crosshair',
                onClick: () => store.setScreen('loadout')
            }));
        }
    }

    const unsubs = [
        store.subscribe('battlePass', render),
        store.subscribe('currency', render)
    ];

    return {
        el,
        onEnter() {
            statusMsg = '';
            lastClaimedReward = null;
            if (typeof window !== 'undefined' && window.CaseSystem && typeof window.CaseSystem.getCredits === 'function') {
                const liveCr = window.CaseSystem.getCredits();
                if (liveCr !== store.getState().currency) {
                    store.setState({ currency: liveCr });
                }
            }
            render();
            // Scroll near active unlocked tier
            const colOffset = Math.max(0, (store.getState().battlePass.level - 4) * 156);
            trackEl.scrollLeft = colOffset;
        },
        handleKey(e) {
            if (e.key === 'Escape') {
                e.preventDefault();
                store.setScreen('menu');
                return true;
            }
            if (e.key === 'ArrowRight') {
                e.preventDefault();
                trackEl.scrollBy({ left: 156, behavior: 'smooth' });
                return true;
            }
            if (e.key === 'ArrowLeft') {
                e.preventDefault();
                trackEl.scrollBy({ left: -156, behavior: 'smooth' });
                return true;
            }
            return false;
        },
        destroy() {
            unsubs.forEach((u) => u());
            el.remove();
        }
    };
}
