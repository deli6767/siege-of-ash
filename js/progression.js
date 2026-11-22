// Progression: XP for kills, captures, burning the city and revives -> levels -> permanent unlocks.
// Saved in localStorage so upgrades carry over between battles (?fresh=1 starts from zero).
import { WEAPONS } from './player.js';

export const XP = { kill: 10, elite: 25, heavy: 40, headshot: 5, capture: 100, building: 15, keep: 500, revive: 30, victory: 300 };
export const UNLOCKS = [
  null, null,
  { lvl: 2, key: 'rifleDmg', name: 'Hollow-point rounds', desc: 'Rifle damage +20%' },
  { lvl: 3, key: 'maxHp', name: 'Body armour', desc: 'Max health 125' },
  { lvl: 4, key: 'flameRange', name: 'Pressurised tank', desc: 'Flamethrower range +30%' },
  { lvl: 5, key: 'strikeCd', name: 'Priority air support', desc: 'Airstrike cooldown 60s → 42s' },
  { lvl: 6, key: 'glMag', name: 'Drum magazine', desc: 'Grenade launcher 8 rounds, bigger blasts' },
  { lvl: 7, key: 'squad', name: 'Reinforced platoon', desc: '+8 allied soldiers in the field' },
  { lvl: 8, key: 'rifleMag', name: 'Extended mags', desc: 'Rifle magazine 30 → 40' },
  { lvl: 9, key: 'strikeTime', name: 'Drop tanks', desc: 'Airstrike flight time 22s → 30s' },
  { lvl: 10, key: 'medic', name: 'Field medic', desc: 'Medkits heal fully, faster regen' },
];
export const MAX_LEVEL = 10;
export const xpFor = lvl => Math.round(120 * Math.pow(lvl - 1, 1.45)); // total XP needed to reach lvl

export class Progression {
  constructor(G, fresh = false) {
    this.G = G; let d = null;
    try { if (!fresh) d = JSON.parse(localStorage.getItem('soa_prog') || 'null'); } catch (_) {}
    this.xp = d?.xp || 0; this.matchXp = 0; this.level = this.calcLevel();
  }
  calcLevel() { let l = 1; while (l < MAX_LEVEL && this.xp >= xpFor(l + 1)) l++; return l; }
  has(key) { const u = UNLOCKS.find(x => x && x.key === key); return !!u && this.level >= u.lvl; }
  // apply unlocks to the live game (call at start and on level-up)
  apply() {
    const G = this.G, p = G.player;
    WEAPONS[0].mag = this.has('rifleMag') ? 40 : 30;
    WEAPONS[2].mag = this.has('glMag') ? 8 : 6;
    WEAPONS[1].range = this.has('flameRange') ? 18 : 14;
    const mh = this.has('maxHp') ? 125 : 100; if (p) { if (mh > (p.maxHp || 100)) p.hp += mh - (p.maxHp || 100); p.maxHp = mh; }
    G.strikeCooldown = this.has('strikeCd') ? 42 : 60; G.strikeTime = this.has('strikeTime') ? 30 : 22;
    G.mods = { maxHp: mh, rifleDmg: this.has('rifleDmg') ? 1.2 : 1, glBlast: this.has('glMag') ? 1.25 : 1, medic: this.has('medic'), squad: this.has('squad') ? 8 : 0 };
  }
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
      const u = UNLOCKS[this.level]; G.msg(`LEVEL ${this.level}!` + (u ? ` Unlocked: ${u.name} — ${u.desc}` : ''), 'big'); G.audio.capture(true);
      G.stats.levelUps = (G.stats.levelUps || 0) + 1;
    }
    this.save();
  }
  applyAs(level) { const real = this.level; this.level = level; this.apply(); this.level = real; } // co-op client: use the host's unlocks
  save() { try { localStorage.setItem('soa_prog', JSON.stringify({ xp: this.xp })); } catch (_) {} }
  progress() { if (this.level >= MAX_LEVEL) return 1; const a = xpFor(this.level), b = xpFor(this.level + 1); return (this.xp - a) / (b - a); }
  next() { return UNLOCKS[this.level + 1] || null; }
}
