import { describe, expect, it } from 'vitest';
import type {
  CommunityComment,
  CommunityPost,
  ModerationReport,
} from '../features/community/communityTypes';
import {
  CRISIS_RESPONSE_TEMPLATE,
  DEFAULT_COMMUNITY_SETTINGS,
  buildQueueItems,
  computeCommunityStats,
  createLocalDemoModerationAdapter,
  filterQueueItems,
  isSanctionActive,
  normalizeCommunitySettings,
  planAutoHide,
  restrictionKindForSanction,
  sanctionKindForRestriction,
  settingsFromLive,
  settingsToLive,
  type Actor,
} from './moderation';

const ADMIN: Actor = { uid: 'admin-uid', role: 'admin' };
const MOD: Actor = { uid: 'mod-uid', role: 'moderator' };

function post(partial: Partial<CommunityPost>): CommunityPost {
  return {
    id: 'p1',
    authorId: 'u1',
    authorHandle: 'Peer One',
    authorRole: 'member',
    topic: 'coping',
    title: 'A post',
    body: 'body',
    status: 'approved',
    locked: false,
    safetyFlags: [],
    votes: {},
    comments: [],
    createdAt: 1000,
    ...partial,
  };
}
function comment(partial: Partial<CommunityComment>): CommunityComment {
  return {
    id: 'c1',
    postId: 'p1',
    authorId: 'u2',
    authorHandle: 'Peer Two',
    authorRole: 'member',
    body: 'a comment',
    status: 'approved',
    safetyFlags: [],
    votes: {},
    createdAt: 2000,
    ...partial,
  };
}
function report(partial: Partial<ModerationReport>): ModerationReport {
  return {
    id: 'r1',
    targetType: 'post',
    targetId: 'p1',
    postId: 'p1',
    reporterId: 'u9',
    reason: 'spam',
    note: '',
    status: 'open',
    createdAt: 3000,
    ...partial,
  };
}

describe('queue building (posts AND comments)', () => {
  it('includes pending/reported comments, distinct reporters, crisis holds', () => {
    const items = buildQueueItems(
      [post({ id: 'p1', status: 'pending', safetyFlags: ['crisis'] })],
      [
        comment({ id: 'c1', status: 'pending' }),
        comment({ id: 'c2', status: 'approved', body: 'reported comment' }),
      ],
      [
        report({
          id: 'r1',
          targetType: 'comment',
          targetId: 'c2',
          reporterId: 'u9',
          reason: 'harassment',
        }),
        report({
          id: 'r2',
          targetType: 'comment',
          targetId: 'c2',
          reporterId: 'u9',
          reason: 'spam',
        }),
        report({
          id: 'r3',
          targetType: 'comment',
          targetId: 'c2',
          reporterId: 'u8',
          reason: 'spam',
        }),
        report({
          id: 'r4',
          targetType: 'comment',
          targetId: 'c2',
          reporterId: 'u7',
          status: 'resolved',
        }),
      ],
    );
    expect(items).toHaveLength(3);
    const crisis = items.find((i) => i.key === 'post:p1')!;
    expect(crisis.crisisHold).toBe(true);
    const reported = items.find((i) => i.key === 'comment:c2')!;
    expect(reported.distinctReporters).toBe(2); // duplicate + resolved excluded
    expect(reported.reportReasons).toEqual(['harassment', 'spam']);
    expect(reported.postTitle).toBe('A post');
    const needs = filterQueueItems(items, {
      filter: 'needs-review',
      search: '',
      sort: 'severity',
    });
    expect(needs.map((i) => i.key)).toEqual([
      'post:p1',
      'comment:c2',
      'comment:c1',
    ]);
  });

  it('search/filter/sort by age and severity', () => {
    const items = buildQueueItems(
      [
        post({ id: 'p1', createdAt: 5000, title: 'Sleep tips' }),
        post({ id: 'p2', createdAt: 1000, title: 'Breathing' }),
      ],
      [],
      [],
    );
    expect(
      filterQueueItems(items, {
        filter: 'all',
        search: 'sleep',
        sort: 'oldest',
      }).map((i) => i.targetId),
    ).toEqual(['p1']);
    expect(
      filterQueueItems(items, {
        filter: 'all',
        search: '',
        sort: 'oldest',
      }).map((i) => i.targetId),
    ).toEqual(['p2', 'p1']);
    expect(
      filterQueueItems(items, {
        filter: 'pending',
        search: '',
        sort: 'newest',
      }),
    ).toEqual([]);
  });

  it('stats and auto-hide plan use distinct reporters vs threshold 3', () => {
    const posts = [
      post({ id: 'p1' }),
      post({ id: 'p2', status: 'pending', safetyFlags: ['crisis'] }),
    ];
    const comments = [comment({ id: 'c1', status: 'hidden' })];
    const reports = ['u7', 'u8', 'u9'].map((reporterId, i) =>
      report({ id: `r${i}`, reporterId }),
    );
    const items = buildQueueItems(posts, comments, reports);
    const stats = computeCommunityStats(posts, comments, reports, items);
    expect(stats).toMatchObject({
      posts: 2,
      comments: 1,
      pending: 1,
      crisisHolds: 1,
      openReports: 3,
      hidden: 1,
    });
    expect(
      planAutoHide(items, DEFAULT_COMMUNITY_SETTINGS).map((i) => i.targetId),
    ).toEqual(['p1']);
    expect(
      planAutoHide(items, {
        ...DEFAULT_COMMUNITY_SETTINGS,
        autoHideThreshold: 4,
      }),
    ).toEqual([]);
  });
});

describe('settings safe defaults', () => {
  it('defaults: first-post pre-moderation, crisis hold, threshold 3', () => {
    expect(DEFAULT_COMMUNITY_SETTINGS).toMatchObject({
      preModeration: 'first-post',
      crisisHold: true,
      autoHideThreshold: 3,
      postingPaused: false,
    });
  });
  it('crisis hold cannot be switched off; threshold clamped', () => {
    const s = normalizeCommunitySettings({
      crisisHold: false,
      autoHideThreshold: 999,
    });
    expect(s.crisisHold).toBe(true);
    expect(s.autoHideThreshold).toBe(20);
    expect(
      normalizeCommunitySettings({ autoHideThreshold: 0 }).autoHideThreshold,
    ).toBe(1);
    expect(normalizeCommunitySettings(null)).toEqual(
      DEFAULT_COMMUNITY_SETTINGS,
    );
  });
});

describe('crisis template safety copy', () => {
  it('999 first, Kaan hours, no diagnosis/dose/personal number', () => {
    for (const text of [
      CRISIS_RESPONSE_TEMPLATE.en,
      CRISIS_RESPONSE_TEMPLATE.bn,
    ]) {
      expect(text.indexOf('999')).toBeLessThan(text.indexOf('09612-119911'));
      expect(text).toContain('09612-119911');
    }
    expect(CRISIS_RESPONSE_TEMPLATE.en).toContain('3pm and 3am');
    expect(CRISIS_RESPONSE_TEMPLATE.en).toMatch(
      /cannot diagnose or suggest medicine/,
    );
    expect(CRISIS_RESPONSE_TEMPLATE.bn).toContain('আপনি');
  });
});

describe('local demo adapter (labelled, log-appending)', () => {
  it('every queue action appends a log entry; comments included', async () => {
    const adapter = createLocalDemoModerationAdapter({
      posts: [post({ id: 'p1', status: 'pending' })],
      comments: [comment({ id: 'c1', status: 'pending' })],
      reports: [report({ id: 'r1', targetType: 'comment', targetId: 'c1' })],
    });
    expect(adapter.demoOnly).toContain('sanctions');
    let snap: ReturnType<typeof buildQueueItems> = [];
    adapter.subscribeQueue((s) => {
      snap = s.items;
    })();
    const commentItem = snap.find((i) => i.targetType === 'comment')!;
    await adapter.actOnItem(MOD, commentItem, 'approve', 'looks safe');
    await adapter.actOnItem(
      MOD,
      snap.find((i) => i.targetType === 'post')!,
      'lock',
      'cooling down',
    );
    await adapter.actOnItem(
      MOD,
      snap.find((i) => i.targetType === 'post')!,
      'pin',
      'resources',
    );
    await adapter.resolveReports(MOD, commentItem, 'reviewed');
    await adapter.addNote(MOD, commentItem, 'watch this thread');
    const logs = await adapter.listDemoLogs();
    expect(logs.map((l) => l.action)).toEqual(
      expect.arrayContaining([
        'approve',
        'lock',
        'pin',
        'resolve-reports',
        'mod-note',
      ]),
    );
    expect(
      logs.every(
        (l) => l.actorUid === 'mod-uid' && l.createdAt > 0 && l.reason,
      ),
    ).toBe(true);
  });

  it('reject/hide/restore transitions', async () => {
    const adapter = createLocalDemoModerationAdapter({
      posts: [post({ id: 'p1' })],
    });
    const snapNow = () => {
      let out!: Parameters<typeof adapter.actOnItem>[1];
      adapter.subscribeQueue((s) => {
        out = s.items[0];
      })();
      return out;
    };
    const get = async () => snapNow().status;
    const item = async () => snapNow();
    await adapter.actOnItem(MOD, await item(), 'hide', 'medical advice');
    expect(await get()).toBe('hidden');
    await adapter.actOnItem(MOD, await item(), 'restore', 'edited');
    expect(await get()).toBe('approved');
    await adapter.actOnItem(MOD, await item(), 'reject', 'spam');
    expect(await get()).toBe('removed');
  });

  it('admin-only: settings, badge, sanction, appeal; mod is refused', async () => {
    const adapter = createLocalDemoModerationAdapter({
      badgeRequests: [
        {
          id: 'br1',
          uid: 'doc1',
          displayName: 'Dr A',
          specialty: 'Psychiatry',
          registryLabel: 'BMDC',
          note: '',
          status: 'pending',
          decisionReason: '',
          createdAt: 1,
          decidedAt: 0,
          decidedBy: '',
        },
      ],
      appeals: [
        {
          id: 'ap1',
          uid: 'u5',
          handle: 'Peer Five',
          sanctionId: '',
          message: 'sorry',
          status: 'pending',
          decisionReason: '',
          createdAt: 1,
          decidedAt: 0,
          decidedBy: '',
        },
      ],
    });
    await expect(
      adapter.saveSettings(MOD, DEFAULT_COMMUNITY_SETTINGS),
    ).rejects.toThrow('not-admin');
    await expect(
      adapter.applySanction(MOD, {
        uid: 'u5',
        handle: '',
        kind: 'ban',
        reason: 'x',
        expiresAt: 0,
      }),
    ).rejects.toThrow('not-admin');
    await expect(
      adapter.decideBadgeRequest(MOD, 'br1', 'approved', 'ok'),
    ).rejects.toThrow('not-admin');
    await expect(
      adapter.decideAppeal(MOD, 'ap1', 'upheld', 'ok'),
    ).rejects.toThrow('not-admin');

    const saved = await adapter.saveSettings(ADMIN, {
      ...DEFAULT_COMMUNITY_SETTINGS,
      postingPaused: true,
      autoHideThreshold: 5,
    });
    expect(saved.postingPaused).toBe(true);
    await adapter.decideBadgeRequest(
      ADMIN,
      'br1',
      'rejected',
      'registry not verified',
    );
    expect((await adapter.listBadgeRequests())[0].status).toBe('rejected');

    const sanction = await adapter.applySanction(ADMIN, {
      uid: 'u5',
      handle: 'Peer Five',
      kind: 'timeout',
      reason: 'harassment',
      expiresAt: Date.now() + 86_400_000,
    });
    expect(isSanctionActive(sanction)).toBe(true);
    expect(isSanctionActive({ ...sanction, expiresAt: Date.now() - 1 })).toBe(
      false,
    );
    await adapter.liftSanction(ADMIN, sanction.id, 'appeal accepted');
    expect(isSanctionActive((await adapter.listSanctions())[0])).toBe(false);

    await adapter.decideAppeal(ADMIN, 'ap1', 'overturned', 'first offence');
    expect((await adapter.listAppeals())[0].status).toBe('overturned');
    const actions = (await adapter.listDemoLogs()).map((l) => l.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'settings.update',
        'badge-request.rejected',
        'sanction.timeout',
        'sanction.lift',
        'appeal.overturned',
      ]),
    );
  });

  it('appeal overturn lifts the linked sanction; uphold keeps it', async () => {
    const base = {
      id: 's1',
      uid: 'u5',
      handle: '',
      kind: 'ban' as const,
      reason: 'spam',
      createdAt: 1,
      expiresAt: 0,
      liftedAt: 0,
      liftedBy: '',
      createdBy: 'admin-uid',
    };
    const adapter = createLocalDemoModerationAdapter({
      sanctions: [base],
      appeals: [
        {
          id: 'ap1',
          uid: 'u5',
          handle: '',
          sanctionId: 's1',
          message: 'please',
          status: 'pending',
          decisionReason: '',
          createdAt: 1,
          decidedAt: 0,
          decidedBy: '',
        },
      ],
    });
    await adapter.decideAppeal(ADMIN, 'ap1', 'overturned', 'mistake');
    expect(isSanctionActive((await adapter.listSanctions())[0])).toBe(false);
  });
});

describe('integration wiring: crisis_hold, pinned, live mappings', () => {
  it('counts crisis_hold status in pending/crisis/needs-review', () => {
    const items = buildQueueItems(
      [
        post({ id: 'p1', status: 'crisis_hold', safetyFlags: ['crisis'] }),
        post({ id: 'p2', status: 'pending' }),
        post({ id: 'p3', status: 'approved', pinned: true }),
      ],
      [comment({ id: 'c1', status: 'crisis_hold', safetyFlags: ['crisis'] })],
      [],
    );
    const crisis = items.find((i) => i.key === 'post:p1')!;
    expect(crisis.crisisHold).toBe(true);
    expect(items.find((i) => i.key === 'post:p3')!.pinned).toBe(true);
    expect(
      filterQueueItems(items, {
        filter: 'pending',
        search: '',
        sort: 'oldest',
      }).map((i) => i.key),
    ).toEqual(['post:p1', 'post:p2', 'comment:c1']);
    expect(
      filterQueueItems(items, {
        filter: 'crisis',
        search: '',
        sort: 'oldest',
      }).map((i) => i.key),
    ).toEqual(['post:p1', 'comment:c1']);
    expect(
      filterQueueItems(items, {
        filter: 'needs-review',
        search: '',
        sort: 'oldest',
      }).map((i) => i.key),
    ).toEqual(['post:p1', 'post:p2', 'comment:c1']);
    const stats = computeCommunityStats([], [], [], items);
    expect(stats.pending).toBe(3);
    expect(stats.crisisHolds).toBe(2);
  });

  it('maps live settings honestly (pre-moderation on = all, coverage off)', () => {
    expect(
      settingsFromLive({
        postingPaused: true,
        preModeration: true,
        autoHideThreshold: 5,
      }),
    ).toMatchObject({
      postingPaused: true,
      preModeration: 'all',
      pauseWithoutCoverage: false,
      crisisHold: true,
      autoHideThreshold: 5,
    });
    expect(
      settingsFromLive({
        postingPaused: false,
        preModeration: false,
        autoHideThreshold: 3,
      }).preModeration,
    ).toBe('off');
    expect(
      settingsToLive({
        ...DEFAULT_COMMUNITY_SETTINGS,
        preModeration: 'off',
      }).preModeration,
    ).toBe(false);
    expect(
      settingsToLive({
        ...DEFAULT_COMMUNITY_SETTINGS,
        preModeration: 'first-post',
      }).preModeration,
    ).toBe(true);
    expect(
      settingsToLive({
        ...DEFAULT_COMMUNITY_SETTINGS,
        preModeration: 'all',
      }).preModeration,
    ).toBe(true);
  });

  it('maps sanction kinds to live restriction kinds and back', () => {
    expect(restrictionKindForSanction('mute')).toBe('muted');
    expect(restrictionKindForSanction('timeout')).toBe('muted');
    expect(restrictionKindForSanction('ban')).toBe('banned');
    expect(sanctionKindForRestriction('banned', 0)).toBe('ban');
    expect(sanctionKindForRestriction('muted', 123)).toBe('timeout');
    expect(sanctionKindForRestriction('muted', 0)).toBe('mute');
  });
});
