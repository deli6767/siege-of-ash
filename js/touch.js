// Basic phone controls: left stick = move, drag right half = look, buttons for fire/weapons/etc.
export class Touch {
  constructor(G) {
    this.G = G; this.moveX = 0; this.moveY = 0; this.lookX = 0; this.lookY = 0; this.fire = false; this.alt = false; this.use = false; this.ads = false; this.down = false;
    this.active = matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).has('touch');
    if (!this.active) return;
    document.body.classList.add('touch');
    const el = document.getElementById('touch'); el.classList.remove('hidden');
    const stick = document.getElementById('stick'), knob = document.getElementById('knob');
    let sId = null, sx = 0, sy = 0, lId = null, lx = 0, ly = 0;
    const R = 50;
    addEventListener('touchstart', e => {
      for (const t of e.changedTouches) {
        if (t.target.closest && t.target.closest('.tbtn, #menu, #end, #mapUI, button')) continue;
        if (t.clientX < innerWidth * 0.4 && sId === null) { sId = t.identifier; sx = t.clientX; sy = t.clientY; stick.style.left = sx - 60 + 'px'; stick.style.top = sy - 60 + 'px'; stick.classList.add('on'); }
        else if (lId === null) { lId = t.identifier; lx = t.clientX; ly = t.clientY; }
      }
    }, { passive: true });
    addEventListener('touchmove', e => {
      for (const t of e.changedTouches) {
        if (t.identifier === sId) { let dx = t.clientX - sx, dy = t.clientY - sy; const d = Math.hypot(dx, dy); if (d > R) { dx *= R / d; dy *= R / d; } this.moveX = dx / R; this.moveY = -dy / R; knob.style.transform = `translate(${dx}px,${dy}px)`; }
        if (t.identifier === lId) { this.lookX += (t.clientX - lx) * 0.005; this.lookY += (t.clientY - ly) * 0.005; lx = t.clientX; ly = t.clientY; }
      }
    }, { passive: true });
    const end = e => { for (const t of e.changedTouches) { if (t.identifier === sId) { sId = null; this.moveX = this.moveY = 0; knob.style.transform = ''; stick.classList.remove('on'); } if (t.identifier === lId) lId = null; } };
    addEventListener('touchend', end); addEventListener('touchcancel', end);
    const hold = (id, key) => { const b = document.getElementById(id); b.addEventListener('touchstart', e => { e.preventDefault(); this[key] = true; }); b.addEventListener('touchend', e => { e.preventDefault(); this[key] = false; }); };
    hold('tFire', 'fire'); hold('tAlt', 'alt'); hold('tUse', 'use'); hold('tDown', 'down');
    const tap = (id, fn) => document.getElementById(id).addEventListener('touchstart', e => { e.preventDefault(); fn(); });
    tap('tWeap', () => { const p = G.player; G.pc.switchWeapon((p.weapon + 1) % 3); });
    tap('tReload', () => G.pc.reload());
    tap('tMap', () => G.toggleMap());
    tap('tJet', () => { if (G.mode === 'jet') G.jet.end(); else G.jet.call(); });
    tap('tHeli', () => { if (G.mode === 'heli') G.heli.end(); else G.heli.call(); });
    // AIM is a toggle on phones (holding a second finger while dragging to look is awkward)
    const aim = document.getElementById('tAim'); this.setAds = v => { this.ads = v; aim.classList.toggle('on', v); };
    tap('tAim', () => this.setAds(!this.ads));
    const jb = document.getElementById('tJump'); // hold = jump / (while downed) give up
    jb.addEventListener('touchstart', e => { e.preventDefault(); G.keys.add('Space'); });
    jb.addEventListener('touchend', e => { e.preventDefault(); G.keys.delete('Space'); });
  }
}
