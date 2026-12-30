import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import EmergencyContacts from './EmergencyContacts';
import { filterHelplinesByCategory } from '../lib/emergencyContacts';
import { PREDEFINED_HELPLINES } from '../data/helplines';
import {
  addEmergencyContact,
  clearEmergencyContactsCache,
  readEmergencyContactsState,
} from '../lib/emergencyContacts';

describe('EmergencyContacts', () => {
  beforeEach(() => {
    localStorage.clear();
    clearEmergencyContactsCache(null);
  });

  it('shows predefined helplines grouped apart from my contacts, tap-to-call', () => {
    render(<EmergencyContacts />);
    expect(
      screen.getByRole('heading', { name: 'Helplines in Bangladesh' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'My contacts' }),
    ).toBeInTheDocument();

    const call999 = screen.getByRole('link', {
      name: /Call National Emergency Service 999 at 999/,
    });
    expect(call999).toHaveAttribute('href', 'tel:999');

    // Kaan Pete Roi: correct number, limited hours, no "free" claim.
    const kaan = screen.getByRole('link', {
      name: /Call Kaan Pete Roi at 09612-119911/,
    });
    expect(kaan).toHaveAttribute('href', 'tel:09612119911');
    expect(
      screen.getByText(/Daily 3pm–3am \(not 24 hours\)/),
    ).toBeInTheDocument();

    // Source name + last-verified date are rendered per listing (F09/F33).
    expect(
      screen.getAllByText(/Last verified 2026-12-2[68]/).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /Daily Star/ })).toHaveAttribute(
      'href',
      'https://www.thedailystar.net/life-living/news/suicide-prevention-helpline-kaan-pete-roi-10-years-and-counting-3612786',
    );

    expect(screen.getByText(/No personal contacts yet/)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Safety rules' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/In danger, call 999 first/)).toBeInTheDocument();
  });

  it('adds, edits and deletes an own contact through the form', () => {
    render(<EmergencyContacts />);
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Mother' },
    });
    fireEvent.change(screen.getByLabelText(/Phone number/), {
      target: { value: '01712-345678' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Add contact' }));

    expect(screen.getByText('Contact added.')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Call Mother at 01712-345678/ }),
    ).toHaveAttribute('href', 'tel:01712345678');
    expect(readEmergencyContactsState(null).contacts).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: 'Edit Mother' }));
    fireEvent.change(screen.getByLabelText('Name'), {
      target: { value: 'Amma' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(screen.getByText('Contact updated.')).toBeInTheDocument();
    expect(readEmergencyContactsState(null).contacts[0].name).toBe('Amma');

    // Delete needs the inline confirmation step.
    fireEvent.click(screen.getByRole('button', { name: 'Delete Amma' }));
    expect(readEmergencyContactsState(null).contacts).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Yes, delete' }));
    expect(screen.getByText('Contact deleted.')).toBeInTheDocument();
    expect(readEmergencyContactsState(null).contacts).toHaveLength(0);
  });

  it('shows validation errors on their field instead of saving bad input', () => {
    render(<EmergencyContacts />);
    fireEvent.click(screen.getByRole('button', { name: 'Add contact' }));
    // Error is tied to the name field and focus moves to it.
    const name = screen.getByLabelText('Name');
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAttribute('aria-required', 'true');
    expect(name).toHaveFocus();
    const nameErrorId = name.getAttribute('aria-describedby');
    expect(nameErrorId).toBeTruthy();
    expect(document.getElementById(nameErrorId!)).toHaveTextContent(
      'Enter a name first.',
    );

    fireEvent.change(name, { target: { value: 'Neighbour' } });
    const phone = screen.getByLabelText(/Phone number/);
    fireEvent.change(phone, { target: { value: 'not-a-number' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add contact' }));
    expect(phone).toHaveAttribute('aria-invalid', 'true');
    expect(phone).toHaveFocus();
    // Phone keeps its hint and gains the error in aria-describedby.
    const describedBy = (phone.getAttribute('aria-describedby') ?? '')
      .split(' ')
      .map((id) => document.getElementById(id)?.textContent ?? '')
      .join(' ');
    expect(describedBy).toMatch(/Digits, spaces and dashes/);
    expect(describedBy).toMatch(/does not look dialable/);
    expect(readEmergencyContactsState(null).contacts).toHaveLength(0);
  });

  it('hides a predefined helpline and restores it', () => {
    render(<EmergencyContacts />);
    fireEvent.click(screen.getByRole('button', { name: 'Hide from my list: Kaan Pete Roi' }));
    expect(
      screen.queryByRole('link', { name: /Call Kaan Pete Roi/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Hidden helplines')).toBeInTheDocument();
    expect(readEmergencyContactsState(null).hiddenPredefinedIds).toEqual([
      'kaan-pete-roi',
    ]);

    fireEvent.click(
      screen.getByRole('button', { name: 'Restore Kaan Pete Roi' }),
    );
    expect(
      screen.getByRole('link', { name: /Call Kaan Pete Roi/ }),
    ).toBeInTheDocument();
    expect(readEmergencyContactsState(null).hiddenPredefinedIds).toEqual([]);
  });

  it('stays in sync when the store changes elsewhere', () => {
    render(<EmergencyContacts />);
    expect(screen.getByText(/No personal contacts yet/)).toBeInTheDocument();
    // A write from another screen (same store + event) re-renders us.
    act(() => {
      addEmergencyContact({ name: 'Sister', phone: '01912345678' }, null);
    });
    expect(
      screen.getByRole('link', { name: /Call Sister at 01912345678/ }),
    ).toBeInTheDocument();
  });

  it('compact mode is tap-to-call only, with no forms or editing', () => {
    addEmergencyContact({ name: 'Mother', phone: '01712345678' }, null);
    render(<EmergencyContacts compact showSafetyRules={false} />);
    expect(
      screen.getByRole('link', { name: /Call Mother at 01712345678/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Call National Emergency Service 999/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Add contact' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Hide/ }),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Name')).not.toBeInTheDocument();
  });

  it('renders in Bangla when the language is bn', () => {
    localStorage.setItem('psw_language', 'bn');
    render(<EmergencyContacts />);
    expect(
      screen.getByRole('heading', { name: 'জরুরি যোগাযোগ' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'বাংলাদেশের হেল্পলাইন' }),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/কান পেতে রই/).length).toBeGreaterThan(0);
    expect(
      screen.getByText(/প্রতিদিন বিকেল ৩টা–রাত ৩টা \(২৪ ঘণ্টা নয়\)/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'নিরাপত্তার নিয়ম' }),
    ).toBeInTheDocument();
    // No English chrome leaking into the main headings/form.
    expect(
      screen.queryByRole('button', { name: 'Add contact' }),
    ).not.toBeInTheDocument();
  });
});

describe('helpline category filter (#471)', () => {
  beforeEach(() => {
    // The Bangla test above leaves psw_language='bn' behind; the chip
    // labels below are queried in English.
    localStorage.clear();
    clearEmergencyContactsCache(null);
  });

  it('keeps 999 first under every filter and narrows by category', () => {
    for (const filter of [
      'all',
      'emergency',
      'emotional-support',
      'mental-health',
      'health-advice',
      'women-children',
      'children',
      'hospital',
    ] as const) {
      const out = filterHelplinesByCategory(PREDEFINED_HELPLINES, filter);
      expect(out[0].id).toBe('bd-999');
      if (filter !== 'all') {
        expect(
          out.slice(1).every((h) => h.category === filter),
        ).toBe(true);
      }
    }
    const children = filterHelplinesByCategory(
      PREDEFINED_HELPLINES,
      'children',
    );
    expect(children.map((h) => h.id)).not.toContain('kaan-pete-roi');
    // A hidden 999 is not resurrected by filtering.
    const without999 = PREDEFINED_HELPLINES.filter((h) => h.id !== 'bd-999');
    expect(
      filterHelplinesByCategory(without999, 'children').map((h) => h.id),
    ).not.toContain('bd-999');
  });

  it('chips filter the full list; 999 stays, compact has no chips', () => {
    render(<EmergencyContacts />);
    fireEvent.click(screen.getByRole('button', { name: 'Children' }));
    expect(
      screen.getByRole('button', { name: 'Children' }),
    ).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('link', {
        name: /Call National Emergency Service 999 at 999/,
      }),
    ).toHaveAttribute('href', 'tel:999');
    expect(
      screen.queryByRole('link', { name: /Call Kaan Pete Roi/ }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'All' }));
    expect(
      screen.getByRole('link', { name: /Call Kaan Pete Roi/ }),
    ).toBeInTheDocument();
  });
});

describe('helpline copy button + directory footer (#423, #424)', () => {
  beforeEach(() => {
    localStorage.clear();
    clearEmergencyContactsCache(null);
  });

  it('copy button copies the helpline number and confirms; Call link unchanged', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    render(<EmergencyContacts />);
    fireEvent.click(
      screen.getByRole('button', {
        name: /Copy number 09612-119911 for Kaan Pete Roi/,
      }),
    );
    expect(writeText).toHaveBeenCalledWith('09612-119911');
    expect(await screen.findByText('Copied')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Call Kaan Pete Roi at 09612-119911/ }),
    ).toHaveAttribute('href', 'tel:09612119911');
  });

  it('copy failure is honest, never fakes success', async () => {
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn().mockRejectedValue(new Error('denied')) },
      configurable: true,
    });
    render(<EmergencyContacts />);
    fireEvent.click(
      screen.getByRole('button', { name: /Copy number 999 for/ }),
    );
    expect(
      await screen.findByText(/Copy did not work/),
    ).toBeInTheDocument();
  });

  it('open/closed badge (#475): text badge, unknown hours none, closed still callable, 999 never closed', () => {
    // 04:00 Asia/Dhaka = 22:00Z previous day: Kaan closed, 999 open.
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-30T22:00:00Z'));
    try {
      const { container } = render(<EmergencyContacts />);
      expect(
        screen.getByText(/Closed now — opens 15:00/),
      ).toBeInTheDocument();
      // Closed line stays callable.
      expect(
        screen.getByRole('link', { name: /Call Kaan Pete Roi/ }),
      ).toHaveAttribute('href', 'tel:09612119911');
      // 24h lines show Open now (999, Moner Bondhu, 109, 1098).
      expect(screen.getAllByText(/Open now/)).toHaveLength(4);
      // Unknown-hours lines (16263, NIMH) get no badge: 5 badges total.
      expect(container.querySelectorAll('[data-helpline-status]')).toHaveLength(5);
      expect(
        container.querySelectorAll('[data-helpline-status="closed"]'),
      ).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('directory footer shows the newest last-verified date', () => {
    render(<EmergencyContacts />);
    const newest = [...PREDEFINED_HELPLINES.map((h) => h.verifiedOn)].sort()[PREDEFINED_HELPLINES.length - 1];
    expect(
      screen.getByText(new RegExp(`Helpline directory last verified ${newest}`)),
    ).toBeInTheDocument();
  });
});
