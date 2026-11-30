/**
 * heroicTelemetry.js — Playtest Balance Telemetry & Warning Thresholds (GDD v4.0 Phase 4)
 *
 * Tracks GDD v4.0 warning thresholds:
 *  - Card Win Rate outside 45%–55% or Pick Rate > 60% / < 10%
 *  - Overtime Round Rate outside 15%–25%
 *  - First-5-Second Combat Death Rate > 20%
 *  - Post-Bye Next-Round Win Rate > 58%
 */
(function () {
    'use strict';

    const STORAGE_KEY = 'heroic_telemetry_v4';

    class HeroicTelemetry {
        constructor() {
            this.data = this._load();
        }

        _empty() {
            return {
                matches: 0,
                rounds: 0,
                overtimeRounds: 0,
                first5sDeaths: 0,
                postByeRounds: 0,
                postByeWins: 0,
                cardOffered: {},
                cardPicked: {},
                cardRoundsPlayed: {},
                cardRoundsWon: {}
            };
        }

        _load() {
            try {
                const raw = localStorage.getItem(STORAGE_KEY);
                if (!raw) return this._empty();
                return Object.assign(this._empty(), JSON.parse(raw));
            } catch {
                return this._empty();
            }
        }

        _save() {
            try {
                localStorage.setItem(STORAGE_KEY, JSON.stringify(this.data));
            } catch { /* quota ignore */ }
        }

        reset() {
            this.data = this._empty();
            this._save();
        }

        recordMatchStart() {
            this.data.matches += 1;
            this._save();
        }

        recordDraftOffer(offeredCardIds, pickedCardId) {
            (offeredCardIds || []).forEach((id) => {
                this.data.cardOffered[id] = (this.data.cardOffered[id] || 0) + 1;
            });
            if (pickedCardId) {
                this.data.cardPicked[pickedCardId] = (this.data.cardPicked[pickedCardId] || 0) + 1;
            }
            this._save();
        }

        recordBotDraftPick(offeredCardIds, pickedCardId) {
            this.recordDraftOffer(offeredCardIds, pickedCardId);
        }

        exportJson() {
            return JSON.stringify({
                exportedAt: new Date().toISOString(),
                data: this.data,
                report: this.getReport()
            }, null, 2);
        }

        recordRoundEnd({ reachedOvertime, combatDurationSec, playerWon, playerCardIds, wasPostBye }) {
            this.data.rounds += 1;
            if (reachedOvertime) this.data.overtimeRounds += 1;
            if (typeof combatDurationSec === 'number' && combatDurationSec <= 5.0) {
                this.data.first5sDeaths += 1;
            }
            if (wasPostBye) {
                this.data.postByeRounds += 1;
                if (playerWon) this.data.postByeWins += 1;
            }
            (playerCardIds || []).forEach((id) => {
                this.data.cardRoundsPlayed[id] = (this.data.cardRoundsPlayed[id] || 0) + 1;
                if (playerWon) {
                    this.data.cardRoundsWon[id] = (this.data.cardRoundsWon[id] || 0) + 1;
                }
            });
            this._save();
        }

        getReport() {
            const d = this.data;
            const otRate = d.rounds > 0 ? d.overtimeRounds / d.rounds : 0;
            const f5Rate = d.rounds > 0 ? d.first5sDeaths / d.rounds : 0;
            const byeWinRate = d.postByeRounds > 0 ? d.postByeWins / d.postByeRounds : 0;

            const warnings = [];
            if (d.rounds >= 5 && (otRate < 0.15 || otRate > 0.25)) {
                warnings.push(`Overtime rate ${(otRate * 100).toFixed(1)}% outside 15%–25% target.`);
            }
            if (d.rounds >= 5 && f5Rate > 0.20) {
                warnings.push(`First-5s death rate ${(f5Rate * 100).toFixed(1)}% exceeds 20% cap.`);
            }
            if (d.postByeRounds >= 3 && byeWinRate > 0.58) {
                warnings.push(`Post-Bye win rate ${(byeWinRate * 100).toFixed(1)}% exceeds 58% cap.`);
            }

            const cardFlags = [];
            Object.keys(d.cardOffered).forEach((id) => {
                const offered = d.cardOffered[id] || 0;
                const picked = d.cardPicked[id] || 0;
                const played = d.cardRoundsPlayed[id] || 0;
                const won = d.cardRoundsWon[id] || 0;
                const pickRate = offered > 0 ? picked / offered : 0;
                const winRate = played > 0 ? won / played : null;
                if (offered >= 4 && (pickRate > 0.60 || pickRate < 0.10)) {
                    cardFlags.push({ id, issue: 'PICK_RATE', value: pickRate });
                }
                if (played >= 4 && winRate !== null && (winRate < 0.45 || winRate > 0.55)) {
                    cardFlags.push({ id, issue: 'WIN_RATE', value: winRate });
                }
            });

            return {
                matches: d.matches,
                rounds: d.rounds,
                overtimeRate: otRate,
                first5sDeathRate: f5Rate,
                postByeWinRate: byeWinRate,
                warnings,
                cardFlags
            };
        }
    }

    window.HeroicTelemetry = new HeroicTelemetry();
})();
