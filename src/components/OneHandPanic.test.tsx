import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../i18n/LanguageContext';
import OneHandPanic from './OneHandPanic';
import { ONE_HAND_STORAGE_KEY } from '../lib/oneHand';

vi.mock('../context/AuthContext', () => ({ useAuth: () => ({ user: null }) }));

function renderOneHand(
  props: Partial<Parameters<typeof OneHandPanic>[0]> = {},
) {
  return render(
    <LanguageProvider>
      <OneHandPanic onExit={() => {}} onClose={() => {}} {...props} />
    </LanguageProvider>,
  );
}

describe('OneHandPanic', () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.useRealTimers());

  it('home reaches breathing, grounding and exactly one 999 in one tap each', () => {
    renderOneHand();
    expect(screen.getAllByRole('link', { name: /Call 999/ })).toHaveLength(1);
    expect(screen.getByRole('link', { name: /Call 999/ })).toHaveAttribute(
      'href',
      'tel:999',
    );
    expect(
      screen.getByRole('link', { name: /Kaan Pete Roi 09612-119911/ }),
    ).toHaveAttribute('href', 'tel:09612119911');
    expect(
      screen.getByRole('button', { name: 'Breathe with me' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Ground me: 5-4-3-2-1' }),
    ).toBeInTheDocument();
  });

  it('hand toggle persists and moves the thumb zone', () => {
    renderOneHand();
    const zone = screen.getByTestId('one-hand-thumb-zone');
    expect(zone).toHaveAttribute('data-side', 'right');
    expect(zone.className).toContain('self-end');
    fireEvent.click(screen.getByRole('button', { name: 'Left hand' }));
    expect(localStorage.getItem(ONE_HAND_STORAGE_KEY)).toBe('left');
    expect(screen.getByTestId('one-hand-thumb-zone')).toHaveAttribute(
      'data-side',
      'left',
    );
    expect(screen.getByTestId('one-hand-thumb-zone').className).toContain(
      'self-start',
    );
    expect(screen.getByRole('button', { name: 'Left hand' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('restores a saved left-hand preference on mount', () => {
    localStorage.setItem(ONE_HAND_STORAGE_KEY, 'left');
    renderOneHand();
    expect(screen.getByTestId('one-hand-thumb-zone')).toHaveAttribute(
      'data-side',
      'left',
    );
  });

  it('breathing starts immediately and cycles in 4, out 6', () => {
    vi.useFakeTimers();
    renderOneHand();
    fireEvent.click(screen.getByRole('button', { name: 'Breathe with me' }));
    expect(screen.getByText(/Breathe in/)).toBeInTheDocument();
    expect(screen.getByTestId('one-hand-breath-count')).toHaveTextContent('1');
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByTestId('one-hand-breath-count')).toHaveTextContent('3');
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByText(/Breathe out/)).toBeInTheDocument();
    expect(screen.getByTestId('one-hand-breath-count')).toHaveTextContent('1');
    act(() => vi.advanceTimersByTime(6000));
    expect(screen.getByText(/Breathe in/)).toBeInTheDocument();
    expect(screen.getByText(/1 breath done/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    expect(
      screen.getByRole('button', { name: 'Breathe with me' }),
    ).toBeInTheDocument();
  });

  it('grounding walks 5-4-3-2-1 with one Next, then offers the log', () => {
    const onLogEpisode = vi.fn();
    renderOneHand({ onLogEpisode });
    fireEvent.click(
      screen.getByRole('button', { name: 'Ground me: 5-4-3-2-1' }),
    );
    for (const prompt of [
      /Name 5 things you can see/,
      /Name 4 things you can feel/,
      /Name 3 sounds you can hear/,
      /Name 2 things you can smell/,
      /Name 1 thing you can taste/,
    ]) {
      expect(screen.getByText(prompt)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /Next|Finish/ }));
    }
    fireEvent.click(screen.getByRole('button', { name: 'Log what happened' }));
    expect(onLogEpisode).toHaveBeenCalledOnce();
  });

  it('guest better screen closes instead of offering the sign-in log', () => {
    const onClose = vi.fn();
    renderOneHand({ guest: true, onClose, onLogEpisode: vi.fn() });
    fireEvent.click(screen.getByRole('button', { name: "I'm feeling better" }));
    expect(
      screen.queryByRole('button', { name: 'Log what happened' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close calm space' }));
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('renders in Bangla with আপনি wording', () => {
    localStorage.setItem('psw_language', 'bn');
    renderOneHand();
    expect(
      screen.getByRole('button', { name: 'আমার সাথে শ্বাস নিন' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'বাম হাত' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /999/ })).toHaveAttribute(
      'href',
      'tel:999',
    );
  });
});
