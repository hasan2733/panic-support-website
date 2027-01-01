import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MoodLog } from '../types';
import SleepLogCard from './SleepLogCard';

const translations = {
  en: {
    'sleep.title': 'Sleep log',
    'sleep.sub': 'A quick daily sleep log.',
    'sleep.hours': 'Hours',
    'sleep.quality': 'Quality',
    'sleep.poor': 'Poor',
    'sleep.okay': 'Okay',
    'sleep.good': 'Good',
    'sleep.great': 'Great',
    'sleep.log': 'Log sleep',
    'sleep.sideBySide': 'Sleep and mood, side by side',
    'sleep.daysChoice': 'Choose how many days to show',
    'sleep.days': '{n} days',
    'sleep.caption':
      'Sleep hours and quality alongside same-day mood check-ins for the last {days} days.',
    'sleep.date': 'Date',
    'sleep.sleep': 'Sleep',
    'sleep.moodThatDay': 'Mood that day',
    'sleep.noEntry': 'No sleep entry',
    'sleep.noMood': 'No mood check-in',
    'sleep.note': 'This is a descriptive view.',
    'dash.moodCalm': 'Calm',
  },
  bn: {
    'sleep.title': 'ঘুমের লগ',
    'sleep.sub': 'প্রতিদিনের ঘুমের লগ।',
    'sleep.hours': 'ঘণ্টা',
    'sleep.quality': 'মান',
    'sleep.poor': 'খারাপ',
    'sleep.okay': 'মোটামুটি',
    'sleep.good': 'ভালো',
    'sleep.great': 'দারুণ',
    'sleep.log': 'ঘুম লিখুন',
    'sleep.sideBySide': 'ঘুম ও মেজাজ, পাশাপাশি',
    'sleep.daysChoice': 'কত দিন দেখাবেন বেছে নিন',
    'sleep.days': '{n} দিন',
    'sleep.caption': 'গত {days} দিনের ঘুমের ঘণ্টা ও মান, একই দিনের মেজাজের পাশে।',
    'sleep.date': 'তারিখ',
    'sleep.sleep': 'ঘুম',
    'sleep.moodThatDay': 'সেই দিনের মেজাজ',
    'sleep.noEntry': 'ঘুমের লেখা নেই',
    'sleep.noMood': 'মেজাজ চেক-ইন নেই',
    'sleep.note': 'এটি একটি বর্ণনামূলক দৃশ্য।',
    'dash.moodCalm': 'শান্ত',
  },
} as const;

let language: keyof typeof translations = 'en';

vi.mock('../lib/db', () => ({
  addItem: vi.fn(),
  replaceUserDoc: vi.fn(),
  updateItem: vi.fn(),
}));

vi.mock('../i18n/LanguageContext', () => ({
  readStoredLanguage: () => language,
  useLanguage: () => ({
    language,
    t: (
      key: keyof (typeof translations)['en'],
      vars?: Record<string, string | number>,
    ) => {
      let value: string = translations[language][key] ?? key;
      for (const [name, replacement] of Object.entries(vars ?? {})) {
        value = value.replace(`{${name}}`, String(replacement));
      }
      return value;
    },
    tr: (en: string, bn: string) => (language === 'bn' ? bn : en),
  }),
}));

const TODAY = new Date(2026, 11, 9, 12);

function renderCard() {
  const today = new Date(TODAY);
  const date = today.toISOString().slice(0, 10);
  const moods: MoodLog[] = [{ mood: 'calm', createdAt: TODAY.getTime() }];
  render(
    <SleepLogCard
      uid={null}
      moods={moods}
      sleepLogs={[
        {
          id: 'sleep-today',
          date,
          hours: 7,
          quality: 'good',
          createdAt: TODAY.getTime(),
        },
      ]}
      loading={false}
    />,
  );
}

describe('SleepLogCard empty cells', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(TODAY);
    language = 'en';
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it.each([
    ['en', 'No sleep entry', 'No mood check-in'],
    ['bn', 'ঘুমের লেখা নেই', 'মেজাজ চেক-ইন নেই'],
  ] as const)(
    'announces empty sleep and mood cells in %s',
    (locale, noSleep, noMood) => {
      language = locale;
      renderCard();

      const table = screen.getByRole('table');
      expect(
        within(table)
          .getAllByText(noSleep)
          .every((node) => node.classList.contains('sr-only')),
      ).toBe(true);
      expect(
        within(table)
          .getAllByText(noMood)
          .every((node) => node.classList.contains('sr-only')),
      ).toBe(true);
      expect(within(table).getAllByText('—').length).toBeGreaterThan(0);
      expect(
        within(table)
          .getAllByText('—')
          .every((dash) => dash.getAttribute('aria-hidden') === 'true'),
      ).toBe(true);
    },
  );

  it('keeps filled cells readable alongside empty cells', () => {
    renderCard();

    const table = screen.getByRole('table');
    expect(within(table).getByText('7h · Good')).toBeInTheDocument();
    expect(within(table).getByText('Calm')).toBeInTheDocument();
    expect(
      within(table)
        .getAllByText('No sleep entry')
        .every((node) => node.classList.contains('sr-only')),
    ).toBe(true);
    expect(
      within(table)
        .getAllByText('No mood check-in')
        .every((node) => node.classList.contains('sr-only')),
    ).toBe(true);
  });
});
