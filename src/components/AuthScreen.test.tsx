import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AuthScreen from './AuthScreen';

const signInMock = vi.fn().mockResolvedValue(undefined);
const signUpMock = vi.fn().mockResolvedValue(undefined);
const signInWithGoogleMock = vi.fn().mockResolvedValue(undefined);
vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    signIn: signInMock,
    signUp: signUpMock,
    resetPassword: vi.fn(),
    signInWithGoogle: signInWithGoogleMock,
  }),
}));

describe('AuthScreen password visibility', () => {
  it('toggles without submitting and re-hides after leaving sign-in', () => {
    render(<AuthScreen />);
    const pw = screen.getByLabelText(/password/i, { selector: 'input' });
    fireEvent.change(pw, { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(pw).toHaveAttribute('type', 'text');
    fireEvent.click(
      screen.getByRole('button', { name: /forgot your password/i }),
    );
    fireEvent.click(screen.getByRole('button', { name: /back to sign in/i }));
    expect(
      screen.getByLabelText(/password/i, { selector: 'input' }),
    ).toHaveAttribute('type', 'password');
  });
  it('re-hides when switching to sign-up', () => {
    render(<AuthScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    fireEvent.click(screen.getByRole('button', { name: /create an account/i }));
    expect(
      screen.getByLabelText(/password/i, { selector: 'input' }),
    ).toHaveAttribute('type', 'password');
  });
});

describe('AuthScreen mobile keyboard hints', () => {
  const hint = (label: RegExp) =>
    screen
      .getByLabelText(label, { selector: 'input' })
      .getAttribute('enterkeyhint');

  it('leads from email to password, and sends when only the email is asked for', () => {
    render(<AuthScreen />);
    expect(hint(/email/i)).toBe('next');
    expect(hint(/password/i)).toBe('done');
    fireEvent.click(
      screen.getByRole('button', { name: /forgot your password/i }),
    );
    expect(hint(/email/i)).toBe('send');
  });
});

describe('AuthScreen remember-me / shared device (F18)', () => {
  it('defaults to remember-me and passes the choice to sign-in', async () => {
    localStorage.clear();
    render(<AuthScreen onGuestHelp={() => {}} />);
    const box = screen.getByRole('checkbox', {
      name: /remember me on this device/i,
    });
    expect(box).toBeChecked();
    // Guest help is never gated by the persistence choice.
    expect(
      screen.getByRole('button', { name: /panic|guest|calm/i }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/email/i, { selector: 'input' }), {
      target: { value: 'a@example.com' },
    });
    fireEvent.change(
      screen.getByLabelText(/password/i, { selector: 'input' }),
      {
        target: { value: 'secret123' },
      },
    );
    fireEvent.click(box);
    expect(box).not.toBeChecked();
    expect(screen.getByText(/shared-device mode/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /^sign in$/i }));
    expect(signInMock).toHaveBeenCalledWith('a@example.com', 'secret123', {
      rememberMe: false,
    });
  });
});

describe('AuthScreen direct crisis links (PR 8)', () => {
  it('renders a main landmark, one tel:999 link, and one Kaan Pete Roi link', () => {
    render(<AuthScreen />);
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');
    const call999 = screen.getAllByRole('link', { name: /999/ });
    expect(call999).toHaveLength(1);
    expect(call999[0]).toHaveAttribute('href', 'tel:999');
    const kaan = screen.getAllByRole('link', { name: /Kaan Pete Roi/i });
    expect(kaan).toHaveLength(1);
    expect(kaan[0]).toHaveAttribute('href', 'tel:09612119911');
  });
});

describe('AuthScreen role choice (sign-up only)', () => {
  it('shows no role choice in sign-in mode, radio cards in sign-up mode', () => {
    render(<AuthScreen />);
    expect(
      screen.queryByRole('radio', { name: /patient/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('radio', { name: /doctor/i }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /create an account/i }));
    expect(screen.getByRole('radio', { name: /patient/i })).toBeChecked();
    expect(screen.getByRole('radio', { name: /doctor/i })).not.toBeChecked();
    expect(
      screen.getByRole('radio', { name: /psychologist/i }),
    ).toBeInTheDocument();
    // No professional fields or pending notice for patients.
    expect(screen.queryByLabelText(/specialty/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/pending verification/i)).not.toBeInTheDocument();
  });

  it('doctor choice reveals specialty/qualification and the pending notice, and sign-up passes the role', async () => {
    signUpMock.mockClear();
    render(<AuthScreen />);
    fireEvent.click(screen.getByRole('button', { name: /create an account/i }));
    fireEvent.click(screen.getByRole('radio', { name: /doctor/i }));
    expect(screen.getByText(/pending verification/i)).toBeInTheDocument();
    expect(
      screen.getByText(/will not be shown as verified/i),
    ).toBeInTheDocument();
    fireEvent.change(
      screen.getByLabelText(/your name/i, { selector: 'input' }),
      {
        target: { value: 'Dr A' },
      },
    );
    fireEvent.change(screen.getByLabelText(/email/i, { selector: 'input' }), {
      target: { value: 'dr@example.com' },
    });
    fireEvent.change(
      screen.getByLabelText(/specialty/i, { selector: 'input' }),
      {
        target: { value: 'Psychiatry' },
      },
    );
    fireEvent.change(
      screen.getByLabelText(/qualification/i, { selector: 'input' }),
      {
        target: { value: 'MBBS, FCPS' },
      },
    );
    fireEvent.change(
      screen.getByLabelText(/password/i, { selector: 'input' }),
      {
        target: { value: 'secret123' },
      },
    );
    fireEvent.click(screen.getByRole('button', { name: /^create account$/i }));
    expect(signUpMock).toHaveBeenCalledWith(
      'dr@example.com',
      'secret123',
      'Dr A',
      {
        rememberMe: true,
        role: 'doctor',
        specialty: 'Psychiatry',
        qualification: 'MBBS, FCPS',
      },
    );
  });

  it('blocks professional sign-up without specialty/qualification', () => {
    signUpMock.mockClear();
    render(<AuthScreen />);
    fireEvent.click(screen.getByRole('button', { name: /create an account/i }));
    fireEvent.click(screen.getByRole('radio', { name: /psychologist/i }));
    fireEvent.change(
      screen.getByLabelText(/your name/i, { selector: 'input' }),
      {
        target: { value: 'P A' },
      },
    );
    fireEvent.change(screen.getByLabelText(/email/i, { selector: 'input' }), {
      target: { value: 'p@example.com' },
    });
    fireEvent.change(
      screen.getByLabelText(/password/i, { selector: 'input' }),
      {
        target: { value: 'secret123' },
      },
    );
    fireEvent.click(screen.getByRole('button', { name: /^create account$/i }));
    expect(signUpMock).not.toHaveBeenCalled();
    // Native required validation stops the submit before sign-up.
    expect(
      screen.getByLabelText(/specialty/i, { selector: 'input' }),
    ).toBeRequired();
    expect(
      screen.getByLabelText(/qualification/i, { selector: 'input' }),
    ).toBeRequired();
  });

  it('Google in sign-up mode carries the chosen role; sign-in mode sends none', async () => {
    signInWithGoogleMock.mockClear();
    render(<AuthScreen />);
    fireEvent.click(screen.getByRole('button', { name: /google/i }));
    expect(signInWithGoogleMock).toHaveBeenCalledWith({ rememberMe: true });
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: /google/i }),
      ).not.toBeDisabled(),
    );
    fireEvent.click(screen.getByRole('button', { name: /create an account/i }));
    fireEvent.click(screen.getByRole('radio', { name: /doctor/i }));
    fireEvent.change(
      screen.getByLabelText(/specialty/i, { selector: 'input' }),
      {
        target: { value: 'Psychiatry' },
      },
    );
    fireEvent.change(
      screen.getByLabelText(/qualification/i, { selector: 'input' }),
      {
        target: { value: 'MBBS' },
      },
    );
    fireEvent.click(screen.getByRole('button', { name: /google/i }));
    expect(signInWithGoogleMock).toHaveBeenLastCalledWith({
      rememberMe: true,
      role: 'doctor',
      specialty: 'Psychiatry',
      qualification: 'MBBS',
    });
  });
});
