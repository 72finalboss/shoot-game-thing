import { GAME_NAME, getRankMeta, RARITY_TIERS } from '../constants.js';
import { createIcon } from '../icons.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

// Delegated white-slide click pulse for non-createButton V2 menu buttons (tabs, pills, operator card)
if (typeof document !== 'undefined' && !window.__uiWhiteSlideBound) {
    window.__uiWhiteSlideBound = true;
    const SLIDE_SELECTOR = '.ui-mm-operator--btn, .ui-ms-playmode__btn, .ui-rooms-tab, .ui-rooms-filter';
    const timers = new WeakMap();
    const pulse = (el, holdMs) => {
        if (!el || el.disabled) return;
        const prev = timers.get(el);
        if (prev) clearTimeout(prev);
        el.classList.add('ui-btn--clicked');
        if (holdMs > 0) {
            timers.set(el, setTimeout(() => {
                el.classList.remove('ui-btn--clicked');
                timers.delete(el);
            }, holdMs));
        }
    };
    document.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        const hit = e.target?.closest?.(SLIDE_SELECTOR);
        if (hit) pulse(hit, 260);
    }, true);
    document.addEventListener('click', (e) => {
        const hit = e.target?.closest?.(SLIDE_SELECTOR);
        if (hit) pulse(hit, 260);
    }, true);
}

export function createWordmark({ size = 'md' } = {}) {
    const el = document.createElement('span');
    el.className = 'ui-wordmark' + (size === 'lg' ? ' ui-wordmark--lg' : '');
    el.textContent = GAME_NAME;
    return el;
}

export function createKeyCap(keyLabel) {
    const el = document.createElement('kbd');
    el.className = 'ui-keycap';
    el.textContent = String(keyLabel || '').toUpperCase();
    return el;
}

export function createGlassPanel({ chamfer = true, dense = false, compact = false, children = null } = {}) {
    const root = document.createElement('div');
    root.className = 'ui-panel' + (chamfer ? '' : ' ui-panel--flat') + (dense ? ' ui-panel--dense' : '');
    if (chamfer) {
        const bg = document.createElement('div');
        bg.className = 'ui-panel__bg';
        bg.setAttribute('aria-hidden', 'true');
        const stroke = document.createElement('div');
        stroke.className = 'ui-panel__stroke';
        stroke.setAttribute('aria-hidden', 'true');
        root.append(bg, stroke);
    }
    const body = document.createElement('div');
    body.className = 'ui-panel__body' + (compact ? ' ui-panel__body--compact' : '');
    root.appendChild(body);
    if (children) {
        (Array.isArray(children) ? children : [children]).forEach((c) => {
            if (c) body.appendChild(c);
        });
    }
    return { el: root, body };
}

export function createButton({
    label,
    subtitle = '',
    variant = 'default',
    size = 'md',
    fullWidth = false,
    icon = null,
    keyCap = null,
    disabled = false,
    onClick = null
} = {}) {
    const wrap = document.createElement('span');
    wrap.className = 'ui-btn-wrap' + (fullWidth ? ' ui-btn-wrap--block' : '');

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ui-btn'
        + (variant === 'primary' ? ' ui-btn--primary' : variant === 'ghost' ? ' ui-btn--ghost' : '')
        + (size === 'lg' ? ' ui-btn--lg' : '')
        + (fullWidth ? ' ui-btn--block' : '');
    btn.disabled = Boolean(disabled);

    const bg = document.createElement('span');
    bg.className = 'ui-btn__bg';
    bg.setAttribute('aria-hidden', 'true');
    const stroke = document.createElement('span');
    stroke.className = 'ui-btn__stroke';
    stroke.setAttribute('aria-hidden', 'true');

    const surface = document.createElement('span');
    surface.className = 'ui-btn__surface';

    const content = document.createElement('span');
    content.className = 'ui-btn__content';
    if (icon) content.appendChild(createIcon(icon, size === 'lg' ? 18 : 14));

    let labelEl = null;
    let subEl = null;
    if (subtitle) {
        const textGroup = document.createElement('span');
        textGroup.className = 'ui-btn__text-group';
        labelEl = document.createElement('span');
        labelEl.textContent = label || '';
        subEl = document.createElement('span');
        subEl.className = 'ui-btn__sub';
        subEl.textContent = subtitle;
        textGroup.append(labelEl, subEl);
        content.appendChild(textGroup);
    } else {
        labelEl = document.createElement('span');
        labelEl.textContent = label || '';
        content.appendChild(labelEl);
    }
    surface.appendChild(content);

    if (keyCap) surface.appendChild(createKeyCap(keyCap));

    const bar = document.createElement('span');
    bar.className = 'ui-btn__bar';
    bar.setAttribute('aria-hidden', 'true');

    btn.append(bg, stroke, surface, bar);

    // White left-to-right slide feedback on press & click (keeps onClick synchronous)
    let clickAnimTimer = null;
    const triggerWhiteSlide = (holdMs = 260) => {
        if (btn.disabled) return;
        if (clickAnimTimer) {
            clearTimeout(clickAnimTimer);
            clickAnimTimer = null;
        }
        if (!btn.classList.contains('ui-btn--clicked')) {
            btn.classList.add('ui-btn--clicked');
        }
        if (holdMs > 0) {
            clickAnimTimer = setTimeout(() => {
                btn.classList.remove('ui-btn--clicked');
                clickAnimTimer = null;
            }, holdMs);
        }
    };
    btn.addEventListener('pointerdown', (e) => {
        if (e.button !== undefined && e.button !== 0) return;
        triggerWhiteSlide(0);
    });
    const scheduleSlideClear = () => {
        if (!btn.classList.contains('ui-btn--clicked')) return;
        if (clickAnimTimer) clearTimeout(clickAnimTimer);
        clickAnimTimer = setTimeout(() => {
            btn.classList.remove('ui-btn--clicked');
            clickAnimTimer = null;
        }, 240);
    };
    btn.addEventListener('pointerup', scheduleSlideClear);
    btn.addEventListener('pointercancel', scheduleSlideClear);
    btn.addEventListener('pointerleave', scheduleSlideClear);
    btn.addEventListener('click', (e) => {
        triggerWhiteSlide(260);
        if (onClick) onClick(e);
    });

    wrap.appendChild(btn);
    return Object.assign(wrap, {
        buttonEl: btn,
        setLabel: (nextText) => {
            if (labelEl) labelEl.textContent = String(nextText ?? '');
        },
        setSubtitle: (nextText) => {
            if (subEl) subEl.textContent = String(nextText ?? '');
        }
    });
}

export function createToggle({ label, checked = false, disabled = false, onChange = null } = {}) {
    let state = Boolean(checked);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ui-toggle';
    btn.setAttribute('role', 'switch');
    btn.setAttribute('aria-checked', String(state));
    btn.disabled = Boolean(disabled);

    const lbl = document.createElement('span');
    lbl.className = 'ui-toggle__label';
    lbl.textContent = label || '';

    const track = document.createElement('span');
    track.className = 'ui-toggle__track';
    const thumb = document.createElement('span');
    thumb.className = 'ui-toggle__thumb';
    track.appendChild(thumb);

    btn.append(lbl, track);

    const setChecked = (next, emit = false) => {
        state = Boolean(next);
        btn.setAttribute('aria-checked', String(state));
        if (emit && onChange) onChange(state);
    };
    btn.addEventListener('click', () => setChecked(!state, true));
    btn.setChecked = setChecked;
    return btn;
}

export function createSlider({ label, min = 0, max = 100, step = 1, value = 50, unit = '', disabled = false, onChange = null } = {}) {
    const root = document.createElement('div');
    root.className = 'ui-slider';

    const head = document.createElement('div');
    head.className = 'ui-slider__head';
    const lbl = document.createElement('span');
    lbl.className = 'ui-label';
    lbl.textContent = label || '';
    const valEl = document.createElement('span');
    valEl.className = 'ui-slider__value';
    head.append(lbl, valEl);

    const control = document.createElement('div');
    control.className = 'ui-slider__control';
    const rail = document.createElement('div');
    rail.className = 'ui-slider__rail';
    const fill = document.createElement('div');
    fill.className = 'ui-slider__fill';
    rail.appendChild(fill);
    const thumb = document.createElement('div');
    thumb.className = 'ui-slider__thumb';

    const input = document.createElement('input');
    input.type = 'range';
    input.className = 'ui-slider__input';
    input.min = String(min);
    input.max = String(max);
    input.step = String(step);
    input.value = String(value);
    input.disabled = Boolean(disabled);
    input.setAttribute('aria-label', label || 'Slider');

    const sync = (v) => {
        const num = Number(v);
        const frac = max === min ? 0 : Math.max(0, Math.min(1, (num - min) / (max - min)));
        fill.style.transform = `scaleX(${frac})`;
        thumb.style.left = `${(frac * 100).toFixed(2)}%`;
        const decimals = (String(step).split('.')[1] || '').length;
        valEl.textContent = num.toFixed(decimals) + (unit || '');
    };
    sync(value);

    input.addEventListener('input', () => {
        sync(input.value);
        if (onChange) onChange(Number(input.value));
    });

    control.append(rail, thumb, input);
    root.append(head, control);
    root.setValue = (v) => { input.value = String(v); sync(v); };
    return root;
}

export function createSelect({ label, options = [], value = null, disabled = false, onChange = null } = {}) {
    const root = document.createElement('div');
    root.className = 'ui-select';
    let current = value != null ? value : (options[0] ? options[0].value : '');
    let open = false;

    if (label) {
        const lbl = document.createElement('span');
        lbl.className = 'ui-label';
        lbl.textContent = label;
        root.appendChild(lbl);
    }

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'ui-select__trigger';
    trigger.disabled = Boolean(disabled);
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');

    const valueSpan = document.createElement('span');
    const chev = createIcon('chevron-down', 14);
    chev.classList.add('ui-select__chevron');
    trigger.append(valueSpan, chev);

    const menu = document.createElement('div');
    menu.className = 'ui-select__menu';
    menu.setAttribute('role', 'listbox');

    const optionEls = [];
    const syncLabel = () => {
        const found = options.find((o) => o.value === current) || options[0];
        valueSpan.textContent = found ? found.label : '';
        optionEls.forEach((btn, idx) => {
            const isSel = options[idx].value === current;
            btn.setAttribute('aria-selected', String(isSel));
            btn.querySelector('.ui-select__check').style.opacity = isSel ? '1' : '0';
        });
    };

    const setOpen = (next) => {
        open = Boolean(next);
        root.classList.toggle('ui-select--open', open);
        trigger.setAttribute('aria-expanded', String(open));
        if (open) {
            const active = optionEls.find((b, i) => options[i].value === current) || optionEls[0];
            if (active) active.focus();
        }
    };

    options.forEach((opt, i) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ui-select__option';
        btn.setAttribute('role', 'option');
        const txt = document.createElement('span');
        txt.textContent = opt.label;
        const chk = createIcon('check', 13);
        chk.classList.add('ui-select__check');
        btn.append(txt, chk);
        btn.addEventListener('click', () => {
            current = opt.value;
            syncLabel();
            setOpen(false);
            trigger.focus();
            if (onChange) onChange(current);
        });
        btn.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                optionEls[(i + 1) % optionEls.length]?.focus();
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                optionEls[(i - 1 + optionEls.length) % optionEls.length]?.focus();
            } else if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
                trigger.focus();
            }
        });
        optionEls.push(btn);
        menu.appendChild(btn);
    });

    syncLabel();
    trigger.addEventListener('click', () => setOpen(!open));
    document.addEventListener('mousedown', (e) => {
        if (open && !root.contains(e.target)) setOpen(false);
    });

    root.append(trigger, menu);
    root.setValue = (val) => { current = val; syncLabel(); };
    return root;
}

export function createTabs({ tabs = [], activeId = null, onChange = null } = {}) {
    const bar = document.createElement('div');
    bar.className = 'ui-tabs';
    bar.setAttribute('role', 'tablist');
    let active = activeId || (tabs[0] ? tabs[0].id : '');

    const btns = tabs.map((t, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'ui-tab';
        btn.setAttribute('role', 'tab');
        btn.textContent = t.label;
        btn.setAttribute('aria-selected', String(t.id === active));
        btn.addEventListener('click', () => setActive(t.id, true));
        btn.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowRight') {
                e.preventDefault();
                const next = btns[(idx + 1) % btns.length];
                next.focus();
                setActive(tabs[(idx + 1) % tabs.length].id, true);
            } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                const prevIdx = (idx - 1 + btns.length) % btns.length;
                btns[prevIdx].focus();
                setActive(tabs[prevIdx].id, true);
            }
        });
        bar.appendChild(btn);
        return btn;
    });

    const setActive = (id, emit = false) => {
        active = id;
        tabs.forEach((t, i) => btns[i].setAttribute('aria-selected', String(t.id === active)));
        if (emit && onChange) onChange(active);
    };

    bar.setActive = setActive;
    return bar;
}

export function createListRow({ title, subtitle = '', value = '', selected = false, interactive = true, keyCap = null, rightEl = null, onClick = null } = {}) {
    const el = document.createElement(interactive ? 'button' : 'div');
    if (interactive) el.type = 'button';
    el.className = 'ui-list-row' + (interactive ? ' ui-list-row--interactive' : '') + (selected ? ' ui-list-row--selected' : '');

    const left = document.createElement('div');
    left.className = 'ui-list-row__left';
    const marker = document.createElement('span');
    marker.className = 'ui-list-row__marker';
    marker.textContent = selected ? '[×]' : '[ ]';

    const titles = document.createElement('div');
    titles.className = 'ui-list-row__titles';
    const tEl = document.createElement('span');
    tEl.className = 'ui-list-row__title';
    tEl.textContent = title || '';
    titles.appendChild(tEl);
    if (subtitle) {
        const sEl = document.createElement('span');
        sEl.className = 'ui-list-row__sub';
        sEl.textContent = subtitle;
        titles.appendChild(sEl);
    }
    left.append(marker, titles);

    const right = document.createElement('div');
    right.className = 'ui-list-row__right';
    if (value) {
        const vEl = document.createElement('span');
        vEl.className = 'ui-list-row__value';
        vEl.textContent = value;
        right.appendChild(vEl);
    }
    if (rightEl) right.appendChild(rightEl);
    if (keyCap) right.appendChild(createKeyCap(keyCap));

    el.append(left, right);
    if (onClick && interactive) el.addEventListener('click', onClick);
    el.setSelected = (sel) => {
        el.classList.toggle('ui-list-row--selected', Boolean(sel));
        marker.textContent = sel ? '[×]' : '[ ]';
    };
    return el;
}

export function createStatBar({ label, value = 0, max = 100, displayValue = null, delta = 0 } = {}) {
    const root = document.createElement('div');
    root.className = 'ui-statbar';

    const head = document.createElement('div');
    head.className = 'ui-statbar__head';
    const lbl = document.createElement('span');
    lbl.className = 'ui-label';
    lbl.textContent = label || '';
    const valWrap = document.createElement('span');
    const val = document.createElement('span');
    val.className = 'ui-statbar__val';
    val.textContent = displayValue != null ? String(displayValue) : String(value);
    valWrap.appendChild(val);
    if (delta) {
        const dEl = document.createElement('span');
        dEl.className = 'ui-statbar__delta';
        dEl.textContent = (delta > 0 ? '+' : '') + delta;
        valWrap.appendChild(dEl);
    }
    head.append(lbl, valWrap);

    const track = document.createElement('div');
    track.className = 'ui-statbar__track';
    const frac = Math.max(0, Math.min(1, value / (max || 1)));
    const deltaFrac = Math.max(0, Math.min(1, (value + Math.max(0, delta)) / (max || 1)));

    if (delta > 0) {
        const dFill = document.createElement('div');
        dFill.className = 'ui-statbar__fill ui-statbar__fill--delta';
        dFill.style.transform = `scaleX(${deltaFrac})`;
        track.appendChild(dFill);
    }
    const fill = document.createElement('div');
    fill.className = 'ui-statbar__fill';
    fill.style.transform = `scaleX(${frac})`;
    track.appendChild(fill);

    root.append(head, track);
    return root;
}

export function createModal({ title, content, actions = [], onClose = null } = {}) {
    const backdrop = document.createElement('div');
    backdrop.className = 'ui-modal-backdrop ui-root';
    backdrop.setAttribute('role', 'dialog');
    backdrop.setAttribute('aria-modal', 'true');

    const { el: modalEl, body: panelInner } = createGlassPanel({ chamfer: true, dense: true, compact: true });
    modalEl.classList.add('ui-modal');
    panelInner.style.padding = '0';

    const head = document.createElement('div');
    head.className = 'ui-modal__head';
    const tEl = document.createElement('span');
    tEl.className = 'ui-label';
    tEl.style.color = 'var(--ink-primary)';
    tEl.textContent = title || 'CONFIRM';
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'ui-modal__close';
    closeBtn.append(createKeyCap('ESC'), createIcon('x', 14));
    head.append(tEl, closeBtn);

    const body = document.createElement('div');
    body.className = 'ui-modal__body';
    if (typeof content === 'string') {
        const p = document.createElement('p');
        p.textContent = content;
        body.appendChild(p);
    } else if (content) {
        body.appendChild(content);
    }

    const foot = document.createElement('div');
    foot.className = 'ui-modal__foot';
    actions.forEach((act) => {
        foot.appendChild(createButton({
            label: act.label,
            variant: act.variant || 'default',
            keyCap: act.keyCap || null,
            onClick: () => {
                if (act.onClick) act.onClick();
                if (act.close !== false) api.close();
            }
        }));
    });

    panelInner.append(head, body, foot);
    backdrop.appendChild(modalEl);

    let lastFocus = null;
    const onKey = (e) => {
        if (e.key === 'Escape') {
            e.preventDefault();
            api.close();
        }
    };

    const api = {
        el: backdrop,
        open() {
            lastFocus = document.activeElement;
            const host = document.getElementById('ui-root-overlay') || document.body;
            if (!backdrop.parentNode) host.appendChild(backdrop);
            requestAnimationFrame(() => backdrop.classList.add('ui-modal-backdrop--open'));
            document.addEventListener('keydown', onKey);
            closeBtn.focus();
        },
        close() {
            backdrop.classList.remove('ui-modal-backdrop--open');
            document.removeEventListener('keydown', onKey);
            if (lastFocus && lastFocus.focus) lastFocus.focus();
            if (onClose) onClose();
        }
    };

    closeBtn.addEventListener('click', () => api.close());
    backdrop.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        if (e.target === backdrop) api.close();
    });

    return api;
}

export function attachTooltip(targetEl, { text, keyCap = null } = {}) {
    const tip = document.createElement('div');
    tip.className = 'ui-tooltip ui-root';
    tip.setAttribute('role', 'tooltip');
    const t = document.createElement('span');
    t.textContent = text || '';
    tip.appendChild(t);
    if (keyCap) tip.appendChild(createKeyCap(keyCap));

    const show = () => {
        const host = document.getElementById('ui-root-overlay') || document.body;
        if (!tip.parentNode) host.appendChild(tip);
        const r = targetEl.getBoundingClientRect();
        tip.style.left = `${Math.round(r.left + r.width / 2)}px`;
        tip.style.top = `${Math.round(r.top - 8)}px`;
        tip.style.transform = 'translate(-50%, -100%)';
        requestAnimationFrame(() => tip.classList.add('ui-tooltip--visible'));
    };
    const hide = () => {
        tip.classList.remove('ui-tooltip--visible');
    };

    targetEl.addEventListener('mouseenter', show);
    targetEl.addEventListener('focus', show, true);
    targetEl.addEventListener('mouseleave', hide);
    targetEl.addEventListener('blur', hide, true);
    return tip;
}

export function createRankBadge({ tier = 1, division = 1, size = 48, showLabel = true, tierUp = false } = {}) {
    const meta = getRankMeta(tier);
    const wrap = document.createElement('div');
    wrap.className = 'ui-rank-badge' + (tierUp ? ' ui-rank-badge--tierup' : '');

    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 48 48');
    svg.setAttribute('width', String(size));
    svg.setAttribute('height', String(size));
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.5');
    svg.classList.add('ui-rank-badge__glyph');

    // Outer frame expresses tier geometry cleanly without color
    let frame = '';
    if (tier <= 2) {
        // Open chamfered bracket frame
        frame = '<polyline points="14 8 8 14 8 34 14 40"/><polyline points="34 8 40 14 40 34 34 40"/>';
    } else if (tier <= 4) {
        // Diamond frame (+ extra inner ring at tier 4)
        frame = '<polygon points="24 5 43 24 24 43 5 24"/>';
        if (tier === 4) frame += '<polygon points="24 9.5 38.5 24 24 38.5 9.5 24" opacity="0.45"/>';
    } else if (tier <= 6) {
        // Hexagon frame (+ crown ticks at tier 6)
        frame = '<polygon points="24 5 40 14 40 34 24 43 8 34 8 14"/>';
        if (tier === 6) frame += '<polygon points="24 9.5 36 16.5 36 31.5 24 38.5 12 31.5 12 16.5" opacity="0.5"/>';
    } else {
        // Apex: Octagon frame + double facet core
        frame = '<polygon points="16 5 32 5 43 16 43 32 32 43 16 43 5 32 5 16"/>' +
                '<polygon points="24 10 34 24 24 38 14 24" opacity="0.55"/>';
    }

    // Inner chevrons encode tier progression cleanly
    const chevrons = Math.min(4, Math.max(1, tier % 2 === 0 ? 2 : (tier >= 5 ? 3 : 1) + (tier === 7 ? 1 : 0)));
    let chevMarkup = '';
    for (let i = 0; i < chevrons; i++) {
        const y = 24 + (i - (chevrons - 1) / 2) * 5.5;
        chevMarkup += `<polyline points="17 ${y + 3} 24 ${y - 2} 31 ${y + 3}"/>`;
    }
    svg.innerHTML = frame + chevMarkup;
    wrap.appendChild(svg);

    const pips = document.createElement('div');
    pips.className = 'ui-rank-badge__pips';
    for (let d = 1; d <= meta.divisions; d++) {
        const pip = document.createElement('span');
        pip.className = 'ui-rank-badge__pip' + (d <= division ? ' ui-rank-badge__pip--on' : '');
        pips.appendChild(pip);
    }
    wrap.appendChild(pips);

    if (showLabel) {
        const lbl = document.createElement('span');
        lbl.className = 'ui-rank-badge__label';
        lbl.textContent = `${meta.name} ${'I'.repeat(division)}`;
        wrap.appendChild(lbl);
    }
    wrap.triggerTierUp = () => {
        wrap.classList.remove('ui-rank-badge--tierup');
        void wrap.offsetWidth;
        wrap.classList.add('ui-rank-badge--tierup');
    };
    return wrap;
}

function createWireframePlaceholder(seed = 1) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 160 80');
    svg.setAttribute('width', '140');
    svg.setAttribute('height', '70');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.25');
    // Minimal low-poly rifle / blade silhouette wireframe
    if (seed % 2 === 0) {
        svg.innerHTML = '<polygon points="24 44 58 32 122 32 136 37 122 44 64 44 56 58 46 58 50 44" stroke="rgba(255,255,255,0.8)"/><line x1="72" y1="32" x2="72" y2="54" stroke="rgba(255,255,255,0.45)"/><polygon points="78 24 102 24 106 32 74 32" stroke="rgba(255,255,255,0.55)"/>';
    } else {
        svg.innerHTML = '<polygon points="20 40 48 28 134 28 144 33 134 38 62 38 56 56 44 56 48 40" stroke="rgba(255,255,255,0.8)"/><polygon points="84 38 96 62 104 60 94 38" stroke="rgba(255,255,255,0.55)"/><line x1="20" y1="36" x2="140" y2="36" stroke="rgba(255,255,255,0.25)"/>';
    }
    return svg;
}

export function createItemCard({ name, subtitle = '', rarity = 1, price = 0, owned = false, equipped = false, previewEl = null, onClick = null } = {}) {
    const r = Math.max(1, Math.min(4, Number(rarity) || 1));
    const rMeta = RARITY_TIERS[r];

    const wrap = document.createElement('div');
    wrap.className = 'ui-item-card-wrap';

    const card = document.createElement('button');
    card.type = 'button';
    card.className = `ui-item-card ui-item-card--r${r}`;

    const bg = document.createElement('span');
    bg.className = 'ui-item-card__bg';
    bg.setAttribute('aria-hidden', 'true');
    const stroke = document.createElement('span');
    stroke.className = 'ui-item-card__stroke';
    stroke.setAttribute('aria-hidden', 'true');

    const inner = document.createElement('div');
    inner.className = 'ui-item-card__inner';

    const top = document.createElement('div');
    top.className = 'ui-item-card__top';
    const rLbl = document.createElement('span');
    rLbl.className = 'ui-label';
    rLbl.textContent = rMeta.name;
    const pips = document.createElement('div');
    pips.className = 'ui-item-card__pips';
    for (let i = 0; i < rMeta.pips; i++) {
        const pip = document.createElement('span');
        pip.className = 'ui-item-card__pip';
        pips.appendChild(pip);
    }
    top.append(rLbl, pips);

    const preview = document.createElement('div');
    preview.className = 'ui-item-card__preview';
    const rotator = document.createElement('div');
    rotator.className = 'ui-item-card__rotator';
    rotator.appendChild(previewEl || createWireframePlaceholder(r));
    preview.appendChild(rotator);

    const foot = document.createElement('div');
    foot.className = 'ui-item-card__foot';
    const meta = document.createElement('div');
    meta.className = 'ui-item-card__meta';
    const nEl = document.createElement('span');
    nEl.className = 'ui-item-card__name';
    nEl.textContent = name || '';
    const sEl = document.createElement('span');
    sEl.className = 'ui-item-card__sub';
    sEl.textContent = subtitle || '';
    meta.append(nEl, sEl);

    const status = document.createElement('span');
    status.className = 'ui-item-card__status' + (owned && !equipped ? ' ui-item-card__status--muted' : '');
    if (equipped) {
        status.textContent = 'EQUIPPED';
    } else if (owned) {
        status.append(createIcon('check', 13));
        const t = document.createElement('span');
        t.textContent = 'OWNED';
        status.appendChild(t);
    } else {
        status.textContent = `${Number(price).toLocaleString('en-US')} CR`;
    }

    foot.append(meta, status);
    inner.append(top, preview, foot);
    card.append(bg, stroke, inner);
    if (onClick) card.addEventListener('click', onClick);
    wrap.appendChild(card);
    return wrap;
}
