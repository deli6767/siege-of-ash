// Self-contained online co-op module for Siege of Ash (2–4 players).
// v0.3 merge (Smith): copied from /workspace/siege-coop (Hoppy, v1 snapshot) and extended for v2 — host snapshots now
// also carry tanks, medkits, squad level / match XP and the max-HP unlock; barrages, tank cannon shots, unit gunfire and
// XP awards travel as FX events; client projectiles include tank shells and the v2 missile model.
// Supports PeerJS (default, star topology via #room=CODE) and BroadcastChannel (?transport=local) for multi-tab local testing.
//
// Integration hooks summary (for merging into v2):
//   1. index.html / style.css: load ./vendor/peerjs.min.js; add #coopMenu / #coopLobby in #menu and #coopHud in #hud.
//   2. main.js:
//      - Parse #room=CODE & s=SEED from location.hash/search before constructing World.
//      - Create G.coop = new Coop(G) after core systems (world, combat, army, soldiers, player, jet, hud, map).
//      - In step(dt): if (G.coop.isClient) G.coop.stepClient(dt, inp); else { ... G.coop.stepHost(dt); }
//      - In frame(): pass [...G.units, ...G.coop.remoteSoldierUnits()] to G.soldiers.update(...).
//      - In updateCheckpoints(dt): count all living on-foot players in G.players (+2 weight each).
//      - Route playerDown / revive / respawn / airstrike / squadOrders / endGame through G.coop hooks when in co-op.
//   3. units.js:
//      - SoldierRenderer supports 'friend' team palette + per-instance marker colors + downed cross on friends.
//      - Army.objective / findTarget / mortar / think support all living players in G.players and downed-player revives.
//   4. player.js:
//      - PlayerCtl.updatePlayer(p, dt, inp, isLocal) simulates any player (host local + remote clients) including friend revives.
//   5. combat.js / fire.js:
//      - Combat damages all G.players and emits FX events via G.coop?.emitFx(...) on host; updateBuildings(..., visualOnly) on client.
//   6. jet.js / hud.js / map.js:
//      - Per-player JetState simulation on host + buildJetMesh() for remote jets; friend markers on HUD/TacMap; client map orders forwarded to host.

import * as THREE from 'three';
import { clamp, lerp } from './util.js';
import { makePlayer, WEAPONS, aimDir, adsApproach } from './player.js';
import { HELI_COOLDOWN, newHeliState, stepHeliState, heliFireGun, heliFireRocket, buildHeliMesh, poseHeliMesh } from './heli.js';
import { ignite, collapse, updateBuildings } from './fire.js';
import { makeUnit } from './units.js';
import { STRIKE_COOLDOWN, STRIKE_TIME, buildJetMesh, stepJetState, jetReticlePos, jetCameraPose } from './jet.js';

const PREFIX = 'siegeash-v2-'; // bumped: v2 snapshots are not compatible with v1 rooms
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const MAX_PLAYERS = 4;
export const SLOT_COLORS = ['#ffd04a', '#4ce0ff', '#6eff7a', '#e285ff'];
export const SLOT_HEX = [0xffd04a, 0x4ce0ff, 0x6eff7a, 0xe285ff];

const ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ],
};

const $ = id => document.getElementById(id);

export function genRoomCode() {
  let c = '';
  for (let i = 0; i < 6; i++) c += CODE_CHARS[(Math.random() * CODE_CHARS.length) | 0];
  return c;
}

export function parseRoomLink() {
  const q = new URLSearchParams(location.search);
  const h = new URLSearchParams((location.hash || '').replace(/^#/, ''));
  const room = (h.get('room') || q.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  const seed = h.get('s') || q.get('seed');
  const transport = (q.get('transport') || '').toLowerCase();
  return { room, seed: seed ? +seed : null, transport };
}

function makeRoomUrl(code, seed, transport) {
  const u = new URL(location.href);
  u.search = '';
  const qp = new URLSearchParams();
  if (transport === 'local') qp.set('transport', 'local');
  if (seed && seed !== 7) qp.set('seed', String(seed));
  if ([...qp].length) u.search = '?' + qp.toString();
  u.hash = 'room=' + code;
  return u.toString();
}

// ============================================================================
// Transports (star topology: 1 Host <-> up to 3 Clients)
// ============================================================================

class LocalTransport {
  constructor(code, isHost, handlers) {
    this.code = code;
    this.isHost = isHost;
    this.h = handlers;
    this.myId = (isHost ? 'host-' : 'cli-') + Math.random().toString(36).slice(2, 8);
    this.bc = new BroadcastChannel('siegeash-local-' + code);
    this.peers = new Map(); // host: peerId -> { id, open }
    this.helloTimer = null;
    this.closed = false;

    this.bc.onmessage = e => {
      if (this.closed) return;
      const d = e.data;
      if (!d || d.from === this.myId) return;
      if (d.to && d.to !== this.myId) return;

      if (this.isHost) {
        if (d.ch === 'hello') {
          if (!this.peers.has(d.from)) {
            if (this.peers.size >= MAX_PLAYERS - 1) {
              this.bc.postMessage({ from: this.myId, to: d.from, ch: 'full' });
              return;
            }
            const peer = { id: d.from, open: true };
            this.peers.set(d.from, peer);
            this.bc.postMessage({ from: this.myId, to: d.from, ch: 'ack' });
            this.h.onPeerJoin?.(d.from, d.name);
          } else {
            this.bc.postMessage({ from: this.myId, to: d.from, ch: 'ack' });
          }
          return;
        }
        if (d.ch === 'bye') {
          if (this.peers.delete(d.from)) this.h.onPeerLeave?.(d.from);
          return;
        }
        if (d.ch === 'msg' && this.peers.has(d.from)) {
          this.h.onMsg?.(d.from, d.msg);
        }
      } else {
        if (d.ch === 'full') {
          this.stopHello();
          this.h.onFull?.();
          return;
        }
        if (d.ch === 'ack') {
          if (this.helloTimer) {
            this.stopHello();
            this.h.onConnected?.(this.myId);
          }
          return;
        }
        if (d.ch === 'host-bye') {
          this.h.onHostLeave?.();
          return;
        }
        if (d.ch === 'msg') {
          this.h.onMsg?.(d.from, d.msg);
        }
      }
    };

    if (this.isHost) {
      queueMicrotask(() => { if (!this.closed) this.h.onHostReady?.(this.myId); });
    } else {
      const sendHello = () => {
        if (!this.closed) this.bc.postMessage({ from: this.myId, ch: 'hello', name: this.h.name || 'Soldier' });
      };
      sendHello();
      this.helloTimer = setInterval(sendHello, 250);
    }
  }
  stopHello() { if (this.helloTimer) { clearInterval(this.helloTimer); this.helloTimer = null; } }
  sendTo(peerId, msg) {
    if (this.closed) return;
    this.bc.postMessage({ from: this.myId, to: peerId, ch: 'msg', msg });
  }
  broadcast(msg) {
    if (this.closed) return;
    for (const id of this.peers.keys()) this.bc.postMessage({ from: this.myId, to: id, ch: 'msg', msg });
  }
  sendHost(msg) {
    if (this.closed) return;
    this.bc.postMessage({ from: this.myId, ch: 'msg', msg });
  }
  close() {
    if (this.closed) return;
    this.stopHello();
    try {
      this.bc.postMessage({ from: this.myId, ch: this.isHost ? 'host-bye' : 'bye' });
    } catch (_) {}
    this.closed = true;
    try { this.bc.close(); } catch (_) {}
    this.peers.clear();
  }
}

class PeerTransport {
  constructor(code, isHost, handlers) {
    this.code = code;
    this.isHost = isHost;
    this.h = handlers;
    this.myId = null;
    this.peers = new Map(); // host: peerId -> DataConnection
    this.hostConn = null;
    this.closed = false;

    const PeerCtor = window.Peer;
    if (!PeerCtor) {
      queueMicrotask(() => this.h.onError?.('PeerJS not loaded'));
      return;
    }

    const peerId = isHost ? PREFIX + code : undefined;
    this.peer = peerId ? new PeerCtor(peerId, { debug: 1, config: ICE_CONFIG }) : new PeerCtor({ debug: 1, config: ICE_CONFIG });

    this.peer.on('open', id => {
      if (this.closed) return;
      this.myId = id;
      if (this.isHost) {
        this.h.onHostReady?.(id);
      } else {
        const conn = this.peer.connect(PREFIX + code, { reliable: true });
        this.hostConn = conn;
        conn.on('open', () => {
          if (this.closed) return;
          conn.send({ ch: 'hello', name: this.h.name || 'Soldier' });
          this.h.onConnected?.(id);
        });
        conn.on('data', d => {
          if (!d || this.closed) return;
          if (d.ch === 'full') { this.h.onFull?.(); this.close(); return; }
          if (d.ch === 'msg') this.h.onMsg?.(conn.peer, d.msg);
        });
        conn.on('close', () => { if (!this.closed) this.h.onHostLeave?.(); });
        conn.on('error', e => { if (!this.closed) this.h.onError?.(e?.message || 'Connection error'); });
      }
    });

    if (this.isHost) {
      this.peer.on('connection', conn => {
        if (this.closed) { try { conn.close(); } catch (_) {} return; }
        if (this.peers.size >= MAX_PLAYERS - 1) {
          conn.on('open', () => { try { conn.send({ ch: 'full' }); } catch (_) {} setTimeout(() => { try { conn.close(); } catch (_) {} }, 150); });
          return;
        }
        const pid = conn.peer;
        let joined = false;
        conn.on('open', () => {
          if (this.closed) return;
          this.peers.set(pid, conn);
        });
        conn.on('data', d => {
          if (!d || this.closed) return;
          if (d.ch === 'hello' && !joined) {
            joined = true;
            this.peers.set(pid, conn);
            this.h.onPeerJoin?.(pid, d.name);
            return;
          }
          if (d.ch === 'msg') this.h.onMsg?.(pid, d.msg);
        });
        const drop = () => {
          if (this.peers.delete(pid) && joined) this.h.onPeerLeave?.(pid);
        };
        conn.on('close', drop);
        conn.on('error', drop);
      });
    }

    this.peer.on('error', e => {
      if (this.closed) return;
      const msg = e?.type === 'unavailable-id' ? 'Room code already in use'
        : e?.type === 'peer-unavailable' ? 'Room not found'
        : (e?.message || e?.type || 'Network error');
      this.h.onError?.(msg);
    });
  }
  sendTo(peerId, msg) {
    const c = this.peers.get(peerId);
    if (c && c.open) c.send({ ch: 'msg', msg });
  }
  broadcast(msg) {
    for (const c of this.peers.values()) if (c.open) c.send({ ch: 'msg', msg });
  }
  sendHost(msg) {
    if (this.hostConn && this.hostConn.open) this.hostConn.send({ ch: 'msg', msg });
  }
  close() {
    if (this.closed) return;
    this.closed = true;
    for (const c of this.peers.values()) { try { c.close(); } catch (_) {} }
    this.peers.clear();
    try { this.hostConn?.close(); } catch (_) {}
    try { this.peer?.destroy(); } catch (_) {}
  }
}

// ============================================================================
// Co-op Coordinator
// ============================================================================

export class Coop {
  constructor(G) {
    this.G = G;
    this.role = 'solo'; // 'solo' | 'host' | 'client'
    this.roomCode = '';
    this.transport = null;
    this.transportType = parseRoomLink().transport || 'peerjs';
    this.myId = 'local';
    this.started = false;
    this.pingMs = 0;

    // Host state
    this.peerInputs = new Map();     // peerId -> latest input struct + accumulated dlx/dly
    this.remoteJets = new Map();     // playerId -> JetState
    this.remoteHelis = new Map();    // playerId -> gunship state (host)
    this.remoteHeliMeshes = new Map(); // playerId -> { mesh, s } visuals of other players' gunships
    this.fxQueue = [];               // transient FX/audio events for next snapshot
    this.snapAcc = 0;
    this.bSyncState = new Map();     // building.id -> packed sync signature

    // Client state
    this.inpAcc = 0;
    this.pendingLookX = 0;
    this.pendingLookY = 0;
    this.lastSendButtons = '';
    this.pingAcc = 0;
    this.unitMap = new Map();        // unit.id -> client interpolated unit
    this.clientProjs = [];           // { kind, pos, vel, mesh, trail }
    this.remoteJetMeshes = new Map();// playerId -> { mesh, x, y, z, yaw, pitch, roll, tx, ty, tz, tyaw, tpitch, troll }
    this.remoteInterp = new Map();   // playerId -> { tx, ty, tz, tyaw, tpitch, alive, downed, moving }
    this.remoteSoldierPool = [];     // cached pseudo-units for SoldierRenderer
    this.reviveLabels = new Map();   // playerId -> label shown on downed/revive HUD
    this.localReloadHint = 0;

    this._lastStepMs = 0;
    this._bgTimer = 0;
    this.bindUI();

    const link = parseRoomLink();
    if (link.room) {
      const ci = $('coopCodeIn');
      if (ci) ci.value = link.room;
      // Defer auto-join until main.js finishes initializing world/hud
      queueMicrotask(() => this.joinRoom(link.room));
    }
  }

  get active() { return this.role !== 'solo'; }
  slotColor(slot) { return SLOT_COLORS[(slot || 0) % SLOT_COLORS.length]; }
  get isHost() { return this.role === 'host'; }
  get isClient() { return this.role === 'client'; }

  startBgTick() {
    this.stopBgTick();
    this._bgTimer = setInterval(() => {
      if (!this.active || !this.started || this.G.over) return;
      // keep the sim alive when the tab stops getting animation frames (hidden, occluded or throttled)
      if (performance.now() - this._lastStepMs > 90) {
        this.G.gatherInput?.();
        this.G.step?.(0.05, 0.05);
      }
    }, 50);
  }
  stopBgTick() {
    if (this._bgTimer) { clearInterval(this._bgTimer); this._bgTimer = 0; }
  }

  bindUI() {
    $('coopHost')?.addEventListener('click', () => this.hostRoom());
    $('coopJoin')?.addEventListener('click', () => {
      const code = ($('coopCodeIn')?.value || '').trim().toUpperCase();
      if (code) this.joinRoom(code);
      else this.setStatus('Enter a 6-character room code');
    });
    $('coopCodeIn')?.addEventListener('keydown', e => {
      if (e.key === 'Enter') $('coopJoin')?.click();
    });
    $('coopStart')?.addEventListener('click', () => { if (this.isHost) this.launchMatch(); });
    $('coopLeave')?.addEventListener('click', () => this.leaveRoom());
    $('coopCopy')?.addEventListener('click', () => this.copyInviteLink());
    addEventListener('beforeunload', () => { try { this.transport?.close(); } catch (_) {} });
  }

  setStatus(text) {
    const el = $('coopStatus');
    if (el) el.textContent = text;
  }

  showLobby(show) {
    $('coopLobby')?.classList.toggle('hidden', !show);
    $('coopMenu')?.classList.toggle('hidden', show);
    $('play')?.classList.toggle('hidden', show);
  }

  renderLobby() {
    const G = this.G;
    const players = Object.values(G.players).sort((a, b) => a.slot - b.slot);
    const linkEl = $('coopLink');
    if (linkEl && this.roomCode) {
      linkEl.value = makeRoomUrl(this.roomCode, G.opts.seed, this.transportType);
    }
    const roster = $('coopRoster');
    if (roster) {
      roster.innerHTML = Array.from({ length: MAX_PLAYERS }, (_, slot) => {
        const p = players.find(x => x.slot === slot);
        const col = SLOT_COLORS[slot];
        if (!p) return `<div class="coop-slot empty"><span class="dot" style="background:#444"></span>Slot ${slot + 1} — Open</div>`;
        const you = p.id === this.myId ? ' (You)' : '';
        const hostTag = slot === 0 ? ' · HOST' : '';
        return `<div class="coop-slot"><span class="dot" style="background:${col}"></span><b>${p.name}${you}</b><span class="dim">${hostTag}</span></div>`;
      }).join('');
    }
    const sb = $('coopStart');
    if (sb) {
      sb.classList.toggle('hidden', !this.isHost);
      sb.textContent = `LAUNCH CO-OP (${players.length}/${MAX_PLAYERS})`;
    }
  }

  copyInviteLink() {
    const el = $('coopLink');
    if (!el || !el.value) return;
    navigator.clipboard?.writeText(el.value).catch(() => {});
    el.select?.();
    const btn = $('coopCopy');
    if (btn) { const old = btn.textContent; btn.textContent = 'COPIED!'; setTimeout(() => btn.textContent = old, 1400); }
  }

  // ---- Start Hosting
  hostRoom(code = genRoomCode()) {
    this.leaveRoom(true);
    this.role = 'host';
    this.roomCode = code;
    this.started = false;
    const G = this.G;
    this.myId = 'host';
    G.player.id = 'host';
    G.player.slot = 0;
    G.player.name = 'P1';
    G.player.isCoopPlayer = true;
    G.player.mode = 'play';
    G.players = { host: G.player };

    history.replaceState(null, '', '#room=' + code);
    this.showLobby(true);
    this.setStatus(this.transportType === 'local' ? `Local room ${code} opening…` : `Opening room ${code}…`);
    this.renderLobby();
    this.startBgTick();

    const T = this.transportType === 'local' ? LocalTransport : PeerTransport;
    this.transport = new T(code, true, {
      name: 'P1',
      onHostReady: () => {
        this.setStatus(`Room ${code} ready — share the link (2–4 players)`);
        this.renderLobby();
      },
      onPeerJoin: (pid, name) => this.handleHostPeerJoin(pid, name),
      onPeerLeave: pid => this.handleHostPeerLeave(pid),
      onMsg: (pid, msg) => this.handleHostMsg(pid, msg),
      onError: err => this.setStatus(`Error: ${err}`),
    });
  }

  // ---- Join Existing Room
  joinRoom(code) {
    this.leaveRoom(true);
    this.role = 'client';
    this.roomCode = code.toUpperCase();
    this.started = false;
    this.showLobby(true);
    this.setStatus(`Joining room ${this.roomCode}…`);
    $('coopStart')?.classList.add('hidden');
    if ($('coopLink')) $('coopLink').value = makeRoomUrl(this.roomCode, this.G.opts.seed, this.transportType);
    this.startBgTick();

    const T = this.transportType === 'local' ? LocalTransport : PeerTransport;
    this.transport = new T(this.roomCode, false, {
      name: 'Soldier',
      onConnected: id => {
        this.myId = id;
        this.setStatus(`Connected to ${this.roomCode} — syncing…`);
      },
      onMsg: (_from, msg) => this.handleClientMsg(msg),
      onFull: () => {
        this.setStatus('Room is full (4/4 players).');
        this.role = 'solo';
      },
      onHostLeave: () => {
        this.setStatus('Host disconnected.');
        if (this.started) this.G.msg('Host disconnected — connection lost', 'warn');
      },
      onError: err => this.setStatus(`Join failed: ${err}`),
    });
  }

  leaveRoom(silent = false) {
    this.stopBgTick();
    if (this.transport) { this.transport.close(); this.transport = null; }
    this.peerInputs.clear();
    this.remoteJets.clear(); this.remoteHelis.clear();
    for (const rh of this.remoteHeliMeshes.values()) this.G.scene.remove(rh.mesh); this.remoteHeliMeshes.clear();
    this.fxQueue.length = 0;
    this.bSyncState.clear();
    for (const rj of this.remoteJetMeshes.values()) this.G.scene.remove(rj.mesh);
    this.remoteJetMeshes.clear();
    for (const cp of this.clientProjs) this.G.scene.remove(cp.mesh);
    this.clientProjs.length = 0;
    this.remoteInterp.clear();
    this.unitMap.clear();
    this.role = 'solo';
    this.started = false;
    this.roomCode = '';
    const G = this.G;
    G.player.id = 'local';
    G.player.slot = 0;
    G.player.name = 'P1';
    G.players = { local: G.player };
    if (!silent) {
      if (location.hash.includes('room=')) history.replaceState(null, '', location.pathname + location.search);
      this.showLobby(false);
      $('coopHud')?.classList.add('hidden');
    }
  }

  // ---- Host launches match (can also be joined mid-match)
  launchMatch() {
    if (!this.isHost) return;
    this.started = true;
    this.bSyncState.clear();
    this.transport?.broadcast({ t: 'start' });
    this.G.startGame();
    $('coopHud')?.classList.remove('hidden');
    this.updateHud();
  }

  // ============================================================================
  // Host Logic
  // ============================================================================

  pickFreeSlot() {
    const used = new Set(Object.values(this.G.players).map(p => p.slot));
    for (let s = 1; s < MAX_PLAYERS; s++) if (!used.has(s)) return s;
    return -1;
  }

  handleHostPeerJoin(pid) {
    const G = this.G;
    const slot = this.pickFreeSlot();
    if (slot < 0) return;
    const sp = G.respawnPoint();
    const p = makePlayer(pid, slot);
    p.name = `P${slot + 1}`;
    const offX = (slot === 1 ? -3 : slot === 2 ? 3 : 0);
    const offZ = (slot === 3 ? 6 : 3);
    [p.x, p.z] = G.world.pushOut(sp.x + offX, sp.z + offZ, 0.5);
    p.mode = 'play';
    G.players[pid] = p;
    this.peerInputs.set(pid, {
      moveX: 0, moveY: 0, lookX: 0, lookY: 0, yaw: 0, pitch: 0,
      sprint: false, jump: false, fire: false, alt: false, use: false, reload: false,
      giveUp: false, weapon: 0, cockpit: false, dlx: 0, dly: 0,
    });

    this.transport.sendTo(pid, this.buildInitPacket(pid));
    this.broadcastRoster();
    this.renderLobby();
    if (this.started) {
      G.msg(`${p.name} joined the fight!`, 'good');
      this.emitFx({ k: 'msg', text: `${p.name} joined the fight!`, kind: 'good' });
    } else {
      this.setStatus(`Room ${this.roomCode} — ${Object.keys(G.players).length}/${MAX_PLAYERS} ready`);
    }
  }

  handleHostPeerLeave(pid) {
    const G = this.G;
    const p = G.players[pid];
    if (!p) return;
    const name = p.name;
    delete G.players[pid];
    this.peerInputs.delete(pid);
    this.remoteJets.delete(pid); this.remoteHelis.delete(pid);
    const rh = this.remoteHeliMeshes.get(pid); if (rh) { G.scene.remove(rh.mesh); this.remoteHeliMeshes.delete(pid); }
    const rj = this.remoteJetMeshes.get(pid);
    if (rj) { G.scene.remove(rj.mesh); this.remoteJetMeshes.delete(pid); }
    this.broadcastRoster();
    this.renderLobby();
    if (this.started) {
      G.msg(`${name} disconnected`, 'warn');
      this.emitFx({ k: 'msg', text: `${name} disconnected`, kind: 'warn' });
    } else {
      this.setStatus(`Room ${this.roomCode} — ${Object.keys(G.players).length}/${MAX_PLAYERS} ready`);
    }
  }

  broadcastRoster() {
    const roster = Object.values(this.G.players).map(p => ({ id: p.id, slot: p.slot, name: p.name }));
    this.transport?.broadcast({ t: 'roster', roster, started: this.started });
  }

  handleHostMsg(pid, msg) {
    const G = this.G;
    const p = G.players[pid];
    if (!msg || !p) return;
    if (msg.t === 'ping') {
      this.transport?.sendTo(pid, { t: 'pong', ts: msg.ts });
      return;
    }
    if (msg.t === 'inp') {
      const st = this.peerInputs.get(pid);
      if (!st) return;
      st.moveX = clamp(+msg.mx || 0, -1, 1);
      st.moveY = clamp(+msg.my || 0, -1, 1);
      if (Number.isFinite(msg.yaw)) st.yaw = msg.yaw;
      if (Number.isFinite(msg.pitch)) st.pitch = clamp(msg.pitch, -1.45, 1.45);
      st.dlx += (+msg.dlx || 0);
      st.dly += (+msg.dly || 0);
      st.sprint = !!msg.sp;
      st.jump = !!msg.jp; st.down = !!msg.dn;
      st.fire = !!msg.fi;
      st.alt = !!msg.al;
      st.use = !!msg.us;
      st.giveUp = !!msg.gu;
      if (msg.rl) st.reload = true;
      if (typeof msg.wp === 'number' && msg.wp >= 0 && msg.wp <= 2 && p.weapon !== msg.wp && p.mode === 'play') {
        p.weapon = msg.wp; p.reloadT = 0; p.fireT = 0.25;
      }
      if (p.mode === 'play' && !p.downed) {
        p.yaw = st.yaw;
        p.pitch = st.pitch;
      }
      return;
    }
    if (msg.t === 'strike') {
      this.handleHostStrikeToggle(p);
      return;
    }
    if (msg.t === 'heli') { this.handleHostHeliToggle(p); return; }
    if (msg.t === 'order') {
      const sel = typeof msg.sel === 'number' ? msg.sel : -1;
      const list = sel < 0 ? [0, 1, 2] : [sel];
      if (msg.clear) {
        for (const s of list) G.squadOrders[s] = null;
        for (const u of G.units) if (u.team === 'ally') u.objT = 0;
        G.msg(`${p.name}: squads on auto`, 'small');
        this.emitFx({ k: 'msg', text: `${p.name}: squads on auto`, kind: 'small' });
      } else if (Number.isFinite(msg.x) && Number.isFinite(msg.z)) {
        for (const s of list) {
          G.squadOrders[s] = { x: msg.x, z: msg.z, t: G.t };
          for (const u of G.units) if (u.team === 'ally' && u.squad === s) u.objT = 0;
        }
        const label = sel < 0 ? 'All squads' : ['Alpha', 'Bravo', 'Charlie'][sel] || 'Squad';
        G.msg(`${p.name} ordered ${label}`, 'good');
        this.emitFx({ k: 'msg', text: `${p.name} ordered ${label}`, kind: 'good' });
      }
    }
  }

  handleHostStrikeToggle(p) {
    const G = this.G;
    if (G.over || !this.started) return;
    if (p.mode === 'jet') {
      const j = this.remoteJets.get(p.id);
      if (j) this.endRemoteJet(p, j);
      return;
    }
    if (!p.alive || p.downed || p.strikeCd > 0) return;
    const STRIKE_CD = G.strikeCooldown || STRIKE_COOLDOWN;
    if (G.opts.strike === 'auto') {
      // Autopilot strike around player's aim point
      const d = aimDir(p).clone(); d.y = 0; if (d.lengthSq() < 1e-4) d.set(0, 0, -1); d.normalize();
      const tgt = new THREE.Vector3(p.x + d.x * 45, 0, p.z + d.z * 45);
      p.strikeCd = STRIKE_CD;
      G.stats.strikes++;
      this.remoteJets.set(p.id, {
        active: true, auto: { tgt, t: 0, x: tgt.x - d.x * 260, z: tgt.z - d.z * 260, dx: d.x, dz: d.z, lastDrop: -1 },
        x: tgt.x - d.x * 260, y: 60, z: tgt.z - d.z * 260, yaw: Math.atan2(-d.x, -d.z), pitch: 0, roll: 0,
        speed: 80, time: 7, bombs: 0, missiles: 0, side: 1,
      });
      this.emitFx({ k: 'msg', text: `${p.name} called an airstrike!`, kind: 'big' });
      return;
    }
    const yaw = p.yaw;
    const j = {
      active: true,
      x: clamp(p.x + Math.sin(yaw) * 140, -250, 250),
      y: 80,
      z: clamp(p.z + Math.cos(yaw) * 140, -280, 280),
      yaw, pitch: -0.12, roll: 0, speed: 58,
      time: G.strikeTime || STRIKE_TIME, bombCd: 0, misCd: 0, bombs: 0, missiles: 0, side: 1,
    };
    p.hidden = true;
    p.mode = 'jet';
    p.jet = j;
    G.stats.strikes++;
    this.remoteJets.set(p.id, j);
    this.transport?.sendTo(p.id, { t: 'fx', ev: { k: 'msg', text: 'AIRSTRIKE — you are the jet! LMB bombs · RMB missiles', kind: 'big' } });
    G.msg(`${p.name} is piloting an airstrike!`, 'small');
  }

  // ---- gunship (5 / G): same pattern as the jet; the host flies every remote player's gunship from their inputs
  handleHostHeliToggle(p) {
    const G = this.G; if (G.over || !this.started) return;
    if (p.mode === 'heli') { this.endRemoteHeli(p); return; }
    if (p.mode !== 'play' || !p.alive || p.downed || (p.heliCd || 0) > 0) return;
    const h = newHeliState(p, G); p.hidden = true; p.mode = 'heli'; p.heli = h; this.remoteHelis.set(p.id, h); G.stats.gunships = (G.stats.gunships || 0) + 1;
    this.transport?.sendTo(p.id, { t: 'fx', ev: { k: 'msg', text: 'GUNSHIP — you are the pilot! LMB minigun · RMB rockets · Space/C altitude', kind: 'big' } });
    G.msg(`${p.name} is flying a gunship!`, 'small');
  }
  endRemoteHeli(p) {
    p.mode = 'play'; p.hidden = false; p.heliCd = this.G.heliCooldown || HELI_COOLDOWN; p.heli = null; this.remoteHelis.delete(p.id);
    this.transport?.sendTo(p.id, { t: 'fx', ev: { k: 'msg', text: 'Back on the ground', kind: 'small' } });
  }
  collectHeliList() {
    const list = [];
    for (const p of Object.values(this.G.players)) { if (p.id === this.myId) continue; const h = this.isHost ? this.remoteHelis.get(p.id) : (p.mode === 'heli' ? p.heli : null); if (h) list.push([p.id, h]); }
    return list;
  }
  syncRemoteHeliVisuals(dt, list) {
    const seen = new Set(), a = Math.min(1, dt * 14);
    for (const [id, h] of list) {
      seen.add(id); let rh = this.remoteHeliMeshes.get(id);
      if (!rh) { const mesh = buildHeliMesh(); this.G.scene.add(mesh); rh = { mesh, s: { ...h, rotor: 0 } }; this.remoteHeliMeshes.set(id, rh); }
      const s = rh.s; s.x = lerp(s.x, h.x, a); s.y = lerp(s.y, h.y, a); s.z = lerp(s.z, h.z, a); s.yaw = lerpAngle(s.yaw, h.yaw, a); s.aim = lerp(s.aim || 0, h.aim || 0, a); s.tilt = h.tilt || 0; s.bank = h.bank || 0; s.rotor += dt * 30;
      rh.mesh.visible = true; poseHeliMesh(rh.mesh, s);
    }
    for (const [id, rh] of this.remoteHeliMeshes.entries()) if (!seen.has(id)) { this.G.scene.remove(rh.mesh); this.remoteHeliMeshes.delete(id); }
  }

  endRemoteJet(p, j) {
    p.mode = 'play';
    p.hidden = false;
    p.strikeCd = this.G.strikeCooldown || STRIKE_COOLDOWN;
    p.jet = null;
    this.remoteJets.delete(p.id);
    this.transport?.sendTo(p.id, { t: 'fx', ev: { k: 'msg', text: 'Back on the ground', kind: 'small' } });
  }

  emitFx(ev) {
    if (this.isHost) this.fxQueue.push(ev);
  }

  sendFxTo(pid, ev) {
    if (this.isHost && pid && pid !== this.myId) this.transport?.sendTo(pid, { t: 'fx', ev });
  }

  onPlayerHurt(p, dmg, fx, fz) {
    if (p.id === this.myId) {
      this.G.hud.hurt(dmg);
      this.G.audio.hurt();
    } else {
      this.sendFxTo(p.id, { k: 'hurt', dmg, fx, fz });
    }
  }

  onPlayerDied(p) {
    const G = this.G;
    if (!p.alive) return;
    p.alive = false;
    p.downed = true;
    p.bleedT = G.BLEED_TIME || 10;
    p.giveUpT = 0;
    p.allyReviveT = 0;
    p.hp = 0;
    p.reviveTarget = null;
    p.reviver = null;
    p.reviverT = 0;
    p.revivedByName = null;
    G.stats.deaths++;
    if (p.id === this.myId) {
      G.playerDied();
    } else {
      this.sendFxTo(p.id, { k: 'down' });
      G.msg(`${p.name} is down! Hold E near them to revive`, 'warn');
      this.emitFx({ k: 'msg', text: `${p.name} is down! Hold E near them to revive`, kind: 'warn' });
    }
  }

  respawnPlayer(p) {
    const G = this.G;
    if (G.over) return;
    const sp = G.respawnPoint();
    const off = (p.slot - 1.5) * 1.6;
    p.x = sp.x + 2 + off; p.z = sp.z + 4; p.y = 0; p.vy = 0;
    p.hp = p.maxHp || 100; p.alive = true; p.downed = false; p.yaw = 0; p.pitch = 0; p.reloadT = 0;
    p.reviver = null; p.revivedByName = null; p.hidden = false; p.mode = 'play';
    [p.x, p.z] = G.world.pushOut(p.x, p.z, 0.5);
    G.stats.respawns++;
    if (p.id === this.myId) {
      G.lastRespawn = sp.name;
      $('dead')?.classList.add('hidden');
      G.msg(`Respawned at ${sp.name}`, 'small');
    } else {
      this.sendFxTo(p.id, { k: 'respawn', cp: sp.name, x: p.x, z: p.z });
    }
  }

  reviveFriend(p, byName, isAiAlly = false) {
    const G = this.G;
    p.alive = true; p.downed = false; p.hp = 50; p.lastHit = G.t;
    p.reviver = null; p.allyReviveT = 0; p.revivedByName = null;
    if (isAiAlly) G.stats.revivedByAlly++;
    else G.stats.revives++;
    if (p.id === this.myId) {
      $('dead')?.classList.add('hidden');
      G.audio.revive();
      G.msg(`${byName} revived you!`, 'good');
    } else {
      this.sendFxTo(p.id, { k: 'revived', by: byName });
    }
    this.emitFx({ k: 'msg', text: `${byName} revived ${p.name}!`, kind: 'good' });
  }

  // Host per-tick simulation for all remote players, downed players, and remote jets
  stepHost(dt) {
    if (!this.isHost) return;
    this._lastStepMs = performance.now();
    const G = this.G;

    // 1. Update remote players on foot + their cooldowns & downed timers
    for (const p of Object.values(G.players)) {
      if (p.id === this.myId) {
        p.mode = G.mode;
        p.jet = G.mode === 'jet' ? G.jet.s : null; p.heli = G.mode === 'heli' ? G.heli.s : null;
        continue;
      }
      const st = this.peerInputs.get(p.id);
      if (!st) continue;

      if (p.mode !== 'heli' && p.heliCd > 0) p.heliCd = Math.max(0, p.heliCd - dt);
      const hh = this.remoteHelis.get(p.id);
      if (hh) {
        const res = stepHeliState(G, hh, dt, { lookX: st.dlx, lookY: st.dly, moveX: st.moveX, moveY: st.moveY, sprint: st.sprint, jump: st.jump, down: st.down, fire: st.fire, alt: st.alt });
        st.dlx = 0; st.dly = 0;
        for (let i = 0; i < res.gun; i++) heliFireGun(G, hh, false);
        for (let i = 0; i < res.rockets; i++) heliFireRocket(G, hh, false);
        if (hh.time <= 0) this.endRemoteHeli(p);
      }
      if (p.mode === 'play') {
        if (p.strikeCd > 0) p.strikeCd = Math.max(0, p.strikeCd - dt);
        G.pc.updatePlayer(p, dt, st, false);
        st.reload = false;
        this.stepHostDowned(p, dt, st.giveUp);
      }
      // Step remote jet (player-controlled or auto)
      const j = this.remoteJets.get(p.id);
      if (j && j.active) {
        if (j.auto) {
          const a = j.auto;
          a.t += dt; a.x += a.dx * 80 * dt; a.z += a.dz * 80 * dt;
          j.x = a.x; j.y = 60; j.z = a.z; j.yaw = Math.atan2(-a.dx, -a.dz);
          const along = (a.x - a.tgt.x) * a.dx + (a.z - a.tgt.z) * a.dz;
          if (along > -60 && along < 20 && a.t > a.lastDrop + 0.12) {
            a.lastDrop = a.t;
            G.combat.launch('bomb', new THREE.Vector3(a.x, 58, a.z), new THREE.Vector3(a.dx * 68, -4, a.dz * 68), 'jet');
          }
          if (a.t > 7) this.remoteJets.delete(p.id);
        } else {
          const jin = { lookX: st.dlx, lookY: st.dly, moveX: st.moveX, moveY: st.moveY, sprint: st.sprint, fire: st.fire, alt: st.alt };
          st.dlx = 0; st.dly = 0;
          const res = stepJetState(G, j, dt, jin);
          if (res.dropBomb) {
            const f = res.fwd;
            const pos = new THREE.Vector3(j.x + Math.cos(j.yaw) * 1.2 * j.side, j.y - 1.5, j.z - Math.sin(j.yaw) * 1.2 * j.side);
            G.combat.launch('bomb', pos, f.clone().multiplyScalar(j.speed * 0.85).add(new THREE.Vector3(0, -4, 0)), 'jet');
            this.emitFx({ k: 'audio', id: 'bombDrop', x: j.x, y: j.y, z: j.z });
          }
          if (res.fireMissile) {
            const camPose = jetCameraPose(j, false);
            const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(camPose.rx, camPose.ry, camPose.rz, 'YXZ'));
            const cf = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
            const r = G.combat.hitscan(camPose.pos, cf, 400, 'ally');
            const f = res.fwd;
            const pos = new THREE.Vector3(j.x + Math.cos(j.yaw) * 4 * j.side, j.y - 0.8, j.z - Math.sin(j.yaw) * 4 * j.side).addScaledVector(f, 2);
            const dir = r.point.clone().sub(pos).normalize();
            G.combat.launch('missile', pos, dir.multiplyScalar(150), 'jet');
            this.emitFx({ k: 'audio', id: 'missile', x: j.x, y: j.y, z: j.z });
          }
          if (j.time <= 0) this.endRemoteJet(p, j);
        }
      }
    }

    // 2. Render any other players' active jets + gunships on the host screen
    this.syncRemoteJetVisuals(dt, this.collectJetList()); this.syncRemoteHeliVisuals(dt, this.collectHeliList());

    // 3. Broadcast snapshots at 15 Hz
    this.snapAcc += dt;
    if (this.snapAcc >= 0.066) {
      this.snapAcc = 0;
      if (this.transport && this.transport.peers.size > 0) {
        this.transport.broadcast(this.buildSnapPacket());
      } else {
        this.fxQueue.length = 0;
      }
    }

    this.updateHud();
  }

  // Called for remote downed players (host local player uses main.js updateDowned)
  stepHostDowned(p, dt, giveUp) {
    const G = this.G;
    if (!p.downed || G.over) return;
    const BLEED = G.BLEED_TIME || 10, REVIVE = G.REVIVE_TIME || 1.6, RAD = G.REVIVER_RADIUS || 30;
    p.reviverT = (p.reviverT || 0) - dt;
    if (!p.reviver || p.reviver.state !== 'alive' || p.reviverT <= 0) {
      p.reviverT = 0.5;
      let best = null, bd = RAD;
      for (const u of G.units) {
        if (u.team === 'ally' && u.state === 'alive' && u.burnT <= 0) {
          const d = Math.hypot(u.x - p.x, u.z - p.z);
          if (d < bd) { bd = d; best = u; }
        }
      }
      if (best !== p.reviver) {
        p.reviver = best;
        p.allyReviveT = 0;
        if (best) { best.objT = 0; best.path = G.world.findPath(best.x, best.z, p.x, p.z); }
      }
    }
    const r = p.reviver;
    if (r && Math.hypot(r.x - p.x, r.z - p.z) < 1.9) {
      p.allyReviveT += dt;
      if (p.allyReviveT >= REVIVE) { this.reviveFriend(p, 'An ally', true); return; }
    } else {
      p.allyReviveT = Math.max(0, (p.allyReviveT || 0) - dt);
    }

    // Check if another co-op player is actively reviving this downed player
    let friendReviving = null;
    for (const o of Object.values(G.players)) {
      if (o !== p && o.reviveTarget === p && o.reviveT > 0) { friendReviving = o; break; }
    }
    p.revivedByName = friendReviving ? friendReviving.name : (p.allyReviveT > 0 ? 'An ally' : null);

    if (p.allyReviveT <= 0 && !friendReviving) p.bleedT -= dt;
    if (giveUp) p.giveUpT += dt; else p.giveUpT = 0;
    if (p.bleedT <= 0 || p.giveUpT >= 0.8) { p.downed = false; this.respawnPlayer(p); }
  }

  // Helper for Army AI: if unit `u` is currently assigned as reviver to ANY downed player, return that player
  reviverTargetOf(u) {
    for (const p of Object.values(this.G.players)) {
      if (p.downed && (p.id === this.myId ? this.G.reviver === u : p.reviver === u)) return p;
    }
    return null;
  }

  packPlayer(p) {
    const j = p.id === this.myId ? (this.G.mode === 'jet' ? this.G.jet.s : null) : (this.remoteJets.get(p.id) || null);
    const h = p.id === this.myId ? (this.G.mode === 'heli' ? this.G.heli.s : null) : (this.remoteHelis.get(p.id) || null);
    return {
      id: p.id, slot: p.slot, name: p.name,
      x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2),
      yaw: +p.yaw.toFixed(3), pitch: +p.pitch.toFixed(3),
      hp: Math.round(p.hp), maxHp: p.maxHp || 100, alive: !!p.alive, downed: !!p.downed,
      bleedT: +p.bleedT.toFixed(2), giveUpT: +p.giveUpT.toFixed(2),
      allyReviveT: +(p.allyReviveT || 0).toFixed(2),
      revDist: p.reviver ? Math.round(Math.hypot(p.reviver.x - p.x, p.reviver.z - p.z)) : -1,
      revBy: p.revivedByName || null,
      reviveT: +(p.reviveT || 0).toFixed(2),
      revTarget: p.reviveTarget ? (p.reviveTarget.name || 'ally') : null,
      hidden: !!p.hidden, weapon: p.weapon,
      ammo: p.ammo.map(a => [Math.round(a.mag), Math.round(a.res)]),
      reloadT: +p.reloadT.toFixed(2), moving: !!p.moving, flameOn: !!p.flameOn,
      strikeCd: +p.strikeCd.toFixed(1), heliCd: +(p.heliCd || 0).toFixed(1), mode: p.mode || (p.hidden ? 'jet' : 'play'), ads: !!p.ads,
      heli: h ? { x: +h.x.toFixed(2), y: +h.y.toFixed(2), z: +h.z.toFixed(2), yaw: +h.yaw.toFixed(3), aim: +h.aim.toFixed(3), tilt: +(h.tilt || 0).toFixed(3), bank: +(h.bank || 0).toFixed(3), time: +h.time.toFixed(2), rounds: h.rounds || 0, rockets: h.rockets || 0 } : null,
      jet: j ? {
        x: +j.x.toFixed(2), y: +j.y.toFixed(2), z: +j.z.toFixed(2),
        yaw: +j.yaw.toFixed(3), pitch: +j.pitch.toFixed(3), roll: +j.roll.toFixed(3),
        speed: +j.speed.toFixed(1), time: +j.time.toFixed(2),
        bombs: j.bombs || 0, missiles: j.missiles || 0, auto: !!j.auto,
      } : null,
    };
  }

  packBuildings(forceAll = false) {
    const out = [];
    for (const b of this.G.world.buildings) {
      const sig = `${Math.round(b.hp * 2)}|${Math.round(b.heat)}|${b.burning ? 1 : 0}|${Math.round(b.fire * 20)}|${b.collapsed ? 1 : 0}`;
      if (!forceAll && this.bSyncState.get(b.id) === sig) continue;
      if (!forceAll && b.hp === b.maxHp && b.heat === 0 && !b.burning && !b.collapsed && !this.bSyncState.has(b.id)) continue;
      this.bSyncState.set(b.id, sig);
      out.push([b.id, +b.hp.toFixed(1), +b.heat.toFixed(1), b.burning ? 1 : 0, +b.fire.toFixed(2), b.collapsed ? 1 : 0]);
    }
    return out;
  }

  // v2 state that both init and snapshot packets carry
  packV2() {
    const G = this.G, W = G.world;
    return {
      tanks: G.tanks ? G.tanks.pack() : [],
      med: (W.medkits || []).map(k => [k.alive ? 1 : 0, k.temp ? 1 : 0, +k.x.toFixed(1), +k.z.toFixed(1)]),
      prog: G.prog ? { lv: G.prog.level, mxp: G.prog.matchXp } : null,
      light: +(G.light?.k || 0).toFixed(3),
      camp: G.campaign ? { en: G.campaign.enabled ? 1 : 0, d: G.campaign.district, sec: +G.campaign.secureT.toFixed(1), st: G.campaign.stage, ls: G.campaign.lastStand ? 1 : 0 } : null,
    };
  }
  applyV2(m) {
    const G = this.G, W = G.world;
    if (m.tanks && G.tanks) G.tanks.applyPacked(m.tanks);
    if (m.med && W.medkits) {
      const perm = W.medkits.filter(k => !k.temp), want = m.med.filter(r => r[1]);
      m.med.filter(r => !r[1]).forEach((r, i) => { const k = perm[i]; if (k && k.alive !== !!r[0]) { k.alive = !!r[0]; k.group.visible = k.alive; } });
      const sig = want.map(r => r[2] + ',' + r[3]).join('|');
      if (sig !== this._medSig) { // temporary drops: rebuild the client's copies
        this._medSig = sig;
        for (const k of W.medkits.filter(k => k.temp)) { G.scene.remove(k.group); W.medkits.splice(W.medkits.indexOf(k), 1); }
        for (const r of want) { const k = W.addMedkit(r[2], r[3], true); k.life = 1e9; }
      }
    }
    if (m.camp && G.campaign) { const C = G.campaign; C.enabled = !!m.camp.en; C.district = m.camp.d; C.secureT = m.camp.sec; C.stage = m.camp.st; C.lastStand = !!m.camp.ls; }
    if (m.prog && G.prog) {
      this.hostLevel = m.prog.lv; this.hostMatchXp = m.prog.mxp;
      if (this._appliedLv !== m.prog.lv) { this._appliedLv = m.prog.lv; G.prog.applyAs(m.prog.lv); }
    }
  }

  buildInitPacket(targetPeerId) {
    const G = this.G;
    return {
      t: 'init',
      yourId: targetPeerId,
      seed: G.opts.seed,
      started: this.started,
      gt: +G.t.toFixed(2),
      keepShield: G.keepShield,
      over: G.over,
      win: !!G.win,
      players: Object.values(G.players).map(p => this.packPlayer(p)),
      cps: G.world.cps.map(c => [c.owner === 'ally' ? 1 : c.owner === 'enemy' ? -1 : 0, +c.prog.toFixed(3), c.allies, c.enemies, +(c.capturedAt ?? -1).toFixed(1)]),
      orders: G.squadOrders.map(o => o ? [+o.x.toFixed(1), +o.z.toFixed(1)] : null),
      buildings: this.packBuildings(true),
      barrels: G.world.barrels.map(b => b.alive ? 1 : 0),
      restocks: G.world.restocks.map(r => +r.cd.toFixed(1)),
      v2: this.packV2(),
      units: G.units.map(u => [
        u.id, u.team === 'ally' ? 0 : 1, u.kind === 'elite' ? 1 : u.kind === 'heavy' ? 2 : 0,
        u.state === 'alive' ? 0 : u.state === 'downed' ? 1 : 2,
        +u.x.toFixed(2), +u.z.toFixed(2), +u.yaw.toFixed(2), Math.round(u.hp),
        u.burnT > 0 ? 1 : 0, u.moving ? 1 : 0, u.hitT > 0 ? 1 : 0, u.squad || 0, +(u.deadT || 0).toFixed(1), +(u.y || 0).toFixed(1),
      ]),
    };
  }

  buildSnapPacket() {
    const G = this.G;
    const events = this.fxQueue.splice(0, this.fxQueue.length);
    return {
      t: 'snap',
      gt: +G.t.toFixed(2),
      keepShield: G.keepShield,
      over: G.over,
      win: !!G.win,
      players: Object.values(G.players).map(p => this.packPlayer(p)),
      cps: G.world.cps.map(c => [c.owner === 'ally' ? 1 : c.owner === 'enemy' ? -1 : 0, +c.prog.toFixed(3), c.allies, c.enemies, +(c.capturedAt ?? -1).toFixed(1)]),
      orders: G.squadOrders.map(o => o ? [+o.x.toFixed(1), +o.z.toFixed(1)] : null),
      buildings: this.packBuildings(false),
      barrels: G.world.barrels.map(b => b.alive ? 1 : 0),
      restocks: G.world.restocks.map(r => +r.cd.toFixed(1)),
      v2: this.packV2(),
      projs: G.combat.proj.map(pr => [
        pr.kind === 'bomb' ? 1 : pr.kind === 'missile' || pr.kind === 'rocket' ? 2 : pr.kind === 'enade' ? 3 : pr.kind === 'shell' ? 4 : 0,
        +pr.pos.x.toFixed(2), +pr.pos.y.toFixed(2), +pr.pos.z.toFixed(2),
        +pr.vel.x.toFixed(1), +pr.vel.y.toFixed(1), +pr.vel.z.toFixed(1),
      ]),
      units: G.units.map(u => [
        u.id, u.team === 'ally' ? 0 : 1, u.kind === 'elite' ? 1 : u.kind === 'heavy' ? 2 : 0,
        u.state === 'alive' ? 0 : u.state === 'downed' ? 1 : 2,
        +u.x.toFixed(2), +u.z.toFixed(2), +u.yaw.toFixed(2), Math.round(u.hp),
        u.burnT > 0 ? 1 : 0, u.moving ? 1 : 0, u.hitT > 0 ? 1 : 0, u.squad || 0, +(u.deadT || 0).toFixed(1), +(u.y || 0).toFixed(1),
      ]),
      stats: G.stats,
      events,
    };
  }

  broadcastEnd(win, why) {
    if (!this.isHost) return;
    const events = this.fxQueue.splice(0, this.fxQueue.length); // e.g. the victory XP award, delivered before the end screen
    this.transport?.broadcast({ t: 'end', win, why, stats: this.G.stats, events, v2: this.packV2() });
  }

  // ============================================================================
  // Client Logic
  // ============================================================================

  handleClientMsg(msg) {
    if (!msg) return;
    if (msg.t === 'pong') { this.pingMs = Math.max(1, Math.round(performance.now() - msg.ts)); return; }
    if (msg.t === 'roster') {
      this.applyRoster(msg.roster);
      if (msg.started && !this.started) this.enterClientGame();
      return;
    }
    if (msg.t === 'start') {
      this.enterClientGame();
      return;
    }
    if (msg.t === 'init') {
      this.applyInit(msg);
      return;
    }
    if (msg.t === 'snap') {
      this.applySnap(msg);
      return;
    }
    if (msg.t === 'fx') {
      this.applyEvent(msg.ev);
      return;
    }
    if (msg.t === 'end') {
      this.G.stats = { ...this.G.stats, ...(msg.stats || {}) };
      if (msg.events) for (const ev of msg.events) this.applyEvent(ev);
      if (msg.v2) this.applyV2(msg.v2);
      this.G.endGame(msg.win, msg.why);
    }
  }

  enterClientGame() {
    if (this.started) return;
    this.started = true;
    this.G.startGame();
    $('coopHud')?.classList.remove('hidden');
    this.updateHud();
  }

  applyRoster(roster) {
    const G = this.G;
    const seen = new Set();
    for (const r of roster) {
      seen.add(r.id);
      if (!G.players[r.id]) {
        const p = r.id === this.myId ? G.player : makePlayer(r.id, r.slot);
        p.id = r.id; p.slot = r.slot; p.name = r.name; p.isCoopPlayer = true;
        G.players[r.id] = p;
      } else {
        G.players[r.id].slot = r.slot;
        G.players[r.id].name = r.name;
      }
    }
    for (const id of Object.keys(G.players)) {
      if (!seen.has(id)) delete G.players[id];
    }
    this.renderLobby();
    this.updateHud();
  }

  applyInit(msg) {
    const G = this.G;
    this.myId = msg.yourId;
    G.player.id = this.myId;
    G.t = msg.gt || 0;
    G.keepShield = !!msg.keepShield;
    this.applyPlayersPacket(msg.players, true);
    this.applyCpsPacket(msg.cps);
    this.applyOrdersPacket(msg.orders);
    this.applyBuildingsPacket(msg.buildings);
    this.applyBarrelsPacket(msg.barrels);
    this.applyRestocksPacket(msg.restocks);
    this.applyUnitsPacket(msg.units, true);
    if (msg.v2) this.applyV2(msg.v2);
    this.renderLobby();
    if (msg.started) this.enterClientGame();
    else this.setStatus(`Connected to ${this.roomCode} (${Object.keys(G.players).length}/${MAX_PLAYERS}) — waiting for host to launch…`);
  }

  applySnap(msg) {
    const G = this.G;
    if (typeof msg.gt === 'number') G.t = msg.gt;
    G.keepShield = !!msg.keepShield;
    if (msg.stats) G.stats = { ...G.stats, ...msg.stats };
    this.applyPlayersPacket(msg.players, false);
    this.applyCpsPacket(msg.cps);
    this.applyOrdersPacket(msg.orders);
    this.applyBuildingsPacket(msg.buildings);
    this.applyBarrelsPacket(msg.barrels);
    this.applyRestocksPacket(msg.restocks);
    this.applyUnitsPacket(msg.units, false);
    this.applyProjsPacket(msg.projs || []);
    if (msg.v2) this.applyV2(msg.v2);
    if (msg.events) for (const ev of msg.events) this.applyEvent(ev);
    if (msg.over && !G.over) G.endGame(msg.win, msg.win ? 'Victory!' : 'Defeat.');
  }

  applyPlayersPacket(list, snap) {
    const G = this.G;
    const seen = new Set();
    for (const d of list) {
      seen.add(d.id);
      let p = G.players[d.id];
      if (!p) {
        p = d.id === this.myId ? G.player : makePlayer(d.id, d.slot);
        p.id = d.id; p.isCoopPlayer = true;
        G.players[d.id] = p;
      }
      p.slot = d.slot;
      p.name = d.name;

      if (d.id === this.myId) {
        // Local player: smooth reconciliation on pos, authoritative gameplay state from host
        const dist = Math.hypot(d.x - p.x, d.z - p.z);
        if (snap || dist > 3.2 || p.mode === 'jet' || d.downed) {
          p.x = d.x; p.y = d.y; p.z = d.z;
        } else if (dist > 0.25) {
          p.x = lerp(p.x, d.x, 0.35);
          p.z = lerp(p.z, d.z, 0.35);
          p.y = lerp(p.y, d.y, 0.4);
        }
        const wasDown = p.downed;
        p.hp = d.hp; if (d.maxHp) p.maxHp = d.maxHp;
        p.alive = d.alive;
        p.downed = d.downed;
        p.bleedT = d.bleedT;
        p.giveUpT = d.giveUpT;
        p.allyReviveT = d.allyReviveT;
        p.reviveT = d.reviveT;
        p.revTargetName = d.revTarget;
        p.hidden = d.hidden;
        if (this.localReloadHint <= 0) p.reloadT = d.reloadT;
        p.strikeCd = d.strikeCd; p.heliCd = d.heliCd || 0;
        if (d.ammo) d.ammo.forEach((pair, i) => { if (p.ammo[i]) { p.ammo[i].mag = pair[0]; p.ammo[i].res = pair[1]; } });

        // Mode switch (soldier <-> jet)
        const prevMode = G.mode;
        if (d.mode === 'jet' && d.jet && !d.jet.auto) {
          if (prevMode !== 'jet') {
            G.mode = 'jet';
            G.jet.mesh.visible = !G.jet.cockpit;
            G.jet.reticle.visible = true;
            G.hud.setJet(true);
            Object.assign(G.jet.s, d.jet);
          } else {
            // Smoothly blend jet pose from host
            const s = G.jet.s;
            s.x = lerp(s.x, d.jet.x, 0.45);
            s.y = lerp(s.y, d.jet.y, 0.45);
            s.z = lerp(s.z, d.jet.z, 0.45);
            s.yaw = lerpAngle(s.yaw, d.jet.yaw, 0.5);
            s.pitch = lerp(s.pitch, d.jet.pitch, 0.5);
            s.roll = lerp(s.roll, d.jet.roll, 0.5);
            s.speed = d.jet.speed;
            s.time = d.jet.time;
            s.bombs = d.jet.bombs;
            s.missiles = d.jet.missiles;
          }
        } else if (prevMode === 'jet') {
          G.mode = 'play';
          G.jet.mesh.visible = false;
          G.jet.reticle.visible = false;
          G.audio.jetEngine(0);
          G.hud.setJet(false);
        }
        // gunship (host-authoritative pose; we only predict the look direction)
        if (d.mode === 'heli' && d.heli) {
          const s = G.heli.s;
          if (G.mode !== 'heli') { G.mode = 'heli'; Object.assign(s, d.heli, { rotor: 0 }); G.heli.mesh.visible = true; G.hud.setHeli(true); }
          else { s.x = lerp(s.x, d.heli.x, 0.45); s.y = lerp(s.y, d.heli.y, 0.45); s.z = lerp(s.z, d.heli.z, 0.45); s.tilt = d.heli.tilt; s.bank = d.heli.bank; s.time = d.heli.time; s.rounds = d.heli.rounds; s.rockets = d.heli.rockets;
            if (Math.abs(Math.atan2(Math.sin(s.yaw - d.heli.yaw), Math.cos(s.yaw - d.heli.yaw))) > 0.35) s.yaw = d.heli.yaw; if (Math.abs(s.aim - d.heli.aim) > 0.35) s.aim = d.heli.aim; }
        } else if (G.mode === 'heli') { G.mode = 'play'; G.heli.mesh.visible = false; G.audio.heliRotor(0); G.hud.setHeli(false); }
        p.mode = d.mode;
        p.jet = d.jet; p.heli = d.heli;

        if (!wasDown && d.downed) $('dead')?.classList.remove('hidden');
        if (wasDown && !d.downed) $('dead')?.classList.add('hidden');
        if (d.downed) {
          const dm = $('deadMsg');
          if (dm) {
            dm.innerHTML = d.revBy
              ? `${d.revBy} is reviving you… <b>${Math.round((d.allyReviveT / (G.REVIVE_TIME || 1.6)) * 100)}%</b>`
              : (d.revDist >= 0 ? `An ally is coming to revive you (${d.revDist}m)` : 'No allies nearby — teammates can hold E to revive you');
          }
          $('bleedFill').style.width = (d.bleedT / (G.BLEED_TIME || 10) * 100) + '%';
          $('bleedNum').textContent = Math.max(0, d.bleedT).toFixed(1) + 's';
          $('giveUp').style.setProperty('--g', Math.min(1, d.giveUpT / 0.8));
          $('respawnAt').textContent = G.respawnPoint().name;
        }
      } else {
        // Remote player: store interpolation target
        p.hp = d.hp; if (d.maxHp) p.maxHp = d.maxHp; p.alive = d.alive; p.downed = d.downed; p.bleedT = d.bleedT;
        p.hidden = d.hidden; p.weapon = d.weapon; p.moving = d.moving; p.flameOn = d.flameOn;
        p.mode = d.mode; p.jet = d.jet; p.heli = d.heli; p.ads = !!d.ads;
        if (snap || !this.remoteInterp.has(d.id)) {
          p.x = d.x; p.y = d.y; p.z = d.z; p.yaw = d.yaw; p.pitch = d.pitch;
          this.remoteInterp.set(d.id, { tx: d.x, ty: d.y, tz: d.z, tyaw: d.yaw, tpitch: d.pitch });
        } else {
          const it = this.remoteInterp.get(d.id);
          it.tx = d.x; it.ty = d.y; it.tz = d.z; it.tyaw = d.yaw; it.tpitch = d.pitch;
        }
      }
    }
    for (const id of Object.keys(G.players)) {
      if (!seen.has(id) && id !== this.myId) {
        delete G.players[id];
        this.remoteInterp.delete(id);
      }
    }
  }

  applyCpsPacket(list) {
    if (!list) return;
    const cps = this.G.world.cps;
    list.forEach((arr, i) => {
      const c = cps[i]; if (!c) return;
      const newOwner = arr[0] > 0 ? 'ally' : arr[0] < 0 ? 'enemy' : 'neutral';
      const changed = c.owner !== newOwner;
      c.owner = newOwner;
      c.prog = arr[1];
      c.allies = arr[2];
      c.enemies = arr[3];
      c.capturedAt = arr[4] >= 0 ? arr[4] : undefined;
      if (changed) this.G.world.colorCP(c);
    });
  }

  applyOrdersPacket(orders) {
    if (!orders) return;
    this.G.squadOrders = orders.map(o => o ? { x: o[0], z: o[1], t: this.G.t } : null);
  }

  applyBuildingsPacket(list) {
    if (!list) return;
    const G = this.G, B = G.world.buildings;
    for (const [id, hp, heat, burning, fire, collapsed] of list) {
      const b = B[id];
      if (!b) continue;
      b.hp = hp;
      b.heat = heat;
      b.fire = fire;
      b.char = Math.max(b.char, Math.min(1, 1.15 - b.hp / b.maxHp));
      if (burning && !b.burning && !b.collapsed) { b.burning = true; b.fire = Math.max(b.fire || 0, fire || 0.35); G.stats.ignited++; if (b.isKeep) G.msg('THE KEEP IS ON FIRE!', 'big'); } else if (!burning && b.burning) { b.burning = false; }
      if (collapsed && !b.collapsed) collapse(G, b);
    }
  }

  applyBarrelsPacket(list) {
    if (!list) return;
    const B = this.G.world.barrels;
    for (let i = 0; i < list.length && i < B.length; i++) {
      const alive = !!list[i];
      if (B[i].alive !== alive) {
        B[i].alive = alive;
        B[i].mesh.visible = alive;
      }
    }
  }

  applyRestocksPacket(list) {
    if (!list) return;
    const R = this.G.world.restocks;
    for (let i = 0; i < list.length && i < R.length; i++) {
      R[i].cd = list[i];
      R[i].beam.material.opacity = R[i].cd > 0 ? 0.05 : 0.2 + Math.sin(this.G.t * 3) * 0.08;
      R[i].beam.visible = true;
    }
  }

  applyUnitsPacket(list, snap) {
    if (!list) return;
    const G = this.G;
    const seen = new Set();
    const nextUnits = [];
    for (const d of list) {
      const [id, tm, kd, st, x, z, yaw, hp, burn, mv, hit, squad, deadT, uy] = d;
      seen.add(id);
      let u = this.unitMap.get(id);
      const team = tm === 0 ? 'ally' : 'enemy';
      const kind = kd === 1 ? 'elite' : kd === 2 ? 'heavy' : 'rifle';
      const state = st === 0 ? 'alive' : st === 1 ? 'downed' : 'dead';
      if (!u) {
        u = makeUnit(team, x, z, 'assault', -1, squad, kind);
        u.id = id;
        u._tx = x; u._tz = z; u._tyaw = yaw;
        this.unitMap.set(id, u);
      }
      if (snap) {
        u.x = x; u.z = z; u.yaw = yaw;
      }
      u._tx = x; u._tz = z; u._tyaw = yaw;
      u.team = team; u.kind = kind; u.state = state; u.hp = hp;
      u.burnT = burn ? 1 : 0; u.moving = !!mv; u.hitT = hit ? 0.08 : 0;
      u.squad = squad; u.deadT = deadT; u.y = uy || 0;
      nextUnits.push(u);
    }
    for (const id of this.unitMap.keys()) if (!seen.has(id)) this.unitMap.delete(id);
    G.units = nextUnits;
  }

  projMesh(kd) {
    const C = this.G.combat;
    if (kd === 1) return new THREE.Mesh(C.bombGeo, C.bombMat);
    if (kd === 2) return C.misProto.clone();
    if (kd === 4) return new THREE.Mesh(C.shellGeo || (C.shellGeo = new THREE.CapsuleGeometry(0.16, 0.7, 3, 6).rotateX(Math.PI / 2)), C.shellMat || (C.shellMat = new THREE.MeshBasicMaterial({ color: 0xffb060 })));
    return new THREE.Mesh(C.nadeGeo, C.nadeMat);
  }
  applyProjsPacket(list) {
    const G = this.G;
    while (this.clientProjs.length > list.length) { const p = this.clientProjs.pop(); G.scene.remove(p.mesh); }
    for (let i = 0; i < list.length; i++) {
      const [kd, x, y, z, vx, vy, vz] = list[i];
      let p = this.clientProjs[i];
      if (!p || p.kind !== kd) {
        if (p) G.scene.remove(p.mesh);
        p = this.clientProjs[i] = { kind: kd, pos: new THREE.Vector3(), vel: new THREE.Vector3(), mesh: this.projMesh(kd), trail: 0 };
        G.scene.add(p.mesh);
      }
      p.pos.set(x, y, z);
      p.vel.set(vx, vy, vz);
      p.mesh.position.copy(p.pos);
      if (kd === 1 || kd === 2 || kd === 4) p.mesh.lookAt(x + vx, y + vy, z + vz);
    }
  }

  applyEvent(ev) {
    if (!ev) return;
    const G = this.G;
    switch (ev.k) {
      case 'tracer':
        G.fx.tracer(new THREE.Vector3(ev.ax, ev.ay, ev.az), new THREE.Vector3(ev.bx, ev.by, ev.bz), ev.col, ev.dur || 0.05);
        break;
      case 'muzzle': {
        const p = new THREE.Vector3(ev.x, ev.y, ev.z);
        G.fx.muzzle(p, new THREE.Vector3(ev.dx, ev.dy, ev.dz), !!ev.big);
        if (ev.by !== this.myId) G.audio.distantShot(G.camera.position.distanceTo(p));
        break;
      }
      case 'flame':
        G.fx.flame(new THREE.Vector3(ev.x, ev.y, ev.z), new THREE.Vector3(ev.dx, ev.dy, ev.dz), ev.r || 14);
        break;
      case 'blood':
        G.fx.blood(new THREE.Vector3(ev.x, ev.y, ev.z));
        break;
      case 'hit':
        G.fx.hit(new THREE.Vector3(ev.x, ev.y, ev.z), undefined, ev.n || 4);
        break;
      case 'explode': {
        const p = new THREE.Vector3(ev.x, ev.y, ev.z);
        G.fx.explosion(p, ev.sc || 1);
        G.audio.explosion(ev.sc || 1, G.camera.position.distanceTo(p));
        G.world.blastProps?.(ev.x, ev.z, (ev.r || 7) * 0.9);
        break;
      }
      case 'audio': {
        const d = G.camera.position.distanceTo(new THREE.Vector3(ev.x || 0, ev.y || 0, ev.z || 0));
        if (ev.id === 'bombDrop' && d < 260) G.audio.bombDrop();
        else if (ev.id === 'missile' && d < 260) G.audio.missile();
        break;
      }
      case 'ushot': { // AI soldier gunfire (host -> clients)
        const a = new THREE.Vector3(ev.ax, ev.ay, ev.az), b = new THREE.Vector3(ev.bx, ev.by, ev.bz);
        G.fx.tracer(a, b, ev.a ? [0.6, 0.85, 1] : [1, 0.55, 0.3], 0.06); G.fx.muzzle(a, b.clone().sub(a).normalize());
        G.audio.distantShot(G.camera.position.distanceTo(a));
        break;
      }
      case 'barrage': G.combat.barrageFromEvent(ev); break;
      case 'cannon': { const t = G.tanks?.list.find(o => o.id === ev.id); if (t) G.tanks.fireFx(t); break; }
      case 'xp': G.prog?.add(ev.n, ev.why, true); break;
      case 'hitmark':
        G.hud.hitmark(!!ev.head);
        G.audio.hitmark();
        break;
      case 'hurt':
        G.hud.hurt(ev.dmg || 10);
        G.audio.hurt();
        break;
      case 'down':
        G.player.alive = false; G.player.downed = true;
        G.audio.play('allyDown', 0.8);
        $('dead')?.classList.remove('hidden');
        break;
      case 'revived':
        $('dead')?.classList.add('hidden');
        G.audio.revive();
        G.msg(`${ev.by || 'A teammate'} revived you!`, 'good');
        break;
      case 'respawn':
        $('dead')?.classList.add('hidden');
        G.player.x = ev.x; G.player.z = ev.z; G.player.y = 0;
        G.msg(`Respawned at ${ev.cp || 'checkpoint'}`, 'small');
        break;
      case 'msg':
        G.msg(ev.text, ev.kind || 'small');
        break;
    }
  }

  // Called once per frame in step() when this tab is a client
  stepClient(dt, inp) {
    this._lastStepMs = performance.now();
    const G = this.G, p = G.player;
    this.localReloadHint = Math.max(0, this.localReloadHint - dt);

    // 1. Immediate local aim + lightweight movement prediction
    if (G.mode === 'play' && p.alive) {
      p.yaw -= inp.lookX;
      p.pitch = clamp(p.pitch - inp.lookY, -1.45, 1.45);
      p.ads = !!inp.ads; p.adsK = adsApproach(p.adsK || 0, p.ads ? 1 : 0, dt);
      const sprint = inp.sprint && inp.moveY > 0 && !inp.fire && !p.ads, sp = (sprint ? 10 : 6.5) * (1 - 0.45 * p.adsK);
      const f = inp.moveY, s = inp.moveX, sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
      let vx = (-sy * f + cy * s), vz = (-cy * f - sy * s);
      const l = Math.hypot(vx, vz); if (l > 1) { vx /= l; vz /= l; }
      p.moving = l > 0.1;
      [p.x, p.z] = G.world.pushOut(p.x + vx * sp * dt, p.z + vz * sp * dt, 0.45, p.y + 0.5);
      if (inp.jump && p.grounded) { p.vy = 7; p.grounded = false; }
      p.vy -= 20 * dt; p.y += p.vy * dt; if (p.y <= 0) { p.y = 0; p.vy = 0; p.grounded = true; }
      p.bob += dt * (p.moving ? (sprint ? 13 : 9) : 0);
      if (p.moving && p.grounded) { p.stepT = (p.stepT || 0) - dt; if (p.stepT <= 0) { p.stepT = sprint ? 0.31 : 0.44; G.audio.play('step', 0.22); } }
      p.recoil = Math.max(0, p.recoil - dt * 8);

      // Local immediate weapon feedback (host remains authoritative on hits/ammo)
      p.fireT -= dt;
      const w = WEAPONS[p.weapon], a = p.ammo[p.weapon];
      p.flameOn = false;
      if (inp.fire && p.reloadT <= 0 && !G.nearDownedReviving && a.mag > 0) {
        if (w.id === 'flame') {
          p.flameOn = true;
          const m = G.pc.muzzlePos().clone();
          G.fx.flame(m, aimDir(p).clone(), w.range);
          p.recoil = 0.15;
        } else if (p.fireT <= 0) {
          p.fireT = w.rof;
          if (w.id === 'rifle') { G.audio.rifle(); p.recoil = Math.min(1, p.recoil + 0.35); G.muzzleT = 0.05; }
          else { G.audio.launcher(); G.muzzleT = 0.07; p.recoil = 1; }
        }
      }
      G.audio.loop('flame', p.flameOn ? 1 : 0);
    } else if (G.mode === 'jet') {
      // Smooth local jet preview between snaps
      const s = G.jet.s;
      s.yaw -= inp.lookX + inp.moveX * 1.1 * dt;
      s.pitch = clamp(s.pitch - inp.lookY - inp.moveY * 0.9 * dt, -0.75, 0.45);
      const cp = Math.cos(s.pitch);
      const fx = -Math.sin(s.yaw) * cp, fy = Math.sin(s.pitch), fz = -Math.cos(s.yaw) * cp;
      s.x += fx * s.speed * dt; s.y = clamp(s.y + fy * s.speed * dt, 24, 160); s.z += fz * s.speed * dt;
      G.jet.mesh.position.set(s.x, s.y, s.z);
      G.jet.mesh.rotation.set(s.pitch, s.yaw, s.roll, 'YXZ');
      G.audio.jetEngine(1, (s.speed - 50) / 35, G.jet.mesh.position);
      const vy = fy * s.speed * 0.85 - 4, g = 26, y0 = s.y - 1.5, T = (vy + Math.sqrt(Math.max(0, vy * vy + 2 * g * y0))) / g;
      G.jet.reticle.position.set(s.x + fx * s.speed * 0.85 * T, 0.3, s.z + fz * s.speed * 0.85 * T);
      if (Math.random() < dt * 25) G.fx.smk.spawn(s.x - fx * 8, s.y - fy * 8, s.z - fz * 8, 0, 0, 0, 0.8, 0.8, 2.5, [0.6, 0.6, 0.62, 0.25], [0.6, 0.6, 0.62, 0]);
    } else if (G.mode === 'heli') {
      // gunship: look is predicted locally (the host replays the same deltas), pose comes from snapshots
      const s = G.heli.s; s.yaw -= inp.lookX * 0.85; s.aim = clamp(s.aim - inp.lookY * 0.85, -1.3, 0.22); s.rotor += dt * 30;
      poseHeliMesh(G.heli.mesh, s); G.audio.heliRotor(1, G.heli.mesh.position); if (inp.fire) G.audio.minigun();
      G.audio.loop('flame', 0);
    } else {
      G.audio.loop('flame', 0);
    }

    // 2. Accumulate look deltas & send inputs to host (~30 Hz, or immediately on edge change)
    this.pendingLookX += inp.lookX;
    this.pendingLookY += inp.lookY;
    const btnSig = `${inp.fire ? 1 : 0}${inp.alt ? 1 : 0}${inp.use ? 1 : 0}${p.weapon}${inp.jump ? 1 : 0}`;
    const edge = btnSig !== this.lastSendButtons;
    this.inpAcc += dt;
    if (this.inpAcc >= 0.032 || edge || inp.reload) {
      this.inpAcc = 0;
      this.lastSendButtons = btnSig;
      const gu = p.downed && (G.keys.has('Space') || G.testGiveUp);
      this.transport?.sendHost({
        t: 'inp',
        mx: +inp.moveX.toFixed(2), my: +inp.moveY.toFixed(2),
        yaw: +p.yaw.toFixed(4), pitch: +p.pitch.toFixed(4),
        dlx: +this.pendingLookX.toFixed(4), dly: +this.pendingLookY.toFixed(4),
        sp: !!inp.sprint, jp: !!inp.jump, dn: !!inp.down, fi: !!inp.fire, al: !!(inp.alt || inp.ads),
        us: !!inp.use, rl: !!inp.reload, gu: !!gu, wp: p.weapon,
      });
      this.pendingLookX = 0;
      this.pendingLookY = 0;
    }

    // 3. Ping every 2s
    this.pingAcc += dt;
    if (this.pingAcc >= 2) {
      this.pingAcc = 0;
      this.transport?.sendHost({ t: 'ping', ts: performance.now() });
    }

    // 4. Interpolate units, remote players, visual projectiles, visual-only buildings, and remote jets
    const alpha = Math.min(1, dt * 14);
    for (const u of G.units) {
      if (u._tx !== undefined) {
        u.x = lerp(u.x, u._tx, alpha);
        u.z = lerp(u.z, u._tz, alpha);
        u.yaw = lerpAngle(u.yaw, u._tyaw, alpha);
      }
      if (u.moving && u.state === 'alive') u.walk += dt * 9;
      if (u.hitT > 0) u.hitT -= dt;
      if (u.state === 'dead') u.deadT += dt;
    }
    for (const op of Object.values(G.players)) {
      if (op.id === this.myId) continue;
      const it = this.remoteInterp.get(op.id);
      if (it) {
        op.x = lerp(op.x, it.tx, alpha);
        op.y = lerp(op.y, it.ty, alpha);
        op.z = lerp(op.z, it.tz, alpha);
        op.yaw = lerpAngle(op.yaw, it.tyaw, alpha);
        op.pitch = lerp(op.pitch, it.tpitch, alpha);
      }
      if (op.moving && op.alive) op.bob += dt * 9;
    }
    for (const pr of this.clientProjs) {
      pr.pos.addScaledVector(pr.vel, dt);
      pr.mesh.position.copy(pr.pos);
      if (pr.kind === 2) { G.fx.smk.spawn(pr.pos.x, pr.pos.y, pr.pos.z, 0, 0.3, 0, 2.2, 1.0, 3.2, [0.95, 0.93, 0.9, 0.55], [0.7, 0.7, 0.7, 0]); G.fx.add.spawn(pr.pos.x, pr.pos.y, pr.pos.z, 0, 0, 0, 0.18, 1.8, 0.6, [1, 0.9, 0.5, 1], [1, 0.35, 0, 0]); }
      else if (pr.kind === 4) { G.fx.add.spawn(pr.pos.x, pr.pos.y, pr.pos.z, 0, 0, 0, 0.15, 0.9, 0.3, [1, 0.8, 0.4, 1], [1, 0.3, 0, 0]); }
      else { pr.trail += dt; if (pr.trail > 0.04) { pr.trail = 0; G.fx.smk.spawn(pr.pos.x, pr.pos.y, pr.pos.z, 0, 0.3, 0, 0.8, 0.25, 0.8, [0.5, 0.5, 0.5, 0.5], [0.5, 0.5, 0.5, 0]); } }
    }

    updateBuildings(G, dt, true);
    for (const c of G.world.cps) {
      c.flag.rotation.y = Math.sin(G.t * 2 + c.id) * 0.3;
      c.flag.position.y = 3 + Math.abs(c.prog) * 5;
      c.ring.rotation.y += dt * (c.contested ? 2 : 0.3);
    }

    // Local CP & nearDowned hint for client HUD
    G.playerCP = null;
    if (G.mode === 'play' && p.alive) {
      for (const c of G.world.cps) if (Math.hypot(p.x - c.x, p.z - c.z) < c.r) { G.playerCP = c; break; }
    }
    let best = null, bd = 2.8;
    for (const o of Object.values(G.players)) {
      if (o.id !== this.myId && o.downed) { const d = Math.hypot(o.x - p.x, o.z - p.z); if (d < bd) { bd = d; best = o; } }
    }
    for (const u of G.units) {
      if (u.team === 'ally' && u.state === 'downed') { const d = Math.hypot(u.x - p.x, u.z - p.z); if (d < bd) { bd = d; best = u; } }
    }
    G.nearDowned = best;
    G.nearDownedReviving = !!(best && inp.use);

    this.syncRemoteJetVisuals(dt, this.collectJetList()); this.syncRemoteHeliVisuals(dt, this.collectHeliList());
    this.updateHud();
  }

  // Triggered when client requests reload / airstrike / squad order
  clientReload() {
    const p = this.G.player, w = WEAPONS[p.weapon], a = p.ammo[p.weapon];
    if (p.reloadT > 0 || a.mag >= w.mag || a.res <= 0) return;
    p.reloadT = w.reload;
    this.localReloadHint = 0.25;
    this.G.audio.reload();
    this.transport?.sendHost({ t: 'inp', mx: 0, my: 0, yaw: p.yaw, pitch: p.pitch, dlx: 0, dly: 0, rl: true, wp: p.weapon });
  }
  clientSwitchWeapon(i) {
    const p = this.G.player;
    if (i === p.weapon || i < 0 || i > 2) return;
    p.weapon = i; p.reloadT = 0; p.fireT = 0.25;
    this.G.hud.weaponChanged();
    this.transport?.sendHost({ t: 'inp', mx: 0, my: 0, yaw: p.yaw, pitch: p.pitch, dlx: 0, dly: 0, wp: i });
  }
  clientToggleStrike() { this.transport?.sendHost({ t: 'strike' }); }
  clientToggleHeli() { this.transport?.sendHost({ t: 'heli' }); }
  clientOrder(sel, x, z) { this.transport?.sendHost({ t: 'order', sel, x, z }); }
  clientClearOrders(sel) { this.transport?.sendHost({ t: 'order', sel, clear: true }); }

  // ============================================================================
  // Shared Rendering & HUD Helpers (Host + Client)
  // ============================================================================

  collectJetList() {
    const list = [];
    for (const p of Object.values(this.G.players)) {
      if (p.id === this.myId) continue;
      const j = this.isHost ? this.remoteJets.get(p.id) : p.jet;
      if (j && (this.isHost ? j.active : (p.mode === 'jet' || j.auto))) list.push([p.id, j]);
    }
    return list;
  }

  syncRemoteJetVisuals(dt, list) {
    const seen = new Set();
    const a = Math.min(1, dt * 16);
    for (const [id, j] of list) {
      seen.add(id);
      let rj = this.remoteJetMeshes.get(id);
      if (!rj) {
        const mesh = buildJetMesh();
        this.G.scene.add(mesh);
        rj = { mesh, x: j.x, y: j.y, z: j.z, yaw: j.yaw, pitch: j.pitch, roll: j.roll };
        this.remoteJetMeshes.set(id, rj);
      }
      rj.x = lerp(rj.x, j.x, a);
      rj.y = lerp(rj.y, j.y, a);
      rj.z = lerp(rj.z, j.z, a);
      rj.yaw = lerpAngle(rj.yaw, j.yaw, a);
      rj.pitch = lerp(rj.pitch, j.pitch, a);
      rj.roll = lerp(rj.roll, j.roll, a);
      rj.mesh.visible = true;
      rj.mesh.position.set(rj.x, rj.y, rj.z);
      rj.mesh.rotation.set(rj.pitch, rj.yaw, rj.roll, 'YXZ');
      if (rj.mesh.userData.glow) rj.mesh.userData.glow.scale.setScalar(0.9 + Math.random() * 0.3);
      if (Math.random() < dt * 20) {
        const cp = Math.cos(rj.pitch);
        const fx = -Math.sin(rj.yaw) * cp, fy = Math.sin(rj.pitch), fz = -Math.cos(rj.yaw) * cp;
        this.G.fx.smk.spawn(rj.x - fx * 8, rj.y - fy * 8, rj.z - fz * 8, 0, 0, 0, 0.8, 0.8, 2.5, [0.6, 0.6, 0.62, 0.22], [0.6, 0.6, 0.62, 0]);
      }
    }
    for (const [id, rj] of this.remoteJetMeshes.entries()) {
      if (!seen.has(id)) { this.G.scene.remove(rj.mesh); this.remoteJetMeshes.delete(id); }
    }
  }

  // Returns SoldierRenderer-compatible units for all OTHER co-op players (drawn in 'friend' palette)
  remoteSoldierUnits() {
    if (!this.active || !this.started) return [];
    const out = [];
    let idx = 0;
    for (const p of Object.values(this.G.players)) {
      if (p.id === this.myId || p.hidden) continue;
      let u = this.remoteSoldierPool[idx];
      if (!u) u = this.remoteSoldierPool[idx] = { id: 90000 + idx, team: 'friend', kind: 'rifle', burnT: 0, hitT: 0, deadT: 0 };
      idx++;
      u.team = 'friend';
      u.slot = p.slot;
      u.markColor = SLOT_HEX[p.slot % SLOT_HEX.length];
      u.state = p.downed ? 'downed' : p.alive ? 'alive' : 'dead';
      u.x = p.x; u.y = p.y; u.z = p.z; u.yaw = p.yaw;
      u.moving = !!p.moving;
      u.walk = (p.bob || 0) * 1.4;
      out.push(u);
    }
    return out;
  }

  updateHud() {
    if (!this.active) return;
    const players = Object.values(this.G.players).sort((a, b) => a.slot - b.slot);
    const pill = $('coopPill');
    if (pill) {
      const roleTxt = this.isHost ? 'CO-OP HOST' : 'CO-OP';
      const pingTxt = this.isClient && this.pingMs ? ` · ${this.pingMs}ms` : '';
      const lv = this.isHost ? this.G.prog?.level : this.hostLevel;
      pill.textContent = `${roleTxt} · ${this.roomCode} · ${players.length}/${MAX_PLAYERS}${lv ? ` · SQUAD LV ${lv}` : ''}${pingTxt}`;
    }
    const team = $('coopTeam');
    if (team) {
      team.innerHTML = players.map(p => {
        const col = SLOT_COLORS[p.slot % SLOT_COLORS.length];
        const me = p.id === this.myId ? ' (You)' : '';
        const st = p.mode === 'jet' ? '<span class="st jet">✈ JET</span>'
          : p.downed ? `<span class="st down">DOWN ${Math.max(0, p.bleedT).toFixed(0)}s</span>`
          : `<span class="st">${Math.max(0, Math.ceil(p.hp))} HP</span>`;
        return `<div class="cp-row"><span class="dot" style="background:${col}"></span><b>${p.name}${me}</b>${st}</div>`;
      }).join('');
    }
  }
}

function lerpAngle(a, b, t) {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
}
