export const MIN_PLAYERS = 1;
export const MAX_PLAYERS = 4;
export const MAX_PLAYER_NAME_LENGTH = 18;
export const MAX_SCORE = 9999;

export type PlayerSlot = 1 | 2 | 3 | 4;

export type Player = {
  id: string;
  slot: PlayerSlot;
  name: string;
  score: number;
  handsRaised: boolean;
};

export type PoseLandmark = {
  x: number;
  y: number;
  z?: number;
  visibility?: number;
};

export type SlotPoseMatch = {
  landmarks: PoseLandmark[];
  handsRaised: boolean;
  centerX: number;
};

export type RoomSnapshot = {
  id: string;
  gameId: string;
  roundStarted: boolean;
  roundFinished: boolean;
  roundDuration: number | null;
  secondsLeft: number | null;
  phoneConnected: boolean;
  cameraActive: boolean;
  cameraMirrored?: boolean;
  cameraMessage: string;
  players: Player[];
};

const VISIBILITY_THRESHOLD = 0.45;

export function clampPlayerCount(count: number): number {
  if (!Number.isFinite(count)) return MIN_PLAYERS;
  return Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, Math.trunc(count)));
}

export function sanitizePlayerName(rawName: string | undefined, slot: number): string {
  const trimmed = String(rawName ?? "").trim().slice(0, MAX_PLAYER_NAME_LENGTH);
  return trimmed || `Pemain ${slot}`;
}

export function createLocalPlayers(count: number, names: readonly string[] = []): Player[] {
  const safeCount = clampPlayerCount(count);
  const players: Player[] = [];
  for (let i = 0; i < safeCount; i++) {
    const slot = (i + 1) as PlayerSlot;
    players.push({
      id: `p${slot}`,
      slot,
      name: sanitizePlayerName(names[i], slot),
      score: 0,
      handsRaised: false
    });
  }
  return players;
}

export function setPlayerCount(players: readonly Player[], nextCount: number): Player[] {
  const safeCount = clampPlayerCount(nextCount);
  const next: Player[] = [];
  for (let i = 0; i < safeCount; i++) {
    const slot = (i + 1) as PlayerSlot;
    const existing = players[i];
    next.push(
      existing
        ? { ...existing, id: `p${slot}`, slot }
        : {
            id: `p${slot}`,
            slot,
            name: sanitizePlayerName(undefined, slot),
            score: 0,
            handsRaised: false
          }
    );
  }
  return next;
}

function isLandmarkVisible(point: PoseLandmark | undefined): point is PoseLandmark {
  return Boolean(point && Number.isFinite(point.x) && Number.isFinite(point.y) && (point.visibility ?? 1) > VISIBILITY_THRESHOLD);
}

export function isHandsRaised(landmarks: readonly PoseLandmark[]): boolean {
  if (landmarks.length < 17) return false;
  const leftShoulder = landmarks[11];
  const rightShoulder = landmarks[12];
  const leftWrist = landmarks[15];
  const rightWrist = landmarks[16];

  if (
    !isLandmarkVisible(leftShoulder) ||
    !isLandmarkVisible(rightShoulder) ||
    !isLandmarkVisible(leftWrist) ||
    !isLandmarkVisible(rightWrist)
  ) {
    return false;
  }

  return leftWrist.y < leftShoulder.y && rightWrist.y < rightShoulder.y;
}

export function getPoseCenterX(landmarks: readonly PoseLandmark[]): number | null {
  const pairs: ReadonlyArray<readonly [number, number]> = [
    [11, 12],
    [23, 24]
  ];
  for (const [a, b] of pairs) {
    const pA = landmarks[a];
    const pB = landmarks[b];
    if (isLandmarkVisible(pA) && isLandmarkVisible(pB)) {
      return Math.min(1, Math.max(0, (pA.x + pB.x) / 2));
    }
  }

  if (isLandmarkVisible(landmarks[0])) {
    return Math.min(1, Math.max(0, landmarks[0].x));
  }

  const visible = landmarks.filter(isLandmarkVisible);
  if (visible.length === 0) return null;
  const sum = visible.reduce((acc, p) => acc + p.x, 0);
  return Math.min(1, Math.max(0, sum / visible.length));
}

export function mapPosesToPlayerSlots(
  poses: readonly PoseLandmark[][],
  playerCount: number,
  options: { mirrored?: boolean } = {}
): Map<number, SlotPoseMatch> {
  const safeCount = clampPlayerCount(playerCount);
  const mirrored = options.mirrored ?? true;
  const matches = new Map<number, { match: SlotPoseMatch; distance: number }>();

  for (const landmarks of poses) {
    const rawX = getPoseCenterX(landmarks);
    if (rawX === null) continue;

    const displayX = mirrored ? 1 - rawX : rawX;
    const clampedX = Math.min(0.9999, Math.max(0, displayX));
    const slotIndex = Math.floor(clampedX * safeCount);
    const laneCenter = (slotIndex + 0.5) / safeCount;
    const distance = Math.abs(clampedX - laneCenter);

    const existing = matches.get(slotIndex);
    if (!existing || distance < existing.distance) {
      matches.set(slotIndex, {
        distance,
        match: {
          landmarks,
          handsRaised: isHandsRaised(landmarks),
          centerX: clampedX
        }
      });
    }
  }

  const result = new Map<number, SlotPoseMatch>();
  for (const [slotIndex, entry] of matches) {
    result.set(slotIndex, entry.match);
  }
  return result;
}

export function applyPoseScoring(
  players: readonly Player[],
  slotMatches: ReadonlyMap<number, Pick<SlotPoseMatch, "handsRaised">>,
  roundActive: boolean
): Player[] {
  return players.map((player, index) => {
    const match = slotMatches.get(index);
    const handsRaised = Boolean(match?.handsRaised);
    const nextScore =
      roundActive && handsRaised ? Math.min(MAX_SCORE, player.score + 1) : player.score;
    return {
      ...player,
      handsRaised,
      score: nextScore
    };
  });
}

export function getLeaderboard(players: readonly Player[]): Player[] {
  return [...players].sort((a, b) => b.score - a.score || a.slot - b.slot);
}

export function getRoundWinners(players: readonly Player[]): Player[] {
  const board = getLeaderboard(players);
  if (board.length === 0 || board[0].score <= 0) return [];
  const topScore = board[0].score;
  return board.filter((player) => player.score === topScore);
}
