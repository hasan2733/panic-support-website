import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import TabBar from './TabBar';
import type { MoreView, TabId } from '../types';

function Harness({
  guest = false,
  compact = false,
  onCommunity,
}: {
  guest?: boolean;
  compact?: boolean;
  onCommunity?: () => void;
}) {
  const [tab, setTab] = useState<TabId>('more');
  const [moreView, setMoreView] = useState<MoreView>('settings');
  const [moreOpen, setMoreOpen] = useState(false);
  return (
    <TabBar
      tab={tab}
      moreView={moreView}
      onTab={setTab}
      moreOpen={moreOpen}
      onMoreOpen={setMoreOpen}
      onMoreSelect={(v) => {
        setMoreView(v);
        setMoreOpen(false);
      }}
      navExpanded
      onNavToggle={() => {}}
      guest={guest}
      compact={compact}
      onCommunity={onCommunity}
    />
  );
}

describe('TabBar mobile More menu', () => {
  it('marks More as the current page when a More view is open', () => {
    render(<Harness />);
    const more = screen.getByRole('button', { name: /More/ });
    expect(more).toHaveAttribute('aria-current', 'page');
  });

  it('does not mark the underlying tab current while the More sheet is open', () => {
    render(
      <TabBar
        tab="learn"
        moreView={null}
        onTab={() => {}}
        moreOpen
        onMoreOpen={() => {}}
        onMoreSelect={() => {}}
        navExpanded
        onNavToggle={() => {}}
      />,
    );
    const learn = screen
      .getAllByRole('button', { name: /Learn/ })
      .find((b) => b.closest('nav')?.getAttribute('aria-label') === 'Mobile navigation');
    expect(learn).toBeDefined();
    expect(learn).not.toHaveAttribute('aria-current');
    const more = screen.getByRole('button', { name: /More/ });
    expect(more).toHaveAttribute('aria-expanded', 'true');
  });

  it('focuses the current item on open and returns focus to More on select', () => {
    render(<Harness />);
    const more = screen.getByRole('button', { name: /More/ });
    fireEvent.click(more);
    // Two Settings buttons exist; the mobile More sheet renders first in the DOM.
    const settings = screen.getAllByRole('button', { name: 'Settings' })[0];
    expect(settings).toHaveAttribute('aria-current', 'page');
    expect(settings).toHaveFocus();
    fireEvent.click(screen.getAllByRole('button', { name: 'Daily check-in' })[0]);
    expect(more).toHaveFocus();
  });

  it('lists Medicine & routine in the sidebar and More menu, guest included', () => {
    render(<Harness />);
    // Desktop sidebar entry (exact label, no sign-in badge for guests).
    expect(
      screen.getByRole('button', { name: 'Medicine & routine' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /More/ }));
    // Label-only More entry (#355): no hint text in the accessible name.
    expect(
      screen.getAllByRole('button', { name: 'Medicine & routine' }).length,
    ).toBeGreaterThanOrEqual(2);
  });

  it('keeps Tab focus inside the open More sheet', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /More/ }));
    const items = screen.getAllByRole('button', { name: 'Daily check-in' });
    const sheetFirst = items[0];
    const sheetLast = screen.getAllByRole('button', { name: 'Settings' })[0];
    sheetLast.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(sheetFirst).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Tab', shiftKey: true });
    expect(sheetLast).toHaveFocus();
  });

  it('Escape closes the menu and returns focus to More', () => {
    render(<Harness />);
    const more = screen.getByRole('button', { name: /More/ });
    fireEvent.click(more);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(more).toHaveFocus();
  });
});

describe('TabBar community navigation', () => {
  it('shows Community in sidebar and More menu and opens it', () => {
    const onCommunity = vi.fn();
    render(<Harness onCommunity={onCommunity} guest />);
    // Desktop sidebar entry visible without opening anything.
    expect(screen.getByRole('button', { name: 'Community' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /More/ }));
    const entries = screen.getAllByRole('button', { name: 'Community' });
    expect(entries.length).toBeGreaterThanOrEqual(2);
    fireEvent.click(entries[0]);
    expect(onCommunity).toHaveBeenCalledTimes(1);
  });
});

describe('TabBar guest mode', () => {
  it('shows no visible Sign in pill, but keeps accessible names', () => {
    render(<Harness guest />);
    // No nav row carries a visible "Sign in" badge.
    expect(screen.queryByText('Sign in')).not.toBeInTheDocument();
    // Account-only entries still announce that they need sign-in.
    expect(
      screen.getAllByRole('button', { name: 'Notes — sign in to use' }).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByRole('button', { name: 'Episode tracker — sign in to use' }).length,
    ).toBeGreaterThan(0);
  });
});

describe('TabBar emergency label', () => {
  it('keeps the emergency number in Latin digits', () => {
    render(
      <TabBar
        tab="more"
        moreView={null}
        onTab={() => {}}
        moreOpen={false}
        onMoreOpen={() => {}}
        onMoreSelect={() => {}}
        navExpanded={false}
        onNavToggle={() => {}}
        onEmergency={() => {}}
      />,
    );
    const button = screen.getByRole('button', { name: /Emergency/ });
    expect(button.getAttribute('aria-label')).toContain('999');
    expect(button.getAttribute('aria-label')).not.toContain('৯৯৯');
  });
});

describe('TabBar overlap layout (#139)', () => {
  it('keeps the mobile bar fixed, desktop-hidden, and safe-area padded', () => {
    render(<Harness />);
    const nav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    expect(nav.className).toContain('fixed');
    expect(nav.className).toContain('inset-x-2');
    expect(nav.className).toContain('lg:hidden');
    expect(nav.className).toContain('bottom-3');
    expect(nav.style.paddingBottom).toBe('env(safe-area-inset-bottom)');
  });

  it('compacts on chat and hides when the keyboard shrinks the viewport', () => {
    render(<Harness compact />);
    const nav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    expect(nav.className).toContain('bottom-2');
    expect(nav.className).toContain('[@media(max-height:600px)]:hidden');
    expect(nav.style.paddingBottom).toBe('env(safe-area-inset-bottom)');
  });

  it('offsets the More sheet above the bar plus the safe-area inset', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /More/ }));
    const sheet = screen.getByRole('navigation', { name: 'More navigation' });
    expect(sheet.className).toContain(
      'bottom-[calc(5.5rem+env(safe-area-inset-bottom))]',
    );
  });

  it('offsets the compact More sheet by the slimmer chat bar height', () => {
    render(<Harness compact />);
    fireEvent.click(screen.getByRole('button', { name: /More/ }));
    const sheet = screen.getByRole('navigation', { name: 'More navigation' });
    expect(sheet.className).toContain(
      'bottom-[calc(4.1rem+env(safe-area-inset-bottom))]',
    );
  });
});

describe('TabBar icon token and label size (PR 9)', () => {
  it('uses the AA text-glow-300 token for More-sheet icons and >=12px mobile tab labels', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: /More/ }));
    const moreNav = screen.getByRole('navigation', { name: 'More navigation' });
    expect(moreNav.querySelector('.text-glow-700')).toBeNull();
    expect(moreNav.querySelectorAll('.text-glow-300').length).toBeGreaterThanOrEqual(7);

    const mobileNav = screen.getByRole('navigation', { name: 'Mobile navigation' });
    for (const btn of Array.from(mobileNav.querySelectorAll('button'))) {
      expect(btn.className).toContain('text-xs');
      expect(btn.className).toContain('min-h-11');
      expect(btn.className).not.toContain('text-[11px]');
    }
  });
});

describe('TabBar logo image dimensions (#286)', () => {
  it('renders the sidebar logo at 36px with explicit width/height', () => {
    const { container } = render(<Harness />);
    const logo = container.querySelector('img[src="/icon-192.png"]');
    expect(logo).not.toBeNull();
    expect(logo).toHaveAttribute('width', '36');
    expect(logo).toHaveAttribute('height', '36');
    expect(logo).toHaveAttribute('alt', '');
    expect(logo).toHaveAttribute('aria-hidden', 'true');
    expect(logo?.className).toContain('h-9');
    expect(logo?.className).toContain('w-9');
  });
});
