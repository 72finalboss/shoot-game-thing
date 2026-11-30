/**
 * heroicOverlay.js — Complete V2 Monochrome + #00FFC8 UI for Heroic Mode (Phases 1–4)
 * Renders:
 *  - Top Tournament HUD (5-life pips, round, phase clock, arena, alive count, active synergies, env event)
 *  - Live Active Skill Dock (Q / E with cooldowns, charges, 5s lock, Suppression state, Tactical x3 enemy CD hint)
 *  - 15s Card Draft Overlay (3/4 cards, Reroll, Skip +1 Reroll, 8-slot bar, Overwrite Picker, Last Life / Blood Pact)
 *  - 10s Opponent Preview & Weapon Selector (Lockout badges, Maverick Wildcard, opponent card/synergy briefing)
 *  - 3s Round End Summary Card
 *  - Spectator Mode & Environmental Event Voting
 *  - 12-Player Tournament Game Over Standings + Telemetry Summary + Heroic Fever Toggle
 */
(function () {
    'use strict';

    function formatClock(sec) {
        const s = Math.max(0, Math.ceil(sec || 0));
        const m = Math.floor(s / 60);
        const r = s % 60;
        return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
    }

    function escapeHtml(str) {
        return String(str || '').replace(/[&<>"']/g, (m) => (
            { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]
        ));
    }

    function renderPips(lives, maxLives) {
        let html = '';
        for (let i = 0; i < (maxLives || 5); i++) {
            const alive = i < lives;
            const last = alive && lives === 1 && i === 0;
            const cls = last ? 'hx-pip hx-pip--last' : (alive ? 'hx-pip hx-pip--alive' : 'hx-pip');
            html += `<span class="${cls}"></span>`;
        }
        return html;
    }

    function getWeaponLabel(key) {
        const w = (typeof window !== 'undefined' && window.WEAPONS) ? window.WEAPONS[key] : null;
        return (w && w.name) ? w.name.toUpperCase() : String(key || '').toUpperCase();
    }

    const HeroicAudio = {
        _ctx: null,
        _ensure() {
            if (this._ctx) return this._ctx;
            const Ctx = window.AudioContext || window.webkitAudioContext;
            if (!Ctx) return null;
            try { this._ctx = new Ctx(); } catch { return null; }
            return this._ctx;
        },
        _tone(freq, dur, type = 'sine', gain = 0.045, delay = 0) {
            const ctx = this._ensure();
            if (!ctx) return;
            try {
                if (ctx.state === 'suspended') ctx.resume().catch(() => {});
                const t = ctx.currentTime + delay;
                const osc = ctx.createOscillator();
                const g = ctx.createGain();
                osc.type = type;
                osc.frequency.setValueAtTime(freq, t);
                g.gain.setValueAtTime(0.0001, t);
                g.gain.linearRampToValueAtTime(gain, t + 0.012);
                g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
                osc.connect(g);
                g.connect(ctx.destination);
                osc.start(t);
                osc.stop(t + dur + 0.02);
            } catch { /* ignore audio errors */ }
        },
        play(kind) {
            switch (kind) {
                case 'fight':
                    this._tone(440, 0.11, 'triangle', 0.055, 0);
                    this._tone(660, 0.16, 'triangle', 0.06, 0.09);
                    break;
                case 'overtime':
                    this._tone(370, 0.14, 'sawtooth', 0.04, 0);
                    this._tone(554, 0.18, 'triangle', 0.05, 0.10);
                    break;
                case 'collapse':
                    this._tone(240, 0.18, 'sawtooth', 0.05, 0);
                    this._tone(180, 0.24, 'sawtooth', 0.05, 0.12);
                    break;
                case 'win':
                    this._tone(523.25, 0.12, 'triangle', 0.055, 0);
                    this._tone(659.25, 0.12, 'triangle', 0.055, 0.09);
                    this._tone(783.99, 0.22, 'triangle', 0.065, 0.18);
                    break;
                case 'loss':
                    this._tone(311.13, 0.14, 'triangle', 0.05, 0);
                    this._tone(233.08, 0.22, 'triangle', 0.05, 0.12);
                    break;
                case 'pick':
                    this._tone(587.33, 0.08, 'triangle', 0.05, 0);
                    this._tone(880, 0.12, 'sine', 0.045, 0.05);
                    break;
                case 'reroll':
                    this._tone(420, 0.06, 'sine', 0.04, 0);
                    this._tone(540, 0.07, 'sine', 0.04, 0.05);
                    break;
                case 'ready':
                    this._tone(620, 0.09, 'triangle', 0.045, 0);
                    break;
                case 'skill':
                    this._tone(740, 0.09, 'sine', 0.045, 0);
                    break;
                case 'radar':
                    this._tone(980, 0.10, 'sine', 0.038, 0);
                    break;
                default:
                    break;
            }
        }
    };

    function renderCardChips(cardIds) {
        const byId = window.HeroicData?.CARD_BY_ID || {};
        if (!cardIds || cardIds.length === 0) {
            return '<span class="hx-info-label">NONE EQUIPPED</span>';
        }
        return cardIds.map((id) => {
            const c = byId[id];
            if (!c) return '';
            return `<span class="hx-mini-card-chip hx-mini-card-chip--${c.tier}" title="${escapeHtml(c.desc)}">${escapeHtml(c.name)}</span>`;
        }).join('');
    }

    function renderSlotTray(deck) {
        const byId = window.HeroicData?.CARD_BY_ID || {};
        const maxP = deck?.maxPassiveSlots || 5;
        const slots = [
            { label: 'ACTIVE Q', id: deck?.activeSlots?.[0] || null },
            { label: 'ACTIVE E', id: deck?.activeSlots?.[1] || null },
            { label: 'HEROIC',   id: deck?.heroicSlot || null }
        ];
        for (let i = 0; i < maxP; i++) {
            slots.push({ label: `PASSIVE ${i + 1}`, id: deck?.passiveSlots?.[i] || null });
        }
        return `<div class="hx-slot-tray">${slots.map((s) => {
            const c = s.id ? byId[s.id] : null;
            const cls = c ? `hx-slot-cell hx-slot-cell--filled hx-slot-cell--${c.tier}` : 'hx-slot-cell';
            return `
                <div class="${cls}" title="${c ? escapeHtml(c.desc) : 'Empty slot'}">
                    <span class="hx-slot-cell__k">${s.label}</span>
                    <span class="hx-slot-cell__v">${c ? escapeHtml(c.name) : '—'}</span>
                </div>
            `;
        }).join('')}</div>`;
    }

    class HeroicOverlayController {
        constructor() {
            this.root = null;
            this.bracketOpen = false;
            this.bracketTab = 'bracket'; // 'bracket' | 'telemetry'
            this.previewTab = 'weapons'; // 'weapons' | 'attachments' | 'skills'
            this.previewAttachSlot = 'scope'; // 'scope' | 'muzzle' | 'handle' | 'mag' | 'stock'
            this.opponentExpanded = false;
            this.lastPhase = '';
            this.lastRound = -1;
            this.stingerTimeout = null;
            this.particleTimers = new Map();
            this.lastDraftKey = '';
            this.lastPreviewKey = '';
            this.lastRoundEndKey = '';
            this.lastSpectatorKey = '';
            this.lastGameOverKey = '';
            this.lastBracketKey = '';
            this.lastSynKey = '';
            this.lastOppVitalsKey = '';
            this.lastRadarPing = false;
            this.lastSkillBanner = '';
            this._mount();
            this._bindGlobalKeys();
            if (window.Heroic && typeof window.Heroic.subscribe === 'function') {
                window.Heroic.subscribe((state) => this.render(state));
            }
        }

        playPing() {
            HeroicAudio.play('radar');
        }

        _mount() {
            let root = document.getElementById('heroic-overlay-root');
            if (!root) {
                root = document.createElement('div');
                root.id = 'heroic-overlay-root';
                root.hidden = true;
                document.body.appendChild(root);
            }
            this.root = root;
            this.root.innerHTML = `
                <div class="hx-top-hud" id="hx-top-hud">
                    <div class="hx-side">
                        <div class="hx-fighter-name" id="hx-p-name">OPERATIVE</div>
                        <div class="hx-pips" id="hx-p-pips"></div>
                    </div>
                    <div class="hx-center-clock">
                        <div class="hx-round-label" id="hx-round-label">ROUND 1 · PREVIEW</div>
                        <div class="hx-phase-clock" id="hx-phase-clock">00:10</div>
                        <div class="hx-arena-sub" id="hx-arena-sub">ARENA · 12 ALIVE</div>
                    </div>
                    <div class="hx-side hx-side--right">
                        <div class="hx-fighter-name" id="hx-o-name">OPPONENT</div>
                        <div class="hx-pips" id="hx-o-pips"></div>
                        <div class="hx-opp-vitals" id="hx-opp-vitals" hidden></div>
                    </div>
                </div>

                <div class="hx-tactical-stack" id="hx-tactical-stack">
                    <div class="hx-tactical-banner" id="hx-tactical-banner" hidden></div>
                    <div class="hx-synergy-row" id="hx-synergy-row"></div>
                </div>

                <div class="hx-capture-wrap" id="hx-capture-wrap" hidden>
                    <div class="hx-capture-label">
                        <span id="hx-capture-title">CENTER CAPTURE POINT</span>
                        <span id="hx-capture-pct">0%</span>
                    </div>
                    <div class="hx-capture-track">
                        <div class="hx-capture-fill" id="hx-capture-fill"></div>
                    </div>
                </div>

                <div class="hx-skills-dock" id="hx-skills-dock">
                    <div class="hx-status-strip" id="hx-status-strip"></div>
                    <div class="hx-opp-cd-hint" id="hx-opp-cd-hint" hidden></div>
                    <div class="hx-skills-row">
                        <div class="hx-skill-slot" id="hx-slot-q">
                            <span class="hx-skill-key">Q</span>
                            <div class="hx-skill-meta">
                                <span class="hx-skill-name" id="hx-slot-q-name">ACTIVE SLOT 1</span>
                                <span class="hx-skill-state" id="hx-slot-q-state">EMPTY</span>
                            </div>
                        </div>
                        <div class="hx-skill-slot" id="hx-slot-e">
                            <span class="hx-skill-key">E</span>
                            <div class="hx-skill-meta">
                                <span class="hx-skill-name" id="hx-slot-e-name">ACTIVE SLOT 2</span>
                                <span class="hx-skill-state" id="hx-slot-e-state">EMPTY</span>
                            </div>
                        </div>
                    </div>
                </div>

                <button class="hx-tab-hint" id="hx-tab-btn" type="button">[TAB] BRACKET &amp; STATS</button>

                <div class="hx-round-stinger" id="hx-round-stinger" hidden>
                    <div class="hx-round-stinger__line"></div>
                    <div class="hx-round-stinger__eyebrow" id="hx-stinger-eyebrow">ROUND 1</div>
                    <div class="hx-round-stinger__title" id="hx-stinger-title">FIGHT!</div>
                    <div class="hx-round-stinger__line"></div>
                </div>

                <div class="hx-draft-overlay" id="hx-draft-overlay" hidden></div>
                <div class="hx-preview-overlay" id="hx-preview-overlay" hidden></div>
                <div class="hx-center-modal" id="hx-round-end-modal" hidden></div>
                <div class="hx-center-modal" id="hx-spectator-modal" hidden></div>
                <div class="hx-center-modal" id="hx-bracket-modal" hidden></div>
                <div class="hx-center-modal" id="hx-gameover-modal" hidden></div>
            `;
            this.root.querySelector('#hx-tab-btn')?.addEventListener('click', () => {
                this.bracketOpen = !this.bracketOpen;
                this.lastBracketKey = '';
                if (this.bracketOpen && window.Heroic?._ensureCursorUnlocked) window.Heroic._ensureCursorUnlocked();
                if (window.Heroic) this.render(window.Heroic.state);
            });
            // Prevent clicks inside Heroic interactive overlays from reaching canvas pointer-lock handlers
            ['#hx-draft-overlay', '#hx-preview-overlay', '#hx-round-end-modal', '#hx-spectator-modal', '#hx-bracket-modal', '#hx-gameover-modal'].forEach((sel) => {
                const node = this.root.querySelector(sel);
                if (!node) return;
                node.addEventListener('mousedown', (ev) => ev.stopPropagation());
                node.addEventListener('click', (ev) => ev.stopPropagation());
            });
        }

        _bindGlobalKeys() {
            window.addEventListener('keydown', (e) => {
                if (!window.Heroic || !window.Heroic.active) return;
                const st = window.Heroic.state;
                const ph = st.phase;

                if (ph === 'DRAFT' && !e.repeat) {
                    const ow = st.draft?.pendingOverwrite;
                    if (ow) {
                        if (e.code === 'Escape') {
                            e.preventDefault();
                            window.Heroic.cancelOverwrite();
                            return;
                        }
                        const numM = /^Digit([1-6])$/.exec(e.code);
                        if (numM) {
                            const idx = parseInt(numM[1], 10) - 1;
                            if (idx >= 0 && idx < (ow.existingIds || []).length) {
                                e.preventDefault();
                                HeroicAudio.play('pick');
                                window.Heroic.pickDraftCard(ow.cardId, idx);
                            }
                            return;
                        }
                    } else {
                        const numM = /^Digit([1-4])$/.exec(e.code);
                        if (numM) {
                            const idx = parseInt(numM[1], 10) - 1;
                            const chosen = st.draft?.choices?.[idx];
                            if (chosen) {
                                e.preventDefault();
                                HeroicAudio.play('pick');
                                window.Heroic.pickDraftCard(chosen.id);
                            }
                            return;
                        }
                        if (e.code === 'KeyR') {
                            e.preventDefault();
                            if (window.Heroic.rerollDraft()) HeroicAudio.play('reroll');
                            return;
                        }
                        if (e.code === 'KeyS') {
                            e.preventDefault();
                            HeroicAudio.play('ready');
                            window.Heroic.skipDraft();
                            return;
                        }
                    }
                } else if (ph === 'PREVIEW' && !e.repeat) {
                    if (e.code === 'Enter' || e.code === 'Space') {
                        e.preventDefault();
                        HeroicAudio.play('ready');
                        window.Heroic.readyFromPreview();
                        return;
                    }
                    if (e.code === 'KeyO') {
                        e.preventDefault();
                        this.opponentExpanded = !this.opponentExpanded;
                        this.lastPreviewKey = '';
                        HeroicAudio.play('ready');
                        const player = st.competitors?.find((c) => c.id === 'player');
                        this._renderPreview(st, player);
                        return;
                    }
                    const wepM = /^Digit([1-9])$/.exec(e.code);
                    if (wepM && this.previewTab === 'weapons' && !this.opponentExpanded && !this.bracketOpen) {
                        const idx = parseInt(wepM[1], 10) - 1;
                        const wKey = st.playerMatch?.weapons?.[idx];
                        if (wKey) {
                            e.preventDefault();
                            HeroicAudio.play('ready');
                            window.Heroic.selectWeapon(wKey);
                        }
                        return;
                    }
                }

                if (e.code === 'Tab') {
                    e.preventDefault();
                    this.bracketOpen = !this.bracketOpen;
                    this.lastBracketKey = '';
                    if (this.bracketOpen && window.Heroic?._ensureCursorUnlocked) window.Heroic._ensureCursorUnlocked();
                    this.render(st);
                } else if (e.code === 'Escape' && this.bracketOpen) {
                    this.bracketOpen = false;
                    this.lastBracketKey = '';
                    this.render(st);
                } else if ((e.code === 'KeyQ' || e.code === 'KeyE') && !e.repeat) {
                    const locked = Boolean(window.BRBridge?.controls?.isLocked);
                    if (!locked && (ph === 'COMBAT' || ph === 'OVERTIME' || ph === 'FINAL_COLLAPSE')) {
                        if (window.Heroic.triggerActiveSlot(e.code === 'KeyQ' ? 'Q' : 'E')) {
                            HeroicAudio.play('skill');
                        }
                    }
                }
            });
        }

        render(state) {
            if (!this.root) return;
            const active = Boolean(window.Heroic && window.Heroic.active && state && state.phase !== 'IDLE');
            this.root.hidden = !active;
            document.body.classList.toggle('heroic-active', active);
            const glitching = Boolean(active && window.HeroicSkills && window.HeroicSkills.now < window.HeroicSkills.hudGlitchUntil);
            this.root.classList.toggle('hx-hud-glitch', glitching);
            if (!active) {
                this._stopAllCardParticles();
                this.bracketOpen = false;
                this.opponentExpanded = false;
                this.previewTab = 'weapons';
                this.previewAttachSlot = 'scope';
                this.lastPhase = '';
                this.lastRound = -1;
                this.lastDraftKey = '';
                this.lastPreviewKey = '';
                this.lastRoundEndKey = '';
                this.lastSpectatorKey = '';
                this.lastGameOverKey = '';
                this.lastBracketKey = '';
                this.lastSynKey = '';
                this.lastOppVitalsKey = '';
                return;
            }

            // Trigger kinetic Round Start / Phase Transition Stinger banners & Audio cues
            if (state.phase !== this.lastPhase || state.round !== this.lastRound) {
                const prevPhase = this.lastPhase;
                this.lastPhase = state.phase;
                this.lastRound = state.round;
                if (state.phase === 'PREVIEW') {
                    this.opponentExpanded = false;
                }
                if (state.phase === 'COMBAT' && prevPhase !== 'COMBAT') {
                    HeroicAudio.play('fight');
                    this._triggerStinger(`ROUND ${state.round} // ${state.activeArenaName || '1V1 DUEL'}`, state.playerMatch?.isBye ? 'BYE ROUND' : 'FIGHT!', false);
                } else if (state.phase === 'OVERTIME') {
                    HeroicAudio.play('overtime');
                    this._triggerStinger(`ROUND ${state.round} // ENERGY ZONE CLOSING`, 'OVERTIME', false);
                } else if (state.phase === 'FINAL_COLLAPSE') {
                    HeroicAudio.play('collapse');
                    this._triggerStinger(`ROUND ${state.round} // ZERO SAFE ZONE`, 'FINAL COLLAPSE', true);
                } else if (state.phase === 'ROUND_END' && state.roundOutcome) {
                    HeroicAudio.play(state.roundOutcome.won ? 'win' : 'loss');
                }
            }

            if (state.radarPingActive && !this.lastRadarPing) {
                HeroicAudio.play('radar');
            }
            this.lastRadarPing = Boolean(state.radarPingActive);
            if (state.skillBanner && state.skillBanner !== this.lastSkillBanner) {
                HeroicAudio.play('skill');
            }
            this.lastSkillBanner = state.skillBanner || '';

            const player = state.competitors.find((c) => c.id === 'player');
            const pm = state.playerMatch;
            const aliveCount = state.competitors.filter((c) => c.alive).length;

            // 1. Top Tournament HUD
            const pNameEl = document.getElementById('hx-p-name');
            const pPipsEl = document.getElementById('hx-p-pips');
            const oNameEl = document.getElementById('hx-o-name');
            const oPipsEl = document.getElementById('hx-o-pips');
            const rLabelEl = document.getElementById('hx-round-label');
            const clockEl = document.getElementById('hx-phase-clock');
            const subEl = document.getElementById('hx-arena-sub');

            if (player) {
                pNameEl.textContent = player.name;
                pPipsEl.innerHTML = renderPips(player.lives, player.maxLives);
            }
            if (pm) {
                oNameEl.textContent = pm.opponentName || 'OPPONENT';
                oPipsEl.innerHTML = pm.isBye ? '<span class="hx-eyebrow">BYE</span>' : renderPips(pm.opponentLives, 5);
            } else {
                oNameEl.textContent = '12-PLAYER ARENA';
                oPipsEl.innerHTML = '<span class="hx-eyebrow">DRAFT</span>';
            }

            const oppVitalsEl = document.getElementById('hx-opp-vitals');
            if (oppVitalsEl) {
                const ov = state.opponentVitals;
                const showVitals = Boolean(ov && ov.visible && (state.phase === 'COMBAT' || state.phase === 'OVERTIME' || state.phase === 'FINAL_COLLAPSE'));
                oppVitalsEl.hidden = !showVitals;
                if (showVitals) {
                    const ovKey = `${ov.hp}|${ov.maxHp}|${ov.armor}|${(ov.debuffs || []).join(',')}`;
                    if (ovKey !== this.lastOppVitalsKey) {
                        this.lastOppVitalsKey = ovKey;
                        const pct = Math.max(0, Math.min(100, Math.round((ov.hp / Math.max(1, ov.maxHp)) * 100)));
                        const armorHtml = ov.armor > 0 ? `<span class="hx-opp-armor-chip">ARM ${ov.armor}</span>` : '';
                        const debHtml = (ov.debuffs || []).map((d) => `<span class="hx-opp-debuff-tag">${escapeHtml(d)}</span>`).join('');
                        oppVitalsEl.innerHTML = `
                            ${debHtml}${armorHtml}
                            <div class="hx-opp-hp-track"><div class="hx-opp-hp-fill ${pct <= 35 ? 'hx-opp-hp-fill--low' : ''}" style="width:${pct}%"></div></div>
                            <span class="hx-opp-hp-num">${ov.hp}/${ov.maxHp}</span>
                        `;
                    }
                } else {
                    this.lastOppVitalsKey = '';
                }
            }

            const phaseLabelMap = {
                DRAFT: 'CARD DRAFT',
                PREVIEW: 'PREVIEW',
                COMBAT: 'COMBAT',
                OVERTIME: 'OVERTIME',
                FINAL_COLLAPSE: 'FINAL COLLAPSE',
                ROUND_END: 'ROUND END',
                SPECTATOR: 'SPECTATOR',
                GAME_OVER: 'COMPLETE'
            };
            const feverTag = state.feverActive ? ' · FEVER 2X' : '';
            const roundTag = state.round > 0 ? `ROUND ${state.round}` : 'DRAFT 0';
            rLabelEl.textContent = `${roundTag} · ${phaseLabelMap[state.phase] || state.phase}${feverTag}`;
            clockEl.textContent = formatClock(state.phaseTimer);
            clockEl.classList.toggle(
                'hx-phase-clock--danger',
                state.phase === 'FINAL_COLLAPSE' || (state.phase === 'OVERTIME' && state.phaseTimer <= 10) || (state.phase === 'DRAFT' && state.phaseTimer <= 5)
            );
            subEl.textContent = state.activeArenaName
                ? `${state.activeArenaName} · ${aliveCount} ALIVE`
                : `HEROIC TOURNAMENT · ${aliveCount} ALIVE`;

            // 2. Tactical Banner + Synergy & Environmental Event Strip
            const bannerEl = document.getElementById('hx-tactical-banner');
            let bannerText = '';
            let bannerClass = 'hx-tactical-banner';
            if (state.skillBanner) {
                bannerText = state.skillBanner;
                bannerClass += ' hx-tactical-banner--accent';
            } else if (state.phase === 'COMBAT') {
                if (pm?.isBye) {
                    bannerText = 'BYE ROUND // WARM-UP AUTO-ADVANCE';
                    bannerClass += ' hx-tactical-banner--accent';
                } else if (state.activeSkillsLocked) {
                    bannerText = 'ACTIVE SKILLS LOCKED (FIRST 5S)';
                } else if (state.radarPingActive) {
                    bannerText = 'RADAR PING ACTIVE · TARGET LOCATION REVEALED (6M)';
                    bannerClass += ' hx-tactical-banner--accent';
                } else if (state.radarNextPingIn > 0) {
                    bannerText = `NEXT RADAR PING IN ${Math.ceil(state.radarNextPingIn)}S`;
                }
            } else if (state.phase === 'OVERTIME') {
                const scaleM = window.HeroicData?.HEROIC_CONFIG?.WORLD_UNITS_PER_METER || 3;
                bannerText = `OVERTIME · ENERGY ZONE SHRINKING (${Math.round(state.zoneRadius / scaleM)}M) · HOLD CENTER 3S TO WIN`;
                bannerClass += ' hx-tactical-banner--accent';
            } else if (state.phase === 'FINAL_COLLAPSE') {
                const scaleM = window.HeroicData?.HEROIC_CONFIG?.WORLD_UNITS_PER_METER || 3;
                bannerText = `FINAL COLLAPSE · ZONE CLOSING COMPLETELY (${(state.zoneRadius / scaleM).toFixed(1)}M)`;
                bannerClass += ' hx-tactical-banner--danger';
            }
            bannerEl.hidden = !bannerText;
            if (bannerText) {
                bannerEl.className = bannerClass;
                bannerEl.textContent = bannerText;
            }

            const synRow = document.getElementById('hx-synergy-row');
            const synKey = `${state.activeEnvEvent?.id || ''}|${(state.activeSynergies || []).map((s) => s.id || s.name).join(',')}`;
            if (synKey !== this.lastSynKey) {
                this.lastSynKey = synKey;
                const pills = [];
                if (state.activeEnvEvent) {
                    pills.push(`<span class="hx-env-pill">EVENT: ${escapeHtml(state.activeEnvEvent.name)}</span>`);
                }
                (state.activeSynergies || []).forEach((s) => {
                    pills.push(`<span class="hx-synergy-pill" title="${escapeHtml(s.desc)}">★ ${escapeHtml(s.name)}</span>`);
                });
                synRow.innerHTML = pills.join('');
            }

            // 3. Overtime Capture Progress
            const capWrap = document.getElementById('hx-capture-wrap');
            capWrap.hidden = !state.captureActive;
            if (state.captureActive) {
                const pct = Math.round((state.captureProgress || 0) * 100);
                document.getElementById('hx-capture-pct').textContent = `${pct}%`;
                document.getElementById('hx-capture-title').textContent =
                    state.captureOwner === 'player' ? 'CAPTURING CENTER POINT' :
                    state.captureOwner === 'opponent' ? 'ENEMY CAPTURING CENTER!' :
                    'CENTER CAPTURE POINT (3S)';
                const fillEl = document.getElementById('hx-capture-fill');
                fillEl.style.width = `${pct}%`;
                fillEl.classList.toggle('hx-capture-fill--enemy', state.captureOwner === 'opponent');
            }

            // 4. Live Active Skill Dock (Q / E)
            const dock = document.getElementById('hx-skills-dock');
            const showDock = state.phase === 'COMBAT' || state.phase === 'OVERTIME' || state.phase === 'FINAL_COLLAPSE';
            dock.hidden = !showDock;
            if (showDock) {
                const slots = state.activeSlots || [];
                ['q', 'e'].forEach((k, idx) => {
                    const slotEl = document.getElementById(`hx-slot-${k}`);
                    const nameEl = document.getElementById(`hx-slot-${k}-name`);
                    const stateEl = document.getElementById(`hx-slot-${k}-state`);
                    const s = slots[idx];
                    if (!s || !s.cardId) {
                        nameEl.textContent = `ACTIVE SLOT ${idx + 1}`;
                        stateEl.textContent = 'EMPTY';
                        slotEl.className = 'hx-skill-slot';
                    } else {
                        nameEl.textContent = s.name;
                        const locked = s.locked || s.suppressed || s.cooldown > 0 || (s.charges !== null && s.charges <= 0);
                        slotEl.className = locked ? 'hx-skill-slot hx-skill-slot--locked' : 'hx-skill-slot hx-skill-slot--ready';
                        if (s.locked) {
                            stateEl.textContent = 'LOCKED (5S)';
                        } else if (s.suppressed) {
                            stateEl.textContent = `SUPPRESSED (${Math.ceil(s.suppressedSec)}S)`;
                        } else if (s.charges !== null && s.charges <= 0) {
                            stateEl.textContent = 'USED (0 LEFT)';
                        } else if (s.cooldown > 0) {
                            stateEl.textContent = `COOLDOWN ${s.cooldown.toFixed(1)}S`;
                        } else if (s.charges !== null) {
                            stateEl.textContent = `READY · ${s.charges} CHARGE${s.charges > 1 ? 'S' : ''}`;
                        } else {
                            stateEl.textContent = 'READY';
                        }
                    }
                });

                const oppHintEl = document.getElementById('hx-opp-cd-hint');
                if (state.opponentCooldownsHint && state.opponentCooldownsHint.length > 0) {
                    oppHintEl.hidden = false;
                    oppHintEl.textContent = 'INTEL OVERWATCH // ' +
                        state.opponentCooldownsHint.map((x) => `${x.name} (${x.statusText || `${x.cd}S CD`})`).join(' · ');
                } else {
                    oppHintEl.hidden = true;
                }

                const statusStrip = document.getElementById('hx-status-strip');
                if (statusStrip) {
                    const stInfo = state.playerStatuses || { playerBuffs: [], playerDebuffs: [] };
                    const pillParts = (stInfo.playerBuffs || []).map((b) =>
                        `<span class="hx-stat-pill hx-stat-pill--${b.kind || 'buff'}">${escapeHtml(b.label)}</span>`
                    ).concat((stInfo.playerDebuffs || []).map((d) =>
                        `<span class="hx-stat-pill hx-stat-pill--debuff">${escapeHtml(d)}</span>`
                    ));
                    statusStrip.innerHTML = pillParts.join('');
                }
            }

            // 5. Phase Overlays
            this._renderDraft(state, player);
            this._renderPreview(state, player);
            this._renderRoundEnd(state);
            this._renderSpectator(state);
            this._renderBracketModal(state);
            this._renderGameOver(state);
        }

        _triggerStinger(eyebrow, title, isDanger = false) {
            const stinger = document.getElementById('hx-round-stinger');
            if (!stinger) return;
            const eb = document.getElementById('hx-stinger-eyebrow');
            const tt = document.getElementById('hx-stinger-title');
            if (eb) eb.textContent = eyebrow || '';
            if (tt) tt.textContent = title || '';
            if (this.stingerTimeout) clearTimeout(this.stingerTimeout);
            stinger.hidden = false;
            stinger.className = 'hx-round-stinger' + (isDanger ? ' hx-round-stinger--danger' : '');
            void stinger.offsetWidth; // restart CSS animation cleanly
            stinger.classList.add('is-active');
            this.stingerTimeout = setTimeout(() => {
                stinger.classList.remove('is-active');
                stinger.hidden = true;
            }, 1800);
        }

        _stopAllCardParticles() {
            this.particleTimers.forEach((timerId) => clearInterval(timerId));
            this.particleTimers.clear();
        }

        _spawnCardParticle(container, tier) {
            if (!container || !container.isConnected) return;
            const palettes = {
                C: ['#dbe6f2', '#9ba6b2', '#ffffff'],
                R: ['#4da6ff', '#8cc8ff', '#bae0ff'],
                E: ['#c07cff', '#e2b8ff', '#f472b6'],
                H: ['#00ffc8', '#6effe2', '#ffffff', '#7df9ff']
            };
            const cols = palettes[tier] || palettes.C;
            const color = cols[Math.floor(Math.random() * cols.length)];
            const p = document.createElement('span');
            p.className = 'hx-card-particle';
            const size = tier === 'H' ? (3 + Math.random() * 4) : (2.5 + Math.random() * 3);
            const leftPct = 6 + Math.random() * 88;
            const topPct = tier === 'H' ? (20 + Math.random() * 78) : (12 + Math.random() * 82);
            const dx = (Math.random() - 0.5) * 34;
            const dy = -(30 + Math.random() * (tier === 'H' ? 54 : 36));
            p.style.width = `${size.toFixed(1)}px`;
            p.style.height = `${size.toFixed(1)}px`;
            p.style.left = `${leftPct.toFixed(1)}%`;
            p.style.top = `${topPct.toFixed(1)}%`;
            p.style.background = color;
            p.style.boxShadow = `0 0 ${tier === 'H' ? 10 : 6}px ${color}`;
            p.style.setProperty('--dx', `${dx.toFixed(1)}px`);
            p.style.setProperty('--dy', `${dy.toFixed(1)}px`);
            p.addEventListener('animationend', () => p.remove(), { once: true });
            container.appendChild(p);
        }

        _renderDraft(state, player) {
            const el = document.getElementById('hx-draft-overlay');
            if (state.phase !== 'DRAFT' || !state.draft) {
                this._stopAllCardParticles();
                el.hidden = true;
                this.lastDraftKey = '';
                return;
            }
            el.hidden = false;

            const d = state.draft;
            const ow = d.pendingOverwrite;
            const key = [
                d.draftIndex,
                d.bonusReason,
                d.rerolls,
                state.feverEnabled,
                (d.choices || []).map((c) => c.id).join(','),
                ow ? `${ow.cardId}:${ow.slotType}` : ''
            ].join('|');

            if (key === this.lastDraftKey) {
                const clk = document.getElementById('hx-draft-clock');
                if (clk) {
                    clk.textContent = formatClock(state.phaseTimer);
                    clk.classList.toggle('hx-draft-clock--urgent', state.phaseTimer <= 5);
                }
                return;
            }
            this.lastDraftKey = key;
            this._stopAllCardParticles();

            const tiers = window.HeroicData?.TIERS || {};
            const tagsMeta = window.HeroicData?.TAGS || {};
            const byId = window.HeroicData?.CARD_BY_ID || {};
            const deck = player?.deck;
            const tagCounts = state.tagCounts || {};

            const cardsHtml = (d.choices || []).map((card, idx) => {
                const tInfo = tiers[card.tier] || { label: card.tier, color: '#fff' };
                const slotTxt = card.type === 'A'
                    ? `ACTIVE (Q/E) · ${card.charges ? `${card.charges} CHG` : `${card.cooldown || 15}S CD`}`
                    : (card.tier === 'H' ? 'HEROIC SLOT' : 'PASSIVE SLOT');
                const tagPills = (card.tags || []).map((tid) => {
                    const tm = tagsMeta[tid] || { label: tid, color: '#ccc' };
                    const cur = tagCounts[tid] || 0;
                    return `<span class="hx-tag-pill" style="color:${tm.color};border-color:${tm.color}55">${escapeHtml(tm.label)} (${cur}/3)</span>`;
                }).join('');
                const heroicLightHtml = card.tier === 'H'
                    ? `<div class="hx-heroic-beam"></div><div class="hx-heroic-underglow"></div>`
                    : '';
                return `
                    <div class="hx-card-scene" data-hx-scene="${idx}" data-hx-tier="${card.tier}">
                        ${heroicLightHtml}
                        <div class="hx-card-particles" data-hx-particles="${idx}"></div>
                        <div class="hx-card-flipper">
                            <div class="hx-card-face hx-card-face--back" style="color:${tInfo.color};border-color:${tInfo.color}66;">
                                <div class="hx-card-back-crest"></div>
                                <span class="hx-card-back-label">${escapeHtml(tInfo.label)} CARD</span>
                            </div>
                            <button class="hx-card-face hx-card-face--front hx-card-tile hx-card-tile--${card.tier}" data-hx-pick="${card.id}">
                                <div>
                                    <div class="hx-card-top">
                                        <span><span class="hx-key-hint">${idx + 1}</span><span class="hx-tier-badge" style="color:${tInfo.color}">${escapeHtml(tInfo.label)}</span></span>
                                        <span class="hx-slot-badge">${escapeHtml(slotTxt)}</span>
                                    </div>
                                    <h3 class="hx-card-name">${escapeHtml(card.name)}</h3>
                                    <p class="hx-card-desc">${escapeHtml(card.desc)}</p>
                                </div>
                                <div class="hx-card-tags">${tagPills}</div>
                            </button>
                        </div>
                    </div>
                `;
            }).join('');

            let overwriteHtml = '';
            if (ow) {
                const existingBtns = (ow.existingIds || []).map((eid, idx) => {
                    const ec = byId[eid];
                    return `<button class="hx-action-btn" data-hx-overwrite="${idx}">REPLACE: ${escapeHtml(ec ? ec.name : eid)}</button>`;
                }).join('');
                overwriteHtml = `
                    <div class="hx-overwrite-panel">
                        <div class="hx-eyebrow" style="color:#ff6b6b">SLOT LIMIT REACHED (${escapeHtml(ow.slotType.toUpperCase())}) // EQUIP ${escapeHtml(ow.cardName)}</div>
                        <div class="hx-overwrite-list">
                            ${existingBtns}
                            <button class="hx-action-btn" id="hx-ow-cancel">CANCEL</button>
                        </div>
                    </div>
                `;
            }

            const aCount = (deck?.activeSlots || []).filter(Boolean).length;
            const hCount = deck?.heroicSlot ? 1 : 0;
            const pCount = (deck?.passiveSlots || []).length;
            const pMax = deck?.maxPassiveSlots || 5;

            el.innerHTML = `
                <div class="hx-draft-shell">
                    <div class="hx-draft-header">
                        <div>
                            <div class="hx-eyebrow">${escapeHtml(d.bonusReason || `SYNCED TIER DRAFT // ROUND ${state.round}`)}</div>
                            <h2 class="hx-title">SELECT 1 TACTICAL CARD${d.isComeback ? ' (COMEBACK 4-CARD POOL)' : ''}</h2>
                        </div>
                        <div class="hx-draft-timer-box">
                            <span class="hx-eyebrow">AUTO-RANDOM ON 00:00</span>
                            <span class="hx-draft-clock ${state.phaseTimer <= 5 ? 'hx-draft-clock--urgent' : ''}" id="hx-draft-clock">${formatClock(state.phaseTimer)}</span>
                        </div>
                    </div>

                    ${overwriteHtml}

                    <div class="hx-draft-grid">${cardsHtml}</div>

                    ${renderSlotTray(deck)}

                    <div class="hx-draft-footer">
                        <div class="hx-deck-summary">
                            <span>ACTIVE: <strong>${aCount}/2</strong></span>
                            <span>HEROIC: <strong>${hCount}/1</strong></span>
                            <span>PASSIVE: <strong>${pCount}/${pMax}</strong></span>
                            <span>DISTINCT TAGS: <strong>${Object.keys(tagCounts).length}/6</strong></span>
                        </div>
                        <div style="display:flex;gap:10px;align-items:center;">
                            <label class="hx-fever-toggle" title="From Round 10+, losing a round costs 2 lives.">
                                <input type="checkbox" id="hx-draft-fever" ${state.feverEnabled ? 'checked' : ''} />
                                HEROIC FEVER (R10+)
                            </label>
                            <button class="hx-action-btn" id="hx-btn-reroll" ${d.rerolls <= 0 ? 'disabled' : ''}>
                                REROLL [R] (${d.rerolls}/${d.maxRerolls})
                            </button>
                            <button class="hx-action-btn" id="hx-btn-skip">
                                SKIP [S] (+1 REROLL)
                            </button>
                        </div>
                    </div>
                </div>
            `;

            // Trigger staggered 3D card flip reveal + hover particle emitters
            el.querySelectorAll('.hx-card-scene').forEach((sceneEl, idx) => {
                const tier = sceneEl.getAttribute('data-hx-tier') || 'C';
                const pLayer = sceneEl.querySelector('.hx-card-particles');
                setTimeout(() => {
                    if (sceneEl.isConnected) sceneEl.classList.add('is-flipped');
                }, 70 + idx * 120);

                // Subtle ambient rising motes for Heroic cards even before hover
                if (tier === 'H' && pLayer) {
                    const ambId = setInterval(() => {
                        if (!sceneEl.isConnected) { clearInterval(ambId); return; }
                        this._spawnCardParticle(pLayer, 'H');
                    }, 340);
                    this.particleTimers.set(`amb_${idx}`, ambId);
                }

                sceneEl.addEventListener('mouseenter', () => {
                    if (!pLayer) return;
                    // Burst immediately on hover entry
                    const burstCount = tier === 'H' ? 6 : (tier === 'E' ? 5 : (tier === 'R' ? 4 : 3));
                    for (let b = 0; b < burstCount; b++) this._spawnCardParticle(pLayer, tier);
                    const rateMs = tier === 'H' ? 70 : (tier === 'E' ? 85 : (tier === 'R' ? 105 : 130));
                    if (this.particleTimers.has(`hov_${idx}`)) clearInterval(this.particleTimers.get(`hov_${idx}`));
                    const hid = setInterval(() => {
                        if (!sceneEl.isConnected) { clearInterval(hid); return; }
                        this._spawnCardParticle(pLayer, tier);
                    }, rateMs);
                    this.particleTimers.set(`hov_${idx}`, hid);
                });

                sceneEl.addEventListener('mouseleave', () => {
                    const hid = this.particleTimers.get(`hov_${idx}`);
                    if (hid) {
                        clearInterval(hid);
                        this.particleTimers.delete(`hov_${idx}`);
                    }
                });
            });

            el.querySelectorAll('[data-hx-pick]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const cardId = btn.getAttribute('data-hx-pick');
                    const sceneEl = btn.closest('.hx-card-scene');
                    if (sceneEl) sceneEl.classList.add('is-picking');
                    this._stopAllCardParticles();
                    HeroicAudio.play('pick');
                    window.Heroic.pickDraftCard(cardId);
                });
            });
            el.querySelectorAll('[data-hx-overwrite]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const idx = parseInt(btn.getAttribute('data-hx-overwrite'), 10);
                    HeroicAudio.play('pick');
                    window.Heroic.pickDraftCard(ow.cardId, idx);
                });
            });
            const cancelBtn = el.querySelector('#hx-ow-cancel');
            if (cancelBtn) cancelBtn.addEventListener('click', () => window.Heroic.cancelOverwrite());
            const rerollBtn = el.querySelector('#hx-btn-reroll');
            if (rerollBtn) rerollBtn.addEventListener('click', () => { if (window.Heroic.rerollDraft()) HeroicAudio.play('reroll'); });
            const skipBtn = el.querySelector('#hx-btn-skip');
            if (skipBtn) skipBtn.addEventListener('click', () => { HeroicAudio.play('ready'); window.Heroic.skipDraft(); });
            const feverChk = el.querySelector('#hx-draft-fever');
            if (feverChk) feverChk.addEventListener('change', () => window.Heroic.setFeverEnabled(feverChk.checked));
        }

        _renderPreview(state, player) {
            const el = document.getElementById('hx-preview-overlay');
            if (state.phase !== 'PREVIEW' || !state.playerMatch) {
                el.hidden = true;
                this.lastPreviewKey = '';
                this.opponentExpanded = false;
                return;
            }
            el.hidden = false;

            const pm = state.playerMatch;
            const bridge = window.BRBridge || null;
            const curAtt = bridge?.getHeroicAttachments
                ? bridge.getHeroicAttachments()
                : { scope: 'iron', muzzle: 'none', handle: 'none', mag: 'standard', stock: 'standard' };
            const attSig = `${curAtt.scope}|${curAtt.muzzle}|${curAtt.handle}|${curAtt.mag}|${curAtt.stock}`;
            const pCardsSig = (player?.cards || []).join(',');
            const key = [
                state.round,
                pm.categoryId,
                pm.selectedWeapon,
                pm.lockedWeapon,
                pm.opponentId,
                pm.maverickActive,
                pm.maverickAvailable,
                (pm.opponentCards || []).join(','),
                attSig,
                pCardsSig,
                this.previewTab,
                this.previewAttachSlot,
                this.opponentExpanded ? '1' : '0'
            ].join('|');
            if (key === this.lastPreviewKey) return;
            this.lastPreviewKey = key;

            const weaponsMap = window.WEAPONS || {};
            const selWep = weaponsMap[pm.selectedWeapon] || {};
            const attachMap = bridge?.ATTACHMENTS || {};
            const gsDetails = bridge?.GUNSMITH_ATTACHMENT_DETAILS || {};
            const gsMeta = bridge?.GUNSMITH_PART_META || {};
            const getSvg = typeof bridge?.getGunsmithAttachmentSvg === 'function' ? bridge.getGunsmithAttachmentSvg : null;
            const allowedParts = typeof bridge?.getAvailableGunsmithPartsForWeapon === 'function'
                ? bridge.getAvailableGunsmithPartsForWeapon(pm.selectedWeapon)
                : ['scope', 'muzzle', 'handle', 'mag'];
            const canChangeStock = typeof bridge?.canWeaponChangeStock === 'function'
                ? bridge.canWeaponChangeStock(pm.selectedWeapon)
                : false;

            const INTEGRAL_SUPP_KEYS = ['mp5sd', 'groza4', 'honeybadger', 'asval', 'vss', 'sr3m'];
            const ALL_SLOTS = [
                { id: 'scope',  label: 'OPTIC',       def: 'iron' },
                { id: 'muzzle', label: 'MUZZLE',      def: 'none' },
                { id: 'handle', label: 'UNDERBARREL', def: 'none' },
                { id: 'mag',    label: 'MAGAZINE',    def: 'standard' },
                { id: 'stock',  label: 'STOCK',       def: 'standard' }
            ];

            if (!allowedParts.includes(this.previewAttachSlot)) {
                this.previewAttachSlot = allowedParts[0] || 'scope';
            }

            const getSlotLockReason = (slotId) => {
                if (allowedParts.includes(slotId)) return '';
                if (slotId === 'stock' && !canChangeStock) return 'FIXED';
                if (slotId === 'muzzle' && INTEGRAL_SUPP_KEYS.includes(pm.selectedWeapon)) return 'INTEGRAL';
                return 'N/A';
            };

            const getAttShort = (slotId, val) => {
                const det = gsDetails[slotId]?.[val];
                if (det?.short) return det.short;
                const raw = attachMap[slotId]?.[val]?.name;
                return raw ? raw.toUpperCase() : String(val || 'DEFAULT').toUpperCase();
            };

            const equippedModCount = ALL_SLOTS.reduce((acc, s) => {
                if (!allowedParts.includes(s.id)) return acc;
                return acc + (curAtt[s.id] && curAtt[s.id] !== s.def ? 1 : 0);
            }, 0);

            const computeBaseStats = (w) => {
                const dmg = w.damage || 30;
                const rpm = w.fireRate || 600;
                const acc = Math.max(25, Math.min(95, Math.round(92 - (w.spreadBase || 4) * 2.2 - (w.recoilClimb || 0) * 520)));
                const rec = Math.max(20, Math.min(95, Math.round(92 - (w.recoilClimb || 0.02) * 1450 - (w.recoilKickH || 0.01) * 900)));
                const mob = Math.max(25, Math.min(96, Math.round((w.moveSpeedMult || 0.92) * 92)));
                const hnd = Math.max(25, Math.min(96, Math.round(94 - (w.reloadTime || 2.0) * 14)));
                const rng = Math.max(25, Math.min(98, Math.round(((w.range1 || 90) / 180) * 85 + 15)));
                return { dmg, rpm, acc, rec, mob, hnd, rng };
            };

            const getAppliedDeltas = (overrideSlot = null, overrideVal = null) => {
                const totals = { acc: 0, rec: 0, mob: 0, hnd: 0, rng: 0 };
                ALL_SLOTS.forEach((s) => {
                    if (!allowedParts.includes(s.id)) return;
                    const v = (s.id === overrideSlot && overrideVal != null) ? overrideVal : curAtt[s.id];
                    const d = gsDetails[s.id]?.[v]?.deltas;
                    if (!d) return;
                    totals.acc += d.acc || 0;
                    totals.rec += d.rec || 0;
                    totals.mob += d.mob || 0;
                    totals.hnd += d.hnd || 0;
                    totals.rng += d.rng || 0;
                });
                return totals;
            };

            const formatWeaponModes = (wKey) => {
                const w = weaponsMap[wKey];
                if (!w) return 'AUTO';
                if (w.type === 'MELEE') return 'MELEE';
                const modes = Array.isArray(w.availableModes) && w.availableModes.length > 0 ? w.availableModes : ['AUTO'];
                return modes.join(' / ');
            };

            const selClipCap = typeof bridge?.getMaxClipFor === 'function'
                ? bridge.getMaxClipFor(pm.selectedWeapon)
                : (selWep.maxClip || 30);
            const selModesText = formatWeaponModes(pm.selectedWeapon);
            const baseStats = computeBaseStats(selWep);
            const curDeltas = getAppliedDeltas();

            // ---------- TAB 1: WEAPONS (Loadout-Style Cards + Quick Attachment Pills) ----------
            const wepButtons = pm.weapons.map((wKey, wIdx) => {
                const w = weaponsMap[wKey] || {};
                const locked = !pm.maverickActive && pm.lockedWeapon && wKey === pm.lockedWeapon;
                const selected = pm.selectedWeapon === wKey;
                const cls = locked
                    ? 'hx-wep-card hx-wep-card--locked'
                    : (selected ? 'hx-wep-card hx-wep-card--selected' : 'hx-wep-card');
                const modesTxt = formatWeaponModes(wKey);
                const statusTxt = locked ? 'LOCKED · PREV WIN' : (selected ? 'EQUIPPED' : 'SELECT');
                const numHint = wIdx < 9 ? `<span class="hx-key-hint">${wIdx + 1}</span>` : '';
                return `
                    <button class="${cls}" type="button" data-hx-weapon="${wKey}" ${locked ? 'disabled' : ''}>
                        <div class="hx-wep-card__top">
                            <span class="hx-wep-card__name">${numHint}${escapeHtml(getWeaponLabel(wKey))}</span>
                            <span class="hx-wep-card__mode">${escapeHtml(modesTxt)}</span>
                        </div>
                        <div class="hx-wep-card__meta">
                            <span>DMG <strong>${Math.round(w.damage || 30)}</strong></span>
                            <span>RPM <strong>${Math.round(w.fireRate || 600)}</strong></span>
                            <span>MAG <strong>${w.maxClip || 30}</strong></span>
                            <span class="hx-wep-card__status">${statusTxt}</span>
                        </div>
                    </button>
                `;
            }).join('');

            const quickAttachPills = ALL_SLOTS.map((s) => {
                const lockReason = getSlotLockReason(s.id);
                const val = curAtt[s.id] || s.def;
                const isCustom = !lockReason && val !== s.def;
                const valLabel = lockReason || getAttShort(s.id, val);
                return `
                    <button class="hx-quick-att ${isCustom ? 'hx-quick-att--mod' : ''} ${lockReason ? 'hx-quick-att--locked' : ''}"
                        type="button" data-hx-jump-att="${s.id}" ${lockReason ? 'disabled' : ''}>
                        <span class="hx-quick-att__k">${s.label}</span>
                        <span class="hx-quick-att__v">${escapeHtml(valLabel)}</span>
                    </button>
                `;
            }).join('');

            const maverickBtn = pm.maverickAvailable
                ? `<button class="hx-action-btn hx-action-btn--maverick" type="button" id="hx-maverick-btn">★ ACTIVATE MAVERICK WILDCARD (UNLOCK ALL WEAPONS)</button>`
                : '';

            const weaponsTabHtml = `
                ${maverickBtn}
                <div class="hx-wep-list">${wepButtons}</div>
                <div class="hx-wep-summary">
                    <div class="hx-wep-summary__head">
                        <div>
                            <span class="hx-eyebrow">EQUIPPED CONFIGURATION</span>
                            <div class="hx-wep-summary__title">${escapeHtml(getWeaponLabel(pm.selectedWeapon))} <span class="hx-mode-chip">${escapeHtml(selModesText)}</span></div>
                        </div>
                        <div class="hx-wep-summary__nums">
                            <span>DMG <strong>${Math.round(selWep.damage || 30)}</strong></span>
                            <span>RPM <strong>${Math.round(selWep.fireRate || 600)}</strong></span>
                            <span>MAG <strong>${selClipCap}</strong></span>
                        </div>
                    </div>
                    <div class="hx-quick-att-row">${quickAttachPills}</div>
                </div>
            `;

            // ---------- TAB 2: ATTACHMENTS (Loadout UI Gunsmith Style) ----------
            const attachSubtabsHtml = ALL_SLOTS.map((s) => {
                const lockReason = getSlotLockReason(s.id);
                const active = !lockReason && this.previewAttachSlot === s.id;
                const val = curAtt[s.id] || s.def;
                const isCustom = !lockReason && val !== s.def;
                return `
                    <button class="hx-gs-subtab ${active ? 'is-active' : ''} ${isCustom ? 'is-modded' : ''} ${lockReason ? 'is-locked' : ''}"
                        type="button" data-hx-att-tab="${s.id}" ${lockReason ? 'disabled' : ''}>
                        <span class="hx-gs-subtab__slot">${s.label}</span>
                        <span class="hx-gs-subtab__val">${escapeHtml(lockReason || getAttShort(s.id, val))}</span>
                    </button>
                `;
            }).join('');

            const activeSlot = this.previewAttachSlot;
            const slotOptions = Object.keys(attachMap[activeSlot] || {}).filter((optKey) => {
                if (activeSlot === 'scope' && optKey === 'pso1' && pm.selectedWeapon !== 'svd' && pm.selectedWeapon !== 'vss') {
                    return false;
                }
                return true;
            });

            const attachCardsHtml = slotOptions.map((optKey) => {
                const isEq = (curAtt[activeSlot] || gsMeta[activeSlot]?.defaultKey) === optKey;
                const det = gsDetails[activeSlot]?.[optKey] || {};
                const shortName = det.short || getAttShort(activeSlot, optKey);
                const mfg = det.mfg || 'STANDARD ISSUE';
                const svgMarkup = getSvg ? getSvg(activeSlot, optKey, true) : '';
                return `
                    <button class="hx-gs-card ${isEq ? 'is-equipped' : ''}" type="button"
                        data-hx-att-slot="${activeSlot}" data-hx-att-val="${optKey}">
                        <div class="hx-gs-card__top">
                            <span class="hx-gs-card__mfg">${escapeHtml(mfg)}</span>
                            ${isEq ? '<span class="hx-gs-card__eq">EQUIPPED</span>' : ''}
                        </div>
                        <div class="hx-gs-card__svg">${svgMarkup}</div>
                        <div class="hx-gs-card__name">${escapeHtml(shortName)}</div>
                    </button>
                `;
            }).join('');

            const renderInspectorMarkup = (slotId, valKey) => {
                const det = gsDetails[slotId]?.[valKey] || {};
                const shortName = det.short || getAttShort(slotId, valKey);
                const desc = det.desc || (attachMap[slotId]?.[valKey]?.name || 'Standard weapon component.');
                const pros = (det.pros || []).slice(0, 3).map((p) => `<span class="hx-gs-pro">${escapeHtml(p)}</span>`).join('');
                const cons = (det.cons || []).slice(0, 2).map((c) => `<span class="hx-gs-con">${escapeHtml(c)}</span>`).join('');
                const previewDeltas = getAppliedDeltas(slotId, valKey);
                const statDefs = [
                    { k: 'acc', label: 'ACC', base: baseStats.acc },
                    { k: 'rec', label: 'REC', base: baseStats.rec },
                    { k: 'mob', label: 'MOB', base: baseStats.mob },
                    { k: 'hnd', label: 'HND', base: baseStats.hnd },
                    { k: 'rng', label: 'RNG', base: baseStats.rng }
                ];
                const barsHtml = statDefs.map((st) => {
                    const curVal = Math.max(5, Math.min(100, st.base + (curDeltas[st.k] || 0)));
                    const nextVal = Math.max(5, Math.min(100, st.base + (previewDeltas[st.k] || 0)));
                    const diff = nextVal - curVal;
                    const diffTag = diff > 0
                        ? `<span class="hx-gs-delta hx-gs-delta--pos">+${diff}</span>`
                        : (diff < 0 ? `<span class="hx-gs-delta hx-gs-delta--neg">${diff}</span>` : `<span class="hx-gs-delta">${nextVal}</span>`);
                    const baseW = Math.min(curVal, nextVal);
                    const deltaW = Math.abs(diff);
                    const deltaCls = diff > 0 ? 'hx-gs-bar__delta--pos' : 'hx-gs-bar__delta--neg';
                    return `
                        <div class="hx-gs-stat">
                            <span class="hx-gs-stat__k">${st.label}</span>
                            <div class="hx-gs-bar">
                                <span class="hx-gs-bar__fill" style="width:${baseW}%"></span>
                                ${deltaW > 0 ? `<span class="hx-gs-bar__delta ${deltaCls}" style="left:${baseW}%;width:${deltaW}%"></span>` : ''}
                            </div>
                            ${diffTag}
                        </div>
                    `;
                }).join('');

                return `
                    <div class="hx-gs-inspector__head">
                        <span class="hx-gs-inspector__title">${escapeHtml(shortName)}</span>
                        <span class="hx-gs-inspector__slot">${escapeHtml((gsMeta[slotId]?.header || slotId).toUpperCase())}</span>
                    </div>
                    <p class="hx-gs-inspector__desc">${escapeHtml(desc)}</p>
                    <div class="hx-gs-proscons">${pros}${cons}</div>
                    <div class="hx-gs-stats">${barsHtml}</div>
                `;
            };

            const activeSlotVal = curAtt[activeSlot] || gsMeta[activeSlot]?.defaultKey || slotOptions[0];
            const attachmentsTabHtml = `
                <div class="hx-gs-subtabs">${attachSubtabsHtml}</div>
                <div class="hx-gs-grid">${attachCardsHtml}</div>
                <div class="hx-gs-inspector" id="hx-gs-inspector">${renderInspectorMarkup(activeSlot, activeSlotVal)}</div>
            `;

            // ---------- TAB 3: SKILL BUILD (Remade 8-Slot Build + Synergies) ----------
            const byId = window.HeroicData?.CARD_BY_ID || {};
            const tiersMeta = window.HeroicData?.TIERS || {};
            const tagsMeta = window.HeroicData?.TAGS || {};
            const deck = player?.deck || { activeSlots: [null, null], heroicSlot: null, passiveSlots: [], maxPassiveSlots: 5 };
            const coreSlots = [
                { keyBadge: 'Q', label: 'ACTIVE Q',    id: deck.activeSlots?.[0] || null },
                { keyBadge: 'E', label: 'ACTIVE E',    id: deck.activeSlots?.[1] || null },
                { keyBadge: '★', label: 'HEROIC CORE', id: deck.heroicSlot || null }
            ];
            const coreHtml = coreSlots.map((s) => {
                const c = s.id ? byId[s.id] : null;
                const tier = c?.tier || 'EMPTY';
                const cdTag = c && c.type === 'A'
                    ? (c.charges ? `${c.charges} CHG` : `${c.cooldown || 15}S CD`)
                    : (c ? (tiersMeta[c.tier]?.label || 'CORE') : 'EMPTY');
                return `
                    <div class="hx-build-card hx-build-card--core ${c ? `hx-build-card--filled hx-build-card--${tier}` : ''}">
                        <div class="hx-build-card__top">
                            <span class="hx-build-key">${s.keyBadge}</span>
                            <span class="hx-build-slot-lbl">${s.label}</span>
                            <span class="hx-build-meta">${escapeHtml(cdTag)}</span>
                        </div>
                        <div class="hx-build-card__name">${c ? escapeHtml(c.name) : 'UNASSIGNED'}</div>
                        <div class="hx-build-card__desc">${c ? escapeHtml(c.desc) : 'Draft a tactical card to fill this core slot.'}</div>
                    </div>
                `;
            }).join('');

            const maxP = deck.maxPassiveSlots || 5;
            const passivesHtml = Array.from({ length: maxP }, (_, idx) => {
                const cid = deck.passiveSlots?.[idx] || null;
                const c = cid ? byId[cid] : null;
                const tierInfo = c ? (tiersMeta[c.tier] || { label: c.tier, color: '#fff' }) : null;
                const cardTags = (c?.tags || []).map((tid) => {
                    const tm = tagsMeta[tid] || { label: tid, color: '#cbd5e1' };
                    return `<span class="hx-build-tag" style="color:${tm.color};border-color:${tm.color}55">${escapeHtml(tm.label)}</span>`;
                }).join('');
                return `
                    <div class="hx-build-card ${c ? `hx-build-card--filled hx-build-card--${c.tier}` : ''}">
                        <div class="hx-build-card__top">
                            <span class="hx-build-slot-lbl">PASSIVE ${idx + 1}</span>
                            ${tierInfo ? `<span class="hx-build-tier" style="color:${tierInfo.color}">${escapeHtml(tierInfo.label)}</span>` : '<span class="hx-build-meta">EMPTY</span>'}
                        </div>
                        <div class="hx-build-card__name">${c ? escapeHtml(c.name) : 'EMPTY MODULE'}</div>
                        <div class="hx-build-card__desc">${c ? escapeHtml(c.desc) : 'Available passive build slot.'}</div>
                        ${cardTags ? `<div class="hx-build-tags">${cardTags}</div>` : ''}
                    </div>
                `;
            }).join('');

            const tagCounts = state.tagCounts || {};
            const activeSynergies = state.activeSynergies || [];
            const synPills = activeSynergies.map((sy) =>
                `<span class="hx-synergy-pill" title="${escapeHtml(sy.desc)}">★ ${escapeHtml(sy.name)}</span>`
            ).join('');
            const tagProgPills = Object.keys(tagCounts).map((tid) => {
                const tm = tagsMeta[tid] || { label: tid, color: '#cbd5e1' };
                const cnt = tagCounts[tid] || 0;
                return `<span class="hx-build-tag ${cnt >= 3 ? 'is-max' : ''}" style="color:${tm.color};border-color:${tm.color}66">${escapeHtml(tm.label)} ${cnt}/3</span>`;
            }).join('');

            const skillsTabHtml = `
                <div class="hx-build-section">
                    <div class="hx-eyebrow">CORE ACTIVE &amp; HEROIC SLOTS</div>
                    <div class="hx-build-core-grid">${coreHtml}</div>
                </div>
                <div class="hx-build-section">
                    <div class="hx-eyebrow">PASSIVE MODULES (${(deck.passiveSlots || []).length}/${maxP})</div>
                    <div class="hx-build-passive-grid">${passivesHtml}</div>
                </div>
                <div class="hx-build-synergy-bar">
                    <span class="hx-eyebrow">SYNERGIES &amp; TAGS</span>
                    <div class="hx-build-tags">
                        ${synPills}${tagProgPills || '<span class="hx-info-label">NO TAGS YET</span>'}
                    </div>
                </div>
            `;

            const activeBodyHtml = this.previewTab === 'attachments'
                ? attachmentsTabHtml
                : (this.previewTab === 'skills' ? skillsTabHtml : weaponsTabHtml);

            // ---------- RIGHT SIDE: COLLAPSIBLE OPPONENT UI ----------
            const oppCardsDetailed = (pm.opponentCards || []).map((cid) => {
                const c = byId[cid];
                if (!c) return '';
                const tInfo = tiersMeta[c.tier] || { label: c.tier, color: '#fff' };
                const slotType = c.type === 'A' ? 'ACTIVE' : (c.tier === 'H' ? 'HEROIC' : 'PASSIVE');
                return `
                    <div class="hx-opp-card-item hx-opp-card-item--${c.tier}">
                        <div class="hx-opp-card-item__top">
                            <span class="hx-opp-card-item__name">${escapeHtml(c.name)}</span>
                            <span class="hx-opp-card-item__badge" style="color:${tInfo.color}">${escapeHtml(tInfo.label)} · ${slotType}</span>
                        </div>
                        <div class="hx-opp-card-item__desc">${escapeHtml(c.desc)}</div>
                    </div>
                `;
            }).join('') || '<div class="hx-info-label">NO CARDS EQUIPPED YET</div>';

            const oppSynPills = (pm.opponentSynergies || []).map((sy) =>
                `<span class="hx-synergy-pill" title="${escapeHtml(sy.desc)}">★ ${escapeHtml(sy.name)}</span>`
            ).join('');

            const oppWepObj = weaponsMap[pm.opponentWeapon] || {};
            const oppWepModes = pm.isBye ? '—' : formatWeaponModes(pm.opponentWeapon);
            const oppLivesText = pm.isBye ? 'BYE ROUND' : `${pm.opponentLives} / 5`;

            const oppDockHtml = this.opponentExpanded ? `
                <div class="hx-opp-dock hx-opp-dock--expanded">
                    <div class="hx-opp-exp-head">
                        <button class="hx-opp-arrow-btn hx-opp-arrow-btn--expanded" type="button" id="hx-opp-toggle"
                            aria-expanded="true" title="Collapse Opponent Info &amp; Return to Loadout">
                            <span class="hx-opp-arrow-icon" aria-hidden="true">▶</span>
                            <span class="hx-opp-arrow-lbl">HIDE INFO</span>
                        </button>
                        <div class="hx-opp-exp-ident">
                            <span class="hx-eyebrow">OPPONENT DOSSIER // 1V1 DUEL</span>
                            <h2 class="hx-title">${escapeHtml(pm.opponentName)}</h2>
                        </div>
                        <div class="hx-opp-lives-box">
                            <span class="hx-eyebrow">REMAINING LIVES</span>
                            <div class="hx-opp-lives-val">${oppLivesText}</div>
                            <div class="hx-pips">${pm.isBye ? '' : renderPips(pm.opponentLives, 5)}</div>
                        </div>
                    </div>

                    <div class="hx-opp-info-grid">
                        <div class="hx-info-row"><span class="hx-info-label">ARENA</span><span class="hx-info-val">${escapeHtml(state.activeArenaName)} · ${escapeHtml(state.activeArenaStyle)}</span></div>
                        <div class="hx-info-row"><span class="hx-info-label">OPPONENT WEAPON</span><span class="hx-info-val">${pm.isBye ? 'NONE' : `${escapeHtml(getWeaponLabel(pm.opponentWeapon))} <span class="hx-mode-chip">${escapeHtml(oppWepModes)}</span>`}</span></div>
                        ${!pm.isBye && oppWepObj.damage ? `<div class="hx-info-row"><span class="hx-info-label">WEAPON SPECS</span><span class="hx-info-val">DMG ${Math.round(oppWepObj.damage)} · ${Math.round(oppWepObj.fireRate || 600)} RPM · MAG ${oppWepObj.maxClip || 30}</span></div>` : ''}
                        <div class="hx-info-row"><span class="hx-info-label">NATURAL HP REGEN</span><span class="hx-info-val" style="color:#00ffc8">DISABLED (CARD HEAL CAP 60 HP)</span></div>
                    </div>

                    ${oppSynPills ? `<div class="hx-opp-syns"><span class="hx-eyebrow">OPPONENT SYNERGIES</span><div class="hx-mini-card-list">${oppSynPills}</div></div>` : ''}

                    <div class="hx-opp-cards-wrap">
                        <div class="hx-eyebrow">OPPONENT SKILL BUILD (${(pm.opponentCards || []).length})</div>
                        <div class="hx-opp-cards-list">${oppCardsDetailed}</div>
                    </div>
                </div>
            ` : `
                <div class="hx-opp-dock hx-opp-dock--compact">
                    <button class="hx-opp-arrow-btn" type="button" id="hx-opp-toggle"
                        aria-expanded="false" title="Expand Opponent Info [O]">
                        <span class="hx-opp-arrow-icon" aria-hidden="true">◀</span>
                    </button>
                    <div class="hx-opp-compact-body">
                        <div class="hx-opp-compact-name">${escapeHtml(pm.opponentName)} <span class="hx-key-hint" style="vertical-align:middle;">O</span></div>
                        <div class="hx-opp-compact-lives">
                            <span class="hx-opp-compact-lives-num">${oppLivesText}</span>
                            ${pm.isBye ? '' : `<div class="hx-pips">${renderPips(pm.opponentLives, 5)}</div>`}
                        </div>
                        ${pm.isBye ? '' : `<div class="hx-opp-compact-chipbar">
                            <span class="hx-mini-card-chip">${escapeHtml(getWeaponLabel(pm.opponentWeapon))}</span>
                            ${(pm.opponentCards || []).slice(0, 4).map((cid) => {
                                const c = byId[cid];
                                return c ? `<span class="hx-mini-card-chip hx-mini-card-chip--${c.tier}">${escapeHtml(c.name)}</span>` : '';
                            }).join('')}
                            ${(pm.opponentCards || []).length > 4 ? `<span class="hx-mini-card-chip">+${pm.opponentCards.length - 4}</span>` : ''}
                        </div>`}
                    </div>
                </div>
            `;

            const totalCards = (player?.cards || []).length;
            const maxSlots = 3 + (deck.maxPassiveSlots || 5);

            el.classList.toggle('hx-preview-overlay--opp-expanded', this.opponentExpanded);
            el.innerHTML = `
                <div class="hx-prep-dock" ${this.opponentExpanded ? 'hidden' : ''}>
                    <div class="hx-prep-head">
                        <div class="hx-prep-title-wrap">
                            <div class="hx-eyebrow">ROUND ${state.round} // ${escapeHtml(pm.categoryLabel)}</div>
                            <h2 class="hx-prep-title">TACTICAL PREP</h2>
                        </div>
                        <div class="hx-prep-tabs" role="tablist">
                            <button class="hx-prep-tab ${this.previewTab === 'weapons' ? 'is-active' : ''}" type="button" data-hx-prep-tab="weapons">
                                <span>WEAPONS</span><span class="hx-prep-tab__cnt">${pm.weapons.length}</span>
                            </button>
                            <button class="hx-prep-tab ${this.previewTab === 'attachments' ? 'is-active' : ''}" type="button" data-hx-prep-tab="attachments">
                                <span>ATTACHMENTS</span><span class="hx-prep-tab__cnt">${equippedModCount}/${allowedParts.length}</span>
                            </button>
                            <button class="hx-prep-tab ${this.previewTab === 'skills' ? 'is-active' : ''}" type="button" data-hx-prep-tab="skills">
                                <span>SKILL BUILD</span><span class="hx-prep-tab__cnt">${totalCards}/${maxSlots}</span>
                            </button>
                        </div>
                    </div>

                    <div class="hx-prep-body">${activeBodyHtml}</div>

                    <div class="hx-prep-footer">
                        <div class="hx-prep-foot-meta">
                            <span class="hx-prep-foot-gun">${escapeHtml(getWeaponLabel(pm.selectedWeapon))}</span>
                            <span class="hx-prep-foot-sub">${escapeHtml(selModesText)} · ${equippedModCount} MODS · ${totalCards} SKILLS</span>
                        </div>
                        <button class="hx-action-btn hx-action-btn--primary hx-prep-ready-btn" type="button" id="hx-preview-ready">LOCK IN &amp; FIGHT [ENTER]</button>
                    </div>
                </div>

                ${oppDockHtml}
            `;

            // Bind tab switching
            el.querySelectorAll('[data-hx-prep-tab]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const nextTab = btn.getAttribute('data-hx-prep-tab');
                    if (nextTab && nextTab !== this.previewTab) {
                        this.previewTab = nextTab;
                        this.lastPreviewKey = '';
                        this._renderPreview(window.Heroic?.state || state, player);
                    }
                });
            });

            // Quick jump from weapon summary attachment pill -> Attachments tab on that slot
            el.querySelectorAll('[data-hx-jump-att]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const slotId = btn.getAttribute('data-hx-jump-att');
                    if (!slotId || !allowedParts.includes(slotId)) return;
                    this.previewTab = 'attachments';
                    this.previewAttachSlot = slotId;
                    this.lastPreviewKey = '';
                    this._renderPreview(window.Heroic?.state || state, player);
                });
            });

            // Weapon selection
            el.querySelectorAll('[data-hx-weapon]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    window.Heroic.selectWeapon(btn.getAttribute('data-hx-weapon'));
                });
            });

            // Attachment slot subtabs
            el.querySelectorAll('[data-hx-att-tab]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const slotId = btn.getAttribute('data-hx-att-tab');
                    if (slotId && slotId !== this.previewAttachSlot) {
                        this.previewAttachSlot = slotId;
                        this.lastPreviewKey = '';
                        this._renderPreview(window.Heroic?.state || state, player);
                    }
                });
            });

            // Attachment option cards (click to equip, hover for live inspector preview)
            const inspectorEl = el.querySelector('#hx-gs-inspector');
            el.querySelectorAll('[data-hx-att-val]').forEach((btn) => {
                const slotId = btn.getAttribute('data-hx-att-slot');
                const valKey = btn.getAttribute('data-hx-att-val');
                btn.addEventListener('click', () => {
                    window.Heroic.setAttachment(slotId, valKey);
                });
                btn.addEventListener('mouseenter', () => {
                    if (inspectorEl) inspectorEl.innerHTML = renderInspectorMarkup(slotId, valKey);
                });
                btn.addEventListener('mouseleave', () => {
                    if (inspectorEl) inspectorEl.innerHTML = renderInspectorMarkup(activeSlot, activeSlotVal);
                });
            });

            // Opponent expand/collapse arrow toggle (hides player's gun selection & skill build when expanded)
            const oppToggleBtn = el.querySelector('#hx-opp-toggle');
            if (oppToggleBtn) {
                oppToggleBtn.addEventListener('click', () => {
                    this.opponentExpanded = !this.opponentExpanded;
                    this.lastPreviewKey = '';
                    this._renderPreview(window.Heroic?.state || state, player);
                });
            }

            const mavBtn = el.querySelector('#hx-maverick-btn');
            if (mavBtn) mavBtn.addEventListener('click', () => window.Heroic.activateMaverickWildcard());
            const readyBtn = el.querySelector('#hx-preview-ready');
            if (readyBtn) readyBtn.addEventListener('click', () => window.Heroic.readyFromPreview());
        }

        _renderRoundEnd(state) {
            const el = document.getElementById('hx-round-end-modal');
            if (state.phase !== 'ROUND_END' || !state.roundOutcome) {
                el.hidden = true;
                this.lastRoundEndKey = '';
                return;
            }
            el.hidden = false;
            const key = `${state.round}|${state.roundOutcome.won}|${state.roundOutcome.reason}`;
            if (key === this.lastRoundEndKey) return;
            this.lastRoundEndKey = key;

            const o = state.roundOutcome;
            const title = o.isBye ? 'BYE ROUND CLEARED' : (o.won ? 'ROUND VICTORY' : 'ROUND DEFEAT');
            const cls = o.won ? 'hx-outcome-big hx-outcome-big--win' : 'hx-outcome-big hx-outcome-big--loss';

            el.innerHTML = `
                <div class="hx-modal-box">
                    <div class="hx-eyebrow">ROUND ${state.round} COMPLETE · ENTERING CARD DRAFT</div>
                    <h2 class="${cls}">${title}</h2>
                    <div class="hx-outcome-bar ${o.won ? '' : 'hx-outcome-bar--loss'}"></div>
                    <div class="hx-info-row"><span class="hx-info-label">RESOLUTION</span><span class="hx-info-val">${escapeHtml(o.reason)}</span></div>
                    <div class="hx-info-row"><span class="hx-info-label">DAMAGE DEALT / TAKEN</span><span class="hx-info-val">${o.playerDmg} / ${o.opponentDmg}</span></div>
                    ${o.lockedNextWeapon ? `<div class="hx-info-row"><span class="hx-info-label">NEXT ROUND LOCKOUT</span><span class="hx-info-val" style="color:#ff6b6b">${escapeHtml(getWeaponLabel(o.lockedNextWeapon))} LOCKED</span></div>` : ''}
                    ${o.comebackGranted ? `<div class="hx-info-row"><span class="hx-info-label">COMEBACK BONUS</span><span class="hx-info-val" style="color:#00ffc8">+1 REROLL &amp; 4 CARDS NEXT DRAFT</span></div>` : ''}
                    ${o.lastLifeArmed ? `<div class="hx-info-row"><span class="hx-info-label">LAST LIFE BONUS</span><span class="hx-info-val" style="color:#00ffc8">EXTRA DRAFT ARMED (1 LIFE LEFT)</span></div>` : ''}
                </div>
            `;
        }

        _renderSpectator(state) {
            const el = document.getElementById('hx-spectator-modal');
            const isByeCombat = state.phase === 'COMBAT' && Boolean(state.playerMatch?.isBye);
            if (state.phase !== 'SPECTATOR' && !isByeCombat) {
                el.hidden = true;
                this.lastSpectatorKey = '';
                return;
            }
            el.hidden = false;
            const alive = state.competitors.filter((c) => c.alive).length;
            const key = `${state.phase}|${isByeCombat}|${state.round}|${alive}|${state.spectatorVotedId}|${(state.spectatorVoteOptions || []).map((e) => e.id).join(',')}`;
            if (key === this.lastSpectatorKey) {
                const t = document.getElementById('hx-spec-timer');
                if (t) t.textContent = formatClock(state.phaseTimer);
                return;
            }
            this.lastSpectatorKey = key;

            const votesHtml = (state.spectatorVoteOptions || []).map((ev) => {
                const active = state.spectatorVotedId === ev.id;
                return `
                    <button class="hx-vote-card ${active ? 'hx-vote-card--active' : ''}" data-hx-vote="${ev.id}">
                        <span class="hx-eyebrow" style="color:${active ? '#00ffc8' : 'rgba(255,255,255,0.5)'}">${active ? 'VOTED ✓' : 'VOTE EVENT'}</span>
                        <span class="hx-weapon-name">${escapeHtml(ev.name)}</span>
                        <span class="hx-card-desc" style="font-size:11px;">${escapeHtml(ev.desc)}</span>
                    </button>
                `;
            }).join('');

            const wp = state.spectatorWatchPair;
            el.innerHTML = `
                <div class="hx-modal-box">
                    <div class="hx-eyebrow">${isByeCombat ? 'BYE ROUND // WARM-UP & SPECTATOR EVENT VOTE' : 'ELIMINATED // SPECTATOR ENVIRONMENTAL EVENT VOTE'}</div>
                    <h2 class="hx-title">${isByeCombat ? `FREE ROUND ADVANCEMENT · ${alive} OPERATIVES LEFT` : `TOURNAMENT IN PROGRESS · ${alive} OPERATIVES LEFT`}</h2>
                    ${wp ? `<div class="hx-info-row"><span class="hx-info-label">FEATURED MATCHUP</span><span class="hx-info-val">${escapeHtml(wp.aName)} (${wp.aLives}♥) VS ${escapeHtml(wp.bName)} (${wp.bLives}♥)</span></div>` : ''}
                    <div class="hx-info-row"><span class="hx-info-label">${isByeCombat ? 'AUTO-ADVANCING TO DRAFT IN' : 'NEXT ROUND SIMULATING IN'}</span><span class="hx-info-val" id="hx-spec-timer">${formatClock(state.phaseTimer)}</span></div>
                    <div class="hx-eyebrow" style="margin-top:4px;">VOTE NEXT ROUND ENVIRONMENTAL EVENT</div>
                    <div class="hx-vote-grid">${votesHtml}</div>
                    <div class="hx-modal-actions">
                        ${isByeCombat
                            ? `<button class="hx-action-btn hx-action-btn--primary" id="hx-bye-skip">SKIP WARM-UP &amp; ADVANCE TO DRAFT</button>`
                            : `<button class="hx-action-btn hx-action-btn--primary" id="hx-spec-next">SIMULATE NEXT ROUND</button>
                               <button class="hx-action-btn" id="hx-spec-finish">VIEW FINAL STANDINGS</button>
                               <button class="hx-action-btn" id="hx-spec-exit">LEAVE TO MENU</button>`
                        }
                    </div>
                </div>
            `;

            el.querySelectorAll('[data-hx-vote]').forEach((btn) => {
                btn.addEventListener('click', () => window.Heroic.voteEnvironmentalEvent(btn.getAttribute('data-hx-vote')));
            });
            el.querySelector('#hx-bye-skip')?.addEventListener('click', () => window.Heroic.skipByeWarmup());
            el.querySelector('#hx-spec-next')?.addEventListener('click', () => window.Heroic.advanceSpectatorRound());
            el.querySelector('#hx-spec-finish')?.addEventListener('click', () => window.Heroic.finishFromSpectator());
            el.querySelector('#hx-spec-exit')?.addEventListener('click', () => window.Heroic.exitMatch(true));
        }

        _renderBracketModal(state) {
            const el = document.getElementById('hx-bracket-modal');
            if (!el) return;
            if (!this.bracketOpen || state.phase === 'GAME_OVER') {
                el.hidden = true;
                this.lastBracketKey = '';
                return;
            }
            el.hidden = false;

            const tel = window.HeroicTelemetry ? window.HeroicTelemetry.getReport() : null;
            const compSig = (state.competitors || []).map((c) => `${c.id}:${c.lives}:${c.wins}:${(c.cards || []).length}`).join(',');
            const brkKey = `${this.bracketTab}|${state.round}|${state.phase}|${compSig}|${tel?.rounds || 0}|${(tel?.cardFlags || []).length}`;
            if (brkKey === this.lastBracketKey) return;
            this.lastBracketKey = brkKey;

            const sorted = (state.competitors || []).slice().sort((a, b) => {
                if (a.alive !== b.alive) return a.alive ? -1 : 1;
                if (a.lives !== b.lives) return b.lives - a.lives;
                return b.wins - a.wins;
            });
            const compName = (id) => (state.competitors.find((c) => c.id === id)?.name || id);

            let bodyHtml = '';
            if (this.bracketTab === 'telemetry') {
                const byId = window.HeroicData?.CARD_BY_ID || {};
                const warnList = (tel?.warnings || []).map((w) => `<div class="hx-info-row"><span class="hx-info-label" style="color:#ff6b6b">WARNING</span><span class="hx-info-val">${escapeHtml(w)}</span></div>`).join('')
                    || '<div class="hx-info-row"><span class="hx-info-label">BALANCE STATUS</span><span class="hx-info-val" style="color:#00ffc8">WITHIN GDD V4.0 TARGETS</span></div>';
                const cardFlagRows = (tel?.cardFlags || []).slice(0, 8).map((f) => {
                    const c = byId[f.id];
                    return `<tr><td>${escapeHtml(c ? c.name : f.id)}</td><td>${escapeHtml(f.issue)}</td><td>${(f.value * 100).toFixed(1)}%</td></tr>`;
                }).join('') || '<tr><td colspan="3" style="color:rgba(255,255,255,0.45)">No card pick/win threshold violations logged yet.</td></tr>';

                bodyHtml = `
                    <div class="hx-telemetry-strip">
                        <div><span class="hx-eyebrow">OVERTIME RATE</span><div>${((tel?.overtimeRate || 0) * 100).toFixed(1)}% (15–25%)</div></div>
                        <div><span class="hx-eyebrow">FIRST-5S DEATH</span><div>${((tel?.first5sDeathRate || 0) * 100).toFixed(1)}% (&le;20%)</div></div>
                        <div><span class="hx-eyebrow">POST-BYE WIN</span><div>${((tel?.postByeWinRate || 0) * 100).toFixed(1)}% (&le;58%)</div></div>
                    </div>
                    ${warnList}
                    <table class="hx-standings-table">
                        <thead><tr><th>CARD</th><th>FLAG</th><th>OBSERVED</th></tr></thead>
                        <tbody>${cardFlagRows}</tbody>
                    </table>
                    <div class="hx-modal-actions" style="margin-top:12px;">
                        <button class="hx-action-btn" id="hx-tel-export" type="button">EXPORT JSON</button>
                        <button class="hx-action-btn" id="hx-tel-reset" type="button">RESET DATA</button>
                    </div>
                `;
            } else {
                const pairsHtml = (state.pairings || []).map((p) => {
                    return `<span class="hx-mini-card-chip">${escapeHtml(compName(p.aId))} VS ${escapeHtml(compName(p.bId))}</span>`;
                }).join('');
                const byeHtml = state.byeCompetitorId
                    ? `<span class="hx-mini-card-chip hx-mini-card-chip--H">BYE: ${escapeHtml(compName(state.byeCompetitorId))}</span>`
                    : '';
                const rows = sorted.map((c, idx) => `
                    <tr class="${c.isPlayer ? 'hx-standings-row--me' : ''}">
                        <td>#${idx + 1}</td>
                        <td>${c.isPlayer ? `[ ${escapeHtml(c.name)} ]` : escapeHtml(c.name)}</td>
                        <td><div class="hx-pips">${renderPips(c.lives, c.maxLives)}</div></td>
                        <td>${c.wins}W / ${c.losses}L</td>
                        <td>${(c.cards || []).length}</td>
                    </tr>
                `).join('');

                bodyHtml = `
                    <div class="hx-eyebrow">CURRENT ROUND PAIRINGS</div>
                    <div class="hx-mini-card-list">${pairsHtml || '<span class="hx-info-label">PENDING DRAFT 0</span>'}${byeHtml}</div>
                    <table class="hx-standings-table">
                        <thead><tr><th>#</th><th>OPERATIVE</th><th>LIVES</th><th>W / L</th><th>CARDS</th></tr></thead>
                        <tbody>${rows}</tbody>
                    </table>
                `;
            }

            el.innerHTML = `
                <div class="hx-modal-box">
                    <div class="hx-eyebrow">HEROIC TOURNAMENT // LIVE BRACKET &amp; TELEMETRY [TAB]</div>
                    <div class="hx-modal-tabs">
                        <button class="hx-action-btn ${this.bracketTab === 'bracket' ? 'hx-action-btn--primary' : ''}" id="hx-tab-bracket">BRACKET (12)</button>
                        <button class="hx-action-btn ${this.bracketTab === 'telemetry' ? 'hx-action-btn--primary' : ''}" id="hx-tab-tel">TELEMETRY INSPECTOR</button>
                        <button class="hx-action-btn" id="hx-tab-close" style="margin-left:auto;">CLOSE [ESC]</button>
                    </div>
                    ${bodyHtml}
                </div>
            `;

            el.querySelector('#hx-tab-bracket')?.addEventListener('click', () => { this.bracketTab = 'bracket'; this.lastBracketKey = ''; this.render(window.Heroic.state); });
            el.querySelector('#hx-tab-tel')?.addEventListener('click', () => { this.bracketTab = 'telemetry'; this.lastBracketKey = ''; this.render(window.Heroic.state); });
            el.querySelector('#hx-tab-close')?.addEventListener('click', () => { this.bracketOpen = false; this.lastBracketKey = ''; this.render(window.Heroic.state); });
            el.querySelector('#hx-tel-reset')?.addEventListener('click', () => {
                if (window.HeroicTelemetry) window.HeroicTelemetry.reset();
                this.lastBracketKey = '';
                this.render(window.Heroic.state);
            });
            el.querySelector('#hx-tel-export')?.addEventListener('click', () => {
                if (!window.HeroicTelemetry || typeof window.HeroicTelemetry.exportJson !== 'function') return;
                const json = window.HeroicTelemetry.exportJson();
                try {
                    const blob = new Blob([json], { type: 'application/json' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url;
                    a.download = 'heroic-telemetry.json';
                    document.body.appendChild(a);
                    a.click();
                    a.remove();
                    setTimeout(() => URL.revokeObjectURL(url), 1000);
                } catch (e) {
                    try { navigator.clipboard?.writeText?.(json); } catch (_) {}
                }
            });
        }

        _renderGameOver(state) {
            const el = document.getElementById('hx-gameover-modal');
            if (state.phase !== 'GAME_OVER') {
                el.hidden = true;
                this.lastGameOverKey = '';
                return;
            }
            el.hidden = false;
            const key = `GO|${state.round}|${state.playerPlacement}|${state.feverEnabled}`;
            if (key === this.lastGameOverKey) return;
            this.lastGameOverKey = key;

            const isChamp = state.playerPlacement === 1;
            const rows = state.competitors.map((c, idx) => `
                <tr class="${c.isPlayer ? 'hx-standings-row--me' : ''}">
                    <td>#${idx + 1}</td>
                    <td>${c.isPlayer ? `[ ${escapeHtml(c.name)} ]` : escapeHtml(c.name)}</td>
                    <td>${c.lives} / ${c.maxLives}</td>
                    <td>${c.wins}W / ${c.losses}L</td>
                    <td>${(c.cards || []).length} CARDS</td>
                    <td>${c.totalDamage}</td>
                </tr>
            `).join('');

            const tel = window.HeroicTelemetry ? window.HeroicTelemetry.getReport() : null;
            const telHtml = tel ? `
                <div class="hx-telemetry-strip">
                    <div><span class="hx-eyebrow">OVERTIME RATE</span><div>${(tel.overtimeRate * 100).toFixed(0)}% (15–25% TARGET)</div></div>
                    <div><span class="hx-eyebrow">FIRST-5S DEATH</span><div>${(tel.first5sDeathRate * 100).toFixed(0)}% (&le;20% TARGET)</div></div>
                    <div><span class="hx-eyebrow">ROUNDS LOGGED</span><div>${tel.rounds} ROUNDS · ${tel.warnings.length} FLAGS</div></div>
                </div>
            ` : '';

            el.innerHTML = `
                <div class="hx-modal-box">
                    <div class="hx-eyebrow">HEROIC TOURNAMENT COMPLETE · ${state.round} ROUNDS</div>
                    <h2 class="hx-outcome-big ${isChamp ? 'hx-outcome-big--win' : 'hx-outcome-big--loss'}">
                        ${isChamp ? 'TOURNAMENT CHAMPION · #1' : `ELIMINATED · #${state.playerPlacement} / 12`}
                    </h2>
                    <table class="hx-standings-table">
                        <thead>
                            <tr><th>#</th><th>OPERATIVE</th><th>LIVES</th><th>W / L</th><th>BUILD</th><th>DAMAGE</th></tr>
                        </thead>
                        <tbody>${rows}</tbody>
                    </table>
                    ${telHtml}
                    <div class="hx-modal-actions">
                        <label class="hx-fever-toggle">
                            <input type="checkbox" id="hx-go-fever" ${state.feverEnabled ? 'checked' : ''} />
                            HEROIC FEVER (R10+ 2X LOSS)
                        </label>
                        <button class="hx-action-btn" id="hx-go-menu">RETURN TO MENU</button>
                        <button class="hx-action-btn hx-action-btn--primary" id="hx-go-retry">PLAY AGAIN</button>
                    </div>
                </div>
            `;

            const feverChk = el.querySelector('#hx-go-fever');
            if (feverChk) feverChk.addEventListener('change', () => window.Heroic.setFeverEnabled(feverChk.checked));
            el.querySelector('#hx-go-menu')?.addEventListener('click', () => window.Heroic.exitMatch(true));
            el.querySelector('#hx-go-retry')?.addEventListener('click', () => window.Heroic.startMatch({ feverEnabled: state.feverEnabled }));
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => { window.HeroicOverlay = new HeroicOverlayController(); });
    } else {
        window.HeroicOverlay = new HeroicOverlayController();
    }
})();
