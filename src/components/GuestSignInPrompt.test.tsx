import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageContext';
import GuestSignInPrompt from './GuestSignInPrompt';
import FeatureUnavailable from './FeatureUnavailable';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null, loading: false, authError: null, logOut: vi.fn() }),
}));

const wrap = (node: React.ReactNode) =>
  render(<LanguageProvider>{node}</LanguageProvider>);

beforeEach(() => {
  localStorage.clear();
});

describe('GuestSignInPrompt', () => {
  it.each([
    ['en', 'Sign in', 'Use guest tools instead'],
    ['bn', 'সাইন ইন করুন', 'বরং অতিথি টুল ব্যবহার করুন'],
  ] as const)('renders guest copy and actions in %s', (language, signIn, guestTools) => {
    localStorage.setItem('psw_language', language);
    const onSignIn = vi.fn();
    const onGuestTools = vi.fn();
    wrap(
      <GuestSignInPrompt
        title="Private notes"
        body="Sign in to continue"
        onSignIn={onSignIn}
        onGuestTools={onGuestTools}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: signIn }));
    fireEvent.click(screen.getByRole('button', { name: guestTools }));
    expect(onSignIn).toHaveBeenCalledOnce();
    expect(onGuestTools).toHaveBeenCalledOnce();
    expect(
      screen.getByText(language === 'en' ? /What you saved as a guest/ : /সাইন ইন করলেও অতিথি/),
    ).toBeInTheDocument();
  });
});

describe('FeatureUnavailable safety links', () => {
  it.each([
    ['en', 'Call 999', 'Kaan Pete Roi'],
    ['bn', '999 নম্বরে কল করুন', 'কান পেতে রই'],
  ] as const)('keeps 999 before Kaan and includes hours in %s', (language, call999, kaan) => {
    localStorage.setItem('psw_language', language);
    wrap(
      <FeatureUnavailable
        titleEn="Unavailable"
        titleBn="পাওয়া যাচ্ছে না"
        alternativeEn="Try the offline tools."
        alternativeBn="অফলাইন টুল ব্যবহার করুন।"
      />,
    );
    const links = screen.getAllByRole('link');
    expect(links[0]).toHaveAttribute('href', 'tel:999');
    expect(links[1]).toHaveAttribute('href', 'tel:09612119911');
    expect(screen.getByText(new RegExp(call999))).toBeInTheDocument();
    expect(screen.getByText(new RegExp(kaan))).toHaveTextContent(/3pm–3am|বিকেল ৩টা–রাত ৩টা/);
  });
});
