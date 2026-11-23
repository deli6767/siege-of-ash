// District campaign: the city falls in four districts, the last one being a three-stage keep assault.
// Progress is saved to localStorage ('soa_campaign') so a 45–90 minute campaign can be split over several sessions.
//   District 1 Outskirts (A Market, B Mill) -> 2 Foundry Quarter (C, D) -> 3 Old Town (E, F, G) -> 4 The Keep
//   Each district: capture all its checkpoints, then HOLD them all for SECURE_TIME against a counter-attack + barrage.
//   Checkpoints in districts you haven't reached are fortified (can't be captured yet).
//   The Keep: Stage I take the Keep Gate (H) · Stage II burn the two bastions · Stage III burn the keep (Last Stand at 50%).
import * as THREE from 'three';
import { KEEP_POS } from './world.js';
import { collapse } from './fire.js';

export const DISTRICTS = [
  { name: 'Outskirts', cps: [1, 2] },
  { name: 'Foundry Quarter', cps: [3, 4] },
  { name: 'Old Town', cps: [5, 6, 7] },
  { name: 'The Keep', cps: [8] },
];
export const SECURE_TIME = 90;
const KEY = 'soa_campaign';

export class Campaign {
  constructor(G, enabled = true) {
    this.G = G; this.enabled = enabled;
    this.district = 0; this.secured = [false, false, false, false]; this.secureT = 0; this.stage = 0; this.lastStand = false; this.saveT = 30;
    // Stage II bastions: the two big buildings flanking the keep, toughened
    const W = G.world, K = W.keep;
    const cands = W.buildings.filter(b => !b.isKeep && !b.static && Math.hypot(b.x - KEEP_POS.x, b.z - KEEP_POS.z) < 80);
    const pick = s => cands.filter(b => Math.sign(b.x - KEEP_POS.x) === s).sort((a, b) => Math.hypot(a.x - KEEP_POS.x, a.z - KEEP_POS.z) - Math.hypot(b.x - KEEP_POS.x, b.z - KEEP_POS.z))[0];
    this.bastions = [pick(-1), pick(1)].filter(Boolean);
    for (const b of this.bastions) { b.isBastion = true; b.maxHp *= 2.5; b.hp = b.maxHp; b.mats[0].color.lerp(new THREE.Color(0x553333), 0.35); b.base = b.mats[0].color.clone(); }
    this.keep = K;
  }
  districtOf(cpId) { return DISTRICTS.findIndex(d => d.cps.includes(cpId)); }
  // allies may only capture checkpoints in the current district or earlier ones
  locked(cpId) { if (!this.enabled) return false; const d = this.districtOf(cpId); return d > this.district; }
  bastionsLeft() { return this.bastions.filter(b => !b.collapsed).length; }
  // keep shield: gate held AND (campaign off OR bastions down)
  keepShielded() {
    const G = this.G, gate = G.world.cps[DISTRICTS[3].cps[0]];
    if (gate.owner !== 'ally') return true;
    return this.enabled && this.bastionsLeft() > 0;
  }
  bastionShielded() { return this.enabled && this.stage < 2; }
  update(dt) {
    const G = this.G; if (!this.enabled || G.over || G.coop?.isClient) return;
    const cps = G.world.cps;
    if (this.district < 3) {
      const d = DISTRICTS[this.district], all = d.cps.every(i => cps[i].owner === 'ally');
      if (all) {
        if (this.secureT <= 0) { // start holding: the enemy throws everything at the district
          this.secureT = SECURE_TIME; this.say(`${d.name} taken — HOLD all its checkpoints for ${SECURE_TIME}s!`, 'big');
          G.army.counterT = 0; const c = cps[d.cps[d.cps.length - 1]]; if (!G.noBarrage) setTimeout(() => !G.over && G.combat.barrage(c, 5, c.name), 4000);
        } else { this.secureT -= dt; if (this.secureT <= 0) this.clearDistrict(); }
      } else if (this.secureT > 0) { this.secureT = 0; this.say(`${d.name}: a checkpoint was lost — retake it to secure the district`, 'warn'); }
    } else {
      // keep stages
      const gate = cps[DISTRICTS[3].cps[0]];
      const st = gate.owner !== 'ally' ? 1 : this.bastionsLeft() > 0 ? 2 : 3;
      if (st !== this.stage) {
        const prev = this.stage; this.stage = st;
        if (st === 2 && prev < 2) this.say(`KEEP STAGE II — burn the ${this.bastionsLeft()} BASTIONS flanking the keep!`, 'big');
        if (st > prev) this.advanceArmy();
        if (st === 3) { this.say('KEEP STAGE III — the bastions are down! BURN THE KEEP!', 'big'); G.prog.add(120, 'bastions'); }
        if (st === 1 && prev > 1) this.say('The Keep Gate fell back to the enemy — retake it!', 'warn');
        this.save();
      }
      if (st === 3 && !this.lastStand && this.keep.hp < this.keep.maxHp * 0.5) { // Last Stand
        this.lastStand = true; this.say('LAST STAND — the garrison counter-attacks with armour and artillery!', 'big');
        G.army.counterT = 0; if (!G.noTanks) { G.tanks.spawn(); G.tanks.spawn(); } const p = G.allPlayers().find(q => G.onFoot(q)); if (p && !G.noBarrage) G.combat.barrage(p, 6, 'you');
      }
    }
    G.keepShield = this.keepShielded();
    if ((this.saveT -= dt) <= 0) { this.saveT = 30; this.save(); }
  }
  clearDistrict() {
    const G = this.G, d = DISTRICTS[this.district];
    this.secured[this.district] = true; this.district++; this.secureT = 0;
    G.prog.add(150, 'district'); G.stats.districts = (G.stats.districts || 0) + 1;
    this.say(this.district < 3 ? `${d.name} SECURED! Next district: ${DISTRICTS[this.district].name}` : `${d.name} SECURED! On to THE KEEP — take the Keep Gate (H)`, 'big');
    if (this.district === 3) this.stage = 1;
    this.advanceArmy();
    this.save();
  }
  // district / keep stage secured: map orders are finished (squads go back on auto and push to the new objective);
  // assignGarrisons right away so only ~3 stay behind at each held checkpoint and everyone else advances now
  advanceArmy() {
    const G = this.G; if (!G.army) return;
    const n = G.army.clearOrders?.() || 0; G.army.assignGarrisons?.(); G.army.garT = 2;
    if (n) this.say('Squad orders complete: all squads back on auto, advancing', 'small');
  }
  say(text, kind) { this.G.msg(text, kind); this.G.coop?.emitFx({ k: 'msg', text, kind }); }
  objective() {
    if (!this.enabled) return null; const G = this.G;
    if (this.district < 3) {
      const d = DISTRICTS[this.district], left = d.cps.filter(i => G.world.cps[i].owner !== 'ally').map(i => G.world.cps[i].letter);
      return `District ${this.district + 1}/4 · ${d.name}: ` + (this.secureT > 0 ? `HOLD the district <b>${Math.ceil(this.secureT)}s</b>` : `capture ${left.join(', ')}`);
    }
    if (this.stage <= 1) return 'District 4/4 · The Keep — Stage I: capture the Keep Gate (H)';
    if (this.stage === 2) return `The Keep — Stage II: burn the bastions (${this.bastionsLeft()} left)`;
    return `The Keep — Stage III: BURN THE KEEP (${Math.round(this.keep.hp / this.keep.maxHp * 100)}%)${this.lastStand ? ' · LAST STAND' : ''}`;
  }
  // ---- save / load
  snapshot() {
    const G = this.G;
    return { v: 1, seed: G.opts.seed, district: this.district, secured: this.secured, stage: this.stage, lastStand: this.lastStand, t: Math.round(G.t),
      cps: G.world.cps.map(c => [c.owner, +c.prog.toFixed(2), c.capturedAt ?? -1]), collapsed: G.world.buildings.filter(b => b.collapsed).map(b => b.id),
      keepHp: Math.round(this.keep.hp), stats: G.stats, savedAt: Date.now() };
  }
  save() { if (!this.enabled || this.G.coop?.isClient || this.G.over) return; try { localStorage.setItem(KEY, JSON.stringify(this.snapshot())); } catch (_) {} }
  static saved(seed) { try { const d = JSON.parse(localStorage.getItem(KEY) || 'null'); return d && d.v === 1 && d.seed === seed ? d : null; } catch (_) { return null; } }
  static clear() { try { localStorage.removeItem(KEY); } catch (_) {} }
  load(d) {
    const G = this.G, W = G.world;
    this.district = d.district; this.secured = d.secured; this.stage = d.stage; this.lastStand = d.lastStand; G.t = d.t || 0;
    d.cps.forEach(([o, p, at], i) => { const c = W.cps[i]; if (!c) return; c.owner = o; c.prog = p; c.capturedAt = at >= 0 ? Math.min(at, G.t) : undefined; W.colorCP(c); });
    for (const id of d.collapsed) { const b = W.buildings[id]; if (b && !b.collapsed) collapse(G, b, true); }
    if (d.keepHp) this.keep.hp = Math.min(this.keep.maxHp, d.keepHp);
    if (d.stats) Object.assign(G.stats, d.stats);
    // clear enemies standing in zones we hold, and put everyone at the latest checkpoint
    for (const u of G.units) if (u.team === 'enemy' && W.cps.some(c => c.owner === 'ally' && Math.hypot(u.x - c.x, u.z - c.z) < c.r + 15)) { u.state = 'dead'; u.deadT = 99; }
    G.keepShield = this.keepShielded();
  }
}
