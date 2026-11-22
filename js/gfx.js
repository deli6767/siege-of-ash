// Graphics quality tiers (Low / Med / High) + Auto mode that steps down when the frame rate stays under 40 fps.
// Everything here is a runtime knob: pixel ratio, shadows (size, area, refresh rate), dynamic lights, particle caps,
// building-detail / soldier / tank LOD distances and how many skinned soldier models are used.
export const TIERS = {
  high: { name: 'HIGH', shadows: true, shadowSize: 1024, shadowExt: 75, shadowEvery: 1, fireLights: 4, flashLights: 2, pilot: true, addCap: 4500, smkCap: 2600, fxQ: 1, worldQ: 1, lodFar: 150, shadowFar: 70, heroes: 10, heroDist: 75, soldierCull: 260, tankCull: 400 },
  med: { name: 'MED', shadows: true, shadowSize: 1024, shadowExt: 60, shadowEvery: 2, fireLights: 2, flashLights: 1, pilot: false, addCap: 2600, smkCap: 1500, fxQ: 0.75, worldQ: 0.75, lodFar: 110, shadowFar: 45, heroes: 6, heroDist: 55, soldierCull: 200, tankCull: 320 },
  low: { name: 'LOW', shadows: false, shadowSize: 512, shadowExt: 50, shadowEvery: 3, fireLights: 1, flashLights: 0, pilot: false, addCap: 1300, smkCap: 800, fxQ: 0.5, worldQ: 0.5, lodFar: 75, shadowFar: 0, heroes: 3, heroDist: 40, soldierCull: 150, tankCull: 260 },
};
export const ORDER = ['low', 'med', 'high'];
const KEY = 'soa_gfx';
export function savedPref() { try { const v = localStorage.getItem(KEY); return ['auto', 'low', 'med', 'high'].includes(v) ? v : 'auto'; } catch (_) { return 'auto'; } }

export class Gfx {
  // pref: 'auto' | 'low' | 'med' | 'high'
  constructor(G, { renderer, sun, scene, pilot }, pref, autoAllowed = true) {
    Object.assign(this, { G, renderer, sun, scene, pilot });
    this.pref = pref; this.autoAllowed = autoAllowed; this.level = null; this.frame = 0;
    this.lowT = 0; this.coolT = 4; this.drops = [];
    renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
    this.set(pref === 'auto' ? 'high' : pref, true);
  }
  get auto() { return this.pref === 'auto' && this.autoAllowed; }
  setPref(pref) { this.pref = pref; try { localStorage.setItem(KEY, pref); } catch (_) {} this.lowT = 0; this.coolT = 4; this.set(pref === 'auto' ? 'high' : pref); }
  set(level, first = false) {
    if (level === this.level && !first) return; const G = this.G, t = TIERS[level], r = this.renderer, prevShadows = r.shadowMap.enabled;
    this.level = level; G.gfxT = t; G.gfxLevel = level;
    const dpr = devicePixelRatio || 1; r.setPixelRatio(level === 'high' ? Math.min(dpr, 1.5) : level === 'med' ? Math.min(dpr, 1) : Math.min(dpr, 1) * 0.75); // never above 1.5
    r.shadowMap.enabled = t.shadows; this.sun.castShadow = t.shadows;
    if (this.sun.shadow.mapSize.x !== t.shadowSize) { this.sun.shadow.mapSize.set(t.shadowSize, t.shadowSize); if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; } }
    const sc = this.sun.shadow.camera; sc.left = sc.bottom = -t.shadowExt; sc.right = sc.top = t.shadowExt; sc.updateProjectionMatrix();
    r.shadowMap.needsUpdate = true;
    G.fireLights?.setCount(t.fireLights); G.fx?.setQuality(t); if (this.pilot) this.pilot.visible = t.pilot;
    if (G.world) G.world.q = t.worldQ;
    if (G.heroes) { G.heroes.limit = t.heroes; G.heroes.maxDist = t.heroDist; G.heroes.pickT = 0; }
    if (G.soldiers) G.soldiers.cullD2 = t.soldierCull * t.soldierCull;
    G.lodT = 0;
    if (!first && prevShadows !== t.shadows) this.scene.traverse(o => { const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach(x => { x.needsUpdate = true; }); });
    const el = document.getElementById('gfxNow'); if (el) el.textContent = t.name + (this.auto ? ' (auto)' : '');
    G.resized?.();
  }
  // called every rendered frame with the real (unclamped) frame time in seconds
  tick(rawDt) {
    this.frame++;
    const t = TIERS[this.level]; this.renderer.shadowMap.needsUpdate = t.shadows && (this.frame % t.shadowEvery === 0);
    if (!this.auto || this.G.mode === 'menu' || this.G.paused || document.hidden || rawDt > 0.5) { this.lowT = 0; return; }
    if (this.coolT > 0) { this.coolT -= rawDt; return; }
    this.fpsAvg = this.fpsAvg ? this.fpsAvg * 0.9 + (1 / rawDt) * 0.1 : 1 / rawDt;
    if (this.fpsAvg < 40) this.lowT += rawDt; else this.lowT = Math.max(0, this.lowT - rawDt * 2);
    if (this.lowT > 3 && this.level !== 'low') { // under 40 fps for ~3 s: step down one tier (High -> Med -> Low)
      const next = ORDER[ORDER.indexOf(this.level) - 1]; this.drops.push([this.G.t, this.level, next, Math.round(this.fpsAvg)]);
      this.set(next); this.lowT = 0; this.coolT = 3; this.fpsAvg = 0;
      this.G.msg?.(`Graphics auto → ${TIERS[next].name} (low frame rate)`, 'small');
    }
  }
}
