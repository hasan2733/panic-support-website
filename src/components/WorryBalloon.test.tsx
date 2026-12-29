import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import WorryBalloon from './WorryBalloon';
import { LANGUAGE_STORAGE_KEY } from '../i18n/LanguageContext';

describe('WorryBalloon', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows the worry on a balloon, clears the input and removes it after floating', () => {
    vi.useFakeTimers();
    render(<WorryBalloon />);
    const input = screen.getByLabelText('Your worry');
    fireEvent.change(input, { target: { value: 'What if I fail?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Let it float' }));

    const balloon = screen.getByText('What if I fail?');
    expect(balloon).toBeInTheDocument();
    expect(input).toHaveValue('');

    act(() => {
      vi.advanceTimersByTime(8000);
    });
    expect(screen.queryByText('What if I fail?')).not.toBeInTheDocument();
  });

  it('fills the input from a preset phrase and states nothing is saved', () => {
    render(<WorryBalloon />);
    fireEvent.click(screen.getByRole('button', { name: 'My heart is racing' }));
    expect(screen.getByLabelText('Your worry')).toHaveValue('My heart is racing');
    expect(screen.getByText(/stays on your screen only/i)).toBeInTheDocument();
  });

  it('persists nothing', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem');
    render(<WorryBalloon />);
    fireEvent.change(screen.getByLabelText('Your worry'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Let it float' }));
    expect(setItem).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(0);
  });

  it('does nothing for an empty worry', () => {
    render(<WorryBalloon />);
    expect(screen.getByRole('button', { name: 'Let it float' })).toBeDisabled();
  });

  it('hide-my-words floats a cloud, masks typing and keeps the worry out of the DOM (#505)', () => {
    const { container } = render(<WorryBalloon />);
    const toggle = screen.getByRole('switch', { name: 'Hide my words' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');

    const input = screen.getByLabelText('Your worry');
    expect(input).toHaveAttribute('type', 'password');
    fireEvent.change(input, { target: { value: 'my private worry' } });
    fireEvent.click(screen.getByRole('button', { name: 'Let it float' }));

    expect(screen.queryByText('my private worry')).not.toBeInTheDocument();
    expect(container.textContent).not.toContain('my private worry');
    expect(container.innerHTML).not.toContain('my private worry');
    expect(screen.getByText('☁')).toBeInTheDocument();
    expect(input).toHaveValue('');
  });

  it('turning hide-my-words on while a balloon floats hides its text too (#505)', () => {
    render(<WorryBalloon />);
    fireEvent.change(screen.getByLabelText('Your worry'), {
      target: { value: 'visible at first' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Let it float' }));
    expect(screen.getByText('visible at first')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('switch', { name: 'Hide my words' }));
    expect(screen.queryByText('visible at first')).not.toBeInTheDocument();
    expect(screen.getByText('☁')).toBeInTheDocument();
  });

  it('uses Bangla strings when the language is Bangla', () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'bn');
    render(<WorryBalloon />);
    expect(screen.getByRole('button', { name: 'ভেসে যেতে দিন' })).toBeInTheDocument();
    expect(
      screen.getByRole('switch', { name: 'আমার লেখা লুকান' }),
    ).toBeInTheDocument();
  });
});
