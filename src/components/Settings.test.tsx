import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { User } from 'firebase/auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Settings from './Settings';
import { getUserDoc, setUserDoc } from '../lib/db';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { uid: 'user-1', email: 'test@example.com', displayName: 'Abid' } as User,
    logOut: vi.fn(),
    updateNickname: vi.fn(),
  }),
}));

vi.mock('../context/AppearanceContext', () => ({
  useAppearance: () => ({
    theme: 'warm',
    fontSize: 'normal',
    setTheme: vi.fn(),
    setFontSize: vi.fn(),
  }),
}));

vi.mock('../hooks/useSyncedSettings', () => ({
  clearSyncedSettings: vi.fn(),
  getStoredKey: () => '',
  getStoredModel: () => '',
  pushSyncedSettings: vi.fn(),
  setSyncPref: vi.fn(),
  useSyncedSettings: () => ({ enabled: false, error: '' }),
}));

vi.mock('../lib/db', () => ({
  exportUserData: vi.fn(),
  getUserDoc: vi.fn(),
  setUserDoc: vi.fn(),
  wipeUserData: vi.fn(),
}));

describe('Settings trusted contacts, messages, and safety plan UX', () => {
  beforeEach(() => {
    vi.mocked(getUserDoc).mockResolvedValue(null);
    vi.mocked(setUserDoc).mockReset();
    vi.mocked(setUserDoc).mockResolvedValue(undefined as never);
  });

  it('adds, edits, and removes trusted contacts with personal messages and strips undefined fields', async () => {
    render(<Settings />);

    fireEvent.change(screen.getByLabelText('Trusted contact name'), {
      target: { value: 'Mother' },
    });
    fireEvent.change(screen.getByLabelText('Trusted contact phone'), {
      target: { value: '01747470294' },
    });
    fireEvent.change(screen.getByLabelText('Personal message for this trusted person'), {
      target: { value: 'Amma, please call me when free.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add trusted contact' }));

    expect((await screen.findAllByText('Mother')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Amma, please call me when free.')).toBeInTheDocument();

    expect(setUserDoc).toHaveBeenCalledWith(
      'user-1',
      'settings',
      'trustedContacts',
      expect.objectContaining({
        contacts: [
          expect.objectContaining({
            name: 'Mother',
            phone: '01747470294',
            message: 'Amma, please call me when free.',
          }),
        ],
      }),
    );

    const savedPayload = vi.mocked(setUserDoc).mock.calls[0][3] as {
      contacts: Record<string, unknown>[];
    };
    expect('email' in savedPayload.contacts[0]).toBe(false);
    expect('relation' in savedPayload.contacts[0]).toBe(false);

    // Edit existing contact
    fireEvent.click(screen.getByRole('button', { name: 'Edit trusted contact Mother' }));
    fireEvent.change(screen.getByLabelText('Trusted contact relation'), {
      target: { value: 'Guardian' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save contact changes' }));
    expect(await screen.findByText('Guardian')).toBeInTheDocument();

    // Remove contact
    fireEvent.click(screen.getByRole('button', { name: 'Remove trusted contact Mother' }));
    await waitFor(() => {
      expect(screen.queryByText('Mother')).not.toBeInTheDocument();
    });
  });

  it('adds and removes custom outreach messages and safety plan steps', async () => {
    render(<Settings />);

    // Custom support message add + remove
    fireEvent.change(screen.getByLabelText('Custom message label'), {
      target: { value: 'Calm walk' },
    });
    fireEvent.change(screen.getByLabelText('Custom message text'), {
      target: { value: 'Can you walk with me or talk for 5 minutes?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add message template' }));

    expect(await screen.findByText('Calm walk')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remove saved message Calm walk' }));
    await waitFor(() => {
      expect(screen.queryByText('Calm walk')).not.toBeInTheDocument();
    });

    // Safety plan step add + remove + clear entire plan
    fireEvent.change(screen.getByLabelText('Add a coping step'), {
      target: { value: 'Splash cool water on my face' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add step' }));

    expect(await screen.findByText('Splash cool water on my face')).toBeInTheDocument();
    expect(setUserDoc).toHaveBeenCalledWith(
      'user-1',
      'plans',
      'safety-plan',
      expect.objectContaining({
        title: 'Safety plan',
        body: JSON.stringify({
          steps: '1. Splash cool water on my face',
          contacts: '',
          emergency: '',
        }),
      }),
    );

    // Clear entire safety plan
    fireEvent.click(screen.getByRole('button', { name: 'Remove entire safety plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, clear safety plan' }));
    await waitFor(() => {
      expect(screen.queryByText('Splash cool water on my face')).not.toBeInTheDocument();
    });
  });
});
