// Verify the published GitHub Pages build: solo game (assets, models, campaign) + a real PeerJS co-op join. Two pages max.
const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const URL = process.env.URL || 'https://deli6767.github.io/siege-of-ash/';
const OUT = __dirname + '/../shots/';
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-watchdog', '--autoplay-policy=no-user-gesture-required', '--disable-features=WebRtcHideLocalIpsWithMdns'] }); // headless: plain host ICE candidates (mDNS names don't resolve in the sandbox)
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } }); const errs = [];
  const watch = (p, tag) => { p.on('pageerror', e => errs.push(`[${tag}] PAGEERROR ${e.message}`)); p.on('console', m => { if (m.type() === 'error') errs.push(`[${tag}] console ${m.text()}`); });
    p.on('requestfailed', r => { if (!/peerjs\.com/.test(r.url())) errs.push(`[${tag}] REQFAIL ${r.url()}`); }); p.on('response', r => { if (r.status() >= 400) errs.push(`[${tag}] HTTP ${r.status()} ${r.url()}`); }); };
  const until = (p, fn, arg = null, ms = 40000) => p.waitForFunction(fn, arg, { timeout: ms, polling: 200 }).then(() => true).catch(() => false);
  // 1. solo, normal (campaign) mode
  const p = await ctx.newPage(); watch(p, 'solo');
  await p.goto(URL + '?mute', { waitUntil: 'load' }); await p.waitForTimeout(4000);
  const menu = await p.evaluate(() => ({ camp: document.getElementById('menuCampaign')?.textContent || '', peer: typeof window.Peer, ver: document.title }));
  ok(menu.peer === 'function' && /Campaign/.test(menu.camp), `live menu: PeerJS loaded, campaign line "${menu.camp.trim()}"`);
  await p.click('#play'); await p.waitForTimeout(1500);
  await until(p, () => ['ui', 'tankModel', 'jetModel', 'soldierModels'].every(k => (G.assetsLoaded || []).includes(k)), null, 45000);
  await p.evaluate(() => { G.god = true; __soa.teleport(0, 160); __soa.aimAt(0, 6, 128); }); await p.waitForTimeout(3000);
  const r = await p.evaluate(() => ({ mode: G.mode, assets: G.assetsLoaded, allies: G.army.alive('ally'), enemies: G.army.alive('enemy'), samples: Object.keys(G.audio.sampleUrls || {}).length, campaign: G.campaign.enabled, obj: document.getElementById('objective').textContent, lockedC: G.campaign.locked(3) }));
  ok(r.mode === 'play' && r.allies > 10 && r.enemies > 20, `live game runs (${r.allies} vs ${r.enemies})`);
  ok(['tankModel', 'jetModel', 'soldierModels', 'walls', 'fireAtlas'].every(k => r.assets.includes(k)) && r.samples >= 12, `Greg's models + textures + ${r.samples} sound samples load from Pages`);
  ok(r.campaign && r.lockedC && /District 1/.test(r.obj), `campaign active on live build: "${r.obj}"`);
  await p.screenshot({ path: OUT + 'live_github_pages.png' });
  // 2. real PeerJS co-op: this page hosts, a second page joins via the invite link
  await p.goto(URL + '?mute&quality=low&seed=21', { waitUntil: 'load' }); await p.waitForTimeout(3000);
  await p.click('#coopHost');
  const made = await until(p, () => document.getElementById('coopLink').value.includes('#room='));
  const link = await p.evaluate(() => document.getElementById('coopLink').value);
  ok(made, `live PeerJS room created (${link.split('#')[1] || 'none'})`);
  const g = await ctx.newPage(); watch(g, 'guest');
  let joined = false;
  if (made) { await g.goto(link); joined = await until(g, () => Object.keys(G.players).length === 2, null, 45000) && await until(p, () => Object.keys(G.players).length === 2, null, 20000); }
  const dbg = made ? await Promise.all([p, g].map(x => x.evaluate(() => ({ st: document.getElementById('coopStatus')?.textContent, n: Object.keys(G.players).length, role: G.coop.role })).catch(e => e.message))) : [];
  ok(joined, 'guest joined the host over PeerJS (2 players in both lobbies) ' + JSON.stringify(dbg));
  if (joined) {
    await p.click('#coopStart');
    const started = await until(g, () => G.mode === 'play' && G.coop.started && G.coop.remoteSoldierUnits().length === 1, null, 30000);
    await p.evaluate(() => { G.godAll = true; });
    await g.waitForTimeout(3000);
    const s = await g.evaluate(() => ({ snaps: G.coop.stats?.snapsIn ?? G.coop.snapCount ?? -1, isClient: G.coop.isClient, units: G.units.length, d: G.campaign.district, en: G.campaign.enabled }));
    ok(started && s.isClient && s.units > 10, `co-op match running on guest via PeerJS (${s.units} units mirrored, campaign ${s.en ? 'on' : 'off'}, district ${s.d + 1})`);
    await g.screenshot({ path: OUT + 'live_coop_guest.png' }); await p.screenshot({ path: OUT + 'live_coop_host.png' });
  }
  console.log(errs.length ? 'ERRORS\n' + errs.join('\n') : 'PASS zero console errors / failed requests');
  if (errs.length) fail++;
  console.log(fail ? `\n${fail} FAILED` : '\nLIVE OK'); await b.close(); process.exit(fail ? 1 : 0);
})();
