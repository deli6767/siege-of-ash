// Combat: hitscan, explosions, projectiles (grenades, bombs, missiles), damage to units/player/barrels.
import * as THREE from 'three';
import { rand, boxDistXZ, segBox } from './util.js';
import { damageBuilding } from './fire.js';
import { KINDS } from './units.js';

const V = () => new THREE.Vector3();
const UNIT_BOX = { x0: 0, x1: 0, y0: 0, y1: 1.85, z0: 0, z1: 0 };

export class Combat {
  constructor(G) {
    this.G = G; this.proj = [];
    this.nadeGeo = new THREE.SphereGeometry(0.16, 8, 6); this.nadeMat = new THREE.MeshLambertMaterial({ color: 0x2f3a22, emissive: 0x332200 });
    this.bombGeo = new THREE.CapsuleGeometry(0.35, 1.4, 4, 8).rotateX(Math.PI / 2); this.bombMat = new THREE.MeshLambertMaterial({ color: 0x3a3d36 });
    // missiles: big white body + glowing hot tip + fins so they read clearly from the cockpit and the ground
    const mg = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 2.6, 8).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xf2f2f2, emissive: 0x333333 })); mg.add(body);
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.7, 8).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff3020 })); tip.position.z = 1.65; mg.add(tip);
    for (const r of [0, Math.PI / 2]) { const fin = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.06, 0.5), new THREE.MeshLambertMaterial({ color: 0x777777 })); fin.position.z = -1.1; fin.rotation.z = r; mg.add(fin); }
    const flame = new THREE.Mesh(new THREE.SphereGeometry(0.45, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffd080, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })); flame.scale.set(1, 1, 2.4); flame.position.z = -1.8; mg.add(flame);
    this.misProto = mg;
    this.mortars = []; this.ringGeo = new THREE.RingGeometry(5.2, 6.4, 28).rotateX(-Math.PI / 2);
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
      UNIT_BOX.x0 = u.x - 0.4; UNIT_BOX.x1 = u.x + 0.4; UNIT_BOX.z0 = u.z - 0.4; UNIT_BOX.z1 = u.z + 0.4; UNIT_BOX.y0 = u.y || 0; UNIT_BOX.y1 = (u.y || 0) + (lying ? 0.5 : 1.88);
      const t = segBox(o.x, o.y, o.z, D[0], D[1], D[2], UNIT_BOX);
      if (t >= 0 && t < best.t) best = { type: 'unit', t, u };
    }
    if (G.tanks) for (const tk of G.tanks.list) {
      if (!tk.alive) continue; const t = segBox(o.x, o.y, o.z, D[0], D[1], D[2], G.tanks.rayBox(tk));
      if (t >= 0 && t < best.t) best = { type: 'tank', t, tank: tk };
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
      if (u.team === 'ally' && src !== 'crush' && Math.random() < 0.85) { u.state = 'downed'; u.downT = 30; u.hp = 0; u.burnT = 0; const dp = Math.hypot(u.x - G.camera.position.x, u.z - G.camera.position.z); if (dp < 45) { G.msg('Ally down — hold E to revive', 'small'); G.audio.play('allyDown', 0.6 * (1 - dp / 45)); } }
      else { u.state = 'dead'; u.deadT = 0; if (u.team === 'ally') G.stats.allyDeaths = (G.stats.allyDeaths || 0) + 1; }
      if (u.team === 'enemy' && u.state === 'dead' && G.world.addMedkit && Math.random() < (u.kind === 'rifle' ? 0.1 : 0.35)) G.world.addMedkit(u.x, u.z, true);
      if (u.team === 'enemy') { G.stats.enemiesKilled++; if (src === 'player' || src === 'jet' || src === 'fireP') { G.stats.kills++; G.onKill(u); } }
      else G.stats.alliesLost++;
    }
  }
  // Damage any player (co-op: every entry of G.players; only the host / solo game simulates damage)
  damagePlayer(dmg, fx, fz, p = this.G.player) {
    const G = this.G; if (G.coop?.isClient || !p || !G.onFoot(p) || (G.god && p === G.player) || G.godAll) return; // test hooks: god = this tab only, godAll = every player
    p.hp -= dmg; p.lastHit = G.t; p.hitDir = Math.atan2(fx - p.x, fz - p.z);
    if (p === G.player) { G.hud.hurt(dmg); G.audio.hurt(); } else G.coop?.onPlayerHurt(p, dmg, fx, fz);
    if (p.hp <= 0) { if (p === G.player) G.playerDied(); else G.coop?.onPlayerDied(p); }
  }
  unitShoot(u, t, td) {
    const G = this.G, fx = G.fx, isP = t.eye !== undefined, K = KINDS[u.kind || 'rifle'];
    const yaw = u.yaw, hero = G.heroes && G.heroes.set.has(u) && u.tip;
    const mz = hero ? u.tip.clone() : new THREE.Vector3(u.x - Math.sin(yaw) * 0.9 + Math.cos(yaw) * 0.18, (u.y || 0) + 1.3, u.z - Math.cos(yaw) * 0.9 - Math.sin(yaw) * 0.18);
    // accuracy falls off with range (engagement ranges roughly doubled in v0.4, so long shots stay fair); snipers fall off much slower
    const fall = K.fall || 45; let chance = (isP ? Math.max(0.03, 0.42 * Math.exp(-td / fall)) * (t.moving ? 0.7 : 1) * (t.ads ? 1.08 : 1) : Math.max(0.05, 0.55 * Math.exp(-td / (fall * 1.1)))) * K.acc;
    if (t.inCover) chance *= 0.4; // tucked behind a wall between peeks
    const hit = Math.random() < chance;
    const ty = isP ? t.y + t.eye - 0.3 : (t.y || 0) + (t.state === 'downed' ? 0.3 : 1.2);
    const end = new THREE.Vector3(t.x + (hit ? 0 : rand(-2, 2)), ty + (hit ? 0 : rand(-1, 1.5)), t.z + (hit ? 0 : rand(-2, 2)));
    // extend misses and clip to walls
    const dir = end.clone().sub(mz).normalize(), r = this.hitscan(mz, dir, mz.distanceTo(end) + (hit ? 0.5 : 12), u.team);
    const col = u.team === 'ally' ? [0.6, 0.85, 1] : [1, 0.55, 0.3];
    fx.tracer(mz, r.point, col, 0.06); fx.muzzle(mz, dir);
    if (G.coop?.isHost) G.coop.emitFx({ k: 'ushot', ax: +mz.x.toFixed(1), ay: +mz.y.toFixed(1), az: +mz.z.toFixed(1), bx: +r.point.x.toFixed(1), by: +r.point.y.toFixed(1), bz: +r.point.z.toFixed(1), a: u.team === 'ally' ? 1 : 0 });
    G.audio.distantShot(G.camera.position.distanceTo(mz));
    if (hit && (r.type === 'none' || (r.type === 'unit' && r.u === t) || r.t > 0.95)) {
      if (isP) this.damagePlayer(rand(6, 9) * K.dmg, u.x, u.z, t);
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
    G.coop?.emitFx({ k: 'explode', x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), sc: o.scale || 1, r: R });
    G.stats.explosions++;
    for (const u of G.units) {
      if (u.state === 'dead') continue; const d = Math.hypot(u.x - p.x, u.z - p.z, ((u.y || 0) + 1 - p.y) * 0.5); if (d > R) continue;
      const f = 1 - d / R; this.damageUnit(u, (o.dmg || 120) * (0.35 + 0.65 * f) * (u.team === 'ally' && src !== 'enemy' ? 0.35 : 1), src);
      if (o.heat && f > 0.3 && u.state === 'alive') { u.burnT = 2.5; u.burnSrc = src === 'enemy' ? 'fire' : 'fireP'; }
    }
    if (G.tanks && src !== 'enemy') for (const tk of G.tanks.list) { if (!tk.alive) continue; const d = Math.max(0, Math.hypot(tk.x - p.x, tk.z - p.z, Math.max(0, p.y - 3)) - 2); if (d < R) G.tanks.damage(tk, (o.dmg || 120) * (0.4 + 0.6 * (1 - d / R)), src); }
    for (const P of G.allPlayers()) {
      if (!G.onFoot(P)) continue; const d = Math.hypot(P.x - p.x, P.z - p.z, P.eye - 1 - p.y); if (d < R) this.damagePlayer((o.dmg || 120) * (1 - d / R) * (src === 'enemy' ? 0.45 : 0.3), p.x, p.z, P);
    }
    for (const b of G.world.query(p.x - R, p.z - R, p.x + R, p.z + R)) {
      if (b.collapsed || b.static) continue; let dd = Infinity; for (const bx of b.boxes) dd = Math.min(dd, boxDistXZ(p.x, p.z, bx) + Math.max(0, p.y - bx.y1));
      if (dd < R) { const f = 1 - dd / R; damageBuilding(G, b, (o.bdmg || 30) * (0.4 + 0.6 * f), (o.heat || 0) * (0.5 + 0.5 * f), src); }
    }
    for (const b of G.world.barrels) if (b.alive && Math.hypot(b.x - p.x, b.z - p.z) < R * 0.9) setTimeout(() => this.damageBarrel(b, 99, src), 80 + Math.random() * 200);
    for (const c of G.world.cps) if (Math.hypot(c.x - p.x, c.z - p.z) < R + 9) c.lastBoom = G.t;
    // cars caught in big blasts burn out and cook off a moment later
    if (R >= 6 && G.world.blastProps) for (const car of G.world.blastProps(p.x, p.z, R * 0.8)) this.mortars.push({ t: 0.4 + Math.random() * 0.8, at: new THREE.Vector3(car.x, 0.8, car.z), car: true });
  }
  // --- projectiles
  launch(kind, pos, vel, src = 'player') {
    const G = this.G; let mesh;
    if (kind === 'nade' || kind === 'enade' || kind === 'anade') mesh = new THREE.Mesh(this.nadeGeo, this.nadeMat);
    else if (kind === 'shell') mesh = new THREE.Mesh(this.shellGeo || (this.shellGeo = new THREE.CapsuleGeometry(0.16, 0.7, 3, 6).rotateX(Math.PI / 2)), this.shellMat || (this.shellMat = new THREE.MeshBasicMaterial({ color: 0xffb060 })));
    else if (kind === 'bomb') mesh = new THREE.Mesh(this.bombGeo, this.bombMat);
    else { mesh = this.misProto.clone(); if (kind === 'rocket') mesh.scale.setScalar(0.62); }
    mesh.position.copy(pos); G.scene.add(mesh);
    this.proj.push({ kind, pos: pos.clone(), vel: vel.clone(), mesh, life: kind === 'missile' || kind === 'rocket' ? 4 : kind === 'shell' ? 3 : 10, src, trail: 0 });
  }
  // ENEMY ARTILLERY BARRAGE: red target circles appear around the target, a siren + incoming whistle play for ~3.2 s,
  // then big shells land and set buildings on fire. All in game time so it is deterministic for tests.
  barrage(target, n = 6, label = 'you') {
    const G = this.G, WARN = 3.4, isP = target && target.eye !== undefined, spread = isP ? 16 : 20;
    G.audio.siren(true);
    const b = { t: WARN, warn: WARN, target: { x: target.x, z: target.z }, label, n, launched: false, left: n };
    let stag = 0;
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, r = k === 0 && isP ? 3 + Math.random() * 3 : 4 + Math.random() * spread, at = new THREE.Vector3(target.x + Math.cos(a) * r, 0.2, target.z + Math.sin(a) * r);
      const ring = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.8, depthWrite: false, depthTest: false })); ring.position.set(at.x, 0.15, at.z); ring.renderOrder = 6; ring.scale.setScalar(1.35); G.scene.add(ring);
      const dot = new THREE.Mesh(this.dotGeo || (this.dotGeo = new THREE.CircleGeometry(0.9, 16).rotateX(-Math.PI / 2)), ring.material); dot.position.set(at.x, 0.16, at.z); dot.renderOrder = 6; G.scene.add(dot);
      this.mortars.push({ t: WARN + stag, warn: WARN + stag, at, ring, dot, whistled: false, big: true, barrage: b }); stag += 0.15 + Math.random() * 0.25;
    }
    this.barrages = (this.barrages || []); this.barrages.push(b);
    G.stats.barrages = (G.stats.barrages || 0) + 1; G.hud.alert?.('barrage', b);
    b.pid = isP ? target.id : null; b.id = (this.barrageSeq = (this.barrageSeq || 0) + 1);
    b.shells = this.mortars.filter(m => m.barrage === b).map(m => [+m.at.x.toFixed(1), +m.at.z.toFixed(1), +m.t.toFixed(2)]);
    if (isP && target !== G.player) { b.label = label = target.name || 'a teammate'; b.onOther = true; }
    G.msg(isP && target === G.player ? '⚠ ARTILLERY BARRAGE ON YOUR POSITION — GET OUT OF THE RED CIRCLES!' : `⚠ ARTILLERY BARRAGE incoming on ${label}!`, 'warn');
    if (G.coop?.isHost) G.coop.emitFx({ k: 'barrage', id: b.id, pid: b.pid, label, x: b.target.x, z: b.target.z, shells: b.shells });
    return b;
  }
  // co-op client: replay a host barrage visually (rings, siren, whistles); the host's explosions arrive as 'explode' events
  barrageFromEvent(ev) {
    const G = this.G, mine = ev.pid && ev.pid === G.coop?.myId, label = mine ? 'you' : ev.label;
    G.audio.siren(true);
    const b = { id: ev.id, t: 3.4, warn: 3.4, target: { x: ev.x, z: ev.z }, label, n: ev.shells.length, launched: false, left: ev.shells.length, visual: true, pid: ev.pid };
    for (const [x, z, t] of ev.shells) {
      const at = new THREE.Vector3(x, 0.2, z);
      const ring = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ color: 0xff2a1a, transparent: true, opacity: 0.8, depthWrite: false, depthTest: false })); ring.position.set(x, 0.15, z); ring.renderOrder = 6; ring.scale.setScalar(1.35); G.scene.add(ring);
      const dot = new THREE.Mesh(this.dotGeo || (this.dotGeo = new THREE.CircleGeometry(0.9, 16).rotateX(-Math.PI / 2)), ring.material); dot.position.set(x, 0.16, z); dot.renderOrder = 6; G.scene.add(dot);
      this.mortars.push({ t, warn: t, at, ring, dot, whistled: false, big: true, barrage: b, visual: true });
    }
    this.barrages = (this.barrages || []); this.barrages.push(b);
    G.stats.barrages = (G.stats.barrages || 0) + 1; G.hud.alert?.('barrage', b);
    G.msg(mine ? '⚠ ARTILLERY BARRAGE ON YOUR POSITION — GET OUT OF THE RED CIRCLES!' : `⚠ ARTILLERY BARRAGE incoming on ${label}!`, 'warn');
    return b;
  }
  mortar(target, n) { return this.barrage(target, n); }
  updateMortars(dt) {
    const G = this.G;
    if (this.barrages) for (let i = this.barrages.length - 1; i >= 0; i--) { const b = this.barrages[i]; b.t -= dt; if (!b.launched && b.t < b.warn - 0.5) { b.launched = true; G.audio.barrageLaunch(); } if (b.t < -2 && b.left <= 0) this.barrages.splice(i, 1); }
    for (let i = this.mortars.length - 1; i >= 0; i--) {
      const m = this.mortars[i]; m.t -= dt;
      if (m.ring) { const k = Math.max(0, 1 - m.t / m.warn); m.ring.material.opacity = 0.45 + Math.sin(G.t * (10 + k * 20)) * 0.35; m.ring.scale.setScalar(1.35 - k * 0.55); m.dot.scale.setScalar(0.3 + k * 1.6); }
      if (!m.car && !m.whistled && m.t < 2.5) { m.whistled = true; G.audio.incoming(m.at, G.camera.position.distanceTo(m.at)); G.stats.incoming = (G.stats.incoming || 0) + 1; }
      if (m.t <= 0) {
        if (m.ring) { G.scene.remove(m.ring); G.scene.remove(m.dot); }
        if (m.visual) { G.fx.tracer(m.at.clone().add(new THREE.Vector3(0, 40, -18)), m.at, [1, 0.6, 0.3], 0.12); if (--m.barrage.left <= 0 && !this.mortars.some(o => o !== m && o.barrage && o.barrage.left > 0)) G.audio.siren(false); }
        else if (m.car) { this.explode(m.at, { radius: 6, dmg: 80, bdmg: 25, heat: 40, scale: 1.2, src: 'player' }); for (let k = 0; k < 6; k++) G.fx.fire(m.at.x + rand(-1, 1), 1, m.at.z + rand(-1.5, 1.5), 1.2, 3); }
        else {
          // shell comes in steeply from the north: a short bright streak right before impact
          const top = m.at.clone().add(new THREE.Vector3(0, 40, -18)); G.fx.tracer(top, m.at, [1, 0.6, 0.3], 0.12);
          this.explode(m.at, { radius: 10, dmg: 140, bdmg: 70, heat: 65, scale: 2.0, src: 'enemy' }); G.stats.barrageHits = (G.stats.barrageHits || 0) + 1;
          if (m.barrage && --m.barrage.left <= 0 && !this.mortars.some(o => o !== m && o.barrage && o.barrage.left > 0)) G.audio.siren(false);
        }
        this.mortars.splice(i, 1);
      }
    }
  }
  // allied soldier lobs a frag at a cluster (src 'ally': no XP for the player, never hits allies in flight)
  allyGrenade(u, t) {
    const from = new THREE.Vector3(u.x, (u.y || 0) + 1.6, u.z), dx = t.x - u.x + rand(-1.5, 1.5), dz = t.z - u.z + rand(-1.5, 1.5), d = Math.hypot(dx, dz), T = d / 16;
    this.launch('anade', from, new THREE.Vector3(dx / T, (8 * T * T - 1.6) / T, dz / T), 'ally');
  }
  enemyGrenade(u, t) {
    const from = new THREE.Vector3(u.x, 1.6, u.z), dx = t.x - u.x + rand(-3, 3), dz = t.z - u.z + rand(-3, 3), d = Math.hypot(dx, dz), T = d / 16;
    this.launch('enade', from, new THREE.Vector3(dx / T, (8 * T * T - 1.6) / T, dz / T), 'enemy');
  }
  updateProjectiles(dt) {
    const G = this.G, W = G.world; this.updateMortars(dt);
    for (let i = this.proj.length - 1; i >= 0; i--) {
      const p = this.proj[i]; p.life -= dt;
      const g = p.kind === 'missile' || p.kind === 'rocket' ? 0.6 * (p.kind === 'rocket') : p.kind === 'bomb' ? 26 : p.kind === 'shell' ? 3 : 16;
      p.vel.y -= g * dt;
      const a = p.pos.clone(), b = p.pos.clone().addScaledVector(p.vel, dt);
      let hit = null;
      const bh = W.raycast(a.x, a.y, a.z, b.x, b.y, b.z); if (bh) hit = a.clone().lerp(b, bh.t);
      if (!hit && b.y <= 0.15) hit = b.setY(0.15).clone();
      if (!hit) for (const u of G.units) { if (u.state !== 'alive' || (p.src === 'enemy' ? u.team === 'enemy' : u.team === 'ally')) continue; if (Math.hypot(u.x - b.x, u.z - b.z) < 0.7 && b.y < (u.y || 0) + 1.9 && b.y > (u.y || 0) - 0.2) { hit = b.clone(); break; } }
      if (!hit && p.src !== 'enemy' && G.tanks && G.tanks.at(b.x, b.y, b.z, 0.3)) hit = b.clone();
      if (!hit && p.src !== 'enemy' && (p.kind === 'missile' || p.kind === 'rocket')) for (const br of W.barrels) if (br.alive && Math.hypot(br.x - b.x, br.z - b.z) < 0.8 && b.y < 1.4) { hit = b.clone(); break; }
      if (!hit && p.src === 'enemy') for (const P of G.allPlayers()) if (G.onFoot(P) && Math.hypot(P.x - b.x, P.z - b.z) < 0.8 && b.y < P.eye) { hit = b.clone(); break; }
      if (hit || p.life <= 0) {
        const at = hit || b;
        if (p.kind === 'bomb') this.explode(at, { radius: 14, dmg: 260, bdmg: 110, heat: 80, scale: 2.4, src: 'jet' });
        else if (p.kind === 'missile') this.explode(at, { radius: 9, dmg: 200, bdmg: 70, heat: 55, scale: 1.7, src: 'jet' });
        else if (p.kind === 'rocket') this.explode(at, { radius: 6.5, dmg: 150, bdmg: 38, heat: 34, scale: 1.25, src: 'jet' });
        else if (p.kind === 'nade') { const k = G.mods?.glBlast || 1; this.explode(at, { radius: 7 * k, dmg: 150, bdmg: 34, heat: 36, scale: 1.1 * k, src: 'player' }); }
        else if (p.kind === 'anade') this.explode(at, { radius: 6.5, dmg: 140, bdmg: 20, heat: 12, scale: 1, src: 'ally' });
        else if (p.kind === 'shell') this.explode(at, { radius: 8, dmg: 150, bdmg: 85, heat: 45, scale: 1.8, src: 'enemy' });
        else this.explode(at, { radius: 6, dmg: 90, bdmg: 12, heat: 10, scale: 0.9, src: 'enemy' });
        G.scene.remove(p.mesh); this.proj.splice(i, 1); continue;
      }
      p.pos.copy(b); p.mesh.position.copy(b);
      if (p.kind !== 'nade' && p.kind !== 'enade') p.mesh.lookAt(b.clone().add(p.vel));
      p.trail += dt;
      if (p.kind === 'missile' || p.kind === 'rocket') {
        // thick bright smoke ribbon + hot exhaust; interpolate along the step so the trail has no gaps
        const steps = 3; for (let k = 0; k < steps; k++) { const q = a.clone().lerp(b, k / steps);
          G.fx.smk.spawn(q.x, q.y, q.z, rand(-0.3, 0.3), rand(0, 0.4), rand(-0.3, 0.3), 2.2, 1.0, 3.2, [0.95, 0.93, 0.9, 0.55], [0.7, 0.7, 0.7, 0]);
          G.fx.add.spawn(q.x, q.y, q.z, 0, 0, 0, 0.18, 1.8, 0.6, [1, 0.9, 0.5, 1], [1, 0.35, 0, 0]); }
        p.mesh.children[4] && p.mesh.children[4].scale.set(0.9 + Math.random() * 0.4, 0.9 + Math.random() * 0.4, 2 + Math.random());
        if (!p.fb && G.mode !== 'jet' && G.camera.position.distanceTo(b) < 20) { p.fb = true; G.audio.flyby(0.6); }
      }
      else if (p.kind === 'shell') { G.fx.add.spawn(b.x, b.y, b.z, 0, 0, 0, 0.15, 0.9, 0.3, [1, 0.8, 0.4, 1], [1, 0.3, 0, 0]); if (p.trail > 0.03) { p.trail = 0; G.fx.smk.spawn(b.x, b.y, b.z, 0, 0.2, 0, 1.0, 0.5, 1.4, [0.6, 0.6, 0.6, 0.45], [0.5, 0.5, 0.5, 0]); } }
      else if (p.trail > 0.04) { p.trail = 0; G.fx.smk.spawn(b.x, b.y, b.z, 0, 0.3, 0, 0.8, 0.25, 0.8, [0.5, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0]); }
    }
  }
}
