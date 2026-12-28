import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AIChat from './AIChat';
import { resetKeylessHealth } from '../lib/keylessAutoRoute';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: { uid: 'u1' } }),
}));
vi.mock('../hooks/useCollection', () => ({
  useCollection: () => ({ items: [], loading: false, error: '' }),
}));
vi.mock('../hooks/useSyncedSettings', () => ({
  getStoredKey: () => 'sk-test-own-key',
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

// The 8000-character limit rejects only Keyless cloud sends, so the
// composer counter and warning must appear only there, before Send.
describe('AIChat Keyless character limit warning', () => {
  beforeEach(() => {
    localStorage.clear();
    resetKeylessHealth();
    Element.prototype.scrollIntoView = vi.fn();
  });

  const typeDraft = (length: number) => {
    const box = screen.getByLabelText('Chat message');
    fireEvent.change(box, { target: { value: 'a'.repeat(length) } });
    return box;
  };

  it('shows the counter near the limit for a Keyless cloud model, without a warning under it', () => {
    localStorage.setItem('psw_chat_provider', 'keyless');
    render(<AIChat onSettings={() => undefined} />);
    typeDraft(7000);
    expect(screen.getByTestId('keyless-char-count')).toHaveTextContent(
      '7000/8000',
    );
    expect(screen.queryByTestId('keyless-limit-warning')).toBeNull();
  });

  it('warns politely before Send when a Keyless cloud draft is over the limit, and keeps the draft', () => {
    localStorage.setItem('psw_chat_provider', 'keyless');
    render(<AIChat onSettings={() => undefined} />);
    const box = typeDraft(8001);
    const warning = screen.getByTestId('keyless-limit-warning');
    expect(warning).toHaveAttribute('aria-live', 'polite');
    expect(warning).toHaveTextContent(/8,000-character limit/);
    expect(screen.getByTestId('keyless-char-count')).toHaveTextContent(
      '8001/8000',
    );
    // The draft is never cleared or truncated silently.
    expect((box as HTMLTextAreaElement).value).toHaveLength(8001);
  });

  it('shows no counter or warning for own-key, where the limit does not apply', () => {
    localStorage.setItem('psw_chat_provider', 'own-key');
    render(<AIChat onSettings={() => undefined} />);
    typeDraft(8001);
    expect(screen.queryByTestId('keyless-char-count')).toBeNull();
    expect(screen.queryByTestId('keyless-limit-warning')).toBeNull();
  });

  it('shows no counter or warning for the on-device Offline CBT Guide', () => {
    localStorage.setItem('psw_chat_provider', 'keyless');
    render(<AIChat onSettings={() => undefined} />);
    fireEvent.change(
      screen.getByRole('combobox', { name: 'Choose keyless AI model' }),
      { target: { value: 'local:cbt-coach' } },
    );
    typeDraft(8001);
    expect(screen.queryByTestId('keyless-char-count')).toBeNull();
    expect(screen.queryByTestId('keyless-limit-warning')).toBeNull();
  });
});
