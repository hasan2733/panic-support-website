import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import PinLockScreen from './PinLockScreen';
import { setPin } from '../lib/pinLock';

describe('PinLockScreen (#80)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  it('unlocks with the right PIN, rejects a wrong one, and keeps guest help reachable', async () => {
    await setPin('4321');
    const onUnlock = vi.fn();
    const onGuestHelp = vi.fn();
    const onForgotPin = vi.fn();
    render(
      <PinLockScreen
        onUnlock={onUnlock}
        onGuestHelp={onGuestHelp}
        onForgotPin={onForgotPin}
      />,
    );

    // Help is never blocked behind the PIN.
    fireEvent.click(
      screen.getByRole('button', { name: /I need help now/ }),
    );
    expect(onGuestHelp).toHaveBeenCalledTimes(1);

    const input = screen.getByLabelText('PIN');
    fireEvent.change(input, { target: { value: '0000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    // PBKDF2 verify is intentionally slow; allow well past findBy's
    // 1s default so a loaded CI machine does not flake this.
    expect(
      await screen.findByRole('alert', {}, { timeout: 10_000 }),
    ).toHaveTextContent(/does not match/);
    expect(onUnlock).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: '4321' } });
    fireEvent.click(screen.getByRole('button', { name: 'Unlock' }));
    await waitFor(() => expect(onUnlock).toHaveBeenCalledTimes(1), {
      timeout: 10_000,
    });
  }, 30_000);

  it('forgot-PIN recovery requires an explicit confirmation', async () => {
    await setPin('4321');
    const onForgotPin = vi.fn();
    render(
      <PinLockScreen
        onUnlock={vi.fn()}
        onGuestHelp={vi.fn()}
        onForgotPin={onForgotPin}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Forgot your PIN?' }),
    );
    expect(onForgotPin).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole('button', { name: /Remove PIN & sign out/ }),
    );
    expect(onForgotPin).toHaveBeenCalledTimes(1);
  });
});
