// WebAudio synth SFX. No asset files: everything is generated noise/oscillators.
// Greg: swap any method body for sample playback later; keep the same names.
let ctx = null, master = null, nbuf = null;
const loops = {};
let lastShot = 0, shotCount = 0;

function noiseSrc() { const s = ctx.createBufferSource(); s.buffer = nbuf; s.loop = true; s.loopStart = Math.random(); return s; }
function env(g, t, a, peak, dur) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); }

export const audio = {
  enabled: true, muted: false,
  init() {
    if (ctx || !this.enabled) return;
    try { ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ctx = null; return; }
    master = ctx.createGain(); master.gain.value = 0.5;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -18; comp.ratio.value = 6;
    master.connect(comp); comp.connect(ctx.destination);
    nbuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = nbuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    if (Object.keys(this.sampleUrls).length) this.loadSamples();
  },
  // ---- optional samples (assets/manifest.json). play() returns true if a sample handled it.
  samples: {}, sampleUrls: {}, music: null,
  registerSamples(map, base) { for (const k in map) this.sampleUrls[k] = map[k].map(f => base + f); if (ctx) this.loadSamples(); },
  async loadSamples() {
    for (const k in this.sampleUrls) {
      if (this.samples[k]) continue; this.samples[k] = [];
      for (const u of this.sampleUrls[k]) { try { const b = await (await fetch(u)).arrayBuffer(); this.samples[k].push(await ctx.decodeAudioData(b)); } catch (_) {} }
    }
    if (this.samples.music && this.samples.music.length && !this.music) { const s = ctx.createBufferSource(); s.buffer = this.samples.music[0]; s.loop = true; const g = ctx.createGain(); g.gain.value = 0.22; s.connect(g); g.connect(master); s.start(); this.music = { s, g }; }
  },
  play(name, vol = 1, rate = 1) {
    const a = this.samples[name]; if (!this.ok || !a || !a.length) return false;
    const s = ctx.createBufferSource(); s.buffer = a[(Math.random() * a.length) | 0]; s.playbackRate.value = (name === 'victory' || name === 'defeat' || name === 'missileFlyby') ? rate : rate * (0.94 + Math.random() * 0.12);
    const g = ctx.createGain(); g.gain.value = vol; s.connect(g); g.connect(master); s.start(); this.trig(name); return true;
  },
  // counts each successful sample trigger (one-shots and loops starting). tests use this to check Greg's gunship SFX.
  trig(name) { this.played = this.played || {}; this.played[name] = (this.played[name] || 0) + 1; },
  get ok() { return !!ctx && !this.muted; },
  setMuted(m) { this.muted = m; if (master) master.gain.value = m ? 0 : 0.5; },
  noise({ dur = 0.2, type = 'lowpass', f = 1000, f2 = null, q = 1, vol = 0.5, a = 0.003, delay = 0 }) {
    if (!this.ok) return; const t = ctx.currentTime + delay;
    const s = noiseSrc(), fl = ctx.createBiquadFilter(), g = ctx.createGain();
    fl.type = type; fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur); fl.Q.value = q;
    env(g, t, a, vol, dur); s.connect(fl); fl.connect(g); g.connect(master); s.start(t); s.stop(t + dur + 0.05);
  },
  tone({ type = 'sine', f = 440, f2 = null, dur = 0.2, vol = 0.3, a = 0.005, delay = 0 }) {
    if (!this.ok) return; const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur); env(g, t, a, vol, dur); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
  },
  rifle(vol = 1) {
    if (this.play('rifle', 0.8 * vol)) return;
    this.noise({ dur: 0.11, type: 'bandpass', f: 2200, f2: 500, q: 0.7, vol: 0.55 * vol });
    this.noise({ dur: 0.09, type: 'lowpass', f: 600, f2: 120, vol: 0.7 * vol });
  },
  distantShot(dist) {
    const now = performance.now(); if (now - lastShot > 1000) { lastShot = now; shotCount = 0; } if (++shotCount > 14) return;
    const v = Math.max(0, 1 - dist / 140); if (v < 0.03) return;
    if (this.play('rifle', 0.35 * v, 0.85)) return;
    this.noise({ dur: 0.14, type: 'lowpass', f: 1400 * v + 300, f2: 200, vol: 0.35 * v });
  },
  launcher() { if (this.play('launcher', 0.9)) return; this.noise({ dur: 0.25, type: 'lowpass', f: 700, f2: 90, vol: 0.8 }); this.tone({ type: 'triangle', f: 160, f2: 60, dur: 0.2, vol: 0.4 }); },
  explosion(size = 1, dist = 0) {
    const v = Math.max(0.05, 1 - dist / (160 * Math.sqrt(size)));
    if (this.play(size > 1.6 ? 'explosionLarge' : 'explosion', 1.1 * v, size > 2 ? 0.85 : 1)) return;
    this.noise({ dur: 1.3 * Math.sqrt(size), type: 'lowpass', f: 1600 * v + 200, f2: 50, vol: 1.0 * v, a: 0.005 });
    this.tone({ type: 'sine', f: 110, f2: 28, dur: 0.9 * Math.sqrt(size), vol: 0.9 * v });
    this.noise({ dur: 0.5, type: 'highpass', f: 2500, vol: 0.25 * v, delay: 0.05 });
    for (let i = 0; i < 4; i++) this.noise({ dur: 0.05, type: 'bandpass', f: 1800 + Math.random() * 2000, q: 2, vol: 0.2 * v, delay: 0.15 + Math.random() * 0.6 });
  },
  collapse(dist = 0) {
    const v = Math.max(0.05, 1 - dist / 200);
    if (this.play('collapse', v)) return;
    this.noise({ dur: 2.6, type: 'lowpass', f: 500, f2: 60, vol: 0.9 * v, a: 0.2 });
    for (let i = 0; i < 8; i++) this.noise({ dur: 0.12, type: 'lowpass', f: 900, vol: 0.4 * v, delay: Math.random() * 2 });
  },
  reload() { if (this.play('reload', 0.7)) return; this.tone({ type: 'square', f: 900, dur: 0.04, vol: 0.12 }); this.tone({ type: 'square', f: 600, dur: 0.05, vol: 0.12, delay: 0.25 }); },
  empty() { this.tone({ type: 'square', f: 1500, dur: 0.03, vol: 0.1 }); },
  hurt() { this.noise({ dur: 0.15, type: 'lowpass', f: 400, vol: 0.5 }); this.tone({ type: 'sawtooth', f: 180, f2: 90, dur: 0.15, vol: 0.15 }); },
  hitmark() { this.tone({ type: 'square', f: 2400, dur: 0.03, vol: 0.08 }); },
  capture(good) {
    if (good && this.play('capture', 0.7)) return;
    const n = good ? [523, 659, 784, 1046] : [392, 311, 262];
    n.forEach((f, i) => this.tone({ type: 'triangle', f, dur: 0.25, vol: 0.25, delay: i * 0.12 }));
  },
  pickup() { if (this.play('pickup', 0.7)) return; [660, 880, 1100].forEach((f, i) => this.tone({ type: 'sine', f, dur: 0.12, vol: 0.2, delay: i * 0.07 })); },
  revive() { if (this.play('revive', 0.7)) return; [440, 554, 659, 880].forEach((f, i) => this.tone({ type: 'sine', f, dur: 0.18, vol: 0.22, delay: i * 0.08 })); },
  bombDrop() { if (this.play('bombWhistle', 0.55)) return; this.tone({ type: 'sine', f: 1400, f2: 300, dur: 1.0, vol: 0.12 }); },
  missile() { if (this.play('missileLaunch', 0.8)) return; this.noise({ dur: 0.6, type: 'bandpass', f: 1200, f2: 3000, q: 1, vol: 0.5 }); },
  // pre-panned stereo pass (plain, non-positional playback)
  flyby(vol = 0.6) { const now = performance.now(); if (now - (this._fbT || 0) < 900) return; this._fbT = now; if (this.play('missileFlyby', vol)) return; this.noise({ dur: 1.4, type: 'bandpass', f: 2600, f2: 700, q: 2, vol: 0.25 * vol }); },
  jetBoost() { if (this.play('jetBoost', 0.8)) return; this.noise({ dur: 1.2, type: 'lowpass', f: 300, f2: 2400, vol: 0.5 }); },
  mortarWhistle(dist = 0) { const v = Math.max(0.1, 1 - dist / 90); if (this.play('bombWhistle', 0.45 * v, 1.25)) return; this.tone({ type: 'sine', f: 1800, f2: 500, dur: 1.1, vol: 0.1 * v }); },
  // listener follows the camera so the positional jet loop pans/attenuates correctly
  setListener(cam) {
    if (!ctx) return; const L = ctx.listener, p = cam.position, f = this._f || (this._f = cam.position.clone()), u = this._u || (this._u = cam.position.clone());
    cam.getWorldDirection(f); u.set(0, 1, 0).applyQuaternion(cam.quaternion);
    if (L.positionX) { L.positionX.value = p.x; L.positionY.value = p.y; L.positionZ.value = p.z; L.forwardX.value = f.x; L.forwardY.value = f.y; L.forwardZ.value = f.z; L.upX.value = u.x; L.upY.value = u.y; L.upZ.value = u.z; }
    else { L.setPosition(p.x, p.y, p.z); L.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
  },
  // jet engine loop: sample through a PannerNode (refDistance 20, like THREE.PositionalAudio.setRefDistance(20)); playbackRate follows throttle
  jetEngine(level, throttle = 0.5, pos = null) {
    const a = this.samples.jetLoop; if (!ctx) return false;
    if (!a || !a.length) { this.loop('jet', level); return false; }
    let J = loops.jetPos;
    if (!J) { const s = ctx.createBufferSource(); s.buffer = a[0]; s.loop = true; const g = ctx.createGain(); g.gain.value = 0; const pn = ctx.createPanner(); pn.panningModel = 'HRTF'; pn.distanceModel = 'inverse'; pn.refDistance = 20; pn.rolloffFactor = 1; s.connect(g); g.connect(pn); pn.connect(master); s.start(); J = loops.jetPos = { s, g, pn }; }
    if (pos) { if (J.pn.positionX) { J.pn.positionX.value = pos.x; J.pn.positionY.value = pos.y; J.pn.positionZ.value = pos.z; } else J.pn.setPosition(pos.x, pos.y, pos.z); }
    J.s.playbackRate.setTargetAtTime(0.75 + throttle * 0.6, ctx.currentTime, 0.1);
    J.g.gain.setTargetAtTime(this.muted ? 0 : level * 0.9, ctx.currentTime, 0.08); this.jetActive = level > 0; return true;
  },
  // ---- enemy heavy weapons (Greg's samples when present: tankLoop, cannon, barrageLaunch, incoming, siren)
  // positional one-shot (like THREE.PositionalAudio, refDistance ref) — returns true if a sample played
  playAt(name, pos, vol = 1, ref = 20, rate = 1) {
    const a = this.samples[name]; if (!this.ok || !a || !a.length) return false;
    const s = ctx.createBufferSource(); s.buffer = a[(Math.random() * a.length) | 0]; s.playbackRate.value = rate;
    const g = ctx.createGain(); g.gain.value = vol; const pn = this.panner(ref); this.setPos(pn, pos);
    s.connect(g); g.connect(pn); pn.connect(master); s.start(); return true;
  },
  panner(ref) { const pn = ctx.createPanner(); pn.panningModel = 'HRTF'; pn.distanceModel = 'inverse'; pn.refDistance = ref; pn.rolloffFactor = 1; return pn; },
  setPos(pn, p) { if (pn.positionX) { pn.positionX.value = p.x; pn.positionY.value = p.y; pn.positionZ.value = p.z; } else pn.setPosition(p.x, p.y, p.z); },
  // ---- barrage chain: siren (loop) -> launch (plain stereo) -> incoming screams (positional, 2.5 s before impact) -> explosionLarge
  siren(on = true) {
    if (!ctx) return; this.sirens = (this.sirens || 0) + (on ? 1 : 0);
    if (this.sampleLoop('siren', on ? 0.45 : 0)) return;
    if (!on) { if (this._sirenSynth) { const { o, g } = this._sirenSynth; g.gain.setTargetAtTime(0, ctx.currentTime, 0.2); o.stop(ctx.currentTime + 1); this._sirenSynth = null; } return; }
    if (!this.ok || this._sirenSynth) return;
    const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter(); o.type = 'sawtooth'; f.type = 'lowpass'; f.frequency.value = 1800;
    for (let k = 0; k < 40; k++) { o.frequency.setValueAtTime(420, t + k * 2); o.frequency.linearRampToValueAtTime(900, t + k * 2 + 1.3); o.frequency.linearRampToValueAtTime(420, t + k * 2 + 2); }
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.1, t + 0.3); o.connect(f); f.connect(g); g.connect(master); o.start(t); this._sirenSynth = { o, g };
  },
  incoming(pos, dist = 0) { const v = Math.max(0.2, 1 - dist / 140); if (this.playAt('incoming', pos, 0.9, 18, 0.9 + Math.random() * 0.2)) return; if (this.play('bombWhistle', 0.5 * v, 1.15)) return; this.tone({ type: 'sine', f: 500, f2: 1800, dur: 2.4, vol: 0.12 * v }); },
  barrageLaunch() { if (this.play('barrageLaunch', 0.7, 1)) return; for (let i = 0; i < 6; i++) this.noise({ dur: 0.35, type: 'lowpass', f: 260, f2: 60, vol: 0.35, delay: i * 0.16 }); },
  cannon(pos, dist = 0) { const v = Math.max(0.08, 1 - dist / 220); if (pos && this.playAt('cannon', pos, 1.2, 25, 1)) return; this.noise({ dur: 0.9, type: 'lowpass', f: 1200 * v + 200, f2: 60, vol: 1.1 * v, a: 0.002 }); this.tone({ type: 'sine', f: 70, f2: 30, dur: 0.6, vol: 0.8 * v }); },
  tankWarn() { [330, 330, 330].forEach((f, i) => this.tone({ type: 'square', f, dur: 0.18, vol: 0.12, delay: i * 0.3 })); },
  // one positional engine loop per tank (refDistance 12, playbackRate 0.85 idle -> 1.2 full speed)
  tankEngineAt(id, level, pos, speedFrac = 0) {
    if (!ctx) return; const a = this.samples.tankLoop, key = 'tank' + id;
    if (!a || !a.length) { if (id === 1 || level === 0) this.tankEngine(level); return; }
    let L = loops[key];
    if (!L) { if (level <= 0) return; const s = ctx.createBufferSource(); s.buffer = a[0]; s.loop = true; const g = ctx.createGain(); g.gain.value = 0; const pn = this.panner(12); s.connect(g); g.connect(pn); pn.connect(master); s.start(0, Math.random() * 3); L = loops[key] = { s, g, pn }; this.tankLoops = (this.tankLoops || 0) + 1; }
    if (pos) this.setPos(L.pn, pos);
    L.s.playbackRate.setTargetAtTime(0.85 + 0.35 * speedFrac, ctx.currentTime, 0.2);
    L.g.gain.setTargetAtTime(this.muted ? 0 : level, ctx.currentTime, 0.15);
    if (level <= 0 && pos === null) { try { L.s.stop(ctx.currentTime + 0.6); } catch (_) {} delete loops[key]; }
  },
  tankEngine(level) { // synth fallback
    if (!ctx) return;
    let L = loops.tank;
    if (!L) { if (level <= 0) return; const o = ctx.createOscillator(), o2 = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain(); o.type = 'sawtooth'; o.frequency.value = 42; o2.type = 'square'; o2.frequency.value = 21.5; f.type = 'lowpass'; f.frequency.value = 220; g.gain.value = 0; o.connect(f); o2.connect(f); f.connect(g); g.connect(master); o.start(); o2.start(); L = loops.tank = { g }; }
    L.g.gain.setTargetAtTime(this.muted ? 0 : level * 0.35, ctx.currentTime, 0.2);
  },
  stopTanks() { for (const k in loops) if (k.startsWith('tank')) loops[k].g.gain.setTargetAtTime(0, ctx.currentTime, 0.2); this.siren(false); },
  // end of battle: fade the battle loop out, then play the sting once
  sting(win) {
    if (!ctx) return; const t = ctx.currentTime;
    if (this.music) { this.music.g.gain.cancelScheduledValues(t); this.music.g.gain.setValueAtTime(this.music.g.gain.value, t); this.music.g.gain.linearRampToValueAtTime(0.0001, t + 1.5); }
    setTimeout(() => { if (!this.play(win ? 'victory' : 'defeat', 0.9, 1)) (win ? [523, 659, 784, 1046] : [392, 330, 262, 196]).forEach((f, i) => this.tone({ type: 'triangle', f, dur: 0.5, vol: 0.25, delay: i * 0.25 })); this.stingPlayed = win ? 'victory' : 'defeat'; }, 1500);
  },
  // looping sample (fireLoop, flameLoop); returns true if the sample exists
  sampleLoop(name, level) {
    const a = this.samples[name]; if (!ctx || !a || !a.length) return false;
    let L = loops['s_' + name];
    if (!L) { const s = ctx.createBufferSource(); s.buffer = a[0]; s.loop = true; const g = ctx.createGain(); g.gain.value = 0; s.connect(g); g.connect(master); s.start(); L = loops['s_' + name] = { s, g }; }
    L.g.gain.setTargetAtTime(this.muted ? 0 : level, ctx.currentTime, 0.08);
    if (level > 0) this.trig(name);
    return true;
  },
  // ---- gunship (Greg's samples plug in by name: heliLoop, minigun, rocketLaunch; synth is the fallback)
  heliRotor(level, pos = null) {
    if (!ctx) return; if (this.samples.heliLoop?.length) { this.sampleLoop('heliLoop', level * 0.8); return; }
    let H = loops.heli;
    if (!H) { // filtered noise chopped by a ~13 Hz LFO = blade "whop" + low turbine whine
      const s = noiseSrc(), fl = ctx.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = 420;
      const chop = ctx.createGain(); chop.gain.value = 0.5; const lfo = ctx.createOscillator(); lfo.frequency.value = 13; const lg = ctx.createGain(); lg.gain.value = 0.5; lfo.connect(lg); lg.connect(chop.gain);
      const g = ctx.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(chop); chop.connect(g);
      const w = ctx.createOscillator(); w.type = 'triangle'; w.frequency.value = 210; const wg = ctx.createGain(); wg.gain.value = 0.05; w.connect(wg); wg.connect(g);
      g.connect(master); s.start(); lfo.start(); w.start(); H = loops.heli = { s, g, lfo };
    }
    H.g.gain.setTargetAtTime(this.muted ? 0 : level * 0.75, ctx.currentTime, 0.12);
  },
  minigun() {
    if (!ctx) return; const now = performance.now(); if (now - (this._mgT || 0) < 45) return; this._mgT = now;
    if (this.play('minigun', 0.5, 0.95 + Math.random() * 0.1)) return;
    this.noise({ dur: 0.06, type: 'bandpass', f: 1800, q: 0.8, vol: 0.32 }); this.tone({ type: 'square', f: 120, f2: 70, dur: 0.05, vol: 0.08 });
  },
  rocket() { if (this.play('rocketLaunch', 0.7, 1.1)) return; this.noise({ dur: 0.45, type: 'bandpass', f: 900, f2: 2600, q: 1.2, vol: 0.4 }); this.tone({ type: 'sawtooth', f: 220, f2: 90, dur: 0.3, vol: 0.06 }); },
  // continuous loops: flame, jet. level 0..1
  loop(name, level) {
    if (!ctx) return;
    if (name === 'flame' && this.samples.flameLoop && this.samples.flameLoop.length) {
      const on = level > 0;
      if (on && !this._flameOn) this.play('flameStart', 0.8);
      if (!on && this._flameOn) this.play('flameEnd', 0.7);
      this._flameOn = on; this.sampleLoop('flameLoop', on ? 0.75 : 0); return;
    }
    let L = loops[name];
    if (!L) {
      const s = noiseSrc(), fl = ctx.createBiquadFilter(), g = ctx.createGain(); g.gain.value = 0;
      if (name === 'flame') { fl.type = 'bandpass'; fl.frequency.value = 700; fl.Q.value = 0.5; }
      else { fl.type = 'lowpass'; fl.frequency.value = 900; }
      s.connect(fl); fl.connect(g); g.connect(master); s.start();
      let o = null;
      if (name === 'jet') { o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 95; const og = ctx.createGain(); og.gain.value = 0.15; o.connect(og); og.connect(g); o.start(); }
      L = loops[name] = { s, fl, g, o };
    }
    const target = this.muted ? 0 : level * (name === 'jet' ? 0.5 : 0.45);
    L.g.gain.setTargetAtTime(target, ctx.currentTime, 0.06);
  },
};
