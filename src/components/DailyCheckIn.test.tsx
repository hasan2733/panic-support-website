import { fireEvent, render, screen, within } from '@testing-library/react';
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


  it('egogram rating: one tab stop per question, arrows move focus only', () => {
    localStorage.setItem('psw_checkin_learned_guest', '1');
    render(<DailyCheckIn />);

    const groups = screen.getAllByRole('radiogroup');
    expect(groups).toHaveLength(5);
    for (const group of groups) {
      const radios = within(group).getAllByRole('radio');
      // 0-4 scale plus "Didn't come up today" as the last radio.
      expect(radios).toHaveLength(6);
      expect(radios.filter((r) => r.tabIndex === 0)).toHaveLength(1);
      expect(radios[0].tabIndex).toBe(0);
      expect(
        radios.some((r) => r.getAttribute('aria-checked') === 'true'),
      ).toBe(false);
    }

    const radios = within(groups[0]).getAllByRole('radio');
    radios[0].focus();
    expect(radios[0]).toHaveFocus();

    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(radios[1]).toHaveFocus();
    // Arrows move focus only: nothing is checked or saved yet.
    expect(radios[1]).toHaveAttribute('aria-checked', 'false');
    expect(radios[0]).toHaveAttribute('aria-checked', 'false');

    fireEvent.keyDown(radios[1], { key: 'ArrowDown' });
    expect(radios[2]).toHaveFocus();
    fireEvent.keyDown(radios[2], { key: 'ArrowLeft' });
    expect(radios[1]).toHaveFocus();
    fireEvent.keyDown(radios[1], { key: 'End' });
    expect(radios[5]).toHaveFocus();
    expect(radios[5]).toHaveTextContent(/Didn't come up today/);
    fireEvent.keyDown(radios[5], { key: 'ArrowRight' });
    expect(radios[0]).toHaveFocus();
    fireEvent.keyDown(radios[0], { key: 'ArrowUp' });
    expect(radios[5]).toHaveFocus();
    fireEvent.keyDown(radios[5], { key: 'Home' });
    expect(radios[0]).toHaveFocus();

    // Other groups are untouched by this group's keyboard flow.
    const other = within(groups[1]).getAllByRole('radio');
    expect(other[0].tabIndex).toBe(0);
    expect(
      other.some((r) => r.getAttribute('aria-checked') === 'true'),
    ).toBe(false);
  });

  it('egogram rating: Enter/Space confirms the focused option', () => {
    localStorage.setItem('psw_checkin_learned_guest', '1');
    render(<DailyCheckIn />);

    const group = screen.getAllByRole('radiogroup')[0];
    const radios = within(group).getAllByRole('radio');
    radios[0].focus();
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    fireEvent.keyDown(radios[1], { key: 'ArrowRight' });
    expect(radios[2]).toHaveFocus();
    expect(radios[2]).toHaveAttribute('aria-checked', 'false');

    // Native button activation is what Enter/Space fire in a browser.
    fireEvent.click(radios[2]);
    expect(radios[2]).toHaveAttribute('aria-checked', 'true');
    expect(radios[2]).toHaveFocus();
    expect(radios[2].tabIndex).toBe(0);

    // Arrow away without confirming keeps the confirmed value.
    fireEvent.keyDown(radios[2], { key: 'ArrowRight' });
    expect(radios[3]).toHaveFocus();
    expect(radios[2]).toHaveAttribute('aria-checked', 'true');
    expect(radios[3]).toHaveAttribute('aria-checked', 'false');

    // Confirming "Didn't come up today" checks it as its own radio.
    fireEvent.keyDown(radios[3], { key: 'End' });
    fireEvent.click(radios[5]);
    expect(radios[5]).toHaveAttribute('aria-checked', 'true');
    expect(radios[2]).toHaveAttribute('aria-checked', 'false');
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

describe('DailyCheckIn honest backfill (#500)', () => {
  it('offers the last 7 days and stamps a backfilled day with the real logged time', async () => {
    localStorage.clear();
    localStorage.setItem('psw_checkin_learned_guest', '1');
    const { localDateKey, shiftDateKey, isBackfilledCheckin } = await import(
      '../lib/checkin'
    );
    const today = localDateKey();
    const threeDaysAgo = shiftDateKey(today, -3);
    render(<DailyCheckIn />);
    const group = screen.getByRole('group', {
      name: /Choose a day \(today or one of the last 7 days\)/,
    });
    expect(within(group).getAllByRole('button')).toHaveLength(7);
    // No date older than 6 days ago is offered.
    expect(
      within(group).queryByRole('button', {
        name: new RegExp(shiftDateKey(today, -7).slice(5)),
      }),
    ).toBeNull();
    fireEvent.click(
      within(group).getByRole('button', {
        name: new RegExp(threeDaysAgo.slice(5)),
      }),
    );
    expect(
      await screen.findByText(/marked “logged later” with today’s date/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /more Activities/i }));
    fireEvent.click(screen.getByRole('button', { name: /Save check-in/i }));
    expect(
      await screen.findByRole('status', {}, { timeout: 5000 }),
    ).toHaveTextContent(/Saved|filled in later/);
    const saved = await readLocalCheckIns(null);
    const entry = saved.find((c) => c.date === threeDaysAgo);
    expect(entry).toBeTruthy();
    // Provenance is today (real logging time), never backdated.
    expect(localDateKey(new Date(entry!.loggedAt ?? 0))).toBe(today);
    expect(isBackfilledCheckin(entry!)).toBe(true);
  });
});
