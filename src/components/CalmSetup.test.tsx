import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageContext';
import { AuthProvider } from '../context/AuthContext';
import CalmSetupScreen, { CommunicationCard, NonBreathingPath, RecoveryPlanRunner } from './CalmSetup';
import {
  DEFAULT_CALM_SETUP,
  clearCalmSetupCache,
  readCalmSetup,
} from '../lib/calmSetup';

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

beforeEach(() => {
  localStorage.clear();
  // Encrypted writes persist async: drop the cache (bumping the
  // write generation) so a previous test's in-flight encrypt
  // cannot resurrect its setup after the clear above.
  clearCalmSetupCache(null);
});

describe('CalmSetupScreen', () => {
  it('builds and persists a plan, sensory profile and discreet mode', () => {
    wrap(<CalmSetupScreen onQuickExit={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Where am I?' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show my card' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Larger text' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Discreet mode' }));
    const saved = readCalmSetup(null).setup;
    expect(saved.plan).toEqual(['orient', 'card']);
    expect(saved.sensory.largeText).toBe(true);
    expect(saved.discreet).toBe(true);
    expect(screen.getByRole('button', { name: 'Quick exit' })).toBeInTheDocument();
  });

  it('shows exactly one direct tel:999 link even when stepping to the contact step', () => {
    wrap(<CalmSetupScreen onQuickExit={vi.fn()} sidebarExpanded />);
    const links999 = () => document.querySelectorAll('a[href="tel:999"]');
    expect(links999()).toHaveLength(1);
    expect(document.querySelectorAll('a[href="tel:09612119911"]')).toHaveLength(1);
    const strip = screen.getByRole('group', { name: 'Immediate crisis helplines' });
    // Expanded desktop sidebar already renders tel:999, so the strip hides at lg+.
    expect(strip.className).toContain('lg:hidden');

    fireEvent.click(screen.getByRole('button', { name: 'Start my plan' }));
    // Explicitly walk to and assert the "Contact my person" step before counting tel:999 links.
    let reachedContact = false;
    for (let i = 0; i < 6; i += 1) {
      if (screen.queryByRole('heading', { name: 'Contact my person' })) {
        reachedContact = true;
        break;
      }
      const next = screen.queryByRole('button', { name: 'Next step' });
      if (!next) break;
      fireEvent.click(next);
    }
    expect(reachedContact).toBe(true);
    expect(links999()).toHaveLength(1);
  });

  it('keeps the crisis strip visible on desktop when the sidebar is collapsed', () => {
    wrap(<CalmSetupScreen onQuickExit={vi.fn()} sidebarExpanded={false} />);
    const strip = screen.getByRole('group', { name: 'Immediate crisis helplines' });
    expect(strip.className).not.toContain('lg:hidden');
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
  });

  it('keeps standalone RecoveryPlanRunner tel:999 on the contact step (for PanicMode)', () => {
    // Plans require at least 2 steps (otherwise RecoveryPlanRunner falls back to SUGGESTED_PLAN).
    const setup = { ...structuredClone(DEFAULT_CALM_SETUP), plan: ['orient', 'contact'] as const };
    wrap(<RecoveryPlanRunner setup={{ ...setup, plan: [...setup.plan] }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start my plan' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(screen.getByRole('heading', { name: 'Contact my person' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Call 999 \(emergency\)/ })).toHaveAttribute('href', 'tel:999');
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

class FakeUtterance {
  text: string;
  rate = 1;
  lang = '';
  voice: unknown = null;
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(text: string) {
    this.text = text;
  }
}

describe('CommunicationCard read aloud', () => {
  const spoken: FakeUtterance[] = [];
  const synth = {
    speak: vi.fn((u: FakeUtterance) => spoken.push(u)),
    cancel: vi.fn(),
    getVoices: vi.fn(() => [] as unknown[]),
  };
  const bnVoice = { lang: 'bn-BD', name: 'Bangla', default: false, localService: true };
  const enVoice = { lang: 'en-US', name: 'English', default: true, localService: true };

  beforeEach(() => {
    spoken.length = 0;
    synth.speak.mockClear();
    synth.cancel.mockClear();
    synth.getVoices.mockReset().mockReturnValue([enVoice, bnVoice]);
    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal('SpeechSynthesisUtterance', FakeUtterance);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('reads a custom Bangla message with the Bangla voice', () => {
    const setup = {
      ...structuredClone(DEFAULT_CALM_SETUP),
      cardMessage: 'আমি অসুস্থ বোধ করছি। আমার পাশে থাকুন।',
    };
    wrap(<CommunicationCard setup={setup} />);
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }));
    expect(spoken.length).toBeGreaterThan(0);
    expect(spoken.every((u) => u.lang === 'bn-BD' && u.voice === bnVoice)).toBe(true);
  });

  it('reads a custom English message with the English voice', () => {
    const setup = {
      ...structuredClone(DEFAULT_CALM_SETUP),
      cardMessage: 'Please stay near me.',
    };
    wrap(<CommunicationCard setup={setup} />);
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }));
    expect(spoken.length).toBeGreaterThan(0);
    expect(spoken.every((u) => u.lang === 'en-US' && u.voice === enVoice)).toBe(true);
  });

  it('never reads Bangla in an English voice when no Bangla voice exists', () => {
    synth.getVoices.mockReturnValue([enVoice]);
    const setup = {
      ...structuredClone(DEFAULT_CALM_SETUP),
      cardMessage: 'আমি অসুস্থ বোধ করছি।',
    };
    wrap(<CommunicationCard setup={setup} />);
    fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }));
    expect(spoken).toEqual([]);
    expect(screen.getByRole('status')).toHaveTextContent(/No Bangla voice on this device/);
  });
});

describe('card storage disclosure', () => {
  it('tells the user the card words are encrypted on this device only', () => {
    wrap(<CalmSetupScreen onQuickExit={vi.fn()} />);
    expect(screen.getByText(/encrypted \(AES-GCM\)/)).toBeInTheDocument();
    expect(screen.getByText(/only on this device/)).toBeInTheDocument();
    expect(screen.queryByText(/not encrypted yet/)).toBeNull();
  });
});

describe('NonBreathingPath', () => {
  it('offers sense categories without breathing instructions', () => {
    wrap(<NonBreathingPath />);
    fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
    expect(screen.getByText(/furthest sound/)).toBeInTheDocument();
  });
});

describe('CalmSetupScreen My Calm Card (#213)', () => {
  it('shows the calm card at the top with safety line and Emergency callback, still one tel:999', () => {
    const onEmergency = vi.fn();
    wrap(<CalmSetupScreen onQuickExit={vi.fn()} onEmergency={onEmergency} />);
    expect(screen.getByText('When panic comes, I will…')).toBeInTheDocument();
    expect(
      screen.getByText('If you feel unsafe, seek urgent help'),
    ).toBeInTheDocument();
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Emergency help' }));
    expect(onEmergency).toHaveBeenCalledTimes(1);
    // Card sits above the plan grid.
    const card = screen.getByText('When panic comes, I will…');
    const steps = screen.getByText('My steps');
    expect(
      card.compareDocumentPosition(steps) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});
