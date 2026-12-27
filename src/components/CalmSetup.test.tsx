import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageContext';
import { AuthProvider } from '../context/AuthContext';
import CalmSetupScreen, { CommunicationCard, NonBreathingPath, RecoveryPlanRunner } from './CalmSetup';
import { DEFAULT_CALM_SETUP, readCalmSetup } from '../lib/calmSetup';

vi.mock('../context/AuthContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../context/AuthContext')>();
  return {
    ...actual,
    useAuth: () => ({ user: null, loading: false, authError: null, logOut: vi.fn() }),
  };
});

const wrap = (node: React.ReactNode) =>
  render(
    <AuthProvider>
      <LanguageProvider>{node}</LanguageProvider>
    </AuthProvider>,
  );

beforeEach(() => localStorage.clear());

describe('CalmSetupScreen', () => {
  it('builds and persists a plan, sensory profile and discreet mode', () => {
    wrap(<CalmSetupScreen onQuickExit={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Where am I?' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show my card' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Larger text' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Discreet mode' }));
    const saved = readCalmSetup(null);
    expect(saved.plan).toEqual(['orient', 'card']);
    expect(saved.sensory.largeText).toBe(true);
    expect(saved.discreet).toBe(true);
    expect(screen.getByRole('button', { name: 'Quick exit' })).toBeInTheDocument();
  });
});

describe('RecoveryPlanRunner', () => {
  it('walks steps with skip/stop and shows the card step', () => {
    const setup = { ...structuredClone(DEFAULT_CALM_SETUP), plan: ['orient', 'card'] as const };
    wrap(<RecoveryPlanRunner setup={{ ...setup, plan: [...setup.plan] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start my plan' }));
    expect(screen.getByText(/Step 1 of 2/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(screen.getByText(/feeling very uncomfortable/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
    expect(screen.getByRole('button', { name: 'Start my plan' })).toBeInTheDocument();
  });
});

describe('CommunicationCard', () => {
  it('switches BN/EN and hides read-aloud in no-sound mode', () => {
    const setup = structuredClone(DEFAULT_CALM_SETUP);
    const { rerender } = wrap(<CommunicationCard setup={setup} />);
    fireEvent.click(screen.getByRole('button', { name: 'বাংলা' }));
    expect(screen.getByText(/অস্বস্তি অনুভব করছি/)).toBeInTheDocument();
    setup.sensory.noSound = true;
    rerender(
      <AuthProvider>
        <LanguageProvider>
          <CommunicationCard setup={setup} />
        </LanguageProvider>
      </AuthProvider>,
    );
    expect(screen.queryByRole('button', { name: /Read aloud|পড়ে শোনান/ })).toBeNull();
  });
});

describe('NonBreathingPath', () => {
  it('offers sense categories without breathing instructions', () => {
    wrap(<NonBreathingPath />);
    fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
    expect(screen.getByText(/furthest sound/)).toBeInTheDocument();
  });
});
