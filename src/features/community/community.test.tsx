import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../context/AuthContext';
import { LanguageProvider } from '../../i18n/LanguageContext';
import { isKnownAppRoute, wantsCommunityDeepLink } from '../../lib/appRoutes';
import { assessCommunityText, voteTotals } from './communitySafety';
import { createInitialCommunityState, DEMO_DOCTOR_ID, DEMO_MEMBER_ID } from './communitySeed';
import {
  addComment,
  createPost,
  deleteComment,
  deletePost,
  filterAndSortPosts,
  isCommentVisibleTo,
  isPostVisibleTo,
  moderateItem,
  reportContent,
  setDoctorVerification,
  toggleVote,
} from './communityStore';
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
  it('approves calm posts and auto-holds unsafe posts with open report', () => {
    const initial = createInitialCommunityState();
    const ok = createPost(initial, {
      authorId: DEMO_MEMBER_ID,
      authorHandle: 'CalmPeer',
      authorRole: 'member',
      topic: 'coping',
      title: 'Slow breathing helped me pause',
      body: 'Sitting near a window and breathing 4-in 6-out helped me settle.',
    });
    expect(ok.held).toBe(false);
    expect(ok.post.status).toBe('approved');

    const held = createPost(ok.state, {
      authorId: DEMO_MEMBER_ID,
      authorHandle: 'CalmPeer',
      authorRole: 'member',
      topic: 'question',
      title: 'Can I take 1mg alprazolam?',
      body: 'Asking for medication dosage recommendation before sleeping.',
    });
    expect(held.held).toBe(true);
    expect(held.post.status).toBe('pending');
    expect(held.state.reports.some((r) => r.targetId === held.post.id && r.status === 'open')).toBe(true);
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
    expect(created.post.authorRole).toBe('member');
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
    fireEvent.click(screen.getByRole('button', { name: 'Publish locally' }));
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
