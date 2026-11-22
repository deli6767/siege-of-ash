// City generation, buildings (damage / fire / spread / collapse), checkpoints,
// restock points, explosive barrels, spatial grid and navigation graph.
import * as THREE from 'three';
import { rng, segBox, boxDistXZ, canvasTex, rand, mergeColored } from './util.js';

export const CELL = 32, ST = 5, IMIN = -6, IMAX = 6, JMIN = -8, JMAX = 5;
export const TOWN = { x0: IMIN * CELL, x1: IMAX * CELL, z0: JMIN * CELL, z1: JMAX * CELL };
export const BOUNDS = { x0: -262, x1: 262, z0: -345, z1: 268 };
export const KEEP_POS = { x: 0, z: -302 };
export const KEEP_FRONT = KEEP_POS.z + 22; // open ground in front of the keep gate
export const KEEP_HOME = 'keep';           // unit.home value for keep defenders

// Checkpoints: id 0 is the allied camp. Enemy holds the rest at start.
export const CP_DEFS = [
  { name: 'Camp', letter: '★', x: 0, z: 222, owner: 'ally' },
  { name: 'Market', letter: 'A', x: 0, z: 128, owner: 'enemy' },
  { name: 'Mill', letter: 'B', x: -128, z: 96, owner: 'enemy' },
  { name: 'Foundry', letter: 'C', x: 128, z: 64, owner: 'enemy' },
  { name: 'Square', letter: 'D', x: 0, z: 0, owner: 'enemy' },
  { name: 'Chapel', letter: 'E', x: -128, z: -64, owner: 'enemy' },
  { name: 'Docks', letter: 'F', x: 160, z: -96, owner: 'enemy' },
  { name: 'Barracks', letter: 'G', x: -32, z: -192, owner: 'enemy' },
  { name: 'Keep Gate', letter: 'H', x: 0, z: -270, owner: 'enemy', gate: true },
];
export const GATE_ID = CP_DEFS.findIndex(c => c.gate);
const RESTOCK_DEFS = [[14, 216], [-60, 164], [68, 100], [-156, 36], [36, 36], [164, 4], [-60, -28], [100, -60], [-156, -124], [36, -124], [132, -188], [-92, -220], [36, -252]];
const SIGNS = ['BAKERY', 'TAVERN', 'HOTEL', 'PHARMACY', 'CAFE', 'BANK', 'GARAGE', 'BUTCHER', 'POST', 'CINEMA', 'HARDWARE', 'BARBER'];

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

const AWNING_COLS = [0x8a2a22, 0x2a5a3a, 0x2a3a6a, 0x8a6a22, 0x5a2a5a];
const PALETTE = ['#c9b79c', '#b8a58a', '#a89a86', '#d3c4a6', '#9c8f7e', '#b49c80', '#c4a88f', '#a7a294'];
const ROOF = ['#6b2f22', '#5a3326', '#4a3b33', '#7a3a26'];

export class World {
  constructor(scene, seed = 7, quality = 1) {
    this.scene = scene; this.R = rng(seed); this.q = quality;
    this.buildings = []; this.cps = []; this.restocks = []; this.barrels = []; this.plazas = []; this.medkits = []; this.cars = [];
    this.grid = new Map(); this.GS = 16;
    this.facade = tex(facadeTex()); this.emis = tex(facadeEmis()); this.emis.colorSpace = THREE.SRGBColorSpace;
    this.stone = tex(stoneTex());
    this.buildGround(); this.buildCity(); this.buildKeep(); this.indexGrid(); this.buildNeighbors();
    this.buildCheckpoints(); this.buildRestocks(); this.buildBarrels(); this.buildScenery(); this.buildProps(); this.buildMedkits(); this.buildNav();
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
    road(0, (TOWN.z1 + CP_DEFS[0].z + 8) / 2, 10, CP_DEFS[0].z + 8 - TOWN.z1); road(0, (TOWN.z0 + KEEP_POS.z + 13) / 2, 12, TOWN.z0 - KEEP_POS.z - 13);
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
    const R = this.R, w = x1 - x0, d = z1 - z0, hq = this.q > 0.6 && !opts.keep;
    const geo = new THREE.BoxGeometry(w, h, d);
    const uv = geo.attributes.uv;
    for (let f = 0; f < 6; f++) for (let v = 0; v < 4; v++) {
      const k = f * 4 + v; const span = f < 2 ? d : w;
      if (f === 2 || f === 3) uv.setXY(k, 0.01, 0.01); else uv.setXY(k, uv.getX(k) * span / 24, uv.getY(k) * h / 20);
    }
    const base = new THREE.Color(opts.color || PALETTE[(R() * PALETTE.length) | 0]);
    const wall = new THREE.MeshLambertMaterial({ map: opts.map || this.facade, color: base.clone(), emissiveMap: opts.noEmis ? null : this.emis, emissive: new THREE.Color(1, 0.75, 0.45), emissiveIntensity: opts.noEmis ? 0 : 0.35 });
    const roofM = new THREE.MeshLambertMaterial({ color: new THREE.Color(opts.roofColor || '#3b342d') });
    geo.clearGroups(); // one draw call per building shell (roof faces sample a plain corner of the facade; a roof slab sits on top)
    const mesh = new THREE.Mesh(geo, wall);
    mesh.position.y = h / 2; mesh.castShadow = true; mesh.receiveShadow = true;
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
    const group = new THREE.Group(); group.position.set(cx, 0, cz); group.add(mesh);
    const mats = [wall, roofM];
    // ---- details merged into ONE vertex-coloured mesh per building (roof, balconies, door, chimneys, parapet, AC units)
    const parts = [], M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), V = new THREE.Vector3(), Sc = new THREE.Vector3();
    const put = (g, x, y, z, color, ry = 0, sx = 1, sy = 1, sz = 1) => { E.set(0, ry, 0); Q.setFromEuler(E); M.compose(V.set(x, y, z), Q, Sc.set(sx, sy, sz)); parts.push({ geo: g.clone().applyMatrix4(M), color: new THREE.Color(color) }); };
    const BOX = this._box || (this._box = new THREE.BoxGeometry(1, 1, 1));
    const roofType = opts.flat ? 'flat' : (() => { const r = R(); return r < 0.32 ? 'hip' : r < 0.6 ? 'gable' : 'flat'; })();
    const roofCol = ROOF[(R() * ROOF.length) | 0];
    put(BOX, 0, h + 0.03, 0, opts.roofColor || (opts.keep ? '#4a4038' : '#3b342d'), 0, w + 0.02, 0.08, d + 0.02);
    if (roofType === 'hip') {
      const rh = Math.min(w, d) * 0.42;
      put(this._hip || (this._hip = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1).rotateY(Math.PI / 4)), 0, h + rh / 2, 0, roofCol, 0, w + 0.6, rh, d + 0.6);
    } else if (roofType === 'gable') {
      // triangular prism along the long side
      const along = w >= d, L = (along ? w : d) + 0.6, span = (along ? d : w) + 0.8, rh = span * 0.38;
      const pr = this._prism || (this._prism = (() => { const g = new THREE.CylinderGeometry(1, 1, 1, 3, 1); g.rotateZ(Math.PI / 2); g.rotateX(Math.PI / 6 + Math.PI); return g; })());
      put(pr, 0, h + rh * 0.5 - 0.02, 0, roofCol, along ? 0 : Math.PI / 2, L, rh * 1.0, span * 0.58);
      if (hq) for (const sgn of [-1, 1]) put(BOX, along ? sgn * (L / 2 - 0.3) : 0, h + rh * 0.3, along ? 0 : sgn * (L / 2 - 0.3), base.clone().multiplyScalar(0.85), 0, along ? 0.3 : span - 1, rh * 0.6, along ? span - 1 : 0.3);
    } else {
      // flat roof: parapet + AC units / water tower
      const pc = base.clone().multiplyScalar(0.7);
      put(BOX, 0, h + 0.4, d / 2 - 0.15, pc, 0, w, 0.8, 0.3); put(BOX, 0, h + 0.4, -d / 2 + 0.15, pc, 0, w, 0.8, 0.3);
      put(BOX, w / 2 - 0.15, h + 0.4, 0, pc, 0, 0.3, 0.8, d); put(BOX, -w / 2 + 0.15, h + 0.4, 0, pc, 0, 0.3, 0.8, d);
      if (hq) {
        if (R() < 0.3 && w > 8 && d > 8) { const tw = this._tank || (this._tank = new THREE.CylinderGeometry(1.4, 1.4, 2.6, 10)); const tx = (R() - 0.5) * w * 0.4, tz = (R() - 0.5) * d * 0.4; put(tw, tx, h + 3.6, tz, 0x5a4636); for (const [a, b2] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put(BOX, tx + a, h + 1.2, tz + b2, 0x3a3028, 0, 0.18, 2.4, 0.18); put(this._cone || (this._cone = new THREE.ConeGeometry(1.5, 1, 10)), tx, h + 5.4, tz, 0x3a3028); }
        for (let i = 0, n = R() * 3 | 0; i < n; i++) put(BOX, (R() - 0.5) * (w - 3), h + 0.5, (R() - 0.5) * (d - 3), 0x8a8c8e, 0, 1.6, 1, 1.2);
      }
    }
    if (R() < 0.5) put(BOX, (R() - 0.5) * w * 0.6, h + (roofType === 'flat' ? 1.5 : Math.min(w, d) * 0.35), (R() - 0.5) * d * 0.6, 0x6a3a2a, 0, 1.1, 3, 1.1);
    // faces: [normal axis, sign, span, centreOffset->world fn] with windows every 6 units from the texture's left edge
    const floors = Math.floor(h / 5);
    const faces = [
      { nx: 0, nz: 1, span: w, pos: k => [x0 + k - cx, d / 2] },   // +z, u runs x0 -> x1
      { nx: 0, nz: -1, span: w, pos: k => [x1 - k - cx, -d / 2] }, // -z, u runs x1 -> x0
      { nx: 1, nz: 0, span: d, pos: k => [w / 2, z1 - k - cz] },   // +x, u runs z1 -> z0
      { nx: -1, nz: 0, span: d, pos: k => [-w / 2, z0 + k - cz] }, // -x, u runs z0 -> z1
    ];
    let signFace = null;
    if (hq) for (const f of faces) {
      const bays = Math.floor(f.span / 6), ry = Math.atan2(f.nx, f.nz);
      // ground floor door (in the middle bay)
      if (bays >= 1 && R() < 0.7) { const k = (Math.floor(bays / 2)) * 6 + 3, [px, pz] = f.pos(k); put(BOX, px + f.nx * 0.05, 1.2, pz + f.nz * 0.05, 0x3a2416, ry, 1.4, 2.4, 0.2); if (!signFace && R() < 0.45) signFace = { f, k, ry }; }
      if (floors < 2 || R() < 0.35) continue;
      const balc = R() < 0.5;
      for (let fl = 1; fl < floors; fl++) for (let bi = 0; bi < bays; bi++) {
        if (R() < (balc ? 0.45 : 0.75)) continue;
        const k = bi * 6 + 3, [px, pz] = f.pos(k), y = fl * 5 + 1.05;
        if (balc) { // slab + railing
          put(BOX, px + f.nx * 0.45, y, pz + f.nz * 0.45, 0x4a4038, ry, 3.2, 0.18, 0.9);
          put(BOX, px + f.nx * 0.88, y + 0.5, pz + f.nz * 0.88, 0x2a2622, ry, 3.2, 0.8, 0.06);
        } else put(BOX, px + f.nx * 0.18, y + 3.1, pz + f.nz * 0.18, roofCol, ry, 2.4, 0.15, 0.45); // window awning lip
      }
    }
    // shop awning: merged into the detail mesh below (was its own draw call)
    let signFaceAw = null;
    if (signFace && this.signMats) { const { f, k, ry } = signFace, [px, pz] = f.pos(k); E.set(0.3, ry, 0, 'YXZ'); Q.setFromEuler(E); M.compose(V.set(px + f.nx * 0.8, 2.6, pz + f.nz * 0.8), Q, Sc.set(4, 0.12, 1.6)); parts.push({ geo: BOX.clone().applyMatrix4(M), color: new THREE.Color(AWNING_COLS[(R() * AWNING_COLS.length) | 0]) }); signFaceAw = true; E.order = 'XYZ'; }
    if (parts.length) {
      const extraM = new THREE.MeshLambertMaterial({ vertexColors: true, color: 0xffffff }); mats.push(extraM);
      const extra = new THREE.Mesh(mergeColored(THREE, parts), extraM); extra.castShadow = true; extra.receiveShadow = true; group.add(extra); group.userData.extra = extra;
    }
    // shop sign + awning on the ground floor
    if (signFace && this.signMats) {
      const { f, k, ry } = signFace, [px, pz] = f.pos(k), sm = this.signMats[(R() * this.signMats.length) | 0];
      const sign = new THREE.Mesh(this._signG || (this._signG = new THREE.PlaneGeometry(3.6, 0.9)), sm); sign.position.set(px + f.nx * 0.12, 3.05, pz + f.nz * 0.12); sign.rotation.y = ry; group.add(sign); group.userData.sign = sign;
    }
    this.scene.add(group);
    const maxHp = opts.hp || (40 + w * d * h * 0.02);
    const b = {
      id: this.buildings.length, group, mats, base, x: cx, z: cz, w, d, h,
      boxes: [{ x0, x1, z0, z1, y0: 0, y1: h }], hp: maxHp, maxHp, heat: 0, burning: false, fire: 0, char: 0,
      collapsed: false, collapseT: 0, ember: 0, neighbors: [], isKeep: !!opts.keep, rubble: null, emitAcc: 0, lastHitBy: null,
    };
    this.buildings.push(b); return b;
  }
  makeSignMats() {
    this.signMats = SIGNS.map((t, i) => {
      const c = canvasTex(256, 64, (x, W, H) => { const hue = (i * 47) % 360; x.fillStyle = `hsl(${hue},45%,22%)`; x.fillRect(0, 0, W, H); x.strokeStyle = `hsl(${hue},60%,70%)`; x.lineWidth = 4; x.strokeRect(4, 4, W - 8, H - 8); x.fillStyle = '#f3e4c0'; x.font = 'bold 34px Georgia, serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, W / 2, H / 2 + 2); });
      const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace; return new THREE.MeshLambertMaterial({ map: tx, emissive: 0x332211, emissiveMap: tx, emissiveIntensity: 0.3 });
    });
    this.awningMats = [0x8a2a22, 0x2a5a3a, 0x2a3a6a, 0x8a6a22, 0x5a2a5a].map(c => new THREE.MeshLambertMaterial({ color: c }));
  }
  buildCity() {
    const R = this.R; if (this.q > 0.6) this.makeSignMats();
    for (let i = IMIN; i < IMAX; i++) for (let j = JMIN; j < JMAX; j++) {
      const bx0 = i * CELL + ST, bz0 = j * CELL + ST, S = CELL - 2 * ST; // 22
      const north = (JMAX - j) / (JMAX - JMIN); // taller toward the keep
      const H = () => 5 * Math.max(1, Math.min(5, Math.round(1 + R() * 2.2 + north * 2 + (R() < 0.1 ? 1.5 : 0)))) + 0.8;
      const r = R(), ins = () => R() * 1.2;
      if (r < 0.06 || this.cpsNearDef(bx0 + S / 2, bz0 + S / 2, 4)) { // small plaza with a fountain
        const m = new THREE.Mesh(new THREE.CylinderGeometry(3, 3.5, 1.2, 12), new THREE.MeshLambertMaterial({ color: 0x77705f })); m.position.set(bx0 + S / 2, 0.6, bz0 + S / 2); m.receiveShadow = m.castShadow = true; this.scene.add(m);
        this.plazas.push([bx0 + S / 2, bz0 + S / 2]);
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
    for (const [wx, wz, ww, wd] of [[-40, z, 4, 50], [40, z, 4, 50], [0, z - 24, 84, 4]]) {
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
  // perf: dedupe with a per-call stamp instead of allocating a Set; rays walk only the grid cells they cross (DDA)
  query(x0, z0, x1, z1) {
    const out = [], st = ++this._stamp || (this._stamp = 1);
    for (let cx = Math.floor(Math.min(x0, x1) / this.GS); cx <= Math.floor(Math.max(x0, x1) / this.GS); cx++)
      for (let cz = Math.floor(Math.min(z0, z1) / this.GS); cz <= Math.floor(Math.max(z0, z1) / this.GS); cz++) {
        const a = this.grid.get(this.cellKey(cx, cz)); if (a) for (const b of a) if (b._st !== st) { b._st = st; out.push(b); }
      }
    return out;
  }
  // visit every grid cell the segment a->b passes through (2D DDA), testing each building once. stopAtFirst = LOS mode.
  _ray(ax, ay, az, bx, by, bz, pad, stopAtFirst) {
    const dx = bx - ax, dy = by - ay, dz = bz - az; let best = null;
    if (pad > 0) { // padded rays (nav checks) keep the simple rectangle query
      for (const B of this.query(ax - pad, az - pad, bx + pad, bz + pad)) { if (B.collapsed) continue; for (const box of B.boxes) { const t = segBox(ax, ay, az, dx, dy, dz, box, pad); if (t >= 0 && (!best || t < best.t)) { best = { t, b: B }; if (stopAtFirst) return best; } } }
      return best;
    }
    const GS = this.GS, st = ++this._stamp || (this._stamp = 1);
    let cx = Math.floor(ax / GS), cz = Math.floor(az / GS); const ex = Math.floor(bx / GS), ez = Math.floor(bz / GS);
    const sx = dx > 0 ? 1 : -1, sz = dz > 0 ? 1 : -1;
    const tdx = dx !== 0 ? Math.abs(GS / dx) : Infinity, tdz = dz !== 0 ? Math.abs(GS / dz) : Infinity;
    let tmx = dx !== 0 ? ((sx > 0 ? (cx + 1) * GS - ax : ax - cx * GS) / Math.abs(dx)) : Infinity;
    let tmz = dz !== 0 ? ((sz > 0 ? (cz + 1) * GS - az : az - cz * GS) / Math.abs(dz)) : Infinity;
    for (let guard = 0; guard < 400; guard++) {
      const a = this.grid.get(this.cellKey(cx, cz));
      if (a) for (const B of a) {
        if (B._st === st) continue; B._st = st; if (B.collapsed) continue;
        for (const box of B.boxes) { const t = segBox(ax, ay, az, dx, dy, dz, box, 0); if (t >= 0 && (!best || t < best.t)) { best = { t, b: B }; if (stopAtFirst) return best; } }
      }
      const cellEnd = Math.min(tmx, tmz);
      if (best && best.t <= cellEnd) return best; // nothing further along can be nearer
      if (cx === ex && cz === ez) break; if (cellEnd > 1) break;
      if (tmx < tmz) { tmx += tdx; cx += sx; } else { tmz += tdz; cz += sz; }
    }
    return best;
  }
  // First solid hit along segment a->b. Returns {t, b} or null.
  raycast(ax, ay, az, bx, by, bz, pad = 0) { return this._ray(ax, ay, az, bx, by, bz, pad, false); }
  los(ax, ay, az, bx, by, bz) { return !this._ray(ax, ay, az, bx, by, bz, 0, true); }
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
      const sandParts = []; for (let s = 0; s < 6; s++) { const a = s / 6 * Math.PI * 2 + 0.4; sandParts.push({ geo: sandG.clone().rotateY(-a + Math.PI / 2).translate(Math.cos(a) * 6.5, 0.5, Math.sin(a) * 6.5), color: sandM.color }); }
      const sb = new THREE.Mesh(mergeColored(THREE, sandParts), sandM); sb.castShadow = sb.receiveShadow = true; g.add(sb);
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
      const cp = [0, 1, 2].map(i => ({ geo: crateG.clone().translate((i - 1) * 1.5, 0.5, 0), color: crateM.color })); cp.push({ geo: crateG.clone().rotateY(0.3).translate(0, 1.5, 0), color: crateM.color });
      const cm = new THREE.Mesh(mergeColored(THREE, cp), crateM); cm.castShadow = true; g.add(cm);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 30, 16, 1, true), beamM); beam.position.y = 15; g.add(beam);
      this.scene.add(g); this.restocks.push({ x, z, cd: 0, group: g, beam });
    }
  }
  buildBarrels() {
    const R = this.R, geo = new THREE.CylinderGeometry(0.5, 0.5, 1.3, 10), mat = new THREE.MeshLambertMaterial({ color: 0xb3261e, emissive: 0x220000 });
    const im = this.barrelMesh = new THREE.InstancedMesh(geo, mat, 110); im.castShadow = true; im.count = 0; this.scene.add(im);
    const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let n = 0; n < 110; n++) {
      const vertical = R() < 0.5, line = (vertical ? IMIN + (R() * (IMAX - IMIN + 1) | 0) : JMIN + (R() * (JMAX - JMIN + 1) | 0)) * CELL;
      const along = vertical ? TOWN.z0 + R() * (TOWN.z1 - TOWN.z0) : TOWN.x0 + R() * (TOWN.x1 - TOWN.x0);
      const side = (R() < 0.5 ? -1 : 1) * 3.9;
      const x = vertical ? line + side : along, z = vertical ? along : line + side;
      if (this.cpsNear(x, z, 12)) continue;
      const idx = im.count++, M = new THREE.Matrix4().makeTranslation(x, 0.65, z); im.setMatrixAt(idx, M);
      const m = { _v: true, get visible() { return this._v; }, set visible(v) { if (v === this._v) return; this._v = v; im.setMatrixAt(idx, v ? M : ZERO); im.instanceMatrix.needsUpdate = true; } };
      this.barrels.push({ x, y: 0.65, z, hp: 25, alive: true, mesh: m });
    }
  }
  cpsNearDef(x, z, r) { return CP_DEFS.some(c => Math.hypot(c.x - x, c.z - z) < r); }
  cpsNear(x, z, r) { return this.cps.some(c => Math.hypot(c.x - x, c.z - z) < r); }
  buildScenery() {
    const R = this.R, trunk = new THREE.MeshLambertMaterial({ color: 0x3b2a1c }), leaf = new THREE.MeshLambertMaterial({ color: 0x2f3b22 });
    const tg = new THREE.CylinderGeometry(0.3, 0.45, 3, 6), lg = new THREE.ConeGeometry(2.4, 6, 7), trees = [];
    for (let n = 0; n < 220; n++) {
      const x = (R() - 0.5) * 700, z = (R() - 0.5) * 800 - 30;
      if (x > TOWN.x0 - 14 && x < TOWN.x1 + 14 && z > TOWN.z0 - 80 && z < TOWN.z1 + 14) continue;
      if (Math.abs(x) < 14 && z > TOWN.z1) continue;
      const s = 0.8 + R() * 0.8; trees.push([x, z, s]);
    }
    const tm = new THREE.InstancedMesh(tg, trunk, trees.length), lm = new THREE.InstancedMesh(lg, leaf, trees.length), M = new THREE.Matrix4(), Sv = new THREE.Vector3(), Pv = new THREE.Vector3(), Qi = new THREE.Quaternion();
    trees.forEach(([x, z, s], i) => { Sv.set(s, s, s); tm.setMatrixAt(i, M.compose(Pv.set(x, 1.5 * s, z), Qi, Sv)); lm.setMatrixAt(i, M.compose(Pv.set(x, 5.5 * s, z), Qi, Sv)); });
    lm.castShadow = true; this.scene.add(tm, lm); this.treeMeshes = [tm, lm];
    // allied camp tents
    const tentM = new THREE.MeshLambertMaterial({ color: 0x55603a });
    const cz0 = CP_DEFS[0].z; for (const [x, z] of [[-14, cz0 + 8], [14, cz0 + 10], [-20, cz0 - 6], [22, cz0 - 4]]) { const t = new THREE.Mesh(new THREE.ConeGeometry(4, 4, 4), tentM); t.position.set(x, 2, z); t.rotation.y = 0.78; t.castShadow = true; this.scene.add(t); }
  }

  // ---- street props: instanced cars, lamp posts, sandbag walls, crates (decorative, scorch when blasted)
  buildProps() {
    const R = this.R, C = (h) => new THREE.Color(h);
    const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
    const carG = mergeColored(THREE, [
      { geo: box(1.9, 0.75, 4.2, 0, 0.65, 0), color: C(0xffffff) },
      { geo: box(1.7, 0.6, 2.1, 0, 1.3, -0.2), color: C(0xdddddd) },
      { geo: box(1.72, 0.45, 2.0, 0, 1.32, -0.2), color: C(0x223040) },
      ...[[-0.9, 1.3], [0.9, 1.3], [-0.9, -1.3], [0.9, -1.3]].map(([x, z]) => ({ geo: new THREE.CylinderGeometry(0.36, 0.36, 0.3, 10).rotateZ(Math.PI / 2).translate(x, 0.36, z), color: C(0x151515) })),
      { geo: box(0.4, 0.15, 0.05, -0.6, 0.75, 2.11), color: C(0xffeeaa) }, { geo: box(0.4, 0.15, 0.05, 0.6, 0.75, 2.11), color: C(0xffeeaa) },
    ]);
    const spots = [];
    for (let n = 0; n < 150 && spots.length < 70; n++) {
      const vertical = R() < 0.5, line = (vertical ? IMIN + (R() * (IMAX - IMIN + 1) | 0) : JMIN + (R() * (JMAX - JMIN + 1) | 0)) * CELL;
      const span = vertical ? [TOWN.z0, TOWN.z1] : [TOWN.x0, TOWN.x1];
      let along = span[0] + R() * (span[1] - span[0]);
      const cellOff = ((along % CELL) + CELL) % CELL; if (cellOff < 8 || cellOff > CELL - 8) continue; // keep intersections clear
      const side = (R() < 0.5 ? -1 : 1) * 3.4, x = vertical ? line + side : along, z = vertical ? along : line + side;
      if (this.cpsNearDef(x, z, 14) || spots.some(p => Math.hypot(p.x - x, p.z - z) < 6)) continue;
      spots.push({ x, z, ry: (vertical ? 0 : Math.PI / 2) + (R() < 0.5 ? 0 : Math.PI) + (R() - 0.5) * 0.25, wreck: R() < 0.35 });
    }
    const carM = new THREE.MeshLambertMaterial({ vertexColors: true });
    const cars = new THREE.InstancedMesh(carG, carM, spots.length); cars.castShadow = this.q > 0; cars.receiveShadow = true;
    const PAL = [0x7a2a22, 0x3b4c63, 0x5d6a4a, 0xb8b0a0, 0x2c2c2c, 0x8a6a2a, 0x46556b, 0x6b3f5a];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    spots.forEach((p, i) => {
      q.setFromAxisAngle(up, p.ry); m4.compose(new THREE.Vector3(p.x, 0, p.z), q, one); cars.setMatrixAt(i, m4);
      cars.setColorAt(i, C(p.wreck ? 0x2a2522 : PAL[i % PAL.length])); this.cars.push({ x: p.x, z: p.z, i, burnt: p.wreck, hp: 60 });
    });
    this.scene.add(cars); this.carMesh = cars;
    // lamp posts along N-S streets
    const lampG = mergeColored(THREE, [
      { geo: new THREE.CylinderGeometry(0.09, 0.13, 5.2, 6).translate(0, 2.6, 0), color: C(0x2a2a2a) },
      { geo: box(0.9, 0.08, 0.08, 0.4, 5.1, 0), color: C(0x2a2a2a) },
      { geo: box(0.35, 0.22, 0.35, 0.8, 4.98, 0), color: C(0xffe2a0) },
    ]);
    const lamps = []; for (let i = IMIN; i <= IMAX; i++) for (let z = TOWN.z0 + 16; z < TOWN.z1; z += CELL) for (const sd of [-1, 1]) { if ((i + Math.round(z / CELL)) % 2) continue; const x = i * CELL + sd * 4.6; if (!this.cpsNearDef(x, z, 10)) lamps.push([x, z, sd]); }
    const lm = new THREE.InstancedMesh(lampG, new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x000000 }), lamps.length);
    lamps.forEach(([x, z, sd], k) => { q.setFromAxisAngle(up, sd > 0 ? Math.PI : 0); m4.compose(new THREE.Vector3(x, 0, z), q, one); lm.setMatrixAt(k, m4); });
    lm.castShadow = false; this.scene.add(lm); this.lampMesh = lm; this.lamps = lamps;
    // sandbag arcs + crates at checkpoints (cover visuals)
    const bagG = new THREE.CapsuleGeometry(0.28, 0.55, 3, 6).rotateZ(Math.PI / 2), bags = [];
    for (const c of CP_DEFS) for (let a = 0; a < 3; a++) { const base = R() * Math.PI * 2; for (let k = -3; k <= 3; k++) for (let row = 0; row < 2; row++) { const ang = base + a * 2.1 + k * 0.085, r = 9.5; bags.push([c.x + Math.cos(ang) * r, 0.25 + row * 0.42, c.z + Math.sin(ang) * r, -ang]); } }
    const bm = new THREE.InstancedMesh(bagG, new THREE.MeshLambertMaterial({ color: 0x8a7a55 }), bags.length);
    bags.forEach(([x, y, z, r], k) => { q.setFromAxisAngle(up, r); m4.compose(new THREE.Vector3(x, y, z), q, one); bm.setMatrixAt(k, m4); });
    bm.castShadow = this.q > 0; bm.receiveShadow = true; this.scene.add(bm);
    const crateG = new THREE.BoxGeometry(1, 1, 1), crates = [];
    for (let n = 0; n < 90; n++) { const vertical = R() < 0.5, line = (vertical ? IMIN + (R() * (IMAX - IMIN + 1) | 0) : JMIN + (R() * (JMAX - JMIN + 1) | 0)) * CELL, along = (vertical ? TOWN.z0 + R() * (TOWN.z1 - TOWN.z0) : TOWN.x0 + R() * (TOWN.x1 - TOWN.x0)), side = (R() < 0.5 ? -1 : 1) * 4.3; const x = vertical ? line + side : along, z = vertical ? along : line + side; if (!this.cpsNearDef(x, z, 12)) crates.push([x, z, R() * 3, 0.6 + R() * 0.5]); }
    const cm = new THREE.InstancedMesh(crateG, new THREE.MeshLambertMaterial({ map: this.stone, color: 0x8a6a3e }), crates.length);
    crates.forEach(([x, z, r, s], k) => { q.setFromAxisAngle(up, r); m4.compose(new THREE.Vector3(x, s / 2, z), q, new THREE.Vector3(s, s, s)); cm.setMatrixAt(k, m4); });
    cm.castShadow = this.q > 0; this.scene.add(cm);
  }
  // blasts scorch cars (and burning cars can light buildings via returned list)
  blastProps(x, z, r) {
    const hit = [];
    for (const c of this.cars) { if (c.burnt) continue; const d = Math.hypot(c.x - x, c.z - z); if (d < r) { c.burnt = true; this.carMesh.setColorAt(c.i, new THREE.Color(0x221d1a)); this.carMesh.instanceColor.needsUpdate = true; hit.push(c); } }
    return hit;
  }
  updateLOD(cx, cz, far = 150, shadowFar = 90) {
    const f2 = far * far, s2 = shadowFar * shadowFar;
    for (const b of this.buildings) {
      if (b.collapsed) continue; const ud = b.group.userData, d2 = (b.x - cx) ** 2 + (b.z - cz) ** 2;
      if (ud.extra) { ud.extra.visible = d2 < f2; ud.extra.castShadow = d2 < s2; } if (ud.sign) ud.sign.visible = d2 < f2 * 0.45;
    }
  }
  setLampsOn(k) { if (this.lampMesh) this.lampMesh.material.emissive.setRGB(0.5 * k, 0.4 * k, 0.2 * k); }
  // ---- medkits: placed pickups that respawn; enemies can drop temporary ones
  buildMedkits() {
    const geo = mergeColored(THREE, [
      { geo: new THREE.BoxGeometry(0.8, 0.45, 0.55), color: new THREE.Color(0xf2f2f2) },
      { geo: new THREE.BoxGeometry(0.5, 0.47, 0.14), color: new THREE.Color(0xd42020) },
      { geo: new THREE.BoxGeometry(0.14, 0.47, 0.5), color: new THREE.Color(0xd42020) },
    ]);
    this.medGeo = geo; this.medMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: 0x331111 });
    this.medGlowMat = new THREE.MeshBasicMaterial({ color: 0xff5555, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });
    const spots = []; for (const c of CP_DEFS) spots.push([c.x + 6, c.z - 6]);
    for (const p of this.plazas) spots.push([p[0], p[1]]);
    for (const [x, z] of RESTOCK_DEFS) spots.push([x + 3, z + 2.5]);
    for (const [x, z] of spots) this.addMedkit(x, z, false);
  }
  addMedkit(x, z, temp) {
    const g = new THREE.Group(); g.position.set(x, 0.5, z);
    const m = new THREE.Mesh(this.medGeo, this.medMat); m.castShadow = true; g.add(m);
    const glow = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 6, 12, 1, true), this.medGlowMat); glow.position.y = 2.5; g.add(glow);
    this.scene.add(g); const k = { x, z, group: g, alive: true, cd: 0, temp, life: temp ? 30 : 0 }; this.medkits.push(k); return k;
  }
  updateMedkits(dt, t) {
    for (let i = this.medkits.length - 1; i >= 0; i--) {
      const k = this.medkits[i];
      if (k.alive) { k.group.rotation.y = t * 1.6; k.group.position.y = 0.5 + Math.sin(t * 3 + k.x) * 0.12; if (k.temp && (k.life -= dt) <= 0) { this.scene.remove(k.group); this.medkits.splice(i, 1); } }
      else if (!k.temp && (k.cd -= dt) <= 0) { k.alive = true; k.group.visible = true; }
    }
  }
  takeMedkit(k) { k.alive = false; k.group.visible = false; if (k.temp) { this.scene.remove(k.group); this.medkits.splice(this.medkits.indexOf(k), 1); } else k.cd = 45; }
  // ---- navigation: nodes at street intersections + special points; edges = clear LOS
  buildNav() {
    const N = [];
    for (let i = IMIN; i <= IMAX; i++) for (let j = JMIN; j <= JMAX; j++) N.push({ x: i * CELL, z: j * CELL });
    for (const c of CP_DEFS) if (!N.some(n => n.x === c.x && n.z === c.z)) N.push({ x: c.x, z: c.z });
    const gz = CP_DEFS[GATE_ID].z; N.push({ x: 0, z: TOWN.z1 + 20 }, { x: 0, z: TOWN.z0 - 8 }, { x: -30, z: gz }, { x: 30, z: gz }, { x: 0, z: KEEP_FRONT });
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
