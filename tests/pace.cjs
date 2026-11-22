// Campaign pacing estimate: a god-mode stand-in player walks to the current objective and fights there
// (stands in the zone, flames bastions/keep) while both armies, tanks and barrages run normally. Reports sim minutes per milestone.
const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const URL = (process.env.URL || 'http://127.0.0.1:8812/index.html') + '?test&campaign&mute&quality=low&seed=' + (process.env.SEED || 7);
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-watchdog'] });
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.goto(URL); await p.waitForTimeout(2500); await p.evaluate(() => localStorage.removeItem('soa_campaign')); await p.click('#play'); await p.waitForTimeout(1000);
  await p.evaluate(() => { G.god = true; window._ms = []; window._last = ''; });
  const MAX = +(process.env.MAX_MIN || 120) * 60;
  for (;;) {
    const r = await p.evaluate(() => {
      const C = G.campaign, W = G.world, dt = 1 / 15;
      for (let i = 0; i < 15 * 30; i++) {
        let tgt;
        if (C.district < 3) { const d = [[1, 2], [3, 4], [5, 6, 7]][C.district]; tgt = d.map(j => W.cps[j]).find(c => c.owner !== 'ally') || d.map(j => W.cps[j]).sort((a, b) => a.prog - b.prog)[0]; }
        else if (C.stage <= 1) tgt = W.cps[8];
        else { const bb = C.stage === 2 ? C.bastions.find(x => !x.collapsed) : W.keep; if (bb) { tgt = { x: bb.x, z: bb.z + bb.d / 2 + 4 }; __soa.damageBuilding(bb, 6 * dt, 70 * dt, 'player'); } }
        const pl = G.player; if (tgt && pl.alive && !pl.downed) { const dx = tgt.x - pl.x, dz = tgt.z - pl.z, L = Math.hypot(dx, dz); if (L > 3) { const s = Math.min(L, 6 * dt); [pl.x, pl.z] = W.pushOut(pl.x + dx / L * s, pl.z + dz / L * s, 0.5); } }
        G.step(dt, dt);
        const key = C.district + ':' + C.stage + ':' + (C.secureT > 0 ? 'hold' : '') + ':' + C.lastStand;
        if (key !== window._last) { window._last = key; window._ms.push([Math.round(G.t), C.objective() ? C.objective().replace(/<[^>]+>/g, '') : '']); }
        if (G.over) break;
      }
      return { t: G.t, over: G.over, win: G.win, ms: window._ms.length };
    });
    if (r.over || r.t > MAX) break;
  }
  const out = await p.evaluate(() => ({ ms: window._ms, t: Math.round(G.t), over: G.over, win: G.win, why: document.getElementById('endWhy').textContent, burn: G.burnPct(), lvl: G.prog.level }));
  for (const [t, o] of out.ms) console.log(`${(t / 60).toFixed(1).padStart(5)} min  ${o}`);
  console.log(`END at ${(out.t / 60).toFixed(1)} min: over=${out.over} win=${out.win} ${out.why} · city burned ${out.burn}% · level ${out.lvl}`);
  if (errs.length) console.log('ERRORS', errs.slice(0, 5));
  await b.close();
})();
