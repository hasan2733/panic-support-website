import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_CALM_SETUP,
  movePlanStep,
  readCalmSetup,
  sanitizeCalmSetup,
  sanitizePlan,
  saveCalmSetup,
  togglePlanStep,
} from './calmSetup';

beforeEach(() => localStorage.clear());

describe('sanitizePlan', () => {
  it('keeps known steps once, in order, capped at five', () => {
    expect(
      sanitizePlan(['card', 'nope', 'card', 'orient', 'grounding', 'breathing', 'contact', 'non-breathing']),
    ).toEqual(['card', 'orient', 'grounding', 'breathing', 'contact']);
  });
  it('rejects non-arrays', () => {
    expect(sanitizePlan('card')).toEqual([]);
    expect(sanitizePlan(null)).toEqual([]);
  });
});

describe('sanitizeCalmSetup', () => {
  it('falls back to defaults for malformed data', () => {
    expect(sanitizeCalmSetup(null)).toEqual(DEFAULT_CALM_SETUP);
    expect(sanitizeCalmSetup('x')).toEqual(DEFAULT_CALM_SETUP);
  });
  it('only true booleans count and the card message is capped', () => {
    const setup = sanitizeCalmSetup({
      plan: ['orient'],
      cardMessage: 'a'.repeat(600),
      preferNonBreathing: 'yes',
      sensory: { largeText: true, noSound: 1 },
      discreet: true,
    });
    expect(setup.preferNonBreathing).toBe(false);
    expect(setup.sensory.largeText).toBe(true);
    expect(setup.sensory.noSound).toBe(false);
    expect(setup.discreet).toBe(true);
    expect(setup.cardMessage).toHaveLength(500);
  });
});

describe('storage', () => {
  it('round-trips and scopes per account', () => {
    const setup = { ...structuredClone(DEFAULT_CALM_SETUP), discreet: true };
    saveCalmSetup(setup, 'uid-1');
    expect(readCalmSetup('uid-1').discreet).toBe(true);
    expect(readCalmSetup('uid-2').discreet).toBe(false);
    expect(readCalmSetup(null).discreet).toBe(false);
  });
  it('survives corrupted storage', () => {
    localStorage.setItem('psw_calm_setup', '{broken');
    expect(readCalmSetup(null)).toEqual(DEFAULT_CALM_SETUP);
  });
});

describe('plan editing', () => {
  it('toggles steps and stops at five', () => {
    let plan = togglePlanStep([], 'orient');
    plan = togglePlanStep(plan, 'card');
    expect(plan).toEqual(['orient', 'card']);
    expect(togglePlanStep(plan, 'orient')).toEqual(['card']);
    const full = ['orient', 'grounding', 'breathing', 'card', 'contact'] as const;
    expect(togglePlanStep(full, 'non-breathing')).toEqual([...full]);
  });
  it('moves steps within bounds only', () => {
    expect(movePlanStep(['orient', 'card'], 'card', -1)).toEqual(['card', 'orient']);
    expect(movePlanStep(['orient', 'card'], 'orient', -1)).toEqual(['orient', 'card']);
  });
});
