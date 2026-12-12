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
  deleteSiteContentItem,
  listAdminUsers,
  listSiteContent,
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
}));

const AUTHORIZED_ADMIN_USER = {
  uid: 'admin-uid',
  email: 'hasan.tng33@gmail.com',
  emailVerified: true,
  displayName: 'Abid Hasan',
  providerData: [{ providerId: 'github.com' }],
} as unknown as User;

describe('Admin helpers & secret route guards', () => {
  it('recognizes /admin and #/admin paths only', () => {
    expect(isAdminLocation({ pathname: '/admin', hash: '' })).toBe(true);
    expect(isAdminLocation({ pathname: '/admin/', hash: '' })).toBe(true);
    expect(isAdminLocation({ pathname: '/', hash: '#/admin' })).toBe(true);
    expect(isAdminLocation({ pathname: '/settings', hash: '' })).toBe(false);
  });

  it('authorizes strictly verified owner GitHub account only', () => {
    expect(isAuthorizedAdmin(AUTHORIZED_ADMIN_USER)).toBe(true);
    expect(
      isAuthorizedAdmin({
        ...AUTHORIZED_ADMIN_USER,
        providerData: [{ providerId: 'password' }] as User['providerData'],
      }),
    ).toBe(false);
    expect(
      isAuthorizedAdmin({
        ...AUTHORIZED_ADMIN_USER,
        email: 'other@example.com',
      }),
    ).toBe(false);
    expect(
      isAuthorizedAdmin({
        ...AUTHORIZED_ADMIN_USER,
        emailVerified: false,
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
    vi.mocked(listAdminUsers).mockResolvedValue([
      {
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
      },
    ]);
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

  it('shows GitHub sign-in gate when signed out and denies non-owner sessions', () => {
    const signInWithGithub = vi.fn().mockResolvedValue(undefined);
    vi.mocked(useAuth).mockReturnValue({
      user: null,
      loading: false,
      authError: null,
      signUp: async () => {},
      signIn: async () => {},
      signInWithGithub,
      logOut: async () => {},
      resetPassword: async () => {},
      updateNickname: async () => {},
    });

    const onExit = vi.fn();
    const { rerender } = render(<AdminConsole onExit={onExit} />);

    expect(screen.getByRole('heading', { name: 'Secret Admin Access' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Continue with GitHub' }));
    expect(signInWithGithub).toHaveBeenCalledTimes(1);
    expect(listAdminUsers).not.toHaveBeenCalled();

    // Signed in as non-owner GitHub account
    vi.mocked(useAuth).mockReturnValue({
      user: {
        uid: 'stranger',
        email: 'stranger@example.com',
        emailVerified: true,
        providerData: [{ providerId: 'github.com' }],
      } as unknown as User,
      loading: false,
      authError: null,
      signUp: async () => {},
      signIn: async () => {},
      signInWithGithub,
      logOut: async () => {},
      resetPassword: async () => {},
      updateNickname: async () => {},
    });
    rerender(<AdminConsole onExit={onExit} />);
    expect(screen.getByText(/Access denied for current session/i)).toBeInTheDocument();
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
      logOut: async () => {},
      resetPassword: async () => {},
      updateNickname: async () => {},
    });

    render(<AdminConsole onExit={() => {}} />);

    expect(await screen.findByRole('heading', { name: 'Admin Console' })).toBeInTheDocument();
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
});
