import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import MoodScale from './MoodScale';
import { LANGUAGE_STORAGE_KEY } from '../i18n/LanguageContext';

const renderScale = (
  value: Parameters<typeof MoodScale>[0]['value'] = null,
) => {
  const onChange = vi.fn();
  render(
    <>
      <h2 id="question">How are you feeling right now?</h2>
      <MoodScale value={value} onChange={onChange} labelledBy="question" />
    </>,
  );
  return onChange;
};

const radio = (name: string) => screen.getByRole('radio', { name });

describe('MoodScale', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'en');
  });

  it('is a named radio group of five labelled faces', () => {
    renderScale('okay');
    expect(
      screen.getByRole('radiogroup', {
        name: 'How are you feeling right now?',
      }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual([
      'Calm',
      'Okay',
      'Anxious',
      'Tense',
      'Low',
    ]);
    expect(radio('Okay')).toHaveAttribute('aria-checked', 'true');
    expect(radio('Calm')).toHaveAttribute('aria-checked', 'false');
  });

  it('calls onChange with the clicked mood', () => {
    const onChange = renderScale();
    fireEvent.click(radio('Tense'));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith('tense');
  });

  it('keeps one tab stop, on the selected face or else the first', () => {
    renderScale('anxious');
    expect(screen.getAllByRole('radio').map((r) => r.tabIndex)).toEqual([
      -1, -1, 0, -1, -1,
    ]);
  });

  it('moves focus with arrow, Home and End keys without selecting', () => {
    const onChange = renderScale();
    radio('Calm').focus();
    const press = (key: string) =>
      fireEvent.keyDown(document.activeElement!, { key });
    press('ArrowRight');
    expect(radio('Okay')).toHaveFocus();
    expect(radio('Okay').tabIndex).toBe(0);
    press('ArrowDown');
    expect(radio('Anxious')).toHaveFocus();
    press('ArrowLeft');
    expect(radio('Okay')).toHaveFocus();
    press('End');
    expect(radio('Low')).toHaveFocus();
    press('ArrowRight');
    expect(radio('Calm')).toHaveFocus();
    press('ArrowUp');
    expect(radio('Low')).toHaveFocus();
    press('Home');
    expect(radio('Calm')).toHaveFocus();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows Bangla labels', () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'bn');
    renderScale();
    for (const name of ['শান্ত', 'ঠিক আছে', 'উদ্বিগ্ন', 'টেনশনে', 'মন ভালো নেই']) {
      expect(radio(name)).toBeInTheDocument();
    }
  });
});
