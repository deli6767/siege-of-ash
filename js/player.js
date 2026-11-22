// The player soldier: movement, weapons (rifle / flamethrower / grenade launcher), revive, restock.
import * as THREE from 'three';
import { rand, clamp } from './util.js';
import { damageBuilding } from './fire.js';

export const WEAPONS = [
  { id: 'rifle', name: 'ASSAULT RIFLE', mag: 30, res: 210, maxRes: 210, rof: 0.09, reload: 1.8 },
  { id: 'flame', name: 'FLAMETHROWER', mag: 100, res: 200, maxRes: 300, rof: 0.1, reload: 2.4, range: 14 },
  { id: 'gl', name: 'GRENADE LAUNCHER', mag: 6, res: 24, maxRes: 30, rof: 0.6, reload: 2.4 },
];

export function makePlayer() {
  return {
    id: 'local', x: 0, z: 150, y: 0, vy: 0, eye: 1.7, yaw: 0, pitch: 0, hp: 100, alive: true, downed: false, bleedT: 0, giveUpT: 0, hidden: false,
    weapon: 0, ammo: WEAPONS.map(w => ({ mag: w.mag, res: w.res })), reloadT: 0, fireT: 0, moving: false, lastHit: -99, hitDir: 0,
    reviveT: 0, reviveTarget: null, recoil: 0, bob: 0, grounded: true, strikeCd: 10, flameOn: false,
  };
}

const _d = new THREE.Vector3(), _o = new THREE.Vector3();
export function aimDir(p, out = _d) { const cp = Math.cos(p.pitch); return out.set(-Math.sin(p.yaw) * cp, Math.sin(p.pitch), -Math.cos(p.yaw) * cp); }

function faceNormal(b, p) {
  let best = null, bd = 1e9;
  for (const x of b.boxes) {
    const c = [[p.x - x.x0, -1, 0, 0], [x.x1 - p.x, 1, 0, 0], [p.z - x.z0, 0, 0, -1], [x.z1 - p.z, 0, 0, 1], [x.y1 - p.y, 0, 1, 0]];
    for (const [d, nx, ny, nz] of c) if (Math.abs(d) < bd) { bd = Math.abs(d); best = [nx, ny, nz]; }
  }
  return new THREE.Vector3(...best);
}
export class PlayerCtl {
  constructor(G) { this.G = G; }
  switchWeapon(i) { const p = this.G.player; if (i === p.weapon || i < 0 || i > 2) return; p.weapon = i; p.reloadT = 0; p.fireT = 0.25; this.G.hud.weaponChanged(); }
  reload() {
    const p = this.G.player, w = WEAPONS[p.weapon], a = p.ammo[p.weapon];
    if (p.reloadT > 0 || a.mag >= w.mag || a.res <= 0) return; p.reloadT = w.reload; this.G.audio.reload();
  }
  update(dt, inp) {
    const G = this.G, p = G.player, W = G.world;
    if (!p.alive) return;
    // look
    p.yaw -= inp.lookX; p.pitch = clamp(p.pitch - inp.lookY, -1.45, 1.45);
    // move
    const sprint = inp.sprint && inp.moveY > 0 && !inp.fire, sp = sprint ? 10 : 6.5;
    const f = inp.moveY, s = inp.moveX, sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    let vx = (-sy * f + cy * s), vz = (-cy * f - sy * s); const l = Math.hypot(vx, vz); if (l > 1) { vx /= l; vz /= l; }
    p.moving = l > 0.1;
    [p.x, p.z] = W.pushOut(p.x + vx * sp * dt, p.z + vz * sp * dt, 0.45, p.y + 0.5);
    if (inp.jump && p.grounded) { p.vy = 7; p.grounded = false; }
    p.vy -= 20 * dt; p.y += p.vy * dt; if (p.y <= 0) { p.y = 0; p.vy = 0; p.grounded = true; }
    p.bob += dt * (p.moving ? (sprint ? 13 : 9) : 0);
    if (p.moving && p.grounded) { p.stepT = (p.stepT || 0) - dt; if (p.stepT <= 0) { p.stepT = sprint ? 0.31 : 0.44; G.audio.play('step', 0.22); } }
    p.recoil = Math.max(0, p.recoil - dt * 8);
    // regen
    if (G.t - p.lastHit > 5 && p.hp < 100) p.hp = Math.min(100, p.hp + dt * 9);
    // weapons
    const w = WEAPONS[p.weapon], a = p.ammo[p.weapon];
    if (p.reloadT > 0) { p.reloadT -= dt; if (p.reloadT <= 0) { const need = w.mag - a.mag, take = Math.min(need, a.res); a.mag += take; a.res -= take; } }
    p.fireT -= dt;
    p.flameOn = false;
    if (inp.fire && p.reloadT <= 0 && !p.reviveTarget) {
      if (a.mag <= 0) { if (p.fireT <= 0) { G.audio.empty(); p.fireT = 0.3; this.reload(); } }
      else if (w.id === 'flame') { this.flame(dt); }
      else if (p.fireT <= 0) { p.fireT = w.rof; if (w.id === 'rifle') this.rifle(); else this.launcher(); }
    }
    G.audio.loop('flame', p.flameOn ? 1 : 0);
    if (inp.reload) this.reload();
    // revive (hold E)
    let best = null, bd = 2.8;
    for (const u of G.units) if (u.team === 'ally' && u.state === 'downed') { const d = Math.hypot(u.x - p.x, u.z - p.z); if (d < bd) { bd = d; best = u; } }
    G.nearDowned = best;
    if (best && inp.use) {
      if (p.reviveTarget !== best) { p.reviveTarget = best; p.reviveT = 0; }
      p.reviveT += dt;
      if (p.reviveT >= 1.6) { best.state = 'alive'; best.hp = 60; best.downT = 0; G.stats.revives++; G.audio.revive(); G.msg('Ally revived!', 'good'); p.reviveTarget = null; p.reviveT = 0; }
    } else { p.reviveTarget = null; p.reviveT = 0; }
    // restock
    for (const r of W.restocks) {
      if (r.cd > 0) continue;
      if (Math.hypot(r.x - p.x, r.z - p.z) < 4.2) {
        const need = p.ammo.some((am, i) => am.res < WEAPONS[i].maxRes * 0.8 || am.mag < WEAPONS[i].mag) || p.hp < 90;
        if (!need) continue;
        p.ammo.forEach((am, i) => { am.res = WEAPONS[i].maxRes; am.mag = WEAPONS[i].mag; }); p.hp = 100; r.cd = 20; G.stats.restocks++;
        G.audio.pickup(); G.msg('Restocked: ammo, fuel & health', 'good');
      }
    }
  }
  muzzlePos() { const G = this.G, c = G.camera; return _o.set(0.22, -0.18, -0.9).applyQuaternion(c.quaternion).add(c.position); }
  rifle() {
    const G = this.G, p = G.player, a = p.ammo[0]; a.mag--;
    const spread = p.moving ? 0.022 : 0.008, dir = aimDir(p).clone();
    dir.x += rand(-spread, spread); dir.y += rand(-spread, spread); dir.z += rand(-spread, spread); dir.normalize();
    const o = G.camera.position.clone(), r = G.combat.hitscan(o, dir, 170, 'ally'), m = this.muzzlePos().clone();
    G.fx.tracer(m, r.point, [1, 0.9, 0.55], 0.05); G.fx.muzzle(m, dir); G.audio.rifle(); p.recoil = Math.min(1, p.recoil + 0.35);
    p.pitch += 0.006; p.yaw += rand(-0.002, 0.002); G.stats.shots++;
    if (r.type === 'unit') { const head = r.point.y > 1.5; G.combat.damageUnit(r.u, head ? 80 : 34, 'player'); G.fx.blood(r.point); G.hud.hitmark(head); G.audio.hitmark(); }
    else if (r.type === 'barrel') G.combat.damageBarrel(r.barrel, 13, 'player');
    else if (r.type === 'building') { G.fx.hit(r.point, undefined, 5); G.fx.bulletHole(r.point, faceNormal(r.b, r.point)); G.fx.dust(r.point.x, r.point.y, r.point.z, 0.25); damageBuilding(G, r.b, 0.6, 0, 'player'); }
    else if (r.type === 'ground') G.fx.hit(r.point, undefined, 4);
    G.muzzleT = 0.05;
  }
  launcher() {
    const G = this.G, p = G.player, a = p.ammo[2]; a.mag--;
    const dir = aimDir(p).clone(), m = this.muzzlePos().clone();
    G.combat.launch('nade', m, dir.multiplyScalar(40).add(new THREE.Vector3(0, 2.5, 0)), 'player');
    G.fx.muzzle(m, dir.normalize(), true); G.audio.launcher(); G.muzzleT = 0.07; p.recoil = 1; p.pitch += 0.03; G.fx.addShake(0.15); G.stats.nades++;
  }
  flame(dt) {
    const G = this.G, p = G.player, a = p.ammo[1], W = G.world, R = WEAPONS[1].range;
    a.mag = Math.max(0, a.mag - dt * 11); p.flameOn = true; G.stats.flameTime += dt;
    const dir = aimDir(p).clone(), m = this.muzzlePos().clone();
    G.fx.flame(m, dir, R); p.recoil = 0.15 + Math.random() * 0.1;
    this.flameTick = (this.flameTick || 0) + dt; if (this.flameTick < 0.1) return; const tick = this.flameTick; this.flameTick = 0;
    const o = G.camera.position;
    for (const u of G.units) {
      if (u.team === 'ally' || u.state !== 'alive') continue;
      const dx = u.x - o.x, dz = u.z - o.z, dy = 1.1 - o.y, d = Math.hypot(dx, dy, dz); if (d > R) continue;
      const cos = (dx * dir.x + dy * dir.y + dz * dir.z) / d; if (cos < 0.9) continue;
      if (!W.los(o.x, o.y, o.z, u.x, 1.1, u.z)) continue;
      G.combat.damageUnit(u, 55 * tick, 'player', true); u.burnT = 3; u.burnSrc = 'fireP';
    }
    // buildings: several rays in the cone
    const hitB = new Set();
    for (let k = 0; k < 5; k++) {
      const d2 = dir.clone(); if (k) { d2.x += rand(-0.15, 0.15); d2.y += rand(-0.12, 0.12); d2.z += rand(-0.15, 0.15); d2.normalize(); }
      const h = W.raycast(o.x, o.y, o.z, o.x + d2.x * R, o.y + d2.y * R, o.z + d2.z * R);
      if (h && !hitB.has(h.b)) { hitB.add(h.b); damageBuilding(G, h.b, 3 * tick * 10 / 5, 70 * tick, 'player'); }
    }
    for (const b of W.barrels) if (b.alive && Math.hypot(b.x - o.x, b.z - o.z) < R * 0.8) { const dx = b.x - o.x, dz = b.z - o.z, d = Math.hypot(dx, dz); if ((dx * dir.x + dz * dir.z) / d > 0.9) G.combat.damageBarrel(b, 25 * tick * 10 / 2, 'player'); }
  }
}
