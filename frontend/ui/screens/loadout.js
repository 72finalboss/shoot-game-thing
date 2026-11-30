export function createLoadoutScreen(store) {
    const el = document.createElement('div');
    el.className = 'ui-screen-view ui-loadout-bridge';
    el.id = 'ui-screen-loadout';
    el.hidden = true;

    let closingToMenu = false;
    let returnScreen = 'menu';

    function syncSelectedWeaponToStore() {
        const activeRow = document.querySelector('#pf-weapon-list .pf-weapon-item.active');
        const rowNameEl = activeRow?.querySelector('.pf-item-name');
        const cardTitleEl = document.getElementById('pf-card-title');
        const rawKey = activeRow?.getAttribute('data-weapon') || '';
        const displayName = (rowNameEl?.textContent || cardTitleEl?.textContent || '').trim();
        if (!displayName) return;

        const cur = store.getState();
        const lo = cur.loadout;
        if (!lo || !lo.weapons) return;

        const matchedKey = (rawKey && lo.weapons[rawKey])
            ? rawKey
            : Object.keys(lo.weapons).find((k) => lo.weapons[k].name.toUpperCase().includes(displayName.toUpperCase()));

        if (matchedKey) {
            store.setLoadoutWeapon(matchedKey);
        } else {
            const activeKey = lo.activeWeapon || 'm4a1';
            const existing = lo.weapons[activeKey] || {};
            store.setState({
                weaponName: displayName.toUpperCase(),
                loadout: {
                    ...lo,
                    weapons: {
                        ...lo.weapons,
                        [activeKey]: {
                            ...existing,
                            name: displayName.toUpperCase()
                        }
                    }
                }
            });
        }
    }

    const onBackClick = () => {
        if (closingToMenu) return;
        closingToMenu = true;
        syncSelectedWeaponToStore();
        if (store.getState().screen === 'loadout') {
            store.setScreen(returnScreen);
        }
        closingToMenu = false;
    };

    const onWeaponListClick = (e) => {
        if (e.target?.closest?.('.pf-weapon-item')) {
            requestAnimationFrame(syncSelectedWeaponToStore);
        }
    };

    const backBtn = document.getElementById('btn-back-loadout');
    if (backBtn) {
        backBtn.addEventListener('click', onBackClick);
    }
    const weaponListEl = document.getElementById('pf-weapon-list');
    if (weaponListEl) {
        weaponListEl.addEventListener('click', onWeaponListClick);
    }

    return {
        el,
        onEnter() {
            const prev = store.getState().prevScreen;
            returnScreen = prev === 'paused' ? 'paused' : 'menu';
            if (typeof window !== 'undefined' && typeof window.BRBridge?.openLoadoutScreen === 'function') {
                window.BRBridge.openLoadoutScreen();
            } else {
                const legacyScreen = document.getElementById('loadout-screen');
                if (legacyScreen) legacyScreen.classList.remove('hidden');
            }
            requestAnimationFrame(() => {
                window.dispatchEvent(new Event('resize'));
                syncSelectedWeaponToStore();
            });
        },
        onLeave() {
            syncSelectedWeaponToStore();
            const legacyScreen = document.getElementById('loadout-screen');
            if (!legacyScreen) return;
            if (legacyScreen.classList.contains('gs-focus-mode')) {
                document.getElementById('pf-gs-back-btn')?.click();
            }
            if (!legacyScreen.classList.contains('hidden') && !closingToMenu) {
                closingToMenu = true;
                if (typeof window !== 'undefined' && typeof window.BRBridge?.closeLoadoutScreen === 'function') {
                    window.BRBridge.closeLoadoutScreen();
                } else {
                    legacyScreen.classList.add('hidden');
                }
                closingToMenu = false;
            }
        },
        handleKey(e) {
            if (e.key === 'Escape') {
                const adModal = document.getElementById('pf-ad-modal');
                if (adModal && !adModal.classList.contains('hidden')) {
                    document.getElementById('pf-ad-cancel-btn')?.click();
                    return true;
                }
                const caseModal = document.getElementById('case-modal');
                if (caseModal && !caseModal.classList.contains('hidden')) {
                    window.CaseSystem?.closeModal?.();
                    return true;
                }
                const legacyScreen = document.getElementById('loadout-screen');
                if (legacyScreen && legacyScreen.classList.contains('gs-focus-mode')) {
                    e.preventDefault();
                    document.getElementById('pf-gs-back-btn')?.click();
                    return true;
                }
                e.preventDefault();
                store.setScreen(returnScreen);
                return true;
            }
            return false;
        },
        destroy() {
            if (backBtn) backBtn.removeEventListener('click', onBackClick);
            if (weaponListEl) weaponListEl.removeEventListener('click', onWeaponListClick);
        }
    };
}
