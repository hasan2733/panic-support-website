import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import KeyboardShortcutHelp from './KeyboardShortcutHelp';

describe('KeyboardShortcutHelp (#220)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('opens with ? outside text fields, labels the dialog, and Esc returns focus', () => {
    render(
      <>
        <button type="button">Start here</button>
        <KeyboardShortcutHelp />
      </>,
    );
    const opener = screen.getByRole('button', { name: 'Start here' });
    opener.focus();

    fireEvent.keyDown(opener, { key: '?' });

    const dialog = screen.getByRole('dialog', {
      name: 'Keyboard shortcuts',
    });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByText('Play a Sound Garden stone')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Close' }),
    ).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('close button closes and returns focus', () => {
    render(
      <>
        <button type="button">Opener</button>
        <KeyboardShortcutHelp />
      </>,
    );
    const opener = screen.getByRole('button', { name: 'Opener' });
    opener.focus();
    fireEvent.keyDown(opener, { key: '?' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('does not fire while typing in input, textarea, select, or editable text', () => {
    render(
      <>
        <input aria-label="Name" />
        <textarea aria-label="Journal" />
        <select aria-label="Choice">
          <option>One</option>
        </select>
        <div contentEditable suppressContentEditableWarning aria-label="Note">
          Note
        </div>
        <KeyboardShortcutHelp />
      </>,
    );

    for (const field of [
      screen.getByLabelText('Name'),
      screen.getByLabelText('Journal'),
      screen.getByLabelText('Choice'),
      screen.getByLabelText('Note'),
    ]) {
      fireEvent.keyDown(field, { key: '?' });
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    }
  });

  it('does not fire with command modifiers or over another dialog', () => {
    render(
      <>
        <button type="button">Opener</button>
        <KeyboardShortcutHelp />
      </>,
    );
    const opener = screen.getByRole('button', { name: 'Opener' });
    fireEvent.keyDown(opener, { key: '?', ctrlKey: true });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const existing = document.createElement('div');
    existing.setAttribute('role', 'dialog');
    document.body.append(existing);
    fireEvent.keyDown(opener, { key: '?' });
    expect(
      screen.queryByRole('dialog', { name: 'Keyboard shortcuts' }),
    ).not.toBeInTheDocument();
    existing.remove();
  });

  it('shows Bangla strings when Bangla is selected', () => {
    localStorage.setItem('psw_language', 'bn');
    render(<KeyboardShortcutHelp />);
    fireEvent.keyDown(document.body, { key: '?' });
    expect(
      screen.getByRole('dialog', { name: 'কীবোর্ড শর্টকাট' }),
    ).toBeInTheDocument();
    expect(screen.getByText('সাউন্ড গার্ডেনের পাথর বাজান')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'বন্ধ করুন' })).toBeInTheDocument();
  });
});

describe('Daily Check-in shortcut (#294)', () => {
  beforeEach(() => {
    localStorage.clear();
  });
  it('C opens check-in outside text fields and is listed in help', () => {
    const onOpenCheckIn = vi.fn();
    render(
      <>
        <button type="button">Home</button>
        <input aria-label="Note" />
        <KeyboardShortcutHelp onOpenCheckIn={onOpenCheckIn} />
      </>,
    );
    fireEvent.keyDown(screen.getByLabelText('Note'), { key: 'c' });
    expect(onOpenCheckIn).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Home' }), {
      key: 'c',
      ctrlKey: true,
    });
    expect(onOpenCheckIn).not.toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Home' }), {
      key: 'c',
    });
    expect(onOpenCheckIn).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { key: '?' });
    expect(screen.getByText('Open Daily Check-in')).toBeInTheDocument();
    expect(screen.getByText('C')).toBeInTheDocument();
  });

  it('C does not navigate while a dialog is open', () => {
    const onOpenCheckIn = vi.fn();
    render(<KeyboardShortcutHelp onOpenCheckIn={onOpenCheckIn} />);
    const existing = document.createElement('div');
    existing.setAttribute('role', 'alertdialog');
    document.body.append(existing);
    fireEvent.keyDown(document.body, { key: 'c' });
    expect(onOpenCheckIn).not.toHaveBeenCalled();
    existing.remove();
  });
});
