/**
 * Listening queue for Learning articles/books — free browser
 * SpeechSynthesis only, no paid TTS, nothing sent anywhere.
 *
 * Every section becomes chapter-by-chapter chunks: the section title,
 * then each paragraph split into short sentences (lib/speech chunking,
 * so long text is never cut off by the browser). Each chunk carries the
 * language its text actually is: Bangla text is read with a bn-BD
 * voice, English text with an English voice. A section with no Bangla
 * version stays English and is read in English — never Bangla text in
 * an English voice.
 */
import type { ReaderDocument, ReaderLang } from '../data/learning';
import { pickVoice, splitSentences } from './speech';

export interface AudioChunk {
  /** Stable key: `${sectionId}:${lang}:${paragraphIndex}:${sentenceIndex}` (paragraphIndex -1 = section title). */
  key: string;
  sectionId: string;
  sectionTitle: string;
  /** -1 for the section-title chunk. */
  paragraphIndex: number;
  lang: ReaderLang;
  text: string;
}

export function buildAudioQueue(
  doc: ReaderDocument,
  readerLang: ReaderLang,
): AudioChunk[] {
  const chunks: AudioChunk[] = [];
  for (const section of doc.sections) {
    const useBn = readerLang === 'bn' && section.paragraphsBn.length > 0;
    const lang: ReaderLang = useBn ? 'bn' : 'en';
    const title = readerLang === 'bn' ? section.titleBn : section.titleEn;
    // Title language follows the section body when Bangla is missing, so
    // an English section is never announced in a Bangla voice or the
    // other way round. When the reader is in Bangla and the section has
    // Bangla text, the Bangla title is read in Bangla.
    const titleText = useBn || readerLang === 'en' ? title : section.titleEn;
    for (const [i, sentence] of splitSentences(titleText).entries()) {
      chunks.push({
        key: `${section.id}:${lang}:-1:${i}`,
        sectionId: section.id,
        sectionTitle: title,
        paragraphIndex: -1,
        lang,
        text: sentence,
      });
    }
    const paragraphs = useBn ? section.paragraphsBn : section.paragraphsEn;
    paragraphs.forEach((paragraph, paragraphIndex) => {
      splitSentences(paragraph).forEach((sentence, sentenceIndex) => {
        chunks.push({
          key: `${section.id}:${lang}:${paragraphIndex}:${sentenceIndex}`,
          sectionId: section.id,
          sectionTitle: title,
          paragraphIndex,
          lang,
          text: sentence,
        });
      });
    });
  }
  return chunks;
}

/** Index of the first chunk of a paragraph (or section title when -1). */
export function findChunkIndex(
  queue: readonly AudioChunk[],
  sectionId: string,
  paragraphIndex: number,
): number {
  const exact = queue.findIndex(
    (c) => c.sectionId === sectionId && c.paragraphIndex === paragraphIndex,
  );
  if (exact >= 0) return exact;
  return queue.findIndex((c) => c.sectionId === sectionId);
}

export type ChunkVoice =
  | { ok: true; voice: SpeechSynthesisVoice | null; utteranceLang: string }
  | { ok: false; reason: 'no-bangla-voice' };

/**
 * Voice for one chunk. Bangla chunks require a real Bangla voice on the
 * device — without one we refuse rather than read Bangla in an English
 * voice. English chunks may fall back to the browser default voice with
 * lang set, which is still an English reading.
 */
export function voiceForChunk(
  voices: readonly SpeechSynthesisVoice[],
  lang: ReaderLang,
): ChunkVoice {
  if (lang === 'bn') {
    const voice = pickVoice(voices, 'bn-BD');
    if (!voice) return { ok: false, reason: 'no-bangla-voice' };
    return { ok: true, voice, utteranceLang: 'bn-BD' };
  }
  return {
    ok: true,
    voice: pickVoice(voices, 'en-US'),
    utteranceLang: 'en-US',
  };
}

export const AUDIO_RATES = [0.75, 0.9, 1, 1.15, 1.3] as const;

/** Slow-start threshold: after this long without `playing`, offer retry (#452). */
export const AUDIO_STALL_MS = 6000;
