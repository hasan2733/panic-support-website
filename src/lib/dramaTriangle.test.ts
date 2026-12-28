import { describe, expect, it } from 'vitest';
import {
  QUIZ,
  RECENT_STORAGE_KEY,
  REFLECTION_STORAGE_KEY,
  SCENARIOS,
  clearReflections,
  dailyScenario,
  exitedTriangle,
  loadRecentScenarioIds,
  loadReflections,
  nextRecentIds,
  pickNextScenario,
  recentStorageKey,
  recordPlayedScenario,
  reflectionStorageKey,
  saveRecentScenarioIds,
  saveReflection,
  shuffledChoices,
  summarizeReflections,
  type ReflectionEntry,
} from './dramaTriangle';

const makeStorage = () => {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  };
};

const entry = (over: Partial<ReflectionEntry>): ReflectionEntry => ({
  id: '1',
  date: '2026-12-24',
  scenarioId: 'family-marks',
  enteredAs: 'victim',
  path: ['victim', 'adult'],
  exited: true,
  trigger: 'marks',
  ...over,
});

describe('drama triangle content', () => {
  it('has 12 scenarios across all scene kinds, each 3 steps x 4 positions, EN+BN', () => {
    expect(SCENARIOS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(SCENARIOS.map((s) => s.id)).size).toBe(SCENARIOS.length);
    const kinds = new Set(SCENARIOS.map((s) => s.kind));
    expect(kinds).toEqual(
      new Set([
        'family', 'class', 'friend', 'selftalk', 'teacher', 'team',
        'social', 'money', 'health', 'exam', 'roommate', 'online',
      ]),
    );
    for (const s of SCENARIOS) {
      for (const text of [s.title, s.setup, s.trigger]) {
        expect(text.en.trim().length).toBeGreaterThan(0);
        expect(text.bn.trim().length).toBeGreaterThan(0);
      }
      expect(s.steps).toHaveLength(3);
      for (const step of s.steps) {
        expect(step.prompt.en.trim().length).toBeGreaterThan(0);
        expect(step.prompt.bn.trim().length).toBeGreaterThan(0);
        expect(step.choices).toHaveLength(4);
        expect(new Set(step.choices.map((ch) => ch.position))).toEqual(
          new Set(['victim', 'persecutor', 'rescuer', 'adult']),
        );
        for (const ch of step.choices) {
          expect(ch.text.en.trim().length).toBeGreaterThan(0);
          expect(ch.text.bn.trim().length).toBeGreaterThan(0);
          expect(ch.feedback.en.trim().length).toBeGreaterThan(0);
          expect(ch.feedback.bn.trim().length).toBeGreaterThan(0);
        }
      }
    }
  });

  it('quiz covers all three roles with explanations', () => {
    expect(new Set(QUIZ.map((q) => q.answer))).toEqual(
      new Set(['victim', 'persecutor', 'rescuer']),
    );
    for (const q of QUIZ) expect(q.why.en.length).toBeGreaterThan(0);
  });

  it('daily scenario is deterministic per date (kept for compatibility)', () => {
    expect(dailyScenario('2026-12-24').id).toBe(dailyScenario('2026-12-24').id);
  });

  it('pickNextScenario avoids recently played scenarios', () => {
    const recent = SCENARIOS.slice(0, -1).map((s) => s.id);
    // Only the last scenario is unplayed, whatever the rng says.
    expect(pickNextScenario(recent, () => 0).id).toBe(SCENARIOS[SCENARIOS.length - 1].id);
    expect(pickNextScenario(recent, () => 0.999).id).toBe(SCENARIOS[SCENARIOS.length - 1].id);
    // Unknown ids in the recent list are ignored.
    expect(pickNextScenario(['nope', SCENARIOS[0].id], () => 0).id).toBe(SCENARIOS[1].id);
  });

  it('rotates through the whole pool without repeats, then resets the round', () => {
    let recent: string[] = [];
    const played: string[] = [];
    let seed = 7;
    const rng = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let i = 0; i < SCENARIOS.length; i += 1) {
      const next = pickNextScenario(recent, rng);
      played.push(next.id);
      recent = nextRecentIds(recent, next.id);
    }
    expect(new Set(played).size).toBe(SCENARIOS.length);
    expect(recent).toHaveLength(SCENARIOS.length);
    // Round exhausted: next pick starts a new round, no immediate repeat.
    const afterReset = pickNextScenario(recent, rng);
    expect(afterReset.id).not.toBe(played[played.length - 1]);
    expect(nextRecentIds(recent, afterReset.id)).toEqual([afterReset.id]);
    // Replaying one already in the round does not duplicate it.
    expect(nextRecentIds(['family-marks', 'exam-eve'], 'family-marks')).toEqual([
      'exam-eve',
      'family-marks',
    ]);
  });

  it('recent scenario ids round-trip through storage, ignoring corrupt data', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    expect(loadRecentScenarioIds(storage)).toEqual([]);
    saveRecentScenarioIds(['family-marks', 'exam-eve', 'unknown-id'], storage);
    expect(loadRecentScenarioIds(storage)).toEqual(['family-marks', 'exam-eve']);
    expect(recordPlayedScenario('roommate-mess', storage)).toEqual([
      'family-marks',
      'exam-eve',
      'roommate-mess',
    ]);
    expect(store.get(RECENT_STORAGE_KEY)).toContain('roommate-mess');
    store.set(RECENT_STORAGE_KEY, '{broken');
    expect(loadRecentScenarioIds(storage)).toEqual([]);
    store.set(RECENT_STORAGE_KEY, JSON.stringify(['exam-eve', 42, 'nope']));
    expect(loadRecentScenarioIds(storage)).toEqual(['exam-eve']);
  });
});

describe('reflection logic', () => {
  it('detects Adult exit in a path', () => {
    expect(exitedTriangle(['victim', 'persecutor'])).toBe(false);
    expect(exitedTriangle(['rescuer', 'adult'])).toBe(true);
  });

  it('summarizes most-entered role, exits and guilt-free 7-day practice', () => {
    const summary = summarizeReflections(
      [
        entry({ id: 'a', date: '2026-12-24', enteredAs: 'rescuer' }),
        entry({ id: 'b', date: '2026-12-23', enteredAs: 'rescuer', exited: false }),
        entry({ id: 'c', date: '2026-12-10', enteredAs: 'victim' }),
      ],
      '2026-12-24',
    );
    expect(summary.total).toBe(3);
    expect(summary.exits).toBe(2);
    expect(summary.mostEntered).toBe('rescuer');
    expect(summary.practicedLast7).toBe(2);
  });

  it('shuffles choices deterministically so Adult is not predictably last', () => {
    const adultPositions = [0, 0, 0, 0];
    for (const scenario of SCENARIOS) {
      scenario.steps.forEach((step, stepIndex) => {
        const shuffled = shuffledChoices(scenario, stepIndex);
        // Stable across re-renders and a permutation of the original.
        expect(shuffledChoices(scenario, stepIndex)).toEqual(shuffled);
        expect(new Set(shuffled.map((ch) => ch.position))).toEqual(
          new Set(step.choices.map((ch) => ch.position)),
        );
        adultPositions[shuffled.findIndex((ch) => ch.position === 'adult')] += 1;
      });
    }
    // Adult exit appears in every slot, and last is not the usual spot.
    for (const count of adultPositions) expect(count).toBeGreaterThanOrEqual(4);
    expect(adultPositions[3]).toBeLessThan(SCENARIOS.length * 3 * 0.5);
  });

  it('scopes reflection and recent storage by account, guest by default', () => {
    expect(reflectionStorageKey()).toBe(REFLECTION_STORAGE_KEY);
    expect(reflectionStorageKey('guest')).toBe(REFLECTION_STORAGE_KEY);
    expect(reflectionStorageKey(null)).toBe(REFLECTION_STORAGE_KEY);
    expect(reflectionStorageKey('uid-a')).toBe(`${REFLECTION_STORAGE_KEY}:uid-a`);
    expect(recentStorageKey('uid-a')).toBe(`${RECENT_STORAGE_KEY}:uid-a`);
    expect(reflectionStorageKey('uid-a')).not.toBe(reflectionStorageKey('uid-b'));

    const storage = makeStorage();
    saveReflection(entry({ id: 'g', trigger: 'guest-trigger' }), storage);
    saveReflection(entry({ id: 'a', trigger: 'a-trigger' }), storage, 'uid-a');
    saveReflection(entry({ id: 'b', trigger: 'b-trigger' }), storage, 'uid-b');
    expect(loadReflections(storage).map((e) => e.trigger)).toEqual(['guest-trigger']);
    expect(loadReflections(storage, 'uid-a').map((e) => e.trigger)).toEqual(['a-trigger']);
    expect(loadReflections(storage, 'uid-b').map((e) => e.trigger)).toEqual(['b-trigger']);

    recordPlayedScenario('exam-eve', storage, 'uid-a');
    expect(loadRecentScenarioIds(storage)).toEqual([]);
    expect(loadRecentScenarioIds(storage, 'uid-a')).toEqual(['exam-eve']);
    expect(loadRecentScenarioIds(storage, 'uid-b')).toEqual([]);
  });

  it('clearReflections deletes only that scope', () => {
    const storage = makeStorage();
    saveReflection(entry({ id: 'g' }), storage);
    saveReflection(entry({ id: 'a' }), storage, 'uid-a');
    expect(clearReflections(storage, 'uid-a')).toEqual([]);
    expect(loadReflections(storage, 'uid-a')).toEqual([]);
    expect(storage.store.has(reflectionStorageKey('uid-a'))).toBe(false);
    // Guest log untouched by the account-scoped delete.
    expect(loadReflections(storage)).toHaveLength(1);
    clearReflections(storage);
    expect(loadReflections(storage)).toEqual([]);
  });

  it('saves and loads reflections local-first, ignoring corrupt data', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    saveReflection(entry({}), storage);
    expect(loadReflections(storage)).toHaveLength(1);
    store.set('psw_drama_triangle_reflections_v1', '{broken');
    expect(loadReflections(storage)).toEqual([]);
  });
});
