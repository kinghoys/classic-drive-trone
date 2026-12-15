/**
 * CYBER DRIVE — 3D Quaternion Bishop-Frame & Möbius Twist Circuit Compiler
 *
 * Supports:
 * 1. Continuous Parallel-Transport (Bishop) frames with exact holonomy closure so
 *    tracks can smoothly twist 90° (vertical wall-rides), 180° (upside-down
 *    ceilings), and 360° (full barrel corkscrews) with zero gimbal lock or seam.
 * 2. Double-Sided Skyway Geometry (base elevation y >= 6.0m above -14.0m cyber city):
 *    every track supports active Mag-Flip (top <-> underside driving).
 * 3. Modular tangent-locked straights & clothoid turns with analytical chord
 *    scaling, orthogonal >= 13.4m skybridges, and elevation-aware 3D lookup.
 */

export const TRACK_DEFS = [
  {
    id: "mobius",
    name: "Möbius Twist",
    desc: "90° Wall-Ride • 180° Inverted Ceiling • 360° Corkscrew Skyway",
    width: 14.4,
    samples: 1188,
    vScaleMeters: 16,
    compile: buildMobiusTwist,
  },
  {
    id: "ridge",
    name: "Ridge GP",
    desc: "30m Mountain Climb • Banked Bowl • Mag-Flip Overpass",
    width: 14.2,
    samples: 1080,
    vScaleMeters: 16,
    compile: buildRidgeGP,
  },
  {
    id: "canyon",
    name: "Canyon Skyway",
    desc: "Dual Sky Jumps • 34m Alpine Spire • Gravity Switchbacks",
    width: 14.2,
    samples: 1080,
    vScaleMeters: 16,
    compile: buildCanyonSkyway,
  },
  {
    id: "figure8",
    name: "Figure-8",
    desc: "90° Orthogonal Skybridge • Two-Sided Inverted Bowls",
    width: 14.4,
    samples: 972,
    vScaleMeters: 16,
    compile: buildFigure8Ring,
  },
  {
    id: "grid",
    name: "Grid Arena",
    desc: "90° Grid Steering • Stretching Light Walls • Tactical Hop (Space) • Last Bike Wins",
    width: 216,
    samples: 8,
    vScaleMeters: 16,
    isGridArena: true,
    compile: null,
  },
];

function smooth01(t) {
  const c = Math.max(0, Math.min(1, t));
  return 0.5 - 0.5 * Math.cos(Math.PI * c);
}

function clothoidEnvelope(u, rampFrac = 0.22) {
  if (u < rampFrac) return smooth01(u / rampFrac);
  if (u > 1 - rampFrac) return smooth01((1 - u) / rampFrac);
  return 1.0;
}

function generateTurnPts(state, {
  angleDeg,
  radius,
  targetOffset = null,
  dy = 0,
  maxBankDeg = 12,
  rampFrac = 0.22,
  twistStartDeg = null,
  twistEndDeg = null,
}) {
  const angleRad = (angleDeg * Math.PI) / 180;
  const steps = Math.max(60, Math.round(Math.abs(angleDeg) * 1.2));
  const du = 1 / steps;
  const t0 = ((twistStartDeg !== null ? twistStartDeg : state.twistDeg || 0) * Math.PI) / 180;
  const t1 = ((twistEndDeg !== null ? twistEndDeg : state.twistDeg || 0) * Math.PI) / 180;

  let envSum = 0;
  for (let i = 0; i < steps; i++) {
    envSum += clothoidEnvelope((i + 0.5) * du, rampFrac) * du;
  }

  const baseLen = Math.abs(angleRad) * radius;
  const integrate = (lenScale) => {
    let lx = 0;
    let lz = 0;
    let lyaw = state.yaw;
    const pts = [];
    const ds = (baseLen * lenScale) / steps;
    for (let i = 0; i < steps; i++) {
      const u = (i + 0.5) * du;
      const env = clothoidEnvelope(u, rampFrac);
      const dYaw = (angleRad * (env / envSum)) * du;
      const midYaw = lyaw + dYaw * 0.5;
      lx += -Math.sin(midYaw) * ds;
      lz += -Math.cos(midYaw) * ds;
      lyaw += dYaw;
      const prog = (i + 1) / steps;
      pts.push({
        dx: lx,
        dz: lz,
        dy: dy * smooth01(prog),
        bankRad: ((maxBankDeg * Math.PI) / 180) * Math.sign(angleDeg) * env,
        twistRad: t0 + (t1 - t0) * smooth01(prog),
        isRamp: false,
        isGap: false,
      });
    }
    return { pts, endDx: lx, endDz: lz, endYaw: lyaw };
  };

  let res = integrate(1.0);
  if (targetOffset !== null && Math.abs(res.endDx) > 1e-4) {
    res = integrate(targetOffset / Math.abs(res.endDx));
  }

  const out = [];
  const startX = state.x;
  const startY = state.y;
  const startZ = state.z;
  for (const p of res.pts) {
    out.push({
      x: startX + p.dx,
      y: startY + p.dy,
      z: startZ + p.dz,
      bank: p.bankRad,
      twist: p.twistRad,
      isRamp: false,
      isGap: false,
      rampElevation: 0,
    });
  }
  state.x = startX + res.endDx;
  state.y = startY + dy;
  state.z = startZ + res.endDz;
  state.yaw = res.endYaw;
  if (twistEndDeg !== null) state.twistDeg = twistEndDeg;
  return out;
}

function generateStraightPts(state, { len, dy = 0, bankDeg = 0, twistStartDeg = null, twistEndDeg = null }) {
  const steps = Math.max(10, Math.round(len / 1.4));
  const fx = -Math.sin(state.yaw);
  const fz = -Math.cos(state.yaw);
  const startX = state.x;
  const startY = state.y;
  const startZ = state.z;
  const t0 = ((twistStartDeg !== null ? twistStartDeg : state.twistDeg || 0) * Math.PI) / 180;
  const t1 = ((twistEndDeg !== null ? twistEndDeg : state.twistDeg || 0) * Math.PI) / 180;
  const bankRad = (bankDeg * Math.PI) / 180;
  const out = [];

  for (let i = 1; i <= steps; i++) {
    const u = i / steps;
    const s = smooth01(u);
    out.push({
      x: startX + fx * (len * u),
      y: startY + dy * s,
      z: startZ + fz * (len * u),
      bank: bankRad,
      twist: t0 + (t1 - t0) * s,
      isRamp: false,
      isGap: false,
      rampElevation: 0,
    });
  }
  state.x = startX + fx * len;
  state.y = startY + dy;
  state.z = startZ + fz * len;
  if (twistEndDeg !== null) state.twistDeg = twistEndDeg;
  return out;
}

function generateJumpStraightPts(state, {
  leadIn = 24,
  rampLen = 26,
  rampRise = 3.5,
  gapLen = 15,
  landingLen = 46,
  landingStartDrop = -0.35,
  landingEndDrop = 0.3,
}) {
  const totalLen = leadIn + rampLen + gapLen + landingLen;
  const steps = Math.max(36, Math.round(totalLen / 1.0));
  const fx = -Math.sin(state.yaw);
  const fz = -Math.cos(state.yaw);
  const startX = state.x;
  const startY = state.y;
  const startZ = state.z;
  const twistRad = ((state.twistDeg || 0) * Math.PI) / 180;
  const out = [];

  for (let i = 1; i <= steps; i++) {
    const d = (i / steps) * totalLen;
    let yOff = 0;
    let isRamp = false;
    let isGap = false;

    if (d <= leadIn) {
      yOff = 0;
    } else if (d <= leadIn + rampLen) {
      const rp = (d - leadIn) / rampLen;
      yOff = rp * rp * rampRise;
      isRamp = true;
    } else if (d <= leadIn + rampLen + gapLen) {
      const gp = (d - (leadIn + rampLen)) / gapLen;
      yOff = rampRise * (1 - gp) + landingStartDrop * gp;
      isGap = true;
    } else {
      const lp = (d - (leadIn + rampLen + gapLen)) / landingLen;
      yOff = landingStartDrop + (landingEndDrop - landingStartDrop) * smooth01(lp);
    }

    out.push({
      x: startX + fx * d,
      y: startY + yOff,
      z: startZ + fz * d,
      bank: 0,
      twist: twistRad,
      isRamp,
      isGap,
      rampElevation: isRamp ? yOff : 0,
    });
  }

  state.x = startX + fx * totalLen;
  state.y = startY + landingEndDrop;
  state.z = startZ + fz * totalLen;
  return out;
}

/**
 * MÖBIUS TWIST (~1290m):
 * Signature anti-gravity circuit:
 * 1. Main upright skyway straight -> twists smoothly onto a 90° vertical wall-ride
 *    around the North-East curve -> holds 90° sideways climb -> twists to 180°
 *    completely UPSIDE-DOWN across an elevated high-speed sky ceiling -> executes
 *    a full 180° -> 360° barrel corkscrew through S-curves back upright onto Start/Finish!
 */
function buildMobiusTwist() {
  const BASE_Y = 7.0;
  const state = { x: 0, y: BASE_Y, z: 0, yaw: 0, twistDeg: 0 };
  const raw = [{ x: state.x, y: state.y, z: state.z, bank: 0, twist: 0, isRamp: false, isGap: false, rampElevation: 0 }];

  // 1. Opening straight (0° upright -> twists smoothly into 75° steep wall entry)
  raw.push(...generateStraightPts(state, { len: 70, dy: 0, twistStartDeg: 0, twistEndDeg: 0 }));
  raw.push(...generateStraightPts(state, { len: 55, dy: 2.0, twistStartDeg: 0, twistEndDeg: -88 }));

  // 2. Vertical 90° Wall-Ride Sweep (-90° right -> +X while holding ~90° vertical wall tilt!)
  raw.push(...generateTurnPts(state, {
    angleDeg: -90, radius: 66, targetOffset: 66, dy: 8.0,
    maxBankDeg: 0, twistStartDeg: -88, twistEndDeg: -90,
  }));

  // 3. Corkscrew from 90° Wall -> 180° Completely Upside-Down Ceiling!
  raw.push(...generateStraightPts(state, { len: 75, dy: 9.0, twistStartDeg: -90, twistEndDeg: -180 }));

  // 4. Upside-Down Sky Ceiling Turn (-90° right -> +Z at peak Y = 26m, held upside-down!)
  raw.push(...generateTurnPts(state, {
    angleDeg: -90, radius: 66, targetOffset: 66, dy: 2.0,
    maxBankDeg: 8, twistStartDeg: -180, twistEndDeg: -180,
  }));

  // 5. Inverted Straight under stars & glowing skyscrapers above/below!
  raw.push(...generateStraightPts(state, { len: 70, dy: -2.0, twistStartDeg: -180, twistEndDeg: -180 }));

  // 6. East-to-West Turn holding inverted -> starting 180° -> 270° corkscrew
  raw.push(...generateTurnPts(state, {
    angleDeg: -90, radius: 62, targetOffset: 62, dy: -4.5,
    maxBankDeg: 0, twistStartDeg: -180, twistEndDeg: -270,
  }));

  // 7. Orthogonal Skyway Overpass (Y = 21.5m crossing over Z = -55 at X = 0 while twisting 270° -> 360° upright!)
  // First align straight across X = 0 to X = -70
  const bridgeLen = Math.max(50, state.x - (-70));
  raw.push(...generateStraightPts(state, {
    len: bridgeLen, dy: -1.5, twistStartDeg: -270, twistEndDeg: -360,
  }));

  // 8. Southbound Curve (+90° left -> +Z, upright at 360° ≡ 0°)
  raw.push(...generateTurnPts(state, {
    angleDeg: 90, radius: 52, targetOffset: 52, dy: -5.5,
    maxBankDeg: 11, twistStartDeg: -360, twistEndDeg: -360,
  }));

  // 9. Downhill Straight into Banked Karussell back to X = 0
  raw.push(...generateStraightPts(state, { len: 55, dy: -4.5, twistStartDeg: -360, twistEndDeg: -360 }));
  const halfSep = Math.max(45, Math.abs(state.x) * 0.5);
  raw.push(...generateTurnPts(state, {
    angleDeg: 90, radius: halfSep, targetOffset: halfSep, dy: -1.5,
    maxBankDeg: 13, twistStartDeg: -360, twistEndDeg: -360,
  }));
  raw.push(...generateTurnPts(state, {
    angleDeg: 90, radius: halfSep, targetOffset: halfSep, dy: -1.5,
    maxBankDeg: 13, twistStartDeg: -360, twistEndDeg: -360,
  }));

  // 10. Final straight back to Start/Finish (0, BASE_Y, 0)
  const finalLen = Math.max(20, state.z);
  raw.push(...generateStraightPts(state, {
    len: finalLen, dy: BASE_Y - state.y, twistStartDeg: -360, twistEndDeg: -360,
  }));

  return { raw, startDist: 8 };
}

/**
 * RIDGE GP (~1410m, Base Y = 6.0m):
 * Elevated mountain highway with 13.4m orthogonal overpass, 30m climb & banked bowls.
 */
function buildRidgeGP() {
  const BASE_Y = 6.0;
  const state = { x: 0, y: BASE_Y, z: 0, yaw: 0, twistDeg: 0 };
  const raw = [{ x: state.x, y: state.y, z: state.z, bank: 0, twist: 0, isRamp: false, isGap: false, rampElevation: 0 }];

  raw.push(...generateStraightPts(state, { len: 130, dy: 0 }));
  raw.push(...generateTurnPts(state, { angleDeg: -90, radius: 65, targetOffset: 65, dy: 11.75, maxBankDeg: 10 }));
  raw.push(...generateStraightPts(state, { len: 60, dy: 8.0 }));
  raw.push(...generateTurnPts(state, { angleDeg: -90, radius: 65, targetOffset: 65, dy: 4.0, maxBankDeg: 13 }));
  raw.push(...generateTurnPts(state, { angleDeg: 42, radius: 44, dy: -2.5, maxBankDeg: 9 }));
  raw.push(...generateTurnPts(state, { angleDeg: -84, radius: 44, dy: -4.5, maxBankDeg: 10 }));
  raw.push(...generateTurnPts(state, { angleDeg: 42, radius: 44, dy: -3.2, maxBankDeg: 8 }));

  const zTargetBeforeTurn = -55 - 55;
  const straightToOverpassTurn = Math.max(20, zTargetBeforeTurn - state.z);
  raw.push(...generateStraightPts(state, { len: straightToOverpassTurn, dy: 0.0 }));
  raw.push(...generateTurnPts(state, { angleDeg: -90, radius: 55, targetOffset: 55, dy: -0.2, maxBankDeg: 10 }));

  const overpassLen = Math.max(40, state.x - (-85));
  raw.push(...generateStraightPts(state, { len: overpassLen, dy: 0 }));
  raw.push(...generateTurnPts(state, { angleDeg: 90, radius: 50, targetOffset: 50, dy: -5.4, maxBankDeg: 10 }));
  raw.push(...generateStraightPts(state, { len: 65, dy: -5.2 }));

  const halfSep = Math.max(45, Math.abs(state.x) * 0.5);
  raw.push(...generateTurnPts(state, { angleDeg: 90, radius: halfSep, targetOffset: halfSep, dy: -1.5, maxBankDeg: 13 }));
  raw.push(...generateTurnPts(state, { angleDeg: 90, radius: halfSep, targetOffset: halfSep, dy: -1.25, maxBankDeg: 13 }));

  const finalLen = Math.max(20, state.z);
  raw.push(...generateStraightPts(state, { len: finalLen, dy: BASE_Y - state.y }));

  return { raw, startDist: 8 };
}

/**
 * CANYON SKYWAY (~980m, Base Y = 6.0m):
 * Elevated dual chasm jumps + 34m spire climb + fast switchbacks.
 */
function buildCanyonSkyway() {
  const BASE_Y = 6.0;
  const state = { x: 0, y: BASE_Y, z: 0, yaw: 0, twistDeg: 0 };
  const raw = [{ x: state.x, y: state.y, z: state.z, bank: 0, twist: 0, isRamp: false, isGap: false, rampElevation: 0 }];

  raw.push(...generateStraightPts(state, { len: 38, dy: 0.45 }));
  raw.push(...generateJumpStraightPts(state, {
    leadIn: 24, rampLen: 26, rampRise: 3.4, gapLen: 14.5,
    landingLen: 46, landingStartDrop: -0.35, landingEndDrop: 0.3,
  }));
  raw.push(...generateTurnPts(state, { angleDeg: -90, radius: 62, targetOffset: 62, dy: 10.5, maxBankDeg: 11 }));
  raw.push(...generateStraightPts(state, { len: 80, dy: 11.5 }));
  raw.push(...generateTurnPts(state, { angleDeg: -90, radius: 58, targetOffset: 58, dy: 5.5, maxBankDeg: 12 }));
  raw.push(...generateJumpStraightPts(state, {
    leadIn: 22, rampLen: 26, rampRise: 3.6, gapLen: 15.5,
    landingLen: 48, landingStartDrop: -0.8, landingEndDrop: -4.2,
  }));

  const downLen = Math.max(30, 52 - state.z);
  raw.push(...generateStraightPts(state, { len: downLen, dy: -8.5 }));
  raw.push(...generateTurnPts(state, { angleDeg: -90, radius: 56, targetOffset: 56, dy: -4.5, maxBankDeg: 11 }));
  raw.push(...generateTurnPts(state, { angleDeg: 45, radius: 36, dy: -2.0, maxBankDeg: 9 }));
  raw.push(...generateTurnPts(state, { angleDeg: -90, radius: 36, dy: -3.2, maxBankDeg: 10 }));
  raw.push(...generateTurnPts(state, { angleDeg: 45, radius: 36, dy: -2.2, maxBankDeg: 9 }));

  const targetBeforeFinalTurn = 55;
  if (state.x > targetBeforeFinalTurn + 6) {
    raw.push(...generateStraightPts(state, { len: state.x - targetBeforeFinalTurn, dy: -1.4 }));
  }
  const finalRad = Math.max(40, state.x);
  raw.push(...generateTurnPts(state, { angleDeg: -90, radius: finalRad, targetOffset: finalRad, dy: BASE_Y - state.y, maxBankDeg: 11 }));
  const finalStraight = Math.max(20, state.z);
  raw.push(...generateStraightPts(state, { len: finalStraight, dy: BASE_Y - state.y }));

  return { raw, startDist: 6 };
}

/**
 * FIGURE-8 RING (~915m, Base Y = 6.0m):
 * True symmetric 90° orthogonal skybridge at Y = 19.15m over Y = 6.0m.
 */
function buildFigure8Ring() {
  const BASE_Y = 6.0;
  const state = { x: 0, y: BASE_Y, z: 42, yaw: 0, twistDeg: 0 };
  const raw = [{ x: state.x, y: state.y, z: state.z, bank: 0, twist: 0, isRamp: false, isGap: false, rampElevation: 0 }];
  const R = 66;

  raw.push(...generateStraightPts(state, { len: 42 + R, dy: 0 }));
  raw.push(...generateTurnPts(state, { angleDeg: -90, radius: R, targetOffset: R, dy: 3.4, maxBankDeg: 11 }));
  raw.push(...generateTurnPts(state, { angleDeg: -90, radius: R, targetOffset: R, dy: 6.4, maxBankDeg: 13 }));
  raw.push(...generateTurnPts(state, { angleDeg: -90, radius: R, targetOffset: R, dy: 3.35, maxBankDeg: 11 }));
  raw.push(...generateStraightPts(state, { len: R * 2, dy: 0 }));
  raw.push(...generateTurnPts(state, { angleDeg: 90, radius: R, targetOffset: R, dy: -3.35, maxBankDeg: 11 }));
  raw.push(...generateTurnPts(state, { angleDeg: 90, radius: R, targetOffset: R, dy: -6.4, maxBankDeg: 13 }));
  raw.push(...generateTurnPts(state, { angleDeg: 90, radius: R, targetOffset: R, dy: -3.4, maxBankDeg: 11 }));
  raw.push(...generateStraightPts(state, { len: R - 42, dy: 0 }));

  return { raw, startDist: 4 };
}

// Rotates vector v around unit axis k using minimum-angle quaternion from tPrev -> tCur
function parallelTransportVec(vX, vY, vZ, tAX, tAY, tAZ, tBX, tBY, tBZ) {
  const dot = Math.max(-1, Math.min(1, tAX * tBX + tAY * tBY + tAZ * tBZ));
  if (dot > 0.999999) return [vX, vY, vZ];
  let cx = tAY * tBZ - tAZ * tBY;
  let cy = tAZ * tBX - tAX * tBZ;
  let cz = tAX * tBY - tAY * tBX;
  const cLen = Math.hypot(cx, cy, cz);
  if (cLen < 1e-6) return [vX, vY, vZ];
  cx /= cLen; cy /= cLen; cz /= cLen;
  const ang = Math.acos(dot);
  const c = Math.cos(ang), s = Math.sin(ang);
  const kdv = cx * vX + cy * vY + cz * vZ;
  const kxvX = cy * vZ - cz * vY;
  const kxvY = cz * vX - cx * vZ;
  const kxvZ = cx * vY - cy * vX;
  return [
    vX * c + kxvX * s + cx * kdv * (1 - c),
    vY * c + kxvY * s + cy * kdv * (1 - c),
    vZ * c + kxvZ * s + cz * kdv * (1 - c),
  ];
}

export class TrackSystem {
  constructor() {
    this.nodes = [];
    this.activeDef = TRACK_DEFS[0];
    this.isGridArena = false;
    this.totalLength = 1;
    this.deckThickness = 1.15;
    this.lastHintIdx = 0;
  }

  buildTrack(trackId) {
    const def = TRACK_DEFS.find((t) => t.id === trackId) || TRACK_DEFS[0];
    this.activeDef = def;
    this.isGridArena = Boolean(def.isGridArena);

    if (this.isGridArena) {
      this.nodes = [];
      this.totalLength = 216;
      this.startIdx = 0;
      this.lastHintIdx = 0;
      return {
        x: 0,
        y: 0,
        z: 54,
        yaw: 0,
        fx: 0,
        fy: 0,
        fz: -1,
        ux: 0,
        uy: 1,
        uz: 0,
        idx: 0,
      };
    }

    const { raw, startDist } = def.compile();

    const last = raw[raw.length - 1];
    const first = raw[0];
    const errX = first.x - last.x;
    const errY = first.y - last.y;
    const errZ = first.z - last.z;

    const cumRaw = [0];
    for (let i = 1; i < raw.length; i++) {
      const dx = raw[i].x - raw[i - 1].x;
      const dy = raw[i].y - raw[i - 1].y;
      const dz = raw[i].z - raw[i - 1].z;
      cumRaw.push(cumRaw[i - 1] + Math.hypot(dx, dy, dz));
    }
    const rawLen = Math.max(1, cumRaw[cumRaw.length - 1]);
    for (let i = 0; i < raw.length; i++) {
      const w = cumRaw[i] / rawLen;
      raw[i].x += errX * w;
      raw[i].y += errY * w;
      raw[i].z += errZ * w;
    }

    raw.pop();
    const closedTotalLen = rawLen;

    const N = def.samples;
    const halfWidth = def.width * 0.5;
    this.totalLength = closedTotalLen;
    this.vRepeatCount = Math.max(20, Math.round(closedTotalLen / def.vScaleMeters));

    const sampled = [];
    let rawCursor = 0;
    const rawCount = raw.length;

    for (let i = 0; i < N; i++) {
      const targetS = (i / N) * closedTotalLen;
      while (rawCursor < rawCount - 1 && cumRaw[rawCursor + 1] < targetS) {
        rawCursor++;
      }
      const nextIdx = (rawCursor + 1) % rawCount;
      const sA = cumRaw[rawCursor];
      const sB = nextIdx === 0 ? closedTotalLen : cumRaw[nextIdx];
      const segSpan = Math.max(1e-5, sB - sA);
      const frac = Math.max(0, Math.min(1, (targetS - sA) / segSpan));

      const pA = raw[rawCursor];
      const pB = raw[nextIdx];

      sampled.push({
        x: pA.x + (pB.x - pA.x) * frac,
        y: pA.y + (pB.y - pA.y) * frac,
        z: pA.z + (pB.z - pA.z) * frac,
        bank: pA.bank + (pB.bank - pA.bank) * frac,
        twist: (pA.twist || 0) + ((pB.twist || 0) - (pA.twist || 0)) * frac,
        s: targetS,
        isRamp: Boolean(pA.isRamp && pB.isRamp) || (frac < 0.5 ? pA.isRamp : pB.isRamp),
        isGap: Boolean(pA.isGap && pB.isGap) || (frac < 0.5 ? pA.isGap : pB.isGap),
        rampElevation: (pA.rampElevation || 0) + ((pB.rampElevation || 0) - (pA.rampElevation || 0)) * frac,
      });
    }

    // All skyways float >= 6m above the -14m abyss, so banking pivots cleanly around centerline without S-curve humps
    for (const sp of sampled) {
      if (sp.isGap) sp.isRamp = false;
    }

    // 1. Compute tangents T[0..N-1]
    const tans = [];
    for (let i = 0; i < N; i++) {
      const prev1 = sampled[(i - 1 + N) % N];
      const next1 = sampled[(i + 1) % N];
      const prev2 = sampled[(i - 2 + N) % N];
      const next2 = sampled[(i + 2) % N];
      const cur = sampled[i];
      const pA = prev1.isGap && !cur.isGap ? cur : prev2.isGap && !prev1.isGap ? prev1 : prev2;
      const pB = next1.isGap && !cur.isGap ? cur : next2.isGap && !next1.isGap ? next1 : next2;
      let tx = pB.x - pA.x;
      let ty = pB.y - pA.y;
      let tz = pB.z - pA.z;
      const tLen = Math.hypot(tx, ty, tz) || 1;
      tans.push([tx / tLen, ty / tLen, tz / tLen]);
    }

    // 2. Build Parallel-Transport (Bishop) Frame across closed loop & close holonomy twist
    const ptRights = [];
    {
      let [t0x, t0y, t0z] = tans[0];
      let rx = -t0z, ry = 0, rz = t0x;
      const rL = Math.hypot(rx, rz) || 1;
      rx /= rL; rz /= rL;
      ptRights.push([rx, ry, rz]);

      for (let i = 1; i <= N; i++) {
        const prevT = tans[i - 1];
        const curT = tans[i % N];
        let [nx, ny, nz] = parallelTransportVec(rx, ry, rz, prevT[0], prevT[1], prevT[2], curT[0], curT[1], curT[2]);
        // Re-orthogonalize against curT
        const d = nx * curT[0] + ny * curT[1] + nz * curT[2];
        nx -= curT[0] * d; ny -= curT[1] * d; nz -= curT[2] * d;
        const nL = Math.hypot(nx, ny, nz) || 1;
        rx = nx / nL; ry = ny / nL; rz = nz / nL;
        if (i < N) ptRights.push([rx, ry, rz]);
      }

      // Distribute any subtle holonomy angle smoothly so frame closes to 0.000°
      const [r0x, r0y, r0z] = ptRights[0];
      const cosH = Math.max(-1, Math.min(1, rx * r0x + ry * r0y + rz * r0z));
      const cX = ry * r0z - rz * r0y;
      const cY = rz * r0x - rx * r0z;
      const cZ = rx * r0y - ry * r0x;
      const sinH = t0x * cX + t0y * cY + t0z * cZ;
      const holonomy = Math.atan2(sinH, cosH);
      for (let i = 0; i < N; i++) {
        sampled[i].holonomyOffset = -holonomy * (i / N);
      }
    }

    // 3. Apply twist + clothoid banking cleanly in the Bishop frame
    const nodes = [];
    for (let i = 0; i < N; i++) {
      const cur = sampled[i];
      const prev1 = sampled[(i - 1 + N) % N];
      const next1 = sampled[(i + 1) % N];
      const [tx, ty, tz] = tans[i];
      const [brx, bry, brz] = ptRights[i];

      // orthoUp = normalize(cross(br, tan))
      let oux = bry * tz - brz * ty;
      let ouy = brz * tx - brx * tz;
      let ouz = brx * ty - bry * tx;
      const ouL = Math.hypot(oux, ouy, ouz) || 1;
      oux /= ouL; ouy /= ouL; ouz /= ouL;

      const totalRoll = (cur.twist || 0) + (cur.bank || 0) + (cur.holonomyOffset || 0);
      const cR = Math.cos(totalRoll);
      const sR = Math.sin(totalRoll);

      let rx = brx * cR + oux * sR;
      let ry = bry * cR + ouy * sR;
      let rz = brz * cR + ouz * sR;
      const rLen = Math.hypot(rx, ry, rz) || 1;
      rx /= rLen; ry /= rLen; rz /= rLen;

      // up = normalize(cross(right, tan))
      let ux = ry * tz - rz * ty;
      let uy = rz * tx - rx * tz;
      let uz = rx * ty - ry * tx;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen; uy /= uLen; uz /= uLen;

      const isGapStart = !cur.isGap && next1.isGap;
      const isGapEnd = !cur.isGap && prev1.isGap;

      let nearOtherDeckDist = 999;
      let isUnderpass = false;
      for (let j = 0; j < N; j += 4) {
        const ringDiff = Math.min(Math.abs(j - i), N - Math.abs(j - i));
        if (ringDiff < 36) continue;
        const other = sampled[j];
        const hd = Math.hypot(cur.x - other.x, cur.z - other.z);
        if (hd < nearOtherDeckDist) nearOtherDeckDist = hd;
        if (hd < halfWidth * 2.3 && other.y - cur.y > 4.0) {
          isUnderpass = true;
        }
      }

      nodes.push({
        idx: i,
        x: cur.x,
        y: cur.y,
        z: cur.z,
        s: cur.s,
        fx: tx,
        fy: ty,
        fz: tz,
        rx,
        ry,
        rz,
        ux,
        uy,
        uz,
        bank: cur.bank,
        twist: cur.twist || 0,
        halfWidth,
        isRamp: cur.isRamp,
        isGap: cur.isGap,
        isGapStart,
        isGapEnd,
        rampElevation: cur.isRamp ? (cur.rampElevation || 0) : 0,
        isBridge: cur.y > 2.4 && nearOtherDeckDist >= halfWidth * 2.6,
        isCrossoverDeck: cur.y > 2.4 && nearOtherDeckDist < halfWidth * 2.6,
        isUnderpass,
        nearOtherDeck: nearOtherDeckDist < halfWidth * 2.6,
        slopePitch: Math.asin(Math.max(-0.98, Math.min(0.98, ty))),
      });
    }

    this.nodes = nodes;
    this.startIdx = Math.round(((startDist % closedTotalLen) / closedTotalLen) * N) % N;
    while (this.nodes[this.startIdx].isGap || this.nodes[this.startIdx].isRamp) {
      this.startIdx = (this.startIdx + 1) % N;
    }
    this.lastHintIdx = this.startIdx;

    return this.getStartPose();
  }

  getStartPose() {
    if (this.isGridArena || this.nodes.length === 0) {
      return { x: 0, y: 0, z: 54, yaw: 0, fx: 0, fy: 0, fz: -1, ux: 0, uy: 1, uz: 0, idx: 0 };
    }
    const idx = this.startIdx || 0;
    const n0 = this.nodes[idx];
    const yaw = Math.atan2(-n0.fx, -n0.fz);
    return {
      x: n0.x,
      y: n0.y,
      z: n0.z,
      yaw,
      fx: n0.fx,
      fy: n0.fy,
      fz: n0.fz,
      ux: n0.ux,
      uy: n0.uy,
      uz: n0.uz,
      idx,
    };
  }

  /**
   * 3D Continuous Segment Lookup: handles twisted 90° vertical walls, 180° inverted
   * ceilings, skybridges, and deckSide (+1 top / -1 underside) with zero stair-stepping.
   */
  sampleAtPosition(x, y, z, deckSide = 1, updateHint = true) {
    const nodes = this.nodes;
    const N = nodes.length;
    if (N === 0) return null;

    let bestIdx = this.lastHintIdx;
    let bestScore = Infinity;

    const hint = this.lastHintIdx;
    const window = 24;
    for (let offset = -window; offset <= window; offset++) {
      const idx = (hint + offset + N) % N;
      const n = nodes[idx];
      const offY = deckSide < 0 ? -n.uy * this.deckThickness : 0;
      const offX = deckSide < 0 ? -n.ux * this.deckThickness : 0;
      const offZ = deckSide < 0 ? -n.uz * this.deckThickness : 0;
      const dx = x - (n.x + offX);
      const dy = y - (n.y + offY);
      const dz = z - (n.z + offZ);
      const dScore = dx * dx + dy * dy * 1.4 + dz * dz;
      if (dScore < bestScore) {
        bestScore = dScore;
        bestIdx = idx;
      }
    }

    if (bestScore > 26 * 26) {
      for (let i = 0; i < N; i++) {
        const n = nodes[i];
        const dx = x - n.x;
        const dy = y - n.y;
        const dz = z - n.z;
        const dScore = dx * dx + dy * dy * 2.2 + dz * dz;
        if (dScore < bestScore) {
          bestScore = dScore;
          bestIdx = i;
        }
      }
    }

    if (updateHint) this.lastHintIdx = bestIdx;
    const baseNode = nodes[bestIdx];

    // Full 3D chord projection along centerline segment [A -> B]
    const bdx = x - baseNode.x;
    const bdy = y - baseNode.y;
    const bdz = z - baseNode.z;
    const aheadSign = bdx * baseNode.fx + bdy * baseNode.fy + bdz * baseNode.fz;
    const idxA = aheadSign >= 0 ? bestIdx : (bestIdx - 1 + N) % N;
    const idxB = (idxA + 1) % N;
    const nA = nodes[idxA];
    const nB = nodes[idxB];

    const segX = nB.x - nA.x;
    const segY = nB.y - nA.y;
    const segZ = nB.z - nA.z;
    const segLenSq = segX * segX + segY * segY + segZ * segZ || 1;
    const t = Math.max(0, Math.min(1, ((x - nA.x) * segX + (y - nA.y) * segY + (z - nA.z) * segZ) / segLenSq));

    let onGap = nA.isGap && nB.isGap;
    if (!nA.isGap && nB.isGap) onGap = t > 0.04;
    else if (nA.isGap && !nB.isGap) onGap = t < 0.96;

    const ix = nA.x + segX * t;
    const iy = nA.y + segY * t;
    const iz = nA.z + segZ * t;

    let fx = nA.fx + (nB.fx - nA.fx) * t;
    let fy = nA.fy + (nB.fy - nA.fy) * t;
    let fz = nA.fz + (nB.fz - nA.fz) * t;
    const fLen = Math.hypot(fx, fy, fz) || 1;
    fx /= fLen; fy /= fLen; fz /= fLen;

    let rx = nA.rx + (nB.rx - nA.rx) * t;
    let ry = nA.ry + (nB.ry - nA.ry) * t;
    let rz = nA.rz + (nB.rz - nA.rz) * t;
    const rLen = Math.hypot(rx, ry, rz) || 1;
    rx /= rLen; ry /= rLen; rz /= rLen;

    let ux = nA.ux + (nB.ux - nA.ux) * t;
    let uy = nA.uy + (nB.uy - nA.uy) * t;
    let uz = nA.uz + (nB.uz - nA.uz) * t;
    const uLen = Math.hypot(ux, uy, uz) || 1;
    ux /= uLen; uy /= uLen; uz /= uLen;

    const bank = nA.bank + (nB.bank - nA.bank) * t;
    const twist = (nA.twist || 0) + ((nB.twist || 0) - (nA.twist || 0)) * t;
    const slopePitch = nA.slopePitch + (nB.slopePitch - nA.slopePitch) * t;
    const halfWidth = nA.halfWidth + (nB.halfWidth - nA.halfWidth) * t;

    const interpNode = {
      idx: bestIdx,
      x: ix,
      y: iy,
      z: iz,
      s: nA.s + (nB.s >= nA.s ? nB.s - nA.s : 0) * t,
      fx, fy, fz,
      rx, ry, rz,
      ux, uy, uz,
      bank,
      twist,
      slopePitch,
      halfWidth,
      isRamp: !onGap && (nA.isRamp || nB.isRamp),
      isGap: onGap,
    };

    const dx = x - ix;
    const dy = y - iy;
    const dz = z - iz;
    // True 3D lateral offset in road's tilted/twisted plane & normal distance from deck
    const latOffset = dx * rx + dy * ry + dz * rz;
    const absLat = Math.abs(latOffset);
    const normDist = dx * ux + dy * uy + dz * uz;
    const surfX = ix + rx * latOffset + (deckSide < 0 ? -ux * this.deckThickness : 0);
    const surfY = iy + ry * latOffset + (deckSide < 0 ? -uy * this.deckThickness : 0);
    const surfZ = iz + rz * latOffset + (deckSide < 0 ? -uz * this.deckThickness : 0);

    return {
      node: interpNode,
      idx: bestIdx,
      latOffset,
      absLat,
      normDist,
      roadY: iy + latOffset * ry,
      surfX,
      surfY,
      surfZ,
      onTrack: !onGap && absLat <= halfWidth + 0.35,
      inCorridor: !onGap && absLat <= halfWidth + 2.6,
    };
  }
}
