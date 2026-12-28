import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { IslamicComfortProvider } from '../context/IslamicComfortContext';
import { LanguageProvider } from '../i18n/LanguageContext';
import FaithCorner from './FaithCorner';

vi.mock('../context/AuthContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../context/AuthContext')>();
  return {
    ...actual,
    useAuth: () => ({ user: null, loading: false, authError: null, logOut: vi.fn() }),
  };
});

vi.mock('../hooks/useCollection', () => ({
  useCollection: () => ({ items: [], error: undefined }),
}));

vi.mock('../hooks/useSiteContent', () => ({
  useSiteContent: () => ({ items: [] }),
}));

beforeEach(() => localStorage.clear());

function renderFaithCorner() {
  return render(
    <AuthProvider>
      <LanguageProvider>
        <IslamicComfortProvider>
          <FaithCorner />
        </IslamicComfortProvider>
      </LanguageProvider>
    </AuthProvider>,
  );
}

describe('FaithCorner crisis strip and chooser (PR #525)', () => {
  it('shows exactly one mobile-scoped tel:999 and Kaan Pete Roi pill with deterministic header spacing', () => {
    renderFaithCorner();
    const strip = screen.getByRole('group', { name: 'Immediate crisis helplines' });
    expect(strip.className).toContain('lg:hidden');
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    const kaan = document.querySelectorAll('a[href="tel:09612119911"]');
    expect(kaan).toHaveLength(1);
    expect(kaan[0]).toHaveTextContent(/daily 3pm–3am/);

    const header = screen.getByRole('heading', { name: 'Quotes & Faith corner' }).closest('header');
    expect(header?.className).toContain('mb-4');
    expect(header?.className).toContain('lg:mb-8');
    // Ensure plain mb-8 is not also present alongside mb-4 (Tailwind source-order hazard).
    expect(header?.className.split(/\s+/)).not.toContain('mb-8');

    const radios = screen.getAllByRole('radio') as HTMLInputElement[];
    expect(radios).toHaveLength(4);
    expect(radios.every((r) => !r.checked)).toBe(true);
  });

  it('shows clear Bangla Kaan Pete Roi daily afternoon–night hours', () => {
    localStorage.setItem('psw_language', 'bn');
    renderFaithCorner();
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    const kaan = screen.getByRole('link', { name: /কান পেতে রই 09612-119911/ });
    expect(kaan).toHaveAttribute('href', 'tel:09612119911');
    expect(kaan).toHaveTextContent(/প্রতিদিন বিকেল ৩টা–রাত ৩টা/);
  });
});
