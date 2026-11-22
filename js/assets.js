// Asset pack loader (Greg's art + sound, see assets/manifest.json and assets/GREG_MANIFEST.md).
// Everything in the game has a procedural fallback; if a file fails to load, the fallback stays.
import * as THREE from 'three';
import { audio } from './audio.js';
import { loadModels } from './models.js';

const img = src => new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });

export async function loadAssets(G) {
  let man;
  try { const r = await fetch('assets/manifest.json', { cache: 'no-cache' }); if (!r.ok) return; man = await r.json(); } catch (_) { return; }
  G.assetManifest = man; G.assetsLoaded = [];
  const B = 'assets/';
  if (man.audio) { audio.registerSamples(man.audio, B); G.assetsLoaded.push('audio'); }
  G.modelsReady = loadModels(G, man, B).catch(e => console.warn('models', e && e.message));
  const T = man.textures || {}, S = man.sprites || {}, U = man.ui || {}, W = G.world;
  const tex = (i, rep = 1) => { const t = new THREE.Texture(i); t.needsUpdate = true; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(rep, rep); t.anisotropy = 4; return t; };
  // ground / streets / rubble
  const [gi, si, ri] = await Promise.all([T.ground && img(B + T.ground), T.street && img(B + T.street), T.rubble && img(B + T.rubble)]);
  if (gi) { const m = W.groundMesh.material; m.map = tex(gi, 90); m.color.set(0xc4b8a4); m.needsUpdate = true; G.assetsLoaded.push('ground'); }
  if (si) { W.setStreetImage(si); G.assetsLoaded.push('street'); }
  if (ri) { W.rubbleMat.map = tex(ri, 1); W.rubbleMat.color.set(0x8a8078); W.rubbleMat.needsUpdate = true; G.assetsLoaded.push('rubble'); }
  // building facades: Greg's wall texture + our window overlay, plus a burnt variant swapped in as buildings char
  if (T.walls) {
    const walls = await Promise.all(T.walls.map(f => img(B + f))), burnt = await Promise.all((T.wallsBurnt || []).map(f => img(B + f)));
    if (walls.every(Boolean)) { W.applyFacades(walls, burnt); G.assetsLoaded.push('walls'); }
  }
  // particle atlases
  const L = async (s) => { if (!s) return null; const i = await img(B + (s.file || s)); if (!i) return null; const t = new THREE.Texture(i); t.needsUpdate = true; t.colorSpace = THREE.SRGBColorSpace; return t; };
  const [fire, smoke, exp, muzzle, hole] = await Promise.all([L(S.fire), L(S.smoke), L(S.explosion), L(S.muzzle), L(S.bulletHole)]);
  if (fire) { G.fx.add.setAtlas(fire, S.fire.frames || 8, 1, 0.25); G.assetsLoaded.push('fireAtlas'); }
  if (smoke) { G.fx.smk.setAtlas(smoke, S.smoke.frames || 8, 1, 0.5); G.assetsLoaded.push('smokeAtlas'); }
  if (exp) { G.fx.exp.setAtlas(exp, S.explosion.frames || 8, 2, 0.0); G.assetsLoaded.push('explosionAtlas'); }
  if (muzzle) { G.setMuzzleSprite?.(muzzle); G.assetsLoaded.push('muzzle'); }
  if (hole) { G.fx.setBulletHole(hole); G.assetsLoaded.push('bulletHole'); }
  // UI icons
  const ui = k => U[k] ? B + U[k] : null;
  const icons = [ui('rifle'), ui('flame'), ui('gl')];
  document.querySelectorAll('#wsel div').forEach((d, i) => { if (icons[i]) d.innerHTML = `<img src="${icons[i]}" alt="">${d.textContent}`; });
  if (ui('crosshair')) { const c = document.getElementById('cross'); c.innerHTML = `<img src="${ui('crosshair')}" alt="">`; c.classList.add('img'); }
  G.uiIcons = { ammo: ui('ammo'), checkpoint: ui('checkpoint'), revive: ui('revive') };
  if (U.rifle) G.assetsLoaded.push('ui');
}
