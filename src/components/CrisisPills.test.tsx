import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { LanguageProvider } from '../i18n/LanguageContext';
import { CrisisPillStrip, KaanPeteRoiPill } from './CrisisPills';

vi.mock('../context/AuthContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../context/AuthContext')>();
  return {
    ...actual,
    useAuth: () => ({ user: null, loading: false, authError: null, logOut: vi.fn() }),
  };
});

const wrap = (node: React.ReactNode) =>
  render(
    <AuthProvider>
      <LanguageProvider>{node}</LanguageProvider>
    </AuthProvider>,
  );

beforeEach(() => localStorage.clear());

describe('CrisisPills', () => {
  it('renders Call 999 and compact Kaan Pete Roi in English', () => {
    wrap(<CrisisPillStrip />);
    expect(screen.getByRole('link', { name: 'Call 999' })).toHaveAttribute('href', 'tel:999');
    const kaan = screen.getByRole('link', {
      name: /Kaan Pete Roi 09612-119911 \(daily 3pm–3am, not 24\/7; normal call charge may apply\)/,
    });
    expect(kaan).toHaveAttribute('href', 'tel:09612119911');
    expect(kaan).toHaveTextContent(/09612-119911/);
    expect(kaan).toHaveTextContent(/daily 3pm–3am/);
  });

  it('renders Bangla labels and caveat when language is bn', () => {
    localStorage.setItem('psw_language', 'bn');
    wrap(<CrisisPillStrip />);
    expect(screen.getByRole('link', { name: '999-এ কল করুন' })).toHaveAttribute('href', 'tel:999');
    const kaan = screen.getByRole('link', {
      name: /কান পেতে রই 09612-119911-এ কল করুন.*২৪ ঘণ্টা নয়/,
    });
    expect(kaan).toHaveAttribute('href', 'tel:09612119911');
    expect(kaan).toHaveTextContent(/প্রতিদিন বিকেল ৩টা–রাত ৩টা/);
  });

  it('renders the full daily hours label when compact is false', () => {
    wrap(<KaanPeteRoiPill />);
    expect(screen.getByRole('link', { name: /Kaan Pete Roi 09612-119911/ })).toHaveTextContent(
      'Kaan Pete Roi 09612-119911 · daily 3pm–3am',
    );
  });
});
