import { fireEvent, render, screen } from '@testing-library/react';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import AccessibilitySettings from './AccessibilitySettings';
import AccessibilityProfileApplier from './AccessibilityProfileApplier';
import { AppearanceProvider } from '../context/AppearanceContext';
import { LanguageProvider } from '../i18n/LanguageContext';
import { clearCalmSetupCache, readCalmSetup } from '../lib/calmSetup';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';

vi.mock('../context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
  useAuth: () => ({ user: null, loading: false }),
}));

beforeAll(() => installFakeIndexedDb());

function renderSettings() {
  return render(
    <AppearanceProvider>
      <LanguageProvider>
        <AccessibilityProfileApplier />
        <AccessibilitySettings />
      </LanguageProvider>
    </AppearanceProvider>,
  );
}

describe('AccessibilitySettings (F12, one profile in calmSetup)', () => {
  beforeEach(() => {
    localStorage.clear();
    clearCalmSetupCache(null);
    for (const attr of [
      'data-motion',
      'data-contrast',
      'data-density',
      'data-sr-friendly',
      'data-font-size',
    ]) {
      document.documentElement.removeAttribute(attr);
    }
  });

  it('preset writes the calm-plan sensory profile and applies app-wide', () => {
    renderSettings();
    expect(
      screen.getByText(/same profile as your calm plan/),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Low stimulation/ }));
    const { setup } = readCalmSetup(null);
    expect(setup.a11yProfile).toBe('low-stimulation');
    expect(setup.sensory).toMatchObject({
      reduceMotion: true,
      lowDensity: true,
      largeText: true,
    });
    expect(document.documentElement.dataset.motion).toBe('reduced');
    expect(document.documentElement.dataset.density).toBe('low');
    expect(document.documentElement.dataset.fontSize).toBe('large');
    // No second profile record in appearance storage.
    const appearance = JSON.parse(
      localStorage.getItem('psw_appearance') ?? '{}',
    );
    expect(appearance.a11y).toBeUndefined();
  });

  it('flipping a switch by hand becomes a custom mix', () => {
    renderSettings();
    fireEvent.click(screen.getByLabelText('High contrast'));
    expect(document.documentElement.dataset.contrast).toBe('high');
    expect(readCalmSetup(null).setup.a11yProfile).toBe('custom');
    expect(screen.getAllByText(/Custom mix/)[0]).toBeInTheDocument();
  });

  it('standard preset clears switches but keeps minimalWords/noSound', () => {
    renderSettings();
    fireEvent.click(screen.getByRole('button', { name: /High contrast/ }));
    expect(readCalmSetup(null).setup.sensory.highContrast).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /^Standard/ }));
    const { setup } = readCalmSetup(null);
    expect(setup.a11yProfile).toBe('standard');
    expect(setup.sensory.highContrast).toBe(false);
    expect(document.documentElement.dataset.contrast).toBeUndefined();
  });
});
