import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WakeLockToggle from './WakeLockToggle';
import { LanguageProvider } from '../i18n/LanguageContext';
import { AuthProvider } from '../context/AuthContext';

function installWakeLock() {
  const sentinel = {
    released: false,
    release: vi.fn(async () => {
      sentinel.released = true;
    }),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
  const request = vi.fn(async () => sentinel);
  Object.defineProperty(window.navigator, 'wakeLock', {
    configurable: true,
    value: { request },
  });
  return { sentinel, request };
}

function removeWakeLock() {
  Object.defineProperty(window.navigator, 'wakeLock', {
    configurable: true,
    value: undefined,
  });
}

afterEach(() => {
  vi.useRealTimers();
  removeWakeLock();
  localStorage.removeItem('psw_language');
  vi.restoreAllMocks();
});

describe('WakeLockToggle (#507)', () => {
  it('is off by default, states the battery cost, and acquires only after opt-in during a session', async () => {
    const { request } = installWakeLock();
    render(<WakeLockToggle sessionActive />);
    const toggle = screen.getByRole('switch', { name: 'Keep screen on' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(screen.getByText(/uses more battery/)).toBeInTheDocument();
    expect(request).not.toHaveBeenCalled();

    fireEvent.click(toggle);
    await act(async () => undefined);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    expect(request).toHaveBeenCalledWith('screen');
    expect(
      screen.getByText('Screen will stay on for this session.'),
    ).toBeInTheDocument();
  });

  it('waits for the session to start before acquiring', async () => {
    const { request } = installWakeLock();
    const { rerender } = render(<WakeLockToggle sessionActive={false} />);
    fireEvent.click(screen.getByRole('switch', { name: 'Keep screen on' }));
    await act(async () => undefined);
    expect(request).not.toHaveBeenCalled();
    expect(
      screen.getByText('It will start when the session starts.'),
    ).toBeInTheDocument();

    rerender(<WakeLockToggle sessionActive />);
    await act(async () => undefined);
    expect(request).toHaveBeenCalledWith('screen');
  });

  it('shows an honest unsupported note instead of an error state', () => {
    removeWakeLock();
    render(<WakeLockToggle sessionActive />);
    const toggle = screen.getByRole('switch', { name: 'Keep screen on' });
    expect(toggle).toBeDisabled();
    expect(
      screen.getByText(/can't keep the screen on/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders Bangla copy in Bangla mode', () => {
    removeWakeLock();
    localStorage.setItem('psw_language', 'bn');
    render(
      <AuthProvider>
        <LanguageProvider>
          <WakeLockToggle sessionActive />
        </LanguageProvider>
      </AuthProvider>,
    );
    expect(
      screen.getByRole('switch', { name: 'পর্দা চালু রাখুন' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/ব্যাটারি বেশি খরচ হয়/)).toBeInTheDocument();
    expect(
      screen.getByText(/এই ব্রাউজার পর্দা চালু রাখতে পারে না/),
    ).toBeInTheDocument();
  });

  it('turns itself off with a calm note at the 30-minute cap', async () => {
    vi.useFakeTimers();
    const { sentinel } = installWakeLock();
    render(<WakeLockToggle sessionActive />);
    const toggle = screen.getByRole('switch', { name: 'Keep screen on' });
    fireEvent.click(toggle);
    await act(async () => undefined);
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    act(() => vi.advanceTimersByTime(30 * 60 * 1000));
    expect(sentinel.release).toHaveBeenCalled();
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    expect(
      screen.getByText(/turned itself off after 30 minutes/),
    ).toBeInTheDocument();
  });
});
