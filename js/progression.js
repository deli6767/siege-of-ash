// Progression: XP for kills, captures, burning the city and revives -> levels -> permanent unlocks.
// Saved in localStorage so upgrades carry over between battles (?fresh=1 starts from zero).
// v0.4 rebalance: 50 levels on a steep curve (~51k XP total, roughly 10-12 full campaigns), lower XP per kill,
// diminishing XP for each building you burn in a match, unlocks spread from LV 3 to LV 50.
import { WEAPONS } from './player.js';

export const XP = { kill: 6, elite: 12, heavy: 20, sniper: 14, headshot: 2, capture: 60, building: 8, buildingMin: 1, buildingDecay: 0.96, keep: 300, revive: 15, victory: 250, district: 150, bastions: 120, tank: 60 };
export const UNLOCKS = [
  { lvl: 3, key: 'rifleDmg', name: 'Hollow-point rounds', desc: 'Rifle damage +20%' },
  { lvl: 6, key: 'maxHp', name: 'Body armour', desc: 'Max health 125' },
  { lvl: 9, key: 'flameRange', name: 'Pressurised tank', desc: 'Flamethrower range +30%' },
  { lvl: 12, key: 'strikeCd', name: 'Priority air support', desc: 'Airstrike cooldown 60s → 42s' },
  { lvl: 16, key: 'glMag', name: 'Drum magazine', desc: 'Grenade launcher 8 rounds, bigger blasts' },
  { lvl: 20, key: 'heliCd', name: 'Gunship crew chief', desc: 'Gunship cooldown 90s → 70s' },
  { lvl: 25, key: 'squad', name: 'Reinforced platoon', desc: '+8 allied soldiers in the field' },
  { lvl: 30, key: 'rifleMag', name: 'Extended mags', desc: 'Rifle magazine 30 → 40' },
  { lvl: 35, key: 'strikeTime', name: 'Drop tanks', desc: 'Airstrike flight time 22s → 30s' },
  { lvl: 40, key: 'heliTime', name: 'Aux fuel cells', desc: 'Gunship flight time 30s → 40s' },
  { lvl: 45, key: 'optics', name: 'Marksman optics', desc: 'Rifle ADS zoom 1.8× → 2.4×, steadier aim' },
  { lvl: 50, key: 'medic', name: 'Field medic', desc: 'Medkits heal fully, faster regen' },
];
export const MAX_LEVEL = 50;
export const xpFor = lvl => lvl <= 1 ? 0 : Math.round(12 * Math.pow(lvl - 1, 2.15)); // total XP needed to reach lvl (LV 50 ≈ 51.7k)
export const unlockAt = lvl => UNLOCKS.find(u => u.lvl === lvl) || null;
const SAVE_V = 2, OLD_RATE = 0.6; // v1 saves (10-level curve, ~1.7x richer XP) keep 60% of their XP on the new curve

export class Progression {
  constructor(G, fresh = false) {
    this.G = G; let d = null;
    try { if (!fresh) d = JSON.parse(localStorage.getItem('soa_prog') || 'null'); } catch (_) {}
    this.xp = d?.xp || 0; this.matchXp = 0; this.burnedThisMatch = 0;
    if (d && (d.v || 1) < SAVE_V) { // migrate an old save once
      const before = this.xp; this.xp = Math.round(before * OLD_RATE); this.migrated = { from: before, to: this.xp }; this.level = this.calcLevel(); this.save();
    }
    this.level = this.calcLevel();
  }
  calcLevel() { let l = 1; while (l < MAX_LEVEL && this.xp >= xpFor(l + 1)) l++; return l; }
  has(key) { const u = UNLOCKS.find(x => x.key === key); return !!u && this.level >= u.lvl; }
  // apply unlocks to the live game (call at start and on level-up)
  apply() {
    const G = this.G, p = G.player;
    WEAPONS[0].mag = this.has('rifleMag') ? 40 : 30;
    WEAPONS[2].mag = this.has('glMag') ? 8 : 6;
    WEAPONS[1].range = this.has('flameRange') ? 18 : 14;
    const mh = this.has('maxHp') ? 125 : 100; if (p) { if (mh > (p.maxHp || 100)) p.hp += mh - (p.maxHp || 100); p.maxHp = mh; }
    G.strikeCooldown = this.has('strikeCd') ? 42 : 60; G.strikeTime = this.has('strikeTime') ? 30 : 22;
    G.heliCooldown = this.has('heliCd') ? 70 : 90; G.heliTime = this.has('heliTime') ? 40 : 30;
    G.mods = { maxHp: mh, rifleDmg: this.has('rifleDmg') ? 1.2 : 1, glBlast: this.has('glMag') ? 1.25 : 1, medic: this.has('medic'), squad: this.has('squad') ? 8 : 0, adsZoom: this.has('optics') ? 2.4 : 1.8 };
  }
  // XP for a building you burned: full value for the first few, then each further one in the same match is worth less
  burnXp() { const n = this.burnedThisMatch++; return Math.max(XP.buildingMin, Math.round(XP.building * Math.pow(XP.buildingDecay, n))); }
  // co-op: XP is squad-wide. The host awards it and broadcasts every award; clients add the same amount to their own
  // saved profile (fromHost). Gameplay unlocks in a co-op match follow the host's level.
  add(n, why = '', fromHost = false) {
    if (!n) return; const G = this.G, before = this.level;
    if (G.coop?.isClient && !fromHost) return;
    if (G.coop?.isHost) G.coop.emitFx({ k: 'xp', n, why });
    this.xp += n; this.matchXp += n; this.level = this.calcLevel();
    G.hud.xpPop?.(n, why);
    if (this.level > before) {
      if (!G.coop?.isClient) this.apply();
      const u = unlockAt(this.level); G.msg(`LEVEL ${this.level}!` + (u ? ` Unlocked: ${u.name} — ${u.desc}` : ''), 'big'); G.audio.capture(true);
      G.stats.levelUps = (G.stats.levelUps || 0) + 1;
    }
    this.save();
  }
  applyAs(level) { const real = this.level; this.level = level; this.apply(); this.level = real; } // co-op client: use the host's unlocks
  save() { try { localStorage.setItem('soa_prog', JSON.stringify({ v: SAVE_V, xp: this.xp })); } catch (_) {} }
  progress() { if (this.level >= MAX_LEVEL) return 1; const a = xpFor(this.level), b = xpFor(this.level + 1); return (this.xp - a) / (b - a); }
  next() { return UNLOCKS.find(u => u.lvl > this.level) || null; }
}
