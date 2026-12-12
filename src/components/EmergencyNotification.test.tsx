import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { EmergencyNotification } from './EmergencyNotification';

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../lib/trustedContacts', () => ({
  loadTrustedContacts: async () => [],
  saveTrustedContacts: vi.fn(),
  buildSupportMessage: () => 'msg',
  cleanTelNumber: () => '',
  cleanWhatsAppDigits: () => '',
}));

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Reach out</button>
      {open && <EmergencyNotification onClose={() => setOpen(false)} />}
    </>
  );
}

describe('EmergencyNotification dialog focus', () => {
  it('Shift+Tab from the heading wraps inside (held PR #96 regression)', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Reach out' }));
    const heading = screen.getByRole('heading', { name: 'Reach a relative or friend' });
    expect(heading).toHaveFocus();
    fireEvent.keyDown(heading, { key: 'Tab', shiftKey: true });
    expect(screen.getByRole('button', { name: /share to any app/i })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(screen.getByRole('button', { name: 'Close support outreach' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reach out' })).toHaveFocus();
  });
});
