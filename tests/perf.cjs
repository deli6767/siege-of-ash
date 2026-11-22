// Headless frame-cost profile. Usage: node tests/perf.cjs [label]   (server on :8812). QUALITY env = low|med|high (default: page default)
const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const URL = (process.env.URL || 'http://127.0.0.1:8812/index.html') + '?test&mute' + (process.env.QUALITY ? '&quality=' + process.env.QUALITY : '');
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-watchdog'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } }); const errs = [];
  p.on('pageerror', e => errs.push(e.message)); p.on('console', m => { if (m.type() === 'error') errs.push(m.text()); });
  await p.goto(URL); await p.waitForTimeout(3000); await p.click('#play'); await p.waitForTimeout(1500);
  await p.evaluate(() => { G.god = true; G.paused = true; });
  const views = [['camp (start)', 0, 205, 0], ['mid-city street', 0, 40, 0], ['keep approach', 0, -230, 0]];
  const out = {};
  // after 3 sim-minutes of battle (fires, units, fx)
  for (const phase of ['start', 'after 3 min battle']) {
    if (phase !== 'start') await p.evaluate(() => { G.paused = false; __soa.step(180); G.paused = true; });
    for (const [name, x, z] of views) {
      const r = await p.evaluate(([x, z]) => {
        __soa.teleport(x, z); const pl = G.player; pl.yaw = 0; pl.pitch = -0.05;
        G.lodT = 0; __soa.render(); __soa.render(); // warm + LOD
        const info = G.renderer.info; info.autoReset = false;
        const N = 8; let ms = 0, calls = 0, tris = 0;
        for (let i = 0; i < N; i++) { info.reset(); const t0 = performance.now(); __soa.render(); G.renderer.getContext().finish(); ms += performance.now() - t0; calls += info.render.calls; tris += info.render.triangles; }
        info.autoReset = true;
        const t1 = performance.now(); G.paused = false; __soa.step(1, 1 / 30); G.paused = true; const simMs = (performance.now() - t1) / 30;
        let meshes = 0, casters = 0, lights = 0, shadowLights = 0; G.scene.traverseVisible(o => { if (o.isMesh || o.isPoints || o.isSprite) { meshes++; if (o.castShadow) casters++; } if (o.isLight && o.intensity > 0) { lights++; if (o.castShadow) shadowLights++; } });
        return { calls: Math.round(calls / N), tris: Math.round(tris / N), renderMs: +(ms / N).toFixed(1), simMs: +simMs.toFixed(2), visibleObjs: meshes, shadowCasters: casters, lights, shadowLights, units: G.units.filter(u => u.state !== 'dead').length, burning: G.world.buildings.filter(b => b.burning && !b.collapsed).length, pr: G.renderer.getPixelRatio(), shadowMap: G.scene.children.find(o => o.isDirectionalLight)?.shadow.mapSize.x };
      }, [x, z]);
      out[phase + ' | ' + name] = r; console.log(phase.padEnd(20), name.padEnd(16), JSON.stringify(r));
    }
  }
  const avg = k => (Object.values(out).reduce((s, r) => s + r[k], 0) / Object.keys(out).length);
  console.log('AVERAGE', JSON.stringify({ calls: Math.round(avg('calls')), tris: Math.round(avg('tris')), renderMs: +avg('renderMs').toFixed(1), simMs: +avg('simMs').toFixed(2) }));
  console.log(errs.length ? 'ERRORS ' + errs.slice(0, 5).join('\n') : 'no errors'); await b.close();
})();
