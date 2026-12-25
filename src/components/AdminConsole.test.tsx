import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { User } from 'firebase/auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminConsole from './AdminConsole';
import { useAuth } from '../context/AuthContext';
import {
  computeAdminOverview,
  isAdminLocation,
  isAuthorizedAdmin,
  sanitizeHttpUrl,
} from '../lib/admin';
import {
  appointModerator,
  deleteSiteContentItem,
  listAdminUsers,
  listModerators,
  listSiteContent,
  removeModerator,
  resolveAdminRole,
  saveSiteContentItem,
  syncOwnDirectorySummary,
} from '../lib/adminSync';

vi.mock('../context/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../lib/adminSync', () => ({
  syncOwnDirectorySummary: vi.fn().mockResolvedValue(undefined),
  listAdminUsers: vi.fn(),
  listSiteContent: vi.fn(),
  saveSiteContentItem: vi.fn(),
  deleteSiteContentItem: vi.fn(),
  deleteAdminUserSummary: vi.fn(),
  listModerators: vi.fn(),
  appointModerator: vi.fn(),
  removeModerator: vi.fn(),
  checkOwnModeratorStatus: vi.fn().mockResolvedValue(false),
  resolveAdminRole: vi.fn(),
}));

const AUTHORIZED_ADMIN_USER = {
  uid: 'admin-uid',
  email: 'hasan.tng33@gmail.com',
  emailVerified: true,
  displayName: 'Abid Hasan',
  providerData: [{ providerId: 'github.com', uid: '155909255' }],
} as unknown as User;

const MODERATOR_USER = {
  uid: 'mod-uid',
  email: 'mod@example.com',
  emailVerified: true,
  displayName: 'Mina Moderator',
  providerData: [{ providerId: 'password', uid: 'mod@example.com' }],
} as unknown as User;

function makeAuth(user: User | null) {
  return {
    user,
    loading: false,
    authError: null,
    signUp: async () => {},
    signIn: async () => {},
    signInWithGithub: async () => {},
    signInWithGithubRedirect: async () => {},
    signInWithGoogle: async () => {},
    sendVerificationEmail: async () => {},
    reloadUser: async () => {},
    logOut: async () => {},
    resetPassword: async () => {},
    updateNickname: async () => {},
    deleteAccount: async () => {},
  };
}

const SARA_ENTRY = {
  uid: 'u1',
  displayName: 'Sara',
  email: 'sara@example.com',
  provider: 'password',
  createdAt: 1_700_000_000_000,
  lastActiveAt: 1_700_100_000_000,
  stats: {
    episodes: 1,
    thoughtRecords: 2,
    practiceSessions: 6,
    moodLogs: 4,
    sleepLogs: 3,
    faithNotes: 1,
    reflections: 0,
  },
};

describe('Admin helpers & secret route guards', () => {
  it('recognizes /admin and #/admin paths only', () => {
    expect(isAdminLocation({ pathname: '/admin', hash: '' })).toBe(true);
    expect(isAdminLocation({ pathname: '/admin/', hash: '' })).toBe(true);
    expect(isAdminLocation({ pathname: '/', hash: '#/admin' })).toBe(true);
    expect(isAdminLocation({ pathname: '/settings', hash: '' })).toBe(false);
  });

  it('authorizes owner by GitHub numeric UID (even with private email) or verified owner Firebase email only', () => {
    expect(isAuthorizedAdmin(AUTHORIZED_ADMIN_USER)).toBe(true);
    // GitHub owner even if GitHub uses a private noreply email
    expect(
      isAuthorizedAdmin({
        ...AUTHORIZED_ADMIN_USER,
        email: '155909255+hasan2733@users.noreply.github.com',
        emailVerified: false,
      }),
    ).toBe(true);
    // Verified Firebase Email/Password owner account
    expect(
      isAuthorizedAdmin({
        ...AUTHORIZED_ADMIN_USER,
        providerData: [{ providerId: 'password', uid: 'hasan.tng33@gmail.com' }] as User['providerData'],
      }),
    ).toBe(true);
    // Unverified Email/Password account cannot bypass
    expect(
      isAuthorizedAdmin({
        ...AUTHORIZED_ADMIN_USER,
        emailVerified: false,
        providerData: [{ providerId: 'password', uid: 'hasan.tng33@gmail.com' }] as User['providerData'],
      }),
    ).toBe(false);
    // Different GitHub user cannot enter
    expect(
      isAuthorizedAdmin({
        ...AUTHORIZED_ADMIN_USER,
        email: 'other@example.com',
        providerData: [{ providerId: 'github.com', uid: '999999999' }] as User['providerData'],
      }),
    ).toBe(false);
    expect(isAuthorizedAdmin(null)).toBe(false);
  });

  it('sanitizes links and computes overview totals', () => {
    expect(sanitizeHttpUrl('javascript:alert(1)')).toBe('');
    expect(sanitizeHttpUrl('https://quran.com/94')).toBe('https://quran.com/94');

    const now = 1_700_000_000_000;
    const summary = computeAdminOverview(
      [
        {
          uid: 'u1',
          displayName: 'Alice',
          email: 'alice@example.com',
          provider: 'password',
          createdAt: now - 10 * 86_400_000,
          lastActiveAt: now - 3_600_000,
          stats: {
            episodes: 2,
            thoughtRecords: 4,
            practiceSessions: 5,
            moodLogs: 3,
            sleepLogs: 2,
            faithNotes: 1,
            reflections: 1,
          },
        },
      ],
      [
        {
          id: 'n1',
          section: 'practice',
          title: 'Breathing update',
          subtitle: '',
          body: 'In 4 out 6',
          reference: '',
          sourceUrl: '',
          published: true,
          createdAt: now,
          updatedAt: now,
          updatedBy: 'admin-uid',
        },
      ],
      now,
    );

    expect(summary.totalUsers).toBe(1);
    expect(summary.activeLast24h).toBe(1);
    expect(summary.totalPractices).toBe(5);
    expect(summary.totalEpisodes).toBe(2);
    expect(summary.publishedNotes).toBe(1);
    expect(summary.notesBySection.practice).toBe(1);
  });
});

describe('AdminConsole UI & security gate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.removeItem('psw_language');
    vi.mocked(resolveAdminRole).mockImplementation(async (user) =>
      isAuthorizedAdmin(user) ? 'admin' : 'none',
    );
    vi.mocked(listModerators).mockResolvedValue([]);
    vi.mocked(appointModerator).mockImplementation(
      async (email, appointedBy, opts) => ({
        email,
        uid: opts?.uid ?? '',
        displayName: opts?.displayName ?? '',
        appointedBy,
        appointedAt: 1_700_100_000_000,
      }),
    );
    vi.mocked(removeModerator).mockResolvedValue(undefined);
    vi.mocked(listAdminUsers).mockResolvedValue([SARA_ENTRY]);
    vi.mocked(listSiteContent).mockResolvedValue([]);
    vi.mocked(saveSiteContentItem).mockResolvedValue({
      id: 'practice-1',
      section: 'practice',
      title: 'Calm walk',
      subtitle: 'Fresh note',
      body: 'Step into cool air.',
      reference: '5 min',
      sourceUrl: '',
      published: true,
      createdAt: 1_700_100_000_000,
      updatedAt: 1_700_100_000_000,
      updatedBy: 'admin-uid',
    });
    vi.mocked(deleteSiteContentItem).mockResolvedValue(undefined);
  });

  it('never flashes owner email on gate and denies non-owner sessions', async () => {
    const signInWithGithub = vi.fn().mockResolvedValue(undefined);
    const makeAuthMock = (user: User | null) => ({
      user,
      loading: false,
      authError: null,
      signUp: async () => {},
      signIn: async () => {},
      signInWithGithub,
      signInWithGithubRedirect: async () => {},
    signInWithGoogle: async () => {},
      sendVerificationEmail: async () => {},
      reloadUser: async () => {},
      logOut: async () => {},
      resetPassword: async () => {},
      updateNickname: async () => {},
      deleteAccount: async () => {},
    });

    vi.mocked(useAuth).mockReturnValue(makeAuthMock(null));
    const onExit = vi.fn();
    const { rerender, container } = render(<AdminConsole onExit={onExit} />);

    expect(screen.getByRole('heading', { name: 'Secret Admin Access' })).toBeInTheDocument();
    expect(
      screen.getByText(/Moderators sign in with the verified email the admin appointed/i),
    ).toBeInTheDocument();
    expect(container.textContent).not.toContain('hasan.tng33@gmail.com');

    fireEvent.click(screen.getByRole('button', { name: 'Continue with GitHub' }));
    await waitFor(() => expect(signInWithGithub).toHaveBeenCalledTimes(1));
    expect(listAdminUsers).not.toHaveBeenCalled();

    // Signed in as non-owner GitHub account (email must not flash either)
    vi.mocked(useAuth).mockReturnValue(
      makeAuthMock({
        uid: 'stranger',
        email: 'stranger@example.com',
        emailVerified: true,
        providerData: [{ providerId: 'github.com', uid: '999999' }],
      } as unknown as User),
    );
    rerender(<AdminConsole onExit={onExit} />);
    expect(
      await screen.findByText(/Access denied for current session/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/not an admin or moderator yet/i),
    ).toBeInTheDocument();
    expect(container.textContent).not.toContain('stranger@example.com');
    expect(container.textContent).not.toContain('hasan.tng33@gmail.com');
    expect(listAdminUsers).not.toHaveBeenCalled();
  });

  it('loads users, displays statistics, and publishes + deletes site content notes when authorized', async () => {
    vi.mocked(useAuth).mockReturnValue({
      user: AUTHORIZED_ADMIN_USER,
      loading: false,
      authError: null,
      signUp: async () => {},
      signIn: async () => {},
      signInWithGithub: async () => {},
      signInWithGithubRedirect: async () => {},
    signInWithGoogle: async () => {},
      sendVerificationEmail: async () => {},
      reloadUser: async () => {},
      logOut: async () => {},
      resetPassword: async () => {},
      updateNickname: async () => {},
      deleteAccount: async () => {},
    });

    render(<AdminConsole onExit={() => {}} />);

    expect(await screen.findByRole('heading', { name: 'Admin Console' })).toBeInTheDocument();
    expect(screen.getByLabelText('Your role: Admin')).toBeInTheDocument();
    await waitFor(() => expect(syncOwnDirectorySummary).toHaveBeenCalled());

    // Switch to Users tab
    fireEvent.click(screen.getByRole('tab', { name: /Users \(1\)/i }));
    expect(await screen.findByText('Sara')).toBeInTheDocument();
    expect(screen.getByText('sara@example.com')).toBeInTheDocument();
    expect(screen.getByText('Practices: 6')).toBeInTheDocument();

    // Switch to Notes & updates tab, publish a note, then delete it
    fireEvent.click(screen.getByRole('tab', { name: /Notes & updates/i }));
    fireEvent.change(screen.getByLabelText('Note title'), {
      target: { value: 'Calm walk' },
    });
    fireEvent.change(screen.getByLabelText('Note content'), {
      target: { value: 'Step into cool air.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Publish note' }));

    expect(await screen.findByText('Calm walk')).toBeInTheDocument();
    expect(saveSiteContentItem).toHaveBeenCalledWith(
      'admin-uid',
      expect.objectContaining({
        section: 'practice',
        title: 'Calm walk',
        body: 'Step into cool air.',
        published: true,
      }),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm delete' }));
    await waitFor(() => {
      expect(screen.queryByText('Calm walk')).not.toBeInTheDocument();
    });
  });
  it('admin sees moderators section and can appoint, reject duplicates/owner, and remove', async () => {
    vi.mocked(listModerators).mockResolvedValue([
      {
        email: 'mod@example.com',
        uid: 'mod-uid',
        displayName: 'Mina Moderator',
        appointedBy: 'admin-uid',
        appointedAt: 1_700_000_000_000,
      },
    ]);
    vi.mocked(useAuth).mockReturnValue(makeAuth(AUTHORIZED_ADMIN_USER));
    render(<AdminConsole onExit={() => {}} />);
    expect(
      await screen.findByRole('heading', { name: 'Admin Console' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Moderators \(1\)/i }));
    expect(await screen.findByText('Mina Moderator')).toBeInTheDocument();
    expect(screen.getByText('mod@example.com')).toBeInTheDocument();

    const emailInput = screen.getByLabelText('Moderator email');

    // Duplicate and owner emails are explained in plain language.
    fireEvent.change(emailInput, { target: { value: ' MOD@example.com ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Appoint moderator' }));
    expect(
      await screen.findByText(/mod@example\.com is already a moderator/i),
    ).toBeInTheDocument();
    expect(appointModerator).not.toHaveBeenCalled();

    fireEvent.change(emailInput, {
      target: { value: 'hasan.tng33@gmail.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Appoint moderator' }));
    expect(
      await screen.findByText(/owner is already the admin/i),
    ).toBeInTheDocument();
    expect(appointModerator).not.toHaveBeenCalled();

    // Malformed email (valid HTML email shape, no dotted domain).
    fireEvent.change(emailInput, { target: { value: 'a@b' } });
    fireEvent.click(screen.getByRole('button', { name: 'Appoint moderator' }));
    expect(
      await screen.findByText(/Enter a valid email address/i),
    ).toBeInTheDocument();
    expect(appointModerator).not.toHaveBeenCalled();

    // Successful appoint by email.
    fireEvent.change(emailInput, { target: { value: 'New@Example.com' } });
    fireEvent.click(screen.getByRole('button', { name: 'Appoint moderator' }));
    await waitFor(() =>
      expect(appointModerator).toHaveBeenCalledWith(
        'new@example.com',
        'admin-uid',
      ),
    );
    expect(
      await screen.findByText(/new@example\.com is now a moderator/i),
    ).toBeInTheDocument();
    expect(screen.getAllByText('new@example.com').length).toBeGreaterThan(0);

    // Remove with an accessible confirm dialog.
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove mod@example.com' }),
    );
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm remove' }));
    await waitFor(() =>
      expect(removeModerator).toHaveBeenCalledWith('mod@example.com'),
    );
    await waitFor(() =>
      expect(screen.queryByText('Mina Moderator')).not.toBeInTheDocument(),
    );
  });

  it('admin can appoint a moderator from the user directory', async () => {
    vi.mocked(useAuth).mockReturnValue(makeAuth(AUTHORIZED_ADMIN_USER));
    render(<AdminConsole onExit={() => {}} />);
    expect(
      await screen.findByRole('heading', { name: 'Admin Console' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Users \(1\)/i }));
    expect(await screen.findByText('Sara')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Appoint as moderator' }),
    );
    await waitFor(() =>
      expect(appointModerator).toHaveBeenCalledWith(
        'sara@example.com',
        'admin-uid',
        { uid: 'u1', displayName: 'Sara' },
      ),
    );
    expect(
      await screen.findByText(/sara@example\.com is now a moderator/i),
    ).toBeInTheDocument();
    // Moderator badge now shows on her directory entry and the appoint
    // button is gone.
    expect(screen.getAllByText('Moderator').length).toBeGreaterThan(0);
    expect(
      screen.queryByRole('button', { name: 'Appoint as moderator' }),
    ).not.toBeInTheDocument();
  });

  it('moderator sees badge, read-only directory, no moderator management, but can edit content', async () => {
    vi.mocked(resolveAdminRole).mockResolvedValue('moderator');
    vi.mocked(listSiteContent).mockResolvedValue([
      {
        id: 'n1',
        section: 'practice',
        title: 'Breathing update',
        subtitle: '',
        body: 'In 4 out 6',
        reference: '',
        sourceUrl: '',
        published: true,
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_100_000_000,
        updatedBy: 'admin-uid',
      },
    ]);
    vi.mocked(useAuth).mockReturnValue(makeAuth(MODERATOR_USER));
    render(<AdminConsole onExit={() => {}} />);

    expect(
      await screen.findByRole('heading', { name: 'Admin Console' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Your role: Moderator')).toBeInTheDocument();
    expect(listModerators).not.toHaveBeenCalled();

    // Directory is read-only: no delete, no appoint.
    fireEvent.click(
      await screen.findByRole('tab', { name: /Users \(1\)/i }),
    );
    expect(await screen.findByText('Sara')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Remove entry' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Appoint as moderator' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Only the admin can remove/i)).toBeInTheDocument();

    // Moderators tab explains the limit and offers no controls.
    fireEvent.click(screen.getByRole('tab', { name: /^Moderators$/i }));
    expect(
      screen.getByText(/Moderators cannot manage moderators/i),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Moderator email')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Appoint moderator' }),
    ).not.toBeInTheDocument();

    // Content editing is allowed.
    fireEvent.click(screen.getByRole('tab', { name: /Notes & updates/i }));
    expect(await screen.findByText('Breathing update')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('Note title')).toHaveValue(
      'Breathing update',
    );
    fireEvent.change(screen.getByLabelText('Note title'), {
      target: { value: 'Calm walk' },
    });
    fireEvent.change(screen.getByLabelText('Note content'), {
      target: { value: 'Step into cool air.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save note changes' }));
    await waitFor(() =>
      expect(saveSiteContentItem).toHaveBeenCalledWith(
        'mod-uid',
        expect.objectContaining({ title: 'Calm walk' }),
      ),
    );
  });

  it('shows the rules banner to the owner without blocking the console when moderator rules are unpublished', async () => {
    vi.mocked(listModerators).mockRejectedValue(
      Object.assign(new Error('Missing or insufficient permissions.'), {
        code: 'permission-denied',
      }),
    );
    vi.mocked(useAuth).mockReturnValue(makeAuth(AUTHORIZED_ADMIN_USER));
    render(<AdminConsole onExit={() => {}} />);

    expect(
      await screen.findByText(
        /Moderator access needs the new Firestore rules published in Firebase Console/i,
      ),
    ).toBeInTheDocument();
    // Full console still works for the owner-admin.
    expect(screen.getByRole('heading', { name: 'Admin Console' })).toBeInTheDocument();
    expect(screen.getByLabelText('Your role: Admin')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /Users \(1\)/i }));
    expect(await screen.findByText('Sara')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Remove entry' }),
    ).toBeInTheDocument();
  });

  it('shows the rules banner on the gate when a moderator lookup is permission-denied', async () => {
    vi.mocked(resolveAdminRole).mockRejectedValue(
      Object.assign(new Error('Missing or insufficient permissions.'), {
        code: 'permission-denied',
      }),
    );
    vi.mocked(useAuth).mockReturnValue(makeAuth(MODERATOR_USER));
    render(<AdminConsole onExit={() => {}} />);

    expect(
      await screen.findByText(
        /Moderator access needs the new Firestore rules published in Firebase Console/i,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Secret Admin Access' }),
    ).toBeInTheDocument();
    expect(listAdminUsers).not.toHaveBeenCalled();
  });

  it('directory search, sort, expandable detail, and content filters work', async () => {
    vi.mocked(listAdminUsers).mockResolvedValue([
      SARA_ENTRY,
      {
        uid: 'u2',
        displayName: 'Karim',
        email: 'karim@example.com',
        provider: 'google.com',
        createdAt: 1_700_050_000_000,
        lastActiveAt: 1_700_200_000_000,
        stats: {
          episodes: 0,
          thoughtRecords: 0,
          practiceSessions: 1,
          moodLogs: 1,
          sleepLogs: 0,
          faithNotes: 0,
          reflections: 0,
        },
      },
    ]);
    vi.mocked(listSiteContent).mockResolvedValue([
      {
        id: 'n1',
        section: 'practice',
        title: 'Breathing update',
        subtitle: '',
        body: 'In 4 out 6',
        reference: '',
        sourceUrl: '',
        published: true,
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_100_000_000,
        updatedBy: 'admin-uid',
      },
      {
        id: 'n2',
        section: 'learning',
        title: 'Draft lesson',
        subtitle: '',
        body: 'Unfinished CBT summary',
        reference: '',
        sourceUrl: '',
        published: false,
        createdAt: 1_700_000_000_000,
        updatedAt: 1_700_100_000_000,
        updatedBy: 'admin-uid',
      },
    ]);
    vi.mocked(useAuth).mockReturnValue(makeAuth(AUTHORIZED_ADMIN_USER));
    render(<AdminConsole onExit={() => {}} />);
    expect(
      await screen.findByRole('heading', { name: 'Admin Console' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('tab', { name: /Users \(2\)/i }));
    expect(await screen.findByText('Karim')).toBeInTheDocument();
    expect(screen.getByText('Sara')).toBeInTheDocument();

    // Search narrows to one member.
    fireEvent.change(screen.getByPlaceholderText(/Search by name/i), {
      target: { value: 'karim@' },
    });
    await waitFor(() =>
      expect(screen.queryByText('Sara')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Karim')).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText(/Search by name/i), {
      target: { value: '' },
    });
    expect(await screen.findByText('Sara')).toBeInTheDocument();

    // Sort by name puts Karim before Sara; sort by activity reverses it.
    const names = () =>
      screen
        .getAllByRole('heading', { level: 3 })
        .map((h) => h.textContent)
        .filter((n) => n === 'Sara' || n === 'Karim');
    fireEvent.change(screen.getByLabelText('Sort users'), {
      target: { value: 'name' },
    });
    expect(names()).toEqual(['Karim', 'Sara']);
    fireEvent.change(screen.getByLabelText('Sort users'), {
      target: { value: 'activity' },
    });
    expect(names()).toEqual(['Sara', 'Karim']);

    // Expandable per-user detail.
    const showButtons = screen.getAllByRole('button', { name: 'Show details' });
    fireEvent.click(showButtons[0]);
    expect(screen.getByText('Sign-in provider')).toBeInTheDocument();
    expect(screen.getByText('User ID')).toBeInTheDocument();
    expect(screen.getByText('u1')).toBeInTheDocument();
    expect(screen.getByText('Reflections')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hide details' }));
    await waitFor(() =>
      expect(screen.queryByText('Sign-in provider')).not.toBeInTheDocument(),
    );

    // Content: text search + published/draft filter.
    fireEvent.click(screen.getByRole('tab', { name: /Notes & updates/i }));
    expect(await screen.findByText('Breathing update')).toBeInTheDocument();
    expect(screen.getByText('Draft lesson')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter by status'), {
      target: { value: 'draft' },
    });
    await waitFor(() =>
      expect(screen.queryByText('Breathing update')).not.toBeInTheDocument(),
    );
    expect(screen.getByText('Draft lesson')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Filter by status'), {
      target: { value: 'all' },
    });
    fireEvent.change(screen.getByLabelText('Search notes'), {
      target: { value: 'breathing' },
    });
    expect(await screen.findByText('Breathing update')).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText('Draft lesson')).not.toBeInTheDocument(),
    );
  });

  it('renders new moderator strings in Bangla when Bangla is selected', async () => {
    localStorage.setItem('psw_language', 'bn');
    vi.mocked(resolveAdminRole).mockResolvedValue('moderator');
    vi.mocked(useAuth).mockReturnValue(makeAuth(MODERATOR_USER));
    render(<AdminConsole onExit={() => {}} />);

    expect(
      await screen.findByRole('heading', { name: 'Admin Console' }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('আপনার ভূমিকা: মডারেটর')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'মডারেটর' }));
    expect(
      screen.getByText(/মডারেটররা মডারেটর পরিচালনা করতে পারেন না/),
    ).toBeInTheDocument();
  });

});
