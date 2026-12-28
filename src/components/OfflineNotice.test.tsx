import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '../context/AuthContext';
import { LanguageProvider } from '../i18n/LanguageContext';
import { CrisisPillStrip } from './CrisisPills';
import OfflineNotice from './OfflineNotice';

vi.mock('../context/AuthContext', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../context/AuthContext')>();
  return {
    ...actual,
    useAuth: () => ({ user: null, loading: false, authError: null, logOut: vi.fn() }),
  };
});

function setOnline(value: boolean) {
  Object.defineProperty(navigator, 'onLine', { value, configurable: true });
}

describe('OfflineNotice', () => {
  afterEach(() => setOnline(true));
  it('shows truthful copy offline, dismisses, and reappears next time', () => {
    setOnline(false);
    render(<OfflineNotice />);
    expect(screen.getByRole('status')).toHaveTextContent(/calm space/i);
    expect(screen.getByRole('status')).not.toHaveTextContent(/journal/i);
    // Safety plan (Settings) / chat are lazy chunks outside the precache:
    // copy must caveat first-open, not promise they still work offline.
    expect(screen.getByRole('status')).toHaveTextContent(
      /safety plan or chat.*may need a connection the first time/i,
    );
    expect(screen.getByRole('status')).not.toHaveTextContent(
      /safety plan on this device.*still work/i,
    );
    const call = screen.getByRole('link', { name: /Call 999/ });
    expect(call).toHaveAttribute('href', 'tel:999');
    expect(call.className).toContain('min-h-11');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss offline notice' }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    fireEvent(window, new Event('online'));
    fireEvent(window, new Event('offline'));
    expect(screen.getByRole('status')).toBeInTheDocument();
  });
  it('renders nothing while online', () => {
    setOnline(true);
    render(<OfflineNotice />);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
  it('keeps an accepted second tel:999 while the dismissible offline banner is shown, then drops to one', () => {
    // Accepted duplicate in offline state: the global OfflineNotice banner is
    // dismissible and sits above the screen, while CrisisPillStrip keeps 999
    // reachable inside the screen even after the offline banner is dismissed.
    setOnline(false);
    render(
      <AuthProvider>
        <LanguageProvider>
          <OfflineNotice />
          <CrisisPillStrip />
        </LanguageProvider>
      </AuthProvider>,
    );
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss offline notice' }));
    expect(document.querySelectorAll('a[href="tel:999"]')).toHaveLength(1);
  });
});
