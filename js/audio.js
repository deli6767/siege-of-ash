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
    const s = ctx.createBufferSource(); s.buffer = a[(Math.random() * a.length) | 0]; s.playbackRate.value = rate * (0.94 + Math.random() * 0.12);
    const g = ctx.createGain(); g.gain.value = vol; s.connect(g); g.connect(master); s.start(); return true;
  },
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
  bombDrop() { this.tone({ type: 'sine', f: 1400, f2: 300, dur: 1.0, vol: 0.12 }); },
  missile() { this.noise({ dur: 0.6, type: 'bandpass', f: 1200, f2: 3000, q: 1, vol: 0.5 }); },
  // looping sample (fireLoop, flameLoop); returns true if the sample exists
  sampleLoop(name, level) {
    const a = this.samples[name]; if (!ctx || !a || !a.length) return false;
    let L = loops['s_' + name];
    if (!L) { const s = ctx.createBufferSource(); s.buffer = a[0]; s.loop = true; const g = ctx.createGain(); g.gain.value = 0; s.connect(g); g.connect(master); s.start(); L = loops['s_' + name] = { s, g }; }
    L.g.gain.setTargetAtTime(this.muted ? 0 : level, ctx.currentTime, 0.08); return true;
  },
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
