import { act, fireEvent, render, screen } from '@testing-library/react';
import { createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CALM_SOUND_MUTED_KEY,
  CALM_SOUND_VOLUME_KEY,
  acquireCalmAudio,
  playCalmTone,
  readCalmSoundPreference,
  releaseCalmAudio,
  setCalmSoundMuted,
  useCalmSoundPreference,
} from './calmAudio';

class MockParam {
  value = 0;
  setValueAtTime = vi.fn();
  exponentialRampToValueAtTime = vi.fn();
}
class MockOsc {
  type = 'sine';
  frequency = new MockParam();
  connect = vi.fn();
  start = vi.fn();
  stop = vi.fn();
}
class MockGain {
  gain = new MockParam();
  connect = vi.fn();
}
class MockCtx {
  static instances: MockCtx[] = [];
  state: AudioContextState = 'suspended';
  currentTime = 0;
  destination = {};
  oscillators: MockOsc[] = [];
  gains: MockGain[] = [];
  resume = vi.fn(() => {
    this.state = 'running';
    return Promise.resolve();
  });
  close = vi.fn(() => {
    this.state = 'closed';
    return Promise.resolve();
  });
  constructor() {
    MockCtx.instances.push(this);
  }
  createOscillator() {
    const o = new MockOsc();
    this.oscillators.push(o);
    return o;
  }
  createGain() {
    const g = new MockGain();
    this.gains.push(g);
    return g;
  }
}

function PrefProbe({ label }: { label: string }) {
  const { muted, setMuted } = useCalmSoundPreference();
  return createElement(
    'button',
    { onClick: () => setMuted(!muted) },
    `${label}:${muted ? 'muted' : 'on'}`,
  );
}

describe('calmAudio shared engine (#346)', () => {
  beforeEach(() => {
    localStorage.clear();
    MockCtx.instances = [];
    vi.stubGlobal('AudioContext', MockCtx);
  });
  afterEach(() => {
    // Drain any holders a test left, then reset globals.
    releaseCalmAudio();
    releaseCalmAudio();
    vi.unstubAllGlobals();
  });

  it('migrates the legacy Sound Garden mute/volume choice', () => {
    localStorage.setItem('panic-sound-garden-muted', 'true');
    localStorage.setItem('panic-sound-garden-volume', '40');
    expect(readCalmSoundPreference()).toEqual({ muted: true, volume: 40 });
    expect(CALM_SOUND_MUTED_KEY).toBe('panic-sound-garden-muted');
    expect(CALM_SOUND_VOLUME_KEY).toBe('panic-sound-garden-volume');
  });

  it('muted preference never creates an AudioContext', () => {
    setCalmSoundMuted(true);
    playCalmTone(261.63);
    expect(MockCtx.instances).toHaveLength(0);
  });

  it('one shared context, resumed from suspended, closed on last release', () => {
    acquireCalmAudio();
    acquireCalmAudio();
    playCalmTone(261.63);
    playCalmTone(293.66, { throughMaster: true, peak: 0.9 });
    expect(MockCtx.instances).toHaveLength(1);
    expect(MockCtx.instances[0].resume).toHaveBeenCalled();
    expect(MockCtx.instances[0].oscillators.length).toBeGreaterThan(1);
    releaseCalmAudio();
    expect(MockCtx.instances[0].close).not.toHaveBeenCalled();
    releaseCalmAudio();
    expect(MockCtx.instances[0].close).toHaveBeenCalled();
  });

  it('muting in one game updates every mounted game and persists', () => {
    render(
      createElement(
        'div',
        null,
        createElement(PrefProbe, { label: 'games' }),
        createElement(PrefProbe, { label: 'garden' }),
      ),
    );
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: 'games:on' }));
    });
    expect(screen.getByRole('button', { name: 'garden:muted' })).toBeTruthy();
    expect(localStorage.getItem(CALM_SOUND_MUTED_KEY)).toBe('true');
  });
});
