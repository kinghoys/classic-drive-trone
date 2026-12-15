// Authoritative Multiplayer Netcode Client:
// 1. Client-Side Prediction & Input History Replay (Server Reconciliation)
// 2. 100ms Entity Interpolation Buffer for Smooth Remote Rivals & Bots
// 3. Dead Reckoning Extrapolation & Ping / RTT Probe
import { GRID_DIRS } from "./tronGridArena.js";

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

export class ArenaNetClient {
  constructor() {
    this.ws = null;
    this.status = "offline"; // "offline" | "connecting" | "online" | "error"
    this.slotId = 0;
    this.humans = 1;
    this.pingMs = 0;
    this.serverOffsetMs = 0;
    this.lastReconcileErrCm = 0;

    this.INTERP_DELAY_MS = 100;
    this.MAX_EXTRAP_SEC = 0.12;

    this.inputSeq = 0;
    this.sendAccum = 0;
    this.prevEdgeSig = "";
    this.pendingInputs = []; // { seq, dt, input }
    this.snapshotBuffer = [];
    this.netEvents = [];
    this.pingTimer = null;
    this.onStatusChange = null;
  }

  _setStatus(s) {
    if (this.status === s) return;
    this.status = s;
    if (this.onStatusChange) this.onStatusChange(s);
  }

  connect(url, colorHex = "#00f0ff") {
    this.disconnect();
    const targetUrl =
      url ||
      (typeof window !== "undefined" && window.location && window.location.protocol.startsWith("http")
        ? `${window.location.protocol === "https:" ? "wss" : "ws"}://${window.location.hostname}:${window.location.port === "4181" ? "4181" : "4181"}/ws`
        : "ws://127.0.0.1:4181/ws");

    this._setStatus("connecting");
    try {
      const ws = new WebSocket(targetUrl);
      this.ws = ws;

      ws.addEventListener("open", () => {
        this._send({ type: "color", colorHex });
        this._sendPing();
        this.pingTimer = setInterval(() => this._sendPing(), 1500);
      });

      ws.addEventListener("message", (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.type === "welcome") {
          this.slotId = Number(msg.slotId) || 0;
          this.humans = Number(msg.humanCount) || 1;
          this.serverOffsetMs = (Number(msg.serverTime) || Date.now()) - Date.now();
          this.pendingInputs.length = 0;
          this.snapshotBuffer.length = 0;
          this._setStatus("online");
        } else if (msg.type === "pong") {
          const rtt = Math.max(1, Date.now() - Number(msg.clientTime || Date.now()));
          this.pingMs = Math.round(this.pingMs ? this.pingMs * 0.6 + rtt * 0.4 : rtt);
          this.serverOffsetMs = Number(msg.serverTime) + rtt * 0.5 - Date.now();
        } else if (msg.type === "snap") {
          this._onSnapshot(msg);
        } else if (msg.type === "full") {
          this._setStatus("error");
          this.disconnect();
        }
      });

      ws.addEventListener("close", () => {
        if (this.status !== "offline") this.disconnect();
      });

      ws.addEventListener("error", () => {
        this._setStatus("error");
      });
    } catch {
      this._setStatus("error");
    }
  }

  disconnect() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // Ignore close error
      }
      this.ws = null;
    }
    this.pendingInputs.length = 0;
    this.snapshotBuffer.length = 0;
    this.netEvents.length = 0;
    this._setStatus("offline");
  }

  _send(obj) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify(obj));
    } catch {
      // Ignore send error on closing socket
    }
  }

  _sendPing() {
    this._send({ type: "ping", clientTime: Date.now() });
  }

  sendReset() {
    this.pendingInputs.length = 0;
    this._send({ type: "reset" });
  }

  sendColor(colorHex) {
    this._send({ type: "color", colorHex });
  }

  _onSnapshot(snap) {
    this.humans = snap.humans || 1;
    this.snapshotBuffer.push(snap);
    if (this.snapshotBuffer.length > 24) this.snapshotBuffer.shift();
    if (Array.isArray(snap.events) && snap.events.length > 0) {
      for (let i = 0; i < snap.events.length; i++) {
        this.netEvents.push(snap.events[i]);
      }
    }
    this._latestSnap = snap;
  }

  // Client-Side Prediction (120 Hz fixed step) + Network Input Dispatch
  stepPredictedInput(dt, rawInput, gridArena) {
    if (this.status !== "online" || !gridArena || !gridArena.active) return;

    gridArena.localSlotId = this.slotId;
    const seq = ++this.inputSeq;
    const packetInput = {
      seq,
      left: Boolean(rawInput.left),
      right: Boolean(rawInput.right),
      throttle: Boolean(rawInput.throttle),
      brake: Boolean(rawInput.brake),
      flip: Boolean(rawInput.flip),
      handbrake: Boolean(rawInput.handbrake),
    };

    // Predict local rider immediately!
    gridArena.predictLocalStep(dt, packetInput, this.slotId);
    this.pendingInputs.push({ seq, dt, input: packetInput });
    if (this.pendingInputs.length > 120) this.pendingInputs.shift();

    // Send input packet on state edges immediately or at ~60 Hz
    const edgeSig = `${packetInput.left}|${packetInput.right}|${packetInput.flip}|${packetInput.handbrake}`;
    const hasEdge = edgeSig !== this.prevEdgeSig;
    this.prevEdgeSig = edgeSig;
    this.sendAccum += dt;

    if (hasEdge || this.sendAccum >= 1 / 60) {
      this.sendAccum = 0;
      this._send({ type: "input", ...packetInput });
    }
  }

  // Reconcile Server Snapshot + Apply 100ms Entity Interpolation to Remote Players & Bots
  syncArenaState(gridArena) {
    if (this.status !== "online" || !gridArena || !this._latestSnap) return;

    const latest = this._latestSnap;
    this._latestSnap = null;
    gridArena.localSlotId = this.slotId;
    gridArena.round = latest.round;
    gridArena.roundState = latest.roundState;
    gridArena.statusBanner = latest.statusBanner;
    gridArena.takedowns = latest.takedowns;

    const localBefore = gridArena.riders[this.slotId];
    const predX = localBefore ? localBefore.x : 0;
    const predZ = localBefore ? localBefore.z : 0;

    // 1. Server Reconciliation for Local Player
    const srvLocal = latest.riders.find((r) => r.id === this.slotId);
    if (srvLocal && localBefore) {
      const ackSeq = srvLocal.lastAckSeq || 0;
      this.pendingInputs = this.pendingInputs.filter((item) => item.seq > ackSeq);

      // Copy authoritative state onto local rider
      const d = GRID_DIRS[srvLocal.dirIdx] || GRID_DIRS[0];
      localBefore.x = srvLocal.x;
      localBefore.y = srvLocal.y;
      localBefore.z = srvLocal.z;
      localBefore.dirIdx = srvLocal.dirIdx;
      localBefore.yaw = srvLocal.yaw;
      localBefore.fx = d.fx;
      localBefore.fz = d.fz;
      localBefore.speed = srvLocal.speed;
      localBefore.hopY = srvLocal.hopY;
      localBefore.hopVy = srvLocal.hopVy;
      localBefore.hopCooldown = srvLocal.hopCooldown;
      localBefore.boostEnergy = srvLocal.boostEnergy;
      localBefore.isBoosting = srvLocal.isBoosting;
      localBefore.alive = srvLocal.alive;
      localBefore.wallActive = srvLocal.wallActive;
      localBefore.dissolveTimer = srvLocal.dissolveTimer;
      localBefore.turnCooldown = srvLocal.turnCooldown || 0;
      localBefore.queuedTurn = srvLocal.queuedTurn || 0;
      localBefore.prevLeft = Boolean(srvLocal.prevLeft);
      localBefore.prevRight = Boolean(srvLocal.prevRight);
      localBefore.prevHop = Boolean(srvLocal.prevHop);
      localBefore.colorHex = srvLocal.colorHex;
      localBefore.polyline = srvLocal.poly.map((p) => ({ x: p.x, z: p.z }));
      localBefore.isHuman = true;

      // Replay unacknowledged local inputs on top of server state
      if (localBefore.alive) {
        for (let i = 0; i < this.pendingInputs.length; i++) {
          const item = this.pendingInputs[i];
          gridArena.predictLocalStep(item.dt, item.input, this.slotId);
        }
      }

      const errM = Math.hypot(localBefore.x - predX, localBefore.z - predZ);
      this.lastReconcileErrCm = Math.round(errM * 100);
    }

    // Also update wall polylines & status cleanly for all riders from latest authoritative snap
    for (let i = 0; i < latest.riders.length; i++) {
      const sr = latest.riders[i];
      if (sr.id === this.slotId) continue;
      const target = gridArena.riders[sr.id];
      if (!target) continue;
      target.name = sr.name;
      target.isHuman = sr.isHuman;
      target.colorHex = sr.colorHex;
      target.alive = sr.alive;
      target.wallActive = sr.wallActive;
      target.dissolveTimer = sr.dissolveTimer;
      target.polyline = sr.poly.map((p) => ({ x: p.x, z: p.z }));
    }
  }

  // Called every render frame for butter-smooth 100ms Entity Interpolation + Dead Reckoning
  interpolateRemotes(gridArena) {
    if (this.status !== "online" || !gridArena || this.snapshotBuffer.length === 0) return;

    const renderTime = Date.now() + this.serverOffsetMs - this.INTERP_DELAY_MS;
    const buf = this.snapshotBuffer;

    let snapA = buf[0];
    let snapB = buf[buf.length - 1];
    let alpha = 1;

    if (buf.length >= 2) {
      let found = false;
      for (let i = 0; i < buf.length - 1; i++) {
        if (buf[i].t <= renderTime && renderTime <= buf[i + 1].t) {
          snapA = buf[i];
          snapB = buf[i + 1];
          const span = Math.max(1, snapB.t - snapA.t);
          alpha = Math.max(0, Math.min(1, (renderTime - snapA.t) / span));
          found = true;
          break;
        }
      }
      if (!found && renderTime > snapB.t) {
        // Dead Reckoning extrapolation for dropped/delayed packets (clamped <= 120ms)
        const extraSec = Math.min(this.MAX_EXTRAP_SEC, Math.max(0, (renderTime - snapB.t) / 1000));
        for (let i = 0; i < snapB.riders.length; i++) {
          const sr = snapB.riders[i];
          if (sr.id === this.slotId) continue;
          const r = gridArena.riders[sr.id];
          if (!r || !sr.alive) continue;
          r.x = sr.x + sr.fx * sr.speed * extraSec;
          r.z = sr.z + sr.fz * sr.speed * extraSec;
          r.y = sr.hopY;
          r.yaw = sr.yaw;
          r.lean = sr.lean;
          r.spin = sr.spin + (sr.speed * extraSec) / 0.36;
        }
        return;
      }
    }

    for (let i = 0; i < snapB.riders.length; i++) {
      const b = snapB.riders[i];
      if (b.id === this.slotId) continue;
      const a = snapA.riders.find((o) => o.id === b.id) || b;
      const r = gridArena.riders[b.id];
      if (!r) continue;
      r.alive = b.alive;
      if (!r.alive) continue;
      r.x = a.x + (b.x - a.x) * alpha;
      r.z = a.z + (b.z - a.z) * alpha;
      r.y = a.hopY + (b.hopY - a.hopY) * alpha;
      r.yaw = lerpAngle(a.yaw, b.yaw, alpha);
      r.lean = a.lean + (b.lean - a.lean) * alpha;
      r.spin = a.spin + (b.spin - a.spin) * alpha;
    }
  }
}
