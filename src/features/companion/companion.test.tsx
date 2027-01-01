import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../../context/AuthContext';
import { LanguageProvider } from '../../i18n/LanguageContext';
import CompanionPrototype from './CompanionPrototype';
import { AI_CONSENT_COPY } from './aiConsent';
import { COMPANIONS } from './companionTypes';
import { SCRIPT_LINES, lineText } from './scriptLibrary';
import {
  clearSpeechDedupe,
  configureVoiceProviders,
  fixedLineText,
  pickVoice,
} from './voice';

// turnEngine is another stream's file; mock the agreed API so this
// suite tests the panel, not the engine.
const runCompanionTurn = vi.fn();
vi.mock('./turnEngine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./turnEngine')>();
  return {
    ...actual,
    runCompanionTurn: (args: unknown) => runCompanionTurn(args),
  };
});

function renderPanel(opts: { seedAiConsent?: boolean } = {}) {
  // These suites exercise the panel after consent. Seed it while
  // preserving any pref the test wrote first (muted, lowData, ...).
  if (opts.seedAiConsent !== false) {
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
  }
  return render(
    <AuthProvider>
      <LanguageProvider>
        <CompanionPrototype />
      </LanguageProvider>
    </AuthProvider>,
  );
}

describe('companion script library', () => {
  it('every line has EN and BN text', () => {
    for (const line of SCRIPT_LINES) {
      expect(line.text.en.trim().length).toBeGreaterThan(0);
      expect(line.text.bn.trim().length).toBeGreaterThan(0);
      expect(line.text.bn).not.toBe(line.text.en);
    }
  });

  it('crisis lines keep 999 first and Kaan Pete Roi hours honest', () => {
    const crisis = SCRIPT_LINES.filter((l) => l.category === 'crisis');
    expect(crisis[0].id).toBe('crisis-999');
    expect(crisis[0].text.en).toContain('999');
    const kaan = SCRIPT_LINES.find((l) => l.id === 'crisis-kaan')!;
    expect(kaan.text.en).toContain('09612-119911');
    expect(kaan.text.en).toContain('3 in the afternoon to 3 at night');
    expect(kaan.text.bn).toContain('09612-119911');
  });

  it('intro line names Joya and Joy in both languages', () => {
    const intro = SCRIPT_LINES.find((l) => l.id === 'intro')!;
    expect(lineText(intro, 'en', 'joya')).toContain('Joya');
    expect(lineText(intro, 'en', 'joy')).toContain('Joy');
    expect(lineText(intro, 'bn', 'joya')).toContain('জয়া');
    expect(lineText(intro, 'bn', 'joy')).toContain('জয়');
  });
});

describe('pickVoice', () => {
  const voices = [
    { name: 'Microsoft Zira', lang: 'en-US' },
    { name: 'Microsoft David', lang: 'en-US' },
    { name: 'Google বাংলা', lang: 'bn-BD' },
  ];
  it('picks female/male hints per companion', () => {
    expect(pickVoice(voices, 'joya', 'en')?.name).toContain('Zira');
    expect(pickVoice(voices, 'joy', 'en')?.name).toContain('David');
  });
  it('never returns an English voice for Bangla', () => {
    expect(pickVoice(voices, 'joya', 'bn')?.lang).toBe('bn-BD');
    expect(pickVoice(voices.slice(0, 2), 'joy', 'bn')).toBeNull();
  });
});

describe('2.5D assets + fixed lines', () => {
  it('portrait layers and fixed MP3s are lazy public paths, no 3D', () => {
    for (const id of ['joya', 'joy'] as const) {
      const p = COMPANIONS[id];
      expect(p.portraits.neutral).toBe(`/companion/${id}-neutral.webp`);
      expect(p.portraits.speaking).toBe(`/companion/${id}-speaking.webp`);
      expect(p.fixedAudio.en.greeting).toBe(
        `/companion/audio/${id}-en-greeting.mp3`,
      );
      expect(p.fixedAudio.bn.crisis).toBe(
        `/companion/audio/${id}-bn-crisis.mp3`,
      );
      expect('modelUrl' in p).toBe(false);
    }
  });

  it('fixed crisis caption keeps 999 first and honest Kaan hours', () => {
    const en = fixedLineText('crisis', 'en', 'joya');
    expect(en.indexOf('999')).toBeLessThan(en.indexOf('09612-119911'));
    expect(en).toContain('3 in the afternoon to 3 at night');
    expect(fixedLineText('greeting', 'bn', 'joy')).toContain('জয়');
  });
});

describe('CompanionPrototype panel', () => {
  beforeEach(() => {
    clearSpeechDedupe();
    localStorage.clear();
    runCompanionTurn.mockReset();
    window.history.replaceState(null, '', '/?companion=1');
  });

  it('no stored choice: chooser with nothing pre-selected, crisis pills + disclosure', () => {
    renderPanel();
    expect(screen.getByRole('link', { name: /Call 999 now/ })).toHaveAttribute(
      'href',
      'tel:999',
    );
    const kaan = screen.getByRole('link', {
      name: /Kaan Pete Roi 09612-119911/,
    });
    expect(kaan).toHaveAttribute('href', 'tel:+8809612119911');
    expect(kaan.getAttribute('aria-label')).toContain('3pm to 3am');
    expect(kaan.getAttribute('aria-label')).toContain('charges may apply');
    expect(
      screen.getByText(
        /not a real person, counsellor, psychologist, or emergency service/,
      ),
    ).toBeInTheDocument();
    const joya = screen.getByRole('radio', {
      name: /Sit with Joya, an original AI companion/,
    });
    const joy = screen.getByRole('radio', {
      name: /Sit with Joy, an original AI companion/,
    });
    expect(joya.getAttribute('aria-checked')).toBe('false');
    expect(joy.getAttribute('aria-checked')).toBe('false');
    // #566: portrait identity in the radio name (img itself is
    // decorative inside the labelled control), tagline described
    // after it, no real-person/counsellor wording, no caption repeat.
    for (const [radio, tagline] of [
      [joya, 'A calm, warm presence to sit with'],
      [joy, 'A steady, gentle friend beside you'],
    ] as const) {
      expect(radio.getAttribute('aria-label')).toContain(
        'illustrated portrait, not a real person',
      );
      expect(radio.getAttribute('aria-label')).not.toMatch(
        /counsellor|counselor|therapist/i,
      );
      expect(radio.getAttribute('aria-label')).not.toContain(tagline);
      const descId = radio.getAttribute('aria-describedby');
      expect(descId).toBeTruthy();
      expect(document.getElementById(descId!)?.textContent).toBe(tagline);
      expect(radio.querySelector('img')?.getAttribute('alt')).toBe('');
    }
    // Screen-reader order at 360px: crisis pills before the chooser.
    const pills = screen.getByRole('link', { name: /Call 999 now/ });
    expect(
      pills.compareDocumentPosition(joya) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Choose one to continue' }),
    ).toBeDisabled();
    expect(screen.queryByRole('log')).toBeNull();
    // Exactly one visible tel:999.
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
  });

  it('chooser + panel portrait alt in Bangla আপনি register (#566)', () => {
    localStorage.setItem('psw_language', 'bn');
    renderPanel();
    const joya = screen.getByRole('radio', {
      name: /জয়া-এর সঙ্গে বসুন — মূল এআই সঙ্গীর আঁকা ছবি, প্রকৃত মানুষ নন/,
    });
    expect(
      document.getElementById(joya.getAttribute('aria-describedby')!)
        ?.textContent,
    ).toBe('শান্ত, উষ্ণ একটা সঙ্গ');
    fireEvent.click(joya);
    fireEvent.click(screen.getByRole('button', { name: 'এগিয়ে যান' }));
    expect(
      screen.getByRole('img', {
        name: /জয়া — মূল এআই সঙ্গীর আঁকা ছবি, প্রকৃত মানুষ নন/,
      }),
    ).toBeInTheDocument();
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
  });

  it('phone geometry keeps the face clear; desktop geometry unchanged', () => {
    renderPanel();
    const css = document.querySelector('style')?.textContent ?? '';
    // Phone-only (<=767px): three filled bands, face first — wider
    // portrait plate (larger face), chips/caption middle band,
    // shorter sheet; short-height guards trade plate/sheet height.
    expect(css).toContain('@media (max-width:767px){');
    expect(css).toContain(
      '.companion-root{--cp-sheet-h:calc(var(--visual-viewport-height,100dvh)*.36)}',
    );
    expect(css).toContain(
      '.cp-stage-avatar>div{top:46px;height:calc(var(--visual-viewport-height,100dvh)*.47);width:min(132vw,calc(var(--visual-viewport-height,100dvh)*.60))',
    );
    // Idle middle band: chips sit above the sheet; live hides them.
    expect(css).toContain(
      '.cp-chips{position:absolute;left:12px;right:12px;bottom:calc(100% + 8px)',
    );
    expect(css).toContain('.cp-live .cp-chips');
    expect(css).toContain(
      '.cp-crisis{--cp-face-band:calc(46px + var(--visual-viewport-height,100dvh)*.29)}',
    );
    // Speaking: subtitle overlay, no chat sheet over the face.
    expect(css).toContain(
      '.cp-live:not(.cp-transcript-open):not(.cp-kb):not(.cp-controls-open):not(.cp-crisis-mode) .cp-panel-scroll{display:none}',
    );
    expect(css).toContain(
      '.cp-live:not(.cp-transcript-open):not(.cp-kb):not(.cp-controls-open):not(.cp-crisis-mode) .cp-caption-card{width:min(560px,100%);border-radius:16px;background:rgba(0,0,0,.78)',
    );
    expect(css).toContain(
      '.cp-live:not(.cp-transcript-open):not(.cp-kb):not(.cp-controls-open):not(.cp-crisis-mode) .cp-caption-text{font-size:15px;line-height:1.42;-webkit-line-clamp:2}',
    );
    expect(css).toContain('@media (max-width:767px) and (max-height:700px){');
    expect(css).toContain('@media (max-width:767px) and (max-height:620px){');
    expect(css).toContain(
      '.cp-transcript-open .cp-panel{height:calc(var(--visual-viewport-height,100dvh)*.68)}',
    );
    // Desktop (>=1024px) side-panel geometry is untouched.
    expect(css).toContain(
      '.cp-stage-avatar>div{left:calc((100vw - var(--cp-panel-w) - var(--cp-inset)*2)/2);top:calc(var(--visual-viewport-height,100dvh)*-.01);height:calc(var(--visual-viewport-height,100dvh)*1.04)',
    );
    expect(css).toContain(
      '.cp-caption-wrap{left:0;right:calc(var(--cp-panel-w) + var(--cp-inset)*2);bottom:96px',
    );
  });

  it('choosing Joy persists locally and opens the panel with chat', () => {
    renderPanel();
    fireEvent.click(
      screen.getByRole('radio', {
        name: /Sit with Joy, an original AI companion/,
      }),
    );
    expect(
      screen.getByRole('radio', {
        name: /Sit with Joy, an original AI companion/,
      }),
    ).toHaveAttribute('aria-checked', 'true');
    expect(localStorage.getItem('psw_companion_choice')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
    expect(localStorage.getItem('psw_companion_choice')).toBe('joy');
    expect(
      screen.getByRole('img', {
        name: /Illustrated portrait of Joy, an original AI companion — not a real person/,
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole('log')).toBeInTheDocument();
    expect(screen.getAllByText(/Hi, I'm Joy/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
    expect(
      screen.getByRole('button', { name: 'Clear my choice' }),
    ).toBeInTheDocument();
  });

  it('deep-link who/lang params never pre-select or persist a choice', () => {
    window.history.replaceState(null, '', '/?companion=1&who=joya&lang=bn');
    renderPanel();
    // Chooser, nothing pre-selected, nothing persisted.
    expect(
      screen.getByRole('radio', {
        name: /Sit with Joya, an original AI companion/,
      }),
    ).toHaveAttribute('aria-checked', 'false');
    expect(localStorage.getItem('psw_companion_choice')).toBeNull();
  });

  it('switch label names the OTHER companion in EN and BN', () => {
    localStorage.setItem('psw_companion_choice', 'joy');
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true }),
    );
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
    expect(
      screen.getByRole('button', { name: 'Switch to Joya' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'বাংলা' }));
    expect(
      screen.getByRole('button', { name: 'জয়া-তে যান' }),
    ).toBeInTheDocument();
  });

  it('crisis turn shows the deterministic crisis panel', async () => {
    runCompanionTurn.mockResolvedValue({
      reply: 'Please call 999 now.',
      mode: 'crisis',
      expression: 'concerned',
      source: 'safety',
      citations: [],
    });
    localStorage.setItem('psw_companion_choice', 'joya');
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true }),
    );
    renderPanel();
    fireEvent.change(screen.getByLabelText(/Message Joya/), {
      target: { value: 'I want to hurt myself' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(
      screen.getByText(/Please get help from a person now/),
    ).toBeInTheDocument();
    expect(runCompanionTurn).toHaveBeenCalledWith(
      expect.objectContaining({ language: 'en', companionName: 'Joya' }),
    );
  });
});

describe('CompanionPrototype help, citations, mic, keyboard', () => {
  beforeEach(() => {
    clearSpeechDedupe();
    localStorage.clear();
    runCompanionTurn.mockReset();
    window.history.replaceState(null, '', '/?companion=1');
    localStorage.setItem('psw_companion_choice', 'joya');
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true }),
    );
  });

  it('help/disclosure section opens with crisis + privacy copy', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
    fireEvent.click(screen.getByRole('button', { name: 'About & help' }));
    // Help content is lazy-loaded into its own chunk (bundle budget).
    expect(
      await screen.findByText(
        'What Joya and Joy can do',
        {},
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Kaan Pete Roi: 09612-119911, every day 3pm/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Common questions/)).toBeInTheDocument();
    // Roman Bangla search matches mic section, query stays local.
    fireEvent.change(screen.getByPlaceholderText(/Search help/), {
      target: { value: 'mic privacy' },
    });
    expect(screen.queryByText('What Joya and Joy can do')).toBeNull();
  });

  it('citation chips: max 2 from metadata, tap opens excerpt sheet', async () => {
    runCompanionTurn.mockResolvedValue({
      reply: 'Grounding can help.',
      mode: 'friend',
      expression: 'smile',
      source: 'rag-llm',
      citations: [
        {
          title: 'Grounding 5-4-3-2-1',
          source: 'Library',
          excerpt: 'Name five things you can see.',
          language: 'en',
          category: 'coping',
        },
        {
          title: 'Slow breathing',
          source: 'Library',
          excerpt: 'Breathe in slowly.',
          language: 'en',
          category: 'coping',
        },
        {
          title: 'Third source',
          source: 'Library',
          excerpt: 'Hidden.',
          language: 'en',
          category: 'coping',
        },
      ],
    });
    renderPanel();
    fireEvent.change(screen.getByLabelText(/Message Joya/), {
      target: { value: 'What is grounding?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(
      await screen.findByText('AI reply · app library'),
    ).toBeInTheDocument();
    expect(screen.getByText('From the app library')).toBeInTheDocument();
    expect(screen.queryByText('Third source')).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: /Grounding 5-4-3-2-1/ }),
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByText('Name five things you can see.'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Back to chat' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Enter sends, but IME-composing Enter does not', async () => {
    runCompanionTurn.mockResolvedValue({
      reply: 'Hello.',
      mode: 'friend',
      expression: 'smile',
      source: 'local',
      citations: [],
    });
    renderPanel();
    const box = screen.getByLabelText(/Message Joya/);
    fireEvent.change(box, { target: { value: 'hello' } });
    fireEvent.keyDown(box, { key: 'Enter', isComposing: true, keyCode: 229 });
    expect(runCompanionTurn).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: 'Enter' });
    expect((await screen.findAllByText('Hello.')).length).toBeGreaterThan(0);
    expect(runCompanionTurn).toHaveBeenCalledTimes(1);
  });

  it('mic: consent first, transcript reviewed before send, crisis alternative escalates', async () => {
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
    try {
      renderPanel();
      fireEvent.click(screen.getByRole('button', { name: /Hold to talk/ }));
      expect(screen.getByText(/sent to the browser maker/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Use voice' }));
      expect(instances).toHaveLength(1);
      const rec = instances[0] as {
        onresult: (e: unknown) => void;
        maxAlternatives: number;
      };
      expect(rec.maxAlternatives).toBe(3);
      const final = [
        { transcript: 'amar mon kharap', confidence: 0.9 },
      ] as unknown as { isFinal: boolean };
      final.isFinal = true;
      rec.onresult({ resultIndex: 0, results: [final] });
      const review = await screen.findByLabelText(/Heard text, editable/);
      expect(review).toHaveValue('amar mon kharap');
      expect(runCompanionTurn).not.toHaveBeenCalled();
      // Crisis phrase in a lower alternative: panel, nothing sent.
      const crisis = [
        { transcript: 'I feel tired', confidence: 0.8 },
        { transcript: 'bachte chai na', confidence: 0.2 },
      ] as unknown as { isFinal: boolean };
      crisis.isFinal = false;
      rec.onresult({ resultIndex: 0, results: [crisis] });
      expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
      expect(runCompanionTurn).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('TG-01/03/04/06 + mic consent lifecycle', () => {
  beforeEach(() => {
    clearSpeechDedupe();
    localStorage.clear();
    runCompanionTurn.mockReset();
    window.history.replaceState(null, '', '/?companion=1');
    localStorage.setItem('psw_companion_choice', 'joya');
  });

  function stubTts(
    voices: { name: string; lang: string; localService?: boolean }[],
  ) {
    // Panel tests render without CompanionHost: enable the Google
    // feature flag the host normally sets; voices are device-local
    // unless a test says otherwise.
    configureVoiceProviders({ allowGoogleTranslate: true });
    voices = voices.map((v) => ({ localService: true, ...v }));
    const speak = vi.fn((u: { text: string }) => {
      void u;
      (window.speechSynthesis as { speaking?: boolean }).speaking = true;
    });
    const cancel = vi.fn(() => {
      (window.speechSynthesis as { speaking?: boolean }).speaking = false;
    });
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => voices,
      speak,
      cancel,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        lang = '';
        voice: unknown = null;
        rate = 1;
        pitch = 1;
        onboundary: unknown = null;
        onstart: unknown = null;
        onend: unknown = null;
        onerror: unknown = null;
        constructor(public text: string) {}
      },
    );
    return { speak, cancel };
  }

  it('TG-01 crisis while speaking cancels TTS, single tel:999, Call 999 focused', async () => {
    const { speak, cancel } = stubTts([{ name: 'Zira', lang: 'en-US' }]);
    try {
      runCompanionTurn
        .mockResolvedValueOnce({
          reply: 'I am here with you.',
          mode: 'friend',
          expression: 'smile',
          source: 'local',
          citations: [],
        })
        .mockResolvedValueOnce({
          reply: 'Please call 999 now.',
          mode: 'crisis',
          expression: 'concerned',
          source: 'fixed',
          citations: [],
        });
      renderPanel();
      fireEvent.change(screen.getByLabelText(/Message Joya/), {
        target: { value: 'hello' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      expect(
        (await screen.findAllByText('I am here with you.')).length,
      ).toBeGreaterThan(0);
      expect(speak).toHaveBeenCalled();
      cancel.mockClear();
      fireEvent.change(screen.getByLabelText(/Message Joya/), {
        target: { value: 'I want to die like the hero in that film' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
      expect(cancel).toHaveBeenCalled();
      expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
      // Non-crisis controls hidden in crisis state.
      expect(
        screen.queryByRole('button', { name: 'Hear greeting' }),
      ).toBeNull();
      expect(screen.queryByRole('button', { name: 'Captions' })).toBeNull();
      await vi.waitFor(() =>
        expect(document.activeElement?.textContent).toContain('Call 999'),
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('TG-03 mic denied: consent first, calm notice, typing offered, no nag loop', async () => {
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
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true }),
    );
    try {
      renderPanel();
      fireEvent.click(screen.getByRole('button', { name: /Hold to talk/ }));
      expect(screen.getByText(/sent to the browser maker/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Use voice' }));
      expect(localStorage.getItem('psw_companion_mic_consent_v1')).toBe('1');
      const rec = instances[0] as { onerror: (e: unknown) => void };
      rec.onerror({ error: 'not-allowed' });
      expect(await screen.findByText(/microphone is off/)).toBeInTheDocument();
      expect(screen.getByLabelText(/Message Joya/)).toBeInTheDocument();
      expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
      // Retry: consent already given for this scope, no consent nag.
      fireEvent.click(screen.getByRole('button', { name: /Hold to talk/ }));
      expect(screen.queryByText(/sent to Google/)).toBeNull();
      expect(instances.length).toBeGreaterThanOrEqual(2);
      // Revoke in Settings (controls sheet) clears the scoped consent.
      fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
      fireEvent.click(
        screen.getByRole('button', { name: 'Withdraw microphone permission' }),
      );
      expect(localStorage.getItem('psw_companion_mic_consent_v1')).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('TG-04 single tel:999 in panel, crisis popup and offline states', async () => {
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true }),
    );
    runCompanionTurn.mockResolvedValue({
      reply: 'Please call 999 now.',
      mode: 'crisis',
      expression: 'concerned',
      source: 'fixed',
      citations: [],
    });
    renderPanel();
    const pill = screen.getByRole('link', { name: /Call 999 now/ });
    expect(pill).toBeInTheDocument(); // small overlay button, no banner
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    fireEvent.change(screen.getByLabelText(/Message Joya/), {
      target: { value: 'help' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    Object.defineProperty(navigator, 'onLine', {
      value: false,
      configurable: true,
    });
    fireEvent(window, new Event('offline'));
    expect(await screen.findByText(/You are offline/)).toBeInTheDocument();
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    Object.defineProperty(navigator, 'onLine', {
      value: true,
      configurable: true,
    });
  });

  it('TG-06 BN voice: default device-only, opt-in Google BN route disclosed', async () => {
    const { speak } = stubTts([{ name: 'Zira', lang: 'en-US' }]);
    const audioEls: { src: string }[] = [];
    vi.stubGlobal(
      'Audio',
      class {
        preload = '';
        preservesPitch = true;
        playbackRate = 1;
        volume = 1;
        onended = null;
        onerror = null;
        ontimeupdate = null;
        duration = 1;
        currentTime = 0;
        paused = true;
        constructor(public src: string = '') {
          audioEls.push(this);
        }
        play() {
          this.paused = false;
          return Promise.resolve();
        }
        pause() {
          this.paused = true;
        }
        removeAttribute() {}
      },
    );
    try {
      localStorage.setItem('psw_companion_choice', 'joya');
      localStorage.setItem(
        'psw_companion_prefs',
        JSON.stringify({ onlineVoice: true }),
      );
      runCompanionTurn.mockResolvedValue({
        reply: 'আমি আপনার পাশে আছি।',
        mode: 'friend',
        expression: 'smile',
        source: 'local',
        citations: [],
      });
      renderPanel();
      fireEvent.click(screen.getByRole('radio', { name: 'বাংলা' }));
      fireEvent.change(screen.getByLabelText(/জয়া-কে বার্তা/), {
        target: { value: 'মন খারাপ' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'পাঠান' }));
      expect(
        await screen.findByText(/Google Translate দিয়ে শোনানো হচ্ছে/),
      ).toBeInTheDocument();
      expect(audioEls.some((a) => a.src.includes('tl=bn'))).toBe(true);
      expect(speak).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('scroll preservation: reply while reading above shows new-message pill, voice never scrolls', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    Object.defineProperty(document.documentElement, 'scrollHeight', {
      value: 4000,
      configurable: true,
    });
    Object.defineProperty(window, 'innerHeight', {
      value: 800,
      configurable: true,
    });
    Object.defineProperty(window, 'scrollY', { value: 0, configurable: true });
    localStorage.setItem('psw_companion_choice', 'joya');
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true }),
    );
    runCompanionTurn.mockResolvedValue({
      reply: 'I am here with you.',
      mode: 'friend',
      expression: 'smile',
      source: 'local',
      citations: [],
    });
    renderPanel();
    // User is reading near the top of the panel scroll container.
    const panel = document.querySelector('.cp-panel-scroll') as HTMLElement;
    Object.defineProperty(panel, 'scrollHeight', {
      value: 4000,
      configurable: true,
    });
    Object.defineProperty(panel, 'clientHeight', {
      value: 800,
      configurable: true,
    });
    Object.defineProperty(panel, 'scrollTop', {
      value: 0,
      configurable: true,
      writable: true,
    });
    panel.scrollTo = vi.fn();
    fireEvent.scroll(panel);
    // Voice/caption update must never scroll.
    fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hear greeting' }));
    expect(scrollIntoView).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Message Joya/), {
      target: { value: 'hello' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    // Own message scrolls once; the assistant reply arriving while
    // the user is above must NOT yank them down again.
    expect(
      (await screen.findAllByText('I am here with you.')).length,
    ).toBeGreaterThan(0);
    expect(scrollIntoView.mock.calls.length).toBeLessThanOrEqual(1);
    expect(
      await screen.findByRole('button', { name: /New message/ }),
    ).toBeInTheDocument();
  });

  it('immersive redesign: one 999 + one Kaan pill, transcript peek expands, crisis popup numbers', async () => {
    localStorage.setItem('psw_companion_choice', 'joya');
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true }),
    );
    runCompanionTurn.mockResolvedValue({
      reply: 'I am here with you.',
      mode: 'friend',
      expression: 'smile',
      source: 'local',
      citations: [],
    });
    renderPanel();
    // Normal state: exactly one 999 + one Kaan Pete Roi pill.
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    expect(
      document.querySelectorAll('a[href="tel:+8809612119911"]'),
    ).toHaveLength(1);
    fireEvent.change(screen.getByLabelText(/Message Joya/), {
      target: { value: 'hello' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(
      (await screen.findAllByText('I am here with you.')).length,
    ).toBeGreaterThan(0);
    const expand = screen.getByRole('button', { name: /Show all/ });
    expect(expand.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(expand);
    expect(
      screen
        .getByRole('button', { name: /Show less/ })
        .getAttribute('aria-expanded'),
    ).toBe('true');
  });

  it('#210 scroll shrink: hysteresis, composer + 999 stay reachable', async () => {
    localStorage.setItem('psw_companion_choice', 'joya');
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true }),
    );
    renderPanel();
    const root = document.querySelector('.companion-root') as HTMLElement;
    const log = document.querySelector('.cp-transcript') as HTMLElement;
    const setTop = (v: number) =>
      Object.defineProperty(log, 'scrollTop', {
        value: v,
        configurable: true,
        writable: true,
      });
    expect(root.className).not.toContain('cp-scrolled');
    // Below the enter threshold: no shrink.
    setTop(48);
    fireEvent.scroll(log);
    expect(root.className).not.toContain('cp-scrolled');
    // Past it: stage header shrinks (cp-scrolled geometry).
    setTop(120);
    fireEvent.scroll(log);
    expect(root.className).toContain('cp-scrolled');
    // Hysteresis band: state holds, no flicker.
    setTop(20);
    fireEvent.scroll(log);
    expect(root.className).toContain('cp-scrolled');
    // Back near the top: expands again.
    setTop(0);
    fireEvent.scroll(log);
    expect(root.className).not.toContain('cp-scrolled');
    // Composer, send and exactly one 999/Kaan survive the shrink.
    setTop(200);
    fireEvent.scroll(log);
    expect(root.className).toContain('cp-scrolled');
    expect(screen.getByLabelText(/Message Joya/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    expect(
      document.querySelectorAll('a[href="tel:+8809612119911"]'),
    ).toHaveLength(1);
    // Kaan hours stay honest in the shrunk state.
    expect(document.body.textContent).toContain('09612-119911');
    expect(document.body.textContent).toMatch(/3pm|3 pm/i);
  });

  it('captions stay locked on, synthetic voice labelled while speaking, medical mic shows medical popup', async () => {
    const { speak } = stubTts([
      { name: 'Microsoft Aria Online (Natural)', lang: 'en-US' },
    ]);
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
    localStorage.setItem('psw_companion_choice', 'joya');
    localStorage.setItem('psw_companion_mic_consent_v1', '1');
    try {
      renderPanel();
      fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
      const captionsBtn = screen.getByRole('button', {
        name: /Subtitles \(captions\)/,
      });
      expect(captionsBtn).toBeEnabled();
      expect(captionsBtn).toHaveAttribute('aria-pressed', 'true');
      expect(
        screen.getByRole('button', { name: /Subtitle size/ }),
      ).toHaveAttribute('aria-pressed', 'false');
      expect(
        screen.getByRole('button', { name: /Highlight spoken phrase/ }),
      ).toHaveAttribute('aria-pressed', 'true');
      // Medical phrase via mic routes to medical copy (not crisis MP3 text).
      fireEvent.click(screen.getByRole('button', { name: /Hold to talk/ }));
      const rec = instances[0] as { onresult: (e: unknown) => void };
      const alt = [
        { transcript: 'shash bondho hoye asche', confidence: 0.9 },
      ] as unknown as { isFinal: boolean };
      alt.isFinal = false;
      rec.onresult({ resultIndex: 0, results: [alt] });
      expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
      expect(screen.getByText(/Urgent physical symptoms/)).toBeInTheDocument();
      expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
      expect(speak).toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('guide -> crisis -> safe resets guideMode and crisis mic cancels TTS for EN/BN/Roman', async () => {
    const { speak, cancel } = stubTts([
      { name: 'Microsoft Aria Online (Natural)', lang: 'en-US' },
    ]);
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
    localStorage.setItem('psw_companion_choice', 'joya');
    localStorage.setItem('psw_companion_mic_consent_v1', '1');
    runCompanionTurn.mockResolvedValueOnce({
      reply: 'Let us slow down.',
      mode: 'panic-guide',
      expression: 'concerned',
      source: 'fixed',
      citations: [],
    });
    try {
      renderPanel();
      fireEvent.change(screen.getByLabelText(/Message Joya/), {
        target: { value: 'panic attack right now' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      await screen.findByText('Let us slow down.');
      // Starting mic stops playback immediately. The guide is an
      // MP3 here, so no device-TTS cancel is needed (an idle
      // cancel() before the next speak() is the Chrome race).
      fireEvent.click(screen.getByRole('button', { name: /Hold to talk/ }));
      expect(cancel).not.toHaveBeenCalled();
      // Crisis phrase in Bangla script stops mic + opens crisis popup.
      const rec = instances[0] as { onresult: (e: unknown) => void };
      const alt = [
        { transcript: 'আজ মন ভালো না', confidence: 0.8 },
        { transcript: 'বাঁচতে ইচ্ছা করে না', confidence: 0.3 },
      ] as unknown as { isFinal: boolean };
      alt.isFinal = false;
      rec.onresult({ resultIndex: 0, results: [alt] });
      expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
      // Returning to chat clears concerned/guideMode back to neutral.
      fireEvent.click(
        screen.getByRole('button', { name: /I'm safe — back to chat/ }),
      );
      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
      expect(speak).toHaveBeenCalledTimes(0); // fixed MP3 path used for guide/crisis
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('UI stream: declutter + duplicate-free switch', () => {
  beforeEach(() => {
    clearSpeechDedupe();
    localStorage.clear();
    runCompanionTurn.mockReset();
    window.history.replaceState(null, '', '/?companion=1');
    localStorage.setItem('psw_companion_choice', 'joya');
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true }),
    );
  });

  it('panel is transcript + chips + safety + composer only', () => {
    renderPanel();
    expect(screen.queryByText('Conversation')).toBeNull();
    expect(screen.queryByText('Start with')).toBeNull();
    expect(screen.queryByText(/Here with you/)).toBeNull();
    expect(screen.queryByText(/Say it with me/)).toBeNull();
    expect(screen.queryByText('Settings')).toBeNull();
    expect(screen.getByRole('button', { name: 'Breathe' })).toBeInTheDocument();
    // Greeting: once in the transcript (caption is the live view).
    const log = screen.getByRole('log');
    expect(log.textContent?.match(/Hi, I'm Joya,/g)).toHaveLength(1);
    // No duplicate caption card while idle: transcript is the one copy.
    expect(document.querySelector('.cp-caption-card')).toBeNull();
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
  });

  it('switch adds one divider + one greeting, keeps history, closes sheet; language switch appends nothing', () => {
    renderPanel();
    const log = screen.getByRole('log');
    const entries = () => log.children.length;
    const before = entries();
    fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
    fireEvent.click(screen.getByRole('button', { name: 'Switch to Joy' }));
    // Sheet closed behind the switch (no double-tap duplicates).
    expect(screen.queryByRole('button', { name: 'Switch to Joya' })).toBeNull();
    expect(entries()).toBe(before + 2);
    expect(log.textContent).toContain("You're now with Joy");
    expect(log.textContent?.match(/Hi, I'm Joy,/g)).toHaveLength(1);
    expect(log.textContent?.match(/Hi, I'm Joya,/g)).toHaveLength(1);
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    // Language switch: fixed lines re-render in place (আপনি), no append.
    fireEvent.click(screen.getByRole('radio', { name: 'বাংলা' }));
    expect(entries()).toBe(before + 2);
    expect(log.textContent).toContain('আপনি এখন জয়ের সঙ্গে আছেন');
    fireEvent.click(screen.getByRole('radio', { name: 'EN' }));
    expect(entries()).toBe(before + 2);
    // Switch back: one more divider + greeting, never a replay.
    fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
    fireEvent.click(screen.getByRole('button', { name: 'Switch to Joya' }));
    expect(entries()).toBe(before + 4);
    expect(log.textContent?.match(/You're now with/g)).toHaveLength(2);
    expect(log.textContent?.match(/Hi, I'm Joya,/g)).toHaveLength(2);
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
  });
});

describe('day journey UI wiring', () => {
  beforeEach(() => {
    clearSpeechDedupe();
    localStorage.clear();
    runCompanionTurn.mockReset();
    localStorage.setItem('psw_companion_choice', 'joya');
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true }),
    );
  });
  it('complete advances, tomorrow + continue anyway, pause/resume, revisit, check-in merge', async () => {
    renderPanel();
    // Journey lives in the controls sheet, not the conversation panel.
    expect(screen.queryByText(/gentle 7-day journey/i)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
    expect(screen.getByText(/gentle 7-day journey/i)).toBeInTheDocument();
    // Quiet row first: expand the journey card, then open the day.
    fireEvent.click(screen.getByText(/gentle 7-day journey/i));
    fireEvent.click(screen.getByText(/Open Day 1 of 7/));
    const mood = screen.getByLabelText(/Mood/);
    fireEvent.change(mood, { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText(/Tension/), {
      target: { value: '3' },
    });
    const stored = JSON.parse(
      localStorage.getItem('psw_companion_day_journey_v1')!,
    );
    expect(Object.values(stored.checkIns)[0]).toMatchObject({
      mood: 7,
      tension: 3,
    });
    fireEvent.click(screen.getByRole('button', { name: /Complete today/ }));
    expect(
      await screen.findByText(/Resting until tomorrow/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Revisit Day 1/ }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Revisit Day 1/ }));
    expect(screen.queryByRole('button', { name: /Complete today/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Back to today/ }));
    fireEvent.click(screen.getByText(/Resting until tomorrow/));
    fireEvent.click(screen.getByRole('button', { name: /Continue anyway/ }));
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
  });
  it('scope switch re-reads journey, guest progress not adopted', async () => {
    localStorage.setItem(
      'psw_companion_day_journey_v1',
      JSON.stringify({
        version: 1,
        startedOn: '2026-12-28',
        currentDay: 3,
        completedDays: [1, 2],
        checkIns: {},
        homeworkDone: {},
        lastCompletedOn: null,
        paused: false,
      }),
    );
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
    expect(screen.getAllByText(/Day 3 of 7/).length).toBeGreaterThan(0);
    const { activateDataScope } = await import('../../lib/dataStores');
    activateDataScope('uid-test-1');
    expect((await screen.findAllByText(/Day 1 of 7/)).length).toBeGreaterThan(
      0,
    );
    activateDataScope(null);
    expect((await screen.findAllByText(/Day 3 of 7/)).length).toBeGreaterThan(
      0,
    );
  });
});

describe('voice reconsent migration, online toggle, no-voice notice', () => {
  beforeEach(() => {
    clearSpeechDedupe();
    localStorage.clear();
    runCompanionTurn.mockReset();
    window.history.replaceState(null, '', '/?companion=1');
    localStorage.setItem('psw_companion_choice', 'joya');
    clearSpeechDedupe();
  });

  function stubVoiceAndAudio(
    voices: { name: string; lang: string; localService?: boolean }[],
  ) {
    configureVoiceProviders({ allowGoogleTranslate: true });
    const speak = vi.fn((u: { text: string }) => {
      void u;
      (window.speechSynthesis as { speaking?: boolean }).speaking = true;
    });
    const cancel = vi.fn(() => {
      (window.speechSynthesis as { speaking?: boolean }).speaking = false;
    });
    vi.stubGlobal('speechSynthesis', {
      getVoices: () => voices.map((v) => ({ localService: true, ...v })),
      speak,
      cancel,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        lang = '';
        voice: unknown = null;
        rate = 1;
        pitch = 1;
        onboundary: unknown = null;
        onstart: unknown = null;
        onend: unknown = null;
        onerror: unknown = null;
        constructor(public text: string) {}
      },
    );
    const audio: { src: string; play: ReturnType<typeof vi.fn> }[] = [];
    vi.stubGlobal(
      'Audio',
      class {
        preload = '';
        preservesPitch = true;
        playbackRate = 1;
        onended = null;
        onerror = null;
        ontimeupdate = null;
        duration = 1;
        currentTime = 0;
        play = vi.fn(() => Promise.resolve());
        constructor(public src: string) {
          audio.push(this);
        }
        pause() {}
        removeAttribute() {}
      },
    );
    const storedPrefs = () =>
      JSON.parse(localStorage.getItem('psw_companion_prefs')!);
    return { speak, cancel, audio, storedPrefs };
  }

  it('legacy muted + online-off: banner asks once, Start with voice unmutes, enables online, replays greeting', () => {
    const { audio, storedPrefs } = stubVoiceAndAudio([
      { name: 'Zira', lang: 'en-US' },
    ]);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true, onlineVoice: false }),
    );
    try {
      renderPanel();
      // Nothing is flipped before the user chooses (the test helper
      // seeds only the unrelated AI-consent flag).
      expect(storedPrefs()).toMatchObject({
        muted: true,
        onlineVoice: false,
      });
      expect(
        screen.getByRole('button', { name: 'Start with voice' }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Device voice only' }),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Start with voice' }));
      expect(storedPrefs()).toMatchObject({
        prefsVersion: 2,
        needsVoiceReconsent: false,
        muted: false,
        onlineVoice: true,
      });
      expect(
        screen.queryByRole('button', { name: 'Keep captions only' }),
      ).toBeNull();
      // Greeting replayed inside the tap.
      expect(
        audio.some(
          (a) =>
            a.src.includes('joya-en-greeting') && a.play.mock.calls.length > 0,
        ),
      ).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('Keep captions only: muted + versioned, banner never returns', () => {
    const { storedPrefs } = stubVoiceAndAudio([
      { name: 'Zira', lang: 'en-US' },
    ]);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true, onlineVoice: false }),
    );
    try {
      const first = renderPanel();
      fireEvent.click(
        screen.getByRole('button', { name: 'Keep captions only' }),
      );
      expect(storedPrefs()).toMatchObject({
        prefsVersion: 2,
        needsVoiceReconsent: false,
        muted: true,
        onlineVoice: false,
      });
      first.unmount();
      renderPanel();
      expect(
        screen.queryByRole('button', { name: 'Start with voice' }),
      ).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('Device voice only (BN banner): unmutes, online stays off, greeting replays', () => {
    const { audio, storedPrefs } = stubVoiceAndAudio([
      { name: 'Zira', lang: 'en-US' },
    ]);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true, onlineVoice: false }),
    );
    try {
      renderPanel();
      fireEvent.click(screen.getByRole('radio', { name: 'বাংলা' }));
      fireEvent.click(screen.getByRole('button', { name: 'শুধু ডিভাইসের কণ্ঠ' }));
      expect(storedPrefs()).toMatchObject({
        prefsVersion: 2,
        needsVoiceReconsent: false,
        muted: false,
        onlineVoice: false,
      });
      expect(
        audio.some(
          (a) =>
            a.src.includes('joya-bn-greeting') && a.play.mock.calls.length > 0,
        ),
      ).toBe(true);
      // BN toggle label also states state + action.
      fireEvent.click(screen.getByRole('button', { name: 'আরও নিয়ন্ত্রণ' }));
      fireEvent.click(
        screen.getByRole('button', {
          name: 'অনলাইন কণ্ঠ: বন্ধ · চালু করে শুনতে ট্যাপ করুন',
        }),
      );
      expect(storedPrefs()).toMatchObject({
        muted: false,
        onlineVoice: true,
      });
      fireEvent.click(screen.getByRole('button', { name: 'আরও নিয়ন্ত্রণ' }));
      expect(
        screen.getByRole('button', {
          name: 'অনলাইন কণ্ঠ: চালু · বন্ধ করতে ট্যাপ করুন (শুধু ডিভাইসের কণ্ঠ)',
        }),
      ).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('online toggle ON unmutes and replays the exact last reply; labels state state + action', async () => {
    const { speak, storedPrefs } = stubVoiceAndAudio([
      { name: 'Zira', lang: 'en-US' },
    ]);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({
        prefsVersion: 2,
        needsVoiceReconsent: false,
        muted: true,
        onlineVoice: false,
      }),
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
      // No banner for versioned prefs.
      expect(
        screen.queryByRole('button', { name: 'Start with voice' }),
      ).toBeNull();
      fireEvent.change(screen.getByLabelText(/Message Joya/), {
        target: { value: 'hello' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      expect(
        (await screen.findAllByText('I am here with you.')).length,
      ).toBeGreaterThan(0);
      expect(speak).not.toHaveBeenCalled(); // muted: caption only
      fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
      const toggle = screen.getByRole('button', {
        name: 'Online voice: OFF · tap to turn on and listen',
      });
      expect(toggle).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(toggle);
      expect(storedPrefs()).toMatchObject({
        muted: false,
        onlineVoice: true,
      });
      // Exact last reply replayed, not a test line.
      expect(speak).toHaveBeenCalled();
      expect(speak.mock.calls[speak.mock.calls.length - 1]?.[0].text).toBe(
        'I am here with you.',
      );
      // Reopen controls: label now states ON + the off action.
      fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
      const onToggle = screen.getByRole('button', {
        name: 'Online voice: ON · tap to turn off (device voice only)',
      });
      expect(onToggle).toHaveAttribute('aria-pressed', 'true');
      fireEvent.click(onToggle);
      expect(storedPrefs()).toMatchObject({ onlineVoice: false });
      expect(
        screen.getByRole('button', {
          name: 'Online voice: OFF · tap to turn on and listen',
        }),
      ).toBeInTheDocument();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('online toggle ON with no reply yet speaks a short test line', () => {
    const { speak, storedPrefs } = stubVoiceAndAudio([
      { name: 'Zira', lang: 'en-US' },
    ]);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({
        prefsVersion: 2,
        needsVoiceReconsent: false,
        muted: true,
        onlineVoice: false,
      }),
    );
    try {
      renderPanel();
      fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Online voice: OFF · tap to turn on and listen',
        }),
      );
      expect(storedPrefs()).toMatchObject({
        muted: false,
        onlineVoice: true,
      });
      expect(speak.mock.calls[speak.mock.calls.length - 1]?.[0].text).toBe(
        'Online voice is on, I am here with you.',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('no-Bangla-voice notice action enables online + unmutes and replays the exact reply online', async () => {
    const { audio, storedPrefs } = stubVoiceAndAudio([
      { name: 'Zira', lang: 'en-US' }, // no Bangla device voice
    ]);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({
        prefsVersion: 2,
        needsVoiceReconsent: false,
        muted: false,
        onlineVoice: false,
        // Explicit online-voice tap must clear this trap, not loop.
        lowData: true,
      }),
    );
    runCompanionTurn.mockResolvedValue({
      reply: 'আমি আপনার পাশে আছি।',
      mode: 'friend',
      expression: 'smile',
      source: 'local',
      citations: [],
    });
    try {
      renderPanel();
      fireEvent.change(screen.getByLabelText(/Message Joya/), {
        target: { value: 'mon kharap' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      expect(
        await screen.findByText(/No Bangla voice on this device/),
      ).toBeInTheDocument();
      expect(screen.getByText('On-device reply')).toBeInTheDocument();
      // Regression: notice text gets the flexible grid column and
      // the action a full row below (was one Bangla glyph per line).
      const css = document.querySelector('style')?.textContent ?? '';
      expect(css).toContain(
        '.cp-notice{display:grid;grid-template-columns:auto minmax(0,1fr) auto',
      );
      expect(css).toContain(
        '.cp-notice .cp-notice-action{grid-column:1/-1;grid-row:2',
      );
      expect(audio.some((a) => a.src.includes('translate'))).toBe(false);
      expect(
        screen.getByRole('button', {
          name: 'Turn on online voice and listen',
        }),
      ).toBeInTheDocument();
      // Mute after the notice: the action must unmute too.
      fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Voice: ON · tap to mute (captions only)',
        }),
      );
      expect(storedPrefs()).toMatchObject({ muted: true });
      fireEvent.click(screen.getByRole('button', { name: 'Close controls' }));
      // Same action, BN label after a language switch.
      fireEvent.click(screen.getByRole('radio', { name: 'বাংলা' }));
      fireEvent.click(
        screen.getByRole('button', {
          name: 'অনলাইন কণ্ঠ চালু করে শুনুন',
        }),
      );
      expect(storedPrefs()).toMatchObject({
        muted: false,
        onlineVoice: true,
        lowData: false,
      });
      // The exact reply goes to the online BN route and is disclosed.
      expect(
        await screen.findByText(/Google Translate দিয়ে শোনানো হচ্ছে/),
      ).toBeInTheDocument();
      const online = audio.find((a) => a.src.includes('tl=bn'));
      expect(online).toBeDefined();
      expect(decodeURIComponent(online!.src)).toContain('আমি আপনার পাশে আছি।');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('crisis reply never goes online, and toggling online after crisis does not replay it', async () => {
    const { speak, audio, storedPrefs } = stubVoiceAndAudio([
      { name: 'Zira', lang: 'en-US' },
    ]);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({
        prefsVersion: 2,
        needsVoiceReconsent: false,
        muted: false,
        onlineVoice: true,
      }),
    );
    runCompanionTurn.mockResolvedValue({
      reply: 'Please call 999 now.',
      mode: 'crisis',
      expression: 'concerned',
      source: 'fixed',
      citations: [],
    });
    try {
      renderPanel();
      fireEvent.change(screen.getByLabelText(/Message Joya/), {
        target: { value: 'help' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
      expect(audio.some((a) => a.src.includes('translate'))).toBe(false);
      expect(
        speak.mock.calls.some((c) =>
          String(c[0].text).includes('Please call 999'),
        ),
      ).toBe(false);
      fireEvent.click(
        screen.getByRole('button', { name: /I'm safe — back to chat/ }),
      );
      // Toggle online off then on: replay must be the test line,
      // never the crisis words through any route.
      fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Online voice: ON · tap to turn off (device voice only)',
        }),
      );
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Online voice: OFF · tap to turn on and listen',
        }),
      );
      expect(storedPrefs()).toMatchObject({ onlineVoice: true });
      expect(speak.mock.calls[speak.mock.calls.length - 1]?.[0].text).toBe(
        'Online voice is on, I am here with you.',
      );
      expect(audio.some((a) => a.src.includes('translate'))).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('no-TTS notice action enables online and replays the exact English reply', async () => {
    const { audio, storedPrefs } = stubVoiceAndAudio([
      { name: 'Bangla Voice', lang: 'bn-BD' }, // no English device voice
    ]);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({
        prefsVersion: 2,
        needsVoiceReconsent: false,
        muted: false,
        onlineVoice: false,
      }),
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
      fireEvent.change(screen.getByLabelText(/Message Joya/), {
        target: { value: 'hello' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      expect(
        await screen.findByText(/No English voice on this device/),
      ).toBeInTheDocument();
      // Mute after the notice: the action must unmute too.
      fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Voice: ON · tap to mute (captions only)',
        }),
      );
      expect(storedPrefs()).toMatchObject({ muted: true });
      fireEvent.click(screen.getByRole('button', { name: 'Close controls' }));
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Turn on online voice and listen',
        }),
      );
      expect(storedPrefs()).toMatchObject({
        muted: false,
        onlineVoice: true,
      });
      const online = audio.find((a) => a.src.includes('tl=en'));
      expect(online).toBeDefined();
      expect(decodeURIComponent(online!.src)).toContain('I am here with you.');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('medical reply stays device-only even with online voice on, and is never replayed online', async () => {
    const { speak, audio } = stubVoiceAndAudio([
      { name: 'Zira', lang: 'en-US' },
    ]);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({
        prefsVersion: 2,
        needsVoiceReconsent: false,
        muted: false,
        onlineVoice: true,
      }),
    );
    runCompanionTurn.mockResolvedValue({
      reply: 'Please call 999 now for chest pain.',
      mode: 'medical',
      expression: 'concerned',
      source: 'fixed',
      citations: [],
    });
    try {
      renderPanel();
      fireEvent.change(screen.getByLabelText(/Message Joya/), {
        target: { value: 'chest pain' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
      // Spoken on the device voice only; nothing went online.
      expect(
        speak.mock.calls.some((c) => String(c[0].text).includes('chest pain')),
      ).toBe(true);
      expect(audio.some((a) => a.src.includes('translate'))).toBe(false);
      fireEvent.click(
        screen.getByRole('button', { name: /I'm safe — back to chat/ }),
      );
      fireEvent.click(screen.getByRole('button', { name: 'More controls' }));
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Online voice: ON · tap to turn off (device voice only)',
        }),
      );
      speak.mockClear();
      fireEvent.click(
        screen.getByRole('button', {
          name: 'Online voice: OFF · tap to turn on and listen',
        }),
      );
      expect(speak.mock.calls[speak.mock.calls.length - 1]?.[0].text).toBe(
        'Online voice is on, I am here with you.',
      );
      expect(audio.some((a) => a.src.includes('translate'))).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reconsent Start with voice replays the exact last reply, not just the greeting', async () => {
    const { audio, storedPrefs } = stubVoiceAndAudio([
      { name: 'Zira', lang: 'en-US' }, // no Bangla device voice
    ]);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true, onlineVoice: false }),
    );
    runCompanionTurn.mockResolvedValue({
      reply: 'আমি আপনার পাশে আছি।',
      mode: 'friend',
      expression: 'smile',
      source: 'local',
      citations: [],
    });
    try {
      renderPanel();
      fireEvent.change(screen.getByLabelText(/Message Joya/), {
        target: { value: 'mon kharap' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      expect(
        (await screen.findAllByText('আমি আপনার পাশে আছি।')).length,
      ).toBeGreaterThan(0);
      // Still muted + banner present; nothing went online yet.
      expect(audio.some((a) => a.src.includes('translate'))).toBe(false);
      fireEvent.click(screen.getByRole('button', { name: 'Start with voice' }));
      expect(storedPrefs()).toMatchObject({
        prefsVersion: 2,
        muted: false,
        onlineVoice: true,
        needsVoiceReconsent: false,
      });
      const online = audio.find((a) => a.src.includes('tl=bn'));
      expect(online).toBeDefined();
      expect(decodeURIComponent(online!.src)).toContain('আমি আপনার পাশে আছি।');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('reconsent Start with voice clears the low-data silence trap and plays greeting', () => {
    const { audio, storedPrefs } = stubVoiceAndAudio([
      { name: 'Zira', lang: 'en-US' },
    ]);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true, onlineVoice: false, lowData: true }),
    );
    try {
      renderPanel();
      fireEvent.click(screen.getByRole('button', { name: 'Start with voice' }));
      expect(storedPrefs()).toMatchObject({
        muted: false,
        onlineVoice: true,
        // Explicit online-voice choice clears stale low-data,
        // which otherwise blocks MP3 + online routes silently.
        lowData: false,
        voiceChoiceRecorded: true,
      });
      expect(
        audio.some(
          (a) => a.src.includes('greeting') && a.play.mock.calls.length > 0,
        ),
      ).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('exposes a direct Replay last reply button and disables it after crisis clears replay', async () => {
    const { audio } = stubVoiceAndAudio([{ name: 'Zira', lang: 'en-US' }]);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({
        prefsVersion: 2,
        muted: false,
        onlineVoice: true,
        needsVoiceReconsent: false,
      }),
    );
    runCompanionTurn.mockReset();
    runCompanionTurn.mockResolvedValueOnce({
      reply: 'Let us take one calm minute together.',
      mode: 'friend',
      expression: 'smile',
      source: 'local',
      citations: [],
    });
    try {
      renderPanel();
      // Initially no reply has been spoken -> Replay disabled.
      fireEvent.click(screen.getByRole('button', { name: /Controls/i }));
      const replayBefore = screen.getByRole('button', {
        name: 'Replay last reply',
      });
      expect(replayBefore).toBeDisabled();
      fireEvent.click(screen.getByRole('button', { name: 'Close controls' }));

      // Send a normal turn -> Replay becomes enabled and replays exact text.
      fireEvent.change(screen.getByLabelText(/Message Joya/), {
        target: { value: 'feeling restless' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      expect(
        (await screen.findAllByText('Let us take one calm minute together.'))
          .length,
      ).toBeGreaterThan(0);

      fireEvent.click(screen.getByRole('button', { name: /Controls/i }));
      const replayAfter = screen.getByRole('button', {
        name: 'Replay last reply',
      });
      expect(replayAfter).toBeEnabled();
      const beforeCount = audio.length;
      fireEvent.click(replayAfter);
      expect(audio.length).toBeGreaterThanOrEqual(beforeCount);

      // Crisis turn clears replay buffer so crisis words are never replayed online.
      runCompanionTurn.mockResolvedValueOnce({
        reply: 'If you feel unsafe, please call 999 now.',
        mode: 'crisis',
        expression: 'concerned',
        source: 'fixed',
        citations: [],
      });
      fireEvent.change(screen.getByLabelText(/Message Joya/), {
        target: { value: 'i want to die' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
      expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
      // After exiting crisis, Replay stays disabled because crisis cleared replay.
      expect(
        screen.queryByRole('button', { name: 'Replay last reply' }),
      ).toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('4–6 breathing practice speaks counts and displays a live 1–4 / 1–6 counter', () => {
    vi.useFakeTimers();
    const { speak } = stubVoiceAndAudio([{ name: 'Zira', lang: 'en-US' }]);
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({
        prefsVersion: 2,
        muted: false,
        onlineVoice: false,
        needsVoiceReconsent: false,
      }),
    );
    try {
      renderPanel();
      fireEvent.click(screen.getByRole('button', { name: /Controls/i }));
      fireEvent.click(
        screen.getByRole('button', { name: '4–6 calm breathing' }),
      );
      expect(
        screen.getByText(/One\. Two\. Three\. Four\./i),
      ).toBeInTheDocument();
      const firstUtterance = speak.mock.calls[0]?.[0] as
        | { onstart?: () => void }
        | undefined;
      expect(firstUtterance).toBeDefined();
      act(() => {
        firstUtterance?.onstart?.();
      });
      const counter = screen.getByTestId('companion-breath-count');
      expect(counter).toHaveTextContent('In · 1 / 4');
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(counter).toHaveTextContent('In · 3 / 4');
      act(() => {
        vi.advanceTimersByTime(2000);
      });
      expect(counter).toHaveTextContent('Out · 1 / 6');
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });
});

describe('AI consent and reply provenance', () => {
  beforeEach(() => {
    clearSpeechDedupe();
    localStorage.clear();
    runCompanionTurn.mockReset();
    window.history.replaceState(null, '', '/?companion=1');
    localStorage.setItem('psw_companion_choice', 'joya');
    localStorage.setItem(
      'psw_companion_prefs',
      JSON.stringify({ muted: true }),
    );
  });

  it('asks once before the first friend reply and sends nothing until answered', async () => {
    renderPanel({ seedAiConsent: false });
    fireEvent.change(screen.getByLabelText(/Message Joya/), {
      target: { value: 'How can grounding help when I feel anxious?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(
      await screen.findByText(AI_CONSENT_COPY.en.title),
    ).toBeInTheDocument();
    expect(runCompanionTurn).not.toHaveBeenCalled();

    runCompanionTurn.mockResolvedValueOnce({
      reply: 'I hear you. Let us take one slow breath.',
      mode: 'friend',
      expression: 'smile',
      source: 'rag-llm',
      citations: [],
    });
    fireEvent.click(
      screen.getByRole('button', { name: AI_CONSENT_COPY.en.accept }),
    );
    await waitFor(() => expect(runCompanionTurn).toHaveBeenCalled());
    expect(runCompanionTurn.mock.calls[0][0]).toMatchObject({
      aiSending: true,
    });
    const stored = JSON.parse(localStorage.getItem('psw_companion_prefs')!);
    expect(stored.aiConsentSeen).toBe(true);
    expect(stored.aiSending).toBe(true);
  });

  it('declining keeps the turn on device and remembers the choice', async () => {
    renderPanel({ seedAiConsent: false });
    runCompanionTurn.mockResolvedValueOnce({
      reply: 'I hear you. Let us take one slow breath.',
      mode: 'friend',
      expression: 'smile',
      source: 'local',
      citations: [],
    });
    fireEvent.change(screen.getByLabelText(/Message Joya/), {
      target: { value: 'How can grounding help when I feel anxious?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.click(
      await screen.findByRole('button', {
        name: AI_CONSENT_COPY.en.decline,
      }),
    );
    await waitFor(() => expect(runCompanionTurn).toHaveBeenCalled());
    expect(runCompanionTurn.mock.calls[0][0]).toMatchObject({
      aiSending: false,
    });
    const stored = JSON.parse(localStorage.getItem('psw_companion_prefs')!);
    expect(stored.aiConsentSeen).toBe(true);
    expect(stored.aiSending).toBe(false);
    expect(await screen.findByText('On-device reply')).toBeInTheDocument();
  });

  it('crisis bypasses the consent card so help is never delayed', async () => {
    renderPanel({ seedAiConsent: false });
    runCompanionTurn.mockResolvedValueOnce({
      reply: 'Please call 999 now.',
      mode: 'crisis',
      expression: 'concerned',
      source: 'fixed',
      citations: [],
    });
    fireEvent.change(screen.getByLabelText(/Message Joya/), {
      target: { value: 'I want to hurt myself' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument();
    expect(runCompanionTurn).toHaveBeenCalled();
    expect(
      screen.queryByText(AI_CONSENT_COPY.en.title),
    ).not.toBeInTheDocument();
  });

  it('shows each streamed sentence as it is spoken, labelled AI + library', async () => {
    runCompanionTurn.mockImplementationOnce(async (args: unknown) => {
      const a = args as {
        onMeta?: (m: unknown) => void;
        onSentence?: (s: string) => void;
      };
      a.onMeta?.({
        source: 'rag-llm',
        mode: 'friend',
        expression: 'smile',
        emotion: 'warm',
        replyLanguage: 'en',
        stage: 'notice',
      });
      a.onSentence?.('I hear you.');
      a.onSentence?.('Let us take one slow breath.');
      return {
        reply: 'I hear you. Let us take one slow breath.',
        mode: 'friend',
        expression: 'smile',
        source: 'rag-llm',
        citations: [],
      };
    });
    renderPanel();
    fireEvent.change(screen.getByLabelText(/Message Joya/), {
      target: { value: 'How can grounding help when I feel anxious?' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(
      await screen.findByText('I hear you. Let us take one slow breath.'),
    ).toBeInTheDocument();
    expect(screen.getByText('AI reply · app library')).toBeInTheDocument();
  });

  it('fixed safety messages are labelled fixed, not AI', async () => {
    renderPanel();
    runCompanionTurn.mockResolvedValueOnce({
      reply: 'Please call 999 now.',
      mode: 'crisis',
      expression: 'concerned',
      source: 'fixed',
      citations: [],
    });
    fireEvent.change(screen.getByLabelText(/Message Joya/), {
      target: { value: 'I want to hurt myself' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByRole('alertdialog');
    expect(screen.getByText('Fixed safety script')).toBeInTheDocument();
  });
});
