# Battle Royale Mode (PUBG-style) — Implementation Notes

The game's **BATTLE ROYALE** mode (`GAME MODE` button in the main menu -> `BATTLE ROYALE`) follows
PlayerUnknown's Battlegrounds' gameplay loop and reuses the host game's weapon, ballistics, door,
utility and damage systems. Everything below is implemented in the current working tree and was
verified in a real browser build (headless Chrome + WebGL) with zero console exceptions.

---

## 1. Match flow

```
IDLE --deploy--> PLANE --[F]/[Space] or end of route--> FREEFALL --auto/[F]--> PARACHUTE --> PLAYING --> ENDED
                                                                                          (victory #1 / eliminated #N)
```

| Beat | Implementation |
| --- | --- |
| **Cargo plane** | A random flight chord crosses the city at ~160 m, 43 m/s. Chase camera behind/above the plane. HUD shows altitude, speed, jump prompt and flight progress. `F`/`Space` jumps; auto-jump at the end of the route. |
| **Freefall** | WASD steering, pitch down to dive faster (up to ~62 m/s), pitch up to glide. Wind loop + altitude/speed HUD. |
| **Parachute** | Auto-deploys at ~92 m AGL (or on `F`). Visible canopy with risers, 14 m/s forward steer, 7.6 m/s descent. Landing plays impact audio and clears the canopy. |
| **Bots** | 19 AI opponents drop in staggered jumps, deploy visible canopies, land in spread clusters inside the safe zone, loot, rotate with the zone, and fight the player and each other. |
| **Victory** | Last player standing -> `WINNER WINNER CHICKEN DINNER!` end card with kills, damage, survival time and placement. |
| **Defeat** | Elimination shows placement `#N / 20`, kills, damage, survival time and damage taken. `PLAY AGAIN` starts a fresh match; `MAIN MENU` returns to the lobby. |

Match length: ~7–9 minutes with the tuned zone table (simulated matches reach the last few players by ~7 min).

---

## 2. Systems (PUBG mechanic -> where it lives)

| PUBG mechanic | Implementation |
| --- | --- |
| **Blue zone / playzone** | 8 shrinking phases with wait/shrink timers, radius, DPS, animated 3D electric wall + ground ring, next-zone preview on minimap/big map, 10 s warning, HUD countdown/progress, screen vignette and periodic damage while outside. Damage ignores armour. See `ZONE_PHASES` in `brData.js`. |
| **Loot** | ~780 world items in ~260 clusters spread evenly over the map, **including indoors**: interior spawn points are discovered from the door system plus a ceiling raycast test, and ~45% of clusters are placed inside buildings/rooms. Rarity-weighted tables for weapons, ammo, backpacks, helmets, vests, medical, boosts, attachments and throwables. Low-poly 3D pickups with rarity glow; distance-LOD keeps draw calls low. |
| **Weapon slots** | Primary / Secondary / Melee, filled by looting. Guns are found with an empty chamber (PUBG rule) and are reloaded with ammo from the backpack. Third gun swap drops the replaced weapon back into the world. |
| **Backpack & weight** | Capacity 80 / 150 / 220 / 300 (none / Lv1 / Lv2 / Lv3). Every item has weight; capacity is enforced on pickup and on death-crate transfers. |
| **Armour** | Helmet Lv1–3 (80/150/230 HP, 15/30/45% head reduction) and Vest Lv1–3 (120/200/280 HP, 15/30/45% body reduction). Durability drains while absorbing; broken armour is destroyed. Helmets only protect headshots, vests only body shots. |
| **Medical / boosts** | Bandage (+15, cap 75, 4 s), First Aid (to 75, 6 s), Med Kit (to 100, 8 s), Energy Drink (+40 boost, 4 s), Painkiller (+60 boost, 6 s). 4 s cast bar; damage or sprinting interrupts the cast without consuming the item. Boost regenerates health over time and slightly increases move speed. Using a med from the inventory closes the screen so the cast completes on the HUD. |
| **Throwables** | Frag, smoke, molotov, flashbang, jump pad and ammo box are looted into the backpack and mirrored into the host game's utility belt (keys 4–0/-,G), so the existing physics/explosion/smoke systems are used. Usage drains the backpack stack. |
| **Attachments** | Lootable optics (red dot, ACOG, 8x), muzzle devices, grips, magazines and stocks. Attaching applies to the active weapon's loadout (zoom, recoil modifiers, magazine capacity) and is shown in the inventory. |
| **Airdrops** | Up to 3 loot planes fly over the zone and drop a crate with a parachute and red smoke: a crate weapon, Lv3 armour, med kit/attachments and 60 rounds. Marked on minimap/big map; `F` to open. |
| **Death crates** | Every elimination spawns a gold-beacon crate with the victim's items. `F` opens the survivor inventory with **the crate contents in the VICINITY column**; take individual items (TAKE) or everything (TAKE ALL). Weight limits apply; the crate disappears once emptied. |
| **Inventory** | `TAB`/`I` opens a PUBG-style 3-column inventory: vicinity loot (TAKE), equipment + weapon slots + attachments, backpack contents with USE / ATTACH / **DROP (custom quantity)** and a weight gauge. Each stack row has a quantity field for dropping exactly the amount you choose; one ground stack is spawned. |
| **Big map / minimap** | `M` opens a full tactical map rendered from a real top-down aerial capture of the city (roads/buildings), with current blue zone, next safe zone (dashed), airdrops and player heading. The capture is deferred one frame so deploying does not hitch. The corner minimap uses the same aerial image plus zone rings and airdrop markers. |
| **HUD** | Alive / kills / damage; compass with cardinal marks and degrees; zone phase + timer; armour/helmet/backpack chips; boost meter; interaction prompt; cast bar; kill feed; elimination banner; damage direction arc; zone vignette; damage flash; flight HUD. |
| **Audio** | Fully synthesized WebAudio layer (`brAudio.js`): cargo-plane loop, wind, parachute, landing, zone warning/closing/hum, airdrop plane/landing, crate open, pickups, meds/boosts, armour break, kill, death, victory sting, UI clicks. Positional panning; idempotent loops. |
| **Bots AI** | 19 visible soldiers with parachute insertion, looting (they consume real world loot and become visibly armed), safe-zone rotation, wall avoidance, terrain following, LOS/FOV target acquisition, reaction delays, burst fire with tracers/gunshot audio, armour, reloads, flinch/strafe reaction, bot-vs-bot combat, ragdoll death, death crates and permanent elimination. LOD: full AI near the player, throttled far away (~0.1–0.6 ms/frame for all 19). |
| **Host integration** | `game.js` routes BR bots through the real `Bot` class and hit detection (hitscan + projectiles + melee + explosives), exposes `window.BRBridge`, skips normal player physics during the drop, applies armour in `damagePlayer`, keeps TDM untouched, adds dynamic-resolution scaling, and exposes the door list for interior loot. Multiplayer is disabled while BR is selected (offline 1-vs-19 survival mode). |
| **Performance** | Dynamic render scale (auto 0.55x–1.0x based on measured FPS), capped device pixel ratio, loot distance-LOD (1 mesh/item, rings only on rare+), deferred aerial-map capture, single-map startup (City preselect), daylight-lamp update guard. |

---

## 3. Controls

| Key | Action |
| --- | --- |
| `W A S D` | Move / steer while falling |
| `Shift` | Sprint |
| `Ctrl` / `C` | Crouch (hold) |
| `Space` | Jump (in flight: jump from plane / deploy chute) |
| `F` | Jump / deploy chute / pick up loot / search crate / open airdrop (otherwise weapon inspect) |
| `TAB` / `I` | Inventory |
| `M` | Tactical map |
| `1` / `2` / `3` / `Q` | Primary / Secondary / Melee / quick swap |
| `R` | Reload (pulls ammo from backpack) |
| `V` | Fire mode |
| `4`–`0`, `-`, `G` | Throwables / utilities |
| `ESC` | Pause menu: **CONTINUE** / **QUIT GAME** (the match freezes while open) |
| `LMB` / `RMB` | Fire / aim |

---

## 4. Tuning (edit these, no code needed)

| Config | File / table | Current values |
| --- | --- | --- |
| Zone phases (wait, shrink, radius, DPS) | `brData.js` -> `ZONE_PHASES`, `ZONE_INITIAL_RADIUS` | 8 phases, start radius 300 m, DPS 1->25 |
| Loot tables / cluster density / rarity | `brData.js` -> `LOOT_TABLES`, `CLUSTER_CONFIG`, `ITEM_CATALOG` | ~260 clusters, ~780 items, 45% indoors |
| Airdrops | `brData.js` -> `AIRDROPS` | first at 100 s, every 95 s, max 3 |
| Bot difficulty / drop / loadouts | `brData.js` -> `BOT_COMBAT`, `BOT_DROP`, `BOT_LOADOUTS` | sight 48 m, burst 3–7, reaction 0.45–1.15 s |
| Bot names | `brData.js` -> `BOT_NAMES` | 19 callsigns |
| Plane/flight speeds | `battleRoyale.js` -> `PLANE_ALTITUDE`, `PLANE_SPEED`, `FREEFALL_TERMINAL`, `PARACHUTE_SPEED` | 160 m, 43 m/s, 42 m/s, 7.6 m/s |
| HUD/visuals | `br.css` | PUBG-inspired dark tactical theme |
| Dynamic resolution bounds | `game.js` -> `RENDER_QUALITY` | min 0.55, max 1.0, base min(dpr, 1.5) |

---

## 5. Files

New:
- `battleRoyale.js` — BR core (match lifecycle, plane/flight, zone, airdrops, HUD, inventory incl. crate looting and custom-quantity drops, big map, input, end screens, QA API `window.BRTest`).
- `brData.js` — static tables (items, loot, zone, bots, airdrops).
- `brLoot.js` — world loot incl. interior spawning, backpack/weight, ammo, armour, attachments, meds/boosts, death crates + crate-vicinity pickup, custom-quantity drop, utility mirroring, aerial-map feeding.
- `brBots.js` — 19-bot AI system on top of the host `Bot` class.
- `brAudio.js` — synthesized BR sound design.
- `br.css` — BR HUD/inventory/map/end-screen styling.
- `BR_MODE.md` — this document.

Modified:
- `game.js` — BR hooks (bot routing, flight branch, armour model, loadout reset, hit-detection exits, `window.BRBridge` incl. `doors`), dynamic-resolution scaler, daylight lamp guard, test god-mode flag.
- `index.html` — loads the BR scripts/styles; an early inline script preselects the City map when BR mode is saved, so startup no longer streams two maps.

---

## 6. Verification

Automated browser tests (headless Chrome + CDP, `scratch/br/`):

| Suite | Result |
| --- | --- |
| Round-2 user-request suite (`test-round2.js`) | **14/14 pass** — single-map boot, dynamic resolution, 2-button ESC pause + full freeze, 778 loot items with 13/16 sampled indoors, death-crate inventory vicinity looting (TAKE / TAKE ALL), custom drop amount (N removed, one ground stack) |
| QA-reported fixes (`test-qa-fixes.js`) | **7/7 pass** — medical USE from inventory closes the screen and completes the cast; second med usable; ALIVE shows 1 on victory; overlay close helpers |
| Combat/zone/victory regression (`test-final2.js`) | 15/15 pass (real weapon hits kill a bot; kill counter/alive count/kill feed/death crate; airdrop; zone damage; chicken dinner) |
| Loot/utility/attachments/meds/boosts (`test-lootfix.js`) | 12/12 pass |
| Prior integrated lifecycle + bot soak (`final-integration.js`, `test-soak.js`, `diag-soak.js`) | pass; bots arm by ~2 min, bot-vs-bot fights start ~4 min, 18/19 bots eliminated by ~7 min; 0 console exceptions |
| Visual captures | `scratch/br/final-shots/4*-clean.png` (menu, plane, HUD, inventory, big map, pause, victory, defeat) and round-2 `r2-01-pause.png`, `r2-02-crate-inventory.png`, `r2-03-drop-qty.png` |

QA is reproducible with `window.BRTest`:
`startMatch()`, `forceLand()`, `skipPlane()`, `setPlayerPos(x,z)`, `placeBotInFront(i,dist)`, `aimAtBot(name)`,
`giveItem(id,n)`, `giveWeapon(key)`, `killBot(i)`, `killAllBots()`, `damageSelf(n)`, `heal(n)`, `godMode(on)`,
`forceZonePhase(n)`, `shrinkZoneNow()`, `airdropNow()`, `openAirdropNearest()`, `openCrateNearest()`, `takeAllCrate()`,
`dropItem(id,n)`, `openInventory()/closeInventory()`, `openBigMap()/closeBigMap()`, `openPause()/closePause(resume)`,
`setStats(k,d)`, `win()`, `step(seconds)`, `snapshot()`, `getRenderQuality()`.

PUBG reference research (mechanics, real numbers, sources) lives in
`scratch/br/research/PUBG_REFERENCE.md` and `scratch/br/research/SUMMARY.md`.

---

## 7. Known limitations

- Battle Royale is offline: 1 human vs 19 AI bots. The Multiplayer button is disabled while BR is selected.
- Bot pathing is open-space steering with obstacle avoidance and terrain following; bots do not use stairs/doors
  intelligently or vault, so they can occasionally take a long way around a building. Interior loot is reachable on
  foot through the existing door system.
- The host game has no downed/revive system, so solo BR matches end on elimination (PUBG solo rules).
- No vehicles — the city map is traversed on foot.
- The 55 MB city map still takes a while to parse/upload on first load. Load-time work is trimmed (no double map
  load, dynamic resolution, deferred map capture), but the asset itself is unchanged.
- Headless WebGL (SwiftShader) renders this 550x610 m city at ~1–7 fps, so automated verification uses simulation
  fast-forward (`BRTest.step`) and render scaling where appropriate; the normal GPU browser runs at interactive
  frame rates.
