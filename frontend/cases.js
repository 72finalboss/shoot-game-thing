/* ============================================================================
   CS2-STYLE CASE OPENING, INVENTORY & DROP PROGRESSION SYSTEM
   ============================================================================ */
(function () {
	'use strict';

	const STORAGE_KEY = 'pf_case_inventory_v1';
	const KILLS_PER_CASE_DROP = 5;
	const DEFAULT_CASE_PRICE = 500;

	const RARITY_INFO = {
		blue:   { id: 'blue',   label: 'Mil-Spec Grade',      short: 'MIL-SPEC',    color: '#4b69ff', weight: 79.92, sellValue: 15 },
		purple: { id: 'purple', label: 'Restricted',          short: 'RESTRICTED',  color: '#8847ff', weight: 15.98, sellValue: 40 },
		pink:   { id: 'pink',   label: 'Classified',          short: 'CLASSIFIED',  color: '#d32ce6', weight: 3.20,  sellValue: 100 },
		red:    { id: 'red',    label: 'Covert',              short: 'COVERT',      color: '#eb4b4b', weight: 0.64,  sellValue: 250 },
		gold:   { id: 'gold',   label: '★ Rare Special Item', short: 'RARE SPECIAL',color: '#ffd700', weight: 0.26,  sellValue: 500 }
	};

	const CASE_CATALOG = [
		{
			id: 'fracture',
			name: 'Fracture Case',
			subtitle: 'Iconic Assault & Precision Collection',
			price: DEFAULT_CASE_PRICE,
			accentCss: '#f59e0b',
			accentHex: 0xf59e0b,
			bodyHex: 0xb47b16,
			items: {
				blue: [
					{ weaponKey: 'g17',   skinId: 'urban_ddpat' },
					{ weaponKey: 'mp5',   skinId: 'safari_mesh' },
					{ weaponKey: 'm1911', skinId: 'sand_storm' },
					{ weaponKey: 'famas', skinId: 'cobalt_quartz' },
					{ weaponKey: 'mp5k',  skinId: 'urban_ddpat' }
				],
				purple: [
					{ weaponKey: 'm4a1',   skinId: 'emerald_pinstripe' },
					{ weaponKey: 'deagle', skinId: 'cobalt_quartz' },
					{ weaponKey: 'akm',    skinId: 'carbon_tech' },
					{ weaponKey: 'AWP',    skinId: 'violet_volt' }
				],
				pink: [
					{ weaponKey: 'm4a1',   skinId: 'neon_rider' },
					{ weaponKey: 'famas',  skinId: 'sakura_blossom' },
					{ weaponKey: 'deagle', skinId: 'crimson_circuit' }
				],
				red: [
					{ weaponKey: 'akm', skinId: 'asiimov' },
					{ weaponKey: 'AWP', skinId: 'hyper_beast' }
				],
				gold: [
					{ weaponKey: 'karambit', skinId: 'lore',        special: true },
					{ weaponKey: 'karambit', skinId: 'fade',        special: true },
					{ weaponKey: 'bayonet',  skinId: 'doppler',     special: true },
					{ weaponKey: 'bayonet',  skinId: 'crimson_web', special: true },
					{ weaponKey: 'karambit', skinId: 'hackusation', special: true }
				]
			}
		},
		{
			id: 'chroma',
			name: 'Spec-Ops Chroma Case',
			subtitle: 'Tactical SMG & Carbine Anodized Series',
			price: DEFAULT_CASE_PRICE,
			accentCss: '#38bdf8',
			accentHex: 0x38bdf8,
			bodyHex: 0x164e78,
			items: {
				blue: [
					{ weaponKey: 'ump45',     skinId: 'safari_mesh' },
					{ weaponKey: 'fiveseven', skinId: 'cobalt_quartz' },
					{ weaponKey: 'tec9',      skinId: 'sand_storm' },
					{ weaponKey: 'mp5sd',     skinId: 'urban_ddpat' },
					{ weaponKey: 'aug',       skinId: 'safari_mesh' }
				],
				purple: [
					{ weaponKey: 'p90',   skinId: 'violet_volt' },
					{ weaponKey: 'scarl', skinId: 'carbon_tech' },
					{ weaponKey: 'm9',    skinId: 'sunset_blaze' },
					{ weaponKey: 'g36',   skinId: 'emerald_pinstripe' }
				],
				pink: [
					{ weaponKey: 'scarl', skinId: 'cyber_pulse' },
					{ weaponKey: 'p90',   skinId: 'neon_rider' },
					{ weaponKey: 'mp5sd', skinId: 'crimson_circuit' }
				],
				red: [
					{ weaponKey: 'm4a1', skinId: 'bloodsport' },
					{ weaponKey: 'aug',  skinId: 'asiimov' }
				],
				gold: [
					{ weaponKey: 'bayonet',  skinId: 'sapphire',    special: true },
					{ weaponKey: 'karambit', skinId: 'doppler',     special: true },
					{ weaponKey: 'bayonet',  skinId: 'fade',        special: true },
					{ weaponKey: 'karambit', skinId: 'sapphire',    special: true },
					{ weaponKey: 'bayonet',  skinId: 'hackusation', special: true }
				]
			}
		},
		{
			id: 'arsenal',
			name: 'Heavy Arsenal Case',
			subtitle: 'High-Caliber LMG, Sniper & Shotgun Collection',
			price: DEFAULT_CASE_PRICE,
			accentCss: '#ef4444',
			accentHex: 0xef4444,
			bodyHex: 0x6b1d25,
			items: {
				blue: [
					{ weaponKey: 'benellim4', skinId: 'urban_ddpat' },
					{ weaponKey: 'mosin',     skinId: 'safari_mesh' },
					{ weaponKey: 'revolver',  skinId: 'sand_storm' },
					{ weaponKey: 'spas12',    skinId: 'cobalt_quartz' },
					{ weaponKey: 'rpd',       skinId: 'safari_mesh' }
				],
				purple: [
					{ weaponKey: 'scarh',   skinId: 'carbon_tech' },
					{ weaponKey: 'm249',    skinId: 'sunset_blaze' },
					{ weaponKey: 'pkm',     skinId: 'emerald_pinstripe' },
					{ weaponKey: 'barrett', skinId: 'violet_volt' }
				],
				pink: [
					{ weaponKey: 'scarh', skinId: 'crimson_circuit' },
					{ weaponKey: 'lynx',  skinId: 'cyber_pulse' },
					{ weaponKey: 'pkm',   skinId: 'neon_rider' }
				],
				red: [
					{ weaponKey: 'barrett', skinId: 'crimson_web' },
					{ weaponKey: 'deagle',  skinId: 'bloodsport' }
				],
				gold: [
					{ weaponKey: 'akm',      skinId: 'gold_arabesque', special: true },
					{ weaponKey: 'AWP',      skinId: 'lore',           special: true },
					{ weaponKey: 'deagle',   skinId: 'gold_arabesque', special: true },
					{ weaponKey: 'karambit', skinId: 'crimson_web',    special: true },
					{ weaponKey: 'bayonet',  skinId: 'lore',           special: true }
				]
			}
		}
	];

	const EXCLUSIVE_SKIN_CASE_PRICE = 750;
	const EXCLUSIVE_SKIN_CASES = [
		{
			id: 'case_8bit_beryl',
			name: '8-Bit Beryl Crate',
			subtitle: 'Dedicated Exclusive Crate · Only Source for Beryl M762 | 8-BIT',
			tabLabel: '8-BIT BERYL',
			isExclusiveSkinCase: true,
			featuredWeaponKey: 'beryl',
			featuredSkinId: '8bit_beryl',
			price: EXCLUSIVE_SKIN_CASE_PRICE,
			accentCss: '#22c55e',
			accentHex: 0x22c55e,
			bodyHex: 0x14532d,
			items: {
				blue: [
					{ weaponKey: 'beryl', skinId: 'urban_ddpat' },
					{ weaponKey: 'akm',   skinId: 'safari_mesh' },
					{ weaponKey: 'ace32', skinId: 'cobalt_quartz' },
					{ weaponKey: 'mk47',  skinId: 'sand_storm' }
				],
				purple: [
					{ weaponKey: 'beryl', skinId: 'emerald_pinstripe' },
					{ weaponKey: 'beryl', skinId: 'carbon_tech' },
					{ weaponKey: 'ak109', skinId: 'violet_volt' }
				],
				pink: [
					{ weaponKey: 'beryl', skinId: 'cyber_pulse' },
					{ weaponKey: 'beryl', skinId: 'neon_rider' }
				],
				red: [
					{ weaponKey: 'beryl', skinId: 'hyper_beast' },
					{ weaponKey: 'beryl', skinId: 'bloodsport' }
				],
				gold: [
					{ weaponKey: 'beryl', skinId: '8bit_beryl', special: true }
				]
			}
		},
		{
			id: 'case_glitchpop_beryl',
			name: 'Glitchpop Beryl Crate',
			subtitle: 'Dedicated Exclusive Crate · Only Source for Beryl M762 | GLITCHPOP',
			tabLabel: 'GLITCHPOP BERYL',
			isExclusiveSkinCase: true,
			featuredWeaponKey: 'beryl',
			featuredSkinId: 'glitchpop_beryl',
			price: EXCLUSIVE_SKIN_CASE_PRICE,
			accentCss: '#ec4899',
			accentHex: 0xec4899,
			bodyHex: 0x701a45,
			items: {
				blue: [
					{ weaponKey: 'beryl', skinId: 'cobalt_quartz' },
					{ weaponKey: 'beryl', skinId: 'urban_ddpat' },
					{ weaponKey: 'm4a1',  skinId: 'safari_mesh' },
					{ weaponKey: 'mk47',  skinId: 'sand_storm' }
				],
				purple: [
					{ weaponKey: 'beryl', skinId: 'violet_volt' },
					{ weaponKey: 'beryl', skinId: 'sunset_blaze' },
					{ weaponKey: 'scarl', skinId: 'carbon_tech' }
				],
				pink: [
					{ weaponKey: 'beryl', skinId: 'neon_rider' },
					{ weaponKey: 'beryl', skinId: 'sakura_blossom' }
				],
				red: [
					{ weaponKey: 'beryl', skinId: 'asiimov' },
					{ weaponKey: 'beryl', skinId: 'crimson_web' }
				],
				gold: [
					{ weaponKey: 'beryl', skinId: 'glitchpop_beryl', special: true }
				]
			}
		},
		{
			id: 'case_futuristic_ace32',
			name: 'Futuristic ACE-32 Crate',
			subtitle: 'Dedicated Exclusive Crate · Only Source for ACE 32 | FUTURISTIC',
			tabLabel: 'FUTURISTIC ACE-32',
			isExclusiveSkinCase: true,
			featuredWeaponKey: 'ace32',
			featuredSkinId: 'futuristic_ace32',
			price: EXCLUSIVE_SKIN_CASE_PRICE,
			accentCss: '#06b6d4',
			accentHex: 0x06b6d4,
			bodyHex: 0x164e63,
			items: {
				blue: [
					{ weaponKey: 'ace32', skinId: 'cobalt_quartz' },
					{ weaponKey: 'ace32', skinId: 'urban_ddpat' },
					{ weaponKey: 'ak109', skinId: 'safari_mesh' },
					{ weaponKey: 'beryl', skinId: 'sand_storm' }
				],
				purple: [
					{ weaponKey: 'ace32', skinId: 'carbon_tech' },
					{ weaponKey: 'ace32', skinId: 'emerald_pinstripe' },
					{ weaponKey: 'mcx',   skinId: 'violet_volt' }
				],
				pink: [
					{ weaponKey: 'ace32', skinId: 'cyber_pulse' },
					{ weaponKey: 'ace32', skinId: 'crimson_circuit' }
				],
				red: [
					{ weaponKey: 'ace32', skinId: 'asiimov' },
					{ weaponKey: 'ace32', skinId: 'bloodsport' }
				],
				gold: [
					{ weaponKey: 'ace32', skinId: 'futuristic_ace32', special: true }
				]
			}
		},
		{
			id: 'case_godzilla_awp',
			name: 'Godzilla AWP Crate',
			subtitle: 'Dedicated Exclusive Crate · Only Source for AWP | GODZILLA',
			tabLabel: 'GODZILLA AWP',
			isExclusiveSkinCase: true,
			featuredWeaponKey: 'AWP',
			featuredSkinId: 'godzilla_awp',
			price: EXCLUSIVE_SKIN_CASE_PRICE,
			accentCss: '#3b82f6',
			accentHex: 0x3b82f6,
			bodyHex: 0x1e3a8a,
			items: {
				blue: [
					{ weaponKey: 'AWP',   skinId: 'cobalt_quartz' },
					{ weaponKey: 'AWP',   skinId: 'urban_ddpat' },
					{ weaponKey: 'trg42', skinId: 'safari_mesh' },
					{ weaponKey: 'm200',  skinId: 'sand_storm' }
				],
				purple: [
					{ weaponKey: 'AWP',   skinId: 'violet_volt' },
					{ weaponKey: 'AWP',   skinId: 'emerald_pinstripe' },
					{ weaponKey: 'trg42', skinId: 'carbon_tech' }
				],
				pink: [
					{ weaponKey: 'AWP', skinId: 'cyber_pulse' },
					{ weaponKey: 'AWP', skinId: 'crimson_circuit' }
				],
				red: [
					{ weaponKey: 'AWP', skinId: 'hyper_beast' },
					{ weaponKey: 'AWP', skinId: 'bloodsport' }
				],
				gold: [
					{ weaponKey: 'AWP', skinId: 'godzilla_awp', special: true }
				]
			}
		},
		{
			id: 'case_halloweenie_akm',
			name: 'Halloweenie AKM Crate',
			subtitle: 'Dedicated Exclusive Crate · Only Source for AKM | HALLOWEENIE',
			tabLabel: 'HALLOWEENIE AKM',
			isExclusiveSkinCase: true,
			featuredWeaponKey: 'akm',
			featuredSkinId: 'halloweenie_akm',
			price: EXCLUSIVE_SKIN_CASE_PRICE,
			accentCss: '#f97316',
			accentHex: 0xf97316,
			bodyHex: 0x7c2d12,
			items: {
				blue: [
					{ weaponKey: 'akm',   skinId: 'sand_storm' },
					{ weaponKey: 'akm',   skinId: 'safari_mesh' },
					{ weaponKey: 'ak109', skinId: 'urban_ddpat' },
					{ weaponKey: 'beryl', skinId: 'cobalt_quartz' }
				],
				purple: [
					{ weaponKey: 'akm', skinId: 'sunset_blaze' },
					{ weaponKey: 'akm', skinId: 'carbon_tech' },
					{ weaponKey: 'akm', skinId: 'violet_volt' }
				],
				pink: [
					{ weaponKey: 'akm', skinId: 'crimson_circuit' },
					{ weaponKey: 'akm', skinId: 'neon_rider' }
				],
				red: [
					{ weaponKey: 'akm', skinId: 'bloodsport' },
					{ weaponKey: 'akm', skinId: 'crimson_web' }
				],
				gold: [
					{ weaponKey: 'akm', skinId: 'halloweenie_akm', special: true }
				]
			}
		},
		{
			id: 'case_jester_scarl',
			name: 'Jester SCAR-L Crate',
			subtitle: 'Dedicated Exclusive Crate · Only Source for SCAR-L | JESTER',
			tabLabel: 'JESTER SCAR-L',
			isExclusiveSkinCase: true,
			featuredWeaponKey: 'scarl',
			featuredSkinId: 'jester_scarl',
			price: EXCLUSIVE_SKIN_CASE_PRICE,
			accentCss: '#a855f7',
			accentHex: 0xa855f7,
			bodyHex: 0x581c87,
			items: {
				blue: [
					{ weaponKey: 'scarl', skinId: 'urban_ddpat' },
					{ weaponKey: 'scarl', skinId: 'cobalt_quartz' },
					{ weaponKey: 'scarh', skinId: 'safari_mesh' },
					{ weaponKey: 'm4a1',  skinId: 'sand_storm' }
				],
				purple: [
					{ weaponKey: 'scarl', skinId: 'violet_volt' },
					{ weaponKey: 'scarl', skinId: 'sunset_blaze' },
					{ weaponKey: 'scarl', skinId: 'emerald_pinstripe' }
				],
				pink: [
					{ weaponKey: 'scarl', skinId: 'neon_rider' },
					{ weaponKey: 'scarl', skinId: 'sakura_blossom' }
				],
				red: [
					{ weaponKey: 'scarl', skinId: 'hyper_beast' },
					{ weaponKey: 'scarl', skinId: 'asiimov' }
				],
				gold: [
					{ weaponKey: 'scarl', skinId: 'jester_scarl', special: true }
				]
			}
		},
		{
			id: 'case_spooky_cosmic_scarl',
			name: 'Spooky Cosmic SCAR-L Crate',
			subtitle: 'Dedicated Exclusive Crate · Only Source for SCAR-L | SPOOKY COSMIC',
			tabLabel: 'SPOOKY SCAR-L',
			isExclusiveSkinCase: true,
			featuredWeaponKey: 'scarl',
			featuredSkinId: 'spooky_cosmic_scarl',
			price: EXCLUSIVE_SKIN_CASE_PRICE,
			accentCss: '#6366f1',
			accentHex: 0x6366f1,
			bodyHex: 0x312e81,
			items: {
				blue: [
					{ weaponKey: 'scarl', skinId: 'cobalt_quartz' },
					{ weaponKey: 'scarl', skinId: 'safari_mesh' },
					{ weaponKey: 'm4a1',  skinId: 'urban_ddpat' },
					{ weaponKey: 'hk33',  skinId: 'sand_storm' }
				],
				purple: [
					{ weaponKey: 'scarl', skinId: 'carbon_tech' },
					{ weaponKey: 'scarl', skinId: 'violet_volt' },
					{ weaponKey: 'scarh', skinId: 'emerald_pinstripe' }
				],
				pink: [
					{ weaponKey: 'scarl', skinId: 'cyber_pulse' },
					{ weaponKey: 'scarl', skinId: 'crimson_circuit' }
				],
				red: [
					{ weaponKey: 'scarl', skinId: 'bloodsport' },
					{ weaponKey: 'scarl', skinId: 'crimson_web' }
				],
				gold: [
					{ weaponKey: 'scarl', skinId: 'spooky_cosmic_scarl', special: true }
				]
			}
		},
		{
			id: 'case_techbeam_barrett',
			name: 'Techbeam Barrett Crate',
			subtitle: 'Dedicated Exclusive Crate · Only Source for BARRETT M82 | TECHBEAM',
			tabLabel: 'TECHBEAM BARRETT',
			isExclusiveSkinCase: true,
			featuredWeaponKey: 'barrett',
			featuredSkinId: 'techbeam_barrett',
			price: EXCLUSIVE_SKIN_CASE_PRICE,
			accentCss: '#14b8a6',
			accentHex: 0x14b8a6,
			bodyHex: 0x134e4a,
			items: {
				blue: [
					{ weaponKey: 'barrett', skinId: 'urban_ddpat' },
					{ weaponKey: 'barrett', skinId: 'cobalt_quartz' },
					{ weaponKey: 'lynx',    skinId: 'safari_mesh' },
					{ weaponKey: 'm200',    skinId: 'sand_storm' }
				],
				purple: [
					{ weaponKey: 'barrett', skinId: 'emerald_pinstripe' },
					{ weaponKey: 'barrett', skinId: 'carbon_tech' },
					{ weaponKey: 'm200',    skinId: 'violet_volt' }
				],
				pink: [
					{ weaponKey: 'barrett', skinId: 'cyber_pulse' },
					{ weaponKey: 'barrett', skinId: 'neon_rider' }
				],
				red: [
					{ weaponKey: 'barrett', skinId: 'asiimov' },
					{ weaponKey: 'barrett', skinId: 'hyper_beast' }
				],
				gold: [
					{ weaponKey: 'barrett', skinId: 'techbeam_barrett', special: true }
				]
			}
		}
	];

	const ALL_CASES = [...CASE_CATALOG, ...EXCLUSIVE_SKIN_CASES];

	const SPECIAL_GOLD_SVG = `<svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
		<circle cx="32" cy="32" r="24" stroke="#ffd700" stroke-width="2.5" stroke-dasharray="4 3" opacity="0.85"/>
		<path d="M14 42 C10 34 11 22 18 16 M50 42 C54 34 53 22 46 16" stroke="#fbbf24" stroke-width="3" stroke-linecap="round"/>
		<path d="M27 25 C27 20 37 20 37 26 C37 30 32 31 32 36" stroke="#fde047" stroke-width="4" stroke-linecap="round"/>
		<circle cx="32" cy="43" r="2.6" fill="#fde047"/>
	</svg>`;

	function getCaseById(id) {
		return ALL_CASES.find((c) => c.id === id) || CASE_CATALOG[0];
	}

	const SKIN_THEME_CONFIG = {
		'8bit_beryl': {
			themeKey: '8bit_beryl',
			accent: '#22c55e',
			accent2: '#facc15',
			bgDark: '#052914',
			textLight: '#dcfce7',
			tag: '8-BIT ARCADE',
			exclusive: true
		},
		'glitchpop_beryl': {
			themeKey: 'glitchpop_beryl',
			accent: '#ec4899',
			accent2: '#22d3ee',
			bgDark: '#260725',
			textLight: '#fdf2f8',
			tag: 'CYBER GLITCH',
			exclusive: true
		},
		'futuristic_ace32': {
			themeKey: 'futuristic_ace32',
			accent: '#06b6d4',
			accent2: '#38bdf8',
			bgDark: '#041f2e',
			textLight: '#ecfeff',
			tag: 'HOLO TECH',
			exclusive: true
		},
		'godzilla_awp': {
			themeKey: 'godzilla_awp',
			accent: '#3b82f6',
			accent2: '#60a5fa',
			bgDark: '#061538',
			textLight: '#dbeafe',
			tag: 'ATOMIC KAIJU',
			exclusive: true
		},
		'halloweenie_akm': {
			themeKey: 'halloweenie_akm',
			accent: '#f97316',
			accent2: '#a855f7',
			bgDark: '#260d04',
			textLight: '#ffedd5',
			tag: 'SPOOKY EMBER',
			exclusive: true
		},
		'jester_scarl': {
			themeKey: 'jester_scarl',
			accent: '#d946ef',
			accent2: '#facc15',
			bgDark: '#260836',
			textLight: '#fae8ff',
			tag: 'ROYAL JESTER',
			exclusive: true
		},
		'spooky_cosmic_scarl': {
			themeKey: 'spooky_cosmic_scarl',
			accent: '#818cf8',
			accent2: '#c084fc',
			bgDark: '#090726',
			textLight: '#e0e7ff',
			tag: 'COSMIC VOID',
			exclusive: true
		},
		'techbeam_barrett': {
			themeKey: 'techbeam_barrett',
			accent: '#14b8a6',
			accent2: '#a3e635',
			bgDark: '#042420',
			textLight: '#ccfbf1',
			tag: 'LASER BEAM',
			exclusive: true
		},
		// Standard & rare finishes for vibrant Loadout / Case buttons & themes
		'fade': { themeKey: 'catalog_fade', accent: '#f43f5e', accent2: '#fbbf24', bgDark: '#290c1c', textLight: '#ffe4e6', tag: 'FADE' },
		'doppler_ruby': { themeKey: 'catalog_ruby', accent: '#ef4444', accent2: '#fda4af', bgDark: '#2c070b', textLight: '#fee2e2', tag: 'RUBY' },
		'asiimov': { themeKey: 'catalog_asiimov', accent: '#f97316', accent2: '#f8fafc', bgDark: '#241206', textLight: '#fff7ed', tag: 'ASIIMOV' },
		'hyper_beast': { themeKey: 'catalog_hyper', accent: '#e11d48', accent2: '#06b6d4', bgDark: '#260921', textLight: '#fce7f3', tag: 'HYPER' },
		'bloodsport': { themeKey: 'catalog_blood', accent: '#dc2626', accent2: '#f8fafc', bgDark: '#280709', textLight: '#fee2e2', tag: 'RACE' },
		'neon_rider': { themeKey: 'catalog_neon', accent: '#ec4899', accent2: '#38bdf8', bgDark: '#21092b', textLight: '#fdf2f8', tag: 'SYNTH' },
		'cyber_pulse': { themeKey: 'catalog_cyber', accent: '#a855f7', accent2: '#22d3ee', bgDark: '#170a30', textLight: '#f3e8ff', tag: 'PULSE' },
		'crimson_web': { themeKey: 'catalog_crimson', accent: '#b91c1c', accent2: '#f87171', bgDark: '#240709', textLight: '#fee2e2', tag: 'WEB' },
		'emerald_pinstripe': { themeKey: 'catalog_emerald', accent: '#10b981', accent2: '#6ee7b7', bgDark: '#052418', textLight: '#d1fae5', tag: 'EMERALD' },
		'violet_volt': { themeKey: 'catalog_violet', accent: '#8b5cf6', accent2: '#c4b5fd', bgDark: '#160b33', textLight: '#ede9fe', tag: 'VOLT' },
		'cobalt_quartz': { themeKey: 'catalog_cobalt', accent: '#3b82f6', accent2: '#93c5fd', bgDark: '#071738', textLight: '#dbeafe', tag: 'COBALT' },
		'carbon_tech': { themeKey: 'catalog_carbon', accent: '#0ea5e9', accent2: '#94a3b8', bgDark: '#0c1926', textLight: '#e0f2fe', tag: 'CARBON' },
		'urban_ddpat': { themeKey: 'catalog_urban', accent: '#64748b', accent2: '#cbd5e1', bgDark: '#131b26', textLight: '#e2e8f0', tag: 'DDPAT' },
		'safari_mesh': { themeKey: 'catalog_safari', accent: '#84cc16', accent2: '#d9f99d', bgDark: '#162109', textLight: '#ecfccb', tag: 'MESH' },
		'sand_storm': { themeKey: 'catalog_sand', accent: '#eab308', accent2: '#fde047', bgDark: '#241b05', textLight: '#fef9c3', tag: 'SAND' },
		'hackusation': { themeKey: 'catalog_hack', accent: '#22d3ee', accent2: '#4ade80', bgDark: '#041f29', textLight: '#cffafe', tag: 'WIRE', customBackdrop: true },
		'sbl_silver': { themeKey: 'catalog_silver', accent: '#cbd5e1', accent2: '#f8fafc', bgDark: '#171f2c', textLight: '#f1f5f9', tag: 'CHROME' },
		'default': { themeKey: 'default', accent: '#38bdf8', accent2: '#94a3b8', bgDark: '#0f172a', textLight: '#e2e8f0', tag: 'STOCK' }
	};

	function hasCustomSkinBackground(skinId) {
		const key = String(skinId || '').toLowerCase();
		if (!key || key === 'default') return false;
		if (key === 'hackusation') return true;
		const cfg = SKIN_THEME_CONFIG[key];
		if (cfg && (cfg.exclusive || cfg.customBackdrop)) return true;
		if (typeof window !== 'undefined' && window.MODEL_SKIN_DEFS && window.MODEL_SKIN_DEFS[key]) return true;
		return false;
	}

	function getSkinTheme(skinId) {
		const key = String(skinId || 'default').toLowerCase();
		if (SKIN_THEME_CONFIG[key]) return SKIN_THEME_CONFIG[key];
		return {
			themeKey: key.replace(/[^a-z0-9_-]/g, ''),
			accent: '#38bdf8',
			accent2: '#a855f7',
			bgDark: '#0f172a',
			textLight: '#e2e8f0',
			tag: 'CUSTOM'
		};
	}
	window.getSkinTheme = getSkinTheme;
	window.hasCustomSkinBackground = hasCustomSkinBackground;
	window.SKIN_THEME_CONFIG = SKIN_THEME_CONFIG;

	let debugRotationDayOffset = (() => {
		try {
			if (typeof window !== 'undefined' && window.location && window.location.search) {
				const raw = new URLSearchParams(window.location.search).get('rotDay');
				const parsed = raw !== null ? parseInt(raw, 10) : 0;
				return Number.isFinite(parsed) ? parsed : 0;
			}
		} catch (e) {}
		return 0;
	})();

	function getLocalDayNumber(dateInput) {
		const d = dateInput instanceof Date ? dateInput : new Date(dateInput || Date.now());
		return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
	}

	function getDailyRotationState(dateOverride) {
		const baseNow = dateOverride instanceof Date
			? dateOverride
			: new Date(Date.now() + debugRotationDayOffset * 86400000);
		const dayNumber = getLocalDayNumber(baseNow);
		const total = EXCLUSIVE_SKIN_CASES.length;
		const activeIndex = ((dayNumber % total) + total) % total;
		const nextIndex = (activeIndex + 1) % total;
		const activeCase = EXCLUSIVE_SKIN_CASES[activeIndex];
		const nextCase = EXCLUSIVE_SKIN_CASES[nextIndex];
		const nextMidnight = new Date(
			baseNow.getFullYear(),
			baseNow.getMonth(),
			baseNow.getDate() + 1,
			0, 0, 0, 0
		).getTime();
		const msUntilRotation = Math.max(0, nextMidnight - baseNow.getTime());
		const daysUntil = (caseId) => {
			const idx = EXCLUSIVE_SKIN_CASES.findIndex((c) => c.id === caseId);
			if (idx < 0) return -1;
			return (idx - activeIndex + total) % total;
		};
		return {
			now: baseNow,
			dayNumber,
			activeIndex,
			activeCase,
			nextIndex,
			nextCase,
			total,
			msUntilRotation,
			daysUntil
		};
	}

	function formatRotationCountdown(ms) {
		const totalSec = Math.max(0, Math.floor(Number(ms || 0) / 1000));
		const h = Math.floor(totalSec / 3600);
		const m = Math.floor((totalSec % 3600) / 60);
		const s = totalSec % 60;
		return `${String(h).padStart(2, '0')}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
	}

	function isExclusiveCrateAvailableToday(caseId, dateOverride) {
		const caseDef = getCaseById(caseId);
		if (!caseDef || !caseDef.isExclusiveSkinCase) return true;
		return caseDef.id === getDailyRotationState(dateOverride).activeCase.id;
	}

	function getAvailableCases(dateOverride) {
		return [...CASE_CATALOG, getDailyRotationState(dateOverride).activeCase];
	}

	function getWeaponDisplayName(weaponKey) {
		if (typeof WEAPONS !== 'undefined' && WEAPONS[weaponKey] && WEAPONS[weaponKey].name) {
			return WEAPONS[weaponKey].name
				.replace(/ ASSAULT RIFLE| BATTLE RIFLE| SUBMACHINE GUN| SNIPER| LIGHT MACHINE GUN| SHOTGUN/gi, '')
				.trim();
		}
		return String(weaponKey || '').toUpperCase();
	}

	function getSkinDisplayName(skinId) {
		if (typeof window.getSkinMeta === 'function') return window.getSkinMeta(skinId).name;
		if (window.CUSTOM_SKIN_FINISHES && window.CUSTOM_SKIN_FINISHES[skinId]) return window.CUSTOM_SKIN_FINISHES[skinId].name;
		return String(skinId || 'DEFAULT').replace(/[_-]+/g, ' ').toUpperCase();
	}

	function rollFloatAndWear() {
		const r = Math.random();
		let floatValue;
		if (r < 0.14) floatValue = Math.random() * 0.07;
		else if (r < 0.40) floatValue = 0.07 + Math.random() * 0.08;
		else if (r < 0.78) floatValue = 0.15 + Math.random() * 0.23;
		else if (r < 0.92) floatValue = 0.38 + Math.random() * 0.07;
		else floatValue = 0.45 + Math.random() * 0.40;

		let wearName = 'Battle-Scarred';
		if (floatValue < 0.07) wearName = 'Factory New';
		else if (floatValue < 0.15) wearName = 'Minimal Wear';
		else if (floatValue < 0.38) wearName = 'Field-Tested';
		else if (floatValue < 0.45) wearName = 'Well-Worn';
		return { floatValue: Number(floatValue.toFixed(6)), wearName };
	}

	// Persistent Inventory State
	function loadDefaultState() {
		const defaultCases = { fracture: 1, chroma: 1, arsenal: 1 };
		EXCLUSIVE_SKIN_CASES.forEach((c) => { defaultCases[c.id] = 1; });
		return {
			credits: 0,
			cases: defaultCases,
			items: [],
			trialSkins: {},
			killDropCounter: 0,
			stats: { opened: 0, blue: 0, purple: 0, pink: 0, red: 0, gold: 0 }
		};
	}

	function loadState() {
		try {
			const raw = localStorage.getItem(STORAGE_KEY);
			if (!raw) return loadDefaultState();
			const parsed = JSON.parse(raw);
			const def = loadDefaultState();
			return {
				credits: typeof parsed.credits === 'number' ? Math.max(0, parsed.credits) : def.credits,
				cases: Object.assign({}, def.cases, parsed.cases || {}),
				items: Array.isArray(parsed.items) ? parsed.items : [],
				trialSkins: (parsed.trialSkins && typeof parsed.trialSkins === 'object') ? parsed.trialSkins : {},
				killDropCounter: typeof parsed.killDropCounter === 'number' ? parsed.killDropCounter : 0,
				stats: Object.assign({}, def.stats, parsed.stats || {})
			};
		} catch (e) {
			return loadDefaultState();
		}
	}

	const state = loadState();
	function syncCreditsToUIStore() {
		if (typeof window !== 'undefined' && window.UIStore && typeof window.UIStore.getState === 'function') {
			const cur = window.UIStore.getState();
			if (cur && cur.currency !== state.credits) {
				window.UIStore.setState({ currency: state.credits });
			}
		}
	}
	function saveState() {
		try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) {}
		updateMenuBadges();
		const crEl = document.getElementById('cs2-credits-display');
		if (crEl) crEl.textContent = `${state.credits.toLocaleString()} CR`;
		syncCreditsToUIStore();
	}

	function getTotalCaseCount() {
		return Object.values(state.cases).reduce((s, n) => s + (n > 0 ? n : 0), 0);
	}

	/* ------------------------------------------------------------------------
	   WEB AUDIO SYNTHESIS (CS2 TICKS, LOCK CLACK & RARITY CHORDS)
	   ------------------------------------------------------------------------ */
	function getAudioContext() {
		if (typeof audioCtx !== 'undefined' && audioCtx) {
			if (audioCtx.state === 'suspended') {
				try { audioCtx.resume(); } catch (e) {}
			}
			return audioCtx;
		}
		try {
			const Ctx = window.AudioContext || window.webkitAudioContext;
			if (!Ctx) return null;
			if (!window._caseFallbackAudioCtx) window._caseFallbackAudioCtx = new Ctx();
			if (window._caseFallbackAudioCtx.state === 'suspended') window._caseFallbackAudioCtx.resume();
			return window._caseFallbackAudioCtx;
		} catch (e) {
			return null;
		}
	}

	function getMasterGain() {
		const v = (window.gameSettings && typeof window.gameSettings.volume === 'number') ? window.gameSettings.volume : 1.0;
		return Math.max(0.05, Math.min(1.0, v));
	}

	function playCaseUnlockSound() {
		const ctx = getAudioContext();
		if (!ctx) return;
		const now = ctx.currentTime;
		const vol = getMasterGain() * 0.28;
		[420, 680].forEach((freq, idx) => {
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = 'triangle';
			osc.frequency.setValueAtTime(freq, now + idx * 0.06);
			osc.frequency.exponentialRampToValueAtTime(freq * 1.4, now + idx * 0.06 + 0.07);
			gain.gain.setValueAtTime(vol, now + idx * 0.06);
			gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.06 + 0.14);
			osc.connect(gain); gain.connect(ctx.destination);
			osc.start(now + idx * 0.06);
			osc.stop(now + idx * 0.06 + 0.16);
		});
	}

	function playRouletteTick(speedNorm) {
		const ctx = getAudioContext();
		if (!ctx) return;
		const now = ctx.currentTime;
		const osc = ctx.createOscillator();
		const gain = ctx.createGain();
		osc.type = 'square';
		const baseFreq = 620 + Math.min(1, Math.max(0, speedNorm)) * 280;
		osc.frequency.setValueAtTime(baseFreq, now);
		osc.frequency.exponentialRampToValueAtTime(220, now + 0.028);
		gain.gain.setValueAtTime(getMasterGain() * 0.14, now);
		gain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
		osc.connect(gain); gain.connect(ctx.destination);
		osc.start(now);
		osc.stop(now + 0.036);
	}

	function playRarityRevealSound(rarity) {
		const ctx = getAudioContext();
		if (!ctx) return;
		const now = ctx.currentTime;
		const vol = getMasterGain() * 0.25;
		const chords = {
			blue:   [392.0, 493.88],
			purple: [440.0, 554.37, 659.25],
			pink:   [493.88, 622.25, 739.99, 987.77],
			red:    [523.25, 659.25, 783.99, 1046.5],
			gold:   [523.25, 659.25, 783.99, 1046.5, 1318.51]
		};
		const freqs = chords[rarity] || chords.blue;
		freqs.forEach((f, idx) => {
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = rarity === 'gold' || rarity === 'red' ? 'sawtooth' : 'triangle';
			const delay = idx * (rarity === 'gold' ? 0.065 : 0.035);
			osc.frequency.setValueAtTime(f, now + delay);
			gain.gain.setValueAtTime(0.001, now + delay);
			gain.gain.linearRampToValueAtTime(vol / freqs.length * 1.6, now + delay + 0.04);
			gain.gain.exponentialRampToValueAtTime(0.001, now + delay + (rarity === 'gold' ? 1.1 : 0.55));
			osc.connect(gain); gain.connect(ctx.destination);
			osc.start(now + delay);
			osc.stop(now + delay + 1.2);
		});
	}

	function playCaseDropSound() {
		const ctx = getAudioContext();
		if (!ctx) return;
		const now = ctx.currentTime;
		const vol = getMasterGain() * 0.20;
		[587.33, 880].forEach((f, idx) => {
			const osc = ctx.createOscillator();
			const gain = ctx.createGain();
			osc.type = 'sine';
			osc.frequency.setValueAtTime(f, now + idx * 0.09);
			gain.gain.setValueAtTime(vol, now + idx * 0.09);
			gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.25);
			osc.connect(gain); gain.connect(ctx.destination);
			osc.start(now + idx * 0.09);
			osc.stop(now + idx * 0.09 + 0.28);
		});
	}

	/* ------------------------------------------------------------------------
	   3D THUMBNAIL RENDERER & CASE/WEAPON STAGE VIEWER
	   ------------------------------------------------------------------------ */
	const _thumbCache = {};
	const THUMB_RENDER_W = 384;
	const THUMB_RENDER_H = 224;
	const THUMB_OUT_W = 256;
	const THUMB_OUT_H = 148;
	let _thumbRenderer = null;
	let _thumbScratchCanvas = null;
	let _thumbScratchCtx = null;
	let _thumbOutCanvas = null;
	let _thumbOutCtx = null;
	let _thumbDisabled = false;

	function getThumbRenderer() {
		if (_thumbDisabled || typeof THREE === 'undefined') return null;
		if (_thumbRenderer) return _thumbRenderer;
		try {
			_thumbRenderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
			_thumbRenderer.setSize(THUMB_RENDER_W, THUMB_RENDER_H);
			_thumbRenderer.setPixelRatio(1);
			if (THREE.sRGBEncoding) _thumbRenderer.outputEncoding = THREE.sRGBEncoding;
			return _thumbRenderer;
		} catch (e) {
			_thumbDisabled = true;
			return null;
		}
	}

	function getThumb2DCanvases() {
		if (!_thumbScratchCanvas) {
			_thumbScratchCanvas = document.createElement('canvas');
			_thumbScratchCanvas.width = THUMB_RENDER_W;
			_thumbScratchCanvas.height = THUMB_RENDER_H;
			_thumbScratchCtx = _thumbScratchCanvas.getContext('2d', { willReadFrequently: true });
		}
		if (!_thumbOutCanvas) {
			_thumbOutCanvas = document.createElement('canvas');
			_thumbOutCanvas.width = THUMB_OUT_W;
			_thumbOutCanvas.height = THUMB_OUT_H;
			_thumbOutCtx = _thumbOutCanvas.getContext('2d');
		}
		return {
			scratchCanvas: _thumbScratchCanvas,
			scratchCtx: _thumbScratchCtx,
			outCanvas: _thumbOutCanvas,
			outCtx: _thumbOutCtx
		};
	}

	function buildPreviewWeaponObject(weaponKey, skinId) {
		if (typeof THREE === 'undefined') return null;
		const isMelee = weaponKey === 'bayonet' || weaponKey === 'karambit';
		if (isMelee && typeof window.buildMeleeGlb === 'function') {
			return window.buildMeleeGlb(weaponKey, { skin: skinId });
		}
		if (typeof window.buildAnyWeaponGlb === 'function') {
			const built = window.buildAnyWeaponGlb(weaponKey, {
				skin: skinId,
				scope: (weaponKey === 'barrett' && skinId === 'techbeam_barrett') ? 'sniper' : 'iron',
				muzzle: 'none',
				stock: 'standard',
				mag: 'standard',
				handle: 'none'
			});
			if (built && built.node) return built.node;
		}
		return null;
	}

	function invalidateThumb(weaponKey, skinId) {
		const cacheKey = `${weaponKey}:${skinId}`;
		delete _thumbCache[cacheKey];
		const modal = document.getElementById('case-modal');
		if (modal && !modal.classList.contains('hidden')) {
			const stage = document.getElementById('cs2-open-stage');
			if (!stage || stage.classList.contains('hidden')) {
				renderMainBody();
			}
		}
	}

	// Compute a tight, artifact-free visible bounding box:
	// - Respects full ancestor visibility and skips muzzleFlash / shell_anim nodes
	// - Uses referenced index vertices on indexed meshes so shared vertex buffers
	//   (e.g. extracted skinned weapons like MP5-SD / TEC-9) do not include unused vertices
	// - Rejects tiny disconnected rig-artifact sub-meshes far from the core gun body
	function computeTightWeaponBox(rootObj) {
		const box = new THREE.Box3();
		if (!rootObj) return box;
		rootObj.updateMatrixWorld(true);

		const entries = [];
		const tmpBox = new THREE.Box3();
		const tmpVec = new THREE.Vector3();
		const tmpSize = new THREE.Vector3();

		rootObj.traverse((o) => {
			let vis = o.visible !== false;
			let skip = o.name === 'muzzleFlash' || o.name === 'shell_anim' || o.name === 'shell_mesh';
			let p = o.parent;
			while (vis && !skip && p && p !== rootObj) {
				if (p.visible === false) vis = false;
				if (p.name === 'muzzleFlash' || p.name === 'shell_anim') skip = true;
				p = p.parent;
			}
			if (!vis || skip || !o.isMesh || !o.geometry) return;

			const geo = o.geometry;
			const pos = geo.attributes && geo.attributes.position;
			if (!pos || pos.count === 0) return;

			tmpBox.makeEmpty();
			let vertCount = pos.count;

			if (o.isSkinnedMesh && o.skeleton) {
				o.skeleton.update();
				const step = Math.max(1, Math.floor(pos.count / 400));
				for (let i = 0; i < pos.count; i += step) {
					tmpVec.fromBufferAttribute(pos, i);
					if (typeof o.boneTransform === 'function') o.boneTransform(i, tmpVec);
					tmpVec.applyMatrix4(o.matrixWorld);
					tmpBox.expandByPoint(tmpVec);
				}
			} else if (geo.index && geo.index.count > 0) {
				const idx = geo.index;
				vertCount = idx.count;
				const step = idx.count > 3000 ? Math.max(1, Math.floor(idx.count / 1500)) : 1;
				for (let i = 0; i < idx.count; i += step) {
					const vi = idx.getX(i);
					tmpVec.fromBufferAttribute(pos, vi).applyMatrix4(o.matrixWorld);
					tmpBox.expandByPoint(tmpVec);
				}
			} else {
				if (!geo.boundingBox) geo.computeBoundingBox();
				if (geo.boundingBox && !geo.boundingBox.isEmpty()) {
					tmpBox.copy(geo.boundingBox).applyMatrix4(o.matrixWorld);
				}
			}

			if (!tmpBox.isEmpty()) {
				tmpBox.getSize(tmpSize);
				const maxSide = Math.max(tmpSize.x, tmpSize.y, tmpSize.z);
				if (isFinite(maxSide) && maxSide > 0) {
					entries.push({
						b: tmpBox.clone(),
						isCore: vertCount > 18 || maxSide >= 0.08
					});
				}
			}
		});

		const coreBox = new THREE.Box3();
		entries.forEach((e) => { if (e.isCore) coreBox.union(e.b); });
		if (coreBox.isEmpty()) {
			entries.forEach((e) => coreBox.union(e.b));
		}
		if (!coreBox.isEmpty()) {
			const coreSize = coreBox.getSize(new THREE.Vector3());
			const pad = Math.max(0.06, Math.max(coreSize.x, coreSize.y, coreSize.z) * 0.15);
			const coreNear = coreBox.clone().expandByScalar(pad);
			entries.forEach((e) => {
				if (e.isCore || coreNear.intersectsBox(e.b)) box.union(e.b);
			});
		}

		if (box.isEmpty()) {
			if (typeof window.computeWeaponRenderBox === 'function') {
				box.copy(window.computeWeaponRenderBox(rootObj));
			} else {
				box.setFromObject(rootObj);
			}
		}
		return box;
	}

	function frameObjectInScene(rootObj, targetSpan, opts) {
		rootObj.updateMatrixWorld(true);
		const box = computeTightWeaponBox(rootObj);
		if (box.isEmpty()) return null;
		const size = box.getSize(new THREE.Vector3());
		const center = box.getCenter(new THREE.Vector3());
		const maxDim = Math.max(size.x, size.y, size.z, 0.001);

		let scale = targetSpan / maxDim;
		if (opts && opts.maxWidth && opts.maxHeight) {
			const horizSpan = Math.max(size.z, size.x, 0.001);
			const vertSpan = Math.max(size.y, 0.001);
			scale = Math.min(opts.maxWidth / horizSpan, opts.maxHeight / vertSpan);
		}

		// Wrap rootObj inside an inner pivot and translate by -center BEFORE scaling holder.
		// This eliminates position*(1-scale) drift on weapons whose aligned root has a large offset
		// (such as MP5-SD, TEC-9, Five-SeveN, and Beretta M9).
		const inner = new THREE.Group();
		inner.add(rootObj);
		inner.position.copy(center).negate();

		const holder = new THREE.Group();
		holder.add(inner);
		holder.scale.setScalar(scale);

		return { holder, inner, size: size.clone().multiplyScalar(scale) };
	}

	function normalizeRenderedThumbToDataUrl(webglCanvas) {
		try {
			const { scratchCtx, outCanvas, outCtx } = getThumb2DCanvases();
			if (!scratchCtx || !outCtx) return webglCanvas.toDataURL('image/png');

			scratchCtx.clearRect(0, 0, THUMB_RENDER_W, THUMB_RENDER_H);
			scratchCtx.drawImage(webglCanvas, 0, 0, THUMB_RENDER_W, THUMB_RENDER_H);
			const imgData = scratchCtx.getImageData(0, 0, THUMB_RENDER_W, THUMB_RENDER_H).data;

			let minX = THUMB_RENDER_W;
			let minY = THUMB_RENDER_H;
			let maxX = -1;
			let maxY = -1;

			for (let y = 0; y < THUMB_RENDER_H; y++) {
				const rowOff = y * THUMB_RENDER_W * 4;
				for (let x = 0; x < THUMB_RENDER_W; x++) {
					if (imgData[rowOff + x * 4 + 3] > 12) {
						if (x < minX) minX = x;
						if (x > maxX) maxX = x;
						if (y < minY) minY = y;
						if (y > maxY) maxY = y;
					}
				}
			}

			if (maxX <= minX || maxY <= minY) {
				return webglCanvas.toDataURL('image/png');
			}

			const srcW = maxX - minX + 1;
			const srcH = maxY - minY + 1;
			const maxDrawW = THUMB_OUT_W * 0.86;
			const maxDrawH = THUMB_OUT_H * 0.66;
			const fitScale = Math.min(maxDrawW / srcW, maxDrawH / srcH);
			const drawW = Math.max(1, srcW * fitScale);
			const drawH = Math.max(1, srcH * fitScale);
			const drawX = (THUMB_OUT_W - drawW) * 0.5;
			const drawY = (THUMB_OUT_H - drawH) * 0.5;

			outCtx.clearRect(0, 0, THUMB_OUT_W, THUMB_OUT_H);
			outCtx.imageSmoothingEnabled = true;
			outCtx.imageSmoothingQuality = 'high';
			outCtx.drawImage(
				_thumbScratchCanvas,
				minX, minY, srcW, srcH,
				drawX, drawY, drawW, drawH
			);
			return outCanvas.toDataURL('image/png');
		} catch (e) {
			return webglCanvas.toDataURL('image/png');
		}
	}

	function renderThumbDataUrl(weaponKey, skinId) {
		const cacheKey = `${weaponKey}:${skinId}`;
		if (_thumbCache[cacheKey]) return _thumbCache[cacheKey];
		if (window.MODEL_SKIN_DEFS && window.MODEL_SKIN_DEFS[skinId] && typeof window.hasModelSkinTemplate === 'function' && !window.hasModelSkinTemplate(skinId)) {
			if (typeof window.ensureModelSkinLoaded === 'function') window.ensureModelSkinLoaded(skinId);
			return null;
		}
		if (typeof window.hasGlbTemplate === 'function' && weaponKey !== 'bayonet' && weaponKey !== 'karambit' && !window.hasGlbTemplate(weaponKey)) {
			return null;
		}
		const ren = getThumbRenderer();
		if (!ren) return null;
		const obj = buildPreviewWeaponObject(weaponKey, skinId);
		if (!obj) return null;

		const sc = new THREE.Scene();
		const cam = new THREE.PerspectiveCamera(32, THUMB_RENDER_W / THUMB_RENDER_H, 0.05, 50);
		cam.position.set(1.55, 0.16, 0.30);
		cam.lookAt(0, 0, 0);
		sc.add(new THREE.AmbientLight(0xffffff, 1.05));
		if (THREE.HemisphereLight) {
			sc.add(new THREE.HemisphereLight(0xf8fafc, 0x334155, 0.55));
		}
		const d1 = new THREE.DirectionalLight(0xffffff, 1.35);
		d1.position.set(3, 5, 4);
		sc.add(d1);
		const d2 = new THREE.DirectionalLight(0x93c5fd, 0.8);
		d2.position.set(-3, 2, -2);
		sc.add(d2);

		// Generous frustum safety bounds so zero pixels clip before pixel-exact 2D normalization
		const framed = frameObjectInScene(obj, 0.92, { maxWidth: 1.02, maxHeight: 0.56 });
		if (!framed) return null;
		framed.holder.rotation.y = 0.08;
		sc.add(framed.holder);
		ren.render(sc, cam);
		try {
			const url = normalizeRenderedThumbToDataUrl(ren.domElement);
			_thumbCache[cacheKey] = url;
			return url;
		} catch (e) {
			return null;
		}
	}

	function makeFallbackSvgDataUrl(weaponKey, skinId) {
		const spec = window.CUSTOM_SKIN_FINISHES && window.CUSTOM_SKIN_FINISHES[skinId];
		const c0 = spec ? spec.colors[0] : (skinId === 'hackusation' ? '#22d3ee' : '#64748b');
		const c1 = spec ? spec.colors[1] : '#0f172a';
		const label = getWeaponDisplayName(weaponKey).slice(0, 10);
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 180 100">
			<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${c0}"/><stop offset="100%" stop-color="${c1}"/></linearGradient></defs>
			<path d="M22 48 L110 48 L120 42 L152 42 L152 50 L132 50 L124 58 L104 58 L100 72 L86 72 L89 58 L62 58 L54 78 L42 78 L48 56 L22 54 Z" fill="url(#g)" stroke="#e2e8f0" stroke-width="1.5"/>
			<text x="90" y="92" font-family="sans-serif" font-size="11" font-weight="800" fill="#cbd5e1" text-anchor="middle">${label}</text>
		</svg>`;
		return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
	}

	function getItemThumbSrc(weaponKey, skinId) {
		return renderThumbDataUrl(weaponKey, skinId) || makeFallbackSvgDataUrl(weaponKey, skinId);
	}

	/* ------------------------------------------------------------------------
	   SHARED 3D STAGE VIEWER (CRATE ANIMATION + WEAPON REVEAL)
	   ------------------------------------------------------------------------ */
	const stage3d = {
		renderer: null,
		scene: null,
		camera: null,
		rafId: null,
		mode: null, // 'crate' | 'reveal'
		cratePivot: null,
		lidPivot: null,
		padlockGroup: null,
		revealGroup: null,
		lidTargetAngle: 0,
		lidCurrentAngle: 0,
		unlockAnimTime: -1,
		dragActive: false,
		dragLastX: 0,
		dragLastY: 0,
		rotY: 0.35,
		rotX: 0.08
	};

	function ensureStageRenderer(containerEl, canvasId) {
		if (typeof THREE === 'undefined' || !containerEl) return false;
		if (!stage3d.renderer) {
			try {
				stage3d.renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
				stage3d.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
				if (THREE.sRGBEncoding) stage3d.renderer.outputEncoding = THREE.sRGBEncoding;
				stage3d.renderer.domElement.style.cssText = 'width:100%;height:100%;display:block;position:relative;z-index:2;';
				stage3d.scene = new THREE.Scene();
				stage3d.camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.05, 50);
				stage3d.scene.add(new THREE.AmbientLight(0xffffff, 0.85));
				const keyLight = new THREE.DirectionalLight(0xffffff, 1.35);
				keyLight.position.set(3, 5, 4);
				stage3d.scene.add(keyLight);
				const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.75);
				rimLight.position.set(-4, 2, -3);
				stage3d.scene.add(rimLight);
			} catch (e) {
				return false;
			}
		}
		const targetEl = stage3d.renderer.domElement;
		const existingPlaceholder = containerEl.querySelector('canvas');
		if (existingPlaceholder && existingPlaceholder !== targetEl) {
			existingPlaceholder.remove();
		}
		if (targetEl.parentNode !== containerEl) {
			containerEl.insertBefore(targetEl, containerEl.firstChild);
		}
		targetEl.id = canvasId;
		const w = Math.max(320, containerEl.clientWidth || 720);
		const h = Math.max(200, containerEl.clientHeight || 300);
		stage3d.renderer.setSize(w, h, false);
		stage3d.camera.aspect = w / h;
		stage3d.camera.updateProjectionMatrix();
		return true;
	}

	function clearStageObjects() {
		if (!stage3d.scene) return;
		if (stage3d.cratePivot) { stage3d.scene.remove(stage3d.cratePivot); stage3d.cratePivot = null; }
		if (stage3d.revealGroup) { stage3d.scene.remove(stage3d.revealGroup); stage3d.revealGroup = null; }
	}

	function show3DCrate(caseDef, containerEl) {
		if (!ensureStageRenderer(containerEl, 'case-stage-canvas')) return;
		clearStageObjects();
		stage3d.mode = 'crate';
		stage3d.lidTargetAngle = 0;
		stage3d.lidCurrentAngle = 0;
		stage3d.unlockAnimTime = -1;
		stage3d.camera.position.set(0, 0.58, 1.85);
		stage3d.camera.lookAt(0, 0.08, 0);

		const pivot = new THREE.Group();
		const bodyMat = new THREE.MeshStandardMaterial({ color: caseDef.bodyHex, roughness: 0.42, metalness: 0.55 });
		const trimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.75 });
		const accentMat = new THREE.MeshStandardMaterial({
			color: caseDef.accentHex,
			emissive: caseDef.accentHex,
			emissiveIntensity: 0.35,
			roughness: 0.3,
			metalness: 0.65
		});

		const base = new THREE.Mesh(new THREE.BoxGeometry(0.96, 0.36, 0.64), bodyMat);
		base.position.y = -0.02;
		pivot.add(base);

		// Ribs & Emblem
		[-0.32, 0.32].forEach((rx) => {
			const rib = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.38, 0.67), trimMat);
			rib.position.set(rx, -0.02, 0);
			pivot.add(rib);
		});
		const emblem = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.02), accentMat);
		emblem.position.set(0, -0.02, 0.325);
		pivot.add(emblem);

		// Lid hinged at back edge
		const lidPivot = new THREE.Group();
		lidPivot.position.set(0, 0.16, -0.32);
		const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(0.98, 0.12, 0.66), bodyMat);
		lidMesh.position.set(0, 0.06, 0.32);
		lidPivot.add(lidMesh);
		const lidTrim = new THREE.Mesh(new THREE.BoxGeometry(1.00, 0.04, 0.68), trimMat);
		lidTrim.position.set(0, 0.02, 0.32);
		lidPivot.add(lidTrim);
		pivot.add(lidPivot);

		// Padlock on front latch
		const padlock = new THREE.Group();
		padlock.position.set(0.49, 0.05, 0.34);
		const lockBody = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.10, 0.04), trimMat);
		const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.008, 8, 16, Math.PI), accentMat);
		shackle.position.y = 0.05;
		padlock.add(lockBody, shackle);
		pivot.add(padlock);

		pivot.rotation.y = -0.28;
		stage3d.scene.add(pivot);
		stage3d.cratePivot = pivot;
		stage3d.lidPivot = lidPivot;
		stage3d.padlockGroup = padlock;
		startStageLoop();
	}

	function triggerCrateUnlockAnim() {
		stage3d.lidTargetAngle = -1.35;
		stage3d.unlockAnimTime = performance.now();
	}

	function show3DRevealWeapon(item, containerEl) {
		if (!ensureStageRenderer(containerEl, 'case-reveal-canvas')) return;
		clearStageObjects();
		stage3d.mode = 'reveal';
		stage3d.rotY = 0.32;
		stage3d.rotX = 0.08;
		stage3d.camera.position.set(0, 0.06, 1.38);
		stage3d.camera.lookAt(0, 0, 0);

		const obj = buildPreviewWeaponObject(item.weaponKey, item.skinId);
		const root = new THREE.Group();
		if (obj) {
			const visH = 2 * 1.38 * Math.tan((stage3d.camera.fov * Math.PI) / 360);
			const visW = visH * (stage3d.camera.aspect || (16 / 9));
			const framed = frameObjectInScene(obj, 1.05, {
				maxWidth: visW * 0.72,
				maxHeight: visH * 0.62
			});
			if (framed) {
				framed.holder.rotation.y = Math.PI / 2;
				root.add(framed.holder);
			}
		} else {
			// Minimal geometric placeholder if template not loaded yet
			const mat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.7, roughness: 0.3 });
			root.add(new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.14, 0.06), mat));
		}
		stage3d.scene.add(root);
		stage3d.revealGroup = root;
		startStageLoop();
	}

	function startStageLoop() {
		if (stage3d.rafId) return;
		const tick = () => {
			if (!stage3d.mode || !stage3d.renderer) { stage3d.rafId = null; return; }
			if (typeof window.updateHackusationSkinColor === 'function') window.updateHackusationSkinColor();
			const t = performance.now() * 0.001;
			if (stage3d.mode === 'crate' && stage3d.cratePivot) {
				stage3d.cratePivot.rotation.y = -0.26 + Math.sin(t * 0.9) * 0.08;
				stage3d.lidCurrentAngle += (stage3d.lidTargetAngle - stage3d.lidCurrentAngle) * 0.12;
				if (stage3d.lidPivot) stage3d.lidPivot.rotation.x = stage3d.lidCurrentAngle;
				if (stage3d.padlockGroup && stage3d.unlockAnimTime > 0) {
					const dt = (performance.now() - stage3d.unlockAnimTime) * 0.001;
					stage3d.padlockGroup.position.y = 0.05 - dt * 1.4;
					stage3d.padlockGroup.rotation.z = dt * 4.5;
					stage3d.padlockGroup.visible = dt < 0.45;
				}
			} else if (stage3d.mode === 'reveal' && stage3d.revealGroup) {
				if (!stage3d.dragActive) stage3d.rotY += 0.008;
				stage3d.revealGroup.rotation.y = stage3d.rotY;
				stage3d.revealGroup.rotation.x = stage3d.rotX;
			}
			stage3d.renderer.render(stage3d.scene, stage3d.camera);
			stage3d.rafId = requestAnimationFrame(tick);
		};
		stage3d.rafId = requestAnimationFrame(tick);
	}

	function stopStageLoop() {
		stage3d.mode = null;
		if (stage3d.rafId) { cancelAnimationFrame(stage3d.rafId); stage3d.rafId = null; }
	}

	/* ------------------------------------------------------------------------
	   RNG ROLLING & CS2 ROULETTE LOGIC
	   ------------------------------------------------------------------------ */
	function rollRarityTier() {
		const roll = Math.random() * 100;
		let acc = 0;
		const order = ['blue', 'purple', 'pink', 'red', 'gold'];
		for (const tier of order) {
			acc += RARITY_INFO[tier].weight;
			if (roll <= acc) return tier;
		}
		return 'blue';
	}

	function pickItemForTier(caseDef, tier) {
		const pool = caseDef.items[tier] || caseDef.items.blue;
		const picked = pool[Math.floor(Math.random() * pool.length)];
		const wear = rollFloatAndWear();
		const rInfo = RARITY_INFO[tier];
		return {
			uid: 'it_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
			caseId: caseDef.id,
			weaponKey: picked.weaponKey,
			weaponName: getWeaponDisplayName(picked.weaponKey),
			skinId: picked.skinId,
			skinName: getSkinDisplayName(picked.skinId),
			rarity: tier,
			rarityLabel: rInfo.label,
			special: Boolean(picked.special || tier === 'gold'),
			floatValue: wear.floatValue,
			wearName: wear.wearName,
			patternSeed: Math.floor(Math.random() * 999) + 1,
			obtainedAt: Date.now()
		};
	}

	function buildRouletteStrip(caseDef, winItem) {
		const TOTAL = 64;
		const WIN_INDEX = 54;
		const strip = [];
		for (let i = 0; i < TOTAL; i++) {
			if (i === WIN_INDEX) {
				strip.push(winItem);
			} else {
				const r = rollRarityTier();
				const pool = caseDef.items[r] || caseDef.items.blue;
				const picked = pool[Math.floor(Math.random() * pool.length)];
				strip.push({
					weaponKey: picked.weaponKey,
					weaponName: getWeaponDisplayName(picked.weaponKey),
					skinId: picked.skinId,
					skinName: r === 'gold' ? '★ Rare Special Item' : getSkinDisplayName(picked.skinId),
					rarity: r,
					special: r === 'gold'
				});
			}
		}
		return { strip, winIndex: WIN_INDEX };
	}

	/* ------------------------------------------------------------------------
	   DOM CREATION & RENDERING
	   ------------------------------------------------------------------------ */
	let activeTab = 'inventory';
	let invRarityFilter = 'all';
	let activeCaseId = 'fracture';
	let isSpinning = false;
	let spinRafId = null;
	let lastRevealedItem = null;
	let rotationTickerId = null;
	let lastRenderedDayNum = null;

	function applyCasesModalTheme(skinId) {
		const modal = document.getElementById('case-modal');
		if (!modal) return;
		if (!skinId || !hasCustomSkinBackground(skinId)) {
			modal.removeAttribute('data-skin-theme');
			modal.style.removeProperty('--modal-accent');
			modal.style.removeProperty('--modal-accent-2');
			modal.style.removeProperty('--modal-bg-dark');
			return;
		}
		const t = getSkinTheme(skinId);
		modal.setAttribute('data-skin-theme', t.themeKey || skinId);
		modal.style.setProperty('--modal-accent', t.accent);
		modal.style.setProperty('--modal-accent-2', t.accent2);
		modal.style.setProperty('--modal-bg-dark', t.bgDark);
	}

	function syncModalNavTabs() {
		const modal = document.getElementById('case-modal');
		if (!modal) return;
		modal.querySelectorAll('.cs2-nav-tab').forEach((b) => {
			b.classList.toggle('active', b.getAttribute('data-tab') === activeTab);
		});
	}

	function renderSkinTabsBar() {
		const bar = document.getElementById('cs2-skin-tabs-bar');
		if (!bar) return;
		const rot = getDailyRotationState();
		lastRenderedDayNum = rot.dayNumber;
		const c = rot.activeCase;
		const theme = getSkinTheme(c.featuredSkinId);
		const nextTheme = getSkinTheme(rot.nextCase.featuredSkinId);
		const countdownStr = formatRotationCountdown(rot.msUntilRotation);

		bar.innerHTML = `
			<span class="cs2-skin-tabs-label">DAILY EXCLUSIVE CRATE:</span>
			<button class="cs2-nav-tab cs2-skin-tab cs2-skin-tab-featured ${activeTab === 'skin_case:' + c.id ? 'active' : ''}" data-tab="skin_case:${c.id}" data-skin-theme="${theme.themeKey}" style="--skin-tab-accent:${theme.accent};--skin-tab-accent2:${theme.accent2};--skin-tab-bg:${theme.bgDark};--skin-tab-text:${theme.textLight};" type="button">
				<span class="cs2-tab-live-dot"></span>
				<span class="cs2-tab-name">${c.tabLabel}</span>
				<span class="cs2-tab-badge">OPEN TODAY · ${theme.tag}</span>
			</button>
			<div class="cs2-rotation-meta">
				<span class="cs2-rot-pill">SLOT ${rot.activeIndex + 1} / ${rot.total}</span>
				<span class="cs2-rot-timer">ROTATES IN <b id="cs2-rotation-countdown">${countdownStr}</b></span>
				<span class="cs2-rot-next">TOMORROW: <b style="color:${nextTheme.accent};">${rot.nextCase.tabLabel}</b></span>
			</div>
		`;

		bar.querySelectorAll('.cs2-nav-tab').forEach((btn) => {
			btn.addEventListener('click', () => {
				activeTab = btn.getAttribute('data-tab');
				syncModalNavTabs();
				renderMainBody();
			});
		});
	}

	function startRotationTicker() {
		if (rotationTickerId) clearInterval(rotationTickerId);
		rotationTickerId = setInterval(() => {
			const modal = document.getElementById('case-modal');
			if (!modal || modal.classList.contains('hidden')) return;
			const rot = getDailyRotationState();
			if (lastRenderedDayNum !== null && rot.dayNumber !== lastRenderedDayNum) {
				renderSkinTabsBar();
				renderMainBody();
				return;
			}
			const formatted = formatRotationCountdown(rot.msUntilRotation);
			const cd1 = document.getElementById('cs2-rotation-countdown');
			if (cd1) cd1.textContent = formatted;
			const cd2 = document.getElementById('cs2-hero-countdown');
			if (cd2) cd2.textContent = formatted;
			const cd3 = document.getElementById('cs2-shop-rot-countdown');
			if (cd3) cd3.textContent = formatted;
		}, 1000);
	}

	function stopRotationTicker() {
		if (rotationTickerId) {
			clearInterval(rotationTickerId);
			rotationTickerId = null;
		}
	}

	function ensureDOM() {
		if (document.getElementById('case-modal')) return;

		if (!document.getElementById('case-drop-toast')) {
			const toastRoot = document.createElement('div');
			toastRoot.id = 'case-drop-toast';
			document.body.appendChild(toastRoot);
		}

		const modal = document.createElement('div');
		modal.id = 'case-modal';
		modal.className = 'hidden';
		modal.innerHTML = `
			<div class="cs2-bg-decor" id="cs2-bg-decor" aria-hidden="true"></div>
			<div class="cs2-topbar">
				<div class="cs2-brand">
					<span class="cs2-brand-tag">ARMORY // CASES</span>
					<h2 class="cs2-brand-title">CONTAINERS &amp; SKINS</h2>
				</div>
				<div class="cs2-nav-tabs">
					<button class="cs2-nav-tab active" data-tab="inventory" type="button">INVENTORY</button>
					<button class="cs2-nav-tab" data-tab="shop" type="button">CASE SHOP</button>
				</div>
				<div class="cs2-topbar-right">
					<div class="cs2-drop-meter">
						<div class="cs2-drop-label"><span>NEXT CASE DROP</span><span id="cs2-drop-frac">0 / ${KILLS_PER_CASE_DROP} KILLS</span></div>
						<div class="cs2-drop-track"><div class="cs2-drop-fill" id="cs2-drop-fill"></div></div>
					</div>
					<div class="cs2-credits-box" id="cs2-credits-display">0 CR</div>
					<button class="cs2-close-btn" id="cs2-modal-close" type="button">CLOSE</button>
				</div>
			</div>
			<div class="cs2-skin-tabs-bar" id="cs2-skin-tabs-bar"></div>
			<div class="cs2-body" id="cs2-modal-body"></div>

			<div class="cs2-open-stage hidden" id="cs2-open-stage">
				<div class="cs2-open-header">
					<h2 class="cs2-open-title" id="cs2-open-title">Unlock Container</h2>
					<p class="cs2-open-sub">This container can only be opened once</p>
				</div>
				<div class="cs2-stage-center" id="cs2-stage-center">
					<canvas id="case-stage-canvas"></canvas>
					<div class="cs2-roulette-shell" id="cs2-roulette-shell">
						<div class="cs2-roulette-viewport" id="cs2-roulette-viewport">
							<div class="cs2-needle"></div>
							<div class="cs2-roulette-track" id="cs2-roulette-track"></div>
						</div>
					</div>
				</div>
				<div class="cs2-contents-wrap" id="cs2-contents-wrap">
					<div class="cs2-contents-head-row">
						<div class="cs2-contents-heading">Items that might be in this Container:</div>
						<div class="cs2-inline-odds" id="cs2-stage-odds"></div>
					</div>
					<div class="cs2-contents-grid" id="cs2-contents-grid"></div>
				</div>
				<div class="cs2-open-footer">
					<div class="cs2-key-indicator">
						<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="7.5" cy="15.5" r="5.5"/><path d="M21 2l-9.6 9.6M15.5 7.5l3 3L22 7l-3-3"/></svg>
						<span>Use <b id="cs2-key-label">Fracture Case Key</b> <small style="color:#94a3b8;margin-left:6px;" id="cs2-open-qty-note"></small></span>
					</div>
					<div class="cs2-open-actions">
						<button class="cs2-unlock-btn" id="cs2-unlock-btn" type="button">UNLOCK CONTAINER</button>
						<button class="cs2-close-btn" id="cs2-open-close-btn" type="button">CLOSE</button>
					</div>
				</div>
			</div>

			<div class="cs2-reveal-stage hidden" id="cs2-reveal-stage">
				<div class="cs2-reveal-head" id="cs2-reveal-head">
					<div class="cs2-reveal-grade" id="cs2-reveal-grade">COVERT</div>
					<h2 class="cs2-reveal-title" id="cs2-reveal-title">AKM | Asiimov</h2>
				</div>
				<div class="cs2-reveal-canvas-wrap" id="cs2-reveal-canvas-wrap">
					<div class="cs2-reveal-halo" id="cs2-reveal-halo"></div>
					<canvas id="case-reveal-canvas"></canvas>
				</div>
				<div class="cs2-reveal-meta">
					<p class="cs2-reveal-desc" id="cs2-reveal-desc"></p>
					<div class="cs2-reveal-stats-pill" id="cs2-reveal-stats-pill"></div>
				</div>
				<div class="cs2-reveal-footer">
					<div style="font-size:12px;color:#64748b;">Drag weapon preview to inspect finish in 3D</div>
					<div class="cs2-reveal-actions">
						<button class="cs2-equip-btn" id="cs2-reveal-equip-btn" type="button">EQUIP NOW</button>
						<button class="cs2-unlock-btn" id="cs2-reveal-again-btn" type="button">OPEN ANOTHER</button>
						<button class="cs2-close-btn" id="cs2-reveal-sell-btn" type="button">SELL</button>
						<button class="cs2-close-btn" id="cs2-reveal-close-btn" type="button">CLOSE</button>
					</div>
				</div>
			</div>
		`;
		document.body.appendChild(modal);

		// Bind modal navigation
		modal.querySelectorAll('.cs2-nav-tab').forEach((btn) => {
			btn.addEventListener('click', () => {
				activeTab = btn.getAttribute('data-tab');
				modal.querySelectorAll('.cs2-nav-tab').forEach((b) => b.classList.toggle('active', b === btn));
				renderMainBody();
			});
		});

		document.getElementById('cs2-modal-close').addEventListener('click', closeCasesModal);
		document.getElementById('cs2-open-close-btn').addEventListener('click', () => {
			if (isSpinning) return;
			closeOpenStage();
		});
		document.getElementById('cs2-unlock-btn').addEventListener('click', startRouletteSpin);

		document.getElementById('cs2-reveal-close-btn').addEventListener('click', closeRevealStage);
		document.getElementById('cs2-reveal-equip-btn').addEventListener('click', () => {
			if (!lastRevealedItem) return;
			equipInventoryItem(lastRevealedItem);
			closeRevealStage();
			closeCasesModal();
		});
		document.getElementById('cs2-reveal-again-btn').addEventListener('click', () => {
			closeRevealStage();
			openContainerStage(activeCaseId);
		});
		document.getElementById('cs2-reveal-sell-btn').addEventListener('click', () => {
			if (!lastRevealedItem) return;
			sellInventoryItem(lastRevealedItem.uid);
			closeRevealStage();
		});

		// Drag-to-rotate on Reveal showcase
		const wrap = document.getElementById('cs2-reveal-canvas-wrap');
		wrap.addEventListener('pointerdown', (e) => {
			stage3d.dragActive = true;
			stage3d.dragLastX = e.clientX;
			stage3d.dragLastY = e.clientY;
		});
		window.addEventListener('pointermove', (e) => {
			if (!stage3d.dragActive) return;
			const dx = e.clientX - stage3d.dragLastX;
			const dy = e.clientY - stage3d.dragLastY;
			stage3d.dragLastX = e.clientX;
			stage3d.dragLastY = e.clientY;
			stage3d.rotY += dx * 0.012;
			stage3d.rotX = Math.max(-0.6, Math.min(0.6, stage3d.rotX + dy * 0.01));
		});
		window.addEventListener('pointerup', () => { stage3d.dragActive = false; });
	}

	function createCaseSvgIcon(accentCss) {
		return `<svg viewBox="0 0 96 68" width="94" height="66" fill="none" xmlns="http://www.w3.org/2000/svg">
			<rect x="8" y="16" width="80" height="44" rx="5" fill="#1e293b" stroke="${accentCss}" stroke-width="2.5"/>
			<rect x="12" y="10" width="72" height="12" rx="3" fill="#334155" stroke="${accentCss}" stroke-width="1.8"/>
			<rect x="24" y="16" width="8" height="44" fill="#0f172a"/>
			<rect x="64" y="16" width="8" height="44" fill="#0f172a"/>
			<polygon points="48,26 58,44 38,44" fill="${accentCss}" opacity="0.9"/>
			<rect x="74" y="28" width="10" height="14" rx="2" fill="#475569" stroke="#cbd5e1" stroke-width="1.2"/>
		</svg>`;
	}

	function updateTopbarMeta() {
		const crEl = document.getElementById('cs2-credits-display');
		if (crEl) crEl.textContent = `${state.credits.toLocaleString()} CR`;
		const frac = document.getElementById('cs2-drop-frac');
		const fill = document.getElementById('cs2-drop-fill');
		const count = state.killDropCounter % KILLS_PER_CASE_DROP;
		if (frac) frac.textContent = `${count} / ${KILLS_PER_CASE_DROP} KILLS`;
		if (fill) fill.style.width = `${(count / KILLS_PER_CASE_DROP) * 100}%`;
	}

	function renderMainBody() {
		const body = document.getElementById('cs2-modal-body');
		if (!body) return;
		updateTopbarMeta();
		const rot = getDailyRotationState();
		const todayExclusive = rot.activeCase;

		// Enforce daily rotation: off-rotation exclusive crate tabs redirect to today's active crate
		if (activeTab && activeTab.startsWith('skin_case:')) {
			const targetCaseId = activeTab.slice('skin_case:'.length);
			if (targetCaseId !== todayExclusive.id) {
				activeTab = 'skin_case:' + todayExclusive.id;
			}
		}

		renderSkinTabsBar();
		syncModalNavTabs();

		if (activeTab && activeTab.startsWith('skin_case:')) {
			const c = todayExclusive;
			const theme = getSkinTheme(c.featuredSkinId);
			applyCasesModalTheme(c.featuredSkinId);
			const wKey = c.featuredWeaponKey;
			const sId = c.featuredSkinId;
			const wName = getWeaponDisplayName(wKey);
			const sName = getSkinDisplayName(sId);
			const qty = state.cases[c.id] || 0;
			const owned = isSkinOwned(wKey, sId);
			const trialObj = getTrialSkinForWeapon(wKey);
			const onTrial = Boolean(trialObj && trialObj.skinId === sId);
			const statusClass = owned ? 'owned' : (onTrial ? 'trial' : 'locked');
			const statusText = owned ? 'OWNED IN INVENTORY' : (onTrial ? '1-MATCH TRIAL ACTIVE' : 'LOCKED — EXCLUSIVE CRATE DROP ONLY');
			const stillLoading = window.MODEL_SKIN_DEFS && window.MODEL_SKIN_DEFS[sId] && typeof window.hasModelSkinTemplate === 'function' && !window.hasModelSkinTemplate(sId);
			if (stillLoading && typeof window.ensureModelSkinLoaded === 'function') {
				window.ensureModelSkinLoaded(sId, () => invalidateThumb(wKey, sId));
			}

			body.innerHTML = `
				<div class="cs2-exclusive-hero" data-skin-theme="${theme.themeKey}" style="--case-accent:${theme.accent};--case-accent-2:${theme.accent2};--case-bg-dark:${theme.bgDark};">
					<button type="button" class="cs2-exclusive-preview cs2-exclusive-preview--clickable" id="cs2-excl-preview-btn" title="Click to Inspect 3D">
						<img src="${getItemThumbSrc(wKey, sId)}" alt="${wName} | ${sName}">
						<div style="font-size:11px;color:${theme.textLight};opacity:0.8;margin-top:8px;letter-spacing:0.06em;">${stillLoading ? 'STREAMING 3D SKIN MODEL...' : 'CLICK TO INSPECT 3D'}</div>
					</button>
					<div class="cs2-exclusive-info">
						<div class="cs2-exclusive-head">
							<div class="cs2-exclusive-title-row">
								<h3 class="cs2-exclusive-title">${wName} | ${sName}</h3>
								<span class="cs2-excl-star-badge" style="background:${theme.accent}33;border-color:${theme.accent};color:${theme.textLight};">★ EXCLUSIVE</span>
							</div>
							<div class="cs2-exclusive-rot-line">
								<span>ROTATES IN <b id="cs2-hero-countdown">${formatRotationCountdown(rot.msUntilRotation)}</b></span>
								<span class="cs2-exclusive-rot-sep">·</span>
								<span>NEXT: <b style="color:${getSkinTheme(rot.nextCase.featuredSkinId).accent};">${rot.nextCase.tabLabel}</b></span>
							</div>
						</div>
						<div class="cs2-exclusive-actions">
							<button class="cs2-unlock-btn cs2-skin-action-btn" id="cs2-excl-open-btn" style="--btn-a:${theme.accent};--btn-b:${theme.accent2};" type="button">${qty > 0 ? `UNLOCK ${c.name.toUpperCase()} (x${qty})` : `UNLOCK CONTAINER (0 OWNED)`}</button>
							<button class="cs2-case-btn buy cs2-skin-buy-btn" id="cs2-excl-buy-btn" style="--btn-a:${theme.accent};--btn-b:${theme.accent2};" type="button" ${state.credits < c.price ? 'disabled' : ''}>BUY CRATE · ${c.price} CR</button>
						</div>
					</div>
				</div>
				<div class="cs2-section-head">
					<span class="cs2-section-title">DROP ODDS &amp; RARITY PROBABILITIES</span>
					<span class="cs2-section-sub">Cases Opened: ${state.stats.opened}</span>
				</div>
				<div class="cs2-inline-odds cs2-inline-odds--cards">
					${Object.values(RARITY_INFO).map((r) => `
						<div class="cs2-inline-odd-pill" style="--rarity-color:${r.color};">
							<span class="cs2-inline-odd-dot"></span>
							<span class="cs2-inline-odd-name">${r.short}</span>
							<b class="cs2-inline-odd-pct">${r.weight.toFixed(2)}%</b>
						</div>
					`).join('')}
				</div>
				<div class="cs2-section-head">
					<span class="cs2-section-title">CRATE DROP POOL</span>
					<span class="cs2-section-sub">Only ${c.name} can drop ${wName} | ${sName}</span>
				</div>
				<div class="cs2-contents-grid" style="max-height:none;" id="cs2-excl-contents-grid"></div>
			`;

			const openBtn = document.getElementById('cs2-excl-open-btn');
			if (openBtn) openBtn.addEventListener('click', () => openContainerStage(c.id));
			const buyBtn = document.getElementById('cs2-excl-buy-btn');
			if (buyBtn) buyBtn.addEventListener('click', () => buyCase(c.id));
			const inspectDropIn3D = (caseIdVal, weaponKeyVal, skinIdVal, tierVal, isSpecialVal = false) => {
				const rMeta = RARITY_INFO[tierVal] || RARITY_INFO.blue;
				openRevealStage({
					uid: 'preview_' + weaponKeyVal + '_' + skinIdVal,
					caseId: caseIdVal,
					weaponKey: weaponKeyVal,
					weaponName: getWeaponDisplayName(weaponKeyVal),
					skinId: skinIdVal,
					skinName: getSkinDisplayName(skinIdVal),
					rarity: tierVal,
					rarityLabel: rMeta.label,
					special: Boolean(isSpecialVal),
					floatValue: 0.012345,
					wearName: 'Factory New',
					patternSeed: 777
				}, true);
			};

			const previewBtn = document.getElementById('cs2-excl-preview-btn');
			if (previewBtn) {
				previewBtn.addEventListener('click', () => inspectDropIn3D(c.id, wKey, sId, 'gold', true));
			}

			const poolGrid = document.getElementById('cs2-excl-contents-grid');
			// Featured exclusive Gold drop first
			const featTile = document.createElement('div');
			featTile.className = 'cs2-item-tile cs2-item-tile--inspectable rarity-gold cs2-tile-themed';
			featTile.title = `Click to Inspect ${wName} | ${sName} in 3D`;
			featTile.style.setProperty('--tile-accent', theme.accent);
			featTile.style.setProperty('--tile-accent-2', theme.accent2);
			featTile.innerHTML = `
				<div class="cs2-item-thumb"><img src="${getItemThumbSrc(wKey, sId)}" alt="${wName}"></div>
				<div class="cs2-item-info">
					<span class="cs2-item-weapon" style="color:${theme.accent2};">★ EXCLUSIVE DROP</span>
					<span class="cs2-item-skin">${wName} | ${sName}</span>
				</div>
			`;
			featTile.addEventListener('click', () => inspectDropIn3D(c.id, wKey, sId, 'gold', true));
			poolGrid.appendChild(featTile);
			['red', 'pink', 'purple', 'blue'].forEach((tier) => {
				(c.items[tier] || []).forEach((entry) => {
					const et = getSkinTheme(entry.skinId);
					const tile = document.createElement('div');
					tile.className = `cs2-item-tile cs2-item-tile--inspectable rarity-${tier} cs2-tile-themed`;
					tile.title = `Click to Inspect ${getWeaponDisplayName(entry.weaponKey)} | ${getSkinDisplayName(entry.skinId)} in 3D`;
					tile.style.setProperty('--tile-accent', et.accent);
					tile.style.setProperty('--tile-accent-2', et.accent2);
					tile.innerHTML = `
						<div class="cs2-item-thumb"><img src="${getItemThumbSrc(entry.weaponKey, entry.skinId)}" alt="${entry.weaponKey}"></div>
						<div class="cs2-item-info">
							<span class="cs2-item-weapon">${getWeaponDisplayName(entry.weaponKey)}</span>
							<span class="cs2-item-skin">${getSkinDisplayName(entry.skinId)}</span>
						</div>
					`;
					tile.addEventListener('click', () => inspectDropIn3D(c.id, entry.weaponKey, entry.skinId, tier, false));
					poolGrid.appendChild(tile);
				});
			});
			return;
		}

		// Other tabs clear the modal-wide exclusive skin wallpaper unless hovering/opening a stage
		applyCasesModalTheme(null);

		if (activeTab === 'shop') {
			const rotTheme = getSkinTheme(todayExclusive.featuredSkinId);
			body.innerHTML = `
				<div class="cs2-section-head">
					<span class="cs2-section-title">DAILY ROTATING EXCLUSIVE CRATE (1 PER DAY)</span>
					<span class="cs2-section-sub">Rotates in <b id="cs2-shop-rot-countdown" style="color:${rotTheme.accent};">${formatRotationCountdown(rot.msUntilRotation)}</b> · Tomorrow: <b style="color:${getSkinTheme(rot.nextCase.featuredSkinId).accent};">${rot.nextCase.tabLabel}</b></span>
				</div>
				<div class="cs2-cases-grid" id="cs2-shop-excl-grid"></div>
				<div class="cs2-section-head" style="margin-top:18px;">
					<span class="cs2-section-title">STANDARD TACTICAL CASES</span>
					<span class="cs2-section-sub">Earn CR from Online Kills (+1 CR / +2 CR Headshot) &amp; Wins (+25 CR TDM/GG · +50 CR BR)</span>
				</div>
				<div class="cs2-cases-grid" id="cs2-shop-grid"></div>
			`;
			const renderShopCard = (c, targetGrid) => {
				const owned = state.cases[c.id] || 0;
				const card = document.createElement('div');
				const ct = c.isExclusiveSkinCase ? getSkinTheme(c.featuredSkinId) : null;
				card.className = `cs2-case-card ${ct ? 'cs2-case-themed' : ''}`;
				card.style.setProperty('--case-accent', ct ? ct.accent : c.accentCss);
				if (ct) {
					card.style.setProperty('--case-accent-2', ct.accent2);
					card.style.setProperty('--case-bg-dark', ct.bgDark);
				}
				card.innerHTML = `
					<span class="cs2-case-qty">${c.isExclusiveSkinCase ? `TODAY ONLY · OWNED: ${owned}` : `OWNED: ${owned}`}</span>
					<div class="cs2-case-art">${createCaseSvgIcon(ct ? ct.accent : c.accentCss)}</div>
					<div class="cs2-case-name">${c.name.toUpperCase()}</div>
					<div class="cs2-case-desc">${c.subtitle}</div>
					<button class="cs2-case-btn buy ${ct ? 'cs2-skin-action-btn' : ''}" ${ct ? `style="--btn-a:${ct.accent};--btn-b:${ct.accent2};"` : ''} type="button" ${state.credits < c.price ? 'disabled' : ''}>BUY ${c.isExclusiveSkinCase ? 'CRATE' : 'CASE'} · ${c.price} CR</button>
				`;
				if (c.isExclusiveSkinCase) {
					card.addEventListener('click', () => {
						activeTab = 'skin_case:' + c.id;
						renderMainBody();
					});
				} else {
					card.addEventListener('click', () => {
						openContainerStage(c.id);
					});
				}
				card.querySelector('button').addEventListener('click', (e) => {
					e.stopPropagation();
					buyCase(c.id);
				});
				targetGrid.appendChild(card);
			};
			const exclGrid = document.getElementById('cs2-shop-excl-grid');
			renderShopCard(todayExclusive, exclGrid);
			const grid = document.getElementById('cs2-shop-grid');
			CASE_CATALOG.forEach((c) => renderShopCard(c, grid));
			return;
		}

		if (activeTab === 'odds') {
			body.innerHTML = `
				<div class="cs2-section-head">
					<span class="cs2-section-title">OFFICIAL CS2 DROP PROBABILITIES</span>
					<span class="cs2-section-sub">Cases Opened: ${state.stats.opened}</span>
				</div>
				<div class="cs2-odds-grid">
					${Object.values(RARITY_INFO).map((r) => `
						<div class="cs2-odd-card" style="--rarity-color:${r.color};">
							<h4>${r.label.toUpperCase()}</h4>
							<div class="pct">${r.weight.toFixed(2)}%</div>
							<div style="font-size:12px;color:#94a3b8;margin-top:4px;">Unboxed: ${state.stats[r.id] || 0} · Recycle: +${r.sellValue} CR</div>
						</div>
					`).join('')}
				</div>
				<div class="cs2-section-head">
					<span class="cs2-section-title">HOW TO EARN CASES</span>
				</div>
				<p style="color:#94a3b8;font-size:14px;line-height:1.6;max-width:760px;">
					Every <b>${KILLS_PER_CASE_DROP} online player eliminations</b> awards a random Tactical Case drop directly to your inventory.
					Online player kills grant <b>+1 CR</b> (<b>+2 CR</b> for headshots) — bot kills do not award CR.
					Winning TDM or Gun Game grants <b>+25 CR</b>, and winning Battle Royale grants <b>+50 CR</b> plus a bonus Case. Cases cost <b>${DEFAULT_CASE_PRICE} CR</b> in the Case Shop.
					One <b>Exclusive Gun-Skin Crate</b> rotates in each day for 24 hours.
				</p>
			`;
			return;
		}

		// Inventory Tab — Unboxed Skins Only (no containers)
		body.innerHTML = `
			<div class="cs2-section-head">
				<span class="cs2-section-title">UNBOXED SKINS INVENTORY (${state.items.length})</span>
				<div class="cs2-inv-filters" id="cs2-inv-filters">
					<button class="cs2-filter-pill ${invRarityFilter === 'all' ? 'active' : ''}" data-rf="all" type="button">ALL</button>
					<button class="cs2-filter-pill ${invRarityFilter === 'gold' ? 'active' : ''}" data-rf="gold" type="button" style="color:#ffd700;">★ RARE GOLD</button>
					<button class="cs2-filter-pill ${invRarityFilter === 'red' ? 'active' : ''}" data-rf="red" type="button" style="color:#eb4b4b;">COVERT</button>
					<button class="cs2-filter-pill ${invRarityFilter === 'pink' ? 'active' : ''}" data-rf="pink" type="button" style="color:#d32ce6;">CLASSIFIED</button>
					<button class="cs2-filter-pill ${invRarityFilter === 'purple' ? 'active' : ''}" data-rf="purple" type="button" style="color:#8847ff;">RESTRICTED</button>
					<button class="cs2-filter-pill ${invRarityFilter === 'blue' ? 'active' : ''}" data-rf="blue" type="button" style="color:#4b69ff;">MIL-SPEC</button>
				</div>
			</div>
			<div class="cs2-inv-grid" id="cs2-inv-grid"></div>
		`;

		body.querySelectorAll('.cs2-filter-pill').forEach((pill) => {
			pill.addEventListener('click', () => {
				invRarityFilter = pill.getAttribute('data-rf');
				renderMainBody();
			});
		});

		const invGrid = document.getElementById('cs2-inv-grid');
		const filtered = state.items.filter((it) => invRarityFilter === 'all' || it.rarity === invRarityFilter);
		if (!filtered.length) {
			invGrid.innerHTML = `<div style="grid-column:1/-1;padding:34px;text-align:center;color:#94a3b8;border:1px dashed rgba(255,255,255,0.12);border-radius:4px;">No unboxed skins found in this filter yet. Open a crate in Case Shop to unbox skins!</div>`;
			return;
		}
		filtered.forEach((it) => {
			const r = RARITY_INFO[it.rarity] || RARITY_INFO.blue;
			const isEq = typeof loadouts !== 'undefined' && loadouts[it.weaponKey] && loadouts[it.weaponKey].skin === it.skinId;
			const tile = document.createElement('div');
			tile.className = `cs2-item-tile rarity-${it.rarity}`;
			tile.setAttribute('data-uid', it.uid);
			tile.innerHTML = `
				<div class="cs2-item-thumb"><img src="${getItemThumbSrc(it.weaponKey, it.skinId)}" alt="${it.weaponName}"></div>
				<div class="cs2-item-info">
					<span class="cs2-item-weapon">${it.special ? '★ ' : ''}${it.weaponName}</span>
					<span class="cs2-item-skin">${it.skinName}</span>
					<span class="cs2-item-wear">${it.wearName} (${it.floatValue.toFixed(4)})</span>
				</div>
				<div class="cs2-item-actions">
					<button class="cs2-mini-btn ${isEq ? 'equipped' : ''}" data-act="equip" type="button">${isEq ? 'EQUIPPED' : 'EQUIP'}</button>
					<button class="cs2-mini-btn" data-act="inspect" type="button">3D</button>
					<button class="cs2-mini-btn sell" data-act="sell" type="button">+${r.sellValue}</button>
				</div>
			`;
			tile.querySelector('[data-act="equip"]').addEventListener('click', () => {
				equipInventoryItem(it);
				renderMainBody();
			});
			tile.querySelector('[data-act="inspect"]').addEventListener('click', () => {
				openRevealStage(it, true);
			});
			tile.querySelector('[data-act="sell"]').addEventListener('click', () => {
				sellInventoryItem(it.uid);
				renderMainBody();
			});
			invGrid.appendChild(tile);
		});
	}

	/* ------------------------------------------------------------------------
	   STAGE 2 & 3: UNLOCK CONTAINER & ROULETTE SPIN
	   ------------------------------------------------------------------------ */
	function openContainerStage(caseId) {
		activeCaseId = caseId || 'fracture';
		const caseDef = getCaseById(activeCaseId);
		if (caseDef.isExclusiveSkinCase && !isExclusiveCrateAvailableToday(caseDef.id)) {
			const rot = getDailyRotationState();
			const waitDays = rot.daysUntil(caseDef.id);
			pushDropToast('ROTATION LOCKED', `${caseDef.name.toUpperCase()} rotates back in ${waitDays} day${waitDays === 1 ? '' : 's'}.`);
			return;
		}
		if (caseDef.isExclusiveSkinCase && caseDef.featuredSkinId) {
			applyCasesModalTheme(caseDef.featuredSkinId);
		}
		const stage = document.getElementById('cs2-open-stage');
		const center = document.getElementById('cs2-stage-center');
		const wrap = document.getElementById('cs2-contents-wrap');
		if (!stage) return;

		isSpinning = false;
		center.classList.remove('is-spinning');
		wrap.classList.remove('dimmed');
		stage.classList.remove('hidden');

		document.getElementById('cs2-open-title').textContent = `Unlock ${caseDef.name}`;
		document.getElementById('cs2-key-label').textContent = `${caseDef.name} Key`;
		const qty = state.cases[caseDef.id] || 0;
		document.getElementById('cs2-open-qty-note').textContent = `(${qty} owned)`;
		const unlockBtn = document.getElementById('cs2-unlock-btn');
		unlockBtn.disabled = qty <= 0;

		// Populate inline drop odds inside container inspection stage
		const stageOddsEl = document.getElementById('cs2-stage-odds');
		if (stageOddsEl) {
			stageOddsEl.innerHTML = Object.values(RARITY_INFO).map((r) => `
				<span class="cs2-inline-odd-pill" style="--rarity-color:${r.color};">
					<span class="cs2-inline-odd-dot"></span>
					<span class="cs2-inline-odd-name">${r.short}</span>
					<b class="cs2-inline-odd-pct">${r.weight.toFixed(2)}%</b>
				</span>
			`).join('');
		}

		// Populate "Items that might be in this Container:" sorted Blue -> Purple -> Pink -> Red -> Gold
		const openStageInspect3D = (weaponKeyVal, skinIdVal, tierVal, isSpecialVal = false) => {
			if (isSpinning) return;
			const rMeta = RARITY_INFO[tierVal] || RARITY_INFO.blue;
			openRevealStage({
				uid: 'preview_' + weaponKeyVal + '_' + skinIdVal,
				caseId: caseDef.id,
				weaponKey: weaponKeyVal,
				weaponName: getWeaponDisplayName(weaponKeyVal),
				skinId: skinIdVal,
				skinName: getSkinDisplayName(skinIdVal),
				rarity: tierVal,
				rarityLabel: rMeta.label,
				special: Boolean(isSpecialVal),
				floatValue: 0.012345,
				wearName: 'Factory New',
				patternSeed: 777
			}, true);
		};
		const grid = document.getElementById('cs2-contents-grid');
		grid.innerHTML = '';
		['blue', 'purple', 'pink', 'red'].forEach((tier) => {
			(caseDef.items[tier] || []).forEach((entry) => {
				const tile = document.createElement('div');
				tile.className = `cs2-item-tile cs2-item-tile--inspectable rarity-${tier}`;
				tile.title = `Click to Inspect ${getWeaponDisplayName(entry.weaponKey)} | ${getSkinDisplayName(entry.skinId)} in 3D`;
				tile.innerHTML = `
					<div class="cs2-item-thumb"><img src="${getItemThumbSrc(entry.weaponKey, entry.skinId)}" alt="${entry.weaponKey}"></div>
					<div class="cs2-item-info">
						<span class="cs2-item-weapon">${getWeaponDisplayName(entry.weaponKey)}</span>
						<span class="cs2-item-skin">${getSkinDisplayName(entry.skinId)}</span>
					</div>
				`;
				tile.addEventListener('click', () => openStageInspect3D(entry.weaponKey, entry.skinId, tier, false));
				grid.appendChild(tile);
			});
		});
		if (caseDef.isExclusiveSkinCase) {
			const fw = caseDef.featuredWeaponKey;
			const fs = caseDef.featuredSkinId;
			const goldTile = document.createElement('div');
			goldTile.className = 'cs2-item-tile cs2-item-tile--inspectable rarity-gold';
			goldTile.title = `Click to Inspect ${getWeaponDisplayName(fw)} | ${getSkinDisplayName(fs)} in 3D`;
			goldTile.innerHTML = `
				<div class="cs2-item-thumb"><img src="${getItemThumbSrc(fw, fs)}" alt="${fw}"></div>
				<div class="cs2-item-info">
					<span class="cs2-item-weapon" style="color:#ffd700;">★ EXCLUSIVE: ${getWeaponDisplayName(fw)}</span>
					<span class="cs2-item-skin">${getSkinDisplayName(fs)}</span>
				</div>
			`;
			goldTile.addEventListener('click', () => openStageInspect3D(fw, fs, 'gold', true));
			grid.appendChild(goldTile);
		} else {
			// Gold Rare Special Item mystery card (exact match to CS2 reference video)
			const goldTile = document.createElement('div');
			goldTile.className = 'cs2-item-tile rarity-gold';
			goldTile.innerHTML = `
				<div class="cs2-item-thumb"><div class="cs2-special-gold-art">${SPECIAL_GOLD_SVG}</div></div>
				<div class="cs2-item-info">
					<span class="cs2-item-weapon" style="color:#ffd700;">★ Rare Special Item ★</span>
					<span class="cs2-item-skin">Exceedingly Rare</span>
				</div>
			`;
			grid.appendChild(goldTile);
		}

		show3DCrate(caseDef, document.getElementById('cs2-stage-center'));
	}

	function closeOpenStage() {
		if (spinRafId) { cancelAnimationFrame(spinRafId); spinRafId = null; }
		isSpinning = false;
		stopStageLoop();
		const stage = document.getElementById('cs2-open-stage');
		if (stage) stage.classList.add('hidden');
		renderMainBody();
	}

	function startRouletteSpin() {
		if (isSpinning) return;
		const caseDef = getCaseById(activeCaseId);
		if (caseDef.isExclusiveSkinCase && !isExclusiveCrateAvailableToday(caseDef.id)) {
			pushDropToast('ROTATION LOCKED', `${caseDef.name.toUpperCase()} is currently out of daily rotation.`);
			return;
		}
		const qty = state.cases[caseDef.id] || 0;
		if (qty <= 0) return;

		// Consume 1 case immediately & roll outcome
		state.cases[caseDef.id] = qty - 1;
		const tier = rollRarityTier();
		const winItem = pickItemForTier(caseDef, tier);
		state.items.unshift(winItem);
		state.stats.opened++;
		state.stats[tier] = (state.stats[tier] || 0) + 1;
		saveState();

		isSpinning = true;
		document.getElementById('cs2-unlock-btn').disabled = true;
		document.getElementById('cs2-open-qty-note').textContent = `(${state.cases[caseDef.id] || 0} owned)`;
		document.getElementById('cs2-contents-wrap').classList.add('dimmed');

		playCaseUnlockSound();
		triggerCrateUnlockAnim();

		// Build 64-card strip
		const { strip, winIndex } = buildRouletteStrip(caseDef, winItem);
		const track = document.getElementById('cs2-roulette-track');
		track.innerHTML = '';
		track.style.transform = 'translate3d(0px, 0, 0)';

		strip.forEach((cardItem) => {
			const el = document.createElement('div');
			el.className = `cs2-roulette-card rarity-${cardItem.rarity}`;
			const visualHtml = cardItem.rarity === 'gold'
				? `<div class="cs2-special-gold-art">${SPECIAL_GOLD_SVG}</div>`
				: `<img src="${getItemThumbSrc(cardItem.weaponKey, cardItem.skinId)}" alt="${cardItem.weaponName}">`;
			el.innerHTML = `
				<div class="cs2-rc-thumb">${visualHtml}</div>
				<div class="cs2-rc-label">${cardItem.rarity === 'gold' ? '★ Rare Special Item' : (cardItem.weaponName + ' | ' + cardItem.skinName)}</div>
			`;
			track.appendChild(el);
		});

		// Brief pause for lid opening animation before roulette lens fades in
		setTimeout(() => {
			const stageCenter = document.getElementById('cs2-stage-center');
			if (!stageCenter || document.getElementById('cs2-open-stage').classList.contains('hidden')) return;
			stageCenter.classList.add('is-spinning');

			const CARD_W = 148;
			const GAP = 8;
			const STEP = CARD_W + GAP; // 156px
			const viewportW = document.getElementById('cs2-roulette-viewport').clientWidth || 820;
			const centerX = viewportW / 2;

			// Target offset lands cleanly within winning card (random realistic edge offset ±42px)
			const jitter = (Math.random() - 0.5) * 84;
			const winCardCenter = winIndex * STEP + CARD_W / 2 + jitter;
			const endX = -(winCardCenter - centerX);
			const startX = centerX - 180;
			const totalDist = endX - startX;

			const DURATION = 5400;
			const t0 = performance.now();
			let lastTickSlot = Math.floor((centerX - startX) / STEP);

			const animateSpin = (now) => {
				const elapsed = now - t0;
				const p = Math.min(1, elapsed / DURATION);
				// Quartic ease-out for authentic CS2 rapid start & suspenseful final crawl
				const eased = 1 - Math.pow(1 - p, 4.2);
				const curX = startX + totalDist * eased;
				track.style.transform = `translate3d(${curX.toFixed(2)}px, 0, 0)`;

				const curSlot = Math.floor((centerX - curX) / STEP);
				if (curSlot !== lastTickSlot) {
					lastTickSlot = curSlot;
					playRouletteTick(1 - p);
				}

				if (p < 1) {
					spinRafId = requestAnimationFrame(animateSpin);
				} else {
					spinRafId = null;
					isSpinning = false;
					setTimeout(() => {
						document.getElementById('cs2-open-stage').classList.add('hidden');
						stopStageLoop();
						openRevealStage(winItem, false);
					}, 420);
				}
			};
			spinRafId = requestAnimationFrame(animateSpin);
		}, 380);
	}

	/* ------------------------------------------------------------------------
	   STAGE 4: REWARD REVEAL SCREEN
	   ------------------------------------------------------------------------ */
	function openRevealStage(item, inspectOnly) {
		lastRevealedItem = item;
		const r = RARITY_INFO[item.rarity] || RARITY_INFO.blue;
		const stage = document.getElementById('cs2-reveal-stage');
		if (!stage) return;

		stage.style.setProperty('--rarity-color', r.color);
		stage.style.setProperty('--rarity-glow', item.rarity === 'gold' ? 'rgba(255, 215, 0, 0.34)' : `${r.color}44`);
		if (item && item.skinId) applyCasesModalTheme(item.skinId);

		document.getElementById('cs2-reveal-grade').textContent = `${r.label.toUpperCase()} // ${item.wearName.toUpperCase()}`;
		document.getElementById('cs2-reveal-title').textContent = `${item.special ? '★ ' : ''}${item.weaponName} | ${item.skinName}`;
		const styleDesc = (window.getSkinMeta ? window.getSkinMeta(item.skinId).source : 'CUSTOM FINISH');
		document.getElementById('cs2-reveal-desc').textContent = `Unlocked from ${getCaseById(item.caseId).name}. Ready to equip directly onto your ${item.weaponName} in any preset.`;
		document.getElementById('cs2-reveal-stats-pill').innerHTML = `
			<span>Finish Style: <b>${styleDesc}</b></span>
			<span>Pattern Template: <b>#${item.patternSeed}</b></span>
			<span>Wear Rating: <b>${item.floatValue.toFixed(6)}</b></span>
			<span>Condition: <b>${item.wearName}</b></span>
		`;

		const againBtn = document.getElementById('cs2-reveal-again-btn');
		const rem = state.cases[item.caseId || activeCaseId] || 0;
		againBtn.style.display = (!inspectOnly && rem > 0) ? 'inline-block' : 'none';
		againBtn.textContent = `OPEN ANOTHER (${rem})`;

		document.getElementById('cs2-reveal-sell-btn').textContent = `SELL (+${r.sellValue} CR)`;
		const sellBtn = document.getElementById('cs2-reveal-sell-btn');
		const eqBtn = document.getElementById('cs2-reveal-equip-btn');
		const lockedPreview = inspectOnly && !canEquipSkin(item.weaponKey, item.skinId);
		if (sellBtn) sellBtn.style.display = inspectOnly ? 'none' : 'inline-block';
		if (eqBtn) eqBtn.style.display = lockedPreview ? 'none' : 'inline-block';

		stage.classList.remove('hidden');
		if (!inspectOnly) playRarityRevealSound(item.rarity);
		show3DRevealWeapon(item, document.getElementById('cs2-reveal-canvas-wrap'));
	}

	function closeRevealStage() {
		stopStageLoop();
		const stage = document.getElementById('cs2-reveal-stage');
		if (stage) stage.classList.add('hidden');
		renderMainBody();
	}

	/* ------------------------------------------------------------------------
	   ECONOMY, EQUIP, KILL & MATCH DROP HOOKS
	   ------------------------------------------------------------------------ */
	function buyCase(caseId) {
		const caseDef = getCaseById(caseId);
		if (caseDef.isExclusiveSkinCase && !isExclusiveCrateAvailableToday(caseDef.id)) {
			const rot = getDailyRotationState();
			const waitDays = rot.daysUntil(caseDef.id);
			pushDropToast('CRATE OFF ROTATION', `${caseDef.name.toUpperCase()} is unavailable today (returns in ${waitDays}d).`);
			return false;
		}
		if (state.credits < caseDef.price) return false;
		state.credits -= caseDef.price;
		state.cases[caseDef.id] = (state.cases[caseDef.id] || 0) + 1;
		saveState();
		playCaseUnlockSound();
		renderMainBody();
		return true;
	}

	function sellInventoryItem(uid) {
		const idx = state.items.findIndex((i) => i.uid === uid);
		if (idx < 0) return false;
		const item = state.items[idx];
		const r = RARITY_INFO[item.rarity] || RARITY_INFO.blue;
		state.items.splice(idx, 1);
		state.credits += r.sellValue;
		// Reset equipped skin back to default if player no longer owns any copy of it
		const stillOwned = state.items.some((i) => i.weaponKey === item.weaponKey && i.skinId === item.skinId);
		if (!stillOwned && typeof loadouts !== 'undefined' && loadouts[item.weaponKey] && loadouts[item.weaponKey].skin === item.skinId) {
			loadouts[item.weaponKey].skin = 'default';
			if (typeof saveActivePreset === 'function') saveActivePreset();
		}
		saveState();
		return true;
	}

	function equipInventoryItem(item) {
		if (!item || typeof loadouts === 'undefined' || !loadouts[item.weaponKey]) return false;
		loadouts[item.weaponKey].skin = item.skinId;
		if (typeof selectLoadoutWeapon === 'function') {
			selectLoadoutWeapon(item.weaponKey);
		}
		if (typeof window !== 'undefined' && window.UIStore && typeof window.UIStore.setLoadoutWeapon === 'function') {
			window.UIStore.setLoadoutWeapon(item.weaponKey);
		}
		if (typeof saveActivePreset === 'function') saveActivePreset();
		if (typeof rebuildWeaponMesh === 'function') rebuildWeaponMesh();
		if (typeof updateLoadoutViewer === 'function') updateLoadoutViewer();
		if (typeof refreshPfLoadoutUI === 'function') refreshPfLoadoutUI();
		return true;
	}

	function pushDropToast(tag, message) {
		ensureDOM();
		const root = document.getElementById('case-drop-toast');
		if (!root) return;
		const el = document.createElement('div');
		el.className = 'cs2-toast-card';
		el.innerHTML = `<div class="cs2-toast-tag">${tag}</div><div class="cs2-toast-msg">${message}</div>`;
		root.appendChild(el);
		setTimeout(() => {
			el.style.transition = 'opacity 0.35s ease, transform 0.35s ease';
			el.style.opacity = '0';
			el.style.transform = 'translateX(30px)';
			setTimeout(() => el.remove(), 380);
		}, 3400);
	}

	function setCredits(amount) {
		const next = Math.max(0, Math.floor(Number(amount) || 0));
		state.credits = next;
		saveState();
		const modal = document.getElementById('case-modal');
		if (modal && !modal.classList.contains('hidden')) renderMainBody();
		return state.credits;
	}

	function addCredits(delta, reasonTag) {
		const d = Math.trunc(Number(delta) || 0);
		if (d === 0) return state.credits;
		state.credits = Math.max(0, state.credits + d);
		saveState();
		const modal = document.getElementById('case-modal');
		if (modal && !modal.classList.contains('hidden')) renderMainBody();
		if (reasonTag && d > 0) {
			pushDropToast(reasonTag, `+${d.toLocaleString()} CR ADDED TO BALANCE`);
		}
		return state.credits;
	}

	function grantCase(caseId, count = 1, reasonTag) {
		const caseDef = getCaseById(caseId);
		if (!caseDef) return null;
		const qty = Math.max(1, Math.floor(Number(count) || 1));
		state.cases[caseDef.id] = (state.cases[caseDef.id] || 0) + qty;
		saveState();
		try { playCaseDropSound(); } catch (e) {}
		const modal = document.getElementById('case-modal');
		if (modal && !modal.classList.contains('hidden')) renderMainBody();
		pushDropToast(reasonTag || 'CASE REWARD', `RECEIVED: ${qty > 1 ? `${qty}× ` : ''}${caseDef.name.toUpperCase()}`);
		return caseDef;
	}

	function grantSkin(weaponKey, skinId, rarity = 'purple', reasonTag) {
		const wKey = (typeof window.canonicalWeaponKeyForSkins === 'function')
			? window.canonicalWeaponKeyForSkins(weaponKey)
			: weaponKey;
		if (!wKey || !skinId) return null;
		const wear = rollWear();
		const item = {
			uid: `bp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
			weaponKey: wKey,
			skinId,
			rarity: RARITY_INFO[rarity] ? rarity : 'purple',
			floatValue: wear.floatValue,
			wearName: wear.wearName,
			obtainedAt: Date.now(),
			source: 'battlepass'
		};
		state.items.unshift(item);
		saveState();
		try { playCaseUnlockSound(); } catch (e) {}
		const modal = document.getElementById('case-modal');
		if (modal && !modal.classList.contains('hidden')) renderMainBody();
		if (typeof refreshPfLoadoutUI === 'function') {
			try { refreshPfLoadoutUI(); } catch (e) {}
		}
		const wName = (typeof WEAPONS !== 'undefined' && WEAPONS[wKey]?.name) ? WEAPONS[wKey].name : wKey.toUpperCase();
		const sName = skinId.replace(/_/g, ' ').toUpperCase();
		pushDropToast(reasonTag || 'SKIN UNLOCKED', `${wName} | ${sName} (${wear.wearName})`);
		return item;
	}

	function awardRandomCase(reasonTag) {
		const pool = getAvailableCases();
		const picked = pool[Math.floor(Math.random() * pool.length)];
		state.cases[picked.id] = (state.cases[picked.id] || 0) + 1;
		saveState();
		playCaseDropSound();
		pushDropToast(reasonTag || 'CASE DROP AWARDED', `RECEIVED: ${picked.name.toUpperCase()}`);
		return picked;
	}

	function onKill({ isHeadshot = false, isOnlinePlayer = false } = {}) {
		if (!isOnlinePlayer) return 0;
		const cr = isHeadshot ? 2 : 1;
		state.credits += cr;
		state.killDropCounter = (state.killDropCounter || 0) + 1;
		if (state.killDropCounter >= KILLS_PER_CASE_DROP) {
			state.killDropCounter = 0;
			awardRandomCase('ONLINE KILLSTREAK CASE DROP');
		} else {
			saveState();
		}
		return cr;
	}

	function isSkinOwned(weaponKey, skinId) {
		const wKey = (typeof window.canonicalWeaponKeyForSkins === 'function') ? window.canonicalWeaponKeyForSkins(weaponKey) : weaponKey;
		if (!skinId || skinId === 'default' || skinId === 'sbl_silver') return true;
		if (skinId === 'hackusation' && wKey !== 'karambit' && wKey !== 'bayonet') return true;
		return state.items.some((it) => it.weaponKey === wKey && it.skinId === skinId);
	}

	function getTrialSkinForWeapon(weaponKey) {
		const wKey = (typeof window.canonicalWeaponKeyForSkins === 'function') ? window.canonicalWeaponKeyForSkins(weaponKey) : weaponKey;
		const t = state.trialSkins && state.trialSkins[wKey];
		return (t && t.matchesRemaining > 0) ? t : null;
	}

	function isSkinOnTrial(weaponKey, skinId) {
		const t = getTrialSkinForWeapon(weaponKey);
		return Boolean(t && t.skinId === skinId);
	}

	function canEquipSkin(weaponKey, skinId) {
		return isSkinOwned(weaponKey, skinId) || isSkinOnTrial(weaponKey, skinId);
	}

	function grantTrialSkin(weaponKey, skinId, previousSkin) {
		const wKey = (typeof window.canonicalWeaponKeyForSkins === 'function') ? window.canonicalWeaponKeyForSkins(weaponKey) : weaponKey;
		if (!state.trialSkins || typeof state.trialSkins !== 'object') state.trialSkins = {};
		const prevSafe = (previousSkin && isSkinOwned(wKey, previousSkin)) ? previousSkin : 'default';
		state.trialSkins[wKey] = {
			skinId,
			previousSkin: prevSafe,
			matchesRemaining: 1,
			matchStarted: false,
			grantedAt: Date.now()
		};
		if (typeof loadouts !== 'undefined' && loadouts[wKey]) {
			loadouts[wKey].skin = skinId;
			if (typeof currentWeaponKey !== 'undefined' && currentWeaponKey === wKey) {
				currentLoadout = loadouts[wKey];
			}
		}
		saveState();
		if (typeof rebuildWeaponMesh === 'function') rebuildWeaponMesh();
		if (typeof updateLoadoutViewer === 'function') updateLoadoutViewer();
		if (typeof refreshPfLoadoutUI === 'function') refreshPfLoadoutUI();
		pushDropToast('1-MATCH SKIN TRIAL ACTIVATED', `${getWeaponDisplayName(wKey)} | ${getSkinDisplayName(skinId)} ENABLED FOR 1 MATCH`);
		return state.trialSkins[wKey];
	}

	function onMatchStart() {
		if (!state.trialSkins || typeof state.trialSkins !== 'object') return;
		let changed = false;
		Object.keys(state.trialSkins).forEach((wKey) => {
			const t = state.trialSkins[wKey];
			if (t && t.matchesRemaining > 0 && !t.matchStarted) {
				t.matchStarted = true;
				changed = true;
			}
		});
		if (changed) saveState();
	}

	function expireTrialSkins(onlyStarted = true) {
		if (!state.trialSkins || typeof state.trialSkins !== 'object') return;
		let changed = false;
		const expiredNames = [];
		Object.keys(state.trialSkins).forEach((wKey) => {
			const t = state.trialSkins[wKey];
			if (!t || (onlyStarted && !t.matchStarted)) return;
			t.matchesRemaining = (t.matchesRemaining || 1) - 1;
			changed = true;
			if (t.matchesRemaining <= 0) {
				const expiredSkinId = t.skinId;
				const revertTo = (t.previousSkin && isSkinOwned(wKey, t.previousSkin)) ? t.previousSkin : 'default';
				delete state.trialSkins[wKey];
				if (typeof loadouts !== 'undefined' && loadouts[wKey] && loadouts[wKey].skin === expiredSkinId) {
					loadouts[wKey].skin = revertTo;
					if (typeof saveActivePreset === 'function') saveActivePreset();
				}
				expiredNames.push(`${getWeaponDisplayName(wKey)} | ${getSkinDisplayName(expiredSkinId)}`);
			}
		});
		if (changed) {
			saveState();
			if (typeof rebuildWeaponMesh === 'function') rebuildWeaponMesh();
			if (typeof updateLoadoutViewer === 'function') updateLoadoutViewer();
			if (typeof refreshPfLoadoutUI === 'function') refreshPfLoadoutUI();
		}
		if (expiredNames.length) {
			pushDropToast('1-MATCH TRIAL ENDED', `REVERTED: ${expiredNames.join(', ')}`);
		}
	}

	const RARITY_ORDER_WEIGHT = { gold: 0, red: 1, pink: 2, purple: 3, blue: 4 };

	function getAllCatalogSkinsForWeapon(weaponKey) {
		const wKey = (typeof window.canonicalWeaponKeyForSkins === 'function') ? window.canonicalWeaponKeyForSkins(weaponKey) : weaponKey;
		const map = new Map();
		const unlocked = getUnlockedSkinsForWeapon(wKey);
		const unlockedMap = new Map(unlocked.map((it) => [it.skinId, it]));
		const trialObj = getTrialSkinForWeapon(wKey);

		ALL_CASES.forEach((c) => {
			['gold', 'red', 'pink', 'purple', 'blue'].forEach((tier) => {
				(c.items[tier] || []).forEach((entry) => {
					if (entry.weaponKey !== wKey) return;
					if (entry.skinId === 'hackusation' && wKey !== 'karambit' && wKey !== 'bayonet') return;
					const existing = map.get(entry.skinId);
					const unl = unlockedMap.get(entry.skinId);
					const isExclModel = Boolean(window.MODEL_SKIN_DEFS && window.MODEL_SKIN_DEFS[entry.skinId]);
					const isFeaturedExclusive = Boolean(c.isExclusiveSkinCase && (entry.skinId === c.featuredSkinId || isExclModel));
					const candidate = {
						skinId: entry.skinId,
						weaponKey: wKey,
						rarity: existing ? existing.rarity : tier,
						caseId: isFeaturedExclusive ? c.id : (existing ? existing.caseId : c.id),
						caseName: isFeaturedExclusive ? c.name : (existing ? existing.caseName : c.name),
						exclusive: Boolean(isFeaturedExclusive || isExclModel || (existing && existing.exclusive)),
						owned: isSkinOwned(wKey, entry.skinId),
						trialActive: Boolean(trialObj && trialObj.skinId === entry.skinId),
						wearName: unl ? unl.wearName : '',
						floatValue: unl ? unl.floatValue : undefined
					};
					if (!existing || isFeaturedExclusive) {
						map.set(entry.skinId, candidate);
					} else if (!existing.exclusive && !c.isExclusiveSkinCase) {
						const prevCase = getCaseById(existing.caseId);
						if (prevCase && prevCase.isExclusiveSkinCase) map.set(entry.skinId, candidate);
					}
				});
			});
		});

		const res = Array.from(map.values());
		res.sort((a, b) => {
			if (a.exclusive !== b.exclusive) return a.exclusive ? -1 : 1;
			const ra = RARITY_ORDER_WEIGHT[a.rarity] ?? 9;
			const rb = RARITY_ORDER_WEIGHT[b.rarity] ?? 9;
			if (ra !== rb) return ra - rb;
			return a.skinId.localeCompare(b.skinId);
		});
		return res;
	}

	function getAllWeaponsWithCatalogSkins() {
		const set = new Set();
		EXCLUSIVE_SKIN_CASES.forEach((c) => { if (c.featuredWeaponKey) set.add(c.featuredWeaponKey); });
		CASE_CATALOG.forEach((c) => {
			['blue', 'purple', 'pink', 'red', 'gold'].forEach((tier) => {
				(c.items[tier] || []).forEach((e) => {
					if (e && e.weaponKey) set.add(e.weaponKey);
				});
			});
		});
		return Array.from(set);
	}

	function onMatchEnd({ won = false, mode = 'TDM' } = {}) {
		expireTrialSkins(true);
		if (!won) return null;
		const bonusCr = (mode === 'BR') ? 50 : 25;
		state.credits += bonusCr;
		const c = awardRandomCase(`${mode} VICTORY REWARD · +${bonusCr} CR`);
		return c;
	}

	function getUnlockedSkinsForWeapon(weaponKey) {
		const wKey = (typeof window.canonicalWeaponKeyForSkins === 'function') ? window.canonicalWeaponKeyForSkins(weaponKey) : weaponKey;
		const seen = new Map();
		state.items.forEach((it) => {
			if (it.weaponKey !== wKey) return;
			const prev = seen.get(it.skinId);
			if (!prev || it.floatValue < prev.floatValue) seen.set(it.skinId, it);
		});
		return Array.from(seen.values());
	}

	function updateMenuBadges() {
		const crEl = document.getElementById('menu-credits-badge');
		const cntEl = document.getElementById('menu-cases-badge');
		const total = getTotalCaseCount();
		if (crEl) crEl.textContent = `${state.credits.toLocaleString()} CR`;
		if (cntEl) cntEl.textContent = `${total} ${total === 1 ? 'CASE' : 'CASES'}`;
	}

	function openCasesModal(tab = 'inventory') {
		ensureDOM();
		const rot = getDailyRotationState();
		if (tab && tab.startsWith('skin_case:')) {
			const reqId = tab.slice('skin_case:'.length);
			if (reqId !== rot.activeCase.id) {
				tab = 'skin_case:' + rot.activeCase.id;
			}
		}
		activeTab = tab;
		const modal = document.getElementById('case-modal');
		modal.classList.remove('hidden');
		renderMainBody();
		startRotationTicker();
	}

	function closeCasesModal() {
		stopRotationTicker();
		stopStageLoop();
		const stage = document.getElementById('cs2-open-stage');
		const rev = document.getElementById('cs2-reveal-stage');
		if (stage) stage.classList.add('hidden');
		if (rev) rev.classList.add('hidden');
		const modal = document.getElementById('case-modal');
		if (modal) {
			modal.classList.add('hidden');
			applyCasesModalTheme(null);
		}
		if (typeof window !== 'undefined' && window.UIStore && typeof window.UIStore.getState === 'function') {
			const st = window.UIStore.getState();
			if (st.screen === 'shop' || st.screen === 'cases') {
				const loEl = document.getElementById('loadout-screen');
				const loOpen = Boolean(loEl && !loEl.classList.contains('hidden'));
				const target = (loOpen || st.prevScreen === 'loadout') ? 'loadout' : 'menu';
				window.UIStore.setScreen(target);
			}
		}
	}

	function initBindings() {
		updateMenuBadges();
		const btnMenu = document.getElementById('btn-cases');
		if (btnMenu) btnMenu.addEventListener('click', () => openCasesModal('inventory'));
		const btnLoadout = document.getElementById('btn-loadout-cases');
		if (btnLoadout) btnLoadout.addEventListener('click', () => openCasesModal('inventory'));
	}

	if (document.readyState === 'loading') {
		document.addEventListener('DOMContentLoaded', initBindings);
	} else {
		initBindings();
	}

	window.CaseSystem = {
		CASE_CATALOG,
		EXCLUSIVE_SKIN_CASES,
		ALL_CASES,
		RARITY_INFO,
		SKIN_THEME_CONFIG,
		getSkinTheme,
		hasCustomSkinBackground,
		getCaseById,
		getDailyRotationState,
		getDailyExclusiveCase: (dateOverride) => getDailyRotationState(dateOverride).activeCase,
		isExclusiveCrateAvailableToday,
		getAvailableCases,
		formatRotationCountdown,
		setDebugRotationDayOffset: (days) => {
			debugRotationDayOffset = Number(days) || 0;
			const modal = document.getElementById('case-modal');
			if (modal && !modal.classList.contains('hidden')) renderMainBody();
		},
		openModal: openCasesModal,
		closeModal: closeCasesModal,
		openContainer: openContainerStage,
		buyCase,
		equipItem: equipInventoryItem,
		sellItem: sellInventoryItem,
		onKill,
		onMatchStart,
		onMatchEnd,
		expireTrialSkins,
		awardRandomCase,
		setCredits,
		addCredits,
		grantCase,
		grantSkin,
		getCredits: () => state.credits,
		getUnlockedSkinsForWeapon,
		getAllCatalogSkinsForWeapon,
		getAllWeaponsWithCatalogSkins,
		isSkinOwned,
		isSkinOnTrial,
		getTrialSkinForWeapon,
		canEquipSkin,
		grantTrialSkin,
		invalidateThumb,
		getState: () => state
	};
})();
