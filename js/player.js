// The player soldier: movement, weapons (rifle / flamethrower / grenade launcher), revive, restock.
import * as THREE from 'three';
import { rand, clamp } from './util.js';
import { damageBuilding } from './fire.js';

export const WEAPONS = [
  { id: 'rifle', name: 'ASSAULT RIFLE', mag: 30, res: 210, maxRes: 210, rof: 0.09, reload: 1.8 },
  { id: 'flame', name: 'FLAMETHROWER', mag: 100, res: 200, maxRes: 300, rof: 0.1, reload: 2.4, range: 14 },
  { id: 'gl', name: 'GRENADE LAUNCHER', mag: 6, res: 24, maxRes: 30, rof: 0.6, reload: 2.4 },
];

export function makePlayer(id = 'local', slot = 0) {
  return {
    id, slot, name: 'P' + (slot + 1), mode: 'play', jet: null,
    x: 0, z: 150, y: 0, vy: 0, eye: 1.7, yaw: 0, pitch: 0, hp: 100, maxHp: 100, alive: true, downed: false, bleedT: 0, giveUpT: 0, hidden: false,
    allyReviveT: 0, reviver: null, reviverT: 0, revivedByName: null,
    weapon: 0, ammo: WEAPONS.map(w => ({ mag: w.mag, res: w.res })), reloadT: 0, fireT: 0, moving: false, lastHit: -99, hitDir: 0,
    reviveT: 0, reviveTarget: null, recoil: 0, bob: 0, grounded: true, strikeCd: 10, heliCd: 20, flameOn: false, ads: false, adsK: 0,
  };
}

const _d = new THREE.Vector3(), _d2 = new THREE.Vector3(), _o = new THREE.Vector3();
export const adsApproach = (k, t, dt) => t > k ? Math.min(t, k + dt * 7) : Math.max(t, k - dt * 9); // ~0.14 s in, 0.11 s out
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
  switchWeapon(i) {
    const G = this.G, p = G.player; if (i < 0 || i > 2) return;
    if (G.coop?.isClient) { G.coop.clientSwitchWeapon(i); return; }
    if (i === p.weapon) return; p.weapon = i; p.reloadT = 0; p.fireT = 0.25; G.hud.weaponChanged();
  }
  reload(p = this.G.player, isLocal = p === this.G.player) {
    const G = this.G; if (isLocal && G.coop?.isClient) { G.coop.clientReload(); return; }
    const w = WEAPONS[p.weapon], a = p.ammo[p.weapon];
    if (p.reloadT > 0 || a.mag >= w.mag || a.res <= 0) return; p.reloadT = w.reload; if (isLocal) G.audio.reload();
  }
  update(dt, inp) { this.updatePlayer(this.G.player, dt, inp, true); }
  // Simulate one player on foot. isLocal = this tab's own player (camera, HUD, sounds); remote co-op players
  // are simulated by the host from their sent inputs (yaw/pitch arrive pre-applied).
  updatePlayer(p, dt, inp, isLocal = true) {
    const G = this.G, W = G.world;
    const tell = (text, kind) => { if (isLocal) G.msg(text, kind); else G.coop?.sendFxTo(p.id, { k: 'msg', text, kind }); };
    if (!p.alive) { p.flameOn = false; p.moving = false; p.ads = false; p.adsK = 0; return; }
    // look
    if (isLocal) { p.yaw -= inp.lookX; p.pitch = clamp(p.pitch - inp.lookY, -1.45, 1.45); }
    // aim down sights (local: RMB / touch AIM; remote co-op players: their alt button while on foot)
    p.ads = !!(isLocal ? inp.ads : inp.alt) && p.alive; p.adsK = adsApproach(p.adsK || 0, p.ads ? 1 : 0, dt);
    // move (ADS: no sprint, ~55% speed)
    const sprint = inp.sprint && inp.moveY > 0 && !inp.fire && !p.ads, sp = (sprint ? 10 : 6.5) * (1 - 0.45 * p.adsK);
    const f = inp.moveY || 0, s = inp.moveX || 0, sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
    let vx = (-sy * f + cy * s), vz = (-cy * f - sy * s); const l = Math.hypot(vx, vz); if (l > 1) { vx /= l; vz /= l; }
    p.moving = l > 0.1;
    [p.x, p.z] = W.pushOut(p.x + vx * sp * dt, p.z + vz * sp * dt, 0.45, p.y + 0.5);
    if (inp.jump && p.grounded) { p.vy = 7; p.grounded = false; }
    p.vy -= 20 * dt; p.y += p.vy * dt; if (p.y <= 0) { p.y = 0; p.vy = 0; p.grounded = true; }
    p.bob += dt * (p.moving ? (sprint ? 13 : 9) : 0);
    if (isLocal && p.moving && p.grounded) { p.stepT = (p.stepT || 0) - dt; if (p.stepT <= 0) { p.stepT = sprint ? 0.31 : 0.44; G.audio.play('step', 0.22); } }
    p.recoil = Math.max(0, p.recoil - dt * 8);
    // regen (unlocks from the squad's progression apply to every player)
    const mh = p.maxHp = G.mods?.maxHp || p.maxHp || 100;
    if (G.t - p.lastHit > 5 && p.hp < mh) p.hp = Math.min(mh, p.hp + dt * (G.mods?.medic ? 16 : 9));
    // medkits
    if (W.medkits) for (const k of W.medkits) {
      if (!k.alive || p.hp >= mh || Math.hypot(k.x - p.x, k.z - p.z) > 1.9) continue;
      p.hp = Math.min(mh, p.hp + (G.mods?.medic ? mh : 50)); W.takeMedkit(k); G.stats.medkits = (G.stats.medkits || 0) + 1;
      if (isLocal) G.audio.play('pickup', 0.6) || G.audio.pickup(); tell('Medkit +' + (G.mods?.medic ? 'FULL' : '50') + ' HP', 'good'); break;
    }
    // weapons
    if (!isLocal && inp.reload) this.reload(p, false);
    const w = WEAPONS[p.weapon], a = p.ammo[p.weapon];
    if (p.reloadT > 0) { p.reloadT -= dt; if (p.reloadT <= 0) { const need = w.mag - a.mag, take = Math.min(need, a.res); a.mag += take; a.res -= take; } }
    p.fireT -= dt;
    p.flameOn = false;
    if (inp.fire && p.reloadT <= 0 && !p.reviveTarget) {
      if (a.mag <= 0) { if (p.fireT <= 0) { if (isLocal) G.audio.empty(); p.fireT = 0.3; this.reload(p, isLocal); } }
      else if (w.id === 'flame') { this.flame(dt, p, isLocal); }
      else if (p.fireT <= 0) { p.fireT = w.rof; if (w.id === 'rifle') this.rifle(p, isLocal); else this.launcher(p, isLocal); }
    }
    if (isLocal) G.audio.loop('flame', p.flameOn ? 1 : 0);
    if (isLocal && inp.reload) this.reload();
    // revive (hold E): downed AI allies and downed co-op teammates
    let best = null, bd = 2.8;
    if (G.coop?.active) for (const o of Object.values(G.players)) if (o !== p && o.downed) { const d = Math.hypot(o.x - p.x, o.z - p.z); if (d < bd) { bd = d; best = o; } }
    for (const u of G.units) if (u.team === 'ally' && u.state === 'downed') { const d = Math.hypot(u.x - p.x, u.z - p.z); if (d < bd) { bd = d; best = u; } }
    if (isLocal) { G.nearDowned = best; G.nearDownedReviving = !!(best && inp.use); }
    if (best && inp.use) {
      if (p.reviveTarget !== best) { p.reviveTarget = best; p.reviveT = 0; }
      p.reviveT += dt;
      if (p.reviveT >= 1.6) {
        G.prog?.add(15, 'revive');
        if (best.eye !== undefined) G.coop.reviveFriend(best, p.name || 'A teammate', false);
        else { best.state = 'alive'; best.hp = 60; best.downT = 0; G.stats.revives++; if (isLocal) G.audio.revive(); tell('Ally revived!', 'good'); }
        p.reviveTarget = null; p.reviveT = 0;
      }
    } else { p.reviveTarget = null; p.reviveT = 0; }
    // restock
    for (const r of W.restocks) {
      if (r.cd > 0) continue;
      if (Math.hypot(r.x - p.x, r.z - p.z) < 4.2) {
        const need = p.ammo.some((am, i) => am.res < WEAPONS[i].maxRes * 0.8 || am.mag < WEAPONS[i].mag) || p.hp < mh - 10;
        if (!need) continue;
        p.ammo.forEach((am, i) => { am.res = WEAPONS[i].maxRes; am.mag = WEAPONS[i].mag; }); p.hp = mh; r.cd = 20; G.stats.restocks++;
        if (isLocal) G.audio.pickup(); tell('Restocked: ammo, fuel & health', 'good');
      }
    }
  }
  // muzzle: local player = from the view model; any other player = from their body
  muzzlePos(p) {
    const G = this.G;
    if (!p || p === G.player) { const c = G.camera; return _o.set(0.22, -0.18, -0.9).applyQuaternion(c.quaternion).add(c.position); }
    const d = aimDir(p, _d2); return _o.set(p.x + Math.cos(p.yaw) * 0.2, p.y + p.eye - 0.15, p.z - Math.sin(p.yaw) * 0.2).addScaledVector(d, 0.6);
  }
  eyePos(p, isLocal) { return isLocal ? this.G.camera.position.clone() : new THREE.Vector3(p.x, p.y + p.eye, p.z); }
  hitmark(p, isLocal, head) { const G = this.G; if (isLocal) { G.hud.hitmark(head); G.audio.hitmark(); } else G.coop?.sendFxTo(p.id, { k: 'hitmark', head: !!head }); }
  rifle(p = this.G.player, isLocal = true) {
    const G = this.G, a = p.ammo[0]; a.mag--;
    const ak = p.adsK || 0, steady = G.mods?.adsZoom > 2 ? 0.22 : 0.3; // ADS: much tighter spread (Marksman optics tighter still)
    const spread = (p.moving ? 0.022 : 0.008) * (1 - (1 - steady) * ak), dir = aimDir(p).clone();
    dir.x += rand(-spread, spread); dir.y += rand(-spread, spread); dir.z += rand(-spread, spread); dir.normalize();
    const o = this.eyePos(p, isLocal), r = G.combat.hitscan(o, dir, 170, 'ally'), m = this.muzzlePos(isLocal ? null : p).clone();
    G.fx.tracer(m, r.point, [1, 0.9, 0.55], 0.05); G.fx.muzzle(m, dir); p.recoil = Math.min(1, p.recoil + 0.35 * (1 - 0.55 * ak));
    if (isLocal) { G.audio.rifle(); p.pitch += 0.006 * (1 - 0.6 * ak); p.yaw += rand(-0.002, 0.002) * (1 - 0.6 * ak); G.muzzleT = 0.05; } else G.audio.distantShot(G.camera.position.distanceTo(m));
    G.coop?.emitFx({ k: 'muzzle', x: +m.x.toFixed(2), y: +m.y.toFixed(2), z: +m.z.toFixed(2), dx: +dir.x.toFixed(3), dy: +dir.y.toFixed(3), dz: +dir.z.toFixed(3), big: false, by: p.id });
    G.coop?.emitFx({ k: 'tracer', ax: +m.x.toFixed(2), ay: +m.y.toFixed(2), az: +m.z.toFixed(2), bx: +r.point.x.toFixed(2), by: +r.point.y.toFixed(2), bz: +r.point.z.toFixed(2), col: [1, 0.9, 0.55], dur: 0.05 });
    G.stats.shots++; G.noise = { x: p.x, z: p.z, t: G.t };
    if (r.type === 'unit') { const head = r.point.y - (r.u.y || 0) > 1.5 * (r.u.kind === 'heavy' ? 1.14 : 1); G.lastHead = head; G.combat.damageUnit(r.u, (head ? 80 : 34) * (G.mods?.rifleDmg || 1), 'player'); G.lastHead = false; G.fx.blood(r.point); G.coop?.emitFx({ k: 'blood', x: r.point.x, y: r.point.y, z: r.point.z }); this.hitmark(p, isLocal, head); }
    else if (r.type === 'barrel') G.combat.damageBarrel(r.barrel, 13, 'player');
    else if (r.type === 'tank') { G.tanks.damage(r.tank, 34, 'rifle'); G.fx.hit(r.point, undefined, 8); this.hitmark(p, isLocal, false); }
    else if (r.type === 'building') { G.fx.hit(r.point, undefined, 5); G.fx.bulletHole(r.point, faceNormal(r.b, r.point)); G.fx.dust(r.point.x, r.point.y, r.point.z, 0.25); damageBuilding(G, r.b, 0.6, 0, 'player'); G.coop?.emitFx({ k: 'hit', x: r.point.x, y: r.point.y, z: r.point.z, n: 5 }); }
    else if (r.type === 'ground') G.fx.hit(r.point, undefined, 4);
  }
  launcher(p = this.G.player, isLocal = true) {
    const G = this.G, a = p.ammo[2]; a.mag--;
    const dir = aimDir(p).clone(), m = this.muzzlePos(isLocal ? null : p).clone();
    G.combat.launch('nade', m, dir.clone().multiplyScalar(40).add(new THREE.Vector3(0, 2.5, 0)), 'player');
    G.noise = { x: p.x, z: p.z, t: G.t };
    G.fx.muzzle(m, dir, true); p.recoil = 1; G.stats.nades++;
    G.coop?.emitFx({ k: 'muzzle', x: m.x, y: m.y, z: m.z, dx: dir.x, dy: dir.y, dz: dir.z, big: true, by: p.id });
    if (isLocal) { G.audio.launcher(); G.muzzleT = 0.07; p.pitch += 0.03; G.fx.addShake(0.15); }
  }
  flame(dt, p = this.G.player, isLocal = true) {
    const G = this.G, a = p.ammo[1], W = G.world, ak = p.adsK || 0, R = WEAPONS[1].range * (1 + 0.1 * ak), cone = 0.9 + 0.05 * ak, jit = 1 - 0.5 * ak; // ADS tightens the cone
    a.mag = Math.max(0, a.mag - dt * 11); p.flameOn = true; G.stats.flameTime += dt; G.noise = { x: p.x, z: p.z, t: G.t };
    const dir = aimDir(p).clone(), m = this.muzzlePos(isLocal ? null : p).clone();
    G.fx.flame(m, dir, R); p.recoil = 0.15 + Math.random() * 0.1;
    p.flameTick = (p.flameTick || 0) + dt; if (p.flameTick < 0.1) return; const tick = p.flameTick; p.flameTick = 0;
    G.coop?.emitFx({ k: 'flame', x: m.x, y: m.y, z: m.z, dx: dir.x, dy: dir.y, dz: dir.z, r: R, by: p.id });
    const o = this.eyePos(p, isLocal);
    for (const u of G.units) {
      if (u.team === 'ally' || u.state !== 'alive') continue;
      const dx = u.x - o.x, dz = u.z - o.z, dy = (u.y || 0) + 1.1 - o.y, d = Math.hypot(dx, dy, dz); if (d > R) continue;
      const cos = (dx * dir.x + dy * dir.y + dz * dir.z) / d; if (cos < cone) continue;
      if (!W.los(o.x, o.y, o.z, u.x, (u.y || 0) + 1.1, u.z)) continue;
      G.combat.damageUnit(u, 55 * tick, 'player', true); u.burnT = 3; u.burnSrc = 'fireP';
    }
    // buildings: several rays in the cone
    const hitB = new Set();
    for (let k = 0; k < 5; k++) {
      const d2 = dir.clone(); if (k) { d2.x += rand(-0.15, 0.15) * jit; d2.y += rand(-0.12, 0.12) * jit; d2.z += rand(-0.15, 0.15) * jit; d2.normalize(); }
      const h = W.raycast(o.x, o.y, o.z, o.x + d2.x * R, o.y + d2.y * R, o.z + d2.z * R);
      if (h && !hitB.has(h.b)) { hitB.add(h.b); damageBuilding(G, h.b, 3 * tick * 10 / 5, 70 * tick, 'player'); }
    }
    for (const b of W.barrels) if (b.alive && Math.hypot(b.x - o.x, b.z - o.z) < R * 0.8) { const dx = b.x - o.x, dz = b.z - o.z, d = Math.hypot(dx, dz); if ((dx * dir.x + dz * dir.z) / d > 0.9) G.combat.damageBarrel(b, 25 * tick * 10 / 2, 'player'); }
  }
}
