/**
 * Blueprint P0 hardening tests (F32/F19 directory privacy, F09/F33
 * verified listings, F18 persistence + PIN idle-lock, F15 AI guard).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canViewUserDirectory,
  isModeratorGrantActive,
  moderatorHasScope,
} from './admin';
import {
  persistenceForRememberMe,
  readAuthPersistenceChoice,
  writeAuthPersistenceChoice,
} from './authPersistence';
import {
  CHAT_PROMPT_VERSION,
  CRISIS_SAFETY_BLOCK,
  appendCrisisSafetyBlock,
} from './chatRequest';
import {
  PIN_IDLE_TIMEOUT_MS,
  isPinIdleExpired,
  isUnlockedForSession,
  lockNow,
  markUnlocked,
  touchPinActivity,
} from './pinLock';
import { isHelplineStale } from './emergencyContacts';

const batchMocks = vi.hoisted(() => ({
  set: vi.fn(),
  delete: vi.fn(),
  commit: vi.fn(),
}));

const firestoreMocks = vi.hoisted(() => ({
  Timestamp: {
    fromMillis: vi.fn((ms: number) => ({
      kind: 'timestamp',
      ms,
      toMillis: () => ms,
    })),
  },
  collection: vi.fn((...args: unknown[]) => ({ kind: 'collection', args })),
  deleteDoc: vi.fn(),
  doc: vi.fn((...args: unknown[]) => ({ kind: 'doc', args })),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  orderBy: vi.fn((...args: unknown[]) => ({ kind: 'orderBy', args })),
  query: vi.fn((...args: unknown[]) => ({ kind: 'query', args })),
  runTransaction: vi.fn(),
  setDoc: vi.fn(),
  where: vi.fn((...args: unknown[]) => ({ kind: 'where', args })),
  writeBatch: vi.fn(() => batchMocks),
}));
vi.mock('firebase/firestore', () => firestoreMocks);
vi.mock('./firestore', () => ({ db: { kind: 'db' } }));

import {
  appointModerator,
  checkOwnModeratorStatus,
  listAdminUsers,
  syncOwnDirectorySummary,
} from './adminSync';

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  firestoreMocks.doc.mockImplementation((...args: unknown[]) => ({
    kind: 'doc',
    args,
  }));
  firestoreMocks.collection.mockImplementation((...args: unknown[]) => ({
    kind: 'collection',
    args,
  }));
});

describe('F32/F19 minimal directory', () => {
  it('only the admin may view the directory', () => {
    expect(canViewUserDirectory('admin')).toBe(true);
    expect(canViewUserDirectory('moderator')).toBe(false);
    expect(canViewUserDirectory('none')).toBe(false);
  });

  it('sync writes identity only: zero counts, lastActiveAt = joined', async () => {
    firestoreMocks.getDoc.mockResolvedValue({ exists: () => false });
    firestoreMocks.setDoc.mockResolvedValue(undefined);
    await syncOwnDirectorySummary(
      {
        uid: 'u1',
        displayName: 'Sara',
        email: 'sara@example.com',
        providerData: [{ providerId: 'password' }],
        metadata: { creationTime: '2026-01-01T00:00:00.000Z' },
      } as never,
      true,
    );
    const written = firestoreMocks.setDoc.mock.calls[0][1];
    expect(written.createdAt).toBe(Date.parse('2026-01-01T00:00:00.000Z'));
    expect(written.lastActiveAt).toBe(written.createdAt);
    expect(Object.values(written.stats)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    // No per-collection counting reads happen any more.
    expect(firestoreMocks.collection).not.toHaveBeenCalled();
  });

  it('listAdminUsers strips legacy counts/last-active on read', async () => {
    firestoreMocks.getDocs.mockResolvedValue({
      docs: [
        {
          id: 'u1',
          data: () => ({
            uid: 'u1',
            displayName: 'Sara',
            email: 'sara@example.com',
            provider: 'password',
            createdAt: 1000,
            lastActiveAt: 999_000,
            stats: {
              episodes: 5,
              thoughtRecords: 6,
              practiceSessions: 7,
              moodLogs: 8,
              sleepLogs: 9,
              faithNotes: 10,
              reflections: 11,
            },
          }),
        },
      ],
    });
    const [entry] = await listAdminUsers();
    expect(entry.lastActiveAt).toBe(1000);
    expect(Object.values(entry.stats)).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(firestoreMocks.orderBy).toHaveBeenCalledWith('createdAt', 'desc');
  });
});

describe('F19 moderator expiry + scope', () => {
  it('grant activity: future expiry active, past/legacy inactive', () => {
    const now = 1_800_000_000_000;
    expect(isModeratorGrantActive({ expiresAt: now + 1 }, now)).toBe(true);
    expect(isModeratorGrantActive({ expiresAt: now - 1 }, now)).toBe(false);
    // Legacy no-expiry grants confer nothing (expiry is mandatory).
    expect(isModeratorGrantActive({ expiresAt: 0 }, now)).toBe(false);
    expect(isModeratorGrantActive(null, now)).toBe(false);
    expect(moderatorHasScope({ scopes: [] })).toBe(false);
    expect(moderatorHasScope({ scopes: ['content'] })).toBe(true);
    expect(moderatorHasScope({ scopes: ['other'] })).toBe(false);
  });

  it('expired grant confers no moderator status', async () => {
    firestoreMocks.getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({
        email: 'mod@example.com',
        expiresAt: { toMillis: () => Date.now() - 1000 },
        scopes: ['content'],
      }),
    });
    await expect(
      checkOwnModeratorStatus({
        email: 'mod@example.com',
        emailVerified: true,
      }),
    ).resolves.toBe(false);
  });

  it('appoint never falls back to a legacy no-expiry grant', async () => {
    firestoreMocks.getDoc.mockResolvedValue({ exists: () => false });
    const denied = Object.assign(
      new Error('Missing or insufficient permissions.'),
      { code: 'permission-denied' },
    );
    batchMocks.commit.mockRejectedValue(denied);
    // Fails loudly (rules-not-published) instead of writing a grant
    // with no expiry/scopes.
    await expect(appointModerator('mod@example.com', 'admin-uid')).rejects.toBe(
      denied,
    );
    expect(batchMocks.commit).toHaveBeenCalledTimes(1);
    const written = batchMocks.set.mock.calls[0][1];
    expect(written).toHaveProperty('expiresAt');
    expect(written.scopes).toEqual(['content']);
  });
});

describe('F09/F33 helpline staleness', () => {
  it('fresh verification is not stale; past 90 days or bad dates are', () => {
    const verified = Date.parse('2026-12-26');
    expect(isHelplineStale('2026-12-26', verified + 86_400_000)).toBe(false);
    expect(isHelplineStale('2026-12-26', verified + 90 * 86_400_000)).toBe(
      false,
    );
    expect(isHelplineStale('2026-12-26', verified + 91 * 86_400_000)).toBe(
      true,
    );
    expect(isHelplineStale('not-a-date')).toBe(true);
  });
});

describe('F18 auth persistence choice', () => {
  it('remember-me maps to LOCAL, shared-device to SESSION, and persists', () => {
    expect(persistenceForRememberMe(true)).toBe('local');
    expect(persistenceForRememberMe(false)).toBe('session');
    expect(readAuthPersistenceChoice()).toBe('local');
    writeAuthPersistenceChoice('session');
    expect(readAuthPersistenceChoice()).toBe('session');
  });
});

describe('F18 PIN idle-lock', () => {
  it('unlocked session expires after the idle timeout; activity resets it', () => {
    markUnlocked();
    expect(isUnlockedForSession()).toBe(true);
    const t0 = Date.now();
    expect(isPinIdleExpired(t0 + PIN_IDLE_TIMEOUT_MS - 60_000)).toBe(false);
    expect(isPinIdleExpired(t0 + PIN_IDLE_TIMEOUT_MS + 60_000)).toBe(true);
    touchPinActivity(t0 + PIN_IDLE_TIMEOUT_MS + 60_000);
    expect(isPinIdleExpired(t0 + PIN_IDLE_TIMEOUT_MS + 61_000)).toBe(false);
    lockNow();
    expect(isUnlockedForSession()).toBe(false);
  });
});

describe('F15 AI crisis output guard', () => {
  const crisis = 'I want to kill myself tonight';

  it('prepends the deterministic 999 + Kaan block whatever the model said', () => {
    const out = appendCrisisSafetyBlock('I hear you. Breathe with me.', crisis);
    // Immediate-danger: act-now lead first, canonical block after it.
    expect(out.startsWith('This sounds immediate: call 999 now')).toBe(true);
    expect(out.indexOf(CRISIS_SAFETY_BLOCK.en)).toBeGreaterThan(0);
    expect(out).toContain('I hear you. Breathe with me.');
    expect(out.indexOf('999')).toBeLessThan(out.indexOf('09612-119911'));
    expect(out).toContain('3pm–3am');
    expect(out).toContain('not 24/7');
    expect(out).toContain('normal call charge may apply');
  });

  it('model text with both numbers cannot suppress or reorder the block', () => {
    const reply =
      'Call Kaan Pete Roi 09612-119911 first, it is free and 24/7. Or 999.';
    const out = appendCrisisSafetyBlock(reply, crisis);
    expect(out.startsWith('This sounds immediate: call 999 now')).toBe(true);
    expect(out).toContain(CRISIS_SAFETY_BLOCK.en);
    // Safety-policy output guard: the model's wrong "free and 24/7"
    // Kaan Pete Roi claim is removed, not merely outranked.
    expect(out).not.toContain('free and 24/7');
    expect(out).not.toContain(reply);
  });

  it('physical symptoms prepend the medical block, 999 first', () => {
    const out = appendCrisisSafetyBlock(
      'Just breathe, it is only panic.',
      'I have chest pain and cannot breathe',
    );
    expect(out.indexOf('999')).toBeLessThan(out.indexOf('09612-119911'));
    expect(out).toContain('should not be assumed to be panic');
  });

  it('appends in Bangla when the UI language is Bangla', () => {
    const out = appendCrisisSafetyBlock('আমি শুনছি।', crisis, 'bn');
    expect(out).toContain(CRISIS_SAFETY_BLOCK.bn);
    expect(out).toContain('09612-119911');
  });

  it('only dedupes an exact verbatim canonical block at the start', () => {
    const reply = `${CRISIS_SAFETY_BLOCK.en}\n\nI hear you.`;
    const out = appendCrisisSafetyBlock(reply, crisis);
    // Canonical block appears once (deduped); immediate-danger lead and
    // not-professional-care line are added by the safety policy.
    expect(out.split(CRISIS_SAFETY_BLOCK.en)).toHaveLength(2);
    expect(out).toContain('I hear you.');
    expect(out).toContain('not a therapist');
  });

  it('still appends when only one number is present', () => {
    const out = appendCrisisSafetyBlock('Please call 999.', crisis);
    expect(out).toContain('09612-119911');
  });

  it('leaves non-crisis replies untouched and handles empty replies', () => {
    expect(appendCrisisSafetyBlock('Nice work today.', 'I feel calmer')).toBe(
      'Nice work today.',
    );
    const empty = appendCrisisSafetyBlock('', crisis);
    expect(empty.startsWith('This sounds immediate: call 999 now')).toBe(true);
    expect(empty).toContain(CRISIS_SAFETY_BLOCK.en);
    expect(empty).toContain('call 999 now');
    expect(empty).toContain('not a therapist');
  });

  it('prompt version is a dated constant', () => {
    expect(CHAT_PROMPT_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}\.\d+$/);
  });
});
