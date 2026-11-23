// Regression (v0.4.1): after a district is secured the army must ADVANCE — only ~3 soldiers stay at each held checkpoint,
// everyone else pushes to the new district's checkpoints (D1->D2, D2->D3, D3->Keep). Also covers the root cause of the
// "captured A and B and stayed perfectly still" bug: a map order on A used to stay active forever.
// usage: node tests/advance.cjs   (server on :8812). One browser page.
const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const URL = (process.env.URL || 'http://127.0.0.1:8812/index.html') + '?test&campaign&mute&gfx=low';
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
(async () => {
  const b = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 640, height: 360 } }); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { let s = 4242; Math.random = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; });
  await p.goto(URL); await p.waitForTimeout(2500); await p.evaluate(() => localStorage.removeItem('soa_campaign'));
  await p.click('#play'); await p.waitForTimeout(500);
  // scenario: own every checkpoint of districts < d (allies parked on the last district's points), optionally with map orders,
  // force the district secured, sim `secs` game-seconds, then measure where everyone is headed
  const run = (d, withOrder, secs = 30) => p.evaluate(async ([d, withOrder, secs]) => {
    const { DISTRICTS } = await import('./js/campaign.js');
    const G = __soa.G, cps = G.world.cps, C = G.campaign, held = DISTRICTS.slice(0, d).flatMap(x => x.cps), prev = DISTRICTS[d - 1].cps, next = DISTRICTS[d].cps;
    G.god = true; G.noBarrage = true; G.noTanks = true; G.squadOrders = [null, null, null];
    C.district = d - 1; C.secureT = 0; C.stage = 0;
    for (const id of held) if (id !== prev[0]) { const c = cps[id]; c.owner = 'ally'; c.prog = 1; G.world.colorCP(c); }
    if (withOrder) for (const s of [0, 1, 2]) G.army.setOrder(s, cps[prev[0]].x, cps[prev[0]].z); // "all squads: attack <first point>" while the enemy still holds it
    { const c = cps[prev[0]]; c.owner = 'ally'; c.prog = 1; G.world.colorCP(c); }
    if (withOrder) for (const s of [0, 1, 2]) G.squadOrders[s].cp = -1; // worst case: an order that does NOT auto-complete on capture (e.g. a move order onto the point)
    for (const u of G.units) if (u.team === 'enemy' && u.state === 'alive' && held.some(i => Math.hypot(u.x - cps[i].x, u.z - cps[i].z) < 45)) G.combat.damageUnit(u, 999, 'test');
    let k = 0; for (const u of G.units) if (u.team === 'ally' && u.state === 'alive') { const c = cps[prev[k++ % prev.length]]; [u.x, u.z] = G.world.pushOut(c.x + Math.random() * 10 - 5, c.z + Math.random() * 10 - 5, 0.5); u.path = []; u.goal = null; u.cover = null; u.objT = Math.random(); }
    __soa.teleport(cps[prev[0]].x + 3, cps[prev[0]].z + 3);
    for (let t = 0; t < 4; t += 0.1) __soa.step(0.1); // settle (garrisons assigned, orders active)
    const ordersBefore = G.squadOrders.filter(Boolean).length;
    C.clearDistrict(); // FORCE secured
    const start = new Map(G.units.filter(u => u.team === 'ally' && u.state === 'alive').map(u => [u.id, [u.x, u.z]]));
    const dNext = (x, z) => Math.min(...next.map(i => Math.hypot(cps[i].x - x, cps[i].z - z)));
    for (let t = 0; t < secs; t += 0.1) __soa.step(0.1);
    const al = G.units.filter(u => u.team === 'ally' && u.state === 'alive' && start.has(u.id)); // soldiers that were there at the moment of securing
    const nearest = g => cps.reduce((b, c) => Math.hypot(g.x - c.x, g.z - c.z) < Math.hypot(g.x - b.x, g.z - b.z) ? c : b, cps[0]);
    const atPrev = {}; for (const id of held) atPrev[cps[id].letter] = al.filter(u => Math.hypot(u.x - cps[id].x, u.z - cps[id].z) < 22 && !u.moving).length; // standing at an old point
    const gar = {}; for (const id of held) gar[cps[id].letter] = G.units.filter(u => u.team === 'ally' && u.state === 'alive' && u.role === 'garrison' && u.home === id).length;
    const free = al.filter(u => u.role !== 'garrison');
    const toNext = free.filter(u => { const g = u.goal; if (!g) return false; const c = nearest(g); return (d < 3 ? next.includes(c.id) : Math.hypot(g.x - cps[next[0]].x, g.z - cps[next[0]].z) < 40) || (c.owner !== 'ally' && c.id !== 0 && !C.locked(c.id)); }).length; // new district, or retaking a point the enemy grabbed back
    const closer = free.filter(u => { const [x0, z0] = start.get(u.id), g = u.goal; return dNext(u.x, u.z) < dNext(x0, z0) - 15 || (g && Math.hypot(g.x - u.x, g.z - u.z) < Math.hypot(g.x - x0, g.z - z0) - 15); }).length; // made real progress (toward the new district or its own objective)
    const why = {}; for (const u of free) { const g = u.goal; const key = !g ? 'none' : nearest(g).letter + (G.army.squads?.[u.squad]?.flank && (u.id & 1) ? '/flank' : '') + (u.medic ? '/medic' : ''); why[key] = (why[key] || 0) + 1; }
    return { why, district: C.district, ordersBefore, ordersAfter: G.squadOrders.filter(Boolean).length, n: al.length, free: free.length, toNext, closer, atPrev, gar, obj: C.objective().replace(/<[^>]+>/g, '') };
  }, [d, withOrder, secs]);
  const check = (label, r, d) => {
    console.log(label, JSON.stringify(r));
    ok(r.district === d, `${label}: campaign advanced to district ${d + 1} ("${r.obj}")`);
    ok(r.ordersAfter === 0, `${label}: no squad order left pinning the army (${r.ordersBefore} before -> ${r.ordersAfter} after)`);
    ok(Object.values(r.gar).every(n => n <= 3), `${label}: at most 3 garrison per held checkpoint ${JSON.stringify(r.gar)}`);
    ok(Object.values(r.atPrev).every(n => n <= 5), `${label}: at most ~3 soldiers still standing at each old checkpoint ${JSON.stringify(r.atPrev)}`);
    ok(r.toNext >= 0.75 * r.free && r.free >= r.n - 3 * Object.keys(r.gar).length, `${label}: most of the army heads for the new objective (${r.toNext}/${r.free} free soldiers, ${r.n} total)`);
    ok(r.closer >= 0.6 * r.free, `${label}: and actually moved toward it within 30 s (${r.closer}/${r.free} at least 15 m closer to the new district / their objective)`);
  };
  check('D1->D2 auto', await run(1, false), 1);
  check("D1->D2 after 'all squads -> A' order (Delon's bug)", await run(1, true), 1);
  check('D2->D3 auto', await run(2, false), 2);
  check('D2->D3 with order on C', await run(2, true), 2);
  check('D3->Keep with order on E', await run(3, true), 3);
  // Keep Stage I -> II: once the gate is ours the army storms the keep / bastions (not the rear), orders cleared again
  const k = await p.evaluate(() => {
    const G = __soa.G, cps = G.world.cps, C = G.campaign, gate = cps[__soa.GATE_ID]; G.army.setOrder(0, cps[5].x, cps[5].z); G.squadOrders[0].cp = -1;
    gate.owner = 'ally'; gate.prog = 1; G.world.colorCP(gate); for (const u of G.units) if (u.team === 'enemy' && Math.hypot(u.x - gate.x, u.z - gate.z) < 40) G.combat.damageUnit(u, 999, 'test');
    for (const u of G.units) if (u.team === 'ally' && u.state === 'alive') { [u.x, u.z] = G.world.pushOut(gate.x + Math.random() * 30 - 15, gate.z + 15 + Math.random() * 20, 0.5); u.path = []; u.goal = null; u.objT = Math.random(); }
    __soa.teleport(gate.x + 2, gate.z + 2);
    const start = new Map(G.units.filter(u => u.team === 'ally' && u.state === 'alive').map(u => [u.id, 0]));
    for (let t = 0; t < 30; t += 0.1) { for (const u of G.units) if (u.team === 'enemy' && u.state === 'alive' && Math.hypot(u.x - gate.x, u.z - gate.z) < 30) G.combat.damageUnit(u, 999, 'test'); __soa.step(0.1); }
    const free = G.units.filter(u => u.team === 'ally' && u.state === 'alive' && u.role !== 'garrison' && !u.medic && !(G.army.squads?.[u.squad]?.flank && (u.id & 1))).map(u => ({ squad: u.squad, goal: G.army.objective(u) })); // where auto sends each free soldier right now
    const nearest = g => cps.reduce((b, c) => Math.hypot(g.x - c.x, g.z - c.z) < Math.hypot(g.x - b.x, g.z - b.z) ? c : b, cps[0]);
    const toKeep = free.filter(u => u.goal && Math.hypot(u.goal.x - __soa.KEEP_POS.x, u.goal.z - __soa.KEEP_POS.z) < 90).length;
    const retake = free.filter(u => u.goal && Math.hypot(u.goal.x - __soa.KEEP_POS.x, u.goal.z - __soa.KEEP_POS.z) >= 90 && nearest(u.goal).owner !== 'ally' && u.squad === 2).length;
    return { stage: C.stage, orders: G.squadOrders.filter(Boolean).length, free: free.length, toKeep, retake, obj: C.objective().replace(/<[^>]+>/g, '') };
  });
  console.log('keep', JSON.stringify(k));
  ok(k.stage >= 2 && k.orders === 0, `Keep Stage II reached and orders cleared ("${k.obj}")`);
  ok(k.free >= 5 && k.toKeep >= 0.4 * k.free && k.toKeep + k.retake >= 0.75 * k.free, `army storms the keep in Stage II (${k.toKeep}/${k.free} free soldiers heading to the keep, ${k.retake} of the Charlie reserve retaking lost rear points)`);
  // attack orders complete on capture; plain move orders still override auto
  const o = await p.evaluate(() => {
    const G = __soa.G, cps = G.world.cps; G.squadOrders = [null, null, null];
    const tgt = cps.find(c => c.owner !== 'ally' && c.id !== 0); G.army.setOrder(0, tgt.x, tgt.z);
    const own = cps.find(c => c.owner === 'ally' && c.id !== 0), spot = { x: own.x + 20, z: own.z }; G.army.setOrder(1, spot.x, spot.z);
    for (let t = 0; t < 6; t += 0.1) __soa.step(0.1);
    const bravo = G.units.filter(u => u.team === 'ally' && u.state === 'alive' && u.squad === 1 && u.role !== 'garrison');
    const bravoGoal = bravo.filter(u => u.goal && Math.hypot(u.goal.x - spot.x, u.goal.z - spot.z) < 12).length;
    const attackActive = !!G.squadOrders[0];
    tgt.owner = 'ally'; tgt.prog = 1; for (let t = 0; t < 3; t += 0.1) __soa.step(0.1);
    return { attackActive, attackDone: !G.squadOrders[0], moveKept: !!G.squadOrders[1], bravoGoal, bravoN: bravo.length };
  });
  console.log('orders', JSON.stringify(o));
  ok(o.attackActive && o.attackDone, 'attack order on an enemy checkpoint stays active until it is captured, then the squad goes back on auto');
  ok(o.moveKept && o.bravoGoal >= 0.7 * o.bravoN, `a plain move order still overrides auto (${o.bravoGoal}/${o.bravoN} of Bravo heading to it)`);
  ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  console.log(fail ? `${fail} FAILED` : 'ALL PASS'); await b.close(); process.exit(fail ? 1 : 0);
})();
