// Soldier AI (allied + enemy armies) and instanced soldier rendering.
// Each soldier is plain data (see makeUnit) so a future co-op host can serialize G.units.
import * as THREE from 'three';
import { rand, clamp, boxDistXZ } from './util.js';
import { CP_DEFS, KEEP_POS, KEEP_FRONT, KEEP_HOME, GATE_ID } from './world.js';
import { DISTRICTS } from './campaign.js';
const DISTRICT_HOLD = G => DISTRICTS[G.campaign.district].cps.map(i => G.world.cps[i]);

export const CAPS = { ally: 36, enemy: 44 };
// enemy kinds: rifle (base), elite (tougher, accurate, flanks), heavy (LMG, slow, very tough)
export const KINDS = { sniper: { hp: 90, speed: 0.9, acc: 1.25, burst: [1, 1], gap: [2.6, 4.2], dmg: 2.2, scale: 1, range: 175, fall: 120 }, rifle: { hp: 100, speed: 1, acc: 1, burst: [3, 6], gap: [0.8, 1.7], dmg: 1, scale: 1, range: 105, fall: 45 }, elite: { hp: 170, speed: 1.15, acc: 1.45, burst: [3, 5], gap: [0.5, 1.0], dmg: 1.2, scale: 1.04, range: 115, fall: 55 }, heavy: { hp: 300, speed: 0.72, acc: 1.1, burst: [8, 14], gap: [1.2, 2.0], dmg: 0.9, scale: 1.14, range: 95, fall: 40 } };
let NEXT_ID = 1;

export function makeUnit(team, x, z, role = 'assault', home = -1, squad = 0, kind = 'rifle') {
  return {
    id: NEXT_ID++, team, x, z, y: 0, yaw: team === 'ally' ? 0 : Math.PI, hp: KINDS[kind].hp, maxHp: KINDS[kind].hp, kind, shotT: 9, state: 'alive', role, home, squad,
    path: [], goal: null, objT: rand(0, 1), scanT: rand(0, 0.3), target: null, fireT: rand(0.5, 1.5), burst: 0,
    walk: rand(0, 6), moving: false, downT: 0, deadT: 0, burnT: 0, nadeT: rand(4, 12), grenadier: team === 'enemy' && Math.random() < 0.18,
    stuck: 0, lx: x, lz: z, spd: 0, tilt: 0, flash: 0, hitT: 0, holdOff: [rand(-5, 5), rand(-5, 5)],
    tacT: rand(0, 0.6), cover: null, avoid: null, inCover: false, medic: null,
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
      if (this.cam && this.cullD2 && u.team !== 'friend') { const dx = u.x - this.cam.x, dz = u.z - this.cam.z; if (dx * dx + dz * dz > this.cullD2) continue; } // distance cull (fog hides them anyway)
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
    for (const cp of W.cps) if (cp.owner === 'enemy' && !cp.gate && cp.id > 0) this.spawnRoofSniper(cp);
  }
  objective(u) {
    const G = this.G, W = G.world, cps = W.cps;
    if (u.team === 'ally') {
      if (u.role === 'garrison' && cps[u.home]) { const h = cps[u.home]; return { x: h.x + u.holdOff[0] * 0.9, z: h.z + u.holdOff[1] * 0.9 }; } // ~3 per captured checkpoint
      const fl = this.squads?.[u.squad]?.flank; if (fl && (u.id & 1) && u.role !== 'garrison' && G.smartAllies !== false) return { x: fl.x + u.holdOff[0] * 0.5, z: fl.z + u.holdOff[1] * 0.5 }; // flanking half of the squad
      const ord = G.squadOrders[u.squad];
      if (ord) return { x: ord.x + u.holdOff[0], z: ord.z + u.holdOff[1] };
      const front = cps.filter(c => c.owner === 'ally').sort((a, b) => a.z - b.z)[0] || cps[0];
      const threatened = cps.filter(c => c.owner === 'ally' && c.enemies >= 3 && c.enemies > c.allies && Math.hypot(c.x - u.x, c.z - u.z) < 60)[0]; // only a real counter-attack diverts the reserve squad
      if (threatened && u.squad === 2) return { x: threatened.x + u.holdOff[0], z: threatened.z + u.holdOff[1] };
      let tgt = cps.filter(c => c.owner !== 'ally' && !G.campaign?.locked(c.id)); // campaign: only push into the current district
      if (!tgt.length && G.campaign?.enabled && G.campaign.district < 3 && G.campaign.secureT > 0) tgt = DISTRICT_HOLD(G); // holding: defend the district
      tgt = tgt.sort((a, b) => Math.hypot(a.x - front.x, a.z - front.z) - Math.hypot(b.x - front.x, b.z - front.z));
      // campaign: Alpha + Bravo always push the CURRENT district; a rear point the enemy grabbed back is retaken by Charlie (the reserve)
      const Cm = G.campaign; if (Cm?.enabled && Cm.district < 4) { const cur = c => Cm.districtOf(c.id) >= Cm.district; const a = tgt.filter(cur), r = tgt.filter(c => !cur(c)); if (a.length && r.length) tgt = u.squad === 2 ? [...r, ...a] : a; else if (!a.length && Cm.district === 3 && u.squad !== 2) tgt = []; } // keep stages II/III: storm the keep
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
    const G = this.G, W = G.world, R = this.range(u), R2 = R * R; const cands = this._c || (this._c = []); cands.length = 0;
    for (const o of G.units) if (o.team !== u.team && o.state === 'alive') { const dx = o.x - u.x, dz = o.z - u.z, d2 = dx * dx + dz * dz; if (d2 < R2) cands.push([o, Math.sqrt(d2)]); }
    if (u.team === 'enemy') for (const p of G.allPlayers()) { if (!G.onFoot(p)) continue; const d = Math.hypot(p.x - u.x, p.z - u.z); if (d < R * 1.1) cands.push([p, d * 0.55]); } // enemies prioritise players
    else if (G.smartAllies !== false && cands.length > 1) { // allies focus fire on whoever threatens a player (aiming at one, close to one, or near a downed one)
      const ps = G.allPlayers();
      for (const c of cands) { const o = c[0]; let w = 1; if (o.target && o.target.eye !== undefined) w *= 0.45; for (const p of ps) { const pd = Math.hypot(o.x - p.x, o.z - p.z); if (pd < (p.downed ? 35 : 22)) w *= p.downed ? 0.35 : 0.6; } c[1] *= w; }
    }
    cands.sort((a, b) => a[1] - b[1]);
    const uy = (u.y || 0) + 1.5; G.losChecks = (G.losChecks || 0);
    for (let k = 0; k < Math.min(3, cands.length); k++) { const o = cands[k][0], oy = o.eye !== undefined ? o.y + o.eye - 0.2 : (o.y || 0) + 1.3; G.losChecks++; if (W.los(u.x, uy, u.z, o.x, oy, o.z)) return o; }
    return null;
  }
  // engagement range: enemies see and shoot about twice as far as before (accuracy falls off with distance); allies 80 m
  range(u) { return u.team === 'enemy' ? (KINDS[u.kind || 'rifle'].range || 105) : this.G.smartAllies !== false ? 105 : 80; }
  // every captured checkpoint keeps a small garrison (~3); everyone else (without a map order) pushes to the active objective
  assignGarrisons() {
    const G = this.G, cps = G.world.cps, PER = 3;
    const allies = G.units.filter(u => u.team === 'ally' && u.state === 'alive');
    for (const c of cps) {
      const gar = allies.filter(u => u.role === 'garrison' && u.home === c.id);
      if (c.owner !== 'ally') { for (const u of gar) { u.role = 'assault'; u.home = -1; u.objT = 0; } continue; }
      // ~3 at checkpoints of the current + previous district; deep-rear points (2+ districts behind the front) keep 1 lookout, so the
      // garrisons don't soak up half the army by the keep stages
      const C = G.campaign, dd = C?.enabled ? C.district - C.districtOf(c.id) : 0;
      const want = c.id === 0 ? (C?.enabled && C.district >= 1 ? 1 : 2) : dd >= 2 ? 1 : PER;
      if (gar.length > want) for (const u of gar.slice(want)) { u.role = 'assault'; u.home = -1; u.objT = 0; }
      else if (gar.length < want) {
        const free = allies.filter(u => u.role !== 'garrison' && !G.squadOrders[u.squad] && Math.hypot(u.x - c.x, u.z - c.z) < 70).sort((a, b) => Math.hypot(a.x - c.x, a.z - c.z) - Math.hypot(b.x - c.x, b.z - c.z));
        for (const u of free.slice(0, want - gar.length)) { u.role = 'garrison'; u.home = c.id; u.objT = 0; }
      }
    }
  }
  // rooftop marksmen: long-range snipers on buildings near enemy checkpoints; they fall when the building collapses
  spawnRoofSniper(near) {
    const G = this.G, W = G.world; if (!near) return null;
    const used = new Set(G.units.filter(u => u.role === 'roof' && u.state !== 'dead').map(u => u.roofB));
    const bs = W.buildings.filter(b => !b.collapsed && !b.isKeep && !b.isBastion && !b.burning && !used.has(b) && b.h >= 8 && b.h <= 30 && b.w > 6 && b.d > 6 && Math.hypot(b.x - near.x, b.z - near.z) > 14 && Math.hypot(b.x - near.x, b.z - near.z) < 48);
    if (!bs.length) return null; const b = bs[(Math.random() * bs.length) | 0];
    const u = makeUnit('enemy', b.x + rand(-b.w / 4, b.w / 4), b.z + rand(-b.d / 4, b.d / 4), 'roof', -1, 0, 'sniper'); u.y = b.h + 0.05; u.roofB = b; u.grenadier = false;
    G.units.push(u); return u;
  }
  // ---- map orders (v0.4.1). An order placed on a checkpoint we don't hold is an ATTACK order: it completes (squad back on auto)
  // as soon as that checkpoint is ours. Every order is also cleared when a district / keep stage is secured, so a squad sent to
  // A in district 1 can never stay parked there for the rest of the siege. Orders still override the auto objective until then.
  setOrder(s, x, z) {
    const G = this.G, c = G.world.cps.filter(c => Math.hypot(c.x - x, c.z - z) < (c.r || 14) + 12).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z))[0];
    G.squadOrders[s] = { x, z, t: G.t, cp: c && c.owner !== 'ally' ? c.id : -1 };
    if (this.squads?.[s]) this.squads[s].flank = null; // a fresh order cancels the squad's own flanking move
    for (const u of G.units) if (u.team === 'ally' && u.squad === s) { u.objT = 0; if (u.role === 'garrison') { u.role = 'assault'; u.home = -1; } }
  }
  clearOrders(list = [0, 1, 2]) {
    const G = this.G; let n = 0;
    for (const s of list) { if (G.squadOrders[s]) n++; G.squadOrders[s] = null; }
    for (const u of G.units) if (u.team === 'ally') u.objT = 0;
    return n;
  }
  checkOrders() {
    const G = this.G, done = [];
    G.squadOrders.forEach((o, s) => { if (o && o.cp >= 0 && G.world.cps[o.cp]?.owner === 'ally') { done.push(s); G.squadOrders[s] = null; } });
    if (!done.length) return;
    for (const u of G.units) if (u.team === 'ally' && done.includes(u.squad)) u.objT = 0;
    const names = ['Alpha', 'Bravo', 'Charlie'], text = `${done.length === 3 ? 'All squads' : done.map(s => names[s]).join(' + ')}: objective taken, back on auto`;
    G.msg(text, 'small'); G.coop?.emitFx?.({ k: 'msg', text, kind: 'small' });
  }
  update(dt) {
    const G = this.G, W = G.world;
    if ((this.garT = (this.garT ?? 1) - dt) <= 0) { this.garT = 2; this.checkOrders(); this.assignGarrisons(); }
    if ((this.roofT = (this.roofT ?? 25) - dt) <= 0) { // top up rooftop snipers around the contested district
      this.roofT = 25 + rand(0, 10);
      if (G.units.filter(u => u.role === 'roof' && u.state !== 'dead').length < 6) { const c = G.world.cps.filter(c => c.owner === 'enemy' && c.id !== 0 && !G.campaign?.locked(c.id)); if (c.length) this.spawnRoofSniper(c[(Math.random() * c.length) | 0]); }
    }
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
    if (G.smartAllies !== false) this.updateSquads(dt);
    // bins for separation
    this.bins.clear();
    for (const u of G.units) if (u.state === 'alive') { const k = ((u.x / 4) | 0) * 1000 + ((u.z / 4) | 0); let a = this.bins.get(k); if (!a) this.bins.set(k, a = []); a.push(u); }
    for (let i = G.units.length - 1; i >= 0; i--) {
      const u = G.units[i];
      if (u.hitT > 0) u.hitT -= dt;
      if (u.state === 'dead') { u.deadT += dt; if (u.deadT > 7) G.units.splice(i, 1); continue; }
      if (u.burnT > 0) { u.burnT -= dt; G.combat.damageUnit(u, 22 * dt, u.burnSrc || 'fire', true); if (Math.random() < dt * 25) G.fx.fire(u.x, 1 + Math.random(), u.z, 0.5, 2); if (u.state === 'dead') continue; }
      u.shotT += dt;
      if (u.state === 'downed') { u.downT -= dt; if (u.downT <= 0) { u.state = 'dead'; u.deadT = 0; G.stats.allyDeaths = (G.stats.allyDeaths || 0) + 1; } continue; }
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
        const rs = G.smartAllies !== false ? 7.6 : 6; [u.x, u.z] = W.pushOut(u.x + dx / dl * rs * dt, u.z + dz / dl * rs * dt, 0.45); u.moving = true; u.spd = rs; u.walk += dt * rs * 2.2; u.yaw = Math.atan2(-dx, -dz);
      } else { u.moving = false; u.yaw = Math.atan2(-(p.x - u.x), -(p.z - u.z)); }
      return;
    }
    // staggered target scans: fast while a close target exists, slower otherwise (long LOS rays are the expensive part)
    u.scanT -= dt; if (u.scanT <= 0) { const near = u.target && Math.hypot(u.target.x - u.x, u.target.z - u.z) < 40; u.scanT = (near ? 0.3 : 0.6) + Math.random() * (near ? 0.25 : 0.5) + (u.role === 'roof' ? 0.4 : 0); u.target = this.findTarget(u); }
    const tg = u.target;
    if (tg && (tg.state === 'dead' || tg.state === 'downed' || (tg.eye !== undefined && !G.onFoot(tg)))) u.target = null;
    if (u.role === 'roof') { // rooftop sniper: stays put, falls with the building
      if (u.roofB.collapsed) { u.y = 0; G.combat.damageUnit(u, 999, 'crush'); return; }
      u.moving = false; u.spd = 0; const t = u.target;
      if (t) { const want = Math.atan2(-(t.x - u.x), -(t.z - u.z)); let d = want - u.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); u.yaw += d * Math.min(1, dt * 4); const td = Math.hypot(t.x - u.x, t.z - u.z); this.shoot(u, t, td, dt); }
      return;
    }
    const smart = u.team === 'ally' && G.smartAllies !== false;
    if (smart) { u.nadeT -= dt; u.tacT -= dt; if (u.tacT <= 0) { u.tacT = 0.45 + Math.random() * 0.3; this.allyTactics(u); } if (u.burnT <= 0 && this.allyMove(u, dt)) return; }
    u.objT -= dt;
    if (u.objT <= 0) {
      u.objT = 2.5 + Math.random() * 2; const g = this.objective(u);
      // (also re-path when the path ran out short of the goal, e.g. after being pulled into cover/combat; otherwise the soldier idles forever)
      if (!u.goal || Math.hypot(g.x - u.goal.x, g.z - u.goal.z) > 3 || u.stuck > 1.5 || (!u.path.length && Math.hypot(g.x - u.x, g.z - u.z) > 8)) {
        // anti-clumping: a unit stuck again and again (wedged on a corner / nav trap) first steps back onto the nearest street line
        if (u.stuck > 1.5) u.stuckN = (u.stuckN || 0) + 1; else u.stuckN = 0;
        u.goal = g; u.path = W.findPath(u.x, u.z, g.x, g.z); u.stuck = 0;
        if (u.stuckN >= 2) { const C = 32, sx = Math.round(u.x / C) * C, sz = Math.round(u.z / C) * C, a = Math.abs(sx - u.x) < Math.abs(sz - u.z) ? { x: sx + rand(-2, 2), z: u.z } : { x: u.x, z: sz + rand(-2, 2) }; u.path.unshift(a); u.holdOff = [rand(-5, 5), rand(-5, 5)]; u.stuckN = 0; }
      }
    }
    const K = KINDS[u.kind || 'rifle'];
    let speed = (u.burnT > 0 ? 6 : 4.2) * K.speed, mx = 0, mz = 0;
    const t = u.target, td = t ? Math.hypot(t.x - u.x, t.z - u.z) : 999;
    if (u.burnT > 0) { mx = Math.sin(u.id + G.t * 2); mz = Math.cos(u.id * 1.3 + G.t * 1.7); }
    else if (t && td < 34 && !(u.team === 'ally' && u.role !== 'garrison' && u.goal && td > 10 && Math.hypot(u.goal.x - u.x, u.goal.z - u.z) > 14)) { speed = (u.kind === 'elite' ? 2.6 : 1.4) * K.speed; const s = Math.sin(G.t * 0.8 + u.id) > 0 ? 1 : -1; mx = -(t.z - u.z) / td * s; mz = (t.x - u.x) / td * s; }
    if (u.burnT <= 0 && u.path.length && !(t && td < 34 && !(u.team === 'ally' && u.role !== 'garrison' && td > 10))) { // allies advance while firing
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
    if (t && u.burnT <= 0) this.shoot(u, t, td, dt);
  }
  // ---------- ALLY TACTICS (v0.4) ----------
  // Squads alternate bounding halves while in contact; a squad pinned for a while sends its odd half on a flank.
  updateSquads(dt) {
    const G = this.G; this.squadT = (this.squadT || 0) - dt; if (this.squadT > 0) return; this.squadT = 0.5;
    const S = this.squads || (this.squads = [0, 1, 2].map(() => ({ phase: 0, phaseT: 0, contact: 0, n: 0, cx: 0, cz: 0, ex: 0, ez: 0, ne: 0, prog: [], flank: null })));
    for (const q of S) { q.n = q.ne = q.cx = q.cz = q.ex = q.ez = 0; }
    for (const u of G.units) if (u.team === 'ally' && u.state === 'alive' && u.role !== 'garrison') { const q = S[u.squad]; q.n++; q.cx += u.x; q.cz += u.z; const t = u.target; if (t && t.state !== 'dead') { q.ne++; q.ex += t.x; q.ez += t.z; } }
    S.forEach((q, i) => {
      if (!q.n) { q.flank = null; q.contact = 0; return; }
      q.cx /= q.n; q.cz /= q.n; if (q.ne) { q.ex /= q.ne; q.ez /= q.ne; }
      q.contact = q.ne >= 2 ? q.contact + 0.5 : Math.max(0, q.contact - 1);
      q.phaseT -= 0.5; if (q.phaseT <= 0) { q.phase ^= 1; q.phaseT = 3 + Math.random() * 1.5; } // bound: one half moves ~3.5 s while the other covers
      q.prog.push([q.cx, q.cz]); if (q.prog.length > 24) q.prog.shift(); // 12 s of centroid history
      if (q.flank && (G.t > q.flank.until || !q.ne)) q.flank = null;
      if (!q.flank && q.contact > 9 && q.prog.length >= 20 && !G.squadOrders[i]) {
        const [ox, oz] = q.prog[0], moved = Math.hypot(q.cx - ox, q.cz - oz), ed = Math.hypot(q.ex - q.cx, q.ez - q.cz);
        if (moved < 9 && ed > 12) { // pinned by a held position: go around it
          const ax = (q.ex - q.cx) / ed, az = (q.ez - q.cz) / ed, side = (i + (G.flankN = (G.flankN || 0) + 1)) % 2 ? 1 : -1, F = 20;
          let fx = q.ex - ax * 6 + -az * side * F, fz = q.ez - az * 6 + ax * side * F; [fx, fz] = G.world.pushOut(fx, fz, 0.6);
          q.flank = { x: fx, z: fz, until: G.t + 16 }; G.stats.allyFlanks = (G.stats.allyFlanks || 0) + 1;
          for (const u of G.units) if (u.team === 'ally' && u.squad === i && (u.id & 1)) u.objT = 0;
        }
      }
    });
  }
  // slow per-soldier decisions (staggered ~0.5 s): hazards, medic, grenades, cover spot
  allyTactics(u) {
    const G = this.G, W = G.world, t = u.target, td = t ? Math.hypot(t.x - u.x, t.z - u.z) : 999;
    // 1) get out of hazards: incoming barrage circles, the path of a moving tank, burning buildings
    let hx = 0, hz = 0;
    for (const m of G.combat.mortars) if (m.ring && m.t > 0) { const dx = u.x - m.at.x, dz = u.z - m.at.z, d = Math.hypot(dx, dz); if (d < 9) { hx += dx / (d || 1) * (9 - d); hz += dz / (d || 1) * (9 - d); } }
    if (G.tanks) for (const k of G.tanks.list) { if (!k.alive) continue; const dx = u.x - k.x, dz = u.z - k.z, d = Math.hypot(dx, dz); if (d > 24) continue;
      const fx = -Math.sin(k.yaw), fz = -Math.cos(k.yaw), along = dx * fx + dz * fz, lat = dx * fz - dz * fx;
      if (k.moving && along > -2 && along < 22 && Math.abs(lat) < 5) { const sd = lat >= 0 ? 1 : -1; hx += fz * sd * (6 - Math.abs(lat)); hz += -fx * sd * (6 - Math.abs(lat)); }
      else if (d < 6) { hx += dx / (d || 1) * 3; hz += dz / (d || 1) * 3; } }
    for (const b of W.query(u.x - 4, u.z - 4, u.x + 4, u.z + 4)) if (b.burning && !b.collapsed && b.boxes) { const d = boxDistXZ(u.x, u.z, b.boxes[0]); if (d < 3) { const bx = (b.boxes[0].x0 + b.boxes[0].x1) / 2, bz = (b.boxes[0].z0 + b.boxes[0].z1) / 2, dx = u.x - bx, dz = u.z - bz, l = Math.hypot(dx, dz) || 1; hx += dx / l * (3.5 - d); hz += dz / l * (3.5 - d); } }
    const hl = Math.hypot(hx, hz);
    if (hl > 0.3) { const [ax, az] = W.pushOut(u.x + hx / hl * 8, u.z + hz / hl * 8, 0.5); u.avoid = { x: ax, z: az, t: G.t + 1.8 }; u.cover = null; G.stats.allyDodges = (G.stats.allyDodges || 0) + 1; return; }
    // 2) medic: revive a downed soldier nearby when no enemy is close
    if (u.medic && (u.medic.state !== 'downed')) u.medic = null;
    if (!u.medic && td > 25 && u.role !== 'garrison') {
      let best = null, bd = 22; for (const o of G.units) if (o.team === 'ally' && o.state === 'downed' && (!o.medicBy || o.medicBy.state !== 'alive' || o.medicBy.medic !== o) && o.downT > 3) { const d = Math.hypot(o.x - u.x, o.z - u.z); if (d < bd) { bd = d; best = o; } }
      if (best) { u.medic = best; best.medicBy = u; u.reviveT = 0; u.cover = null; return; }
    }
    if (u.medic) return;
    // 3) grenade a cluster (>=3 enemies within 5.5 m of the target), never near friendlies or players
    if (t && t.eye === undefined && u.nadeT <= 0 && td > 13 && td < 40) {
      let ne = 0, nf = 0; const bx = (t.x / 4) | 0, bz = (t.z / 4) | 0;
      for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) { const a = this.bins.get((bx + i) * 1000 + bz + j); if (a) for (const o of a) { const d = Math.hypot(o.x - t.x, o.z - t.z); if (o.team === 'enemy' && d < 5.5) ne++; else if (o.team === 'ally' && d < 8) nf++; } }
      for (const p of G.allPlayers()) if (Math.hypot(p.x - t.x, p.z - t.z) < 9) nf++;
      if (ne >= 3 && !nf) { u.nadeT = rand(10, 16); G.combat.allyGrenade(u, t); G.stats.allyNades = (G.stats.allyNades || 0) + 1; }
    }
    // 4) cover: pick a spot against the nearest wall while in contact (re-evaluated every ~3 s or when it goes stale)
    if (!t || td > this.range(u)) { u.cover = null; return; }
    if (u.cover && G.t - u.cover.t < 3 && Math.hypot(u.cover.x - u.x, u.cover.z - u.z) < 14) return;
    const ax = (t.x - u.x) / td, az = (t.z - u.z) / td; let best = null, bs = 1e9;
    for (const b of W.query(u.x - 9, u.z - 9, u.x + 9, u.z + 9)) {
      if (b.collapsed || !b.boxes) continue; const bx = b.boxes[0];
      const cx = clamp(u.x, bx.x0, bx.x1), cz = clamp(u.z, bx.z0, bx.z1), mx = (bx.x0 + bx.x1) / 2, mz = (bx.z0 + bx.z1) / 2;
      let nx = cx - mx, nz = cz - mz; if (Math.abs(cx - u.x) + Math.abs(cz - u.z) < 1e-3) continue;
      // outward normal of the face we stand against
      const ox = cx === bx.x0 ? -1 : cx === bx.x1 ? 1 : 0, oz = ox ? 0 : cz === bx.z0 ? -1 : 1;
      const sx = cx + ox * 0.9, sz = cz + oz * 0.9, d = Math.hypot(sx - u.x, sz - u.z); if (d > 10) continue;
      // prefer walls that sit between us and the enemy, and spots that are not further from the objective
      const shield = -(ox * ax + oz * az); const score = d - shield * 4 + (Math.hypot(t.x - sx, t.z - sz) - td) * 0.3;
      if (score < bs) { bs = score; best = { x: sx, z: sz, ox, oz }; } nx = nz = 0;
    }
    if (best) { // peek: step out sideways past the wall edge, toward the target's side
      const px = -az, pz = ax, s = (px * best.ox + pz * best.oz) >= 0 ? 1 : -1; let kx = best.x + (best.ox || px * s) * 1.3, kz = best.z + (best.oz || pz * s) * 1.3; [kx, kz] = W.pushOut(kx, kz, 0.45);
      u.cover = { x: best.x, z: best.z, px: kx, pz: kz, t: G.t }; G.stats.allyCover = (G.stats.allyCover || 0) + 1;
    } else u.cover = null;
  }
  // per-frame movement for smart allies; returns true when it handled movement + shooting
  allyMove(u, dt) {
    const G = this.G, W = G.world, t = u.target, td = t ? Math.hypot(t.x - u.x, t.z - u.z) : 999; let gx, gz, sp = 4.2, shoot = !!t;
    u.inCover = false;
    if (u.avoid && G.t < u.avoid.t) { gx = u.avoid.x; gz = u.avoid.z; sp = 6.2; }
    else if (u.medic) {
      const o = u.medic; if (o.state !== 'downed') { o.medicBy = null; u.medic = null; return false; }
      gx = o.x; gz = o.z; sp = 6.5; shoot = false;
      if (Math.hypot(o.x - u.x, o.z - u.z) < 1.5) { u.moving = false; u.spd = 0; u.reviveT = (u.reviveT || 0) + dt; o.downT = Math.max(o.downT, 4); faceTo(u, o.x - u.x, o.z - u.z, dt);
        if (u.reviveT > 2.2) { o.state = 'alive'; o.hp = 50; o.downT = 0; o.medicBy = null; o.objT = 0; u.medic = null; G.stats.allyRevives = (G.stats.allyRevives || 0) + 1; }
        return true; }
    } else {
      if (u.avoid) u.avoid = null;
      if (!t || !u.cover) return false;
      const q = this.squads?.[u.squad], moverHalf = q && q.phase === (u.id & 1) && u.role !== 'garrison' && !(q.flank && (u.id & 1));
      const flanker = q?.flank && (u.id & 1) && u.role !== 'garrison';
      if (flanker || (moverHalf && td > 16)) return false; // the bounding half (or a flanker) keeps moving along its path, firing on the move
      // covering half: sit on the wall, peek out to shoot in bursts
      const peek = u.burst > 0 || u.fireT < 0.4; gx = peek ? u.cover.px : u.cover.x; gz = peek ? u.cover.pz : u.cover.z; sp = 3.2;
      if (Math.hypot(gx - u.x, gz - u.z) < 0.35) { u.moving = false; u.spd = 0; u.inCover = !peek; faceTo(u, t.x - u.x, t.z - u.z, dt); if (u.burnT <= 0) this.shoot(u, t, td, dt); return true; }
    }
    const dx = gx - u.x, dz = gz - u.z, d = Math.hypot(dx, dz) || 1, st = Math.min(d, sp * dt);
    const ox = u.x, oz = u.z; [u.x, u.z] = W.pushOut(u.x + dx / d * st, u.z + dz / d * st, 0.45);
    u.moving = true; u.spd = sp; u.walk += dt * sp * 2.2;
    if (Math.hypot(u.x - ox, u.z - oz) < st * 0.3) { u.stuck += dt; if (u.stuck > 1) { u.cover = null; u.avoid = null; u.stuck = 0; if (u.medic) { u.medic.medicBy = null; u.medic = null; } } }
    u.lx = u.x; u.lz = u.z;
    if (t && shoot) faceTo(u, t.x - u.x, t.z - u.z, dt); else faceTo(u, dx, dz, dt);
    if (t && shoot && u.burnT <= 0) this.shoot(u, t, td, dt);
    return true;
  }
  shoot(u, t, td, dt) {
    const G = this.G, K = KINDS[u.kind || 'rifle'];
    if (td < this.range(u) * 0.95) {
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

function faceTo(u, fx, fz, dt) { if (Math.abs(fx) + Math.abs(fz) < 0.01) return; const want = Math.atan2(-fx, -fz); let d = want - u.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); u.yaw += d * Math.min(1, dt * 8); }
