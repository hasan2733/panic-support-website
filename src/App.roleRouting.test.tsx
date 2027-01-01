import { render, screen } from '@testing-library/react';
import type { User } from 'firebase/auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { useAuth } from './context/AuthContext';
import type { RoleProfile, UserRole } from './lib/roleProfile';

vi.mock('./context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: import('react').ReactNode }) =>
    children,
  useAuth: vi.fn(),
}));
vi.mock('./context/AppearanceContext', () => {
  const appearance = () => ({
    theme: 'day',
    fontSize: 'normal',
    accent: 'sage',
    readingSpacing: 'default',
    setTheme: vi.fn(),
    setFontSize: vi.fn(),
    setAccent: vi.fn(),
    setReadingSpacing: vi.fn(),
    lowStimulation: false,
    setLowStimulation: vi.fn(),
  });
  return {
    AppearanceProvider: ({
      children,
    }: {
      children: import('react').ReactNode;
    }) => children,
    useAppearance: appearance,
    useAppearanceOptional: appearance,
  };
});
vi.mock('./components/Dashboard', () => ({
  default: () => <h1>Patient dashboard</h1>,
}));
vi.mock('./components/RoleHome', () => ({
  default: ({ profile }: { profile: RoleProfile }) => (
    <h1>
      {profile.role} home ({profile.verificationStatus})
    </h1>
  ),
}));
vi.mock('./components/EpisodeTracker', () => ({ default: () => null }));
vi.mock('./components/FaithCorner', () => ({ default: () => null }));
vi.mock('./components/LearningLibrary', () => ({ default: () => null }));
vi.mock('./components/PracticeStudio', () => ({ default: () => null }));
vi.mock('./components/Settings', () => ({ default: () => null }));
vi.mock('./components/ThoughtJournal', () => ({ default: () => null }));
vi.mock('./components/AIChat', () => ({ default: () => null }));
vi.mock('./components/EmergencyMap', () => ({ EmergencyMap: () => null }));
vi.mock('./components/EmergencyNotification', () => ({
  EmergencyNotification: () => null,
}));
vi.mock('./hooks/useCollection', () => ({
  useCollection: () => ({ items: [], loading: false, error: '' }),
}));
vi.mock('./hooks/useSiteContent', () => ({
  useSiteContent: () => ({ items: [], loading: false }),
}));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(() => ({})),
  query: vi.fn(() => ({})),
  where: vi.fn(() => ({})),
  onSnapshot: vi.fn(() => () => {}),
}));
vi.mock('./lib/firestore', () => ({ db: {} }));
vi.mock('./lib/adminSync', () => ({ syncOwnDirectorySummary: vi.fn() }));
vi.mock('./lib/pinLock', () => ({
  PIN_LOCK_EVENT: 'psw-pin-lock',
  clearPin: vi.fn(),
  hasPin: () => false,
  isPinIdleExpired: () => false,
  isUnlockedForSession: () => true,
  lockNow: vi.fn(),
  markUnlocked: vi.fn(),
  touchPinActivity: vi.fn(),
}));
vi.mock('./lib/db', () => ({
  addItem: vi.fn(),
  getUserDoc: vi.fn().mockResolvedValue(null),
  setUserDoc: vi.fn().mockResolvedValue(undefined),
}));

function profile(role: UserRole): RoleProfile {
  return {
    uid: 'test-user',
    role,
    verificationStatus: role === 'patient' ? 'not_required' : 'pending',
    displayName: 'Test User',
    specialty: role === 'patient' ? '' : 'Psychiatry',
    qualification: role === 'patient' ? '' : 'MBBS',
    createdAt: 1000,
    updatedAt: 1000,
  };
}

function setAuth(role: UserRole | null) {
  vi.mocked(useAuth).mockReturnValue({
    user:
      role === null
        ? null
        : ({
            uid: 'test-user',
            displayName: 'Test User',
            email: 'test@example.com',
            emailVerified: true,
            providerData: [{ providerId: 'password' }],
            getIdToken: async () => 'token',
          } as unknown as User),
    loading: false,
    authError: null,
    roleProfile: role === null ? null : profile(role),
    roleLoading: false,
    updateRoleProfile: async () => {},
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
}

describe('App role routing', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/');
    localStorage.clear();
    sessionStorage.clear();
  });

  it('patient lands on the existing Dashboard at the plain root', async () => {
    setAuth('patient');
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: /patient dashboard/i }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('');
  });

  it('doctor lands on the doctor home at #/doctor', async () => {
    setAuth('doctor');
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: /doctor home \(pending\)/i }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('#/doctor');
  });

  it('psychologist lands on the psychologist home at #/psychologist', async () => {
    setAuth('psychologist');
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: /psychologist home/i }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('#/psychologist');
  });

  it('wrong-role deep link redirects a patient to their own home with a message', async () => {
    window.history.replaceState({}, '', '/#/doctor');
    setAuth('patient');
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: /patient dashboard/i }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('');
    expect(
      screen.getByText(/that link was for the doctor home/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/signed in as a patient/i)).toBeInTheDocument();
  });

  it('wrong-role deep link redirects a doctor to #/doctor with a message', async () => {
    window.history.replaceState({}, '', '/#/psychologist');
    setAuth('doctor');
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: /doctor home/i }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe('#/doctor');
    expect(
      screen.getByText(/that link was for the psychologist home/i),
    ).toBeInTheDocument();
  });

  it('guest is unchanged by a role deep link (guest shell, patient dashboard)', async () => {
    window.history.replaceState({}, '', '/#/doctor');
    localStorage.setItem('psw_guest_mode', '1');
    setAuth(null);
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: /patient dashboard/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/that link was for/i)).not.toBeInTheDocument();
  });
});
