import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AIChat from './AIChat';
import { addItem } from '../lib/db';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));
vi.mock('../hooks/useCollection', () => ({
  useCollection: () => ({ items: [], loading: false, error: '' }),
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

describe('AIChat as guest (no account)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('psw_chat_provider', 'keyless');
    vi.mocked(addItem).mockClear();
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('sends via the Offline CBT Guide, keeps turns in-session, never writes Firestore', async () => {
    render(<AIChat onSettings={() => undefined} />);
    // Guest/privacy facts are collapsed by default, 1 tap away via Info.
    expect(screen.queryByText(/Guest chat:/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Info' }));
    expect(screen.getByText(/Guest chat:/)).toBeInTheDocument();
    expect(screen.getByText(/external AI provider/)).toBeInTheDocument();

    fireEvent.change(
      screen.getByRole('combobox', { name: 'Choose keyless AI model' }),
      { target: { value: 'local:cbt-coach' } },
    );
    fireEvent.change(screen.getByLabelText('Chat message'), {
      target: { value: 'I feel panicky right now' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(
      (await screen.findAllByText('I feel panicky right now')).length,
    ).toBeGreaterThan(0);
    expect(
      await screen.findByText(/Offline CBT Guide · on this device, not AI/),
    ).toBeInTheDocument();
    expect(addItem).not.toHaveBeenCalled();
  });
});
