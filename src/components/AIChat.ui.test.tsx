import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AIChat from './AIChat';
import { addItem } from '../lib/db';

const collection = vi.hoisted(() => ({
  items: [] as {
    id: string;
    role: string;
    content: string;
    createdAt: number;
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
    expect(screen.getByLabelText('Chat message')).toHaveAttribute('enterkeyhint', 'send');
  });

  it('has one model selector: pills only, no duplicate dropdown', () => {
    render(<AIChat onSettings={() => undefined} />);

    expect(screen.queryByRole('combobox')).toBeNull();
    const group = screen.getByRole('group', {
      name: 'Choose keyless AI model',
    });
    const pills = within(group).getAllByRole('button');
    const labels = pills.map((p) => p.textContent);
    expect(labels).toContain('Gemma 4 31B');
    expect(labels).toContain('Reasoning (Pollinations)');
    expect(labels).toContain('Offline CBT Guide');

    // Exactly one pill is marked selected, and tapping another moves it.
    expect(
      pills.filter((p) => p.getAttribute('aria-pressed') === 'true'),
    ).toHaveLength(1);
    const offline = within(group).getByRole('button', {
      name: 'Offline CBT Guide',
    });
    fireEvent.click(offline);
    expect(offline).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem('psw_keyless_model')).toBe('local:cbt-coach');
  });

  it('makes the conversation, support rail and open prompt drawer keyboard focusable', () => {
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Prompts' }));

    for (const area of [
      screen.getByRole('region', { name: 'Conversation' }),
      screen.getByRole('complementary', {
        name: 'Quick support and starter prompts',
      }),
      screen.getByRole('region', { name: 'Quick prompts' }),
    ]) {
      expect(area).toHaveAttribute('tabindex', '0');
      area.focus();
      expect(area).toHaveFocus();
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

  it('keeps the provider toggle and Info working without the dropdown', () => {
    render(<AIChat onSettings={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: 'Info' }));
    expect(screen.getByText(/automatically\s+tries the other keyless models/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'My API key' }));
    expect(
      screen.queryByRole('group', { name: 'Choose keyless AI model' }),
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Keyless AI' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Keyless AI' }));
    expect(
      screen.getByRole('group', { name: 'Choose keyless AI model' }),
    ).toBeInTheDocument();
  });
  it('keeps the reply visible with a retry when saving fails', async () => {
    vi.mocked(addItem).mockClear();
    vi.mocked(addItem).mockRejectedValueOnce(new Error('offline'));
    const { container } = render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(screen.getByRole('button', { name: 'Offline CBT Guide' }));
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
});
