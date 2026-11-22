// Airstrike: the player becomes the airstrike. Pilot a jet for ~22s: LMB bombs, RMB missiles.
// Fallback (?strike=auto): an autopilot jet carpet-bombs a marker at your aim point.
import * as THREE from 'three';
import { clamp, rand } from './util.js';
import { BOUNDS } from './world.js';
import { aimDir } from './player.js';

export const STRIKE_COOLDOWN = 60, STRIKE_TIME = 22;

function buildJetProcedural() {
  const g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: 0x9aa4ae, metalness: 0.45, roughness: 0.4, emissive: 0x1a1e24 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2f36, metalness: 0.5, roughness: 0.6 });
  const fus = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 12, 12).rotateX(Math.PI / 2), body); g.add(fus);
  const nose = new THREE.Mesh(new THREE.ConeGeometry(0.9, 3.5, 12).rotateX(-Math.PI / 2), body); nose.position.z = -7.7; g.add(nose);
  const cock = new THREE.Mesh(new THREE.SphereGeometry(0.75, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1a2a3a, metalness: 0.9, roughness: 0.1, emissive: 0x0a1a2a })); cock.scale.set(1, 0.8, 2.4); cock.position.set(0, 0.6, -3.5); g.add(cock);
  const wing = new THREE.Mesh(new THREE.BoxGeometry(14, 0.25, 4), body); wing.position.set(0, -0.2, 0.5); g.add(wing);
  const tailW = new THREE.Mesh(new THREE.BoxGeometry(6, 0.2, 2), body); tailW.position.set(0, 0, 5.4); g.add(tailW);
  for (const s of [-1, 1]) { const fin = new THREE.Mesh(new THREE.BoxGeometry(0.2, 3, 2.2), dark); fin.position.set(s * 1.1, 1.6, 5); fin.rotation.z = s * 0.25; g.add(fin); }
  for (const s of [-1, 1]) for (const o of [3, 5]) { const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 2.2, 6).rotateX(Math.PI / 2), dark); pod.position.set(s * o, -0.6, 0); g.add(pod); }
  const glow = new THREE.Mesh(new THREE.ConeGeometry(0.85, 4, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffa040, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
  glow.position.z = 8; g.add(glow); g.userData.glow = glow;
  g.traverse(m => { if (m.isMesh) m.castShadow = true; });
  // nav lights
  for (const [x, c] of [[-7, 0xff2020], [7, 0x20ff40]]) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.25, 6, 4), new THREE.MeshBasicMaterial({ color: c })); l.position.set(x, -0.1, 0.5); g.add(l); }
  g.scale.setScalar(1.25);
  return g;
}

// ---- co-op helpers (shared by the local Jet and the host's per-player JetStates)
let JET_GLTF = null;
export function buildJetMesh() {
  if (!JET_GLTF) return buildJetProcedural();
  const g = new THREE.Group(), m = JET_GLTF.scene.clone(true); m.rotation.y = Math.PI; g.add(m);
  m.traverse(o => { if (o.isMesh) o.castShadow = true; }); g.userData.glow = null; g.userData.afterburner = m.getObjectByName('afterburner');
  return g;
}
export function jetForward(s, out = new THREE.Vector3()) { const cp = Math.cos(s.pitch); return out.set(-Math.sin(s.yaw) * cp, Math.sin(s.pitch), -Math.cos(s.yaw) * cp); }
export function jetCameraPose(s, cockpit) {
  const f = jetForward(s);
  if (cockpit) return { pos: new THREE.Vector3(s.x, s.y + 0.9, s.z).addScaledVector(f, -2.5), rx: s.pitch - 0.08, ry: s.yaw, rz: s.roll };
  return { pos: new THREE.Vector3(s.x, s.y, s.z).addScaledVector(f, -22).add(new THREE.Vector3(0, 7, 0)), rx: s.pitch - 0.3, ry: s.yaw, rz: s.roll * 0.3 };
}
export function jetReticlePos(s, out = new THREE.Vector3()) {
  const f = jetForward(s), vy = f.y * s.speed * 0.85 - 4, g = 26, y0 = s.y - 1.5, T = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * g * y0))) / g;
  return out.set(s.x + f.x * s.speed * 0.85 * T, 0.3, s.z + f.z * s.speed * 0.85 * T);
}
// Pure flight + trigger step for any player's jet state
export function stepJetState(G, s, dt, inp) {
  s.time -= dt;
  const yawIn = inp.lookX + inp.moveX * 1.1 * dt, pitIn = -inp.lookY - inp.moveY * 0.9 * dt;
  s.yaw -= yawIn; s.pitch = clamp(s.pitch + pitIn, -0.75, 0.45);
  s.roll += (-clamp(inp.moveX * 0.6 + inp.lookX * 40, -0.9, 0.9) - s.roll) * Math.min(1, dt * 4);
  s.speed += ((inp.sprint ? 85 : 58) - s.speed) * Math.min(1, dt * 1.5); s.throttle = (s.speed - 50) / 35;
  const cx = (BOUNDS.x0 + BOUNDS.x1) / 2, cz = (BOUNDS.z0 + BOUNDS.z1) / 2;
  if (s.x < BOUNDS.x0 - 40 || s.x > BOUNDS.x1 + 40 || s.z < BOUNDS.z0 - 40 || s.z > BOUNDS.z1 + 40) {
    const want = Math.atan2(-(cx - s.x), -(cz - s.z)); let d = want - s.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); s.yaw += clamp(d, -1, 1) * dt * 1.5; s.roll += (clamp(-d, -0.8, 0.8) - s.roll) * dt * 3;
  }
  if (s.y < 30) s.pitch = Math.max(s.pitch, 0.15 * (30 - s.y) / 10); if (s.y > 150) s.pitch = Math.min(s.pitch, 0);
  const f = jetForward(s); s.x += f.x * s.speed * dt; s.y += f.y * s.speed * dt; s.z += f.z * s.speed * dt; s.y = clamp(s.y, 24, 160);
  if (Math.random() < dt * 30) G.fx.smk.spawn(s.x - f.x * 8, s.y - f.y * 8, s.z - f.z * 8, 0, 0, 0, 0.8, 0.8, 2.5, [0.6, 0.6, 0.62, 0.25], [0.6, 0.6, 0.62, 0]);
  s.bombCd -= dt; s.misCd -= dt; let dropBomb = false, fireMissile = false;
  if (inp.fire && s.bombCd <= 0) { s.bombCd = 0.22; s.side = -s.side; s.bombs++; G.stats.bombs++; dropBomb = true; }
  if (inp.alt && s.misCd <= 0) { s.misCd = 0.55; s.side = -s.side; s.missiles++; G.stats.missiles++; fireMissile = true; }
  return { fwd: f, dropBomb, fireMissile };
}

export class Jet {
  constructor(G) {
    this.G = G; this.mesh = buildJetProcedural(); this.mesh.visible = false; G.scene.add(this.mesh);
    this.s = { x: 0, y: 70, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 58, time: 0, bombCd: 0, misCd: 0, bombs: 0, missiles: 0, side: 1 };
    const rg = new THREE.RingGeometry(5, 6.2, 32).rotateX(-Math.PI / 2);
    this.reticle = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false })); this.reticle.visible = false; this.reticle.renderOrder = 9; G.scene.add(this.reticle);
    this.cockpit = false; this.auto = null;
    this._f = new THREE.Vector3(); this._c = new THREE.Vector3(); this._e = new THREE.Euler(0, 0, 0, 'YXZ');
  }
  // Greg's mdl_jet.glb (faces +Z, 1 unit = 1 m): replaces the procedural airframe, keeps the outer group
  setModel(gltf) {
    JET_GLTF = gltf; const m = gltf.scene.clone(true); m.rotation.y = Math.PI; // our forward is -Z
    m.traverse(o => { if (o.isMesh) { o.castShadow = true; } });
    const old = this.mesh; old.clear(); old.scale.setScalar(1); old.add(m);
    this.model = m; this.afterburner = m.getObjectByName('afterburner');
    this.pylons = ['missile_L1', 'missile_R1', 'missile_L2', 'missile_R2'].map(n => m.getObjectByName(n)).filter(Boolean);
    this.rearm = this.pylons.map(() => 0); this.nextPylon = 0;
    this.mixer = new THREE.AnimationMixer(m); const c = gltf.animations.find(a => a.name === 'afterburner_flicker') || gltf.animations[0]; if (c) this.mixer.clipAction(c).play();
    old.userData.glow = null;
  }
  boostFx(dt, boost) {
    if (this.mixer) this.mixer.update(dt);
    if (this.afterburner) { this.afterburner.visible = boost; }
    else if (this.mesh.userData.glow) this.mesh.userData.glow.scale.setScalar(0.8 + Math.random() * 0.4 + (boost ? 0.5 : 0));
    if (this.pylons) for (let i = 0; i < this.pylons.length; i++) if (this.rearm[i] > 0 && (this.rearm[i] -= dt) <= 0) this.pylons[i].visible = true;
    if (boost && !this._boost) this.G.audio.jetBoost();
    this._boost = boost;
  }
  fwd(out = this._f) { const s = this.s, cp = Math.cos(s.pitch); return out.set(-Math.sin(s.yaw) * cp, Math.sin(s.pitch), -Math.cos(s.yaw) * cp); }
  canCall() { const p = this.G.player; return this.G.mode === 'play' && p.alive && p.strikeCd <= 0; }
  call() {
    const G = this.G, p = G.player;
    if (G.coop?.isClient) { G.coop.clientToggleStrike(); return true; }
    if (!this.canCall()) { if (G.mode === 'play' && p.strikeCd > 0) G.msg(`Airstrike ready in ${Math.ceil(p.strikeCd)}s`, 'small'); return false; }
    if (G.opts.strike === 'auto') return this.callAuto();
    const s = this.s, yaw = p.yaw;
    s.yaw = yaw; s.pitch = -0.12; s.roll = 0; s.speed = 58; s.time = G.strikeTime || STRIKE_TIME; s.bombCd = 0; s.misCd = 0;
    s.x = clamp(p.x + Math.sin(yaw) * 140, BOUNDS.x0 - 60, BOUNDS.x1 + 60); s.z = clamp(p.z + Math.cos(yaw) * 140, BOUNDS.z0 - 60, BOUNDS.z1 + 60); s.y = 80;
    p.hidden = true; G.mode = 'jet'; G.stats.strikes++; this.mesh.visible = true; this.reticle.visible = true;
    G.hud.setJet(true); G.msg('AIRSTRIKE — you are the jet! LMB bombs · RMB missiles', 'big');
    return true;
  }
  end() {
    const G = this.G, p = G.player;
    if (G.coop?.isClient) { G.coop.clientToggleStrike(); return; }
    G.mode = 'play'; p.hidden = false; p.strikeCd = G.strikeCooldown || STRIKE_COOLDOWN; this.mesh.visible = false; this.reticle.visible = false;
    G.audio.jetEngine(0); G.hud.setJet(false); G.msg('Back on the ground', 'small');
  }
  update(dt, inp) {
    const G = this.G, s = this.s;
    if (this.auto) return this.updateAuto(dt);
    if (G.mode !== 'jet') return;
    const { dropBomb, fireMissile, fwd: f } = stepJetState(G, s, dt, inp);
    this.mesh.position.set(s.x, s.y, s.z); this._e.set(s.pitch, s.yaw, s.roll); this.mesh.rotation.copy(this._e);
    this.boostFx(dt, !!inp.sprint);
    G.audio.jetEngine(1, s.throttle, this.mesh.position);
    if (dropBomb) this.dropBomb();
    if (fireMissile) this.fireMissile();
    // bomb landing predictor
    const vy = f.y * s.speed * 0.85 - 4, g = 26, y0 = s.y - 1.5, T = (vy + Math.sqrt(vy * vy + 2 * g * y0)) / g;
    this.reticle.position.set(s.x + f.x * s.speed * 0.85 * T, 0.3, s.z + f.z * s.speed * 0.85 * T);
    this.reticle.material.opacity = 0.6 + Math.sin(G.t * 10) * 0.25;
    if (s.time <= 0) this.end();
  }
  dropBomb() {
    const G = this.G, s = this.s, f = this.fwd().clone();
    const pos = new THREE.Vector3(s.x + Math.cos(s.yaw) * 1.2 * s.side, s.y - 1.5, s.z - Math.sin(s.yaw) * 1.2 * s.side);
    G.combat.launch('bomb', pos, f.multiplyScalar(s.speed * 0.85).add(new THREE.Vector3(0, -4, 0)), 'jet'); G.audio.bombDrop(); G.coop?.emitFx({ k: 'audio', id: 'bombDrop', x: s.x, y: s.y, z: s.z });
  }
  fireMissile() {
    const G = this.G, s = this.s, cam = G.camera;
    const cf = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const r = G.combat.hitscan(cam.position, cf, 400, 'ally'), aim = r.point;
    const f = this.fwd();
    let pos = new THREE.Vector3(s.x + Math.cos(s.yaw) * 4 * s.side, s.y - 0.8, s.z - Math.sin(s.yaw) * 4 * s.side).addScaledVector(f, 2);
    if (this.pylons && this.pylons.length) { // fire from the next loaded pylon and hide that missile until it re-arms
      let k = -1; for (let n = 0; n < this.pylons.length; n++) { const i = (this.nextPylon + n) % this.pylons.length; if (this.pylons[i].visible) { k = i; break; } }
      if (k < 0) k = this.nextPylon % this.pylons.length;
      this.mesh.updateMatrixWorld(true); pos = this.pylons[k].getWorldPosition(new THREE.Vector3()).addScaledVector(f, 1.5);
      this.pylons[k].visible = false; this.rearm[k] = 2.2; this.nextPylon = k + 1; s.pylonsFired = (s.pylonsFired || 0) + 1;
    }
    const dir = aim.clone().sub(pos).normalize();
    G.combat.launch('missile', pos, dir.multiplyScalar(150), 'jet'); G.audio.missile(); G.coop?.emitFx({ k: 'audio', id: 'missile', x: s.x, y: s.y, z: s.z }); setTimeout(() => G.audio.flyby(0.45), 120);
  }
  // chase or cockpit camera
  camera(cam, dt) {
    const s = this.s, f = this.fwd().clone();
    if (this.cockpit) { cam.position.set(s.x, s.y + 0.9, s.z).addScaledVector(f, -2.5); this._e.set(s.pitch - 0.08, s.yaw, s.roll); cam.rotation.copy(this._e); this.mesh.visible = false; return; }
    this.mesh.visible = true;
    const want = this._c.set(s.x, s.y, s.z).addScaledVector(f, -22).add(new THREE.Vector3(0, 7, 0));
    cam.position.lerp(want, Math.min(1, dt * 6) || 1);
    this._e.set(s.pitch - 0.3, s.yaw, s.roll * 0.3); cam.rotation.copy(this._e);
  }
  // ---- fallback: autopilot carpet bombing on a marker
  callAuto() {
    const G = this.G, p = G.player, d = aimDir(p).clone(); d.y = 0; d.normalize();
    const tgt = new THREE.Vector3(p.x + d.x * 45, 0, p.z + d.z * 45);
    this.auto = { tgt, t: 0, x: tgt.x - d.x * 260, z: tgt.z - d.z * 260, dx: d.x, dz: d.z, dropped: 0 };
    this.mesh.visible = true; this.reticle.visible = true; this.reticle.position.set(tgt.x, 0.3, tgt.z);
    p.strikeCd = G.strikeCooldown || STRIKE_COOLDOWN; G.stats.strikes++; G.msg('Airstrike inbound on marker!', 'big'); return true;
  }
  updateAuto(dt) {
    const G = this.G, a = this.auto; a.t += dt; a.x += a.dx * 80 * dt; a.z += a.dz * 80 * dt;
    this.mesh.position.set(a.x, 60, a.z); this.mesh.rotation.set(0, Math.atan2(-a.dx, -a.dz), 0); this.boostFx(dt, true);
    G.audio.jetEngine(1, 0.8, this.mesh.position);
    if (!a.fb && Math.hypot(a.x - G.camera.position.x, a.z - G.camera.position.z) < 70) { a.fb = true; G.audio.flyby(0.7); }
    const along = (a.x - a.tgt.x) * a.dx + (a.z - a.tgt.z) * a.dz;
    if (along > -60 && along < 20 && a.t > (a.lastDrop || 0) + 0.12) { a.lastDrop = a.t; G.combat.launch('bomb', new THREE.Vector3(a.x, 58, a.z), new THREE.Vector3(a.dx * 68, -4, a.dz * 68), 'jet'); }
    if (a.t > 7) { this.auto = null; this.mesh.visible = false; this.reticle.visible = false; G.audio.jetEngine(0); }
  }
}
