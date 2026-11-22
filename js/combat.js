// Combat: hitscan, explosions, projectiles (grenades, bombs, missiles), damage to units/player/barrels.
import * as THREE from 'three';
import { rand, boxDistXZ, segBox } from './util.js';
import { damageBuilding } from './fire.js';

const V = () => new THREE.Vector3();
const UNIT_BOX = { x0: 0, x1: 0, y0: 0, y1: 1.85, z0: 0, z1: 0 };

export class Combat {
  constructor(G) {
    this.G = G; this.proj = [];
    this.nadeGeo = new THREE.SphereGeometry(0.16, 8, 6); this.nadeMat = new THREE.MeshLambertMaterial({ color: 0x2f3a22, emissive: 0x332200 });
    this.bombGeo = new THREE.CapsuleGeometry(0.35, 1.4, 4, 8).rotateX(Math.PI / 2); this.bombMat = new THREE.MeshLambertMaterial({ color: 0x3a3d36 });
    this.misGeo = new THREE.CylinderGeometry(0.15, 0.15, 1.6, 6).rotateX(Math.PI / 2); this.misMat = new THREE.MeshBasicMaterial({ color: 0xdddddd });
  }
  // Ray from origin along dir. Returns nearest hit among units (not of team `ignoreTeam`), barrels, buildings, ground.
  hitscan(o, dir, range, ignoreTeam = 'ally') {
    const G = this.G, W = G.world, e = V().copy(o).addScaledVector(dir, range);
    let best = { type: 'none', t: 1, point: e.clone() };
    const bh = W.raycast(o.x, o.y, o.z, e.x, e.y, e.z);
    if (bh) best = { type: 'building', t: bh.t, b: bh.b };
    if (dir.y < 0) { const tg = -o.y / (dir.y * range); if (tg < best.t) best = { type: 'ground', t: tg }; }
    const D = [dir.x * range, dir.y * range, dir.z * range];
    for (const u of G.units) {
      if (u.team === ignoreTeam || u.state === 'dead') continue;
      const lying = u.state === 'downed';
      UNIT_BOX.x0 = u.x - 0.4; UNIT_BOX.x1 = u.x + 0.4; UNIT_BOX.z0 = u.z - 0.4; UNIT_BOX.z1 = u.z + 0.4; UNIT_BOX.y1 = lying ? 0.5 : 1.88;
      const t = segBox(o.x, o.y, o.z, D[0], D[1], D[2], UNIT_BOX);
      if (t >= 0 && t < best.t) best = { type: 'unit', t, u };
    }
    for (const b of W.barrels) {
      if (!b.alive) continue;
      const t = segBox(o.x, o.y, o.z, D[0], D[1], D[2], { x0: b.x - 0.5, x1: b.x + 0.5, y0: 0, y1: 1.3, z0: b.z - 0.5, z1: b.z + 0.5 });
      if (t >= 0 && t < best.t) best = { type: 'barrel', t, barrel: b };
    }
    best.point = V().copy(o).addScaledVector(dir, range * best.t);
    return best;
  }
  damageUnit(u, dmg, src = 'player', quiet = false) {
    const G = this.G; if (u.state !== 'alive') { if (u.state === 'downed' && src !== 'fire') { u.downT -= dmg * 0.05; } return; }
    u.hp -= dmg; if (!quiet) u.hitT = 0.08;
    if (u.hp <= 0) {
      if (u.team === 'ally' && src !== 'crush' && Math.random() < 0.85) { u.state = 'downed'; u.downT = 30; u.hp = 0; u.burnT = 0; const dp = Math.hypot(u.x - G.player.x, u.z - G.player.z); if (dp < 45) { G.msg('Ally down — hold E to revive', 'small'); G.audio.play('allyDown', 0.6 * (1 - dp / 45)); } }
      else { u.state = 'dead'; u.deadT = 0; }
      if (u.team === 'enemy') { G.stats.enemiesKilled++; if (src === 'player' || src === 'jet' || src === 'fireP') { G.stats.kills++; G.onKill(u); } }
      else G.stats.alliesLost++;
    }
  }
  damagePlayer(dmg, fx, fz) {
    const G = this.G, p = G.player; if (!p.alive || p.hidden || G.mode !== 'play' || G.god) return;
    p.hp -= dmg; p.lastHit = G.t; p.hitDir = Math.atan2(fx - p.x, fz - p.z); G.hud.hurt(dmg); G.audio.hurt();
    if (p.hp <= 0) G.playerDied();
  }
  unitShoot(u, t, td) {
    const G = this.G, fx = G.fx, isP = t === G.player;
    const yaw = u.yaw, mz = new THREE.Vector3(u.x - Math.sin(yaw) * 0.9 + Math.cos(yaw) * 0.18, 1.3, u.z - Math.cos(yaw) * 0.9 - Math.sin(yaw) * 0.18);
    let chance = isP ? Math.max(0.08, 0.34 - td / 170) * (G.player.moving ? 0.65 : 1) : Math.max(0.16, 0.5 - td / 120);
    const hit = Math.random() < chance;
    const ty = isP ? G.player.eye - 0.3 : (t.state === 'downed' ? 0.3 : 1.2);
    const end = new THREE.Vector3(t.x + (hit ? 0 : rand(-2, 2)), ty + (hit ? 0 : rand(-1, 1.5)), t.z + (hit ? 0 : rand(-2, 2)));
    // extend misses and clip to walls
    const dir = end.clone().sub(mz).normalize(), r = this.hitscan(mz, dir, td + (hit ? 0.5 : 12), u.team);
    const col = u.team === 'ally' ? [0.6, 0.85, 1] : [1, 0.55, 0.3];
    fx.tracer(mz, r.point, col, 0.06); fx.muzzle(mz, dir);
    G.audio.distantShot(G.camera.position.distanceTo(mz));
    if (hit && (r.type === 'none' || (r.type === 'unit' && r.u === t) || r.t > 0.95)) {
      if (isP) this.damagePlayer(rand(5, 8), u.x, u.z);
      else { this.damageUnit(t, rand(20, 30), u.team); fx.blood(end); }
    } else if (r.type === 'building' || r.type === 'ground') fx.hit(r.point, undefined, 2);
    else if (r.type === 'barrel') this.damageBarrel(r.barrel, 10, u.team);
  }
  damageBarrel(b, dmg, src) {
    if (!b.alive) return; b.hp -= dmg;
    if (b.hp <= 0) { b.alive = false; b.mesh.visible = false; this.explode(new THREE.Vector3(b.x, 0.8, b.z), { radius: 7, dmg: 140, bdmg: 30, heat: 45, scale: 1.2, src: src === 'ally' ? 'player' : src }); }
  }
  // Generic explosion. opts: radius, dmg (units), bdmg (buildings), heat, scale, src
  explode(p, o = {}) {
    const G = this.G, R = o.radius || 7, src = o.src || 'player';
    G.fx.explosion(p, o.scale || 1); G.audio.explosion(o.scale || 1, G.camera.position.distanceTo(p));
    G.stats.explosions++;
    for (const u of G.units) {
      if (u.state === 'dead') continue; const d = Math.hypot(u.x - p.x, u.z - p.z, (1 - p.y) * 0.5); if (d > R) continue;
      const f = 1 - d / R; this.damageUnit(u, (o.dmg || 120) * (0.35 + 0.65 * f) * (u.team === 'ally' && src !== 'enemy' ? 0.35 : 1), src);
      if (o.heat && f > 0.3 && u.state === 'alive') { u.burnT = 2.5; u.burnSrc = src === 'enemy' ? 'fire' : 'fireP'; }
    }
    const P = G.player;
    if (G.mode === 'play' && P.alive) { const d = Math.hypot(P.x - p.x, P.z - p.z, P.eye - 1 - p.y); if (d < R) this.damagePlayer((o.dmg || 120) * (1 - d / R) * (src === 'enemy' ? 0.45 : 0.3), p.x, p.z); }
    for (const b of G.world.query(p.x - R, p.z - R, p.x + R, p.z + R)) {
      if (b.collapsed || b.static) continue; let dd = Infinity; for (const bx of b.boxes) dd = Math.min(dd, boxDistXZ(p.x, p.z, bx) + Math.max(0, p.y - bx.y1));
      if (dd < R) { const f = 1 - dd / R; damageBuilding(G, b, (o.bdmg || 30) * (0.4 + 0.6 * f), (o.heat || 0) * (0.5 + 0.5 * f), src); }
    }
    for (const b of G.world.barrels) if (b.alive && Math.hypot(b.x - p.x, b.z - p.z) < R * 0.9) setTimeout(() => this.damageBarrel(b, 99, src), 80 + Math.random() * 200);
    for (const c of G.world.cps) if (Math.hypot(c.x - p.x, c.z - p.z) < R + 9) c.lastBoom = G.t;
  }
  // --- projectiles
  launch(kind, pos, vel, src = 'player') {
    const G = this.G; let mesh;
    if (kind === 'nade' || kind === 'enade') mesh = new THREE.Mesh(this.nadeGeo, this.nadeMat);
    else if (kind === 'bomb') mesh = new THREE.Mesh(this.bombGeo, this.bombMat);
    else mesh = new THREE.Mesh(this.misGeo, this.misMat);
    mesh.position.copy(pos); G.scene.add(mesh);
    this.proj.push({ kind, pos: pos.clone(), vel: vel.clone(), mesh, life: kind === 'missile' ? 4 : 10, src, trail: 0 });
  }
  enemyGrenade(u, t) {
    const from = new THREE.Vector3(u.x, 1.6, u.z), dx = t.x - u.x + rand(-3, 3), dz = t.z - u.z + rand(-3, 3), d = Math.hypot(dx, dz), T = d / 16;
    this.launch('enade', from, new THREE.Vector3(dx / T, (8 * T * T - 1.6) / T, dz / T), 'enemy');
  }
  updateProjectiles(dt) {
    const G = this.G, W = G.world;
    for (let i = this.proj.length - 1; i >= 0; i--) {
      const p = this.proj[i]; p.life -= dt;
      const g = p.kind === 'missile' ? 0 : p.kind === 'bomb' ? 26 : 16;
      p.vel.y -= g * dt;
      const a = p.pos.clone(), b = p.pos.clone().addScaledVector(p.vel, dt);
      let hit = null;
      const bh = W.raycast(a.x, a.y, a.z, b.x, b.y, b.z); if (bh) hit = a.clone().lerp(b, bh.t);
      if (!hit && b.y <= 0.15) hit = b.setY(0.15).clone();
      if (!hit) for (const u of G.units) { if (u.state !== 'alive' || (p.src === 'enemy' ? u.team === 'enemy' : u.team === 'ally')) continue; if (Math.hypot(u.x - b.x, u.z - b.z) < 0.7 && b.y < 1.9) { hit = b.clone(); break; } }
      if (!hit && p.src !== 'enemy' && p.kind === 'missile') for (const br of W.barrels) if (br.alive && Math.hypot(br.x - b.x, br.z - b.z) < 0.8 && b.y < 1.4) { hit = b.clone(); break; }
      if (!hit && p.src === 'enemy' && G.mode === 'play' && Math.hypot(G.player.x - b.x, G.player.z - b.z) < 0.8 && b.y < G.player.eye) hit = b.clone();
      if (hit || p.life <= 0) {
        const at = hit || b;
        if (p.kind === 'bomb') this.explode(at, { radius: 14, dmg: 260, bdmg: 110, heat: 80, scale: 2.4, src: 'jet' });
        else if (p.kind === 'missile') this.explode(at, { radius: 9, dmg: 200, bdmg: 70, heat: 55, scale: 1.7, src: 'jet' });
        else if (p.kind === 'nade') this.explode(at, { radius: 7, dmg: 150, bdmg: 34, heat: 36, scale: 1.1, src: 'player' });
        else this.explode(at, { radius: 6, dmg: 90, bdmg: 12, heat: 10, scale: 0.9, src: 'enemy' });
        G.scene.remove(p.mesh); this.proj.splice(i, 1); continue;
      }
      p.pos.copy(b); p.mesh.position.copy(b);
      if (p.kind !== 'nade' && p.kind !== 'enade') p.mesh.lookAt(b.clone().add(p.vel));
      p.trail += dt;
      if (p.kind === 'missile') { G.fx.smoke(b.x, b.y, b.z, 0.3, 1.5); G.fx.add.spawn(b.x, b.y, b.z, 0, 0, 0, 0.12, 1.2, 0.4, [1, 0.8, 0.4, 1], [1, 0.3, 0, 0]); }
      else if (p.trail > 0.04) { p.trail = 0; G.fx.smk.spawn(b.x, b.y, b.z, 0, 0.3, 0, 0.8, 0.25, 0.8, [0.5, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0]); }
    }
  }
}
