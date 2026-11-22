# Siege of Ash (v0.1, first playable)

Browser FPS for Delon. Storm a walled city with your own army, take the enemy checkpoints, burn the city down, and destroy the KEEP. three.js r170 (vendored), no build step, no server code.

Built by **Smith**. Art and sound pack by **Greg** (`assets/`, copied from `/workspace/siege-assets`).

## Run it
```bash
cd siege-of-ash && python3 -m http.server 8812   # any static server works
# open http://localhost:8812/
```
URL flags: `?quality=low` (fewer particles and smaller shadows, good for weak laptops and phones), `?touch` (force touch UI), `?strike=auto` (fallback airstrike: an autopilot jet carpet-bombs a marker instead of you flying it), `?mute`, `?seed=N` (a different city layout), `?test` (no pointer lock on start, used by the tests).

## Controls
| | Desktop | Phone |
|---|---|---|
| Move / look | WASD + mouse (pointer lock), Shift sprint, Space jump | left stick / drag right side |
| Weapons | 1 rifle · 2 flamethrower · 3 grenade launcher · Q or wheel to cycle · R reload | WPN, R |
| Fire | LMB | FIRE |
| Airstrike | 4 or T (60 s cooldown) | ✈ |
| Map / command | M; then 1 = all squads, 2/3/4 = Alpha/Bravo/Charlie, click = move/attack there, right-click = back to auto | MAP |
| Revive | hold E next to a downed ally (1.6 s) | hold E |

**Airstrike = you are the jet.** For about 22 s you fly over the city in a chase camera (V switches to cockpit view). Steer with the mouse or WASD, and hold Shift to boost. LMB drops bombs (a red ring on the ground shows where they will land) and RMB fires missiles at the crosshair. Bombs and missiles make huge explosions that kill troops, wreck buildings, and set them on fire. Your soldier is hidden and can't be hurt during the run. Press 4 to return early. When the run ends you're back on the ground.

## Rules
- **Checkpoints** (★ Camp, A Market, B Mill, C Foundry, D Chapel, E Barracks, F Keep Gate). A side captures a zone by having more soldiers inside it than the other side; you count as 2. The capture bar fills faster when you outnumber them by more. Captured checkpoints become your army's forward spawn, and the one you captured most recently is your respawn point. The enemy counter-attacks about every 40–55 s and can take zones back.
- **The KEEP** only takes 25% damage until you hold the Keep Gate (F).
- **No lives.** When you go down, you drop into a downed state. The nearest allied bot within 30 m runs over and holds to revive you (1.6 s, and your bleed-out pauses while it works). If nobody gets to you within 10 s, or you hold Space (or JMP on a phone) to give up early, you respawn at the checkpoint you captured most recently, or at the Camp.
- **Win:** destroy the keep, or hold every checkpoint. **Lose:** only when every checkpoint, the Camp included, falls.
- **Armies:** up to 36 allies vs 40 enemies at a time, with reinforcements every ~6 s. Allies are split into 3 squads. Some enemies are grenadiers.
- **Fire:** buildings have HP and heat. The flamethrower adds heat fast. Grenades, bombs, missiles, and red barrels add heat plus blast damage. Past the heat threshold a building catches fire, burns down its HP, chars (it switches to Greg's burnt texture), and collapses into smoking rubble. Collapses crush anyone next to them. Fire spreads to neighbours across alleys, and embers sometimes jump across streets.
- **Restock** (green beams): refills ammo, fuel, and health. Each beam has a 20 s cooldown.
- Health regenerates 5 s after you last took damage.

## Code map (`js/`)
| File | What it owns |
|---|---|
| `main.js` | renderer/scene/lights/sky, **game state `G`**, input, camera, view-models, checkpoint capture, win/lose, main loop, test hooks (`window.__soa`) |
| `world.js` | city generation (9×10 street grid, ~175 buildings, keep), spatial grid, raycast/pushOut collision, nav graph + A*, checkpoints, restocks, barrels, facade compositing |
| `fire.js` | building damage → heat → ignite → spread → collapse; fire point-light pool |
| `units.js` | soldier data (`makeUnit`), AI (`Army`: spawn, objectives, targeting, cover-strafe, grenades), instanced soldier renderer (~20 draw calls for 80 soldiers) |
| `combat.js` | hitscan, explosions, projectiles (grenades, bombs, missiles, enemy grenades), damage |
| `player.js` | player data, movement, the three weapons, revive, restock |
| `jet.js` | the airstrike jet: flight model, bombs, missiles, chase/cockpit camera, bomb-impact reticle, `?strike=auto` fallback |
| `map.js` | M-key tactical map and squad orders |
| `hud.js` | DOM HUD (checkpoint bar, compass, ammo, health, capture/revive bars, jet HUD) |
| `fx.js` | GPU point particles (fire / smoke / explosion atlases or soft circles), tracers, instanced debris, scorch decals, bullet holes, flash lights, screen shake |
| `audio.js` | WebAudio synth for every sound + sample playback (`play`, `sampleLoop`). The synth is the fallback when a sample is missing or fails |
| `assets.js` | loads `assets/manifest.json` (Greg's pack) and wires textures, atlases, UI icons, and sounds |
| `touch.js` | phone controls |

### For Greg (assets)
- `assets/manifest.json` is the only list the game reads. Swap or add files there. Remove an entry and the game falls back to the procedural version for it. Nothing outside the manifest is requested, so there are no 404s.
- Sound keys: `rifle`, `reload`, `launcher`, `explosion`, `explosionLarge`, `collapse`, `pickup`, `capture`, `allyDown`, `revive`, `flameStart`/`flameLoop`/`flameEnd`, `fireLoop` (volume follows distance to the nearest fire), `step`, `music`. Arrays mean a random variant per play.
- Not wired yet, so no file exists for these: a jet engine loop (synth for now), a bomb whistle, a missile launch, enemy voice barks, and a soldier model or textures (soldiers are low-poly boxes).
- Facades are your wall texture (4 world units per tile) with our window grid drawn on top. The matching burnt texture swaps in when a building is 45% charred.

## Co-op plan (next step; not built yet)
Everything that matters is plain data on `G`: `G.units[]`, the `G.world.buildings[]` fields `{hp, heat, burning, fire, collapsed}`, `G.world.cps[]` `{owner, prog}`, `G.squadOrders`, and `G.players` (the local player is `G.players.local`). The plan is host-authoritative over PeerJS, like FPS Chess:
1. The host runs the full sim. Clients send input and aim at 30 Hz. They also send shoot, flame, grenade, and strike events.
2. The host broadcasts snapshots at 10–15 Hz: unit positions and states, building deltas, checkpoint states, projectiles, and explosion events. Clients interpolate between them.
3. Remote players get rendered with the soldier instancer (add a 'friend' colour). Revive already works on downed units, so a downed friend becomes a revivable entity.
4. Downed state, bleed-out and respawn are per player (an ally or a friend can revive you). "All checkpoints lost" stays a shared loss.

## Tests
```bash
python3 -m http.server 8812 &   # from this folder
node tests/smoke.cjs            # headless Chrome (SwiftShader), writes shots/*.png
```
The smoke test covers loading with zero console errors and zero failed requests, both armies spawning, the asset pack wiring, rifle fire and hits, reload, the flamethrower igniting and damaging a building, fire spreading, a collapse, a grenade explosion damaging a building, checkpoint capture plus respawn moving there, the player going down and an allied bot reviving them, giving up with Space or bleeding out and respawning at the most recently captured checkpoint, ally down and E-revive, restock, opening the map and ordering a squad, the jet run (bombs, missiles, explosions, return to the soldier, cooldown), the keep falling into a victory, and the phone touch UI.

## Known gaps / TODO
- Single player only (see Co-op plan). No save.
- Soldiers are low-poly box figures with simple leg swing. They have no cover system beyond strafing, and the nav is a street-graph A*.
- Building interiors aren't enterable. Rubble doesn't block movement.
- Balance is a first pass. The enemy cap is 40 and reinforcements are endless while the keep stands.
- Performance: headless SwiftShader does about 20 fps at 1280×720. A real GPU should be much faster. Use `?quality=low` on phones.
