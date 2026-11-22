// Airstrike: the player becomes the airstrike. Pilot a jet for ~22s: LMB bombs, RMB missiles.
// Fallback (?strike=auto): an autopilot jet carpet-bombs a marker at your aim point.
import * as THREE from 'three';
import { clamp, rand } from './util.js';
import { BOUNDS } from './world.js';
import { aimDir } from './player.js';

export const STRIKE_COOLDOWN = 60, STRIKE_TIME = 22;

function buildJet() {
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

export class Jet {
  constructor(G) {
    this.G = G; this.mesh = buildJet(); this.mesh.visible = false; G.scene.add(this.mesh);
    this.s = { x: 0, y: 70, z: 0, yaw: 0, pitch: 0, roll: 0, speed: 58, time: 0, bombCd: 0, misCd: 0, bombs: 0, missiles: 0, side: 1 };
    const rg = new THREE.RingGeometry(5, 6.2, 32).rotateX(-Math.PI / 2);
    this.reticle = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.85, depthWrite: false, depthTest: false })); this.reticle.visible = false; this.reticle.renderOrder = 9; G.scene.add(this.reticle);
    this.cockpit = false; this.auto = null;
    this._f = new THREE.Vector3(); this._c = new THREE.Vector3(); this._e = new THREE.Euler(0, 0, 0, 'YXZ');
  }
  fwd(out = this._f) { const s = this.s, cp = Math.cos(s.pitch); return out.set(-Math.sin(s.yaw) * cp, Math.sin(s.pitch), -Math.cos(s.yaw) * cp); }
  canCall() { const p = this.G.player; return this.G.mode === 'play' && p.alive && p.strikeCd <= 0; }
  call() {
    const G = this.G, p = G.player;
    if (!this.canCall()) { if (G.mode === 'play' && p.strikeCd > 0) G.msg(`Airstrike ready in ${Math.ceil(p.strikeCd)}s`, 'small'); return false; }
    if (G.opts.strike === 'auto') return this.callAuto();
    const s = this.s, yaw = p.yaw;
    s.yaw = yaw; s.pitch = -0.12; s.roll = 0; s.speed = 58; s.time = STRIKE_TIME; s.bombCd = 0; s.misCd = 0;
    s.x = clamp(p.x + Math.sin(yaw) * 140, BOUNDS.x0 - 60, BOUNDS.x1 + 60); s.z = clamp(p.z + Math.cos(yaw) * 140, BOUNDS.z0 - 60, BOUNDS.z1 + 60); s.y = 80;
    p.hidden = true; G.mode = 'jet'; G.stats.strikes++; this.mesh.visible = true; this.reticle.visible = true;
    G.hud.setJet(true); G.msg('AIRSTRIKE — you are the jet! LMB bombs · RMB missiles', 'big');
    return true;
  }
  end() {
    const G = this.G, p = G.player;
    G.mode = 'play'; p.hidden = false; p.strikeCd = STRIKE_COOLDOWN; this.mesh.visible = false; this.reticle.visible = false;
    G.audio.loop('jet', 0); G.hud.setJet(false); G.msg('Back on the ground', 'small');
  }
  update(dt, inp) {
    const G = this.G, s = this.s;
    if (this.auto) return this.updateAuto(dt);
    if (G.mode !== 'jet') return;
    s.time -= dt;
    // steering: mouse + keys
    const yawIn = inp.lookX + inp.moveX * 1.1 * dt, pitIn = -inp.lookY - inp.moveY * 0.9 * dt;
    s.yaw -= yawIn; s.pitch = clamp(s.pitch + pitIn, -0.75, 0.45);
    s.roll += (-clamp(inp.moveX * 0.6 + inp.lookX * 40, -0.9, 0.9) - s.roll) * Math.min(1, dt * 4);
    s.speed += ((inp.sprint ? 85 : 58) - s.speed) * Math.min(1, dt * 1.5);
    // keep in arena
    const cx = (BOUNDS.x0 + BOUNDS.x1) / 2, cz = (BOUNDS.z0 + BOUNDS.z1) / 2;
    if (s.x < BOUNDS.x0 - 40 || s.x > BOUNDS.x1 + 40 || s.z < BOUNDS.z0 - 40 || s.z > BOUNDS.z1 + 40) {
      const want = Math.atan2(-(cx - s.x), -(cz - s.z)); let d = want - s.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); s.yaw += clamp(d, -1, 1) * dt * 1.5; s.roll += (clamp(-d, -0.8, 0.8) - s.roll) * dt * 3;
    }
    if (s.y < 30) s.pitch = Math.max(s.pitch, 0.15 * (30 - s.y) / 10); if (s.y > 150) s.pitch = Math.min(s.pitch, 0);
    const f = this.fwd(); s.x += f.x * s.speed * dt; s.y += f.y * s.speed * dt; s.z += f.z * s.speed * dt; s.y = clamp(s.y, 24, 160);
    this.mesh.position.set(s.x, s.y, s.z); this._e.set(s.pitch, s.yaw, s.roll); this.mesh.rotation.copy(this._e);
    this.mesh.userData.glow.scale.setScalar(0.8 + Math.random() * 0.4 + (inp.sprint ? 0.5 : 0));
    G.audio.loop('jet', 1);
    if (Math.random() < dt * 30) G.fx.smk.spawn(s.x - f.x * 8, s.y - f.y * 8, s.z - f.z * 8, 0, 0, 0, 0.8, 0.8, 2.5, [0.6, 0.6, 0.62, 0.25], [0.6, 0.6, 0.62, 0]);
    // weapons
    s.bombCd -= dt; s.misCd -= dt;
    if (inp.fire && s.bombCd <= 0) { s.bombCd = 0.22; this.dropBomb(); }
    if (inp.alt && s.misCd <= 0) { s.misCd = 0.55; this.fireMissile(); }
    // bomb landing predictor
    const vy = f.y * s.speed * 0.85 - 4, g = 26, y0 = s.y - 1.5, T = (vy + Math.sqrt(vy * vy + 2 * g * y0)) / g;
    this.reticle.position.set(s.x + f.x * s.speed * 0.85 * T, 0.3, s.z + f.z * s.speed * 0.85 * T);
    this.reticle.material.opacity = 0.6 + Math.sin(G.t * 10) * 0.25;
    if (s.time <= 0) this.end();
  }
  dropBomb() {
    const G = this.G, s = this.s, f = this.fwd().clone(); s.side = -s.side;
    const pos = new THREE.Vector3(s.x + Math.cos(s.yaw) * 1.2 * s.side, s.y - 1.5, s.z - Math.sin(s.yaw) * 1.2 * s.side);
    G.combat.launch('bomb', pos, f.multiplyScalar(s.speed * 0.85).add(new THREE.Vector3(0, -4, 0)), 'jet'); s.bombs++; G.audio.bombDrop(); G.stats.bombs++;
  }
  fireMissile() {
    const G = this.G, s = this.s, cam = G.camera;
    const cf = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const r = G.combat.hitscan(cam.position, cf, 400, 'ally'), aim = r.point;
    s.side = -s.side; const f = this.fwd();
    const pos = new THREE.Vector3(s.x + Math.cos(s.yaw) * 4 * s.side, s.y - 0.8, s.z - Math.sin(s.yaw) * 4 * s.side).addScaledVector(f, 2);
    const dir = aim.clone().sub(pos).normalize();
    G.combat.launch('missile', pos, dir.multiplyScalar(150), 'jet'); s.missiles++; G.audio.missile(); G.stats.missiles++;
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
    p.strikeCd = STRIKE_COOLDOWN; G.stats.strikes++; G.msg('Airstrike inbound on marker!', 'big'); return true;
  }
  updateAuto(dt) {
    const G = this.G, a = this.auto; a.t += dt; a.x += a.dx * 80 * dt; a.z += a.dz * 80 * dt;
    this.mesh.position.set(a.x, 60, a.z); this.mesh.rotation.set(0, Math.atan2(-a.dx, -a.dz), 0);
    const along = (a.x - a.tgt.x) * a.dx + (a.z - a.tgt.z) * a.dz;
    if (along > -60 && along < 20 && a.t > (a.lastDrop || 0) + 0.12) { a.lastDrop = a.t; G.combat.launch('bomb', new THREE.Vector3(a.x, 58, a.z), new THREE.Vector3(a.dx * 68, -4, a.dz * 68), 'jet'); }
    if (a.t > 7) { this.auto = null; this.mesh.visible = false; this.reticle.visible = false; }
  }
}
