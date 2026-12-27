import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EmergencyQuickActions } from './EmergencyQuickActions';
import type { TrustedContact } from '../types';

const primary: TrustedContact = {
  id: 'c1',
  name: 'Amma',
  phone: '+880 1712-345678',
  email: 'amma@example.com',
};

describe('EmergencyQuickActions', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('shows one-tap call/message to the primary trusted contact plus 999', () => {
    render(
      <EmergencyQuickActions
        onMoreOptions={() => {}}
        contactsOverride={[primary]}
        sendEmail={vi.fn(async () => [])}
      />,
    );
    expect(screen.getByRole('link', { name: /Call Amma/ })).toHaveAttribute(
      'href',
      'tel:+8801712345678',
    );
    const message = screen.getByRole('link', { name: /Message Amma/ });
    expect(message.getAttribute('href')).toMatch(
      /^sms:\+8801712345678\?body=/,
    );
    expect(
      screen.getByRole('link', { name: /National Emergency Service 999/ }),
    ).toHaveAttribute('href', 'tel:999');
    // Compact row: no card heading / explanatory paragraph in the sidebar;
    // the honest dialer note is a tooltip + aria-label instead.
    expect(screen.queryByText('Emergency')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Opens your dialer\/message app/),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Call Amma/ })).toHaveAttribute(
      'title',
      expect.stringContaining('Opens your dialer'),
    );
    expect(
      screen.getByRole('button', { name: 'More options' }),
    ).toBeInTheDocument();
  });

  it('attempts auto-email on Message and reports only confirmed sends, with cooldown', async () => {
    const sendEmail = vi.fn(async () => [
      {
        contactId: 'c1',
        name: 'Amma',
        email: 'amma@example.com',
        result: { status: 'sent' as const, provider: 'emailjs' as const },
      },
    ]);
    render(
      <EmergencyQuickActions
        onMoreOptions={() => {}}
        contactsOverride={[primary]}
        sendEmail={sendEmail}
      />,
    );
    const message = screen.getByRole('link', { name: /Message Amma/ });
    fireEvent.click(message);
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Email sent to 1 trusted person.',
      ),
    );
    fireEvent.click(message);
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        /already sent recently/,
      ),
    );
    expect(sendEmail).toHaveBeenCalledTimes(1);
    // Cooldown storage must not contain the recipient address.
    expect(localStorage.getItem('psw_emergency_email_cooldown')).not.toContain(
      'amma@example.com',
    );
  });

  it('never claims an unconfirmed email was sent', async () => {
    const sendEmail = vi.fn(async () => [
      {
        contactId: 'c1',
        name: 'Amma',
        email: 'amma@example.com',
        result: {
          status: 'activation-needed' as const,
          provider: 'formsubmit' as const,
        },
      },
    ]);
    render(
      <EmergencyQuickActions
        onMoreOptions={() => {}}
        contactsOverride={[primary]}
        sendEmail={sendEmail}
      />,
    );
    fireEvent.click(screen.getByRole('link', { name: /Message Amma/ }));
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        /not counted as sent/,
      ),
    );
  });

  it('offers add-contact plus 999 when no trusted contact has a phone (guest-safe)', () => {
    const onAddContact = vi.fn();
    render(
      <EmergencyQuickActions
        onMoreOptions={() => {}}
        onAddContact={onAddContact}
        contactsOverride={[]}
        sendEmail={vi.fn(async () => [])}
      />,
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Add emergency contact' }),
    );
    expect(onAddContact).toHaveBeenCalledTimes(1);
    expect(
      screen.getByRole('link', { name: /National Emergency Service 999/ }),
    ).toHaveAttribute('href', 'tel:999');
  });
});
