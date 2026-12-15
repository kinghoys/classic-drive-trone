// Full 3D Surface-Tangent Ackermann Car Kinematics with Möbius Twists & Active Mag-Flip
function rotateAroundAxis(vx, vy, vz, kx, ky, kz, angle) {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const kdv = kx * vx + ky * vy + kz * vz;
  const kxvX = ky * vz - kz * vy;
  const kxvY = kz * vx - kx * vz;
  const kxvZ = kx * vy - ky * vx;
  return [
    vx * c + kxvX * s + kx * kdv * (1 - c),
    vy * c + kxvY * s + ky * kdv * (1 - c),
    vz * c + kxvZ * s + kz * kdv * (1 - c),
  ];
}

export class CarPhysics {
  constructor() {
    this.wheelbase = 2.65;
    this.trackWidth = 1.66;
    this.wheelRadius = 0.358;
    this.maxSteerRad = (30 * Math.PI) / 180;
    this.reset();
  }

  reset(x = 0, z = 8, yaw = 0, y = 6.0) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = yaw;

    // 3D forward unit vector aligned to local road tangent plane
    this.fwdX = -Math.sin(yaw);
    this.fwdY = 0;
    this.fwdZ = -Math.cos(yaw);

    this.speed = 0; // m/s signed (+ forward, - reverse)
    this.steerAngle = 0;
    this.steerLeft = 0;
    this.steerRight = 0;

    this.spinFL = 0;
    this.spinFR = 0;
    this.spinRL = 0;
    this.spinRR = 0;
    this.wheelRpm = 0;

    this.pitch = 0;
    this.roll = 0;
    this.roadPitch = 0;
    this.roadBank = 0;
    this.surfaceNx = 0;
    this.surfaceNy = 1;
    this.surfaceNz = 0;
    this.suspFL = 0;
    this.suspFR = 0;
    this.suspRL = 0;
    this.suspRR = 0;
    this.bounce = 0;
    this.latAccel = 0;
    this.longAccel = 0;

    this.deckSide = 1; // +1 = top asphalt, -1 = Mag-Flip inverted underside
    this.flipCooldown = 0;
    this.flipRoll = 0;
    this.surfLag = 0;
    this.gravityMode = "NORMAL";

    this.gear = "N";
    this.isBraking = false;
    this.isReversing = false;
    this.isDrifting = false;
    this.airborne = false;
    this.offRoad = false;
    this.onRail = false;
    this.railCooldown = 0;
    this.slipFactor = 0;
    this.driftSlip = 0;
    this.brakeStopHold = 0;
    this.safePose = { x, y, z, yaw, deckSide: 1 };
    this.wasRamp = false;
    this.simTime = 0;
    this.events = { landedStrength: 0, railHitStrength: 0, recovered: false, flipped: 0 };
  }

  capturePose(out = {}) {
    out.x = this.x;
    out.y = this.y;
    out.z = this.z;
    out.yaw = this.yaw;
    out.fwdX = this.fwdX;
    out.fwdY = this.fwdY;
    out.fwdZ = this.fwdZ;
    out.speed = this.speed;
    out.steerAngle = this.steerAngle;
    out.steerLeft = this.steerLeft;
    out.steerRight = this.steerRight;
    out.spinFL = this.spinFL;
    out.spinFR = this.spinFR;
    out.spinRL = this.spinRL;
    out.spinRR = this.spinRR;
    out.pitch = this.pitch;
    out.roll = this.roll;
    out.roadPitch = this.roadPitch;
    out.roadBank = this.roadBank;
    out.surfaceNx = this.surfaceNx;
    out.surfaceNy = this.surfaceNy;
    out.surfaceNz = this.surfaceNz;
    out.suspFL = this.suspFL;
    out.suspFR = this.suspFR;
    out.suspRL = this.suspRL;
    out.suspRR = this.suspRR;
    out.flipRoll = this.flipRoll;
    out.deckSide = this.deckSide;
    out.airborne = this.airborne;
    out.bounce = this.bounce;
    out.driftSlip = this.driftSlip;
    out.slipFactor = this.slipFactor;
    out.isBraking = this.isBraking;
    out.isReversing = this.isReversing;
    out.isDrifting = this.isDrifting;
    return out;
  }

  static lerpAngle(a, b, t) {
    let d = b - a;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return a + d * t;
  }

  static interpolatePose(a, b, alpha, out = {}) {
    const t = Math.max(0, Math.min(1, alpha));
    const lerp = (u, v) => u + (v - u) * t;
    out.x = lerp(a.x, b.x);
    out.y = lerp(a.y, b.y);
    out.z = lerp(a.z, b.z);
    out.yaw = CarPhysics.lerpAngle(a.yaw, b.yaw, t);

    let fx = lerp(a.fwdX ?? -Math.sin(a.yaw), b.fwdX ?? -Math.sin(b.yaw));
    let fy = lerp(a.fwdY ?? 0, b.fwdY ?? 0);
    let fz = lerp(a.fwdZ ?? -Math.cos(a.yaw), b.fwdZ ?? -Math.cos(b.yaw));
    const fLen = Math.hypot(fx, fy, fz) || 1;
    out.fwdX = fx / fLen;
    out.fwdY = fy / fLen;
    out.fwdZ = fz / fLen;

    out.speed = lerp(a.speed, b.speed);
    out.steerAngle = lerp(a.steerAngle, b.steerAngle);
    out.steerLeft = lerp(a.steerLeft, b.steerLeft);
    out.steerRight = lerp(a.steerRight, b.steerRight);
    out.spinFL = lerp(a.spinFL, b.spinFL);
    out.spinFR = lerp(a.spinFR, b.spinFR);
    out.spinRL = lerp(a.spinRL, b.spinRL);
    out.spinRR = lerp(a.spinRR, b.spinRR);
    out.pitch = lerp(a.pitch, b.pitch);
    out.roll = lerp(a.roll, b.roll);
    out.roadPitch = lerp(a.roadPitch, b.roadPitch);
    out.roadBank = lerp(a.roadBank, b.roadBank);

    let snx = lerp(a.surfaceNx ?? 0, b.surfaceNx ?? 0);
    let sny = lerp(a.surfaceNy ?? 1, b.surfaceNy ?? 1);
    let snz = lerp(a.surfaceNz ?? 0, b.surfaceNz ?? 0);
    const snLen = Math.hypot(snx, sny, snz) || 1;
    out.surfaceNx = snx / snLen;
    out.surfaceNy = sny / snLen;
    out.surfaceNz = snz / snLen;

    out.suspFL = lerp(a.suspFL || 0, b.suspFL || 0);
    out.suspFR = lerp(a.suspFR || 0, b.suspFR || 0);
    out.suspRL = lerp(a.suspRL || 0, b.suspRL || 0);
    out.suspRR = lerp(a.suspRR || 0, b.suspRR || 0);

    // Avoid lerping across discontinuous jump when flipRoll resets from 0 to PI
    out.flipRoll = Math.abs((b.flipRoll || 0) - (a.flipRoll || 0)) > 1.8 ? (b.flipRoll || 0) : lerp(a.flipRoll || 0, b.flipRoll || 0);
    out.deckSide = b.deckSide ?? 1;
    out.airborne = b.airborne;
    out.bounce = lerp(a.bounce, b.bounce);
    out.driftSlip = lerp(a.driftSlip, b.driftSlip);
    out.slipFactor = lerp(a.slipFactor, b.slipFactor);
    out.isBraking = b.isBraking;
    out.isReversing = b.isReversing;
    out.isDrifting = b.isDrifting;
    return out;
  }

  step(dt, input, track = null) {
    this.simTime += dt;
    this.events.landedStrength = 0;
    this.events.railHitStrength = 0;
    this.events.recovered = false;
    this.events.flipped = 0;

    if (this.flipCooldown > 0) this.flipCooldown = Math.max(0, this.flipCooldown - dt);
    if (this.flipRoll > 0) this.flipRoll = Math.max(0, this.flipRoll - (Math.PI / 0.28) * dt);
    if (this.surfLag > 0) this.surfLag = Math.max(0, this.surfLag - (1.15 / 0.28) * dt);

    const throttle = !!input.throttle;
    const brake = !!input.brake;
    const handbrake = !!input.handbrake;
    const flipBtn = !!input.flip;
    const rawSteer = Math.max(-1, Math.min(1, Number(input.steer) || 0));

    const absSpd = Math.abs(this.speed);
    const speedLockScale = 1 / (1 + Math.pow(absSpd / 15.0, 1.35));
    const minHighwayScale = 0.21 + 0.04 * this.slipFactor;
    const effectiveMaxSteer = this.maxSteerRad * Math.max(minHighwayScale, speedLockScale);
    const targetSteer = rawSteer * effectiveMaxSteer;

    const steerRate = targetSteer !== 0 ? 5.4 : 9.2;
    this.steerAngle += (targetSteer - this.steerAngle) * (1 - Math.exp(-steerRate * dt));
    if (Math.abs(this.steerAngle) < 0.0015 && targetSteer === 0) this.steerAngle = 0;

    if (Math.abs(this.steerAngle) > 0.002) {
      const sign = Math.sign(this.steerAngle);
      const absA = Math.abs(this.steerAngle);
      const R = this.wheelbase / Math.tan(absA);
      const inner = Math.atan(this.wheelbase / Math.max(0.8, R - this.trackWidth * 0.5));
      const outer = Math.atan(this.wheelbase / (R + this.trackWidth * 0.5));
      if (sign > 0) {
        this.steerLeft = inner;
        this.steerRight = outer;
      } else {
        this.steerLeft = -outer;
        this.steerRight = -inner;
      }
    } else {
      this.steerLeft = 0;
      this.steerRight = 0;
    }

    const preSample = track ? track.sampleAtPosition(this.x, this.y, this.z, this.deckSide) : null;

    // Active Mag-Flip (E / FLIP): seamlessly phase-roll onto opposite road surface!
    if (flipBtn && !this.airborne && this.flipCooldown <= 0 && preSample && preSample.onTrack && !preSample.node.isGap && !preSample.node.isRamp) {
      this.deckSide = -this.deckSide;
      this.flipCooldown = 0.44;
      this.flipRoll = Math.PI;
      this.surfLag = track ? track.deckThickness : 1.15;
      this.events.flipped = this.deckSide;

      // Keep car aligned forward tangent along the flipped normal
      const n = preSample.node;
      const effNx = n.ux * this.deckSide;
      const effNy = n.uy * this.deckSide;
      const effNz = n.uz * this.deckSide;
      this.surfaceNx = effNx;
      this.surfaceNy = effNy;
      this.surfaceNz = effNz;
    }

    const prevSpeed = this.speed;
    const maxForward = 48;
    const maxReverse = 12;
    this.isBraking = false;
    this.isReversing = false;
    const airCtrl = this.airborne ? 0.15 : 1.0;

    if (throttle && this.speed < -0.4) {
      this.speed = Math.min(0, this.speed + 26 * dt * airCtrl);
      this.isBraking = true;
      this.brakeStopHold = 0;
    } else if (throttle && !this.airborne) {
      this.brakeStopHold = 0;
      const spdFrac = Math.max(0, this.speed / maxForward);
      const enginePush = 17.5 * (1 - spdFrac * 0.60);
      this.speed = Math.min(maxForward, this.speed + enginePush * dt);
    } else if (brake && !this.airborne) {
      if (this.speed > 0.45) {
        this.speed = Math.max(0, this.speed - 28 * dt);
        this.isBraking = true;
        this.brakeStopHold = 0;
      } else {
        this.speed = Math.min(0, this.speed);
        this.brakeStopHold += dt;
        if (this.brakeStopHold > 0.18) {
          this.speed = Math.max(-maxReverse, this.speed - 11.5 * dt);
          this.isReversing = true;
        } else {
          this.isBraking = true;
        }
      }
    } else {
      this.brakeStopHold = 0;
      const drag = ((this.offRoad ? 3.8 : 1.55) + Math.abs(this.speed) * (this.airborne ? 0.025 : 0.08)) * dt;
      if (this.speed > 0) this.speed = Math.max(0, this.speed - drag);
      else if (this.speed < 0) this.speed = Math.min(0, this.speed + drag);
    }

    if (handbrake && !this.airborne && Math.abs(this.speed) > 0.3) {
      const steeringActive = Math.abs(this.steerAngle) > 0.025 && Math.abs(this.speed) > 8.0;
      const hb = (throttle ? 0.5 : steeringActive ? 3.5 : 14.5) * dt;
      if (this.speed > 0) this.speed = Math.max(0, this.speed - hb);
      else this.speed = Math.min(0, this.speed + hb);
    }

    // 3D slope gravity assist/resistance along car's actual vertical climb component (works at 0°, 90°, 180°)
    if (!this.airborne && preSample && preSample.onTrack) {
      if (Math.abs(this.speed) > 0.4) {
        this.speed = Math.max(-maxReverse, Math.min(maxForward + 4, this.speed - this.fwdY * 5.2 * dt));
      }
    }

    this.longAccel = (this.speed - prevSpeed) / Math.max(0.004, dt);

    // Smooth Drift State
    this.isDrifting = !this.airborne && handbrake && Math.abs(this.speed) > 8.0 && Math.abs(this.steerAngle) > 0.025;
    this.slipFactor += ((this.isDrifting ? 1 : 0) - this.slipFactor) * (1 - Math.exp(-(this.isDrifting ? 5.5 : 7.5) * dt));
    if (this.slipFactor < 0.002 && !this.isDrifting) this.slipFactor = 0;

    // 3D Turning around effective local surface normal `effUp = (surfaceNx, surfaceNy, surfaceNz)`
    let angularVel = 0;
    if (!this.airborne && Math.abs(this.speed) > 0.08 && Math.abs(this.steerAngle) > 0.001) {
      const grip = 1.0 + 0.22 * this.slipFactor;
      const rawAngVel = (this.speed / this.wheelbase) * Math.tan(this.steerAngle) * grip;
      const maxYawRate = 1.85 + 0.35 * this.slipFactor;
      angularVel = Math.max(-maxYawRate, Math.min(maxYawRate, rawAngVel));
      const [rfx, rfy, rfz] = rotateAroundAxis(
        this.fwdX, this.fwdY, this.fwdZ,
        this.surfaceNx, this.surfaceNy, this.surfaceNz,
        angularVel * dt
      );
      this.fwdX = rfx;
      this.fwdY = rfy;
      this.fwdZ = rfz;
    }

    const steerFrac = effectiveMaxSteer > 0.001 ? Math.max(-1, Math.min(1, this.steerAngle / effectiveMaxSteer)) : 0;
    const targetDriftSlip = this.isDrifting ? steerFrac * 0.34 : 0;
    this.driftSlip += (targetDriftSlip - this.driftSlip) * (1 - Math.exp(-(this.isDrifting ? 5.2 : 7.5) * dt));
    if (Math.abs(this.driftSlip) < 0.001 && targetDriftSlip === 0) this.driftSlip = 0;

    // Velocity heading in 3D surface tangent plane (fwd rotated by -driftSlip * 0.55 around surface normal)
    const [mfx, mfy, mfz] = rotateAroundAxis(
      this.fwdX, this.fwdY, this.fwdZ,
      this.surfaceNx, this.surfaceNy, this.surfaceNz,
      -this.driftSlip * 0.55
    );

    if (!this.airborne) {
      this.x += mfx * this.speed * dt;
      this.y += mfy * this.speed * dt;
      this.z += mfz * this.speed * dt;
    } else {
      this.vy -= 19.5 * dt;
      this.x += this.vx * dt;
      this.y += this.vy * dt;
      this.z += this.vz * dt;
    }

    // 3D Surface Adhesion, Wall/Ceiling Guardrails & Jump Launches
    if (track) {
      const postSample = track.sampleAtPosition(this.x, this.y, this.z, this.deckSide);
      const n = postSample.node;
      const effNx = n.ux * this.deckSide;
      const effNy = n.uy * this.deckSide;
      const effNz = n.uz * this.deckSide;

      const effNormDist =
        (this.x - postSample.surfX) * effNx +
        (this.y - postSample.surfY) * effNy +
        (this.z - postSample.surfZ) * effNz;

      const onDeck = !n.isGap && postSample.absLat <= n.halfWidth + 0.55 && Math.abs(effNormDist) <= 3.0;
      this.offRoad = !onDeck && !this.airborne;

      if (this.railCooldown > 0) this.railCooldown = Math.max(0, this.railCooldown - dt);
      const railHalf = n.halfWidth - 0.85;
      const touchingRail =
        !n.isGap &&
        Math.abs(effNormDist) <= 2.4 &&
        postSample.absLat > railHalf &&
        postSample.absLat < n.halfWidth + 4.5;

      let clampedLat = postSample.latOffset;
      if (touchingRail) {
        const sign = Math.sign(postSample.latOffset);
        clampedLat = sign * railHalf;

        // Lateral velocity pushing directly into guardrail (invariant to 90° walls / 180° flips)
        const intoWallSpeed = Math.max(
          0,
          (this.fwdX * n.rx + this.fwdY * n.ry + this.fwdZ * n.rz) * sign * this.speed
        );

        if (!this.onRail && this.railCooldown <= 0 && intoWallSpeed > 2.2) {
          const strength = Math.min(1, intoWallSpeed / 18);
          this.events.railHitStrength = Math.max(this.events.railHitStrength, strength);
          this.roll -= sign * this.deckSide * strength * 0.035;
          this.railCooldown = 0.35;
        }

        // Deflect 3D forward tangent smoothly along track tangent direction
        const dirSign = this.fwdX * n.fx + this.fwdY * n.fy + this.fwdZ * n.fz >= 0 ? 1 : -1;
        const alignRate = intoWallSpeed > 1.5 ? 10.5 : 4.2;
        const blend = Math.min(1, dt * alignRate);
        this.fwdX += (n.fx * dirSign - this.fwdX) * blend;
        this.fwdY += (n.fy * dirSign - this.fwdY) * blend;
        this.fwdZ += (n.fz * dirSign - this.fwdZ) * blend;
        const fL = Math.hypot(this.fwdX, this.fwdY, this.fwdZ) || 1;
        this.fwdX /= fL; this.fwdY /= fL; this.fwdZ /= fL;

        this.speed *= Math.exp(-(0.65 + Math.min(1.6, intoWallSpeed * 0.08)) * dt);
      }
      this.onRail = touchingRail;

      const wasAir = this.airborne;
      if (!this.airborne && n.isRamp && Math.abs(this.speed) > 10) {
        this.wasRamp = true;
      }

      if (!this.airborne && this.wasRamp && (n.isGap || !n.isRamp)) {
        this.wasRamp = false;
        this.airborne = true;
        const kick = Math.max(1.4, Math.abs(this.speed) * 0.02);
        this.vx = mfx * this.speed + effNx * kick;
        this.vy = Math.min(6.4, mfy * this.speed + effNy * kick);
        this.vz = mfz * this.speed + effNz * kick;
      } else if (!this.airborne && (n.isGap || !onDeck)) {
        // Drove off chasm lip or off edge of suspended skyway
        this.airborne = true;
        this.vx = mfx * this.speed;
        this.vy = mfy * this.speed;
        this.vz = mfz * this.speed;
      }

      if (this.airborne) {
        const normalVel = this.vx * effNx + this.vy * effNy + this.vz * effNz;
        if (!n.isGap && postSample.absLat <= n.halfWidth + 0.55 && effNormDist <= 0.15 && effNormDist >= -2.5 && normalVel <= 0) {
          // Clean landing back onto track surface
          this.x = n.x + n.rx * postSample.latOffset + (this.deckSide < 0 ? -n.ux * track.deckThickness : 0);
          this.y = n.y + n.ry * postSample.latOffset + (this.deckSide < 0 ? -n.uy * track.deckThickness : 0);
          this.z = n.z + n.rz * postSample.latOffset + (this.deckSide < 0 ? -n.uz * track.deckThickness : 0);
          if (wasAir && normalVel < -3) {
            const impact = Math.min(1, Math.abs(normalVel) / 16);
            this.pitch -= Math.min(0.055, Math.abs(normalVel) * 0.004);
            this.events.landedStrength = Math.max(this.events.landedStrength, impact);
          }
          // Project velocity cleanly onto car forward tangent
          this.speed = Math.max(-maxReverse, Math.min(maxForward, this.vx * this.fwdX + this.vy * this.fwdY + this.vz * this.fwdZ));
          this.vx = 0; this.vy = 0; this.vz = 0;
          this.airborne = false;
        } else if (this.y < -16.0) {
          // Recover cleanly onto last safe upright track pose
          this.x = this.safePose.x;
          this.y = this.safePose.y;
          this.z = this.safePose.z;
          this.yaw = this.safePose.yaw;
          this.fwdX = -Math.sin(this.yaw);
          this.fwdY = 0;
          this.fwdZ = -Math.cos(this.yaw);
          this.deckSide = 1;
          this.flipRoll = 0;
          this.surfLag = 0;
          this.surfaceNx = 0;
          this.surfaceNy = 1;
          this.surfaceNz = 0;
          this.vx = 0; this.vy = 0; this.vz = 0;
          this.speed = 0;
          this.airborne = false;
          this.events.recovered = true;
        }
      } else {
        // Glue cleanly onto 3D twisted/banked/inverted surface with zero floor jitter
        const deckOff = this.deckSide < 0 ? -track.deckThickness : 0;
        let baseX = n.x + n.rx * clampedLat + n.ux * deckOff + effNx * this.surfLag;
        let baseY = n.y + n.ry * clampedLat + n.uy * deckOff + effNy * this.surfLag;
        let baseZ = n.z + n.rz * clampedLat + n.uz * deckOff + effNz * this.surfLag;

        this.x = baseX;
        this.y = baseY;
        this.z = baseZ;
        this.vx = 0; this.vy = 0; this.vz = 0;

        if (onDeck && !n.isRamp && !n.isGap && this.deckSide > 0 && n.uy > 0.75) {
          this.safePose = { x: n.x, y: n.y, z: n.z, yaw: Math.atan2(-n.fx, -n.fz), deckSide: 1 };
        }
      }

      // Fit 4-wheel road contact plane so zero tires ever sink on concave curves or steep twists!
      let targetNx = 0, targetNy = 1, targetNz = 0;
      let targetSuspFL = 0, targetSuspFR = 0, targetSuspRL = 0, targetSuspRR = 0;
      let planeFitOk = false;

      if (this.airborne) {
        const airPitch = Math.max(-0.36, Math.min(0.32, this.vy * 0.025));
        const hL = Math.hypot(this.fwdX, this.fwdZ) || 1;
        const hFx = this.fwdX / hL, hFz = this.fwdZ / hL;
        targetNx = -hFx * Math.sin(airPitch);
        targetNy = Math.cos(airPitch);
        targetNz = -hFz * Math.sin(airPitch);
        this.roadPitch = airPitch;
        this.roadBank = 0;
      } else {
        targetNx = effNx;
        targetNy = effNy;
        targetNz = effNz;

        if (onDeck && this.surfLag <= 0.001) {
          // Visual right axis matching scene.js basis: cross(fwd, effN)
          let crX = this.fwdY * effNz - this.fwdZ * effNy;
          let crY = this.fwdZ * effNx - this.fwdX * effNz;
          let crZ = this.fwdX * effNy - this.fwdY * effNx;
          const crL = Math.hypot(crX, crY, crZ) || 1;
          crX /= crL; crY /= crL; crZ /= crL;

          const sampleFootprint = (lx, fzFwd) => {
            const wx = this.x + crX * lx + this.fwdX * fzFwd;
            const wy = this.y + crY * lx + this.fwdY * fzFwd;
            const wz = this.z + crZ * lx + this.fwdZ * fzFwd;
            return track.sampleAtPosition(wx, wy, wz, this.deckSide, false);
          };

          const sFL = sampleFootprint(-0.84, 1.155);
          const sFR = sampleFootprint(0.83, 1.155);
          const sRL = sampleFootprint(-0.82, -1.495);
          const sRR = sampleFootprint(0.82, -1.495);

          if (sFL && sFR && sRL && sRR && !sFL.node.isGap && !sFR.node.isGap && !sRL.node.isGap && !sRR.node.isGap) {
            planeFitOk = true;
            // Fitted longitudinal & lateral axes across full 2.65m x 1.66m wheelbase
            let sfX = 0.5 * (sFL.surfX + sFR.surfX) - 0.5 * (sRL.surfX + sRR.surfX);
            let sfY = 0.5 * (sFL.surfY + sFR.surfY) - 0.5 * (sRL.surfY + sRR.surfY);
            let sfZ = 0.5 * (sFL.surfZ + sFR.surfZ) - 0.5 * (sRL.surfZ + sRR.surfZ);
            const sfL = Math.hypot(sfX, sfY, sfZ) || 1;
            sfX /= sfL; sfY /= sfL; sfZ /= sfL;

            let srX = 0.5 * (sFR.surfX + sRR.surfX) - 0.5 * (sFL.surfX + sRL.surfX);
            let srY = 0.5 * (sFR.surfY + sRR.surfY) - 0.5 * (sFL.surfY + sRL.surfY);
            let srZ = 0.5 * (sFR.surfZ + sRR.surfZ) - 0.5 * (sFL.surfZ + sRL.surfZ);
            const srL = Math.hypot(srX, srY, srZ) || 1;
            srX /= srL; srY /= srL; srZ /= srL;

            // Plane up = normalize(cross(bankRight, slopeFwd))
            let upX = srY * sfZ - srZ * sfY;
            let upY = srZ * sfX - srX * sfZ;
            let upZ = srX * sfY - srY * sfX;
            const upL = Math.hypot(upX, upY, upZ) || 1;
            upX /= upL; upY /= upL; upZ /= upL;

            // Ensure fitted normal faces same hemisphere as effN
            if (upX * effNx + upY * effNy + upZ * effNz < 0) {
              upX = -upX; upY = -upY; upZ = -upZ;
            }
            targetNx = upX; targetNy = upY; targetNz = upZ;

            // Measure road height under each wheel relative to the fitted chassis plane at (this.x, this.y, this.z)
            const wheelGap = (s, lx, fzFwd) => {
              const wX = this.x + crX * lx + this.fwdX * fzFwd;
              const wY = this.y + crY * lx + this.fwdY * fzFwd;
              const wZ = this.z + crZ * lx + this.fwdZ * fzFwd;
              return (s.surfX - wX) * upX + (s.surfY - wY) * upY + (s.surfZ - wZ) * upZ;
            };
            const dFL = wheelGap(sFL, -0.84, 1.155);
            const dFR = wheelGap(sFR, 0.83, 1.155);
            const dRL = wheelGap(sRL, -0.82, -1.495);
            const dRR = wheelGap(sRR, 0.82, -1.495);

            // Lift chassis cleanly so the highest wheel footprint + sub-quad twist stays above asphalt!
            const lift = Math.max(0, dFL, dFR, dRL, dRR) + 0.018;
            this.x += upX * lift;
            this.y += upY * lift;
            this.z += upZ * lift;

            targetSuspFL = Math.max(-0.085, Math.min(0.02, dFL - lift));
            targetSuspFR = Math.max(-0.085, Math.min(0.02, dFR - lift));
            targetSuspRL = Math.max(-0.085, Math.min(0.02, dRL - lift));
            targetSuspRR = Math.max(-0.085, Math.min(0.02, dRR - lift));
          }
        }

        this.roadPitch = Math.asin(Math.max(-0.98, Math.min(0.98, this.fwdY)));
        this.roadBank = n.bank || 0;
      }

      // Match 4-wheel fitted plane directly on-track (eliminates twist burial!) with smooth air/flip blend
      const tiltRate = this.airborne || this.surfLag > 0.001 ? 16 : planeFitOk ? 140 : 45;
      const tiltDamp = 1 - Math.exp(-tiltRate * dt);
      this.surfaceNx += (targetNx - this.surfaceNx) * tiltDamp;
      this.surfaceNy += (targetNy - this.surfaceNy) * tiltDamp;
      this.surfaceNz += (targetNz - this.surfaceNz) * tiltDamp;
      const snL = Math.hypot(this.surfaceNx, this.surfaceNy, this.surfaceNz) || 1;
      this.surfaceNx /= snL; this.surfaceNy /= snL; this.surfaceNz /= snL;

      const wsDamp = 1 - Math.exp(-110 * dt);
      this.suspFL += (targetSuspFL - this.suspFL) * wsDamp;
      this.suspFR += (targetSuspFR - this.suspFR) * wsDamp;
      this.suspRL += (targetSuspRL - this.suspRL) * wsDamp;
      this.suspRR += (targetSuspRR - this.suspRR) * wsDamp;

      // Keep car forward strictly orthogonal to smoothed surface normal
      const fDotN = this.fwdX * this.surfaceNx + this.fwdY * this.surfaceNy + this.fwdZ * this.surfaceNz;
      this.fwdX -= this.surfaceNx * fDotN;
      this.fwdY -= this.surfaceNy * fDotN;
      this.fwdZ -= this.surfaceNz * fDotN;
      const fLen = Math.hypot(this.fwdX, this.fwdY, this.fwdZ) || 1;
      this.fwdX /= fLen; this.fwdY /= fLen; this.fwdZ /= fLen;
      this.yaw = Math.atan2(-this.fwdX, -this.fwdZ);

      // Update Gravity Telemetry Mode label
      if (this.deckSide < 0 || this.surfaceNy < -0.45) this.gravityMode = "INVERTED";
      else if (this.surfaceNy < 0.55) this.gravityMode = "90° WALL";
      else this.gravityMode = "NORMAL";
    } else {
      const bound = 240;
      if (Math.abs(this.x) > bound) { this.x = Math.sign(this.x) * bound; this.speed *= 0.65; }
      if (Math.abs(this.z) > bound) { this.z = Math.sign(this.z) * bound; this.speed *= 0.65; }
    }

    // Exact ground-matched wheel spin (radians)
    const baseOmega = this.speed / this.wheelRadius;
    const rearLaunchSpin = throttle && !this.airborne && this.speed >= 0 && this.speed < 12 ? 4.5 : 0;
    const rearDriftSpin = this.isDrifting ? 8.0 : 0;
    const frontOmega = handbrake && !this.airborne && this.speed > 5 ? baseOmega * 0.72 : baseOmega;
    const rearOmega = handbrake && !throttle && !this.airborne && this.speed > 4 ? baseOmega * 0.12 : baseOmega + rearLaunchSpin + rearDriftSpin;

    this.spinFL += frontOmega * dt;
    this.spinFR += frontOmega * dt;
    this.spinRL += rearOmega * dt;
    this.spinRR += rearOmega * dt;
    this.wheelRpm = Math.round((Math.abs(baseOmega) / (Math.PI * 2)) * 60);

    // Suspension weight-transfer pitch & roll
    this.latAccel = this.speed * angularVel;
    const targetPitch = Math.max(-0.048, Math.min(0.042, this.longAccel * 0.0018));
    const targetRoll = Math.max(-0.065, Math.min(0.065, -this.latAccel * 0.0042));
    const suspDamp = 1 - Math.exp(-11 * dt);
    this.pitch += (targetPitch - this.pitch) * suspDamp;
    this.roll += (targetRoll - this.roll) * suspDamp;

    this.bounce = this.airborne
      ? 0
      : Math.sin(this.simTime * 12.0) * (Math.abs(this.speed) > 0.5 ? 0.0022 : 0.001);

    const kmh = Math.abs(this.speed) * 3.6;
    if (this.speed < -0.3) this.gear = "R";
    else if (kmh < 1.5 && !throttle) this.gear = "N";
    else if (kmh < 36) this.gear = "1";
    else if (kmh < 72) this.gear = "2";
    else if (kmh < 108) this.gear = "3";
    else if (kmh < 144) this.gear = "4";
    else this.gear = "5";
  }

  get kmh() {
    return Math.round(Math.abs(this.speed) * 3.6);
  }
}
