// Gunship: the second call-in (5 / G). You pilot an attack helicopter for ~30 s: it hovers and strafes (slow and controllable,
// unlike the jet), LMB = chin minigun (rapid tracers that shred infantry, light building damage), RMB = salvo of 4 rockets.
// Shared pure functions (stepHeliState / heliCameraPose / heliFireGun / heliFireRocket) are also used by the co-op host
// to fly every remote player's gunship, exactly like the jet.
// Greg hook: drop a GLB (Y-up, metres, facing +Z) and set HELI_ASSETS.model; nodes named 'rotor_main' / 'rotor_tail'
// spin if present. Samples heliLoop / minigun / rocketLaunch replace the synth sounds automatically (audio.js).
import * as THREE from 'three';
import { clamp, rand } from './util.js';
import { BOUNDS } from './world.js';
import { damageBuilding } from './fire.js';

export const HELI_COOLDOWN = 90, HELI_TIME = 30;
export const HELI_ASSETS = { model: 'assets/models/mdl_gunship.glb' }; // procedural mesh + synth stay as fallback if the GLB or samples fail to load

let HELI_GLTF = null;
export function setHeliGltf(g) { HELI_GLTF = g; }
// Group-local offsets of the rocket pods (after the 180° yaw). Used so rockets leave the pods even when the mesh isn't posed yet.
let HELI_POD_L = null, HELI_POD_R = null;
function cachePodOffsets(g) {
  g.updateMatrixWorld(true);
  const off = (node) => {
    if (!node) return null;
    const v = new THREE.Vector3();
    node.getWorldPosition(v);
    g.worldToLocal(v);
    v.z -= 1.0; // spawn just ahead of the pod (group forward is -Z)
    return v;
  };
  HELI_POD_L = off(g.userData.podL);
  HELI_POD_R = off(g.userData.podR);
  g.userData.podLOff = HELI_POD_L;
  g.userData.podROff = HELI_POD_R;
}
function buildHeliProcedural() {
  const g = new THREE.Group();
  const hull = new THREE.MeshLambertMaterial({ color: 0x4a5236 }), dark = new THREE.MeshLambertMaterial({ color: 0x23261f }), glass = new THREE.MeshLambertMaterial({ color: 0x182430, emissive: 0x0b1620 });
  const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
  add(new THREE.CapsuleGeometry(1.15, 3.6, 4, 10).rotateX(Math.PI / 2), hull, 0, 0, 0).castShadow = true;
  add(new THREE.SphereGeometry(1.0, 10, 8), glass, 0, 0.35, -2.2).scale.set(0.9, 0.85, 1.25);
  add(new THREE.CylinderGeometry(0.35, 0.55, 6.5, 8).rotateX(Math.PI / 2), hull, 0, 0.35, 4.9).castShadow = true;
  add(new THREE.BoxGeometry(0.15, 2.0, 1.3), hull, 0, 1.2, 7.9, 0, 0, 0);
  add(new THREE.BoxGeometry(2.6, 0.12, 0.8), hull, 0, 0.5, 7.6);
  add(new THREE.BoxGeometry(5.2, 0.16, 0.9), dark, 0, -0.25, 0.3); // stub wings
  for (const s of [-1, 1]) add(new THREE.CylinderGeometry(0.3, 0.3, 1.8, 8).rotateX(Math.PI / 2), dark, s * 2.3, -0.6, 0.2); // rocket pods
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.12, 0.12, 3.6), dark, s * 0.9, -1.45, 0.2); // skids
  add(new THREE.CylinderGeometry(0.4, 0.4, 0.6, 8), dark, 0, 1.3, 0);
  const gun = new THREE.Group(); gun.position.set(0, -1.15, -2.6); g.add(gun); // chin minigun
  gun.add(new THREE.Mesh(new THREE.SphereGeometry(0.38, 8, 6), dark)); const brl = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 1.5, 6).rotateX(Math.PI / 2), dark); brl.position.z = -0.8; gun.add(brl);
  const rotor = new THREE.Group(); rotor.position.y = 1.65; g.add(rotor);
  const bladeG = new THREE.BoxGeometry(12.5, 0.07, 0.45); for (let i = 0; i < 2; i++) { const b = new THREE.Mesh(bladeG, dark); b.rotation.y = i * Math.PI / 2; rotor.add(b); }
  const disc = new THREE.Mesh(new THREE.CircleGeometry(6.2, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x222222, transparent: true, opacity: 0.18, depthWrite: false })); rotor.add(disc);
  const tail = new THREE.Group(); tail.position.set(0.2, 1.3, 8.1); g.add(tail);
  for (let i = 0; i < 2; i++) { const b = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.2, 0.22), dark); b.rotation.x = i * Math.PI / 2; tail.add(b); }
  for (const [x, c] of [[-2.6, 0xff2020], [2.6, 0x20ff40]]) add(new THREE.SphereGeometry(0.12, 6, 4), new THREE.MeshBasicMaterial({ color: c }), x, -0.25, 0.3);
  g.userData = { rotor, tail, gun, podL: null, podR: null };
  HELI_POD_L = HELI_POD_R = null;
  return g;
}
export function buildHeliMesh() {
  if (!HELI_GLTF) return buildHeliProcedural();
  const g = new THREE.Group(), m = HELI_GLTF.scene.clone(true); m.rotation.y = Math.PI; g.add(m); // GLB faces +Z, ours faces -Z
  m.traverse(o => { if (o.isMesh) o.castShadow = true; });
  g.userData = {
    rotor: m.getObjectByName('rotor_main'), tail: m.getObjectByName('rotor_tail'), gun: m.getObjectByName('gun'),
    podL: m.getObjectByName('rocket_pod_L'), podR: m.getObjectByName('rocket_pod_R')
  };
  cachePodOffsets(g);
  return g;
}
export function newHeliState(p, G) {
  const yaw = p.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw);
  return { x: clamp(p.x - fx * 12, BOUNDS.x0, BOUNDS.x1), y: 30, z: clamp(p.z - fz * 12, BOUNDS.z0, BOUNDS.z1), alt: 32, vx: 0, vz: 0, yaw, aim: -0.38, tilt: 0, bank: 0, rotor: 0,
    time: G.heliTime || HELI_TIME, gunCd: 0, rocketCd: 0, salvo: 0, salvoT: 0, side: 1, rounds: 0, rockets: 0, active: true };
}
const _r = [], roofAt = (G, x, z) => { let h = 0; for (const b of G.world.query(x - 5, z - 5, x + 5, z + 5)) if (!b.collapsed) for (const bx of b.boxes) if (x > bx.x0 - 5 && x < bx.x1 + 5 && z > bx.z0 - 5 && z < bx.z1 + 5) h = Math.max(h, bx.y1); return h; };
// Pure flight + trigger step for any player's gunship. inp: lookX/lookY (radians), moveX/moveY, sprint, jump (climb), down (descend), fire, alt
export function stepHeliState(G, s, dt, inp) {
  s.time -= dt;
  s.yaw -= (inp.lookX || 0) * 0.85; s.aim = clamp(s.aim - (inp.lookY || 0) * 0.85, -1.3, 0.22);
  const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw), rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw);
  const maxF = inp.sprint ? 30 : 19, maxS = 14, f = inp.moveY || 0, sd = inp.moveX || 0;
  const tvx = fx * f * maxF + rx * sd * maxS, tvz = fz * f * maxF + rz * sd * maxS, k = Math.min(1, dt * 1.8); // heavy, floaty acceleration
  s.vx += (tvx - s.vx) * k; s.vz += (tvz - s.vz) * k;
  s.x = clamp(s.x + s.vx * dt, BOUNDS.x0 - 20, BOUNDS.x1 + 20); s.z = clamp(s.z + s.vz * dt, BOUNDS.z0 - 20, BOUNDS.z1 + 20);
  if (inp.jump) s.alt += 11 * dt; if (inp.down) s.alt -= 11 * dt; s.alt = clamp(s.alt, 14, 85);
  const want = Math.max(s.alt, roofAt(G, s.x, s.z) + 7); s.y += (want - s.y) * Math.min(1, dt * 1.7);
  const lf = s.vx * fx + s.vz * fz, ls = s.vx * rx + s.vz * rz;
  s.tilt += (-lf * 0.012 - s.tilt) * Math.min(1, dt * 3); s.bank += (-ls * 0.03 - s.bank) * Math.min(1, dt * 3); s.rotor += dt * 30;
  s.gunCd -= dt; s.rocketCd -= dt; s.salvoT -= dt;
  let gun = 0, rockets = 0;
  if (inp.fire) { while (s.gunCd <= 0 && gun < 3) { s.gunCd += 0.055; gun++; s.rounds++; } } else s.gunCd = Math.max(0, s.gunCd);
  if (inp.alt && s.rocketCd <= 0 && s.salvo <= 0) { s.rocketCd = 2.6; s.salvo = 4; s.salvoT = 0; }
  while (s.salvo > 0 && s.salvoT <= 0) { s.salvo--; s.salvoT += 0.13; rockets++; s.rockets++; }
  if (G.stats) { G.stats.heliRounds = (G.stats.heliRounds || 0) + gun; G.stats.heliRockets = (G.stats.heliRockets || 0) + rockets; }
  return { gun, rockets };
}
// chase camera behind and above; its centre ray is the aim
// chase camera: orbit behind the aim direction and lift along the camera's own up axis, so the gunship always sits
// in the lower third of the screen and the crosshair (screen centre) stays clear whatever the pitch
const _e = new THREE.Euler(0, 0, 0, 'YXZ'), _q = new THREE.Quaternion(), _cd = new THREE.Vector3(), _cu = new THREE.Vector3();
export function heliCameraPose(s) {
  _q.setFromEuler(_e.set(s.aim, s.yaw, 0)); _cd.set(0, 0, -1).applyQuaternion(_q); _cu.set(0, 1, 0).applyQuaternion(_q);
  const pos = new THREE.Vector3(s.x, s.y, s.z).addScaledVector(_cd, -17).addScaledVector(_cu, 5.2); pos.y = Math.max(pos.y, s.y - 2, 3);
  return { pos, rx: s.aim, ry: s.yaw };
}
export function heliAim(s) { const c = heliCameraPose(s); _q.setFromEuler(_e.set(c.rx, c.ry, 0)); return { o: c.pos, dir: new THREE.Vector3(0, 0, -1).applyQuaternion(_q) }; }
export function heliMuzzle(s) { const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw); return new THREE.Vector3(s.x + fx * 3.4, s.y - 1.2, s.z + fz * 3.4); }
// one minigun round (host / solo authoritative)
export function heliFireGun(G, s, local) {
  const { o, dir } = heliAim(s), sp = 0.016; dir.x += rand(-sp, sp); dir.y += rand(-sp, sp); dir.z += rand(-sp, sp); dir.normalize();
  const r = G.combat.hitscan(o, dir, 420, 'ally'), m = heliMuzzle(s);
  G.fx.tracer(m, r.point, [1, 0.75, 0.3], 0.07); if (Math.random() < 0.5) G.fx.muzzle(m, r.point.clone().sub(m).normalize(), false);
  if (local) G.audio.minigun(); else G.audio.distantShot(G.camera.position.distanceTo(m));
  G.coop?.emitFx({ k: 'tracer', ax: +m.x.toFixed(1), ay: +m.y.toFixed(1), az: +m.z.toFixed(1), bx: +r.point.x.toFixed(1), by: +r.point.y.toFixed(1), bz: +r.point.z.toFixed(1), col: [1, 0.75, 0.3], dur: 0.07 });
  G.noise = { x: r.point.x, z: r.point.z, t: G.t };
  if (r.type === 'unit') { G.combat.damageUnit(r.u, 48, 'jet'); G.fx.blood(r.point); }
  else if (r.type === 'tank') { G.tanks.damage(r.tank, 5, 'jet'); G.fx.hit(r.point, undefined, 6); }
  else if (r.type === 'barrel') G.combat.damageBarrel(r.barrel, 15, 'jet');
  else if (r.type === 'building') { G.fx.hit(r.point, undefined, 4); damageBuilding(G, r.b, 0.9, 1.2, 'jet'); }
  else if (r.type === 'ground') { G.fx.hit(r.point, undefined, 3); if (Math.random() < 0.3) G.fx.dust(r.point.x, 0.2, r.point.z, 0.4); }
  if (r.type === 'ground' || r.type === 'unit') for (const u of G.units) { // rounds chew up everything around the impact
    if (u.team === 'ally' || u.state !== 'alive' || u === r.u) continue; const d = Math.hypot(u.x - r.point.x, u.z - r.point.z); if (d < 1.6) G.combat.damageUnit(u, 22, 'jet');
  }
  if (Math.random() < 0.35) G.coop?.emitFx({ k: 'hit', x: r.point.x, y: r.point.y, z: r.point.z, n: 3 });
  return r;
}
export function heliFireRocket(G, s, local, mesh) {
  const { o, dir } = heliAim(s), r = G.combat.hitscan(o, dir, 420, 'ally');
  s.side = -(s.side || 1);
  const off = (mesh && mesh.userData && (s.side > 0 ? mesh.userData.podROff : mesh.userData.podLOff)) || (s.side > 0 ? HELI_POD_R : HELI_POD_L);
  let pos;
  if (off) {
    pos = off.clone();
    pos.applyEuler(new THREE.Euler(s.tilt || 0, s.yaw, s.bank || 0, 'YXZ'));
    pos.x += s.x; pos.y += s.y; pos.z += s.z;
  } else {
    const fx = -Math.sin(s.yaw), fz = -Math.cos(s.yaw), rx = Math.cos(s.yaw), rz = -Math.sin(s.yaw);
    pos = new THREE.Vector3(s.x + rx * 2.3 * s.side + fx * 1.2, s.y - 0.6, s.z + rz * 2.3 * s.side + fz * 1.2);
  }
  const d = r.point.clone().sub(pos).normalize(); d.x += rand(-0.012, 0.012); d.y += rand(-0.01, 0.01); d.z += rand(-0.012, 0.012); d.normalize();
  G.combat.launch('rocket', pos, d.multiplyScalar(115), 'jet');
  if (local) G.audio.rocket(); G.coop?.emitFx({ k: 'audio', id: 'missile', x: s.x, y: s.y, z: s.z });
  G.fx.add.spawn(pos.x, pos.y, pos.z, 0, 0, 0, 0.12, 2.4, 0.5, [1, 0.85, 0.5, 1], [1, 0.3, 0, 0]);
}
export function poseHeliMesh(mesh, s) {
  mesh.position.set(s.x, s.y, s.z); mesh.rotation.set(s.tilt || 0, s.yaw, s.bank || 0, 'YXZ');
  const ud = mesh.userData; if (ud.rotor) ud.rotor.rotation.y = s.rotor || 0; if (ud.tail) ud.tail.rotation.x = (s.rotor || 0) * 1.7;
  if (ud.gun) ud.gun.rotation.x = clamp((s.aim || 0) + 0.3, -1.1, 0.2);
}

export class Heli {
  constructor(G) {
    this.G = G; this.mesh = buildHeliMesh(); this.mesh.visible = false; G.scene.add(this.mesh);
    this.s = newHeliState({ x: 0, z: 0, yaw: 0 }, G); this.s.active = false;
    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
  }
  setModel(gltf) { setHeliGltf(gltf); const vis = this.mesh.visible; this.G.scene.remove(this.mesh); this.mesh = buildHeliMesh(); this.mesh.visible = vis; this.G.scene.add(this.mesh); }
  canCall() { const G = this.G, p = G.player; return G.mode === 'play' && p.alive && !p.downed && (p.heliCd || 0) <= 0; }
  call() {
    const G = this.G, p = G.player;
    if (G.coop?.isClient) { G.coop.clientToggleHeli(); return true; }
    if (!this.canCall()) { if (G.mode === 'play' && p.heliCd > 0) G.msg(`Gunship ready in ${Math.ceil(p.heliCd)}s`, 'small'); return false; }
    this.s = newHeliState(p, G); p.hidden = true; G.mode = 'heli'; G.stats.gunships = (G.stats.gunships || 0) + 1; this.mesh.visible = true;
    p.ads = false; G.hud.setHeli(true); G.msg('GUNSHIP — you are the pilot! LMB minigun · RMB rockets · Space/C altitude', 'big');
    return true;
  }
  end() {
    const G = this.G, p = G.player;
    if (G.coop?.isClient) { G.coop.clientToggleHeli(); return; }
    G.mode = 'play'; p.hidden = false; p.heliCd = G.heliCooldown || HELI_COOLDOWN; this.s.active = false; this.mesh.visible = false;
    G.audio.heliRotor(0); G.hud.setHeli(false); G.msg('Back on the ground', 'small');
  }
  update(dt, inp) {
    const G = this.G, s = this.s; if (G.mode !== 'heli') return;
    const r = stepHeliState(G, s, dt, inp);
    poseHeliMesh(this.mesh, s);
    G.audio.heliRotor(1, this.mesh.position);
    for (let i = 0; i < r.gun; i++) heliFireGun(G, s, true);
    for (let i = 0; i < r.rockets; i++) heliFireRocket(G, s, true, this.mesh);
    if (r.gun) G.muzzleT = 0.05;
    if (s.y - roofAt(G, s.x, s.z) < 22 && Math.random() < dt * 10) G.fx.dust(s.x + rand(-6, 6), 0.3, s.z + rand(-6, 6), 1.2); // rotor wash
    if (s.time <= 0) this.end();
  }
  camera(cam, dt) {
    const c = heliCameraPose(this.s); cam.position.copy(c.pos); // exact pose: the screen centre IS the aim ray
    this._e.set(c.rx, c.ry, (this.s.bank || 0) * 0.25); cam.rotation.copy(this._e);
  }
}
