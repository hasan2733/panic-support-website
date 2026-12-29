import { describe, expect, it, vi } from 'vitest';
import { createSentenceQueue, splitReplySentences } from './sentenceStream';

describe('splitReplySentences', () => {
  it('splits English and Bengali danda sentences, trimming empties', () => {
    expect(
      splitReplySentences(
        'I hear you. Let us breathe slowly! কেমন লাগছে? ভালো।',
      ),
    ).toEqual([
      'I hear you.',
      'Let us breathe slowly!',
      'কেমন লাগছে?',
      'ভালো।',
    ]);
  });

  it('keeps a final sentence without punctuation', () => {
    expect(splitReplySentences('One step. And then')).toEqual([
      'One step.',
      'And then',
    ]);
  });
});

describe('createSentenceQueue', () => {
  it('starts the first sentence before the reply is finished', () => {
    const spoken: string[] = [];
    const box: { release: (() => void) | null } = { release: null };
    const queue = createSentenceQueue({
      speak: (text, done) => {
        spoken.push(text);
        box.release = done;
      },
    });

    queue.push('I hear you.');
    // First sentence is already speaking while the rest streams.
    expect(spoken).toEqual(['I hear you.']);
    expect(queue.active).toBe(true);

    queue.push('Let us take one slow breath.');
    expect(spoken).toEqual(['I hear you.']);
    expect(queue.pending).toBe(2);

    box.release?.();
    expect(spoken).toEqual(['I hear you.', 'Let us take one slow breath.']);
    expect(queue.spoken).toEqual([
      'I hear you.',
      'Let us take one slow breath.',
    ]);
  });

  it('speaks in arrival order and never duplicates a consecutive sentence', () => {
    const spoken: string[] = [];
    const done: (() => void)[] = [];
    const queue = createSentenceQueue({
      speak: (text, cb) => {
        spoken.push(text);
        done.push(cb);
      },
    });
    queue.push('One.');
    queue.push('One.');
    queue.push('Two.');
    done[0]();
    expect(spoken).toEqual(['One.', 'Two.']);
    expect(queue.spoken).toEqual(['One.', 'Two.']);
  });

  it('stop clears pending sentences and cannot speak them later', () => {
    const spoken: string[] = [];
    let stopped = 0;
    const queue = createSentenceQueue({
      speak: (text) => {
        spoken.push(text);
        return () => {
          stopped += 1;
        };
      },
    });
    queue.push('First. Second. Third.');
    expect(spoken).toEqual(['First.']);
    queue.stop();
    expect(stopped).toBe(1);
    expect(queue.pending).toBe(0);
    queue.push('Leaked after stop.');
    expect(spoken).toEqual(['First.']);
  });

  it('fires idle once after finish drains the queue', () => {
    const idle = vi.fn();
    const box: { done: (() => void) | null } = { done: null };
    const queue = createSentenceQueue({
      speak: (_text, cb) => {
        box.done = cb;
      },
      onIdle: idle,
    });
    queue.push('Only one.');
    queue.finish();
    expect(idle).not.toHaveBeenCalled();
    box.done?.();
    expect(idle).toHaveBeenCalledTimes(1);
    queue.finish();
    expect(idle).toHaveBeenCalledTimes(1);
  });

  it('reports each sentence to the caption surface exactly once', () => {
    const captions: string[] = [];
    const done: (() => void)[] = [];
    const queue = createSentenceQueue({
      speak: (_text, cb) => {
        done.push(cb);
      },
      onSentence: (text) => captions.push(text),
    });
    queue.push('One. Two.');
    done[0]();
    expect(captions).toEqual(['One.', 'Two.']);
  });
});
