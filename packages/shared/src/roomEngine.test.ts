import test from "node:test";
import assert from "node:assert/strict";
import {
  GAMES,
  MAX_PLAYERS,
  createLocalPlayers,
  setPlayerCount,
  isHandsRaised,
  mapPosesToPlayerSlots,
  applyPoseScoring,
  getLeaderboard,
  getRoundWinners,
  filterGamesByCategory,
  findGameById,
  type PoseLandmark
} from "./index.ts";

function makePose(centerX: number, handsUp: boolean, visibility = 0.95): PoseLandmark[] {
  const points: PoseLandmark[] = Array.from({ length: 33 }, () => ({
    x: centerX,
    y: 0.6,
    visibility
  }));
  points[0] = { x: centerX, y: 0.25, visibility };
  points[11] = { x: centerX - 0.04, y: 0.45, visibility };
  points[12] = { x: centerX + 0.04, y: 0.45, visibility };
  points[15] = { x: centerX - 0.06, y: handsUp ? 0.22 : 0.68, visibility };
  points[16] = { x: centerX + 0.06, y: handsUp ? 0.22 : 0.68, visibility };
  return points;
}

test("createLocalPlayers clamps 1..4 players, trims names, and caps length at 18", () => {
  assert.equal(MAX_PLAYERS, 4);
  const clampedLow = createLocalPlayers(0);
  assert.equal(clampedLow.length, 1);
  assert.deepEqual(clampedLow[0], {
    id: "p1",
    slot: 1,
    name: "Pemain 1",
    score: 0,
    handsRaised: false
  });

  const clampedHigh = createLocalPlayers(9, [
    "  Ibu  ",
    "NamaPanjangSekaliLebihDari18Karakter",
    "   "
  ]);
  assert.equal(clampedHigh.length, 4);
  assert.equal(clampedHigh[0].name, "Ibu");
  assert.equal(clampedHigh[1].name, "NamaPanjangSekaliL");
  assert.equal(clampedHigh[2].name, "Pemain 3");
  assert.equal(clampedHigh[3].name, "Pemain 4");
});

test("setPlayerCount preserves existing names when expanding or shrinking", () => {
  const two = createLocalPlayers(2, ["Ayah", "Ibu"]);
  const four = setPlayerCount(two, 4);
  assert.equal(four.length, 4);
  assert.deepEqual(
    four.map((p) => p.name),
    ["Ayah", "Ibu", "Pemain 3", "Pemain 4"]
  );

  const backToOne = setPlayerCount(four, 1);
  assert.equal(backToOne.length, 1);
  assert.equal(backToOne[0].name, "Ayah");
});

test("isHandsRaised checks both wrists above shoulders with sufficient visibility", () => {
  assert.equal(isHandsRaised(makePose(0.5, true, 0.9)), true);
  assert.equal(isHandsRaised(makePose(0.5, false, 0.9)), false);
  assert.equal(isHandsRaised(makePose(0.5, true, 0.2)), false);
  assert.equal(isHandsRaised([]), false);
});

test("mapPosesToPlayerSlots maps camera coordinates into 1..4 player lanes", () => {
  const poses = [
    makePose(0.88, true),
    makePose(0.62, false),
    makePose(0.38, true),
    makePose(0.12, true)
  ];

  const mirroredSlots = mapPosesToPlayerSlots(poses, 4, { mirrored: true });
  assert.equal(mirroredSlots.get(0)?.handsRaised, true);
  assert.equal(mirroredSlots.get(1)?.handsRaised, false);
  assert.equal(mirroredSlots.get(2)?.handsRaised, true);
  assert.equal(mirroredSlots.get(3)?.handsRaised, true);

  const nonMirroredSlots = mapPosesToPlayerSlots(poses, 4, { mirrored: false });
  assert.equal(nonMirroredSlots.get(0)?.handsRaised, true);
  assert.equal(nonMirroredSlots.get(2)?.handsRaised, false);
});

test("applyPoseScoring awards points only when roundActive is true", () => {
  const players = createLocalPlayers(2, ["P1", "P2"]);
  const slotMatches = new Map([
    [0, { landmarks: makePose(0.75, true), handsRaised: true }],
    [1, { landmarks: makePose(0.25, false), handsRaised: false }]
  ]);

  const paused = applyPoseScoring(players, slotMatches, false);
  assert.equal(paused[0].score, 0);
  assert.equal(paused[0].handsRaised, true);

  const scored = applyPoseScoring(players, slotMatches, true);
  assert.equal(scored[0].score, 1);
  assert.equal(scored[1].score, 0);
});

test("getLeaderboard and getRoundWinners sort and detect ties", () => {
  const base = createLocalPlayers(3, ["A", "B", "C"]);
  assert.deepEqual(getRoundWinners(base), []);

  const tied = [
    { ...base[0], score: 5 },
    { ...base[1], score: 12 },
    { ...base[2], score: 12 }
  ];
  assert.deepEqual(
    getLeaderboard(tied).map((p) => p.name),
    ["B", "C", "A"]
  );
  assert.deepEqual(
    getRoundWinners(tied).map((p) => p.name),
    ["B", "C"]
  );
});

test("GAMES has 50 items, findGameById resolves slugs, and filterGamesByCategory works", () => {
  assert.equal(GAMES.length, 50);
  assert.equal(findGameById("dance-battle")?.title, "Dance Battle");
  assert.equal(findGameById("unknown")?.id, "dance-battle");
  assert.equal(filterGamesByCategory(GAMES, "ALL").length, 50);
  assert.ok(filterGamesByCategory(GAMES, "MOTION").every((g) => g.category === "MOTION"));
});
