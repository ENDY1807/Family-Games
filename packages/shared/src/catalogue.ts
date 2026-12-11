export type GameCategory =
  | "MOTION"
  | "REFLEX"
  | "BRAIN"
  | "PARTY"
  | "CREATIVE"
  | "COMPETITION"
  | "CO-OP"
  | "ARCADE"
  | "AI"
  | "SOCIAL";

export type GameInput = "camera" | "touch" | "draw" | "audio" | "ai" | "mixed";

export type GameEntry = {
  id: string;
  number: number;
  title: string;
  category: GameCategory;
  description: string;
  input: GameInput;
  prompt: string;
};

export const GAME_CATEGORIES: readonly ("ALL" | GameCategory)[] = [
  "ALL",
  "MOTION",
  "REFLEX",
  "BRAIN",
  "PARTY",
  "CREATIVE",
  "COMPETITION",
  "CO-OP",
  "ARCADE",
  "AI",
  "SOCIAL"
];

const RAW_GAMES: ReadonlyArray<readonly [string, GameCategory, string, GameInput, string?]> = [
  ["Dance Battle", "MOTION", "Tirukan pose dan kumpulkan poin dengan mengangkat kedua tangan.", "camera", "Angkat kedua tangan di atas bahu untuk mengumpulkan poin!"],
  ["Freeze Challenge", "MOTION", "Bergerak saat musik aktif, berhenti saat musik mati.", "camera", "Bergerak bebas lalu diam saat sinyal FREEZE muncul!"],
  ["Pose Master", "MOTION", "Cocokkan pose tubuh dengan siluet target.", "camera"],
  ["Rhythm Hero", "MOTION", "Ikuti rangkaian gerakan sesuai irama.", "camera"],
  ["Crazy Dance", "MOTION", "Ikuti instruksi gerakan acak dari game master.", "camera"],
  ["Human Dodge", "REFLEX", "Hindari rintangan dengan gerakan tubuh.", "camera"],
  ["Body Ninja", "REFLEX", "Gunakan gerakan tangan untuk menyentuh target.", "camera"],
  ["Jump Master", "REFLEX", "Ikuti instruksi gerak yang aman dan sesuai ruang.", "camera"],
  ["Left or Right", "REFLEX", "Condongkan tubuh ke arah yang benar.", "camera"],
  ["Reaction Rush", "REFLEX", "Bereaksi saat sinyal visual muncul.", "camera"],
  ["Memory Rush", "BRAIN", "Ingat urutan warna dan simbol.", "touch"],
  ["Brain Battle", "BRAIN", "Adu cepat menjawab pertanyaan.", "touch"],
  ["Number Master", "BRAIN", "Selesaikan tantangan angka.", "touch"],
  ["Pattern Detective", "BRAIN", "Temukan pola berikutnya.", "touch"],
  ["Mystery Box", "BRAIN", "Pecahkan teka-teki dari petunjuk.", "touch"],
  ["Family Quiz", "PARTY", "Kuis pengetahuan untuk seluruh keluarga.", "touch"],
  ["Guess My Action", "PARTY", "Peragakan aktivitas dan biarkan yang lain menebak.", "camera"],
  ["Who Am I?", "PARTY", "Tebak karakter dari petunjuk.", "touch"],
  ["Truth or Challenge", "PARTY", "Pilih pertanyaan atau tantangan ringan.", "touch"],
  ["Fast Answer", "PARTY", "Jawab pertanyaan sebelum waktu habis.", "touch"],
  ["Draw & Guess", "CREATIVE", "Gambar di HP, tebak di TV.", "draw"],
  ["Speed Painter", "CREATIVE", "Gambar objek dalam batas waktu.", "draw"],
  ["Color Master", "CREATIVE", "Cocokkan warna dengan instruksi.", "touch"],
  ["Pixel Artist", "CREATIVE", "Susun pixel menjadi gambar.", "touch"],
  ["Build a Monster", "CREATIVE", "Rakit monster dari bagian-bagian lucu.", "touch"],
  ["Balloon Battle", "COMPETITION", "Selesaikan tantangan untuk memecahkan balon.", "touch"],
  ["Treasure Race", "COMPETITION", "Kumpulkan harta dalam perlombaan mini.", "touch"],
  ["Color Territory", "COMPETITION", "Kuasai wilayah dengan menyelesaikan tugas.", "touch"],
  ["Speed Sorting", "COMPETITION", "Pisahkan objek berdasarkan kategori.", "touch"],
  ["Team Challenge", "COMPETITION", "Selesaikan tantangan secara berkelompok.", "mixed"],
  ["Rescue Mission", "CO-OP", "Selamatkan karakter melalui puzzle kerja sama.", "mixed"],
  ["Magic Bridge", "CO-OP", "Bangun jembatan dengan menyelesaikan tugas.", "touch"],
  ["Puzzle Partners", "CO-OP", "Pecahkan puzzle dengan berbagi petunjuk.", "touch"],
  ["Space Crew", "CO-OP", "Jalankan misi luar angkasa bersama.", "mixed"],
  ["The Lost Treasure", "CO-OP", "Temukan harta dengan teka-teki tim.", "touch"],
  ["Fruit Catcher", "ARCADE", "Tangkap buah yang jatuh.", "touch"],
  ["Bubble Pop", "ARCADE", "Pecahkan gelembung di layar.", "touch"],
  ["Flappy Family", "ARCADE", "Lewati rintangan dengan timing yang tepat.", "touch"],
  ["Stack Tower", "ARCADE", "Susun balok setinggi mungkin.", "touch"],
  ["Crazy Fishing", "ARCADE", "Tangkap ikan melalui mini-game.", "touch"],
  ["AI Game Master", "AI", "Game master memilih dan memandu tantangan.", "ai"],
  ["AI Mystery", "AI", "Pecahkan misteri interaktif.", "ai"],
  ["AI Story Quest", "AI", "Petualangan dengan pilihan cerita.", "ai"],
  ["AI Quiz Generator", "AI", "Buat kuis keluarga dari kategori pilihan.", "ai"],
  ["AI Challenge Creator", "AI", "Buat tantangan keluarga yang aman.", "ai"],
  ["Emoji Reaction", "SOCIAL", "Tirukan pose emoji.", "camera"],
  ["Animal Mimic", "SOCIAL", "Tirukan gerakan hewan secara lucu.", "camera"],
  ["Voice Detective", "SOCIAL", "Tebak bunyi dan suara.", "audio"],
  ["Copy My Move", "SOCIAL", "Tirukan rangkaian gerakan pemain lain.", "camera"],
  ["Family Showdown", "SOCIAL", "Turnamen final dengan beberapa mini-game.", "mixed"]
];

function toSlug(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export const GAMES: readonly GameEntry[] = RAW_GAMES.map(
  ([title, category, description, input, prompt], index) => ({
    id: toSlug(title),
    number: index + 1,
    title,
    category,
    description,
    input,
    prompt: prompt ?? description
  })
);

export function findGameById(gameId: string | undefined): GameEntry {
  return GAMES.find((game) => game.id === gameId) ?? GAMES[0];
}

export function filterGamesByCategory(
  games: readonly GameEntry[],
  category: string
): GameEntry[] {
  if (category === "ALL") return [...games];
  return games.filter((game) => game.category === category);
}
