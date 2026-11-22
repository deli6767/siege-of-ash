// DOM HUD: health, ammo, checkpoints bar, messages, progress bars, jet HUD, minimap compass.
import { WEAPONS } from './player.js';
import { STRIKE_TIME } from './jet.js';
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
  hurt(d) { this.hurtA = Math.min(1, this.hurtA + d / 25); }
  hitmark(head) { const h = $('hitmark'); h.className = head ? 'show head' : 'show'; clearTimeout(this.hmT); this.hmT = setTimeout(() => h.className = '', 120); }
  weaponChanged() { const p = this.G.player; document.querySelectorAll('#wsel div').forEach((d, i) => d.classList.toggle('on', i === p.weapon)); }
  setJet(on) { $('jetHud').classList.toggle('hidden', !on); document.body.classList.toggle('jet', on); }
  update(dt) {
    const G = this.G, p = G.player, w = WEAPONS[p.weapon], a = p.ammo[p.weapon];
    $('hpfill').style.width = Math.max(0, p.hp) + '%'; $('hpfill').style.background = p.hp < 30 ? '#ff3b30' : p.hp < 60 ? '#ffb020' : '#4cd964';
    $('hpnum').textContent = Math.max(0, Math.ceil(p.hp));
    $('wname').textContent = w.name + (p.reloadT > 0 ? ' — RELOADING' : '');
    $('ammo').innerHTML = w.id === 'flame' ? `<b>${Math.ceil(a.mag)}</b><small>% fuel / ${Math.ceil(a.res)}</small>` : `<b>${a.mag}</b><small> / ${a.res}</small>`;
    const sc = p.strikeCd;
    $('strike').innerHTML = G.mode === 'jet' ? 'AIRSTRIKE ACTIVE' : sc > 0 ? `✈ AIRSTRIKE <b>${Math.ceil(sc)}s</b>` : '✈ AIRSTRIKE READY <kbd>4</kbd>/<kbd>T</kbd>';
    $('strike').classList.toggle('ready', sc <= 0 && G.mode !== 'jet');
    $('burnPct').textContent = G.burnPct() + '%';
    $('troops').innerHTML = `<b style="color:#8fc2ff">${G.army.alive('ally')}</b> vs <b style="color:#ff7a6a">${G.army.alive('enemy')}</b>`;
    for (const c of G.world.cps) {
      c.el.className = 'cp ' + c.owner + (c.contested ? ' contested' : '');
      c.el.querySelector('i').style.width = Math.abs(c.prog) * 100 + '%'; c.el.querySelector('i').style.background = c.prog > 0 ? '#3d8bff' : '#e0362b';
    }
    // objective
    let obj;
    const left = G.world.cps.filter(c => c.owner !== 'ally').length;
    if (G.world.keep.collapsed) obj = 'The keep has fallen!';
    else if (left) obj = `Capture checkpoints (${left} left) · Burn the city · Destroy the KEEP`;
    else obj = 'All checkpoints taken! Burn the KEEP!';
    if (G.keepShield && !G.world.keep.collapsed) obj += ' <span class="dim">(Keep is fortified until Keep Gate is captured)</span>';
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
    $('vignette').style.opacity = Math.min(1, this.hurtA + (p.hp < 35 ? 0.35 + Math.sin(G.t * 6) * 0.1 : 0));
    if (G.mode === 'jet') { const s = G.jet.s; $('jetTime').style.width = (s.time / STRIKE_TIME * 100) + '%'; $('jetInfo').textContent = `${Math.ceil(s.time)}s · ALT ${Math.round(s.y)}m · ${Math.round(s.speed * 3.6)} km/h · bombs ${s.bombs} · missiles ${s.missiles}`; }
    // compass with checkpoint markers
    const cm = $('compass'); let html = '';
    for (const c of G.world.cps) {
      const ang = Math.atan2(-(c.x - p.x), -(c.z - p.z)); let d = ang - p.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) < 1.2) html += `<span class="${c.owner}" style="left:${50 - d / 1.2 * 50}%">${c.letter}<small>${Math.round(Math.hypot(c.x - p.x, c.z - p.z))}m</small></span>`;
    }
    cm.innerHTML = html;
  }
}
