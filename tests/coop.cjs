// Multi-tab co-op test (3 players via ?transport=local BroadcastChannel + PeerJS sanity check).
// v0.3: adapted from Hoppy's siege-coop test to the v2 city layout, plus v2 sync checks (tanks, barrages, XP, medkits).
// Usage: URL=http://127.0.0.1:8812/index.html node tests/coop.cjs
const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const URL_BASE = process.env.URL || 'http://127.0.0.1:8812/index.html';
const OUT = __dirname + '/../shots/';

let fail = 0;
const ok = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) fail++; };

(async () => {
  const browser = await chromium.launch({
    executablePath: '/usr/bin/google-chrome',
    args: [
      '--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--autoplay-policy=no-user-gesture-required',
      '--disable-gpu-watchdog', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows',
    ],
  });
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const errs = [];
  const watch = (p, tag) => {
    p.on('pageerror', e => errs.push(`[${tag}] PAGEERROR: ${e.message}`));
    p.on('console', m => { if (m.type() === 'error') errs.push(`[${tag}] console.error: ${m.text()}`); });
    p.on('requestfailed', r => errs.push(`[${tag}] REQFAIL: ${r.url()}`));
    p.on('response', r => { if (r.status() >= 400) errs.push(`[${tag}] HTTP ${r.status()} ${r.url()}`); });
  };
  const until = (p, fn, arg = null, ms = 35000) =>
    p.waitForFunction(fn, arg, { timeout: ms, polling: 100 }).then(() => true).catch(() => false);
  const wait = ms => new Promise(r => setTimeout(r, ms));

  // 1. Host opens lobby and creates room
  const host = await ctx.newPage(); watch(host, 'host');
  await host.goto(`${URL_BASE}?test&mute&transport=local&quality=low&seed=11`);
  await host.waitForSelector('#coopHost', { timeout: 15000 });
  await host.click('#coopHost');
  const roomCreated = await until(host, () => {
    const inp = document.getElementById('coopLink');
    return inp && inp.value.includes('#room=') && !document.getElementById('coopLobby').classList.contains('hidden');
  });
  const inviteUrl = await host.evaluate(() => document.getElementById('coopLink').value);
  ok(roomCreated && inviteUrl.includes('#room=') && inviteUrl.includes('seed=11'), `host creates co-op room & share link (${inviteUrl.split('#')[1] || ''})`);

  // 2. Two guests join via the shared invite link (3 / 4 players total)
  const g1 = await ctx.newPage(); watch(g1, 'g1');
  const g2 = await ctx.newPage(); watch(g2, 'g2');
  await g1.goto(inviteUrl);
  await until(g1, () => Object.keys(G.players).length >= 2);
  await g2.goto(inviteUrl);
  const joinedAll = await Promise.all([
    until(host, () => Object.keys(G.players).length === 3 && document.querySelectorAll('#coopRoster .coop-slot:not(.empty)').length === 3),
    until(g1, () => Object.keys(G.players).length === 3 && document.querySelectorAll('#coopRoster .coop-slot:not(.empty)').length === 3),
    until(g2, () => Object.keys(G.players).length === 3 && document.querySelectorAll('#coopRoster .coop-slot:not(.empty)').length === 3),
  ]);
  const rosterInfo = await Promise.all([
    host.evaluate(() => ({ n: Object.keys(G.players).length, seed: G.opts.seed, canStart: !document.getElementById('coopStart').disabled, id: G.coop.myId })),
    g1.evaluate(() => ({ n: Object.keys(G.players).length, seed: G.opts.seed, isClient: G.coop.isClient, id: G.coop.myId, slot: G.player.slot })),
    g2.evaluate(() => ({ n: Object.keys(G.players).length, seed: G.opts.seed, isClient: G.coop.isClient, id: G.coop.myId, slot: G.player.slot })),
  ]);
  const g1Id = rosterInfo[1].id, g1Slot = rosterInfo[1].slot;
  ok(joinedAll.every(Boolean) && rosterInfo[0].canStart && rosterInfo[1].seed === 11 && rosterInfo[2].seed === 11,
    `3 players joined lobby via shared link (host=${rosterInfo[0].n}, g1=${rosterInfo[1].n} slot=${g1Slot}, g2=${rosterInfo[2].n}, seed=${rosterInfo[1].seed})`);
  await host.bringToFront();
  await host.screenshot({ path: OUT + 'coop_01_lobby.png' });

  // 3. Host starts match -> all 3 enter play with co-op HUD & remote avatars
  await host.click('#coopStart');
  await host.evaluate(() => { G.noTanks = true; G.noBarrage = true; G.godAll = true; });
  const startedAll = await Promise.all([
    until(host, () => G.mode === 'play' && G.coop.started && G.coop.remoteSoldierUnits().length === 2),
    until(g1, () => G.mode === 'play' && G.coop.started && G.coop.remoteSoldierUnits().length === 2),
    until(g2, () => G.mode === 'play' && G.coop.started && G.coop.remoteSoldierUnits().length === 2),
  ]);
  const hudVis = await Promise.all([host, g1, g2].map(p => p.evaluate(() => ({
    mode: G.mode,
    hud: !document.getElementById('coopHud').classList.contains('hidden'),
    teamRows: document.getElementById('coopTeam').children.length,
    remotes: G.coop.remoteSoldierUnits().length,
  }))));
  ok(startedAll.every(Boolean) && hudVis.every(x => x.hud && x.teamRows === 3 && x.remotes === 2),
    'all 3 tabs start match with co-op HUD & 2 remote teammate avatars each');

  // 4. Position teammates in clear street view, test shooting + movement sync
  await host.evaluate((gid) => {
    for (const pl of Object.values(G.players)) {
      pl.x = (pl.slot - 1) * 3.0;
      pl.z = 205; pl.y = 0; pl.yaw = 0; pl.pitch = 0;
    }
    G.god = true;
    const g1p = G.players[gid];
    const u = __soa.makeUnit('enemy', g1p.x, 201, 'assault', -1, 0);
    u.test = 1; u.hp = 100;
    G.units.push(u);
    window._coopEnemyId = u.id;
  }, g1Id);
  await until(g1, () => Math.abs(G.player.z - 205) < 2 && Math.abs(G.player.x) < 1);
  await until(g2, () => Math.abs(G.player.z - 205) < 2);

  // First aim Guest 1 at the synced enemy and fire
  const enemyId = await host.evaluate(() => window._coopEnemyId);
  await until(g1, eid => G.units.some(u => u.id === eid && u.state === 'alive'), enemyId);
  await g1.bringToFront();
  await g1.evaluate((eid) => {
    const u = G.units.find(x => x.id === eid);
    if (u) __soa.aimAt(u.x, 1.25, u.z);
    G.testFire = true;
  }, enemyId);
  const shotHit = await until(host, eid => {
    const eu = G.units.find(u => u.id === eid);
    return !eu || eu.hp < 100;
  }, enemyId, 20000);
  await g1.evaluate(() => { G.testFire = false; });

  // Then strafe right with KeyD on Guest 1 and verify movement syncs to Host & Guest 2
  const g1StartX = await g1.evaluate(() => G.player.x);
  await g1.keyboard.down('KeyD');
  const movedHost = await until(host, ([sx, gid]) => {
    const g1p = G.players[gid];
    return g1p && Math.abs(g1p.x - sx) > 0.8;
  }, [g1StartX, g1Id], 20000);
  await g1.keyboard.up('KeyD');
  const movedG2 = await until(g2, ([sx, slot]) => {
    const g1r = G.coop.remoteSoldierUnits().find(u => u.slot === slot);
    return g1r && Math.abs(g1r.x - sx) > 0.6;
  }, [g1StartX, g1Slot], 15000);

  const syncCheck = await Promise.all([
    host.evaluate(([gid, eid]) => {
      const g1p = G.players[gid];
      const eu = G.units.find(u => u.id === eid);
      return { g1x: g1p?.x, eHp: eu ? eu.hp : 0 };
    }, [g1Id, enemyId]),
    g2.evaluate((slot) => {
      const g1r = G.coop.remoteSoldierUnits().find(u => u.slot === slot);
      return { g1rx: g1r?.x };
    }, g1Slot),
  ]);
  ok(shotHit && movedHost && movedG2 && syncCheck[0].eHp < 100 && Math.abs(syncCheck[1].g1rx - syncCheck[0].g1x) < 2.5,
    `client input moves avatar & shoots host enemy across tabs (host g1x=${syncCheck[0].g1x?.toFixed(2)}, g2 sees P${g1Slot + 1} at ${syncCheck[1].g1rx?.toFixed(2)}, enemyHp=${syncCheck[0].eHp})`);

  // Look from Host toward Guest 1 & Guest 2 and screenshot squad view
  await host.bringToFront();
  await host.evaluate(() => {
    G.player.x = -4; G.player.z = 213;
    __soa.aimAt(1, 1.3, 205);
  });
  await wait(450);
  await host.screenshot({ path: OUT + 'coop_02_squad_sync.png' });

  // 5. Building fire & collapse sync across host and guests
  const burnBid = await host.evaluate(() => {
    const b = G.world.buildings.find(x => !x.isKeep && !x.burning && !x.collapsed && Math.abs(x.x) < 35 && x.z > 50 && x.z < 120);
    window._burnB = b;
    return b.id;
  });
  await host.evaluate(async (id) => {
    const f = await import('./js/fire.js');
    f.ignite(G, G.world.buildings[id], 60, true);
  }, burnBid);
  const guestsBurn = await Promise.all([
    until(g1, id => G.world.buildings[id]?.burning === true, burnBid),
    until(g2, id => G.world.buildings[id]?.burning === true, burnBid),
  ]);
  await g1.bringToFront();
  await g1.evaluate((id) => {
    const b = G.world.buildings[id];
    [G.player.x, G.player.z] = G.world.pushOut(0, b.z + 18, 0.5);
    __soa.aimAt(b.x, 4, b.z);
  }, burnBid);
  await wait(350);
  await g1.screenshot({ path: OUT + 'coop_03_building_fire.png' });

  await host.evaluate(() => __soa.collapse(window._burnB));
  const guestsCollapse = await Promise.all([
    until(g1, id => G.world.buildings[id]?.collapsed === true, burnBid),
    until(g2, id => G.world.buildings[id]?.collapsed === true, burnBid),
  ]);
  const burnPcts = await Promise.all([host, g1, g2].map(p => p.evaluate(() => G.burnPct())));
  ok(guestsBurn.every(Boolean) && guestsCollapse.every(Boolean) && burnPcts[0] === burnPcts[1] && burnPcts[1] === burnPcts[2],
    `building fire & collapse sync across all 3 tabs (burnPct=${burnPcts.join('/')})`);

  // 6. Shared checkpoint capture (Foundry cp[3])
  await host.evaluate(() => {
    const c = G.world.cps[3];
    for (const u of G.units) if (u.team === 'enemy' && Math.hypot(u.x - c.x, u.z - c.z) < 40) G.combat.damageUnit(u, 999, 'player');
    G.army.spawnT.enemy = 999;
    for (const pl of Object.values(G.players)) { pl.x = c.x + (pl.slot - 1) * 1.5; pl.z = c.z + 2; pl.y = 0; }
    for (let i = 0; i < 120 && c.owner !== 'ally'; i++) __soa.step(0.1);
  });
  const cpSync = await Promise.all([
    until(host, () => G.world.cps[3].owner === 'ally'),
    until(g1, () => G.world.cps[3].owner === 'ally'),
    until(g2, () => G.world.cps[3].owner === 'ally'),
  ]);
  ok(cpSync.every(Boolean), 'shared checkpoint capture syncs across host and both guests');

  // 7. Mutual player revive (Host revives downed Guest 1, then Guest 1 revives downed Host)
  await host.evaluate((gid) => {
    const c = G.world.cps[3];
    for (const u of G.units) if (u.team === 'ally') { u.x = 0; u.z = 222; }
    const g1p = G.players[gid];
    G.player.x = c.x - 0.8; G.player.z = c.z + 2;
    g1p.x = c.x + 0.8; g1p.z = c.z + 2;
    G.godAll = false; G.combat.damagePlayer(999, c.x, c.z, g1p); G.godAll = true;
  }, g1Id);
  const g1Downed = await until(g1, () => G.player.downed === true && !document.getElementById('dead').classList.contains('hidden'));
  ok(g1Downed, 'guest 1 enters downed state and displays downed overlay');
  await host.bringToFront();
  await host.evaluate((gid) => {
    const g1p = G.players[gid];
    __soa.aimAt(g1p.x, 0.5, g1p.z);
  }, g1Id);
  await wait(300);
  await host.screenshot({ path: OUT + 'coop_04_revive.png' });

  // Host holds E to revive Guest 1 (needs 1.6s game time -> give generous wall timeout under 3-tab SwiftShader)
  await host.evaluate(() => { G.testUse = true; });
  const g1Revived = await Promise.all([
    until(host, gid => G.players[gid]?.alive === true && !G.players[gid]?.downed, g1Id, 45000),
    until(g1, () => G.player.alive === true && !G.player.downed && document.getElementById('dead').classList.contains('hidden'), null, 45000),
  ]);
  await host.evaluate(() => { G.testUse = false; });
  ok(g1Revived.every(Boolean), 'host holding E revives downed guest 1 across network');

  // Reverse: Host goes down, Guest 1 holds E to revive Host
  await host.evaluate((gid) => {
    const c = G.world.cps[3];
    for (const u of G.units) if (u.team === 'ally') { u.x = 0; u.z = 222; }
    const g1p = G.players[gid];
    G.player.x = c.x - 0.8; G.player.z = c.z + 2;
    g1p.x = c.x + 0.8; g1p.z = c.z + 2;
    G.god = false; G.godAll = false;
    G.combat.damagePlayer(999, c.x, c.z, G.player); G.godAll = true;
  }, g1Id);
  const hostDowned = await until(host, () => G.player.downed === true);
  await g1.bringToFront();
  await g1.evaluate(() => { G.testUse = true; });
  const hostRevived = await until(host, () => G.player.alive === true && !G.player.downed, null, 45000);
  await g1.evaluate(() => { G.testUse = false; G.god = true; });
  await host.evaluate(() => { G.god = true; });
  ok(hostDowned && hostRevived, 'guest 1 holding E revives downed host');

  // 8. Independent per-player jet airstrikes
  await host.evaluate(() => { for (const pl of Object.values(G.players)) pl.strikeCd = 0; });
  await until(g1, () => G.player.strikeCd <= 0);
  await g1.bringToFront();
  await g1.keyboard.press('4');
  const g1InJet = await Promise.all([
    until(g1, () => G.mode === 'jet' && G.player.hidden === true),
    until(host, gid => G.players[gid]?.mode === 'jet' && G.coop.remoteJetMeshes.has(gid), g1Id),
    until(g2, gid => G.players[gid]?.mode === 'jet' && G.coop.remoteJetMeshes.has(gid), g1Id),
  ]);
  const hostOnFootWhileG1Flies = await host.evaluate(() => G.mode === 'play' && G.player.strikeCd <= 0);
  ok(g1InJet.every(Boolean) && hostOnFootWhileG1Flies,
    'guest 1 enters own jet airstrike while host & guest 2 remain on foot and render remote jet');

  // Guest 1 drops bombs in jet -> host simulates & explodes (give ~5s game time for gravity drop from 80m)
  const ex0 = await host.evaluate(() => G.stats.explosions);
  await g1.evaluate(() => { G.testFire = true; });
  await until(host, gid => (G.players[gid]?.jet?.bombs || 0) > 0, g1Id, 20000);
  const bombExploded = await until(host, n => G.stats.explosions > n, ex0, 60000);
  await g1.evaluate(() => { G.testFire = false; });
  ok(bombExploded, 'guest 1 jet drops bombs that explode on host');

  // Host enters their own jet simultaneously!
  await host.bringToFront();
  await host.keyboard.press('4');
  const hostInJet = await until(host, () => G.mode === 'jet' && G.player.hidden === true);
  await g1.bringToFront();
  await wait(450);
  await g1.screenshot({ path: OUT + 'coop_05_jet_coop.png' });
  const g1SeesHostJet = await until(g1, () => G.coop.remoteJetMeshes.has('host'));
  ok(hostInJet && g1SeesHostJet, 'host calls independent jet simultaneously and guest 1 renders host jet');

  // ---- v2 sync: tanks, barrages, squad XP, medkits
  await host.bringToFront(); await host.keyboard.press('4'); // host back on foot
  await g1.bringToFront(); await g1.keyboard.press('4');
  await until(host, gid => G.mode === 'play' && G.players[gid]?.mode === 'play', g1Id, 30000);
  await g1.evaluate(() => { G.testFire = false; });
  await host.evaluate((gid) => {
    for (const pl of Object.values(G.players)) { pl.x = (pl.slot - 1) * 3; pl.z = 112; pl.y = 0; pl.yaw = 0; pl.pitch = 0; }
    for (const u of G.units) if (Math.abs(u.x) < 12 && u.z > 70 && u.z < 112) { u.x += u.x < 0 ? -14 : 14; } // clear the avenue for the photo
    window._tank = __soa.spawnTank(0, 88); window._tank.fireT = 99; // parked 25 m ahead of the squad, holding fire for the photo
  }, g1Id);
  const tankId = await host.evaluate(() => window._tank.id);
  const tankSync = await Promise.all([g1, g2].map(p => until(p, id => { const t = G.tanks.list.find(o => o.id === id); return t && t.alive && Math.hypot(t.x - 0, t.z - 88) < 4; }, tankId, 30000)));
  await g1.bringToFront();
  await g1.evaluate(() => { __soa.aimAt(0, 1.5, 88); });
  await wait(600);
  await g1.screenshot({ path: OUT + 'coop_06_tank_sync.png' });
  // host destroys it with a grenade-sized blast -> clients see the wreck
  await host.evaluate(() => { G.tanks.damage(window._tank, 5000, 'player'); });
  const tankDead = await Promise.all([g1, g2].map(p => until(p, id => G.tanks.list.find(o => o.id === id)?.alive === false, tankId, 20000)));
  ok(tankSync.every(Boolean) && tankDead.every(Boolean), 'enemy tank spawn, position and destruction sync from host to both guests');

  // barrage on guest 1: g1 sees "on YOUR position" + red rings, g2 sees it labelled with g1's name
  const xp0 = await Promise.all([host, g1, g2].map(p => p.evaluate(() => G.prog.matchXp)));
  await host.evaluate((gid) => { G.godAll = true; window._bar = __soa.barrage(G.players[gid], 5); }, g1Id);
  const barSync = await Promise.all([
    until(g1, () => (G.combat.barrages || []).some(b => b.label === 'you' && b.visual) && G.combat.mortars.some(m => m.visual && m.ring)),
    until(g2, () => (G.combat.barrages || []).some(b => b.label !== 'you' && b.visual)),
  ]);
  await g1.evaluate(() => { G.player.yaw = Math.PI; G.player.pitch = -0.16; }); // look back down the avenue, away from the burning wreck
  const bannerG1 = await until(g1, () => !document.getElementById('barrage').classList.contains('hidden'), null, 8000);
  await wait(300);
  await g1.screenshot({ path: OUT + 'coop_07_barrage_on_guest.png' });
  const hits0 = await host.evaluate(() => G.stats.barrageHits || 0);
  const ht0 = await host.evaluate(() => G.t); await wait(3000); const ht1 = await host.evaluate(() => G.t);
  console.log(`  host game time while a guest tab is focused: +${(ht1 - ht0).toFixed(2)}s over 3s wall (fps ${await host.evaluate(() => G.fps)})`);
  // fast-forward the host's game time (3 SwiftShader tabs render slowly), then check every shell landed
  await host.evaluate(() => { for (let k = 0; k < 80 && (G.combat.barrages || []).some(b => b.left > 0); k++) __soa.step(0.1); });
  const barLanded = await until(host, n => (G.stats.barrageHits || 0) >= n + 5, hits0, 20000);
  const clientRingsGone = await until(g2, () => !G.combat.mortars.some(m => m.visual), null, 20000);
  const barDbg = await Promise.all([host, g1, g2].map(p => p.evaluate(() => `${G.mode}/${(G.combat.barrages || []).map(b => b.label).join(',')}`)));
  ok(barSync.every(Boolean) && barLanded && bannerG1 && clientRingsGone, `artillery barrage on a guest: warning rings + label sync to guests, shells land on host (sync=${barSync} landed=${barLanded} banner=${bannerG1} ringsCleared=${clientRingsGone} ${barDbg.join(' ')})`);

  // squad XP: host award reaches every guest's profile and the squad level shows in the co-op pill
  await host.evaluate(() => G.prog.add(50, 'test'));
  const xpSync = await Promise.all([g1, g2].map((p, i) => until(p, want => G.prog.matchXp >= want, xp0[i + 1] + 50, 20000)));
  const pills = await Promise.all([host, g1, g2].map(p => p.evaluate(() => document.getElementById('coopPill').textContent)));
  ok(xpSync.every(Boolean) && pills.every(t => /SQUAD LV \d+/.test(t)), `squad XP & level sync (pills: ${pills.join(' | ')})`);

  // medkit pickup on host hides it for guests
  const mk = await host.evaluate(() => { const i = G.world.medkits.findIndex(k => k.alive && !k.temp); G.world.takeMedkit(G.world.medkits[i]); return i; });
  const medSync = await Promise.all([g1, g2].map(p => until(p, i => G.world.medkits.filter(k => !k.temp)[i]?.alive === false, mk, 15000)));
  ok(medSync.every(Boolean), 'medkit pickups sync to guests');

  // campaign state: keep shield + checkpoint owners identical everywhere
  // district campaign state (district, hold timer, keep stage) rides in the v2 snapshot
  await host.evaluate(() => { G.campaign.enabled = true; G.campaign.district = 1; G.campaign.secured[0] = true; G.campaign.secureT = 0; });
  await until(g1, () => G.campaign.enabled && G.campaign.district === 1, null, 15000); await until(g2, () => G.campaign.enabled && G.campaign.district === 1, null, 15000);
  const camp = await Promise.all([host, g1, g2].map(p => p.evaluate(() => G.world.cps.map(c => c.owner[0]).join('') + '|' + G.keepShield + '|D' + (G.campaign.district + 1) + ' locked:' + G.world.cps.filter(c => G.campaign.locked(c.id)).map(c => c.letter).join(''))));
  ok(camp[0] === camp[1] && camp[1] === camp[2], `district/campaign progress identical on all tabs (${camp[0]})`);

  // 9. PeerJS default transport sanity check (no ?transport=local)
  await g2.close(); // keep at most 3 tabs open
  const peerPage = await ctx.newPage(); watch(peerPage, 'peerjs');
  await peerPage.goto(`${URL_BASE}?test&quality=low`);
  await peerPage.waitForSelector('#coopHost', { timeout: 15000 });
  const hasPeerLib = await peerPage.evaluate(() => typeof window.Peer === 'function');
  await peerPage.click('#coopHost');
  const peerCreated = await until(peerPage, () => document.getElementById('coopLink').value.includes('#room='));
  const peerInfo = await peerPage.evaluate(() => ({
    link: document.getElementById('coopLink').value,
    status: document.getElementById('coopStatus').textContent,
  }));
  ok(hasPeerLib && peerCreated, `PeerJS transport initializes and creates #room link (${peerInfo.status})`);
  await peerPage.close();

  console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'PASS zero console errors / failed requests across all tabs');
  if (errs.length) fail++;
  console.log(fail ? `\n${fail} FAILED` : '\nALL CO-OP CHECKS PASSED');
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
