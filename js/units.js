// Soldier AI (allied + enemy armies) and instanced soldier rendering.
// Each soldier is plain data (see makeUnit) so a future co-op host can serialize G.units.
import * as THREE from 'three';
import { rand, clamp } from './util.js';
import { CP_DEFS, KEEP_POS, KEEP_FRONT, KEEP_HOME, GATE_ID } from './world.js';
import { DISTRICTS } from './campaign.js';
const DISTRICT_HOLD = G => DISTRICTS[G.campaign.district].cps.map(i => G.world.cps[i]);

export const CAPS = { ally: 36, enemy: 44 };
// enemy kinds: rifle (base), elite (tougher, accurate, flanks), heavy (LMG, slow, very tough)
export const KINDS = { rifle: { hp: 100, speed: 1, acc: 1, burst: [3, 6], gap: [0.8, 1.7], dmg: 1, scale: 1 }, elite: { hp: 170, speed: 1.15, acc: 1.45, burst: [3, 5], gap: [0.5, 1.0], dmg: 1.2, scale: 1.04 }, heavy: { hp: 300, speed: 0.72, acc: 1.1, burst: [8, 14], gap: [1.2, 2.0], dmg: 0.9, scale: 1.14 } };
let NEXT_ID = 1;

export function makeUnit(team, x, z, role = 'assault', home = -1, squad = 0, kind = 'rifle') {
  return {
    id: NEXT_ID++, team, x, z, y: 0, yaw: team === 'ally' ? 0 : Math.PI, hp: KINDS[kind].hp, maxHp: KINDS[kind].hp, kind, shotT: 9, state: 'alive', role, home, squad,
    path: [], goal: null, objT: rand(0, 1), scanT: rand(0, 0.3), target: null, fireT: rand(0.5, 1.5), burst: 0,
    walk: rand(0, 6), moving: false, downT: 0, deadT: 0, burnT: 0, nadeT: rand(4, 12), grenadier: team === 'enemy' && Math.random() < 0.18,
    stuck: 0, lx: x, lz: z, spd: 0, tilt: 0, flash: 0, hitT: 0, holdOff: [rand(-5, 5), rand(-5, 5)],
  };
}

// ---------------- rendering (instanced: ~10 draw calls for 80 soldiers)
const PARTS = {
  torso: { g: () => new THREE.BoxGeometry(0.62, 0.72, 0.36), at: [0, 1.15, 0] },
  pack: { g: () => new THREE.BoxGeometry(0.46, 0.5, 0.22), at: [0, 1.18, 0.27] },
  head: { g: () => new THREE.SphereGeometry(0.19, 8, 6), at: [0, 1.66, 0] },
  helmet: { g: () => new THREE.SphereGeometry(0.235, 8, 5, 0, Math.PI * 2, 0, Math.PI / 2), at: [0, 1.7, 0] },
  legL: { g: () => new THREE.BoxGeometry(0.21, 0.8, 0.24).translate(0, -0.4, 0), at: [-0.16, 0.8, 0], leg: 1 },
  legR: { g: () => new THREE.BoxGeometry(0.21, 0.8, 0.24).translate(0, -0.4, 0), at: [0.16, 0.8, 0], leg: -1 },
  gun: { g: () => new THREE.BoxGeometry(0.09, 0.12, 0.95), at: [0.18, 1.25, -0.42] },
  arms: { g: () => new THREE.BoxGeometry(0.75, 0.16, 0.5), at: [0.05, 1.28, -0.2] },
};
const TEAM_COL = {
  ally: { torso: 0x3e5878, pack: 0x4a4a32, head: 0xd2a58a, helmet: 0x2d3e2a, legL: 0x34404f, legR: 0x34404f, gun: 0x1d1d1d, arms: 0x3e5878 },
  friend: { torso: 0x3e5878, pack: 0x4a4a32, head: 0xd2a58a, helmet: 0x2d3e2a, legL: 0x34404f, legR: 0x34404f, gun: 0x1d1d1d, arms: 0x3e5878 }, // co-op teammates: torso/arms/helmet tinted by slot colour
  enemy: { torso: 0x6e2a24, pack: 0x3a2a20, head: 0xc89a80, helmet: 0x1c1c1c, legL: 0x2b2b2b, legR: 0x2b2b2b, gun: 0x1d1d1d, arms: 0x6e2a24 },
};
const BURNT = new THREE.Color(0.15, 0.08, 0.04), WHITE = new THREE.Color(1, 1, 1);
export class SoldierRenderer {
  constructor(scene, max = 72) {
    this.max = max; this.sets = {};
    const geos = {}; for (const k in PARTS) geos[k] = PARTS[k].g();
    for (const team of ['ally', 'enemy', 'friend']) {
      const set = {};
      for (const k in PARTS) {
        const m = new THREE.InstancedMesh(geos[k], new THREE.MeshLambertMaterial({ color: 0xffffff }), team === 'friend' ? 8 : max);
        m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); m.castShadow = k === 'torso' || k === 'legL' || k === 'legR'; m.frustumCulled = false; m.count = 0;
        for (let i = 0; i < m.count + (team === 'friend' ? 8 : max); i++) m.setColorAt(i, new THREE.Color(TEAM_COL[team][k]));
        scene.add(m); set[k] = m;
      }
      this.sets[team] = set;
    }
    // floating markers: allies (blue diamonds), downed (pulsing red/white)
    this.mark = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.13), new THREE.MeshBasicMaterial({ color: 0xffffff }), max + 8); this.mark.frustumCulled = false; this.mark.count = 0; scene.add(this.mark);
    for (let i = 0; i < max + 8; i++) this.mark.setColorAt(i, new THREE.Color(0x5aa8ff)); this.markCol = new THREE.Color(); this.markMax = max + 8;
    this.down = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 0.28, 0.12), new THREE.MeshBasicMaterial({ color: 0xff3344 }), max * 2); this.down.frustumCulled = false; this.down.count = 0; scene.add(this.down);
    this.M = new THREE.Matrix4(); this.L = new THREE.Matrix4(); this.P = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(0, 0, 0, 'YXZ'); this.v = new THREE.Vector3(); this.s = new THREE.Vector3(1, 1, 1); this.c = new THREE.Color();
  }
  update(units, t) {
    const cnt = { ally: 0, enemy: 0, friend: 0 }; let mk = 0, dn = 0;
    // per-instance marker colour: blue diamonds for AI allies, slot colour (bigger) for co-op teammates
    const mark = (u) => { if (mk >= this.markMax) return; const fr = u.team === 'friend'; this.v.set(u.x, (fr ? 2.7 : 2.45) + Math.sin(t * 3 + u.id) * 0.06, u.z); this.q.setFromEuler(this.e.set(0, t * 2, 0)); const sc = fr ? 1.9 : 1; this.M.compose(this.v, this.q, this.s.set(sc, sc, sc)); this.mark.setMatrixAt(mk, this.M); this.mark.setColorAt(mk, this.markCol.setHex(fr ? (u.markColor || 0x7dffb0) : 0x5aa8ff)); mk++; this.s.set(1, 1, 1); };
    for (const u of units) {
      if (this.heroes && this.heroes.has(u)) {
        if (u.team === 'ally' && u.state === 'alive') mark(u);
        if (u.state === 'downed' && dn < this.max * 2 - 1) { const s = 1 + Math.sin(t * 6) * 0.15; this.s.set(s, s, s); this.q.setFromEuler(this.e.set(0, t * 1.5, 0)); this.v.set(u.x, 1.6, u.z); this.M.compose(this.v, this.q, this.s); this.down.setMatrixAt(dn++, this.M); this.q.setFromEuler(this.e.set(0, t * 1.5, Math.PI / 2)); this.M.compose(this.v, this.q, this.s); this.down.setMatrixAt(dn++, this.M); this.s.set(1, 1, 1); }
        continue;
      }
      const set = this.sets[u.team], i = cnt[u.team]; if (!set || i >= set.torso.instanceMatrix.count) continue; cnt[u.team]++;
      const ks = KINDS[u.kind || 'rifle'].scale; this.s.set(ks, ks, ks);
      let lay = 0, sink = 0;
      if (u.state === 'downed') lay = 1; else if (u.state === 'dead') { lay = clamp(u.deadT * 2.5, 0, 1); sink = clamp((u.deadT - 4) * 0.6, 0, 1.2); }
      this.e.set(-lay * Math.PI / 2 * 0.98, u.yaw, 0); this.q.setFromEuler(this.e);
      this.v.set(u.x, u.y + lay * 0.25 - sink, u.z); this.M.compose(this.v, this.q, this.s);
      const sw = u.moving && u.state === 'alive' ? Math.sin(u.walk) * 0.6 : 0;
      const burning = u.burnT > 0, hit = u.hitT > 0;
      for (const k in PARTS) {
        const p = PARTS[k];
        this.L.makeTranslation(p.at[0], p.at[1] + (u.state === 'alive' && !p.leg ? Math.abs(sw) * 0.05 : 0), p.at[2]);
        if (p.leg) this.L.multiply(this.P.makeRotationX(sw * p.leg));
        this.P.multiplyMatrices(this.M, this.L); set[k].setMatrixAt(i, this.P);
        this.c.setHex(TEAM_COL[u.team][k]); if (u.kind === 'elite' && (k === 'torso' || k === 'arms')) this.c.setHex(0x2a2a30); if (u.kind === 'heavy' && (k === 'torso' || k === 'helmet' || k === 'arms')) this.c.setHex(0x4a4a40); if (u.team === 'friend' && u.markColor && (k === 'torso' || k === 'arms' || k === 'helmet')) this.c.setHex(u.markColor).multiplyScalar(k === 'helmet' ? 0.55 : 0.8); if (burning) this.c.lerp(BURNT, 0.6); if (hit) this.c.lerp(WHITE, 0.6); set[k].setColorAt(i, this.c);
      }
      this.s.set(1, 1, 1);
      if ((u.team === 'ally' || u.team === 'friend') && u.state === 'alive') mark(u);
      if (u.state === 'downed' && dn < this.max * 2 - 1) {
        const s = 1 + Math.sin(t * 6) * 0.15; this.s.set(s, s, s);
        this.q.setFromEuler(this.e.set(0, t * 1.5, 0)); this.v.set(u.x, 1.6, u.z); this.M.compose(this.v, this.q, this.s); this.down.setMatrixAt(dn++, this.M);
        this.q.setFromEuler(this.e.set(0, t * 1.5, Math.PI / 2)); this.M.compose(this.v, this.q, this.s); this.down.setMatrixAt(dn++, this.M); this.s.set(1, 1, 1);
      }
    }
    for (const team of ['ally', 'enemy', 'friend']) for (const k in PARTS) { const m = this.sets[team][k]; m.count = cnt[team]; m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    this.mark.count = mk; this.mark.instanceMatrix.needsUpdate = true; if (this.mark.instanceColor) this.mark.instanceColor.needsUpdate = true; this.down.count = dn; this.down.instanceMatrix.needsUpdate = true;
    // reset colors of re-used instance slots lazily
  }
}

// ---------------- AI
export class Army {
  constructor(G) { this.G = G; this.spawnT = { ally: 2, enemy: 4 }; this.counterT = 40; this.mortarT = 55; this.bins = new Map(); }
  // difficulty ramps with how much of the city the allies hold
  pressure() { const W = this.G.world; const held = W.cps.filter(c => c.owner === 'ally').length - 1; return clamp(held / (W.cps.length - 2), 0, 1); }
  pickKind() { const p = this.pressure(), r = Math.random(); return r < 0.08 + p * 0.14 ? 'heavy' : r < 0.3 + p * 0.25 ? 'elite' : 'rifle'; }
  alive(team) { let n = 0; for (const u of this.G.units) if (u.team === team && u.state !== 'dead') n++; return n; }
  spawnPoint(team) {
    const { world } = this.G;
    if (team === 'ally') {
      const own = world.cps.filter(c => c.owner === 'ally' && c.enemies === 0).sort((a, b) => a.z - b.z);
      return own[0] || world.cps.find(c => c.owner === 'ally') || world.cps[0];
    }
    const own = world.cps.filter(c => c.owner === 'enemy' && c.id !== 0);
    const quiet = own.filter(c => c.allies === 0);
    if (quiet.length && Math.random() < 0.7) return quiet[(Math.random() * quiet.length) | 0];
    if (!world.keep.collapsed) return { x: KEEP_POS.x, z: KEEP_FRONT, id: -1, keep: true };
    return own[0] || null;
  }
  spawn(team, n) {
    const G = this.G;
    for (let k = 0; k < n; k++) {
      if (this.alive(team) >= CAPS[team]) return;
      const sp = this.spawnPoint(team); if (!sp) return;
      let role = 'assault', home = -1;
      if (team === 'enemy' && sp.id > 0) { const g = G.units.filter(u => u.team === 'enemy' && u.home === sp.id && u.state !== 'dead').length; if (g < 6) { role = 'garrison'; home = sp.id; } }
      if (team === 'enemy' && sp.keep && Math.random() < 0.5) { role = 'garrison'; home = KEEP_HOME; }
      const u = makeUnit(team, sp.x + rand(-5, 5), sp.z + rand(-5, 5), role, home, (G.squadRR = (G.squadRR || 0) + 1) % 3, team === 'enemy' ? this.pickKind() : 'rifle');
      [u.x, u.z] = G.world.pushOut(u.x, u.z, 0.5);
      G.units.push(u);
    }
  }
  initial() {
    const G = this.G, W = G.world;
    const cz = CP_DEFS[0].z - 6;
    for (let i = 0; i < 18; i++) { const u = makeUnit('ally', rand(-16, 16), cz + rand(-5, 8), 'assault', -1, i % 3); [u.x, u.z] = W.pushOut(u.x, u.z, 0.5); G.units.push(u); }
    for (const cp of W.cps) if (cp.owner === 'enemy') for (let i = 0; i < 4; i++) { const u = makeUnit('enemy', cp.x + rand(-7, 7), cp.z + rand(-7, 7), 'garrison', cp.id, 0, i === 0 && cp.id > 3 ? 'elite' : i === 1 && cp.gate ? 'heavy' : 'rifle'); [u.x, u.z] = W.pushOut(u.x, u.z, 0.5); G.units.push(u); }
    for (let i = 0; i < 6; i++) G.units.push(makeUnit('enemy', rand(-14, 14), KEEP_FRONT + rand(-3, 3), 'garrison', KEEP_HOME, 0, i < 2 ? 'heavy' : 'elite'));
  }
  objective(u) {
    const G = this.G, W = G.world, cps = W.cps;
    if (u.team === 'ally') {
      const ord = G.squadOrders[u.squad];
      if (ord) return { x: ord.x + u.holdOff[0], z: ord.z + u.holdOff[1] };
      const front = cps.filter(c => c.owner === 'ally').sort((a, b) => a.z - b.z)[0] || cps[0];
      const threatened = cps.filter(c => c.owner === 'ally' && c.enemies > 0 && Math.hypot(c.x - u.x, c.z - u.z) < 80)[0];
      if (threatened && u.squad === 2) return { x: threatened.x + u.holdOff[0], z: threatened.z + u.holdOff[1] };
      let tgt = cps.filter(c => c.owner !== 'ally' && !G.campaign?.locked(c.id)); // campaign: only push into the current district
      if (!tgt.length && G.campaign?.enabled && G.campaign.district < 3 && G.campaign.secureT > 0) tgt = DISTRICT_HOLD(G); // holding: defend the district
      tgt = tgt.sort((a, b) => Math.hypot(a.x - front.x, a.z - front.z) - Math.hypot(b.x - front.x, b.z - front.z));
      const pick = tgt[Math.min(u.squad === 1 ? 1 : 0, tgt.length - 1)];
      if (pick) return { x: pick.x + u.holdOff[0], z: pick.z + u.holdOff[1] };
      return { x: 0 + u.holdOff[0] * 3, z: KEEP_FRONT + 8 + u.holdOff[1] };
    }
    // enemy
    if (u.role === 'garrison') {
      if (u.home === KEEP_HOME) return { x: u.holdOff[0] * 3, z: KEEP_FRONT + u.holdOff[1] * 0.6 };
      const h = cps[u.home];
      // garrisons investigate gunfire close to their post, then return
      const n = G.noise; if (h && n && G.t - n.t < 4 && Math.hypot(n.x - h.x, n.z - h.z) < 45 && Math.random() < 0.5) return { x: n.x + u.holdOff[0], z: n.z + u.holdOff[1] };
      if (h) return { x: h.x + u.holdOff[0] * 1.3, z: h.z + u.holdOff[1] * 1.3 };
    }
    // hunters: assault troops converge on the nearest player (and on gunfire) aggressively
    let p = null, pd = 90; for (const q of G.allPlayers()) { if (!G.onFoot(q)) continue; const d = Math.hypot(q.x - u.x, q.z - u.z); if (d < pd) { pd = d; p = q; } }
    if (p && Math.random() < 0.75) {
      if (u.kind === 'elite') { const a = Math.atan2(p.x - u.x, p.z - u.z) + (u.id % 2 ? 1 : -1) * 0.9; return { x: p.x - Math.sin(a) * 14, z: p.z - Math.cos(a) * 14 }; } // flank
      return { x: p.x + u.holdOff[0], z: p.z + u.holdOff[1] };
    }
    const n = G.noise; if (n && G.t - n.t < 6 && Math.hypot(n.x - u.x, n.z - u.z) < 120) return { x: n.x + u.holdOff[0], z: n.z + u.holdOff[1] };
    const own = cps.filter(c => c.owner !== 'enemy').sort((a, b) => Math.hypot(a.x - u.x, a.z - u.z) - Math.hypot(b.x - u.x, b.z - u.z));
    const t = own.find(c => c.id !== 0) || own[0];
    return t ? { x: t.x + u.holdOff[0], z: t.z + u.holdOff[1] } : { x: 0, z: 0 };
  }
  findTarget(u) {
    const G = this.G, W = G.world; const cands = [];
    for (const o of G.units) if (o.team !== u.team && o.state === 'alive') { const d = Math.hypot(o.x - u.x, o.z - u.z); if (d < 60) cands.push([o, d]); }
    if (u.team === 'enemy') for (const p of G.allPlayers()) { if (!G.onFoot(p)) continue; const d = Math.hypot(p.x - u.x, p.z - u.z); if (d < 70) cands.push([p, d * 0.55]); } // enemies prioritise players
    cands.sort((a, b) => a[1] - b[1]);
    for (let k = 0; k < Math.min(3, cands.length); k++) { const o = cands[k][0], oy = o.eye !== undefined ? o.eye - 0.2 : 1.3; if (W.los(u.x, 1.5, u.z, o.x, oy, o.z)) return o; }
    return null;
  }
  update(dt) {
    const G = this.G, W = G.world;
    // spawning
    for (const team of ['ally', 'enemy']) { this.spawnT[team] -= dt; if (this.spawnT[team] <= 0) { this.spawnT[team] = team === 'ally' ? 6 : 5.5 - this.pressure() * 2; this.spawn(team, team === 'ally' ? 3 : 4); } }
    this.counterT -= dt;
    if (this.counterT <= 0) {
      const pr = this.pressure(); this.counterT = 34 - pr * 12 + rand(0, 10); let n = 0;
      for (const u of G.units) if (u.team === 'enemy' && u.state === 'alive' && u.role === 'garrison' && u.home !== KEEP_HOME && n < 7 + pr * 6 && Math.random() < 0.5) { u.role = 'assault'; u.objT = 0; n++; }
      this.spawnT.enemy = 0.5; // immediate reinforcements
      if (n) { G.msg('Enemy counter-attack incoming!', 'warn'); G.coop?.emitFx({ k: 'msg', text: 'Enemy counter-attack incoming!', kind: 'warn' }); }
    }
    // enemy artillery barrages: on the player (60%) or on an allied checkpoint / squad, more often + heavier deeper in the campaign
    this.mortarT -= dt;
    if (this.mortarT <= 0 && !G.over && G.mode !== 'menu' && !G.noBarrage) {
      const pr = this.pressure(); this.mortarT = 48 - pr * 20 + rand(0, 12);
      const n = 3 + Math.round(pr * 3), pls = G.allPlayers().filter(q => G.onFoot(q)), p = pls[(Math.random() * pls.length) | 0];
      if (p && Math.random() < 0.6) G.combat.barrage(p, n, 'you');
      else {
        const cps = G.world.cps.filter(c => c.owner === 'ally' && c.id !== 0);
        const c = cps.length ? cps[(Math.random() * cps.length) | 0] : null;
        const sq = G.units.filter(u => u.team === 'ally' && u.state === 'alive');
        const tgt = c || sq[(Math.random() * sq.length) | 0]; if (tgt) G.combat.barrage(tgt, n, c ? c.name : 'your squad');
      }
    }
    // bins for separation
    this.bins.clear();
    for (const u of G.units) if (u.state === 'alive') { const k = ((u.x / 4) | 0) * 1000 + ((u.z / 4) | 0); let a = this.bins.get(k); if (!a) this.bins.set(k, a = []); a.push(u); }
    for (let i = G.units.length - 1; i >= 0; i--) {
      const u = G.units[i];
      if (u.hitT > 0) u.hitT -= dt;
      if (u.state === 'dead') { u.deadT += dt; if (u.deadT > 7) G.units.splice(i, 1); continue; }
      if (u.burnT > 0) { u.burnT -= dt; G.combat.damageUnit(u, 22 * dt, u.burnSrc || 'fire', true); if (Math.random() < dt * 25) G.fx.fire(u.x, 1 + Math.random(), u.z, 0.5, 2); if (u.state === 'dead') continue; }
      u.shotT += dt;
      if (u.state === 'downed') { u.downT -= dt; if (u.downT <= 0) { u.state = 'dead'; u.deadT = 0; } continue; }
      this.think(u, dt);
    }
  }
  think(u, dt) {
    const G = this.G, W = G.world;
    const revP = G.coop?.active ? G.coop.reviverTargetOf(u) : (G.reviver === u && G.player.downed ? G.player : null);
    if (revP) { // run to the downed player and hold to revive
      const p = revP, d = Math.hypot(p.x - u.x, p.z - u.z);
      u.target = null; u.objT = 1;
      if (d > 1.4) {
        u.repathT = (u.repathT || 0) - dt; if (u.repathT <= 0 || !u.path.length) { u.repathT = 1; u.path = W.findPath(u.x, u.z, p.x, p.z); }
        const wp = u.path[0] || p, dx = wp.x - u.x, dz = wp.z - u.z, dl = Math.hypot(dx, dz) || 1;
        if (dl < 1.2 && u.path.length > 1) u.path.shift();
        [u.x, u.z] = W.pushOut(u.x + dx / dl * 6 * dt, u.z + dz / dl * 6 * dt, 0.45); u.moving = true; u.walk += dt * 13; u.yaw = Math.atan2(-dx, -dz);
      } else { u.moving = false; u.yaw = Math.atan2(-(p.x - u.x), -(p.z - u.z)); }
      return;
    }
    u.scanT -= dt; if (u.scanT <= 0) { u.scanT = 0.3 + Math.random() * 0.25; u.target = this.findTarget(u); }
    const tg = u.target;
    if (tg && (tg.state === 'dead' || tg.state === 'downed' || (tg.eye !== undefined && !G.onFoot(tg)))) u.target = null;
    u.objT -= dt;
    if (u.objT <= 0) {
      u.objT = 2.5 + Math.random() * 2; const g = this.objective(u);
      if (!u.goal || Math.hypot(g.x - u.goal.x, g.z - u.goal.z) > 3 || u.stuck > 1.5) { u.goal = g; u.path = W.findPath(u.x, u.z, g.x, g.z); u.stuck = 0; }
    }
    const K = KINDS[u.kind || 'rifle'];
    let speed = (u.burnT > 0 ? 6 : 4.2) * K.speed, mx = 0, mz = 0;
    const t = u.target, td = t ? Math.hypot(t.x - u.x, t.z - u.z) : 999;
    if (u.burnT > 0) { mx = Math.sin(u.id + G.t * 2); mz = Math.cos(u.id * 1.3 + G.t * 1.7); }
    else if (t && td < 34) { speed = (u.kind === 'elite' ? 2.6 : 1.4) * K.speed; const s = Math.sin(G.t * 0.8 + u.id) > 0 ? 1 : -1; mx = -(t.z - u.z) / td * s; mz = (t.x - u.x) / td * s; }
    if (u.burnT <= 0 && u.path.length && !(t && td < 34)) {
      const wp = u.path[0], dx = wp.x - u.x, dz = wp.z - u.z, d = Math.hypot(dx, dz);
      if (d < (u.path.length === 1 ? 1.5 : 3)) u.path.shift(); else { mx = dx / d; mz = dz / d; if (t) speed = 3 * K.speed; }
    }
    // separation
    let sx = 0, sz = 0; const bx = (u.x / 4) | 0, bz = (u.z / 4) | 0;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = this.bins.get((bx + i) * 1000 + bz + j); if (a) for (const o of a) if (o !== u) { const dx = u.x - o.x, dz = u.z - o.z, d2 = dx * dx + dz * dz; if (d2 < 1.6 && d2 > 1e-4) { sx += dx / d2; sz += dz / d2; } } }
    const len = Math.hypot(mx, mz); u.moving = len > 0.1;
    if (u.moving) { mx /= len; mz /= len; }
    u.spd = u.moving ? speed : 0;
    const nx = u.x + (mx * speed + sx * 0.8) * dt, nz = u.z + (mz * speed + sz * 0.8) * dt;
    [u.x, u.z] = W.pushOut(nx, nz, 0.45);
    if (u.moving) { u.walk += dt * speed * 2.2; const moved = Math.hypot(u.x - u.lx, u.z - u.lz); if (moved < speed * dt * 0.3) u.stuck += dt; else u.stuck = Math.max(0, u.stuck - dt); if (u.stuck > 1.5) u.objT = 0; }
    u.lx = u.x; u.lz = u.z;
    // facing
    const fx = t ? t.x - u.x : mx, fz = t ? t.z - u.z : mz;
    if (Math.abs(fx) + Math.abs(fz) > 0.01) { const want = Math.atan2(-fx, -fz); let d = want - u.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); u.yaw += d * Math.min(1, dt * 8); }
    // shooting
    if (t && td < 58 && u.burnT <= 0) {
      u.fireT -= dt;
      if (u.grenadier) { u.nadeT -= dt; if (u.nadeT <= 0 && td > 12 && td < 36) { u.nadeT = rand(7, 12); G.combat.enemyGrenade(u, t); } }
      if (u.fireT <= 0) {
        if (u.burst <= 0) u.burst = K.burst[0] + (Math.random() * (K.burst[1] - K.burst[0]) | 0);
        u.burst--; u.fireT = u.burst > 0 ? (u.kind === 'heavy' ? 0.09 : 0.13) : rand(K.gap[0], K.gap[1]); u.shotT = 0;
        G.combat.unitShoot(u, t, td);
      }
    }
  }
}
