import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AuthScreen from './AuthScreen';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    signIn: vi.fn(), signUp: vi.fn(), resetPassword: vi.fn(),
  }),
}));

describe('AuthScreen password visibility', () => {
  it('toggles without submitting and re-hides after leaving sign-in', () => {
    render(<AuthScreen />);
    const pw = screen.getByLabelText(/password/i, { selector: 'input' });
    fireEvent.change(pw, { target: { value: 'secret123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    expect(pw).toHaveAttribute('type', 'text');
    fireEvent.click(screen.getByRole('button', { name: /forgot your password/i }));
    fireEvent.click(screen.getByRole('button', { name: /back to sign in/i }));
    expect(screen.getByLabelText(/password/i, { selector: 'input' })).toHaveAttribute('type', 'password');
  });
  it('re-hides when switching to sign-up', () => {
    render(<AuthScreen />);
    fireEvent.click(screen.getByRole('button', { name: 'Show password' }));
    fireEvent.click(screen.getByRole('button', { name: /create an account/i }));
    expect(screen.getByLabelText(/password/i, { selector: 'input' })).toHaveAttribute('type', 'password');
  });
});

describe('AuthScreen mobile keyboard hints', () => {
  const hint = (label: RegExp) =>
    screen.getByLabelText(label, { selector: 'input' }).getAttribute('enterkeyhint');

  it('leads from email to password, and sends when only the email is asked for', () => {
    render(<AuthScreen />);
    expect(hint(/email/i)).toBe('next');
    expect(hint(/password/i)).toBe('done');
    fireEvent.click(screen.getByRole('button', { name: /forgot your password/i }));
    expect(hint(/email/i)).toBe('send');
  });
});
