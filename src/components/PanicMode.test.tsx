import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageContext';
import { installFakeIndexedDb } from '../test/fakeIndexedDb';
import {
  clearCopingFeedbackCache,
  readCopingFeedbackAsync,
} from '../lib/copingFeedback';
import PanicMode from './PanicMode';

const mocks = vi.hoisted(() => ({
  user: null as { uid: string } | null,
  getUserDoc: vi.fn(),
  setUserDoc: vi.fn(),
}));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: mocks.user }) }));
vi.mock('../lib/db', () => ({ getUserDoc: mocks.getUserDoc, setUserDoc: mocks.setUserDoc }));
vi.mock('./CalmGames', () => ({
  default: () => <button type="button">Last calm tool</button>,
}));

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open calm space</button>
      {open && <PanicMode guest onClose={() => setOpen(false)} />}
    </>
  );
}

describe('PanicMode dialog + grounding styles', () => {
  beforeEach(() => {
    mocks.user = null;
    mocks.getUserDoc.mockReset();
    mocks.setUserDoc.mockReset();
  });
  it('traps focus, closes on Escape, restores focus and scroll', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Open calm space' }));
    expect(screen.getByRole('dialog', { name: 'One moment at a time.' })).toBeInTheDocument();
    const close = screen.getByRole('button', { name: 'Close panic mode' });
    expect(close).toHaveFocus();
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.keyDown(close, { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('button', { name: 'Last calm tool' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(close).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open calm space' })).toHaveFocus();
    expect(document.body.style.overflow).toBe('');
  });
  it('gives guests a reach-out path without sign-in, and no absolute reassurance', () => {
    render(<PanicMode guest onClose={() => {}} />);
    const call = screen.getByRole('link', { name: /Call 999/ });
    expect(call).toHaveAttribute('href', 'tel:999');
    expect(
      screen.getByRole('link', { name: /Kaan Pete Roi 09612-119911/ }),
    ).toHaveAttribute('href', 'tel:09612119911');
    expect(screen.getByText(/do not need an account to reach out/i)).toBeInTheDocument();
    expect(screen.queryByText(/not dangerous/i)).not.toBeInTheDocument();
    expect(screen.getByText(/cannot tell whether symptoms need medical care/i)).toBeInTheDocument();
  });
  it('gives signed-in users one-tap 999 and Kaan Pete Roi with hours', () => {
    mocks.user = { uid: 'owner-1' };
    render(<PanicMode onClose={() => {}} />);
    expect(screen.getByRole('link', { name: /Call 999/ })).toHaveAttribute(
      'href',
      'tel:999',
    );
    const kaan = screen.getByRole('link', {
      name: /Kaan Pete Roi 09612-119911 \(daily 3pm–3am, not 24\/7; normal call charge may apply\)/,
    });
    expect(kaan).toHaveAttribute('href', 'tel:09612119911');
    expect(screen.getByText(/Or reach a trusted person below/)).toBeInTheDocument();
    expect(
      screen.queryByText(/do not need an account to reach out/i),
    ).not.toBeInTheDocument();
  });
  it('shows exactly one grounding style at a time', () => {
    render(<PanicMode guest onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: 'Start 60-second exercise' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '60-second guided' }));
    expect(screen.getAllByRole('button', { name: 'Start 60-second exercise' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Exit timed exercise' }));
    expect(screen.getByRole('button', { name: '60-second guided' })).toBeInTheDocument();
  });
});

describe('PanicMode personal coping card privacy (P0-2)', () => {
  const personal = {
    title: 'My coping card',
    steps: 'PERSONAL-SECRET-STEP call my sister',
    updatedAt: 1,
  };
  beforeEach(() => {
    // Signed-in owner exists (PIN-lock / verify-email context), card saved.
    mocks.user = { uid: 'owner-1' };
    mocks.getUserDoc.mockReset().mockResolvedValue(personal);
    mocks.setUserDoc.mockReset();
  });

  it('guest mode with a signed-in user never loads or shows the personal card', async () => {
    render(<PanicMode guest onClose={() => {}} />);
    expect(screen.getByText(/Panic waves usually pass/)).toBeInTheDocument();
    expect(screen.queryByText(/PERSONAL-SECRET-STEP/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.getUserDoc).not.toHaveBeenCalled());
  });

  it('guest wins even if allowPersonalCard is mistakenly passed', async () => {
    render(<PanicMode guest allowPersonalCard onClose={() => {}} />);
    expect(screen.queryByText(/PERSONAL-SECRET-STEP/)).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.getUserDoc).not.toHaveBeenCalled());
  });

  it('non-guest without the explicit opt-in defaults safe (no load)', async () => {
    render(<PanicMode onClose={() => {}} />);
    expect(screen.getByText(/Panic waves usually pass/)).toBeInTheDocument();
    expect(screen.queryByText(/PERSONAL-SECRET-STEP/)).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.getUserDoc).not.toHaveBeenCalled());
  });

  it('authenticated non-guest with opt-in loads the personal card', async () => {
    render(<PanicMode allowPersonalCard onClose={() => {}} />);
    expect(await screen.findByText(/PERSONAL-SECRET-STEP/)).toBeInTheDocument();
    expect(mocks.getUserDoc).toHaveBeenCalledWith('owner-1', 'copingCards', 'default');
  });

  it('switching to guest after load immediately hides the personal card', async () => {
    const { rerender } = render(<PanicMode allowPersonalCard onClose={() => {}} />);
    expect(await screen.findByText(/PERSONAL-SECRET-STEP/)).toBeInTheDocument();
    rerender(<PanicMode guest onClose={() => {}} />);
    expect(screen.queryByText(/PERSONAL-SECRET-STEP/)).not.toBeInTheDocument();
    expect(screen.getByText(/Panic waves usually pass/)).toBeInTheDocument();
  });

  it('All view collapses the adaptive questionnaire; For me now expands it', async () => {
    render(<PanicMode guest onClose={() => {}} />);
    expect(screen.getByRole('button', { name: 'Choose for me' })).toBeInTheDocument();
    expect(screen.queryByText(/How does it feel right now/)).not.toBeInTheDocument();
    expect(screen.getByText('My calm plan')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Choose for me' }));
    expect(await screen.findByText(/How does it feel right now/)).toBeInTheDocument();
  });
});

describe('PanicMode offline indicator + PIN-lock privacy', () => {
  beforeEach(() => {
    localStorage.clear();
    mocks.user = null;
    mocks.getUserDoc.mockReset();
  });

  it('shows EN offline copy inside Calm space and clears when back online', () => {
    Object.defineProperty(navigator, 'onLine', { value: false, configurable: true });
    render(<PanicMode guest onClose={() => {}} />);
    expect(screen.getByRole('status')).toHaveTextContent(/You are offline/i);
    expect(screen.getByRole('status')).toHaveTextContent(/no sign-in or AI needed/i);
    Object.defineProperty(navigator, 'onLine', { value: true, configurable: true });
    fireEvent(window, new Event('online'));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('guest view of a signed-in account hides plan card message, discreet profile and personal contacts', async () => {
    const { activateDataScope, __resetActiveDataScopeForTests } =
      await import('../lib/dataStores');
    const { addEmergencyContact, clearEmergencyContactsCache } =
      await import('../lib/emergencyContacts');
    mocks.user = { uid: 'owner-1' };
    activateDataScope('owner-1');
    clearEmergencyContactsCache('owner-1');
    localStorage.setItem(
      'psw_calm_setup_owner-1',
      JSON.stringify({
        plan: ['card', 'contact'],
        cardMessage: 'PERSONAL-CARD-MESSAGE call my sister',
        preferNonBreathing: true,
        sensory: { minimalWords: true },
        discreet: true,
      }),
    );
    addEmergencyContact(
      { name: 'PERSONAL-CONTACT', phone: '01712-345678' },
      'owner-1',
    );
    try {
      render(<PanicMode guest onClose={() => {}} />);
      expect(screen.queryByText(/PERSONAL-CARD-MESSAGE/)).not.toBeInTheDocument();
      expect(screen.queryByText(/PERSONAL-CONTACT/)).not.toBeInTheDocument();
      expect(screen.queryByText('My contacts')).not.toBeInTheDocument();
      expect(screen.queryByText('A quiet moment.')).not.toBeInTheDocument();
      // Public help is still there.
      expect(screen.getByRole('link', { name: /Call 999/ })).toBeInTheDocument();
    } finally {
      __resetActiveDataScopeForTests();
      clearEmergencyContactsCache('owner-1');
    }
  });

  it('true guest (no account) still sees their own guest-scope card message', () => {
    localStorage.setItem(
      'psw_calm_setup',
      JSON.stringify({
        plan: ['card', 'contact'],
        cardMessage: 'GUEST-OWN-CARD-MESSAGE',
        preferNonBreathing: false,
        sensory: {},
        discreet: false,
      }),
    );
    render(<PanicMode guest onClose={() => {}} />);
    expect(screen.getByText(/GUEST-OWN-CARD-MESSAGE/)).toBeInTheDocument();
  });

  it('surfaces contacts near top of All view and separates them from Games', () => {
    render(<PanicMode guest onClose={() => {}} />);
    const forMe = screen.getByRole('heading', { name: 'For me now' });
    const contacts = screen.getByRole('heading', {
      name: 'Emergency contacts & helplines',
    });
    const plan = screen.getByRole('heading', { name: 'My calm plan' });
    expect(
      forMe.compareDocumentPosition(contacts) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      contacts.compareDocumentPosition(plan) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen.queryByRole('heading', { name: 'Helplines in Bangladesh' }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Interactive games' }));
    expect(
      screen.queryByRole('heading', { name: 'Helplines in Bangladesh' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Call 999/ })).toHaveAttribute(
      'href',
      'tel:999',
    );

    fireEvent.click(screen.getByRole('button', { name: 'All calm tools' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Open contacts & helplines' }),
    );
    expect(
      screen.getByRole('heading', { name: 'Helplines in Bangladesh' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'My contacts' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Call 999/ })).toHaveAttribute(
      'href',
      'tel:999',
    );
  });

  it('hides the duplicate top 999 link in For me now on mobile while keeping the PanicMode 999 link visible', async () => {
    render(<PanicMode guest onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'For me now' }));
    const dup = await screen.findByRole('link', {
      name: /Emergency — dial 999 now/,
    });
    expect(dup.className).toContain('hidden');
    expect(dup.className).toContain('sm:flex');
    const primary = screen.getByRole('link', { name: /Call 999/ });
    expect(primary.className).not.toContain('hidden');
  });
});

describe('PanicMode coping capture', () => {
  beforeAll(() => installFakeIndexedDb());
  beforeEach(() => {
    localStorage.clear();
    mocks.user = null;
    mocks.getUserDoc.mockReset().mockResolvedValue(null);
    mocks.setUserDoc.mockReset();
    clearCopingFeedbackCache(null);
    clearCopingFeedbackCache('owner-1');
  });
  afterEach(() => vi.restoreAllMocks());

  const finishGrounding = () => {
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Finish' }));
  };

  it('guest: capture appears after grounding with 999 still present; Not now saves nothing and never re-prompts', async () => {
    render(<PanicMode guest onClose={() => {}} />);
    finishGrounding();
    expect(
      await screen.findByText('If you want, note how this felt'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Call 999/ })).toHaveAttribute(
      'href',
      'tel:999',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() =>
      expect(
        screen.queryByText('If you want, note how this felt'),
      ).not.toBeInTheDocument(),
    );
    expect(await readCopingFeedbackAsync(null)).toEqual([]);
    // Repeat completion in the same mount: no second prompt.
    fireEvent.click(screen.getByRole('button', { name: 'Do it again' }));
    finishGrounding();
    await new Promise((r) => setTimeout(r, 50));
    expect(
      screen.queryByText('If you want, note how this felt'),
    ).not.toBeInTheDocument();
  });

  it('Escape dismisses the capture prompt first, without closing Calm space (#427)', async () => {
    const onClose = vi.fn();
    render(<PanicMode guest onClose={onClose} />);
    finishGrounding();
    expect(
      await screen.findByText('If you want, note how this felt'),
    ).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() =>
      expect(
        screen.queryByText('If you want, note how this felt'),
      ).not.toBeInTheDocument(),
    );
    // Prompt gone, Calm space still open, nothing saved.
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('link', { name: /Call 999/ })).toBeInTheDocument();
    expect(await readCopingFeedbackAsync(null)).toEqual([]);
    // Second Escape closes Calm space as before.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('guest: saving writes a panic-source grounding entry to the guest scope', async () => {
    render(<PanicMode guest onClose={() => {}} />);
    finishGrounding();
    await screen.findByText('If you want, note how this felt');
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Distress before you started (0–10): 9 of 10',
      }),
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Distress now, after (0–10): 4 of 10' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save rating' }));
    await waitFor(async () =>
      expect(await readCopingFeedbackAsync(null)).toHaveLength(1),
    );
    const [saved] = await readCopingFeedbackAsync(null);
    expect(saved).toMatchObject({
      techniqueId: 'grounding-54321',
      kind: 'technique',
      distressBefore: 9,
      distressAfter: 4,
      helpful: 'yes',
      source: 'panic',
    });
  });

  it('PIN-lock style rendering (user present, guest shell) hides capture entirely', async () => {
    mocks.user = { uid: 'owner-1' };
    render(<PanicMode guest allowPersonalCard={false} onClose={() => {}} />);
    finishGrounding();
    await new Promise((r) => setTimeout(r, 50));
    expect(
      screen.queryByText('If you want, note how this felt'),
    ).not.toBeInTheDocument();
    expect(await readCopingFeedbackAsync(null)).toEqual([]);
    expect(await readCopingFeedbackAsync('owner-1')).toEqual([]);
  });

  it('calm 4-6 breathing stopped after 30s prompts; box pattern never does', async () => {
    render(<PanicMode guest onClose={() => {}} />);
    const realNow = Date.now();
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(realNow);
    // Box first: no capture even after 31s.
    fireEvent.click(screen.getByRole('button', { name: 'Box 4–4–4–4' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Start breathing guide' }),
    );
    nowSpy.mockReturnValue(realNow + 31_000);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await new Promise((r) => setTimeout(r, 50));
    expect(
      screen.queryByText('If you want, note how this felt'),
    ).not.toBeInTheDocument();
    // Calm 4-6 for 31s: capture appears.
    fireEvent.click(screen.getByRole('button', { name: 'Calm 4–6' }));
    nowSpy.mockReturnValue(realNow + 40_000);
    fireEvent.click(
      screen.getByRole('button', { name: 'Start breathing guide' }),
    );
    nowSpy.mockReturnValue(realNow + 71_000);
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(
      await screen.findByText('If you want, note how this felt'),
    ).toBeInTheDocument();
  });

  it('Bangla capture copy', async () => {
    localStorage.setItem('psw_language', 'bn');
    render(
      <LanguageProvider>
        <PanicMode guest onClose={() => {}} />
      </LanguageProvider>,
    );
    // Grounding walkthrough buttons are Bangla in bn mode.
    for (let i = 0; i < 4; i += 1) {
      fireEvent.click(screen.getByRole('button', { name: 'পরেরটি' }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'শেষ করুন' }));
    expect(
      await screen.findByText('চাইলে, কেমন লেগেছে লিখে রাখুন'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'এখন নয়' })).toBeInTheDocument();
    expect(screen.getByText(/শুধু এই ডিভাইসে এনক্রিপ্ট/)).toBeInTheDocument();
  });
});

describe('PanicMode one-hand mode entry', () => {
  it('opens one-hand mode with exactly one 999 and returns to all tools', () => {
    localStorage.setItem('psw_language', 'en');
    render(<PanicMode guest onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /One-hand mode/ }));
    expect(
      screen.getByRole('button', { name: 'Breathe with me' }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Call 999/ })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'All calm tools' }));
    expect(
      screen.getByRole('button', { name: /One-hand mode/ }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Call 999/ })).toHaveLength(1);
  });
});

describe('PanicMode My Calm Card (#213)', () => {
  beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem('psw_language', 'en');
    mocks.user = null;
    mocks.getUserDoc.mockReset();
    const { clearCalmSetupCache } = await import('../lib/calmSetup');
    clearCalmSetupCache(null);
    clearCalmSetupCache('owner-1');
  });

  it('guest: My Calm Card pill shows the guest card, exactly one 999, Kaan unchanged', () => {
    localStorage.setItem(
      'psw_calm_setup',
      JSON.stringify({
        plan: ['card'],
        cardMessage: 'GUEST-CALMING-LINE',
        calmCard: {
          steps: ['GUEST-STEP-ONE', '', ''],
          trustedName: 'Sister',
          trustedPhone: '01712-345678',
        },
        sensory: {},
      }),
    );
    render(<PanicMode guest onClose={() => {}} onReachSomeone={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'My Calm Card' }));
    expect(screen.getByText('When panic comes, I will…')).toBeInTheDocument();
    expect(screen.getByText('GUEST-STEP-ONE')).toBeInTheDocument();
    // Calming line is cardMessage, shared with the communication card below.
    expect(screen.getAllByText('GUEST-CALMING-LINE').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('link', { name: 'Call Sister' })).toHaveAttribute(
      'href',
      'tel:01712345678',
    );
    expect(
      screen.getByText('If you feel unsafe, seek urgent help'),
    ).toBeInTheDocument();
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    expect(
      screen.getByRole('link', { name: /Kaan Pete Roi 09612-119911/ }),
    ).toHaveAttribute('href', 'tel:09612119911');
  });

  it('guest rendering of a signed-in account never shows or edits the personal card, safety line stays', async () => {
    const { activateDataScope, __resetActiveDataScopeForTests } =
      await import('../lib/dataStores');
    mocks.user = { uid: 'owner-1' };
    activateDataScope('owner-1');
    localStorage.setItem(
      'psw_calm_setup_owner-1',
      JSON.stringify({
        plan: ['card'],
        cardMessage: 'PERSONAL-CALMING-LINE',
        calmCard: {
          steps: ['PERSONAL-STEP-SECRET', '', ''],
          trustedName: 'PERSONAL-PERSON',
          trustedPhone: '01712-999999',
        },
        sensory: {},
      }),
    );
    try {
      render(<PanicMode guest onClose={() => {}} onReachSomeone={() => {}} />);
      fireEvent.click(screen.getByRole('button', { name: 'My Calm Card' }));
      expect(screen.queryByText(/PERSONAL-STEP-SECRET/)).not.toBeInTheDocument();
      expect(screen.queryByText(/PERSONAL-PERSON/)).not.toBeInTheDocument();
      expect(screen.queryByText(/PERSONAL-CALMING-LINE/)).not.toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: /Edit my calm card|Set up my calm card/ }),
      ).toBeNull();
      expect(
        screen.getByText('If you feel unsafe, seek urgent help'),
      ).toBeInTheDocument();
      expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
    } finally {
      __resetActiveDataScopeForTests();
    }
  });

  it('offers one opt-in Keep screen on switch for the calm space, below the single tel:999 (#507)', () => {
    render(<PanicMode guest onClose={() => {}} />);
    const toggles = screen.getAllByRole('switch', { name: 'Keep screen on' });
    expect(toggles).toHaveLength(1);
    expect(toggles[0]).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/uses more battery/)).toBeInTheDocument();
    const emergencyLinks = document.querySelectorAll('a[href="tel:999"]');
    expect(emergencyLinks).toHaveLength(1);
    // The emergency link comes before the wake-lock switch in the DOM:
    // nothing new sits above or obscures 999.
    expect(
      emergencyLinks[0].compareDocumentPosition(toggles[0]) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe('PanicMode breathing phase announcements (#308)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('psw_language', 'en');
    mocks.user = null;
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('off by default: phase word is not a live region', () => {
    render(<PanicMode guest onClose={() => {}} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Start breathing guide' }),
    );
    const word = screen.getByText('Breathe in…');
    expect(word).not.toHaveAttribute('aria-live');
  });

  it('opted in: polite live region follows phase changes only', () => {
    localStorage.setItem('psw_breathing_announce', '1');
    vi.useFakeTimers();
    render(<PanicMode guest onClose={() => {}} />);
    fireEvent.click(
      screen.getByRole('button', { name: 'Start breathing guide' }),
    );
    const word = screen.getByText('Breathe in…');
    expect(word).toHaveAttribute('aria-live', 'polite');
    expect(word).toHaveAttribute('aria-atomic', 'true');
    // Calm 4-6: in (4s) -> out (6s) -> in. No per-second updates.
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(screen.getByText('Breathe out…')).toHaveAttribute(
      'aria-live',
      'polite',
    );
    act(() => {
      vi.advanceTimersByTime(6000);
    });
    expect(screen.getByText('Breathe in…')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Call 999/ })).toHaveLength(1);
  });
});
