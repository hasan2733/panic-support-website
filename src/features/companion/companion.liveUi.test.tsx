import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../context/AuthContext';
import { LanguageProvider } from '../../i18n/LanguageContext';
import CompanionPrototype from './CompanionPrototype';

const runCompanionTurn = vi.fn();
vi.mock('./turnEngine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./turnEngine')>();
  return {
    ...actual,
    runCompanionTurn: (args: unknown) => runCompanionTurn(args),
  };
});

function renderPanel() {
  return render(
    <AuthProvider>
      <LanguageProvider>
        <CompanionPrototype />
      </LanguageProvider>
    </AuthProvider>,
  );
}

describe('Zones C+E UI/live wiring', () => {
  beforeEach(() => {
    localStorage.clear();
    runCompanionTurn.mockReset();
    window.history.replaceState(null, '', '/?companion=1');
    localStorage.setItem('psw_companion_choice', 'joya');
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true, aiConsentSeen: true }),
    );
  });

  it('stage 3D | Picture chip is one tap on the main screen', async () => {
    renderPanel();
    const chip3d = screen.getByRole('button', { name: '3D' });
    expect(screen.getByRole('button', { name: 'Picture' })).toBeInTheDocument();
    expect(chip3d.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(chip3d);
    expect(chip3d.getAttribute('aria-pressed')).toBe('true');
    // Loading pill or honest error+retry — never silent fallback.
    await waitFor(() => {
      expect(
        screen.queryByText(/Loading 3D…/) ??
          screen.queryByText(/3D could not start/),
      ).toBeTruthy();
    });
  });

  it('3D gate reason is visible when low data pauses it', () => {
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({
        muted: true,
        aiConsentSeen: true,
        avatar3d: true,
        lowData: true,
      }),
    );
    renderPanel();
    expect(screen.getByText(/3D is paused by Low data/)).toBeInTheDocument();
  });

  it('chooser is reachable for a returning user, chat kept', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Choose companion' }));
    expect(
      await screen.findByText('Who would you like to sit with?'),
    ).toBeInTheDocument();
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: /Back to chat/ }));
    expect(await screen.findByLabelText(/Message Joya/)).toBeInTheDocument();
  });

  it('crisis fixed script is visible text, composer usable, one 999', async () => {
    runCompanionTurn.mockResolvedValue({
      reply: 'Please call 999 now.',
      mode: 'crisis',
      expression: 'concerned',
      source: 'fixed',
      citations: [],
    });
    renderPanel();
    fireEvent.change(screen.getByLabelText(/Message Joya/), {
      target: { value: 'I want to die' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    const dialog = await screen.findByRole('alertdialog');
    const matches = await screen.findAllByText(/please call 999 now/i);
    const fixed = matches.find((el) => dialog.contains(el))!;
    expect(fixed).toBeTruthy();
    expect(fixed.className).not.toContain('sr-only');
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    expect(
      document.querySelectorAll('a[href="tel:+8809612119911"]'),
    ).toHaveLength(1);
    // Composer + transcript stay usable in crisis (no inert/hide).
    const box = screen.getByLabelText(/Message Joya/) as HTMLTextAreaElement;
    expect(box.disabled).toBe(false);
    fireEvent.change(box, { target: { value: 'still here' } });
    expect(box.value).toBe('still here');
    expect(screen.getByText(/Your chat below is kept/)).toBeInTheDocument();
  });

  it('live talk: separate consent, auto-send after classification, re-listen', async () => {
    const instances: Record<string, unknown>[] = [];
    class FakeRecognition {
      lang = '';
      interimResults = false;
      continuous = false;
      maxAlternatives = 1;
      onresult: ((e: unknown) => void) | null = null;
      onend: (() => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      start() {
        instances.push(this as unknown as Record<string, unknown>);
      }
      stop() {
        this.onend?.();
      }
    }
    vi.stubGlobal('SpeechRecognition', FakeRecognition);
    const track = {
      stop: vi.fn(),
      getSettings: () => ({ echoCancellation: true }),
    };
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn(async () => ({
          getTracks: () => [track],
          getAudioTracks: () => [track],
        })),
      },
    });
    vi.stubGlobal(
      'AudioContext',
      class {
        resume = vi.fn(async () => undefined);
        close = vi.fn(async () => undefined);
        createMediaStreamSource = () => ({ connect: vi.fn() });
        createAnalyser = () => ({
          fftSize: 512,
          getByteTimeDomainData: (d: Uint8Array) => d.fill(128),
        });
      },
    );
    runCompanionTurn.mockResolvedValue({
      reply: 'I am here with you.',
      mode: 'friend',
      expression: 'smile',
      source: 'local',
      citations: [],
    });
    try {
      renderPanel();
      fireEvent.click(screen.getByRole('button', { name: 'Start live talk' }));
      // Separate live consent: continuous + auto-send + not stored.
      expect(await screen.findByText(/sent automatically/)).toBeInTheDocument();
      expect(
        screen.getByText(/does not record or store your audio/),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Use voice' }));
      await waitFor(() => expect(instances.length).toBeGreaterThanOrEqual(1));
      const rec = instances[0] as { onresult: (e: unknown) => void };
      const final = [
        { transcript: 'I feel anxious', confidence: 0.9 },
      ] as unknown as { isFinal: boolean };
      final.isFinal = true;
      rec.onresult({ resultIndex: 0, results: [final] });
      // Auto-sent: no review box, turn ran with heard text.
      await waitFor(() => expect(runCompanionTurn).toHaveBeenCalled());
      expect(screen.queryByLabelText(/Heard text, editable/)).toBeNull();
      expect((runCompanionTurn.mock.calls[0][0] as { text: string }).text).toBe(
        'I feel anxious',
      );
      // After the (muted) reply, mic re-opens by itself.
      await waitFor(() => expect(instances.length).toBeGreaterThanOrEqual(2), {
        timeout: 4000,
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
