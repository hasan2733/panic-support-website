import { useRef, useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useModalDialog } from './useModalDialog';

function Dialog({
  onClose,
  initialFocus = false,
  empty = false,
}: {
  onClose: () => void;
  initialFocus?: boolean;
  empty?: boolean;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  useModalDialog(dialogRef, onClose, initialFocus ? firstRef : undefined);
  return (
    <div ref={dialogRef} role="dialog" aria-modal="true" tabIndex={-1}>
      <h2 tabIndex={-1}>Heading</h2>
      {!empty && (
        <>
          <button ref={firstRef} type="button">First</button>
          <button type="button" disabled>Disabled</button>
          <span hidden>
            <button type="button">Hidden</button>
          </span>
          <button type="button">Last</button>
        </>
      )}
    </div>
  );
}

function Harness(props: { onClose: () => void; initialFocus?: boolean; empty?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>Open</button>
      {open && (
        <Dialog
          {...props}
          onClose={() => {
            props.onClose();
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

function openDialog(props: { onClose?: () => void; initialFocus?: boolean; empty?: boolean } = {}) {
  const onClose = props.onClose ?? vi.fn();
  render(<Harness onClose={onClose} initialFocus={props.initialFocus} empty={props.empty} />);
  const opener = screen.getByRole('button', { name: 'Open' });
  opener.focus();
  fireEvent.click(opener);
  return { onClose, opener, dialog: screen.getByRole('dialog') };
}

function keydown(init: KeyboardEventInit) {
  fireEvent.keyDown(document.activeElement ?? document, init);
}

afterEach(() => {
  document.body.style.overflow = '';
});

describe('useModalDialog (#494)', () => {
  it('focuses the dialog on open, or the initial-focus element when given', () => {
    const { dialog } = openDialog();
    expect(document.activeElement).toBe(dialog);
  });

  it('focuses the initial-focus element when one is provided', () => {
    openDialog({ initialFocus: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }));
  });

  it('Tab from the last focusable wraps to the first, skipping disabled/hidden', () => {
    openDialog();
    screen.getByRole('button', { name: 'Last' }).focus();
    keydown({ key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }));
  });

  it('Shift+Tab from the first focusable wraps to the last', () => {
    openDialog();
    screen.getByRole('button', { name: 'First' }).focus();
    keydown({ key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Last' }));
  });

  it('Shift+Tab from a non-tabbable heading wraps to the last; Tab goes to first', () => {
    openDialog();
    screen.getByRole('heading').focus();
    keydown({ key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Last' }));
    screen.getByRole('heading').focus();
    keydown({ key: 'Tab' });
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'First' }));
  });

  it('a dialog with no focusable elements keeps focus on itself', () => {
    const { dialog } = openDialog({ empty: true });
    keydown({ key: 'Tab' });
    expect(document.activeElement).toBe(dialog);
    keydown({ key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(dialog);
  });

  it('Escape calls onClose once', () => {
    const { onClose } = openDialog();
    keydown({ key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('Escape respects defaultPrevented', () => {
    const { onClose } = openDialog();
    const prevent = (e: Event) => e.preventDefault();
    document.addEventListener('keydown', prevent, true);
    try {
      keydown({ key: 'Escape' });
    } finally {
      document.removeEventListener('keydown', prevent, true);
    }
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('locks body scroll while open and restores the previous overflow', () => {
    document.body.style.overflow = 'auto';
    openDialog();
    expect(document.body.style.overflow).toBe('hidden');
    keydown({ key: 'Escape' });
    expect(document.body.style.overflow).toBe('auto');
  });

  it('returns focus to the opener on close', () => {
    const { opener } = openDialog();
    keydown({ key: 'Escape' });
    expect(document.activeElement).toBe(opener);
  });

  it('stacked dialogs: Escape closes only the top, focus returns below, scroll stays locked (#339)', () => {
    const closeBottom = vi.fn();
    const closeTop = vi.fn();
    function Stack() {
      const [bottom, setBottom] = useState(false);
      const [top, setTop] = useState(false);
      return (
        <>
          <main id="main-content" tabIndex={-1} />
          <button type="button" onClick={() => setBottom(true)}>Open bottom</button>
          {bottom && (
            <div>
              <Dialog onClose={() => { closeBottom(); setBottom(false); }} />
              <button type="button" onClick={() => setTop(true)}>Open top</button>
            </div>
          )}
          {top && <Dialog onClose={() => { closeTop(); setTop(false); }} />}
        </>
      );
    }
    render(<Stack />);
    const opener = screen.getByRole('button', { name: 'Open bottom' });
    opener.focus();
    fireEvent.click(opener);
    const openTop = screen.getByRole('button', { name: 'Open top' });
    openTop.focus();
    fireEvent.click(openTop);
    expect(screen.getAllByRole('dialog')).toHaveLength(2);
    expect(document.body.style.overflow).toBe('hidden');
    keydown({ key: 'Escape' });
    expect(closeTop).toHaveBeenCalledTimes(1);
    expect(closeBottom).not.toHaveBeenCalled();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.activeElement).not.toBe(document.body);
    keydown({ key: 'Escape' });
    expect(closeBottom).toHaveBeenCalledTimes(1);
    expect(document.activeElement).not.toBe(document.body);
  });
});
