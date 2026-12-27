import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import OfflineNotice from './OfflineNotice';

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
});
