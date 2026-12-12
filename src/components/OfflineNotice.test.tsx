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
