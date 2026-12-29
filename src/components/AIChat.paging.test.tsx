import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AIChat from './AIChat';
import { fetchOlderChatPage } from '../lib/chatHistoryPaging';
import { clearUserCollection } from '../lib/db';

/**
 * #520 older-history paging UI: load page by page beyond the latest
 * 300, honest end-of-history (EN/BN), scroll anchor preserved,
 * clear-chat during paging cannot resurrect older messages, guests
 * never page. Source labelling on paged-in replies is preserved.
 */

const state = vi.hoisted(() => ({
  uid: 'u1' as string | null,
  items: [] as unknown[],
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: state.uid ? { uid: state.uid } : null }),
}));
vi.mock('../hooks/useCollection', () => ({
  useCollection: () => ({ items: state.items, loading: false, error: '' }),
}));
vi.mock('../hooks/useSyncedSettings', () => ({
  getStoredKey: () => '',
  getStoredModel: () => 'openrouter/free',
  useSyncedSettings: () => ({ enabled: false, error: '' }),
}));
vi.mock('../lib/db', () => ({
  addItem: vi.fn().mockResolvedValue({ id: 'new' }),
  clearUserCollection: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../lib/chatHistoryPaging', async (importOriginal) => {
  const actual =
    await importOriginal<typeof import('../lib/chatHistoryPaging')>();
  return { ...actual, fetchOlderChatPage: vi.fn() };
});
vi.mock('../lib/chatProvider', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/chatProvider')>();
  return { ...actual, fetchLiveKeylessModels: vi.fn().mockResolvedValue([]) };
});

const history = (count: number, start = 0) =>
  Array.from({ length: count }, (_, i) => ({
    id: `m${start + i}`,
    role: (start + i) % 2 ? 'assistant' : 'user',
    content: `message ${start + i}`,
    createdAt: start + i + 1,
    timestamp: start + i + 1,
  }));

const olderPage = {
  messages: [
    {
      id: 'old1',
      role: 'user' as const,
      content: 'oldest question',
      createdAt: -2,
      timestamp: -2,
    },
    {
      id: 'old2',
      role: 'assistant' as const,
      content: 'oldest reply',
      createdAt: -1,
      timestamp: -1,
      source: 'offline-guide',
    },
  ],
  exhausted: true,
};

describe('AIChat older-history paging (#520)', () => {
  beforeEach(() => {
    localStorage.clear();
    state.uid = 'u1';
    state.items = history(300, 100);
    vi.mocked(fetchOlderChatPage).mockReset();
    vi.mocked(clearUserCollection).mockClear();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('loads an older page, keeps the scroll anchor, then shows honest end-of-history', async () => {
    let resolvePage!: (page: typeof olderPage) => void;
    vi.mocked(fetchOlderChatPage).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePage = resolve;
        }),
    );
    render(<AIChat onSettings={() => undefined} />);
    const transcript = screen.getByTestId('chat-transcript');
    let fakeScrollHeight = 1000;
    Object.defineProperty(transcript, 'scrollHeight', {
      configurable: true,
      get: () => fakeScrollHeight,
    });
    transcript.scrollTop = 40;

    fireEvent.click(screen.getByTestId('chat-load-older'));
    expect(fetchOlderChatPage).toHaveBeenCalledWith('u1', 'm100');
    expect(screen.getByTestId('chat-load-older')).toBeDisabled();

    // Prepend grows the transcript above the reader by 600px.
    fakeScrollHeight = 1600;
    await act(async () => {
      resolvePage(olderPage);
    });

    // Anchor preserved: same content at the same viewport position,
    // never yanked to the bottom.
    expect(transcript.scrollTop).toBe(640);
    const notice = screen.getByTestId('chat-history-cap-notice');
    expect(notice).toHaveTextContent(
      'You have reached the start of your saved chat history.',
    );
    expect(screen.queryByTestId('chat-load-older')).toBeNull();

    // Scrolling to the top renders the paged-in page with its honest
    // source label intact.
    transcript.scrollTop = 0;
    fireEvent.scroll(transcript);
    expect(screen.getByText('oldest question')).toBeInTheDocument();
    expect(
      screen.getByText(/Offline CBT Guide · on this device, not AI/),
    ).toBeInTheDocument();
  });

  it('shows the loaded count and end state in Bangla', async () => {
    localStorage.setItem('psw_language', 'bn');
    vi.mocked(fetchOlderChatPage).mockResolvedValue({
      messages: olderPage.messages,
      exhausted: false,
    });
    render(<AIChat onSettings={() => undefined} />);
    await act(async () => {
      fireEvent.click(screen.getByTestId('chat-load-older'));
    });
    expect(screen.getByTestId('chat-history-cap-notice')).toHaveTextContent(
      '৩০২টি বার্তা দেখানো হচ্ছে',
    );
    expect(screen.getByTestId('chat-load-older')).toHaveTextContent(
      'আগের বার্তা লোড করুন',
    );
  });

  it('clear-chat during paging discards the in-flight page', async () => {
    let resolvePage!: (page: typeof olderPage) => void;
    vi.mocked(fetchOlderChatPage).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePage = resolve;
        }),
    );
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.click(screen.getByTestId('chat-load-older'));

    fireEvent.click(screen.getByRole('button', { name: 'Info' }));
    fireEvent.click(
      screen.getByRole('button', { name: /Clear chat history/ }),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
    });
    expect(clearUserCollection).toHaveBeenCalledWith('u1', 'chatMessages');

    await act(async () => {
      resolvePage(olderPage);
    });
    // The page that raced the clear must not resurrect.
    expect(screen.queryByText('oldest question')).toBeNull();
    expect(screen.getByTestId('chat-history-cap-notice')).toHaveTextContent(
      'Showing your most recent 300 messages here.',
    );
  });

  it('guests never see paging controls', () => {
    state.uid = null;
    render(<AIChat onSettings={() => undefined} />);
    expect(screen.queryByTestId('chat-load-older')).toBeNull();
    expect(fetchOlderChatPage).not.toHaveBeenCalled();
  });

  it('a failed page load offers retry without losing the transcript', async () => {
    vi.mocked(fetchOlderChatPage)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(olderPage);
    render(<AIChat onSettings={() => undefined} />);
    await act(async () => {
      fireEvent.click(screen.getByTestId('chat-load-older'));
    });
    expect(screen.getByTestId('chat-history-cap-notice')).toHaveTextContent(
      'Older messages could not be loaded.',
    );
    await act(async () => {
      fireEvent.click(screen.getByTestId('chat-load-older'));
    });
    expect(screen.getByTestId('chat-history-cap-notice')).toHaveTextContent(
      'You have reached the start of your saved chat history.',
    );
  });
});
