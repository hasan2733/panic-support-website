import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { LanguageProvider } from '../i18n/LanguageContext';
import { DEFAULT_CALM_SETUP } from '../lib/calmSetup';
import CalmExtras from './CalmExtras';

vi.mock('../context/AuthContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../context/AuthContext')>();
  return {
    ...actual,
    useAuth: () => ({ user: null, loading: false, authError: null, logOut: vi.fn() }),
  };
});

function renderExtras() {
  return render(
    <AuthProvider>
      <LanguageProvider>
        <CalmExtras setup={structuredClone(DEFAULT_CALM_SETUP)} />
      </LanguageProvider>
    </AuthProvider>,
  );
}

describe('CalmExtras', () => {
  beforeEach(() => localStorage.clear());

  it('shows offline, practice, insights and printable cards', () => {
    renderExtras();
    expect(screen.getByText('Offline pack')).toBeTruthy();
    expect(screen.getByText('Practice my plan')).toBeTruthy();
    expect(screen.getByText('What helps me')).toBeTruthy();
    expect(screen.getByText('Printable card')).toBeTruthy();
  });

  it('rehearsal is local practice with an exit', () => {
    renderExtras();
    fireEvent.click(screen.getByText('Start practice'));
    expect(screen.getByText(/Practice — nothing is sent/)).toBeTruthy();
    fireEvent.click(screen.getByText('Stop'));
    expect(screen.getByText('Start practice')).toBeTruthy();
  });

  it('ratings build an insight only with enough data', () => {
    renderExtras();
    fireEvent.click(screen.getByText('Helpful'));
    fireEvent.click(screen.getByText('Helpful'));
    expect(screen.queryByText(/You found Grounding helpful/)).toBeNull();
    fireEvent.click(screen.getByText('Helpful'));
    expect(screen.getByText(/You found Grounding helpful 3 of 3/)).toBeTruthy();
  });
});
