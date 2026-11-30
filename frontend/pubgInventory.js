/* ============================================================================
   PUBG SURVIVOR INVENTORY SYSTEM & UI REMAKE
   - 3D Gun Models loaded directly from .glb files (Three.js WebGL)
   - Only 2 Weapon Slots (Primary & Secondary), 1 Melee Slot, 1 Utility Slot
   - Accurate EMPTY state when no weapon is equipped in a slot
   - Anti-flicker backpack item action buttons with DOM signature diffing
   - Clean tactical equipment panel (Helmet, Backpack, Vest, Holster)
   ============================================================================ */

(function (window) {
    'use strict';

    // SVG icon library for items and equipment slots
    const SVG = {
        // --- Ammo Boxes ---
        ammo_9mm: `<svg viewBox="0 0 44 32" class="pubg-svg-icon">
            <defs>
                <linearGradient id="g9mm" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#f59e0b"/>
                    <stop offset="50%" stop-color="#d97706"/>
                    <stop offset="100%" stop-color="#92400e"/>
                </linearGradient>
            </defs>
            <rect x="3" y="5" width="38" height="23" rx="2" fill="url(#g9mm)" stroke="#fbbf24" stroke-width="1.2"/>
            <rect x="5" y="8" width="34" height="6" fill="#78350f" opacity="0.6"/>
            <line x1="3" y1="16" x2="41" y2="16" stroke="#fbbf24" stroke-width="0.8" opacity="0.6"/>
            <text x="22" y="23" font-family="sans-serif" font-size="8" font-weight="900" fill="#fef3c7" text-anchor="middle" letter-spacing="0.5">9mm</text>
        </svg>`,

        ammo_556: `<svg viewBox="0 0 44 32" class="pubg-svg-icon">
            <defs>
                <linearGradient id="g556" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#4ade80"/>
                    <stop offset="40%" stop-color="#16a34a"/>
                    <stop offset="100%" stop-color="#14532d"/>
                </linearGradient>
            </defs>
            <rect x="3" y="5" width="38" height="23" rx="2" fill="url(#g556)" stroke="#86efac" stroke-width="1.2"/>
            <rect x="5" y="8" width="34" height="6" fill="#064e3b" opacity="0.6"/>
            <line x1="3" y1="16" x2="41" y2="16" stroke="#86efac" stroke-width="0.8" opacity="0.6"/>
            <text x="22" y="23" font-family="sans-serif" font-size="8" font-weight="900" fill="#f0fdf4" text-anchor="middle" letter-spacing="0.5">5.56</text>
        </svg>`,

        ammo_762: `<svg viewBox="0 0 44 32" class="pubg-svg-icon">
            <defs>
                <linearGradient id="g762" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#ef4444"/>
                    <stop offset="50%" stop-color="#b91c1c"/>
                    <stop offset="100%" stop-color="#7f1d1d"/>
                </linearGradient>
            </defs>
            <rect x="3" y="5" width="38" height="23" rx="2" fill="url(#g762)" stroke="#fca5a5" stroke-width="1.2"/>
            <rect x="5" y="8" width="34" height="6" fill="#450a0a" opacity="0.6"/>
            <line x1="3" y1="16" x2="41" y2="16" stroke="#fca5a5" stroke-width="0.8" opacity="0.6"/>
            <text x="22" y="23" font-family="sans-serif" font-size="8" font-weight="900" fill="#fef2f2" text-anchor="middle" letter-spacing="0.5">7.62</text>
        </svg>`,

        ammo_300mag: `<svg viewBox="0 0 44 32" class="pubg-svg-icon">
            <defs>
                <linearGradient id="g300" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#64748b"/>
                    <stop offset="50%" stop-color="#334155"/>
                    <stop offset="100%" stop-color="#0f172a"/>
                </linearGradient>
            </defs>
            <rect x="3" y="5" width="38" height="23" rx="2" fill="url(#g300)" stroke="#cbd5e1" stroke-width="1.2"/>
            <rect x="5" y="8" width="34" height="6" fill="#020617" opacity="0.7"/>
            <line x1="3" y1="16" x2="41" y2="16" stroke="#cbd5e1" stroke-width="0.8" opacity="0.6"/>
            <text x="22" y="23" font-family="sans-serif" font-size="7.5" font-weight="900" fill="#f8fafc" text-anchor="middle" letter-spacing="0.2">.300</text>
        </svg>`,

        ammo_12g: `<svg viewBox="0 0 44 32" class="pubg-svg-icon">
            <defs>
                <linearGradient id="g12g" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#dc2626"/>
                    <stop offset="50%" stop-color="#991b1b"/>
                    <stop offset="100%" stop-color="#450a0a"/>
                </linearGradient>
            </defs>
            <rect x="3" y="5" width="38" height="23" rx="2" fill="url(#g12g)" stroke="#f87171" stroke-width="1.2"/>
            <text x="22" y="22" font-family="sans-serif" font-size="8" font-weight="900" fill="#ffffff" text-anchor="middle">12G</text>
        </svg>`,

        ammo_45acp: `<svg viewBox="0 0 44 32" class="pubg-svg-icon">
            <defs>
                <linearGradient id="g45" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#0284c7"/>
                    <stop offset="50%" stop-color="#0369a1"/>
                    <stop offset="100%" stop-color="#075985"/>
                </linearGradient>
            </defs>
            <rect x="3" y="5" width="38" height="23" rx="2" fill="url(#g45)" stroke="#38bdf8" stroke-width="1.2"/>
            <text x="22" y="22" font-family="sans-serif" font-size="8" font-weight="900" fill="#f0f9ff" text-anchor="middle">.45</text>
        </svg>`,

        // --- Medical & Boost ---
        firstaid: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <rect x="3" y="4" width="30" height="24" rx="3" fill="#ffffff" stroke="#e2e8f0" stroke-width="1"/>
            <path d="M15 9 H21 V13 H25 V19 H21 V23 H15 V19 H11 V13 H15 Z" fill="#ef4444"/>
        </svg>`,

        medkit: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <rect x="2" y="5" width="32" height="23" rx="3" fill="#15803d" stroke="#22c55e" stroke-width="1.2"/>
            <rect x="13" y="2" width="10" height="4" rx="1" fill="#0f172a"/>
            <path d="M15 10 H21 V13 H24 V19 H21 V22 H15 V19 H12 V13 H15 Z" fill="#ffffff"/>
        </svg>`,

        bandage: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <rect x="5" y="7" width="26" height="18" rx="2" fill="#f8fafc" stroke="#cbd5e1" stroke-width="1"/>
            <line x1="9" y1="7" x2="9" y2="25" stroke="#94a3b8" stroke-width="1"/>
            <line x1="14" y1="7" x2="14" y2="25" stroke="#94a3b8" stroke-width="1"/>
            <line x1="19" y1="7" x2="19" y2="25" stroke="#94a3b8" stroke-width="1"/>
            <line x1="24" y1="7" x2="24" y2="25" stroke="#94a3b8" stroke-width="1"/>
        </svg>`,

        energydrink: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <rect x="11" y="4" width="14" height="24" rx="3" fill="#0284c7" stroke="#38bdf8" stroke-width="1"/>
            <rect x="13" y="2" width="10" height="3" fill="#cbd5e1"/>
            <path d="M15 8 L19 14 L17 14 L21 22 L17 16 L19 16 Z" fill="#facc15"/>
        </svg>`,

        painkiller: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <rect x="10" y="5" width="16" height="22" rx="3" fill="#f8fafc" stroke="#e2e8f0" stroke-width="1"/>
            <rect x="12" y="2" width="12" height="4" rx="1" fill="#ea580c"/>
            <rect x="10" y="11" width="16" height="6" fill="#ea580c"/>
        </svg>`,

        // --- Throwables ---
        frag: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <circle cx="18" cy="18" r="9" fill="#3f4f34" stroke="#65a30d" stroke-width="1.2"/>
            <rect x="16" y="5" width="4" height="5" fill="#475569"/>
            <path d="M14 6 C14 3, 22 3, 22 6" stroke="#94a3b8" stroke-width="1.5" fill="none"/>
        </svg>`,

        smoke: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <rect x="12" y="6" width="12" height="20" rx="2" fill="#cbd5e1" stroke="#94a3b8" stroke-width="1"/>
            <rect x="14" y="3" width="8" height="4" fill="#64748b"/>
            <rect x="12" y="12" width="12" height="4" fill="#94a3b8"/>
        </svg>`,

        molotov: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <path d="M15 4 H21 V10 L25 15 V26 H11 V15 L15 10 Z" fill="#991b1b" stroke="#f87171" stroke-width="1"/>
            <rect x="16" y="1" width="4" height="4" fill="#f59e0b"/>
        </svg>`,

        flashbang: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <rect x="12" y="7" width="12" height="19" rx="2" fill="#71717a" stroke="#a1a1aa" stroke-width="1"/>
            <rect x="14" y="3" width="8" height="5" fill="#3f3f46"/>
            <circle cx="18" cy="16" r="3" fill="#38bdf8"/>
        </svg>`,

        // --- Attachments generic ---
        attachment: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <rect x="8" y="8" width="20" height="16" rx="2" fill="#334155" stroke="#94a3b8" stroke-width="1"/>
            <circle cx="18" cy="16" r="4" fill="none" stroke="#e2e8f0" stroke-width="1.5"/>
        </svg>`,

        // --- Attachment Placeholders ---
        slot_scope: `<svg viewBox="0 0 24 24" class="pubg-slot-svg"><circle cx="12" cy="12" r="7" stroke="currentColor" stroke-width="1.5" fill="none"/><line x1="12" y1="2" x2="12" y2="7" stroke="currentColor" stroke-width="1.5"/><line x1="12" y1="17" x2="12" y2="22" stroke="currentColor" stroke-width="1.5"/><line x1="2" y1="12" x2="7" y2="12" stroke="currentColor" stroke-width="1.5"/><line x1="17" y1="12" x2="22" y2="12" stroke="currentColor" stroke-width="1.5"/></svg>`,
        slot_muzzle: `<svg viewBox="0 0 24 24" class="pubg-slot-svg"><rect x="4" y="8" width="16" height="8" rx="1" stroke="currentColor" stroke-width="1.5" fill="none"/><line x1="10" y1="6" x2="10" y2="18" stroke="currentColor" stroke-width="1.2"/><line x1="14" y1="6" x2="14" y2="18" stroke="currentColor" stroke-width="1.2"/></svg>`,
        slot_grip: `<svg viewBox="0 0 24 24" class="pubg-slot-svg"><path d="M6 5 H18 V9 L15 19 H9 L6 9 Z" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>`,
        slot_mag: `<svg viewBox="0 0 24 24" class="pubg-slot-svg"><path d="M6 4 H18 L16 20 H8 Z" stroke="currentColor" stroke-width="1.5" fill="none"/><line x1="7" y1="10" x2="17" y2="10" stroke="currentColor" stroke-width="1"/><line x1="8" y1="15" x2="16" y2="15" stroke="currentColor" stroke-width="1"/></svg>`,
        slot_stock: `<svg viewBox="0 0 24 24" class="pubg-slot-svg"><path d="M4 6 L18 10 L16 20 L4 18 Z" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>`,

        // --- Equipment Slots Placeholders ---
        gear_helmet: `<svg viewBox="0 0 32 32" class="pubg-slot-svg">
            <path d="M7 19 C5 11, 9 6, 16 6 C23 6, 27 11, 25 19 C24 22, 21 24, 16 24 C11 24, 8 22, 7 19 Z" stroke="currentColor" stroke-width="1.8" fill="none"/>
            <path d="M10 13 H22 V17 H10 Z" fill="currentColor" opacity="0.6"/>
            <circle cx="16" cy="9" r="1.2" fill="currentColor"/>
        </svg>`,
        gear_backpack: `<svg viewBox="0 0 32 32" class="pubg-slot-svg">
            <path d="M12 7 V4 H20 V7" stroke="currentColor" stroke-width="1.5" fill="none"/>
            <rect x="8" y="7" width="16" height="20" rx="3.5" stroke="currentColor" stroke-width="1.8" fill="none"/>
            <rect x="11" y="14" width="10" height="10" rx="1.5" stroke="currentColor" stroke-width="1.2" fill="none"/>
            <rect x="5" y="11" width="3" height="12" rx="1" fill="currentColor" opacity="0.5"/>
            <rect x="24" y="11" width="3" height="12" rx="1" fill="currentColor" opacity="0.5"/>
        </svg>`,
        gear_vest: `<svg viewBox="0 0 32 32" class="pubg-slot-svg">
            <path d="M8 6 L12 6 L14 11 L18 11 L20 6 L24 6 L25 18 L22 26 L10 26 L7 18 Z" stroke="currentColor" stroke-width="1.8" fill="none"/>
            <line x1="10" y1="15" x2="22" y2="15" stroke="currentColor" stroke-width="1.4"/>
            <line x1="10" y1="19" x2="22" y2="19" stroke="currentColor" stroke-width="1.4"/>
            <rect x="11" y="21" width="4" height="4" fill="currentColor" opacity="0.5"/>
            <rect x="17" y="21" width="4" height="4" fill="currentColor" opacity="0.5"/>
        </svg>`,
        gear_holster: `<svg viewBox="0 0 32 32" class="pubg-slot-svg"><path d="M8 7 H24 L22 20 L16 26 L10 20 Z" stroke="currentColor" stroke-width="1.8" fill="none"/><line x1="8" y1="12" x2="24" y2="12" stroke="currentColor" stroke-width="1.5"/></svg>`,

        // --- Helmets (Lv.1 Motorcycle, Lv.2 Military, Lv.3 Spetsnaz) ---
        helmet_lv1: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <defs>
                <linearGradient id="gHlm1" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#34d399"/>
                    <stop offset="60%" stop-color="#059669"/>
                    <stop offset="100%" stop-color="#064e3b"/>
                </linearGradient>
            </defs>
            <path d="M7 19 C5 14, 8 6, 18 6 C28 6, 31 14, 29 20 C28 23, 25 25, 21 25 L16 25 C11 25, 8 23, 7 19 Z" fill="url(#gHlm1)" stroke="#6ee7b7" stroke-width="1.2"/>
            <path d="M11 12 C14 10, 24 10, 27 12 C28 15, 27 18, 25 18 C20 19, 15 19, 12 18 C10 17, 10 14, 11 12 Z" fill="#0f172a" stroke="#38bdf8" stroke-width="0.8"/>
            <path d="M13 13 C16 11.5, 21 11.5, 25 13" stroke="#e0f2fe" stroke-width="0.7" fill="none" opacity="0.8"/>
            <rect x="16" y="21" width="5" height="1.8" rx="0.5" fill="#042f2e"/>
            <rect x="23" y="19" width="10" height="9" rx="1.5" fill="#064e3b" stroke="#34d399" stroke-width="0.8"/>
            <text x="28" y="26" font-family="sans-serif" font-size="7" font-weight="900" fill="#a7f3d0" text-anchor="middle">L1</text>
        </svg>`,

        helmet_lv2: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <defs>
                <linearGradient id="gHlm2" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#60a5fa"/>
                    <stop offset="50%" stop-color="#2563eb"/>
                    <stop offset="100%" stop-color="#1e3a8a"/>
                </linearGradient>
            </defs>
            <path d="M6 18 C5 11, 9 6, 18 6 C27 6, 31 11, 30 18 C30 20, 27 21, 25 20 C23 19, 21 19, 18 19 C15 19, 13 19, 11 20 C9 21, 6 20, 6 18 Z" fill="url(#gHlm2)" stroke="#93c5fd" stroke-width="1.2"/>
            <polygon points="16,9 20,9 19,13 17,13" fill="#1e293b" stroke="#64748b" stroke-width="0.6"/>
            <rect x="7" y="16" width="4" height="2" rx="0.5" fill="#0f172a"/>
            <rect x="25" y="16" width="4" height="2" rx="0.5" fill="#0f172a"/>
            <path d="M9 19 L15 26 L18 26 L21 26 L27 19" stroke="#cbd5e1" stroke-width="1" fill="none" opacity="0.85"/>
            <rect x="16" y="24.5" width="4" height="2.5" rx="0.5" fill="#0f172a" stroke="#94a3b8" stroke-width="0.5"/>
            <rect x="23" y="19" width="10" height="9" rx="1.5" fill="#1e3a8a" stroke="#60a5fa" stroke-width="0.8"/>
            <text x="28" y="26" font-family="sans-serif" font-size="7" font-weight="900" fill="#bfdbfe" text-anchor="middle">L2</text>
        </svg>`,

        helmet_lv3: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <defs>
                <linearGradient id="gHlm3" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#c084fc"/>
                    <stop offset="45%" stop-color="#7e22ce"/>
                    <stop offset="100%" stop-color="#3b0764"/>
                </linearGradient>
                <linearGradient id="gVisor" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#334155"/>
                    <stop offset="100%" stop-color="#0f172a"/>
                </linearGradient>
            </defs>
            <path d="M6 19 C5 10, 8 5, 18 5 C28 5, 31 10, 30 19 C30 23, 27 25, 23 25 L13 25 C9 25, 6 23, 6 19 Z" fill="url(#gHlm3)" stroke="#d8b4fe" stroke-width="1.3"/>
            <path d="M8 12 H28 V22 C28 23, 26 24, 24 24 H12 C10 24, 8 23, 8 22 Z" fill="url(#gVisor)" stroke="#94a3b8" stroke-width="1.1"/>
            <rect x="11" y="14" width="14" height="3" rx="0.5" fill="#0284c7" stroke="#38bdf8" stroke-width="0.8"/>
            <line x1="12" y1="15.5" x2="23" y2="15.5" stroke="#bae6fd" stroke-width="0.6"/>
            <circle cx="8.5" cy="13" r="1.2" fill="#e2e8f0"/>
            <circle cx="27.5" cy="13" r="1.2" fill="#e2e8f0"/>
            <rect x="23" y="19" width="10" height="9" rx="1.5" fill="#3b0764" stroke="#c084fc" stroke-width="0.8"/>
            <text x="28" y="26" font-family="sans-serif" font-size="7" font-weight="900" fill="#f3e8ff" text-anchor="middle">L3</text>
        </svg>`,

        // --- Vests (Lv.1 Police, Lv.2 Military, Lv.3 Spetsnaz) ---
        vest_lv1: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <defs>
                <linearGradient id="gV1" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#34d399"/>
                    <stop offset="50%" stop-color="#059669"/>
                    <stop offset="100%" stop-color="#064e3b"/>
                </linearGradient>
            </defs>
            <path d="M10 5 L14 5 L16 10 L20 10 L22 5 L26 5 L28 17 L25 27 L11 27 L8 17 Z" fill="url(#gV1)" stroke="#6ee7b7" stroke-width="1.2"/>
            <path d="M14 5 C14 8, 22 8, 22 5" stroke="#a7f3d0" stroke-width="1" fill="none"/>
            <rect x="12" y="12" width="12" height="4.5" rx="0.8" fill="#0f172a" stroke="#6ee7b7" stroke-width="0.5"/>
            <text x="18" y="15.5" font-family="sans-serif" font-size="3.5" font-weight="900" fill="#fef08a" text-anchor="middle" letter-spacing="0.4">POLICE</text>
            <line x1="8.5" y1="20" x2="13" y2="20" stroke="#042f2e" stroke-width="1.2"/>
            <line x1="23" y1="20" x2="27.5" y2="20" stroke="#042f2e" stroke-width="1.2"/>
            <rect x="23" y="19" width="10" height="9" rx="1.5" fill="#064e3b" stroke="#34d399" stroke-width="0.8"/>
            <text x="28" y="26" font-family="sans-serif" font-size="7" font-weight="900" fill="#a7f3d0" text-anchor="middle">L1</text>
        </svg>`,

        vest_lv2: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <defs>
                <linearGradient id="gV2" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#60a5fa"/>
                    <stop offset="50%" stop-color="#2563eb"/>
                    <stop offset="100%" stop-color="#1e3a8a"/>
                </linearGradient>
            </defs>
            <path d="M9 5 L14 5 L15.5 10 L20.5 10 L22 5 L27 5 L28 17 L25 27 L11 27 L8 17 Z" fill="url(#gV2)" stroke="#93c5fd" stroke-width="1.2"/>
            <path d="M14 5 C14 8, 22 8, 22 5" stroke="#bfdbfe" stroke-width="1" fill="none"/>
            <path d="M12 11 H24 L23 18 H13 Z" fill="#1e3a8a" opacity="0.6"/>
            <line x1="11" y1="13" x2="25" y2="13" stroke="#93c5fd" stroke-width="0.9" stroke-dasharray="2 1"/>
            <line x1="11" y1="16" x2="25" y2="16" stroke="#93c5fd" stroke-width="0.9" stroke-dasharray="2 1"/>
            <rect x="12" y="19" width="5.5" height="6.5" rx="1" fill="#0f172a" stroke="#60a5fa" stroke-width="0.6"/>
            <rect x="18.5" y="19" width="5.5" height="6.5" rx="1" fill="#0f172a" stroke="#60a5fa" stroke-width="0.6"/>
            <rect x="23" y="19" width="10" height="9" rx="1.5" fill="#1e3a8a" stroke="#60a5fa" stroke-width="0.8"/>
            <text x="28" y="26" font-family="sans-serif" font-size="7" font-weight="900" fill="#bfdbfe" text-anchor="middle">L2</text>
        </svg>`,

        vest_lv3: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <defs>
                <linearGradient id="gV3" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#c084fc"/>
                    <stop offset="50%" stop-color="#7e22ce"/>
                    <stop offset="100%" stop-color="#3b0764"/>
                </linearGradient>
            </defs>
            <path d="M7 6 L13 5 L15 10 L21 10 L23 5 L29 6 L30 18 L26 27 L10 27 L6 18 Z" fill="url(#gV3)" stroke="#d8b4fe" stroke-width="1.3"/>
            <path d="M13 4 H23 V9 H13 Z" fill="#3b0764" stroke="#c084fc" stroke-width="0.9"/>
            <rect x="6" y="7" width="5" height="6" rx="1" fill="#4a044e" stroke="#c084fc" stroke-width="0.7"/>
            <rect x="25" y="7" width="5" height="6" rx="1" fill="#4a044e" stroke="#c084fc" stroke-width="0.7"/>
            <rect x="10" y="14" width="16" height="7" rx="1" fill="#2e1065" stroke="#d8b4fe" stroke-width="0.8"/>
            <path d="M14 27 L15 31 H21 L22 27 Z" fill="#3b0764" stroke="#c084fc" stroke-width="0.8"/>
            <rect x="23" y="19" width="10" height="9" rx="1.5" fill="#3b0764" stroke="#c084fc" stroke-width="0.8"/>
            <text x="28" y="26" font-family="sans-serif" font-size="7" font-weight="900" fill="#f3e8ff" text-anchor="middle">L3</text>
        </svg>`,

        // --- Backpacks (Lv.1 Assault, Lv.2 Military, Lv.3 Spetsnaz) ---
        backpack_lv1: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <defs>
                <linearGradient id="gBP1" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#34d399"/>
                    <stop offset="50%" stop-color="#059669"/>
                    <stop offset="100%" stop-color="#064e3b"/>
                </linearGradient>
            </defs>
            <path d="M14 7 V4 H22 V7" stroke="#6ee7b7" stroke-width="1.3" fill="none"/>
            <rect x="9" y="7" width="18" height="21" rx="4" fill="url(#gBP1)" stroke="#6ee7b7" stroke-width="1.2"/>
            <path d="M11 11 C14 8.5, 22 8.5, 25 11" stroke="#042f2e" stroke-width="1" fill="none"/>
            <rect x="12" y="14" width="12" height="11" rx="2" fill="#042f2e" stroke="#34d399" stroke-width="0.8"/>
            <line x1="12" y1="18" x2="24" y2="18" stroke="#6ee7b7" stroke-width="0.8"/>
            <rect x="23" y="19" width="10" height="9" rx="1.5" fill="#064e3b" stroke="#34d399" stroke-width="0.8"/>
            <text x="28" y="26" font-family="sans-serif" font-size="7" font-weight="900" fill="#a7f3d0" text-anchor="middle">L1</text>
        </svg>`,

        backpack_lv2: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <defs>
                <linearGradient id="gBP2" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#60a5fa"/>
                    <stop offset="50%" stop-color="#2563eb"/>
                    <stop offset="100%" stop-color="#1e3a8a"/>
                </linearGradient>
            </defs>
            <path d="M14 6 V3 H22 V6" stroke="#93c5fd" stroke-width="1.3" fill="none"/>
            <rect x="5" y="11" width="5" height="15" rx="1.5" fill="#1e3a8a" stroke="#60a5fa" stroke-width="0.8"/>
            <rect x="26" y="11" width="5" height="15" rx="1.5" fill="#1e3a8a" stroke="#60a5fa" stroke-width="0.8"/>
            <rect x="9" y="6" width="18" height="22" rx="3" fill="url(#gBP2)" stroke="#93c5fd" stroke-width="1.2"/>
            <path d="M9 6 H27 V12 H9 Z" fill="#1e3a8a" stroke="#60a5fa" stroke-width="0.8"/>
            <circle cx="13" cy="11" r="0.9" fill="#93c5fd"/>
            <circle cx="23" cy="11" r="0.9" fill="#93c5fd"/>
            <line x1="12" y1="16" x2="24" y2="16" stroke="#93c5fd" stroke-width="0.9" stroke-dasharray="2 1"/>
            <line x1="12" y1="19" x2="24" y2="19" stroke="#93c5fd" stroke-width="0.9" stroke-dasharray="2 1"/>
            <line x1="12" y1="22" x2="24" y2="22" stroke="#93c5fd" stroke-width="0.9" stroke-dasharray="2 1"/>
            <rect x="23" y="19" width="10" height="9" rx="1.5" fill="#1e3a8a" stroke="#60a5fa" stroke-width="0.8"/>
            <text x="28" y="26" font-family="sans-serif" font-size="7" font-weight="900" fill="#bfdbfe" text-anchor="middle">L2</text>
        </svg>`,

        backpack_lv3: `<svg viewBox="0 0 36 32" class="pubg-svg-icon">
            <defs>
                <linearGradient id="gBP3" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stop-color="#c084fc"/>
                    <stop offset="50%" stop-color="#7e22ce"/>
                    <stop offset="100%" stop-color="#3b0764"/>
                </linearGradient>
            </defs>
            <rect x="7" y="2" width="22" height="4.5" rx="2" fill="#4a044e" stroke="#d8b4fe" stroke-width="0.9"/>
            <line x1="12" y1="2" x2="12" y2="6.5" stroke="#f3e8ff" stroke-width="0.9"/>
            <line x1="24" y1="2" x2="24" y2="6.5" stroke="#f3e8ff" stroke-width="0.9"/>
            <rect x="4" y="9" width="6" height="18" rx="2" fill="#2e1065" stroke="#c084fc" stroke-width="0.9"/>
            <rect x="26" y="9" width="6" height="18" rx="2" fill="#2e1065" stroke="#c084fc" stroke-width="0.9"/>
            <rect x="9" y="6" width="18" height="23" rx="3.5" fill="url(#gBP3)" stroke="#d8b4fe" stroke-width="1.3"/>
            <rect x="11" y="9" width="14" height="7" rx="1.5" fill="#3b0764" stroke="#c084fc" stroke-width="0.8"/>
            <rect x="11" y="18" width="14" height="9" rx="1.5" fill="#2e1065" stroke="#c084fc" stroke-width="0.8"/>
            <line x1="11" y1="12" x2="25" y2="12" stroke="#e9d5ff" stroke-width="0.8"/>
            <line x1="11" y1="22" x2="25" y2="22" stroke="#e9d5ff" stroke-width="0.8"/>
            <rect x="23" y="19" width="10" height="9" rx="1.5" fill="#3b0764" stroke="#c084fc" stroke-width="0.8"/>
            <text x="28" y="26" font-family="sans-serif" font-size="7" font-weight="900" fill="#f3e8ff" text-anchor="middle">L3</text>
        </svg>`
    };

    function getItemSvg(id, type, name) {
        const fullStr = (String(id || '') + ' ' + String(type || '') + ' ' + String(name || '')).toLowerCase();
        if (!fullStr.trim()) return SVG.attachment;

        // Equipment (Helmets, Vests, Backpacks)
        if (fullStr.includes('helmet') || fullStr.includes('hlm') || type === 'helmet') {
            if (fullStr.includes('3') || fullStr.includes('spetsnaz') || fullStr.includes('lv3') || fullStr.includes('lv.3')) return SVG.helmet_lv3;
            if (fullStr.includes('2') || fullStr.includes('military') || fullStr.includes('lv2') || fullStr.includes('lv.2')) return SVG.helmet_lv2;
            return SVG.helmet_lv1;
        }

        if (fullStr.includes('vest') || fullStr.includes('vst') || fullStr.includes('armor') || type === 'vest') {
            if (fullStr.includes('3') || fullStr.includes('spetsnaz') || fullStr.includes('lv3') || fullStr.includes('lv.3')) return SVG.vest_lv3;
            if (fullStr.includes('2') || fullStr.includes('military') || fullStr.includes('lv2') || fullStr.includes('lv.2')) return SVG.vest_lv2;
            return SVG.vest_lv1;
        }

        if (fullStr.includes('backpack') || fullStr.includes('bp_') || fullStr.includes('bag') || fullStr.includes('pack') || type === 'backpack') {
            if (fullStr.includes('3') || fullStr.includes('lv3') || fullStr.includes('lv.3')) return SVG.backpack_lv3;
            if (fullStr.includes('2') || fullStr.includes('lv2') || fullStr.includes('lv.2')) return SVG.backpack_lv2;
            return SVG.backpack_lv1;
        }

        // Ammo Boxes
        if (fullStr.includes('9mm')) return SVG.ammo_9mm;
        if (fullStr.includes('556') || fullStr.includes('5.56')) return SVG.ammo_556;
        if (fullStr.includes('762') || fullStr.includes('7.62')) return SVG.ammo_762;
        if (fullStr.includes('300') || fullStr.includes('magnum')) return SVG.ammo_300mag;
        if (fullStr.includes('12g') || fullStr.includes('gauge') || fullStr.includes('shotgun')) return SVG.ammo_12g;
        if (fullStr.includes('45acp') || fullStr.includes('.45') || fullStr.includes('45 acp')) return SVG.ammo_45acp;

        // Medical & Boost
        if (fullStr.includes('firstaid') || fullStr.includes('first aid')) return SVG.firstaid;
        if (fullStr.includes('medkit') || fullStr.includes('med kit')) return SVG.medkit;
        if (fullStr.includes('bandage')) return SVG.bandage;
        if (fullStr.includes('energydrink') || fullStr.includes('energy drink')) return SVG.energydrink;
        if (fullStr.includes('painkiller')) return SVG.painkiller;

        // Throwables
        if (fullStr.includes('frag') || fullStr.includes('grenade')) return SVG.frag;
        if (fullStr.includes('smoke')) return SVG.smoke;
        if (fullStr.includes('molotov')) return SVG.molotov;
        if (fullStr.includes('flashbang')) return SVG.flashbang;

        // Attachments
        if (type === 'attachment' || fullStr.includes('scope') || fullStr.includes('grip') || fullStr.includes('muzzle') || fullStr.includes('stock') || fullStr.includes('mag') || fullStr.includes('suppressor') || fullStr.includes('compensator') || fullStr.includes('brake') || fullStr.includes('reddot') || fullStr.includes('acog') || fullStr.includes('sniper')) {
            return SVG.attachment;
        }

        return SVG.attachment;
    }

    /* ------------------------------------------------------------------------
       THREE.JS 3D WEAPON VIEWER FOR INVENTORY CARDS
       Loads and displays .glb models (same pipeline as loadout UI)
       ------------------------------------------------------------------------ */
    const ThreePreview = {
        renderer: null,
        scene: null,
        camera: null,
        weaponGroup: null,
        renderedCache: {},

        init() {
            if (typeof THREE === 'undefined') return false;
            if (this.renderer) return true;

            try {
                this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
                this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
                this.renderer.toneMapping = THREE.ACESFilmicToneMapping || THREE.NoToneMapping;
                this.renderer.toneMappingExposure = 1.35;

                this.scene = new THREE.Scene();

                // Studio Lighting Setup
                const ambient = new THREE.AmbientLight(0xffffff, 1.2);
                this.scene.add(ambient);

                const keyLight = new THREE.DirectionalLight(0xffffff, 1.6);
                keyLight.position.set(3, 4, 3.5);
                this.scene.add(keyLight);

                const rimLight = new THREE.DirectionalLight(0x94a3b8, 1.1);
                rimLight.position.set(-4, 2.5, -2.5);
                this.scene.add(rimLight);

                const fillLight = new THREE.DirectionalLight(0x38bdf8, 0.45);
                fillLight.position.set(0, -3, 2);
                this.scene.add(fillLight);

                this.camera = new THREE.PerspectiveCamera(38, 16 / 9, 0.05, 50);
                this.camera.position.set(0, 0, 1.35);
                this.camera.lookAt(0, 0, 0);

                this.weaponGroup = new THREE.Group();
                this.scene.add(this.weaponGroup);
                return true;
            } catch (err) {
                console.warn('[PUBG 3D] WebGL preview init failed', err);
                return false;
            }
        },

        buildPanMesh() {
            const panGroup = new THREE.Group();
            const ironMat = new THREE.MeshStandardMaterial({
                color: 0x1f242b,
                metalness: 0.88,
                roughness: 0.45
            });

            // Bowl Base
            const baseGeo = new THREE.CylinderGeometry(0.14, 0.14, 0.012, 32);
            const baseMesh = new THREE.Mesh(baseGeo, ironMat);
            panGroup.add(baseMesh);

            // Rim
            const rimGeo = new THREE.CylinderGeometry(0.155, 0.14, 0.045, 32, 1, true);
            const rimMesh = new THREE.Mesh(rimGeo, ironMat);
            rimMesh.position.y = 0.022;
            panGroup.add(rimMesh);

            // Torus lip
            const lipGeo = new THREE.TorusGeometry(0.155, 0.007, 12, 32);
            const lipMesh = new THREE.Mesh(lipGeo, ironMat);
            lipMesh.rotation.x = Math.PI / 2;
            lipMesh.position.y = 0.045;
            panGroup.add(lipMesh);

            // Handle
            const handleGeo = new THREE.BoxGeometry(0.18, 0.014, 0.026);
            const handleMesh = new THREE.Mesh(handleGeo, ironMat);
            handleMesh.position.set(-0.23, 0.038, 0);
            handleMesh.rotation.z = -0.06;
            panGroup.add(handleMesh);

            // Hanging hole cutout
            const holeGeo = new THREE.CylinderGeometry(0.006, 0.006, 0.02, 16);
            const holeMat = new THREE.MeshBasicMaterial({ color: 0x090b0e });
            const holeMesh = new THREE.Mesh(holeGeo, holeMat);
            holeMesh.position.set(-0.30, 0.038, 0);
            panGroup.add(holeMesh);

            return panGroup;
        },

        computeVisibleBounds(mesh) {
            const box = new THREE.Box3();
            let count = 0;
            mesh.traverse(child => {
                if (child.isMesh && child.visible) {
                    if (child.material && child.material.visible === false) return;
                    const nm = (child.name || '').toLowerCase();
                    if (nm.includes('arm') || nm.includes('hand') || nm.includes('helper') ||
                        nm.includes('bone') || nm.includes('rig') || nm.includes('fps_arm')) return;
                    if (child.geometry) {
                        if (!child.geometry.boundingBox) child.geometry.computeBoundingBox();
                        if (child.geometry.boundingBox) {
                            const b = child.geometry.boundingBox.clone();
                            b.applyMatrix4(child.matrixWorld);
                            box.union(b);
                            count++;
                        }
                    }
                }
            });
            if (count === 0 || box.isEmpty()) {
                box.setFromObject(mesh);
            }
            return box;
        },

        renderSlot(canvasId, slotType, weaponKey, loadout) {
            const canvas = document.getElementById(canvasId);
            if (!canvas) return;
            const ctx = canvas.getContext('2d');
            if (!ctx) return;

            // If slot is empty, clear canvas and wipe cache
            if (!weaponKey) {
                this.renderedCache[canvasId] = null;
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                return;
            }

            const cacheKey = weaponKey + ':' + JSON.stringify(loadout || {});
            if (this.renderedCache[canvasId] === cacheKey && canvas.width > 0 && canvas.height > 0) {
                return; // Already rendered and matches state
            }

            if (!this.init()) return;

            const rect = canvas.getBoundingClientRect();
            const dpr = Math.min(window.devicePixelRatio || 1, 2);
            const w = Math.max(Math.round((rect.width || 420) * dpr), 200);
            const h = Math.max(Math.round((rect.height || 140) * dpr), 80);

            if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
            }

            this.renderer.setSize(canvas.width, canvas.height, false);
            this.camera.aspect = canvas.width / canvas.height;
            this.camera.updateProjectionMatrix();

            // Clear previous weapon
            while (this.weaponGroup.children.length > 0) {
                this.weaponGroup.remove(this.weaponGroup.children[0]);
            }

            let mesh = null;

            if (slotType === 'utility') {
                if (typeof window.createUtilityMesh === 'function') {
                    mesh = window.createUtilityMesh(weaponKey);
                } else if (typeof window.buildUtilityMesh === 'function') {
                    mesh = window.buildUtilityMesh(weaponKey);
                }
            } else if (slotType === 'melee') {
                if (weaponKey === 'pan') {
                    mesh = this.buildPanMesh();
                } else if (typeof window.buildMeleeMesh === 'function') {
                    mesh = window.buildMeleeMesh(weaponKey);
                }
                if (!mesh && typeof window.createProceduralWeapon === 'function') {
                    mesh = window.createProceduralWeapon(weaponKey, loadout);
                }
            } else {
                // 3D Gun Model from .glb files (same as loadout viewer)
                if (typeof window.createProceduralWeapon === 'function') {
                    mesh = window.createProceduralWeapon(weaponKey, loadout);
                } else if (typeof window.buildAnyWeaponGlb === 'function') {
                    mesh = window.buildAnyWeaponGlb(weaponKey, loadout);
                }
            }

            if (!mesh) {
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                return;
            }

            this.weaponGroup.add(mesh);

            // 1. Orient the weapon in world space FIRST
            if (slotType === 'utility') {
                mesh.rotation.set(0.18, 0.42, 0);
            } else if (slotType === 'melee') {
                mesh.rotation.set(0.10, 0.35, -0.28);
            } else {
                // Guns: barrel facing right with clear side profile
                mesh.rotation.set(0.04, Math.PI / 2 + 0.08, 0.02);
            }
            mesh.position.set(0, 0, 0);
            mesh.scale.set(1, 1, 1);
            this.weaponGroup.updateMatrixWorld(true);

            // 2. Measure visible oriented box
            let box = this.computeVisibleBounds(mesh);
            let size = box.getSize(new THREE.Vector3());
            let center = box.getCenter(new THREE.Vector3());

            // 3. Center mesh
            mesh.position.sub(center);
            this.weaponGroup.updateMatrixWorld(true);

            // 4. Frustum-based framing: calculate optimal scale to fill card
            const fovRad = (this.camera.fov * Math.PI) / 180;
            const camDist = this.camera.position.z;
            const frustumH = 2 * camDist * Math.tan(fovRad / 2);
            const frustumW = frustumH * this.camera.aspect;

            const fillW = (slotType === 'utility') ? 0.78 : (slotType === 'melee' ? 0.84 : 0.88);
            const fillH = (slotType === 'utility') ? 0.78 : (slotType === 'melee' ? 0.82 : 0.78);

            const scaleX = (frustumW * fillW) / Math.max(size.x, 0.05);
            const scaleY = (frustumH * fillH) / Math.max(size.y, 0.05);
            const targetScale = Math.min(scaleX, scaleY);

            mesh.scale.setScalar(targetScale);
            this.weaponGroup.updateMatrixWorld(true);

            // 5. Final re-centering pass
            const finalBox = this.computeVisibleBounds(mesh);
            const finalCenter = finalBox.getCenter(new THREE.Vector3());
            mesh.position.sub(finalCenter);
            this.weaponGroup.updateMatrixWorld(true);

            this.renderer.render(this.scene, this.camera);

            ctx.clearRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(this.renderer.domElement, 0, 0, canvas.width, canvas.height);

            this.renderedCache[canvasId] = cacheKey;
        }
    };

    /* ------------------------------------------------------------------------
       PUBG INVENTORY CORE CONTROLLER
       ------------------------------------------------------------------------ */
    const PUBG = {
        activeTab: 'type',
        dropQtyMap: Object.create(null),
        dropQtyUserModified: Object.create(null),
        isDragging: false,
        dragPayload: null,

        // Caching signatures to eliminate button flickering
        lastPackSig: '',
        lastGroundSig: '',

        // Build DOM structure into #br-inventory-screen
        buildDOM(BR, toggleFn) {
            let modal = document.getElementById('br-inventory-screen');
            if (!modal) {
                modal = document.createElement('div');
                modal.id = 'br-inventory-screen';
                modal.className = 'br-inventory-screen pubg-inventory hidden';
                document.body.appendChild(modal);
            }

            modal.innerHTML = `
                <div class="pubg-inv-backdrop"></div>
                <div class="pubg-inv-shell">
                    
                    <!-- HEADER BAR -->
                    <div class="pubg-header">
                        <div class="pubg-header-left">
                            <span class="pubg-title">INVENTORY</span>
                            <div class="pubg-tabs">
                                <button class="pubg-tab-btn active" data-tab="type">Type</button>
                                <button class="pubg-tab-btn" data-tab="recent">Recent</button>
                            </div>
                        </div>
                        <div class="pubg-header-right">
                            <div class="pubg-cap-wrap">
                                <span class="pubg-cap-lbl">CAPACITY</span>
                                <div class="pubg-cap-track">
                                    <div id="br-cap-fill" class="pubg-cap-bar" style="width: 0%"></div>
                                </div>
                                <span id="br-cap-text" class="pubg-cap-num">0 / 80</span>
                            </div>
                            <div class="pubg-close-btn" title="Close Inventory">[TAB] / [ESC]</div>
                        </div>
                    </div>

                    <!-- 3-COLUMN MAIN LAYOUT -->
                    <div class="pubg-main-grid">
                        
                        <!-- LEFT PANEL: ITEMS LIST -->
                        <div class="pubg-col pubg-col-left" id="pubg-col-left">
                            <div id="pubg-vicinity-box" class="pubg-sub-box pubg-vicinity-box">
                                <div class="pubg-sub-title">
                                    <span>GROUND / VICINITY</span>
                                    <button id="pubg-btn-take-all" class="pubg-take-all-btn">TAKE ALL</button>
                                </div>
                                <div id="br-ground-list" class="pubg-items-scroll pubg-ground-scroll"></div>
                            </div>
                            <div class="pubg-sub-box pubg-pack-box">
                                <div class="pubg-sub-title">
                                    <span>BACKPACK ITEMS</span>
                                </div>
                                <div id="br-pack-list" class="pubg-items-scroll pubg-pack-scroll"></div>
                            </div>
                        </div>

                        <!-- CENTER PANEL: EQUIPMENT & ARMOR (CLEAN TACTICAL SLOTS) -->
                        <div class="pubg-col pubg-col-center">
                            <div class="pubg-sub-box pubg-equip-panel">
                                <div class="pubg-sub-title">
                                    <span>EQUIPMENT & ARMOR</span>
                                </div>
                                <div class="pubg-gear-grid">
                                    
                                    <!-- HELMET -->
                                    <div id="br-eq-helmet" class="pubg-gear-card" data-slot="helmet" title="Helmet">
                                        <div class="pubg-gear-header">
                                            <span class="pubg-gear-type">HELMET</span>
                                            <span class="pubg-badge-dura">100</span>
                                        </div>
                                        <div class="pubg-gear-body">
                                            <div class="pubg-gear-icon">${SVG.gear_helmet}</div>
                                            <div class="pubg-gear-details">
                                                <div class="pubg-gear-name">NO HELMET</div>
                                                <div class="pubg-gear-sub">0% Damage Reduction</div>
                                            </div>
                                        </div>
                                    </div>

                                    <!-- VEST -->
                                    <div id="br-eq-vest" class="pubg-gear-card" data-slot="vest" title="Police / Military Vest">
                                        <div class="pubg-gear-header">
                                            <span class="pubg-gear-type">VEST</span>
                                            <span class="pubg-badge-dura">100</span>
                                        </div>
                                        <div class="pubg-gear-body">
                                            <div class="pubg-gear-icon">${SVG.gear_vest}</div>
                                            <div class="pubg-gear-details">
                                                <div class="pubg-gear-name">NO VEST</div>
                                                <div class="pubg-gear-sub">0% Armor Protection</div>
                                            </div>
                                        </div>
                                    </div>

                                    <!-- BACKPACK -->
                                    <div id="br-eq-backpack" class="pubg-gear-card" data-slot="backpack" title="Backpack">
                                        <div class="pubg-gear-header">
                                            <span class="pubg-gear-type">BACKPACK</span>
                                            <span class="pubg-gear-lvl">LV. 1</span>
                                        </div>
                                        <div class="pubg-gear-body">
                                            <div class="pubg-gear-icon">${SVG.gear_backpack}</div>
                                            <div class="pubg-gear-details">
                                                <div class="pubg-gear-name">LEVEL 1 PACK</div>
                                                <div class="pubg-gear-sub">+150 Capacity</div>
                                            </div>
                                        </div>
                                    </div>

                                    <!-- HOLSTER / UTILITY BELT -->
                                    <div id="br-eq-holster" class="pubg-gear-card" data-slot="holster" title="Utility Belt">
                                        <div class="pubg-gear-header">
                                            <span class="pubg-gear-type">UTILITY BELT</span>
                                            <span class="pubg-gear-lvl">STD</span>
                                        </div>
                                        <div class="pubg-gear-body">
                                            <div class="pubg-gear-icon">${SVG.gear_holster}</div>
                                            <div class="pubg-gear-details">
                                                <div class="pubg-gear-name">TACTICAL HOLSTER</div>
                                                <div class="pubg-gear-sub">+50 Capacity</div>
                                            </div>
                                        </div>
                                    </div>

                                </div>
                            </div>
                        </div>

                        <!-- RIGHT PANEL: 2 WEAPON SLOTS (PRIMARY & SECONDARY), 1 MELEE, 1 UTILITY -->
                        <div class="pubg-col pubg-col-right">
                            
                            <!-- PRIMARY WEAPON SLOT 1 -->
                            <div class="pubg-wep-card" id="pubg-wep-primary" data-slot="primary">
                                <div class="pubg-wep-header">
                                    <div class="pubg-wep-tag-wrap">
                                        <span class="pubg-wep-key">1</span>
                                        <span class="pubg-wep-name" id="pubg-wep-primary-name">EMPTY</span>
                                    </div>
                                    <div class="pubg-wep-ammo-wrap" id="pubg-wep-primary-ammo">
                                        <span class="pubg-ammo-main" id="pubg-wep-primary-clip">-</span>
                                        <span class="pubg-ammo-sub" id="pubg-wep-primary-res"></span>
                                        <span class="pubg-ammo-type" id="pubg-wep-primary-cal"></span>
                                    </div>
                                </div>
                                <div class="pubg-wep-stage">
                                    <canvas id="pubg-canvas-primary" class="pubg-wep-canvas"></canvas>
                                    <div class="pubg-empty-slot-msg">SLOT 1 EMPTY</div>
                                    <!-- 5 Attachment Slots surrounding gun -->
                                    <div class="pubg-att-slots-wrap" id="pubg-atts-primary">
                                        <div class="pubg-att-slot slot-scope" data-slot="primary" data-part="scope" title="Optic / Sight">${SVG.slot_scope}</div>
                                        <div class="pubg-att-slot slot-muzzle" data-slot="primary" data-part="muzzle" title="Muzzle / Barrel">${SVG.slot_muzzle}</div>
                                        <div class="pubg-att-slot slot-grip" data-slot="primary" data-part="handle" title="Foregrip">${SVG.slot_grip}</div>
                                        <div class="pubg-att-slot slot-mag" data-slot="primary" data-part="mag" title="Magazine">${SVG.slot_mag}</div>
                                        <div class="pubg-att-slot slot-stock" data-slot="primary" data-part="stock" title="Tactical Stock">${SVG.slot_stock}</div>
                                    </div>
                                </div>
                            </div>

                            <!-- SECONDARY WEAPON SLOT 2 -->
                            <div class="pubg-wep-card" id="pubg-wep-secondary" data-slot="secondary">
                                <div class="pubg-wep-header">
                                    <div class="pubg-wep-tag-wrap">
                                        <span class="pubg-wep-key">2</span>
                                        <span class="pubg-wep-name" id="pubg-wep-secondary-name">EMPTY</span>
                                    </div>
                                    <div class="pubg-wep-ammo-wrap" id="pubg-wep-secondary-ammo">
                                        <span class="pubg-ammo-main" id="pubg-wep-secondary-clip">-</span>
                                        <span class="pubg-ammo-sub" id="pubg-wep-secondary-res"></span>
                                        <span class="pubg-ammo-type" id="pubg-wep-secondary-cal"></span>
                                    </div>
                                </div>
                                <div class="pubg-wep-stage">
                                    <canvas id="pubg-canvas-secondary" class="pubg-wep-canvas"></canvas>
                                    <div class="pubg-empty-slot-msg">SLOT 2 EMPTY</div>
                                    <!-- 4 Attachment Slots -->
                                    <div class="pubg-att-slots-wrap" id="pubg-atts-secondary">
                                        <div class="pubg-att-slot slot-scope" data-slot="secondary" data-part="scope" title="Optic / Sight">${SVG.slot_scope}</div>
                                        <div class="pubg-att-slot slot-muzzle" data-slot="secondary" data-part="muzzle" title="Muzzle">${SVG.slot_muzzle}</div>
                                        <div class="pubg-att-slot slot-mag" data-slot="secondary" data-part="mag" title="Magazine">${SVG.slot_mag}</div>
                                        <div class="pubg-att-slot slot-stock" data-slot="secondary" data-part="stock" title="Tactical Stock">${SVG.slot_stock}</div>
                                    </div>
                                </div>
                            </div>

                            <!-- BOTTOM ROW: 1 MELEE SLOT & 1 UTILITY SLOT -->
                            <div class="pubg-bottom-weps">
                                
                                <!-- 1 MELEE SLOT (PAN / KNIFE) -->
                                <div class="pubg-aux-card pubg-melee-slot" id="pubg-aux-melee" data-slot="melee">
                                    <div class="pubg-aux-head">
                                        <span class="pubg-wep-key">Y</span>
                                        <span class="pubg-wep-name" id="pubg-wep-melee-name">EMPTY</span>
                                    </div>
                                    <div class="pubg-aux-body">
                                        <canvas id="pubg-canvas-melee" class="pubg-aux-canvas"></canvas>
                                        <div class="pubg-empty-slot-msg">MELEE EMPTY</div>
                                    </div>
                                </div>

                                <!-- 1 UTILITY SLOT (GRENADE / THROWABLE) -->
                                <div class="pubg-aux-card pubg-throwable-slot" id="pubg-aux-utility" data-slot="utility">
                                    <div class="pubg-aux-head">
                                        <span class="pubg-wep-key">4</span>
                                        <span class="pubg-wep-name" id="pubg-throwable-name">EMPTY</span>
                                    </div>
                                    <div class="pubg-aux-body">
                                        <canvas id="pubg-canvas-utility" class="pubg-aux-canvas"></canvas>
                                        <div class="pubg-empty-slot-msg">UTILITY EMPTY</div>
                                        <span class="pubg-throwable-count" id="pubg-throwable-count" style="display:none"></span>
                                    </div>
                                </div>

                            </div>

                        </div>
                    </div>
                </div>
            `;

            // Backdrop click closes inventory
            modal.querySelector('.pubg-inv-backdrop').addEventListener('click', () => {
                if (toggleFn) toggleFn(false);
            });
            const closeBtn = modal.querySelector('.pubg-close-btn');
            if (closeBtn) closeBtn.addEventListener('click', () => {
                if (toggleFn) toggleFn(false);
            });

            // Tab buttons (Type / Recent)
            modal.querySelectorAll('.pubg-tab-btn').forEach(btn => {
                btn.addEventListener('click', () => {
                    modal.querySelectorAll('.pubg-tab-btn').forEach(b => b.classList.remove('active'));
                    btn.classList.add('active');
                    PUBG.activeTab = btn.dataset.tab;
                    PUBG.lastPackSig = ''; // invalidate cache
                    PUBG.refresh(true, BR);
                });
            });

            // Weapon slot clicking (equip weapon)
            ['pubg-wep-primary', 'pubg-wep-secondary', 'pubg-aux-melee'].forEach(id => {
                const el = modal.querySelector('#' + id);
                if (el) {
                    el.addEventListener('click', (e) => {
                        if (e.target.closest('.pubg-att-slot')) return;
                        if (el.classList.contains('empty')) return;
                        const slot = el.dataset.slot;
                        if (window.equipSlot) {
                            try { window.equipSlot(slot, true); } catch (err) {}
                            PUBG.refresh(true, BR);
                        }
                    });
                }
            });

            // Unified drag and drop handling system
            function handleDropAction(targetType, targetSlot, e, targetPart) {
                if (!PUBG.dragPayload) return;
                const payload = PUBG.dragPayload;
                const loot = window.BRLoot;
                if (!loot) return;
                const activeBR = BR || window.BR;

                const source = payload.source; // 'vicinity', 'backpack', 'weapon', 'gear', 'attachment'
                const id = String(payload.id || payload.itemId || '');
                let ref = payload.ref;
                const def = payload.def || (loot.resolveDef ? loot.resolveDef(id) : null);
                const itemType = (def && def.type) || payload.type || '';

                // If source is vicinity, safely recover ref if missing
                if (source === 'vicinity' && !ref && loot.getNearbyLoot) {
                    const near = loot.getNearbyLoot(activeBR) || [];
                    ref = near.find(it => it.itemId === id || it.id === id);
                }

                function finishDrop(res, defaultVerb) {
                    if (res && res.ok) {
                        if (window.audio) window.audio('ui_click');
                        const displayName = res.name || (def && def.name) || id;
                        if (window.toast) window.toast(defaultVerb + ' ' + String(displayName).toUpperCase(), 1200);
                    } else if (res && res.reason && window.toast) {
                        window.toast(res.reason, 1500);
                    }
                    PUBG.lastGroundSig = '';
                    PUBG.lastPackSig = '';
                    PUBG.refresh(true, activeBR);
                }

                // 1. TARGET: ATTACHMENT SLOT, WEAPON SLOT OR WEAPONS COLUMN
                if (targetType === 'att_slot' || targetType === 'weapon' || targetType === 'weapons_column') {
                    // Case A: Dragging an already equipped attachment (from weapon A)
                    if (source === 'attachment') {
                        const fromWeaponKey = payload.weaponKey;
                        const fromPart = payload.part;
                        
                        const slots = window.spawnedSlots || {};
                        let destSlot = targetSlot;
                        if (!destSlot || destSlot === 'weapons_column') {
                            destSlot = (payload.slot === 'primary') ? 'secondary' : 'primary';
                        }
                        const destWepKey = slots[destSlot] && slots[destSlot].key;

                        if (!destWepKey) {
                            if (window.toast) window.toast('NO WEAPON EQUIPPED IN ' + destSlot.toUpperCase() + ' SLOT', 1400);
                            return;
                        }

                        if (fromWeaponKey === destWepKey && (!targetPart || targetPart === fromPart)) {
                            return;
                        }

                        // Try atomic attachment swap between the two weapons
                        if (loot.swapAttachments) {
                            const res = loot.swapAttachments(activeBR, fromWeaponKey, destWepKey, fromPart, targetPart || fromPart);
                            if (res && res.ok) {
                                finishDrop(res, res.swapped ? 'SWAPPED' : 'MOVED');
                                return;
                            } else if (res && !res.ok) {
                                if (window.toast) window.toast(res.reason || 'CANNOT FIT ATTACHMENT', 1500);
                                return;
                            }
                        }

                        // Fallback detach + attach
                        const detachRes = loot.detachAttachment ? loot.detachAttachment(activeBR, fromWeaponKey, fromPart, false) : null;
                        if (!detachRes || !detachRes.ok) {
                            if (window.toast) window.toast(detachRes?.reason || 'COULD NOT DETACH', 1400);
                            return;
                        }

                        const attItemId = detachRes.itemId || payload.id;
                        const attachRes = loot.attachItem ? loot.attachItem(activeBR, attItemId, destWepKey) : null;
                        finishDrop(attachRes, 'MOVED ATTACHMENT TO');
                        return;
                    }

                    // Case B: Swapping weapon slots
                    if (source === 'weapon') {
                        const fromSlot = payload.slot;
                        let toSlot = targetSlot;
                        if (!toSlot || toSlot === 'weapons_column') toSlot = fromSlot === 'primary' ? 'secondary' : 'primary';
                        if (fromSlot !== toSlot && (fromSlot === 'primary' || fromSlot === 'secondary') && (toSlot === 'primary' || toSlot === 'secondary')) {
                            const res = loot.swapWeaponSlots ? loot.swapWeaponSlots(activeBR) : null;
                            finishDrop(res, 'SWAPPED');
                        }
                        return;
                    }

                    // Case C: Dragging an attachment from vicinity or backpack
                    const isAtt = itemType === 'attachment' || (def && (def.type === 'attachment' || def.attachPart)) || (loot.isAttachment && loot.isAttachment(id));
                    if (isAtt) {
                        const slots = window.spawnedSlots || {};
                        let destSlot = targetSlot;
                        if (!destSlot || destSlot === 'weapons_column') {
                            destSlot = window.activeSlot === 'secondary' ? 'secondary' : 'primary';
                            if (!slots[destSlot] && slots[destSlot === 'primary' ? 'secondary' : 'primary']) {
                                destSlot = destSlot === 'primary' ? 'secondary' : 'primary';
                            }
                        }
                        const wepKey = slots[destSlot] && slots[destSlot].key;
                        if (!wepKey) {
                            if (window.toast) window.toast('EQUIP A WEAPON FIRST', 1400);
                            return;
                        }

                        let res = null;
                        if (source === 'vicinity' && ref && loot.attachFromLoot) {
                            res = loot.attachFromLoot(activeBR, ref, wepKey);
                        } else if (loot.attachItem) {
                            res = loot.attachItem(activeBR, id, wepKey);
                        }
                        finishDrop(res, 'ATTACHED');
                        return;
                    }

                    // Case D: Dragging a weapon from vicinity or backpack
                    if (source === 'vicinity' || source === 'backpack') {
                        let chosenSlot = targetSlot;
                        const W = window.WEAPONS;
                        const isMelee = (W && W[id] && W[id].type === 'MELEE') || id === 'pan' || id === 'karambit' || id === 'bayonet';
                        if (isMelee) {
                            chosenSlot = 'melee';
                        } else if (!chosenSlot || chosenSlot === 'weapons_column') {
                            const slots = window.spawnedSlots || {};
                            if (!slots.primary) chosenSlot = 'primary';
                            else if (!slots.secondary) chosenSlot = 'secondary';
                            else chosenSlot = (window.activeSlot === 'secondary') ? 'secondary' : 'primary';
                        }

                        if (source === 'vicinity' && ref && loot.pickup) {
                            const res = loot.pickup(activeBR, ref, chosenSlot);
                            finishDrop(res, 'EQUIPPED');
                        }
                        return;
                    }
                }

                // 2. TARGET: EQUIPMENT SLOT OR EQUIPMENT PANEL
                if (targetType === 'equipment' || targetType === 'equipment_panel') {
                    if (source === 'vicinity' && ref && loot.pickup) {
                        const isGear = (itemType === 'helmet' || itemType === 'vest' || itemType === 'backpack' ||
                                        id.includes('helmet') || id.includes('vest') || id.includes('backpack') || id.includes('bp'));

                        if (!isGear && (itemType === 'weapon' || (window.WEAPONS && window.WEAPONS[id]))) {
                            const res = loot.pickup(activeBR, ref);
                            finishDrop(res, 'EQUIPPED');
                            return;
                        }

                        const res = loot.pickup(activeBR, ref);
                        finishDrop(res, 'EQUIPPED');
                        return;
                    }
                }

                // 3. TARGET: BACKPACK
                if (targetType === 'backpack') {
                    if (source === 'attachment') {
                        if (loot.detachAttachment) {
                            const res = loot.detachAttachment(activeBR, payload.weaponKey, payload.part, false);
                            finishDrop(res, 'DETACHED TO BACKPACK');
                        }
                        return;
                    }
                    if (source === 'vicinity' && ref && loot.pickup) {
                        const res = loot.pickup(activeBR, ref);
                        finishDrop(res, 'LOOTED');
                        return;
                    }
                }

                // 4. TARGET: GROUND / VICINITY & OUTSIDE UI
                if (targetType === 'ground') {
                    if (source === 'vicinity') {
                        // Already on the ground
                        return;
                    }
                    if (source === 'attachment') {
                        if (loot.detachAttachment) {
                            const res = loot.detachAttachment(activeBR, payload.weaponKey, payload.part, true);
                            finishDrop(res, 'DROPPED');
                        }
                        return;
                    }
                    if (source === 'backpack') {
                        const qty = (PUBG.dropQtyUserModified && PUBG.dropQtyUserModified[id]) ? (PUBG.dropQtyMap[id] || payload.count || 1) : (payload.count || PUBG.dropQtyMap[id] || 1);
                        if (loot && loot.dropItem) {
                            const res = loot.dropItem(activeBR, id, qty);
                            finishDrop(res, 'DROPPED');
                            return;
                        }
                    } else if (source === 'gear') {
                        const slot = payload.slot;
                        if (loot && loot.unequipArmor) {
                            const res = loot.unequipArmor(activeBR, slot);
                            finishDrop(res, 'DROPPED');
                            return;
                        }
                    } else if (source === 'weapon') {
                        const slot = payload.slot;
                        if (loot && loot.dropWeaponSlot) {
                            const res = loot.dropWeaponSlot(activeBR, slot);
                            finishDrop(res, 'DROPPED');
                            return;
                        }
                    }
                    PUBG.lastGroundSig = '';
                    PUBG.lastPackSig = '';
                    PUBG.refresh(true, activeBR);
                }
            }

            function attachDropTarget(el, targetType, targetSlot, targetPart) {
                if (!el) return;
                el.addEventListener('dragover', (e) => {
                    if (!PUBG.dragPayload) return;
                    e.preventDefault();
                    e.stopPropagation();
                    try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {}
                    if (targetType !== 'ground' || el.id === 'pubg-vicinity-box' || el.id === 'br-ground-list') {
                        el.classList.add('drag-over');
                    }
                });
                el.addEventListener('dragleave', (e) => {
                    if (e.currentTarget === el) {
                        el.classList.remove('drag-over');
                    }
                });
                el.addEventListener('drop', (e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    el.classList.remove('drag-over');
                    handleDropAction(targetType, targetSlot, e, targetPart);
                });
            }

            // Drop zones: Ground / Vicinity & Outside UI Areas (rears, edges, backdrop, modal background)
            attachDropTarget(modal.querySelector('#br-ground-list'), 'ground');
            attachDropTarget(modal.querySelector('#pubg-vicinity-box'), 'ground');
            attachDropTarget(modal.querySelector('.pubg-inv-backdrop'), 'ground');
            attachDropTarget(modal.querySelector('.pubg-col-left'), 'ground');
            attachDropTarget(modal.querySelector('.pubg-header'), 'ground');
            attachDropTarget(modal.querySelector('.pubg-main-grid'), 'ground');
            attachDropTarget(modal.querySelector('.pubg-inv-shell'), 'ground');
            attachDropTarget(modal, 'ground');

            // Global document dragover/drop so dragging anywhere outside or to the screen edges drops to ground
            if (!PUBG._docDragBound) {
                PUBG._docDragBound = true;
                document.addEventListener('dragover', (e) => {
                    if (!PUBG.isDragging || !PUBG.dragPayload) return;
                    const scr = document.getElementById('br-inventory-screen');
                    if (!scr || scr.classList.contains('hidden')) return;
                    e.preventDefault();
                    try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {}
                });
                document.addEventListener('drop', (e) => {
                    if (!PUBG.isDragging || !PUBG.dragPayload) return;
                    const scr = document.getElementById('br-inventory-screen');
                    if (!scr || scr.classList.contains('hidden')) return;
                    e.preventDefault();
                    handleDropAction('ground', null, e);
                });
            }

            // Drop zones: Backpack items list & box
            attachDropTarget(modal.querySelector('#br-pack-list'), 'backpack');
            attachDropTarget(modal.querySelector('.pubg-pack-box'), 'backpack');

            // Drop zones: Center Equipment Slots & Panel
            ['br-eq-helmet', 'br-eq-vest', 'br-eq-backpack'].forEach(id => {
                const el = modal.querySelector('#' + id);
                if (el) attachDropTarget(el, 'equipment', el.dataset.slot);
            });
            attachDropTarget(modal.querySelector('.pubg-equip-panel'), 'equipment_panel');
            attachDropTarget(modal.querySelector('.pubg-col-center'), 'equipment_panel');

            // Drop zones: Right Weapon Slots & Column
            ['pubg-wep-primary', 'pubg-wep-secondary', 'pubg-aux-melee'].forEach(id => {
                const el = modal.querySelector('#' + id);
                if (el) attachDropTarget(el, 'weapon', el.dataset.slot);
            });
            attachDropTarget(modal.querySelector('.pubg-col-right'), 'weapons_column');

            // Drop zones: Individual Attachment Slots
            modal.querySelectorAll('.pubg-att-slot').forEach(attSlot => {
                attachDropTarget(attSlot, 'att_slot', attSlot.dataset.slot, attSlot.dataset.part);
            });

            // Detach attachments on clicking equipped attachment slot
            modal.querySelectorAll('.pubg-att-slot').forEach(attSlot => {
                attSlot.addEventListener('click', (e) => {
                    e.stopPropagation();
                    const slotName = attSlot.dataset.slot;
                    const part = attSlot.dataset.part;
                    const loot = window.BRLoot;
                    if (!loot || !loot.detachAttachment) return;
                    const slots = window.spawnedSlots || {};
                    const wKey = slots[slotName] && slots[slotName].key;
                    if (wKey) {
                        const res = loot.detachAttachment(BR, wKey, part);
                        if (res && res.ok) {
                            if (window.audio) window.audio('ui_click');
                            PUBG.refresh(true, BR);
                        } else if (res && res.reason) {
                            if (window.toast) window.toast(res.reason, 1500);
                        }
                    }
                });
            });
        },

        // Full refresh of all inventory components
        refresh(force, BR) {
            const modal = document.getElementById('br-inventory-screen');
            if (!modal || modal.classList.contains('hidden')) return;
            if (PUBG.isDragging && !force) return;

            const loot = window.BRLoot;
            let vm = null;
            try {
                if (loot && loot.getInventoryVM) vm = loot.getInventoryVM(BR);
            } catch (err) {
                console.warn('[PUBG] VM fetch failed', err);
            }

            // Fallback for non-BR mode / standard loadout
            if (!vm) {
                vm = PUBG.createStandardVM();
            }

            // 1. Capacity Bar & Numbers
            const capFill = document.getElementById('br-cap-fill');
            const capText = document.getElementById('br-cap-text');
            const w = vm.weight || { used: 0, capacity: 80, pct: 0 };
            if (capFill) {
                const pct = Math.min(100, Math.round(w.pct || 0));
                capFill.style.width = pct + '%';
                capFill.style.background = pct > 90 ? '#ef4444' : (pct > 75 ? '#f59e0b' : '#f8fafc');
            }
            if (capText) {
                capText.textContent = Math.round(w.used || 0) + ' / ' + Math.round(w.capacity || 80);
            }

            // 2. Left Panel Items List (Backpack & Vicinity)
            PUBG.renderItems(vm, BR, force);

            // 3. Center Gear Slots (Helmet, Backpack, Vest, Holster)
            PUBG.renderGear(vm, BR);

            // 4. Right Weapons & 3D GLB Models
            PUBG.renderWeapons(vm, BR);
        },

        createStandardVM() {
            const pKey = window.selectedPrimaryKey || (window.activeSlot === 'primary' ? window.currentWeaponKey : 'm4a1');
            const sKey = window.selectedSecondaryKey || (window.activeSlot === 'secondary' ? window.currentWeaponKey : null);
            const mKey = window.selectedMeleeKey || (window.activeSlot === 'melee' ? window.currentWeaponKey : 'pan');
            const uKey = window.selectedGrenadeKey || 'grenade';
            const uCount = (window.utilityCounts && window.utilityCounts[uKey]) != null ? window.utilityCounts[uKey] : 2;

            const pWep = pKey && window.WEAPONS && window.WEAPONS[pKey] ? {
                key: pKey,
                name: window.WEAPONS[pKey].name || pKey.toUpperCase(),
                clip: (window.activeSlot === 'primary' && window.ammoClip != null) ? window.ammoClip : (window.WEAPONS[pKey].maxClip || 30),
                reserve: (window.activeSlot === 'primary' && window.ammoReserve != null) ? window.ammoReserve : (window.WEAPONS[pKey].reserve || 120)
            } : null;

            const sWep = sKey && window.WEAPONS && window.WEAPONS[sKey] ? {
                key: sKey,
                name: window.WEAPONS[sKey].name || sKey.toUpperCase(),
                clip: (window.activeSlot === 'secondary' && window.ammoClip != null) ? window.ammoClip : (window.WEAPONS[sKey].maxClip || 30),
                reserve: (window.activeSlot === 'secondary' && window.ammoReserve != null) ? window.ammoReserve : (window.WEAPONS[sKey].reserve || 120)
            } : null;

            const mWep = mKey && window.WEAPONS && window.WEAPONS[mKey] ? {
                key: mKey,
                name: window.WEAPONS[mKey].name || mKey.toUpperCase()
            } : null;

            return {
                vicinity: [],
                backpack: [
                    { id: 'ammo_556', name: '5.56mm Ammo', type: 'ammo', count: 140 },
                    { id: 'ammo_9mm', name: '9mm Ammo', type: 'ammo', count: 105 },
                    { id: 'ammo_762', name: '7.62mm Ammo', type: 'ammo', count: 35 },
                    { id: 'firstaid', name: 'First Aid Kit', type: 'medical', count: 1, canUse: true },
                    { id: 'stock_heavy', name: 'Heavy Sniper Stock', type: 'attachment', count: 1, canAttach: true }
                ],
                equipment: {
                    helmet: { level: 2, hp: 150, maxHp: 150 },
                    vest: { level: 2, hp: 200, maxHp: 200 },
                    backpack: { level: 3, capacity: 300 }
                },
                weight: { used: 117, capacity: 300, pct: 39 },
                weapons: {
                    primary: pWep,
                    secondary: sWep,
                    melee: mWep,
                    utility: uKey && uCount > 0 ? { key: uKey, name: (window.UTILITIES && window.UTILITIES[uKey] && window.UTILITIES[uKey].name) || 'Frag Grenade', count: uCount } : null
                }
            };
        },

        renderItems(vm, BR, force) {
            const packList = document.getElementById('br-pack-list');
            const groundList = document.getElementById('br-ground-list');
            const vicinityBox = document.getElementById('pubg-vicinity-box');
            if (!packList) return;

            const rows = (vm.backpack || []);
            const vicinityRows = (vm.vicinity || []);
            const openCrate = vm.openCrate || null;

            // Show vicinity box if there are ground items or an open crate
            if (vicinityBox) {
                if (vicinityRows.length > 0 || openCrate) {
                    vicinityBox.classList.remove('hidden');
                } else {
                    vicinityBox.classList.add('hidden');
                }
            }

            // 1. Vicinity List with signature diffing
            const groundSig = vicinityRows.map(r => (r.id || r.itemId) + ':' + (r.count || 1)).join('|') + (openCrate ? ':crate' : '');
            if (groundList && (vicinityRows.length > 0 || openCrate)) {
                if (force || groundSig !== PUBG.lastGroundSig) {
                    PUBG.lastGroundSig = groundSig;
                    let vHtml = '';
                    if (!vicinityRows.length) {
                        vHtml = `<div class="pubg-empty-hint">${openCrate ? 'Crate is empty' : 'No items nearby'}</div>`;
                    } else {
                        vHtml = vicinityRows.map((r, i) => {
                            const svg = getItemSvg(r.itemId || r.id, r.type, r.name);
                            const count = r.count || 1;
                            return `
                                <div class="pubg-item-row" data-source="vicinity" data-i="${i}" draggable="true">
                                    <div class="pubg-row-thumb">${svg}</div>
                                    <div class="pubg-row-name">${r.name || r.id}</div>
                                    <div class="pubg-row-count">${count}</div>
                                    <div class="pubg-row-hover-acts">
                                        <button class="pubg-btn-take" data-i="${i}">TAKE</button>
                                    </div>
                                </div>
                            `;
                        }).join('');
                    }
                    groundList.innerHTML = vHtml;

                    groundList.querySelectorAll('.pubg-btn-take').forEach(btn => {
                        btn.addEventListener('click', (e) => {
                            e.stopPropagation();
                            const idx = Number(btn.dataset.i);
                            const ref = vicinityRows[idx] && vicinityRows[idx].ref;
                            const loot = window.BRLoot;
                            if (ref && loot && loot.pickup) {
                                loot.pickup(BR, ref);
                                PUBG.lastGroundSig = '';
                                PUBG.lastPackSig = '';
                                PUBG.refresh(true, BR);
                            }
                        });
                    });

                    // Drag and drop from vicinity to backpack
                    groundList.querySelectorAll('.pubg-item-row[data-source="vicinity"]').forEach(row => {
                        row.addEventListener('dragstart', (e) => {
                            PUBG.isDragging = true;
                            const idx = Number(row.dataset.i);
                            const item = vicinityRows[idx];
                            if (!item) return;
                            const id = item.itemId || item.id;
                            const def = item.def || (window.BRData && window.BRData.ITEM_CATALOG && window.BRData.ITEM_CATALOG[id]) || (window.BRLoot && window.BRLoot.resolveDef && window.BRLoot.resolveDef(id));
                            const itemType = (def && def.type) || item.type || '';
                            PUBG.dragPayload = {
                                source: 'vicinity',
                                idx: idx,
                                ref: item.ref,
                                id: id,
                                itemId: id,
                                type: itemType,
                                def: def
                            };
                            try {
                                e.dataTransfer.clearData();
                                e.dataTransfer.setData('text/plain', String(id));
                                e.dataTransfer.effectAllowed = 'copyMove';
                            } catch (err) {}
                            row.classList.add('dragging');
                            const scr = document.getElementById('br-inventory-screen');
                            if (scr) scr.classList.add('is-dragging');
                        });
                        row.addEventListener('dragend', () => {
                            PUBG.isDragging = false;
                            PUBG.dragPayload = null;
                            row.classList.remove('dragging');
                            const scr = document.getElementById('br-inventory-screen');
                            if (scr) scr.classList.remove('is-dragging');
                        });
                    });

                    const takeAllBtn = document.getElementById('pubg-btn-take-all');
                    if (takeAllBtn) {
                        takeAllBtn.onclick = () => {
                            const loot = window.BRLoot;
                            if (openCrate && loot && loot.lootDeathCrate) {
                                const crate = (BR.loot.crates || []).find(c => c.id === openCrate.id);
                                if (crate) loot.lootDeathCrate(BR, crate);
                            } else if (loot && loot.pickup) {
                                vicinityRows.forEach(r => { if (r.ref) loot.pickup(BR, r.ref); });
                            }
                            PUBG.lastGroundSig = '';
                            PUBG.lastPackSig = '';
                            PUBG.refresh(true, BR);
                        };
                    }
                }
            }

            // 2. Backpack List with Anti-Flickering Signature Diffing
            let sortedRows = rows.slice();
            if (PUBG.activeTab === 'type') {
                const typePriority = { ammo: 1, medical: 2, boost: 3, utility: 4, attachment: 5 };
                sortedRows.sort((a, b) => (typePriority[a.type] || 9) - (typePriority[b.type] || 9));
            }

            const packSig = sortedRows.map(r => r.id + ':' + r.count + ':' + !!r.canUse + ':' + !!r.canAttach).join('|');

            // If not forced and data hasn't changed, skip DOM re-render completely!
            // This prevents the action buttons from flickering when the mouse hovers over items.
            if (!force && packSig === PUBG.lastPackSig) {
                return;
            }

            PUBG.lastPackSig = packSig;

            if (!rows.length) {
                packList.innerHTML = `<div class="pubg-empty-hint">Backpack is empty</div>`;
                return;
            }

            let packHtml = sortedRows.map((r) => {
                const svg = getItemSvg(r.itemId || r.id, r.type, r.name);
                const count = r.count || 1;
                const curVal = PUBG.dropQtyMap[r.id] !== undefined ? Math.max(1, Math.min(count, PUBG.dropQtyMap[r.id])) : 1;
                PUBG.dropQtyMap[r.id] = curVal;

                let acts = '';
                if (r.canUse) acts += `<button class="pubg-btn-use" data-id="${r.id}">USE</button>`;
                if (r.canAttach) acts += `<button class="pubg-btn-attach" data-id="${r.id}">ATTACH</button>`;
                if (count > 1) {
                    acts += `
                        <div class="pubg-qty-ctrl" data-id="${r.id}" data-max="${count}">
                            <button class="pubg-qty-step" data-act="dec" title="-1 (Shift: -10)">&minus;</button>
                            <input class="pubg-drop-qty" type="number" min="1" max="${count}" value="${curVal}">
                            <button class="pubg-qty-step" data-act="inc" title="+1 (Shift: +10)">&plus;</button>
                            <button class="pubg-qty-quick" data-act="half" title="Drop half (&frac12;)">&frac12;</button>
                            <button class="pubg-qty-quick" data-act="all" title="Drop all">ALL</button>
                        </div>
                    `;
                }
                acts += `<button class="pubg-btn-drop" data-id="${r.id}">DROP</button>`;

                return `
                    <div class="pubg-item-row" data-source="backpack" data-id="${r.id}" data-count="${count}" draggable="true">
                        <div class="pubg-row-thumb">${svg}</div>
                        <div class="pubg-row-name">${r.name || r.id}</div>
                        <div class="pubg-row-count">${count}</div>
                        <div class="pubg-row-hover-acts">${acts}</div>
                    </div>
                `;
            }).join('');

            packList.innerHTML = packHtml;

            // Wire actions
            packList.querySelectorAll('.pubg-btn-use').forEach(b => b.addEventListener('click', (e) => {
                e.stopPropagation();
                const loot = window.BRLoot;
                if (loot && loot.useMedical) {
                    const res = loot.useMedical(BR, b.dataset.id);
                    if (res && res.ok) {
                        if (BR && typeof BR.toggleInventory === 'function') BR.toggleInventory(false);
                        return;
                    }
                    if (res && res.reason && BR && typeof BR.toast === 'function') {
                        BR.toast(String(res.reason).toUpperCase(), 2000);
                    }
                } else if (typeof window.health === 'number') {
                    // Standard mode heal
                    window.health = Math.min(window.maxHealth || 100, window.health + 25);
                    if (typeof window.updateHealthUI === 'function') window.updateHealthUI();
                }
                PUBG.lastPackSig = '';
                PUBG.refresh(true, BR);
            }));

            packList.querySelectorAll('.pubg-btn-attach').forEach(b => b.addEventListener('click', (e) => {
                e.stopPropagation();
                const loot = window.BRLoot;
                if (loot && loot.attach) {
                    loot.attach(BR, b.dataset.id);
                }
                PUBG.lastPackSig = '';
                PUBG.refresh(true, BR);
            }));

            // Wire quantity controls
            packList.querySelectorAll('.pubg-qty-ctrl').forEach(ctrl => {
                const id = ctrl.dataset.id;
                const maxDrop = parseInt(ctrl.dataset.max, 10) || 1;
                const input = ctrl.querySelector('.pubg-drop-qty');

                ctrl.querySelectorAll('.pubg-qty-step, .pubg-qty-quick').forEach(btn => {
                    btn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        let val = parseInt(input.value, 10) || 1;
                        const act = btn.dataset.act;
                        if (act === 'dec') {
                            const step = e.shiftKey ? 10 : 1;
                            val = Math.max(1, val - step);
                        } else if (act === 'inc') {
                            const step = e.shiftKey ? 10 : 1;
                            val = Math.min(maxDrop, val + step);
                        } else if (act === 'half') {
                            val = Math.max(1, Math.floor(maxDrop / 2));
                        } else if (act === 'all') {
                            val = maxDrop;
                        }
                        input.value = val;
                        PUBG.dropQtyMap[id] = val;
                        PUBG.dropQtyUserModified[id] = true;
                    });
                });

                if (input) {
                    input.addEventListener('click', (e) => e.stopPropagation());
                    input.addEventListener('input', () => {
                        let val = parseInt(input.value, 10);
                        if (!isFinite(val) || val < 1) val = 1;
                        if (val > maxDrop) val = maxDrop;
                        PUBG.dropQtyMap[id] = val;
                        PUBG.dropQtyUserModified[id] = true;
                    });
                    input.addEventListener('change', () => {
                        let val = parseInt(input.value, 10);
                        if (!isFinite(val) || val < 1) val = 1;
                        if (val > maxDrop) val = maxDrop;
                        input.value = val;
                        PUBG.dropQtyMap[id] = val;
                        PUBG.dropQtyUserModified[id] = true;
                    });
                }
            });

            packList.querySelectorAll('.pubg-btn-drop').forEach(b => b.addEventListener('click', (e) => {
                e.stopPropagation();
                const loot = window.BRLoot;
                const id = b.dataset.id;
                const qty = PUBG.dropQtyMap[id] || 1;
                if (loot && loot.dropItem) {
                    const res = loot.dropItem(BR, id, qty);
                    if (res && res.ok) {
                        if (window.audio) window.audio('ui_click');
                        if (window.toast) window.toast('DROPPED ' + (res.removed || qty) + ' × ' + String(id).toUpperCase(), 1600);
                    } else if (res && res.reason && window.toast) {
                        window.toast(res.reason, 1600);
                    }
                }
                PUBG.lastPackSig = '';
                PUBG.refresh(true, BR);
            }));

            // Drag and drop
            packList.querySelectorAll('.pubg-item-row').forEach(row => {
                row.addEventListener('dragstart', (e) => {
                    PUBG.isDragging = true;
                    const id = row.dataset.id;
                    const count = parseInt(row.dataset.count, 10) || 1;
                    const loot = window.BRLoot;
                    const def = loot && loot.resolveDef ? loot.resolveDef(id) : null;
                    const itemType = (def && def.type) || '';
                    PUBG.dragPayload = {
                        source: 'backpack',
                        id: id,
                        itemId: id,
                        count: count,
                        type: itemType,
                        def: def
                    };
                    try {
                        e.dataTransfer.clearData();
                        e.dataTransfer.setData('text/plain', String(id));
                        e.dataTransfer.effectAllowed = 'copyMove';
                    } catch (err) {}
                    row.classList.add('dragging');
                    const scr = document.getElementById('br-inventory-screen');
                    if (scr) scr.classList.add('is-dragging');
                });
                row.addEventListener('dragend', () => {
                    PUBG.isDragging = false;
                    PUBG.dragPayload = null;
                    row.classList.remove('dragging');
                    const scr = document.getElementById('br-inventory-screen');
                    if (scr) scr.classList.remove('is-dragging');
                });
            });
        },

        renderGear(vm) {
            const eq = vm.equipment || {};
            const helmetSlot = document.getElementById('br-eq-helmet');
            const vestSlot = document.getElementById('br-eq-vest');
            const backpackSlot = document.getElementById('br-eq-backpack');
            const holsterSlot = document.getElementById('br-eq-holster');

            // HELMET
            if (helmetSlot) {
                const h = eq.helmet;
                const duraEl = helmetSlot.querySelector('.pubg-badge-dura');
                const nameEl = helmetSlot.querySelector('.pubg-gear-name');
                const subEl = helmetSlot.querySelector('.pubg-gear-sub');
                const iconEl = helmetSlot.querySelector('.pubg-gear-icon');
                if (h && h.level > 0) {
                    helmetSlot.classList.remove('empty');
                    if (nameEl) nameEl.textContent = (h.level >= 3 ? 'SPETSNAZ HELMET LV.3' : (h.level === 2 ? 'MILITARY HELMET LV.2' : 'MOTORCYCLE HELMET LV.1'));
                    if (subEl) subEl.textContent = (h.reduction ? Math.round(h.reduction * 100) : (h.level * 20)) + '% Damage Reduction';
                    if (iconEl) iconEl.innerHTML = (h.level >= 3 ? SVG.helmet_lv3 : (h.level === 2 ? SVG.helmet_lv2 : SVG.helmet_lv1));
                    if (duraEl) {
                        const pct = Math.round((h.hp / Math.max(1, h.maxHp || 1)) * 100);
                        duraEl.textContent = pct;
                        duraEl.style.display = 'block';
                    }
                } else {
                    helmetSlot.classList.add('empty');
                    if (nameEl) nameEl.textContent = 'NO HELMET';
                    if (subEl) subEl.textContent = '0% Damage Reduction';
                    if (iconEl) iconEl.innerHTML = SVG.gear_helmet;
                    if (duraEl) duraEl.style.display = 'none';
                }
            }

            // VEST
            if (vestSlot) {
                const v = eq.vest;
                const duraEl = vestSlot.querySelector('.pubg-badge-dura');
                const nameEl = vestSlot.querySelector('.pubg-gear-name');
                const subEl = vestSlot.querySelector('.pubg-gear-sub');
                const iconEl = vestSlot.querySelector('.pubg-gear-icon');
                if (v && v.level > 0) {
                    vestSlot.classList.remove('empty');
                    if (nameEl) nameEl.textContent = (v.level >= 3 ? 'SPETSNAZ VEST LV.3' : (v.level === 2 ? 'MILITARY VEST LV.2' : 'POLICE VEST LV.1'));
                    if (subEl) subEl.textContent = (v.reduction ? Math.round(v.reduction * 100) : (v.level * 25)) + '% Armor Protection';
                    if (iconEl) iconEl.innerHTML = (v.level >= 3 ? SVG.vest_lv3 : (v.level === 2 ? SVG.vest_lv2 : SVG.vest_lv1));
                    if (duraEl) {
                        const pct = Math.round((v.hp / Math.max(1, v.maxHp || 1)) * 100);
                        duraEl.textContent = pct;
                        duraEl.style.display = 'block';
                    }
                } else {
                    vestSlot.classList.add('empty');
                    if (nameEl) nameEl.textContent = 'NO VEST';
                    if (subEl) subEl.textContent = '0% Armor Protection';
                    if (iconEl) iconEl.innerHTML = SVG.gear_vest;
                    if (duraEl) duraEl.style.display = 'none';
                }
            }

            // BACKPACK
            if (backpackSlot) {
                const b = eq.backpack;
                const lvlEl = backpackSlot.querySelector('.pubg-gear-lvl');
                const nameEl = backpackSlot.querySelector('.pubg-gear-name');
                const subEl = backpackSlot.querySelector('.pubg-gear-sub');
                const iconEl = backpackSlot.querySelector('.pubg-gear-icon');
                if (b && b.level > 0) {
                    backpackSlot.classList.remove('empty');
                    if (lvlEl) lvlEl.textContent = 'LV. ' + b.level;
                    if (nameEl) nameEl.textContent = 'BACKPACK LV.' + b.level;
                    if (subEl) subEl.textContent = '+' + (b.capacity || (b.level * 100)) + ' Max Capacity';
                    if (iconEl) iconEl.innerHTML = (b.level >= 3 ? SVG.backpack_lv3 : (b.level === 2 ? SVG.backpack_lv2 : SVG.backpack_lv1));
                } else {
                    backpackSlot.classList.add('empty');
                    if (lvlEl) lvlEl.textContent = 'LV. 0';
                    if (nameEl) nameEl.textContent = 'NO BACKPACK';
                    if (subEl) subEl.textContent = '+80 Base Capacity';
                    if (iconEl) iconEl.innerHTML = SVG.gear_backpack;
                }
            }

            // HOLSTER
            if (holsterSlot) {
                holsterSlot.classList.remove('empty');
            }

            // Make equipped gear cards draggable to drop them
            [
                { el: helmetSlot, has: eq.helmet && eq.helmet.level > 0, slot: 'helmet' },
                { el: vestSlot, has: eq.vest && eq.vest.level > 0, slot: 'vest' },
                { el: backpackSlot, has: eq.backpack && eq.backpack.level > 0, slot: 'backpack' }
            ].forEach(({ el, has, slot }) => {
                if (!el) return;
                if (has) {
                    el.setAttribute('draggable', 'true');
                    el.ondragstart = (e) => {
                        PUBG.isDragging = true;
                        PUBG.dragPayload = { source: 'gear', slot: slot, id: slot };
                        try {
                            e.dataTransfer.clearData();
                            e.dataTransfer.setData('text/plain', String(slot));
                            e.dataTransfer.effectAllowed = 'move';
                        } catch (err) {}
                        el.classList.add('dragging');
                        const scr = document.getElementById('br-inventory-screen');
                        if (scr) scr.classList.add('is-dragging');
                    };
                    el.ondragend = () => {
                        PUBG.isDragging = false;
                        PUBG.dragPayload = null;
                        el.classList.remove('dragging');
                        const scr = document.getElementById('br-inventory-screen');
                        if (scr) scr.classList.remove('is-dragging');
                    };
                } else {
                    el.removeAttribute('draggable');
                    el.ondragstart = null;
                    el.ondragend = null;
                }
            });
        },

        renderWeapons(vm, BR) {
            const weps = vm.weapons || {};
            const slots = window.spawnedSlots || {};
            const loot = window.BRLoot;

            // Slot 1: Primary Weapon
            const pWep = weps.primary || (slots.primary ? { key: slots.primary.key, clip: slots.primary.clip, reserve: slots.primary.reserve } : null);
            // Slot 2: Secondary Weapon
            const sWep = weps.secondary || (slots.secondary ? { key: slots.secondary.key, clip: slots.secondary.clip, reserve: slots.secondary.reserve } : null);
            // Melee Slot
            const mWep = weps.melee || (slots.melee ? { key: slots.melee.key } : (window.selectedMeleeKey ? { key: window.selectedMeleeKey } : null));

            // Utility Slot
            const uCounts = window.utilityCounts || {};
            const pItems = (BR && BR.player && BR.player.items) || {};
            let uKey = null, uCount = 0;
            ['grenade', 'frag', 'smoke', 'molotov', 'flashbang'].forEach(k => {
                const count = (uCounts[k] || 0) + (pItems[k] || 0);
                if (count > 0 && !uKey) {
                    uKey = k;
                    uCount = count;
                }
            });
            if (!uKey && weps.utility) {
                uKey = weps.utility.key;
                uCount = weps.utility.count || 1;
            }

            const getCaliber = (key) => {
                if (!key) return '';
                const k = key.toLowerCase();
                if (k.includes('m4') || k.includes('m16') || k.includes('g36') || k.includes('scarl') || k.includes('aug') || k.includes('famas') || k.includes('m249') || k.includes('hk33') || k.includes('sl8') || k.includes('honey')) return '5.56mm';
                if (k.includes('ak') || k.includes('svd') || k === 'bar' || k.includes('bar_') || k === 'g3' || k.includes('fal') || k.includes('val') || k.includes('vss') || k.includes('sr3') || k.includes('beryl') || k.includes('m762') || k.includes('scarh') || k.includes('scar-h') || k.includes('mosin') || k === 'rpd' || k.includes('mk14') || k === 'm14' || k === 'pkm' || k === 'dp28' || k === 'm60' || k.includes('ace') || k.includes('mk47') || k.includes('groza') || k === 'hcar') return '7.62mm';
                if (k.includes('awp') || k.includes('barrett') || k.includes('lynx') || k.includes('m200') || k.includes('trg')) return '.300 Magnum';
                if (k.includes('benelli') || k.includes('spas') || k.includes('toz') || k.includes('aa12')) return '12 Gauge';
                if (k.includes('rpg')) return 'Rocket';
                if (k.includes('ump') || k.includes('1911') || k.includes('thompson') || k.includes('vector')) return '.45 ACP';
                return '9mm';
            };

            const getLoadout = (slotName, weaponKey) => {
                if (!weaponKey) return {};
                if (loot && loot.getAttachmentsFor) {
                    return loot.getAttachmentsFor(BR, weaponKey) || {};
                }
                if (window.loadouts && window.loadouts[weaponKey]) {
                    return window.loadouts[weaponKey];
                }
                return {};
            };

            // --- 1. Primary Weapon Slot ---
            const pCard = document.getElementById('pubg-wep-primary');
            const pNameEl = document.getElementById('pubg-wep-primary-name');
            const pClipEl = document.getElementById('pubg-wep-primary-clip');
            const pResEl = document.getElementById('pubg-wep-primary-res');
            const pCalEl = document.getElementById('pubg-wep-primary-cal');
            const pAttsWrap = document.getElementById('pubg-atts-primary');

            if (pWep && pWep.key) {
                if (pCard) { pCard.classList.remove('empty'); }
                if (pNameEl) pNameEl.textContent = pWep.name || (window.WEAPONS && window.WEAPONS[pWep.key] && window.WEAPONS[pWep.key].name) || pWep.key.toUpperCase();
                if (pClipEl) pClipEl.textContent = pWep.clip != null ? pWep.clip : 30;
                if (pResEl) pResEl.textContent = pWep.reserve != null ? pWep.reserve : 120;
                if (pCalEl) pCalEl.textContent = getCaliber(pWep.key);
                if (pAttsWrap) pAttsWrap.style.display = (pWep.key === 'rpg') ? 'none' : 'block';

                const pLoadout = getLoadout('primary', pWep.key);
                ThreePreview.renderSlot('pubg-canvas-primary', 'gun', pWep.key, pLoadout);

                if (pAttsWrap) {
                    pAttsWrap.querySelectorAll('.pubg-att-slot').forEach(attEl => {
                        const part = attEl.dataset.part;
                        const equippedKey = pLoadout[part];
                        const hasCustom = equippedKey && equippedKey !== 'none' && equippedKey !== 'iron' && equippedKey !== 'standard';
                        attEl.classList.toggle('equipped', !!hasCustom);
                        if (hasCustom) {
                            attEl.setAttribute('draggable', 'true');
                            attEl.title = part.toUpperCase() + ': ' + equippedKey.toUpperCase() + ' (Drag to unequip / Click to detach)';
                            attEl.ondragstart = (e) => {
                                e.stopPropagation();
                                PUBG.isDragging = true;
                                const attItemId = (loot && loot.getAttItemId) ? loot.getAttItemId(part, equippedKey) : null;
                                PUBG.dragPayload = {
                                    source: 'attachment',
                                    slot: 'primary',
                                    part: part,
                                    weaponKey: pWep.key,
                                    key: equippedKey,
                                    id: attItemId || equippedKey
                                };
                                try {
                                    e.dataTransfer.clearData();
                                    e.dataTransfer.setData('text/plain', String(equippedKey));
                                    e.dataTransfer.effectAllowed = 'move';
                                } catch (err) {}
                                attEl.classList.add('dragging');
                                const scr = document.getElementById('br-inventory-screen');
                                if (scr) scr.classList.add('is-dragging');
                            };
                            attEl.ondragend = () => {
                                PUBG.isDragging = false;
                                PUBG.dragPayload = null;
                                attEl.classList.remove('dragging');
                                const scr = document.getElementById('br-inventory-screen');
                                if (scr) scr.classList.remove('is-dragging');
                            };
                        } else {
                            attEl.removeAttribute('draggable');
                            attEl.title = 'Empty ' + part.toUpperCase() + ' Slot (Drag attachment here)';
                            attEl.ondragstart = null;
                            attEl.ondragend = null;
                        }
                    });
                }
            } else {
                if (pCard) { pCard.classList.add('empty'); }
                if (pNameEl) pNameEl.textContent = 'EMPTY';
                if (pClipEl) pClipEl.textContent = '-';
                if (pResEl) pResEl.textContent = '';
                if (pCalEl) pCalEl.textContent = '';
                if (pAttsWrap) pAttsWrap.style.display = 'none';
                ThreePreview.renderSlot('pubg-canvas-primary', 'gun', null, null);
            }

            // --- 2. Secondary Weapon Slot ---
            const sCard = document.getElementById('pubg-wep-secondary');
            const sNameEl = document.getElementById('pubg-wep-secondary-name');
            const sClipEl = document.getElementById('pubg-wep-secondary-clip');
            const sResEl = document.getElementById('pubg-wep-secondary-res');
            const sCalEl = document.getElementById('pubg-wep-secondary-cal');
            const sAttsWrap = document.getElementById('pubg-atts-secondary');

            if (sWep && sWep.key) {
                if (sCard) { sCard.classList.remove('empty'); }
                if (sNameEl) sNameEl.textContent = sWep.name || (window.WEAPONS && window.WEAPONS[sWep.key] && window.WEAPONS[sWep.key].name) || sWep.key.toUpperCase();
                if (sClipEl) sClipEl.textContent = sWep.clip != null ? sWep.clip : 30;
                if (sResEl) sResEl.textContent = sWep.reserve != null ? sWep.reserve : 120;
                if (sCalEl) sCalEl.textContent = getCaliber(sWep.key);
                if (sAttsWrap) sAttsWrap.style.display = (sWep.key === 'rpg') ? 'none' : 'block';

                const sLoadout = getLoadout('secondary', sWep.key);
                ThreePreview.renderSlot('pubg-canvas-secondary', 'gun', sWep.key, sLoadout);

                if (sAttsWrap) {
                    sAttsWrap.querySelectorAll('.pubg-att-slot').forEach(attEl => {
                        const part = attEl.dataset.part;
                        const equippedKey = sLoadout[part];
                        const hasCustom = equippedKey && equippedKey !== 'none' && equippedKey !== 'iron' && equippedKey !== 'standard';
                        attEl.classList.toggle('equipped', !!hasCustom);
                        if (hasCustom) {
                            attEl.setAttribute('draggable', 'true');
                            attEl.title = part.toUpperCase() + ': ' + equippedKey.toUpperCase() + ' (Drag to unequip / Click to detach)';
                            attEl.ondragstart = (e) => {
                                e.stopPropagation();
                                PUBG.isDragging = true;
                                const attItemId = (loot && loot.getAttItemId) ? loot.getAttItemId(part, equippedKey) : null;
                                PUBG.dragPayload = {
                                    source: 'attachment',
                                    slot: 'secondary',
                                    part: part,
                                    weaponKey: sWep.key,
                                    key: equippedKey,
                                    id: attItemId || equippedKey
                                };
                                try {
                                    e.dataTransfer.clearData();
                                    e.dataTransfer.setData('text/plain', String(equippedKey));
                                    e.dataTransfer.effectAllowed = 'move';
                                } catch (err) {}
                                attEl.classList.add('dragging');
                                const scr = document.getElementById('br-inventory-screen');
                                if (scr) scr.classList.add('is-dragging');
                            };
                            attEl.ondragend = () => {
                                PUBG.isDragging = false;
                                PUBG.dragPayload = null;
                                attEl.classList.remove('dragging');
                                const scr = document.getElementById('br-inventory-screen');
                                if (scr) scr.classList.remove('is-dragging');
                            };
                        } else {
                            attEl.removeAttribute('draggable');
                            attEl.title = 'Empty ' + part.toUpperCase() + ' Slot (Drag attachment here)';
                            attEl.ondragstart = null;
                            attEl.ondragend = null;
                        }
                    });
                }
            } else {
                if (sCard) { sCard.classList.add('empty'); }
                if (sNameEl) sNameEl.textContent = 'EMPTY';
                if (sClipEl) sClipEl.textContent = '-';
                if (sResEl) sResEl.textContent = '';
                if (sCalEl) sCalEl.textContent = '';
                if (sAttsWrap) sAttsWrap.style.display = 'none';
                ThreePreview.renderSlot('pubg-canvas-secondary', 'gun', null, null);
            }

            // --- 3. Melee Slot ---
            const mCard = document.getElementById('pubg-aux-melee');
            const mNameEl = document.getElementById('pubg-wep-melee-name');
            if (mWep && mWep.key) {
                if (mCard) mCard.classList.remove('empty');
                if (mNameEl) mNameEl.textContent = mWep.name || (mWep.key === 'pan' ? 'CAST IRON PAN' : mWep.key.toUpperCase());
                ThreePreview.renderSlot('pubg-canvas-melee', 'melee', mWep.key, null);
            } else {
                if (mCard) mCard.classList.add('empty');
                if (mNameEl) mNameEl.textContent = 'EMPTY';
                ThreePreview.renderSlot('pubg-canvas-melee', 'melee', null, null);
            }

            // --- 4. Utility Slot ---
            const uCard = document.getElementById('pubg-aux-utility');
            const uNameEl = document.getElementById('pubg-throwable-name');
            const uCountEl = document.getElementById('pubg-throwable-count');
            if (uKey && uCount > 0) {
                if (uCard) uCard.classList.remove('empty');
                const uNiceName = (window.UTILITIES && window.UTILITIES[uKey] && window.UTILITIES[uKey].name) ||
                    (uKey === 'frag' || uKey === 'grenade' ? 'FRAG GRENADE' : uKey.toUpperCase());
                if (uNameEl) uNameEl.textContent = uNiceName;
                if (uCountEl) {
                    uCountEl.textContent = 'x' + uCount;
                    uCountEl.style.display = 'block';
                }
                ThreePreview.renderSlot('pubg-canvas-utility', 'utility', uKey, null);
            } else {
                if (uCard) uCard.classList.add('empty');
                if (uNameEl) uNameEl.textContent = 'EMPTY';
                if (uCountEl) uCountEl.style.display = 'none';
                ThreePreview.renderSlot('pubg-canvas-utility', 'utility', null, null);
            }

            // Active Highlight
            const activeSlot = (window.activeSlot || 'primary');
            if (pCard) pCard.classList.toggle('active', activeSlot === 'primary' && !pCard.classList.contains('empty'));
            if (sCard) sCard.classList.toggle('active', activeSlot === 'secondary' && !sCard.classList.contains('empty'));
            if (mCard) mCard.classList.toggle('active', activeSlot === 'melee' && !mCard.classList.contains('empty'));

            // Make equipped weapon cards draggable to drop or swap them
            [
                { el: pCard, wep: pWep, slot: 'primary' },
                { el: sCard, wep: sWep, slot: 'secondary' },
                { el: mCard, wep: mWep, slot: 'melee' }
            ].forEach(({ el, wep, slot }) => {
                if (!el) return;
                if (wep && wep.key) {
                    el.setAttribute('draggable', 'true');
                    el.ondragstart = (e) => {
                        if (e.target.closest('.pubg-att-slot')) {
                            e.preventDefault();
                            return;
                        }
                        PUBG.isDragging = true;
                        PUBG.dragPayload = { source: 'weapon', slot: slot, key: wep.key, id: wep.key };
                        try {
                            e.dataTransfer.clearData();
                            e.dataTransfer.setData('text/plain', String(wep.key || slot));
                            e.dataTransfer.effectAllowed = 'move';
                        } catch (err) {}
                        el.classList.add('dragging');
                        const scr = document.getElementById('br-inventory-screen');
                        if (scr) scr.classList.add('is-dragging');
                    };
                    el.ondragend = () => {
                        PUBG.isDragging = false;
                        PUBG.dragPayload = null;
                        el.classList.remove('dragging');
                        const scr = document.getElementById('br-inventory-screen');
                        if (scr) scr.classList.remove('is-dragging');
                    };
                } else {
                    el.removeAttribute('draggable');
                    el.ondragstart = null;
                    el.ondragend = null;
                }
            });
        }
    };

    window.PUBGInventory = PUBG;

})(window);
