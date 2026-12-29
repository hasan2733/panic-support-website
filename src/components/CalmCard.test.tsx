import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageContext';
import { DEFAULT_CALM_SETUP, type CalmSetup } from '../lib/calmSetup';
import CalmCard from './CalmCard';
import { AuthProvider } from '../context/AuthContext';

vi.mock('../context/AuthContext', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../context/AuthContext')>();
  return {
    ...actual,
    useAuth: () => ({
      user: null,
      loading: false,
      authError: null,
      logOut: vi.fn(),
    }),
  };
});

const contacts = vi.hoisted(() => ({
  readLocalTrustedContacts: vi.fn(),
}));
vi.mock('../lib/trustedContacts', () => ({
  readLocalTrustedContacts: contacts.readLocalTrustedContacts,
}));

const wrap = (node: React.ReactNode) =>
  render(
    <AuthProvider>
      <LanguageProvider>{node}</LanguageProvider>
    </AuthProvider>,
  );

const filled = (): CalmSetup => ({
  ...structuredClone(DEFAULT_CALM_SETUP),
  plan: ['orient', 'card'],
  cardMessage: 'This wave will pass.',
  calmCard: {
    steps: ['Sit down somewhere safe', '  ', 'Name five things I can see'],
    trustedName: 'Sister',
    trustedPhone: '+880 1712-345678',
  },
});

beforeEach(() => {
  localStorage.clear();
  contacts.readLocalTrustedContacts.mockReset().mockResolvedValue([]);
});

describe('CalmCard view (#213)', () => {
  it('empty state prompts setup and always shows the safety line + Emergency callback, with no tel:999', () => {
    const onEmergency = vi.fn();
    wrap(
      <CalmCard
        setup={structuredClone(DEFAULT_CALM_SETUP)}
        onSave={() => true}
        onEmergency={onEmergency}
      />,
    );
    expect(screen.getByText('When panic comes, I will…')).toBeInTheDocument();
    expect(
      screen.getByText(/Set up your card while you feel steady/),
    ).toBeInTheDocument();
    expect(
      screen.getByText('If you feel unsafe, seek urgent help'),
    ).toBeInTheDocument();
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Emergency help' }));
    expect(onEmergency).toHaveBeenCalledTimes(1);
  });

  it('renders partial/whitespace steps cleanly with their numbers, calming line and tap-to-call only', () => {
    wrap(<CalmCard setup={filled()} onSave={() => true} />);
    expect(screen.getByText('Sit down somewhere safe')).toBeInTheDocument();
    expect(screen.getByText('Name five things I can see')).toBeInTheDocument();
    expect(screen.getByText('This wave will pass.')).toBeInTheDocument();
    // Trusted number is an ordinary link: present, cleaned, and
    // nothing dials until the user taps it.
    const call = screen.getByRole('link', { name: 'Call Sister' });
    expect(call).toHaveAttribute('href', 'tel:+8801712345678');
    expect(
      screen.getByText(/does not update automatically/),
    ).toBeInTheDocument();
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(0);
  });

  it('shows an uncallable number as text only, never a tel: link', () => {
    const setup = filled();
    setup.calmCard.trustedPhone = 'call-me-maybe';
    wrap(<CalmCard setup={setup} onSave={() => true} />);
    expect(screen.queryByRole('link', { name: /Call/ })).toBeNull();
    expect(screen.getByText(/call-me-maybe/)).toBeInTheDocument();
  });

  it('locked view hides the personal card and edit, but keeps the safety line', () => {
    wrap(<CalmCard setup={filled()} editable={false} onSave={() => true} />);
    expect(screen.queryByText('Sit down somewhere safe')).toBeNull();
    expect(
      screen.queryByRole('button', { name: /Edit my calm card/ }),
    ).toBeNull();
    expect(screen.getByText(/hidden in this view/)).toBeInTheDocument();
    expect(
      screen.getByText('If you feel unsafe, seek urgent help'),
    ).toBeInTheDocument();
  });

  it('renders in Bangla', () => {
    localStorage.setItem('psw_language', 'bn');
    wrap(
      <CalmCard setup={filled()} onSave={() => true} onEmergency={() => {}} />,
    );
    expect(screen.getByText('প্যানিক এলে আমি…')).toBeInTheDocument();
    expect(
      screen.getByText('অনিরাপদ বোধ করলে জরুরি সাহায্য নিন'),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'জরুরি সাহায্য' }),
    ).toBeInTheDocument();
  });
});

describe('CalmCard editor (#213)', () => {
  it('saves trimmed steps/trusted/calming line, preserving the rest of the setup', async () => {
    const onSave = vi.fn(() => true);
    const setup = filled();
    wrap(<CalmCard setup={setup} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit my calm card' }));
    const step1 = await screen.findByLabelText('Step 1');
    fireEvent.change(step1, { target: { value: '  Breathe out slowly  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save my calm card' }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        plan: ['orient', 'card'],
        cardMessage: 'This wave will pass.',
        calmCard: expect.objectContaining({
          steps: ['Breathe out slowly', '', 'Name five things I can see'],
          trustedName: 'Sister',
        }),
      }),
    );
  });

  it('cancel preserves the original card', async () => {
    const onSave = vi.fn(() => true);
    wrap(<CalmCard setup={filled()} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit my calm card' }));
    const step1 = await screen.findByLabelText('Step 1');
    fireEvent.change(step1, { target: { value: 'Changed but cancelled' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onSave).not.toHaveBeenCalled();
    expect(screen.getByText('Sit down somewhere safe')).toBeInTheDocument();
    expect(screen.queryByText('Changed but cancelled')).toBeNull();
  });

  it('clear needs confirmation and clears only the card + calming line', async () => {
    const onSave = vi.fn(() => true);
    wrap(<CalmCard setup={filled()} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit my calm card' }));
    await screen.findByLabelText('Step 1');
    fireEvent.click(screen.getByRole('button', { name: 'Clear my calm card' }));
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Keep my card' }));
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Clear my calm card' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes, clear my card' }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        plan: ['orient', 'card'],
        cardMessage: '',
        calmCard: { steps: ['', '', ''], trustedName: '', trustedPhone: '' },
      }),
    );
  });

  it('a refused save keeps the editor and draft, with no false Saved', async () => {
    const onSave = vi.fn(() => false);
    wrap(<CalmCard setup={filled()} onSave={onSave} />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit my calm card' }));
    const step1 = await screen.findByLabelText('Step 1');
    fireEvent.change(step1, { target: { value: 'Still my draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save my calm card' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /could not be saved/,
    );
    expect(screen.getByLabelText('Step 1')).toHaveValue('Still my draft');
    expect(screen.queryByText('Saved on this device')).toBeNull();
  });

  it('prefills the trusted person from on-device contacts, labelled as a copy', async () => {
    contacts.readLocalTrustedContacts.mockResolvedValue([
      { id: '1', name: 'Brother', phone: '01712-000000' },
    ]);
    wrap(
      <CalmCard
        setup={structuredClone(DEFAULT_CALM_SETUP)}
        onSave={() => true}
        trustedScope="uid-9"
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Set up my calm card' }),
    );
    await waitFor(() =>
      expect(screen.getByLabelText('Trusted person’s name')).toHaveValue(
        'Brother',
      ),
    );
    expect(contacts.readLocalTrustedContacts).toHaveBeenCalledWith('uid-9');
    expect(screen.getByLabelText('Trusted person’s phone number')).toHaveValue(
      '01712-000000',
    );
    expect(
      screen.getByText(/Filled from your saved contacts/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/will not update automatically/),
    ).toBeInTheDocument();
  });

  it('does not offer editing while hydration is pending', () => {
    wrap(<CalmCard setup={filled()} pending onSave={() => true} />);
    expect(
      screen.getByRole('button', { name: 'Edit my calm card' }),
    ).toBeDisabled();
    expect(screen.getByText(/Loading your saved card/)).toBeInTheDocument();
  });
});
