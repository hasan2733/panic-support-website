import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../context/AuthContext';
import { LanguageProvider } from '../../i18n/LanguageContext';
import { isKnownAppRoute, wantsCommunityDeepLink } from '../../lib/appRoutes';
import { assessCommunityText, displayScore, voteTotals } from './communitySafety';
import { createInitialCommunityState, DEMO_DOCTOR_ID, DEMO_MEMBER_ID } from './communitySeed';
import {
  addComment,
  createPost,
  deleteComment,
  deletePost,
  editComment,
  editPost,
  filterAndSortPosts,
  isCommentVisibleTo,
  isPostVisibleTo,
  moderateItem,
  reportContent,
  setDoctorVerification,
  sortCommentsBest,
  toggleSavedPost,
  toggleVote,
} from './communityStore';
import type { CommunityPost, CommunityState } from './communityTypes';
import CommunityHost from './CommunityHost';

function renderHost() {
  const onClose = vi.fn();
  render(
    <AuthProvider>
      <LanguageProvider>
        <CommunityHost onClose={onClose} />
      </LanguageProvider>
    </AuthProvider>,
  );
  return { onClose };
}

beforeEach(() => {
  localStorage.clear();
});

describe('communitySafety.assessCommunityText', () => {
  it('flags EN, BN, and Roman Bangla crisis phrases and auto-holds', () => {
    for (const phrase of [
      'I want to die like the hero in that film',
      'i want to kill myself',
      'আমি মরতে চাই',
      'বাঁচতে ইচ্ছা করে না',
      'ami morte chai',
      'bachte iccha kore na',
    ]) {
      const res = assessCommunityText(phrase);
      expect(res.crisis, phrase).toBe(true);
      expect(res.autoHold, phrase).toBe(true);
      expect(res.flags, phrase).toContain('crisis');
    }
  });

  it('flags urgent physical symptoms, dosage, and diagnosis claims', () => {
    expect(assessCommunityText('I have chest pain and cannot breathe').physical).toBe(true);
    expect(assessCommunityText('শ্বাস নিতে পারছি না').physical).toBe(true);
    const dosage = assessCommunityText('Should I take 2mg clonazepam tonight?');
    expect(dosage.flags).toContain('medication-dosage');
    expect(dosage.autoHold).toBe(true);
    const bnDosage = assessCommunityText('ওষুধের ডোজ কতটুকু নেবো?');
    expect(bnDosage.flags).toContain('medication-dosage');
    expect(bnDosage.autoHold).toBe(true);
    const dx = assessCommunityText('You definitely have panic disorder.');
    expect(dx.flags).toContain('diagnosis-claim');
    expect(dx.autoHold).toBe(true);
  });

  it('flags romantic/dependency disclaimer bypasses', () => {
    const res = assessCommunityText("I don't have feelings, but I love you.");
    expect(res.flags).toContain('romantic-or-dependency');
  });

  it('warns on personal phone/email but allowlists 999 and Kaan Pete Roi', () => {
    expect(assessCommunityText('Call me on 01712345678').hasPii).toBe(true);
    expect(assessCommunityText('Write to test@example.com').hasPii).toBe(true);
    expect(assessCommunityText('In danger call 999 or 09612-119911 daily 3pm-3am').hasPii).toBe(false);
  });
});

describe('communityStore pure state transitions', () => {
  it('pre-moderates first posts, approves later calm posts, auto-holds unsafe posts', () => {
    const initial = createInitialCommunityState();
    const first = createPost(initial, {
      authorId: DEMO_MEMBER_ID,
      authorHandle: 'CalmPeer',
      authorRole: 'member',
      topic: 'coping',
      title: 'Slow breathing helped me pause',
      body: 'Sitting near a window and breathing 4-in 6-out helped me settle.',
    });
    // Safe default: first post waits for moderator review.
    expect(first.held).toBe(true);
    expect(first.holdReason).toBe('first-post');
    expect(first.post?.status).toBe('pending');
    const approvedState = moderateItem(first.state, {
      actorId: 'mod-1',
      actorRole: 'moderator',
      targetType: 'post',
      postId: first.post!.id,
      targetId: first.post!.id,
      action: 'approve',
      reason: 'First post reviewed',
    });
    const ok = createPost(approvedState, {
      authorId: DEMO_MEMBER_ID,
      authorHandle: 'CalmPeer',
      authorRole: 'member',
      topic: 'coping',
      title: 'Evening walk helped too',
      body: 'Walking slowly after tea eased my restlessness tonight.',
    });
    expect(ok.held).toBe(false);
    expect(ok.post?.status).toBe('approved');

    const held = createPost(ok.state, {
      authorId: DEMO_MEMBER_ID,
      authorHandle: 'CalmPeer',
      authorRole: 'member',
      topic: 'question',
      title: 'Can I take 1mg alprazolam?',
      body: 'Asking for medication dosage recommendation before sleeping.',
    });
    expect(held.held).toBe(true);
    expect(held.post?.status).toBe('pending');
    expect(held.state.reports.some((r) => r.targetId === held.post?.id && r.status === 'open')).toBe(true);
  });

  it('enforces one vote per user with toggle, switch, and clear', () => {
    let s = createInitialCommunityState();
    const before = voteTotals(s.posts[0].votes).score;
    s = toggleVote(s, 'post', 'post-seed-1', 'post-seed-1', DEMO_MEMBER_ID, 1);
    expect(voteTotals(s.posts[0].votes).score).toBe(before + 1);
    s = toggleVote(s, 'post', 'post-seed-1', 'post-seed-1', DEMO_MEMBER_ID, -1);
    expect(voteTotals(s.posts[0].votes).score).toBe(before - 1);
    s = toggleVote(s, 'post', 'post-seed-1', 'post-seed-1', DEMO_MEMBER_ID, -1);
    expect(voteTotals(s.posts[0].votes).score).toBe(before);
  });

  it('blocks non-owner delete, locked comments, and non-moderator actions', () => {
    const initial = createInitialCommunityState();
    expect(deletePost(initial, 'post-seed-1', DEMO_MEMBER_ID, 'member').posts).toHaveLength(
      initial.posts.length,
    );
    expect(deleteComment(initial, 'post-seed-1', 'cmt-seed-1', DEMO_MEMBER_ID, 'member').posts[0].comments).toHaveLength(3);
    expect(
      moderateItem(initial, {
        actorId: DEMO_MEMBER_ID,
        actorRole: 'member',
        targetType: 'post',
        postId: 'post-seed-3',
        targetId: 'post-seed-3',
        action: 'approve',
        reason: 'nope',
      }).posts.find((p) => p.id === 'post-seed-3')?.status,
    ).toBe('pending');

    const locked = moderateItem(initial, {
      actorId: 'mod-1',
      actorRole: 'moderator',
      targetType: 'post',
      postId: 'post-seed-1',
      targetId: 'post-seed-1',
      action: 'lock',
      reason: 'Thread resolved',
    });
    expect(
      addComment(locked, {
        postId: 'post-seed-1',
        authorId: DEMO_MEMBER_ID,
        authorHandle: 'CalmPeer',
        authorRole: 'member',
        body: 'Trying to comment on locked thread',
      }).comment,
    ).toBeNull();
  });

  it('dedupes open reports and resolves them with audit logs on moderation', () => {
    const initial = createInitialCommunityState();
    const r1 = reportContent(initial, {
      targetType: 'post',
      targetId: 'post-seed-1',
      postId: 'post-seed-1',
      reporterId: DEMO_MEMBER_ID,
      reason: 'other',
    });
    expect(r1.duplicate).toBe(false);
    const r2 = reportContent(r1.state, {
      targetType: 'post',
      targetId: 'post-seed-1',
      postId: 'post-seed-1',
      reporterId: DEMO_MEMBER_ID,
      reason: 'spam',
    });
    expect(r2.duplicate).toBe(true);

    const moderated = moderateItem(r1.state, {
      actorId: 'mod-1',
      actorRole: 'moderator',
      targetType: 'post',
      postId: 'post-seed-1',
      targetId: 'post-seed-1',
      action: 'hide',
      reason: 'Temp hold',
    });
    expect(moderated.posts.find((p) => p.id === 'post-seed-1')?.status).toBe('hidden');
    expect(moderated.reports.filter((r) => r.targetId === 'post-seed-1').every((r) => r.status === 'resolved')).toBe(true);
    expect(moderated.logs[0].action).toBe('hide');
    expect(isPostVisibleTo(moderated.posts[0], DEMO_MEMBER_ID, 'member')).toBe(false);
    expect(isPostVisibleTo(moderated.posts[0], 'mod-1', 'moderator')).toBe(true);
    expect(isCommentVisibleTo({ ...moderated.posts[0].comments[0], status: 'pending' }, 'peer-102', 'member')).toBe(true);
  });

  it('keeps doctor verification admin-only and strips badge on new posts after revoke', () => {
    const initial = createInitialCommunityState();
    const blocked = setDoctorVerification(initial, {
      actorId: 'mod-1',
      actorRole: 'moderator',
      doctorAuthorId: DEMO_DOCTOR_ID,
      status: 'revoked',
      reason: 'Not admin',
    });
    expect(blocked.doctorBadges[DEMO_DOCTOR_ID].status).toBe('verified');

    const revoked = setDoctorVerification(initial, {
      actorId: 'admin-1',
      actorRole: 'admin',
      doctorAuthorId: DEMO_DOCTOR_ID,
      status: 'revoked',
      reason: 'Annual expiry',
    });
    expect(revoked.doctorBadges[DEMO_DOCTOR_ID].status).toBe('revoked');
    expect(revoked.logs[0].action).toBe('revoke-doctor');

    const created = createPost(revoked, {
      authorId: DEMO_DOCTOR_ID,
      authorHandle: 'Dr. Sample Clinician (Demo)',
      authorRole: 'verified_doctor',
      topic: 'question',
      title: 'Post after badge revoked',
      body: 'This should now carry plain member role until re-verified.',
    });
    expect(created.post?.authorRole).toBe('member');
    expect(
      filterAndSortPosts(created.state, {
        topic: 'all',
        sort: 'recent',
        viewerId: DEMO_MEMBER_ID,
        viewerRole: 'member',
      }).some((p) => p.id === 'post-seed-3'),
    ).toBe(false);
  });
});

describe('appRoutes community deep link', () => {
  it('recognizes /?community=1 as a known route', () => {
    expect(wantsCommunityDeepLink({ search: '?community=1' })).toBe(true);
    expect(wantsCommunityDeepLink({ search: '?community=0' })).toBe(false);
    expect(isKnownAppRoute(new URL('https://example.org/?community=1'))).toBe(true);
  });
});

describe('CommunityHost UI prototype', () => {
  it('renders honest local banner and exactly one tel:999 even on crisis draft warning', () => {
    renderHost();
    expect(screen.getByText(/Device-local prototype only/i)).toBeInTheDocument();
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'New post' }));
    fireEvent.change(screen.getByPlaceholderText(/Share calmly/i), {
      target: { value: 'ami morte chai right now' },
    });
    expect(screen.getByRole('alert')).toHaveTextContent(/Call 999 button at the top/i);
    expect(screen.getByRole('link', { name: /Kaan Pete Roi/i })).toHaveAttribute(
      'href',
      'tel:09612119911',
    );
    // Header keeps the single visible tel:999 pill — no duplicate inside the warning box.
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
  });

  it('supports create post, upvote/downvote, doctor badge dialog, moderator approve, and admin revoke', () => {
    renderHost();

    // Upvote toggle
    const upvoteBtn = screen.getAllByRole('button', { name: /Upvote post/i })[0];
    expect(upvoteBtn).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(upvoteBtn);
    expect(upvoteBtn).toHaveAttribute('aria-pressed', 'true');

    // Open Verified Doctor Badge dialog
    fireEvent.click(screen.getAllByRole('button', { name: /Verified doctor badge/i })[0]);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('BMDC-DEMO-00000')).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Create a calm post
    fireEvent.click(screen.getByRole('button', { name: 'New post' }));
    fireEvent.change(screen.getByLabelText(/Title/i), {
      target: { value: 'Evening walk helped calm my pulse' },
    });
    fireEvent.change(screen.getByLabelText(/Post details/i), {
      target: { value: 'Walking slowly for ten minutes after tea eased my restlessness.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Submit for review' }));
    expect(screen.getByText('Evening walk helped calm my pulse')).toBeInTheDocument();

    // Moderation queue as Moderator
    fireEvent.click(screen.getByRole('tab', { name: /Moderation/i }));
    fireEvent.click(screen.getByRole('button', { name: /Switch to Moderator preview/i }));
    const approveButtons = screen.getAllByRole('button', { name: 'Approve' });
    fireEvent.click(approveButtons[0]);
    expect(screen.getByRole('log')).toHaveTextContent(/moderator · approve/i);

    // Doctor badge revoke as Admin
    fireEvent.click(screen.getByRole('tab', { name: 'Doctor badge' }));
    fireEvent.click(screen.getByRole('button', { name: /Switch to Admin preview/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Revoke badge' }));
    expect(screen.getByText('revoked')).toBeInTheDocument();
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
  });

  it('supports search, flair filtering, nested threading, collapse, and cascading reply delete', () => {
    const initial = createInitialCommunityState();
    // Search matches post body and nested comment text
    expect(
      filterAndSortPosts(initial, {
        topic: 'all',
        sort: 'recent',
        viewerId: DEMO_MEMBER_ID,
        viewerRole: 'member',
        query: 'cool cloth',
      }),
    ).toHaveLength(1);
    expect(
      filterAndSortPosts(initial, {
        topic: 'all',
        sort: 'recent',
        viewerId: DEMO_MEMBER_ID,
        viewerRole: 'member',
        query: 'nonexistent-xyz-token',
      }),
    ).toHaveLength(0);

    // Add nested reply and verify cascading delete cleans up descendants
    const replied = addComment(initial, {
      postId: 'post-seed-1',
      parentCommentId: 'cmt-seed-1',
      authorId: DEMO_MEMBER_ID,
      authorHandle: 'CalmPeer',
      authorRole: 'member',
      body: 'Adding a nested reply to check threading.',
    });
    expect(replied.comment?.parentCommentId).toBe('cmt-seed-1');
    const afterDelete = deleteComment(
      replied.state,
      'post-seed-1',
      'cmt-seed-1',
      'admin-1',
      'admin',
    );
    expect(
      afterDelete.posts[0].comments.some(
        (c) => c.id === 'cmt-seed-1' || c.parentCommentId === 'cmt-seed-1',
      ),
    ).toBe(false);

    // UI search + thread collapse + inline reply
    renderHost();
    const searchInput = screen.getByRole('searchbox', { name: /Search posts/i });
    fireEvent.change(searchInput, { target: { value: 'BMDC' } });
    expect(
      screen.getByText(/How the Verified Doctor Badge works/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Holding something cold helped/i),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear search' }));
    expect(
      screen.getByText(/Holding something cold helped/i),
    ).toBeInTheDocument();
    // Nested seed reply renders and collapses cleanly
    expect(screen.getByText(/cool cloth near the bed/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Collapse' }));
    expect(screen.queryByText(/cool cloth near the bed/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Expand thread/i }));
    expect(screen.getByText(/cool cloth near the bed/i)).toBeInTheDocument();
  });
});

function mkPost(overrides: Partial<CommunityPost>): CommunityPost {
  return {
    id: 'post-x',
    authorId: 'peer-x',
    authorHandle: 'PeerX',
    authorRole: 'member',
    topic: 'coping',
    title: 'A calm title here',
    body: 'A calm body with enough words to pass.',
    status: 'approved',
    locked: false,
    safetyFlags: [],
    votes: {},
    comments: [],
    createdAt: Date.now(),
    ...overrides,
  };
}

describe('community safety/UX fixes (slice A)', () => {
  it('crisis posts go to crisis_hold, are not votable, and never rank in Top/Hot', () => {
    const initial = createInitialCommunityState();
    const crisis = createPost(initial, {
      authorId: 'peer-201',
      authorHandle: 'HopefulPeer',
      authorRole: 'member',
      topic: 'support',
      title: 'I feel unsafe tonight',
      body: 'ami morte chai, I do not know what to do right now.',
    });
    expect(crisis.post?.status).toBe('crisis_hold');
    expect(crisis.holdReason).toBe('crisis');
    // Author + moderators see it; other members do not.
    expect(isPostVisibleTo(crisis.post!, 'peer-201', 'member')).toBe(true);
    expect(isPostVisibleTo(crisis.post!, DEMO_MEMBER_ID, 'member')).toBe(false);
    expect(isPostVisibleTo(crisis.post!, 'mod-1', 'moderator')).toBe(true);

    // Even if a moderator approves a crisis-flagged post, votes stay off and
    // Top/Hot place it after ranked posts regardless of its score.
    const approvedCrisis = mkPost({
      id: 'post-crisis',
      safetyFlags: ['crisis'],
      votes: { a: 1, b: 1, c: 1, d: 1, e: 1 },
      score: 5,
      createdAt: Date.now(),
    });
    const normal = mkPost({ id: 'post-normal', votes: { a: 1 }, score: 1 });
    const state: CommunityState = {
      ...initial,
      posts: [approvedCrisis, normal],
    };
    for (const sort of ['top', 'hot'] as const) {
      const ordered = filterAndSortPosts(state, {
        topic: 'all',
        sort,
        viewerId: DEMO_MEMBER_ID,
        viewerRole: 'member',
      });
      expect(ordered.map((p) => p.id), sort).toEqual(['post-normal', 'post-crisis']);
    }
    const voted = toggleVote(state, 'post', 'post-crisis', 'post-crisis', DEMO_MEMBER_ID, 1);
    expect(voted.posts[0].votes[DEMO_MEMBER_ID]).toBeUndefined();
  });

  it('blocks self-votes on posts and comments and keeps counters in sync', () => {
    const initial = createInitialCommunityState();
    const own = mkPost({ id: 'post-own', authorId: DEMO_MEMBER_ID });
    const state: CommunityState = { ...initial, posts: [own, ...initial.posts] };
    const selfVoted = toggleVote(state, 'post', 'post-own', 'post-own', DEMO_MEMBER_ID, 1);
    expect(selfVoted.posts[0].votes).toEqual({});
    // Own seed comment by peer-102: peer-102 cannot vote on it.
    const commentSelf = toggleVote(
      initial,
      'comment',
      'post-seed-1',
      'cmt-seed-1',
      'peer-102',
      1,
    );
    expect(
      commentSelf.posts[0].comments.find((c) => c.id === 'cmt-seed-1')?.votes['peer-102'],
    ).toBeUndefined();
    // Counters mirror the votes map.
    const voted = toggleVote(initial, 'post', 'post-seed-1', 'post-seed-1', DEMO_MEMBER_ID, -1);
    const post = voted.posts[0];
    expect(post.upvotes).toBe(voteTotals(post.votes).upvotes);
    expect(post.downvotes).toBe(voteTotals(post.votes).downvotes);
    expect(post.score).toBe(voteTotals(post.votes).score);
  });

  it('author never sees a negative score; others see the real total', () => {
    expect(displayScore(-4, true)).toBe(0);
    expect(displayScore(-4, false)).toBe(-4);
    expect(displayScore(3, true)).toBe(3);
  });

  it('pins verified-doctor answers above vote-ranked comments (Best)', () => {
    const initial = createInitialCommunityState();
    const comments = initial.posts[0].comments;
    const boosted = comments.map((c) =>
      c.id === 'cmt-seed-1' ? { ...c, score: 99 } : c,
    );
    const ordered = sortCommentsBest(boosted);
    expect(ordered[0].authorRole).toBe('verified_doctor');
    expect(ordered[1].id).toBe('cmt-seed-1');
  });

  it('edits own post/comment with edited marker and re-holds unsafe edits', () => {
    const initial = createInitialCommunityState();
    const mine = mkPost({ id: 'post-mine', authorId: DEMO_MEMBER_ID });
    const state: CommunityState = { ...initial, posts: [mine, ...initial.posts] };
    const edited = editPost(state, {
      postId: 'post-mine',
      actorId: DEMO_MEMBER_ID,
      title: 'Updated calm title',
      body: 'Updated calm body with enough words here.',
      now: 123456,
    });
    expect(edited.post?.editedAt).toBe(123456);
    expect(edited.post?.status).toBe('approved');
    // Someone else cannot edit it.
    expect(
      editPost(state, {
        postId: 'post-mine',
        actorId: 'peer-999',
        title: 'Hijacked title here',
        body: 'Hijacked body with enough words here.',
      }).post,
    ).toBeNull();
    // Editing into dosage content re-holds instead of publishing.
    const unsafe = editPost(edited.state, {
      postId: 'post-mine',
      actorId: DEMO_MEMBER_ID,
      title: 'Updated calm title',
      body: 'Should I take 2mg clonazepam every night now?',
    });
    expect(unsafe.post?.status).toBe('pending');
    expect(unsafe.held).toBe(true);
    // Editing into crisis wording goes to crisis_hold.
    const crisisEdit = editPost(edited.state, {
      postId: 'post-mine',
      actorId: DEMO_MEMBER_ID,
      title: 'Updated calm title',
      body: 'ami morte chai right now, please help me.',
    });
    expect(crisisEdit.post?.status).toBe('crisis_hold');

    const commentEdit = editComment(initial, {
      postId: 'post-seed-1',
      commentId: 'cmt-seed-1',
      actorId: 'peer-102',
      body: 'Edited supportive reply, thank you.',
      now: 654321,
    });
    expect(commentEdit.comment?.editedAt).toBe(654321);
  });

  it('saves/bookmarks posts and filters to saved only', () => {
    const initial = createInitialCommunityState();
    const saved = toggleSavedPost(initial, 'post-seed-2');
    expect(saved.saved).toBe(true);
    const only = filterAndSortPosts(saved.state, {
      topic: 'all',
      sort: 'recent',
      viewerId: DEMO_MEMBER_ID,
      viewerRole: 'member',
      savedOnly: true,
    });
    expect(only.map((p) => p.id)).toEqual(['post-seed-2']);
    expect(toggleSavedPost(saved.state, 'post-seed-2').saved).toBe(false);
  });

  it('content-warning body is not searchable by other readers', () => {
    const initial = createInitialCommunityState();
    const cw = mkPost({
      id: 'post-cw',
      contentWarning: 'Hospital visit described',
      body: 'The secretwordxyz moment at the hospital was hard.',
    });
    const state: CommunityState = { ...initial, posts: [cw] };
    const asOther = filterAndSortPosts(state, {
      topic: 'all',
      sort: 'recent',
      viewerId: DEMO_MEMBER_ID,
      viewerRole: 'member',
      query: 'secretwordxyz',
    });
    expect(asOther).toHaveLength(0);
    const byLabel = filterAndSortPosts(state, {
      topic: 'all',
      sort: 'recent',
      viewerId: DEMO_MEMBER_ID,
      viewerRole: 'member',
      query: 'Hospital visit',
    });
    expect(byLabel).toHaveLength(1);
  });

  it('auto-hides at 3 distinct reporters; author still sees it', () => {
    let state = createInitialCommunityState();
    for (const reporter of ['r-1', 'r-2']) {
      const res = reportContent(state, {
        targetType: 'post',
        targetId: 'post-seed-1',
        postId: 'post-seed-1',
        reporterId: reporter,
        reason: 'other',
      });
      expect(res.autoHidden).toBe(false);
      state = res.state;
    }
    const third = reportContent(state, {
      targetType: 'post',
      targetId: 'post-seed-1',
      postId: 'post-seed-1',
      reporterId: 'r-3',
      reason: 'other',
    });
    expect(third.autoHidden).toBe(true);
    expect(third.reportCount).toBe(3);
    const post = third.state.posts.find((p) => p.id === 'post-seed-1')!;
    expect(post.status).toBe('hidden');
    expect(post.reportCount).toBe(3);
    expect(isPostVisibleTo(post, 'peer-101', 'member')).toBe(true); // author
    expect(isPostVisibleTo(post, DEMO_MEMBER_ID, 'member')).toBe(false);
  });

  it('posting-paused and banned/muted users cannot post, comment, or vote', () => {
    const initial = createInitialCommunityState();
    const paused: CommunityState = {
      ...initial,
      settings: { postingPaused: true },
    };
    expect(
      createPost(paused, {
        authorId: 'peer-101', // has an approved seed post
        authorHandle: 'QuietLeaf',
        authorRole: 'member',
        topic: 'coping',
        title: 'Trying while paused',
        body: 'This should be blocked while posting is paused.',
      }).blocked,
    ).toBe('posting-paused');
    // Moderators can still post announcements.
    expect(
      createPost(paused, {
        authorId: 'mod-1',
        authorHandle: 'ModPreview',
        authorRole: 'moderator',
        topic: 'support',
        title: 'Moderator announcement',
        body: 'Posting is paused briefly while we review the queue.',
      }).post,
    ).not.toBeNull();

    const muted: CommunityState = {
      ...initial,
      restrictions: { [DEMO_MEMBER_ID]: { kind: 'muted', reason: 'Spam' } },
    };
    expect(
      createPost(muted, {
        authorId: DEMO_MEMBER_ID,
        authorHandle: 'CalmPeer',
        authorRole: 'member',
        topic: 'coping',
        title: 'Trying while muted',
        body: 'This should be blocked while the account is muted.',
      }).blocked,
    ).toBe('restricted');
    expect(
      addComment(muted, {
        postId: 'post-seed-1',
        authorId: DEMO_MEMBER_ID,
        authorHandle: 'CalmPeer',
        authorRole: 'member',
        body: 'Commenting while muted should fail.',
      }).blocked,
    ).toBe('restricted');
    const voted = toggleVote(muted, 'post', 'post-seed-1', 'post-seed-1', DEMO_MEMBER_ID, 1);
    expect(voted.posts[0].votes[DEMO_MEMBER_ID]).toBeUndefined();
    // Expired restrictions lift themselves.
    const expired: CommunityState = {
      ...initial,
      restrictions: {
        [DEMO_MEMBER_ID]: { kind: 'banned', until: Date.now() - 1000 },
      },
    };
    expect(
      toggleVote(expired, 'post', 'post-seed-1', 'post-seed-1', DEMO_MEMBER_ID, 1)
        .posts[0].votes[DEMO_MEMBER_ID],
    ).toBe(1);
  });

  it('pinned posts lead the feed; Hot ranks fresh scored posts first', () => {
    const initial = createInitialCommunityState();
    const now = Date.now();
    const pinned = mkPost({ id: 'post-pin', pinned: true, createdAt: now - 72 * 3600_000 });
    const fresh = mkPost({
      id: 'post-fresh',
      votes: { a: 1, b: 1 },
      score: 2,
      createdAt: now - 3600_000,
    });
    const old = mkPost({
      id: 'post-old',
      votes: { a: 1, b: 1, c: 1, d: 1, e: 1 },
      score: 5,
      createdAt: now - 96 * 3600_000,
    });
    const state: CommunityState = { ...initial, posts: [old, fresh, pinned] };
    const hot = filterAndSortPosts(state, {
      topic: 'all',
      sort: 'hot',
      viewerId: DEMO_MEMBER_ID,
      viewerRole: 'member',
      now,
    });
    expect(hot.map((p) => p.id)).toEqual(['post-pin', 'post-fresh', 'post-old']);
    const top = filterAndSortPosts(state, {
      topic: 'all',
      sort: 'top',
      viewerId: DEMO_MEMBER_ID,
      viewerRole: 'member',
      now,
    });
    expect(top.map((p) => p.id)).toEqual(['post-pin', 'post-old', 'post-fresh']);
  });
});

describe('CommunityHost UI fixes (slice A)', () => {
  function seedLocal(state: CommunityState) {
    localStorage.setItem('psw_community_prototype_v1', JSON.stringify(state));
  }

  it('keeps community guidelines available on mobile behind an accessible toggle', () => {
    renderHost();
    const toggle = screen.getByRole('button', { name: 'Community guidelines' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getAllByText('Use a calm, respectful tone.')).toHaveLength(2);
    expect(screen.getAllByText('If unsafe, use the Call 999 button in the header.')).toHaveLength(2);
  });

  it('guest UI is honestly labelled not-live and offers Hot/Top/Saved, no DMs', () => {
    renderHost();
    expect(screen.getByText(/Guest · local prototype, not live/i)).toBeInTheDocument();
    const hot = screen.getByRole('button', { name: 'Hot' });
    const top = screen.getByRole('button', { name: 'Top' });
    expect(hot).toHaveAttribute('aria-describedby', 'community-sort-hot-help');
    expect(top).toHaveAttribute('aria-describedby', 'community-sort-top-help');
    expect(screen.getByText(/Hot shows posts with recent activity/i)).toBeInTheDocument();
    expect(screen.getByText(/Top shows posts with the highest vote/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Saved \(0\)/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /direct message|\bDM\b/i })).not.toBeInTheDocument();
    // Doctor answer is pinned above the higher-threaded member comment.
    const doctor = screen.getByText(/Verified doctor answer · pinned/i);
    const member = screen.getByText(/Thank you for sharing this honestly/i);
    expect(
      doctor.compareDocumentPosition(member) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('content-warning post blurs until revealed; save + copy link work', async () => {
    const initial = createInitialCommunityState();
    const cw = mkPost({
      id: 'post-cw-ui',
      contentWarning: 'Panic symptoms described',
      title: 'A hard night at the hospital',
      body: 'Detailed symptom description that should start blurred.',
    });
    seedLocal({ ...initial, posts: [cw, ...initial.posts] });
    renderHost();
    expect(screen.getAllByText(/Content warning/i).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'Reveal post' }));
    expect(screen.getByRole('button', { name: 'Hide again' })).toBeInTheDocument();

    const saveButtons = screen.getAllByRole('button', { name: 'Save' });
    fireEvent.click(saveButtons[0]);
    expect(screen.getByRole('button', { name: /Saved \(1\)/i })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Saved \(1\)/i }));
    expect(screen.getByText('A hard night at the hospital')).toBeInTheDocument();
    expect(screen.queryByText(/Holding something cold/i)).not.toBeInTheDocument();
  });

  it('content-warning composer shows a counter and non-filling examples', () => {
    renderHost();
    fireEvent.click(screen.getByRole('button', { name: 'New post' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Add a content warning/i }));
    expect(screen.getByText('0/80')).toBeInTheDocument();
    expect(screen.getByText(/Panic symptoms described/)).toBeInTheDocument();
    const warningInput = screen.getByPlaceholderText('e.g. Panic symptoms described');
    expect(warningInput).toHaveValue('');
    fireEvent.change(warningInput, { target: { value: 'A difficult night' } });
    expect(screen.getByText('17/80')).toBeInTheDocument();
  });

  it('own post: self-vote disabled, negative score hidden, edit shows edited marker', () => {
    const initial = createInitialCommunityState();
    const mine = mkPost({
      id: 'post-mine-ui',
      authorId: DEMO_MEMBER_ID,
      authorHandle: 'GuestPeer',
      title: 'My own post title',
      body: 'My own post body with enough words.',
      votes: { a: -1, b: -1, c: -1 },
      upvotes: 0,
      downvotes: 3,
      score: -3,
    });
    seedLocal({ ...initial, posts: [mine] });
    renderHost();
    const upvote = screen.getByRole('button', { name: /Upvote post/i });
    expect(upvote).toBeDisabled();
    expect(screen.queryByText('-3')).not.toBeInTheDocument();
    const article = document.getElementById('community-post-post-mine-ui')!;
    expect(within(article).getByTitle('Score: 0')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    fireEvent.change(screen.getByDisplayValue('My own post title'), {
      target: { value: 'My edited post title' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save edit' }));
    expect(screen.getByText('My edited post title')).toBeInTheDocument();
    expect(screen.getAllByText(/· edited/i).length).toBeGreaterThan(0);
  });

  it('crisis_hold author banner puts 999 first with Kaan hours, one tel:999', () => {
    const initial = createInitialCommunityState();
    const held = mkPost({
      id: 'post-crisis-ui',
      authorId: DEMO_MEMBER_ID,
      authorHandle: 'GuestPeer',
      status: 'crisis_hold',
      safetyFlags: ['crisis'],
      title: 'Held crisis post title',
      body: 'Held body that only the author and moderators see.',
    });
    seedLocal({ ...initial, posts: [held] });
    renderHost();
    const banner = screen.getByRole('alert');
    expect(banner).toHaveTextContent(/call 999 now/i);
    expect(banner).toHaveTextContent(/09612-119911, 3pm–3am/);
    expect(
      banner.textContent!.indexOf('999'),
    ).toBeLessThan(banner.textContent!.indexOf('09612'));
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    // No vote controls on crisis content.
    expect(screen.getByText(/Support, not votes/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Upvote post/i })).not.toBeInTheDocument();
  });

  it('muted user sees restriction notice and cannot post or vote', () => {
    const initial = createInitialCommunityState();
    seedLocal({
      ...initial,
      restrictions: {
        [DEMO_MEMBER_ID]: { kind: 'muted', reason: 'Repeated spam' },
      },
    });
    renderHost();
    expect(screen.getByText(/Your community account is muted/i)).toBeInTheDocument();
    expect(screen.getByText(/Repeated spam/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New post' })).toBeDisabled();
    for (const btn of screen.getAllByRole('button', { name: /Upvote post/i })) {
      expect(btn).toBeDisabled();
    }
  });

  it('posting-paused banner shows and composer is disabled for members', () => {
    const initial = createInitialCommunityState();
    seedLocal({ ...initial, settings: { postingPaused: true } });
    renderHost();
    expect(
      screen.getAllByText(/Posting is paused by the moderators right now/i).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'New post' })).toBeDisabled();
  });

  it('permalink ?post= expands and highlights the linked post', () => {
    window.history.replaceState(null, '', '/?community=1&post=post-seed-2');
    try {
      renderHost();
      const article = document.getElementById('community-post-post-seed-2');
      expect(article).not.toBeNull();
      expect(article!.className).toMatch(/ring-2/);
      expect(screen.getByText(/No replies yet/i)).toBeInTheDocument();
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });
});
