// Small shared helpers: seeded RNG, math, segment-vs-box tests.
export function rng(seed) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6D2B79F5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const rand = (a = 0, b = 1) => a + Math.random() * (b - a);
export const dist2 = (ax, az, bx, bz) => { const dx = ax - bx, dz = az - bz; return dx * dx + dz * dz; };

// Segment A + t*D (t in [0,1]) vs axis-aligned box {x0,x1,y0,y1,z0,z1}. Returns entry t or -1.
export function segBox(ax, ay, az, dx, dy, dz, b, pad = 0) {
  let t0 = 0, t1 = 1;
  const A = [ax, ay, az], D = [dx, dy, dz];
  const lo = [b.x0 - pad, b.y0, b.z0 - pad], hi = [b.x1 + pad, b.y1, b.z1 + pad];
  for (let k = 0; k < 3; k++) {
    if (Math.abs(D[k]) < 1e-9) { if (A[k] < lo[k] || A[k] > hi[k]) return -1; continue; }
    const inv = 1 / D[k];
    let ta = (lo[k] - A[k]) * inv, tb = (hi[k] - A[k]) * inv;
    if (ta > tb) { const s = ta; ta = tb; tb = s; }
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return -1;
  }
  return t0;
}
// Distance from point to box in XZ (0 if inside).
export function boxDistXZ(x, z, b) {
  const dx = Math.max(b.x0 - x, 0, x - b.x1), dz = Math.max(b.z0 - z, 0, z - b.z1);
  return Math.hypot(dx, dz);
}
export function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h); return c;
}

// Merge many small boxes/shapes into one non-indexed geometry with per-vertex colours.
// parts: [{ geo: BufferGeometry, color: THREE.Color }] (geometries are already transformed).
export function mergeColored(THREE, parts) {
  let n = 0; const gs = parts.map(p => { const g = p.geo.index ? p.geo.toNonIndexed() : p.geo; n += g.attributes.position.count; return [g, p.color]; });
  const hasUv = gs.every(([g]) => g.attributes.uv);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), uv = hasUv ? new Float32Array(n * 2) : null; let o = 0;
  for (const [g, c] of gs) {
    const P = g.attributes.position.array, N = g.attributes.normal.array, k = g.attributes.position.count;
    pos.set(P, o * 3); nor.set(N, o * 3); if (uv) uv.set(g.attributes.uv.array, o * 2); for (let i = 0; i < k; i++) { col[(o + i) * 3] = c.r; col[(o + i) * 3 + 1] = c.g; col[(o + i) * 3 + 2] = c.b; } o += k;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (uv) out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.computeBoundingSphere(); return out;
}
