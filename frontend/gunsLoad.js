/*
gunsLoad.js
External GLB model loading for M4A1, AWP, MP5, SVD Dragunov, TOZ-34, Benelli M4, G17 Gen 5 MOS, M249 SAW, and IMI Uzi,
reload animations, and user-imported Blender GLB/GLTF model controls.
*/
var MaterialResistance = (typeof window !== 'undefined' && window.MaterialResistance) ? window.MaterialResistance : Object.freeze({
    WOOD: 1.0,
    CONCRETE: 2.5,
    METAL: 3.0,
    GLASS: 0.2,
    DIRT: 1.2,
    DEFAULT: 1.0
});
if (typeof window !== 'undefined') window.MaterialResistance = MaterialResistance;

let customGunMesh = null;
const gltfLoader = new THREE.GLTFLoader();

/* ======================================================================
WEAPON MODEL URLS & CONFIGURATIONS
====================================================================== */
const M4A1_MODEL_URL = 'models/guns/m4a1.glb';
const AWP_MODEL_URL = 'models/guns/AWP.glb';
const MP5_MODEL_URL = 'models/guns/mp5.glb';
const MP5K_MODEL_URL = 'models/guns/mp5k.glb';
const SVD_MODEL_URL = 'models/guns/svd.glb';
const TOZ34_MODEL_URL = 'models/guns/toz34.glb';
const BENELLIM4_MODEL_URL = 'models/guns/benellim4.glb';
const G17_MODEL_URL = 'models/guns/g17.glb';
const M249_MODEL_URL = 'models/guns/m249.glb';
const UZI_MODEL_URL = 'models/guns/uzi.glb';
const REVOLVER_MODEL_URL = 'models/guns/revolver.glb';
const SCARL_MODEL_URL = 'models/guns/scar-l.glb';
const SCARH_MODEL_URL = 'models/guns/scar-h.glb';
const AKM_MODEL_URL = 'models/guns/akm.glb?v=2';
const FAMAS_MODEL_URL = 'models/guns/famas.glb';
const AUG_MODEL_URL = 'models/guns/aug.glb';
const FIVESEVEN_MODEL_URL = 'models/guns/fiveseven.glb';
const M9_MODEL_URL = 'models/guns/m9.glb';
const MP5SD_MODEL_URL = 'models/guns/mp5sd.glb';
const P90_MODEL_URL = 'models/guns/p90.glb';
const SKORPION_MODEL_URL = 'models/guns/skorpion.glb';
const TEC9_MODEL_URL = 'models/guns/tec9.glb';
const UMP45_MODEL_URL = 'models/guns/ump45.glb';
const BARRETT_MODEL_URL = 'models/guns/barrett.glb?v=2';
const DEAGLE_MODEL_URL = 'models/guns/deagle.glb';
const M1911_MODEL_URL = 'models/guns/m1911.glb';
const SPAS12_MODEL_URL = 'models/guns/spas12.glb';
const BAR_MODEL_URL = 'models/guns/bar_m1918.glb';
const THOMPSON_MODEL_URL = 'models/guns/thompson.glb';
const G3_MODEL_URL = 'models/guns/g3.glb';
const M16_MODEL_URL = 'models/guns/m16.glb';
const MOSIN_MODEL_URL = 'models/guns/mosin_nagant.glb';
const G36_MODEL_URL = 'models/guns/g36.glb';
const RPD_MODEL_URL = 'models/guns/rpd.glb';
const MK14_MODEL_URL = 'models/guns/mk14.glb';
const PKM_MODEL_URL = 'models/guns/pkm.glb';
const LYNX_MODEL_URL = 'models/guns/lynx.glb';
const MCX_MODEL_URL = 'models/guns/mcx.glb';
const MARLIN1895_MODEL_URL = 'models/guns/marlin_1895_GBL.glb';
const MARLIN1895_SBL_MODEL_URL = 'models/guns/marlin_1895_SBL.glb';
const AA12_MODEL_URL = 'models/guns/aa-12.glb';
const ACE32_MODEL_URL = 'models/guns/ace_32.glb';
const AK109_MODEL_URL = 'models/guns/ak-109.glb';
const M200_MODEL_URL = 'models/guns/cheytac_m200.glb?v=2';
const DP28_MODEL_URL = 'models/guns/dp28.glb';
const G36C_MODEL_URL = 'models/guns/g36c.glb';
const GROZA1_MODEL_URL = 'models/guns/groza-1.glb';
const GROZA4_MODEL_URL = 'models/guns/groza_4.glb';
const HCAR_MODEL_URL = 'models/guns/hcar.glb';
const HK33_MODEL_URL = 'models/guns/hk33.glb';
const HONEYBADGER_MODEL_URL = 'models/guns/honey_badger.glb';
const M14_MODEL_URL = 'models/guns/m14.glb';
const M60_MODEL_URL = 'models/guns/m60.glb';
const MK47_MODEL_URL = 'models/guns/mk47_mutant.glb';
const SL8_MODEL_URL = 'models/guns/sl8.glb';
const TRG42_MODEL_URL = 'models/guns/trg-42.glb';
const DSR1_MODEL_URL = 'models/guns/dsr1.glb';
const VECTOR_MODEL_URL = 'models/guns/vector.glb';
const FNFAL_MODEL_URL = 'models/guns/fn_fal.glb';
const L34A1_MODEL_URL = 'models/guns/l34a1.glb';
const ASVAL_MODEL_URL = 'models/guns/asval.glb';
const VSS_MODEL_URL = 'models/guns/vss.glb';
const SR3M_MODEL_URL = 'models/guns/sr3m.glb';
const BERYL_MODEL_URL = 'models/guns/beryl-m762.glb';
const AN94_MODEL_URL = 'models/guns/an94.glb';
const RPG_MODEL_URL = 'models/utilities/rpg.glb';
const BAYONET_MODEL_URL = 'models/melee/m9_bayonet.glb';
const KARAMBIT_MODEL_URL = 'models/melee/karambit_ruby.glb';

const M4A1_MODEL_SCALE = 0.14;
const AWP_MODEL_SCALE = 1.2897;
const MP5_MODEL_SCALE = 0.095;
const MP5K_MODEL_SCALE = 0.14;
const SVD_MODEL_SCALE = 0.0028;
const TOZ34_MODEL_SCALE = 0.062;
const BENELLIM4_MODEL_SCALE = 0.11;
const G17_MODEL_SCALE = 0.105;
const M249_MODEL_SCALE = 1.38; // scaled up (~15% bigger)
const UZI_MODEL_SCALE = 0.49;
const REVOLVER_MODEL_SCALE = 0.675;
const SCARL_MODEL_SCALE = 0.0009;
const SCARH_MODEL_SCALE = 0.0009;
const AKM_MODEL_SCALE = 0.185;
const FAMAS_MODEL_SCALE = 0.0009;
const AUG_MODEL_SCALE = 0.80;
const FIVESEVEN_MODEL_SCALE = 0.00068; // reduced (authentic ~20.9cm proportion)
const M9_MODEL_SCALE = 0.0182;
const MP5SD_MODEL_SCALE = 0.00068; // resized up to match MP5 receiver/handguard proportions
const P90_MODEL_SCALE = 0.08;
const SKORPION_MODEL_SCALE = 0.625;
const TEC9_MODEL_SCALE = 0.00036; // reduced (~31% smaller, realistic compact ~42cm)
const UMP45_MODEL_SCALE = 0.00020;
const BARRETT_MODEL_SCALE = 0.87; // authentic ~1.45m M82A1
const DEAGLE_MODEL_SCALE = 0.0925;
const M1911_MODEL_SCALE = 0.095;
const SPAS12_MODEL_SCALE = 0.72;
const BAR_MODEL_SCALE = 0.00112;
const THOMPSON_MODEL_SCALE = 0.098;
const G3_MODEL_SCALE = 0.90;
const M16_MODEL_SCALE = 0.0096;
const MOSIN_MODEL_SCALE = 3.1;
const G36_MODEL_SCALE = 0.064;
const RPD_MODEL_SCALE = 0.00118;
const MK14_MODEL_SCALE = 4.3;
const PKM_MODEL_SCALE = 0.00115;
const LYNX_MODEL_SCALE = 0.095;
const MCX_MODEL_SCALE = 0.088;
const MARLIN1895_MODEL_SCALE = 0.084;
const AA12_MODEL_SCALE = 0.0097;
const ACE32_MODEL_SCALE = 0.00086;
const AK109_MODEL_SCALE = 0.083;
const M200_MODEL_SCALE = 0.131;
const DP28_MODEL_SCALE = 0.00114;
const G36C_MODEL_SCALE = 0.00110;
const GROZA1_MODEL_SCALE = 0.00115;
const GROZA4_MODEL_SCALE = 0.00094;
const HCAR_MODEL_SCALE = 0.00122;
const HK33_MODEL_SCALE = 0.00094;
const HONEYBADGER_MODEL_SCALE = 0.068;
const M14_MODEL_SCALE = 0.1055;
const M60_MODEL_SCALE = 0.00107;
const MK47_MODEL_SCALE = 0.78;
const SL8_MODEL_SCALE = 0.00070;
const TRG42_MODEL_SCALE = 0.00245;
const DSR1_MODEL_SCALE = 0.00116;
const VECTOR_MODEL_SCALE = 0.0195;
const FNFAL_MODEL_SCALE = 0.0076;
const L34A1_MODEL_SCALE = 0.00148;
const ASVAL_MODEL_SCALE = 0.0056;
const VSS_MODEL_SCALE = 0.00565;
const SR3M_MODEL_SCALE = 0.0057;
const BERYL_MODEL_SCALE = 0.00093;
const AN94_MODEL_SCALE = 0.0094;
const RPG_MODEL_SCALE = 0.022;

const M4A1_RELOAD_SPEED = 1.0;
const AWP_RELOAD_SPEED = 1.0;
const MOSIN_RELOAD_SPEED = 0.72;
const MP5_RELOAD_SPEED = 1.0;
const MP5K_RELOAD_SPEED = 1.0;
const SCARL_RELOAD_SPEED = 1.0;
const SCARH_RELOAD_SPEED = 1.0;
const AKM_RELOAD_SPEED = 1.0;
const FAMAS_RELOAD_SPEED = 1.0;
const AUG_RELOAD_SPEED = 1.0;
const FIVESEVEN_RELOAD_SPEED = 1.0;
const M9_RELOAD_SPEED = 1.0;
const MP5SD_RELOAD_SPEED = 1.0;
const P90_RELOAD_SPEED = 1.0;
const SKORPION_RELOAD_SPEED = 1.0;
const TEC9_RELOAD_SPEED = 1.0;
const UMP45_RELOAD_SPEED = 1.0;
const BARRETT_RELOAD_SPEED = 1.0;
const DEAGLE_RELOAD_SPEED = 1.0;
const RPG_RELOAD_SPEED = 1.0;

const M4A1_IRON_AIM_Y = 0.094;
const AWP_IRON_AIM_Y = 0.109;
const MP5_IRON_AIM_Y = 0.108;
const MP5K_IRON_AIM_Y = 0.104;
const SVD_IRON_AIM_Y = 0.105;
const SVD_PSO1_AIM_Y = 0.1304;
const TOZ34_IRON_AIM_Y = 0.092;
const BENELLIM4_IRON_AIM_Y = 0.0935;
const G17_IRON_AIM_Y = 0.0405;
const M249_IRON_AIM_Y = 0.0535;
const UZI_IRON_AIM_Y = 0.045;
const REVOLVER_IRON_AIM_Y = 0.0410;
const SCARL_IRON_AIM_Y = 0.107;
const SCARH_IRON_AIM_Y = 0.1075;
const AKM_IRON_AIM_Y = 0.1065;
const FAMAS_IRON_AIM_Y = 0.116;
const AUG_IRON_AIM_Y = 0.096;
const FIVESEVEN_IRON_AIM_Y = 0.0315;
const M9_IRON_AIM_Y = 0.0395;
const MP5SD_IRON_AIM_Y = 0.1075;
const P90_IRON_AIM_Y = 0.1165;
const SKORPION_IRON_AIM_Y = 0.043;
const TEC9_IRON_AIM_Y = 0.0324;
const UMP45_IRON_AIM_Y = 0.1120;
const BARRETT_IRON_AIM_Y = 0.0917;
const DEAGLE_IRON_AIM_Y = 0.0425;
const M1911_IRON_AIM_Y = 0.0422;
const SPAS12_IRON_AIM_Y = 0.0985;
const BAR_IRON_AIM_Y = 0.1005;
const THOMPSON_IRON_AIM_Y = 0.1095;
const G3_IRON_AIM_Y = 0.1085;
const M16_IRON_AIM_Y = 0.1155;
const MOSIN_IRON_AIM_Y = 0.0985;
const G36_IRON_AIM_Y = 0.118;
const RPD_IRON_AIM_Y = 0.1175;
const MK14_IRON_AIM_Y = 0.1090;
const PKM_IRON_AIM_Y = 0.1135;
const LYNX_IRON_AIM_Y = 0.124;
const MCX_IRON_AIM_Y = 0.1375;
const MARLIN1895_IRON_AIM_Y = 0.0805;
const AA12_IRON_AIM_Y = 0.1115;
const ACE32_IRON_AIM_Y = 0.1128;
const AK109_IRON_AIM_Y = 0.1108;
const M200_IRON_AIM_Y = 0.0835;
const DP28_IRON_AIM_Y = 0.1190;
const G36C_IRON_AIM_Y = 0.1172;
const GROZA1_IRON_AIM_Y = 0.1260;
const GROZA4_IRON_AIM_Y = 0.1230;
const HCAR_IRON_AIM_Y = 0.1105;
const HK33_IRON_AIM_Y = 0.1105;
const HONEYBADGER_IRON_AIM_Y = 0.1140;
const M14_IRON_AIM_Y = 0.1032;
const M60_IRON_AIM_Y = 0.1215;
const MK47_IRON_AIM_Y = 0.1415;
const SL8_IRON_AIM_Y = 0.1152;
const TRG42_IRON_AIM_Y = 0.1405;
const DSR1_IRON_AIM_Y = 0.1415;
const VECTOR_IRON_AIM_Y = 0.1422;
const FNFAL_IRON_AIM_Y = 0.1155;
const L34A1_IRON_AIM_Y = 0.1058;
const ASVAL_IRON_AIM_Y = 0.1160;
const VSS_IRON_AIM_Y = 0.1165;
const VSS_PSO1_AIM_Y = 0.1400;
const SR3M_IRON_AIM_Y = 0.1160;
const BERYL_IRON_AIM_Y = 0.1122;
const AN94_IRON_AIM_Y = 0.1012;
const RPG_IRON_AIM_Y = 0.106;

// ADS positioning (X: + moves gun right, Z: more positive = closer to camera POV)
// Excluded from Z shift & viewmodel ADS zoom: m4a1, mp5k, and snipers (AWP, barrett, svd)
const M4A1_ADS_X = 0, M4A1_ADS_Z = -0.16;
const AWP_ADS_X = 0.014, AWP_ADS_Z = -0.05;
const MP5_ADS_X = -0.0045, MP5_ADS_Z = -0.03;
const MP5K_ADS_X = -0.01, MP5K_ADS_Z = 0;
const SVD_ADS_X = 0.0161, SVD_ADS_Z = -0.04;
const SVD_PSO1_ADS_X = 0.0197, SVD_PSO1_ADS_Z = -0.04;
const TOZ34_ADS_X = 0, TOZ34_ADS_Z = -0.05;
const BENELLIM4_ADS_X = 0.0066, BENELLIM4_ADS_Z = -0.04;
const SPAS12_ADS_X = 0.0044, SPAS12_ADS_Z = 0.07;
const G17_ADS_X = 0, G17_ADS_Z = -0.17;
const M249_ADS_X = 0.0141, M249_ADS_Z = -0.05;
const BAR_ADS_X = 0.0240, BAR_ADS_Z = -0.10;
const UZI_ADS_X = 0, UZI_ADS_Z = -0.16;
const REVOLVER_ADS_X = 0, REVOLVER_ADS_Z = -0.05;
const SCARL_ADS_X = -0.0074, SCARL_ADS_Z = -0.02;
const SCARH_ADS_X = 0.0004, SCARH_ADS_Z = -0.08;
const AKM_ADS_X = 0.0101, AKM_ADS_Z = 0.10;
const FAMAS_ADS_X = 0, FAMAS_ADS_Z = -0.05;
const AUG_ADS_X = 0, AUG_ADS_Z = -0.02;
const FIVESEVEN_ADS_X = 0.0002, FIVESEVEN_ADS_Z = -0.11;
const M9_ADS_X = 0, M9_ADS_Z = -0.05;
const MP5SD_ADS_X = -0.0014, MP5SD_ADS_Z = -0.11;
const P90_ADS_X = 0, P90_ADS_Z = -0.05;
const SKORPION_ADS_X = 0, SKORPION_ADS_Z = -0.05;
const TEC9_ADS_X = -0.0062, TEC9_ADS_Z = -0.15;
const UMP45_ADS_X = -0.0057, UMP45_ADS_Z = -0.05;
const BARRETT_ADS_X = 0, BARRETT_ADS_Z = 0.02;
const DEAGLE_ADS_X = 0, DEAGLE_ADS_Z = -0.13;
const M1911_ADS_X = 0, M1911_ADS_Z = -0.13;
const THOMPSON_ADS_X = -0.0009, THOMPSON_ADS_Z = -0.04;
const G3_ADS_X = -0.0007, G3_ADS_Z = -0.04;
const M16_ADS_X = 0, M16_ADS_Z = -0.04;
const MOSIN_ADS_X = 0.0112, MOSIN_ADS_Z = 0.20;
const G36_ADS_X = 0.0027, G36_ADS_Z = -0.04;
const RPD_ADS_X = -0.0134, RPD_ADS_Z = -0.04;
const MK14_ADS_X = 0.0097, MK14_ADS_Z = -0.04;
const PKM_ADS_X = -0.0065, PKM_ADS_Z = -0.04;
const LYNX_ADS_X = 0.0027, LYNX_ADS_Z = 0.12;
const MCX_ADS_X = 0, MCX_ADS_Z = 0.05;
const MARLIN1895_ADS_X = 0, MARLIN1895_ADS_Z = 0.14;
const AA12_ADS_X = 0, AA12_ADS_Z = 0.04;
const ACE32_ADS_X = 0, ACE32_ADS_Z = 0.02;
const AK109_ADS_X = 0, AK109_ADS_Z = 0.04;
const M200_ADS_X = 0, M200_ADS_Z = 0.06;
const DP28_ADS_X = 0, DP28_ADS_Z = -0.04;
const G36C_ADS_X = 0, G36C_ADS_Z = -0.02;
const GROZA1_ADS_X = 0, GROZA1_ADS_Z = -0.04;
const GROZA4_ADS_X = 0, GROZA4_ADS_Z = -0.09;
const HCAR_ADS_X = 0, HCAR_ADS_Z = -0.04;
const HK33_ADS_X = 0, HK33_ADS_Z = 0.04;
const HONEYBADGER_ADS_X = 0, HONEYBADGER_ADS_Z = 0.04;
const M14_ADS_X = 0, M14_ADS_Z = 0.04;
const M60_ADS_X = 0, M60_ADS_Z = 0.02;
const MK47_ADS_X = 0, MK47_ADS_Z = 0.04;
const SL8_ADS_X = 0, SL8_ADS_Z = 0.02;
const TRG42_ADS_X = 0, TRG42_ADS_Z = 0.02;
const DSR1_ADS_X = 0, DSR1_ADS_Z = -0.10;
const VECTOR_ADS_X = 0, VECTOR_ADS_Z = 0.02;
const FNFAL_ADS_X = 0, FNFAL_ADS_Z = 0.04;
const L34A1_ADS_X = 0, L34A1_ADS_Z = 0.02;
const ASVAL_ADS_X = 0, ASVAL_ADS_Z = 0.04;
const VSS_ADS_X = 0, VSS_ADS_Z = 0.04;
const VSS_PSO1_ADS_X = 0.0020, VSS_PSO1_ADS_Z = 0.04;
const SR3M_ADS_X = 0, SR3M_ADS_Z = 0.04;
const BERYL_ADS_X = 0, BERYL_ADS_Z = 0.04;
const AN94_ADS_X = 0, AN94_ADS_Z = 0.04;
const RPG_ADS_X = 0, RPG_ADS_Z = -0.06;

const ADS_MOVE_MULT = 0.5;
const ADS_SWAY_MULT = 0.25;

const M4A1_ORIGIN = new THREE.Vector3(-0.9, 0.22, 0);
const AWP_ORIGIN = new THREE.Vector3(0.0202, 0.0615, 0.0007);
const MP5K_ORIGIN = new THREE.Vector3(-0.9, 0.22, 0);
const ZERO_ORIGIN = new THREE.Vector3(0, 0, 0);
const MP5_ORIGIN = ZERO_ORIGIN;

// Parsed GLB templates and animation clips
let m4a1Template = null, m4a1Clips = [];
let AWPTemplate = null, AWPClips = [];
let mp5Template = null, mp5Clips = [];
let mp5kTemplate = null, mp5kClips = [];
let svdTemplate = null, svdClips = [];
let toz34Template = null, toz34Clips = [];
let benellim4Template = null, benellim4Clips = [];
let g17Template = null, g17Clips = [];
let m249Template = null, m249Clips = [];
let uziTemplate = null, uziClips = [];
let revolverTemplate = null, revolverClips = [];
let scarlTemplate = null, scarlClips = [];
let scarhTemplate = null, scarhClips = [];
let akmTemplate = null, akmClips = [];
let famasTemplate = null, famasClips = [];
let augTemplate = null, augClips = [];
let fivesevenTemplate = null, fivesevenClips = [];
let m9Template = null, m9Clips = [];
let mp5sdTemplate = null, mp5sdClips = [];
let p90Template = null, p90Clips = [];
let skorpionTemplate = null, skorpionClips = [];
let tec9Template = null, tec9Clips = [];
let ump45Template = null, ump45Clips = [];
let barrettTemplate = null, barrettClips = [];
let deagleTemplate = null, deagleClips = [];
let m1911Template = null, m1911Clips = [];
let spas12Template = null, spas12Clips = [];
let barTemplate = null, barClips = [];
let thompsonTemplate = null, thompsonClips = [];
let g3Template = null, g3Clips = [];
let m16Template = null, m16Clips = [];
let mosinTemplate = null, mosinClips = [];
let g36Template = null, g36Clips = [];
let rpdTemplate = null, rpdClips = [];
let mk14Template = null, mk14Clips = [];
let pkmTemplate = null, pkmClips = [];
let lynxTemplate = null, lynxClips = [];
let mcxTemplate = null, mcxClips = [];
let marlin1895Template = null, marlin1895Clips = [];
let marlin1895SblTemplate = null, marlin1895SblClips = [];
let aa12Template = null, aa12Clips = [];
let ace32Template = null, ace32Clips = [];
let ak109Template = null, ak109Clips = [];
let m200Template = null, m200Clips = [];
let dp28Template = null, dp28Clips = [];
let g36cTemplate = null, g36cClips = [];
let groza1Template = null, groza1Clips = [];
let groza4Template = null, groza4Clips = [];
let hcarTemplate = null, hcarClips = [];
let hk33Template = null, hk33Clips = [];
let honeybadgerTemplate = null, honeybadgerClips = [];
let m14Template = null, m14Clips = [];
let m60Template = null, m60Clips = [];
let mk47Template = null, mk47Clips = [];
let sl8Template = null, sl8Clips = [];
let trg42Template = null, trg42Clips = [];
let dsr1Template = null, dsr1Clips = [];
let vectorTemplate = null, vectorClips = [];
let fnfalTemplate = null, fnfalClips = [];
let l34a1Template = null, l34a1Clips = [];
let asvalTemplate = null, asvalClips = [];
let vssTemplate = null, vssClips = [];
let sr3mTemplate = null, sr3mClips = [];
let berylTemplate = null, berylClips = [];
let an94Template = null, an94Clips = [];
let rpgTemplate = null, rpgClips = [];
let bayonetTemplate = null;
let karambitTemplate = null;
let scopeTemplates = {};
let weaponAnim = null;
const weaponSkinVariants = {};
const weaponSkinMaterialBank = {};
let _hackusationMat = null;
let _hackusationSkinnedMat = null;

/* Exclusive 3D model replacement skins (models/gun_skins/*.glb) */
const MODEL_SKIN_DEFS = {
	'8bit_beryl': {
		id: '8bit_beryl',
		weaponKey: 'beryl',
		name: '8-BIT',
		tabLabel: '8-BIT BERYL',
		caseId: 'case_8bit_beryl',
		rarity: 'gold',
		url: 'models/gun_skins/8bit_beryl.glb',
		scale: 1.14,
		rotY: Math.PI / 2,
		rotX: 0,
		parts: {
			emptyMag: [],
			fullMag: ['gun_26'],
			bolt: [],
			sights: [],
			scope: [],
			scopeShowOn: 'sniper',
			hidden: [],
			magOutAt: 0.65,
			magInAt: 1.65,
			reloadSpeed: 1.0,
			rotY: Math.PI / 2
		},
		align: { front: -0.94, top: 0.112, dx: 0, dy: 0, dz: 0 },
		skipInAlign: []
	},
	glitchpop_beryl: {
		id: 'glitchpop_beryl',
		weaponKey: 'beryl',
		name: 'GLITCHPOP',
		tabLabel: 'GLITCHPOP BERYL',
		caseId: 'case_glitchpop_beryl',
		rarity: 'gold',
		url: 'models/gun_skins/glitchpop_beryl.glb',
		scale: 1.14,
		rotY: Math.PI / 2,
		rotX: 0,
		parts: {
			emptyMag: [],
			fullMag: ['gun_05'],
			bolt: ['bolt'],
			sights: [],
			scope: [],
			scopeShowOn: 'sniper',
			hidden: [],
			magOutAt: 0.65,
			magInAt: 1.65,
			reloadSpeed: 1.0,
			rotY: Math.PI / 2
		},
		align: { front: -0.94, top: 0.112, dx: 0, dy: 0, dz: 0 },
		skipInAlign: []
	},
	futuristic_ace32: {
		id: 'futuristic_ace32',
		weaponKey: 'ace32',
		name: 'FUTURISTIC',
		tabLabel: 'FUTURISTIC ACE-32',
		caseId: 'case_futuristic_ace32',
		rarity: 'gold',
		url: 'models/gun_skins/futuristic_ace32.glb',
		scale: 1.28,
		rotY: Math.PI / 2,
		rotX: -0.0775,
		parts: {
			emptyMag: [],
			fullMag: ['magazine'],
			bolt: ['bolt_carrier'],
			sights: [],
			scope: ['optic'],
			scopeShowOn: 'iron',
			hidden: [],
			magOutAt: 0.55,
			magInAt: 1.50,
			reloadSpeed: 1.0,
			rotY: Math.PI / 2,
			rotX: -0.0775
		},
		align: { front: -0.82, top: 0.115, dx: 0, dy: 0, dz: 0 },
		skipInAlign: ['optic']
	},
	godzilla_awp: {
		id: 'godzilla_awp',
		weaponKey: 'AWP',
		name: 'GODZILLA',
		tabLabel: 'GODZILLA AWP',
		caseId: 'case_godzilla_awp',
		rarity: 'gold',
		url: 'models/gun_skins/godzilla_awp.glb',
		scale: 1.24,
		rotY: Math.PI / 2,
		rotX: 0,
		parts: {
			emptyMag: [],
			fullMag: ['gun_08'],
			bolt: [],
			sights: [],
			scope: [],
			scopeShowOn: 'sniper',
			hidden: [],
			magOutAt: 0.65,
			magInAt: 1.65,
			reloadSpeed: 1.0,
			rotY: Math.PI / 2
		},
		align: { front: -1.10, top: 0.105, dx: 0, dy: 0, dz: 0 },
		skipInAlign: []
	},
	halloweenie_akm: {
		id: 'halloweenie_akm',
		weaponKey: 'akm',
		name: 'HALLOWEENIE',
		tabLabel: 'HALLOWEENIE AKM',
		caseId: 'case_halloweenie_akm',
		rarity: 'gold',
		url: 'models/gun_skins/halloweenie_akm.glb',
		scale: 1.02,
		rotY: Math.PI / 2,
		rotX: 0,
		parts: {
			emptyMag: [],
			fullMag: ['gun_02'],
			bolt: ['bolt'],
			sights: [],
			scope: [],
			scopeShowOn: 'sniper',
			hidden: [],
			magOutAt: 0.65,
			magInAt: 1.65,
			reloadSpeed: 1.0,
			rotY: Math.PI / 2
		},
		align: { front: -0.78, top: 0.105, dx: 0, dy: 0, dz: 0 },
		skipInAlign: []
	},
	jester_scarl: {
		id: 'jester_scarl',
		weaponKey: 'scarl',
		name: 'JESTER',
		tabLabel: 'JESTER SCAR-L',
		caseId: 'case_jester_scarl',
		rarity: 'gold',
		url: 'models/gun_skins/jester_scarl.glb',
		scale: 1.11,
		rotY: Math.PI / 2,
		rotX: 0,
		parts: {
			emptyMag: [],
			fullMag: ['gun_23'],
			bolt: [],
			sights: [],
			scope: [],
			scopeShowOn: 'sniper',
			hidden: [],
			magOutAt: 0.55,
			magInAt: 1.35,
			reloadSpeed: 1.0,
			rotY: Math.PI / 2
		},
		align: { front: -0.72, top: 0.110, dx: 0, dy: 0, dz: 0 },
		skipInAlign: []
	},
	spooky_cosmic_scarl: {
		id: 'spooky_cosmic_scarl',
		weaponKey: 'scarl',
		name: 'SPOOKY COSMIC',
		tabLabel: 'SPOOKY COSMIC SCAR-L',
		caseId: 'case_spooky_cosmic_scarl',
		rarity: 'gold',
		url: 'models/gun_skins/spooky_cosmic_scarl.glb',
		scale: 1.11,
		rotY: Math.PI / 2,
		rotX: 0,
		parts: {
			emptyMag: [],
			fullMag: ['gun_25'],
			bolt: [],
			sights: [],
			scope: [],
			scopeShowOn: 'sniper',
			hidden: [],
			magOutAt: 0.55,
			magInAt: 1.35,
			reloadSpeed: 1.0,
			rotY: Math.PI / 2
		},
		align: { front: -0.72, top: 0.110, dx: 0, dy: 0, dz: 0 },
		skipInAlign: []
	},
	techbeam_barrett: {
		id: 'techbeam_barrett',
		weaponKey: 'barrett',
		name: 'TECHBEAM',
		tabLabel: 'TECHBEAM BARRETT',
		caseId: 'case_techbeam_barrett',
		rarity: 'gold',
		url: 'models/gun_skins/techbeam_barrett.glb',
		scale: 0.1305,
		rotY: -Math.PI / 2,
		rotX: 0,
		parts: {
			emptyMag: [],
			fullMag: ['AM-2_Mag'],
			bolt: ['AM-2_Bolt'],
			sights: [],
			scope: ['AM-2__Scope', 'AM-2_Scope-Lid'],
			scopeShowOn: 'sniper',
			hidden: ['AM-2_Cartridge_Empty'],
			magOutAt: 0.85,
			magInAt: 1.85,
			reloadSpeed: 1.0,
			rotY: -Math.PI / 2
		},
		align: { front: -1.25, top: 0.120, dx: 0, dy: 0, dz: 0 },
		adsY: 0.120,
		skipInAlign: ['AM-2__Scope', 'AM-2_Scope-Lid']
	}
};
const MODEL_SKIN_ORDER = [
	'8bit_beryl',
	'glitchpop_beryl',
	'futuristic_ace32',
	'godzilla_awp',
	'halloweenie_akm',
	'jester_scarl',
	'spooky_cosmic_scarl',
	'techbeam_barrett'
];
const modelSkinTemplates = {};
const modelSkinClips = {};
const modelSkinLoading = {};

function canonicalWeaponKeyForSkins(gunType) {
	if (!gunType) return gunType;
	const lower = String(gunType).toLowerCase().trim();
	if (lower === 'awp') return 'AWP';
	if (lower === 'beryl-m762' || lower === 'beryl_m762' || lower === 'm762') return 'beryl';
	if (lower === 'ace_32') return 'ace32';
	if (lower === 'scar-h') return 'scarh';
	if (lower === 'scar-l') return 'scarl';
	if (lower === 'five-seven') return 'fiveseven';
	if (lower === 'tec-9') return 'tec9';
	if (lower === 'ak47') return 'akm';
	if (lower === 'beretta') return 'm9';
	if (lower === 'magnum') return 'revolver';
	return gunType;
}

const CUSTOM_SKIN_FINISHES = {
	safari_mesh:       { id: 'safari_mesh',       name: 'Safari Mesh',       rarity: 'blue',   style: 'Spray-Paint',      colors: ['#9c8f73', '#716750', '#b8ab8e'], metalness: 0.12, roughness: 0.72, pattern: 'mesh' },
	urban_ddpat:       { id: 'urban_ddpat',       name: 'Urban DDPAT',       rarity: 'blue',   style: 'Hydrographic',     colors: ['#6b7280', '#374151', '#d1d5db'], metalness: 0.18, roughness: 0.62, pattern: 'ddpat' },
	cobalt_quartz:     { id: 'cobalt_quartz',     name: 'Cobalt Quartz',     rarity: 'blue',   style: 'Anodized',         colors: ['#1d4ed8', '#1e3a8a', '#60a5fa'], metalness: 0.68, roughness: 0.30, pattern: 'shards' },
	sand_storm:        { id: 'sand_storm',        name: 'Sandstorm',         rarity: 'blue',   style: 'Custom Paint',     colors: ['#a16207', '#78350f', '#fbbf24'], metalness: 0.25, roughness: 0.52, pattern: 'stripes' },

	emerald_pinstripe: { id: 'emerald_pinstripe', name: 'Emerald Pinstripe', rarity: 'purple', style: 'Custom Paint',     colors: ['#0f172a', '#10b981', '#6ee7b7'], metalness: 0.38, roughness: 0.40, pattern: 'pinstripe' },
	violet_volt:       { id: 'violet_volt',       name: 'Violet Volt',       rarity: 'purple', style: 'Anodized Airbrush', colors: ['#5b21b6', '#8b5cf6', '#c4b5fd'], metalness: 0.58, roughness: 0.32, pattern: 'bolt' },
	carbon_tech:       { id: 'carbon_tech',       name: 'Carbon Tech',       rarity: 'purple', style: 'Gunsmith',         colors: ['#111827', '#1f2937', '#38bdf8'], metalness: 0.50, roughness: 0.36, pattern: 'carbon' },
	sunset_blaze:      { id: 'sunset_blaze',      name: 'Sunset Blaze',      rarity: 'purple', style: 'Anodized',         colors: ['#ea580c', '#c026d3', '#facc15'], metalness: 0.72, roughness: 0.26, pattern: 'fade' },

	neon_rider:        { id: 'neon_rider',        name: 'Neon Rider',        rarity: 'pink',   style: 'Custom Paint Job', colors: ['#db2777', '#06b6d4', '#1e1b4b'], metalness: 0.42, roughness: 0.30, pattern: 'neon' },
	cyber_pulse:       { id: 'cyber_pulse',       name: 'Cyber Pulse',       rarity: 'pink',   style: 'Custom Paint Job', colors: ['#0284c7', '#22d3ee', '#0f172a'], metalness: 0.48, roughness: 0.28, pattern: 'circuit' },
	sakura_blossom:    { id: 'sakura_blossom',    name: 'Sakura Blossom',    rarity: 'pink',   style: 'Custom Paint Job', colors: ['#fbcfe8', '#f472b6', '#334155'], metalness: 0.25, roughness: 0.40, pattern: 'blossom' },
	crimson_circuit:   { id: 'crimson_circuit',   name: 'Crimson Circuit',   rarity: 'pink',   style: 'Gunsmith',         colors: ['#18181b', '#e11d48', '#fb7185'], metalness: 0.55, roughness: 0.30, pattern: 'circuit' },

	asiimov:           { id: 'asiimov',           name: 'Asiimov',           rarity: 'red',    style: 'Custom Paint Job', colors: ['#f8fafc', '#f97316', '#0f172a'], metalness: 0.20, roughness: 0.34, pattern: 'asiimov' },
	crimson_web:       { id: 'crimson_web',       name: 'Crimson Web',       rarity: 'red',    style: 'Hydrographic',     colors: ['#991b1b', '#dc2626', '#18181b'], metalness: 0.45, roughness: 0.34, pattern: 'web' },
	hyper_beast:       { id: 'hyper_beast',       name: 'Hyper Beast',       rarity: 'red',    style: 'Custom Paint Job', colors: ['#06b6d4', '#ec4899', '#f59e0b'], metalness: 0.32, roughness: 0.32, pattern: 'beast' },
	bloodsport:        { id: 'bloodsport',        name: 'Bloodsport',        rarity: 'red',    style: 'Custom Paint Job', colors: ['#dc2626', '#f8fafc', '#18181b'], metalness: 0.35, roughness: 0.30, pattern: 'stripes' },

	fade:              { id: 'fade',              name: 'Fade',              rarity: 'gold',   style: 'Anodized',         colors: ['#a855f7', '#ec4899', '#facc15'], metalness: 0.82, roughness: 0.18, pattern: 'fade' },
	doppler:           { id: 'doppler',           name: 'Doppler',           rarity: 'gold',   style: 'Anodized Multicolored', colors: ['#1e1b4b', '#7c3aed', '#ec4899'], metalness: 0.84, roughness: 0.18, pattern: 'doppler' },
	sapphire:          { id: 'sapphire',          name: 'Sapphire',          rarity: 'gold',   style: 'Anodized Gem',     colors: ['#1d4ed8', '#38bdf8', '#0f172a'], metalness: 0.86, roughness: 0.16, pattern: 'doppler' },
	lore:              { id: 'lore',              name: 'Lore',              rarity: 'gold',   style: 'Custom Paint Job', colors: ['#ca8a04', '#fde047', '#14532d'], metalness: 0.76, roughness: 0.24, pattern: 'lore' },
	gold_arabesque:    { id: 'gold_arabesque',    name: 'Gold Arabesque',    rarity: 'gold',   style: 'Patina Gold',      colors: ['#eab308', '#fef08a', '#78350f'], metalness: 0.88, roughness: 0.20, pattern: 'lore' }
};

const _customSkinMatCache = {};

function createFinishTexture(spec) {
	if (typeof document === 'undefined' || typeof THREE === 'undefined') return null;
	const c = document.createElement('canvas');
	c.width = 256; c.height = 256;
	const ctx = c.getContext('2d');
	const [c0, c1, c2] = spec.colors;
	ctx.fillStyle = c0;
	ctx.fillRect(0, 0, 256, 256);

	if (spec.pattern === 'fade' || spec.pattern === 'neon') {
		const g = ctx.createLinearGradient(0, 0, 256, 256);
		g.addColorStop(0, c0);
		g.addColorStop(0.5, c1);
		g.addColorStop(1, c2);
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, 256, 256);
		if (spec.pattern === 'neon') {
			ctx.strokeStyle = '#ffffff';
			ctx.globalAlpha = 0.28;
			ctx.lineWidth = 4;
			for (let i = -256; i < 512; i += 32) {
				ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 256, 256); ctx.stroke();
			}
			ctx.globalAlpha = 1;
		}
	} else if (spec.pattern === 'asiimov') {
		ctx.fillStyle = c0; ctx.fillRect(0, 0, 256, 256);
		ctx.fillStyle = c2;
		ctx.beginPath(); ctx.moveTo(0, 170); ctx.lineTo(256, 60); ctx.lineTo(256, 125); ctx.lineTo(0, 235); ctx.closePath(); ctx.fill();
		ctx.fillStyle = c1;
		ctx.beginPath(); ctx.moveTo(0, 110); ctx.lineTo(256, 0); ctx.lineTo(256, 48); ctx.lineTo(0, 158); ctx.closePath(); ctx.fill();
		ctx.fillRect(0, 224, 256, 20);
	} else if (spec.pattern === 'web') {
		const g = ctx.createRadialGradient(128, 128, 10, 128, 128, 170);
		g.addColorStop(0, c1); g.addColorStop(1, c0);
		ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
		ctx.strokeStyle = c2; ctx.lineWidth = 2.5;
		for (let r = 24; r <= 160; r += 28) {
			ctx.beginPath(); ctx.arc(128, 128, r, 0, Math.PI * 2); ctx.stroke();
		}
		for (let a = 0; a < 8; a++) {
			const ang = (a / 8) * Math.PI * 2;
			ctx.beginPath(); ctx.moveTo(128, 128); ctx.lineTo(128 + Math.cos(ang) * 180, 128 + Math.sin(ang) * 180); ctx.stroke();
		}
	} else if (spec.pattern === 'doppler') {
		const g = ctx.createLinearGradient(0, 0, 256, 256);
		g.addColorStop(0, c0); g.addColorStop(0.45, c1); g.addColorStop(0.8, c2); g.addColorStop(1, c0);
		ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
		ctx.globalAlpha = 0.28; ctx.fillStyle = c1;
		for (let i = 0; i < 6; i++) {
			ctx.beginPath(); ctx.arc((i * 53) % 256, (i * 89) % 256, 46 + (i % 3) * 16, 0, Math.PI * 2); ctx.fill();
		}
		ctx.globalAlpha = 1;
	} else if (spec.pattern === 'lore') {
		const g = ctx.createLinearGradient(0, 0, 256, 0);
		g.addColorStop(0, c0); g.addColorStop(0.5, c1); g.addColorStop(1, c0);
		ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
		ctx.strokeStyle = c2; ctx.lineWidth = 4;
		for (let y = 24; y < 256; y += 52) {
			ctx.strokeRect(12, y, 232, 32);
			ctx.beginPath(); ctx.moveTo(12, y + 16); ctx.lineTo(244, y + 16); ctx.stroke();
		}
	} else if (spec.pattern === 'circuit' || spec.pattern === 'pinstripe' || spec.pattern === 'stripes') {
		ctx.strokeStyle = c1; ctx.lineWidth = 6;
		for (let i = -256; i < 512; i += 36) {
			ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i + 180, 256); ctx.stroke();
		}
		ctx.strokeStyle = c2; ctx.lineWidth = 2;
		for (let y = 16; y < 256; y += 32) {
			ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y); ctx.stroke();
		}
	} else if (spec.pattern === 'carbon') {
		ctx.fillStyle = c0; ctx.fillRect(0, 0, 256, 256);
		for (let y = 0; y < 256; y += 16) {
			for (let x = 0; x < 256; x += 16) {
				ctx.fillStyle = ((x + y) / 16) % 2 === 0 ? c1 : c0;
				ctx.fillRect(x, y, 14, 14);
			}
		}
		ctx.fillStyle = c2; ctx.fillRect(0, 118, 256, 12);
	} else if (spec.pattern === 'beast') {
		const g = ctx.createLinearGradient(0, 0, 256, 256);
		g.addColorStop(0, c0); g.addColorStop(0.5, c1); g.addColorStop(1, c2);
		ctx.fillStyle = g; ctx.fillRect(0, 0, 256, 256);
		ctx.fillStyle = '#0f172a';
		for (let i = 0; i < 10; i++) {
			ctx.beginPath();
			ctx.moveTo(0, i * 28);
			ctx.bezierCurveTo(85, i * 28 - 18, 170, i * 28 + 18, 256, i * 28);
			ctx.lineTo(256, i * 28 + 9);
			ctx.bezierCurveTo(170, i * 28 + 27, 85, i * 28 - 9, 0, i * 28 + 9);
			ctx.closePath(); ctx.fill();
		}
	} else {
		// ddpat, mesh, shards, bolt, blossom
		for (let i = 0; i < 72; i++) {
			ctx.fillStyle = i % 3 === 0 ? c1 : (i % 3 === 1 ? c2 : c0);
			const x = (i * 47) % 256, y = (i * 83) % 256;
			ctx.fillRect(x, y, 22 + (i % 4) * 8, 16 + (i % 3) * 8);
		}
	}

	const tex = new THREE.CanvasTexture(c);
	tex.wrapS = THREE.RepeatWrapping;
	tex.wrapT = THREE.RepeatWrapping;
	tex.repeat.set(2, 2);
	if (THREE.sRGBEncoding) tex.encoding = THREE.sRGBEncoding;
	tex.needsUpdate = true;
	return tex;
}

function getCustomFinishMaterial(skinId, isSkinned) {
	const spec = CUSTOM_SKIN_FINISHES[skinId];
	if (!spec || typeof THREE === 'undefined') return null;
	const cacheKey = skinId + (isSkinned ? '_sk' : '_st');
	if (_customSkinMatCache[cacheKey]) return _customSkinMatCache[cacheKey];
	const tex = createFinishTexture(spec);
	const mat = new THREE.MeshStandardMaterial({
		color: 0xffffff,
		map: tex,
		metalness: spec.metalness,
		roughness: spec.roughness,
		side: THREE.DoubleSide,
		skinning: Boolean(isSkinned)
	});
	const env = getSkinStudioEnvMap();
	if (env) {
		mat.envMap = env;
		mat.envMapIntensity = spec.metalness > 0.5 ? 1.35 : 0.8;
	}
	_customSkinMatCache[cacheKey] = mat;
	return mat;
}

const _hackusationUniforms = { uTime: { value: 0 } };

function updateHackusationSkinColor(nowMs) {
	const t = (typeof nowMs === 'number' ? nowMs : (typeof performance !== 'undefined' ? performance.now() : Date.now())) * 0.001;
	_hackusationUniforms.uTime.value = t;
}

function attachHackusationRgbShader(mat, key) {
	mat.customProgramCacheKey = () => key;
	mat.onBeforeCompile = (shader) => {
		shader.uniforms.uTime = _hackusationUniforms.uTime;
		shader.vertexShader = 'varying vec3 vHackPos;\n' + shader.vertexShader.replace(
			'#include <project_vertex>',
			'#include <project_vertex>\n\tvHackPos = mvPosition.xyz;'
		);
		shader.fragmentShader = 'uniform float uTime;\nvarying vec3 vHackPos;\n' + shader.fragmentShader.replace(
			'#include <color_fragment>',
			'#include <color_fragment>\n\tfloat _hHue = fract((vHackPos.x * 1.1 + vHackPos.z * 1.1 - vHackPos.y * 0.55) - uTime * 0.6);\n\tvec3 _hRgb = clamp(abs(mod(_hHue * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);\n\tdiffuseColor.rgb = mix(vec3(0.12), vec3(1.0), _hRgb);'
		);
	};
	return mat;
}

function getHackusationWireframeMaterial(isSkinned) {
	if (typeof THREE === 'undefined') return null;
	if (isSkinned) {
		if (!_hackusationSkinnedMat) {
			_hackusationSkinnedMat = attachHackusationRgbShader(new THREE.MeshBasicMaterial({
				color: 0xffffff,
				wireframe: true,
				side: THREE.DoubleSide,
				skinning: true
			}), 'hackusation_rgb_sk');
		}
		return _hackusationSkinnedMat;
	}
	if (!_hackusationMat) {
		_hackusationMat = attachHackusationRgbShader(new THREE.MeshBasicMaterial({
			color: 0xffffff,
			wireframe: true,
			side: THREE.DoubleSide
		}), 'hackusation_rgb_st');
	}
	return _hackusationMat;
}

function formatWeaponSkinName(variantId) {
	if (MODEL_SKIN_DEFS[variantId]) return MODEL_SKIN_DEFS[variantId].name.toUpperCase();
	if (CUSTOM_SKIN_FINISHES[variantId]) return CUSTOM_SKIN_FINISHES[variantId].name.toUpperCase();
	return String(variantId || 'default').replace(/[_-]+/g, ' ').trim().toUpperCase() || 'DEFAULT';
}

function getSkinMeta(skinId) {
	if (!skinId || skinId === 'default') return { id: 'default', name: 'DEFAULT', rarity: 'stock', source: 'FACTORY FINISH' };
	if (skinId === 'hackusation') return { id: 'hackusation', name: 'HACKUSATION', rarity: 'gold', source: 'WIREFRAME FINISH' };
	if (MODEL_SKIN_DEFS[skinId]) {
		const d = MODEL_SKIN_DEFS[skinId];
		return {
			id: d.id,
			name: d.name.toUpperCase(),
			rarity: d.rarity || 'gold',
			source: 'EXCLUSIVE 3D MODEL SKIN',
			weaponKey: d.weaponKey,
			caseId: d.caseId,
			isModelSkin: true
		};
	}
	if (CUSTOM_SKIN_FINISHES[skinId]) {
		const s = CUSTOM_SKIN_FINISHES[skinId];
		return { id: s.id, name: s.name.toUpperCase(), rarity: s.rarity, source: s.style.toUpperCase() };
	}
	return { id: skinId, name: formatWeaponSkinName(skinId), rarity: 'classified', source: 'GLB MATERIAL VARIANT' };
}

function getWeaponSkins(gunType) {
	const canonKey = canonicalWeaponKeyForSkins(gunType);
	const variants = weaponSkinVariants[canonKey] || weaponSkinVariants[gunType];
	const cs = (typeof window !== 'undefined' && window.CaseSystem) ? window.CaseSystem : null;
	const trialObj = (cs && typeof cs.getTrialSkinForWeapon === 'function') ? cs.getTrialSkinForWeapon(canonKey) : null;
	const list = (variants && variants.length)
		? variants.map((v) => ({
			id: v.id,
			name: v.name,
			rarity: v.id === 'default' ? 'stock' : 'classified',
			owned: true,
			trialActive: false,
			locked: false
		}))
		: [{ id: 'default', name: 'DEFAULT', rarity: 'stock', owned: true, trialActive: false, locked: false }];
	const isUtility = canonKey === 'rpg';
	const isMelee = canonKey === 'bayonet' || canonKey === 'karambit';
	if (!isUtility && !isMelee && !list.some((v) => v.id === 'hackusation')) {
		list.push({ id: 'hackusation', name: 'HACKUSATION', rarity: 'wireframe', owned: true, trialActive: false, locked: false });
	}
	const addOrUpdateSkin = (entry) => {
		if (!entry || !entry.id) return;
		const meta = getSkinMeta(entry.id);
		const existing = list.find((v) => v.id === entry.id);
		const owned = entry.owned !== undefined ? Boolean(entry.owned) : (cs && typeof cs.isSkinOwned === 'function' ? cs.isSkinOwned(canonKey, entry.id) : false);
		const trialActive = entry.trialActive !== undefined ? Boolean(entry.trialActive) : Boolean(trialObj && trialObj.skinId === entry.id && trialObj.matchesRemaining > 0);
		const locked = !owned && !trialActive;
		if (existing) {
			if (entry.wearName) existing.wearName = entry.wearName;
			if (entry.floatValue !== undefined) existing.floatValue = entry.floatValue;
			if (entry.caseId) existing.caseId = entry.caseId;
			if (entry.caseName) existing.caseName = entry.caseName;
			if (entry.isModelSkin) existing.isModelSkin = true;
			if (entry.rarity && existing.rarity === 'stock') existing.rarity = entry.rarity;
			existing.owned = owned;
			existing.trialActive = trialActive;
			existing.locked = locked;
			return;
		}
		list.push({
			id: entry.id,
			name: entry.name || meta.name,
			rarity: entry.rarity || meta.rarity,
			wearName: entry.wearName || '',
			floatValue: entry.floatValue,
			caseId: entry.caseId || meta.caseId || null,
			caseName: entry.caseName || '',
			isModelSkin: Boolean(entry.isModelSkin || meta.isModelSkin),
			owned,
			trialActive,
			locked
		});
	};
	// Include all exclusive 3D model skins for this weapon (whether owned or locked)
	MODEL_SKIN_ORDER.forEach((sId) => {
		const def = MODEL_SKIN_DEFS[sId];
		if (!def || def.weaponKey !== canonKey) return;
		addOrUpdateSkin({
			id: def.id,
			name: def.name.toUpperCase(),
			rarity: def.rarity || 'gold',
			caseId: def.caseId,
			caseName: (cs && typeof cs.getCaseById === 'function' && cs.getCaseById(def.caseId)) ? cs.getCaseById(def.caseId).name : def.tabLabel,
			isModelSkin: true
		});
	});
	// Include all case-catalog skins for this weapon (both owned and unobtained)
	if (cs && typeof cs.getAllCatalogSkinsForWeapon === 'function') {
		const catSkins = cs.getAllCatalogSkinsForWeapon(canonKey) || [];
		catSkins.forEach((cEntry) => {
			addOrUpdateSkin({
				id: cEntry.skinId,
				rarity: cEntry.rarity,
				caseId: cEntry.caseId,
				caseName: cEntry.caseName,
				owned: cEntry.owned,
				trialActive: cEntry.trialActive,
				wearName: cEntry.wearName || '',
				floatValue: cEntry.floatValue,
				isModelSkin: Boolean(MODEL_SKIN_DEFS[cEntry.skinId])
			});
		});
	}
	// Include any unlocked items from CS2 inventory (wear + float + duplicate protection)
	if (cs && typeof cs.getUnlockedSkinsForWeapon === 'function') {
		const unlocked = cs.getUnlockedSkinsForWeapon(canonKey) || [];
		unlocked.forEach((u) => {
			if (!u || !u.skinId) return;
			addOrUpdateSkin({
				id: u.skinId,
				rarity: u.rarity,
				wearName: u.wearName || '',
				floatValue: u.floatValue,
				owned: true
			});
		});
	}
	return list;
}

function getWeaponsWithSkins() {
	const set = new Set();
	MODEL_SKIN_ORDER.forEach((sId) => {
		if (MODEL_SKIN_DEFS[sId]) set.add(MODEL_SKIN_DEFS[sId].weaponKey);
	});
	if (typeof window !== 'undefined' && window.CaseSystem && typeof window.CaseSystem.getAllWeaponsWithCatalogSkins === 'function') {
		window.CaseSystem.getAllWeaponsWithCatalogSkins().forEach((k) => set.add(k));
	}
	Object.keys(weaponSkinVariants).forEach((k) => {
		if (weaponSkinVariants[k] && weaponSkinVariants[k].length > 1) set.add(k);
	});
	return Array.from(set);
}

function hasValidUvAttribute(geo) {
	if (!geo || !geo.attributes || !geo.attributes.uv || !geo.attributes.position) return false;
	const uv = geo.attributes.uv;
	if (uv.count < 3) return false;
	const step = Math.max(1, Math.floor(uv.count / 64));
	let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
	for (let i = 0; i < uv.count; i += step) {
		const u = uv.getX(i);
		const v = uv.getY(i);
		if (!Number.isFinite(u) || !Number.isFinite(v)) continue;
		if (u < minU) minU = u;
		if (u > maxU) maxU = u;
		if (v < minV) minV = v;
		if (v > maxV) maxV = v;
	}
	return (maxU - minU > 1e-4) || (maxV - minV > 1e-4);
}

function ensureGeometryHasUvs(geo) {
	if (!geo || !geo.attributes || !geo.attributes.position || hasValidUvAttribute(geo)) return;
	if (!geo.boundingBox) geo.computeBoundingBox();
	const bb = geo.boundingBox;
	if (!bb || bb.isEmpty()) return;
	const pos = geo.attributes.position;
	const norm = geo.attributes.normal;
	const size = bb.getSize(new THREE.Vector3());
	const spanX = Math.max(size.x, 1e-4);
	const spanY = Math.max(size.y, 1e-4);
	const spanZ = Math.max(size.z, 1e-4);
	const uvArr = new Float32Array(pos.count * 2);
	for (let i = 0; i < pos.count; i++) {
		const x = pos.getX(i) - bb.min.x;
		const y = pos.getY(i) - bb.min.y;
		const z = pos.getZ(i) - bb.min.z;
		const ax = norm ? Math.abs(norm.getX(i)) : 0;
		const ay = norm ? Math.abs(norm.getY(i)) : 0;
		const az = norm ? Math.abs(norm.getZ(i)) : 1;
		let u, v;
		if (ax >= ay && ax >= az) {
			u = z / spanZ;
			v = y / spanY;
		} else if (ay >= ax && ay >= az) {
			u = z / spanZ;
			v = x / spanX;
		} else {
			u = x / spanX;
			v = y / spanY;
		}
		uvArr[i * 2] = u;
		uvArr[i * 2 + 1] = v;
	}
	geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
}

function ensureWeaponTemplateUvs(tpl, key, clips) {
	if (!tpl || typeof THREE === 'undefined') return;
	let anyMissing = false;
	tpl.traverse((o) => {
		if (!anyMissing && o.isMesh && o.geometry && o.geometry.attributes && o.geometry.attributes.position && !hasValidUvAttribute(o.geometry)) {
			anyMissing = true;
		}
	});
	if (!anyMissing) return;

	const cfg = (typeof WEAPON_PARTS !== 'undefined' && WEAPON_PARTS[key]) ? WEAPON_PARTS[key] : null;
	const hiddenSet = new Set();
	if (cfg) {
		(cfg.hidden || []).forEach((n) => { if (typeof n === 'string') hiddenSet.add(n); });
		(cfg.emptyMag || []).forEach((n) => { if (typeof n === 'string') hiddenSet.add(n); });
	}

	const probe = cloneWeaponModel(tpl);
	const probeOuter = new THREE.Group();
	probeOuter.rotation.y = (cfg && cfg.rotY !== undefined) ? cfg.rotY : Math.PI / 2;
	if (cfg && cfg.rotX !== undefined) probeOuter.rotation.x = cfg.rotX;
	if (cfg && cfg.rotZ !== undefined) probeOuter.rotation.z = cfg.rotZ;
	probeOuter.add(probe);

	if (clips && clips.length) {
		const mixer = new THREE.AnimationMixer(probe);
		clips.forEach((clip) => {
			const a = mixer.clipAction(clip);
			a.setLoop(THREE.LoopOnce, 1);
			a.clampWhenFinished = true;
			a.play();
			a.time = (key === 'dsr1') ? 0 : clip.duration;
		});
		mixer.update(0);
	}
	probeOuter.updateMatrixWorld(true);

	const entries = [];
	const weaponBox = new THREE.Box3();
	const v = new THREE.Vector3();
	const n = new THREE.Vector3();
	const tmpV = new THREE.Vector3();
	const tmpN = new THREE.Vector3();
	const outV = new THREE.Vector3();
	const outN = new THREE.Vector3();
	const nrmMat = new THREE.Matrix3();
	const seenGeos = new Set();

	const isNodeHidden = (node) => {
		let cur = node;
		while (cur && cur !== probeOuter) {
			if (cur.visible === false || (cur.name && hiddenSet.has(cur.name))) return true;
			cur = cur.parent;
		}
		return false;
	};

	probe.traverse((o) => {
		if (!o.isMesh || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
		const geo = o.geometry;
		const pos = geo.attributes.position;
		const norm = geo.attributes.normal;
		const hidden = isNodeHidden(o);
		const needsUv = !hasValidUvAttribute(geo) && !seenGeos.has(geo);
		if (needsUv) seenGeos.add(geo);
		if (hidden && !needsUv) return;

		const posedPos = new Float32Array(pos.count * 3);
		const posedNorm = needsUv ? new Float32Array(pos.count * 3) : null;

		if (o.isSkinnedMesh && o.skeleton && geo.attributes.skinIndex && geo.attributes.skinWeight) {
			o.skeleton.update();
			const si = geo.attributes.skinIndex;
			const sw = geo.attributes.skinWeight;
			const siStep = si.itemSize || 4;
			const swStep = sw.itemSize || 4;
			const swScale = sw.normalized ? ((sw.array instanceof Uint16Array) ? (1 / 65535) : (sw.array instanceof Uint8Array ? (1 / 255) : 1)) : 1;
			const boneMats = o.skeleton.bones.map((b, bi) => {
				const m = new THREE.Matrix4().multiplyMatrices(b.matrixWorld, o.skeleton.boneInverses[bi]);
				m.multiply(o.bindMatrix);
				return m;
			});
			const boneNrmMats = posedNorm ? boneMats.map((m) => new THREE.Matrix3().getNormalMatrix(m)) : null;

			for (let i = 0; i < pos.count; i++) {
				v.fromBufferAttribute(pos, i);
				outV.set(0, 0, 0);
				if (posedNorm && norm) { n.fromBufferAttribute(norm, i); outN.set(0, 0, 0); }
				for (let k = 0; k < 4; k++) {
					const w = sw.array[i * swStep + k] * swScale;
					if (w <= 0) continue;
					const j = Math.round(si.array[i * siStep + k]);
					const bm = boneMats[j] || boneMats[0];
					tmpV.copy(v).applyMatrix4(bm);
					outV.addScaledVector(tmpV, w);
					if (posedNorm && norm) {
						tmpN.copy(n).applyMatrix3(boneNrmMats[j] || boneNrmMats[0]);
						outN.addScaledVector(tmpN, w);
					}
				}
				posedPos[i * 3] = outV.x;
				posedPos[i * 3 + 1] = outV.y;
				posedPos[i * 3 + 2] = outV.z;
				if (!hidden) weaponBox.expandByPoint(outV);
				if (posedNorm) {
					if (outN.lengthSq() > 1e-10) outN.normalize();
					else outN.set(1, 0, 0);
					posedNorm[i * 3] = outN.x;
					posedNorm[i * 3 + 1] = outN.y;
					posedNorm[i * 3 + 2] = outN.z;
				}
			}
		} else {
			nrmMat.getNormalMatrix(o.matrixWorld);
			for (let i = 0; i < pos.count; i++) {
				v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
				posedPos[i * 3] = v.x;
				posedPos[i * 3 + 1] = v.y;
				posedPos[i * 3 + 2] = v.z;
				if (!hidden) weaponBox.expandByPoint(v);
				if (posedNorm) {
					if (norm) n.fromBufferAttribute(norm, i).applyMatrix3(nrmMat).normalize();
					else n.set(1, 0, 0);
					posedNorm[i * 3] = n.x;
					posedNorm[i * 3 + 1] = n.y;
					posedNorm[i * 3 + 2] = n.z;
				}
			}
		}

		if (needsUv) {
			entries.push({ geo, posedPos, posedNorm, count: pos.count });
		}
	});

	if (!entries.length || weaponBox.isEmpty()) return;
	const size = weaponBox.getSize(new THREE.Vector3());
	const min = weaponBox.min;
	const spanZ = Math.max(size.z * 0.85, 1e-4);
	const spanY = Math.max(size.y * 1.40, 1e-4);

	entries.forEach(({ geo, posedPos, posedNorm, count }) => {
		const uvArr = new Float32Array(count * 2);
		for (let i = 0; i < count; i++) {
			const px = posedPos[i * 3] - min.x;
			const py = posedPos[i * 3 + 1] - min.y;
			const pz = posedPos[i * 3 + 2] - min.z;
			const ax = Math.abs(posedNorm[i * 3]);
			const ay = Math.abs(posedNorm[i * 3 + 1]);
			const az = Math.abs(posedNorm[i * 3 + 2]);
			let u, vCoord;
			if (ax >= ay && ax >= az) {
				u = pz / spanZ;
				vCoord = py / spanY;
			} else if (ay >= ax && ay >= az) {
				u = pz / spanZ;
				vCoord = px / spanY;
			} else {
				u = px / spanY;
				vCoord = py / spanY;
			}
			uvArr[i * 2] = u;
			uvArr[i * 2 + 1] = vCoord;
		}
		geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2));
	});
}

function applyWeaponSkinToModel(model, key, skinKey) {
	if (!model) return;
	const targetSkin = skinKey || 'default';
	if (MODEL_SKIN_DEFS[targetSkin]) return;
	if (targetSkin === 'hackusation') {
		model.traverse((o) => {
			if (!o.isMesh) return;
			if (o.userData && (o.userData.isReticle || o.userData.skipSkin)) return;
			const srcMat = Array.isArray(o.material) ? o.material[0] : o.material;
			if (srcMat && srcMat.transparent && srcMat.opacity < 0.85) return;
			const wfMat = getHackusationWireframeMaterial(o.isSkinnedMesh);
			if (!wfMat) return;
			o.material = Array.isArray(o.material) ? o.material.map(() => wfMat) : wfMat;
		});
		return;
	}
	if (CUSTOM_SKIN_FINISHES[targetSkin]) {
		model.traverse((o) => {
			if (!o.isMesh) return;
			if (o.userData && (o.userData.isReticle || o.userData.skipSkin)) return;
			const srcMat = Array.isArray(o.material) ? o.material[0] : o.material;
			if (srcMat && srcMat.transparent && srcMat.opacity < 0.85) return;
			if (o.geometry) ensureGeometryHasUvs(o.geometry);
			const cMat = getCustomFinishMaterial(targetSkin, o.isSkinnedMesh);
			if (!cMat) return;
			o.material = Array.isArray(o.material) ? o.material.map(() => cMat) : cMat;
		});
		return;
	}
	if (targetSkin === 'sbl_silver') return;
	const bank = weaponSkinMaterialBank[key];
	if (!bank) return;
	model.traverse((o) => {
		if (!o.isMesh || !o.userData) return;
		const map = o.userData.skinVariantMatKeys;
		const matKey = (map && map[targetSkin] != null) ? map[targetSkin] : o.userData.skinDefaultMatKey;
		if (matKey != null && bank[matKey]) {
			o.material = bank[matKey];
		}
	});
}

function hasGlbTemplate(gunType) {
	return !!(
		(gunType === 'm4a1' && m4a1Template) ||
		(gunType === 'AWP' && AWPTemplate) ||
		(gunType === 'mp5' && mp5Template) ||
		(gunType === 'mp5k' && mp5kTemplate) ||
		(gunType === 'svd' && svdTemplate) ||
		(gunType === 'toz34' && toz34Template) ||
		(gunType === 'benellim4' && benellim4Template) ||
		(gunType === 'g17' && g17Template) ||
		(gunType === 'm249' && m249Template) ||
		(gunType === 'uzi' && uziTemplate) ||
		(gunType === 'revolver' && revolverTemplate) ||
		(gunType === 'scarl' && scarlTemplate) ||
		((gunType === 'scarh' || gunType === 'scar-h') && scarhTemplate) ||
		(gunType === 'akm' && akmTemplate) ||
		(gunType === 'famas' && famasTemplate) ||
		(gunType === 'aug' && augTemplate) ||
		((gunType === 'fiveseven' || gunType === 'five-seven') && fivesevenTemplate) ||
		(gunType === 'm9' && m9Template) ||
		(gunType === 'mp5sd' && mp5sdTemplate) ||
		(gunType === 'p90' && p90Template) ||
		(gunType === 'skorpion' && skorpionTemplate) ||
		((gunType === 'tec9' || gunType === 'tec-9') && tec9Template) ||
		(gunType === 'ump45' && ump45Template) ||
		(gunType === 'barrett' && barrettTemplate) ||
		(gunType === 'deagle' && deagleTemplate) ||
		(gunType === 'm1911' && m1911Template) ||
		(gunType === 'spas12' && spas12Template) ||
		((gunType === 'bar' || gunType === 'bar_m1918' || gunType === 'barm1918') && barTemplate) ||
		(gunType === 'thompson' && thompsonTemplate) ||
		(gunType === 'g3' && g3Template) ||
		((gunType === 'm16' || gunType === 'm16a1' || gunType === 'm16a4') && m16Template) ||
		((gunType === 'mosin' || gunType === 'mosin_nagant') && mosinTemplate) ||
		(gunType === 'g36' && g36Template) ||
		(gunType === 'g36c' && g36cTemplate) ||
		(gunType === 'rpd' && rpdTemplate) ||
		((gunType === 'mk14' || gunType === 'mk14ebr') && mk14Template) ||
		(gunType === 'pkm' && pkmTemplate) ||
		((gunType === 'lynx' || gunType === 'gm6' || gunType === 'gm6_lynx') && lynxTemplate) ||
		((gunType === 'mcx' || gunType === 'sig_mcx' || gunType === 'mcx_spear') && mcxTemplate) ||
		((gunType === 'marlin1895' || gunType === 'marlin' || gunType === 'marlin_1895' || gunType === 'marlin_1895_gbl' || gunType === 'marlin_1895_sbl' || gunType === 'marlin1895gbl' || gunType === 'marlin1895sbl') && marlin1895Template) ||
		((gunType === 'aa12' || gunType === 'aa-12') && aa12Template) ||
		((gunType === 'ace32' || gunType === 'ace_32') && ace32Template) ||
		((gunType === 'ak109' || gunType === 'ak-109') && ak109Template) ||
		((gunType === 'm200' || gunType === 'cheytac_m200' || gunType === 'cheytac') && m200Template) ||
		((gunType === 'dp28' || gunType === 'dp-28') && dp28Template) ||
		((gunType === 'groza1' || gunType === 'groza-1' || gunType === 'groza') && groza1Template) ||
		((gunType === 'groza4' || gunType === 'groza_4' || gunType === 'groza-4') && groza4Template) ||
		(gunType === 'hcar' && hcarTemplate) ||
		(gunType === 'hk33' && hk33Template) ||
		((gunType === 'honeybadger' || gunType === 'honey_badger') && honeybadgerTemplate) ||
		(gunType === 'm14' && m14Template) ||
		(gunType === 'm60' && m60Template) ||
		((gunType === 'mk47' || gunType === 'mk47_mutant') && mk47Template) ||
		(gunType === 'sl8' && sl8Template) ||
		((gunType === 'trg42' || gunType === 'trg-42') && trg42Template) ||
		((gunType === 'dsr1' || gunType === 'dsr-1' || gunType === 'dsr_1' || gunType === 'dsr') && dsr1Template) ||
		((gunType === 'vector' || gunType === 'kriss_vector') && vectorTemplate) ||
		((gunType === 'fnfal' || gunType === 'fn_fal' || gunType === 'fal') && fnfalTemplate) ||
		((gunType === 'l34a1' || gunType === 'sterling') && l34a1Template) ||
		((gunType === 'asval' || gunType === 'as_val' || gunType === 'as-val') && asvalTemplate) ||
		((gunType === 'vss' || gunType === 'vss_vintorez') && vssTemplate) ||
		((gunType === 'sr3m' || gunType === 'sr-3m' || gunType === 'sr3_m') && sr3mTemplate) ||
		((gunType === 'beryl' || gunType === 'beryl-m762' || gunType === 'beryl_m762' || gunType === 'm762') && berylTemplate) ||
		((gunType === 'an94' || gunType === 'an-94' || gunType === 'an_94' || gunType === 'abakan') && an94Template) ||
		(gunType === 'rpg' && rpgTemplate)
	);
}

/* ======================================================================
SCOPE / OPTIC MODELS (loaded from .glb files)
====================================================================== */
const SCOPE_MODELS = {
	reddot: { url: 'models/attachments/scopes/reddot.glb', length: 0.12, sightFrac: 0, flip: false, lift: 0, offsetZ: 0, offsetX: 0 },
	acog:   { url: 'models/attachments/scopes/4x.glb',   length: 0.24, sightFrac: 0, flip: false, lift: 0, offsetZ: 0, offsetX: 0 },
	sniper: { url: 'models/attachments/scopes/8x.glb',   length: 0.46, sightFrac: 0, flip: false, lift: 0, offsetZ: 0, offsetX: 0 }
};

/* ======================================================================
DETACHABLE IRON SIGHT MODELS (loaded from .glb files)
Automatic weapons mount rear sights; single/bolt weapons mount front sights.
====================================================================== */
const IRON_SIGHT_MODELS = {
	front: { url: 'models/attachments/iron%20sight/troy_micro_front_iron_sight_3.glb', height: 0.036, sink: 0.008, offsetX: -0.0012, offsetZ: 0 },
	rear:  { url: 'models/attachments/iron%20sight/troy_micro_front_rear_sight_2.glb', height: 0.036, sink: 0.008, offsetX: -0.0008, offsetZ: 0 }
};
const ironSightTemplates = {};
const IRON_SIGHT_MOUNT = {
	// Automatic weapons -> rear sight
	mk47:    { type: 'rear',  x:  0.0000, y: 0.1150, z: -0.30 },
	p90:     { type: 'rear',  x:  0.0000, y: 0.105,  z: -0.31 },
	vector:  { type: 'rear',  x:  0.0000, y: 0.1150, z: -0.265 },
	mcx:     { type: 'rear',  x:  0.0000, y: 0.1150, z: -0.26 },
	// Single-shot / bolt-action / semi snipers -> front sight (barrett v2 uses built-in flip-up sights)
	AWP:     { type: 'front', x: -0.0140, y: 0.091,  z: -0.23 },
	lynx:    { type: 'front', x: -0.0027, y: 0.112,  z: -0.52 },
	trg42:   { type: 'front', x:  0.0000, y: 0.1150, z: -0.41 },
	dsr1:    { type: 'front', x:  0.0000, y: 0.1150, z: -0.44 },
	m200:    { type: 'front', x:  0.0000, y: 0.0552, z: -0.44 }
};
IRON_SIGHT_MOUNT['awp'] = IRON_SIGHT_MOUNT.AWP;
IRON_SIGHT_MOUNT['trg'] = IRON_SIGHT_MOUNT.trg42;
IRON_SIGHT_MOUNT['trg-42'] = IRON_SIGHT_MOUNT.trg42;
IRON_SIGHT_MOUNT['trg_42'] = IRON_SIGHT_MOUNT.trg42;
IRON_SIGHT_MOUNT['dsr'] = IRON_SIGHT_MOUNT.dsr1;
IRON_SIGHT_MOUNT['dsr-1'] = IRON_SIGHT_MOUNT.dsr1;
IRON_SIGHT_MOUNT['dsr_1'] = IRON_SIGHT_MOUNT.dsr1;
IRON_SIGHT_MOUNT['mk47_mutant'] = IRON_SIGHT_MOUNT.mk47;
IRON_SIGHT_MOUNT['mk-47'] = IRON_SIGHT_MOUNT.mk47;
IRON_SIGHT_MOUNT['kriss_vector'] = IRON_SIGHT_MOUNT.vector;
IRON_SIGHT_MOUNT['sig_mcx'] = IRON_SIGHT_MOUNT.mcx;
IRON_SIGHT_MOUNT['mcx_spear'] = IRON_SIGHT_MOUNT.mcx;
IRON_SIGHT_MOUNT['cheytac_m200'] = IRON_SIGHT_MOUNT.m200;
IRON_SIGHT_MOUNT['cheytac'] = IRON_SIGHT_MOUNT.m200;

/* ======================================================================
UNDERBARREL GRIP MODELS (loaded from .glb files)
height = real-world grip length in metres. The grip is scaled to that height, hung from the rail
(top of the model on the rail) and centred on the mounting plate (top 18% of the model).
flip: true turns the grip around if its lean points the wrong way.
====================================================================== */
const GRIP_MODELS = {
	vertical: { url: 'models/attachments/grips/vertical_grip.glb', height: 0.14,  flip: false, sink: 0.004 },
	stubby:   { url: 'models/attachments/grips/stubby_grip.glb',   height: 0.075, flip: false, sink: 0.004 },
	skeleton: { url: 'models/attachments/grips/skeleton_grip.glb', height: 0.13,  flip: false, sink: 0.004 },
	folding:  { url: 'models/attachments/grips/folding_grip.glb',  height: 0.14,  flip: false, sink: 0.004 },
	angled:   { url: 'models/attachments/grips/angled_grip.glb',   height: 0.052, flip: false, sink: 0.004 }
};
let gripTemplates = {};
const _gripFit = {};

function _fitGrip(type) {
	const cfg = GRIP_MODELS[type], holder = new THREE.Group();
	holder.add(gripTemplates[type].clone(true));
	if (cfg.flip) holder.rotation.y = Math.PI;
	holder.updateMatrixWorld(true);
	const b0 = new THREE.Box3().setFromObject(holder);
	holder.scale.setScalar(cfg.height / ((b0.max.y - b0.min.y) || 1));
	holder.updateMatrixWorld(true);
	const box = new THREE.Box3().setFromObject(holder);
	const yCut = box.max.y - 0.18 * (box.max.y - box.min.y);
	const slab = new THREE.Box3(), v = new THREE.Vector3();
	holder.traverse((o) => {
		if (!o.isMesh || !o.geometry.attributes.position) return;
		const p = o.geometry.attributes.position;
		for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld); if (v.y >= yCut) slab.expandByPoint(v); }
	});
	const c = slab.isEmpty() ? box.getCenter(new THREE.Vector3()) : slab.getCenter(new THREE.Vector3());
	return (_gripFit[type] = { scale: holder.scale.x, cx: c.x, cz: c.z, top: box.max.y });
}

function buildGripGlb(type, handleY, handleZ, handleX = 0) {
	const cfg = GRIP_MODELS[type];
	if (!cfg || !gripTemplates[type]) return null;
	const fit = _gripFit[type] || _fitGrip(type);
	const holder = new THREE.Group();
	holder.add(gripTemplates[type].clone(true));
	if (cfg.flip) holder.rotation.y = Math.PI;
	holder.scale.setScalar(fit.scale);
	holder.position.set(-fit.cx + handleX, handleY + (cfg.sink || 0) - fit.top, handleZ - fit.cz);
	holder.name = 'attachedGrip';
	return holder;
}

/* ======================================================================
MAGAZINE MODELS (loaded from .glb files)
height = real-world magazine height in metres. The magazine is scaled to that height, then its
top centre is seated on the gun's magwell anchor (derived from the gun's own mag nodes).
sink: pushes the top of the magazine this far up into the magwell.
flip: true turns the magazine around if its front/back is reversed.
====================================================================== */
const MAG_MODELS = {
	drum: { url: 'models/attachments/mags/drum_mag.glb', height: 0.207, flip: false, sink: 0.004 }
};
let magTemplates = {};
const _magFit = {};

function _fitMag(type) {
	const cfg = MAG_MODELS[type], holder = new THREE.Group();
	holder.add(magTemplates[type].clone(true));
	if (cfg.flip) holder.rotation.y = Math.PI;
	holder.updateMatrixWorld(true);
	const b0 = new THREE.Box3().setFromObject(holder);
	const h0 = (b0.max.y - b0.min.y) || 1;
	holder.scale.setScalar(cfg.height / h0);
	holder.updateMatrixWorld(true);
	const box = new THREE.Box3().setFromObject(holder);
	return (_magFit[type] = { scale: holder.scale.x, box });
}

function buildMagGlb(type, anchor) {
	const cfg = MAG_MODELS[type];
	if (!cfg || !magTemplates[type] || !anchor) return null;
	const fit = _magFit[type] || _fitMag(type);
	const holder = new THREE.Group();
	holder.add(magTemplates[type].clone(true));
	if (cfg.flip) holder.rotation.y = Math.PI;
	holder.scale.setScalar(fit.scale);
	const cx = (fit.box.min.x + fit.box.max.x) / 2;
	const cz = (fit.box.min.z + fit.box.max.z) / 2;
	holder.position.set(
		anchor.x - cx,
		anchor.y + (cfg.sink || 0) - fit.box.max.y,
		anchor.z - cz
	);
	holder.name = 'mag';
	return holder;
}

function buildScopeGlb(type, railY, railCenterZ) {
	const cfg = SCOPE_MODELS[type], tpl = scopeTemplates[type];
	if (!cfg || !tpl) return null;
	const model = tpl.clone(true);
	const holder = new THREE.Group();
	holder.add(model);
	const size0 = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
	const longest = Math.max(size0.x, size0.y, size0.z) || 1;
	if (size0.x >= size0.z) holder.rotation.y = cfg.flip ? -Math.PI / 2 : Math.PI / 2;
	else holder.rotation.y = cfg.flip ? Math.PI : 0;
	holder.scale.setScalar(cfg.length / longest);
	holder.updateMatrixWorld(true);
	const box = new THREE.Box3().setFromObject(holder);
	const c = box.getCenter(new THREE.Vector3());
	holder.position.set(
		-c.x + (cfg.offsetX || 0),
		railY - box.min.y + cfg.lift,
		railCenterZ - c.z + cfg.offsetZ
	);
	const height = box.max.y - box.min.y;
	const aimY = railY + cfg.lift + cfg.sightFrac * height;
	holder.userData.sightLocal = new THREE.Vector3(cfg.offsetX || 0, aimY, railCenterZ + cfg.offsetZ);
	holder.userData.scopeType = type;
	return { node: holder, aimY };
}

function buildWeaponIronSightGlb(gunType) {
	if (!gunType) return null;
	const mount = IRON_SIGHT_MOUNT[gunType] || IRON_SIGHT_MOUNT[String(gunType).toLowerCase()];
	if (!mount) return null;
	const cfg = IRON_SIGHT_MODELS[mount.type];
	const tpl = ironSightTemplates[mount.type];
	if (!cfg || !tpl) return null;
	const model = tpl.clone(true);
	model.traverse((o) => { if (o.isMesh) { o.userData = Object.assign({}, o.userData, { skipSkin: true }); } });
	const holder = new THREE.Group();
	holder.add(model);
	const size0 = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
	const h0 = size0.y || 1;
	holder.scale.setScalar(cfg.height / h0);
	holder.updateMatrixWorld(true);
	const box = new THREE.Box3().setFromObject(holder);
	const c = box.getCenter(new THREE.Vector3());
	holder.position.set(
		(mount.x || 0) - c.x + (cfg.offsetX || 0),
		mount.y - box.min.y - (cfg.sink || 0),
		mount.z - c.z + (cfg.offsetZ || 0)
	);
	holder.name = 'ironSight_' + mount.type;
	return { node: holder, type: mount.type };
}

const GUN_ATTACHMENT_ANCHOR_NAMES = {
	vector:       ['GunRig'],
	kriss_vector: ['GunRig'],
	lynx:         ['gun_3', 'GLTF_SceneRootNode'],
	gm6:          ['gun_3', 'GLTF_SceneRootNode'],
	gm6_lynx:     ['gun_3', 'GLTF_SceneRootNode'],
	m200:         ['Root'],
	cheytac_m200: ['Root'],
	cheytac:      ['Root'],
	mk47:         ['body_00', '_rootJoint', 'RootNode'],
	mk47_mutant:  ['body_00', '_rootJoint', 'RootNode'],
	'mk-47':      ['body_00', '_rootJoint', 'RootNode'],
	trg42:        ['body_00', '_rootJoint', 'RootNode'],
	trg:          ['body_00', '_rootJoint', 'RootNode'],
	'trg-42':     ['body_00', '_rootJoint', 'RootNode'],
	trg_42:       ['body_00', '_rootJoint', 'RootNode'],
	dsr1:         ['body_00', '_rootJoint', 'RootNode'],
	dsr:          ['body_00', '_rootJoint', 'RootNode'],
	'dsr-1':      ['body_00', '_rootJoint', 'RootNode'],
	dsr_1:        ['body_00', '_rootJoint', 'RootNode'],
	an94:         ['body_00', '_rootJoint', 'RootNode'],
	'an-94':      ['body_00', '_rootJoint', 'RootNode'],
	an_94:        ['body_00', '_rootJoint', 'RootNode'],
	abakan:       ['body_00', '_rootJoint', 'RootNode'],
	AWP:          ['gun_4', 'GLTF_SceneRootNode'],
	awp:          ['gun_4', 'GLTF_SceneRootNode'],
	barrett:      ['GunRig', 'GLTF_SceneRootNode'],
	mcx:          ['GLTF_SceneRootNode'],
	sig_mcx:      ['GLTF_SceneRootNode'],
	mcx_spear:    ['GLTF_SceneRootNode'],
	p90:          ['Object_21', 'RootNode'],
	m14:          ['body_Armature', 'Armature_rootJoint'],
	rpd:          ['body_01', '_rootJoint'],
	pkm:          ['body_01', 'topcover_014']
};
const IRON_SIGHT_ANCHOR_NAMES = GUN_ATTACHMENT_ANCHOR_NAMES;

const COMMON_ANCHOR_CANDIDATES = [
	'body_00', 'body_01', 'body_Armature', 'GunRig', 'gun_3', 'gun_4', 'Root',
	'RootNode', 'GLTF_SceneRootNode', '_rootJoint', 'Object_21'
];

function getGunAttachmentAnchor(gunType, glbBuild, partType = 'body') {
	if (!glbBuild || !glbBuild.node) return null;
	const gKey = String(gunType || '').toLowerCase();
	if (partType === 'muzzle' && (gKey === 'lynx' || gKey === 'gm6' || gKey === 'gm6_lynx')) {
		const barrel = glbBuild.node.getObjectByName('barrel_5');
		if (barrel) return barrel;
	}
	const names = GUN_ATTACHMENT_ANCHOR_NAMES[gunType] || GUN_ATTACHMENT_ANCHOR_NAMES[gKey] || [];
	for (let i = 0; i < names.length; i++) {
		const found = glbBuild.node.getObjectByName(names[i]);
		if (found) return found;
	}
	for (let i = 0; i < COMMON_ANCHOR_CANDIDATES.length; i++) {
		const found = glbBuild.node.getObjectByName(COMMON_ANCHOR_CANDIDATES[i]);
		if (found) return found;
	}
	return glbBuild.node;
}
if (typeof window !== 'undefined') window.getGunAttachmentAnchor = getGunAttachmentAnchor;

function attachIronSightToGunNode(gunType, group, glbBuild, ironNode) {
	if (!ironNode || !group) return false;
	const anchor = getGunAttachmentAnchor(gunType, glbBuild, 'body');
	if (!anchor) return false;
	if (!ironNode.parent) group.add(ironNode);
	group.updateMatrixWorld(true);
	anchor.attach(ironNode);
	return true;
}
if (typeof window !== 'undefined') window.attachIronSightToGunNode = attachIronSightToGunNode;

/* ======================================================================
PER-WEAPON PART CONFIG
====================================================================== */
const WEAPON_PARTS = {
	mp5k: {
		emptyMag: ['919_mp5_30rnd_empty_mag_2'],
		fullMag:  ['919_mp5_30rnd_mag_3'],
		bolt:     [],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['919_1', '9x19_0', 'Object_4', 'Object_5_1', 'Object_7_1', 'Object_9', 'Object_10'],
		gripParts: ['Object_40'],   // the model's own stubby grip: hidden unless the stubby grip is selected
		gripShowOn: 'stubby',
		stockParts: ['mp5k stock_14'],
		magOutAt: null,
		magInAt:  null
	},
	mp5: {
		emptyMag: [],
		fullMag:  ['Object_8.025'],
		bolt:     ['Object_12', 'Object_13', 'Object_14'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 0.48,
		magInAt:  0.85,
		procDuration: 1.50
	},
	scarl: {
		emptyMag: [],
		fullMag:  ['mag_anim'],
		bolt:     ['bolt_anim'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['shell_anim'],
		magOutAt: 0.65,
		magInAt:  1.05,
		procDuration: 1.90,
		rotX:     -1.7 * Math.PI / 180
	},
	akm: {
		emptyMag: [],
		fullMag:  ['akm_pmag_13', 'Object_30'],
		bolt:     ['akm_boltcarrier_5', 'Object_14'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		stockParts: ['akm_woodstock_11'],
		magOutAt: 0.48,
		magInAt:  0.85,
		procDuration: 2.08,
		rotY:     0
	},
	famas: {
		emptyMag: [],
		fullMag:  ['mag_anim'],
		bolt:     ['bolt_anim'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['shell_anim'],
		magOutAt: 0.65,
		magInAt:  1.05,
		procDuration: 1.95
	},
	barrett: {
		emptyMag: [],
		fullMag:  ['Anim_Mag'],
		bolt:     ['Anim_Bolt'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 1.50,
		magInAt:  1.70,
		reloadSpeed: 1.35,
		rotY:     Math.PI
	},
	deagle: {
		emptyMag: ['deagle 7rnd empty mag_2', 'Object_9', 'Object_10'],
		fullMag:  ['deagle 7rnd mag_3', 'Object_12'],
		bolt:     ['deagle slide_5', 'Object_19'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['50ae_0', '50ae case_1'],
		magOutAt: 0.50,
		magInAt:  0.78,
		procDuration: 2.00
	},
	rpg: {
		emptyMag: [],
		fullMag:  ['missile', 'pCylinder33'],
		bolt:     [],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 0.25,
		magInAt:  1.35,
		procDuration: 1.80,
		rotY:     Math.PI
	},
	AWP: {
		emptyMag: ['762x51_mag_1'],
		fullMag:  ['762x51_mag_empty_2'],
		bolt:     [],
		sights:   [],
		scope:    ['hawke_endurance__9'],
		scopeShowOn: 'sniper',
		hidden:   ['76251_0'],
		magOutAt: null,
		magInAt:  null
	},
	svd: {
		emptyMag: [],
		fullMag:  ['mag'],
		bolt:     ['Object_28'],
		sights:   [],
		scope:    ['Cube.030', 'Cube030', 'scope'],
		scopeShowOn: 'pso1',
		hidden:   ['Cube'],
		magOutAt: 999,
		magInAt:  0,
		procDuration: 2.42,
		rotY:     -Math.PI / 2
	},
	toz34: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['toz34 lock lever_6'],
		barrels:  ['toz34 barrels_2'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: null,
		magInAt:  null,
		procDuration: 2.1
	},
	benellim4: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['m1014 bolt_5'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		stockParts: ['m1014 stock_9'],
		magOutAt: null,
		magInAt:  null,
		procDuration: 3.25
	},
	g17: {
		emptyMag: ['g17 17rnd empty mag_4', 'Object_19', 'Object_20'],
		fullMag:  ['g17 17rnd mag_2', 'Object_12'],
		bolt:     ['g17g5mos slide_0', 'Object_5'],
		sights:   ['g17g5mos cover_8'],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['919_5', '919 case_6'],
		magOutAt: null,
		magInAt:  null,
		procDuration: 2.25
	},
	m249: {
		emptyMag: [],
		fullMag:  ['mag_anim'],
		bolt:     ['bolt_anim'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['shell_anim'],
		stockCutFrac: 0.77,
		magOutAt: 1.0,
		magInAt:  1.6,
		procDuration: 2.6,
		rotX:     0
	},
	uzi: {
		emptyMag: [],
		fullMag:  ['mag_anim'],
		bolt:     ['bolt_anim'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['shell_anim'],
		stockParts: ['stock_anim'],
		magOutAt: 0.6,
		magInAt:  0.95,
		procDuration: 1.6
	},
	revolver: {
		emptyMag: [],
		fullMag:  [],
		bolt:     [],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['speedloader_19', 'speedloader_front_20', 'Object_56', 'Object_77', 'cartridge006_21', 'cartridge007_22', 'cartridge008_23', 'cartridge009_24', 'cartridge010_25', 'cartridge011_26'],
		magOutAt: 0.83,
		magInAt:  2.5,
		procDuration: 3.33,
		rotY:     0,
		rotX:     2 * Math.PI / 180
	},
	aug: {
		emptyMag: [],
		fullMag:  ['Cube.022_0.368'],
		bolt:     ['Cube.022_0.036'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		stockGripParts: [ /^Cube022_(007[1-8]|0095|032[4-9]|03[3-5][0-9]|036[0-7]|0384|048[0-6])$/ ],
		magOutAt: 0.50,
		magInAt:  0.95,
		procDuration: 2.05,
		rotY:     Math.PI / 2
	},
	scarh: {
		emptyMag: [],
		fullMag:  ['mag_anim'],
		bolt:     ['bolt_anim'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['shell_anim'],
		magOutAt: 0.65,
		magInAt:  1.05,
		procDuration: 1.90,
		rotX:     -0.25 * Math.PI / 180
	},
	p90: {
		emptyMag: [],
		fullMag:  ['Object_31'],
		bolt:     ['Object_29.093'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 0.45,
		magInAt:  1.00,
		procDuration: 2.00,
		rotY:     Math.PI / 2
	},
	ump45: {
		emptyMag: [],
		fullMag:  ['Cube039_metal_0', 'Cube.039_metal_0', 'Cube039', 'Cube.039'],
		bolt:     [],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['Cylinder030_Material001_0', 'Cylinder.030_Material.001_0', 'Cylinder030', 'Cylinder.030'],
		magOutAt: 0.45,
		magInAt:  0.90,
		procDuration: 1.85,
		rotY:     Math.PI
	},
	mp5sd: {
		emptyMag: [],
		fullMag:  ['mag_anim'],
		bolt:     ['bolt_anim'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['shell_anim'],
		stockParts: ['stock_anim'],
		magOutAt: 0.45,
		magInAt:  0.85,
		procDuration: 1.70,
		rotX:     0.5 * Math.PI / 180
	},
	fiveseven: {
		emptyMag: [],
		fullMag:  ['Cube.016__0'],
		bolt:     ['Cylinder.011_Material.002_0'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 0.40,
		magInAt:  0.85,
		procDuration: 1.70,
		rotY:     Math.PI / 2
	},
	m9: {
		emptyMag: [],
		fullMag:  ['Magazine_Material.005_0'],
		bolt:     ['Beretta M9_Material.003_0'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 0.40,
		magInAt:  0.85,
		procDuration: 1.75,
		rotY:     Math.PI,
		rotX:     2 * Math.PI / 180
	},
	tec9: {
		emptyMag: [],
		fullMag:  ['mag_anim'],
		bolt:     ['bolt_anim'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['shell_anim'],
		magOutAt: 0.38,
		magInAt:  0.80,
		procDuration: 1.65
	},
	skorpion: {
		emptyMag: [],
		fullMag:  ['Cube004_0', 'Cube.004_0', 'Cube004_0_1', 'Cube004_0_2'],
		bolt:     ['Cube009_0', 'Cube.009_0'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 0.40,
		magInAt:  0.80,
		procDuration: 1.60,
		rotY:     Math.PI / 2
	},
	m1911: {
		emptyMag: ['45acp m45 mag 8rnd empty (colt)_9', '45acp_m45_mag_8rnd_empty_(colt)_9', 'Object_31'],
		fullMag:  ['45acp m45 mag 8rnd (colt)_1', '45acp_m45_mag_8rnd_(colt)_1', 'Object_6'],
		bolt:     ['m45 slide & bolt_2', 'm45_slide_&_bolt_2', 'Object_10'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['45acp_0'],
		magOutAt: 0.67,
		magInAt:  0.92,
		procDuration: 1.88
	},
	spas12: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['bolt_9', 'Object_26'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		stockParts: ['stock_12', 'stock2_11'],
		magOutAt: null,
		magInAt:  null,
		procDuration: 2.20,
		rotX:     -0.5 * Math.PI / 180
	},
	bar: {
		emptyMag: [],
		fullMag:  ['mag_anim'],
		bolt:     ['bolt_anim'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['shell_anim'],
		magOutAt: 0.75,
		magInAt:  1.25,
		procDuration: 2.15,
		rotY:     Math.PI / 2,
		rotX:     -0.9 * Math.PI / 180
	},
	thompson: {
		emptyMag: [],
		fullMag:  ['Object_14.1631', 'Object_19'],
		bolt:     ['Object_15.221'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 0.50,
		magInAt:  1.00,
		procDuration: 2.08,
		rotY:     Math.PI / 2,
		rotX:     0.5 * Math.PI / 180
	},
	g3: {
		emptyMag: [],
		fullMag:  ['Object_13', 'mag_standard_3'],
		bolt:     ['Object_7', 'Object_4', 'Object_5'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['308_7', 'casing_8', 'mag_waffle_4'],
		magOutAt: 0.45,
		magInAt:  0.95,
		procDuration: 2.08,
		rotY:     0
	},
	m16: {
		emptyMag: [],
		fullMag:  ['mag_anim'],
		bolt:     ['bolt_anim'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['shell_anim'],
		stockParts: ['stock_anim', 'stock'],
		stockCutFrac: 0.74,
		magOutAt: 0.65,
		magInAt:  1.05,
		procDuration: 1.95,
		rotY:     0,
		rotX:     0.1 * Math.PI / 180
	},
	mosin: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['Bolt_back_Mosin_Parts_mat_0'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: null,
		magInAt:  null,
		procDuration: 2.30,
		rotY:     0
	},
	g36: {
		emptyMag: [],
		fullMag:  ['Object_37'],
		bolt:     ['Object_29.096', 'Object_35'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		stockCutFrac: 0.76,
		magOutAt: 0.45,
		magInAt:  1.00,
		procDuration: 2.42,
		rotY:     Math.PI / 2
	},
	rpd: {
		emptyMag: [],
		fullMag:  ['mag_anim'],
		bolt:     ['bolt_anim'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['shell_anim'],
		magOutAt: 0.80,
		magInAt:  1.45,
		procDuration: 2.50,
		rotY:     0,
		rotX:     0.2 * Math.PI / 180
	},
	mk14: {
		emptyMag: [],
		fullMag:  ['Magazine_Standard_M1A_Magazines_mat_0'],
		bolt:     ['Charging_Handle_M1A_Body_Parts_mat_0'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		scopeRail: ['Side_Rail_Attachment'],
		hidden:   [],
		stockParts: ['Stock_Sopmod', 'Buffer_Tube'],
		magOutAt: 0.45,
		magInAt:  0.95,
		procDuration: 2.00,
		rotY:     0,
		rotX:     -0.1 * Math.PI / 180
	},
	pkm: {
		emptyMag: [],
		fullMag:  ['mag_anim'],
		bolt:     ['bolt_anim'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['shell_anim'],
		magOutAt: 0.85,
		magInAt:  1.55,
		procDuration: 2.65,
		rotY:     0,
		rotX:     0.5 * Math.PI / 180
	},
	lynx: {
		emptyMag: [],
		fullMag:  ['Object_9'],
		bolt:     ['Object_20', 'Object_22', 'Object_24'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 0.90,
		magInAt:  2.20,
		procDuration: 3.67,
		rotY:     Math.PI / 2
	},
	mcx: {
		emptyMag: ['277 ar-10 mag 30rnd (lancer).001_1'],
		fullMag:  ['277 ar-10 mag empty 30rnd (lancer)_2'],
		bolt:     ['Object_17', 'Object_21'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['277_0'],
		stockParts: ['mcx srock tube_11', 'mcx stock base_12', 'mcx srock butt_13'],
		magOutAt: 0.60,
		magInAt:  0.92,
		procDuration: 1.96,
		rotY:     Math.PI / 2
	},
	marlin1895: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['bolt_slide'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: null,
		magInAt:  null,
		procDuration: 1.20,
		rotY:     Math.PI / 2,
		rotX:     -2.0 * Math.PI / 180
	},
	aa12: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['Object_15'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 2.35,
		magInAt:  3.65,
		durationTrim: 5.30,
		reloadSpeed: 1.65,
		rotY:     Math.PI / 2,
		rotX:     0.5 * Math.PI / 180
	},
	ace32: {
		emptyMag: [],
		fullMag:  ['Object_25'],
		bolt:     ['Object_33'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		stockCutFrac: 0.73,
		magOutAt: 1.15,
		magInAt:  3.92,
		durationTrim: 6.50,
		reloadSpeed: 1.95,
		rotY:     Math.PI / 2,
		rotX:     0.0
	},
	ak109: {
		emptyMag: [],
		fullMag:  ['Object_14318'],
		bolt:     ['Object_17225'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		stockParts: ['Object_14007', 'Object_14.007', 'Object_17344', 'Object_17.344'],
		stockCutFrac: 0.73,
		magOutAt: 0.40,
		magInAt:  1.30,
		reloadSpeed: 1.0,
		rotY:     Math.PI / 2
	},
	m200: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['Cylinder022', 'Cylinder.022'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 2.45,
		magInAt:  3.75,
		durationTrim: 5.40,
		reloadSpeed: 1.55,
		rotY:     Math.PI / 2
	},
	dp28: {
		emptyMag: [],
		fullMag:  [],
		bolt:     [],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 0.30,
		magInAt:  1.80,
		reloadSpeed: 0.78,
		rotY:     0,
		rotX:     Math.PI / 2
	},
	g36c: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['Object_21'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		stockCutFrac: 0.73,
		magOutAt: 0.85,
		magInAt:  2.75,
		durationTrim: 5.15,
		reloadSpeed: 1.65,
		rotY:     Math.PI / 2
	},
	groza1: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['Object_32'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 0.50,
		magInAt:  1.15,
		reloadSpeed: 1.0,
		rotY:     Math.PI / 2
	},
	groza4: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['Object_37'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 0.85,
		magInAt:  2.75,
		durationTrim: 5.15,
		reloadSpeed: 1.65,
		rotY:     Math.PI / 2
	},
	hcar: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['Object_24'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		stockCutFrac: 0.74,
		magOutAt: 0.45,
		magInAt:  1.00,
		reloadSpeed: 1.0,
		rotY:     0,
		rotX:     -0.7 * Math.PI / 180
	},
	hk33: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['Object_23'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 1.10,
		magInAt:  3.95,
		durationTrim: 6.48,
		reloadSpeed: 1.95,
		rotY:     Math.PI / 2,
		rotX:     0.7 * Math.PI / 180
	},
	honeybadger: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['Object_21'],
		sights:   ['Object_29016'],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['Object_12748', 'Object_12749', 'Object_29105', 'Object_29113', 'Object_29875', 'Object_29893', 'Object_291017', 'Object_291028', 'Object_291059', 'Object_291065', 'Object_291077', 'Object_291384', 'Object_291403', 'Object_291436', 'Object_291454', 'Object_291487'],
		magOutAt: 0.18,
		magInAt:  1.25,
		reloadSpeed: 1.0,
		rotY:     Math.PI / 2
	},
	m14: {
		emptyMag: [],
		fullMag:  ['Cylinder007_8'],
		bolt:     ['Cylinder007_5', 'Cylinder007_6'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 0.55,
		magInAt:  1.38,
		reloadSpeed: 1.10,
		rotY:     Math.PI / 2
	},
	m60: {
		emptyMag: [],
		fullMag:  [],
		bolt:     [],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['Cube'],
		magOutAt: 1.15,
		magInAt:  2.45,
		reloadSpeed: 1.15,
		rotY:     Math.PI / 2
	},
	mk47: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['Object_28'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   ['Cylinder'],
		stockCutFrac: 0.74,
		magOutAt: 1.50,
		magInAt:  3.40,
		durationTrim: 6.35,
		reloadSpeed: 1.95,
		rotY:     Math.PI / 2
	},
	sl8: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['Object_28', 'Object_30'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 0.92,
		magInAt:  1.58,
		reloadSpeed: 1.15,
		rotY:     Math.PI / 2,
		rotX:     -0.2 * Math.PI / 180
	},
	trg42: {
		emptyMag: [],
		fullMag:  [],
		bolt:     ['Object_18'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 0.55,
		magInAt:  1.38,
		reloadSpeed: 1.05,
		rotY:     Math.PI / 2
	},
	dsr1: {
		emptyMag: [],
		fullMag:  [],
		bolt:     [],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 1.50,
		magInAt:  4.00,
		reloadSpeed: 1.65,
		rotY:     Math.PI / 2
	},
	vector: {
		emptyMag: [],
		fullMag:  ['Anim_Mag'],
		bolt:     ['Anim_Slide'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		stockCutFrac: 0.65,
		magOutAt: 0.92,
		magInAt:  1.58,
		reloadSpeed: 1.25,
		rotY:     Math.PI / 2
	},
	fnfal: {
		emptyMag: [],
		fullMag:  ['Object_17', 'Object_19', 'Object_20', 'Object_21'],
		bolt:     ['Object_14'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 1.50,
		magInAt:  1.72,
		reloadSpeed: 1.45,
		rotY:     Math.PI / 2,
		rotX:     -0.5 * Math.PI / 180
	},
	l34a1: {
		emptyMag: [],
		fullMag:  ['Object_40', 'Object_41'],
		bolt:     ['Object_32'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 1.50,
		magInAt:  1.72,
		reloadSpeed: 1.45,
		rotY:     Math.PI / 2
	},
	asval: {
		emptyMag: [],
		fullMag:  ['___26_1'],
		bolt:     ['___365_3'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		scopeRail: ['___595_1'],
		hidden:   ['___230_1'],
		stockCutFrac: 0.70,
		magOutAt: 1.50,
		magInAt:  2.25,
		reloadSpeed: 1.95,
		rotY:     Math.PI
	},
	vss: {
		emptyMag: [],
		fullMag:  ['___665_1'],
		bolt:     ['___365_4'],
		sights:   [],
		scope:    ['PSO_1'],
		scopeShowOn: 'pso1',
		hidden:   [],
		magOutAt: 1.50,
		magInAt:  2.25,
		reloadSpeed: 1.95,
		rotY:     Math.PI
	},
	sr3m: {
		emptyMag: [],
		fullMag:  ['___590_1'],
		bolt:     ['___365_1'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		scopeRail: ['___625_1'],
		stockGripParts: ['___574_1'],
		hidden:   [],
		stockCutFrac: 0.71,
		magOutAt: 1.50,
		magInAt:  2.25,
		reloadSpeed: 1.95,
		rotY:     Math.PI
	},
	beryl: {
		emptyMag: [],
		fullMag:  ['Object_31', 'Object_32', 'Object_33', 'Object_34'],
		bolt:     ['Object_29'],
		sights:   [],
		scope:    [],
		scopeShowOn: 'sniper',
		hidden:   [],
		stockCutFrac: 0.74,
		magOutAt: 1.33,
		magInAt:  1.71,
		reloadSpeed: 1.45,
		rotY:     Math.PI / 2
	},
	an94: {
		emptyMag: [],
		fullMag:  ['Object_16', 'Object_21', 'Object_22', 'Object_23', 'Object_24'],
		bolt:     [],
		sights:   [],
		scope:    ['Cube'],
		scopeShowOn: 'sniper',
		hidden:   [],
		magOutAt: 1.55,
		magInAt:  2.85,
		reloadSpeed: 1.85,
		rotY:     Math.PI / 2
	}
};
WEAPON_PARTS['sig_mcx'] = WEAPON_PARTS.mcx;
WEAPON_PARTS['mcx_spear'] = WEAPON_PARTS.mcx;
WEAPON_PARTS['marlin'] = WEAPON_PARTS.marlin1895;
WEAPON_PARTS['marlin_1895'] = WEAPON_PARTS.marlin1895;
WEAPON_PARTS['marlin_1895_gbl'] = WEAPON_PARTS.marlin1895;
WEAPON_PARTS['marlin_1895_sbl'] = WEAPON_PARTS.marlin1895;
WEAPON_PARTS['marlin1895gbl'] = WEAPON_PARTS.marlin1895;
WEAPON_PARTS['marlin1895sbl'] = WEAPON_PARTS.marlin1895;
WEAPON_PARTS['tec-9'] = WEAPON_PARTS.tec9;
WEAPON_PARTS['scar-h'] = WEAPON_PARTS.scarh;
WEAPON_PARTS['five-seven'] = WEAPON_PARTS.fiveseven;
WEAPON_PARTS['ak47'] = WEAPON_PARTS.akm;
WEAPON_PARTS['beretta'] = WEAPON_PARTS.m9;
WEAPON_PARTS['magnum'] = WEAPON_PARTS.revolver;
WEAPON_PARTS['bar_m1918'] = WEAPON_PARTS.bar;
WEAPON_PARTS['barm1918'] = WEAPON_PARTS.bar;
WEAPON_PARTS['mosin_nagant'] = WEAPON_PARTS.mosin;
WEAPON_PARTS['m16a1'] = WEAPON_PARTS.m16;
WEAPON_PARTS['m16a4'] = WEAPON_PARTS.m16;
WEAPON_PARTS['mk14ebr'] = WEAPON_PARTS.mk14;
WEAPON_PARTS['gm6'] = WEAPON_PARTS.lynx;
WEAPON_PARTS['gm6_lynx'] = WEAPON_PARTS.lynx;
WEAPON_PARTS['aa-12'] = WEAPON_PARTS.aa12;
WEAPON_PARTS['ace_32'] = WEAPON_PARTS.ace32;
WEAPON_PARTS['ak-109'] = WEAPON_PARTS.ak109;
WEAPON_PARTS['cheytac_m200'] = WEAPON_PARTS.m200;
WEAPON_PARTS['cheytac'] = WEAPON_PARTS.m200;
WEAPON_PARTS['dp-28'] = WEAPON_PARTS.dp28;
WEAPON_PARTS['groza-1'] = WEAPON_PARTS.groza1;
WEAPON_PARTS['groza'] = WEAPON_PARTS.groza1;
WEAPON_PARTS['groza_4'] = WEAPON_PARTS.groza4;
WEAPON_PARTS['groza-4'] = WEAPON_PARTS.groza4;
WEAPON_PARTS['honey_badger'] = WEAPON_PARTS.honeybadger;
WEAPON_PARTS['mk47_mutant'] = WEAPON_PARTS.mk47;
WEAPON_PARTS['trg-42'] = WEAPON_PARTS.trg42;
WEAPON_PARTS['dsr'] = WEAPON_PARTS.dsr1;
WEAPON_PARTS['dsr-1'] = WEAPON_PARTS.dsr1;
WEAPON_PARTS['dsr_1'] = WEAPON_PARTS.dsr1;
WEAPON_PARTS['kriss_vector'] = WEAPON_PARTS.vector;
WEAPON_PARTS['fn_fal'] = WEAPON_PARTS.fnfal;
WEAPON_PARTS['fal'] = WEAPON_PARTS.fnfal;
WEAPON_PARTS['sterling'] = WEAPON_PARTS.l34a1;
WEAPON_PARTS['as_val'] = WEAPON_PARTS.asval;
WEAPON_PARTS['as-val'] = WEAPON_PARTS.asval;
WEAPON_PARTS['vss_vintorez'] = WEAPON_PARTS.vss;
WEAPON_PARTS['sr-3m'] = WEAPON_PARTS.sr3m;
WEAPON_PARTS['sr3_m'] = WEAPON_PARTS.sr3m;
WEAPON_PARTS['beryl-m762'] = WEAPON_PARTS.beryl;
WEAPON_PARTS['beryl_m762'] = WEAPON_PARTS.beryl;
WEAPON_PARTS['m762'] = WEAPON_PARTS.beryl;
WEAPON_PARTS['an-94'] = WEAPON_PARTS.an94;
WEAPON_PARTS['an_94'] = WEAPON_PARTS.an94;
WEAPON_PARTS['abakan'] = WEAPON_PARTS.an94;

function resolveParts(model, specs) {
	const out = [];
	(specs || []).forEach((spec) => {
		model.traverse((o) => {
			if (o === model) return;
			// GLTFLoader sanitizes node names (whitespace -> '_', [ ] . : / removed), so match the sanitized spec too
			const hit = spec instanceof RegExp ? spec.test(o.name) : (o.name === spec || o.name === spec.replace(/\s/g, '_').replace(/[\[\]\.:\/]/g, ''));
			if (hit && !out.includes(o)) out.push(o);
		});
	});
	return out;
}

const setVisible = (list, v) => list.forEach((o) => { o.visible = v; });

const WEAPON_ALIGN = {
	mp5:       { front: -0.58, top: 0.115, dx: 0, dy: 0, dz: 0 },
	mp5k:      { front: -0.56, top: 0.115, dx: 0, dy: 0, dz: 0 },
	scarl:     { front: -0.72, top: 0.110, dx: 0, dy: 0, dz: 0 },
	scarh:     { front: -0.74, top: 0.110, dx: 0, dy: 0, dz: 0 },
	akm:       { front: -0.78, top: 0.105, dx: 0, dy: 0, dz: 0 },
	famas:     { front: -0.68, top: 0.125, dx: 0, dy: 0, dz: 0 },
	aug:       { front: -0.74, top: 0.120, dx: 0, dy: 0, dz: 0 },
	barrett:   { front: -1.25, top: 0.120, dx: 0, dy: 0, dz: 0 },
	deagle:    { front: -0.145, top: 0.045, dx: 0, dy: 0, dz: 0 },
	m1911:     { front: -0.140, top: 0.043, dx: 0, dy: 0, dz: 0 },
	rpg:       { front: -0.78, top: 0.125, dx: 0, dy: 0, dz: 0 },
	AWP:       { front: -1.10, top: 0.105, dx: 0, dy: 0, dz: 0 },
	svd:       { front: -1.05, top: 0.105, dx: 0, dy: 0, dz: 0 },
	toz34:     { front: -0.95, top: 0.095, dx: 0, dy: 0, dz: 0 },
	benellim4: { front: -0.88, top: 0.100, dx: 0, dy: 0, dz: 0 },
	spas12:    { front: -0.90, top: 0.100, dx: 0, dy: 0, dz: 0 },
	g17:       { front: -0.140, top: 0.0425, dx: 0, dy: 0, dz: 0 },
	fiveseven: { front: -0.110, top: 0.032, dx: 0, dy: 0, dz: 0 },
	m9:        { front: -0.140, top: 0.0425, dx: 0, dy: 0, dz: 0 },
	tec9:      { front: -0.115, top: 0.034, dx: 0, dy: 0, dz: 0 },
	skorpion:  { front: -0.160, top: 0.045, dx: 0, dy: 0, dz: 0 },
	m249:      { front: -0.96, top: 0.130, dx: 0, dy: 0, dz: 0 },
	bar:       { front: -0.92, top: 0.110, dx: 0, dy: 0, dz: 0 },
	uzi:       { front: -0.170, top: 0.0475, dx: 0, dy: 0, dz: 0 },
	p90:       { front: -0.52, top: 0.115, dx: 0, dy: 0, dz: 0 },
	ump45:     { front: -0.65, top: 0.115, dx: 0, dy: 0, dz: 0 },
	mp5sd:     { front: -0.68, top: 0.115, dx: 0, dy: 0, dz: 0 },
	revolver:  { front: -0.145, top: 0.0425, dx: 0, dy: 0, dz: 0 },
	thompson:  { front: -0.70, top: 0.110, dx: 0, dy: 0, dz: 0 },
	g3:        { front: -0.82, top: 0.110, dx: 0, dy: 0, dz: 0 },
	m16:       { front: -0.82, top: 0.125, dx: 0, dy: 0, dz: 0 },
	mosin:     { front: -0.98, top: 0.100, dx: 0, dy: 0, dz: 0 },
	g36:       { front: -0.74, top: 0.125, dx: 0, dy: 0, dz: 0 },
	rpd:       { front: -0.90, top: 0.120, dx: 0, dy: 0, dz: 0 },
	mk14:      { front: -0.82, top: 0.110, dx: 0, dy: 0, dz: 0 },
	pkm:       { front: -0.98, top: 0.125, dx: 0, dy: 0, dz: 0 },
	lynx:       { front: -1.05, top: 0.120, dx: 0, dy: 0, dz: 0 },
	mcx:        { front: -0.78, top: 0.115, dx:  0.0037, dy: 0, dz: 0 },
	marlin1895: { front: -0.94, top: 0.105, dx:  0.0000, dy: 0, dz: 0 },
	aa12:       { front: -0.96, top: 0.120, dx:  0.0001, dy: 0, dz: 0 },
	ace32:      { front: -0.82, top: 0.115, dx: -0.0048, dy: 0, dz: 0 },
	ak109:      { front: -0.88, top: 0.110, dx:  0.0103, dy: 0, dz: 0 },
	m200:       { front: -1.22, top: 0.0552, dx: 0.0183, dy: 0, dz: 0 },
	dp28:       { front: -1.10, top: 0.120, dx:  0.0000, dy: 0, dz: 0 },
	g36c:       { front: -0.72, top: 0.120, dx:  0.0000, dy: 0, dz: 0 },
	groza1:     { front: -0.66, top: 0.130, dx:  0.0140, dy: 0, dz: 0 },
	groza4:     { front: -0.72, top: 0.125, dx:  0.0085, dy: 0, dz: 0 },
	hcar:       { front: -1.02, top: 0.115, dx:  0.0022, dy: 0, dz: 0 },
	hk33:       { front: -0.92, top: 0.115, dx: -0.0003, dy: 0, dz: 0 },
	honeybadger:{ front: -0.68, top: 0.115, dx: -0.0039, dy: 0, dz: 0 },
	m14:        { front: -1.04, top: 0.105, dx:  0.0098, dy: 0, dz: 0 },
	m60:        { front: -1.04, top: 0.125, dx: -0.0804, dy: 0, dz: 0 },
	mk47:       { front: -0.82, top: 0.115, dx:  0.0018, dy: 0, dz: 0 },
	sl8:        { front: -0.98, top: 0.120, dx:  0.0036, dy: 0, dz: 0 },
	trg42:      { front: -1.08, top: 0.115, dx:  0.0097, dy: 0, dz: 0 },
	dsr1:       { front: -1.04, top: 0.115, dx:  0.0285, dy: 0, dz: 0 },
	vector:     { front: -0.62, top: 0.115, dx:  0.0022, dy: 0, dz: 0 },
	fnfal:      { front: -1.08, top: 0.115, dx: -0.0063, dy: 0, dz: 0 },
	l34a1:      { front: -0.84, top: 0.108, dx: -0.0880, dy: 0, dz: 0 },
	asval:      { front: -0.88, top: 0.115, dx:  0.0053, dy: 0, dz: 0 },
	vss:        { front: -0.89, top: 0.115, dx:  0.0023, dy: 0, dz: 0 },
	sr3m:       { front: -0.96, top: 0.115, dx:  0.0042, dy: 0, dz: 0 },
	beryl:      { front: -0.94, top: 0.112, dx:  0.0096, dy: 0, dz: 0 },
	an94:       { front: -0.90, top: 0.112, dx:  0.0076, dy: 0, dz: 0 }
};
WEAPON_ALIGN['sig_mcx'] = WEAPON_ALIGN.mcx;
WEAPON_ALIGN['mcx_spear'] = WEAPON_ALIGN.mcx;
WEAPON_ALIGN['marlin'] = WEAPON_ALIGN.marlin1895;
WEAPON_ALIGN['marlin_1895'] = WEAPON_ALIGN.marlin1895;
WEAPON_ALIGN['marlin_1895_gbl'] = WEAPON_ALIGN.marlin1895;
WEAPON_ALIGN['marlin_1895_sbl'] = WEAPON_ALIGN.marlin1895;
WEAPON_ALIGN['marlin1895gbl'] = WEAPON_ALIGN.marlin1895;
WEAPON_ALIGN['marlin1895sbl'] = WEAPON_ALIGN.marlin1895;
WEAPON_ALIGN['tec-9'] = WEAPON_ALIGN.tec9;
WEAPON_ALIGN['scar-h'] = WEAPON_ALIGN.scarh;
WEAPON_ALIGN['five-seven'] = WEAPON_ALIGN.fiveseven;
WEAPON_ALIGN['ak47'] = WEAPON_ALIGN.akm;
WEAPON_ALIGN['beretta'] = WEAPON_ALIGN.m9;
WEAPON_ALIGN['magnum'] = WEAPON_ALIGN.revolver;
WEAPON_ALIGN['bar_m1918'] = WEAPON_ALIGN.bar;
WEAPON_ALIGN['barm1918'] = WEAPON_ALIGN.bar;
WEAPON_ALIGN['mosin_nagant'] = WEAPON_ALIGN.mosin;
WEAPON_ALIGN['m16a1'] = WEAPON_ALIGN.m16;
WEAPON_ALIGN['m16a4'] = WEAPON_ALIGN.m16;
WEAPON_ALIGN['mk14ebr'] = WEAPON_ALIGN.mk14;
WEAPON_ALIGN['gm6'] = WEAPON_ALIGN.lynx;
WEAPON_ALIGN['gm6_lynx'] = WEAPON_ALIGN.lynx;
WEAPON_ALIGN['aa-12'] = WEAPON_ALIGN.aa12;
WEAPON_ALIGN['ace_32'] = WEAPON_ALIGN.ace32;
WEAPON_ALIGN['ak-109'] = WEAPON_ALIGN.ak109;
WEAPON_ALIGN['cheytac_m200'] = WEAPON_ALIGN.m200;
WEAPON_ALIGN['cheytac'] = WEAPON_ALIGN.m200;
WEAPON_ALIGN['dp-28'] = WEAPON_ALIGN.dp28;
WEAPON_ALIGN['groza-1'] = WEAPON_ALIGN.groza1;
WEAPON_ALIGN['groza'] = WEAPON_ALIGN.groza1;
WEAPON_ALIGN['groza_4'] = WEAPON_ALIGN.groza4;
WEAPON_ALIGN['groza-4'] = WEAPON_ALIGN.groza4;
WEAPON_ALIGN['honey_badger'] = WEAPON_ALIGN.honeybadger;
WEAPON_ALIGN['mk47_mutant'] = WEAPON_ALIGN.mk47;
WEAPON_ALIGN['trg-42'] = WEAPON_ALIGN.trg42;
WEAPON_ALIGN['dsr'] = WEAPON_ALIGN.dsr1;
WEAPON_ALIGN['dsr-1'] = WEAPON_ALIGN.dsr1;
WEAPON_ALIGN['dsr_1'] = WEAPON_ALIGN.dsr1;
WEAPON_ALIGN['kriss_vector'] = WEAPON_ALIGN.vector;
WEAPON_ALIGN['fn_fal'] = WEAPON_ALIGN.fnfal;
WEAPON_ALIGN['fal'] = WEAPON_ALIGN.fnfal;
WEAPON_ALIGN['sterling'] = WEAPON_ALIGN.l34a1;
WEAPON_ALIGN['as_val'] = WEAPON_ALIGN.asval;
WEAPON_ALIGN['as-val'] = WEAPON_ALIGN.asval;
WEAPON_ALIGN['vss_vintorez'] = WEAPON_ALIGN.vss;
WEAPON_ALIGN['sr-3m'] = WEAPON_ALIGN.sr3m;
WEAPON_ALIGN['sr3_m'] = WEAPON_ALIGN.sr3m;
WEAPON_ALIGN['beryl-m762'] = WEAPON_ALIGN.beryl;
WEAPON_ALIGN['beryl_m762'] = WEAPON_ALIGN.beryl;
WEAPON_ALIGN['m762'] = WEAPON_ALIGN.beryl;
WEAPON_ALIGN['an-94'] = WEAPON_ALIGN.an94;
WEAPON_ALIGN['an_94'] = WEAPON_ALIGN.an94;
WEAPON_ALIGN['abakan'] = WEAPON_ALIGN.an94;

function computeWeaponRenderBox(root, skip) {
	const box = new THREE.Box3(), b = new THREE.Box3();
	if (!root) return box;
	root.updateMatrixWorld(true);
	const v = new THREE.Vector3();
	const visit = (o) => {
		if ((skip && skip.has(o)) || o.visible === false) return;
		if (o.isMesh && o.geometry && !o.isSkinnedMesh) {
			if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
			b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
			box.union(b);
		} else if (o.isSkinnedMesh && o.skeleton && o.geometry && o.geometry.attributes.position) {
			o.skeleton.update();
			const pos = o.geometry.attributes.position;
			const step = Math.max(1, Math.floor(pos.count / 400));
			for (let i = 0; i < pos.count; i += step) {
				v.fromBufferAttribute(pos, i);
				if (typeof o.boneTransform === 'function') o.boneTransform(i, v);
				v.applyMatrix4(o.matrixWorld);
				box.expandByPoint(v);
			}
		}
		o.children.forEach(visit);
	};
	visit(root);
	if (box.isEmpty()) box.setFromObject(root);
	return box;
}
if (typeof window !== 'undefined') window.computeWeaponRenderBox = computeWeaponRenderBox;

function alignBox(root, skip) {
	return computeWeaponRenderBox(root, skip);
}

function applyAlign(outer, key) {
	const A = WEAPON_ALIGN[key];
	outer.position.copy(outer.userData.alignBase).add(new THREE.Vector3(A.dx, A.dy, A.dz));
}

function animEndFor(nodes, clips) {
	const names = new Set();
	nodes.forEach((n) => n.traverse((o) => names.add(o.name)));
	let end = 0;
	clips.forEach((c) => c.tracks.forEach((tr) => {
		if (names.has(tr.name.split('.')[0]) && tr.times.length) {
			end = Math.max(end, tr.times[tr.times.length - 1]);
		}
	}));
	return end;
}

/* Converts SkinnedMesh models (SVD, M249, Uzi) into clean static Mesh groups split by bone role */
function extractSkinnedWeapon(gltfScene, key) {
	const root = new THREE.Group();
	const bodyGroup = new THREE.Group(); bodyGroup.name = 'body_anim';
	const magGroup = new THREE.Group(); magGroup.name = 'mag_anim';
	const boltGroup = new THREE.Group(); boltGroup.name = 'bolt_anim';
	const shellGroup = new THREE.Group(); shellGroup.name = 'shell_anim';
	const scopeGroup = new THREE.Group(); scopeGroup.name = 'scope_anim';
	const stockGroup = new THREE.Group(); stockGroup.name = 'stock_anim';
	shellGroup.visible = false;
	root.add(bodyGroup, magGroup, boltGroup, shellGroup, scopeGroup, stockGroup);

	const isSvd = key === 'svd';
	const isScarl = key === 'scarl' || key === 'famas' || key === 'scarh' || key === 'mp5sd' || key === 'tec9' || key === 'bar' || key === 'bar_m1918' || key === 'barm1918' || key === 'rpd';
	const isM16 = key === 'm16' || key === 'm16a1' || key === 'm16a4';

	const skinnedMeshes = [];
	gltfScene.traverse((o) => {
		if (o.isSkinnedMesh && o.geometry && o.skeleton) skinnedMeshes.push(o);
	});

	skinnedMeshes.forEach((sm) => {
		const geo = sm.geometry;
		const jointsAttr = geo.attributes.skinIndex || geo.attributes.JOINTS_0;
		const bones = sm.skeleton.bones;
		const posAttr = geo.attributes.position;
		if (!posAttr) return;

		let targetPosAttr = posAttr;
		let targetNormAttr = geo.attributes.normal;
		if (isSvd || isScarl || isM16) {
			const count = posAttr.count;
			const newPos = new Float32Array(count * 3);
			for (let i = 0; i < count; i++) {
				if (isM16) {
					newPos[i * 3]     = posAttr.getX(i) * 1.15;
					newPos[i * 3 + 1] = posAttr.getZ(i) * 0.22;
					newPos[i * 3 + 2] = posAttr.getY(i);
				} else if (isScarl) {
					newPos[i * 3]     = -posAttr.getY(i);
					newPos[i * 3 + 1] = -posAttr.getZ(i);
					newPos[i * 3 + 2] = posAttr.getX(i);
				} else {
					newPos[i * 3]     = posAttr.getY(i);
					newPos[i * 3 + 1] = posAttr.getZ(i);
					newPos[i * 3 + 2] = posAttr.getX(i);
				}
			}
			targetPosAttr = new THREE.BufferAttribute(newPos, 3);
			if (geo.attributes.normal) {
				const normAttr = geo.attributes.normal;
				const newNorm = new Float32Array(count * 3);
				for (let i = 0; i < count; i++) {
					if (isM16) {
						let nx = normAttr.getX(i) / 1.15;
						let ny = normAttr.getZ(i) / 0.22;
						let nz = normAttr.getY(i);
						const len = Math.hypot(nx, ny, nz) || 1;
						newNorm[i * 3]     = nx / len;
						newNorm[i * 3 + 1] = ny / len;
						newNorm[i * 3 + 2] = nz / len;
					} else if (isScarl) {
						newNorm[i * 3]     = -normAttr.getY(i);
						newNorm[i * 3 + 1] = -normAttr.getZ(i);
						newNorm[i * 3 + 2] = normAttr.getX(i);
					} else {
						newNorm[i * 3]     = normAttr.getY(i);
						newNorm[i * 3 + 1] = normAttr.getZ(i);
						newNorm[i * 3 + 2] = normAttr.getX(i);
					}
				}
				targetNormAttr = new THREE.BufferAttribute(newNorm, 3);
			}
		}

		const addBucketMesh = (indices, targetGroup, meshName) => {
			if (!indices.length) return;
			const subGeo = new THREE.BufferGeometry();
			subGeo.setAttribute('position', targetPosAttr);
			if (targetNormAttr) subGeo.setAttribute('normal', targetNormAttr);
			if (geo.attributes.uv) subGeo.setAttribute('uv', geo.attributes.uv);
			subGeo.setIndex(indices);
			subGeo.computeBoundingBox();
			subGeo.computeBoundingSphere();
			const m = new THREE.Mesh(subGeo, sm.material);
			if (meshName) m.name = meshName;
			if (sm.userData) {
				if (sm.userData.skinDefaultMatKey != null) m.userData.skinDefaultMatKey = sm.userData.skinDefaultMatKey;
				if (sm.userData.skinVariantMatKeys) m.userData.skinVariantMatKeys = Object.assign({}, sm.userData.skinVariantMatKeys);
			}
			targetGroup.add(m);
		};

		const smNameLow = (sm.name || '').trim().toLowerCase();
		if (smNameLow === 'stock' || smNameLow.includes('buttstock')) {
			const allIndices = [];
			const count = geo.index ? geo.index.count : posAttr.count;
			for (let i = 0; i < count; i++) allIndices.push(geo.index ? geo.index.getX(i) : i);
			addBucketMesh(allIndices, stockGroup, sm.name || 'stock_mesh');
			return;
		}

		if (!jointsAttr || !bones || !bones.length) {
			const allIndices = [];
			const count = geo.index ? geo.index.count : posAttr.count;
			for (let i = 0; i < count; i++) allIndices.push(geo.index ? geo.index.getX(i) : i);
			addBucketMesh(allIndices, bodyGroup);
			return;
		}

		const indexAttr = geo.index;
		const triCount = indexAttr ? Math.floor(indexAttr.count / 3) : Math.floor(posAttr.count / 3);
		const buckets = { body: [], mag: [], bolt: [], shell: [], stock: [] };

		for (let t = 0; t < triCount; t++) {
			const i0 = indexAttr ? indexAttr.getX(t * 3) : t * 3;
			const i1 = indexAttr ? indexAttr.getX(t * 3 + 1) : t * 3 + 1;
			const i2 = indexAttr ? indexAttr.getX(t * 3 + 2) : t * 3 + 2;
			const bIdx = jointsAttr.getX(i0);
			const bName = (bones[bIdx] && bones[bIdx].name ? bones[bIdx].name : '').trim().toLowerCase();
			if (bName.startsWith('mag_') || bName.startsWith('magbox') || bName.startsWith('drum') || bName.startsWith('bullets') || bName.startsWith('bulletdoor') || /^b\d+_/.test(bName) || /^bullet\d+_/.test(bName)) {
				buckets.mag.push(i0, i1, i2);
				if (bName.startsWith('b1_') || bName.startsWith('bullet1_')) {
					buckets.shell.push(i0, i1, i2);
				}
			} else if (bName.startsWith('bullet_')) {
				buckets.mag.push(i0, i1, i2);
				buckets.shell.push(i0, i1, i2);
			} else if (bName.startsWith('bolt') || bName.startsWith('charginghandle') || bName.startsWith('chargefold')) {
				buckets.bolt.push(i0, i1, i2);
			} else if (bName.startsWith('stock')) {
				buckets.stock.push(i0, i1, i2);
			} else {
				buckets.body.push(i0, i1, i2);
			}
		}

		addBucketMesh(buckets.body, bodyGroup);
		addBucketMesh(buckets.mag, magGroup);
		addBucketMesh(buckets.bolt, boltGroup);
		addBucketMesh(buckets.shell, shellGroup, 'shell_mesh');
		addBucketMesh(buckets.stock, stockGroup);
	});

	// If SVD, extract the static scope meshes (Cube030 / scope)
	if (isSvd) {
		gltfScene.updateMatrixWorld(true);
		const scopeNode = gltfScene.getObjectByName('Cube030') || gltfScene.getObjectByName('Cube.030');
		if (scopeNode) {
			const normalMatrix = new THREE.Matrix3();
			const v = new THREE.Vector3();
			const n = new THREE.Vector3();
			scopeNode.traverse((o) => {
				if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
				const geo = o.geometry;
				const pos = geo.attributes.position;
				const norm = geo.attributes.normal;
				const count = pos.count;
				const newPos = new Float32Array(count * 3);
				normalMatrix.getNormalMatrix(o.matrixWorld);

				for (let i = 0; i < count; i++) {
					v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
					newPos[i * 3]     = -v.x;
					newPos[i * 3 + 1] = v.y;
					newPos[i * 3 + 2] = v.z;
				}

				const subGeo = new THREE.BufferGeometry();
				subGeo.setAttribute('position', new THREE.BufferAttribute(newPos, 3));
				if (norm) {
					const newNorm = new Float32Array(count * 3);
					for (let i = 0; i < count; i++) {
						n.fromBufferAttribute(norm, i).applyMatrix3(normalMatrix).normalize();
						newNorm[i * 3]     = -n.x;
						newNorm[i * 3 + 1] = n.y;
						newNorm[i * 3 + 2] = n.z;
					}
					subGeo.setAttribute('normal', new THREE.BufferAttribute(newNorm, 3));
				}
				if (geo.attributes.uv) subGeo.setAttribute('uv', geo.attributes.uv.clone());
				if (geo.index) subGeo.setIndex(geo.index.clone());
				subGeo.computeBoundingBox();
				subGeo.computeBoundingSphere();
				const sm = new THREE.Mesh(subGeo, o.material);
				sm.name = o.name;
				if (o.userData) {
					if (o.userData.skinDefaultMatKey != null) sm.userData.skinDefaultMatKey = o.userData.skinDefaultMatKey;
					if (o.userData.skinVariantMatKeys) sm.userData.skinVariantMatKeys = Object.assign({}, o.userData.skinVariantMatKeys);
				}
				scopeGroup.add(sm);
			});
		}
	}

	const animNodesByKey = {
		m16:   { mag: 'Object_13',     bolt: 'bolt',          armatureScale: false },
		scarl: { mag: 'Object_39',                            armatureScale: true },
		scarh: { mag: 'Object_29.138',                        armatureScale: true },
		famas: { mag: 'mag',           bolt: 'Object_23.075', armatureScale: true },
		mp5sd: { mag: 'mag',           bolt: 'Object_29.010', armatureScale: true },
		tec9:  { mag: 'Object_24.001', bolt: 'Object_21',     armatureScale: true },
		bar:   { mag: 'Object_8',      bolt: 'Object_11',     armatureScale: true }
	};
	const animKey = (key === 'm16a1' || key === 'm16a4') ? 'm16'
		: (key === 'bar_m1918' || key === 'barm1918') ? 'bar'
		: (key === 'tec-9') ? 'tec9'
		: key;
	const animCfg = animNodesByKey[animKey];
	if (animCfg) {
		let animScale = 1;
		if (animCfg.armatureScale) {
			const armNode = gltfScene.getObjectByName('Armature');
			animScale = (armNode && armNode.scale && armNode.scale.x > 1) ? armNode.scale.x : 100;
		}
		const wrapAnimatedBucket = (bucketGroup, nodeName) => {
			if (!nodeName || !bucketGroup.children.length) return;
			const inner = new THREE.Group();
			inner.name = (THREE.PropertyBinding && THREE.PropertyBinding.sanitizeNodeName)
				? THREE.PropertyBinding.sanitizeNodeName(nodeName)
				: nodeName;
			let target = inner;
			if (animScale !== 1) {
				bucketGroup.scale.setScalar(animScale);
				const inv = new THREE.Group();
				inv.scale.setScalar(1 / animScale);
				inner.add(inv);
				target = inv;
			}
			while (bucketGroup.children.length) target.add(bucketGroup.children[0]);
			bucketGroup.add(inner);
		};
		wrapAnimatedBucket(magGroup, animCfg.mag);
		wrapAnimatedBucket(boltGroup, animCfg.bolt);
	}

	return root;
}

/* Prepares a GLB whose skinned parts (ammo box + belt) must be played live with the clips authored in the GLB.
   - drops stray helper meshes far away from the weapon
   - three.js applies a skinned mesh node's own transform, glTF (and Blender) ignore it. Move the skinned meshes to the scene root
     with an identity transform + identity bind so they render exactly where the skeleton puts them, like in Blender.
   - rotateY / rotateX turn the model so its muzzle points where buildConfiguredGlb expects it */
/* Bake SkinnedMeshes whose animations drive node transforms rather than bones into regular THREE.Mesh instances. */
function bakeStaticSkinnedMeshes(gltfScene) {
	gltfScene.updateMatrixWorld(true);
	const list = [];
	gltfScene.traverse((o) => { if (o.isSkinnedMesh && o.geometry && o.skeleton) list.push(o); });
	const v = new THREE.Vector3(), n = new THREE.Vector3(), outV = new THREE.Vector3(), outN = new THREE.Vector3();
	const tmp = new THREE.Vector3(), tmpN = new THREE.Vector3();
	const invMeshWorld = new THREE.Matrix4(), skinMat = new THREE.Matrix4(), nrmMat = new THREE.Matrix3();
	list.forEach((sm) => {
		if (!sm.parent) return;
		sm.skeleton.update();
		invMeshWorld.copy(sm.matrixWorld).invert();
		const geom = sm.geometry.clone();
		const pos = geom.attributes.position;
		const nrm = geom.attributes.normal;
		const si = geom.attributes.skinIndex;
		const sw = geom.attributes.skinWeight;
		if (pos && si && sw) {
			const siStep = si.itemSize || 4;
			const swStep = sw.itemSize || 4;
			const swScale = sw.normalized ? ((sw.array instanceof Uint16Array) ? (1 / 65535) : (sw.array instanceof Uint8Array ? (1 / 255) : 1)) : 1;
			const mats = sm.skeleton.bones.map((b, bi) => {
				const m = new THREE.Matrix4().multiplyMatrices(b.matrixWorld, sm.skeleton.boneInverses[bi]);
				m.premultiply(invMeshWorld);
				m.multiply(sm.bindMatrix);
				return m;
			});
			for (let i = 0; i < pos.count; i++) {
				v.fromBufferAttribute(pos, i);
				outV.set(0, 0, 0);
				if (nrm) { n.fromBufferAttribute(nrm, i); outN.set(0, 0, 0); }
				for (let k = 0; k < 4; k++) {
					const w = sw.array[i * swStep + k] * swScale;
					if (w <= 0) continue;
					const j = Math.round(si.array[i * siStep + k]);
					skinMat.copy(mats[j] || mats[0]);
					tmp.copy(v).applyMatrix4(skinMat);
					outV.addScaledVector(tmp, w);
					if (nrm) {
						nrmMat.getNormalMatrix(skinMat);
						tmpN.copy(n).applyMatrix3(nrmMat);
						outN.addScaledVector(tmpN, w);
					}
				}
				pos.setXYZ(i, outV.x, outV.y, outV.z);
				if (nrm && outN.lengthSq() > 1e-10) {
					outN.normalize();
					nrm.setXYZ(i, outN.x, outN.y, outN.z);
				}
			}
			pos.needsUpdate = true;
			if (nrm) nrm.needsUpdate = true;
			geom.deleteAttribute('skinIndex');
			geom.deleteAttribute('skinWeight');
			geom.computeBoundingBox();
			geom.computeBoundingSphere();
		}
		const mesh = new THREE.Mesh(geom, sm.material);
		mesh.name = sm.name;
		mesh.position.copy(sm.position);
		mesh.quaternion.copy(sm.quaternion);
		mesh.scale.copy(sm.scale);
		mesh.castShadow = sm.castShadow;
		mesh.receiveShadow = sm.receiveShadow;
		mesh.visible = sm.visible;
		mesh.frustumCulled = false;
		mesh.userData = Object.assign({}, sm.userData);
		const parent = sm.parent;
		const idx = parent.children.indexOf(sm);
		parent.add(mesh);
		parent.remove(sm);
		if (idx >= 0) {
			parent.children.pop();
			parent.children.splice(idx, 0, mesh);
		}
	});
	return gltfScene;
}

function prepareLiveSkinnedWeapon(gltfScene, rotateY = 0, rotateX = 0) {
	gltfScene.updateMatrixWorld(true);
	const statics = [], skinned = [];
	gltfScene.traverse((o) => {
		if (o.isSkinnedMesh) { skinned.push(o); return; }
		if (!o.isMesh || !o.geometry) return;
		o.geometry.computeBoundingBox();
		const box = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld);
		statics.push({ o, centre: box.getCenter(new THREE.Vector3()), size: box.getSize(new THREE.Vector3()).length() });
	});
	if (statics.length) {
		const main = statics.reduce((a, b) => (b.size > a.size ? b : a));
		statics.forEach((e) => { if (e.centre.distanceTo(main.centre) > main.size * 3 && e.o.parent) e.o.parent.remove(e.o); });
	}
	skinned.forEach((sm) => {
		gltfScene.add(sm); // re-parents
		sm.position.set(0, 0, 0); sm.quaternion.identity(); sm.scale.set(1, 1, 1);
		sm.updateMatrixWorld(true);
		sm.bind(sm.skeleton, new THREE.Matrix4());
		sm.frustumCulled = false;
	});
	const pivot = new THREE.Group();
	pivot.rotation.y = rotateY;
	if (rotateX) pivot.rotation.x = rotateX;
	pivot.add(gltfScene);
	return pivot;
}

/* Object3D.clone() leaves cloned SkinnedMeshes bound to the ORIGINAL bones, so the clone's animation would not deform them: rebind by bone name */
function cloneWeaponModel(template) {
	const model = template.clone(true);
	const bones = {};
	model.traverse((o) => { if (o.isBone) bones[o.name] = o; });
	model.traverse((o) => {
		if (!o.isSkinnedMesh || !o.skeleton) return;
		o.bind(new THREE.Skeleton(o.skeleton.bones.map((b) => bones[b.name] || b), o.skeleton.boneInverses), o.bindMatrix);
		o.frustumCulled = false;
	});
	return model;
}

function setupSingleMaterial(m) {
	if (!m || m.userData._pfMatSetup) return;
	m.userData._pfMatSetup = true;
	m.side = THREE.DoubleSide;
	if (typeof renderer !== 'undefined' && renderer && renderer.outputEncoding !== THREE.sRGBEncoding && m.color) {
		m.color.convertLinearToSRGB();
	}
}

function setupModelMaterials(gltfScene) {
	const seen = new Set();
	gltfScene.traverse((o) => {
		if (!o.isMesh || !o.material || seen.has(o.material)) return;
		seen.add(o.material);
		if (Array.isArray(o.material)) {
			o.material.forEach(setupSingleMaterial);
		} else {
			setupSingleMaterial(o.material);
		}
	});
	return gltfScene;
}

let _skinStudioEnvMap = null;
function getSkinStudioEnvMap() {
	if (_skinStudioEnvMap || typeof document === 'undefined' || typeof THREE === 'undefined') return _skinStudioEnvMap;
	const makeFace = (topHex, midHex, botHex, highlight) => {
		const c = document.createElement('canvas');
		c.width = 64; c.height = 64;
		const ctx = c.getContext('2d');
		const g = ctx.createLinearGradient(0, 0, 0, 64);
		g.addColorStop(0, topHex);
		g.addColorStop(0.48, midHex);
		g.addColorStop(0.52, '#334155');
		g.addColorStop(1, botHex);
		ctx.fillStyle = g;
		ctx.fillRect(0, 0, 64, 64);
		if (highlight) {
			const rg = ctx.createRadialGradient(highlight.x, highlight.y, 2, highlight.x, highlight.y, highlight.r);
			rg.addColorStop(0, 'rgba(255,255,255,0.95)');
			rg.addColorStop(1, 'rgba(255,255,255,0)');
			ctx.fillStyle = rg;
			ctx.fillRect(0, 0, 64, 64);
		}
		return c;
	};
	const px = makeFace('#cbd5e1', '#94a3b8', '#1e293b', { x: 22, y: 18, r: 22 });
	const nx = makeFace('#cbd5e1', '#94a3b8', '#1e293b', { x: 42, y: 20, r: 20 });
	const py = makeFace('#f8fafc', '#e2e8f0', '#cbd5e1', { x: 32, y: 32, r: 28 });
	const ny = makeFace('#1e293b', '#0f172a', '#090d16', null);
	const pz = makeFace('#e2e8f0', '#94a3b8', '#1e293b', { x: 32, y: 16, r: 24 });
	const nz = makeFace('#cbd5e1', '#64748b', '#0f172a', { x: 28, y: 20, r: 18 });
	const tex = new THREE.CubeTexture([px, nx, py, ny, pz, nz]);
	tex.needsUpdate = true;
	_skinStudioEnvMap = tex;
	return _skinStudioEnvMap;
}

function tuneSkinMaterial(mat) {
	if (!mat) return;
	setupSingleMaterial(mat);
	if (mat.userData._pfSkinTuned) return;
	mat.userData._pfSkinTuned = true;
	if (!mat.envMap) {
		const env = getSkinStudioEnvMap();
		if (env) {
			mat.envMap = env;
			mat.envMapIntensity = (mat.metalness != null && mat.metalness > 0.5) ? 1.35 : 0.75;
		}
	}
	if (mat.color && mat.color.r < 0.02 && mat.color.g < 0.02 && mat.color.b < 0.02 && !mat.map) {
		// Pure 0,0,0 matte charcoal loses all edge definition in unshadowed viewmodel/viewer lighting; give subtle sheen
		mat.color.setHex(0x16191f);
		if (mat.roughness == null || mat.roughness > 0.55) mat.roughness = 0.48;
		if (mat.metalness == null || mat.metalness < 0.15) mat.metalness = 0.25;
	}
	mat.needsUpdate = true;
}

function registerWeaponSkinVariants(key, gltf) {
	if (key === 'marlin1895') {
		weaponSkinVariants['marlin1895'] = [
			{ index: 0, id: 'default', name: 'GBL WALNUT' },
			{ index: 1, id: 'sbl_silver', name: 'SBL SILVER' }
		];
		return Promise.resolve();
	}
	if (key === 'marlin1895_sbl') return Promise.resolve();
	const rootExt = (gltf.userData && gltf.userData.gltfExtensions && gltf.userData.gltfExtensions.KHR_materials_variants)
		|| (gltf.parser && gltf.parser.json && gltf.parser.json.extensions && gltf.parser.json.extensions.KHR_materials_variants);

	const skinCarriers = [];
	gltf.scene.traverse((o) => {
		if (o.name && /^skin_carrier$/i.test(o.name.trim())) skinCarriers.push(o);
	});

	if (rootExt && Array.isArray(rootExt.variants) && rootExt.variants.length) {
		const variants = rootExt.variants.map((v, idx) => {
			const id = (v && v.name) ? String(v.name) : ('variant_' + idx);
			return { index: idx, id, name: formatWeaponSkinName(id) };
		});
		weaponSkinVariants[key] = variants;

		const bank = weaponSkinMaterialBank[key] = {};
		const neededMatIndices = new Set();
		let defaultCounter = 0;

		gltf.scene.traverse((o) => {
			if (!o.isMesh) return;
			const defKey = '__default_' + (defaultCounter++);
			bank[defKey] = o.material;
			o.userData.skinDefaultMatKey = defKey;

			const primExt = o.userData && o.userData.gltfExtensions && o.userData.gltfExtensions.KHR_materials_variants;
			if (!primExt || !Array.isArray(primExt.mappings)) return;

			const variantMatKeys = {};
			primExt.mappings.forEach((mapping) => {
				if (!mapping || mapping.material == null || !Array.isArray(mapping.variants)) return;
				const matIdx = mapping.material;
				neededMatIndices.add(matIdx);
				mapping.variants.forEach((vIdx) => {
					const vInfo = variants[vIdx];
					if (vInfo) variantMatKeys[vInfo.id] = String(matIdx);
				});
			});
			if (Object.keys(variantMatKeys).length) {
				o.userData.skinVariantMatKeys = variantMatKeys;
			}
		});

		if (!neededMatIndices.size || !gltf.parser || typeof gltf.parser.getDependency !== 'function') {
			return Promise.resolve();
		}

		const loads = Array.from(neededMatIndices).map((matIdx) =>
			gltf.parser.getDependency('material', matIdx).then((mat) => {
				if (Array.isArray(mat)) mat.forEach(tuneSkinMaterial);
				else tuneSkinMaterial(mat);
				bank[String(matIdx)] = mat;
			}).catch((err) => {
				console.warn(`[skins] could not load material ${matIdx} for ${key}:`, err);
			})
		);
		return Promise.all(loads);
	}

	if (skinCarriers.length) {
		const bank = weaponSkinMaterialBank[key] = {};
		const variants = [{ index: 0, id: 'default', name: 'DEFAULT' }];
		const seenIds = new Set(['default']);
		const carrierMeshSet = new Set();

		skinCarriers.forEach((carrier) => {
			carrier.traverse((o) => {
				carrierMeshSet.add(o);
				if (!o.isMesh || !o.material) return;
				const mats = Array.isArray(o.material) ? o.material : [o.material];
				mats.forEach((mat) => {
					if (!mat) return;
					const rawName = (mat.name || '').trim();
					const id = rawName || ('skin_' + variants.length);
					if (id === 'default' || seenIds.has(id)) return;
					seenIds.add(id);
					tuneSkinMaterial(mat);
					bank[id] = mat;
					variants.push({ index: variants.length, id, name: formatWeaponSkinName(id) });
				});
			});
			if (carrier.parent) carrier.parent.remove(carrier);
		});

		let defaultCounter = 0;
		const variantMatKeys = {};
		variants.forEach((v) => {
			if (v.id !== 'default') variantMatKeys[v.id] = v.id;
		});

		gltf.scene.traverse((o) => {
			if (!o.isMesh || carrierMeshSet.has(o)) return;
			const defKey = '__default_' + (defaultCounter++);
			bank[defKey] = o.material;
			o.userData.skinDefaultMatKey = defKey;
			if (Object.keys(variantMatKeys).length) {
				o.userData.skinVariantMatKeys = Object.assign({}, variantMatKeys);
			}
		});

		weaponSkinVariants[key] = variants;
	}

	return Promise.resolve();
}

function loadAllWeaponModels() {
	const weaponLoadList = [
		{ key: 'm4a1', url: M4A1_MODEL_URL, skinned: false, assign: (s, c) => { m4a1Template = s; m4a1Clips = c; } },
		{ key: 'AWP', url: AWP_MODEL_URL, skinned: false, assign: (s, c) => { AWPTemplate = s; AWPClips = c; } },
		{ key: 'mp5', url: MP5_MODEL_URL, skinned: false, assign: (s, c) => { mp5Template = s; mp5Clips = c; } },
		{ key: 'mp5k', url: MP5K_MODEL_URL, skinned: false, assign: (s, c) => { mp5kTemplate = s; mp5kClips = c; } },
		{ key: 'scarl', url: SCARL_MODEL_URL, skinned: true, assign: (s, c) => { scarlTemplate = s; scarlClips = c; } },
		{ key: 'akm', url: AKM_MODEL_URL, skinned: false, assign: (s, c) => {
			akmTemplate = s;
			const hasNewMagClip = (c || []).some((cl) => cl && cl.name === 'Object_30Action.001');
			akmClips = hasNewMagClip ? (c || []).filter((cl) => cl && cl.name !== 'Object_30Action') : (c || []);
		} },
		{ key: 'famas', url: FAMAS_MODEL_URL, skinned: true, assign: (s, c) => { famasTemplate = s; famasClips = c; } },
		{ key: 'barrett', url: BARRETT_MODEL_URL, skinned: false, assign: (s, c) => { barrettTemplate = s; barrettClips = c; } },
		{ key: 'deagle', url: DEAGLE_MODEL_URL, skinned: false, assign: (s, c) => { deagleTemplate = s; deagleClips = c; } },
		{ key: 'm1911', url: M1911_MODEL_URL, skinned: false, assign: (s, c) => { m1911Template = s; m1911Clips = c; } },
		{ key: 'spas12', url: SPAS12_MODEL_URL, skinned: false, assign: (s, c) => {
			s.traverse((o) => {
				if (!o.isMesh || !o.material || o.material.userData.spasTuned) return;
				o.material.userData.spasTuned = true;
				if (o.material.metalness > 0.45) o.material.metalness = 0.42;
				if (o.material.roughness < 0.44) o.material.roughness = 0.46;
			});
			spas12Template = s; spas12Clips = c;
		} },
		{ key: 'bar', url: BAR_MODEL_URL, skinned: true, assign: (s, c) => { barTemplate = s; barClips = c; } },
		{ key: 'thompson', url: THOMPSON_MODEL_URL, skinned: false, assign: (s, c) => { thompsonTemplate = s; thompsonClips = c; } },
		{ key: 'g3', url: G3_MODEL_URL, skinned: false, assign: (s, c) => { g3Template = s; g3Clips = c; } },
		{ key: 'm16', url: M16_MODEL_URL, skinned: true, assign: (s, c) => { m16Template = s; m16Clips = c; } },
		{ key: 'mosin', url: MOSIN_MODEL_URL, skinned: false, assign: (s, c) => { mosinTemplate = s; mosinClips = c; } },
		{ key: 'g36', url: G36_MODEL_URL, skinned: false, assign: (s, c) => { g36Template = s; g36Clips = c; } },
		{ key: 'rpd', url: RPD_MODEL_URL, skinned: false, prepare: (scene) => prepareLiveSkinnedWeapon(scene, Math.PI / 2), assign: (s, c) => { rpdTemplate = s; rpdClips = c; } },
		{ key: 'mk14', url: MK14_MODEL_URL, skinned: false, assign: (s, c) => { mk14Template = s; mk14Clips = c; } },
		{ key: 'pkm', url: PKM_MODEL_URL, skinned: false, prepare: (scene) => prepareLiveSkinnedWeapon(scene, Math.PI / 2), assign: (s, c) => { pkmTemplate = s; pkmClips = c; } },
		{ key: 'lynx', url: LYNX_MODEL_URL, skinned: false, assign: (s, c) => { lynxTemplate = s; lynxClips = c; } },
		{ key: 'mcx', url: MCX_MODEL_URL, skinned: false, assign: (s, c) => { mcxTemplate = s; mcxClips = c; } },
		{ key: 'marlin1895', url: MARLIN1895_MODEL_URL, skinned: false, assign: (s, c) => { marlin1895Template = s; marlin1895Clips = c; } },
		{ key: 'marlin1895_sbl', url: MARLIN1895_SBL_MODEL_URL, skinned: false, assign: (s, c) => {
			marlin1895SblTemplate = s; marlin1895SblClips = c;
			if (typeof rebuildWeaponMesh === 'function' && currentLoadout && currentLoadout.gun === 'marlin1895' && currentLoadout.skin === 'sbl_silver') rebuildWeaponMesh();
		} },
		{ key: 'aa12', url: AA12_MODEL_URL, skinned: false, prepare: (scene) => prepareLiveSkinnedWeapon(scene, 0), assign: (s, c) => { aa12Template = s; aa12Clips = c; } },
		{ key: 'ace32', url: ACE32_MODEL_URL, skinned: false, prepare: (scene) => prepareLiveSkinnedWeapon(scene, 0), assign: (s, c) => { ace32Template = s; ace32Clips = c; } },
		{ key: 'ak109', url: AK109_MODEL_URL, skinned: false, assign: (s, c) => { ak109Template = s; ak109Clips = c; } },
		{ key: 'm200', url: M200_MODEL_URL, skinned: false, assign: (s, c) => { m200Template = s; m200Clips = c; } },
		{ key: 'dp28', url: DP28_MODEL_URL, skinned: false, prepare: (scene) => bakeStaticSkinnedMeshes(scene), assign: (s, c) => { dp28Template = s; dp28Clips = c; } },
		{ key: 'g36c', url: G36C_MODEL_URL, skinned: false, prepare: (scene) => prepareLiveSkinnedWeapon(scene, 0), assign: (s, c) => { g36cTemplate = s; g36cClips = c; } },
		{ key: 'groza1', url: GROZA1_MODEL_URL, skinned: false, prepare: (scene) => prepareLiveSkinnedWeapon(scene, 0), assign: (s, c) => {
			groza1Template = s;
			const emptyClip = (c || []).filter((cl) => cl && cl.name === 'ReloadEmpty');
			groza1Clips = emptyClip.length ? emptyClip : (c || []);
		} },
		{ key: 'groza4', url: GROZA4_MODEL_URL, skinned: false, prepare: (scene) => prepareLiveSkinnedWeapon(scene, 0), assign: (s, c) => { groza4Template = s; groza4Clips = c; } },
		{ key: 'hcar', url: HCAR_MODEL_URL, skinned: false, prepare: (scene) => prepareLiveSkinnedWeapon(scene, 0), assign: (s, c) => { hcarTemplate = s; hcarClips = c; } },
		{ key: 'hk33', url: HK33_MODEL_URL, skinned: false, prepare: (scene) => prepareLiveSkinnedWeapon(scene, 0), assign: (s, c) => { hk33Template = s; hk33Clips = c; } },
		{ key: 'honeybadger', url: HONEYBADGER_MODEL_URL, skinned: false, prepare: (scene) => {
			const toRemove = [];
			scene.traverse((o) => {
				if (!o.isMesh || !o.geometry) return;
				const pos = o.geometry.attributes && o.geometry.attributes.position;
				if (pos && pos.count <= 4) { toRemove.push(o); return; }
				if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
				if (o.geometry.boundingBox && o.geometry.boundingBox.min.z > 2.0) toRemove.push(o);
			});
			toRemove.forEach((o) => { if (o.parent) o.parent.remove(o); });
			return scene;
		}, assign: (s, c) => { honeybadgerTemplate = s; honeybadgerClips = c; } },
		{ key: 'm14', url: M14_MODEL_URL, skinned: false, prepare: (scene) => prepareLiveSkinnedWeapon(scene, 0), assign: (s, c) => {
			m14Template = s;
			const emptyClip = (c || []).filter((cl) => cl && cl.name === 'ReloadEmpty');
			m14Clips = emptyClip.length ? emptyClip : (c || []);
		} },
		{ key: 'm60', url: M60_MODEL_URL, skinned: false, prepare: (scene) => {
			const toRemove = [];
			scene.traverse((o) => { if (o.name === 'Cube') toRemove.push(o); });
			toRemove.forEach((o) => { if (o.parent) o.parent.remove(o); });
			return prepareLiveSkinnedWeapon(scene, 0);
		}, assign: (s, c) => {
			m60Template = s;
			const emptyClip = (c || []).filter((cl) => cl && cl.name === 'ReloadEmpty');
			m60Clips = emptyClip.length ? emptyClip : (c || []);
		} },
		{ key: 'mk47', url: MK47_MODEL_URL, skinned: false, prepare: (scene) => {
			const cyl = scene.getObjectByName('Cylinder');
			if (cyl && cyl.parent) cyl.parent.remove(cyl);
			return prepareLiveSkinnedWeapon(scene, 0);
		}, assign: (s, c) => { mk47Template = s; mk47Clips = c; } },
		{ key: 'sl8', url: SL8_MODEL_URL, skinned: false, prepare: (scene) => prepareLiveSkinnedWeapon(scene, 0), assign: (s, c) => { sl8Template = s; sl8Clips = c; } },
		{ key: 'trg42', url: TRG42_MODEL_URL, skinned: false, prepare: (scene) => prepareLiveSkinnedWeapon(scene, 0), assign: (s, c) => {
			trg42Template = s;
			const emptyClip = (c || []).filter((cl) => cl && cl.name === 'ReloadEmpty');
			trg42Clips = emptyClip.length ? emptyClip : (c || []);
		} },
		{ key: 'dsr1', url: DSR1_MODEL_URL, skinned: false, prepare: (scene) => {
			const toRemove = [];
			scene.traverse((o) => { if (o.isLight || o.isCamera) toRemove.push(o); });
			toRemove.forEach((o) => { if (o.parent) o.parent.remove(o); });
			return prepareLiveSkinnedWeapon(scene, 0);
		}, assign: (s, c) => { dsr1Template = s; dsr1Clips = c; } },
		{ key: 'vector', url: VECTOR_MODEL_URL, skinned: false, assign: (s, c) => { vectorTemplate = s; vectorClips = c; } },
		{ key: 'fnfal', url: FNFAL_MODEL_URL, skinned: false, prepare: (scene) => {
			const toRemove = [];
			scene.traverse((o) => { if (o.isLight || o.isCamera) toRemove.push(o); });
			toRemove.forEach((o) => { if (o.parent) o.parent.remove(o); });
			return prepareLiveSkinnedWeapon(scene, 0);
		}, assign: (s, c) => { fnfalTemplate = s; fnfalClips = c; } },
		{ key: 'l34a1', url: L34A1_MODEL_URL, skinned: false, prepare: (scene) => {
			const toRemove = [];
			scene.traverse((o) => { if (o.isLight || o.isCamera) toRemove.push(o); });
			toRemove.forEach((o) => { if (o.parent) o.parent.remove(o); });
			return prepareLiveSkinnedWeapon(scene, 0);
		}, assign: (s, c) => { l34a1Template = s; l34a1Clips = c; } },
		{ key: 'asval', url: ASVAL_MODEL_URL, skinned: false, assign: (s, c) => { asvalTemplate = s; asvalClips = c; } },
		{ key: 'vss', url: VSS_MODEL_URL, skinned: false, assign: (s, c) => { vssTemplate = s; vssClips = c; } },
		{ key: 'sr3m', url: SR3M_MODEL_URL, skinned: false, assign: (s, c) => { sr3mTemplate = s; sr3mClips = c; } },
		{ key: 'beryl', url: BERYL_MODEL_URL, skinned: false, prepare: (scene) => {
			const toRemove = [];
			scene.traverse((o) => { if (o.isLight || o.isCamera) toRemove.push(o); });
			toRemove.forEach((o) => { if (o.parent) o.parent.remove(o); });
			return prepareLiveSkinnedWeapon(scene, 0);
		}, assign: (s, c) => { berylTemplate = s; berylClips = c; } },
		{ key: 'an94', url: AN94_MODEL_URL, skinned: false, prepare: (scene) => {
			const toRemove = [];
			scene.traverse((o) => { if (o.isLight || o.isCamera) toRemove.push(o); });
			toRemove.forEach((o) => { if (o.parent) o.parent.remove(o); });
			return prepareLiveSkinnedWeapon(scene, 0);
		}, assign: (s, c) => { an94Template = s; an94Clips = c; } },
		{ key: 'rpg', url: RPG_MODEL_URL, skinned: false, assign: (s, c) => {
			s.traverse((o) => {
				if (!o.isMesh || !o.material || o.material.userData.rpgTuned) return;
				o.material.userData.rpgTuned = true;
				if (o.material.metalness > 0.55) o.material.metalness = 0.45;
				if (o.material.roughness < 0.45) o.material.roughness = 0.48;
			});
			rpgTemplate = s; rpgClips = c;
		} },
		{ key: 'svd', url: SVD_MODEL_URL, skinned: false, assign: (s, c) => { svdTemplate = s; svdClips = c; } },
		{ key: 'toz34', url: TOZ34_MODEL_URL, skinned: false, assign: (s, c) => { toz34Template = s; toz34Clips = c; } },
		{ key: 'benellim4', url: BENELLIM4_MODEL_URL, skinned: false, assign: (s, c) => { benellim4Template = s; benellim4Clips = c; } },
		{ key: 'g17', url: G17_MODEL_URL, skinned: false, assign: (s, c) => { g17Template = s; g17Clips = c; } },
		{ key: 'm249', url: M249_MODEL_URL, skinned: false, prepare: (scene) => prepareLiveSkinnedWeapon(scene, Math.PI / 2), assign: (s, c) => { m249Template = s; m249Clips = c; } },
		{ key: 'uzi', url: UZI_MODEL_URL, skinned: true, assign: (s, c) => { uziTemplate = s; uziClips = c; } },
		{ key: 'revolver', url: REVOLVER_MODEL_URL, skinned: false, assign: (s, c) => { revolverTemplate = s; revolverClips = c; } },
		{ key: 'aug', url: AUG_MODEL_URL, skinned: false, assign: (s, c) => { augTemplate = s; augClips = c; } },
		{ key: 'scarh', url: SCARH_MODEL_URL, skinned: true, assign: (s, c) => { scarhTemplate = s; scarhClips = c; } },
		{ key: 'p90', url: P90_MODEL_URL, skinned: false, assign: (s, c) => { p90Template = s; p90Clips = c; } },
		{ key: 'ump45', url: UMP45_MODEL_URL, skinned: false, assign: (s, c) => { ump45Template = s; ump45Clips = c; } },
		{ key: 'mp5sd', url: MP5SD_MODEL_URL, skinned: true, assign: (s, c) => { mp5sdTemplate = s; mp5sdClips = c; } },
		{ key: 'fiveseven', url: FIVESEVEN_MODEL_URL, skinned: false, assign: (s, c) => { fivesevenTemplate = s; fivesevenClips = c; } },
		{ key: 'm9', url: M9_MODEL_URL, skinned: false, assign: (s, c) => { m9Template = s; m9Clips = c; } },
		{ key: 'tec9', url: TEC9_MODEL_URL, skinned: true, assign: (s, c) => { tec9Template = s; tec9Clips = c; } },
		{ key: 'skorpion', url: SKORPION_MODEL_URL, skinned: false, assign: (s, c) => { skorpionTemplate = s; skorpionClips = c; } },
		{ key: 'bayonet', url: BAYONET_MODEL_URL, skinned: false, assign: (s) => {
			// no environment map in the scene, so a fully metallic material renders almost black: soften it
			s.traverse((o) => {
				if (!o.isMesh || !o.material || o.material.userData.meleeTuned) return;
				o.material.userData.meleeTuned = true;
				if (o.material.metalness > 0.6) o.material.metalness = 0.55;
				if (o.material.color && o.material.color.r > 0.9 && o.material.color.g > 0.9) o.material.color.setHex(0xaab2bd);
			});
			bayonetTemplate = s;
		} },
		{ key: 'karambit', url: KARAMBIT_MODEL_URL, skinned: false, assign: (s) => {
			s.traverse((o) => {
				if (!o.isMesh || !o.material || o.material.userData.meleeTuned) return;
				o.material.userData.meleeTuned = true;
				if (o.material.metalness > 0.24) o.material.metalness = 0.22;
				if (o.material.roughness > 0 && o.material.roughness < 0.42) o.material.roughness = 0.42;
			});
			karambitTemplate = s;
		} }
	];

	// Register all weapon models with AssetLoader
	weaponLoadList.forEach((item) => {
		if (window.AssetLoader) {
			window.AssetLoader.register('models', 'weapon_' + item.key, 'Weapon: ' + item.key.toUpperCase());
		}
	});

	// Register all scope optics with AssetLoader
	Object.keys(SCOPE_MODELS).forEach((type) => {
		if (window.AssetLoader) {
			window.AssetLoader.register('models', 'scope_' + type, 'Optic: ' + type.toUpperCase());
		}
	});

	// Register iron sight attachments with AssetLoader
	Object.keys(IRON_SIGHT_MODELS).forEach((type) => {
		if (window.AssetLoader) {
			window.AssetLoader.register('models', 'iron_' + type, 'Iron Sight: ' + type.toUpperCase());
		}
	});

	// Register all grip attachments with AssetLoader
	Object.keys(GRIP_MODELS).forEach((type) => {
		if (window.AssetLoader) {
			window.AssetLoader.register('models', 'grip_' + type, 'Grip: ' + type.toUpperCase());
		}
	});

	// Register all magazine attachments with AssetLoader
	Object.keys(MAG_MODELS).forEach((type) => {
		if (window.AssetLoader) {
			window.AssetLoader.register('models', 'mag_' + type, 'Magazine: ' + type.toUpperCase());
		}
	});

	weaponLoadList.forEach((item) => {
		const loadWeapon = (attemptsLeft = 2) => {
			gltfLoader.load(item.url, (gltf) => {
				setupModelMaterials(gltf.scene);
				registerWeaponSkinVariants(item.key, gltf).catch((err) => {
					console.warn(`[skins] error registering variants for ${item.key}:`, err);
				}).then(() => {
					const tpl = item.skinned ? extractSkinnedWeapon(gltf.scene, item.key) : (item.prepare ? item.prepare(gltf.scene) : gltf.scene);
					ensureWeaponTemplateUvs(tpl, item.key, gltf.animations || []);
					item.assign(tpl, gltf.animations || []);
					if (typeof rebuildWeaponMesh === 'function' && currentLoadout && currentLoadout.gun === item.key) rebuildWeaponMesh();
					const loadoutScreenEl = document.getElementById('loadout-screen');
					if (loadoutScreenEl && !loadoutScreenEl.classList.contains('hidden')) {
						if (typeof refreshPfLoadoutUI === 'function') refreshPfLoadoutUI();
						else if (typeof updateLoadoutViewer === 'function') updateLoadoutViewer();
					}
					if (window.AssetLoader) {
						window.AssetLoader.recordLoaded('models', 'weapon_' + item.key, 'Weapon: ' + item.key.toUpperCase(), true);
					}
				});
			}, undefined, (err) => {
				if (attemptsLeft > 0) {
					setTimeout(() => loadWeapon(attemptsLeft - 1), 600 * (3 - attemptsLeft));
					return;
				}
				console.warn(`Could not load ${item.key} (${item.url}):`, err);
				if (window.AssetLoader) {
					window.AssetLoader.recordLoaded('models', 'weapon_' + item.key, 'Weapon: ' + item.key.toUpperCase(), false);
				}
			});
		};
		loadWeapon();
	});

	Object.entries(SCOPE_MODELS).forEach(([type, cfg]) => {
		gltfLoader.load(cfg.url, (gltf) => {
			setupModelMaterials(gltf.scene);
			scopeTemplates[type] = gltf.scene;
			if (typeof rebuildWeaponMesh === 'function' && (currentLoadout.scope || 'iron') === type) rebuildWeaponMesh();
			if (window.AssetLoader) {
				window.AssetLoader.recordLoaded('models', 'scope_' + type, 'Optic: ' + type.toUpperCase(), true);
			}
		}, undefined, (err) => {
			console.warn(`[scope] could not load ${cfg.url}; the "${type}" optic will not be drawn.`, err);
			if (window.AssetLoader) {
				window.AssetLoader.recordLoaded('models', 'scope_' + type, 'Optic: ' + type.toUpperCase(), false);
			}
		});
	});

	Object.entries(IRON_SIGHT_MODELS).forEach(([type, cfg]) => {
		gltfLoader.load(cfg.url, (gltf) => {
			setupModelMaterials(gltf.scene);
			gltf.scene.traverse((o) => {
				if (!o.isMesh || !o.material || o.material.userData.ironTuned) return;
				o.material.userData.ironTuned = true;
				if (o.material.metalness > 0.55) o.material.metalness = 0.5;
				if (o.material.roughness < 0.45) o.material.roughness = 0.48;
			});
			ironSightTemplates[type] = gltf.scene;
			if (typeof rebuildWeaponMesh === 'function' && currentLoadout && (currentLoadout.scope || 'iron') === 'iron') rebuildWeaponMesh();
			if (typeof updateLoadoutViewer === 'function' && !document.getElementById('loadout-screen').classList.contains('hidden')) updateLoadoutViewer();
			if (window.AssetLoader) {
				window.AssetLoader.recordLoaded('models', 'iron_' + type, 'Iron Sight: ' + type.toUpperCase(), true);
			}
		}, undefined, (err) => {
			console.warn(`[iron] could not load ${cfg.url}; the "${type}" iron sight will not be drawn.`, err);
			if (window.AssetLoader) {
				window.AssetLoader.recordLoaded('models', 'iron_' + type, 'Iron Sight: ' + type.toUpperCase(), false);
			}
		});
	});

	Object.entries(GRIP_MODELS).forEach(([type, cfg]) => {
		gltfLoader.load(cfg.url, (gltf) => {
			setupModelMaterials(gltf.scene);
			// no environment map in the scene, so a fully metallic material renders almost black: soften it
			gltf.scene.traverse((o) => {
				if (!o.isMesh || !o.material || o.material.userData.gripTuned) return;
				o.material.userData.gripTuned = true;
				if (o.material.metalness > 0.45) o.material.metalness = 0.45;
				if (o.material.roughness < 0.5) o.material.roughness = 0.5;
			});
			gripTemplates[type] = gltf.scene; delete _gripFit[type];
			if (typeof rebuildWeaponMesh === 'function' && (currentLoadout.handle || 'none') === type) rebuildWeaponMesh();
			if (typeof updateLoadoutViewer === 'function' && !document.getElementById('loadout-screen').classList.contains('hidden')) updateLoadoutViewer();
			if (window.AssetLoader) {
				window.AssetLoader.recordLoaded('models', 'grip_' + type, 'Grip: ' + type.toUpperCase(), true);
			}
		}, undefined, (err) => {
			console.warn(`[grip] could not load ${cfg.url}; the "${type}" grip falls back to a simple shape.`, err);
			if (window.AssetLoader) {
				window.AssetLoader.recordLoaded('models', 'grip_' + type, 'Grip: ' + type.toUpperCase(), false);
			}
		});
	});

	Object.entries(MAG_MODELS).forEach(([type, cfg]) => {
		gltfLoader.load(cfg.url, (gltf) => {
			setupModelMaterials(gltf.scene);
			// no environment map in the scene, so a fully metallic material renders almost black: soften it
			gltf.scene.traverse((o) => {
				if (!o.isMesh || !o.material || o.material.userData.magTuned) return;
				o.material.userData.magTuned = true;
				if (o.material.metalness > 0.45) o.material.metalness = 0.45;
				if (o.material.roughness < 0.5) o.material.roughness = 0.5;
			});
			magTemplates[type] = gltf.scene; delete _magFit[type];
			if (typeof rebuildWeaponMesh === 'function' && (currentLoadout.mag || 'standard') === type) rebuildWeaponMesh();
			if (typeof updateLoadoutViewer === 'function' && !document.getElementById('loadout-screen').classList.contains('hidden')) updateLoadoutViewer();
			if (window.AssetLoader) {
				window.AssetLoader.recordLoaded('models', 'mag_' + type, 'Magazine: ' + type.toUpperCase(), true);
			}
		}, undefined, (err) => {
			console.warn(`[mag] could not load ${cfg.url}; the "${type}" magazine falls back to a simple shape.`, err);
			if (window.AssetLoader) {
				window.AssetLoader.recordLoaded('models', 'mag_' + type, 'Magazine: ' + type.toUpperCase(), false);
			}
		});
	});

	// Stream custom 3D gun-skin models in the background (without blocking AssetLoader deploy readiness)
	MODEL_SKIN_ORDER.forEach((skinId) => {
		ensureModelSkinLoaded(skinId);
	});
}

function ensureModelSkinLoaded(skinId, onReady) {
	const def = MODEL_SKIN_DEFS[skinId];
	if (!def) return;
	if (modelSkinTemplates[skinId]) {
		if (typeof onReady === 'function') onReady(skinId);
		return;
	}
	if (modelSkinLoading[skinId]) return;
	modelSkinLoading[skinId] = true;
	const loadSkinGlb = (attemptsLeft = 2) => {
		gltfLoader.load(def.url, (gltf) => {
			setupModelMaterials(gltf.scene);
			modelSkinTemplates[skinId] = gltf.scene;
			modelSkinClips[skinId] = gltf.animations || [];
			modelSkinLoading[skinId] = false;
			if (typeof window !== 'undefined' && window.CaseSystem && typeof window.CaseSystem.invalidateThumb === 'function') {
				window.CaseSystem.invalidateThumb(def.weaponKey, skinId);
			}
			if (typeof rebuildWeaponMesh === 'function' && currentLoadout && canonicalWeaponKeyForSkins(currentLoadout.gun) === def.weaponKey && currentLoadout.skin === skinId) {
				rebuildWeaponMesh();
			}
			const loadoutScreenEl = document.getElementById('loadout-screen');
			if (loadoutScreenEl && !loadoutScreenEl.classList.contains('hidden')) {
				if (typeof refreshPfLoadoutUI === 'function') refreshPfLoadoutUI();
				else if (typeof updateLoadoutViewer === 'function') updateLoadoutViewer();
			}
			if (typeof onReady === 'function') onReady(skinId);
		}, undefined, (err) => {
			if (attemptsLeft > 0) {
				setTimeout(() => loadSkinGlb(attemptsLeft - 1), 600 * (3 - attemptsLeft));
				return;
			}
			modelSkinLoading[skinId] = false;
			console.warn(`[model-skin] could not load ${skinId} (${def.url}):`, err);
		});
	};
	loadSkinGlb();
}
if (typeof window !== 'undefined') {
	if (document.readyState === 'loading') {
		window.addEventListener('DOMContentLoaded', loadAllWeaponModels);
	} else {
		loadAllWeaponModels();
	}
}

/* ======================================================================
WEAPON GLB BUILDERS & ANIMATION CONTROLLERS
====================================================================== */
function buildM4a1Glb(loadout) {
	loadout = loadout || {};
	const model = m4a1Template.clone(true);
	applyWeaponSkinToModel(model, 'm4a1', loadout.skin);
	const find = (n) => model.getObjectByName(n);
	const hideGroupOf = (n) => { const o = find(n); if (o && o.parent) o.parent.visible = false; };
	hideGroupOf('Object_38');
	hideGroupOf('Object_40');
	if (loadout.scope !== 'iron') hideGroupOf('Object_26');
	if (loadout.muzzle !== 'none') hideGroupOf('Object_20');
	if (loadout.stock !== 'standard') hideGroupOf('Object_8');
	const glbMag = (loadout.mag || 'standard') === 'standard';
	const emptyMag = find('Object_32') ? find('Object_32').parent : null;
	const fullMag = find('Object_34') ? find('Object_34').parent : null;
	const mixer = new THREE.AnimationMixer(model);
	let mainAction = null;
	const actions = m4a1Clips.map((clip) => {
		const a = mixer.clipAction(clip);
		a.setLoop(THREE.LoopOnce, 1);
		a.clampWhenFinished = true;
		a.play();
		a.time = clip.duration;
		if (!mainAction || clip.duration > mainAction.getClip().duration) mainAction = a;
		return a;
	});
	mixer.update(0);
	const outer = new THREE.Group();
	outer.scale.setScalar(M4A1_MODEL_SCALE);
	outer.rotation.y = Math.PI / 2;
	model.position.copy(M4A1_ORIGIN).negate();
	outer.add(model);
	const anim = {
		key: 'm4a1',
		mixer, actions, mainAction,
		duration: mainAction ? mainAction.getClip().duration : 0,
		emptyMags: emptyMag ? [emptyMag] : [], fullMags: fullMag ? [fullMag] : [],
		boltNodes: [], barrelNodes: [],
		glbMag, procMag: null, magOutAt: 0.9, magInAt: 1.25,
		reloading: false, procReload: false, procTime: 0, timeScale: 1.0, boltKick: 0, pose: 0
	};
	if (emptyMag) emptyMag.visible = false;
	if (fullMag) fullMag.visible = glbMag;
	return { node: outer, anim };
}

function buildConfiguredGlb(key, template, clips, scale, origin, loadout) {
	loadout = loadout || {};
	const cfg = WEAPON_PARTS[key];
	const model = cloneWeaponModel(template);
	applyWeaponSkinToModel(model, key, loadout.skin);
	const emptyMags = resolveParts(model, cfg.emptyMag);
	const fullMags = resolveParts(model, cfg.fullMag);
	const boltNodes = resolveParts(model, cfg.bolt);
	const barrelNodes = resolveParts(model, cfg.barrels);
	const sights = resolveParts(model, cfg.sights);
	const scopes = resolveParts(model, cfg.scope);
	setVisible(resolveParts(model, cfg.hidden), false);
	if (key === 'mcx') {
		const hasSupp = (loadout.muzzle || 'none') === 'suppressor';
		setVisible(resolveParts(model, ['muzzle']), !hasSupp);
		setVisible(resolveParts(model, ['suppressor']), hasSupp);
		resolveParts(model, ['6.8 slx suppressor_19']).forEach(p => { p.position.x = 4.95; });
	}
	const gripParts = resolveParts(model, cfg.gripParts);
	if (gripParts.length) setVisible(gripParts, (loadout.handle || 'none') === (cfg.gripShowOn || 'stubby'));
	else if (cfg.gripParts) console.warn('[' + key + '] built-in grip part not found: ' + cfg.gripParts.join(', '));
	if (cfg.stockGripParts) {
		const stockGrip = resolveParts(model, cfg.stockGripParts);
		if (stockGrip.length) setVisible(stockGrip, !loadout.handle || loadout.handle === 'none');
	}

	fullMags.forEach((m) => { if (!m.userData.basePos) m.userData.basePos = m.position.clone(); });
	boltNodes.forEach((b) => { if (!b.userData.basePos) b.userData.basePos = b.position.clone(); });
	barrelNodes.forEach((b) => { if (!b.userData.baseRot) b.userData.baseRot = b.rotation.clone(); });

	const scopeKey = loadout.scope || 'iron';
	const hasScopeEquipped = scopeKey !== 'iron' && scopeKey !== 'none';
	if (hasScopeEquipped && key !== 'honeybadger') setVisible(sights, false);
	setVisible(scopes, scopeKey === cfg.scopeShowOn);
	if (cfg.scopeRail) setVisible(resolveParts(model, cfg.scopeRail), hasScopeEquipped);
	const glbMag = (loadout.mag || 'standard') === 'standard';
	const mixer = new THREE.AnimationMixer(model);
	let mainAction = null;
	const actions = (clips || []).map((clip) => {
		const a = mixer.clipAction(clip);
		a.setLoop(THREE.LoopOnce, 1);
		a.clampWhenFinished = true;
		a.play();
		a.time = (key === 'dsr1') ? 0 : clip.duration;
		if (!mainAction || clip.duration > mainAction.getClip().duration) mainAction = a;
		return a;
	});
	mixer.update(0);
	const outer = new THREE.Group();
	outer.scale.setScalar(scale);
	outer.rotation.y = cfg.rotY !== undefined ? cfg.rotY : Math.PI / 2;
	if (cfg.rotX !== undefined) outer.rotation.x = cfg.rotX;
	if (cfg.rotZ !== undefined) outer.rotation.z = cfg.rotZ;
	model.position.copy(origin).negate();
	outer.add(model);

	const clipDuration = mainAction ? mainAction.getClip().duration : (cfg.procDuration || 1.8);
	const effectiveDuration = (cfg && cfg.durationTrim) ? Math.min(clipDuration, cfg.durationTrim) : clipDuration;
	const emptyEnd = animEndFor(emptyMags, clips || []);
	const magOutAt = cfg.magOutAt != null ? cfg.magOutAt : (emptyEnd || effectiveDuration * 0.45);
	const magInAt = cfg.magInAt != null ? cfg.magInAt : magOutAt;

	const anim = {
		key,
		mixer, actions, mainAction, duration: effectiveDuration,
		emptyMags, fullMags, boltNodes, barrelNodes,
		glbMag, procMag: null,
		magOutAt, magInAt,
		hasScope: scopes.length > 0, outer,
		scopeShowOn: cfg.scopeShowOn,
		reloadSpeed: (cfg && cfg.reloadSpeed) ? cfg.reloadSpeed : 1.0,
		reloading: false, procReload: actions.length === 0, procTime: 0, timeScale: 1.0, boltKick: 0, pose: 0
	};
	setVisible(emptyMags, false);
	setVisible(fullMags, glbMag);
	if (key === 'benellim4') {
		anim.shell1 = model.getObjectByName('1270n1_1');
		anim.shell2 = model.getObjectByName('1270n1 case_2');
		if (anim.shell1) { anim.shell1.visible = false; anim.shell1.scale.setScalar(0.5); }
		if (anim.shell2) { anim.shell2.visible = false; anim.shell2.scale.setScalar(0.5); }
		// Tube-fed reload: expose the four one-shot clips and the nodes they drive so
		// game.js can sequence them per shell instead of playing all clips at once.
		// The clips animate the *child* nodes (Object_10 = shell, Object_12 = case,
		// Object_22 = bolt slide, Object_19 = carrier); the named mesh parents above
		// stay static and are only used for visibility.
		anim.shellNode = model.getObjectByName('Object_10');
		anim.caseNode = model.getObjectByName('Object_12');
		anim.boltNode = model.getObjectByName('Object_22');
		anim.carrierNode = model.getObjectByName('Object_19');
		anim.actionByName = {};
		actions.forEach((act) => { anim.actionByName[act.getClip().name] = act; });
		anim.shellClip = anim.actionByName['Object_10Action'] || null;   // shell arcs into the loading port (0.83-2.0s)
		anim.caseClip = anim.actionByName['Object_12Action'] || null;    // spent case (2.5-3.0s)
		anim.boltClip = anim.actionByName['Object_22Action'] || null;    // bolt slide, x 0 -> -1 (open 0-0.5s, close 1.5-2.0s)
		anim.carrierClip = anim.actionByName['Object_19Action'] || null; // carrier lift (2.5-3.25s)
		anim.shellMode = null; // set by the shell-by-shell reload in game.js
		// Underside loading port (in front of the trigger guard) is derived from the model:
		// receiver body + trigger-group nodes. Computed lazily in gunGroup-space metres.
		anim.receiverNode = resolveParts(model, ['m1014 receiver_3'])[0] || null;
		anim.triggerNode = resolveParts(model, ['m1014 trigga_7'])[0] || null;
		anim.loadPort = null;
	}
	if (key === 'toz34') {
		anim.shell1 = model.getObjectByName('1276_0') || model.getObjectByName('Object_4');
		anim.shell2 = model.getObjectByName('1276_1') || model.getObjectByName('12/76_1') || model.getObjectByName('Object_8');
		if (anim.shell1) anim.shell1.visible = false;
		if (anim.shell2) anim.shell2.visible = false;
	}
	if (key === 'lynx') {
		const barrelNode = model.getObjectByName('barrel_5');
		if (barrelNode) {
			barrelNode.userData.basePos = barrelNode.position.clone();
			anim.recoilBarrel = barrelNode;
			anim.barrelRecoilTimer = 0;
		}
	}
	if (key === 'spas12') {
		anim.shutterNode = model.getObjectByName('shutter_8');
		anim.loadPort = null;
	}
	if (key === 'mosin') {
		anim.mosinRlTime = 0;
		anim.mosinShellPhase = null;
		anim.mosinShellTimer = 0;
		anim.mosinShellDur = 0.36;
		anim.receiverNode = model.getObjectByName('Reciever_Mosin_Parts_mat_0');
		anim.loadPort = null;
		anim.duration = (cfg && cfg.procDuration) ? cfg.procDuration : 2.30;
		anim.clipDuration = mainAction ? mainAction.getClip().duration : 1.50;
		actions.forEach((act) => { act.paused = true; });
	}

	if (key === 'marlin1895') {
		anim.marlinRlTime = 0;
		anim.marlinShellPhase = null;
		anim.marlinShellTimer = 0;
		anim.marlinShellDur = 0.36;
		anim.springNode = model.getObjectByName('spring') || model.getObjectByName('body') || null;
		anim.loadPort = null;
		anim.clipDuration = mainAction ? mainAction.getClip().duration : 1.20;
		actions.forEach((act) => { act.paused = true; });
	}
	if (key === 'm200') {
		anim.m200Bolt = model.getObjectByName('Cylinder022') || null;
		if (anim.m200Bolt) {
			anim.m200Bolt.userData.basePos = anim.m200Bolt.position.clone();
			anim.m200Bolt.userData.baseQuat = anim.m200Bolt.quaternion.clone();
		}
	}
	if (key === 'dsr1') {
		anim.dsr1Bolt = model.getObjectByName('bolt_01') || null;
		if (anim.dsr1Bolt) {
			anim.dsr1Bolt.userData.basePos = anim.dsr1Bolt.position.clone();
			anim.dsr1Bolt.userData.baseQuat = anim.dsr1Bolt.quaternion.clone();
		}
	}
	if ((key === 'mcx' && (loadout.muzzle || 'none') === 'suppressor') || key === 'groza4' || key === 'honeybadger' || key === 'asval' || key === 'vss' || key === 'sr3m') {
		outer.userData.builtInSuppressor = true;
	}

	const A = WEAPON_ALIGN[key];
	if (A) {
		outer.position.set(0, 0, 0);
		const skip = new Set(scopes);
		if (key === 'mcx') resolveParts(model, ['suppressor']).forEach((s) => skip.add(s));
		const box = alignBox(outer, skip);
		if (!box.isEmpty()) {
			outer.userData.alignBase = new THREE.Vector3(
				-(box.min.x + box.max.x) / 2,
				A.top - box.max.y,
				A.front - box.min.z
			);
			applyAlign(outer, key);
		}
	}
	if (key === 'honeybadger' && hasScopeEquipped) setVisible(sights, false);
	const stockRemoved = (loadout.stock || 'standard') === 'removed';
	let hidExplicitStock = false;
	if (cfg.stockParts) {
		const stockNodes = resolveParts(model, cfg.stockParts);
		if (stockNodes.length) {
			setVisible(stockNodes, !stockRemoved);
			if (stockRemoved) hidExplicitStock = true;
		}
	}
	if (stockRemoved && cfg.stockCutFrac && (!hidExplicitStock || key === 'ak109')) {
		const trimSkip = new Set([...scopes, ...fullMags, ...emptyMags, ...sights]);
		trimWeaponStockInOuter(outer, cfg.stockCutFrac, trimSkip);
	}
	if (gripParts.length) outer.userData.builtInGrip = cfg.gripShowOn || 'stubby';
	return { node: outer, anim };
}

/* Laser-clean Sutherland-Hodgman rear-stock triangle clipper in standardized aligned gun space
   (the exact space of alignBox(outer): -Z = muzzle, +Z = buttstock, +Y = up).
   Preserves position, normal, uv, skinIndex, and skinWeight so both static Meshes and animated SkinnedMeshes stay intact. */
function trimWeaponStockInOuter(outer, cutFrac, skipSet) {
	if (!outer || !(cutFrac > 0.45 && cutFrac < 0.98)) return false;
	const box = alignBox(outer, skipSet);
	if (!box || box.isEmpty()) return false;
	const spanZ = box.max.z - box.min.z;
	if (!(spanZ > 1e-4)) return false;
	const zCut = box.min.z + spanZ * cutFrac;

	outer.updateMatrixWorld(true);
	const isSkipped = (obj) => {
		if (!skipSet || !skipSet.size) return false;
		let cur = obj;
		while (cur && cur !== outer) {
			if (skipSet.has(cur)) return true;
			cur = cur.parent;
		}
		return false;
	};

	const vA = new THREE.Vector3();
	const meshes = [];
	outer.traverse((o) => {
		if (!o.isMesh || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position || o.visible === false) return;
		if (isSkipped(o)) return;
		meshes.push(o);
	});

	let trimmedAny = false;
	for (const mesh of meshes) {
		const geo = mesh.geometry;
		const posAttr = geo.attributes.position;
		const normAttr = geo.attributes.normal || null;
		const uvAttr = geo.attributes.uv || null;
		const skinIdxAttr = geo.attributes.skinIndex || null;
		const skinWgtAttr = geo.attributes.skinWeight || null;

		const meshToAligned = mesh.matrixWorld;

		// Quick bounding-box reject in aligned gun space
		if (!geo.boundingBox) geo.computeBoundingBox();
		const mb = geo.boundingBox.clone().applyMatrix4(meshToAligned);
		if (mb.max.z <= zCut) continue;
		// Entirely behind zCut -> hide whole mesh cleanly
		if (mb.min.z >= zCut) {
			mesh.visible = false;
			trimmedAny = true;
			continue;
		}

		const idxAttr = geo.index;
		const triCount = idxAttr ? Math.floor(idxAttr.count / 3) : Math.floor(posAttr.count / 3);
		const outPos = [];
		const outNorm = normAttr ? [] : null;
		const outUv = uvAttr ? [] : null;
		const outSIdx = skinIdxAttr ? [] : null;
		const outSWgt = skinWgtAttr ? [] : null;

		const readV = (idx) => {
			const ox = posAttr.getX(idx), oy = posAttr.getY(idx), oz = posAttr.getZ(idx);
			vA.set(ox, oy, oz).applyMatrix4(meshToAligned);
			return {
				p: [ox, oy, oz],
				oz: vA.z,
				n: normAttr ? [normAttr.getX(idx), normAttr.getY(idx), normAttr.getZ(idx)] : null,
				u: uvAttr ? [uvAttr.getX(idx), uvAttr.getY(idx)] : null,
				si: skinIdxAttr ? [skinIdxAttr.getX(idx), skinIdxAttr.getY(idx), skinIdxAttr.getZ(idx), skinIdxAttr.getW(idx)] : null,
				sw: skinWgtAttr ? [skinWgtAttr.getX(idx), skinWgtAttr.getY(idx), skinWgtAttr.getZ(idx), skinWgtAttr.getW(idx)] : null
			};
		};

		const lerpV = (a, b, t) => {
			const p = [a.p[0] + (b.p[0] - a.p[0]) * t, a.p[1] + (b.p[1] - a.p[1]) * t, a.p[2] + (b.p[2] - a.p[2]) * t];
			let n = null;
			if (a.n && b.n) {
				const nx = a.n[0] + (b.n[0] - a.n[0]) * t;
				const ny = a.n[1] + (b.n[1] - a.n[1]) * t;
				const nz = a.n[2] + (b.n[2] - a.n[2]) * t;
				const l = Math.hypot(nx, ny, nz) || 1;
				n = [nx / l, ny / l, nz / l];
			}
			const u = (a.u && b.u) ? [a.u[0] + (b.u[0] - a.u[0]) * t, a.u[1] + (b.u[1] - a.u[1]) * t] : null;
			const src = t < 0.5 ? a : b;
			return { p, oz: zCut, n, u, si: src.si ? src.si.slice() : null, sw: src.sw ? src.sw.slice() : null };
		};

		const pushVert = (v) => {
			outPos.push(v.p[0], v.p[1], v.p[2]);
			if (outNorm && v.n) outNorm.push(v.n[0], v.n[1], v.n[2]);
			if (outUv && v.u) outUv.push(v.u[0], v.u[1]);
			if (outSIdx && v.si) outSIdx.push(v.si[0], v.si[1], v.si[2], v.si[3]);
			if (outSWgt && v.sw) outSWgt.push(v.sw[0], v.sw[1], v.sw[2], v.sw[3]);
		};

		for (let t = 0; t < triCount; t++) {
			const i0 = idxAttr ? idxAttr.getX(t * 3) : t * 3;
			const i1 = idxAttr ? idxAttr.getX(t * 3 + 1) : t * 3 + 1;
			const i2 = idxAttr ? idxAttr.getX(t * 3 + 2) : t * 3 + 2;
			const a = readV(i0), b = readV(i1), c = readV(i2);
			const aIn = a.oz <= zCut, bIn = b.oz <= zCut, cIn = c.oz <= zCut;
			if (aIn && bIn && cIn) {
				pushVert(a); pushVert(b); pushVert(c);
				continue;
			}
			if (!aIn && !bIn && !cIn) continue;
			const poly = [a, b, c];
			const clipped = [];
			for (let e = 0; e < 3; e++) {
				const cur = poly[e], nxt = poly[(e + 1) % 3];
				const curIn = cur.oz <= zCut, nxtIn = nxt.oz <= zCut;
				if (curIn) clipped.push(cur);
				if (curIn !== nxtIn) {
					const denom = nxt.oz - cur.oz;
					const frac = Math.abs(denom) > 1e-8 ? Math.max(0, Math.min(1, (zCut - cur.oz) / denom)) : 0.5;
					clipped.push(lerpV(cur, nxt, frac));
				}
			}
			if (clipped.length === 3) {
				pushVert(clipped[0]); pushVert(clipped[1]); pushVert(clipped[2]);
			} else if (clipped.length === 4) {
				pushVert(clipped[0]); pushVert(clipped[1]); pushVert(clipped[2]);
				pushVert(clipped[0]); pushVert(clipped[2]); pushVert(clipped[3]);
			}
		}

		if (outPos.length === 0) {
			mesh.visible = false;
			trimmedAny = true;
			continue;
		}
		const newGeo = new THREE.BufferGeometry();
		newGeo.setAttribute('position', new THREE.Float32BufferAttribute(outPos, 3));
		if (outNorm) newGeo.setAttribute('normal', new THREE.Float32BufferAttribute(outNorm, 3));
		if (outUv) newGeo.setAttribute('uv', new THREE.Float32BufferAttribute(outUv, 2));
		if (outSIdx) newGeo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(outSIdx, 4));
		if (outSWgt) newGeo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(outSWgt, 4));
		newGeo.computeBoundingBox();
		newGeo.computeBoundingSphere();
		mesh.geometry = newGeo;
		trimmedAny = true;
	}
	return trimmedAny;
}

/* Measure a model node's bounding box expressed in gunGroup-local metres. */
function measureNodeBoxInGunGroup(node) {
	if (!node || typeof gunGroup === 'undefined' || !gunGroup || typeof THREE === 'undefined') return null;
	gunGroup.updateWorldMatrix(true, true);
	const invGun = new THREE.Matrix4().copy(gunGroup.matrixWorld).invert();
	const box = new THREE.Box3(), b = new THREE.Box3(), m = new THREE.Matrix4();
	node.updateWorldMatrix(true, true);
	node.traverse((o) => {
		if (!o.isMesh || !o.geometry || o.visible === false) return;
		if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
		m.multiplyMatrices(invGun, o.matrixWorld);
		b.copy(o.geometry.boundingBox).applyMatrix4(m);
		box.union(b);
	});
	return box.isEmpty() ? null : box;
}

/* Benelli M4 underslung loading port (in front of the trigger guard), derived from the
   receiver body + trigger-group mesh bounds and expressed in gunGroup-local metres.
   The result is cached on anim.loadPort; a stale cache is impossible because the anim
   object is rebuilt with the weapon mesh. Returns null if the nodes are unavailable. */
function computeBenellim4LoadPort(anim) {
	if (!anim) return null;
	if (anim.loadPort) return anim.loadPort;
	if (anim.key !== 'benellim4' || !anim.receiverNode || !anim.triggerNode) return null;
	const rb = measureNodeBoxInGunGroup(anim.receiverNode);
	const tb = measureNodeBoxInGunGroup(anim.triggerNode);
	if (!rb || !tb) return null;
	// x: centre of the receiver underside; y: just inside the receiver's bottom skin;
	// z: a little forward (-Z is toward the muzzle) of the front of the trigger guard.
	anim.loadPort = new THREE.Vector3(
		(rb.min.x + rb.max.x) / 2,
		rb.min.y + 0.004,
		tb.min.z - 0.030
	);
	return anim.loadPort;
}
window.computeBenellim4LoadPort = computeBenellim4LoadPort;

/* Measure the SPAS-12's underside loading gate directly from its shutter_8 mesh. */
function computeSpas12LoadPort(anim) {
	if (!anim) return null;
	if (anim.loadPort) return anim.loadPort;
	if (anim.key !== 'spas12' || !anim.shutterNode) return null;
	const sb = measureNodeBoxInGunGroup(anim.shutterNode);
	if (!sb) return null;
	anim.loadPort = new THREE.Vector3(
		(sb.min.x + sb.max.x) * 0.5,
		sb.min.y + 0.002,
		(sb.min.z + sb.max.z) * 0.5
	);
	return anim.loadPort;
}
window.computeSpas12LoadPort = computeSpas12LoadPort;

/* Measure the Mosin-Nagant's top loading breech directly from its receiver mesh. */
function computeMosinLoadPort(anim) {
	if (!anim) return null;
	if (anim.loadPort) return anim.loadPort;
	if (anim.key !== 'mosin' || !anim.receiverNode) return null;
	const rb = measureNodeBoxInGunGroup(anim.receiverNode);
	if (!rb) return null;
	anim.loadPort = new THREE.Vector3(
		(rb.min.x + rb.max.x) * 0.5,
		rb.max.y - 0.012,
		THREE.MathUtils.lerp(rb.min.z, rb.max.z, 0.48)
	);
	return anim.loadPort;
}
window.computeMosinLoadPort = computeMosinLoadPort;

/* Measure the Marlin 1895's right-side loading gate directly from its spring gate node. */
function computeMarlin1895LoadPort(anim) {
	if (!anim) return null;
	if (anim.loadPort) return anim.loadPort;
	if (anim.key !== 'marlin1895' || !anim.springNode) return null;
	const sb = measureNodeBoxInGunGroup(anim.springNode);
	if (!sb) return null;
	anim.loadPort = new THREE.Vector3(
		sb.max.x + 0.003,
		(sb.min.y + sb.max.y) * 0.5,
		(sb.min.z + sb.max.z) * 0.5
	);
	return anim.loadPort;
}
window.computeMarlin1895LoadPort = computeMarlin1895LoadPort;

function buildAWPGlb(loadout) { return buildConfiguredGlb('AWP', AWPTemplate, AWPClips, AWP_MODEL_SCALE, AWP_ORIGIN, loadout); }
function buildMp5Glb(loadout) { return buildConfiguredGlb('mp5', mp5Template, mp5Clips, MP5_MODEL_SCALE, MP5_ORIGIN, loadout); }
function buildMp5kGlb(loadout) { return buildConfiguredGlb('mp5k', mp5kTemplate, mp5kClips, MP5K_MODEL_SCALE, MP5K_ORIGIN, loadout); }
function buildScarlGlb(loadout) { return buildConfiguredGlb('scarl', scarlTemplate, scarlClips, SCARL_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildScarhGlb(loadout) { return buildConfiguredGlb('scarh', scarhTemplate, scarhClips, SCARH_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildAkmGlb(loadout) { return buildConfiguredGlb('akm', akmTemplate, akmClips, AKM_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildFamasGlb(loadout) { return buildConfiguredGlb('famas', famasTemplate, famasClips, FAMAS_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildAugGlb(loadout) { return buildConfiguredGlb('aug', augTemplate, augClips, AUG_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildP90Glb(loadout) { return buildConfiguredGlb('p90', p90Template, p90Clips, P90_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildUmp45Glb(loadout) { return buildConfiguredGlb('ump45', ump45Template, ump45Clips, UMP45_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildMp5sdGlb(loadout) { return buildConfiguredGlb('mp5sd', mp5sdTemplate, mp5sdClips, MP5SD_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildFivesevenGlb(loadout) { return buildConfiguredGlb('fiveseven', fivesevenTemplate, fivesevenClips, FIVESEVEN_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildM9Glb(loadout) { return buildConfiguredGlb('m9', m9Template, m9Clips, M9_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildTec9Glb(loadout) { return buildConfiguredGlb('tec9', tec9Template, tec9Clips, TEC9_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildSkorpionGlb(loadout) { return buildConfiguredGlb('skorpion', skorpionTemplate, skorpionClips, SKORPION_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildBarrettGlb(loadout) { return buildConfiguredGlb('barrett', barrettTemplate, barrettClips, BARRETT_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildDeagleGlb(loadout) { return buildConfiguredGlb('deagle', deagleTemplate, deagleClips, DEAGLE_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildM1911Glb(loadout) { return buildConfiguredGlb('m1911', m1911Template, m1911Clips, M1911_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildSpas12Glb(loadout) { return buildConfiguredGlb('spas12', spas12Template, spas12Clips, SPAS12_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildBarGlb(loadout) { return buildConfiguredGlb('bar', barTemplate, barClips, BAR_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildThompsonGlb(loadout) { return buildConfiguredGlb('thompson', thompsonTemplate, thompsonClips, THOMPSON_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildG3Glb(loadout) { return buildConfiguredGlb('g3', g3Template, g3Clips, G3_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildM16Glb(loadout) { return buildConfiguredGlb('m16', m16Template, m16Clips, M16_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildMosinGlb(loadout) { return buildConfiguredGlb('mosin', mosinTemplate, mosinClips, MOSIN_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildG36Glb(loadout) { return buildConfiguredGlb('g36', g36Template, g36Clips, G36_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildRpdGlb(loadout) { return buildConfiguredGlb('rpd', rpdTemplate, rpdClips, RPD_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildMk14Glb(loadout) { return buildConfiguredGlb('mk14', mk14Template, mk14Clips, MK14_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildPkmGlb(loadout) { return buildConfiguredGlb('pkm', pkmTemplate, pkmClips, PKM_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildLynxGlb(loadout) { return buildConfiguredGlb('lynx', lynxTemplate, lynxClips, LYNX_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildMcxGlb(loadout) { return buildConfiguredGlb('mcx', mcxTemplate, mcxClips, MCX_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildMarlin1895Glb(loadout) {
	const useSbl = loadout && loadout.skin === 'sbl_silver' && marlin1895SblTemplate;
	return buildConfiguredGlb('marlin1895', useSbl ? marlin1895SblTemplate : marlin1895Template, useSbl ? marlin1895SblClips : marlin1895Clips, MARLIN1895_MODEL_SCALE, ZERO_ORIGIN, loadout);
}
function buildAa12Glb(loadout) { return buildConfiguredGlb('aa12', aa12Template, aa12Clips, AA12_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildAce32Glb(loadout) { return buildConfiguredGlb('ace32', ace32Template, ace32Clips, ACE32_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildAk109Glb(loadout) { return buildConfiguredGlb('ak109', ak109Template, ak109Clips, AK109_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildM200Glb(loadout) { return buildConfiguredGlb('m200', m200Template, m200Clips, M200_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildDp28Glb(loadout) { return buildConfiguredGlb('dp28', dp28Template, dp28Clips, DP28_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildG36cGlb(loadout) { return buildConfiguredGlb('g36c', g36cTemplate, g36cClips, G36C_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildGroza1Glb(loadout) { return buildConfiguredGlb('groza1', groza1Template, groza1Clips, GROZA1_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildGroza4Glb(loadout) { return buildConfiguredGlb('groza4', groza4Template, groza4Clips, GROZA4_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildHcarGlb(loadout) { return buildConfiguredGlb('hcar', hcarTemplate, hcarClips, HCAR_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildHk33Glb(loadout) { return buildConfiguredGlb('hk33', hk33Template, hk33Clips, HK33_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildHoneybadgerGlb(loadout) { return buildConfiguredGlb('honeybadger', honeybadgerTemplate, honeybadgerClips, HONEYBADGER_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildM14Glb(loadout) { return buildConfiguredGlb('m14', m14Template, m14Clips, M14_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildM60Glb(loadout) { return buildConfiguredGlb('m60', m60Template, m60Clips, M60_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildMk47Glb(loadout) { return buildConfiguredGlb('mk47', mk47Template, mk47Clips, MK47_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildSl8Glb(loadout) { return buildConfiguredGlb('sl8', sl8Template, sl8Clips, SL8_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildTrg42Glb(loadout) { return buildConfiguredGlb('trg42', trg42Template, trg42Clips, TRG42_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildDsr1Glb(loadout) { return buildConfiguredGlb('dsr1', dsr1Template, dsr1Clips, DSR1_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildVectorGlb(loadout) { return buildConfiguredGlb('vector', vectorTemplate, vectorClips, VECTOR_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildFnfalGlb(loadout) { return buildConfiguredGlb('fnfal', fnfalTemplate, fnfalClips, FNFAL_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildL34a1Glb(loadout) { return buildConfiguredGlb('l34a1', l34a1Template, l34a1Clips, L34A1_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildAsvalGlb(loadout) { return buildConfiguredGlb('asval', asvalTemplate, asvalClips, ASVAL_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildVssGlb(loadout) { return buildConfiguredGlb('vss', vssTemplate, vssClips, VSS_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildSr3mGlb(loadout) { return buildConfiguredGlb('sr3m', sr3mTemplate, sr3mClips, SR3M_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildBerylGlb(loadout) { return buildConfiguredGlb('beryl', berylTemplate, berylClips, BERYL_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildAn94Glb(loadout) { return buildConfiguredGlb('an94', an94Template, an94Clips, AN94_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildRpgGlb(loadout) { return buildConfiguredGlb('rpg', rpgTemplate, rpgClips, RPG_MODEL_SCALE, ZERO_ORIGIN, loadout); }

/* ======================================================================
RPG MISSILE EXTRACTION (for the flying projectile built in game.js)
====================================================================== */
/* Returns a fresh THREE.Group holding ONLY the RPG model's glTF 'missile'
   subtree, in the same held-weapon frame as buildRpgGlb: outer scale
   RPG_MODEL_SCALE, outer rotation.y = WEAPON_PARTS.rpg.rotY (Math.PI), origin
   recentered on the missile's bounding-box centre. Baked result: ~0.46 m long
   along local Z with the nose pointing towards local -Z.
   Every geometry/material is cloned per call so UX.disposeObject() on the
   projectile can never dispose assets the held RPG template still shares.
   Returns null while the RPG GLB is not loaded (game.js falls back). */
let _rpgMissileProto = null;

function cloneMissileForProjectile(src) {
	const clone = src.clone(true);
	clone.traverse((o) => {
		if (o.geometry) { try { o.geometry = o.geometry.clone(); } catch (e) {} }
		if (o.material) {
			if (Array.isArray(o.material)) {
				o.material = o.material.map((m) => { try { return m.clone(); } catch (e) { return m; } });
			} else {
				try { o.material = o.material.clone(); } catch (e) {}
			}
		}
	});
	return clone;
}

function buildRpgMissilePrototype() {
	if (!rpgTemplate || typeof THREE === 'undefined') return null;
	rpgTemplate.updateMatrixWorld(true);
	const missile = rpgTemplate.getObjectByName('missile');
	if (!missile) return null;
	// Missile's transform relative to the template root, so the RootNode/fbx/node chain is kept.
	const rel = new THREE.Matrix4().multiplyMatrices(
		new THREE.Matrix4().copy(rpgTemplate.matrixWorld).invert(),
		missile.matrixWorld
	);
	const outer = new THREE.Group();
	outer.name = 'rpgMissile';
	outer.scale.setScalar(RPG_MODEL_SCALE);
	outer.rotation.y = (WEAPON_PARTS.rpg && WEAPON_PARTS.rpg.rotY !== undefined) ? WEAPON_PARTS.rpg.rotY : Math.PI;
	const holder = new THREE.Group();
	holder.name = 'rpgMissileHolder';
	holder.applyMatrix4(rel);
	holder.add(missile.clone(true));
	outer.add(holder);
	outer.updateMatrixWorld(true);
	const box = new THREE.Box3().setFromObject(outer);
	if (box.isEmpty()) return null;
	// Recenter on the bbox centre, expressed in outer-local (pre outer-transform) units.
	const center = new THREE.Vector3();
	box.getCenter(center).applyMatrix4(new THREE.Matrix4().copy(outer.matrixWorld).invert());
	holder.position.sub(center);
	outer.updateMatrixWorld(true);
	return outer;
}

function buildRpgMissileMesh() {
	try {
		if (!rpgTemplate || typeof THREE === 'undefined') return null;
		if (!_rpgMissileProto) _rpgMissileProto = buildRpgMissilePrototype();
		if (!_rpgMissileProto) return null;
		return cloneMissileForProjectile(_rpgMissileProto);
	} catch (e) {
		return null;
	}
}
window.buildRpgMissileMesh = buildRpgMissileMesh;

function buildSvdGlb(loadout) { return buildConfiguredGlb('svd', svdTemplate, svdClips, SVD_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildToz34Glb(loadout) { return buildConfiguredGlb('toz34', toz34Template, toz34Clips, TOZ34_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildBenelliM4Glb(loadout) { return buildConfiguredGlb('benellim4', benellim4Template, benellim4Clips, BENELLIM4_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildG17Glb(loadout) { return buildConfiguredGlb('g17', g17Template, g17Clips, G17_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildM249Glb(loadout) { return buildConfiguredGlb('m249', m249Template, m249Clips, M249_MODEL_SCALE, ZERO_ORIGIN, loadout); }
function buildUziGlb(loadout) { return buildConfiguredGlb('uzi', uziTemplate, uziClips, UZI_MODEL_SCALE, ZERO_ORIGIN, loadout); }

function setupRevolverModel(model, anim) {
	if (!model || !anim) return;
	// 1. Speedloader nodes: invisible until reloading
	const speedloaderPartNames = [
		'speedloader_19', 'speedloader_front_20', 'Object_56', 'Object_77',
		'cartridge006_21', 'cartridge007_22', 'cartridge008_23',
		'cartridge009_24', 'cartridge010_25', 'cartridge011_26'
	];
	anim.speedloaderNodes = resolveParts(model, speedloaderPartNames);
	anim.speedloaderNodes.forEach((node) => { node.visible = false; });

	// 2. Chamber bullets: Object_27, Object_31, Object_35, Object_41, Object_45, Object_47
	const bulletSpecs = [
		{ target: 'Object_27', group: 'cartridge_8' },
		{ target: 'Object_31', group: 'cartridge.001_9' },
		{ target: 'Object_35', group: 'cartridge.002_10' },
		{ target: 'Object_41', group: 'cartridge.003_11' },
		{ target: 'Object_45', group: 'cartridge.004_12' },
		{ target: 'Object_47', group: 'cartridge.005_13' }
	];
	anim.chamberBullets = bulletSpecs.map((spec) => {
		const targetNode = model.getObjectByName(spec.target);
		const parentNode = (targetNode && targetNode.parent) ? targetNode.parent : model.getObjectByName(spec.group);
		const groupNodes = [];
		if (targetNode) groupNodes.push(targetNode);
		if (parentNode) {
			if (!groupNodes.includes(parentNode)) groupNodes.push(parentNode);
			parentNode.children.forEach((c) => { if (!groupNodes.includes(c)) groupNodes.push(c); });
		}
		return groupNodes;
	});

	const curClip = (typeof ammoClip !== 'undefined') ? ammoClip : 6;
	updateRevolverBulletsDisplay(anim, curClip);
}

function updateRevolverBulletsDisplay(anim, clipCount) {
	if (!anim || anim.key !== 'revolver' || !anim.chamberBullets) return;
	const count = Math.max(0, Math.min(6, typeof clipCount === 'number' ? clipCount : 6));
	anim.chamberBullets.forEach((nodes, idx) => {
		const isVisible = idx < count;
		nodes.forEach((n) => { if (n) n.visible = isVisible; });
	});
}
window.updateRevolverBulletsDisplay = updateRevolverBulletsDisplay;

function buildRevolverGlb(loadout) {
	const res = buildConfiguredGlb('revolver', revolverTemplate, revolverClips, REVOLVER_MODEL_SCALE, ZERO_ORIGIN, loadout);
	setupRevolverModel(res.node, res.anim);
	return res;
}

/* ======================================================================
MELEE MODELS
The bayonet's orientation is NOT assumed: analyzeMeleeModel() reads the mesh vertices and works out
  - the blade axis (longest principal axis),
  - which end is the tip (the end whose cross-section is smaller),
  - which side is the spine (the side the muzzle ring sticks out on; the sawback is on the same side).
buildMeleeMesh then rotates the knife so the tip points forward (-Z), the spine is up (+Y) and the
cutting edge faces down, scales it to a real-world length and pivots it on the middle of the handle.
====================================================================== */
const MELEE_MODELS = {
	bayonet: {
		length: 0.30,    // overall length in metres, tip to pommel
		gripFrac: 0.80   // centre of the gripping hand as a fraction of the length measured from the tip
	},
	karambit: {
		length: 0.275,   // overall length in metres, curved claw to finger ring
		gripFrac: 0.62,  // handle pivot ahead of the finger ring
		// finger-ring anchor in lower-right viewmodel space; curved claw sweeps cleanly up-left toward center-right
		hip: { x: 0.148, y: -0.095, z: -0.238 }
	}
};

/* ----------------------------------------------------------------------
Knife poses per action. pos is in metres, rot in DEGREES (x, y, z), both relative to the held-weapon origin.
  idle  - doing nothing
  swing - right swing (LMB); the left swing is this same pose mirrored sideways
  heavy - heavy attack / stab (RMB)
The knife blends idle -> action pose -> idle while an attack plays (see updateMeleePose, called from updateMelee).
Live tuning from the browser console with the bayonet equipped (press 3):
  tuneMelee([x, y, z], [rotX, rotY, rotZ], 'idle' | 'swing' | 'heavy')   edits that pose and previews it
  tuneMelee(null, null, 'swingLeft')                                    previews the mirrored left swing
  tuneMelee(null, null, 'idle')                                         back to normal
---------------------------------------------------------------------- */
const MELEE_POSES = {
	idle:  { pos: [0, 0, 0], rot: [30, 200, 180] },
	swing: { pos: [0, 0, 0], rot: [30, 200, 180] },
	heavy: { pos: [0, 0, 0], rot: [30, 200, 180] }
};
let meleePreview = 'idle';

window.tuneMelee = function (pos, rot, which = 'idle') {
	const name = which === 'swingLeft' ? 'swing' : which;
	const p = MELEE_POSES[name];
	if (!p) { console.warn('[melee] unknown pose', which); return; }
	if (which !== 'swingLeft') { if (pos) p.pos = pos; if (rot) p.rot = rot; }
	meleePreview = which;
	console.log('[melee] ' + which + ' =', JSON.stringify(p));
};

/* Blend pose a -> b by k (0..1). mirror flips b sideways (position x, yaw and roll negated, model scaled -1 on x). */
function applyMeleePose(group, a, b, k, mirror) {
	const m = mirror ? -1 : 1, D = Math.PI / 180;
	const wrap = (d) => ((d + 540) % 360) - 180; // shortest way round
	const bp = [b.pos[0] * m, b.pos[1], b.pos[2]];
	const br = [b.rot[0], b.rot[1] * m, b.rot[2] * m];
	group.position.set(
		a.pos[0] + (bp[0] - a.pos[0]) * k,
		a.pos[1] + (bp[1] - a.pos[1]) * k,
		a.pos[2] + (bp[2] - a.pos[2]) * k
	);
	group.rotation.set(
		(a.rot[0] + wrap(br[0] - a.rot[0]) * k) * D,
		(a.rot[1] + wrap(br[1] - a.rot[1]) * k) * D,
		(a.rot[2] + wrap(br[2] - a.rot[2]) * k) * D
	);
	const sx = 1 - 2 * k * (mirror ? 1 : 0); // flips through a thin sliver instead of popping
	group.scale.x = Math.abs(sx) < 0.02 ? (sx < 0 ? -0.02 : 0.02) : sx;
}

/* ----------------------------------------------------------------------
CS2-STYLE KARAMBIT POSES
The karambit group is pivoted on the centre of its finger ring, so a pose is
  p    - ring position offset from the held-weapon anchor, in metres
  tip  - [yawDeg, pitchDeg]: where the blade tip points in view space
         (0,0 = straight ahead; negative yaw = to the left, positive pitch = up)
  face - [yawDeg, pitchDeg]: where the flat of the blade faces
         (0,0 = towards the camera, so the ruby face is shown)
  spin - extra rotation about the blade-flat axis (the finger-ring twirl), radians
The orientation is rebuilt from those two directions, so poses stay readable
instead of being raw Euler triples, and the blade can never roll the wrong way
without the tip/face numbers saying so.
Keyframes are eased with a smoothstep. Times are fractions of the attack.
---------------------------------------------------------------------- */
const KARAMBIT_IDLE_POSE = [0.000, 0.000, 0.000, -28, 18, 158, -16, 0.00]; // pX, pY, pZ, tipYaw, tipPitch, faceYaw, facePitch, spin
const KARAMBIT_TRACKS = {
	// LMB 1 (Light Forehand): snappy right-up wrist cock -> explosive diagonal slash right-to-left -> crisp whip settle.
	forehand: [
		[0.00,  0.000,  0.000,  0.000,  -28,  18, 158, -16,  0.000],
		[0.14,  0.048,  0.036,  0.016,    6,  32, 134, -28,  0.280],
		[0.32, -0.045,  0.020, -0.046,  -56,   4, 168, -24, -0.180],
		[0.45, -0.142, -0.014, -0.032, -104, -14, 198, -32, -0.340],
		[0.62, -0.162, -0.038, -0.006, -118, -22, 206, -38, -0.220],
		[0.82, -0.052, -0.014,  0.002,  -58,   6, 172, -24, -0.060],
		[1.00,  0.000,  0.000,  0.000,  -28,  18, 158, -16,  0.000]
	],
	// LMB 2 (Light Backhand): fast alternating low-left tuck -> razor-quick left-to-right upward diagonal slice -> snap settle.
	backhand: [
		[0.00,  0.000,  0.000,  0.000,  -28,  18, 158, -16,  0.000],
		[0.15, -0.132, -0.022, -0.008, -108, -12, 196, -30, -0.320],
		[0.34, -0.025,  0.014, -0.048,  -36,  10, 156, -20,  0.080],
		[0.48,  0.068,  0.044, -0.024,   18,  28, 122, -28,  0.340],
		[0.64,  0.086,  0.046,  0.004,   28,  30, 116, -30,  0.220],
		[0.83,  0.028,  0.016,  0.004,   -8,  22, 144, -20,  0.060],
		[1.00,  0.000,  0.000,  0.000,  -28,  18, 158, -16,  0.000]
	],
	// RMB (Heavy Hook Stab): high-right coiled overhand claw -> explosive forward inward plunge -> downward rip pull-back -> clean recovery.
	heavy: [
		[0.00,  0.000,  0.000,  0.000,  -28,  18, 158, -16,  0.000],
		[0.20,  0.052,  0.088,  0.036,  -38, -46, 174,  24,  0.420],
		[0.29,  0.044,  0.096,  0.040,  -42, -52, 176,  26,  0.460],
		[0.42, -0.056,  0.014, -0.108,  -78, -58, 186,  22, -0.420],
		[0.56, -0.116, -0.056, -0.044, -108, -26, 202, -16, -0.620],
		[0.78, -0.028, -0.018, -0.006,  -56,   4, 172, -18, -0.140],
		[1.00,  0.000,  0.000,  0.000,  -28,  18, 158, -16,  0.000]
	],
	// F (Inspect): lift into hero frame -> 3 continuous revolutions around finger ring -> weighted overshoot catch -> front & bevel gleam showcase -> settle.
	inspect: [
		[0.00,  0.000,  0.000,  0.000,  -28,  18, 158, -16,   0.000],
		[0.11, -0.038,  0.038,  0.022,  -46,  14, 176,  -6,   0.440],
		[0.17, -0.046,  0.048,  0.028,  -52,  10, 180,  -4,  -1.200],
		[0.36, -0.050,  0.054,  0.026,  -54,  10, 180,  -4,  -9.600],
		[0.55, -0.044,  0.046,  0.030,  -50,  14, 178,  -6, -18.100],
		[0.61, -0.038,  0.044,  0.036,  -44,  22, 170, -10, -19.080],
		[0.68, -0.042,  0.048,  0.034,  -48,  20, 174,  -8, -18.850],
		[0.80, -0.026,  0.038,  0.024,  -36,  24, 142, -26, -18.850],
		[0.90, -0.012,  0.018,  0.010,  -30,  20, 152, -20, -18.850],
		[1.00,  0.000,  0.000,  0.000,  -28,  18, 158, -16, -18.850]
	]
};

// Debug hook: pin an arbitrary pose from the console / capture tooling.
// window.setKarambitPoseOverride({ p:[x,y,z], tip:[yaw,pitch], face:[yaw,pitch], spin:0 })
// window.setKarambitPoseOverride(null) to hand control back to the animation.
let _karambitPoseOverride = null;
window.setKarambitPoseOverride = function (cfg) {
	_karambitPoseOverride = cfg ? [
		cfg.p ? cfg.p[0] : 0, cfg.p ? cfg.p[1] : 0, cfg.p ? cfg.p[2] : 0,
		cfg.tip ? cfg.tip[0] : 0, cfg.tip ? cfg.tip[1] : 0,
		cfg.face ? cfg.face[0] : 0, cfg.face ? cfg.face[1] : 0,
		cfg.spin || 0
	] : null;
	return _karambitPoseOverride;
};

function evalKarambitTrack(keys, u, linearSpin = false) {
	u = Math.min(1, Math.max(0, u));
	let i = 0;
	while (i < keys.length - 2 && u > keys[i + 1][0]) i++;
	const a = keys[i], b = keys[i + 1];
	const span = Math.max(1e-5, b[0] - a[0]);
	const x = Math.min(1, Math.max(0, (u - a[0]) / span));
	const k = x * x * (3 - 2 * x);
	const out = new Array(8);
	for (let n = 1; n <= 7; n++) out[n - 1] = a[n] + (b[n] - a[n]) * k;
	// Keep multi-revolution finger-ring spins smooth and continuous without stopping at mid keyframes
	const useLinSpin = linearSpin && Math.abs(b[8] - a[8]) > 3.5;
	out[7] = a[8] + (b[8] - a[8]) * (useLinSpin ? x : k);
	return out;
}

function blendKarambitPose(idle, other, w) {
	const out = new Array(8);
	for (let i = 0; i < 8; i++) out[i] = idle[i] + (other[i] - idle[i]) * w;
	return out;
}

const _karTmp = { T: new THREE.Vector3(), N: new THREE.Vector3(), Z: new THREE.Vector3(), Y: new THREE.Vector3(), M: new THREE.Matrix4(), Q: new THREE.Quaternion() };
function karambitPoseQuaternion(tipYaw, tipPitch, faceYaw, facePitch) {
	const D = Math.PI / 180;
	const ty = tipYaw * D, tp = tipPitch * D;
	const T = _karTmp.T.set(Math.sin(ty) * Math.cos(tp), Math.sin(tp), -Math.cos(ty) * Math.cos(tp)).normalize();
	const fy = faceYaw * D, fp = facePitch * D;
	const N = _karTmp.N.set(Math.sin(fy) * Math.cos(fp), Math.sin(fp), Math.cos(fy) * Math.cos(fp));
	N.addScaledVector(T, -N.dot(T));
	if (N.lengthSq() < 1e-8) N.set(0, 0, 1);
	N.normalize();
	const Z = _karTmp.Z.copy(T).negate();      // model +Z (pommel side) -> -tip
	const Y = _karTmp.Y.crossVectors(Z, N).normalize(); // model +Y (spine)
	_karTmp.M.makeBasis(N, Y, Z);              // model +X (blade flat) -> face direction
	return _karTmp.Q.setFromRotationMatrix(_karTmp.M);
}

function updateKarambitPose(group) {
	let pose = KARAMBIT_IDLE_POSE;
	let isIdle = false;
	if (_karambitPoseOverride) {
		pose = _karambitPoseOverride;
	} else if (typeof meleeState !== 'undefined' && meleeState.active) {
		const track = meleeState.type === 'stab'
			? KARAMBIT_TRACKS.heavy
			: (meleeState.side < 0 ? KARAMBIT_TRACKS.backhand : KARAMBIT_TRACKS.forehand);
		pose = evalKarambitTrack(track, meleeState.t, false);
	} else if (typeof inspectState !== 'undefined' && inspectState.weight > 0) {
		const w = Math.min(1, Math.max(0, inspectState.weight));
		pose = blendKarambitPose(KARAMBIT_IDLE_POSE, evalKarambitTrack(KARAMBIT_TRACKS.inspect, inspectState.t, true), w);
	} else {
		isIdle = true;
	}
	let px = pose[0], py = pose[1], pz = pose[2];
	let tipY = pose[3], tipP = pose[4], faceY = pose[5], faceP = pose[6], spin = pose[7];
	if (isIdle && !(typeof window !== 'undefined' && window.__viewmodelFreeze)) {
		const t = performance.now() * 0.001;
		py += Math.sin(t * 2.1) * 0.0024;
		px += Math.cos(t * 1.4) * 0.0014;
		tipP += Math.sin(t * 1.8) * 1.1;
		faceY += Math.cos(t * 1.5) * 1.6;
	}
	group.position.set(px, py, pz);
	group.quaternion.copy(karambitPoseQuaternion(tipY, tipP, faceY, faceP));
	const sp = group.userData && group.userData.spinPivot;
	if (sp) sp.rotation.set(spin, 0, 0);
	if (group.userData) group.userData.lastPose = pose;
}

/* Screen-space metrics for the karambit viewmodel (capture/QA tooling). */
window.karambitMetrics = function () {
	if (typeof customGunMesh === 'undefined' || !customGunMesh || !customGunMesh.userData || !customGunMesh.userData.isKarambit) return null;
	const cam = (typeof gunCamera !== 'undefined' && gunCamera) ? gunCamera : camera;
	const vw = window.innerWidth || 1600, vh = window.innerHeight || 900;
	customGunMesh.updateMatrixWorld(true);
	const project = (v) => {
		const p = v.clone().project(cam);
		return { x: (p.x * 0.5 + 0.5) * vw, y: (-p.y * 0.5 + 0.5) * vh, z: p.z };
	};
	const ud = customGunMesh.userData;
	const sp = ud.spinPivot;
	const ringWorld = new THREE.Vector3();
	if (sp) sp.getWorldPosition(ringWorld); else customGunMesh.getWorldPosition(ringWorld);
	const tipWorld = (sp && ud.tipPivotLocal) ? sp.localToWorld(ud.tipPivotLocal.clone()) : customGunMesh.getWorldPosition(new THREE.Vector3());
	const ring = project(ringWorld), tip = project(tipWorld);
	const dx = tip.x - ring.x, dy = tip.y - ring.y;
	const lenPx = Math.hypot(dx, dy);
	return {
		width: vw, height: vh, aspect: +(vw / vh).toFixed(3), gunFov: +cam.fov.toFixed(2),
		ringPx: { x: +ring.x.toFixed(1), y: +ring.y.toFixed(1) },
		tipPx: { x: +tip.x.toFixed(1), y: +tip.y.toFixed(1) },
		ringFrac: { x: +(ring.x / vw).toFixed(3), y: +(ring.y / vh).toFixed(3) },
		tipFrac: { x: +(tip.x / vw).toFixed(3), y: +(tip.y / vh).toFixed(3) },
		bladeAngleDeg: +((Math.atan2(dy, dx) * 180 / Math.PI)).toFixed(1), // 180 = pointing left, -90 = up
		bladeLenPx: +lenPx.toFixed(1),
		bladeLenFracH: +(lenPx / vh).toFixed(3),
		pose: {
			position: [customGunMesh.position.x, customGunMesh.position.y, customGunMesh.position.z],
			tip: ud.lastPose ? [ud.lastPose[3], ud.lastPose[4]] : [0, 0],
			face: ud.lastPose ? [ud.lastPose[5], ud.lastPose[6]] : [0, 0],
			spin: ud.lastPose ? ud.lastPose[7] : 0
		},
		anchor: { x: +gunGroup.position.x.toFixed(3), y: +gunGroup.position.y.toFixed(3), z: +gunGroup.position.z.toFixed(3) },
		states: (typeof meleeState !== 'undefined') ? { meleeActive: meleeState.active, meleeType: meleeState.type, meleeT: +(+meleeState.t).toFixed(3), side: meleeState.side, inspectActive: inspectState.active, inspectT: +(+inspectState.t).toFixed(3), inspectWeight: +(+inspectState.weight).toFixed(3) } : null,
		frozen: !!window.__viewmodelFreeze
	};
};


function updateMeleePose() {
	if (!customGunMesh || !customGunMesh.userData || !customGunMesh.userData.isMelee) return;
	if (customGunMesh.userData.isKarambit) {
		updateKarambitPose(customGunMesh);
		return;
	}
	const sm = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };
	let target = MELEE_POSES.idle, k = 0, mirror = false;
	if (typeof meleeState !== 'undefined' && meleeState.active) {
		const heavy = meleeState.type === 'stab';
		target = heavy ? MELEE_POSES.heavy : MELEE_POSES.swing;
		mirror = !heavy && meleeState.side < 0;
		const t = meleeState.t;
		k = sm(t / 0.25) * (1 - sm((t - 0.65) / 0.35));
	} else if (meleePreview !== 'idle') {
		target = MELEE_POSES[meleePreview === 'swingLeft' ? 'swing' : meleePreview];
		k = 1; mirror = meleePreview === 'swingLeft';
	}
	applyMeleePose(customGunMesh, MELEE_POSES.idle, target, k, mirror);
}

function analyzeMeleeModel(model, gripFrac) {
	model.updateMatrixWorld(true);
	const pts = [], v = new THREE.Vector3();
	model.traverse((o) => {
		if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
		const pos = o.geometry.attributes.position;
		const step = Math.max(1, Math.floor(pos.count / 4000));
		for (let i = 0; i < pos.count; i += step) pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).clone());
	});
	if (pts.length < 30) return null;

	// principal (longest) axis by power iteration on the covariance matrix
	const mean = new THREE.Vector3();
	pts.forEach((p) => mean.add(p));
	mean.divideScalar(pts.length);
	let cxx = 0, cxy = 0, cxz = 0, cyy = 0, cyz = 0, czz = 0;
	pts.forEach((p) => {
		const x = p.x - mean.x, y = p.y - mean.y, z = p.z - mean.z;
		cxx += x * x; cxy += x * y; cxz += x * z; cyy += y * y; cyz += y * z; czz += z * z;
	});
	const cov = new THREE.Matrix3().set(cxx, cxy, cxz, cxy, cyy, cyz, cxz, cyz, czz);
	const e = new THREE.Vector3(1, 0.63, 0.37).normalize();
	for (let i = 0; i < 80; i++) { e.applyMatrix3(cov); if (e.lengthSq() < 1e-20) return null; e.normalize(); }

	const along = (p) => (p.x - mean.x) * e.x + (p.y - mean.y) * e.y + (p.z - mean.z) * e.z;
	let tMin = Infinity, tMax = -Infinity;
	pts.forEach((p) => { const t = along(p); if (t < tMin) tMin = t; if (t > tMax) tMax = t; });
	const L = tMax - tMin;
	if (!(L > 1e-6)) return null;
	const radial = (p, t) => Math.hypot(p.x - mean.x - e.x * t, p.y - mean.y - e.y * t, p.z - mean.z - e.z * t);

	// the tip is the end with the smaller cross-section
	let rLow = 0, rHigh = 0;
	pts.forEach((p) => {
		const t = along(p);
		if (t < tMin + 0.06 * L) rLow = Math.max(rLow, radial(p, t));
		if (t > tMax - 0.06 * L) rHigh = Math.max(rHigh, radial(p, t));
	});
	const tipAtMin = rLow <= rHigh;
	const f = tipAtMin ? e.clone().negate() : e.clone(); // direction pointing out of the tip
	const tipT = tipAtMin ? tMin : tMax;
	const dist = (p) => Math.abs(along(p) - tipT) / L;   // 0 at the tip, 1 at the pommel

	// two axes perpendicular to the blade
	const helper = Math.abs(e.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
	const a = new THREE.Vector3().crossVectors(e, helper).normalize();
	const b = new THREE.Vector3().crossVectors(e, a).normalize();
	const toAB = (p) => {
		const t = along(p);
		const qx = p.x - mean.x - e.x * t, qy = p.y - mean.y - e.y * t, qz = p.z - mean.z - e.z * t;
		return [qx * a.x + qy * a.y + qz * a.z, qx * b.x + qy * b.y + qz * b.z];
	};

	// blade width direction (spine <-> edge): major axis of the cross-section of the plain blade
	let suu = 0, svv = 0, suv = 0;
	pts.forEach((p) => {
		const d = dist(p);
		if (d < 0.08 || d > 0.45) return;
		const [u, w] = toAB(p);
		suu += u * u; svv += w * w; suv += u * w;
	});
	const theta = 0.5 * Math.atan2(2 * suv, suu - svv);
	const width = a.clone().multiplyScalar(Math.cos(theta)).addScaledVector(b, Math.sin(theta)).normalize();

	// spine = the side the muzzle ring / guard sticks out on (it reaches much further than the quillon)
	let wMax = 0, wMin = 0;
	pts.forEach((p) => {
		const d = dist(p);
		if (d < 0.45 || d > 0.72) return;
		const [u, w] = toAB(p);
		const s = u * Math.cos(theta) + w * Math.sin(theta);
		if (s > wMax) wMax = s;
		if (s < wMin) wMin = s;
	});
	const up = width.clone();
	if (-wMin > wMax) up.negate();
	up.addScaledVector(f, -up.dot(f)).normalize();
	const side = new THREE.Vector3().crossVectors(f, up).normalize(); // becomes +X (right)

	// centre of the gripping hand: centroid of a handle slab, so the pivot sits on the handle's own axis
	const grip = new THREE.Vector3(); let n = 0;
	pts.forEach((p) => {
		if (Math.abs(dist(p) - gripFrac) <= 0.07) { grip.add(p); n++; }
	});
	if (n < 5) grip.copy(mean).addScaledVector(f, (0.5 - gripFrac) * L); else grip.divideScalar(n);

	return { f, up, side, L, grip };
}

function buildMeleeMesh(key, loadout) {
	const cfg = MELEE_MODELS[key];
	const group = new THREE.Group();
	group.name = 'model';
	group.userData.isMelee = true;
	const tpl = key === 'bayonet' ? bayonetTemplate : (key === 'karambit' ? karambitTemplate : null);
	if (!cfg || !tpl) return group; // template not loaded yet: rebuildWeaponMesh() runs again once it is

	const model = tpl.clone(true);
	if (loadout && loadout.skin) {
		applyWeaponSkinToModel(model, key, loadout.skin);
	}
	const info = analyzeMeleeModel(model, cfg.gripFrac);
	if (!info) { console.warn('[melee] could not analyse the ' + key + ' mesh'); return group; }

	const inner = new THREE.Group();
	inner.add(model);
	inner.position.copy(info.grip).negate(); // pivot on the middle of the handle

	const holder = new THREE.Group();
	holder.add(inner);
	holder.scale.setScalar(cfg.length / info.L);
	// rows of the rotation: model right -> +X, model spine -> +Y, model tip direction -> -Z
	const { f, up, side } = info;
	const basis = new THREE.Matrix4().set(
		side.x, side.y, side.z, 0,
		up.x, up.y, up.z, 0,
		-f.x, -f.y, -f.z, 0,
		0, 0, 0, 1
	);
	holder.quaternion.setFromRotationMatrix(basis);

	if (key === 'karambit') {
		group.userData.isKarambit = true;
		if (cfg.hip) {
			group.userData.hipX = cfg.hip.x;
			group.userData.hipY = cfg.hip.y;
			group.userData.hipZ = cfg.hip.z;
			group.userData.hipRotX = 0;
		}
		// analyzeMeleeModel's "the tip is the end with the smaller cross-section" heuristic misreads
		// this GLB (the finger-ring end measures smaller than the wide curved claw), so the holder
		// above puts the REAL tip on +Z. Spin the holder 180° about the vertical.
		holder.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));

		const ringObj = holder.getObjectByName('Object_3');
		const ringCentroid = () => {
			const c = new THREE.Vector3();
			if (ringObj && ringObj.geometry && ringObj.geometry.attributes && ringObj.geometry.attributes.position) {
				const rp = ringObj.geometry.attributes.position;
				const rv = new THREE.Vector3();
				let sx = 0, sy = 0, sz = 0;
				for (let ri = 0; ri < rp.count; ri++) {
					rv.fromBufferAttribute(rp, ri).applyMatrix4(ringObj.matrixWorld);
					sx += rv.x; sy += rv.y; sz += rv.z;
				}
				if (rp.count > 0) c.set(sx / rp.count, sy / rp.count, sz / rp.count);
			}
			return c;
		};
		const farthestVertex = () => {
			const p = new THREE.Vector3(), v = new THREE.Vector3();
			let best = -1;
			holder.traverse((o) => {
				if (!o.isMesh || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
				const pos = o.geometry.attributes.position;
				for (let i = 0; i < pos.count; i++) {
					v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
					const d = v.lengthSq();
					if (d > best) { best = d; p.copy(v); }
				}
			});
			return p;
		};
		// Pass 1: put the ring at the origin, measure the real tip, then level the ring->tip chord
		// onto -Z about the blade-plane normal. Now the pose tip yaw/pitch describe the visible
		// claw direction exactly, and the ring stays the spin pivot.
		holder.position.set(0, 0, 0);
		holder.updateMatrixWorld(true);
		const ring0 = ringCentroid();
		holder.position.copy(ring0).negate();
		holder.updateMatrixWorld(true);
		const chord = farthestVertex();
		const chordAngle = Math.atan2(-chord.y, -chord.z);
		holder.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), chordAngle));
		// Pass 2: re-measure with the levelled chord; move the holder so the finger-ring centre is
		// the spin pivot origin. The stored tip then lies on local -Z by construction.
		holder.position.set(0, 0, 0);
		holder.updateMatrixWorld(true);
		const ringCenter = ringCentroid();
		const spinPivot = new THREE.Group();
		spinPivot.name = 'karambitSpinPivot';
		holder.position.copy(ringCenter).negate();
		spinPivot.add(holder);
		group.add(spinPivot);
		group.userData.spinPivot = spinPivot;
		group.userData.holder = holder;
		holder.updateMatrixWorld(true);
		group.userData.tipPivotLocal = farthestVertex();
		updateKarambitPose(group);
	} else {
		group.add(holder);
		applyMeleePose(group, MELEE_POSES.idle, MELEE_POSES.idle, 0, false);
	}
	return group;
}

function buildModelSkinGlb(skinId, loadout) {
	loadout = loadout || {};
	const def = MODEL_SKIN_DEFS[skinId];
	const template = modelSkinTemplates[skinId];
	if (!def || !template) return null;
	const cfg = def.parts || {};
	const clips = modelSkinClips[skinId] || [];
	const model = cloneWeaponModel(template);
	const emptyMags = resolveParts(model, cfg.emptyMag);
	const fullMags = resolveParts(model, cfg.fullMag);
	const boltNodes = resolveParts(model, cfg.bolt);
	const barrelNodes = resolveParts(model, cfg.barrels);
	const sights = resolveParts(model, cfg.sights);
	const scopes = resolveParts(model, cfg.scope);
	setVisible(resolveParts(model, cfg.hidden), false);

	fullMags.forEach((m) => { if (!m.userData.basePos) m.userData.basePos = m.position.clone(); });
	boltNodes.forEach((b) => { if (!b.userData.basePos) b.userData.basePos = b.position.clone(); });
	barrelNodes.forEach((b) => { if (!b.userData.baseRot) b.userData.baseRot = b.rotation.clone(); });

	const scopeKey = loadout.scope || 'iron';
	const hasScopeEquipped = scopeKey !== 'iron' && scopeKey !== 'none';
	if (hasScopeEquipped && def.weaponKey !== 'honeybadger') setVisible(sights, false);
	if (scopes.length) {
		const showScope = (cfg.scopeShowOn === 'iron')
			? (!hasScopeEquipped)
			: (scopeKey === cfg.scopeShowOn);
		setVisible(scopes, showScope);
	}
	const glbMag = (loadout.mag || 'standard') === 'standard';
	const mixer = new THREE.AnimationMixer(model);
	let mainAction = null;
	const actions = clips.map((clip) => {
		const a = mixer.clipAction(clip);
		a.setLoop(THREE.LoopOnce, 1);
		a.clampWhenFinished = true;
		a.play();
		a.time = clip.duration;
		if (!mainAction || clip.duration > mainAction.getClip().duration) mainAction = a;
		return a;
	});
	mixer.update(0);
	const outer = new THREE.Group();
	outer.scale.setScalar(def.scale || 1.0);
	outer.rotation.y = def.rotY !== undefined ? def.rotY : Math.PI / 2;
	if (def.rotX) outer.rotation.x = def.rotX;
	if (def.rotZ) outer.rotation.z = def.rotZ;
	outer.add(model);

	const clipDuration = mainAction ? mainAction.getClip().duration : (cfg.procDuration || 1.8);
	const effectiveDuration = (cfg && cfg.durationTrim) ? Math.min(clipDuration, cfg.durationTrim) : clipDuration;
	const magOutAt = cfg.magOutAt != null ? cfg.magOutAt : effectiveDuration * 0.45;
	const magInAt = cfg.magInAt != null ? cfg.magInAt : magOutAt;

	const anim = {
		key: def.weaponKey,
		skinId,
		mixer, actions, mainAction, duration: effectiveDuration,
		emptyMags, fullMags, boltNodes, barrelNodes,
		glbMag, procMag: null,
		magOutAt, magInAt,
		hasScope: scopes.length > 0, outer,
		scopeShowOn: cfg.scopeShowOn || 'sniper',
		adsYOverride: (typeof def.adsY === 'number') ? def.adsY : null,
		reloadSpeed: (cfg && cfg.reloadSpeed) ? cfg.reloadSpeed : 1.0,
		reloading: false, procReload: actions.length === 0, procTime: 0, timeScale: 1.0, boltKick: 0, pose: 0
	};
	setVisible(emptyMags, false);
	setVisible(fullMags, glbMag);

	const A = def.align || WEAPON_ALIGN[def.weaponKey];
	if (A) {
		outer.position.set(0, 0, 0);
		const skip = new Set(scopes);
		resolveParts(model, def.skipInAlign || []).forEach((n) => skip.add(n));
		const box = alignBox(outer, skip);
		if (!box.isEmpty()) {
			outer.userData.alignBase = new THREE.Vector3(
				-(box.min.x + box.max.x) / 2,
				A.top - box.max.y,
				A.front - box.min.z
			);
			outer.position.copy(outer.userData.alignBase).add(new THREE.Vector3(A.dx || 0, A.dy || 0, A.dz || 0));
		}
	}
	if ((loadout.stock || 'standard') === 'removed') {
		const baseCfg = WEAPON_PARTS[def.weaponKey];
		const cutFrac = def.stockCutFrac || (baseCfg && baseCfg.stockCutFrac);
		if (cutFrac) {
			const trimSkip = new Set([...scopes, ...fullMags, ...emptyMags, ...sights]);
			trimWeaponStockInOuter(outer, cutFrac, trimSkip);
		}
	}
	return { node: outer, anim };
}

function buildAnyWeaponGlb(gunType, loadout) {
	loadout = loadout || {};
	const canonKey = canonicalWeaponKeyForSkins(gunType);
	if (loadout.skin && MODEL_SKIN_DEFS[loadout.skin] && MODEL_SKIN_DEFS[loadout.skin].weaponKey === canonKey) {
		if (modelSkinTemplates[loadout.skin]) {
			return buildModelSkinGlb(loadout.skin, loadout);
		}
		ensureModelSkinLoaded(loadout.skin);
	}
	switch (gunType) {
		case 'm4a1': return m4a1Template ? buildM4a1Glb(loadout) : null;
		case 'AWP': return AWPTemplate ? buildAWPGlb(loadout) : null;
		case 'mp5': return mp5Template ? buildMp5Glb(loadout) : null;
		case 'mp5k': return mp5kTemplate ? buildMp5kGlb(loadout) : null;
		case 'scarl': return scarlTemplate ? buildScarlGlb(loadout) : null;
		case 'scarh':
		case 'scar-h': return scarhTemplate ? buildScarhGlb(loadout) : null;
		case 'akm': return akmTemplate ? buildAkmGlb(loadout) : null;
		case 'famas': return famasTemplate ? buildFamasGlb(loadout) : null;
		case 'aug': return augTemplate ? buildAugGlb(loadout) : null;
		case 'p90': return p90Template ? buildP90Glb(loadout) : null;
		case 'ump45': return ump45Template ? buildUmp45Glb(loadout) : null;
		case 'mp5sd': return mp5sdTemplate ? buildMp5sdGlb(loadout) : null;
		case 'fiveseven':
		case 'five-seven': return fivesevenTemplate ? buildFivesevenGlb(loadout) : null;
		case 'm9': return m9Template ? buildM9Glb(loadout) : null;
		case 'tec9':
		case 'tec-9': return tec9Template ? buildTec9Glb(loadout) : null;
		case 'skorpion': return skorpionTemplate ? buildSkorpionGlb(loadout) : null;
		case 'barrett': return barrettTemplate ? buildBarrettGlb(loadout) : null;
		case 'deagle': return deagleTemplate ? buildDeagleGlb(loadout) : null;
		case 'm1911': return m1911Template ? buildM1911Glb(loadout) : null;
		case 'spas12': return spas12Template ? buildSpas12Glb(loadout) : null;
		case 'bar':
		case 'bar_m1918':
		case 'barm1918': return barTemplate ? buildBarGlb(loadout) : null;
		case 'thompson': return thompsonTemplate ? buildThompsonGlb(loadout) : null;
		case 'g3': return g3Template ? buildG3Glb(loadout) : null;
		case 'm16':
		case 'm16a1':
		case 'm16a4': return m16Template ? buildM16Glb(loadout) : null;
		case 'mosin':
		case 'mosin_nagant': return mosinTemplate ? buildMosinGlb(loadout) : null;
		case 'g36': return g36Template ? buildG36Glb(loadout) : null;
		case 'g36c': return g36cTemplate ? buildG36cGlb(loadout) : null;
		case 'rpd': return rpdTemplate ? buildRpdGlb(loadout) : null;
		case 'mk14':
		case 'mk14ebr': return mk14Template ? buildMk14Glb(loadout) : null;
		case 'pkm': return pkmTemplate ? buildPkmGlb(loadout) : null;
		case 'lynx':
		case 'gm6':
		case 'gm6_lynx': return lynxTemplate ? buildLynxGlb(loadout) : null;
		case 'mcx':
		case 'sig_mcx':
		case 'mcx_spear': return mcxTemplate ? buildMcxGlb(loadout) : null;
		case 'marlin1895':
		case 'marlin':
		case 'marlin_1895':
		case 'marlin_1895_gbl':
		case 'marlin_1895_sbl':
		case 'marlin1895gbl':
		case 'marlin1895sbl': return marlin1895Template ? buildMarlin1895Glb(loadout) : null;
		case 'aa12':
		case 'aa-12': return aa12Template ? buildAa12Glb(loadout) : null;
		case 'ace32':
		case 'ace_32': return ace32Template ? buildAce32Glb(loadout) : null;
		case 'ak109':
		case 'ak-109': return ak109Template ? buildAk109Glb(loadout) : null;
		case 'm200':
		case 'cheytac_m200':
		case 'cheytac': return m200Template ? buildM200Glb(loadout) : null;
		case 'dp28':
		case 'dp-28': return dp28Template ? buildDp28Glb(loadout) : null;
		case 'groza1':
		case 'groza-1':
		case 'groza': return groza1Template ? buildGroza1Glb(loadout) : null;
		case 'groza4':
		case 'groza_4':
		case 'groza-4': return groza4Template ? buildGroza4Glb(loadout) : null;
		case 'hcar': return hcarTemplate ? buildHcarGlb(loadout) : null;
		case 'hk33': return hk33Template ? buildHk33Glb(loadout) : null;
		case 'honeybadger':
		case 'honey_badger': return honeybadgerTemplate ? buildHoneybadgerGlb(loadout) : null;
		case 'm14': return m14Template ? buildM14Glb(loadout) : null;
		case 'm60': return m60Template ? buildM60Glb(loadout) : null;
		case 'mk47':
		case 'mk47_mutant': return mk47Template ? buildMk47Glb(loadout) : null;
		case 'sl8': return sl8Template ? buildSl8Glb(loadout) : null;
		case 'trg42':
		case 'trg-42': return trg42Template ? buildTrg42Glb(loadout) : null;
		case 'dsr1':
		case 'dsr':
		case 'dsr-1':
		case 'dsr_1': return dsr1Template ? buildDsr1Glb(loadout) : null;
		case 'vector':
		case 'kriss_vector': return vectorTemplate ? buildVectorGlb(loadout) : null;
		case 'fnfal':
		case 'fn_fal':
		case 'fal': return fnfalTemplate ? buildFnfalGlb(loadout) : null;
		case 'l34a1':
		case 'sterling': return l34a1Template ? buildL34a1Glb(loadout) : null;
		case 'asval':
		case 'as_val':
		case 'as-val': return asvalTemplate ? buildAsvalGlb(loadout) : null;
		case 'vss':
		case 'vss_vintorez': return vssTemplate ? buildVssGlb(loadout) : null;
		case 'sr3m':
		case 'sr-3m':
		case 'sr3_m': return sr3mTemplate ? buildSr3mGlb(loadout) : null;
		case 'beryl':
		case 'beryl-m762':
		case 'beryl_m762':
		case 'm762': return berylTemplate ? buildBerylGlb(loadout) : null;
		case 'an94':
		case 'an-94':
		case 'an_94':
		case 'abakan': return an94Template ? buildAn94Glb(loadout) : null;
		case 'rpg': return rpgTemplate ? buildRpgGlb(loadout) : null;
		case 'svd': return svdTemplate ? buildSvdGlb(loadout) : null;
		case 'toz34': return toz34Template ? buildToz34Glb(loadout) : null;
		case 'benellim4': return benellim4Template ? buildBenelliM4Glb(loadout) : null;
		case 'g17': return g17Template ? buildG17Glb(loadout) : null;
		case 'm249': return m249Template ? buildM249Glb(loadout) : null;
		case 'uzi': return uziTemplate ? buildUziGlb(loadout) : null;
		case 'revolver': return revolverTemplate ? buildRevolverGlb(loadout) : null;
		default: return null;
	}
}

/* ======================================================================
SHELL EJECTION
====================================================================== */
const SHELL_WEAPONS = {
	m4a1:      { node: 'Object_38',  port: new THREE.Vector3(0.035, 0.045, -0.12), length: 0.045 },
	AWP:       { node: 'Object_4',   port: new THREE.Vector3(0.035, 0.035, -0.10), length: 0.060 },
	mp5:       { node: 'Object_12',  port: new THREE.Vector3(0.035, 0.040, -0.10), length: 0.030 },
	mp5k:      { node: 'Object_7_1', port: new THREE.Vector3(0.035, 0.040, -0.08), length: 0.030 },
	scarl:     { node: 'shell_mesh', port: new THREE.Vector3(0.036, 0.044, -0.12), length: 0.045 },
	scarh:     { node: 'shell_mesh', port: new THREE.Vector3(0.036, 0.044, -0.12), length: 0.048 },
	akm:       { node: 'Object_14',  port: new THREE.Vector3(0.038, 0.042, -0.12), length: 0.048 },
	famas:     { node: 'shell_mesh', port: new THREE.Vector3(0.036, 0.044, -0.04), length: 0.045 },
	aug:       { node: 'procedural', port: new THREE.Vector3(0.040, 0.040, 0.08), length: 0.045 },
	p90:       { node: 'Object_29.093',  port: new THREE.Vector3(0.000, -0.040, -0.10), length: 0.030 },
	ump45:     { node: 'procedural', port: new THREE.Vector3(0.026, 0.048, -0.08), length: 0.024 },
	mp5sd:     { node: 'shell_mesh',     port: new THREE.Vector3(0.035, 0.040, -0.10), length: 0.030 },
	barrett:   { node: 'procedural', port: new THREE.Vector3(0.042, 0.040, -0.10), length: 0.070 },
	deagle:    { node: 'Object_7',   port: new THREE.Vector3(0.015, 0.026, -0.08), length: 0.017 },
	fiveseven: { node: 'Cylinder.011_Material.002_0', port: new THREE.Vector3(0.013, 0.025, -0.08), length: 0.013 },
	m9:        { node: 'Beretta M9_Material.003_0',   port: new THREE.Vector3(0.013, 0.025, -0.08), length: 0.013 },
	tec9:      { node: 'shell_mesh',     port: new THREE.Vector3(0.014, 0.025, -0.075), length: 0.013 },
	skorpion:  { node: 'procedural', port: new THREE.Vector3(0.014, 0.0325, -0.09), length: 0.012 },
	svd:       { node: 'Object_30', port: new THREE.Vector3(0.038, 0.042, -0.12), length: 0.054 },
	toz34:     { node: 'Object_4',   port: new THREE.Vector3(0.030, 0.040, -0.15), length: 0.065 },
	benellim4: { node: 'Object_12',  port: new THREE.Vector3(0.038, 0.042, -0.14), length: 0.062 },
	spas12:    { node: 'procedural', port: new THREE.Vector3(0.038, 0.044, -0.14), length: 0.062 },
	g17:       { node: 'Object_25',  port: new THREE.Vector3(0.013, 0.025, -0.08), length: 0.013 },
	m1911:     { node: 'procedural', port: new THREE.Vector3(0.014, 0.026, -0.08), length: 0.014 },
	m249:      { node: 'shell_mesh', port: new THREE.Vector3(0.042, 0.040, -0.14), length: 0.045 },
	bar:       { node: 'shell_mesh', port: new THREE.Vector3(0.038, 0.044, -0.12), length: 0.052 },
	thompson:  { node: 'procedural', port: new THREE.Vector3(0.030, 0.075, -0.14), length: 0.025 },
	g3:        { node: 'procedural', port: new THREE.Vector3(0.035, 0.055, -0.14), length: 0.048 },
	m16:       { node: 'shell_mesh', port: new THREE.Vector3(0.036, 0.055, -0.14), length: 0.045 },
	mosin:     { node: 'procedural', port: new THREE.Vector3(0.035, 0.075, -0.22), length: 0.054 },
	g36:       { node: 'procedural', port: new THREE.Vector3(0.035, 0.050, -0.14), length: 0.045 },
	rpd:       { node: 'shell_mesh', port: new THREE.Vector3(0.042, 0.060, -0.16), length: 0.048 },
	mk14:      { node: 'procedural', port: new THREE.Vector3(0.036, 0.075, -0.16), length: 0.048 },
	pkm:       { node: 'shell_mesh', port: new THREE.Vector3(-0.024, 0.036, -0.32), length: 0.054, ejectDir: -1 },
	lynx:      { node: 'procedural', port: new THREE.Vector3(0.040, 0.070, -0.10), length: 0.070 },
	mcx:       { node: 'procedural', port: new THREE.Vector3(0.036, 0.062, -0.36), length: 0.048 },
	marlin1895:{ node: 'procedural', port: new THREE.Vector3(0.030, 0.075, -0.34), length: 0.052 },
	aa12:      { node: 'procedural', port: new THREE.Vector3(0.038, 0.055, -0.32), length: 0.062 },
	ace32:     { node: 'procedural', port: new THREE.Vector3(0.036, 0.055, -0.28), length: 0.048 },
	ak109:     { node: 'procedural', port: new THREE.Vector3(0.036, 0.055, -0.28), length: 0.048 },
	m200:      { node: 'procedural', port: new THREE.Vector3(0.040, 0.065, -0.26), length: 0.068 },
	dp28:      { node: 'procedural', port: new THREE.Vector3(0.038, 0.045, -0.34), length: 0.054 },
	g36c:      { node: 'procedural', port: new THREE.Vector3(0.035, 0.055, -0.24), length: 0.045 },
	groza1:    { node: 'procedural', port: new THREE.Vector3(0.035, 0.055, -0.14), length: 0.048 },
	groza4:    { node: 'procedural', port: new THREE.Vector3(0.035, 0.055, -0.14), length: 0.045 },
	hcar:      { node: 'procedural', port: new THREE.Vector3(0.038, 0.055, -0.32), length: 0.052 },
	hk33:      { node: 'procedural', port: new THREE.Vector3(0.035, 0.055, -0.30), length: 0.045 },
	honeybadger:{ node: 'procedural', port: new THREE.Vector3(0.035, 0.055, -0.24), length: 0.045 },
	m14:       { node: 'procedural', port: new THREE.Vector3(0.036, 0.060, -0.32), length: 0.050 },
	m60:       { node: 'procedural', port: new THREE.Vector3(0.042, 0.060, -0.34), length: 0.050 },
	mk47:      { node: 'procedural', port: new THREE.Vector3(0.036, 0.055, -0.28), length: 0.048 },
	sl8:       { node: 'procedural', port: new THREE.Vector3(0.036, 0.060, -0.32), length: 0.045 },
	trg42:     { node: 'procedural', port: new THREE.Vector3(0.040, 0.060, -0.26), length: 0.062 },
	dsr1:      { node: 'procedural', port: new THREE.Vector3(0.040, 0.060, -0.18), length: 0.062 },
	vector:    { node: 'procedural', port: new THREE.Vector3(0.030, 0.050, -0.24), length: 0.025 },
	fnfal:     { node: 'procedural', port: new THREE.Vector3(0.036, 0.058, -0.28), length: 0.048 },
	l34a1:     { node: 'procedural', port: new THREE.Vector3(0.034, 0.055, -0.24), length: 0.028 },
	asval:     { node: 'procedural', port: new THREE.Vector3(0.035, 0.055, -0.26), length: 0.044 },
	vss:       { node: 'procedural', port: new THREE.Vector3(0.035, 0.055, -0.26), length: 0.044 },
	sr3m:      { node: 'procedural', port: new THREE.Vector3(0.035, 0.055, -0.26), length: 0.044 },
	beryl:     { node: 'procedural', port: new THREE.Vector3(0.036, 0.056, -0.34), length: 0.048 },
	an94:      { node: 'procedural', port: new THREE.Vector3(0.036, 0.056, -0.32), length: 0.044 },
	uzi:       { node: 'shell_mesh', port: new THREE.Vector3(0.016, 0.024, -0.07), length: 0.014 }
};

const SHELL_CONFIG = {
	maxShells: 40,
	lifetime: 3.0,
	gravity: 9.8,
	eject: new THREE.Vector3(2.8, 2.6, 0.6),
	spread: 0.8,
	inheritMove: 1.0,
	spin: 18,
	offset: new THREE.Vector3(0, 0, 0),
	floorY: 0.01,
	sizeMult: 1.125,
	minLength: 0.01, maxLength: 0.12,
	brass: true,
	useFixedPort: true
};

let _brassMat = null;
function shellMaterial(fallback) {
	if (!SHELL_CONFIG.brass) return fallback;
	if (!_brassMat) _brassMat = new THREE.MeshStandardMaterial({ color: 0xd9a63c, metalness: 0.85, roughness: 0.35, emissive: 0x3d2a06 });
	return _brassMat;
}

let _defaultCasingGeo = null;
function getDefaultCasingGeo() {
	if (!_defaultCasingGeo) {
		_defaultCasingGeo = new THREE.CylinderGeometry(0.0050, 0.0052, 0.026, 8);
		_defaultCasingGeo.rotateX(Math.PI / 2);
	}
	return _defaultCasingGeo;
}

const activeShells = [];
const _shellTmp = { s: new THREE.Vector3(), q: new THREE.Quaternion(), p: new THREE.Vector3(), c: new THREE.Vector3() };
let _shellLogged = false;

function ejectShell() {
	if (weaponAnim && weaponAnim.boltNodes && weaponAnim.boltNodes.length) {
		weaponAnim.boltKick = 1.0;
	}
	const why = (msg) => { if (!_shellLogged) { console.warn('[shell] not spawned:', msg); _shellLogged = true; } };
	if (typeof scene === 'undefined' || typeof camera === 'undefined') return why('scene/camera not reachable');
	if (!customGunMesh) return why('no weapon mesh');
	if (!gunGroup.visible) return;
	const wcfg = SHELL_WEAPONS[currentLoadout.gun];
	if (!wcfg) return;
	let src = (wcfg.node && wcfg.node !== 'procedural') ? customGunMesh.getObjectByName(wcfg.node) : null;
	if (src && !src.isMesh) { let m = null; src.traverse((o) => { if (!m && o.isMesh) m = o; }); src = m; }

	let geo = null;
	const mat = shellMaterial(src ? src.material : null);
	let ws = new THREE.Vector3(1, 1, 1);
	const c = new THREE.Vector3();
	const q = new THREE.Quaternion();

	if (src && src.isMesh && wcfg.node !== 'procedural') {
		src.updateWorldMatrix(true, false);
		geo = src.geometry;
		if (!geo.boundingBox) geo.computeBoundingBox();
		const { s, p } = _shellTmp;
		src.matrixWorld.decompose(p, q, s);
		geo.boundingBox.getCenter(c);
		const size = geo.boundingBox.getSize(new THREE.Vector3()).multiply(s);
		const longest = Math.max(size.x, size.y, size.z) || 0.001;
		const norm = (longest < SHELL_CONFIG.minLength || longest > SHELL_CONFIG.maxLength)
			? wcfg.length / longest : 1;
		ws = s.clone().multiplyScalar(norm * SHELL_CONFIG.sizeMult);
	} else {
		geo = getDefaultCasingGeo();
		const s = (wcfg.length || 0.026) / 0.026;
		ws.set(s, s, s).multiplyScalar(SHELL_CONFIG.sizeMult);
		gunGroup.getWorldQuaternion(q);
	}

	const mesh = new THREE.Mesh(geo, mat);
	mesh.frustumCulled = false;
	mesh.scale.copy(ws);
	if (c.lengthSq() > 0) mesh.position.copy(c).multiply(ws).negate();
	const pivot = new THREE.Group();
	pivot.add(mesh);

	if (src && src.isMesh && wcfg.node !== 'procedural' && !SHELL_CONFIG.useFixedPort) {
		pivot.position.copy(src.localToWorld(c.clone()));
		pivot.quaternion.copy(q);
	} else {
		gunGroup.updateWorldMatrix(true, false);
		pivot.position.copy(gunGroup.localToWorld(wcfg.port.clone()));
		pivot.quaternion.copy(q);
	}

	const camQ = new THREE.Quaternion();
	camera.getWorldQuaternion(camQ);
	pivot.position.add(SHELL_CONFIG.offset.clone().applyQuaternion(camQ));
	const yaw = new THREE.Euler().setFromQuaternion(camQ, 'YXZ').y;
	const yawQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0, 'YXZ'));
	const rnd = () => Math.random() * 2 - 1;
	const dirX = (wcfg.ejectDir !== undefined) ? wcfg.ejectDir : 1;
	const vel = new THREE.Vector3(
		dirX * SHELL_CONFIG.eject.x * (1 + 0.2 * rnd()),
		SHELL_CONFIG.eject.y + rnd() * SHELL_CONFIG.spread,
		SHELL_CONFIG.eject.z + rnd() * SHELL_CONFIG.spread * 0.5
	).applyQuaternion(yawQ);
	if (SHELL_CONFIG.inheritMove && typeof velocity !== 'undefined') {
		const mv = new THREE.Vector3(-velocity.x, 0, velocity.z).applyQuaternion(yawQ);
		vel.addScaledVector(mv, SHELL_CONFIG.inheritMove);
	}
	const spinAxis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
	scene.add(pivot);
	activeShells.push({
		node: pivot, vel, spinAxis,
		spin: (0.4 + Math.random() * 0.6) * SHELL_CONFIG.spin,
		age: 0, settled: false, baseScale: 1
	});
	while (activeShells.length > SHELL_CONFIG.maxShells) removeShell(0);
}

function removeShell(i) {
	const sh = activeShells[i];
	if (sh.node.parent) sh.node.parent.remove(sh.node);
	activeShells.splice(i, 1);
}

function updateShells(delta) {
	for (let i = activeShells.length - 1; i >= 0; i--) {
		const sh = activeShells[i];
		sh.age += delta;
		if (sh.age >= SHELL_CONFIG.lifetime) { removeShell(i); continue; }
		if (!sh.settled) {
			sh.vel.y -= SHELL_CONFIG.gravity * delta;
			sh.node.position.addScaledVector(sh.vel, delta);
			sh.node.rotateOnAxis(sh.spinAxis, sh.spin * delta);
			if (sh.node.position.y <= SHELL_CONFIG.floorY) {
				sh.node.position.y = SHELL_CONFIG.floorY;
				if (Math.abs(sh.vel.y) < 0.6) {
					sh.settled = true;
				} else {
					sh.vel.y *= -0.3;
					sh.vel.x *= 0.5;
					sh.vel.z *= 0.5;
					sh.spin = 0.5;
				}
			}
		}
		const left = SHELL_CONFIG.lifetime - sh.age;
		sh.node.scale.setScalar(left < 0.5 ? Math.max(0.01, left / 0.5) : 1);
	}
}

/* ======================================================================
SCOPE MOUNT & ADS OFFSETS
====================================================================== */
const SCOPE_TUNE = {
	'm4a1:reddot': { y: -0.018, x: 0, z: -0.046 },
	'AWP:reddot': { y: -0.004, x: -0.014, z: -0.088 },
	'mp5:reddot': { y: -0.010, x: 0.0044, z: 0.00 },
	'mp5k:reddot': { y: -0.005, x: 0.0085, z: 0.00 },
	'm4a1:acog': { y: -0.0169, x: -0.006, z: -0.04 },
	'AWP:acog': { y: -0.009, x: -0.0171, z: -0.08 },
	'mp5:acog': { y: -0.028, x: 0.0044, z: 0.00 },
	'mp5k:acog': { y: -0.005, x: 0.0085, z: 0.00 },
	'm4a1:sniper': { y: -0.0138, x: -0.0021, z: -0.0532 },
	'mp5:sniper': { y: -0.018, x: 0.0044, z: -0.02 },
	'mp5k:sniper': { y: -0.005, x: 0.0085, z: -0.02 },
	// SCAR-L: top monolithic Picatinny rail
	'scarl:reddot': { y: -0.008, x: 0.0076, z: 0.00 },
	'scarl:acog':   { y: -0.026, x: 0.0076, z: 0.00 },
	'scarl:sniper': { y: -0.012, x: 0.0076, z: -0.04 },
	// AKM: receiver dust cover rail
	'akm:reddot':   { y: -0.008, x: -0.0101, z: 0.00 },
	'akm:acog':     { y: -0.026, x: -0.0101, z: 0.00 },
	'akm:sniper':   { y: -0.012, x: -0.0101, z: 0.00 },
	// FAMAS F1: carry handle top rail
	'famas:reddot': { y: -0.008, x: 0.0000, z: 0.00 },
	'famas:acog':   { y: -0.026, x: 0.0000, z: 0.00 },
	'famas:sniper': { y: -0.012, x: 0.0000, z: -0.04 },
	// Barrett M82A1: upper receiver rail (worldY = 0.0588)
	'barrett:reddot': { y: -0.002, x:  0.0000, z: 0.00 },
	'barrett:acog':   { y: -0.002, x:  0.0000, z: 0.00 },
	'barrett:sniper': { y: -0.002, x:  0.0000, z: 0.00 },
	// Desert Eagle: barrel top Picatinny rail
	'deagle:reddot':  { y: -0.006, x: 0, z: -0.04 },
	'deagle:acog':    { y: -0.006, x: 0, z: -0.05 },
	'deagle:sniper':  { y: -0.006, x: 0, z: -0.06 },
	// SCAR-H:
	'scarh:reddot':     { y: -0.008, x: 0.0000, z: 0.00 },
	'scarh:acog':       { y: -0.026, x: 0.0000, z: 0.00 },
	'scarh:sniper':     { y: -0.012, x: 0.0000, z: -0.04 },
	// AUG:
	'aug:reddot':       { y: -0.024, x: 0, z: -0.04 },
	'aug:acog':         { y: -0.024, x: 0, z: -0.04 },
	'aug:sniper':       { y: -0.024, x: 0, z: -0.04 },
	// P90:
	'p90:reddot':       { y: -0.008, x: 0, z: 0.00 },
	'p90:acog':         { y: -0.026, x: 0, z: 0.00 },
	'p90:sniper':       { y: -0.012, x: 0, z: -0.04 },
	// UMP-45:
	'ump45:reddot':     { y: -0.008, x: 0.0059, z: 0.00 },
	'ump45:acog':       { y: -0.028, x: 0.0059, z: 0.00 },
	'ump45:sniper':     { y: -0.014, x: 0.0059, z: -0.04 },
	// MP5-SD:
	'mp5sd:reddot':     { y: -0.008, x: 0, z: 0.00 },
	'mp5sd:acog':       { y: -0.026, x: 0, z: 0.00 },
	'mp5sd:sniper':     { y: -0.012, x: 0, z: -0.04 },
	// Five-seveN:
	'fiveseven:reddot': { y: -0.008, x: 0, z: 0.00 },
	'fiveseven:acog':   { y: -0.008, x: 0, z: -0.03 },
	'fiveseven:sniper': { y: -0.008, x: 0, z: -0.03 },
	// Beretta M9:
	'm9:reddot':        { y: -0.008, x: 0, z: 0.00 },
	'm9:acog':          { y: -0.008, x: 0, z: -0.03 },
	'm9:sniper':        { y: -0.008, x: 0, z: -0.03 },
	// TEC-9:
	'tec9:reddot':      { y: -0.008, x: 0, z: -0.02 },
	'tec9:acog':        { y: -0.008, x: 0, z: -0.04 },
	'tec9:sniper':      { y: -0.008, x: 0, z: -0.06 },
	// Skorpion:
	'skorpion:reddot':  { y: -0.008, x: 0, z: -0.02 },
	'skorpion:acog':    { y: -0.008, x: 0, z: -0.04 },
	'skorpion:sniper':  { y: -0.008, x: 0, z: -0.06 },

	// --- seated on each gun's own receiver/rail (offsets from the per-gun default rail point in game.js) ---
	// M249: sits on the feed-cover rail, ahead of the rear sight
	'm249:reddot':  { y: -0.008, x: 0, z: 0.00 },
	'm249:acog':    { y: -0.026, x: 0, z: 0.00 },
	'm249:sniper':  { y: -0.012, x: 0, z: -0.04 },
	// Uzi: on the top cover, over the rear half of the receiver
	'uzi:reddot':   { y:  0.000, x: 0, z: -0.02 },
	'uzi:acog':     { y:  0.000, x: 0, z: -0.04 },
	'uzi:sniper':   { y:  0.000, x: 0, z: -0.12 },
	// G17: on the MOS plate, rear half of the slide (sights cover is hidden when an optic is fitted)
	'g17:reddot':   { y: -0.008, x: 0, z:  0.00 },
	'g17:acog':     { y: -0.008, x: 0, z: -0.03 },
	'g17:sniper':   { y: -0.008, x: 0, z: -0.03 },
	// SVD: on the dust cover rail mount
	'svd:reddot':   { y: -0.008, x: -0.014, z: 0.00 },
	'svd:acog':     { y: -0.026, x: -0.014, z: 0.00 },
	'svd:sniper':   { y: -0.012, x: -0.014, z: -0.04 },
	// TOZ-34: on the barrel rib just ahead of the breech
	'toz34:reddot': { y: -0.008, x: 0.0000, z: 0.00 },
	'toz34:acog':   { y: -0.028, x: 0.0000, z: 0.00 },
	'toz34:sniper': { y: -0.014, x: 0.0000, z: -0.04 },
	// Benelli M4: on the receiver Picatinny rail, in front of the ghost-ring sight
	'benellim4:reddot': { y: -0.016, x: 0, z: -0.24 },
	'benellim4:acog':   { y: -0.016, x: 0, z: -0.22 },
	'benellim4:sniper': { y: -0.016, x: 0, z: -0.19 },
	// Revolver: top rail
	'revolver:reddot':  { y: -0.005, x: 0, z:  0.00 },
	'revolver:acog':    { y: -0.005, x: 0, z: -0.02 },
	'revolver:sniper':  { y: -0.005, x: 0, z: -0.04 },
	// M1911: slide top
	'm1911:reddot':     { y: -0.007, x: 0, z: -0.02 },
	'm1911:acog':       { y: -0.007, x: 0, z: -0.04 },
	'm1911:sniper':     { y: -0.007, x: 0, z: -0.05 },
	// SPAS-12: receiver top
	'spas12:reddot':    { y: -0.010, x: 0, z: -0.10 },
	'spas12:acog':      { y: -0.024, x: 0, z: -0.10 },
	'spas12:sniper':    { y: -0.012, x: 0, z: -0.12 },
	// BAR M1918: receiver top
	'bar:reddot':       { y: -0.012, x: -0.0240, z:  0.00 },
	'bar:acog':         { y: -0.028, x: -0.0240, z:  0.00 },
	'bar:sniper':       { y: -0.014, x: -0.0240, z: -0.04 },
	// Thompson M1A1: receiver top
	'thompson:reddot':  { y: -0.008, x:  0.0009, z:  0.00 },
	'thompson:acog':    { y: -0.026, x:  0.0009, z:  0.00 },
	'thompson:sniper':  { y: -0.012, x:  0.0009, z: -0.04 },
	// HK G3: receiver top
	'g3:reddot':        { y: -0.008, x:  0.0007, z:  0.00 },
	'g3:acog':          { y: -0.026, x:  0.0007, z:  0.00 },
	'g3:sniper':        { y: -0.012, x:  0.0007, z: -0.04 },
	// M16A1: carry handle top rail
	'm16:reddot':       { y: -0.008, x:  0.0000, z:  0.00 },
	'm16:acog':         { y: -0.026, x:  0.0000, z:  0.00 },
	'm16:sniper':       { y: -0.012, x:  0.0000, z: -0.04 },
	// Mosin-Nagant: receiver bridge
	'mosin:reddot':     { y: -0.008, x: -0.0112, z:  0.00 },
	'mosin:acog':       { y: -0.026, x: -0.0112, z:  0.00 },
	'mosin:sniper':     { y: -0.012, x: -0.0112, z: -0.04 },
	// HK G36: carry handle rail
	'g36:reddot':       { y: -0.008, x: -0.0027, z:  0.00 },
	'g36:acog':         { y: -0.026, x: -0.0027, z:  0.00 },
	'g36:sniper':       { y: -0.012, x: -0.0027, z: -0.04 },
	// RPD: feed cover top
	'rpd:reddot':       { y: -0.008, x:  0.0134, z:  0.00 },
	'rpd:acog':         { y: -0.026, x:  0.0134, z:  0.00 },
	'rpd:sniper':       { y: -0.012, x:  0.0134, z: -0.04 },
	// Mk 14 EBR: side-mounted receiver Picatinny rail
	'mk14:reddot':      { y: -0.001, x: -0.0090, z: -0.014 },
	'mk14:acog':        { y: -0.022, x: -0.0090, z: -0.014 },
	'mk14:sniper':      { y: -0.002, x: -0.0090, z: -0.019 },
	// PKM: top cover rail
	'pkm:reddot':       { y: -0.008, x:  0.0065, z:  0.00 },
	'pkm:acog':         { y: -0.026, x:  0.0065, z:  0.00 },
	'pkm:sniper':       { y: -0.012, x:  0.0065, z: -0.04 },
	// GM6 Lynx: upper Picatinny rail
	'lynx:reddot':      { y: -0.008, x: -0.0027, z:  0.00 },
	'lynx:acog':        { y: -0.026, x: -0.0027, z:  0.00 },
	'lynx:sniper':      { y: -0.012, x: -0.0027, z: -0.04 },
	// Rail-centered hipfire scope mounts (gun rail centered at X=0 via WEAPON_ALIGN.dx)
	'mcx:reddot':        { y: -0.008, x:  0.0000, z:  0.00 },
	'mcx:acog':          { y: -0.026, x:  0.0000, z:  0.00 },
	'mcx:sniper':        { y: -0.012, x:  0.0000, z: -0.04 },
	'marlin1895:reddot': { y: -0.008, x:  0.0000, z:  0.00 },
	'marlin1895:acog':   { y: -0.026, x:  0.0000, z:  0.00 },
	'marlin1895:sniper': { y: -0.012, x:  0.0000, z: -0.04 },
	'aa12:reddot':       { y: -0.008, x:  0.0000, z:  0.00 },
	'aa12:acog':         { y: -0.026, x:  0.0000, z:  0.00 },
	'aa12:sniper':       { y: -0.012, x:  0.0000, z: -0.04 },
	'ace32:reddot':      { y: -0.008, x:  0.0000, z:  0.00 },
	'ace32:acog':        { y: -0.026, x:  0.0000, z:  0.00 },
	'ace32:sniper':      { y: -0.012, x:  0.0000, z: -0.04 },
	'ak109:reddot':      { y: -0.008, x:  0.0000, z:  0.00 },
	'ak109:acog':        { y: -0.026, x:  0.0000, z:  0.00 },
	'ak109:sniper':      { y: -0.012, x:  0.0000, z: -0.04 },
	'm200:reddot':       { y: -0.002, x:  0.0000, z:  0.00 },
	'm200:acog':         { y: -0.002, x:  0.0000, z:  0.00 },
	'm200:sniper':       { y: -0.002, x:  0.0000, z:  0.00 },
	'dp28:reddot':       { y: -0.008, x:  0.0000, z:  0.00 },
	'dp28:acog':         { y: -0.026, x:  0.0000, z:  0.00 },
	'dp28:sniper':       { y: -0.012, x:  0.0000, z: -0.04 },
	'g36c:reddot':       { y: -0.008, x:  0.0000, z:  0.00 },
	'g36c:acog':         { y: -0.026, x:  0.0000, z:  0.00 },
	'g36c:sniper':       { y: -0.012, x:  0.0000, z: -0.04 },
	'groza1:reddot':     { y: -0.008, x:  0.0000, z:  0.00 },
	'groza1:acog':       { y: -0.026, x:  0.0000, z:  0.00 },
	'groza1:sniper':     { y: -0.012, x:  0.0000, z: -0.04 },
	'groza4:reddot':     { y: -0.008, x:  0.0000, z:  0.00 },
	'groza4:acog':       { y: -0.026, x:  0.0000, z:  0.00 },
	'groza4:sniper':     { y: -0.012, x:  0.0000, z: -0.04 },
	'hcar:reddot':       { y: -0.008, x:  0.0000, z:  0.00 },
	'hcar:acog':         { y: -0.026, x:  0.0000, z:  0.00 },
	'hcar:sniper':       { y: -0.012, x:  0.0000, z: -0.04 },
	'hk33:reddot':       { y: -0.008, x:  0.0000, z:  0.00 },
	'hk33:acog':         { y: -0.026, x:  0.0000, z:  0.00 },
	'hk33:sniper':       { y: -0.012, x:  0.0000, z: -0.04 },
	'honeybadger:reddot':{ y: -0.008, x:  0.0000, z:  0.00 },
	'honeybadger:acog':  { y: -0.026, x:  0.0000, z:  0.00 },
	'honeybadger:sniper':{ y: -0.012, x:  0.0000, z: -0.04 },
	'm14:reddot':        { y: -0.008, x:  0.0000, z:  0.00 },
	'm14:acog':          { y: -0.026, x:  0.0000, z:  0.00 },
	'm14:sniper':        { y: -0.012, x:  0.0000, z: -0.04 },
	'm60:reddot':        { y: -0.008, x:  0.0000, z:  0.00 },
	'm60:acog':          { y: -0.026, x:  0.0000, z:  0.00 },
	'm60:sniper':        { y: -0.012, x:  0.0000, z: -0.04 },
	'mk47:reddot':       { y: -0.008, x:  0.0000, z:  0.00 },
	'mk47:acog':         { y: -0.026, x:  0.0000, z:  0.00 },
	'mk47:sniper':       { y: -0.012, x:  0.0000, z: -0.04 },
	'sl8:reddot':        { y: -0.008, x:  0.0000, z:  0.00 },
	'sl8:acog':          { y: -0.026, x:  0.0000, z:  0.00 },
	'sl8:sniper':        { y: -0.012, x:  0.0000, z: -0.04 },
	'trg42:reddot':      { y: -0.008, x:  0.0000, z:  0.00 },
	'trg42:acog':        { y: -0.026, x:  0.0000, z:  0.00 },
	'trg42:sniper':      { y: -0.012, x:  0.0000, z: -0.04 },
	'dsr1:reddot':       { y: -0.008, x:  0.0000, z:  0.00 },
	'dsr1:acog':         { y: -0.026, x:  0.0000, z:  0.00 },
	'dsr1:sniper':       { y: -0.012, x:  0.0000, z: -0.04 },
	'vector:reddot':     { y: -0.008, x:  0.0000, z:  0.00 },
	'vector:acog':       { y: -0.026, x:  0.0000, z:  0.00 },
	'vector:sniper':     { y: -0.012, x:  0.0000, z: -0.04 },
	'fnfal:reddot':      { y: -0.008, x:  0.0000, z:  0.00 },
	'fnfal:acog':        { y: -0.026, x:  0.0000, z:  0.00 },
	'fnfal:sniper':      { y: -0.012, x:  0.0000, z: -0.04 },
	'l34a1:reddot':      { y: -0.008, x:  0.0000, z:  0.00 },
	'l34a1:acog':        { y: -0.026, x:  0.0000, z:  0.00 },
	'l34a1:sniper':      { y: -0.012, x:  0.0000, z: -0.04 },
	'asval:reddot':      { y: -0.008, x:  0.0000, z:  0.00 },
	'asval:acog':        { y: -0.026, x:  0.0000, z:  0.00 },
	'asval:sniper':      { y: -0.012, x:  0.0000, z: -0.04 },
	'vss:reddot':        { y: -0.008, x:  0.0000, z:  0.00 },
	'vss:acog':          { y: -0.026, x:  0.0000, z:  0.00 },
	'vss:sniper':        { y: -0.012, x:  0.0000, z: -0.04 },
	'sr3m:reddot':       { y: -0.008, x:  0.0000, z:  0.00 },
	'sr3m:acog':         { y: -0.026, x:  0.0000, z:  0.00 },
	'sr3m:sniper':       { y: -0.012, x:  0.0000, z: -0.04 },
	'beryl:reddot':      { y: -0.008, x:  0.0000, z:  0.00 },
	'beryl:acog':        { y: -0.026, x:  0.0000, z:  0.00 },
	'beryl:sniper':      { y: -0.012, x:  0.0000, z: -0.04 },
	'an94:reddot':       { y: -0.008, x:  0.0000, z:  0.00 },
	'an94:acog':         { y: -0.026, x:  0.0000, z:  0.00 },
	'an94:sniper':       { y: -0.012, x:  0.0000, z: -0.04 },
};

const SCOPE_ADS_TUNE = {
	'm4a1:reddot': { x: -0.0012, y: -0.0678, z: 0.12 },
	'AWP:reddot': { x: -0.0152, y: -0.0678, z: 0.03 },
	'mp5:reddot': { x: 0.0033, y: -0.0678, z: 0.32 },
	'mp5k:reddot': { x: 0.0088, y: -0.0678, z: 0.04 },
	'm4a1:acog': { y: -0.0861, x: -0.0031, z: 0.05 },
	'AWP:acog': { y: -0.0861, x: -0.0171, z: -0.04 },
	'mp5:acog': { y: -0.0861, x: 0.0014, z: 0.25 },
	'mp5k:acog': { y: -0.0861, x: 0.0069, z: -0.03 },
	'm4a1:sniper': { y: -0.0526, x: -0.0026, z: 0.20 },
	'mp5:sniper': { y: -0.0526, x: -0.0025, z: 0.22 },
	'mp5k:sniper': { y: -0.0505, x: 0.0076, z: 0 },
	'scarl:reddot': { x: 0.0062, y: -0.0678, z: 0.31 },
	'scarl:acog':   { y: -0.0861, x: 0.0043, z: 0.24 },
	'scarl:sniper': { y: -0.0526, x: -0.0025, z: 0.23 },
	'akm:reddot':   { x: -0.0113, y: -0.0678, z: 0.315 },
	'akm:acog':     { y: -0.0861, x: -0.0132, z: 0.245 },
	'akm:sniper':   { y: -0.0526, x: -0.0025, z: 0.23 },
	'famas:reddot': { x: 0.0102, y: -0.0678, z: 0.37 },
	'famas:acog':   { y: -0.0861, x: 0.0083, z: 0.30 },
	'famas:sniper': { y: -0.0526, x: -0.0025, z: 0.23 },
	'barrett:reddot':   { x: -0.0012, y: -0.0678, z: 0.07 },
	'barrett:acog':     { y: -0.0861, x: -0.0031, z: 0.00 },
	'barrett:sniper':   { y: -0.0526, x: -0.0025, z: 0.11 },
	'deagle:reddot':  { x: -0.0012, y: -0.0678, z: 0.075 },
	'deagle:acog':    { y: -0.0861, x: -0.0031, z: 0.005 },
	'deagle:sniper':  { y: -0.0526, x: -0.0025, z: 0.23 },
	'scarh:reddot':     { x: -0.0016, y: -0.0678, z: 0.24 },
	'scarh:acog':       { y: -0.0861, x: -0.0035, z: 0.17 },
	'scarh:sniper':     { y: -0.0526, x: -0.0025, z: 0.23 },
	'aug:reddot':       { x: -0.0012, y: -0.0678, z: 0.28 },
	'aug:acog':         { y: -0.0861, x: -0.0031, z: 0.21 },
	'aug:sniper':       { y: -0.0526, x: -0.0025, z: 0.23 },
	'p90:reddot':       { x: -0.0012, y: -0.0678, z: 0.46 },
	'p90:acog':         { y: -0.0861, x: -0.0031, z: 0.39 },
	'p90:sniper':       { y: -0.0526, x: -0.0025, z: 0.25 },
	'ump45:reddot':     { x: 0.0045, y: -0.0678, z: 0.365 },
	'ump45:acog':       { y: -0.0861, x: 0.0026, z: 0.295 },
	'ump45:sniper':     { y: -0.0526, x: -0.0025, z: 0.25 },
	'mp5sd:reddot':     { x: -0.0002, y: -0.0678, z: 0.36 },
	'mp5sd:acog':       { y: -0.0861, x: -0.0021, z: 0.29 },
	'mp5sd:sniper':     { y: -0.0526, x: -0.0025, z: 0.22 },
	'fiveseven:reddot': { x: -0.0012, y: -0.0678, z: 0.06 },
	'fiveseven:acog':   { y: -0.0861, x: -0.0033, z: -0.01 },
	'fiveseven:sniper': { y: -0.0526, x: -0.0025, z: 0.23 },
	'm9:reddot':        { x: -0.0012, y: -0.0678, z: 0.07 },
	'm9:acog':          { y: -0.0861, x: -0.0031, z: 0.00 },
	'm9:sniper':        { y: -0.0526, x: -0.0025, z: 0.23 },
	'tec9:reddot':      { x: -0.0012, y: -0.0678, z: 0.06 },
	'tec9:acog':        { y: -0.0861, x: -0.0031, z: -0.01 },
	'tec9:sniper':      { y: -0.0526, x: -0.0025, z: 0.23 },
	'skorpion:reddot':  { x: -0.0012, y: -0.0678, z: 0.08 },
	'skorpion:acog':    { y: -0.0861, x: -0.0031, z: 0.01 },
	'skorpion:sniper':  { y: -0.0526, x: -0.0025, z: 0.23 },

	// ADS: optic centred on screen. x/y depend only on the optic (same for every gun);
	// z = (eye-relief target) - <GUN>_ADS_Z - railCenterZ, so it differs per gun. Standard eye-relief: Reddot = -0.16 (M4A1 standard), ACOG 4x = -0.23 (AWP standard)
	'm249:reddot':  { x: -0.0134, y: -0.0678, z: 0.36 },
	'm249:acog':    { y: -0.0861, x: -0.0153, z: 0.29 },
	'm249:sniper':  { y: -0.0526, x: -0.0025, z: 0.25 },
	'uzi:reddot':   { x: -0.0012, y: -0.0678, z: 0.09 },
	'uzi:acog':     { y: -0.0861, x: -0.0031, z: 0.02 },
	'uzi:sniper':   { y: -0.0526, x: -0.0025, z: 0.25 },
	'g17:reddot':   { x: -0.0012, y: -0.0678, z: 0.07 },
	'g17:acog':     { y: -0.0861, x: -0.0031, z: 0.00 },
	'g17:sniper':   { y: -0.0526, x: -0.0025, z: 0.23 },
	'svd:reddot':   { x: -0.0173, y: -0.0678, z: 0.25 },
	'svd:acog':     { y: -0.0861, x: -0.0192, z: 0.18 },
	'svd:sniper':   { y: -0.0526, x: -0.0025, z: 0.21 },
	'toz34:reddot': { x: -0.0012, y: -0.0678, z: 0.35 },
	'toz34:acog':   { y: -0.0861, x: -0.0031, z: 0.28 },
	'toz34:sniper': { y: -0.0526, x: -0.0025, z: 0.25 },
	'benellim4:reddot': { x: -0.0012, y: -0.0678, z: 0.08 },
	'benellim4:acog':   { y: -0.0861, x: -0.0097, z: 0.01 },
	'benellim4:sniper': { y: -0.0526, x: -0.0025, z: 0.23 },
	'revolver:reddot':  { x: -0.0012, y: -0.0678, z: 0.09 },
	'revolver:acog':    { y: -0.0861, x: -0.0031, z: 0.02 },
	'revolver:sniper':  { y: -0.0526, x: -0.0025, z: 0.30 },
	'm1911:reddot':     { x: -0.0012, y: -0.0678, z: 0.075 },
	'm1911:acog':       { y: -0.0861, x: -0.0031, z: 0.005 },
	'm1911:sniper':     { y: -0.0526, x: -0.0025, z: 0.23 },
	'spas12:reddot':    { x: -0.0012, y: -0.0678, z: 0.22 },
	'spas12:acog':      { y: -0.0861, x: -0.0031, z: 0.15 },
	'spas12:sniper':    { y: -0.0526, x: -0.0025, z: 0.17 },
	'bar:reddot':       { x: -0.0252, y: -0.0678, z: 0.22 },
	'bar:acog':         { y: -0.0861, x: -0.0271, z: 0.15 },
	'bar:sniper':       { y: -0.0526, x: -0.0265, z: 0.23 },
	'thompson:reddot':  { x: -0.0003, y: -0.0678, z: 0.10 },
	'thompson:acog':    { y: -0.0861, x: -0.0022, z: 0.03 },
	'thompson:sniper':  { y: -0.0526, x: -0.0016, z: 0.23 },
	'g3:reddot':        { x: -0.0005, y: -0.0678, z: 0.14 },
	'g3:acog':          { y: -0.0861, x: -0.0024, z: 0.07 },
	'g3:sniper':        { y: -0.0526, x: -0.0018, z: 0.23 },
	'm16:reddot':       { x: -0.0012, y: -0.0678, z: 0.10 },
	'm16:acog':         { y: -0.0861, x: -0.0031, z: 0.03 },
	'm16:sniper':       { y: -0.0526, x: -0.0025, z: 0.23 },
	'mosin:reddot':     { x: -0.0124, y: -0.0678, z: -0.04 },
	'mosin:acog':       { y: -0.0861, x: -0.0143, z: -0.11 },
	'mosin:sniper':     { y: -0.0526, x: -0.0137, z: 0.23 },
	'g36:reddot':       { x: -0.0039, y: -0.0678, z: 0.12 },
	'g36:acog':         { y: -0.0861, x: -0.0058, z: 0.05 },
	'g36:sniper':       { y: -0.0526, x: -0.0052, z: 0.23 },
	'rpd:reddot':       { x:  0.0122, y: -0.0678, z: 0.10 },
	'rpd:acog':         { y: -0.0861, x:  0.0103, z: 0.03 },
	'rpd:sniper':       { y: -0.0526, x:  0.0109, z: 0.23 },
	'mk14:reddot':      { x: -0.0109, y: -0.0678, z: 0.216 },
	'mk14:acog':        { y: -0.0861, x: -0.0128, z: 0.146 },
	'mk14:sniper':      { y: -0.0526, x: -0.0122, z: 0.286 },
	'pkm:reddot':       { x:  0.0053, y: -0.0678, z: 0.12 },
	'pkm:acog':         { y: -0.0861, x:  0.0034, z: 0.05 },
	'pkm:sniper':       { y: -0.0526, x:  0.0040, z: 0.23 },
	'lynx:reddot':      { x: -0.0039, y: -0.0678, z: 0.12 },
	'lynx:acog':        { y: -0.0861, x: -0.0058, z: 0.05 },
	'lynx:sniper':      { y: -0.0526, x: -0.0052, z: 0.23 },
	'mcx:reddot':        { x: -0.0012, y: -0.0678, z: 0.15 },
	'mcx:acog':          { y: -0.0861, x: -0.0031, z: 0.08 },
	'mcx:sniper':        { y: -0.0526, x: -0.0025, z: 0.05 },
	'marlin1895:reddot': { x: -0.0012, y: -0.0678, z: 0.12 },
	'marlin1895:acog':   { y: -0.0861, x: -0.0031, z: 0.05 },
	'marlin1895:sniper': { y: -0.0526, x: -0.0025, z: 0.02 },
	'aa12:sniper':       { y: -0.0526, x: -0.0025, z: 0.22 },
	'ace32:sniper':      { y: -0.0526, x: -0.0025, z: 0.16 },
	'ak109:sniper':      { y: -0.0526, x: -0.0025, z: 0.04 },
	'm200:sniper':       { y: -0.0526, x: -0.0025, z: 0.08 },
	'dp28:sniper':       { y: -0.0526, x: -0.0025, z: 0.26 },
	'g36c:sniper':       { y: -0.0526, x: -0.0025, z: 0.10 },
	'groza1:sniper':     { y: -0.0526, x: -0.0025, z: 0.20 },
	'groza4:sniper':     { y: -0.0526, x: -0.0025, z: 0.17 },
	'hcar:sniper':       { y: -0.0526, x: -0.0025, z: 0.24 },
	'hk33:sniper':       { y: -0.0526, x: -0.0025, z: 0.16 },
	'honeybadger:sniper':{ y: -0.0526, x: -0.0025, z: 0.04 },
	'm14:sniper':        { y: -0.0526, x: -0.0025, z: 0.22 },
	'm60:sniper':        { y: -0.0526, x: -0.0025, z: 0.00 },
	'mk47:sniper':       { y: -0.0526, x: -0.0025, z: -0.02 },
	'sl8:sniper':        { y: -0.0526, x: -0.0025, z: 0.22 },
	'trg42:sniper':      { y: -0.0526, x: -0.0025, z: 0.06 },
	'dsr1:sniper':       { y: -0.0526, x: -0.0025, z: 0.06 },
	'vector:sniper':     { y: -0.0526, x: -0.0025, z: -0.04 },
	'fnfal:sniper':      { y: -0.0526, x: -0.0025, z: 0.18 },
	'l34a1:sniper':      { y: -0.0526, x: -0.0025, z: 0.12 },
	'asval:sniper':      { y: -0.0526, x: -0.0025, z: 0.10 },
	'vss:sniper':        { y: -0.0526, x: -0.0025, z: 0.06 },
	'sr3m:sniper':       { y: -0.0526, x: -0.0025, z: 0.10 },
	'beryl:sniper':      { y: -0.0526, x: -0.0025, z: 0.05 },
	'an94:sniper':       { y: -0.0526, x: -0.0025, z: 0.05 },
};

const adsTuneKey = () => `${currentLoadout.gun}:${currentLoadout.scope || 'iron'}`;

let _adsBlend = 0;
const SCOPE_ADS_BLEND_SPEED = 14;

function applyScopeTune(delta = 0) {
	if (!customGunMesh) return;
	const optic = customGunMesh.getObjectByName('optic');
	if (!optic) return;
	const k = adsTuneKey();
	if (currentLoadout && (currentLoadout.scope === 'iron' || currentLoadout.scope === 'pso1') && !SCOPE_TUNE[k]) {
		optic.position.set(0, 0, 0);
		if (!optic.userData.restPos) optic.userData.restPos = new THREE.Vector3();
		optic.userData.restPos.set(0, 0, 0);
		return;
	}
	const hipPos = SCOPE_TUNE[k] || { x: 0, y: 0.055, z: 0 };
	const adsBase = SCOPE_ADS_TUNE[k] || { x: hipPos.x, y: hipPos.y, z: hipPos.z };
	const adsPos = { x: adsBase.x, y: adsBase.y, z: adsBase.z };
	if (currentLoadout && currentLoadout.scope === 'reddot') {
		const gx = (customGunMesh.userData && typeof customGunMesh.userData.adsX === 'number') ? customGunMesh.userData.adsX : 0;
		const gz = (customGunMesh.userData && typeof customGunMesh.userData.adsZ === 'number') ? customGunMesh.userData.adsZ : -0.25;
		const rz = (customGunMesh.userData && typeof customGunMesh.userData.railCenterZ === 'number') ? customGunMesh.userData.railCenterZ : 0;
		const keepRailY = Boolean(customGunMesh.userData && customGunMesh.userData.opticOnRailAds);
		adsPos.x = -gx - 0.0012;
		adsPos.y = keepRailY ? (hipPos.y || 0) : -0.0678;
		adsPos.z = -0.16 - gz - rz;
	} else if (currentLoadout && currentLoadout.scope === 'acog') {
		const gx = (customGunMesh.userData && typeof customGunMesh.userData.adsX === 'number') ? customGunMesh.userData.adsX : 0;
		const gz = (customGunMesh.userData && typeof customGunMesh.userData.adsZ === 'number') ? customGunMesh.userData.adsZ : -0.25;
		const rz = (customGunMesh.userData && typeof customGunMesh.userData.railCenterZ === 'number') ? customGunMesh.userData.railCenterZ : 0;
		const keepRailY = Boolean(customGunMesh.userData && customGunMesh.userData.opticOnRailAds);
		adsPos.x = -gx - 0.0031;
		adsPos.y = keepRailY ? (hipPos.y || 0) : -0.0861;
		adsPos.z = -0.23 - gz - rz;
	} else if (currentLoadout && currentLoadout.scope === 'sniper') {
		const gx = (customGunMesh.userData && typeof customGunMesh.userData.adsX === 'number') ? customGunMesh.userData.adsX : 0;
		const baseOpticX = -0.0025;
		adsPos.x = -gx + baseOpticX;
	}
	const aiming = typeof isADS !== 'undefined' && isADS;
	const target = aiming ? 1 : 0;
	if (!(delta > 0) || !isFinite(_adsBlend)) _adsBlend = target;
	else _adsBlend += (target - _adsBlend) * (1 - Math.exp(-SCOPE_ADS_BLEND_SPEED * delta));
	if (Math.abs(target - _adsBlend) < 0.001) _adsBlend = target;
	optic.position.set(
		hipPos.x + (adsPos.x - hipPos.x) * _adsBlend,
		hipPos.y + (adsPos.y - hipPos.y) * _adsBlend,
		hipPos.z + (adsPos.z - hipPos.z) * _adsBlend
	);
	if (!optic.userData.restPos) optic.userData.restPos = new THREE.Vector3();
	optic.userData.restPos.copy(optic.position);
}

const _syncInvGun = new THREE.Matrix4();
const _syncDeltaMat = new THREE.Matrix4();
const _syncPos = new THREE.Vector3();
const _syncQuat = new THREE.Quaternion();
const _syncScale = new THREE.Vector3();
const _syncRollQuat = new THREE.Quaternion();
const _syncZAxis = new THREE.Vector3(0, 0, 1);

function syncAnchoredAttachments(a, gunMesh) {
	if (!a || !gunMesh) return;
	const bodyRef = a.bodyAnchorRef;
	const muzzleRef = a.muzzleAnchorRef || bodyRef;
	if (!bodyRef && !muzzleRef) return;
	gunMesh.updateMatrixWorld(true);
	_syncInvGun.copy(gunMesh.matrixWorld).invert();

	if (bodyRef && bodyRef.parent) {
		const optic = gunMesh.getObjectByName('optic');
		if (optic && optic.parent === gunMesh) {
			_syncDeltaMat.multiplyMatrices(_syncInvGun, bodyRef.matrixWorld);
			_syncDeltaMat.decompose(_syncPos, _syncQuat, _syncScale);
			if (optic.userData.restPos) {
				optic.position.copy(optic.userData.restPos).applyMatrix4(_syncDeltaMat);
			}
			optic.quaternion.copy(_syncQuat);
		}
	}

	if (muzzleRef && muzzleRef.parent) {
		const mf = gunMesh.getObjectByName('muzzleFlash');
		if (mf && mf.parent === gunMesh && mf.userData.restPos) {
			_syncDeltaMat.multiplyMatrices(_syncInvGun, muzzleRef.matrixWorld);
			_syncDeltaMat.decompose(_syncPos, _syncQuat, _syncScale);
			mf.position.copy(mf.userData.restPos).applyMatrix4(_syncDeltaMat);
			mf.quaternion.copy(_syncQuat);
			if (mf.userData.flashRollZ) {
				_syncRollQuat.setFromAxisAngle(_syncZAxis, mf.userData.flashRollZ);
				mf.quaternion.multiply(_syncRollQuat);
			}
		}
	}
}
if (typeof window !== 'undefined') window.syncAnchoredAttachments = syncAnchoredAttachments;


function playReloadAnimation() {
	const a = weaponAnim;
	if (!a) return 1400;
	if (a.key === 'revolver') {
		if (a.speedloaderNodes) a.speedloaderNodes.forEach((node) => { if (node) node.visible = true; });
	}
	if (a.key === 'mosin' && a.actions && a.actions.length) {
		a.mosinRlTime = 0;
		a.reloading = true;
		a.timeScale = 1.0;
		a.actions.forEach((act) => { act.reset(); act.timeScale = 1; act.paused = true; act.time = 0; act.play(); });
		return (a.duration || 2.30) * 1000;
	}
	if (a.actions && a.actions.length) {
		const baseSpeed = a.reloadSpeed || (currentLoadout.gun === 'AWP' ? AWP_RELOAD_SPEED : (currentLoadout.gun === 'mp5' ? MP5_RELOAD_SPEED : M4A1_RELOAD_SPEED));
		a.mixer.timeScale = baseSpeed;
		a.timeScale = baseSpeed;
		a.shellMode = null; // { key: 'shellReload', active, ... } -> game.js drives per-shell actions
		a.actions.forEach((act) => { act.reset(); act.timeScale = 1; act.paused = false; act.play(); });
		a.reloading = true;
		return (a.duration / a.mixer.timeScale) * 1000;
	}
	a.procReload = true;
	a.reloading = true;
	a.procTime = 0;
	a.timeScale = 1.0;
	return (a.duration / a.timeScale) * 1000;
}

function triggerLynxBarrelRecoil() {
	const a = weaponAnim;
	if (a && a.key === 'lynx' && a.recoilBarrel) {
		a.barrelRecoilTimer = 0.0001;
	}
}
if (typeof window !== 'undefined') window.triggerLynxBarrelRecoil = triggerLynxBarrelRecoil;

function stopReloadAnimation() {
	const a = weaponAnim;
	if (!a) return;
	a.reloading = false;
	a.procReload = false;
	a.procTime = 0;
	a.timeScale = 1.0;
	a.pose = 0;
	a.shellMode = null;
	if (a.key === 'revolver') {
		if (a.speedloaderNodes) a.speedloaderNodes.forEach((node) => { if (node) node.visible = false; });
		updateRevolverBulletsDisplay(a, (typeof ammoClip !== 'undefined') ? ammoClip : 6);
	}
	if ((a.key === 'mosin' || a.key === 'marlin1895') && a.actions && a.actions.length) {
		a.mosinRlTime = 0;
		a.mosinShellPhase = null;
		a.mosinShellTimer = 0;
		a.marlinRlTime = 0;
		a.marlinShellPhase = null;
		a.marlinShellTimer = 0;
		a.actions.forEach((act) => {
			act.timeScale = 1;
			act.paused = true;
			act.time = act.getClip().duration;
			act.clampWhenFinished = true;
			act.play();
		});
		if (a.mixer) { a.mixer.timeScale = 1; a.mixer.update(0); }
	} else if (a.actions && a.actions.length) {
		a.actions.forEach((act) => {
			act.timeScale = 1;
			act.paused = false;
			act.time = (a.key === 'dsr1') ? 0 : act.getClip().duration;
			act.clampWhenFinished = true;
			act.play();
		});
		if (a.mixer) { a.mixer.timeScale = 1; a.mixer.update(0); }
		a.emptyMags.forEach((m) => { m.visible = false; });
		a.fullMags.forEach((m) => { m.visible = a.glbMag; });
		if (a.key === 'benellim4' || a.key === 'toz34') {
			if (a.shell1) a.shell1.visible = false;
			if (a.shell2) a.shell2.visible = false;
		}
	} else {
		if (a.barrelNodes && a.barrelNodes.length) {
			a.barrelNodes.forEach((b) => {
				if (b.userData.baseRot) b.rotation.copy(b.userData.baseRot);
			});
		}
		if (a.fullMags) {
			a.fullMags.forEach((m) => {
				m.visible = a.glbMag;
				if (m.userData.basePos) m.position.copy(m.userData.basePos);
			});
		}
		if (a.boltNodes) {
			a.boltNodes.forEach((b) => {
				if (b.userData.basePos) b.position.copy(b.userData.basePos);
			});
		}
	}
	if (a.procMag) {
		a.procMag.position.y = 0;
	}
}
window.playReloadAnimation = playReloadAnimation;
window.stopReloadAnimation = stopReloadAnimation;

const _m200PullOffset = new THREE.Vector3(-0.7497, 0.032, -0.0238);
const _m200OpenQuat = new THREE.Quaternion(0.416, 0.572, -0.416, -0.572).normalize();
let _m200OpenPos = null;

const _dsr1PullOffset = new THREE.Vector3(0, -2.0391, 0);
const _dsr1OpenQuat = new THREE.Quaternion(0, -0.573576, 0, 0.819152).normalize();
let _dsr1OpenPos = null;

function updateWeaponAnim(delta) {
	applyScopeTune(delta);
	updateShells(delta);
	const a = weaponAnim;
	if (!a) return;

	let t = 0;
	if (a.key === 'mosin' && a.actions && a.actions.length) {
		const clipDur = a.clipDuration || 1.50;
		const rlActive = Boolean((typeof isReloading !== 'undefined') ? isReloading : a.reloading);
		const boltActive = Boolean(typeof isBoltCycling !== 'undefined' && isBoltCycling);
		if (a.mosinShellPhase) {
			a.mosinShellTimer = (a.mosinShellTimer || 0) + delta;
			const dur = Math.max(0.06, a.mosinShellDur || 0.36);
			const p = Math.min(1, a.mosinShellTimer / dur);
			let clipT = 0.75;
			if (a.mosinShellPhase === 'open') {
				clipT = p * 0.75;
				if (p >= 1) { a.mosinShellPhase = 'hold'; a.mosinShellTimer = 0; }
			} else if (a.mosinShellPhase === 'hold') {
				clipT = 0.75;
			} else if (a.mosinShellPhase === 'close') {
				clipT = 0.75 + p * (clipDur - 0.75);
				if (p >= 1) { a.mosinShellPhase = null; a.mosinShellTimer = 0; clipT = clipDur; }
			}
			a.actions.forEach((act) => { act.paused = true; act.time = clipT; });
			a.mixer.update(0);
		} else if (rlActive && a.reloading) {
			a.mosinRlTime = (a.mosinRlTime || 0) + delta;
			const rlDur = a.duration || 2.30;
			const p = Math.min(1, a.mosinRlTime / rlDur);
			let clipT = clipDur;
			if (p < 0.25) clipT = (p / 0.25) * 0.75;
			else if (p < 0.72) clipT = 0.75;
			else clipT = 0.75 + ((p - 0.72) / 0.28) * (clipDur - 0.75);
			a.actions.forEach((act) => { act.paused = true; act.time = clipT; });
			a.mixer.update(0);
			t = a.mosinRlTime;
			if (p >= 1) a.reloading = false;
		} else if (boltActive) {
			const cycleDur = (typeof getBoltCycleDuration === 'function')
				? getBoltCycleDuration()
				: ((typeof BOLT_CYCLE_DURATION !== 'undefined') ? BOLT_CYCLE_DURATION : 0.85);
			const cycleT = (typeof boltCycleTimer !== 'undefined') ? boltCycleTimer : 0;
			const bp = Math.min(1, Math.max(0, cycleT / cycleDur));
			a.actions.forEach((act) => { act.paused = true; act.time = bp * clipDur; });
			a.mixer.update(0);
		} else {
			a.mosinRlTime = 0;
			a.actions.forEach((act) => { act.paused = true; act.time = clipDur; });
			a.mixer.update(0);
		}
	} else if (a.key === 'marlin1895' && a.actions && a.actions.length) {
		const clipDur = a.clipDuration || 1.20;
		const rlActive = Boolean((typeof isReloading !== 'undefined') ? isReloading : a.reloading);
		const boltActive = Boolean(typeof isBoltCycling !== 'undefined' && isBoltCycling);
		if (a.marlinShellPhase) {
			a.marlinShellTimer = (a.marlinShellTimer || 0) + delta;
			const dur = Math.max(0.06, a.marlinShellDur || 0.36);
			const p = Math.min(1, a.marlinShellTimer / dur);
			let clipT = 0.55;
			if (a.marlinShellPhase === 'open') {
				clipT = p * 0.55;
				if (p >= 1) { a.marlinShellPhase = 'hold'; a.marlinShellTimer = 0; }
			} else if (a.marlinShellPhase === 'hold') {
				clipT = 0.55;
			} else if (a.marlinShellPhase === 'close') {
				clipT = 0.55 + p * (clipDur - 0.55);
				if (p >= 1) { a.marlinShellPhase = null; a.marlinShellTimer = 0; clipT = clipDur; }
			}
			a.actions.forEach((act) => { act.paused = true; act.time = clipT; });
			a.mixer.update(0);
		} else if (rlActive && a.reloading) {
			a.marlinRlTime = (a.marlinRlTime || 0) + delta;
			const p = Math.min(1, a.marlinRlTime / Math.max(0.01, a.duration));
			a.actions.forEach((act) => { act.paused = true; act.time = p * clipDur; });
			a.mixer.update(0);
			t = a.marlinRlTime;
			if (p >= 1) a.reloading = false;
		} else if (boltActive) {
			const cycleDur = (typeof getBoltCycleDuration === 'function')
				? getBoltCycleDuration()
				: ((typeof BOLT_CYCLE_DURATION !== 'undefined') ? BOLT_CYCLE_DURATION : 0.85);
			const cycleT = (typeof boltCycleTimer !== 'undefined') ? boltCycleTimer : 0;
			const bp = Math.min(1, Math.max(0, cycleT / cycleDur));
			a.actions.forEach((act) => { act.paused = true; act.time = bp * clipDur; });
			a.mixer.update(0);
		} else {
			a.marlinRlTime = 0;
			a.actions.forEach((act) => { act.paused = true; act.time = clipDur; });
			a.mixer.update(0);
		}
	} else if (a.key === 'dsr1' && a.actions && a.actions.length) {
		const rlActive = Boolean((typeof isReloading !== 'undefined') ? isReloading : a.reloading);
		const boltActive = Boolean(typeof isBoltCycling !== 'undefined' && isBoltCycling);
		if (rlActive && a.reloading) {
			a.mixer.update(delta);
			t = a.mainAction ? a.mainAction.time : 0;
			if (t >= a.duration - 0.001) a.reloading = false;
		} else {
			a.actions.forEach((act) => { act.paused = true; act.time = 0; });
			a.mixer.update(0);
			const bolt = a.dsr1Bolt;
			if (bolt && bolt.userData.basePos && bolt.userData.baseQuat) {
				const basePos = bolt.userData.basePos;
				const baseQuat = bolt.userData.baseQuat;
				if (boltActive) {
					const cycleDur = (typeof getBoltCycleDuration === 'function')
						? getBoltCycleDuration()
						: ((typeof BOLT_CYCLE_DURATION !== 'undefined') ? BOLT_CYCLE_DURATION : 0.85);
					const cycleT = (typeof boltCycleTimer !== 'undefined') ? boltCycleTimer : 0;
					const bp = Math.min(1, Math.max(0, cycleT / cycleDur));
					const smooth = (u) => { const c = Math.min(1, Math.max(0, u)); return c * c * (3 - 2 * c); };
					const openPos = _dsr1OpenPos || (_dsr1OpenPos = new THREE.Vector3());
					openPos.copy(basePos).add(_dsr1PullOffset);
					if (bp < 0.18) {
						bolt.position.copy(basePos);
						bolt.quaternion.slerpQuaternions(baseQuat, _dsr1OpenQuat, smooth(bp / 0.18));
					} else if (bp < 0.48) {
						bolt.position.lerpVectors(basePos, openPos, smooth((bp - 0.18) / 0.30));
						bolt.quaternion.copy(_dsr1OpenQuat);
					} else if (bp < 0.56) {
						bolt.position.copy(openPos);
						bolt.quaternion.copy(_dsr1OpenQuat);
					} else if (bp < 0.82) {
						bolt.position.lerpVectors(openPos, basePos, smooth((bp - 0.56) / 0.26));
						bolt.quaternion.copy(_dsr1OpenQuat);
					} else {
						bolt.position.copy(basePos);
						bolt.quaternion.slerpQuaternions(_dsr1OpenQuat, baseQuat, smooth((bp - 0.82) / 0.18));
					}
				} else {
					bolt.position.copy(basePos);
					bolt.quaternion.copy(baseQuat);
				}
			}
		}
	} else if (a.key === 'trg42' && a.actions && a.actions.length) {
		const rlActive = Boolean((typeof isReloading !== 'undefined') ? isReloading : a.reloading);
		const boltActive = Boolean(typeof isBoltCycling !== 'undefined' && isBoltCycling);
		if (rlActive && a.reloading) {
			a.mixer.update(delta);
			t = a.mainAction ? a.mainAction.time : 0;
			if (t >= a.duration - 0.001) a.reloading = false;
		} else if (boltActive) {
			const cycleDur = (typeof getBoltCycleDuration === 'function')
				? getBoltCycleDuration()
				: ((typeof BOLT_CYCLE_DURATION !== 'undefined') ? BOLT_CYCLE_DURATION : 0.85);
			const cycleT = (typeof boltCycleTimer !== 'undefined') ? boltCycleTimer : 0;
			const bp = Math.min(1, Math.max(0, cycleT / cycleDur));
			const clipT = 2.08 + bp * (3.12 - 2.08);
			a.actions.forEach((act) => { act.paused = true; act.time = clipT; });
			a.mixer.update(0);
		} else {
			a.actions.forEach((act) => { act.paused = true; act.time = a.duration; });
			a.mixer.update(0);
		}
	} else if (a.key === 'm200' && a.actions && a.actions.length) {
		const rlActive = Boolean((typeof isReloading !== 'undefined') ? isReloading : a.reloading);
		const boltActive = Boolean(typeof isBoltCycling !== 'undefined' && isBoltCycling);
		if (rlActive && a.reloading) {
			a.mixer.update(delta);
			t = a.mainAction ? a.mainAction.time : 0;
			if (t >= a.duration - 0.001) a.reloading = false;
		} else {
			a.actions.forEach((act) => { act.paused = true; act.time = a.duration; });
			a.mixer.update(0);
			const bolt = a.m200Bolt;
			if (bolt && bolt.userData.basePos && bolt.userData.baseQuat) {
				const basePos = bolt.userData.basePos;
				const baseQuat = bolt.userData.baseQuat;
				if (boltActive) {
					const cycleDur = (typeof getBoltCycleDuration === 'function')
						? getBoltCycleDuration()
						: ((typeof BOLT_CYCLE_DURATION !== 'undefined') ? BOLT_CYCLE_DURATION : 0.85);
					const cycleT = (typeof boltCycleTimer !== 'undefined') ? boltCycleTimer : 0;
					const bp = Math.min(1, Math.max(0, cycleT / cycleDur));
					const smooth = (u) => { const c = Math.min(1, Math.max(0, u)); return c * c * (3 - 2 * c); };
					const openPos = _m200OpenPos || (_m200OpenPos = new THREE.Vector3());
					openPos.copy(basePos).add(_m200PullOffset);
					if (bp < 0.22) {
						bolt.position.copy(basePos);
						bolt.quaternion.slerpQuaternions(baseQuat, _m200OpenQuat, smooth(bp / 0.22));
					} else if (bp < 0.48) {
						bolt.position.lerpVectors(basePos, openPos, smooth((bp - 0.22) / 0.26));
						bolt.quaternion.copy(_m200OpenQuat);
					} else if (bp < 0.76) {
						bolt.position.lerpVectors(openPos, basePos, smooth((bp - 0.48) / 0.28));
						bolt.quaternion.copy(_m200OpenQuat);
					} else {
						bolt.position.copy(basePos);
						bolt.quaternion.slerpQuaternions(_m200OpenQuat, baseQuat, smooth((bp - 0.76) / 0.20));
					}
				} else {
					bolt.position.copy(basePos);
					bolt.quaternion.copy(baseQuat);
				}
			}
		}
	} else if (a.actions && a.actions.length) {
		a.mixer.update(delta);
		t = a.mainAction ? a.mainAction.time : 0;
		if (a.reloading && t >= a.duration - 0.001) a.reloading = false;
	} else if (a.reloading) {
		a.procTime += delta * (a.timeScale || 1.0);
		t = a.procTime;
		if (t >= a.duration) {
			a.reloading = false;
			a.procTime = 0;
		}
	}

	// The RPG's reload is cosmetic (it has no magazine/embedded clips): game.js starts it via
	// playReloadAnimation() without setting the global isReloading flag, so the weaponAnim's own
	// reloading state must be honoured or the insertion animation would be cancelled every frame.
	const rl = (a.key === 'rpg')
		? Boolean(a.reloading || ((typeof isReloading !== 'undefined') && isReloading))
		: Boolean((typeof isReloading !== 'undefined') ? isReloading : a.reloading);
	if (!rl) {
		a.reloading = false;
	}
	const outAt = a.magOutAt != null ? a.magOutAt : 0.9;
	const inAt = a.magInAt != null ? a.magInAt : 1.25;

	if (a.actions && a.actions.length) {
		a.emptyMags.forEach((m) => { m.visible = Boolean(a.glbMag && rl && t < outAt); });
		const fullVis = (a.key === 'p90' || a.key === 'lynx') ? true : (a.emptyMags.length ? (!rl || t >= inAt) : (!rl || t < outAt || t >= inAt));
		a.fullMags.forEach((m) => { m.visible = Boolean(a.glbMag && fullVis); });
		if (a.boltKick > 0) a.boltKick = Math.max(0, a.boltKick - delta * 14);
		if (!rl && a.key !== 'mosin' && a.key !== 'm200' && a.key !== 'trg42' && a.key !== 'dsr1' && a.boltNodes && a.boltNodes.length) {
			const scaleInv = a.outer ? (1 / Math.max(0.0001, a.outer.scale.x)) : 1;
			const rotY = a.outer ? a.outer.rotation.y : 0;
			const isZForward = a.key === 'akm' || Math.abs(rotY) < 0.1;
			const isZFlipped = Math.abs(Math.abs(rotY) - Math.PI) < 0.1;
			a.boltNodes.forEach((b) => {
				if (!b.userData.basePos) return;
				if (isZForward) {
					b.position.z = b.userData.basePos.z + a.boltKick * 0.045 * scaleInv;
				} else if (isZFlipped) {
					b.position.z = b.userData.basePos.z - a.boltKick * 0.045 * scaleInv;
				} else {
					b.position.x = b.userData.basePos.x - a.boltKick * 0.045 * scaleInv;
				}
			});
		}
		if (a.key === 'lynx' && a.recoilBarrel && a.recoilBarrel.userData.basePos) {
			if (!rl && a.barrelRecoilTimer > 0) {
				const recoilDur = 0.44;
				a.barrelRecoilTimer += delta;
				if (a.barrelRecoilTimer >= recoilDur) {
					a.barrelRecoilTimer = 0;
					a.recoilBarrel.position.copy(a.recoilBarrel.userData.basePos);
				} else {
					const bt = a.barrelRecoilTimer / recoilDur;
					const k = bt < 0.16
						? Math.sin((bt / 0.16) * (Math.PI / 2))
						: 0.5 * (1 + Math.cos(((bt - 0.16) / 0.84) * Math.PI));
					a.recoilBarrel.position.x = a.recoilBarrel.userData.basePos.x - k * 1.75;
				}
			} else if (!rl) {
				a.recoilBarrel.position.copy(a.recoilBarrel.userData.basePos);
			}
		}
		if (a.key === 'benellim4') {
			if (a.shellMode && a.shellMode.active) {
				// Shell-by-shell reload: game.js sequences the bolt/carrier clips and shows its
				// own shell travelling into the loading port, so the authored shell meshes stay hidden.
				if (a.shell1) a.shell1.visible = false;
				if (a.shell2) a.shell2.visible = false;
			} else {
				if (a.shell1) a.shell1.visible = rl && t >= 0.80 && t <= 2.05;
				if (a.shell2) a.shell2.visible = rl && t >= 2.45 && t <= 3.05;
			}
		}
		if (a.key === 'toz34') {
			if (a.shell1) a.shell1.visible = Boolean(rl && t >= 0.50 && t <= 2.12);
			if (a.shell2) a.shell2.visible = Boolean(rl && t >= 1.00 && t <= 2.12);
		}
	} else {
		// Procedural part animation for static/skinned GLB weapons without embedded animation clips
		const p = rl ? Math.min(1, t / Math.max(0.01, a.duration)) : 0;
		const scaleInv = a.outer ? (1 / Math.max(0.0001, a.outer.scale.x)) : 1;

		// Break-action barrels on TOZ-34
		if (a.barrelNodes && a.barrelNodes.length) {
			const breakEnv = rl ? (p < 0.18 ? p / 0.18 : (p < 0.78 ? 1 : 1 - (p - 0.78) / 0.22)) : 0;
			a.barrelNodes.forEach((b) => {
				if (b.userData.baseRot) {
					b.rotation.z = b.userData.baseRot.z - breakEnv * 0.55;
				}
			});
			if (a.shell1) a.shell1.visible = Boolean(rl && p >= 0.23 && p <= 0.98);
			if (a.shell2) a.shell2.visible = Boolean(rl && p >= 0.46 && p <= 0.98);
		}

		if (a.key === 'rpg') {
			// Rocket launcher: the fired rocket leaves the launcher (hidden on shot by game.js), and
			// the reload animation slides a fresh missile into the tube from the muzzle end.
			// a.fullMags = [pCylinder33 (holder), missile]; the missile is the piece to animate.
			let rocketNode = null;
			for (let i = a.fullMags.length - 1; i >= 0; i--) {
				const m = a.fullMags[i];
				if (m && m.name === 'missile') { rocketNode = m; break; }
			}
			if (!rocketNode) rocketNode = a.fullMags[a.fullMags.length - 1] || null;
			const hasRocket = (typeof utilityCounts !== 'undefined' && utilityCounts && typeof utilityCounts.rpg === 'number')
				? utilityCounts.rpg > 0 : true;
			// Missile local +Y runs along the launcher axis towards the muzzle (node's parent is
			// rotated +90 deg about X and scaled on Y, so convert the desired world slide to it).
			const parentScaleY = (rocketNode && rocketNode.parent && rocketNode.parent.scale)
				? Math.max(0.0001, rocketNode.parent.scale.y) : 1;
			const worldPerLocal = Math.max(0.0001, (a.outer ? a.outer.scale.x : 1) * parentScaleY);
			const slideLocal = 0.34 / worldPerLocal;
			const insertRaw = !rl ? 1 : (p <= 0.30 ? 0 : (p >= 0.74 ? 1 : (p - 0.30) / 0.44));
			const insert = insertRaw * insertRaw * (3 - 2 * insertRaw);
			a.fullMags.forEach((m) => {
				if (!m || !m.userData.basePos) return;
				m.position.copy(m.userData.basePos);
				if (rl) {
					m.visible = p >= 0.28;
					if (m === rocketNode) m.position.y += (1 - insert) * slideLocal;
				} else {
					m.visible = hasRocket;
				}
			});
		} else {
		// Magazine drop & re-insert
		a.fullMags.forEach((m) => {
			m.visible = a.glbMag;
			if (!m.userData.basePos) return;
			if (!rl) {
				m.position.copy(m.userData.basePos);
				return;
			}
			let drop = 0;
			if (p < 0.35) drop = p / 0.35;
			else if (p < 0.55) { drop = 1.0; m.visible = false; }
			else if (p < 0.82) drop = 1.0 - (p - 0.55) / 0.27;
			m.position.y = m.userData.basePos.y - drop * 0.16 * scaleInv;
		});
		}

		// Bolt / slide reciprocation on shot + rack at end of reload
		if (a.boltKick > 0) a.boltKick = Math.max(0, a.boltKick - delta * 14);
		let rack = a.boltKick;
		if (rl && p > 0.82) {
			rack = Math.max(rack, Math.sin(((p - 0.82) / 0.18) * Math.PI));
		}
		const isZForward = a.key === 'akm' || (a.outer && Math.abs(a.outer.rotation.y) < 0.1);
		a.boltNodes.forEach((b) => {
			if (!b.userData.basePos) return;
			if (isZForward) {
				b.position.z = b.userData.basePos.z + rack * 0.045 * scaleInv;
			} else {
				b.position.x = b.userData.basePos.x - rack * 0.045 * scaleInv;
			}
		});
	}

	if (a.procMag) {
		let off = 0;
		if (rl) {
			if (t < 0.625) off = -0.35 * (t / 0.625);
			else if (t < 1.25) off = -0.35;
			else if (t < 2.0) off = -0.35 * (1 - (t - 1.25) / 0.75);
		}
		a.procMag.position.y = off;
	}
	a.pose = rl ? Math.max(0, Math.min(1, t / 0.3, (a.duration - t) / 0.3)) : 0;

	// Revolver speedloader visibility: visible only during reload
	if (a.key === 'revolver' && a.speedloaderNodes) {
		a.speedloaderNodes.forEach((node) => { if (node) node.visible = rl; });
	}

	if (customGunMesh) syncAnchoredAttachments(a, customGunMesh);

	if (typeof isADS !== 'undefined' && customGunMesh) {
		const scopeType = currentLoadout.scope || 'iron';
		const isIron = scopeType === 'iron';
		const isSniper = scopeType === 'sniper';
		const optic = customGunMesh.getObjectByName('optic');
		const gunModel = customGunMesh.getObjectByName('model') || customGunMesh.children[0];
		const cyclingBolt = typeof isBoltCycling !== 'undefined' && isBoltCycling;

		if (isADS && !cyclingBolt) {
			if (!isIron) {
				for (let i = 0; i < customGunMesh.children.length; i++) {
					const child = customGunMesh.children[i];
					if (child !== optic && child.name !== 'muzzleFlash') {
						child.visible = false;
					}
				}
				if (optic) {
					optic.visible = true;
					optic.traverse((o) => {
						if (!o.isMesh || !o.material) return;
						if (isSniper && !o.userData.adsTransparent) {
							o.material = o.material.clone();
							o.material.transparent = true;
							o.material.opacity = 0.1;
							o.material.depthWrite = false;
							o.userData.adsTransparent = true;
						} else if (!isSniper && o.userData.adsTransparent) {
							o.material.opacity = 1;
							o.material.depthWrite = true;
							o.userData.adsTransparent = false;
						}
					});
				}
			} else {
				const hasCustomIron = Boolean(optic && optic.children.some((c) => c && c.name && c.name.startsWith('ironSight_')));
				for (let i = 0; i < customGunMesh.children.length; i++) {
					const child = customGunMesh.children[i];
					if (child !== optic && child.name !== 'muzzleFlash') {
						child.visible = true;
					}
				}
				if (optic) optic.visible = hasCustomIron;
			}
		} else {
			const hasCustomIron = Boolean(optic && optic.children.some((c) => c && c.name && c.name.startsWith('ironSight_')));
			for (let i = 0; i < customGunMesh.children.length; i++) {
				const child = customGunMesh.children[i];
				if (child !== optic && child.name !== 'muzzleFlash') {
					child.visible = true;
				}
			}
			if (optic && (!isIron || hasCustomIron)) {
				optic.visible = true;
				optic.traverse((o) => {
					if (o.isMesh && o.material && o.userData.adsTransparent) {
						o.material.opacity = 1;
						o.material.depthWrite = true;
						o.userData.adsTransparent = false;
					}
				});
			} else if (optic && isIron) {
				optic.visible = false;
			}
		}
	}
}

// Global model build exports for BR world loot, pickups, and CS2 Case Opening
if (typeof window !== 'undefined') {
	window.buildAnyWeaponGlb = buildAnyWeaponGlb;
	window.buildMeleeGlb = buildMeleeMesh;
	window.scopeTemplates = scopeTemplates;
	window.gripTemplates = gripTemplates;
	window.hasGlbTemplate = hasGlbTemplate;
	window.getWeaponSkins = getWeaponSkins;
	window.getWeaponsWithSkins = getWeaponsWithSkins;
	window.applyWeaponSkinToModel = applyWeaponSkinToModel;
	window.CUSTOM_SKIN_FINISHES = CUSTOM_SKIN_FINISHES;
	window.MODEL_SKIN_DEFS = MODEL_SKIN_DEFS;
	window.MODEL_SKIN_ORDER = MODEL_SKIN_ORDER;
	window.ensureModelSkinLoaded = ensureModelSkinLoaded;
	window.hasModelSkinTemplate = (skinId) => Boolean(modelSkinTemplates[skinId]);
	window.canonicalWeaponKeyForSkins = canonicalWeaponKeyForSkins;
	window.getSkinMeta = getSkinMeta;
	window.updateHackusationSkinColor = updateHackusationSkinColor;
}
