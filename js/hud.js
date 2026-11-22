// DOM HUD: health, ammo, checkpoints bar, messages, progress bars, jet HUD, minimap compass.
import { WEAPONS } from './player.js';
import { STRIKE_TIME } from './jet.js';
import { UNLOCKS, MAX_LEVEL } from './progression.js';
const $ = id => document.getElementById(id);

export class HUD {
  constructor(G) {
    this.G = G; this.msgT = 0; this.hurtA = 0;
    this.cp = $('cpbar');
    G.world.cps.forEach(c => { const d = document.createElement('div'); d.className = 'cp'; d.innerHTML = `<span>${c.letter}</span><i></i>`; d.title = c.name; this.cp.appendChild(d); c.el = d; });
  }
  msg(text, kind = 'small') {
    const d = document.createElement('div'); d.className = 'm ' + kind; d.textContent = text; $('msgs').prepend(d);
    setTimeout(() => d.classList.add('fade'), kind === 'big' ? 3200 : 2200); setTimeout(() => d.remove(), kind === 'big' ? 4000 : 3000);
    while ($('msgs').children.length > 6) $('msgs').lastChild.remove();
  }
  xpPop(n, why) { const d = document.createElement('div'); d.textContent = `+${n} XP${why ? ' · ' + why : ''}`; $('xpPops').prepend(d); setTimeout(() => d.remove(), 1100); while ($('xpPops').children.length > 4) $('xpPops').lastChild.remove(); }
  alert(kind) { this.edgeT = kind === 'barrage' ? 3.2 : 1.2; }
  hurt(d) { this.hurtA = Math.min(1, this.hurtA + d / 25); }
  hitmark(head) { const h = $('hitmark'); h.className = head ? 'show head' : 'show'; clearTimeout(this.hmT); this.hmT = setTimeout(() => h.className = '', 120); }
  weaponChanged() { const p = this.G.player; document.querySelectorAll('#wsel div').forEach((d, i) => d.classList.toggle('on', i === p.weapon)); }
  setHeli(on) { $('heliHud').classList.toggle('hidden', !on); $('heliCross').classList.toggle('hidden', !on); document.body.classList.toggle('heli', on); }
  setJet(on) { $('jetHud').classList.toggle('hidden', !on); document.body.classList.toggle('jet', on); }
  update(dt) {
    const G = this.G, p = G.player, w = WEAPONS[p.weapon], a = p.ammo[p.weapon];
    const mh = p.maxHp || 100;
    $('hpfill').style.width = Math.max(0, p.hp / mh * 100) + '%'; $('hpfill').style.background = p.hp < 30 ? '#ff3b30' : p.hp < 60 ? '#ffb020' : '#4cd964';
    $('hpnum').textContent = Math.max(0, Math.ceil(p.hp));
    $('wname').textContent = w.name + (p.reloadT > 0 ? ' — RELOADING' : '');
    $('ammo').innerHTML = w.id === 'flame' ? `<b>${Math.ceil(a.mag)}</b><small>% fuel / ${Math.ceil(a.res)}</small>` : `<b>${a.mag}</b><small> / ${a.res}</small>`;
    const sc = p.strikeCd;
    $('strike').innerHTML = G.mode === 'jet' ? 'AIRSTRIKE ACTIVE' : sc > 0 ? `✈ AIRSTRIKE <b>${Math.ceil(sc)}s</b>` : '✈ AIRSTRIKE READY <kbd>4</kbd>/<kbd>T</kbd>';
    $('strike').classList.toggle('ready', sc <= 0 && G.mode !== 'jet');
    // gunship cooldown icon
    const hc = p.heliCd || 0, hcMax = G.heliCooldown || 90, hReady = hc <= 0 && G.mode !== 'heli';
    const ht = G.mode === 'heli' ? 'GUNSHIP ACTIVE' : hc > 0 ? `GUNSHIP <b>${Math.ceil(hc)}s</b>` : 'GUNSHIP READY <kbd>5</kbd>/<kbd>G</kbd>';
    if (ht !== this._ht) { $('heliCdTxt').innerHTML = ht; this._ht = ht; }
    $('heliCdBox').classList.toggle('ready', hReady); $('heliCdRing').style.width = (G.mode === 'heli' ? 100 : Math.max(0, 1 - hc / hcMax) * 100) + '%';
    if (G.mode === 'heli') { const s = G.heli.s; $('heliTime').style.width = Math.max(0, s.time / (G.heliTime || 30) * 100) + '%'; $('heliInfo').textContent = `${Math.ceil(Math.max(0, s.time))}s · ALT ${Math.round(s.y)}m · ${Math.round(Math.hypot(s.vx || 0, s.vz || 0) * 3.6)} km/h · rounds ${s.rounds} · rockets ${s.rockets}${s.rocketCd > 0 ? ` (reload ${s.rocketCd.toFixed(1)}s)` : ' READY'}`; }
    // aim-down-sights scope / reticle
    const ads = G.mode === 'play' && (p.adsK || 0) > 0.55, cls = ['rifle', 'flame', 'gl'][p.weapon];
    if (ads !== this._ads || cls !== this._adsCls) { this._ads = ads; this._adsCls = cls; $('adsScope').classList.toggle('hidden', !ads); $('adsScope').className = (ads ? '' : 'hidden ') + cls; document.body.classList.toggle('ads', ads); $('adsLabel').textContent = ads ? (cls === 'rifle' ? `${G.mods?.adsZoom || 1.8}× · steady` : cls === 'gl' ? 'arc + impact marker' : 'tight cone') : ''; }
    // the rest of the HUD (DOM-heavy) refreshes at ~15 Hz instead of every frame
    this.slowT = (this.slowT || 0) - dt; if (this.slowT > 0) return; this.slowT = 0.066; dt = 0.066;
    // XP / level
    const pg = G.prog; if (pg) { $('lvl').textContent = 'LV ' + pg.level; $('xpfill').style.width = (pg.progress() * 100) + '%'; const nx = pg.next(); $('xpnext').textContent = pg.level >= MAX_LEVEL ? 'MAX' : nx ? 'next: ' + nx.name : ''; }
    // enemy heavy weapons: tanks + artillery
    let th = '';
    const tanks = G.tanks ? G.tanks.list.filter(t => t.alive) : [];
    if (tanks.length) {
      let near = null, nd = 1e9; for (const t of tanks) { const d = Math.hypot(t.x - p.x, t.z - p.z); if (d < nd) { nd = d; near = t; } }
      const ang = Math.atan2(near.x - p.x, -(near.z - p.z)) * 180 / Math.PI, dir = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(((ang + 360) % 360) / 45) % 8];
      const aiming = tanks.some(t => t.aimT > 0 && (t.target === p || (G.coop?.isClient && Math.hypot(t.aimPt.x - p.x, t.aimPt.z - p.z) < 3)));
      th += `<div class="${aiming || nd < 40 ? 'hot' : ''}">▣ ENEMY TANKS <b>${tanks.length}</b> · nearest ${Math.round(nd)}m ${dir} · ${Math.round(near.hp / near.maxHp * 100)}%${aiming ? ' · <b>AIMING AT YOU!</b>' : ''}</div>`;
    }
    const bs = (G.combat.barrages || []).filter(b => b.t > 0);
    if (bs.length) { const b = bs[0]; th += `<div class="hot">☢ ARTILLERY on ${b.label} — impact in <b>${b.t.toFixed(1)}s</b></div>`; }
    if (th !== this._th) { $('threats').innerHTML = th; this._th = th; }
    const onMe = bs.find(b => b.label === 'you' || Math.hypot(b.target.x - p.x, b.target.z - p.z) < 30);
    $('barrage').classList.toggle('hidden', !onMe || G.mode !== 'play');
    if (onMe) $('barrageSub').textContent = `Impact in ${onMe.t.toFixed(1)}s — get out of the red circles!`;
    this.edgeT = Math.max(0, (this.edgeT || 0) - dt);
    const eo = (onMe && G.mode === 'play') ? 0.35 + Math.abs(Math.sin(G.t * 8)) * 0.45 : this.edgeT > 0 ? Math.abs(Math.sin(G.t * 8)) * 0.4 : 0;
    $('alertEdge').style.opacity = eo; $('alertEdge').style.display = eo > 0.01 ? '' : 'none';
    $('burnPct').textContent = G.burnPct() + '%';
    $('troops').innerHTML = `<b style="color:#8fc2ff">${G.army.alive('ally')}</b> vs <b style="color:#ff7a6a">${G.army.alive('enemy')}</b>`;
    for (const c of G.world.cps) {
      c.el.className = 'cp ' + c.owner + (c.contested ? ' contested' : '') + (G.campaign?.locked(c.id) ? ' locked' : '');
      c.el.querySelector('i').style.width = Math.abs(c.prog) * 100 + '%'; c.el.querySelector('i').style.background = c.prog > 0 ? '#3d8bff' : '#e0362b';
    }
    // objective
    let obj;
    const left = G.world.cps.filter(c => c.owner !== 'ally').length;
    if (G.world.keep.collapsed) obj = 'The keep has fallen!';
    else if (left) obj = `Capture checkpoints (${left} left) · Burn the city · Destroy the KEEP`;
    else obj = 'All checkpoints taken! Burn the KEEP!';
    const co = G.campaign?.objective(); if (co && !G.world.keep.collapsed) obj = co;
    else if (G.keepShield && !G.world.keep.collapsed) obj += ' <span class="dim">(Keep is fortified until Keep Gate is captured)</span>';
    $('objective').innerHTML = obj;
    // progress (capture / revive)
    const pr = $('prog'); let show = false;
    if (G.mode === 'play') {
      if (p.reviveTarget) { show = true; $('progLabel').textContent = 'REVIVING…'; $('progFill').style.width = (p.reviveT / 1.6 * 100) + '%'; $('progFill').style.background = '#4cd964'; }
      else if (G.playerCP) { const c = G.playerCP; show = true; $('progLabel').textContent = `${c.name.toUpperCase()} — ${c.owner === 'ally' ? (c.enemies ? 'DEFENDING' : 'SECURED') : c.allies > c.enemies ? 'CAPTURING' : c.enemies ? 'CONTESTED — clear enemies' : 'CAPTURING'}  (${c.allies} vs ${c.enemies})`; $('progFill').style.width = ((c.prog + 1) / 2 * 100) + '%'; $('progFill').style.background = c.prog > 0 ? '#3d8bff' : '#e0362b'; }
    }
    pr.classList.toggle('hidden', !show);
    const ic = k => G.uiIcons && G.uiIcons[k] ? `<img class="ico" src="${G.uiIcons[k]}">` : '';
    const hint = G.mode === 'play' && G.nearDowned && !p.reviveTarget ? ic('revive') + 'Hold E to revive ally' : '';
    if (hint !== this._hint) { $('hint').innerHTML = hint; this._hint = hint; }
    // damage vignette
    this.hurtA = Math.max(0, this.hurtA - dt * 1.2);
    const vo = Math.min(1, this.hurtA + (p.hp < 35 * (p.maxHp || 100) / 100 ? 0.35 + Math.sin(G.t * 6) * 0.1 : 0));
    if (vo !== this._vo) { $('vignette').style.opacity = vo; $('vignette').style.display = vo > 0.01 ? '' : 'none'; this._vo = vo; }
    if (G.mode === 'jet') { const s = G.jet.s; $('jetTime').style.width = (s.time / (G.strikeTime || STRIKE_TIME) * 100) + '%'; $('jetInfo').textContent = `${Math.ceil(s.time)}s · ALT ${Math.round(s.y)}m · ${Math.round(s.speed * 3.6)} km/h · bombs ${s.bombs} · missiles ${s.missiles}`; }
    // compass with checkpoint markers
    const cm = $('compass'); let html = '';
    for (const c of G.world.cps) {
      const ang = Math.atan2(-(c.x - p.x), -(c.z - p.z)); let d = ang - p.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) < 1.2) html += `<span class="${c.owner}" style="left:${50 - d / 1.2 * 50}%">${c.letter}<small>${Math.round(Math.hypot(c.x - p.x, c.z - p.z))}m</small></span>`;
    }
    if (G.tanks) for (const t of G.tanks.list) { if (!t.alive) continue; const ang = Math.atan2(-(t.x - p.x), -(t.z - p.z)); let d = ang - p.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); if (Math.abs(d) < 1.2) html += `<span class="tank" style="left:${50 - d / 1.2 * 50}%">▣<small>${Math.round(Math.hypot(t.x - p.x, t.z - p.z))}m</small></span>`; }
    // co-op teammates on the compass, in their slot colour
    if (G.coop?.active) for (const o of Object.values(G.players)) {
      if (o.id === G.coop.myId) continue; const ox = o.mode === 'jet' && o.jet ? o.jet.x : o.x, oz = o.mode === 'jet' && o.jet ? o.jet.z : o.z;
      const ang = Math.atan2(-(ox - p.x), -(oz - p.z)); let d = ang - p.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) < 1.2) html += `<span class="friend" style="left:${50 - d / 1.2 * 50}%;color:${G.coop.slotColor(o.slot)}">${o.downed ? '✚' : o.mode === 'jet' ? '✈' : '◆'}${o.name}<small>${Math.round(Math.hypot(ox - p.x, oz - p.z))}m</small></span>`;
    }
    cm.innerHTML = html;
  }
}
