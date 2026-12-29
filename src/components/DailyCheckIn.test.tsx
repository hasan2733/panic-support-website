import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import DailyCheckIn from './DailyCheckIn';
import { EGO_STATES } from '../lib/checkin';
import { readLocalCheckIns } from '../lib/checkinStorage';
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

describe('DailyCheckIn', () => {
  beforeAll(() => {
    installFakeIndexedDb();
  });

  it('first-time user lands on Learn with plain explanations', () => {
    localStorage.clear();
    render(<DailyCheckIn />);
    expect(screen.getByText('Why am I doing this?')).toBeInTheDocument();
    expect(screen.getByText('What is an Egogram?')).toBeInTheDocument();
    expect(screen.getByText('What is the Drama Triangle?')).toBeInTheDocument();
    expect(screen.getAllByText(/not a diagnosis/i).length).toBeGreaterThan(0);
  });

  it('check-in tab shows time categories, 5 questions and save', async () => {
    localStorage.setItem('psw_checkin_learned_guest', '1');
    render(<DailyCheckIn />);
    expect(screen.getByText(/Where did your waking time go/)).toBeInTheDocument();
    expect(screen.getByText(/Games \/ mental loops/)).toBeInTheDocument();
    expect(screen.getByText(/Five small questions/)).toBeInTheDocument();
    expect(screen.getAllByText(/Didn't come up today/)).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: /more Activities/i }));
    fireEvent.click(screen.getByRole('button', { name: /Save check-in/i }));
    expect(await screen.findByRole('status', {}, { timeout: 5000 })).toHaveTextContent(/Saved/);
    const saved = await readLocalCheckIns(null);
    expect(saved).toHaveLength(1);
    expect(saved[0].time.activities).toBe(0.5);
  });

  it('links each egogram question group to its help text', () => {
    localStorage.setItem('psw_checkin_learned_guest', '1');
    render(<DailyCheckIn />);

    const groups = screen.getAllByRole('radiogroup');
    expect(groups).toHaveLength(5);

    const helpIds = groups.map((group) =>
      group.getAttribute('aria-describedby'),
    );
    expect(helpIds.every(Boolean)).toBe(true);
    expect(new Set(helpIds).size).toBe(5);

    const helpTexts = helpIds.map((id) => {
      const help = document.getElementById(id!);
      expect(help).not.toBeNull();
      expect(help).toHaveAttribute('hidden');
      return help!.textContent;
    });
    expect(new Set(helpTexts)).toEqual(
      new Set(EGO_STATES.map((state) => state.plain.en)),
    );

    const toggle = screen.getByRole('button', {
      name: `(${EGO_STATES[0].id} ?)`,
    });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveAttribute('aria-controls');
    const controlledHelp = document.getElementById(
      toggle.getAttribute('aria-controls')!,
    );
    expect(controlledHelp).toHaveTextContent(EGO_STATES[0].plain.en);

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(controlledHelp).not.toHaveAttribute('hidden');

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(controlledHelp).toHaveAttribute('hidden');
  });

  it('report tab is honest when empty and offers periods + CSV', async () => {
    localStorage.setItem('psw_checkin_learned_guest', '1');
    localStorage.removeItem('psw_daily_checkins_guest');
    render(<DailyCheckIn />);
    fireEvent.click(screen.getByRole('tab', { name: /Report \(PDF\)/i }));
    expect(await screen.findByText(/nothing honest to report/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Weekly/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Download CSV/i })).toBeDisabled();
  });

  it('charts tab explains collecting state honestly', () => {
    localStorage.setItem('psw_checkin_learned_guest', '1');
    localStorage.removeItem('psw_daily_checkins_guest');
    render(<DailyCheckIn />);
    fireEvent.click(screen.getByRole('tab', { name: /My patterns/i }));
    expect(screen.getByText(/Where your time went/)).toBeInTheDocument();
    expect(screen.getByText(/Collecting gently/)).toBeInTheDocument();
  });
});
