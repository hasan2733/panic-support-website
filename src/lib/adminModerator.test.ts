/**
 * Moderator-system unit tests: pure role/email helpers from ./admin and
 * the moderators/{email} Firestore helpers from ./adminSync (Firestore
 * SDK mocked — rules enforcement itself is covered by
 * tests/firestore-rules.ts under the emulator).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canDeleteUserSummary,
  canEditSiteContent,
  canGrantDoctorBadge,
  canManageCommunitySettings,
  canManageModerators,
  canModerateCommunity,
  canReviewAppeals,
  canSanctionCommunityUser,
  isRulesPermissionError,
  isValidModeratorEmail,
  normalizeEmail,
} from './admin';

const batchMocks = vi.hoisted(() => ({
  set: vi.fn(),
  delete: vi.fn(),
  commit: vi.fn(),
}));

const firestoreMocks = vi.hoisted(() => ({
  collection: vi.fn((...args: unknown[]) => ({ kind: 'collection', args })),
  deleteDoc: vi.fn(),
  doc: vi.fn((...args: unknown[]) => ({ kind: 'doc', args })),
  Timestamp: {
    fromMillis: vi.fn((ms: number) => ({ kind: 'timestamp', ms, toMillis: () => ms })),
  },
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
  listModerators,
  removeModerator,
  resolveAdminRole,
} from './adminSync';

beforeEach(() => {
  vi.clearAllMocks();
  firestoreMocks.doc.mockImplementation((...args: unknown[]) => ({
    kind: 'doc',
    args,
  }));
  firestoreMocks.collection.mockImplementation((...args: unknown[]) => ({
    kind: 'collection',
    args,
  }));
});

describe('normalizeEmail / isValidModeratorEmail', () => {
  it('trims and lowercases', () => {
    expect(normalizeEmail('  Mod@Example.COM ')).toBe('mod@example.com');
    expect(normalizeEmail('')).toBe('');
  });

  it('accepts sane addresses (case/whitespace-insensitive)', () => {
    expect(isValidModeratorEmail('mod@example.com')).toBe(true);
    expect(isValidModeratorEmail('  First.Last+tag@sub.example.co.uk ')).toBe(
      true,
    );
    expect(isValidModeratorEmail('a@b.io')).toBe(true);
  });

  it('rejects malformed addresses', () => {
    for (const bad of [
      '',
      '   ',
      'no-at-sign',
      'two@@example.com',
      '@example.com',
      'mod@',
      'mod@example',
      'mod@example.c',
      'mod @example.com',
      'mod@exam ple.com',
      '.mod@example.com',
      'mod.@example.com',
      'mo..d@example.com',
      'mod@example..com',
      'mod@-example.com',
      'mod@example-.com',
      `${'a'.repeat(65)}@example.com`,
      `mod@${'a'.repeat(250)}.com`,
      'mod/example@example.com',
    ]) {
      expect(isValidModeratorEmail(bad), bad).toBe(false);
    }
  });
});

describe('role capabilities', () => {
  it('only admin manages moderators and deletes user summaries', () => {
    expect(canManageModerators('admin')).toBe(true);
    expect(canManageModerators('moderator')).toBe(false);
    expect(canManageModerators('none')).toBe(false);
    expect(canDeleteUserSummary('admin')).toBe(true);
    expect(canDeleteUserSummary('moderator')).toBe(false);
    expect(canDeleteUserSummary('none')).toBe(false);
  });

  it('community queue for admin+moderator; settings/badge/ban/appeal admin-only', () => {
    expect(canModerateCommunity('admin')).toBe(true);
    expect(canModerateCommunity('moderator')).toBe(true);
    expect(canModerateCommunity('none')).toBe(false);
    for (const fn of [
      canManageCommunitySettings,
      canGrantDoctorBadge,
      canSanctionCommunityUser,
      canReviewAppeals,
    ]) {
      expect(fn('admin')).toBe(true);
      expect(fn('moderator')).toBe(false);
      expect(fn('none')).toBe(false);
    }
  });

  it('admin and moderator edit site content', () => {
    expect(canEditSiteContent('admin')).toBe(true);
    expect(canEditSiteContent('moderator')).toBe(true);
    expect(canEditSiteContent('none')).toBe(false);
  });
});

describe('isRulesPermissionError', () => {
  it('matches Firestore permission-denied codes and messages', () => {
    expect(isRulesPermissionError({ code: 'permission-denied' })).toBe(true);
    expect(
      isRulesPermissionError({ code: 'firestore/permission-denied' }),
    ).toBe(true);
    expect(
      isRulesPermissionError(new Error('Missing or insufficient permissions.')),
    ).toBe(true);
    expect(isRulesPermissionError(new Error('PERMISSION_DENIED: nope'))).toBe(
      true,
    );
  });

  it('rejects other errors and non-errors', () => {
    expect(isRulesPermissionError({ code: 'unavailable' })).toBe(false);
    expect(isRulesPermissionError(new Error('network offline'))).toBe(false);
    expect(isRulesPermissionError(null)).toBe(false);
    expect(isRulesPermissionError(undefined)).toBe(false);
    expect(isRulesPermissionError('permission-denied')).toBe(false);
  });
});

describe('listModerators', () => {
  it('maps docs with defaults and sorts appointedAt descending', async () => {
    firestoreMocks.getDocs.mockResolvedValue({
      docs: [
        {
          id: 'old@example.com',
          data: () => ({
            email: 'old@example.com',
            uid: 'u1',
            displayName: 'Old',
            appointedBy: 'admin-uid',
            appointedAt: 100,
          }),
        },
        { id: 'new@example.com', data: () => ({ appointedAt: 300 }) },
        {
          id: 'mid@example.com',
          data: () => ({ email: 'mid@example.com', appointedAt: 200 }),
        },
      ],
    });
    const mods = await listModerators();
    expect(mods.map((m) => m.email)).toEqual([
      'new@example.com',
      'mid@example.com',
      'old@example.com',
    ]);
    expect(mods[0]).toEqual({
      email: 'new@example.com',
      uid: '',
      displayName: '',
      appointedBy: '',
      appointedAt: 300,
      expiresAt: 0,
      scopes: [],
    });
  });
});

describe('appointModerator', () => {
  it('writes moderators/{normalizedEmail} and returns the entry', async () => {
    firestoreMocks.getDoc.mockResolvedValue({ exists: () => false });
    batchMocks.commit.mockResolvedValue(undefined);
    const entry = await appointModerator('  Mod@Example.com ', 'admin-uid', {
      uid: ' mod-uid ',
      displayName: '  Mod Name ',
    });
    expect(entry.email).toBe('mod@example.com');
    expect(entry.uid).toBe('mod-uid');
    expect(entry.displayName).toBe('Mod Name');
    expect(entry.appointedBy).toBe('admin-uid');
    expect(entry.appointedAt).toBeGreaterThan(0);
    // New grants always expire (default 90 days) and are content-scoped.
    expect(entry.expiresAt).toBe(entry.appointedAt + 90 * 86_400_000);
    expect(entry.scopes).toEqual(['content']);
    expect(firestoreMocks.doc).toHaveBeenCalledWith(
      { kind: 'db' },
      'moderators',
      'mod@example.com',
    );
    expect(batchMocks.set).toHaveBeenCalledWith(
      { kind: 'doc', args: [{ kind: 'db' }, 'moderators', 'mod@example.com'] },
      expect.objectContaining({
        email: 'mod@example.com',
        scopes: ['content'],
        expiresAt: expect.objectContaining({ kind: 'timestamp' }),
      }),
    );
    // Also writes exactly one immutable audit entry atomically
    expect(batchMocks.set).toHaveBeenCalledWith(
      expect.objectContaining({ args: [{ kind: 'db' }, 'adminAuditLog', expect.any(String)] }),
      expect.objectContaining({
        action: 'moderator.appoint',
        actorRole: 'admin',
        actorUid: 'admin-uid',
      }),
    );
    expect(batchMocks.commit).toHaveBeenCalledTimes(1);
  });

  it('defaults uid/displayName to empty strings', async () => {
    firestoreMocks.getDoc.mockResolvedValue({ exists: () => false });
    batchMocks.commit.mockResolvedValue(undefined);
    const entry = await appointModerator('mod@example.com', 'admin-uid');
    expect(entry.uid).toBe('');
    expect(entry.displayName).toBe('');
  });

  it('rejects invalid email, owner email and duplicates', async () => {
    await expect(appointModerator('not-an-email', 'admin-uid')).rejects.toThrow(
      'invalid-email',
    );
    await expect(
      appointModerator(' Hasan.TNG33@gmail.com ', 'admin-uid'),
    ).rejects.toThrow('owner-cannot-be-moderator');
    firestoreMocks.getDoc.mockResolvedValue({ exists: () => true });
    await expect(
      appointModerator('mod@example.com', 'admin-uid'),
    ).rejects.toThrow('already-moderator');
    expect(firestoreMocks.setDoc).not.toHaveBeenCalled();
  });
});

describe('removeModerator', () => {
  it('deletes the normalized doc and rejects invalid email', async () => {
    firestoreMocks.deleteDoc.mockResolvedValue(undefined);
    await removeModerator(' Mod@Example.COM ');
    expect(firestoreMocks.doc).toHaveBeenCalledWith(
      { kind: 'db' },
      'moderators',
      'mod@example.com',
    );
    expect(firestoreMocks.deleteDoc).toHaveBeenCalledTimes(1);
    await expect(removeModerator('nope')).rejects.toThrow('invalid-email');
  });
});

describe('checkOwnModeratorStatus', () => {
  it('is false without a verified email, with no network call', async () => {
    await expect(checkOwnModeratorStatus(null)).resolves.toBe(false);
    await expect(
      checkOwnModeratorStatus({
        email: 'mod@example.com',
        emailVerified: false,
      }),
    ).resolves.toBe(false);
    await expect(
      checkOwnModeratorStatus({ email: null, emailVerified: true }),
    ).resolves.toBe(false);
    expect(firestoreMocks.getDoc).not.toHaveBeenCalled();
  });

  it('reads own normalized doc and reports existence', async () => {
    firestoreMocks.getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({
        expiresAt: { toMillis: () => Date.now() + 86_400_000 },
        scopes: ['content'],
      }),
    });
    await expect(
      checkOwnModeratorStatus({
        email: ' Mod@Example.com ',
        emailVerified: true,
      }),
    ).resolves.toBe(true);
    expect(firestoreMocks.doc).toHaveBeenCalledWith(
      { kind: 'db' },
      'moderators',
      'mod@example.com',
    );
    firestoreMocks.getDoc.mockResolvedValue({ exists: () => false });
    await expect(
      checkOwnModeratorStatus({
        email: 'mod@example.com',
        emailVerified: true,
      }),
    ).resolves.toBe(false);
  });

  it('rethrows permission-denied but swallows other errors as false', async () => {
    const denied = Object.assign(
      new Error('Missing or insufficient permissions.'),
      { code: 'permission-denied' },
    );
    firestoreMocks.getDoc.mockRejectedValue(denied);
    await expect(
      checkOwnModeratorStatus({
        email: 'mod@example.com',
        emailVerified: true,
      }),
    ).rejects.toBe(denied);

    firestoreMocks.getDoc.mockRejectedValue(new Error('offline'));
    await expect(
      checkOwnModeratorStatus({
        email: 'mod@example.com',
        emailVerified: true,
      }),
    ).resolves.toBe(false);
  });
});

describe('resolveAdminRole', () => {
  it('owner admin resolves locally with no network call', async () => {
    await expect(
      resolveAdminRole({
        email: 'hasan.tng33@gmail.com',
        emailVerified: true,
        providerData: [],
      }),
    ).resolves.toBe('admin');
    await expect(
      resolveAdminRole({
        email: null,
        emailVerified: false,
        providerData: [{ providerId: 'github.com', uid: '155909255' }] as never,
      }),
    ).resolves.toBe('admin');
    expect(firestoreMocks.getDoc).not.toHaveBeenCalled();
  });

  it('verified moderator / non-moderator / signed-out', async () => {
    firestoreMocks.getDoc.mockResolvedValue({
      exists: () => true,
      data: () => ({
        expiresAt: { toMillis: () => Date.now() + 86_400_000 },
        scopes: ['content'],
      }),
    });
    await expect(
      resolveAdminRole({
        email: 'mod@example.com',
        emailVerified: true,
        providerData: [],
      }),
    ).resolves.toBe('moderator');
    firestoreMocks.getDoc.mockResolvedValue({ exists: () => false });
    await expect(
      resolveAdminRole({
        email: 'user@example.com',
        emailVerified: true,
        providerData: [],
      }),
    ).resolves.toBe('none');
    await expect(resolveAdminRole(null)).resolves.toBe('none');
  });

  it('propagates permission-denied so unpublished rules are visible', async () => {
    const denied = Object.assign(new Error('denied'), {
      code: 'permission-denied',
    });
    firestoreMocks.getDoc.mockRejectedValue(denied);
    await expect(
      resolveAdminRole({
        email: 'mod@example.com',
        emailVerified: true,
        providerData: [],
      }),
    ).rejects.toBe(denied);
  });
});
