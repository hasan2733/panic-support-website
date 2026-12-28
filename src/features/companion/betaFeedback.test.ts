import { describe, expect, it } from 'vitest';
import { mayShowBetaInvite } from './betaFeedback';

const base = {
  sessions: 3,
  firstOpenAt: 0,
  invitesShown: 0,
  lastInviteAt: null,
  neverAsk: false,
};
const ctx = {
  now: 48 * 3600_000,
  crisisThisSession: false,
  crisisWithin24h: false,
  guideActive: false,
  speaking: false,
  listening: false,
  keyboardOpen: false,
};
describe('beta feedback invite timing', () => {
  it('allows calm eligible session', () => {
    expect(mayShowBetaInvite(base, ctx)).toBe(true);
  });
  it('never after crisis, guide, speaking, or never-ask', () => {
    expect(mayShowBetaInvite(base, { ...ctx, crisisThisSession: true })).toBe(false);
    expect(mayShowBetaInvite(base, { ...ctx, crisisWithin24h: true })).toBe(false);
    expect(mayShowBetaInvite(base, { ...ctx, guideActive: true })).toBe(false);
    expect(mayShowBetaInvite({ ...base, neverAsk: true }, ctx)).toBe(false);
  });
  it('caps frequency and requires 2 sessions + 24h', () => {
    expect(mayShowBetaInvite({ ...base, sessions: 1 }, ctx)).toBe(false);
    expect(mayShowBetaInvite(base, { ...ctx, now: 3600_000 })).toBe(false);
    expect(mayShowBetaInvite({ ...base, invitesShown: 3 }, ctx)).toBe(false);
    expect(
      mayShowBetaInvite({ ...base, lastInviteAt: ctx.now - 3600_000 }, ctx),
    ).toBe(false);
  });
});
