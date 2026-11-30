export function createShopScreen(store) {
    const el = document.createElement('div');
    el.className = 'ui-screen-view ui-shop-bridge';
    el.id = 'ui-screen-shop';
    el.hidden = true;

    let closeBound = false;
    let closing = false;
    let returnScreen = 'menu';

    function syncCreditsToCaseSystem() {
        const cs = typeof window !== 'undefined' ? window.CaseSystem : null;
        if (!cs || typeof cs.getCredits !== 'function') return;
        const csCredits = cs.getCredits();
        if (typeof csCredits === 'number' && csCredits !== store.getState().currency) {
            store.setState({ currency: csCredits });
        }
    }

    function syncCreditsFromCaseSystem() {
        const cs = typeof window !== 'undefined' ? window.CaseSystem : null;
        if (!cs || typeof cs.getState !== 'function') return;
        const csCredits = cs.getState()?.credits;
        if (typeof csCredits === 'number' && csCredits !== store.getState().currency) {
            store.setState({ currency: csCredits });
        }
    }

    const onCloseClick = () => {
        if (closing) return;
        closing = true;
        syncCreditsFromCaseSystem();
        if (store.getState().screen === 'shop') {
            store.setScreen(returnScreen);
        }
        closing = false;
    };

    function bindCloseButton() {
        if (closeBound) return;
        const btn = document.getElementById('cs2-modal-close');
        if (btn) {
            btn.addEventListener('click', onCloseClick);
            closeBound = true;
        }
    }

    return {
        el,
        onEnter() {
            const prev = store.getState().prevScreen;
            returnScreen = prev === 'loadout' ? 'loadout' : 'menu';
            const cs = typeof window !== 'undefined' ? window.CaseSystem : null;
            if (cs && typeof cs.openModal === 'function') {
                syncCreditsToCaseSystem();
                cs.openModal('shop');
                bindCloseButton();
            }
        },
        onLeave() {
            syncCreditsFromCaseSystem();
            const cs = typeof window !== 'undefined' ? window.CaseSystem : null;
            const modal = document.getElementById('case-modal');
            if (cs && typeof cs.closeModal === 'function' && modal && !modal.classList.contains('hidden') && !closing) {
                closing = true;
                cs.closeModal();
                closing = false;
            }
        },
        handleKey(e) {
            if (e.key === 'Escape') {
                const reveal = document.getElementById('cs2-reveal-stage');
                if (reveal && !reveal.classList.contains('hidden')) {
                    e.preventDefault();
                    document.getElementById('cs2-reveal-close-btn')?.click();
                    return true;
                }
                const openStage = document.getElementById('cs2-open-stage');
                if (openStage && !openStage.classList.contains('hidden')) {
                    e.preventDefault();
                    document.getElementById('cs2-open-close-btn')?.click();
                    return true;
                }
                e.preventDefault();
                store.setScreen(returnScreen);
                return true;
            }
            return false;
        },
        destroy() {
            const btn = document.getElementById('cs2-modal-close');
            if (btn) btn.removeEventListener('click', onCloseClick);
            el.remove();
        }
    };
}
