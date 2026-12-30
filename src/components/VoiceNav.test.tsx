import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import VoiceNav from './VoiceNav';
import { LanguageProvider } from '../i18n/LanguageContext';
import { VOICE_NAV_KEY } from '../lib/comfortPrefs';
import type { VoiceNavTarget } from '../lib/voiceNavigation';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));
vi.mock('../lib/db', () => ({
  getUserDoc: vi.fn().mockResolvedValue(null),
  setUserDoc: vi.fn().mockResolvedValue(undefined),
}));

function renderNav(crisisOpen = false) {
  const onNavigate = vi.fn<(target: VoiceNavTarget) => void>();
  render(
    <LanguageProvider>
      <VoiceNav crisisOpen={crisisOpen} onNavigate={onNavigate} />
    </LanguageProvider>,
  );
  return onNavigate;
}

describe('VoiceNav UI (#455)', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    localStorage.clear();
    delete (window as unknown as Record<string, unknown>).SpeechRecognition;
  });

  it('renders nothing by default (opt-in, default off)', () => {
    renderNav();
    expect(screen.queryByRole('button', { name: /tap and speak/i })).toBeNull();
  });

  it('says honestly when on-device recognition is unavailable, never cloud', async () => {
    localStorage.setItem(VOICE_NAV_KEY, '1');
    const onNavigate = renderNav();
    fireEvent.click(screen.getByRole('button', { name: /tap and speak/i }));
    expect(
      await screen.findByText(/isn't available in this browser/i),
    ).toBeTruthy();
    expect(screen.getByText(/will not be sent to a server/i)).toBeTruthy();
    expect(onNavigate).not.toHaveBeenCalled();
    // Tap alternative still works.
    fireEvent.click(screen.getByRole('button', { name: 'Breathing' }));
    expect(onNavigate).toHaveBeenCalledWith('breathing');
  });

  it('listens only after tap, requires processLocally, navigates on match', async () => {
    localStorage.setItem(VOICE_NAV_KEY, '1');
    const instances: Record<string, unknown>[] = [];
    class FakeRecognition {
      lang = '';
      processLocally = false;
      interimResults = true;
      continuous = true;
      maxAlternatives = 0;
      onresult: unknown = null;
      onerror: unknown = null;
      onend: unknown = null;
      start = vi.fn(() => {
        const cb = this.onresult as (e: unknown) => void;
        cb({ results: [[{ transcript: 'open breathing' }]] });
      });
      stop = vi.fn();
      constructor() {
        instances.push(this as unknown as Record<string, unknown>);
      }
      static available = vi.fn().mockResolvedValue('available');
    }
    (window as unknown as Record<string, unknown>).SpeechRecognition =
      FakeRecognition;
    const onNavigate = renderNav();
    expect(instances).toHaveLength(0); // no mic before explicit tap
    fireEvent.click(screen.getByRole('button', { name: /tap and speak/i }));
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith('breathing'));
    expect(instances[0].processLocally).toBe(true);
    expect(FakeRecognition.available).toHaveBeenCalledWith({
      langs: ['en-US'],
      processLocally: true,
    });
  });

  it('never leaves a crisis screen without on-screen confirmation', async () => {
    localStorage.setItem(VOICE_NAV_KEY, '1');
    const onNavigate = renderNav(true);
    fireEvent.click(screen.getByRole('button', { name: 'Breathing' }));
    expect(onNavigate).not.toHaveBeenCalled();
    expect(screen.getByText(/999 stays available/i)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /stay here/i }));
    expect(onNavigate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Breathing' }));
    fireEvent.click(screen.getByRole('button', { name: /yes, leave/i }));
    expect(onNavigate).toHaveBeenCalledWith('breathing');
  });

  it('emergency tap goes straight to the 999 screen, no confirmation', () => {
    localStorage.setItem(VOICE_NAV_KEY, '1');
    const onNavigate = renderNav(true);
    fireEvent.click(screen.getByRole('button', { name: /emergency 999/i }));
    expect(onNavigate).toHaveBeenCalledWith('emergency');
  });
});
