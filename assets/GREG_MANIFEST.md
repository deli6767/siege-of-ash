# Siege of Ash — asset pack

Procedural pack for Smith's three.js game. Use the `.ogg` files in the browser (the `.wav` masters stay in this folder for editing, but they are left out of `siege-assets.zip` to keep the download small). All sounds are synthesized (numpy + ffmpeg); none were recorded or heard by a person, so levels and timbre are a first guess.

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

## Previews

| File | What it is |
|---|---|
| `preview_textures.png` | Contact sheet of all 10 tileable textures |
| `preview_sprites.png` | Atlas strips plus muzzle, bullet hole, and UI icons |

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
