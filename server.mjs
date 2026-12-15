// Zero-Dependency Authoritative 30 Hz Multiplayer WebSocket + HTTP Server for CYBER DRIVE
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { TronGridArena } from "./tronGridArena.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4181);
const HOST = "127.0.0.1";

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".glb": "model/gltf-binary",
  ".gltf": "model/gltf+json",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".svg": "image/svg+xml",
};

const WS_MAGIC = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function encodeWsFrame(payloadBuf, opcode = 0x1) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.alloc(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return Buffer.concat([header, payloadBuf]);
}

function sendWsJson(client, obj) {
  if (!client || !client.socket || client.socket.destroyed || !client.socket.writable) return;
  try {
    const buf = Buffer.from(JSON.stringify(obj), "utf8");
    client.socket.write(encodeWsFrame(buf, 0x1));
  } catch {
    // Ignore transient closed-socket errors
  }
}

// Authoritative TRON Arena Simulation Room (up to 4 human players; bots fill empty slots!)
const arena = new TronGridArena();
arena.active = true;
arena.reset("#00f0ff", false, [0]);

const clients = new Map(); // socket -> { id, slotId, socket, input, colorHex }
const snapshotHistory = []; // Rolling 600ms server snapshot ring for RTT/2 lag-comp audits
const MAX_SLOTS = 4;

function getHumanSlotList() {
  const slots = [];
  for (const c of clients.values()) slots.push(c.slotId);
  return slots.length > 0 ? slots : [0];
}

function allocateSlot() {
  const used = new Set();
  for (const c of clients.values()) used.add(c.slotId);
  for (let s = 0; s < MAX_SLOTS; s++) {
    if (!used.has(s)) return s;
  }
  return -1;
}

const server = http.createServer((req, res) => {
  const urlPath = (req.url || "/").split("?")[0];
  let relPath = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  const safePath = path.normalize(path.join(__dirname, relPath));
  if (!safePath.startsWith(__dirname)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  fs.readFile(safePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const ext = path.extname(safePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME_TYPES[ext] || "application/octet-stream", "Cache-Control": "no-store" });
    res.end(data);
  });
});

server.on("upgrade", (req, socket) => {
  const urlPath = (req.url || "").split("?")[0];
  if (urlPath !== "/ws") {
    socket.destroy();
    return;
  }
  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.destroy();
    return;
  }
  const accept = crypto.createHash("sha1").update(key + WS_MAGIC).digest("base64");
  socket.write(
    "HTTP/1.1 101 Switching Protocols\r\n" +
      "Upgrade: websocket\r\n" +
      "Connection: Upgrade\r\n" +
      `Sec-WebSocket-Accept: ${accept}\r\n\r\n`
  );
  socket.setNoDelay(true);

  const slotId = allocateSlot();
  if (slotId < 0) {
    const errClient = { socket };
    sendWsJson(errClient, { type: "full", message: "Arena room full (4/4)" });
    socket.end();
    return;
  }

  const client = {
    slotId,
    socket,
    colorHex: slotId === 0 ? "#00f0ff" : arena.riders[slotId]?.colorHex || "#f59e0b",
    lastInput: { seq: 0, left: false, right: false, throttle: false, brake: false, flip: false, handbrake: false },
    inputQueue: [],
  };
  clients.set(socket, client);

  if (arena.riders[slotId]) {
    arena.riders[slotId].isHuman = true;
    arena.riders[slotId].isPlayer = true;
    arena.riders[slotId].name = `PLAYER-${slotId + 1}`;
  }

  sendWsJson(client, {
    type: "welcome",
    slotId,
    tickRate: 30,
    serverTime: Date.now(),
    humanCount: clients.size,
  });

  let rxBuf = Buffer.alloc(0);
  socket.on("data", (chunk) => {
    rxBuf = Buffer.concat([rxBuf, chunk]);
    while (rxBuf.length >= 2) {
      const b0 = rxBuf[0];
      const b1 = rxBuf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (rxBuf.length < 4) return;
        payloadLen = rxBuf.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (rxBuf.length < 10) return;
        payloadLen = Number(rxBuf.readBigUInt64BE(2));
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (rxBuf.length < offset + maskLen + payloadLen) return;

      const mask = masked ? rxBuf.subarray(offset, offset + 4) : null;
      const payload = Buffer.from(rxBuf.subarray(offset + maskLen, offset + maskLen + payloadLen));
      if (masked && mask) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      rxBuf = rxBuf.subarray(offset + maskLen + payloadLen);

      if (opcode === 0x8) {
        socket.end();
        return;
      }
      if (opcode === 0x9) {
        socket.write(encodeWsFrame(payload, 0xA));
        continue;
      }
      if (opcode !== 0x1) continue;

      try {
        const msg = JSON.parse(payload.toString("utf8"));
        if (msg.type === "ping") {
          sendWsJson(client, { type: "pong", clientTime: msg.clientTime, serverTime: Date.now() });
        } else if (msg.type === "input") {
          const inp = {
            seq: Number(msg.seq) || 0,
            left: Boolean(msg.left),
            right: Boolean(msg.right),
            throttle: Boolean(msg.throttle),
            brake: Boolean(msg.brake),
            flip: Boolean(msg.flip),
            handbrake: Boolean(msg.handbrake),
          };
          client.lastInput = inp;
          client.inputQueue.push(inp);
          if (client.inputQueue.length > 10) client.inputQueue.shift();
        } else if (msg.type === "reset") {
          arena.reset(arena.playerColorHex, true, getHumanSlotList());
        } else if (msg.type === "color" && typeof msg.colorHex === "string") {
          client.colorHex = msg.colorHex;
          if (arena.riders[client.slotId]) arena.riders[client.slotId].colorHex = msg.colorHex;
        }
      } catch {
        // Ignore malformed packets safely
      }
    }
  });

  const cleanup = () => {
    clients.delete(socket);
    const r = arena.riders[slotId];
    if (r && slotId > 0) {
      r.isHuman = false;
      r.isPlayer = false;
    }
  };
  socket.on("close", cleanup);
  socket.on("error", cleanup);
});

// Authoritative 30 Hz Simulation Tick (runs 4 x 120 Hz physics substeps for determinism)
const SERVER_HZ = 30;
const SUB_DT = 1 / 120;
const SUBSTEPS = 4;

setInterval(() => {
  if (clients.size === 0) return;

  const tickEvents = [];
  for (let s = 0; s < SUBSTEPS; s++) {
    const inputMap = {};
    for (const c of clients.values()) {
      inputMap[c.slotId] = c.inputQueue.length > 0 ? c.inputQueue.shift() : c.lastInput;
    }
    arena.step(SUB_DT, inputMap);
    for (let i = 0; i < arena.events.length; i++) {
      tickEvents.push(arena.events[i]);
    }
  }

  const now = Date.now();
  const snap = {
    type: "snap",
    t: now,
    humans: clients.size,
    round: arena.round,
    roundState: arena.roundState,
    statusBanner: arena.statusBanner,
    takedowns: arena.takedowns,
    events: tickEvents,
    riders: arena.riders.map((r) => ({
      id: r.id,
      isHuman: r.isHuman,
      name: r.name,
      colorHex: r.colorHex,
      x: Math.round(r.x * 1000) / 1000,
      y: Math.round(r.y * 1000) / 1000,
      z: Math.round(r.z * 1000) / 1000,
      dirIdx: r.dirIdx,
      yaw: Math.round(r.yaw * 10000) / 10000,
      fx: r.fx,
      fz: r.fz,
      speed: Math.round(r.speed * 100) / 100,
      hopY: Math.round(r.hopY * 1000) / 1000,
      hopVy: Math.round(r.hopVy * 100) / 100,
      hopCooldown: Math.round(r.hopCooldown * 100) / 100,
      boostEnergy: Math.round(r.boostEnergy * 10) / 10,
      isBoosting: r.isBoosting,
      lean: Math.round(r.lean * 1000) / 1000,
      spin: Math.round(r.spin * 100) / 100,
      alive: r.alive,
      wallActive: r.wallActive,
      dissolveTimer: Math.round(r.dissolveTimer * 100) / 100,
      lastAckSeq: r.lastAckSeq || 0,
      turnCooldown: Math.round(r.turnCooldown * 1000) / 1000,
      queuedTurn: r.queuedTurn || 0,
      prevLeft: Boolean(r.prevLeft),
      prevRight: Boolean(r.prevRight),
      prevHop: Boolean(r.prevHop),
      poly: r.polyline.map((p) => ({
        x: Math.round(p.x * 100) / 100,
        z: Math.round(p.z * 100) / 100,
      })),
    })),
  };

  // Retain 600ms snapshot history (18 snapshots) for lag compensation audits
  snapshotHistory.push(snap);
  if (snapshotHistory.length > 18) snapshotHistory.shift();

  for (const c of clients.values()) {
    sendWsJson(c, snap);
  }
}, Math.round(1000 / SERVER_HZ));

server.listen(PORT, HOST, () => {
  console.log(`CYBER DRIVE Authoritative Server running at http://${HOST}:${PORT}/ (ws://${HOST}:${PORT}/ws)`);
});
