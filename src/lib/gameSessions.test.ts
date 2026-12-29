import { describe, expect, it } from 'vitest';
import {
  GUEST_GAME_SESSIONS_KEY,
  appendGuestGameSession,
  clearGuestGameSessions,
  gameIdFromTechniqueId,
  gameTechniqueId,
  loadGuestGameSessions,
  parseGameSessions,
  reachedGameThreshold,
} from './gameSessions';

function fakeStorage() {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

describe('gameSessions (#345)', () => {
  it('threshold fires exactly at each multiple, never per tap', () => {
    expect(reachedGameThreshold(15, 16)).toBe(false);
    expect(reachedGameThreshold(16, 16)).toBe(true);
    expect(reachedGameThreshold(17, 16)).toBe(false);
    expect(reachedGameThreshold(32, 16)).toBe(true);
    expect(reachedGameThreshold(0, 4)).toBe(false);
    expect(reachedGameThreshold(4, 4)).toBe(true);
  });

  it('technique id round-trips and rejects unknown games', () => {
    expect(gameTechniqueId('worry')).toBe('game-worry');
    expect(gameIdFromTechniqueId('game-drama')).toBe('drama');
    expect(gameIdFromTechniqueId('game-nope')).toBeNull();
    expect(gameIdFromTechniqueId('box-breathing')).toBeNull();
  });

  it('parse strips text fields and skips corrupt rows', () => {
    const rows = parseGameSessions([
      {
        gameId: 'worry',
        practicedOn: '2026-12-29',
        createdAt: 1000,
        count: 1,
        text: 'my private worry',
        reflection: 'private reflection',
      },
      { gameId: 'unknown', practicedOn: '2026-12-29', createdAt: 1 },
      'junk',
      null,
      { gameId: 'grid', practicedOn: 'not-a-date', createdAt: 'x' },
    ]);
    expect(rows).toEqual([
      { gameId: 'worry', practicedOn: '2026-12-29', createdAt: 1000, count: 1 },
    ]);
    expect(JSON.stringify(rows)).not.toContain('private');
    expect(parseGameSessions('corrupt')).toEqual([]);
  });

  it('guest sessions persist, reload, and clear', () => {
    const storage = fakeStorage();
    appendGuestGameSession(
      { gameId: 'ripples', practicedOn: '2026-12-29', createdAt: 10, count: 10 },
      storage,
    );
    appendGuestGameSession(
      { gameId: 'breath', practicedOn: '2026-12-29', createdAt: 20, count: 4 },
      storage,
    );
    expect(loadGuestGameSessions(storage)).toHaveLength(2);
    expect(storage.map.has(GUEST_GAME_SESSIONS_KEY)).toBe(true);
    clearGuestGameSessions(storage);
    expect(loadGuestGameSessions(storage)).toEqual([]);
  });

  it('corrupt or blocked storage never throws', () => {
    const corrupt = fakeStorage();
    corrupt.map.set(GUEST_GAME_SESSIONS_KEY, '{broken json');
    expect(loadGuestGameSessions(corrupt)).toEqual([]);
    const blocked = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota');
      },
      removeItem: () => undefined,
    };
    expect(
      appendGuestGameSession(
        { gameId: 'dot', practicedOn: '2026-12-29', createdAt: 1, count: 8 },
        blocked,
      ),
    ).toHaveLength(1);
  });
});
