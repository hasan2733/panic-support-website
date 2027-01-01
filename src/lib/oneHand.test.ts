import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ONE_HAND_STORAGE_KEY, readOneHandSide } from './oneHand';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('readOneHandSide (#822)', () => {
  it('reads a stored left side', () => {
    localStorage.setItem(ONE_HAND_STORAGE_KEY, 'left');
    expect(readOneHandSide()).toBe('left');
  });

  it('keeps the stored right side', () => {
    localStorage.setItem(ONE_HAND_STORAGE_KEY, 'right');
    expect(readOneHandSide()).toBe('right');
  });

  it('falls back to right for missing or corrupt values', () => {
    expect(readOneHandSide()).toBe('right');
    localStorage.setItem(ONE_HAND_STORAGE_KEY, 'middle');
    expect(readOneHandSide()).toBe('right');
  });

  it('uses the stable storage key', () => {
    const getItem = vi.spyOn(Storage.prototype, 'getItem');
    readOneHandSide();
    expect(getItem).toHaveBeenCalledWith(ONE_HAND_STORAGE_KEY);
  });

  it('falls back to right when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage denied');
    });
    expect(readOneHandSide()).toBe('right');
  });
});
