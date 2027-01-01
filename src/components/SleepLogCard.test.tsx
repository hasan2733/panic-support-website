import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageContext';
import { localDateKey } from '../lib/streak';
import SleepLogCard from './SleepLogCard';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));

function dayAgo(days: number): Date {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - days);
  return d;
}

function renderCard(lang: 'en' | 'bn') {
  localStorage.setItem('psw_language', lang);
  const filledDay = dayAgo(0);
  const moodOnlyDay = dayAgo(1);
  const sleepOnlyDay = dayAgo(2);

  return render(
    <LanguageProvider>
      <SleepLogCard
        uid={null}
        loading={false}
        moods={[
          {
            mood: 'calm',
            energy: 3,
            note: '',
            createdAt: filledDay.getTime(),
          },
          {
            mood: 'anxious',
            energy: 2,
            note: '',
            createdAt: moodOnlyDay.getTime(),
          },
        ]}
        sleepLogs={[
          {
            id: `sleep-${localDateKey(filledDay)}`,
            date: localDateKey(filledDay),
            hours: 7.5,
            quality: 'good',
            createdAt: filledDay.getTime(),
          },
          {
            id: `sleep-${localDateKey(sleepOnlyDay)}`,
            date: localDateKey(sleepOnlyDay),
            hours: 6,
            quality: 'okay',
            createdAt: sleepOnlyDay.getTime(),
          },
        ]}
      />
    </LanguageProvider>,
  );
}

describe('SleepLogCard empty-cell accessibility (#810)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('uses aria-hidden dashes with sr-only EN text on empty cells and renders filled rows', () => {
    renderCard('en');
    const table = screen.getByRole('table');

    const noEntry = within(table).getAllByText('No sleep entry')[0];
    expect(noEntry).toHaveClass('sr-only');
    expect(within(noEntry.parentElement!).getByText('—')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    expect(within(noEntry.parentElement!).getByText('—')).not.toHaveAttribute(
      'aria-label',
    );

    const noMood = within(table).getAllByText('No mood check-in')[0];
    expect(noMood).toHaveClass('sr-only');
    expect(within(noMood.parentElement!).getByText('—')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    expect(within(noMood.parentElement!).getByText('—')).not.toHaveAttribute(
      'aria-label',
    );

    expect(within(table).getByText(/7\.5h/)).toBeInTheDocument();
    expect(within(table).getByText(/6h/)).toBeInTheDocument();
  });

  it('uses aria-hidden dashes with sr-only BN text on empty cells and renders filled rows', () => {
    renderCard('bn');
    const table = screen.getByRole('table');

    const noEntry = within(table).getAllByText('ঘুমের লেখা নেই')[0];
    expect(noEntry).toHaveClass('sr-only');
    expect(within(noEntry.parentElement!).getByText('—')).toHaveAttribute(
      'aria-hidden',
      'true',
    );

    const noMood = within(table).getAllByText('মেজাজ চেক-ইন নেই')[0];
    expect(noMood).toHaveClass('sr-only');
    expect(within(noMood.parentElement!).getByText('—')).toHaveAttribute(
      'aria-hidden',
      'true',
    );

    expect(within(table).getByText(/7\.5 ঘণ্টা/)).toBeInTheDocument();
    expect(within(table).getByText(/6 ঘণ্টা/)).toBeInTheDocument();
  });
});
