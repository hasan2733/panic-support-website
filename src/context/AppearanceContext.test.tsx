import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ACCENTS,
  AppearanceProvider,
  THEMES,
  useAppearance,
} from './AppearanceContext';

function ThemeProbe() {
  const { theme, setTheme } = useAppearance();
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      {THEMES.map((option) => (
        <button key={option} type="button" onClick={() => setTheme(option)}>
          {option}
        </button>
      ))}
    </div>
  );
}

describe('AppearanceContext themes', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-accent');
  });

  it('offers day/night/read plus the five new calm themes', () => {
    expect(THEMES).toEqual([
      'day',
      'sage',
      'ocean',
      'harbor',
      'sand',
      'lavender',
      'rose',
      'read',
      'night',
      'moss',
      'midnight',
      'dusk',
    ]);
  });

  it('persists a new theme choice and applies it to the document', () => {
    render(
      <AppearanceProvider>
        <ThemeProbe />
      </AppearanceProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'ocean' }));
    expect(screen.getByTestId('theme')).toHaveTextContent('ocean');
    expect(document.documentElement.dataset.theme).toBe('ocean');
    expect(JSON.parse(localStorage.getItem('psw_appearance') ?? '{}')).toMatchObject({
      theme: 'ocean',
    });
  });

  it('restores a saved new theme on load', () => {
    localStorage.setItem(
      'psw_appearance',
      JSON.stringify({ theme: 'midnight', fontSize: 'large' }),
    );
    render(
      <AppearanceProvider>
        <ThemeProbe />
      </AppearanceProvider>,
    );
    expect(screen.getByTestId('theme')).toHaveTextContent('midnight');
    expect(document.documentElement.dataset.theme).toBe('midnight');
  });

  it('falls back to day for an unknown saved theme', () => {
    localStorage.setItem(
      'psw_appearance',
      JSON.stringify({ theme: 'neon', fontSize: 'normal' }),
    );
    render(
      <AppearanceProvider>
        <ThemeProbe />
      </AppearanceProvider>,
    );
    expect(screen.getByTestId('theme')).toHaveTextContent('day');
  });
});

function AccentProbe() {
  const { accent, setAccent } = useAppearance();
  return (
    <div>
      <span data-testid="accent">{accent}</span>
      {ACCENTS.map((option) => (
        <button
          key={option}
          type="button"
          onClick={() => setAccent(option)}
        >
          {`accent-${option}`}
        </button>
      ))}
    </div>
  );
}

describe('AppearanceContext accents (#199)', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.removeAttribute('data-accent');
  });

  it('offers sage/ocean/clay, defaulting to sage', () => {
    expect(ACCENTS).toEqual(['sage', 'teal', 'ocean', 'lavender', 'clay']);
    render(
      <AppearanceProvider>
        <AccentProbe />
      </AppearanceProvider>,
    );
    expect(screen.getByTestId('accent')).toHaveTextContent('sage');
    expect(document.documentElement.dataset.accent).toBe('sage');
  });

  it('persists an accent pick, applies data-accent, keeps theme/fontSize', () => {
    localStorage.setItem(
      'psw_appearance',
      JSON.stringify({ theme: 'night', fontSize: 'large' }),
    );
    render(
      <AppearanceProvider>
        <AccentProbe />
      </AppearanceProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'accent-ocean' }));
    expect(screen.getByTestId('accent')).toHaveTextContent('ocean');
    expect(document.documentElement.dataset.accent).toBe('ocean');
    expect(
      JSON.parse(localStorage.getItem('psw_appearance') ?? '{}'),
    ).toMatchObject({ theme: 'night', fontSize: 'large', accent: 'ocean' });
  });

  it('restores a saved accent and falls back to sage for unknown values', () => {
    localStorage.setItem(
      'psw_appearance',
      JSON.stringify({ theme: 'day', fontSize: 'normal', accent: 'clay' }),
    );
    const { unmount } = render(
      <AppearanceProvider>
        <AccentProbe />
      </AppearanceProvider>,
    );
    expect(screen.getByTestId('accent')).toHaveTextContent('clay');
    expect(document.documentElement.dataset.accent).toBe('clay');
    unmount();
    localStorage.setItem(
      'psw_appearance',
      JSON.stringify({ theme: 'day', fontSize: 'normal', accent: 'neon' }),
    );
    render(
      <AppearanceProvider>
        <AccentProbe />
      </AppearanceProvider>,
    );
    expect(screen.getByTestId('accent')).toHaveTextContent('sage');
  });
});

function ReadingSpacingProbe() {
  const { readingSpacing, setReadingSpacing } = useAppearance();
  return (
    <div>
      <span data-testid="reading-spacing">{readingSpacing}</span>
      <button type="button" onClick={() => setReadingSpacing('relaxed')}>
        relaxed
      </button>
      <button type="button" onClick={() => setReadingSpacing('default')}>
        default
      </button>
    </div>
  );
}

describe('AppearanceContext reading spacing (#489)', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-reading-spacing');
  });

  it('defaults to default spacing and applies data-reading-spacing', () => {
    render(
      <AppearanceProvider>
        <ReadingSpacingProbe />
      </AppearanceProvider>,
    );
    expect(screen.getByTestId('reading-spacing')).toHaveTextContent('default');
    expect(document.documentElement.dataset.readingSpacing).toBe('default');
    // First visit must not persist the default as an explicit choice.
    expect(localStorage.getItem('psw_appearance')).toBeNull();
  });

  it('persists a relaxed pick live, keeping theme/fontSize/accent', () => {
    localStorage.setItem(
      'psw_appearance',
      JSON.stringify({ theme: 'night', fontSize: 'large', accent: 'clay' }),
    );
    render(
      <AppearanceProvider>
        <ReadingSpacingProbe />
      </AppearanceProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'relaxed' }));
    expect(screen.getByTestId('reading-spacing')).toHaveTextContent('relaxed');
    expect(document.documentElement.dataset.readingSpacing).toBe('relaxed');
    expect(
      JSON.parse(localStorage.getItem('psw_appearance') ?? '{}'),
    ).toMatchObject({
      theme: 'night',
      fontSize: 'large',
      accent: 'clay',
      readingSpacing: 'relaxed',
    });
  });

  it('loads old saved values without the field, and unknown values, as default', () => {
    localStorage.setItem(
      'psw_appearance',
      JSON.stringify({ theme: 'ocean', fontSize: 'normal' }),
    );
    const { unmount } = render(
      <AppearanceProvider>
        <ReadingSpacingProbe />
      </AppearanceProvider>,
    );
    expect(screen.getByTestId('reading-spacing')).toHaveTextContent('default');
    unmount();
    localStorage.setItem(
      'psw_appearance',
      JSON.stringify({
        theme: 'ocean',
        fontSize: 'normal',
        readingSpacing: 'extra-wide',
      }),
    );
    render(
      <AppearanceProvider>
        <ReadingSpacingProbe />
      </AppearanceProvider>,
    );
    expect(screen.getByTestId('reading-spacing')).toHaveTextContent('default');
    expect(document.documentElement.dataset.readingSpacing).toBe('default');
  });

  it('restores a saved relaxed choice and follows other tabs', () => {
    localStorage.setItem(
      'psw_appearance',
      JSON.stringify({
        theme: 'day',
        fontSize: 'normal',
        readingSpacing: 'relaxed',
      }),
    );
    render(
      <AppearanceProvider>
        <ReadingSpacingProbe />
      </AppearanceProvider>,
    );
    expect(screen.getByTestId('reading-spacing')).toHaveTextContent('relaxed');
    localStorage.setItem(
      'psw_appearance',
      JSON.stringify({
        theme: 'day',
        fontSize: 'normal',
        readingSpacing: 'default',
      }),
    );
    fireEvent(window, new StorageEvent('storage', { key: 'psw_appearance' }));
    expect(screen.getByTestId('reading-spacing')).toHaveTextContent('default');
    expect(document.documentElement.dataset.readingSpacing).toBe('default');
  });
});

function LowStimulationProbe() {
  const { lowStimulation, setLowStimulation } = useAppearance();
  return (
    <div>
      <span data-testid="low-stimulation">{String(lowStimulation)}</span>
      <button type="button" onClick={() => setLowStimulation(true)}>
        low-on
      </button>
      <button type="button" onClick={() => setLowStimulation(false)}>
        low-off
      </button>
    </div>
  );
}

describe('AppearanceContext low stimulation (#375)', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.removeAttribute('data-low-stimulation');
  });

  it('defaults off, persists, and applies html[data-low-stimulation]', () => {
    render(
      <AppearanceProvider>
        <LowStimulationProbe />
      </AppearanceProvider>,
    );
    expect(screen.getByTestId('low-stimulation')).toHaveTextContent('false');
    expect(document.documentElement.dataset.lowStimulation).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'low-on' }));
    expect(screen.getByTestId('low-stimulation')).toHaveTextContent('true');
    expect(document.documentElement.dataset.lowStimulation).toBe('true');
    expect(
      JSON.parse(localStorage.getItem('psw_appearance') ?? '{}'),
    ).toMatchObject({ lowStimulation: true });
  });

  it('restores a saved choice; older saves without it load as off', () => {
    localStorage.setItem(
      'psw_appearance',
      JSON.stringify({ theme: 'night', lowStimulation: true }),
    );
    const { unmount } = render(
      <AppearanceProvider>
        <LowStimulationProbe />
      </AppearanceProvider>,
    );
    expect(screen.getByTestId('low-stimulation')).toHaveTextContent('true');
    unmount();
    localStorage.setItem(
      'psw_appearance',
      JSON.stringify({ theme: 'night', fontSize: 'large' }),
    );
    render(
      <AppearanceProvider>
        <LowStimulationProbe />
      </AppearanceProvider>,
    );
    expect(screen.getByTestId('low-stimulation')).toHaveTextContent('false');
  });
});
