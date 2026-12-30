/**
 * Firestore-backed moderation adapter for the Admin / Moderator console.
 *
 * Every capability is wired to the live community APIs in
 * `features/community/communityFirestore.ts`: queue subscriptions,
 * moderate/pin writes, report triage (stamped + logged), doctor
 * badges and badge requests, community settings, mute/timeout/ban
 * restrictions, appeals, and private moderator notes. Privileged
 * writes append a moderationLogs entry in the same transaction (the
 * notes collection is itself append-only). `demoOnly` is therefore
 * empty: nothing here is a local demo.
 *
 * Honest limits (labelled in the admin UI, not hidden):
 * - Live pre-moderation is one boolean that holds ALL member
 *   posts/comments until first-post tracking exists.
 * - pauseWithoutCoverage has no server-side coverage schedule; it is
 *   an admin reminder only. `postingPaused` is the enforceable toggle.
 */
import { db } from './firestore';
import {
  addModerationNote,
  moderateCommunityComment,
  moderateCommunityPost,
  resolveCommunityReport,
  revokeCommunityRestriction,
  reviewCommunityAppeal,
  reviewDoctorVerificationRequest,
  setCommunityRestriction,
  subscribeCommunityAppeals,
  subscribeCommunityComments,
  subscribeCommunityPosts,
  subscribeCommunityReports,
  subscribeCommunityRestrictions,
  subscribeCommunitySettings,
  subscribeDoctorBadges,
  subscribeDoctorVerificationRequests,
  subscribeModerationLogs,
  subscribeModerationNotes,
  updateCommunitySettings,
  upsertCommunityDoctorBadge,
  type CommunityAppeal,
  type CommunityRestriction,
  type CommunitySettings as LiveSettingsDoc,
  type CommunityViewer,
  type DoctorVerificationRequest,
  type ModerationNote,
} from '../features/community/communityFirestore';
import type {
  CommunityComment,
  CommunityPost,
  DoctorVerification,
  ModerationReport,
} from '../features/community/communityTypes';
import {
  buildQueueItems,
  computeCommunityStats,
  restrictionKindForSanction,
  sanctionKindForRestriction,
  settingsFromLive,
  settingsToLive,
  type Actor,
  type Appeal,
  type BadgeRequest,
  type ModerationAdapter,
  type ModerationLogEntry,
  type QueueSnapshot,
  type UserSanction,
} from './moderation';

/** Cap comment fan-out: one subscription per loaded post. */
const MAX_COMMENT_POSTS = 50;

/**
 * Resolve with the first snapshot from a subscribe-style API, then
 * unsubscribe. Rejects when the first callback carries an error so
 * callers can surface it instead of silently showing empty data.
 */
function firstSnapshot<T>(
  subscribe: (cb: (value: T, error?: Error) => void) => () => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const unsub = subscribe((value, error) => {
      if (settled) return;
      settled = true;
      unsub();
      if (error) reject(error);
      else resolve(value);
    });
  });
}

export function createFirestoreModerationAdapter(
  actor: Actor,
): ModerationAdapter {
  // Both roles reaching here are already gated (owner admin, or
  // verified-email appointed moderator), matching firestore.rules
  // isAdmin()/isModerator(). canWrite mirrors that gate so a GitHub
  // owner session without a verified email is not blocked client-side
  // from moderation the rules would allow.
  const viewer: CommunityViewer = {
    uid: actor.uid,
    role: actor.role,
    canWrite: true,
  };
  // Badge-request payloads seen via listBadgeRequests, so an approval
  // can write request + badge + log in one transaction.
  const badgeRequestCache = new Map<string, DoctorVerificationRequest>();

  const requireAdmin = () => {
    if (actor.role !== 'admin') throw new Error('not-admin');
  };

  const listBadgeRequests = async (): Promise<BadgeRequest[]> => {
    requireAdmin();
    const requests = await firstSnapshot<DoctorVerificationRequest[]>((cb) =>
      subscribeDoctorVerificationRequests(db, viewer, cb),
    );
    badgeRequestCache.clear();
    const mapped: BadgeRequest[] = requests.map((r) => {
      badgeRequestCache.set(r.uid, r);
      return {
        id: r.uid,
        uid: r.uid,
        displayName: r.displayName,
        specialty: r.specialty,
        registryLabel: r.registryLabel,
        note: r.note,
        status: r.status,
        decisionReason: r.reviewNote,
        createdAt: r.createdAt,
        decidedAt: r.reviewedAt,
        decidedBy: r.reviewedBy,
      };
    });
    return mapped.sort((a, b) => a.createdAt - b.createdAt);
  };

  return {
    demoOnly: [],
    subscribeQueue(cb) {
      let posts: CommunityPost[] = [];
      let reports: ModerationReport[] = [];
      let badges: Record<string, DoctorVerification> = {};
      let logs: ModerationLogEntry[] = [];
      let error: string | undefined;
      const commentsByPost = new Map<string, CommunityComment[]>();
      const commentUnsubs = new Map<string, () => void>();
      let closed = false;

      const emit = () => {
        if (closed) return;
        const comments = [...commentsByPost.values()].flat();
        const items = buildQueueItems(posts, comments, reports);
        const snap: QueueSnapshot = {
          items,
          posts,
          comments,
          reports,
          badges,
          logs,
          stats: computeCommunityStats(posts, comments, reports, items),
          error,
        };
        cb(snap);
      };
      const onError = (err?: Error) => {
        if (err) error = err.message;
        emit();
      };

      const unsubPosts = subscribeCommunityPosts(db, viewer, (next, err) => {
        posts = next;
        // Fan out comment subscriptions so pending/reported COMMENTS
        // appear in the queue, not only posts.
        const wanted = new Set(
          next.slice(0, MAX_COMMENT_POSTS).map((p) => p.id),
        );
        for (const [postId, unsub] of commentUnsubs) {
          if (!wanted.has(postId)) {
            unsub();
            commentUnsubs.delete(postId);
            commentsByPost.delete(postId);
          }
        }
        for (const postId of wanted) {
          if (!commentUnsubs.has(postId)) {
            commentUnsubs.set(
              postId,
              subscribeCommunityComments(
                db,
                viewer,
                postId,
                (comments, cErr) => {
                  commentsByPost.set(postId, comments);
                  onError(cErr);
                },
              ),
            );
          }
        }
        onError(err);
      });
      const unsubReports = subscribeCommunityReports(
        db,
        viewer,
        (next, err) => {
          reports = next;
          onError(err);
        },
      );
      const unsubBadges = subscribeDoctorBadges(db, (next, err) => {
        badges = next;
        onError(err);
      });
      const unsubLogs = subscribeModerationLogs(db, viewer, (next, err) => {
        logs = next.map((l) => ({
          id: l.id,
          actorUid: l.actorId,
          actorRole: l.actorRole,
          action: l.action,
          targetType: l.targetType,
          targetId: l.targetId,
          previousStatus: l.previousStatus,
          nextStatus: l.nextStatus,
          reason: l.reason,
          createdAt: l.createdAt,
        }));
        onError(err);
      });

      return () => {
        closed = true;
        unsubPosts();
        unsubReports();
        unsubBadges();
        unsubLogs();
        commentUnsubs.forEach((unsub) => unsub());
        commentUnsubs.clear();
      };
    },
    async actOnItem(_actor, item, action, reason) {
      if (item.targetType === 'post') {
        const mapped =
          action === 'approve' || action === 'restore'
            ? 'approve'
            : action === 'reject'
              ? 'remove'
              : action;
        await moderateCommunityPost(
          db,
          viewer,
          item.targetId,
          mapped,
          reason || action,
        );
      } else {
        if (
          action === 'lock' ||
          action === 'unlock' ||
          action === 'pin' ||
          action === 'unpin'
        )
          throw new Error('post-only-action');
        const mapped =
          action === 'approve' || action === 'restore'
            ? 'approve'
            : action === 'reject'
              ? 'remove'
              : 'hide';
        await moderateCommunityComment(
          db,
          viewer,
          item.postId,
          item.targetId,
          mapped,
          reason || action,
        );
      }
    },
    async resolveReports(_actor, item, reason) {
      // resolveCommunityReport stamps triage fields and appends a
      // moderation log entry in the same transaction.
      for (const report of item.openReports) {
        await resolveCommunityReport(
          db,
          viewer,
          report.id,
          reason || 'reports reviewed',
        );
      }
    },
    async upsertBadge(_actor, input) {
      await upsertCommunityDoctorBadge(db, viewer, {
        uid: input.uid,
        displayName: input.displayName,
        specialty: input.specialty,
        registryLabel: input.registryLabel,
        status: input.status,
        expiresAt: new Date(input.expiresAt),
        auditNote: input.auditNote,
      });
    },
    async loadSettings() {
      const live = await firstSnapshot<LiveSettingsDoc>((cb) =>
        subscribeCommunitySettings(db, viewer, cb),
      );
      return settingsFromLive(live);
    },
    async saveSettings(_actor, settings) {
      requireAdmin();
      const live = settingsToLive(settings);
      await updateCommunitySettings(db, viewer, live);
      // Return the honest live shape: pre-moderation on = 'all',
      // pauseWithoutCoverage is not persisted live.
      return settingsFromLive(live);
    },
    listBadgeRequests,
    async decideBadgeRequest(_actor, id, decision, reason) {
      requireAdmin();
      if (decision === 'rejected') {
        await reviewDoctorVerificationRequest(
          db,
          viewer,
          id,
          'rejected',
          reason,
        );
        return;
      }
      let request = badgeRequestCache.get(id);
      if (!request) {
        await listBadgeRequests();
        request = badgeRequestCache.get(id);
      }
      if (!request) throw new Error('not-found');
      // One transaction: request approved + badge granted + log entry.
      await reviewDoctorVerificationRequest(
        db,
        viewer,
        id,
        'approved',
        reason,
        {
          displayName: request.displayName,
          specialty: request.specialty,
          registryLabel: request.registryLabel,
          expiresAt: new Date(Date.now() + 365 * 86_400_000),
          auditNote: reason,
        },
      );
    },
    async listSanctions() {
      const restrictions = await firstSnapshot<CommunityRestriction[]>((cb) =>
        subscribeCommunityRestrictions(db, viewer, cb),
      );
      const mapped: UserSanction[] = restrictions.map((r) => ({
        id: r.uid,
        uid: r.uid,
        handle: '',
        kind: sanctionKindForRestriction(r.kind, r.expiresAt),
        reason: r.reason,
        createdAt: r.createdAt,
        expiresAt: r.expiresAt,
        liftedAt: r.status === 'revoked' ? r.updatedAt : 0,
        liftedBy: '',
        createdBy: r.createdBy,
      }));
      return mapped.sort((a, b) => b.createdAt - a.createdAt);
    },
    async applySanction(_actor, input) {
      requireAdmin();
      if (!input.uid.trim() || !input.reason.trim())
        throw new Error('invalid-sanction');
      await setCommunityRestriction(db, viewer, {
        uid: input.uid.trim(),
        kind: restrictionKindForSanction(input.kind),
        reason: input.reason.trim(),
        expiresAt: input.expiresAt,
      });
      return {
        id: input.uid.trim(),
        uid: input.uid.trim(),
        handle: input.handle.trim(),
        kind: input.kind,
        reason: input.reason.trim(),
        createdAt: Date.now(),
        expiresAt: input.expiresAt,
        liftedAt: 0,
        liftedBy: '',
        createdBy: actor.uid,
      };
    },
    async liftSanction(_actor, id, reason) {
      requireAdmin();
      await revokeCommunityRestriction(db, viewer, id, reason);
    },
    async listAppeals() {
      requireAdmin();
      const appeals = await firstSnapshot<CommunityAppeal[]>((cb) =>
        subscribeCommunityAppeals(db, viewer, cb),
      );
      const mapped: Appeal[] = appeals.map((a) => ({
        id: a.uid,
        uid: a.uid,
        handle: '',
        sanctionId: '',
        message: a.message,
        status:
          a.status === 'approved'
            ? 'overturned'
            : a.status === 'rejected'
              ? 'upheld'
              : 'pending',
        decisionReason: a.reviewNote,
        createdAt: a.createdAt,
        decidedAt: a.reviewedAt,
        decidedBy: a.reviewedBy,
      }));
      return mapped.sort((a, b) => a.createdAt - b.createdAt);
    },
    async decideAppeal(_actor, id, decision, reason) {
      requireAdmin();
      // Overturned = appeal approved (restriction revoked in the same
      // transaction); upheld = appeal rejected (restriction stays).
      await reviewCommunityAppeal(
        db,
        viewer,
        id,
        decision === 'overturned' ? 'approved' : 'rejected',
        reason,
      );
    },
    async listNotes() {
      const notes = await firstSnapshot<ModerationNote[]>((cb) =>
        subscribeModerationNotes(db, viewer, cb),
      );
      return notes.map((n) => ({
        id: n.id,
        targetType: n.targetType,
        targetId: n.targetId,
        postId: n.postId,
        authorUid: n.authorUid,
        authorRole: n.authorRole,
        body: n.body,
        createdAt: n.createdAt,
      }));
    },
    async addNote(_actor, item, body) {
      const note = await addModerationNote(db, viewer, {
        targetType: item.targetType,
        targetId: item.targetId,
        postId: item.postId,
        body,
      });
      return {
        id: note.id,
        targetType: note.targetType,
        targetId: note.targetId,
        postId: note.postId,
        authorUid: note.authorUid,
        authorRole: note.authorRole,
        body: note.body,
        createdAt: note.createdAt,
      };
    },
    async listDemoLogs() {
      // Live logs arrive in the queue snapshot; no demo entries exist.
      return [];
    },
  };
}
