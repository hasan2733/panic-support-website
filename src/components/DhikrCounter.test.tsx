import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageContext';
import DhikrCounter from './DhikrCounter';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));

describe('DhikrCounter (#126)', () => {
  it('counts taps, keeps per-phrase counts, and resets without pressure language', () => {
    render(<DhikrCounter />);
    const tapButton = () =>
      screen.getByRole('button', { name: /Count SubhanAllah/ });

    fireEvent.click(tapButton());
    fireEvent.click(tapButton());
    fireEvent.click(tapButton());
    expect(tapButton()).toHaveAccessibleName(/Current count 3/);
    expect(screen.getByText('Glory be to Allah')).toBeInTheDocument();
    expect(screen.getByText(/Sahih al-Bukhari 843/)).toBeInTheDocument();

    // Switching phrase keeps each count separate.
    fireEvent.click(screen.getByRole('button', { name: 'Alhamdulillah' }));
    expect(
      screen.getByRole('button', { name: /Count Alhamdulillah/ }),
    ).toHaveAccessibleName(/Current count 0/);
    fireEvent.click(screen.getByRole('button', { name: 'SubhanAllah' }));
    expect(tapButton()).toHaveAccessibleName(/Current count 3/);

    fireEvent.click(screen.getByRole('button', { name: 'Reset count' }));
    expect(tapButton()).toHaveAccessibleName(/Current count 0/);
    expect(document.body.textContent).not.toMatch(/streak|failed|you missed/i);
  });

  it('optional 33 target congratulates gently and allows counting past it', () => {
    render(<DhikrCounter />);
    fireEvent.click(screen.getByRole('button', { name: '33' }));
    const tapButton = () =>
      screen.getByRole('button', { name: /Count SubhanAllah/ });
    for (let i = 0; i < 34; i += 1) fireEvent.click(tapButton());
    expect(screen.getByText(/You reached 33/)).toBeInTheDocument();
    expect(tapButton()).toHaveAccessibleName(/Current count 34/);
  });

  it('renders localized Bangla labels, meanings, and source when language is bn', () => {
    localStorage.setItem('psw_language', 'bn');
    render(
      <LanguageProvider>
        <DhikrCounter />
      </LanguageProvider>,
    );
    expect(screen.getByRole('group', { name: 'একটি জিকির বেছে নিন' })).toBeInTheDocument();
    expect(screen.getByText('আল্লাহ পবিত্র ও মহান')).toBeInTheDocument();
    expect(screen.getByText(/সহিহ আল-বুখারি ৮৪৩/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'গণনা রিসেট করুন' })).toBeDisabled();
    localStorage.clear();
  });
});
