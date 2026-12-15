// TRON Light-Wall & Rival Lightcycle Arena System (Pure JS, deterministic 120 Hz)

export const OPPONENT_SPECS = [
  { id: 0, name: "AMBER-01", colorHex: "#f59e0b", latBias: -2.2, baseSpeed: 29.5 },
  { id: 1, name: "CRIMSON-02", colorHex: "#ff2e93", latBias: 2.1, baseSpeed: 32.0 },
  { id: 2, name: "VIOLET-03", colorHex: "#a855f7", latBias: 0.0, baseSpeed: 34.5 },
];

export class OpponentWallSystem {
  constructor() {
    this.active = false;
    this.wallPoints = []; // Array<{ bx, by, bz, ux, uy, uz, deckSide }>
    this.MAX_WALL_POINTS = 210; // ~110 m glowing solid wall
    this.MIN_SEG_DIST = 0.52;
    this.WALL_HEIGHT = 0.96;
    this.takedowns = 0;
    this.crashes = [];

    this.opponents = OPPONENT_SPECS.map((spec) => ({
      ...spec,
      fIdx: 0,
      latOffset: spec.latBias,
      targetLat: spec.latBias,
      weaveTimer: 1.2 + spec.id * 0.7,
      speed: spec.baseSpeed,
      lean: 0,
      spin: 0,
      airY: 0,
      airVy: 0,
      wasRamp: false,
      deckSide: 1,
      state: "racing", // "racing" | "crashed"
      respawnTimer: 0,
      x: 0,
      y: 0,
      z: 0,
      fx: 0,
      fy: 0,
      fz: -1,
      rx: 1,
      ry: 0,
      rz: 0,
      ux: 0,
      uy: 1,
      uz: 0,
    }));
  }

  clearWall() {
    this.wallPoints.length = 0;
  }

  setActive(isTron, trackSys, phys) {
    this.active = !!isTron;
    this.clearWall();
    this.crashes.length = 0;
    if (this.active && trackSys) {
      this.reset(trackSys, phys);
    }
  }

  reset(trackSys, phys) {
    this.clearWall();
    this.crashes.length = 0;
    if (!trackSys || !trackSys.nodes || trackSys.nodes.length === 0) return;
    const N = trackSys.nodes.length;
    const baseIdx = trackSys.lastHintIdx || trackSys.startIdx || 0;
    const nodeStepM = (trackSys.totalLength || N * 1.5) / N;

    for (let i = 0; i < this.opponents.length; i++) {
      const opp = this.opponents[i];
      const aheadM = 18 + i * 17;
      opp.fIdx = (baseIdx + aheadM / Math.max(0.5, nodeStepM)) % N;
      opp.latOffset = opp.latBias;
      opp.targetLat = opp.latBias;
      opp.weaveTimer = 1.0 + i * 0.65;
      opp.speed = opp.baseSpeed;
      opp.lean = 0;
      opp.spin = 0;
      opp.airY = 0;
      opp.airVy = 0;
      opp.wasRamp = false;
      opp.deckSide = phys ? phys.deckSide || 1 : 1;
      opp.state = "racing";
      opp.respawnTimer = 0;
      this._syncOpponentTransform(opp, trackSys);
    }
  }

  _evalTrack(trackSys, fIdx) {
    const nodes = trackSys.nodes;
    const N = nodes.length;
    const wrapped = ((fIdx % N) + N) % N;
    const idxA = Math.floor(wrapped);
    const idxB = (idxA + 1) % N;
    const t = wrapped - idxA;
    const nA = nodes[idxA];
    const nB = nodes[idxB];

    const ix = nA.x + (nB.x - nA.x) * t;
    const iy = nA.y + (nB.y - nA.y) * t;
    const iz = nA.z + (nB.z - nA.z) * t;

    let fx = nA.fx + (nB.fx - nA.fx) * t;
    let fy = nA.fy + (nB.fy - nA.fy) * t;
    let fz = nA.fz + (nB.fz - nA.fz) * t;
    const fL = Math.hypot(fx, fy, fz) || 1;
    fx /= fL; fy /= fL; fz /= fL;

    let rx = nA.rx + (nB.rx - nA.rx) * t;
    let ry = nA.ry + (nB.ry - nA.ry) * t;
    let rz = nA.rz + (nB.rz - nA.rz) * t;
    const rL = Math.hypot(rx, ry, rz) || 1;
    rx /= rL; ry /= rL; rz /= rL;

    let ux = nA.ux + (nB.ux - nA.ux) * t;
    let uy = nA.uy + (nB.uy - nA.uy) * t;
    let uz = nA.uz + (nB.uz - nA.uz) * t;
    const uL = Math.hypot(ux, uy, uz) || 1;
    ux /= uL; uy /= uL; uz /= uL;

    const halfWidth = nA.halfWidth + (nB.halfWidth - nA.halfWidth) * t;
    return {
      ix, iy, iz,
      fx, fy, fz,
      rx, ry, rz,
      ux, uy, uz,
      halfWidth,
      isRamp: !!(nA.isRamp || nB.isRamp),
      isGap: !!(nA.isGap && nB.isGap),
    };
  }

  _syncOpponentTransform(opp, trackSys) {
    const tr = this._evalTrack(trackSys, opp.fIdx);
    const side = opp.deckSide >= 0 ? 1 : -1;
    const thick = side < 0 ? trackSys.deckThickness || 1.15 : 0;
    const ux = tr.ux * side;
    const uy = tr.uy * side;
    const uz = tr.uz * side;

    opp.x = tr.ix + tr.rx * opp.latOffset - tr.ux * thick + ux * opp.airY;
    opp.y = tr.iy + tr.ry * opp.latOffset - tr.uy * thick + uy * opp.airY;
    opp.z = tr.iz + tr.rz * opp.latOffset - tr.uz * thick + uz * opp.airY;
    opp.fx = tr.fx; opp.fy = tr.fy; opp.fz = tr.fz;
    opp.rx = tr.rx * side; opp.ry = tr.ry * side; opp.rz = tr.rz * side;
    opp.ux = ux; opp.uy = uy; opp.uz = uz;
    return tr;
  }

  _updateWall(phys) {
    let ux = phys.surfaceNx ?? 0;
    let uy = phys.surfaceNy ?? 1;
    let uz = phys.surfaceNz ?? 0;
    const uL = Math.hypot(ux, uy, uz) || 1;
    ux /= uL; uy /= uL; uz /= uL;

    let fx = phys.fwdX ?? 0;
    let fy = phys.fwdY ?? 0;
    let fz = phys.fwdZ ?? -1;
    const fL = Math.hypot(fx, fy, fz) || 1;
    fx /= fL; fy /= fL; fz /= fL;

    const rearDist = 1.44;
    const bx = phys.x - fx * rearDist + ux * 0.04;
    const by = phys.y - fy * rearDist + uy * 0.04;
    const bz = phys.z - fz * rearDist + uz * 0.04;

    const last = this.wallPoints[this.wallPoints.length - 1];
    if (last) {
      const dist = Math.hypot(bx - last.bx, by - last.by, bz - last.bz);
      if (dist > 7.5) {
        // Guard against teleports / resets creating a huge wall line across empty space
        this.clearWall();
      } else if (dist < this.MIN_SEG_DIST) {
        return;
      }
    }

    const speedAbs = Math.abs(phys.speed || 0);
    if (speedAbs > 3.2 || !last) {
      this.wallPoints.push({
        bx, by, bz,
        ux, uy, uz,
        deckSide: phys.deckSide >= 0 ? 1 : -1,
      });
      if (this.wallPoints.length > this.MAX_WALL_POINTS) {
        this.wallPoints.shift();
      }
    }
  }

  _checkWallImpact(opp) {
    const n = this.wallPoints.length;
    if (n < 6) return false;
    // Skip the last 3 points right behind player rear tire so wheel-to-wheel rubbing isn't instant
    const checkLimit = n - 4;
    const hitX = opp.x + opp.fx * 1.18;
    const hitY = opp.y + opp.fy * 1.18;
    const hitZ = opp.z + opp.fz * 1.18;

    const radiusSq = 1.48 * 1.48;
    for (let i = 0; i < checkLimit; i++) {
      const pA = this.wallPoints[i];
      const pB = this.wallPoints[i + 1];
      const sx = pB.bx - pA.bx;
      const sy = pB.by - pA.by;
      const sz = pB.bz - pA.bz;
      const sLenSq = sx * sx + sy * sy + sz * sz;
      if (sLenSq > 9.0 || sLenSq < 1e-6) continue;

      const t = Math.max(0, Math.min(1, ((hitX - pA.bx) * sx + (hitY - pA.by) * sy + (hitZ - pA.bz) * sz) / sLenSq));
      const cx = pA.bx + sx * t;
      const cy = pA.by + sy * t;
      const cz = pA.bz + sz * t;

      const dx = hitX - cx;
      const dy = hitY - cy;
      const dz = hitZ - cz;

      const nDot = opp.ux * pA.ux + opp.uy * pA.uy + opp.uz * pA.uz;
      if (nDot < 0.35) continue;

      const vertDist = dx * pA.ux + dy * pA.uy + dz * pA.uz;
      if (vertDist < -0.65 || vertDist > this.WALL_HEIGHT + 0.65) continue;

      const latDistSq = dx * dx + dy * dy + dz * dz - vertDist * vertDist;
      if (latDistSq <= radiusSq) {
        return true;
      }
    }
    return false;
  }

  step(dt, phys, trackSys) {
    if (!this.active || !trackSys || !trackSys.nodes || trackSys.nodes.length === 0) return;

    this._updateWall(phys);

    const N = trackSys.nodes.length;
    const nodeStepM = (trackSys.totalLength || N * 1.5) / N;
    const playerFIdx = trackSys.lastHintIdx || 0;
    const playerSpd = Math.abs(phys.speed || 0);

    for (let i = 0; i < this.opponents.length; i++) {
      const opp = this.opponents[i];

      if (opp.state === "crashed") {
        opp.respawnTimer -= dt;
        if (opp.respawnTimer <= 0) {
          // Respawn ahead of the player so the chase & wall-cut battle keeps flowing
          const aheadM = 36 + i * 14;
          opp.fIdx = (playerFIdx + aheadM / Math.max(0.5, nodeStepM)) % N;
          opp.latOffset = ((i - 1) * 2.1);
          opp.targetLat = opp.latOffset;
          opp.speed = Math.max(26, Math.min(40, playerSpd * 0.94));
          opp.airY = 0;
          opp.airVy = 0;
          opp.wasRamp = false;
          opp.deckSide = phys.deckSide >= 0 ? 1 : -1;
          opp.state = "racing";
          this._syncOpponentTransform(opp, trackSys);
        }
        continue;
      }

      // Compute wrapped arc distance ahead (+) or behind (-) the player
      let diffIdx = opp.fIdx - playerFIdx;
      if (diffIdx > N * 0.5) diffIdx -= N;
      if (diffIdx < -N * 0.5) diffIdx += N;
      const distM = diffIdx * nodeStepM;

      if (Math.abs(distM) > 220) {
        // Quietly cycle out-of-range opponents back near the pack
        opp.fIdx = (playerFIdx + (24 + i * 14) / Math.max(0.5, nodeStepM)) % N;
        opp.speed = Math.max(26, Math.min(39, playerSpd * 0.95));
      }

      // Smooth competitive rubber-banding so rivals battle close to the player
      let targetSpd = opp.baseSpeed;
      if (distM < -32) {
        targetSpd = Math.max(opp.baseSpeed + 7, playerSpd + 6.5);
      } else if (distM < -6) {
        targetSpd = Math.max(opp.baseSpeed + 2, playerSpd + 2.5);
      } else if (distM > 52) {
        targetSpd = Math.min(opp.baseSpeed - 4, Math.max(20, playerSpd - 3.5));
      }
      targetSpd = Math.max(20, Math.min(45, targetSpd));
      opp.speed += (targetSpd - opp.speed) * Math.min(1, dt * 1.8);

      // Advance along spline
      opp.fIdx = (opp.fIdx + (opp.speed * dt) / Math.max(0.5, nodeStepM)) % N;
      opp.spin += (opp.speed * dt) / 0.36;

      // Natural lateral weaving
      const trProbe = this._evalTrack(trackSys, opp.fIdx);
      const safeHalf = Math.max(2.2, trProbe.halfWidth - 1.25);
      opp.weaveTimer -= dt;
      if (opp.weaveTimer <= 0) {
        opp.weaveTimer = 1.4 + Math.random() * 1.6;
        opp.targetLat = (Math.random() * 2 - 1) * safeHalf * 0.85;
      }
      const prevLat = opp.latOffset;
      const latDelta = Math.max(-safeHalf, Math.min(safeHalf, opp.targetLat)) - opp.latOffset;
      const maxLatStep = 5.4 * dt;
      opp.latOffset += Math.max(-maxLatStep, Math.min(maxLatStep, latDelta * Math.min(1, dt * 2.8)));
      const latVel = (opp.latOffset - prevLat) / Math.max(1e-4, dt);
      const targetLean = Math.max(-0.42, Math.min(0.42, -latVel * 0.085));
      opp.lean += (targetLean - opp.lean) * Math.min(1, dt * 8);

      // Smooth ramp jump over canyon gaps
      if (trProbe.isRamp && opp.airY <= 0.05) {
        opp.wasRamp = true;
      } else if (opp.wasRamp && trProbe.isGap) {
        opp.wasRamp = false;
        opp.airVy = Math.max(6.2, opp.speed * 0.27);
      }
      if (opp.airY > 0 || opp.airVy > 0) {
        opp.airVy -= 15.5 * dt;
        opp.airY += opp.airVy * dt;
        if (opp.airY <= 0 && !trProbe.isGap) {
          opp.airY = 0;
          opp.airVy = 0;
        }
      }

      this._syncOpponentTransform(opp, trackSys);

      if (this._checkWallImpact(opp)) {
        opp.state = "crashed";
        opp.respawnTimer = 2.1;
        this.takedowns += 1;
        this.crashes.push({
          x: opp.x,
          y: opp.y + opp.uy * 0.55,
          z: opp.z,
          ux: opp.ux,
          uy: opp.uy,
          uz: opp.uz,
          fx: opp.fx,
          fy: opp.fy,
          fz: opp.fz,
          colorHex: opp.colorHex,
          name: opp.name,
          takedowns: this.takedowns,
        });
      }
    }
  }
}
