import express from "express";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { randomBytes } from "node:crypto";
import { networkInterfaces } from "node:os";
import { Server, type Socket } from "socket.io";
import {
  MAX_SCORE,
  applyPoseScoring,
  createLocalPlayers,
  findGameById,
  mapPosesToPlayerSlots,
  sanitizePlayerName,
  setPlayerCount,
  type Player,
  type PoseLandmark,
  type RoomSnapshot
} from "@family-play/shared";

type RoomInternal = {
  id: string;
  hostSocketId: string;
  phoneSocketId?: string;
  gameId: string;
  roundStarted: boolean;
  roundFinished: boolean;
  roundDuration: number | null;
  secondsLeft: number | null;
  timer?: NodeJS.Timeout;
  cameraActive: boolean;
  cameraMirrored: boolean;
  cameraMessage: string;
  players: Player[];
  lastPoseScoreAt: number;
};

const POSE_SCORE_THROTTLE_MS = 120;
const ALLOWED_DURATIONS = new Set<number | null>([30, 45, 60, null]);

function getLanHosts(): string[] {
  const nets = networkInterfaces();
  const hosts: string[] = [];
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === "IPv4" && !net.internal) {
        hosts.push(net.address);
      }
    }
  }
  return hosts.sort((a, b) => {
    const score = (ip: string) => (ip.startsWith("192.168.") ? 0 : ip.startsWith("10.") ? 1 : 2);
    return score(a) - score(b);
  });
}

const app = express();
app.get("/health", (_req, res) => {
  res.json({
    ok: true,
    service: "family-play-server",
    mode: "single-phone-remote-camera",
    lanHosts: getLanHosts()
  });
});

const certPath = resolve("../../certs/family-play.pem");
const keyPath = resolve("../../certs/family-play-key.pem");
const useHttps = existsSync(certPath) && existsSync(keyPath);

const tvDist = resolve("../tv/dist");
const controllerDist = resolve("../controller/dist");
if (existsSync(controllerDist)) {
  app.use("/controller", express.static(controllerDist));
  app.get("/controller/*", (_req, res) => {
    res.sendFile(resolve(controllerDist, "index.html"));
  });
}
if (existsSync(tvDist)) {
  app.use(express.static(tvDist));
  app.get("*", (req, res, next) => {
    if (req.path.startsWith("/socket.io") || req.path.startsWith("/health") || req.path.startsWith("/controller")) {
      return next();
    }
    res.sendFile(resolve(tvDist, "index.html"));
  });
}

const webServer = useHttps
  ? createHttpsServer({ cert: readFileSync(certPath), key: readFileSync(keyPath) }, app)
  : createHttpServer(app);

const io = new Server(webServer, {
  cors: { origin: true, credentials: false },
  maxHttpBufferSize: 1e6,
  pingInterval: 25000,
  pingTimeout: 20000
});

const rooms = new Map<string, RoomInternal>();
const roomCode = () => randomBytes(3).toString("hex").toUpperCase();

function toSnapshot(room: RoomInternal): RoomSnapshot {
  return {
    id: room.id,
    gameId: room.gameId,
    roundStarted: room.roundStarted,
    roundFinished: room.roundFinished,
    roundDuration: room.roundDuration,
    secondsLeft: room.secondsLeft,
    phoneConnected: Boolean(room.phoneSocketId),
    cameraActive: room.cameraActive,
    cameraMirrored: room.cameraMirrored,
    cameraMessage: room.cameraMessage,
    players: room.players
  };
}

function emitRoom(room: RoomInternal) {
  io.to(room.id).emit("room:update", toSnapshot(room));
}

function clearRoomTimer(room: RoomInternal) {
  if (room.timer) {
    clearInterval(room.timer);
    room.timer = undefined;
  }
}

function normalizeCode(value: unknown): string {
  return String(value ?? "").trim().toUpperCase().slice(0, 6);
}

function getAuthorizedRoom(socket: Socket): RoomInternal | undefined {
  const roomId = (socket.data.hostRoomId ?? socket.data.phoneRoomId) as string | undefined;
  if (!roomId) return undefined;
  const room = rooms.get(roomId);
  if (!room) return undefined;
  if (room.hostSocketId !== socket.id && room.phoneSocketId !== socket.id) return undefined;
  return room;
}

function finishRound(room: RoomInternal) {
  clearRoomTimer(room);
  room.roundStarted = false;
  room.roundFinished = true;
  room.players = room.players.map((player) => ({ ...player, handsRaised: false }));
  io.to(room.id).emit("game:ended", { gameId: room.gameId });
  emitRoom(room);
}

io.on("connection", (socket) => {
  socket.on("room:create", (callback?: (data: unknown) => void) => {
    let id = roomCode();
    while (rooms.has(id)) id = roomCode();

    const room: RoomInternal = {
      id,
      hostSocketId: socket.id,
      gameId: "dance-battle",
      roundStarted: false,
      roundFinished: false,
      roundDuration: 45,
      secondsLeft: 45,
      cameraActive: false,
      cameraMirrored: false,
      cameraMessage: "Menunggu HP terhubung melalui scan QR.",
      players: createLocalPlayers(2),
      lastPoseScoreAt: 0
    };

    rooms.set(id, room);
    socket.join(id);
    socket.data.hostRoomId = id;
    callback?.({ ok: true, room: toSnapshot(room), lanHosts: getLanHosts() });
    emitRoom(room);
  });

  socket.on("room:phone-pair", (payload: { roomId?: string }, callback?: (data: unknown) => void) => {
    const room = rooms.get(normalizeCode(payload?.roomId));
    if (!room) {
      callback?.({ ok: false, error: "Sesi tidak ditemukan. Muat ulang QR di layar utama." });
      return;
    }
    if (room.phoneSocketId && room.phoneSocketId !== socket.id) {
      callback?.({
        ok: false,
        error: "Sudah ada 1 HP yang terhubung. Aplikasi ini hanya menggunakan 1 HP."
      });
      return;
    }

    room.phoneSocketId = socket.id;
    room.cameraMessage = "HP terhubung sebagai remote dan kamera bersama.";
    socket.join(room.id);
    socket.data.phoneRoomId = room.id;
    callback?.({ ok: true, room: toSnapshot(room) });
    emitRoom(room);
  });

  socket.on(
    "players:configure",
    (payload: { count?: number; names?: string[] }, callback?: (data: unknown) => void) => {
      const room = getAuthorizedRoom(socket);
      if (!room) return;

      let nextPlayers = room.players;
      if (typeof payload?.count === "number") {
        nextPlayers = setPlayerCount(nextPlayers, payload.count);
      }
      if (Array.isArray(payload?.names)) {
        nextPlayers = nextPlayers.map((player, index) => ({
          ...player,
          name: sanitizePlayerName(payload.names?.[index], player.slot)
        }));
      }

      room.players = nextPlayers;
      callback?.({ ok: true, room: toSnapshot(room) });
      emitRoom(room);
    }
  );

  socket.on("game:select", (payload: { gameId?: string }) => {
    const room = getAuthorizedRoom(socket);
    if (!room || room.roundStarted) return;
    const game = findGameById(payload?.gameId);
    room.gameId = game.id;
    room.roundFinished = false;
    emitRoom(room);
  });

  socket.on("round:duration", (payload: { seconds?: number | null }) => {
    const room = getAuthorizedRoom(socket);
    if (!room || room.roundStarted) return;
    const seconds = payload?.seconds === null ? null : Number(payload?.seconds);
    if (!ALLOWED_DURATIONS.has(seconds)) return;
    room.roundDuration = seconds;
    room.secondsLeft = seconds;
    emitRoom(room);
  });

  socket.on("game:start", () => {
    const room = getAuthorizedRoom(socket);
    if (!room) return;

    clearRoomTimer(room);
    room.roundStarted = true;
    room.roundFinished = false;
    room.secondsLeft = room.roundDuration;
    room.players = room.players.map((player) => ({
      ...player,
      name: sanitizePlayerName(player.name, player.slot),
      score: 0,
      handsRaised: false
    }));

    const game = findGameById(room.gameId);
    io.to(room.id).emit("game:started", { gameId: game.id, prompt: game.prompt });

    if (room.roundDuration !== null) {
      room.timer = setInterval(() => {
        if (!rooms.has(room.id) || !room.roundStarted) {
          clearRoomTimer(room);
          return;
        }
        if (room.secondsLeft === null) return;
        if (room.secondsLeft <= 1) {
          room.secondsLeft = 0;
          finishRound(room);
        } else {
          room.secondsLeft -= 1;
          emitRoom(room);
        }
      }, 1000);
    }

    emitRoom(room);
  });

  socket.on("game:end", () => {
    const room = getAuthorizedRoom(socket);
    if (!room || !room.roundStarted) return;
    finishRound(room);
  });

  socket.on("game:reset", () => {
    const room = getAuthorizedRoom(socket);
    if (!room) return;

    clearRoomTimer(room);
    room.roundStarted = false;
    room.roundFinished = false;
    room.secondsLeft = room.roundDuration;
    room.players = room.players.map((player) => ({
      ...player,
      score: 0,
      handsRaised: false
    }));
    io.to(room.id).emit("game:reset");
    emitRoom(room);
  });

  socket.on("camera:status", (payload: { active?: boolean; mirrored?: boolean; message?: string }) => {
    const room = getAuthorizedRoom(socket);
    if (!room || room.phoneSocketId !== socket.id) return;
    room.cameraActive = Boolean(payload?.active);
    if (typeof payload?.mirrored === "boolean") {
      room.cameraMirrored = payload.mirrored;
    }
    if (typeof payload?.message === "string" && payload.message.trim()) {
      room.cameraMessage = payload.message.trim().slice(0, 160);
    }
    emitRoom(room);
  });

  socket.on("rtc:offer", (payload: { sdp?: unknown }) => {
    const room = getAuthorizedRoom(socket);
    if (!room || room.phoneSocketId !== socket.id) return;
    io.to(room.hostSocketId).emit("rtc:offer", { sdp: payload?.sdp });
  });

  socket.on("rtc:answer", (payload: { sdp?: unknown }) => {
    const room = getAuthorizedRoom(socket);
    if (!room || room.hostSocketId !== socket.id || !room.phoneSocketId) return;
    io.to(room.phoneSocketId).emit("rtc:answer", { sdp: payload?.sdp });
  });

  socket.on("rtc:ice", (payload: { candidate?: unknown }) => {
    const room = getAuthorizedRoom(socket);
    if (!room) return;
    const target =
      socket.id === room.phoneSocketId ? room.hostSocketId : room.phoneSocketId;
    if (target) {
      io.to(target).emit("rtc:ice", { candidate: payload?.candidate });
    }
  });

  socket.on("game:poses", (payload: { poses?: PoseLandmark[][]; mirrored?: boolean }) => {
    const room = getAuthorizedRoom(socket);
    if (!room || room.phoneSocketId !== socket.id || !Array.isArray(payload?.poses)) return;

    const poses = payload.poses.slice(0, 4).filter((pose) => Array.isArray(pose) && pose.length >= 17);
    const slotMatches = mapPosesToPlayerSlots(poses, room.players.length, {
      mirrored: payload?.mirrored ?? true
    });

    const now = Date.now();
    const canScore = room.roundStarted && now - room.lastPoseScoreAt >= POSE_SCORE_THROTTLE_MS;
    if (canScore) {
      room.lastPoseScoreAt = now;
    }

    room.players = applyPoseScoring(room.players, slotMatches, canScore);
    emitRoom(room);
  });

  socket.on("game:tap", (payload: { slotIndex?: number }) => {
    const room = getAuthorizedRoom(socket);
    if (!room || !room.roundStarted) return;
    const slotIndex = Number(payload?.slotIndex ?? 0);
    if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= room.players.length) return;

    room.players = room.players.map((player, index) =>
      index === slotIndex ? { ...player, score: Math.min(MAX_SCORE, player.score + 1) } : player
    );
    emitRoom(room);
  });

  socket.on("disconnect", () => {
    const phoneRoomId = socket.data.phoneRoomId as string | undefined;
    if (phoneRoomId) {
      const room = rooms.get(phoneRoomId);
      if (room && room.phoneSocketId === socket.id) {
        room.phoneSocketId = undefined;
        room.cameraActive = false;
        room.cameraMessage = "Koneksi HP terputus. Scan ulang QR untuk menyambungkan kembali.";
        emitRoom(room);
      }
    }

    const hostRoomId = socket.data.hostRoomId as string | undefined;
    if (hostRoomId) {
      const room = rooms.get(hostRoomId);
      if (room && room.hostSocketId === socket.id) {
        clearRoomTimer(room);
        io.to(room.id).emit("room:closed");
        rooms.delete(room.id);
      }
    }
  });
});

const port = Number(process.env.PORT ?? 3001);
webServer.listen(port, "0.0.0.0", () => {
  const proto = useHttps ? "https" : "http";
  console.log(`FAMILY PLAY single-phone server listening on ${proto}://0.0.0.0:${port}`);
});
