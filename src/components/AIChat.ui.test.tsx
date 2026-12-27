import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AIChat from './AIChat';
import { resetKeylessHealth } from '../lib/keylessAutoRoute';
import { addItem } from '../lib/db';

const collection = vi.hoisted(() => ({
  items: [] as {
    id: string;
    role: string;
    content: string;
    createdAt: number;
    source?: string;
    sourceLabel?: string;
  }[],
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'u1' } }),
}));
vi.mock('../hooks/useCollection', () => ({
  useCollection: () => ({ items: collection.items, loading: false, error: '' }),
}));
vi.mock('../hooks/useSyncedSettings', () => ({
  getStoredKey: () => '',
  getStoredModel: () => 'openrouter/free',
  useSyncedSettings: () => ({ enabled: false, error: '' }),
}));
vi.mock('../lib/db', () => ({
  addItem: vi.fn().mockResolvedValue({ id: 'new' }),
  clearUserCollection: vi.fn(),
}));
vi.mock('../lib/chatProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/chatProvider')>();
  return { ...actual, fetchLiveKeylessModels: vi.fn().mockResolvedValue([]) };
});

describe('AIChat transcript and model selector', () => {
  beforeEach(() => {
    localStorage.clear();
    resetKeylessHealth();
    localStorage.setItem('psw_chat_provider', 'keyless');
    collection.items = [];
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('does not render blank saved messages as empty bubbles', () => {
    collection.items = [
      { id: 'blank-first', role: 'assistant', content: '', createdAt: 1 },
      { id: 'spaces', role: 'user', content: '   \n  ', createdAt: 2 },
      { id: 'real', role: 'user', content: 'I feel panicky', createdAt: 3 },
      {
        id: 'reply',
        role: 'assistant',
        content: '\n\nYou are safe right now.',
        createdAt: 4,
      },
    ];
    render(<AIChat onSettings={() => undefined} />);

    expect(screen.getByText('I feel panicky')).toBeInTheDocument();
    expect(screen.getByText('You are safe right now.')).toBeInTheDocument();
    // Only the two real turns get a bubble header; the blank ones are gone.
    expect(screen.getAllByText('You')).toHaveLength(1);
    expect(screen.getAllByText('Reflection companion')).toHaveLength(1);
  });

  it('shows a Send key on mobile keyboards', () => {
    render(<AIChat onSettings={() => undefined} />);
    expect(screen.getByLabelText('Chat message')).toHaveAttribute(
      'enterkeyhint',
      'send',
    );
  });

  it('has one model selector: a single compact dropdown, no pill row', () => {
    render(<AIChat onSettings={() => undefined} />);

    const select = screen.getByRole('combobox', {
      name: 'Choose keyless AI model',
    });
    // Exactly one selector in the whole chat.
    expect(screen.getAllByRole('combobox')).toHaveLength(1);
    const labels = within(select)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(labels).toContain('Gemma 4 31B');
    expect(labels).toContain('Reasoning (Pollinations)');
    expect(labels).toContain('Offline CBT Guide');

    fireEvent.change(select, { target: { value: 'local:cbt-coach' } });
    expect(select).toHaveValue('local:cbt-coach');
    expect(localStorage.getItem('psw_keyless_model')).toBe('local:cbt-coach');
  });

  it('collapses privacy/guest/model info behind one Info tap', () => {
    render(<AIChat onSettings={() => undefined} />);
    // Collapsed by default: no always-open privacy card.
    expect(screen.queryByText(/external AI provider/)).toBeNull();
    const info = screen.getByRole('button', { name: 'Info' });
    expect(info).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(info);
    expect(info).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(/external AI provider/)).toBeInTheDocument();
    expect(
      screen.getByText(/automatically\s+tries the other keyless models/),
    ).toBeInTheDocument();
    fireEvent.click(info);
    expect(screen.queryByText(/external AI provider/)).toBeNull();
  });

  it('has one visible title, icon Clear, and 44px chat controls', () => {
    vi.stubGlobal('speechSynthesis', {
      speak: vi.fn(),
      cancel: vi.fn(),
      getVoices: () => [],
    });
    collection.items = [
      { id: 'u', role: 'user', content: 'help', createdAt: 1 },
      { id: 'a', role: 'assistant', content: 'Reply.', createdAt: 2 },
    ];
    render(<AIChat onSettings={() => undefined} />);
    // The app header owns the visible "Chat" title; the screen h1 is
    // screen-reader only, so there is no duplicate visible heading.
    const h1 = screen.getByRole('heading', {
      level: 1,
      name: 'Reflection chat',
    });
    expect(h1).toHaveClass('sr-only');
    for (const name of ['Info', 'Prompts', 'Send']) {
      const btn = screen.getByRole('button', { name });
      expect(btn.className).toMatch(/h-11|min-h-11/);
    }
    for (const name of ['Listen to this reply', 'Copy', 'Regenerate']) {
      const btn = screen.getByRole('button', { name });
      expect(btn.className).toContain('min-h-11');
      expect(btn.className).not.toMatch(/min-h-(9|10)(?!\d)/);
    }
    expect(
      screen.getByRole('combobox', { name: 'Choose keyless AI model' })
        .className,
    ).toContain('min-h-11');
    // Clear is 2 taps away inside Info (keeps the toolbar one row).
    expect(screen.queryByRole('button', { name: /Clear/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Info' }));
    expect(
      screen.getByRole('button', { name: 'Clear chat history' }).className,
    ).toContain('min-h-11');
  });

  it('keeps the conversation keyboard focusable without extra tab stops', () => {
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Prompts' }));

    const transcript = screen.getByRole('region', { name: 'Conversation' });
    expect(transcript).toHaveAttribute('tabindex', '0');
    transcript.focus();
    expect(transcript).toHaveFocus();
    // Rail and prompt drawer are labelled but not redundant tab stops.
    for (const area of [
      screen.getByRole('complementary', {
        name: 'Quick support and starter prompts',
      }),
      screen.getByRole('region', { name: 'Quick prompts' }),
    ]) {
      expect(area).not.toHaveAttribute('tabindex');
    }
  });

  it('lets the support panel hide so the chat can use the full width', () => {
    render(<AIChat onSettings={() => undefined} />);

    expect(
      screen.getByRole('complementary', {
        name: 'Quick support and starter prompts',
      }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hide support panel' }));
    expect(
      screen.queryByRole('complementary', {
        name: 'Quick support and starter prompts',
      }),
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show support panel' }));
    expect(
      screen.getByRole('complementary', {
        name: 'Quick support and starter prompts',
      }),
    ).toBeInTheDocument();
  });

  it('keeps the provider toggle and Info working with the single selector', () => {
    render(<AIChat onSettings={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: 'Info' }));
    expect(
      screen.getByText(/automatically\s+tries the other keyless models/),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'My API key' }));
    expect(
      screen.queryByRole('combobox', { name: 'Choose keyless AI model' }),
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Keyless AI' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Keyless AI' }));
    expect(
      screen.getByRole('combobox', { name: 'Choose keyless AI model' }),
    ).toBeInTheDocument();
  });
  it('renders only the latest 100 messages until Show earlier is tapped', () => {
    collection.items = Array.from({ length: 150 }, (_, i) => ({
      id: `m${i}`,
      role: i % 2 ? 'assistant' : 'user',
      content: `message ${i}`,
      createdAt: i + 1,
    }));
    render(<AIChat onSettings={() => undefined} />);
    expect(screen.queryByText('message 0')).toBeNull();
    expect(screen.getByText('message 149')).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: /Show earlier messages \(50 more\)/ }),
    );
    expect(screen.getByText('message 0')).toBeInTheDocument();
  });

  it('keeps the reply visible with a retry when saving fails', async () => {
    vi.mocked(addItem).mockClear();
    vi.mocked(addItem).mockRejectedValueOnce(new Error('offline'));
    const { container } = render(<AIChat onSettings={() => undefined} />);
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Choose keyless AI model' }),
      { target: { value: 'local:cbt-coach' } },
    );
    fireEvent.change(screen.getByLabelText('Chat message'), {
      target: { value: 'my heart is racing' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    // Reply is not lost: bubble + retry notice stay, draft not restored.
    const unsaved = await screen.findByTestId('unsaved-reply');
    expect(unsaved).toHaveTextContent(/30-second reset/);
    expect(screen.getByRole('alert')).toHaveTextContent(/could not be saved/);
    expect(screen.getByLabelText('Chat message')).toHaveValue('');
    // Announced to screen readers.
    const liveRegions = [...container.querySelectorAll('[aria-live="polite"]')];
    expect(
      liveRegions.some((el) => /30-second reset/.test(el.textContent ?? '')),
    ).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Try saving again' }));
    await waitFor(() =>
      expect(screen.queryByTestId('unsaved-reply')).not.toBeInTheDocument(),
    );
    // Failed user save + retry user + retry assistant; no duplicate send.
    expect(vi.mocked(addItem)).toHaveBeenCalledTimes(3);
  });

  it('labels offline-guide and AI replies honestly in their headers', () => {
    collection.items = [
      { id: 'u', role: 'user', content: 'help', createdAt: 1 },
      {
        id: 'off',
        role: 'assistant',
        content: 'On-device reply.',
        createdAt: 2,
        source: 'offline-guide',
      },
      {
        id: 'ai',
        role: 'assistant',
        content: 'Cloud reply.',
        createdAt: 3,
        source: 'ai',
        sourceLabel: 'Mistral Nemo',
      },
    ];
    render(<AIChat onSettings={() => undefined} />);
    expect(
      screen.getByText('Offline CBT Guide · on this device, not AI'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('chat-transcript')).getByText('Mistral Nemo'),
    ).toBeInTheDocument();
  });

  it('always shows the panic shortcut bar with Call 999 and a reach-someone fallback', () => {
    const onEmergency = vi.fn();
    render(<AIChat onSettings={() => undefined} onEmergency={onEmergency} />);
    const bar = screen.getByTestId('panic-shortcut-bar');
    expect(within(bar).getByRole('link', { name: /Call 999/ })).toHaveAttribute(
      'href',
      'tel:999',
    );
    // Narrow-phone visible label is short ("Reach out") so the
    // 360px crisis row never truncates; aria-label stays full.
    expect(within(bar).getByText('Reach out')).toBeInTheDocument();
    fireEvent.click(within(bar).getByRole('button', { name: 'Reach someone' }));
    expect(onEmergency).toHaveBeenCalledTimes(1);
    expect(
      within(bar).getByRole('button', { name: /Breathe & ground/ }),
    ).toBeInTheDocument();
  });

  it('offers call/message for the saved trusted contact without showing the number', async () => {
    localStorage.setItem(
      'psw_trusted_contacts_u1',
      JSON.stringify([
        { id: 'c1', name: 'Maa Rahman', phone: '+880 1700-000000' },
      ]),
    );
    render(
      <AIChat onSettings={() => undefined} onEmergency={() => undefined} />,
    );
    const bar = screen.getByTestId('panic-shortcut-bar');
    const call = await within(bar).findByRole('link', { name: 'Call Maa' });
    expect(call).toHaveAttribute('href', 'tel:+8801700000000');
    const sms = within(bar).getByRole('link', { name: 'Message Maa' });
    expect(sms.getAttribute('href')).toMatch(/^sms:\+8801700000000\?body=/);
    expect(bar.textContent).not.toContain('1700');
  });

  it('runs the in-chat breathing timer through in/out phases', () => {
    vi.useFakeTimers();
    try {
      render(<AIChat onSettings={() => undefined} onPanic={() => undefined} />);
      fireEvent.click(screen.getByRole('button', { name: /Breathe & ground/ }));
      expect(screen.getByTestId('mini-breathing')).toHaveTextContent(
        /Breathe in slowly/,
      );
      act(() => {
        vi.advanceTimersByTime(4000);
      });
      expect(screen.getByTestId('mini-breathing')).toHaveTextContent(
        /Let it out slowly/,
      );
      act(() => {
        vi.advanceTimersByTime(6000);
      });
      expect(screen.getByTestId('mini-breathing')).toHaveTextContent(
        /1 slow breath done/,
      );
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      expect(screen.queryByTestId('mini-breathing')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('emphasises the panic bar when the typed message reads as a crisis', () => {
    render(<AIChat onSettings={() => undefined} />);
    expect(screen.getByTestId('panic-shortcut-bar')).not.toHaveTextContent(
      /face this alone/,
    );
    fireEvent.change(screen.getByLabelText('Chat message'), {
      target: { value: 'I want to die' },
    });
    expect(screen.getByTestId('panic-shortcut-bar')).toHaveTextContent(
      /face this alone/,
    );
  });

  it('answers with the offline guide immediately when the browser is offline', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const onlineSpy = vi
      .spyOn(navigator, 'onLine', 'get')
      .mockReturnValue(false);
    try {
      render(<AIChat onSettings={() => undefined} />);
      expect(
        screen.getByText(/Offline — Offline CBT Guide will reply/),
      ).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText('Chat message'), {
        target: { value: 'my heart is racing' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      const notice = await screen.findByTestId('auto-route-notice');
      expect(notice).toHaveTextContent(/not AI/);
      expect(fetchMock).not.toHaveBeenCalled();
      const assistant = vi
        .mocked(addItem)
        .mock.calls.map((c) => c[2] as { role: string; source?: string })
        .filter((m) => m.role === 'assistant');
      expect(assistant).toEqual([
        expect.objectContaining({ source: 'offline-guide' }),
      ]);
    } finally {
      onlineSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  it('shows the panic bar in Bangla when Bangla is selected', () => {
    localStorage.setItem('psw_language', 'bn');
    render(
      <AIChat onSettings={() => undefined} onEmergency={() => undefined} />,
    );
    const bar = screen.getByTestId('panic-shortcut-bar');
    expect(within(bar).getByRole('link', { name: /999/ })).toHaveAttribute(
      'href',
      'tel:999',
    );
    expect(bar).toHaveTextContent('শ্বাস ও গ্রাউন্ডিং');
  });
});
