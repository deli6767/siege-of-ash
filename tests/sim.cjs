// Long headless simulation: 10 game-minutes (tanks + barrages included) of the armies fighting on their own (player in god mode at camp).
const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto('http://127.0.0.1:8812/index.html?test&mute'); await p.waitForTimeout(2500); await p.click('#play'); await p.waitForTimeout(500);
  for (let m = 1; m <= 10; m++) {
    const r = await p.evaluate(() => { G.god = true; const t0 = performance.now(); __soa.step(60); const ms = (performance.now() - t0) / 1800;
      return { ms: ms.toFixed(2), allies: G.army.alive('ally'), enemies: G.army.alive('enemy'), cps: G.world.cps.map(c => c.letter + ':' + c.owner[0]).join(' '), burning: G.world.buildings.filter(b => b.burning && !b.collapsed).length, collapsed: G.stats.collapsed, over: G.over, killed: G.stats.enemiesKilled, lost: G.stats.alliesLost, pressure: G.army.pressure().toFixed(2), tanks: G.tanks.alive() + '/' + (G.stats.tanks || 0) + ' killed ' + (G.stats.tanksKilled || 0), tankShots: G.stats.tankShots || 0, barrages: G.stats.barrages || 0, barrageHits: G.stats.barrageHits || 0, kinds: (() => { const k = {}; for (const u of G.units) if (u.team === 'enemy' && u.state !== 'dead') k[u.kind] = (k[u.kind] || 0) + 1; return k; })() }; });
    console.log('minute', m, JSON.stringify(r));
  }
  console.log(errs.length ? 'ERRORS ' + errs.join('\n') : 'no errors'); await b.close();
})();
