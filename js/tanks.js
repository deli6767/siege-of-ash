// Enemy TANKS: heavy vehicles that roll down the streets, crush allies and shell squads & buildings.
// Tough: rifle fire barely scratches them (10%), grenade launcher (x1.3), jet bombs/missiles (x1.3) are the answer.
// Placeholder primitives until Greg's tank GLB lands (setModel hook below); synth sounds until his samples do.
import * as THREE from 'three';
import { clamp, rand } from './util.js';
import { CP_DEFS, KEEP_POS, KEEP_FRONT } from './world.js';

export const TANK_HP = 900, TANK_R = 2.6;
const MULT = { player: 1.3, jet: 1.3, fireP: 0.25, ally: 0.1, rifle: 0.1, crush: 0 };

function buildTank() {
  const g = new THREE.Group(), hullM = new THREE.MeshLambertMaterial({ color: 0x4a463a }), darkM = new THREE.MeshLambertMaterial({ color: 0x1e1d1a }), redM = new THREE.MeshLambertMaterial({ color: 0x8a1c14, emissive: 0x220000 });
  const add = (geo, m, x, y, z, p = g) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; o.receiveShadow = true; p.add(o); return o; };
  add(new THREE.BoxGeometry(3.3, 1.1, 6.0), hullM, 0, 1.15, 0);
  add(new THREE.BoxGeometry(3.0, 0.5, 1.4).rotateX(-0.5), hullM, 0, 1.25, -3.1);          // sloped glacis
  for (const s of [-1, 1]) {
    add(new THREE.BoxGeometry(0.85, 1.05, 6.6), darkM, s * 1.75, 0.55, 0);                 // tracks
    for (let k = -2; k <= 2; k++) add(new THREE.CylinderGeometry(0.42, 0.42, 0.2, 10).rotateZ(Math.PI / 2), hullM, s * 2.2, 0.48, k * 1.25);
    add(new THREE.BoxGeometry(0.9, 0.12, 6.4), hullM, s * 1.75, 1.12, 0);                  // fenders
  }
  add(new THREE.BoxGeometry(3.32, 0.18, 0.4), redM, 0, 1.62, 1.2);                         // red stripe
  const turret = new THREE.Group(); turret.position.set(0, 1.75, 0.3); g.add(turret);
  add(new THREE.BoxGeometry(2.3, 0.85, 2.8), hullM, 0, 0.42, 0, turret);
  add(new THREE.BoxGeometry(1.7, 0.6, 0.6), hullM, 0, 0.35, -1.55, turret);               // mantlet
  add(new THREE.CylinderGeometry(0.42, 0.42, 0.25, 10), darkM, 0.5, 0.95, 0.4, turret);    // hatch
  add(new THREE.BoxGeometry(0.3, 0.3, 0.3), redM, -0.7, 0.95, 0.8, turret);
  const barrel = new THREE.Group(); barrel.position.set(0, 0.4, -1.7); turret.add(barrel);
  add(new THREE.CylinderGeometry(0.14, 0.17, 4.2, 10).rotateX(Math.PI / 2), darkM, 0, 0, -2.1, barrel);
  add(new THREE.CylinderGeometry(0.22, 0.22, 0.5, 10).rotateX(Math.PI / 2), darkM, 0, 0, -4.1, barrel); // muzzle brake
  g.userData = { turret, barrel, mats: [hullM, redM] };
  return g;
}

export class Tanks {
  constructor(G) {
    this.G = G; this.list = []; this.spawnT = 70; this.model = null; this.killed = 0;
    this.laserMat = new THREE.LineBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.8 });
    this._v = new THREE.Vector3(); this._w = new THREE.Vector3();
  }
  // Greg's mdl_tank_enemy.glb (faces +Z, metres): tank_enemy > body > hull, turret > barrel > barrel_tip
  setModel(gltf) { this.model = gltf; for (const t of this.list) if (t.alive && !t.mesh.userData.glb) this.swapMesh(t); }
  swapMesh(t) { const G = this.G, old = t.mesh; G.scene.remove(old); t.mesh = this.makeMesh(); G.scene.add(t.mesh); }
  makeMesh() {
    if (this.model) {
      const root = new THREE.Group(), m = this.model.scene.clone(true); m.rotation.y = Math.PI; root.add(m); // our forward is -Z
      const mats = [];
      m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.material = o.material.clone(); if (o.material.name === 'tank_hull' || o.material.name === 'tank_armor') o.material.color.multiplyScalar(1.35); o.material.userData.base = o.material.color.clone(); mats.push(o.material); } });
      const turret = m.getObjectByName('turret'), barrel = m.getObjectByName('barrel'), tip = m.getObjectByName('barrel_tip');
      const mixer = new THREE.AnimationMixer(m), clip = n => THREE.AnimationClip.findByName(this.model.animations, n);
      const idle = clip('idle_rumble'), dr = clip('drive'); if (idle) mixer.clipAction(idle).play();
      const drive = dr ? mixer.clipAction(dr) : null; if (drive) { drive.play(); drive.timeScale = 0; }
      root.userData = { turret, barrel, tip, mixer, drive, barrelZ0: barrel.position.z, mats, glb: true }; return root;
    }
    return buildTank();
  }
  pressure() { return this.G.army.pressure(); }
  maxAlive() { return 1 + Math.round(this.pressure() * 2); }
  interval() { return Math.max(32, 95 - this.pressure() * 60); }
  alive() { return this.list.filter(t => t.alive).length; }
  spawn(at, id) {
    const G = this.G, W = G.world;
    let sp = at;
    if (!sp) { // deepest enemy-held checkpoint, else the keep
      const own = W.cps.filter(c => c.owner === 'enemy' && c.allies === 0).sort((a, b) => a.z - b.z);
      sp = own.length && Math.random() < 0.6 ? own[(Math.random() * Math.min(3, own.length)) | 0] : { x: KEEP_POS.x, z: KEEP_FRONT + 6, name: 'the Keep' };
    }
    const mesh = this.makeMesh(); G.scene.add(mesh);
    const t = { id: id ?? (this.seq = (this.seq || 0) + 1), x: sp.x + (id ? 0 : rand(-3, 3)), z: sp.z + (id ? 0 : rand(-3, 3)), yaw: 0, tyaw: 0, hp: TANK_HP, maxHp: TANK_HP, alive: true, path: [], goal: null, objT: 0, scanT: 0, fireT: 3, aimT: 0, target: null, aimPt: new THREE.Vector3(), mesh, deadT: 0, recoil: 0, hitT: 0, shots: 0 };
    if (!id) [t.x, t.z] = W.pushOut(t.x, t.z, TANK_R);
    const laser = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, -1)]), this.laserMat); laser.visible = false; laser.frustumCulled = false; G.scene.add(laser); t.laser = laser;
    // floating health bar
    const bar = new THREE.Group(), bg = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 0.28), new THREE.MeshBasicMaterial({ color: 0x220000, depthTest: false, transparent: true, opacity: 0.7 })), fg = new THREE.Mesh(new THREE.PlaneGeometry(3.1, 0.2), new THREE.MeshBasicMaterial({ color: 0xff3322, depthTest: false }));
    fg.position.z = 0.01; bar.add(bg, fg); bar.renderOrder = 8; bg.renderOrder = 8; fg.renderOrder = 9; G.scene.add(bar); t.bar = bar; t.barFg = fg;
    this.list.push(t); G.stats.tanks = (G.stats.tanks || 0) + 1;
    G.msg(`⚠ ENEMY TANK rolling out from ${sp.name || 'the north'}! Use grenades or the jet`, 'warn'); G.audio.tankWarn?.();
    G.hud.alert?.('tank');
    return t;
  }
  nearestPlayer(t, r) { let best = null, bd = r; for (const p of this.G.allPlayers()) { if (!this.G.onFoot(p)) continue; const d = Math.hypot(p.x - t.x, p.z - t.z); if (d < bd) { bd = d; best = p; } } return best; }
  objective(t) {
    const G = this.G, W = G.world, p = this.nearestPlayer(t, 90);
    if (p) return { x: p.x, z: p.z };
    const own = W.cps.filter(c => c.owner !== 'enemy').sort((a, b) => Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(b.x - t.x, b.z - t.z));
    return own[0] ? { x: own[0].x, z: own[0].z } : { x: 0, z: CP_DEFS[0].z };
  }
  findTarget(t) {
    const G = this.G, W = G.world, p = this.nearestPlayer(t, 160); let best = null, bd = 140; // long-range gunnery (v0.4)
    if (p && (Math.hypot(p.x - t.x, p.z - t.z) < 60 || W.los(t.x, 2.4, t.z, p.x, p.y + 1.4, p.z))) { best = p; bd = Math.hypot(p.x - t.x, p.z - t.z) * 0.6; }
    for (const u of G.units) {
      if (u.team !== 'ally' || u.state !== 'alive') continue; const d = Math.hypot(u.x - t.x, u.z - t.z); if (d >= bd || d < 6) continue;
      if (W.los(t.x, 2.4, t.z, u.x, 1.2, u.z)) { best = u; bd = d; }
    }
    return best;
  }
  update(dt) {
    const G = this.G, W = G.world, cam = G.camera.position, client = G.coop?.isClient;
    if (G.mode !== 'menu' && !G.over && !G.noTanks && !client) {
      this.spawnT -= dt;
      if (this.spawnT <= 0) { this.spawnT = this.interval(); if (this.alive() < this.maxAlive()) this.spawn(); }
    }
    let nearest = 1e9;
    for (const t of this.list) {
      const ud = t.mesh.userData;
      if (!t.alive) { t.deadT += dt; if (t.deadT < 25 && Math.random() < dt * 8) G.fx.fire(t.x + rand(-1.5, 1.5), 1.8, t.z + rand(-2, 2), 1.4, 3); if (t.deadT < 25 && Math.random() < dt * 4) G.fx.smoke(t.x, 3, t.z, 1, 4); continue; }
      nearest = Math.min(nearest, Math.hypot(t.x - cam.x, t.z - cam.z));
      if (t.hitT > 0) t.hitT -= dt;
      let moving = false, tg = null;
      if (client) { // co-op client: interpolate the host's tank state, then just draw it
        const a = Math.min(1, dt * 10); t.x += (t._tx - t.x) * a; t.z += (t._tz - t.z) * a;
        const ly = (x, y) => x + Math.atan2(Math.sin(y - x), Math.cos(y - x)) * a; t.yaw = ly(t.yaw, t._tyaw); t.tyaw = ly(t.tyaw, t._ttyaw);
        moving = t.moving; tg = t.aimT > 0 ? t.aimPt : null;
      } else {
      // navigation
      if ((t.objT -= dt) <= 0) { t.objT = 4; const g = this.objective(t); if (!t.goal || Math.hypot(g.x - t.goal.x, g.z - t.goal.z) > 8) { t.goal = g; t.path = W.findPath(t.x, t.z, g.x, g.z); } }
      if ((t.scanT -= dt) <= 0) { t.scanT = 0.5; t.target = this.findTarget(t); }
      tg = t.target; const td = tg ? Math.hypot(tg.x - t.x, tg.z - t.z) : 1e9;
      if (t.path.length && !(tg && td < 28)) {
        const wp = t.path[0], dx = wp.x - t.x, dz = wp.z - t.z, d = Math.hypot(dx, dz);
        if (d < 3) t.path.shift();
        else {
          const want = Math.atan2(-dx, -dz); let dy = want - t.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
          t.yaw += clamp(dy, -0.9 * dt, 0.9 * dt);
          if (Math.abs(dy) < 0.6) { const sp = 3.4; moving = true; [t.x, t.z] = W.pushOut(t.x - Math.sin(t.yaw) * sp * dt, t.z - Math.cos(t.yaw) * sp * dt, TANK_R); }
        }
      }
      t.moving = moving;
      // crush / shove infantry, push the player out of the hull
      for (const u of G.units) {
        if (u.state === 'dead') continue; const dx = u.x - t.x, dz = u.z - t.z, d = Math.hypot(dx, dz); if (d > TANK_R + 0.4 || d < 1e-3) continue;
        if (u.team === 'ally' && moving) G.combat.damageUnit(u, 999, 'crush');
        else { [u.x, u.z] = W.pushOut(t.x + dx / d * (TANK_R + 0.45), t.z + dz / d * (TANK_R + 0.45), 0.45); }
      }
      for (const p of G.allPlayers()) { if (!G.onFoot(p)) continue; const dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz); if (d < TANK_R + 0.5 && d > 1e-3) { [p.x, p.z] = W.pushOut(t.x + dx / d * (TANK_R + 0.55), t.z + dz / d * (TANK_R + 0.55), 0.45); if (moving) G.combat.damagePlayer(35 * dt, t.x, t.z, p); } }
      // turret + cannon. Aim phase (1.1 s) shows a red laser so incoming shells are fair.
      t.fireT -= dt;
      if (tg) {
        const ty = tg.eye !== undefined ? tg.y + 1.2 : 1.0;
        t.aimPt.set(tg.x, ty, tg.z);
        const want = Math.atan2(-(tg.x - t.x), -(tg.z - t.z)) - t.yaw; let dy = want - t.tyaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
        t.tyaw += clamp(dy, -0.75 * dt, 0.75 * dt);
        t.elev = clamp(Math.atan2(t.aimPt.y - 1.88, Math.max(1, td)), -8 * Math.PI / 180, 20 * Math.PI / 180);
        if (t.fireT <= 0 && Math.abs(dy) < 0.08) { t.aimT += dt; if (t.aimT >= 1.1) { this.fire(t); t.aimT = 0; t.fireT = Math.max(2.8, 5 - this.pressure() * 1.8); } }
        else if (t.fireT > 0) t.aimT = 0;
      } else t.aimT = 0;
      }
      // visuals
      t.recoil = Math.max(0, t.recoil - dt * 3);
      t.mesh.position.set(t.x, moving ? Math.sin(G.t * 14) * 0.02 : 0, t.z); t.mesh.rotation.y = t.yaw;
      const tFar = Math.hypot(t.x - cam.x, t.z - cam.z) > (G.gfxT?.tankCull || 400); t.mesh.visible = !tFar; // distance cull (LOD)
      ud.turret.rotation.y = t.tyaw;
      if (ud.glb) {
        ud.barrel.rotation.x = -(t.elev || 0); ud.barrel.position.z = ud.barrelZ0 - 0.25 * Math.min(1, t.recoil * 1.6); // NEGATIVE x raises the gun; recoil nudges it back
        if (ud.drive) ud.drive.timeScale = moving ? 3.4 / 2.32 : 0; if (!tFar) ud.mixer.update(dt);
        for (const m of ud.mats) if (m.name !== 'tank_lens' && m.emissive) m.emissive.setHex(t.hitT > 0 ? 0x553322 : 0x000000);
      } else {
        ud.barrel.position.z = -1.7 + t.recoil * 0.6;
        for (const m of ud.mats) if (m.emissive) m.emissive.setHex(t.hitT > 0 ? 0x553322 : 0x000000);
      }
      G.audio.tankEngineAt(t.id, G.mode === 'menu' || G.over ? 0 : 1, t.mesh.position, moving ? 1 : 0);
      if (t.aimT > 0 && tg) { const mz = this.muzzle(t); t.laser.geometry.setFromPoints([mz, t.aimPt]); t.laser.visible = true; this.laserMat.opacity = 0.4 + 0.6 * Math.abs(Math.sin(G.t * 20)); }
      else t.laser.visible = false;
      t.bar.position.set(t.x, 4.4, t.z); t.bar.quaternion.copy(G.camera.quaternion); t.barFg.scale.x = Math.max(0.001, t.hp / t.maxHp); t.barFg.position.x = -1.55 * (1 - t.barFg.scale.x);
      t.bar.visible = Math.hypot(t.x - cam.x, t.z - cam.z) < 140;
      if (moving && Math.random() < dt * 6) G.fx.dust(t.x + Math.sin(t.yaw) * 3, 0.4, t.z + Math.cos(t.yaw) * 3, 0.8);
    }
    this.nearest = nearest;
    if (!this.list.some(t => t.alive)) G.audio.tankEngine(0);
  }
  muzzle(t) {
    const ud = t.mesh.userData;
    if (ud.glb && ud.tip) { t.mesh.updateMatrixWorld(true); return ud.tip.getWorldPosition(new THREE.Vector3()); }
    const a = t.yaw + t.tyaw; return this._v.set(t.x - Math.sin(a) * 6.2, 2.15, t.z - Math.cos(a) * 6.2).clone();
  }
  fire(t) {
    const G = this.G, ud = t.mesh.userData, mz = this.muzzle(t);
    const dir = ud.glb && ud.tip ? ud.tip.getWorldDirection(new THREE.Vector3()) : t.aimPt.clone().sub(mz).normalize();
    dir.x += rand(-0.02, 0.02); dir.z += rand(-0.02, 0.02); dir.normalize();
    G.combat.launch('shell', mz, dir.multiplyScalar(95), 'enemy');
    G.coop?.emitFx({ k: 'cannon', id: t.id });
    this.fireFx(t, mz, dir);
  }
  fireFx(t, mz = this.muzzle(t), dir = null) { // muzzle blast + sound (also replayed on co-op clients)
    const G = this.G; dir = dir || (t.mesh.userData.tip ? t.mesh.userData.tip.getWorldDirection(new THREE.Vector3()) : new THREE.Vector3(-Math.sin(t.yaw + t.tyaw), 0, -Math.cos(t.yaw + t.tyaw)));
    G.fx.muzzle(mz, dir.clone().normalize(), true); G.fx.smoke(mz.x, mz.y, mz.z, 0.8, 3); t.recoil = 1; t.shots++; G.stats.tankShots = (G.stats.tankShots || 0) + 1;
    const cd = G.camera.position.distanceTo(mz); G.audio.cannon(mz, cd); G.fx.addShake(Math.max(0, 0.35 - cd / 200));
  }
  // damage from player / jet / allies; enemy blasts don't hurt their own armour
  damage(t, dmg, src = 'player') {
    if (!t.alive || src === 'enemy') return; const G = this.G;
    t.hp -= dmg * (MULT[src] ?? 1); t.hitT = 0.1;
    if (t.hp <= 0) this.destroy(t, src);
  }
  destroy(t, src, visualOnly = false) {
    const G = this.G; t.alive = false; t.hp = 0; t.laser.visible = false; t.bar.visible = false; this.killed++; if (!visualOnly) G.stats.tanksKilled = (G.stats.tanksKilled || 0) + 1;
    if (!visualOnly) G.combat.explode(new THREE.Vector3(t.x, 1.5, t.z), { radius: 10, dmg: 160, bdmg: 40, heat: 50, scale: 2.4, src: 'player' });
    // destroyed state (no wreck model): char every material, kill the lens glow, pop the turret off, stop the wheels
    const ud = t.mesh.userData;
    for (const m of ud.mats) { m.color.multiplyScalar(0.25); if (m.emissive) m.emissive.setHex(0x000000); }
    const tur = ud.turret; tur.position.y += 0.8; tur.position.x += rand(-0.4, 0.4); tur.rotation.z = rand(-0.5, 0.5); tur.rotation.x = rand(-0.3, 0.3); tur.rotation.y += rand(-0.8, 0.8);
    if (ud.drive) ud.drive.stop(); G.audio.tankEngineAt(t.id, 0, null);
    if (visualOnly) G.msg('ENEMY TANK DESTROYED!', 'good');
    else if (src === 'player' || src === 'jet' || src === 'fireP') { G.prog?.add(60, 'tank'); G.msg('ENEMY TANK DESTROYED! +60 XP', 'good'); } else G.msg('Enemy tank destroyed', 'small');
  }
  // ---- co-op sync: host packs compact tank state; clients create/interpolate/destroy local copies
  pack() {
    return this.list.map(t => [t.id, +t.x.toFixed(2), +t.z.toFixed(2), +t.yaw.toFixed(3), +t.tyaw.toFixed(3), +(t.elev || 0).toFixed(3), Math.round(t.hp), t.alive ? 1 : 0, t.moving ? 1 : 0,
      t.aimT > 0 ? +t.aimT.toFixed(2) : 0, +t.aimPt.x.toFixed(1), +t.aimPt.y.toFixed(1), +t.aimPt.z.toFixed(1)]);
  }
  applyPacked(list) {
    if (!list) return; const G = this.G;
    for (const [id, x, z, yaw, tyaw, elev, hp, alive, mv, aimT, ax, ay, az] of list) {
      let t = this.list.find(o => o.id === id);
      if (!t) { t = this.spawn({ x, z, name: 'the enemy lines' }, id); t.yaw = yaw; t.tyaw = tyaw; if (!alive) this.destroy(t, null, true); }
      t._tx = x; t._tz = z; t._tyaw = yaw; t._ttyaw = tyaw; t.elev = elev; t.hp = hp; t.moving = !!mv; t.aimT = aimT; t.aimPt.set(ax, ay, az);
      if (t.alive && !alive) this.destroy(t, null, true);
    }
  }
  // projectile / ray helpers for combat.js
  at(x, y, z, pad = 0) { for (const t of this.list) if (t.alive && y < 3.4 && Math.hypot(t.x - x, t.z - z) < TANK_R + pad) return t; return null; }
  rayBox(t) { return { x0: t.x - TANK_R, x1: t.x + TANK_R, z0: t.z - TANK_R, z1: t.z + TANK_R, y0: 0, y1: 3 }; }
}
