/**
 * Shared calm-game session recording (#345).
 *
 * A session record deliberately contains only the game id, the local
 * calendar day, a timestamp, and an optional action count. It never
 * contains worry text, reflection content, notes, or anything typed.
 * Signed-in sessions live in Firestore `practiceSessions`
 * (kind: 'game', techniqueId: 'game-<id>'); guest sessions live in
 * the registered local store below and are cleared by delete-data.
 */

export const GAME_SESSION_IDS = [
  'reset',
  'ripples',
  'breath',
  'match',
  'grid',
  'garden',
  'worry',
  'dot',
  'colour',
  'countback',
  'drama',
] as const;

export type GameSessionId = (typeof GAME_SESSION_IDS)[number];

export interface GameSessionRecord {
  gameId: GameSessionId;
  /** Local calendar day, YYYY-MM-DD. */
  practicedOn: string;
  createdAt: number;
  /** Actions in the meaningful engagement (taps, cycles, releases…). */
  count?: number;
}

/**
 * Gentle meaningful-engagement thresholds. Completion games (reset,
 * match, dot, colour, countback, drama) report on completion; the
 * open-ended games report once per threshold reached — never per tap.
 * Worry Balloon reports once per released balloon (count only).
 */
export const GAME_SESSION_THRESHOLDS = {
  ripples: 10,
  breath: 4,
  grid: 16,
  garden: 12,
  worry: 1,
} as const;

export const GUEST_GAME_SESSIONS_KEY = 'psw_game_sessions_v1';
export const GAME_SESSIONS_EVENT = 'psw:game-sessions-changed';

/** Keep the guest log bounded so it can never grow into a quota problem. */
const MAX_GUEST_SESSIONS = 2000;

export const GAME_LABELS: Record<GameSessionId, { en: string; bn: string }> = {
  reset: { en: 'One-minute reset', bn: 'এক মিনিটের রিসেট' },
  ripples: { en: 'Calm ripples', bn: 'শান্ত ঢেউ' },
  breath: { en: 'Breath orb', bn: 'শ্বাসের গোলক' },
  match: { en: 'Memory match', bn: 'স্মৃতি মেলানো' },
  grid: { en: 'Zen grid', bn: 'জেন গ্রিড' },
  garden: { en: 'Sound garden', bn: 'শব্দের বাগান' },
  worry: { en: 'Worry balloon', bn: 'দুশ্চিন্তার বেলুন' },
  dot: { en: 'Calm dot', bn: 'শান্ত বিন্দু' },
  colour: { en: 'Color match', bn: 'রঙ মেলানো' },
  countback: { en: 'Count back', bn: 'উল্টো গোনা' },
  drama: { en: 'Drama Triangle', bn: 'ড্রামা ট্রায়াঙ্গল' },
};

export function isGameSessionId(value: unknown): value is GameSessionId {
  return (
    typeof value === 'string' &&
    (GAME_SESSION_IDS as readonly string[]).includes(value)
  );
}

export const gameTechniqueId = (gameId: GameSessionId): string =>
  `game-${gameId}`;

export function gameIdFromTechniqueId(
  techniqueId: string,
): GameSessionId | null {
  if (!techniqueId.startsWith('game-')) return null;
  const id = techniqueId.slice('game-'.length);
  return isGameSessionId(id) ? id : null;
}

/** True exactly when `count` reaches a multiple of the threshold. */
export function reachedGameThreshold(count: number, threshold: number): boolean {
  return (
    Number.isFinite(count) &&
    threshold > 0 &&
    count >= threshold &&
    count % threshold === 0
  );
}

export function gameDayKey(date: Date): string {
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Sanitise unknown stored/imported data into session records. Extra
 * fields (including any text) are dropped, corrupt rows are skipped.
 */
export function parseGameSessions(value: unknown): GameSessionRecord[] {
  if (!Array.isArray(value)) return [];
  const out: GameSessionRecord[] = [];
  for (const row of value) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    if (!isGameSessionId(r.gameId)) continue;
    const practicedOn =
      typeof r.practicedOn === 'string' && DAY_RE.test(r.practicedOn)
        ? r.practicedOn
        : null;
    const createdAt =
      typeof r.createdAt === 'number' &&
      Number.isFinite(r.createdAt) &&
      r.createdAt > 0
        ? r.createdAt
        : practicedOn
          ? Date.parse(`${practicedOn}T12:00:00`)
          : NaN;
    if (!Number.isFinite(createdAt)) continue;
    const count =
      typeof r.count === 'number' && Number.isFinite(r.count) && r.count > 0
        ? Math.min(100000, Math.floor(r.count))
        : undefined;
    out.push({
      gameId: r.gameId,
      practicedOn: practicedOn ?? gameDayKey(new Date(createdAt)),
      createdAt,
      ...(count ? { count } : {}),
    });
  }
  return out.slice(-MAX_GUEST_SESSIONS);
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadGuestGameSessions(
  storage: StorageLike | null = defaultStorage(),
): GameSessionRecord[] {
  if (!storage) return [];
  try {
    const raw = storage.getItem(GUEST_GAME_SESSIONS_KEY);
    return raw ? parseGameSessions(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

/**
 * Append one guest session. Storage failure (full/blocked/private
 * mode) never throws and never blocks the game; the in-memory list is
 * still returned so the history can show it for this visit.
 */
export function appendGuestGameSession(
  record: GameSessionRecord,
  storage: StorageLike | null = defaultStorage(),
): GameSessionRecord[] {
  const clean = parseGameSessions([record]);
  const next = [...loadGuestGameSessions(storage), ...clean].slice(
    -MAX_GUEST_SESSIONS,
  );
  if (storage && clean.length) {
    try {
      storage.setItem(GUEST_GAME_SESSIONS_KEY, JSON.stringify(next));
    } catch {
      /* playable without persistence; no false "saved" claim is made */
    }
  }
  try {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new Event(GAME_SESSIONS_EVENT));
    }
  } catch {
    /* non-browser environment */
  }
  return next;
}

export function clearGuestGameSessions(
  storage: StorageLike | null = defaultStorage(),
): void {
  try {
    storage?.removeItem(GUEST_GAME_SESSIONS_KEY);
  } catch {
    /* ignore */
  }
}
