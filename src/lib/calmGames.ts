/**
 * Pure logic for the three tiny mind games in CalmGames:
 *  1. Calm dot    — tap one large dot; it only moves when tapped.
 *  2. Color match — tap the tile matching the named color + shape.
 *  3. Count back  — count back by 2, 3 or 5, picking each next number.
 *
 * Shared rules for panic use: no timers, no scores, no fail states.
 * A wrong pick changes nothing except a gentle "try another" note;
 * finishing a round simply offers to rest or go again. Nothing here
 * reads or writes storage — CalmGames reports a finished round to its
 * parent through `onSessionComplete` (see CalmGameSessionResult) and
 * the parent records it via lib/gameSessions (#345).
 */
import type { GameSessionId } from './gameSessions';

export type CalmGameId = Exclude<GameSessionId, 'drama'>;

/** Reported once per finished round; in-memory only unless a parent saves it. */
export interface CalmGameSessionResult {
  game: GameSessionId;
  /** Rounds of this game finished since the component mounted. */
  roundsCompleted: number;
  /** Total taps/picks in this game since mount (wrong picks included). */
  actions: number;
}

type Rng = () => number;

function shuffled<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.min(i, Math.floor(rng() * (i + 1)));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* 1. Calm dot                                                         */
/* ------------------------------------------------------------------ */

export const DOT_GOAL = 8;

/** Gentle path across the arena, in % — kept clear of the edges so the
 *  large (88px) dot is never clipped on a narrow phone. */
export const DOT_POSITIONS = [
  { x: 50, y: 50 },
  { x: 24, y: 28 },
  { x: 72, y: 30 },
  { x: 78, y: 68 },
  { x: 48, y: 76 },
  { x: 22, y: 66 },
  { x: 36, y: 38 },
  { x: 64, y: 54 },
] as const;

export interface DotGameState {
  taps: number;
  rounds: number;
  actions: number;
  complete: boolean;
}

export function createDotGame(): DotGameState {
  return { taps: 0, rounds: 0, actions: 0, complete: false };
}

export function dotPositionIndex(state: DotGameState): number {
  return Math.min(state.taps, DOT_POSITIONS.length - 1);
}

/** Tapping a completed round starts the next one — there is no dead end. */
export function tapDot(state: DotGameState): {
  state: DotGameState;
  justCompleted: boolean;
} {
  if (state.complete) {
    return {
      state: { ...state, taps: 1, actions: state.actions + 1, complete: false },
      justCompleted: false,
    };
  }
  const taps = state.taps + 1;
  const complete = taps >= DOT_GOAL;
  return {
    state: {
      taps,
      rounds: state.rounds + (complete ? 1 : 0),
      actions: state.actions + 1,
      complete,
    },
    justCompleted: complete,
  };
}

/* ------------------------------------------------------------------ */
/* 2. Color + shape match                                              */
/* ------------------------------------------------------------------ */

export const COLOUR_GOAL = 5;
export const COLOUR_OPTION_COUNT = 4;

/** Shape + name always accompany the color, so matching never relies
 *  on color vision alone. Tile colors live in CalmGames (Tailwind). */
export const COLOUR_TILES = [
  {
    id: 'green-circle',
    symbol: '●',
    label: 'Green circle',
    labelBn: 'সবুজ বৃত্ত',
  },
  { id: 'blue-square', symbol: '■', label: 'Blue square', labelBn: 'নীল বর্গ' },
  {
    id: 'warm-triangle',
    symbol: '▲',
    label: 'Warm triangle',
    labelBn: 'উষ্ণ ত্রিভুজ',
  },
  {
    id: 'rose-diamond',
    symbol: '◆',
    label: 'Rose diamond',
    labelBn: 'গোলাপি হীরা-আকৃতি',
  },
  { id: 'pale-moon', symbol: '☾', label: 'Pale moon', labelBn: 'ফ্যাকাশে চাঁদ' },
  {
    id: 'soft-cross',
    symbol: '✚',
    label: 'Soft cross',
    labelBn: 'নরম যোগচিহ্ন',
  },
] as const;

export type ColourTileId = (typeof COLOUR_TILES)[number]['id'];

export interface ColourGameState {
  targetId: ColourTileId;
  optionIds: ColourTileId[];
  /** Wrong picks this round, dimmed in the UI but still tappable. */
  triedIds: ColourTileId[];
  matches: number;
  rounds: number;
  actions: number;
  lastPick: 'correct' | 'gentle' | null;
  complete: boolean;
}

function nextColourRound(
  rng: Rng,
  previousTargetId?: ColourTileId,
): Pick<ColourGameState, 'targetId' | 'optionIds' | 'triedIds'> {
  const pool = COLOUR_TILES.map((t) => t.id).filter(
    (id) => id !== previousTargetId,
  );
  const targetId =
    pool[Math.min(pool.length - 1, Math.floor(rng() * pool.length))];
  const others = shuffled(
    COLOUR_TILES.map((t) => t.id).filter((id) => id !== targetId),
    rng,
  ).slice(0, COLOUR_OPTION_COUNT - 1);
  return {
    targetId,
    optionIds: shuffled([targetId, ...others], rng),
    triedIds: [],
  };
}

export function createColourGame(rng: Rng = Math.random): ColourGameState {
  return {
    ...nextColourRound(rng),
    matches: 0,
    rounds: 0,
    actions: 0,
    lastPick: null,
    complete: false,
  };
}

export function chooseColour(
  state: ColourGameState,
  pickedId: ColourTileId,
  rng: Rng = Math.random,
): { state: ColourGameState; correct: boolean; justCompleted: boolean } {
  if (state.complete) return { state, correct: false, justCompleted: false };
  const actions = state.actions + 1;
  if (pickedId !== state.targetId) {
    return {
      state: {
        ...state,
        actions,
        lastPick: 'gentle',
        triedIds: state.triedIds.includes(pickedId)
          ? state.triedIds
          : [...state.triedIds, pickedId],
      },
      correct: false,
      justCompleted: false,
    };
  }
  const matches = state.matches + 1;
  const complete = matches >= COLOUR_GOAL;
  return {
    state: {
      ...state,
      // Keep the finished board visible on completion; "keep going"
      // (restartColourGame) deals the next round.
      ...(complete ? { triedIds: [] } : nextColourRound(rng, state.targetId)),
      matches,
      rounds: state.rounds + (complete ? 1 : 0),
      actions,
      lastPick: 'correct',
      complete,
    },
    correct: true,
    justCompleted: complete,
  };
}

/** Deal a fresh round, keeping the session's rounds/actions totals. */
export function restartColourGame(
  state: ColourGameState,
  rng: Rng = Math.random,
): ColourGameState {
  return {
    ...nextColourRound(rng, state.targetId),
    matches: 0,
    rounds: state.rounds,
    actions: state.actions,
    lastPick: null,
    complete: false,
  };
}

/* ------------------------------------------------------------------ */
/* 3. Count back (gentler step choice, #506)                           */
/* ------------------------------------------------------------------ */

/** Pre-game choices: gentler by 2, the original by 3, harder by 5. */
export const COUNT_BACK_OPTIONS = [
  { start: 20, step: 2 },
  { start: 30, step: 3 },
  { start: 50, step: 5 },
] as const;

export type CountBackOption = (typeof COUNT_BACK_OPTIONS)[number];

/** The original round, kept as the default. */
export const COUNT_BACK_DEFAULT: CountBackOption = COUNT_BACK_OPTIONS[1];
export const COUNT_BACK_START = COUNT_BACK_DEFAULT.start;
export const COUNT_BACK_STEP = COUNT_BACK_DEFAULT.step;

export interface CountBackState {
  /** Start of this round (20, 30 or 50). */
  start: number;
  /** Step counted back each pick (2, 3 or 5). */
  step: number;
  current: number;
  /** Three choices for the next number, correct one included. */
  choices: number[];
  steps: number;
  rounds: number;
  actions: number;
  lastPick: 'correct' | 'gentle' | null;
  complete: boolean;
}

function countBackChoices(current: number, step: number, rng: Rng): number[] {
  const correct = current - step;
  // Distractors hug the answer; never offer a negative number.
  const low = correct - 1 >= 0 ? correct - 1 : correct + 2;
  return shuffled([correct, correct + 1, low], rng);
}

export function createCountBack(
  rng: Rng = Math.random,
  option: CountBackOption = COUNT_BACK_DEFAULT,
): CountBackState {
  return {
    start: option.start,
    step: option.step,
    current: option.start,
    choices: countBackChoices(option.start, option.step, rng),
    steps: 0,
    rounds: 0,
    actions: 0,
    lastPick: null,
    complete: false,
  };
}

export function chooseCountBack(
  state: CountBackState,
  picked: number,
  rng: Rng = Math.random,
): { state: CountBackState; correct: boolean; justCompleted: boolean } {
  if (state.complete) return { state, correct: false, justCompleted: false };
  const actions = state.actions + 1;
  if (picked !== state.current - state.step) {
    return {
      state: { ...state, actions, lastPick: 'gentle' },
      correct: false,
      justCompleted: false,
    };
  }
  const current = picked;
  const complete = current <= 0;
  return {
    state: {
      ...state,
      current,
      choices: complete ? [] : countBackChoices(current, state.step, rng),
      steps: state.steps + 1,
      rounds: state.rounds + (complete ? 1 : 0),
      actions,
      lastPick: 'correct',
      complete,
    },
    correct: true,
    justCompleted: complete,
  };
}

/**
 * Restart gently, keeping the session's rounds/actions totals. With no
 * option it replays the current start/step; passing one is how the
 * pre-game choice (#506) switches step mid-session.
 */
export function restartCountBack(
  state: CountBackState,
  rng: Rng = Math.random,
  option?: CountBackOption,
): CountBackState {
  const next =
    option ??
    COUNT_BACK_OPTIONS.find(
      (o) => o.start === state.start && o.step === state.step,
    ) ??
    COUNT_BACK_DEFAULT;
  return {
    ...createCountBack(rng, next),
    rounds: state.rounds,
    actions: state.actions,
  };
}
