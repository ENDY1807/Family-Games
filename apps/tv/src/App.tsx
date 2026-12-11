import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import Peer, { type DataConnection, type MediaConnection } from "peerjs";
import { QRCodeSVG } from "qrcode.react";
import {
  ArrowLeft,
  Camera,
  Check,
  Copy,
  Gamepad2,
  Play,
  QrCode,
  RotateCcw,
  Search,
  Smartphone,
  Square,
  Timer,
  Trophy,
  Users,
  Wifi,
  X
} from "lucide-react";
import {
  GAME_CATEGORIES,
  GAMES,
  MAX_PLAYER_NAME_LENGTH,
  MAX_PLAYERS,
  MAX_SCORE,
  applyPoseScoring,
  createLocalPlayers,
  filterGamesByCategory,
  findGameById,
  getLeaderboard,
  getRoundWinners,
  mapPosesToPlayerSlots,
  sanitizePlayerName,
  setPlayerCount,
  type PoseLandmark,
  type RoomSnapshot
} from "@family-play/shared";

const USE_P2P = import.meta.env.VITE_P2P_MODE === "true";
const serverUrl = import.meta.env.VITE_SERVER_URL || "/";
const socket: Socket | null = USE_P2P
  ? null
  : io(serverUrl, { autoConnect: true, transports: ["websocket", "polling"] });

const SLOT_COLORS: Record<1 | 2 | 3 | 4, string> = {
  1: "#F3BD62",
  2: "#8EC9B7",
  3: "#AEB8EE",
  4: "#EF9C85"
};

const DURATION_OPTIONS: ReadonlyArray<{ label: string; seconds: number | null }> = [
  { label: "30 detik", seconds: 30 },
  { label: "45 detik", seconds: 45 },
  { label: "60 detik", seconds: 60 },
  { label: "Bebas", seconds: null }
];

const ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" }
];

type RemoteCommand =
  | { type: "pair" }
  | { type: "players:configure"; count?: number; names?: string[] }
  | { type: "game:select"; gameId: string }
  | { type: "round:duration"; seconds: number | null }
  | { type: "game:start" }
  | { type: "game:end" }
  | { type: "game:reset" }
  | { type: "game:tap"; slotIndex: number }
  | { type: "camera:status"; active: boolean; mirrored?: boolean; message: string }
  | { type: "game:poses"; poses: PoseLandmark[][]; mirrored: boolean };

function randomPeerId(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return `FP-${code}`;
}

function formatTimer(secondsLeft: number | null, duration: number | null): string {
  if (duration === null) return "Bebas";
  const value = Math.max(0, secondsLeft ?? duration);
  const mins = Math.floor(value / 60);
  const secs = value % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function App() {
  const [connected, setConnected] = useState(USE_P2P ? false : Boolean(socket?.connected));
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [lanHosts, setLanHosts] = useState<string[]>([]);
  const [selectedHost, setSelectedHost] = useState<string>("");
  const [copied, setCopied] = useState(false);

  const [category, setCategory] = useState("ALL");
  const [search, setSearch] = useState("");
  const [nameDrafts, setNameDrafts] = useState<Record<number, string>>({});
  const [hasRemoteStream, setHasRemoteStream] = useState(false);

  const peerRef = useRef<Peer | null>(null);
  const connRef = useRef<DataConnection | null>(null);
  const mediaCallRef = useRef<MediaConnection | null>(null);
  const rtcPcRef = useRef<RTCPeerConnection | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const roomRef = useRef<RoomSnapshot | null>(null);
  const lastPoseScoreAtRef = useRef(0);

  const clearRemoteStream = useCallback(() => {
    remoteStreamRef.current = null;
    setHasRemoteStream(false);
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
  }, []);

  const attachRemoteStream = useCallback((stream: MediaStream) => {
    remoteStreamRef.current = stream;
    setHasRemoteStream(true);
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = stream;
      void remoteVideoRef.current.play().catch(() => undefined);
    }
  }, []);

  useEffect(() => {
    roomRef.current = room;
    if (USE_P2P && room && connRef.current?.open) {
      connRef.current.send({ type: "room:update", room });
    }
  }, [room]);

  const updateP2pRoom = useCallback((updater: (prev: RoomSnapshot) => RoomSnapshot) => {
    setRoom((prev) => {
      if (!prev) return prev;
      return updater(prev);
    });
  }, []);

  // Countdown timer for P2P host mode
  useEffect(() => {
    if (!USE_P2P || !room?.roundStarted || room.roundDuration === null) return;
    const interval = window.setInterval(() => {
      setRoom((prev) => {
        if (!prev || !prev.roundStarted || prev.secondsLeft === null) return prev;
        if (prev.secondsLeft <= 1) {
          return {
            ...prev,
            secondsLeft: 0,
            roundStarted: false,
            roundFinished: true,
            players: prev.players.map((p) => ({ ...p, handsRaised: false }))
          };
        }
        return { ...prev, secondsLeft: prev.secondsLeft - 1 };
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [room?.roundStarted, room?.roundDuration]);

  const initP2pSession = useCallback(() => {
    mediaCallRef.current?.close();
    mediaCallRef.current = null;
    clearRemoteStream();
    connRef.current?.close();
    connRef.current = null;
    peerRef.current?.destroy();

    const id = randomPeerId();
    setConnected(false);
    setRoom(null);

    const peer = new Peer(id, {
      config: { iceServers: ICE_SERVERS }
    });
    peerRef.current = peer;

    peer.on("open", (openId) => {
      setConnected(true);
      setRoom({
        id: openId,
        gameId: "dance-battle",
        roundStarted: false,
        roundFinished: false,
        roundDuration: 45,
        secondsLeft: 45,
        phoneConnected: false,
        cameraActive: false,
        cameraMirrored: false,
        cameraMessage: "Menunggu HP terhubung melalui scan QR.",
        players: createLocalPlayers(2)
      });
    });

    peer.on("call", (call) => {
      mediaCallRef.current?.close();
      mediaCallRef.current = call;
      call.answer();
      call.on("stream", (stream) => {
        attachRemoteStream(stream);
      });
      call.on("close", () => {
        if (mediaCallRef.current === call) {
          mediaCallRef.current = null;
          clearRemoteStream();
        }
      });
    });

    peer.on("connection", (conn) => {
      if (connRef.current && connRef.current.open && connRef.current.peer !== conn.peer) {
        conn.on("open", () => {
          conn.send({
            type: "pair:rejected",
            error: "Sudah ada 1 HP yang terhubung. Aplikasi ini hanya menggunakan 1 HP."
          });
          window.setTimeout(() => conn.close(), 200);
        });
        return;
      }

      connRef.current = conn;

      conn.on("open", () => {
        updateP2pRoom((prev) => {
          const next: RoomSnapshot = {
            ...prev,
            phoneConnected: true,
            cameraMessage: "HP terhubung sebagai remote dan kamera bersama."
          };
          conn.send({ type: "room:update", room: next });
          return next;
        });
      });

      conn.on("data", (raw) => {
        const msg = raw as RemoteCommand;
        if (!msg || typeof msg !== "object") return;

        if (msg.type === "pair") {
          if (roomRef.current) {
            conn.send({ type: "room:update", room: { ...roomRef.current, phoneConnected: true } });
          }
          return;
        }

        if (msg.type === "players:configure") {
          updateP2pRoom((prev) => {
            let nextPlayers = prev.players;
            if (typeof msg.count === "number") {
              nextPlayers = setPlayerCount(nextPlayers, msg.count);
            }
            if (Array.isArray(msg.names)) {
              nextPlayers = nextPlayers.map((p, idx) => ({
                ...p,
                name: sanitizePlayerName(msg.names?.[idx], p.slot)
              }));
            }
            return { ...prev, players: nextPlayers };
          });
          return;
        }

        if (msg.type === "game:select") {
          updateP2pRoom((prev) =>
            prev.roundStarted
              ? prev
              : { ...prev, gameId: findGameById(msg.gameId).id, roundFinished: false }
          );
          return;
        }

        if (msg.type === "round:duration") {
          updateP2pRoom((prev) =>
            prev.roundStarted
              ? prev
              : { ...prev, roundDuration: msg.seconds, secondsLeft: msg.seconds }
          );
          return;
        }

        if (msg.type === "game:start") {
          updateP2pRoom((prev) => ({
            ...prev,
            roundStarted: true,
            roundFinished: false,
            secondsLeft: prev.roundDuration,
            players: prev.players.map((p) => ({
              ...p,
              name: sanitizePlayerName(p.name, p.slot),
              score: 0,
              handsRaised: false
            }))
          }));
          return;
        }

        if (msg.type === "game:end") {
          updateP2pRoom((prev) => ({
            ...prev,
            roundStarted: false,
            roundFinished: true,
            players: prev.players.map((p) => ({ ...p, handsRaised: false }))
          }));
          return;
        }

        if (msg.type === "game:reset") {
          updateP2pRoom((prev) => ({
            ...prev,
            roundStarted: false,
            roundFinished: false,
            secondsLeft: prev.roundDuration,
            players: prev.players.map((p) => ({ ...p, score: 0, handsRaised: false }))
          }));
          return;
        }

        if (msg.type === "game:tap") {
          updateP2pRoom((prev) => {
            if (!prev.roundStarted) return prev;
            return {
              ...prev,
              players: prev.players.map((p, idx) =>
                idx === msg.slotIndex ? { ...p, score: Math.min(MAX_SCORE, p.score + 1) } : p
              )
            };
          });
          return;
        }

        if (msg.type === "camera:status") {
          if (!msg.active) {
            clearRemoteStream();
          }
          updateP2pRoom((prev) => ({
            ...prev,
            cameraActive: Boolean(msg.active),
            cameraMirrored: Boolean(msg.mirrored),
            cameraMessage: msg.message || prev.cameraMessage
          }));
          return;
        }

        if (msg.type === "game:poses" && Array.isArray(msg.poses)) {
          const now = Date.now();
          const canScore =
            Boolean(roomRef.current?.roundStarted) && now - lastPoseScoreAtRef.current >= 120;
          if (canScore) {
            lastPoseScoreAtRef.current = now;
          }
          updateP2pRoom((prev) => {
            const matches = mapPosesToPlayerSlots(msg.poses, prev.players.length, {
              mirrored: msg.mirrored
            });
            return {
              ...prev,
              players: applyPoseScoring(prev.players, matches, canScore)
            };
          });
        }
      });

      conn.on("close", () => {
        if (connRef.current?.peer === conn.peer) {
          connRef.current = null;
          mediaCallRef.current?.close();
          mediaCallRef.current = null;
          clearRemoteStream();
          updateP2pRoom((prev) => ({
            ...prev,
            phoneConnected: false,
            cameraActive: false,
            cameraMirrored: false,
            cameraMessage: "Koneksi HP terputus. Scan ulang QR untuk menyambungkan kembali."
          }));
        }
      });
    });

    peer.on("disconnected", () => setConnected(false));
    peer.on("error", () => setConnected(false));
  }, [attachRemoteStream, clearRemoteStream, updateP2pRoom]);

  useEffect(() => {
    if (USE_P2P) {
      initP2pSession();
      return () => {
        connRef.current?.close();
        peerRef.current?.destroy();
      };
    }

    if (!socket) return;

    const requestRoom = () => {
      socket.emit(
        "room:create",
        (res: { ok?: boolean; room?: RoomSnapshot; lanHosts?: string[] }) => {
          if (res?.ok && res.room) setRoom(res.room);
          if (Array.isArray(res?.lanHosts) && res.lanHosts.length > 0) {
            setLanHosts(res.lanHosts);
            setSelectedHost((prev) => prev || res.lanHosts![0]);
          }
        }
      );
    };

    const onConnect = () => {
      setConnected(true);
      requestRoom();
    };
    const onDisconnect = () => setConnected(false);
    const onRoomUpdate = (next: RoomSnapshot) => {
      if (!next.cameraActive) {
        clearRemoteStream();
      }
      setRoom(next);
    };
    const onRoomClosed = () => {
      rtcPcRef.current?.close();
      rtcPcRef.current = null;
      clearRemoteStream();
      setRoom(null);
      requestRoom();
    };
    const onRtcOffer = async (payload: { sdp?: RTCSessionDescriptionInit }) => {
      if (!payload?.sdp || typeof RTCPeerConnection === "undefined") return;
      rtcPcRef.current?.close();
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      rtcPcRef.current = pc;
      pc.ontrack = (event) => {
        const stream = event.streams[0];
        if (stream) attachRemoteStream(stream);
      };
      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit("rtc:ice", { candidate: event.candidate.toJSON() });
        }
      };
      await pc.setRemoteDescription(payload.sdp);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      socket.emit("rtc:answer", { sdp: answer });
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
    socket.on("rtc:offer", onRtcOffer);
    socket.on("rtc:ice", onRtcIce);

    if (socket.connected) requestRoom();

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("room:update", onRoomUpdate);
      socket.off("room:closed", onRoomClosed);
      socket.off("rtc:offer", onRtcOffer);
      socket.off("rtc:ice", onRtcIce);
      rtcPcRef.current?.close();
      rtcPcRef.current = null;
    };
  }, [attachRemoteStream, clearRemoteStream, initP2pSession]);

  const qrHost = useMemo(() => {
    const browserHost = window.location.hostname;
    if (browserHost && browserHost !== "localhost" && browserHost !== "127.0.0.1") {
      return browserHost;
    }
    return selectedHost || browserHost || "localhost";
  }, [selectedHost]);

  const pairUrl = useMemo(() => {
    if (!room) return "";
    if (window.location.port === "5173") {
      return `${window.location.protocol}//${qrHost}:5174/?pair=${room.id}`;
    }
    const base = import.meta.env.BASE_URL.endsWith("/")
      ? import.meta.env.BASE_URL
      : `${import.meta.env.BASE_URL}/`;
    return `${window.location.origin}${base}controller/?pair=${room.id}`;
  }, [room, qrHost]);

  const selectedGame = findGameById(room?.gameId);
  const visibleGames = useMemo(() => {
    const byCategory = filterGamesByCategory(GAMES, category);
    const q = search.trim().toLowerCase();
    return q
      ? byCategory.filter(
          (g) => g.title.toLowerCase().includes(q) || g.description.toLowerCase().includes(q)
        )
      : byCategory;
  }, [category, search]);

  const copyPairLink = async () => {
    if (!pairUrl) return;
    await navigator.clipboard.writeText(pairUrl).catch(() => undefined);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const setPlayersCount = (count: number) => {
    if (USE_P2P) {
      updateP2pRoom((prev) => ({ ...prev, players: setPlayerCount(prev.players, count) }));
      return;
    }
    socket?.emit("players:configure", { count });
  };

  const commitPlayerNames = (nextDrafts: Record<number, string>) => {
    if (!room) return;
    const names = room.players.map((p, idx) => nextDrafts[idx] ?? p.name);
    if (USE_P2P) {
      updateP2pRoom((prev) => ({
        ...prev,
        players: prev.players.map((p, idx) => ({
          ...p,
          name: sanitizePlayerName(names[idx], p.slot)
        }))
      }));
      return;
    }
    socket?.emit("players:configure", { names });
  };

  const selectGame = (gameId: string) => {
    if (USE_P2P) {
      updateP2pRoom((prev) =>
        prev.roundStarted ? prev : { ...prev, gameId: findGameById(gameId).id, roundFinished: false }
      );
      return;
    }
    socket?.emit("game:select", { gameId });
  };

  const setDuration = (seconds: number | null) => {
    if (USE_P2P) {
      updateP2pRoom((prev) =>
        prev.roundStarted ? prev : { ...prev, roundDuration: seconds, secondsLeft: seconds }
      );
      return;
    }
    socket?.emit("round:duration", { seconds });
  };

  const startRound = () => {
    if (USE_P2P) {
      updateP2pRoom((prev) => ({
        ...prev,
        roundStarted: true,
        roundFinished: false,
        secondsLeft: prev.roundDuration,
        players: prev.players.map((p) => ({
          ...p,
          name: sanitizePlayerName(p.name, p.slot),
          score: 0,
          handsRaised: false
        }))
      }));
      return;
    }
    socket?.emit("game:start");
  };

  const endRound = () => {
    if (USE_P2P) {
      updateP2pRoom((prev) => ({
        ...prev,
        roundStarted: false,
        roundFinished: true,
        players: prev.players.map((p) => ({ ...p, handsRaised: false }))
      }));
      return;
    }
    socket?.emit("game:end");
  };

  const resetToMenu = () => {
    if (USE_P2P) {
      updateP2pRoom((prev) => ({
        ...prev,
        roundStarted: false,
        roundFinished: false,
        secondsLeft: prev.roundDuration,
        players: prev.players.map((p) => ({ ...p, score: 0, handsRaised: false }))
      }));
      return;
    }
    socket?.emit("game:reset");
  };

  const tapScore = (slotIndex: number) => {
    if (USE_P2P) {
      updateP2pRoom((prev) => {
        if (!prev.roundStarted) return prev;
        return {
          ...prev,
          players: prev.players.map((p, idx) =>
            idx === slotIndex ? { ...p, score: Math.min(MAX_SCORE, p.score + 1) } : p
          )
        };
      });
      return;
    }
    socket?.emit("game:tap", { slotIndex });
  };

  const regenerateQr = () => {
    if (USE_P2P) {
      initP2pSession();
      return;
    }
    setRoom(null);
    socket?.emit("room:create", (res: { ok?: boolean; room?: RoomSnapshot }) => {
      if (res?.ok && res.room) setRoom(res.room);
    });
  };

  const isInArena = Boolean(room && room.phoneConnected && (room.roundStarted || room.roundFinished));
  const leaderboard = room ? getLeaderboard(room.players) : [];
  const winners = room?.roundFinished ? getRoundWinners(room.players) : [];

  useEffect(() => {
    if (isInArena && remoteVideoRef.current && remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
      void remoteVideoRef.current.play().catch(() => undefined);
    }
  }, [isInArena, hasRemoteStream]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <a className="brand" href="#top" id="top">
          <span className="brand-mark">
            <Gamepad2 size={20} aria-hidden="true" />
          </span>
          <span>
            FAMILY<span className="brand-accent">PLAY</span>
          </span>
        </a>

        <div className="topbar-status">
          <span className={`status-pill ${connected ? "ok" : "warn"}`}>
            <Wifi size={14} aria-hidden="true" />
            <span>
              {connected
                ? USE_P2P
                  ? "P2P Siap (Tanpa Server)"
                  : "Server Terhubung"
                : "Menghubungkan..."}
            </span>
          </span>
          {room?.phoneConnected && (
            <span className="status-pill ok">
              <Smartphone size={14} aria-hidden="true" />
              <span>1 HP Terhubung</span>
            </span>
          )}
          {room?.phoneConnected && (
            <span className={`status-pill ${room.cameraActive ? "ok" : "neutral"}`}>
              <Camera size={14} aria-hidden="true" />
              <span>{room.cameraActive ? "Kamera HP Aktif" : "Kamera Siap"}</span>
            </span>
          )}
        </div>
      </header>

      <main className="main-content">
        {!room ? (
          <section className="qr-gate-card" aria-live="polite">
            <QrCode size={40} aria-hidden="true" />
            <h1>Menyiapkan Kode QR...</h1>
            <p>
              {USE_P2P
                ? "Menghubungkan jalur WebRTC peer-to-peer untuk kode QR."
                : "Sedang menghubungkan layar ke server lokal."}
            </p>
          </section>
        ) : !room.phoneConnected ? (
          <section className="qr-gate-card" aria-labelledby="qr-gate-title">
            <div className="qr-gate-copy">
              <p className="kicker">LANGKAH 1 · HUBUNGKAN 1 HP</p>
              <h1 id="qr-gate-title">Scan QR untuk membuka menu &amp; kamera</h1>
              <p className="lead">
                Cukup gunakan <strong>1 HP saja</strong>. HP yang terhubung otomatis menjadi
                kamera bersama (hingga 4 pemain) sekaligus remote untuk memilih game, mengatur
                jumlah pemain, dan memulai ronde.
              </p>

              <div className="pair-code-box">
                <span>KODE SESI</span>
                <strong>{room.id}</strong>
              </div>

              {lanHosts.length > 1 && (
                <div className="host-picker">
                  <label htmlFor="lan-host-select">IP Wi-Fi / LAN untuk QR:</label>
                  <select
                    id="lan-host-select"
                    value={qrHost}
                    onChange={(e) => setSelectedHost(e.target.value)}
                  >
                    {lanHosts.map((ip) => (
                      <option key={ip} value={ip}>
                        {ip}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="qr-actions">
                <button type="button" className="secondary-btn" onClick={copyPairLink}>
                  <Copy size={16} aria-hidden="true" />
                  <span>{copied ? "Link Disalin" : "Salin Link HP"}</span>
                </button>
                <button type="button" className="secondary-btn" onClick={regenerateQr}>
                  <RotateCcw size={16} aria-hidden="true" />
                  <span>Buat QR Baru</span>
                </button>
              </div>
              <p className="pair-url-text">{pairUrl}</p>
            </div>

            <div className="qr-frame">
              <QRCodeSVG value={pairUrl} size={230} bgColor="#FFFFFF" fgColor="#172D49" level="M" />
              <span>SCAN DENGAN KAMERA HP</span>
            </div>
          </section>
        ) : isInArena ? (
          <section className="arena-section" aria-labelledby="arena-title">
            <div className="arena-header">
              <div>
                <div className="arena-badges">
                  <span className={`round-pill ${room.roundStarted ? "live" : "done"}`}>
                    {room.roundStarted ? "Ronde Berjalan" : "Ronde Selesai"}
                  </span>
                  <span className="timer-pill">
                    <Timer size={15} aria-hidden="true" />
                    <span>{formatTimer(room.secondsLeft, room.roundDuration)}</span>
                  </span>
                </div>
                <h1 id="arena-title">{selectedGame.title}</h1>
                <p className="arena-prompt">{selectedGame.prompt}</p>
              </div>

              <div className="arena-controls">
                {room.roundStarted ? (
                  <button type="button" className="secondary-btn dark" onClick={endRound}>
                    <Square size={16} aria-hidden="true" />
                    <span>Akhiri Ronde</span>
                  </button>
                ) : (
                  <button type="button" className="primary-btn" onClick={startRound}>
                    <Play size={16} fill="currentColor" aria-hidden="true" />
                    <span>Main Lagi</span>
                  </button>
                )}
                <button type="button" className="secondary-btn dark" onClick={resetToMenu}>
                  <ArrowLeft size={16} aria-hidden="true" />
                  <span>Kembali ke Menu</span>
                </button>
              </div>
            </div>

            {room.roundFinished && (
              <div className="winner-banner" role="status" aria-live="polite">
                <Trophy size={20} aria-hidden="true" />
                {winners.length === 0 ? (
                  <strong>Ronde selesai. Belum ada poin yang tercatat.</strong>
                ) : winners.length === 1 ? (
                  <strong>
                    Pemenang: {winners[0].name} ({winners[0].score} poin)
                  </strong>
                ) : (
                  <strong>
                    Seri: {winners.map((w) => w.name).join(" & ")} ({winners[0].score} poin)
                  </strong>
                )}
              </div>
            )}

            <div className="arena-grid">
              <div className="arena-camera-card">
                <div className="camera-status-head">
                  <Camera size={22} aria-hidden="true" />
                  <h2>{room.cameraActive ? "Kamera HP (Live)" : "Status Kamera HP"}</h2>
                </div>
                <div className="arena-video-frame">
                  <video
                    ref={remoteVideoRef}
                    width={1280}
                    height={720}
                    muted
                    autoPlay
                    playsInline
                    className={`arena-video ${room.cameraMirrored ? "mirrored" : ""} ${
                      hasRemoteStream ? "live" : ""
                    }`}
                  />
                  {hasRemoteStream ? (
                    <div className="arena-lanes-overlay" aria-hidden="true">
                      {room.players.map((p) => (
                        <div className="arena-lane" key={p.id}>
                          <span
                            className="slot-badge"
                            style={{ backgroundColor: SLOT_COLORS[p.slot] }}
                          >
                            P{p.slot}
                          </span>
                          <span>{p.handsRaised ? "Tangan naik!" : p.name}</span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="arena-video-placeholder">
                      <Camera size={28} aria-hidden="true" />
                      <p>{room.cameraMessage}</p>
                    </div>
                  )}
                </div>
                <p className="arena-hint">
                  Pastikan {room.players.length} pemain terlihat sejajar dari kiri ke kanan di depan
                  kamera HP.
                </p>

                <div className="manual-fallback">
                  <span className="manual-title">
                    Kontrol Cepat Tanpa Kamera ({room.roundStarted ? "Aktif" : "Mulai ronde dulu"})
                  </span>
                  <div className="manual-grid">
                    {room.players.map((player, index) => (
                      <button
                        key={player.id}
                        type="button"
                        className="manual-btn"
                        disabled={!room.roundStarted}
                        onClick={() => tapScore(index)}
                      >
                        <span
                          className="slot-badge"
                          style={{ backgroundColor: SLOT_COLORS[player.slot] }}
                        >
                          P{player.slot}
                        </span>
                        <span>{player.name}</span>
                        <strong>+1</strong>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <aside className="scoreboard-card" aria-label="Papan skor">
                <h2>
                  <Trophy size={18} aria-hidden="true" />
                  <span>Papan Skor ({room.players.length} Pemain)</span>
                </h2>
                <div className="score-rows">
                  {leaderboard.map((player, idx) => (
                    <div className="score-row" key={player.id}>
                      <span className="rank">{idx + 1}</span>
                      <span
                        className="slot-badge"
                        style={{ backgroundColor: SLOT_COLORS[player.slot] }}
                      >
                        P{player.slot}
                      </span>
                      <div className="score-meta">
                        <strong>{player.name}</strong>
                        <small>{player.handsRaised ? "Pose terdeteksi" : "Siap"}</small>
                      </div>
                      <span className="score-value">{player.score}</span>
                    </div>
                  ))}
                </div>
              </aside>
            </div>
          </section>
        ) : (
          <>
            <section className="menu-banner" aria-labelledby="menu-title">
              <div>
                <p className="kicker">HP TERHUBUNG · KONTROL PENUH</p>
                <h1 id="menu-title">Pilih game &amp; atur pemain</h1>
                <p className="lead">
                  Anda bisa memilih permainan dan mengatur pemain langsung dari layar ini atau lewat
                  remote di HP yang sudah scan QR.
                </p>
              </div>
              <div className="banner-cta">
                <div className="selected-pill">
                  <span>Game aktif:</span>
                  <strong>{selectedGame.title}</strong>
                </div>
                <button type="button" className="primary-btn" onClick={startRound}>
                  <Play size={17} fill="currentColor" aria-hidden="true" />
                  <span>Mulai {selectedGame.title}</span>
                </button>
              </div>
            </section>

            <section className="panel-card" aria-labelledby="players-heading">
              <div className="panel-head">
                <div>
                  <p className="kicker dark">PENGATURAN PEMAIN</p>
                  <h2 id="players-heading">Jumlah &amp; Nama Pemain (1 sampai 4)</h2>
                </div>
                <span className="count-badge">
                  <Users size={16} aria-hidden="true" />
                  <span>{room.players.length} Pemain</span>
                </span>
              </div>

              <div className="controls-split">
                <div>
                  <span className="field-title">Jumlah Pemain</span>
                  <div className="option-row">
                    {Array.from({ length: MAX_PLAYERS }, (_, i) => i + 1).map((count) => {
                      const active = room.players.length === count;
                      return (
                        <button
                          key={count}
                          type="button"
                          className={`option-btn ${active ? "selected" : ""}`}
                          aria-pressed={active}
                          onClick={() => setPlayersCount(count)}
                        >
                          {active && <Check size={14} aria-hidden="true" />}
                          <span>{count} Pemain</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <span className="field-title">Durasi Ronde</span>
                  <div className="option-row">
                    {DURATION_OPTIONS.map((opt) => {
                      const active = room.roundDuration === opt.seconds;
                      return (
                        <button
                          key={opt.label}
                          type="button"
                          className={`option-btn ${active ? "selected" : ""}`}
                          aria-pressed={active}
                          onClick={() => setDuration(opt.seconds)}
                        >
                          {active && <Check size={14} aria-hidden="true" />}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="players-grid">
                {room.players.map((player, index) => (
                  <div className="player-field" key={player.id}>
                    <div className="player-field-head">
                      <span
                        className="slot-badge"
                        style={{ backgroundColor: SLOT_COLORS[player.slot] }}
                      >
                        P{player.slot}
                      </span>
                      <label htmlFor={`tv-player-${player.slot}`}>Nama Pemain {player.slot}</label>
                    </div>
                    <input
                      id={`tv-player-${player.slot}`}
                      type="text"
                      maxLength={MAX_PLAYER_NAME_LENGTH}
                      value={nameDrafts[index] ?? player.name}
                      onChange={(e) => {
                        const next = { ...nameDrafts, [index]: e.target.value };
                        setNameDrafts(next);
                      }}
                      onBlur={() => commitPlayerNames(nameDrafts)}
                    />
                  </div>
                ))}
              </div>
            </section>

            <section className="panel-card" aria-labelledby="library-heading">
              <div className="panel-head">
                <div>
                  <p className="kicker dark">KATALOG PERMAINAN</p>
                  <h2 id="library-heading">
                    Pilih Game ({visibleGames.length} dari {GAMES.length})
                  </h2>
                </div>

                <div className="search-wrap">
                  <label htmlFor="tv-game-search" className="sr-only">
                    Cari game
                  </label>
                  <Search size={16} aria-hidden="true" className="search-ico" />
                  <input
                    id="tv-game-search"
                    type="search"
                    value={search}
                    placeholder="Cari nama game..."
                    onChange={(e) => setSearch(e.target.value)}
                  />
                  {search && (
                    <button
                      type="button"
                      className="clear-btn"
                      aria-label="Hapus pencarian"
                      onClick={() => setSearch("")}
                    >
                      <X size={15} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <div className="category-row" role="group" aria-label="Kategori game">
                {GAME_CATEGORIES.map((cat) => {
                  const active = category === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      className={`chip-btn ${active ? "active" : ""}`}
                      aria-pressed={active}
                      onClick={() => setCategory(cat)}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>

              {visibleGames.length === 0 ? (
                <div className="empty-box" role="status">
                  <p>Tidak ada game yang cocok dengan pencarian.</p>
                  <button
                    type="button"
                    className="secondary-btn"
                    onClick={() => {
                      setCategory("ALL");
                      setSearch("");
                    }}
                  >
                    Reset Filter
                  </button>
                </div>
              ) : (
                <div className="games-grid">
                  {visibleGames.map((game) => {
                    const chosen = game.id === selectedGame.id;
                    return (
                      <button
                        key={game.id}
                        type="button"
                        className={`game-card ${chosen ? "chosen" : ""}`}
                        aria-pressed={chosen}
                        onClick={() => selectGame(game.id)}
                      >
                        <div className="game-card-top">
                          <span className="game-num">{String(game.number).padStart(2, "0")}</span>
                          <span className="game-cat">{game.category}</span>
                        </div>
                        <strong>{game.title}</strong>
                        <small>{game.description}</small>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      <footer className="app-footer">
        <span>FAMILY PLAY · 1 HP KAMERA &amp; REMOTE</span>
        <span>SESI {room?.id ?? "..."}</span>
      </footer>
    </div>
  );
}
