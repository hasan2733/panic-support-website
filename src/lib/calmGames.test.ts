import { describe, expect, it } from 'vitest';
import {
  COLOUR_GOAL,
  COLOUR_OPTION_COUNT,
  COLOUR_TILES,
  COUNT_BACK_OPTIONS,
  COUNT_BACK_START,
  DOT_GOAL,
  DOT_POSITIONS,
  chooseColour,
  chooseCountBack,
  createColourGame,
  createCountBack,
  createDotGame,
  dotPositionIndex,
  restartColourGame,
  restartCountBack,
  tapDot,
} from './calmGames';

/** Deterministic rng cycling through fixed values in [0, 1). */
function seeded(values: number[]) {
  let i = 0;
  return () => values[i++ % values.length];
}

describe('calm dot', () => {
  it('moves only on tap and completes after DOT_GOAL taps', () => {
    let state = createDotGame();
    expect(dotPositionIndex(state)).toBe(0);
    for (let tap = 1; tap < DOT_GOAL; tap += 1) {
      const result = tapDot(state);
      state = result.state;
      expect(result.justCompleted).toBe(false);
      expect(state.complete).toBe(false);
      expect(dotPositionIndex(state)).toBe(tap);
    }
    const final = tapDot(state);
    expect(final.justCompleted).toBe(true);
    expect(final.state).toMatchObject({
      taps: DOT_GOAL,
      rounds: 1,
      actions: DOT_GOAL,
      complete: true,
    });
    // Dot stays on the last position instead of jumping away.
    expect(dotPositionIndex(final.state)).toBe(DOT_POSITIONS.length - 1);
  });

  it('tapping a completed round starts the next one, keeping totals', () => {
    let state = createDotGame();
    for (let tap = 0; tap < DOT_GOAL; tap += 1) state = tapDot(state).state;
    const again = tapDot(state);
    expect(again.state).toMatchObject({
      taps: 1,
      rounds: 1,
      actions: DOT_GOAL + 1,
      complete: false,
    });
  });

  it('keeps every position clear of the arena edges', () => {
    for (const pos of DOT_POSITIONS) {
      expect(pos.x).toBeGreaterThanOrEqual(18);
      expect(pos.x).toBeLessThanOrEqual(82);
      expect(pos.y).toBeGreaterThanOrEqual(22);
      expect(pos.y).toBeLessThanOrEqual(78);
    }
  });
});

describe('color + shape match', () => {
  it('deals distinct options that always include the target', () => {
    for (const seed of [[0], [0.99], [0.1, 0.7, 0.3, 0.9], [0.5, 0.2]]) {
      const state = createColourGame(seeded(seed));
      expect(state.optionIds).toHaveLength(COLOUR_OPTION_COUNT);
      expect(new Set(state.optionIds).size).toBe(COLOUR_OPTION_COUNT);
      expect(state.optionIds).toContain(state.targetId);
      for (const id of state.optionIds) {
        expect(COLOUR_TILES.some((t) => t.id === id)).toBe(true);
      }
    }
  });

  it('a wrong pick is gentle: target, options and matches are unchanged', () => {
    const state = createColourGame(seeded([0.2, 0.8, 0.4]));
    const wrong = state.optionIds.find((id) => id !== state.targetId)!;
    const result = chooseColour(state, wrong, seeded([0.5]));
    expect(result.correct).toBe(false);
    expect(result.justCompleted).toBe(false);
    expect(result.state.targetId).toBe(state.targetId);
    expect(result.state.optionIds).toEqual(state.optionIds);
    expect(result.state.matches).toBe(0);
    expect(result.state.triedIds).toEqual([wrong]);
    // Re-tapping the same wrong tile does not pile up duplicates.
    const again = chooseColour(result.state, wrong, seeded([0.5]));
    expect(again.state.triedIds).toEqual([wrong]);
    expect(again.state.actions).toBe(2);
  });

  it('correct picks advance, never repeat the target, and complete the round', () => {
    let state = createColourGame(seeded([0.3, 0.6, 0.1, 0.9]));
    const rng = seeded([0.15, 0.85, 0.45, 0.65, 0.05]);
    for (let match = 1; match <= COLOUR_GOAL; match += 1) {
      const previousTarget = state.targetId;
      const result = chooseColour(state, state.targetId, rng);
      state = result.state;
      expect(result.correct).toBe(true);
      expect(state.matches).toBe(match);
      if (match < COLOUR_GOAL) {
        expect(result.justCompleted).toBe(false);
        expect(state.targetId).not.toBe(previousTarget);
        expect(state.optionIds).toContain(state.targetId);
      }
    }
    expect(state).toMatchObject({
      complete: true,
      rounds: 1,
      lastPick: 'correct',
    });
    // Picks after completion are inert until the player chooses to continue.
    expect(chooseColour(state, state.targetId, rng).state).toBe(state);

    const next = restartColourGame(state, rng);
    expect(next).toMatchObject({ matches: 0, rounds: 1, complete: false });
    expect(next.actions).toBe(state.actions);
    expect(next.optionIds).toContain(next.targetId);
  });
});

describe('count back', () => {
  it('starts at 30 with three distinct choices including 27', () => {
    const state = createCountBack(seeded([0.4, 0.9]));
    expect(state.current).toBe(COUNT_BACK_START);
    expect(state.choices).toHaveLength(3);
    expect(new Set(state.choices).size).toBe(3);
    expect(state.choices).toContain(27);
  });

  it('a wrong pick changes nothing but the gentle note', () => {
    const state = createCountBack(seeded([0.1]));
    const wrong = state.choices.find((c) => c !== 27)!;
    const result = chooseCountBack(state, wrong, seeded([0.1]));
    expect(result.correct).toBe(false);
    expect(result.state.current).toBe(30);
    expect(result.state.choices).toEqual(state.choices);
    expect(result.state.steps).toBe(0);
    expect(result.state.lastPick).toBe('gentle');
  });

  it('walks 30 → 0 in ten correct picks and never offers a negative', () => {
    let state = createCountBack(seeded([0.7, 0.2, 0.55]));
    const rng = seeded([0.05, 0.95, 0.35, 0.65]);
    const seen: number[] = [];
    while (!state.complete) {
      expect(state.choices.every((c) => c >= 0)).toBe(true);
      expect(state.choices).toContain(state.current - 3);
      const result = chooseCountBack(state, state.current - 3, rng);
      state = result.state;
      seen.push(state.current);
      expect(result.justCompleted).toBe(state.complete);
    }
    expect(seen).toEqual([27, 24, 21, 18, 15, 12, 9, 6, 3, 0]);
    expect(state).toMatchObject({ steps: 10, rounds: 1, choices: [] });

    const again = restartCountBack(state, rng);
    expect(again).toMatchObject({
      current: COUNT_BACK_START,
      steps: 0,
      rounds: 1,
      complete: false,
    });
    expect(again.actions).toBe(state.actions);
  });

  it('offers by 2 from 20, by 3 from 30 (default) and by 5 from 50 (#506)', () => {
    expect(COUNT_BACK_OPTIONS).toEqual([
      { start: 20, step: 2 },
      { start: 30, step: 3 },
      { start: 50, step: 5 },
    ]);
    const fallback = createCountBack(seeded([0.4]));
    expect(fallback).toMatchObject({ start: 30, step: 3, current: 30 });
  });

  it.each(COUNT_BACK_OPTIONS)(
    'by $step from $start: choices include the correct next number and the round completes at zero',
    (option) => {
      let state = createCountBack(seeded([0.7, 0.2, 0.55]), option);
      const rng = seeded([0.05, 0.95, 0.35, 0.65]);
      expect(state).toMatchObject({
        start: option.start,
        step: option.step,
        current: option.start,
      });
      while (!state.complete) {
        expect(state.choices).toHaveLength(3);
        expect(new Set(state.choices).size).toBe(3);
        expect(state.choices.every((c) => c >= 0)).toBe(true);
        expect(state.choices).toContain(state.current - option.step);
        const result = chooseCountBack(state, state.current - option.step, rng);
        expect(result.correct).toBe(true);
        state = result.state;
        expect(result.justCompleted).toBe(state.complete);
      }
      expect(state.current).toBe(0);
      expect(state.steps).toBe(option.start / option.step);
      expect(state).toMatchObject({ rounds: 1, choices: [] });
    },
  );

  it('a wrong pick on the gentler step is still gentle, and switching step restarts keeping totals', () => {
    const gentle = COUNT_BACK_OPTIONS[0];
    const state = createCountBack(seeded([0.1]), gentle);
    const wrong = state.choices.find((c) => c !== 18)!;
    const result = chooseCountBack(state, wrong, seeded([0.1]));
    expect(result.correct).toBe(false);
    expect(result.state).toMatchObject({
      current: 20,
      steps: 0,
      lastPick: 'gentle',
    });

    const switched = restartCountBack(
      result.state,
      seeded([0.1]),
      COUNT_BACK_OPTIONS[2],
    );
    expect(switched).toMatchObject({
      start: 50,
      step: 5,
      current: 50,
      steps: 0,
      rounds: result.state.rounds,
      actions: result.state.actions,
      complete: false,
    });
    expect(switched.choices).toContain(45);

    // Restarting with no option replays the chosen step, not the default.
    const replayed = restartCountBack(switched, seeded([0.1]));
    expect(replayed).toMatchObject({ start: 50, step: 5, current: 50 });
  });
});
