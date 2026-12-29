import { describe, expect, it } from 'vitest';
import {
  BOOK_RECS,
  LEARNING_RESOURCES,
  bookToReaderDocument,
  resourceToReaderDocument,
  type ReaderDocument,
} from '../data/learning';
import { bnLearningAudioSrc } from '../data/bnAudio';
import { buildAudioQueue, findChunkIndex, voiceForChunk } from './learningAudio';
import { MAX_UTTERANCE_CHARS } from './speech';

const doc: ReaderDocument = {
  id: 'test',
  kind: 'resource',
  title: 'Test',
  subtitle: '',
  sourceLabel: 'Test',
  sections: [
    {
      id: 's1',
      titleEn: 'First chapter',
      titleBn: 'প্রথম অধ্যায়',
      paragraphsEn: ['Breathe in. Breathe out.'],
      paragraphsBn: ['শ্বাস নিন। শ্বাস ছাড়ুন।'],
    },
    {
      id: 's2',
      titleEn: 'English only',
      titleBn: 'শুধু ইংরেজি',
      paragraphsEn: ['No Bangla here yet.'],
      paragraphsBn: [],
    },
  ],
  mcqSourceEn: [],
  mcqDistractorEn: [],
  mcqSourceBn: [],
  mcqDistractorBn: [],
  mcqFixed: [],
};

const voice = (lang: string) =>
  ({ lang, default: false, localService: true }) as SpeechSynthesisVoice;

describe('buildAudioQueue', () => {
  it('Bangla mode: Bangla chapter in Bangla, English-only chapter stays English', () => {
    const q = buildAudioQueue(doc, 'bn');
    expect(q.filter((c) => c.sectionId === 's1').every((c) => c.lang === 'bn')).toBe(true);
    expect(q.filter((c) => c.sectionId === 's2').every((c) => c.lang === 'en')).toBe(true);
    expect(q[0].text).toContain('প্রথম অধ্যায়');
    expect(q.map((c) => c.text)).toContain('শ্বাস নিন।');
  });

  it('English mode reads everything in English', () => {
    const q = buildAudioQueue(doc, 'en');
    expect(q.every((c) => c.lang === 'en')).toBe(true);
    expect(q.map((c) => c.text)).toContain('Breathe in.');
  });

  it('chunks long paragraphs so no utterance is cut off', () => {
    const long = {
      ...doc,
      sections: [
        {
          ...doc.sections[0],
          paragraphsEn: [`${'word '.repeat(200)}end.`],
          paragraphsBn: [],
        },
      ],
    };
    const q = buildAudioQueue(long, 'en');
    expect(q.length).toBeGreaterThan(2);
    expect(q.every((c) => c.text.length <= MAX_UTTERANCE_CHARS)).toBe(true);
  });

  it('findChunkIndex locates a tapped paragraph and chapter title', () => {
    const q = buildAudioQueue(doc, 'bn');
    expect(q[findChunkIndex(q, 's1', 0)].text).toBe('শ্বাস নিন।');
    expect(q[findChunkIndex(q, 's2', -1)].paragraphIndex).toBe(-1);
  });
});

describe('voiceForChunk', () => {
  it('Bangla requires a real Bangla voice', () => {
    expect(voiceForChunk([voice('en-US')], 'bn').ok).toBe(false);
    const picked = voiceForChunk([voice('en-US'), voice('bn-IN')], 'bn');
    expect(picked.ok).toBe(true);
    if (picked.ok) expect(picked.utteranceLang).toBe('bn-BD');
  });

  it('English picks an English voice, default fallback allowed', () => {
    const picked = voiceForChunk([], 'en');
    expect(picked.ok).toBe(true);
    if (picked.ok) expect(picked.utteranceLang).toBe('en-US');
  });
});

describe('Learn chapter audio order (#414)', () => {
  const realDocs = [
    ...LEARNING_RESOURCES.map(resourceToReaderDocument),
    ...BOOK_RECS.map(bookToReaderDocument),
  ];

  const paragraphSequence = (queue: ReturnType<typeof buildAudioQueue>) => {
    const seen = new Set<string>();
    const sequence: string[] = [];
    for (const chunk of queue) {
      const key = `${chunk.sectionId}:${chunk.paragraphIndex}`;
      if (!seen.has(key)) {
        seen.add(key);
        sequence.push(key);
      }
    }
    return sequence;
  };

  it('EN and BN queues visit every real chapter and paragraph in the same order', () => {
    expect(realDocs.length).toBeGreaterThan(0);
    for (const realDoc of realDocs) {
      const expected = realDoc.sections.flatMap((section) => [
        `${section.id}:-1`,
        ...section.paragraphsEn.map((_, index) => `${section.id}:${index}`),
      ]);
      expect(paragraphSequence(buildAudioQueue(realDoc, 'en')), realDoc.id).toEqual(expected);
      expect(paragraphSequence(buildAudioQueue(realDoc, 'bn')), realDoc.id).toEqual(expected);
    }
  });

  it('BN MP3 paths follow the BN chapter and paragraph sequence', () => {
    for (const realDoc of realDocs) {
      const bnQueue = buildAudioQueue(realDoc, 'bn').filter((chunk) => chunk.lang === 'bn');
      const paths: string[] = [];
      const seen = new Set<string>();
      for (const chunk of bnQueue) {
        const key = `${chunk.sectionId}:${chunk.paragraphIndex}`;
        if (!seen.has(key)) {
          seen.add(key);
          paths.push(bnLearningAudioSrc(realDoc.id, chunk.sectionId, chunk.paragraphIndex));
        }
      }
      const expected = realDoc.sections
        .filter((section) => section.paragraphsBn.length > 0)
        .flatMap((section) => [
          bnLearningAudioSrc(realDoc.id, section.id, -1),
          ...section.paragraphsBn.map((_, index) =>
            bnLearningAudioSrc(realDoc.id, section.id, index),
          ),
        ]);
      expect(paths, realDoc.id).toEqual(expected);
      expect(new Set(paths).size, realDoc.id).toBe(paths.length);
    }
  });
});
