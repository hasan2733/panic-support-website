/**
 * Sentence-by-sentence speech for chat replies (issue #205).
 *
 * A reply is split into sentences that are queued as separate
 * `speechSynthesis` utterances, so the first sentence is heard while the
 * rest are still waiting. The browser queues utterances one after another,
 * so they never overlap, and `cancel()` clears the whole queue. Everything
 * here is the browser's own free speech synthesis.
 */

/** A sentence longer than this is cut at a comma, semicolon or space. */
export const MAX_UTTERANCE_CHARS = 220;

/** Words whose full stop does not end a sentence. */
const ABBREVIATIONS = new Set(['dr', 'mr', 'mrs', 'ms', 'vs', 'e.g', 'i.e']);

const SENTENCE_END = new Set(['.', '!', '?', '।', '॥', '…']);
const CLOSERS = new Set(['"', "'", ')', ']', '”', '’', '»']);

function isBoundary(line: string, end: number): boolean {
  // `end` is the index of the last terminator in a run such as "?!" or "...".
  const next = line[end + 1];
  if (next !== undefined && !/\s/.test(next) && !CLOSERS.has(next))
    return false;
  if (line[end] !== '.') return true;
  const before = line.slice(0, end);
  const word = /([A-Za-z]+(?:\.[A-Za-z]+)*)$/.exec(before)?.[1]?.toLowerCase();
  if (word && ABBREVIATIONS.has(word)) return false;
  // A number such as "3. " in a list is not a finished sentence either.
  return !/(^|\s)\d+$/.test(before);
}

/** Cuts text that is still too long at the last comma or space before the limit. */
function cutLong(sentence: string): string[] {
  const out: string[] = [];
  let rest = sentence.trim();
  while (rest.length > MAX_UTTERANCE_CHARS) {
    const window = rest.slice(0, MAX_UTTERANCE_CHARS);
    let at = Math.max(
      window.lastIndexOf(', '),
      window.lastIndexOf('; '),
      window.lastIndexOf(': '),
      window.lastIndexOf('، '),
    );
    if (at < MAX_UTTERANCE_CHARS / 3) at = window.lastIndexOf(' ');
    if (at < 1) at = MAX_UTTERANCE_CHARS - 1;
    out.push(rest.slice(0, at + 1).trim());
    rest = rest.slice(at + 1).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Splits text into sentences for speaking. Breaks at . ! ? … and the Bangla
 * danda (।), at line breaks, and keeps the punctuation (and any closing quote
 * or bracket) with its sentence. It does not break inside numbers like 3.5,
 * after common abbreviations like "Dr.", or after a list number like "1.".
 */
export function splitSentences(text: string): string[] {
  const sentences: string[] = [];
  for (const line of text.split(/\r?\n/)) {
    let start = 0;
    let i = 0;
    while (i < line.length) {
      if (!SENTENCE_END.has(line[i])) {
        i += 1;
        continue;
      }
      let end = i;
      while (end + 1 < line.length && SENTENCE_END.has(line[end + 1])) end += 1;
      if (isBoundary(line, end)) {
        let stop = end + 1;
        while (stop < line.length && CLOSERS.has(line[stop])) stop += 1;
        sentences.push(...cutLong(line.slice(start, stop)));
        start = stop;
        i = stop;
      } else {
        i = end + 1;
      }
    }
    const tail = line.slice(start).trim();
    if (tail) sentences.push(...cutLong(tail));
  }
  return sentences.map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
}

export interface SpeechQueueOptions {
  rate?: number;
  /** BCP-47 language for every utterance, e.g. 'bn-BD' or 'en-US'. */
  lang?: string;
  /** Device voice matching `lang`, when one exists. */
  voice?: SpeechSynthesisVoice | null;
  /**
   * Per-sentence language/voice override for mixed-language text
   * (e.g. an English reply with a Bangla sentence). Return null to
   * skip speaking that sentence rather than read it in the wrong voice.
   */
  voiceForSentence?: (
    sentence: string,
  ) => { lang: string; voice: SpeechSynthesisVoice | null } | null;
  /**
   * Called once, when every sentence has either finished or failed (a failed
   * sentence does not stop the ones after it), or when the queue is cancelled.
   */
  onEnd: () => void;
}

/** Bumped by each call, so events from a cancelled queue cannot end a newer one. */
let currentQueue = 0;

/**
 * Cancels anything already speaking, then queues one utterance per sentence.
 * Returns how many were queued (0 if there was nothing to say).
 */
export function speakInSentences(
  synth: Pick<SpeechSynthesis, 'cancel' | 'speak'>,
  createUtterance: (text: string) => SpeechSynthesisUtterance,
  text: string,
  { rate = 0.95, lang, voice, voiceForSentence, onEnd }: SpeechQueueOptions,
): number {
  const queue = ++currentQueue;
  synth.cancel();
  const sentences = splitSentences(text).filter(
    (sentence) => !voiceForSentence || voiceForSentence(sentence) !== null,
  );
  let remaining = sentences.length;
  const settled = () => {
    remaining -= 1;
    if (remaining === 0 && queue === currentQueue) onEnd();
  };
  for (const sentence of sentences) {
    const utterance = createUtterance(sentence);
    utterance.rate = rate;
    const perSentence = voiceForSentence?.(sentence);
    const sentenceLang = perSentence?.lang ?? lang;
    const sentenceVoice = perSentence ? perSentence.voice : voice;
    if (sentenceLang) utterance.lang = sentenceLang;
    if (sentenceVoice) utterance.voice = sentenceVoice;
    utterance.onend = settled;
    utterance.onerror = settled;
    synth.speak(utterance);
  }
  return sentences.length;
}

/**
 * Picks the device voice for a language: exact BCP-47 match first
 * (bn-BD), then any voice for the same language (bn-IN, en-GB…),
 * preferring a local/default voice among equals. Returns null when the
 * device has no voice for that language — callers must say so honestly
 * instead of silently reading Bangla in an English voice.
 */
export function pickVoice(
  voices: readonly SpeechSynthesisVoice[],
  lang: string,
): SpeechSynthesisVoice | null {
  const wanted = lang.toLowerCase();
  const base = wanted.split('-')[0];
  const norm = (v: SpeechSynthesisVoice) =>
    v.lang.toLowerCase().replace('_', '-');
  const exact = voices.filter((v) => norm(v) === wanted);
  const sameLanguage = voices.filter(
    (v) => norm(v) === base || norm(v).startsWith(`${base}-`),
  );
  const pool = exact.length > 0 ? exact : sameLanguage;
  if (pool.length === 0) return null;
  return (
    pool.find((v) => v.default) ?? pool.find((v) => v.localService) ?? pool[0]
  );
}
