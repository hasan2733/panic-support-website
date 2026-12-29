/**
 * Ordered sentence pipeline for streamed companion replies.
 *
 * The turn engine releases guarded complete sentences as the model
 * streams. This queue speaks them one at a time, in arrival order,
 * so the first sentence is audible while later sentences are still
 * being generated. Captions are driven by `onSentence` (one caption
 * surface, one sentence at a time), so a sentence can never be
 * appended twice.
 *
 * `stop()` is the barge-in path: it clears pending sentences and
 * stops the active utterance immediately. Nothing queued before the
 * stop may speak afterwards.
 */

/** Split a reply into sentences (English punctuation + Bengali danda). */
export function splitReplySentences(text: string): string[] {
  const parts = text.match(/[^.!?…।]+[.!?…।]+["'”’)\]]?\s*|[^.!?…।]+$/g);
  return (parts ?? [text]).map((s) => s.trim()).filter(Boolean);
}

export interface SentenceQueueOptions {
  /**
   * Speak one sentence. Call `done` exactly once when it finishes
   * (or fails). Return a stop function for barge-in, if available.
   */
  speak: (text: string, done: () => void) => (() => void) | void;
  /** Called when a sentence becomes the current caption/utterance. */
  onSentence?: (text: string, index: number) => void;
  /** Called once when the queue is empty after `finish()`, or on stop. */
  onIdle?: () => void;
}

export interface SentenceQueue {
  /** Add streamed text; only complete sentences are enqueued. */
  push: (text: string) => void;
  /** No more text will arrive; idle fires when the queue drains. */
  finish: () => void;
  /** Barge-in: drop pending sentences and stop the current one. */
  stop: () => void;
  readonly spoken: string[];
  readonly pending: number;
  readonly active: boolean;
}

export function createSentenceQueue({
  speak,
  onSentence,
  onIdle,
}: SentenceQueueOptions): SentenceQueue {
  const queue: string[] = [];
  const spoken: string[] = [];
  let active = false;
  let finished = false;
  let stopped = false;
  let idleFired = false;
  let stopActive: (() => void) | null = null;
  let lastQueued = '';

  const fireIdle = () => {
    if (idleFired) return;
    idleFired = true;
    onIdle?.();
  };

  const pump = () => {
    if (stopped || active) return;
    const next = queue.shift();
    if (next === undefined) {
      if (finished) fireIdle();
      return;
    }
    active = true;
    spoken.push(next);
    onSentence?.(next, spoken.length - 1);
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      active = false;
      stopActive = null;
      pump();
    };
    try {
      const stop = speak(next, done);
      if (typeof stop === 'function') stopActive = stop;
    } catch {
      done();
    }
  };

  return {
    push: (text) => {
      if (stopped || finished) return;
      for (const sentence of splitReplySentences(text)) {
        const key = sentence.replace(/\s+/g, ' ').trim();
        if (!key || key === lastQueued) continue;
        lastQueued = key;
        queue.push(sentence);
      }
      pump();
    },
    finish: () => {
      if (stopped || finished) return;
      finished = true;
      pump();
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      queue.length = 0;
      const stop = stopActive;
      stopActive = null;
      active = false;
      stop?.();
      fireIdle();
    },
    get spoken() {
      return spoken;
    },
    get pending() {
      return queue.length + (active ? 1 : 0);
    },
    get active() {
      return active;
    },
  };
}
