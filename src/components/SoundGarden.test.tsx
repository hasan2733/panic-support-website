import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import SoundGarden, { SOUND_GARDEN_MUTED_KEY } from './SoundGarden';
import { LANGUAGE_STORAGE_KEY } from '../i18n/LanguageContext';

/**
 * Minimal WebAudio stand-in: jsdom has no AudioContext, and these tests
 * must never require real audio. Counts oscillators so tests can assert
 * that a tone was (or was not) started.
 */
class MockAudioParam {
  value = 0;
  setValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
}

class MockOscillator {
  type = 'sine';
  frequency = new MockAudioParam();
  connect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
}

class MockGain {
  gain = new MockAudioParam();
  connect = vi.fn();
}

class MockAudioContext {
  static instances: MockAudioContext[] = [];
  state: AudioContextState = 'running';
  currentTime = 0;
  destination = {};
  oscillators: MockOscillator[] = [];
  resume = vi.fn(() => Promise.resolve());
  close = vi.fn(() => {
    this.state = 'closed';
    return Promise.resolve();
  });

  constructor() {
    MockAudioContext.instances.push(this);
  }

  createOscillator() {
    const osc = new MockOscillator();
    this.oscillators.push(osc);
    return osc;
  }

  createGain() {
    return new MockGain();
  }
}

function totalOscillators(): number {
  return MockAudioContext.instances.reduce(
    (sum, ctx) => sum + ctx.oscillators.length,
    0,
  );
}

describe('SoundGarden', () => {
  beforeEach(() => {
    localStorage.clear();
    MockAudioContext.instances = [];
    vi.stubGlobal('AudioContext', MockAudioContext);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders seven large tone stones and creates no audio until tapped', () => {
    render(<SoundGarden />);
    const stones = screen.getAllByRole('button', { name: /tone stone/i });
    expect(stones).toHaveLength(7);
    for (const stone of stones) {
      // min-h-16 / min-w-16 = 64px minimum tap target.
      expect(stone.className).toContain('min-h-16');
      expect(stone.className).toContain('min-w-16');
    }
    expect(MockAudioContext.instances).toHaveLength(0);
  });

  it('plays a gentle tone on tap and announces it via aria-live', () => {
    render(<SoundGarden />);
    fireEvent.click(screen.getByRole('button', { name: 'Tone stone 1' }));

    expect(MockAudioContext.instances).toHaveLength(1);
    expect(totalOscillators()).toBe(1);
    const osc = MockAudioContext.instances[0].oscillators[0];
    expect(osc.start).toHaveBeenCalled();
    expect(osc.frequency.setValueAtTime).toHaveBeenCalledWith(261.63, 0);
    expect(screen.getByRole('status')).toHaveTextContent('Tone 1 played.');
  });

  it('persists the mute choice and stays silent while muted', () => {
    render(<SoundGarden />);
    fireEvent.click(screen.getByRole('button', { name: 'Mute sound' }));
    expect(localStorage.getItem(SOUND_GARDEN_MUTED_KEY)).toBe('true');
    expect(screen.getByRole('status')).toHaveTextContent('Sound muted.');

    // Muted tap: no AudioContext is even created.
    fireEvent.click(screen.getByRole('button', { name: 'Tone stone 3' }));
    expect(MockAudioContext.instances).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent('Tone 3 played.');

    fireEvent.click(screen.getByRole('button', { name: 'Unmute sound' }));
    expect(localStorage.getItem(SOUND_GARDEN_MUTED_KEY)).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: 'Tone stone 3' }));
    expect(totalOscillators()).toBe(1);
  });

  it('starts muted when the stored preference says so', () => {
    localStorage.setItem(SOUND_GARDEN_MUTED_KEY, 'true');
    render(<SoundGarden />);
    expect(
      screen.getByRole('button', { name: 'Unmute sound' }),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tone stone 1' }));
    expect(MockAudioContext.instances).toHaveLength(0);
  });

  it('listen mode auto-plays slowly and stops on demand', () => {
    vi.useFakeTimers();
    render(<SoundGarden />);
    fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
    // First tone plays immediately, then one every 1.6s.
    expect(totalOscillators()).toBe(1);
    act(() => {
      vi.advanceTimersByTime(1600 * 2);
    });
    expect(totalOscillators()).toBe(3);

    fireEvent.click(
      screen.getByRole('button', { name: 'Stop listening' }),
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Listening stopped.',
    );
    act(() => {
      vi.advanceTimersByTime(1600 * 5);
    });
    expect(totalOscillators()).toBe(3);
  });

  it('stops listen mode and closes the AudioContext on unmount', () => {
    vi.useFakeTimers();
    const { unmount } = render(<SoundGarden />);
    fireEvent.click(screen.getByRole('button', { name: 'Listen' }));
    expect(totalOscillators()).toBe(1);

    unmount();
    expect(MockAudioContext.instances[0].close).toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1600 * 5);
    });
    expect(totalOscillators()).toBe(1);
  });

  it('shows number-key hints, aria-keyshortcuts and a focus ring', () => {
    render(<SoundGarden />);
    expect(
      screen.getByText('Keyboard: press 1–7 to play a stone.'),
    ).toBeInTheDocument();
    const stones = screen.getAllByRole('button', { name: /tone stone/i });
    stones.forEach((stone, index) => {
      expect(stone).toHaveAttribute('aria-keyshortcuts', String(index + 1));
      expect(stone).toHaveTextContent(String(index + 1));
      expect(stone.className).toContain('focus-visible:outline-2');
      expect(stone.className).toContain('focus-visible:outline-glow-400');
    });
  });

  it('plays stones with number keys 1-7 only', () => {
    render(<SoundGarden />);
    fireEvent.keyDown(window, { key: '3' });
    expect(totalOscillators()).toBe(1);
    expect(screen.getByRole('status')).toHaveTextContent('Tone 3 played.');

    fireEvent.keyDown(window, { key: '7' });
    expect(totalOscillators()).toBe(2);
    expect(screen.getByRole('status')).toHaveTextContent('Tone 7 played.');

    for (const event of [
      { key: '0' },
      { key: '8' },
      { key: 'a' },
      { key: '1', ctrlKey: true },
      { key: '1', metaKey: true },
      { key: '1', altKey: true },
      { key: '1', repeat: true },
    ]) {
      fireEvent.keyDown(window, event);
    }
    expect(totalOscillators()).toBe(2);
  });

  it('does not fire number keys while typing', () => {
    render(
      <>
        <SoundGarden />
        <input aria-label="Name" />
        <textarea aria-label="Note" />
        <select aria-label="Choice">
          <option value="1">One</option>
        </select>
        <div aria-label="Editor" role="textbox" contentEditable suppressContentEditableWarning />
      </>,
    );
    for (const label of ['Name', 'Note', 'Choice', 'Editor']) {
      fireEvent.keyDown(screen.getByLabelText(label), { key: '1' });
    }
    expect(MockAudioContext.instances).toHaveLength(0);
    expect(totalOscillators()).toBe(0);
  });

  it('uses Bangla strings when the language is Bangla', () => {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, 'bn');
    render(<SoundGarden />);
    expect(screen.getByRole('button', { name: 'শুনুন' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'শব্দ বন্ধ করুন' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('কীবোর্ড: পাথর বাজাতে 1–7 চাপুন।'),
    ).toBeInTheDocument();
  });
});
