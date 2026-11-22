// Visual effects: GPU point particles (additive fire + normal smoke), tracers,
// instanced debris, scorch decals, flash lights, and screen shake.
import * as THREE from 'three';
import { rand } from './util.js';

const VS = `attribute vec4 acolor; attribute float asize; attribute vec2 aanim; varying vec4 vC; varying vec2 vA; uniform float uScale;
void main(){ vC = acolor; vA = aanim; vec4 mv = modelViewMatrix * vec4(position,1.0);
 gl_PointSize = asize * uScale / max(0.2, -mv.z); gl_Position = projectionMatrix * mv; }`;
// uMode: 0 = soft circle, 1 = looping atlas strip, 2 = one-shot atlas strip. aanim = (life fraction, seed; seed < 0 => no atlas)
const FS = `varying vec4 vC; varying vec2 vA; uniform float uSoft, uMode, uFrames, uTint; uniform sampler2D uMap;
void main(){ vec2 c = gl_PointCoord - 0.5; float d = length(c) * 2.0;
 if (uMode > 0.5 && vA.y >= 0.0) {
   float f = uMode > 1.5 ? floor(min(vA.x, 0.999) * uFrames) : floor(mod(vA.x * uFrames * 1.5 + vA.y * uFrames, uFrames));
   vec4 tx = texture2D(uMap, vec2((f + gl_PointCoord.x) / uFrames, 1.0 - gl_PointCoord.y));
   vec3 col = tx.rgb * mix(vec3(1.0), vC.rgb * 1.4, uTint);
   float a = tx.a * vC.a * smoothstep(1.0, 0.8, d * 0.72);
   if (a < 0.003) discard; gl_FragColor = vec4(col, a); return; }
 if (d > 1.0) discard;
 float a = pow(1.0 - d, uSoft); gl_FragColor = vec4(vC.rgb, vC.a * a); }`;
const S = 21; // floats per particle (20 = atlas seed)

const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
class PPool {
  constructor(scene, n, additive) {
    this.n = n; this.d = new Float32Array(n * S); this.i = 0; this.alive = 0; this.spawned = 0; this.cap = 0;
    this.pos = new Float32Array(n * 3); this.col = new Float32Array(n * 4); this.sz = new Float32Array(n); this.anim = new Float32Array(n * 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('acolor', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('asize', new THREE.BufferAttribute(this.sz, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aanim', new THREE.BufferAttribute(this.anim, 2).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 }, uSoft: { value: additive ? 1.6 : 1.2 }, uMode: { value: 0 }, uFrames: { value: 8 }, uTint: { value: 0.35 }, uMap: { value: null } }, vertexShader: VS, fragmentShader: FS,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = additive ? 3 : 2;
    scene.add(this.pts);
  }
  setAtlas(tex, frames, mode, tint = 0.35) { const u = this.mat.uniforms; u.uMap.value = tex; u.uFrames.value = frames; u.uMode.value = mode; u.uTint.value = tint; this.atlas = true; }
  spawn(x, y, z, vx, vy, vz, life, s0, s1, c0, c1, grav = 0, drag = 0, seed = -1) {
    if (this.cap && this.alive + this.spawned >= this.cap) return; this.spawned++;
    const k = this.i; this.i = (this.i + 1) % this.n; const o = k * S, d = this.d;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = vx; d[o + 4] = vy; d[o + 5] = vz;
    d[o + 6] = life; d[o + 7] = life; d[o + 8] = s0; d[o + 9] = s1;
    d[o + 10] = c0[0]; d[o + 11] = c0[1]; d[o + 12] = c0[2]; d[o + 13] = c0[3];
    d[o + 14] = c1[0]; d[o + 15] = c1[1]; d[o + 16] = c1[2]; d[o + 17] = c1[3];
    d[o + 18] = grav; d[o + 19] = drag; d[o + 20] = seed;
  }
  update(dt) {
    const d = this.d, P = this.pos, C = this.col, Z = this.sz; let alive = 0; this.spawned = 0;
    for (let k = 0; k < this.n; k++) {
      const o = k * S; let life = d[o + 6];
      if (life <= 0) { if (Z[k] !== 0) Z[k] = 0; continue; }
      life -= dt; d[o + 6] = life; if (life <= 0) { Z[k] = 0; continue; }
      alive++;
      const t = 1 - life / d[o + 7], dr = Math.max(0, 1 - d[o + 19] * dt);
      d[o + 3] *= dr; d[o + 4] = d[o + 4] * dr - d[o + 18] * dt; d[o + 5] *= dr;
      d[o] += d[o + 3] * dt; d[o + 1] += d[o + 4] * dt; d[o + 2] += d[o + 5] * dt;
      if (d[o + 1] < 0.05) { d[o + 1] = 0.05; d[o + 4] *= -0.3; }
      P[k * 3] = d[o]; P[k * 3 + 1] = d[o + 1]; P[k * 3 + 2] = d[o + 2];
      Z[k] = d[o + 8] + (d[o + 9] - d[o + 8]) * t; this.anim[k * 2] = t; this.anim[k * 2 + 1] = d[o + 20];
      for (let c = 0; c < 4; c++) C[k * 4 + c] = d[o + 10 + c] + (d[o + 14 + c] - d[o + 10 + c]) * t;
    }
    this.alive = alive;
    this.geo.attributes.position.needsUpdate = true; this.geo.attributes.acolor.needsUpdate = true; this.geo.attributes.asize.needsUpdate = true; this.geo.attributes.aanim.needsUpdate = true;
  }
}

const FIRE0 = [1.0, 0.62, 0.18, 0.85], FIRE1 = [0.75, 0.08, 0.01, 0];
const SPARK0 = [1, 0.85, 0.45, 1], SPARK1 = [1, 0.25, 0.0, 0];
const SMOKE0 = [0.13, 0.12, 0.11, 0.55], SMOKE1 = [0.22, 0.2, 0.19, 0];
const DUST0 = [0.52, 0.46, 0.38, 0.55], DUST1 = [0.4, 0.36, 0.32, 0];
const FLASH0 = [1, 0.9, 0.6, 1], FLASH1 = [1, 0.4, 0.05, 0];
const FIRE_A0 = [1, 0.85, 0.6, 0.95], FIRE_A1 = [0.9, 0.35, 0.15, 0];
const SMOKE_A0 = [0.55, 0.5, 0.48, 0.95], EXP0 = [1, 1, 1, 1], EXP1 = [0.9, 0.9, 0.9, 0];

export class FX {
  constructor(scene, camera, quality = 1) {
    this.scene = scene; this.camera = camera; this.q = quality;
    this.add = new PPool(scene, quality > 0.6 ? 6000 : 2500, true);
    this.smk = new PPool(scene, quality > 0.6 ? 3500 : 1500, false);
    this.shake = 0;
    this.exp = new PPool(scene, 240, false); this.exp.pts.renderOrder = 4;
    // tracers
    this.TN = 256; this.tr = new Float32Array(this.TN * 6); this.trc = new Float32Array(this.TN * 6); this.trLife = new Float32Array(this.TN); this.trBase = new Float32Array(this.TN * 3); this.ti = 0;
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(this.tr, 3).setUsage(THREE.DynamicDrawUsage));
    tg.setAttribute('color', new THREE.BufferAttribute(this.trc, 3).setUsage(THREE.DynamicDrawUsage));
    this.trGeo = tg;
    this.trLines = new THREE.LineSegments(tg, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.trLines.frustumCulled = false; scene.add(this.trLines);
    // debris
    this.DN = 260;
    this.deb = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshLambertMaterial({ color: 0x3a332c }), this.DN);
    this.deb.instanceMatrix.setUsage(THREE.DynamicDrawUsage); this.deb.castShadow = true; this.deb.frustumCulled = false;
    this.dd = Array.from({ length: this.DN }, () => ({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: 1 }));
    this.di = 0; this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = new THREE.Vector3();
    const zero = new THREE.Matrix4().makeScale(0, 0, 0); for (let i = 0; i < this.DN; i++) this.deb.setMatrixAt(i, zero);
    scene.add(this.deb);
    // scorch decals
    const sc = document.createElement('canvas'); sc.width = sc.height = 64; const x = sc.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,0.9)'); gr.addColorStop(0.6, 'rgba(10,8,6,0.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    const scTex = new THREE.CanvasTexture(sc);
    this.scorch = []; this.si = 0;
    const scMat = new THREE.MeshBasicMaterial({ map: scTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const scGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    // pooled decals: one InstancedMesh each (scorch marks, bullet holes) instead of 70/120 meshes
    this.scorchIM = new THREE.InstancedMesh(scGeo, scMat, 70); this.scorchIM.renderOrder = 1; this.scorchIM.frustumCulled = false; this.scorchIM.count = 70;
    for (let i = 0; i < 70; i++) this.scorchIM.setMatrixAt(i, ZERO_M); scene.add(this.scorchIM); this.scorch = { length: 70 };
    // flash lights
    this.flashes = [];
    for (let i = 0; i < 3; i++) { const L = new THREE.PointLight(0xff8a3a, 0, 70, 1.3); scene.add(L); this.flashes.push({ L, t: 0, max: 1, I: 0 }); }
    this.fi = 0;
  }
  setBulletHole(tex) {
    const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }), g = new THREE.PlaneGeometry(0.35, 0.35);
    const N = 120; this.holeIM = new THREE.InstancedMesh(g, m, N); this.holeIM.frustumCulled = false; this.holeIM.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < N; i++) this.holeIM.setMatrixAt(i, ZERO_M); this.scene.add(this.holeIM);
    this.holes = Array.from({ length: N }, () => ({ visible: false, position: new THREE.Vector3() })); this.hi = 0; this._ho = new THREE.Object3D();
  }
  bulletHole(p, n) {
    if (!this.holes) return; const i = this.hi, h = this.holes[i]; this.hi = (this.hi + 1) % this.holes.length;
    const o = this._ho; o.position.copy(p).addScaledVector(n, 0.02); o.rotation.set(0, 0, 0); o.lookAt(p.x + n.x, p.y + n.y, p.z + n.z); o.rotateZ(Math.random() * 6); o.updateMatrix();
    this.holeIM.setMatrixAt(i, o.matrix); this.holeIM.instanceMatrix.needsUpdate = true; h.position.copy(o.position); h.visible = true;
  }
  clearHolesNear(b) { if (!this.holes) return; this.holes.forEach((h, i) => { if (h.visible && h.position.x > b.x0 - 0.5 && h.position.x < b.x1 + 0.5 && h.position.z > b.z0 - 0.5 && h.position.z < b.z1 + 0.5) { h.visible = false; this.holeIM.setMatrixAt(i, ZERO_M); this.holeIM.instanceMatrix.needsUpdate = true; } }); }
  // graphics tier: particle caps + how many flash lights exist (changing light count recompiles shaders, so only on a tier change)
  setQuality(t) {
    this.add.cap = t.addCap; this.smk.cap = t.smkCap; this.q = t.fxQ;
    this.flashes.forEach((f, i) => { f.L.visible = i < t.flashLights; });
    this.activeFlashes = Math.max(1, t.flashLights);
  }
  setScale(h, fov) { const s = h / (2 * Math.tan(fov * Math.PI / 360)); this.add.mat.uniforms.uScale.value = s; this.smk.mat.uniforms.uScale.value = s; }
  // --- primitives
  fire(x, y, z, k = 1, up = 3) {
    if (this.add.atlas) this.add.spawn(x + rand(-0.4, 0.4) * k, y + 0.6 * k, z + rand(-0.4, 0.4) * k, rand(-0.4, 0.4), up * 0.7 + rand(0, 1.2) * k, rand(-0.4, 0.4), rand(0.6, 1.1), 2.6 * k, 3.4 * k, FIRE_A0, FIRE_A1, -0.8, 0.8, Math.random());
    else this.add.spawn(x + rand(-0.4, 0.4) * k, y, z + rand(-0.4, 0.4) * k, rand(-0.6, 0.6), up + rand(0, 2) * k, rand(-0.6, 0.6), rand(0.5, 1.0), 1.4 * k, 2.8 * k, FIRE0, FIRE1, -1.5, 0.6);
  }
  smoke(x, y, z, k = 1, life = 4) {
    this.smk.spawn(x + rand(-1, 1) * k, y, z + rand(-1, 1) * k, rand(-0.6, 0.6) + 0.8, 2.5 + rand(0, 1.5), rand(-0.6, 0.6), life * rand(0.7, 1.2), 2.5 * k * (this.smk.atlas ? 1.6 : 1), 9 * k * (this.smk.atlas ? 1.5 : 1), this.smk.atlas ? SMOKE_A0 : SMOKE0, SMOKE1, -0.3, 0.25, this.smk.atlas ? Math.random() : -1);
  }
  ember(x, y, z) { this.add.spawn(x, y, z, rand(-2, 2), rand(2, 6), rand(-2, 2), rand(0.8, 1.8), 0.25, 0.1, SPARK0, SPARK1, 1.5, 0.3); }
  dust(x, y, z, k = 1) { this.smk.spawn(x + rand(-1, 1) * k, y, z + rand(-1, 1) * k, rand(-3, 3) * k, rand(0.5, 3), rand(-3, 3) * k, rand(1.5, 3.5), 2 * k, 7 * k, DUST0, DUST1, 0, 0.8); }
  muzzle(p, dir, big = false) {
    const s = big ? 1.4 : 0.7;
    this.add.spawn(p.x, p.y, p.z, dir.x * 3, dir.y * 3, dir.z * 3, 0.05, s, s * 1.6, FLASH0, FLASH1);
    this.add.spawn(p.x + dir.x * 0.3, p.y + dir.y * 0.3, p.z + dir.z * 0.3, dir.x * 6, dir.y * 6, dir.z * 6, 0.06, s * 0.7, s, FLASH0, FLASH1);
  }
  flame(p, dir, range = 13) {
    const sp = range * 1.7;
    for (let i = 0; i < 3; i++) {
      const j = 0.12; const vx = (dir.x + rand(-j, j)) * sp, vy = (dir.y + rand(-j, j)) * sp + 1, vz = (dir.z + rand(-j, j)) * sp;
      this.add.spawn(p.x, p.y, p.z, vx, vy, vz, rand(0.45, 0.65), 0.35, 3.2, [1, 0.8, 0.35, 0.9], [0.9, 0.12, 0.02, 0], -2, 1.2);
    }
    if (Math.random() < 0.3) this.smk.spawn(p.x + dir.x * range * 0.8, p.y + dir.y * range * 0.8 + 1, p.z + dir.z * range * 0.8, rand(-1, 1), 2, rand(-1, 1), 1.6, 2, 5, SMOKE0, SMOKE1, -0.5, 0.5);
  }
  hit(p, color = SPARK0, n = 5) {
    for (let i = 0; i < n; i++) this.add.spawn(p.x, p.y, p.z, rand(-4, 4), rand(0, 5), rand(-4, 4), rand(0.15, 0.35), 0.25, 0.05, color, SPARK1, 9);
  }
  blood(p) { for (let i = 0; i < 6; i++) this.smk.spawn(p.x, p.y, p.z, rand(-2, 2), rand(0, 3), rand(-2, 2), rand(0.3, 0.6), 0.3, 0.6, [0.5, 0.03, 0.02, 0.9], [0.3, 0, 0, 0], 9); }
  tracer(a, b, c = [1, 0.85, 0.5], life = 0.07) {
    const k = this.ti; this.ti = (this.ti + 1) % this.TN; const o = k * 6;
    this.tr[o] = a.x; this.tr[o + 1] = a.y; this.tr[o + 2] = a.z; this.tr[o + 3] = b.x; this.tr[o + 4] = b.y; this.tr[o + 5] = b.z;
    this.trBase[k * 3] = c[0]; this.trBase[k * 3 + 1] = c[1]; this.trBase[k * 3 + 2] = c[2]; this.trLife[k] = life;
  }
  debris(x, y, z, n = 8, power = 10, size = 0.6) {
    for (let i = 0; i < n; i++) {
      const d = this.dd[this.di]; d.idx = this.di; this.di = (this.di + 1) % this.DN;
      d.life = rand(2.5, 4.5); d.p.set(x + rand(-1, 1), y + rand(0, 1), z + rand(-1, 1));
      d.v.set(rand(-1, 1) * power, rand(0.4, 1.2) * power, rand(-1, 1) * power); d.r.set(rand(0, 6), rand(0, 6), rand(0, 6)); d.w.set(rand(-8, 8), rand(-8, 8), rand(-8, 8)); d.s = size * rand(0.4, 1.4);
    }
  }
  scorchAt(x, z, r) { const i = this.si; this.si = (this.si + 1) % 70; const o = this._so || (this._so = new THREE.Object3D()); o.position.set(x, 0.03 + this.si * 0.0004, z); o.scale.set(r * 2, 1, r * 2); o.rotation.set(0, rand(0, 6), 0); o.updateMatrix(); this.scorchIM.setMatrixAt(i, o.matrix); this.scorchIM.instanceMatrix.needsUpdate = true; this.scorchCount = Math.min(70, (this.scorchCount || 0) + 1); }
  flash(p, I = 60, dur = 0.35) { const f = this.flashes[this.fi % (this.activeFlashes || this.flashes.length)]; this.fi = (this.fi + 1) % (this.activeFlashes || this.flashes.length); f.L.position.copy(p); f.t = dur; f.max = dur; f.I = I; f.L.intensity = I; }
  addShake(a) { this.shake = Math.min(2.2, this.shake + a); }
  explosion(p, scale = 1, opts = {}) {
    const k = scale, q = this.q > 0.6 ? 1 : 0.5;
    for (let i = 0; i < 26 * k * q; i++) { const a = rand(0, 6.28), e = rand(-0.2, 1.2), sp = rand(3, 11) * k; this.add.spawn(p.x, p.y + 0.5, p.z, Math.cos(a) * Math.cos(e) * sp, Math.sin(e) * sp + 2, Math.sin(a) * Math.cos(e) * sp, rand(0.35, 0.9), 2.2 * k, 5 * k, FIRE0, FIRE1, -2, 2.6); }
    for (let i = 0; i < 4; i++) this.add.spawn(p.x, p.y + 1, p.z, 0, 1, 0, 0.18, 6 * k, 12 * k, FLASH0, FLASH1);
    if (this.exp && this.exp.atlas) for (let i = 0; i < 3; i++) this.exp.spawn(p.x + rand(-1, 1) * k, p.y + 1.5 * k + i * 1.2 * k, p.z + rand(-1, 1) * k, rand(-1, 1), 2 + i, rand(-1, 1), rand(1.1, 1.5), 10 * k, 20 * k, EXP0, EXP1, -0.5, 0.5, 0);
    for (let i = 0; i < 30 * k * q; i++) this.add.spawn(p.x, p.y + 0.5, p.z, rand(-1, 1) * 22 * k, rand(0.3, 1.5) * 16 * k, rand(-1, 1) * 22 * k, rand(0.4, 1.3), 0.35, 0.1, SPARK0, SPARK1, 18, 0.5);
    for (let i = 0; i < 14 * k * q; i++) this.smk.spawn(p.x + rand(-1.5, 1.5) * k, p.y + rand(0, 2) * k, p.z + rand(-1.5, 1.5) * k, rand(-3, 3) * k, rand(1, 5) * k, rand(-3, 3) * k, rand(2.5, 5), 3 * k, 11 * k, [0.1, 0.09, 0.08, 0.75], SMOKE1, -0.4, 0.9);
    this.debris(p.x, p.y, p.z, Math.round(6 * k), 9 * k, 0.4 * k);
    if (p.y < 1.5 && !opts.noScorch) this.scorchAt(p.x, p.z, 3.2 * k);
    this.flash(p, 90 * k, 0.4);
    const d = this.camera.position.distanceTo(p);
    this.addShake(Math.max(0, (1.4 * k) * (1 - d / (70 * Math.sqrt(k)))));
  }
  update(dt) {
    this.add.update(dt); this.smk.update(dt); this.exp.update(dt);
    for (let k = 0; k < this.TN; k++) {
      let l = this.trLife[k]; if (l <= 0) continue; l -= dt; this.trLife[k] = l;
      const f = l > 0 ? Math.min(1, l / 0.05) : 0, o = k * 6;
      for (let v = 0; v < 2; v++) for (let c = 0; c < 3; c++) this.trc[o + v * 3 + c] = this.trBase[k * 3 + c] * f * (v ? 1 : 0.4);
      if (l <= 0) for (let c = 0; c < 6; c++) this.tr[o + c] = 0;
    }
    this.trGeo.attributes.position.needsUpdate = true; this.trGeo.attributes.color.needsUpdate = true;
    let any = false;
    for (let i = 0; i < this.DN; i++) {
      const d = this.dd[i]; if (d.life <= 0) continue; any = true; d.life -= dt;
      d.v.y -= 22 * dt; d.p.addScaledVector(d.v, dt);
      if (d.p.y < d.s * 0.5) { d.p.y = d.s * 0.5; d.v.y *= -0.3; d.v.x *= 0.6; d.v.z *= 0.6; d.w.multiplyScalar(0.6); }
      d.r.x += d.w.x * dt; d.r.y += d.w.y * dt; d.r.z += d.w.z * dt;
      const s = d.life <= 0 ? 0 : d.s * Math.min(1, d.life);
      this._q.setFromEuler(d.r); this._s.set(s, s, s); this._m.compose(d.p, this._q, this._s); this.deb.setMatrixAt(i, this._m);
    }
    if (any) this.deb.instanceMatrix.needsUpdate = true;
    for (const f of this.flashes) { if (f.t > 0) { f.t -= dt; f.L.intensity = Math.max(0, f.I * (f.t / f.max) * (0.8 + Math.random() * 0.4)); } else f.L.intensity = 0; }
    this.shake = Math.max(0, this.shake - dt * 2.5);
  }
}
