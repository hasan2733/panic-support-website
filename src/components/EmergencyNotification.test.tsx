import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EmergencyNotification } from './EmergencyNotification';

const mocks = vi.hoisted(() => ({
  contacts: [] as Array<Record<string, string>>,
  autoResult: { status: 'sent', provider: 'formsubmit' } as Record<
    string,
    string
  >,
  sendAutoEmail: vi.fn(),
}));
vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../lib/trustedContacts', () => ({
  loadTrustedContacts: async () => mocks.contacts,
  saveTrustedContacts: vi.fn(),
  buildSupportMessage: () => 'msg',
  cleanTelNumber: (phone?: string) => phone ?? '',
  isValidEmail: (email?: string) =>
    Boolean(email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())),
}));
vi.mock('../lib/reachOut', () => ({
  isEmailJsConfigured: () => false,
  isWorkerEmailConfigured: () => false,
  sendAutoEmail: (...args: unknown[]) => mocks.sendAutoEmail(...args),
  sendAutoEmailToContacts: vi.fn(async () => []),
  buildMailtoLink: (email: string, subject: string, message: string) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
      ? `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`
      : '',
  buildMailtoAllLink: (emails: string[]) =>
    emails.length ? `mailto:${emails.join(',')}` : '',
  buildSmsLink: (phone?: string, message?: string) =>
    phone ? `sms:${phone}?body=${encodeURIComponent(message ?? '')}` : '',
  buildWhatsAppLink: (phone?: string, message?: string) =>
    phone
      ? `https://wa.me/${phone.replace(/\D/g, '')}?text=${encodeURIComponent(message ?? '')}`
      : '',
}));

function Harness() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Reach out
      </button>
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
    const heading = screen.getByRole('heading', {
      name: 'Reach a relative or friend',
    });
    expect(heading).toHaveFocus();
    fireEvent.keyDown(heading, { key: 'Tab', shiftKey: true });
    // Footer order is Share / Copy / Close, so Close is last.
    expect(screen.getByRole('button', { name: 'Close' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Tab' });
    expect(
      screen.getByRole('button', { name: 'Close support outreach' }),
    ).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reach out' })).toHaveFocus();
  });
});

describe('EmergencyNotification crisis numbers', () => {
  beforeEach(() => {
    mocks.contacts = [];
  });
  it('shows one-tap 999 and Kaan Pete Roi with hours even with no contacts', () => {
    render(<EmergencyNotification onClose={() => {}} />);
    expect(
      screen.getByRole('link', { name: /Call 999 first/ }),
    ).toHaveAttribute('href', 'tel:999');
    expect(
      screen.getByRole('link', {
        name: /Kaan Pete Roi 09612-119911 \(daily 3pm–3am, not 24\/7; normal call charge may apply\)/,
      }),
    ).toHaveAttribute('href', 'tel:09612119911');
  });
});

describe('EmergencyNotification contact link names (accessibility P0-4)', () => {
  beforeEach(() => {
    mocks.contacts = [
      {
        id: 'c1',
        name: 'Mom',
        phone: '+8801000000001',
        email: 'mom@example.com',
      },
      {
        id: 'c2',
        name: 'Sara',
        phone: '+8801000000002',
        email: 'sara@example.com',
      },
    ];
  });

  it('every Call/WhatsApp/SMS/Email link name includes the contact name and is unique', async () => {
    render(<EmergencyNotification onClose={() => {}} />);
    for (const name of ['Mom', 'Sara']) {
      expect(
        await screen.findByRole('link', { name: `Call now — ${name}` }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: `WhatsApp — ${name} (opens in a new tab)` }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: `SMS — ${name}` }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('link', { name: `Email — ${name}` }),
      ).toBeInTheDocument();
    }
    const callNames = screen
      .getAllByRole('link', { name: /call now/i })
      .map((a) => a.getAttribute('aria-label'));
    expect(callNames).toEqual(['Call now — Mom', 'Call now — Sara']);
    expect(new Set(callNames).size).toBe(callNames.length);
    expect(
      screen.getByRole('link', { name: 'Email all — Mom, Sara' }),
    ).toBeInTheDocument();
  });
});

describe('EmergencyNotification auto email honesty', () => {
  beforeEach(() => {
    mocks.contacts = [
      {
        id: 'c1',
        name: 'Mom',
        phone: '+8801000000001',
        email: 'mom@example.com',
      },
      { id: 'c3', name: 'Bad', email: 'not-an-email' },
    ];
    mocks.sendAutoEmail.mockReset();
  });

  it('shows confirmed sent only when the provider confirms', async () => {
    mocks.sendAutoEmail.mockResolvedValue({
      status: 'sent',
      provider: 'formsubmit',
    });
    render(<EmergencyNotification onClose={() => {}} />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Auto email — Mom' }),
    );
    expect(
      await screen.findByText(/Auto email confirmed sent to Mom/),
    ).toBeInTheDocument();
    expect(mocks.sendAutoEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        contactId: 'c1',
        toEmail: 'mom@example.com',
        message: 'msg',
      }),
      undefined,
    );
  });

  it('activation-needed says not delivered, never sent', async () => {
    mocks.sendAutoEmail.mockResolvedValue({
      status: 'activation-needed',
      provider: 'formsubmit',
    });
    render(<EmergencyNotification onClose={() => {}} />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Auto email — Mom' }),
    );
    expect(
      await screen.findByText(/Not delivered yet: Mom must open/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Auto email confirmed sent to Mom/),
    ).not.toBeInTheDocument();
  });

  it('failure says not counted as sent and points at fallbacks', async () => {
    mocks.sendAutoEmail.mockResolvedValue({
      status: 'failed',
      reason: 'network',
    });
    render(<EmergencyNotification onClose={() => {}} />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Auto email — Mom' }),
    );
    expect(
      await screen.findByText(
        /could not be confirmed, so it is not counted as sent/,
      ),
    ).toBeInTheDocument();
  });

  it('invalid email contact gets a warning and no auto-email button', async () => {
    render(<EmergencyNotification onClose={() => {}} />);
    expect(
      await screen.findByText(/This email looks invalid/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Auto email — Bad' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        /first time for each person, FormSubmit emails them an activation link/,
      ),
    ).toBeInTheDocument();
  });
});

describe('EmergencyNotification auto email retry + all', () => {
  beforeEach(() => {
    mocks.contacts = [
      {
        id: 'c1',
        name: 'Mom',
        phone: '+8801000000001',
        email: 'mom@example.com',
      },
      { id: 'c2', name: 'Sara', email: 'sara@example.com' },
    ];
    mocks.sendAutoEmail.mockReset();
  });

  it('failed send offers a per-person retry that can then confirm', async () => {
    mocks.sendAutoEmail
      .mockResolvedValueOnce({ status: 'failed', reason: 'network' })
      .mockResolvedValueOnce({ status: 'sent', provider: 'formsubmit' });
    render(<EmergencyNotification onClose={() => {}} />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Auto email — Mom' }),
    );
    fireEvent.click(
      await screen.findByRole('button', { name: 'Try auto email again — Mom' }),
    );
    expect(
      await screen.findByText(/Auto email confirmed sent to Mom/),
    ).toBeInTheDocument();
    expect(mocks.sendAutoEmail).toHaveBeenCalledTimes(2);
  });

  it('auto email all reports each recipient and a summary, retrying only failures', async () => {
    mocks.sendAutoEmail
      .mockResolvedValueOnce({ status: 'sent', provider: 'formsubmit' })
      .mockResolvedValueOnce({ status: 'failed', reason: 'rejected' })
      .mockResolvedValueOnce({ status: 'sent', provider: 'formsubmit' });
    render(<EmergencyNotification onClose={() => {}} />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Auto email all — Mom, Sara' }),
    );
    expect(
      await screen.findByText(
        /1 confirmed sent · 0 waiting for activation · 1 not confirmed/,
      ),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'Retry failed auto emails — Sara' }),
    );
    expect(
      await screen.findByText(
        /2 confirmed sent · 0 waiting for activation · 0 not confirmed/,
      ),
    ).toBeInTheDocument();
    // Mom was not emailed again on the retry.
    const recipients = mocks.sendAutoEmail.mock.calls.map(
      (call: unknown[]) => (call[0] as { toEmail: string }).toEmail,
    );
    expect(recipients).toEqual([
      'mom@example.com',
      'sara@example.com',
      'sara@example.com',
    ]);
  });

  it('message step comes before people, with preview and GPS opt-in wording', async () => {
    render(<EmergencyNotification onClose={() => {}} />);
    const messageHeading = await screen.findByText('1 · Your message');
    const peopleHeading = screen.getByText('2 · Who to reach');
    expect(
      messageHeading.compareDocumentPosition(peopleHeading) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByText('Preview the exact message')).toBeInTheDocument();
    expect(screen.getByText(/Off unless you tick it/)).toBeInTheDocument();
    expect(screen.getByText('How Auto email works')).toBeInTheDocument();
  });
});

describe('EmergencyNotification clipboard auto-clear (#511)', () => {
  beforeEach(() => {
    mocks.contacts = [];
    localStorage.clear();
  });

  it('copying the message tells the user the clipboard clears in 60 seconds', async () => {
    let clipboardValue = '';
    const writeText = vi.fn(async (text: string) => {
      clipboardValue = text;
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText, readText: vi.fn(async () => clipboardValue) },
    });
    render(<EmergencyNotification onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy message' }));
    expect(
      await screen.findByText(
        /Message copied — paste it into any app\. For your safety, the clipboard clears in 60 seconds if it still holds this message\./,
      ),
    ).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(clipboardValue.length).toBeGreaterThan(0);
  });

  it('copy notice renders in Bangla', async () => {
    localStorage.setItem('psw_language', 'bn');
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn(async () => {}),
        readText: vi.fn(async () => ''),
      },
    });
    render(<EmergencyNotification onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'বার্তা কপি করুন' }));
    expect(
      await screen.findByText(/ক্লিপবোর্ডে এই বার্তাটিই থাকলে ৬০ সেকেন্ডে তা মুছে যাবে/),
    ).toBeInTheDocument();
  });

  it('denied clipboard keeps the manual-copy fallback', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: vi.fn(async () => {
          throw new Error('denied');
        }),
      },
    });
    render(<EmergencyNotification onClose={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Copy message' }));
    expect(
      await screen.findByText(
        /Could not copy automatically\. You can select and copy the text\./,
      ),
    ).toBeInTheDocument();
  });
});
