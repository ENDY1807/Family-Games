import { useEffect, useMemo, useState } from "react";
import { io, type Socket } from "socket.io-client";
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
  filterGamesByCategory,
  findGameById,
  getLeaderboard,
  getRoundWinners,
  type RoomSnapshot
} from "@family-play/shared";

const serverUrl = import.meta.env.VITE_SERVER_URL || "/";
const socket: Socket = io(serverUrl, { autoConnect: true, transports: ["websocket", "polling"] });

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

function formatTimer(secondsLeft: number | null, duration: number | null): string {
  if (duration === null) return "Bebas";
  const value = Math.max(0, secondsLeft ?? duration);
  const mins = Math.floor(value / 60);
  const secs = value % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function App() {
  const [connected, setConnected] = useState(socket.connected);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [lanHosts, setLanHosts] = useState<string[]>([]);
  const [selectedHost, setSelectedHost] = useState<string>("");
  const [copied, setCopied] = useState(false);

  const [category, setCategory] = useState("ALL");
  const [search, setSearch] = useState("");
  const [nameDrafts, setNameDrafts] = useState<Record<number, string>>({});

  useEffect(() => {
    const requestRoom = () => {
      socket.emit(
        "room:create",
        (res: { ok?: boolean; room?: RoomSnapshot; lanHosts?: string[] }) => {
          if (res?.ok && res.room) {
            setRoom(res.room);
          }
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
    const onRoomUpdate = (next: RoomSnapshot) => setRoom(next);
    const onRoomClosed = () => {
      setRoom(null);
      requestRoom();
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("room:update", onRoomUpdate);
    socket.on("room:closed", onRoomClosed);

    if (socket.connected) {
      requestRoom();
    }

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("room:update", onRoomUpdate);
      socket.off("room:closed", onRoomClosed);
    };
  }, []);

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
    socket.emit("players:configure", { count });
  };

  const commitPlayerNames = (nextDrafts: Record<number, string>) => {
    if (!room) return;
    const names = room.players.map((p, idx) => nextDrafts[idx] ?? p.name);
    socket.emit("players:configure", { names });
  };

  const selectGame = (gameId: string) => {
    socket.emit("game:select", { gameId });
  };

  const setDuration = (seconds: number | null) => {
    socket.emit("round:duration", { seconds });
  };

  const startRound = () => socket.emit("game:start");
  const endRound = () => socket.emit("game:end");
  const resetToMenu = () => socket.emit("game:reset");
  const tapScore = (slotIndex: number) => socket.emit("game:tap", { slotIndex });

  const regenerateQr = () => {
    setRoom(null);
    socket.emit("room:create", (res: { ok?: boolean; room?: RoomSnapshot }) => {
      if (res?.ok && res.room) setRoom(res.room);
    });
  };

  const isInArena = Boolean(room && room.phoneConnected && (room.roundStarted || room.roundFinished));
  const leaderboard = room ? getLeaderboard(room.players) : [];
  const winners = room?.roundFinished ? getRoundWinners(room.players) : [];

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
            <span>{connected ? "Server Terhubung" : "Menghubungkan..."}</span>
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
            <p>Sedang menghubungkan layar ke server lokal.</p>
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
                  <h2>{room.cameraActive ? "Kamera HP Sedang Aktif" : "Status Kamera HP"}</h2>
                </div>
                <p>{room.cameraMessage}</p>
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
