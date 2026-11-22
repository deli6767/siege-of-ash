// Building damage, fire, spread (neighbors + flying embers) and collapse.
import * as THREE from 'three';
import { rand, boxDistXZ, mergeColored } from './util.js';

const CHAR = new THREE.Color(0.07, 0.06, 0.05);
const FIRE_EMIS = new THREE.Color(1.0, 0.38, 0.06);
const LIT_EMIS = new THREE.Color(1, 0.75, 0.45);
export const IGNITE = 30;

export function damageBuilding(G, b, dmg, heat = 0, src = 'player') {
  if (b.collapsed || b.static || G.coop?.isClient) return; // co-op: the host owns building damage
  // close air support (jet + gunship = src 'jet') can't crack the keep or its bastions: zero damage until the stages before
  // them are done, then heavily reduced, never sets them on fire and can't take them below a floor. The kill has to come from the ground.
  if (src === 'jet' && (b.isKeep || b.isBastion)) {
    if (b.isKeep ? G.keepShield : (G.campaign?.bastionShielded() ?? true)) return;
    const floor = b.maxHp * (b.isKeep ? 0.35 : 0.25); dmg = Math.min(dmg * 0.1, Math.max(0, b.hp - floor));
    if (dmg > 0) b.hp -= dmg; G.stats.casKeepBlocked = (G.stats.casKeepBlocked || 0) + 1; return;
  }
  if (b.isKeep && G.keepShield) { dmg *= 0.25; heat *= 0.4; }
  if (b.isBastion && G.campaign?.bastionShielded()) { dmg *= 0.25; heat *= 0.4; }
  b.hp -= dmg; b.heat += heat; b.lastHitBy = src;
  if (!b.burning && b.heat >= IGNITE) ignite(G, b);
  if (b.hp <= 0) collapse(G, b);
}
export function ignite(G, b, heatAdd = 0) { // (heatAdd kept for co-op API compatibility)
  if (!b || b.burning || b.collapsed || G.coop?.isClient) return;
  if (heatAdd) b.heat = Math.max(b.heat, IGNITE) + heatAdd;
  b.burning = true; b.fire = Math.max(b.fire, 0.15); G.stats.ignited++;
  if (b.isKeep) G.msg('THE KEEP IS ON FIRE!', 'big');
}
export function collapse(G, b, quiet = false) {
  if (b.collapsed) return;
  b.collapsed = true; b.collapseT = 0; b.hp = 0; b.ember = 22; if (!quiet) G.stats.collapsed++;
  const { fx, audio, camera } = G;
  if (quiet) { // restoring a saved campaign: straight to rubble, no FX, no damage, no XP
    b.collapseT = 2.4; b.ember = 0; b.burning = false; b.fire = 0; b.group.visible = false;
    const rub = rubbleMesh(G, b); G.scene.add(rub); b.rubble = rub; return;
  }
  const dist = camera.position.distanceTo(new THREE.Vector3(b.x, b.h / 2, b.z));
  audio.collapse(dist); fx.addShake(Math.max(0, 1.2 * (1 - dist / 90)));
  for (let i = 0; i < 26; i++) fx.dust(b.x + rand(-b.w / 2, b.w / 2), rand(0.5, 3), b.z + rand(-b.d / 2, b.d / 2), 1.4);
  fx.debris(b.x, b.h * 0.6, b.z, 26, 9, 1.2);
  fx.explosion(new THREE.Vector3(b.x, 1, b.z), 0.8, { noScorch: true });
  // rubble pile
  const rub = rubbleMesh(G, b);
  rub.visible = false; G.scene.add(rub); b.rubble = rub; fx.clearHolesNear(b.boxes[0]);
  if (G.coop?.isClient) return; // visuals only on co-op clients; damage, XP and win checks happen on the host
  // crush soldiers nearby
  for (const u of G.units) if (u.state !== 'dead' && boxDistXZ(u.x, u.z, b.boxes[0]) < 2) G.combat.damageUnit(u, 300, 'crush');
  for (const p of G.allPlayers()) if (G.onFoot(p) && boxDistXZ(p.x, p.z, b.boxes[0]) < 1.5) G.combat.damagePlayer(40, b.x, b.z, p);
  if (b.lastHitBy === 'player' || b.lastHitBy === 'jet') { G.stats.burnedByYou++; G.prog?.add(b.isKeep ? 300 : (G.prog.burnXp?.() ?? 8), b.isKeep ? 'KEEP' : 'building'); }
  if (b.isBastion) G.msg('A BASTION HAS FALLEN!', 'big');
  if (b.isKeep) G.msg('THE KEEP HAS FALLEN!', 'big'); else if (dist < 70 && !b.isBastion) G.msg('Building collapsed', 'small');
  if (b.isKeep) G.onKeepDestroyed();
}

// rubble pile: up to 14 chunks merged into ONE mesh (was one draw call per chunk)
const _rm = new THREE.Matrix4(), _rq = new THREE.Quaternion(), _re = new THREE.Euler(), _rp = new THREE.Vector3(), _rs = new THREE.Vector3(1, 1, 1);
function rubbleMesh(G, b) {
  const n = Math.min(14, 4 + (b.w * b.d / 40) | 0), parts = [], m = G.world.rubbleMat;
  for (let i = 0; i < n; i++) {
    const s = rand(1.5, 4), g = new THREE.BoxGeometry(s * rand(1, 2), s * rand(0.4, 0.9), s);
    _rq.setFromEuler(_re.set(rand(-0.4, 0.4), rand(0, 3), rand(-0.4, 0.4))); _rm.compose(_rp.set(b.x + rand(-b.w / 2.3, b.w / 2.3), s * 0.25, b.z + rand(-b.d / 2.3, b.d / 2.3)), _rq, _rs);
    parts.push({ geo: g.applyMatrix4(_rm), color: m.color });
  }
  const r = new THREE.Mesh(mergeColored(THREE, parts), m); r.castShadow = r.receiveShadow = true; return r;
}

export function updateBuildings(G, dt, visualOnly = false) {
  const { fx, world } = G, cam = G.camera.position, q = world.q;
  for (const b of world.buildings) {
    if (b.collapsed) {
      if (b.collapseT < 2.4) {
        b.collapseT += dt; const t = Math.min(1, b.collapseT / 2.4), e = t * t;
        b.group.position.y = -b.h * 0.95 * e; b.group.rotation.z = Math.sin(b.id) * 0.12 * e; b.group.rotation.x = Math.cos(b.id) * 0.08 * e;
        if (Math.random() < 0.6) fx.dust(b.x + rand(-b.w / 2, b.w / 2), 0.5, b.z + rand(-b.d / 2, b.d / 2), 1.2);
        if (t >= 1) { b.group.visible = false; if (b.rubble) b.rubble.visible = true; }
      }
      if (b.ember > 0) {
        b.ember -= dt; const k = b.ember / 22;
        // burning rubble keeps heating neighbours, so chains continue after a collapse
        if (k > 0.35 && !visualOnly) for (const [n, w] of b.neighbors) if (!n.collapsed && !n.burning) { n.heat += 0.7 * w * 9 * dt * (0.5 + Math.random()); if (n.heat >= IGNITE) ignite(G, n); }
        if (Math.random() < dt * 14 * k * q) fx.fire(b.x + rand(-b.w / 2.5, b.w / 2.5), 1, b.z + rand(-b.d / 2.5, b.d / 2.5), 1.1, 2);
        if (Math.random() < dt * 4 * k * q) fx.smoke(b.x + rand(-b.w / 3, b.w / 3), 2, b.z + rand(-b.d / 3, b.d / 3), 1.4, 6);
      }
      continue;
    }
    if (!b.burning) {
      if (b.heat > 0) b.heat = Math.max(0, b.heat - dt * 3);
      continue;
    }
    b.fire = Math.min(1, b.fire + dt * 0.09);
    const rate = b.isKeep ? 0.012 : 0.024;
    if (!visualOnly) b.hp -= b.maxHp * rate * b.fire * dt;
    b.char = Math.max(b.char, Math.min(1, 1.15 - b.hp / b.maxHp));
    // spread
    if (!visualOnly) for (const [n, w] of b.neighbors) if (!n.collapsed && !n.burning) { n.heat += b.fire * w * 9 * dt * (0.5 + Math.random()); if (n.heat >= 30) ignite(G, n); }
    if (!visualOnly && b.fire > 0.6 && Math.random() < dt * 0.012) { // ember jumps across streets
      const cands = world.buildings.filter(o => !o.collapsed && !o.burning && Math.hypot(o.x - b.x, o.z - b.z) < 32);
      if (cands.length) { const o = cands[(Math.random() * cands.length) | 0]; o.heat += 40; if (o.heat >= 30) ignite(G, o); for (let i = 0; i < 6; i++) fx.ember(b.x, b.h, b.z); }
    }
    // visuals
    const fl = 0.75 + Math.random() * 0.5;
    const wall = b.mats[0];
    if (b.burntMap && b.char > 0.45 && wall.map !== b.burntMap) { wall.map = b.burntMap; wall.needsUpdate = true; }
    wall.color.copy(b.base).lerp(CHAR, b.char * (b.burntMap ? 0.6 : 0.92));
    for (let i = 1; i < b.mats.length; i++) if (!b.mats[i]._base) b.mats[i]._base = b.mats[i].color.clone(); else b.mats[i].color.copy(b.mats[i]._base).lerp(CHAR, b.char * 0.9);
    if (wall.emissiveMap) { wall.emissive.copy(LIT_EMIS).lerp(FIRE_EMIS, Math.min(1, b.fire * 2)); wall.emissiveIntensity = 0.35 + b.fire * 2.4 * fl; }
    else { wall.emissive.copy(FIRE_EMIS); wall.emissiveIntensity = b.fire * 0.35 * fl; }
    // particles: budget by distance
    const dd = Math.hypot(cam.x - b.x, cam.z - b.z), lod = dd > 160 ? 0.25 : dd > 90 ? 0.55 : 1;
    const area = Math.min(3, (b.w * b.d) / 120 + 0.6);
    b.emitAcc += dt * (8 + 30 * b.fire) * area * lod * q;
    while (b.emitAcc > 1) {
      b.emitAcc--;
      const r = Math.random(), top = r < 0.55;
      let x, y, z;
      if (top) { x = b.x + rand(-b.w / 2, b.w / 2) * 0.9; z = b.z + rand(-b.d / 2, b.d / 2) * 0.9; y = b.h; }
      else { const s = (Math.random() * 4) | 0; y = rand(1.5, b.h - 1); if (s < 2) { x = b.x + (s ? 1 : -1) * (b.w / 2 + 0.3); z = b.z + rand(-b.d / 2, b.d / 2); } else { z = b.z + (s === 3 ? 1 : -1) * (b.d / 2 + 0.3); x = b.x + rand(-b.w / 2, b.w / 2); } }
      fx.fire(x, y, z, 0.8 + b.fire * (top ? 1.2 : 0.6), 3 + b.fire * 2);
      if (Math.random() < 0.28) fx.smoke(x, b.h + 1, z, 1 + b.fire * 0.8, 5 + b.fire * 3);
      if (Math.random() < 0.08) fx.ember(x, y, z);
    }
    if (b.hp <= 0 && !visualOnly) collapse(G, b);
  }
}

// Assign a few point lights to the brightest nearby fires (fixed count => no shader recompiles).
export class FireLights {
  constructor(scene, n = 5) { this.L = []; for (let i = 0; i < n; i++) { const l = new THREE.PointLight(0xff6a1e, 0, 55, 1.2); l.position.set(0, -50, 0); scene.add(l); this.L.push(l); } this.t = 0; this.pick = []; }
  // graphics tier: number of live fire lights (hidden lights drop out of every shader -> cheaper fragments)
  setCount(n) { this.n = n; this.L.forEach((l, i) => { l.visible = i < n; }); this.t = 0; }
  update(G, dt) {
    this.t -= dt; const cam = G.camera.position;
    if (this.t <= 0) {
      this.t = 0.5;
      this.pick = G.world.buildings.filter(b => (b.burning && !b.collapsed) || (b.collapsed && b.ember > 4))
        .map(b => [b, Math.hypot(b.x - cam.x, b.z - cam.z) - b.fire * 30]).sort((a, b) => a[1] - b[1]).slice(0, this.n ?? this.L.length).map(a => a[0]);
    }
    this.L.forEach((l, i) => {
      const b = this.pick[i];
      if (!b) { l.intensity = 0; return; }
      l.position.set(b.x, b.collapsed ? 3 : b.h + 2, b.z);
      l.intensity = (b.collapsed ? 20 : 40 + b.fire * 60) * (0.8 + Math.random() * 0.4);
    });
  }
}
