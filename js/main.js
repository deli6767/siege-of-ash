// Siege of Ash — entry point. Builds the scene, owns the game state object G, input, and the main loop.
import * as THREE from 'three';
import { World, CP_DEFS, KEEP_POS, GATE_ID, BOUNDS } from './world.js';
import { Tanks } from './tanks.js';
import { Progression, UNLOCKS, xpFor, MAX_LEVEL, XP } from './progression.js';
import { FX } from './fx.js';
import { audio } from './audio.js';
import { updateBuildings, FireLights, ignite, damageBuilding } from './fire.js';
import { Army, SoldierRenderer, makeUnit, CAPS } from './units.js';
import { Combat } from './combat.js';
import { makePlayer, PlayerCtl, WEAPONS, aimDir } from './player.js';
import { Jet } from './jet.js';
import { TacMap } from './map.js';
import { HUD } from './hud.js';
import { Touch } from './touch.js';
import { loadAssets } from './assets.js';
import { Coop, parseRoomLink } from './net-coop.js';
import { Campaign, DISTRICTS } from './campaign.js';
import { Gfx, savedPref, TIERS } from './gfx.js';
import { Heli } from './heli.js';

const Q = new URLSearchParams(location.search);
// graphics: ?quality=low|med|high pins a tier (no auto); otherwise the saved menu choice (default Auto). Tests pin High.
const QP = ['low', 'med', 'high'].includes(Q.get('quality')) ? Q.get('quality') : null;
const GFX_PREF = QP || (Q.has('test') && !Q.has('autoq') ? 'high' : savedPref());
const opts = { fresh: Q.has('fresh'), noTanks: Q.has('notanks'), quality: GFX_PREF === 'low' ? 0.5 : 1, gfxPref: GFX_PREF, gfxAuto: !QP, strike: Q.get('strike') || 'jet', test: Q.has('test'), campaign: !Q.has('test') || Q.has('campaign'), mute: Q.has('mute'), seed: +(Q.get('seed') || 7) };
const $ = id => document.getElementById(id);
// co-op: an invite link (#room=CODE, optional seed) must be parsed before the World is generated so every peer builds the same city
const LINK = parseRoomLink(); if (LINK.seed) opts.seed = LINK.seed;

// ---------- renderer / scene
const renderer = new THREE.WebGLRenderer({ antialias: GFX_PREF === 'high' && !Q.has('test'), powerPreference: 'high-performance' }); // MSAA only when High is picked explicitly
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
$('stage').appendChild(renderer.domElement);
const scene = new THREE.Scene();
const FOG = new THREE.Color(0x4a3428);
scene.fog = new THREE.FogExp2(FOG, 0.0042); scene.background = FOG.clone();
const BASE_FOV = 72;
const camera = new THREE.PerspectiveCamera(BASE_FOV, innerWidth / innerHeight, 0.1, 1200); camera.rotation.order = 'YXZ'; scene.add(camera);

// sky dome (dusk gradient)
{
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 24, 12), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: new THREE.Color(0x1b1830) }, mid: { value: new THREE.Color(0x7a3b26) }, bot: { value: new THREE.Color(0x4a3428) } },
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: 'uniform vec3 top, mid, bot; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.05 ? mix(mid, top, smoothstep(0.05, 0.6, h)) : mix(bot, mid, smoothstep(-0.1, 0.05, h)); gl_FragColor = vec4(c, 1.); }',
  }));
  scene.add(sky); camera.userData.sky = sky;
}
const hemi = new THREE.HemisphereLight(0xffb98a, 0x2a2018, 1.25); scene.add(hemi);
const sun = new THREE.DirectionalLight(0xffa060, 2.2); sun.position.set(120, 90, 60); sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024); const sc = sun.shadow.camera; sc.left = -75; sc.right = 75; sc.top = 75; sc.bottom = -75; sc.near = 10; sc.far = 400; sun.shadow.bias = -0.0008;
scene.add(sun); scene.add(sun.target);

// ---------- game state
const G = window.G = {
  mode: 'menu', t: 0, opts, scene, camera, renderer, audio, units: [], squadOrders: [null, null, null],
  stats: { respawns: 0, revivedByAlly: 0, kills: 0, enemiesKilled: 0, alliesLost: 0, revives: 0, captures: 0, collapsed: 0, ignited: 0, explosions: 0, shots: 0, nades: 0, flameTime: 0, bombs: 0, missiles: 0, strikes: 0, restocks: 0, burnedByYou: 0, deaths: 0 },
  mapOpen: false, keepShield: true, nearDowned: null, playerCP: null, god: false, over: false,
  // co-op hook: remote players will live here keyed by peer id (see README "Co-op plan")
  players: {},
};
audio.enabled = !opts.mute;
G.fx = new FX(scene, camera, opts.quality); G.fx.setScale(innerHeight * renderer.getPixelRatio(), camera.fov);
G.world = new World(scene, opts.seed, opts.quality);
G.fireLights = new FireLights(scene, 4);
G.combat = new Combat(G); G.army = new Army(G); G.soldiers = G.renderer_soldiers = new SoldierRenderer(scene); G.soldiers.cam = camera.position; G.tanks = new Tanks(G); G.noTanks = opts.noTanks;
G.player = makePlayer(); G.players.local = G.player; G.pc = new PlayerCtl(G);
G.jet = new Jet(G); G.heli = new Heli(G); G.hud = new HUD(G); G.map = new TacMap(G);
G.prog = new Progression(G, opts.fresh || opts.test); G.prog.apply(); G.player.hp = G.player.maxHp; CAPS.ally = 36 + (G.mods.squad || 0);
G.campaign = new Campaign(G, opts.campaign); G.Campaign = Campaign;
G.msg = (t, k) => G.hud.msg(t, k);
// every player in the match (solo: just you). onFoot = alive, visible and not flying a jet.
G.allPlayers = () => Object.values(G.players);
G.onFoot = p => p === G.player ? (G.mode === 'play' && p.alive && !p.hidden) : (p.mode !== 'jet' && p.mode !== 'heli' && p.alive && !p.hidden && !p.downed);
G.burnPct = () => Math.round(G.world.buildings.filter(b => b.collapsed).length / G.world.totalBuildings * 100);
G.onKill = (u) => { const k = XP[u.kind] || XP.kill; G.prog.add(k + (G.lastHead ? XP.headshot : 0), u.kind === 'rifle' ? (G.lastHead ? 'headshot' : '') : u.kind); };
G.onKeepDestroyed = () => { if (G.coop?.isClient) return; setTimeout(() => endGame(true, 'The keep burns. The city is yours.'), 2500); };
// No lives: going down = downed state. Nearby allied bots run over and revive you (1.6s hold);
// otherwise you bleed out after BLEED_TIME (or hold Space to give up) and respawn at your most recently captured checkpoint.
export const BLEED_TIME = 10, REVIVE_TIME = 1.6, REVIVER_RADIUS = 45;
Object.assign(G, { BLEED_TIME, REVIVE_TIME, REVIVER_RADIUS });
G.playerDied = () => {
  const p = G.player;
  if (p.alive) { p.alive = false; p.downed = true; p.bleedT = BLEED_TIME; p.giveUpT = 0; p.allyReviveT = 0; p.hp = 0; G.stats.deaths++; }
  else if (!(G.coop?.active && p.downed)) return;
  p.reviveTarget = null; G.reviver = null; G.reviverT = 0;
  if (G.coop?.isHost) G.coop.emitFx({ k: 'msg', text: `${p.name} is down! Hold E near them to revive`, kind: 'warn' });
  audio.play('allyDown', 0.8); $('dead').classList.remove('hidden');
};
G.respawnPoint = () => {
  const own = G.world.cps.filter(c => c.owner === 'ally');
  return own.sort((a, b) => (b.capturedAt ?? -1) - (a.capturedAt ?? -1))[0] || G.world.cps[0];
};
function respawn() {
  if (G.coop?.isHost) { G.coop.respawnPlayer(G.player); return; }
  const p = G.player; if (G.over) return; const sp = G.respawnPoint();
  p.x = sp.x + 2; p.z = sp.z + 4; p.y = 0; p.hp = p.maxHp || 100; p.alive = true; p.downed = false; p.yaw = 0; p.pitch = 0; p.reloadT = 0; G.reviver = null;
  [p.x, p.z] = G.world.pushOut(p.x, p.z, 0.5); G.stats.respawns++; G.lastRespawn = sp.name;
  $('dead').classList.add('hidden'); G.msg(`Respawned at ${sp.name}`, 'small');
}
function revivePlayer(by) {
  if (G.coop?.isHost) { G.coop.reviveFriend(G.player, 'An ally', true); return; }
  const p = G.player; p.alive = true; p.downed = false; p.hp = 50; p.lastHit = G.t; G.reviver = null; G.stats.revivedByAlly++;
  $('dead').classList.add('hidden'); audio.revive(); G.msg('An ally revived you!', 'good');
}
function updateDowned(dt) {
  const p = G.player; if (!p.downed || G.over) return;
  // pick / keep the nearest living ally as the reviver
  G.reviverT -= dt;
  if (!G.reviver || G.reviver.state !== 'alive' || G.reviverT <= 0) {
    G.reviverT = 0.5; let best = null, bd = REVIVER_RADIUS;
    for (const u of G.units) if (u.team === 'ally' && u.state === 'alive' && u.burnT <= 0) { const d = Math.hypot(u.x - p.x, u.z - p.z); if (d < bd) { bd = d; best = u; } }
    if (best !== G.reviver) { G.reviver = best; p.allyReviveT = 0; if (best) { best.objT = 0; best.path = G.world.findPath(best.x, best.z, p.x, p.z); } }
  }
  const r = G.reviver;
  if (r && Math.hypot(r.x - p.x, r.z - p.z) < 1.9) { p.allyReviveT += dt; if (p.allyReviveT >= REVIVE_TIME) { revivePlayer(r); return; } }
  else p.allyReviveT = Math.max(0, p.allyReviveT - dt);
  // a co-op teammate holding E on you also pauses the bleed-out
  let friendRev = null; if (G.coop?.active) for (const o of Object.values(G.players)) if (o !== p && o.reviveTarget === p && o.reviveT > 0) { friendRev = o; break; }
  if (p.allyReviveT <= 0 && !friendRev) p.bleedT -= dt; // bleeding pauses while an ally is working on you
  if (keys.has('Space') || G.testGiveUp) p.giveUpT += dt; else p.giveUpT = 0;
  if (p.bleedT <= 0 || p.giveUpT >= 0.8) { p.downed = false; respawn(); return; }
  $('deadMsg').innerHTML = friendRev ? `${friendRev.name} is reviving you… <b>${Math.round(friendRev.reviveT / REVIVE_TIME * 100)}%</b>` : r
    ? (p.allyReviveT > 0 ? `An ally is reviving you… <b>${Math.round(p.allyReviveT / REVIVE_TIME * 100)}%</b>` : `An ally is coming to revive you (${Math.round(Math.hypot(r.x - p.x, r.z - p.z))}m)`)
    : (G.coop?.active ? 'No allies nearby — teammates can hold E to revive you' : 'No allies nearby');
  $('bleedFill').style.width = (p.bleedT / BLEED_TIME * 100) + '%'; $('bleedNum').textContent = Math.max(0, p.bleedT).toFixed(1) + 's';
  $('giveUp').style.setProperty('--g', Math.min(1, p.giveUpT / 0.8));
  $('respawnAt').textContent = G.respawnPoint().name;
}
G.VERSION = 'v0.4.1';
G.army.initial();
G.world.cps[0].capturedAt = 0;
G.player.x = 0; G.player.z = CP_DEFS[0].z - 10;

// ---------- view models
const vm = new THREE.Group(); camera.add(vm);
const metal = new THREE.MeshStandardMaterial({ color: 0x5a5e64, metalness: 0.35, roughness: 0.45, emissive: 0x111111 }), wood = new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.8 });
const olive = new THREE.MeshStandardMaterial({ color: 0x4f5734, roughness: 0.7 }), brass = new THREE.MeshStandardMaterial({ color: 0xa08040, metalness: 0.8, roughness: 0.3 });
function box(w, h, d, m, x, y, z) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); return b; }
function cyl(r, l, m, x, y, z) { const c = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 12).rotateX(Math.PI / 2), m); c.position.set(x, y, z); return c; }
const vms = [new THREE.Group(), new THREE.Group(), new THREE.Group()];
vms[0].add(box(0.07, 0.1, 0.6, metal, 0, 0, -0.25), box(0.06, 0.16, 0.08, metal, 0, -0.1, -0.15), cyl(0.018, 0.35, metal, 0, 0.02, -0.7), box(0.07, 0.09, 0.25, wood, 0, -0.02, 0.15), box(0.03, 0.04, 0.12, metal, 0, 0.08, -0.25), box(0.05, 0.12, 0.05, wood, 0, -0.09, 0.02));
vms[1].add(cyl(0.045, 0.75, metal, 0, 0, -0.35), cyl(0.06, 0.12, brass, 0, 0, -0.74), cyl(0.09, 0.4, olive, 0.0, -0.11, 0.02), box(0.05, 0.14, 0.05, wood, 0, -0.1, -0.08));
const pilot = new THREE.PointLight(0x66aaff, 0.6, 2); pilot.position.set(0, 0.03, -0.82); vms[1].add(pilot);
vms[2].add(cyl(0.075, 0.55, olive, 0, 0, -0.3), cyl(0.085, 0.08, metal, 0, 0, -0.58), box(0.08, 0.16, 0.2, metal, 0, -0.06, 0.02), box(0.06, 0.1, 0.25, wood, 0, -0.04, 0.22), box(0.04, 0.06, 0.06, metal, 0, 0.09, -0.2));
vms.forEach(v => { v.traverse(m => { if (m.isMesh) { m.castShadow = false; } }); vm.add(v); });
vm.scale.setScalar(0.55);
// muzzle flash sprite (Greg's spr_muzzle_flash when loaded, else a soft glow)
const flashMat = new THREE.SpriteMaterial({ color: 0xffd9a0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true });
const flashSpr = new THREE.Sprite(flashMat); flashSpr.scale.set(0.35, 0.35, 1); flashSpr.visible = false; flashSpr.renderOrder = 10; camera.add(flashSpr);
// graphics tiers (after the flamethrower pilot light exists: it is a shader-wide point light, so only High keeps it)
G.resized = () => { G.fx.setScale(innerHeight * renderer.getPixelRatio(), camera.fov); };
G.gfx = new Gfx(G, { renderer, sun, scene, pilot }, opts.gfxPref, opts.gfxAuto);
G.setMuzzleSprite = t => { flashMat.map = t; flashMat.color.set(0xffffff); flashMat.needsUpdate = true; };

// ---------- grenade-launcher ADS: predicted arc + landing marker (same physics as combat.js: v = 40*aim + 2.5 up, g = 16)
const arcN = 48, arcPos = new Float32Array(arcN * 3), arcGeo = new THREE.BufferGeometry(); arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPos, 3));
const arcLine = new THREE.Line(arcGeo, new THREE.LineDashedMaterial({ color: 0xffd38a, dashSize: 0.8, gapSize: 0.5, transparent: true, opacity: 0.9, depthTest: false })); arcLine.frustumCulled = false; arcLine.renderOrder = 9; arcLine.visible = false; scene.add(arcLine);
const arcMark = new THREE.Mesh(new THREE.RingGeometry(1.2, 1.6, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb030, transparent: true, opacity: 0.85, depthTest: false })); arcMark.renderOrder = 9; arcMark.visible = false; scene.add(arcMark);
const _av = new THREE.Vector3(), _ap = new THREE.Vector3(), _an = new THREE.Vector3();
function updateArc() {
  const p = G.player, on = G.mode === 'play' && p.alive && p.weapon === 2 && (p.adsK || 0) > 0.5; arcLine.visible = arcMark.visible = on; G.arcInfo = null; if (!on) return;
  _ap.copy(G.pc.muzzlePos()); _av.copy(aimDir(p)).multiplyScalar(40); _av.y += 2.5; let n = 0, hit = null; const dt = 0.05;
  for (; n < arcN; n++) {
    arcPos[n * 3] = _ap.x; arcPos[n * 3 + 1] = _ap.y; arcPos[n * 3 + 2] = _ap.z; if (hit) break;
    _av.y -= 16 * dt; _an.copy(_ap).addScaledVector(_av, dt);
    const bh = G.world.raycast(_ap.x, _ap.y, _ap.z, _an.x, _an.y, _an.z); if (bh) { hit = _ap.clone().lerp(_an, bh.t); _ap.copy(hit); continue; }
    if (_an.y <= 0.15) { const k = (_ap.y - 0.15) / Math.max(1e-4, _ap.y - _an.y); hit = _ap.clone().lerp(_an, k); _ap.copy(hit); continue; }
    _ap.copy(_an);
  }
  arcGeo.setDrawRange(0, Math.min(arcN, n + 1)); arcGeo.attributes.position.needsUpdate = true; arcLine.computeLineDistances();
  if (hit) { arcMark.position.set(hit.x, Math.max(0.2, hit.y + 0.05), hit.z); arcMark.scale.setScalar(G.mods?.glBlast || 1); G.arcInfo = { x: hit.x, y: hit.y, z: hit.z, pts: n + 1 }; } else arcMark.visible = false;
  arcMark.material.opacity = 0.6 + Math.sin(G.t * 10) * 0.25;
}

// ---------- input
const keys = new Set(); let mdx = 0, mdy = 0, lmb = false, rmb = false, eTap = false;
const SENS = 0.0022;
const inp = { moveX: 0, moveY: 0, lookX: 0, lookY: 0, fire: false, alt: false, ads: false, sprint: false, jump: false, down: false, use: false, reload: false };
G.input = inp; G.keys = keys; G.touch = new Touch(G);
addEventListener('keydown', e => {
  if (e.repeat && !['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyE', 'ShiftLeft'].includes(e.code)) return;
  keys.add(e.code); audio.init();
  if (G.mode === 'menu' || G.over) return;
  if (e.code === 'KeyM' || (e.code === 'Escape' && G.mapOpen)) { G.toggleMap(); e.preventDefault(); return; }
  if (G.mapOpen) { const n = { Digit1: -1, Digit2: 0, Digit3: 1, Digit4: 2 }[e.code]; if (n !== undefined) G.map.select(n); return; }
  if (e.code === 'Digit1') G.pc.switchWeapon(0); if (e.code === 'Digit2') G.pc.switchWeapon(1); if (e.code === 'Digit3') G.pc.switchWeapon(2);
  if (e.code === 'Digit4' || e.code === 'KeyT') { if (G.mode === 'jet') G.jet.end(); else G.jet.call(); }
  if (e.code === 'Digit5' || e.code === 'KeyG') { if (G.mode === 'heli') G.heli.end(); else G.heli.call(); }
  if (e.code === 'KeyV' && G.mode === 'jet') G.jet.cockpit = !G.jet.cockpit;
  if (e.code === 'KeyR') G.pc.reload();
  if (e.code === 'KeyQ') { const p = G.player; G.pc.switchWeapon((p.weapon + 1) % 3); }
  if (e.code === 'Space') e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); lmb = rmb = false; });
const cvs = renderer.domElement;
let dragLook = false;
cvs.addEventListener('mousedown', e => {
  audio.init(); audio.resume?.();
  if (G.mode === 'menu' || G.mapOpen) return;
  if (!document.pointerLockElement && !G.touch.active) { try { const r = cvs.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (_) {} }
  if (e.button === 0) lmb = true; if (e.button === 2) rmb = true; dragLook = true;
});
addEventListener('mouseup', e => { if (e.button === 0) lmb = false; if (e.button === 2) rmb = false; dragLook = false; });
addWWheel();
function addWWheel() { addEventListener('wheel', e => { if (G.mode !== 'play' || G.mapOpen) return; const p = G.player; G.pc.switchWeapon((p.weapon + (e.deltaY > 0 ? 1 : 2)) % 3); }, { passive: true }); }
cvs.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousemove', e => { if (document.pointerLockElement === cvs || (dragLook && !G.touch.active)) { mdx += e.movementX; mdy += e.movementY; } });
G.toggleMap = (force) => {
  const open = force !== undefined ? force : !G.mapOpen; if (G.mode === 'menu' || G.over) return;
  G.mapOpen = open; $('mapUI').classList.toggle('hidden', !open);
  if (open) { if (document.pointerLockElement) document.exitPointerLock(); G.map.layout(); G.map.draw(); lmb = rmb = false; }
};

function gatherInput() {
  const t = G.touch;
  inp.moveY = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) + t.moveY;
  inp.moveX = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) + t.moveX;
  inp.lookX = mdx * SENS + t.lookX; inp.lookY = mdy * SENS + t.lookY; mdx = mdy = 0; t.lookX = t.lookY = 0;
  inp.fire = lmb || t.fire || (G.testFire || false); inp.alt = rmb || t.alt || (G.testAlt || false);
  inp.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight'); inp.jump = keys.has('Space'); inp.use = keys.has('KeyE') || t.use || !!G.testUse;
  inp.down = keys.has('KeyC') || keys.has('ControlLeft') || !!t.down;
  // aim down sights: hold RMB (or the touch AIM toggle) - on foot only; RMB stays missiles/rockets in the jet and gunship
  if (t.ads && (G.mode !== 'play' || !G.player.alive)) t.setAds?.(false);
  inp.ads = G.mode === 'play' && G.player.alive && !G.mapOpen && (rmb || t.ads || !!G.testAds);
  if (inp.ads || (G.player.adsK || 0) > 0.05) { const k = 1 - 0.5 * (G.player.adsK || 0); inp.lookX *= k; inp.lookY *= k; } // lower sensitivity while aiming
  inp.reload = false;
  if (G.mapOpen) { inp.moveX = inp.moveY = inp.lookX = inp.lookY = 0; inp.fire = inp.alt = inp.use = false; }
}

// ---------- checkpoints
function updateCheckpoints(dt) {
  const p = G.player; G.playerCP = null;
  for (const c of G.world.cps) {
    let a = 0, e = 0;
    for (const u of G.units) if (u.state === 'alive' && Math.hypot(u.x - c.x, u.z - c.z) < c.r) { if (u.team === 'ally') a++; else e++; }
    for (const pl of G.allPlayers()) if (G.onFoot(pl) && Math.hypot(pl.x - c.x, pl.z - c.z) < c.r) { a += 2; if (pl === p) G.playerCP = c; } // every living on-foot player counts
    c.allies = a; c.enemies = e; c.contested = a > 0 && e > 0;
    const diff = a - e;
    c.locked = !!G.campaign?.locked(c.id);
    if (c.locked && diff > 0 && G.playerCP === c && (G.lockMsgT || 0) < G.t) { G.lockMsgT = G.t + 8; const d = DISTRICTS[G.campaign.districtOf(c.id)]; G.msg(`${c.name} is FORTIFIED — secure ${DISTRICTS[G.campaign.district].name} before assaulting ${d.name}`, 'warn'); }
    if (diff !== 0 && !(c.id === 0 && diff < 0 && e < 3) && !(c.locked && diff > 0)) {
      const rate = 0.09 * Math.min(4, Math.abs(diff)) * (c.id === GATE_ID ? 0.7 : 1);
      const before = c.owner; c.prog = Math.max(-1, Math.min(1, c.prog + Math.sign(diff) * rate * dt));
      if (c.prog >= 1 && c.owner !== 'ally') { c.owner = 'ally'; c.capturedAt = G.t; G.stats.captures++; G.prog.add(XP.capture, 'capture'); audio.capture(true); G.msg(`${c.name} captured! Reinforcements will deploy here`, 'big'); G.coop?.emitFx({ k: 'msg', text: `${c.name} captured! Reinforcements will deploy here`, kind: 'big' }); G.world.colorCP(c); onOwnerChange(c); }
      else if (c.prog <= -1 && c.owner !== 'enemy') { c.owner = 'enemy'; audio.capture(false); G.msg(`${c.name} was lost!`, 'warn'); G.coop?.emitFx({ k: 'msg', text: `${c.name} was lost!`, kind: 'warn' }); G.world.colorCP(c); onOwnerChange(c); }
      else if (Math.abs(c.prog) < 0.999 && ((before === 'ally' && c.prog < 0) || (before === 'enemy' && c.prog > 0))) { c.owner = 'neutral'; G.world.colorCP(c); }
    }
    c.flag.rotation.y = Math.sin(G.t * 2 + c.id) * 0.3; c.flag.position.y = 3 + (Math.abs(c.prog)) * 5;
    c.ring.rotation.y += dt * (c.contested ? 2 : 0.3);
  }
}
function onOwnerChange(c) {
  if (c.id === GATE_ID && !G.campaign?.enabled) { G.keepShield = c.owner !== 'ally'; if (!G.keepShield) { G.msg('Keep Gate taken — the KEEP is vulnerable! BURN IT!', 'big'); G.coop?.emitFx({ k: 'msg', text: 'Keep Gate taken — the KEEP is vulnerable! BURN IT!', kind: 'big' }); } }
  if (G.world.cps.every(x => x.owner !== 'ally')) endGame(false, 'Every checkpoint has fallen.');
  if (c.id === GATE_ID && G.campaign?.enabled && c.owner === 'ally') G.campaign.save();
  if (!G.campaign?.enabled && G.world.cps.every(x => x.owner === 'ally')) setTimeout(() => !G.over && endGame(true, 'Every checkpoint is yours.'), 1500);
}

function endGame(win, why) {
  if (G.over) return; G.over = true; G.win = win; if (document.pointerLockElement) document.exitPointerLock();
  if (G.campaign?.enabled && !G.coop?.isClient) Campaign.clear(); // the campaign is over either way
  if (win) G.prog.add(XP.victory, 'victory'); audio.sting(win); audio.stopTanks();
  if (G.mode === 'jet' && !G.coop?.isClient) G.jet.end(); if (G.mode === 'heli' && !G.coop?.isClient) G.heli.end(); G.toggleMap(false);
  if (G.coop?.isHost) G.coop.broadcastEnd(win, why); // carries the last XP/FX events so clients' end screens match
  const s = G.stats;
  $('endTitle').textContent = win ? 'VICTORY' : 'DEFEAT'; $('endTitle').className = win ? 'win' : 'lose'; $('endWhy').textContent = why;
  $('endStats').innerHTML = [
    ['City burned', G.burnPct() + '%'], ['Buildings collapsed', s.collapsed], ['Enemies you killed', s.kills], ['Checkpoints captured', s.captures],
    ['Allies revived', s.revives], ['Explosions', s.explosions], ['Airstrikes', s.strikes], ['Districts secured', (G.campaign?.secured || []).filter(Boolean).length + (win ? 1 : 0) + ' / 4'], ['Tanks destroyed', s.tanksKilled || 0], ['Barrages survived', s.barrages || 0], ['XP earned', G.prog.matchXp], ['Level', G.prog.level], ['Time', Math.floor(G.t / 60) + ':' + String(Math.floor(G.t % 60)).padStart(2, '0')],
  ].map(([a, b]) => `<div><span>${a}</span><b>${b}</b></div>`).join('');
  $('end').classList.remove('hidden'); $('hud').classList.add('dim');
}
G.endGame = endGame;

// ---------- camera
const eul = new THREE.Euler(0, 0, 0, 'YXZ');
function updateCamera(dt) {
  const p = G.player, fx = G.fx;
  if (G.mode === 'jet') { G.jet.camera(camera, dt); vm.visible = false; }
  else if (G.mode === 'heli') { G.heli.camera(camera, dt); vm.visible = false; }
  else {
    vm.visible = p.alive && !G.over && !(p.weapon === 0 && (p.adsK || 0) > 0.85); // rifle scope view hides the gun model
    const bob = p.moving && p.grounded ? Math.sin(p.bob) * 0.05 : 0;
    camera.position.set(p.x, p.y + p.eye + bob, p.z);
    eul.set(p.pitch + p.recoil * 0.02, p.yaw, 0); camera.rotation.copy(eul);
    if (!p.alive) { camera.position.y = 0.45; camera.rotation.set(0.35, p.yaw, 0.45, 'YXZ'); }
    vms.forEach((v, i) => v.visible = i === p.weapon);
    const rl = p.reloadT > 0 ? Math.sin(Math.min(1, p.reloadT) * Math.PI) : 0;
    const ak = p.adsK || 0, bobA = 1 - ak * 0.85; // ADS: weapon slides to the centre line, bob mostly gone
    vm.position.set((0.19 + Math.cos(p.bob * 0.5) * 0.008 * bobA) * (1 - ak) , -0.17 + ak * 0.055 + Math.abs(Math.sin(p.bob * 0.5)) * 0.008 * bobA - rl * 0.1, -0.24 + ak * 0.03 + p.recoil * 0.04 * (1 - ak * 0.6));
    G.muzzleT = (G.muzzleT || 0) - dt; flashSpr.visible = G.muzzleT > 0 && p.weapon !== 1;
    if (flashSpr.visible) { const z = p.weapon === 0 ? 0.71 : 0.62; flashSpr.position.set(vm.position.x, vm.position.y + 0.008, vm.position.z - z * 0.62 - 0.05); flashSpr.material.rotation = Math.random() * 6; const sc = (p.weapon === 2 ? 0.4 : 0.26) * (0.8 + Math.random() * 0.4); flashSpr.scale.set(sc, sc, 1); }
    vm.rotation.set(rl * 0.6 + p.recoil * 0.05, 0, 0);
    pilot.intensity = p.flameOn ? 3 : 0.6;
  }
  updateArc();
  if (fx.shake > 0) { const s = fx.shake * fx.shake * 0.25; camera.position.x += (Math.random() - 0.5) * s; camera.position.y += (Math.random() - 0.5) * s; camera.position.z += (Math.random() - 0.5) * s; camera.rotation.z += (Math.random() - 0.5) * s * 0.05; }
  // shadow camera follows the view
  const tgt = G.mode === 'jet' ? G.jet.reticle.position : G.mode === 'heli' ? G.heli.mesh.position : camera.position;
  // ADS zoom (smooth FOV): rifle 1.8x (2.4x with Marksman optics), launcher 1.35x, flamethrower 1.12x
  const zoom = G.mode === 'play' ? [G.mods?.adsZoom || 1.8, 1.12, 1.35][p.weapon] : 1, fov = BASE_FOV / (1 + (zoom - 1) * (G.mode === 'play' ? (p.adsK || 0) : 0));
  if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.updateProjectionMatrix(); G.resized(); }
  sun.position.set(tgt.x + 120, G.sunY || 90, tgt.z + 60); sun.target.position.set(tgt.x, 0, tgt.z);
  camera.userData.sky.position.copy(camera.position);
}

// ---------- main step
function step(dt) {
  G.t += dt; const p = G.player;
  if (G.coop?.isClient) { // co-op client: the host simulates; we predict our own movement and draw the host's world
    G.coop.stepClient(dt, inp);
    G.tanks.update(dt); G.combat.updateMortars(dt); G.world.updateMedkits(dt, G.t);
  } else {
    if (G.mode === 'play') { G.pc.update(dt, inp); updateDowned(dt); }
    if (G.mode !== 'jet' && p.strikeCd > 0) p.strikeCd -= dt; if (G.mode !== 'heli' && p.heliCd > 0) p.heliCd -= dt;
    G.jet.update(dt, inp); G.heli.update(dt, inp);
    G.army.update(dt); G.tanks.update(dt); G.combat.updateProjectiles(dt); G.world.updateMedkits(dt, G.t);
    updateBuildings(G, dt); updateCheckpoints(dt); G.campaign.update(dt);
    G.coop?.stepHost(dt);
  }
  G.crackleT = (G.crackleT || 0) - dt;
  if (G.crackleT <= 0) { G.crackleT = 0.3; let best = 1e9; const c = camera.position; for (const b of G.world.buildings) if (b.burning && !b.collapsed) best = Math.min(best, Math.hypot(b.x - c.x, b.z - c.z) - Math.max(b.w, b.d) / 2); audio.sampleLoop('fireLoop', Math.max(0, 1 - best / 45) * 0.6); }
  for (const r of G.world.restocks) { if (r.cd > 0 && !G.coop?.isClient) r.cd -= dt; r.beam.material.opacity = r.cd > 0 ? 0.05 : 0.2 + Math.sin(G.t * 3) * 0.08; r.beam.visible = true; }
  if (!G.keepShield && !G.world.keep.burning && !G.world.keep.collapsed) {}
}
G.step = (secs, dt = 1 / 30) => { for (let t = 0; t < secs; t += dt) step(dt); };
G.gatherInput = gatherInput;

let last = performance.now(), fpsAcc = 0, fpsN = 0, rawDt = 0;
G.fps = 0;
function frame(now) {
  requestAnimationFrame(frame);
  rawDt = (now - last) / 1000; let dt = Math.min(0.05, rawDt); last = now;
  fpsAcc += dt; fpsN++; if (fpsAcc > 1) { G.fps = Math.round(fpsN / fpsAcc); fpsAcc = 0; fpsN = 0; $('fps').textContent = G.fps + ' fps'; }
  if (G.mode !== 'menu' && !G.paused) {
    gatherInput();
    if (!G.over) step(dt);
    else if (G.coop?.isClient) updateBuildings(G, dt, true);
    else { G.army.update(dt); updateBuildings(G, dt); G.combat.updateProjectiles(dt); G.coop?.stepHost(dt); }
    G.hud.update(dt); if (G.mapOpen) G.map.draw();
  } else if (G.mode === 'menu') { // orbiting attract camera over the burning city
    G.t += dt; const a = G.t * 0.06; camera.position.set(Math.sin(a) * 170, 70, Math.cos(a) * 170 - 40); camera.lookAt(0, 0, -50);
    updateBuildings(G, dt);
  }
  if (G.mode !== 'menu') updateCamera(dt);
  G.fx.update(dt); G.fireLights.update(G, dt);
  if (G.heroes) G.heroes.update(dt);
  G.soldiers.update(G.coop?.active ? [...G.units, ...G.coop.remoteSoldierUnits()] : G.units, G.t);
  G.lodT = (G.lodT || 0) - dt; if (G.lodT <= 0) { G.lodT = 0.5; G.world.updateLOD(camera.position.x, camera.position.z, G.gfxT.lodFar, G.gfxT.shadowFar); updateLighting(); }
  audio.setListener(camera); G.gfx.tick(rawDt);
  renderer.render(scene, camera);
}
// set a few fires for the menu backdrop + atmosphere at start (the enemy is already burning the outskirts)
// one fire in the north for the menu backdrop (enemy torched a warehouse); the rest is up to you
{ const b = G.world.buildings.filter(b => !b.isKeep && b.z < -100 && Math.abs(b.x) > 60)[0]; if (b) ignite(G, b); }
requestAnimationFrame(frame);

addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); G.resized(); if (G.mapOpen) G.map.layout(); });

// ---------- dynamic lighting: bright day at the start -> ashy, smoky dusk as the city burns
const DAY = { top: 0x4f86c6, mid: 0xb9cfe0, bot: 0x8e9a9a, fog: 0x9aa7ad, dens: 0.0021, sun: 0xfff0d6, sunI: 3.0, hemiS: 0xdce8ff, hemiG: 0x6a6050, hemiI: 1.7, exp: 1.05, sunY: 140 };
const ASH = { top: 0x2a1c34, mid: 0xa04a28, bot: 0x6a4a38, fog: 0x6a4a38, dens: 0.0034, sun: 0xff8a50, sunI: 2.6, hemiS: 0xffc09a, hemiG: 0x5a4434, hemiI: 2.0, exp: 1.32, sunY: 70 }; // brighter: dusk must stay readable
const _c1 = new THREE.Color(), _c2 = new THREE.Color();
G.light = { k: 0 };
function lerpHex(a, b, k, out) { return out.copy(_c1.setHex(a)).lerp(_c2.setHex(b), k); }
function updateLighting(force) {
  const target = G.lightOverride ?? Math.min(1, G.burnPct() / 40 + (G.t / 900) * 0.25);
  const k = G.light.k = force ? target : G.light.k + (target - G.light.k) * 0.08;
  const u = camera.userData.sky.material.uniforms;
  lerpHex(DAY.top, ASH.top, k, u.top.value); lerpHex(DAY.mid, ASH.mid, k, u.mid.value); lerpHex(DAY.bot, ASH.bot, k, u.bot.value);
  lerpHex(DAY.fog, ASH.fog, k, scene.fog.color); scene.background.copy(scene.fog.color); scene.fog.density = DAY.dens + (ASH.dens - DAY.dens) * k;
  lerpHex(DAY.sun, ASH.sun, k, sun.color); sun.intensity = DAY.sunI + (ASH.sunI - DAY.sunI) * k; G.sunY = DAY.sunY + (ASH.sunY - DAY.sunY) * k;
  lerpHex(DAY.hemiS, ASH.hemiS, k, hemi.color); lerpHex(DAY.hemiG, ASH.hemiG, k, hemi.groundColor); hemi.intensity = DAY.hemiI + (ASH.hemiI - DAY.hemiI) * k;
  renderer.toneMappingExposure = DAY.exp + (ASH.exp - DAY.exp) * k;
  const wi = 0.05 + k * 0.55; for (const b of G.world.buildings) if (!b.isKeep && !b.collapsed && b.mats[0].emissiveIntensity !== undefined && !b.burning) b.mats[0].emissiveIntensity = wi;
  G.world.setLampsOn(Math.max(0, (k - 0.35) / 0.65));
}
G.updateLighting = updateLighting; updateLighting(true);
function showMenuProg() {
  const pg = G.prog, nx = pg.next();
  $('menuProg').innerHTML = `LEVEL <b>${pg.level}</b>${pg.level < MAX_LEVEL ? ` · ${pg.xp - xpFor(pg.level)} / ${xpFor(pg.level + 1) - xpFor(pg.level)} XP` : ' · MAX'}<div class="bar"><i style="width:${pg.progress() * 100}%"></i></div>` +
    (nx ? `<span class="dim">Next unlock (LV ${nx.lvl}): ${nx.name} — ${nx.desc}</span>` : '') +
    (pg.level > 1 ? `<div class="dim">Unlocked: ${UNLOCKS.filter(u => u.lvl <= pg.level).map(u => u.name).join(' · ')}</div>` : '');
}
function showMenuCampaign() {
  const sv = opts.campaign ? Campaign.saved(opts.seed) : null, el = $('menuCampaign'); if (!el) return;
  if (sv) {
    const d = sv.district < 3 ? `District ${sv.district + 1}/4 · ${DISTRICTS[sv.district].name}` : `The Keep · Stage ${['I', 'I', 'II', 'III'][sv.stage] || 'I'}`;
    el.innerHTML = `<button id="continue">CONTINUE CAMPAIGN</button><div class="dim">${d} · ${Math.floor(sv.t / 60)} min in · saved ${new Date(sv.savedAt).toLocaleString()}</div>`;
    $('play').textContent = 'NEW CAMPAIGN'; $('continue').onclick = () => { G.campaign.load(sv); start(true); };
  } else el.innerHTML = opts.campaign ? '<div class="dim">Campaign: 4 districts → 3-stage keep assault · progress saves automatically</div>' : '';
}
showMenuProg(); showMenuCampaign();
{ // graphics menu (Low / Medium / High / Auto). MSAA (anti-aliasing) is only created with the renderer, so High-from-Auto skips it until reload.
  const sel = $('gfxSel'); sel.value = G.gfx.pref; $('gfxNow').textContent = TIERS[G.gfx.level].name + (G.gfx.auto ? ' (auto)' : '');
  sel.onchange = () => { G.gfx.setPref(sel.value); $('gfxNow').textContent = TIERS[G.gfx.level].name + (G.gfx.auto ? ' (auto)' : ''); };
  if (G.prog.migrated) $('menuProg').insertAdjacentHTML('beforeend', `<div class="dim">Progression rebalanced for v0.4 (50 levels): your ${G.prog.migrated.from} XP → ${G.prog.migrated.to} XP</div>`);
}
function start(resumed) {
  audio.init(); audio.resume?.(); $('menu').classList.add('hidden'); $('hud').classList.remove('hidden');
  if (resumed !== true && G.campaign?.enabled && !G.coop?.isClient) Campaign.clear();
  G.mode = 'play'; if (!G.coop?.isClient && resumed !== true) G.t = 0; G.hud.weaponChanged();
  if (resumed === true) { const sp = G.respawnPoint(); [G.player.x, G.player.z] = G.world.pushOut(sp.x, sp.z + 6, 0.5); G.msg('Campaign resumed — ' + G.campaign.objective().replace(/<[^>]+>/g, ''), 'big'); }
  else G.msg(G.campaign?.enabled ? 'Storm the city! District 1: capture the Market (A) and the Mill (B).' : 'Storm the city! Capture checkpoints, burn it down, destroy the KEEP.', 'big');
  if (!G.touch.active && !opts.test) { try { const r = cvs.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (_) {} }
}
G.startGame = start;
G.coop = new Coop(G); // after world/combat/army/soldiers/player/jet/hud/map exist
$('play').onclick = () => start();
$('again').onclick = () => location.reload();
$('muteBtn').onclick = () => { audio.setMuted(!audio.muted); $('muteBtn').textContent = audio.muted ? '🔇' : '🔊'; };
loadAssets(G).catch(() => {});

// ---------- test hooks (used by tests/*.cjs; harmless in normal play)
window.__soa = {
  G, coop: G.coop, damageBuilding: (b, d, h, s) => damageBuilding(G, b, d, h, s), collapse: (b) => import('./fire.js').then(m => m.collapse(G, b)), start, step: G.step, WEAPONS, aimDir, makeUnit, KEEP_POS, CP_DEFS, GATE_ID, BOUNDS, xpFor,
  aimAt(x, y, z) { const p = G.player, dx = x - p.x, dy = y - (p.y + p.eye), dz = z - p.z; p.yaw = Math.atan2(-dx, -dz); p.pitch = Math.atan2(dy, Math.hypot(dx, dz)); },
  teleport(x, z) { const p = G.player; [p.x, p.z] = G.world.pushOut(x, z, 0.5); p.y = 0; },
  press(code, down = true) { if (down) dispatchEvent(new KeyboardEvent('keydown', { code })); else dispatchEvent(new KeyboardEvent('keyup', { code })); },
  spawnTank(x, z) { return G.tanks.spawn(x !== undefined ? { x, z, name: 'test' } : null); },
  barrage(target, n = 6) { return G.combat.barrage(target || G.player, n, target && target !== G.player ? 'allies' : 'you'); },
  render() { updateCamera(0.016); G.fx.update(0.016); if (G.heroes) G.heroes.update(0.016); G.soldiers.update(G.coop?.active ? [...G.units, ...G.coop.remoteSoldierUnits()] : G.units, G.t); G.hud.update(0.016); if (G.mapOpen) G.map.draw(); renderer.render(scene, camera); },
};
