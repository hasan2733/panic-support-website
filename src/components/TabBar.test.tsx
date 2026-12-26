import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import TabBar from './TabBar';
import type { MoreView, TabId } from '../types';

function Harness() {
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
    // Two Settings buttons exist (desktop sidebar + mobile menu); the
    // mobile one carries the hint text.
    const settings = screen.getByRole('button', { name: /Settings.*Appearance/ });
    expect(settings).toHaveAttribute('aria-current', 'page');
    expect(settings).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: /Daily check-in.*Time/ }));
    expect(more).toHaveFocus();
  });

  it('lists Medicine & routine in the sidebar and More menu, guest included', () => {
    render(<Harness />);
    // Desktop sidebar entry (exact label, no sign-in badge for guests).
    expect(
      screen.getByRole('button', { name: 'Medicine & routine' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /More/ }));
    expect(
      screen.getByRole('button', { name: /Medicine & routine.*reminders/ }),
    ).toBeInTheDocument();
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
