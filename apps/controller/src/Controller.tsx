import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import Peer, { type DataConnection, type MediaConnection } from "peerjs";
import {
  Camera,
  CameraOff,
  Check,
  Gamepad2,
  Maximize,
  Minimize,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Square,
  Trophy,
  Users,
  Wifi
} from "lucide-react";
import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import {
  GAME_CATEGORIES,
  GAMES,
  MAX_PLAYER_NAME_LENGTH,
  MAX_PLAYERS,
  filterGamesByCategory,
  findGameById,
  getLeaderboard,
  mapPosesToPlayerSlots,
  type Player,
  type PoseLandmark,
  type RoomSnapshot,
  type SlotPoseMatch
} from "@family-play/shared";

const USE_P2P = import.meta.env.VITE_P2P_MODE === "true";
const serverUrl = import.meta.env.VITE_SERVER_URL || "/";
const socket: Socket | null = USE_P2P
  ? null
  : io(serverUrl, { autoConnect: true, transports: ["websocket", "polling"] });

const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" }
];

const SLOT_COLORS: Record<1 | 2 | 3 | 4, string> = {
  1: "#F3BD62",
  2: "#8EC9B7",
  3: "#AEB8EE",
  4: "#EF9C85"
};

const DURATION_OPTIONS: ReadonlyArray<{ label: string; seconds: number | null }> = [
  { label: "30d", seconds: 30 },
  { label: "45d", seconds: 45 },
  { label: "60d", seconds: 60 },
  { label: "Bebas", seconds: null }
];

function drawPhoneOverlay(
  canvas: HTMLCanvasElement,
  players: readonly Player[],
  slotMatches: ReadonlyMap<number, SlotPoseMatch>
) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  const { width, height } = canvas;
  ctx.clearRect(0, 0, width, height);
  const laneWidth = width / Math.max(1, players.length);

  players.forEach((player, index) => {
    const xStart = index * laneWidth;
    const match = slotMatches.get(index);

    if (index > 0) {
      ctx.save();
      ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(xStart, 0);
      ctx.lineTo(xStart, height);
      ctx.stroke();
      ctx.restore();
    }

    if (match?.handsRaised) {
      ctx.fillStyle = "rgba(142, 201, 183, 0.25)";
      ctx.fillRect(xStart, 0, laneWidth, height);
    }

    ctx.fillStyle = "rgba(23, 45, 73, 0.85)";
    ctx.fillRect(xStart + 6, 6, Math.min(laneWidth - 12, 130), 28);
    ctx.fillStyle = SLOT_COLORS[player.slot];
    ctx.fillRect(xStart + 6, 6, 5, 28);

    ctx.fillStyle = "#FFFFFF";
    ctx.font = "700 12px system-ui, sans-serif";
    const state = match ? (match.handsRaised ? "Naik!" : "Siap") : "-";
    ctx.fillText(`P${player.slot}: ${state}`, xStart + 16, 24);
  });
}

export default function Controller() {
  const params = new URLSearchParams(window.location.search);
  const initialCode = (params.get("pair") ?? params.get("join") ?? "").toUpperCase();

  const [codeInput, setCodeInput] = useState(initialCode);
  const [paired, setPaired] = useState(false);
  const [connected, setConnected] = useState(USE_P2P ? false : Boolean(socket?.connected));
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [statusMessage, setStatusMessage] = useState(
    initialCode ? "Menghubungkan HP ke layar utama..." : "Masukkan kode sesi dari layar utama."
  );

  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const [cameraState, setCameraState] = useState<"idle" | "loading" | "active" | "error">("idle");
  const [cameraMessage, setCameraMessage] = useState("Kamera belum aktif.");
  const [isLandscapeFullscreen, setIsLandscapeFullscreen] = useState(false);

  const [category, setCategory] = useState("ALL");
  const [search, setSearch] = useState("");
  const [nameDrafts, setNameDrafts] = useState<Record<number, string>>({});

  const cameraBoxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const landmarkerRef = useRef<PoseLandmarker | null>(null);
  const frameRef = useRef<number | null>(null);
  const lastSendRef = useRef(0);
  const roomRef = useRef<RoomSnapshot | null>(null);
  const mirroredRef = useRef(false);
  const peerRef = useRef<Peer | null>(null);
  const connRef = useRef<DataConnection | null>(null);
  const mediaCallRef = useRef<MediaConnection | null>(null);
  const rtcPcRef = useRef<RTCPeerConnection | null>(null);

  useEffect(() => {
    roomRef.current = room;
  }, [room]);

  useEffect(() => {
    mirroredRef.current = facingMode === "user";
  }, [facingMode]);

  const sendCommand = useCallback((event: string, payload?: Record<string, unknown>) => {
    if (USE_P2P) {
      if (connRef.current?.open) {
        connRef.current.send({ type: event, ...payload });
      }
      return;
    }
    socket?.emit(event, payload);
  }, []);

  const closeVideoBridge = useCallback(() => {
    mediaCallRef.current?.close();
    mediaCallRef.current = null;
    rtcPcRef.current?.close();
    rtcPcRef.current = null;
  }, []);

  const stopCamera = useCallback(() => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    closeVideoBridge();
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    if (canvasRef.current) {
      const ctx = canvasRef.current.getContext("2d");
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    setCameraState("idle");
    const msg = "Kamera HP dimatikan.";
    setCameraMessage(msg);
    sendCommand("camera:status", { active: false, mirrored: false, message: msg });
  }, [closeVideoBridge, sendCommand]);

  const pairWithCode = useCallback(
    (rawCode: string) => {
      const clean = rawCode.trim().toUpperCase().slice(0, 12);
      if (!clean) {
        setStatusMessage("Isi kode sesi dari layar utama.");
        return;
      }

      if (USE_P2P) {
        const peer = peerRef.current;
        if (!peer || !peer.open) {
          setStatusMessage("Menunggu koneksi P2P siap...");
          return;
        }
        connRef.current?.close();
        setStatusMessage("Menghubungkan ke layar utama...");
        const conn = peer.connect(clean, { reliable: true });
        connRef.current = conn;

        conn.on("open", () => {
          conn.send({ type: "pair" });
        });

        conn.on("data", (raw) => {
          const msg = raw as { type?: string; room?: RoomSnapshot; error?: string };
          if (msg?.type === "pair:rejected") {
            setPaired(false);
            setStatusMessage(msg.error ?? "Sudah ada 1 HP yang terhubung.");
            return;
          }
          if (msg?.type === "room:update" && msg.room) {
            setPaired(true);
            setRoom(msg.room);
            setStatusMessage("HP terhubung sebagai kamera & remote.");
          }
        });

        conn.on("close", () => {
          setPaired(false);
          setRoom(null);
          stopCamera();
          setStatusMessage("Koneksi dengan layar utama terputus.");
        });

        conn.on("error", () => {
          setPaired(false);
          setStatusMessage("Gagal terhubung ke kode sesi tersebut.");
        });
        return;
      }

      socket?.emit(
        "room:phone-pair",
        { roomId: clean },
        (res: { ok?: boolean; error?: string; room?: RoomSnapshot }) => {
          if (!res?.ok || !res.room) {
            setPaired(false);
            setStatusMessage(res?.error ?? "Gagal menghubungkan HP.");
            return;
          }
          setPaired(true);
          setRoom(res.room);
          setStatusMessage("HP terhubung sebagai kamera & remote.");
        }
      );
    },
    [stopCamera]
  );

  useEffect(() => {
    if (USE_P2P) {
      const peer = new Peer({ config: { iceServers: ICE_SERVERS } });
      peerRef.current = peer;

      peer.on("open", () => {
        setConnected(true);
        if (initialCode) {
          pairWithCode(initialCode);
        }
      });
      peer.on("disconnected", () => setConnected(false));
      peer.on("error", () => setStatusMessage("Koneksi P2P gagal. Coba muat ulang halaman."));

      return () => {
        connRef.current?.close();
        peer.destroy();
        if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
        streamRef.current?.getTracks().forEach((t) => t.stop());
        landmarkerRef.current?.close();
      };
    }

    if (!socket) return;

    const onConnect = () => {
      setConnected(true);
      if (initialCode) pairWithCode(initialCode);
    };
    const onDisconnect = () => setConnected(false);
    const onRoomUpdate = (next: RoomSnapshot) => setRoom(next);
    const onRoomClosed = () => {
      setPaired(false);
      setRoom(null);
      stopCamera();
      setStatusMessage("Sesi layar utama ditutup. Scan ulang QR baru.");
    };
    const onRtcAnswer = async (payload: { sdp?: RTCSessionDescriptionInit }) => {
      if (rtcPcRef.current && payload?.sdp) {
        await rtcPcRef.current.setRemoteDescription(payload.sdp).catch(() => undefined);
      }
    };
    const onRtcIce = async (payload: { candidate?: RTCIceCandidateInit }) => {
      if (rtcPcRef.current && payload?.candidate) {
        await rtcPcRef.current.addIceCandidate(payload.candidate).catch(() => undefined);
      }
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("room:update", onRoomUpdate);
    socket.on("room:closed", onRoomClosed);
    socket.on("rtc:answer", onRtcAnswer);
    socket.on("rtc:ice", onRtcIce);

    if (socket.connected && initialCode) pairWithCode(initialCode);

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("room:update", onRoomUpdate);
      socket.off("room:closed", onRoomClosed);
      socket.off("rtc:answer", onRtcAnswer);
      socket.off("rtc:ice", onRtcIce);
      closeVideoBridge();
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      streamRef.current?.getTracks().forEach((t) => t.stop());
      landmarkerRef.current?.close();
    };
  }, [closeVideoBridge, initialCode, pairWithCode, stopCamera]);

  const startVideoBridge = useCallback(async (stream: MediaStream) => {
    closeVideoBridge();
    const targetId = roomRef.current?.id;
    if (!targetId) return;

    if (USE_P2P) {
      if (peerRef.current && peerRef.current.open) {
        mediaCallRef.current = peerRef.current.call(targetId, stream);
      }
      return;
    }

    if (socket?.connected && typeof RTCPeerConnection !== "undefined") {
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      rtcPcRef.current = pc;
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit("rtc:ice", { candidate: event.candidate.toJSON() });
        }
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      socket.emit("rtc:offer", { sdp: offer });
    }
  }, [closeVideoBridge]);

  const startCamera = async (modeOverride?: "environment" | "user") => {
    const targetFacing = modeOverride ?? facingMode;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        const msg = "Camera API butuh HTTPS dan izin browser.";
        setCameraState("error");
        setCameraMessage(msg);
        sendCommand("camera:status", { active: false, message: msg });
        return;
      }

      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
      if (frameRef.current !== null) {
        cancelAnimationFrame(frameRef.current);
        frameRef.current = null;
      }

      setCameraState("loading");
      setCameraMessage("Meminta izin kamera HP...");
      sendCommand("camera:status", { active: false, message: "Menyiapkan kamera HP..." });

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: targetFacing,
          width: { ideal: 1280 },
          height: { ideal: 720 },
          aspectRatio: { ideal: 16 / 9 },
          frameRate: { ideal: 24, max: 30 }
        }
      });
      streamRef.current = stream;
      if (!videoRef.current) return;
      videoRef.current.srcObject = stream;
      await videoRef.current.play();

      setCameraMessage("Memuat deteksi pose (maksimal 4 pemain)...");
      let model = landmarkerRef.current;
      if (!model) {
        const vision = await FilesetResolver.forVisionTasks(
          "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm"
        );
        try {
          model = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath:
                "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
              delegate: "GPU"
            },
            runningMode: "VIDEO",
            numPoses: MAX_PLAYERS
          });
        } catch {
          model = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
              modelAssetPath:
                "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
              delegate: "CPU"
            },
            runningMode: "VIDEO",
            numPoses: MAX_PLAYERS
          });
        }
        landmarkerRef.current = model;
      }

      if (!streamRef.current) return;
      setCameraState("active");
      const activeMsg = "Kamera HP aktif. Arahkan ke seluruh pemain.";
      setCameraMessage(activeMsg);
      sendCommand("camera:status", {
        active: true,
        mirrored: targetFacing === "user",
        message: activeMsg
      });
      void startVideoBridge(stream).catch(() => undefined);

      const loop = () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        const detector = landmarkerRef.current;
        if (!video || !detector || !streamRef.current) return;

        if (video.readyState >= 2) {
          if (
            canvas &&
            video.videoWidth > 0 &&
            video.videoHeight > 0 &&
            (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight)
          ) {
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
          }

          const now = performance.now();
          if (now - lastSendRef.current >= 120) {
            lastSendRef.current = now;
            const result = detector.detectForVideo(video, now);
            const poses: PoseLandmark[][] = (result.landmarks ?? [])
              .slice(0, MAX_PLAYERS)
              .map((pose) =>
                pose.map((p) => ({ x: p.x, y: p.y, z: p.z, visibility: p.visibility }))
              );

            const currentRoom = roomRef.current;
            if (canvas && currentRoom) {
              const matches = mapPosesToPlayerSlots(poses, currentRoom.players.length, {
                mirrored: mirroredRef.current
              });
              drawPhoneOverlay(canvas, currentRoom.players, matches);
            }

            sendCommand("game:poses", { poses, mirrored: mirroredRef.current });
          }
        }
        frameRef.current = requestAnimationFrame(loop);
      };
      frameRef.current = requestAnimationFrame(loop);
    } catch (error) {
      const msg = error instanceof Error ? error.message : "Kamera gagal dibuka.";
      setCameraState("error");
      setCameraMessage(msg);
      sendCommand("camera:status", { active: false, message: `Kamera HP gagal: ${msg}` });
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const toggleFacingMode = () => {
    const next = facingMode === "environment" ? "user" : "environment";
    setFacingMode(next);
    if (cameraState === "active") {
      void startCamera(next);
    }
  };

  useEffect(() => {
    const onFullscreenChange = () => {
      setIsLandscapeFullscreen(document.fullscreenElement === cameraBoxRef.current);
    };
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  const toggleLandscapeFullscreen = async () => {
    const box = cameraBoxRef.current;
    if (!box) return;
    if (document.fullscreenElement === box) {
      await document.exitFullscreen?.().catch(() => undefined);
      (screen.orientation as { unlock?: () => void } | undefined)?.unlock?.();
      return;
    }
    await box.requestFullscreen?.().catch(() => undefined);
    await (screen.orientation as { lock?: (o: string) => Promise<void> } | undefined)
      ?.lock?.("landscape")
      .catch(() => undefined);
  };

  const visibleGames = useMemo(() => {
    const byCat = filterGamesByCategory(GAMES, category);
    const q = search.trim().toLowerCase();
    return q
      ? byCat.filter(
          (g) => g.title.toLowerCase().includes(q) || g.description.toLowerCase().includes(q)
        )
      : byCat;
  }, [category, search]);

  const selectedGame = findGameById(room?.gameId);
  const leaderboard = room ? getLeaderboard(room.players) : [];

  return (
    <div className="phone-shell">
      <header className="phone-header">
        <div className="phone-brand">
          <Gamepad2 size={18} aria-hidden="true" />
          <span>FAMILY PLAY</span>
        </div>
        <span className={`conn-pill ${connected ? "online" : "offline"}`}>
          <Wifi size={14} aria-hidden="true" />
          <span>{connected ? (USE_P2P ? "P2P Siap" : "Terhubung") : "Menghubungkan"}</span>
        </span>
      </header>

      <main className="phone-main">
        {!paired || !room ? (
          <section className="phone-card">
            <p className="kicker">KAMERA &amp; REMOTE HP</p>
            <h1>Hubungkan 1 HP</h1>
            <p className="muted">
              HP ini menjadi kamera bersama (1 sampai 4 pemain) sekaligus remote untuk memilih game
              dan memulai ronde.
            </p>
            <label htmlFor="pair-code-input" className="field-label">
              Kode Sesi di Layar Utama
            </label>
            <input
              id="pair-code-input"
              type="text"
              maxLength={12}
              value={codeInput}
              placeholder="FP-ABC123"
              onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
            />
            <button type="button" className="primary-btn" onClick={() => pairWithCode(codeInput)}>
              Hubungkan HP
            </button>
            <p className="status-note" role="status">
              {statusMessage}
            </p>
          </section>
        ) : (
          <>
            <section className="phone-card" aria-labelledby="cam-heading">
              <div className="card-head">
                <div>
                  <p className="kicker">KAMERA BERSAMA · SESI {room.id}</p>
                  <h2 id="cam-heading">Kamera HP ({room.players.length} Pemain)</h2>
                </div>
                <div className="cam-head-actions">
                  <button type="button" className="ghost-btn" onClick={toggleFacingMode}>
                    <RefreshCw size={15} aria-hidden="true" />
                    <span>{facingMode === "environment" ? "Belakang" : "Depan"}</span>
                  </button>
                  <button
                    type="button"
                    className="ghost-btn"
                    onClick={() => void toggleLandscapeFullscreen()}
                    aria-label={isLandscapeFullscreen ? "Keluar layar penuh landscape" : "Buka layar penuh landscape"}
                  >
                    {isLandscapeFullscreen ? (
                      <Minimize size={15} aria-hidden="true" />
                    ) : (
                      <Maximize size={15} aria-hidden="true" />
                    )}
                    <span>{isLandscapeFullscreen ? "Kecilkan" : "Landscape"}</span>
                  </button>
                </div>
              </div>

              <div ref={cameraBoxRef} className="camera-box">
                <video
                  ref={videoRef}
                  width={1280}
                  height={720}
                  playsInline
                  muted
                  className={`phone-video ${facingMode === "user" ? "mirrored" : ""} ${
                    cameraState === "active" ? "live" : ""
                  }`}
                />
                <canvas ref={canvasRef} width={1280} height={720} className="phone-overlay" />
                {isLandscapeFullscreen && (
                  <button
                    type="button"
                    className="cam-fs-exit"
                    onClick={() => void toggleLandscapeFullscreen()}
                  >
                    <Minimize size={15} aria-hidden="true" />
                    <span>Keluar Landscape</span>
                  </button>
                )}
                {cameraState !== "active" && (
                  <div className="cam-placeholder">
                    <Camera size={28} aria-hidden="true" />
                    <span>{cameraMessage}</span>
                  </div>
                )}
              </div>

              {cameraState === "active" ? (
                <button type="button" className="secondary-btn" onClick={stopCamera}>
                  <CameraOff size={17} aria-hidden="true" />
                  <span>Matikan Kamera</span>
                </button>
              ) : (
                <button
                  type="button"
                  className="primary-btn"
                  disabled={cameraState === "loading"}
                  onClick={() => void startCamera()}
                >
                  <Camera size={17} aria-hidden="true" />
                  <span>
                    {cameraState === "loading" ? "Menyiapkan Kamera..." : "Aktifkan Kamera"}
                  </span>
                </button>
              )}
            </section>

            <section className="phone-card" aria-labelledby="remote-round-heading">
              <div className="card-head">
                <div>
                  <p className="kicker">REMOTE KONTROL</p>
                  <h2 id="remote-round-heading">{selectedGame.title}</h2>
                </div>
                <span className="state-tag">
                  {room.roundStarted ? "Berjalan" : room.roundFinished ? "Selesai" : "Siap"}
                </span>
              </div>

              <div className="action-row">
                {room.roundStarted ? (
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => sendCommand("game:end")}
                  >
                    <Square size={16} aria-hidden="true" />
                    <span>Akhiri Ronde</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    className="primary-btn"
                    onClick={() => sendCommand("game:start")}
                  >
                    <Play size={16} fill="currentColor" aria-hidden="true" />
                    <span>{room.roundFinished ? "Main Lagi" : "Mulai Ronde"}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => sendCommand("game:reset")}
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  <span>Menu</span>
                </button>
              </div>

              {room.roundStarted && (
                <div className="tap-grid">
                  {room.players.map((p, idx) => (
                    <button
                      key={p.id}
                      type="button"
                      className="tap-btn"
                      onClick={() => sendCommand("game:tap", { slotIndex: idx })}
                    >
                      <span className="slot-dot" style={{ backgroundColor: SLOT_COLORS[p.slot] }}>
                        P{p.slot}
                      </span>
                      <span>{p.name}</span>
                      <strong>+1</strong>
                    </button>
                  ))}
                </div>
              )}

              <div className="mini-board">
                <div className="mini-board-title">
                  <Trophy size={15} aria-hidden="true" />
                  <span>Skor Saat Ini</span>
                </div>
                {leaderboard.map((p) => (
                  <div className="mini-row" key={p.id}>
                    <span className="slot-dot" style={{ backgroundColor: SLOT_COLORS[p.slot] }}>
                      P{p.slot}
                    </span>
                    <span>{p.name}</span>
                    <strong>{p.score}</strong>
                  </div>
                ))}
              </div>
            </section>

            <section className="phone-card" aria-labelledby="remote-players-heading">
              <div className="card-head">
                <div>
                  <p className="kicker">ATUR PEMAIN</p>
                  <h2 id="remote-players-heading">Jumlah &amp; Durasi</h2>
                </div>
                <span className="state-tag">
                  <Users size={14} aria-hidden="true" /> {room.players.length}
                </span>
              </div>

              <div className="pill-grid">
                {Array.from({ length: MAX_PLAYERS }, (_, i) => i + 1).map((count) => {
                  const active = room.players.length === count;
                  return (
                    <button
                      key={count}
                      type="button"
                      className={`pill-btn ${active ? "active" : ""}`}
                      aria-pressed={active}
                      onClick={() => sendCommand("players:configure", { count })}
                    >
                      {active && <Check size={14} aria-hidden="true" />}
                      <span>{count} Pemain</span>
                    </button>
                  );
                })}
              </div>

              <div className="pill-grid">
                {DURATION_OPTIONS.map((opt) => {
                  const active = room.roundDuration === opt.seconds;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      className={`pill-btn ${active ? "active" : ""}`}
                      aria-pressed={active}
                      disabled={room.roundStarted}
                      onClick={() => sendCommand("round:duration", { seconds: opt.seconds })}
                    >
                      <span>{opt.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="name-inputs">
                {room.players.map((p, idx) => (
                  <div className="name-row" key={p.id}>
                    <label htmlFor={`phone-p-${p.slot}`}>P{p.slot}</label>
                    <input
                      id={`phone-p-${p.slot}`}
                      type="text"
                      maxLength={MAX_PLAYER_NAME_LENGTH}
                      value={nameDrafts[idx] ?? p.name}
                      onChange={(e) => setNameDrafts({ ...nameDrafts, [idx]: e.target.value })}
                      onBlur={() => {
                        const names = room.players.map((pl, i) => nameDrafts[i] ?? pl.name);
                        sendCommand("players:configure", { names });
                      }}
                    />
                  </div>
                ))}
              </div>
            </section>

            <section className="phone-card" aria-labelledby="remote-games-heading">
              <p className="kicker">PILIH GAME DARI HP</p>
              <h2 id="remote-games-heading">Katalog 50 Game</h2>

              <div className="phone-search">
                <Search size={16} aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Cari game"
                  placeholder="Cari nama game..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <div className="cat-scroll">
                {GAME_CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    className={`cat-chip ${category === cat ? "active" : ""}`}
                    onClick={() => setCategory(cat)}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="remote-game-list">
                {visibleGames.map((game) => {
                  const chosen = game.id === selectedGame.id;
                  return (
                    <button
                      key={game.id}
                      type="button"
                      className={`remote-game-item ${chosen ? "chosen" : ""}`}
                      disabled={room.roundStarted}
                      onClick={() => sendCommand("game:select", { gameId: game.id })}
                    >
                      <span>{String(game.number).padStart(2, "0")}</span>
                      <div>
                        <strong>{game.title}</strong>
                        <small>{game.category}</small>
                      </div>
                      {chosen && <Check size={16} aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
