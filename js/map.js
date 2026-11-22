// Tactical map overlay (M): checkpoints, buildings, troops; click to order allied squads.
import { BOUNDS, KEEP_POS } from './world.js';

export const SQUADS = ['Alpha', 'Bravo', 'Charlie'];

export class TacMap {
  constructor(G) {
    this.G = G; this.el = document.getElementById('mapUI'); this.cv = document.getElementById('mapCanvas'); this.ctx = this.cv.getContext('2d');
    this.sel = -1; // -1 = all squads
    this.btns = document.getElementById('squadBtns');
    const mk = (label, i) => { const b = document.createElement('button'); b.textContent = label; b.dataset.i = i; b.onclick = e => { e.stopPropagation(); this.select(i); }; this.btns.appendChild(b); return b; };
    this.buttons = [mk('All squads [1]', -1), ...SQUADS.map((s, i) => mk(`${s} [${i + 2}]`, i))];
    const clr = document.createElement('button'); clr.textContent = 'Auto (clear orders)'; clr.className = 'clr'; clr.onclick = e => { e.stopPropagation(); this.clear(); }; this.btns.appendChild(clr);
    this.cv.addEventListener('pointerdown', e => { if (!G.mapOpen) return; e.preventDefault(); const r = this.cv.getBoundingClientRect(), w = this.toWorld((e.clientX - r.left) * this.cv.width / r.width, (e.clientY - r.top) * this.cv.height / r.height); if (e.button === 2) this.clear(); else this.order(w.x, w.z); });
    this.cv.addEventListener('contextmenu', e => e.preventDefault());
    document.getElementById('mapClose').onclick = () => G.toggleMap(false);
    this.select(-1);
  }
  select(i) { this.sel = i; this.buttons.forEach(b => b.classList.toggle('on', +b.dataset.i === i)); }
  order(x, z) {
    const G = this.G;
    if (G.coop?.isClient) { G.coop.clientOrder(this.sel, x, z); G.msg(`${this.sel < 0 ? 'All squads' : SQUADS[this.sel]}: order sent to host`, 'good'); G.audio.tone({ type: 'square', f: 880, dur: 0.06, vol: 0.12 }); return; }
    const list = this.sel < 0 ? [0, 1, 2] : [this.sel];
    for (const s of list) { G.squadOrders[s] = { x, z, t: G.t }; for (const u of G.units) if (u.team === 'ally' && u.squad === s) u.objT = 0; }
    G.msg(`${this.sel < 0 ? 'All squads' : SQUADS[this.sel]}: move/attack ordered`, 'good'); G.audio.tone({ type: 'square', f: 880, dur: 0.06, vol: 0.12 });
  }
  clear() { const G = this.G; if (G.coop?.isClient) { G.coop.clientClearOrders(this.sel); return; } const list = this.sel < 0 ? [0, 1, 2] : [this.sel]; for (const s of list) G.squadOrders[s] = null; for (const u of G.units) if (u.team === 'ally') u.objT = 0; G.msg('Squads on auto: capture nearest checkpoint', 'small'); }
  layout() {
    const W = innerWidth, H = innerHeight, bw = BOUNDS.x1 - BOUNDS.x0, bh = BOUNDS.z1 - BOUNDS.z0;
    const s = Math.min((W - 40) / bw, (H - 120) / bh); this.s = s; this.cv.width = Math.round(bw * s); this.cv.height = Math.round(bh * s);
  }
  toScreen(x, z) { return [(x - BOUNDS.x0) * this.s, (z - BOUNDS.z0) * this.s]; }
  toWorld(px, py) { return { x: px / this.s + BOUNDS.x0, z: py / this.s + BOUNDS.z0 }; }
  draw() {
    const G = this.G, c = this.ctx, s = this.s, W = G.world; if (!s) this.layout();
    c.fillStyle = '#1b1a14'; c.fillRect(0, 0, this.cv.width, this.cv.height);
    c.strokeStyle = '#2f2c24'; c.lineWidth = 10 * s;
    for (const n of W.nodes) for (const [j] of n.e) { const m = W.nodes[j]; const [a, b] = this.toScreen(n.x, n.z), [d, e] = this.toScreen(m.x, m.z); c.beginPath(); c.moveTo(a, b); c.lineTo(d, e); c.stroke(); }
    for (const b of W.buildings) {
      for (const bx of b.boxes) {
        const [x0, z0] = this.toScreen(bx.x0, bx.z0), [x1, z1] = this.toScreen(bx.x1, bx.z1);
        c.fillStyle = b.collapsed ? (b.ember > 0 ? '#3a1d10' : '#211c18') : b.burning ? `rgb(${200 + Math.random() * 55 | 0},${70 + b.fire * 30 | 0},20)` : b.isKeep ? '#8d8576' : '#6b6356';
        c.fillRect(x0, z0, x1 - x0, z1 - z0);
      }
    }
    for (const r of W.restocks) { const [x, y] = this.toScreen(r.x, r.z); c.fillStyle = r.cd > 0 ? '#335533' : '#4dff7a'; c.fillRect(x - 5, y - 1.5, 10, 3); c.fillRect(x - 1.5, y - 5, 3, 10); }
    for (const cp of W.cps) {
      const [x, y] = this.toScreen(cp.x, cp.z), col = cp.owner === 'ally' ? '#3d8bff' : cp.owner === 'enemy' ? '#e0362b' : '#cfcfcf';
      c.beginPath(); c.arc(x, y, 9 * s + 4, 0, 7); c.fillStyle = col + '44'; c.fill(); c.lineWidth = 2; c.strokeStyle = col; c.stroke();
      c.beginPath(); c.arc(x, y, 9 * s + 8, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.abs(cp.prog)); c.strokeStyle = cp.prog > 0 ? '#3d8bff' : '#e0362b'; c.lineWidth = 3; c.stroke();
      c.fillStyle = '#fff'; c.font = `bold ${Math.max(11, 12 * s)}px system-ui`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(cp.letter, x, y);
      c.font = '11px system-ui'; c.fillStyle = '#ddd'; c.fillText(cp.name, x, y + 9 * s + 18);
    }
    // medkits, artillery target circles, enemy tanks
    for (const k of W.medkits || []) { if (!k.alive) continue; const [x, y] = this.toScreen(k.x, k.z); c.fillStyle = '#fff'; c.fillRect(x - 3, y - 3, 6, 6); c.fillStyle = '#e02020'; c.fillRect(x - 1, y - 3, 2, 6); c.fillRect(x - 3, y - 1, 6, 2); }
    for (const m of G.combat.mortars) { if (m.car) continue; const [x, y] = this.toScreen(m.at.x, m.at.z); c.strokeStyle = `rgba(255,40,20,${0.5 + 0.5 * Math.abs(Math.sin(G.t * 10))})`; c.lineWidth = 2; c.beginPath(); c.arc(x, y, 10 * this.s * 0.9, 0, 7); c.stroke(); }
    if (G.tanks) for (const t of G.tanks.list) { const [x, y] = this.toScreen(t.x, t.z); c.save(); c.translate(x, y); c.rotate(-t.yaw); c.fillStyle = t.alive ? '#ff3b30' : '#553330'; c.fillRect(-5, -7, 10, 14); c.fillStyle = '#200'; c.fillRect(-1, -12, 2, 8); c.restore(); }
    for (const u of G.units) {
      if (u.state === 'dead') continue; const [x, y] = this.toScreen(u.x, u.z);
      c.fillStyle = u.state === 'downed' ? '#ffcc00' : u.team === 'ally' ? ['#7fb8ff', '#8fffd0', '#d0a0ff'][u.squad] : '#ff5a4a';
      c.beginPath(); c.arc(x, y, u.team === 'ally' ? 3 : 2.5, 0, 7); c.fill();
    }
    // orders
    SQUADS.forEach((n, i) => {
      const o = G.squadOrders[i]; if (!o) return; const [x, y] = this.toScreen(o.x, o.z), col = ['#7fb8ff', '#8fffd0', '#d0a0ff'][i];
      const mem = G.units.filter(u => u.team === 'ally' && u.squad === i && u.state === 'alive');
      if (mem.length) { const cx = mem.reduce((a, u) => a + u.x, 0) / mem.length, cz = mem.reduce((a, u) => a + u.z, 0) / mem.length; const [a, b] = this.toScreen(cx, cz); c.setLineDash([5, 5]); c.strokeStyle = col; c.lineWidth = 1.5; c.beginPath(); c.moveTo(a, b); c.lineTo(x, y); c.stroke(); c.setLineDash([]); }
      c.fillStyle = col; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - 16); c.lineTo(x + 11, y - 12); c.lineTo(x, y - 8); c.fill(); c.fillRect(x - 1, y - 16, 2, 16);
      c.font = 'bold 11px system-ui'; c.textAlign = 'left'; c.fillText(n, x + 4, y + 10);
    });
    // co-op teammates (slot colours; ✚ when downed)
    if (G.coop?.active) for (const o of Object.values(G.players)) {
      if (o.id === G.coop.myId) continue; const jt = o.mode === 'jet' && o.jet, [ox, oy] = this.toScreen(jt ? o.jet.x : o.x, jt ? o.jet.z : o.z), col = G.coop.slotColor(o.slot);
      c.save(); c.translate(ox, oy); c.rotate(-(jt ? o.jet.yaw : o.yaw)); c.fillStyle = col; c.strokeStyle = '#000'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 6); c.lineTo(0, 3); c.lineTo(-6, 6); c.closePath(); c.fill(); c.stroke(); c.restore();
      c.fillStyle = col; c.font = 'bold 11px system-ui'; c.textAlign = 'center'; c.fillText((o.downed ? '✚ ' : jt ? '✈ ' : '') + o.name, ox, oy - 12);
    }
    // player
    const p = G.player, [px, py] = this.toScreen(G.mode === 'jet' ? G.jet.s.x : p.x, G.mode === 'jet' ? G.jet.s.z : p.z);
    c.save(); c.translate(px, py); c.rotate(-p.yaw); c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, -9); c.lineTo(6, 6); c.lineTo(0, 3); c.lineTo(-6, 6); c.closePath(); c.fill(); c.restore();
    const [kx, ky] = this.toScreen(KEEP_POS.x, KEEP_POS.z); c.fillStyle = '#fff'; c.font = 'bold 12px system-ui'; c.textAlign = 'center'; c.fillText(W.keep.collapsed ? 'KEEP (DESTROYED)' : 'THE KEEP', kx, ky - 30 * s);
    // legend
    const ally = G.army.alive('ally'), en = G.army.alive('enemy');
    document.getElementById('mapStats').innerHTML = `<b style="color:#7fb8ff">Allies ${ally}</b> · <b style="color:#ff6a5a">Enemies ${en}</b> · City burned ${G.burnPct()}% · ${this.sel < 0 ? 'All squads' : SQUADS[this.sel]} selected — click map to order, right-click to clear`;
  }
}
