import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../context/AuthContext';
import { LanguageProvider } from '../../i18n/LanguageContext';
import CompanionPrototype from './CompanionPrototype';

// Real-device QA matrix (#558): keyboard overlay + mic lifecycle
// regressions that jsdom can reproduce without a physical phone.
const runCompanionTurn = vi.fn();
vi.mock('./turnEngine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./turnEngine')>();
  return {
    ...actual,
    runCompanionTurn: (args: unknown) => runCompanionTurn(args),
  };
});

function renderPanel() {
  // Device QA runs after AI consent; the consent card has its own test.
  try {
    const raw = localStorage.getItem('psw_companion_prefs');
    const prefs = raw ? JSON.parse(raw) : {};
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ ...prefs, aiConsentSeen: true }),
    );
  } catch {
    /* storage unavailable */
  }
  return render(
    <AuthProvider>
      <LanguageProvider>
        <CompanionPrototype />
      </LanguageProvider>
    </AuthProvider>,
  );
}

class FakeRecognition {
  lang = '';
  interimResults = false;
  continuous = false;
  maxAlternatives = 1;
  onresult: ((e: unknown) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  start() {}
  stop() {
    this.onend?.();
  }
}

function stubRecognition(startImpl?: () => void) {
  const instances: FakeRecognition[] = [];
  class Stub extends FakeRecognition {
    start() {
      instances.push(this);
      startImpl?.();
    }
  }
  vi.stubGlobal('SpeechRecognition', Stub);
  return instances;
}

describe('companion device QA (#558)', () => {
  beforeEach(() => {
    localStorage.clear();
    runCompanionTurn.mockReset();
    window.history.replaceState(null, '', '/?companion=1');
    localStorage.setItem('psw_companion_choice', 'joya');
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true }),
    );
  });

  it('composer rides above an iOS overlay keyboard and keeps one sticky tel:999', () => {
    renderPanel();
    const composer = document.querySelector(
      '[data-companion-composer]',
    ) as HTMLElement | null;
    expect(composer).not.toBeNull();
    // --keyboard-height is 0 on Android (layout already resized) and
    // the overlay height on iOS, so the same rule is safe on both.
    expect(composer?.style.bottom).toContain('--keyboard-height');
    expect(composer?.querySelector('textarea')).not.toBeNull();
    expect(composer?.querySelector('button[type="submit"]')).not.toBeNull();
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
  });

  it('crisis while typing dismisses the keyboard and keeps the only 999 reachable', async () => {
    runCompanionTurn.mockResolvedValue({
      reply: 'Please call 999 now.',
      mode: 'crisis',
      expression: 'concerned',
      source: 'fixed',
      citations: [],
    });
    renderPanel();
    const box = screen.getByLabelText(/Message Joya/);
    box.focus();
    fireEvent.change(box, { target: { value: 'help me' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    const dialog = await screen.findByRole('alertdialog');
    // Three-band crisis geometry lives in CSS (.cp-crisis): face band
    // above, card, reserved composer band below — composer visible
    // (not hidden) but inert while the card is open.
    expect(dialog.className).toContain('cp-crisis');
    expect(
      document.querySelector('.cp-panel-footer')?.hasAttribute('hidden'),
    ).toBe(false);
    expect(document.activeElement).not.toBe(box);
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    // The composer stays mounted (quiet reassurance) but the popup
    // above it carries the single call button.
    expect(
      document.querySelector('[data-companion-composer] textarea'),
    ).not.toBeNull();
    expect(screen.getByRole('link', { name: /Call 999 now/ })).toHaveAttribute(
      'href',
      'tel:999',
    );
  });

  it('mic press is scroll-proof and a start failure is explained quietly', () => {
    stubRecognition(() => {
      throw new Error('no engine');
    });
    localStorage.setItem('psw_companion_mic_consent_v1', '1');
    try {
      renderPanel();
      const mic = screen.getByRole('button', { name: /Hold to talk/ });
      expect(mic.className).toContain('touch-none');
      // A vector mic icon renders even when the device lacks an emoji font.
      expect(mic.querySelector('svg')).not.toBeNull();
      boxFocusAndMic();
      expect(document.activeElement).not.toBe(
        screen.getByLabelText(/Message Joya/),
      );
      // Second press must not throw from stale recognition state.
      fireEvent.click(mic);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('missing microphone (audio-capture) gives a device-level notice and stops listening', async () => {
    const instances = stubRecognition();
    localStorage.setItem('psw_companion_mic_consent_v1', '1');
    try {
      renderPanel();
      fireEvent.click(screen.getByRole('button', { name: /Hold to talk/ }));
      expect(instances).toHaveLength(1);
      instances[0].onerror?.({ error: 'audio-capture' });
      expect(
        await screen.findByText(/No microphone was found on this device/),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /Hold to talk/ }),
      ).toHaveAttribute('aria-pressed', 'false');
      expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

function boxFocusAndMic() {
  const box = screen.getByLabelText(/Message Joya/);
  box.focus();
  fireEvent.click(screen.getByRole('button', { name: /Hold to talk/ }));
  expect(
    screen.getByText(/Voice input could not start on this device/),
  ).toBeInTheDocument();
}
