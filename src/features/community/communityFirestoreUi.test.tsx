import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { AuthProvider } from '../../context/AuthContext';
import { LanguageProvider } from '../../i18n/LanguageContext';
import CommunityHost from './CommunityHost';
import type {
  CommunityPost,
  CommunityRole,
  CommunityState,
  DoctorVerification,
  ModerationReport,
} from './communityTypes';

type HookValue = {
  uid: string;
  role: CommunityRole;
  isModerator: boolean;
  isAdmin: boolean;
  canWrite: boolean;
  state: CommunityState;
  loading: boolean;
  error: string | null;
  publicSettings?: {
    postingPaused: boolean;
    preModeration: boolean;
    updatedAt: number;
  };
  myRestriction?: {
    uid: string;
    kind: 'muted' | 'banned';
    status: 'active' | 'revoked';
    reason: string;
    createdBy: string;
    createdAt: number;
    updatedAt: number;
    expiresAt: number;
  } | null;
  saves?: { id: string; uid: string; postId: string; createdAt: number }[];
  actions: Record<string, Mock>;
};

const hookRef = vi.hoisted(() => ({ current: null as unknown }));

vi.mock('./useCommunityFirestore', () => ({
  useCommunityFirestore: () => hookRef.current,
}));

function post(overrides: Partial<CommunityPost> = {}): CommunityPost {
  return {
    id: 'post-1',
    authorId: 'member-1',
    authorHandle: 'CalmPeer',
    authorRole: 'member',
    topic: 'coping',
    title: 'Evening walk helped calm my pulse',
    body: 'Walking slowly for ten minutes after tea eased my restlessness.',
    status: 'approved',
    locked: false,
    safetyFlags: [],
    votes: {},
    upvotes: 0,
    downvotes: 0,
    score: 0,
    comments: [],
    createdAt: 1_700_000_000_000,
    ...overrides,
  };
}

function report(targetId = 'post-1'): ModerationReport {
  return {
    id: 'report-1',
    targetType: 'post',
    targetId,
    postId: targetId,
    reporterId: 'member-2',
    reason: 'crisis-risk',
    note: 'held for review',
    status: 'open',
    createdAt: 1_700_000_000_000,
  };
}

function doctorBadge(): DoctorVerification {
  return {
    authorId: 'doc-1',
    displayName: 'Dr. Test',
    specialty: { en: 'Psychiatry', bn: 'সাইকিয়াট্রি' },
    registryLabel: 'BMDC-1',
    status: 'verified',
    verifiedAt: '2026-01-01',
    expiresAt: '2100-01-01',
    isDemoSample: false,
  };
}

function stateWith(overrides: Partial<CommunityState> = {}): CommunityState {
  return {
    posts: [post()],
    reports: [],
    logs: [],
    doctorBadges: {},
    ...overrides,
  };
}

function makeHook(overrides: Partial<HookValue> = {}): HookValue {
  return {
    uid: 'mod-1',
    role: 'moderator',
    isModerator: true,
    isAdmin: false,
    canWrite: true,
    state: stateWith(),
    loading: false,
    error: null,
    publicSettings: {
      postingPaused: false,
      preModeration: false,
      updatedAt: 0,
    },
    myRestriction: null,
    saves: [],
    actions: {
      createPost: vi.fn().mockResolvedValue({ id: 'new-post', held: false }),
      addComment: vi.fn().mockResolvedValue({ id: 'new-comment', held: false }),
      vote: vi.fn().mockResolvedValue(undefined),
      report: vi.fn().mockResolvedValue({ duplicate: false }),
      moderatePost: vi.fn().mockResolvedValue(undefined),
      moderateComment: vi.fn().mockResolvedValue(undefined),
      deletePost: vi.fn().mockResolvedValue(undefined),
      deleteComment: vi.fn().mockResolvedValue(undefined),
      editPost: vi
        .fn()
        .mockResolvedValue({
          flags: [],
          hasPii: false,
          held: false,
          holdReason: null,
        }),
      editComment: vi
        .fn()
        .mockResolvedValue({
          flags: [],
          hasPii: false,
          held: false,
          holdReason: null,
        }),
      savePost: vi.fn().mockResolvedValue(undefined),
      unsavePost: vi.fn().mockResolvedValue(undefined),
      resolveReport: vi.fn().mockResolvedValue(undefined),
      setDoctorBadge: vi.fn().mockResolvedValue(undefined),
    },
    ...overrides,
  };
}

function renderLive(overrides: Partial<HookValue> = {}): HookValue {
  const hook = makeHook(overrides);
  hookRef.current = hook;
  render(
    <AuthProvider>
      <LanguageProvider>
        <CommunityHost onClose={() => {}} mode="firestore" />
      </LanguageProvider>
    </AuthProvider>,
  );
  return hook;
}

beforeEach(() => {
  localStorage.clear();
  hookRef.current = null;
});

describe('CommunityHost live Firestore wiring', () => {
  it('renders the live banner, real doctor badge, and moderation queue', () => {
    renderLive({
      state: stateWith({
        posts: [
          post({
            id: 'post-1',
            authorId: 'doc-1',
            authorRole: 'verified_doctor',
            authorHandle: 'Dr. Test',
          }),
          post({
            id: 'post-2',
            status: 'pending',
            title: 'ami morte chai right now',
            safetyFlags: ['crisis'],
          }),
        ],
        reports: [report('post-2')],
        doctorBadges: { 'doc-1': doctorBadge() },
      }),
    });

    expect(screen.getByText(/Live community · signed in/)).toBeInTheDocument();
    expect(screen.getByText('Verified Dr')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Moderation/i }));
    expect(screen.getByText('ami morte chai right now')).toBeInTheDocument();
    expect(screen.getByText(/1 open reports/)).toBeInTheDocument();
    expect(
      screen.getByText(/crisis-risk — held for review/),
    ).toBeInTheDocument();
  });

  it('routes approve and resolve actions through the live data layer', () => {
    const hook = renderLive({
      state: stateWith({
        posts: [post({ id: 'post-1', status: 'pending', title: 'Held post' })],
        reports: [report('post-1')],
      }),
    });

    fireEvent.click(screen.getByRole('tab', { name: /Moderation/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect(hook.actions.moderatePost).toHaveBeenCalledWith(
      'post-1',
      'approve',
      'approve via moderation queue',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Resolve' }));
    expect(hook.actions.resolveReport).toHaveBeenCalledWith('report-1');
  });

  it('routes votes and reports through the live data layer', () => {
    const hook = renderLive({
      uid: 'member-2',
      role: 'member',
      isModerator: false,
      state: stateWith({ posts: [post({ id: 'post-1' })] }),
    });

    fireEvent.click(screen.getAllByRole('button', { name: /Upvote post/i })[0]);
    expect(hook.actions.vote).toHaveBeenCalledWith(
      'post',
      'post-1',
      'post-1',
      1,
      undefined,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Report' }));
    fireEvent.click(screen.getByRole('button', { name: /Submit report/i }));
    expect(hook.actions.report).toHaveBeenCalledWith(
      'post',
      'post-1',
      'post-1',
      'medical-advice',
      '',
    );
  });

  it('lets the owner admin verify a doctor badge from the live tab', () => {
    const hook = renderLive({
      role: 'admin',
      isAdmin: true,
      state: stateWith({ doctorBadges: { 'doc-1': doctorBadge() } }),
    });

    fireEvent.click(screen.getByRole('tab', { name: /Doctor badge/i }));
    expect(screen.getByText('Dr. Test')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Member UID'), {
      target: { value: 'doc-2' },
    });
    fireEvent.change(screen.getByLabelText('Display name'), {
      target: { value: 'Dr. New' },
    });
    fireEvent.change(screen.getByLabelText('Specialty'), {
      target: { value: 'General practice' },
    });
    fireEvent.change(screen.getByLabelText('Registry label'), {
      target: { value: 'BMDC-9' },
    });
    const verifyButtons = screen.getAllByRole('button', {
      name: 'Verify badge',
    });
    fireEvent.click(verifyButtons[verifyButtons.length - 1]);

    expect(hook.actions.setDoctorBadge).toHaveBeenCalledWith(
      expect.objectContaining({
        uid: 'doc-2',
        displayName: 'Dr. New',
        specialty: 'General practice',
        registryLabel: 'BMDC-9',
        status: 'verified',
      }),
    );
  });

  it('disables writes until the email is verified', () => {
    renderLive({
      role: 'member',
      isModerator: false,
      canWrite: false,
      state: stateWith({ posts: [post()] }),
    });

    expect(
      screen.getByText('Verify your email to post, vote, or report'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /New post/i })).toBeDisabled();
    expect(
      screen.getAllByRole('button', { name: /Upvote post/i })[0],
    ).toBeDisabled();
  });

  it('surfaces live stream errors and loading state', () => {
    renderLive({ error: 'stream-failed' });
    expect(screen.getByRole('alert')).toHaveTextContent(/could not load/i);
  });

  it('shows a loading banner while the first snapshot arrives', () => {
    renderLive({ loading: true });
    expect(screen.getByText(/Loading the live community/i)).toBeInTheDocument();
  });
});

describe('CommunityHost live adapter wiring (integration)', () => {
  it('never shows the preview role switcher in live mode', () => {
    renderLive({ role: 'member', isModerator: false, uid: 'member-1' });
    expect(screen.queryByText(/Preview role/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Switch to Moderator preview/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Switch to Admin preview/i }),
    ).not.toBeInTheDocument();
  });

  it('shows the live restriction banner from myRestriction', () => {
    renderLive({
      role: 'member',
      isModerator: false,
      uid: 'member-1',
      myRestriction: {
        uid: 'member-1',
        kind: 'muted',
        status: 'active',
        reason: 'spam links',
        createdBy: 'admin-1',
        createdAt: 1,
        updatedAt: 1,
        expiresAt: 0,
      },
    });
    expect(
      screen.getByText('Your community account is muted.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/spam links/)).toBeInTheDocument();
  });

  it('ignores expired or revoked restrictions', () => {
    renderLive({
      role: 'member',
      isModerator: false,
      uid: 'member-1',
      myRestriction: {
        uid: 'member-1',
        kind: 'banned',
        status: 'active',
        reason: 'old',
        createdBy: 'admin-1',
        createdAt: 1,
        updatedAt: 1,
        expiresAt: Date.now() - 1000,
      },
    });
    expect(
      screen.queryByText('Your community account is banned.'),
    ).not.toBeInTheDocument();
  });

  it('shows posting-paused from public settings', () => {
    renderLive({
      role: 'member',
      isModerator: false,
      uid: 'member-1',
      publicSettings: {
        postingPaused: true,
        preModeration: false,
        updatedAt: 1,
      },
    });
    expect(
      screen.getByText(/Posting is paused by the moderators right now/),
    ).toBeInTheDocument();
  });

  it('toggles saved posts through save/unsave based on live saves', () => {
    const hook = renderLive({
      role: 'member',
      isModerator: false,
      uid: 'member-2',
      saves: [],
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(hook.actions.savePost).toHaveBeenCalledWith('post-1');
    expect(hook.actions.unsavePost).not.toHaveBeenCalled();
  });

  it('unsaves when the post is already in live saves', () => {
    const hook = renderLive({
      role: 'member',
      isModerator: false,
      uid: 'member-2',
      saves: [
        {
          id: 'member-2_post-1',
          uid: 'member-2',
          postId: 'post-1',
          createdAt: 1,
        },
      ],
    });
    expect(screen.getByText(/Saved \(1\)/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Saved' }));
    expect(hook.actions.unsavePost).toHaveBeenCalledWith('post-1');
  });

  it('only moderators see live hard-delete; authors do not', () => {
    renderLive({
      role: 'member',
      isModerator: false,
      uid: 'member-1',
      state: stateWith({ posts: [post({ authorId: 'member-1' })] }),
    });
    expect(
      screen.queryByRole('button', { name: 'Delete' }),
    ).not.toBeInTheDocument();
  });

  it('moderators see live hard-delete', () => {
    renderLive({ role: 'moderator', isModerator: true, uid: 'mod-1' });
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });
});
