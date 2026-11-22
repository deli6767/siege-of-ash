// Ally AI A/B sim: same seeds, armies fight on their own (player god-mode at camp) with the v0.4 squad tactics OFF vs ON.
// Reports checkpoint capture times, allied soldiers killed (permanently) vs downed, enemy kills, tactic counters and AI cost.
// usage: node tests/allyai.cjs [minutes=6] [trials=3]
const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const MIN = +(process.argv[2] || 6), TRIALS = +(process.argv[3] || 3);
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const errs = [], res = { off: [], on: [] };
  for (let tr = 0; tr < TRIALS; tr++) for (const mode of ['off', 'on']) {
    const p = await b.newPage({ viewport: { width: 640, height: 360 } });
    p.on('pageerror', e => errs.push(mode + ': ' + e.message));
    await p.addInitScript(seed => { let s = seed >>> 0; Math.random = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }, 1234 + tr * 777);
    await p.goto('http://127.0.0.1:8812/index.html?test&mute&gfx=low'); await p.waitForTimeout(2000);
    await p.evaluate(m => { G.smartAllies = m === 'on'; }, mode);
    await p.click('#play'); await p.waitForTimeout(300);
    const r = await p.evaluate(MIN => {
      G.god = true; const caps = [], t0 = G.t; let ai = 0, frames = 0; const step = G.army.update.bind(G.army);
      G.army.update = dt => { const a = performance.now(); step(dt); ai += performance.now() - a; frames++; };
      let owned = G.world.cps.filter(c => c.owner === 'ally').length;
      for (let s = 0; s < MIN * 60; s += 5) { __soa.step(5); const n = G.world.cps.filter(c => c.owner === 'ally').length; while (n > owned) { caps.push(Math.round(G.t - t0)); owned++; } owned = n; if (G.over) break; }
      const S = G.stats;
      return { caps, owned, deaths: S.allyDeaths || 0, downs: S.alliesLost, revives: S.allyRevives || 0, killed: S.enemiesKilled, cover: S.allyCover || 0, flanks: S.allyFlanks || 0, nades: S.allyNades || 0, dodges: S.allyDodges || 0, aiMs: +(ai / frames).toFixed(3), allies: G.army.alive('ally') };
    }, MIN);
    res[mode].push(r); console.log(`trial ${tr + 1} ${mode.toUpperCase().padEnd(3)}`, JSON.stringify(r)); await p.close();
  }
  const avg = (a, f) => a.reduce((s, x) => s + f(x), 0) / a.length, capT = (r, k) => r.caps[k] ?? MIN * 60;
  const sum = m => ({ captured: avg(res[m], r => r.caps.length).toFixed(1), first3: avg(res[m], r => (capT(r, 0) + capT(r, 1) + capT(r, 2)) / 3).toFixed(0) + 's', deaths: avg(res[m], r => r.deaths).toFixed(1), downs: avg(res[m], r => r.downs).toFixed(1), killed: avg(res[m], r => r.killed).toFixed(0), kd: (avg(res[m], r => r.killed) / Math.max(1, avg(res[m], r => r.deaths))).toFixed(2), aiMs: avg(res[m], r => r.aiMs).toFixed(3) });
  const off = sum('off'), on = sum('on');
  console.log('\nBEFORE (tactics off):', JSON.stringify(off)); console.log('AFTER  (tactics on) :', JSON.stringify(on));
  const better = +on.captured > +off.captured || parseFloat(on.first3) < parseFloat(off.first3) || +on.deaths < +off.deaths;
  console.log(better ? 'PASS smarter allies capture faster or lose fewer soldiers' : 'FAIL no improvement');
  console.log(errs.length ? 'ERRORS\n' + errs.join('\n') : 'no errors'); await b.close(); process.exit(better && !errs.length ? 0 : 1);
})();
