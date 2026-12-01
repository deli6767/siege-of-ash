# Siege of Ash (v0.4.2 — Greg's gunship model)

Browser FPS for Delon. Storm a walled city with your own army, take the enemy checkpoints, burn the city down, and destroy the KEEP. three.js r170 (vendored), no build step, no server code.

Built by **Smith**. Art and sound pack by **Greg** (`assets/`, copied from `/workspace/siege-assets`). Online co-op module by **Hoppy** (`js/net-coop.js`, `vendor/peerjs.min.js`, `tests/coop.cjs`, copied from `/workspace/siege-coop` and extended for v2).

## Run it
```bash
cd siege-of-ash && python3 -m http.server 8812   # any static server works
# open http://localhost:8812/
```
URL flags: `?quality=low` (fewer particles and smaller shadows, good for weak laptops and phones), `?touch` (force touch UI), `?strike=auto` (fallback airstrike: an autopilot jet carpet-bombs a marker instead of you flying it), `?mute`, `?seed=N` (a different city layout), `?notanks` (no enemy tanks), `?fresh` (ignore saved progression for this session), `?test` (no pointer lock on start, fresh progression; used by the tests), `?transport=local` (co-op over BroadcastChannel between tabs of one browser, for testing).

## Controls
| | Desktop | Phone |
|---|---|---|
| Move / look | WASD + mouse (pointer lock), Shift sprint, Space jump | left stick / drag right side |
| Weapons | 1 rifle · 2 flamethrower · 3 grenade launcher · Q or wheel to cycle · R reload | WPN, R |
| Fire | LMB | FIRE |
| Aim down sights | hold RMB (on foot) | AIM (toggle) |
| Airstrike | 4 or T (60 s cooldown, 42 s at LV 12) | ✈ |
| Gunship | 5 or G (30 s run, 90 s cooldown; Space climb, C descend) | 🚁, ▼ |
| Graphics | menu: Auto / Low / Medium / High | same |
| Map / command | M; then 1 = all squads, 2/3/4 = Alpha/Bravo/Charlie, click = move/attack there, right-click = back to auto | MAP |
| Revive | hold E next to a downed ally (1.6 s) | hold E |

**Airstrike = you are the jet.** For about 22 s you fly over the city in a chase camera (V switches to cockpit view). Steer with the mouse or WASD, and hold Shift to boost. LMB drops bombs (a red ring on the ground shows where they will land) and RMB fires missiles at the crosshair. Bombs and missiles make huge explosions that kill troops, wreck buildings, and set them on fire. Your soldier is hidden and can't be hurt during the run. Press 4 to return early. When the run ends you're back on the ground.

## What's new in v0.4.2
- **Greg's gunship is in the game.** The olive-drab attack helicopter (`assets/models/mdl_gunship.glb`) replaces the primitive stand-in: the main rotor spins on Y, the tail rotor on X, the chin gun aims with the camera, and rockets leave the `rocket_pod_L` / `rocket_pod_R` nodes. Rotor loop, minigun and rocket-launch samples are wired through `heliLoop`, `minigun` and `rocketLaunch` in `assets/manifest.json`. If the model or a sample fails to load, the procedural heli and synth sounds stay as the fallback.

## What's new in v0.4.1
- **Fixed: the army stopped advancing after District 1.** Map orders never expired, so a squad ordered onto A (or "All squads" sent there) stayed parked on it for the rest of the siege. Now an order placed on an enemy checkpoint is an *attack* order that completes when the point is captured, and all orders are cleared when a district or keep stage is secured. Squads go back on auto and push to the new district. Plain move orders still override auto until then.
- Only about 3 soldiers stay at each checkpoint of the current and previous district, and 1 lookout stays at deeper rear points. Everyone else advances. Alpha and Bravo always push the current district, Charlie (the reserve) retakes rear points the enemy grabs back, and in Keep Stages II–III the army storms the keep.
- Soldiers whose path ran out short of their goal (after being pulled into cover or a fight) now re-path instead of idling.
- New regression test: `tests/advance.cjs` covers D1→D2, D2→D3, D3→Keep and Keep Stage I→II, with and without orders.

## What's new in v0.4
- **Performance pass.** Draw calls are down about 54% and triangles about 41% at High (headless average over 6 views, before and after: 1034 → 473 calls, 217k → 127k tris). Barrels, trees, scorch marks and bullet holes are instanced. Sandbags, crates, awnings and rubble are merged meshes. There are fewer shadow casters, with a 1024 shadow map at High, and particles and lights are capped. LOS and raycasts use a grid DDA. Far soldiers and tanks are culled and their animation is throttled. Pixel ratio is capped at 1.5, and the HUD DOM refreshes at 15 Hz.
- **Graphics menu: Auto, Low, Medium or High.** Auto drops a tier when FPS stays under 40 for a few seconds.
- **Gunship (5 / G).** You fly an attack helicopter for 30 s, with a 90 s cooldown. It hovers and strafes, and Space and C change altitude. LMB is a minigun and RMB fires a salvo of 4 rockets. It works in co-op and on touch. Greg's hook: set `HELI_ASSETS.model` in `js/heli.js` to a GLB with `rotor_main` and `rotor_tail` nodes, and add the `heliLoop`, `minigun` and `rocketLaunch` sound keys. Until those exist it uses a primitive model and synth sounds.
- **Aim down sights.** Hold RMB for a 1.8× rifle zoom with a scope reticle. While aiming, look and movement are slower and spread and recoil are tighter. The grenade launcher shows its predicted arc and landing marker, and the flamethrower cone tightens.
- **Progression rebalance.** There are 50 levels on a steep curve, kills give less XP, and burning gives diminishing XP. Old saves are migrated.
- **Close air support can't take the keep or the bastions.** The jet and gunship do zero damage until earlier stages are done. After that they do 10% damage and can't push the keep below 35% (bastions 25%). The kill has to come from the ground.
- **Enemies see and shoot about twice as far,** but their accuracy falls off with distance. Rooftop snipers and long-range tanks are added.
- **Smarter allies.** Allies take cover against walls and peek out to shoot. Squads bound, with half moving while half covers. A squad pinned for over 10 s flanks with its odd half. Allies focus fire on threats near you, or near you when you're downed. They sprint to revive you (now within 45 m) and revive downed soldiers. They dodge barrage circles, tank paths and burning buildings, and frag clusters of 3 or more enemies. Their range now matches the enemy's. All of it runs on staggered ~0.5 s ticks, which add about 0.015 ms per frame. A/B sim over 3 × 8 min (`tests/allyai.cjs`): allied deaths 189 → 121, enemy kills 97 → 127, captures 6.3 → 8.0.

## The district campaign (new in v0.3)
The city falls in **four districts**, played in order. A full run is meant to take roughly 45–90 minutes, and progress **saves automatically** so you can stop and pick it up later.
1. **Outskirts:** A Market, B Mill
2. **Foundry Quarter:** C Foundry, D Square
3. **Old Town:** E Chapel, F Docks, G Barracks
4. **The Keep**, a three-stage assault:
   - **Stage I:** take the Keep Gate (H).
   - **Stage II:** burn down the two **bastions** flanking the keep. They're toughened (2.5× HP) and the keep stays fortified while either one stands.
   - **Stage III:** burn the keep. At 50% HP the garrison makes a **Last Stand**: a counter-attack, two extra tanks, and a barrage on you.

Checkpoints in districts you haven't reached are **fortified** (shown greyed out with a 🔒). Nobody, you or your bots, can capture them yet, and your squads only push into the current district. Once you hold every checkpoint in a district you have to **hold them all for 90 s** against a counter-attack and an artillery barrage. Lose one and the timer resets. Each secured district gives +250 XP, the bastions +200, and the keep +500.

**Saved progress:** every 30 s, and at each district or stage change, the game saves to `localStorage` (`soa_campaign`). The save holds the current district and keep stage, checkpoint ownership, collapsed buildings, keep HP, campaign clock, and stats. The menu then shows **CONTINUE CAMPAIGN** (district · minutes in · save time) next to **NEW CAMPAIGN**. A win or a loss clears the save. In co-op the host runs and saves the campaign, and district and stage ride in the snapshot so every guest sees the same objective and locks. Starting a co-op match from the lobby always begins a new campaign. `?test` turns the campaign off (open checkpoints, as in v0.2) unless you also pass `&campaign`.

## What's new in v0.2
- **Bigger, more detailed city.** It's a 12×13 street grid with ~350 buildings. Buildings have hip, gable, or flat roofs with parapets, water tanks, AC units, and chimneys, plus balconies, awnings, doors, and shop signs. The streets have parked and wrecked cars that burn out and cook off in big blasts, plus lamp posts, crates, sandbag walls at checkpoints, and fountain plazas. Building detail hides past ~160 m (LOD).
- **Dynamic lighting.** The battle starts in bright daylight. As the city burns (and as time passes) the sky, fog, sun, and exposure shift toward an ashy, smoky dusk, and windows and street lamps come on.
- **Harder enemies.** There are three kinds: riflemen, **elites** (170 HP, accurate, flank you), and **heavies** (300 HP, LMG bursts, slow). Enemies prioritise you, hunt you down within 90 m, and come toward your gunfire. Garrisons investigate shots near their post. Counter-attacks get bigger and reinforcements faster the more of the city you hold.
- **Enemy TANKS.** The first one rolls out after ~70 s, then every 95 s, dropping to every 35 s deep in the campaign, with up to 3 alive at once. They drive the streets, crush allies, and shell you, your squads, and buildings. **Fair warning:** a red laser shows the gun aiming for 1.1 s before every shot, and the HUD shows a tank panel (count, distance, direction, HP, and "AIMING AT YOU!") plus ▣ compass and map markers. Rifle fire does 10% damage. Grenades and the jet do 130%. A destroyed tank chars, pops its turret, and burns.
- **Enemy ARTILLERY BARRAGES.** Every ~50 s (down to ~30 s late game) the barrage hits you (60%) or an allied checkpoint or squad. The chain goes: red target circles + siren → rocket launch → an incoming scream at each impact point 2.5 s before it lands → 3–6 big explosions that set buildings on fire. You get a big "INCOMING ARTILLERY" banner, a countdown, and a red screen edge.
- **Medkits.** White and red crates with a glow at every checkpoint, plaza, and restock. They heal 50 and respawn after 45 s. Elites and heavies often drop one.
- **Progression.** You earn XP for kills (+10, +25 elite, +40 heavy, +5 headshot), captures (+100), buildings you burn down (+15), the keep (+500), tanks (+150), revives (+30), and victory (+300). There are 10 levels with permanent upgrades, saved in localStorage: LV2 rifle +20% damage · LV3 125 max HP · LV4 flamethrower range +30% · LV5 airstrike cooldown 42 s · LV6 8-round grenade drum + bigger blasts · LV7 +8 allied soldiers · LV8 40-round rifle mags · LV9 30 s airstrike · LV10 full-heal medkits + faster regen. XP and level show on the HUD and the menu.
- **Missiles you can see.** Missiles are big white bodies with glowing red tips, fins, an exhaust flame, and a thick bright smoke ribbon.
- **Greg's 3D models.** Skinned GLB soldiers (with idle, walk, run, shoot, and downed clips) replace the box figures for the nearest ~10 allies and ~10 enemies. The rest stay instanced so the draw-call budget holds. Elites and heavies are recoloured, and tracers come from the rifle tip. The jet is Greg's GLB, with an afterburner on boost and missiles that vanish from their pylons as they fire and re-arm. The tank is Greg's GLB, with a turret that traverses, a gun that elevates (−8°..+20°), and shells, flash, and smoke from `barrel_tip`. The wheels run the `drive` clip at speed/2.32, the barrel recoils, and destroyed tanks are generated in code.
- **Greg's new sounds.** The jet engine loop plays through a positional panner (ref 20 m) with pitch following throttle. There's also jet boost, bomb whistle, missile launch and flyby, a positional tank engine per tank (ref 12 m) and cannon (ref 25 m), and the siren loop, barrage launch, and positional incoming screams. The battle music fades into victory or defeat stings. Every sound still has a synth fallback.

## Rules
- **Checkpoints** (★ Camp, A Market, B Mill, C Foundry, D Square, E Chapel, F Docks, G Barracks, H Keep Gate). A side captures a zone by having more soldiers inside it than the other side; you count as 2. The capture bar fills faster when you outnumber them by more. Captured checkpoints become your army's forward spawn, and the one you captured most recently is your respawn point. The enemy counter-attacks every ~25–45 s (faster the more you hold) and can take zones back.
- **The KEEP** only takes 25% damage until you hold the Keep Gate (H) and both bastions are down (campaign).
- **No lives.** When you go down, you drop into a downed state. The nearest allied bot within 30 m runs over and holds to revive you (1.6 s, and your bleed-out pauses while it works). If nobody gets to you within 10 s, or you hold Space (or JMP on a phone) to give up early, you respawn at the checkpoint you captured most recently, or at the Camp.
- **Win:** destroy the keep. (With the campaign off, as in `?test`, holding every checkpoint also wins.) **Lose:** only when every checkpoint, the Camp included, falls.
- **Armies:** up to 36 allies (44 at LV 7) vs 44 enemies at a time. Allies are split into 3 squads. Enemies are riflemen, elites, heavies, and grenadiers, plus tanks and artillery.
- **Fire:** buildings have HP and heat. The flamethrower adds heat fast. Grenades, bombs, missiles, and red barrels add heat plus blast damage. Past the heat threshold a building catches fire, burns down its HP, chars (it switches to Greg's burnt texture), and collapses into smoking rubble. Collapses crush anyone next to them. Fire spreads to neighbours across alleys, and embers sometimes jump across streets.
- **Restock** (green beams): refills ammo, fuel, and health. Each beam has a 20 s cooldown.
- Health regenerates 5 s after you last took damage.

## Code map (`js/`)
| File | What it owns |
|---|---|
| `campaign.js` | four-district campaign: fortified-district gating, 90 s district hold, keep stages I–III (gate → bastions → keep, Last Stand), localStorage save/continue |
| `main.js` | renderer/scene/lights/sky, dynamic day→dusk lighting, **game state `G`**, input, camera, view-models, checkpoint capture, win/lose, main loop, test hooks (`window.__soa`) |
| `world.js` | city generation (12×13 street grid, ~350 detailed buildings, keep, cars/lamps/crates/sandbags, medkits, LOD), spatial grid, raycast/pushOut collision, nav graph + A*, checkpoints, restocks, barrels, facade compositing |
| `fire.js` | building damage → heat → ignite → spread → collapse; fire point-light pool |
| `units.js` | soldier data (`makeUnit`, kinds rifle/elite/heavy), AI (`Army`: spawn, pressure scaling, hunting, flanking, noise, counter-attacks, barrage scheduling), instanced soldier renderer (~20 draw calls for 80 soldiers) |
| `combat.js` | hitscan, explosions, projectiles (grenades, bombs, missiles, tank shells, enemy grenades), artillery barrages, damage |
| `tanks.js` | enemy tanks: spawning, street driving, crushing, turret/barrel aim with laser warning, cannon, damage multipliers, destroyed state, Greg's tank GLB |
| `models.js` | GLTFLoader for Greg's GLBs: hero-LOD skinned soldiers (SkeletonUtils.clone + one AnimationMixer each), jet, tank |
| `progression.js` | XP, levels, unlocks (localStorage) |
| `player.js` | player data, `updatePlayer(p, dt, inp, isLocal)` for any player (host simulates remote players too), the three weapons, revive (allies and teammates), restock |
| `jet.js` | the airstrike jet: flight model, bombs, missiles, chase/cockpit camera, bomb-impact reticle, `?strike=auto` fallback |
| `map.js` | M-key tactical map and squad orders |
| `hud.js` | DOM HUD (checkpoint bar, compass, ammo, health, capture/revive bars, jet HUD) |
| `fx.js` | GPU point particles (fire / smoke / explosion atlases or soft circles), tracers, instanced debris, scorch decals, bullet holes, flash lights, screen shake |
| `audio.js` | WebAudio synth for every sound + sample playback (`play`, `sampleLoop`). The synth is the fallback when a sample is missing or fails |
| `assets.js` | loads `assets/manifest.json` (Greg's pack) and wires textures, atlases, UI icons, and sounds |
| `touch.js` | phone controls |
| `net-coop.js` | online co-op (Hoppy, extended): PeerJS / BroadcastChannel transports, lobby, host snapshots + FX events, client prediction/interpolation, per-player jets, remote revives, co-op HUD |

### For Greg (assets)
- `assets/manifest.json` is the only list the game reads. Swap or add files there. Remove an entry and the game falls back to the procedural version for it. Nothing outside the manifest is requested, so there are no 404s.
- Sound keys: `rifle`, `reload`, `launcher`, `explosion`, `explosionLarge`, `collapse`, `pickup`, `capture`, `allyDown`, `revive`, `flameStart`/`flameLoop`/`flameEnd`, `fireLoop` (volume follows distance to the nearest fire), `step`, `music`. Arrays mean a random variant per play.
- Batch 2 and 3 keys: `jetLoop`, `jetBoost`, `bombWhistle`, `missileLaunch`, `missileFlyby`, `victory`, `defeat`, `tankLoop`, `cannon`, `barrageLaunch`, `incoming`, `siren`. Models: `models.soldierAlly`, `soldierEnemy`, `jet`, `tank`.
- Still unwired, because no file exists yet: enemy voice barks.
- Facades are your wall texture (4 world units per tile) with our window grid drawn on top. The matching burnt texture swaps in when a building is 45% charred.

## Online co-op (2–4 players)
1. On the menu, click **HOST CO-OP (2–4P)**. You get a room code and an invite link (`…/#room=CODE`); **COPY LINK** and send it.
2. Friends open the link (or type the code and click **JOIN**). Everyone appears in the lobby roster in their slot colour (yellow, cyan, green, purple).
3. The host clicks **LAUNCH CO-OP**. Late joiners drop straight into a running match.

How it works: PeerJS WebRTC, star topology. The **host runs the whole simulation** (armies, tanks, barrages, fire, checkpoints). Clients send input at ~30 Hz and predict their own movement, and the host sends snapshots at 15 Hz plus FX events. Snapshots carry players, units, buildings, checkpoints, orders, projectiles, tanks, medkits, and squad level. Events cover gunfire, explosions, barrages, cannon shots, XP awards, and messages.
- Teammates are drawn as soldiers tinted in their slot colour, with a big coloured marker. They show on the compass and the M map (✚ when downed, ✈ in a jet). The co-op panel (top left) lists everyone's HP or state, plus the room, the squad level, and ping.
- **Revive each other:** hold E next to a downed teammate. AI allies also run to downed players. Bleed-out, give up (Space), and respawn work per player.
- **Airstrikes are per player:** every player can fly their own jet at the same time, and the other players see it.
- **Map orders** from clients go to the host, so every squad order is shared.
- **Heavy weapons in co-op:** tanks and barrages target whichever player is nearest (60% of barrages land on a random player). A barrage on a teammate shows its circles to everyone and is labelled with their name. It only says "YOUR POSITION" for the target.
- **XP is squad-wide:** the host awards XP and every award reaches every player's saved profile. Gameplay unlocks in a co-op match (max HP, mags, airstrike timers, …) follow the **host's** level, shown as "SQUAD LV" on the co-op panel.
- Same browser, multiple tabs (no network): add `?transport=local`, e.g. `http://localhost:8812/?transport=local`, then host in one tab and open the invite link in others.
- PeerJS uses the public PeerJS cloud broker plus Google and Twilio STUN. There is no TURN server, so some strict NATs or corporate networks won't connect.

## Tests
```bash
python3 -m http.server 8812 &   # from this folder
node tests/smoke.cjs            # headless Chrome (SwiftShader), writes shots/*.png
node tests/coop.cjs             # 3 tabs over ?transport=local + a PeerJS sanity check, writes shots/coop_*.png
node tests/campaign.cjs         # district gating, 90 s hold, save + CONTINUE, keep stages I-III, Last Stand, victory clears save
node tests/allyai.cjs 8 3      # ally-AI A/B sim (tactics off vs on): capture times, deaths, kills, AI cost
node tests/perf.cjs             # frame-cost profile: draw calls, triangles, render/sim ms (QUALITY=low|med|high)
node tests/pace.cjs             # campaign pacing estimate with a stand-in player (prints sim minutes per milestone)
URL=https://deli6767.github.io/siege-of-ash/ node tests/live.cjs   # published build: solo + campaign + a real PeerJS join
```
The co-op test checks room creation and the invite link, 3-player lobby, launch, client movement and shooting through the host, building fire and collapse sync, shared checkpoint capture, host↔guest revives, simultaneous per-player jets and bombs, **tank spawn, movement and destruction sync, a barrage on a guest (rings, label, banner, shells land), squad XP and level sync, medkit sync, identical campaign state on all tabs**, the PeerJS transport, and zero console errors across tabs.
The smoke test covers loading with zero console errors and zero failed requests, Greg's GLB soldiers, jet and tank plus their sounds, elites and heavies, the noise AI, medkits, a tank aiming, firing, shrugging off rifle fire and dying to grenades, an artillery barrage (circles, banner, siren chain, explosions igniting buildings), XP and level unlocks, day-to-dusk lighting, the victory sting, both armies spawning, the asset pack wiring, rifle fire and hits, reload, the flamethrower igniting and damaging a building, fire spreading, a collapse, a grenade explosion damaging a building, checkpoint capture plus respawn moving there, the player going down and an allied bot reviving them, giving up with Space or bleeding out and respawning at the most recently captured checkpoint, ally down and E-revive, restock, opening the map and ordering a squad, the jet run (bombs, missiles, explosions, return to the soldier, cooldown), Greg's gunship model (spinning rotors, minigun and rocket samples, rockets leaving the pods), the keep falling into a victory, and the phone touch UI.

## Known gaps / TODO
- Co-op has no host migration: if the host leaves, the match ends for everyone. There's no TURN relay. Clients only predict their own movement; everything else is host-authoritative with ~70 ms snapshot spacing plus network latency. Campaign progress saves for solo players and co-op hosts only. Guests don't get a campaign save.
- Only the nearest ~20 soldiers use the skinned models, and the far ones are box figures. There's no cover system beyond strafing, and the nav is a street-graph A*. Tanks use the same street graph and can't enter rubble-free alleys.
- Building interiors aren't enterable. Rubble doesn't block movement.
- Balance is a first pass (tanks 900 HP, barrages 140 dmg / 10 m). Enemy reinforcements are endless while the keep stands.
- Performance: headless SwiftShader does about 5–25 fps at 1280×720 (~1000 draw calls in the city). A real GPU should be much faster. Use `?quality=low` on phones.
