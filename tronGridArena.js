// Classic 90-Degree Grid TRON Lightcycle Arena (Pure JS, deterministic 120 Hz)

export const GRID_DIRS = [
  { fx: 0, fz: -1, yaw: 0 },              // 0: North (-Z)
  { fx: -1, fz: 0, yaw: Math.PI / 2 },    // 1: West  (-X)
  { fx: 0, fz: 1, yaw: Math.PI },         // 2: South (+Z)
  { fx: 1, fz: 0, yaw: -Math.PI / 2 },    // 3: East  (+X)
];

const OPPONENT_CONFIGS = [
  { id: 1, name: "AMBER-01", colorHex: "#f59e0b", x: -42, z: -28, dirIdx: 2, baseSpeed: 29 },
  { id: 2, name: "CRIMSON-02", colorHex: "#ff2e93", x: 42, z: -28, dirIdx: 1, baseSpeed: 31 },
  { id: 3, name: "VIOLET-03", colorHex: "#a855f7", x: 0, z: -64, dirIdx: 3, baseSpeed: 33 },
];

function orient2d(ax, az, bx, bz, cx, cz) {
  return (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
}

function pointSegDistSq(px, pz, ax, az, bx, bz) {
  const sx = bx - ax;
  const sz = bz - az;
  const lenSq = sx * sx + sz * sz;
  if (lenSq < 1e-8) {
    const dx = px - ax, dz = pz - az;
    return dx * dx + dz * dz;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * sx + (pz - az) * sz) / lenSq));
  const cx = ax + sx * t;
  const cz = az + sz * t;
  const dx = px - cx, dz = pz - cz;
  return dx * dx + dz * dz;
}

function segmentsHit(ax, az, bx, bz, cx, cz, dx, dz, padSq) {
  const minX1 = Math.min(ax, bx) - 0.85, maxX1 = Math.max(ax, bx) + 0.85;
  const minZ1 = Math.min(az, bz) - 0.85, maxZ1 = Math.max(az, bz) + 0.85;
  const minX2 = Math.min(cx, dx), maxX2 = Math.max(cx, dx);
  const minZ2 = Math.min(cz, dz), maxZ2 = Math.max(cz, dz);
  if (maxX1 < minX2 || minX1 > maxX2 || maxZ1 < minZ2 || minZ1 > maxZ2) return false;

  const d1 = orient2d(cx, cz, dx, dz, ax, az);
  const d2 = orient2d(cx, cz, dx, dz, bx, bz);
  const d3 = orient2d(ax, az, bx, bz, cx, cz);
  const d4 = orient2d(ax, az, bx, bz, dx, dz);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) {
    return true;
  }
  return pointSegDistSq(bx, bz, cx, cz, dx, dz) <= padSq;
}

export class TronGridArena {
  constructor() {
    this.HALF_SIZE = 108;
    this.GRID_SNAP = 1.0;
    this.WALL_HEIGHT = 1.0;
    this.GRACE_TAIL_M = 2.8;
    this.DISSOLVE_DURATION = 1.05;
    this.MAX_CORNERS = 120;

    this.active = false;
    this.round = 1;
    this.takedowns = 0;
    this.roundState = "racing"; // "racing" | "eliminated" | "victory"
    this.roundTimer = 0;
    this.statusBanner = "";
    this.localSlotId = 0;

    this.riders = [];
    this.events = []; // { type: "crash" | "victory" | "hop", x, y, z, colorHex, name, isPlayer }
    this.playerColorHex = "#00f0ff";
  }

  _makeRider(cfg, isPlayer) {
    const d = GRID_DIRS[cfg.dirIdx];
    const rx = cfg.x - d.fx * 1.4;
    const rz = cfg.z - d.fz * 1.4;
    return {
      id: cfg.id,
      isPlayer,
      isHuman: Boolean(isPlayer),
      name: cfg.name,
      colorHex: cfg.colorHex,
      x: cfg.x,
      y: 0,
      z: cfg.z,
      prevX: cfg.x,
      prevZ: cfg.z,
      dirIdx: cfg.dirIdx,
      yaw: d.yaw,
      visualYaw: d.yaw,
      fx: d.fx,
      fz: d.fz,
      speed: cfg.baseSpeed,
      baseSpeed: cfg.baseSpeed,
      lean: 0,
      leanTarget: 0,
      spin: 0,
      hopY: 0,
      hopVy: 0,
      hopCooldown: 0,
      boostEnergy: 100,
      isBoosting: false,
      alive: true,
      dissolveTimer: 0, // > 0 means crashed and wall is dissolving
      wallActive: true,
      turnCooldown: 0,
      queuedTurn: 0,
      prevLeft: false,
      prevRight: false,
      prevHop: false,
      lastAckSeq: 0,
      polyline: [
        { x: rx, z: rz },
        { x: rx, z: rz },
      ],
      aiTurnTimer: 1.0 + (cfg.id % 3) * 0.45,
      aiScanTimer: 0.04 * (cfg.id % 4),
    };
  }

  reset(playerColorHex = this.playerColorHex, keepScore = false, humanSlots = [0]) {
    this.playerColorHex = playerColorHex || "#00f0ff";
    if (!keepScore) {
      this.round = 1;
      this.takedowns = 0;
    }
    this.roundState = "racing";
    this.roundTimer = 0;
    this.statusBanner = `ROUND ${this.round} — CUT OFF RIVALS!`;
    this.events.length = 0;

    const humanSet = new Set(humanSlots);
    const player = this._makeRider(
      { id: 0, name: "PLAYER-1", colorHex: this.playerColorHex, x: 0, z: 54, dirIdx: 0, baseSpeed: 30 },
      humanSet.has(0)
    );
    const bots = OPPONENT_CONFIGS.map((cfg) => this._makeRider(cfg, humanSet.has(cfg.id)));
    this.riders = [player, ...bots];
  }

  getPlayer() {
    return this.riders[this.localSlotId] || this.riders[0] || null;
  }

  _turnRider(r, turnDelta) {
    if (!r.alive || !turnDelta) return false;
    const oldDir = r.dirIdx;
    const newDir = (oldDir + (turnDelta > 0 ? 1 : 3)) & 3;
    const nd = GRID_DIRS[newDir];

    // Snap corner onto exact 1m grid line so orthogonal light walls align seamlessly
    r.x = Math.round(r.x / this.GRID_SNAP) * this.GRID_SNAP;
    r.z = Math.round(r.z / this.GRID_SNAP) * this.GRID_SNAP;

    const poly = r.polyline;
    if (poly.length > 0) {
      poly[poly.length - 1].x = r.x;
      poly[poly.length - 1].z = r.z;
    }
    poly.push({
      x: r.x - nd.fx * 0.15,
      z: r.z - nd.fz * 0.15,
    });
    if (poly.length > this.MAX_CORNERS) poly.shift();

    r.dirIdx = newDir;
    r.yaw = nd.yaw;
    r.fx = nd.fx;
    r.fz = nd.fz;
    r.lean = turnDelta > 0 ? -0.44 : 0.44;
    return true;
  }

  _pointHitsAnyWall(px, pz, nx, nz, selfRider) {
    const padSq = 0.56 * 0.56;
    for (let ri = 0; ri < this.riders.length; ri++) {
      const other = this.riders[ri];
      if (!other.wallActive) continue;
      // Walls still dissolving stop killing riders after 0.35s flash
      if (!other.alive && other.dissolveTimer < this.DISSOLVE_DURATION - 0.35) continue;

      const poly = other.polyline;
      const len = poly.length;
      if (len < 2) continue;

      // Walk backward from active tip to enforce 2.8m grace buffer behind bike rear wheel
      let tailAccum = 0;
      for (let i = len - 2; i >= 0; i--) {
        let ax = poly[i].x, az = poly[i].z;
        let bx = poly[i + 1].x, bz = poly[i + 1].z;

        if (other === selfRider) {
          const segLen = Math.hypot(bx - ax, bz - az);
          if (tailAccum + segLen <= this.GRACE_TAIL_M) {
            tailAccum += segLen;
            continue;
          }
          if (tailAccum < this.GRACE_TAIL_M && segLen > 1e-4) {
            // Trim away the grace buffer portion closest to the tail tip
            const keepFrac = (segLen - (this.GRACE_TAIL_M - tailAccum)) / segLen;
            bx = ax + (bx - ax) * keepFrac;
            bz = az + (bz - az) * keepFrac;
            tailAccum = this.GRACE_TAIL_M;
          }
        }

        if (segmentsHit(px, pz, nx, nz, ax, az, bx, bz, padSq)) {
          return other;
        }
      }
    }
    return null;
  }

  _probeClearance(r, dirIdx, maxDist = 38) {
    const d = GRID_DIRS[dirIdx];
    const stepM = 2.0;
    for (let dist = 2.0; dist <= maxDist; dist += stepM) {
      const tx = r.x + d.fx * dist;
      const tz = r.z + d.fz * dist;
      if (Math.abs(tx) >= this.HALF_SIZE - 1.5 || Math.abs(tz) >= this.HALF_SIZE - 1.5) {
        return dist;
      }
      const px = r.x + d.fx * (dist - stepM);
      const pz = r.z + d.fz * (dist - stepM);
      if (this._pointHitsAnyWall(px, pz, tx, tz, r)) {
        return dist;
      }
    }
    return maxDist;
  }

  _stepAI(r, dt) {
    r.aiTurnTimer -= dt;
    r.aiScanTimer -= dt;
    if (r.aiScanTimer > 0) return;
    r.aiScanTimer = 0.13;

    const lookDist = Math.max(10, r.speed * 0.42);
    const fwdClear = this._probeClearance(r, r.dirIdx, lookDist + 8);
    const leftDir = (r.dirIdx + 1) & 3;
    const rightDir = (r.dirIdx + 3) & 3;

    if (fwdClear < lookDist) {
      const leftClear = this._probeClearance(r, leftDir, 42);
      const rightClear = this._probeClearance(r, rightDir, 42);
      if (Math.max(leftClear, rightClear) < 5.0 && r.hopCooldown <= 0 && r.hopY <= 0.01) {
        r.hopVy = 11.4;
        r.hopCooldown = 2.0;
        this.events.push({ type: "hop", x: r.x, y: 0.4, z: r.z, colorHex: r.colorHex, isPlayer: false });
      } else if (leftClear > rightClear + 1.5) {
        this._turnRider(r, +1);
      } else if (rightClear > leftClear + 1.5) {
        this._turnRider(r, -1);
      } else {
        this._turnRider(r, Math.random() < 0.5 ? +1 : -1);
      }
      r.aiTurnTimer = 0.5 + Math.random() * 1.1;
    } else if (r.aiTurnTimer <= 0) {
      r.aiTurnTimer = 1.4 + Math.random() * 1.8;
      const leftClear = this._probeClearance(r, leftDir, 36);
      const rightClear = this._probeClearance(r, rightDir, 36);
      if (leftClear > 14 && (leftClear >= rightClear || Math.random() < 0.45)) {
        if (Math.random() < 0.55) this._turnRider(r, +1);
      } else if (rightClear > 14 && Math.random() < 0.55) {
        this._turnRider(r, -1);
      }
    }

    r.isBoosting = fwdClear > 26 && r.boostEnergy > 35 && Math.random() < 0.08;
  }

  _killRider(r, reason) {
    if (!r.alive) return;
    r.alive = false;
    r.dissolveTimer = this.DISSOLVE_DURATION;
    this.events.push({
      type: "crash",
      x: r.x,
      y: r.hopY + 0.55,
      z: r.z,
      colorHex: r.colorHex,
      name: r.name,
      isPlayer: r.id === this.localSlotId,
      riderId: r.id,
      reason,
    });

    const aliveHumans = this.riders.filter((o) => o.isHuman && o.alive);
    const aliveBots = this.riders.filter((o) => !o.isHuman && o.alive);
    const aliveAll = this.riders.filter((o) => o.alive);

    if (r.id !== this.localSlotId) {
      this.takedowns += 1;
    }

    if (aliveAll.length <= 1 && this.roundState === "racing") {
      if (aliveHumans.length >= 1) {
        this.roundState = "victory";
        this.roundTimer = 2.4;
        this.statusBanner = `ROUND ${this.round} CLEARED! ${aliveHumans[0].name} WINS!`;
        this.events.push({ type: "victory", x: r.x, y: r.y, z: r.z, colorHex: aliveHumans[0].colorHex, isPlayer: true });
      } else {
        this.roundState = "eliminated";
        this.roundTimer = 2.1;
        this.statusBanner = `${reason} — RESPAWNING…`;
      }
    } else if (r.isHuman && aliveHumans.length === 0 && this.roundState === "racing") {
      this.roundState = "eliminated";
      this.roundTimer = 2.1;
      this.statusBanner = `${reason} — RESPAWNING…`;
    } else if (!r.isHuman && aliveBots.length === 0 && aliveHumans.length === 1 && this.roundState === "racing") {
      this.roundState = "victory";
      this.roundTimer = 2.4;
      this.statusBanner = `ROUND ${this.round} CLEARED! ALL RIVALS DEREZZED!`;
      this.events.push({ type: "victory", x: r.x, y: r.y, z: r.z, colorHex: aliveHumans[0].colorHex, isPlayer: true });
    }
  }

  _stepHumanInput(r, inp, dt) {
    const leftEdge = !!inp.left && !r.prevLeft;
    const rightEdge = !!inp.right && !r.prevRight;
    const hopEdge = !!(inp.flip || inp.handbrake) && !r.prevHop;
    r.prevLeft = !!inp.left;
    r.prevRight = !!inp.right;
    r.prevHop = !!(inp.flip || inp.handbrake);
    if (inp.seq) r.lastAckSeq = inp.seq;

    if (leftEdge) r.queuedTurn = +1;
    else if (rightEdge) r.queuedTurn = -1;

    r.turnCooldown = Math.max(0, r.turnCooldown - dt);
    if (r.queuedTurn !== 0 && r.turnCooldown <= 0) {
      this._turnRider(r, r.queuedTurn);
      r.queuedTurn = 0;
      r.turnCooldown = 0.095;
    }

    if (hopEdge && r.hopCooldown <= 0 && r.hopY <= 0.01) {
      r.hopVy = 11.8;
      r.hopCooldown = 1.25;
      this.events.push({
        type: "hop",
        x: r.x,
        y: 0.45,
        z: r.z,
        colorHex: r.colorHex,
        isPlayer: r.id === this.localSlotId,
        riderId: r.id,
      });
    }

    const wantBoost = !!inp.throttle && r.boostEnergy > 4;
    const wantSlow = !!inp.brake;
    r.isBoosting = wantBoost;
    const targetSpd = wantBoost ? 47 : wantSlow ? 19.5 : 30;
    r.speed += (targetSpd - r.speed) * Math.min(1, dt * 8);
  }

  _integrateRiderKinematics(r, dt) {
    if (r.isBoosting) {
      r.boostEnergy = Math.max(0, r.boostEnergy - 32 * dt);
    } else {
      r.boostEnergy = Math.min(100, r.boostEnergy + 15 * dt);
    }

    r.hopCooldown = Math.max(0, r.hopCooldown - dt);
    if (r.hopY > 0 || r.hopVy > 0) {
      r.hopVy -= 36.0 * dt;
      r.hopY += r.hopVy * dt;
      if (r.hopY <= 0) {
        r.hopY = 0;
        r.hopVy = 0;
      }
    }
    r.y = r.hopY;

    r.prevX = r.x;
    r.prevZ = r.z;
    r.x += r.fx * r.speed * dt;
    r.z += r.fz * r.speed * dt;
    r.spin += (r.speed * dt) / 0.36;
    r.lean += (0 - r.lean) * Math.min(1, dt * 9);

    const rearX = r.x - r.fx * 1.4;
    const rearZ = r.z - r.fz * 1.4;
    if (r.polyline.length > 0) {
      r.polyline[r.polyline.length - 1].x = rearX;
      r.polyline[r.polyline.length - 1].z = rearZ;
    }
  }

  // Client-Side Prediction: steps ONLY local player kinematics for zero-latency feel!
  predictLocalStep(dt, input, slotId = this.localSlotId) {
    const r = this.riders[slotId];
    if (!r || !r.alive) return;
    this._stepHumanInput(r, input, dt);
    this._integrateRiderKinematics(r, dt);
  }

  step(dt, inputOrById) {
    if (!this.active || this.riders.length === 0) return;
    this.events.length = 0;

    if (this.roundState !== "racing") {
      this.roundTimer -= dt;
      if (this.roundTimer <= 0) {
        if (this.roundState === "victory") this.round += 1;
        const humanIds = this.riders.filter((o) => o.isHuman).map((o) => o.id);
        this.reset(this.playerColorHex, true, humanIds);
        return;
      }
    }

    const isInputMap = inputOrById && typeof inputOrById === "object" && ("0" in inputOrById || 0 in inputOrById);

    for (let i = 0; i < this.riders.length; i++) {
      const r = this.riders[i];

      if (!r.alive) {
        if (r.wallActive) {
          r.dissolveTimer -= dt;
          if (r.dissolveTimer <= 0) {
            r.wallActive = false;
            r.polyline.length = 0;
          }
        }
        continue;
      }

      if (r.isHuman) {
        const inp = isInputMap ? (inputOrById[r.id] || {}) : (inputOrById || {});
        this._stepHumanInput(r, inp, dt);
      } else {
        this._stepAI(r, dt);
        const targetSpd = r.isBoosting ? r.baseSpeed + 14 : r.baseSpeed;
        r.speed += (targetSpd - r.speed) * Math.min(1, dt * 5);
      }

      this._integrateRiderKinematics(r, dt);

      const noseX = r.x + r.fx * 1.25;
      const noseZ = r.z + r.fz * 1.25;
      if (Math.abs(noseX) >= this.HALF_SIZE || Math.abs(noseZ) >= this.HALF_SIZE) {
        this._killRider(r, "ARENA BARRIER IMPACT");
        continue;
      }

      if (r.hopY <= this.WALL_HEIGHT * 0.88) {
        const prevNoseX = r.prevX + r.fx * 1.1;
        const prevNoseZ = r.prevZ + r.fz * 1.1;
        const hitOwner = this._pointHitsAnyWall(prevNoseX, prevNoseZ, noseX, noseZ, r);
        if (hitOwner) {
          const msg = hitOwner === r ? "SELF LIGHT WALL IMPACT" : `${hitOwner.name} LIGHT WALL`;
          this._killRider(r, msg);
        }
      }
    }
  }

  // Convert active Grid Arena player state to standard renderPose object consumed by scene.render() + audio
  buildRenderPose(outPose = {}) {
    const p = this.getPlayer();
    if (!p) return outPose;
    outPose.x = p.x;
    outPose.y = p.y;
    outPose.z = p.z;
    outPose.yaw = p.yaw;
    outPose.fwdX = p.fx;
    outPose.fwdY = 0;
    outPose.fwdZ = p.fz;
    outPose.surfaceNx = 0;
    outPose.surfaceNy = 1;
    outPose.surfaceNz = 0;
    outPose.steerAngle = p.lean * 0.35;
    outPose.steerLeft = 0;
    outPose.steerRight = 0;
    outPose.spinFL = p.spin;
    outPose.spinFR = p.spin;
    outPose.spinRL = p.spin;
    outPose.spinRR = p.spin;
    outPose.suspFL = 0; outPose.suspFR = 0; outPose.suspRL = 0; outPose.suspRR = 0;
    outPose.bounce = 0;
    outPose.pitch = p.hopVy * 0.015;
    outPose.roll = 0;
    outPose.driftSlip = 0;
    outPose.flipRoll = 0;
    outPose.speed = p.alive ? p.speed : 0;
    outPose.kmh = p.alive ? Math.round(p.speed * 3.6) : 0;
    outPose.gear = !p.alive ? "X" : p.isBoosting ? "6" : String(Math.max(1, Math.min(5, Math.ceil(p.speed / 9))));
    outPose.wheelRpm = p.alive ? Math.round((p.speed / (2 * Math.PI * 0.36)) * 60) : 0;
    outPose.airborne = p.hopY > 0.05;
    outPose.isBraking = false;
    outPose.isReversing = false;
    outPose.isDrifting = false;
    outPose.deckSide = 1;
    outPose.gravityMode = p.hopY > 0.05 ? "HOPPING" : "GRID 90°";
    return outPose;
  }
}
