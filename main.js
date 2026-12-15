import { CarPhysics } from "./carPhysics.js?v=23";
import { ClassicDriveScene } from "./scene.js?v=23";
import { TRACK_DEFS, TrackSystem } from "./tracks.js?v=23";
import { CyberAudioEngine } from "./audio.js?v=23";
import { OpponentWallSystem } from "./arena.js?v=23";
import { TronGridArena } from "./tronGridArena.js?v=23";
import { ArenaNetClient } from "./netClient.js?v=23";

const canvas = document.getElementById("scene-canvas");
const loadingBadge = document.getElementById("loading-badge");
const hudSpeed = document.getElementById("hud-speed");
const hudGear = document.getElementById("hud-gear");
const hudSteer = document.getElementById("hud-steer");
const hudRpm = document.getElementById("hud-rpm");
const hudAlt = document.getElementById("hud-alt");
const hudLap = document.getElementById("hud-lap");
const hudGrav = document.getElementById("hud-grav");
const hudTakedowns = document.getElementById("hud-takedowns");
const hudNet = document.getElementById("hud-net");
const arenaBanner = document.getElementById("arena-banner");
const steerDot = document.getElementById("steer-dot");

const btnCam = document.getElementById("btn-cam");
const btnLights = document.getElementById("btn-lights");
const btnSound = document.getElementById("btn-sound");
const btnReset = document.getElementById("btn-reset");
const btnBike = document.getElementById("btn-bike");
const btnNet = document.getElementById("btn-net");
const btnMood = document.getElementById("btn-mood");
const swatches = document.querySelectorAll(".swatch");
const trackBtns = document.querySelectorAll(".track-btn");
const trackSubtitle = document.getElementById("track-subtitle");

const trackSys = new TrackSystem();
const phys = new CarPhysics();
const audio = new CyberAudioEngine();
const arena3d = new OpponentWallSystem();
const gridArena = new TronGridArena();
const net = new ArenaNetClient();
const scene = new ClassicDriveScene(canvas, () => {
  if (loadingBadge) loadingBadge.classList.add("hidden");
});

let bannerTimer = 0;
let lastBannerText = "";
function showArenaBanner(text, holdSec = 2.0) {
  if (!arenaBanner || !text) return;
  if (lastBannerText !== text) {
    lastBannerText = text;
    arenaBanner.textContent = text;
  }
  arenaBanner.classList.remove("hidden");
  bannerTimer = Math.max(bannerTimer, holdSec);
}

const prevPose = phys.capturePose({});
const currPose = phys.capturePose({});
const renderPose = phys.capturePose({});

const FIXED_DT = 1 / 120;
let accum = 0;

let lapStartTime = performance.now();
let prevIdx = 3;
let passedHalf = false;

function syncPoseSnapshot() {
  phys.capturePose(prevPose);
  phys.capturePose(currPose);
  phys.capturePose(renderPose);
  accum = 0;
}

function loadTrack(trackId) {
  const start = trackSys.buildTrack(trackId);
  scene.buildTrackMeshes(trackSys);

  if (trackSys.isGridArena) {
    setBikeMode(true, false);
    arena3d.setActive(false, trackSys, phys);
    gridArena.active = true;
    gridArena.reset(scene.activeAccentHex, false);
    scene.resetCamera(0, 0);
    gridArena.buildRenderPose(renderPose);
    accum = 0;
    showArenaBanner(gridArena.statusBanner, 2.8);
  } else {
    if (net.status !== "offline") net.disconnect();
    gridArena.active = false;
    phys.reset(start.x, start.z, start.yaw, start.y);
    scene.resetCamera(start.yaw, 0);
    syncPoseSnapshot();
    arena3d.setActive(scene.vehicleMode === "tron", trackSys, phys);
    bannerTimer = 0;
    if (arenaBanner) arenaBanner.classList.add("hidden");
  }

  lapStartTime = performance.now();
  prevIdx = start.idx;
  passedHalf = false;

  const def = TRACK_DEFS.find((t) => t.id === trackId);
  if (trackSubtitle && def) trackSubtitle.textContent = def.desc;
  trackBtns.forEach((b) => b.classList.toggle("active", b.dataset.track === trackId));
}

function resetCar() {
  if (gridArena.active) {
    if (net.status === "online") {
      net.sendReset();
      return;
    }
    gridArena.reset(scene.activeAccentHex, true);
    scene.resetCamera(0, 0);
    gridArena.buildRenderPose(renderPose);
    accum = 0;
    showArenaBanner(gridArena.statusBanner, 2.2);
    lapStartTime = performance.now();
    return;
  }
  const start = trackSys.getStartPose();
  trackSys.lastHintIdx = start.idx;
  phys.reset(start.x, start.z, start.yaw, start.y);
  scene.resetCamera(start.yaw, 0);
  syncPoseSnapshot();
  if (arena3d.active) arena3d.reset(trackSys, phys);
  lapStartTime = performance.now();
  prevIdx = start.idx;
  passedHalf = false;
}

loadTrack("mobius");

const CAM_MODES = [
  { id: "chase", label: "📷 Chase Cam" },
  { id: "wheel", label: "🛞 Wheel Cam" },
  { id: "cockpit", label: "🚘 Cockpit Cam" },
  { id: "orbit", label: "🔄 Orbit Cam" },
];
let camIdx = 0;

function cycleCamera() {
  camIdx = (camIdx + 1) % CAM_MODES.length;
  scene.cameraMode = CAM_MODES[camIdx].id;
  if (btnCam) btnCam.textContent = CAM_MODES[camIdx].label;
}

// Physical KeyboardEvent.code bindings (AZERTY / QWERTY layout safe per `input-systems`)
const input = {
  throttle: false,
  brake: false,
  left: false,
  right: false,
  handbrake: false,
};
let flipQueued = false;
let prevGpFlip = false;

function toggleSoundUI() {
  audio.init();
  const muted = audio.setMuted(!audio.muted);
  if (btnSound) {
    btnSound.textContent = muted ? "🔇 Muted" : "🔊 Sound On";
    btnSound.classList.toggle("active", !muted);
  }
}

function toggleLightsUI() {
  const on = scene.toggleHeadlights();
  if (btnLights) {
    btnLights.textContent = on ? "💡 Lights On" : "💡 Lights Off";
    btnLights.classList.toggle("active", on);
  }
}

const MOODS = [
  { id: "cyber", label: "🌃 Cyber" },
  { id: "tron", label: "⚡ TRON" },
  { id: "solar", label: "🌅 Solar" },
  { id: "rain", label: "🌧️ Storm" },
];
let moodIdx = 0;

function applyMood(idx) {
  moodIdx = ((idx % MOODS.length) + MOODS.length) % MOODS.length;
  const m = MOODS[moodIdx];
  scene.setMood(m.id);
  if (btnMood) btnMood.textContent = m.label;
}

function cycleMoodUI() {
  applyMood(moodIdx + 1);
}

let customPaintPicked = false;
function setBikeMode(enabled, syncArena = true) {
  const next = enabled ? "tron" : "ferrari";
  if (next === "tron" && !customPaintPicked) {
    scene.setPaintColor("#00f0ff");
    swatches.forEach((s) => s.classList.toggle("active", s.dataset.paint === "#00f0ff"));
  }
  scene.setVehicleMode(next);
  audio.setVehicleMode(next);
  if (btnBike) {
    btnBike.textContent = next === "tron" ? "🏍️ TRON On" : "🏍️ TRON Bike";
    btnBike.classList.toggle("tron-active", next === "tron");
  }
  if (hudTakedowns) hudTakedowns.classList.toggle("hidden", next !== "tron");

  if (next === "tron" && MOODS[moodIdx].id === "cyber") {
    applyMood(1);
  } else if (next === "ferrari" && MOODS[moodIdx].id === "tron") {
    applyMood(0);
  }

  if (syncArena) {
    if (next === "ferrari" && trackSys.isGridArena) {
      loadTrack("mobius");
      return;
    }
    arena3d.setActive(next === "tron" && !trackSys.isGridArena, trackSys, phys);
  }
}

function toggleBikeUI() {
  setBikeMode(scene.vehicleMode !== "tron", true);
}

function toggleOnlineUI() {
  if (net.status === "online" || net.status === "connecting") {
    net.disconnect();
    showArenaBanner("DISCONNECTED — LOCAL SOLO ARENA", 1.8);
    return;
  }
  if (!trackSys.isGridArena) loadTrack("grid");
  net.connect(null, scene.activeAccentHex);
}

net.onStatusChange = (status) => {
  if (btnNet) {
    btnNet.classList.toggle("net-active", status === "online");
    btnNet.textContent =
      status === "online" ? "🌐 Online" : status === "connecting" ? "🌐 Connecting…" : "🌐 Go Online";
  }
  if (hudNet) {
    hudNet.classList.toggle("hidden", status === "offline");
    hudNet.classList.toggle("err", status === "error");
    if (status === "error") {
      hudNet.textContent = "SERVER OFFLINE (4181)";
      showArenaBanner("RUN node server.mjs (PORT 4181) FOR ONLINE PVP", 2.8);
    }
  }
};

window.addEventListener("keydown", (e) => {
  audio.init();
  const c = e.code;
  if (c === "KeyW" || c === "ArrowUp") { e.preventDefault(); input.throttle = true; }
  else if (c === "KeyS" || c === "ArrowDown") { e.preventDefault(); input.brake = true; }
  else if (c === "KeyA" || c === "ArrowLeft") { e.preventDefault(); input.left = true; }
  else if (c === "KeyD" || c === "ArrowRight") { e.preventDefault(); input.right = true; }
  else if (c === "Space") { e.preventDefault(); input.handbrake = true; }
  else if (c === "KeyE" && !e.repeat) { flipQueued = true; }
  else if (c === "KeyT" && !e.repeat) { toggleBikeUI(); }
  else if (c === "KeyO" && !e.repeat) { toggleOnlineUI(); }
  else if (c === "KeyG" && !e.repeat) { cycleMoodUI(); }
  else if (c === "KeyC" && !e.repeat) { cycleCamera(); }
  else if (c === "KeyH" && !e.repeat) { toggleLightsUI(); }
  else if (c === "KeyM" && !e.repeat) { toggleSoundUI(); }
  else if (c === "KeyR" && !e.repeat) { resetCar(); }
});

window.addEventListener("keyup", (e) => {
  const c = e.code;
  if (c === "KeyW" || c === "ArrowUp") input.throttle = false;
  else if (c === "KeyS" || c === "ArrowDown") input.brake = false;
  else if (c === "KeyA" || c === "ArrowLeft") input.left = false;
  else if (c === "KeyD" || c === "ArrowRight") input.right = false;
  else if (c === "Space") input.handbrake = false;
});

function bindHoldButton(id, keyName) {
  const el = document.getElementById(id);
  if (!el) return;
  const down = (e) => {
    e.preventDefault();
    audio.init();
    input[keyName] = true;
    el.classList.add("pressed");
  };
  const up = () => {
    input[keyName] = false;
    el.classList.remove("pressed");
  };
  el.addEventListener("pointerdown", down);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
  el.addEventListener("pointerleave", up);
}

bindHoldButton("btn-gas", "throttle");
bindHoldButton("btn-brake", "brake");
bindHoldButton("btn-left", "left");
bindHoldButton("btn-right", "right");
bindHoldButton("btn-handbrake", "handbrake");

const btnFlip = document.getElementById("btn-flip");
if (btnFlip) {
  btnFlip.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    audio.init();
    flipQueued = true;
    btnFlip.classList.add("pressed");
  });
  const clearFlipCls = () => btnFlip.classList.remove("pressed");
  btnFlip.addEventListener("pointerup", clearFlipCls);
  btnFlip.addEventListener("pointercancel", clearFlipCls);
  btnFlip.addEventListener("pointerleave", clearFlipCls);
}

if (btnCam) btnCam.addEventListener("click", cycleCamera);
if (btnLights) btnLights.addEventListener("click", toggleLightsUI);
if (btnSound) btnSound.addEventListener("click", toggleSoundUI);
if (btnReset) btnReset.addEventListener("click", resetCar);
if (btnBike) btnBike.addEventListener("click", () => { audio.init(); toggleBikeUI(); });
if (btnNet) btnNet.addEventListener("click", () => { audio.init(); toggleOnlineUI(); });
if (btnMood) btnMood.addEventListener("click", () => { audio.init(); cycleMoodUI(); });

trackBtns.forEach((tb) => {
  tb.addEventListener("click", () => {
    audio.init();
    loadTrack(tb.dataset.track || "ridge");
  });
});

swatches.forEach((sw) => {
  sw.addEventListener("click", () => {
    customPaintPicked = true;
    swatches.forEach((s) => s.classList.remove("active"));
    sw.classList.add("active");
    scene.setPaintColor(sw.dataset.paint || "#b91c1c");
    gridArena.playerColorHex = scene.activeAccentHex;
    const gpPlayer = gridArena.getPlayer();
    if (gpPlayer) gpPlayer.colorHex = scene.activeAccentHex;
    if (net.status === "online") net.sendColor(scene.activeAccentHex);
  });
});

let dragging = false;
let dragX = 0;
let dragY = 0;

canvas.addEventListener("pointerdown", (e) => {
  audio.init();
  dragging = true;
  dragX = e.clientX;
  dragY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});

canvas.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  const dx = e.clientX - dragX;
  const dy = e.clientY - dragY;
  dragX = e.clientX;
  dragY = e.clientY;
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
    if (scene.cameraMode !== "orbit") {
      camIdx = 3;
      scene.cameraMode = "orbit";
      if (btnCam) btnCam.textContent = CAM_MODES[camIdx].label;
    }
    scene.orbitYaw -= dx * 0.008;
    scene.orbitPitch = Math.max(0.06, Math.min(1.15, scene.orbitPitch + dy * 0.006));
  }
});

canvas.addEventListener("pointerup", () => { dragging = false; });
canvas.addEventListener("pointercancel", () => { dragging = false; });
canvas.addEventListener("wheel", (e) => {
  if (scene.cameraMode === "orbit") {
    e.preventDefault();
    scene.orbitDist = Math.max(2.6, Math.min(14, scene.orbitDist + e.deltaY * 0.004));
  }
}, { passive: false });

window.addEventListener("resize", () => scene.resize());

// Gamepad Analog Reader with Radial Deadzone & Response Curve (`input-systems`)
function readGamepadInput() {
  if (!navigator.getGamepads) return null;
  const pads = navigator.getGamepads();
  const gp = pads && (pads[0] || pads.find(Boolean));
  if (!gp) return null;

  const dead = 0.16;
  const rawX = gp.axes[0] || 0;
  const absX = Math.abs(rawX);
  let steer = 0;
  if (absX > dead) {
    const scaled = Math.min(1, (absX - dead) / (1 - dead));
    steer = -Math.sign(rawX) * Math.pow(scaled, 1.35);
  }
  const rt = gp.buttons[7] ? gp.buttons[7].value : 0;
  const lt = gp.buttons[6] ? gp.buttons[6].value : 0;
  const hb = !!(gp.buttons[0]?.pressed || gp.buttons[1]?.pressed);
  const fl = !!(gp.buttons[3]?.pressed || gp.buttons[2]?.pressed);
  return { steer, throttle: rt > 0.15, brake: lt > 0.15, handbrake: hb, flip: fl };
}

function formatTime(ms) {
  const sec = ms / 1000;
  const m = Math.floor(sec / 60);
  const s = (sec % 60).toFixed(1).padStart(4, "0");
  return `${m}:${s}`;
}

// Change-Gated HUD state (zero redundant DOM writes per frame per `game-ui-ux`)
let lastKmh = -1;
let lastGear = "";
let lastSteerStr = "";
let lastRpm = -1;
let lastAlt = "";
let lastLap = "";
let lastDotPct = -1;
let lastGrav = "";
let lastTakedowns = -1;
let lastNetLabel = "";

function handleArenaEvents(evList, localSlotId = 0) {
  for (let i = 0; i < evList.length; i++) {
    const ev = evList[i];
    const isMe = ev.isPlayer || ev.riderId === localSlotId;
    if (ev.type === "crash") {
      scene.spawnDerezzExplosion(ev.x, ev.y, ev.z, ev.colorHex);
      scene.addTrauma(isMe ? 0.44 : 0.26);
      audio.playTakedown(isMe);
      showArenaBanner(isMe ? gridArena.statusBanner : `${ev.name} DEREZZED!`, 2.0);
    } else if (ev.type === "victory") {
      showArenaBanner(gridArena.statusBanner, 2.4);
    } else if (ev.type === "hop" && isMe) {
      audio.playHop();
    }
  }
}

scene.startLoop((dt) => {
  const gp = readGamepadInput();
  const gpFlipPressed = !!(gp && gp.flip);
  const wantFlip = flipQueued || (gpFlipPressed && !prevGpFlip);
  prevGpFlip = gpFlipPressed;
  flipQueued = false;

  const keySteer = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const stepInput = {
    throttle: input.throttle || !!(gp && gp.throttle),
    brake: input.brake || !!(gp && gp.brake),
    handbrake: input.handbrake || !!(gp && gp.handbrake),
    left: input.left || !!(gp && gp.steer > 0.55),
    right: input.right || !!(gp && gp.steer < -0.55),
    steer: keySteer !== 0 ? keySteer : (gp ? gp.steer : 0),
    flip: false,
  };

  if (bannerTimer > 0) {
    bannerTimer = Math.max(0, bannerTimer - dt);
    if (bannerTimer <= 0 && (!gridArena.active || gridArena.roundState === "racing")) {
      if (arenaBanner) arenaBanner.classList.add("hidden");
    }
  }

  // Online Authoritative Reconciliation before stepping local prediction
  if (gridArena.active && net.status === "online") {
    const prevRound = gridArena.round;
    net.syncArenaState(gridArena);
    if (net.netEvents.length > 0) {
      handleArenaEvents(net.netEvents, net.slotId);
      net.netEvents.length = 0;
    }
    if (gridArena.round !== prevRound) {
      scene.resetCamera(0, 0);
      showArenaBanner(gridArena.statusBanner, 2.2);
    }
  }

  // Fixed-Step Physics Accumulator (`120 Hz`) + Pose Interpolation (`physics-tuning`)
  accum += dt;
  let steps = 0;
  let landedPeak = 0;
  let railPeak = 0;
  let didRecover = false;
  let flippedSide = 0;
  let flipPending = wantFlip;

  while (accum >= FIXED_DT && steps < 5) {
    stepInput.flip = flipPending;
    flipPending = false;

    if (gridArena.active) {
      const pBefore = gridArena.getPlayer();
      const prevYaw = pBefore ? pBefore.yaw : 0;
      const prevRound = gridArena.round;

      if (net.status === "online") {
        net.stepPredictedInput(FIXED_DT, stepInput, gridArena);
      } else {
        gridArena.step(FIXED_DT, stepInput);
        handleArenaEvents(gridArena.events, 0);
      }

      const pAfter = gridArena.getPlayer();
      if (pAfter && pAfter.alive && pAfter.yaw !== prevYaw && prevRound === gridArena.round) {
        audio.playGridTurn();
      }
      if (gridArena.round !== prevRound) {
        scene.resetCamera(0, 0);
        showArenaBanner(gridArena.statusBanner, 2.2);
      }
    } else {
      phys.capturePose(prevPose);
      phys.step(FIXED_DT, stepInput, trackSys);
      phys.capturePose(currPose);
      landedPeak = Math.max(landedPeak, phys.events.landedStrength);
      railPeak = Math.max(railPeak, phys.events.railHitStrength);
      if (phys.events.recovered) didRecover = true;
      if (phys.events.flipped !== 0) flippedSide = phys.events.flipped;

      if (arena3d.active) {
        arena3d.step(FIXED_DT, phys, trackSys);
        while (arena3d.crashes.length > 0) {
          const c = arena3d.crashes.shift();
          scene.spawnDerezzExplosion(c.x, c.y, c.z, c.colorHex);
          scene.addTrauma(0.24);
          audio.playTakedown(false);
          showArenaBanner(`WALL TAKEDOWN! • ${c.name} DEREZZED`, 2.0);
        }
      }
    }
    accum -= FIXED_DT;
    steps++;
  }
  if (steps === 5) accum = 0;

  if (gridArena.active) {
    if (net.status === "online") net.interpolateRemotes(gridArena);
    gridArena.buildRenderPose(renderPose);
  } else {
    if (didRecover) {
      syncPoseSnapshot();
      scene.resetCamera(phys.yaw, phys.roadPitch);
      if (arena3d.active) arena3d.clearWall();
    }
    if (flippedSide !== 0) {
      scene.addTrauma(0.10);
      audio.playMagFlip(flippedSide);
    }
    if (landedPeak > 0.08) {
      scene.addTrauma(0.14 + landedPeak * 0.28);
      audio.playLanding(landedPeak);
    }
    if (railPeak > 0.12) {
      scene.addTrauma(Math.min(0.42, railPeak * 0.34));
      audio.playRailScrape(railPeak);
    }

    CarPhysics.interpolatePose(prevPose, currPose, accum / FIXED_DT, renderPose);

    // Clean lap progression detection
    const curIdx = trackSys.lastHintIdx;
    const N = trackSys.nodes.length;
    if (N > 0) {
      if (curIdx > N * 0.4 && curIdx < N * 0.6) passedHalf = true;
      if (passedHalf && prevIdx > N * 0.8 && curIdx < N * 0.2) {
        passedHalf = false;
        lapStartTime = performance.now();
      }
      prevIdx = curIdx;
    }
  }

  scene.render(dt, renderPose, arena3d, gridArena);
  audio.update(dt, renderPose, stepInput.throttle);

  // Event / Change-Gated HUD Updates
  const hudSrc = gridArena.active ? renderPose : phys;
  const kmh = hudSrc.kmh;
  if (hudSpeed && kmh !== lastKmh) {
    lastKmh = kmh;
    hudSpeed.textContent = String(kmh);
  }
  if (hudGear && hudSrc.gear !== lastGear) {
    lastGear = hudSrc.gear;
    hudGear.textContent = hudSrc.gear;
    hudGear.classList.toggle("rev", hudSrc.gear === "R");
  }
  const deg = Math.round((renderPose.steerAngle * 180) / Math.PI);
  const steerStr = `${deg > 0 ? "+" : ""}${deg}°`;
  if (hudSteer && steerStr !== lastSteerStr) {
    lastSteerStr = steerStr;
    hudSteer.textContent = steerStr;
  }
  if (hudRpm && hudSrc.wheelRpm !== lastRpm) {
    lastRpm = hudSrc.wheelRpm;
    hudRpm.textContent = String(hudSrc.wheelRpm);
  }
  const altStr = `${Math.round(renderPose.y)}m`;
  if (hudAlt && altStr !== lastAlt) {
    lastAlt = altStr;
    hudAlt.textContent = altStr;
  }
  const lapStr = formatTime(performance.now() - lapStartTime);
  if (hudLap && lapStr !== lastLap) {
    lastLap = lapStr;
    hudLap.textContent = lapStr;
  }
  const dotPct = Math.round((50 - (renderPose.steerAngle / phys.maxSteerRad) * 42) * 10) / 10;
  if (steerDot && dotPct !== lastDotPct) {
    lastDotPct = dotPct;
    steerDot.style.left = `${dotPct}%`;
  }
  if (hudGrav && hudSrc.gravityMode !== lastGrav) {
    lastGrav = hudSrc.gravityMode;
    hudGrav.textContent = `GRAVITY: ${hudSrc.gravityMode}`;
    hudGrav.classList.toggle("wall", hudSrc.gravityMode === "90° WALL");
    hudGrav.classList.toggle("inverted", hudSrc.gravityMode === "INVERTED");
  }
  const tkCount = gridArena.active ? gridArena.takedowns : arena3d.takedowns;
  if (hudTakedowns && tkCount !== lastTakedowns) {
    lastTakedowns = tkCount;
    hudTakedowns.textContent = `WALL HITS: ${tkCount}`;
  }
  if (hudNet && net.status === "online") {
    const netLabel = `LIVE ${net.humans}P • ${net.pingMs}ms • ERR ${net.lastReconcileErrCm}cm`;
    if (netLabel !== lastNetLabel) {
      lastNetLabel = netLabel;
      hudNet.textContent = netLabel;
    }
  } else if (hudNet && net.status === "connecting" && lastNetLabel !== "CONNECTING…") {
    lastNetLabel = "CONNECTING…";
    hudNet.textContent = lastNetLabel;
  }
});
