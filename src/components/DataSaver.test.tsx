import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readDataSaverPreference, writeDataSaverPreference } from '../lib/dataSaver';
import { DataSaverSettings, DataSaverSuggestion } from './DataSaver';

vi.mock('../i18n/LanguageContext', () => ({
  useLanguage: () => ({
    tr: (en: string) => en,
    t: (key: string) => key,
    language: 'en',
  }),
}));

function setConnection(connection: unknown) {
  Object.defineProperty(window.navigator, 'connection', {
    value: connection,
    configurable: true,
  });
}

describe('data-saver UI (#388)', () => {
  beforeEach(() => {
    localStorage.clear();
    setConnection(undefined);
  });

  it('Settings opt-in persists and links to the text-only page', () => {
    render(<DataSaverSettings />);
    const toggle = screen.getByRole('switch', {
      name: 'Data-saver crisis mode',
    });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);
    expect(readDataSaverPreference().on).toBe(true);
    expect(
      screen.getByRole('link', { name: 'Open the text-only crisis page' }),
    ).toHaveAttribute('href', '/crisis.html');
  });

  it('suggests the mode on a slow connection and remembers dismissal', () => {
    setConnection({ effectiveType: '2g' });
    render(<DataSaverSuggestion />);
    expect(screen.getByText(/connection looks slow/)).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Dismiss data-saver suggestion' }),
    );
    expect(screen.queryByText(/connection looks slow/)).not.toBeInTheDocument();
    expect(readDataSaverPreference().suggestionDismissed).toBe(true);
  });

  it('does not suggest on fast connections or when already on', () => {
    setConnection({ effectiveType: '4g', downlink: 10 });
    const { unmount } = render(<DataSaverSuggestion />);
    expect(screen.queryByText(/connection looks slow/)).not.toBeInTheDocument();
    unmount();
    writeDataSaverPreference({ on: true });
    setConnection({ effectiveType: '2g' });
    render(<DataSaverSuggestion />);
    expect(screen.queryByText(/connection looks slow/)).not.toBeInTheDocument();
  });
});
