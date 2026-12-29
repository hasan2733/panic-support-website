import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import DailyCheckIn from './DailyCheckIn';
import DramaTriangleGame from './DramaTriangleGame';
import { EgogramChart } from './CheckInCharts';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));
vi.mock('../hooks/useCollection', () => ({
  useCollection: () => ({ items: [], loading: false, error: '' }),
}));
vi.mock('../i18n/LanguageContext', () => ({
  readStoredLanguage: () => 'en',
  useLanguage: () => ({
    language: 'en',
    setLanguage: () => {},
    t: (k: string) => k,
    tr: (en: string) => en,
  }),
}));

describe('slice A check-in / drama UI (#248, #278, #280, #281)', () => {
  beforeAll(() => {
    installFakeIndexedDb();
  });
  beforeEach(() => {
    localStorage.clear();
  });

  it('#248 egogram buttons announce state, question and value; #278 progress shows', () => {
    localStorage.setItem('psw_checkin_learned_guest', '1');
    render(<DailyCheckIn />);
    // Progress indicator: step x of 3 with a real progressbar.
    expect(screen.getByText(/Step 1 of 3/)).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: /Check-in progress/ }),
    ).toHaveAttribute('aria-valuemax', '3');
    // Every radio has a descriptive label, not just a number: 25 scale
    // options (0-4 x 5) plus 5 "didn't come up today" radios (#267).
    const radios = screen.getAllByRole('radio');
    expect(radios.length).toBe(30);
    const scaleRadios = radios.filter((r) =>
      /— \d of 4, /.test(r.getAttribute('aria-label') ?? ''),
    );
    expect(scaleRadios).toHaveLength(25);
    for (const radio of scaleRadios) {
      expect(radio.getAttribute('aria-label')).toMatch(
        /: Today, .* — \d of 4, /,
      );
    }
    expect(
      screen.getAllByRole('radio', { name: /didn't come up today/i }),
    ).toHaveLength(5);
  });

  it('#280 egogram chart has a dots-vs-bars legend in plain language', () => {
    render(<EgogramChart checkins={[]} lang="en" />);
    expect(screen.getByLabelText('Egogram legend')).toBeInTheDocument();
    expect(screen.getByText(/Bar = your 7-day average/)).toBeInTheDocument();
    expect(screen.getByText(/Dot = one single day/)).toBeInTheDocument();
  });

  it('#281 drama scenario shows a category chip before playing', () => {
    render(<DramaTriangleGame />);
    fireEvent.click(screen.getByRole('button', { name: /Start a practice/i }));
    // Category chips exist on scenario cards (Family/Class/Friend/...).
    const chips = screen.getAllByText(
      /^(Family|Class|Friend|Self-talk|Teacher|Team|Social media|Money|Health worry|Exam|Roommate|Online)$/,
    );
    expect(chips.length).toBeGreaterThan(1);
  });
});
