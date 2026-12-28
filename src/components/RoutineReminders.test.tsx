import { fireEvent, render, screen, within } from '@testing-library/react';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import RoutineReminders from './RoutineReminders';
import {
  localDateKey,
  readRoutineItems,
  readRoutineLog,
  clearRoutineCache,
  upsertRoutineItem,
} from '../lib/routine';
import { __resetActiveDataScopeForTests } from '../lib/dataStores';

describe('RoutineReminders', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    clearRoutineCache(null);
    __resetActiveDataScopeForTests();
    vi.restoreAllMocks();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  // Pin the clock mid-minute so a minute/midnight rollover between
  // seeding the reminder and rendering cannot flake the due tests.
  const pinNow = () => {
    vi.useFakeTimers();
    const now = new Date(2026, 11, 27, 10, 30, 0);
    vi.setSystemTime(now);
    return now;
  };

  it('shows an empty state and adds a reminder through the form', () => {
    render(<RoutineReminders />);
    expect(screen.getByText('No reminders yet')).toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'Add reminder' })[0]);
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Morning tablet' },
    });
    fireEvent.change(screen.getByLabelText('Time 1'), {
      target: { value: '08:00' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(readRoutineItems()).toHaveLength(1);
    expect(readRoutineItems()[0].name).toBe('Morning tablet');
    expect(screen.getByText('All reminders')).toBeInTheDocument();
    expect(screen.getAllByText('Morning tablet').length).toBeGreaterThan(0);
  });

  it('rejects a blank name/time with field errors and focus on the name', () => {
    render(<RoutineReminders />);
    fireEvent.click(screen.getAllByRole('button', { name: 'Add reminder' })[0]);
    fireEvent.change(screen.getByLabelText('Time 1'), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    const name = screen.getByLabelText('Name');
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveFocus();
    expect(
      document.getElementById(name.getAttribute('aria-describedby')!),
    ).toHaveTextContent('Enter a name first.');
    const time = screen.getByLabelText('Time 1');
    expect(time).toHaveAttribute('aria-invalid', 'true');
    expect(
      document.getElementById(time.getAttribute('aria-describedby')!),
    ).toHaveTextContent('Add at least one time.');
    expect(readRoutineItems()).toHaveLength(0);
  });

  it('marks today’s occurrence taken and records the log', () => {
    const now = pinNow();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    upsertRoutineItem({
      name: 'Due tablet',
      type: 'medicine',
      times: [`${hh}:${mm}`],
    });

    render(<RoutineReminders />);
    const todayCard = screen.getByText('Today').closest('div')!.parentElement!;
    expect(within(todayCard).getByText('Due now')).toBeInTheDocument();
    fireEvent.click(within(todayCard).getByRole('button', { name: 'Taken' }));

    const log = readRoutineLog();
    expect(log).toHaveLength(1);
    expect(log[0].status).toBe('taken');
    expect(log[0].scheduledFor).toBe(`${localDateKey(now)}T${hh}:${mm}`);
    expect(within(todayCard).getByText('Taken')).toBeInTheDocument();
  });

  it('snoozes and skips from the today list', () => {
    const now = pinNow();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    upsertRoutineItem({
      name: 'Walk',
      type: 'exercise',
      times: [`${hh}:${mm}`],
    });

    render(<RoutineReminders />);
    fireEvent.click(screen.getByRole('button', { name: 'Snooze 10 min' }));
    expect(readRoutineLog()[0].snoozedUntil).toBeTruthy();
    expect(screen.getByText(/snoozed for 10 minutes/)).toBeInTheDocument();

    // After snoozing it is upcoming again; skip is still offered.
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect(readRoutineLog()[0].status).toBe('skipped');
    expect(readRoutineLog()[0].snoozedUntil).toBeUndefined();
  });

  it('states the open-tab limit, disclaimer and calendar export', () => {
    upsertRoutineItem({ name: 'Tablet', type: 'medicine', times: ['08:00'] });
    render(<RoutineReminders />);
    expect(screen.getByText(/only while this app is open/)).toBeInTheDocument();
    expect(screen.getByText(/no medical advice/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Export all to calendar/ }),
    ).toBeInTheDocument();
  });
});
