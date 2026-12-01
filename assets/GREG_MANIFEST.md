# Siege of Ash — asset pack

Procedural pack for Smith's three.js game (batch 1: SFX, music, textures, sprites, UI; batch 2: jet/missile SFX, victory/defeat stings, rigged soldier models, jet model; batch 3: enemy tank model, tank/barrage/siren SFX; batch 4: gunship model, rotor/minigun/rocket SFX). Use the `.ogg` files in the browser (the `.wav` masters stay in this folder for editing, but they are left out of `siege-assets.zip` to keep the download small). All sounds are synthesized (numpy + ffmpeg); none were recorded or heard by a person, so levels and timbre are a first guess.

Sample rate: 44.1 kHz. Loops were highpassed at 20 Hz (circular, zero-phase) and DC-removed so the wrap is seamless in the WAV. Ogg/Vorbis may add a very small lossy bump at the loop point (~0.0003–0.002).

---

## Audio (`audio/`)

| File (use `.ogg` in-game) | What it is | Length | Channels | Loop | Ogg size |
|---|---|---|---|---|---|
| `music_battle_loop` | War-drums bed with kick/snare, toms, hats, D-minor horn stabs and a low drone. 8 bars at 108 BPM; loop lands on a downbeat. | 17.78 s | stereo | yes | 283 KB |
| `sfx_rifle_shot_1` | Rifle crack, body, room tail, casing clink (variant A) | 0.70 s | mono | no | 11 KB |
| `sfx_rifle_shot_2` | Rifle shot variant B | 0.70 s | mono | no | 11 KB |
| `sfx_rifle_shot_3` | Rifle shot variant C | 0.70 s | mono | no | 10 KB |
| `sfx_rifle_reload` | Mag out, mag in, bolt charge | 1.10 s | mono | no | 10 KB |
| `sfx_flamethrower_start` | Ignite whoosh, play once when the trigger is pulled | 0.55 s | mono | no | 10 KB |
| `sfx_flamethrower_loop` | Roaring jet + hiss, start after `_start` while the trigger is held | 3.02 s | mono | yes | 38 KB |
| `sfx_flamethrower_end` | Flame-out pop and hiss, play when the trigger is released | 0.70 s | mono | no | 12 KB |
| `sfx_grenade_launch` | Thunk, mechanical click, short whoosh | 0.70 s | mono | no | 10 KB |
| `sfx_explosion_large` | Building / grenade blast (crack, boom, rumble, debris). DC-removed. | 2.40 s | mono | no | 29 KB |
| `sfx_explosion_med` | Smaller explosion. DC-removed. | 1.40 s | mono | no | 19 KB |
| `sfx_fire_crackle_loop` | Burning / crackling bed for spreading fire | 5.05 s | mono | yes | 73 KB |
| `sfx_building_collapse` | Long rumble, break, falling debris | 3.40 s | mono | no | 41 KB |
| `sfx_ammo_pickup` | Short pickup sting | 0.45 s | mono | no | 7 KB |
| `sfx_checkpoint_capture` | Capture confirmation sting | 1.30 s | mono | no | 8 KB |
| `sfx_ally_down` | Ally-down cue | 0.90 s | mono | no | 10 KB |
| `sfx_ally_revive` | Revive cue | 1.00 s | mono | no | 14 KB |
| `sfx_footstep_rubble_1` | Footstep on rubble, variant A | 0.35 s | mono | no | 6 KB |
| `sfx_footstep_rubble_2` | Footstep on rubble, variant B | 0.35 s | mono | no | 6 KB |

Flamethrower chain: play `start`, then loop `sfx_flamethrower_loop` until release, then play `end`. Pick a random `sfx_rifle_shot_*` per shot.

### Batch 2 audio: jets, missiles, stings

Same pipeline (44.1 kHz, 16-bit WAV master + libvorbis q6 OGG). Synthesized only; nobody has listened to them. Levels are set to roughly match batch 1 (RMS 0.10 to 0.15, peaks under 0.83).

| File (use `.ogg` in-game) | What it is | Length | Channels | Loop | Ogg size |
|---|---|---|---|---|---|
| `sfx_jet_engine_loop` | Jet engine bed: low rumble, mid roar, turbine whine (~1.65 kHz) and combustion buzz. Built to repeat exactly (every partial and LFO lands on whole cycles in 4 s), then circular 20 Hz HP and DC-removed. | 4.00 s | mono | **yes** | 48 KB |
| `sfx_jet_boost` | Afterburner kick: thump, roaring burst that brightens then fades, crackle pops | 1.60 s | mono | no | 24 KB |
| `sfx_bomb_whistle` | Falling-bomb whistle, 1500 → 520 Hz glide, getting louder; ends on a short fade, so the impact comes from the explosion SFX | 2.80 s | mono | no | 32 KB |
| `sfx_missile_launch` | Ignition pop, low thump, rocket roar that thins out as it leaves | 1.40 s | mono | no | 20 KB |
| `sfx_missile_flyby` | Doppler pass, left → right (missile at 140 m/s, 18 m away). Pitch drop is audible on the motor tone. Closest point at ~1.15 s. | 2.60 s | **stereo** | no | 48 KB |
| `music_victory_sting` | Snare-roll pickup → brass D–D–A fanfare → held D-major chord with timpani hits and cymbal. 108 BPM, D, to match `music_battle_loop`. | 4.70 s | stereo | no | 88 KB |
| `music_defeat_sting` | Slow dirge: two heavy drum hits, brass line falling A3 → F3 → D3 into a dark D-minor chord, low gong and rumble tail. 108 BPM. | 5.70 s | stereo | no | 68 KB |

QA (WAV): every DC offset is under 0.0004. Engine loop wrap step 0.0009 in the decoded OGG (typical sample-to-sample step is ~0.054), so no click.

Suggested chains:
- Airstrike pass: loop `sfx_jet_engine_loop` on a `PositionalAudio` attached to the jet (`setRefDistance(20)`, and scale `playbackRate` 0.9–1.15 with throttle). Play `sfx_jet_boost` when the player boosts.
- Bomb drop: `sfx_bomb_whistle` at release, then `sfx_explosion_large` on impact (if the fall is shorter than 2.8 s, start the whistle with an offset so it ends at impact).
- Missiles: `sfx_missile_launch` at the rail, `sfx_missile_flyby` for one passing the player. The flyby is pre-panned stereo, so play it as plain `THREE.Audio`, not `PositionalAudio`.
- End screen: fade `music_battle_loop` out over ~0.5 s, then play `music_victory_sting` or `music_defeat_sting` once (`setLoop(false)`).

### Batch 3 audio: tanks, rocket barrage, siren

Same pipeline and QA as before. Synthesized only; nobody has listened to them.

| File (use `.ogg` in-game) | What it is | Length | Channels | Loop | Ogg size |
|---|---|---|---|---|---|
| `sfx_tank_engine_loop` | Diesel idle/drive: ~32 Hz uneven cylinder pulses, sub hum, low rumble, mechanical whir, and 22 metallic track-link clanks per loop. Built periodic (clanks wrap around), then rotated so the loop point sits in the quietest spot. | 4.00 s | mono | **yes** | 48 KB |
| `sfx_tank_cannon` | Main gun: sharp crack, deep 95→28 Hz boom, blast body, long rumble tail, three slap-back echoes off buildings (0.23 / 0.41 / 0.67 s) | 3.20 s | mono | no | 32 KB |
| `sfx_barrage_launch` | Distant ripple of 12 rocket launches across ~2.4 s, panned left→right, dulled for distance, rolling echo tail | 4.20 s | **stereo** | no | 68 KB |
| `sfx_barrage_incoming` | Incoming rocket scream. Pitch **rises** 380→950 Hz with a buzzy, rasping tone and roaring noise, getting louder until it cuts at impact. This is the opposite of `sfx_bomb_whistle`, which is a clean tone that falls. | 2.50 s | mono | no | 32 KB |
| `sfx_warning_siren` | Air-raid siren with two rotors a minor third apart. One full wail per loop (rise ~2.6 s, hold, fall, low growl) with city echo. Every partial lands on whole cycles, so the loop is seamless. | 8.00 s | **stereo** | **yes** | 84 KB |

QA: DC under 0.0002 on all five. Decoded OGG wrap steps: engine loop 0.0035 (typical sample-to-sample step 0.016), siren 0.0054 (typical 0.050), so neither clicks. RMS 0.11–0.17, peaks ≤ 0.87, matching the pack.

Suggested chains:
- **Tank:** loop `sfx_tank_engine_loop` on a `PositionalAudio` child of the tank root (`setRefDistance(12)`, `playbackRate` 0.85 at idle up to 1.2 at full speed). Play `sfx_tank_cannon` as a `PositionalAudio` at `barrel_tip` per shot (`setRefDistance(25)`, so it stays loud from far away), and spawn `spr_muzzle_flash` plus `spr_smoke_atlas` there too.
- **Barrage** (siren → launch → incoming → explosion):
  1. `sfx_warning_siren`: plain `THREE.Audio` with `setLoop(true)`; let it run 1–2 wails (8–16 s), or stop it when the barrage lands.
  2. `sfx_barrage_launch`: plain `THREE.Audio` (pre-panned stereo, distant) when the rockets fire.
  3. `sfx_barrage_incoming`: `PositionalAudio` at each impact point, started 2.5 s before impact (or `play(delay)`). Stagger 3–6 copies by 0.15–0.4 s with `playbackRate` 0.9–1.1 so they don't phase.
  4. `sfx_explosion_large` (or `_med`) at each impact, exactly when its incoming sound ends.

### Batch 4 audio: gunship

Same pipeline and QA as before. Synthesized only; nobody has listened to them.

| File (use `.ogg` in-game) | What it is | Length | Channels | Loop | Ogg size |
|---|---|---|---|---|---|
| `sfx_heli_rotor_loop` | Rotor bed: 13 Hz two-blade "whop-whop" (52 pulses in 4 s, same rate as the game's synth LFO), low thump, mid air-chop, turbine stack (~210 Hz) with gentle FM, compressor hum, and light gearbox rattle locked to the blade pass. Built periodic (every partial and LFO lands on whole cycles), circular 20 Hz HP, DC-removed, then rotated so the loop point sits in the quietest spot. | 4.00 s | mono | **yes** | 46 KB |
| `sfx_minigun` | Tight 7-round gatling burst at the game's 0.055 s fire interval: sharp mid-high cracks, short mechanical clacks, a light barrel-spin whir, almost no tail. Kept short so Smith's `play('minigun', …, 0.95–1.05)` retrigger with pitch variation stacks into a continuous stream instead of a muddy boom. | 0.42 s | mono | no | 10 KB |
| `sfx_rocket_launch` | Pod rocket: ignition pop, low thump, rushing roar that thins as it leaves, a little rising rasp. Tighter than `sfx_missile_launch` (0.80 s vs 1.40 s) so a 4-round salvo at 0.13 s spacing stays readable. | 0.80 s | mono | no | 12 KB |

QA: DC under 0.0002 on all three WAVs. Decoded OGG wrap step on the rotor loop is 0.019 (typical sample-to-sample step 0.024), so it shouldn't click; the wrap sits in a quieter but not silent part of a continuous whop bed, which is why the step is larger than the jet-engine loop's. RMS 0.13–0.14, peaks ≤ 0.88, matching the pack.

Suggested hooks (these are the keys in `assets/manifest.json`; `audio.js` already looks them up by name):
- `heliLoop` → `audio/sfx_heli_rotor_loop.ogg`. `heliRotor()` will `sampleLoop('heliLoop', level * 0.8)` in place of the synth. A `PositionalAudio` on the gunship (`setRefDistance(20)`) is even better if you wire it that way later; the sample itself is mono.
- `minigun` → `audio/sfx_minigun.ogg`. Played from `minigun()` at volume 0.5 with `playbackRate` 0.95–1.05, retriggered as fast as the 45 ms debounce allows.
- `rocketLaunch` → `audio/sfx_rocket_launch.ogg`. Played from `rocket()` at volume 0.7, rate 1.1, once per rocket in the salvo.

---

## Textures (`textures/`) — 512×512 RGB, tileable

| File | What it is | Size | Loop / tile |
|---|---|---|---|
| `tex_brick.png` | Red brick wall | 512×512 | tile |
| `tex_brick_burnt.png` | Scorched brick | 512×512 | tile |
| `tex_concrete.png` | Grey concrete | 512×512 | tile |
| `tex_concrete_ash.png` | Ash-stained concrete | 512×512 | tile |
| `tex_asphalt.png` | Dark asphalt / street | 512×512 | tile |
| `tex_metal_rust.png` | Rusted metal | 512×512 | tile |
| `tex_wood_charred.png` | Charred wood grain | 512×512 | tile |
| `tex_plaster_cracked.png` | Cracked plaster | 512×512 | tile |
| `tex_rubble.png` | Dirt and grey/brown pebbles (no rainbow tint) | 512×512 | tile |
| `tex_ash_ground.png` | Ashy ground | 512×512 | tile |

---

## Sprites (`sprites/`) — RGBA, transparent background

| File | What it is | Size | Frames |
|---|---|---|---|
| `spr_fire_atlas.png` | Animated fire (white-yellow core, orange body, red tips) | 1024×128 | **8 × 128 px, horizontal strip** |
| `spr_explosion_atlas.png` | Fireball → dark smoke (flash, irregular fireball, billowing smoke) | 2048×256 | **8 × 256 px, horizontal strip** |
| `spr_smoke_atlas.png` | Dark grey smoke puffs, rising and looping | 1024×128 | **8 × 128 px, horizontal strip** |
| `spr_muzzle_flash.png` | Single muzzle flash, long axis to the +X (barrel) side | 128×128 | 1 frame |
| `spr_bullet_hole.png` | Decal, dark hole with cracks | 64×64 | 1 frame |

Suggested playback: fire and smoke at ~10–12 fps (loop); explosion at ~10–14 fps (one-shot, then hide the sprite).

---

## UI (`ui/`)

| File | What it is | Size |
|---|---|---|
| `ui_rifle.png` | Loadout / weapon icon, rifle | 128×128 |
| `ui_flamethrower.png` | Loadout / weapon icon, flamethrower | 128×128 |
| `ui_grenade.png` | Loadout / weapon icon, grenade launcher | 128×128 |
| `ui_ammo.png` | Ammo point / restock icon | 128×128 |
| `ui_checkpoint.png` | Checkpoint flag icon | 128×128 |
| `ui_revive.png` | Revive / med cross icon | 128×128 |
| `ui_crosshair.png` | Center crosshair, transparent | 64×64 |

Icons sit on a dark rounded plate with an orange rim, except the crosshair (bare marks only).

---

## Models (`models/`): batch 2, binary glTF (`.glb`)

All three pass the Khronos glTF Validator (0 errors, 0 warnings) and load with three.js r187 `GLTFLoader`. Clips were played through `AnimationMixer`, and the skinned bounding boxes were checked. Everything is procedural (flat-shaded, no textures, one colored material per part). Nobody has played with them in the game yet.

Conventions: **Y-up, 1 unit = 1 metre, the model faces +Z**, feet at y = 0, origin between the feet. No scale is needed if the game uses metres. Soldiers are ~1.81 m tall and the jet is ~14.2 m long (16.8 m with the flame) with a 10.4 m wingspan.

| File | What it is | Triangles | Skinned | Clips |
|---|---|---|---|---|
| `mdl_soldier_ally.glb` | Allied rifleman. Olive shirt, tan-drab trousers, brown webbing vest, dome helmet with brim and goggles, backpack with bedroll and radio antenna, tan armband, rifle in hands. | 1,228 | yes (16 bones, rigid weights) | `idle`, `walk`, `run`, `shoot`, `downed` |
| `mdl_soldier_enemy.glb` | Enemy rifleman. Charcoal uniform, rust-red vest and shoulder pads, dark-red flared helmet, gas mask with **glowing red lenses** (emissive) and filter can, red insignia, no backpack. | 1,328 | yes (same 16 bones) | same five clips |
| `mdl_jet.glb` | Low-poly twin-tail attack jet: nose, canopy, dorsal spine, side intakes, swept wings, stabilizers, canted twin fins with tan markings, nozzle, 4 missiles on pylons, emissive afterburner cone. | 870 total (airframe 494; 4 × missile+pylon 84; flame 40) | no | `afterburner_flicker` (0.30 s scale flicker on the flame) |

**Soldier skeleton** (bone node names): `hips` (root) › `spine` › `chest` › `head`; `chest` › `upperArm_L/R` › `forearm_L/R` › `hand_L/R`; `hips` › `thigh_L/R` › `shin_L/R` › `foot_L/R`. `_L` is the character's own left (+X). The rifle is skinned to `hand_R`. Every vertex follows exactly one bone (rigid skinning, so no stretching), and the joints are covered by small spheres.

**Clips**: same names and tracks on both soldiers, so the skins are interchangeable. All loop. All are **in place** (no root motion), and every keyframe is grounded so the lowest point stays at y = 0.

| Clip | Length | Notes | Suggested move speed |
|---|---|---|---|
| `idle` | 2.00 s | Low-ready, slight breathing sway. Also the default pose with no clip playing. | 0 |
| `walk` | 1.00 s | Rifle at low ready, hip sway and bob | ~1.5 m/s |
| `run` | 0.64 s | Forward lean, longer stride, rifle tucked | ~3.6 m/s |
| `shoot` | 0.36 s | Shouldered aim with feet staggered; recoil kick at 0.03 s, then recovery. Loop it for sustained fire, or play once per shot. Barrel points +Z (same as the model). | 0 (or blend with walk via weights) |
| `downed` | 2.40 s | Lying on the back with one knee up, rifle across the chest, head turned, slow laboured breathing. Body extends about −0.8 m to +1.0 m along Z, so give it room. | 0 |

**Materials** (names are stable, so recolor or tint them in code): soldiers use `uniform`, `pants`, `gear`, `helmet`, `boots`, `skin`, `weapon`, `accent` and `lens`. The enemy's `lens` is emissive, and its `skin` is the dark gas-mask rubber. The jet uses `jet_body`, `jet_dark`, `canopy`, `marking`, `missile`, `missile_tip` and `afterburner` (emissive).

**Jet named nodes**: `jet` (root), `jet_airframe`, `missile_L1`, `missile_L2`, `missile_R1`, `missile_R2` (hide one when it fires), and `afterburner` (emissive cone behind the nozzle; hide it, or scale `z` with throttle).

Limitations (honest): low-poly blocky style with rigid limbs, no faces or fingers, and no textures or normal maps. There are no transition clips (e.g. no "fall down" clip): crossfade straight into `downed`. The left hand is placed by IK on the handguard, so it can sit a couple of cm off the rifle at some frames. `shoot` has no muzzle socket, so spawn `spr_muzzle_flash` at the rifle tip: roughly `hand_R` local (0, 0.05, 0.82).

---

### Batch 3 model: `mdl_tank_enemy.glb`

Passes the Khronos glTF Validator with 0 errors and 0 warnings. Its one info message, `NODE_EMPTY`, is the intended empty `barrel_tip` locator. Loads with three.js r187 `GLTFLoader`. A load test confirmed that rotating `turret` 90° and pitching `barrel` 15° leaves the hull's bounding box exactly unchanged, and that `barrel_tip` world position and direction follow correctly (rest: tip at (0, 1.88, 6.23), direction (0, 0, 1); turret +90°: direction (1, 0, 0); plus 15° elevation: direction (0.966, 0.259, 0)). Procedural and flat-shaded; nobody has driven it in the game yet.

- **Conventions:** Y-up, metres, faces **+Z**, tracks on y = 0, origin at hull centre on the ground.
- **Size:** hull and tracks are ~7.2 m long (7.4 m including the rear exhausts) and 3.7 m wide over the skirts. The turret roof is at 2.24 m and the cupola top at ~2.6 m (the antenna reaches 4.0 m). The gun overhangs the front, so the muzzle sits at z = +6.23 at rest.
- **Triangles: 4,596 total.** Hull with tracks, skirts and detail: 1,972. Turret: 520. Barrel: 232. 12 road wheels × 92. Drive sprockets and idlers: 4 × 192.
- **Materials** (fixed names, enemy palette): `tank_hull` (charcoal), `tank_armor` (rust-red plates, skirts, bustle, fuel drums), `tank_dark` (gun-metal: grilles, exhausts, muzzle brake), `tank_track`, `tank_wheel`, `tank_accent` (red insignia and ID stripe), `tank_lens` (emissive glowing red headlights and periscopes, matching the enemy soldiers' lenses).

**Node hierarchy:**

```
tank_enemy                (root; move/rotate this to drive the tank)
└─ body                   (idle_rumble shakes this; everything rides on it)
   ├─ hull                (static hull + tracks + skirts mesh)
   ├─ turret              (pivot = turret ring at (0, 1.42, -0.35); rotate .rotation.y to traverse)
   │  └─ barrel           (pivot = mantlet trunnion, turret-local (0, 0.46, 1.70); rotate .rotation.x to elevate)
   │     └─ barrel_tip    (empty, barrel-local (0, 0, 4.88) = muzzle; its +Z is the firing direction)
   ├─ wheel_L1..wheel_L6, wheel_R1..wheel_R6   (road wheels, spin on X)
   └─ sprocket_L, sprocket_R, idler_L, idler_R
```

**Clips:**
- `idle_rumble` (0.50 s, loop): a few mm of engine shake on `body`.
- `drive` (1.00 s, loop): every wheel, sprocket and idler turns once forward about X. Road-wheel radius is 0.37 m, so one loop covers 2.32 m. Set `action.timeScale = speed / 2.32` (negative to reverse).

The clips never touch `turret` or `barrel`, so aiming code and clips can run together.

**Limitations (honest):**
- The track belt is solid geometry with fixed grousers. It doesn't scroll (there are no UVs or textures); only the wheels turn.
- Sprockets and idlers turn at road-wheel speed, which is slightly wrong for their smaller radius but invisible at game distances.
- There's no recoil clip; for a kick, nudge `barrel.position.z` back ~0.25 m and ease it out.
- No destroyed variant. Tint the materials dark or swap to a burnt look in code, and use `spr_fire_atlas` and `spr_smoke_atlas`.
- No hatch/MG nodes to animate; there's no interior and no physics hull.

---

### Batch 4 model: `mdl_gunship.glb`

Low-poly olive-drab attack helicopter (tandem stepped cockpits, stub wings with rocket pods, chin minigun, skids, four-blade main and tail rotors). Written for the hooks in `heli.js`. A load test confirmed that spinning `rotor_main` about local Y and `rotor_tail` about local X leaves each hub at its node origin, and that the `gun` node sits at the procedural chin hook after the game's 180° Y. Procedural and flat-shaded; nobody has flown it in the game yet.

- **Conventions:** Y-up, metres, nose faces **+Z**. Origin is mid-fuselage (same as the procedural stand-in), not on the skids. `heli.js` already does `m.rotation.y = Math.PI` because the in-game gunship faces −Z.
- **Size:** airframe is **14.30 m** long (nose tip z = +5.10, tail fin z = −9.20). Including the gun barrels and tail-rotor disc the body is 15.05 m; the main-rotor tips push the overall AABB to 17.26 m long and 14.30 m across. Height from skid bottom (y = −1.57) to the tail-rotor tip is 4.45 m. Main rotor diameter is 14.30 m.
- **Triangles: 2,858 total.** Airframe (fuselage, boom, wings, fin, skids, mast, canopies, lights): 1,466. Main rotor: 400. Tail rotor: 116. Chin gun: 300. Each rocket pod: 288 (×2).
- **Materials** (fixed names): `heli_body` (olive drab), `heli_dark` (gunmetal: rotors, mast, engines, skids, gun, pods), `canopy` (dark glass, same as the jet), `marking` (tan side flashes, fin flash, wing-tip and blade-tip marks), `rocket` / `rocket_tip` (pale tubes with red noses, same as the jet missiles), `nav_red` / `nav_green` (emissive port/starboard wing-tip lights). Red is on +X (character left / port).

**Node hierarchy:**

```
gunship                   (root; heli.js parents this and yaws it 180°)
├─ airframe               (static hull, boom, wings, fin, skids, mast, canopies)
├─ rotor_main             (pivot = mast top at (0, 1.80, 0.15); rotate .rotation.y)
├─ rotor_tail             (pivot = starboard side of the fin at (−0.42, 1.62, −8.70); rotate .rotation.x)
├─ gun                    (pivot = chin at (0, −1.15, +2.6); barrels along local +Z; rotate .rotation.x to pitch)
├─ rocket_pod_L           (character left, +X, at (2.30, −0.60, −0.20))
└─ rocket_pod_R           (character right, −X, at (−2.30, −0.60, −0.20))
```

After `m.rotation.y = Math.PI`, the gun lands at (0, −1.15, −2.6) in the group, which is the procedural stand-in's hook. The barrel's local +Z becomes in-game forward (−Z), so `ud.gun.rotation.x = clamp(s.aim + 0.3, −1.1, 0.2)` pitches it the right way (negative X = muzzle down). `rotor_main` and `rotor_tail` have identity rotations and geometry centred on their node origins, so the existing `poseHeliMesh` spin is clean.

**Hook in game code:**

```js
// js/heli.js
HELI_ASSETS.model = 'assets/models/mdl_gunship.glb';
```

```json
// assets/manifest.json (sample keys audio.js already looks up)
"heliLoop": ["audio/sfx_heli_rotor_loop.ogg"],
"minigun": ["audio/sfx_minigun.ogg"],
"rocketLaunch": ["audio/sfx_rocket_launch.ogg"]
```

**Limitations (honest):**
- Low-poly, flat-shaded, no textures, no interior, no rotor-blur disc (the procedural stand-in had a translucent disc; this model does not, because the writer has no blended materials).
- The rocket "tubes" are just noses peeking out of each pod, not separately hideable missile nodes.
- No destroyed variant and no retracting gear. The skids are static.
- The tail-rotor hub has a ~3 cm local-X bias (a small cap on the outer face), which is invisible at game distance and does not walk the pivot when it spins.
- Main rotor has no coning / collective; it only spins about Y.

---

## Previews

| File | What it is |
|---|---|
| `preview_textures.png` | Contact sheet of all 10 tileable textures |
| `preview_sprites.png` | Atlas strips plus muzzle, bullet hole, and UI icons |
| `preview_models.png` | Batch 2: both soldiers in every clip (rendered from the GLB data with a CPU skinning check), plus the jet from 5 angles, plus the enemy tank (front 3/4, side, rear 3/4, top, and turret yawed 60° with the barrel raised 15° to show the pivots), plus the gunship (front 3/4, side, rear 3/4, top, and rotors spun with the chin gun pitched down 25° to show the pivots) |

---

## three.js wiring notes

**Audio.** Load the `.ogg` files, not the `.wav` files.

```js
const listener = new THREE.AudioListener();
camera.add(listener);

const loader = new THREE.AudioLoader();
function loadSfx(url, { loop = false, volume = 1 } = {}) {
  const sound = new THREE.Audio(listener);
  loader.load(url, (buffer) => {
    sound.setBuffer(buffer);
    sound.setLoop(loop);
    sound.setVolume(volume);
  });
  return sound;
}

const fireLoop = loadSfx('audio/sfx_fire_crackle_loop.ogg', { loop: true, volume: 0.4 });
const music = loadSfx('audio/music_battle_loop.ogg', { loop: true, volume: 0.35 });
// PositionalAudio + setRefDistance for world gunshots / explosions / crackling buildings.
```

**Textures.** All 512px maps are seamless. Use repeat wrapping (and sRGB for color maps):

```js
tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
tex.colorSpace = THREE.SRGBColorSpace;
tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
// e.g. street tiling
tex.repeat.set(8, 8);
```

**Atlas sprites.** Horizontal strip of `N` frames. Drive the frame with `texture.offset` / `texture.repeat` on a `SpriteMaterial` (or a plane `MeshBasicMaterial`).

```js
function makeAtlasSprite(map, frames, { additive = false } = {}) {
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.repeat.set(1 / frames, 1);
  map.offset.set(0, 0);
  const mat = new THREE.SpriteMaterial({
    map,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
  return { sprite: new THREE.Sprite(mat), map, frames };
}

function setAtlasFrame(map, frames, i) {
  map.offset.set((i % frames) / frames, 0);
}

// fire / smoke: loop frames. explosion: play 0..7 once.
// Additive blending usually looks better on spr_fire_atlas and spr_muzzle_flash.
// spr_explosion_atlas and spr_smoke_atlas should stay on NormalBlending so the
// smoke stays grey instead of blowing out to white.
```

Frame layout recap:

- `spr_fire_atlas.png` — 8 frames × 128 px, strip 1024×128, `repeat.set(1/8, 1)`
- `spr_smoke_atlas.png` — 8 frames × 128 px, strip 1024×128, `repeat.set(1/8, 1)`
- `spr_explosion_atlas.png` — 8 frames × 256 px, strip 2048×256, `repeat.set(1/8, 1)`

`spr_bullet_hole.png` is a decal: `polygonOffset = true` on walls, or a small `THREE.Sprite` / projected decal. `ui_crosshair.png` is a screen-space overlay, not a world sprite.

**Models (batch 2).** Use `GLTFLoader` (+ `SkeletonUtils.clone` for many soldiers; a plain `.clone()` breaks skinned meshes).

```js
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const gltfLoader = new GLTFLoader();
const [ally, enemy, jet] = await Promise.all([
  gltfLoader.loadAsync('models/mdl_soldier_ally.glb'),
  gltfLoader.loadAsync('models/mdl_soldier_enemy.glb'),
  gltfLoader.loadAsync('models/mdl_jet.glb'),
]);

function spawnSoldier(src /* ally or enemy gltf */) {
  const root = SkeletonUtils.clone(src.scene);          // 1 unit = 1 m, faces +Z, feet at y=0
  root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; } });
  const mixer = new THREE.AnimationMixer(root);
  const actions = {};
  for (const clip of src.animations) actions[clip.name] = mixer.clipAction(clip); // idle walk run shoot downed
  let current = actions.idle; current.play();
  function play(name, fade = 0.2) {
    const next = actions[name];
    if (next === current) return;
    next.reset().play();
    current.crossFadeTo(next, fade, false);
    current = next;
  }
  return { root, mixer, actions, play };              // call mixer.update(dt) every frame
}

// Facing: the model looks down +Z. If your soldiers move along `dir`:
//   s.root.rotation.y = Math.atan2(dir.x, dir.z);
// Match foot speed: walk ~1.5 m/s, run ~3.6 m/s (or scale action.timeScale = speed / 1.5).
// If your world is not in metres, scale the root, e.g. root.scale.setScalar(unitsPerMetre).
// ~70 skinned soldiers at ~1.3k tris each is ~90k tris; skip mixer.update for far-away soldiers to save CPU.

// Jet (no skeleton). Faces +Z, nose at +7.2 m, nozzle at -7 m.
const jetObj = jet.scene;
const flame = jetObj.getObjectByName('afterburner');
const jetMixer = new THREE.AnimationMixer(jetObj);
jetMixer.clipAction(jet.animations[0]).play();          // afterburner_flicker
flame.visible = boosting;                               // or flame.scale.z = 0.5 + throttle
jetObj.getObjectByName('missile_L1').visible = false;   // after firing it
```

Recoloring example: `root.traverse(o => { if (o.isMesh && o.material.name === 'uniform') { o.material = o.material.clone(); o.material.color.set('#3b4a2a'); } });`

**Tank (batch 3).** Plain `.clone()` is fine (not skinned). Each clone has its own `turret`/`barrel`/`barrel_tip`.

```js
const tankGltf = await gltfLoader.loadAsync('models/mdl_tank_enemy.glb');

function spawnTank() {
  const root = tankGltf.scene.clone(true);        // 7.2 m long, faces +Z, sits on y=0
  const turret = root.getObjectByName('turret');
  const barrel = root.getObjectByName('barrel');
  const tip    = root.getObjectByName('barrel_tip');
  const mixer  = new THREE.AnimationMixer(root);
  const clip = n => THREE.AnimationClip.findByName(tankGltf.animations, n);
  mixer.clipAction(clip('idle_rumble')).play();
  const drive = mixer.clipAction(clip('drive')); drive.play();
  return { root, turret, barrel, tip, mixer, drive };
}

// --- aim the turret (yaw) and barrel (pitch) at a world-space target ---
const _p = new THREE.Vector3(), _local = new THREE.Vector3();
const TRAVERSE_SPEED = THREE.MathUtils.degToRad(30);   // rad/s
const ELEV_MIN = THREE.MathUtils.degToRad(-8);          // gun depression
const ELEV_MAX = THREE.MathUtils.degToRad(20);          // gun elevation
function aimTank(t, target, dt) {
  // yaw: target in body (turret-parent) space, angle around Y from +Z
  _local.copy(target); t.turret.parent.worldToLocal(_local);
  const desiredYaw = Math.atan2(_local.x - t.turret.position.x, _local.z - t.turret.position.z);
  let d = desiredYaw - t.turret.rotation.y;
  d = Math.atan2(Math.sin(d), Math.cos(d));                    // shortest way round
  t.turret.rotation.y += THREE.MathUtils.clamp(d, -TRAVERSE_SPEED * dt, TRAVERSE_SPEED * dt);
  // pitch: target in turret space, relative to the barrel pivot
  _local.copy(target); t.turret.worldToLocal(_local); _local.sub(t.barrel.position);
  const elev = Math.atan2(_local.y, Math.hypot(_local.x, _local.z));
  t.barrel.rotation.x = -THREE.MathUtils.clamp(elev, ELEV_MIN, ELEV_MAX); // NEGATIVE x = muzzle up
}

// --- fire: spawn shell / muzzle flash at the tip, along the barrel ---
function fireTank(t) {
  const pos = t.tip.getWorldPosition(new THREE.Vector3());
  const dir = t.tip.getWorldDirection(new THREE.Vector3());   // unit vector, the barrel's +Z in world space
  spawnShell(pos, dir.multiplyScalar(SHELL_SPEED));            // your projectile code
  spawnMuzzleFlash(pos, dir);                                   // spr_muzzle_flash (additive) + spr_smoke_atlas
  playPositional('audio/sfx_tank_cannon.ogg', pos);
  t.barrel.position.z -= 0.25;                                  // optional recoil; ease back to 1.70 over ~0.4 s
}

// driving: move/rotate t.root; t.drive.timeScale = forwardSpeed / 2.32; t.mixer.update(dt)
// recolor: root.traverse(o => { if (o.isMesh && o.material.name === 'tank_armor') ... })
```

`getWorldDirection` on a non-camera `Object3D` returns its local +Z in world space, which for `barrel_tip` is the firing direction. Call `root.updateMatrixWorld()` first if you aimed this frame before the renderer updated the matrices.

**Gunship (batch 4).** Plain `.clone()` is fine (not skinned). `heli.js` already looks up `rotor_main`, `rotor_tail` and `gun` by name and spins / aims them; just point the hook at the file:

```js
import { HELI_ASSETS } from './heli.js';
HELI_ASSETS.model = 'assets/models/mdl_gunship.glb';
// then load with GLTFLoader and pass the gltf to Heli.setModel(gltf)
// (or whatever loader path already feeds setHeliGltf / setModel).
```

The GLB faces +Z; `buildHeliMesh()` already yaws it 180° so it faces the game's −Z. Do not pre-rotate the file. Audio keys `heliLoop`, `minigun` and `rocketLaunch` (see Batch 4 audio above) replace the synth automatically once they are listed in `assets/manifest.json`.
