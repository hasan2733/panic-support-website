/**
 * Guest mode: using the app without an account.
 *
 * The flag only remembers that this device chose "continue as guest"
 * so a reload lands back in the guest shell instead of the sign-in
 * screen. It is NOT an identity and carries no data: guest data lives
 * in the guest data scope (see dataStores / trustedContacts /
 * checkinStorage), which sign-in never wipes — activateDataScope
 * stashes it and it is restored when the device returns to guest.
 */
export const GUEST_MODE_KEY = 'psw_guest_mode';

export function readGuestMode(): boolean {
  try {
    return localStorage.getItem(GUEST_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeGuestMode(on: boolean): void {
  try {
    if (on) localStorage.setItem(GUEST_MODE_KEY, '1');
    else localStorage.removeItem(GUEST_MODE_KEY);
  } catch {
    /* storage unavailable: guest mode still works for this session */
  }
}
