// @ts-expect-error node builtins have no types in this project
import { readFileSync } from 'node:fs';
// @ts-expect-error node builtins have no types in this project
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import DramaTriangleGame from './DramaTriangleGame';
import { useAuth } from '../context/AuthContext';
import {
  RECENT_STORAGE_KEY,
  REFLECTION_STORAGE_KEY,
  SCENARIOS,
  recentStorageKey,
  reflectionStorageKey,
  type ReflectionEntry,
} from '../lib/dramaTriangle';

vi.mock('../context/AuthContext', () => ({ useAuth: vi.fn() }));

const setUser = (uid: string | null) =>
  vi
    .mocked(useAuth)
    .mockReturnValue({ user: uid ? { uid } : null } as ReturnType<typeof useAuth>);

const seedReflection = (scope: string | undefined, trigger: string) => {
  const entry: ReflectionEntry = {
    id: trigger,
    date: '2026-12-24',
    scenarioId: 'family-marks',
    enteredAs: 'victim',
    path: ['victim', 'adult'],
    exited: true,
    trigger,
  };
  localStorage.setItem(reflectionStorageKey(scope), JSON.stringify([entry]));
};

const seedRecentExcept = (...keep: string[]) =>
  localStorage.setItem(
    RECENT_STORAGE_KEY,
    JSON.stringify(SCENARIOS.map((s) => s.id).filter((id) => !keep.includes(id))),
  );

describe('DramaTriangleGame', () => {
  // Reflections are encrypted at rest (#377); jsdom needs a fake
  // IndexedDB for the device key or writes stay memory-only.
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    setUser(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('teaches roles first, then runs an interactive practice with reflection saved', async () => {
    // Only family-marks is unplayed this round, so the rotating pick is forced.
    seedRecentExcept('family-marks');
    render(<DramaTriangleGame />);
    expect(screen.getByText(/Mind Game Practice: Drama Triangle/)).toBeInTheDocument();
    expect(screen.getByText(/never a label for any person/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Start a practice/ }));
    expect(
      screen.getByRole('heading', { name: 'Family: the marks question' }),
    ).toBeInTheDocument();
    // Pick entry role, then choose the Adult exit each step (its position
    // is shuffled per step, so find it by text, not by slot).
    fireEvent.click(screen.getByRole('button', { name: 'Victim' }));
    const family = SCENARIOS.find((sc) => sc.id === 'family-marks')!;
    for (const step of family.steps) {
      const adult = step.choices.find((ch) => ch.position === 'adult')!;
      const button = screen
        .getAllByRole('button')
        .find((b) => b.textContent === adult.text.en);
      fireEvent.click(button!);
    }
    expect(screen.getByText(/You found an Adult exit/)).toBeInTheDocument();
    // Encrypted at rest (#377): an AES-GCM envelope, no plaintext log.
    await waitFor(() => {
      const raw = localStorage.getItem('psw_drama_triangle_reflections_v1');
      expect(raw).toBeTruthy();
      expect(JSON.parse(raw as string)).toMatchObject({ v: 2 });
      expect(raw).not.toContain('family-marks');
    });
    // Playing counts the scenario into the round so the next play differs.
    expect(localStorage.getItem(RECENT_STORAGE_KEY)).toContain('family-marks');

    fireEvent.click(screen.getByRole('button', { name: 'See my reflection' }));
    expect(screen.getByText(/Most-entered corner so far: Victim/)).toBeInTheDocument();
  });

  it('picker lists all 12 scenarios, marks played ones, and surprise avoids them', () => {
    seedRecentExcept('family-marks', 'class-group');
    vi.spyOn(Math, 'random').mockReturnValue(0);
    render(<DramaTriangleGame />);
    fireEvent.click(screen.getByRole('button', { name: /Start a practice/ }));

    const buttons = screen.getAllByRole('button');
    for (const scenario of SCENARIOS) {
      expect(
        buttons.some((b) => b.textContent?.includes(scenario.title.en)),
      ).toBe(true);
    }
    expect(screen.getAllByText(/· played this round/).length).toBe(SCENARIOS.length - 2);
    // First unplayed scenario is current; surprise must pick the other unplayed one.
    expect(
      screen.getByRole('heading', { name: 'Family: the marks question' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Surprise me/ }));
    expect(
      screen.getByRole('heading', { name: 'Class: the group project' }),
    ).toBeInTheDocument();

    // Any scenario can be replayed by tapping its card.
    const roommate = screen
      .getAllByRole('button')
      .find((b) => b.textContent?.includes('Roommate: dishes and noise'));
    fireEvent.click(roommate!);
    expect(
      screen.getByRole('heading', { name: 'Roommate: dishes and noise' }),
    ).toBeInTheDocument();
  });

  it('keeps reflections and played round scoped to the signed-in account', () => {
    setUser('user-a');
    seedReflection(undefined, 'guest-trigger');
    seedReflection('user-a', 'account-trigger');
    // Guest round has only family-marks left; account round only exam-eve.
    seedRecentExcept('family-marks');
    localStorage.setItem(
      recentStorageKey('user-a'),
      JSON.stringify(SCENARIOS.map((sc) => sc.id).filter((id) => id !== 'exam-eve')),
    );
    render(<DramaTriangleGame />);
    fireEvent.click(screen.getByRole('button', { name: /Start a practice/ }));
    expect(
      screen.getByRole('heading', { name: 'Exam: one week, huge syllabus' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'My reflection' }));
    expect(screen.getByText('account-trigger')).toBeInTheDocument();
    expect(screen.queryByText('guest-trigger')).not.toBeInTheDocument();
    expect(localStorage.getItem(REFLECTION_STORAGE_KEY)).toContain('guest-trigger');
  });

  it('deletes the reflection log from Reflect mode after confirming', async () => {
    seedReflection(undefined, 'delete-me-trigger');
    render(<DramaTriangleGame />);
    fireEvent.click(screen.getByRole('button', { name: 'My reflection' }));
    expect(screen.getByText('delete-me-trigger')).toBeInTheDocument();

    // Cancel keeps the log.
    fireEvent.click(screen.getByRole('button', { name: 'Delete my reflection log' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('delete-me-trigger')).toBeInTheDocument();

    // Confirm clears it, storage included.
    fireEvent.click(screen.getByRole('button', { name: 'Delete my reflection log' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    expect(await screen.findByText(/No practice yet/)).toBeInTheDocument();
    expect(localStorage.getItem(REFLECTION_STORAGE_KEY)).toBeNull();
  });

  it('spot-the-role quiz gives gentle feedback', () => {
    render(<DramaTriangleGame />);
    fireEvent.click(screen.getByRole('button', { name: 'Spot the role' }));
    fireEvent.click(screen.getByRole('button', { name: 'Rescuer' }));
    expect(screen.getByText(/Yes —/)).toBeInTheDocument();
  });

  it('marker animation is disabled under prefers-reduced-motion (#290)', () => {
    const { container } = render(<DramaTriangleGame />);
    const marker = container.querySelector('.drama-triangle-marker');
    expect(marker).not.toBeNull();
    // No inline transition: motion is owned by the CSS class so the
    // reduced-motion rule below can actually switch it off.
    expect(marker?.getAttribute('style') ?? '').not.toContain('transition');
    // Read from disk: Vitest stubs CSS imports to '' (see contrast.test.ts).
    const css = readFileSync(resolve('src/index.css'), 'utf8');
    expect(css).toMatch(
      /\.drama-triangle-marker\s*\{[^}]*transition:\s*cx 0\.7s ease, cy 0\.7s ease;/,
    );
    expect(css).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.drama-triangle-marker\s*\{[^}]*transition:\s*none;/,
    );
  });
});
