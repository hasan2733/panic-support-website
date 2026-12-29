import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Chip, EmptyState, GhostButton, LogoMark, NewTabHint, PrimaryButton, Switch, confirmDialog, fmtDateTime } from './ui';
import {
  IconBook,
  IconCalendarCheck,
  IconChart,
  IconChat,
  IconGear,
  IconHands,
  IconHome,
  IconHospitalPin,
  IconJournal,
  IconLeaf,
  IconSliders,
} from './icons';

describe('Switch', () => {
  it('renders an off switch with a 44px hit area around a 48x28 pill', () => {
    render(<Switch checked={false} onChange={() => {}} label="Reminder" />);
    const sw = screen.getByRole('switch', { name: 'Reminder' });
    expect(sw).toHaveAttribute('type', 'button');
    expect(sw).toHaveAttribute('aria-checked', 'false');
    // Outer button is the hit area only — the global button min-height rule
    // must never be what sizes the visible pill.
    expect(sw.className).toContain('h-11');
    const track = sw.firstElementChild;
    expect(track?.className).toContain('h-7');
    expect(track?.className).toContain('w-12');
    const knob = track?.firstElementChild;
    expect(knob?.className).toContain('translate-x-0');
    expect(knob?.className).not.toContain('translate-x-5');
  });

  it('renders the on state with aria-checked and the knob moved right', () => {
    render(<Switch checked onChange={() => {}} label="Sync" />);
    const sw = screen.getByRole('switch', { name: 'Sync' });
    expect(sw).toHaveAttribute('aria-checked', 'true');
    expect(sw).toHaveAttribute('data-state', 'on');
    const knob = sw.firstElementChild?.firstElementChild;
    expect(knob?.className).toContain('translate-x-5');
  });

  it('toggles via click and via keyboard activation of the native button', () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} label="Reminder" />);
    const sw = screen.getByRole('switch', { name: 'Reminder' });
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);
    // Keyboard: a real <button type="button"> is in the tab order and
    // Space/Enter fire click natively in browsers (jsdom does not model
    // that activation behaviour, so assert focusability + native element).
    expect(sw.tagName).toBe('BUTTON');
    expect(sw).not.toHaveAttribute('tabindex', '-1');
    sw.focus();
    expect(sw).toHaveFocus();
  });

  it('associates with visible label text via labelledBy', () => {
    render(
      <>
        <span id="comfort-label">Show Islamic comfort content</span>
        <Switch checked={false} onChange={() => {}} labelledBy="comfort-label" />
      </>,
    );
    expect(
      screen.getByRole('switch', { name: 'Show Islamic comfort content' }),
    ).toBeInTheDocument();
  });

  it('does not toggle when disabled', () => {
    const onChange = vi.fn();
    render(<Switch checked disabled onChange={onChange} label="Sync" />);
    const sw = screen.getByRole('switch', { name: 'Sync' });
    expect(sw).toBeDisabled();
    fireEvent.click(sw);
    expect(onChange).not.toHaveBeenCalled();
  });
});

describe('navigation icons', () => {
  const navIcons = [
    ['home', IconHome],
    ['notes', IconJournal],
    ['practice', IconLeaf],
    ['learn', IconBook],
    ['chat', IconChat],
    ['checkin', IconCalendarCheck],
    ['episodes', IconChart],
    ['faith', IconHands],
    ['hospitals', IconHospitalPin],
    ['settings', IconSliders],
  ] as const;

  it('gives every destination a distinct glyph', () => {
    const { container } = render(
      <>
        {navIcons.map(([name, Icon]) => (
          <span key={name} data-icon={name}>
            <Icon />
          </span>
        ))}
      </>,
    );
    const markup = navIcons.map(
      ([name]) => container.querySelector(`[data-icon="${name}"]`)?.innerHTML,
    );
    expect(new Set(markup).size).toBe(navIcons.length);
    // The two historical collisions, called out explicitly:
    const byName = Object.fromEntries(navIcons.map(([name], i) => [name, markup[i]]));
    expect(byName.checkin).not.toBe(byName.practice);
    expect(byName.learn).not.toBe(byName.notes);
  });

  it('keeps the deprecated IconGear alias on the sliders glyph', () => {
    const { container } = render(
      <>
        <span data-icon="gear">
          <IconGear />
        </span>
        <span data-icon="sliders">
          <IconSliders />
        </span>
      </>,
    );
    expect(container.querySelector('[data-icon="gear"]')?.innerHTML).toBe(
      container.querySelector('[data-icon="sliders"]')?.innerHTML,
    );
  });
});

describe('confirmDialog', () => {
  it('locks body scroll while open, traps Tab, closes on Escape, and restores scroll and focus', async () => {
    document.body.style.overflow = 'auto';
    const trigger = document.createElement('button');
    trigger.textContent = 'Trigger';
    document.body.append(trigger);
    trigger.focus();

    const resultPromise = confirmDialog('Delete this item?');
    expect(document.body.style.overflow).toBe('hidden');
    const cancel = screen.getByRole('button', { name: 'Cancel' });
    const confirm = screen.getByRole('button', { name: 'Delete' });
    expect(cancel).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Tab' });
    expect(confirm).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(cancel).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    await expect(resultPromise).resolves.toBe(false);
    expect(document.body.style.overflow).toBe('auto');
    expect(trigger).toHaveFocus();
    trigger.remove();
  });

  it('resolves true on Confirm and restores body scroll', async () => {
    document.body.style.overflow = '';
    const resultPromise = confirmDialog('Remove item?', 'Remove');
    expect(document.body.style.overflow).toBe('hidden');
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await expect(resultPromise).resolves.toBe(true);
    expect(document.body.style.overflow).toBe('');
  });
});

describe('LogoMark image dimensions (#286)', () => {
  it.each([
    ['sm', '36', 'h-9', 'w-9'],
    ['md', '48', 'h-12', 'w-12'],
    ['lg', '64', 'h-16', 'w-16'],
    ['xl', '80', 'h-20', 'w-20'],
  ] as const)('renders %s at %spx with explicit width/height', (size, px, h, w) => {
    const { container } = render(<LogoMark size={size} />);
    const img = container.querySelector('img');
    expect(img).not.toBeNull();
    expect(img).toHaveAttribute('width', px);
    expect(img).toHaveAttribute('height', px);
    expect(img).toHaveAttribute('src', '/icon-192.png');
    expect(img).toHaveAttribute('alt', '');
    expect(img).toHaveAttribute('aria-hidden', 'true');
    expect(img?.className).toContain(h);
    expect(img?.className).toContain(w);
    expect(img?.className).toContain('shrink-0');
    expect(img?.className).toContain('object-contain');
  });

  it('defaults to the md 48px size', () => {
    const { container } = render(<LogoMark />);
    const img = container.querySelector('img');
    expect(img).toHaveAttribute('width', '48');
    expect(img).toHaveAttribute('height', '48');
    expect(img?.className).toContain('h-12');
    expect(img?.className).toContain('w-12');
  });
});

describe('EmptyState live region (#153)', () => {
  it('is not a live region, so heading/body/CTA are not announced whole', () => {
    render(<EmptyState icon={<span />} title="Nothing here" body="Try again later" />);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('Nothing here')).toBeInTheDocument();
  });
});

describe('press feedback (#194)', () => {
  it('primary, ghost and chip carry the shared press class', () => {
    render(
      <>
        <PrimaryButton>Save</PrimaryButton>
        <GhostButton onClick={() => {}}>Later</GhostButton>
        <Chip active={false} onClick={() => {}}>
          Calm
        </Chip>
      </>,
    );
    for (const name of ['Save', 'Later', 'Calm']) {
      expect(screen.getByRole('button', { name }).className).toContain(
        'press-feedback',
      );
    }
    // 44px+ targets unchanged.
    expect(screen.getByRole('button', { name: 'Save' }).className).toContain(
      'min-h-12',
    );
    expect(screen.getByRole('button', { name: 'Later' }).className).toContain(
      'min-h-11',
    );
  });

  it('spawns a tap-point ripple on primary press and cleans it up', () => {
    const { container } = render(<PrimaryButton>Save</PrimaryButton>);
    const button = screen.getByRole('button', { name: 'Save' });
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 200,
      height: 50,
      right: 200,
      bottom: 50,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect);
    vi.useFakeTimers();
    fireEvent.pointerDown(button, { button: 0, clientX: 50, clientY: 25 });
    const ripple = container.querySelector('[data-press-ripple]');
    expect(ripple).not.toBeNull();
    expect(ripple).toHaveAttribute('aria-hidden', 'true');
    expect((ripple as HTMLElement).style.left).toBe('25%');
    expect((ripple as HTMLElement).style.top).toBe('50%');
    act(() => vi.advanceTimersByTime(900));
    vi.useRealTimers();
    expect(container.querySelector('[data-press-ripple]')).toBeNull();
  });

  it('spawns no ripple when disabled or under reduced motion', () => {
    const disabled = render(<PrimaryButton disabled>Save</PrimaryButton>);
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Save' }), {
      button: 0,
      clientX: 10,
      clientY: 10,
    });
    expect(disabled.container.querySelector('[data-press-ripple]')).toBeNull();
    disabled.unmount();

    const original = window.matchMedia;
    window.matchMedia = vi.fn().mockReturnValue({
      matches: true,
      media: '(prefers-reduced-motion: reduce)',
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }) as typeof window.matchMedia;
    try {
      const reduced = render(<PrimaryButton>Go</PrimaryButton>);
      fireEvent.pointerDown(screen.getByRole('button', { name: 'Go' }), {
        button: 0,
        clientX: 10,
        clientY: 10,
      });
      expect(reduced.container.querySelector('[data-press-ripple]')).toBeNull();
    } finally {
      window.matchMedia = original;
    }
  });
});

describe('NewTabHint (#485)', () => {
  it('announces new tab in English by default', () => {
    localStorage.removeItem('psw_language');
    render(
      <a href="https://example.com" target="_blank" rel="noopener noreferrer">
        Example <NewTabHint />
      </a>,
    );
    expect(
      screen.getByRole('link', { name: 'Example (opens in a new tab)' }),
    ).toBeInTheDocument();
  });

  it('announces new tab in Bangla when Bangla is selected', () => {
    localStorage.setItem('psw_language', 'bn');
    try {
      render(
        <a href="https://example.com" target="_blank" rel="noopener noreferrer">
          উদাহরণ <NewTabHint />
        </a>,
      );
      expect(
        screen.getByRole('link', { name: 'উদাহরণ (নতুন ট্যাবে খুলবে)' }),
      ).toBeInTheDocument();
    } finally {
      localStorage.removeItem('psw_language');
    }
  });
});

describe('fmtDateTime share-packet expiry formatting (#412)', () => {
  const ts = new Date(2026, 11, 29, 15, 5).getTime();
  it('EN: short month, day and 12-hour time', () => {
    localStorage.setItem('psw_language', 'en');
    const out = fmtDateTime(ts);
    expect(out).toContain('Dec');
    expect(out).toContain('29');
    expect(out).toMatch(/3:05/);
  });
  it('BN: Bangla locale digits/month, same instant', () => {
    localStorage.setItem('psw_language', 'bn');
    const out = fmtDateTime(ts);
    // bn-BD renders Bengali digits; never the English month name.
    expect(out).toMatch(/[০-৯]/);
    expect(out).not.toContain('Dec');
    localStorage.setItem('psw_language', 'en');
  });
});
