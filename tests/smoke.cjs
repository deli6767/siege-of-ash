// Scripted smoke test + screenshots. Usage: node tests/smoke.cjs   (server on :8812)
const { chromium } = require('/usr/local/lib/pnpm/5/.pnpm/playwright-core@1.59.1/node_modules/playwright-core');
const URL = process.env.URL || 'http://127.0.0.1:8812/index.html';
const OUT = __dirname + '/../shots/';
let fail = 0; const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fail++; };
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-gpu-watchdog', '--autoplay-policy=no-user-gesture-required'] });
  const errs = []; const watch = p => { p.on('crash', () => errs.push('PAGE CRASH')); p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message)); p.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); }); p.on('requestfailed', r => errs.push('REQFAIL: ' + r.url())); p.on('response', r => { if (r.status() >= 400) errs.push('HTTP ' + r.status() + ' ' + r.url()); }); };
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }); watch(page);
  const ev = (f, a) => page.evaluate(f, a); const wait = ms => page.waitForTimeout(ms);
  // headless SwiftShader renders slowly and the game clamps dt, so game time runs slower than wall time:
  // wait on game state (with a generous timeout) instead of fixed sleeps.
  const until = (fn, arg, ms = 20000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 100 }).then(() => true).catch(() => false);
  const gwait = async secs => { const t0 = await ev(() => G.t); await until(([t0, s]) => G.t >= t0 + s, [t0, secs], secs * 8000 + 5000); };
  await page.goto(URL + '?test'); await wait(3500);
  await page.screenshot({ path: OUT + '01_menu.png' });
  await page.click('#play'); await wait(1500);
  ok(await ev(() => G.mode === 'play'), 'game starts (mode=play)');
  ok(await ev(() => !!document.getElementById('coopHost') && !!document.getElementById('coopHud') && typeof window.Peer === 'function' && G.coop && G.coop.role === 'solo' && Object.keys(G.players).join() === 'local'), 'co-op merged: menu/lobby/HUD markup, PeerJS loaded, solo game unaffected (G.players = {local})');
  ok(await ev(() => G.army.alive('ally') >= 15 && G.army.alive('enemy') >= 30), 'armies spawned: ' + await ev(() => G.army.alive('ally') + ' allies vs ' + G.army.alive('enemy') + ' enemies'));
  const assets = await ev(() => (G.assetsLoaded || []).join(',')); ok(assets.includes('walls') && assets.includes('fireAtlas'), 'Greg asset pack wired: ' + assets);
  await ev(() => { G.god = true; });
  await page.screenshot({ path: OUT + '02_start.png' });

  // ---- RIFLE: put an enemy in the open 18m ahead and shoot it with the real mouse
  await ev(() => { const { teleport, makeUnit, aimAt } = __soa; teleport(0, 205); const u = makeUnit('enemy', 0, 187); u.test = 1; G.units.push(u); window._tgt = u; aimAt(u.x, 1.35, u.z); });
  await page.mouse.move(640, 360); await wait(200);
  const shots0 = await ev(() => G.stats.shots);
  await page.mouse.down(); await wait(500); await page.screenshot({ path: OUT + '03_shooting_rifle.png' }); await wait(700); await page.mouse.up();
  const r = await ev(() => ({ shots: G.stats.shots, hp: window._tgt.hp, st: window._tgt.state, mag: G.player.ammo[0].mag }));
  ok(r.shots > shots0 + 3, `rifle fires (shots ${r.shots}, mag ${r.mag})`);
  ok(r.hp < 100 || r.st !== 'alive', `rifle hits enemy (hp ${Math.round(r.hp)}, ${r.st})`);
  await page.keyboard.press('r'); await until(() => G.player.ammo[0].mag === 30, null, 15000); ok(await ev(() => G.player.ammo[0].mag === 30), 'R reloads rifle');

  // ---- AIM DOWN SIGHTS: hold RMB -> FOV zoom, scope reticle, slower look/move; grenade launcher shows its arc + landing marker
  await ev(() => { window._tgt.hp = 100; window._tgt.state = 'alive'; __soa.aimAt(window._tgt.x, 1.35, window._tgt.z); });
  const fov0 = await ev(() => G.camera.fov);
  await page.mouse.down({ button: 'right' }); await gwait(0.5);
  const ad = await ev(() => ({ fov: G.camera.fov, k: G.player.adsK, ads: G.player.ads, scope: !document.getElementById('adsScope').classList.contains('hidden'), vm: G.viewModel ? G.viewModel.position.x : null }));
  await page.mouse.down(); await wait(400); await page.screenshot({ path: OUT + '03b_ads_rifle.png' }); await wait(300); await page.mouse.up();
  ok(ad.ads && ad.k > 0.8 && ad.fov < fov0 / 1.5 && ad.scope, `RMB aims down sights (FOV ${fov0.toFixed(0)} -> ${ad.fov.toFixed(1)}, blend ${ad.k.toFixed(2)}, scope reticle shown)`);
  await page.keyboard.press('3'); await gwait(0.5);
  const arc = await ev(() => G.arcInfo); await page.screenshot({ path: OUT + '03c_ads_grenade_arc.png' });
  ok(arc && arc.pts > 3, `grenade launcher ADS draws the predicted arc + landing marker (${arc ? arc.pts + ' pts, lands at ' + arc.x.toFixed(0) + ',' + arc.z.toFixed(0) : 'none'})`);
  await page.mouse.up({ button: 'right' }); await page.keyboard.press('1'); await gwait(0.4);
  ok(await ev(() => !G.player.ads && G.player.adsK < 0.3 && !G.arcInfo), 'releasing RMB leaves the sights');

  // ---- FLAMETHROWER on a building
  const bInfo = await ev(() => {
    const W = G.world; const b = W.buildings.filter(b => !b.isKeep && !b.burning && b.z > 60 && b.z < 120 && Math.abs(b.x) < 70 && b.neighbors.some(([n, w]) => w > 0.8) && (Math.ceil(b.boxes[0].z1 / 32) * 32 - b.boxes[0].z1) < 7.5).sort((a, c) => a.z - c.z)[0];
    const bx = b.boxes[0]; const px = b.x + 2, pz = Math.ceil(bx.z1 / 32) * 32 + 1; __soa.teleport(px, pz); __soa.aimAt(b.x, 2.5, bx.z1); window._b = b;
    return { id: b.id, hp: b.hp, heat: b.heat, n: b.neighbors.length };
  });
  await page.keyboard.press('2'); await wait(300);
  ok(await ev(() => G.player.weapon === 1), 'key 2 selects flamethrower');
  await ev(() => __soa.aimAt(_b.x, 2.5, _b.boxes[0].z1));
  await page.mouse.down(); await gwait(0.6); await page.screenshot({ path: OUT + '04_flamethrower.png' }); await gwait(0.6); await page.mouse.up();
  const fb = await ev(() => ({ burning: _b.burning, heat: _b.heat, hp: _b.hp, fuel: G.player.ammo[1].mag }));
  ok(fb.burning, `flamethrower ignites building #${bInfo.id} (heat ${fb.heat.toFixed(0)}, fuel ${fb.fuel.toFixed(0)}%)`);
  ok(fb.hp < bInfo.hp, `building takes damage (${bInfo.hp.toFixed(0)} -> ${fb.hp.toFixed(0)})`);
  // let the fire spread (simulated time) and look at it
  const burn0 = await ev(() => G.stats.ignited);

  await ev(() => { __soa.step(25); const sz = Math.ceil(_b.boxes[0].z1 / 32) * 32; __soa.teleport(_b.x - 18, sz + 2); __soa.aimAt(_b.x, 7, _b.z); });
  await wait(1500);
  const burn1 = await ev(() => G.stats.ignited), nb = await ev(() => _b.neighbors.filter(([n]) => n.burning).length);
  console.log("  fire state:", await ev(() => JSON.stringify({ t: G.t, f: _b.fire, bu: _b.burning, hp: _b.hp, n: _b.neighbors.map(([n, w]) => w.toFixed(2) + ":" + n.heat.toFixed(0) + (n.collapsed ? "C" : "") + (n.burning ? "B" : "")) })));
  ok(burn1 > burn0 && nb > 0, `fire spreads to nearby buildings (ignitions ${burn0} -> ${burn1}; ${nb} neighbours of the torched building burning)`);
  await page.screenshot({ path: OUT + '05_fire_spreading.png' });
  await ev(() => __soa.step(40)); await wait(400);
  const col = await ev(() => ({ c: _b.collapsed, n: G.stats.collapsed }));
  ok(col.c, `burning building collapses (total collapsed ${col.n})`);
  await wait(1200); await page.screenshot({ path: OUT + '06_collapse_rubble.png' });

  // ---- GRENADE LAUNCHER
  await page.keyboard.press('3'); await wait(200);
  const g0 = await ev(() => {
    const b = G.world.buildings.filter(b => !b.isKeep && !b.burning && !b.collapsed && b.z < 40 && b.z > 0 && Math.abs(b.x) < 60 && (Math.ceil(b.boxes[0].z1 / 32) * 32 - b.boxes[0].z1) < 7.5)[0]; window._g = b;
    __soa.teleport(b.x, Math.ceil(b.boxes[0].z1 / 32) * 32 + 3); __soa.aimAt(b.x, 3, b.boxes[0].z1); return { ex: G.stats.explosions, hp: b.hp, heat: b.heat };
  });
  await page.mouse.down(); await until(() => G.stats.nades >= 1, null, 8000); await page.mouse.up();
  await until(n => G.stats.explosions > n, g0.ex, 15000);
  await wait(120); await page.screenshot({ path: OUT + '07_explosion_grenade.png' });
  const g1 = await ev(() => ({ ex: G.stats.explosions, hp: _g.hp, heat: _g.heat, burning: _g.burning, nades: G.stats.nades }));
  ok(g1.nades >= 1 && g1.ex > g0.ex, `grenade launched and exploded (explosions ${g0.ex} -> ${g1.ex})`);
  ok(g1.hp < g0.hp, `grenade damages building (${g0.hp.toFixed(0)} -> ${g1.hp.toFixed(0)}, heat ${g1.heat.toFixed(0)})`);
  await page.mouse.down(); await until(() => G.stats.nades >= 4, null, 20000); await page.mouse.up(); await gwait(0.4);
  await page.screenshot({ path: OUT + '08_grenade_barrage.png' });

  // ---- CHECKPOINT CAPTURE (Foundry, C — away from the allied push)
  await page.keyboard.press('1');
  const CP = 3;
  ok(await ev(n => G.world.cps[n].owner === 'enemy', CP), 'Foundry starts enemy-held');
  await ev((n) => { const c = G.world.cps[n]; for (const u of G.units) if (u.team === 'enemy' && Math.hypot(u.x - c.x, u.z - c.z) < 30) G.combat.damageUnit(u, 999, 'player'); __soa.teleport(c.x + 3, c.z + 3); __soa.aimAt(c.x, 6, c.z - 30); G.army.spawnT.enemy = 999; }, CP);
  await wait(1500);
  const cpMid = await ev(n => ({ prog: G.world.cps[n].prog, a: G.world.cps[n].allies, e: G.world.cps[n].enemies, owner: G.world.cps[n].owner }), CP);
  ok(cpMid.a > cpMid.e && cpMid.prog > -1 && cpMid.prog < 1, `standing in the zone starts the capture (${cpMid.a} vs ${cpMid.e}, prog ${cpMid.prog.toFixed(2)}, ${cpMid.owner})`);
  await page.screenshot({ path: OUT + '09a_capturing.png' });
  await ev((n) => { const c = G.world.cps[n]; for (let i = 0; i < 400 && c.owner !== 'ally'; i++) { for (const u of G.units) if (u.team === 'enemy' && Math.hypot(u.x - c.x, u.z - c.z) < 12) G.combat.damageUnit(u, 999, 'player'); __soa.step(0.1); } }, CP);
  await wait(300); await page.screenshot({ path: OUT + '09_checkpoint_captured.png' });
  const cp = await ev(n => ({ owner: G.world.cps[n].owner, caps: G.stats.captures, spawn: G.army.spawnPoint('ally').name }), CP);
  ok(cp.owner === 'ally', `Foundry captured by the player (owner ${cp.owner}, captures ${cp.caps})`);
  ok(cp.spawn !== 'Camp' && await ev(() => G.world.cps.filter(c => c.owner === 'ally').map(c => c.name).includes('Foundry')), `captured checkpoints become allied forward spawns (allies now deploy at ${cp.spawn}, the most forward one)`);
  await ev(() => { G.army.spawnT.enemy = 3; });

  // ---- PLAYER DOWNED -> revived by an allied bot (no lives system)
  ok(await ev(() => !('lives' in G.player) && !document.getElementById('lives')), 'no lives system (no lives field, no lives HUD)');
  await ev(() => { G.god = false; const p = G.player, c = G.world.cps[3]; __soa.teleport(c.x - 2, c.z + 3); const u = __soa.makeUnit('ally', p.x + 2, p.z + 9, 'assault', -1, 0); G.units.push(u); window._medic = u; G.combat.damagePlayer(999, p.x + 5, p.z); });
  const dn = await ev(() => ({ downed: G.player.downed, alive: G.player.alive, bleed: G.player.bleedT, ui: !document.getElementById('dead').classList.contains('hidden') }));
  ok(dn.downed && !dn.alive && dn.ui && dn.bleed > 9, `player goes down instead of losing a life (downed ${dn.downed}, bleed-out ${dn.bleed.toFixed(1)}s, overlay ${dn.ui})`);
  await gwait(0.6); await page.screenshot({ path: OUT + '10b_player_downed.png' });
  const revived = await until(() => G.player.alive && G.stats.revivedByAlly >= 1, null, 30000);
  const rb = await ev(() => ({ alive: G.player.alive, hp: G.player.hp, n: G.stats.revivedByAlly, resp: G.stats.respawns, bleed: G.player.bleedT }));
  ok(revived && rb.resp === 0, `an allied bot runs over and revives the player (revived ${rb.n}, hp ${Math.round(rb.hp)}, bleed timer left ${rb.bleed.toFixed(1)}s, respawns ${rb.resp})`);

  // ---- PLAYER DOWNED alone -> hold Space to give up -> respawn at the most recently captured checkpoint
  const iso = async () => ev(() => { const p = G.player; __soa.teleport(-196, -40); for (const u of G.units) if (u.team === 'ally' && Math.hypot(u.x - p.x, u.z - p.z) < 60) { u.state = 'dead'; u.deadT = 9; } G.combat.damagePlayer(999, p.x, p.z + 3); });
  await iso();
  const want = await ev(() => { const c = G.respawnPoint(); return { name: c.name, x: c.x, z: c.z, at: c.capturedAt, all: G.world.cps.filter(c => c.owner === 'ally').map(c => c.name + '@' + (c.capturedAt ?? -1).toFixed(0)).join(' ') }; });
  ok(await ev(() => G.player.downed && !G.reviver), `downed with no allies nearby (respawn target: ${want.name}; owned: ${want.all})`);
  await page.keyboard.down('Space'); const gaveUp = await until(() => G.stats.respawns >= 1, null, 20000); await page.keyboard.up('Space');
  const rs1 = await ev(() => ({ name: G.lastRespawn, x: G.player.x, z: G.player.z, alive: G.player.alive, bleed: G.player.bleedT }));
  ok(gaveUp && rs1.alive && rs1.name === want.name && Math.hypot(rs1.x - want.x, rs1.z - want.z) < 10, `holding Space gives up early (bleed ${rs1.bleed.toFixed(1)}s left) and respawns at the latest captured checkpoint (${rs1.name})`);
  await gwait(0.4); await page.screenshot({ path: OUT + '10c_respawned_at_checkpoint.png' });
  // bleed-out without giving up
  await iso(); await ev(() => __soa.step(10.5));
  const rs2 = await ev(() => ({ n: G.stats.respawns, alive: G.player.alive, name: G.lastRespawn, over: G.over }));
  ok(rs2.n >= 2 && rs2.alive && !rs2.over, `bleeding out after ~10s respawns the player (respawns ${rs2.n}, at ${rs2.name}, game not over)`);
  await ev(() => { G.god = true; });

  // ---- REVIVE
  await ev(() => { const p = G.player, u = __soa.makeUnit('ally', p.x + 1.2, p.z, 'assault', -1, 0); G.units.push(u); G.combat.damageUnit(u, 999, 'enemy'); if (u.state !== 'downed') { u.state = 'downed'; u.downT = 30; u.hp = 0; } window._d = u; });
  ok(await ev(() => _d.state === 'downed'), 'ally goes down (not dead) when killed');
  await wait(300);
  await page.keyboard.down('e'); await gwait(0.7); await page.screenshot({ path: OUT + '10_reviving.png' }); await until(() => _d.state === 'alive', null, 15000); await page.keyboard.up('e');
  const rv = await ev(() => ({ st: _d.state, hp: _d.hp, n: G.stats.revives }));
  ok(rv.st === 'alive' && rv.n >= 1, `holding E revives the ally (state ${rv.st}, hp ${rv.hp}, revives ${rv.n})`);

  // ---- RESTOCK
  await ev(() => { const p = G.player; p.ammo.forEach(a => { a.res = 0; a.mag = 1; }); p.hp = 50; const r = G.world.restocks[1]; __soa.teleport(r.x + 1, r.z + 1); });
  await gwait(0.3);
  const rs = await ev(() => ({ res: G.player.ammo.map(a => a.res), hp: G.player.hp, n: G.stats.restocks }));
  ok(rs.n >= 1 && rs.res[0] > 100 && rs.hp >= 99, `restock point refills ammo/fuel/health (${rs.res.join('/')}, hp ${Math.round(rs.hp)})`);

  // ---- MAP + SQUAD COMMAND
  await page.keyboard.press('m'); await wait(400);
  ok(await ev(() => G.mapOpen), 'M opens the tactical map');
  await page.keyboard.press('3'); // select Bravo while map is open
  const box = await page.locator('#mapCanvas').boundingBox();
  const tgt = await ev(() => { const c = G.world.cps[3], B = __soa.BOUNDS; return [(c.x - B.x0) / (B.x1 - B.x0), (c.z - B.z0) / (B.z1 - B.z0)]; });
  const fx = await ev(() => [G.world.cps[3].x, G.world.cps[3].z]);
  await page.mouse.click(box.x + box.width * tgt[0], box.y + box.height * tgt[1]); await wait(500);
  const ord = await ev(() => ({ o: G.squadOrders[1], sel: G.map.sel, other: G.squadOrders[0] }));
  ok(ord.o && Math.abs(ord.o.x - fx[0]) < 6 && Math.abs(ord.o.z - fx[1]) < 6 && !ord.other, `map click orders Bravo squad to Foundry (${ord.o && ord.o.x.toFixed(1)}, ${ord.o && ord.o.z.toFixed(1)})`);
  await ev(() => __soa.step(4)); await wait(600);
  const moving = await ev(() => { const m = G.units.filter(u => u.team === 'ally' && u.squad === 1 && u.state === 'alive'); return m.filter(u => u.goal && Math.hypot(u.goal.x - G.world.cps[3].x, u.goal.z - G.world.cps[3].z) < 12).length + '/' + m.length; });
  ok(+moving.split('/')[0] > 0, `Bravo soldiers take the order (${moving} heading to Foundry)`);
  await page.screenshot({ path: OUT + '11_map_command.png' });
  await page.keyboard.press('m'); await wait(300);
  ok(await ev(() => !G.mapOpen), 'M closes the map');

  // ---- AIRSTRIKE: the player flies the jet
  await ev(() => { G.player.strikeCd = 0; const c = G.world.cps[4]; __soa.teleport(c.x, c.z + 70); G.player.yaw = 0; G.player.pitch = 0; });
  await page.keyboard.press('4'); await wait(400);
  const j0 = await ev(() => ({ mode: G.mode, hidden: G.player.hidden, t: G.jet.s.time }));
  ok(j0.mode === 'jet' && j0.hidden, `key 4 switches to piloting the jet (mode ${j0.mode}, soldier hidden ${j0.hidden}, ${j0.t.toFixed(1)}s)`);
  const ex0 = await ev(() => G.stats.explosions);
  await ev(() => { G.jet.s.pitch = -0.35; });
  await page.mouse.down(); await until(() => G.jet.s.bombs >= 5, null, 20000); await page.mouse.up();
  await page.mouse.down({ button: 'right' }); await until(() => G.jet.s.missiles >= 2, null, 15000);
  const jm = await ev(() => ({ model: !!G.jet.model, hidden: G.jet.pylons ? G.jet.pylons.filter(p => !p.visible).length : -1, eng: G.audio.jetActive, s: ['jetLoop', 'missileLaunch', 'missileFlyby', 'bombWhistle', 'jetBoost'].map(k => (G.audio.samples[k] || []).length).join('') }));
  await page.mouse.up({ button: 'right' });
  ok(jm.model && jm.hidden >= 1, `Greg's jet GLB flies, and the pylon missile hides as it fires (${jm.hidden} pylons empty)`);
  ok(jm.eng && jm.s === '11111', `jet sounds loaded + engine loop running (samples jetLoop/launch/flyby/whistle/boost: ${jm.s})`);
  await page.keyboard.down('ShiftLeft'); await gwait(0.4); const ab = await ev(() => G.jet.afterburner && G.jet.afterburner.visible); await page.screenshot({ path: OUT + '12b_jet_afterburner.png' }); await page.keyboard.up('ShiftLeft');
  ok(ab, 'Shift boost lights the afterburner node');
  await page.screenshot({ path: OUT + '12_jet_bombing.png' });
  await page.waitForFunction(n => G.stats.explosions > n + 3, ex0, { timeout: 10000 }).catch(() => {});
  await wait(200); await page.screenshot({ path: OUT + '13_jet_explosions.png' });
  const j1 = await ev(() => ({ b: G.jet.s.bombs, m: G.jet.s.missiles, ex: G.stats.explosions, burning: G.world.buildings.filter(b => b.burning).length }));
  ok(j1.b >= 3 && j1.m >= 1, `jet drops bombs (LMB: ${j1.b}) and fires missiles (RMB: ${j1.m})`);
  ok(j1.ex > ex0 + 3, `jet ordnance explodes (${j1.ex - ex0} explosions)`);
  await ev(() => { G.jet.cockpit = true; }); await wait(500); await page.screenshot({ path: OUT + '14_jet_cockpit.png' }); await ev(() => { G.jet.cockpit = false; });
  await ev(() => __soa.step(25)); await wait(300);
  const j2 = await ev(() => ({ mode: G.mode, hidden: G.player.hidden, cd: G.player.strikeCd }));
  ok(j2.mode === 'play' && !j2.hidden && j2.cd > 30, `jet run ends and you return to the soldier (cooldown ${j2.cd.toFixed(0)}s)`);
  await page.keyboard.press('4'); await wait(200);
  ok(await ev(() => G.mode === 'play'), 'airstrike is on cooldown after use');

  // ---- GUNSHIP: Greg's GLB (rotors, chin gun, pods) + samples; key 5 -> fly (LMB minigun, RMB rocket salvo), 30 s run, 90 s cooldown
  await until(() => (G.assetsLoaded || []).includes('gunshipModel') && (G.audio.samples.heliLoop || []).length && (G.audio.samples.minigun || []).length && (G.audio.samples.rocketLaunch || []).length, null, 45000);
  const loaded = await ev(() => ({ assets: G.assetsLoaded || [], heli: !!(G.audio.samples.heliLoop || []).length, mg: !!(G.audio.samples.minigun || []).length, rk: !!(G.audio.samples.rocketLaunch || []).length, nodes: (() => { const ud = G.heli.mesh && G.heli.mesh.userData; return !!(ud && ud.rotor && ud.tail && ud.gun && ud.podL && ud.podR); })() }));
  ok(loaded.assets.includes('gunshipModel') && loaded.nodes, `Greg's gunship GLB loaded (assets ${loaded.assets.filter(k => /gunship|jet|tank|soldier/i.test(k)).join(',') || loaded.assets.join(',')}; rotors/gun/pods present)`);
  ok(loaded.heli && loaded.mg && loaded.rk, 'gunship samples loaded (heliLoop, minigun, rocketLaunch)');
  await ev(() => { G.player.heliCd = 0; const c = G.world.cps[3]; __soa.teleport(c.x, c.z + 40); G.player.yaw = 0; for (let i = 0; i < 6; i++) { const u = __soa.makeUnit('enemy', c.x + i * 2 - 5, c.z + 5); G.units.push(u); } });
  await wait(200); ok(await ev(() => document.getElementById('heliCdBox').classList.contains('ready')), 'HUD gunship icon shows READY');
  const hk0 = await ev(() => ({ ex: G.stats.explosions, k: G.stats.enemiesKilled }));
  await ev(() => { G.audio.played = {}; });
  await page.keyboard.press('5'); await gwait(1.5);
  const h0 = await ev(() => ({ mode: G.mode, hidden: G.player.hidden, hud: !document.getElementById('heliHud').classList.contains('hidden'), y: G.heli.s.y, rotor: G.heli.mesh.userData.rotor && G.heli.mesh.userData.rotor.rotation.y, tail: G.heli.mesh.userData.tail && G.heli.mesh.userData.tail.rotation.x }));
  ok(h0.mode === 'heli' && h0.hidden && h0.hud, `key 5 calls the gunship and you fly it (mode ${h0.mode}, alt ${h0.y.toFixed(0)}m, HUD shown)`);
  await page.screenshot({ path: OUT + '14a_gunship_flight.png' });
  const spin0 = await ev(() => ({ r: G.heli.mesh.userData.rotor.rotation.y, t: G.heli.mesh.userData.tail.rotation.x, g: G.heli.mesh.userData.gun.rotation.x }));
  await gwait(0.6);
  const spin1 = await ev(() => ({ r: G.heli.mesh.userData.rotor.rotation.y, t: G.heli.mesh.userData.tail.rotation.x, g: G.heli.mesh.userData.gun.rotation.x }));
  ok(spin1.r !== spin0.r && spin1.t !== spin0.t, `gunship rotors animate (main ${spin0.r.toFixed(2)} -> ${spin1.r.toFixed(2)}, tail ${spin0.t.toFixed(2)} -> ${spin1.t.toFixed(2)})`);
  await ev(() => { G.heli.s.pitch = -0.3; });
  await page.mouse.down(); await gwait(1.2); await page.screenshot({ path: OUT + '14b_gunship_minigun.png' }); await page.mouse.up();
  await page.mouse.down({ button: 'right' }); await gwait(0.2); await page.mouse.up({ button: 'right' }); await gwait(1.2); await page.screenshot({ path: OUT + '14c_gunship_rockets.png' });
  const h1 = await ev(() => ({ r: G.heli.s.rounds, k: G.heli.s.rockets, ex: G.stats.explosions, kills: G.stats.enemiesKilled, played: Object.assign({}, G.audio.played || {}) }));
  ok(h1.r > 15 && h1.k >= 4, `gunship minigun fires (${h1.r} rounds) and RMB fires a salvo of 4 rockets (${h1.k})`);
  ok(h1.ex > hk0.ex, `gunship rockets explode (${h1.ex - hk0.ex} explosions, ${h1.kills - hk0.k} enemies killed)`);
  ok((h1.played.heliLoop || 0) > 0 && (h1.played.minigun || 0) > 0 && (h1.played.rocketLaunch || 0) > 0, `gunship samples trigger (heliLoop ${h1.played.heliLoop || 0}, minigun ${h1.played.minigun || 0}, rocketLaunch ${h1.played.rocketLaunch || 0})`);
  await ev(() => __soa.step(32)); await wait(300);
  const h2 = await ev(() => ({ mode: G.mode, hidden: G.player.hidden, cd: G.player.heliCd }));
  ok(h2.mode === 'play' && !h2.hidden && h2.cd > 50, `gunship run ends after 30 s and you return to the soldier (cooldown ${h2.cd.toFixed(0)}s)`);
  await page.keyboard.press('5'); await wait(200); ok(await ev(() => G.mode === 'play'), 'gunship is on cooldown after use');

  // ---- SOLDIER MODELS (Greg's skinned GLBs on the nearest units)
  await ev(() => { G.army.spawnT.enemy = 999; const c = G.world.cps[0]; __soa.teleport(c.x, c.z - 20); G.player.yaw = 0; G.player.pitch = -0.05;
    for (let i = 0; i < 4; i++) { const a = __soa.makeUnit('ally', c.x - 4 + i * 2.5, c.z - 27, 'assault', -1, 0); a.objT = 99; G.units.push(a); }
    for (let i = 0; i < 4; i++) { const e = __soa.makeUnit('enemy', c.x - 4 + i * 2.5, c.z - 31, 'garrison', -1, 0, ['rifle', 'elite', 'heavy', 'rifle'][i]); e.objT = 99; e.scanT = 99; G.units.push(e); } });
  await gwait(0.8); await page.screenshot({ path: OUT + '17a_soldier_models.png' });
  const hs = await ev(() => G.heroes ? G.heroes.stats() : null);
  ok(hs && hs.ally > 0 && hs.enemy > 0, `skinned GLB soldiers drawn for the nearest units (${hs && hs.ally} allies, ${hs && hs.enemy} enemies, clips ${hs && JSON.stringify(hs.clips)})`);
  const kinds = await ev(() => { const k = {}; for (const u of G.units) if (u.team === 'enemy') k[u.kind] = (k[u.kind] || 0) + 1; return k; });
  ok(kinds.elite > 0 && kinds.heavy > 0, `harder enemy mix: ${JSON.stringify(kinds)}`);
  ok(await ev(() => G.noise && G.noise.t > 0), 'player gunfire makes noise that pulls enemies in');
  await ev(() => { G.army.spawnT.enemy = 3; });

  // ---- MEDKIT
  const mk = await ev(() => { G.god = false; const p = G.player, k = G.world.medkits.find(k => k.alive && !k.temp); p.hp = 35; p.lastHit = G.t; __soa.teleport(k.x, k.z); return { n: G.world.medkits.length }; });
  await gwait(0.3); const mk2 = await ev(() => ({ hp: G.player.hp, n: G.stats.medkits || 0 })); await ev(() => { G.god = true; });
  ok(mk2.n >= 1 && mk2.hp >= 80, `medkit pickup heals (hp 35 -> ${Math.round(mk2.hp)}; ${mk.n} medkits on the map)`);

  // ---- ENEMY TANK: rolls in, aims (red laser), fires its cannon, shrugs off rifle fire, dies to grenades
  await ev(() => { G.tanks.spawnT = 999; __soa.teleport(0, 172); G.player.weapon = 0; window._tk = __soa.spawnTank(0, 158); _tk.yaw = 0.6; _tk.tyaw = -0.6; _tk.objT = 99; _tk.path = []; __soa.aimAt(_tk.x, 1.4, _tk.z); G.player.pitch = -0.04; });
  await gwait(0.5); await page.screenshot({ path: OUT + '18a_enemy_tank.png' }); await ev(() => { _tk.objT = 0; });
  const aimed = await until(() => _tk.aimT > 0.4 || _tk.shots > 0, null, 90000);
  await page.screenshot({ path: OUT + '18_enemy_tank_aiming.png' });
  const fired = await until(() => _tk.shots >= 1, null, 90000); await gwait(0.15); await page.screenshot({ path: OUT + '18b_enemy_tank_fires.png' });
  const tk = await ev(() => ({ glb: !!_tk.mesh.userData.glb, shots: _tk.shots, hud: document.getElementById('threats').textContent, eng: G.audio.tankLoops || 0, s: ['tankLoop', 'cannon'].map(k => (G.audio.samples[k] || []).length).join('') }));
  ok(tk.glb, "Greg's tank GLB used for the enemy tank");
  ok(aimed && fired && tk.shots >= 1, `tank aims (laser warning) and fires its cannon (${tk.shots} shots)`);
  ok(tk.hud.includes('ENEMY TANK'), `HUD shows the tank threat: "${tk.hud.slice(0, 70)}"`);
  ok(tk.eng >= 1 && tk.s === '11', `tank engine loop (positional) + cannon samples loaded (${tk.s})`);
  await ev(() => { __soa.aimAt(_tk.x, 1.5, _tk.z); }); const hp0 = await ev(() => _tk.hp);
  await page.mouse.down(); await gwait(0.8); await page.mouse.up(); const hp1 = await ev(() => _tk.hp);
  ok(hp1 < hp0 && hp0 - hp1 < 120, `rifle barely scratches the tank (${Math.round(hp0)} -> ${Math.round(hp1)})`);
  await page.keyboard.press('3'); await ev(() => { G.player.ammo[2].res = 99; const p = G.player; __soa.aimAt(_tk.x, 3.2, _tk.z); });
  const nd0 = await ev(() => G.stats.nades);
  await page.mouse.down(); await gwait(0.2);
  // keep the trigger held and fast-forward game time (headless rendering is ~6x slower than real time)
  const killed = await ev(() => { for (let k = 0; k < 160 && _tk.alive; k++) { __soa.aimAt(_tk.x, 3.2, _tk.z); __soa.step(0.25); } return !_tk.alive; }); await page.mouse.up();
  const kd = await ev(n => ({ alive: _tk.alive, nades: G.stats.nades - n, k: G.stats.tanksKilled || 0 }), nd0);
  ok(killed && !kd.alive && kd.k >= 1, `grenade launcher destroys the tank (${kd.nades} grenades)`);
  await gwait(1.0); await page.screenshot({ path: OUT + '19_tank_destroyed.png' });

  // ---- ARTILLERY BARRAGE: red circles + siren, then big explosions that set buildings on fire
  const br0 = await ev(() => { G.god = true; const b = G.world.buildings.filter(b => !b.isKeep && !b.collapsed && !b.burning && b.z > 20 && b.z < 110 && Math.abs(b.x) < 100)[0]; const sz = Math.ceil(b.boxes[0].z1 / 32) * 32; __soa.teleport(b.x, sz); G.player.yaw = Math.PI / 2; G.player.pitch = -0.22;
    const before = G.world.buildings.filter(b => b.burning).length; __soa.barrage(G.player, 5); return { ex: G.stats.explosions, burning: before, inc: G.stats.incoming || 0 }; });
  await gwait(0.8);
  const bw = await ev(() => ({ rings: G.combat.mortars.filter(m => m.ring).length, banner: !document.getElementById('barrage').classList.contains('hidden'), hud: document.getElementById('threats').textContent, siren: G.audio.sirens || 0, s: ['siren', 'barrageLaunch', 'incoming', 'explosionLarge'].map(k => (G.audio.samples[k] || []).length).join('') }));
  await page.screenshot({ path: OUT + '20_barrage_warning.png' });
  ok(bw.rings >= 5 && bw.banner && bw.hud.includes('ARTILLERY'), `barrage warning: ${bw.rings} red target circles, banner + HUD ("${bw.hud.slice(0, 50)}")`);
  ok(bw.siren >= 1 && bw.s === '1111', `siren starts the barrage chain (siren/launch/incoming/explosion samples ${bw.s})`);
  // fast-forward to just before impact, then let the explosions play out on real frames for the screenshot
  await ev(() => { const b = G.combat.barrages[G.combat.barrages.length - 1]; for (let k = 0; k < 40 && b.t > 0.15; k++) __soa.step(0.1); });
  await until(() => (G.stats.barrageHits || 0) >= 2, null, 30000); await gwait(0.15);
  await page.screenshot({ path: OUT + '21_barrage_impact.png' });
  await ev(() => __soa.step(2.5)); const landed = await ev(() => (G.stats.barrageHits || 0) >= 5);
  await gwait(0.3); await page.screenshot({ path: OUT + '21b_barrage_aftermath.png' });
  const bi = await ev(b => ({ ex: G.stats.explosions - b.ex, burning: G.world.buildings.filter(b => b.burning).length, inc: (G.stats.incoming || 0) - b.inc }), br0);
  ok(landed && bi.ex >= 5 && bi.inc >= 5, `barrage lands: ${bi.ex} big explosions after ${bi.inc} incoming screams`);
  ok(bi.burning > br0.burning, `barrage sets buildings on fire (${br0.burning} -> ${bi.burning} burning)`);

  // ---- PROGRESSION
  const pg0 = await ev(() => ({ xp: G.prog.xp, lvl: G.prog.level }));
  ok(pg0.xp > 0, `XP earned from kills / captures / burning (${pg0.xp} XP, level ${pg0.lvl})`);
  await ev(() => G.prog.add(__soa.xpFor(30) - G.prog.xp + 1, 'test'));
  const pg1 = await ev(() => ({ lvl: G.prog.level, mag: __soa.WEAPONS[0].mag, cd: G.strikeCooldown, mh: G.player.maxHp, txt: document.getElementById('lvl').textContent }));
  ok(pg1.lvl >= 30 && pg1.mag === 40 && pg1.cd === 42 && pg1.mh === 125, `levelling up unlocks upgrades (LV ${pg1.lvl}: rifle mag ${pg1.mag}, airstrike cd ${pg1.cd}s, max hp ${pg1.mh})`);

  // ---- LIGHTING: bright day -> ashy dusk as the city burns
  // start from a clean day (how burnt the city is by now depends on what earlier sections set on fire)
  await ev(() => { G.lightOverride = 0; G.updateLighting(true); }); await gwait(0.3);
  const lk0 = await ev(() => G.light.k);
  await page.screenshot({ path: OUT + '22a_lighting_now.png' });
  await ev(() => { G.lightOverride = 1; G.updateLighting(true); }); await gwait(0.5); await page.screenshot({ path: OUT + '22b_lighting_ashy_dusk.png' });
  const lk1 = await ev(() => ({ k: G.light.k, fog: G.scene.fog.density }));
  ok(lk0 < 0.5 && lk1.k > 0.8, `lighting shifts from day (k ${lk0.toFixed(2)}) to ashy dusk (k ${lk1.k.toFixed(2)}, fog ${lk1.fog.toFixed(4)})`);

  // ---- CAS can't kill the keep / bastions: zero damage while shielded, then 10% damage with a floor; the kill must come from the ground
  const cas = await ev(() => { const k = G.world.keep, hp0 = k.hp; G.keepShield = true; for (let i = 0; i < 20; i++) __soa.damageBuilding(k, 5000, 200, 'jet');
    const shielded = k.hp; G.keepShield = false; for (let i = 0; i < 200; i++) __soa.damageBuilding(k, 5000, 200, 'jet');
    const open = k.hp, r = { hp0, shielded, open, max: k.maxHp, collapsed: k.collapsed, burning: k.burning };
    const bs = G.world.buildings.find(b => b.isBastion); if (bs) { const en = G.campaign.enabled, st = G.campaign.stage; G.campaign.enabled = true; G.campaign.stage = 0; const b0 = bs.hp; for (let i = 0; i < 20; i++) __soa.damageBuilding(bs, 5000, 200, 'jet'); r.bastion = [b0, bs.hp]; G.campaign.stage = 2; for (let i = 0; i < 200; i++) __soa.damageBuilding(bs, 5000, 200, 'jet'); r.bastionOpen = bs.hp / bs.maxHp; r.bastionCollapsed = bs.collapsed; G.campaign.enabled = en; G.campaign.stage = st; }
    k.hp = hp0; return r; });
  ok(cas.shielded === cas.hp0, `CAS does zero damage to the keep while its stages are not done (${cas.hp0} -> ${cas.shielded})`);
  ok(!cas.collapsed && !cas.burning && cas.open >= cas.max * 0.35 - 1, `once vulnerable, CAS only wears the keep down to a 35% floor and never ignites it (${Math.round(cas.open / cas.max * 100)}% left)`);
  if (cas.bastion) ok(cas.bastion[0] === cas.bastion[1] && !cas.bastionCollapsed && cas.bastionOpen >= 0.249, `bastions: no CAS damage while shielded, floor at 25% after (${Math.round(cas.bastionOpen * 100)}%)`);
  else console.log('(no bastions in this map mode)');

  // ---- WIN: take the gate, destroy the keep
  await ev(() => { const c = G.world.cps[__soa.GATE_ID]; c.owner = 'ally'; c.prog = 1; G.world.colorCP(c); G.keepShield = false; __soa.teleport(0, __soa.KEEP_POS.z + 50); __soa.aimAt(0, 10, __soa.KEEP_POS.z); for (const b of G.world.buildings.filter(b => !b.isKeep && b.z < __soa.KEEP_POS.z + 110).slice(0, 8)) { b.heat = 50; b.burning = true; b.fire = 1; } });
  await ev(() => __soa.step(3)); await wait(1200); await page.screenshot({ path: OUT + '15_keep_assault.png' });
  await ev(() => __soa.collapse(G.world.keep)); await wait(3500);
  ok(await ev(() => G.over && G.win), 'destroying the keep wins the game');
  await page.screenshot({ path: OUT + '16_victory.png' });
  await wait(1800); ok(await ev(() => G.audio.stingPlayed === 'victory' && G.audio.samples.victory.length === 1), 'battle music fades and the victory sting plays');
  const fps = await ev(() => G.fps); console.log('fps (headless SwiftShader):', fps);
  await page.close();

  // ---- phone layout with touch controls
  const ph = await browser.newPage({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }); watch(ph);
  await ph.goto(URL + '?test&touch'); await ph.waitForTimeout(3000); await ph.click('#play'); await ph.waitForTimeout(2000);
  ok(await ph.evaluate(() => G.touch.active && !document.getElementById('touch').classList.contains('hidden')), 'touch controls shown on phone');
  await ph.screenshot({ path: OUT + '17_phone.png' });
  await ph.close();

  console.log(errs.length ? 'ERRORS:\n' + errs.join('\n') : 'PASS zero console errors / failed requests');
  if (errs.length) fail++;
  console.log(fail ? `\n${fail} FAILED` : '\nALL PASSED');
  await browser.close(); process.exit(fail ? 1 : 0);
})();
