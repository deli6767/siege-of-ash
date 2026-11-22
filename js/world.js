// City generation, buildings (damage / fire / spread / collapse), checkpoints,
// restock points, explosive barrels, spatial grid and navigation graph.
import * as THREE from 'three';
import { rng, segBox, boxDistXZ, canvasTex, rand } from './util.js';

export const CELL = 32, ST = 5, IMIN = -4, IMAX = 4, JMIN = -6, JMAX = 4;
export const TOWN = { x0: IMIN * CELL, x1: IMAX * CELL, z0: JMIN * CELL, z1: JMAX * CELL };
export const BOUNDS = { x0: -200, x1: 200, z0: -275, z1: 215 };
export const KEEP_POS = { x: 0, z: -238 };

// Checkpoints: id 0 is the allied camp. Enemy holds the rest at start.
export const CP_DEFS = [
  { name: 'Camp', letter: '★', x: 0, z: 172, owner: 'ally' },
  { name: 'Market', letter: 'A', x: 0, z: 64, owner: 'enemy' },
  { name: 'Mill', letter: 'B', x: -96, z: 32, owner: 'enemy' },
  { name: 'Foundry', letter: 'C', x: 96, z: 0, owner: 'enemy' },
  { name: 'Chapel', letter: 'D', x: -32, z: -64, owner: 'enemy' },
  { name: 'Barracks', letter: 'E', x: 64, z: -128, owner: 'enemy' },
  { name: 'Keep Gate', letter: 'F', x: 0, z: -206, owner: 'enemy' },
];
const RESTOCK_DEFS = [[14, 166], [-32, 96], [64, 64], [-128, -32], [32, -32], [-64, -128], [96, -160], [-32, -192]];

// ---------- textures
function facadeTex() {
  return canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#e8e0d2'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) { const v = 200 + Math.random() * 50 | 0; x.fillStyle = `rgba(${v},${v - 8},${v - 20},0.35)`; x.fillRect(Math.random() * w, Math.random() * h, 2, 2); }
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      const X = c * 64 + 20, Y = r * 64 + 14;
      x.fillStyle = '#8b7b68'; x.fillRect(X - 3, Y - 3, 30, 40);
      x.fillStyle = '#1c2026'; x.fillRect(X, Y, 24, 34);
      x.fillStyle = '#5e4a38'; x.fillRect(X + 11, Y, 2, 34); x.fillRect(X, Y + 15, 24, 2);
      x.fillStyle = '#a89580'; x.fillRect(X - 5, Y + 36, 34, 4);
    }
    x.fillStyle = 'rgba(80,60,40,0.25)'; for (let r = 1; r <= 4; r++) x.fillRect(0, r * 64 - 4, w, 4);
  });
}
function facadeEmis() {
  return canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
    for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
      if (Math.random() < 0.45) continue;
      const X = c * 64 + 20, Y = r * 64 + 14, g = x.createLinearGradient(X, Y, X, Y + 34);
      g.addColorStop(0, '#ffcf7a'); g.addColorStop(1, '#ff8a2a'); x.fillStyle = g; x.fillRect(X, Y, 24, 34);
      x.fillStyle = '#000'; x.fillRect(X + 11, Y, 2, 34); x.fillRect(X, Y + 15, 24, 2);
    }
  });
}
function stoneTex() {
  return canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#7d7468'; x.fillRect(0, 0, w, h);
    for (let r = 0; r < 16; r++) for (let c = 0; c < 8; c++) {
      const v = 95 + Math.random() * 40 | 0; x.fillStyle = `rgb(${v},${v - 6},${v - 14})`;
      x.fillRect(c * 32 + (r % 2) * 16 + 1, r * 16 + 1, 30, 14);
    }
  });
}
function groundTex() {
  return canvasTex(512, 512, (x, w, h) => {
    x.fillStyle = '#3d3a2a'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 9000; i++) { const g = 40 + Math.random() * 40 | 0; x.fillStyle = `rgba(${g + 10},${g + 8},${g - 10},0.5)`; x.fillRect(Math.random() * w, Math.random() * h, 3, 3); }
    for (let i = 0; i < 60; i++) { x.fillStyle = 'rgba(30,26,18,0.25)'; x.beginPath(); x.arc(Math.random() * w, Math.random() * h, 10 + Math.random() * 40, 0, 7); x.fill(); }
  });
}
function cobbleTex() {
  return canvasTex(256, 256, (x, w, h) => {
    x.fillStyle = '#3a3630'; x.fillRect(0, 0, w, h);
    for (let r = 0; r < 16; r++) for (let c = 0; c < 16; c++) {
      const v = 70 + Math.random() * 35 | 0; x.fillStyle = `rgb(${v},${v - 4},${v - 10})`;
      x.beginPath(); x.ellipse(c * 16 + 8 + (r % 2) * 4, r * 16 + 8, 7, 6, 0, 0, 7); x.fill();
    }
  });
}
const tex = (c, rx = 1, ry = 1) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; };

const PALETTE = ['#c9b79c', '#b8a58a', '#a89a86', '#d3c4a6', '#9c8f7e', '#b49c80', '#c4a88f', '#a7a294'];
const ROOF = ['#6b2f22', '#5a3326', '#4a3b33', '#7a3a26'];

export class World {
  constructor(scene, seed = 7, quality = 1) {
    this.scene = scene; this.R = rng(seed); this.q = quality;
    this.buildings = []; this.cps = []; this.restocks = []; this.barrels = [];
    this.grid = new Map(); this.GS = 16;
    this.facade = tex(facadeTex()); this.emis = tex(facadeEmis()); this.emis.colorSpace = THREE.SRGBColorSpace;
    this.stone = tex(stoneTex());
    this.buildGround(); this.buildCity(); this.buildKeep(); this.indexGrid(); this.buildNeighbors();
    this.buildCheckpoints(); this.buildRestocks(); this.buildBarrels(); this.buildScenery(); this.buildNav();
    this.totalBuildings = this.buildings.length;
  }
  buildGround() {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.MeshLambertMaterial({ map: tex(groundTex(), 60, 60) }));
    g.rotation.x = -Math.PI / 2; g.receiveShadow = true; this.scene.add(g); this.groundMesh = g;
    this.rubbleMat = new THREE.MeshLambertMaterial({ color: 0x2a241f });
    const cob = tex(cobbleTex(), 1, 1), mat = new THREE.MeshLambertMaterial({ map: cob, polygonOffset: true, polygonOffsetFactor: -1 });
    for (let i = IMIN; i <= IMAX; i++) { // N-S streets
      const L = TOWN.z1 - TOWN.z0 + ST * 2, m = new THREE.Mesh(new THREE.PlaneGeometry(ST * 2, L), mat.clone());
      m.material.map = cob.clone(); m.material.map.repeat.set(1, L / 10); m.material.map.needsUpdate = true;
      m.rotation.x = -Math.PI / 2; m.position.set(i * CELL, 0.02, (TOWN.z0 + TOWN.z1) / 2); m.receiveShadow = true; this.scene.add(m); (this.streets = this.streets || []).push([m, 1, L / 10]);
    }
    for (let j = JMIN; j <= JMAX; j++) {
      const L = TOWN.x1 - TOWN.x0 + ST * 2, m = new THREE.Mesh(new THREE.PlaneGeometry(L, ST * 2), mat.clone());
      m.material.map = cob.clone(); m.material.map.repeat.set(L / 10, 1); m.material.map.needsUpdate = true;
      m.rotation.x = -Math.PI / 2; m.position.set(0, 0.025, j * CELL); m.receiveShadow = true; this.scene.add(m); this.streets.push([m, L / 10, 1]);
    }
    // road from camp and to keep
    const road = (x, z, w, l) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, l), new THREE.MeshLambertMaterial({ color: 0x6a6256 })); m.rotation.x = -Math.PI / 2; m.position.set(x, 0.015, z); m.receiveShadow = true; this.scene.add(m); this.streets.push([m, 1, l / 10]); };
    road(0, (TOWN.z1 + 180) / 2, 10, 180 - TOWN.z1); road(0, (TOWN.z0 + KEEP_POS.z + 13) / 2, 12, TOWN.z0 - KEEP_POS.z - 13);
  }
  setStreetImage(im) {
    const base = new THREE.Texture(im); base.needsUpdate = true; base.wrapS = base.wrapT = THREE.RepeatWrapping; base.colorSpace = THREE.SRGBColorSpace; base.anisotropy = 4;
    for (const [m, rx, ry] of this.streets) { const t = base.clone(); t.needsUpdate = true; t.repeat.set(rx, ry); m.material.map = t; m.material.color.set(0xb8b0a8); m.material.needsUpdate = true; }
  }
  // Composite Greg's tileable wall textures under our window layout (24 x 20 world units per tile, 4 units per texture tile).
  applyFacades(walls, burnt) {
    const mk = (bg) => {
      const c = document.createElement('canvas'); c.width = c.height = 1024; const x = c.getContext('2d');
      const tw = 1024 / 6, th = 1024 / 5; for (let i = 0; i < 6; i++) for (let j = 0; j < 5; j++) x.drawImage(bg, i * tw, j * th, tw + 1, th + 1);
      for (let r = 0; r < 4; r++) for (let q = 0; q < 4; q++) {
        const X = q * 256 + 80, Y = r * 256 + 56;
        x.fillStyle = 'rgba(70,58,46,0.9)'; x.fillRect(X - 12, Y - 12, 120, 160);
        x.fillStyle = '#15181d'; x.fillRect(X, Y, 96, 136);
        x.fillStyle = '#4a3a2c'; x.fillRect(X + 44, Y, 8, 136); x.fillRect(X, Y + 60, 96, 8);
        x.fillStyle = 'rgba(150,135,115,0.95)'; x.fillRect(X - 20, Y + 144, 136, 16);
      }
      x.fillStyle = 'rgba(40,30,20,0.35)'; for (let r = 1; r <= 4; r++) x.fillRect(0, r * 256 - 14, 1024, 14);
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
    };
    const A = walls.map(mk), Bt = burnt.map(b => b ? mk(b) : null);
    for (const b of this.buildings) {
      if (b.isKeep) continue; const v = b.id % A.length, wall = b.mats[0];
      wall.map = A[v]; wall.needsUpdate = true; b.base.lerp(new THREE.Color(1, 1, 1), 0.55); wall.color.copy(b.base); b.burntMap = Bt[v] || null;
    }
  }
  addBuilding(x0, z0, x1, z1, h, opts = {}) {
    const R = this.R, w = x1 - x0, d = z1 - z0;
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.attributes.uv;
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
      const k = f * 4 + v; const span = f < 2 ? d : w;
      if (f === 2 || f === 3) uv.setXY(k, 0.01, 0.01); else uv.setXY(k, uv.getX(k) * span / 24, uv.getY(k) * h / 20);
    }
    const base = new THREE.Color(opts.color || PALETTE[(R() * PALETTE.length) | 0]);
    const wall = new THREE.MeshLambertMaterial({ map: opts.map || this.facade, color: base.clone(), emissiveMap: opts.noEmis ? null : this.emis, emissive: new THREE.Color(1, 0.75, 0.45), emissiveIntensity: opts.noEmis ? 0 : 0.35 });
    const roofM = new THREE.MeshLambertMaterial({ color: new THREE.Color(opts.roofColor || '#3b342d') });
    const mesh = new THREE.Mesh(geo, [wall, wall, roofM, roofM, wall, wall]);
    mesh.position.y = h / 2; mesh.castShadow = true; mesh.receiveShadow = true;
    const group = new THREE.Group(); group.position.set((x0 + x1) / 2, 0, (z0 + z1) / 2); group.add(mesh);
    const mats = [wall, roofM];
    if (!opts.flat && R() < 0.55) {
      const rc = new THREE.MeshLambertMaterial({ color: ROOF[(R() * ROOF.length) | 0] }); mats.push(rc);
      const rh = Math.min(w, d) * 0.45;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4), rc);
      roof.scale.set(w, rh, d); roof.position.y = h + rh / 2; roof.castShadow = true; group.add(roof);
    } else if (!opts.flat && R() < 0.5) {
      const ch = new THREE.Mesh(new THREE.BoxGeometry(1.2, 3, 1.2), roofM); ch.position.set((R() - 0.5) * w * 0.6, h + 1.5, (R() - 0.5) * d * 0.6); ch.castShadow = true; group.add(ch);
    }
    this.scene.add(group);
    const maxHp = opts.hp || (40 + w * d * h * 0.02);
    const b = {
      id: this.buildings.length, group, mats, base, x: (x0 + x1) / 2, z: (z0 + z1) / 2, w, d, h,
      boxes: [{ x0, x1, z0, z1, y0: 0, y1: h }], hp: maxHp, maxHp, heat: 0, burning: false, fire: 0, char: 0,
      collapsed: false, collapseT: 0, ember: 0, neighbors: [], isKeep: !!opts.keep, rubble: null, emitAcc: 0, lastHitBy: null,
    };
    this.buildings.push(b); return b;
  }
  buildCity() {
    const R = this.R;
    for (let i = IMIN; i < IMAX; i++) for (let j = JMIN; j < JMAX; j++) {
      const bx0 = i * CELL + ST, bz0 = j * CELL + ST, S = CELL - 2 * ST; // 22
      const north = (JMAX - j) / (JMAX - JMIN); // taller toward the keep
      const H = () => 6 + R() * 9 + north * 9 + (R() < 0.1 ? 8 : 0);
      const r = R(), ins = () => R() * 1.2;
      if (r < 0.06) { // small plaza with a fountain-ish block
        const m = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.5, 1.2, 12), new THREE.MeshLambertMaterial({ color: 0x77705f })); m.position.set(bx0 + S / 2, 0.6, bz0 + S / 2); m.receiveShadow = m.castShadow = true; this.scene.add(m);
        continue;
      }
      if (r < 0.3) { const a = ins(); this.addBuilding(bx0 + a, bz0 + a, bx0 + S - a, bz0 + S - a, H()); }
      else if (r < 0.65) {
        const cut = S * (0.35 + R() * 0.3), gap = 1.6;
        if (R() < 0.5) { this.addBuilding(bx0 + ins(), bz0 + ins(), bx0 + cut - gap / 2, bz0 + S - ins(), H()); this.addBuilding(bx0 + cut + gap / 2, bz0 + ins(), bx0 + S - ins(), bz0 + S - ins(), H()); }
        else { this.addBuilding(bx0 + ins(), bz0 + ins(), bx0 + S - ins(), bz0 + cut - gap / 2, H()); this.addBuilding(bx0 + ins(), bz0 + cut + gap / 2, bx0 + S - ins(), bz0 + S - ins(), H()); }
      } else {
        const g = 1.6, c1 = S * (0.4 + R() * 0.2), c2 = S * (0.4 + R() * 0.2);
        this.addBuilding(bx0, bz0, bx0 + c1 - g / 2, bz0 + c2 - g / 2, H());
        this.addBuilding(bx0 + c1 + g / 2, bz0, bx0 + S, bz0 + c2 - g / 2, H());
        this.addBuilding(bx0, bz0 + c2 + g / 2, bx0 + c1 - g / 2, bz0 + S, H());
        this.addBuilding(bx0 + c1 + g / 2, bz0 + c2 + g / 2, bx0 + S, bz0 + S, H());
      }
    }
  }
  buildKeep() {
    const { x, z } = KEEP_POS, W = 44, D = 26, H = 24;
    const k = this.addBuilding(x - W / 2, z - D / 2, x + W / 2, z + D / 2, H, { keep: true, map: this.stone, color: '#b0a898', noEmis: true, flat: true, hp: 1400 });
    k.mats[0].map = this.stone.clone(); k.mats[0].map.repeat.set(3, 2); k.mats[0].map.needsUpdate = true;
    const stoneM = k.mats[0], roofM = new THREE.MeshLambertMaterial({ color: 0x3a2a24 }); k.mats.push(roofM);
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(4.2, 4.6, H + 10, 14), stoneM); t.position.set(dx * W / 2, (H + 10) / 2, dz * D / 2); t.castShadow = t.receiveShadow = true; k.group.add(t);
      const c = new THREE.Mesh(new THREE.ConeGeometry(5.2, 8, 14), roofM); c.position.set(dx * W / 2, H + 14, dz * D / 2); c.castShadow = true; k.group.add(c);
      k.boxes.push({ x0: x + dx * W / 2 - 4.4, x1: x + dx * W / 2 + 4.4, z0: z + dz * D / 2 - 4.4, z1: z + dz * D / 2 + 4.4, y0: 0, y1: H + 10 });
    }
    const mer = new THREE.BoxGeometry(2, 2, 2);
    for (let i = -9; i <= 9; i++) for (const s of [-1, 1]) { const m = new THREE.Mesh(mer, stoneM); m.position.set(i * 2.2, H + 1, s * (D / 2 - 1)); m.castShadow = true; k.group.add(m); }
    const gate = new THREE.Mesh(new THREE.BoxGeometry(8, 10, 1), new THREE.MeshLambertMaterial({ color: 0x2b1c12 })); gate.position.set(0, 5, D / 2 + 0.1); k.group.add(gate);
    // banners
    const ban = new THREE.MeshLambertMaterial({ color: 0x8a1414, side: THREE.DoubleSide });
    for (const bx of [-10, 10]) { const b = new THREE.Mesh(new THREE.PlaneGeometry(4, 10), ban); b.position.set(bx, 14, D / 2 + 0.15); k.group.add(b); }
    this.keep = k;
    // walls around keep courtyard (decor, low, not blocking paths in front)
    const wallM = stoneM;
    for (const [wx, wz, ww, wd] of [[-40, -238, 4, 50], [40, -238, 4, 50], [0, -262, 84, 4]]) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww, 7, wd), wallM); m.position.set(wx, 3.5, wz); m.castShadow = m.receiveShadow = true; this.scene.add(m);
      this.walls = this.walls || []; this.walls.push({ x0: wx - ww / 2, x1: wx + ww / 2, z0: wz - wd / 2, z1: wz + wd / 2, y0: 0, y1: 7 });
    }
  }
  // ---- spatial grid (buildings + static walls)
  cellKey(cx, cz) { return cx * 10007 + cz; }
  indexGrid() {
    this.statics = (this.walls || []).map(b => ({ boxes: [b], collapsed: false, static: true }));
    const all = [...this.buildings, ...this.statics];
    for (const b of all) for (const bx of b.boxes) {
      for (let cx = Math.floor(bx.x0 / this.GS); cx <= Math.floor(bx.x1 / this.GS); cx++)
        for (let cz = Math.floor(bx.z0 / this.GS); cz <= Math.floor(bx.z1 / this.GS); cz++) {
          const k = this.cellKey(cx, cz); let a = this.grid.get(k); if (!a) this.grid.set(k, a = []); if (!a.includes(b)) a.push(b);
        }
    }
  }
  query(x0, z0, x1, z1) {
    const out = new Set();
    for (let cx = Math.floor(Math.min(x0, x1) / this.GS); cx <= Math.floor(Math.max(x0, x1) / this.GS); cx++)
      for (let cz = Math.floor(Math.min(z0, z1) / this.GS); cz <= Math.floor(Math.max(z0, z1) / this.GS); cz++) {
        const a = this.grid.get(this.cellKey(cx, cz)); if (a) for (const b of a) out.add(b);
      }
    return out;
  }
  // First solid hit along segment a->b. Returns {t, b} or null.
  raycast(ax, ay, az, bx, by, bz, pad = 0) {
    const dx = bx - ax, dy = by - ay, dz = bz - az; let best = null;
    for (const B of this.query(ax - pad, az - pad, bx + pad, bz + pad)) {
      if (B.collapsed) continue;
      for (const box of B.boxes) { const t = segBox(ax, ay, az, dx, dy, dz, box, pad); if (t >= 0 && (!best || t < best.t)) best = { t, b: B }; }
    }
    return best;
  }
  los(ax, ay, az, bx, by, bz) { return !this.raycast(ax, ay, az, bx, by, bz); }
  // Push a circle (x,z,r) out of solids. Returns [x,z].
  pushOut(x, z, r, y = 1) {
    for (const B of this.query(x - r, z - r, x + r, z + r)) {
      if (B.collapsed) continue;
      for (const b of B.boxes) {
        if (y > b.y1) continue;
        const cx = Math.max(b.x0, Math.min(x, b.x1)), cz = Math.max(b.z0, Math.min(z, b.z1));
        let dx = x - cx, dz = z - cz; const d2 = dx * dx + dz * dz;
        if (d2 < r * r) {
          if (d2 > 1e-6) { const d = Math.sqrt(d2), p = r - d; x += dx / d * p; z += dz / d * p; }
          else { // inside: push to nearest edge
            const e = [x - b.x0, b.x1 - x, z - b.z0, b.z1 - z], m = Math.min(...e), i = e.indexOf(m);
            if (i === 0) x = b.x0 - r; else if (i === 1) x = b.x1 + r; else if (i === 2) z = b.z0 - r; else z = b.z1 + r;
          }
        }
      }
    }
    x = Math.max(BOUNDS.x0, Math.min(BOUNDS.x1, x)); z = Math.max(BOUNDS.z0, Math.min(BOUNDS.z1, z));
    return [x, z];
  }
  buildNeighbors() {
    const B = this.buildings;
    for (let i = 0; i < B.length; i++) for (let j = i + 1; j < B.length; j++) {
      const a = B[i].boxes[0], b = B[j].boxes[0];
      const gx = Math.max(a.x0 - b.x1, b.x0 - a.x1, 0), gz = Math.max(a.z0 - b.z1, b.z0 - a.z1, 0), g = Math.hypot(gx, gz);
      if (g < 12) { const w = 1 - g / 12; B[i].neighbors.push([B[j], w]); B[j].neighbors.push([B[i], w]); }
    }
  }
  buildCheckpoints() {
    const ringG = new THREE.RingGeometry(8.6, 9.4, 48).rotateX(-Math.PI / 2);
    const discG = new THREE.CircleGeometry(9, 48).rotateX(-Math.PI / 2);
    const poleG = new THREE.CylinderGeometry(0.12, 0.12, 9, 6), flagG = new THREE.PlaneGeometry(3.2, 2);
    flagG.translate(1.6, 0, 0);
    const sandG = new THREE.BoxGeometry(2.4, 1, 1), sandM = new THREE.MeshLambertMaterial({ color: 0x8c7a55 });
    CP_DEFS.forEach((d, i) => {
      const g = new THREE.Group(); g.position.set(d.x, 0, d.z);
      const ringM = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9 });
      const discM = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, depthWrite: false });
      const ring = new THREE.Mesh(ringG, ringM); ring.position.y = 0.06; g.add(ring);
      const disc = new THREE.Mesh(discG, discM); disc.position.y = 0.05; g.add(disc);
      const pole = new THREE.Mesh(poleG, new THREE.MeshLambertMaterial({ color: 0x777777 })); pole.position.y = 4.5; pole.castShadow = true; g.add(pole);
      const flagM = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide, emissive: 0x000000 });
      const flag = new THREE.Mesh(flagG, flagM); flag.position.y = 8; g.add(flag);
      for (let s = 0; s < 6; s++) { const a = s / 6 * Math.PI * 2 + 0.4, m = new THREE.Mesh(sandG, sandM); m.position.set(Math.cos(a) * 6.5, 0.5, Math.sin(a) * 6.5); m.rotation.y = -a + Math.PI / 2; m.castShadow = m.receiveShadow = true; g.add(m); }
      this.scene.add(g);
      const cp = { id: i, ...d, r: 9, prog: d.owner === 'ally' ? 1 : -1, group: g, ring, disc, flag, flagM, ringM, discM, contested: false, allies: 0, enemies: 0, lostAt: -99 };
      this.cps.push(cp); this.colorCP(cp);
    });
  }
  colorCP(cp) {
    const c = cp.owner === 'ally' ? 0x3d8bff : cp.owner === 'enemy' ? 0xe0362b : 0xcfcfcf;
    cp.ringM.color.setHex(c); cp.discM.color.setHex(c); cp.flagM.color.setHex(c); cp.flagM.emissive.setHex(c).multiplyScalar(0.35);
  }
  buildRestocks() {
    const crateM = new THREE.MeshLambertMaterial({ color: 0x4f5b2c }), crateG = new THREE.BoxGeometry(1.4, 1, 1);
    const beamM = new THREE.MeshBasicMaterial({ color: 0x55ff88, transparent: true, opacity: 0.25, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const [x, z] of RESTOCK_DEFS) {
      const g = new THREE.Group(); g.position.set(x, 0, z);
      for (let i = 0; i < 3; i++) { const m = new THREE.Mesh(crateG, crateM); m.position.set((i - 1) * 1.5, 0.5, 0); m.castShadow = true; g.add(m); }
      const top = new THREE.Mesh(crateG, crateM); top.position.set(0, 1.5, 0); top.rotation.y = 0.3; g.add(top);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 30, 16, 1, true), beamM); beam.position.y = 15; g.add(beam);
      this.scene.add(g); this.restocks.push({ x, z, cd: 0, group: g, beam });
    }
  }
  buildBarrels() {
    const R = this.R, geo = new THREE.CylinderGeometry(0.5, 0.5, 1.3, 10), mat = new THREE.MeshLambertMaterial({ color: 0xb3261e, emissive: 0x220000 });
    for (let n = 0; n < 60; n++) {
      const vertical = R() < 0.5, line = (vertical ? IMIN + (R() * (IMAX - IMIN + 1) | 0) : JMIN + (R() * (JMAX - JMIN + 1) | 0)) * CELL;
      const along = vertical ? TOWN.z0 + R() * (TOWN.z1 - TOWN.z0) : TOWN.x0 + R() * (TOWN.x1 - TOWN.x0);
      const side = (R() < 0.5 ? -1 : 1) * 3.9;
      const x = vertical ? line + side : along, z = vertical ? along : line + side;
      if (this.cpsNear(x, z, 12)) continue;
      const m = new THREE.Mesh(geo, mat); m.position.set(x, 0.65, z); m.castShadow = true; this.scene.add(m);
      this.barrels.push({ x, y: 0.65, z, hp: 25, alive: true, mesh: m });
    }
  }
  cpsNear(x, z, r) { return this.cps.some(c => Math.hypot(c.x - x, c.z - z) < r); }
  buildScenery() {
    const R = this.R, trunk = new THREE.MeshLambertMaterial({ color: 0x3b2a1c }), leaf = new THREE.MeshLambertMaterial({ color: 0x2f3b22 });
    const tg = new THREE.CylinderGeometry(0.3, 0.45, 3, 6), lg = new THREE.ConeGeometry(2.4, 6, 7);
    for (let n = 0; n < 160; n++) {
      const x = (R() - 0.5) * 520, z = (R() - 0.5) * 620 - 20;
      if (x > TOWN.x0 - 14 && x < TOWN.x1 + 14 && z > TOWN.z0 - 80 && z < TOWN.z1 + 14) continue;
      if (Math.abs(x) < 14 && z > TOWN.z1) continue;
      const g = new THREE.Group(); g.position.set(x, 0, z); const s = 0.8 + R() * 0.8; g.scale.setScalar(s);
      const t = new THREE.Mesh(tg, trunk); t.position.y = 1.5; g.add(t); const l = new THREE.Mesh(lg, leaf); l.position.y = 5.5; l.castShadow = true; g.add(l);
      this.scene.add(g);
    }
    // allied camp tents
    const tentM = new THREE.MeshLambertMaterial({ color: 0x55603a });
    for (const [x, z] of [[-14, 180], [14, 182], [-20, 166], [22, 168]]) { const t = new THREE.Mesh(new THREE.ConeGeometry(4, 4, 4), tentM); t.position.set(x, 2, z); t.rotation.y = 0.78; t.castShadow = true; this.scene.add(t); }
  }
  // ---- navigation: nodes at street intersections + special points; edges = clear LOS
  buildNav() {
    const N = [];
    for (let i = IMIN; i <= IMAX; i++) for (let j = JMIN; j <= JMAX; j++) N.push({ x: i * CELL, z: j * CELL });
    for (const c of CP_DEFS) if (!N.some(n => n.x === c.x && n.z === c.z)) N.push({ x: c.x, z: c.z });
    N.push({ x: 0, z: TOWN.z1 + 20 }, { x: 0, z: TOWN.z0 - 8 }, { x: -30, z: -206 }, { x: 30, z: -206 }, { x: 0, z: KEEP_POS.z + 20 });
    for (const n of N) n.e = [];
    for (let a = 0; a < N.length; a++) for (let b = a + 1; b < N.length; b++) {
      const d = Math.hypot(N[a].x - N[b].x, N[a].z - N[b].z);
      if (d > 70) continue;
      if (this.navClear(N[a].x, N[a].z, N[b].x, N[b].z)) { N[a].e.push([b, d]); N[b].e.push([a, d]); }
    }
    this.nodes = N;
  }
  navClear(ax, az, bx, bz) { return !this.raycast(ax, 1, az, bx, 1, bz, 0.9); }
  nearestNode(x, z) {
    const N = this.nodes, idx = N.map((n, i) => [i, (n.x - x) ** 2 + (n.z - z) ** 2]).sort((a, b) => a[1] - b[1]);
    for (let k = 0; k < Math.min(6, idx.length); k++) if (this.navClear(x, z, N[idx[k][0]].x, N[idx[k][0]].z)) return idx[k][0];
    return idx[0][0];
  }
  findPath(ax, az, bx, bz) {
    if (this.navClear(ax, az, bx, bz)) return [{ x: bx, z: bz }];
    const N = this.nodes, s = this.nearestNode(ax, az), g = this.nearestNode(bx, bz);
    const dist = new Map([[s, 0]]), prev = new Map(), open = [s], closed = new Set();
    const h = i => Math.hypot(N[i].x - N[g].x, N[i].z - N[g].z);
    while (open.length) {
      let bi = 0; for (let k = 1; k < open.length; k++) if (dist.get(open[k]) + h(open[k]) < dist.get(open[bi]) + h(open[bi])) bi = k;
      const c = open.splice(bi, 1)[0]; if (c === g) break; closed.add(c);
      for (const [n, w] of N[c].e) {
        if (closed.has(n)) continue; const nd = dist.get(c) + w;
        if (!dist.has(n) || nd < dist.get(n)) { dist.set(n, nd); prev.set(n, c); if (!open.includes(n)) open.push(n); }
      }
    }
    const path = [{ x: bx, z: bz }]; let c = g;
    while (c !== undefined) { path.unshift({ x: N[c].x, z: N[c].z }); if (c === s) break; c = prev.get(c); }
    return path;
  }
}
