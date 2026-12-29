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
    actions: {
      createPost: vi.fn().mockResolvedValue({ id: 'new-post', held: false }),
      addComment: vi.fn().mockResolvedValue({ id: 'new-comment', held: false }),
      vote: vi.fn().mockResolvedValue(undefined),
      report: vi.fn().mockResolvedValue({ duplicate: false }),
      moderatePost: vi.fn().mockResolvedValue(undefined),
      moderateComment: vi.fn().mockResolvedValue(undefined),
      deletePost: vi.fn().mockResolvedValue(undefined),
      deleteComment: vi.fn().mockResolvedValue(undefined),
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

    expect(screen.getByText('Live community')).toBeInTheDocument();
    expect(screen.getByText('Verified Dr')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Moderation/i }));
    expect(screen.getByText('ami morte chai right now')).toBeInTheDocument();
    expect(screen.getByText(/1 open reports/)).toBeInTheDocument();
    expect(screen.getByText(/crisis-risk — held for review/)).toBeInTheDocument();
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
    const verifyButtons = screen.getAllByRole('button', { name: 'Verify badge' });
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
