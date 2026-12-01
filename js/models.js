// Greg's GLB models (batch 2): skinned soldiers + jet.
// Soldiers: the nearest units to the camera are drawn as fully animated skinned models
// ("hero LOD"); everyone further away stays on the cheap instanced renderer in units.js.
// Every slot is a SkeletonUtils.clone with its own AnimationMixer and its own materials.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from '../vendor/addons/utils/SkeletonUtils.js';
import { KINDS } from './units.js';
import { HELI_ASSETS } from './heli.js';

const TIP = new THREE.Vector3(0, 0.05, 0.82); // rifle muzzle in hand_R local space

export async function loadModels(G, man, base = 'assets/') {
  const M = man.models || {};
  const heliFile = M.gunship || (HELI_ASSETS.model ? HELI_ASSETS.model.replace(/^assets\//, '') : null);
  if (!M.soldierAlly && !M.jet && !M.tank && !heliFile) return;
  const loader = new GLTFLoader(), get = f => f ? loader.loadAsync(base + f).catch(e => { console.warn('model failed', f, e && e.message); return null; }) : null;
  const [ally, enemy, jet, tank, heli] = await Promise.all([get(M.soldierAlly), get(M.soldierEnemy), get(M.jet), get(M.tank), get(heliFile)]);
  if (tank) { G.tanks.setModel(tank); G.assetsLoaded.push('tankModel'); }
  if (jet) { G.jet.setModel(jet); G.assetsLoaded.push('jetModel'); }
  if (heli) { G.heli.setModel(heli); G.assetsLoaded.push('gunshipModel'); }
  if (ally && enemy) { G.heroes = new HeroSoldiers(G, { ally, enemy }, G.opts.quality < 0.6 ? 5 : 10); G.renderer_soldiers.heroes = G.heroes.set; G.assetsLoaded.push('soldierModels'); }
}

export class HeroSoldiers {
  constructor(G, gltfs, perTeam) {
    this.G = G; this.set = new Set(); this.slots = []; this.pickT = 0; this.limit = G.gfxT?.heroes; this.maxDist = G.gfxT?.heroDist; this._v = new THREE.Vector3(); this._f = new THREE.Vector3();
    for (const team of ['ally', 'enemy']) for (let i = 0; i < perTeam; i++) this.slots.push(this.makeSlot(team, gltfs[team]));
  }
  makeSlot(team, gltf) {
    const obj = SkeletonUtils.clone(gltf.scene), mats = {};
    obj.traverse(o => {
      if (!o.isMesh) return;
      const mn = (Array.isArray(o.material) ? o.material[0] : o.material).name; o.castShadow = mn === 'uniform' || mn === 'pants'; o.frustumCulled = false;
      const own = (m) => { const c = m.clone(); mats[c.name] = c; c.userData.base = c.color.clone(); return c; };
      o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material);
    });
    const mixer = new THREE.AnimationMixer(obj), actions = {};
    for (const clip of gltf.animations) actions[clip.name] = mixer.clipAction(clip);
    actions.downed && (actions.downed.clampWhenFinished = true);
    const hand = obj.getObjectByName('hand_R');
    obj.visible = false; this.G.scene.add(obj);
    return { team, obj, mats, mixer, actions, hand, unit: null, clip: null, kind: null };
  }
  play(s, name, scale = 1) {
    const a = s.actions[name] || s.actions.idle; if (!a) return;
    a.setEffectiveTimeScale(scale);
    if (s.clip === name) return;
    const prev = s.clip && s.actions[s.clip];
    a.reset(); a.setEffectiveWeight(1); a.play();
    if (prev) prev.crossFadeTo(a, 0.2, false);
    s.clip = name;
  }
  tint(s, u) {
    const m = s.mats, k = u.kind || 'rifle';
    for (const n in m) m[n].color.copy(m[n].userData.base);
    if (k === 'elite') { m.uniform?.color.setHex(0x26262c); m.accent?.color.setHex(0xd4a21e); }
    if (k === 'heavy') { m.gear?.color.setHex(0x3a3a34); m.helmet?.color.setHex(0x2e2e2a); m.uniform?.color.multiplyScalar(0.8); }
    s.kind = k;
  }
  update(dt) {
    const G = this.G, cam = G.camera, cp = cam.position;
    // (re)assign the nearest visible units every 0.25 s; keep existing assignments to avoid popping
    if ((this.pickT -= dt) <= 0) {
      this.pickT = 0.25; cam.getWorldDirection(this._f);
      for (const team of ['ally', 'enemy']) {
        const slots = this.slots.filter(s => s.team === team).slice(0, this.limit || 99); // graphics tier caps the skinned models
        for (const s of this.slots) if (s.team === team && !slots.includes(s) && s.unit) { this.set.delete(s.unit); s.unit = null; s.obj.visible = false; }
        const cand = [];
        for (const u of G.units) {
          if (u.team !== team || (u.state === 'dead' && u.deadT > 5)) continue;
          const dx = u.x - cp.x, dz = u.z - cp.z, d = Math.hypot(dx, dz); if (d > (this.maxDist || 75)) continue;
          const front = (dx * this._f.x + dz * this._f.z) / (d || 1);
          if (front < -0.2 && d > 12) continue;
          cand.push([u, d - (this.set.has(u) ? 6 : 0)]);
        }
        cand.sort((a, b) => a[1] - b[1]);
        const want = new Set(cand.slice(0, slots.length).map(c => c[0]));
        for (const s of slots) if (s.unit && !want.has(s.unit)) { this.set.delete(s.unit); s.unit = null; s.obj.visible = false; }
        for (const u of want) {
          if (this.set.has(u)) continue; const s = slots.find(q => !q.unit); if (!s) break;
          s.unit = u; this.set.add(u); s.obj.visible = true; s.clip = null; s.mixer.stopAllAction(); this.tint(s, u);
        }
      }
    }
    let shown = 0;
    for (const s of this.slots) {
      const u = s.unit; if (!u) continue;
      if (!G.units.includes(u)) { this.set.delete(u); s.unit = null; s.obj.visible = false; continue; }
      shown++;
      const sc = KINDS[u.kind || 'rifle'].scale, sink = u.state === 'dead' ? Math.max(0, (u.deadT - 3.5) * 0.5) : 0;
      s.obj.position.set(u.x, u.y - sink, u.z); s.obj.rotation.y = u.yaw + Math.PI; s.obj.scale.setScalar(sc); // model faces +Z, our yaw faces -Z
      if (u.state !== 'alive') this.play(s, 'downed');
      else if (u.shotT < 0.4 && (!u.moving || u.spd < 2)) this.play(s, 'shoot');
      else if (u.moving && u.spd > 3.1) this.play(s, 'run', u.spd / 3.6);
      else if (u.moving) this.play(s, 'walk', Math.max(0.5, u.spd / 1.5));
      else this.play(s, 'idle');
      // hit flash / burning tint
      const flash = u.hitT > 0 ? 0.6 : 0, burn = u.burnT > 0;
      for (const n in s.mats) { const m = s.mats[n]; if (n === 'lens') continue; if (m.emissive) m.emissive.setRGB(flash + (burn ? 0.35 : 0), flash + (burn ? 0.1 : 0), flash); }
      // far models animate at half rate (accumulated dt, so clips stay in sync)
      s.acc = (s.acc || 0) + dt; const far = Math.hypot(u.x - cp.x, u.z - cp.z) > 35;
      if (!far || (s.tick = !s.tick)) { s.mixer.update(s.acc); s.acc = 0; }
      // rifle tip (used by combat for tracers + muzzle flash)
      if (s.hand) { u.tip = u.tip || new THREE.Vector3(); s.obj.updateMatrixWorld(true); u.tip.copy(TIP).applyMatrix4(s.hand.matrixWorld); }
    }
    this.shown = shown;
  }
  stats() { const c = { ally: 0, enemy: 0, clips: {} }; for (const s of this.slots) if (s.unit) { c[s.team]++; c.clips[s.clip] = (c.clips[s.clip] || 0) + 1; } return c; }
}
