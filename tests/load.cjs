const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const URL = process.env.URL || 'http://127.0.0.1:8812/index.html';
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = []; page.on('pageerror', e => errs.push('PAGEERROR ' + e.message + '\n' + e.stack)); page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.type() + ': ' + m.text()); });
  await page.goto(URL + '?test'); await page.waitForTimeout(3000);
  await page.screenshot({ path: '/tmp/soa_menu.png' });
  await page.click('#play'); await page.waitForTimeout(3000);
  await page.waitForTimeout(4000); console.log(await page.evaluate(() => JSON.stringify({ fps: G.fps, units: G.units.length, b: G.world.buildings.length, nodes: G.world.nodes.length, assets: G.assetsLoaded, heroes: G.heroes && G.heroes.stats(), calls: G.renderer.info.render.calls, tris: G.renderer.info.render.triangles, heroMeshes: (()=>{let n=0; G.heroes && G.heroes.slots[0].obj.traverse(o=>o.isMesh&&n++); return n})() })));
  await page.screenshot({ path: '/tmp/soa_play.png' });
  console.log(errs.join('\n') || 'no errors');
  await browser.close();
})();
