import { describe, expect, it, vi } from 'vitest';
import { createLatencyTrace } from './latency';

describe('createLatencyTrace', () => {
  it('records labels with ms deltas from submit, first mark wins', () => {
    let now = 100;
    const trace = createLatencyTrace({ now: () => now, enabled: false });
    trace.mark('submit');
    now = 350;
    trace.mark('first-sentence');
    now = 500;
    trace.mark('voice-start');
    trace.mark('voice-start');
    now = 520;
    trace.mark('lips');
    now = 900;
    trace.mark('done');

    expect(trace.complete()).toBe(true);
    expect(trace.marks()).toEqual([
      { stage: 'submit', at: 100, ms: 0 },
      { stage: 'first-sentence', at: 350, ms: 250 },
      { stage: 'voice-start', at: 500, ms: 400 },
      { stage: 'lips', at: 520, ms: 420 },
      { stage: 'done', at: 900, ms: 800 },
    ]);
  });

  it('logs labels and numbers only when enabled', () => {
    const sink = vi.fn();
    const now = () => 10;
    const off = createLatencyTrace({ now, enabled: false, sink });
    off.mark('submit');
    off.log();
    expect(sink).not.toHaveBeenCalled();

    const on = createLatencyTrace({ now, enabled: true, sink, label: 'test' });
    on.mark('submit');
    on.log();
    expect(sink).toHaveBeenCalledWith('test', [
      { stage: 'submit', at: 10, ms: 0 },
    ]);
    // No reply text, message, or identifier is part of the trace.
    expect(JSON.stringify(sink.mock.calls)).not.toMatch(/feel|panic|joya/i);
  });
});
