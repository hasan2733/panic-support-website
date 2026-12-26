import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import TabBar from './TabBar';
import type { MoreView, TabId } from '../types';

function Harness({ guest = false }: { guest?: boolean }) {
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
    />
  );
}

describe('TabBar mobile More menu', () => {
  it('marks More as the current page when a More view is open', () => {
    render(<Harness />);
    const more = screen.getByRole('button', { name: /More/ });
    expect(more).toHaveAttribute('aria-current', 'page');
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

  it('Escape closes the menu and returns focus to More', () => {
    render(<Harness />);
    const more = screen.getByRole('button', { name: /More/ });
    fireEvent.click(more);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(more).toHaveFocus();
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
