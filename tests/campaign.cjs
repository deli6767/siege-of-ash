// District campaign test: gating, district hold, saved progress + continue, three-stage keep, Last Stand, victory clears the save.
// Usage: node tests/campaign.cjs   (server on :8812). One browser page.
const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const URL = (process.env.URL || 'http://127.0.0.1:8812/index.html') + '?test&campaign';
const OUT = __dirname + '/../shots/';
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-watchdog', '--autoplay-policy=no-user-gesture-required'] });
  const errs = []; const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => errs.push('PAGEERROR: ' + e.message)); page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  const ev = (f, a) => page.evaluate(f, a);
  await page.goto(URL); await page.waitForTimeout(3000);
  await ev(() => localStorage.removeItem('soa_campaign')); await page.reload(); await page.waitForTimeout(3000);
  ok(await ev(() => !document.getElementById('continue')), 'no saved campaign -> no CONTINUE button');
  await page.click('#play'); await page.waitForTimeout(1200);
  await ev(() => { G.god = true; G.noBarrage = true; G.noTanks = true; });
  // helpers: clear enemies from a zone, stand in it, sim until it flips
  const holdAt = (id, secs) => ev(([id, secs]) => {
    const c = G.world.cps[id]; __soa.teleport(c.x + 2, c.z + 2);
    for (let t = 0; t < secs; t += 0.1) { for (const u of G.units) if (u.team === 'enemy' && u.state === 'alive' && Math.hypot(u.x - c.x, u.z - c.z) < 30) G.combat.damageUnit(u, 999, 'test'); __soa.step(0.1); }
    return { owner: c.owner, prog: +c.prog.toFixed(2) };
  }, [id, secs]);
  const C0 = await ev(() => ({ en: G.campaign.enabled, d: G.campaign.district, lockC: G.campaign.locked(3), lockA: G.campaign.locked(1), bast: G.campaign.bastions.length, obj: document.getElementById('objective').textContent }));
  ok(C0.en && C0.d === 0 && C0.lockC && !C0.lockA, `campaign starts in District 1 (Foundry C locked, Market A open) — HUD: "${C0.obj}"`);
  ok(C0.bast === 2, `keep has ${C0.bast} bastions`);
  const f = await holdAt(3, 25); ok(f.owner !== 'ally' && f.prog <= 0, `standing in fortified Foundry for 25s does not capture it (owner ${f.owner}, prog ${f.prog})`);
  await ev(() => G.hud.update(0.016)); await page.screenshot({ path: OUT + 'campaign_01_district1_locked.png' });
  const a = await holdAt(1, 40), b = await holdAt(2, 40);
  ok(a.owner === 'ally' && b.owner === 'ally', `District 1 checkpoints captured (A ${a.owner}, B ${b.owner})`);
  if (await ev(() => G.world.cps[1].owner !== 'ally')) await holdAt(1, 40); // enemy may have retaken A while we were at B
  const h = await ev(() => { const W = G.world; for (let t = 0; t < 10 && G.campaign.secureT <= 0; t += 0.1) { for (const u of G.units) if (u.team === 'enemy' && u.state === 'alive' && [1, 2].some(i => Math.hypot(u.x - W.cps[i].x, u.z - W.cps[i].z) < 35)) G.combat.damageUnit(u, 999, 'test'); __soa.step(0.1); } G.hud.update(0.016); return { sec: G.campaign.secureT, obj: document.getElementById('objective').textContent }; });
  ok(h.sec > 0, `district hold timer started (${h.sec.toFixed(0)}s, HUD "${h.obj}")`);
  // hold both zones until the timer runs out (sim time; bounce between them clearing attackers)
  const held = await ev(() => { const W = G.world; for (let t = 0; t < 120 && G.campaign.district === 0; t += 0.1) { for (const u of G.units) if (u.team === 'enemy' && u.state === 'alive' && [1, 2].some(i => Math.hypot(u.x - W.cps[i].x, u.z - W.cps[i].z) < 35)) G.combat.damageUnit(u, 999, 'test'); __soa.step(0.1); } return { d: G.campaign.district, lockC: G.campaign.locked(3), sec: G.campaign.secured[0] }; });
  ok(held.d === 1 && held.sec && !held.lockC, `District 1 SECURED after holding -> District 2 unlocked (Foundry open: ${!held.lockC})`);
  await page.screenshot({ path: OUT + 'campaign_02_district_secured.png' });
  const coll = await ev(() => { const bs = G.world.buildings.filter(b => !b.isKeep && !b.isBastion && b.z > 100 && !b.collapsed).slice(0, 3); bs.forEach(b => __soa.collapse(b)); __soa.step(3); G.campaign.save(); return { ids: G.world.buildings.filter(b => b.collapsed).map(b => b.id).sort((a, b) => a - b), t: Math.round(G.t) }; });
  const sv = await ev(() => JSON.parse(localStorage.getItem('soa_campaign') || 'null'));
  ok(sv && sv.district === 1 && sv.collapsed.length === coll.ids.length, `progress saved to localStorage (district ${sv && sv.district}, ${sv && sv.collapsed.length} collapsed, t ${sv && sv.t}s)`);
  // reload -> continue
  await page.reload(); await page.waitForTimeout(3000);
  ok(await ev(() => !!document.getElementById('continue')), 'menu offers CONTINUE CAMPAIGN after reload: "' + await ev(() => document.getElementById('menuCampaign').textContent) + '"');
  await page.screenshot({ path: OUT + 'campaign_03_menu_continue.png' });
  await page.click('#continue'); await page.waitForTimeout(1500);
  const r = await ev(() => ({ d: G.campaign.district, a: G.world.cps[1].owner, b: G.world.cps[2].owner, ids: G.world.buildings.filter(b => b.collapsed).map(b => b.id).sort((a, b) => a - b), t: Math.round(G.t), mode: G.mode }));
  ok(r.mode === 'play' && r.d === 1 && r.a === 'ally' && r.b === 'ally', `campaign resumed in District 2 with A/B held (mode ${r.mode})`);
  ok(JSON.stringify(r.ids) === JSON.stringify(coll.ids) && Math.abs(r.t - coll.t) <= 3, `collapsed buildings (${r.ids.length}) and campaign clock (${r.t}s) restored`);
  // jump to the keep district
  await ev(() => { G.god = true; G.noBarrage = true; G.noTanks = true; const W = G.world; for (const i of [3, 4, 5, 6, 7]) { const c = W.cps[i]; c.owner = 'ally'; c.prog = 1; c.capturedAt = G.t; W.colorCP(c); } G.campaign.district = 3; G.campaign.secured = [true, true, true, false]; G.campaign.stage = 1; });
  const g = await holdAt(8, 60); ok(g.owner === 'ally', `Stage I: Keep Gate captured (${g.owner})`);
  const s2 = await ev(() => { __soa.step(0.2); const K = G.world.keep, hp = K.hp; import('./js/fire.js').then(m => m.damageBuilding(G, K, 100, 0)); return { st: G.campaign.stage, shield: G.keepShield, left: G.campaign.bastionsLeft(), hp }; });
  await page.waitForTimeout(300);
  const kd = await ev(hp => hp - G.world.keep.hp, s2.hp);
  ok(s2.st === 2 && s2.shield && s2.left === 2, `Stage II: keep still fortified while ${s2.left} bastions stand`);
  ok(kd > 0 && kd <= 26, `keep takes only shielded damage in Stage II (${kd.toFixed(0)} of 100)`);
  await ev(() => { const b = G.campaign.bastions[0]; __soa.teleport(b.x, b.z + b.d / 2 + 14); __soa.aimAt(b.x, b.h * 0.6, b.z); for (const x of G.campaign.bastions) x.heat = 60, x.burning = true, x.fire = 0.6; __soa.step(2); __soa.render(); });
  await page.screenshot({ path: OUT + 'campaign_04_keep_stage2_bastions.png' });
  const s3 = await ev(async () => { for (const b of G.campaign.bastions) await __soa.collapse(b); __soa.step(0.5); G.hud.update(0.016); return { st: G.campaign.stage, shield: G.keepShield, obj: document.getElementById('objective').textContent }; });
  ok(s3.st === 3 && !s3.shield, `Stage III: bastions down -> keep vulnerable (objective "${s3.obj}")`);
  const ls = await ev(() => { G.noTanks = false; const K = G.world.keep; K.hp = K.maxHp * 0.45; const n0 = G.tanks.list.length; __soa.step(0.3); return { ls: G.campaign.lastStand, tanks: G.tanks.list.length - n0 }; });
  ok(ls.ls && ls.tanks >= 1, `Last Stand at 50% keep HP (+${ls.tanks} tanks, counter-attack)`);
  await ev(() => { __soa.step(1); __soa.render(); }); await page.screenshot({ path: OUT + 'campaign_05_keep_last_stand.png' });
  await ev(() => __soa.collapse(G.world.keep)); await page.waitForFunction(() => G.over, null, { timeout: 15000 }).catch(() => {}); await page.waitForTimeout(300);
  const v = await ev(() => ({ over: G.over, win: G.win, save: localStorage.getItem('soa_campaign'), title: document.getElementById('endTitle').textContent, rows: document.getElementById('endStats').textContent }));
  ok(v.over && v.win && v.save === null, `keep destroyed -> ${v.title}, saved campaign cleared`);
  ok(/Districts secured4 \/ 4/.test(v.rows), 'end screen shows Districts secured 4 / 4');
  await page.screenshot({ path: OUT + 'campaign_06_victory.png' });
  ok(errs.length === 0, 'no console errors' + (errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''));
  console.log(fail ? `\n${fail} FAILED` : '\nALL PASSED'); await browser.close(); process.exit(fail ? 1 : 0);
})();
