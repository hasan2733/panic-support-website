import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EmergencyNotification } from './EmergencyNotification';

const mocks = vi.hoisted(() => ({
  contacts: [] as Array<Record<string, string>>,
}));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../lib/trustedContacts', () => ({
  loadTrustedContacts: async () => mocks.contacts,
  saveTrustedContacts: vi.fn(),
  buildSupportMessage: () => 'msg',
  cleanTelNumber: (phone?: string) => phone ?? '',
  cleanWhatsAppDigits: (phone?: string) => (phone ?? '').replace(/\D/g, ''),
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
  beforeEach(() => {
    mocks.contacts = [];
  });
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

describe('EmergencyNotification contact link names (accessibility P0-4)', () => {
  beforeEach(() => {
    mocks.contacts = [
      { id: 'c1', name: 'Mom', phone: '+8801000000001', email: 'mom@example.com' },
      { id: 'c2', name: 'Sara', phone: '+8801000000002', email: 'sara@example.com' },
    ];
  });

  it('every Call/WhatsApp/SMS/Email link name includes the contact name and is unique', async () => {
    render(<EmergencyNotification onClose={() => {}} />);
    for (const name of ['Mom', 'Sara']) {
      expect(await screen.findByRole('link', { name: `Call now — ${name}` })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: `WhatsApp — ${name}` })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: `SMS — ${name}` })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: `Email — ${name}` })).toBeInTheDocument();
    }
    const callNames = screen
      .getAllByRole('link', { name: /call now/i })
      .map((a) => a.getAttribute('aria-label'));
    expect(callNames).toEqual(['Call now — Mom', 'Call now — Sara']);
    expect(new Set(callNames).size).toBe(callNames.length);
    expect(screen.getByRole('link', { name: 'Email all — Mom, Sara' })).toBeInTheDocument();
  });
});
