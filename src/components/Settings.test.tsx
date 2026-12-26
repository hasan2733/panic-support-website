import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { User } from 'firebase/auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Settings from './Settings';
import {
  AppearanceProvider,
  useAppearance,
} from '../context/AppearanceContext';
import { IslamicComfortProvider } from '../context/IslamicComfortContext';
import { LanguageProvider, useLanguage } from '../i18n/LanguageContext';
import {
  pushSyncedSettings,
  setStoredKey,
  setSyncPref,
} from '../hooks/useSyncedSettings';
import {
  getUserDoc,
  importUserDataV2,
  setUserDoc,
  wipeUserData,
} from '../lib/db';

const authState = vi.hoisted(() => ({
  user: {
    uid: 'user-1',
    email: 'test@example.com',
    displayName: 'Abid',
  } as User,
  logOut: vi.fn(),
  updateNickname: vi.fn(),
  deleteAccount: vi.fn(),
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => authState,
}));

const appearanceState = vi.hoisted(() => ({
  useReal: false,
  theme: 'day',
  fontSize: 'normal',
  setTheme: vi.fn(),
  setFontSize: vi.fn(),
}));

// Settings gets a controllable appearance; the real provider is
// exercised separately below via importOriginal.
vi.mock('../context/AppearanceContext', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../context/AppearanceContext')>();
  return {
    ...actual,
    useAppearance: () =>
      appearanceState.useReal ? actual.useAppearance() : appearanceState,
  };
});

const syncedState = vi.hoisted(() => ({
  key: '',
  model: 'openai/gpt-oss-20b:free',
  syncPref: false,
}));

vi.mock('../hooks/useSyncedSettings', () => ({
  SETTINGS_CHANGED_EVENT: 'psw-settings-changed',
  notifySettingsChanged: () =>
    window.dispatchEvent(new Event('psw-settings-changed')),
  clearStoredModel: vi.fn(() => {
    syncedState.model = 'openai/gpt-oss-20b:free';
  }),
  clearSyncedSettings: vi.fn(),
  getStoredKey: () => syncedState.key,
  getStoredModel: () => syncedState.model,
  getSyncPref: () => syncedState.syncPref,
  pushSyncedSettings: vi.fn(),
  setStoredKey: vi.fn((key: string) => {
    syncedState.key = key;
    window.dispatchEvent(new Event('psw-settings-changed'));
  }),
  setStoredModel: vi.fn((model: string) => {
    syncedState.model = model;
    window.dispatchEvent(new Event('psw-settings-changed'));
  }),
  setSyncPref: vi.fn((on: boolean) => {
    syncedState.syncPref = on;
    window.dispatchEvent(new Event('psw-settings-changed'));
  }),
  useSyncedSettings: () => ({ enabled: syncedState.syncPref, error: '' }),
}));

vi.mock('../lib/db', () => ({
  exportUserData: vi.fn(),
  importUserDataV2: vi.fn(),
  getUserDoc: vi.fn(),
  setUserDoc: vi.fn(),
  wipeUserData: vi.fn(),
}));

describe('Settings trusted contacts, messages, and safety plan UX', () => {
  beforeEach(() => {
    localStorage.clear();
    syncedState.key = '';
    syncedState.model = 'openai/gpt-oss-20b:free';
    syncedState.syncPref = false;
    appearanceState.useReal = false;
    appearanceState.theme = 'day';
    appearanceState.fontSize = 'normal';
    appearanceState.setTheme.mockReset();
    appearanceState.setFontSize.mockReset();
    vi.mocked(pushSyncedSettings).mockReset();
    vi.mocked(pushSyncedSettings).mockResolvedValue(undefined as never);
    vi.mocked(setSyncPref).mockClear();
    vi.mocked(setStoredKey).mockClear();
    authState.user = {
      uid: 'user-1',
      email: 'test@example.com',
      displayName: 'Abid',
    } as User;
    authState.deleteAccount.mockReset();
    // Mirror the real AuthContext contract: identity is verified
    // first, then beforeDelete (the wipe) runs, then the account is
    // deleted. Tests override this to simulate a failed verification.
    authState.deleteAccount.mockImplementation(
      async (
        _password?: string,
        opts?: { beforeDelete?: () => Promise<void> },
      ) => {
        await opts?.beforeDelete?.();
      },
    );
    // In-memory Firestore stand-in: a doc written via setUserDoc is
    // readable via getUserDoc, like the real backend. (Returning null
    // forever made synced contacts look deleted-elsewhere.)
    const docStore = new Map<string, Record<string, unknown>>();
    vi.mocked(getUserDoc).mockReset();
    vi.mocked(getUserDoc).mockImplementation(
      (async (uid: string, col: string, id: string) =>
        docStore.get(`${uid}/${col}/${id}`) ?? null) as never,
    );
    vi.mocked(setUserDoc).mockReset();
    vi.mocked(setUserDoc).mockImplementation((async (
      uid: string,
      col: string,
      id: string,
      data: Record<string, unknown>,
    ) => {
      const key = `${uid}/${col}/${id}`;
      docStore.set(key, { ...docStore.get(key), ...data });
    }) as never);
    vi.mocked(wipeUserData).mockReset();
    vi.mocked(wipeUserData).mockResolvedValue(undefined as never);
    vi.mocked(importUserDataV2).mockReset();
  });

  it('gives the trusted contact fields the right phone keyboards', () => {
    render(<Settings />);
    const field = (name: string) =>
      screen.getByLabelText(`Trusted contact ${name}`);

    expect(field('phone')).toHaveAttribute('inputmode', 'tel');
    expect(field('email')).toHaveAttribute('inputmode', 'email');
    for (const name of ['name', 'relation', 'phone']) {
      expect(field(name)).toHaveAttribute('enterkeyhint', 'next');
    }
    expect(field('email')).toHaveAttribute('enterkeyhint', 'done');
  });

  it('stacks sections in one centred column, in quick-jump order', () => {
    const { container } = render(<Settings />);

    // Capped narrower than the shared Screen so the form column stays
    // centred beside the sidebar, growing on desktop/laptop widths so
    // it does not float in empty space on wide screens.
    expect(container.firstElementChild?.className).toContain('!max-w-4xl');
    expect(container.firstElementChild?.className).toContain('xl:!max-w-5xl');
    expect(container.firstElementChild?.className).toContain('2xl:!max-w-7xl');

    // Sections follow the quick-jump order in a single stack. The old
    // two-column split left a blank half-page once the shorter left
    // column ended, so no section heading may sit in a 2-column grid.
    const ids = [
      'settings-look',
      'settings-comfort',
      'settings-privacy',
      'settings-ai',
      'settings-people',
      'settings-data',
    ];
    const headings = ids.map((id) => container.querySelector(`#${id}`));
    for (const heading of headings) {
      expect(heading).not.toBeNull();
      expect(heading?.parentElement?.className).toContain('space-y-5');
      expect(heading?.parentElement?.className).not.toContain('grid-cols-2');
    }
    const positions = headings.map((h) =>
      Array.from(container.querySelectorAll('[id^="settings-"]')).indexOf(
        h as Element,
      ),
    );
    expect(positions).toEqual([...positions].sort((a, b) => a - b));

    // Washed-out classes that used to ship in Settings: 80%-opacity
    // rose text/buttons and an undefined mist-200 token.
    expect(container.innerHTML).not.toContain('rosesoft-300/80');
    expect(container.innerHTML).not.toContain('mist-200');
  });

  it('adds, edits, and removes trusted contacts with personal messages and strips undefined fields', async () => {
    render(<Settings />);

    fireEvent.change(screen.getByLabelText('Trusted contact name'), {
      target: { value: 'Mother' },
    });
    fireEvent.change(screen.getByLabelText('Trusted contact phone'), {
      target: { value: '01747470294' },
    });
    fireEvent.change(
      screen.getByLabelText('Personal message for this trusted person'),
      {
        target: { value: 'Amma, please call me when free.' },
      },
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Add trusted contact' }),
    );

    expect(
      (await screen.findAllByText('Mother')).length,
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByText('Amma, please call me when free.'),
    ).toBeInTheDocument();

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
    fireEvent.click(
      screen.getByRole('button', { name: 'Edit trusted contact Mother' }),
    );
    fireEvent.change(screen.getByLabelText('Trusted contact relation'), {
      target: { value: 'Guardian' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Save contact changes' }),
    );
    expect(await screen.findByText('Guardian')).toBeInTheDocument();

    // Remove contact
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove trusted contact Mother' }),
    );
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
    fireEvent.click(
      screen.getByRole('button', { name: 'Add message template' }),
    );

    expect(await screen.findByText('Calm walk')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove saved message Calm walk' }),
    );
    await waitFor(() => {
      expect(screen.queryByText('Calm walk')).not.toBeInTheDocument();
    });

    // Safety plan step add + remove + clear entire plan
    fireEvent.change(screen.getByLabelText('Add a coping step'), {
      target: { value: 'Splash cool water on my face' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add step' }));

    expect(
      await screen.findByText('Splash cool water on my face'),
    ).toBeInTheDocument();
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
    fireEvent.click(
      screen.getByRole('button', { name: 'Remove entire safety plan' }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Yes, clear safety plan' }),
    );
    await waitFor(() => {
      expect(
        screen.queryByText('Splash cool water on my face'),
      ).not.toBeInTheDocument();
    });
  });
  it('imports via importUserDataV2 (local section included) and only resurrects deleted items on explicit request', async () => {
    const backup = {
      schemaVersion: 2,
      app: 'panic-support-website',
      exportedAt: 1700000000000,
      firestore: {
        episodes: [
          {
            id: 'ep-1',
            symptoms: ['racing heart'],
            intensity: 5,
            classification: 'yes',
            createdAt: 1700000000000,
          },
        ],
      },
      local: { toolbox: ['breathe'] },
    };
    vi.mocked(importUserDataV2)
      .mockResolvedValueOnce({
        counts: { episodes: 1 },
        localStores: ['toolbox'],
        skippedDeleted: 2,
      })
      .mockResolvedValueOnce({
        counts: { episodes: 2 },
        localStores: ['toolbox'],
        skippedDeleted: 0,
      });
    const { container } = render(<Settings />);
    const input = container.querySelector('input[type="file"]');
    expect(input).not.toBeNull();
    fireEvent.change(input as HTMLInputElement, {
      target: {
        files: [
          new File([JSON.stringify(backup)], 'backup.json', {
            type: 'application/json',
          }),
        ],
      },
    });

    expect(
      await screen.findByText(/on-device data \(toolbox\)/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Restore backup' }));

    expect(
      await screen.findByText(
        /2 items deleted after this backup were not restored/,
      ),
    ).toBeInTheDocument();
    expect(importUserDataV2).toHaveBeenNthCalledWith(1, 'user-1', backup, {
      allowResurrectDeleted: false,
    });
    expect(
      screen.getByText(/Restored on-device data: toolbox/),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Restore deleted items anyway' }),
    );
    await waitFor(() => {
      expect(importUserDataV2).toHaveBeenNthCalledWith(2, 'user-1', backup, {
        allowResurrectDeleted: true,
      });
    });
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Restore deleted items anyway' }),
      ).not.toBeInTheDocument();
    });
  });

  it('delete-account: failed verification deletes nothing', async () => {
    // Real AuthContext rejects at the re-authentication stage without
    // ever running beforeDelete, so the wipe must not happen.
    authState.deleteAccount.mockReset();
    authState.deleteAccount.mockRejectedValue(
      new Error('Those sign-in details did not work.'),
    );
    render(<Settings />);
    fireEvent.change(screen.getByLabelText('Your password'), {
      target: { value: 'wrong-password' },
    });
    fireEvent.change(
      screen.getByLabelText('Type DELETE to confirm account deletion'),
      { target: { value: 'DELETE' } },
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete my account permanently' }),
    );

    expect(await screen.findByText(/Nothing was deleted/)).toBeInTheDocument();
    expect(wipeUserData).not.toHaveBeenCalled();
  });

  it('delete-account: wipes with keepTombstone:false inside beforeDelete and clears local feature data', async () => {
    localStorage.setItem(
      'psw_drama_triangle_reflections_v1:user-1',
      'private reflection',
    );
    render(<Settings />);
    fireEvent.change(screen.getByLabelText('Your password'), {
      target: { value: 'correct-password' },
    });
    fireEvent.change(
      screen.getByLabelText('Type DELETE to confirm account deletion'),
      { target: { value: 'DELETE' } },
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Delete my account permanently' }),
    );

    await waitFor(() => {
      expect(wipeUserData).toHaveBeenCalledWith('user-1', {
        keepTombstone: false,
      });
    });
    expect(authState.deleteAccount).toHaveBeenCalledWith('correct-password', {
      beforeDelete: expect.any(Function),
    });
    // The wipe ran only because deleteAccount invoked beforeDelete
    // (i.e. after re-authentication in the real AuthContext).
    expect(authState.deleteAccount.mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(wipeUserData).mock.invocationCallOrder[0],
    );
    expect(
      localStorage.getItem('psw_drama_triangle_reflections_v1:user-1'),
    ).toBeNull();
  });

  it('safety plan editing stays paused when the saved plan fails to load', async () => {
    vi.mocked(getUserDoc).mockImplementation((async (
      _uid: string,
      col: string,
    ) => {
      if (col === 'plans') throw new Error('offline');
      return null;
    }) as never);
    render(<Settings />);

    expect(
      await screen.findByText(/editing is paused to avoid overwriting it/),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Add a coping step')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Add step' })).toBeDisabled();
    expect(screen.getByLabelText('Add emergency note')).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Try loading again' }),
    ).toBeInTheDocument();
    expect(setUserDoc).not.toHaveBeenCalledWith(
      'user-1',
      'plans',
      'safety-plan',
      expect.anything(),
    );
  });

  it('safety plan editing stays paused on a malformed saved plan, then recovers on retry', async () => {
    let malformed = true;
    vi.mocked(getUserDoc).mockImplementation((async (
      _uid: string,
      col: string,
    ) => {
      if (col !== 'plans') return null;
      return malformed
        ? { title: 'Safety plan', body: 'not-json{', updatedAt: 1 }
        : {
            title: 'Safety plan',
            body: JSON.stringify({
              steps: '1. Splash cool water on my face',
              contacts: '',
              emergency: '',
            }),
            updatedAt: 2,
          };
    }) as never);
    render(<Settings />);

    expect(
      await screen.findByText(/editing is paused to avoid overwriting it/),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add step' })).toBeDisabled();

    malformed = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try loading again' }));
    expect(
      await screen.findByText('Splash cool water on my face'),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add step' })).toBeEnabled();
    });
  });

  it('resets safety plan, trusted contacts and support messages on account switch', async () => {
    vi.mocked(getUserDoc).mockImplementation((async (
      uid: string,
      col: string,
      id: string,
    ) => {
      if (uid !== 'user-1') return new Promise(() => {}); // B still loading
      if (col === 'plans') {
        return {
          title: 'Safety plan',
          body: JSON.stringify({
            steps: '1. A private step',
            contacts: '',
            emergency: 'A emergency note',
          }),
          updatedAt: 1,
        };
      }
      if (col === 'settings' && id === 'trustedContacts') {
        return {
          contacts: [{ id: 'c1', name: 'A Mother', phone: '123' }],
          updatedAt: 1,
        };
      }
      if (col === 'settings' && id === 'supportMessages') {
        return {
          messages: [{ id: 'm1', label: 'A message', text: 'A private text' }],
          updatedAt: 1,
        };
      }
      return null;
    }) as never);
    const { rerender } = render(<Settings />);
    expect(await screen.findByText('A private step')).toBeInTheDocument();
    expect((await screen.findAllByText('A Mother')).length).toBeGreaterThan(0);
    expect(await screen.findByText('A private text')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Trusted contact name'), {
      target: { value: 'A draft contact' },
    });
    fireEvent.change(screen.getByLabelText('Custom message text'), {
      target: { value: 'A draft message' },
    });

    authState.user = {
      uid: 'user-2',
      email: 'other@example.com',
      displayName: 'Other',
    } as User;
    rerender(<Settings />);

    // Nothing of account A is shown or left in a form for account B,
    // even while B's data is still loading.
    expect(screen.queryByText('A private step')).not.toBeInTheDocument();
    expect(screen.queryByText('A emergency note')).not.toBeInTheDocument();
    expect(screen.queryByText('A Mother')).not.toBeInTheDocument();
    expect(screen.queryByText('A private text')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Trusted contact name')).toHaveValue('');
    expect(screen.getByLabelText('Custom message text')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Add step' })).toBeDisabled();
  });

  it('groups settings under clear section headings with jump links', () => {
    render(<Settings />);
    for (const heading of [
      'Look & language',
      'Comfort & reminders',
      'Privacy',
      'AI chat',
      'People & safety',
      'Data & account',
    ]) {
      expect(
        screen.getByRole('heading', { level: 2, name: heading }),
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: heading })).toBeInTheDocument();
    }
    // Language sits with Look, before the faith opt-in.
    const language = screen.getByRole('heading', { name: 'Language · ভাষা' });
    const faith = screen.getByRole('heading', {
      name: 'Islamic comfort content',
    });
    expect(
      language.compareDocumentPosition(faith) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('theme and text size picks go through AppearanceContext at once', () => {
    render(<Settings />);
    fireEvent.click(screen.getByRole('button', { name: /Ocean/ }));
    expect(appearanceState.setTheme).toHaveBeenCalledWith('ocean');
    fireEvent.click(screen.getByRole('button', { name: /Large \(18px\)/ }));
    expect(appearanceState.setFontSize).toHaveBeenCalledWith('large');
  });

  it('enabling key sync pushes first and only then flips the pref', async () => {
    syncedState.key = 'sk-test';
    render(<Settings />);
    fireEvent.click(
      screen.getByRole('switch', {
        name: 'Sync AI chat settings across devices',
      }),
    );
    await waitFor(() => {
      expect(setSyncPref).toHaveBeenCalledWith(true);
    });
    expect(pushSyncedSettings).toHaveBeenCalledWith(
      'user-1',
      'sk-test',
      'openai/gpt-oss-20b:free',
      { force: true },
    );
    expect(
      vi.mocked(pushSyncedSettings).mock.invocationCallOrder[0],
    ).toBeLessThan(vi.mocked(setSyncPref).mock.invocationCallOrder[0]);
    expect(
      screen.getByRole('switch', {
        name: 'Sync AI chat settings across devices',
      }),
    ).toHaveAttribute('aria-checked', 'true');
  });

  it('a failed sync push never leaves the toggle claiming sync is on', async () => {
    vi.mocked(pushSyncedSettings).mockRejectedValueOnce(new Error('offline'));
    render(<Settings />);
    fireEvent.click(
      screen.getByRole('switch', {
        name: 'Sync AI chat settings across devices',
      }),
    );
    expect(
      await screen.findByText(/Could not enable account sync/),
    ).toBeInTheDocument();
    expect(setSyncPref).not.toHaveBeenCalledWith(true);
    expect(
      screen.getByRole('switch', {
        name: 'Sync AI chat settings across devices',
      }),
    ).toHaveAttribute('aria-checked', 'false');
  });

  it('reminder follows the account-scoped storage key across tabs', async () => {
    render(<Settings />);
    const time = screen.getByLabelText('Daily check-in reminder time');
    expect(time).toHaveValue('19:30');
    // Another tab (signed in) writes the scoped key.
    localStorage.setItem(
      'psw_checkin_reminder_user-1',
      JSON.stringify({ enabled: true, time: '07:15' }),
    );
    // Active scope in this test harness is guest, so also write the
    // key the reader resolves, then fire the cross-tab event.
    localStorage.setItem(
      'psw_checkin_reminder',
      JSON.stringify({ enabled: true, time: '07:15' }),
    );
    fireEvent(
      window,
      new StorageEvent('storage', { key: 'psw_checkin_reminder_user-1' }),
    );
    await waitFor(() => expect(time).toHaveValue('07:15'));
    expect(
      screen.getByRole('switch', { name: 'Daily check-in reminder' }),
    ).toHaveAttribute('aria-checked', 'true');
  });

  it('account switch drops the API-key draft, provider and reminder', async () => {
    localStorage.setItem(
      'psw_checkin_reminder',
      JSON.stringify({ enabled: true, time: '06:00' }),
    );
    const { rerender } = render(<Settings />);
    fireEvent.change(screen.getByLabelText('OpenRouter API key'), {
      target: { value: 'sk-account-a-secret' },
    });
    fireEvent.click(screen.getByRole('button', { name: /My own API key/ }));
    expect(
      screen.getByRole('button', { name: /My own API key/ }),
    ).toHaveAttribute('aria-pressed', 'true');

    localStorage.setItem(
      'psw_checkin_reminder',
      JSON.stringify({ enabled: false, time: '21:00' }),
    );
    authState.user = {
      uid: 'user-2',
      email: 'other@example.com',
      displayName: 'Other',
    } as User;
    rerender(<Settings />);

    expect(screen.getByLabelText('OpenRouter API key')).toHaveValue('');
    expect(screen.getByLabelText('Daily check-in reminder time')).toHaveValue(
      '21:00',
    );
  });

  it('guest gets sensible disabled account controls, not dead buttons', () => {
    authState.user = null as unknown as User;
    render(<Settings />);
    expect(
      screen.getByRole('switch', {
        name: 'Sync AI chat settings across devices',
      }),
    ).toBeDisabled();
    expect(screen.getByText(/Sign in to sync your key/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Export all data (JSON)' }),
    ).toBeDisabled();
    expect(screen.getByText(/browsing as a guest/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Delete my account permanently' }),
    ).not.toBeInTheDocument();
  });

  it('Islamic comfort toggle mirrors a change from another tab', async () => {
    render(
      <IslamicComfortProvider>
        <Settings />
      </IslamicComfortProvider>,
    );
    const toggle = screen.getByRole('switch', {
      name: 'Show Islamic comfort content',
    });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    localStorage.setItem('psw_islamic_comfort_opt_in', 'true');
    fireEvent(
      window,
      new StorageEvent('storage', { key: 'psw_islamic_comfort_opt_in' }),
    );
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
  });

  it('PIN accepts Bengali digits and stores the canonical PIN', async () => {
    render(<Settings />);
    fireEvent.change(screen.getByLabelText(/PIN \(4–6 digits\)/), {
      target: { value: '১২৩৪' },
    });
    fireEvent.change(screen.getByLabelText('Repeat PIN'), {
      target: { value: '1234' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Turn on PIN lock' }));
    expect(
      await screen.findByText(/PIN lock is on for this device/),
    ).toBeInTheDocument();
    expect(localStorage.getItem('psw_pin_lock')).toBeTruthy();
  });
});

describe('appearance + language single source of truth', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-font-size');
  });

  function AppearanceProbe() {
    const { theme, fontSize, setTheme, setFontSize } = useAppearance();
    return (
      <div>
        <span>{`${theme}/${fontSize}`}</span>
        <button onClick={() => setTheme('ocean')}>ocean</button>
        <button onClick={() => setFontSize('larger')}>larger</button>
      </div>
    );
  }

  it('applies picks immediately, persists them, and follows other tabs', () => {
    appearanceState.useReal = true;
    render(
      <AppearanceProvider>
        <AppearanceProbe />
      </AppearanceProvider>,
    );
    // First visit must not persist the OS-derived default as a choice.
    expect(localStorage.getItem('psw_appearance')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'ocean' }));
    fireEvent.click(screen.getByRole('button', { name: 'larger' }));
    expect(screen.getByText('ocean/larger')).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe('ocean');
    expect(document.documentElement.dataset.fontSize).toBe('larger');
    expect(JSON.parse(localStorage.getItem('psw_appearance') ?? '{}')).toEqual({
      theme: 'ocean',
      fontSize: 'larger',
    });

    localStorage.setItem(
      'psw_appearance',
      JSON.stringify({ theme: 'midnight', fontSize: 'normal' }),
    );
    fireEvent(window, new StorageEvent('storage', { key: 'psw_appearance' }));
    expect(screen.getByText('midnight/normal')).toBeInTheDocument();
    expect(document.documentElement.dataset.theme).toBe('midnight');
  });

  function LanguageProbe() {
    const { language, setLanguage } = useLanguage();
    return (
      <div>
        <span>{`lang:${language}`}</span>
        <button onClick={() => setLanguage('bn')}>bn</button>
      </div>
    );
  }

  it('language persists canonically and follows other tabs', async () => {
    authState.user = null as unknown as User;
    render(
      <LanguageProvider>
        <LanguageProbe />
      </LanguageProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'bn' }));
    expect(screen.getByText('lang:bn')).toBeInTheDocument();
    expect(localStorage.getItem('psw_language')).toBe('bn');
    expect(document.documentElement.lang).toBe('bn');

    localStorage.setItem('psw_language', 'en');
    fireEvent(window, new StorageEvent('storage', { key: 'psw_language' }));
    await waitFor(() =>
      expect(screen.getByText('lang:en')).toBeInTheDocument(),
    );
  });
});
